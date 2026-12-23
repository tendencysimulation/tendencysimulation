"""Public interface for the synthetic matchup engine."""
from collections.abc import Iterator
from functools import lru_cache

import numpy as np

from .fixture import synthetic_history
from .league import TEAMS
from .model import Batch, TeamModel, play

# These draw sizes are part of the demo-4 replay contract.
CHUNK_SIZE = {100: 10, 1_000: 50, 10_000: 250}


@lru_cache(maxsize=12)
def history(home: str = "LAL", away: str = "GSW"):
    """Read-only by convention. The synthetic source is deterministic."""
    return synthetic_history(home, away)


@lru_cache(maxsize=32)
def _fit(home, away):
    teams = history(home, away)["teams"]
    models = [TeamModel.fit(team["games"]) for team in teams]
    # Both participants' histories are represented equally, including shared games.
    pace = [g["regulationPossessions"] for team in teams for g in team["games"]]
    return models, pace


def simulate_chunks(count: int, seed: int, home: str = "LAL", away: str = "GSW",
                    *, legacy: bool = False) -> Iterator[Batch]:
    """Draw only when requested, preserving one RNG stream across the run."""
    if type(count) is not int or count not in CHUNK_SIZE:
        raise ValueError("Count must be 100, 1000 or 10000")
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("Seed must be an unsigned 32-bit integer")
    models, pace = _fit(home, away)
    rng = np.random.default_rng(seed)
    size = count if legacy else CHUNK_SIZE[count]
    return (play(rng, models, rng.choice(pace, size=size)) for _ in range(count // size))


def simulate(count: int, seed: int, home: str = "LAL", away: str = "GSW",
             *, legacy: bool = False) -> Batch:
    """Use the same draw order as the stream. Legacy replays use one vectorized draw."""
    chunks = simulate_chunks(count, seed, home, away, legacy=legacy)
    return next(chunks) if legacy else Batch.combine(list(chunks))
