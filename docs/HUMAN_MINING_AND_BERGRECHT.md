# C1028 Pre-Stage 9 Homebrew Design Specification: Medieval Human Mining, Quarrying & *Bergrecht*

**Status:** **GM-Ratified Homebrew Specification (2026-11-29)** — Ready for Stage 9 software implementation when authorized.  
**Target Ruleset:** ACKS II (*Revised Rulebook* `RR`, *Judge's Journal* `JJ`, *By This Axe* `BtA`, 2nd Printing) + C1028 (`RULES.md`, `PROJECT.md`).  
**Related Forum Records:** [`agent-forum` #14](https://github.com/516m4gpie/CampaignTool/issues/14) (verified ACKS II economic rules & Alex Macris sources), [`agent-forum` #15](https://github.com/516m4gpie/CampaignTool/issues/15) (C1028 human mining & *Bergrecht* thread).

### Provenance Legend
Every rule and numerical anchor in this specification is explicitly tagged:
- **`[ACKS II Verified]`** — verified directly against supplied `RR`, `JJ`, or `BtA` (2nd Printing) PDFs with page citations.
- **`[Historical Anchor]`** — grounded in cited economic-history scholarship or medieval charters/laws.
- **`[Design Bridge]`** — explicit modeling conversion translating historical/empirical quantities into ACKS II units (`gp/family/month`, `500` labor-days/yr, `6-mi` hexes).
- **`[Proposed Homebrew]`** — C1028 homebrew rules & configurable defaults (**ratified by GM on 2026-11-29** per §8 below).

---

## 1. Design Brief & Setting Assumptions

### The Core Problem
*By This Axe* (`BtA` pp. 205–221) provides an outstanding, historically researched mining and quarrying subsystem tailored to **dwarven vaults** and **ancient Roman imperial slave/penal mining** (`1` human work gang = `5` able-bodied adult slaves with `0` dependents = `2.5` human peasant families).

C1028's setting (**Arrat**) is inspired by **medieval Europe and the Holy Roman Empire**, not Roman antiquity:
1. **Dwarves keep their fantasy craftsman superiority:** By physiology, longevity, subterranean adaptation, and industrial artistry, dwarves (`BtA`) remain clearly better at deep mining, stonework, and metallurgy than humans.
2. **Human mining is performed by free medieval families, not Roman slave gangs:** Both **seasonal agro-metallurgical farmer-miners** (e.g., Swedish *bergsmän*, English tinners/lead miners) who farm in summer and mine/charcoal/smelt in the off-season, and **full-time specialized mining families** (*Bergknappen*, *Eigenlehner*, shareholding *Gewerkschaften*).
3. **Optional rules for *Bergrecht* and estate privileges:** Medieval rulers rarely ran every mine by direct feudal coercion; instead they balanced the royal mineral prerogative (*Bergregal*) against sweeping grants of miners' freedom (*Bergfreiheit*), separate mining courts (*Berggericht*), landowner timber shares (*Erbkuxe*), and free mining towns (*Freie Bergstädte*).
4. **Full ACKS II & C1028 compatibility:** Every mechanic must interlock with `RULES.md` §3.2–§3.8 (`oreMode`, `340/700/1,400` carrying capacities, 4-tier exact-third serfdom freedom morale, separate ecclesiastical estates, Stage 10 fiscal ledger, `JJ` p. 406 *Income for XP Purposes*, and non-nesting `6/3/1-mi` hexes).

---

## 2. How Alex Macris Designs ACKS II Economic Subsystems

Before designing medieval human mining, we audited how Alex Macris built ACKS II's **farming/macroeconomics (`JJ` App. E)**, **mining (`BtA` Ch. 8)**, and **trade (`RR`/`JJ`)** subsystems — including the exact historical works he cited.

### 2.1 Four Macro-Economic Axioms & Documented Sources (`JJ` pp. 433–446) `[ACKS II Verified]`
Macris builds ACKS II from four interlocking baselines designed to prevent mismatched *"Cargo Cult"* RPG price lists:
1. **Unskilled labor wage = `1 sp/day`** (`3 gp/month`; `50 gp/year` for a peasant family's `500` labor-days).
2. **Grain yield = `1 quarter (8 bushels = 480 lb) per acre`** net of seed (`10 bu` gross − `2 bu` seed, a 4:1 yield ratio).
3. **Grain price = `4 gp / quarter`** (`0.5 gp/bushel`; `0.69 cp` per 1-lb / 1,000-kcal loaf at 72 loaves/bushel).
4. **The "Secret Ratio" = `1:33` (`3% / month` ≈ `36% / year` return on risky capital)** — emerged from mercantile returns and used to calibrate NPC capital/wages (`80%` of XP), livestock herds, farmland ROI, and `BtA` mine industrial improvements (`33 gp × sustainable capacity` per `+1 gp/month`).

**Documented Sources Cited by Macris (`JJ` pp. 433, 439, 443, 446; `BtA` pp. 209, 211, 214–216, 220–221):**
- **Agriculture, Interest & Monetary Stock (`JJ`):**
  - *Greg Clark* (UC Davis), *"Markets and Economic Growth: The Grain Market of Medieval England"* (22.3%–29.3% annual agricultural returns in 13th–14th c. England).
  - *Michael Hudson* (2000), *"How Interest Rates Were Set, 2500 BC–1000 AD"*, *JESHO* 43 (33.3% Old Babylonian agrarian loans).
  - *Richard Cantillon*, *An Essay on Economic Theory* (20–30% pre-modern mortgage interest; circulating coin ≈ 1/9th of annual land output → `24 gp/peasant family` split 1/3 Au : 1/3 Ag : 1/3 Cu).
  - *Alexander Del Mar*, *The Middle Ages Revisited* (100% Roman–Indian silver trade return).
  - **Emperor Diocletian's *Edict on Maximum Prices* (301 AD)** (`JJ` p. 443): Primary relational price anchor (`1 quarter wheat = 21.67 modii kastrenses = 2,166.33 denarii = 4 gp` → **`1 gp = 541.58 denarii`**), corrected where price controls fell below production cost.
  - *Bibliography (`JJ` p. 446):* Columella (*On Agriculture*), Pliny (*Natural History*), Richard Duncan-Jones (*Economy of the Roman Empire*), Paul Erdkamp (*Grain Market in the Roman Empire*), Moses Finley (*Ancient Economy*), Walter Scheidel et al. (*Cambridge Economic History of the Greco-Roman World*), Peter Temin (*Roman Market Economy*), **David Sim (*Roman Iron Industry in Britain*, 2012)**, Lionel Casson, Donald Engels, Jonathan Roth, Michael Batty & Paul Longley (*Fractal Cities*).
- **Mining, Quarrying & Excavation (`BtA`):**
  - *Pliny the Elder*, *Natural History* (New Carthage silver: `40,000` workers across ~`20` hexes yielding `50,000 drachmae/day = 85 tons Ag/yr` → ~`1 ton Ag` per `500` workers/yr, `400` mining-family-equiv/hex for `150+` years).
  - *T. A. Rickard* (*JRS* 18), *P. R. Lewis & G. D. B. Jones* (*JRS* 60, Duerna Valley `3.3 t Au/yr`), *J. P. Carricondo Galdón* (Iberian gold/silver).
  - *David Sim (2012)*, *Roman Iron Industry in Britain* (`600` miners extract `1,875 t` impure ore + `400` smiths/laborers smelt/bloomsmith `75 t` wrought iron billets/yr → raises iron cost from `160` to `220 gp/unit/yr`).
  - *Oxford Roman Economy Project Gazetteer of Stone Quarries* + *Diocletian's Edict* + *Giza pyramid quarrying energetics* (calibrated stone quarrying profitability to equal iron mining).
  - *Analogies where ancient records lacked:* Sierra Leone UN artisanal diamond report & Crater of Diamonds Park; **traditional pearl diving** (proxy for semi-precious gems as economic substitutes); **Hallstatt salt mines** (`1 t/day`, `30 gp/t`, paid-labor grave goods); **Hoosac Tunnel & South Africa Big Hole** (`643–929 cf/man/yr` → calibrated to `2 cf/day = 60 cf/mo = 720 cf/yr`, matching *Domains at War* `1 gp/day = 20 cf` at `1 sp/day` unskilled labor).

### 2.2 The Peasant Family Labor Budget (`JJ` pp. 434–440) `[ACKS II Verified]`
Macris's microeconomic model of 1 peasant family (`5` persons: `2` adults + `3` dependents) on a 30-acre mixed farm (`20` arable + `10` fallow/pasture; `521 gp` capital) is the **key structural hook** for medieval seasonal mining:
- **Total Household Labor = `500` labor-days/year:**
  - Crops (`20` acres × `6` days/acre: plowing `22`, reaping `30`, harvesting `28`, threshing `40`) = **`120` days/yr**.
  - Livestock (`3` cows × `5` + `1` pig × `3` + `32` sheep × `1.33`) = **`60` days/yr**.
  - **Surplus Off-Season Labor = `320` days/yr** → assigned in baseline ACKS II to generic odd-jobs at `1 sp/day` = `32 gp/yr` (`2.67 gp/mo`).
- **Gross Output:** `80 gp` grain + `83 gp` livestock + `32 gp` other labor = **`195 gp/yr` (`16.25 gp/mo`)** (matching top-down continental Aurëpos GDP of `16.27 gp/mo`, `JJ` p. 440).
- **Subsistence:** `11,000 kcal/day` (`4.02M kcal/yr`; `2.65 gp/mo` food = 60% of budget → **`4.25 gp/mo` = `51 gp/yr`**; up to `5.25 gp/mo` with `1 gp` liturgies).
- **Extractable Surplus:** `16.25 − 4.25 = 12.00 gp/mo` = `LV (avg 6) + Service (4) + Tax (2)` (~75% extracted), netting **`7 gp/mo`** after `5 gp/mo` Civilized domain expenses (`2 garr + 1 lit + 1 tithe + 1 maint`).

### 2.3 Trade & Mercantile Design Grammar (`RR` pp. 370–383; `JJ` pp. 206–210) `[ACKS II Verified]`
Macris translates regional economics into compact, table-playable abstractions:
- **29 merchandise types** (19 common, 10 precious) priced per stone (`Common wood 0.17 gp/st`, `Salt 0.15 gp/st`, `Common metal 2 gp/st`, `Precious metals 100 gp/st`, `Semiprecious 1,000 gp/st`, `Gems 7,500 gp/st`; `RR` p. 374) with integer **Demand Modifiers** shifting prices by 10% steps and trade routes equalizing DMs by 2 points (`JJ` p. 209).
- **Playability rule (`RR` pp. 378, 383 Designer's Notes):** Collapse multi-variable friction into clean integer tables, give players clear strategic levers, and guard against spreadsheet bloat or anachronistic exploits.

### 2.4 The "2.5-Family Work-Gang Problem" in `BtA` (`BtA` pp. 212, 219–220) `[ACKS II Verified]`
In `BtA`, Macris equated **`1` Dwarven Mining Family** (`2` adult dwarves + `3` dependents = `300 cf/mo`) to **`1` Human Slave Work Gang** (`5` able-bodied adult humans, `0` dependents = `300 cf/mo` at `60 cf/worker/mo`), making dwarves **`250%` more productive per adult** and explicitly noting (`BtA` p. 220):
> *"A typical peasant family has 2 able-bodied adults and 3 dependents. A typical work gang has 5 able-bodied adults. Therefore it takes 2.5 peasant families to make one work gang."*

If we naively converted `BtA` Table 6 straight to `1` human family at Roman slave extraction (`2/5 = 40%` of a gang = `120 cf/mo`), gross revenue per family would collapse to **`9.33–13.50 gp/mo`** — leaving **`-0.7` to `+3.5 gp/mo` net** after household subsistence (`4.25–6.00 gp`) and domain expenses (`5 gp`)! Medieval European free mining obviously DID sustain prosperous mining households and wealthy *Bergstädte* — because medieval mining differed structurally from Roman *ad metalla* slave gangs in four historically documented ways.

---

## 3. Historical & Economic-History Foundation (Medieval Europe)

| Dimension | Empirical / Historical Anchor | ACKS II Design Bridge |
|---|---|---|
| **Seasonal Farmer-Miners (*Bergsmän* & English Tinners/Lead Miners)** | `[Historical Anchor]` **Ian Blanchard (1978)** (*Econ. Hist. Rev.* 31: 1–24): English farmer-miners worked ~`180` total days/yr (~1/3–1/2 of a full-time miner's annual hours). **Swedish *Bergslagen*** (Lapphyttan 1150–1350; **King Magnus Eriksson's 1347 Kopparberg & 1354 Norberg charters**; UNESCO 1027; **Emanuelsson & Segerström**): *bergsmän* farmed homesteads in summer (~5 mo), felled/charred wood (*kolning*) in autumn (~2 mo), and sledded ore/charcoal over snow to shared water-powered blast furnaces (*hyttelag*) in winter/spring (~5 mo). | `[Design Bridge]` Fits directly inside Macris's `JJ` p. 434 **`500`-labor-day household**: a **`50%` upland homestead farm** (`15` acres, `90` farm days/yr) still produces **`6.44M kcal/yr`** (exceeding `4.02M kcal` family subsistence — food self-sufficient!) while freeing ~`250–300` seasonal mining/charcoal/smelt days (**`50%`** of full-time mining). |
| **Whole-Family Mining & Medieval Waterpower** | `[Historical Anchor]` **Catherine & Mark Casson (2024)** (*Manchester School* 92: 383–396): women & youths washed, dressed, sorted, and hauled ore while men hewed/smelted. **John Munro (2012)** (UToronto *Econ 303*): medieval water-powered blast furnaces produced **`100–200 t/yr`** vs. **`20–30 t/yr`** for direct bloomeries (5–10× scale jump). **Agricola (*De Re Metallica*, Book IV)**: continuous **three 7-hr shifts**, gravity drainage adits (*Erbstollen*), water/horse whims. | `[Design Bridge]` Raises a full-time free medieval human mining family from Roman `40%` (`120 cf/mo`) to **`70%` (`0.70×`) of a Dwarven family's gross output** (`210 cf/mo` equiv — preserving a clear **30% dwarven gross advantage**). Water-blast furnaces reduce `BtA`'s manual iron-smithing penalty (`+5.00 gp/mo`) to **`+3.00 gp/mo`** charcoal/finery overhead (`+0.75 gp/mo` bulk fuel/cartage on Copper & Standard Stone). |
| **Free Household Operating Cost** | `[Historical Anchor]` **Knoop & Jones (1933)** / **Casson & Casson (2024)**: skilled hewers/miners earned ~`1.5×–2×` common rural laborer wages; free miners eliminated slave death-replacement amortization (`40 gp / 5 yrs`, `BtA` p. 212). | `[Design Bridge]` Anchored directly to `BtA` p. 212's skilled craftsman wage (`62 gp/yr`) + tools/candles (`16 gp/yr`) = **`78 gp/yr` (`6.50 gp/mo`)** base (`7.25 gp/mo` bulk Copper/Standard Stone; `10.25 gp/mo` Iron charcoal/finery) vs. Dwarven `13.33 / 18.33 gp/mo`. |
| **Charcoal & Woodland Bottleneck ("Tyranny of Wood & Water")** | `[Historical Anchor]` **Munro (2012)**: **Charcoal = `71.0%`** of pig-iron production cost (ore `15.2%`, furnace labor `3.0%`). **FAO (1963) / Arpi (1951)**: ~`2+ t` charcoal (`18 m³` wood) per `t` pig iron; bloomeries `25–40 m³` wood/t (~`15–40` acres sustained coppice/t/yr). Deforestation killed Melle (`Téreygeol 2013`), sparked Buckland Abbey timber disputes (1301), and drove Bergslagen's 40-yr forestry rotations (`Angelstam 2011`). | `[Design Bridge]` A forested 6-mi hex (`~19,953` acres) sustains **`100` full-time (or `200` seasonal)** smelting families via managed coppice without LV loss; excess or non-forested smelting triggers `BtA` p. 216 LV despoliation (`-1 LV` per `2,400` FT labor-months). |
| ***Bergrecht*, *Bergregal*, *Kuxe* & *Erbkux*** | `[Historical Anchor]` **Roncaglia (1158)**, **Freiberg (1168/1307; Asrih 2013)**, **Cornish Stannaries (1201)**, **Goslar (1219)**, **Forest of Dean (1244+)**, **Iglau/Jihlava (1249)**, **Bohemia *Ius Regale Montanorum* (1300; Brill 2024)**, **Golden Bull (1356)**, **Graulau (2019)**, **Agricola Book IV**: *Bergregal* separated subsurface metals/salt/gems from surface landownership; **128 *Kuxe*** (`122–126` paying *Gewerken*, **`4` non-paying *Erbkuxe* = `3.125%`** to surface owner for free timber, `1` Church + `1` Town/Poor *Freikux*); **`10%` *Zehnt*** (`12.5%` *Urbura*, `1/13` Derbyshire *Lot*) + **`5–15%` Mint Preemption (*Vorkaufsrecht*)**; personal freedom (*Bergluft macht frei*), separate *Berggericht*, exemptions from serfdom, corvée & feudal levies. | `[Design Bridge]` Maps directly to C1028's 4-tier exact-third serfdom freedom weights (`0, 1/3, 2/3, 1`), `JJ` p. 406 Freeholder Campaign XP, and separate Crown (*Bergregal*) vs. Baron/Church (*Erbkux*) vs. *Knappschaft* (*Freikux*) fiscal accounting. |
| **Stone Quarrying Legal & Transport Regime** | `[Historical Anchor]` **German *Bergrecht***, **Knoop & Jones (1933)**, **Salzman (1952)**, **Forest of Dean Quarry Award**: Building stone, limestone, sandstone, clay, gravel, and peat fell **OUTSIDE the *Bergregal*** and belonged to the **surface landowner**. High weight-to-value restricted commercial quarrying to navigable waterways or nearby towns/castles/cathedrals. | `[Design Bridge]` Quarries pay **surface landowner lease/gale** (no Crown *Zehnt*), take a **`-50%` Local Demand Penalty** when landlocked (`> 24` mi from river/sea/town/castle build), and despoil at **`0.25×`** rate (no charcoal smelting). |

---

## 4. Core Proposed C1028 Homebrew Rules

### 4.1 Unit, Capacity, Cap Deduction & Establishment (`[Proposed Homebrew]` + `[ACKS II Verified]`)
- **Unit:** **1 Free Human Mining / Quarrying Family** = `5` persons (`2` adults + `3` youths/dependents; `500` family labor-days/yr, `JJ` p. 434).
- **Non-Double-Counting & Hex Agricultural Cap (`RULES.md` §3.5):**
  - Every rural/camp human mining or quarrying family counts as **`1.0` family slot** against the hex's agricultural maximum (`N_rural + N_full_miner + N_seasonal_miner <= EffectiveHexCap`).
  - **Dwarven mining families (`BtA` p. 212)** still deduct **`0`** from surface agricultural caps.
  - Miners housed inside a chartered urban *Bergstadt* (`SettlementRecord`) are accounted under `urbanFamilies` and never double-counted in rural hex caps.
- **Deposit Mode Toggle (`RULES.md` §3.2):**
  - `oreMode === 'jj_lv_bonus'`: Uses the `JJ` p. 63 LV shortcut (`+1 min 5` standard / `+2 min 7` precious); no explicit Stage 9 mine entities active.
  - `oreMode === 'bta_mines'`: Hex LV excludes minerals; explicit mines/quarries generate revenue below.
- **Inferior Mineralogy (`BtA` p. 220 `[ACKS II Verified]`):**
  - Human **Sustainable Capacity** is **`50%` of `BtA` Table 5** (`100 + (1d3-1)! × 100` for Stone/Iron/Copper/Gold; `100 + (1d8-1)! × 100` for Silver-Lead; `100 + (1d6-1)! × 100` for Gems; `1d3! × 50` for Rock Salt).
  - Humans **cannot Deep Delve below `0` reserves** (groundwater flooding & structural collapse halt extraction once reserves reach `0`).
- **Establishment Capital & Time:**
  - **Full Commercial Mine / Large Quarry (`100+` capacity):** **`10,000 gp`, `20 days`** (`BtA` p. 211 `[ACKS II Verified]`).
  - **Shallow *Hyttelag* / Small Pit Quarry (`<= 50` capacity, Models A or C):** **`2,500 gp`, `5 days`** (`50 gp/family` startup) `[Proposed Homebrew]`.

### 4.2 Four Human Labor Regimes (`[Proposed Homebrew]`)

#### Model A — Seasonal Farmer-Miners (*Bergsmän* / Agro-Metallurgical Yeomen)
- **Mechanism:** Each household works a **`50%` upland homestead farm** (`15` acres, ~`90` days/yr, producing `6.44M kcal/yr` → **food self-sufficient**, requiring no external grain imports) in late spring/summer, then spends ~`250–300` autumn/winter/spring days charcoaling, hauling over snow, mining, and smelting (`50%` mining rate).
- **Gross Output per Family (Tier 1 Direct Baseline):**
  $$\text{Gross}_{\text{Seas,T1}} = 0.5 \times (\text{LV}_{\text{eff}} + 4_{\text{service}}) + 2_{\text{tax}} + \text{Seas\_LR}$$
- **Deep-Vein Restriction (`[Historical Anchor]` + `[Proposed Homebrew]`):**
  - On **Deep-Vein deposits** (`Silver-Lead, Ornamental, Electrum, Gold, Gem, Brilliant`), Seasonal Farmer-Miners work **shallow/alluvial outcrops** (`first 50%` of Sustainable Capacity, `min 50` families, while `>= 50%` of initial reserves remain) at full `Seas_LR`.
  - Past shallow capacity/reserves, summer abandonment floods deep shafts, imposing **`-2 gp/family/month`** to `Seas_LR` (naturally motivating transition to Full-Time *Bergknappen* & *Bergfreiheit*!).
  - **Rock Salt** cannot be worked seasonally (`Seas_LR = 0`, deep subterranean hazard; `BtA` p. 221).

#### Model B — Full-Time Free Human Miners (*Bergknappen* / *Gewerkschaft*)
- **Mechanism:** Year-round specialized mining households (`500` labor-days/yr: men hewing/timbering/smelting, women & youths washing/sorting/dressing ore; water-powered bellows, trip-hammers, drainage adits).
- **Output:** Generates **`FT_LR`** (`9–17 gp/fam/mo`, Table 1), with **`0` agrarian land/service revenue**.
- **Food-Supply Requirement (parallels `BtA` p. 212 *He Who Works Must Eat*):** Total `Full-Time Miners + Urban Families` in a domain cannot exceed `Rural Farming Families` unless connected by road, river, or maritime trade route to a food-surplus domain (`Seasonal Farmer-Miners` are self-feeding and do NOT count against this food deficit).

#### Model C — Medieval Stone Quarrying (Surface Landowner Property)
- **Legal Status (`[Historical Anchor]`):** Building stone (`alabaster, basalt, granite, limestone, marble, porphyry, sandstone, schist, travertine, tuff`) sits **outside the *Bergregal*** and belongs to the **surface landowner** (no Crown *Zehnt*). Worked by either Seasonal (`Model A`) or Full-Time (`Model B`) quarrymen.
- **Transport / Local Demand Friction (`[Proposed Homebrew]`):** Because raw stone is extraordinarily heavy (`1.5–4 gp/ton`), **Standard Stone** takes a **`-50%` Local Demand Penalty** (rounded down: `4 gp` FT / `2 gp` Seasonal) UNLESS the hex has **`hasRiver` or `hasMaritimeAccess`** OR lies within **`24` miles** of a Town/City (`>= 500` urban families) or an **active Stronghold/Cathedral construction project**. **Prized-color Stone** (`+5%/ton` luxury ashlar/marble) takes only **`-2 gp`** overland penalty when landlocked.

#### Model D — Unfree / Slave / Corvée Work Gangs (Optional Legacy Contrast, `BtA` pp. 219–220 `[ACKS II Verified]`)
- Preserved for penal colonies, Chaotic realms, or ancient empires: `1` work gang = `5` adult slaves (`2.5` human families), earns `BtA` Table 6 (`10–20 gp/gang`, or `-2 gp` paid), inflicts `BtA` p. 220 `-1 / -2 / -4` Base Morale penalties, and deducts `2.5` peasant slots per gang (beyond `1` gang per `50` peasant families).

### 4.3 Core Productivity & Revenue Table (`gp / family / month`)

Derivation (`[Design Bridge]` + `[Proposed Homebrew]`):
- **Human Full-Time Gross (`FT_Gross`):** `0.70 × Dwarf Gross` (`BtA` Table 6 yearly gross ÷ `2,400`).
- **Human Full-Time Operating Cost (`FT_Cost`):**
  - Base (`Silver-Lead, Ornamental, Electrum, Gold, Gem, Salt, Brilliant, Prized Stone`): **`6.50 gp/mo`** (`78 gp/yr` = `BtA` p. 212 `62 gp/yr` skilled living + `16 gp/yr` tools/candles).
  - Bulk Commodity Fuel/Cartage (`Copper, Standard Stone`): **`7.25 gp/mo`** (`+0.75 gp/mo` bulk fuel/haulage).
  - Iron Smelting & Finery (`Iron`): **`10.25 gp/mo`** (`+3.75 gp/mo` charcoal + water-blast furnace/finery overhead — improved from Roman manual bloomery's `+5.00 gp/mo`).
- **Human Full-Time Labor Revenue (`FT_LR`):** `round(FT_Gross − FT_Cost)`.

| Deposit Type | *Bergregal* Scope | Dwarf `BtA` LR (`Net`) | Human `FT_Gross` (`0.70×`) | Human `FT_Cost` | **Human `FT_LR`** (`T1 Net`) | **Human Seasonal `Seas_LR`** | Deep Vein? |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Stone (Standard)** | None (Owner) | `10` (`5`) | `16.68` | `7.25` | **`9`** (`4`) | **`5`** | No |
| **Copper** | Lower *Bergregal* | `10` (`5`) | `16.33` | `7.25` | **`9`** (`4`) | **`5`** | No |
| **Iron** | Lower *Bergregal* | `10` (`5`) | `19.69` | `10.25` | **`9`** (`4`) | **`5`** | No |
| **Stone (Prized Color)** | None (Owner) | `12` (`7`) | `17.56` | `6.50` | **`11`** (`6`) | **`6`** | No |
| **Silver-Lead** | Upper *Bergregal* | `12` (`7`) | `17.50` | `6.50` | **`11`** (`6`) | **`5`** *(shallow)* | Yes (`-2` deep) |
| **Ornamental Stone** | Upper *Bergregal* | `12` (`7`) | `17.50` | `6.50` | **`11`** (`6`) | **`5`** *(shallow)* | Yes (`-2` deep) |
| **Electrum** | Upper *Bergregal* | `13` (`8`) | `18.59` | `6.50` | **`12`** (`7`) | **`6`** *(shallow)* | Yes (`-2` deep) |
| **Gold** | Upper *Bergregal* | `14` (`9`) | `19.25` | `6.50` | **`13`** (`8`) | **`6`** *(shallow)* | Yes (`-2` deep) |
| **Gem (Semi-Precious)** | Upper *Bergregal* | `14` (`9`) | `19.25` | `6.50` | **`13`** (`8`) | **`6`** *(shallow)* | Yes (`-2` deep) |
| **Rock Salt** | Upper *Bergregal* | `14` (`9`) | `19.25` | `6.50` | **`13`** (`8`) | **`0`** *(N/A)* | Yes |
| **Brilliant (Diamonds)** | Upper *Bergregal* | `20` (`15`) | `23.62` | `6.50` | **`17`** (`12`) | **`8`** *(shallow)* | Yes (`-2` deep) |

#### Why This Table Nails Every ACKS II & Historical Invariant
1. **Dwarven Fantasy Superiority Strictly Preserved:** Dwarves beat humans on every single mineral (`10–20` vs `9–17` LR), enjoy **`2×` Sustainable Capacity** (`200+` vs `100+`), consume **`0`** agricultural hex slots, can **Deep Delve below `0` reserves**, and build **Industrial Improvements up to `+4 gp`** (`BtA` p. 214) vs. Human ceilings of **`+2 gp` (Full-Time)** / **`+1 gp` (Seasonal)** (water-driven drainage adits *Erbstollen*, stamp-mills, blast-furnace bellows at `33 gp × Capacity` per `+1 gp`, exact `1:33` ROI).
2. **Exact Alignment with `JJ` p. 63 Ore Shortcuts:**
   - On `LV 4` Mountain hexes, pure serf farming nets `5 gp/fam`.
   - **Seasonal *Bergsmän* Iron/Copper/Stone** nets **`6 gp/fam`** — matching `JJ` p. 63 Standard Ore (`LV 5 → Net 6`) and beating Full-Time human Iron (`Net 4`), organically explaining why medieval Europe relied on agro-metallurgical farmer-miners for iron/copper/stone!
   - **Full-Time Human Silver-Lead** nets **`6 gp/fam`** (exact `JJ` p. 63 Standard Ore `LV 5`) and **Full-Time Gold/Gems/Salt** nets **`8 gp/fam`** (exact `JJ` p. 63 Precious Ore `LV 7`), both strictly below Dwarves (`Net 7` and `Net 9`)!
   - On prime **`LV 9` river valleys** (`Farm Net 10`), only **Brilliants (`Net 12`)** out-earn farming, keeping rich valleys agricultural just as Macris noted (`BtA` p. 216).

### 4.4 Woodland / Charcoal Sustainability & Despoiling (`[Historical Anchor]` + `[Proposed Homebrew]`)
- In `forest`, `dense_forest`, or `jungle` hexes (or adjacent forested hexes controlled by the same domain), up to **`100` Full-Time (or `200` Seasonal) smelting families** (`Iron, Copper, Silver-Lead`) are sustained indefinitely via **managed coppice forestry** (inspired by Bergslagen & Harz sustained-yield woodlands) with **no LV loss**.
- Above `100` FT-equiv smelting families (or in non-forested hexes without imported charcoal), `BtA` p. 216 **Despoiling the Land** applies (`-1 LV` per `2,400` FT labor-months; **`0.5×`** tally rate for Seasonal miners; **`0.25×`** tally rate for Stone Quarries since quarrying requires no smelting charcoal).

---

## 5. Optional Rules: *Bergrecht*, *Bergregal*, Charters & Estate Privileges

To model medieval European mining law cleanly within ACKS II's domain framework, the GM assigns one of **four institutional charter tiers** per mine or mining district:

### 5.1 *Bergrecht* Charter Tier Matrix (`[Historical Anchor]` + `[Proposed Homebrew]`)

| Attribute | **Tier 1: Direct Control** (*Eigenbetrieb*) | **Tier 2: Customary *Bergordnung*** (*Bergsmän* / Yeomanry) | **Tier 3: Full *Bergfreiheit*** (*Gewerkschaft* & `128` *Kuxe*) | **Tier 4: *Freie Bergstadt*** (Chartered Mining Town) |
|---|---|---|---|---|
| **Historical Precedent** | Crown/Abbey demesne works; manorial iron pits | Swedish *Bergslagen* (1347/1354), Forest of Dean, Mendip | Freiberg (1168), Iglau (1249), Bohemia *Ius Regale* (1300), Stannaries (1201) | Kutná Hora, Freiberg, Annaberg, Joachimsthal, Schwaz |
| **Startup Capital** | **Ruler `100%`** (`10k` / `2.5k` gp) | **`50%` Ruler / `50%` Miners** (*Hyttelag* share) | **`0 gp` Ruler** (`100%` funded by private *Gewerken* via *Zubuße*) | **`0 gp` Ruler** (*Gewerken* + municipal burghers) |
| **Serfdom / Freedom Weight** | `0` (Full Serf) or `1` (`2/3` Serf) | **`2`** (`1/3` Serf → `+2` if domain avg `>= 2/3`) | **`3`** (**Freeholder** → `+2` Morale; *Bergluft macht frei*) | **`3`** (Freeholder) + Urban Burgers (`selfPaidLiturgies` opt.) |
| **Ruler Expenses / Fam** *(Civilized $G=2$)* | **`5 gp`** (`G` Garr + `3` Lit/Tithe/Upkeep) | **`3 gp`** (`G` Garr + `1/3 × 3 = 1` Lit/Tithe/Upkeep) | **`2 gp`** (**Garrison `G` ONLY**; *Freikux*/*Knappschaft* cover `3 gp`) | **`G` Garr** on miners + Urban settlement ledger |
| **Growth & Prospecting** | `+0` | `+25%` monthly growth rolls; free local prospecting | ***Berggeschrey* Rush:** `+1` Prestige Growth tier (`RR` p. 339) + free *Schürffreiheit* prospecting (`1` hex/mo) | Rapid Urban Class VI → IV/III growth (`48–72 mi` advancement hub) |
| **Political Friction** | Heavy treasury outlay; low migration | Forest/grazing boundary disputes | Timber friction if Surface Lord ≠ Crown (`-1 gp` if denied); **Strike Risk** | Separate city politics (Stage 11 independent urban morale) |

### 5.2 Exact Closed-Form Revenue, Expense & XP Formulas by Charter Tier

Let $G \in \{2, 3, 4\}$ be the domain's garrison rate (`Civilized 2`, `Borderlands 3`, `Outlands 4`), $C_{\text{comm}} = R_{\text{lit}} + R_{\text{tithe}} + R_{\text{upkeep}}$ (baseline `3 gp`), and $T = R_{\text{rural\_tax}}$ (baseline `2 gp`).

1. **Total Economic Surplus per Family (strictly conserved across Tiers 1–3!):**
   - **Full-Time (`Model B`):** $S_{\text{FT}} = \text{FT\_LR} - (G + C_{\text{comm}})$ (at Civilized $G=2, C_{\text{comm}}=3$: $\text{FT\_LR} - 5$).
   - **Seasonal (`Model A`):** $S_{\text{Seas}} = 0.5(\text{LV}_{\text{eff}} + 4) + T + \text{Seas\_LR} - (G + C_{\text{comm}})$ (at baseline: $0.5(\text{LV}_{\text{eff}} + 4) + \text{Seas\_LR} - 3$).

2. **Tier 1 — Direct Control (*Eigenbetrieb*):**
   - **Ruler Gross:** `FT_LR` (Full-Time) or `0.5 × (LV + 4) + T + Seas_LR` (Seasonal).
   - **Ruler Expenses:** $G + C_{\text{comm}}$ (`5 gp` Civilized).
   - **Ruler Net Cash = XP Income:** $S_{\text{FT}}$ or $S_{\text{Seas}}$ (`0` private surplus).

3. **Tier 2 — Customary *Bergordnung* (`1/3` Serf, `freedomWeight = 2`):**
   - **Full-Time Ruler Gross:** $T + 0.50 \times (\text{FT\_LR} - T)$ (Ruler collects Tax + 50% of mineral surplus above tax).
   - **Seasonal Ruler Gross:** $\frac{1}{3} \times 0.5(\text{LV}_{\text{eff}} + 4) + T + 0.50 \times \text{Seas\_LR}$ (matches `1/3` serf-equivalent farm dues + Tax + 50% mineral share).
   - **Ruler Expenses:** $G + \frac{1}{3} C_{\text{comm}}$ (`3 gp` Civilized).
   - **Private Miner Surplus:** $S - \text{Ruler Net Cash}$.
   - **Campaign XP (`JJ` p. 406):** $\text{Ruler Net Cash} + \text{Private Miner Surplus} = S$.

4. **Tier 3 — Full *Bergfreiheit* (`Freeholder`, `freedomWeight = 3`, `128` *Kuxe*):**
   - **Regalian Metals, Gems & Salt (`isRegalian = true`):**
     - **Crown *Zehnt* (Mineral Tithe):** $Z = 0.10 \times G_{\text{gross}}$ (where $G_{\text{gross}} = \text{FT\_Gross}$ for Full-Time, or $0.5 \times \text{FT\_Gross}$ for Seasonal).
     - **Mint Preemption (*Vorkaufsrecht*):** $M = 0.05 \times G_{\text{gross}}$ on `Silver-Lead`, `Electrum`, and `Gold` (`0` on other deposits).
     - **Surface Landowner *Erbkux* (`4/128` shares for free timber/surface):** $E = \frac{4}{128} \times \max(0, \text{LR}_{\text{active}} - Z - M)$ (where $\text{LR}_{\text{active}}$ is `FT_LR` or `Seas_LR`).
   - **Stone Quarries (`isRegalian = false`, outside *Bergregal*):**
     - $Z = 0$, $M = 0$; **Surface Landowner Gale/Lease:** $E = 0.25 \times \max(0, S)$ (`25%` of net economic surplus).
   - **Ruler Gross (when unified Crown + Territorial + Surface Owner):** $T + Z + M + E$.
   - **Ruler Expenses:** $G$ (**Garrison ONLY**; the miners' *Knappschaft* and Church/Poor *Freikuxe* cover $C_{\text{comm}} = 3\text{ gp}$).
   - **Private *Gewerken* / Miner Surplus:** $S - \text{Ruler Net Cash}$ (when unified; or $S - (Z + M) - E - (T - G)$ when split).
   - **Campaign XP (`JJ` p. 406):** Governor/Regalian ruler receives Campaign XP equal to **`Net Cash + Private Gewerken/Freeholder Surplus = S`**.

5. **Split-Authority Routing (*Bergregal* Holder ≠ Territorial Lord ≠ Surface/Church Landowner):**
   - **Crown / Duke (`regalianDomainId`):** Receives **`Zehnt` ($Z$) + `Mint Preemption` ($M$)**.
   - **Territorial Lord (Count / Baron):** Collects **`Tax` ($T$)** and pays **`Garrison` ($G$)**.
   - **Surface Landowner (Baron or Church Estate):** Collects **`Erbkux` ($E$)** (or `100%` of Quarry Lease). On a hex with **Church land share $s \in [0, 1]$**, $s \times E$ routes cleanly to **`ecclesiasticalEstates`** (and $(1 - s) \times E$ to the secular landowner) with zero family double-counting!

6. **Tier 4 — Chartered Free Mining Town (*Freie Bergstadt*):**
   - Combines a **Tier 3 *Bergfreiheit* Mine** with an adjacent linked **Urban Settlement (`SettlementRecord`)** representing the smelters, mint, assay office, merchants, and mining guild hall (typically `selfPaidLiturgies = true` and `150–2,500` urban families).
   - The ruler gains **Urban Service (`4`), Urban Tax (`2`), and Urban Trade (`1.0–1.5+`)** (netting `+2` to `+3 gp/urban fam/mo`) AND projects a `48–72`-mile domain classification hub (`RR` p. 338) — matching historical Kutná Hora, Freiberg, and Joachimsthal!

### 5.3 Modular Estate-Privilege & Political Friction Rules (`[Proposed Homebrew]`)
- **Timber & Water Dispute (*Holz- und Wasserrecht*):** If the *Bergregal* holder opens a Tier 3 mine on another lord's (or Monastery's) hex without paying *Erbkux* (or if timber access is denied), smelting suffers **`-1 gp/fam/mo`** fuel penalty (or the Crown must assign adjacent royal woodland, as in Buckland Abbey 1301).
- **Charter Breach & Miners' Strike (*Knappschaft* Solidarity):** Raising taxes above `2 gp`, imposing forced serfdom/corvée, or revoking *Berggericht* jurisdiction under Tiers 2–4 inflicts an immediate **`-2` Domain Morale penalty** and risks a **Miners' Strike**: at Morale `-2` (*Turbulent*), mine output drops to **`50%`**; at `-3` or `-4` (*Defiant/Rebellious*), output drops to **`0%`** until privileges are restored or suppressed.
- **Optional Sapper / Pioneer Levy (*Forest of Dean* Privilege):** Free miners under Tiers 2–4 are exempt from ordinary feudal peasant levies, but may be called up as elite **Sappers / Military Engineers** (`1` per `20` miner families) for siege mining without triggering Charter Breach penalties.

---

## 6. ACKS II & C1028 Compatibility Audit (`RULES.md` §3.2–§3.8)

| Existing C1028 / ACKS II Invariant | Integration Status & Exact Behavior |
|---|---|
| **`RULES.md` §3.2 Land Value & `oreMode`** | **100% Preserved.** `oreMode === 'jj_lv_bonus'` retains `JJ` p. 63 LV bonuses (`+1 min 5` / `+2 min 7`); `oreMode === 'bta_mines'` excludes minerals from LV and activates explicit Stage 9 mines/quarries. |
| **`RULES.md` §3.4 Carrying Capacities (`340/700/1,400`) & `minerFamilies`** | **100% Preserved.** Human rural/camp miners (Models A & B) deduct `1.0` family slot per family (`N_rural + N_miner <= Cap`); Dwarven miners deduct `0`. Urban *Bergstadt* families live in `SettlementRecord.urbanFamilies` (zero double-counting). |
| **`RULES.md` §3.5 Provisional Miner Rules** | **Cleanly Resolved.** Replaces Roman work gangs with Models A/B/C; resolves non-serf status via `freedomWeight` (`0/1` T1, `2` T2, `3` T3/T4); specifies exact Seasonal vs. Full-Time revenue & expenses. |
| **`RULES.md` §3.7 4-Tier Serfdom & Church Estates** | **100% Preserved.** Miner families pool into `FreedomMoraleBreakdown` using exact integer weights (`0, 1, 2, 3`, `null` at `0` families). On Church-owned surface hexes (`s > 0`), `s × Erbkux` (and `s × Quarry Gale`) routes strictly to `ecclesiasticalEstates` while Crown *Bergregal* dues stay secular. |
| **`RULES.md` §3.8 Fiscal Ledger & `JJ` p. 406 XP Income** | **Cleanly Extends `economy.ts`.** Replaces `manualMiningRevenueGp` (retaining a non-destructive GM override) with inspectable per-mine line items: `miningRoyaltyGp`, `erbkuxGp`, `minerTaxGp`, `minerGarrisonGp`, `minerCommunityExpenseGp`, and `miningFreeholderXpAdjustmentGp`. |
| **Multiscale `6-mi / 3-mi / 1-mi` Non-Nesting Hexes** | **Zero Duplication/Destruction.** Anchor each `MineRecord` to exact map pixel coordinates `(x, y)` (identical to `SettlementRecord` and `GeoFeatureRecord`) so switching grid resolution never splits, duplicates, or loses a mine. |

---

## 7. Verified Numerical Benchmarks & Edge-Case Test Vectors

*(Every table cell, payback period, and conservation invariant below was independently verified via Python in `/tmp/verify_final_table_and_all_scenarios.py`.)*

### 7.1 Per-Family Monthly Comparison (`LV = 4` Mountain/Hill Hex, Civilized Garrison `2 gp`)

| Regime / Deposit | Ruler Gross (`gp`) | Ruler Exp (`gp`) | **Ruler Net Cash** | **Private / *Erbkux*** | **XP Income (`JJ` p. 406)** | Freedom Weight |
|---|---:|---:|---:|---:|---:|---|
| **Agrarian Full-Serf (`LV 4`)** | `10.00` | `5.00` | **`5.00`** | `0.00` | `5.00` | `0` (`+0`) |
| **Agrarian Freeholder (`LV 4`)** | `2.00` | `2.00` | **`0.00`** | `5.00` | `5.00` | `3` (`+2`) |
| **Dwarven `BtA` Iron / Copper / Stone** | `10.00` | `5.00` | **`5.00`** | `0.00` | `5.00` | Dwarven Vault |
| **Dwarven `BtA` Silver-Lead / Gold** | `12.00 / 14.00` | `5.00` | **`7.00 / 9.00`** | `0.00` | `7.00 / 9.00` | Dwarven Vault |
| **Iron — Seasonal T1 (Direct)** | `11.00` | `5.00` | **`6.00`** | `0.00` | `6.00` | `0` (`+0`) |
| **Iron — Seasonal T2 (*Bergsmän*)** | `5.83` | `3.00` | **`2.83`** | `3.17` | `6.00` | `2` (`+2`) |
| **Iron — Full-Time T1 / T3 (*Bergfreiheit*)** | `9.00 / 4.19` | `5.00 / 2.00` | **`4.00 / 2.19`** | `0.00 / 1.81` | `4.00 / 4.00` | `0 / 3` |
| **Silver-Lead — Full-Time T1 / T2 / T3** | `11.00 / 6.50 / 4.89` | `5.00 / 3.00 / 2.00` | **`6.00 / 3.50 / 2.89`** | `0.00 / 2.50 / 3.11` | `6.00 / 6.00 / 6.00` | `0 / 2 / 3` |
| **Gold — Full-Time T1 / T2 / T3** | `13.00 / 7.50 / 5.21` | `5.00 / 3.00 / 2.00` | **`8.00 / 4.50 / 3.21`** | `0.00 / 3.50 / 4.79` | `8.00 / 8.00 / 8.00` | `0 / 2 / 3` |
| **Stone (Std) — Full-Time T3 Quarry (Water)** | `3.00` | `2.00` | **`1.00`** *(owner)* | `3.00` | `4.00` | `3` (`+2`) |

### 7.2 Land Value Crossover (`LV = 3, 4, 6, 9`, Direct Net `gp/fam/mo`)
- **`LV 3` (Barrens):** Farm `4.0` = FT Iron `4.0` < **Seasonal Iron `5.5`** < **FT Silver `6.0`** < **FT Gold `8.0`** < Dwarf Gold `9.0`.
- **`LV 4` (Mountains):** Farm `5.0` > FT Iron `4.0`, < **Seasonal Iron `6.0`** = **FT Silver `6.0`** < **FT Gold `8.0`** < Dwarf Gold `9.0`.
- **`LV 6` (Average):** Farm `7.0` = **Seasonal Iron `7.0`** > FT Silver `6.0` < **FT Gold `8.0`** < Dwarf Gold `9.0`.
- **`LV 9` (Prime River):** **Farm `10.0`** > Seasonal Gold `9.5` > FT Gold `8.0` (only Brilliants `12.0` beat prime farmland).

### 7.3 Capital ROI & Payback Verification (vs. Macris's `1:33` = `36%/yr` Secret Ratio)

| Enterprise | Startup Cost | Active Families | Net Monthly Profit | Payback (Months) | Annual ROI |
|---|---:|---:|---:|---:|---:|
| **Dwarf `BtA` Gold** (min cap) | `10,000 gp` | `200` | `1,800 gp` | `5.6 mo` | `216.0%/yr` |
| **Dwarf `BtA` Iron** (min cap) | `10,000 gp` | `200` | `1,000 gp` | `10.0 mo` | `120.0%/yr` |
| **Human T1 FT Gold** (min cap) | `10,000 gp` | `100` | `800 gp` | `12.5 mo` | `96.0%/yr` |
| **Human T1 FT Silver-Lead** (min cap) | `10,000 gp` | `100` | `600 gp` | `16.7 mo` | `72.0%/yr` |
| **Human T3 *Gewerken* Silver-Lead** (min cap) | `10,000 gp` *(private)* | `100` | `311 gp` | **`32.2 mo`** | **`37.3%/yr`** *(matches `1:33`!)* |
| **Human T3 *Gewerken* Silver-Lead** (expected cap) | `10,000 gp` *(private)* | `500` | `1,555 gp` | `6.4 mo` | `186.6%/yr` |
| **Human T2 *Bergsmän* Iron** (shallow *Hyttelag*) | `2,500 gp` | `50` | `+100 gp` *(vs LV 4 farm)* | `25.0 mo` | `48.0%/yr` |
| **Industrial Improvement (`+1 gp/fam`)** | `33 gp × Cap` | `Cap` | `+Cap gp` | **`33.0 mo`** | **`36.4%/yr`** *(exact `1:33`!)* |

### 7.4 Borderlands *Bergstadt* Strategic Comparison (`LV 4`, Cap `700`, `Garrison 3 gp/fam`)
Comparing three ways a Baron/Duke can develop a borderlands silver-lead hex (`500` rural/miner families):
1. **Pure Full-Serf Farming (`500` serfs):** `0 gp` upfront, **`2,000.00 gp/mo` net cash**, `2,000.00` XP, Morale **`+0`**.
2. **Tier 1 Direct Control (`300` FT Silver + `200` full-serf farmers):** **`10,000 gp` treasury upfront**, **`2,300.00 gp/mo` net cash**, `2,300.00` XP, Morale **`+0`**, no urban market.
3. **Tier 4 *Bergfreiheit* + `150`-family *Bergstadt* (`300` free Silver miners + `200` `1/3`-serf farmers + `150` urban `selfPaidLiturgies`):** **`0 gp` treasury upfront** (funded by *Gewerken*), **`1,000.33 gp/mo` net cash** (`567.00` miners + `133.33` farmers + `300.00` *Bergstadt*), **`2,600.00 gp/mo` Campaign XP**, **Morale `+2` (`F = 1,300/1,500 = 0.87`)**, and a growing Class VI → IV market hub!

### 7.5 Edge-Case Checks
- **Zero Families (`0` miners):** `0 gp` revenue, `0 gp` expenses; `FreedomMoraleBreakdown` returns `null` (never `NaN`).
- **`100%` Church-Owned Surface Hex + Crown *Bergregal* Silver Mine (T3):** Crown collects `Zehnt + Mint = 2.63 gp/fam`; Church Estate side-readout collects `Erbkux = 0.26 gp/fam` alongside church peasant dues; Territorial Lord collects `2 gp` Tax and pays Garrison — zero double-counting.
- **Small `1-mi` Hexes (`Civilized` cap `38.89`):** Mines exceeding a single `1-mi` hex's residential cap either spread miner households across adjacent `1-mi` hexes or incorporate a *Bergstadt* (`SettlementRecord`).

---

## 8. Stage 9 Software Data-Model Hooks & GM Adjudications (Ratified 2026-11-29)

### Proposed Stage 9 Data-Model Hooks (for Schema v7 when Authorized)
- **`MineRecord` (coordinate-anchored entity parallel to `SettlementRecord` / `GeoFeatureRecord`):**
  - `id`, `name`, `anchorCoord: { x, y }`, `depositType` (11 types), `laborRegime` (`'dwarf_bta' | 'human_seasonal' | 'human_full_time' | 'work_gang'`), `charterTier` (`1 | 2 | 3 | 4`), `regalianDomainId` (nullable → territorial owner), `surfaceOwnerMode` (`'territorial_lord' | 'church' | 'custom_domain'`), `assignedFamilies`, `sustainableCapacity`, `depositReserves`, `industrialImprovementBonus` (`0..1` early-timeline human, `0..2` late-medieval human, `0..4` dwarf), `isShallowPhase`, `linkedSettlementId`, `manualRevenueOverride`.
- **`MiningRulesConfig` (all coefficients & GM-ratified toggles configurable):**
  - `humanGrossMultiplier` (`0.70`)
  - `seasonalFarmShare` (`0.50`)
  - `seasonalAgCapSlot` (`1.0 | 0.5`, default `1.0` — toggleable between full and half agricultural cap slot)
  - `defaultCharterTierMode` (`'split_t2_t3' | 'all_t1'`, default `'split_t2_t3'` — Tier 2 Iron/Copper/Stone, Tier 3 Silver/Gold/Gems/Salt)
  - `bergregalPreset` (`'saxon_german' | 'bohemian_1300' | 'custom'`, default `'saxon_german'` — UI must display concise historical/fiscal descriptions for each preset):
    - `'saxon_german'`: `zehntRate = 0.10`, `mintPreemptionRate = 0.05`, `erbkuxShare = 4 / 128`
    - `'bohemian_1300'`: `zehntRate = 0.125`, `mintPreemptionRate = 0.10`, `erbkuxShare = 4 / 128`
  - `enableQuarryTransportFriction` (`boolean`, default `true` — toggleable upon campaign map/view setup; when enabled, applies `quarryLandlockedPenalty = 0.50` on Standard Stone and `-2 gp` on Prized Stone unless river/sea or `<= 24` mi from Town/Castle build)
  - `woodlandSustainableCap` (`100` FT / `200` Seasonal smelters in forested hexes)
  - `humanHydraulicTechUnlocked` (`boolean`, default `true` — campaign-timeline toggle for human water-powered blast furnaces & stamp-mills: `true` caps human improvements at `+2 gp` FT / `+1 gp` Seasonal; `false` caps humans at `+1 gp` max; **Dwarves always have them unlocked up to `+4 gp`**)
  - `enableBergrechtCharters` (`true`), `enableDespoiling` (`true`).

### GM Adjudication Record (Ratified 2026-11-29)
1. **Default Human Mining Efficiency:** **Ratified — `0.70×` Dwarf Gross** (`FT_LR 9–17`, `Seas_LR 5–8`).
2. **Seasonal *Bergsmän* Agricultural Cap Deduction:** **Ratified — Toggleable (`1.0` default / `0.5` optional)** agricultural cap slot per Seasonal family.
3. **Arrat Default *Bergrecht* Charter Tier:** **Ratified — Split defaults** (Tier 2 *Bergordnung* for Iron/Copper/Stone; Tier 3 *Bergfreiheit* for Silver/Gold/Gems/Salt; overridable per mine).
4. **Crown *Bergregal* Royalty Split:** **Ratified — Selectable preset toggle** (Saxon/German `10%` *Zehnt* + `5%` Mint Preemption default vs. Bohemian `12.5%` *Urbura* + `10%` Mint Preemption, both with `4/128` *Erbkux*), with **clear inline UI descriptions** of each option so the GM can make informed decisions.
5. **Quarry Transport Friction:** **Ratified — Toggleable option upon campaign map/view setup** (`enableQuarryTransportFriction`, default `true` → `-50%` landlocked Standard Stone / `-2 gp` Prized unless river/sea or `≤ 24` mi from Town/Castle build; when `false`, flat `FT_LR 9` / `Seas_LR 5`).
6. **Woodland Charcoal Sustainability Cap:** **Ratified — `100` FT / `200` Seasonal smelters** sustainable in forested hexes via managed coppice before `BtA` p. 216 Despoiling triggers.
7. **Human Industrial Improvement Cap:** **Ratified — `+2 gp` Full-Time / `+1 gp` Seasonal at `33 gp × Capacity` (vs. Dwarven `+4 gp`), with campaign-timeline tech gating:** whether humans have water-powered blast furnaces and stamp-mills unlocked depends on the campaign timeline (`humanHydraulicTechUnlocked`), whereas **Dwarves in the setting always have them available** (`+4 gp` ceiling).
