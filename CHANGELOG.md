# Changelog

## Unreleased — Campaign compatibility and tooling

- Enforce **Barbarian Clanhold (`RR` p. 353)** rural carrying capacity (`125` peasant families per 6-mile hex, configurable via optional `DemographicRulesConfig.barbarianMaxFamiliesPer6Mi`, omitted when default `125` for `a44526a` byte parity) and **Outlands** classification consistently across `computeHexCarryingCapacity`, `buildCapacityAtoms` (emitting separate half-atoms when a Barbarian Clanhold shares a split hex with a Regular Outlands domain), `inspectHexDemographics`, `evaluateHexOverlayDemographicsFast`, Domain Big Brush, Stage 11 monthly growth clamping, and domain compliance warnings; lock the domain Classification selector to Outlands for Barbarian Clanholds in `DomainsPanel` and `handleUpdateDomain` while preserving Territory Class Verify/Fix auditing of legacy mismatched saves.
- Implement **Stage 13c — Monthly Market Rolls, Seasonal Shocks & Trade Calculator** (100% backwards-compatible `schemaVersion: 11`, default `marketState` omitted for `a44526a` byte parity): add deterministic seeded monthly `4d4 − 10` market price rolls & Spring/Autumn Grain steps (`RR` pp. 375–376), optional `RR` p. 375 *Exhaustion of Arbitrage* & per-settlement *Price Reset* controls, per-settlement `JJ` pp. 111–115 war vagaries (`Commerce Disrupted / Improved`, `War Profiteers`) and **Blockade / Siege** state, the floating **Markets → Trade Calculator…** (`RR` pp. 372–382 merchant cargo/profit calculator with corrected `7,000 st` Large Barge, Steady Trade Route, Ruler's Privilege, Monopoly Charter, Consigned Cargo, and top arbitrage scanner), and opt-in Sub-Module D (`enableSeasonalShocks: false` default) annual `2d6` harvest carryover rolls, siege carryover drawdown, blockade trade cutoffs, and morale supply disruption integrated with the Stage 11/12 **Monthly Turn** & Campaign Clock with atomic Undo/Redo.
- Add guided **Markets & Commodity DMs → Initialize markets** (JJ Step 7A–E). Review the full environmental matrix, customize land-revenue goods and preview the ordered trade cascade before committing starting profiles for active markets. Supports cancellation, Undo/Redo and legacy v11 saves.
- **Stage 13b.1** connects markets automatically along open roads and trails within mutual trade range. Inspect paths in **Trade Roads → Routes → Automatic links**. Closures update RAW equalization, dynamic cargo and isolation. Existing saves need no migration.
- Add **Trade Roads → Draw by hex** for roads and trails without settlement endpoints. **Territory Class → Verify tags** now checks the 24-mile road advancement rules against both hex paths and Stage 13b routes when RR p. 340 advancement is enabled. Existing v11 saves open with no hex roads.
- Implement **Stage 13b — Mapped Trade Routes, `JJ` p. 203 Equalization, Sub-Module B Trade Flows & GM-Ratified Pure RAW Defaults** (100% backwards-compatible `schemaVersion: 11`): ratify all 8 Stage 13 design dials with Pure ACKS II RAW as the default (`dynamicMarketsEnabled: false`, `transportCostPreset: 'rr_20_5_1'`, unclamped `priceFloorPct: null` / `priceCeilingSteps: null`, ACKS II `freightWeightMode: 'value_equiv'`, `enableFiscalMarketFeedback: false`, `enableBuildingStonePseudoGood: true`, while keeping all C1028/historical alternatives selectable in Campaign Rules); add mapped inter-settlement `tradeRoutes` (`road`, `trail`, `river`, `sea`, optional waypoints, distance override, active/blockaded toggle, piracy/brigandage risk %, and customs union tariff override), `JJ` p. 203 Range of Trade validation and largest-market-first RAW Trade Route DM Equalization, opt-in Sub-Module B 12-month damped equilibrium flows (`κ = 0.40`, `RR` p. 372 tariffs, and Munro 1999 multi-edge piracy diversion), and the dedicated **Trade Roads** (`trade_routes`) map overlay & interactive route drawing/manager bar — keeping trade routes completely invisible in all other map modes.
- Reduce the full suite from 347 tests to 99. Use shared scenarios for legacy saves, overlapping territory, split tax ledgers and market calculations. Trim repetitive UI checks and remove the test for agent documentation.
- Fix market totals for split and overlapping 6-, 3- and 1-mile populations, fractional gravity shares, isolated towns and zero land value. Respect active mine charters and campaign mining yields. Limit steady routes to one class upgrade, keep RAW rolls stable through reloads and display the effective mode and exact price floor.
- Implement **Stage 13a — Settlement Markets, 29 Commodities & Toggleable Production Bridge** (100% backwards-compatible `schemaVersion: 11`): add verified ACKS II Market Class I–VI reference (`RR` pp. 124, 352, 370–383; `JJ` pp. 200–203, 218–219; fixing Class III road range typo to `96 mi = 16` hexes), all 29 `RR` p. 374 merchandise categories, exact `JJ` p. 202 `29 × 20` Environmental DM matrix, deterministic seeded RAW DM generation, `RR` pp. 41 & 375 Market Impact / Steady Trade Route overflow, configurable price floor/ceiling safeguards, opt-in C1028 Sub-Module A production-to-market bridge (Voronoi/Gravity rural hinterland catchments, Stage 9 mine/quarry dual-column Value-Equivalent & Physical Transport stones, coppice-aware charcoal draw, isolated local `building_stone` quarry readout, racial weighting, craft specializations, and log-elasticity DMs without mutating Stage 10 ledgers), per-settlement **Market & Commodities** inspector with non-destructive GM DM overrides, Campaign Rules **Markets & Trade Rules** controls, and the **Markets & Commodity DMs** map overlay + floating commodity/mode bar.
- Fix Territory Class checks for split hexes, fully superseded claims and same-realm Transitional neighbors. Keep coastal distances stable across resolutions and show each half’s encounter rolls separately.
- Keep each batch of tag changes and its chronicle entry together through undo and redo. Reset the advancement option on campaign changes. Use the same Outlands rate for clanholds in the ledger and Settlements, and keep single-hex land rolls consistent with ownership.
- Add per-domain **Assume minimum stronghold built** toggle (`DomainFiscalSettings.assumeMinimumStrongholdBuilt`, backwards-compatible `schemaVersion: 11`) in both the Domain Fiscal Ledger benchmark box and Rates editor, clearing the `RR` p. 348 Insufficient Stronghold morale penalty and shortfall without adding extra `0.5%/mo` stronghold upkeep; also fix the inverted `RR` pp. 338–339 Minimum Stronghold Value table to **Civilized `15,000` / Borderlands `22,500` / Outlands `30,000 gp`** per effective 6-mi hex.
- Add **Territory Class (Encounters)** map mode (`Civilized` / `Borderlands` / `Outlands` / `Unsettled`, including split half-hexes and `JJ` p. 71 coastal/open sea shore-distance derivation), floating **Verify tags** & **Fix tags** controls (enforcing `RR` pp. 338, 353–354 distance & Barbarian/Transitional rules with an opt-in `RR` p. 340 population/hex advancement toggle, mismatch highlights, Focus links, and atomic Undo/Redo), an Encounter Territory Class readout in the Hex Inspector, and clearer **Settled / Unsettled** UI labels for the legacy binary `HexRecord.civilized` flag while keeping `schemaVersion: 11` saves 100% backwards-compatible.
- Keep schema 11 and the existing storage keys. Exercise autosave, map reattachment, ledger totals and JSON transfer with a synthetic save from `a44526a`.
- Preserve nested paths when reopening matching browser maps. Prefer the exact case after normalizing Windows separators and skip ambiguous local matches.
- Apply campaign tribute defaults to new vassals, remember fixed zero amounts across mode changes, and keep valid vassal links below a repaired cycle. Ignore inherited property names in imported catalogs.
- Show the actual fiscal family counts and separate mine charges in ledger formulas. Sum realm charter populations once per hierarchy.
- Use Node.js 26 for new installations and Pages output. Test 22, 24 and 26 in CI. Refresh ESLint and type packages, and pin the npm install-script approval to the locked esbuild version.

## Unreleased — Post-deployment polish

- Upgrade feudal tribute for negotiated, no-census agreements (backwards-compatible `schemaVersion: 11`): keep `RR` p. 344 (`18 × F^0.6`) as default with one-click **Lock at RR estimate** (per vassal, per overlord realm, and campaign-wide in Campaign Rules), `DraftNumberInput` fixed overrides (preserving explicit `0 gp`), optional treaty notes (`tributeNotes`), always-visible GM `RR` benchmark/delta comparison, inline direct-vassal tribute editing from the overlord's Realm Totals list, automatic reset + `tributeNeedsRenegotiation` flagging on liege switch, GM deviation advisories with an opt-in stepped vassal loyalty modifier (`enableTributeDeviationLoyaltyMod`, configurable threshold in Campaign Rules), and clarified **External Tribute** labels for off-map manual adjustments.
- Add domain-level monopoly charters (`DomainFiscalSettings.monopolies`, backwards-compatible `schemaVersion: 11`) with Helgeran presets (**Common `0.17`**, **Generic `0.31`**, **Precious `0.64`** gp/urban family/mo, plus **Custom**), selectable **Personal Domain** vs. **Whole Realm** scope, optional **Include Free Cities** toggle (off by default), inspectable ledger breakdown, and additive compatibility with existing per-settlement monopoly overrides.
- Preserve nested saved map references when dragging and dropping a matching image onto a campaign awaiting reattachment, while still letting non-matching drops replace the map.
- Normalize backslash path separators when matching local map references and extracting basenames.
- Let the domain target label in the map tool strip truncate earlier (`min-width: 72px`) so selection counts stay visible at 1280 px with both side panels open, and remove duplicate punctuation in the sample-sheet notice.

## 2026-12-15 — [CampaignTool on GitHub Pages](https://516m4gpie.github.io/CampaignTool/)

### Web deployment review

- Preserve the selected map when closing a tab and when a new campaign fails to save. Keep the reattachment prompt visible if the previous campaign used a different map with the same filename.

### Hosted first run and campaign transfer

- Open a map, import JSON or try the sample on first visit. Existing saves and recovery warnings open directly in the editor.
- Reattach missing images without replacing the saved reference or recalibrating. Distinguish the browser library from local reference files and document transfers in both directions.

### Browser map library

- Restore primary map files on reload and resolve duplicate names in Map Setup. Keep saved campaigns portable at schema v11.
- Retry failed saves, use a stored map for paired calibration and confirm removal independently of the campaign.

### GitHub Pages build

- Add a static build and preview at `/CampaignTool/`. Keep automatic map discovery in local mode and open images directly from the device in either mode.
- Check pull requests and restrict Pages publishing to successful builds on `main`.

## Unreleased — UI review fixes

- Stop a live stroke on Undo or Redo. End painting when inspecting any marker and keep its hex in sync across moves and scale changes.
- Keep Review on the current overlay until the Judge picks one. Open the seat selector and ruler details directly, and clear pending section shortcuts when loading another campaign.

## Unreleased — Wave D, population and review

- Compare direct holdings with totals including vassals. Open the direct Big Brush, preview changes and return to a draft after hiding it.
- Review regional population, domain finances, morale, stronghold benchmarks and ruler limits. Jump to the responsible editor, timeline, chronicle or monthly turn.
- Navigate long editors by keyboard or section buttons. Selecting a mine or feature brings its card into focus. Keep the searchable domain directory for advanced filters.

## Unreleased — Wave C, settlement inspection and campaign settings

- Share settlement scope between the browser, roster, population totals and stronghold benchmarks. Include all, unclaimed, direct and sovereign realm views.
- Open the selected town from the map, roster or domain. Show jurisdiction overrides, underlying territory and seats. Keep map focus explicit and preserve new-domain and settlement tag drafts during navigation.
- Group the full demographic, mining and feudal rule editors under Settings. Keep JSON and map actions under File.

## Unreleased — Wave B, territory and political hierarchy

- Edit civilization, eligibility, terrain and water from Territory. Brush selects land for review before applying changes.
- Browse and search the feudal hierarchy, including landless domains. Compare direct and inclusive area, family counts and rural capacity.
- Create a vassal under a selected liege. Preview full or half-hex transfers in either direction and skip conflicting claims. Keep unrestricted painting and erasing available.

## Unreleased — Wave A, map workspace

- Add six optional worldbuilding tasks, per-task overlays, a searchable browser, and a collapsible inspector for the existing editors. Keep the camera, selections and campaign data when switching tasks.
- Group file, history and clock actions above the map and put view controls below it. Use Focus to move to a browser result.
- Finish selection strokes before docking the inspector, cancel active gestures on task changes and disarm the brush if undo removes its domain.

## Unreleased — Review of Waves 1–4

- Protect older browser saves against stale writes and stop damaged v11 imports before malformed keys, duplicate entities or invalid coordinates can cause silent data loss.
- Keep manual calibration, origin and orientation changes when a pending grid scan finishes.
- Use the center parent consistently for terrain at hex boundaries. Keep nested population overrides editable where one domain controls the remaining area.
- Match the package's Node.js version range to the locked test runner, excluding Node.js 25.

## Unreleased — Wave 4, campaign calendar and map edges

- Show whether a monthly turn will save a checkpoint. Stop calendar controls at the supported years (−9999 to 99999) without adding duplicate checkpoints or undo entries.
- Preserve snapshots and chronicle events recorded on the same numeric date in different calendars. Older entries without a calendar remain separate.
- Keep generated features within both the image and their assigned hex, including partially visible cells.
- Document Node.js 22.13+ in the 22.x line and Node.js 24 LTS. Exercise a split holding, settlement and vassal tribute through editing, undo, redo, JSON export, reload and a monthly turn.

## Unreleased — Wave 3, tribute and map tools

- Use the same tribute calculation for the ledger, vassal payments and realm totals. Show resident families separately from the tribute base.
- Preserve generic settlement IDs and GM edits when map labels shift, appear or disappear. Older saves use each marker's saved position for the first match.
- Reuse geographical features indexed by hex and resolution across land value calculations.
- Skip whole-map previews above an estimated 25,000 hexes and offer selected or edited hexes. Wait for the current seed before enabling generation.
- Log marker placements and moves consistently in Campaign Mode. Keep equal-sized selections distinct and summarize a territory stroke in one undoable event.

## Unreleased — Test suite

- Group regression tests by feature and share campaign fixtures. Run the core and UI suites independently with `npm test -- --project core` or `npm test -- --project ui`.
- Reuse core workers and keep an isolated DOM per UI file. The default suite verifies ownership for all 8,000 claims in the large-save test. Use `npm run test:perf` for the separate save and load timing limits.

## Unreleased — Wave 2, spatial population and monthly turns

- Keep per-half population profiles when territory changes hands. Use the Inspector to merge them explicitly.
- Sample inherited halves independently in Big Brush and monthly turns. Plan all domains from the same pre-turn population and protect finer holdings during coarse edits.
- Distribute whole families against the combined effective target, break ties consistently after reload, and report actual growth or loss and any remainder.
- Reject rural and urban edits that would exceed a fixed domain total. The editor still offers **Set to max**.
- Inherit geography and domain eligibility through terrain-less fine records using the existing v11 save format.

## Unreleased — Wave 1, persistence and session safety

- Validate the structure of v1–v11 campaigns before importing. Keep current data, undo history and drafts when validation fails. Reset drawer drafts and confirmations after a successful import or campaign reset.
- Save the browser revision and campaign in one write. Support existing saves, start autosave independently of map discovery and provide an in-memory session with an export warning if browser storage is blocked.
- Ignore superseded campaign, map and detection results and release discarded image URLs.
- Skip untouched and duplicate numeric commits. Commit typed single-hex land value overrides on Enter or blur so one edit takes one undo step. Keep inherited values intact when tabbing through the field.

## 0.15.13 — 2026-12-10 (Manual Bulk & Single-Hex Land Value Override Controls)

- **Hex Land Value Editor (`src/components/EconomyControls.tsx`):**
  - Added a bulk **Set Land Value for Selected Hexes (gp/fam)** control (`#bulk-set-lv-input` + `#bulk-apply-lv-btn`, also triggered on `Enter`) in multi-hex selection mode so the GM can set any custom Land Value (e.g. `6`) across all selected hexes in one atomic undoable action while preserving underlying roll/ore/improvement data and supporting **Clear Overrides**.
  - Upgraded the single-hex **GM Land Value Override** field (`#hex-lv-override-input`) to `DraftNumberInput` (`allowEmpty`, `min={0}`, `step={0.5}`) for consistent ergonomic typing and clearing.
- **Verification (`tests/uiComponents.test.tsx`):** Added UI tests verifying single-hex and multi-hex manual Land Value setting, underlying roll preservation, and override clearing.

## 0.15.12 — 2026-12-10 (Code Review Wave 5: Complete Low-Severity Polish, Accessibility & Hygiene — L-01..L-17)

- **UI Confirmations, Accessibility & Controls (`AutosaveBanner.tsx`, `CampaignClockPanel.tsx`, `DemographicControls.tsx`, `DomainBigBrushControls.tsx`, `DomainsPanel.tsx`, `EconomyControls.tsx`, `FeatureGeneratorControls.tsx`, `GridControlsPanel.tsx`, `MapSetupPanel.tsx`, `MiningControls.tsx`, `RulersPanel.tsx`, `SenateControls.tsx`, `SettlementsPanel.tsx`, `WorldEntitiesSection.tsx`, `src/index.css`):**
  - **L-01, L-11:** Added two-step inline confirmation before destructive storage overwrites in `AutosaveBanner` (plus a **Load JSON backup** button in `paused-recovery`) and before deleting a ruler in `RulersPanel`.
  - **L-02:** Added explicit count indicators and **Show all** toggles for snapshots (`> 6`) and chronicle entries (`> 120`) in `CampaignClockPanel` so older snapshots remain deletable, and added `aria-label`s to snapshot, event-details, and chronicle-search inputs.
  - **L-03, L-04, L-05, L-06, L-08, L-11, L-12:** Added FNV-1a hash-qualified slugs for non-ASCII / mixed custom race labels and `Fam`-mode custom race editing in `RaceMixEditor`; scoped `activeHalfTab` to the active hex and added `aria-controls` / `role="tabpanel"`; deleted pin override keys cleanly on toggle-back in `DomainBigBrushControls` with `aria-pressed` and `role="img"` on `.stacked-bar`; added `aria-pressed` / `aria-expanded` / `radiogroup`+`radio` / explicit labels across `DomainsPanel`, `EconomyControls`, `GridControlsPanel`, `MapSetupPanel`, `RulersPanel`, `SenateControls`, and `SettlementsPanel`; scoped `DomainFiscalLedgerSection` expansion to active `domain.id`; used `normalizeTags` on domain tag add.
  - **L-07, L-10, L-13:** Exposed resolved `seed` on `SingleHexFeatureGenPlan` (`featureGenerator.ts`) and reused `plan.seed` in `FeatureGeneratorControls`; rendered `preset.label`, added `role="alert"` on mine warnings, and memoized `MinesOverviewSection` hex coords while eliminating the duplicate focus call; synced `expandedSettlementId` with `selectedEntity`, replaced hardcoded `0.005` with `STRONGHOLD_MAINTENANCE_RATE_MONTHLY`, read market class directly via `getEffectiveMarketClass`, distinguished empty vs. filtered-out directory copy, guarded orphaned custom feature `subtypeId`s, added `.notes-input:focus-visible` focus ring, and fixed `.domain-pill--danger` border.
- **Viewport, Simulation, Persistence & Geometry Hygiene (`MapViewport.tsx`, `demographicTypes.ts`, `demographics.ts`, `domainBigBrush.ts`, `featureGenerator.ts`, `campaignFile.ts`, `useCampaignAutosave.ts`, `campaignClock.ts`, `worldEntities.ts`, `hexData.ts`, `domains.ts`, `gridDetector.ts`, `viewport.ts`, `hexGrid.ts`):**
  - **L-09:** Guarded `handleWheel` against zero viewport size, skipped `Arrow*` pan shortcuts on focused `role="radio"` controls, moved render-phase ref sync into `useLayoutEffect`, and translated two-finger pinch midpoint pan cleanly (with 2-finger `pointerdown` seeding and 3→2-finger recovery).
  - **L-14:** Deep-froze `DEFAULT_DEMOGRAPHIC_RULES`, unified `1e-6` tolerance in `isDefaultHumanRaceComposition`, showed both classifications in `formulaSummary` for mixed-classification split hexes, and added `NaN` guards in `domainBigBrush.ts` and `featureGenerator.ts`.
  - **L-15:** Updated internal `CampaignDocumentV6`/`V8`/`V10` signatures and JSDoc to `CampaignDocument` (schema `v11`), initialized the autosave controller via lazy `useState` + `useLayoutEffect` ref sync in `useCampaignAutosave.ts`, and removed unused `_calendarMode` params in `campaignClock.ts`.
  - **L-16, L-17:** Used `crypto.randomUUID()` (with padded fallback) in `createStableId`, avoided empty-array cloning in `updateHexRecords`, simplified `getDomainKindDisplayLabel`, validated `hexMiles > 0` and RGBA buffer dimensions/length in `gridDetector.ts`, re-clamped `scale` to new zoom bounds in `preserveCenterOnResize`, and removed the unused `VisibleHexBounds` export in `hexGrid.ts`.
- **Verification (`tests/wave5Polish.test.tsx`):** Added 7 focused UI & unit regression tests (`28/28` test files, `248/248` tests passing; `0` lint, typecheck, build, or audit issues).

## 0.15.11 — 2026-12-10 (Code Review Wave 4: Structural Maintainability, Strict Typing, Code Splitting & UI Tests)

- **Tooling, Dependencies & Compiler Hardening (`package.json`, `tsconfig.json`, `eslint.config.js`, `vite.config.ts`):**
  - **L-18:** Upgraded `vitest` to `^5.1.2` (clearing all 3 dev-only `npm audit` vulnerabilities — now `0 vulnerabilities`), added `/// <reference types="vitest/config" />` to `vite.config.ts`, and updated the stale `package.json` description.
  - Added ESLint 9 flat config (`eslint.config.js`) with `typescript-eslint` + `eslint-plugin-react-hooks` (`rules-of-hooks: error`, `exhaustive-deps: warn`), added `"lint": "eslint src tests vite.config.ts"`, and resolved all 18 initial lint findings (including the `DomainsPanel.tsx` `domains` hook dependency from `L-05` and `DraftNumberInput.tsx` `formatPropValue` callback memoization).
  - Enabled `"noUncheckedIndexedAccess": true` in `tsconfig.json` and hardened all 627 unchecked indexed accesses across `src/` (23 files) and `tests/` (23 files) with proper bounds guards and narrowing.
- **Code Splitting & Modularization (`P-06`, `src/App.tsx`, `src/components/AppTopbar.tsx`, `src/components/MapFooterHud.tsx`, `src/utils/formatters.ts`, `vite.config.ts`, all 8 drawer panels):**
  - Extracted shared `src/utils/formatters.ts` (`formatGp`, `formatGpCompact`, `formatSigned`, `formatSignedDelta`, normalizing `NaN`/`Infinity`/`-0` and sub-cent negative rounding to zero) and deduplicated across `EconomyControls`, `MiningControls`, `SettlementsPanel`, `CampaignClockPanel`, `MonthlyTurnPanel`, and `RulersPanel`.
  - Extracted `React.memo`-wrapped `AppTopbar` and `MapFooterHud` from `src/App.tsx`, preserving all element IDs, ARIA attributes, keyboard shortcuts, and DOM-ref cursor readouts.
  - Converted all 8 collapsible drawers in `src/App.tsx` to `React.lazy` + `<Suspense>` + `React.memo` and added Rollup `manualChunks` (`vendor-react`, `sim-core`) in `vite.config.ts`, reducing the initial `index` JS chunk from `941 kB` to `183.95 kB` (`55.32 kB` gzip) with zero Vite chunk-size warnings.
- **Automated React UI & Map Asset Tests (`tests/uiComponents.test.tsx`, `tests/mapAssets.test.ts`, `src/components/MapViewport.tsx`):**
  - Added `@testing-library/react` + `happy-dom` UI tests covering `DraftNumberInput`, `RaceMixEditor` (`H-18`), `MapViewport` pointer/double-click/Escape/Space-blur gestures, and an `<App />` end-to-end smoke test (lazy drawers, domain creation, grid toggle).
  - Fixed a real runtime bug caught by the new UI suite: guarded `event.target instanceof HTMLElement` in `MapViewport.tsx`'s `keydown` handler so `window`/`document` events never throw `target.getAttribute is not a function`.
  - Added unit tests for `createSampleCartographicMap`, `imageLoader` (`isSupportedImageFile`, `loadImageFromFile`, `loadImageFromUrl`, `fetchLocalReferenceMaps`), and `src/utils/formatters.ts` (`27/27` test files, `241/241` tests passing).

## 0.15.10 — 2026-12-09 (Code Review Wave 3: Input Ergonomics, Canvas & Performance)

- **Shared Draft Numeric Input & Form Ergonomics (`src/components/DraftNumberInput.tsx`, `RulersPanel.tsx`, `MonthlyTurnPanel.tsx`, `DemographicControls.tsx`, `EconomyControls.tsx`, `GridControlsPanel.tsx`, `MiningControls.tsx`, `DomainBigBrushControls.tsx`, `FeatureGeneratorControls.tsx`):**
  - **H-17 & M-26:** Created shared `<DraftNumberInput>` (`parseDraftNumber`, `clampDraftNumber`) supporting natural multi-digit, negative (`"-"`), and decimal (`"24."`) keyboard typing with commit-time clamping, `Enter`/`Escape` blur guards, and `ArrowUp`/`ArrowDown` stepping; adopted across `RulersPanel`, `MonthlyTurnPanel`, `DemographicControls`, `GridControlsPanel`, and `MiningControls`.
  - **H-18:** Derived `effectiveInputMode` in `RaceMixEditor` when `totalFamilies <= 0` and preserved `0%` custom race rows across renders and core race edits until removed via `×`; clamped bulk rural input `>= 0`.
  - **M-26:** Preserved `jjOreGradeSetting` (`null = 'auto'` vs. explicit) when displaying/materializing inherited hex land values; disabled `human_seasonal` in `#mine-regime-*` when `forbidsSeasonal`; prevented mid-keystroke `initialReserves` inflation; synced `advanceMonthOnApply` with workspace mode and linked Month Events `<label>`s; replaced 5 props-to-state `useEffect`s in `DomainBigBrushControls` with render-time derivation; deferred bulk outlands seed preview via `useDeferredValue`.
- **Stale Filter/Select State & CSS (`CampaignClockPanel.tsx`, `DomainsPanel.tsx`, `SettlementsPanel.tsx`, `HexInspectorPanel.tsx`, `WorldEntitiesSection.tsx`, `src/index.css`):**
  - **M-25:** Validated `compareTargetId`, `eventDomainId`, `domainFilter`, `assignDomainId`, and `newFeatSubtypeId` against live collections; kept Chronicle and Domain search inputs mounted while a query is active; keyed `HexSettlementsAndFeaturesSection` by active hex; gated `#edit-domain-dwarven-checkbox` on Transitional 20-year rules.
  - **M-28:** Reset `min-height`/`height` on compact buttons/inputs (`.btn-xs`, `.btn-icon`, `.btn-group-item`, `.num-input--compact`), switched `.two-col-inputs`/`.grid-two-col` to `repeat(2, minmax(0, 1fr))` with bounded `.select-input--compact`, defined missing `.btn-sm`/`.btn-secondary`/`.inline-error`/`.warning-inline`/`.race-mix-editor--compact` classes, deduplicated `.drawer-subtitle`/`.field-label`, and positioned `.mode-banner`/`.autosave-banner` clear of `.controls-drawer--wide`.
- **Viewport Interaction, Canvas Rendering & Performance (`App.tsx`, `MapViewport.tsx`, `canvasRenderer.ts`, `hexData.ts`, `multiscale.ts`, `domains.ts`, `rulers.ts`, `demographics.ts`, `economy.ts`, `domainBigBrush.ts`, `campaignFile.ts`):**
  - **H-14:** Isolated cursor HUD coordinates/hex updates into DOM refs in `App.tsx` (eliminating 60–120 Hz root/drawer re-renders on mousemove), stabilized shortcut callbacks, and memoized `HexDemographicsSection` & `HexInspectorPanel` derivations.
  - **H-15 & M-27:** Hardened `MapViewport` with `onLostPointerCapture`, `try/catch` around `setPointerCapture`, focusable canvas (`tabIndex={-1}`) to blur drawer inputs on click, `window.blur` reset for `Space`, button exclusion for `Space` pan, brush-stroke cancel/unmount cleanup, preserved active entity drags when `Space` is pressed, and suppressed duplicate `onHexClick` on double-click zoom (`event.detail >= 2`).
  - **M-12, M-13, M-14, M-15:** Gated dense-grid overlay loops on `!gridTooDense`; scaled `getEconomyOverlayFill` by `(activeResolution / 6)^2 * halfFactor` with split-half gp labels, consistent fine-override borders on drawn overlay cells, `#rgb`/`rgb(...)` support in `hexColorToRgba`, and `showMines ?? true` in `hitTestWorldEntity`; aligned `resolveHexAtResolution` dominant-parent & 50/50 tie-break with `resolveOverlayRecordFast` and differing-data `straddlesBoundary`; unified `canonicalEdgeKey` (`0.25 px` snapping) across `domains.ts` and `rulers.ts`.
  - **P-01..P-05:** Added `O(1)` `hasAnyKeys` and `WeakMap`-cached `TerritorySpatialIndex` + `getDomainMapCached`; switched `inspectHexDemographics` Case 2 to `O(1)` `sampleInheritedDemographicsForHex` (removing dead `sampleCoarserDemographicsInPolygon`); indexed `findFineOverridesInHex`, `computeDomainDemographics`, and `computeDomainEconomies`; added image-space bounding-box viewport culling to `drawDomainsLayer`; avoided redundant `planDomainBigBrush`, `liveWorldSnapshot`, and double `sanitizeSettlements` work.
- **Verification (`tests/wave3Fixes.test.ts`):** Added 15 deterministic regression tests covering Wave 3 helpers, spatial indexing, multiscale tie-breaking, canvas scaling/hit-testing, and performance paths (`25/25` test files, `222/222` tests passing, clean `npm run typecheck` and `npm run build`).

## 0.15.9 — 2026-12-09 (Code Review Wave 2: Simulation & Multiscale Correctness)

- **Shared Simulation Utilities (`src/simulation/prng.ts`, `src/simulation/economyTypes.ts`, `src/geometry/polygonIntersection.ts`):**
  - Extracted shared deterministic FNV-1a + Mulberry32 PRNG helpers (`hashFnv1a32`, `mulberry32`, `createSeededRng`, `shortSeedHash`) into `src/simulation/prng.ts` and deduplicated across `economy.ts`, `mining.ts`, `moraleSimulation.ts`, and `featureGenerator.ts`.
  - Moved authoritative `getTerrainLandValueDice` into `src/simulation/economyTypes.ts` (re-exported via `economy.ts`) and added `isPointInConvexPolygon` to `src/geometry/polygonIntersection.ts`.
- **Demographics, Multiscale Inheritance & Carrying Capacity (`src/simulation/demographics.ts`, `src/simulation/domainBigBrush.ts`, `src/App.tsx`):**
  - **H-02:** Resolved `terrain`, `hasRiver`, `hasMaritimeAccess`, `civilized`, `demographics`, and `landValue` property-by-property down `1-mi → 3-mi → 6-mi` in `resolveHexRecordForCap` and `resolveHexTerrainAndLandValue` so sparse fine records (e.g., demographics-only or notes-only) never wipe inherited water, river, or civilized flags.
  - **H-03:** Deducted coordinate-anchored mine agricultural carrying-capacity slots strictly once against the single finest uncarved owning capacity atom/slot polygon across `computeDomainDemographics`, `computeRegionalDemographicsSummary`, `inspectHexDemographics`, and `planDomainBigBrush` (honoring water hexes, `maxRuralFamiliesOverride`, split half-hexes, and multiscale enclaves with zero cross-hex or cross-scale leakage).
  - **H-04:** Included half-hex side in `computeDomainDemographics` warning deduplication and checked both halves when a full territory piece carries `halfOverrides`.
  - **M-08:** Extended `evaluateHexOverlayDemographicsFast` (and its `App.tsx` call site) with optional `mines`/`miningRules`, inherited geography resolution, coarser-domain half fallback, and per-half mine deductions.
- **Monthly Turn Simulation & Domain Big Brush (`src/simulation/moraleSimulation.ts`, `src/simulation/domainBigBrush.ts`):**
  - **H-01 & M-06:** Extracted shared `collectForeignEnclaveFreezes` / `applyForeignEnclaveFreezes` with exact half-polygon clipping for `loneForeignHalf` enclaves (and explicit 0-family enclave freezing), added exclusive fine-override slot discovery to `applyDomainRuralDeltaToHexLayers`, and compensated carved-slot rounding drift across uncarved editable slots in `planDomainBigBrush`.
  - **M-02, M-03, M-04, M-05:** Hardened `resolveMoraleRoll` and `buildDomainMonthlyMoraleModifiers` against `NaN` (and fixed fractional low-garrison penalty rounding via `-Math.ceil`); added sign-symmetric rounding and iterative shrinkage redistribution in `applyDomainRuralDeltaToHexLayers`; updated `scaleRuralProfileToFamilies` to respect `RoundingMode`, sync `churchSharePct`, guard `NaN`, and reuse `normalizeSerfdomCounts`; fell back to `sanitizeDomainFiscalSettings(domain.fiscal)` when `ledger` is `null`.
  - **M-07:** Materialized `halfOverrides` in `buildWorkingHexLayersForHexRedistribution` and emitted per-half slots on full pieces carrying `halfOverrides` in `planDomainBigBrush` so single-half redistribution succeeds on merged/both-halves hexes.
- **Mining, Economy & Feature Generator (`src/simulation/mining.ts`, `src/simulation/economy.ts`, `src/simulation/featureGenerator.ts`):**
  - **H-05, M-01, M-10:** Reused `getTerrainLandValueDice` in `evaluateMine`, resolved fine/half-hex church shares with `NaN` guards, sanitized `territorialDomain.fiscal`, fixed `regalianUnified` and Tier 3/4 conservation on unclaimed hexes, floored `assignedFamilies` consistently across mining helpers, aligned `isOverridden: false` when `assignedFamilies === 0`, and tailored the hydraulic improvement cap warning.
  - **H-09 & M-11:** Passed real pre-tribute net income (`directNetIncomeBeforeTributeGp`) and excluded `< 75` unfortified hamlets from vassal tribute base in `computeDomainEconomies`; reconciled territorial mine override sub-totals and overridden `totalXpIncomeGp`; cached Transitional adjustment once per domain and computed `weightedAverageLV` pre-discount.
  - **H-06, H-07, H-08, M-09:** Fixed `planBulkOutlandsFeatureGeneration` unedited hex fallback with `createDefaultHexRecord`, enforced `jj_unclaimed_only` on civilized hexes in `rollHexSlotCount`, deduplicated generated feature IDs with uniqueness loops, and removed the `4 px` placement radius floor in `materializeDraftsOnHex`.
- **Verification (`tests/wave2Fixes.test.ts`):** Added 20 deterministic regression tests covering all 20 Wave 2 items and reviewer audit edge cases (`24/24` test files, `207/207` tests passing, clean `npm run typecheck` and `npm run build`).

## 0.15.8 — 2026-12-09 (Code Review Wave 1: High-Impact Bug Fixes)

- **Simulation, Politics & Dev Server (`src/simulation/economy.ts`, `src/politics/rulers.ts`, `src/politics/domains.ts`, `vite.config.ts`):**
  - **CR-01:** Separated serf-equivalent family weights from pixel-area weights in `evaluateHexOverlayEconomyFast` so straddling `3-mi`/`1-mi` cells never mix families and `px²` into one Land Value denominator.
  - **H-12:** Added a `visited` Set cycle guard and sanitized `realmNetwork` link preference in `computeRulerSummaries` to prevent infinite loops on cyclic raw domains.
  - **H-13:** Extended `removeDomainCascade` to clear `mines[*].regalianDomainId` and `surfaceOwnerDomainId` (resetting `surfaceOwnerMode: 'custom_domain'` to `'territorial_lord'`), and updated `handleToggleSettlementPresence` in `App.tsx` to also clear `mines[*].linkedSettlementId` and log a Campaign Mode auto-event.
  - **M-24:** Hardened `vite.config.ts` local-maps middleware (`createLocalMapsMiddleware`) with `new URL` error handling, `fs.realpathSync` symlink containment, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox` on `.svg`, and `fs.ReadStream` error handling.
- **App State & Handlers (`src/App.tsx`):**
  - **CR-03:** Added missing `mines` dependency to `handleEntityMove` so newly created mines can be dragged immediately.
  - **H-10:** Precomputed monthly turn application before `setWorldHistory` in `handleApplyMonthlyTurn` so the status toast displays accurate rural delta totals under React 19 automatic batching.
  - **H-11:** Seeded auto-enabled fine (`3-mi`/`1-mi`) hexes during domain painting from `resolveHexAtResolution(...).record` (without cloning parent demographics/LV) so inherited terrain, river, and maritime flags are preserved.
  - **M-16, M-17, M-18:** Suppressed false-positive success toasts on no-op Big Brush/redistribution calls; clamped settlement/feature placement offsets to `radiusPx * 0.45` so entities stay inside `1-mi` hexes; deduplicated generated feature IDs before single-feature selection; guarded `isDwarvenDomain: false` against clobbering non-regular domain types; added status toast feedback when a vassalage cycle is rejected.
- **UI Components & CSS (`src/components/WorldEntitiesSection.tsx`, `SenateControls.tsx`, `DomainsPanel.tsx`, `MonthlyTurnPanel.tsx`, `MapSetupPanel.tsx`, `MiningControls.tsx`, `src/index.css`):**
  - **CR-02:** Added local draft tag input state (`onBlur`/`Enter` commit) in `FeatureEditorCard` so multi-tag entry with commas works cleanly.
  - **H-16:** Keyed `<DomainSenateSection>` by `activeDomain.id`, validated draft faction/ruler/domain IDs against live lists, cleared deleted faction drafts, and clamped new senator votes to `20,000`.
  - **H-19:** Reset one-month situational events (`pillagedThisMonth`, `agriculturalInvestmentGp`, `calamityPenalty`, `customMoraleRollMod`, `rulerAdventuredThisMonth`, `first_month → ongoing`) on Monthly Turn apply while preserving persistent posture fields.
  - **H-20:** Wired `MapSetupPanel` `"2-Point Scale"` to clear prior points and open `GridControlsPanel`, and added a two-step `"Confirm Clear All"` guard to `"Reset Campaign"`.
  - **H-21, H-22:** Made Domain Directory rows keyboard-accessible via inner `<button type="button">` controls, fixed the `Follow Base (+-1 ...)` sign bug, replaced undefined `var(--accent)` with `var(--accent-brass)`, and aligned `MiningControls.tsx` directory classes with `src/index.css`.
- **Verification (`tests/wave1Fixes.test.ts`):** Added 8 deterministic regression tests covering `CR-01`, `H-12`, `H-13`, and `M-24` (`23/23` test files, `187/187` tests passing, clean `npm run typecheck` and `npm run build`).

## 0.15.7 — 2026-12-09 (Fixed Domain Urban Total Redistribution)

- **Settlement Urban Redistribution Engine (`src/simulation/domainBigBrush.ts`):**
  - Added optional `settlementUrbanOverrides` to `DomainBigBrushRequest` and `distributeUrbanFamiliesByPriority`, plus fast O(settlements) `planSettlementUrbanRedistribution` and `applySettlementUrbanRedistribution` helpers to hold a domain's total urban families fixed while redistributing deltas across other unpinned direct settlements (`Priority by tier size` or `Scale other settlements`).
- **UI & Undo/Chronicle Integration (`src/components/DomainBigBrushControls.tsx`, `src/components/WorldEntitiesSection.tsx`, `src/components/HexInspectorPanel.tsx`, `src/components/SettlementsPanel.tsx`, `src/App.tsx`):**
  - Added **Fix current total (N fam) & redistribute across settlements** (`#big-brush-lock-urban-total`) inside `DomainBigBrushControls` Urban Families.
  - Added optional **Fix `<Domain>` urban total & redistribute delta to other settlements** (`SettlementFixedDomainUrbanRedistributionBox`) inside `SettlementEditorCard` (available in both Hex Inspector and the Settlements drawer), with live preview, max-without-raising-total guard + 1-click clamp, and atomic 1-step Undo/Redo + Campaign Mode chronicle logging via `handleRedistributeSettlementUrbanWithinDomain`.
- **Verification (`tests/domainBigBrush.test.ts` + live browser E2E):** Added unit tests covering `priority_by_tier`, `scale_existing`, pinned settlements, overflow max detection, single-settlement guard, and neighbor isolation (`22/22` test files, `179/179` tests passing, clean `tsc --noEmit && vite build`, live browser E2E verified with `0` console/page errors).

## 0.15.6 — 2026-12-09 (Domain Big Brush: Multiscale Hex-Override Sync, Uniform Mode & Fixed-Domain-Total Redistribution)

- **Multiscale Hex-Override Sync in Domain Big Brush (`src/simulation/domainBigBrush.ts`, `src/components/DomainBigBrushControls.tsx`):**
  - Updated `planDomainBigBrush` to discover `3-mi` and `1-mi` demographic override cells (both whole cells and per-half `halfOverrides`) overlapping a domain's coarser (`6-mi`/`3-mi`) territories without a direct fine territory piece so `plan.currentRuralTotal` always matches `computeDomainDemographics`.
  - Exclusive fine overrides inside a single domain are editable (and pinnable); straddling border overrides are marked read-only (`isReadOnlyShared: true`, excluded from `pinnedRuralSlotCount`, rendered as disabled `Shared` pills) so neighboring domains are never mutated.
- **Uniform Distribution & Fixed-Domain-Total Redistribution (`src/simulation/domainBigBrush.ts`, `src/components/DomainBigBrushControls.tsx`, `src/components/DemographicControls.tsx`, `src/components/HexInspectorPanel.tsx`, `src/App.tsx`):**
  - Added `'uniform'` (**Uniform (even by hex area)**) rural distribution mode and optional `slotRuralOverrides` to `DomainBigBrushRequest`, plus a **Fix current total & redistribute across hexes** toggle inside `DomainBigBrushControls` to rebalance non-uniform carrying-capacity distributions without changing the domain rural total.
  - Added `planHexRuralRedistribution` and `applyHexRuralRedistribution`, exposed in Hex Inspector (`HexDemographicsSection`) as an optional **Fix `<Domain>` rural total & redistribute delta to other hexes** control (`Scale other hexes` / `Uniform (even by hex area)` / `By carrying capacity`, respecting pinned hexes, split half-hexes, and `3-mi`/`1-mi` cells, with single-step Undo/Redo and chronicle logging) while preserving default live hex-to-domain updates.
- **Verification (`tests/domainBigBrush.test.ts` + live browser E2E):** Added 5 regression tests covering hex/settlement-to-domain reactivity, exclusive & straddling `3-mi` overrides, `uniform` fixed-total rebalancing, and single-hex redistribution across 6-mi/pinned/split-hex/3-mi cells (`22/22` test files, `178/178` tests passing, clean `tsc --noEmit && vite build`, live browser E2E verified with `0` console/page errors).

## 0.15.5 — 2026-12-09 (Modifiable Terrain Features & ACKS II `JJ` Ch. 2 Seeded Random Generation)

- **Pure ACKS II *Judges Journal* Ch. 2 Seeded Feature Generator (`src/simulation/featureGenerator.ts`, `RULES.md` §3.11, `agent-forum` #19):**
  - Implemented deterministic seeded generation (`planSingleHexFeatureGeneration`, `planBulkOutlandsFeatureGeneration`, `enumerateMapHexesInBounds`) following verified ACKS II 2nd Printing *Judges Journal* pp. 44, 63–69, 71–78:
    - Terrain *Lairs per Hex* table (`1d3`..`2d8`, `water` exempt), `JJ` p. 69 `1d10` substitution (`50%` Lair / `20%` Valuable / `20%` Dangerous / `10%` Unique, or `2:2:1` terrain-only mode), and selectable claimed-outland scaling (`Full 100%` / `JJ p. 69 Max 66%/50%/33%` / `Unclaimed only`).
    - Exact `1d12` Valuable, Dangerous, and Unique Terrain Encounter tables with verified `Double` escalation rules (Valuable/Dangerous `12` + any reroll `12` → discards both and rolls 1× Unique; Unique `12` → rolls 2× Unique ignoring further `12`s), plus `Awful Despoiling`, `Lesser Terrain`, `1d100` Ore (auto-integrated with Stage 10 `economy.ts` `inferOreGradeFromFeatures`), `1d20` Ruin, `Place of Power`, `Magical Resource`, `Complex Map`, and `JJ` p. 44 `1d20` Monster Rarity.
  - Strict non-destructive bulk outlands guarantee: bulk generation targets non-civilized 6-mile hexes (`edited_outlands`, `all_map_outlands`, or `selected_outlands`), skipping civilized hexes, Civilized-domain hexes, water hexes (when enabled), and every 6-mile hex already holding ≥ 1 feature at any resolution.
- **Modifiable Features & Generator UI (`src/components/WorldEntitiesSection.tsx`, `src/components/FeatureGeneratorControls.tsx`, `src/components/HexInspectorPanel.tsx`, `src/App.tsx`):**
  - Made every geographical feature (built-in Judges Journal AND custom) fully editable in `FeatureEditorCard`: feature name, category, encounter/type, custom display type label, marker color override (with 1-click **Default** reset), comma-separated tags, and GM notes; added inline summary editing on `CustomFeatureTemplate` cards.
  - Added inspectable **Roll Random (JJ)** (`SingleHexFeatureGenerator`) inside single-hex **Geographical Features** and **Generate Outlands** (`BulkOutlandsFeatureGenerator`) inside **World Directory** and multi-hex selection views, wired through atomic `handleAddGeneratedFeatures` in `App.tsx` (1-step Undo/Redo + Campaign Mode chronicle logging).
- **Verification (`tests/featureGenerator.test.ts` + live browser E2E):** Added 8 deterministic unit tests covering `JJ` pp. 64/66/68 `Double` escalation, `1d100` Ore → Stage 10 `economy.ts` integration, `1d20` Monster Rarity, water exemption & settled multipliers, single-hex containment, bulk non-destructive idempotency, and `v11` persistence (`22/22` test files, `173/173` tests passing, clean `tsc --noEmit && vite build`, live browser E2E verified with `0` console/page errors).

## 0.15.4 — 2026-12-09 (Domain Big Brush: Peasant Serfdom Mix & Racial Composition)

- **Domain-Level Serfdom Mix & Racial Composition (`src/simulation/domainBigBrush.ts`, `src/components/DomainBigBrushControls.tsx`, `src/App.tsx`, `src/index.css`):**
  - Extended `DomainBigBrushRequest`, `planDomainBigBrush`, and `applyDomainBigBrush` with optional **Peasant Serfdom Mix** (`applySerfdom`, 4-category normalized `targetSerfdomShares`, scope `'both' | 'secular_only' | 'church_only'`) and **Racial Composition** (`applyRaceComposition`, `targetRaceComposition`, scope `'rural_and_urban' | 'rural_only' | 'urban_only'`), computing live pooled `currentFreedomMorale` / `plannedFreedomMorale` and weighted `currentRaceComposition` / `plannedRaceComposition` while respecting per-hex/per-half/per-settlement `pinnedInDomainBrush` locks and split-hex/multiscale isolation.
  - Added **Peasant Serfdom Mix** controls (scope selector, stacked color bar, `100% Full` / `50/50 Full/Free` / `100% 1/3` / `100% Free` presets, and auto-balancing 4-category `%` inputs) and **Racial Composition** controls (scope selector + reused compact `RaceMixEditor`) inside `DomainBigBrushControls.tsx`, plus Campaign Mode chronicle details & toast summary in `App.tsx`.
  - Resetting settlement racial composition to `100% Humans` cleanly clears `SettlementRecord.raceComposition` to `null` (matching `campaignFile.ts`), while non-human shares automatically flow into the `RULES.md` §3.6 urban racial diversity trade bonus and Fiscal Ledger.
- **Verification (`tests/domainBigBrush.test.ts` + live browser E2E):** Added 3 deterministic tests covering `both`/`church_only`/`secular_only` serfdom scopes, `rural_and_urban`/`rural_only`/`urban_only` racial scopes, pin locks, and split-hex isolation (`21/21` test files, `165/165` tests passing, clean `tsc --noEmit && vite build`, live browser E2E verified with `0` console/page errors).

## 0.15.3 — 2026-12-09 (Domain-Level "Big Brush" Population & Church-Share Editing)

- **Pure Domain Big-Brush Planning & Application Engine (`src/simulation/domainBigBrush.ts`, `src/simulation/demographics.ts`, `src/simulation/demographicTypes.ts`, `src/campaign/worldEntities.ts`, `src/persistence/campaignFile.ts`):**
  - Added `planDomainBigBrush`, `applyDomainBigBrush`, and `distributeUrbanFamiliesByPriority` to redefine individual hex rural populations, church property percentages (`churchSharePct`), and settlement urban populations directly from overall domain totals while keeping per-hex and per-settlement data as the single source of truth (100% backwards-compatible with `schemaVersion: 11`).
  - **Rural distribution:** supports `By carrying capacity` (using `resolveHexRecordForCap` and piece-specific half-hex classification caps matching `buildCapacityAtoms`), `Scale existing` (preserving existing per-hex density ratios), and `Fill empty hexes only` (leaving already-populated hexes untouched).
  - **Church property %:** assigns domain-wide `churchSharePct` across unpinned hexes/half-hexes (computing exact residual % when pinned hexes hold fixed church shares, while preserving exact stored target `%` via `assignedChurchSharePct`).
  - **Priority-list urban distribution:** distributes domain urban families across direct settlements ordered by required tier population size (`minFamilies` descending: Metropolis → Large City → City → Small City → Large Town → Small Town → Large Village → Village → Small Village → Hamlet), filling tier minimums in priority order first, then scaling proportionally to `defaultFamilies`, water-filling bounded tier caps up to `maxFamilies`, and routing any overflow to the highest-priority tier with explicit warnings (without mutating `settlementType`), plus `Scale existing` mode.
  - **Multiscale conservation & pin locks:** added optional `pinnedInDomainBrush` flag on `RuralDemographicProfile` (including per-half) and `SettlementRecord` (sanitized and persisted losslessly in `v11`), materialized `halfOverrides` on split hexes, and froze overlapping foreign finer enclaves (including `0`-family enclaves and lone foreign `3-mi`/`1-mi` half-hexes) with zero cross-domain leakage.
- **UI & Undo/Chronicle Integration (`src/components/DomainBigBrushControls.tsx`, `src/components/DomainsPanel.tsx`, `src/components/DemographicControls.tsx`, `src/components/WorldEntitiesSection.tsx`, `src/App.tsx`, `src/index.css`):**
  - Added expandable **Edit Domain Pops** (`DomainBigBrushControls`) inside `DomainsPanel`'s **Demographics & Freedom** section with independent toggles for Rural Families, Church Property % (with `0/10/20/25/33%` presets), and Urban Families, live before/after summary & warnings, collapsible per-settlement/per-hex breakdown with 1-click **Pin** buttons, and optional pin checkboxes in the Hex Inspector and Settlement editors.
  - Wired atomic `handleApplyDomainBigBrush` in `App.tsx` with single-step Undo/Redo and Campaign Mode auto-chronicle logging (`category: 'demographics'`).
- **Verification (`tests/domainBigBrush.test.ts` + live browser E2E):** Added 12 deterministic unit tests covering priority urban allocation, rural carrying-capacity/scale/fill-empty modes, residual church % balancing, split-hex & multiscale foreign-enclave conservation, and `v11` pin persistence (`21/21` test files, `162/162` tests passing, clean `tsc --noEmit && vite build`, live browser E2E verified with `0` console/page errors).

## 0.15.2 — 2026-12-05 (C1028 Configurable Non-Henchman & Distant Vassal Loyalty)

- **Configurable Vassal Loyalty Rules (`src/politics/politicsTypes.ts`, `src/politics/rulers.ts`, `src/components/RulersPanel.tsx`, `src/components/DomainsPanel.tsx`, `src/components/SenateControls.tsx`, `RULES.md`):**
  - Added `nonHenchmanBaseLoyalty` (`-4..0`, **C1028 default `-1`**, selectable `0` No Penalty / `-1` C1028 Default / `-2` ACKS II RAW) and `distantVassalLoyaltyPenalty` (`-4..0`, **default `-2`** per `RR` p. 347) to `PoliticsRulesConfig` (100% backwards-compatible with `schemaVersion: 11`).
  - Kept the active Senatorial Republic loyalty bonus at a flat **`+2`** for non-henchman & distant non-henchman vassals (stacking with the configured base loyalty) and updated `DomainsPanel` Vassal Relationship option labels and `SenateControls` copy to match live configured values.
- **Verification (`tests/politics.test.ts`, `tests/campaignPersistence.test.ts`):** Verified default `-1` / `-2` distance / `+2` Senate stacking, explicit `0` and `-2` RAW configurations, and JSON persistence round-trips.

## 0.15.1 — 2026-12-04 (Code Review Fixes: Multiscale Turn Allocation, Atomic Undo, Calendar Preservation, Transitional & Senate Polish)

Fixes 14 verified defects across Monthly Turn rural allocation, campaign clock/undo coupling, calendar switching, Transitional domains, Senates, and simulation input bounds (no schema version bump; 100% `v11` backwards-compatible):

- **Multiscale & Split-Hex Monthly Turn Allocation (`src/simulation/moraleSimulation.ts`, `src/App.tsx`):**
  - Materialized per-half overrides via `splitWholeDemographicsToHalves` when a domain owns half of a split hex without `halfOverrides`, eliminating cross-domain growth/loss leakage across split hexes.
  - Materialized inherited baselines (`sampleInheritedDemographicsForHex`, `explicitOverride: true`) on `3-mi` / `1-mi` owned hexes without direct demographics, froze overlapping foreign fine enclaves before coarse growth (scaling coarse storage deltas by uncarved area), enabled positive growth on empty owned hexes, and returned `unallocatedDelta` alongside an unlanded-domain warning in `MonthlyTurnPanel`.
- **Atomic Undo/Redo, Post-Turn Checkpoint Recomputation & Generative Mode Guard (`src/campaign/worldEntities.ts`, `src/App.tsx`, `src/components/MonthlyTurnPanel.tsx`):**
  - Moved `campaignClock` into `CampaignWorldState` so `Undo`/`Redo` atomically reverts or re-applies monthly turns (hexes, morale, date, chronicle entry, automatic checkpoint) and Campaign Mode edits together with their auto-logged chronicle events.
  - Recomputed automatic monthly turn checkpoints from the committed post-turn world (fixing stale pre-turn fiscal revenues and eliminating the duplicate preview pass) and preserved `'transitional'` domain types in `sanitizeDomainSnapshotEntry`.
  - Gated Monthly Turn commits on Campaign Mode (with a 1-click **Switch to Campaign Mode** prompt in Generative Mode).
- **Historical Calendar Date Preservation & Chronicle Coalescing (`src/campaign/campaignClock.ts`, `src/App.tsx`):**
  - Added optional per-record `calendarMode` and `sanitizeHistoricalCampaignDate` so switching between Standard and 30-day calendars never silently clamps prior chronicle/snapshot dates on save or reload.
  - Scoped auto-event coalescing keys to the sorted changed field set (preventing same-day distinct edits like Allegiance then Ruler from overwriting one another) and added auto-logging for territory unassignment.
- **Simulation, Transitional & Senate Consistency (`src/campaign/worldEntities.ts`, `src/simulation/economy.ts`, `src/simulation/moraleSimulation.ts`, `src/politics/rulers.ts`, `src/components/DomainsPanel.tsx`, `src/components/MonthlyTurnPanel.tsx`, `src/components/SenateControls.tsx`, `RULES.md`):**
  - Distinguished `carryingCapacity: number | null` so an explicit `0` carrying capacity caps positive population growth.
  - Moved the Transitional `≤ 1 gp/family` urban trade cap into shared `computeSettlementUrbanRevenue` / `getSettlementFiscalRatesForDomain` so Settlements drawer, Inspector cards, and Domain Ledger show identical net revenue.
  - Added 20-year Transitional-to-Regular conversion button & Campaign Mode irrevocable-decree governance (with explicit GM override toggle) in `DomainsPanel`, cleared stale `transitionalStartedYear` on type exit, and corrected Transitional Ag Investment label (`+1d10/2k`) in `MonthlyTurnPanel`.
  - Wired GM `moraleOverride` into `proposeDomainMonthlyTurn` with a dedicated growth RNG stream so overriding morale immediately recalculates dependent growth; bounded large dice counts (`> 500` dice) to an `O(1)` deterministic normal approximation and capped Ag Investment input at `10,000,000 gp`.
  - Exposed explicit Senate plurality ties (`tiedLeadingFactionIds`), withheld leadership when votes exceed `totalSeats` (`seatAllocationInvalid`), added unaffiliated leading senator votes to the seat bar chart, and clarified automated vs. tabletop-reference Senate benefits in `SenateControls.tsx` and `RULES.md`.
- **Verification (`tests/codeReviewFixes.test.ts`):** Added 8 targeted regression tests covering all pure-engine fixes (`20/20` test files, `150/150` tests passing, clean `tsc --noEmit && vite build`).

## 0.15.0 — 2026-12-04 (Stage 7b: Transitional / Semi-Barbarian Domains & Senatorial Republics, `schemaVersion: 11`)

Implements ACKS II `RR` p. 354 Transitional / Semi-Barbarian domains and the `RR` pp. 355–358 Senatorial Republic governance layer across politics, economy, monthly simulation, UI, and persistence (`v1–v10 → v11`).

- **Transitional / Semi-Barbarian Domains (`RR` p. 354 — `src/politics/politicsTypes.ts`, `src/simulation/economy.ts`, `src/simulation/moraleSimulation.ts`):**
  - Added `'transitional'` as the 5th ACKS II domain type in `DOMAIN_TYPE_CATALOG` (automatically surfaced in the **Domain Types** map overlay legend) with optional `transitionalStartedYear` 20-year conversion tracking.
  - Implemented exact `RR` p. 354 economy rules in `computeDomainEconomies` (verified against Raknar's exact `40,300 gp` worked example): rural families exceeding `125` per effective 6-mile hex generate half land revenue (`transitionalExcessRuralFamilies`, `transitionalHalfLandRevDiscountGp`), and urban settlement trade revenue is capped at `≤ 1 gp/family` regardless of market class (`transitionalTradeCapped`), with inspectable notes in `EconomyControls`.
  - Updated `evaluateDomainBaseMorale` so Transitional overlords do **not** impose the `-2` Barbarian Clanhold morale penalty on ordinary vassal domains, and updated `proposeDomainMonthlyTurn` so Transitional domains inherit the `-2` prestige category shift and halved agricultural investment efficiency (`2,000 gp` per `1d10`).
- **Senatorial Republic Governance Layer (`RR` pp. 355–358 — `src/politics/politicsTypes.ts`, `src/politics/domains.ts`, `src/politics/rulers.ts`, `src/components/SenateControls.tsx`):**
  - Added `DomainSenateConfig`, `SenateFactionRecord`, `SenateSenatorRecord`, `SENATE_SIZE_TABLE`, `SENATE_CHARACTERISTICS_TABLE`, `SENATE_POLICY_OBJECTIVES_TABLE`, and pure evaluation helpers (`getRecommendedSenateBounds`, `getSenateCharacteristics`, `evaluateSenateSummary`) computing leading vs. independent minor seats, **Ruling Faction (`> 50%`)** vs. **Leading Faction (plurality)**, minimum senator level, and `RR` p. 356 compliance warnings.
  - Propagated Senatorial Republic status across feudal realm trees in `computeFeudalRealmNetwork`: active Senates grant **`+1` Base Domain Morale** on every domain in the realm and **`+2` base loyalty** for non-henchman vassals (`0` vs `-2`, distant `-2` vs `-4`), while **`inDispute: true`** temporarily suspends all benefits across the realm (`RR` p. 358).
  - Built `SenateControls.tsx` inside `DomainsPanel` with Senate toggle, `In Dispute` switch, seats & Requirements of Office editor, live seat-share bar & `RR` p. 356 guidelines, Factions CRUD, and Leading Senators CRUD (with optional Ruler/Domain/Faction links, officeholder flag, and `RR` p. 357 policy objectives).
- **Persistence (`src/persistence/campaignFile.ts`):** Upgraded to `schemaVersion: 11` (`c1028.campaign.v11` + `c1028.campaign.v11.meta`, keeping `c1028.campaign.v10` in legacy fallback priority) with lossless `v1–v10 → v11` migration and automatic pruning of dangling senator `rulerId`/`domainId`/`factionId` references (plus cleanup on ruler/domain deletion).
- **Verification (`tests/politics.test.ts`, `tests/moraleSimulation.test.ts`, `tests/campaignPersistence.test.ts` + Playwright E2E):** Verified Raknar's exact `40,300 gp` example, Class III `1 gp/fam` trade cap, `2,000 gp/1d10` transitional investment, Auran 600-seat senate characteristics, Ruling vs. Leading faction logic, active vs. disputed `+1` morale and `0` non-henchman loyalty propagation, `v10 → v11` migration, and live Chromium/Playwright E2E workflow (`19/19` test files, `142/142` tests, `0` console/page errors).

## 0.14.0 — 2026-12-04 (Stage 11: GM-Adjudicated Monthly Domain Morale, Independent City Morale & Population Growth, `schemaVersion: 10`)

Implements verified ACKS II monthly domain morale rolls, C1028 independent large-city morale, and exploding-d10 peasant population growth/shrinkage integrated directly with the Campaign Mode clock, with lossless `v1–v9 → v10` persistence migration.

- **Pure Stage 11 Morale & Growth Engine (`src/simulation/moraleSimulation.ts`):**
  - Implemented deterministic seeded PRNG (`createSeededRng`) and ACKS II `RR` pp. 348–351 `2d6` Domain Morale Rolls (natural `2` = `-2`, natural `12` = `+2`, `6–8` shifts 1 step toward Base Morale, repression caps current morale at `0` Apathetic, auto-derived fiscal modifiers + per-domain situational flags).
  - Implemented verified `RR` pp. 339–340, 350–353 monthly peasant population growth/shrinkage: paired exploding `Nd10!` natural gain/loss (`N = ceil(ruralFamilies/1000)`), optional Stagnant Domains rule, morale `±1d10..4d10` per `1,000` families, Rebellious (`-4`) zero-growth rule, Prestige Immigration with domain-type category shifts (`dwarven +1`, `elven +2`, `barbarian -2`), Agricultural Investment (`+1d10 / 1,000 gp`), carrying-capacity clamping, and conservation-safe proportional hex delta distribution (`applyDomainRuralDeltaToHexLayers`, `scaleRuralProfileToFamilies`).
  - Implemented C1028 Independent City Morale (`RULES.md` §3.6) for settlements at or above a GM-configurable threshold (`SimulationRulesConfig.independentCityMoraleMinFamilies`, default `2,500` urban families).
- **Monthly Turn Review UI & Clock Integration (`src/components/MonthlyTurnPanel.tsx`, `src/components/CampaignClockPanel.tsx`, `src/components/DomainsPanel.tsx`, `src/App.tsx`):**
  - Added top-bar **`Turn`** shortcut in Campaign Mode and **Run Monthly Morale & Growth Turn** button in `CampaignClockPanel` opening the inspectable `MonthlyTurnPanel` drawer (seed control, situational event inputs, full dice & modifier audits, explicit GM overrides for every domain & qualifying city before applying, optional `+1 month` clock advance & post-turn checkpoint snapshot, and dated chronicle summary).
  - Added Current Morale Score display & direct GM selector alongside Base Domain Morale Preview in `DomainsPanel`.
- **Persistence (`src/persistence/campaignFile.ts`):** Upgraded to `schemaVersion: 10` (`c1028.campaign.v10` + `c1028.campaign.v10.meta`, keeping `c1028.campaign.v9` in legacy fallback priority), persisting `DomainRecord.currentMoraleScore`, `SettlementRecord.currentMoraleScore`, and `SimulationRulesConfig`.
- **Verification (`tests/moraleSimulation.test.ts`, `tests/campaignPersistence.test.ts` + Playwright E2E):** Added deterministic unit tests for `RR` morale rolls, fiscal/situational modifiers, exploding `1d10!`, `RR` p. 340 Brythumbria prestige category shifts, Rebellious `-4`, independent city morale, proportional hex distribution, and `v9 → v10` round-trip persistence, plus live Chromium/Playwright E2E verification (`19/19` test files, `139/139` tests, `0` console/page errors).

## 0.13.0 — 2026-12-04 (Stage 12 Foundation: Generative Mode vs. Campaign Mode, `dd-mm-yyyy` Clock & World-State Evolution, `schemaVersion: 9`)

Implements the dual-mode GM workspace separating pre-play worldbuilding from dated in-game campaign tracking with lossless `v1–v8 → v9` persistence migration.

- **Pure Campaign Clock, Snapshots & Chronicle Engine (`src/campaign/campaignClock.ts`):**
  - Added `WorkspaceMode` (`'generative' | 'campaign'`), strict `dd-mm-yyyy` formatting/parsing (`formatCampaignDate`, `parseCampaignDateInput`), day/month stepping (`advanceCampaignDateByDays`, `advanceCampaignDateByMonths`, `daysBetweenCampaignDates`) supporting both **Standard 12-Month** (with leap years) and **Uniform 12 × 30-Day** calendars.
  - Added compact world-state snapshots (`captureWorldSnapshot`) and baseline/checkpoint delta diffing (`diffWorldSnapshots`: elapsed days, rural/urban/miner/total family deltas, net gp/mo deltas, and per-domain created/removed/allegiance/ruler/type/population changes).
  - Added bounded chronicle storage (`appendCampaignEvent`) with same-day entity coalescing for automatic Campaign Mode edits while preserving all manual GM game events verbatim.
- **Top-Bar Mode Switch, Quick Clock & Timeline Drawer (`src/components/CampaignClockPanel.tsx`, `src/App.tsx`, `src/index.css`):**
  - Added a top-bar **Gen / Campaign** segmented switch and live `dd-mm-yyyy` clock widget (`+1d` / `+1m` step buttons + **Timeline** drawer trigger).
  - In **Generative Mode**, GM edits to terrain, pops, settlements, mines, domains, and rulers do not generate chronicle noise, and the clock sets the campaign start date. Entering **Campaign Mode** auto-captures the Campaign Baseline snapshot; world edits log coalesced dated entries automatically; advancing by month optionally captures a dated checkpoint snapshot; custom dated game events can be added, filtered, and linked to domains.
- **Persistence (`src/persistence/campaignFile.ts`):** Upgraded to `schemaVersion: 9` (`c1028.campaign.v9` + `c1028.campaign.v9.meta`, preserving `c1028.campaign.v8` in the legacy fallback chain) with lossless `v1–v8 → v9` migration.
- **Verification (`tests/campaignClock.test.ts`, `tests/campaignPersistence.test.ts` + Playwright E2E):** Added deterministic unit tests for `dd-mm-yyyy` calendar math, snapshots, evolution diffs, event coalescing, and `v8 → v9` round-trip persistence, plus live Chromium/Playwright E2E verification (`18/18` test files, `134/134` tests, `0` console/page errors).

## 0.12.0 — 2026-12-04 (Stage 7: Rulers, Titles, Vassalage, ACKS II Domain Types & Political Map Modes, `schemaVersion: 8`)

Implements Stage 7 feudal politics, character rulers, ACKS II `RR` domain types, automatic bottom-up tribute, and political map modes with lossless `v1–v7 → v8` persistence migration.

- **ACKS II Domain Types (`src/politics/politicsTypes.ts`, `src/politics/domains.ts`):**
  - Added the four primary `RR` pp. 353–355 domain types (`regular`, `barbarian`, `dwarven`, `elven`), syncing `domainType === 'dwarven'` seamlessly with Stage 9 `isDwarvenDomain`, surfacing Barbarian Clanhold compliance warnings (`RR` p. 353 Outlands / `125` fam/hex / `< 250` Class VI / `12.5%` urban cap) and the `RR` p. 354 `-2` base morale modifier when a Barbarian Clanhold rules ordinary vassal domains.
- **Ruler Characters, Modifiers & Personal Unions (`src/politics/rulers.ts`, `src/components/RulersPanel.tsx`):**
  - Added persistent `RulerCharacterRecord` entities with level (`0–14`), race, class, alignment, Charisma (`3–18` → `-3..+3`, `RR` p. 18), ACKS II proficiencies (`Leadership`, `Blood of Ancient Kings`, `Command`, `Diplomacy`, `Intimidation`, `Seduction`, `Mystic Aura`, `Manual of Arms`, `Military Strategy`, `Bargaining`), and explicit GM custom modifier hooks.
  - Implemented `RR` p. 348 exact Personal Authority table, `RR` p. 337 Monthly XP Thresholds, `RR` pp. 18/114 Max Henchman Vassals (`4 + CHA + Leadership + custom`), and multi-domain Personal Union summaries (aggregating held domains without double-counting nested subordinate families).
- **Domain-Level Vassalage, Bottom-Up Tribute & Opt-In Elven Loyalty (`src/politics/rulers.ts`, `src/simulation/economy.ts`, `src/components/DomainsPanel.tsx`, `src/components/EconomyControls.tsx`):**
  - Added acyclic domain-level `liegeDomainId` (switching allegiance never transfers estates or population), `vassalageRelationship` (`henchman` / `non_henchman` / `distant_non_henchman`), `holdsCeremonialOffice` (`RR` p. 346 `+1` vassal loyalty), `domainAlignment`, and `RR` p. 343 Noble Title Tiers across 5 cultural naming sets.
  - Wired automatic bottom-up `RR` p. 344 Tribute (`18 × realmFamilies^0.6`, nearest `5 gp` or exact, plus custom/exempt overrides) and `RR` p. 347 Tribute Inefficiency (`≤ 8` direct vassals: `100%`, `9–16`: `66%`, etc.) directly into `computeDomainEconomies` while keeping subordinate gross revenue distinct from liege treasury and preserving manual extra tribute.
  - Kept the negative loyalty modifier for Elven vassals under a Human overlord strictly **opt-in and OFF by default** (`PoliticsRulesConfig.enableElvenUnderHumanLoyaltyPenalty = false`).
  - Added an inspectable **Base Domain Morale Preview** (`RR` pp. 347–348 + Personal Authority + Stronghold sufficiency + Stage 8 Freedom Morale) inside `DomainsPanel`.
- **Political Map Modes (`src/politics/rulers.ts`, `src/map/canvasRenderer.ts`, `src/App.tsx`):**
  - Added non-destructive **Political (Realms)** (merged sovereign/top-liege borders), **Political (Rulers)** (personal union colors), and **Domain Types** (`Regular / Barbarian / Dwarven / Elven` + legend pill) overlays alongside **Political (Domains)**.
- **Persistence (`src/persistence/campaignFile.ts`):** Upgraded to `schemaVersion: 8` (`c1028.campaign.v8` + `c1028.campaign.v8.meta`, retaining `c1028.campaign.v7` in legacy fallback chain) with lossless `v1–v7 → v8` migration, deterministic sorting, dangling `rulerId` cleanup, and automatic cycle breaking.
- **Verification (`tests/politics.test.ts`, `tests/campaignPersistence.test.ts`):** Added deterministic unit tests for character modifiers, `RR` p. 348 Personal Authority, `RR` pp. 344/347 tribute & inefficiency, opt-in Elven-under-Human loyalty, Barbarian Clanhold compliance & morale, multi-tier tribute flow, allegiance switching without land transfer, personal unions, cycle prevention, political map mode projections, and `v7 → v8` migration/round-trip.

## 0.11.1 — 2026-11-29 (Core GUI & Stronghold Polish: Settlements Tab, Per-Settlement Strongholds & Unified Map Setup)

Backwards-compatible with `schemaVersion: 7` (additive optional `SettlementRecord.strongholdValueGp`, omitted when `0`).

- **Per-Settlement Stronghold Values & ACKS II `RR` p. 338 Benchmarks (`src/campaign/worldEntities.ts`, `src/simulation/economyTypes.ts`, `src/simulation/economy.ts`, `src/persistence/campaignFile.ts`):**
  - Added optional `SettlementRecord.strongholdValueGp` (auto-enabling `isFortified` when `> 0` in UI) and rolled included settlements' stronghold values cleanly into `DomainFiscalLedger.settlementStrongholdValueGp` + standalone rural `domainExtraStrongholdValueGp` = `totalStrongholdValueGp` (`0.5%/mo` maintenance, zero double-counting, Free Cities excluded).
  - Added `MINIMUM_STRONGHOLD_VALUE_PER_6MI_HEX_GP` (`15,000 / 22,500 / 30,000 gp`) and `computeMinimumStrongholdValueGp`, computing exact `effectiveSixMileHexes`, `minimumStrongholdValueGp`, and `strongholdBenchmarkDeltaGp` per domain and surfacing them in both `EconomyControls` and `SettlementsPanel`.
- **Dedicated Settlements Tab (`src/components/SettlementsPanel.tsx`, `src/components/WorldEntitiesSection.tsx`):**
  - Added a top-bar **Settlements** drawer with campaign KPIs, collapsible `RR` p. 338 domain stronghold benchmarks, search/domain/fortified filters, sorting by stronghold value / population / market class / name, inline stronghold quick-editing, map focus, and expandable full `SettlementEditorCard` editing.
- **Unified Map Setup & Top-Bar Persistence (`src/components/MapSetupPanel.tsx`, `src/App.tsx`):**
  - Added a guided **Map Setup** drawer uniting single/paired map upload, automatic hex-grid detection/generation, campaign creation toggles (C1028 vs. ACKS II population density, quarry transport friction, human hydraulic metallurgy, seasonal ag-cap slot, *Bergregal* preset), and persistence actions, alongside quick top-bar **Save / Load** JSON buttons.

## 0.11.0 — 2026-11-29 (Stage 9: Medieval Human Mining, Quarrying & *Bergrecht*, `schemaVersion: 7`)

Implements all 7 GM-ratified Stage 9 rules from `docs/HUMAN_MINING_AND_BERGRECHT.md` with lossless `v1–v6 → v7` persistence migration.

- **Mining & *Bergrecht* Simulation Engine (`src/simulation/miningTypes.ts`, `src/simulation/mining.ts`):**
  - Added the 11-deposit calibrated mineral & quarry catalog (`stone_std`, `copper`, `iron`, `stone_prized`, `silver_lead`, `ornamental`, `electrum`, `gold`, `gem_semi`, `rock_salt`, `brilliant`), 4 labor regimes (`human_seasonal`, `human_full_time`, `dwarf_bta`, `work_gang`), and 4 *Bergrecht* charter tiers (`1` Direct, `2` Customary *Bergordnung*, `3` Full *Bergfreiheit*, `4` *Freie Bergstadt*).
  - Implemented all 7 GM-ratified toggles in `MiningRulesConfig`: `0.70×` human efficiency, toggleable `1.0` / `0.5` Seasonal *Bergsmän* ag-cap slot, split Tier 2 / Tier 3 default charters, selectable Saxon/German (`10% + 5%`) vs. Bohemian *Ius Regale Montanorum* (`12.5% + 10%`) vs. Custom *Bergregal* presets with inline historical/fiscal UI descriptions, toggleable quarry transport friction (`-50%` Standard Stone / `-2 gp` Prized unless river/sea, active construction, or `≤ 24` mi from a `≥ 500`-family settlement), woodland charcoal coppice sustainability cap (`100` FT / `200` Seasonal smelters before `BtA` Despoiling), and timeline-aware human hydraulic tech gating (`+2 gp` FT / `+1 gp` Seasonal when unlocked, `+1 gp` early-timeline cap; **Dwarves always `+4 gp`**).
  - Added deterministic seeded capacity/reserve roller (`rollMineCapacityAndReserves`), seasonal deep-vein flooding penalty (`-2 gp`), timber-denial penalty (`-1 gp`), exact surplus conservation across Tiers 1–4, and `0`-family no-`NaN` handling.
- **Two Separate Dwarven Checkboxes (`src/politics/domains.ts`, `src/components/DomainsPanel.tsx`, `src/components/MiningControls.tsx`):**
  - Added domain-level `DomainRecord.isDwarvenDomain` (defaults newly placed mines inside that domain to `'dwarf_bta'` and reserves the hook for the future Dwarven Domains subsystem).
  - Added independent per-mine **Dwarven Mine (Invited / Vault Dwarves — BtA rules)** toggle (`MineRecord.laborRegime === 'dwarf_bta'`) so secular/human rulers can invite dwarves to build and operate individual mines under pure `BtA` rules.
- **Economy, Demographics & Map UI Integration (`src/simulation/economy.ts`, `src/simulation/demographics.ts`, `src/map/canvasRenderer.ts`, `src/components/MiningControls.tsx`, `src/components/EconomyControls.tsx`, `src/components/MapViewport.tsx`, `src/App.tsx`):**
  - Wired Stage 9 mines into `computeDomainEconomies` (unified and split Crown *Bergregal* / Territorial / Surface / Church *Erbkux* routing, exact charter-tier expenses, `JJ` p. 406 XP add-back, and zero double-counting with legacy `HexDemographics.minerFamilies`) and into `demographics.ts` (agricultural carrying-capacity deductions, miner headcounts, and pooled exact-integer freedom morale for human mines).
  - Added coordinate-anchored, draggable Mine & Quarry map markers (hexagon mines, square quarries, crossed-pick glyph, bronze Dwarven `BtA` ring, gold T3/T4 *Bergfreiheit* ring), **Place Mine** tool, **Mines** hex overlay mode, Hex Inspector mine editor cards, Domains Panel mining ledger + `MiningRulesConfig` controls, and cascading cleanup when domains/settlements are deleted.
- **Persistence (`src/persistence/campaignFile.ts`):** Upgraded to `schemaVersion: 7` (`c1028.campaign.v7` + `c1028.campaign.v7.meta`, retaining `c1028.campaign.v6` in legacy fallback chain) with lossless `v1–v6 → v7` migration, deterministic mine sorting, and dangling foreign-key sanitization.
- **Verification (`tests/mining.test.ts`, `tests/campaignPersistence.test.ts`):** Added deterministic unit tests verifying all 11 deposit types, Seasonal vs. Full-Time Iron on `LV 4`, Tier 1–3 conservation, split Crown/Baron/Church *Erbkux* routing, all 7 GM-ratified toggles, Dwarven independence, Borderlands *Bergstadt* scenario, `0`-family edge case, seeded capacity roller, and `v6 → v7` persistence round-trip.

## 0.10.6 — 2026-11-28 (Pre-Stage 9: `game_designer` subagent & medieval human mining / *Bergrecht* homebrew design)

Documentation, subagent tooling, and proposed homebrew ruleset iteration (no application code or save schema changes; `schemaVersion: 6` unchanged).

- **Dedicated `game_designer` subagent & spawn routine (`.agents/agents/game_designer.md`, `.agents/SPAWN_ROUTINES.md`, `AGENTS.md`):** Added a read-only game-design subagent specialized in auditing Alex Macris's ACKS II economic design methodology (`RR`, `JJ`, `BtA`), synthesizing economic-history sources, calibrating tables with Python verification, and delivering GM-adjudicable homebrew specs.
- **ACKS II economic methodology & source audit (`agent-forum` #14):** Documented how Alex Macris derived farming (`JJ` App. E pp. 433–446), mining (`BtA` pp. 205–221), and trade (`RR` pp. 370–383, `JJ` pp. 443–446) productivities, including his four core axioms, `1:33` (`3%/mo`) Secret Ratio, Diocletian's Price Edict (`1 gp = 541.58 denarii`), `500` peasant labor-days/yr, and cited historical works.
- **Proposed C1028 Medieval Human Mining, Quarrying & *Bergrecht* rules (`docs/HUMAN_MINING_AND_BERGRECHT.md`, `RULES.md` §3.5 & §4, `ROADMAP.md`):** Authored a numerically verified, ACKS II-compatible homebrew specification adapting `BtA` mining from Roman slave work gangs to medieval European human families — covering Model A Seasonal Farmer-Miners (*Bergsmän*), Model B Full-Time Free Miners (*Bergknappen*, `0.70×` Dwarf Gross, `FT_LR 9–17 gp`), Model C Dwarven *BtA* Vaults (strict superiority preserved), woodland charcoal sustainability caps, quarry transport friction, and 4 optional *Bergrecht* charter tiers (*Bergregal*, *Zehnt*, Mint Preemption, `128` *Kuxe* / `4/128` *Erbkux*, *Freie Bergstadt*).
- **GM Adjudication Ratified (2026-11-29):** Locked all 7 Stage 9 mining dials in `docs/HUMAN_MINING_AND_BERGRECHT.md` §8 and `RULES.md` §3.5 (`0.70×` efficiency, toggleable `1.0` default / `0.5` Seasonal ag-cap slot, split T2/T3 default charters, selectable Saxon/Bohemian *Bergregal* presets with inline UI descriptions, toggleable quarry transport friction in campaign setup, `100` FT / `200` Seasonal coppice cap, and timeline-aware human hydraulic tech cap `+2 gp` FT / `+1 gp` Seasonal vs. always-available Dwarven `+4 gp`).

## 0.10.5 — 2026-11-28 (Review increment F: autosave & territory normalization performance)

Addresses finding #14 of the external code review (completing all 15 review findings). Save format unchanged (`schemaVersion: 6`).

- **O(N) cell-indexed territory normalization (`src/politics/domains.ts`, `src/persistence/campaignFile.ts`):** Added `normalizeTerritoryPieces` and converted `assignTerritoryPieces` / `unassignTerritoryPieces` to index pieces by `(resolution, q, r)` in a `Map` (`O(N)` normalization and `O(N + M)` batch edits instead of `O(N²)` rescans). On 8,000 non-overlapping 1-mile pieces, median serialization dropped from ~368 ms to ~16 ms and parse from ~356 ms to ~15 ms with linear scaling.
- **Single-pass autosave serialization (`src/persistence/campaignFile.ts`):** Added `prepareSerializedCampaign` returning both canonical JSON and the top-level-`updatedAt`-normalized `contentKey` in one pass, reused by `saveCampaignToStorage` via optional `prepared` payload so autosave no longer serializes the campaign twice.
- **Coalesced autosaves with synchronous unload/hide flush (`src/persistence/useCampaignAutosave.ts`):** Extracted `createCampaignAutosaveController` with a `300 ms` trailing debounce (`AUTOSAVE_DEBOUNCE_MS`) and lazy startup content-key initialization so rapid typing, slider drags, and territory brush strokes coalesce into one background write without blocking edits. Pending saves flush synchronously on `pagehide`, `visibilitychange` (`hidden`), and `beforeunload` (still warning on `beforeunload` if a flush fails or a conflict/recovery pause is active); external `storage` conflicts cancel pending timers immediately.

## 0.10.4 — 2026-11-28 (Review increments D & E: multiscale calculations & settlement income alignment)

Addresses findings #7, #8, #9, #10, and #11 of the external code review. Save format unchanged (`schemaVersion: 6`).

- **Fine terrain/river Land Value overrides in domain economy (#7):** `computeDomainEconomies` (`src/simulation/economy.ts`) now partitions inherited coarser rural families over fine (`3-mi` / `1-mi`) cells with direct `terrain`, `hasRiver`, `civilized`, or `landValue` edits even when those cells carry no explicit `demographics` override, applying local Land Value while conserving rural family counts.
- **Fine terrain-only capacity overrides & lone fine half-claims (#8):** `buildCapacityAtoms` (`src/simulation/demographics.ts`) now carves carrying capacity for fine terrain/river/civilized-only edits (scoped in regional totals strictly to overlap with active coarser claimed/populated footprints so unowned terrain edits never invent phantom capacity). Lone fine half-hex claims now carve only the claimed half—leaving the complementary half to inherit its coarser classification(s)—and `computeHexCarryingCapacity` averages a lone direct half claim with the complementary coarser/default half.
- **Miner families included in domain & regional headcounts (#10):** Added `minerFamilies` to `DomainDemographicSummary` and `RegionalDemographicsSummary` (`src/simulation/demographicTypes.ts`, `src/simulation/demographics.ts`) via exact polygon carving; `totalFamilies` and `estimatedTotalPersons` now include `ruralFamilies + minerFamilies + urbanFamilies` while agricultural cap utilization, church share, and freedom morale remain strictly on agricultural peasants. Surfaced **Miner Families** rows in `DomainsPanel` and `HexInspectorPanel` when `> 0`.
- **Straddling fine-hex overlays & coarse override indicators (#11):** `computeCoarseHexesWithFineOverrides` (`src/geometry/multiscale.ts`) now marks every coarse hex with positive geometric overlap (`findIntersectingHexes`) instead of only the fine center's parent. `evaluateHexOverlayDemographicsFast` and `evaluateHexOverlayEconomyFast` now use O(1) polygon-intersection weighting (`sampleInheritedDemographicsForHex`, cached per cell in `App.tsx`) across overlapping coarser hexes so straddling fine overlays match inspector values.
- **Unified settlement card & domain fiscal ledger (#9):** Exported `getSettlementFiscalRatesForDomain` (`src/simulation/economy.ts`) and aligned `computeSettlementUrbanRevenue` (`src/campaign/worldEntities.ts`), `WorldEntitiesSection`, and `computeDomainEconomies`: non-fortified `< 75` hamlets dissolve into rural peasantry (`0 gp` gross/expenses/net), fortified `< 75` stronghold hamlets receive `0 gp` trade revenue while retaining urban service/tax/monopoly/expenses (preserving the C1028 GM spreadsheet golden vector), and the settlement card applies and labels the owning domain's configured fiscal rates. Documented in `RULES.md` §1.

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
