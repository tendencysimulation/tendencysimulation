"""Cross-team source consistency and accounting checks."""
import unittest

import numpy as np
from numpy.testing import assert_array_equal

from . import TEAMS, history, simulate
from .league import ROSTERS


class LeagueTests(unittest.TestCase):
    def test_unknown_or_repeated_team(self):
        for home, away in (("BOS", "BOS"), ("", "ATL"), ("NYK", "XYZ")):
            with self.assertRaises(ValueError):
                history(home, away)
            with self.assertRaises(ValueError):
                simulate(100, 42, home, away)

    def test_original_matchup(self):
        self.assertEqual(history(), history("LAL", "GSW"))
        self.assertEqual(simulate(100, 42).summary(), simulate(100, 42, "LAL", "GSW").summary())

    def test_all_teams_home_and_away(self):
        codes = list(TEAMS)
        self.assertEqual(len(codes), 30)
        names, ids, scorelines = set(), set(), set()
        for home, away in zip(codes, codes[1:] + codes[:1]):
            with self.subTest(home=home, away=away):
                a, b = history(home, away)["teams"]
                self.assertEqual([a["code"], b["code"]], [home, away])
                self.assertEqual([b, a], history(away, home)["teams"])
                self.assertEqual(a["name"], TEAMS[home])
                self.assertEqual(a["players"], ROSTERS[home])
                self.assertIn(len(a["players"]), (17, 18))
                self.assertEqual(len({p["number"] for p in a["players"]}), len(a["players"]))
                names.update(p["name"] for p in a["players"])
                ids.update(p["id"] for p in a["players"])
                self.assertEqual(len(a["games"]), 40)
                self.assertTrue(all(g["opponent"] in TEAMS and g["opponent"] != home
                                    for g in a["games"]))
                shared = [(g, h) for g, h in zip(a["games"], b["games"]) if g["opponent"] == away]
                self.assertEqual(len(shared), 3)
                for g, h in shared:
                    self.assertEqual(h["opponent"], home)
                    self.assertEqual(g["date"], h["date"])
                    self.assertEqual(g["possessions"], h["possessions"])
                    self.assertNotEqual(g["home"], h["home"])
                    self.assertEqual(g["score"], h["against"])
                    self.assertEqual(h["score"], g["against"])

                batch = simulate(100, 11, home, away)
                scorelines.add(tuple(batch.lines[0]["pts"].sum(1)))
                for i, lines in enumerate(batch.lines):
                    other = batch.lines[1 - i]
                    assert_array_equal(lines["min"].sum(1), 240 + batch.ot * 25)
                    assert_array_equal(lines["pts"], lines["fgm"] * 2 + lines["tpm"] + lines["ftm"])
                    plays = lines["fga"] + lines["tov"] + lines["fta"] // 2
                    assert_array_equal((plays - lines["oreb"]).sum(1), batch.possessions)
                    defensive = (other["reb"] - other["oreb"]).sum(1)
                    misses = (lines["fga"] - lines["fgm"]).sum(1) + batch.missed_final_ft[i]
                    assert_array_equal(lines["oreb"].sum(1) + defensive, misses)
                    self.assertTrue(np.all(lines["ast"].sum(1) <= lines["fgm"].sum(1)))
        self.assertEqual(len(names), 527)
        self.assertEqual(len(ids), 527)
        self.assertEqual(len(scorelines), 30)

    def test_december_rosters(self):
        by_number = lambda team: {p["number"]: p["name"] for p in ROSTERS[team]}
        self.assertEqual(by_number("LAL"), {
            "1": "Adou Thiero", "2": "Jarred Vanderbilt", "4": "Matisse Thybulle",
            "5": "Quentin Grimes", "7": "Jaden Hardy", "9": "Bronny James",
            "10": "Collin Sexton", "11": "Ziaire Williams", "12": "Jake LaRavia",
            "14": "Walker Kessler", "15": "Austin Reaves", "20": "Carson Cooper",
            "30": "Chris Mañon", "43": "Cameron Carr", "47": "Arthur Kaluma",
            "54": "Sandro Mamukelashvili", "55": "Kevon Looney", "77": "Luka Dončić",
        })
        self.assertEqual(by_number("DEN")["00"], "Cam Whitmore")
        self.assertEqual(by_number("DEN")["0"], "Christian Braun")
        self.assertEqual(by_number("DEN")["8"], "Rui Hachimura")
        self.assertEqual(by_number("LAC")["32"], "Aaron Gordon")
        self.assertEqual(by_number("TOR")["11"], "Tyreke Key")
        self.assertEqual(by_number("IND")["8"], "Blake Wesley")


if __name__ == "__main__":
    unittest.main()
