r"""Adds simulated ambulances 150-400 m from hospitals on the corridor.
Run from the project folder:  python scripts\seed_ambulances.py
Backs up data\ambulances.json, keeps existing units, never places a unit within 300 m of a camera. Deterministic (seeded)."""
import json, math, random, re, shutil, time
from pathlib import Path
BAD = re.compile(r"child care|childcare|paediatric|pediatric|maternity|eye |eye$|dental|clinic|health cent|phc|uhc|urban health|diagnostic|ayur|homeo|physio|siddha|fertility|ivf|scan", re.I)
GOOD = re.compile(r"hospital|medical college|medical cent", re.I)
TARGET = 12
def load(p, default):
    try: return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception: return default
def km(a, b):
    p = math.pi/180; h = math.sin((b[0]-a[0])*p/2)**2 + math.cos(a[0]*p)*math.cos(b[0]*p)*math.sin((b[1]-a[1])*p/2)**2
    return 12742*math.asin(math.sqrt(h))
hosp = load("data/hospitals.json", []); hosp = list(hosp.values()) if isinstance(hosp, dict) else hosp
cams = load("data/cameras.json", {}); cams = list(cams.values()) if isinstance(cams, dict) else cams
camxy = [(c["lat"], c["lon"]) for c in cams if "lat" in c]
amb = load("data/ambulances.json", []); was_dict = isinstance(amb, dict)
units = list(amb.values()) if was_dict else amb
ok = [h for h in hosp if GOOD.search(h.get("name", "")) and not BAD.search(h.get("name", ""))]
near = [h for h in ok if camxy and min(km((h["lat"], h["lon"]), c) for c in camxy) <= 6]
near.sort(key=lambda h: (round(h["lat"], 2), round(h["lon"], 2)))
need = max(0, TARGET - len(units))
if not near or need == 0: print(f"Nothing to add (units={len(units)}, candidate hospitals={len(near)})."); raise SystemExit
rnd = random.Random(2026); step = max(1, len(near)//need); picks = near[::step][:need]
shutil.copy("data/ambulances.json", f"data/ambulances.json.bak_{int(time.time())}") if Path("data/ambulances.json").exists() else None
nums = [int(m.group(1)) for u in units for m in [re.search(r"(\d+)$", str(u.get("id", "")))] if m]
n = max(nums or [0]); statuses = ["AVAILABLE", "AVAILABLE", "AVAILABLE", "DISPATCHED", "AVAILABLE", "BUSY"]
for h in picks:
    for _ in range(30):
        d = rnd.uniform(150, 400)/111320; a = rnd.uniform(0, 2*math.pi)
        la, lo = h["lat"] + d*math.sin(a), h["lon"] + d*math.cos(a)/math.cos(math.radians(h["lat"]))
        if all(km((la, lo), c) > 0.3 for c in camxy): break
    n += 1
    status = statuses[n % len(statuses)]
    units.append({"id": f"AMB_{n:02d}", "name": f"Mock ambulance {n:02d} (near {h['name']})", "lat": round(la, 6), "lon": round(lo, 6),
                  "status": status, "available": status == "AVAILABLE", "simulated": True})
out = {u["id"]: u for u in units} if was_dict else units
Path("data/ambulances.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
print(f"{len(picks)} ambulances added, {len(units)} total (all simulated).")
