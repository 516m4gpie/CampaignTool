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

For an urban settlement of $N_{\text{urban}} \ge 75$ families (standalone non-fortified settlements with $N_{\text{urban}} < 75$ dissolve into rural peasantry and generate `0 gp` urban revenue and expenses per `RR` p. 352; fortified stronghold hamlets with $N_{\text{urban}} < 75$ generate `0 gp` trade revenue while retaining urban service, tax, and expenses per the C1028 GM reference spreadsheet — both settlement cards and the domain ledger share this single calculation using the owning domain's configured rates):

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
| **Barbarian Clanhold (`RR` p. 353)** | **125** (always Outlands) | **125** (configurable `barbarianMaxFamiliesPer6Mi`, omitted when `125`) |

Advancement keeps the **ACKS II family counts and conditions** (`RR` p. 340), any one of:
- Outlands → Borderlands: ≥185 families + road to a small town within 24 mi + morale ≥ +1; **or** ≥5 hexes with ≥925 families + morale ≥ +1; **or** an urban settlement within 72 mi of a friendly city/large town.
- Borderlands → Civilized: ≥375 families + road to a small town within 24 mi + morale ≥ +1; **or** ≥7 hexes with ≥1,200 families + morale ≥ +1; **or** an urban settlement within 48 mi of a friendly city/large town.
- Barbarian Clanholds are always classified as Outlands (`RR` p. 353), cannot advance out of Outlands without converting to Transitional (`RR` p. 354), and scale their `125` fam/6-mi hex cap proportionally across `3-mi` (`31.25`) and `1-mi` (`3.47`) hexes and split half-hexes (while preserving explicit GM hex overrides).

**Maritime / river scaling (proportional):** `RR` p. 340 *Littoral Hexes* (optional): adjacent fishable 6-mile water hexes count as territory for limits of growth (i.e. +1 hex-limit each, scaling automatically with 340/700/1,400). A major river (`hasRiver`) scales growth limits via a configurable **multiplier** (exact default value TBD, §4).

### 3.5 Mines, quarries & miner families
- **Verified ACKS II baseline (`BtA` pp. 205–221, `JJ` pp. 433–446; full methodology & bibliography archived in `agent-forum` #14):**
  - `BtA` models human mining via **5-adult slave work gangs** (`300 cf/mo = 1 Dwarven family = 2.5 peasant families`, `BtA` pp. 212, 219–220); work gangs deduct `1:1` from the hex's agricultural family cap (`BtA` p. 220 *Limits of Land Usage*), whereas dwarven vault families do not (`BtA` p. 212).
  - Baseline `BtA` mines pay **labor revenue only** (`10–20 gp/fam/mo` dwarven, no land/service/tax/trade revenue, `BtA` p. 212), count as peasant families for garrison, liturgies, maintenance, tithes, and tribute (`BtA` p. 216), and count toward population-growth rolls (`BtA` p. 181).
  - `JJ` App. E p. 434 gives a human peasant family **`500` labor-days/yr** (`120` crops + `60` livestock = `180` farm days, leaving `320` off-season labor-days), providing the native ACKS II foundation for seasonal farmer-miners.
- **Current implemented C1028 invariants (Stages 8 & 10):**
  - C1028 uses **free medieval miner families, not slave work gangs** (`BtA` p. 220 work-gang morale penalties do not apply).
  - Miner families are part of total population (`totalFamilies = rural + miner + urban`), deducted from agricultural cap slots, never double-counted, and currently entered via Stage 10's `manualMiningRevenueGp` placeholder until Stage 9 is authorized.
- **`[Stage 9 Implemented — schema v7]` C1028 Medieval Human Mining, Quarrying & *Bergrecht* Rules (`docs/HUMAN_MINING_AND_BERGRECHT.md`, `src/simulation/miningTypes.ts`, `src/simulation/mining.ts`):**
  - Implements four selectable per-mine labor regimes preserving dwarven craftsman superiority: **Model A** Seasonal Farmer-Miners (*Bergsmän*, `50%` upland farm + `50%` off-season mining, `Seas_LR 5–8 gp`), **Model B** Full-Time Free Miners (*Bergknappen*, **`0.70×` Dwarf Gross**, `FT_LR 9–17 gp`, `100+` sustainable cap vs. `200+` dwarven), **Model C** Dwarven *BtA* Vaults / Invited Dwarves (unmodified `10–20 gp`, `0` ag-cap slots deducted, `+4 gp` improvement cap), and optional `BtA` **Work Gangs** (legacy slave gangs).
  - **Two Separate Dwarven Checkboxes (GM Ruling 2026-11-29):**
    - **Domain-level `Dwarven Domain` (`DomainRecord.isDwarvenDomain`):** marks a polity as a Dwarven domain (auto-defaults newly placed mines inside it to `'dwarf_bta'` and reserves the hook for the future Dwarven Domains subsystem under `BtA` vault rules + future GM homebrew).
    - **Per-mine `Dwarven Mine (Invited / Vault Dwarves — BtA rules)` (`MineRecord.laborRegime === 'dwarf_bta'`):** independent of `isDwarvenDomain`, allowing any secular/human ruler to invite dwarves to settle and operate an individual mine under pure `BtA` rules.
  - **Implemented Campaign Defaults & Toggleable Stage 9 Options (`MiningRulesConfig`, `docs/HUMAN_MINING_AND_BERGRECHT.md` §8):**
    1. **Efficiency:** `0.70×` Dwarf Gross (`FT_LR 9–17`, `Seas_LR 5–8`).
    2. **Seasonal *Bergsmän* Ag Cap Slot (Toggleable):** `1.0` (default) or `0.5` agricultural cap slot per Seasonal family.
    3. **Default *Bergrecht* Charter Tier:** Tier 2 (*Bergordnung*) for Iron/Copper/Stone; Tier 3 (*Bergfreiheit*) for Silver/Gold/Gems/Salt (always overridable per mine; `all_t1` campaign option also supported).
    4. **Crown *Bergregal* Royalty Preset (Toggleable w/ inline UI descriptions):** Saxon/German (`10%` *Zehnt* + `5%` Mint Preemption on Ag/El/Au + `4/128` *Erbkux*, default) vs. Bohemian *Ius Regale Montanorum* (`12.5%` *Urbura* + `10%` Mint Preemption + `4/128` *Erbkux*), plus `custom` overrides.
    5. **Quarry Transport Friction (Toggleable):** `-50%` landlocked Standard Stone (`-2 gp` Prized) unless river/sea, active construction flag, or `≤ 24` mi from a `≥ 500`-family settlement (default `on`), or flat `FT_LR 9` / `Seas_LR 5`.
    6. **Woodland Charcoal Cap:** Forested hexes sustain `100` FT / `200` Seasonal smelters via managed coppice before `BtA` p. 216 Despoiling triggers.
    7. **Human Industrial Improvement Cap (Timeline-Aware):** `+2 gp` FT / `+1 gp` Seasonal at `33 gp × Cap` when `humanHydraulicTechUnlocked` is enabled (early-timeline toggle caps humans at `+1 gp`; **Dwarves always have `+4 gp`**).
  - **Fiscal & Demographic Conservation (`src/simulation/economy.ts`, `src/simulation/demographics.ts`):** Stage 9 `MineRecord` families are tracked separately from legacy `HexDemographics.minerFamilies` (zero double-counting), apply exact charter-tier community expenses (`100%` T1, `1/3` T2, `0%` T3/T4), pool human miners' exact freedom weights (`0 / 2 / 3`) into domain morale (`dwarf_bta` / `work_gang` excluded), route split Crown *Bergregal*, Territorial, Surface, and Church *Erbkux* revenue without duplication, and add back private *Gewerken* / freeholder surplus to `JJ` p. 406 **Income for XP Purposes**.

### 3.6 Urban revenue & morale homebrew (Stage 8 + Stage 10 Fix — Verified & Implemented)
- **Non-stacking urban racial trade bonus (`JJ` p. 404 + GM ruling):** A settlement receives **at most a single `+0.5 gp/urban family/mo`** trade bonus (configurable `racialTradeBonusGp`, default `0.5`) if **either**:
  1. It is an **elven or dwarven settlement** (mastery bonus), **OR**
  2. It has **non-human population ≥ `nonHumanDiversityCutoffPct`** (default `5%`, `JJ` p. 404 *Multiracial Oligarchies — Urban Settlements* positive externalities / division of labor).
  - Monocultural dwarven/elven settlements get `+0.5 gp`; mixed settlements also get `+0.5 gp` (**never stacked to `+1.0 gp`**).
  - Controlled by a single explicit GM override (`racialTradeBonusOverride?: boolean | null`).
  - No negative domain-morale modifier by default (optional `JJ` p. 404 `-1` toggle `enableCulturalDiversityMoralePenalty`, default `false`, triggered only on genuinely multiracial settlements).
- **Separate city morale score (Stage 11):** cities above a GM-configurable size threshold maintain their **own independent morale score** (not merely a modifier), so a city can rebel independently from rural villagers. Pure homebrew — `RR` p. 352 states urban settlements share domain morale.
- **Per-settlement "Customize" overrides (Stage 10 — Implemented):** granular non-destructive overrides (`isFreeCity`, `customUrbanTaxRateGp`, `selfPaidLiturgies`, `monopolyRatePerFamilyGp` + `monopolyNotes`, `marketClassOverride`, `domainIdOverride`, `racialTradeBonusOverride`). Defaults always derive from settlement type; overrides never overwrite base data.

### 3.7 Serfdom & ecclesiastical landownership (Stage 8 + Stage 10 — Implemented)
- **Categories / weights:** full serf `0`, 2/3 serf `1/3`, 1/3 serf `2/3`, freeholder `1` (integer weights `0–3`).
- **Serf vs. Freeholder Equivalence (`domain calculations simplified example.xlsx`):**
  - `full_serf` = `1` serf / `0` freeholder (`default ACKS II peasant`)
  - `two_thirds_serf` = `2/3` serf / `1/3` freeholder
  - `one_third_serf` = `1/3` serf / `2/3` freeholder
  - `freeholder` = `0` serf / `1` freeholder (`JJ` p. 405 freeholder)
  - For secular-lord accounting:
    - $N_{\text{serf\_eq}} = N_{\text{sec,full}} + \frac{2}{3} N_{\text{sec,2/3}} + \frac{1}{3} N_{\text{sec,1/3}}$
    - $N_{\text{free\_eq}} = \frac{1}{3} N_{\text{sec,2/3}} + \frac{2}{3} N_{\text{sec,1/3}} + N_{\text{sec,free}} + N_{\text{church}}$
    - Conservation invariant: $N_{\text{serf\_eq}} + N_{\text{free\_eq}} = N_{\text{rural}}$.
- **Freedom morale:** `F = (N_2/3 + 2·N_1/3 + 3·N_free) / (3N)`; `+0` if `F < 1/3`, `+1` if `1/3 ≤ F < 2/3`, `+2` if `F ≥ 2/3` (exact integer comparisons; `N = 0` undefined, returns `null`).
- **Church as landlord:** church land share `s` ⇒ `N_church = N_total · s`, `N_lord = N_total − N_church`; church families stay in the territorial population (no double count). Ownership implies no vassalage, jurisdiction change, or separate domain.
- **Church families — revenue vs. land value & morale:**
  - **Secular revenue:** church families are counted as **freeholders** relative to the secular lord (paying secular taxes and counting toward garrison, while landlord dues go to the church).
  - **Ecclesiastical side-readout:** church landlord revenue is estimated separately from secular treasury using church families' **actual** 4-category `churchSerfdom`: $\sum N_{\text{ch,serf\_eq}} \times (\text{LV} + 4)$.
  - **Land value & domain morale:** church families' actual `churchSerfdom` is **pooled with secular peasants** for domain morale calculations.
- **Ecclesiastical political domains** (e.g. prince-bishops) use the political domain/vassalage model, not the land-share abstraction.

### 3.8 ACKS II + C1028 Domain Fiscal Ledger (`RR` p. 338–353, `JJ` p. 405–406, GM Spreadsheet — Stage 10 Implemented)
- **Secular Domain Revenue (gp/mo):**
  - **Land Revenue (`RR` p. 341):** $\sum (N_{\text{serf\_eq}} \times \text{LV}_{\text{eff}})$ + optional manual mining placeholder (`manualMiningRevenueGp`, Stage 9 hook).
  - **Service Revenue (`RR` p. 341, 352):** $4 \times N_{\text{serf\_eq}} + 4 \times N_{\text{urban}}$ (excluding `isFreeCity` settlements).
  - **Taxes (`RR` p. 341, 352; `JJ` p. 405):** $R_{\text{rural\_tax}} \times N_{\text{rural}}$ (all rural peasants including freeholders & church families) + $\sum (N_{\text{urban},i} \times R_{\text{urban\_tax},i})$.
  - **Trade Revenue (`RR` p. 352; §3.6):** $\sum (N_{\text{urban},i} \times R_{\text{trade},i})$ (Market Class base + non-stacking racial bonus; `0` for `< 75` urban families).
  - **Monopolies (GM spreadsheet & Helgeran community homebrew):** $\sum (N_{\text{urban},i} \times R_{\text{local\_monop},i}) + \sum_k (N_{\text{urban,scope},k} \times R_{\text{charter},k})$, combining optional per-settlement local monopolies with domain-level monopoly charters (`DomainFiscalSettings.monopolies`, backwards-compatible `schemaVersion: 11`). Built-in presets: **Common** (`0.17`), **Generic** (`0.31`), **Precious** (`0.64` gp/urban family/mo), plus **Custom**. Each charter chooses **`personal_domain`** (direct qualifying urban families) or **`whole_realm`** (direct + subordinate vassal qualifying urban families, routed to the charter holder without double-counting) and an optional **`includeFreeCities`** toggle (default `false`).
  - **Tribute Received (`RR` pp. 343–344, 347):** automatic `autoTributeReceivedGp` from direct vassal domains multiplied by the `RR` p. 347 Tribute Inefficiency rate (`≤ 8` direct vassals: `100%`, `9–16`: `66%`, `17–63`: `50%`, `64–216`: `33%`, `217–1,024`: `20%`, `1,025–4,095`: `10%`, `4,096–16,384`: `5%`, `≥ 16,385`: `1%`), plus optional additive **External / Off-Map Tribute Received** (`manualTributeReceivedGp`, for foreign subsidies or non-vassal agreements). Direct vassals' negotiated tributes can also be edited inline from the overlord's Realm Totals list, keeping vassal expenses and liege income in sync.
- **Secular Domain Expenses (gp/mo):**
  - **Garrison (`RR` p. 341; `BtA` p. 216):** $R_{\text{garrison}} \times (N_{\text{rural}} + N_{\text{urban}} + N_{\text{miners}})$ (default `2 gp/fam` civilized baseline; borderlands `3 gp`, outlands `4 gp` configurable per domain).
  - **Liturgies (`RR` p. 342; `JJ` p. 405; `BtA` p. 216):** $R_{\text{liturgy}} \times (N_{\text{serf\_eq}} + N_{\text{urban,domain\_paid}} + N_{\text{miners}})$ (settlements with `selfPaidLiturgies === true` excluded).
  - **Tithe (`RR` p. 342; `BtA` p. 216):** $R_{\text{tithe}} \times (N_{\text{serf\_eq}} + N_{\text{urban}} + N_{\text{miners}})$ (default `1 gp/fam`).
  - **Upkeep & Maintenance (`RR` p. 342; `BtA` p. 216):** $R_{\text{upkeep}} \times (N_{\text{serf\_eq}} + N_{\text{urban}} + N_{\text{miners}})$ (default `1 gp/fam`) + optional stronghold maintenance (`0.5%` / month of `totalStrongholdValueGp = settlementStrongholdValueGp + domainExtraStrongholdValueGp` when `> 0`, with zero double-counting and Free Cities excluded). *Rule citation note:* verified in ACKS II 2nd Printing `RR` p. 342 that landed domain stronghold maintenance is modeled via `1 gp/family`, while `RR` pp. 338–339 tracks Minimum Stronghold Value (**`15,000` Civilized / `22,500` Borderlands / `30,000 gp` Outlands** per effective 6-mi hex, surfaced as an inspectable benchmark in both the Settlements tab and Domain Fiscal Ledger); stronghold values default to `0` so baseline ACKS II and the GM spreadsheet are unaffected unless entered. Each domain also exposes an optional **`assumeMinimumStrongholdBuilt`** toggle (`DomainFiscalSettings`, backwards-compatible `schemaVersion: 11`) that clears the `RR` p. 348 Insufficient Stronghold morale penalty and benchmark shortfall without adding extra `0.5%/mo` upkeep.
  - **Tribute Paid (`RR` pp. 343–344; C1028 Negotiated Tribute Homebrew):** in C1028, tribute is negotiated between vassal and overlord rather than strictly tracking unmeasured population. Newly linked vassals default to `PoliticsRulesConfig.defaultVassalTributeMode` (`'rr_formula'` by default: `18 × realmFamilies^0.6` rounded to nearest `5 gp`, where `realmFamilies` equals direct plus all subordinate vassal fiscal families per `RR` pp. 343–344, 352) with one-click **Lock at RR estimate** (`'custom_gp'`), explicit negotiated `customTributeGp` (including explicit `0 gp`), optional `tributeNotes`, or `'exempt'` (`0 gp`). The `RR` p. 344 formula is always preserved as a hidden GM reference benchmark (`rrBenchmarkTributeGp`) with signed gp/% delta. Switching `liegeDomainId` to a new liege resets prior tribute terms and sets `tributeNeedsRenegotiation` until confirmed or locked; becoming independent or losing a deleted liege clears prior tribute terms. When negotiated/exempt tribute deviates from the `RR` p. 344 benchmark by `≥ tributeDeviationThresholdPct` (default `25%`), a GM advisory warning is surfaced, and an optional opt-in loyalty modifier (`PoliticsRulesConfig.enableTributeDeviationLoyaltyMod`, default `false`) applies stepped `±1` (`≥ 1×` threshold) / `±2` (`≥ 2×` threshold) vassal loyalty (`-1` if demanding tribute from a `0`-benchmark domain). Optional additive **External / Off-Map Tribute Paid** (`manualTributePaidGp`) tracks non-vassal obligations separately.
- **Net Income & Income for XP Purposes (`JJ` p. 405–406 *Campaign XP for Governors and Landowners*; GM spreadsheet row 29):**
  - $\text{Net Monthly Income} = \text{Total Revenue} - \text{Total Expenses}$
  - $\text{Income for XP Purposes} = \text{Net Income} + \sum \big(N_{\text{free\_eq}} \times (\text{LV}_{\text{eff}} + 4 - (R_{\text{liturgy}} + R_{\text{tithe}} + R_{\text{upkeep}}))\big)$
  - Reflects `JJ` p. 406: *"Regardless of his actual percentage of the domain's income, the governor earns full XP for it"* (adding back the landowners'/freeholders' net land+service minus liturgy/tithe/maintenance share).

### 3.9 Rulers, ACKS II Domain Types, Titles, Vassalage & Senatorial Republics (`RR` pp. 18, 106–117, 166–170, 343–358, 423 — Stage 7 + 7b Implemented, `schemaVersion: 8–11`)
- **ACKS II Domain Types (`RR` pp. 353–355):**
  - `regular` — ordinary settled/feudal domain (`Outlands` / `Borderlands` / `Civilized`).
  - `barbarian` — Barbarian Clanhold (`RR` pp. 353–354, 433): always Outlands, `125` rural fam/6-mi hex cap, urban settlements `< 250` fam Class VI and `≤ 12.5%` rural pop (requires `≥ 600` rural fam for a `≥ 75`-fam settlement; no urban investment growth; cannot offer Monopoly Charters), levies Clanhold Warriors (`1`/peasant fam, `1/3` veterans, `0` wages/morale/revenue loss; no militia/conscripts), imposes `-2` base morale on ordinary vassal domains.
  - `transitional` — **Transitional / Semi-Barbarian Domain (`RR` p. 354, `schemaVersion: 11`)**: irrevocable decree from a Clanhold (requires `≥ 150`-family urban settlement; 20 years required to convert to Ordinary; optional `transitionalStartedYear` tracker). May be **Borderlands** (within 48 mi of civilized areas in same realm) or **Civilized** (within 24 mi of a city/large town in same realm). May exceed `125` peasant families per 6-mile hex, **but excess peasant families above `125/hex` generate only half normal land revenue** (service & tax unchanged; verified against Raknar's exact `RR` p. 354 example: `10` hexes, `3,750` fam @ LV 6 → `15,000 gp` land rev + `15,000 gp` service + `7,500 gp` tax + `2,800 gp` urban = `40,300 gp`). Urban settlements are no longer restricted to `< 250` fam or `12.5%`, **but investment value is halved (`2,000 gp` per `1d10` families, `50,000 gp` for Class V)** and **urban trade revenue is capped at `≤ 1 gp/family` regardless of market class**. Levies militia/conscripts instead of clanhold warriors, offers/demands full favors/duties, and **does NOT impose the `-2` clanhold morale penalty on ordinary vassal domains**. Inherits clanhold `-2` prestige growth category shift unless exempted.
  - `dwarven` — **Dwarven Vault (`RR` pp. 341, 354–355, 439; `JJ` p. 121; `BtA` Ch. 7–9, `schemaVersion: 11`, `agent-forum` #26)**: synced with Stage 9 `isDwarvenDomain` (`BtA` vault mining default, work gangs forbidden per `BtA` pp. 219–220); underground vault stronghold (`≤ 25%` above-ground gp cap); **automatic `+2 gp/fam` Dwarven Trained Militia garrison credit** (`floor(2 × N_fiscal / 9)` at `9 gp/mo`, lowering RAW cash garrison to `0 / 1 / 2 gp/fam` for Civ/Bord/Out unless `hasNonDwarvenGarrison`, which counts as `0 gp` toward morale per `RR` p. 355); **`BtA` Ch. 9 Piltgarin mushroom farming** (exempt from surface ag caps, capped at `300` farms per owned/adjacent 6-mi forest hex, fixed `LV = 4 gp/fam/mo` + `4` service + `2` tax, optional **Experimental Mycoculture** `+1 gp LV / −1 Base Morale`, counted in fiscal expenses, tribute & `BtA` p. 181 growth rolls); **`BtA` Need to Feed** check (`N_urban + N_mining ≤ N_peasant + 4 × N_piltgarin`, waived by non-dwarven food trade route); **`JJ` p. 121** `−2` base morale for a non-dwarf ruler; **`BtA` p. 185** Dwarven title culture (`Steward → High King`) and **`BtA` p. 195** Eldermoot governance preset (mapped onto `DomainSenateConfig` with `BtA` seat formula).
  - `elven` — **Elven Fastness (`RR` pp. 341, 355, 439; `JJ` p. 121)**: harmonious stronghold at a site of natural majesty; **automatic `+2 gp/fam` Elven Trained Militia garrison credit** (`floor(2 × N_fiscal / 9)` light-infantry militia at `9 gp/mo`, lowering RAW cash garrison to `0 / 1 / 2 gp/fam`); **Animal Friendship** within `3 mi` (`6-mi` hex, `−2` to enemy spies/thieves) immediately lost if non-elven troops garrison the domain (`hasNonElvenGarrison`) or ruled by a non-elf (`JJ` p. 121 `−2` base morale).
- **Senatorial Republics / Senates & Dwarven Eldermoots (`RR` pp. 355–358; `BtA` pp. 195–198, `schemaVersion: 11`):**
  - Any sovereign or autonomous realm domain may host a configurable `DomainSenateConfig` (`enabled`, `name`, `totalSeats`, `inDispute`, `establishedYear`, `requirementsOfOffice`, `factions`, `leadingSenators` with influence votes, optional linked ruler/domain, officeholder flag per `RR` p. 346, and `RR` p. 357 policy objectives). Dwarven Vaults include a 1-click **Enable Eldermoot (`BtA` p. 195)** preset computing `1d10/40 fam` (`≤ 200` fam) or `5d10 + 1d4/200 fam` (`201+` fam).
  - **Active Benefits (`RR` p. 355 — propagated across the host domain and all subordinate vassals when `enabled && !inDispute`):**
    - **Automated:** Permanent **`+1` Base Domain Morale** on every domain in the realm.
    - **Automated:** **Non-henchman vassals** (including distant non-henchmen) within the realm receive **`+2` loyalty** (stacks with the configured non-henchman base loyalty).
    - **Tabletop GM reference (not simulated by tool):** First senate-approved extra duty demanded each month does not trigger a Henchman Loyalty check (2 free duties for henchmen, 1 for non-henchmen); senate-approved militia levies do not reduce realm morale.
  - **Disputes with the Senate (`RR` pp. 356, 358):** Toggling `inDispute: true` temporarily suspends **all** senatorial republic benefits across the realm (`+0` morale bonus, `+0` Senate loyalty bonus) until approval is regained.
  - **Size, Characteristics & Factions (`RR` p. 356):** Validates seats against the 5-tier **Size of the Senate** table (`<4,600`: `4–15`, `4,600–52k`: `4–50`, `53k–363k`: `16–225`, `364k–1.499M`: `51–1,500`, `1.5M+`: `225–6,000`), derives minimum senator level (`max(1, rulerLevel - 1/3/5/7/9)`) and leading-senator dice from **Senate Characteristics**, tracks independent minor seats (`totalSeats - sum(leadingVotes)`), and identifies the **Ruling Faction** (`> 50%` of total seats) or **Leading Faction** (plurality).
- **Ruler Characters & Modifiers (`RR` pp. 18, 106–117, 166, 347–348, 423):**
  - Rulers are persistent characters (`RulerCharacterRecord`) with class, level (`0–14`), alignment, race, Charisma (`3–18` → `-3..+3`, `RR` p. 18), proficiencies (`Leadership` `+1` max henchman vassals & `+1` base morale, `Blood of Ancient Kings` `+1` vassal loyalty, `Command` `+2` troop morale, `Diplomacy`/`Intimidation`/`Seduction`/`Mystic Aura`/`Manual of Arms`, `Military Strategy` `0–3`, `Bargaining` `0–3`), and explicit GM custom modifier hooks.
  - **Max Henchman Vassals (`RR` pp. 18, 114):** `max(1, 4 + chaMod + (leadership ? 1 : 0) + customMaxVassalsMod)`.
  - **Personal Authority (`RR` p. 348 exact 15×15 table):** cross-references ruler level (`0–14`) against monthly domain income (`25–` up to `425,001+ gp/mo`, matching `RR` p. 423 Monthly XP Thresholds) → `-4..+4` Base Domain Morale modifier.
- **Domain-Level Vassalage & Personal Unions (`PROJECT.md` §4; `RR` pp. 343–347):**
  - One ruler may hold multiple domains (`rulerId`, personal union); feudal allegiance is stored on the domain (`liegeDomainId`, acyclic DAG) so switching allegiance never transfers land, estates, or population.
  - **Vassal Loyalty (`RR` pp. 166, 346–347, 355; C1028 Homebrew GM Ruling 2026-12-05):** base `0` (henchman) / `nonHenchmanBaseLoyalty` (configurable `-4..0`, **C1028 default `-1`**, `0` no penalty, or `-2` ACKS II RAW) / `nonHenchmanBaseLoyalty + distantVassalLoyaltyPenalty` for distant non-henchmen outside the liege's largest urban settlement's trade range (`distantVassalLoyaltyPenalty` configurable `-4..0`, **default `-2`** per `RR` p. 347 → default distant base `-3`) + active Senatorial Republic (**`+2`** for non-henchman/distant vassals) + liege `chaMod` + `Blood of Ancient Kings` (`+1`) + liege `holdsCeremonialOffice` (`+1`, `RR` p. 346) + custom modifier, clamped to `[-4, +4]`.
  - **Optional Elven-under-Human Loyalty Modifier (C1028 Optional Homebrew, GM Ruling 2026-11-29):** negative loyalty modifiers for Elven vassals under a Human overlord are **OFF by default** (`PoliticsRulesConfig.enableElvenUnderHumanLoyaltyPenalty = false`, pure optional homebrew — verified not in `RR`/`JJ`/`BtA`; actual RAW is `JJ` p. 121's `−2` domain morale for a non-elf ruling an elven fastness).
  - **Titles of Nobility (`RR` pp. 343, 346; `BtA` p. 185):** auto-derived across 7 tiers (`Baron → Emperor`, with 6 cultural naming sets: Common, Auran, Argollëan Elven, Somirean, Jutlandic, and Dwarven Vault `Steward → High King`) and non-destructive per-domain override.

### 3.10 Monthly Domain Morale, Independent City Morale & Population Growth (`RR` pp. 339–340, 348–354 — Stage 11 Implemented, `schemaVersion: 10–11`)
- **Current Domain Morale (`RR` pp. 348–351):** integer score `-4` (**Rebellious**) through `+4` (**Stalwart**), defaulting to the domain's Base Domain Morale (`RR` pp. 347–348, 355 + Stage 8 Freedom Morale).
- **Monthly `2d6` Domain Morale Roll (`RR` pp. 348–349):**
  - Natural `2` always lowers morale by `2` (min `-4`); natural `12` always raises morale by `2` (max `+4`).
  - Adjusted `≤ 2`: `-2`; `3–5`: `-1`; `6–8`: shift `1` step toward Base Morale; `9–11`: `+1`; `12+`: `+2`.
  - **Repression Cap (`RR` p. 349):** deploying troops to repress peasantry (`+1` roll mod per `gp/fam`) caps resulting current morale at `0` (**Apathetic**).
  - **Monthly Modifiers (`RR` p. 349):** auto-derived from fiscal settings (garrison `< 2 gp/fam`, liturgies vs. `1 gp/fam`, taxes vs. `2 gp/fam`, unpaid tithes `-1`) plus per-domain GM situational flags (administering `+1`, repression `+1/gp`, occupation `0` first month then `-1/mo` max `-4`, pillage `-4` non-stacking with occupation, new alignment religion `-4` first mo / `-2` ongoing, calamity `-1..-4`, custom GM mod).
- **Monthly Peasant Population Growth & Shrinkage (`RR` pp. 339–340, 350–354):**
  - **Natural rolls (`RR` p. 340):** paired exploding `Nd10!` gain and `Nd10!` loss where `N = ceil(ruralFamilies / 1000)` (skipped at morale `0` when optional **Stagnant Domains** toggle is enabled; gain is `0` at Rebellious `-4`).
  - **Morale growth/shrinkage (`RR` pp. 350–351):** `±(|morale| × N)d10` extra families per month (`+1d10..+4d10` per `1,000` fam at `+1..+4`; `-1d10..-4d10` per `1,000` fam at `-1..-4`).
  - **Prestige Immigration (`RR` pp. 340, 353–354):** optional active adventuring/raiding bonus across 6 size brackets (`1–100: +5d20`, `101–200: +5d10`, `201–300: +4d10`, `301–400: +3d10`, `401–500: +2d10`, `501+: +1d10`) with domain-type category shifts (`dwarven +1`, `elven +2`, `barbarian / transitional -2`).
  - **Agricultural Investment (`RR` pp. 339, 354):** optional `+1d10` families per `1,000 gp` spent (`2,000 gp` per `1d10` in Transitional domains; blocked at `-4` Rebellious).
  - Positive growth clamps at remaining domain rural carrying capacity; approved rural deltas distribute proportionally across owned populated hexes while conserving exact 4-category serfdom & church share ratios.
- **Independent City Morale (C1028 Homebrew, §3.6):** settlements with `urbanFamilies ≥ independentCityMoraleMinFamilies` (default `2,500` = Class III Small City cutoff, GM-configurable in `SimulationRulesConfig`) maintain their own independent `currentMoraleScore` and roll their own `2d6` monthly morale check using settlement urban tax & self-paid liturgy settings.
- **GM Control:** all rolls use an inspectable deterministic seed and present full dice/modifier proposals with explicit GM overrides before applying or advancing the clock.

### 3.11 Wilderness Hex Stocking & Seeded Random Terrain Features (`JJ` pp. 44, 63–69, 71–78, 471 — Implemented, `agent-forum` #19)
- **Base Lairs per 6-Mile Hex (`JJ` p. 69, *Clearing the Wilderness*):** C1028 `TerrainType` maps to `JJ` p. 69 dice: `farmland` / `plains` `1d3` (*Grassland farm/prairie*), `scrubland` `1d2` (*Scrubland low/sparse*), `forest` / `dense_forest` `2d4` (*Forest any*), `jungle` `2d8` (*Jungle*), `hills` `1d4` (*Hills rocky*), `mountains` `1d4+1` (*Mountains rocky/snowy*), `marsh` `2d4+1` (*Swamp any*), `desert` `1d4` (*Desert sandy*), `tundra` / `wasteland` `1d4` (*Barrens any*), and `water` `0` (exempt from land hex stocking; `JJ` pp. 69, 71–78).
- **Settled / Claimed Outlands Policy (`JJ` p. 69):** Unclaimed non-civilized hexes roll `100%` of base slots. For non-civilized hexes claimed by an Outlands/Borderlands domain (or manually stocked single hexes), the generator exposes explicit policies: `Full 100%` (default for C1028 bulk outlands), `JJ p. 69 Max` (`66%` Outlands, `50%` Borderlands, `33%` Civilized rounded to nearest integer), or `Unclaimed hexes only` (`JJ` p. 69 strict RAW `0` lairs in domain hexes).
- **Slot Substitution (`JJ` p. 69 *Replacing Lairs with Terrain Encounters*):** `1d10` per slot: `1–5` (`50%`) **Lair**, `6–7` (`20%`) **Valuable**, `8–9` (`20%`) **Dangerous**, `10` (`10%`) **Unique**. When *Include Lairs* is toggled off, terrain encounters preserve the exact `2:2:1` ratio (`1d5`: `1–2` Valuable, `3–4` Dangerous, `5` Unique).
- **Exact `1d12` Terrain Encounter Tables & `Double` Rules (`JJ` pp. 63–68):**
  - **Valuable (`JJ` pp. 63–65):** `1` Cache, `2` Food, `3` Fountain, `4` Hidden Settlement, `5` Monster Carcass, `6` Ore, `7` Ruin, `8` Safe Haven, `9` Shortcut, `10` Useful Herbs, `11` Vista, `12` **Double**.
  - **Dangerous (`JJ` pp. 65–67):** `1` Awful Despoiling (rolls underlying Valuable site, despoiled), `2` Challenge, `3` Enshrouding Terrain, `4` Foul Fountain, `5` Hazard, `6` Plague, `7` Poison, `8` Rough Going, `9` Spoilage, `10` Trap, `11` Wasteland (`-1 LV`, min `3`, stacks), `12` **Double**.
  - **Unique (`JJ` pp. 67–68):** `1` Complex Map (`1d6` treasure tier), `2` Curse, `3` Empowering Place, `4` Lesser Terrain (`50/50` Valuable/Dangerous fantastic variant), `5` Magical Place, `6` Magical Resource (`3d6 × 1,000 gp`), `7` Monstrous Shadow, `8` Place of Power (`1d10` locus + `1d12` Minor/Major/Supreme tier), `9` Portal, `10` Relic, `11` Truly Unique, `12` **Double**.
  - **Valuable / Dangerous `Double` Escalation (`JJ` pp. 64, 66):** roll twice `1d12` on the same table; if **neither** is `12`, emit both; if **either or both** is `12`, discard both and roll **once on Unique Terrain (`1d12`)** instead.
  - **Unique `Double` Cap (`JJ` p. 68):** roll twice `1d12` on Unique, ignoring further `12`s (maximum 2 Unique effects from one Double).
- **Sub-Tables & Fiscal Integration:**
  - **Ore (`1d100`, `JJ` p. 63):** `01–35` Stone, `36–75` Iron, `76–95` Copper, `96–97` Silver-Lead (`+1 LV min 5`), `98–99` Gemstone, `100` Gold (`+2 LV min 7`). Written into `name`/`tags`/`notes` so Stage 10 `inferOreGradeFromFeatures` auto-detects `precious` vs `standard` in `jj_lv_bonus` mode without modifying `bta_mines` mode.
  - **Ruin (`1d20`, `JJ` pp. 63–64):** 20 canonical structures (`Aqueduct` .. `Wizard's Dungeon`).
  - **Lair Monster Rarity (`1d20`, `JJ` p. 44):** `Unsettled` (`1–8 / 9–14 / 15–18 / 19–20`), `Outlands` (`1–10 / 11–15 / 16–19 / 20`), `Borderlands` (`1–12 / 13–18 / 19–20 / —`), `Civilized` (`1–14 / 15–19 / 20 / —`); `Very Rare` maps to `lair:apex_lair`.
- Single-hex land stocking uses the effective class of the owner at the hex center, or Unsettled where unclaimed. The Settled flag still protects hexes from bulk generation.
- **Non-Destructive Bulk Outlands Guarantee:** bulk generation targets only unsettled 6-mile hexes (skipping `civilized === true`, Civilized-domain hexes, `water` hexes when enabled, and every 6-mile hex already holding ≥ 1 feature at any resolution). Every generated or built-in feature remains fully editable (name, category, type, display label, color override, tags, notes, and map position).

### 3.12 Territory Classifications for Random Encounters & Verify/Fix Audit (`RR` pp. 337–340, 353–355; `JJ` pp. 41–44, 69, 71–73, 209–210 — Implemented, `agent-forum` #23)
- **Four Official ACKS II Tiers:**
  - **Civilized / Borderlands / Outlands** apply to **claimed domains** (`DomainRecord.classification`); every **unclaimed** hex is **always `Unsettled`** (`RR` p. 338; `JJ` pp. 69, 209), even adjacent to a Metropolis.
  - CampaignTool's legacy binary `HexRecord.civilized` flag represents **Settled vs. Unsettled** (controlling default domain eligibility and `farmland` terrain, kept backwards-compatible in `schemaVersion: 11` saves while labelled **Settled / Unsettled** in the UI) and never promotes unclaimed land above `Unsettled` in the Territory Classification map mode.
- **Verification & Fix Rules (`src/politics/territoryClassification.ts`):**
  - The audit measures straight-line distance from each full hex center or half-hex area centroid to its nearest eligible target. Claims completely covered by finer owners are excluded. The audit checks Civilized status for all domains before using same-realm Civilized areas to check Transitional neighbors. These are map conventions. The GM chooses when to apply the batch, including any downgrades.
  - **Standard / Dwarven / Elven domains (`RR` p. 338):** **all** territory pieces within `≤ 48 mi` of a Large Town/City (`≥ 625` urban families, `RR` p. 352) → `Civilized`; all within `≤ 72 mi` → `Borderlands`; otherwise `Outlands`. Landless domains (`0` pieces) are marked unverifiable and preserved unless Barbarian.
  - **Barbarian Clanholds (`RR` pp. 353–354):** always `Outlands`.
  - **Transitional / Semi-Barbarian domains (`RR` p. 354):** `Civilized` only when all pieces are within `≤ 24 mi` of a Large Town/City in the **same sovereign realm**; `Borderlands` within `≤ 48 mi` of a same-realm Large Town/City or same-realm Civilized domain; otherwise `Outlands`.
  - **Optional `RR` p. 340 advancement (off by default)** checks the alternatives in §3.4 and suggests the highest qualifying class for ordinary, Dwarven and Elven domains. Use total families and current morale, falling back to base morale when unset. Area uses effective 6-mile hexes. The friendly hub test requires an owned urban settlement (≥75 families) and a distinct same-realm Large Town/City. The audit is a GM tool. It does not automatically advance or demote domains on the monthly turn.
  - **Road access (`RR` pp. 340, 352)** requires an open path of at most 24 miles to a Small Town or larger (≥500 urban families). Both roads and trails count by GM ruling. Measure along the path from the town to the first entry into the domain, including through roads. Neither a settlement in the domain nor active markets are required. A road inside the town's own domain starts at zero miles. A corner touch alone gives no access.
  - **Map conventions** treat roads as two-way and crossings as junctions. Follow actual bends and prorate a GM distance override across its route. A hex road joins settlements in its cells at the respective cell centers. Use the finest direct owner along each section, including split claims. Ignore closed routes, rivers and sea lanes for this test.
- **Sea & Coastal Hex Classification (`JJ` p. 71):** water hexes (`terrain === 'water'`) derive from distance to claimed land shoreland: `≤ 6 mi` (`1` 6-mi hex) = shoreland class, `> 6` & `< 24 mi` (`2–3` hexes) = 1 step worse (floor `Unsettled`), `≥ 24 mi` (`4+` hexes) = `Unsettled`.
  - CampaignTool measures from the water center to the claimed shore polygon and adds half the shore piece’s hex width. This keeps the distance at the same point stable across viewing resolutions. Outlands water one step down is coastal Unsettled until the 24-mile cutoff.
- **Random Encounter Reference (`JJ` pp. 41–44, 71–73):** Territory Class map mode and the Hex Inspector surface the `1d20` land/sea encounter columns (navigable rivers count as `+ Road`; night shifts 1 column right), `1d20` monster rarity ranges, and stationary night-rest frequencies on land.

### 3.13 Settlement Markets, Trade Routes & Toggleable Dynamic Economy (`RR` pp. 41, 124, 346, 352, 365–366, 370–383, 458–459; `JJ` pp. 111–115, 200–203, 218–219 — Stages 13a–13c Implemented, GM-Ratified 2026-12-21, `agent-forum` #24–#25)
- **Pure ACKS II RAW Core (GM-Ratified Default: `dynamicMarketsEnabled = false`):**
  - **Market Class I–VI Reference (`RR` pp. 124, 352, 370–379, 383; `JJ` pp. 203, 218–219):** Equipment availability bands, baseline cargo (`30,000..150 st`), tolls (`0.2 / 0.1 / 0 cp/st`), tariffs (`20%` precious / `5%` common / `0%` grain), consignments, passengers, max monthly investment, dock moorage, guildhouse deposits, and Range of Trade (`24/48` to `168/480 mi`; printed Class III road range typo `"18 hexes"` fixed to exact `96 mi = 16` 6-mi hexes).
  - **29 Merchandise Categories (`RR` p. 374):** 19 Common and 10 Precious goods with exact base prices, price steps, containers, harvest cycles, daily base stones by Market Class, and Gems Class V–VI `|DM| ≥ 2` availability gating.
  - **Market Impact and Steady Trade Route** (`RR` pp. 41, 375). Round cargo divided by baseline cargo to the nearest even integer on ties. Step down a class for zero impact, with a minimum of 1 in Class VI. Apply the class cap before adding the Venturer bonus of `ceil(level/2)`. Overflow above 10 grants at most one class upgrade and costs 4 impact when an upgrade is possible.
  - **Seeded RAW DM Generation (`JJ` pp. 201–202; `RR` p. 380):** Deterministic `1d3 − 1d3` base roll + exact `29 × 20` Environmental matrix (Age, Water, Biome/Climate, Elevation; fractions truncated toward zero) + Domain Land Value (`3..9 gp`) picks rolled on `RR` p. 380 + Dwarf/Elf racial `±2` modifiers (`≥ 50%` majority), with non-destructive per-settlement overrides (`SettlementRecord.market.dmOverrides`).
  - **Guided campaign initialization (`JJ` pp. 201–203, Step 7).** Review active markets in descending class and urban population order, with stable IDs for exact ties. Step 7A uses seeded `1d3 − 1d3` rolls. Step 7B sums the selected age, any applicable water and biome/climate columns, and elevation, then truncates the base roll plus the sum toward zero. Uninitialized markets retain their prior environmental rounding convention for save compatibility. Step 7C uses the domain’s GM-selected land revenue (`3..9 gp`, initially suggested from the settlement hex); roll merchandise on `RR` p. 380 or select it to reflect the setting. Repeated picks stack as in the original generator. Step 7D suggests the existing majority-race adjustment and permits explicit GM selection. Step 7E previews the existing largest-first cascade over all valid mapped and automatic routes, with distance breaking partner-size ties.
  - **Commit semantics.** Save the reviewed seed and Step 7A–D inputs as optional `market.startingProfile` data. They remain fixed until revised or cleared. Derive Step 7E live, so changing trade routes never equalizes an already equalized baseline. Keep final commodity overrides and the dynamic-production toggle independent. Inactive settlements receive no committed profile.
  - **Trade Route Validation & RAW Equalization (`JJ` p. 203 — Stage 13b):** Mapped routes (`road`, `trail`, `river`, `sea`) with optional map waypoints, distance override, active/blockaded toggle, piracy/brigandage risk %, and customs union tariff override. Validated against `min(fromRange, toRange)` (the lower Road or Water range binds, and unfortified settlements below 75 urban families are inactive). RAW equalization processes markets largest-first outward to largest partner (ties closest), shifting the smaller market up to `2` steps closer (clamped at equality) and shifting equal-class markets `1` step each toward each other when `|diff| ≥ 2` (no crossing).
  - **Automatic land links (Stage 13b.1, map interpretation of `JJ` p. 203).** Use the shortest positive distance along open roads and trails within both active markets’ road ranges. Measure along bends, prorating mapped distance overrides. Crossings, road hex centers and settlements on the path are junctions. A settlement joins its road hex center at zero extra cost. Passing through a hamlet or another market does not reset range. An equally short or shorter mapped land route takes precedence. River and sea links must be mapped. RAW equalizes each unordered market pair once across all modes.
  - **Dynamic trade assumptions for automatic links.** A path containing a trail uses the trail rate. Combine independent risks once per distinct mapped road and use the smallest explicit capacity override along the path. Capacity applies per link, with no shared congestion model. Automatic customs use endpoint realms. Mapped routes retain their own settings. The isolated-market supply multiplier applies when there is no valid route, regardless of straight-line proximity.
  - **Monthly Market Price Rolls, War Vagaries & Merchant Trade Calculator (`RR` pp. 346, 372, 375–382; `JJ` pp. 111–115 — Stage 13c):** Seeded monthly `4d4 − 10` price rolls per settlement/commodity/month (`YYYY-MM`), applying Northern-Hemisphere seasonal Grain steps (`+1` Spring Mar–May, `−1` Autumn Sep–Nov), `JJ` pp. 111–115 War Vagaries (`Commerce Disrupted` `−1` class, `Commerce Improves` `+1` class, `War Profiteers` `+1` stacking price step, and custom GM steps), and opt-in `RR` p. 375 *Exhaustion of Arbitrage* (`20%/day` cumulative risk) & per-settlement *Price Reset*. The **Merchant Trade Calculator** evaluates origin/destination Market Impact, buy/travel/sell days, tolls, tariffs, hired carriage (`RR` p. 380 / Masschaele presets) vs. owned vehicles (including the corrected `7,000 st` Large River Barge per `RR` pp. 135, 153, 317), stabling/moorage, warehouse rent (`1 cp/st/mo`), Venturer Steady Trade Routes (`RR` p. 41), Ruler's Privilege (`RR` p. 372), Monopoly Charters (`RR` p. 346), Consigned Cargo (`RR` p. 382), Gems Cl. V–VI `|DM| ≥ 2` gating, and top arbitrage opportunities.
  - **Price Floor & Ceiling (GM Ruling 2026-12-21):** Pure RAW unclamped by default (`priceFloorPct: null`, `priceCeilingSteps: null`); GM may optionally enable a custom `%` price floor (e.g. `20%`) or `+steps` ceiling in Campaign Rules.
- **Optional C1028 Dynamic Layer (`dynamicMarketsEnabled: true`):**
  - **Sub-Module A Production-to-Market Bridge** requires both `dynamicMarketsEnabled` and `enableProductionBridge` (selecting Dynamic Production in Settings or on the map enables both).
    - Catchments use 6-mile centers and geography (inactive in Pure RAW mode; `Voronoi` or `Gravity` selectable in Dynamic). Clip each finer demographic profile (including each half) to overlapping 6-mile cells, subtracting the union of finer overrides (including explicit zeroes) from coarser profiles, and keeping fractional family counts through gravity allocation. A GM land value of zero suppresses land-value-scaled production. A lone market receives the same isolated import adjustment as any other market without a trading neighbor.
    - Active Tier 4 mines supply their linked settlement if it has urban families, even below `75`. Other mines use the nearest in-range market with `≥ 75` families (ties broken by larger urban population, then settlement ID). Human mining output uses the campaign `humanGrossMultiplier` (halved for seasonal work; seasonal rock salt still yields zero), defaulting to ACKS II `value_equiv` freight stones over legacy `BtA` `physical_bulk`, with coppice-aware charcoal wood draw and dedicated local `building_stone` quarry readout enabled by default.
    - Combines hinterland rural output, mines, urban artisan baseline, continuous Dwarf/Elf racial weights, and optional craft specialization tags into symmetric log-elasticity DMs (`β = 0.45`, `[−4, +4]` structural / `[−4, +6]` shock) + input-cost spillover (`tools`/`armor_weapons` ← `common_metal`, `clothing` ← `textiles`).
  - **Sub-Module B Dynamic Trade Flows (`enableDynamicTradeFlows`):** 12-month damped monotonic equilibrium solver (`κ = 0.40`, strictly mass-conserving across multi-route hubs) over active in-range trade routes using selectable freight presets (**ACKS II RAW `rr_20_5_1` default** per `RR` p. 380; Masschaele `8:4:1` road/river-anchored presets selectable), `RR` p. 372 import tariffs (`0%` grain, `5%` common, `20%` precious, `0%` same sovereign realm / customs union / Class VI), piracy/brigandage risk premiums, and multi-edge path competition (Munro 1999: sea piracy diverts high-value cargo onto safe overland/river routes).
  - **Sub-Module D Seasonal Harvests, Siege Carryover & Morale Disruption (`enableSeasonalShocks`, default `false` — Stage 13c):** Integrates seeded annual `2d6` harvest rolls (`0.50×` Catastrophic .. `1.30×` Bumper) with Campbell & Ó Gráda (2011) `5.0`-month default grain carryover (`(12×H + C_prev)/(12 + C_def)` at `ε_p = −0.73`), per-settlement siege/blockade stock drawdown (zeroing Sub-Module B trade inflows and scaling Grain `+3` Mo 1 → `+6` Mo 3 & Salt `+6` Mo 1 with optional `RR` pp. 365–366 `3,000 gp/level` smuggling relief), and `RR` pp. 350–351 domain/city morale supply disruption (`−2/−3/−4` → `−20%/−50%/−100%`) into the Stage 11/12 **Monthly Turn** workflow (auto-proposing Autumn harvest rolls and ticking timed blockade/vagary counters on `+1` month advance).
  - **Fiscal Independence (GM Ruling 2026-12-21):** Stage 13 never mutates Stage 10 domain urban trade ledgers (`enableFiscalMarketFeedback: false`).

---

## 4. Open / Unresolved Rule Questions

1. **Major-river growth-limit multiplier:** exact default multiplier value (configurable, currently `1.0`).
2. **Separate city morale score (Stage 11 — Implemented):** configurable threshold (`SimulationRulesConfig.independentCityMoraleMinFamilies`, default `2,500` urban families = Class III Small City; GM can adjust freely).
3. **Church share rounding convention:** currently GM-configurable (`round` default, `floor`, `ceil`).

*Resolved 2026-12-21 (see §3.13 & `docs/MARKETS_AND_DYNAMIC_TRADE.md` §6):* All 8 Stage 13 Market & Trade design dials ratified by GM — Pure ACKS II RAW is the default across Layer Mode (`dynamicMarketsEnabled: false`), Transport Costs (`rr_20_5_1`), Price Floor & Ceiling (`null` / `null`, unclamped), and Catchments (inactive in Pure RAW; `Voronoi`/`Gravity` selectable in Dynamic); ACKS II `value_equiv` freight weight preferred over legacy `BtA` `physical_bulk`; Dynamic DM bounds `[−4, +4]` (`β = 0.45`) / `[−4, +6]` shock ratified; Fiscal Ledger Feedback OFF (`enableFiscalMarketFeedback: false`); Local `building_stone` quarry pseudo-good ON (`enableBuildingStonePseudoGood: true`). All alternative options remain user-selectable in Campaign Rules.

*Resolved 2026-12-19 (see §3.8, §3.12 & `agent-forum` #23):* ACKS II 4-tier territory classification (`Civilized / Borderlands / Outlands / Unsettled`), `JJ` p. 71 sea hex shore-distance derivation, strict `RR` pp. 338, 353–354 audit with opt-in `RR` p. 340 advancement toggle, UI separation of legacy `HexRecord.civilized` (`Settled / Unsettled`) from encounter classifications, `RR` pp. 338–339 Minimum Stronghold Value fix (`Civilized 15,000 / Borderlands 22,500 / Outlands 30,000 gp`), and per-domain `assumeMinimumStrongholdBuilt` toggle (no extra `0.5%/mo` upkeep).

*Resolved 2026-11-29 (see §3.5 & `docs/HUMAN_MINING_AND_BERGRECHT.md` §8):* medieval human mining efficiency (`0.70×` Dwarf Gross → `FT_LR 9–17`, `Seas_LR 5–8`), toggleable Seasonal *Bergsmän* ag-cap slot (`1.0` default / `0.5`), split default *Bergrecht* charter tiers (T2 Iron/Copper/Stone, T3 Silver/Gold/Gems/Salt), selectable *Bergregal* royalty preset with inline UI descriptions (Saxon `10%+5%` default vs. Bohemian `12.5%+10%`), toggleable quarry transport friction in campaign map setup, woodland coppice cap (`100` FT / `200` Seasonal before Despoiling), and timeline-gated human hydraulic improvements (`+2 gp` FT / `+1 gp` Seasonal when water blast furnaces & stamp-mills are unlocked; Dwarves always have them up to `+4 gp`).

*Resolved 2026-11-27 (see §3):* full terrain × river land value table (including `scrubland`, `dense_forest`, `tundra`), Class III/IV cutoff (`2,500`), `personsPerFamily` (`5`), C1028 growth limits (`340/700/1,400`), major-river scaling form (multiplier), separate city morale score concept, non-stacking `+0.5 gp` urban racial trade bonus (`JJ` p. 404 `5%` non-human cut-off OR elven/dwarven settlement), serf-equivalent vs. freeholder-equivalent fiscal accounting, church-family freeholder secular revenue vs. separate church-estate landlord readout vs. pooled serfdom morale, `JJ` p. 406 Income for XP Purposes, miner non-serf status, settlement Customize overrides.

