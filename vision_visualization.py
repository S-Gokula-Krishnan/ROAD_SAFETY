"""Shared box rendering and explicitly heuristic collision highlighting."""

from __future__ import annotations

from typing import Any

import cv2
import numpy as np


def annotate_predictions(
    frame: np.ndarray,
    predictions: list[dict[str, Any]],
    *,
    confidence_threshold: float = 0.35,
    iou_threshold: float = 0.30,
) -> tuple[np.ndarray, list[dict[str, Any]], list[dict[str, Any]]]:
    """Draw accepted boxes and mark overlapping pairs as possible collisions."""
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

    collision_pairs: list[dict[str, Any]] = []
    collision_indices: set[int] = set()
    for left in range(len(visible)):
        ax1, ay1, ax2, ay2 = visible[left]["box"]
        for right in range(left + 1, len(visible)):
            bx1, by1, bx2, by2 = visible[right]["box"]
            iw, ih = max(0, min(ax2, bx2) - max(ax1, bx1)), max(0, min(ay2, by2) - max(ay1, by1))
            intersection = iw * ih
            area_a, area_b = max(0, ax2 - ax1) * max(0, ay2 - ay1), max(0, bx2 - bx1) * max(0, by2 - by1)
            union = area_a + area_b - intersection
            iou = intersection / union if union else 0.0
            if iou > iou_threshold:
                collision_indices.update((left, right))
                collision_pairs.append({"indices": [left, right], "iou": round(iou, 3), "heuristic": "possible collision"})

    for index, row in enumerate(visible):
        x1, y1, x2, y2 = row["box"]
        collision = index in collision_indices
        color = (0, 0, 255) if collision else (40, 220, 120)
        label = f"possible collision | {row['class']} {row['confidence']:.2f}" if collision else f"{row['class']} {row['confidence']:.2f}"
        cv2.rectangle(frame, (x1, y1), (x2, y2), color, 3 if collision else 2)
        cv2.putText(frame, label, (x1, max(18, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.55, color, 2, cv2.LINE_AA)
    return frame, visible, collision_pairs
