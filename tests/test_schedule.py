import unittest
from datetime import date, datetime
from unittest.mock import patch

from schedule import get_schedule, read_calendar, schedule_window, ScheduleUnavailable, _provider


@patch.dict("os.environ", {"BALLDONTLIE_API_KEY": ""})
class ScheduleTests(unittest.TestCase):
    def test_saved_season(self):
        calendar = read_calendar()
        self.assertEqual(sum(map(len, calendar.values())), 1200)
        day = get_schedule(date(2026, 12, 23))
        games = day["games"]
        self.assertEqual(len(games), 15)
        self.assertEqual(len({g[k] for g in games for k in ("home", "away")}), 30)
        self.assertEqual([(g["away"], g["home"]) for g in games[-3:]],
                         [("DEN", "LAL"), ("DAL", "SAC"), ("GSW", "LAC")])
        self.assertEqual(games[-1]["tipoff"], "2026-12-23T22:30:00-05:00")
        for d, fixtures in calendar.items():
            for game in fixtures:
                instant = datetime.fromisoformat(game["tipoff"])
                self.assertEqual(instant.date(), d)
                self.assertIsNotNone(instant.tzinfo)

    def test_no_games_vs_no_schedule(self):
        self.assertEqual(get_schedule(date(2026, 12, 24))["games"], [])
        for d in [date(2026, 12, 7), date(2028, 1, 1)]:
            with self.assertRaises(ScheduleUnavailable):
                get_schedule(d)

    def test_week_includes_seventh_day_and_off_day(self):
        day = date(2026, 12, 23)
        week = schedule_window(day, get_schedule(day))
        self.assertEqual([len(d["games"]) for d in week], [15, 0, 5, 8, 12, 4, 9, 6])
        self.assertEqual(week[-1]["date"], "2026-12-30")
        for d in week:
            self.assertIn("saved schedule", d["source"])
            tipoffs = [g["tipoff"] for g in d["games"]]
            self.assertEqual(tipoffs, sorted(tipoffs))
            self.assertTrue(all(t.startswith(d["date"]) for t in tipoffs))

    def test_preview_never_calls_the_provider_or_invents_games(self):
        start = date(2027, 4, 9)
        selected = dict(date="2027-04-10", source="BALLDONTLIE", games=[])
        with patch("schedule.fetch_schedule") as provider:
            week = schedule_window(start, selected)
            provider.assert_not_called()
        self.assertEqual(week[1], selected)
        self.assertIsNone(week[3]["games"])
        self.assertEqual(week[-1]["date"], "2027-04-16")

    def test_provider_cache_and_transparent_fallback(self):
        _provider.cache_clear()
        self.addCleanup(_provider.cache_clear)
        with patch.dict("os.environ", {"BALLDONTLIE_API_KEY": "test"}), patch(
            "schedule.fetch_schedule", side_effect=[[], ValueError()]
        ) as request:
            for _ in range(2):
                self.assertEqual(get_schedule(date(2026, 12, 24))["source"], "BALLDONTLIE")
            self.assertEqual(request.call_count, 1)
            self.assertIn("saved schedule", get_schedule(date(2026, 12, 23))["source"])
