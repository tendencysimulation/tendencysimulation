"""Season-based forecasts for the 30 active rosters."""
from collections.abc import Iterator
from functools import lru_cache

import numpy as np

from .availability import lookup
from .fit import efficiency, fit_players, fit_team, learn_decay, prepare_match
from .league import ROSTER_DATE, ROSTERS, TEAMS
from .model import Batch, play
from .season import DATA_URL, data_revision, profile, season, snapshot
from .teamfit import fit_context

CHUNK_SIZE = {100: 10, 1_000: 50, 10_000: 250}
VERSION = "2026-12-23.2"


def validate_pair(home, away):
    if home == away or home not in TEAMS or away not in TEAMS:
        raise ValueError("Select two different NBA teams.")


@lru_cache(maxsize=4)
def fit_league(updated=False):
    data = season(updated)
    return fit_context(data.fixtures), fit_players(data), learn_decay(data)


@lru_cache(maxsize=100)
def _team(code, out=frozenset(), updated=False):
    _, rates, decay = fit_league(updated)
    return fit_team(season(updated), code, [p["id"] for p in ROSTERS[code]], rates, decay, out)


def history(home: str = "LAL", away: str = "DEN", day: str = ROSTER_DATE,
            report=None, revision=None, excluded=None):
    validate_pair(home, away)
    updated = snapshot(day, revision)
    data = season(updated)
    context, _, decay = fit_league(updated)
    # A scenario changes the fitted rotations, never the official report.
    if excluded is None:
        report = report or lookup(day, home, away)
        excluded = exclusions(report, home, away)
    models, _ = _fit_snapshot(home, away, updated, excluded)
    forecast = context.forecast(home, away)
    forecast["rotationScores"] = [efficiency(m) * forecast["pace"] for m in models]
    return dict(teams=[profile(home, updated), profile(away, updated)], forecast=forecast,
                availability=report, day=day,
                validation=context.validation, sampleSize=len(data.fixtures), rotationDecay=decay,
                lastGameDate=data.fixtures[-1]["date"], source="SportsDataverse",
                dataUrl=DATA_URL, asOf=updated.as_of, dataRevision=updated.revision)


def exclusions(report, home, away):
    """Interactive simulations sit everyone named, regardless of designation."""
    teams = report["teams"] if report else {}
    return tuple(frozenset(teams.get(team, {})) for team in (home, away))


def _fit(home, away, day=ROSTER_DATE, excluded=None, revision=None):
    validate_pair(home, away)
    if excluded is None:
        excluded = exclusions(lookup(day, home, away), home, away)
    return _fit_snapshot(home, away, snapshot(day, revision), excluded)


@lru_cache(maxsize=32)
def _fit_snapshot(home, away, updated, excluded):
    context, _, _ = fit_league(updated)
    active = [_team(team, out, updated) for team, out in zip((home, away), excluded)]
    return prepare_match([_team(t, updated=updated) for t in (home, away)],
                         [season(updated).teams[t] for t in (home, away)],
                         context.forecast(home, away), active)


def draw(rng, models, paces, n):
    values = rng.choice(paces, n)
    return play(rng, models, np.floor(values + rng.random(n)).astype(int))


def simulate_chunks(count: int, seed: int, home: str = "LAL", away: str = "DEN",
                    day: str = ROSTER_DATE, excluded=None, revision=None) -> Iterator[Batch]:
    if type(count) is not int or count not in CHUNK_SIZE:
        raise ValueError("Count must be 100, 1000 or 10000")
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("Seed must be an unsigned 32-bit integer")
    models, pace = _fit(home, away, day, excluded, revision)
    rng = np.random.default_rng(seed)
    size = CHUNK_SIZE[count]
    return (draw(rng, models, pace, size) for _ in range(count // size))


def simulate(count: int, seed: int, home: str = "LAL", away: str = "DEN",
             day: str = ROSTER_DATE, excluded=None, revision=None) -> Batch:
    return Batch.combine(list(simulate_chunks(count, seed, home, away, day, excluded, revision)))
