"""Local HTTP companion server and optional CLI loop for Nel-Tu."""

from __future__ import annotations

import argparse
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from typing import Any
import urllib.request

from .audio_utils import play_wav_bytes, record_wav_bytes
from .config import AssistantConfig, load_config
from .llm import OllamaCompanionClient
from .stt import LocalSpeechToText
from .tts import LocalVoiceSynthesizer
from .vision import capture_webcam_jpeg_base64, describe_image_base64

MAX_JSON_BYTES = 300_000
MAX_AUDIO_BYTES = 2_000_000


def probe_ollama_reachable(ollama_url: str) -> bool:
  """Check quickly whether local Ollama daemon is responding."""
  try:
    with urllib.request.urlopen(f"{ollama_url}/api/tags", timeout=1.5) as resp:
      return 200 <= resp.status < 300
  except Exception:
    return False


def _json_response(handler: BaseHTTPRequestHandler, status: int, payload: dict[str, Any]) -> None:
  raw = json.dumps(payload).encode("utf-8")
  handler.send_response(status)
  handler.send_header("Content-Type", "application/json; charset=utf-8")
  handler.send_header("Content-Length", str(len(raw)))
  handler.send_header("Access-Control-Allow-Origin", "*")
  handler.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
  handler.send_header("Access-Control-Allow-Headers", "Content-Type")
  handler.end_headers()
  handler.wfile.write(raw)


def _binary_response(
    handler: BaseHTTPRequestHandler, status: int, data: bytes, content_type: str
) -> None:
  handler.send_response(status)
  handler.send_header("Content-Type", content_type)
  handler.send_header("Content-Length", str(len(data)))
  handler.send_header("Access-Control-Allow-Origin", "*")
  handler.end_headers()
  handler.wfile.write(data)


def _read_body(handler: BaseHTTPRequestHandler, limit: int) -> bytes:
  length_hdr = handler.headers.get("Content-Length")
  if not length_hdr:
    return b""
  try:
    length = int(length_hdr)
  except ValueError as exc:
    raise ValueError("Invalid Content-Length header") from exc
  if length <= 0:
    return b""
  if length > limit:
    raise ValueError("Request body too large")
  return handler.rfile.read(length)


def _read_json(handler: BaseHTTPRequestHandler) -> dict[str, Any]:
  raw = _read_body(handler, MAX_JSON_BYTES)
  if not raw:
    return {}
  parsed = json.loads(raw.decode("utf-8"))
  if not isinstance(parsed, dict):
    raise ValueError("Expected JSON object")
  return parsed


def create_server(
    cfg: AssistantConfig,
    client: OllamaCompanionClient | None = None,
    stt: LocalSpeechToText | None = None,
    tts: LocalVoiceSynthesizer | None = None,
    host: str | None = None,
    port: int | None = None,
) -> ThreadingHTTPServer:
  """Create the local HTTP sidecar exposing /health, /chat, /vision, /stt, and /tts."""
  active_client = client or OllamaCompanionClient(cfg)
  active_stt = stt or LocalSpeechToText(cfg)
  active_tts = tts or LocalVoiceSynthesizer(cfg)

  class CompanionHandler(BaseHTTPRequestHandler):
    def log_message(self, _format: str, *_args: object) -> None:
      return

    def do_OPTIONS(self) -> None:
      self.send_response(204)
      self.send_header("Access-Control-Allow-Origin", "*")
      self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
      self.send_header("Access-Control-Allow-Headers", "Content-Type")
      self.end_headers()

    def do_GET(self) -> None:
      route = self.path.split("?", 1)[0]
      if route != "/health":
        _json_response(self, 404, {"error": "Not found"})
        return
      _json_response(
          self,
          200,
          {
              "status": "ok",
              "ollamaUrl": cfg.ollama_url,
              "textModel": cfg.text_model,
              "visionModel": cfg.vision_model,
              "ollamaReachable": probe_ollama_reachable(cfg.ollama_url),
              "sttAvailable": active_stt.is_available(),
              "ttsBackend": cfg.tts_backend,
              "ttsAvailable": active_tts.is_available(),
              "voiceCloneReady": active_tts.voice_clone_ready(),
          },
      )

    def do_POST(self) -> None:
      route = self.path.split("?", 1)[0]
      try:
        if route == "/chat":
          body = _read_json(self)
          result = active_client.reply(body)
          _json_response(self, 200, result)
          return

        if route == "/vision":
          body = _read_json(self)
          img = str(body.get("imageBase64") or "")
          desc = describe_image_base64(img, cfg, post_json=active_client._post_json)
          _json_response(self, 200, {"description": desc})
          return

        if route == "/stt":
          if not active_stt.is_available():
            _json_response(self, 503, {"error": "faster-whisper is not installed"})
            return
          content_type = (self.headers.get("Content-Type") or "").lower()
          if "application/json" in content_type:
            raw_json = _read_body(self, MAX_AUDIO_BYTES)
            obj = json.loads(raw_json.decode("utf-8"))
            audio_b64 = str(obj.get("audioBase64") or "")
            wav_bytes = base64.b64decode(audio_b64, validate=True)
          else:
            wav_bytes = _read_body(self, MAX_AUDIO_BYTES)
          res = active_stt.transcribe_wav_bytes(wav_bytes)
          _json_response(
              self,
              200,
              {"text": res.text, "language": res.language, "durationMs": res.duration_ms},
          )
          return

        if route == "/tts":
          if not active_tts.is_available():
            _json_response(self, 503, {"error": "Local TTS backend is not installed"})
            return
          body = _read_json(self)
          synth = active_tts.synthesize(
              str(body.get("text") or ""),
              emotion=str(body.get("emotion") or "Neutral"),
              voice=str(body["voice"]) if body.get("voice") else None,
          )
          _binary_response(self, 200, synth.wav_bytes, "audio/wav")
          return

        _json_response(self, 404, {"error": "Not found"})
      except ValueError as err:
        _json_response(self, 400, {"error": str(err)})
      except Exception as err:
        _json_response(self, 502, {"error": str(err)})

  return ThreadingHTTPServer((host or cfg.host, cfg.port if port is None else port), CompanionHandler)


def run_cli_loop(cfg: AssistantConfig) -> None:
  """Optional standalone terminal loop: mic or text -> vision -> Ollama -> voice playback."""
  client = OllamaCompanionClient(cfg)
  stt = LocalSpeechToText(cfg)
  tts = LocalVoiceSynthesizer(cfg)
  history: list[dict[str, str]] = []
  print(f"Nel-Tu local assistant ready (text={cfg.text_model}, vision={cfg.vision_model}).")
  while True:
    user_text = ""
    if stt.is_available():
      input("Press Enter to record 4s (or Ctrl+C to quit)...")
      wav = record_wav_bytes(seconds=4.0)
      if wav:
        user_text = stt.transcribe_wav_bytes(wav).text
    if not user_text:
      user_text = input("You: ").strip()
    if not user_text or user_text.lower() in {"exit", "quit"}:
      break
    frame_b64 = capture_webcam_jpeg_base64()
    res = client.reply({"text": user_text, "history": history, "imageBase64": frame_b64})
    say = res["plan"]["say"]
    print(f"Nel-Tu [{res['plan']['emotion']}]: {say}")
    history = [*history[-6:], {"role": "user", "text": user_text}, {"role": "assistant", "text": say}]
    if tts.is_available():
      wav_out = tts.synthesize(say, emotion=res["plan"]["emotion"]).wav_bytes
      play_wav_bytes(wav_out)


def main(argv: list[str] | None = None) -> int:
  parser = argparse.ArgumentParser(description="Nel-Tu Local Desktop Assistant Sidecar")
  parser.add_argument("--check", action="store_true", help="Print service readiness JSON and exit.")
  parser.add_argument("--cli", action="store_true", help="Run standalone terminal assistant loop.")
  args = parser.parse_args(argv)

  cfg = load_config(root_dir=Path(__file__).resolve().parent.parent)
  if args.check:
    stt = LocalSpeechToText(cfg)
    tts = LocalVoiceSynthesizer(cfg)
    print(
        json.dumps(
            {
                "textModel": cfg.text_model,
                "visionModel": cfg.vision_model,
                "ollamaReachable": probe_ollama_reachable(cfg.ollama_url),
                "sttAvailable": stt.is_available(),
                "ttsAvailable": tts.is_available(),
                "voiceCloneReady": tts.voice_clone_ready(),
            },
            indent=2,
        )
    )
    return 0

  if args.cli:
    run_cli_loop(cfg)
    return 0

  server = create_server(cfg)
  print(f"Nel-Tu local sidecar listening on http://{cfg.host}:{cfg.port}")
  try:
    server.serve_forever()
  except KeyboardInterrupt:
    pass
  finally:
    server.server_close()
  return 0


if __name__ == "__main__":
  raise SystemExit(main())
