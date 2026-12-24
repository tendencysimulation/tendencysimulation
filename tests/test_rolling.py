"""Append-only daily finals must never change a same-day pregame forecast."""
from copy import deepcopy
from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import engine
from engine.season import finals, validate_finals


class RollingTests(unittest.TestCase):
    def setUp(self):
        self.archive = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch("engine.season.UPDATES", self.archive))
        # Repurpose a verified box in a private directory to exercise rollover.
        self.fixture = deepcopy(next(g for g in finals() if g["home"] == "LAL"))
        self.fixture.update(gameId="990001", date="2026-12-25")

    def publish(self, day, games):
        path = self.archive / (day + ".json")
        path.write_text(json.dumps(games), encoding="utf-8")
        return path

    def test_each_day_hits_only_earlier_complete_archives(self):
        self.assertEqual(engine.data_revision("2026-12-23"), "2026-12-22")
        self.assertEqual(engine.data_revision("2026-12-24"), "2026-12-23")
        self.publish("2026-12-25", [self.fixture])
        # A gap holds back later files. A published off-day closes the gap.
        self.assertEqual(engine.data_revision("2026-12-26"), "2026-12-23")
        self.publish("2026-12-24", [])
        self.assertEqual(engine.data_revision("2026-12-25"), "2026-12-24")
        self.assertEqual(engine.data_revision("2026-12-26"), "2026-12-25")
        before = engine.history(day="2026-12-25")
        self.assertEqual(before["dataRevision"], "2026-12-24")
        self.assertEqual(before["lastGameDate"], "2026-12-23")
        self.assertEqual(before["sampleSize"], 452)
        self.assertEqual(engine.history(revision="2026-12-22")["sampleSize"], 437)
        self.assertEqual(engine.history(day="2026-12-24")["sampleSize"], 452)
        with self.assertRaises(ValueError):
            engine.history(day="2026-12-25", revision="2026-12-25")
        with self.assertRaises(ValueError):
            engine.simulate(100, 1, day="2026-12-27", revision="2026-12-26")

    def test_new_finals_refit_in_process_while_pinned_batches_replay(self):
        self.publish("2026-12-24", [])
        day = "2026-12-27"
        before = engine.history(day=day)
        first = engine.simulate(100, 42, day=day)
        stream = engine.simulate_chunks(100, 42, day=day)
        path = self.publish("2026-12-25", [self.fixture])
        after = engine.history(day=day)
        self.assertEqual(after["sampleSize"], 453)
        self.assertEqual(after["lastGameDate"], "2026-12-25")
        self.assertEqual(after["dataRevision"], "2026-12-25")
        self.assertAlmostEqual(datetime.fromisoformat(after["asOf"]).timestamp(),
                               path.stat().st_mtime, delta=1)
        self.assertEqual(after["teams"][0]["games"][-1]["gameId"], "990001")
        self.assertEqual(len(after["teams"][0]["players"][0]["games"]), 26)
        self.assertEqual(after["forecast"]["meetings"], before["forecast"]["meetings"] + 1)
        self.assertNotEqual(after["forecast"]["scores"], before["forecast"]["scores"])
        self.assertNotEqual(first.summary(), engine.simulate(100, 42, day=day).summary())
        self.assertEqual(first.summary(), engine.Batch.combine(list(stream)).summary())
        pinned = before["dataRevision"]
        self.assertEqual(engine.history(day=day, revision=pinned), before)
        self.assertEqual(first.summary(), engine.simulate(100, 42, day=day, revision=pinned).summary())

    def test_archive_rejects_invalid_and_duplicated_data(self):
        day = self.fixture["date"]
        validate_finals(day, [])
        validate_finals(day, [self.fixture])
        bad_shooting = deepcopy(self.fixture)
        bad_shooting["players"]["LAL"]["1629029"]["fga"] = 0
        for bad in (None, {}, [None], [self.fixture, self.fixture], [bad_shooting],
                    [dict(self.fixture, homePts=0)], [dict(self.fixture, date="2026-12-26")],
                    [dict(self.fixture, ot=1)]):
            with self.assertRaises(ValueError):
                validate_finals(day, bad)
        self.publish("2026-12-24", [])
        self.publish(day, [dict(self.fixture, gameId=finals()[0]["gameId"])])
        with self.assertRaises(ValueError):
            engine.history(day="2026-12-26")
