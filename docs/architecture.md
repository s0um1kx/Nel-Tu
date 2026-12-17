# Architecture overview

Nel-Tu separates the character into two asset sets and one interactive prototype viewer (`App.tsx` inside `Companion+Rig+Tester.tar.gz`).

## Two rig formulations in the repo

1. Full layer pack (`companion_x5f_bust_x5f_rig/rig_layers/`): 10 separate `1616x1584` layers (`01_back_hair` through `10_mask`) intended for independent per-part transforms (head tilt, body breathing, front/back hair sway, mask bob/tilt) using the normalized pivots in `rig_manifest.json`.
2. Active tester stack (`App.tsx` in `Companion+Rig+Tester.tar.gz`): composites a flattened base (`00_base.png`) on a WebGL mesh with a painted hair weight map (`hair_weight.png`), then overlays procedural blush, left and right irises (`05_iris_left.png`, `05_iris_right.png`), procedural SVG eyelids, a single brow layer (`06_brow.png`), and one active mouth PNG.

In `App.tsx`, the body, shoulders, mask, and face remain static in the wrapper div while only the weighted hair regions in `00_base.png` deform and the facial feature overlays translate, scale, or rotate.

## Runtime loop in `App.tsx`

```text
User input (pointermove, expression buttons, mouth buttons, toggles, sliders)
   |
   v
requestAnimationFrame loop (App.tsx)
   |-- Exponentially blends preset floats (dt / 95 ms time constant)
   |-- Smooths pointer followX / followY (dt / 70 ms)
   |-- Smooths idleAmp (dt / 220 ms)
   |-- Advances blink curve (0 -> 80 ms close, 80 -> 150 ms hold, 150 -> 270 ms open)
   v
Stage render (1616:1584 aspect container)
   |-- WarpedBase (WebGL 48x48 grid + hair_weight.png -> uAmp smoothed by dt / 220 ms)
   |-- Blush (SVG Gaussian blur ellipses)
   |-- Left & right iris <img> layers (pixel-scaled translate + irisScale)
   |-- Eyelids (SVG paths clipped to eyeClipL / eyeClipR polygons)
   |-- Brow <img> layer (translateY + rotate)
   |-- Active mouth <img> layer (scale(mouthSX, mouthSY))
```

## Planned boundary for perception

Right now, `App.tsx` is purely manual and pointer-driven. There is no perception module in the codebase. When perception is added later, it sits upstream of the rig parameter state rather than inside the renderer:

```text
[Planned: Camera / Mic / Chat Context]
   |  (face presence, gaze vector, head pose, audio amplitude/visemes, sentiment)
   v
[Planned: Trigger & State Mapper]
   |  maps signals to expression presets, pupil offsets, blink/gaze targets, mouth viseme
   v
[Implemented: Rig Frame Blender & WebGL/SVG Stage in App.tsx]
```

Keeping perception separate from `App.tsx` means any future tracker (such as browser MediaPipe or server-side audio visemes) only needs to feed the same target fields (`expression`, `followX`/`followY`, `mouth`, `talking`, `eyelid`).
