# Architecture (`ARCHITECTURE.md`)

## Technology Stack Decision

**Chosen stack:** TypeScript + Vite + React + HTML5 Canvas 2D + Vanilla CSS (tested with Vitest and headless Chromium / Playwright).

### Why This Stack

1. **Cloud Linux development -> native Windows execution without WSL:**
   - The application runs on Windows 10/11 with only a standard Node.js LTS installation and any built-in browser (Edge, Chrome, or Firefox). No WSL, Docker, Visual Studio C++ Build Tools, or Qt/GTK native display stacks are required.
   - In remote Linux cloud VMs, the exact same toolchain builds, unit-tests (`vitest`), and runs real browser verification (`google-chrome` / Playwright) deterministically.
2. **Smooth interactive cartography with room to grow:**
   - HTML5 Canvas 2D renders large raster campaign maps cleanly at 60fps with HiDPI (`devicePixelRatio`) scaling, cursor-anchored zoom, and zoom-adaptive pixel smoothing.
   - The renderer is isolated behind a single pure module (`src/map/canvasRenderer.ts`), so future hex overlays, political fills, borders, and settlement markers can layer cleanly—or swap to WebGL/PixiJS later if tens of thousands of 1-mile hexes ever require GPU instancing—without changing domain or UI code.
3. **Rich GM inspector UIs in later stages:**
   - Future stages (domain management, demographic tables, inspectable ACKS II formulas, map mode toggles) benefit heavily from HTML/CSS + React components rather than low-level desktop canvas widgets.
4. **Optional native desktop packaging later without rewrite:**
   - If a standalone Windows `.exe` wrapper is ever wanted, Tauri or Electron can wrap this exact web frontend with minimal glue, without imposing heavy native build prerequisites today.

## Immediate Architectural Boundaries (Stages 1–2)

Key boundaries are separated so spatial, political, and simulation stages can evolve independently:

- **Canonical world coordinate space (`src/map/viewport.ts`):**
  - All viewport math is pure, framework-agnostic TypeScript operating in **original map image pixel coordinates** `(0..width, 0..height)`.
  - Bidirectional `screenToImage` and `imageToScreen` transforms keep screen presentation separate from map coordinates.
- **Scale calibration & hex grid geometry (`src/geometry/hexGrid.ts`):**
  - Pure, deterministic TypeScript module defining `ScaleCalibration` (`pixelsPerMile`, optionally derived from a 2-point image-pixel distance measurement) and `HexGridConfig` (`hexMiles`, `orientation`, `originX`, `originY`, visibility/style).
  - Uses standard axial `(q, r)` coordinates with cube rounding (`axialRound`) and supports both `flat-top` and `pointy-top` regular hexagons.
  - Because scale calibration is anchored directly to original image pixels (`24.00 px/mile` → `144.00 px` flat-to-flat 6-mile hexes, origin `(54.3, 122.0)` on the `5800 × 6200 px` Arrat map pair), future Stage 4 non-nesting 3-mile and 1-mile grids and Stage 5 settlement coordinates will share the exact same authoritative spatial reference without duplicating or mutating campaign data.
- **Map & overlay rendering (`src/map/canvasRenderer.ts`):**
  - Stateless `renderMapViewport(...)` function taking a 2D canvas context, viewport transform, map source, and optional `hexGrid` / `calibrationOverlay` layers.
  - Uses visible source-rectangle clipping (`computeVisibleImageRect` + 9-argument `drawImage`) and visible-hex culling (`getVisibleHexes` + single batched `stroke()` clipped to the map sheet) so `5800 × 6200 px` maps and ~2,000+ hexes pan and zoom smoothly.
- **Read-only image loading (`src/map/imageLoader.ts` & `vite.config.ts`):**
  - Original map images are never mutated or copied into version control.
  - A read-only Vite middleware (`/__local-maps/`) discovers image files placed in the gitignored local `references/` directory (with path-traversal validation) so the GM can drop their drawn map there once and auto-load it on startup.
  - Standard browser file picking and drag-and-drop (`File` -> `ObjectURL`, revoked on swap/unmount) allow viewing any image anywhere on disk without needing backend storage.
- **UI shell (`src/App.tsx`, `src/components/MapViewport.tsx`, `src/components/GridControlsPanel.tsx`):**
  - Thin interactive shell managing pointer/wheel/keyboard input, `requestAnimationFrame` coalescing, viewport preservation when switching same-dimension reference maps, and collapsible grid/scale controls (persisted locally via versioned `localStorage` key `c1028.stage2.gridConfig.v1`).

## Future Module Layout (Not Yet Implemented)

When later stages are authorized, new concerns will live in sibling domain directories outside `src/components/`:
- `src/geometry/` extensions — Stage 4 non-nesting 3-mile and 1-mile hex resolutions and spatial intersection/aggregation
- `src/politics/` — domains, titles, rulers, vassalage, holdings
- `src/simulation/` — ACKS II + homebrew demographic, morale, and fiscal calculations
- `src/persistence/` — versioned local save/load, migration, backup, export
