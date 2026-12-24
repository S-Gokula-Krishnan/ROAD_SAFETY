"""Shared box rendering and explicitly heuristic collision highlighting."""

from __future__ import annotations

import math
from typing import Any

import cv2
import numpy as np


def annotate_predictions(
    frame: np.ndarray,
    predictions: list[dict[str, Any]],
    *,
    confidence_threshold: float = 0.35,
    iou_threshold: float = 0.30,
    collision_pairs: list[dict[str, Any]] | None = None,
    draw_collision_banner: bool = True,
) -> tuple[np.ndarray, list[dict[str, Any]], list[dict[str, Any]]]:
    """Draw accepted boxes; only a temporal tracker may mark crash candidates."""
    height, width = frame.shape[:2]
    visible: list[dict[str, Any]] = []
    for row in predictions:
        try:
            confidence = float(row.get("confidence", 1.0))
            if confidence < confidence_threshold:
                continue
            if isinstance(row.get("box"), (list, tuple)) and len(row["box"]) == 4:
                x1, y1, x2, y2 = map(float, row["box"])
            else:
                cx, cy = float(row["x"]), float(row["y"])
                box_w, box_h = float(row["width"]), float(row["height"])
                x1, y1, x2, y2 = cx - box_w / 2, cy - box_h / 2, cx + box_w / 2, cy + box_h / 2
            box = [max(0, min(width - 1, round(v))) for v in (x1, y1, x2, y2)]
            if box[2] <= box[0] or box[3] <= box[1]:
                continue
            visible.append({"class": str(row.get("class", "object")), "confidence": round(confidence, 3), "box": box})
        except (TypeError, ValueError, KeyError):
            continue

    collision_pairs = list(collision_pairs or [])
    existing_pairs = {
        tuple(sorted(int(index) for index in pair.get("indices", [])))
        for pair in collision_pairs
        if len(pair.get("indices", [])) == 2
    }
    for first in range(len(visible)):
        for second in range(first + 1, len(visible)):
            iou = _box_iou(visible[first]["box"], visible[second]["box"])
            pair_key = (first, second)
            if iou >= iou_threshold and pair_key not in existing_pairs:
                collision_pairs.append({
                    "indices": [first, second],
                    "heuristic": "possible collision",
                    "iou": round(iou, 3),
                })
                existing_pairs.add(pair_key)
    collision_indices: set[int] = set()
    for pair in collision_pairs:
        indices = pair.get("indices", [])
        if len(indices) == 2:
            collision_indices.update(int(i) for i in indices if 0 <= int(i) < len(visible))

    for index, row in enumerate(visible):
        x1, y1, x2, y2 = row["box"]
        collision = index in collision_indices
        box_color = (0, 0, 255) if collision else (40, 220, 120)
        label = f"{row['class']} {row['confidence']:.2f}"
        cv2.rectangle(frame, (x1, y1), (x2, y2), box_color, 3 if collision else 2)
        cv2.putText(frame, label, (x1, max(18, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.55,
                    (40, 220, 120), 2, cv2.LINE_AA)
    if collision_indices and draw_collision_banner:
        label = "POSSIBLE COLLISION · TEMPORAL HEURISTIC"
        (text_width, text_height), baseline = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 2)
        cv2.rectangle(frame, (8, 8), (18 + text_width, 18 + text_height + baseline), (15, 15, 25), -1)
        cv2.putText(frame, label, (13, 13 + text_height), cv2.FONT_HERSHEY_SIMPLEX,
                    0.55, (0, 80, 255), 2, cv2.LINE_AA)
    return frame, visible, collision_pairs


def _box_iou(a: list[int], b: list[int]) -> float:
    x1, y1, x2, y2 = a
    bx1, by1, bx2, by2 = b
    intersection = max(0, min(x2, bx2) - max(x1, bx1)) * max(0, min(y2, by2) - max(y1, by1))
    area_a = max(0, x2 - x1) * max(0, y2 - y1)
    area_b = max(0, bx2 - bx1) * max(0, by2 - by1)
    return intersection / max(1, area_a + area_b - intersection)


class TemporalCollisionTracker:
    """Conservative video heuristic: persistent overlap plus a sudden motion drop.

    Speeds are normalized by box diagonal (image-space units), not road speed.
    This is a demo warning signal and must not be treated as validated crash detection.
    """

    def __init__(self, *, overlap_seconds: float = 1.0) -> None:
        self.overlap_seconds = overlap_seconds
        self._tracks: dict[int, dict[str, Any]] = {}
        self._pairs: dict[tuple[int, int], dict[str, Any]] = {}
        self._next_id = 1

    def update(self, predictions: list[dict[str, Any]], timestamp_s: float) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        for row in predictions:
            box = row.get("box")
            try:
                if isinstance(box, (list, tuple)) and len(box) == 4:
                    x1, y1, x2, y2 = map(float, box)
                else:
                    cx, cy = float(row["x"]), float(row["y"])
                    width, height = float(row["width"]), float(row["height"])
                    x1, y1, x2, y2 = cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2
            except (TypeError, ValueError):
                continue
            except KeyError:
                continue
            if not all(math.isfinite(v) for v in (x1, y1, x2, y2)) or x2 <= x1 or y2 <= y1:
                continue
            rows.append({"class": str(row.get("class", "object")), "box": [round(x1), round(y1), round(x2), round(y2)]})

        candidates: list[tuple[float, int, int, float]] = []
        for index, row in enumerate(rows):
            x1, y1, x2, y2 = row["box"]
            cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
            diag = max(1.0, math.hypot(x2 - x1, y2 - y1))
            for track_id, track in self._tracks.items():
                if track["class"] != row["class"] or timestamp_s - track["time"] > 1.5:
                    continue
                tx, ty = track["center"]
                scale = max(diag, track["diag"])
                normalized_shift = math.hypot(cx - tx, cy - ty) / scale
                iou = _box_iou(row["box"], track["box"])
                if iou >= 0.02 or normalized_shift <= 2.0:
                    candidates.append((1.0 - iou + 0.15 * normalized_shift, index, track_id, normalized_shift))
        assigned_rows: dict[int, int] = {}
        used_tracks: set[int] = set()
        for _, index, track_id, _ in sorted(candidates):
            if index not in assigned_rows and track_id not in used_tracks:
                assigned_rows[index] = track_id
                used_tracks.add(track_id)

        speeds: dict[int, float] = {}
        dropped: set[int] = set()
        current_tracks: dict[int, dict[str, Any]] = {}
        row_track_ids: dict[int, int] = {}
        for index, row in enumerate(rows):
            x1, y1, x2, y2 = row["box"]
            center = ((x1 + x2) / 2, (y1 + y2) / 2)
            diag = max(1.0, math.hypot(x2 - x1, y2 - y1))
            track_id = assigned_rows.get(index)
            old = self._tracks.get(track_id) if track_id is not None else None
            if old and timestamp_s > old["time"]:
                speed = math.hypot(center[0] - old["center"][0], center[1] - old["center"][1]) / max(1.0, (diag + old["diag"]) / 2) / (timestamp_s - old["time"])
                speeds[track_id] = speed
                previous = old.get("speed")
                if previous is not None and previous >= 0.55 and speed <= max(0.18, previous * 0.35):
                    dropped.add(track_id)
                old_drop = old.get("drop_at")
                drop_at = timestamp_s if track_id in dropped else old_drop
            else:
                track_id = self._next_id
                self._next_id += 1
                speed = 0.0
                drop_at = None
            row_track_ids[index] = track_id
            current_tracks[track_id] = {
                "class": row["class"], "box": row["box"], "center": center, "diag": diag,
                "time": timestamp_s, "speed": speed, "drop_at": drop_at,
            }

        # A broad scene-wide slow-down is a traffic jam, not collision evidence.
        jam = len(speeds) >= 4 and sum(value <= 0.20 for value in speeds.values()) / len(speeds) >= 0.60
        current_pairs: dict[tuple[int, int], dict[str, Any]] = {}
        if not jam:
            for left in range(len(rows)):
                for right in range(left + 1, len(rows)):
                    iou = _box_iou(rows[left]["box"], rows[right]["box"])
                    if iou < 0.10:
                        continue
                    pair = tuple(sorted((row_track_ids[left], row_track_ids[right])))
                    prior = self._pairs.get(pair)
                    start = prior["start"] if prior and timestamp_s - prior["last"] <= 0.6 else timestamp_s
                    drop_seen = bool(prior and prior.get("drop_seen")) or any(
                        current_tracks.get(track_id, {}).get("drop_at") is not None and current_tracks[track_id]["drop_at"] >= start
                        for track_id in pair
                    )
                    state = {"start": start, "last": timestamp_s, "drop_seen": drop_seen}
                    current_pairs[pair] = state
                    duration = timestamp_s - start
                    if duration >= self.overlap_seconds and drop_seen:
                        state["reported"] = True
        self._tracks = current_tracks
        self._pairs = current_pairs

        result = []
        for pair, state in current_pairs.items():
            if state.get("reported"):
                indices = [i for i, track_id in row_track_ids.items() if track_id in pair]
                if len(indices) == 2:
                    result.append({"indices": indices, "overlap_seconds": round(timestamp_s - state["start"], 2),
                                   "heuristic": "persistent overlap plus sudden image-motion drop"})
        return result
