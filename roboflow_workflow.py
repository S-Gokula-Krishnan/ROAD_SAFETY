"""Image inference adapter for the published RoadGuard Roboflow Workflow."""

from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any

from inference_sdk import InferenceConfiguration, InferenceHTTPClient


API_URL = "https://serverless.roboflow.com"
WORKSPACE_NAME = "s-gokula-krishnan"
WORKFLOW_ID = (
    "my-first-project-y6n6n-1-yolo26n-seg-t1-"
    "vmy-first-project-y6n6n-1-yolo26n-seg-t1-logic"
)
MAX_ATTEMPTS = 3


class RoboflowWorkflowError(RuntimeError):
    """Base exception for workflow setup, request, and response errors."""


class RoboflowNotConfiguredError(RoboflowWorkflowError):
    """The local process does not have a Roboflow API key configured."""


class RoboflowResponseError(RoboflowWorkflowError):
    """Roboflow returned a response that does not match the saved workflow."""


def _new_client(api_key: str) -> InferenceHTTPClient:
    """Create the official SDK client with bearer-header authentication."""
    return InferenceHTTPClient(api_url=API_URL, api_key=api_key).configure(
        InferenceConfiguration(
            api_key_transport="header",
            workflow_run_retries_enabled=False,
        )
    )


def _compact_prediction(prediction: dict[str, Any]) -> dict[str, Any]:
    """Keep fields useful to the UI; omit segmentation polygon points."""
    fields = ("class", "class_id", "confidence", "x", "y", "width", "height")
    return {key: prediction[key] for key in fields if key in prediction}


def run_vehicle_workflow(
    image_path: str | Path,
    *,
    api_key: str | None = None,
    client: Any | None = None,
    sleep=time.sleep,
) -> dict[str, Any]:
    """Run the published image workflow and return compact predictions.

    The inference SDK used by this repository does not expose a request-timeout
    argument for ``run_workflow``. Network errors are retried twice with
    exponential backoff. The installed SDK does not expose a request timeout
    argument for this method.
    """
    key = api_key or os.environ.get("ROBOFLOW_API_KEY")
    if client is None and not key:
        raise RoboflowNotConfiguredError(
            "Set ROBOFLOW_API_KEY in the environment before running Roboflow inference."
        )
    if not Path(image_path).is_file():
        raise RoboflowWorkflowError(f"Image file does not exist: {image_path}")

    workflow_client = client or _new_client(key)
    last_error: Exception | None = None
    for attempt in range(MAX_ATTEMPTS):
        try:
            result = workflow_client.run_workflow(
                workspace_name=WORKSPACE_NAME,
                workflow_id=WORKFLOW_ID,
                images={"image": str(image_path)},
                use_cache=True,
            )
            if not isinstance(result, list) or len(result) != 1:
                raise RoboflowResponseError(
                    "Expected one result entry for the single uploaded image."
                )
            entry = result[0]
            if not isinstance(entry, dict) or not isinstance(entry.get("predictions"), dict):
                raise RoboflowResponseError(
                    "Workflow response is missing its declared 'predictions' output."
                )
            output = entry["predictions"]
            detections = output.get("predictions")
            image = output.get("image")
            if not isinstance(detections, list) or not isinstance(image, dict):
                raise RoboflowResponseError(
                    "Workflow 'predictions' output has an unexpected shape."
                )
            return {
                "output_name": "predictions",
                "image": {k: image[k] for k in ("width", "height") if k in image},
                "predictions": [
                    _compact_prediction(item)
                    for item in detections
                    if isinstance(item, dict)
                ],
            }
        except RoboflowResponseError:
            raise
        except Exception as exc:  # SDK wraps transport and API errors in its own types.
            last_error = exc
            if attempt + 1 < MAX_ATTEMPTS:
                sleep(0.5 * (2**attempt))
    raise RoboflowWorkflowError(
        f"Roboflow workflow failed after {MAX_ATTEMPTS} attempts: {last_error}"
    ) from last_error
