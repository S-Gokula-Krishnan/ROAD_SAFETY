"""Snap the two OSM camera seeds and six mock ambulances to drivable roads.

OSRM's public demo server is used without a key. The seeds are OSM place or
hospital points; OSRM's driving profile returns the nearest routable road point.
The script prints each resulting coordinate and an OpenStreetMap link to inspect.

Run from the project root: python scripts/prepare_stage1.py
"""
import json
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
CAMERAS_PATH = ROOT / "data" / "cameras.json"
AMBULANCES_PATH = ROOT / "data" / "ambulances.json"
OSRM = "https://router.project-osrm.org/nearest/v1/driving"
HEADERS = {"User-Agent": "RoadGuardEmergency/1.0 (OSM road snapping)"}
LAST_REQUEST = 0.0

AMBULANCE_SEEDS = [
    ("AMB_01", "OSM Sriperumbudur town node 243327628", "https://www.openstreetmap.org/node/243327628", 12.9666, 79.9458),
    ("AMB_02", "OSM Jaya Hospital node 6933514302", "https://www.openstreetmap.org/node/6933514302", 12.97018, 79.95207),
    ("AMB_03", "OSM Sri Sharada Hospital node 7820652174", "https://www.openstreetmap.org/node/7820652174", 12.96727, 79.9468),
    ("AMB_04", "OSM Pandiyan Hospital node 7820652136", "https://www.openstreetmap.org/node/7820652136", 12.92564, 79.88149),
    ("AMB_05", "OSM Oragadam town node 3884413987", "https://www.openstreetmap.org/node/3884413987", 12.83865, 79.94524),
    ("AMB_06", "OSM Oragadam Industrial Park way 202471880", "https://www.openstreetmap.org/way/202471880", 12.85559, 79.93218),
]


def nearest(lat, lon):
    global LAST_REQUEST
    wait = 1.0 - (time.monotonic() - LAST_REQUEST)
    if wait > 0:
        time.sleep(wait)
    url = f"{OSRM}/{lon:.7f},{lat:.7f}"
    response = requests.get(url, params={"number": 1, "radiuses": 500}, headers=HEADERS, timeout=20)
    LAST_REQUEST = time.monotonic()
    response.raise_for_status()
    body = response.json()
    points = body.get("waypoints") or []
    if body.get("code") != "Ok" or not points or not points[0].get("location"):
        raise RuntimeError(f"OSRM could not snap seed {lat},{lon}: {body.get('code', 'no waypoint')}")
    snapped_lon, snapped_lat = points[0]["location"]
    return float(snapped_lat), float(snapped_lon), round(float(points[0].get("distance", 0)), 1)


def osm_check_link(lat, lon):
    return f"https://www.openstreetmap.org/?mlat={lat:.6f}&mlon={lon:.6f}#map=17/{lat:.6f}/{lon:.6f}"


def main():
    cameras = json.loads(CAMERAS_PATH.read_text(encoding="utf-8"))
    ambulance_rows = []
    try:
        for cam in cameras.values():
            seed_lat = float(cam.get("seed_lat", cam["lat"]))
            seed_lon = float(cam.get("seed_lon", cam["lon"]))
            lat, lon, distance = nearest(seed_lat, seed_lon)
            cam.update({"lat": lat, "lon": lon, "snapped": True, "snap_distance_m": distance})
            cam["status"] = "Snapped by OSRM driving profile to the nearest drivable road"
        for ident, source, source_url, seed_lat, seed_lon in AMBULANCE_SEEDS:
            lat, lon, distance = nearest(seed_lat, seed_lon)
            ambulance_rows.append({
                "id": ident,
                "name": f"Mock ambulance {ident[-2:]}",
                "lat": lat,
                "lon": lon,
                "available": True,
                "snapped": True,
                "snap_distance_m": distance,
                "seed_source": source,
                "source_url": source_url,
            })
    except (requests.RequestException, ValueError, RuntimeError) as exc:
        print("Road snapping did not complete. No camera or ambulance file was changed.", file=sys.stderr)
        print(f"Reason: {exc}", file=sys.stderr)
        print("Retry when the public OSRM demo server is reachable. No API key is required.", file=sys.stderr)
        return 2

    CAMERAS_PATH.write_text(json.dumps(cameras, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    AMBULANCES_PATH.write_text(json.dumps(ambulance_rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print("CAMERA ROAD SNAP COORDINATES (check each OSM link):")
    for camera_id, cam in cameras.items():
        print(f"{camera_id} | {cam['name']} | {cam['lat']:.6f}, {cam['lon']:.6f} | "
              f"snap distance {cam['snap_distance_m']} m | {osm_check_link(cam['lat'], cam['lon'])}")
    print("\nMOCK AMBULANCES (coordinates are snapped road positions):")
    for ambulance in ambulance_rows:
        print(f"{ambulance['id']} | {ambulance['lat']:.6f}, {ambulance['lon']:.6f} | "
              f"snap distance {ambulance['snap_distance_m']} m | {osm_check_link(ambulance['lat'], ambulance['lon'])}")
    print("\nSaved data/cameras.json and data/ambulances.json. Ambulance availability is mock.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
