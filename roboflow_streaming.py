"""Optional Roboflow WebRTC adapters for the saved RoadGuard workflow.

The WebRTC SDK extra is imported lazily so image inference and local YOLO
continue to work when aiortc/av are not installed.
"""

from __future__ import annotations

import os
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Iterator

import cv2
import numpy as np
from inference_sdk import InferenceHTTPClient
from vision_visualization import TemporalCollisionTracker, annotate_predictions

from roboflow_workflow import API_URL, WORKFLOW_ID, WORKSPACE_NAME


class RoboflowStreamingError(RuntimeError):
    """A clear setup or runtime error from the optional streaming workflow."""


def _stream_sdk():
    api_key = os.environ.get("ROBOFLOW_API_KEY")
    if not api_key:
        raise RoboflowStreamingError(
            "Roboflow streaming is not configured. Set ROBOFLOW_API_KEY in the Flask terminal."
        )
    try:
        from inference_sdk.webrtc import ManualSource, StreamConfig, VideoFileSource
    except ImportError as exc:
        raise RoboflowStreamingError(
            "Roboflow WebRTC dependencies are missing. Install them in .venv with "
            "'.venv\\Scripts\\python.exe -m pip install \"inference-sdk[webrtc]\"'."
        ) from exc
    client = InferenceHTTPClient.init(api_url=API_URL, api_key=api_key)
    return client, ManualSource, StreamConfig, VideoFileSource


def _prediction_rows(data: Any) -> list[dict[str, Any]]:
    if not isinstance(data, dict):
        return []
    rows = data.get("predictions", data)
    if isinstance(rows, dict):
        rows = rows.get("predictions", [])
    return [row for row in rows if isinstance(row, dict)] if isinstance(rows, list) else []


def _annotate(
    frame: np.ndarray, data: Any, *, tracker: TemporalCollisionTracker | None = None,
    timestamp_s: float | None = None,
) -> tuple[np.ndarray, list[dict[str, Any]], list[dict[str, Any]]]:
    threshold = _confidence_threshold()
    rows = [row for row in _prediction_rows(data)
            if float(row.get("confidence", 1.0)) >= threshold]
    collisions = tracker.update(rows, timestamp_s if timestamp_s is not None else time.monotonic()) if tracker else []
    annotated, compact, collision_pairs = annotate_predictions(
        frame, rows, confidence_threshold=threshold, collision_pairs=collisions
    )
    return annotated, compact, collision_pairs


def _confidence_threshold() -> float:
    try:
        return min(1.0, max(0.0, float(os.environ.get("ROADGUARD_DETECTION_CONFIDENCE", "0.35"))))
    except ValueError:
        return 0.35


def stream_webcam(source_index: int = 0) -> Iterator[bytes]:
    """Yield annotated MJPEG frames produced by the Roboflow WebRTC workflow."""
    client, ManualSource, StreamConfig, _ = _stream_sdk()
    capture = cv2.VideoCapture(source_index)
    if not capture.isOpened():
        capture.release()
        raise RoboflowStreamingError(f"Could not open webcam index {source_index}.")

    source = ManualSource()
    config = StreamConfig(
        stream_output=[], data_output=["predictions"], realtime_processing=True,
        declared_fps=10, requested_plan="webrtc-gpu-medium", requested_region="us",
    )
    session = client.webrtc.stream(
        source=source, workflow=WORKFLOW_ID, workspace=WORKSPACE_NAME,
        image_input="image", config=config,
    )
    lock = threading.Lock()
    frame_ring: OrderedDict[int, np.ndarray] = OrderedDict()
    latest_frame: list[np.ndarray | None] = [None]
    latest_jpeg: list[bytes | None] = [None]
    seen_result = threading.Event()
    collision_tracker = TemporalCollisionTracker()
    stream_started = time.monotonic()

    @session.on_data("predictions")
    def on_predictions(data: dict, metadata: Any) -> None:
        frame_id = int(metadata.frame_id)
        with lock:
            frame = frame_ring.pop(frame_id, None)
            if frame is None:
                frame = frame_ring.pop(frame_id - 1, None)
            if frame is None:
                frame = latest_frame[0]
            if frame is None:
                return
            annotated, _, _ = _annotate(
                frame.copy(), data, tracker=collision_tracker,
                timestamp_s=time.monotonic() - stream_started,
            )
            ok, encoded = cv2.imencode(".jpg", annotated)
            if ok:
                latest_jpeg[0] = encoded.tobytes()
                seen_result.set()

    fps = 10.0
    frame_index = 0
    try:
        with session:
            while True:
                ok, frame = capture.read()
                if not ok:
                    raise RoboflowStreamingError("The webcam stopped returning frames.")
                frame_index += 1
                with lock:
                    frame_ring[frame_index] = frame.copy()
                    latest_frame[0] = frame.copy()
                    while len(frame_ring) > 180:
                        frame_ring.popitem(last=False)
                source.send(frame)
                if seen_result.wait(timeout=0.01):
                    seen_result.clear()
                    with lock:
                        jpeg = latest_jpeg[0]
                    if jpeg:
                        yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + jpeg + b"\r\n"
                time.sleep(1 / fps)
    finally:
        capture.release()
        session.close()


def process_video(video_path: str | Path, output_path: str | Path) -> dict[str, Any]:
    """Process all uploaded video frames over WebRTC and write annotated MP4."""
    client, _, StreamConfig, VideoFileSource = _stream_sdk()
    video_path, output_path = Path(video_path), Path(output_path)
    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        capture.release()
        raise RoboflowStreamingError("Could not open the uploaded video.")
    fps = capture.get(cv2.CAP_PROP_FPS) or 25.0
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    capture.release()
    writer = cv2.VideoWriter(str(output_path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    if not writer.isOpened():
        writer.release()
        raise RoboflowStreamingError("Could not create the Roboflow annotated MP4.")

    source = VideoFileSource(str(video_path), realtime_processing=False)
    config = StreamConfig(
        stream_output=[], data_output=["predictions"], realtime_processing=False,
        requested_plan="webrtc-gpu-medium", requested_region="us",
    )
    session = client.webrtc.stream(
        source=source, workflow=WORKFLOW_ID, workspace=WORKSPACE_NAME,
        image_input="image", config=config,
    )
    counts: dict[str, int] = {}
    processed_frames = 0
    possible_collision_frames = 0
    collision_tracker = TemporalCollisionTracker()

    @session.on_data("predictions")
    def on_predictions(data: dict, metadata: Any) -> None:
        nonlocal processed_frames, possible_collision_frames
        ok, frame = capture.read()
        if not ok:
            return
        try:
            timestamp_s = float(metadata.pts * metadata.time_base)
        except (AttributeError, TypeError, ValueError):
            timestamp_s = processed_frames / fps
        annotated, rows, collision_pairs = _annotate(
            frame, data, tracker=collision_tracker, timestamp_s=timestamp_s,
        )
        writer.write(annotated)
        processed_frames += 1
        possible_collision_frames += bool(collision_pairs)
        for row in rows:
            class_name = row["class"]
            counts[class_name] = counts.get(class_name, 0) + 1

    try:
        session.run()
    except Exception as exc:
        raise RoboflowStreamingError(f"Roboflow WebRTC video processing failed: {exc}") from exc
    finally:
        capture.release()
        writer.release()
        session.close()
    if processed_frames == 0:
        output_path.unlink(missing_ok=True)
        raise RoboflowStreamingError("Roboflow returned no video frame predictions.")
    return {
        "processed_frames": processed_frames,
        "class_counts": counts,
        "confidence_threshold": _confidence_threshold(),
        "possible_collision_frames": possible_collision_frames,
    }
