"""Isolated tests: never contact TomTom or require the Pulse database."""
import os
import unittest
from unittest.mock import patch

from flask import Flask
from tomtom_places import _seen, tomtom_places_bp


class TomTomProxyTests(unittest.TestCase):
    def setUp(self):
        _seen.clear()
        self.app = Flask(__name__)
        self.app.register_blueprint(tomtom_places_bp, url_prefix="/api")
        self.client = self.app.test_client()

    def test_no_key_means_no_external_requests(self):
        with patch.dict(os.environ, {"TOMTOM_API_KEY": ""}), patch(
            "tomtom_places.requests.get"
        ) as upstream:
            response = self.client.post("/api/places/search", json={"q": "Sandton City"})
        self.assertEqual(response.status_code, 503)
        upstream.assert_not_called()

    def test_rejects_invalid_queries_without_calling_upstream(self):
        for q in ("", "a", ";", "x" * 121):
            with self.subTest(q=q), patch.dict(os.environ, {"TOMTOM_API_KEY": "TEST"}), patch(
                "tomtom_places.requests.get"
            ) as upstream:
                response = self.client.post("/api/places/search", json={"q": q})
                self.assertEqual(response.status_code, 400)
                upstream.assert_not_called()

    def test_proxies_search_without_exposing_key_to_client(self):
        class FakeResponse:
            status_code = 200

            def raise_for_status(self):
                pass

            def json(self):
                return {"results": [{
                    "id": "sample-feature",
                    "type": "POI",
                    "poi": {"name": "Sample shop"},
                    "position": {"lat": -25.65, "lon": 28.16},
                    "address": {
                        "countryCode": "ZA",
                        "freeformAddress": "Soshanguve, Gauteng",
                    },
                }]}

        with patch.dict(os.environ, {"TOMTOM_API_KEY": "PRIVATE_TEST_VALUE"}), patch(
            "tomtom_places.requests.get", return_value=FakeResponse()
        ) as upstream:
            result = self.client.post("/api/places/search", json={
                "q": "Sample shop Soshanguve",
                "lat": -25.649345, "lng": 28.156789,
            })

        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.get_json()["places"][0]["name"], "Sample shop")
        self.assertNotIn("PRIVATE_TEST_VALUE", result.get_data(as_text=True))
        self.assertNotIn("PRIVATE_TEST_VALUE", str(result.headers))
        self.assertEqual(result.headers["Cache-Control"], "private, no-store")
        _, keyword_args = upstream.call_args
        self.assertEqual(keyword_args["params"]["key"], "PRIVATE_TEST_VALUE")
        self.assertEqual(keyword_args["params"]["geobias"], "point:-25.65,28.16")
        self.assertEqual(keyword_args["params"]["countrySet"], "ZA")
        self.assertEqual(keyword_args["params"]["language"], "en-GB")
        self.assertNotEqual(keyword_args["params"]["language"], "en-ZA")

    def test_rejects_non_south_african_points(self):
        class FakeResponse:
            status_code = 200

            def raise_for_status(self):
                pass

            def json(self):
                return {"results": [{
                    "id": "not-in-SA",
                    "position": {"lat": 51.5, "lon": -0.1},
                    "poi": {"name": "Wrong country"},
                    "address": {"countryCode": "GB", "freeformAddress": "London"},
                }]}
        with patch.dict(os.environ, {"TOMTOM_API_KEY": "TEST"}), patch(
            "tomtom_places.requests.get", return_value=FakeResponse()
        ):
            response = self.client.post("/api/places/search", json={"q": "London wrong country"})
        self.assertEqual(response.get_json()["places"], [])

    def test_server_side_rate_limit_prevents_quota_abuse(self):
        class FakeResponse:
            status_code = 200

            def raise_for_status(self):
                pass

            def json(self):
                return {"results": []}
        with patch.dict(os.environ, {"TOMTOM_API_KEY": "TEST"}), patch(
            "tomtom_places.requests.get", return_value=FakeResponse()
        ) as upstream:
            for _ in range(20):
                self.assertEqual(
                    self.client.post("/api/places/search", json={"q": "Sandton"}).status_code, 200
                )
            final = self.client.post("/api/places/search", json={"q": "Sandton"})
        self.assertEqual(final.status_code, 429)
        self.assertEqual(final.headers["Retry-After"], "60")
        self.assertEqual(upstream.call_count, 20)

    def test_upstream_bad_request_logs_status_not_key(self):
        class BadRequestResponse:
            status_code = 400

        with patch.dict(os.environ, {"TOMTOM_API_KEY": "SECRET_TEST_VALUE"}), patch(
            "tomtom_places.requests.get", return_value=BadRequestResponse()
        ):
            with self.assertLogs(self.app.logger.name, level="WARNING") as logs:
                response = self.client.post("/api/places/search", json={"q": "Stefanos Amandasig"})
        self.assertEqual(response.status_code, 502)
        self.assertIn("HTTP 400", " ".join(logs.output))
        self.assertNotIn("SECRET_TEST_VALUE", " ".join(logs.output))
        self.assertNotIn("Stefanos Amandasig", " ".join(logs.output))
        self.assertNotIn("SECRET_TEST_VALUE", response.get_data(as_text=True))

    def test_upstream_secret_never_leaks_on_error(self):
        class BrokenResponse:
            status_code = 403
        with patch.dict(os.environ, {"TOMTOM_API_KEY": "SECRET_TEST_VALUE"}), patch(
            "tomtom_places.requests.get", return_value=BrokenResponse()
        ):
            result = self.client.post("/api/places/search", json={"q": "Stefanos"})
        self.assertEqual(result.status_code, 503)
        self.assertNotIn("SECRET_TEST_VALUE", result.get_data(as_text=True))


if __name__ == "__main__":
    unittest.main()
