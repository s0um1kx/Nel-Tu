# Architecture overview

Nel-Tu is a standalone React, TypeScript, and WebGL application organized around three boundaries: perception, simulation state, and layered stage rendering.

## Module layout

1. `src/perception/`: Browser webcam capture (`useCameraFeed.ts`), lazy MediaPipe inference (`useFaceTracker.ts`), pure event mappers (`faceMapper.ts`, `waveDetector.ts`), and floating window hosting (`useFloatingWindow.ts`).
2. `src/rig/useCompanionSim.ts`: Pure `requestAnimationFrame` simulation managing preset blending, gaze saccades, head tilt spring physics, breathing, brain meters, and perception reaction hooks.
3. `src/rig/CompanionStage.tsx`, `WarpedBase.tsx`, `FaceOverlays.tsx`: Shared rendering pipeline used both inline on the main page and inside the floating Document Picture-in-Picture portal.

## Runtime loop

```text
Inputs (pointermove, optional webcam FaceLandmarker/HandLandmarker, UI controls)
   |
   v
useCompanionSim (60 fps on active window or floating PiP window)
   |-- Smooths preset floats per parameter time constant
   |-- Blends camera gaze or pointer gaze with saccades and microsaccades
   |-- Updates head tilt spring, breathing phase, and blink curve
   |-- Updates mood, energy, affection, attention, and memory events
   v
CompanionStage (1616:1584 aspect container)
   |-- WarpedBase (WebGL 48x48 grid + hair/chest/head weight maps)
   |-- Blush (SVG Gaussian blur ellipses)
   |-- Left and right iris <img> layers
   |-- Eyelids (gradient SVG paths clipped to eye polygons)
   |-- Brows (cel-shaded SVG paths; left brow clipped below skull teeth)
   |-- MouthStack (6 pre-mounted mouth <img> layers toggled by opacity)
```

## Cross-tab and desktop presence

When the user clicks `Float window`, `useFloatingWindow.ts` requests a Document Picture-in-Picture window in Chromium browsers or opens a popup fallback. `CompanionStage` portals into that window and both `WarpedBase` and `useCompanionSim` schedule `requestAnimationFrame` on the floating window so animations continue smoothly while the main tab stays open in the background for camera capture.

## Planned voice boundary

Microphone capture, VAD, speech-to-text, LLM structured action plans, and TTS audio lip sync are not implemented yet. When added, they feed `expression`, `mode`, `manualMouth`, and perception events into `useCompanionSim` without modifying `WarpedBase` or `FaceOverlays`.
