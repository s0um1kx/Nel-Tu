"""WAV container helpers and optional sounddevice microphone/speaker wrappers."""

from __future__ import annotations

import io
import wave


def pcm16_to_wav_bytes(pcm_bytes: bytes, sample_rate: int = 16000, channels: int = 1) -> bytes:
  """Wrap raw signed 16-bit PCM frames into a standard RIFF WAVE byte string."""
  buf = io.BytesIO()
  with wave.open(buf, "wb") as wf:
    wf.setnchannels(channels)
    wf.setsampwidth(2)
    wf.setframerate(sample_rate)
    wf.writeframes(pcm_bytes)
  return buf.getvalue()


def float32_samples_to_wav_bytes(samples: list[float] | tuple[float, ...] | object, sample_rate: int = 24000) -> bytes:
  """Convert normalized -1..1 float samples into 16-bit mono WAV bytes."""
  try:
    import numpy as np  # type: ignore[import-not-found]

    arr = np.asarray(samples, dtype=np.float32)
    clipped = np.clip(arr, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16).tobytes()
    return pcm16_to_wav_bytes(pcm, sample_rate=sample_rate, channels=1)
  except ImportError:
    import array

    pcm_arr = array.array("h")
    for s in samples:  # type: ignore[union-attr]
      clamped = max(-1.0, min(1.0, float(s)))
      pcm_arr.append(int(clamped * 32767.0))
    return pcm16_to_wav_bytes(pcm_arr.tobytes(), sample_rate=sample_rate, channels=1)


def read_wav_info(wav_bytes: bytes) -> dict[str, int]:
  """Return channels, sample_rate, sample_width, and duration_ms for a WAV buffer."""
  with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
    frames = wf.getnframes()
    rate = wf.getframerate()
    duration_ms = round((frames / max(1, rate)) * 1000)
    return {
        "channels": wf.getnchannels(),
        "sampleRate": rate,
        "sampleWidth": wf.getsampwidth(),
        "frames": frames,
        "durationMs": duration_ms,
    }


def record_wav_bytes(seconds: float = 4.0, sample_rate: int = 16000) -> bytes | None:
  """Record fixed-duration mono audio when sounddevice is installed."""
  try:
    import numpy as np  # type: ignore[import-not-found]
    import sounddevice as sd  # type: ignore[import-not-found]
  except ImportError:
    return None

  total_frames = max(1, int(seconds * sample_rate))
  recording = sd.rec(total_frames, samplerate=sample_rate, channels=1, dtype="int16")
  sd.wait()
  pcm = np.asarray(recording, dtype=np.int16).tobytes()
  return pcm16_to_wav_bytes(pcm, sample_rate=sample_rate, channels=1)


def play_wav_bytes(wav_bytes: bytes) -> bool:
  """Play mono or stereo WAV bytes via sounddevice if installed."""
  try:
    import numpy as np  # type: ignore[import-not-found]
    import sounddevice as sd  # type: ignore[import-not-found]
  except ImportError:
    return False

  with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
    rate = wf.getframerate()
    channels = wf.getnchannels()
    raw = wf.readframes(wf.getnframes())
  samples = np.frombuffer(raw, dtype=np.int16)
  if channels > 1:
    samples = samples.reshape(-1, channels)
  sd.play(samples, samplerate=rate)
  sd.wait()
  return True
