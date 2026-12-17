# Weightmap hair warp, eyelids, and cel-shaded brows

This document describes the live WebGL and SVG rendering systems in `src/rig/`.

## 1. Weightmap-driven WebGL hair and head warp (`WarpedBase.tsx`)

`WarpedBase` renders `00_base.png` on a `48x48` triangle grid (`SEG = 48`) across clip space `[-1, 1]` and UVs `[0, 1]`.

### Vertex shader behavior (`VERT_SRC`)

Each vertex samples three grayscale weight maps (`hair_weight.png`, `chest_weight.png`, `head_weight.png`) and applies an elliptical safety pin over the face:

```glsl
float imgX = aUv.x;
float imgY = 1.0 - aUv.y;
float hairW = texture2D(uHairW, aUv).r;
float chestW = texture2D(uChestW, aUv).r;
float headW = texture2D(uHeadW, aUv).r;
hairW *= smoothstep(1.0, 1.35, length(vec2((imgX - 0.50) / 0.21, (imgY - 0.62) / 0.18)));
```

- Hair sway drifts lower tips with vertical phase lag while keeping roots and shoulders pinned.
- Chest breathing lifts and expands only the weighted chest area.
- Head micro-tilt rotates and nods around pivot `(0.50, 0.80)`, matching the CSS transform origin on the feature overlay group so irises, lids, brows, and mouths stay locked to the head.
- Each weight texture initializes as a `1x1` black pixel; if any texture fails to load or vertex texture units are below 4, that motion stays `0`.

## 2. Gaze, bounded eyelids, and cel-shaded brows

### Gaze (`useCompanionSim.ts`)

When the webcam tracker is active, `mapFaceLandmarks` feeds smoothed mirrored face coordinates (`gazeX` in `[-13, 13]`, `gazeY` in `[-9, 9]`). When the camera is off, pointer coordinates across the window drive gaze unless `Pointer gaze` is disabled. Gaze moves through `60-90 ms` saccades with slight overshoot and periodic microsaccades.

### Bounded gradient eyelids (`FaceOverlays.tsx`)

`Eyelids` renders an SVG (`viewBox="0 0 1616 1584"`) clipped to `eyeClipL` and `eyeClipR`.

- Lid fill uses a vertical skin-shadow gradient (`#dfb28b` to `#f7d8be`) plus an upper crease line (`#b88461`) above `25%` closure.
- The bottom lid edge is clamped to `e.bottom - 18` so even at `100%` blink or `72%` `Sleepy`, the `#241b17` lash stroke remains inside the eye clip polygon.
- Left and right eyelid openness differ by `0.03` for natural asymmetry.

### Cel-shaded SVG brows (`FaceOverlays.tsx`)

`Brows` replaces the older single raster brow with tapered cubic SVG paths outlined in `#20281b` and shaded with the teal hair gradient (`#35998e` to `#134e48`) plus a subtle highlight ridge.

- Left and right brows rotate independently around `(596, 907)` and `(886, 846)`.
- `browClipL` clips the left brow beneath the skull teeth contour so raising the brows in `Surprised` or `Happy` never paints over white bone.
