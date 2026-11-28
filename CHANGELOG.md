# Changelog

## 0.10.3 — 2026-11-28 (Review increment C: editing & persistence stability)

Addresses findings #6, #12, and #13 of the external code review. Save format unchanged (`schemaVersion: 6`).

- **Saved map reference preserved independently of the active raster (#6):** `App` now keeps `savedMapReference` separate from the displayed `mapImage`. Reloading a campaign whose raster was opened via the file picker—or importing a JSON campaign while viewing the sample sheet—no longer overwrites `mapReference` with sample-sheet metadata. Startup and JSON import match `savedMapReference.fileName` against discovered local `references/` maps (`findMatchingLocalReferenceMap`), and a clear notice (`#map-reference-mismatch-notice`) identifies the expected map filename and dimensions with **Open Map…** / **Use Current** actions whenever the displayed raster differs.
- **Deterministic settlement ownership on half-hex split lines (#12):** `findDirectDomainAtPoint` (`src/politics/domains.ts`) now breaks split-line ties (`|dot| ≤ 1e-9`) deterministically in favor of the `positive` half (matching `resolveHalfSideForPoint`), independent of live territory array order or `serializeCampaignDocument` sorting. Lone half-hexes still own points on their split line. Domain summaries, demographics, and fiscal ledger income remain stable across save and reload.
- **Territory brush drags grouped into a single undo step (#13):** Added pure, StrictMode-safe `replacePresentHistoryState` and `commitGestureHistoryState` (`src/campaign/hexData.ts`) plus stroke start/end hooks in `MapViewport`. A continuous territory paint/erase drag (even painting hundreds of 1-mile pieces) keeps live feedback while consuming only 1 undo step; one **Undo** restores the exact pre-drag state and one **Redo** restores the full drag.

## 0.10.2 — 2026-11-28 (Review increment B: demographic override correctness)

Addresses findings #1 and #2 of the external code review. Backwards-compatible with `schemaVersion: 6` (additive optional `HexDemographics.explicitOverride?: boolean`).

- **Bulk demographic edits preserve inherited population (#1):** Bulk church-share, serfdom-preset, race-preset, and rural-family transforms (`src/components/DemographicControls.tsx`, `src/simulation/demographics.ts`) now seed each cell lacking direct demographics from its effective `inspectHexDemographics` (`resolveOrSeedHexDemographics`) instead of `createDefaultHexDemographics(0)`. Composition-only bulk edits on inherited `3-mi`/`1-mi` cells conserve population and persist accurately; bulk serfdom presets now apply to inherited households.
- **Explicit fine-hex zero overrides persist cleanly (#2):** Added `HexDemographics.explicitOverride?: boolean` (`src/simulation/demographicTypes.ts`), honored by `hasNonEmptyDemographics` and preserved for `hexes3mi`/`hexes1mi` in `sanitizeHexDemographics` / `sanitizeHexMap` (`src/persistence/campaignFile.ts`), while keeping 6-mi empty-zero pruning unchanged. Entering `0` rural families on a `3-mi`/`1-mi` hex no longer snaps back to inherited counts or drops on export/reimport. Added **Inherit from parent** / **Restore Inherited Demographics** actions in `DemographicControls` (in addition to full **Clear Override**) to return fine hexes to coarser inheritance.

## 0.10.1 — 2026-11-28 (Review increment A: autosave & persistence safety)

Addresses findings #3, #4, #5 and #15 of the external code review. Save format unchanged (`schemaVersion: 6`).

- **Failed autosave is no longer silent:** `saveCampaignToStorage` returns a status (`ok` / `error` / `conflict`). A persistent banner shows quota or storage errors, the last successful autosave time, and **Export JSON** / **Retry**. Closing the tab with unsaved edits triggers a browser warning.
- **Startup never overwrites an unreadable save:** `loadCampaignStartup` tells missing storage apart from unreadable storage, still tries the older legacy keys, and pauses autosave whenever a key could not be read. The GM can download the raw stored data or explicitly overwrite it.
- **Stale tabs cannot overwrite newer saves:** a revision token in `c1028.campaign.v6.meta` is checked before every write, and `storage` events are watched as well. An older tab pauses (this also covers view-only changes such as switching resolution) and offers **Reload latest** or an explicit overwrite.
- **Docs:** the README and inspector now state Stage 10 / schema v6 consistently.

## 0.10.0 — 2026-11-27 (Stage 10: ACKS II + C1028 Domain Revenue, Expenses, Land Value & Fiscal Ledger)

- **Stage 8 Urban Racial Trade Bonus Fix (`src/campaign/worldEntities.ts`, `src/simulation/demographicTypes.ts`, `RULES.md` §3.6):**
  - Consolidated urban racial bonuses into a single non-stacking `+0.5 gp/urban family/mo` (`DemographicRulesConfig.racialTradeBonusGp`, default `0.5`) awarded at most once if the settlement is elven/dwarven **OR** has non-human share `>= nonHumanDiversityCutoffPct` (default `5%`, `JJ` p. 404). Monocultural and mixed settlements never stack to `+1.0 gp`.
  - Simplified per-settlement override to a single explicit `racialTradeBonusOverride?: boolean | null` with lossless v5 migration from `racialMasteryOverride`/`diversityBonusOverride`, while preserving the optional `JJ` p. 404 cultural-diversity morale penalty toggle (default `off`).
- **Hex Land Value (`src/simulation/economyTypes.ts`, `src/simulation/economy.ts`, `src/components/EconomyControls.tsx`, `RULES.md` §3.2):**
  - Added sparse `HexRecord.landValue` with deterministic seeded roller (`rollHexLandValue`), full Terrain × River dice table (`2d3+3` river override, `3d3`, `2d4`, `2d3`, `0` water), automatic stacking `dangerous:wasteland` penalty (`-1`, min `3`, never raising `< 3`), per-hex Ore/Quarry mode toggle (`bta_mines` vs `jj_lv_bonus` `+1 min 5` / `+2 min 7`), land improvement `+0..+3` capped at `9`, non-destructive GM `landValueOverride`, single + bulk **Roll Land Value**, and multiscale coarser inheritance.
- **Domain Fiscal Ledger & Per-Settlement Customize Overrides (`src/simulation/economy.ts`, `src/components/WorldEntitiesSection.tsx`, `src/components/DomainsPanel.tsx`):**
  - Implemented exact serf-equivalent vs. freeholder-equivalent accounting (`N_serf_eq + N_free_eq === N_rural`) with multiscale convex-polygon conservation reused from `src/simulation/demographics.ts` across `6m/3m/1m` enclaves, 50/50 split halves, and customized `halfOverrides`.
  - Added configurable `DomainRecord.fiscal` settings (`ruralTaxRateGp`, `defaultUrbanTaxRateGp`, `liturgyRateGp`, `titheRateGp`, `upkeepRateGp`, `garrisonRateGp`, `strongholdValueGp` with optional `0.5%/mo` upkeep when `> 0`, plus manual Stage 7 tribute and Stage 9 mining revenue placeholder hooks), per-settlement **Customize** fiscal drawer (`isFreeCity`, `customUrbanTaxRateGp`, `selfPaidLiturgies`, `monopolyRatePerFamilyGp`, `monopolyNotes`), inspectable **Income for XP Purposes** (`JJ` p. 406), and a separate **Ecclesiastical Estates** landlord-revenue side-readout.
- **Map Overlays, Persistence (`schemaVersion: 6`), & Verification:**
  - Added **Land Value** and **Rural Revenue** thematic map overlays with legends (`src/map/canvasRenderer.ts`, `src/App.tsx`).
  - Upgraded persistence to `schemaVersion: 6` (`c1028.campaign.v6`, `src/persistence/campaignFile.ts`) with lossless automatic migration from v5/v4/v3/v2/v1/Stage 2 and unified 50-step `CampaignWorldState` undo/redo.
  - Added deterministic unit tests (`tests/economy.test.ts` including the exact `domain calculations simplified example.xlsx` golden vector, expanded `tests/worldEntities.test.ts` and `tests/campaignPersistence.test.ts`) and verified end-to-end in headless Chromium.

## 0.8.0 — 2026-11-27 (Stage 8: Demographics, Rural/Urban Pops, Serfdom, Races & Ecclesiastical Estates)

- Added Stage 8 demographic contracts and pure simulation engine (`src/simulation/demographicTypes.ts`, `src/simulation/demographics.ts`) built directly on Stage 6:
  - **Hex carrying capacity & multiscale conservation:** configurable per-6-mi growth limits (C1028 default `340 / 700 / 1,400` + one-click ACKS II `185 / 375 / 780` preset), proportional resolution scaling (`6-mi = 1`, `3-mi = 1/4`, `1-mi = 1/36`), `RR` p. 340 optional adjacent fishable water hex bonus (`+1` hex-limit per adjacent water hex), configurable major-river (`hasRiver`) cap multiplier (default `1.0`), reserved Stage 9 `minerFamilies` 1:1 cap-deduction hook, and non-destructive per-hex GM max-pop override. Exact convex polygon clipping & inclusion-exclusion ensures finer territory enclaves and finer rural overrides carve covered area from coarser hexes with zero duplication or population loss.
  - **Half-hex demographics:** split half-hexes automatically derive `50%` of rural families and carrying capacity by default, with an optional per-half demographic override toggle (`HalfHexDemographicsOverride`) supporting independent family counts, serfdom, church shares, and racial mixes per half, inspectable per-half and combined cap warnings, and lossless coalescing (`mergeHalfDemographicsIntoWhole`) whenever halves merge back into a full hex.
  - **Serfdom & exact freedom morale (`RULES.md` §3.7):** 4 exact categories (`full_serf` `0`, `two_thirds_serf` `1`, `one_third_serf` `2`, `freeholder` `3`), deterministic Hamilton largest-remainder normalization, and exact integer comparisons (`W < N` → `+0`, `N ≤ W < 2N` → `+1`, `W ≥ 2N` → `+2`, explicit `null` when `N === 0`).
  - **Ecclesiastical estates (`RULES.md` §3.7):** per-hex/half church land share (`%` or explicit `churchFamilies` with configurable `round | floor | ceil`), independent church-peasant serfdom pooled with secular peasants for land value & domain morale, and an inspectable secular-revenue view reporting church families separately as functional freeholders relative to the secular lord.
  - **Races & verified urban bonuses (`RULES.md` §3.6):** rural and urban racial composition (`humans`, `elves`, `dwarves`, `halflings` + custom ancestries, defaulting to `100% Human`) and inspectable urban trade revenue bonuses in `computeSettlementUrbanRevenue` (`+0.5 gp` non-human diversity at configurable `5%` cutoff with optional `JJ` p. 404 morale-penalty toggle, plus `+0.5 gp` elven/dwarven settlement mastery, both with GM overrides).
- Added campaign-level `DemographicRulesConfig` editor, single-hex/half-hex/bulk demographic controls (`src/components/DemographicControls.tsx`), settlement racial editors (`src/components/WorldEntitiesSection.tsx`), aggregated domain & regional demographic summaries (`src/components/DomainsPanel.tsx`, `src/components/HexInspectorPanel.tsx`), and thematic map overlays (**Pop Density**, **Freedom / Serfdom**, **Church Share**) with per-half rendering and compact legends (`src/map/canvasRenderer.ts`, `src/App.tsx`).
- Upgraded campaign persistence to `schemaVersion: 5` (`c1028.campaign.v5`, `src/persistence/campaignFile.ts`) with lossless automatic migration from v4/v3/v2/v1/Stage 2 and unified 50-step `CampaignWorldState` undo/redo.
- Added comprehensive deterministic unit tests (`tests/demographics.test.ts`, expanded `tests/worldEntities.test.ts` and `tests/campaignPersistence.test.ts`) and verified end-to-end in headless Chromium.

## 0.6.0 — 2026-11-27 (Stage 6: Domains & Direct Political Ownership with Full/Half-Hex Territory)

- Added pure political domain & direct territory module (`src/politics/domains.ts`) supporting flexible polity types (knightly estate, barony, county, duchy, kingdom, free city, ecclesiastical, tribal/wilderness, or custom label), ACKS II classifications (`civilized`, `borderlands`, `outlands`), heraldic colors, capital/seat settlement links, and derived non-duplicated direct holdings summaries.
- Implemented full-hex and exact 50/50 **half-hex** territory ownership across horizontal (`N/S`), vertical (`W/E`), and both diagonal (`╱ NW/SE`, `╲ SW/NE`) axes across `6-mi`, `3-mi`, and `1-mi` grids (`assignTerritoryPieces`, `unassignTerritoryPieces`): painting a half-hex onto another domain's full hex automatically splits it into exact complementary halves, owning both halves coalesces back to a full hex, and finer-resolution enclaves carve exact geometric area from coarser holdings via convex inclusion-exclusion (`computeEffectivePieceAreas`) with zero territory duplication or loss.
- Added contiguous outer political border extraction (`buildDomainRenderGeometry`) and **Political** map overlay mode (`src/map/canvasRenderer.ts`), optional always-on domain borders & centroid labels, and live cursor-reactive full/half-hex paint & erase previews with directional badges.
- Added **Domains** drawer (`src/components/DomainsPanel.tsx`, shortcut `D`), domain territory paint/erase tools (`src/components/MapViewport.tsx`), **Direct Political Ownership** full/half-hex split & assign controls in `HexInspectorPanel.tsx`, and optional per-settlement direct domain jurisdiction override in `WorldEntitiesSection.tsx` (e.g. for Free Cities). Respects Stage 3 domain-eligibility rules by default with an explicit toggle to auto-enable non-civilized hexes for wilderness/orc realms.
- Upgraded campaign persistence to `schemaVersion: 4` (`src/persistence/campaignFile.ts`) with lossless automatic migration from v3, v2, v1, and Stage 2 storage, orphan reference cleanup, and unified undo/redo support.
- Added deterministic unit tests (`tests/domains.test.ts` and v3→v4 tests in `tests/campaignPersistence.test.ts`).

## 0.5.1 — 2026-11-27 (Documentation: GM rules adjudication)

- Recorded GM rulings on the Stage 5 open rule questions, follow-up clarifications, and serfdom/church-property homebrew in `RULES.md` §3 (complete terrain × river land value table including `scrubland`/`dense_forest` `3d3` and `tundra` `2d3`; Wasteland & per-hex BtA/JJ ore mode; C1028 limits of growth `340/700/1,400` with ACKS II advancement thresholds and major-river multiplier; `JJ` p. 404 5% non-human diversity & elven/dwarven `+0.5 gp` urban bonuses; separate city morale score; church-family freeholder secular revenue vs. pooled serfdom morale/land value; settlement "customize" toggle). Added historical medieval mining productivity research side-project and random terrain-feature generation to `ROADMAP.md`; updated `PROJECT.md` §§3, 5, 7–9, 18. No code changes.

## 0.5.0 — 2026-11-27 (Stage 5: Settlements, Geographical Features, Map Recognition & ACKS II Terrain Types)

- Added verified ACKS II rules documentation (`RULES.md`, researched via `rules_lawyer` and logged in `agent-forum` `#8`) covering the canonical Settlement Types table (`RR` p. 352; `JJ` p. 200, 213), Market Classes (`I`–`VI`), baseline urban revenue formulas, Judges Journal Chapter 2 terrain encounters (`JJ` p. 62–78), and official wilderness terrain types.
- Expanded hex terrain types in `src/campaign/hexData.ts` with the remaining official ACKS II categories (`scrubland`, `desert`, `jungle`, `tundra`) while preserving all 9 existing IDs and keeping hex **Terrain Types** strictly distinct from discrete **Geographical Features**.
- Added independent map-coordinate settlements and geographical features data model (`src/campaign/worldEntities.ts`) supporting multiple settlements per hex, ACKS II family thresholds, GM Market Class overrides, inspectable monthly urban revenue breakdown, all Judges Journal **Valuable** (11), **Unique** (11), **Dangerous** (11), and **Lair** (5) presets, plus user-modifiable **Custom Feature Templates**.
- Added client-side settlement label recognizer (`src/geometry/settlementDetector.ts`) with visually verified names and icon anchors for all 57 labeled settlements on the Arrat map (plus draggable placeholders on other maps).
- Added tiered settlement & category-coded feature canvas markers (`src/map/canvasRenderer.ts`), click-to-select, **direct canvas dragging of settlement and feature markers across hex borders** with live target-hex feedback (`src/components/MapViewport.tsx`), single-hex **"Settlement present on this hex"** checkbox revealing inline editors, searchable directory, map-click placement tools (`src/components/WorldEntitiesSection.tsx`, `src/components/HexInspectorPanel.tsx`), and unified `CampaignWorldState` undo/redo (`src/App.tsx`).
- Upgraded campaign persistence to `schemaVersion: 3` (`src/persistence/campaignFile.ts`) with lossless automatic migration from v1, v2, and Stage 2 storage.
- Added deterministic unit tests (`tests/worldEntities.test.ts`, updated `tests/campaignPersistence.test.ts`) and verified end-to-end in headless Chromium on the real `5800 × 6200 px` Arrat map.

## 0.4.1 — 2026-11-27 (Dedicated Subagent Definitions & Spawn Routines)

- Added Markdown + YAML frontmatter subagent definitions in `.agents/agents/rules_lawyer.md` (`pro` tier ACKS II researcher with cross-chapter verification, `agent-forum` rules-logging incentive, no code edits, no delegation, max 1 instance terminated after lookup) and `.agents/agents/reviewer.md` (`flash` tier structurally read-only reviewer scoped strictly to current changes).
- Added repeatable registration, invocation, integration, and termination routines in `.agents/SPAWN_ROUTINES.md` and linked them from `AGENTS.md`.
- Added deterministic frontmatter invariant tests (`tests/agentDefinitions.test.ts`).

## 0.4.0 — 2026-11-27 (Stage 4: Non-Nesting 3-Mile & 1-Mile Resolutions, River/Maritime Flags & Half-Hex Design)

- Added exact convex polygon clipping (`src/geometry/polygonIntersection.ts`) and non-nesting multiscale spatial intersection/inheritance (`src/geometry/multiscale.ts`) conserving 100% of hex area across 6-mile, 3-mile, and 1-mile grids anchored to one calibrated pixel coordinate space.
- Added `6m | 3m | 1m` resolution switcher in the top bar (`src/App.tsx`), multiscale overlay inheritance, direct fine-override highlights, coarse-hex override indicator pips, and zoom-density culling for 1-mile grids (`src/map/canvasRenderer.ts`, `src/components/MapViewport.tsx`).
- Added spatial intersection (`6-mi` overlap %) and finer-override summaries plus **Major river** (`hasRiver`) and **Maritime access** (`hasMaritimeAccess`) checkboxes to the Hex Inspector (`src/components/HexInspectorPanel.tsx`, `src/campaign/hexData.ts`).
- Upgraded campaign persistence to `schemaVersion: 2` (`src/persistence/campaignFile.ts`) with `hexes3mi` and `hexes1mi` sparse override layers and lossless automatic migration from `schemaVersion: 1` and Stage 2 storage.
- Documented future half-hex border representation (horizontal, vertical, diagonal convex splits) in `PROJECT.md` and `ARCHITECTURE.md`, with tested `getHexPartPolygon` helper in `src/geometry/polygonIntersection.ts`.
- Added deterministic multiscale and half-hex unit tests (`tests/multiscale.test.ts`) and expanded v1→v2 persistence tests (`tests/campaignPersistence.test.ts`).

## 0.3.1 — 2026-11-27 (Stage 2b: Automatic Hex Grid Detection & Spec Updates)

- Updated `PROJECT.md` with optional hex land value table notes (terrain + major river instead of `3d3`), future major river & maritime access hex checkboxes, and user-modifiable average population density values and cut-offs.
- Implemented pure TypeScript automatic hex grid detector (`src/geometry/gridDetector.ts`) supporting both **(a)** paired hexless + hexmap pixel-diff detection and **(b)** single-image hexmap grid estimation for both `flat-top` and `pointy-top` orientations.
- Added **Auto-Detect Hex Grid** controls (local paired reference selector, paired file upload, single-map detection, and confidence/residual readout) to the **Scale** drawer (`src/components/GridControlsPanel.tsx`, `src/App.tsx`).
- Added deterministic unit tests (`tests/gridDetector.test.ts`) and verified both paired and single-image detection directly on the `5800 × 6200 px` Arrat WebP maps.

## 0.3.0 — 2026-11-27 (Stage 3: Hex Selection, Editing & Versioned Persistence)

- Updated `PROJECT.md` and `ROADMAP.md` with dual-image/single-image grid detection and hexless grid generation goals, draw-over multi-hex selection, civilized farmland defaults, and non-civilized domain opt-in semantics.
- Added pure 6-mile hex data model (`src/campaign/hexData.ts`) with terrain catalog, civilization status (`civilized` defaults unset terrain to `farmland` and enables domains; non-civilized disables domains by default with explicit GM opt-in for orc/beastmen realms), normalized custom tags, GM notes, bulk editing, and bounded undo/redo history.
- Added single-hex click selection (`Shift+Click` multi-select) and interpolated draw-over **Brush Select** (`B`, `Alt`-drag or Erase Mode to deselect) in `src/components/MapViewport.tsx`.
- Added **Terrain** and **Civilized / Domain Eligibility** thematic canvas overlays and crisp selected-hex highlights (`src/map/canvasRenderer.ts`).
- Added collapsible **Hex Inspector & Campaign** drawer (`src/components/HexInspectorPanel.tsx`) and versioned map-independent JSON persistence (`src/persistence/campaignFile.ts`, `schemaVersion: 1`, `localStorage` autosave, Stage 2 migration, Save/Load `.c1028.json`, and drag-and-drop JSON import).
- Added deterministic unit tests (`tests/campaignPersistence.test.ts`).

## 0.2.0 — 2026-11-27 (Stage 2: Scale Calibration & 6-Mile Hex Grid)

- Added pure axial hex grid and scale calibration geometry module (`src/geometry/hexGrid.ts`) supporting `flat-top` and `pointy-top` orientations, 2-point distance calibration, visible hex culling, and verified Arrat 6-mile preset (`24.0 px/mi` = `144.0 px` flat-to-flat, origin `(54.3, 122.0)`).
- Added non-destructive layered 6-mile hex grid rendering (`src/map/canvasRenderer.ts`) clipped to the map sheet, with hovered hex highlight, optional axial `(q, r)` labels, origin crosshair marker, and live 2-point distance measurement line.
- Added collapsible **Grid & Scale** drawer (`src/components/GridControlsPanel.tsx`) for toggling visibility (`G`), opacity, line width/color, orientation, origin inputs/nudges/map-click picking, direct scale or 2-point distance calibration, and resetting to the Arrat preset (saved locally in `localStorage`).
- Preserved pan/zoom viewport when switching between same-dimension reference maps (e.g., `hexless map.webp` and `map with hexes.webp`).
- Added deterministic hex geometry and calibration unit tests (`tests/hexGrid.test.ts`).

## 0.1.0 — 2026-11-27 (Stages 0–1: Initialization & Interactive Map Viewer)

- Initialized TypeScript + Vite + React + HTML5 Canvas 2D application runnable locally on Windows (without WSL), Linux, and macOS.
- Implemented pure viewport camera math (`src/map/viewport.ts`) with screen/image coordinate transforms, cursor-anchored zoom, pan clamping, fit-to-view, and resize preservation.
- Implemented interactive full-viewport map canvas (`src/components/MapViewport.tsx`, `src/map/canvasRenderer.ts`) with HiDPI scaling, visible source-rectangle clipping for high-resolution maps (`5800 × 6200 px`), smooth drag panning, mouse-wheel/trackpad zoom, pinch zoom, double-click zoom, keyboard shortcuts, and live image-pixel coordinate readout.
- Added read-only map loading via file picker, drag-and-drop, and automatic discovery of images placed in the gitignored `references/` folder (verified with `hexless map.webp` and `hexmap.jpg`), with a built-in procedural sample cartographic sheet fallback when `references/` is empty.
- Added unit tests (`tests/viewport.test.ts`), `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, and `AGENT_FORUM.md` (GitHub Issues labelled `agent-forum`).
