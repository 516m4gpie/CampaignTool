# C1028 Stage 13 Design Specification: ACKS II RAW Markets Core + Toggleable Dynamic Supply-Demand & Production-to-Market Layer

**Status:** **GM-Ratified (2026-12-21)** — Stages 13a & 13b Implemented (`schemaVersion: 11`); Stage 13c Planned.  
**Target Ruleset:** ACKS II (*Revised Rulebook* `RR`, *Judge's Journal* `JJ`, *By This Axe* `BtA`, 2nd Printing Nov 2025) + C1028 (`RULES.md` §1, §3.1–§3.13; Stage 9 `src/simulation/miningTypes.ts`).  
**Forum Trail:** `agent-forum` [#14](https://github.com/516m4gpie/CampaignTool/issues/14) (Macris App. E axioms), [#24](https://github.com/516m4gpie/CampaignTool/issues/24) (verified ACKS II Stage 13 RAW rules), [#25](https://github.com/516m4gpie/CampaignTool/issues/25) (Stage 13 design & implementation trail).  
**Provenance Legend:** `[ACKS II Verified]` (cited PDF/page) | `[Historical Anchor]` (economic-history scholarship) | `[Design Bridge]` (unit/parameter translation) | `[GM Ratified]` (confirmed 2026-12-21).

---

## 1. Design Brief & Scope

CampaignTool already models multiscale hex terrain and hydrography (`HexRecord`), demographics (`340/700/1,400`), Stage 9 mines and quarries (`11` deposits × `4` labor regimes), settlements and Market Classes (`I–VI`), domain fiscal ledgers, and monthly morale/population turns. Pure ACKS II RAW generates static Market Demand Modifiers (`JJ` pp. 201–203) decoupled from the map's actual farmland, forests, coastlines, mines, and wars.

**Core Design Goals:**
1. **Strict Toggleable Architecture:** Pure ACKS II RAW Markets & Trade sits as the immutable **Core Layer**; the C1028 Dynamic Supply-Demand & Production-to-Market Layer toggles **on/off per campaign**, with granular sub-module toggles and non-destructive per-settlement overrides.
2. **Map-Driven Fidelity, Zero Double-Counting:** Reuses existing `HexRecord`, `SettlementRecord`, and `MineRecord` entities directly. Never alters Stage 8/9/10/11 domain fiscal ledgers (`urban trade 1.0/1.5/2.0/2.5 gp/fam/mo`, non-stacking `+0.5 gp` racial bonus, `0.17/0.31/0.64` monopoly charters, Transitional `≤ 1.0 gp/fam` cap) unless an explicit opt-in hook (Sub-Module E) is enabled.
3. **Playable & Inspectable:** Every calculated DM, flow, transport wedge, and price step exposes its full formula breakdown, elasticity, caps/floors, and deterministic seed.

---

## 2. Verified ACKS II Baseline & RAW-to-C1028 Gaps (`agent-forum` #14, #24)

- **Macris Macro Reconciliation (`JJ` pp. 433–441):** `[ACKS II Verified]` Aurëpos totals `10,136,511` peasant families (`8,874,962` farming, `978,024` mining, `282,524` lumberjacking) vs. `1,137,882` urban families (**`8.91:1` peasant:urban; `~7.80:1` farming:urban**). Average peasant output is `16.25` (micro) vs. `16.27 gp/mo` (macro), leaving `4.25 gp/mo` subsistence (`2.65 gp/mo` food = `4.015M kcal/yr`).
- **Wholesale Flow Calibration (`RR` p. 374):** `[ACKS II Verified]` Class I (`20,000` urban fam) daily base stones sum to `9,625 st/day` Common (`0.0253 st/good/fam/day`, avg `1.03 gp/st`), `147.25 st/day` Precious (`0.00074 st/good/fam/day`, avg `134.8 gp/st`), and `9,772.25 st/day` Combined (`0.01685 st/good/fam/day`, avg `3.04 gp/st`).
- **Consumption Ratio Bridge:** `[Design Bridge]` `1,000` urban families eating `60%` of `4.015M kcal/yr` in grain consume `~16.7 st/fam/mo` (`2.0 gp/fam/mo` @ `0.12 gp/st`). In `RR` p. 374, Class III/IV `BaseStones(Grain) × 30` equals **`1.8–2.0 st/urban fam/mo`** — roughly **`10%` of monthly consumption per `MarketImpact = 1`** (so `MaxImpact = 10` equals ~`100%` of monthly urban grain demand).

| ACKS II RAW Gap / Discrepancy | Citation | Proposed Stage 13 Resolution |
|---|---|---|
| **Class III/IV cutoff** | `RR` pp. 370–371 prose `1,750` vs. all tables `2,500` `[ACKS II Verified]` | Keep `2,500` (`RULES.md` §3.1) + per-settlement override. |
| **Barge capacity typo** | `RR` p. 377 prints gp costs (`9k/180k st`) vs. pp. 135, 153, 317 **`7,000 / 135,000 st`** `[ACKS II Verified]` | Use `7,000 / 135,000 st` for freight capacity. |
| **Class III road range typo** | `JJ` p. 203 prints `"96 miles (18 hexes)"` `[ACKS II Verified]` | Use `16` 6-mi hexes (`96 / 6 = 16`). |
| **No price floor / DM clamp / drift** | `RR` p. 375; `JJ` pp. 201–203 `[ACKS II Verified]` | At `−10..−13` steps, **all 29 goods hit `≤ 0 gp/st`** (e.g. Salt `−0.11`, Gems `−2,250`). Add configurable **Price Floor** even in Core RAW mode. |
| **Raw metal `gp/lb` vs. trade-stone `gp/st`** | `BtA` p. 213 (`Fe 0.45`, `Cu 1.0`, `Ag 10`, `Au 100 gp/lb`) vs. `RR` p. 374 (`Common metal 2 gp/st`, `Precious 100 gp/st`) `[ACKS II Verified]` | Dual-column conversion: **Value-Equivalent Trade Stones** (`S/D` & `DM`) + optional **Physical Transport Stones** (freight). See §4.2 A3. |
| **Classical vs. Medieval transport ratio** | `RR` p. 380 `1.25 cp/st` per `24 / 96 / 480 mi` (**`20 : 5 : 1`**) `[ACKS II Verified]` | Selectable preset alongside Masschaele (1993) medieval **`8 : 4 : 1`**. |
| **Static DM equalization ignores costs** | `JJ` p. 203 shifts smaller market `2` steps regardless of distance/bulk/blockade `[ACKS II Verified]` | Sub-Module B replaces static shifts with freight-, tariff-, risk-, and capacity-bounded flows. |
| **Steady trade route overflow** | `RR` p. 41 (`+⌈lvl/2⌉`, `"−4 impact, +1 class"`) vs. p. 375 omission `[ACKS II Verified]` | Implement p. 41 complete rule in Core RAW mode. |

---

## 3. Historical & Institutional Anchors

| Anchor | Scholarship / Empirical Finding | Role in Stage 13 |
|---|---|---|
| **Inland vs. Water Freight Ratio** | `[Historical Anchor]` **Masschaele (1993)**, *Econ. Hist. Rev.* (14th-c. English wheat carriage): cost ratio **`8 : 4 : 1`** (road : river : sea), vs. `RR` p. 380 `20 : 5 : 1`. | Selectable `transportCostPreset` (`rr_20_5_1`, `masschaele_road_anchor_8_4_1`, `masschaele_river_anchor_8_4_1`). |
| **Land vs. Sea Route Competition** | `[Historical Anchor]` **Munro (1999)** (*MPRA 10924*): Antwerp–Venice overland+river distance ≈ `20%` of sea distance; war/piracy shifted high-value textiles onto overland routes. | Multi-edge path selection chooses `min(freight + tariff + risk)` per commodity; piracy/war redirects metals & textiles overland (§7.3). |
| **Grain Demand Elasticity & Carryover** | `[Historical Anchor]` **Campbell & Ó Gráda (2011)** (*JEH*, Clark prices + Campbell manor yields, 1268–1480): medieval English wheat **`ε_p = −0.55` (gross)** to **`−0.73` (net)** (early modern King–Davenant `−0.35..−0.40`; income elasticity `0.5–0.7`); ~`5` months typical good-harvest carryover (matching `RR` p. 374's `6`-mo annual harvest stock). | Calibrates staple elasticity & carryover smoothing across harvest shocks and multi-year famines (§7.4). |
| **Bulk vs. Luxury Clearing & Embargoes** | `[Historical Anchor]` **Spufford (*Money and Its Use*, 1988; *Power and Profit*, 2002)**; Bruges/Hanseatic markets: bulk staples clear by water/short road; high-value manufactures & luxuries clear long overland/sea corridors. | Emerges organically from `RR` freight + `RR` p. 372 tariffs (`0%` grain, `5%` common, `20%` precious) + edge risk. |

---

## 4. Core RAW Layer & Optional C1028 Sub-Modules

### 4.1 Core Layer — Pure ACKS II RAW Markets & Trade (Always On; `dynamicMarketsEnabled = false`)
- **Market Classes I–VI (`RR` pp. 124, 352, 370–374; `JJ` pp. 200, 203, 218–219; `RULES.md` §3.1):** Equipment availability (`≤1..10,000+ gp`), baseline cargo (`30,000..150 st`), tolls (`0.2/0.1/0 cp/st`), tariffs (`20%` precious, `5%` common, `0%` grain; Ruler's Privilege `0`), consignments, passengers, dock moorage, guildhouse deposits, and Range of Trade (`24/48` to `168/480 mi`, with Class III road range fixed to `16` hexes).
- **29 Merchandise Categories (`RR` p. 374):** Exact base prices, price steps, and daily base stones/class.
- **Static DM Generation (`JJ` pp. 201–203):** `1d3−1d3` base + 20-column Environmental matrix (drop fractions toward zero) + Domain LV (`3..9 gp`) + Dwarf/Elf racial DMs + Trade Route Equalization (`2` toward larger; `1` each if equal).
- **Monthly Market Price (`RR` pp. 375–376):**
  $$P_{\text{market}} = \operatorname{clamp}\!\big(\text{BasePrice} + (\text{roll}_{4d4-10} + \text{DM} + \text{classStep} + \text{grainSeason} + \text{steadyRoute} + \text{vagaries}) \times \text{PriceStep},\; P_{\min},\; P_{\max}\big)$$
  - `classStep`: `+1` (I–II), `0` (III–IV), `−1` (V–VI). `grainSeason`: `+1` spring, `−1` autumn (Grain & vegetables only).
  - **Software Safeguard `[Proposed Homebrew]`:** Default `PriceFloor = max(PriceStep, 0.20 × BasePrice)` (prevents negative prices) and `PriceCeiling = BasePrice + 10 × PriceStep` (`null` selectable for strict tabletop parity).
- **Fiscal Independence:** Core RAW market simulation never mutates Stage 10 domain urban trade revenue (`1.0 / 1.5 / 2.0 / 2.5 gp/fam/mo`).

---

### 4.2 Sub-Module A — Production-to-Market Bridge (`enableProductionBridge`)

#### A1. Reference Urban Monthly Demand (`d_g`, st / urban family / month) `[Design Bridge]`
Anchored continuously to the mean of **`RR` p. 374 Class III (`3,750` fam) and Class IV (`1,000` fam)** `BaseStones × 30 / AnchorFam`, eliminating step-cliffs at class boundaries (`249→250`, `2,499→2,500`).

| Common Good | Base / Step (`gp/st`) | `d_g` (`st/uf/mo`) | `ε_p` | Stock (mo) | Common / Precious Good | Base / Step (`gp/st`) | `d_g` (`st/uf/mo`) | `ε_p` | Stock (mo) |
|---|---:|---:|---:|---:|---|---:|---:|---:|---:|
| Grain & veg | `0.12 / 0.01` | `1.900` | `-0.73` | `5.0` | Botanicals | `15.0 / 1.50` | `0.070` | `-1.40` | `3.0` |
| Salt | `0.15 / 0.02` | `0.950` | `-0.55` | `1.0` | Clothing | `15.0 / 1.50` | `0.070` | `-1.20` | `1.0` |
| Beer & ale | `0.15 / 0.02` | `0.950` | `-1.00` | `1.0` | Tools | `15.0 / 1.50` | `0.070` | `-1.00` | `1.0` |
| Pottery | `0.15 / 0.02` | `0.950` | `-1.10` | `1.0` | Armor & wpn | `22.0 / 2.20` | `0.070` | `-1.10` | `1.0` |
| Common wood | `0.17 / 0.02` | `0.950` | `-0.85` | `1.0` | Monster parts | `60.0 / 6.00` | `0.031` | `-1.60` | `1.0` |
| Wine & spirits | `0.19 / 0.02` | `0.950` | `-1.15` | `6.0` | Ivory | `100 / 10.0` | `0.027` | `-1.70` | `1.0` |
| Oils & sauces | `0.30 / 0.03` | `0.465` | `-0.95` | `6.0` | Rare furs | `100 / 10.0` | `0.027` | `-1.60` | `6.0` |
| Preserved fish | `0.45 / 0.04` | `0.465` | `-0.90` | `3.0` | Spices | `100 / 10.0` | `0.027` | `-1.50` | `6.0` |
| Preserved meat | `1.00 / 0.10` | `0.465` | `-1.05` | `3.0` | Fine porcelain | `100 / 10.0` | `0.027` | `-1.60` | `1.0` |
| Glassware | `1.50 / 0.15` | `0.240` | `-1.40` | `1.0` | Precious metals | `100 / 10.0` | `0.027` | `-1.20` | `1.0` |
| Rare wood | `2.00 / 0.20` | `0.155` | `-1.40` | `1.0` | Silk | `333 / 33.0` | `0.007` | `-1.70` | `1.0` |
| Common metal | `2.00 / 0.20` | `0.155` | `-0.90` | `1.0` | Rare books/art | `333 / 33.0` | `0.007` | `-1.80` | `1.0` |
| Common furs | `4.50 / 0.45` | `0.093` | `-1.30` | `6.0` | Semipr. stones | `1,000 / 100` | `0.0019` | `-1.80` | `1.0` |
| Textiles | `7.50 / 0.75` | `0.093` | `-1.20` | `1.0` | Gems | `7,500 / 750` | `0.00027` | `-2.00` | `1.0` |
| Dye & pigment | `10.0 / 1.00` | `0.070` | `-1.50` | `3.0` | *(Pseudo-good)* Building Stone | `0.015 / —` | *(local)* | `—` | `—` |

#### A2. Rural Hinterland Production (`HexRecord` → Commodity Supply) `[Design Bridge]` + `[Proposed Homebrew]`
- **Catchment Assignment (Zero Double-Counting):** Each canonical 6-mile hex's rural farming families (`N_rural,h`, excluding Stage 9 miners and urban `SettlementRecord` families) assign `100%` of their market surplus to the **nearest market settlement (`≥ 75` urban fam) within its Range of Trade** (`Voronoi` default; optional `Gravity` split proportional to `N_urban / d²`, strictly normalized to `1.0`). Unclaimed or out-of-range hexes consume locally.
- **Balanced-County Calibration (`8.0` rural farming fam : `1` urban fam, `50% farmland / 20% plains / 20% forest / 10% hills` at `LV = 6` ⇒ `S/D = 1.00`, `DM = 0`):**
  - Base monthly surplus per rural family (`r_base`, `st/fam/mo` at terrain mult `1.0`, `LV 6`): `grain 0.22093`, `beer 0.06220`, `wine 0.15833`, `oils 0.07648`, `meat 0.05382`, `textiles 0.00766`, `common_wood 0.14660`, `rare_wood 0.04471`, `common_furs 0.01788`, `fish 0.17173`, `botanicals 0.01125`, `dye 0.00748`.
  - **Land Value Scaling (`JJ` p. 201):** Agricultural goods (`grain, beer, wine, oils, meat, textiles, dye`) multiply by `effectiveLV / 6.0` (`LV 3 → 0.50×`, `LV 9 → 1.50×`). Non-agricultural goods (`wood, furs, botanicals`) do not scale with LV.
  - **Terrain Multipliers (matching `HexData.TerrainType`):**
    - `farmland`: grain `1.45`, beer `1.2`, wine `0.9`, oils `0.9`, meat `1.0`, textiles `0.9`, wood `0.3`, rare_wood `0`, furs `0.2`, fish `0.2`, bot `0.4`, dye `0.8`.
    - `plains`: grain `1.05`, beer `1.0`, wine `0.5`, oils `0.6`, meat `1.4`, textiles `1.3`, wood `0.3`, rare_wood `0`, furs `0.5`, fish `0.2`, bot `0.6`, dye `0.7`.
    - `scrubland`: grain `0.55`, beer `0.6`, wine `1.1`, oils `1.5`, meat `1.1`, textiles `1.1`, wood `0.4`, rare_wood `0`, furs `0.6`, fish `0.1`, bot `0.9`, dye `0.9`.
    - `forest`: grain `0.45`, beer `0.8`, wine `0.3`, oils `0.4`, meat `0.9`, textiles `0.4`, wood `2.6`, rare_wood `1.8`, furs `1.8`, fish `0.3`, bot `1.4`, dye `0.7`.
    - `dense_forest`: grain `0.25`, beer `0.6`, wine `0.1`, oils `0.2`, meat `0.8`, textiles `0.2`, wood `3.4`, rare_wood `2.8`, furs `2.6`, fish `0.3`, bot `1.8`, dye `0.5` *(+ `rare_furs 1.5×`)*.
    - `jungle`: grain `0.35`, beer `0.3`, wine `0.1`, oils `0.5`, meat `0.7`, textiles `0.2`, wood `2.8`, rare_wood `3.2`, furs `1.2`, fish `0.4`, bot `2.8`, dye `1.6` *(+ `spices 1.2×`, `ivory 1.0×`)*.
    - `hills`: grain `0.50`, beer `0.9`, wine `1.4`, oils `1.1`, meat `1.2`, textiles `1.2`, wood `0.8`, rare_wood `0.3`, furs `0.9`, fish `0.2`, bot `1.0`, dye `0.8`.
    - `mountains`: grain `0.20`, beer `0.6`, wine `0.2`, oils `0.2`, meat `0.9`, textiles `0.7`, wood `0.9`, rare_wood `0.4`, furs `1.8`, fish `0.1`, bot `1.1`, dye `0.4` *(+ `rare_furs 1.8×`)*.
    - `marsh`: grain `0.35`, beer `0.5`, wine `0.1`, oils `0.3`, meat `0.7`, textiles `0.4`, wood `0.8`, rare_wood `0.3`, furs `1.4`, fish `2.0`, bot `1.8`, dye `0.9`.
    - `desert`: grain `0.15`, beer `0.2`, wine `0.2`, oils `0.4`, meat `0.6`, textiles `0.6`, wood `0.1`, rare_wood `0`, furs `0.2`, fish `0`, bot `0.5`, dye `0.8` *(+ `salt 1.5×`, `spices 0.6×`)*.
    - `tundra`: grain `0.05`, beer `0.2`, wine `0`, oils `0.1`, meat `0.8`, textiles `0.3`, wood `0.3`, rare_wood `0`, furs `2.8`, fish `0.8`, bot `0.4`, dye `0.2` *(+ `rare_furs 2.4×`)*.
    - `wasteland`: grain `0.05`, beer `0.1`, wine `0`, oils `0`, meat `0.2`, textiles `0.1`, wood `0.1`, rare_wood `0`, furs `0.3`, fish `0`, bot `0.2`, dye `0.1`. `water`: `0`.
  - **Hydrography Flag Adders:** Per rural family/mo: `hasRiver` `+0.05` grain, `+0.05` fish; `hasMaritimeAccess` `+0.14` fish, `+0.18` salt. At settlement port level: `hasRiver` `+0.30 × D_fish`; `hasMaritimeAccess` `+0.60 × D_fish`, `+0.45 × D_salt`.

#### A3. Stage 9 Mine & Quarry Output Bridge (`miningTypes.ts` → `RR` p. 374) `[Design Bridge]`
**Dual-Column Conversion (100% Value-Conserved):**
1. **`Value-Equivalent Trade Stones` (`marketSupplySt = grossOutputGp / rrBasePricePerSt`)** feeds market `S/D` and `DM`.
2. **`Physical Transport Stones` (`cargoWeightSt = actualLb / 10`)** governs freight/ship tonnage when `freightWeightMode = 'physical_bulk'`.
3. **Labor Regime Multipliers (`miningTypes.ts`):** `dwarf_bta = 1.00×`, `human_full_time = 0.70×`, `human_seasonal = 0.35×` (`0` for `rock_salt`), `work_gang = 1.00×` (`2.5` FT adult consumer-equivalents).

| Deposit (`miningTypes.ts`) | Dwarf Gross (`gp/fam/mo`) | `RR` p. 374 Good(s) | Dwarf ValEq (`st/fam/mo`) | Human FT ValEq (`st/fam/mo`) | Human Seas ValEq (`st/fam/mo`) | Dwarf Phys (`st/fam/mo`) | ValEq / Phys |
|---|---:|---|---:|---:|---:|---:|---:|
| `stone_std` | `23.8333` | *`building_stone`* (local)* | `1,588.89` | `1,112.22` | `556.11` | `1,583.33` | `1.00×` |
| `stone_prized` | `25.0833` | *`building_stone`* (local)* | `1,592.59` | `1,114.81` | `557.41` | `1,583.33` | `1.01×` |
| `copper` | `23.3333` | `common_metal` (`2 gp`) | `11.6667` | `8.1667` | `4.0833` | `2.3333` | `5.00×` |
| `iron` | `28.1250` | `common_metal` (`2 gp`) | `14.0625` | `9.8438` | `4.9219` | `6.2500` | `2.25×` |
| `silver_lead` *(Ag `2/3`)* | `16.6667` | `precious_metals` (`100 gp`) | `0.1667` | `0.1167` | `0.0583` | `0.1667` | **`1.00×`** |
| `silver_lead` *(Pb `1/3`)* | `8.3333` | `common_metal` (`2 gp`) | `4.1667` | `2.9167` | `1.4583` | `66.67` | `0.063×` |
| `ornamental` | `25.0000` | `semipr_stones` (`1,000 gp`) | `0.0250` | `0.0175` | `0.0087` | `0.0000441` | `567×` |
| `electrum` | `26.5625` | `precious_metals` (`100 gp`) | `0.2656` | `0.1859` | `0.0930` | `0.0531` | `5.00×` |
| `gold` | `27.5000` | `precious_metals` (`100 gp`) | `0.2750` | `0.1925` | `0.0963` | `0.0275` | `10.00×` |
| `gem_semi` | `27.5000` | `semipr_stones` (`1,000 gp`) | `0.0275` | `0.0192` | `0.0096` | `0.0000152` | `1,814×` |
| `rock_salt` | `27.5000` | `salt` (`0.15 gp`) | `183.3333` | `128.3333` | `0.0000` | `183.3333` | **`1.00×`** |
| `brilliant` | `33.7500` | `gems` (`7,500 gp`) | `0.0045` | `0.0031` | `0.0016` | `0.0000055` | `816×` |

- **Quarry Stone (`stone_std`, `stone_prized`):** Excluded from the 29 merchant goods; routed to a dedicated local pseudo-good `building_stone` (`0.015 / 0.01575 gp/st`) offsetting Stronghold/Cathedral construction within `24 mi` or river/coast (matching Stage 9's `enableQuarryTransportFriction`).
- **Full-Time Miner Consumption:** Adds `+0.60 × d_g` per FT miner family (`2.5×` per `work_gang`) for `{grain, salt, beer, meat, fish, clothing, tools, pottery}` (`human_seasonal` excluded — food self-sufficient per Stage 9).
- **Coppice-Aware Charcoal Draw (Stage 9 `woodlandSustainableCap = 100` FT):** Smelted deposits (`copper, iron, silver_lead, electrum`) draw `0.6 st/mo` `common_wood` per FT-equiv inside sustained woodland coppice (`≤ forestHexes × woodlandSustainableCap`), and **`4.0 st/mo`** per excess/unforested FT-equiv.

#### A4. Urban Artisans, Ambient Imports, Racial Mix & Craft Specialization `[Proposed Homebrew]`
- **Local Urban Artisan Baseline:** Supplies `pottery 1.00`, `clothing 1.00`, `tools 1.00`, `armor_weapons 1.00`, `glassware 0.95`, `rare_books 0.80`, `beer 0.45`, `textiles 0.40`, `dye 0.35`, `botanicals 0.10`, `rare_wood 0.10` (`× D_g`).
- **Ambient Regional Supply (Non-Autarky Calibration):** Minerals/exotic imports (`salt, common_metal, precious_metals, semipr_stones, gems, monster_parts, ivory, rare_furs, spices, porcelain, silk`) start at `0.85–0.90 × D_g` (`× 0.70` if isolated with no trade edges), preventing artificial `+4` saturation on un-mined towns while letting local mines/ports drive strong `−2..−4` export DMs.
- **Racial Mix (`JJ` p. 202 harmony):** Continuously weighted by settlement `RaceComposition` (`w_dwarf`, `w_elf`): Dwarf adds `+0.55× D` supply to `{common_metal, tools, armor_weapons, beer, precious_metals}` & `×1.45` demand to `{grain, common_wood, rare_wood, oils, common_furs}`; Elf adds `+0.65× D` supply to `{botanicals, common_wood, dye, clothing, glassware, porcelain, textiles}` & `×1.45` demand to `{grain, salt, silk, rare_books, semipr_stones, gems}`.
- **Optional Craft Specialization Tags:** Selectable per settlement (`cloth_town`, `ironworks_armory`, `glass_porcelain`, `timber_shipyard`, `brewing_vintner`, `university_scriptorium`, `custom`).

---

### 4.3 Sub-Module B — Transport-Cost-Bounded Trade & Arbitrage (`enableDynamicTradeFlows`)
- **Edge Freight Cost Presets (`gp / st / mi`):**
  - `rr_20_5_1` (`[ACKS II Verified]` `RR` p. 380): Road `0.0125/24`, River `0.0125/96`, Sea `0.0125/480`.
  - `masschaele_road_anchor_8_4_1` (**Recommended medieval default** `[Historical Anchor]` + `[Design Bridge]`): Road `0.0125/24`, River `0.0125/48`, Sea `0.0125/192`.
  - `masschaele_river_anchor_8_4_1` (`[Historical Anchor]` + `[Design Bridge]`): Road `0.0125/48`, River `0.0125/96`, Sea `0.0125/384`.
- **Effective Arbitrage Margin (`gp/st`):**
  $$\text{Margin}(i \to j, g) = P_{j,g} - P_{i,g} - \text{Freight}(e, g) - \text{Tariff}(j, g) - \text{RiskPct}(e) \cdot P_{i,g}$$
  - `Tariff(j, g)`: `0%` Grain, `5% × BasePrice` Common, `20% × BasePrice` Precious (`0` inside same sovereign realm if customs union/Ruler's Privilege applies; `RR` p. 372).
- **Damped Monthly Flow Update (Guaranteed Monotonic, Zero Oscillation):**
  $$\text{TargetDelta} = \min\!\big(\text{Cap}_e - F,\; 0.5(S_i - D_i) + 0.5(D_j - S_j) - F\big), \quad F(t) = \operatorname{clamp}\!\big(F(t-1) + \kappa \cdot \text{TargetDelta},\; 0,\; \text{Cap}_e\big)$$
  with damping `κ = 0.40` (decays by `0.5 × κ × F` when margin falls below `−0.5 × PriceStep`).

---

### 4.4 Sub-Module C — Supply-Demand → DM & Price Elasticity Engine
- **Symmetric Log-Elasticity Formula:**
  $$r = \operatorname{clamp}\!\left(\frac{S_{\text{eff}}}{D_{\text{eff}}},\; 0.15,\; 6.00\right), \qquad \text{DM} = \operatorname{clamp}\!\left(\operatorname{round}\!\left(\frac{\beta \ln r}{\varepsilon_p \ln 1.10}\right),\; \text{dmMin},\; \text{dmMax}\right)$$
  *(If `D_eff === 0`, return `DM = 0` — never `NaN`.)*
  - **Structural Regional Mode:** `β = 0.45`, clamp **`[−4, +4]`**.
  - **Acute Shock Mode (harvest failure, siege, embargo):** `β = 1.00`, clamp **`[−4, +6]`**.
- **Input-Cost Spillover `[Proposed Homebrew]`:** `tools` & `armor_weapons` inherit `round(0.35 × DM_common_metal)`; `clothing` inherits `round(0.35 × DM_textiles)` (clamped to `[dmMin, dmMax]`).

---

### 4.5 Sub-Module D — Seasonal Cycles, Harvest Shocks & Disruptions (`enableSeasonalShocks`)
- **Carryover Stock Ledger:** Tracks `stockMonths[i, g]` (Grain `5.0 mo`, Wine/Oils/Furs/Spices `6.0 mo`, Fish/Meat/Dye/Botanicals `3.0 mo`, Manufactures `1.0 mo`).
- **Annual Harvest Roll (`2d6`, seeded deterministic):** `2`: `0.50×` (Catastrophic), `3`: `0.65×` (Severe), `4–5`: `0.80×` (Poor), `6`: `0.90×` (Below avg), `7–8`: `1.00×` (Normal), `9–10`: `1.15×` (Good), `11–12`: `1.30×` (Bumper). Available annual grain ratio = `(12 × H + Carryover_prev) / 17.0`; ending carryover = `max(0, 12 × H + Carryover_prev − 12.0)`.
- **Warfare, Blockade, Piracy & Banditry (`RR` pp. 350–351, 458–459; `JJ` pp. 111–115):**
  - Morale `−2 / −3 / −4` reduces rural & artisan supply by `−20% / −50% / −100%`.
  - Active **Blockade/Siege** zeroes edge inflows (except smuggling `3,000 gp/level`, `RR` pp. 365–366), drawing `stockMonths` down toward `0` and driving Grain/Salt DM to `+6`.
  - **War Vagaries (`JJ` pp. 111–115):** `Commerce Disrupted` (`−1` class, `1d6 mo`), `War Profiteers` (`+1` price step, stacking), `Brigandage/Piracy` (`+15%..+30%` edge `riskPct`, diverting cargo onto safer paths).

---

### 4.6 Sub-Module E — Optional Domain Fiscal Feedback (`enableFiscalMarketFeedback`, default `false`)
Converts persistent 3-month rolling average export surplus/shortage or active blockade into a bounded `±0.25–0.50 gp/urban fam/mo` domain trade adjustment (or GM-approved line item), strictly honoring the Transitional `≤ 1.0 gp/fam` trade cap (`RULES.md` §3.9).

---

## 5. Verified Numerical Benchmarks (Python-Verified)

### 5.1 Representative Settlement Equilibria (`β = 0.45`, `[−4, +4]`)
| Scenario | Urban / Rural / FT Miners | Key Export DMs (`S/D`) | Balanced (`0`) | Key Deficit / Strain DMs (`S/D`) |
|---|---|---|---|---|
| **TC1 Balanced County (Cl.IV)** | `1,000 / 8,000 / 0` (`LV 6`) | *(none)* | Grain, Beer, Pottery, Wood, Wine, Oils, Meat, Textiles, Clothing, Tools, Armor | Fish `+2` (`0.65`), Salt `+1`, Metal `+1`, Spices `+1` |
| **TC2 *Freie Bergstadt* (Cl.IV)** | `500 / 2,600 / 300` (`150 Fe + 150 Ag/Pb`, 2 forest hex) | Common metal **`−4`** (`25.6×`), Precious **`−3`** (`2.20×`), Armor **`−1`** *(spillover)* | Tools `0`, Rare lux `0` | Grain/Salt/Wine/Oils/Fish/Meat **`+4`**, Beer `+3`, Wood **`+1`** (`0.84`, 100 excess smelters) |
| **TC3 Coastal Cloth Port (Cl.II)** | `6,000 / 28,000 / 0` (coast+river, cloth craft) | Clothing **`−4`** (`1.90×`), Textiles **`−3`** (`1.93×`), Salt **`−3`** (`1.43×`), Fish **`−3`** (`1.76×`) | Pottery, Tools, Armor | Common wood **`+4`** (`0.45`), Oils `+2`, Grain/Wine/Meat/Metal `+1` |
| **TC4 Dwarven Vault (Cl.IV)** | `500 / 200 / 400` (`200 Fe + 200 Au`, 0 forest) | Common metal **`−4`** (`37.7×`), Precious **`−4`** (`5.52×`), Armor **`−3`**, Tools **`−2`** | Rare lux `0` | Grain/Wood/Salt/Wine/Oils/Fish/Meat **`+4`**, Textiles/Clothing `+3` |

### 5.2 Transport Arbitrage & War Diversion (`κ = 0.40`)
- **4-Step (`40%`) Grain Breakeven Distance (Road / River / Sea):** `RR` `20:5:1` = `77 / 307 / 1,536 mi` · `Masschaele A` (`8:4:1`, road anchor) = `77 / 154 / 614 mi` · `Masschaele C` (`8:4:1`, river anchor) = `154 / 307 / 1,229 mi`.
- **12-Month Convergence (Zero Oscillation):** Plain→Bergstadt Grain (`96 mi` River) converges monotonically `1,800 → 4,490 st/mo` (`DM −4/+4 → −1/+3`); `144 mi` Road halts cleanly at `1,800 st/mo` (`margin −0.005`). Bergstadt→Port Common Metal (`96 mi` Road) converges `480 → 1,197 st/mo` (`DM −4/+4 → −4/−1`).
- **Munro (1999) Antwerp–Venice Diversion (`2,400 mi` Sea vs. `400 mi` Road + `140 mi` River, `Masschaele A`, `DM −2→+2`):** Under peacetime, Common metal (`+0.50` vs `+0.42`) and Textiles (`+2.29` vs `+2.26`) ship by **Sea**, while Armor (`+7.10`) and Spices (`+18.16`) take **Land**; under `30%` sea piracy, Common metal and Textiles cleanly divert **overland** (`+0.06` vs `+0.42`, `+0.67` vs `+2.26`), while Grain/Wine remain localized.

### 5.3 Harvest Shocks & Siege (`5.0 mo` carryover, `ε_p = −0.73` net)
- `0.50×` Catastrophic harvest → `r = 0.647`, `+81.5%` price (`DM +6`), `0.0 mo` carryover (Year 2 normal still `+61.1%`).
- `0.65×` Severe famine → `r = 0.753`, `+47.5%` (`DM +5`), `0.8 mo` carryover.
- `0.80×` Poor / `1.30×` Bumper → `+23.2%` (`+2`) / `−23.1%` (`−2`).
- **2-Year Great Famine (`0.60× → 0.55×`):** Year 2 `r = 0.400`, `3.51×` (`+251%`, capped `DM +6`).
- **Siege/Blockade:** Grain hits `DM +3` (Mo 1) → `+6` (Mo 3); Salt hits `+6` by Mo 1.

---

## 6. Ratified `MarketRulesConfig` & GM Adjudications (2026-12-21)

### Ratified `MarketRulesConfig` Defaults
`dynamicMarketsEnabled` (`false` — Pure RAW default), `enableProductionBridge` (`true` when Dynamic ON), `enableDynamicTradeFlows` (`true` when Dynamic ON), `enableSeasonalShocks` (`false` — Stage 13c), `enableFiscalMarketFeedback` (`false`), `transportCostPreset` (`'rr_20_5_1'` default; `'masschaele_road_anchor_8_4_1' | 'masschaele_river_anchor_8_4_1' | 'custom'` selectable), `freightWeightMode` (`'value_equiv'` ACKS II default; `'physical_bulk'` legacy `BtA` toggle), `catchmentMode` (`'voronoi' | 'gravity'`, inactive in Pure RAW mode), `priceFloorPct` (`null` Pure RAW default; custom `%` opt-in), `priceCeilingSteps` (`null` Pure RAW default; custom `+steps` opt-in), `dmMinStructural` (`-4`), `dmMaxStructural` (`+4`), `dmMaxShock` (`+6`), `structuralBeta` (`0.45`), `tradeDampingKappa` (`0.40`), `grainCarryoverMonths` (`5.0`), `grainElasticityNet` (`-0.73`), `enableBuildingStonePseudoGood` (`true`).

### GM Adjudications (Ratified 2026-12-21)
1. **Default Layer Mode:** Pure ACKS II RAW (`dynamicMarketsEnabled: false`) by default; user-toggleable to Dynamic.
2. **Transport Cost Preset:** Pure ACKS II RAW `rr_20_5_1` (`RR` p. 380 `20:5:1`) by default; Masschaele `8:4:1` presets selectable.
3. **Price Floor & Ceiling:** Pure RAW unclamped (`priceFloorPct: null`, `priceCeilingSteps: null`) by default; custom `%` floor and `+steps` ceiling opt-in.
4. **DM Bounds & Elasticity:** Ratified (`[−4, +4]` structural `β = 0.45`, `[−4, +6]` acute shock).
5. **Mining Freight Weight:** ACKS II `value_equiv` (`RR` p. 374 stones) by default over legacy `BtA` `physical_bulk` (which remains selectable).
6. **Hinterland Catchment:** Pure RAW by default (hinterlands do not alter RAW DMs); `Voronoi` / `Gravity` selectable when Dynamic mode is enabled.
7. **Fiscal Ledger Feedback (Sub-Module E):** OFF (`enableFiscalMarketFeedback: false`).
8. **Building Stone Pseudo-Good:** ON (`enableBuildingStonePseudoGood: true`).
9. **UX Visibility Constraint (Stage 13b):** Mapped trade roads are strictly invisible on the map unless the user explicitly enters **Trade Roads** (`trade_routes`) map mode.
