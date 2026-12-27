"""Replay Dec 23 with a frozen Dec 22 fitting horizon, then join the finals."""
import csv
import json
from pathlib import Path

import numpy as np

from . import VERSION, simulate
from .availability import unavailable, lookup
from .league import ROSTER_DATE, ROSTERS
from .season import DATA, finals, season

REPORT = DATA.with_name("recap.json")
STATS = ("pts", "reb", "ast", "min")
DRAWS = 10_000
SEED = 42


def predict(home, away):
    # Same seed as the default app run. All teams share the Dec 22 cutoff.
    # Reproduce the archived forecast under its original Out-only policy.
    report = lookup(ROSTER_DATE, home, away)
    excluded = tuple(unavailable(report, t) for t in (home, away))
    if not report or set(report["teams"]) != {home, away}:
        raise ValueError(f"Incomplete availability for {home} vs {away}")
    batch = simulate(DRAWS, SEED, home, away, ROSTER_DATE, excluded)
    scores = np.vstack([team["pts"].sum(1) for team in batch.lines])
    low, high = np.quantile(scores, [.1, .9], axis=1)
    players = []
    for i, code in enumerate((home, away)):
        lines = batch.lines[i]
        for j, player in enumerate(ROSTERS[code]):
            pid = player["id"]
            obs = season().players.get(pid, [])
            forecasts = [float(lines[k][:, j].mean()) for k in STATS]
            base = [float(np.mean([g["line"][k] for g in obs])) for k in STATS] if obs else None
            players.append(dict(id=pid, name=player["name"], team=code, forecast=forecasts,
                                status=report["teams"][code].get(pid), baseline=base))
    return dict(home=home, away=away, date=ROSTER_DATE, seed=SEED, availability=report,
                homeWin=float(np.mean(scores[0] > scores[1])),
                low=low.tolist(), high=high.tolist(), players=players,
                naive=[float(np.mean([g["score"] for g in season().teams[t]])) for t in (home, away)],
                forecast=scores.mean(1).tolist())


def attach(game, result):
    game.update(gameId=result["gameId"], ot=result["ot"], source=result["source"],
                actual=[result["homePts"], result["awayPts"]])
    ids = set()
    for p in game["players"]:
        ids.add((p["team"], p["id"]))
        actual = result["players"][p["team"]].get(p["id"])
        p.update(played=actual is not None, actual=[actual[k] if actual else 0 for k in STATS])
    game["missed"] = [[t, pid] for t, players in result["players"].items()
                      for pid in players if (t, pid) not in ids]
    if game["missed"]:
        raise ValueError("Unmatched appearances in finals")


def summarize(games):
    actual = np.array([g["actual"] for g in games])
    estimates = np.array([g["forecast"] for g in games])
    errors = estimates - actual
    wins = np.array([g["homeWin"] for g in games])
    outcome = actual[:, 0] > actual[:, 1]
    players = [p for g in games for p in g["players"]]
    matched = [p for p in players if p["played"] and p["baseline"]]
    def mae(sample, field):
        return np.mean([np.abs(np.subtract(p[field], p["actual"])) for p in sample], axis=0).tolist()
    return dict(n=len(games), draws=DRAWS, seed=SEED, correct=int(np.sum((wins-.5)*(2*outcome-1) > 0)),
                tied=int(np.sum(wins == .5)), brier=float(np.mean((wins-outcome)**2)),
                mae=float(np.abs(errors).mean()), bias=float(errors.mean()),
                rmse=float(np.sqrt(np.mean(errors**2))),
                naiveMae=float(np.abs(np.array([g["naive"] for g in games]) - actual).mean()),
                marginMae=float(np.abs(errors[:, 0] - errors[:, 1]).mean()),
                coverage=float(np.mean((np.array([g["low"] for g in games]) <= actual) &
                                       (actual <= np.array([g["high"] for g in games])))),
                roster=len(players), appeared=sum(p["played"] for p in players),
                out=sum(p["status"] == "Out" for p in players),
                unlistedDnp=sum(not p["played"] and p["status"] != "Out" for p in players),
                allMae=mae(players, "forecast"), matched=len(matched),
                activeMae=mae(matched, "forecast"), baselineMae=mae(matched, "baseline"))


def replay():
    with DATA.with_name("schedule.csv").open(encoding="utf-8") as schedule:
        games = [predict(r["home"], r["away"]) for r in csv.DictReader(schedule)
                 if r["date"] == ROSTER_DATE]
    # Do not read any Dec 23 box until all 15 sets of simulated outcomes exist.
    actual = {(g["home"], g["away"]): g for g in finals()}
    if len(games) != 15 or len(actual) != 15:
        raise ValueError("Incomplete slate")
    for g in games:
        attach(g, actual.pop((g["home"], g["away"])))
    return dict(version=VERSION, summary=summarize(games), games=games)


if __name__ == "__main__":
    report = replay()
    REPORT.write_text(json.dumps(report, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(report["summary"], indent=2))
