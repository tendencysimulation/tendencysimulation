"""Resolve a pregame status only for the exact date, venue and opponent."""
import json
from datetime import datetime
from functools import lru_cache
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data" / "injuries.json"
STATUSES = {"Out", "Available", "Doubtful", "Questionable", "Probable"}


@lru_cache(maxsize=1)
def reports():
    with DATA.open(encoding="utf-8-sig") as src:
        records = json.load(src)
    for key, report in records.items():
        day, teams = key.split("/")
        updated = datetime.fromisoformat(report["asOf"])
        if (not report["source"].startswith("https://ak-static.cms.nba.com/referee/injury/")
                or updated.tzinfo is None or updated.date().isoformat() > day
                or updated >= datetime.fromisoformat(report["tipoff"])
                or report["tipoff"][:10] != day
                or not set(report["teams"]) <= set(teams.split("-"))):
            raise ValueError(f"Invalid injury report {key}")
        for players in report["teams"].values():
            if any(not pid.isdigit() or status not in STATUSES for pid, status in players.items()):
                raise ValueError(f"Invalid player status in {key}")
    return records


def lookup(day, home, away):
    return reports().get(f"{day}/{home}-{away}")


def unavailable(report, team):
    # Unresolved designations are included, without guessed injury odds.
    if report is None:
        return frozenset()
    return frozenset(pid for pid, status in report["teams"].get(team, {}).items()
                     if status == "Out")
