"""Live scoreboard with one bounded refresh per Eastern game date and process."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
import json
import logging
import os
from pathlib import Path
from threading import Lock

import schedule
from scoreboard import fetch_day

FIRST = date(2026, 12, 23)
LAST = date(2027, 4, 11)
ONE_DAY = timedelta(days=1)
CACHE = Path(__file__).parent / ".cache" / "scoreboards"
_log = logging.getLogger(__name__)
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="scoreboard")
_memory = {}


def offline():
    return os.getenv("TENDENCY_OFFLINE") == "1"


def _listing(day, games, as_of):
    return dict(date=day.isoformat(), games=games, asOf=as_of,
                source="ESPN", url=f"https://www.espn.com/nba/scoreboard/_/date/{day:%Y%m%d}",
                feedState="current")


def refresh_seconds(listing, now):
    """Keep the cache short around tipoff, including the previous ET night's late games."""
    if listing.get("feedState") != "current":
        return 60
    games = listing["games"]
    if any(g["state"] in ("live", "delayed") for g in games):
        return 30
    scheduled = [g for g in games if g["state"] == "scheduled"]
    tips = [datetime.fromisoformat(g["tipoff"]) for g in scheduled if g["tipoff"]]
    if tips:
        seconds = (min(tips) - now).total_seconds()
        if seconds <= 300:
            return 30
        if seconds <= 3600:
            return 120
        if seconds > 86400:
            return 3600
    if listing["date"] < now.astimezone(schedule.EASTERN).date().isoformat() and not scheduled:
        return 21600
    return 600


@lru_cache(maxsize=128)
def _lock(day):
    return Lock()


def _read(day):
    try:
        payload = json.loads((CACHE / f"{day}.json").read_text(encoding="utf-8"))
        if payload["date"] != day.isoformat() or not isinstance(payload["games"], list):
            return None
        if datetime.fromisoformat(payload["asOf"]).tzinfo is None:
            return None
        for game in payload["games"]:
            if (not {"state", "detail", "homeScore", "awayScore", "venue", "tipoff", "gameId"}
                    <= game.keys() or game["home"] not in schedule.TEAMS or game["away"] not in schedule.TEAMS):
                return None
            if game["tipoff"]:
                datetime.fromisoformat(game["tipoff"])
        return _listing(day, payload["games"], payload["asOf"])
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None


def _save(day, listing):
    try:
        CACHE.mkdir(parents=True, exist_ok=True)
        temp = CACHE / f"{day}.{os.getpid()}.tmp"
        temp.write_text(json.dumps(listing, separators=(",", ":")), encoding="utf-8")
        temp.replace(CACHE / f"{day}.json")
    except OSError:
        _log.warning("Could not persist scoreboard for %s", day)


def get_day(day, now=None):
    if not FIRST <= day <= LAST:
        raise schedule.ScheduleUnavailable()
    if offline():
        return dict(schedule.saved_schedule(day), feedState="offline")
    with _lock(day):
        now = now or datetime.now(timezone.utc)
        expiry, previous = _memory.get(day, (None, None))
        if expiry and expiry > now:
            return previous
        if not previous or previous["feedState"] == "saved":
            previous = _read(day)
        try:
            games = fetch_day(day)
            # An unexpected empty feed is not proof of a newly scheduled day off.
            if not games and ((previous and previous["games"]) or schedule.read_calendar().get(day)):
                raise ValueError("Expected games, received none")
            # A truncated response must not erase a score, or turn a final back
            # into a scheduled game. Still allow revisions to the final totals.
            if previous:
                states = {g["gameId"]: g["state"] for g in games}
                for old in previous["games"]:
                    state = states.get(old.get("gameId"))
                    if ((old.get("state") == "final" and state != "final")
                            or (old.get("state") == "live" and state in (None, "scheduled"))):
                        raise ValueError("Incomplete scoreboard update")
            listing = _listing(day, games, now.isoformat())
            _save(day, listing)
        except (ValueError, OSError) as exc:
            _log.warning("Scoreboard unavailable for %s (%s)", day, type(exc).__name__)
            if previous and previous["feedState"] in ("cached", "current"):
                listing = dict(previous, feedState="cached")
            else:
                # This fallback can use a server-only BALLDONTLIE key for tipoffs.
                listing = dict(schedule.get_schedule(day), feedState="saved")
        _memory[day] = now + timedelta(seconds=refresh_seconds(listing, now)), listing
        return listing


def week(start):
    dates = [start + timedelta(days=i) for i in range(8)]
    futures = {d: _pool.submit(get_day, d) for d in dates if FIRST <= d <= LAST}
    return [futures[d].result() if d in futures else {"date": d.isoformat(), "games": None}
            for d in dates]
