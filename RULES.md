# Rules Reference & Homebrew Log (`RULES.md`)

This document records verified **ACKS II** mechanics, source citations, C1028 homebrew overrides, and unresolved rule questions implemented in `CampaignTool`.

Sources verified from supplied digital editions (Imperial Imprint, 2nd Printing, Nov 2025):
- **`RR`**: *ACKS II Revised Rulebook*
- **`JJ`**: *ACKS II Judges Journal*
- **`BtA`**: *By This Axe* (Autarch; dwarven domains & mining supplement)

---

## 1. Settlements, Market Classes & Urban Revenue (Stage 5 — Verified)

### Canonical Settlement Types Table (`RR` p. 352; `JJ` p. 200, 213)

Primary demographic unit: **urban families** (households). Baseline ACKS II conversion is **5 persons per family** (`RR` p. 339; macroeconomic realm total `5.86` persons/family including non-family individuals, `JJ` p. 440; C1028 keeps conversion configurable per `PROJECT.md` §5).

| Settlement Type | Urban Families | Default Market Class | Trade Rev (`gp/fam/mo`) | Net Income / Fam (std rates)* | Notes |
|---|---:|---:|---:|---:|---|
| **Hamlet** | `0 – 74` | **Class VI\*** | `0.0` | `0.0 gp` | Stronghold-only Class VI market (`RR` p. 352; `JJ` p. 200\*); standalone settlements `< 75` urban families dissolve into peasantry (`RR` p. 352). |
| **Small Village** | `75 – 99` | **Class VI** | `1.0` | `2.0 gp` | `15 fam/acre` (`JJ` p. 213). |
| **Village** | `100 – 249` | **Class VI** | `1.0` | `2.0 gp` | Combines Lower (`100–159`, `15 fam/acre`) and Upper (`160–249`, `20 fam/acre`) sub-tiers (`RR` p. 352; `JJ` p. 213). |
| **Large Village** | `250 – 499` | **Class V** | `1.5` | `2.5 gp` | `30 fam/acre` (`JJ` p. 213). |
| **Small Town** | `500 – 624` | **Class IV** | `1.5` | `2.5 gp` | `30 fam/acre`; below `625` domain-classification radius threshold. |
| **Large Town** | `625 – 1,249` | **Class IV** | `1.5` | `2.5 gp` | Projects `48`-mi Civilized / `72`-mi Borderlands radius (`RR` p. 338). |
| **Small City** | `1,250 – 2,499` | **Class IV** | `1.5` | `2.5 gp` | `30 fam/acre`. |
| **City** | `2,500 – 4,999` | **Class III** | `1.5` | `2.5 gp` | `30 fam/acre`. |
| **Large City** | `5,000 – 19,999` | **Class II** | `2.0` | `3.0 gp` | `40 fam/acre` (3 printed size bands: `5k–9,999`, `10k–14,999`, `15k–19,999`). |
| **Metropolis** | `20,000+` | **Class I** | `2.5` | `3.5 gp` | `50–60 fam/acre` (`20k–39,999`, `40k+`). |

### Urban Revenue & Expense Baseline Formula (`RR` p. 352)

For an urban settlement of $N_{\text{urban}} \ge 75$ families (standalone settlements with $N_{\text{urban}} < 75$ generate `0 gp` urban revenue per `RR` p. 352):

- **Gross Urban Revenue (gp/mo):**
  $$\text{Gross} = N_{\text{urban}} \times \left(4_{\text{service}} + R_{\text{tax}} + R_{\text{trade}}(\text{MarketClass})\right)$$
- **Urban Expenses (gp/mo, excluding tribute):**
  $$\text{Expenses} = N_{\text{urban}} \times \left(2_{\text{garrison}} + R_{\text{liturgies}} + 1_{\text{tithe}} + 1_{\text{upkeep}}\right)$$
- **Net Urban Income (gp/mo, baseline $R_{\text{tax}} = 2$, $R_{\text{liturgies}} = 1$):**
  $$\text{Net} = N_{\text{urban}} \times \left(1 + R_{\text{trade}}(\text{MarketClass})\right)$$

*Note on printed table ranges (`RR` p. 352):* A few printed net-income upper bounds on `RR` p. 352 show minor rounding/step jumps (`249 × 2 = 498` vs printed `624`; `624 × 2.5 = 1,560` vs printed `1,559`; `4,999 × 2.5 = 12,497.5` vs printed `14,999`; `19,999 × 3 = 59,997` vs printed `69,999`). `CampaignTool` computes exact arithmetic from the verified formula and displays the formula breakdown inspectably.

### Class III / Class IV Boundary Discrepancy & GM Overrides
- `RR` p. 370–371 prose (*Mercantile Ventures*) describes Class III as `1,750–5,000` and Class IV as `500–1,750`.
- Every table and NPC roster in both books (`RR` p. 124, 352; `JJ` p. 200, 213, 215–217) consistently uses **`500–2,499` = Class IV** and **`2,500–4,999` = Class III**.
- **Decision:** `CampaignTool` uses **`2,500` families** as the default Class III threshold and always provides an explicit GM `marketClassOverride` (`I`–`VI`), consistent with `JJ` p. 200 (Türos Tem override) and the C1028 GM reference spreadsheet (where `SP` at `2,600` urban families uses Class II's `2.0 gp/fam` trade rate).

### C1028 Settlement Homebrew Constraints (`PROJECT.md` §9)
- Settlements are independent map entities with precise image pixel coordinates `(x, y)`; **multiple settlements may occupy the same hex**.
- Urban family counts are tracked separately from rural hex population to prevent double counting.

---

## 2. Hex Terrain Types vs. Geographical Features (Stage 5 — Verified)

**Terrain Types** and **Geographical Features** are strictly distinct concepts:
- **Hex Terrain Type** (`HexRecord.terrain`) defines the base land/biome classification of a hex.
- **Geographical Features** (`GeoFeatureRecord`) are discrete points of interest, natural resources, hazards, lairs, or custom sites placed at precise coordinates `(x, y)` on the map.

### Official ACKS II Terrain Types (`RR` p. 272–285; `JJ` p. 40–78, 202)
ACKS II wilderness tables organize land into 9 primary categories (`Barrens`, `Desert`, `Forest`, `Grassland`, `Hills`, `Jungle`, `Mountains`, `Scrubland`, `Swamp`) plus hydrographic/coastal hexes and settled farmland. `CampaignTool` exposes all ACKS II primary terrain types plus C1028's `farmland` default for civilized hexes, `dense_forest`, and `water`, alongside independent `hasRiver` and `hasMaritimeAccess` flags (`PROJECT.md` §3; `RR` p. 339–340 littoral rules; `JJ` p. 202).

### Geographical Features from Judges Journal Terrain Encounters (`JJ` p. 63–69, 62–78)
- **Valuable Terrain Encounters (`JJ` p. 63–65):** `Cache`, `Food`, `Fountain`, `Hidden Settlement`, `Monster Carcass`, `Ore`, `Ruin`, `Safe Haven`, `Shortcut`, `Useful Herbs`, `Vista`.
- **Dangerous Terrain Encounters (`JJ` p. 65–67):** `Awful Despoiling`, `Challenge`, `Enshrouding Terrain`, `Foul Fountain`, `Hazard`, `Plague`, `Poison`, `Rough Going`, `Spoilage`, `Trap`, `Wasteland`.
- **Unique Terrain Encounters (`JJ` p. 67–69):** `Complex Map`, `Curse`, `Empowering Place`, `Lesser Terrain`, `Magical Place`, `Magical Resource`, `Monstrous Shadow`, `Place of Power`, `Portal`, `Relic`, `Truly Unique`.
- **Lairs (`JJ` p. 62–78):** Wilderness monster/humanoid/raider lairs stocked per hex terrain.
- **Custom Features:** User-defined modifiable feature templates and ad-hoc custom markers.

---

## 3. GM Adjudications & Verified Cross-Checks (2026-11-27 — Stage 8 Implemented; Stages 9–11 Deferred)

GM rulings are authoritative C1028 homebrew. Page numbers are printed pages; **`BtA`** = *By This Axe*. Forum record: `agent-forum` issue #8. **Implemented in Stage 8 (`src/simulation/demographics.ts`, `src/campaign/worldEntities.ts`):** §3.3 (`personsPerFamily`), §3.4 (configurable growth limits `340/700/1,400` + ACKS II `185/375/780` preset, proportional resolution scaling, optional littoral water bonus, configurable `hasRiver` multiplier), §3.5 reserved `minerFamilies` cap-deduction hook, §3.6 urban racial bonuses (`+0.5 gp` non-human diversity & `+0.5 gp` elven/dwarven mastery with GM overrides), and §3.7 serfdom freedom morale + church land share (pooled morale/LV vs. secular-revenue freeholder view). Remaining items (§3.2 land values, §3.5 mining math, §3.6 separate city morale, §3.7 tax coefficients) remain deferred to Stages 9–11.

### 3.1 Market Class III cutoff
Default **`2,500`** urban families (the `1,750` in `RR` p. 370 prose is treated as a province-centre figure). Per-settlement `marketClassOverride` remains.

### 3.2 Hex Land Value (replaces flat `3d3`)
| Terrain (`BtA` p. 177 + GM ruling) | Land value (gp/peasant family/mo) |
|---|---|
| **Any terrain + major river** (`hasRiver`) | **`2d3+3`** (river overrides terrain dice; GM ruling) |
| Clear, Grassland, Settled (`farmland`), Woods (`forest`), **`dense_forest`**, **`scrubland`** | `3d3` |
| Hills, Jungle, Swamp | `2d4` |
| Barren, Desert, Mountains, **`tundra`** | `2d3` |

- **Wasteland** feature (`JJ` p. 66): automatically **−1 LV per Wasteland, minimum 3, stacking**.
- **Ore / quarry — per-hex mode toggle:**
  - *BtA active:* LV **not** modified (`BtA` p. 178: LV excludes minerals); GM defines explicit mines/quarries with miner families.
  - *BtA inactive:* Ore feature modifies LV (`JJ` p. 63): **+1 (min 5)** for stone/iron/copper/silver-lead, **+2 (min 7)** for gemstones/gold.
- Land improvement (`BtA` p. 183): +1 gp per 25,000 gp, max +3, never above 9.

### 3.3 Persons per family
Default **`5`** (`RR` p. 339). The `5.86` realm figure (`JJ` p. 440) includes transient mercenaries, hirelings and adventurers.

### 3.4 Limits of growth & classification advancement (C1028 map homebrew)
| Classification | ACKS II limit (`RR` p. 340) | **C1028 default** |
|---|---:|---:|
| Outlands | 185 fam / 6-mi hex | **340** |
| Borderlands | 375 | **700** |
| Civilized | 780 | **1,400** |

Advancement keeps the **ACKS II family counts and conditions** (`RR` p. 340), any one of:
- Outlands → Borderlands: ≥185 families + road to a small town within 24 mi + morale ≥ +1; **or** ≥5 hexes with ≥925 families + morale ≥ +1; **or** an urban settlement within 72 mi of a friendly city/large town.
- Borderlands → Civilized: ≥375 families + road + morale ≥ +1; **or** ≥7 hexes with ≥1,200 families + morale ≥ +1; **or** an urban settlement within 48 mi of a friendly city/large town.

**Maritime / river scaling (proportional):** `RR` p. 340 *Littoral Hexes* (optional): adjacent fishable 6-mile water hexes count as territory for limits of growth (i.e. +1 hex-limit each, scaling automatically with 340/700/1,400). A major river (`hasRiver`) scales growth limits via a configurable **multiplier** (exact default value TBD, §4).

### 3.5 Mines, quarries & miner families
- **Agricultural cap deduction:** miner families are deducted from the hex's agricultural maximum peasant families (`BtA` p. 220 *Limits of Land Usage* deducts human work gangs 1:1; dwarven families do not count, p. 212). C1028 uses **free miner families, not slaves/work gangs** (medieval-Europe model). Exact productivity and conversion math for medieval free-family mining is deferred to a dedicated research side-project (`ROADMAP.md`).
- **Revenue:** labor revenue only — no land, service, tax or trade revenue (`BtA` p. 212).
- **Expenses:** count as peasant families for garrison, liturgies, maintenance, tithes and tribute (`BtA` p. 216).
- **Growth:** count toward population-growth rolls (`BtA` p. 181).
- **Not serfs** (GM ruling, consistent with BtA's no-landlord-dues rule); may be revised for *Bergrecht* freedoms later. Miner families are part of total population, never added twice.
- BtA work-gang morale penalties (p. 220) do not apply to free miner families (assumption).

### 3.6 Urban revenue & morale homebrew
- **Cultural / racial diversity (`JJ` p. 404 *Multiracial Oligarchies — Urban Settlements* + GM ruling):** `+0.5 gp/urban family/mo` additional trade revenue from positive externalities / division of labor, triggered when **non-human population ≥ 5%** (configurable cut-off). No negative domain-morale modifier by default (keep optional editor toggle).
- **Elven & dwarven mastery bonus:** all **elven and dwarven settlements** gain **`+0.5 gp/urban family/mo`** (master craftsmanship, valuable goods).
- **Separate city morale score:** cities above a GM-configurable size threshold maintain their **own independent morale score** (not merely a modifier), so a city can rebel independently from rural villagers. Pure homebrew — `RR` p. 352 states urban settlements share domain morale.
- **Per-settlement "customize" toggle:** granular overrides (free city, monopoly, self-paid liturgies, custom urban tax, separate morale). Defaults always derive from settlement type; overrides never overwrite base data.

### 3.7 Serfdom & ecclesiastical landownership (GM homebrew, adjudicated)
- **Categories / weights:** full serf 0, 2/3 serf 1/3, 1/3 serf 2/3, freeholder 1 (integer weights 0–3). Full serfs owe baseline ACKS II obligations; partial serfs and freeholders owe reduced, **not necessarily linear**, obligations; freeholders are not tax-exempt.
- **Freedom morale:** `F = (N_2/3 + 2·N_1/3 + 3·N_free) / (3N)`; +0 if `F < 1/3`, +1 if `1/3 ≤ F < 2/3`, +2 if `F ≥ 2/3` (exact integer comparisons; `N = 0` undefined, handle explicitly). One component of total domain morale.
- **Church as landlord:** church land share `s` ⇒ `N_church = N_total · s`, `N_lord = N_total − N_church`; church families stay in the territorial population (no double count). Ownership implies no vassalage, jurisdiction change, or separate domain.
- **Church families — revenue vs. land value & morale (adjudicated):**
  - **Secular revenue:** church families are counted as **freeholders** for secular revenue purposes (they pay secular taxes and non-landlord dues like freeholders, while their ordinary landlord dues go to the church).
  - **Land value & domain morale:** church families have their **own independent four-category serfdom distribution** (as peasants belonging to the church as landowner) and are **included together with the rest of the domain's families** using their actual serfdom statuses for land value and domain morale calculations.
- **Ecclesiastical political domains** (e.g. prince-bishops) use the political domain/vassalage model, not the land-share abstraction.

---

## 4. Open / Unresolved Rule Questions

1. **Historical productivity of medieval mining (side-project, `ROADMAP.md`):** replace BtA's slavery-based human mining assumptions with a medieval free-miner productivity model and exact agricultural-cap deduction ratio.
2. **Major-river growth-limit multiplier:** exact default multiplier value (configurable).
3. **Separate city morale score:** exact default size threshold for independent urban morale (configurable).
4. **Serfdom coefficients & rounding:** exact revenue coefficients for 2/3 serfs, 1/3 serfs, and freeholders (including church families' secular-revenue freeholder rates), and rounding convention for fractional church family shares.

*Resolved 2026-11-27 (see §3):* full terrain × river land value table (including `scrubland`, `dense_forest`, `tundra`), Class III/IV cutoff (`2,500`), `personsPerFamily` (`5`), C1028 growth limits (`340/700/1,400`), major-river scaling form (multiplier), separate city morale score concept, `JJ` p. 404 non-human diversity (`5%` cut-off) & elven/dwarven `+0.5 gp` mastery bonus, church-family revenue (freeholder) vs. land-value/morale (regular peasants/serfs pooled with domain) treatment, miner non-serf status, settlement customization. (Note: the earlier "urban footprint peasant-cap reduction" question was a misreading of miner deduction in the spreadsheet and has been removed.)

