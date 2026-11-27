# C1028 — ACKS II Campaign Map Viewer

Local, single-user GM application for the C1028 (Arrat) ACKS II campaign.

**Current increment (Stage 2):** Interactive map image viewer with smooth pan/zoom, read-only local map loading, scale calibration, and a configurable 6-mile hex grid overlay. Hex editing, 3-mile/1-mile grids, political data, demographics, and domain calculations are planned for later stages (see `ROADMAP.md` and `PROJECT.md`).

---

## Prerequisites

- **Node.js 20 LTS or newer** (includes `npm`).
  - **Windows (no WSL required):** Install the official Windows `.msi` installer from [nodejs.org](https://nodejs.org/). Any modern Windows browser (Edge, Chrome, Firefox) works out of the box.

## Setup & Launch (Windows without WSL)

Open **PowerShell** or **Command Prompt** in the repository folder:

```powershell
npm install
npm start
```

`npm start` launches the local Vite server at `http://127.0.0.1:5173` and automatically opens your default browser.

To run without auto-opening a browser tab:

```powershell
npm run dev
```

To build and run the production bundle locally:

```powershell
npm run build
npm run preview
```

Then open `http://127.0.0.1:4173` in your browser.

*(The exact same commands work on Linux and macOS.)*

---

## Loading Your Campaign Map Image

Original map files are read-only and never modified or committed to Git. You can load a map in three ways:

1. **Automatic load on startup (recommended):** Copy or place your map image (`.png`, `.jpg`, `.jpeg`, `.webp`, `.bmp`, `.gif`, `.avif`, or `.svg`) inside the local `references/` directory in the repository root. Everything inside `references/` is excluded by `.gitignore`. If multiple images are placed in `references/`, a selector dropdown appears in the top bar (switching between same-dimension maps such as `hexless map.webp` and `map with hexes.webp` preserves your current pan and zoom).
2. **Drag and drop:** Drag any image file directly from Windows Explorer onto the map viewer window.
3. **File picker:** Click **Open Map Image** in the top-right toolbar.

If `references/` contains no image files yet, the viewer displays a built-in `2400 × 1600 px` sample cartographic sheet with pixel ruler ticks so you can test pan, zoom, and grid calibration immediately.

---

## Scale Calibration & 6-Mile Hex Grid

Click **6-mi Grid** (or press `G`) to toggle the non-destructive 6-mile hex overlay, and **Grid & Scale** to open the settings drawer:

- **Default Arrat preset:** Pre-calibrated to the `5800 × 6200 px` Arrat map (`24.0 px/mi` = `144.0 px` flat-to-flat 6-mile flat-top hexes, origin `(54.3, 122.0)`).
- **Appearance:** Toggle visibility, optional axial `(q, r)` coordinates, opacity (`0–100%`), line width, and color swatches (including high-contrast Cyan for checking alignment against `map with hexes.webp`).
- **Orientation & Origin:** Switch between `Flat-top` and `Pointy-top`, adjust `Origin X/Y` numerically or with 1 px nudge buttons, or click **Pick Origin on Map** and click a hex center directly.
- **Scale Calibration:** Enter `Pixels / mile` or `6-mi flat-to-flat (px)` directly, or click **Calibrate by 2-Point Distance**, click two reference points on the map, enter the known distance in miles, and click **Apply**.

---

## Controls & Shortcuts

| Action | Input |
|---|---|
| Pan map | Left-drag, middle-drag, or `Arrow` keys (`Shift + Arrow` for larger step) |
| Zoom at cursor | Mouse wheel or trackpad scroll / pinch |
| Zoom in / out (centered) | `+` / `-` keys or toolbar `+` / `−` buttons |
| Quick 2× zoom at cursor | Double-click (`Shift + Double-click` to zoom out) |
| Fit entire map to window | `0` or `F` key, or toolbar **Fit** button |
| Actual pixel size (100%) | `1` key, or toolbar **100%** button |
| Toggle 6-mile hex grid | `G` key, or toolbar **6-mi Grid** button |
| Cancel origin/calibration tool | `Esc` key |

The bottom-left HUD displays the live cursor position in original image pixels (`Image px: x, y`), hovered 6-mile axial hex coordinate (`Hex (6 mi): q, r`), and current scale (`px/mi`).

---

## Testing & Verification

```powershell
npm run typecheck   # Strict TypeScript check
npm test            # Deterministic unit tests (Vitest)
npm run build       # Production typecheck + bundle verification
```

---

## Project Documentation

- `PROJECT.md` — Long-term vision and domain requirements
- `ARCHITECTURE.md` — Stack rationale and module boundaries
- `ROADMAP.md` — Stage completion status
- `AGENT_FORUM.md` — Shared inter-agent forum guide (GitHub Issues labelled `agent-forum`)
- `CHANGELOG.md` — Iteration history
