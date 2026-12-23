"""TENDENCY Phase 1. Same-origin API and optional built React client."""
from datetime import date
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Annotated

from fastapi import FastAPI, HTTPException, Path as Param, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

import engine
import schedule
from engine.league import ROSTER_DATE, TEAM_URLS


app = FastAPI(title="TENDENCY", version="0.1.0")
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=2)
# Bound peak memory even if several visitors request large batches together.
compute_lock = Lock()
VERSION = "demo-4"
LEGACY_VERSION = "demo-3"


def get_day(day: date):
    try:
        return schedule.get_schedule(day)
    except schedule.ScheduleUnavailable as exc:
        raise HTTPException(503, "Schedule unavailable for this day") from exc


@app.get("/api/schedule")
def games(day: date, start: date | None = None):
    selected = get_day(day)
    if start is None or not 0 <= (day - start).days <= 7:
        start = day
    if (date.max - start).days < 7:
        raise HTTPException(422, "Choose a date with room for the next week.")
    return {**selected, "names": engine.TEAMS, "week": schedule.schedule_window(start, selected)}


def validate_teams(home: str, away: str):
    if home == away or home not in engine.TEAMS or away not in engine.TEAMS:
        raise HTTPException(422, "Choose two different NBA teams.")


@app.get("/api/matchup")
def matchup(home: str = "LAL", away: str = "GSW", day: date | None = None):
    validate_teams(home, away)
    fixture = {"tipoff": "2026-02-28T17:30:00-08:00", "venue": "Crypto.com Arena"}
    if day is not None:
        fixture = next((g for g in get_day(day)["games"]
                        if g["home"] == home and g["away"] == away), None)
        if not fixture:
            raise HTTPException(404, "That game is not on the schedule for this day.")
    elif (home, away) != ("LAL", "GSW"):
        raise HTTPException(422, "Give the date of the scheduled game.")
    return JSONResponse({
        **engine.history(home, away), "version": VERSION, "source": "Synthetic demo",
        "rosterDate": ROSTER_DATE, "rosterSources": [TEAM_URLS[home], TEAM_URLS[away]],
        "tipoff": fixture["tipoff"], "venue": fixture["venue"], "scheduled": day is not None,
        "asOf": "2026-02-26T23:59:00-08:00",
    })


def encode_batch(batch: engine.Batch, seed: int, home: str, away: str, legacy: bool) -> bytes:
    version = LEGACY_VERSION if legacy else VERSION
    result = dict(batch.summary(), seed=seed, count=len(batch.ot), version=version, home=home, away=away,
                  ot=batch.ot.tolist(), possessions=batch.possessions.tolist())
    return JSONResponse(result).body


@lru_cache(maxsize=4)
def run_batch(count: int, seed: int, home: str, away: str, legacy: bool = False) -> bytes:
    """Return every game column-wise. A browser can inspect any draw offline."""
    batch = engine.simulate(count, seed, home, away, legacy=legacy)
    return encode_batch(batch, seed, home, away, legacy)


def stream_batch(count: int, seed: int, home: str, away: str, legacy: bool):
    """Generate a complete group of games before sending each NDJSON line."""
    with compute_lock:
        chunks = engine.simulate_chunks(count, seed, home, away, legacy=legacy)
    while True:
        with compute_lock:
            batch = next(chunks, None)
            if batch is None:
                return
            line = encode_batch(batch, seed, home, away, legacy)
        # Do not hold the compute lock while waiting for clients or network I/O.
        yield line + b"\n"


@app.get("/api/simulate/{count}/{seed}")
def simulate(count: int, seed: Annotated[int, Param(ge=0, lt=2**32)],
             home: str = "LAL", away: str = "GSW", stream: bool = False, legacy: bool = False):
    validate_teams(home, away)
    if count not in engine.CHUNK_SIZE:
        raise HTTPException(status_code=422, detail="Choose 100, 1000 or 10000 simulations.")
    if stream:
        # The gzip middleware flushes compressed output at every yielded chunk.
        return StreamingResponse(stream_batch(count, seed, home, away, legacy),
                                 media_type="application/x-ndjson",
                                 headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
    with compute_lock:
        data = run_batch(count, seed, home, away, legacy)
    return Response(data, media_type="application/json",
                    headers={"Cache-Control": "private, max-age=0, must-revalidate"})


dist = Path(__file__).resolve().parent / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="client")
