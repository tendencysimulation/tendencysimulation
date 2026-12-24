"""Audit the independent December 23 outcomes without a network request."""
import csv
import json
import unittest
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
DAY = "2026-12-23"


class FinalsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.games = json.loads((DATA / f"finals-{DAY}.json").read_text(encoding="utf-8"))

    def test_entire_slate_and_no_overlap_with_training_games(self):
        with (DATA / "schedule.csv").open(encoding="utf-8", newline="") as f:
            fixtures = [(r["home"], r["away"]) for r in csv.DictReader(f) if r["date"] == DAY]
        with (DATA / f"games-{DAY}.csv").open(encoding="utf-8", newline="") as f:
            training = list(csv.DictReader(f))
        self.assertTrue(all(r["date"] < DAY for r in training))
        self.assertEqual(len(self.games), 15)
        self.assertCountEqual(fixtures, [(g["home"], g["away"]) for g in self.games])
        self.assertEqual({g["gameId"] for g in self.games}, {str(i) for i in range(401910172, 401910187)})
        self.assertFalse({g["gameId"] for g in self.games} & {r["game_id"] for r in training})

    def test_all_box_scores_and_roster_identities(self):
        with (DATA / f"rosters-{DAY}.csv").open(encoding="utf-8", newline="") as f:
            names = {r["nba_id"]: (r["team"], r["name"]) for r in csv.DictReader(f)}
        players = set()
        for g in self.games:
            self.assertEqual(g["date"], DAY)
            self.assertEqual(g["source"], "https://www.espn.com/nba/boxscore/_/gameId/" + g["gameId"])
            self.assertNotEqual(g["homePts"], g["awayPts"])
            self.assertEqual(g["homeRegPts"] == g["awayRegPts"], bool(g["ot"]))
            self.assertEqual(set(g["players"]), {g["home"], g["away"]})
            for side in ("home", "away"):
                team = g[side]
                lines = g["players"][team]
                self.assertEqual(sum(p["pts"] for p in lines.values()), g[side + "Pts"])
                self.assertLessEqual(g[side + "RegPts"], g[side + "Pts"])
                if not g["ot"]:
                    self.assertEqual(g[side + "RegPts"], g[side + "Pts"])
                self.assertLessEqual(abs(sum(p["min"] for p in lines.values()) - 240 - 25 * g["ot"]), 2)
                for pid, p in lines.items():
                    self.assertEqual(names[pid], (team, p["name"]))
                    self.assertNotIn(pid, players)
                    players.add(pid)
                    self.assertEqual(p["pts"], 2 * p["fgm"] + p["tpm"] + p["ftm"])
                    self.assertTrue(0 <= p["fgm"] - p["tpm"] <= p["fga"] - p["tpa"])
                    self.assertTrue(0 <= p["oreb"] <= p["reb"])
        self.assertEqual(len(players), 343)
        self.assertEqual(sum(g["homePts"] + g["awayPts"] for g in self.games), 3358)

    def test_overtime_and_lakers_spot_checks(self):
        overtime, = [g for g in self.games if g["ot"]]
        self.assertEqual((overtime["home"], overtime["away"], overtime["ot"]), ("BOS", "POR", 1))
        self.assertEqual((overtime["homeRegPts"], overtime["awayRegPts"]), (90, 90))
        self.assertEqual((overtime["homePts"], overtime["awayPts"]), (107, 104))
        lal, = [g for g in self.games if g["home"] == "LAL"]
        self.assertEqual((lal["homePts"], lal["awayPts"]), (110, 132))
        luka = lal["players"]["LAL"]["1629029"]
        self.assertEqual([luka[key] for key in ("min", "pts", "reb", "ast")], [24, 24, 2, 8])
