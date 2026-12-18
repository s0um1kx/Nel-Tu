"""CPU-friendly Speech-to-Text wrapper using Faster-Whisper."""

from __future__ import annotations

from dataclasses import dataclass
import importlib.util
import os
import tempfile
from typing import Callable

from .audio_utils import read_wav_info
from .config import AssistantConfig


@dataclass(frozen=True)
class TranscriptionResult:
  text: str
  language: str
  duration_ms: int


BackendTranscribeFn = Callable[[str], tuple[str, str]]


class LocalSpeechToText:
  """Lazily initializes Faster-Whisper on CPU int8 so 4 GB VRAM stays free for LLMs."""

  def __init__(
      self,
      cfg: AssistantConfig,
      backend_fn: BackendTranscribeFn | None = None,
  ) -> None:
    self.cfg = cfg
    self._backend_fn = backend_fn
    self._model: object | None = None

  def is_available(self) -> bool:
    if self._backend_fn is not None:
      return True
    return importlib.util.find_spec("faster_whisper") is not None

  def _ensure_backend(self) -> BackendTranscribeFn:
    if self._backend_fn is not None:
      return self._backend_fn

    if self._model is None:
      from faster_whisper import WhisperModel  # type: ignore[import-not-found]

      self._model = WhisperModel(
          self.cfg.stt_model,
          device=self.cfg.stt_device,
          compute_type=self.cfg.stt_compute_type,
      )

    model = self._model

    def _run(wav_path: str) -> tuple[str, str]:
      segments, info = model.transcribe(wav_path, beam_size=1, vad_filter=True)  # type: ignore[attr-defined]
      text = " ".join(str(seg.text).strip() for seg in segments if str(seg.text).strip())
      lang = str(getattr(info, "language", "en") or "en")
      return text.strip(), lang

    return _run

  def transcribe_wav_bytes(self, wav_bytes: bytes) -> TranscriptionResult:
    """Transcribe a mono/stereo RIFF WAV byte buffer into text."""
    if not wav_bytes:
      raise ValueError("Empty WAV buffer")

    info = read_wav_info(wav_bytes)
    transcribe_fn = self._ensure_backend()

    fd, tmp_path = tempfile.mkstemp(suffix=".wav", prefix="neltu-stt-")
    os.close(fd)
    try:
      with open(tmp_path, "wb") as f:
        f.write(wav_bytes)
      text, language = transcribe_fn(tmp_path)
      return TranscriptionResult(
          text=text,
          language=language,
          duration_ms=info["durationMs"],
      )
    finally:
      if os.path.exists(tmp_path):
        os.remove(tmp_path)
