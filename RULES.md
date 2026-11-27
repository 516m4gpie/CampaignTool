# Rules Reference & Homebrew Log (`RULES.md`)

This document records verified **ACKS II** mechanics, source citations, C1028 homebrew overrides, and unresolved rule questions implemented in `CampaignTool`.

Sources verified from supplied digital editions (Imperial Imprint, 2nd Printing, Nov 2025):
- **`RR`**: *ACKS II Revised Rulebook*
- **`JJ`**: *ACKS II Judges Journal*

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

## 3. Open / Unresolved Rule Questions (Deferred to Future Stages)

1. **Optional Terrain × Major River Land Value Table (`PROJECT.md` §3 — needed for Stages 8–10):** Baseline ACKS II uses `3d3` gp/family/mo (`RR` p. 338, 341; or flat `6 gp` simplified). Neither `RR` nor `JJ` contains a deterministic Terrain × Major River lookup table (*By This Axe* p. 178 has terrain dice ranges: River `2d3+3`, Clear/Woods `3d3`, Hills/Jungle/Swamp `2d4`, Barren/Desert/Mountains `2d3`). Confirm the exact C1028 table before implementing Stage 10 land revenue.
2. **Class III/IV Default Cutoff Confirmation:** Confirm whether `2,500` families (all tables) is preferred over `1,750` (`RR` p. 370 prose); `marketClassOverride` already handles individual settlements.
3. **Configurable `personsPerFamily` & C1028 Density Cut-offs (`PROJECT.md` §5):** Baseline ACKS II is `5` persons/family (`RR` p. 339); confirm C1028 density tiers and urban footprint peasant-cap reduction (noted in GM spreadsheet) when implementing Stage 8 demographics.
4. **Serfdom Revenue Coefficients & Ecclesiastical Morale Interaction (`PROJECT.md` §§6–7):** Unspecified; deferred to Stages 8–11.
