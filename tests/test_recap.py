"""Independently audit the replay, its cutoff, and date-specific updates."""
from datetime import date, datetime, timedelta
import json
from statistics import fmean
import unittest
from unittest.mock import patch

import engine
from engine.recap import predict, REPORT, STATS
from engine.season import finals
from schedule import EASTERN
import status_feed


class RecapTests(unittest.TestCase):
    def test_scores_players_and_errors(self):
        report = json.loads(REPORT.read_text(encoding="utf-8"))
        self.assertEqual(report["version"], engine.VERSION)
        games = report["games"]
        final = {g["gameId"]: g for g in finals()}
        self.assertCountEqual([g["gameId"] for g in games], list(final))
        hits, errors, base, active, simple = [], [], [], [], []
        for g in games:
            result = final[g["gameId"]]
            self.assertEqual(g["actual"], [result["homePts"], result["awayPts"]])
            self.assertEqual(g["availability"], engine.lookup(g["date"], g["home"], g["away"]))
            hits.append((g["homeWin"] - .5) * (g["actual"][0] - g["actual"][1]) > 0)
            for i, team in enumerate((g["home"], g["away"])):
                rows = [p for p in g["players"] if p["team"] == team]
                self.assertAlmostEqual(sum(p["forecast"][0] for p in rows), g["forecast"][i])
                prior = engine.season().teams[team]
                base.append(abs(fmean(r["score"] for r in prior) - g["actual"][i]))
                errors.append(abs(g["forecast"][i] - g["actual"][i]))
                for p in rows:
                    line = result["players"][team].get(p["id"])
                    self.assertEqual(p["actual"], [line[k] if line else 0 for k in STATS])
                    self.assertEqual(p["played"], bool(line))
                    self.assertEqual(p["forecast"][3] == 0, p["status"] == "Out")
                    if line and p["id"] in engine.season().players:
                        history = engine.season().players[p["id"]]
                        active.append(abs(p["forecast"][0] - line["pts"]))
                        simple.append(abs(fmean(h["line"]["pts"] for h in history) - line["pts"]))
        s = report["summary"]
        self.assertEqual((s["n"], s["correct"], s["matched"]), (15, sum(hits), len(active)))
        self.assertAlmostEqual(s["mae"], fmean(errors))
        self.assertAlmostEqual(s["naiveMae"], fmean(base))
        self.assertAlmostEqual(s["activeMae"][0], fmean(active))
        self.assertAlmostEqual(s["baselineMae"][0], fmean(simple))

    def test_lakers_replay_never_reads_last_nights_box(self):
        with patch("engine.season.finals", side_effect=AssertionError("Future outcomes read")):
            prediction = predict("LAL", "DEN")
        saved = json.loads(REPORT.read_text(encoding="utf-8"))
        game = next(g for g in saved["games"] if g["home"] == "LAL")
        self.assertEqual(prediction["forecast"], game["forecast"])
        self.assertEqual(prediction["homeWin"], game["homeWin"])
        for p, q in zip(prediction["players"], game["players"], strict=True):
            self.assertEqual(p["forecast"], q["forecast"])

    @patch.dict("os.environ", {"TENDENCY_OFFLINE": "0"})
    def test_current_report_checked_once_per_quarter_and_only_for_eligible_dates(self):
        status_feed._check.cache_clear()
        status_feed._latest.cache_clear()
        self.addCleanup(status_feed._latest.cache_clear)
        self.addCleanup(status_feed._check.cache_clear)
        now = datetime(2026, 12, 24, 17, 17, tzinfo=EASTERN)
        day = date(2026, 12, 25)
        with patch("status_feed.parse") as pdf, patch("status_feed.for_game", return_value=("key", None)) as fetch:
            for i in (0, 3, 16):
                self.assertIsNone(status_feed.report_for(day, "LAL", "PHI", now + timedelta(minutes=i)))
            self.assertEqual(pdf.call_count, 2)
            self.assertEqual(fetch.call_count, 2)
            self.assertEqual(pdf.call_args.args[0].minute, 30)
            self.assertIsNone(status_feed.report_for(date(2026, 12, 30), "GSW", "HOU", now))
            self.assertTrue(status_feed.report_for(date(2026, 12, 23), "LAL", "DEN", now))
            self.assertEqual(pdf.call_count, 2)
