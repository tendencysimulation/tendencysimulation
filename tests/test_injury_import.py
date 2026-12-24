"""Verify the saved reports without downloading PDFs or importing pdfplumber."""
from collections import Counter
from datetime import datetime, timedelta
from unittest import TestCase
from unittest.mock import patch

from engine.availability import reports, unavailable
from engine.league import ROSTERS
from engine.season import season
from scripts.import_injuries import BASE, FORMAT, for_game, normalize, players


class InjuryImportTests(TestCase):
    def test_entire_slate_and_all_histories(self):
        records = reports()
        current = [r for k, r in records.items() if k.startswith("2026-12-23/")]
        self.assertEqual(len(current), 15)
        self.assertCountEqual([t for r in current for t in r["teams"]], list(ROSTERS))
        statuses = [s for r in current for group in r["teams"].values() for s in group.values()]
        self.assertEqual(Counter(statuses), {"Out": 123, "Available": 33})
        for report in current:
            for team, rows in report["teams"].items():
                self.assertTrue(set(rows) <= {p["id"] for p in ROSTERS[team]})
        for fixture in season().fixtures:
            if fixture["date"] < "2026-12-10":
                continue
            home, away = fixture["home"], fixture["away"]
            report = records[fixture["date"] + "/" + home + "-" + away]
            for team in (home, away):
                appearances = season().lines[fixture["gameId"], team]
                self.assertFalse(unavailable(report, team).intersection(appearances))

    def test_source_timestamps(self):
        for key, report in reports().items():
            at = datetime.fromisoformat(report["asOf"])
            tipoff = datetime.fromisoformat(report["tipoff"])
            self.assertEqual(BASE + at.strftime(FORMAT), report["source"])
            self.assertLess(at, tipoff)
            if key[:10] <= "2026-12-23":
                self.assertEqual(tipoff - at, timedelta(minutes=15))

    def test_name_variants(self):
        index = players()
        self.assertEqual(index["POR", normalize("Hansen Yang")], "1642905")
        self.assertEqual(normalize("Chris Cenac Jr."), normalize("Christopher Cenac Jr."))
        self.assertEqual(normalize("Luka Dončić"), normalize("Luka Doncic"))

    @patch("scripts.import_injuries.parse")
    def test_only_out_affects_the_rotation(self, parse):
        statuses = ["Questionable", "Available", "Out", "Probable", "Doubtful"]
        lookup = {("DEN", str(i)): str(i) for i in range(len(statuses))}
        rows = {str(i): status for i, status in enumerate(statuses)}
        parse.return_value = {"2026-12-23/LAL-DEN": ("10:00(ET)", {"DEN": rows})}
        tip = datetime.fromisoformat("2026-12-23T22:00:00-05:00")
        _, report = for_game("LAL", "DEN", tip, tip + timedelta(days=1), lookup)
        parse.assert_called_once_with(tip - timedelta(minutes=15))
        self.assertEqual(unavailable(report, "DEN"), {"2"})
        self.assertEqual(unavailable(report, "LAL"), set())
        with self.assertRaisesRegex(ValueError, "Unmatched player"):
            for_game("LAL", "DEN", tip, tip, {})
        with self.assertRaisesRegex(ValueError, "Wrong tipoff"):
            for_game("LAL", "DEN", tip + timedelta(minutes=30), tip, lookup)
