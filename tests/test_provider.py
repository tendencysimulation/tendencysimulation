"""Provider contracts using offline, synthetic response bodies only."""
from datetime import date
from io import BytesIO
import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from balldontlie import fetch_schedule


DAY = date(2026, 2, 28)
KEY = "example-private-key"


def game(home="LAL", away="DEN", **changes):
    return {
        "date": DAY.isoformat(), "datetime": "2026-02-28T17:30:00-08:00",
        "home_team": {"abbreviation": home}, "visitor_team": {"abbreviation": away},
        "status_state": "scheduled", "postponed": False, **changes,
    }


def response(**payload):
    return BytesIO(json.dumps(payload).encode())


@patch("balldontlie.urlopen")
class ProviderTests(unittest.TestCase):
    def test_date_header_and_timezone(self, http):
        http.return_value = response(data=[
            game("BOS", "NYK", datetime=None),
            game(),
            game("UTA", "GSW", datetime="2026-02-28T22:00:00.000Z"),
        ], meta={"next_cursor": None})
        self.assertEqual(fetch_schedule(DAY, KEY), [
            dict(home="UTA", away="GSW", tipoff="2026-02-28T22:00:00Z", venue=""),
            dict(home="LAL", away="DEN", tipoff="2026-03-01T01:30:00Z", venue=""),
            dict(home="BOS", away="NYK", tipoff="", venue=""),
        ])
        request = http.call_args.args[0]
        url = urlsplit(request.full_url)
        self.assertEqual((url.scheme, url.netloc, url.path), ("https", "api.balldontlie.io", "/v1/games"))
        self.assertEqual(parse_qs(url.query), {"dates[]": [DAY.isoformat()], "per_page": ["100"]})
        self.assertNotIn(KEY, request.full_url)
        self.assertEqual(request.unredirected_hdrs["Authorization"], KEY)
        self.assertGreater(http.call_args.kwargs["timeout"], 0)

    def test_no_fixture_is_not_an_error(self, http):
        for rows in ([], [game(postponed=True), game(status_state="canceled")]):
            http.return_value = response(data=rows)
            self.assertEqual(fetch_schedule(DAY, KEY), [])

    def test_faults_never_appear_as_partial_results(self, http):
        for body in (
            BytesIO(b"invalid"), response(error="bad request"), response(data=None),
            response(data=[game()], meta={"next_cursor": 1234}),
            response(data=[game(), game()]), response(data=[game(), game("XXX", "UTA")]),
            response(data=[game(), game("NYK", "LAL")]), response(data=[game(postponed="false")]),
            response(data=[game("DEN")]), response(data=[game(date="2026-02-27")]),
            response(data=[game(datetime="2026-02-28T15:30:00")]),
            response(data=[game(datetime="2025-02-28T15:30:00Z")]),
            response(data=[game(visitor_team=None)]),
        ):
            http.return_value = body
            with self.assertRaises(ValueError):
                fetch_schedule(DAY, KEY)

    def test_provider_errors_are_redacted(self, http):
        for failure in (TimeoutError(KEY), HTTPError("https://example.invalid/", 429, KEY, {}, None)):
            http.side_effect = failure
            with self.assertRaises(ValueError) as caught:
                fetch_schedule(DAY, KEY)
            self.assertNotIn(KEY, str(caught.exception))
            self.assertTrue(caught.exception.__suppress_context__)

    def test_missing_key_prevents_request(self, http):
        with self.assertRaises(ValueError):
            fetch_schedule(DAY, " ")
        http.assert_not_called()
