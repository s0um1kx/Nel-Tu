# Nel-Tu Local Desktop Companion Backend

100% offline local assistant pipeline designed to power the Nel-Tu 2D companion UI without cloud API keys.

## Defaults for 4 GB VRAM GPUs such as GTX 1650

- Main LLM: `qwen2.5:3b` via Ollama
- Webcam Vision: `moondream` via Ollama
- Speech-to-Text: `faster-whisper` `base` on CPU `int8`
- Text-to-Speech: `kokoro` or cloned-voice backend on CPU

If you later move to an 8 to 24 GB VRAM GPU, set `OLLAMA_MODEL=qwen3.5:9b` or `qwen3.8:27b` and `OLLAMA_VISION_MODEL=qwen3-vl:8b` in `.env.local`.

## Setup

1. Install Ollama from `https://ollama.com` and pull your models:
   ```powershell
   ollama pull qwen2.5:3b
   ollama pull moondream
   ```
2. Install optional local Python voice packages:
   ```powershell
   pip install -r assistant/requirements.txt
   ```
3. Run unit tests:
   ```powershell
   python -m unittest discover -s assistant/tests
   ```
