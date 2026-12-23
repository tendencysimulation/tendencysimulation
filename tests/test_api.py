"""Exercise the browser-facing API over HTTP with a temporary local server."""
import gzip
import json
import socket
from threading import Event, Thread
from time import monotonic
import unittest
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener
from unittest.mock import patch
import zlib

import uvicorn

import engine
from server import app


LINE_KEYS = set("min pts reb ast stl blk tov fgm fga tpm tpa ftm fta oreb".split())


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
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
        self.assertIn("synthetic", data["source"].lower())
        self.assertTrue(data["version"])
        self.assertLess(data["asOf"], data["tipoff"])
        self.assertEqual([t["code"] for t in data["teams"]], ["LAL", "GSW"])
        for team in data["teams"]:
            self.assertEqual(len(team["games"]), 40)
            self.assertEqual(len(team["players"]), 18)
            self.assertEqual(data["rosterDate"], "2026-12-23")
            for player in team["players"]:
                self.assertTrue({"id", "name", "position", "number"} <= player.keys())
            for game in team["games"]:
                self.assertLess(game["date"], data["tipoff"][:10])
                self.assertEqual(len(game["lines"]), len(team["players"]))
                self.assertEqual(game["score"], sum(p["pts"] for p in game["lines"]))
                for line in game["lines"]:
                    self.assertEqual(line.keys(), LINE_KEYS)

    @patch.dict("os.environ", {"BALLDONTLIE_API_KEY": ""})
    def test_scheduled_matchup_and_bad_pair(self):
        day = self.get("schedule?day=2026-12-23")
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
        self.assertEqual(game["tipoff"], "2026-12-23T19:30:00-05:00")
        for url, code in [("matchup?day=2026-12-23&home=BOS&away=NYK", 404),
                          ("simulate/100/42?home=ABC&away=BOS", 422),
                          ("simulate/100/42?home=ATL&away=ATL", 422),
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
        self.assertEqual(len(result["teams"]), 2)
        self.assertEqual(len(result["ot"]), 10_000)
        self.assertEqual(len(result["possessions"]), 10_000)
        for team, roster in zip(result["teams"], matchup["teams"]):
            self.assertEqual(len(team["scores"]), 10_000)
            self.assertEqual(len(team["players"]), len(roster["players"]))
            for player in team["players"]:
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
                self.assertEqual(full["version"], "demo-4")
                parts = self.stream(path + "&stream=true", compressed=count != 100)
                self.assertEqual(len(parts), count // size)
                for j, part in enumerate(parts):
                    span = slice(j * size, (j + 1) * size)
                    self.assertEqual(part.keys(), full.keys())
                    self.assertEqual(part["count"], size)
                    for key in ("home", "away", "seed", "version"):
                        self.assertEqual(part[key], full[key])
                    for key in ("ot", "possessions"):
                        self.assertEqual(part[key], full[key][span])
                    self.assertEqual(len(part["teams"]), 2)
                    for a, b in zip(part["teams"], full["teams"]):
                        self.assertEqual(a["scores"], b["scores"][span])
                        self.assertEqual(len(a["players"]), len(b["players"]))
                        for small, large in zip(a["players"], b["players"]):
                            self.assertEqual(small, {k: v[span] for k, v in large.items()})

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

    def test_legacy_stream_is_one_batch(self):
        path = "simulate/100/42?legacy=true"
        full = self.get(path)
        self.assertEqual(full["version"], "demo-3")
        self.assertEqual(full["count"], 100)
        self.assertEqual(self.stream(path + "&stream=true"), [full])
        self.assertNotEqual(self.get("simulate/100/42")["teams"], full["teams"])

    def test_invalid_inputs(self):
        for path in ("1/0", "-100/3", "9999/42", "10001/0", "many/3",
                     "100/-1", "100/4294967296", "100/1.5", "100/abc",
                     "99/1?stream=true", "100/2?stream=true&home=XYZ", "100/4?legacy=unknown"):
            with self.subTest(path=path):
                with self.assertRaises(HTTPError) as caught:
                    self.client.open(self.url + "simulate/" + path, timeout=5)
                with caught.exception as error:
                    self.assertEqual(error.code, 422)
                    self.assertTrue(json.load(error)["detail"])


if __name__ == "__main__":
    unittest.main()
