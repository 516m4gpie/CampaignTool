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
| 6 | Domains and direct political ownership | Planned |
| 7 | Rulers, titles, vassalage, and political map modes | Planned |
| 8 | Demographics, serfdom, and ecclesiastical estates | Planned |
| 9 | Mines, quarries, and development | Planned |
| 10 | ACKS II domain revenue and expense calculations | Planned |
| 11 | Domain morale and demographic simulation | Planned |
| 12 | Campaign time progression and historical records | Planned |
| 13 | Markets, production, supply and demand, and trade | Planned |
