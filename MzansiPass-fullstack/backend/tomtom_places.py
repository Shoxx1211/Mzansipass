"""Cookie-free, quota-aware TomTom Search proxy for the Pulse Gauteng pilot.

The TomTom credential lives in Render's TOMTOM_API_KEY and is never compiled
into frontend assets or returned to the commuter.
"""
from collections import defaultdict, deque
import math
import os
import re
import threading
import time
from urllib.parse import quote

import requests
from flask import Blueprint, current_app, jsonify, request

tomtom_places_bp = Blueprint("tomtom_places", __name__)
_WINDOW_SECONDS = 60
_MAX_REQUESTS = 20  # Per process/IP pilot backstop; add shared gateway quotas for public scale.
_lock = threading.Lock()
_seen = defaultdict(deque)


def _limited(ip, timestamp):
    with _lock:
        bucket = _seen[ip]
        while bucket and bucket[0] <= timestamp - _WINDOW_SECONDS:
            bucket.popleft()
        if len(bucket) >= _MAX_REQUESTS:
            return True
        bucket.append(timestamp)
        if len(_seen) > 2000:
            for key in list(_seen):
                if not _seen[key] or _seen[key][-1] <= timestamp - _WINDOW_SECONDS:
                    _seen.pop(key, None)
        return False


def _optional_number(value, lower, upper):
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return None
    if not math.isfinite(value) or not lower <= value <= upper:
        return None
    return value


def _decode_place(item):
    if not isinstance(item, dict):
        return None
    pos = item.get("position") or {}
    address = item.get("address") or {}
    poi = item.get("poi") or {}
    if not isinstance(pos, dict) or not isinstance(address, dict) or not isinstance(poi, dict):
        return None
    lat = _optional_number(pos.get("lat"), -35, -22)
    lng = _optional_number(pos.get("lon"), 16, 33)
    if lat is None or lng is None:
        return None
    country = str(address.get("countryCode") or "").upper()
    if country and country not in ("ZA", "ZAF"):
        return None
    name = poi.get("name") or address.get("freeformAddress") or address.get("municipalitySubdivision")
    if not isinstance(name, str) or not name.strip():
        return None
    label = ", ".join(filter(None, [poi.get("name"), address.get("freeformAddress")])) or name
    if not isinstance(label, str):
        return None
    return {
        "id": "tomtom:" + str(item.get("id") or f"{lat:.6f},{lng:.6f}"),
        "name": name[:200],
        "label": label[:300],
        "lat": lat,
        "lng": lng,
        "category": "poi" if str(item.get("type") or "").lower() == "poi"
        else str(item.get("type") or "place").lower(),
        "source": "tomtom",
    }


@tomtom_places_bp.post("/places/search")
def tomtom_places():
    # Do not burn provider quota on public paths unless the environment key exists.
    key = os.environ.get("TOMTOM_API_KEY", "").strip()
    if not key:
        return jsonify(message="Additional place search is not configured."), 503

    # This proxy supports guests, so we intentionally do not require login.
    # A fixed URL, short query, low result cap and per-IP throttling reduce abuse.
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(message="Expected a JSON search request."), 400
    query = body.get("q")
    if not isinstance(query, str):
        return jsonify(message="Enter a place name or street address."), 400
    query = " ".join(query.split())
    if not 3 <= len(query) <= 120 or len(query.split()) > 12 or re.search(r"[;\x00-\x1f]", query):
        return jsonify(message="Use a shorter, specific place name or address."), 400

    if _limited(request.remote_addr or "unknown", time.monotonic()):
        response = jsonify(message="Too many place searches. Please retry shortly.")
        response.headers["Retry-After"] = "60"
        return response, 429

    params = {
        "key": key, "countrySet": "ZA", "limit": "10",
        # TomTom Search API supports en-GB but NOT en-ZA; an unsupported
        # language makes the upstream return HTTP 400 (surfaced as 502).
        "language": "en-GB", "typeahead": "true",
    }
    lat = _optional_number(body.get("lat"), -35, -22)
    lng = _optional_number(body.get("lng"), 16, 33)
    if lat is not None and lng is not None:
        # A kilometre-scale bias, not a precise commuter location.
        params["geobias"] = f"point:{lat:.2f},{lng:.2f}"

    try:
        upstream = requests.get(
            "https://api.tomtom.com/search/2/search/" + quote(query, safe="") + ".json",
            params=params,
            timeout=(3, 5),
        )
        if upstream.status_code in (401, 403):
            return jsonify(message="Place-search provider authentication failed."), 503
        if upstream.status_code == 429:
            return jsonify(message="Place-search provider rate limit reached."), 503
        if upstream.status_code >= 400:
            # The upstream URL contains our key. Log *only* the HTTP status,
            # never the exception or response body, so secrets stay private.
            current_app.logger.warning(
                "TomTom Search request rejected: upstream HTTP %d",
                upstream.status_code,
            )
            return jsonify(message="Additional place search is temporarily unavailable."), 502
        data = upstream.json()
    except (requests.RequestException, ValueError) as error:
        # Never log an exception URL: it may include the TomTom API key.
        current_app.logger.warning(
            "TomTom Search transport/response error: %s",
            type(error).__name__,
        )
        return jsonify(message="Additional place search is temporarily unavailable."), 502

    raw_results = data.get("results") if isinstance(data, dict) else None
    decoded = [_decode_place(item) for item in raw_results] if isinstance(raw_results, list) else []
    response = jsonify(places=[item for item in decoded if item is not None][:10])
    response.headers["Cache-Control"] = "private, no-store"
    return response
