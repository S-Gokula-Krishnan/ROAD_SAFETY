"""Cached OSRM routing helpers for the offline-first RoadGuard demo."""
from __future__ import annotations

import hashlib
import json
import math
import threading
import time
from pathlib import Path

import requests

BASE = Path(__file__).resolve().parent
CACHE_DIR = BASE / "data" / "cache"
OSRM_ROOT = "https://router.project-osrm.org"
USER_AGENT = "RoadGuardEmergency/1.0 (local demo; routing requests)"
TIMEOUT_S = (5, 20)
MIN_REQUEST_INTERVAL = 1.0
NETWORK_BACKOFF_SECONDS = 60.0
_RATE_LOCK = threading.Lock()
_LAST_REQUEST = 0.0
_OFFLINE_UNTIL = 0.0


def _rounded_point(point):
    lat, lon = map(float, point)
    return [round(lat, 5), round(lon, 5)]


def _cache_key(kind, payload):
    packed = json.dumps([kind, payload], sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(packed.encode()).hexdigest()


def _cache_read(key):
    path = CACHE_DIR / f"{key}.json"
    try:
        return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None
    except (OSError, json.JSONDecodeError):
        return None


def _cache_write(key, value):
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{key}.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def _request(url, params=None):
    global _LAST_REQUEST, _OFFLINE_UNTIL
    with _RATE_LOCK:
        if time.monotonic() < _OFFLINE_UNTIL:
            raise requests.ConnectionError("OSRM offline backoff is active")
        wait = MIN_REQUEST_INTERVAL - (time.monotonic() - _LAST_REQUEST)
        if wait > 0:
            time.sleep(wait)
        try:
            response = requests.get(url, params=params, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT_S)
            _LAST_REQUEST = time.monotonic()
            response.raise_for_status()
            value = response.json()
            _OFFLINE_UNTIL = 0.0
            return value
        except requests.RequestException:
            _OFFLINE_UNTIL = time.monotonic() + NETWORK_BACKOFF_SECONDS
            raise


def _haversine_m(a, b):
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))


def geojson_to_leaflet(geometry):
    """Convert GeoJSON [longitude, latitude] positions to Leaflet [latitude, longitude]."""
    coords = geometry.get("coordinates", []) if isinstance(geometry, dict) else geometry
    return [[float(lat), float(lon)] for lon, lat, *_ in coords]


def snap(lat, lon, max_snap_m=500):
    point = (float(lat), float(lon))
    payload = {"point": _rounded_point(point), "max_snap_m": int(max_snap_m)}
    key = _cache_key("nearest", payload)
    cached = _cache_read(key)
    if cached is not None:
        cached["engine"] = "OSRM cached"
        return cached
    try:
        body = _request(f"{OSRM_ROOT}/nearest/v1/driving/{point[1]},{point[0]}", {"number": 1, "radiuses": max_snap_m})
        waypoints = body.get("waypoints") or []
        if body.get("code") != "Ok" or not waypoints or not waypoints[0].get("location"):
            raise ValueError("OSRM nearest returned no waypoint")
        snapped_lon, snapped_lat = waypoints[0]["location"]
        distance = float(waypoints[0].get("distance", _haversine_m(point, (snapped_lat, snapped_lon))))
        if distance > max_snap_m:
            raise ValueError(f"snap too far: {distance:.1f}m")
        result = {"lat": float(snapped_lat), "lon": float(snapped_lon), "snap_distance_m": distance,
                  "snapped": True, "engine": "OSRM live", "label": "STATIC_OSM_ESTIMATE"}
        _cache_write(key, result)
        return result
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        return {"lat": point[0], "lon": point[1], "snap_distance_m": None, "snapped": False,
                "engine": "straight-line estimate", "label": "STATIC_OSM_ESTIMATE", "error": str(exc)}


def _fallback_distance(a, b):
    return _haversine_m(a, b) * 1.4


def table(sources, destinations):
    sources = [tuple(map(float, p)) for p in sources]
    destinations = [tuple(map(float, p)) for p in destinations]
    points = sources + destinations
    payload = {"sources": [_rounded_point(p) for p in sources], "destinations": [_rounded_point(p) for p in destinations]}
    key = _cache_key("table", payload)
    cached = _cache_read(key)
    if cached is not None:
        cached["engine"] = "OSRM cached"
        return cached
    try:
        coordstr = ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in points)
        source_ix = ";".join(map(str, range(len(sources))))
        dest_ix = ";".join(map(str, range(len(sources), len(points))))
        body = _request(f"{OSRM_ROOT}/table/v1/driving/{coordstr}",
                        {"sources": source_ix, "destinations": dest_ix, "annotations": "duration,distance"})
        if body.get("code") != "Ok":
            raise ValueError(f"OSRM table code={body.get('code')}")
        result = {"durations_s": body.get("durations"), "distances_m": body.get("distances"),
                  "engine": "OSRM live", "label": "STATIC_OSM_ESTIMATE"}
        if result["durations_s"] is None or result["distances_m"] is None:
            raise ValueError("OSRM table omitted duration/distance matrix")
        _cache_write(key, result)
        return result
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        distances = [[_fallback_distance(a, b) for b in destinations] for a in sources]
        return {"durations_s": [[d / 1000 / 30 * 3600 for d in row] for row in distances],
                "distances_m": distances, "engine": "straight-line estimate",
                "label": "STATIC_OSM_ESTIMATE", "error": str(exc)}


def route(a, b):
    a, b = tuple(map(float, a)), tuple(map(float, b))
    payload = {"a": _rounded_point(a), "b": _rounded_point(b), "alternatives": 3}
    key = _cache_key("route", payload)
    cached = _cache_read(key)
    if cached is not None:
        cached["engine"] = "OSRM cached"
        return cached
    try:
        coordstr = f"{a[1]:.5f},{a[0]:.5f};{b[1]:.5f},{b[0]:.5f}"
        body = _request(f"{OSRM_ROOT}/route/v1/driving/{coordstr}",
                        {"overview": "full", "geometries": "geojson", "alternatives": 3, "steps": "false"})
        routes = body.get("routes") or []
        if body.get("code") != "Ok" or not routes:
            raise ValueError("OSRM route returned no route")
        fastest = min(routes, key=lambda item: float(item["duration"]))
        shortest = min(routes, key=lambda item: float(item["distance"]))
        result = {"distance_m": float(fastest["distance"]), "duration_s": float(fastest["duration"]),
                  "coordinates": geojson_to_leaflet(fastest["geometry"]),
                  "shortest_distance_m": float(shortest["distance"]),
                  "shortest_coordinates": geojson_to_leaflet(shortest["geometry"]),
                  "engine": "OSRM live", "label": "STATIC_OSM_ESTIMATE", "timestamp": time.time()}
        _cache_write(key, result)
        return result
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        distance = _fallback_distance(a, b)
        return {"distance_m": distance, "duration_s": distance / 1000 / 30 * 3600,
                "coordinates": [[a[0], a[1]], [b[0], b[1]]], "shortest_distance_m": distance,
                "shortest_coordinates": [[a[0], a[1]], [b[0], b[1]]],
                "engine": "straight-line estimate", "label": "STATIC_OSM_ESTIMATE",
                "timestamp": time.time(), "error": str(exc)}


def choose_ambulance(ambulances, crash):
    """Choose the available ambulance with the shortest reachable road duration."""
    available = [a for a in ambulances if a.get("available") and _valid_point(a.get("lat"), a.get("lon"))]
    if not available:
        return None
    matrix = table([(a["lat"], a["lon"]) for a in available], [crash])
    choices = []
    for index, ambulance in enumerate(available):
        duration = matrix["durations_s"][index][0]
        distance = matrix["distances_m"][index][0]
        if duration is None or distance is None:
            continue
        choices.append((float(duration), float(distance), ambulance))
    if not choices:
        return None
    duration, distance, ambulance = min(choices, key=lambda item: item[0])
    return {"ambulance": ambulance, "duration_s": duration, "distance_m": distance,
            "engine": matrix["engine"], "label": "STATIC_OSM_ESTIMATE"}


def rank_hospitals(crash, hospitals):
    """Rank hospitals trauma-capable first, then by reachable road duration."""
    eligible = [h for h in hospitals if _valid_point(h.get("lat"), h.get("lon")) and not h.get("busy", False)]
    if not eligible:
        return []
    matrix = table([crash], [(h["lat"], h["lon"]) for h in eligible])
    ranked = []
    for index, hospital in enumerate(eligible):
        duration = matrix["durations_s"][0][index]
        distance = matrix["distances_m"][0][index]
        if duration is None or distance is None:
            continue
        ranked.append({"hospital": hospital, "duration_s": float(duration), "distance_m": float(distance),
                       "engine": matrix["engine"], "label": "STATIC_OSM_ESTIMATE"})
    return sorted(ranked, key=lambda item: (not bool(item["hospital"].get("trauma_capable")), item["duration_s"]))


def _valid_point(lat, lon):
    try:
        lat, lon = float(lat), float(lon)
        return math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180
    except (TypeError, ValueError):
        return False
