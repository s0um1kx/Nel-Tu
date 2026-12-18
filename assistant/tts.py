"""Local Text-to-Speech wrapper supporting Kokoro CPU or voice-clone hooks."""

from __future__ import annotations

from dataclasses import dataclass
import importlib.util
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
from typing import Callable

from .audio_utils import float32_samples_to_wav_bytes
from .config import AssistantConfig


@dataclass(frozen=True)
class SynthesisResult:
  wav_bytes: bytes
  backend: str
  sample_rate: int


BackendSynthFn = Callable[[str, str], tuple[bytes, int]]


class LocalVoiceSynthesizer:
  """Synthesizes speech locally using Kokoro or a configured Qwen3-TTS/CosyVoice hook."""

  def __init__(
      self,
      cfg: AssistantConfig,
      backend_fn: BackendSynthFn | None = None,
  ) -> None:
    self.cfg = cfg
    self._backend_fn = backend_fn
    self._kokoro_pipeline: object | None = None

  def is_available(self) -> bool:
    if self._backend_fn is not None:
      return True
    if self.cfg.voice_clone_cmd:
      return True
    return importlib.util.find_spec("kokoro") is not None

  def voice_clone_ready(self) -> bool:
    return bool(
        self.cfg.voice_clone_cmd
        and self.cfg.voice_ref_wav
        and Path(self.cfg.voice_ref_wav).is_file()
    )

  def synthesize(self, text: str, emotion: str = "Neutral", voice: str | None = None) -> SynthesisResult:
    """Render clean spoken text into WAV bytes."""
    clean = text.strip()[:400]
    if not clean:
      raise ValueError("Expected non-empty speech text")

    active_voice = voice or self.cfg.tts_voice
    if self._backend_fn is not None:
      wav_bytes, rate = self._backend_fn(clean, active_voice)
      return SynthesisResult(wav_bytes=wav_bytes, backend="custom", sample_rate=rate)

    if self.cfg.voice_clone_cmd:
      wav_bytes = self._run_voice_clone_hook(clean, emotion)
      return SynthesisResult(wav_bytes=wav_bytes, backend="voice-clone", sample_rate=24000)

    wav_bytes = self._run_kokoro(clean, active_voice)
    return SynthesisResult(wav_bytes=wav_bytes, backend="kokoro", sample_rate=24000)

  def _run_kokoro(self, text: str, voice: str) -> bytes:
    from kokoro import KPipeline  # type: ignore[import-not-found]

    if self._kokoro_pipeline is None:
      self._kokoro_pipeline = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")

    chunks: list[float] = []
    for _gs, _ps, audio in self._kokoro_pipeline(text, voice=voice, speed=1.0):  # type: ignore[misc]
      if audio is not None:
        chunks.extend(audio.tolist() if hasattr(audio, "tolist") else list(audio))
    if not chunks:
      raise RuntimeError("Kokoro produced empty audio")
    return float32_samples_to_wav_bytes(chunks, sample_rate=24000)

  def _run_voice_clone_hook(self, text: str, emotion: str) -> bytes:
    fd_txt, txt_path = tempfile.mkstemp(suffix=".txt", prefix="neltu-tts-txt-")
    fd_wav, wav_path = tempfile.mkstemp(suffix=".wav", prefix="neltu-tts-out-")
    os.close(fd_txt)
    os.close(fd_wav)
    try:
      Path(txt_path).write_text(text, encoding="utf-8")
      tokens = shlex.split(self.cfg.voice_clone_cmd, posix=False)
      argv = [
          tok.format(
              text_file=txt_path,
              out_wav=wav_path,
              ref_wav=self.cfg.voice_ref_wav,
              emotion=emotion,
          )
          for tok in tokens
      ]
      completed = subprocess.run(argv, capture_output=True, text=True, timeout=45, check=False)
      if completed.returncode != 0 or not Path(wav_path).exists():
        raise RuntimeError(f"Voice clone command failed ({completed.returncode})")
      data = Path(wav_path).read_bytes()
      if not data:
        raise RuntimeError("Voice clone command wrote empty WAV")
      return data
    finally:
      for path_str in (txt_path, wav_path):
        if os.path.exists(path_str):
          os.remove(path_str)
