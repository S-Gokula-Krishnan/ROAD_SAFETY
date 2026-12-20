"""Pre-warm Route A/Route B caches for both cameras using public OSRM."""
from __future__ import annotations

import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import routing


def main():
    cameras = json.loads((ROOT / "data" / "cameras.json").read_text(encoding="utf-8"))
    ambulances = json.loads((ROOT / "data" / "ambulances.json").read_text(encoding="utf-8"))
    hospitals = json.loads((ROOT / "data" / "hospitals.json").read_text(encoding="utf-8"))
    total = live = cached = fallback = 0
    for camera_id, camera in cameras.items():
        crash = (camera["lat"], camera["lon"])
        for ambulance in ambulances:
            if not ambulance.get("available"):
                continue
            result = routing.route((ambulance["lat"], ambulance["lon"]), crash)
            total += 1
            live += result["engine"] == "OSRM live"
            cached += result["engine"] == "OSRM cached"
            fallback += result["engine"] == "straight-line estimate"
        for hospital in hospitals:
            result = routing.route(crash, (hospital["lat"], hospital["lon"]))
            total += 1
            live += result["engine"] == "OSRM live"
            cached += result["engine"] == "OSRM cached"
            fallback += result["engine"] == "straight-line estimate"
        print(f"{camera_id}: pre-warmed ambulance -> camera and camera -> hospital routes")
    print(f"Routes={total}; OSRM live={live}; OSRM cached={cached}; straight-line estimate={fallback}")
    print(f"Cache directory: {routing.CACHE_DIR}")


if __name__ == "__main__":
    main()
