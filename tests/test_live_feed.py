"""Offline scoreboard and daily archive regression checks."""
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import game_feed
import sync_games
from engine.season import finals


DAY = date(2026, 12, 25)
NOW = datetime(2026, 12, 25, 22, tzinfo=timezone.utc)


def game(gid="990101", **changes):
    row = dict(gameId=gid, home="LAL", away="DEN", tipoff="2026-12-25T17:00:00-05:00",
               venue="", state="live", detail="Q1", homeScore=15, awayScore=18)
    return {**row, **changes}


class LiveFeedTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.dict("os.environ", {"TENDENCY_OFFLINE": "0", "BALLDONTLIE_API_KEY": ""}))
        self.enterContext(patch.object(game_feed, "CACHE", self.root))
        self.enterContext(patch.object(game_feed, "_memory", {}))
        self.fetch = self.enterContext(patch.object(game_feed, "fetch_day"))

    def test_shared_live_cache_and_refresh(self):
        self.fetch.side_effect = [[game()], [game(homeScore=21)]]
        for seconds in (0, 1, 29):
            listing = game_feed.get_day(DAY, NOW + timedelta(seconds=seconds))
            self.assertEqual(listing["games"][0]["homeScore"], 15)
        self.assertEqual(self.fetch.call_count, 1)
        current = game_feed.get_day(DAY, NOW + timedelta(seconds=31))
        self.assertEqual(self.fetch.call_count, 2)
        self.assertEqual(current["games"][0]["homeScore"], 21)
        self.assertEqual(current["feedState"], "current")

    def test_outage_keeps_disk_snapshot_and_its_timestamp(self):
        self.fetch.side_effect = [[game()], OSError(), [], [game(homeScore=25)]]
        first = game_feed.get_day(DAY, NOW)
        game_feed._memory.clear()  # Simulate a server restart.
        with self.assertLogs(game_feed._log, level="WARNING"):
            for seconds in (31, 92):
                fallback = game_feed.get_day(DAY, NOW + timedelta(seconds=seconds))
                self.assertEqual(fallback["feedState"], "cached")
                self.assertEqual(fallback["games"], first["games"])
                self.assertEqual(fallback["asOf"], first["asOf"])
        recovered = game_feed.get_day(DAY, NOW + timedelta(seconds=153))
        self.assertEqual(recovered["feedState"], "current")
        self.assertEqual(recovered["games"][0]["homeScore"], 25)

    def test_offline_never_polls(self):
        with patch.dict("os.environ", {"TENDENCY_OFFLINE": "1"}):
            self.assertEqual(game_feed.get_day(DAY, NOW)["feedState"], "offline")
        self.fetch.assert_not_called()

    def test_partial_feed_cannot_erase_a_result(self):
        final = game(state="final", detail="Final", homeScore=103, awayScore=99)
        other = game("990102", home="GSW", away="PHX")
        self.fetch.side_effect = [[final, other], [other], [game(), other]]
        current = game_feed.get_day(DAY, NOW)
        with self.assertLogs(game_feed._log, level="WARNING"):
            for seconds in (31, 92):
                stale = game_feed.get_day(DAY, NOW + timedelta(seconds=seconds))
                self.assertEqual(stale["games"], current["games"])
                self.assertEqual(stale["feedState"], "cached")


class DailySyncTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch("engine.season.UPDATES", self.root))
        self.box = self.enterContext(patch.object(sync_games, "_verified_box"))
        self.calendar = self.enterContext(patch.object(sync_games, "read_calendar"))
        self.calendar.return_value = {DAY: [game()]}
        self.result = dict(next(g for g in finals() if g["home"] == "LAL"),
                           date=DAY.isoformat(), gameId="990101")
        self.final = game(state="final", detail="Final", homeScore=self.result["homePts"],
                          awayScore=self.result["awayPts"])

    def sync(self, games, state="current", day=DAY, today=DAY):
        return sync_games.sync_day(day, dict(feedState=state, date=day.isoformat(), games=games),
                                   today, directory=self.root)

    def test_no_incomplete_or_stale_slate(self):
        self.assertFalse(self.sync([self.final], "cached"))
        self.assertFalse(self.sync([self.final], "saved"))
        self.assertFalse(self.sync([game()]))
        self.assertFalse(self.sync([game(state="postponed", detail="Suspended")]))
        with self.assertLogs(sync_games._log, level="WARNING"):
            self.assertFalse(self.sync([], today=DAY + timedelta(days=1)))
        self.assertFalse(self.sync([self.final], today=DAY - timedelta(days=1)))
        self.box.assert_not_called()
        self.assertEqual(list(self.root.iterdir()), [])

    def test_off_day_advances_only_after_midnight(self):
        off = DAY - timedelta(days=1)
        self.assertFalse(self.sync([], day=off, today=off))
        self.assertTrue(self.sync([], day=off))
        self.assertEqual(json.loads((self.root / f"{off}.json").read_text()), [])
        self.box.assert_not_called()

    def test_invalid_box_never_publishes_and_success_is_immutable(self):
        self.box.return_value = dict(self.result, homePts=0)
        with self.assertRaises(ValueError):
            self.sync([self.final])
        self.assertEqual(list(self.root.iterdir()), [])
        self.box.return_value = self.result
        self.assertTrue(self.sync([self.final]))
        target = self.root / f"{DAY}.json"
        self.assertEqual(list(self.root.iterdir()), [target])
        self.assertEqual(json.loads(target.read_text(encoding="utf-8")), [self.result])
        self.box.return_value = dict(self.result, source="revised")
        self.sync([self.final])
        self.assertEqual(json.loads(target.read_text(encoding="utf-8")), [self.result])
