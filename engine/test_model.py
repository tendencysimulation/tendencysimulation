"""Run with python -m unittest engine.test_model."""
import json
import unittest

import numpy as np
from numpy.testing import assert_array_equal

from . import history, simulate, simulate_chunks
from .league import ROSTERS, TEAMS
from .model import FIELDS, TeamModel


class ModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.batch = simulate(10_000, 42)

    def test_reproducible_for_all_sizes(self):
        for size in (100, 1_000, 10_000):
            a, b = simulate(size, 0), simulate(size, 0)
            assert_array_equal(a.ot, b.ot)
            self.assertEqual(len(a.ot), size)
            for first, second in zip(a.lines, b.lines):
                for k in FIELDS:
                    assert_array_equal(first[k], second[k])
        self.assertNotEqual(simulate(100, 0).game(0), simulate(100, 2**32 - 1).game(0))

    def test_input_validation(self):
        for n, seed in ((10, 0), (100.0, 5), (100, -1), (100, 2**32), (100, True)):
            with self.assertRaises(ValueError):
                simulate(n, seed)
        for index in (-1, 10_000):
            with self.assertRaises(IndexError):
                self.batch.game(index)

    def test_chunk_order_includes_accounting_data(self):
        chunks = list(simulate_chunks(10_000, 42))
        self.assertEqual(len(chunks), 40)
        for j, chunk in enumerate(chunks):
            span = slice(j * 250, (j + 1) * 250)
            assert_array_equal(chunk.reg_pace, self.batch.reg_pace[span])
            for i in range(2):
                assert_array_equal(chunk.reg_minutes[i], self.batch.reg_minutes[i][span])
                assert_array_equal(chunk.missed_final_ft[i], self.batch.missed_final_ft[i][span])
            self.assertEqual(chunk.game(249), self.batch.game(span.stop - 1))

    def test_legacy_draw_order(self):
        legacy = simulate(10_000, 42, legacy=True)
        for batch, wins in ((self.batch, 4384), (legacy, 4386)):
            home, away = (team["pts"].sum(1) for team in batch.lines)
            self.assertEqual(int((home > away).sum()), wins)
        # The old implementation used one vectorized draw per batch.
        games = history()["teams"]
        pace = [g["regulationPossessions"] for t in games for g in t["games"]]
        rng = np.random.default_rng(42)
        assert_array_equal(legacy.reg_pace, rng.choice(pace, size=10_000))

    def test_total_minutes_and_overtime(self):
        batch = self.batch
        self.assertTrue(np.any(batch.ot > 0))
        self.assertTrue(np.any(batch.ot == 0))
        self.assertTrue(np.all(batch.lines[0]["pts"].sum(1) != batch.lines[1]["pts"].sum(1)))
        for team, rotations in zip(batch.lines, batch.reg_minutes):
            assert_array_equal(rotations.sum(1), 240)
            assert_array_equal(np.count_nonzero(rotations, axis=1), 10)
            assert_array_equal(np.count_nonzero(team["min"], axis=1), 10)
            assert_array_equal(team["min"].sum(1), 240 + batch.ot * 25)
            self.assertTrue(np.all(team["min"] <= (48 + batch.ot * 5)[:, None]))
            self.assertTrue(np.all((team["min"] - rotations) % 5 == 0))
            self.assertGreater(np.unique(rotations, axis=0).shape[0], 1)

    def test_full_rosters_and_inactive_lines(self):
        codes = list(TEAMS)
        for a, b in zip(codes[::2], codes[1::2]):
            for team in history(a, b)["teams"]:
                with self.subTest(team=team["code"]):
                    self.assertEqual(team["players"], ROSTERS[team["code"]])
                    minutes = np.array([g["regulationMinutes"] for g in team["games"]])
                    self.assertEqual(minutes.shape, (40, len(team["players"])))
                    self.assertTrue(np.all(minutes.sum(0) > 0))
                    assert_array_equal(np.count_nonzero(minutes, axis=1), 10)
                    for game in team["games"]:
                        for line in game["lines"]:
                            if line["min"] == 0:
                                self.assertFalse(any(line.values()))

    def test_box_score_accounting(self):
        batch = self.batch
        for i, t in enumerate(batch.lines):
            opp = batch.lines[1 - i]
            for values in t.values():
                self.assertTrue(np.issubdtype(values.dtype, np.integer))
                self.assertTrue(np.all(values >= 0))
                self.assertTrue(np.all(values[t["min"] == 0] == 0))
            assert_array_equal(t["pts"], 2 * t["fgm"] + t["tpm"] + t["ftm"])
            self.assertTrue(np.all(t["tpa"] <= t["fga"]))
            self.assertTrue(np.all(t["tpm"] <= t["tpa"]))
            self.assertTrue(np.all(t["tpm"] <= t["fgm"]))
            self.assertTrue(np.all(t["fgm"] - t["tpm"] <= t["fga"] - t["tpa"]))
            self.assertTrue(np.all(t["ftm"] <= t["fta"]))
            assert_array_equal(t["fta"] % 2, 0)
            self.assertTrue(np.all(batch.missed_final_ft[i] <= (t["fta"] - t["ftm"]).sum(1)))
            actions = (t["fga"] + t["tov"] + t["fta"] // 2 - t["oreb"]).sum(1)
            assert_array_equal(actions, batch.possessions)
            misses = (t["fga"] - t["fgm"]).sum(1)
            rebounds = t["oreb"].sum(1) + (opp["reb"] - opp["oreb"]).sum(1)
            self.assertTrue(np.all(t["oreb"] <= t["reb"]))
            assert_array_equal(rebounds, misses + batch.missed_final_ft[i])
            self.assertTrue(np.all(opp["blk"].sum(1) <= misses))
            self.assertTrue(np.all(opp["stl"].sum(1) <= t["tov"].sum(1)))
            self.assertTrue(np.all(t["ast"].sum(1) <= t["fgm"].sum(1)))
            self.assertTrue(np.all(t["ast"] <= t["fgm"].sum(1, keepdims=True) - t["fgm"]))

    def test_api_alignment(self):
        batch = simulate(100, 13)
        summary = json.loads(json.dumps(batch.summary()))
        for n in range(100):
            for team, aggregated in zip(batch.game(n)["teams"], summary["teams"]):
                self.assertEqual(sum(p["pts"] for p in team["lines"]), team["score"])
                self.assertEqual(team["score"], aggregated["scores"][n])
                self.assertEqual(len(aggregated["players"]), len(team["lines"]))
                for player, history_row in zip(team["lines"], aggregated["players"]):
                    self.assertEqual(player, {k: v[n] for k, v in history_row.items()})

    def test_synthetic_source(self):
        teams = json.loads(json.dumps(history()))["teams"]
        ids = [p["id"] for team in teams for p in team["players"]]
        self.assertEqual(len(ids), len(set(ids)))
        for team in teams:
            games = team["games"]
            self.assertEqual(len(games), 40)
            self.assertEqual(sum(g["home"] for g in games), 20)
            self.assertEqual(games[-1]["date"], "2026-02-26")
            self.assertTrue(all(a["date"] < b["date"] for a, b in zip(games, games[1:])))
            for g in games:
                self.assertEqual(len(g["lines"]), len(team["players"]))
                self.assertEqual(g["score"], sum(p["pts"] for p in g["lines"]))
                self.assertEqual(240 + g["ot"] * 25, sum(p["min"] for p in g["lines"]))
                self.assertNotEqual(g["score"], g["against"])
        shared = [(a, b) for a, b in zip(teams[0]["games"], teams[1]["games"])
                  if a["opponent"] == teams[1]["code"]]
        self.assertEqual(len(shared), 3)
        for a, b in shared:
            self.assertEqual(b["opponent"], teams[0]["code"])
            self.assertEqual(a["date"], b["date"])
            self.assertNotEqual(a["home"], b["home"])
            self.assertEqual(a["score"], b["against"])
            self.assertEqual(b["score"], a["against"])

    def test_fitted_rates_and_pace(self):
        source = history()["teams"]
        paces = set()
        for team in source:
            games = team["games"]
            fit = TeamModel.fit(games)
            paces.update(g["regulationPossessions"] for g in games)
            for j, _ in enumerate(team["players"]):
                rows = [g["lines"][j] for g in games]
                minutes = sum(p["min"] for p in rows)
                attempts = sum(p["fga"] + p["tov"] + p["fta"] / 2 for p in rows)
                self.assertAlmostEqual(fit.events[:, j].sum(), attempts / minutes)
                fta = sum(p["fta"] for p in rows)
                if fta:
                    self.assertAlmostEqual(fit.shooting[2, j], sum(p["ftm"] for p in rows) / fta)
        self.assertEqual(set(self.batch.reg_pace), paces)
        self.assertGreater(len(paces), 1)


if __name__ == "__main__":
    unittest.main()
