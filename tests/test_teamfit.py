"""Check chronology and matchup effects independently of the player simulator."""
import json
import unittest
from itertools import permutations

import numpy as np

from engine.teamfit import fit_context


def game(day, home, away, a, b, pace=100, **fields):
    return {"date": f"2026-11-{day:02d}", "home": home, "away": away,
            "homePts": a, "awayPts": b, "pace": pace, "ot": 0, **fields}


def season():
    # Ordered pairs, alternating venues, repeatable matchup-specific effects.
    fixtures = []
    for i in range(1, 16):
        pairs = [("A", "B"), ("C", "D")] if i % 2 else [("A", "C"), ("B", "D")]
        for j, (a, b) in enumerate(pairs):
            if i % 4 < 2:
                a, b = b, a
            fixtures.append(game(i, a, b, 100 + i % 3 + 14 * (i % 2) + j,
                                 95 + i % 5 + 13 * (i % 2), 97 + (i + j) % 7))
    return fixtures


class ContextTests(unittest.TestCase):
    def test_season_snapshot_audit(self):
        from engine.season import season as real_season

        data = real_season()
        errors, rematches = [], []

        def audit(context, day):
            for fixture in data.fixtures:
                if fixture["date"] != day:
                    continue
                f = context.forecast(fixture["home"], fixture["away"])
                prior = sum(row["date"] < day and
                            {row["home"], row["away"]} == {fixture["home"], fixture["away"]}
                            for row in data.fixtures)
                self.assertEqual(f["meetings"], prior)
                actual = np.array([fixture["homeRegPts"], fixture["awayRegPts"]])
                error = np.abs(actual - f["scores"])
                errors.extend(error)
                if prior:
                    rematches.extend(error)

        fitted = fit_context(data.fixtures, evaluate=audit)
        v = fitted.validation
        self.assertEqual((v["n"], v["rematches"], v["estimatedRegulationGames"]), (95, 53, 0))
        self.assertAlmostEqual(v["mae"], np.mean(errors))
        self.assertAlmostEqual(v["rematchMae"], np.mean(rematches))
        for home, away in permutations(data.teams, 2):
            prediction = fitted.forecast(home, away)
            values = np.asarray([*prediction["scores"], *prediction["baselineScores"], prediction["pace"]])
            self.assertTrue(np.isfinite(values).all() and (values > 0).all())

    def test_meetings_are_team_aligned_and_first_matchups_are_neutral(self):
        result = fit_context(season())
        fwd = result.forecast("A", "B")
        rev = result.forecast("B", "A")
        self.assertEqual(fwd["meetings"], 8)
        self.assertEqual(rev["meetings"], 8)
        self.assertEqual(fwd["pace"], rev["pace"])
        adjustment = np.subtract(fwd["scores"], fwd["baselineScores"])
        self.assertGreater(abs(adjustment[0]), 0)
        np.testing.assert_allclose(adjustment, np.subtract(rev["scores"], rev["baselineScores"])[::-1])
        debut = result.forecast("A", "D")
        self.assertEqual(debut["meetings"], 0)
        self.assertEqual(debut["scores"], debut["baselineScores"])
        json.dumps([result.validation, fwd, rev, debut], allow_nan=False)

    def test_holdout_fits_to_previous_dates_only(self):
        rows = []
        for day in range(1, 5):
            for h, a in [("A", "B"), ("C", "D")]:
                rows.append(game(day, h, a, 110, 100))
        # Pregame forecasts for both held-out games must be 110–100, even
        # though the first game finishes with an extreme score.
        rows.extend([game(5, "A", "B", 170, 140), game(5, "C", "D", 80, 65)])
        v = fit_context(rows).validation
        self.assertEqual((v["start"], v["end"]), ("2026-11-05", "2026-11-05"))
        self.assertEqual((v["n"], v["rematches"]), (2, 2))
        self.assertAlmostEqual(v["marginMae"], (20 + 5) / 2)
        self.assertAlmostEqual(v["baselineMarginMae"], v["marginMae"])
        for key in ["mae", "baselineMae", "rematchMae", "rematchBaselineMae", "naiveMae"]:
            self.assertAlmostEqual(v[key], (60 + 40 + 30 + 35) / 4)

    def test_validation_labels_cannot_tune_penalties_or_matchup_slope(self):
        rows = season()
        v = fit_context(reversed(rows)).validation
        self.assertEqual((v["n"], v["start"], v["end"]), (6, "2026-11-13", "2026-11-15"))
        for row in rows[-6:]:
            row["homePts"] += 37
            row["pace"] += 4
        updated = fit_context(rows).validation
        for key in ["scorePenalty", "pacePenalty", "matchupSlope", "trainingRematches"]:
            self.assertAlmostEqual(v[key], updated[key])
        self.assertNotAlmostEqual(v["mae"], updated["mae"])

    def test_evaluation_contexts_remain_frozen_on_their_pregame_dates(self):
        snapshots = {}
        result = fit_context(season(), evaluate=lambda fitted, day: snapshots.update({day: fitted}))
        self.assertEqual(list(snapshots), ["2026-11-13", "2026-11-14", "2026-11-15"])
        self.assertEqual([ctx.forecast("A", "B")["meetings"] for ctx in snapshots.values()],
                         [6, 7, 7])
        self.assertEqual(result.forecast("A", "B")["meetings"], 8)
        self.assertEqual(result.validation, fit_context(season()).validation)

    def test_regulation_score_and_absent_validation(self):
        row = game(1, "A", "B", 117, 106, pace=98, ot=1, homeRegPts=99, awayRegPts=99)
        fitted = fit_context([row])
        self.assertEqual(fitted.validation["n"], 0)
        self.assertIsNone(fitted.validation["mae"])
        self.assertIsNone(fitted.validation["rematchMae"])
        f = fitted.forecast("A", "B")
        self.assertAlmostEqual(f["pace"], 98)
        np.testing.assert_allclose(f["scores"], [99, 99])
        proxy = fit_context([game(1, "A", "B", 117, 106, pace=98, ot=1)])
        np.testing.assert_allclose(proxy.forecast("A", "B")["scores"], np.array([117, 106]) * 48 / 53)

    def test_invalid_games(self):
        for row in [game(1, "A", "A", 100, 80), game(1, "A", "B", 100, 80, pace=0),
                    game(1, "A", "B", 110, 104, ot=1, homeRegPts=96, awayRegPts=100)]:
            with self.assertRaises(ValueError):
                fit_context([row])
        with self.assertRaises(ValueError):
            fit_context([])
        with self.assertRaises(ValueError):
            fit_context(season()).forecast("A", "Z")
