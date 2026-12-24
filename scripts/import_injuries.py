"""Import scheduled NBA availability snapshots. See docs/injuries.md."""
import argparse
import csv
from datetime import date, datetime, timedelta
from functools import lru_cache
import json
from pathlib import Path
import re
import unicodedata
from urllib.request import urlopen

from engine.availability import DATA, STATUSES
from engine.league import ROSTERS, TEAMS
from engine.season import DATA as GAMES
from schedule import EASTERN, read_calendar

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache" / "injuries"
BASE = "https://ak-static.cms.nba.com/referee/injury/"
FORMAT = "Injury-Report_%Y-%m-%d_%I_%M%p.pdf"
NAMES = {v.replace(" ", ""): k for k, v in TEAMS.items()}
NAMES["LAClippers"] = "LAC"


def normalize(name):
    key = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    key = re.sub("[^a-z0-9]", "", key)
    return {"christophercenacjr": "chriscenacjr", "hansenyang": "yanghansen"}.get(key, key)


def players():
    # Toronto's listing in early reports predates the roster cutoff.
    # The 2027 SportsDataverse player crosswalk matches this name and team.
    ids = {("TOR", "kevinmccullarjr"): "1641755"}
    for code, roster in ROSTERS.items():
        for player in roster:
            key = code, normalize(player["name"])
            if ids.setdefault(key, player["id"]) != player["id"]:
                raise ValueError(f"Ambiguous roster name {key}")
    with GAMES.open(encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if ids.setdefault((row["team"], normalize(row["name"])), row["player_id"]) != row["player_id"]:
                raise ValueError("Ambiguous player identity")
    return ids


def fetch(moment):
    name = moment.strftime(FORMAT)
    path = CACHE / name
    if not path.exists():
        with urlopen(BASE + name, timeout=4) as response:
            data = response.read()
        if not data.startswith(b"%PDF-"):
            raise ValueError(f"Expected a PDF for {name}")
        CACHE.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)
    return path


@lru_cache(maxsize=8)
def parse(moment):
    """Keep columns separate. PDF text order alone can mix adjacent teams."""
    import pdfplumber

    found = {}
    current_date = tip = key = team = None
    with pdfplumber.open(fetch(moment)) as pdf:
        for page in pdf.pages:
            lines = {}
            words = page.extract_words()
            heading = " ".join(w["text"] for w in words if w["top"] < 70)
            if not heading.endswith(moment.strftime("%m/%d/%y %I:%M %p")):
                raise ValueError(f"Wrong PDF timestamp {moment}: {heading}")
            for word in words:
                y, x = round(word["top"]), round(word["x0"])
                if word["text"] in STATUSES and (x != 587 or not 70 <= y <= 530):
                    raise ValueError(f"Unexpected PDF layout in {moment}")
                if not 70 <= y <= 530 or word["text"] == "GameDate":
                    continue
                lines.setdefault(y, {})[x] = word["text"]
            for _, line in sorted(lines.items()):
                if line.get(264) == "Team":
                    continue
                if 24 in line:
                    current_date = datetime.strptime(line[24], "%m/%d/%Y").date()
                if 121 in line:
                    tip = line[121]
                if 201 in line:
                    away, home = line[201].split("@")
                    key = f"{current_date}/{home}-{away}"
                    if key in found or current_date is None or tip is None:
                        raise ValueError(f"Ambiguous game {key}")
                    found[key] = (tip, {})
                    team = None
                if 265 in line:
                    team = NAMES[line[265]]
                    if team not in key.split("/")[1].split("-"):
                        raise ValueError(f"Unexpected team in {key}: {team}")
                    if team in found[key][1]:
                        raise ValueError(f"Repeated team in {key}: {team}")
                    if "NOTYETSUBMITTED" not in line.values():
                        found[key][1][team] = {}
                if 426 in line or 587 in line:
                    last, first = line[426].split(",")
                    name = normalize(first + last)
                    status = line[587]
                    group = found[key][1][team]
                    if status not in STATUSES or name in group:
                        raise ValueError(f"Unexpected row {key}, {line}")
                    group[name] = status
    return found


def for_game(home, away, tipoff, cutoff, ids):
    key = f"{tipoff.date()}/{home}-{away}"
    moment = min(cutoff, tipoff - timedelta(minutes=15))
    time, teams = parse(moment).get(key, (None, {}))
    if not teams:
        print(f"{key} has no submitted team at {moment}")
        return key, None
    if time != tipoff.strftime("%I:%M(ET)"):
        raise ValueError(f"Wrong tipoff for {key}: {time} vs {tipoff}")
    snapshots = {}
    for team, rows in teams.items():
        selected = {}
        for name, status in rows.items():
            if (team, name) not in ids:
                raise ValueError(f"Unmatched player {key} {team} {name} {status}")
            selected[ids[team, name]] = status
        snapshots[team] = selected
    return key, dict(asOf=moment.isoformat(), source=BASE + moment.strftime(FORMAT), teams=snapshots,
                     tipoff=tipoff.isoformat())


def calendar(first, last):
    result = [g for games in read_calendar().values() for g in games]
    # The ESPN schedule and the game-day reports agree on these two changes.
    changed = {"MIA": 20, "TOR": 19}
    for i, g in enumerate(result):
        if g["tipoff"].startswith("2026-12-18") and g["home"] in changed:
            when = datetime.fromisoformat(g["tipoff"]).replace(hour=changed[g["home"]], minute=0)
            result[i] = dict(g, tipoff=when.isoformat())
    if not first <= date(2026, 12, 10) <= last:
        return result
    # The original schedule left cup flex games unresolved on Dec 10.
    moment = datetime(2026, 12, 10, 18, 45, tzinfo=EASTERN)
    for key, (time, _) in parse(moment).items():
        if not key.startswith("2026-12-10/"):
            continue
        home, away = key.split("/")[1].split("-")
        when = datetime.strptime("2026-12-10 " + time + "PM", "%Y-%m-%d %I:%M(ET)%p")
        result.append(dict(home=home, away=away, tipoff=when.replace(tzinfo=EASTERN).isoformat()))
    return result


def main():
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("first", type=date.fromisoformat)
    options.add_argument("last", nargs="?", type=date.fromisoformat)
    options.add_argument("--as-of", type=datetime.fromisoformat, default=datetime.now(EASTERN))
    options.add_argument("--check", action="store_true")
    args = options.parse_args()
    cutoff = args.as_of.astimezone(EASTERN)
    if args.as_of.tzinfo is None or cutoff > datetime.now(EASTERN):
        options.error("Use a past timestamp with timezone")
    cutoff = cutoff.replace(minute=(cutoff.minute // 15) * 15, second=0, microsecond=0)
    result = json.loads(DATA.read_text(encoding="utf-8")) if DATA.exists() else {}
    ids = players()
    last = args.last or args.first
    if last < args.first:
        options.error("The end date precedes the start date.")
    games = [g for g in calendar(args.first, last)
             if args.first <= date.fromisoformat(g["tipoff"][:10]) <= last]
    imported = 0
    for g in games:
        key, record = for_game(g["home"], g["away"], datetime.fromisoformat(g["tipoff"]), cutoff, ids)
        if args.check and record != result.get(key):
            raise ValueError(f"Report changed for {key}")
        if record is None:
            continue
        if key in result and record["asOf"] < result[key]["asOf"]:
            raise ValueError(f"Refusing to overwrite a newer report for {key}")
        result[key] = record
        imported += 1
    if imported and not args.check:
        temporary = DATA.with_suffix(".tmp")
        temporary.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        temporary.replace(DATA)
    print(f"{imported} reports for {len(games)} games. {len(result)} in total.")


if __name__ == "__main__":
    main()
