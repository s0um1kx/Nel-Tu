from __future__ import annotations

import base64
import json
import threading
import unittest
import urllib.request

from assistant.audio_utils import pcm16_to_wav_bytes, read_wav_info
from assistant.config import AssistantConfig
from assistant.llm import OllamaCompanionClient
from assistant.main import create_server
from assistant.stt import LocalSpeechToText
from assistant.tts import LocalVoiceSynthesizer


class TestLocalAssistantServer(unittest.TestCase):
  def test_wav_helpers_and_stt_tts_wrappers(self) -> None:
    # 0.5s of 16 kHz mono PCM16 silence = 16000 bytes
    pcm = b"\x00\x00" * 8000
    wav = pcm16_to_wav_bytes(pcm, sample_rate=16000, channels=1)
    info = read_wav_info(wav)
    self.assertEqual(info["channels"], 1)
    self.assertEqual(info["sampleRate"], 16000)
    self.assertEqual(info["durationMs"], 500)

    cfg = AssistantConfig()
    stt = LocalSpeechToText(cfg, backend_fn=lambda _path: ("hello nel-tu", "en"))
    self.assertTrue(stt.is_available())
    tx = stt.transcribe_wav_bytes(wav)
    self.assertEqual(tx.text, "hello nel-tu")
    self.assertEqual(tx.language, "en")
    self.assertEqual(tx.duration_ms, 500)

    tts = LocalVoiceSynthesizer(cfg, backend_fn=lambda text, _voice: (wav, 16000))
    self.assertTrue(tts.is_available())
    synth = tts.synthesize("Hi!", emotion="Happy")
    self.assertEqual(synth.wav_bytes[:4], b"RIFF")

  def test_http_server_routes_end_to_end(self) -> None:
    cfg = AssistantConfig(port=0)
    wav = pcm16_to_wav_bytes(b"\x00\x00" * 1600, sample_rate=16000)

    def fake_ollama(_url: str, _payload: dict[str, object], _timeout: float) -> dict[str, object]:
      return {
          "message": {
              "content": '{"say":"Heard you loud and clear!","emotion":"Happy","emotion_strength":0.9,"gaze":"user_face","head_tilt":0.1,"gesture":"nod","mood_change":"happier"}'
          }
      }

    client = OllamaCompanionClient(cfg, post_json=fake_ollama)
    stt = LocalSpeechToText(cfg, backend_fn=lambda _path: ("test phrase", "en"))
    tts = LocalVoiceSynthesizer(cfg, backend_fn=lambda _text, _voice: (wav, 16000))

    server = create_server(cfg, client=client, stt=stt, tts=tts, host="127.0.0.1", port=0)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
      with urllib.request.urlopen(f"http://127.0.0.1:{port}/health") as r:
        health = json.loads(r.read().decode("utf-8"))
        self.assertEqual(health["status"], "ok")
        self.assertTrue(health["sttAvailable"])
        self.assertTrue(health["ttsAvailable"])

      req_chat = urllib.request.Request(
          f"http://127.0.0.1:{port}/chat",
          data=json.dumps({"text": "Hello", "context": {"present": True}}).encode("utf-8"),
          headers={"Content-Type": "application/json"},
          method="POST",
      )
      with urllib.request.urlopen(req_chat) as r:
        chat_res = json.loads(r.read().decode("utf-8"))
        self.assertEqual(chat_res["source"], "local-sidecar")
        self.assertEqual(chat_res["plan"]["say"], "Heard you loud and clear!")

      req_stt = urllib.request.Request(
          f"http://127.0.0.1:{port}/stt",
          data=json.dumps({"audioBase64": base64.b64encode(wav).decode("ascii")}).encode("utf-8"),
          headers={"Content-Type": "application/json"},
          method="POST",
      )
      with urllib.request.urlopen(req_stt) as r:
        stt_res = json.loads(r.read().decode("utf-8"))
        self.assertEqual(stt_res["text"], "test phrase")

      req_tts = urllib.request.Request(
          f"http://127.0.0.1:{port}/tts",
          data=json.dumps({"text": "Hi!", "emotion": "Happy"}).encode("utf-8"),
          headers={"Content-Type": "application/json"},
          method="POST",
      )
      with urllib.request.urlopen(req_tts) as r:
        self.assertEqual(r.headers.get("Content-Type"), "audio/wav")
        self.assertEqual(r.read()[:4], b"RIFF")
    finally:
      server.shutdown()
      server.server_close()


if __name__ == "__main__":
  unittest.main()
