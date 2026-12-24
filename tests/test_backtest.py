"""Audit the saved full-simulation validation artifact against its source snapshot."""
from datetime import datetime
import json
import math
from statistics import fmean
import unittest

from engine import VERSION
from engine.backtest import REPORT, STATS, _predict, cohort, prior_only
from engine.fit import fit_players, learn_decay
from engine.season import season
from engine.teamfit import fit_context


class BacktestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = season()
        cls.report = json.loads(REPORT.read_text(encoding="utf-8"))
        cls.games = cls.report["games"]
        cls.summary = cls.report["summary"]

    def test_truncation_removes_all_future_ids_and_lines(self):
        for day in {g["date"] for g in self.games}:
            past = prior_only(self.data, day)
            prior = [g for g in self.data.fixtures if g["date"] < day]
            self.assertEqual(past.fixtures, prior)
            self.assertEqual(set(past.lines), {(g["gameId"], t) for g in prior
                                              for t in (g["home"], g["away"])})
            self.assertEqual(set(past.players), set().union(*past.lines.values()))
            for index in (past.teams, past.players):
                self.assertTrue(all(logs and all(g["date"] < day for g in logs)
                                    for logs in index.values()))
            # A player changing teams cannot remain on both historical rosters.
            ids = [pid for t in past.teams for pid in cohort(past, t)]
            self.assertCountEqual(ids, list(past.players))

    def test_complete_holdout_and_prior_only_comparisons(self):
        self.assertEqual(self.report["version"], VERSION)
        self.assertEqual(self.summary["draws"], 10_000)
        self.assertEqual((self.summary["start"], self.summary["end"]), ("2026-12-10", "2026-12-22"))
        dates = sorted({g["date"] for g in self.data.fixtures})
        held = [g for g in self.data.fixtures if g["date"] >= dates[len(dates) * 4 // 5]]
        self.assertEqual([g["gameId"] for g in self.games], [g["gameId"] for g in held])
        self.assertEqual(len(held), self.summary["n"])
        for game, row in zip(held, self.games):
            self.assertEqual(row["seed"], int(game["gameId"]))
            for k in ("date", "home", "away", "ot"):
                self.assertEqual(row[k], game[k])
            self.assertEqual(row["actual"], [game["homePts"], game["awayPts"]])
            self.assertTrue(0 <= row["homeWin"] <= 1)
            previous = [g for g in self.data.fixtures if g["date"] < game["date"]]
            self.assertAlmostEqual(row["baselineHomeWin"],
                                   fmean(g["homePts"] > g["awayPts"] for g in previous))
            for i, team in enumerate((game["home"], game["away"])):
                self.assertAlmostEqual(row["naive"][i], fmean(
                    g["score"] for g in self.data.teams[team] if g["date"] < game["date"]))
                self.assertAlmostEqual(row["forecast"][i], sum(
                    p["forecast"][0] for p in row["players"] if p["team"] == team))

    def test_player_membership_actuals_dnp_and_missed_appearances(self):
        for row in self.games:
            teams = (row["home"], row["away"])
            latest = {pid: g["team"] for pid, logs in self.data.players.items()
                      for g in logs if g["date"] < row["date"]}
            expected = {(team, pid) for pid, team in latest.items() if team in teams}
            self.assertCountEqual(expected, [(p["team"], p["id"]) for p in row["players"]])
            recorded = {(t, pid) for t in teams for pid in self.data.lines[row["gameId"], t]}
            self.assertCountEqual(recorded - expected, map(tuple, row["missed"]))
            for p in row["players"]:
                line = self.data.lines[row["gameId"], p["team"]].get(p["id"])
                self.assertEqual(p["played"], line is not None)
                self.assertEqual(p["actual"], [line[k] for k in STATS] if line else [0] * 3)

    def test_pregame_report_drives_absences_independently_of_the_final_box(self):
        reports = json.loads(REPORT.with_name("injuries.json").read_text(encoding="utf-8-sig"))
        for g in self.games:
            key = f'{g["date"]}/{g["home"]}-{g["away"]}'
            report = reports.get(key)
            self.assertEqual(g["availability"], report, key)
            if report:
                self.assertLess(datetime.fromisoformat(report["asOf"]),
                                datetime.fromisoformat(report["tipoff"]), key)
            for player in g["players"]:
                statuses = (report or {}).get("teams", {}).get(player["team"], {})
                if statuses.get(player["id"]) == "Out":
                    self.assertIsNone(player["ifPlayed"], key)
                    self.assertEqual(player["forecast"], [0, 0, 0], key)
                else:
                    self.assertIsNotNone(player["ifPlayed"], key)
                    self.assertEqual(player["ifPlayed"], player["forecast"], key)

    def test_team_metrics_recomputed_independently(self):
        errors, baseline, margins, naive_margins, coverage, brier, rolling = ([] for _ in range(7))
        for g in self.games:
            actual, pred, naive = g["actual"], g["forecast"], g["naive"]
            win = int(actual[0] > actual[1])
            brier.append((g["homeWin"] - win) ** 2)
            rolling.append((g["baselineHomeWin"] - win) ** 2)
            for i in (0, 1):
                errors.append(abs(actual[i] - pred[i]))
                baseline.append(abs(actual[i] - naive[i]))
                coverage.append(g["low"][i] <= actual[i] <= g["high"][i])
            margin = actual[0] - actual[1]
            margins.append(abs(margin - (pred[0] - pred[1])))
            naive_margins.append(abs(margin - (naive[0] - naive[1])))
        for key, series in dict(mae=errors, naiveMae=baseline, marginMae=margins,
                                naiveMarginMae=naive_margins, coverage=coverage,
                                brier=brier, baselineBrier=rolling).items():
            self.assertAlmostEqual(self.summary[key], fmean(series))
        self.assertAlmostEqual(self.summary["rmse"], math.sqrt(fmean(e * e for e in errors)))

    def test_player_metrics_recomputed_independently(self):
        players = [p for g in self.games for p in g["players"]]
        playing = [p for p in players if p["played"] and p["ifPlayed"] is not None]
        s = self.summary["players"]
        self.assertEqual(s["n"], len(players))
        self.assertEqual(s["dnp"], sum(not p["played"] for p in players))
        self.assertEqual(s["conditionalN"], len(playing))
        self.assertEqual(s["missed"], sum(len(g["missed"]) for g in self.games))
        for i, key in enumerate(STATS):
            for metric, series, subset in [("mae", "forecast", players), ("naiveMae", "naive", players),
                                           ("conditionalMae", "ifPlayed", playing),
                                           ("perAppearanceMae", "perAppearance", playing)]:
                self.assertAlmostEqual(s[key][metric], fmean(
                    abs(p["actual"][i] - p[series][i]) for p in subset))
            self.assertAlmostEqual(s[key]["coverage"], fmean(
                p["low"][i] <= p["actual"][i] <= p["high"][i] for p in players))

    def test_seeded_overtime_fixture_replays(self):
        row = next(g for g in self.games if g["ot"])
        contexts = {}
        fit_context(self.data.fixtures, evaluate=lambda ctx, day: contexts.update({day: ctx}))
        past = prior_only(self.data, row["date"])
        rerun = _predict(past, contexts[row["date"]], fit_players(past), learn_decay(past),
                         row["gameId"], row["home"], row["away"], self.summary["draws"], row["date"])
        for key in ("forecast", "low", "high", "homeWin", "meetings"):
            self.assertEqual(rerun[key], row[key])
        for p, q in zip(rerun["players"], row["players"], strict=True):
            self.assertEqual(p, {k: q[k] for k in p})
