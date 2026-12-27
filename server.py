"""TENDENCY. Same-origin API and optional built React client."""
from contextlib import asynccontextmanager
import csv
import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from threading import Event, Lock, Thread
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Path as Param, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.types import ASGIApp, Message, Receive, Scope, Send

import engine
import schedule
import game_feed
from sync_games import watch
from status_feed import report_for
from engine.season import DATA, snapshot
from engine.league import ROSTER_DATE, TEAM_URLS


class BoundedAPIWrites:
    """Let Uvicorn apply socket backpressure before completing large responses."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            return await self.app(scope, receive, send)

        async def write(message: Message):
            body = message.get("body", b"")
            size = 64 * 1024
            if message["type"] != "http.response.body" or len(body) <= size:
                return await send(message)
            for start in range(0, len(body), size):
                end = start + size
                more = end < len(body) or message.get("more_body", False)
                await send(dict(message, body=body[start:end], more_body=more))

        await self.app(scope, receive, write)


@asynccontextmanager
async def lifespan(app):
    stop = Event()
    worker = Thread(target=watch, args=(stop,), daemon=True, name="game-sync")
    if not game_feed.offline():
        worker.start()
    try:
        yield
    finally:
        stop.set()


app = FastAPI(title="TENDENCY", version=engine.VERSION, lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=2)
# Split after gzip to keep the encoding, payload and Content-Length intact.
app.add_middleware(BoundedAPIWrites)
# Bound peak memory even if several visitors request large batches together.
compute_lock = Lock()
VERSION = engine.VERSION
CUT_OFF = date.fromisoformat(ROSTER_DATE)


def get_day(day: date):
    try:
        return game_feed.get_day(day)
    except schedule.ScheduleUnavailable as exc:
        raise HTTPException(503, "Schedule unavailable for this day") from exc


@app.get("/api/schedule")
def games(day: date, start: date | None = None):
    if not CUT_OFF <= day <= game_feed.LAST:
        raise HTTPException(503, "Schedule unavailable for this day")
    if start is None or not 0 <= (day - start).days <= 7:
        start = day
    if (date.max - start).days < 7:
        raise HTTPException(422, "Choose a date with room for the next week.")
    week = game_feed.week(start)
    selected = week[(day - start).days]
    times = {g["home"] + "-" + g["away"]:
             (report_for(day, g["home"], g["away"], tipoff=g["tipoff"]) or {}).get("asOf")
             for g in selected["games"] if g.get("state") not in ("cancelled", "postponed")}
    revision = snapshot(day.isoformat())
    history = engine.season(revision)
    now = datetime.now(schedule.EASTERN)
    interval = min([300] + [game_feed.refresh_seconds(d, now) for d in week if d["games"] is not None])
    pending = revision.revision < (min(day, now.date()) - timedelta(days=1)).isoformat()
    return JSONResponse({**selected, "version": VERSION, "names": engine.TEAMS,
                         "reportTimes": times, "week": week, "refreshSeconds": interval,
                         "dataRevision": revision.revision, "statsPending": pending,
                         "latestStats": history.fixtures[-1]["date"]},
                        headers={"Cache-Control": "no-store"})


@lru_cache(maxsize=1)
def validation_bytes() -> bytes:
    try:
        path = Path(__file__).resolve().parent / "data" / "validation.json"
        report = json.loads(path.read_text(encoding="utf-8"))
        if report["version"] != VERSION or len(report["games"]) != report["summary"]["n"]:
            raise ValueError
    except (ValueError, KeyError, OSError) as exc:
        raise HTTPException(503, "No evaluation for this model version.") from exc
    with DATA.open(encoding="utf-8-sig", newline="") as log:
        report["playerNames"] = {r["player_id"]: r["name"] for r in csv.DictReader(log)}
    report["validation"] = engine.fit_league()[0].validation
    return JSONResponse(report).body


@app.get("/api/validation")
def backtest():
    # GZipMiddleware modifies the headers of each individual response.
    return Response(validation_bytes(), media_type="application/json")


@lru_cache(maxsize=1)
def recap_bytes():
    from engine.recap import REPORT
    try:
        raw = REPORT.read_bytes()
        data = json.loads(raw)
        if data["version"] != VERSION or len(data["games"]) != data["summary"]["n"]:
            raise ValueError
        return raw
    except (OSError, ValueError, KeyError) as exc:
        raise HTTPException(503, "December 23 replay unavailable.") from exc


@app.get("/api/recap")
def recap():
    return Response(recap_bytes(), media_type="application/json")


def validate_teams(home: str, away: str):
    if home == away or home not in engine.TEAMS or away not in engine.TEAMS:
        raise HTTPException(422, "Choose two different NBA teams.")


LineupMode = Literal["report", "healthy", "custom"]


@dataclass(frozen=True)
class Lineup:
    """The mode and both sets of exclusions belong to the batch cache key."""
    mode: LineupMode
    excluded: tuple[frozenset[str], frozenset[str]]

    def metadata(self):
        return {"lineup": self.mode, "out": sorted(self.excluded[0] | self.excluded[1])}


def resolve_lineup(home: str, away: str, report, mode: LineupMode, out: str | None) -> Lineup:
    """Custom selections replace the entire exclusion list for this run."""
    rosters = [frozenset(p["id"] for p in engine.ROSTERS[team]) for team in (home, away)]
    if mode != "custom" and out is not None:
        raise HTTPException(422, "Select a custom lineup to exclude players manually.")
    listed = tuple(ids & roster for ids, roster in
                   zip(engine.exclusions(report, home, away), rosters))
    if mode == "report":
        excluded = listed
    elif mode == "healthy":
        excluded = (frozenset(), frozenset())
    elif mode == "custom":
        entries = out.split(",") if out else []
        ids = frozenset(entries)
        if len(ids) != len(entries) or not ids <= rosters[0] | rosters[1]:
            raise HTTPException(422, "Select each player only once, from the two teams in this matchup.")
        excluded = tuple(locked | (ids & roster) for locked, roster in zip(listed, rosters))
    else:
        raise HTTPException(422, "Unknown lineup mode.")
    for team, roster, inactive in zip((home, away), rosters, excluded):
        if len(roster - inactive) < 5:
            raise HTTPException(422, f"Keep at least five active players on {team}.")
    return Lineup(mode, excluded)


@app.get("/api/matchup")
def matchup(home: str = "LAL", away: str = "DEN", day: date = CUT_OFF,
            lineup: LineupMode = "report", out: str | None = None):
    validate_teams(home, away)
    if day < CUT_OFF:
        raise HTTPException(422, "This season snapshot can only forecast December 23 onward.")
    fixture = next((g for g in get_day(day)["games"]
                    if g["home"] == home and g["away"] == away), None)
    if not fixture or fixture.get("state") in ("cancelled", "postponed"):
        raise HTTPException(404, "That game is not on the schedule for this day.")
    report = report_for(day, home, away, tipoff=fixture["tipoff"])
    if report and fixture["tipoff"] and datetime.fromisoformat(report["asOf"]) >= datetime.fromisoformat(fixture["tipoff"]):
        raise HTTPException(503, "The injury report does not precede tipoff.")
    selection = resolve_lineup(home, away, report, lineup, out)
    game_info = engine.history(home, away, day.isoformat(), report, excluded=selection.excluded)
    return JSONResponse({
        **game_info, **selection.metadata(), "version": VERSION, "reportTime": (report or {}).get("asOf"),
        "rosterDate": ROSTER_DATE, "rosterSources": [TEAM_URLS[home], TEAM_URLS[away]],
        "tipoff": fixture["tipoff"], "venue": fixture["venue"], "scheduled": True,
    })


def encode_batch(batch: engine.Batch, seed: int, home: str, away: str, day: str, stamp, revision,
                 selection: Lineup) -> bytes:
    result = dict(batch.summary(), seed=seed, count=len(batch.ot), version=VERSION, home=home, away=away, day=day,
                  reportTime=stamp, dataRevision=revision, **selection.metadata(),
                  ot=batch.ot.tolist(), possessions=batch.possessions.tolist())
    return JSONResponse(result).body


@lru_cache(maxsize=4)
def run_batch(count: int, seed: int, home: str, away: str, day: str, stamp, selection: Lineup, revision) -> bytes:
    """Return every game column-wise. A browser can inspect any draw offline."""
    batch = engine.simulate(count, seed, home, away, day, selection.excluded, revision)
    return encode_batch(batch, seed, home, away, day, stamp, revision, selection)


def stream_batch(count: int, seed: int, home: str, away: str, day: str, stamp, selection: Lineup, revision):
    """Generate a complete group of games before sending each NDJSON line."""
    with compute_lock:
        chunks = engine.simulate_chunks(count, seed, home, away, day, selection.excluded, revision)
    while True:
        with compute_lock:
            batch = next(chunks, None)
            if batch is None:
                return
            line = encode_batch(batch, seed, home, away, day, stamp, revision, selection)
        # Do not hold the compute lock while waiting for clients or network I/O.
        yield line + b"\n"


@app.get("/api/simulate/{count}/{seed}")
def simulate(count: int, seed: Annotated[int, Param(ge=0, lt=2**32)],
             home: str = "LAL", away: str = "DEN", stream: bool = False, day: date = CUT_OFF,
             lineup: LineupMode = "report", out: str | None = None):
    validate_teams(home, away)
    if day < CUT_OFF:
        raise HTTPException(422, "The snapshot would include later data.")
    if count not in engine.CHUNK_SIZE:
        raise HTTPException(status_code=422, detail="Choose 100, 1000 or 10000 simulations.")
    fixture = next((g for g in get_day(day)["games"]
                    if g["home"] == home and g["away"] == away), None)
    if fixture and fixture.get("state") in ("cancelled", "postponed"):
        raise HTTPException(409, "This game is postponed or cancelled.")
    report = report_for(day, home, away, tipoff=fixture["tipoff"] if fixture else None)
    revision = engine.data_revision(day.isoformat())
    stamp = (report or {}).get("asOf")
    selection = resolve_lineup(home, away, report, lineup, out)
    day = day.isoformat()
    if stream:
        # The gzip middleware flushes compressed output at every yielded chunk.
        return StreamingResponse(stream_batch(count, seed, home, away, day, stamp, selection, revision),
                                 media_type="application/x-ndjson",
                                 headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
    with compute_lock:
        data = run_batch(count, seed, home, away, day, stamp, selection, revision)
    return Response(data, media_type="application/json",
                    headers={"Cache-Control": "private, max-age=0, must-revalidate"})


dist = Path(__file__).resolve().parent / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="client")
