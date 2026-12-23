"""Normalize saved schedules and optional provider results. Never generate dates."""
import csv
import os
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from threading import Lock
from time import monotonic
from zoneinfo import ZoneInfo

from balldontlie import fetch_schedule
from engine import TEAMS


EASTERN = ZoneInfo("America/New_York")
SEASON_URL = "https://cdn.nba.com/manage/2026/08/2026-27-NBA-Regular-Season-Schedule-By-Date-1.pdf"
DATA = Path(__file__).resolve().parent / "data" / "schedule.csv"
lock = Lock()


class ScheduleUnavailable(Exception):
    """There is no reliable information for this day."""


@lru_cache(maxsize=1)
def read_calendar():
    by_day = {}
    with DATA.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            home, away = row["home"], row["away"]
            when = datetime.fromisoformat(row["date"] + "T" + row["et"]).replace(tzinfo=EASTERN)
            games = by_day.setdefault(when.date(), [])
            if home == away or not {home, away} <= TEAMS.keys():
                raise ValueError("Bad team code in saved schedule")
            if any({home, away} & {g["home"], g["away"]} for g in games):
                raise ValueError("Duplicate team in daily schedule")
            games.append(dict(home=home, away=away, tipoff=when.isoformat(), venue=""))
    return by_day


@lru_cache(maxsize=32)
def _provider(day: date, window: int):
    try:
        games = fetch_schedule(day, os.environ["BALLDONTLIE_API_KEY"])
    except ValueError:
        return None
    return dict(date=day.isoformat(), source="BALLDONTLIE", url="https://nba.balldontlie.io/#get-all-games",
                asOf=datetime.now(timezone.utc).isoformat(), games=games)


def get_schedule(day: date) -> dict:
    if os.getenv("BALLDONTLIE_API_KEY"):
        with lock:
            result = _provider(day, int(monotonic() // 900))
        if result is not None:
            return result
    return saved_schedule(day)


def saved_schedule(day: date) -> dict:
    # The initial published calendar leaves Cup and flex scheduling unresolved.
    if not (date(2026, 10, 20) <= day <= date(2027, 4, 11)) or (
            date(2026, 12, 4) <= day <= date(2026, 12, 11)):
        raise ScheduleUnavailable()
    games = sorted(read_calendar().get(day, []), key=lambda g: g["tipoff"])
    if date(2026, 12, 23) <= day <= date(2026, 12, 30):
        # The 23rd's NBA date grid also confirms the Christmas Eve off-day.
        listing = date(2026, 12, 23) if day == date(2026, 12, 24) else day
        return dict(date=day.isoformat(), source="NBA.com · saved schedule",
                    url=f"https://www.nba.com/games?date={listing}",
                    asOf="2026-12-23T16:20:00Z", games=games)
    return dict(date=day.isoformat(), source="NBA.com · release schedule",
                url=SEASON_URL, asOf="2026-08-13T12:00:00-04:00", games=games)


def schedule_window(start: date, selected: dict) -> list[dict]:
    """Include the anchor and seven days ahead without multiplying provider calls."""
    days = []
    for offset in range(8):
        day = start + timedelta(days=offset)
        try:
            days.append(selected if day.isoformat() == selected["date"] else saved_schedule(day))
        except ScheduleUnavailable:
            days.append(dict(date=day.isoformat(), games=None))
    return days
