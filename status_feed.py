"""Read one official PDF per quarter hour for the selected game day, when available."""
from datetime import datetime, timedelta
from functools import lru_cache
import logging
import os
from threading import Lock

from engine.availability import lookup
from engine.league import ROSTER_DATE
from schedule import EASTERN, read_calendar
from scripts.import_injuries import for_game, parse, players

_lock = Lock()
_log = logging.getLogger(__name__)


@lru_cache(maxsize=12)
def _latest(moment):
    # The newest quarter-hour file may not have been published yet.
    for candidate in (moment, moment - timedelta(minutes=15)):
        try:
            parse(candidate)
            return candidate
        except (OSError, ValueError, KeyError, ImportError) as exc:
            _log.warning("NBA report %s unavailable (%s)", candidate, type(exc).__name__)
    return None


@lru_cache(maxsize=128)
def _check(home, away, tip, moment):
    try:
        latest = _latest(moment)
        if latest:
            return for_game(home, away, tip, latest, players())[1]
    except Exception:
        # A changed layout, an unrecognized name or a malformed PDF must
        # never partially update the rotation.
        _log.exception("Could not validate report for %s vs %s", home, away)
    return None


def report_for(day, home, away, now=None, tipoff=None):
    """Future/current dates only. Preserve the graded replay and earlier archives."""
    saved = lookup(day.isoformat(), home, away)
    now = now or datetime.now(EASTERN)
    if saved and datetime.fromisoformat(saved["asOf"]) > now:
        saved = None  # A later archive must not leak into an earlier as-of request.
    if (day.isoformat() <= ROSTER_DATE or os.getenv("TENDENCY_OFFLINE") == "1"
            or (day - now.date()).days not in (0, 1)):
        return saved
    fixture = next((g for g in read_calendar().get(day, [])
                    if (g["home"], g["away"]) == (home, away)), None)
    if tipoff is None and fixture:
        tipoff = fixture["tipoff"]
    if not tipoff:
        return saved
    tip = datetime.fromisoformat(tipoff).astimezone(EASTERN)
    moment = min(tip - timedelta(minutes=15),
                 now.replace(minute=now.minute // 15 * 15, second=0, microsecond=0))
    if saved and moment <= datetime.fromisoformat(saved["asOf"]):
        return saved
    with _lock:
        record = _check(home, away, tip, moment)
    if not record or (saved and record["asOf"] <= saved["asOf"]):
        return saved
    return record
