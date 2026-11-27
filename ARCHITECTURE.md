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

## Immediate Architectural Boundaries (Stages 1–3)

Key boundaries are separated so spatial, political, and simulation stages can evolve independently:

- **Canonical world coordinate space (`src/map/viewport.ts`):**
  - All viewport math is pure, framework-agnostic TypeScript operating in **original map image pixel coordinates** `(0..width, 0..height)`.
  - Bidirectional `screenToImage` and `imageToScreen` transforms keep screen presentation separate from map coordinates.
- **Scale calibration & hex grid geometry (`src/geometry/hexGrid.ts`):**
  - Pure, deterministic TypeScript module defining `ScaleCalibration` (`pixelsPerMile`, optionally derived from a 2-point image-pixel distance measurement) and `HexGridConfig` (`hexMiles`, `orientation`, `originX`, `originY`, visibility/style).
  - Uses standard axial `(q, r)` coordinates with cube rounding (`axialRound`) and supports both `flat-top` and `pointy-top` regular hexagons.
  - Because scale calibration is anchored directly to original image pixels (`24.00 px/mile` → `144.00 px` flat-to-flat 6-mile hexes, origin `(54.3, 122.0)` on the `5800 × 6200 px` Arrat map pair), future Stage 4 non-nesting 3-mile and 1-mile grids and Stage 5 settlement coordinates will share the exact same authoritative spatial reference without duplicating or mutating campaign data.
- **Automatic hex grid detection (`src/geometry/gridDetector.ts`):**
  - Pure TypeScript signal-processing module (zero backend or native dependencies) operating on 1:1 native-pixel analysis crops (up to `2200 × 2200 px` centered) so even 36 MP+ maps stay fast and low-memory in browser memory.
  - Supports both **(a) paired detection** (coherence-filtered max-channel pixel subtraction between a hexless map and hex-overlay map) and **(b) single-image estimation** (thin-line straight-ridge projection separating hex edges from map artwork), with detrended autocorrelation, iterative fundamental-period reduction, two-pass OLS regression, and matched-filter orthogonal phase alignment for both `flat-top` and `pointy-top` orientations.
- **Hex geographic & civilization data (`src/campaign/hexData.ts`):**
  - Pure sparse `HexRecord` model keyed by canonical 6-mile axial identifier `"${q},${r}"` (`name`, `civilized`, `domainsEnabledOverride`, `terrain`, `tags`, `notes`), plus bulk update helpers, selection summaries, and a bounded 50-step immutable undo/redo stack.
  - Enforces the domain-eligibility invariant: `isHexDomainsEnabled(hex) = hex.domainsEnabledOverride ?? hex.civilized` (civilized hexes enable domains by default and default unset terrain to `'farmland'`; non-civilized hexes disable domains by default but accept explicit GM opt-in for orc/beastmen realms).
- **Versioned campaign persistence (`src/persistence/campaignFile.ts`):**
  - Independent of the original map image (`schemaVersion: 1`, `app: "C1028"`, `mapReference` metadata only, `calibration`, `grid`, and sparse sorted `hexes6mi`).
  - Supports deterministic JSON export/import with schema validation, browser `localStorage` autosave (`c1028.campaign.v1`), and transparent migration from Stage 2's `c1028.stage2.gridConfig.v1` settings.
- **Map & overlay rendering (`src/map/canvasRenderer.ts`):**
  - Stateless `renderMapViewport(...)` function rendering the clipped raster map, optional Stage 3 thematic overlays (`Terrain` and `Civilized / Domain Eligibility`), batched 6-mile hex edges, single/multi-hex selection highlights, hover highlight, and calibration tools.
- **Read-only image loading (`src/map/imageLoader.ts` & `vite.config.ts`):**
  - Original map images are never mutated or copied into version control.
  - Read-only Vite middleware (`/__local-maps/`) discovers image files placed in the gitignored `references/` directory (with path-traversal validation); standard file picking and drag-and-drop handle arbitrary local map images and `.json` campaign files.
- **UI shell (`src/App.tsx`, `src/components/MapViewport.tsx`, `src/components/GridControlsPanel.tsx`, `src/components/HexInspectorPanel.tsx`):**
  - Thin interactive shell managing pointer/wheel/keyboard input (including interpolated draw-over brush hex selection), `requestAnimationFrame` coalescing, viewport preservation across same-dimension reference maps, and collapsible **Scale** and **Inspector** drawers.

## Future Module Layout (Not Yet Implemented)

When later stages are authorized, new concerns will live in sibling domain directories outside `src/components/`:
- `src/geometry/` extensions — Stage 4 non-nesting 3-mile / 1-mile hex resolutions & spatial intersection/aggregation
- `src/politics/` — domains, titles, rulers, vassalage, holdings
- `src/simulation/` — ACKS II + homebrew demographic, morale, and fiscal calculations
