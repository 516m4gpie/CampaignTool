# C1028 — ACKS II Campaign Map Viewer

Local, single-user GM application for the C1028 (Arrat) ACKS II campaign.

**Current increment (Stages 0–12 + Transitional & Senatorial — schema v11):** Interactive map viewer with calibrated non-nesting **6-mile, 3-mile, and 1-mile** hex grids, hex editing, settlements with stronghold values and independent large-city morale, geographical features, domains (`regular`, `barbarian`, `transitional`, `dwarven`, `elven`) with full/half-hex territories, Senatorial Republic governance (factions, leading senators, influence votes, and dispute handling), character rulers (levels, Charisma, proficiencies, personal unions), domain-level vassalage and ACKS II tribute, demographics (serfdom, ecclesiastical estates, races), land value, a monthly domain fiscal ledger, medieval human/dwarven mines, quarries & *Bergrecht* charters, Generative vs. Campaign Mode with a `dd-mm-yyyy` clock/snapshots/chronicle, and GM-adjudicated monthly morale & population growth turns, with versioned campaign JSON persistence (`schemaVersion: 11`). See `ROADMAP.md` for completed stages and `PROJECT.md` for the longer-term vision.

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
2. **Drag and drop:** Drag any image file directly from Windows Explorer onto the map viewer window (dropping a `.json` file loads a saved campaign).
3. **Map Setup drawer:** Click **Map Setup** in the top-right toolbar to upload single or paired (`hexless` + `hexmap`) images, auto-detect or generate the 6-mile hex grid, and configure campaign toggles (population density, quarry transport friction, human hydraulic tech, *Bergregal* preset) in one place.

If `references/` contains no image files yet, the viewer displays a built-in `2400 × 1600 px` sample cartographic sheet with pixel ruler ticks so you can test pan, zoom, grid calibration, and hex editing immediately.

---

## Scale Calibration & 6-Mile Hex Grid

Click **Grid** (or press `G`) to toggle the non-destructive 6-mile hex overlay, **Map Setup** for guided upload + detection, and **Scale** to fine-tune the calibration drawer:

- **Auto-detect from paired maps (`hexless` + `hexmap`):** Pick a paired reference image from `references/` (or click **Pair File…**) and click **Detect Pair** to derive orientation, scale (`px/mi`), and exact `(originX, originY)` automatically from the pixel difference.
- **Auto-detect from a single hexmap:** Open any map with drawn hexes and click **Single Map** to estimate orientation, scale, and origin directly without a hexless counterpart.
- **Hexless maps without a drawn grid:** Generate and configure a 6-mile grid directly onto any hexless map via **Calibrate by 2-Point Distance**, **Pick Origin on Map**, or manual `Pixels / mile`, orientation (`Flat-top` / `Pointy-top`), and origin controls.
- **Default Arrat preset:** Pre-calibrated to the `5800 × 6200 px` Arrat map (`24.0 px/mi` = `144.0 px` flat-to-flat 6-mile flat-top hexes, origin `(54.3, 122.0)`).
- **Appearance:** Toggle visibility, optional axial `(q, r)` coordinates, opacity (`0–100%`), line width, and color swatches (including high-contrast Cyan for checking alignment against `map with hexes.webp`).

---

## Hex Selection, Editing & Campaign Persistence

- **Single & multi-hex selection:** Click any 6-mile hex in **Select** mode (`V`) to inspect and edit it; hold `Shift` while clicking to add or remove hexes.
- **Draw-over bulk selection:** Switch to **Brush** (`B`) and drag across the map to paint-select many hexes at once (hold `Alt` or toggle **Erase Mode** to deselect; use `Space + drag` or middle-mouse drag to pan while in brush mode).
- **Generative vs. Campaign Mode, `dd-mm-yyyy` Clock & Monthly Turns:** Use the top-bar **Gen / Campaign** switch to separate worldbuilding from live play. In **Generative Mode**, place and adjust terrain, populations, settlements, mines, domains, and rulers without adding chronicle entries (and set the starting `dd-mm-yyyy` date). Switch to **Campaign Mode** to auto-capture a Campaign Baseline, advance time by **day** (`+1d` / `+7d`) or **month** (`+1m` / `+1y`), launch the **Monthly Morale & Growth Turn** (`Turn`) simulator for GM-adjudicated ACKS II `2d6` domain morale, C1028 independent large-city morale, and exploding `1d10!` population growth rolls, automatically log dated in-game changes, record custom session events, and inspect live world/domain evolution deltas since baseline or any monthly snapshot.
- **Rulers, Titles, Feudal Allegiance & Senates:** Open **Rulers** in the top bar to manage character rulers (level, Charisma, ACKS II proficiencies, custom modifiers, personal unions, and campaign allegiance rules such as the opt-in Elven-under-Human loyalty penalty) and **Domains** to configure ACKS II domain types (`regular`, `barbarian`, `transitional`, `dwarven`, `elven`), domain-level liege/vassal chains, title tiers, base/current domain morale, and Senatorial Republics (seats, factions, leading senators, influence votes, and `In Dispute` status).
- **Settlements & Stronghold Values:** Open **Settlements** in the top bar to browse, filter, and edit every settlement's stronghold value (gp), market class, and monthly net revenue, alongside ACKS II `RR` p. 338 Minimum Stronghold Value benchmarks (`15,000 / 22,500 / 30,000 gp` per 6-mi hex).
- **Civilization & domain eligibility:** Declaring hexes **Civilized** enables domains by default and defaults unset terrain to **Farmland** (always editable to any other terrain type). **Non-civilized** hexes disable domains by default, but can explicitly opt in to domains via **Allow domains (e.g. orc / beastmen)**.
- **Overlays:** Switch the top-bar overlay between **Terrain**, **Political (Domains)**, **Political (Realms)**, **Political (Rulers)**, **Domain Types**, **Civilized**, **Pop Density**, **Freedom / Serfdom**, **Church Share**, **Land Value**, **Rural Revenue**, **Mines**, and **None**.
- **Persistence:** Campaign data (`schemaVersion: 11`) auto-saves in browser storage (with automatic lossless migration from `v1–v10`) and can be exported/imported as portable `.c1028.json` files directly via the top-bar **Save / Load** buttons, **Map Setup**, or the **Inspector** (`I`) drawer (or loaded by dropping a `.json` file onto the window), completely independent of original map images. If autosave fails (e.g. storage quota), a persistent red banner says so and offers **Export JSON** / **Retry**. If the stored campaign cannot be read at startup, autosave is paused so it is not overwritten (download the stored data, load a backup, or explicitly overwrite). If another tab saves the campaign, this tab pauses autosave and offers **Reload latest** or an explicit overwrite.

---

## Controls & Shortcuts

| Action | Input |
|---|---|
| Pan map | Left-drag (in Select mode), middle-drag, `Space + drag`, or `Arrow` keys (`Shift + Arrow` for larger step) |
| Zoom at cursor | Mouse wheel or trackpad scroll / pinch |
| Zoom in / out (centered) | `+` / `-` keys or toolbar `+` / `−` buttons |
| Quick 2× zoom at cursor | Double-click (`Shift + Double-click` to zoom out) |
| Fit / Actual pixel size | `0` or `F` (Fit) · `1` (100%) |
| Select / Brush Select mode | `V` (Select) · `B` (Brush) · `Alt + drag` in Brush to erase |
| Toggle Grid / Inspector | `G` (6-mi Grid) · `I` (Hex Inspector) |
| Undo / Redo hex edits | `Ctrl+Z` (Undo) · `Ctrl+Y` or `Ctrl+Shift+Z` (Redo) |
| Cancel tool / Clear selection | `Esc` |

The bottom-left HUD displays live image pixel coordinates, hovered 6-mile axial hex coordinate (`Hex (6 mi): q, r`), current scale (`px/mi`), and edited hex count.

---

## Testing & Verification

```powershell
npm run lint        # ESLint (TypeScript + React Hooks rules)
npm run typecheck   # Strict TypeScript check (with noUncheckedIndexedAccess)
npm test            # Unit, simulation & React UI tests (Vitest)
npm run build       # Production typecheck + code-split bundle verification
```

---

## Project Documentation

- `PROJECT.md` — Long-term vision and domain requirements
- `ARCHITECTURE.md` — Stack rationale and module boundaries
- `ROADMAP.md` — Stage completion status
- `AGENT_FORUM.md` — Shared inter-agent forum guide (GitHub Issues labelled `agent-forum`)
- `CHANGELOG.md` — Iteration history
