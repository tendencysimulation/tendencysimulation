"""Synthetic practice data built on the supplied roster snapshot.

Player identity comes only from league.ROSTERS. Roles, minutes, games and
rates below are fictional. No entry here indicates real injury or availability.
"""
from datetime import date, timedelta
from functools import lru_cache

import numpy as np

from .league import ROSTERS, TEAMS
from .model import TeamModel, play

SEASON = 40
MEETINGS = (5, 24, 35)

# Anonymous profiles used *only* for generating training fixtures.
# Each row: per-36-minute 2PA, 3PA, FTA, TOV, shooting percentages (2, 3, FT),
# then per-36-minute OREB, DREB, AST, STL, BLK. Rows represent guards,
# forwards and centers respectively. Estimates for simulations come from the
# generated logs, never from these role tables directly.
LEAD = [
    (11, 10, 9, 4.0, 57, 36, 80, 0.9, 7, 8.9, 1.4, 0.4),
    (12, 8, 7, 3.0, 55, 37, 83, 1.4, 6, 4.6, 1.1, 0.7),
    (14, 5, 7, 3.7, 61, 36, 80, 3.2, 9, 6.0, 1.1, 1.7),
]
SECONDARY = [
    (8, 8, 5, 2.7, 54, 37, 87, 0.7, 3, 5.2, 1.2, 0.2),
    (11, 5, 5, 3.4, 57, 36, 75, 1.0, 6, 5.3, 1.0, 0.6),
    (11, 3, 5, 2.3, 59, 34, 76, 3.3, 7, 3.1, 0.7, 1.4),
]
STARTER = [
    (6, 6, 2, 1.8, 50, 36, 75, 1.2, 4, 3.8, 1.0, 0.2),
    (6, 5, 2, 1.2, 55, 39, 77, 1.3, 5, 2.1, 0.6, 0.5),
    (9, 1, 3, 1.5, 63, 29, 73, 3.3, 8, 1.4, 0.7, 1.4),
]
BENCH = [
    (4, 6, 2, 1.9, 49, 33, 76, 0.6, 3, 3.8, 1.3, 0.3),
    (6, 4, 3, 1.5, 54, 34, 73, 1.8, 5, 1.7, 0.9, 0.5),
    (8, 0, 3, 1.3, 62, 0, 67, 3.8, 6, 1.6, 0.9, 1.9),
]


def _rotations(rng, size):
    """Seven regulars and three rotating reserves, stored in full roster order."""
    if size < 10:
        raise ValueError("A synthetic team requires ten or more players")
    order = np.arange(7, size)
    rows = np.zeros((SEASON, size), dtype=int)
    for game, row in enumerate(rows):
        # Cycle through a shuffled bench to give every player exposure. For
        # the three selected reserves, earlier roster slots get more minutes.
        if game % len(order) == 0:
            rng.shuffle(order)
        reserves = np.sort(order[(game + np.arange(3)) % len(order)])
        active = np.concatenate((np.arange(7), reserves))
        minutes = np.array([36, 34, 34, 29, 28, 22, 18, 16, 13, 10])
        left, right = rng.permutation(10).reshape(2, -1)
        change = rng.integers(-6, 7, size=5)
        minutes[left] += change
        minutes[right] -= change
        row[active] = minutes
    return rows


def _template(rng, positions):
    profiles = [LEAD, SECONDARY, SECONDARY, STARTER, STARTER]
    rows = []
    for rank, position in enumerate(positions):
        primary = (position or "F").upper().split("-")[0].strip()
        slot = 0 if primary in {"G", "PG", "SG", "GUARD"} else 2 if primary in {"C", "CENTER"} else 1
        profile = profiles[rank] if rank < len(profiles) else BENCH
        rows.append(profile[slot])
    values = np.asarray(rows, dtype=float).T
    events = values[:4] / 36
    events[2] /= 2  # free throw trips
    return TeamModel(_rotations(rng, len(positions)), events, values[4:7] / 100,
                     values[7:] / 36, rng.choice([0.235, 0.245]), rng.choice([0.625, 0.670]),
                     rng.choice([0.55, 0.56]), rng.choice([0.104, 0.108]))


@lru_cache(maxsize=1)
def _field():
    """Anonymous opponent for non-head-to-head rows."""
    return _template(np.random.default_rng(164), "GFGFCGFGCF")


@lru_cache(maxsize=len(TEAMS))
def _team(code):
    rng = np.random.default_rng(int.from_bytes(code.encode("ascii"), "big"))
    players = ROSTERS[code]
    model = _template(rng, [p["position"] for p in players])
    pace = rng.integers(95, 104) + rng.integers(-9, 10, size=SEASON)
    return model, players, play(rng, [model, _field()], pace)


def synthetic_history(home="LAL", away="GSW"):
    if home not in TEAMS or away not in TEAMS or home == away:
        raise ValueError("Choose two different NBA team codes")
    # Canonical order makes reversing a fixture reuse exactly the same game logs.
    pair = sorted([home, away])
    opponents = [code for code in TEAMS if code not in pair]
    models, players, independent = zip(*(_team(code) for code in pair))
    seed = int.from_bytes("".join(pair).encode("ascii"), "big")
    rng = np.random.default_rng(seed)
    pace = rng.choice(np.concatenate([b.reg_pace for b in independent]), size=len(MEETINGS))
    series = play(rng, models, pace)
    meetings = {j: series.game(k) for k, j in enumerate(MEETINGS)}
    teams = [dict(code=code, name=TEAMS[code], players=players[i], games=[])
             for i, code in enumerate(pair)]
    for j in range(SEASON):
        day = date(2026, 2, 26) - timedelta(days=3 * (SEASON - 1 - j))
        together = j in meetings
        for i, team in enumerate(teams):
            game = meetings[j] if together else independent[i].game(j)
            side = i if together else 0
            other = game["teams"][1 - side]
            team["games"].append({
                **game["teams"][side],
                "against": other["score"],
                "opponentTurnovers": sum(p["tov"] for p in other["lines"]),
                "opponentMisses": sum(p["fga"] - p["fgm"] for p in other["lines"]),
                "ot": game["ot"], "possessions": game["possessions"],
                "regulationPossessions": game["regulationPossessions"],
                "date": day.isoformat(), "home": (i + j) % 2 == 0,
                "opponent": pair[1-i] if together else opponents[(j + 11*i) % len(opponents)],
            })
    return {"teams": teams if pair[0] == home else teams[::-1]}
