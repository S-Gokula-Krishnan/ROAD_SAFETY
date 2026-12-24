"""RoadGuard Emergency - alert + hospital pre-alert service.

Receives crash events from the detection module, verifies them, finds nearby
hospitals in widening radius tiers, sends pre-alerts, tracks accept/busy
replies and escalates to the next tier when nobody answers in time.

All hospital data here is MOCK/approximate. SMS is SIMULATED (logged only).
"""
import json
import os
import threading
import time
import uuid
import base64
import tempfile
import re
import importlib.util
from datetime import datetime
from zoneinfo import ZoneInfo
from math import radians, sin, cos, asin, sqrt
from pathlib import Path

from flask import Flask, Response, jsonify, request, render_template, abort, send_file, send_from_directory, stream_with_context
import routing
from vision_visualization import TemporalCollisionTracker, annotate_predictions
from roboflow_workflow import (
    RoboflowNotConfiguredError,
    RoboflowWorkflowError,
    run_vehicle_workflow,
)

BASE = Path(__file__).parent
try:
    from dotenv import load_dotenv
    load_dotenv(BASE / ".env", override=False)
except ImportError:
    pass
FRONTEND_DIST = BASE / "static" / "command_center"
_EXCLUDED_HOSPITAL_NAME = re.compile(
    r"\b(?:child\s*care|childcare|paediatric|pediatric|maternity|eyes?|optical|vision|ophthalm\w*|dent\w*|clinic|health\s*(?:care\s*)?(?:centre|center)|"
    r"health\s+and\s+(?:maternity|primary|community)\s+(?:centre|center)|"
    r"dispensary|polyclinic)\b", re.IGNORECASE,
)
_HOSPITAL_ROWS = json.loads((BASE / "data/hospitals.json").read_text(encoding="utf-8"))
HOSPITALS = {
    h["id"]: h for h in _HOSPITAL_ROWS
    if not _EXCLUDED_HOSPITAL_NAME.search(str(h.get("name", "")))
}
CAMERAS = json.loads((BASE / "data/cameras.json").read_text(encoding="utf-8"))
AMBULANCES = json.loads((BASE / "data/ambulances.json").read_text(encoding="utf-8"))
MODEL_PATH = BASE.parent / "ROADGUARD_EMERGENCY" / "weights" / "archive_v1_2026-12-19" / "roadguard_6class_best.pt"
MODEL = None
MODEL_LOCK = threading.RLock()
try:
    DETECTION_CONFIDENCE = min(1.0, max(0.0, float(os.environ.get("ROADGUARD_DETECTION_CONFIDENCE", "0.35"))))
except ValueError:
    DETECTION_CONFIDENCE = 0.35

TIERS_KM = [2, 5, 10, 20, 30]          # widening search radius
HOSPITALS_PER_TIER = 2                  # alert only the best N per tier
MAX_ALERTS_PER_INCIDENT = 6
ACK_TIMEOUT_S = float(os.environ.get("ACK_TIMEOUT_S", 30))
URBAN_SPEED_KMPH = 30.0                 # for ETA estimate
ROAD_FACTOR = 1.4                       # straight line -> road distance estimate

app = Flask(__name__)
from command_center import init_command_center
init_command_center(app)
app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024
LOCK = threading.RLock()
INCIDENTS = {}
EVENT_IDS = {}


def now():
    return datetime.now(ZoneInfo("Asia/Kolkata")).isoformat(timespec="seconds")


def haversine_km(lat1, lon1, lat2, lon2):
    dlat, dlon = radians(lat2 - lat1), radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 6371 * 2 * asin(sqrt(a))


def eta_minutes(km):
    """ESTIMATE only. Swap for OSMnx/OSRM road time when routing module is ready."""
    return round(km * ROAD_FACTOR / URBAN_SPEED_KMPH * 60, 1)


def log(inc, msg):
    inc["log"].append({"t": now(), "msg": msg})


def send_sms(contact, text):
    """SIMULATED. Replace with Twilio client call if enabled."""
    print(f"[SIMULATED SMS to {contact}] {text}")


def get_detector_model():
    """Load the existing local YOLO weights once, shared by all inference paths."""
    global MODEL
    with MODEL_LOCK:
        if MODEL is None:
            if not MODEL_PATH.exists():
                raise FileNotFoundError(f"model weight not found: {MODEL_PATH}")
            from ultralytics import YOLO
            MODEL = YOLO(str(MODEL_PATH))
        return MODEL


def _result_detections(result):
    detections = []
    names = result.names
    for box in result.boxes:
        coords = [round(float(v), 1) for v in box.xyxy[0].tolist()]
        class_id = int(box.cls[0].item())
        detections.append({
            "class": names.get(class_id, str(class_id)),
            "confidence": round(float(box.conf[0].item()), 3),
            "box": coords,
        })
    return detections


def dispatch_next_tier(inc):
    """Alert the best unalerted hospitals in the next tier that yields any."""
    remaining_alert_slots = MAX_ALERTS_PER_INCIDENT - len(inc["alerts"])
    if remaining_alert_slots <= 0:
        return False
    already = {a["hospital_id"] for a in inc["alerts"]}
    ranked_all = routing.rank_hospitals((inc["lat"], inc["lon"]),
                                         [h for h in HOSPITALS.values() if h["id"] not in already])
    while inc["tier_index"] < len(TIERS_KM):
        radius = TIERS_KM[inc["tier_index"]]
        inc["tier_index"] += 1
        cands = [x for x in ranked_all if x["distance_m"] <= radius * 1000]
        chosen = cands[:min(HOSPITALS_PER_TIER, remaining_alert_slots)]
        if chosen:
            for ranked in chosen:
                h = ranked["hospital"]
                d = ranked["distance_m"] / 1000
                alert = {
                    "hospital_id": h["id"], "hospital": h["name"], "tier_km": radius,
                    "distance_km": round(d, 2), "est_road_minutes": round(ranked["duration_s"] / 60, 1),
                    "route_engine": ranked["engine"], "route_label": ranked["label"],
                    "trauma_capable": h["trauma_capable"],
                    "state": "SENT", "sent_at": now(), "sent_ts": time.time(), "replied_at": None,
                }
                inc["alerts"].append(alert)
                send_sms(h["contact"], f"[RoadGuard SIMULATED] Possible crash {d:.1f} km away, "
                         f"incident {inc['id']}. Open dashboard to Accept/Busy.")
                log(inc, f"Pre-alert sent to {h['name']} (tier {radius} km, {d:.1f} km away)")
            return True
        log(inc, f"No unalerted hospital within {radius} km; widening search")
    return False


def start_dispatch(inc):
    inc["status"] = "ALERTING"
    inc["dispatched_at"] = now()
    if not dispatch_next_tier(inc):
        inc["status"] = "NO_HOSPITAL_FOUND"
        log(inc, "No hospital found in any tier")


def watcher():
    """Escalate when alerts go unanswered past the timeout."""
    while True:
        time.sleep(1)
        with LOCK:
            for inc in INCIDENTS.values():
                if inc["status"] != "ALERTING":
                    continue
                for a in inc["alerts"]:
                    if a["state"] == "SENT" and time.time() - a["sent_ts"] > ACK_TIMEOUT_S:
                        a["state"] = "EXPIRED"
                        log(inc, f"{a['hospital']} did not reply in {ACK_TIMEOUT_S:.0f}s")
                if any(a["state"] == "SENT" for a in inc["alerts"]):
                    continue  # still waiting on someone
                if not dispatch_next_tier(inc):
                    inc["status"] = "NO_RESPONSE"
                    log(inc, "All tiers exhausted without an acceptance")


threading.Thread(target=watcher, daemon=True).start()


def public(inc):
    out = {k: v for k, v in inc.items() if k != "alerts"}
    out["alerts"] = [{k: v for k, v in a.items() if k != "sent_ts"} for a in inc["alerts"]]
    return out


@app.post("/events")
def receive_event():
    ev = request.get_json(force=True, silent=True) or {}
    event_id = str(ev.get("event_id") or "").strip()
    source = str(ev.get("source") or "simulated").lower()
    if source not in {"detector", "simulated"}:
        return jsonify({"error": "source must be detector or simulated"}), 400
    if event_id:
        with LOCK:
            existing_id = EVENT_IDS.get(event_id)
            if existing_id:
                duplicate = public(INCIDENTS[existing_id])
                duplicate["duplicate"] = True
                return jsonify(duplicate), 200
    state = (ev.get("state") or "SUSPECTED_CRASH").upper()
    if state == "NORMAL":
        return jsonify({"ignored": True, "reason": "NORMAL state"}), 200

    lat = lon = None
    loc = ev.get("location")
    if isinstance(loc, dict) and loc.get("lat") is not None:
        lat, lon = loc["lat"], loc["lon"]
    elif ev.get("camera_id") in CAMERAS:
        cam = CAMERAS[ev["camera_id"]]
        lat, lon = cam["lat"], cam["lon"]
    if lat is None:
        return jsonify({"error": "no location: send location or a known camera_id"}), 422
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return jsonify({"error": "location lat/lon must be numeric"}), 422
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return jsonify({"error": "location lat/lon are out of range"}), 422
    if source == "simulated":
        nearest_ambulance_km = min((haversine_km(lat, lon, a["lat"], a["lon"]) for a in AMBULANCES), default=float("inf"))
        nearest_hospital_km = min((haversine_km(lat, lon, h["lat"], h["lon"]) for h in HOSPITALS.values()), default=float("inf"))
        if nearest_ambulance_km > 50 or nearest_hospital_km > 50:
            return jsonify({
                "error": "simulated incident is outside the demo response area (50 km service radius)",
                "nearest_mock_ambulance_km": round(nearest_ambulance_km, 1),
                "nearest_hospital_candidate_km": round(nearest_hospital_km, 1),
                "suggested_cameras": ["CAMERA_01", "CAMERA_02"],
            }), 422

    high = state.startswith("HIGH")
    inc = {
        "id": "INC-" + uuid.uuid4().hex[:6].upper(),
        "event": ev, "state": "HIGH_CONFIDENCE" if high else "SUSPECTED",
        "source": source, "event_id": event_id or None,
        "camera_id": ev.get("camera_id"), "lat": lat, "lon": lon,
        "received_at": now(), "status": "PENDING_REVIEW",
        "tier_index": 0, "alerts": [], "log": [],
    }
    with LOCK:
        INCIDENTS[inc["id"]] = inc
        if event_id:
            EVENT_IDS[event_id] = inc["id"]
        log(inc, f"Event received ({inc['state']})")
        if high:
            log(inc, "High-confidence: dispatching without waiting for review")
            start_dispatch(inc)
        else:
            log(inc, "Suspected: held for human review, no hospital alerted")
        return jsonify(public(inc)), 201


@app.post("/incidents/<iid>/review")
def review(iid):
    action = (request.get_json(force=True, silent=True) or {}).get("action")
    with LOCK:
        inc = INCIDENTS.get(iid) or abort(404)
        if inc["status"] != "PENDING_REVIEW":
            return jsonify({"error": f"incident is {inc['status']}"}), 409
        if action == "confirm":
            log(inc, "Human reviewer confirmed")
            start_dispatch(inc)
        elif action == "dismiss":
            inc["status"] = "DISMISSED"
            log(inc, "Human reviewer dismissed")
        else:
            return jsonify({"error": "action must be confirm or dismiss"}), 400
        return jsonify(public(inc))


@app.post("/incidents/<iid>/ack")
def ack(iid):
    body = request.get_json(force=True, silent=True) or {}
    hid, resp = body.get("hospital_id"), (body.get("response") or "").lower()
    if resp not in ("accept", "busy"):
        return jsonify({"error": "response must be accept or busy"}), 400
    with LOCK:
        inc = INCIDENTS.get(iid) or abort(404)
        a = next((x for x in inc["alerts"] if x["hospital_id"] == hid), None)
        if not a:
            return jsonify({"error": "hospital was not alerted for this incident"}), 404
        if a["state"] != "SENT":
            return jsonify({"error": f"alert already {a['state']}"}), 409
        a["replied_at"] = now()
        a["reply_seconds"] = round(time.time() - a["sent_ts"], 1)
        if resp == "accept":
            a["state"] = "ACCEPTED"
            if inc["status"] == "ALERTING":
                inc["status"] = "ASSIGNED"
                inc["assigned_hospital"] = a["hospital"]
                inc["assigned_hospital_id"] = a["hospital_id"]
                log(inc, f"{a['hospital']} ACCEPTED in {a['reply_seconds']}s -> assigned")
            for other in inc["alerts"]:
                if other is not a and other["state"] == "SENT":
                    other["state"] = "STAND_DOWN"
                    log(inc, f"{other['hospital']} stood down")
        else:
            a["state"] = "BUSY"
            log(inc, f"{a['hospital']} replied BUSY")
        return jsonify(public(inc))


@app.get("/incidents/<iid>/route")
def incident_route(iid):
    with LOCK:
        inc = INCIDENTS.get(iid) or abort(404)
        crash = (inc["lat"], inc["lon"])
        chosen = routing.choose_ambulance(AMBULANCES, crash)
        leg_a = None
        if chosen:
            amb = chosen["ambulance"]
            leg_a = routing.route((amb["lat"], amb["lon"]), crash)
            leg_a["ambulance_id"] = amb["id"]
        leg_b = None
        hid = inc.get("assigned_hospital_id")
        if hid in HOSPITALS:
            hospital = HOSPITALS[hid]
            leg_b = routing.route(crash, (hospital["lat"], hospital["lon"]))
            leg_b["hospital_id"] = hid
        return jsonify({"incident_id": iid, "ambulance": chosen["ambulance"] if chosen else None,
                        "leg_a": leg_a, "leg_b": leg_b, "label": "STATIC_OSM_ESTIMATE",
                        "timestamp": now()})


@app.get("/incidents")
def incidents():
    with LOCK:
        items = sorted(INCIDENTS.values(), key=lambda i: i["received_at"], reverse=True)
        return jsonify([public(i) for i in items])


@app.post("/model/predict")
def model_predict():
    uploaded = request.files.get("image")
    if uploaded is None:
        return jsonify({"error": "send an image file as multipart field 'image'"}), 400

    try:
        import cv2
        import numpy as np

        image_bytes = np.frombuffer(uploaded.read(), dtype=np.uint8)
        image = cv2.imdecode(image_bytes, cv2.IMREAD_COLOR)
        if image is None:
            return jsonify({"error": "could not decode the uploaded image"}), 400

        detector = get_detector_model()
        inference_started = time.perf_counter()
        with MODEL_LOCK:
            results = detector.predict(source=image, imgsz=640, conf=DETECTION_CONFIDENCE, verbose=False)
        inference_ms = round((time.perf_counter() - inference_started) * 1000, 1)
        result = results[0]
        detections = _result_detections(result)
        rendered, detections, collision_pairs = annotate_predictions(
            image.copy(), detections, confidence_threshold=DETECTION_CONFIDENCE
        )
        ok, encoded = cv2.imencode(".jpg", rendered)
        if not ok:
            return jsonify({"error": "could not encode the inference result"}), 500

        image_data = "data:image/jpeg;base64," + base64.b64encode(encoded.tobytes()).decode("ascii")
        return jsonify({
            "model": MODEL_PATH.name,
            "inference_ms": inference_ms,
            "confidence_threshold": DETECTION_CONFIDENCE,
            "detections": detections,
            "possible_collisions": collision_pairs,
            "image": image_data,
        })
    except Exception as exc:
        return jsonify({"error": f"YOLOv8 inference failed: {exc}"}), 500


@app.get("/model/live")
def model_live():
    """Stream annotated MJPEG frames from local webcam index 0 or configured RTSP."""
    try:
        import cv2
        detector = get_detector_model()
    except Exception as exc:
        return jsonify({"error": f"live detector unavailable: {exc}"}), 503

    source_text = os.environ.get("ROADGUARD_CAMERA_SOURCE", "0").strip() or "0"
    source = int(source_text) if source_text.isdecimal() else source_text
    capture = cv2.VideoCapture(source)
    if not capture.isOpened():
        capture.release()
        source_label = str(source) if isinstance(source, int) else "configured stream"
        app.logger.error(
            "OpenCV could not open live camera source %s (VideoCapture.isOpened() returned false); "
            "check native OpenCV backend diagnostics above this message.", source_label,
        )
        return jsonify({
            "error": f"OpenCV could not open live camera source {source_label}. See Flask console for backend diagnostics."
        }), 503

    @stream_with_context
    def frames():
        failed_reads = 0
        collision_tracker = TemporalCollisionTracker()
        stream_started = time.monotonic()
        try:
            while True:
                ok, frame = capture.read()
                if not ok:
                    failed_reads += 1
                    if failed_reads >= 30:
                        break
                    time.sleep(0.1)
                    continue
                failed_reads = 0
                with MODEL_LOCK:
                    result = detector.predict(source=frame, imgsz=640, conf=DETECTION_CONFIDENCE, verbose=False)[0]
                rows = _result_detections(result)
                collisions = collision_tracker.update(rows, time.monotonic() - stream_started)
                annotated, _, _ = annotate_predictions(
                    frame.copy(), rows, confidence_threshold=DETECTION_CONFIDENCE, collision_pairs=collisions
                )
                encoded_ok, encoded = cv2.imencode(".jpg", annotated)
                if encoded_ok:
                    yield (b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" +
                           encoded.tobytes() + b"\r\n")
        finally:
            capture.release()

    return Response(
        frames(),
        mimetype="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store"},
    )


def _simulated_video_path():
    for candidate in (
        BASE / "data" / "demo_corridor.mp4",
        BASE.parent / "ROADGUARD_EMERGENCY" / "datasets" / "archive (1)" / "real_videos" / "-AztVDZ6cEE_00.mp4",
    ):
        if candidate.is_file():
            return candidate
    candidates = [
        path for path in (BASE / "static" / "model_output").glob("yolo_*.mp4")
        if path.is_file() and path.stat().st_size > 100_000
    ]
    return max(candidates, key=lambda path: path.stat().st_mtime) if candidates else None


@app.get("/model/simulated-live")
def model_simulated_live():
    """Replay a local corridor clip through YOLO and stream it as a labelled demo feed."""
    try:
        import cv2
        detector = get_detector_model()
    except Exception as exc:
        return jsonify({"error": f"simulated live detector unavailable: {exc}"}), 503
    clip_path = _simulated_video_path()
    if clip_path is None:
        return jsonify({"error": "No demo corridor video found under data/ or static/model_output/."}), 404
    capture = cv2.VideoCapture(str(clip_path))
    if not capture.isOpened():
        capture.release()
        app.logger.error("OpenCV could not open simulated demo clip %s", clip_path.name)
        return jsonify({"error": f"OpenCV could not open demo clip {clip_path.name}."}), 503

    @stream_with_context
    def frames():
        collision_tracker = TemporalCollisionTracker()
        stream_started = time.monotonic()
        try:
            while True:
                ok, frame = capture.read()
                if not ok:
                    capture.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    ok, frame = capture.read()
                    if not ok:
                        break
                with MODEL_LOCK:
                    result = detector.predict(source=frame, imgsz=640, conf=DETECTION_CONFIDENCE, verbose=False)[0]
                rows = _result_detections(result)
                collisions = collision_tracker.update(rows, time.monotonic() - stream_started)
                annotated, _, _ = annotate_predictions(
                    frame.copy(), rows, confidence_threshold=DETECTION_CONFIDENCE, collision_pairs=collisions
                )
                encoded_ok, encoded = cv2.imencode(".jpg", annotated)
                if encoded_ok:
                    yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + encoded.tobytes() + b"\r\n"
        finally:
            capture.release()

    return Response(
        frames(), mimetype="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store", "X-RoadGuard-Feed": "simulated", "X-RoadGuard-Source": clip_path.name},
    )


@app.post("/model/roboflow-predict")
def roboflow_model_predict():
    """Run the published Roboflow image workflow; this endpoint is image-only."""
    uploaded = request.files.get("image")
    if uploaded is None or not uploaded.filename:
        return jsonify({"error": "send an image file as multipart field 'image'"}), 400
    suffix = Path(uploaded.filename).suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp", ".bmp"}:
        return jsonify({"error": "supported image types: JPG, PNG, WEBP, BMP"}), 400
    try:
        with tempfile.TemporaryDirectory(prefix="roadguard-roboflow-") as temp_dir:
            image_path = Path(temp_dir) / ("input" + suffix)
            uploaded.save(image_path)
            inference_started = time.perf_counter()
            result = run_vehicle_workflow(image_path)
            result["inference_ms"] = round((time.perf_counter() - inference_started) * 1000, 1)
            import cv2

            image = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
            if image is None:
                return jsonify({"error": "could not decode the uploaded image for annotation"}), 400
            image, visible_predictions, collision_pairs = annotate_predictions(
                image, result.get("predictions", []), confidence_threshold=DETECTION_CONFIDENCE
            )
            result["predictions"] = visible_predictions
            result["confidence_threshold"] = DETECTION_CONFIDENCE
            result["possible_collisions"] = collision_pairs
            encoded_ok, encoded = cv2.imencode(".jpg", image)
            if not encoded_ok:
                return jsonify({"error": "could not encode the Roboflow annotated image"}), 500
            result["annotated_image"] = "data:image/jpeg;base64," + base64.b64encode(encoded.tobytes()).decode("ascii")
        return jsonify({"workflow": "Roboflow", **result})
    except RoboflowNotConfiguredError as exc:
        return jsonify({"error": str(exc)}), 503
    except RoboflowWorkflowError as exc:
        return jsonify({"error": str(exc)}), 502


@app.get("/model/roboflow-status")
def roboflow_status():
    """Expose readiness only; never return the configured API key."""
    configured = bool(os.environ.get("ROBOFLOW_API_KEY", "").strip())
    try:
        sdk_available = importlib.util.find_spec("inference_sdk") is not None
        webrtc_sdk_available = importlib.util.find_spec("inference_sdk.webrtc") is not None
    except (ImportError, ModuleNotFoundError, ValueError):
        sdk_available = False
        webrtc_sdk_available = False
    try:
        native_webrtc_available = (
            importlib.util.find_spec("aiortc") is not None
            and importlib.util.find_spec("av") is not None
        )
    except (ImportError, ModuleNotFoundError, ValueError):
        native_webrtc_available = False
    image_ready = configured and sdk_available
    video_ready = image_ready and webrtc_sdk_available and native_webrtc_available
    if not configured:
        message = "Roboflow not configured. Add ROBOFLOW_API_KEY to the local .env file and restart Flask."
    elif not sdk_available:
        message = "Roboflow SDK is missing from the active Flask environment."
    elif not video_ready:
        message = "Image workflow is configured; video streaming extras are not installed."
    else:
        message = "Roboflow image workflow and WebRTC video are configured."
    return jsonify({
        "configured": configured,
        "image_ready": image_ready,
        "video_ready": video_ready,
        "message": message,
    })


@app.post("/model/roboflow-predict-video")
def roboflow_model_predict_video():
    """Run an uploaded video through the saved Roboflow WebRTC Workflow."""
    uploaded = request.files.get("video")
    if uploaded is None or not uploaded.filename:
        return jsonify({"error": "send a video file as multipart field 'video'"}), 400
    output_dir = BASE / "static" / "model_output"
    output_dir.mkdir(parents=True, exist_ok=True)
    input_path = output_dir / ("roboflow_input_" + uuid.uuid4().hex[:10] + ".mp4")
    output_name = "roboflow_" + uuid.uuid4().hex[:10] + ".mp4"
    output_path = output_dir / output_name
    try:
        uploaded.save(str(input_path))
        from roboflow_streaming import RoboflowStreamingError, process_video
        inference_started = time.perf_counter()
        summary = process_video(input_path, output_path)
        processing_ms = round((time.perf_counter() - inference_started) * 1000, 1)
        return jsonify({
            "provider": "Roboflow WebRTC", "video_url": f"/model/output/{output_name}",
            "processing_ms": processing_ms,
            **summary,
        })
    except Exception as exc:
        output_path.unlink(missing_ok=True)
        status = 503 if exc.__class__.__name__ in {"RoboflowStreamingError", "ImportError"} else 502
        return jsonify({"error": str(exc)}), status
    finally:
        input_path.unlink(missing_ok=True)


@app.get("/model/roboflow-live")
def roboflow_model_live():
    """Stream a webcam through Roboflow WebRTC and return annotated MJPEG."""
    try:
        from roboflow_streaming import RoboflowStreamingError, _stream_sdk, stream_webcam
        _stream_sdk()  # Fail before starting an HTTP stream if setup is incomplete.
    except Exception as exc:
        return jsonify({"error": str(exc)}), 503
    source_text = os.environ.get("ROADGUARD_CAMERA_SOURCE", "0").strip() or "0"
    source_index = int(source_text) if source_text.isdecimal() else 0
    try:
        return Response(
            stream_webcam(source_index),
            mimetype="multipart/x-mixed-replace; boundary=frame",
            headers={"Cache-Control": "no-store"},
        )
    except RoboflowStreamingError as exc:
        return jsonify({"error": str(exc)}), 503


@app.post("/model/predict-video")
def model_predict_video():
    uploaded = request.files.get("video")
    if uploaded is None:
        return jsonify({"error": "send a video file as multipart field 'video'"}), 400

    input_path = None
    processing_started = time.perf_counter()
    try:
        import cv2

        output_dir = BASE / "static" / "model_output"
        output_dir.mkdir(parents=True, exist_ok=True)
        output_name = "yolo_" + uuid.uuid4().hex[:10] + ".mp4"
        output_path = output_dir / output_name

        input_path = BASE / "static" / "model_output" / ("input_" + uuid.uuid4().hex[:10] + ".mp4")
        uploaded.save(str(input_path))

        capture = cv2.VideoCapture(str(input_path))
        if not capture.isOpened():
            input_path.unlink(missing_ok=True)
            return jsonify({"error": "could not open the uploaded video"}), 400

        fps = capture.get(cv2.CAP_PROP_FPS)
        if not fps or fps <= 0:
            fps = 25.0
        width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
        frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))

        detector = get_detector_model()

        writer = cv2.VideoWriter(
            str(output_path),
            cv2.VideoWriter_fourcc(*"mp4v"),
            fps,
            (width, height),
        )
        if not writer.isOpened():
            capture.release()
            input_path.unlink(missing_ok=True)
            return jsonify({"error": "could not create the output video"}), 500

        processed = 0
        inference_frames = 0
        detections = 0
        class_counts = {}
        possible_collision_frames = 0
        sample_every = 3
        last_rendered = None
        collision_tracker = TemporalCollisionTracker()

        while True:
            ok, frame = capture.read()
            if not ok:
                break
            processed += 1
            if (processed - 1) % sample_every == 0 or last_rendered is None:
                with MODEL_LOCK:
                    results = detector.predict(source=frame, imgsz=640, conf=DETECTION_CONFIDENCE, verbose=False)
                result = results[0]
                frame_detections = _result_detections(result)
                collision_pairs = collision_tracker.update(frame_detections, (processed - 1) / fps)
                last_rendered, visible_detections, collision_pairs = annotate_predictions(
                    frame.copy(), frame_detections, confidence_threshold=DETECTION_CONFIDENCE,
                    collision_pairs=collision_pairs, draw_collision_banner=False,
                )
                inference_frames += 1
                detections += len(visible_detections)
                possible_collision_frames += bool(collision_pairs)
                for detection in visible_detections:
                    class_name = detection["class"]
                    class_counts[class_name] = class_counts.get(class_name, 0) + 1
            writer.write(last_rendered)

            if processed >= 6000:
                break

        capture.release()
        writer.release()
        input_path.unlink(missing_ok=True)

        if processed == 0:
            output_path.unlink(missing_ok=True)
            return jsonify({"error": "the uploaded video contains no readable frames"}), 400

        return jsonify({
            "model": MODEL_PATH.name,
            "processing_ms": round((time.perf_counter() - processing_started) * 1000, 1),
            "confidence_threshold": DETECTION_CONFIDENCE,
            "processed_frames": processed,
            "inference_frames": inference_frames,
            "sample_every": sample_every,
            "truncated": processed < frame_count,
            "source_frames": frame_count,
            "detections": detections,
            "class_counts": class_counts,
            "possible_collision_frames": possible_collision_frames,
            "video_url": f"/model/output/{output_name}",
        })
    except Exception as exc:
        if input_path is not None:
            input_path.unlink(missing_ok=True)
        return jsonify({"error": f"YOLOv8 video inference failed: {exc}"}), 500


@app.get("/model/output/<filename>")
def model_output(filename):
    output_path = (BASE / "static" / "model_output" / filename).resolve()
    output_dir = (BASE / "static" / "model_output").resolve()
    if output_dir not in output_path.parents:
        abort(404)
    if not output_path.is_file():
        abort(404)
    return send_file(output_path, mimetype="video/mp4", as_attachment=False)


@app.get("/hospitals")
def hospitals():
    return jsonify(list(HOSPITALS.values()))


@app.get("/cameras")
def cameras():
    return jsonify(CAMERAS)


@app.get("/ambulances")
def ambulances():
    return jsonify(AMBULANCES)


@app.get("/")
def ops_dashboard():
    if (FRONTEND_DIST / "index.html").is_file():
        return send_from_directory(FRONTEND_DIST, "index.html")
    return render_template("ops.html", timeout=ACK_TIMEOUT_S)


@app.get("/legacy")
def legacy_ops_dashboard():
    return render_template("ops.html", timeout=ACK_TIMEOUT_S)


@app.get("/control-room/", defaults={"asset_path": ""})
@app.get("/control-room/<path:asset_path>")
def react_control_room(asset_path):
    """Serve the compiled React control room and its bundled assets."""
    target = asset_path or "index.html"
    if not (FRONTEND_DIST / target).is_file():
        abort(404)
    return send_from_directory(FRONTEND_DIST, target)


@app.get("/maptest")
def map_test():
    """Small local Leaflet check centered on the Sriperumbudur demo area."""
    return render_template("maptest.html")


@app.get("/hospital/<hid>")
def hospital_view(hid):
    h = HOSPITALS.get(hid) or abort(404)
    return render_template("hospital.html", h=h)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
