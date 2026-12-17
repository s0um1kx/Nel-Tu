# Nel-Tu

Interactive 2D virtual companion built with React, TypeScript, WebGL weightmap deformation, and local MediaPipe browser perception.

## Current status

| Area | Status | What exists right now |
| --- | --- | --- |
| Companion-first stage | Implemented | Full-viewport stage with bottom quick-action dock, collapsible Rig Studio drawer, and floating Document Picture-in-Picture window |
| WebGL weightmap rig | Implemented | 48x48 triangle mesh (`WarpedBase.tsx`) driven by `hair_weight.png`, `chest_weight.png`, and `head_weight.png` on `00_base.png` |
| Eyes, brows, and mouths | Implemented | Saccade iris tracking, polygon-clipped gradient SVG `Eyelids`, cel-shaded SVG `Brows` with independent left/right tilt, and 6 pre-mounted mouth PNGs |
| Expressions and state | Implemented | `Neutral`, `Happy`, `Sleepy`, `Annoyed`, `Surprised`, and `Shy` presets blended via exponential smoothing with mood, energy, affection, and attention meters |
| Webcam perception | Implemented | Lazy `@mediapipe/tasks-vision` `FaceLandmarker` and optional `HandLandmarker` for face gaze, leave/return, proximity blush, second-person surprise, and bust wave reactions |
| Voice and LLM brain | Planned | `Talking` and `Listening` modes currently drive simulated viseme cycles and head nods without microphone STT, LLM, or TTS yet |

## Quick start

```bash
npm install
npm run dev
```

Run unit tests and production build:

```bash
npm test
npm run build
```

## Repository layout

- `src/App.tsx`: Companion view, bottom expression dock, camera and floating window controls, and collapsible `Rig Studio` drawer.
- `src/rig/`:
  - `types.ts`: Rig assets, presets, state shapes, and math helpers.
  - `WarpedBase.tsx`: WebGL 3-weightmap vertex shader renderer with `ownerDocument.defaultView` animation loop support for floating windows.
  - `FaceOverlays.tsx`: Polygon-clipped `Eyelids`, cel-shaded `Brows`, `Blush`, and pre-mounted `MouthStack`.
  - `CompanionStage.tsx`: Responsive stage wrapper shared by the main tab and floating Picture-in-Picture window.
  - `useCompanionSim.ts`: Core simulation loop for saccades, head springs, breathing, brain meters, and perception reactions.
- `src/perception/`:
  - `types.ts`: Perception events and `CameraState` discriminated union.
  - `useCameraFeed.ts`: Local `getUserMedia` permission and stream cleanup.
  - `faceMapper.ts` and `faceMapper.test.ts`: Pure landmark-to-gaze, absence debounce, return, and second-person logic.
  - `waveDetector.ts` and `waveDetector.test.ts`: Pure hand oscillation detector with cooldown.
  - `useFaceTracker.ts`: Lazy MediaPipe `FaceLandmarker` and `HandLandmarker` runner.
  - `useFloatingWindow.ts`: Document Picture-in-Picture and popup fallback host for always-on-top cross-tab viewing.

![Six expression presets in rig_v6_preview](rig_v6_preview.png)

![Tip-focused hair sway preview](hair_natural_preview.png)

## Documentation

- [Architecture overview](docs/architecture.md): Module boundaries, rendering stack, floating PiP window, and planned voice integration.
- [Weightmap and eye gaze](docs/weightmap-and-gaze.md): Shader math, face pin, saccades, eyelid clipping, and cel-shaded SVG brows.
- [Rig spec and perception roadmap](docs/rig-and-perception.md): Preset parameters, implemented camera events, and remaining voice/LLM milestones.
