import {
  COMMODITY_BY_ID,
  COMMODITY_IDS,
  DEFAULT_MARKET_RULES,
  MARKET_CLASS_DETAILS,
  type CommodityId,
  type MarketRulesConfig,
  type TradeRouteMode,
} from './marketTypes';
import { computeExhaustionOfArbitrageChancePct } from './marketMonthly';
import {
  computeCommodityPrice,
  computeMarketImpact,
  type CommodityPriceBreakdown,
  type MarketImpactResult,
  type SettlementMarketEvaluation,
} from './markets';
import { computeImportTariffGpPerSt, getFreightRateGpPerStMi } from './tradeRoutes';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  const r = Math.round(value * 100) / 100;
  return r === 0 ? 0 : r;
}

function round4(value: number): number {
  const r = Math.round(value * 10000) / 10000;
  return r === 0 ? 0 : r;
}

// ---------------------------------------------------------------------------
// ACKS II Merchant Cargo & Trade Profit Calculator
// (RR pp. 41, 134-135, 151-153, 272, 317-319, 346, 372, 374-382)
// ---------------------------------------------------------------------------

export type MerchantTransportPresetId =
  | 'hired_carriage'
  | 'mule_train'
  | 'small_cart'
  | 'wagon_4h'
  | 'river_barge_large'
  | 'sailing_ship_small'
  | 'sailing_ship_large';

export interface MerchantTransportPresetMeta {
  id: MerchantTransportPresetId;
  label: string;
  routeMode: TradeRouteMode;
  /** Normal cargo capacity per vehicle/animal in stones (0 = unlimited hired carriage). */
  capacityStPerUnit: number;
  /** Daily travel speed in miles/day along its matching route mode (RR pp. 134-135, 161, 272, 317). */
  dailySpeedMiles: number;
  /** Daily stabling or dock moorage cost per vehicle/animal in gp (RR p. 372). */
  dailyParkingGpPerUnit: number;
  /** True when hiring commercial carriage per RR p. 380 / active transport preset. */
  isHiredCarriage: boolean;
  citation: string;
}

export const MERCHANT_TRANSPORT_PRESETS: readonly MerchantTransportPresetMeta[] = [
  {
    id: 'hired_carriage',
    label: 'Hired Carriage (RR p. 380 / Campaign Rate)',
    routeMode: 'road',
    capacityStPerUnit: 0,
    dailySpeedMiles: 24,
    dailyParkingGpPerUnit: 0,
    isHiredCarriage: true,
    citation: 'RR p. 380 (1.25 cp/st per 24 mi road / 96 mi river / 480 mi sea)',
  },
  {
    id: 'mule_train',
    label: 'Owned Mule Train (25 st/mule · 30 mi/d)',
    routeMode: 'trail',
    capacityStPerUnit: 25,
    dailySpeedMiles: 30,
    dailyParkingGpPerUnit: 0.2,
    isHiredCarriage: false,
    citation: 'RR pp. 134, 161, 372 (25 st normal, 2 sp/d stabling)',
  },
  {
    id: 'small_cart',
    label: 'Owned Small Cart, 2 Mules (100 st · 18 mi/d road)',
    routeMode: 'road',
    capacityStPerUnit: 100,
    dailySpeedMiles: 18,
    dailyParkingGpPerUnit: 1.0,
    isHiredCarriage: false,
    citation: 'RR pp. 134, 151, 272, 372 (100 st, 12×3/2 mi/d on road, 1 gp/d stabling)',
  },
  {
    id: 'wagon_4h',
    label: 'Owned Wagon, 4 Heavy Horses (320 st · 18 mi/d road)',
    routeMode: 'road',
    capacityStPerUnit: 320,
    dailySpeedMiles: 18,
    dailyParkingGpPerUnit: 2.0,
    isHiredCarriage: false,
    citation: 'RR pp. 134, 151, 272, 372 (320 st, 12×3/2 mi/d on road, 2 gp/d stabling)',
  },
  {
    id: 'river_barge_large',
    label: 'Owned Large River Barge (7,000 st · 60 mi/d)',
    routeMode: 'river',
    capacityStPerUnit: 7000,
    dailySpeedMiles: 60,
    dailyParkingGpPerUnit: 1.0,
    isHiredCarriage: false,
    citation: 'RR pp. 135, 153, 317, 372 (7,000 st corrected from p. 377 typo; 60 mi/d)',
  },
  {
    id: 'sailing_ship_small',
    label: 'Owned Small Sailing Ship (10,000 st · 96 mi/d)',
    routeMode: 'sea',
    capacityStPerUnit: 10000,
    dailySpeedMiles: 96,
    dailyParkingGpPerUnit: 1.0,
    isHiredCarriage: false,
    citation: 'RR pp. 135, 317, 372 (10,000 st, 96 mi/12h, 1 gp/d moorage)',
  },
  {
    id: 'sailing_ship_large',
    label: 'Owned Large Sailing Ship (30,000 st · 72 mi/d)',
    routeMode: 'sea',
    capacityStPerUnit: 30000,
    dailySpeedMiles: 72,
    dailyParkingGpPerUnit: 2.0,
    isHiredCarriage: false,
    citation: 'RR pp. 135, 317, 372 (30,000 st, 72 mi/12h, 2 gp/d moorage)',
  },
] as const;

export const MERCHANT_TRANSPORT_BY_ID: Record<
  MerchantTransportPresetId,
  MerchantTransportPresetMeta
> = Object.fromEntries(
  MERCHANT_TRANSPORT_PRESETS.map((p) => [p.id, p]),
) as Record<MerchantTransportPresetId, MerchantTransportPresetMeta>;

export type TradePriceBasis = 'expected' | 'monthly_roll';

export interface MerchantTradeTripInput {
  origin: SettlementMarketEvaluation;
  destination: SettlementMarketEvaluation;
  commodityId: CommodityId;
  /** Transport mode (road/trail/river/sea) — used for hired carriage & speed. */
  routeMode: TradeRouteMode;
  distanceMiles: number;
  transportPresetId: MerchantTransportPresetId;
  /** Cargo tonnage in stones (RR p. 161: 1 st ≈ 10 lbs). */
  cargoSt: number;
  /** Optional rented warehouse capacity at origin/dest in stones (counts toward Market Impact; 1 cp/st/mo). */
  rentedWarehouseSt?: number;
  /** Expected baseline price (4d4-10 = 0) vs. current month seeded 4d4-10 rolled price. */
  priceBasis: TradePriceBasis;
  /** Optional Venturer Steady Trade Route character level (0 = none; RR p. 41). */
  steadyRouteVenturerLevel?: number;
  /** RR p. 372 Ruler's Privilege: waives tolls, tariffs, and moorage/stabling in own realm. */
  hasRulersPrivilege?: boolean;
  /** RR p. 346 Charter of Monopoly: 2x daily volume and 1 price step in holder's favor. */
  hasMonopolyCharter?: boolean;
  /** Same sovereign realm or customs union: 0% destination tariff (RR p. 372). */
  isCustomsUnion?: boolean;
  /** RR p. 382 consigned cargo: carrier earns carriage fee and pays tolls only (no buy/sell/tariff). */
  isConsignedCargo?: boolean;
  /** Optional RR p. 376 Negotiation modifier on buy price (-1, 0, +1). */
  negotiationBuyStep?: -1 | 0 | 1;
  /** Optional RR p. 376 Negotiation modifier on sell price (-1, 0, +1). */
  negotiationSellStep?: -1 | 0 | 1;
  /** Route piracy/brigandage cargo loss risk fraction (0..0.90). */
  riskPct?: number;
  rules?: MarketRulesConfig;
}

export interface MerchantTradeTripResult {
  commodityId: CommodityId;
  cargoSt: number;
  routeMode: TradeRouteMode;
  distanceMiles: number;
  transportPreset: MerchantTransportPresetMeta;
  unitsRequired: number;
  originImpact: MarketImpactResult;
  destImpact: MarketImpactResult;
  dailyBuyCapSt: number;
  dailySellCapSt: number;
  buyDays: number;
  travelDays: number;
  sellDays: number;
  totalTripDays: number;
  buyPriceBreakdown: CommodityPriceBreakdown;
  sellPriceBreakdown: CommodityPriceBreakdown;
  buyPriceGpPerSt: number;
  sellPriceGpPerSt: number;
  purchaseOutlayGp: number;
  grossSaleRevenueGp: number;
  originTollGp: number;
  destTollGp: number;
  destTariffGp: number;
  freightCostGp: number;
  parkingCostGp: number;
  warehouseRentGp: number;
  expectedRiskLossGp: number;
  totalExpensesGp: number;
  netProfitGp: number;
  netMarginGpPerSt: number;
  roiPct: number;
  profitPerDayGp: number;
  exhaustionBuyChancePct: number;
  exhaustionSellChancePct: number;
  warnings: string[];
  formulaSummary: string;
}

function getHiredCarriageDailySpeed(mode: TradeRouteMode): number {
  if (mode === 'sea') return 72;
  if (mode === 'river') return 60;
  if (mode === 'trail') return 18;
  return 24;
}

export function evaluateMerchantTradeTrip(input: MerchantTradeTripInput): MerchantTradeTripResult {
  const rules = input.rules ?? DEFAULT_MARKET_RULES;
  const meta = COMMODITY_BY_ID[input.commodityId];
  const preset = MERCHANT_TRANSPORT_BY_ID[input.transportPresetId];
  const cargoSt = Math.max(0.01, Number.isFinite(input.cargoSt) ? input.cargoSt : 100);
  const warehouseSt = Math.max(
    0,
    Number.isFinite(input.rentedWarehouseSt ?? 0) ? (input.rentedWarehouseSt ?? 0) : 0,
  );
  const distanceMiles = Math.max(0, Number.isFinite(input.distanceMiles) ? input.distanceMiles : 0);
  const venturerLvl = Math.max(0, Math.floor(input.steadyRouteVenturerLevel ?? 0));
  const steadyRouteActive = venturerLvl > 0;
  const hasMonopoly = Boolean(input.hasMonopolyCharter);
  const rulersPriv = Boolean(input.hasRulersPrivilege);
  const isConsigned = Boolean(input.isConsignedCargo);
  const riskPct = clamp(input.riskPct ?? 0, 0, 0.9);

  const originRow = input.origin.commodities[input.commodityId];
  const destRow = input.destination.commodities[input.commodityId];

  const impactCargo = cargoSt + warehouseSt;
  const originImpact = computeMarketImpact({
    totalCargoSt: impactCargo,
    marketClass: input.origin.effectiveMarketClass,
    urbanFamilies: input.origin.urbanFamilies,
    steadyRouteVenturerLevel: venturerLvl,
  });
  const destImpact = computeMarketImpact({
    totalCargoSt: impactCargo,
    marketClass: input.destination.effectiveMarketClass,
    urbanFamilies: input.destination.urbanFamilies,
    steadyRouteVenturerLevel: venturerLvl,
  });

  const volumeMult = hasMonopoly ? 2 : 1;
  const originBaseSt = meta.baseStonesByClass[originImpact.effectiveMarketClass];
  const destBaseSt = meta.baseStonesByClass[destImpact.effectiveMarketClass];
  const dailyBuyCapSt = round4(originBaseSt * originImpact.effectiveImpact * volumeMult);
  const dailySellCapSt = round4(destBaseSt * destImpact.effectiveImpact * volumeMult);

  const buyDays = isConsigned ? 1 : Math.max(1, Math.ceil(cargoSt / Math.max(0.001, dailyBuyCapSt)));
  const sellDays = isConsigned ? 1 : Math.max(1, Math.ceil(cargoSt / Math.max(0.001, dailySellCapSt)));
  const dailySpeed = preset.isHiredCarriage
    ? getHiredCarriageDailySpeed(input.routeMode)
    : preset.dailySpeedMiles;
  const travelDays =
    distanceMiles > 0 ? Math.max(1, Math.ceil(distanceMiles / Math.max(1, dailySpeed))) : 0;
  const totalTripDays = buyDays + travelDays + sellDays;

  const unitsRequired =
    preset.isHiredCarriage || preset.capacityStPerUnit <= 0
      ? 0
      : Math.max(1, Math.ceil(cargoSt / preset.capacityStPerUnit));

  const useMonthly = input.priceBasis === 'monthly_roll';
  const buyExtraSteps = (input.negotiationBuyStep ?? 0) + (hasMonopoly ? -1 : 0);
  const sellExtraSteps = (input.negotiationSellStep ?? 0) + (hasMonopoly ? 1 : 0);

  const buyPriceBreakdown = computeCommodityPrice({
    commodityId: input.commodityId,
    dm: originRow.effectiveDm,
    marketClass: input.origin.effectiveMarketClass,
    rules,
    roll4d4Minus10: useMonthly ? originRow.monthlyPrice.roll.roll4d4Minus10 : 0,
    grainSeasonStep: useMonthly ? originRow.monthlyPrice.grainSeasonStep : 0,
    steadyRouteStep: steadyRouteActive ? -1 : 0,
    vagarySteps: (useMonthly ? originRow.monthlyPrice.vagarySteps : 0) + buyExtraSteps,
  });
  const sellPriceBreakdown = computeCommodityPrice({
    commodityId: input.commodityId,
    dm: destRow.effectiveDm,
    marketClass: input.destination.effectiveMarketClass,
    rules,
    roll4d4Minus10: useMonthly ? destRow.monthlyPrice.roll.roll4d4Minus10 : 0,
    grainSeasonStep: useMonthly ? destRow.monthlyPrice.grainSeasonStep : 0,
    steadyRouteStep: steadyRouteActive ? 1 : 0,
    vagarySteps: (useMonthly ? destRow.monthlyPrice.vagarySteps : 0) + sellExtraSteps,
  });

  const buyPriceGpPerSt = buyPriceBreakdown.finalPriceGp;
  const sellPriceGpPerSt = sellPriceBreakdown.finalPriceGp;

  const originTollGp = rulersPriv
    ? 0
    : round2((MARKET_CLASS_DETAILS[input.origin.effectiveMarketClass].tollCpPerSt / 100) * cargoSt);
  const destTollGp = rulersPriv
    ? 0
    : round2(
        (MARKET_CLASS_DETAILS[input.destination.effectiveMarketClass].tollCpPerSt / 100) * cargoSt,
      );

  const tariffPerSt =
    rulersPriv || isConsigned
      ? 0
      : computeImportTariffGpPerSt({
          commodityId: input.commodityId,
          destMarketClass: input.destination.effectiveMarketClass,
          isCustomsUnion: Boolean(input.isCustomsUnion),
        });
  const destTariffGp = round2(tariffPerSt * cargoSt);

  const carriageRate = getFreightRateGpPerStMi(input.routeMode, rules.transportCostPreset);
  const carriageValueGp = round2(carriageRate * distanceMiles * cargoSt);
  const freightCostGp = preset.isHiredCarriage && !isConsigned ? carriageValueGp : 0;
  const parkingCostGp =
    rulersPriv || preset.isHiredCarriage
      ? 0
      : round2(unitsRequired * preset.dailyParkingGpPerUnit * (buyDays + sellDays));
  const warehouseRentGp =
    warehouseSt > 0 ? round2(warehouseSt * 0.01 * Math.max(1, Math.ceil(totalTripDays / 30))) : 0;

  let purchaseOutlayGp = 0;
  let grossSaleRevenueGp: number;
  let expectedRiskLossGp = 0;
  let totalExpensesGp: number;
  let netProfitGp: number;

  if (isConsigned) {
    grossSaleRevenueGp = carriageValueGp;
    totalExpensesGp = round2(originTollGp + destTollGp + parkingCostGp + warehouseRentGp);
    netProfitGp = round2(grossSaleRevenueGp - totalExpensesGp);
  } else {
    purchaseOutlayGp = round2(buyPriceGpPerSt * cargoSt);
    grossSaleRevenueGp = round2(sellPriceGpPerSt * cargoSt);
    expectedRiskLossGp = round2(Math.max(0, purchaseOutlayGp) * riskPct);
    totalExpensesGp = round2(
      originTollGp +
        destTollGp +
        destTariffGp +
        freightCostGp +
        parkingCostGp +
        warehouseRentGp +
        expectedRiskLossGp,
    );
    netProfitGp = round2(grossSaleRevenueGp - purchaseOutlayGp - totalExpensesGp);
  }

  const netMarginGpPerSt = round4(netProfitGp / cargoSt);
  const capitalAtRisk = isConsigned
    ? Math.max(1, totalExpensesGp)
    : Math.max(0.01, Math.max(0, purchaseOutlayGp) + totalExpensesGp);
  const roiPct = round2((netProfitGp / capitalAtRisk) * 100);
  const profitPerDayGp = round2(netProfitGp / Math.max(1, totalTripDays));

  const exhaustionBuyChancePct = rules.enableExhaustionOfArbitrage
    ? computeExhaustionOfArbitrageChancePct(buyDays)
    : 0;
  const exhaustionSellChancePct = rules.enableExhaustionOfArbitrage
    ? computeExhaustionOfArbitrageChancePct(sellDays)
    : 0;

  const warnings: string[] = [];
  if (!input.origin.hasActiveMarket) {
    warnings.push(`${input.origin.settlementName} has no active market (<75 fam, unfortified).`);
  }
  if (!input.destination.hasActiveMarket) {
    warnings.push(
      `${input.destination.settlementName} has no active market (<75 fam, unfortified).`,
    );
  }
  if (
    meta.gemsLowClassDmGated &&
    (input.origin.effectiveMarketClass === 'V' || input.origin.effectiveMarketClass === 'VI') &&
    originRow.effectiveDm > -2
  ) {
    warnings.push(
      `RR p. 374*: Gems cannot be bought in Class ${input.origin.effectiveMarketClass} unless DM ≤ −2 (currently ${originRow.effectiveDm}).`,
    );
  }
  if (
    meta.gemsLowClassDmGated &&
    (input.destination.effectiveMarketClass === 'V' ||
      input.destination.effectiveMarketClass === 'VI') &&
    destRow.effectiveDm < 2
  ) {
    warnings.push(
      `RR p. 374*: Gems cannot be sold in Class ${input.destination.effectiveMarketClass} unless DM ≥ +2 (currently ${destRow.effectiveDm}).`,
    );
  }
  if (buyPriceGpPerSt <= 0 || sellPriceGpPerSt <= 0) {
    warnings.push(
      'Unclamped Pure RAW price reached ≤ 0 gp/st; enable an optional Price Floor in Campaign Rules to guard extremes.',
    );
  }
  if (rules.enableExhaustionOfArbitrage && (buyDays > 1 || sellDays > 1)) {
    warnings.push(
      `Exhaustion of Arbitrage (RR p. 375): ${exhaustionBuyChancePct}% buy / ${exhaustionSellChancePct}% sell chance of a 1-step adverse shift.`,
    );
  }

  const formulaSummary = isConsigned
    ? `Consigned ${cargoSt} st ${meta.shortName} (${distanceMiles.toFixed(0)} mi ${input.routeMode}): Carriage ${grossSaleRevenueGp} gp − Costs ${totalExpensesGp} gp = ${netProfitGp >= 0 ? '+' : ''}${netProfitGp} gp (${totalTripDays}d)`
    : `${cargoSt} st ${meta.shortName}: Buy ${buyPriceGpPerSt} → Sell ${sellPriceGpPerSt} gp/st · Gross ${grossSaleRevenueGp} − Outlay ${purchaseOutlayGp} − Fees/Freight/Risk ${totalExpensesGp} = ${netProfitGp >= 0 ? '+' : ''}${netProfitGp} gp (${roiPct}% ROI, ${totalTripDays}d)`;

  return {
    commodityId: input.commodityId,
    cargoSt,
    routeMode: input.routeMode,
    distanceMiles,
    transportPreset: preset,
    unitsRequired,
    originImpact,
    destImpact,
    dailyBuyCapSt,
    dailySellCapSt,
    buyDays,
    travelDays,
    sellDays,
    totalTripDays,
    buyPriceBreakdown,
    sellPriceBreakdown,
    buyPriceGpPerSt,
    sellPriceGpPerSt,
    purchaseOutlayGp,
    grossSaleRevenueGp,
    originTollGp,
    destTollGp,
    destTariffGp,
    freightCostGp,
    parkingCostGp,
    warehouseRentGp,
    expectedRiskLossGp,
    totalExpensesGp,
    netProfitGp,
    netMarginGpPerSt,
    roiPct,
    profitPerDayGp,
    exhaustionBuyChancePct,
    exhaustionSellChancePct,
    warnings,
    formulaSummary,
  };
}

export interface TradeOpportunitySummary {
  commodityId: CommodityId;
  netProfitGp: number;
  netMarginGpPerSt: number;
  roiPct: number;
  profitPerDayGp: number;
  originDm: number;
  destDm: number;
  totalTripDays: number;
}

/** Scans all 29 commodities between origin and destination and returns top arbitrage opportunities. */
export function scanBestTradeOpportunities(
  baseInput: Omit<MerchantTradeTripInput, 'commodityId'>,
  limit = 6,
): TradeOpportunitySummary[] {
  const results: TradeOpportunitySummary[] = [];
  for (const commodityId of COMMODITY_IDS) {
    const trip = evaluateMerchantTradeTrip({ ...baseInput, commodityId });
    results.push({
      commodityId,
      netProfitGp: trip.netProfitGp,
      netMarginGpPerSt: trip.netMarginGpPerSt,
      roiPct: trip.roiPct,
      profitPerDayGp: trip.profitPerDayGp,
      originDm: baseInput.origin.commodities[commodityId].effectiveDm,
      destDm: baseInput.destination.commodities[commodityId].effectiveDm,
      totalTripDays: trip.totalTripDays,
    });
  }
  return results
    .filter((r) => r.netProfitGp > 0)
    .sort((a, b) => b.netProfitGp - a.netProfitGp || b.roiPct - a.roiPct)
    .slice(0, Math.max(1, limit));
}
