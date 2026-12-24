"""End-to-end check of the alert flow using Flask's test client.
Run:  ACK_TIMEOUT_S=2 python test_flow.py
"""
import time
import app as m
from unittest.mock import patch

c = m.app.test_client()
ok = True

# Keep the persisted hospital readiness fields null/blank until the owner fills
# them as MOCK values. Set test-only values here to check trauma-first ordering.
for _hospital in m.HOSPITALS.values():
    _hospital["trauma_capable"] = False
_nearest_hospital = min(
    m.HOSPITALS.values(),
    key=lambda h: m.haversine_km(
        m.CAMERAS["CAMERA_01"]["lat"], m.CAMERAS["CAMERA_01"]["lon"], h["lat"], h["lon"]
    ),
)
_nearest_hospital["trauma_capable"] = True
_hospital_id_for_page = _nearest_hospital["id"]


def check(name, cond):
    global ok
    ok &= bool(cond)
    print(("PASS " if cond else "FAIL ") + name)


# 1. NORMAL is ignored
r = c.post("/events", json={"state": "NORMAL", "camera_id": "CAMERA_01"})
check("NORMAL ignored", r.json.get("ignored"))

# 2. Unknown camera + no location is rejected
r = c.post("/events", json={"state": "SUSPECTED_CRASH", "camera_id": "NOPE"})
check("no location -> 422", r.status_code == 422)

# 3. SUSPECTED is held, nobody alerted
r = c.post("/events", json={"state": "SUSPECTED_CRASH", "camera_id": "CAMERA_01", "vehicle_ids": [3, 4]})
sus = r.json
check("SUSPECTED held for review", sus["status"] == "PENDING_REVIEW" and not sus["alerts"])

# 4. Dismiss works
r = c.post(f"/incidents/{sus['id']}/review", json={"action": "dismiss"})
check("dismiss", r.json["status"] == "DISMISSED")

# 5. HIGH-CONFIDENCE dispatches immediately to <=2 hospitals in the first tier that has any
r = c.post("/events", json={"state": "HIGH_CONFIDENCE_CRASH_CANDIDATE", "camera_id": "CAMERA_01", "vehicle_ids": [12, 15]})
hi = r.json
check("HIGH dispatches", hi["status"] == "ALERTING" and 1 <= len(hi["alerts"]) <= 2)
check("trauma-capable ranked first", hi["alerts"][0]["trauma_capable"])
first = {a["hospital_id"] for a in hi["alerts"]}

# 6. Escalation: nobody replies -> next tier alerts new hospitals
time.sleep(m.ACK_TIMEOUT_S + 2.5)
inc = next(i for i in c.get("/incidents").json if i["id"] == hi["id"])
new = {a["hospital_id"] for a in inc["alerts"]} - first
check("escalated to new hospitals after timeout", len(new) > 0)
check("expired alerts recorded", any(a["state"] == "EXPIRED" for a in inc["alerts"]))

# 7. Accept assigns and stands down others
pending = [a for a in inc["alerts"] if a["state"] == "SENT"]
r = c.post(f"/incidents/{hi['id']}/ack", json={"hospital_id": pending[0]["hospital_id"], "response": "accept"})
check("accept -> ASSIGNED", r.json["status"] == "ASSIGNED")
check("others stood down", all(a["state"] != "SENT" for a in r.json["alerts"]))

# 8. Replying twice is rejected
r = c.post(f"/incidents/{hi['id']}/ack", json={"hospital_id": pending[0]["hospital_id"], "response": "accept"})
check("double reply rejected", r.status_code == 409)

# 9. Pages render
check("ops page", c.get("/").status_code == 200)
cc_page = c.get("/cc")
cc_html = cc_page.get_data(as_text=True)
check("3D command centre uses the current route endpoint", cc_page.status_code == 200
      and "j('/incidents/'+it.id+'/route')" in cc_html and "/api/route/" not in cc_html)
check("hospital page", c.get(f"/hospital/{_hospital_id_for_page}").status_code == 200)
check("camera data endpoint", c.get("/cameras").status_code == 200)
camera_payload = c.get("/cameras").json
check("camera API publishes all 13 corridor origins", len(camera_payload) == 13
      and camera_payload["CAMERA_04"]["name"] == "Guindy Junction"
      and camera_payload["CAMERA_13"]["name"] == "Chengalpattu approach")
check("ambulance data endpoint", c.get("/ambulances").status_code == 200)
far_demo = c.post("/events", json={"event_id": "TEST-FAR-DEMO", "state": "HIGH_CONFIDENCE_CRASH_CANDIDATE",
                                   "location": {"lat": 11.0982, "lon": 77.3483}, "source": "simulated"})
check("far-away simulated incident rejected with service-radius details",
      far_demo.status_code == 422 and far_demo.json.get("nearest_mock_ambulance_km", 0) > 50
      and far_demo.json.get("nearest_hospital_candidate_km", 0) > 50)
excluded_terms = ("eye", "eyes", "dental", "dentist", "dentistry", "clinic", "health centre", "health center",
                  "healthcare center", "healthcare centre", "health and maternity centre")
check("hospital API excludes eye, dental, clinic and health-centre candidates",
      all(not any(term in h["name"].lower() for term in excluded_terms) for h in c.get("/hospitals").json))
check("13 cameras keep the first two and use the supplied corridor points for CAMERA_03-13",
      len(m.CAMERAS) == 13
      and all(m.CAMERAS[f"CAMERA_{i:02d}"].get("osm_seed") for i in (1, 2))
      and all(m.CAMERAS[f"CAMERA_{i:02d}"].get("location_type") == "SIMULATED_ORIGIN"
              and m.CAMERAS[f"CAMERA_{i:02d}"].get("coordinates_approximate") is True
              for i in range(3, 14))
      and m.CAMERAS["CAMERA_04"]["name"] == "Guindy Junction"
      and m.CAMERAS["CAMERA_13"]["name"] == "Chengalpattu approach")
check("12 mock ambulance records with routing availability", len(m.AMBULANCES) == 12
      and all(x["name"].startswith("Mock") for x in m.AMBULANCES)
      and all(isinstance(x.get("available"), bool) for x in m.AMBULANCES))
check("hospital rows retain OSM source IDs", bool(m.HOSPITALS) and all(x.get("osm_type") and x.get("osm_id") and x.get("source_url") for x in m.HOSPITALS.values()))
dup_event = {"event_id": "TEST-IDEMPOTENT-CC", "state": "SUSPECTED_CRASH", "camera_id": "CAMERA_12", "source": "simulated"}
first = c.post("/events", json=dup_event)
second = c.post("/events", json=dup_event)
check("duplicate event_id returns the existing incident", first.status_code == 201 and second.status_code == 200
      and second.json.get("duplicate") is True and first.json["id"] == second.json["id"])
check("timestamps are emitted in India Standard Time", m.now().endswith("+05:30"))
fake_hospitals = [{"hospital": {"id": f"H{i}", "name": f"Test Hospital {i}", "contact": None,
                                 "trauma_capable": False}, "distance_m": 100, "duration_s": 30,
                   "engine": "straight-line estimate", "label": "STATIC_OSM_ESTIMATE"}
                  for i in range(7)]
cap_probe = {"id": "INC-CAP-PROBE", "lat": 12.9, "lon": 79.9, "tier_index": 0,
             "alerts": [{"hospital_id": f"H{i}"} for i in range(5)], "log": []}
with patch.object(m.routing, "rank_hospitals", return_value=fake_hospitals):
    m.dispatch_next_tier(cap_probe)
    m.dispatch_next_tier(cap_probe)
check("hospital alert cap is six per incident", len(cap_probe["alerts"]) == 6)

print("\nALL PASSED" if ok else "\nSOME FAILED")
raise SystemExit(0 if ok else 1)
