"""Configuration loader tuned for a 4 GB VRAM local GPU stack."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path


@dataclass(frozen=True)
class AssistantConfig:
  """Runtime settings for Ollama, Faster-Whisper, Vision, and local TTS."""

  ollama_url: str = "http://127.0.0.1:11434"
  text_model: str = "qwen2.5:3b"
  vision_model: str = "moondream"
  stt_model: str = "base"
  stt_device: str = "cpu"
  stt_compute_type: str = "int8"
  tts_backend: str = "kokoro"
  tts_voice: str = "af_heart"
  voice_ref_wav: str = ""
  voice_clone_cmd: str = ""
  host: str = "127.0.0.1"
  port: int = 8765
  max_history_turns: int = 8
  ollama_timeout_sec: float = 25.0


def _read_dotenv_file(file_path: Path) -> dict[str, str]:
  if not file_path.exists():
    return {}
  values: dict[str, str] = {}
  for line in file_path.read_text(encoding="utf-8").splitlines():
    stripped = line.strip()
    if not stripped or stripped.startswith("#") or "=" not in stripped:
      continue
    key, raw_val = stripped.split("=", 1)
    key = key.strip()
    val = raw_val.strip()
    if len(val) >= 2 and val[0] == val[-1] and val[0] in {"'", '"'}:
      val = val[1:-1]
    if key and val:
      values[key] = val
  return values


def _parse_int(raw: str | None, default: int, minimum: int, maximum: int) -> int:
  if not raw:
    return default
  try:
    value = int(raw)
  except ValueError:
    return default
  return max(minimum, min(maximum, value))


def _parse_float(raw: str | None, default: float, minimum: float, maximum: float) -> float:
  if not raw:
    return default
  try:
    value = float(raw)
  except ValueError:
    return default
  return max(minimum, min(maximum, value))


def load_config(root_dir: Path | None = None, environ: dict[str, str] | None = None) -> AssistantConfig:
  """Load settings from .env/.env.local plus environment overrides."""
  base = root_dir or Path(__file__).resolve().parent.parent
  merged: dict[str, str] = {}
  for name in (".env", ".env.local"):
    merged.update(_read_dotenv_file(base / name))
  env_source = os.environ if environ is None else environ
  for k, v in env_source.items():
    if v:
      merged[k] = v

  defaults = AssistantConfig()
  return AssistantConfig(
      ollama_url=merged.get("OLLAMA_URL", defaults.ollama_url).rstrip("/"),
      text_model=merged.get("OLLAMA_MODEL") or merged.get("LLM_MODEL") or defaults.text_model,
      vision_model=merged.get("OLLAMA_VISION_MODEL")
      or merged.get("LLM_VISION_MODEL")
      or defaults.vision_model,
      stt_model=merged.get("STT_MODEL", defaults.stt_model),
      stt_device=merged.get("STT_DEVICE", defaults.stt_device),
      stt_compute_type=merged.get("STT_COMPUTE_TYPE", defaults.stt_compute_type),
      tts_backend=merged.get("TTS_BACKEND", defaults.tts_backend).lower(),
      tts_voice=merged.get("TTS_VOICE", defaults.tts_voice),
      voice_ref_wav=merged.get("VOICE_REF_WAV", defaults.voice_ref_wav),
      voice_clone_cmd=merged.get("VOICE_CLONE_CMD", defaults.voice_clone_cmd),
      host=merged.get("ASSISTANT_HOST", defaults.host),
      port=_parse_int(merged.get("ASSISTANT_PORT"), defaults.port, 1024, 65535),
      max_history_turns=_parse_int(merged.get("MAX_HISTORY_TURNS"), defaults.max_history_turns, 2, 20),
      ollama_timeout_sec=_parse_float(
          merged.get("OLLAMA_TIMEOUT_SEC"), defaults.ollama_timeout_sec, 3.0, 120.0
      ),
  )
