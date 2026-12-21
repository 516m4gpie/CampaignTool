# C1028 — ACKS II Campaign Map Viewer

**[Launch the web app](https://516m4gpie.github.io/CampaignTool/)** · [Move an existing campaign](#moving-a-campaign) · [Run locally](#local-installation)

Single-user GM application for the C1028 (Arrat) ACKS II campaign, supporting multiscale political mapping, domain administration, demographics, mining, fiscal ledgers, and campaign time tracking.

Open a map, import a campaign or try the sample. Saves and map copies stay in this browser profile. If you're switching from the local app, **export your campaign JSON first** and keep your original map files.

**Current increment:** Stages 0–12 + Transitional Domains, Senatorial Republics, Modifiable/Generated Features, Domain Big Brush, and Bulk Land Value Overrides (`schemaVersion: 11`). See `ROADMAP.md` for stage status and `PROJECT.md` for the long-term vision.

---

## Feature Overview

- **Interactive Map Viewer & Multiscale Hex Grids:** Pan and zoom high-resolution read-only campaign maps with calibrated, non-nesting **6-mile, 3-mile, and 1-mile** hex grids using exact polygon area conservation (no population or territory duplication across scales). Includes automatic grid detection from paired (`hexless` + `hexmap`) or single hexmap images, grid generation onto hexless maps, and **14 map modes** covering *Terrain*, *Territory Class (Encounters)*, *Political (Domains)*, *Political (Realms)*, *Political (Rulers)*, *Domain Types*, *Settled / Unsettled*, *Pop Density*, *Freedom / Serfdom*, *Church Share*, *Land Value*, *Rural Revenue*, *Mines & Quarries*, and *None*.
- **Hex Selection, Terrain & Geographical Features:** Single-hex, `Shift`-click multi-hex, and draw-over **Brush** selection with Undo/Redo. Manage settled status, domain eligibility, terrain types, river/maritime flags, tags, and GM notes. Place, drag, and edit built-in *Judges Journal* and custom geographical features, or use the seeded ACKS II `JJ` Chapter 2 random feature generator (`Roll Random (JJ)` and non-destructive `Generate Outlands`).
- **Settlements & Stronghold Values:** Manage ACKS II settlement types, market classes, urban families, custom revenue overrides, and draggable map markers. Browse, filter, and edit settlement stronghold values (gp) against ACKS II `RR` p. 338 Minimum Stronghold Value benchmarks (`15,000 / 22,500 / 30,000 gp` per 6-mile hex) in the dedicated **Settlements** drawer.
- **Domains, Rulers, Vassalage & Senatorial Republics:** Create domains (`regular`, `barbarian`, `transitional`, `dwarven`, `elven`) with full-hex and split half-hex territories, contiguous political borders, and settlement jurisdiction overrides. Manage character rulers (level, Charisma, ACKS II proficiencies, personal unions), acyclic domain-level vassalage and bottom-up `RR` p. 344 tribute / `RR` p. 347 inefficiency, cultural title tiers, and **Senatorial Republics** (seats, factions, leading senators, influence votes, and `In Dispute` status).
- **Demographics, Serfdom, Ecclesiastical Estates & Domain Big Brush:** Track rural and urban households with configurable carrying capacity, 4-category serfdom (*full serf*, *2/3 serf*, *1/3 serf*, *free peasant*) with exact integer freedom morale (`+0 / +1 / +2`), ecclesiastical estates with independent church serfdom, and rural/urban racial mixes. Use **Edit Domain Pops** (Domain Big Brush) to distribute rural families, church property share, urban families (priority-by-tier or fixed-total redistribution), serfdom mixes, and racial composition across a whole domain with per-hex/settlement pin locks.
- **Economy, Land Value & Medieval Mining:** Calculate Terrain × River Land Value with seeded rolls, improvement caps, and manual single/bulk Land Value overrides. Inspect the monthly domain fiscal ledger (serf-equivalent vs. freeholder-equivalent rural/urban revenue, stronghold maintenance, vassal tribute, `JJ` p. 406 Income for XP Purposes, and ecclesiastical estates readout). Model 11 calibrated mine/quarry deposits with Seasonal *Bergsmän*, Full-Time *Bergknappen*, Dwarven (`BtA`), and Work-Gang labor regimes, 4 *Bergrecht* charter tiers, and split Crown/Territorial/Surface/Church *Erbkux* revenue routing.
- **Campaign Clock, Monthly Turns & Versioned Persistence:** Switch between **Generative Mode** (worldbuilding without chronicle noise) and **Campaign Mode** (`dd-mm-yyyy` day/month clock, automatic baseline and monthly snapshots, evolution delta viewer, and dated chronicle). Run GM-adjudicated seeded monthly `2d6` domain morale, independent large-city morale, and exploding `1d10!` population growth turns. Auto-save safely to browser storage and export/import portable `.c1028.json` campaign files (`schemaVersion: 11`, with lossless migration from `v1–v10`).

---

## Local installation

### Prerequisites

- **Node.js 26 LTS** with npm is recommended. Existing Node.js 24 and 22.13+ (22.x) installations remain supported. Node.js 25 is incompatible with the locked test runner.
  - **Windows (no WSL required):** Install the official Windows `.msi` installer from [nodejs.org](https://nodejs.org/).
  - **macOS / Linux:** Install via [nodejs.org](https://nodejs.org/), your system package manager, or a version manager (`nvm`, `fnm`, etc.).
- **Git** (optional if downloading a ZIP archive of the repository).
- Any modern desktop browser (Chrome, Edge, Firefox, Safari).

Verify your Node.js and npm versions:

```bash
node -v   # v26.x, v24.x, or v22.13+ within 22.x
npm -v
```

### Install & Run

Open a terminal (**PowerShell** or **Command Prompt** on Windows, or your shell on Linux/macOS):

1. **Clone the repository** and enter the project folder:

   ```bash
   git clone https://github.com/516m4gpie/CampaignTool.git
   cd CampaignTool
   ```

2. **Install dependencies from the lockfile.** If you use `nvm`, run `nvm install` in the project folder to select the version in `.nvmrc`.

   ```bash
   npm ci
   ```

3. *(Optional)* Place your read-only campaign map image(s) into the local `references/` directory (ignored by Git). See [Loading Your Campaign Map Image](#loading-your-campaign-map-image) below.

4. **Start the application:**

   ```bash
   npm start
   ```

   `npm start` launches the local Vite server at `http://127.0.0.1:5173` and automatically opens your default browser.

To run the dev server without auto-opening a browser tab:

```bash
npm run dev
```

To build and serve the production bundle locally:

```bash
npm run build
npm run preview
```

Then open `http://127.0.0.1:4173` in your browser.

For offline sessions, install the dependencies in advance and run `npm start` on your computer. Keep the local server running while you work. The hosted build requires a connection for a fresh visit and may need one to open additional panels.

### Preview the GitHub Pages build

```bash
npm run build:pages
npm run preview:pages
```

Open `http://127.0.0.1:4174/CampaignTool/`. Both builds write to `dist/`, so rebuild when switching modes. The separate default preview ports keep autosaves apart. Using the same host, protocol and port shares the same autosave even when the URL paths differ.

The first visit offers **Open map** to start with an image, **Import campaign** to restore a JSON save, or **Try sample** to explore the built-in map. You can also drop a single image or JSON file onto the window. Returning users go straight to their campaign or its recovery controls.

### Publishing and recovery

[GitHub Pages](https://github.com/516m4gpie/CampaignTool/settings/pages) uses **GitHub Actions** as its source. The [Pages workflow](https://github.com/516m4gpie/CampaignTool/actions/workflows/pages.yml) runs checks on Node.js 22, 24 and 26. The Node.js 26 build supplies the site artifact. Only a successful push build or manual run on `main` can publish `dist/`. Keep the project path at `/CampaignTool/` and private maps and saves out of published files.

After an update, check the build and deploy jobs, then open the web app at the same address. With a backed-up test campaign, verify the original map, grid alignment, settlements and ledger totals after reload. If a deployment breaks the app, revert the offending change and redeploy the last working version. Preserve browser data. Export a backup before editing with an older build and check that it supports the save's schema.

## Moving a campaign

**Updating in place from `a44526a`** keeps schema 11, browser autosaves and the map library. Open the same address in the same browser profile. No conversion or reimport is needed. A matching image chosen in the browser library or dropped onto the map keeps the saved folder path.

The local app, a Pages preview and a hosted site each have their own autosave when their addresses use different origins. To move in either direction, transfer the campaign and its images together.

1. In the source app, choose **File → Save campaign JSON**. Copy the downloaded `.c1028.json` and the original map files, including any second image used for grid detection. Keep an external backup before transferring.
2. Open the destination app. If it already has a campaign, **export that campaign first**. Loading another campaign replaces the active one and can update its autosave.
3. Choose **Import campaign** on the first screen or **File → Load campaign JSON…** in the editor. Select the JSON before opening the map.
4. If the image is missing, choose **Reattach map…** in the notice or **File → Map Setup**. Choose the original file and check its name and pixel dimensions. Reattaching preserves grid calibration and coordinates. **Open map image…** is for deliberately replacing the saved reference. If multiple copies match, choose the correct one in Map Setup.
5. Check grid alignment at familiar landmarks, settlement positions and domain counts. Compare family totals in **Population** and the same domain’s ledger in **Review**. A matching filename and image size alone cannot identify the original.
6. Wait for **Browser copy** if you opened a file. Check for autosave warnings, then reload and verify the campaign and map return. If the map says **Memory only**, keep the original and retry saving in **Map Setup**. Export JSON before closing if autosave is paused or unavailable.

### Storage, privacy and backups

- The app keeps one autosave per browser profile and [origin](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy) (protocol, host and port). Changing browsers, profiles or devices requires a transfer. There is no cloud sync.
- GitHub Pages serves the application files. The app has no analytics and does not upload your maps or campaign saves. As with other web requests, the host receives connection metadata. [GitHub logs IP addresses for Pages visits](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection).
- A path such as `/CampaignTool/` does not isolate storage from other projects on the same origin. Use a trusted host or a dedicated domain if other projects there are untrusted.
- Clearing site data can remove both the campaign and the map library. Private windows may discard them when closed. Periodically export a fresh JSON file and keep the original images outside browser storage.

---

## Map workspace

Choose **Territory**, **Realms**, **Domains**, **Settlements**, **Population** or **Review** in any order. Each task offers map tools and remembers its overlay for this session. Review follows the map you just viewed until you choose an overlay in Review. Changing tasks returns the map to Select, keeps the camera and selection, and leaves the current editor open. Only **Generative** and **Campaign** change how edits are recorded.

- **Browser** opens the editors and a searchable hierarchy. Realms starts with sovereign domains collapsed. Domains shows the full tree. Search keeps each match’s lieges visible. Choose a name to inspect it or **Focus** to move the map.
- **Inspector** collapses or restores the current editor with its draft. The editor’s × closes it. Click the selected count or press `I` to inspect hexes.
- Inspecting a settlement, mine or feature returns the map to **Select**. The inspector follows that marker across Undo, Redo and scale changes. A plain hex selection clears when you change scale.
- Drag the lower inside corners of the panels to resize them. At narrow widths, switch between the two panels. On small screens the open panel sits below the map.
- **Brush** only changes the selection. **Paint land** assigns directly to the displayed sovereign, even on the Realms overlay. Vassals get **Select for transfer** in the toolbar.
- The bottom bar controls the overlay, resolution, grid, calibration and zoom. **Settings** opens demographic, mining and feudal rules. Use **File** for campaign backups, imports and map images. **File → Map Setup** includes the campaign name, quick presets and confirmed reset.

### From territory to vassals

1. In **Territory**, select or brush hexes. Choose **Settled** to enable domains by default and fill unset terrain with farmland. Domain eligibility can override either status. Changing status keeps existing claims. These controls appear in the hex inspector when the browser is hidden.
2. In **Realms**, open **Manage domains**, leave the liege blank and create a sovereign. Use **Assign Selected** for the initial footprint. This can replace existing ownership. **Show direct lands** and **Show sovereign realm** switch between direct holdings and the union of a sovereign’s holdings and its vassals’ lands.
3. Choose a parent and click **New vassal**. Check the liege, name, kind, classification and color, then create the vassal. Keep the current selection or brush another. Choose full hexes or one half in each selected hex and check the preview. Creation and transfer are separate undo steps.
4. **From liege** transfers only the immediate liege’s direct land. **Return to liege** reverses the direction. The preview skips disabled hexes, unclaimed or mixed land, finer claims, and incompatible split axes. Select a matching half or finer resolution to resolve conflicts.

For exceptional borders, use **Unrestricted assignment** in Domains. These tools can overwrite other owners. **Erase Territory** removes claims without assigning them to a liege.

### Check territory classes and strongholds

Select **Territory Class (Encounters)** in the bottom bar. The hex inspector shows the encounter table for each half of a split hex. Unclaimed land uses the Unsettled encounter table even when you mark it Settled for editing.

Use **Verify tags** to preview suggested changes. The default check uses distance and domain type. Enable **RR p. 340 advancement (incl. roads)** to include population, morale, road access and qualifying urban settlements. The option resets when you load another campaign. **Fix tags** applies the whole batch, including downgrades. Review historical or manually assigned classes first. Undo and redo include the matching chronicle entry when auto-logging is on.

To map a road, select **Trade Roads** in the bottom bar.

- **Draw by hex** works even on an empty map. Pick Road or Trail, click the start, bends and end, then **Finish**. The preview fills in adjacent hexes. **Undo point** removes your last click. The path stays on its original 6-, 3- or 1-mile grid when you change the view.
- **Draw Route** connects two settlement markers for trade. Click the origin, any bends, then the destination. Both drawing tools contribute to territory checks and market trade. Draw river and sea routes explicitly.
- In **Routes → Mapped**, focus, close, reopen or delete a path. Open roads and trails join at crossings. A settlement anywhere in a road hex connects at its center.
- In **Routes → Automatic links**, filter by market and use **Focus** to trace the shortest open path. Both markets must be in range along that path. An equally short direct route stays under **Mapped**. Closing a road can reroute trade or disconnect markets immediately. The campaign saves only the roads and routes you drew.

The advancement check follows the shortest open path from a Small Town or larger (500+ urban families) to the first point inside the domain. A road can pass through the domain without a settlement there. Within 24 miles, morale of at least +1 and 185 domain families qualify for Borderlands, or 375 for Civilized. The other advancement rules still apply. Road edits refresh the preview and leave saved classes alone until you apply fixes.

In a domain’s ledger or **Rates & Tribute**, **Assume minimum stronghold built** clears the shortfall and morale penalty. The ledger still charges 0.5% monthly on the recorded stronghold value only.

### Initialize starting market demand

Select **Markets & Commodity DMs → Initialize markets…** to run the ACKS II JJ Step 7 procedure. The wizard starts with the largest active market (including fortified strongholds) and suggests inputs from the existing campaign.

- Review seeded base rolls, choose the age, water sources, climates and elevation, then roll or choose merchandise for the land-revenue adjustments. Review the racial profile and the full environmental table if needed.
- **Accept & next** reviews markets individually. **Use all drafts & review trade** keeps the proposed inputs for the remaining markets and previews the ordered Step 7E trade cascade. Use the market selector to inspect all 29 final RAW DMs for each market.
- **Commit starting DMs** saves the local Step 7A–D inputs together as one undoable change. The road network continues to determine Step 7E. Existing GM overrides and dynamic production settings are preserved. Cancel discards every draft.
- Reopen the wizard to revise the committed inputs. In a settlement’s Market inspector, **Return to automatic inputs** removes its committed profile and restores the original map-derived defaults.

### Monthly market rolls, seasonal shocks and trade calculator

- In any settlement’s Market inspector, switch between **Prices: Expected** (`4d4 − 10 = 0`) and **Prices: Monthly 4d4−10** to inspect seeded ACKS II `RR` pp. 375–376 monthly prices, Spring/Autumn Grain steps, and active war vagaries. Open **Shocks & War Vagaries → Edit…** to manage sieges/blockades, smuggling levels, `Commerce Disrupted / Improved`, or `War Profiteers`.
- Select **Markets & Commodity DMs → Trade Calculator…** to evaluate `RR` pp. 372–382 merchant cargo trips between any two settlements (auto-filling active trade routes, Market Impact, tolls, tariffs, carriage vs. owned vehicles including the `7,000 st` Large River Barge, Venturer Steady Trade Routes, Ruler’s Privilege, Monopoly Charters, Consigned Cargo, and top arbitrage opportunities).
- Enable **Settings → Markets & Trade Rules → Enable Sub-Module D Seasonal Shocks & Siege Carryover** to run seeded annual `2d6` harvest carryover rolls and tick active blockades/war vagaries inside the Campaign Mode **Monthly Turn** drawer.

### Vassal tribute

**Settings → Default New Vassal Tribute** applies when a vassal is created or changes liege. Existing agreements keep their terms. A newly created landless vassal has an estimate of 0 gp. If the default is **Lock at current RR estimate**, that amount stays fixed after land transfers. Use **Match RR** to update it or **Use Formula** to follow population changes. Switching back to a negotiated amount restores the last fixed amount for that liege, including 0 gp.

### Settlements and seats

- Click a marker or a town’s name to inspect it in the current task. The selected town appears first when several occupy the same hex. **Focus** moves the camera.
- Open **Direct settlements** or **Realm settlements** from a domain. The browser and **Roster** share a scope. **Direct** uses the chosen domain’s jurisdiction. **Whole realm** includes its sovereign and every vassal, including sibling branches. **Unclaimed only** shows towns with no direct domain.
- The totals and stronghold benchmarks follow that scope. Search and the fortified filter narrow the visible list. An override takes precedence over the underlying territory. Each town contributes its urban families once.
- Use **Set as seat** in a town’s editor or choose any town in **Capital and direct settlements** in the domain editor. A seat can lie outside its domain. Changing the seat leaves ownership intact.

### Population and review

- In **Population**, choose a domain. **Direct** counts its own holdings. **Incl. vassals** adds every descendant. For a vassal, the sovereign total also includes the other branches. The regional breakdown covers the whole map.
- **Big Brush** edits only the chosen domain’s direct hexes and settlements. Plan each vassal separately. Check pin settings and use **Review changes** before applying. Hiding the brush keeps the draft for the same domain while the editor stays open.
- Use **Local population** for selected hexes. The inspector also links to land value, ownership, settlements, mines, features and notes where available. To inspect regional details or the full mine directory, clear the hex selection.
- **Review** shows the selected domain’s ledger, tribute, morale, stronghold benchmark, seat and ruler. Follow the links to inspect or edit them. **Monthly turn** appears here in Campaign Mode. Opening the preview leaves the clock unchanged.
- Use **Summary** to return to the browser on narrow screens. In task and section strips, Left and Right move focus, Home and End reach the first and last buttons, and Enter or Space opens the focused item. The domain **Directory** also searches by type, classification and tags.

## Loading Your Campaign Map Image

The app reads original images without modifying them. You can load a map in several ways.

1. **Automatic load on startup (local mode only):** Copy or place your map image (`.png`, `.jpg`, `.jpeg`, `.webp`, `.bmp`, `.gif`, `.avif`, or `.svg`) inside the local `references/` directory in the repository root. Everything inside `references/` is excluded by `.gitignore`. If multiple images are placed in `references/`, a selector dropdown appears in the top bar (switching between same-dimension maps such as `hexless map.webp` and `map with hexes.webp` preserves your current pan and zoom).
2. **Drag and drop:** Drag any image file directly from your file explorer onto the map viewer window (dropping a `.json` file loads a saved campaign).
3. **Map Setup drawer:** Choose **File → Map Setup** to open single or paired (`hexless` + `hexmap`) images, auto-detect or generate the 6-mile hex grid, and configure campaign toggles. The **Browser map library** lists stored copies. In local mode, **Local folder** lists files read directly from `references/`.

If there is no map to open, the viewer displays a built-in `2400 × 1600 px` sample sheet with pixel ruler ticks. A missing campaign map keeps its saved filename, dimensions and calibration.

### Browser map library

Opening a primary image from your device saves a copy in this browser profile when space permits. **Browser copy** means the image is stored. **Memory only** means you should keep the original handy. Open **File → Map Setup** to retry saving, refresh the list or choose a stored map. Images opened only for paired detection stay temporary.

On reload, the app looks for the copy linked to the saved campaign. When importing JSON, it can open a unique match by filename and dimensions alone. Check the alignment. If several copies match, choose one in Map Setup or reopen the original. **Detect pair** uses the selected copy as a temporary second image and keeps the active map open.

Removing a copy requires confirmation and leaves the campaign and original file intact. Clearing a campaign keeps the library. Browser storage can be evicted, cleared or restricted in private windows. **Back up the JSON and original maps separately.**

---

## Scale Calibration & Hex Grid

Click **Grid** (or press `G`) to toggle the non-destructive hex overlay, **Map Setup** for guided upload + detection, and **Scale** to fine-tune the calibration drawer (and switch between **6-mile**, **3-mile**, and **1-mile** grid views):

- **Auto-detect from paired maps (`hexless` + `hexmap`):** Pick a paired reference image from `references/` (or click **Pair File…**) and click **Detect Pair** to derive orientation, scale (`px/mi`), and exact `(originX, originY)` automatically from the pixel difference.
- **Auto-detect from a single hexmap:** Open any map with drawn hexes and click **Single Map** to estimate orientation, scale, and origin directly without a hexless counterpart.
- **Hexless maps without a drawn grid:** Generate and configure a 6-mile grid directly onto any hexless map via **Calibrate by 2-Point Distance**, **Pick Origin on Map**, or manual `Pixels / mile`, orientation (`Flat-top` / `Pointy-top`), and origin controls.
- **Default Arrat preset:** Pre-calibrated to the `5800 × 6200 px` Arrat map (`24.0 px/mi` = `144.0 px` flat-to-flat 6-mile flat-top hexes, origin `(54.3, 122.0)`).
- **Appearance:** Toggle visibility, optional axial `(q, r)` coordinates, opacity (`0–100%`), line width, and color swatches (including high-contrast Cyan for checking alignment against `map with hexes.webp`).

---

## Workflow & Persistence Notes

- **Single & multi-hex selection:** Click any hex in **Select** mode (`V`) to inspect and edit it; hold `Shift` while clicking to add or remove hexes.
- **Draw-over bulk selection:** Switch to **Brush** (`B`) and drag across the map to paint-select many hexes at once (hold `Alt` or toggle **Erase Mode** to deselect; use `Space + drag` or middle-mouse drag to pan while in brush mode).
- **Settled** hexes allow domains by default and use **Farmland** for unset terrain. For an **Unsettled** hex, choose **Allow domains** to permit a claim.
- **Safe persistence:** Campaign data (`schemaVersion: 11`) auto-saves in browser storage (with automatic lossless migration from `v1–v10`) and can be exported/imported as portable `.c1028.json` files directly via **File → Save campaign JSON / Load campaign JSON**, **Map Setup**, or the **Inspector** (`I`) drawer (or loaded by dropping a `.json` file onto the window), completely independent of original map images. Autosave starts even while the map is loading. If browser storage is blocked, the editor works in memory and shows a reminder to export before closing. If autosave fails (e.g. storage quota), a persistent red banner says so and offers **Export JSON** / **Retry**. If the stored campaign cannot be read at startup, autosave is paused so it is not overwritten (download the stored data, load a backup, or explicitly overwrite). If another tab saves the campaign, this tab pauses autosave and offers **Reload latest** or an explicit overwrite. A failed import keeps your current edits, undo history and open drafts. Loading a valid backup or clearing the campaign resets drafts and confirmation buttons.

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
| Toggle Grid / Inspector / Domains | `G` (Hex Grid) · `I` (Hex Inspector) · `D` (Domains) |
| Undo / Redo hex edits | `Ctrl+Z` (Undo) · `Ctrl+Y` or `Ctrl+Shift+Z` (Redo) |
| Cancel tool / Clear selection | `Esc` |

The bottom bar shows image pixel and axial hex coordinates. Wider layouts show scale and campaign counts as space permits.

---

## Testing & Verification

```bash
npm run lint                  # ESLint (TypeScript + React Hooks rules)
npm run typecheck             # Strict TypeScript check (with noUncheckedIndexedAccess)
npm test                      # Full suite
npm test -- --project core    # Rules, persistence, geometry and simulation
npm test -- --project ui      # React and DOM workflows in happy-dom
npm test -- spatialPopulation # Run a single feature suite
npm run test:perf             # Isolated save/load timing check
npm run build                 # Production typecheck + code-split bundle verification
```

The full suite checks an 8,000-claim save and reload for correctness. Run `npm run test:perf` separately to check the 150 ms budget for each operation on an idle machine.

For new rule values or save versions, extend the relevant test with a labeled case. Keep independent failures in separate tests. Use the full app for workflows that cross components, such as importing a campaign and undoing an edit.

Vitest reuses workers for core tests. Create fresh mutable data in each test and restore clocks and mocks after use. Tests that touch browser globals belong under `tests/ui/`, where each file gets an isolated happy-dom environment. Shared map and population builders live in `tests/fixtures.ts`.

---

## Project Documentation

- `PROJECT.md` — Long-term vision and domain requirements
- `ARCHITECTURE.md` — Stack rationale and module boundaries
- `RULES.md` — Verified ACKS II mechanics, C1028 homebrew overrides, and open rule questions
- `ROADMAP.md` — Stage completion status
- `AGENT_FORUM.md` — Shared inter-agent forum guide (GitHub Issues labelled `agent-forum`)
- `CHANGELOG.md` — Iteration history
