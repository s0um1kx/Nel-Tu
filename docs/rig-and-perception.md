# Rig specification and perception roadmap

This document describes the asset manifest, expression preset formats, and the gap between the current manual tester and real perception.

## 1. Layered rig manifest (`rig_manifest.json`)

The base asset pack in `companion_x5f_bust_x5f_rig/rig_layers/rig_manifest.json` defines a `1616x1584` shared canvas across all PNGs:

- Layer order: `01_back_hair`, `02_body`, `03_face`, `04_eyes`, `05_pupils`, `06_brows`, `07_mouth_closed`, `08_blink`, `09_front_hair`, `10_mask`.
- Mouth shapes: `mouth_closed`, `mouth_A`, `mouth_E`, `mouth_I`, `mouth_O`, `mouth_U` (show one at a time).
- Normalized pivots (`[x, y]`): `head` `[0.49, 0.62]`, `pupils` `[0.475, 0.595]`, `brows` `[0.46, 0.555]`, `mouth` `[0.497, 0.722]`, `front_hair` `[0.47, 0.45]`, `back_hair` `[0.55, 0.48]`, `mask` `[0.455, 0.3]`, `body` `[0.49, 0.98]`.
- Parameter bounds in the manifest:
  - `pupil_x_px`: `[-14, 14]`, `pupil_y_px`: `[-9, 9]`
  - `brow_y_px`: `[-16, 10]`, `brow_angle_deg`: `[-8, 8]`
  - `blink`: `[0, 1]`, `breath`: `[0, 1]`
  - `front_hair_sway_deg`: `[-2.2, 2.2]`, `back_hair_sway_deg`: `[-1.6, 1.6]`
  - `mask_bob_px`: `[-8, 8]`, `mask_tilt_deg`: `[-1.5, 1.5]`, `head_tilt_deg`: `[-3, 3]`

Note on viewer alignment: `App.tsx` in `Companion+Rig+Tester.tar.gz` uses an updated asset split (`00_base.png` + `hair_weight.png` + `05_iris_left.png` + `05_iris_right.png` + `06_brow.png` + SVG eyelids/blush) rather than animating all 10 layers from `rig_layers/` independently.

## 2. Expression presets across files

There are three `PRESETS` definitions in the repository, reflecting iterative tuning:

1. `companion_x5f_bust_x5f_rig/rig_layers/expression_presets.json` (identical to `expression_x5f_assets/expression_assets/expression_presets.json`): original rig-layer spec including `front_hair_angle_deg`, `mask_dy_px`, `mask_angle_deg`, `body_dy_px`, and `happy` using `eyelid: 0.92`, `mouth_shape: "A"`.
2. `assets/d35a548216b81f2b-expression_presets.json` (inside `Companion+Rig+Tester.tar.gz`): updated `happy` to `eyelid: 0.38`, `mouth_shape: "E"`, `mouth_scale: [1.18, 1.0]`, and tweaked `surprised` `pupil_scale` to `0.84` and `shy` `eyelid` to `0.52`.
3. `PRESETS` in `App.tsx`: runtime subset used by the WebGL/SVG viewer (`Neutral`, `Happy`, `Sleepy`, `Annoyed`, `Surprised`, `Shy`). Note that `tilt` is stored in `Preset` (`0`, `0.4`, `-0.3`, `-0.4`, `0.2`, `0.5`) while the base/body wrapper stays static in the current render.

## 3. Perception status and roadmap

### What does NOT exist yet

To keep project demos and docs accurate, none of the following are implemented in this repository:
- Webcam or camera capture, face detection, head-pose estimation, or camera-based eye gaze tracking.
- Multi-person detection or user proximity estimation.
- Microphone capture, voice activity detection (VAD), speech-to-text, or audio-driven lip-sync/viseme extraction (the `Talking` toggle in `App.tsx` cycles a fixed array `['A', 'E', 'I', 'O', 'U', 'A', 'closed']` every `130-170 ms`).
- Conversational agent loop or automatic expression selection.

### Trigger intent already documented in `expression_presets.json`

The `trigger` strings in `expression_presets.json` define the target perception events the rig is meant to react to once connected:

| Preset | Documented trigger text | Required future perception signal |
| --- | --- | --- |
| `happy` | "User returns, greeting, praise, good news." | User presence transition (absent to present), greeting/praise intent from speech or text |
| `sleepy` | "Long absence, late night, long silence, boredom turning into sleepiness." | Idle/silence timer, clock time, user absence state |
| `annoyed` | "Teasing, interruption, user ignoring her, playful complaint." | Barge-in / speech interruption, gaze-away / ignored prompt state, conversational tone |
| `surprised` | "Second person enters, sudden sound, unexpected compliment or news." | Face count increase (`>= 2`), sudden audio RMS spike, sentiment/novelty tag |
| `shy` | "Compliment, user leans close, affectionate or embarrassing moment." | Face bounding-box scale / proximity estimate, conversational sentiment |

Any future perception integration can map those signals into `App.tsx`'s existing state targets (`expression`, `followX`/`followY`, `mouth`, `talking`, `eyelid`) without changing the underlying WebGL weightmap or SVG eyelid renderer.
