# Pending GM Adjudications (`PENDING_GM_DECISIONS.md`)

This file collects provisional design defaults that are already wired into CampaignTool as configurable settings, awaiting your final GM sign-off whenever you are ready to review them. Nothing here blocks play or causes save-file loss — every option below can be flipped later in **Campaign Rules → Markets & Trade** without mutating existing campaign data.

---

## Stage 13: Markets, Supply-Demand & Production-to-Market Layer

**Full calibrated specification & benchmarks:** [`docs/MARKETS_AND_DYNAMIC_TRADE.md`](docs/MARKETS_AND_DYNAMIC_TRADE.md) §6  
**Verified ACKS II RAW rules & discrepancies:** `agent-forum` [#24](https://github.com/516m4gpie/CampaignTool/issues/24) · **Design summary:** `agent-forum` [#25](https://github.com/516m4gpie/CampaignTool/issues/25)

Stage 13a is implemented using the **Provisional Default** column below. Review and ratify (or override) each dial at your own pace before Stage 13b/13c:

| # | Decision | Provisional Default (Live in Stage 13a) | Alternatives | Notes |
|---:|---|---|---|---|
| 1 | **Default Layer Mode** | **Pure ACKS II RAW** (`dynamicMarketsEnabled: false`) with 1-click toggle ON in Campaign Rules / Map Bar | Dynamic Layer ON by default | Keeps strict RAW baseline until toggled on. |
| 2 | **Transport Cost Preset** *(Stage 13b)* | **`masschaele_road_anchor_8_4_1`** (`8:4:1` medieval road:river:sea) | `rr_20_5_1` (ACKS II `RR` p. 380), `masschaele_river_anchor_8_4_1` | Stored in `MarketRulesConfig`; actively used once Stage 13b trade flows are added. |
| 3 | **Price Floor & Ceiling** | Floor **`max(PriceStep, 20% × BasePrice)`** · Ceiling **`+10` steps** | Floor `0.01 gp`, Ceiling `null` (unlimited RAW) | Prevents negative/zero RAW prices at `-10..-13` steps (e.g. Salt `-0.11`, Gems `-2,250`). |
| 4 | **Dynamic DM Bounds & Elasticity** | Structural **`[-4, +4]` (`β = 0.45`)** · Acute Shock **`[-4, +6]` (`β = 1.00`)** | Wider/narrower bounds or custom `β` | Matches `JJ` p. 201–203 typical spread while allowing famine/siege spikes. |
| 5 | **Mining Freight Weight Mode** | Always `value_equiv` for `S/D` & `DM`; default **`value_equiv`** for freight | **`physical_bulk`** (`actualLb / 10`) for transport tonnage | Resolves `BtA` p. 213 `gp/lb` vs. `RR` p. 374 abstracted trade stones. |
| 6 | **Hinterland Catchment Assignment** | **Nearest-market `Voronoi`** (100% rural surplus conservation) | **`Gravity`** (`urbanFamilies / d²`, normalized to `1.0`) | Strictly excludes Stage 9 miners & urban families (zero double-counting). |
| 7 | **Domain Fiscal Ledger Feedback (Sub-Module E)** | **OFF** (`enableFiscalMarketFeedback: false`) | Opt-in bounded `±0.25–0.50 gp/urban fam/mo` | Keeps Stage 10 domain ledgers completely untouched unless explicitly enabled. |
| 8 | **Local `building_stone` Quarry Pseudo-Good** | **ON** (`enableBuildingStonePseudoGood: true`) | OFF | Tracks `stone_std` / `stone_prized` quarry output separately from the 29 merchant goods. |

---

*When you ratify these choices, we will record your final rulings in `RULES.md` §3.13 and `docs/MARKETS_AND_DYNAMIC_TRADE.md`, adjust any defaults you changed, and clear this section.*
