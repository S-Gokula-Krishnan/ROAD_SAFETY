"""Fetch named OSM hospitals within 30 km of Sriperumbudur.

Operational fields are intentionally left blank and are for the project owner
to fill as MOCK values. The script merges those manually entered values if it
is run again.

Run from the project root: python scripts/fetch_hospitals.py
"""
import json
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "hospitals.json"
CENTER_LAT = 12.9666
CENTER_LON = 79.9458
RADIUS_M = 30_000
OVERPASS_URLS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
)


def query_text():
    clauses = []
    for osm_type in ("node", "way", "relation"):
        for key, value in (("amenity", "hospital"), ("healthcare", "hospital")):
            clauses.append(
                f'{osm_type}["{key}"="{value}"]'
                f"(around:{RADIUS_M},{CENTER_LAT},{CENTER_LON});"
            )
    return "[out:json][timeout:60];(\n" + "\n".join(clauses) + "\n);out center tags;"


def hospital_name(tags):
    return tags.get("name") or tags.get("name:en")


def element_point(element):
    if element.get("type") == "node":
        return element.get("lat"), element.get("lon")
    center = element.get("center") or {}
    return center.get("lat"), center.get("lon")


def existing_manual_fields():
    if not OUT.exists():
        return {}
    try:
        previous = json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return {
        (h.get("osm_type"), h.get("osm_id")): {
            key: h.get(key) for key in ("trauma_capable", "beds_available", "contact")
        }
        for h in previous
        if h.get("osm_type") and h.get("osm_id")
    }


def fetch_elements():
    body = {"data": query_text()}
    headers = {"User-Agent": "RoadGuardEmergency/1.0 (OSM hospital bootstrap)"}
    failures = []
    for url in OVERPASS_URLS:
        try:
            response = requests.post(url, data=body, headers=headers, timeout=(10, 75))
            response.raise_for_status()
            payload = response.json()
            if not isinstance(payload.get("elements"), list):
                raise ValueError("Overpass returned no elements array")
            return payload["elements"], url
        except (requests.RequestException, ValueError) as exc:
            failures.append(f"{url}: {exc}")
    raise RuntimeError("All Overpass servers failed:\n  " + "\n  ".join(failures))


def main():
    try:
        elements, endpoint = fetch_elements()
    except RuntimeError as exc:
        print("OSM hospital fetch did not complete; the existing file was not changed.", file=sys.stderr)
        print(str(exc), file=sys.stderr)
        print("Retry when internet access is available. No API key is required.", file=sys.stderr)
        return 2

    previous = existing_manual_fields()
    seen = set()
    hospitals = []
    for element in elements:
        tags = element.get("tags") or {}
        name = hospital_name(tags)
        lat, lon = element_point(element)
        osm_type, osm_id = element.get("type"), element.get("id")
        key = (osm_type, osm_id)
        if not name or lat is None or lon is None or key in seen:
            continue
        seen.add(key)
        manual = previous.get(key, {})
        hospitals.append({
            "id": f"OSM-{osm_type}-{osm_id}",
            "name": name,
            "lat": float(lat),
            "lon": float(lon),
            "osm_type": osm_type,
            "osm_id": osm_id,
            "source_url": f"https://www.openstreetmap.org/{osm_type}/{osm_id}",
            "data_source": "OpenStreetMap Overpass API; named hospital only",
            "trauma_capable": manual.get("trauma_capable"),
            "beds_available": manual.get("beds_available"),
            "contact": manual.get("contact"),
        })

    hospitals.sort(key=lambda h: (h["name"].casefold(), h["osm_type"], h["osm_id"]))
    if not hospitals:
        print("Overpass responded, but no named hospital elements were returned; existing file was not changed.", file=sys.stderr)
        return 3

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(hospitals, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {len(hospitals)} named OSM hospitals to {OUT.relative_to(ROOT)}")
    print(f"Query endpoint: {endpoint}; center {CENTER_LAT},{CENTER_LON}; radius {RADIUS_M // 1000} km")
    print("\nReview this list, then fill trauma_capable, beds_available and contact yourself.")
    print("Those three values are mock data; leave them null until you have chosen values.\n")
    print(f"{'ID':<25} {'Hospital':<42} {'Latitude':>10} {'Longitude':>11}  trauma/beds/contact")
    print("-" * 110)
    for h in hospitals:
        print(f"{h['id']:<25} {h['name'][:40]:<42} {h['lat']:>10.6f} {h['lon']:>11.6f}  MOCK: null / null / null")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
