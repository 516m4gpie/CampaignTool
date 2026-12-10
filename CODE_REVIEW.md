# Full Codebase Review (`CODE_REVIEW.md`)

**Date:** 2026-12-09  
**Reviewed Revision:** `3fb59c6` (`main`)  
**Scope:** Complete line-by-line review of all application code (`src/` — 45 TypeScript/React modules + `src/index.css`, ~49,300 LOC), build/server configuration (`vite.config.ts`, `tsconfig.json`, `package.json`, `index.html`), and test coverage (`tests/` — 22 files, ~13,100 LOC).  
**Excluded by request:** Homebrew game design, balance, lore, and ACKS II rules design choices. Only code correctness, data integrity, React/Canvas behavior, performance, security/server robustness, accessibility, maintainability, and test coverage are reviewed.  
**Status:** Waves 1–4 remediated (all Critical, High, Medium, Performance items + Wave 4 tooling, strict typing, code splitting & UI test foundation completed; minor Low polish items L-01..L-17 remain optional).

---

## 1. Baseline Verification Snapshot

Executed against `3fb59c6` before writing this review:

| Check | Result | Notes |
|---|---|---|
| `npm test` (Vitest) | **Pass** (22/22 files, 179/179 tests) | Fast (~2s test execution); 0 UI/component/renderer tests |
| `npx tsc --noEmit` | **Pass** (0 errors) | `strict: true`, `noUnusedLocals/Parameters`, but `noUncheckedIndexedAccess` is off (masks H-06) |
| `npm run build` | **Pass** (4.20s) | Single `922.71 kB` (`258.11 kB` gzip) JS chunk warning (`> 500 kB`, no code splitting) |
| `npm audit --omit=dev` | **Pass** (0 prod vulns) | `npm audit` reports 3 dev-only vulns in `vitest` (`@vitest/mocker` moderate, `tinypool` critical; fix requires `vitest@5`) |
| Static smell scan (`rg`) | **Clean** | 0 `TODO`/`FIXME`/`as any`/`@ts-ignore`/`console.*`/`dangerouslySetInnerHTML`; 1 `eslint-disable-next-line` (`App.tsx:771`) |

### Finding Summary

| Severity | Count | Focus |
|---|---|---|
| **Critical** | 3 | Corrupted weighted LV math, broken multi-tag typing, broken dragging of newly created mines |
| **High** | 22 | Multiscale/simulation bugs, React 19 updater bug, event/pointer bugs, broken numeric/race/senate inputs, unstyled Mines directory, undefined CSS var |
| **Medium** | 28 | Edge cases, canvas/CSS bugs, persistence/server gaps, UI state desyncs, missing auto-logging |
| **Performance** | 6 | 60Hz full-App re-renders + `keydown` listener churn, `O(H_total)` click inspection, `O(T×A×C)` loops, unculled domain rendering, `Object.keys` in render loops |
| **Low** | 18 | Accessibility labels/ARIA, minor validation/polish, stale schema type aliases, dead exports |
| **Architecture & Tests** | 5 | 4.3k-line `App.tsx`, mega-modules, 60+ prop drilling, heavy cross-file duplication, 0% React/renderer/middleware test coverage |

---

## 2. Critical Findings

- [x] **CR-01 — Mixing incommensurable units (`serfEquivalent` families vs. `areaPx2` square pixels) in weighted Land Value**
  - **Location:** `src/simulation/economy.ts:1948-1975` (`evaluateHexOverlayEconomyFast`)
  - **Issue:** When sampling an inherited `3-mi` or `1-mi` hex straddling multiple coarser hexes, each contribution computes:
    ```ts
    const weight = cEquiv.serfEquivalent > EPS ? cEquiv.serfEquivalent : c.areaPx2;
    weightedLvSum += cLv.effectiveLV * weight;
    weightedLvDenom += weight;
    ```
    If one overlapping coarse hex has `serfEquivalent > 0` (e.g., `50` families, LV 4) and an adjacent overlapping coarse hex has `0` serf-equivalents (100% freeholders or unpopulated, LV 8, `areaPx2 ≈ 5,000`), families and pixel² are summed into the same denominator. `areaPx2` arbitrarily dominates (and depends on `pixelsPerMile`), corrupting `effectiveLV`.
  - **Fix direction:** Accumulate `serfWeightedLvSum`/`serfDenom` and `areaWeightedLvSum`/`areaDenom` separately; prefer `serfWeightedLvSum / serfDenom` whenever `serfDenom > EPS`, else fall back to area weighting.

- [x] **CR-02 — Impossible to type multiple tags in `FeatureEditorCard` (comma & spaces erased on every keystroke)**
  - **Location:** `src/components/WorldEntitiesSection.tsx:1065-1077` (`FeatureEditorCard`)
  - **Issue:** The tags input binds `value={feature.tags.join(', ')}` and immediately calls `onUpdate(feature.id, { tags: normalizeTags(parseTagInput(e.target.value)) })` in `onChange`. Typing `,` after `"ruin"` produces `"ruin,"` → `parseTagInput` strips the empty trailing token → `feature.tags` stays `["ruin"]` → React immediately resets `value` to `"ruin"`. Users cannot enter a second tag by typing.
  - **Fix direction:** Maintain a local string draft committed on `onBlur`/`Enter` (synced via `useEffect` on `feature.id`/`feature.tags`), or reuse the chip + add-input pattern from `SettlementEditorCard` (`WorldEntitiesSection.tsx:822-860`).

- [x] **CR-03 — Newly created mines cannot be dragged on the map due to missing `mines` dependency in `handleEntityMove`**
  - **Location:** `src/App.tsx:1858-1918` (`handleEntityMove`)
  - **Issue:** Lines `1872-1874` look up `mines.find((m) => m.id === entity.id)`, but the `useCallback` dependency array at line `1917` is `[settlements, features, hexGridConfig, activeResolution, calibration]` — **`mines` is omitted**. Any mine added after the last settlement/feature change is absent from the stale `mines` closure, so `if (!currentEntity) return;` (line `1875`) silently aborts dragging the mine.
  - **Fix direction:** Add `mines` to the dependency array (or read `worldPresentRef.current.mines` inside the callback).

---

## 3. High Findings

### 3.1 Simulation & Multiscale Correctness

- [x] **H-01 — Monthly rural delta application drops fine-override growth, leaks into 0-family foreign enclaves, and over-freezes lone foreign halves**
  - **Location:** `src/simulation/moraleSimulation.ts:1086-1237, 1267-1316` (`applyDomainRuralDeltaToHexLayers`)
  - **Issues:**
    1. Only iterates `territories.filter(p => p.domainId === domainId)` and never discovers `3-mi`/`1-mi` demographic override cells owned implicitly under a `6-mi` territory piece (unlike `planDomainBigBrush` L1191-1412). If a `6-mi` hex is 100% covered by `3-mi` demographic overrides, `uncarvedFraction` drops to `0`, `slots` is empty, and **100% of monthly population growth/shrinkage is dropped** (`appliedDelta: 0`).
    2. Lines `1306-1307`: `const baseline = getSeededDemo(...); if (!baseline) continue;` skips freezing a foreign fine enclave when the coarse hex starts at 0 families; adding growth to the coarse hex then leaks families into the foreign enclave.
    3. Lines `1288-1314`: Freezes the entire fine cell even when a foreign domain owns only one half of it, freezing the target domain's own complementary half.
  - **Fix direction:** Extract and share multiscale slot discovery and foreign-enclave freezing helpers with `src/simulation/domainBigBrush.ts`.

- [x] **H-02 — Fine `HexRecord` short-circuit wipes inherited `terrain`, `hasRiver`, and `civilized` in carrying capacity and Land Value**
  - **Location:** `src/simulation/demographics.ts:1499-1564` (`resolveHexRecordForCap`); `src/simulation/economy.ts:331-370` (`resolveHexTerrainAndLandValue`)
  - **Issues:**
    1. `demographics.ts:1508` (`if (direct) return direct;`) short-circuits whenever ANY `HexRecord` exists on `hexes3mi`/`hexes1mi`. Writing demographics/Big Brush/monthly growth (which creates `createDefaultHexRecord(coord)` with `terrain: null, hasRiver: false, civilized: false`) on a fine hex inside a `6-mi` water, river, or civilized hex wipes out those inherited flags—e.g. giving a `3-mi` water hex full agricultural carrying capacity.
    2. At `1-mi`, both functions stop at `hexes3mi` if ANY `rec3` exists (even one with only notes/demographics and `terrain: null`), never falling through to `hexes6mi`.
  - **Fix direction:** Resolve `terrain`, `hasRiver`, `hasMaritimeAccess`, `civilized`, and `landValue` property-by-property down `1-mi → 3-mi → 6-mi`.

- [x] **H-03 — Mine agricultural carrying-capacity deductions leak across unrelated hexes, split wrongly on half-hexes, and double-deduct across scales**
  - **Location:** `src/simulation/demographics.ts:1572-1845, 2890-2915, 3141-3155`; `src/simulation/domainBigBrush.ts:1107-1123, 1287-1308`
  - **Issues:**
    1. `computeDomainDemographics` (L2910) and `computeRegionalDemographicsSummary` (L3150) subtract mine `agSlots` from the *aggregate* domain/regional cap after hex caps are summed. A mine on a water hex, a hex with `maxRuralFamiliesOverride`, a hex whose cap `< agSlots`, or an unclaimed wild hex illegally subtracts capacity from unrelated hexes.
    2. `planDomainBigBrush` (L1107-1123) passes `mines` into `computeHexCarryingCapacity` and multiplies by `halfAreaFactor * uncarvedFraction`: a mine in Domain A's half of a split hex is split 50/50 onto Domain B, and a mine inside a `3-mi` enclave inside a `6-mi` hex is matched and deducted at **both** `6-mi` and `3-mi`.
  - **Fix direction:** Deduct each mine's `agSlots` strictly against the single finest owning capacity atom/slot containing `(mine.x, mine.y)`, honoring water and `maxRuralFamiliesOverride` and flooring that atom at `0`.

- [x] **H-04 — `computeDomainDemographics` drops second-half cap warnings when one domain owns both halves of a split hex**
  - **Location:** `src/simulation/demographics.ts:2844-2888` (`computeDomainDemographics`)
  - **Issue:** Deduplicates inspected pieces via `cellId = \`${piece.resolution}:${piece.q},${piece.r}\`` without `piece.part.side`. If a domain owns both halves of a hex with `halfOverrides` and only the second half exceeds cap, `seen.has(cellId)` skips it and drops its warning.
  - **Fix direction:** Include `piece.part.kind === 'half' ? piece.part.side : 'whole'` in the `seen` key.

- [x] **H-05 — `evaluateMine` ignores `halfOverrides`/fine layers for church share, lacks `fiscal` sanitization, and breaks conservation on unclaimed hexes**
  - **Location:** `src/simulation/mining.ts:536-566, 854-880` (`evaluateMine`)
  - **Issues:**
    1. Reads church share only from 6-mi `whole` demographics (ignoring `halfOverrides` on split hexes, 3-mi/1-mi overrides, and falling back to stale `churchSharePct` when `churchMode === 'families'` and `ruralFamilies === 0`). Non-finite `churchSharePct` propagates `NaN`.
    2. Reads raw `territorialDomain.fiscal` without `sanitizeDomainFiscalSettings`; any missing/non-finite field turns `C_comm` into `NaN`.
    3. Line `855`: `const regalianUnified = regalianDomainId === territorialDomainId;` evaluates `null === null` as `true` on unclaimed hexes, attributing `regalianTotal` to a nonexistent territorial domain. Meanwhile, when `surfaceOwnerDomainId === null`, `secularSurfaceErbkuxGp` is omitted from both territorial and external revenue yet subtracted in `totalPublicNet` (L878), breaking the conservation identity documented at L483-485.
  - **Fix direction:** Sanitize `fiscal`; compute church share from the exact half/resolution at `(mine.x, mine.y)`; require `territorialDomainId !== null && regalianDomainId === territorialDomainId`.

- [x] **H-06 — `planBulkOutlandsFeatureGeneration` constructs malformed `HexRecord` objects (masked by `tsconfig.json`)**
  - **Location:** `src/simulation/featureGenerator.ts:1017-1036` (`planBulkOutlandsFeatureGeneration`)
  - **Issue:** For unedited 6-mi hexes (`rec === undefined`), the `??` fallback builds `{ id, q, r, civilized: false, domainEnabled: false, terrain, hasRiver: false, isMaritime: false, tags: [], notes: '' }` — using nonexistent fields (`domainEnabled`, `isMaritime`) and omitting required `HexRecord` fields (`name`, `domainsEnabledOverride`, `hasMaritimeAccess`). This only compiles because `noUncheckedIndexedAccess` is disabled, so `rec` is typed as non-nullable `HexRecord`.
  - **Fix direction:** Use `createDefaultHexRecord(coord)` merged with `{ terrain }`, and enable `noUncheckedIndexedAccess` (or guard record lookups).

- [x] **H-07 — `rollHexSlotCount` awards 100% wilderness stocking to Civilized hexes under `'jj_unclaimed_only'`**
  - **Location:** `src/simulation/featureGenerator.ts:592-614` (`rollHexSlotCount`)
  - **Issue:** When `allowCivilizedStocking === true` (single-hex `'stock_hex'` mode) and `claimedPolicy === 'jj_unclaimed_only'`, `borderlands` and `outlands` receive `multiplier = 0`, while `civilized` falls into `: 1` and gets 100% wilderness stocking.
  - **Fix direction:** Handle `claimedPolicy === 'jj_unclaimed_only'` consistently across all three claimed territory classes.

- [x] **H-08 — Generated feature ID collision fallback can emit duplicate persistent IDs**
  - **Location:** `src/simulation/featureGenerator.ts:812-826, 1090-1095` (`planSingleHexFeatureGeneration`, `planBulkOutlandsFeatureGeneration`)
  - **Issue:** Collision handling appends `-${existingCount + idx + 1}` once without checking whether the suffixed ID already exists in `existingIds` or inserting emitted IDs into `existingIds`. Re-rolling a hex after deleting an earlier feature can emit duplicate IDs.
  - **Fix direction:** Loop with a counter while `existingIds.has(candidate)` and call `existingIds.add(candidate)` for every generated feature.

- [x] **H-09 — `computeDomainEconomies` fiscal ledger contract mismatches (`directNetIncomeBeforeTributeGp`, `< 75` hamlets, mine override sub-totals)**
  - **Location:** `src/simulation/economy.ts:1221-1234, 1258-1273, 1448-1456, 1486, 1533`; `src/simulation/economyTypes.ts:277`
  - **Issues:**
    1. Line `1452` passes `directNetIncomeBeforeTributeGp: directGross` (gross revenue, not net).
    2. Non-fortified `< 75` family hamlets are excluded from `fiscalUrbanFamilies` and `garrisonBaseFamilies` (L1533), yet included in `ledger.urbanFamilies`, `ledger.totalFamilies` (contradicting `economyTypes.ts:277`), and `directFamilies` (L1449, inflating `18 × F^0.6` tribute).
    3. Under `mine.manualRevenueOverrideGp`, `miningRegalianRevenueGp` and `miningErbkuxRevenueGp` still sum un-overridden values (so sub-totals can exceed `miningRevenueGp`), and `mining.ts:902-904` omits external/church shares from `totalXpIncomeGp`.
  - **Fix direction:** Pass real pre-tribute net; align `< 75` hamlet accounting across `totalFamilies`/`directFamilies`/garrison; reconcile mine sub-breakdowns when overridden.

### 3.2 App State, Politics & Cascading Integrity

- [x] **H-10 — `handleApplyMonthlyTurn` reads variables mutated inside a `setWorldHistory` functional updater**
  - **Location:** `src/App.tsx:1317-1318, 1347-1348, 1470-1476` (`handleApplyMonthlyTurn`)
  - **Issue:** `toastAppliedRuralDelta` and `toastUnallocatedDelta` are assigned inside `setWorldHistory((prev) => { ... })` and read immediately afterward in `setStatusToast(...)`. In React 18/19 automatic batching, functional state updaters execute asynchronously during the next render, so the status toast reads the initial `0` and falsely reports `+0 rural fam`.
  - **Fix direction:** Compute the next state / delta summary from `worldPresentRef.current` (or store the toast string / pass via `useEffect` / compute purely outside the updater before calling `setWorldHistory` and `setStatusToast`).

- [x] **H-11 — Auto-enabling non-civilized fine hexes during domain painting wipes inherited terrain/river/maritime**
  - **Location:** `src/App.tsx:2828-2866` (`handleAssignDomainTargets`)
  - **Issue:** Unlike `handleUpdateSelectedHexes` (`App.tsx:1966-1980`), lines `2860-2864` call `updateHexRecords(activeLayer, toEnable, (rec) => ({ ...rec, domainsEnabledOverride: true }))` directly. On `3-mi` or `1-mi` hexes without a direct record, `rec` is `createDefaultHexRecord(coord)`, creating a direct fine override with `terrain: null, hasRiver: false, hasMaritimeAccess: false` that masks the coarser hex's terrain and rivers.
  - **Fix direction:** Seed new fine records from `resolveHexAtResolution(...).record` (with `demographics: undefined, landValue: undefined`) just like `handleUpdateSelectedHexes`.

- [x] **H-12 — Potential infinite loop in `computeRulerSummaries` if passed cyclic domains**
  - **Location:** `src/politics/rulers.ts:1341-1348` (`computeRulerSummaries`)
  - **Issue:** Walks `curr = domainById.get(curr)?.liegeDomainId ?? null` directly on raw `domains` with **no `visited` Set guard** (unlike `computeFeudalRealmNetwork`, which sanitizes first). If a ruler holds domain `C → A → B → A` where neither `A` nor `B` is in `heldSet`, the loop hangs indefinitely.
  - **Fix direction:** Add a `visited` Set guard and/or traverse `realmNetwork.byDomainId` (already cycle-broken).

- [x] **H-13 — Incomplete cascading cleanup on settlement hex toggle-off and `removeDomainCascade`**
  - **Location:** `src/App.tsx:2081-2100` (`handleToggleSettlementPresence`), `src/App.tsx:2775-2784` (`handleDeleteDomain`), `src/politics/domains.ts:667-700` (`removeDomainCascade`)
  - **Issues:**
    1. `handleToggleSettlementPresence(coord, false)` clears `domains[*].seatSettlementId`, but forgets to clear `mines[*].linkedSettlementId` (compare `handleDeleteSettlement` at `App.tsx:2152-2154`) and forgets to log an auto-event.
    2. `removeDomainCascade` in `domains.ts` does not clean up `mines` (`regalianDomainId` / `surfaceOwnerDomainId`), leaving that logic duplicated only in `App.tsx:2775-2784`.
    3. `App.tsx:2780` sets `surfaceOwnerDomainId: null` on domain delete while leaving `surfaceOwnerMode: 'custom_domain'` unchanged.
  - **Fix direction:** Extend `removeDomainCascade` (or a shared cascade helper) to handle `mines` and reset `surfaceOwnerMode` to `'territorial_lord'` when `surfaceOwnerDomainId` is deleted; reuse settlement deletion cleanup in `handleToggleSettlementPresence`.

### 3.3 React UI, Canvas Input & CSS

- [x] **H-14 — 60–120 Hz full-`App` re-renders on mousemove + `window.keydown`/`keyup` listener teardown on every cursor pixel**
  - **Location:** `src/App.tsx:292-293, 1796-1802, 3641-3646`; `src/components/MapViewport.tsx:659, 755-892`; `src/components/DemographicControls.tsx:1344-1379, 1626-1706`
  - **Issues:**
    1. `MapViewport` invokes `onCursorChange(imagePoint, nextHex)` on every `pointermove` pixel. `App.tsx` stores `cursorPoint` and `hoveredHex` in root `App` state, causing the entire 4,343-line `App` component and whichever unmemoized drawer is open (including `HexInspectorPanel` and unmemoized `inspectHexDemographics` loops in `HexDemographicsSection`) to re-render at 60–120 Hz while merely moving the mouse.
    2. `App.tsx:3641-3646` passes fresh inline arrow functions for `onToggleInspectorShortcut` and `onToggleDomainsShortcut` into `MapViewport`. `MapViewport.tsx:879-892` includes both props in its keyboard `useEffect` dependency array—meaning **`window.removeEventListener` + `window.addEventListener` runs for `keydown` and `keyup` on every single pixel of mouse movement**.
  - **Fix direction:** Wrap `onToggleInspectorShortcut` and `onToggleDomainsShortcut` in `useCallback`; isolate the footer cursor HUD into its own memoized component/ref-driven subscriber (or throttle/commit only on rounded px / hex change); memoize `HexDemographicsSection` inspections and major drawer components.

- [x] **H-15 — `MapViewport` pointer capture leak, trapped drawer focus, stuck `Space` pan, and leaked domain-brush baseline**
  - **Location:** `src/components/MapViewport.tsx:756-786, 867-878, 927-1036, 1171-1306`; `src/App.tsx:2980-2986`
  - **Issues:**
    1. **Missing `onLostPointerCapture`:** `handlePointerDown` calls `setPointerCapture` (unwrapped in try/catch) and adds `pointerId` to `activePointersRef`, but `<canvas>` has no `onLostPointerCapture`. If capture drops without `pointerup`/`pointercancel`, `activePointersRef.size` stays `>= 1` forever, permanently trapping subsequent clicks in 2-pointer pinch mode until page reload.
    2. **Trapped focus on `pointerdown`:** `event.preventDefault()` on a non-focusable `<canvas>` prevents blurring an active `<input>`/`<textarea>` in an open drawer. Clicking a new hex then pressing `G`/`B`/`V`/`F`/`Space` types directly into the drawer input instead of triggering map shortcuts.
    3. **Stuck `spaceHeldRef` & focused button conflict:** No `window.blur` listener resets `spaceHeldRef.current` (Alt+Tab while holding Space permanently jams Space-pan mode), and `Space` does not ignore focused `<button>`/`<a>` or call `preventDefault()`, so pressing Space after clicking a toolbar button activates that button.
    4. **Abandoned brush transaction:** Changing `interactionMode` (e.g. pressing `Escape`) or unmounting mid-drag never calls `onDomainBrushStrokeEnd`, leaving `App.tsx`'s `domainBrushBaselineRef.current` pointing at the old state.
  - **Fix direction:** Attach `onLostPointerCapture={releasePointer}`, guard `setPointerCapture`, blur active inputs (or focus `<canvas tabIndex={-1}>`) on `pointerdown`, reset `spaceHeldRef` on `window.blur`, exclude `<button>`/`<a>` from `Space` capture, and clean up active strokes on mode change/unmount.

- [x] **H-16 — `SenateControls` persists cross-domain/dangling `factionId` into another domain's senators**
  - **Location:** `src/components/SenateControls.tsx:53-68, 96-133, 587-600`; `src/components/DomainsPanel.tsx:1527-1537`
  - **Issue:** `DomainsPanel` renders `<DomainSenateSection domain={activeDomain} ... />` without `key={activeDomain.id}`, and `DomainSenateSection` keeps 11 draft states (including `newSenatorFactionId`) without resetting on domain change or faction deletion. Selecting a faction in Domain A, switching to Domain B (where the `<select>` visually shows `"Independent"`), and clicking `+ Leading Senator` writes Domain A's `factionId` into Domain B's senator.
  - **Fix direction:** Add `key={activeDomain.id}` on `<DomainSenateSection>`, and validate `newSenatorFactionId`/`newSenatorRulerId`/`newSenatorDomainId` against current lists before rendering and submitting.

- [x] **H-17 — Eager `min`-clamping and `NaN → 0/default` coercion break multi-digit and negative keyboard entry**
  - **Location:**
    - `src/components/RulersPanel.tsx:310-325` (`#ruler-cha-input`, `min={3}`), `508-559` (`#ruler-custom-*`), `735-751` (`#politics-elven-penalty-val`)
    - `src/components/MonthlyTurnPanel.tsx:400-418` (`#sim-city-threshold-input`, `min={75}`), `656-688` (`Calamity`, `Custom Roll Mod`), `745-758` (`Final Rural Δ`)
  - **Issue:**
    1. Typing `14` into `#ruler-cha-input` (`min={3}`) immediately clamps the first digit `1` to `3`, producing `34` → `18`. Typing `500` into `#sim-city-threshold-input` (`min={75}`) clamps `5` to `75` → `7500`.
    2. Typing `-` into signed/negative inputs parses as `NaN` and immediately snaps back to `0` (or `-2`), preventing keyboard entry of negative numbers.
    3. Several inputs (`MonthlyTurnPanel.tsx:574,627,684`; `RulersPanel.tsx:519,537,555`) declare HTML `min`/`max` without clamping in JS.
  - **Fix direction:** Create a shared draft-backed numeric input component that holds raw string text while focused and commits clamped numbers on valid input/blur/Enter.

- [x] **H-18 — `RaceMixEditor` deletes custom race row on Backspace and locks into hidden `counts` mode**
  - **Location:** `src/components/DemographicControls.tsx:347-418, 457-474, 558-590` (`RaceMixEditor`)
  - **Issues:**
    1. `handleOtherPctChange` (L396-401) parses empty input `""` as `0` and filters `.filter((o) => o.pct > 0)`, immediately deleting the custom race entry on Backspace.
    2. Switching to `Fam` mode (`inputMode === 'counts'`) when `totalFamilies` later drops to `0` unmounts the `% / Fam` toggle, permanently trapping the editor in `'counts'` mode with all fields stuck at `0`.
    3. On a 100% Human composition, editing `humans` to `80` renormalizes straight back to `100` because all other shares are `0`.
  - **Fix direction:** Only remove custom races via the `×` button; derive `effectiveInputMode = totalFamilies && totalFamilies > 0 ? inputMode : 'pct'`; avoid destructive renormalization mid-typing.

- [x] **H-19 — `MonthlyTurnPanel` retains one-month situational events across consecutive turns**
  - **Location:** `src/components/MonthlyTurnPanel.tsx:114-120, 253-299` (`handleApply`)
  - **Issue:** `handleApply` clears morale/rural overrides but never resets `inputsByDomainId`. One-month situational inputs (`pillagedThisMonth`, `agriculturalInvestmentGp`, `calamityPenalty`, `customMoraleRollMod`, `rulerAdventuredThisMonth`) silently carry over into the next month's proposal if the panel stays open.
  - **Fix direction:** Reset one-month situational fields in `inputsByDomainId` inside `handleApply` (preserving persistent toggles like `rulerAdministersDomain` / `occupationMonths` if desired).

- [x] **H-20 — `MapSetupPanel` `"2-Point Scale"` is a dead end and `"Reset Campaign"` wipes data on a single click**
  - **Location:** `src/components/MapSetupPanel.tsx:315-326, 530-537`; `src/App.tsx:963-995`
  - **Issues:**
    1. `"2-Point Scale"` sets `interactionMode = 'calibrate-scale'` without clearing prior `calibrationPoints` and renders no miles input or Apply button (`MapSetupPanel` receives neither `calibrationPoints` nor `onChangeCalibration`).
    2. `"Reset Campaign"` calls `onResetCampaign` directly on a single click, and `App.tsx:handleResetCampaign` has no confirmation dialog (unlike `HexInspectorPanel.tsx:1372-1402`, which uses a two-step `"Confirm Clear All"` UI).
  - **Fix direction:** Open `GridControlsPanel` when starting `"2-Point Scale"` from Map Setup (or wire shared calibration controls); add the same two-step confirmation guard to `MapSetupPanel`'s Reset button.

- [x] **H-21 — Keyboard-inaccessible Domain Directory rows and `Follow Base (+-1 ...)` sign bug in `DomainsPanel`**
  - **Location:** `src/components/DomainsPanel.tsx:444-491, 1471-1502`
  - **Issues:**
    1. Each domain list row is a `<div role="listitem" onClick={...}>` with no `tabIndex` or `onKeyDown`, blocking keyboard users from selecting domains (and the nested `"Go"` button is disabled when a domain has no territory).
    2. Line `1499` formats `Follow Base ({effCurrent >= 0 ? '+' : ''}{clampMoraleScore(baseMoralePreview.totalBaseMorale)} ...)` using `effCurrent` instead of clamped base morale, displaying **`Follow Base (+-1 ...)`** when base morale is negative and current morale is overridden positive.
  - **Fix direction:** Use a `<button type="button">` for the selectable row body next to the `"Go"` button; check `clampedBase >= 0` for the `+` prefix.

- [x] **H-22 — Undefined `var(--accent)` breaks styles across 4 CSS selectors; missing `.directory-*` / `.entity-card-list` classes leave Mines Directory unstyled**
  - **Location:** `src/index.css:1-29, 1265, 1301, 1506, 2199`; `src/components/MiningControls.tsx:986, 1076, 1087, 1090, 1101`
  - **Issues:**
    1. `:root` defines `--accent-brass`, never `--accent`. Selected domain borders (`.domain-list-item.is-selected`), checkbox accent colors (`.checkbox-row input[type='checkbox']`), and `.ownership-name-btn:hover` / `.big-brush-link-btn:hover` fail to resolve.
    2. `MiningControls.tsx` uses `.entity-card-list` (CSS has `.entity-card-stack`) and `.directory-list` / `.directory-row` / `.directory-row-main` / `.directory-row-meta` (CSS has `.entity-directory-list` / `.entity-dir-row` / `.entity-dir-name` / `.entity-dir-meta`), rendering the World Mines Directory as raw unstyled browser buttons.
  - **Fix direction:** Replace `var(--accent)` with `var(--accent-brass)` (or alias `--accent` in `:root`), and align `MiningControls.tsx` class names with `src/index.css`.

---

## 4. Medium Findings

### 4.1 Simulation Modules

- [x] **M-01 — `fallbackExpectedTerrainLV` in `mining.ts` diverges from `economy.ts` on 5 terrain cases**
  - **Location:** `src/simulation/mining.ts:441-463` vs. `src/simulation/economy.ts:161-245`
  - **Issue:** Currently both live call sites (`economy.ts:1240` and `MiningControls.tsx:375`) pass `resolveHexLandValue`, so the fallback is dormant in the UI, but any direct caller/test omitting `resolveHexLandValue` gets wrong LV on `forest` (`5` vs `6`), `dense_forest` (`4` vs `6`), `scrubland` (`5` vs `6`), `marsh` (`4` vs `5`), and `null` (`6` vs `0`).
  - **Fix direction:** Move `getTerrainLandValueDice` to `economyTypes.ts` and reuse it in `mining.ts`.

- [x] **M-02 — `NaN` in any morale modifier or fiscal rate silently awards `+2 Morale`**
  - **Location:** `src/simulation/moraleSimulation.ts:458-481, 518-561` (`resolveMoraleRoll`, `buildDomainMonthlyMoraleModifiers`)
  - **Issue:** Unchecked `NaN` propagates into `adjustedTotal`; every `<=` comparison evaluates `false`, falling through to the final `else` branch (`moraleDelta = +2`). Also, L518-521 `Math.trunc(pen) || -1` gives `garrisonRateGp = 0.5` a `-1` penalty (same as `1.9`) while `0.0` jumps to `-2`.
  - **Fix direction:** Sanitize all numeric inputs with `Number.isFinite` and validate `adjustedTotal` before branching.

- [x] **M-03 — `Math.round(-0.5) === -0` & missing shrinkage redistribution in `applyDomainRuralDeltaToHexLayers`**
  - **Location:** `src/simulation/moraleSimulation.ts:1330-1370`
  - **Issue:** For negative deltas on partially carved hexes (`storageActual = -1, uncarvedFraction = 0.5`), `Math.round(-0.5)` returns `-0`, reporting `appliedDelta: 0` and `unallocatedDelta: -1` despite removing a storage family. Also, when shrinkage clamps a slot at `0`, leftover negative delta is not redistributed to remaining populated slots.
  - **Fix direction:** Use sign-symmetric rounding and redistribute clamped negative remainders across remaining positive slots.

- [x] **M-04 — `scaleRuralProfileToFamilies` ignores `churchRoundingMode`, leaves `churchSharePct` stale, and lacks `NaN` guards**
  - **Location:** `src/simulation/moraleSimulation.ts:925-981`
  - **Issue:** Hardcodes `Math.round`, does not update `churchSharePct` when `churchMode === 'families'`, lacks `Number.isFinite` checks, and re-implements Hamilton apportionment instead of calling `normalizeSerfdomCounts`.
  - **Fix direction:** Accept `roundingMode`, keep `churchSharePct` synced, and reuse `normalizeSerfdomCounts`.

- [x] **M-05 — `proposeDomainMonthlyTurn` & `proposeCityMonthlyTurn` ignore `domain.fiscal` when `ledger` is `null`**
  - **Location:** `src/simulation/moraleSimulation.ts:684-690, 877-886`
  - **Issue:** Falls back to hardcoded `2/1/2/1` rates instead of `sanitizeDomainFiscalSettings(domain.fiscal)` when `ledger === null`.
  - **Fix direction:** Fall back to `sanitizeDomainFiscalSettings(domain?.fiscal)`.

- [x] **M-06 — `planDomainBigBrush` carved-slot rounding drift & `loneForeignHalf` whole-hex sampling distortion**
  - **Location:** `src/simulation/domainBigBrush.ts:1478-1488, 2100-2126`
  - **Issue:** Rounding `desiredEffective / uncarvedFraction` introduces up to `±0.5 * uncarvedFraction` drift per carved slot without compensating on uncarved slots. When freezing a `loneForeignHalf`, `sampleInheritedDemographicsForHex` samples the entire fine hex rather than clipping strictly to the complementary half-polygon.
  - **Fix direction:** Compensate carved-slot drift across uncarved slots; clip `loneForeignHalf` sampling against the complementary half-polygon.

- [x] **M-07 — `planHexRuralRedistribution` `slotId` mismatch on uncustomized owned-both-halves hexes**
  - **Location:** `src/simulation/domainBigBrush.ts:1067-1072, 2262, 2302-2316`
  - **Issue:** A domain owning both halves without `halfOverrides` collapses to a `:whole` slot; passing `halfSide: 'negative' | 'positive'` fails to find `slotId` and returns `canRedistribute: false`.
  - **Fix direction:** Materialize `halfOverrides` in `buildWorkingHexLayersForHexRedistribution` when `halfSide !== 'whole'`, or document and normalize to `'whole'`.

- [x] **M-08 — `evaluateHexOverlayDemographicsFast` omits `mines` and coarser-domain fallback on split fine hexes**
  - **Location:** `src/simulation/demographics.ts:3203-3359`
  - **Issue:** `pop_density` overlay ignores mine carrying-capacity deductions, and `computeHalfMax` (L3245-3268) checks only `directPieces` without the coarser-territory `findDirectDomainAtPoint` fallback used in `inspectHexDemographics` (L2228-2248).
  - **Fix direction:** Accept optional `mines`/`miningRules` and share half-cap resolution with `inspectHexDemographics`.

- [x] **M-09 — `materializeDraftsOnHex` `4 px` radius floor can place `1-mi` generated features outside the hex**
  - **Location:** `src/simulation/featureGenerator.ts:669-682`
  - **Issue:** `Math.max(4, Math.min(34, radiusPx * 0.42))` can exceed the inscribed circle radius (`radiusPx * √3 / 2`) when `radiusPx < 4`, placing features into adjacent `1-mi` hexes.
  - **Fix direction:** Remove the `4 px` floor (clamp strictly below `radiusPx * 0.75`).

- [x] **M-10 — `mining.ts` `assignedFamilies` rounding/`NaN` inconsistency, zero-family override flag, and misleading improvement warning**
  - **Location:** `src/simulation/mining.ts:147, 359, 380-390, 567, 701-708, 714-772`
  - **Issue:** `evaluateMine` floors `assignedFamilies`, while `getMineAgCapSlotsDeducted` and `evaluateWoodlandCoppice` do not (and `evaluateWoodlandCoppice` lacks `Number.isFinite` guards); `N === 0` returns `0` cash while setting `isOverridden: mine.manualRevenueOverrideGp !== null`; L701-708 always warns that hydraulic tech is disabled when `bonus > cap` on `human_full_time` even when `humanHydraulicTechUnlocked === true` (e.g., bonus `3` clamped to `2`).
  - **Fix direction:** Normalize `assignedFamilies` consistently; align `isOverridden` with `N === 0`; tailor the improvement cap warning.

- [x] **M-11 — `computeDomainEconomies` computes `weightedAverageLV` after Transitional discount and calls adjustment twice**
  - **Location:** `src/simulation/economy.ts:1425, 1490, 1496-1498`
  - **Issue:** `weightedAverageLV` divides post-discount `ruralLandRevenueGp` by `serfEquivalent`, understating average hex LV relative to `ruralContributions`; `computeTransitionalRuralLandAdjustment` runs twice identically per domain.
  - **Fix direction:** Cache the adjustment result once per domain and compute `weightedAverageLV` from raw LV (or expose both raw and effective LV).

### 4.2 Geometry, Map Rendering & Canvas

- [x] **M-12 — `drawHexGridLayer` runs full overlay loop over tens of thousands of hexes when `gridTooDense && highlightOrigin`**
  - **Location:** `src/map/canvasRenderer.ts:334-358`
  - **Issue:** When zoomed out at `1-mi` resolution (`screenFlatPx < 7`) with `highlightOrigin === true` (`pick-origin` mode), the early return at L335 is skipped, `getVisibleHexes` allocates tens of thousands of hexes, and the thematic overlay loop at L356 runs **without** checking `!gridTooDense` (unlike grid lines/selection/hover at L535/575/595). Conversely, when `!highlightOrigin`, the early return hides all thematic overlays and selected hexes at `1-mi` zoomed out.
  - **Fix direction:** Gate the overlay loop on `!gridTooDense` (or draw only the origin marker when `gridTooDense && highlightOrigin`).

- [x] **M-13 — `canvasRenderer.ts` overlay inconsistencies: missing split-half revenue labels, 6-mi-hardcoded revenue scale, missing fine-override borders, and `showMines` default mismatch**
  - **Location:** `src/map/canvasRenderer.ts:266, 382-481, 494-530, 794, 873, 1222-1234`
  - **Issues:**
    1. `rural_revenue` on `sampled.halfSplit` (L390-408) omits the gp label drawn in the non-split branch (L415-429).
    2. `rural_revenue` color curve (`Math.sqrt(gp / 12000)`, L266) is hardcoded to `6-mi` scale, flattening `1-mi` cells (1/36 area).
    3. Direct fine-override gold borders (`FINE_OVERRIDE_ACCENT`, L522-530) are skipped by early `continue` for `pop_density`, `freedom`, `church_share`, `land_value`, `rural_revenue`, and `mines`.
    4. `drawWorldEntitiesLayer` defaults `showMines = true` (L873), whereas `hitTestWorldEntity` treats omitted `showMines` as falsy (L794).
    5. `hexColorToRgba` (L1222-1234) only parses 6-digit `#rrggbb` strings and silently falls back to brass on `#rgb` or `rgb(...)`.
  - **Fix direction:** Scale revenue ramp by `(activeResolution / 6) ** 2`, draw fine-override borders consistently, default `showMines = true` in `hitTestWorldEntity`, and render split-half labels when `screenFlatPx` allows.

- [x] **M-14 — `resolveHexAtResolution` partial-overlap inheritance diverges from `resolveOverlayRecordFast` and `straddlesBoundary` contract**
  - **Location:** `src/geometry/multiscale.ts:60, 250-325, 333-372`
  - **Issue:** On a `1-mi` or `3-mi` hex overlapping 80% unedited parent A and 20% edited parent B, `resolveHexAtResolution` picks the first *populated* overlap (20% B) and `parentOverlaps` omits 3-mi parents at 1-mi resolution, while `resolveOverlayRecordFast` checks the center point (80% A, returning `null`). Also `straddlesBoundary` is set to `parentOverlaps.length > 1` unconditionally, contradicting the L60 JSDoc (*"straddles multiple coarser hexes with differing data"*).
  - **Fix direction:** Align dominant-parent selection semantics across inspector and overlay, and compute `straddlesBoundary` based on actual data differences (or update the JSDoc).

- [x] **M-15 — Duplicated `canonicalEdgeKey` uses different quantization precision (`2×` vs `4×`) and does not handle T-junctions**
  - **Location:** `src/politics/domains.ts:1150-1163` vs. `src/politics/rulers.ts:1445-1454`
  - **Issue:** `domains.ts` quantizes coordinates by `Math.round(v * 2)` (`0.5 px`) while `rulers.ts` uses `Math.round(v * 4)` (`0.25 px`), risking stray internal border edges on floating-point half-hex vertices. Neither splits T-junction edges when a half-hex abuts a full hex along a cut vertex.
  - **Fix direction:** Extract a single shared `canonicalEdgeKey` helper with consistent precision; document or handle T-junction collinear splitting if clean half-hex-to-full-hex borders are needed.

### 4.3 App Shell, Politics, Clock, Persistence & Dev Server

- [x] **M-16 — Unconditional success toasts on no-op Big Brush and Redistribution actions**
  - **Location:** `src/App.tsx:2548, 2600-2610, 2636-2641, 2658-2660, 2685-2687, 2702-2704`
  - **Issue:** `handleApplyDomainBigBrush`, `handleRedistributeHexRuralWithinDomain`, and `handleRedistributeSettlementUrbanWithinDomain` fire `"Applied..."` / `"Set ... and redistributed..."` toasts even when `setWorldHistory` returns `prev` unchanged (`!hasAnyChanges` or `!canRedistribute`).
  - **Fix direction:** Pre-evaluate (or check plan validity) before firing the toast.

- [x] **M-17 — Hardcoded pixel offsets place added settlements and features outside the target `1-mi` hex**
  - **Location:** `src/App.tsx:2032-2036` (`handleAddSettlementOnHex`), `2277-2285` (`handleAddFeatureOnHex`)
  - **Issue:** Offsets of `16–28 px` (settlements) and `22–34 px` (features) exceed the `~12 px` apothem of a `1-mi` hex (`24 px` flat-to-flat), dropping newly added entities into neighboring hexes.
  - **Fix direction:** Scale radial offsets relative to `computeHexMetrics(activeResolution, calibration.pixelsPerMile).radiusPx * 0.45`.

- [x] **M-18 — Single generated feature selects stale ID on collision; `isDwarvenDomain: false` clobbers non-regular domain types**
  - **Location:** `src/App.tsx:2318-2342` (`handleAddGeneratedFeatures`), `2502-2506` (`handleUpdateDomain`)
  - **Issues:**
    1. If `generated.length === 1` and its ID collided and was renamed inside `setWorldHistory` (L2319), line `2341` calls `setSelectedEntity` with the old colliding ID.
    2. Line `2505`: toggling `{ isDwarvenDomain: false }` on an `'elven'`, `'barbarian'`, or `'transitional'` domain overwrites `domainType` to `'regular'`.
    3. Line `2471-2477`: rejecting a vassalage cycle silently returns `prev` with no status toast/feedback.
  - **Fix direction:** Deduplicate IDs before `setWorldHistory`; only switch `domainType` to `'regular'` when `d.domainType === 'dwarven'`; emit feedback on cycle rejection.

- [ ] **M-19 — Direct map clicks, entity drags, and settlement recognition skip Campaign Mode auto-logging**
  - **Location:** `src/App.tsx:1770-1778, 1882-1905, 2091-2099, 3084-3152`
  - **Issue:** Placing settlements/features/mines via map click (`handleMapClick`), dragging entities (`handleEntityMove`), toggling settlements off, and recognizing settlements do not call `withCampaignAutoEvent`, unlike Inspector button creation (`handleAddSettlementOnHex`, `handleAddMineOnHex`).
  - **Fix direction:** Route all world-mutating entity creations/moves/removals through `withCampaignAutoEvent`.

- [ ] **M-20 — Async map loading race conditions, StrictMode side-effect in state updater, and active `File` URL leak on unmount**
  - **Location:** `src/App.tsx:757-772, 833-854, 902-918, 1619-1644`
  - **Issues:**
    1. `replaceMapImage` calls `previous.revoke?.()` inside a React state updater (impure side effect invoked twice in StrictMode).
    2. Unmount cleanup (L767-772) closes over the initial sample `mapImage` (`[]` deps) and never revokes a later user-opened `File` object URL.
    3. Rapid map switches (`handleOpenMapFile` / `handleSelectLocalMapByUrl` / `handleLoadCampaignFile`) lack a request sequence/abort guard, so a slower earlier load can overwrite a newer selection.
  - **Fix direction:** Track active `mapImageRef` + monotonic load token `loadRequestIdRef`, and revoke previous URLs in an effect/callback outside state updaters.

- [ ] **M-21 — Undo/Redo boundary inconsistencies (`simulationRules`, `handleChangeClockOption`, stale `ARCHITECTURE.md`)**
  - **Location:** `src/App.tsx:218, 246-250, 1168-1183, 4137`; `ARCHITECTURE.md:76`
  - **Issue:** `politicsRules`, `demographicRules`, and `miningRules` live inside `worldHistory` (undoable), whereas `simulationRules` is separate `useState` (non-undoable). Inside `campaignClock`, `handleChangeClockOption` mutates `worldHistory.present` without `pushHistoryState` while all other clock edits push history—and `ARCHITECTURE.md:76` still states `campaignClock` is kept outside `worldHistory`.
  - **Fix direction:** Move `simulationRules` into `CampaignWorldState` (or document non-undoable config consistently), align `handleChangeClockOption`, and update `ARCHITECTURE.md:76`.

- [ ] **M-22 — Static `VASSALAGE_RELATIONSHIPS` labels hardcode `-1` / `-3` regardless of `politicsRules`**
  - **Location:** `src/politics/politicsTypes.ts:209-237`
  - **Issue:** Static `.label` strings hardcode `(Base Loyalty −1)` and `(Base Loyalty −3)` even when the GM configures `nonHenchmanBaseLoyalty` (e.g., `-2` RAW or `0`) or `distantVassalLoyaltyPenalty`.
  - **Fix direction:** Compute dynamic labels from `getVassalageRelationshipBaseLoyalty(rel, politicsRules)` wherever rendered.

- [ ] **M-23 — Persistence & clock robustness gaps (`localStorage` non-atomic write, `sanitizeMines` ID drop, preset overwrite, `advanceCampaignDateByDays` loop)**
  - **Location:** `src/persistence/campaignFile.ts:1139-1143, 1187-1188, 1650-1651`; `src/persistence/useCampaignAutosave.ts:181`; `src/campaign/campaignClock.ts:175, 201-247`
  - **Issues:**
    1. `saveCampaignToStorage` (L1650-1651): If `CAMPAIGN_STORAGE_KEY` succeeds right at the ~5 MB quota and `CAMPAIGN_STORAGE_META_KEY` throws `QuotaExceededError`, new data is persisted with an outdated revision token.
    2. `useCampaignAutosave.ts:181`: `handleExternalStorageEvent` ignores `event.key === CAMPAIGN_STORAGE_KEY` (e.g., external removal/overwrite without touching `.meta`).
    3. `sanitizeMines` (L1187-1188) silently drops entries with missing `id`, unlike `sanitizeSettlements`/`Features`/`Domains`/`Rulers` (which assign fallback IDs).
    4. `sanitizeMiningRules` (L1139-1143) overwrites custom `zehntRate`/`mintPreemptionRate`/`erbkuxShare` whenever `bergregalPreset !== 'custom'`.
    5. `advanceCampaignDateByDays` (L212-244) loops month-by-month (`O(deltaDays/30)`) and doesn't clamp resulting years to `[-9999, 99999]`; `parseCampaignDateInput` regex `-?\d{1,5}` accepts `-99999`.
  - **Fix direction:** Write meta/handle rollback or quota check cleanly; watch both storage keys; generate fallback mine IDs; compute day stepping in `O(1)` via Rata Die inverse and clamp year bounds.

- [x] **M-24 — `vite.config.ts` local-maps middleware lacks stream error handling, `new URL` guard, and symlink/SVG hardening**
  - **Location:** `vite.config.ts:15, 59, 84-103`
  - **Issue:** `fs.createReadStream(candidate).pipe(res)` has no `.on('error', ...)` handler (an I/O error crashes the Vite dev server); `new URL(req.url, 'http://localhost')` can throw on malformed URLs; `path.resolve` prefix check does not resolve symlinks (`fs.realpathSync`), and `existsSync` + `statSync` is a TOCTOU pair; `.svg` is served as `image/svg+xml` without `X-Content-Type-Options: nosniff` / `Content-Security-Policy: sandbox`.
  - **Fix direction:** Wrap `new URL` in try/catch, attach `.on('error', ...)` on the stream, validate `fs.realpathSync(candidate)` stays under `fs.realpathSync(resolvedRoot)`, and add `X-Content-Type-Options: nosniff` (plus sandbox CSP for SVG).

### 4.4 UI Components & CSS

- [x] **M-25 — Stale filter/select state across `CampaignClockPanel`, `SettlementsPanel`, `DomainsPanel`, `HexInspectorPanel`, and `WorldEntitiesSection`**
  - **Locations:**
    - `src/components/CampaignClockPanel.tsx:78, 84, 98-103, 138-150, 661-670`: `compareTargetId` desyncs when baseline is absent or selected snapshot is deleted; `eventDomainId` persists deleted domain IDs into new events; search input unmounts when `events.length < 4` while retaining active `filterQuery`.
    - `src/components/DomainsPanel.tsx:420-429, 1150-1165`: Search input unmounts when `domains.length < 4` while retaining `searchQuery`; `#edit-domain-dwarven-checkbox` bypasses Transitional 20-year restrictions and leaves stale `transitionalStartedYear`.
    - `src/components/SettlementsPanel.tsx:91, 219-225`: Deleting the filtered domain leaves `domainFilter` holding a dead ID (empty list while dropdown shows `"All domains"`).
    - `src/components/HexInspectorPanel.tsx:236-240`: `assignDomainId` effect includes `domains` in deps, overwriting the user's chosen dropdown domain whenever *any* domain updates.
    - `src/components/WorldEntitiesSection.tsx:1167-1200, 1319-1427` (`HexInspectorPanel.tsx:1117`): `HexSettlementsAndFeaturesSection` retains open forms, dirty inputs, and deleted custom template IDs across hex switches.
  - **Fix direction:** Derive effective filter/select IDs against live lists during render, keep search inputs visible while `query.length > 0`, key hex-scoped forms by hex coord, and route Dwarven toggle through Transitional domain rules.

- [x] **M-26 — Numeric/form UX bugs in `DemographicControls`, `EconomyControls`, `GridControlsPanel`, `MiningControls`, `MonthlyTurnPanel`, and `FeatureGeneratorControls`**
  - **Locations:**
    - `src/components/DemographicControls.tsx:159-307, 657-715, 1503`: Numeric rules snap to defaults on partial typing (`"0.8"` → `5`); `SerfdomEditor` destroys proportions on Backspace; bulk rural input allows negative numbers (missing `Math.max(0, ...)`).
    - `src/components/EconomyControls.tsx:103-116, 355-359`: Materializing an inherited hex LV hardcodes resolved `jjOreGrade` instead of preserving `'auto'` (`null`).
    - `src/components/GridControlsPanel.tsx:86-111, 424-443, 483-506`: Cannot type negative origins or decimals cleanly because `NaN` discards `""`, `"-"`, `"24."`.
    - `src/components/MiningControls.tsx:123-137, 212-245, 563-567, 654-661`: `forbidsSeasonal` is not disabled in `#mine-regime-*` `<select>`; `#mine-reserves-*` permanently inflates `initialReserves` on every keystroke; HTML `max` mismatches JS bounds.
    - `src/components/MonthlyTurnPanel.tsx:108, 562-689`: `advanceMonthOnApply` never syncs when switching workspace mode while open; 6 Month Events fields have unlinked `<label>`s.
    - `src/components/DomainBigBrushControls.tsx:73-80, 124-130`: Props-to-state `useEffect` triggers double renders and duplicate `planDomainBigBrush` runs on every campaign edit.
    - `src/components/FeatureGeneratorControls.tsx:314-350, 398-406`: Runs synchronous full-map outlands dry-run on every seed keystroke.
  - **Fix direction:** Adopt shared draft numeric input, use `useDeferredValue(seed)` for bulk feature preview, derive Big Brush defaults in render instead of `useEffect`, disable forbidden regimes, and link form labels.

- [x] **M-27 — `MapViewport` double-click triggers 2× `onHexClick`; mid-drag `Space` freezes entity preview**
  - **Location:** `src/components/MapViewport.tsx:1084-1139, 1229-1279`
  - **Issue:** Double-clicking to zoom fires `onHexClick` twice beforehand (opening Inspector even on Shift+double-click zoom-out); pressing `Space` while dragging a pin falls into the pan branch and leaves `draggingEntityRef` frozen on canvas.
  - **Fix direction:** Keep active entity drags in the drag branch once `draggingEntityRef.current !== null`; suppress selection opening on double-click gestures where appropriate.

- [x] **M-28 — `src/index.css` button sizing override, drawer grid overflow, duplicate selectors, missing utility classes, and banner/wide-drawer overlap**
  - **Location:** `src/index.css:195-196, 268-283, 319, 385, 467 vs 1212, 528 vs 1247, 608-616, 738-743, 1161-1166, 1235-1239, 1818, 1987-1992`
  - **Issues:**
    1. `.btn { min-height: 29px }` overrides `.btn-xs` (`height: 24px`), `.btn-icon` (`27px`), and `.btn-group-item` (`27px`); similarly `.num-input { height: 28px }` isn't shrunk by `.num-input--compact { min-height: 24px }`.
    2. `.two-col-inputs` / `.grid-two-col` use `1fr 1fr` instead of `repeat(2, minmax(0, 1fr))` while `.select-input--compact` sets `width: auto`, letting long `<option>` text blow out the 296px drawer width.
    3. Undefined classes used in JSX: `.inline-error` (`MapSetupPanel.tsx:392`), `.warning-inline` (`MonthlyTurnPanel.tsx:712`), `.btn-sm` (`CampaignClockPanel`, `DomainsPanel`, `MonthlyTurnPanel`), `.btn-secondary` (`SenateControls`), `.race-mix-editor--compact` (`DemographicControls`).
    4. Duplicate `.drawer-subtitle` (L467, L1212) and `.field-label` (L528, L1247) rules.
    5. `.mode-banner` (`calc(100% - 340px)`) and `.autosave-banner` (`z-index: 20`) overlap `.controls-drawer--wide` (`440px`, `z-index: 17`) on medium viewports.
  - **Fix direction:** Reset `min-height`/`height` on compact modifiers, use `minmax(0, 1fr)` + `max-width: 100%`, consolidate duplicate selectors, and define or replace missing class names.

---

## 5. Performance & Scalability Bottlenecks

- [x] **P-01 — `Object.keys(layers.*).length > 0` allocated per visible hex in canvas render loops**
  - **Locations:** `src/geometry/multiscale.ts:353, 362`; `src/simulation/demographics.ts:1089, 1100, 1520, 1530, 1977-1978, 3241-3244`; `src/simulation/economy.ts:356, 360, 390, 404, 455, 1759-1765, 1956`
  - **Impact:** Allocating full key arrays of `hexes6mi` (hundreds/thousands of strings) for every visible hex on every canvas frame causes heavy GC churn during pan/zoom; `evaluateHexOverlayDemographicsFast` and `evaluateHexOverlayEconomyFast` also rebuild `new Map(domains)` and linearly scan `territories` and `features` per hex.
  - **Fix direction:** Replace with an `O(1)` `hasAnyKeys(obj)` helper (`for (const _ in obj) return true; return false;`) and pass pre-indexed maps/spatial buckets into overlay evaluators.

- [x] **P-02 — `inspectHexDemographics` rebuilds all campaign atoms (`O(H_total)`) instead of using existing `O(1)` sampler**
  - **Location:** `src/simulation/demographics.ts:2433-2444` vs. `1967-2141`
  - **Impact:** Selecting any inherited `3-mi`/`1-mi` hex scans the entire campaign via `buildDemographicAtoms` + `sampleCoarserDemographicsInPolygon`, despite `sampleInheritedDemographicsForHex` already implementing the exact `O(1)` path in the same file.
  - **Fix direction:** Switch Case 2 of `inspectHexDemographics` to `sampleInheritedDemographicsForHex` and remove dead `sampleCoarserDemographicsInPolygon`.

- [x] **P-03 — Unindexed nested polygon loops (`O(T × A × C)` / quintuple nesting) and linear territory scans**
  - **Locations:** `src/simulation/demographics.ts:2683-2816, 3037-3128`; `src/simulation/economy.ts:972-1119`; `src/politics/domains.ts:759-794, 828-876, 900-996`; `src/geometry/multiscale.ts:186-231`
  - **Impact:** Same-resolution (`6-mi × 6-mi`) pairs iterate `O(T × A)` instead of `O(1)` `cellKey` lookup; `economy.ts` reaches quintuple nesting for finer LV-only cells; `findDirectDomainAtPoint` scans all territories linearly per settlement/feature/mine (`O((S + F + M) × T)`) and calls `imagePointToHex` twice per matching piece; `findFineOverridesInHex` scans all fine overrides linearly.
  - **Fix direction:** Index pieces/atoms by `(resolution, cellKey)` for same-resolution `O(1)` matching and use `findIntersectingHexes` or coarse grid buckets for cross-resolution pairs.

- [x] **P-04 — Unculled political domain rendering in `drawDomainsLayer`**
  - **Location:** `src/map/canvasRenderer.ts:1276-1324`
  - **Impact:** Draws all polygons (3 full resolution passes) and all `outerEdges` for every domain across the entire map with zero viewport bounding-box culling on every pan/zoom frame.
  - **Fix direction:** Precompute per-domain and per-polygon bounding boxes in `buildDomainRenderGeometry` and skip off-screen domains/polygons/edges.

- [x] **P-05 — Redundant full-campaign recomputation in `App.tsx`, `domainBigBrush.ts`, and `campaignFile.ts`**
  - **Locations:**
    - `src/App.tsx:342-665`: `domainSummaries`, `domainDemographics`, `domainEconomies`, `regionalDemographics`, `feudalRealmNetwork` (also computed inside `computeDomainEconomies`), and `liveWorldSnapshot` (computed even when Timeline drawer is closed / in Generative Mode) all recompute overlapping multiscale geometry independently on edits.
    - `src/simulation/domainBigBrush.ts:2432-2473`: `applyHexRuralRedistribution` runs `planDomainBigBrush` **3 times** per Apply (`planHexRuralRedistribution` runs it 2 times per preview).
    - `src/persistence/campaignFile.ts:1307-1319`: `prepareSerializedCampaign` runs `sanitizeSettlements` **twice** on every 300 ms autosave.
    - `src/components/HexInspectorPanel.tsx:310-316, 843-850, 1131-1148`: Recomputes `countEditedHexesAcrossLayers`, `inspectHexOwnership`, and 2× `findDirectDomainAtPoint` per settlement on every render without `useMemo`.
  - **Fix direction:** Allow `applyDomainBigBrush` to accept a precomputed plan; compute `liveWorldSnapshot` lazily when Clock drawer/campaign actions need it; deduplicate `sanitizeSettlements` pass; memoize `HexInspectorPanel` derivations.

- [x] **P-06 — Zero `React.memo` usage and `922.7 kB` unsplit JS bundle**
  - **Locations:** All 18 React components; `vite.config.ts`
  - **Impact:** Every root state update re-renders open drawers; all 8 collapsible drawers load eagerly in the initial bundle.
  - **Fix direction:** Lazy-load secondary drawers (`MonthlyTurnPanel`, `CampaignClockPanel`, `RulersPanel`, `SettlementsPanel`, `MapSetupPanel`) via `React.lazy` + `Suspense`, and memoize heavy drawer components after isolating cursor HUD state (H-14). *(Wave 4: All 8 drawers converted to `React.lazy` + `<Suspense>` + `React.memo`, `AppTopbar`/`MapFooterHud` extracted & memoized, Rollup `manualChunks` added; initial `index` JS chunk reduced to `183.95 kB` / `55.32 kB` gzip with zero chunk-size warnings.)*

---

## 6. Low Findings & Code Hygiene

| ID | File & Lines | Issue |
|---|---|---|
| **L-01** | `src/components/AutosaveBanner.tsx:54-68` | Destructive storage overwrite buttons have no inline confirmation; `paused-recovery` mentions loading a JSON backup without offering a Load button. |
| **L-02** | `src/components/CampaignClockPanel.tsx:382, 517, 610, 662, 682` | Silently truncates snapshots to 6 and chronicle entries to 120 with no count indicator (older snapshots become undeletable); 3 inputs lack labels/`aria-label`. |
| **L-03** | `src/components/DemographicControls.tsx:423-427, 576-603, 1146, 1338, 1948-1979` | Non-ASCII custom race names collapse to `"-"` slug; custom race rows stay `%` in `Fam` mode; `activeHalfTab` persists across hex switches; `tablist`/`tab` lacks `aria-controls`/`role="tabpanel"`. |
| **L-04** | `src/components/DomainBigBrushControls.tsx:286-298, 315-316, 607, 850, 908` | Unpinning writes `false` instead of deleting override key (keeps `anyDraftActive` true); pin toggles lack `aria-pressed`; `.stacked-bar` lacks `role`. |
| **L-05** | `src/components/DomainsPanel.tsx:191-193, 320-331, 509-557, 1481, 1546, 1566` | ~~`useEffect` depends on `[domains.length]` while reading `domains`~~ *(Fixed in Wave 4)*; map-mode/brush buttons lack `aria-pressed`; morale select & tag input lack labels; tag add omits `normalizeTags` (mitigated by `App.tsx:2509`). |
| **L-06** | `src/components/EconomyControls.tsx:184, 438-440, 893, 949` | `<label htmlFor="bulk-ore-mode-select">` points to nonexistent ID; toggle buttons lack `aria-expanded`; ledger expansion persists across domain switches. |
| **L-07** | `src/components/FeatureGeneratorControls.tsx:104` | Duplicates seed fallback `'c1028-features'` instead of using `plan.seed`. |
| **L-08** | `src/components/GridControlsPanel.tsx:403-523`; `MapSetupPanel.tsx:315-427` | Toggle buttons lack `aria-pressed`; `MapSetupPanel.tsx:365,400` use orphaned `<label>` elements. |
| **L-09** | `src/components/MapViewport.tsx:315-340, 736, 838-861, 1140-1165` | `handleWheel` omits `size <= 0` guard; `Arrow*` shortcuts fire on focused `role="radio"` buttons; 26 refs mutated directly in render; pinch zooms without translating midpoint pan. |
| **L-10** | `src/components/MiningControls.tsx:201, 889, 1079, 1091-1094` | Hardcodes 2-preset ternary label instead of `preset.label`; warning box lacks `role="alert"`; `MinesOverviewSection` recomputes `getEntityHexCoord` per render and triggers double focus via `onSelectEntity` + `onFocusEntity`. |
| **L-11** | `src/components/RulersPanel.tsx:136, 169-176, 362-375, 505, 645` | Delete Ruler has no confirmation; orphaned `<label>` & swatch picker lacks `radiogroup`/`radio` ARIA; Rules toggle lacks `aria-expanded`; ruler pills lack `aria-pressed`. |
| **L-12** | `src/components/SenateControls.tsx:79, 111-113, 461-492, 565-667` | `handleAddSenator` omits `Math.min(20000, ...)` clamp; 10 faction/senator CRUD inputs lack labels/`aria-label`. |
| **L-13** | `src/components/SettlementsPanel.tsx:94-96, 295, 363, 528, 575`; `WorldEntitiesSection.tsx:643, 823, 980-998, 1557-1838`; `index.css:820-826, 1444` | `expandedSettlementId` doesn't sync with `selectedEntity`; hardcoded `0.005` instead of `STRONGHOLD_MAINTENANCE_RATE_MONTHLY`; `WorldEntitiesOverviewSection` runs full `computeSettlementUrbanRevenue` just to read market class; empty-state copy misreports filtered-out lists; deleted custom template leaves orphaned `subtypeId`; `.notes-input:focus` lacks focus ring; `.domain-pill--danger` sets `border-color` with no border. |
| **L-14** | `src/simulation/demographicTypes.ts:63-64, 179-191`; `demographics.ts:1108-1123`; `domainBigBrush.ts:607`; `featureGenerator.ts:178, 202` | `isDefaultHumanRaceComposition` mixes `1e-6` with strict `=== 0`; shallow `Readonly` on `DEFAULT_DEMOGRAPHIC_RULES`; mixed-classification split hex shows one side's label next to averaged cap; `NaN` comparator/table fallbacks. |
| **L-15** | `src/persistence/campaignFile.ts:157-164, 1293-1638`; `useCampaignAutosave.ts:6, 36-213, 256-267` | Stale `CampaignDocumentV6`/`V8`/`V10` type aliases and JSDoc comments (schema is `v11`); `controllerRef` instantiated during render instead of lazy ref/effect; `sanitizeCampaignWorldSnapshot` & `sanitizeCampaignEvents` accept unused `_calendarMode`. |
| **L-16** | `src/campaign/worldEntities.ts:906-911`; `hexData.ts:351-353`; `politics/domains.ts:164-174`; `geometry/gridDetector.ts:526`; `map/viewport.ts:224-244` | `createStableId` uses `Math.random().toString(36).slice(2, 8)` (variable length, non-UUID); `updateHexRecords` clones object even when `coords.length === 0`; redundant branch in `getDomainKindDisplayLabel`; `detectHexGrid*` doesn't guard `hexMiles <= 0` or buffer length; `preserveCenterOnResize` doesn't re-clamp `scale` to new zoom bounds. |
| **L-17** | `src/geometry/hexGrid.ts:209`; `src/simulation/demographics.ts:1851` | Dead/unused exports (`VisibleHexBounds`, `sampleCoarserDemographicsInPolygon` once P-02 lands, plus ~115 internal-only exported types/helpers). |
| ~~**L-18**~~ | `package.json:5`, `devDependencies` | *(Resolved in Wave 4: updated description and upgraded `vitest` to `^5.1.2`; `npm audit` reports 0 vulnerabilities.)* |

---

## 7. Architecture, Maintainability & Test Coverage Gaps

### 7.1 Oversized Monoliths & Prop Drilling
Several modules have grown past comfortable maintenance thresholds and combine unrelated concerns:
- **UI & Orchestration:** `src/App.tsx` (4,343 lines, ~35 `useState`, ~70 callbacks), `DemographicControls.tsx` (2,090), `WorldEntitiesSection.tsx` (1,850), `DomainsPanel.tsx` (1,664; 50 props; 564-line inline IIFE), `HexInspectorPanel.tsx` (1,408; 67 props), `MapViewport.tsx` (1,311; 42 props), `MiningControls.tsx` (1,114), `EconomyControls.tsx` (1,007).
- **Simulation & Persistence:** `demographics.ts` (3,360), `domainBigBrush.ts` (2,686), `economy.ts` (2,008), `campaignFile.ts` (1,775), `rulers.ts` (1,603), `domains.ts` (1,522), `canvasRenderer.ts` (1,522), `moraleSimulation.ts` (1,390).
- **Semantic coupling:** `DomainDemographicSummary.pooledSerfdom` (`demographicTypes.ts:414` / `demographics.ts:2913`) mixes human `MineRecord` families into a field documented as *"Pooled secular + church serfdom counts"*, breaking `sum(pooledSerfdom) === sum(secularSerfdom) + sum(churchSerfdom)`.

**Direction:** Extract domain-specific custom hooks / reducers from `App.tsx` (e.g., `useCampaignWorld`, `useMapImageLoader`, `useCampaignClock`), split multi-component files into one component per file, and split `demographics.ts`/`economy.ts`/`domainBigBrush.ts` into pure math, multiscale carving, and overlay sampling submodules.

### 7.2 Cross-File Code Duplication Causing Behavioral Drift
- **Seeded PRNG (`mulberry32` + FNV-1a):** 4 separate copies (`economy.ts`, `mining.ts`, `moraleSimulation.ts`, `featureGenerator.ts`).
- **Hamilton largest-remainder apportionment:** 3+ copies (`demographics.ts`, `domainBigBrush.ts`, `moraleSimulation.ts`).
- **Rural profile resizing & inherited materialization:** 3 divergent implementations (`demographics.ts`, `domainBigBrush.ts`, `moraleSimulation.ts`) — directly responsible for H-01, M-04, and M-06.
- **Multiscale carving (`carve3Both`/`carve3OnlyT`/`carve3OnlyD`):** Copy-pasted across `demographics.ts`, `economy.ts`, `domainBigBrush.ts`, and `moraleSimulation.ts`.
- **UI widgets:** ~40 ad-hoc numeric input parsers (causing H-17, M-26), 4 tag editors (causing CR-02), duplicated grid auto-detection UI (`GridControlsPanel` vs `MapSetupPanel` with diverging partner heuristics), duplicated fixed-total redistribution boxes (`DemographicControls` vs `WorldEntitiesSection`), duplicated `formatGp`/`formatSigned` helpers across 6 panels.

### 7.3 Tooling & Compiler Hardening
- **`tsconfig.json`:** Enabling `"noUncheckedIndexedAccess": true` would immediately catch H-06 (`featureGenerator.ts:1020`) and other unchecked record lookups at compile time.
- **Linting:** No ESLint (`react-hooks/exhaustive-deps` would have immediately caught CR-03 `mines` dep and L-05 `domains` dep!) or Prettier config is installed in `package.json`.

### 7.4 Automated Test Coverage Gaps
- **Strong coverage:** Pure geometry, hex math, campaign clock, politics, demographics, economy, mining, Big Brush, morale simulation, feature generator, and persistence migrations all have thorough deterministic Vitest suites (179 passing tests).
- **Zero automated test coverage (21 of 45 `src/` files = ~45% of codebase):**
  - **0 / 18 React UI files** (`src/App.tsx` + all 17 `src/components/*.tsx`, 21,223 LOC) — no React Testing Library unit tests and no Playwright E2E regression tests in `tests/`. Every Critical/High UI bug (CR-02, CR-03, H-10, H-14..H-22) lives in this untested layer.
  - **`src/map/canvasRenderer.ts`** (~1,450 LOC of Canvas 2D rendering; only `hitTestWorldEntity` is tested).
  - **`src/map/imageLoader.ts`** & **`src/map/sampleMap.ts`**.
  - **`vite.config.ts`** (`/__local-maps/` discovery & path-traversal middleware).

---

## 8. Notable Strengths (Preserve During Refactoring)

- **Clean pure-module boundaries:** Geometry, simulation, politics, and persistence have zero React/DOM dependencies (except optional browser canvas helpers in `gridDetector.ts`/`settlementDetector.ts`), making them fast and deterministic to test.
- **Exact multiscale & integer math:** Exact Sutherland–Hodgman convex clipping, 2-level inclusion-exclusion (`computeUncarvedAreaPx2`), exact integer freedom comparisons (`W` vs `N` / `2N`, `null` for `N === 0`), lossless half-hex split/merge, and exact analytical moments for large-N exploding d10s.
- **Strong autosave safety model:** Distinguishing missing vs. unreadable storage, multi-tab revision tokens, legacy key fallback (v1..v11 + Stage 2), `contentKey` no-op suppression, and synchronous flush on `pagehide`/`visibilitychange`/`beforeunload`.
- **Clean TypeScript hygiene:** Zero `as any`, zero `@ts-ignore`, zero `console.log`, consistent `type="button"` across all buttons, no conditional hooks, and immutable state updates.

---

## 9. Suggested Remediation Waves (For Later Sessions)

1. **Wave 1 — Quick High-Impact Bug Fixes (Small, Localized) [Completed]:** CR-01, CR-02, CR-03, H-10, H-11, H-12, H-13, H-16, H-19, H-20, H-21, H-22, M-16, M-17, M-18, M-24.
2. **Wave 2 — Simulation & Multiscale Correctness [Completed]:** H-01, H-02, H-03, H-04, H-05, H-06, H-07, H-08, H-09, M-01..M-11, plus extracting shared PRNG / multiscale carving / enclave-freeze helpers.
3. **Wave 3 — Input Ergonomics, Canvas & Performance [Completed]:** H-14, H-15, H-17, H-18, M-12..M-15, M-25..M-28, P-01..P-05 (shared draft numeric input, cursor HUD isolation, `MapViewport` pointer/focus hardening, spatial indexing).
4. **Wave 4 — Structural Maintainability & Verification [Completed]:** Enabled `"noUncheckedIndexedAccess": true`, added ESLint (`typescript-eslint` + `eslint-plugin-react-hooks`), upgraded `vitest` to `^5.1.2` (`0` audit vulns), updated `package.json` (`L-18`), deduplicated shared formatters (`src/utils/formatters.ts`), extracted memoized `AppTopbar`/`MapFooterHud`, converted all 8 drawers to `React.lazy` + `<Suspense>` + `React.memo` with `manualChunks` (`P-06`), and added `@testing-library/react` UI & map-asset tests (`tests/uiComponents.test.tsx`, `tests/mapAssets.test.ts`). *(Optional future work: deeper `App.tsx` state-hook extraction, `L-01..L-17` accessibility/polish pass, and real-browser Playwright visual tests.)*
