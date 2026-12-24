"""Reconcile the Dec 23 ESPN scoreboard, game headers, team totals and individual lines."""
import argparse
import csv
from datetime import datetime
import json
from pathlib import Path
from time import sleep
import unicodedata
from urllib.error import HTTPError
from urllib.request import urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DATE = "2026-12-23"
DATA = ROOT / "data"
OUTPUT = DATA / f"finals-{DATE}.json"
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/"
EASTERN = ZoneInfo("America/New_York")
TEAMS = {"GS": "GSW", "NO": "NOP", "NY": "NYK", "SA": "SAS", "UTAH": "UTA", "WSH": "WAS"}


def read_csv(name):
    with (DATA / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def get(path):
    for attempt in range(3):
        try:
            with urlopen(ESPN + path, timeout=10) as reply:
                return json.load(reply)
        except HTTPError:
            raise
        except OSError:
            if attempt == 2:
                raise
            sleep(2 ** attempt)


def team_code(team):
    code = team["team"]["abbreviation"]
    return TEAMS.get(code, code)


def normalized(name):
    return "".join(c.lower() for c in unicodedata.normalize("NFKD", name) if c.isalnum())


def roster_index():
    index = {}
    for row in read_csv(f"rosters-{DATE}.csv"):
        key = row["team"], normalized(row["name"])
        if key in index:
            raise ValueError(f"Ambiguous player name {key}")
        index[key] = row
    return index


def line(labels, values):
    box = dict(zip(labels, values, strict=True))
    stats = {key: int(box[label]) for key, label in [
        ("pts", "PTS"), ("reb", "REB"), ("ast", "AST"), ("oreb", "OREB"),
        ("tov", "TO"), ("blk", "BLK"), ("stl", "STL")]}
    for prefix, label in [("fg", "FG"), ("tp", "3PT"), ("ft", "FT")]:
        made, attempted = map(int, box[label].split("-"))
        if not 0 <= made <= attempted:
            raise ValueError(f"Invalid {label} in {box}")
        stats[prefix + "m"], stats[prefix + "a"] = made, attempted
    if (min(stats.values()) < 0 or stats["reb"] != stats["oreb"] + int(box["DREB"])
            or not 0 <= stats["fgm"] - stats["tpm"] <= stats["fga"] - stats["tpa"]
            or stats["pts"] != 2 * stats["fgm"] + stats["tpm"] + stats["ftm"]):
        raise ValueError(f"Inconsistent stats {box}")
    return stats


def players(team, roster, score, ot, resolve=None):
    code = team_code(team)
    group, = team["statistics"]
    labels = group["labels"]
    result = {}
    for athlete in group["athletes"]:
        if athlete["didNotPlay"]:
            continue
        name = athlete["athlete"]["displayName"]
        if (code, name) == ("MIA", "Bobby Portis"):
            name += " Jr."
        person = (resolve(athlete["athlete"]["id"], code, name) if resolve
                  else roster[code, normalized(name)])
        pid = person["nba_id"]
        minutes = int(athlete["stats"][labels.index("MIN")])
        if pid in result or not 0 <= minutes <= 48 + 5 * ot:
            raise ValueError(f"Invalid player appearance {name}")
        result[pid] = dict(name=person["name"], min=minutes, **line(labels, athlete["stats"]))
    totals = line(labels, group["totals"])
    summed = {key: sum(r[key] for r in result.values()) for key in totals}
    if (summed != totals or totals["pts"] != score
            or abs(sum(r["min"] for r in result.values()) - 240 - 25 * ot) > len(result) / 2):
        raise ValueError(f"Player totals disagree with {code} team totals")
    return result


def scores(competition):
    if not competition["status"]["type"]["completed"]:
        raise ValueError("Game is unfinished")
    result = {}
    for team in competition["competitors"]:
        points = [int(s["displayValue"]) for s in team["linescores"]]
        if len(points) < 4 or int(team["score"]) != sum(points):
            raise ValueError("Inconsistent period scores")
        result[team["homeAway"]] = (team_code(team), points)
    return result


def collect():
    scheduled = {(g["home"], g["away"]) for g in read_csv("schedule.csv") if g["date"] == DATE}
    roster = roster_index()
    events = get("scoreboard?dates=" + DATE.replace("-", ""))["events"]
    if len(events) != 15 or len({g["id"] for g in events}) != len(events):
        raise ValueError("Expected 15 distinct Dec 23 games")
    games = []
    for event in sorted(events, key=lambda g: g["id"]):
        gid = event["id"]
        game, = event["competitions"]
        summary = get("summary?event=" + gid)
        header, = summary["header"]["competitions"]
        result = scores(game)
        if (summary["header"]["id"] != gid or header["date"] != game["date"]
                or datetime.fromisoformat(game["date"]).astimezone(EASTERN).date().isoformat() != DATE
                or event["season"]["year"] != 2027 or event["season"]["type"] != 2
                or scores(header) != result):
            raise ValueError(f"Header mismatch for {gid}")
        home, hp = result["home"]
        away, ap = result["away"]
        scheduled.remove((home, away))
        ot = len(hp) - 4
        if (len(hp) != len(ap) or sum(hp) == sum(ap)
                or any(sum(hp[:q]) != sum(ap[:q]) for q in range(4, len(hp)))):
            raise ValueError(f"Inconsistent overtime scoring for {gid}")
        teams = {team_code(t): t for t in summary["boxscore"]["players"]}
        boxes = {code: players(teams[code], roster, sum(pts), ot) for code, pts in result.values()}
        games.append(dict(gameId=gid, date=DATE, home=home, away=away, homePts=sum(hp),
                          awayPts=sum(ap), homeRegPts=sum(hp[:4]), awayRegPts=sum(ap[:4]), ot=ot,
                          players=boxes, source="https://www.espn.com/nba/boxscore/_/gameId/" + gid))
    if scheduled:
        raise ValueError("Missing scheduled games")
    return games


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Reconcile without changing the snapshot.")
    args = parser.parse_args()
    games = collect()
    if args.check:
        if games != json.loads(OUTPUT.read_text(encoding="utf-8")):
            raise SystemExit("ESPN has changed since import. Review before replacing the snapshot.")
    else:
        text = json.dumps(games, ensure_ascii=False, separators=(",", ":"))
        temp = OUTPUT.with_suffix(".json.tmp")
        temp.write_text(text + "\n", encoding="utf-8", newline="\n")
        temp.replace(OUTPUT)
    n = sum(len(team) for game in games for team in game["players"].values())
    print(f"Verified {len(games)} finals and {n} individual appearances for {DATE}.")


if __name__ == "__main__":
    main()
