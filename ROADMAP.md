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
| 7 | Rulers, titles, vassalage, and political map modes | Planned |
| 8 | Demographics, serfdom, and ecclesiastical estates | Completed (hex rural pops & configurable carrying capacity, default 50/50 + optional per-half demographic overrides & lossless coalescing, exact multiscale conservation, 4-category serfdom & exact integer freedom morale, church share + independent church serfdom & secular-revenue view, rural/urban racial mixes + non-stacking RULES.md §3.6 urban bonus, Pop Density / Freedom / Church Share overlays, schema v5) |
| 9 | Mines, quarries, and development | Planned (pre-Stage 9 homebrew design ready for GM adjudication: `docs/HUMAN_MINING_AND_BERGRECHT.md`) |
| 10 | ACKS II domain revenue and expense calculations | Completed (hex Terrain × River Land Value w/ seeded roll, Wasteland `-1 min 3`, per-hex BtA/JJ Ore mode, `+0..+3` improvement cap 9 & GM override; Stage 8 non-stacking `+0.5 gp` urban racial bonus fix; serf-equivalent vs. freeholder-equivalent rural/urban fiscal ledger, `JJ` p. 406 Income for XP Purposes, separate ecclesiastical estates side-readout, per-settlement Customize overrides, manual Stage 7/9 tribute & mining hooks, Land Value & Rural Revenue overlays, schema v6) |
| 11 | Domain morale and demographic simulation | Planned |
| 12 | Campaign time progression and historical records | Planned |
| 13 | Markets, production, supply and demand, and trade | Planned |

## Future items recorded from GM adjudications (2026-11-27, not yet authorized)

Rule details live in `RULES.md` §3–4.

- **Modifiable terrain features + random generation** (fits after Stage 5 / with Stage 9): every geographical feature (Judges Journal and custom) remains fully editable; add seeded random generation of terrain features (a) for one selected hex and (b) in bulk for all outland (non-civilized) hexes. Civilized hexes may still hold features (manually placed); bulk generation must not overwrite existing features.
- **C1028 independent city morale & demographic simulation** (Stage 11): independent morale score for large cities above a configurable threshold, stochastic monthly population growth & domain morale rolls.
- **Side-project — Historical productivity of medieval mining** (pre-Stage 9 research): **Completed — awaiting GM adjudication.** Audited Alex Macris's ACKS II economic design methodology (`agent-forum` #14) and authored `docs/HUMAN_MINING_AND_BERGRECHT.md` (seasonal *Bergsmän*, full-time free *Bergknappen*, dwarven superiority, and 4 optional *Bergrecht* charter tiers; 7 open GM adjudication points in §8).
