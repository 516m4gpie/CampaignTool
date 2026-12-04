# Roadmap (`ROADMAP.md`)

Stages follow `PROJECT.md` Section 16. Only explicitly authorized stages are implemented.

| Stage | Feature | Status |
|---:|---|---|
| 0 | Project initialization and minimal architecture | Completed |
| 1 | Interactive map image viewer (pan, zoom, read-only local image loading) | Completed (verified with supplied 5800×6200 map images) |
| 2 | Scale calibration and configurable 6-mile hex grid (including generating a grid directly on hexless maps) | Completed (verified pixel alignment against `map with hexes.webp`) |
| 2b | Automatic hex grid detection from paired (`hexless` + `hexmap`) or single hexmap images | Completed (verified paired & single-image detection on Arrat 5800×6200 maps) |
| 3 | Hex selection (single & draw-over bulk), civilization/domain eligibility, terrain/tags/notes editing, and versioned persistence | Completed |
| 4 | Additional 3-mile and 1-mile grid resolutions | Completed (exact convex polygon intersections, sparse overrides, river/maritime flags, v2 schema) |
| 5 | Settlements and geographical features | Completed (ACKS II settlement types/market classes/urban revenue, map label recognition, draggable markers, Judges Journal features + custom templates, expanded ACKS II terrain types, v3 schema) |
| 6 | Domains and direct political ownership | Completed (flexible polity types, full & horizontal/vertical/diagonal half-hex territory assignment & live preview, exact multiscale enclave area conservation, contiguous political borders & Political overlay, settlement jurisdiction overrides, v4 schema) |
| 7 | Rulers, titles, vassalage, and political map modes | Completed (ACKS II `RR` domain types `regular` / `barbarian` / `dwarven` / `elven`, character rulers w/ levels, Charisma, proficiencies & personal unions, domain-level acyclic vassalage, bottom-up `RR` p. 344 `18×F^0.6` tribute & `RR` p. 347 inefficiency, `RR` p. 343 Title Tiers w/ 5 cultural naming sets, opt-in Elven-under-Human loyalty modifier OFF by default, `RR` pp. 347–348 Personal Authority & Base Morale preview, Direct / Realms / Rulers / Domain Types political map modes, schema v8) |
| 8 | Demographics, serfdom, and ecclesiastical estates | Completed (hex rural pops & configurable carrying capacity, default 50/50 + optional per-half demographic overrides & lossless coalescing, exact multiscale conservation, 4-category serfdom & exact integer freedom morale, church share + independent church serfdom & secular-revenue view, rural/urban racial mixes + non-stacking RULES.md §3.6 urban bonus, Pop Density / Freedom / Church Share overlays, schema v5) |
| 9 | Mines, quarries, and development | Completed (11 calibrated deposits, Seasonal *Bergsmän* / Full-Time *Bergknappen* / Dwarven `BtA` / Work-Gang regimes, 4 *Bergrecht* charter tiers, all 7 GM-ratified toggles incl. Saxon/Bohemian *Bergregal* presets w/ inline descriptions, split Crown/Territorial/Surface/Church *Erbkux* routing, independent `Dwarven Domain` vs. per-mine `Dwarven Mine (BtA)` checkboxes, `Mines` overlay & draggable mine markers, schema v7) |
| 10 | ACKS II domain revenue and expense calculations | Completed (hex Terrain × River Land Value w/ seeded roll, Wasteland `-1 min 3`, per-hex BtA/JJ Ore mode, `+0..+3` improvement cap 9 & GM override; Stage 8 non-stacking `+0.5 gp` urban racial bonus fix; serf-equivalent vs. freeholder-equivalent rural/urban fiscal ledger, `JJ` p. 406 Income for XP Purposes, separate ecclesiastical estates side-readout, per-settlement Customize overrides, manual Stage 7/9 tribute & mining hooks, Land Value & Rural Revenue overlays, schema v6) |
| 11 | Domain morale and demographic simulation | Planned |
| 12 | Campaign time progression and historical records (Generative vs. Campaign mode, `dd-mm-yyyy` day/month clock, world-state event log) | Planned |
| 13 | Markets, production, supply and demand, and trade | Planned |

## Future items recorded from GM adjudications & GUI review (not yet authorized)

Rule details live in `RULES.md` §3–4.

- **Modifiable terrain features + random generation** (fits after Stage 5 / with Stage 9): every geographical feature (Judges Journal and custom) remains fully editable; add seeded random generation of terrain features (a) for one selected hex and (b) in bulk for all outland (non-civilized) hexes. Civilized hexes may still hold features (manually placed); bulk generation must not overwrite existing features.
- **Transitional / Semi-Barbarian Domains & Senatorial Republic Layer (`RR` pp. 354–358)** (added 2026-12-04): add the `RR` p. 354 Transitional / Semi-Barbarian domain option (half LV above 125 fam/hex, 2× urban investment cost, max 1 gp trade rev, 20-year transition) and an institutional layer for Senates / Senatorial Republics (`RR` pp. 355–358: `+1` realm morale, `0` non-henchman loyalty, leading senators, influence votes, and factions).
- **C1028 independent city morale & demographic simulation** (Stage 11): independent morale score for large cities above a configurable threshold, stochastic monthly population growth & domain morale rolls.
- **Side-project — Historical productivity of medieval mining** (pre-Stage 9 research): **Completed, GM-Ratified & Implemented in Stage 9 (`schemaVersion: 7`).** Audited Alex Macris's ACKS II economic design methodology (`agent-forum` #14) and implemented all 7 ratified dials from `docs/HUMAN_MINING_AND_BERGRECHT.md` §8.
- **Dwarven Domains subsystem (`BtA` vault domain rules & future C1028 homebrew)** (added 2026-11-29): dedicated dwarven vault domain mechanics (`BtA` vault governance, crafts/manufacturing, clan holdings, non-agricultural vault caps, and any future GM homebrew), hooked cleanly onto the Stage 7/9 `domainType === 'dwarven'` / `isDwarvenDomain` flag (which is kept separate from per-mine `Dwarven Mine (BtA)` so secular/human lords can also invite dwarves to settle and operate individual mines).
- **Generative Mode vs. Campaign Mode & `dd-mm-yyyy` Campaign Clock** (added 2026-11-29, fits Stage 12 / core workspace):
  - **Generative Mode (GM Worldbuilding):** freely place and edit terrain, features, settlements, mines, domains, and baseline numbers without generating in-game history entries.
  - **Campaign Mode (In-Play Tracking):** displays a `dd-mm-yyyy` campaign date indicator with controls to advance time by **day** or **month**, tracks in-game changes to domains, populations, territories, and world state with dated event/history records, and distinguishes baseline setup from in-game world evolution.
- **Per-Settlement Stronghold Values & Dedicated Settlements Tab** — **Completed (2026-11-29, backwards-compatible `schemaVersion: 7`):**
  - Added per-settlement `strongholdValueGp` on `SettlementRecord`, dedicated **Settlements** drawer (`SettlementsPanel.tsx`) with search/filter/sort, inline stronghold editing, and ACKS II `RR` p. 338 Minimum Stronghold Value benchmarks (`15,000 / 22,500 / 30,000 gp` per effective 6-mi hex), rolling included settlements + standalone rural strongholds cleanly into domain totals & `0.5%/mo` maintenance without double-counting (excluding Free Cities).
- **Unified Map Setup & Top-Bar Persistence Ergonomics** — **Completed (2026-11-29):**
  - Added guided **Map Setup** drawer (`MapSetupPanel.tsx`) combining single/paired map upload, automatic hex-grid detection/generation, campaign-creation rules toggles (population density, quarry transport friction, human hydraulic tech, seasonal ag-cap slot, *Bergregal* preset), and quick top-bar **Save / Load** JSON buttons.
