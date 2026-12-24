# RoadGuard Emergency — two-minute demo

This is a local simulation. It does not contact emergency services or hospitals. For a real emergency, call 112 / 108.

## Run

```powershell
Set-Location 'E:\roadguard_alerts\roadguard_alerts'
.\.venv\Scripts\python.exe app.py
```

Open `http://127.0.0.1:5000/`. Use a Sriperumbudur-area camera, then open the `Dashboard (3D)` top-bar link at `/cc` when you want to show the tilted map.

## Two-minute flow

1. **0:00–0:20 — Show the empty control room.** Point out that camera origins, fleet availability, hospital capacity and readiness are simulated. Explain that routes are static OSM estimates with no live traffic.
2. **0:20–0:45 — Create a citizen report.** In Command Map, submit a citizen report near the selected camera. Do not enter a name, phone number or vehicle plate.
3. **0:45–1:00 — Show correlation and review.** Create a simulated detector event at the same location. The React Command Map applies its 150 m Haversine correlation rule. Review the incident and confirm it. A match is demo correlation, not proof that a crash occurred.
4. **1:00–1:20 — Show Route A and pre-alert.** Explain that the selected mock ambulance is routed to the incident and nearby mock hospital candidates are pre-alerted. The 3D view can show Route A and hospital status when the backend supplies route geometry.
5. **1:20–1:40 — Accept a hospital.** In Hospital Inbox, choose Accept for one alerted hospital. This simulates a reply. Busy and timeout paths simulate escalation to the next candidate.
6. **1:40–2:00 — Show Route B and Audit.** Return to Command Map to show the accepted hospital route, then Audit & Logs to show the event timeline and route-selection information that the app actually records.

## Demo limits

- YOLOv8 detects six road-user object classes only; it is not a validated crash classifier.
- Crash highlighting is a heuristic requiring human review and must not be described as confirmed crash detection.
- The 3D page's dashed pre-accept Route B line is a straight-line indicator from the incident to an alerted hospital. The accepted Route B uses the backend route geometry when available.
- Ambulances 07–12 are generated mock positions near selected hospital candidates; they are not operating units and are not road-snapped.
- No accuracy, mAP, FPS, response-time benefit or lives-saved claim is made here.
