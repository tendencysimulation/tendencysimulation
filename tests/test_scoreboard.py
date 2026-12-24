"""Exercise public scoreboard decoding with isolated, offline responses."""
from copy import deepcopy
from datetime import date
from io import BytesIO
import json
from unittest import TestCase
from unittest.mock import patch

from scoreboard import fetch_day


DAY = date(2026, 12, 23)


def sample(name="STATUS_SCHEDULED", state="pre", period=0, clock="0.0"):
    status = {"period": period, "displayClock": clock,
              "type": {"name": name, "completed": name == "STATUS_FINAL", "state": state}}
    teams = [{"team": {"abbreviation": code}, "homeAway": side, "score": str(sum(points)),
              "linescores": [{"displayValue": str(v)} for v in points]}
             for side, code, points in [("away", "UTAH", [22, 28, 25, 25, 8]),
                                        ("home", "GS", [26, 24, 22, 28, 5])]]
    game = {"id": "12345", "date": "2026-12-24T03:30Z", "status": status,
            "type": {"abbreviation": "STD"}, "timeValid": True,
            "competitors": teams, "venue": {"fullName": "Test Arena"}}
    event = {"id": game["id"], "date": game["date"], "status": status,
             "season": {"year": 2027, "type": 2}, "competitions": [game]}
    league = {"slug": "nba", "season": {"year": 2027, "type": {"type": 2}},
              "calendarIsWhitelist": True, "calendar": ["2026-12-23T08:00Z"]}
    return {"leagues": [league], "events": [event]}


def fetch(http, data, day=DAY):
    http.return_value = BytesIO(json.dumps(data).encode())
    return fetch_day(day)


@patch("scoreboard.urlopen")
class ScoreboardTests(TestCase):
    def test_timezone_aliases_and_pregame_scores(self, http):
        game, = fetch(http, sample())
        self.assertEqual(game, dict(home="GSW", away="UTA", venue="Test Arena",
                                    gameId="12345", state="scheduled", detail="Scheduled",
                                    homeScore=None, awayScore=None,
                                    tipoff="2026-12-23T22:30:00-05:00"))
        self.assertIn("dates=20261223&limit=100", http.call_args.args[0])
        self.assertGreater(http.call_args.kwargs["timeout"], 0)
        data = sample()
        data["events"][0]["competitions"][0]["timeValid"] = False
        self.assertEqual(fetch(http, data)[0]["tipoff"], "")

    def test_live_breaks_and_final(self, http):
        for name, phase, period, clock, detail in [
            ("STATUS_IN_PROGRESS", "in", 1, "12:00", "Q1 · 12:00"),
            ("STATUS_HALFTIME", "in", 2, "0:00", "Halftime"),
            ("STATUS_END_PERIOD", "in", 3, "0:00", "End Q3"),
            ("STATUS_IN_PROGRESS", "in", 4, "13.9", "Q4 · 13.9"),
            ("STATUS_IN_PROGRESS", "in", 6, "1:00", "2OT · 1:00"),
            ("STATUS_FINAL", "post", 5, "0.0", "Final/OT"),
        ]:
            with self.subTest(detail=detail):
                game, = fetch(http, sample(name, phase, period, clock))
                self.assertEqual(game["detail"], detail)
                self.assertEqual(game["state"], "live" if phase == "in" else "final")
                self.assertEqual((game["homeScore"], game["awayScore"]), (105, 108))

    def test_disrupted_games_cannot_be_mistaken_for_finals(self, http):
        for name, state in [("DELAYED", "delayed"), ("POSTPONED", "postponed"),
                            ("SUSPENDED", "postponed"), ("CANCELED", "cancelled")]:
            game, = fetch(http, sample("STATUS_" + name))
            self.assertEqual(game["state"], state)
            self.assertIsNone(game["homeScore"])
            self.assertIsNone(game["awayScore"])

    def test_verified_off_days_only(self, http):
        data = sample()
        data["events"] = []
        self.assertEqual(fetch(http, data, date(2026, 12, 24)), [])
        with self.assertRaises(ValueError):
            fetch(http, data)

    def test_incomplete_duplicate_and_nonregular_events_rejected(self, http):
        for change in ("outside", "incomplete", "duplicate", "unknown", "cup", "playoff", "score"):
            data = sample("STATUS_FINAL", "post", 5)
            event = data["events"][0]
            game = event["competitions"][0]
            if change == "outside":
                event["date"] = game["date"] = "2026-12-25T03:30Z"
            elif change == "incomplete":
                game["competitors"].pop()
            elif change == "duplicate":
                data["events"].append(deepcopy(event))
            elif change == "unknown":
                game["competitors"][0]["team"]["abbreviation"] = "XXX"
            elif change == "cup":
                game["type"]["abbreviation"] = "CC"
            elif change == "playoff":
                event["season"]["type"] = 3
            else:
                game["competitors"][1]["score"] = "120"
            with self.subTest(change=change), self.assertRaises(ValueError):
                fetch(http, data)

    def test_upstream_failures_are_redacted(self, http):
        http.side_effect = TimeoutError("private server status")
        with self.assertRaisesRegex(ValueError, "^ESPN scoreboard unavailable$"):
            fetch_day(DAY)
