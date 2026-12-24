import numpy as np

from vision_visualization import TemporalCollisionTracker, annotate_predictions


def _pair(left, right):
    return [{"class": "car", "confidence": 0.9, "box": left},
            {"class": "bus", "confidence": 0.9, "box": right}]


def test_single_frame_overlap_is_not_called_a_collision():
    frame = np.zeros((80, 80, 3), dtype=np.uint8)
    _, rows, collisions = annotate_predictions(frame, _pair([10, 10, 40, 40], [25, 10, 55, 40]))
    assert len(rows) == 2
    assert collisions == []


def test_persistent_overlap_and_sudden_speed_drop_flags_pair():
    tracker = TemporalCollisionTracker()
    samples = [
        (0.00, [0, 0, 10, 10], [30, 0, 40, 10]),
        (0.25, [5, 0, 15, 10], [25, 0, 35, 10]),
        (0.50, [10, 0, 20, 10], [18, 0, 28, 10]),
        (0.75, [10, 0, 20, 10], [18, 0, 28, 10]),
        (1.00, [10, 0, 20, 10], [18, 0, 28, 10]),
        (1.50, [10, 0, 20, 10], [18, 0, 28, 10]),
    ]
    flags = [tracker.update(_pair(a, b), timestamp) for timestamp, a, b in samples]
    assert flags[-1]
    assert flags[-1][0]["overlap_seconds"] >= 1.0


def test_scene_wide_slowdown_suppresses_collision_flag():
    tracker = TemporalCollisionTracker()
    classes = ["car", "bus", "truck", "motorcycle"]
    starts = [0, 30, 60, 90]
    moved = [5, 25, 65, 85]
    overlapped = [10, 18, 70, 80]

    def scene(positions):
        return [{"class": cls, "box": [x, 0, x + 10, 10]} for cls, x in zip(classes, positions)]

    tracker.update(scene(starts), 0.0)
    tracker.update(scene(moved), 0.25)
    tracker.update(scene(overlapped), 0.50)
    assert tracker.update(scene(overlapped), 0.75) == []
    assert tracker.update(scene(overlapped), 1.50) == []
