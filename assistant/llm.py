"""Local Ollama conversation client with two-stage vision and sliding history."""

from __future__ import annotations

from typing import Any

from .config import AssistantConfig
from .prompts import build_proactive_prompt, build_system_prompt, normalize_action_plan
from .vision import PostJsonFn, default_post_json, describe_image_base64, strip_data_uri


class OllamaCompanionClient:
  """Runs local Ollama inference cleanly within 4 GB VRAM limits."""

  def __init__(self, cfg: AssistantConfig, post_json: PostJsonFn | None = None) -> None:
    self.cfg = cfg
    self._post_json = post_json or default_post_json

  def reply(self, req: dict[str, Any]) -> dict[str, Any]:
    """Generate a structured ActionPlan response from Ollama."""
    text = str(req.get("text") or "").strip()
    if not text:
      raise ValueError("Expected non-empty text message")

    context = req.get("context") if isinstance(req.get("context"), dict) else {}
    proactive = req.get("proactive") if isinstance(req.get("proactive"), dict) else None
    raw_history = req.get("history") if isinstance(req.get("history"), list) else []
    history = self._trim_history(raw_history)

    raw_image = req.get("imageBase64")
    image_b64 = strip_data_uri(raw_image) if isinstance(raw_image, str) and not proactive else ""

    vision_summary = ""
    attach_image_to_main = False
    if image_b64:
      if self.cfg.vision_model != self.cfg.text_model:
        vision_summary = describe_image_base64(image_b64, self.cfg, post_json=self._post_json)
      else:
        attach_image_to_main = True

    system_prompt = (
        build_proactive_prompt(proactive, context)
        if proactive
        else build_system_prompt(context, vision_summary=vision_summary)
    )

    user_message: dict[str, Any] = {"role": "user", "content": text[:600]}
    if attach_image_to_main and image_b64:
      user_message["images"] = [image_b64]

    payload = {
        "model": self.cfg.text_model,
        "stream": False,
        "format": "json",
        "messages": [
            {"role": "system", "content": system_prompt},
            *history,
            user_message,
        ],
    }
    data = self._post_json(
        f"{self.cfg.ollama_url}/api/chat", payload, self.cfg.ollama_timeout_sec
    )
    msg = data.get("message") if isinstance(data.get("message"), dict) else {}
    content = str(msg.get("content") or "")
    return {
        "source": "local-sidecar",
        "model": self.cfg.text_model,
        "plan": normalize_action_plan(content),
    }

  def _trim_history(self, raw_history: list[Any]) -> list[dict[str, str]]:
    turns: list[dict[str, str]] = []
    limit = max(2, self.cfg.max_history_turns)
    for item in raw_history[-limit:]:
      if not isinstance(item, dict):
        continue
      role = item.get("role")
      content = item.get("text") if "text" in item else item.get("content")
      if role in ("user", "assistant") and isinstance(content, str) and content.strip():
        turns.append({"role": role, "content": content.strip()[:400]})
    return turns
