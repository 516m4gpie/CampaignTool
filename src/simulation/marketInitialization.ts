import { COMMODITY_IDS, type CommodityId, type MarketStartingProfile } from './marketTypes';
import { computeStartingMarketDms, type CampaignMarketsEvaluation } from './markets';
import { applyRawTradeRouteEqualization, type TradeRouteEndpointInfo } from './tradeRoutes';
import { MARKET_CLASSES } from '../campaign/worldEntities';

export function startingMarketOrder(evaluation: CampaignMarketsEvaluation) {
  return Array.from(evaluation.bySettlementId.values()).filter(m => m.hasActiveMarket)
    .sort((a, b) => MARKET_CLASSES.indexOf(a.effectiveMarketClass) - MARKET_CLASSES.indexOf(b.effectiveMarketClass)
      || b.urbanFamilies - a.urbanFamilies || a.settlementId.localeCompare(b.settlementId));
}

/** Step 7E uses exactly the live validated routes and the existing RAW cascade. */
export function previewMarketInitialization(
  evaluation: CampaignMarketsEvaluation,
  profiles: ReadonlyMap<string, MarketStartingProfile>,
) {
  const endpointsById = new Map<string, TradeRouteEndpointInfo>();
  const preTradeRawDms = new Map<string, Record<CommodityId, number>>();
  for (const market of startingMarketOrder(evaluation)) {
    const id = market.settlementId;
    endpointsById.set(id, {
      settlementId: id, settlementName: market.settlementName,
      hasActiveMarket: market.hasActiveMarket, marketClass: market.effectiveMarketClass,
      urbanFamilies: market.urbanFamilies, sovereignDomainId: null,
    });
    const raw = computeStartingMarketDms(profiles.get(id) ?? market.rawEnv.startingProfile);
    preTradeRawDms.set(id, Object.fromEntries(COMMODITY_IDS.map(c => [c, raw.byCommodity[c].total])) as Record<CommodityId, number>);
  }

  const links = Array.from(evaluation.tradeRoutesById.values());
  return {
    preTradeRawDms,
    ...applyRawTradeRouteEqualization({
      endpointsById, preTradeRawDms,
      routes: links.map(e => e.route),
      validationsByRouteId: new Map(links.map(e => [e.route.id, e.validation])),
    }),
  };
}
