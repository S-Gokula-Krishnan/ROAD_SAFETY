import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from roboflow_workflow import (
    RoboflowNotConfiguredError,
    RoboflowWorkflowError,
    run_vehicle_workflow,
)


class RoboflowWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.image = Path(self.temp.name) / "sample.jpg"
        self.image.write_bytes(b"test image placeholder")

    def tearDown(self):
        self.temp.cleanup()

    def test_parses_real_workflow_shape_and_drops_mask_points(self):
        client = Mock()
        client.run_workflow.return_value = [{"predictions": {
            "image": {"width": 640, "height": 480},
            "predictions": [{"class": "car", "class_id": 3,
                             "confidence": 0.48, "x": 340, "y": 194,
                             "width": 24, "height": 24, "points": [{"x": 1, "y": 2}]}],
        }}]
        result = run_vehicle_workflow(self.image, client=client)
        self.assertEqual(result["output_name"], "predictions")
        self.assertEqual(result["image"], {"width": 640, "height": 480})
        self.assertEqual(result["predictions"][0]["class"], "car")
        self.assertNotIn("points", result["predictions"][0])
        kwargs = client.run_workflow.call_args.kwargs
        self.assertEqual(kwargs["workspace_name"], "s-gokula-krishnan")
        self.assertEqual(kwargs["images"]["image"], str(self.image))

    def test_missing_key_has_clear_error(self):
        with self.assertRaises(RoboflowNotConfiguredError):
            run_vehicle_workflow(self.image, api_key="", client=None)

    def test_retries_then_returns_result(self):
        client = Mock()
        client.run_workflow.side_effect = [RuntimeError("temporary"), [{"predictions": {
            "image": {"width": 1, "height": 1}, "predictions": []}}]]
        delays = []
        result = run_vehicle_workflow(self.image, client=client, sleep=delays.append)
        self.assertEqual(result["predictions"], [])
        self.assertEqual(client.run_workflow.call_count, 2)
        self.assertEqual(delays, [0.5])

    def test_invalid_shape_is_not_retried(self):
        client = Mock()
        client.run_workflow.return_value = [{"other": {}}]
        with self.assertRaises(RoboflowWorkflowError):
            run_vehicle_workflow(self.image, client=client, sleep=lambda _: None)
        self.assertEqual(client.run_workflow.call_count, 1)


if __name__ == "__main__":
    unittest.main()
