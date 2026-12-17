# Nel-Tu

Layered 2D companion bust rig and interactive WebGL/React rig tester.

This repository holds the 2D character layer assets, expression presets, preview sheets, and a packaged React rig tester (`Companion+Rig+Tester.tar.gz`). It is an early rig and rendering prototype, not a full perception or conversational agent runtime yet.

## Current status

| Area | Status | What exists right now |
| --- | --- | --- |
| Layered 2D bust rig | Implemented | 1616x1584 aligned PNG layers, 6 mouth visemes (`closed`, `A`, `E`, `I`, `O`, `U`), pivot and range manifest (`rig_manifest.json`) |
| Weightmap hair warp | Implemented | WebGL 48x48 triangle mesh (`WarpedBase` in `App.tsx`) driven by a painted `hair_weight.png` map plus an elliptical face pin in the vertex shader |
| Eye gaze and blink | Implemented | Pointer-following iris translation, clamped manual pupil sliders, randomized auto-blink with double-blink, and SVG polygon-clipped eyelids (`Eyelids`) |
| Expression presets and blending | Implemented | 6 expressions (`Neutral`, `Happy`, `Sleepy`, `Annoyed`, `Surprised`, `Shy`) with exponential smoothing and SVG blush |
| Simulated talking loop | Prototype only | Cycles a fixed mouth array (`A`, `E`, `I`, `O`, `U`, `A`, `closed`) on a 130-170 ms timer; not driven by audio |
| Perception (camera, voice, context) | Not implemented | Trigger conditions are documented as text in `expression_presets.json`, with no webcam, landmark, audio, or LLM runtime wired up |

## Repository layout

- `companion_x5f_bust_x5f_rig/rig_layers/`: 1616x1584 separated rig PNGs (`01_back_hair.png` through `10_mask.png`, 6 mouth PNGs), `rig_manifest.json`, `expression_presets.json`, and `README.txt`.
- `expression_x5f_assets/expression_assets/`: 5 full-canvas expression reference PNGs (`happy`, `sleepy`, `annoyed`, `surprised`, `shy`), `expression_presets.json`, and `README.txt`.
- `Companion+Rig+Tester.tar.gz`: Packaged React + TypeScript rig tester (`App.tsx`, `index.css`, `.clippy/vfs-manifest.json`, and hashed `assets/` including `hair_weight.png`). Note that `App.tsx` currently references `container:///mnt/data/src/assets/...` paths from its build container and is not yet extracted as a standalone root Vite project.
- Preview renders in root:
  - `rig_v6_preview.png`: 6-expression grid (`Neutral`, `Happy`, `Sleepy`, `Annoyed`, `Surprised`, `Shy`).
  - `hair_natural_preview.png`: 3-frame hair tip sway comparison (`Tips left`, `Rest`, `Tips right`).
  - `hair_warp_preview.png`: 3-frame broader hair warp comparison (`Hair sway left`, `Rest`, `Hair sway right`).
  - `companion_expression_sheet.png`, `adult_companion_bust_mouth_cutout.png`, `adult_companion_bust_talking_cutout.png`: reference sheets and mouth cutouts.

![Six expression presets in rig_v6_preview](rig_v6_preview.png)

![Tip-focused hair sway preview](hair_natural_preview.png)

## Documentation

- [Architecture overview](docs/architecture.md): how the layers, WebGL base warp, React state loop, and planned perception boundary fit together.
- [Weightmap and eye gaze](docs/weightmap-and-gaze.md): shader math, vertex grid, face pin, pointer tracking, eyelid clipping, and blink timing.
- [Rig spec and perception roadmap](docs/rig-and-perception.md): manifest parameters, preset differences between the layer pack and tester app, and what is still needed for real perception.
