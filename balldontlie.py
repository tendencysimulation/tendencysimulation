"""Server-only daily game adapter. https://nba.balldontlie.io/#get-all-games"""
from datetime import date, datetime, timezone
from http.client import HTTPException
import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from engine import TEAMS


_GAMES = "https://api.balldontlie.io/v1/games"
_LIMIT = 512 * 1024
_REMOVED = {"postponed", "canceled", "cancelled", "abandoned", "suspended"}


def _tipoff(value, day):
    if value is None or value in ("", "TBA", "TBD"):
        return ""
    timestamp = datetime.fromisoformat(value)
    if timestamp.tzinfo is None:
        raise ValueError("Missing time zone")
    utc = timestamp.astimezone(timezone.utc)
    # Evening games in North America commonly start the following UTC day.
    if (utc.date() - day).days not in (0, 1):
        raise ValueError("Inconsistent start date")
    return utc.isoformat().replace("+00:00", "Z")


def _fixtures(payload, day):
    rows = payload["data"]
    # A single date fits in one 100-game page. Reject partial responses.
    if not isinstance(rows, list) or payload.get("meta", {}).get("next_cursor") is not None:
        raise ValueError("Incomplete schedule")
    games = []
    participants = set()
    for row in rows:
        if row["date"] != day.isoformat():
            raise ValueError("Unexpected game date")
        if not isinstance(row.get("postponed", False), bool):
            raise ValueError("Invalid postponement flag")
        state = row.get("status_state") or row.get("status", "")
        if row.get("postponed") or state.lower() in _REMOVED:
            continue
        home = row["home_team"]["abbreviation"]
        away = row["visitor_team"]["abbreviation"]
        if home not in TEAMS or away not in TEAMS or home == away or {home, away} & participants:
            raise ValueError("Invalid teams")
        participants.update((home, away))
        # The documented v1 game object has no venue. Never infer one from the host.
        games.append(dict(home=home, away=away, tipoff=_tipoff(row.get("datetime"), day), venue=""))
    return sorted(games, key=lambda game: (not game["tipoff"], game["tipoff"], game["home"]))


def fetch_schedule(day: date, key: str) -> list[dict[str, str]]:
    """Fetch only schedule fields for one NBA date. Never forward upstream errors."""
    if type(day) is not date or not isinstance(key, str) or not key.strip():
        raise ValueError("A date and provider key are required")
    query = urlencode({"dates[]": day.isoformat(), "per_page": 100})
    request = Request(f"{_GAMES}?{query}", headers={"Accept": "application/json"})
    # urllib omits unredirected headers if the service returns a redirect.
    request.add_unredirected_header("Authorization", key.strip())
    try:
        with urlopen(request, timeout=5) as response:
            body = response.read(_LIMIT + 1)
            if len(body) > _LIMIT:
                raise ValueError("Response too large")
        return _fixtures(json.loads(body), day)
    except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError,
            OverflowError, RecursionError):
        raise ValueError("BALLDONTLIE schedule unavailable") from None
