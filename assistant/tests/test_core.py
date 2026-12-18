from __future__ import annotations

import tempfile
from pathlib import Path
import unittest

from assistant.config import load_config
from assistant.llm import OllamaCompanionClient
from assistant.prompts import build_proactive_prompt, build_system_prompt, normalize_action_plan
from assistant.vision import describe_image_base64, strip_data_uri


class TestCoreAssistant(unittest.TestCase):
  def test_config_loads_4gb_defaults_and_env_overrides(self) -> None:
    with tempfile.TemporaryDirectory() as tmp:
      root = Path(tmp)
      (root / ".env.local").write_text(
          'OLLAMA_MODEL="qwen3.5:9b"\nASSISTANT_PORT=9001\n',
          encoding="utf-8",
      )
      cfg = load_config(root_dir=root, environ={})
      self.assertEqual(cfg.text_model, "qwen3.5:9b")
      self.assertEqual(cfg.vision_model, "moondream")
      self.assertEqual(cfg.stt_device, "cpu")
      self.assertEqual(cfg.port, 9001)

  def test_prompts_and_action_plan_normalization(self) -> None:
    plan = normalize_action_plan(
        '```json\n{"say":"Hey there!","emotion":"happy","emotion_strength":2.0,"head_tilt":-3,"gaze":"down","gesture":"small_wave","mood_change":"happier"}\n```'
    )
    self.assertEqual(plan["emotion"], "Happy")
    self.assertEqual(plan["emotion_strength"], 1.0)
    self.assertEqual(plan["head_tilt"], -1.0)
    self.assertEqual(plan["gesture"], "small_wave")

    fallback = normalize_action_plan("Just plain text reply")
    self.assertEqual(fallback["say"], "Just plain text reply")
    self.assertEqual(fallback["emotion"], "Neutral")

    sys_prompt = build_system_prompt(
        {"mood": 0.2, "energy": 0.8, "affection": 0.6, "present": True, "expression": "Neutral"},
        vision_summary="User sits at desk holding a coffee mug.",
    )
    self.assertIn("holding a coffee mug", sys_prompt)

    proactive_prompt = build_proactive_prompt(
        {"eventType": "user_waved", "lastLines": ["Hey!"]},
        {"mood": 0.3, "energy": 0.8, "affection": 0.6, "userName": "Sam"},
    )
    self.assertIn("user_waved", proactive_prompt)
    self.assertIn("Sam", proactive_prompt)

  def test_two_stage_vision_then_llm_reply(self) -> None:
    cfg = load_config(root_dir=Path(tempfile.gettempdir()), environ={})
    calls: list[tuple[str, dict[str, object]]] = []

    def fake_post(url: str, payload: dict[str, object], _timeout: float) -> dict[str, object]:
      calls.append((url, payload))
      model = payload.get("model")
      if model == "moondream":
        return {"message": {"content": "User smiles and waves at the desk."}}
      return {
          "message": {
              "content": '{"say":"Nice smile! Waving right back.","emotion":"Happy","emotion_strength":0.9,"gaze":"user_face","head_tilt":0.2,"gesture":"small_wave","mood_change":"happier"}'
          }
      }

    clean = strip_data_uri("data:image/jpeg;base64,ZmFrZQ==")
    self.assertEqual(clean, "ZmFrZQ==")

    caption = describe_image_base64("data:image/jpeg;base64,ZmFrZQ==", cfg, post_json=fake_post)
    self.assertEqual(caption, "User smiles and waves at the desk.")

    client = OllamaCompanionClient(cfg, post_json=fake_post)
    res = client.reply({
        "text": "Do you see me?",
        "imageBase64": "data:image/jpeg;base64,ZmFrZQ==",
        "history": [{"role": "user", "text": f"msg {i}"} for i in range(12)],
        "context": {"mood": 0.1, "energy": 0.9, "affection": 0.5, "present": True},
    })

    self.assertEqual(res["source"], "local-sidecar")
    self.assertEqual(res["model"], "qwen2.5:3b")
    self.assertEqual(res["plan"]["emotion"], "Happy")
    main_payload = calls[-1][1]
    messages = main_payload["messages"]
    assert isinstance(messages, list)
    self.assertIn("User smiles and waves at the desk.", str(messages[0]["content"]))
    # System + 8 trimmed history + 1 user prompt = 10 messages.
    self.assertEqual(len(messages), 10)


if __name__ == "__main__":
  unittest.main()
