"""December 23, 2026 NBA membership. See docs/rosters.md for provenance."""
import csv
from pathlib import Path

TEAMS = {
    "ATL": "Atlanta Hawks", "BOS": "Boston Celtics", "BKN": "Brooklyn Nets",
    "CHA": "Charlotte Hornets", "CHI": "Chicago Bulls", "CLE": "Cleveland Cavaliers",
    "DAL": "Dallas Mavericks", "DEN": "Denver Nuggets", "DET": "Detroit Pistons",
    "GSW": "Golden State Warriors", "HOU": "Houston Rockets", "IND": "Indiana Pacers",
    "LAC": "Los Angeles Clippers", "LAL": "Los Angeles Lakers", "MEM": "Memphis Grizzlies",
    "MIA": "Miami Heat", "MIL": "Milwaukee Bucks", "MIN": "Minnesota Timberwolves",
    "NOP": "New Orleans Pelicans", "NYK": "New York Knicks", "OKC": "Oklahoma City Thunder",
    "ORL": "Orlando Magic", "PHI": "Philadelphia 76ers", "PHX": "Phoenix Suns",
    "POR": "Portland Trail Blazers", "SAC": "Sacramento Kings", "SAS": "San Antonio Spurs",
    "TOR": "Toronto Raptors", "UTA": "Utah Jazz", "WAS": "Washington Wizards",
}

ROSTER_DATE = "2026-12-23"
TEAM_URLS = {
    "ATL": "https://www.nba.com/team/1610612737/hawks",
    "BOS": "https://www.nba.com/team/1610612738/celtics",
    "BKN": "https://www.nba.com/team/1610612751/nets",
    "CHA": "https://www.nba.com/team/1610612766/hornets",
    "CHI": "https://www.nba.com/team/1610612741/bulls",
    "CLE": "https://www.nba.com/team/1610612739/cavaliers",
    "DAL": "https://www.nba.com/team/1610612742/mavericks",
    "DEN": "https://www.nba.com/team/1610612743/nuggets",
    "DET": "https://www.nba.com/team/1610612765/pistons",
    "GSW": "https://www.nba.com/team/1610612744/warriors",
    "HOU": "https://www.nba.com/team/1610612745/rockets",
    "IND": "https://www.nba.com/team/1610612754/pacers",
    "LAC": "https://www.nba.com/team/1610612746/clippers",
    "LAL": "https://www.nba.com/team/1610612747/lakers",
    "MEM": "https://www.nba.com/team/1610612763/grizzlies",
    "MIA": "https://www.nba.com/team/1610612748/heat",
    "MIL": "https://www.nba.com/team/1610612749/bucks",
    "MIN": "https://www.nba.com/team/1610612750/timberwolves",
    "NOP": "https://www.nba.com/team/1610612740/pelicans",
    "NYK": "https://www.nba.com/team/1610612752/knicks",
    "OKC": "https://www.nba.com/team/1610612760/thunder",
    "ORL": "https://www.nba.com/team/1610612753/magic",
    "PHI": "https://www.nba.com/team/1610612755/76ers",
    "PHX": "https://www.nba.com/team/1610612756/suns",
    "POR": "https://www.nba.com/team/1610612757/trail-blazers",
    "SAC": "https://www.nba.com/team/1610612758/kings",
    "SAS": "https://www.nba.com/team/1610612759/spurs",
    "TOR": "https://www.nba.com/team/1610612761/raptors",
    "UTA": "https://www.nba.com/team/1610612762/jazz",
    "WAS": "https://www.nba.com/team/1610612764/wizards",
}


def load_rosters():
    rosters = {code: [] for code in TEAMS}
    seen = set()
    snapshot = Path(__file__).resolve().parents[1] / "data" / f"rosters-{ROSTER_DATE}.csv"
    with snapshot.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            team = rosters[row["team"]]
            if row["nba_id"] in seen or not row["nba_id"].isdigit():
                raise ValueError("Duplicate or missing NBA player ID")
            if not row["number"].isdigit() or any(p["number"] == row["number"] for p in team):
                raise ValueError(f"Missing or duplicate jersey on {row['team']}")
            seen.add(row["nba_id"])
            team.append(dict(id=row["nba_id"], name=row["name"], number=row["number"],
                             position=row["position"], twoWay=row["two_way"] == "1"))
    if any(len(r) < 10 for r in rosters.values()):
        raise ValueError("Incomplete team in roster snapshot")
    return rosters


ROSTERS = load_rosters()
