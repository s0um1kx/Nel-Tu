# Rig specification and perception roadmap

This document covers the active rig parameters, implemented webcam perception events, and remaining voice/LLM milestones.

## 1. Active rig layers (`src/rig/`)

The character canvas uses a shared `1616x1584` coordinate space across `src/assets/rig/` PNGs and SVG overlays:

- Base mesh (`WarpedBase.tsx`): `00_base.png` deformed by `hair_weight.png`, `chest_weight.png`, and `head_weight.png`.
- Irises: `05_iris_left.png` and `05_iris_right.png` translated independently around each eye origin (`37.25% 60.73%` and `57.55% 58.08%`).
- Eyelids (`FaceOverlays.tsx`): Gradient SVG lids clipped to `eyeClipL` and `eyeClipR` polygons.
- Eyebrows (`FaceOverlays.tsx`): Tapered cel-shaded SVG brows (`Brows`) with independent `browLeftRotate` and `browRightRotate`. The left brow is clipped below the skull mask teeth (`browClipL`).
- Mouths (`FaceOverlays.tsx`): All 6 PNGs (`07_mouth_closed.png`, `A`, `E`, `I`, `O`, `U`) remain mounted in `MouthStack` and switch via `opacity` to prevent lip-sync flicker.

## 2. Implemented expression presets (`src/rig/types.ts`)

| Preset | Eyelid | Mouth | Left / Right Brow Tilt | Intended Trigger |
| --- | --- | --- | --- | --- |
| `Neutral` | `0.00` | `closed` | `0 / 0` | Resting state |
| `Happy` | `0.06` | `A` | `-4 / +4` | Greeting, return, praise |
| `Sleepy` | `0.72` | `O` | `+3 / -3` | Long absence or silence |
| `Annoyed` | `0.38` | `I` | `+9 / -9` | Teasing or interruption |
| `Surprised` | `0.00` | `O` | `-4 / +4` | Second person or sudden move |
| `Shy` | `0.38` | `U` | `-8 / +8` | Leaning close or compliment |

## 3. Perception status

### Implemented in browser (`src/perception/`)

- Local webcam permission (`useCameraFeed.ts`) with mirrored thumbnail and explicit `Local only` indicator.
- Lazy `@mediapipe/tasks-vision` `FaceLandmarker` (`numFaces: 2`) detecting mirrored face gaze, `user_present`, 700 ms debounced `user_left`, `user_returned`, `second_person`, and proximity blush when leaning close.
- Optional lazy `HandLandmarker` detecting side-to-side hand waves (`waveDetector.ts`) and triggering a bust-appropriate reaction with a playful head tilt, smile, brow lift, and blink.

### Not implemented yet

- Microphone capture, voice activity detection, speech-to-text, and audio-driven visemes (`Talking` mode still cycles a fixed mouth sequence on a timer).
- Conversational LLM action planner and persistent long-term user memory.
