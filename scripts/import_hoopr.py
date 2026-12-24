"""Rebuild the pinned Dec 23 pregame snapshot from SportsDataverse's public releases."""
import argparse
import csv
import hashlib
import io
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
CUTOFF = "2026-12-23"
ROSTER = ROOT / "data" / f"rosters-{CUTOFF}.csv"
OUTPUT = ROOT / "data" / f"games-{CUTOFF}.csv"
RELEASE = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download/"
# Release files can change daily. Never promote a different source snapshot silently.
ASSETS = {
    "player_box_2027.csv": ("espn_nba_player_boxscores",
                            "4abbcb1f1d2b6021db84ef69a9003913baa7c959207691dc1894d1be6c0fab34"),
    "nba_schedule_2027.csv": ("espn_nba_schedules",
                              "7373ad5d25ed7fcf1af26c7e4aa600672889f835d96a8193992e92be50eeca85"),
    "team_box_2027.csv": ("espn_nba_team_boxscores",
                          "5fe6d03961456a91e9f73b79ac5cc990e6d0b5c2532eaadd2a84b88bdb556949"),
    "nba_player_crosswalk_2027.csv": ("nba_crosswalk",
                                      "2a43dbe9214fead15a6e547f49e353e36a6e7dec3b149066f6400fc0b813164c"),
}
TEAMS = {"GS": "GSW", "NO": "NOP", "NY": "NYK", "SA": "SAS", "UTAH": "UTA", "WSH": "WAS"}
STATS = {
    "pts": "points", "reb": "rebounds", "ast": "assists", "stl": "steals", "blk": "blocks",
    "tov": "turnovers", "fgm": "field_goals_made", "fga": "field_goals_attempted",
    "tpm": "three_point_field_goals_made", "tpa": "three_point_field_goals_attempted",
    "ftm": "free_throws_made", "fta": "free_throws_attempted", "oreb": "offensive_rebounds",
}
FIELDS = ["game_id", "date", "team", "opponent", "home", "ot", "player_id", "name", "min", *STATS,
          "homeRegPts", "awayRegPts"]


def source(cache, filename):
    tag, expected = ASSETS[filename]
    path = cache / filename
    if path.exists():
        data = path.read_bytes()
    else:
        with urlopen(f"{RELEASE}{tag}/{filename}", timeout=60) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"{filename} differs from the pinned release. Supply the archived CSV via --cache.")
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""))


def normalized(name):
    return "".join(c.lower() for c in unicodedata.normalize("NFKD", name) if c.isalnum())


def identities(crosswalk):
    with ROSTER.open(encoding="utf-8", newline="") as f:
        roster = {r["nba_id"]: r for r in csv.DictReader(f)}
    ids = {}
    for row in crosswalk:
        espn, nba = row["espn_athlete_id"], row["nba_player_id"]
        if espn and nba and ids.setdefault(espn, nba) != nba:
            raise ValueError(f"Conflicting identities for ESPN athlete {espn}")
    return roster, ids


def regulation_points(game):
    # ESPN supplies the period scores in an array-like string with no commas
    # between periods. Read only numeric values, never evaluate its contents.
    periods = int(float(game["status_period"]))
    scores = {}
    for side in ("home", "away"):
        raw = re.findall(r"'value': ([0-9.]+)", game[side + "_linescores"])
        values = [int(float(value)) for value in raw]
        if len(values) != periods or sum(values) != int(game[side + "_score"]):
            raise ValueError(f"Period score mismatch for {game['game_id']}")
        scores[side + "RegPts"] = sum(values[:4])
    if (scores["homeRegPts"] == scores["awayRegPts"]) != (periods > 4):
        raise ValueError(f"Overtime mismatch for {game['game_id']}")
    return scores


def normalize(boxes, schedule, crosswalk):
    roster, ids = identities(crosswalk)
    games = {row["game_id"]: row for row in schedule
             if row["season"] == "2027" and row["season_type"] == "2" and row["game_date"] < CUTOFF
             and row["status_type_completed"] == "true" and row["notes_headline"] != "NBA Cup Championship"}
    regulation = {gid: regulation_points(game) for gid, game in games.items()}
    records, seen = [], set()
    totals = defaultdict(Counter)
    for row in boxes:
        gid, espn = row["game_id"], row["athlete_id"]
        if gid not in games or row["did_not_play"] == "true":
            continue
        stats = {key: int(row[col]) for key, col in STATS.items()}
        if not row["minutes"] and not any(stats.values()):
            # Three blank-minute, empty lines have no game participation in ESPN play-by-play.
            # A reported 0.0 is different: those appearances rounded to zero are retained.
            continue
        game = games[gid]
        side = row["home_away"]
        rival = "away" if side == "home" else "home"
        code, opp = row["team_abbreviation"], row["opponent_team_abbreviation"]
        if (game["game_date"] != row["game_date"] or code != game[side + "_abbreviation"] or
                opp != game[rival + "_abbreviation"] or row["team_score"] != game[side + "_score"]):
            raise ValueError(f"Schedule mismatch in {gid}")
        if (min(stats.values()) < 0 or stats["pts"] != 2 * stats["fgm"] + stats["tpm"] + stats["ftm"] or
                any(stats[m] > stats[a] for m, a in (("fgm", "fga"), ("tpm", "tpa"), ("ftm", "fta"))) or
                stats["reb"] != stats["oreb"] + int(row["defensive_rebounds"])):
            raise ValueError(f"Invalid box score in {gid} for ESPN athlete {espn}")
        nba = ids[espn]
        name = row["athlete_display_name"]
        if nba in roster:
            display = roster[nba]["name"]
            # ESPN omits Jr. for Bobby Portis. Both IDs agree with the roster and crosswalk.
            if normalized(display) != normalized(name) and (nba, name) != ("1626171", "Bobby Portis"):
                raise ValueError(f"Identity mismatch for {name}, mapped to {display}")
            player, name = nba, display
        else:
            player = f"espn:{espn}"
        if (gid, player) in seen:
            raise ValueError(f"Duplicate appearance in {gid} for {player}")
        seen.add((gid, player))
        ot = int(float(game["status_period"])) - 4
        played = float(row["minutes"])
        if ot < 0 or not played.is_integer() or not 0 <= played <= 48 + 5 * ot:
            raise ValueError(f"Invalid playing time in {gid} for {player}")
        totals[gid, side].update(stats, minutes=int(played))
        records.append(dict(game_id=gid, date=game["game_date"], team=TEAMS.get(code, code),
                            opponent=TEAMS.get(opp, opp), home=int(side == "home"), ot=ot,
                            player_id=player, name=name, min=int(played), **stats, **regulation[gid]))

    for gid, game in games.items():
        expected = 240 + 25 * (int(float(game["status_period"])) - 4)
        for side in ("home", "away"):
            summary = totals[gid, side]
            if summary["pts"] != int(game[side + "_score"]) or abs(summary["minutes"] - expected) > 3:
                raise ValueError(f"Player totals do not reconcile with {gid} ({side})")
    if (len(games) != 437 or len(records) != 9613 or len({r["player_id"] for r in records}) != 501 or
            {r["team"] for r in records} != {r["team"] for r in roster.values()}):
        raise ValueError("Incomplete 2026–27 pregame snapshot")
    return sorted(records, key=lambda r: (r["date"], r["game_id"], r["home"], r["player_id"])), totals


def verify_team_boxes(totals, boxes):
    """Check each counting column against the separate team table."""
    expected = set(totals)
    columns = dict(STATS, pts="team_score", reb="total_rebounds")
    for row in boxes:
        key = (row["game_id"], row["team_home_away"])
        if key not in totals:
            continue
        expected.remove(key)
        for stat, column in columns.items():
            if totals[key][stat] != int(row[column]):
                raise ValueError(f"Player {stat} differs from team total in {key}")
    if expected:
        raise ValueError("Incomplete team box scores")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / ".cache" / "feeds" / CUTOFF)
    parser.add_argument("--check", action="store_true", help="Compare the snapshot without replacing it")
    args = parser.parse_args()
    rows, totals = normalize(source(args.cache, "player_box_2027.csv"),
                             source(args.cache, "nba_schedule_2027.csv"),
                             source(args.cache, "nba_player_crosswalk_2027.csv"))
    verify_team_boxes(totals, source(args.cache, "team_box_2027.csv"))
    out = io.StringIO(newline="")
    writer = csv.DictWriter(out, fieldnames=FIELDS, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != out.getvalue():
            raise SystemExit("The saved snapshot differs from the verified import")
    else:
        temporary = OUTPUT.with_suffix(".csv.tmp")
        temporary.write_text(out.getvalue(), encoding="utf-8", newline="")
        temporary.replace(OUTPUT)
    print(f"{OUTPUT.name} verified against {len(rows):,} player appearances in 437 games.")


if __name__ == "__main__":
    main()
