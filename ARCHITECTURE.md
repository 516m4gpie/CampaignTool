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

## Immediate Architectural Boundaries (Stages 1–5)

Key boundaries are separated so spatial, political, and simulation stages can evolve independently:

- **Canonical world coordinate space (`src/map/viewport.ts`):**
  - All viewport math is pure, framework-agnostic TypeScript operating in **original map image pixel coordinates** `(0..width, 0..height)`.
  - Bidirectional `screenToImage` and `imageToScreen` transforms keep screen presentation separate from map coordinates.
- **Scale calibration & hex grid geometry (`src/geometry/hexGrid.ts`):**
  - Pure, deterministic TypeScript module defining `ScaleCalibration` (`pixelsPerMile`, optionally derived from a 2-point image-pixel distance measurement) and `HexGridConfig` (`hexMiles`, `orientation`, `originX`, `originY`, visibility/style).
  - Uses standard axial `(q, r)` coordinates with cube rounding (`axialRound`) and supports both `flat-top` and `pointy-top` regular hexagons.
- **Automatic hex grid detection (`src/geometry/gridDetector.ts`):**
  - Pure TypeScript signal-processing module (zero backend or native dependencies) operating on 1:1 native-pixel analysis crops (up to `2200 × 2200 px` centered) so even 36 MP+ maps stay fast and low-memory in browser memory.
  - Supports both **(a) paired detection** (coherence-filtered max-channel pixel subtraction between a hexless map and hex-overlay map) and **(b) single-image estimation** (thin-line straight-ridge projection separating hex edges from map artwork), with detrended autocorrelation, iterative fundamental-period reduction, two-pass OLS regression, and matched-filter orthogonal phase alignment for both `flat-top` and `pointy-top` orientations.
- **Map settlement label recognition (`src/geometry/settlementDetector.ts`):**
  - Pure client-side pixel segmentation scanning the loaded map canvas for crimson settlement label clusters (`detectRedLabelClustersFromRgba`) and matching them against the visually verified 57-settlement Arrat catalog (`ARRAT_RECOGNIZED_SETTLEMENTS`, storing both label centers and building-icon anchors) while creating draggable `"Detected Settlement #N"` placeholders on custom/other maps.
- **Multiscale spatial representation & aggregation (`src/geometry/polygonIntersection.ts`, `src/geometry/multiscale.ts`):**
  - **One anchored coordinate frame:** 6-mile (`144 px`), 3-mile (`72 px`), and 1-mile (`24 px`) grids all share the exact same `originX`, `originY`, `orientation`, and `pixelsPerMile` in original image-pixel space.
  - **Exact non-nesting geometry:** Regular hex grids at 6 / 3 / 1 miles do not form parent-child tilings (e.g., a 6-mile hex intersects 1 full centered 3-mile hex + 6 half-overlapping 3-mile hexes = exact `4.000` three-mile hexes). `clipConvexPolygon` (Sutherland–Hodgman) and `findIntersectingHexes` compute exact overlap area fractions $w(A \cap B) = \text{Area}(P_A \cap P_B) / \text{Area}(P_A)$ summing to `1.000000` across all overlapping target hexes, guaranteeing zero duplication or loss of territory, population, or resources.
  - **Hierarchical sparse overrides:** Campaign data is stored as one unified world in sparse layers (`hexes6mi` primary regional layer, plus sparse `hexes3mi` and `hexes1mi` overrides). Switching resolution never mutates or copies data: unedited finer hexes inherit from intersecting coarser hexes (exposing exact `%` overlaps when straddling boundaries), and editing a finer hex creates a sparse override while surfacing its coverage inside overlapping coarser hexes.
- **Domains & direct political ownership (`src/politics/domains.ts` — Stage 6):**
  - Models flexible polities (`DomainRecord`: knightly estate, barony, county, duchy, kingdom, free city, ecclesiastical territory, tribal/wilderness domain, or custom label) with ACKS II classification (`civilized` / `borderlands` / `outlands`), heraldic color, optional capital/seat settlement, tags, and GM notes.
  - Represents direct territorial holdings as `DomainTerritoryPiece` records combining resolution (`6` / `3` / `1` mile), axial coordinates `(q, r)`, and `HexPartSelector` (`{ kind: 'full' }` or `{ kind: 'half'; axis: 'horizontal' | 'vertical' | 'diag-ne-sw' | 'diag-nw-se'; side: 'negative' | 'positive' }`).
  - Enforces strict same-resolution non-overlap: assigning a half-hex onto another domain's full hex automatically splits it into exact complementary 50/50 halves; assigning the complementary half to the same domain coalesces both halves back into a full hex; erasing a half-hex carves out only that half.
  - Across resolutions (`1-mi` → `3-mi` → `6-mi`), finer-resolution enclaves carve exact geometric area out of overlapping coarser holdings via convex inclusion-exclusion (`computeEffectivePieceAreas`), guaranteeing zero territory duplication or loss. Direct settlement/feature attribution checks finest resolution first, with optional per-settlement `domainIdOverride` (e.g., for Free Cities).
  - Precomputes contiguous outer political border segments (`buildDomainRenderGeometry`) by cancelling shared interior edges between adjacent pieces of the same domain—tracing clean borders around full hexes and straight horizontal/vertical/diagonal half-hex cuts alike.
- **Hex geographic & civilization data (`src/campaign/hexData.ts`):**
  - Pure sparse `HexRecord` model keyed by canonical axial identifier `"${q},${r}"` within its resolution layer (`name`, `civilized`, `domainsEnabledOverride`, `terrain` across all official ACKS II terrain categories plus `farmland`/`dense_forest`/`water`, `hasRiver`, `hasMaritimeAccess`, `tags`, `notes`).
  - Strictly separates base hex **Terrain Type** from discrete **Geographical Features**.
  - Enforces the domain-eligibility invariant: `isHexDomainsEnabled(hex) = hex.domainsEnabledOverride ?? hex.civilized` (respected by default during domain territory assignment, with an explicit GM toggle to auto-enable non-civilized hexes for wilderness/orc realms).
- **Settlements & geographical features (`src/campaign/worldEntities.ts`):**
  - Independent map entities (`SettlementRecord`, `GeoFeatureRecord`, `CustomFeatureTemplate`) anchored by authoritative image pixel coordinates `(x, y)`. Containing hex at 6-mi / 3-mi / 1-mi resolution is always derived via `imagePointToHex`, so dragging any marker across hex borders or switching grid resolutions never desynchronizes, duplicates, or loses entities. Multiple settlements may occupy the same hex.
  - Implements the verified ACKS II Settlement Types table (`RR` p. 352; `JJ` p. 200, 213) with family population thresholds, Market Classes (`I`–`VI`), explicit GM `marketClassOverride`, optional `domainIdOverride`, and inspectable baseline monthly urban revenue (`computeSettlementUrbanRevenue`), plus all Judges Journal Chapter 2 **Valuable**, **Unique**, **Dangerous**, and **Lair** geographical features and user-modifiable custom templates.
- **Demographics, serfdom, ecclesiastical estates & races (`src/simulation/demographicTypes.ts`, `src/simulation/demographics.ts` — Stage 8):**
  - Hexes own rural population and carrying capacity (`340 / 700 / 1,400` C1028 defaults with one-click ACKS II `185 / 375 / 780` preset, scaled proportionally `1 / 1/4 / 1/36` across `6-mi / 3-mi / 1-mi`), supporting `RR` p. 340 optional littoral water hex bonus, configurable `hasRiver` multiplier, reserved Stage 9 `minerFamilies` deduction hook, and non-destructive per-hex GM max-pop override.
  - Supports clean default 50/50 rural derivation on split half-hexes plus optional independent per-half demographic overrides (`HalfHexDemographicsOverride`) with per-half/combined cap warnings and lossless coalescing back into whole hexes (`mergeHalfDemographicsIntoWhole`).
  - Uses exact convex polygon clipping & inclusion-exclusion across `6-mi / 3-mi / 1-mi` territories and finer rural overrides (`computeDomainDemographics`, `computeRegionalDemographicsSummary`) with explicit separation from urban `SettlementRecord.urbanFamilies`.
  - Implements exact integer freedom morale comparisons (`W = N_2/3 + 2·N_1/3 + 3·N_free` vs `N` and `2N`, explicit `null` for `N === 0`), church land share splitting (`round | floor | ceil`) with independent church serfdom (pooled for land value/morale; church reported separately as functional freeholders in secular revenue view), and rural/urban racial mixes with a single non-stacking `RULES.md` §3.6 urban racial trade bonus (`+0.5 gp` if elven/dwarven OR non-human share ≥ configurable `5%` cutoff, with single `racialTradeBonusOverride`).
- **Domain economy, land value & fiscal ledger (`src/simulation/economyTypes.ts`, `src/simulation/economy.ts` — Stage 10):**
  - Sparse per-hex `HexLandValueData` (`baseRoll`, `oreMode: 'bta_mines' | 'jj_lv_bonus'`, `jjOreGrade`, `improvementBonus` `0–3` capped at `9`, non-destructive `landValueOverride`) with deterministic seeded roller (`rollHexLandValue`), `RULES.md` §3.2 Terrain × River dice (`2d3+3` river override, `3d3`, `2d4`, `2d3`, `0` water), automatic stacking `dangerous:wasteland` penalty (`-1`, min `3`), and multiscale coarser-layer inheritance.
  - Exact serf-equivalent vs. freeholder-equivalent secular fiscal ledger (`computeDomainEconomies`) reusing `src/simulation/demographics.ts` convex-polygon inclusion-exclusion carving across `6-mi / 3-mi / 1-mi` territories, uncustomized 50/50 half-hexes, customized `halfOverrides`, and finer overrides with zero double-counting or loss.
  - Supports per-domain `DomainFiscalSettings` (tax/liturgy/tithe/upkeep/garrison rates, optional `strongholdValueGp` at `0.5%/mo` when `> 0`, manual Stage 7 tribute & Stage 9 mining hooks), per-settlement Customize overrides (`isFreeCity`, `customUrbanTaxRateGp`, `selfPaidLiturgies`, `monopolyRatePerFamilyGp` + `monopolyNotes`), `JJ` p. 406 **Income for XP Purposes**, and a strictly separate **Ecclesiastical Estates** landlord-revenue side-readout.
- **Versioned campaign persistence (`src/persistence/campaignFile.ts`):**
  - Independent of the original map image (`schemaVersion: 6`, `app: "C1028"`, `mapReference` metadata only, `calibration`, `grid`, sparse sorted `hexes6mi`/`hexes3mi`/`hexes1mi` with optional `demographics` & `landValue`, `settlements` with optional `raceComposition`, `racialTradeBonusOverride` & Customize fiscal overrides, `features`, `customFeatureTemplates`, `domains` with `fiscal` settings, `domainTerritories`, and `demographicRules`).
  - Supports deterministic JSON export/import with schema validation and orphan reference cleanup, browser `localStorage` autosave (`c1028.campaign.v6`), and lossless automatic migration from `schemaVersion: 5`, `4`, `3`, `2`, `1`, and Stage 2 storage (including folding v5 `racialMasteryOverride`/`diversityBonusOverride` into `racialTradeBonusOverride` and v5 bonus rules into `racialTradeBonusGp`).
- **Map & overlay rendering (`src/map/canvasRenderer.ts`):**
  - Stateless `renderMapViewport(...)` rendering the clipped raster map, multiscale thematic overlays (`Terrain`, `Political`, `Civilized`, `Pop Density`, `Freedom / Serfdom`, `Church Share`, `Land Value`, `Rural Revenue`, `None` — including per-half thematic rendering on customized half-hexes), batched active-resolution hex edges (auto-culled below `7 px` screen hex height), political fills + double-stroked contiguous outer borders + centered domain labels, live full-hex / half-hex brush previews with side badges (`N/S/W/E/NW/SE/SW/NE`), tiered brass settlement markers with fortification rings and Market Class labels, category-coded geometric feature markers, live entity drag tethers with target-hex badges, selection/hover highlights, and calibration tools, plus screen-space `hitTestWorldEntity`.
- **Read-only image loading (`src/map/imageLoader.ts` & `vite.config.ts`):**
  - Original map images are never mutated or copied into version control.
  - Read-only Vite middleware (`/__local-maps/`) discovers image files placed in the gitignored `references/` directory (with path-traversal validation); standard file picking and drag-and-drop handle arbitrary local map images and `.json` campaign files.
- **UI shell (`src/App.tsx`, `src/components/MapViewport.tsx`, `src/components/DomainsPanel.tsx`, `src/components/DemographicControls.tsx`, `src/components/EconomyControls.tsx`, `src/components/GridControlsPanel.tsx`, `src/components/HexInspectorPanel.tsx`, `src/components/WorldEntitiesSection.tsx`):**
  - Thin interactive shell managing pointer/wheel/keyboard input, `6m / 3m / 1m` resolution switching, interpolated brush hex selection, full-hex & half-hex domain territory painting/erasing, direct canvas dragging of settlement and feature markers across hexes, single-hex/half-hex/bulk demographics & Land Value editing, per-settlement Customize overrides, domain Monthly Fiscal Ledger & settings, campaign `DemographicRulesConfig` editing, unified 50-step `CampaignWorldState` undo/redo, and collapsible **Scale**, **Domains**, and **Inspector** drawers.

## Future Module Layout (Not Yet Implemented)

When later stages are authorized, new concerns will extend `src/politics/` and `src/simulation/`:
- `src/politics/` (Stage 7) — rulers, dynasties, titles, vassalage, feudal allegiance vs. direct landownership
- `src/simulation/` (Stages 9, 11–13) — ACKS II + medieval free-family mining, stochastic growth/morale simulation, time progression, and markets
