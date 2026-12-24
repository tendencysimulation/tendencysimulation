"""Run with python -m unittest engine.test_model."""
import json
import unittest

import numpy as np
from numpy.testing import assert_allclose, assert_array_equal

from . import _fit, _team, history, simulate, simulate_chunks
from .fit import condition, regulation
from .model import FIELDS


class ModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.batch = simulate(10_000, 42)

    def test_reproducible_for_all_sizes(self):
        for size in (100, 1_000, 10_000):
            a, b = simulate(size, 0), simulate(size, 0)
            assert_array_equal(a.ot, b.ot)
            assert_array_equal(a.possessions, b.possessions)
            assert_array_equal(a.reg_minutes, b.reg_minutes)
            assert_array_equal(a.missed_final_ft, b.missed_final_ft)
            assert_array_equal(a.team_rebounds, b.team_rebounds)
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
            assert_array_equal(chunk.ot, self.batch.ot[span])
            for i in range(2):
                assert_array_equal(chunk.reg_minutes[i], self.batch.reg_minutes[i][span])
                assert_array_equal(chunk.missed_final_ft[i], self.batch.missed_final_ft[i][span])
                assert_array_equal(chunk.team_rebounds[i], self.batch.team_rebounds[i][span])
            self.assertEqual(chunk.game(249), self.batch.game(span.stop - 1))

    def test_regulation_normalizes_rounding_and_caps_players(self):
        for original in ([40, 39, 38, 35, 35, 33, 19, 0], [52, 51, 44, 40, 28, 28, 22, 0]):
            reduced = regulation(original)
            self.assertEqual(reduced.sum(), 240)
            self.assertEqual(reduced[-1], 0)
            self.assertTrue(np.all((0 <= reduced) & (reduced <= 48)))
        assert_array_equal(regulation([55, 54, 28, 25, 21, 0]), [48, 48, 48, 48, 48, 0])
        with self.assertRaises(ValueError):
            regulation([55, 50, 40, 12, 0])

    def test_total_minutes_and_overtime(self):
        batch = self.batch
        self.assertTrue(np.any(batch.ot > 0))
        self.assertTrue(np.any(batch.ot == 0))
        self.assertTrue(np.all(batch.lines[0]["pts"].sum(1) != batch.lines[1]["pts"].sum(1)))
        for team, rotations in zip(batch.lines, batch.reg_minutes):
            assert_array_equal(rotations.sum(1), 240)
            self.assertTrue(np.all((0 <= rotations) & (rotations <= 48)))
            self.assertTrue(np.all(np.count_nonzero(rotations, axis=1) >= 5))
            self.assertGreater(np.unique(rotations, axis=0).shape[0], 1)
            assert_array_equal(team["min"].sum(1), 240 + batch.ot * 25)
            self.assertTrue(np.all(team["min"] <= (48 + batch.ot * 5)[:, None]))
            extra = team["min"] - rotations
            assert_array_equal(np.count_nonzero(extra, axis=1), 5 * (batch.ot > 0))
            self.assertTrue(np.all((extra == 0) | (extra == 5 * batch.ot[:, None])))
            self.assertTrue(np.all(extra[rotations == 0] == 0))
        overtime_pace = np.rint(batch.reg_pace * 5 / 48).astype(int)
        assert_array_equal(batch.possessions, batch.reg_pace + overtime_pace * batch.ot)

    def test_sampled_minutes_follow_availability_adjusted_rotation_templates(self):
        match = history()
        for i, team in enumerate(match["teams"]):
            statuses = match["availability"]["teams"][team["code"]]
            out = frozenset(pid for pid, status in statuses.items() if status == "Out")
            model = _team(team["code"], out)
            weights = match["rotationDecay"] ** np.arange(len(team["games"]) - 1, -1, -1)
            assert_allclose(model.rotation_weights, weights / weights.sum())
            allowed = set(map(tuple, model.rotations))
            self.assertTrue(set(map(tuple, self.batch.reg_minutes[i])).issubset(allowed))

    def test_previous_luka_absences_never_force_a_dnp(self):
        match = history()
        home = match["teams"][0]
        j = next(i for i, p in enumerate(home["players"]) if p["id"] == "1629029")
        luka = home["players"][j]
        self.assertLess(len(luka["games"]), len(home["games"]))
        self.assertNotEqual(match["availability"]["teams"]["LAL"].get(luka["id"]), "Out")
        self.assertEqual(np.count_nonzero(self.batch.reg_minutes[0][:, j]), 10_000)
        self.assertEqual(np.count_nonzero(self.batch.lines[0]["min"][:, j]), 10_000)
        self.assertGreater(self.batch.reg_minutes[0][:, j].std(), 0)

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
            defensive_team_boards = batch.team_rebounds[1 - i]
            self.assertTrue(np.all(defensive_team_boards >= 0))
            self.assertTrue(np.any(defensive_team_boards > 0))
            assert_array_equal(rebounds + defensive_team_boards, misses + batch.missed_final_ft[i])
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
                self.assertEqual(team["teamRebounds"], aggregated["teamRebounds"][n])
                self.assertEqual(len(aggregated["players"]), len(team["lines"]))
                for player, history_row in zip(team["lines"], aggregated["players"]):
                    self.assertEqual(player, {k: v[n] for k, v in history_row.items()})

    def test_matchup_effect_follows_prior_meetings_into_simulation(self):
        # The Lakers have faced Denver once and Boston zero times at this cutoff.
        paired = history()["forecast"]
        debut = history("LAL", "BOS")["forecast"]
        self.assertEqual(paired["meetings"], 1)
        self.assertFalse(np.allclose(paired["scores"], paired["baselineScores"]))
        self.assertEqual(debut["meetings"], 0)
        self.assertEqual(debut["scores"], debut["baselineScores"])
        self.assertFalse(np.allclose(paired["scores"], debut["scores"]))

        for opponent, forecast in (("DEN", paired), ("BOS", debut)):
            models, paces = _fit("LAL", opponent)
            self.assertAlmostEqual(paces.mean(), forecast["pace"])
            self.assertGreater(paces.std(), 0)
            for i, code in enumerate(("LAL", opponent)):
                base = _team(code)
                fitted = models[i]
                neutral = condition(base, forecast["baselineScores"][i] / forecast["pace"])
                if forecast["meetings"]:
                    self.assertFalse(np.allclose(fitted.shooting[:2], neutral.shooting[:2]))
                else:
                    assert_allclose(fitted.shooting, neutral.shooting)
                # Team scoring shifts change FG conversion, keeping intentional
                # player shot mix, free throw accuracy and rotation probabilities.
                assert_array_equal(fitted.events, base.events)
                assert_array_equal(fitted.shooting[2], base.shooting[2])
                assert_array_equal(fitted.rotation_weights, base.rotation_weights)
                full = condition(base, forecast["scores"][i] / forecast["pace"])
                assert_allclose(fitted.shooting, full.shooting)
                self.assertAlmostEqual(expected_efficiency(full) * paces.mean(),
                                       forecast["scores"][i], places=6)
                expected_score = expected_efficiency(fitted) * paces.mean()
                self.assertAlmostEqual(expected_score, forecast["rotationScores"][i], places=6)

    def test_draw_means_track_fitted_regulation_targets(self):
        # Account for the extra possessions in overtime when checking efficiency.
        batch, target = self.batch, history()["forecast"]
        self.assertAlmostEqual(batch.reg_pace.mean(), target["pace"], delta=0.35)
        for i, team in enumerate(batch.lines):
            efficiency = team["pts"].sum() / batch.possessions.sum()
            self.assertAlmostEqual(efficiency * target["pace"], target["rotationScores"][i], delta=1.0)


def expected_efficiency(model):
    """Expected points per possession, including retained misses, rotation by rotation."""
    predicted = []
    for rotation in model.rotations:
        attempts = model.events * rotation
        converted = attempts[:3] * model.shooting
        points = sum(weight * row.sum() for weight, row in zip((2, 3, 2), converted))
        misses = (attempts[:3] - converted).sum()
        possessions = attempts.sum() - misses * model.oreb
        predicted.append(points / possessions)
    return np.average(predicted, weights=model.rotation_weights)


if __name__ == "__main__":
    unittest.main()
