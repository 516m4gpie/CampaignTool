import type { CampaignDate } from '../campaign/campaignClock';
import { MARKET_CLASSES, type MarketClass } from '../campaign/worldEntities';
import { createSeededRng } from './prng';
import {
  COMMODITY_BY_ID,
  DEFAULT_MARKET_RULES,
  isSettlementMarketShockStateEmpty,
  type CampaignHarvestRecord,
  type CommodityId,
  type MarketRulesConfig,
  type SettlementMarketShockState,
} from './marketTypes';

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
// 1. Campaign Seasons & Grain Season Modifier (RR p. 375)
// ---------------------------------------------------------------------------

export type CampaignSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SeasonInfo {
  id: CampaignSeason;
  label: string;
  /** ACKS II RR p. 375 seasonal price step for Grain & vegetables (+1 spring, -1 autumn, 0 otherwise). */
  grainSeasonStep: -1 | 0 | 1;
  /** True during harvest season (Sep–Nov) when annual harvest rolls naturally occur. */
  isHarvestSeason: boolean;
}

export function getCampaignSeasonInfo(month: number): SeasonInfo {
  const m = clamp(Math.trunc(Number.isFinite(month) ? month : 1), 1, 12);
  if (m >= 3 && m <= 5) {
    return { id: 'spring', label: 'Spring', grainSeasonStep: 1, isHarvestSeason: false };
  }
  if (m >= 6 && m <= 8) {
    return { id: 'summer', label: 'Summer', grainSeasonStep: 0, isHarvestSeason: false };
  }
  if (m >= 9 && m <= 11) {
    return { id: 'autumn', label: 'Autumn', grainSeasonStep: -1, isHarvestSeason: true };
  }
  return { id: 'winter', label: 'Winter', grainSeasonStep: 0, isHarvestSeason: false };
}

// ---------------------------------------------------------------------------
// 2. Seeded Monthly 4d4 - 10 Price Rolls & War Vagaries (RR pp. 375-376; JJ pp. 111-115)
// ---------------------------------------------------------------------------

export interface Monthly4d4Roll {
  dice: readonly [number, number, number, number];
  total: number;
  roll4d4Minus10: number;
  seedUsed: string;
}

export function rollMonthly4d4Minus10(seed: string): Monthly4d4Roll {
  const rng = createSeededRng(seed);
  const d1 = 1 + Math.floor(rng() * 4);
  const d2 = 1 + Math.floor(rng() * 4);
  const d3 = 1 + Math.floor(rng() * 4);
  const d4 = 1 + Math.floor(rng() * 4);
  const total = d1 + d2 + d3 + d4;
  const diff = total - 10;
  return {
    dice: [d1, d2, d3, d4],
    total,
    roll4d4Minus10: diff === 0 ? 0 : diff,
    seedUsed: seed,
  };
}

export function buildMonthlyPriceRollSeed(params: {
  campaignSeed: string;
  date: CampaignDate;
  settlementId: string;
  commodityId: CommodityId;
  monthlyRollNonce?: number;
  settlementResetNonce?: number;
}): string {
  const mm = String(clamp(Math.trunc(params.date.month), 1, 12)).padStart(2, '0');
  const mNonce = Math.max(0, Math.trunc(params.monthlyRollNonce ?? 0));
  const sNonce = Math.max(0, Math.trunc(params.settlementResetNonce ?? 0));
  return `${params.campaignSeed}|monthly-4d4|${params.date.year}-${mm}|${params.settlementId}|${params.commodityId}|m${mNonce}|r${sNonce}`;
}

/**
 * Applies JJ pp. 111-115 Commerce Disrupted (-1 class) / Commerce Improves (+1 class)
 * war vagaries to a settlement's base Market Class.
 */
export function computeEffectiveMarketClassWithVagaries(
  baseClass: MarketClass,
  shockState?: SettlementMarketShockState | null,
): MarketClass {
  if (!shockState) return baseClass;
  const baseIdx = MARKET_CLASSES.indexOf(baseClass);
  if (baseIdx < 0) return baseClass;
  const disrupted = (shockState.commerceDisruptedMonths ?? 0) > 0 ? 1 : 0;
  const improved = (shockState.commerceImprovedMonths ?? 0) > 0 ? -1 : 0;
  const nextIdx = clamp(baseIdx + disrupted + improved, 0, MARKET_CLASSES.length - 1);
  return MARKET_CLASSES[nextIdx]!;
}

/** Sums JJ pp. 111-115 War Profiteers (+1 stacking) and custom GM monthly price-step vagaries. */
export function computeSettlementVagarySteps(
  shockState?: SettlementMarketShockState | null,
): number {
  if (!shockState) return 0;
  const profiteers = Math.max(0, Math.round(shockState.warProfiteersSteps ?? 0));
  const custom = Math.round(shockState.customVagarySteps ?? 0);
  const sum = profiteers + custom;
  return sum === 0 ? 0 : sum;
}

/** RR p. 375 optional Exhaustion of Arbitrage cumulative chance (20% per trading day, cap 100%). */
export function computeExhaustionOfArbitrageChancePct(tradingDays: number): number {
  if (!Number.isFinite(tradingDays) || tradingDays <= 0) return 0;
  return clamp(Math.ceil(tradingDays) * 20, 0, 100);
}

// ---------------------------------------------------------------------------
// 3. Sub-Module D: Annual Harvest Roll, Carryover, Siege/Blockade & Morale Shocks
//    (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.5 & §5.3; RR pp. 350-351, 365-366, 458-459)
// ---------------------------------------------------------------------------

export interface HarvestTableEntry {
  minRoll: number;
  maxRoll: number;
  multiplier: number;
  label: string;
}

export const ANNUAL_HARVEST_TABLE: readonly HarvestTableEntry[] = [
  { minRoll: 2, maxRoll: 2, multiplier: 0.5, label: 'Catastrophic Famine' },
  { minRoll: 3, maxRoll: 3, multiplier: 0.65, label: 'Severe Failure' },
  { minRoll: 4, maxRoll: 5, multiplier: 0.8, label: 'Poor Harvest' },
  { minRoll: 6, maxRoll: 6, multiplier: 0.9, label: 'Below Average' },
  { minRoll: 7, maxRoll: 8, multiplier: 1.0, label: 'Normal Harvest' },
  { minRoll: 9, maxRoll: 10, multiplier: 1.15, label: 'Good Harvest' },
  { minRoll: 11, maxRoll: 12, multiplier: 1.3, label: 'Bumper Harvest' },
] as const;

export function lookupHarvestOutcome(total2d6: number): HarvestTableEntry {
  const t = clamp(Math.round(total2d6), 2, 12);
  return (
    ANNUAL_HARVEST_TABLE.find((entry) => t >= entry.minRoll && t <= entry.maxRoll) ??
    ANNUAL_HARVEST_TABLE[4]!
  );
}

/**
 * Evaluates annual harvest supply ratio, ending carryover stock (months), and grain DM shock
 * following docs/MARKETS_AND_DYNAMIC_TRADE.md §4.5 & §5.3 (Campbell & Ó Gráda 2011).
 */
export function evaluateAnnualHarvestCarryover(params: {
  year: number;
  roll2d6: readonly [number, number];
  multiplier?: number;
  label?: string;
  carryoverBeforeMonths: number;
  rules?: MarketRulesConfig;
  isManualOverride?: boolean;
}): CampaignHarvestRecord {
  const rules = params.rules ?? DEFAULT_MARKET_RULES;
  const d1 = clamp(Math.round(params.roll2d6[0]), 1, 6);
  const d2 = clamp(Math.round(params.roll2d6[1]), 1, 6);
  const total = d1 + d2;
  const entry = lookupHarvestOutcome(total);
  const multiplier =
    typeof params.multiplier === 'number' && Number.isFinite(params.multiplier) && params.multiplier > 0
      ? clamp(params.multiplier, 0.25, 2.0)
      : entry.multiplier;
  const label = params.label?.trim() || entry.label;

  const defaultCarryover = clamp(rules.grainCarryoverMonths, 0, 12);
  const prevCarryover = clamp(params.carryoverBeforeMonths, 0, 12);
  const denom = 12 + defaultCarryover;
  const totalAvailableMonths = 12 * multiplier + prevCarryover;
  const availableRatio = clamp(totalAvailableMonths / denom, 0.15, 6.0);
  const carryoverAfterMonths = round2(clamp(totalAvailableMonths - 12, 0, 12));

  // Net price elasticity (default -0.73) converts annual supply ratio into linear 10% ACKS II price steps
  const eps = clamp(rules.grainElasticityNet, -2.0, -0.2);
  const priceMultiplier = Math.pow(availableRatio, 1 / eps);
  const rawShockSteps = Math.round((priceMultiplier - 1) / 0.1);
  const clampedShock = clamp(rawShockSteps, rules.dmMinStructural, rules.dmMaxShock);
  const grainShockDm = clampedShock === 0 ? 0 : clampedShock;

  return {
    year: params.year,
    roll2d6: [d1, d2],
    total,
    multiplier: round4(multiplier),
    label,
    carryoverBeforeMonths: round2(prevCarryover),
    carryoverAfterMonths,
    availableRatio: round4(availableRatio),
    grainShockDm,
    ...(params.isManualOverride ? { isManualOverride: true } : {}),
  };
}

/** Deterministic seeded 2d6 annual harvest roll with optional GM total/multiplier override. */
export function rollAnnualHarvest(params: {
  seed: string;
  year: number;
  carryoverBeforeMonths: number;
  rules?: MarketRulesConfig;
  overrideRollTotal?: number | null;
  overrideMultiplier?: number | null;
}): CampaignHarvestRecord {
  const rng = createSeededRng(`${params.seed}|annual-harvest|${params.year}`);
  let d1 = 1 + Math.floor(rng() * 6);
  let d2 = 1 + Math.floor(rng() * 6);
  let isManualOverride = false;

  if (
    typeof params.overrideRollTotal === 'number' &&
    Number.isFinite(params.overrideRollTotal)
  ) {
    const t = clamp(Math.round(params.overrideRollTotal), 2, 12);
    d1 = Math.max(1, Math.min(6, Math.floor(t / 2)));
    d2 = t - d1;
    isManualOverride = true;
  }

  const overrideMult =
    typeof params.overrideMultiplier === 'number' &&
    Number.isFinite(params.overrideMultiplier) &&
    params.overrideMultiplier > 0
      ? params.overrideMultiplier
      : undefined;
  if (overrideMult !== undefined) isManualOverride = true;

  return evaluateAnnualHarvestCarryover({
    year: params.year,
    roll2d6: [d1, d2],
    multiplier: overrideMult,
    carryoverBeforeMonths: params.carryoverBeforeMonths,
    rules: params.rules,
    isManualOverride,
  });
}

/**
 * RR pp. 350-351: Domain morale supply disruption multiplier under Sub-Module D.
 * Morale -2 -> 0.80x (-20%), -3 -> 0.50x (-50%), -4 -> 0.00x (-100%).
 */
export function getMoraleSupplyMultiplier(moraleScore: number | null | undefined): number {
  if (typeof moraleScore !== 'number' || !Number.isFinite(moraleScore)) return 1.0;
  if (moraleScore <= -4) return 0.0;
  if (moraleScore === -3) return 0.5;
  if (moraleScore === -2) return 0.8;
  return 1.0;
}

export interface BlockadeCommodityShockResult {
  remainingStockMonths: number;
  effectiveSupplyRatio: number;
  shockDmDelta: number;
  smugglingReliefMonths: number;
}

/**
 * Evaluates siege/blockade carryover stock drawdown for a single commodity
 * (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.5 & §5.3; RR pp. 365-366, 458-459).
 * Grain (5.0 mo carryover) reaches DM +3 at Mo 1 and +6 by Mo 3; Salt (1.0 mo) hits +6 at Mo 1.
 */
export function computeBlockadeCommodityShock(params: {
  commodityId: CommodityId;
  blockadeMonths: number;
  urbanFamilies: number;
  smugglingHeroLevel?: number;
  grainCarryoverMonths?: number;
  rules?: MarketRulesConfig;
}): BlockadeCommodityShockResult {
  const rules = params.rules ?? DEFAULT_MARKET_RULES;
  const meta = COMMODITY_BY_ID[params.commodityId];
  const months = Math.max(0, Math.round(params.blockadeMonths));
  const baseStock =
    params.commodityId === 'grain_vegetables'
      ? clamp(params.grainCarryoverMonths ?? rules.grainCarryoverMonths, 0, 12)
      : meta.defaultCarryoverMonths;

  if (months <= 0) {
    return {
      remainingStockMonths: round2(baseStock),
      effectiveSupplyRatio: 1.0,
      shockDmDelta: 0,
      smugglingReliefMonths: 0,
    };
  }

  // RR pp. 365-366: Smugglers move 3,000 gp/level/month; allocate 25% of smuggler value toward each staple
  const smuggleLvl = Math.max(0, Math.round(params.smugglingHeroLevel ?? 0));
  const monthlyUrbanNeedGp = Math.max(
    1,
    Math.max(1, params.urbanFamilies) * meta.referenceUrbanDemandStPerFamMo * meta.basePriceGp,
  );
  const smugglingReliefMonths =
    smuggleLvl > 0
      ? round2(Math.min(0.85 * months, ((smuggleLvl * 3000 * 0.25) / monthlyUrbanNeedGp) * months))
      : 0;

  const remainingStockMonths = round2(Math.max(0, baseStock - months + smugglingReliefMonths));
  const stockFraction = baseStock > 0 ? clamp(remainingStockMonths / baseStock, 0, 1) : 0;
  // Blend remaining stock fraction with acute floor 0.15 so Mo 1 grain (4/5) -> +3 and depleted salt (0/1) -> +6
  const effectiveSupplyRatio = round4(clamp(0.2 + 0.8 * stockFraction, 0.15, 1.0));
  const eps =
    params.commodityId === 'grain_vegetables'
      ? clamp(rules.grainElasticityNet, -2.0, -0.2)
      : meta.priceElasticity;
  // Acute shock mode beta = 1.00 (docs/MARKETS_AND_DYNAMIC_TRADE.md §4.4)
  const rawSteps = Math.round(Math.log(effectiveSupplyRatio) / (eps * Math.log(1.1)));
  const shockDmDelta = clamp(Math.max(0, rawSteps), 0, rules.dmMaxShock);

  return {
    remainingStockMonths,
    effectiveSupplyRatio,
    shockDmDelta: shockDmDelta === 0 ? 0 : shockDmDelta,
    smugglingReliefMonths,
  };
}

/**
 * Advances a settlement's timed Stage 13c shock/vagary counters by one month
 * when a Monthly Turn advances the campaign clock.
 */
export function advanceSettlementShockStateByOneMonth(
  shock: SettlementMarketShockState | null | undefined,
): SettlementMarketShockState | undefined {
  if (!shock || isSettlementMarketShockStateEmpty(shock)) return undefined;
  const next: SettlementMarketShockState = { ...shock };
  if (next.isBlockaded) {
    next.blockadeMonths = Math.min(24, Math.max(0, Math.round(next.blockadeMonths ?? 0)) + 1);
  }
  if (typeof next.commerceDisruptedMonths === 'number' && next.commerceDisruptedMonths > 0) {
    const remaining = Math.round(next.commerceDisruptedMonths) - 1;
    if (remaining > 0) next.commerceDisruptedMonths = remaining;
    else delete next.commerceDisruptedMonths;
  }
  if (typeof next.commerceImprovedMonths === 'number' && next.commerceImprovedMonths > 0) {
    const remaining = Math.round(next.commerceImprovedMonths) - 1;
    if (remaining > 0) next.commerceImprovedMonths = remaining;
    else delete next.commerceImprovedMonths;
  }
  return isSettlementMarketShockStateEmpty(next) ? undefined : next;
}
