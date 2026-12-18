"""Local webcam vision summarization using Ollama multimodal models."""

from __future__ import annotations

import base64
import json
from typing import Any, Callable
import urllib.request

from .config import AssistantConfig
from .prompts import VISION_DESCRIBE_PROMPT

PostJsonFn = Callable[[str, dict[str, Any], float], dict[str, Any]]


def default_post_json(url: str, payload: dict[str, Any], timeout_sec: float) -> dict[str, Any]:
  """Send a JSON POST request using stdlib urllib without external dependencies."""
  body = json.dumps(payload).encode("utf-8")
  req = urllib.request.Request(
      url,
      data=body,
      headers={"Content-Type": "application/json"},
      method="POST",
  )
  with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
    return json.loads(resp.read().decode("utf-8"))


def strip_data_uri(image_base64: str) -> str:
  """Strip optional JPEG/PNG data URI prefix and whitespace."""
  cleaned = image_base64.strip()
  if "," in cleaned and cleaned.lower().startswith("data:image/"):
    cleaned = cleaned.split(",", 1)[1].strip()
  return cleaned


def describe_image_base64(
    image_base64: str,
    cfg: AssistantConfig,
    post_json: PostJsonFn | None = None,
) -> str:
  """Return a concise 1 to 2 sentence factual description of a webcam frame."""
  cleaned = strip_data_uri(image_base64)
  if not cleaned:
    return ""

  sender = post_json or default_post_json
  payload = {
      "model": cfg.vision_model,
      "stream": False,
      "messages": [
          {
              "role": "user",
              "content": VISION_DESCRIBE_PROMPT,
              "images": [cleaned],
          }
      ],
  }
  try:
    data = sender(f"{cfg.ollama_url}/api/chat", payload, cfg.ollama_timeout_sec)
  except Exception:
    return ""

  message = data.get("message")
  if not isinstance(message, dict):
    return ""
  content = message.get("content")
  return content.strip()[:260] if isinstance(content, str) else ""


def capture_webcam_jpeg_base64(device_index: int = 0) -> str | None:
  """Capture one JPEG frame via OpenCV if installed locally for standalone CLI usage."""
  try:
    import cv2  # type: ignore[import-not-found]
  except ImportError:
    return None

  cap = cv2.VideoCapture(device_index)
  try:
    if not cap.isOpened():
      return None
    ok, frame = cap.read()
    if not ok:
      return None
    encoded_ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    if not encoded_ok:
      return None
    return base64.b64encode(buf.tobytes()).decode("ascii")
  finally:
    cap.release()
