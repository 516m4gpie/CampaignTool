import { createDefaultTradeRouteRecord, MARKET_CLASS_DETAILS, type TradeRouteRecord } from './marketTypes';
import { buildRoadNetwork, shortestRoadPaths, type RoadNetworkInput } from './roadNetwork';
import { marketPairKey, type TradeRouteEndpointInfo, type TradeRouteValidation } from './tradeRoutes';

interface MarketRoad {
  route: TradeRouteRecord;
  distanceMiles: number;
}

/** Read-only market links. Never feed these back into the physical network or campaign saves. */
export function discoverMarketRoads(
  input: RoadNetworkInput,
  endpoints: ReadonlyMap<string, TradeRouteEndpointInfo>,
  mappedValidations: ReadonlyMap<string, TradeRouteValidation>,
): MarketRoad[] {
  const links: MarketRoad[] = [];
  const active = Array.from(endpoints.values()).filter(e => e.hasActiveMarket);
  if (active.length < 2) return links;
  const network = buildRoadNetwork(input);
  const markets = active.filter(e => network.has(e.settlementId))
    .sort((a, b) => a.settlementId.localeCompare(b.settlementId));
  if (markets.length < 2) return links;

  // Preserve direct routes and all their GM settings. Only an actually shorter
  // land path warrants another candidate. Water routes compete separately.
  const direct = new Map<string, number>();
  const ids = new Set(input.hexRoads?.map(r => r.id));
  for (const route of input.tradeRoutes ?? []) {
    ids.add(route.id);
    const v = mappedValidations.get(route.id);
    if (v?.status !== 'valid' || v.rangeKind !== 'road') continue;
    const pair = marketPairKey(route.fromSettlementId, route.toSettlementId);
    direct.set(pair, Math.min(direct.get(pair) ?? Infinity, v.distanceMiles));
  }

  for (let i = 0; i < markets.length - 1; i++) {
    const from = markets[i]!;
    const start = network.get(from.settlementId)!;
    const paths = shortestRoadPaths(new Map([[from.settlementId, start]]),
      MARKET_CLASS_DETAILS[from.marketClass].roadRangeMiles);
    for (let j = i + 1; j < markets.length; j++) {
      const to = markets[j]!;
      const end = network.get(to.settlementId)!;
      const path = paths.get(end);
      if (!path || path.miles <= 0 || path.miles > MARKET_CLASS_DETAILS[to.marketClass].roadRangeMiles + 1e-9) continue;
      const pair = marketPairKey(from.settlementId, to.settlementId);
      if (path.miles + 1e-9 >= (direct.get(pair) ?? Infinity)) continue;

      let id = 'auto-land:' + pair;
      while (ids.has(id)) id += '_';
      const route = createDefaultTradeRouteRecord({ id, fromSettlementId: from.settlementId, toSettlementId: to.settlementId });
      // Reconstruct the actual bends and crossings. A road cut into multiple
      // edges still contributes its risk once and its capacity is a bottleneck.
      const seen = new Set<TradeRouteRecord>();
      let current = end;
      while (current !== start) {
        const { previous, via } = paths.get(current)!;
        if (via?.mode === 'trail') route.mode = 'trail';
        if (via && 'riskPct' in via && !seen.has(via)) {
          seen.add(via);
          route.riskPct += (1 - route.riskPct) * via.riskPct;
          if (via.capacityStPerMonthOverride !== null) {
            route.capacityStPerMonthOverride = Math.min(route.capacityStPerMonthOverride ?? Infinity, via.capacityStPerMonthOverride);
          }
        }
        current = previous!;
        if (current !== start) route.waypoints.push(current.point);
      }
      route.waypoints.reverse();
      links.push({ route, distanceMiles: path.miles });
    }
  }
  return links;
}
