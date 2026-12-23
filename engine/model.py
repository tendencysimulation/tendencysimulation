"""Possession accounting and NumPy draws shared by the fixture and forecast."""
from dataclasses import dataclass
from typing import Any

import numpy as np

FIELDS = "min pts reb ast stl blk tov fgm fga tpm tpa ftm fta oreb".split()


def ratio(made, attempts):
    return np.divide(made, attempts, out=np.zeros_like(made, dtype=float), where=attempts > 0)


@dataclass
class TeamModel:
    rotations: np.ndarray      # Joint regulation minutes, one row per game
    events: np.ndarray         # 2PA, 3PA, two-shot trip and turnover rates per minute
    shooting: np.ndarray       # Conditional 2P, 3P, FT conversion by player
    involvement: np.ndarray    # OREB, DREB, AST, STL, BLK rates per minute
    oreb: float
    assisted: float
    stolen: float
    blocked: float

    @classmethod
    def fit(cls, games):
        """Fit from observed totals, never the fixture's generating parameters."""
        totals = {key: np.array([[line[key] for line in game["lines"]] for game in games]).sum(0)
                  for key in FIELDS}
        minutes = totals["min"]
        twos = totals["fga"] - totals["tpa"]
        events = np.stack([twos, totals["tpa"], totals["fta"] / 2, totals["tov"]])
        makes = np.stack([totals["fgm"] - totals["tpm"], totals["tpm"], totals["ftm"]])
        # Assist allocation later excludes the shooter. Normalize for the
        # fraction of team makes on which each passer is at least eligible.
        eligible = 1 - totals["fgm"] / totals["fgm"].sum()
        assists = ratio(totals["ast"], eligible)
        counts = np.stack([totals["oreb"], totals["reb"] - totals["oreb"], assists,
                           totals["stl"], totals["blk"]])
        misses = (twos + totals["tpa"] - totals["fgm"]).sum()
        return cls(
            np.array([game["regulationMinutes"] for game in games]),
            ratio(events, minutes),
            ratio(makes, np.stack([twos, totals["tpa"], totals["fta"]])),
            ratio(counts, minutes),
            totals["oreb"].sum() / (misses + sum(g["missedFinalFT"] for g in games)),
            totals["ast"].sum() / totals["fgm"].sum(),
            totals["stl"].sum() / sum(g["opponentTurnovers"] for g in games),
            totals["blk"].sum() / sum(g["opponentMisses"] for g in games),
        )


def split(rng, totals, weights):
    """Conditional allocation in each game. Preserve each row's exact total."""
    probs = weights / weights.sum(axis=1, keepdims=True)
    return rng.multinomial(totals, probs)


@dataclass
class Period:
    lines: dict[str, np.ndarray]
    missed_final_ft: np.ndarray
    weights: np.ndarray


def offense(rng, possessions, model, minutes):
    """Finish possessions. Each offensive rebound creates exactly one extra play."""
    n, size = minutes.shape
    weights = model.involvement[:, None, :] * minutes
    action_rates = (model.events[:, None, :] * minutes).transpose(1, 0, 2).reshape(n, -1)
    pairs, treys, free, tov, fgm2, fgm3, ftm = np.zeros((7, n, size), dtype=int)
    oreb = np.zeros(n, dtype=int)
    misses_ft = np.zeros(n, dtype=int)
    active = np.arange(n)
    plays = possessions
    while active.size:
        draws = split(rng, plays, action_rates[active]).reshape(-1, 4, size)
        a2, a3, trips, lost = draws.transpose(1, 0, 2)
        m2, m3, first = rng.binomial(draws[:, :3], model.shooting).transpose(1, 0, 2)
        second = rng.binomial(trips, model.shooting[2])
        pairs[active] += a2
        treys[active] += a3
        free[active] += 2 * trips
        tov[active] += lost
        fgm2[active] += m2
        fgm3[active] += m3
        ftm[active] += first + second
        misses_ft[active] += (trips - second).sum(1)
        misses = (a2 - m2 + a3 - m3 + trips - second).sum(1)
        extra = rng.binomial(misses, model.oreb)
        oreb[active] += extra
        more = extra > 0
        active, plays = active[more], extra[more]

    fgm = fgm2 + fgm3
    # First mark assisted baskets, then distribute their assists, excluding the shooter.
    received = rng.binomial(fgm, model.assisted)
    assists = np.zeros_like(fgm)
    for shooter in range(size):
        passers = weights[2].copy()
        passers[:, shooter] = 0
        assists += split(rng, received[:, shooter], passers)
    lines = dict(min=minutes, pts=2 * fgm + fgm3 + ftm, tov=tov, fga=pairs + treys,
                 fgm=fgm, tpa=treys, tpm=fgm3, fta=free, ftm=ftm, ast=assists,
                 oreb=split(rng, oreb, weights[0]))
    return Period(lines, misses_ft, weights)


def play_period(rng, possessions, models, minutes):
    periods = [offense(rng, possessions, m, mins) for m, mins in zip(models, minutes)]
    for i, period in enumerate(periods):
        model = models[i]
        other = periods[1 - i]
        opp = other.lines
        mine = period.lines
        misses = (opp["fga"] - opp["fgm"]).sum(1)
        dreb = misses + other.missed_final_ft - opp["oreb"].sum(1)
        mine["reb"] = mine["oreb"] + split(rng, dreb, period.weights[1])
        steals = rng.binomial(opp["tov"].sum(1), model.stolen)
        blocks = rng.binomial(misses, model.blocked)
        mine["stl"] = split(rng, steals, period.weights[3])
        mine["blk"] = split(rng, blocks, period.weights[4])
    return periods


@dataclass
class Batch:
    lines: list[dict[str, np.ndarray]]
    missed_final_ft: list[np.ndarray]
    ot: np.ndarray
    possessions: np.ndarray
    reg_pace: np.ndarray
    reg_minutes: list[np.ndarray]

    @classmethod
    def combine(cls, chunks: list["Batch"]) -> "Batch":
        """Concatenate every game axis in draw order, including accounting fields."""
        teams = range(len(chunks[0].lines))
        return cls(
            lines=[{k: np.concatenate([b.lines[i][k] for b in chunks]) for k in FIELDS}
                   for i in teams],
            missed_final_ft=[np.concatenate([b.missed_final_ft[i] for b in chunks])
                             for i in teams],
            ot=np.concatenate([b.ot for b in chunks]),
            possessions=np.concatenate([b.possessions for b in chunks]),
            reg_pace=np.concatenate([b.reg_pace for b in chunks]),
            reg_minutes=[np.concatenate([b.reg_minutes[i] for b in chunks]) for i in teams],
        )

    def team(self, i: int, index: int) -> dict[str, Any]:
        team = self.lines[i]
        return {
            "score": int(team["pts"][index].sum()),
            "lines": [dict(zip(FIELDS, row)) for row in
                      zip(*(team[k][index].tolist() for k in FIELDS))],
            "missedFinalFT": int(self.missed_final_ft[i][index]),
            "regulationMinutes": self.reg_minutes[i][index].tolist(),
        }

    def game(self, index: int) -> dict[str, Any]:
        if not 0 <= index < len(self.ot):
            raise IndexError("Game index is outside this batch")
        return {"ot": int(self.ot[index]), "teams": [self.team(i, index) for i in range(2)],
                "possessions": int(self.possessions[index]),
                "regulationPossessions": int(self.reg_pace[index])}

    def summary(self) -> dict[str, Any]:
        return {"teams": [
            {"scores": team["pts"].sum(1).tolist(),
             "players": [{k: team[k][:, j].tolist() for k in FIELDS}
                         for j in range(team["pts"].shape[1])]} for team in self.lines]}


def play(rng, models, pace):
    """Simulate a batch with shared tempo and separate five-minute overtimes."""
    n = len(pace)
    mins = [rng.choice(m.rotations, n) for m in models]
    periods = play_period(rng, pace, models, mins)
    batch = Batch([p.lines for p in periods], [p.missed_final_ft for p in periods],
                  np.zeros(n, dtype=int), pace.copy(), pace, [m.copy() for m in mins])
    a, b = batch.lines
    tied = np.flatnonzero(a["pts"].sum(1) == b["pts"].sum(1))
    while len(tied):
        # Use the five most-used players in the drawn rotation for each extra period.
        overtime = []
        for minutes in batch.reg_minutes:
            lineup = np.zeros_like(minutes[tied])
            closers = np.argsort(-minutes[tied], axis=1, kind="stable")[:, :5]
            np.put_along_axis(lineup, closers, 5, axis=1)
            overtime.append(lineup)
        extra = np.rint(pace[tied] * 5 / 48).astype(int)
        batch.ot[tied] += 1
        batch.possessions[tied] += extra
        periods = play_period(rng, extra, models, overtime)
        for i, period in enumerate(periods):
            batch.missed_final_ft[i][tied] += period.missed_final_ft
            for key in FIELDS:
                batch.lines[i][key][tied] += period.lines[key]
        tied = tied[a["pts"][tied].sum(1) == b["pts"][tied].sum(1)]
    return batch
