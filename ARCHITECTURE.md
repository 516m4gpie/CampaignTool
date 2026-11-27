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

## Immediate Architectural Boundaries (Stage 1)

Even though Stage 1 implements only the interactive map viewer, key boundaries are separated now to support future spatial, political, and simulation stages cleanly:

- **Canonical world coordinate space (`src/map/viewport.ts`):**
  - All viewport math is pure, framework-agnostic TypeScript operating in **original map image pixel coordinates** `(0..width, 0..height)`.
  - Bidirectional `screenToImage` and `imageToScreen` transforms keep screen presentation separate from map coordinates.
  - Future scale calibration (Stage 2) will define a single mapping from image pixels to campaign miles, allowing non-nesting 6-mile, 3-mile, and 1-mile hex grids and precise settlement coordinates to share one authoritative spatial reference without modifying the original map image.
- **Map rendering (`src/map/canvasRenderer.ts`):**
  - Stateless `renderMapViewport(...)` function taking a 2D canvas context, viewport transform, and map source. Uses visible source-rectangle clipping (`computeVisibleImageRect` + 9-argument `drawImage`) and skips off-screen shadow passes so large campaign maps (verified on `5800 × 6200 px` `hexless map.webp` and `hexmap.jpg`) pan and zoom smoothly. Future overlays will render as ordered layers in this same coordinate frame.
- **Read-only image loading (`src/map/imageLoader.ts` & `vite.config.ts`):**
  - Original map images are never mutated or copied into version control.
  - A read-only Vite middleware (`/__local-maps/`) discovers image files placed in the gitignored local `references/` directory (with path-traversal validation) so the GM can drop their drawn map there once and auto-load it on startup.
  - Standard browser file picking and drag-and-drop (`File` -> `ObjectURL`, revoked on swap/unmount) allow viewing any image anywhere on disk without needing backend storage.
- **UI shell (`src/App.tsx`, `src/components/MapViewport.tsx`):**
  - Thin interactive shell managing pointer/wheel/keyboard input, `requestAnimationFrame` coalescing, and minimal cartographic toolbar/HUD controls.

## Future Module Layout (Not Yet Implemented)

When later stages are authorized, new concerns will live in sibling domain directories outside `src/components/`:
- `src/geometry/` — scale calibration, 6/3/1-mile hex grids, spatial intersection/aggregation
- `src/politics/` — domains, titles, rulers, vassalage, holdings
- `src/simulation/` — ACKS II + homebrew demographic, morale, and fiscal calculations
- `src/persistence/` — versioned local save/load, migration, backup, export
