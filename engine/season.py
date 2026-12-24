"""Build immutable pregame histories from the baseline and daily ESPN finals."""
import csv
import json
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

from .league import ROSTERS, TEAMS, ROSTER_DATE
from .model import FIELDS

START = "2026-10-20"
END = "2026-12-22"
AS_OF = "2026-12-23T12:36:01Z"
DATA_URL = "https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_boxscores"
DATA = Path(__file__).resolve().parents[1] / "data" / "games-2026-12-23.csv"
UPDATES = DATA.parent / "updates"


@dataclass(frozen=True)
class Snapshot:
    """Daily archives are append-only. The file list keys all downstream caches."""
    revision: str
    updates: tuple[Path, ...] = ()

    @property
    def as_of(self):
        if self.updates:
            saved = datetime.fromtimestamp(self.updates[-1].stat().st_mtime, timezone.utc)
            return saved.isoformat(timespec="seconds").replace("+00:00", "Z")
        return AS_OF if self.revision == END else "2026-12-24T10:08:57Z"


def snapshot(day: str, revision: str | None = None) -> Snapshot:
    """Only consecutive completed dates strictly before the game can enter a fit."""
    cutoff = date.fromisoformat(day)
    base = date.fromisoformat(ROSTER_DATE)
    if cutoff < base:
        raise ValueError("No pregame snapshot for that date")
    last = date.fromisoformat(revision) if revision else cutoff - timedelta(days=1)
    if last >= cutoff:
        raise ValueError("A pregame simulation cannot use same-day or future results")
    current = base if cutoff > base else date.fromisoformat(END)
    paths = []
    if last > current:
        files = {p.name: p for p in UPDATES.glob("????-??-??.json")}
        while current < last:
            following = current + timedelta(days=1)
            path = files.get(f"{following}.json")
            if path is None:
                break
            paths.append(path)
            current = following
    if revision is not None and revision != current.isoformat():
        raise ValueError("Requested data revision unavailable")
    return Snapshot(current.isoformat(), tuple(paths))


def data_revision(day: str) -> str:
    """Last covered calendar day. An archived off-day advances it too."""
    return snapshot(day).revision


@dataclass
class Season:
    fixtures: list[dict]
    teams: dict[str, list[dict]]
    players: dict[str, list[dict]]
    lines: dict[tuple[str, str], dict[str, dict]]


def _validate_line(line, ot, player, gid):
    if (any(type(v) is not int or v < 0 for v in line.values())
            or line["min"] > 48 + 5 * ot
            or not 0 <= line["tpm"] <= line["tpa"] <= line["fga"]
            or not 0 <= line["fgm"] - line["tpm"] <= line["fga"] - line["tpa"]
            or line["ftm"] > line["fta"] or line["oreb"] > line["reb"]
            or line["pts"] != 2 * line["fgm"] + line["tpm"] + line["ftm"]):
        raise ValueError(f"Inconsistent line for {player} in {gid}")


def _append_finals(groups, day, games):
    teams_used, players_used = set(), set()
    if not isinstance(games, list) or date.fromisoformat(day).isoformat() != day:
        raise ValueError("Expected a dated array of finals")
    for g in games:
        gid, home, away = g["gameId"], g["home"], g["away"]
        ot, hr, ar = g["ot"], g["homeRegPts"], g["awayRegPts"]
        if (not isinstance(gid, str) or not gid.isdigit() or gid in groups or g["date"] != day
                or home == away or {home, away} & teams_used or not {home, away} <= TEAMS.keys()
                or set(g["players"]) != {home, away}):
            raise ValueError(f"Duplicate or invalid fixture for {day}")
        if (any(type(n) is not int or n < 0 for n in (ot, hr, ar, g["homePts"], g["awayPts"]))
                or (hr == ar) != bool(ot) or g["homePts"] == g["awayPts"]):
            raise ValueError(f"Invalid final scores for {gid}")
        teams_used.update((home, away))
        boxes = {}
        for team, score, reg in ((home, g["homePts"], hr), (away, g["awayPts"], ar)):
            box = {}
            for pid, row in g["players"][team].items():
                if not isinstance(pid, str) or not pid.strip() or pid in players_used:
                    raise ValueError(f"Duplicate or missing player for {day}")
                players_used.add(pid)
                line = {k: row[k] for k in FIELDS}
                _validate_line(line, ot, pid, gid)
                box[pid] = line
            minutes = sum(line["min"] for line in box.values())
            if (reg > score or (not ot and reg != score) or len(box) < 5
                    or sum(line["pts"] for line in box.values()) != score
                    or abs(minutes - 240 - 25 * ot) > len(box) / 2):
                raise ValueError(f"Invalid {team} player totals in {gid}")
            boxes[team] = box
        groups[gid] = ((day, home, away, ot, hr, ar), boxes)
    if day == ROSTER_DATE and teams_used != TEAMS.keys():
        raise ValueError("Incomplete December 23 finals")


def validate_finals(day: str, games: list) -> None:
    """Verify an atomic day's player and team boxes before persisting them."""
    try:
        _append_finals({}, day, games)
    except (TypeError, KeyError, AttributeError) as exc:
        raise ValueError(f"Invalid finals schema on {day}") from exc


def load_season(path=DATA, *, with_finals=False, updates=()) -> Season:
    groups = {}
    with path.open(newline="", encoding="utf-8-sig") as source:
        for r in csv.DictReader(source):
            gid, team, player = r["game_id"], r["team"], r["player_id"]
            day = date.fromisoformat(r["date"]).isoformat()
            if not (START <= day <= END and team in TEAMS and r["opponent"] in TEAMS
                    and r["home"] in ("0", "1") and int(r["ot"]) >= 0 and gid.isdigit() and player):
                raise ValueError(f"Out-of-scope game {gid}")
            home, away = (team, r["opponent"]) if r["home"] == "1" else (r["opponent"], team)
            meta = (day, home, away, int(r["ot"]), int(r["homeRegPts"]), int(r["awayRegPts"]))
            fixture, rows = groups.setdefault(gid, (meta, {home: {}, away: {}}))
            if home == away or fixture != meta or player in rows[home] or player in rows[away]:
                raise ValueError(f"Duplicate or inconsistent box score {gid}")
            line = {k: int(r[k]) for k in FIELDS}
            _validate_line(line, meta[3], player, gid)
            rows[team][player] = line

    if len(groups) != 437 or sum(len(side) for _, boxes in groups.values()
                                 for side in boxes.values()) != 9613:
        raise ValueError("Incomplete December 23 season snapshot")
    last_game = END
    if with_finals:
        _append_finals(groups, ROSTER_DATE, finals())
        last_game = ROSTER_DATE
    for archive in updates:
        games = json.loads(archive.read_text(encoding="utf-8"))
        _append_finals(groups, archive.stem, games)
        if games:
            last_game = archive.stem
    fixtures, teams, players, lines = [], defaultdict(list), defaultdict(list), {}
    for gid, ((day, home, away, ot, hr, ar), rows) in sorted(groups.items(), key=lambda item: item[1][0]):
        totals = {t: {k: sum(l[k] for l in box.values()) for k in FIELDS} for t, box in rows.items()}
        team_plays = {t: a["fga"] + .44 * a["fta"] + a["tov"] for t, a in totals.items()}
        pace = sum(team_plays[t] - totals[t]["oreb"] for t in rows) / 2 * 48 / (48 + 5 * ot)
        if (totals[home]["pts"] == totals[away]["pts"] or (hr == ar) != bool(ot)
                or any((reg > totals[t]["pts"] or (not ot and reg != totals[t]["pts"]))
                       for t, reg in ((home, hr), (away, ar)))):
            raise ValueError(f"Nonfinal game {gid}")
        fixtures.append(dict(gameId=gid, date=day, home=home, away=away, ot=ot, pace=pace,
                             homePts=totals[home]["pts"], awayPts=totals[away]["pts"],
                             homeRegPts=hr, awayRegPts=ar))
        for t, other in ((home, away), (away, home)):
            # Whole minutes are rounded independently in the supplied box scores.
            if abs(totals[t]["min"] - (240 + 25 * ot)) > len(rows[t]) / 2:
                raise ValueError(f"Missing minutes in {gid}")
            if teams[t] and teams[t][-1]["date"] >= day:
                raise ValueError(f"Two games for {t} on {day}")
            game = dict(gameId=gid, date=day, home=t == home, team=t, opponent=other,
                        score=totals[t]["pts"], against=totals[other]["pts"], ot=ot,
                        regulationPossessions=round(pace, 3), teamPlays=round(team_plays[t], 2))
            teams[t].append(game)
            lines[gid, t] = rows[t]
            for pid, line in rows[t].items():
                players[pid].append(dict(game, line=line))

    if (set(teams) != TEAMS.keys() or fixtures[0]["date"] != START
            or fixtures[-1]["date"] != last_game):
        raise ValueError("Unexpected season date range")
    return Season(fixtures, dict(teams), dict(players), lines)


@lru_cache(maxsize=1)
def finals():
    return json.loads(DATA.with_name("finals-2026-12-23.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=4)
def season(updated: bool | Snapshot = False) -> Season:
    if isinstance(updated, Snapshot):
        return load_season(with_finals=updated.revision >= ROSTER_DATE, updates=updated.updates)
    return load_season(with_finals=updated)


def profile(code, updated=False):
    data = season(updated)
    # Player logs follow a player across trades. Team records always retain the
    # original participants, including players no longer on this roster.
    players = [dict(p, games=data.players.get(p["id"], [])) for p in ROSTERS[code]]
    return dict(code=code, name=TEAMS[code], games=data.teams[code], players=players)
