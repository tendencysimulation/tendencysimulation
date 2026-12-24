"""Server-only ESPN scoreboard adapter. The upstream JSON schema is unofficial."""
from datetime import date, datetime
from http.client import HTTPException
import json
import re
from urllib.request import urlopen
from zoneinfo import ZoneInfo

from engine.league import TEAMS
from scripts.import_finals import ESPN, team_code


_ET = ZoneInfo("America/New_York")
_MAX_BODY = 2 * 1024 * 1024
_INACTIVE = {
    "STATUS_POSTPONED": ("postponed", "Postponed"),
    "STATUS_SUSPENDED": ("postponed", "Suspended"),
    "STATUS_DELAYED": ("delayed", "Delayed"),
    "STATUS_RAIN_DELAY": ("delayed", "Delayed"),
    "STATUS_CANCELED": ("cancelled", "Cancelled"),
    "STATUS_CANCELLED": ("cancelled", "Cancelled"),
}


def _status(status):
    kind = status["type"]
    name, phase, complete = kind["name"], kind["state"], kind["completed"]
    if name in _INACTIVE:
        return _INACTIVE[name]
    if phase == "pre" and complete is False and name == "STATUS_SCHEDULED":
        return "scheduled", "Scheduled"
    period = status["period"]
    if type(period) is not int or period < 1:
        raise ValueError("Invalid period")
    label = f"Q{period}" if period <= 4 else "OT" if period == 5 else f"{period - 4}OT"
    if phase == "post" and complete is True and period >= 4 and name == "STATUS_FINAL":
        return "final", "Final" if period == 4 else f"Final/{label}"
    if phase == "in" and complete is False:
        if name == "STATUS_HALFTIME":
            return "live", "Halftime"
        if name in ("STATUS_END_PERIOD", "STATUS_END_QUARTER"):
            return "live", "End " + label
        if name == "STATUS_IN_PROGRESS":
            clock = status.get("displayClock")
            if not clock:
                return "live", label
            if re.fullmatch(r"(?:\d{1,2}:)?[0-5]?\d(?:\.\d+)?", clock):
                return "live", label + " · " + clock
    raise ValueError("Unrecognized game state")


def _score(team, state, period):
    # Pregame zeroes are placeholders, even when the feed provides both scores.
    if state not in ("live", "final"):
        return None
    raw = str(team["score"])
    if not re.fullmatch(r"[0-9]{1,3}", raw):
        raise ValueError("Invalid score")
    score = int(raw)
    if state == "final":
        parts = team["linescores"]
        if (len(parts) != period or score == 0 or
                sum(int(p["displayValue"]) for p in parts) != score):
            raise ValueError("Inconsistent final")
    return score


def _fixture(event, day):
    game, = event["competitions"]
    season = event["season"]
    if (season["type"] != 2 or season["year"] != day.year + (day.month >= 10)
            or game["type"]["abbreviation"] == "CC"):  # Cup final is also tagged type 2.
        raise ValueError("Outside regular season")
    gid = event["id"]
    instant = datetime.fromisoformat(event["date"])
    if (not re.fullmatch(r"[0-9]+", gid) or gid != game["id"] or instant.tzinfo is None
            or instant != datetime.fromisoformat(game["date"]) or instant.astimezone(_ET).date() != day):
        raise ValueError("Inconsistent event identity or date")
    state, detail = _status(game["status"])
    if _status(event["status"])[0] != state:
        raise ValueError("Inconsistent status")
    teams = {row["homeAway"]: row for row in game["competitors"]}
    if len(game["competitors"]) != 2 or set(teams) != {"home", "away"}:
        raise ValueError("Missing opponent")
    home, away = (team_code(teams[k]) for k in ("home", "away"))
    if home == away or not {home, away} <= TEAMS.keys():
        raise ValueError("Invalid teams")
    h, a = (_score(teams[k], state, game["status"].get("period")) for k in ("home", "away"))
    if state == "final" and h == a:
        raise ValueError("Tied final")
    venue = (game.get("venue") or {}).get("fullName") or ""
    if not isinstance(venue, str) or type(game["timeValid"]) is not bool:
        raise ValueError("Invalid event details")
    tipoff = instant.astimezone(_ET).isoformat() if game["timeValid"] else ""
    return dict(home=home, away=away, tipoff=tipoff, venue=venue, gameId=gid,
                state=state, detail=detail, homeScore=h, awayScore=a)


def _parse(payload, day):
    league, = payload["leagues"]
    events = payload["events"]
    if (league["slug"] != "nba" or not isinstance(events, list)
            or league["season"]["type"]["type"] != 2
            or league["season"]["year"] != day.year + (day.month >= 10)):
        raise ValueError("Expected regular season NBA slate")
    if not events and (not league.get("calendarIsWhitelist") or not league.get("calendar")
                       or any(stamp[:10] == day.isoformat() for stamp in league["calendar"])):
        raise ValueError("Unexpected empty scoreboard")
    games, ids, participants = [], set(), set()
    for event in events:
        g = _fixture(event, day)
        pair = {g["home"], g["away"]}
        if g["gameId"] in ids or pair & participants:
            raise ValueError("Duplicate event or team")
        ids.add(g["gameId"])
        participants.update(pair)
        games.append(g)
    # Preserve provider order for simultaneous starts.
    return sorted(games, key=lambda g: (not g["tipoff"], g["tipoff"]))


def fetch_day(day: date) -> list[dict]:
    """Read one Eastern date. Reject the whole slate on malformed or partial input."""
    if type(day) is not date:
        raise ValueError("An NBA schedule date is required")
    try:
        with urlopen(f"{ESPN}scoreboard?dates={day:%Y%m%d}&limit=100", timeout=4) as response:
            raw = response.read(_MAX_BODY + 1)
        if len(raw) > _MAX_BODY:
            raise ValueError("Oversized scoreboard")
        return _parse(json.loads(raw), day)
    except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError,
            OverflowError, RecursionError):
        raise ValueError("ESPN scoreboard unavailable") from None
