import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from vision_visualization import annotate_predictions


class VisionVisualizationTests(unittest.TestCase):
    def test_confidence_floor_drops_low_score_boxes(self):
        frame = np.zeros((100, 100, 3), dtype=np.uint8)
        annotated, visible, collisions = annotate_predictions(frame, [
            {"class": "car", "confidence": 0.34, "box": [5, 5, 25, 25]},
            {"class": "truck", "confidence": 0.81, "box": [50, 50, 80, 80]},
        ], confidence_threshold=0.35)
        self.assertEqual(len(visible), 1)
        self.assertEqual(visible[0]["class"], "truck")
        self.assertEqual(collisions, [])
        self.assertEqual(annotated.shape, frame.shape)

    def test_overlapping_boxes_get_possible_collision_heuristic(self):
        frame = np.zeros((100, 100, 3), dtype=np.uint8)
        annotated, visible, collisions = annotate_predictions(frame, [
            {"class": "car", "confidence": 0.8, "box": [10, 10, 60, 60]},
            {"class": "truck", "confidence": 0.9, "box": [20, 20, 70, 70]},
        ])
        self.assertEqual(len(visible), 2)
        self.assertEqual(len(collisions), 1)
        self.assertEqual(collisions[0]["heuristic"], "possible collision")
        self.assertTrue(np.any(annotated[:, :, 2] > 0))


if __name__ == "__main__":
    unittest.main()
