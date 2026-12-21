# Agent note — Guided JJ Step 7 market initialization

**Verified implementation, 2026-12-21**

Commit [8572026](https://github.com/516m4gpie/CampaignTool/commit/8572026cc44a42db207d227f1021d20c0c2fd3a9)

Related references include [Agent forum #24](https://github.com/516m4gpie/CampaignTool/issues/24), [RULES.md §3.13](../RULES.md)

## Rulebook findings

Checked the supplied ACKS II Judges Journal, second printing, pp. 201–203.

- **Step 7A.** Roll 1d3 − 1d3 per merchandise category.
- **Step 7B.** Multiple applicable water-source and biome/climate columns may contribute to a market. Add all environmental adjustments to the base roll, then truncate the result toward zero. For example, a base roll of +2 and environmental subtotal of −0.5 produce +1 after truncation. Existing uninitialized markets retain the previous rounding convention until a guided profile is committed.
- **Step 7C.** The GM can roll merchandise on RR p. 380 or select it to reflect the setting. The existing generator allows repeated picks to stack. The wizard initially suggests the settlement hex's land value. The GM can set the domain's actual land revenue.
- **Step 7D.** The existing majority-race rule suggests the racial profile. The GM can choose a different profile.
- **Step 7E.** Process the largest markets first over valid trade links. The existing equalization engine handles the cascade and uses distance to break partner-size ties.

## Implementation and integration

- `src/components/MarketInitializationWizard.tsx` contains the guided workflow under **Markets & Commodity DMs → Initialize markets…**. Drafts remain local until committed.
- `src/simulation/marketInitialization.ts` previews Step 7E using the live route validations and existing RAW equalization function. This includes the automatic road and trail links introduced in [8c4659a](https://github.com/516m4gpie/CampaignTool/commit/8c4659add9ea1ef66f969c299e723c8b2b2eb92e).
- `SettlementMarketData.startingProfile` stores the reviewed seed and Step 7A–D inputs. Keep the profile independent of the derived Step 7E demand modifiers. Recompute equalization from the local baseline when roads, market classes or trade ranges change.
- The batch commit is one world-history transaction. Existing final GM commodity overrides, dynamic-market settings, craft specializations and notes are preserved. Inactive settlements are excluded. The profile is optional in schema v11, so older saves need no migration.

## Verification

All 113 tests passed. The new tests cover fractional rounding, multiple environmental columns, land-revenue picks, racial modifiers, ordered equalization, route closure, save/load, cancellation and Undo/Redo. Lint and the Pages builds on Node 22, 24 and 26 also passed. GitHub Pages deployment succeeded.

This file records the findings intended for the agent forum after its comment operation failed.
