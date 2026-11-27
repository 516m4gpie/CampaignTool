# C1028: ACKS II Political Map and Domain Simulator

## 1. Purpose

C1028 is a personal, locally operated application for managing a tabletop RPG campaign using Adventurer Conqueror King System II (ACKS II) and homebrew rules.

The long-term objective is to combine an interactive geographical and political map, domain management, demographic accounting, and eventually economic simulation. The application should resemble a lightweight Crusader Kings or Europa Universalis in its map modes and political-economic systems, while using ACKS II as its mechanical foundation and leaving the GM in control of the world.

The campaign setting is Arrat, a fantasy polity inspired by the Holy Roman Empire, currently experiencing a succession crisis. The emphasis is on simulationism, medieval political institutions, landownership, obligations, prosperity, and the consequences of player actions.

**This document describes the long-term vision, not the currently authorized implementation scope.** Development proceeds in small, additive increments. Follow `AGENTS.md` for execution policy, resource conservation, delegation, testing, and stopping conditions. Only implement features explicitly requested in the current task.

## 2. Geographic map

The GM already has a drawn map of the setting. The application should eventually provide:

- Import of an existing map image as the geographical background, preserving the original image.
- Scale calibration and grid alignment, supporting by default:
  - **(a)** importing a paired hexless map and hex-overlay reference map to automatically derive the grid geometry and alignment,
  - **(b)** importing a single map with drawn hexes and automatically estimating the grid geometry, or
  - **(c)** importing a hexless map with no pre-drawn grid and generating/configuring a hex grid directly onto the map (via known-distance calibration or manual scale, orientation, and origin controls).
- Configurable hexagonal grid alignment, origin, orientation, visibility, and opacity.
- Smooth pan and zoom.
- Selection and editing of individual hexes and groups of hexes, including drawing/painting over multiple hexes simultaneously.
- Precise placement of settlements and other geographical features.
- Persistent campaign data, independent of the original map image.

### Spatial resolutions

- **6-mile hexes:** default campaign map resolution, suitable for regional travel, politics, and domain management.
- **3-mile hexes:** intermediate resolution for more detailed local geography and administration.
- **1-mile hexes:** fine resolution for small estates, villages, mines, quarries, and local territorial divisions.

A domain can be as small as a single 1-mile hex.

All three grids represent the same world, not independent datasets. Regular hexagonal grids at these scales do not nest exactly; do not assume that a larger hex is a union of whole smaller hexes. The implementation must account for spatial intersections or another explicitly documented representation. Switching resolution must not duplicate or destroy population, territory, settlements, or resources.

The exact spatial representation and aggregation method remain design decisions. Preserve the possibility of fine-grained editing without requiring the GM to populate every 1-mile hex manually before using the 6-mile map.

## 3. Geographical and hex data

Geographical areas should eventually contain or reference:

- Terrain and land characteristics, including optional flags for **major river presence** (a river large enough to affect land value and population) and **maritime access** (sea, large lakes, or navigable coastal water, influencing maximum population).
- Civilization status (`civilized` vs. `non-civilized`) and domain eligibility.
- Political ownership and domain membership.
- Development level.
- Rural and urban population, primarily represented as families or households for game mechanics.
- Racial and potentially cultural composition.
- Distribution of peasant families by degree of serfdom.
- Ecclesiastical estates and other holdings.
- Settlements and strongholds.
- Mines, quarries, natural resources, and other economic features.
- Roads, rivers, and other infrastructure.
- Points of interest, custom tags, and GM notes.

Clicking a hex should reveal its data, related entities, and eventually its demographic and financial summaries. The GM should be able to pick individual hexes to manually edit their data (for example, changing a forest hex to farmland), as well as select many hexes simultaneously by drawing/painting over them for bulk operations (for example, declaring a region civilized).

Declaring hexes **civilized** enables domains and political ownership on them by default and sets their default terrain type to **farmland**, while always allowing the GM to change any civilized hex's terrain to another type. **Non-civilized** hexes have domains disabled by default, but the GM may explicitly enable domains on non-civilized hexes where appropriate (for example, orc domains, beastmen realms, or wilderness territories).

**Hex land value note (for future Stages 8–10):** C1028 uses optional rules for hex land value rather than rolling `3d3`: terrain dice from *By This Axe*, with a major river overriding terrain (`2d3+3`), the Wasteland feature lowering value, and a per-hex toggle deciding whether ore deposits modify land value (Judges Journal) or are modelled as explicit *By This Axe* mines. The adjudicated table is recorded in `RULES.md` §3.2. Terrain features remain fully editable; seeded random feature generation (one hex, or all outland hexes) is a planned roadmap item.

The GM should be able to edit source data directly and inspect derived values without manually maintaining duplicate totals.

## 4. Domains, ownership, and politics

The map is fundamentally political. Domains are territorial entities with owners, political relationships, populations, and economic characteristics. A domain may consist of one or more geographical areas.

The eventual political model should support:

- Individual rulers and other political actors.
- Noble houses and dynasties.
- Titles and domains.
- Lieges, vassals, and feudal obligations.
- Ecclesiastical institutions and ecclesiastical rulers.
- Free cities, autonomous territories, and independent political entities.
- Political allegiance, transfers of territory and titles, and changes of ruler.

Distinguish direct landownership, territorial jurisdiction, feudal allegiance, and rights to revenue where these differ. A single ruler can possess multiple domains and titles. Vassalage should be representable at the title or domain level, rather than assuming every individual has exactly one liege.

A count changing allegiance during a civil war should not automatically transfer his estates or their populations. Conversely, a land grant or confiscation should change the relevant ownership and revenue relationships.

The system should accommodate knightly estates, baronies, counties, duchies, kingdoms, free cities, ecclesiastical territories, and other arrangements without requiring a rigid universal title hierarchy.

When defining domain borders or assigning territory in future political stages, the GM should also be able to select **half of a hex** (split vertically, horizontally, or diagonally — for example when a river or ridge divides a border hex between two domains) without duplicating or losing area, population, or resources.

Domains should have automatically calculated summaries of territory, population, development, morale, income, and expenses. Distinguish direct holdings and receipts from the total territory and economic activity of subordinate domains.

## 5. Demographics and development

Use families or households as the principal unit for ACKS II domain mechanics, while allowing population in persons to be recorded or derived where appropriate.

C1028 uses medieval-inspired average population densities that differ from standard ACKS II defaults. Both the population density values and the cut-offs between population density tiers (as well as any family-to-person conversion) must be configurable and user-modifiable rather than hardcoded. Major river presence and maritime access (sea, large lakes, etc.) also influence maximum population caps.

For the Arrat map the GM defaults are: per-6-mile-hex limits of growth of **340 / 700 / 1,400** families (outlands / borderlands / civilized, about twice ACKS II), while classification advancement still uses the ACKS II family counts; maritime and major-river access scale those limits proportionally; **5** persons per family. Details and citations: `RULES.md` §3.3–3.4.

Track racial composition and, potentially, cultural composition. Distinguish rural and urban populations and avoid double counting people or families across geographical areas, holdings, settlements, and domain summaries.

Development should be recorded as a property of the relevant geographical area or settlement. Its precise definition, determinants, and effects remain to be established.

## 6. Serfdom and peasant obligations

For the homebrew system, a fully obligated peasant family functions as an ordinary peasant family under ACKS II. Not every family is fully subject to the lord.

There are four categories:

| Status | Degree of serfdom | Effective freedom |
|---|---:|---:|
| Full serf | 1 | 0 |
| 2/3 serf | 2/3 | 1/3 |
| 1/3 serf | 1/3 | 2/3 |
| Free peasant | 0 | 1 |

Partial serfs have limited obligations to their lord. Free peasants function as freeholders and pay reduced dues. Exact economic coefficients have not yet been specified. Do not assume every tax or source of income scales identically with degree of serfdom, or that freeholders pay nothing.

The four categories are sufficient initially. Arbitrary percentages of serfdom may be introduced in a later iteration if useful.

### Freedom-related domain morale

For the relevant population of a domain, let `N_full`, `N_2_3`, `N_1_3`, and `N_free` be the numbers of families in the four categories. Let `N` be their sum.

For `N > 0`, effective freedom is:

```text
F = (N_2_3 + 2*N_1_3 + 3*N_free) / (3*N)
```

Apply the following homebrew interpretation of the ACKS II freedom-related morale bonus:

| Effective freedom | Morale bonus |
|---|---:|
| Below 1/3 | +0 |
| At least 1/3 but below 2/3 | +1 |
| At least 2/3 | +2 |

Treat thresholds as exact thirds provisionally. Integer comparisons using the numerator above against `N` and `2*N` avoid floating-point boundary errors. The treatment of an empty domain must be explicitly established rather than dividing by zero.

A domain consisting entirely of 1/3 serfs receives the same freedom-related morale bonus as a fully free domain (+2). A domain consisting entirely of 2/3 serfs receives +1.

This bonus is one component of total domain morale, not the entire morale calculation. Higher morale increases the probability of population growth under ACKS II mechanics. Thus, reducing peasant obligations can trade immediate fiscal revenue for prosperity and long-term demographic growth, conceptually similar to prosperity influencing development in Europa Universalis.

Do not invent population growth formulas; use the relevant ACKS II rules and explicit homebrew modifications when implementing them.

## 7. Ecclesiastical landownership

Churches are significant landowners in the setting. Families belonging to ecclesiastical estates owe their ordinary obligations to the church rather than to the secular lord.

From the secular lord's perspective, these families function as freeholders in the sense that their ordinary dues go elsewhere. Their obligations and actual tenure relative to the church may differ. The exact treatment of ecclesiastical families in secular domain morale remains to be confirmed.

Ecclesiastical institutions may also hold territorial and administrative titles. A prince-bishop, for example, can simultaneously hold ecclesiastical office, own estates, govern a domain, be a vassal, and owe obligations to a liege.

The model should therefore distinguish the population resident in a territory from the population whose dues generate direct income for its ruler. Secular and ecclesiastical holdings can coexist within the same geographical area.

Ordinary church landownership uses a share abstraction (GM homebrew, `SERFDOM_AND_CHURCH_PROPERTY.md` + GM adjudication): a church land share `s` attributes the same share of rural families to the church (`N_church = N_total · s`, `N_lord = N_total − N_church`). These families remain in the territorial population and pay ordinary landlord dues to the church. For secular revenue purposes they are counted as **freeholders** (paying secular taxes and non-landlord dues like freeholders). For land value and domain morale they retain their own actual serfdom statuses (as peasants belonging to the church as landowner) and are pooled with the rest of the domain's families. Landownership alone creates no vassalage, jurisdiction or separate domain. Rounding of fractional family shares remains unspecified. See `RULES.md` §3.7.

## 8. Mines and quarries

Mines and quarries are distinct economic features associated with specific geographical locations.

Their associated families count as part of the domain's peasant population but generate specialized income under the relevant rules. They must not be added a second time to the total population.

Operations should eventually support location, ownership, resource type, associated families, development or exploitation level, production, income, expenses, and operational status.

Mining families follow *By This Axe*. They earn specialized labor revenue only (no land, service, tax or trade revenue), count as peasant families for expenses, and are **not serfs**. C1028 uses free miner families rather than slaves or work gangs, and they are deducted from the hex's agricultural (peasant) maximum. A per-hex toggle chooses between explicit *By This Axe* mines (ore does not change land value) and the Judges Journal shortcut (ore raises land value). This may be revisited later for special mining freedoms (e.g. *Bergrecht*). See `RULES.md` §3.2 and §3.5.

## 9. Settlements

Settlements should be independent entities with precise locations. Multiple settlements can occupy the same hex.

Possible properties include:

- Name and settlement type.
- Population and family counts.
- Racial and cultural composition.
- Political affiliation, ownership, and governing authority.
- Development level.
- ACKS II market class.
- Fortifications and religious institutions.
- Economic features, available goods and services.
- Custom tags and notes.

Settlement markers should be visible and clickable on the map. Urban and rural population accounting must remain explicit when calculating geographical and domain totals.

Every settlement should have a general **"customize"** toggle that exposes granular overrides (for example a free city, a monopoly, self-paid liturgies, custom urban taxes or a separate city morale score) without overwriting the type-derived defaults. C1028 urban homebrew: non-human population ≥ 5% triggers +0.5 gp per urban family (`JJ` p. 404 positive externalities), all elven and dwarven settlements add +0.5 gp per urban family (mastery bonus), and cities above a GM-set size have their own independent morale score so they can rebel separately from rural villagers. A cultural-diversity morale penalty is off by default but available as an option. See `RULES.md` §3.6.

## 10. Domain management and fiscal calculations

Eventually, the application should calculate relevant ACKS II statistics from stored geographical, political, and demographic data, including:

- Population and population density.
- Land revenue, peasant obligations, and taxes.
- Ecclesiastical revenue.
- Mining and quarrying income.
- Tribute and feudal obligations.
- Maintenance, stronghold, and garrison expenses.
- Domain morale and its modifiers.
- Population growth and decline.
- Gross and net domain income.

Calculations should be transparent and inspectable. Clicking a calculated value should reveal the underlying quantities, formula, modifiers, recipients, and applicable rule references.

Financial and demographic information should be inspectable at multiple levels: holding, hex, settlement, domain, individual ruler, ecclesiastical institution, and collection of vassal domains.

Distinguish gross revenue generated in a territory from income actually received by a ruler. A vassal's income is not automatically income of the liege; transfers and obligations should be explicit.

## 11. Map modes

The application should eventually support selectable map overlays or thematic views, including:

- Geography and terrain.
- Direct domain ownership.
- Political allegiance (including allegiance to royal claimants).
- Administrative boundaries.
- Ecclesiastical property.
- Population density and racial or cultural composition.
- Development.
- Serfdom and domain morale.
- Taxation and income.
- Natural resources and economic features.
- Settlements and market classes.
- Trade routes.

Political colours and boundaries should update when ownership or allegiance changes. A resolution or map mode change should change the presentation, not mutate the underlying campaign state.

## 12. Campaign time and simulation

Later iterations may introduce campaign time progression, probably in monthly increments consistent with ACKS II domain management.

Time progression may process revenue collection, maintenance expenses, domain morale checks, population growth and decline, development, production, and economic or demographic events.

The GM must retain control of the simulation, including the ability to inspect proposed results, override outcomes, and record manually adjudicated events. A history or event log should eventually record significant changes to campaign state.

## 13. Future markets and trade

After the core map, political, demographic, and domain management features work, introduce economic mechanics incrementally:

- ACKS II market classes and commodity availability.
- Local production and consumption.
- Supply and demand.
- Commodity prices.
- Trade between settlements.
- Trade routes and transportation costs.
- Regional specialization and resource extraction.
- Economic consequences of warfare, disruptions, and political instability.

Do not implement these systems or design an elaborate economic engine in advance. Establish the exact relationship between ACKS II market mechanics and any homebrew economic simulation when this part of the project is authorized.

## 14. Technical requirements

The application is intended for local, single-user operation. Prioritize reliability, usability, responsiveness, maintainability, and incremental extensibility over enterprise architecture.

- Keep map rendering and interaction, geographic geometry, political entities, simulation calculations, and persistence sufficiently separate to evolve independently.
- Maintain stable identifiers and a single authoritative representation of each fact; compute derived totals.
- Make rule coefficients configurable when the relevant mechanics are implemented.
- Support local saving, loading, backups, and export as the project develops.
- Introduce undo/redo for important editing operations when appropriate.
- Preserve campaign data across changes to the save format.
- Use targeted automated tests and regression tests, particularly for spatial aggregation, demographic accounting, political relationships, and economic calculations.
- Keep the application runnable at every development checkpoint.

The technology stack is not predetermined. Choose it during initialization based on the actual map, development environment, and future spatial requirements. Avoid unnecessary services, frameworks, and speculative infrastructure.

## 15. Rules and references

Use the supplied ACKS II rulebooks as the primary source for game mechanics. Explicit user-specified homebrew rules take precedence. Do not substitute ACKS I or other game systems, invent missing formulas, or silently resolve ambiguities.

When implementing a mechanic, document its rulebook, edition, page reference where available, formula, applicable homebrew modifications, and assumptions in `RULES.md`. Distinguish verified rules from proposed defaults.

Reference materials to supply as relevant:

| Material | Purpose |
|---|---|
| Original map image | Geographical background; required for the initial viewer |
| Example map with the intended 6-mile grid | Alignment and scale reference |
| Known distance between map locations, if needed | Scale calibration |
| ACKS II rulebooks, particularly the Judge's Journal | Domain, demographic, economic, and world-generation mechanics |
| Homebrew rules and clarifications | Overrides to baseline mechanics |
| Manually calculated example domains | Numerical acceptance tests and regression cases |
| Existing political maps or QGIS data, if available | Ownership, boundaries, and reusable spatial information |
| Campaign setting documents | Political institutions, cultures, races, and setting context |

Keep private reference materials separate from version-controlled source code. Read only the materials relevant to the current increment; the initial map viewer does not require analyzing the rulebooks.

## 16. Indicative roadmap

This roadmap is provisional. Stages may be reordered or subdivided according to the GM's priorities. Each should leave the application usable and independently testable.

| Stage | Feature |
|---:|---|
| 0 | Project initialization and minimal architecture |
| 1 | Interactive map image viewer |
| 2 | Scale calibration, 6-mile hex grid generation on hexless maps, and automatic grid detection (paired hexless+hexmap or single hexmap) |
| 3 | Hex selection (single & draw-over bulk), civilization/domain eligibility, terrain/tags/notes editing, and persistence |
| 4 | Additional 3-mile and 1-mile grid resolutions |
| 5 | Settlements and geographical features |
| 6 | Domains and direct political ownership |
| 7 | Rulers, titles, vassalage, and political map modes |
| 8 | Demographics, serfdom, and ecclesiastical estates |
| 9 | Mines, quarries, and development |
| 10 | ACKS II domain revenue and expense calculations |
| 11 | Domain morale and demographic simulation |
| 12 | Campaign time progression and historical records |
| 13 | Markets, production, supply and demand, and trade |

## 17. Suggested first iteration

This section records the intended starting point. It is not a standing instruction to repeat initialization or a substitute for the user's current task.

Initialize the repository and implement a minimal interactive viewer for the supplied map image:

1. Inspect the map example.
2. Select an appropriate technology stack and document the reasoning.
3. Identify the immediate architectural decisions relevant to future spatial data and simulation.
4. Initialize the repository and necessary documentation.
5. Load and display the supplied map image.
6. Implement smooth pan and zoom.
7. Document how to launch the application locally.
8. Verify the application and affected user workflow, then create a local Git checkpoint.

Acceptance criteria: the application launches locally, displays the supplied image correctly, supports pan and zoom, and has reproducible launch instructions. Report actual verification results and any limitations.

Do not implement hex grids, politics, demographic databases, domain calculations, or economic simulation during this initial increment. Do not analyze the complete ACKS II ruleset. Stop at the end of the authorized task.

## 18. Open design questions

Resolve these selectively when the corresponding feature is requested:

- Exact tax and revenue coefficients for the four serfdom categories (including freeholder secular-revenue rates applied to church families) and rounding of fractional church family shares.
- Historical productivity of medieval free-family mining (research side-project in `ROADMAP.md`, replacing *By This Axe*'s slavery-based human mining assumptions).
- Default major-river growth-limit multiplier and default size threshold for independent city morale scores (see `RULES.md` §4).
- Spatial representation of mixed ownership and distribution of quantities across non-nesting hex grids.
- Definition and mechanical effects of development.
- Feudal contracts, tribute, and military obligations.
- Treatment of unpopulated domains and other boundary cases.
- Exact ACKS II formulas for income, expenses, morale, population change, and markets, to be verified against supplied rulebooks.

*Resolved by GM adjudication (2026-11-27, `RULES.md` §3):* full hex land value table (`scrubland`/`dense_forest` `3d3`, `tundra` `2d3`, river `2d3+3`), C1028 density defaults and persons per family, church-family secular revenue (freeholder) vs. land-value/morale (pooled with domain by actual serfdom), `JJ` p. 404 5% non-human diversity & elven/dwarven `+0.5 gp` bonuses, independent city morale score, and miner non-serf status.

Do not interpret unresolved design questions as permission to invent canonical answers or implement all possible alternatives.
