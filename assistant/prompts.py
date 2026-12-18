"""Companion system prompts and ActionPlan validation for local LLMs."""

from __future__ import annotations

import json
import re
from typing import Any

VALID_EMOTIONS = ("Neutral", "Happy", "Sleepy", "Annoyed", "Surprised", "Shy")
VALID_GAZE = {"user_face", "away", "down"}
VALID_GESTURE = {"none", "nod", "small_wave"}
VALID_MOOD = {"none", "happier", "annoyed", "shy"}

VISION_DESCRIBE_PROMPT = (
    "Describe what the person on webcam is doing, their facial expression, posture, "
    "and nearby objects in 1 to 2 short factual sentences. Keep it concise."
)


def _clamp(value: float, low: float, high: float) -> float:
  return max(low, min(high, value))


def _normalize_emotion(raw: Any) -> str:
  if not isinstance(raw, str):
    return "Neutral"
  lowered = raw.strip().lower()
  for name in VALID_EMOTIONS:
    if name.lower() == lowered:
      return name
  return "Neutral"


def _extract_json_object(raw: str) -> dict[str, Any] | None:
  text = raw.strip()
  fenced = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text, re.IGNORECASE)
  candidate = fenced.group(1) if fenced else text
  try:
    parsed = json.loads(candidate)
    return parsed if isinstance(parsed, dict) else None
  except json.JSONDecodeError:
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start < 0 or end <= start:
      return None
    try:
      parsed = json.loads(candidate[start : end + 1])
      return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
      return None


def build_system_prompt(context: dict[str, Any], vision_summary: str = "") -> str:
  """Build the companion JSON prompt incorporating local webcam context and memory."""
  mood = float(context.get("mood", 0.0))
  energy = float(context.get("energy", 0.75))
  affection = float(context.get("affection", 0.3))
  present = bool(context.get("present", True))
  expression = str(context.get("expression", "Neutral"))
  events = ", ".join(str(x) for x in list(context.get("recentEvents", []))[:4]) or "none"
  memory_summary = str(context.get("memorySummary") or "").strip()

  if vision_summary:
    vision_rule = (
        "Your local webcam eye sees the user right now. "
        f"Live webcam description: {vision_summary} "
        "Reply naturally in character about what you see without saying you lack camera access."
    )
  elif context.get("cameraActive"):
    vision_rule = (
        f"Your webcam is ON (face_visible={present}, distance={context.get('distance', 'Medium')}, "
        f"second_person={bool(context.get('secondPerson', False))})."
    )
  else:
    vision_rule = "Your webcam is OFF. If asked to look, playfully suggest turning on Camera."

  lines = [
      "You are Nel-Tu, an original, warm, lightly teasing 2D virtual companion on the user screen.",
      "Keep 'say' natural for spoken voice: 1 to 2 short sentences, no markdown, no stage directions, no emojis.",
      vision_rule,
      f"Current state: mood={mood:.2f}, energy={round(energy * 100)}%, affection={round(affection * 100)}%, user_present={present}, current_expression={expression}, recent_events=[{events}].",
  ]
  if memory_summary:
    lines.append(f"Remembered context:\n{memory_summary}")
  lines.extend([
      "Reply ONLY with valid JSON using these exact keys:",
      '{"say":"string","emotion":"Neutral|Happy|Sleepy|Annoyed|Surprised|Shy","emotion_strength":0.0-1.0,"gaze":"user_face|away|down","head_tilt":-1.0-1.0,"gesture":"none|nod|small_wave","mood_change":"none|happier|annoyed|shy"}',
  ])
  return "\n".join(lines)


def build_proactive_prompt(proactive: dict[str, Any], context: dict[str, Any]) -> str:
  """Build a short non-repeating prompt for proactive presence speech."""
  event_type = str(proactive.get("eventType", "long_silence"))
  last_lines = [str(line) for line in list(proactive.get("lastLines", []))[-4:]]
  avoid = " | ".join(last_lines) or "none"
  away_min = round(float(proactive.get("absenceDurationMs") or 0) / 60000)
  time_of_day = str(proactive.get("timeOfDay") or "").strip()
  mood = float(context.get("mood", 0.0))
  energy = float(context.get("energy", 0.75))
  affection = float(context.get("affection", 0.3))
  user_name = str(context.get("userName") or "unknown")
  memory_summary = str(context.get("memorySummary") or "").strip()

  trigger_note = f"Trigger event: {event_type}"
  if away_min >= 1:
    trigger_note += f" (away ~{away_min} minutes)"
  if time_of_day:
    trigger_note += f", time={time_of_day}"

  lines = [
      "You are Nel-Tu, a close virtual companion on a video call, not an assistant.",
      "Keep proactive speech warm and brief: 1 to 2 short sentences maximum, no markdown or emojis.",
      'Never say "I detect", "your face", "emotion score", or "As an AI".',
      trigger_note,
      f"Brain state: mood={mood:.2f}, energy={round(energy * 100)}%, affection={round(affection * 100)}%, user_name={user_name}.",
  ]
  if memory_summary:
    lines.append(f"Remembered context:\n{memory_summary}")
  lines.extend([
      f"Recent spoken lines to avoid repeating: {avoid}.",
      "Reply ONLY with valid JSON using these exact keys:",
      '{"say":"string","emotion":"Neutral|Happy|Sleepy|Annoyed|Surprised|Shy","emotion_strength":0.0-1.0,"gaze":"user_face|away|down","head_tilt":-1.0-1.0,"gesture":"none|nod|small_wave","mood_change":"none|happier|annoyed|shy"}',
  ])
  return "\n".join(lines)


def normalize_action_plan(raw: str) -> dict[str, Any]:
  """Parse and clamp LLM output into the rig's snake_case JSON shape."""
  obj = _extract_json_object(raw)
  if obj is None:
    plain = re.sub(r"```[\s\S]*?```", "", raw).strip()
    say = plain[:220] if plain else "Hmm? I am listening."
    return {
        "say": say,
        "emotion": "Neutral",
        "emotion_strength": 0.6,
        "gaze": "user_face",
        "head_tilt": 0.0,
        "gesture": "nod",
        "mood_change": "none",
    }

  say_raw = obj.get("say")
  say = say_raw.strip()[:260] if isinstance(say_raw, str) and say_raw.strip() else "Got it."
  emotion = _normalize_emotion(obj.get("emotion"))

  raw_strength = obj.get("emotion_strength", obj.get("emotionStrength", 0.75))
  strength = float(raw_strength) if isinstance(raw_strength, (int, float)) else 0.75

  raw_tilt = obj.get("head_tilt", obj.get("headTilt", 0.0))
  tilt = float(raw_tilt) if isinstance(raw_tilt, (int, float)) else 0.0

  raw_gaze = obj.get("gaze")
  gaze = raw_gaze if isinstance(raw_gaze, str) and raw_gaze in VALID_GAZE else "user_face"

  raw_gesture = obj.get("gesture")
  gesture = raw_gesture if isinstance(raw_gesture, str) and raw_gesture in VALID_GESTURE else "none"

  raw_mood = obj.get("mood_change", obj.get("moodChange", "none"))
  mood_change = raw_mood if isinstance(raw_mood, str) and raw_mood in VALID_MOOD else "none"

  return {
      "say": say,
      "emotion": emotion,
      "emotion_strength": _clamp(strength, 0.0, 1.0),
      "gaze": gaze,
      "head_tilt": _clamp(tilt, -1.0, 1.0),
      "gesture": gesture,
      "mood_change": mood_change,
  }
