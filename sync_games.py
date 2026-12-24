"""Refresh current scores and publish verified days for subsequent model fits."""
from datetime import date, datetime
from functools import lru_cache
import json
import logging
from pathlib import Path
from threading import Event

from engine.season import DATA, UPDATES, data_revision, season, snapshot, validate_finals
from game_feed import FIRST, LAST, ONE_DAY, get_day, offline
from schedule import EASTERN, read_calendar
from scripts.import_finals import get, normalized, players, roster_index, scores, team_code

_log = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def _identities():
    roster = roster_index()
    ids = json.loads(DATA.with_name("espn-ids.json").read_text(encoding="utf-8"))
    return ids, roster, {row["nba_id"]: row["name"] for row in roster.values()}


def identify(espn_id, team, name):
    """Keep an explicit ESPN namespace for a debutant with no NBA ID match."""
    if not isinstance(espn_id, str) or not espn_id.isdigit():
        raise ValueError("Bad ESPN ID")
    ids, roster, names = _identities()
    member = roster.get((team, normalized(name)))
    pid = ids.get(espn_id)
    if member and pid and member["nba_id"] != pid:
        raise ValueError("Conflicting player identity")
    if member:
        return member
    return {"name": names.get(pid, name), "nba_id": pid or "espn-" + espn_id}


def parse_final(day, game, payload):
    gid = game["gameId"]
    header = payload["header"]
    competition, = header["competitions"]
    if (game["state"] != "final" or header["id"] != gid or header["season"]["type"] != 2
            or header["season"]["year"] != 2027 or competition["id"] != gid
            or datetime.fromisoformat(competition["date"]).astimezone(EASTERN).date() != day):
        raise ValueError("Wrong game, season or completion state")
    periods = scores(competition)
    home, hp = periods["home"]
    away, ap = periods["away"]
    if ((home, away, sum(hp), sum(ap)) !=
            (game["home"], game["away"], game["homeScore"], game["awayScore"])
            or len(hp) != len(ap) or sum(hp) == sum(ap)
            or any(sum(hp[:n]) != sum(ap[:n]) for n in range(4, len(hp)))):
        raise ValueError("Scoreboard and period totals disagree")
    ot = len(hp) - 4
    rows = payload["boxscore"]["players"]
    by_team = {team_code(row): row for row in rows}
    if len(rows) != 2 or set(by_team) != {home, away}:
        raise ValueError("Missing box score")
    boxes = {code: players(by_team[code], None, sum(points), ot, resolve=identify)
             for code, points in periods.values()}
    return dict(gameId=gid, date=day.isoformat(), home=home, away=away, homePts=sum(hp),
                awayPts=sum(ap), ot=ot, homeRegPts=sum(hp[:4]), awayRegPts=sum(ap[:4]),
                players=boxes, source="https://www.espn.com/nba/boxscore/_/gameId/" + gid)


@lru_cache(maxsize=48)
def _verified_box(day, gid, home, away, home_score, away_score):
    # Only successful responses are reused if a different game needs a retry.
    game = dict(gameId=gid, state="final", home=home, away=away,
                homeScore=home_score, awayScore=away_score)
    return parse_final(day, game, get("summary?event=" + gid))


def _publish(day, games, directory):
    validate_finals(day.isoformat(), games)
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"{day}.json"
    if target.exists():
        return
    # A link exposes the complete file atomically and cannot replace an already
    # committed day in another worker. Keep the temporary on the same volume.
    from tempfile import NamedTemporaryFile
    with NamedTemporaryFile(dir=directory, delete=False, mode="w", encoding="utf-8") as f:
        temp = Path(f.name)
        json.dump(games, f, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        f.write("\n")
    try:
        target.hardlink_to(temp)
    except FileExistsError:
        pass
    finally:
        temp.unlink(missing_ok=True)


def sync_day(day, listing, today, directory=UPDATES):
    """Return False until every scheduled game has a complete, consistent box."""
    if (listing.get("feedState") != "current" or listing["date"] != day.isoformat()
            or not FIRST < day <= min(today, LAST)):
        return False
    games = listing["games"]
    if day == today and not games:
        return False
    if any(g["state"] not in {"final", "cancelled", "postponed"} for g in games):
        return False
    if any(g.get("detail") == "Suspended" for g in games):
        return False
    # Missing fixtures may be feed truncation. Require an explicit disposition
    # for a game in the release schedule before advancing the model cutoff.
    present = {(g["home"], g["away"]) for g in games}
    expected = {(g["home"], g["away"]) for g in read_calendar().get(day, [])}
    if not expected <= present:
        _log.warning("Waiting for game status for %s on %s", expected - present, day)
        return False
    finals = [_verified_box(day, g["gameId"], g["home"], g["away"], g["homeScore"], g["awayScore"])
              for g in games if g["state"] == "final"]
    prior = season(snapshot(day.isoformat()))
    if any((g["gameId"], t) in prior.lines for g in finals for t in (g["home"], g["away"])):
        raise ValueError("Duplicate final")
    _publish(day, finals, directory)
    return True


def tick(now, stop):
    today = now.astimezone(EASTERN).date()
    if offline() or today <= FIRST:
        return 300
    current = get_day(today) if today <= LAST else None
    # Only the first missing date is processed. Late games remain open after
    # midnight ET, and a restart can pick up multiple missed dates in order.
    day = date.fromisoformat(data_revision((min(today, LAST) + ONE_DAY).isoformat())) + ONE_DAY
    if day < today and day <= LAST and not stop.is_set():
        if sync_day(day, get_day(day), today):
            return 5
        return 30
    if current is not None and day == today and not stop.is_set():
        sync_day(today, current, today)
    return 30 if current is not None else 3600


def watch(stop: Event):
    """One background loop per local server, sharing the browser's date cache."""
    while not stop.is_set():
        try:
            wait = tick(datetime.now(EASTERN), stop)
        except Exception:
            _log.exception("Could not verify the NBA update. Preserving earlier inputs.")
            wait = 300
        stop.wait(wait)
