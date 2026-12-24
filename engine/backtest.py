"""Rebuild the retrospective simulation report with python -m engine.backtest."""
import json
from pathlib import Path

import numpy as np

from . import CHUNK_SIZE, VERSION, Batch, draw
from .availability import lookup, unavailable
from .fit import fit_players, fit_team, learn_decay, prepare_match
from .season import Season, season
from .teamfit import fit_context


REPORT = Path(__file__).resolve().parents[1] / "data" / "validation.json"
STATS = ("pts", "reb", "ast")


def prior_only(data: Season, day: str) -> Season:
    """Truncate every index, including membership. Never consult today's roster."""
    fixtures = [g for g in data.fixtures if g["date"] < day]
    lines = {(g["gameId"], t): data.lines[g["gameId"], t]
             for g in fixtures for t in (g["home"], g["away"])}

    def earlier(index):
        return {key: past for key, rows in index.items()
                if (past := [g for g in rows if g["date"] < day])}

    return Season(fixtures, earlier(data.teams), earlier(data.players), lines)


def cohort(past: Season, team: str):
    """Each player belongs only to the team in their most recent earlier box."""
    return sorted(pid for pid, logs in past.players.items() if logs[-1]["team"] == team)


def _player_forecasts(past, team, ids, lines):
    draws = np.stack([lines[k] for k in STATS], axis=-1)
    low, high = np.quantile(draws, [.1, .9], axis=0)
    means = draws.mean(axis=0)
    for j, pid in enumerate(ids):
        logs = past.players[pid]
        appearances = np.array([[g["line"][k] for k in STATS] for g in logs])
        here = [g["team"] == team for g in logs]
        debut = logs[here.index(True)]["date"]
        games = sum(g["date"] >= debut for g in past.teams[team])
        # Compare unconditional projections with a DNP-aware scoring average.
        naive = appearances[here].sum(axis=0) / games
        playing = draws[lines["min"][:, j] > 0, j]
        yield dict(team=team, id=pid, forecast=means[j].tolist(), naive=naive.tolist(),
                   low=low[j].tolist(), high=high[j].tolist(),
                   ifPlayed=playing.mean(axis=0).tolist() if len(playing) else None,
                   perAppearance=appearances.mean(axis=0).tolist())


def _predict(past, context, rates, decay, game_id, home, away, draws, day):
    codes = (home, away)
    ids = [cohort(past, t) for t in codes]
    teams = [fit_team(past, t, players, rates, decay) for t, players in zip(codes, ids)]
    games = [past.teams[t] for t in codes]
    forecast = context.forecast(home, away)
    report = lookup(day, home, away)
    active = [fit_team(past, t, players, rates, decay, unavailable(report, t))
              for t, players in zip(codes, ids)]
    models, paces = prepare_match(teams, games, forecast, active)
    seed = int(game_id)
    rng = np.random.default_rng(seed)
    size = CHUNK_SIZE[draws]
    batch = Batch.combine([draw(rng, models, paces, size) for _ in range(draws // size)])
    scores = np.column_stack([t["pts"].sum(axis=1) for t in batch.lines])
    low, high = np.quantile(scores, [.1, .9], axis=0)
    players = [row for team, roster, lines in zip(codes, ids, batch.lines)
               for row in _player_forecasts(past, team, roster, lines)]
    return dict(gameId=game_id, home=home, away=away, seed=seed, meetings=forecast["meetings"],
                availability=report,
                forecast=scores.mean(axis=0).tolist(), low=low.tolist(), high=high.tolist(),
                homeWin=float(np.mean(scores[:, 0] > scores[:, 1])),
                naive=[float(np.mean([g["score"] for g in side])) for side in games],
                baselineHomeWin=float(np.mean([g["homePts"] > g["awayPts"] for g in past.fixtures])),
                players=players)


def _attach_actuals(data, game, prediction):
    """Called only after every projection on the date has been generated."""
    prediction.update(date=game["date"], actual=[game["homePts"], game["awayPts"]], ot=game["ot"])
    remaining = {(t, pid) for t in [game["home"], game["away"]]
                 for pid in data.lines[game["gameId"], t]}
    for row in prediction["players"]:
        team, pid = row["team"], row["id"]
        line = data.lines[game["gameId"], team].get(pid)
        row["played"] = line is not None
        row["actual"] = [line[k] for k in STATS] if line else [0, 0, 0]
        remaining.discard((team, pid))
    prediction["missed"] = sorted([t, pid] for t, pid in remaining)


def _values(rows, key):
    return np.asarray([r[key] for r in rows])


def _player_summary(games):
    rows = [p for game in games for p in game["players"]]
    actual = _values(rows, "actual")
    coverage = (_values(rows, "low") <= actual) & (actual <= _values(rows, "high"))
    playing = [p for p in rows if p["played"] and p["ifPlayed"] is not None]
    played_actual = _values(playing, "actual")
    result = dict(n=len(rows), dnp=sum(not p["played"] for p in rows),
                  missed=sum(len(g["missed"]) for g in games), conditionalN=len(playing))
    for i, key in enumerate(STATS):
        result[key] = dict(
            mae=float(np.abs(actual - _values(rows, "forecast"))[:, i].mean()),
            naiveMae=float(np.abs(actual - _values(rows, "naive"))[:, i].mean()),
            coverage=float(coverage[:, i].mean()),
            conditionalMae=float(np.abs(played_actual - _values(playing, "ifPlayed"))[:, i].mean()),
            perAppearanceMae=float(np.abs(played_actual - _values(playing, "perAppearance"))[:, i].mean()),
        )
    return result


def summarize(games, draws):
    actual = _values(games, "actual")
    error = _values(games, "forecast") - actual
    naive_error = _values(games, "naive") - actual
    coverage = (_values(games, "low") <= actual) & (actual <= _values(games, "high"))
    winner = actual[:, 0] > actual[:, 1]
    return dict(
        n=len(games), start=games[0]["date"], end=games[-1]["date"], draws=draws,
        mae=float(np.abs(error).mean()), rmse=float(np.sqrt(np.mean(error ** 2))),
        naiveMae=float(np.abs(naive_error).mean()), coverage=float(coverage.mean()),
        marginMae=float(np.abs(error[:, 0] - error[:, 1]).mean()),
        naiveMarginMae=float(np.abs(naive_error[:, 0] - naive_error[:, 1]).mean()),
        brier=float(np.mean((_values(games, "homeWin") - winner) ** 2)),
        baselineBrier=float(np.mean((_values(games, "baselineHomeWin") - winner) ** 2)),
        players=_player_summary(games),
    )


def backtest(data: Season, draws: int = 10_000):
    reports = []

    def evaluate(context, day):
        past = prior_only(data, day)
        rates, decay = fit_players(past), learn_decay(past)
        games = [g for g in data.fixtures if g["date"] == day]
        predictions = [_predict(past, context, rates, decay, g["gameId"], g["home"], g["away"], draws, day)
                       for g in games]
        for game, prediction in zip(games, predictions):
            _attach_actuals(data, game, prediction)
        reports.extend(predictions)

    context = fit_context(data.fixtures, evaluate=evaluate)
    if not reports or len(reports) != context.validation["n"]:
        raise ValueError("Missing holdout forecasts")
    return dict(version=VERSION, summary=summarize(reports, draws), games=reports)


if __name__ == "__main__":
    result = backtest(season())
    REPORT.write_text(json.dumps(result, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(result["summary"], indent=2))
