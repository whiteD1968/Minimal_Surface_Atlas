# Minimal_Surface_Atlas

Minimal_Surface_Atlas is a browser-based computational design application for generating and studying triply periodic minimal surface (TPMS) implicit approximations for architectural research, including unit-cell visualization, wall-system exploration, and stereotomic block prototyping with interactive Three.js rendering and export workflows.

## Features
- TPMS Surface Library: Gyroid, Schwarz G/P/D, Neovius, Scherk 1/2, Schoen I-WP, Fischer-Koch S, Lidinoid, and Batwing Approximation.
- Implicit Approximation Meshing: marching-cubes-style polygonization using tetrahedral decomposition.
- Architectural Modes: Unit Cell Mode, Wall Mode, and Block Mode.
- Live Controls: resolution, repetition, frequency, isovalue, thickness, crop, material, display mode, and section cuts.
- Performance Pipeline: worker-based meshing, adaptive quality, debounce, stale-job cancellation, and progressive preview/refine meshing.
- Exports: STL, OBJ, PNG screenshot, and JSON preset.

## Getting Started
1. Install dependencies: `npm install`
2. Start development server: `npm run dev`
3. Build for production: `npm run build`
4. Preview production build: `npm run preview`

## Controls
- Surface: select TPMS family from the library.
- Architectural Mode: switch between Unit Cell, Wall, and Block behavior.
- Resolution + Adaptive Quality: control meshing density and responsive performance.
- Repetition XYZ: define unit-cell tiling count.
- Frequency / Isovalue / Thickness: tune field behavior and walling.
- Crop XYZ: define bounding extents.
- Material + Display Mode: change visualization style.
- Section Cut Axis + Offset: inspect internal geometry.
- Export Buttons: output STL, OBJ, PNG, or JSON preset.
