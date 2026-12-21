import { MARKET_CLASSES, type MarketClass, type SettlementRecord } from '../campaign/worldEntities';
import {
  COMMODITY_BY_ID,
  COMMODITY_IDS,
  DEFAULT_MARKET_RULES,
  MARKET_CLASS_DETAILS,
  TRADE_ROUTE_MODE_BY_ID,
  type CommodityId,
  type MarketRulesConfig,
  type TradeRouteMode,
  type TradeRouteRecord,
  type TradeRouteWaypoint,
  type TransportCostPreset,
} from './marketTypes';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round4(value: number): number {
  const r = Math.round(value * 10000) / 10000;
  return r === 0 ? 0 : r;
}

/** Market Class size rank: Class I = 1 (largest) .. Class VI = 6 (smallest). */
export function getMarketClassRank(marketClass: MarketClass): number {
  const idx = MARKET_CLASSES.indexOf(marketClass);
  return idx >= 0 ? idx + 1 : 6;
}

// ---------------------------------------------------------------------------
// 1. Trade Route Geometry & JJ p. 203 Range of Trade Validation
// ---------------------------------------------------------------------------

export function computeTradeRoutePolyline(
  route: Pick<TradeRouteRecord, 'fromSettlementId' | 'toSettlementId' | 'waypoints'>,
  settlementById: ReadonlyMap<string, Pick<SettlementRecord, 'x' | 'y'>>,
): TradeRouteWaypoint[] {
  const from = settlementById.get(route.fromSettlementId);
  const to = settlementById.get(route.toSettlementId);
  if (!from || !to) return [];
  return [
    { x: from.x, y: from.y },
    ...route.waypoints.map((wp) => ({ x: wp.x, y: wp.y })),
    { x: to.x, y: to.y },
  ];
}

export function computeTradeRouteDistanceMiles(
  route: Pick<
    TradeRouteRecord,
    'fromSettlementId' | 'toSettlementId' | 'waypoints' | 'distanceMilesOverride'
  >,
  settlementById: ReadonlyMap<string, Pick<SettlementRecord, 'x' | 'y'>>,
  pixelsPerMile: number,
): number {
  if (
    route.distanceMilesOverride !== null &&
    Number.isFinite(route.distanceMilesOverride) &&
    route.distanceMilesOverride > 0
  ) {
    return Math.round(route.distanceMilesOverride * 10) / 10;
  }
  const pts = computeTradeRoutePolyline(route, settlementById);
  if (pts.length < 2) return 0;
  let pxLen = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    pxLen += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const ppm = Math.max(0.001, pixelsPerMile);
  return Math.round((pxLen / ppm) * 10) / 10;
}

export type TradeRouteStatus = 'valid' | 'closed' | 'out_of_range' | 'inactive_market';

export interface TradeRouteEndpointInfo {
  settlementId: string;
  settlementName: string;
  marketClass: MarketClass;
  urbanFamilies: number;
  hasActiveMarket: boolean;
  sovereignDomainId: string | null;
}

export interface TradeRouteValidation {
  routeId: string;
  status: TradeRouteStatus;
  inRange: boolean;
  distanceMiles: number;
  isDistanceOverridden: boolean;
  rangeKind: 'road' | 'water';
  fromRangeMiles: number;
  toRangeMiles: number;
  bindingRangeMiles: number;
  bindingSettlementId: string;
  isCustomsUnion: boolean;
  reason: string;
}

/**
 * Validates a mapped trade route against JJ p. 203 Range of Trade rules:
 * both markets must be active and within each other's Road or Water Range of Trade
 * (the smaller market's range binds; Class III road range = 96 mi / 16 hexes).
 */
export function evaluateTradeRouteValidation(params: {
  route: TradeRouteRecord;
  from: TradeRouteEndpointInfo;
  to: TradeRouteEndpointInfo;
  distanceMiles: number;
}): TradeRouteValidation {
  const { route, from, to, distanceMiles } = params;
  const modeMeta = TRADE_ROUTE_MODE_BY_ID[route.mode];
  const fromDetails = MARKET_CLASS_DETAILS[from.marketClass];
  const toDetails = MARKET_CLASS_DETAILS[to.marketClass];
  const fromRangeMiles =
    modeMeta.rangeKind === 'water' ? fromDetails.waterRangeMiles : fromDetails.roadRangeMiles;
  const toRangeMiles =
    modeMeta.rangeKind === 'water' ? toDetails.waterRangeMiles : toDetails.roadRangeMiles;
  const bindingRangeMiles = Math.min(fromRangeMiles, toRangeMiles);
  const bindingSettlementId =
    fromRangeMiles <= toRangeMiles ? from.settlementId : to.settlementId;
  const bindingName = fromRangeMiles <= toRangeMiles ? from.settlementName : to.settlementName;

  const sameSovereign =
    from.sovereignDomainId !== null && from.sovereignDomainId === to.sovereignDomainId;
  const isCustomsUnion =
    route.customsUnionOverride !== null ? route.customsUnionOverride : sameSovereign;
  const isDistanceOverridden = route.distanceMilesOverride !== null;
  const inRange = distanceMiles <= bindingRangeMiles + 1e-6;

  if (!route.isActive) {
    return {
      routeId: route.id,
      status: 'closed',
      inRange,
      distanceMiles,
      isDistanceOverridden,
      rangeKind: modeMeta.rangeKind,
      fromRangeMiles,
      toRangeMiles,
      bindingRangeMiles,
      bindingSettlementId,
      isCustomsUnion,
      reason: 'Closed / blockaded by GM',
    };
  }

  if (!from.hasActiveMarket || !to.hasActiveMarket) {
    const missing = !from.hasActiveMarket ? from.settlementName : to.settlementName;
    return {
      routeId: route.id,
      status: 'inactive_market',
      inRange,
      distanceMiles,
      isDistanceOverridden,
      rangeKind: modeMeta.rangeKind,
      fromRangeMiles,
      toRangeMiles,
      bindingRangeMiles,
      bindingSettlementId,
      isCustomsUnion,
      reason: `${missing} lacks an active market (<75 fam, unfortified)`,
    };
  }

  if (!inRange) {
    return {
      routeId: route.id,
      status: 'out_of_range',
      inRange: false,
      distanceMiles,
      isDistanceOverridden,
      rangeKind: modeMeta.rangeKind,
      fromRangeMiles,
      toRangeMiles,
      bindingRangeMiles,
      bindingSettlementId,
      isCustomsUnion,
      reason: `Exceeds JJ p. 203 ${modeMeta.rangeKind} range (${distanceMiles.toFixed(1)} mi > ${bindingRangeMiles} mi bound by ${bindingName})`,
    };
  }

  return {
    routeId: route.id,
    status: 'valid',
    inRange: true,
    distanceMiles,
    isDistanceOverridden,
    rangeKind: modeMeta.rangeKind,
    fromRangeMiles,
    toRangeMiles,
    bindingRangeMiles,
    bindingSettlementId,
    isCustomsUnion,
    reason: `Active ${modeMeta.shortLabel} trade route (${distanceMiles.toFixed(1)} / ${bindingRangeMiles} mi)`,
  };
}

// ---------------------------------------------------------------------------
// 2. Pure ACKS II RAW Trade Route DM Equalization (JJ p. 203)
// ---------------------------------------------------------------------------

export interface RawEqualizationRouteSummary {
  routeId: string;
  largerSettlementId: string | null;
  shiftedCommodities: number;
  equalSize: boolean;
}

export interface RawTradeEqualizationResult {
  postTradeRawDmBySettlement: Map<string, Record<CommodityId, number>>;
  equalizationDeltaBySettlement: Map<string, Record<CommodityId, number>>;
  appliedByRouteId: Map<string, RawEqualizationRouteSummary>;
}

/**
 * Applies exact ACKS II JJ p. 203 Trade Route DM Equalization:
 * - Processes markets largest-first (Class I -> VI, then urbanFamilies desc, then ID),
 *   working outward to each direct active in-range partner (largest partner first, then closest).
 * - Larger -> smaller shifts smaller's DM 2 points closer (clamped at equality).
 * - Equal Market Class shifts each market's DM 1 point closer (no crossing when |diff| === 1).
 */
export function applyRawTradeRouteEqualization(params: {
  endpointsById: ReadonlyMap<string, TradeRouteEndpointInfo>;
  preTradeRawDms: ReadonlyMap<string, Record<CommodityId, number>>;
  routes: readonly TradeRouteRecord[];
  validationsByRouteId: ReadonlyMap<string, TradeRouteValidation>;
}): RawTradeEqualizationResult {
  const { endpointsById, preTradeRawDms, routes, validationsByRouteId } = params;

  const currentDms = new Map<string, Record<CommodityId, number>>();
  for (const [id, dms] of preTradeRawDms.entries()) {
    currentDms.set(id, { ...dms });
  }

  const validRoutes = routes.filter(
    (r) =>
      validationsByRouteId.get(r.id)?.status === 'valid' &&
      endpointsById.has(r.fromSettlementId) &&
      endpointsById.has(r.toSettlementId),
  );

  // Deduplicate parallel routes between the same settlement pair for RAW equalization
  // (JJ p. 203 defines one equalization pass per connected market pair, picking the shortest valid link).
  const pairBestRoute = new Map<string, { route: TradeRouteRecord; dist: number }>();
  for (const route of validRoutes) {
    const a = route.fromSettlementId;
    const b = route.toSettlementId;
    const pairKey = a < b ? `${a}|${b}` : `${b}|${a}`;
    const dist = validationsByRouteId.get(route.id)?.distanceMiles ?? Infinity;
    const prev = pairBestRoute.get(pairKey);
    if (!prev || dist < prev.dist || (dist === prev.dist && route.id < prev.route.id)) {
      pairBestRoute.set(pairKey, { route, dist });
    }
  }

  const uniqueEdges = Array.from(pairBestRoute.values());

  // Sort markets largest-first per JJ p. 203
  const orderedMarkets = Array.from(endpointsById.values()).sort((a, b) => {
    const rankDiff = getMarketClassRank(a.marketClass) - getMarketClassRank(b.marketClass);
    if (rankDiff !== 0) return rankDiff;
    if (b.urbanFamilies !== a.urbanFamilies) return b.urbanFamilies - a.urbanFamilies;
    return a.settlementId.localeCompare(b.settlementId);
  });

  const processedPairs = new Set<string>();
  const appliedByRouteId = new Map<string, RawEqualizationRouteSummary>();

  for (const hub of orderedMarkets) {
    const incident = uniqueEdges
      .filter(
        ({ route }) =>
          route.fromSettlementId === hub.settlementId ||
          route.toSettlementId === hub.settlementId,
      )
      .map(({ route, dist }) => {
        const partnerId =
          route.fromSettlementId === hub.settlementId
            ? route.toSettlementId
            : route.fromSettlementId;
        const partner = endpointsById.get(partnerId)!;
        const pairKey =
          hub.settlementId < partnerId
            ? `${hub.settlementId}|${partnerId}`
            : `${partnerId}|${hub.settlementId}`;
        return { route, dist, partner, pairKey };
      })
      .filter((item) => !processedPairs.has(item.pairKey))
      .sort((a, b) => {
        const rankDiff =
          getMarketClassRank(a.partner.marketClass) -
          getMarketClassRank(b.partner.marketClass);
        if (rankDiff !== 0) return rankDiff;
        if (b.partner.urbanFamilies !== a.partner.urbanFamilies) {
          return b.partner.urbanFamilies - a.partner.urbanFamilies;
        }
        if (a.dist !== b.dist) return a.dist - b.dist;
        return a.route.id.localeCompare(b.route.id);
      });

    for (const { route, partner, pairKey } of incident) {
      processedPairs.add(pairKey);
      const dmHub = currentDms.get(hub.settlementId);
      const dmPartner = currentDms.get(partner.settlementId);
      if (!dmHub || !dmPartner) continue;

      const hubRank = getMarketClassRank(hub.marketClass);
      const partnerRank = getMarketClassRank(partner.marketClass);
      let shiftedCommodities = 0;

      if (hubRank < partnerRank) {
        // Hub is strictly larger class -> shift partner 2 points closer to hub (clamped at equality)
        for (const id of COMMODITY_IDS) {
          const diff = dmHub[id] - dmPartner[id];
          if (diff === 0) continue;
          const step = Math.sign(diff) * Math.min(2, Math.abs(diff));
          dmPartner[id] = dmPartner[id] + step;
          shiftedCommodities += 1;
        }
        appliedByRouteId.set(route.id, {
          routeId: route.id,
          largerSettlementId: hub.settlementId,
          shiftedCommodities,
          equalSize: false,
        });
      } else if (partnerRank < hubRank) {
        for (const id of COMMODITY_IDS) {
          const diff = dmPartner[id] - dmHub[id];
          if (diff === 0) continue;
          const step = Math.sign(diff) * Math.min(2, Math.abs(diff));
          dmHub[id] = dmHub[id] + step;
          shiftedCommodities += 1;
        }
        appliedByRouteId.set(route.id, {
          routeId: route.id,
          largerSettlementId: partner.settlementId,
          shiftedCommodities,
          equalSize: false,
        });
      } else {
        // Equal Market Class -> each shifts 1 point closer if separated by >= 2 points (no crossing)
        for (const id of COMMODITY_IDS) {
          const diff = dmHub[id] - dmPartner[id];
          if (Math.abs(diff) < 2) continue;
          const sgn = Math.sign(diff);
          dmHub[id] = dmHub[id] - sgn;
          dmPartner[id] = dmPartner[id] + sgn;
          shiftedCommodities += 1;
        }
        appliedByRouteId.set(route.id, {
          routeId: route.id,
          largerSettlementId: null,
          shiftedCommodities,
          equalSize: true,
        });
      }
    }
  }

  const equalizationDeltaBySettlement = new Map<string, Record<CommodityId, number>>();
  for (const [id, pre] of preTradeRawDms.entries()) {
    const post = currentDms.get(id) ?? pre;
    const delta = {} as Record<CommodityId, number>;
    for (const cId of COMMODITY_IDS) {
      const d = post[cId] - pre[cId];
      delta[cId] = d === 0 ? 0 : d;
    }
    equalizationDeltaBySettlement.set(id, delta);
  }

  return {
    postTradeRawDmBySettlement: currentDms,
    equalizationDeltaBySettlement,
    appliedByRouteId,
  };
}

// ---------------------------------------------------------------------------
// 3. Optional Sub-Module B: Transport-Cost-Bounded Dynamic Trade Flows
//    (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.3 & §5.2; RR p. 372, 380; Masschaele; Munro)
// ---------------------------------------------------------------------------

/**
 * Freight rate in gp / stone / mile by transport mode and preset.
 * Pure RAW default (`rr_20_5_1`, RR p. 380): 1.25 cp (0.0125 gp) per 24 mi road / 96 mi river / 480 mi sea.
 */
export function getFreightRateGpPerStMi(
  mode: TradeRouteMode,
  preset: TransportCostPreset = 'rr_20_5_1',
): number {
  const isLand = mode === 'road' || mode === 'trail';
  if (preset === 'masschaele_road_anchor_8_4_1') {
    if (isLand) return 0.0125 / 24;
    if (mode === 'river') return 0.0125 / 48;
    return 0.0125 / 192;
  }
  if (preset === 'masschaele_river_anchor_8_4_1') {
    if (isLand) return 0.0125 / 48;
    if (mode === 'river') return 0.0125 / 96;
    return 0.0125 / 384;
  }
  // Pure ACKS II RAW default (`rr_20_5_1` & `custom` fallback): RR p. 380
  if (isLand) return 0.0125 / 24;
  if (mode === 'river') return 0.0125 / 96;
  return 0.0125 / 480;
}

/** Import tariff in gp / stone (RR p. 372: 0% grain, 5% common, 20% precious; 0 in customs union or Cl.VI). */
export function computeImportTariffGpPerSt(params: {
  commodityId: CommodityId;
  destMarketClass: MarketClass;
  isCustomsUnion: boolean;
}): number {
  if (params.isCustomsUnion || params.commodityId === 'grain_vegetables') return 0;
  const details = MARKET_CLASS_DETAILS[params.destMarketClass];
  const meta = COMMODITY_BY_ID[params.commodityId];
  const pct = meta.tier === 'precious' ? details.preciousTariffPct : details.commonTariffPct;
  return round4((pct / 100) * meta.basePriceGp);
}

export interface RouteArbitrageBreakdown {
  freightGpPerSt: number;
  tariffGpPerSt: number;
  riskGpPerSt: number;
  totalWedgeGpPerSt: number;
  netMarginGpPerSt: number;
}

/**
 * Evaluates effective arbitrage margin (gp/st) from source -> dest along a single trade route
 * (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.3).
 */
export function computeRouteArbitrageMargin(params: {
  commodityId: CommodityId;
  sourcePriceGp: number;
  destPriceGp: number;
  mode: TradeRouteMode;
  distanceMiles: number;
  destMarketClass: MarketClass;
  isCustomsUnion: boolean;
  riskPct: number;
  transportCostPreset: TransportCostPreset;
  /** Optional physical weight multiplier (> 1 or < 1 only when freightWeightMode === 'physical_bulk'). */
  physicalWeightFactor?: number;
}): RouteArbitrageBreakdown {
  const meta = COMMODITY_BY_ID[params.commodityId];
  const rate = getFreightRateGpPerStMi(params.mode, params.transportCostPreset);
  const weightFactor = Math.max(0.01, params.physicalWeightFactor ?? 1.0);
  const freightGpPerSt = round4(rate * params.distanceMiles * weightFactor);
  const tariffGpPerSt = computeImportTariffGpPerSt({
    commodityId: params.commodityId,
    destMarketClass: params.destMarketClass,
    isCustomsUnion: params.isCustomsUnion,
  });
  const insuredPrice = Math.max(meta.priceStepGp, params.sourcePriceGp);
  const riskGpPerSt = round4(Math.max(0, params.riskPct) * insuredPrice);
  const totalWedgeGpPerSt = round4(freightGpPerSt + tariffGpPerSt + riskGpPerSt);
  const netMarginGpPerSt = round4(params.destPriceGp - params.sourcePriceGp - totalWedgeGpPerSt);
  return {
    freightGpPerSt,
    tariffGpPerSt,
    riskGpPerSt,
    totalWedgeGpPerSt,
    netMarginGpPerSt,
  };
}

export interface TradeRouteCommodityFlow {
  commodityId: CommodityId;
  /** Direction of positive cargo shipment along the route. */
  direction: 'from_to' | 'to_from';
  sourceSettlementId: string;
  destSettlementId: string;
  flowStPerMonth: number;
  freightGpPerSt: number;
  tariffGpPerSt: number;
  riskGpPerSt: number;
  netMarginGpPerSt: number;
}

export interface DynamicTradeFlowSettlementInput {
  settlementId: string;
  marketClass: MarketClass;
  supplySt: Record<CommodityId, number>;
  demandSt: Record<CommodityId, number>;
  physicalMiningSt?: Record<CommodityId, number>;
}

export interface DynamicTradeFlowsResult {
  /** Post-trade effective supply per settlement & commodity. */
  effectiveSupplyBySettlement: Map<string, Record<CommodityId, number>>;
  /** Signed net trade inflow (+) / outflow (-) in st/mo per settlement & commodity. */
  netFlowBySettlement: Map<string, Record<CommodityId, number>>;
  /** Active non-zero monthly commodity flows per route ID. */
  flowsByRouteId: Map<string, TradeRouteCommodityFlow[]>;
  /** Total monthly cargo volume across all active flows on each route ID (st/mo). */
  totalVolumeByRouteId: Map<string, number>;
}

function quickDynamicDm(
  supplySt: number,
  demandSt: number,
  commodityId: CommodityId,
  rules: MarketRulesConfig,
): number {
  if (!Number.isFinite(demandSt) || demandSt <= 0) return 0;
  const eps =
    commodityId === 'grain_vegetables'
      ? rules.grainElasticityNet
      : COMMODITY_BY_ID[commodityId].priceElasticity;
  const r = clamp(Math.max(0, supplySt) / demandSt, 0.15, 6.0);
  const raw = (rules.structuralBeta * Math.log(r)) / (eps * Math.log(1.1));
  const clamped = clamp(Math.round(raw), rules.dmMinStructural, rules.dmMaxStructural);
  return clamped === 0 ? 0 : clamped;
}

function quickExpectedPriceGp(
  commodityId: CommodityId,
  dm: number,
  marketClass: MarketClass,
  rules: MarketRulesConfig,
): number {
  const meta = COMMODITY_BY_ID[commodityId];
  const classStep = MARKET_CLASS_DETAILS[marketClass].priceStepMod;
  let price = meta.basePriceGp + (dm + classStep) * meta.priceStepGp;
  if (rules.priceFloorPct !== null) {
    const floor = Math.max(meta.priceStepGp, rules.priceFloorPct * meta.basePriceGp);
    if (price < floor) price = floor;
  }
  if (rules.priceCeilingSteps !== null) {
    const ceiling = meta.basePriceGp + rules.priceCeilingSteps * meta.priceStepGp;
    if (price > ceiling) price = ceiling;
  }
  return round4(price);
}

const TOTAL_REF_DEMAND = COMMODITY_IDS.reduce(
  (acc, id) => acc + COMMODITY_BY_ID[id].referenceUrbanDemandStPerFamMo,
  0,
);

function getRouteCommodityMonthlyCap(
  route: TradeRouteRecord,
  commodityId: CommodityId,
  classA: MarketClass,
  classB: MarketClass,
): number {
  const meta = COMMODITY_BY_ID[commodityId];
  const share = meta.referenceUrbanDemandStPerFamMo / Math.max(1e-6, TOTAL_REF_DEMAND);
  if (route.capacityStPerMonthOverride !== null && route.capacityStPerMonthOverride > 0) {
    return Math.max(0.1, route.capacityStPerMonthOverride * Math.max(0.05, share * 4));
  }
  const smallerClass = getMarketClassRank(classA) >= getMarketClassRank(classB) ? classA : classB;
  // Monthly baseline turnover at Market Impact 3 for the smaller partner's class
  return Math.max(0.05, meta.baseStonesByClass[smallerClass] * 30 * 3);
}

/**
 * Runs the 12-month damped monotonic equilibrium solver (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.3 & §5.2)
 * across all active, valid trade routes when Sub-Module B (`enableDynamicTradeFlows`) is enabled.
 * Supports multi-edge competition (Munro 1999: piracy/war on sea routes shifts cargo onto overland routes).
 */
export function computeDynamicTradeFlows(params: {
  settlements: ReadonlyMap<string, DynamicTradeFlowSettlementInput>;
  routes: readonly TradeRouteRecord[];
  validationsByRouteId: ReadonlyMap<string, TradeRouteValidation>;
  rules?: MarketRulesConfig;
  iterations?: number;
}): DynamicTradeFlowsResult {
  const rules = params.rules ?? DEFAULT_MARKET_RULES;
  const kappa = clamp(rules.tradeDampingKappa, 0.05, 1.0);
  const iterations = Math.max(1, Math.min(24, Math.round(params.iterations ?? 12)));

  const validRoutes = params.routes.filter(
    (r) =>
      params.validationsByRouteId.get(r.id)?.status === 'valid' &&
      params.settlements.has(r.fromSettlementId) &&
      params.settlements.has(r.toSettlementId),
  );

  const effectiveSupplyBySettlement = new Map<string, Record<CommodityId, number>>();
  const netFlowBySettlement = new Map<string, Record<CommodityId, number>>();
  for (const [id, input] of params.settlements.entries()) {
    effectiveSupplyBySettlement.set(id, { ...input.supplySt });
    const zeroFlows = {} as Record<CommodityId, number>;
    for (const cId of COMMODITY_IDS) zeroFlows[cId] = 0;
    netFlowBySettlement.set(id, zeroFlows);
  }

  const flowsByRouteId = new Map<string, TradeRouteCommodityFlow[]>();
  const totalVolumeByRouteId = new Map<string, number>();
  for (const r of params.routes) {
    flowsByRouteId.set(r.id, []);
    totalVolumeByRouteId.set(r.id, 0);
  }

  if (validRoutes.length === 0) {
    return {
      effectiveSupplyBySettlement,
      netFlowBySettlement,
      flowsByRouteId,
      totalVolumeByRouteId,
    };
  }

  // Group parallel valid routes between the same unordered pair so commodities choose the best path (Munro 1999)
  const routesByPair = new Map<string, TradeRouteRecord[]>();
  for (const r of validRoutes) {
    const a = r.fromSettlementId;
    const b = r.toSettlementId;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const list = routesByPair.get(key) ?? [];
    list.push(r);
    routesByPair.set(key, list);
  }

  // Signed flow per route & commodity: positive = fromSettlementId -> toSettlementId, negative = reverse
  const signedFlow = new Map<string, number>();
  const edgeKey = (routeId: string, cId: CommodityId) => `${routeId}:${cId}`;

  const getPhysicalWeightFactor = (
    src: DynamicTradeFlowSettlementInput,
    cId: CommodityId,
  ): number => {
    if (rules.freightWeightMode !== 'physical_bulk') return 1.0;
    const phys = src.physicalMiningSt?.[cId] ?? 0;
    const sup = src.supplySt[cId] ?? 0;
    if (phys <= 0 || sup <= 0) return 1.0;
    return clamp(phys / sup, 0.01, 20);
  };

  for (const cId of COMMODITY_IDS) {
    const meta = COMMODITY_BY_ID[cId];

    const getSupplyFloor = (s: DynamicTradeFlowSettlementInput): number =>
      Math.min(s.supplySt[cId], 0.05 * s.demandSt[cId]);

    // Recompute current effective supplies from signed flows (exact: base + net)
    const getEffSupply = (settlementId: string): number => {
      const s = params.settlements.get(settlementId);
      if (!s) return 0;
      let net = 0;
      for (const r of validRoutes) {
        const f = signedFlow.get(edgeKey(r.id, cId)) ?? 0;
        if (f === 0) continue;
        if (r.fromSettlementId === settlementId) net -= f;
        else if (r.toSettlementId === settlementId) net += f;
      }
      return Math.max(getSupplyFloor(s), s.supplySt[cId] + net);
    };

    for (let iter = 0; iter < iterations; iter++) {
      for (const pairRoutes of routesByPair.values()) {
        // Evaluate each candidate route in both directions and pick the most profitable active path
        let bestRoute: TradeRouteRecord | null = null;
        let bestDirection: 1 | -1 = 1;
        let bestMargin = -Infinity;

        for (const r of pairRoutes) {
          const val = params.validationsByRouteId.get(r.id)!;
          const a = params.settlements.get(r.fromSettlementId)!;
          const b = params.settlements.get(r.toSettlementId)!;
          const sA = getEffSupply(a.settlementId);
          const sB = getEffSupply(b.settlementId);
          const dmA = quickDynamicDm(sA, a.demandSt[cId], cId, rules);
          const dmB = quickDynamicDm(sB, b.demandSt[cId], cId, rules);
          const pA = quickExpectedPriceGp(cId, dmA, a.marketClass, rules);
          const pB = quickExpectedPriceGp(cId, dmB, b.marketClass, rules);

          const mAB = computeRouteArbitrageMargin({
            commodityId: cId,
            sourcePriceGp: pA,
            destPriceGp: pB,
            mode: r.mode,
            distanceMiles: val.distanceMiles,
            destMarketClass: b.marketClass,
            isCustomsUnion: val.isCustomsUnion,
            riskPct: r.riskPct,
            transportCostPreset: rules.transportCostPreset,
            physicalWeightFactor: getPhysicalWeightFactor(a, cId),
          }).netMarginGpPerSt;

          if (mAB > bestMargin) {
            bestMargin = mAB;
            bestRoute = r;
            bestDirection = 1;
          }

          const mBA = computeRouteArbitrageMargin({
            commodityId: cId,
            sourcePriceGp: pB,
            destPriceGp: pA,
            mode: r.mode,
            distanceMiles: val.distanceMiles,
            destMarketClass: a.marketClass,
            isCustomsUnion: val.isCustomsUnion,
            riskPct: r.riskPct,
            transportCostPreset: rules.transportCostPreset,
            physicalWeightFactor: getPhysicalWeightFactor(b, cId),
          }).netMarginGpPerSt;

          if (mBA > bestMargin) {
            bestMargin = mBA;
            bestRoute = r;
            bestDirection = -1;
          }
        }

        // Decay non-selected parallel routes toward zero so diverted cargo shifts cleanly
        for (const r of pairRoutes) {
          if (r === bestRoute) continue;
          const k = edgeKey(r.id, cId);
          const cur = signedFlow.get(k) ?? 0;
          if (Math.abs(cur) > 1e-6) {
            signedFlow.set(k, cur * (1 - 0.5 * kappa));
          }
        }

        if (!bestRoute) continue;
        const k = edgeKey(bestRoute.id, cId);
        const curSigned = signedFlow.get(k) ?? 0;
        const a = params.settlements.get(bestRoute.fromSettlementId)!;
        const b = params.settlements.get(bestRoute.toSettlementId)!;
        const cap = getRouteCommodityMonthlyCap(bestRoute, cId, a.marketClass, b.marketClass);

        if (bestMargin > 0) {
          const src = bestDirection === 1 ? a : b;
          const dst = bestDirection === 1 ? b : a;
          const curInDir = curSigned * bestDirection;
          // Evaluate available supply excluding this route's current flow so multi-route hubs conserve mass
          const srcAvailExclThis = getEffSupply(src.settlementId) + curInDir;
          const dstAvailExclThis = getEffSupply(dst.settlementId) - curInDir;
          const srcFloor = getSupplyFloor(src);
          const maxExportable = Math.max(
            0,
            Math.min(cap, src.supplySt[cId] * 0.75, srcAvailExclThis - srcFloor),
          );
          const desiredTotal = clamp(
            0.5 * Math.max(0, srcAvailExclThis - src.demandSt[cId]) +
              0.5 * Math.max(0, dst.demandSt[cId] - dstAvailExclThis),
            0,
            maxExportable,
          );
          const targetDelta = desiredTotal - Math.max(0, curInDir);
          const nextInDir = clamp(Math.max(0, curInDir) + kappa * targetDelta, 0, maxExportable);
          const nextSigned = nextInDir * bestDirection;
          signedFlow.set(k, nextSigned === 0 ? 0 : nextSigned);
        } else if (bestMargin < -0.5 * meta.priceStepGp && Math.abs(curSigned) > 1e-6) {
          const decayed = curSigned * (1 - 0.5 * kappa);
          signedFlow.set(k, decayed === 0 ? 0 : decayed);
        }
      }
    }

    // Conservation pass: guarantee total outgoing exports from any hub never breach its supply floor
    const stagedFlows: {
      route: TradeRouteRecord;
      dir: 'from_to' | 'to_from';
      src: DynamicTradeFlowSettlementInput;
      dst: DynamicTradeFlowSettlementInput;
      mag: number;
    }[] = [];
    const totalOutBySettlement = new Map<string, number>();

    for (const r of validRoutes) {
      const f = signedFlow.get(edgeKey(r.id, cId)) ?? 0;
      if (Math.abs(f) < 0.01) continue;
      const a = params.settlements.get(r.fromSettlementId)!;
      const b = params.settlements.get(r.toSettlementId)!;
      const dir: 'from_to' | 'to_from' = f > 0 ? 'from_to' : 'to_from';
      const src = dir === 'from_to' ? a : b;
      const dst = dir === 'from_to' ? b : a;
      const mag = Math.round(Math.abs(f) * 100) / 100;
      if (mag <= 0) continue;
      stagedFlows.push({ route: r, dir, src, dst, mag });
      totalOutBySettlement.set(
        src.settlementId,
        (totalOutBySettlement.get(src.settlementId) ?? 0) + mag,
      );
    }

    for (const [srcId, outTotal] of totalOutBySettlement.entries()) {
      const src = params.settlements.get(srcId)!;
      const maxOut = Math.max(0, src.supplySt[cId] - getSupplyFloor(src));
      if (outTotal > maxOut && outTotal > 0) {
        const scale = maxOut / outTotal;
        for (const item of stagedFlows) {
          if (item.src.settlementId === srcId) {
            item.mag = Math.floor(item.mag * scale * 100) / 100;
          }
        }
      }
    }

    // Apply exact conserved net flows first so post-trade margin readouts see final supplies
    for (const item of stagedFlows) {
      if (item.mag < 0.01) continue;
      const netSrc = netFlowBySettlement.get(item.src.settlementId)!;
      const netDst = netFlowBySettlement.get(item.dst.settlementId)!;
      netSrc[cId] = round4(netSrc[cId] - item.mag);
      netDst[cId] = round4(netDst[cId] + item.mag);
    }

    for (const [id, input] of params.settlements.entries()) {
      const net = netFlowBySettlement.get(id)![cId];
      effectiveSupplyBySettlement.get(id)![cId] = round4(Math.max(0, input.supplySt[cId] + net));
    }

    // Record per-route active flow readouts with post-flow arbitrage margins
    for (const item of stagedFlows) {
      if (item.mag < 0.01) continue;
      const val = params.validationsByRouteId.get(item.route.id)!;
      const sSrcEff = effectiveSupplyBySettlement.get(item.src.settlementId)![cId];
      const sDstEff = effectiveSupplyBySettlement.get(item.dst.settlementId)![cId];
      const pSrc = quickExpectedPriceGp(
        cId,
        quickDynamicDm(sSrcEff, item.src.demandSt[cId], cId, rules),
        item.src.marketClass,
        rules,
      );
      const pDst = quickExpectedPriceGp(
        cId,
        quickDynamicDm(sDstEff, item.dst.demandSt[cId], cId, rules),
        item.dst.marketClass,
        rules,
      );
      const margin = computeRouteArbitrageMargin({
        commodityId: cId,
        sourcePriceGp: pSrc,
        destPriceGp: pDst,
        mode: item.route.mode,
        distanceMiles: val.distanceMiles,
        destMarketClass: item.dst.marketClass,
        isCustomsUnion: val.isCustomsUnion,
        riskPct: item.route.riskPct,
        transportCostPreset: rules.transportCostPreset,
        physicalWeightFactor: getPhysicalWeightFactor(item.src, cId),
      });

      flowsByRouteId.get(item.route.id)!.push({
        commodityId: cId,
        direction: item.dir,
        sourceSettlementId: item.src.settlementId,
        destSettlementId: item.dst.settlementId,
        flowStPerMonth: item.mag,
        freightGpPerSt: margin.freightGpPerSt,
        tariffGpPerSt: margin.tariffGpPerSt,
        riskGpPerSt: margin.riskGpPerSt,
        netMarginGpPerSt: margin.netMarginGpPerSt,
      });
      totalVolumeByRouteId.set(
        item.route.id,
        round4((totalVolumeByRouteId.get(item.route.id) ?? 0) + item.mag),
      );
    }
  }

  return {
    effectiveSupplyBySettlement,
    netFlowBySettlement,
    flowsByRouteId,
    totalVolumeByRouteId,
  };
}
