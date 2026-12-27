"""Exercise the browser-facing API over HTTP with a temporary local server."""
from datetime import datetime
import gzip
import json
import socket
from pathlib import Path
from tempfile import TemporaryDirectory
from statistics import mean
from threading import Event, Thread
from time import monotonic
import unittest
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener
from unittest.mock import patch
import zlib

import uvicorn

import engine
from server import app, validation_bytes


LINE_KEYS = set("min pts reb ast stl blk tov fgm fga tpm tpa ftm fta oreb".split())


@patch.dict("os.environ", {"BALLDONTLIE_API_KEY": "", "TENDENCY_OFFLINE": "1"})
class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Isolate the release fixture from live finals archived on the developer's machine.
        cls.enterClassContext(patch("engine.season.UPDATES", Path(cls.enterClassContext(TemporaryDirectory()))))
        cls.environment = patch.dict("os.environ", {"TENDENCY_OFFLINE": "1"})
        cls.environment.start()
        cls.addClassCleanup(cls.environment.stop)
        cls.start_server()

    @classmethod
    def start_server(cls):
        listener = socket.socket()
        cls.addClassCleanup(listener.close)
        listener.bind(("127.0.0.1", 0))
        cls.url = f"http://127.0.0.1:{listener.getsockname()[1]}/api/"
        cls.client = build_opener(ProxyHandler({}))
        service = uvicorn.Server(uvicorn.Config(app, log_level="error"))
        thread = Thread(target=service.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()

        def stop():
            service.should_exit = True
            thread.join(timeout=5)
            if thread.is_alive():
                raise RuntimeError("Local test server failed to shut down")

        cls.addClassCleanup(stop)
        deadline = monotonic() + 5
        while not service.started:
            if not thread.is_alive() or monotonic() > deadline:
                raise RuntimeError("Local test server failed to start")
            thread.join(timeout=0.01)

    def get(self, path, compressed=False):
        encoding = "gzip" if compressed else "identity"
        request = Request(self.url + path, headers={"Accept-Encoding": encoding})
        with self.client.open(request, timeout=15) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers.get_content_type(), "application/json")
            raw = response.read()
            if compressed:
                self.assertEqual(response.headers["Content-Encoding"], "gzip")
                self.assertIn("accept-encoding", response.headers["Vary"].lower())
                decoded = gzip.decompress(raw)
                self.assertLess(len(raw), len(decoded))
                return json.loads(decoded)
            self.assertIsNone(response.headers.get("Content-Encoding"))
            return json.loads(raw)

    def test_matchup(self):
        data = self.get("matchup")
        self.assertEqual(data["source"], "SportsDataverse")
        self.assertIn("espn_nba_player_boxscores", data["dataUrl"])
        self.assertEqual(data["version"], engine.VERSION)
        self.assertEqual(data["rosterDate"], "2026-12-23")
        self.assertEqual(data["lastGameDate"], "2026-12-22")
        self.assertEqual(data["sampleSize"], 437)
        self.assertLess(datetime.fromisoformat(data["asOf"]), datetime.fromisoformat(data["tipoff"]))
        self.assertLess(datetime.fromisoformat(data["availability"]["asOf"]),
                        datetime.fromisoformat(data["tipoff"]))
        self.assertEqual(set(data["availability"]["teams"]), {"LAL", "DEN"})
        self.assertEqual(data["tipoff"], "2026-12-23T22:00:00-05:00")
        self.assertEqual([t["code"] for t in data["teams"]], ["LAL", "DEN"])
        self.assertEqual(data["forecast"]["meetings"], 1)
        self.assertNotEqual(data["forecast"]["scores"], data["forecast"]["baselineScores"])
        for team, n in zip(data["teams"], (29, 27)):
            self.assertEqual(len(team["games"]), n)
            self.assertEqual(len(team["players"]), 18)
            self.assertTrue(all(g["date"] <= data["lastGameDate"] for g in team["games"]))
            for player in team["players"]:
                self.assertTrue({"id", "name", "position", "number", "games"} <= player.keys())
                for game in player["games"]:
                    self.assertLess(game["date"], data["tipoff"][:10])
                    self.assertEqual(game["line"].keys(), LINE_KEYS)
                    self.assertEqual(game["line"], engine.season().lines[game["gameId"], game["team"]][player["id"]])
        players = {p["name"]: p["games"] for team in data["teams"] for p in team["players"]}
        self.assertEqual(players["Arthur Kaluma"], [])
        self.assertEqual({g["team"] for g in players["Rui Hachimura"]}, {"LAC", "DEN"})
        self.assertEqual(len(players["Luka Dončić"]), 24)

    def test_scheduled_matchup_and_bad_pair(self):
        day = self.get("schedule?day=2026-12-23")
        self.assertEqual(day["version"], engine.VERSION)
        self.assertEqual(len(day["games"]), 15)
        self.assertEqual(day["week"][-1]["date"], "2026-12-30")
        self.assertEqual(sum(len(d["games"]) for d in day["week"]), 59)
        shifted = self.get("schedule?day=2026-12-30&start=2026-12-23")
        self.assertEqual(shifted["week"], day["week"])
        self.assertEqual(shifted["week"][-1]["games"], shifted["games"])
        rollover = self.get("schedule?day=2026-12-31&start=2026-12-23")
        self.assertEqual(rollover["week"][0]["date"], "2026-12-31")
        self.assertEqual(rollover["week"][-1]["date"], "2027-01-07")
        game = self.get("matchup?day=2026-12-23&home=BOS&away=POR")
        self.assertEqual([t["code"] for t in game["teams"]], ["BOS", "POR"])
        self.assertTrue(game["scheduled"])
        self.assertEqual(game["forecast"]["meetings"], 0)
        self.assertEqual(game["forecast"]["scores"], game["forecast"]["baselineScores"])
        self.assertEqual(game["tipoff"], "2026-12-23T19:30:00-05:00")
        later = self.get("matchup?day=2026-12-30&home=GSW&away=HOU")
        self.assertEqual(later["lastGameDate"], "2026-12-23")
        self.assertEqual(later["sampleSize"], 452)
        self.assertEqual(later["tipoff"], "2026-12-30T22:00:00-05:00")
        for url, code in [("matchup?day=2026-12-23&home=BOS&away=NYK", 404),
                          ("matchup?day=2026-12-22&home=GSW&away=DAL", 422),
                          ("matchup?day=2026-12-24", 404),
                          ("matchup?home=DEN&away=DEN", 422),
                          ("simulate/100/42?home=ABC&away=BOS", 422),
                          ("simulate/100/42?home=ATL&away=ATL", 422),
                          ("simulate/100/42?day=2026-12-22", 422),
                          ("simulate/100/42?day=2026-12-22&stream=true", 422),
                          ("schedule?day=2027-06-01", 503)]:
            with self.assertRaises(HTTPError) as failure:
                self.get(url)
            self.assertEqual(failure.exception.code, code)

    def test_full_batch_gzip(self):
        matchup = self.get("matchup")
        result = self.get("simulate/10000/42", compressed=True)
        self.assertEqual(result["count"], 10_000)
        self.assertEqual(result["seed"], 42)
        self.assertEqual(result["version"], matchup["version"])
        self.assertEqual(result["day"], matchup["day"])
        self.assertEqual(result["reportTime"], matchup["availability"]["asOf"])
        self.assertEqual([result["home"], result["away"]], ["LAL", "DEN"])
        self.assertEqual(len(result["teams"]), 2)
        self.assertEqual(len(result["ot"]), 10_000)
        self.assertEqual(len(result["possessions"]), 10_000)
        for team, roster in zip(result["teams"], matchup["teams"]):
            self.assertEqual(len(team["scores"]), 10_000)
            self.assertEqual(len(team["teamRebounds"]), 10_000)
            self.assertEqual(len(team["players"]), len(roster["players"]))
            statuses = matchup["availability"]["teams"][roster["code"]]
            for player, profile in zip(team["players"], roster["players"]):
                if profile["id"] in statuses:
                    self.assertTrue(all(not any(v) for v in player.values()))
                else:
                    self.assertGreater(min(player["min"]), 0, profile["name"])
                self.assertEqual(player.keys(), LINE_KEYS)
                for series in player.values():
                    self.assertEqual(len(series), 10_000)
            for i, score in enumerate(team["scores"]):
                self.assertEqual(sum(p["pts"][i] for p in team["players"]), score)
                self.assertEqual(sum(p["min"][i] for p in team["players"]),
                                 240 + result["ot"][i] * 25)

    def test_seed_boundaries_and_replay(self):
        for count, seed in ((100, 0), (1_000, 2**32 - 1)):
            path = f"simulate/{count}/{seed}"
            data = self.get(path)
            self.assertEqual((data["count"], data["seed"]), (count, seed))
            self.assertEqual(len(data["ot"]), count)
            self.assertEqual(data, self.get(path, compressed=True))

    def stream(self, path, compressed=True):
        encoding = "gzip" if compressed else "identity"
        request = Request(self.url + path, headers={"Accept-Encoding": encoding})
        with self.client.open(request, timeout=15) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers.get_content_type(), "application/x-ndjson")
            self.assertEqual(response.headers.get("Content-Encoding"), "gzip" if compressed else None)
            raw = response.read()
            decoded = gzip.decompress(raw) if compressed else raw
            self.assertTrue(decoded.endswith(b"\n"))
            return [json.loads(line) for line in decoded.splitlines()]

    def test_stream_matches_full_batch(self):
        for count, size in ((100, 10), (1000, 50), (10000, 250)):
            with self.subTest(count=count):
                path = f"simulate/{count}/42?home=DEN&away=NYK"
                full = self.get(path, compressed=True)
                self.assertEqual(full["version"], engine.VERSION)
                parts = self.stream(path + "&stream=true", compressed=count != 100)
                self.assertEqual(len(parts), count // size)
                for j, part in enumerate(parts):
                    span = slice(j * size, (j + 1) * size)
                    self.assertEqual(part.keys(), full.keys())
                    self.assertEqual(part["count"], size)
                    for key in ("home", "away", "seed", "version", "day", "reportTime"):
                        self.assertEqual(part[key], full[key])
                    for key in ("ot", "possessions"):
                        self.assertEqual(part[key], full[key][span])
                    self.assertEqual(len(part["teams"]), 2)
                    for a, b in zip(part["teams"], full["teams"]):
                        self.assertEqual(a["scores"], b["scores"][span])
                        self.assertEqual(a["teamRebounds"], b["teamRebounds"][span])
                        self.assertEqual(len(a["players"]), len(b["players"]))
                        for small, large in zip(a["players"], b["players"]):
                            self.assertEqual(small, {k: v[span] for k, v in large.items()})

    def test_dated_results_and_reports_do_not_cross_the_pregame_cutoff(self):
        def luka(match):
            return next(p["games"] for p in match["teams"][0]["players"] if p["id"] == "1629029")

        earlier = self.get("matchup?day=2026-12-23&home=LAL&away=DEN")
        upcoming = self.get("matchup?day=2026-12-29&home=LAL&away=HOU")
        self.assertIsNone(upcoming["availability"])
        self.assertEqual(upcoming["lastGameDate"], "2026-12-23")
        self.assertEqual(earlier["lastGameDate"], "2026-12-22")
        self.assertEqual(luka(upcoming)[:-1], luka(earlier))
        self.assertEqual(luka(upcoming)[-1]["date"], "2026-12-23")
        self.assertEqual(luka(upcoming)[-1]["line"]["pts"], 24)
        self.assertEqual(earlier, self.get("matchup"))
        path = "simulate/100/42?day=2026-12-29&home=LAL&away=HOU"
        future = self.get(path)
        self.assertEqual(future["day"], upcoming["day"])
        self.assertIsNone(future["reportTime"])
        for side in future["teams"]:
            self.assertTrue(all(min(p["min"]) > 0 for p in side["players"]))
        streamed = self.stream(path + "&stream=true")
        self.assertTrue(all(b["day"] == upcoming["day"] and b["reportTime"] is None for b in streamed))
        for i, team in enumerate(future["teams"]):
            self.assertEqual(team["scores"], [n for b in streamed for n in b["teams"][i]["scores"]])
        self.assertEqual(self.get("simulate/100/42")["reportTime"], earlier["availability"]["asOf"])

    def test_gzip_first_line_arrives_before_second_draw(self):
        # Prevent production of the second group until the client can inspect the first.
        received = Event()
        original = engine.simulate_chunks

        def gated_draws(*args, **kwargs):
            chunks = original(*args, **kwargs)
            yield next(chunks)
            if received.wait(timeout=5):
                yield from chunks

        request = Request(self.url + "simulate/100/3?stream=true", headers={"Accept-Encoding": "gzip"})
        with patch("engine.simulate_chunks", gated_draws), self.client.open(request, timeout=5) as response:
            try:
                decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
                first = b""
                while not first.endswith(b"\n"):
                    block = response.read1(65536)
                    self.assertTrue(block)
                    first += decoder.decompress(block)
                self.assertEqual(json.loads(first)["count"], 10)
            finally:
                received.set()
            self.assertEqual(len(decoder.decompress(response.read()).splitlines()), 9)

    def test_validation_reconciles_with_all_held_out_games(self):
        report = self.get("validation", compressed=True)
        for compressed in [False, True]:
            self.assertEqual(report, self.get("validation", compressed=compressed))
        self.assertEqual(report["version"], engine.VERSION)
        games, metrics = report["games"], report["summary"]
        self.assertEqual((metrics["start"], metrics["end"]), ("2026-12-10", "2026-12-22"))
        self.assertEqual((metrics["n"], metrics["draws"]), (95, 10_000))
        season = engine.season()
        held = [g for g in season.fixtures if g["date"] >= metrics["start"]]
        self.assertEqual([g["gameId"] for g in games], [g["gameId"] for g in held])
        errors, covered, brier = [], [], []
        for g, fixture in zip(games, held):
            self.assertEqual(g["actual"], [fixture["homePts"], fixture["awayPts"]])
            self.assertEqual(g["ot"], fixture["ot"])
            self.assertEqual(g["date"], fixture["date"])
            a, b = g["actual"]
            self.assertTrue(0 <= g["homeWin"] <= 1)
            brier.append((g["homeWin"] - (a > b)) ** 2)
            for side, team in enumerate((g["home"], g["away"])):
                rows = [p for p in g["players"] if p["team"] == team]
                self.assertAlmostEqual(sum(p["forecast"][0] for p in rows), g["forecast"][side])
                errors.append(g["forecast"][side] - g["actual"][side])
                covered.append(g["low"][side] <= g["actual"][side] <= g["high"][side])
                prior = [h["score"] for h in season.teams[team] if h["date"] < g["date"]]
                self.assertAlmostEqual(g["naive"][side], mean(prior))
                # Forecast membership follows the most recent box strictly before game day.
                previous = {pid: last["team"] for pid, logs in season.players.items()
                            if (last := next((x for x in reversed(logs) if x["date"] < g["date"]), None))}
                expected = {pid for pid, code in previous.items() if code == team}
                self.assertCountEqual([p["id"] for p in rows], expected)
                actual = season.lines[g["gameId"], team]
                self.assertEqual(set(actual) - expected, {pid for t, pid in g["missed"] if t == team})
                for p in rows:
                    line = actual.get(p["id"])
                    self.assertEqual(p["played"], line is not None)
                    observed = [line[k] for k in ("pts", "reb", "ast")] if line else [0, 0, 0]
                    self.assertEqual(p["actual"], observed)
        self.assertAlmostEqual(metrics["mae"], mean(map(abs, errors)))
        self.assertAlmostEqual(metrics["rmse"], mean(x ** 2 for x in errors) ** 0.5)
        self.assertAlmostEqual(metrics["coverage"], mean(covered))
        self.assertAlmostEqual(metrics["brier"], mean(brier))

        rows = [p for g in games for p in g["players"]]
        self.assertEqual(len(rows), metrics["players"]["n"])
        self.assertEqual(sum(not p["played"] for p in rows), metrics["players"]["dnp"])
        self.assertEqual(sum(len(g["missed"]) for g in games), metrics["players"]["missed"])
        for i, stat in enumerate(("pts", "reb", "ast")):
            absolute = [abs(p["forecast"][i] - p["actual"][i]) for p in rows]
            self.assertAlmostEqual(mean(absolute), metrics["players"][stat]["mae"])

    def test_rejects_wrong_or_incomplete_validation_version(self):
        validation_bytes.cache_clear()
        for report in ({"version": "other", "games": [], "summary": {"n": 0}},
                       {"version": engine.VERSION, "games": [], "summary": {"n": 95}}):
            with patch("server.Path.read_text", return_value=json.dumps(report)):
                with self.assertRaises(HTTPError) as response:
                    self.get("validation")
                self.assertEqual(response.exception.code, 503)

    def test_scenarios_change_minutes_but_never_the_official_report(self):
        fixture = "?day=2026-12-25&home=LAL&away=PHI"
        luka, reaves, embiid = "1629029", "1630559", "203954"
        original = self.get("matchup" + fixture)
        self.assertEqual(original["availability"]["teams"]["LAL"][luka], "Out")
        listed = set().union(*original["availability"]["teams"].values())
        scores = []
        for query, excluded in [("", listed), ("&lineup=healthy", set()),
                                ("&lineup=custom&out=" + embiid + "," + reaves, listed | {reaves})]:
            path = "simulate/100/91" + fixture + query
            match = self.get("matchup" + fixture + query)
            batch = self.get(path)
            scores.append(batch["teams"][0]["scores"])
            self.assertEqual(match["availability"], original["availability"])
            self.assertEqual(batch["out"], sorted(excluded))
            self.assertEqual(match["out"], batch["out"])
            chunks = self.stream(path + "&stream=true")
            self.assertTrue(all(b["out"] == batch["out"] and b["lineup"] == match["lineup"] for b in chunks))
            for t, team in enumerate(match["teams"]):
                players = batch["teams"][t]["players"]
                self.assertEqual(batch["teams"][t]["scores"], [v for b in chunks for v in b["teams"][t]["scores"]])
                for p, stats in zip(team["players"], players, strict=True):
                    if p["id"] in excluded:
                        self.assertFalse(any(any(line) for line in stats.values()))
                    else:
                        self.assertGreater(min(stats["min"]), 0)
                for i, ot in enumerate(batch["ot"]):
                    self.assertEqual(sum(p["min"][i] for p in players), 240 + 25 * ot)
                    self.assertEqual(sum(p["pts"][i] for p in players), batch["teams"][t]["scores"][i])
        self.assertNotEqual(scores[0], scores[1])
        self.assertNotEqual(scores[1], scores[2])
        self.assertEqual(self.get("simulate/100/91" + fixture)["teams"][0]["scores"], scores[0])

    def test_all_report_designations_are_locked_unless_healthy(self):
        report = self.get("matchup")["availability"]
        for designation in ("Doubtful", "Questionable", "Probable", "Available", "Out"):
            report["teams"]["LAL"]["1629029"] = designation
            with self.subTest(designation=designation), patch("server.report_for", return_value=report):
                for mode in ("report", "custom", "healthy"):
                    batch = self.get("simulate/100/27?lineup=" + mode)
                    self.assertEqual("1629029" in batch["out"], mode != "healthy")
                    minutes = batch["teams"][0]["players"][0]["min"]
                    self.assertTrue(all((m > 0) == (mode == "healthy") for m in minutes))

    def test_custom_rotation_limits(self):
        ids = [p["id"] for p in engine.ROSTERS["LAL"] if p["id"] not in self.get("matchup")["out"]]
        base = "lineup=custom&out="
        for args in ["lineup=unknown", "lineup=healthy&out=1629029", base + "203954",
                     base + "1629029,1629029", base + ",".join(ids[4:])]:
            for path in ("matchup?", "simulate/100/3?stream=true&"):
                with self.assertRaises(HTTPError) as caught:
                    self.get(path + args)
                self.assertEqual(caught.exception.code, 422)
        five = self.get("simulate/100/3?" + base + ",".join(ids[5:]))
        for p in [row for row in five["teams"][0]["players"] if any(row["min"])]:
            self.assertEqual(p["min"], [48 + 5 * ot for ot in five["ot"]])

    def test_invalid_inputs(self):
        for path in ("1/0", "-100/3", "9999/42", "10001/0", "many/3",
                     "100/-1", "100/4294967296", "100/1.5", "100/abc",
                     "99/1?stream=true", "100/2?stream=true&home=XYZ", "100/4?stream=unknown"):
            with self.subTest(path=path):
                with self.assertRaises(HTTPError) as caught:
                    self.client.open(self.url + "simulate/" + path, timeout=5)
                with caught.exception as error:
                    self.assertEqual(error.code, 422)
                    self.assertTrue(json.load(error)["detail"])


if __name__ == "__main__":
    unittest.main()
