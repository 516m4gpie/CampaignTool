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
| 8 | Demographics, serfdom, and ecclesiastical estates | Completed (hex rural pops & configurable carrying capacity, default 50/50 + optional per-half demographic overrides & lossless coalescing, exact multiscale conservation, 4-category serfdom & exact integer freedom morale, church share + independent church serfdom & secular-revenue view, rural/urban racial mixes + verified RULES.md §3.6 urban bonuses, Pop Density / Freedom / Church Share overlays, schema v5) |
| 9 | Mines, quarries, and development | Planned |
| 10 | ACKS II domain revenue and expense calculations | Planned |
| 11 | Domain morale and demographic simulation | Planned |
| 12 | Campaign time progression and historical records | Planned |
| 13 | Markets, production, supply and demand, and trade | Planned |

## Future items recorded from GM adjudications (2026-11-27, not yet authorized)

Rule details live in `RULES.md` §3–4.

- **Modifiable terrain features + random generation** (fits after Stage 5 / with Stage 9): every geographical feature (Judges Journal and custom) remains fully editable; add seeded random generation of terrain features (a) for one selected hex and (b) in bulk for all outland (non-civilized) hexes. Civilized hexes may still hold features (manually placed); bulk generation must not overwrite existing features.
- **Per-hex BtA mining mode** (Stage 9/10): local toggle per hex — *BtA active* (Ore/quarry features do not modify land value; GM defines explicit mines/quarries with miner families) vs. *BtA non-active* (Ore feature modifies land value per JJ terrain encounter).
- **Wasteland feature lowers land value automatically** (Stage 10).
- **Settlement "customize" toggle** (Stage 10): per-settlement granular overrides (free city, monopoly, own liturgies, custom urban tax, independent city morale score); defaults derive from settlement type.
- **C1028 demographic configuration** (Stage 8/11): configurable per-hex limits of growth (default `340/700/1400`), ACKS advancement thresholds, maritime littoral & major-river multiplier scaling, `JJ` p. 404 non-human diversity (`5%` cut-off) and elven/dwarven `+0.5 gp` urban revenue bonuses, optional cultural-diversity morale penalty, independent morale score for large cities.
- **Side-project — Historical productivity of medieval mining** (pre-Stage 9 research): calculate historical free-family medieval mining output and farming-cap trade-offs to replace *By This Axe*'s slavery-based human mining assumptions.
