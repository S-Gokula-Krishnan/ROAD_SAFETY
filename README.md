# RoadGuard Emergency

RoadGuard Emergency is a **simulated proof of concept** for crash review and hospital pre-alerts. It is not connected to 112/108, a traffic control room, real hospitals or a real ambulance fleet. Alerts are simulated in the app/console. Hospital trauma capability, beds and contact details are MOCK values and must be supplied by the project owner.

## Current M1 data status

- `data/hospitals.json` contains four named Sriperumbudur-area OSM candidates with OSM coordinates. It is a starter subset, not the full 30 km Overpass result. Run `scripts/fetch_hospitals.py` to replace it with the named OSM hospital features found by the 30 km query.
- `trauma_capable`, `beds_available` and `contact` are deliberately `null`. Review the fetched names, then fill those fields yourself as mock demo data. The UI labels them MOCK.
- `data/cameras.json` has the two selected OSM locality seed points. Run `scripts/prepare_stage1.py` to ask the OSRM driving profile for each nearest routable road point. The script prints each returned point and an OpenStreetMap link for you to inspect.
- `data/ambulances.json` has six mock ambulance seeds. The same preparation script snaps their positions to driving roads and records `snapped: true`. Vehicle locations and availability are mock.
- The OSM and public OSRM calls need an internet connection and no API key. The dashboard itself uses local Flask, Leaflet files and JSON. OSM background tiles need a connection; markers and demo data still load without tiles.

The scripts are safe to rerun: the hospital fetcher preserves the three manual fields for matching OSM IDs, and the road preparation script only replaces its camera and ambulance files after every snap succeeds.

## Run locally (Windows PowerShell)

From the project folder:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install flask requests python-dotenv
python app.py
```

Open `http://localhost:5000/` for the control room or `http://localhost:5000/maptest` for the small Leaflet check. The map is centered on the Sriperumbudur area and uses the standard OpenStreetMap tile service with attribution.

In a second PowerShell terminal, prepare the live OSM data and review the output:

```powershell
.\.venv\Scripts\Activate.ps1
python scripts/fetch_hospitals.py
python scripts/prepare_stage1.py
```

After those scripts complete, refresh the dashboard. To simulate this project's test flow with a short timeout:

```powershell
$env:ACK_TIMEOUT_S = "2"
python test_flow.py
Remove-Item Env:ACK_TIMEOUT_S
```

The success marker is `ALL PASSED`.

## OSM hospital data

The fetch script queries named elements with `amenity=hospital` or `healthcare=hospital` within 30 km of the OSM Sriperumbudur town point (12.9666, 79.9458). It writes element type, OSM ID, name and node/center coordinates to `data/hospitals.json`; it does not infer clinical capacity. Each row links to its OpenStreetMap object.

OpenStreetMap data is available under the [Open Database License (ODbL)](https://www.openstreetmap.org/copyright). Map attribution on the page reads “© OpenStreetMap contributors.” The project should retain that attribution and include the ODbL notice when redistributing OSM extracts.

## Camera and ambulance seed sources

The selected camera areas are Sriperumbudur Junction on NH 48 and Oragadam Junction on SH 48/57. Their OSM locality seed points are:

| Camera | OSM seed | Seed coordinate | Meaning |
|---|---|---:|---|
| `CAMERA_01` | [node 243327628](https://www.openstreetmap.org/node/243327628) | 12.966600, 79.945800 | Sriperumbudur town point; not a road coordinate until snapped |
| `CAMERA_02` | [node 3884413987](https://www.openstreetmap.org/node/3884413987) | 12.838650, 79.945240 | Oragadam town point; not a road coordinate until snapped |

`scripts/prepare_stage1.py` sends these seed points to OSRM's public demo `nearest` service with the `driving` profile. The output is the nearest routable road point, not a surveyed CCTV installation coordinate. Check its printed OSM link before describing a camera as installed there. OSRM's public demo routing is an estimate and has no live traffic.

## Detector event format

`POST /events` accepts the event from Venkat's detector. The alert service needs the event metadata and camera/location; it does not need to run YOLO itself.

```json
{
  "event_id": "RG-001",
  "event_type": "POTENTIAL_CRASH",
  "state": "SUSPECTED_CRASH",
  "timestamp": "2026-12-18T10:15:00+05:30",
  "camera_id": "CAMERA_01",
  "location": null,
  "vehicle_ids": [12, 15],
  "source": "detector"
}
```

`state` is `NORMAL`, `SUSPECTED_CRASH` or `HIGH_CONFIDENCE_CRASH_CANDIDATE`. A suspected crash waits for a human review; a high-confidence event dispatches immediately. A demo button's event must use `source: "simulated"`; detector events use `source: "detector"`.

## Road routing (static estimate)

`routing.py` uses the public OSRM driving service with a one-request-per-second limiter, a User-Agent, request timeouts, and a JSON disk cache under `data/cache/`. Routes are labelled `STATIC_OSM_ESTIMATE`; OSRM does not provide live traffic. When a request fails, network calls pause for 60 seconds and the app uses a cached route or a clearly labelled straight-line estimate.

The control room's **Simulate crash** button posts a `source: simulated` event. Venkat's detector should post `source: detector` and a stable `event_id`; repeating an event ID returns the existing incident instead of creating another. The incident route endpoint is `GET /incidents/<id>/route`: Route A is the fastest available ambulance to crash road route; Route B appears after hospital acceptance. Route A is blue and Route B purple. Each popup shows distance, duration, engine and `STATIC_OSM_ESTIMATE`.

On a connected machine, refresh OSM hospital candidates and snap the demo seeds, then pre-warm routes:

```powershell
.\.venv\Scripts\python.exe scripts\fetch_hospitals.py
.\.venv\Scripts\python.exe scripts\prepare_stage1.py
.\.venv\Scripts\python.exe scripts\prewarm_routes.py
```

If any snapped point is more than 50 m from its seed or lands on the wrong road, inspect it before presenting it as a camera or ambulance road location. Hospital trauma, beds, contacts, ambulance fleet and availability remain MOCK values. The cache helps the demo work offline only for routes successfully pre-warmed while online.

Routing checks:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_*.py"
$env:ACK_TIMEOUT_S = "2"
.\.venv\Scripts\python.exe test_flow.py
Remove-Item Env:ACK_TIMEOUT_S
```

The Flask server binds to `127.0.0.1`.

## Current API

- `POST /events` - receive an event
- `GET /incidents` - inspect incidents and alert states
- `POST /incidents/<id>/review` with `{"action":"confirm"}` or `{"action":"dismiss"}`
- `POST /incidents/<id>/ack` with `{"hospital_id":"H02","response":"accept"}` or `busy`
- `GET /hospitals`, `/cameras`, `/ambulances` - current demo data
- `GET /hospital/<id>` - simulated hospital inbox
- `POST /model/roboflow-predict` - run one uploaded image through the published Roboflow Workflow; accepts multipart field `image`
- `POST /model/roboflow-predict-video` - run an uploaded video through the optional Roboflow WebRTC Workflow and return an annotated MP4 URL
- `GET /model/roboflow-live` - stream webcam frames through the optional Roboflow WebRTC Workflow as annotated MJPEG
- `GET /model/live` - stream annotated local camera frames (MJPEG) through the existing local YOLO weights; default source is webcam index `0`
- `POST /model/predict` and `POST /model/predict-video` - run uploaded image or video through the local YOLO weights

### Local live camera preview

Start Flask on the computer that has the webcam attached, then choose **Start live inference** in the detector tab. The endpoint reads `ROADGUARD_CAMERA_SOURCE` in the Flask process: unset or `0` uses webcam index 0, a numeric value selects another camera index, and a string value can be an RTSP URL. In PowerShell, set an RTSP source before starting Flask with `$env:ROADGUARD_CAMERA_SOURCE = 'rtsp://user:password@camera/stream'`; do not commit credentials. Stop the stream in the UI to release the camera. This preview runs object inference only and does not create a crash incident. Physical webcam/RTSP operation must be checked on the machine with that source attached.

The Detector tab also includes **Simulated Live Feed (Demo Mode)**. It uses `data/demo_corridor.mp4` when present, otherwise the bundled sample `ROADGUARD_EMERGENCY/datasets/archive (1)/real_videos/-2UPLUV7JLg_00.mp4`, and finally an existing `static/model_output/yolo_*.mp4`. The bundled sample is Virginia 511 footage, not Chennai/Tamil Nadu footage. It is a replay, not a live camera or CCTV feed.

## Roboflow serverless image workflow

The control room can run a selected image through the published workflow in workspace `s-gokula-krishnan`, workflow `my-first-project-y6n6n-1-yolo26n-seg-t1-vmy-first-project-y6n6n-1-yolo26n-seg-t1-logic`. Its declared input is `image` and its output is `predictions`. A real sample run returned `predictions.image` dimensions and a `predictions.predictions` list with class, confidence, box center/size, and segmentation points. The app keeps the fields used by the UI and drops polygon points.

Install the Python SDK into the existing virtual environment if it is not already installed:

```powershell
.\.venv\Scripts\python.exe -m pip install -U inference-sdk
```

Set the key in the terminal that will launch Flask; replace the placeholder locally and never paste the key into chat or commit it:

```powershell
$env:ROBOFLOW_API_KEY = '<your Roboflow API key>'
.\.venv\Scripts\python.exe app.py
```

Alternatively, copy `.env.example` to `.env`, set `ROBOFLOW_API_KEY` there, and restart Flask. The app loads `.env` at startup; `.env` is ignored by `.gitignore`.

Header-based authentication is configured by the SDK. The client retries transient failures up to three attempts with backoff. This installed SDK version does not expose a request timeout argument for `run_workflow`, so a bounded network timeout is not currently enforced; upgrade to an SDK version that provides one before relying on strict request deadlines. The endpoint is image-only and does not create crash events. The Roboflow workflow output alone is not a crash determination.

### Optional Roboflow WebRTC video and webcam

The Detector tab also has optional Roboflow WebRTC actions for an uploaded video and the Flask machine's webcam. The workflow sends `predictions` over the data channel; the app draws those boxes and labels onto returned frames. This path needs the WebRTC SDK extra, which is not part of the base `inference-sdk` install. Install it into the existing environment only if you want this optional feature:

```powershell
.\.venv\Scripts\python.exe -m pip install "inference-sdk[webrtc]"
$env:ROBOFLOW_API_KEY = '<your Roboflow API key>'
.\.venv\Scripts\python.exe app.py
```

Do not put the key in source control or paste it into chat. The local YOLO image/video and webcam paths remain available without this extra. Roboflow's current documentation labels this Serverless WebRTC video API as a deprecated integration; verify account availability before relying on it for a new deployment.

Offline tests (no Roboflow API key required):

```powershell
.\.venv\Scripts\python.exe -m unittest tests.test_roboflow_workflow
```

## React command-room frontend

The modular React + TypeScript + Tailwind frontend lives in `frontend/`. Build it once and start the existing Flask app:

```powershell
Set-Location 'E:\roadguard_alerts\roadguard_alerts\frontend'
npm install
npm run build
Set-Location 'E:\roadguard_alerts\roadguard_alerts'
.\.venv\Scripts\python.exe app.py
```

Open `http://127.0.0.1:5000/` for the React command room. The prior Flask template stays available at `/legacy`. For frontend development, keep Flask running and launch `npm run dev` from `frontend/`; Vite proxies the API calls to Flask. The production bundle is written to `static/command_center/` and served by Flask.

## Demo limits

The current alert ETA is a straight-line-based estimate; it is not a live-traffic or measured ambulance time. The public OSRM demo server can be slow or unavailable. Use only mock fleet state and user-filled mock hospital readiness fields in a pitch. Never describe a simulated event as a detector result.

`data/cameras.json` and the map selector contain 13 selectable points across Tamil Nadu. `CAMERA_01` and `CAMERA_02` retain their existing values. The additional named landmarks are approximate simulated incident origins, not installed cameras or surveyed points. The displayed confidence floor is 0.35. Overlapping boxes with IoU above 0.30 receive a red **possible collision** annotation; this is a visual heuristic, not a trained or verified crash detector.

There is no audio event detector in this repository. The short `AudioContext` tone in the legacy hospital page is an alert notification beep, not microphone input or crash-sound analysis. Keep audio detection out of the current demo; a credible addition needs recorded/labelled audio examples and separate validation, so it should be a later task after the visual and dispatch flow is stable.
