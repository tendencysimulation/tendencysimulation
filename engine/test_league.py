"""Cross-team source consistency and accounting checks."""
from collections import Counter
import csv
from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

import numpy as np
from numpy.testing import assert_array_equal

from . import TEAMS, _fit, history, simulate
from .availability import reports as injury_reports, unavailable
from .league import ROSTERS
from .season import DATA, load_season, season


class LeagueTests(unittest.TestCase):
    def test_unknown_or_repeated_team(self):
        for home, away in (("BOS", "BOS"), ("", "ATL"), ("NYK", "XYZ")):
            with self.assertRaises(ValueError):
                history(home, away)
            with self.assertRaises(ValueError):
                simulate(100, 42, home, away)

    def test_default_matchup(self):
        self.assertEqual(history(), history("LAL", "DEN"))
        self.assertEqual(simulate(100, 42).summary(), simulate(100, 42, "LAL", "DEN").summary())

    def test_all_teams_home_and_away(self):
        codes = list(TEAMS)
        self.assertEqual(len(codes), 30)
        names, ids, scorelines = set(), set(), set()
        for home, away in zip(codes, codes[1:] + codes[:1]):
            with self.subTest(home=home, away=away):
                match = history(home, away)
                a, b = match["teams"]
                self.assertEqual([a["code"], b["code"]], [home, away])
                self.assertEqual([b, a], history(away, home)["teams"])
                self.assertEqual(a["name"], TEAMS[home])
                profiles = [{k: p[k] for k in ("id", "name", "position", "number", "twoWay")}
                            for p in a["players"]]
                self.assertEqual(profiles, ROSTERS[home])
                self.assertIn(len(a["players"]), (17, 18))
                self.assertEqual(len({p["number"] for p in a["players"]}), len(a["players"]))
                names.update(p["name"] for p in a["players"])
                ids.update(p["id"] for p in a["players"])
                self.assertTrue(27 <= len(a["games"]) <= 31)
                self.assertTrue(all(g["opponent"] in TEAMS and g["opponent"] != home
                                    for g in a["games"]))
                meetings = [g for g in a["games"] if g["opponent"] == away]
                self.assertEqual(history(home, away)["forecast"]["meetings"], len(meetings))
                reverse = {g["gameId"]: g for g in b["games"] if g["opponent"] == home}
                self.assertEqual(set(reverse), {g["gameId"] for g in meetings})
                for g in meetings:
                    h = reverse[g["gameId"]]
                    self.assertEqual(g["date"], h["date"])
                    self.assertEqual(g["regulationPossessions"], h["regulationPossessions"])
                    self.assertNotEqual(g["home"], h["home"])
                    self.assertEqual(g["score"], h["against"])
                    self.assertEqual(h["score"], g["against"])

                batch = simulate(100, 11, home, away)
                scorelines.add(tuple(batch.lines[0]["pts"].sum(1)))
                for i, lines in enumerate(batch.lines):
                    other = batch.lines[1 - i]
                    assert_array_equal(batch.reg_minutes[i].sum(1), 240)
                    team = (a, b)[i]
                    statuses = (match["availability"] or {}).get("teams", {}).get(team["code"], {})
                    for j, player in enumerate(team["players"]):
                        active = statuses.get(player["id"]) != "Out"
                        assert_array_equal(lines["min"][:, j] > 0, active)
                    self.assertTrue(np.all(lines["min"] <= 48 + 5 * batch.ot[:, None]))
                    assert_array_equal(lines["min"].sum(1), 240 + batch.ot * 25)
                    assert_array_equal(lines["pts"], lines["fgm"] * 2 + lines["tpm"] + lines["ftm"])
                    plays = lines["fga"] + lines["tov"] + lines["fta"] // 2
                    assert_array_equal((plays - lines["oreb"]).sum(1), batch.possessions)
                    defensive = (other["reb"] - other["oreb"]).sum(1)
                    misses = (lines["fga"] - lines["fgm"]).sum(1) + batch.missed_final_ft[i]
                    assert_array_equal(lines["oreb"].sum(1) + defensive + batch.team_rebounds[1 - i], misses)
                    self.assertTrue(np.all(lines["ast"].sum(1) <= lines["fgm"].sum(1)))
        self.assertEqual(len(names), 527)
        self.assertEqual(len(ids), 527)
        self.assertEqual(len(scorelines), 30)

    def test_only_explicit_out_removes_a_player(self):
        status = {"10": "Questionable", "11": "Doubtful", "12": "Probable",
                  "13": "Available", "14": "Out"}
        report = {"teams": {"ATL": status}}
        self.assertEqual(unavailable(report, "ATL"), {"14"})
        self.assertFalse(unavailable(report, "DEN"))
        self.assertFalse(unavailable(None, "ATL"))

    def test_rejects_reports_at_or_after_tipoff_and_incorrect_game_date(self):
        key = "2026-12-23/LAL-DEN"
        original = injury_reports()[key]
        with TemporaryDirectory() as directory:
            path = Path(directory) / "injuries.json"
            for change in ({"asOf": original["tipoff"]}, {"asOf": "2026-12-24T03:01:00Z"},
                           {"tipoff": "2026-12-24T22:00:00-05:00"}):
                with self.subTest(change=change), patch("engine.availability.DATA", path):
                    path.write_text(json.dumps({key: original | change}), encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, "Invalid injury report"):
                        injury_reports.__wrapped__()  # Avoid changing the shared snapshot cache.

    def test_december_23_injury_reports_cover_every_rotation_and_draw(self):
        # Read the actual schedule and raw reports separately from engine lookup.
        day = "2026-12-23"
        with DATA.with_name("schedule.csv").open(newline="", encoding="utf-8") as src:
            fixtures = [r for r in csv.DictReader(src) if r["date"] == day]
        reports = json.loads(DATA.with_name("injuries.json").read_text(encoding="utf-8-sig"))
        self.assertEqual(len(fixtures), 15)
        covered, eligible, ruled_out = set(), set(), set()
        for game in fixtures:
            home, away = game["home"], game["away"]
            key = f"{day}/{home}-{away}"
            with self.subTest(game=key):
                record = reports[key]
                report_time = datetime.fromisoformat(record["asOf"])
                tip = datetime.fromisoformat(day + "T" + game["et"]).replace(
                    tzinfo=ZoneInfo("America/New_York"))
                self.assertEqual(datetime.fromisoformat(record["tipoff"]), tip)
                self.assertLess(report_time, tip)
                self.assertEqual(set(record["teams"]), {home, away})
                self.assertEqual(history(home, away, day)["availability"], record)
                models, _ = _fit(home, away, day)
                draws = simulate(1_000, 42, home, away, day)
                for i, team in enumerate((home, away)):
                    covered.add(team)
                    statuses = record["teams"][team]
                    roster = [p["id"] for p in ROSTERS[team]]
                    self.assertLessEqual(statuses.keys(), set(roster))
                    assert_array_equal(draws.reg_minutes[i].sum(1), 240)
                    assert_array_equal(draws.lines[i]["min"].sum(1), 240 + 25 * draws.ot)
                    for j, pid in enumerate(roster):
                        out = statuses.get(pid) == "Out"
                        (ruled_out if out else eligible).add(pid)
                        # Test the full support, including very low-weight rotations.
                        assert_array_equal(models[i].rotations[:, j] > 0, not out, err_msg=pid)
                        assert_array_equal(draws.reg_minutes[i][:, j] > 0, not out, err_msg=pid)
                        assert_array_equal(draws.lines[i]["min"][:, j] > 0, not out, err_msg=pid)
                        if out:
                            for series in draws.lines[i].values():
                                assert_array_equal(series[:, j], 0, err_msg=pid)
        self.assertEqual(covered, set(TEAMS))
        self.assertTrue(ruled_out)
        self.assertIn("1629029", eligible)
        self.assertEqual(len(eligible | ruled_out), 527)

    def test_missing_report_cannot_inherit_outs_or_drop_players_without_history(self):
        # A later, different opponent has no published report in this snapshot.
        day = "2026-12-29"
        match = history("LAL", "HOU", day)
        self.assertIsNone(match["availability"])
        batch = simulate(100, 42, "LAL", "HOU", day)
        self.assertTrue(any(not p["games"] for team in match["teams"] for p in team["players"]))
        for minutes in batch.reg_minutes:
            self.assertTrue(np.all(minutes > 0))
            assert_array_equal(minutes.sum(1), 240)

    def test_december_23_finals_are_only_appended_to_the_later_snapshot(self):
        earlier, later = season(), season(updated=True)
        self.assertEqual(len(earlier.fixtures), 437)
        self.assertEqual(len(later.fixtures), 452)
        self.assertEqual(earlier.fixtures, later.fixtures[:437])
        for key, box in earlier.lines.items():
            self.assertEqual(box, later.lines[key])
        self.assertEqual(len(later.lines) - len(earlier.lines), 30)
        for team in TEAMS:
            self.assertEqual(earlier.teams[team], later.teams[team][:-1])
            self.assertEqual(later.teams[team][-1]["date"], "2026-12-23")
        self.assertEqual(len(earlier.players["1629029"]), 24)
        self.assertEqual(len(later.players["1629029"]), 25)
        self.assertEqual(sum(g["line"]["pts"] for g in later.players["1629029"]), 900)

    def test_december_23_snapshot_integrity(self):
        data = season()
        self.assertEqual(len(data.fixtures), 437)
        self.assertEqual(len(data.players), 501)
        self.assertEqual(sum(len(games) for games in data.players.values()), 9613)
        days = [g["date"] for g in data.fixtures]
        self.assertEqual(days, sorted(days))
        self.assertEqual((days[0], days[-1]), ("2026-10-20", "2026-12-22"))
        self.assertEqual(Counter(g["ot"] for g in data.fixtures), {0: 420, 1: 16, 2: 1})
        self.assertNotIn("401909456", {g["gameId"] for g in data.fixtures})  # Cup championship
        self.assertEqual(len(data.lines), 874)
        for g in data.fixtures:
            gid, home, away = g["gameId"], g["home"], g["away"]
            self.assertTrue(set(data.lines[gid, home]).isdisjoint(data.lines[gid, away]))
            self.assertEqual(g["homeRegPts"] == g["awayRegPts"], g["ot"] > 0)
            for side in ("home", "away"):
                lines = data.lines[gid, g[side]].values()
                self.assertEqual(sum(line["pts"] for line in lines), g[side + "Pts"])
                self.assertLessEqual(abs(sum(line["min"] for line in lines) - 240 - 25 * g["ot"]), 3)
                self.assertTrue(g[side + "RegPts"] <= g[side + "Pts"])
        for code, games in data.teams.items():
            self.assertEqual(len(games), len({g["date"] for g in games}))
            for game in games:
                self.assertEqual(game["team"], code)
                lines = data.lines[game["gameId"], code].values()
                self.assertEqual(game["score"], sum(line["pts"] for line in lines))
                self.assertLess(game["date"], "2026-12-23")

    def test_appearances_stay_distinct_from_missing_games(self):
        current = {p["id"]: p for code in TEAMS
                   for p in history(code, "LAL" if code != "LAL" else "DEN")["teams"][0]["players"]}
        no_logs = {pid for pid, player in current.items() if not player["games"]}
        self.assertEqual(len(no_logs), 33)
        self.assertEqual(no_logs, current.keys() - season().players.keys())
        self.assertEqual(len(season().players.keys() - current.keys()), 7)
        self.assertTrue(all(pid.isdigit() for pid in current))
        self.assertEqual(current["1641751"]["games"], [])  # Arthur Kaluma
        rounded = [g for games in season().players.values() for g in games if g["line"]["min"] == 0]
        self.assertEqual(len(rounded), 32)
        # An actual Lakers appearance is distinct from a team game.
        luka = current["1629029"]["games"]
        self.assertEqual(len(luka), 24)
        self.assertEqual(len(season().teams["LAL"]), 29)
        self.assertEqual(sum(g["line"]["pts"] for g in luka), 876)
        self.assertEqual(luka[-1]["gameId"], "401910167")
        self.assertEqual([luka[-1]["line"][k] for k in ("min", "pts", "reb", "ast")], [36, 39, 6, 7])

    def test_player_history_follows_trades_but_team_results_do_not(self):
        den, lac = history("DEN", "LAC")["teams"]
        players = {p["name"]: (t["code"], p) for t in (den, lac) for p in t["players"]}
        for name, current, counts in (
            ("Rui Hachimura", "DEN", {"LAC": 22, "DEN": 2}),
            ("Aaron Gordon", "LAC", {"DEN": 23, "LAC": 1}),
            ("Zeke Nnaji", "LAC", {"DEN": 7}),
        ):
            team, player = players[name]
            self.assertEqual(team, current)
            self.assertEqual(Counter(g["team"] for g in player["games"]), counts)
            for game in player["games"]:
                original = season().lines[game["gameId"], game["team"]]
                self.assertEqual(original[player["id"]], game["line"])
                self.assertNotIn(player["id"], season().lines[game["gameId"], game["opponent"]])

    def test_rejects_post_cutoff_incomplete_duplicate_and_inconsistent_logs(self):
        with DATA.open(encoding="utf-8") as src:
            header, row = next(src), next(src)
        values = row.rstrip().split(",")
        with TemporaryDirectory() as folder:
            path = Path(folder) / "games.csv"
            for field, bad, message in (("date", "2026-12-23", "Out-of-scope"),
                                        ("date", "2026-12-24", "Out-of-scope"),
                                        ("date", "2026-10-19", "Out-of-scope"),
                                        ("pts", "-1", "Inconsistent line"),
                                        ("fga", "0", "Inconsistent line")):
                with self.subTest(field=field, value=bad):
                    corrupt = values.copy()
                    corrupt[header.strip().split(",").index(field)] = bad
                    path.write_text(header + ",".join(corrupt), encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, message):
                        load_season(path)
            path.write_text(header + row + row, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                load_season(path)
            path.write_text(header, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Incomplete"):
                load_season(path)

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
