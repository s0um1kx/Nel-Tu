# Weightmap hair warp and eye gaze

This document covers the two live visual systems implemented in `Companion+Rig+Tester.tar.gz` (`App.tsx`).

## 1. Weightmap-driven WebGL hair warp

Instead of splitting hair into rigid rotating PNGs, `WarpedBase` in `App.tsx` renders the intact base illustration (`00_base.png`) on a `48x48` triangle grid (`SEG = 48`) spanning clip space `[-1, 1]` and UVs `[0, 1]`.

### Vertex shader behavior (`VERT_SRC`)

Each vertex samples `uWeight` (`hair_weight.png` bound to `TEXTURE1`) and combines it with a procedural safety pin over the face:

```glsl
float imgX = aUv.x;
float imgY = 1.0 - aUv.y;
float weight = texture2D(uWeight, aUv).r;
weight *= smoothstep(1.0, 1.35, length(vec2((imgX - 0.50) / 0.21, (imgY - 0.62) / 0.18)));

float dx = sin(uTime * 0.95 + imgY * 4.0) * 0.006 * uAmp * weight;
float dy = cos(uTime * 0.8 + imgX * 2.0) * 0.002 * uAmp * weight;
position.x += dx * 2.0;
position.y -= dy * 2.0;
```

Key properties of this setup:
- Painted mask control: black (`0.0`) pins the face, mask, shoulders, arms, chest, clothing, and hair roots; white (`1.0`) allows lower hair strands and tips to drift.
- Face safety pin: the elliptical `smoothstep` centered at `(0.50, 0.62)` with radii `(0.21, 0.18)` forces `weight` to `0` over the face region even if stray pixels appear in the weight map.
- Vertical phase lag: adding `imgY * 4.0` inside `sin(...)` makes lower hair tips lag behind upper strands.
- Amplitude smoothing: `uAmp` lerps toward `targetAmp` (`sliders.sway` when idle is enabled, `0` when disabled) using `1 - Math.exp(-dt / 220)`.

### Failure and fallback rules

`WarpedBase` refuses to warp unmasked artwork:
- `TEXTURE1` initializes as a `1x1` black pixel (`[0, 0, 0, 255]`).
- In the draw loop, `uAmp` is passed as `weightReady ? amp : 0`. If `hair_weight.png` fails to load or the GPU lacks vertex texture support (`MAX_VERTEX_TEXTURE_IMAGE_UNITS < 1`), `uAmp` stays `0` so the whole mesh remains pinned.
- If WebGL context creation, shader compilation, linking, or base texture loading fails, `WarpedBase` sets `failed = true` and falls back to a static `<img>`.

## 2. Eye gaze, eyelids, and auto-blink

### Pointer-driven eye gaze

A window-level `pointermove` listener tracks cursor position relative to the character stage (`stageRef`):

- Reference center: `cx = r.left + r.width * 0.5`, `cy = r.top + r.height * 0.62` (matching the face center).
- Normalization: `x = clamp((e.clientX - cx) / (r.width * 0.55), -1, 1)` and `y = clamp((e.clientY - cy) / (r.height * 0.55), -1, 1)`.
- Smoothing: `frame.followX` and `frame.followY` interpolate toward `(x, y)` (or `(0, 0)` when `Follow mouse` is off) with time constant `70 ms`.
- Pixel projection: stage transforms convert canonical `1616px` space to rendered CSS pixels via `px(v) = v * (stageW / 1616)`.

Final iris offsets combine the active expression preset, pointer follow, and manual sliders:

```ts
const irisX = clamp(frame.irisX + clamp(frame.followX * 12, -12, 12) + sliders.pupilX, -22, 22);
const irisY = clamp(frame.irisY + clamp(frame.followY * 8, -8, 8) + sliders.pupilY, -16, 16);
```

Left and right irises transform independently around their eye origins (`37.25% 60.73%` and `57.55% 58.08%`) using `translate(px(irisX), px(irisY)) scale(frame.irisScale)`. Note that gaze tracking in this build comes solely from mouse/pointer coordinates, not from a webcam.

### Polygon-clipped eyelids and blink timing

Instead of swapping static eye PNGs, `Eyelids` renders an SVG (`viewBox="0 0 1616 1584"`) with two `<clipPath>` polygons matching the eye openings (`eyeClipL` and `eyeClipR`).

- When `amount > 0.005`, a skin-toned lid path (`#f7d8be`) sweeps downward from `e.top` toward `e.bottom`, with a quadratic lash curve (`#2b211c`, stroke width `7`, curved by `dip = 12 * clamp(a * 3, 0, 1)`).
- Final eyelid closure takes `Math.max(clamp(frame.eyelid + sliders.eyelid, 0, 1), frame.blink)`, so an ongoing blink overrides partial expression lid closure without exceeding `1.0`.
- `autoBlink` schedules blinks every `2400..4800 ms`, with a `25%` chance of a follow-up blink `380 ms` later. Each blink closes in `80 ms`, holds shut for `70 ms` (`80..150 ms`), and opens over `120 ms` (`150..270 ms`), eased by smoothstep `blink * blink * (3 - 2 * blink)`.
