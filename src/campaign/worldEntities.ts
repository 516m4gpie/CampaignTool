import {
  hexKey,
  normalizeTags,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from './hexData';
import type { HexRoadRecord } from './hexRoads';
import {
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import type {
  DetectedSettlementCandidate,
  VisualSettlementHint,
} from '../geometry/settlementDetector';
import type { DomainRecord, DomainTerritoryPiece } from '../politics/domains';
import type { PoliticsRulesConfig, RulerCharacterRecord } from '../politics/politicsTypes';
import {
  DEFAULT_DEMOGRAPHIC_RULES,
  createDefaultRaceComposition,
  type DemographicRulesConfig,
  type RaceComposition,
} from '../simulation/demographicTypes';
import type { MineRecord, MiningRulesConfig } from '../simulation/miningTypes';
import type {
  CampaignMarketState,
  MarketRulesConfig,
  SettlementMarketData,
  TradeRouteRecord,
} from '../simulation/marketTypes';
import type { CampaignClockState } from './campaignClock';

// ---------------------------------------------------------------------------
// ACKS II Market Classes & Settlement Types (RR p. 352; JJ p. 200, 213)
// ---------------------------------------------------------------------------

export type MarketClass = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';

export const MARKET_CLASSES: readonly MarketClass[] = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
] as const;

export interface MarketClassMeta {
  id: MarketClass;
  label: string;
  /** ACKS II trade revenue rate in gp per urban family per month (RR p. 352). */
  tradeRevenuePerFamilyGp: number;
  /** Baseline monthly cargo availability in stone (RR p. 370; JJ p. 218). */
  baselineCargoStone: number;
}

export const MARKET_CLASS_CATALOG: readonly MarketClassMeta[] = [
  { id: 'I', label: 'Class I', tradeRevenuePerFamilyGp: 2.5, baselineCargoStone: 30000 },
  { id: 'II', label: 'Class II', tradeRevenuePerFamilyGp: 2.0, baselineCargoStone: 7500 },
  { id: 'III', label: 'Class III', tradeRevenuePerFamilyGp: 1.5, baselineCargoStone: 3750 },
  { id: 'IV', label: 'Class IV', tradeRevenuePerFamilyGp: 1.5, baselineCargoStone: 1000 },
  { id: 'V', label: 'Class V', tradeRevenuePerFamilyGp: 1.5, baselineCargoStone: 400 },
  { id: 'VI', label: 'Class VI', tradeRevenuePerFamilyGp: 1.0, baselineCargoStone: 150 },
] as const;

export const MARKET_CLASS_BY_ID: Record<MarketClass, MarketClassMeta> = Object.fromEntries(
  MARKET_CLASS_CATALOG.map((item) => [item.id, item]),
) as Record<MarketClass, MarketClassMeta>;

export function isMarketClass(value: unknown): value is MarketClass {
  return typeof value === 'string' && Object.hasOwn(MARKET_CLASS_BY_ID, value);
}

export type SettlementTypeId =
  | 'hamlet'
  | 'small_village'
  | 'village'
  | 'large_village'
  | 'small_town'
  | 'large_town'
  | 'small_city'
  | 'city'
  | 'large_city'
  | 'metropolis';

export interface SettlementTypeMeta {
  id: SettlementTypeId;
  label: string;
  minFamilies: number;
  /** Inclusive upper bound in families, or null for unbounded (Metropolis 20,000+). */
  maxFamilies: number | null;
  /** Sensible initial urban family count when creating a settlement of this type. */
  defaultFamilies: number;
  defaultMarketClass: MarketClass;
  /** True only for Hamlet (<75 families), where Class VI exists at a stronghold only. */
  strongholdOnlyMarket: boolean;
  /** Baseline ACKS II trade revenue gp/family/month (0 below 75-family dissolution threshold). */
  tradeRevenuePerFamilyGp: number;
  /** Baseline ACKS II net urban income gp/family/month at standard Tax=2, Liturgies=1 (RR p. 352). */
  standardNetPerFamilyGp: number;
  /** True for Large Town+ (>= 625 fam), projecting 48/72-mi domain classification radii (RR p. 338). */
  projectsDomainClassRadius: boolean;
  /** Visual marker scale tier on the map canvas (1 = smallest, 4 = largest). */
  markerTier: 1 | 2 | 3 | 4;
}

export const SETTLEMENT_TYPE_CATALOG: readonly SettlementTypeMeta[] = [
  {
    id: 'hamlet',
    label: 'Hamlet',
    minFamilies: 0,
    maxFamilies: 74,
    defaultFamilies: 40,
    defaultMarketClass: 'VI',
    strongholdOnlyMarket: true,
    tradeRevenuePerFamilyGp: 0,
    standardNetPerFamilyGp: 0,
    projectsDomainClassRadius: false,
    markerTier: 1,
  },
  {
    id: 'small_village',
    label: 'Small Village',
    minFamilies: 75,
    maxFamilies: 99,
    defaultFamilies: 85,
    defaultMarketClass: 'VI',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 1.0,
    standardNetPerFamilyGp: 2.0,
    projectsDomainClassRadius: false,
    markerTier: 1,
  },
  {
    id: 'village',
    label: 'Village',
    minFamilies: 100,
    maxFamilies: 249,
    defaultFamilies: 150,
    defaultMarketClass: 'VI',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 1.0,
    standardNetPerFamilyGp: 2.0,
    projectsDomainClassRadius: false,
    markerTier: 1,
  },
  {
    id: 'large_village',
    label: 'Large Village',
    minFamilies: 250,
    maxFamilies: 499,
    defaultFamilies: 300,
    defaultMarketClass: 'V',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 1.5,
    standardNetPerFamilyGp: 2.5,
    projectsDomainClassRadius: false,
    markerTier: 2,
  },
  {
    id: 'small_town',
    label: 'Small Town',
    minFamilies: 500,
    maxFamilies: 624,
    defaultFamilies: 550,
    defaultMarketClass: 'IV',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 1.5,
    standardNetPerFamilyGp: 2.5,
    projectsDomainClassRadius: false,
    markerTier: 2,
  },
  {
    id: 'large_town',
    label: 'Large Town',
    minFamilies: 625,
    maxFamilies: 1249,
    defaultFamilies: 850,
    defaultMarketClass: 'IV',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 1.5,
    standardNetPerFamilyGp: 2.5,
    projectsDomainClassRadius: true,
    markerTier: 3,
  },
  {
    id: 'small_city',
    label: 'Small City',
    minFamilies: 1250,
    maxFamilies: 2499,
    defaultFamilies: 1600,
    defaultMarketClass: 'IV',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 1.5,
    standardNetPerFamilyGp: 2.5,
    projectsDomainClassRadius: true,
    markerTier: 3,
  },
  {
    id: 'city',
    label: 'City',
    minFamilies: 2500,
    maxFamilies: 4999,
    defaultFamilies: 3000,
    defaultMarketClass: 'III',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 1.5,
    standardNetPerFamilyGp: 2.5,
    projectsDomainClassRadius: true,
    markerTier: 4,
  },
  {
    id: 'large_city',
    label: 'Large City',
    minFamilies: 5000,
    maxFamilies: 19999,
    defaultFamilies: 7500,
    defaultMarketClass: 'II',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 2.0,
    standardNetPerFamilyGp: 3.0,
    projectsDomainClassRadius: true,
    markerTier: 4,
  },
  {
    id: 'metropolis',
    label: 'Metropolis',
    minFamilies: 20000,
    maxFamilies: null,
    defaultFamilies: 25000,
    defaultMarketClass: 'I',
    strongholdOnlyMarket: false,
    tradeRevenuePerFamilyGp: 2.5,
    standardNetPerFamilyGp: 3.5,
    projectsDomainClassRadius: true,
    markerTier: 4,
  },
] as const;

export const SETTLEMENT_TYPE_BY_ID: Record<SettlementTypeId, SettlementTypeMeta> =
  Object.fromEntries(
    SETTLEMENT_TYPE_CATALOG.map((item) => [item.id, item]),
  ) as Record<SettlementTypeId, SettlementTypeMeta>;

export function isSettlementTypeId(value: unknown): value is SettlementTypeId {
  return typeof value === 'string' && Object.hasOwn(SETTLEMENT_TYPE_BY_ID, value);
}

export function formatFamilyRange(meta: SettlementTypeMeta): string {
  if (meta.maxFamilies === null) {
    return `${meta.minFamilies.toLocaleString()}+ fam`;
  }
  return `${meta.minFamilies.toLocaleString()}–${meta.maxFamilies.toLocaleString()} fam`;
}

/**
 * Classifies an urban family count into its canonical ACKS II settlement tier
 * (RR p. 352; JJ p. 200, 213). Negative or non-finite values clamp to 0 (Hamlet).
 */
export function classifySettlementByFamilies(urbanFamilies: number): SettlementTypeId {
  const n = Number.isFinite(urbanFamilies) ? Math.max(0, Math.floor(urbanFamilies)) : 0;
  for (let i = SETTLEMENT_TYPE_CATALOG.length - 1; i >= 0; i--) {
    const entry = SETTLEMENT_TYPE_CATALOG[i];
    if (entry && n >= entry.minFamilies) {
      return entry.id;
    }
  }
  return 'hamlet';
}

export function visualHintToDefaultSettlement(hint: VisualSettlementHint): {
  settlementType: SettlementTypeId;
  urbanFamilies: number;
  isFortified: boolean;
} {
  switch (hint) {
    case 'hamlet':
      return { settlementType: 'hamlet', urbanFamilies: 50, isFortified: false };
    case 'village':
      return { settlementType: 'village', urbanFamilies: 150, isFortified: false };
    case 'town':
      return { settlementType: 'small_town', urbanFamilies: 550, isFortified: false };
    case 'city':
      return { settlementType: 'city', urbanFamilies: 2600, isFortified: true };
    case 'stronghold':
      return { settlementType: 'small_village', urbanFamilies: 85, isFortified: true };
  }
}

export interface SettlementRecord {
  /** Stable persistent identifier. */
  id: string;
  name: string;
  /** Authoritative map image X coordinate (px). */
  x: number;
  /** Authoritative map image Y coordinate (px). */
  y: number;
  settlementType: SettlementTypeId;
  /** Urban families resident in this settlement (kept strictly separate from rural hex families). */
  urbanFamilies: number;
  /** Optional GM Market Class override (null = derived from settlementType). */
  marketClassOverride: MarketClass | null;
  /** Whether the settlement has walls, a keep, watchtower, or stronghold. */
  isFortified: boolean;
  /**
   * Optional stronghold / fortification construction value in gp (default 0 / omitted).
   * Rolls into the owning domain's total stronghold value & 0.5%/mo maintenance without
   * double-counting standalone rural strongholds on DomainFiscalSettings.strongholdValueGp.
   */
  strongholdValueGp?: number;
  /** Origin of the record ('manual' or 'recognized' from map image). */
  source: 'manual' | 'recognized';
  /** Original generic detector position, independent of subsequent marker moves. */
  detectionAnchor?: { x: number; y: number };
  /** Optional explicit direct domain ID override (null/undefined = derived from map coordinates). */
  domainIdOverride?: string | null;
  /** Stage 11 (C1028 Homebrew): Independent city morale score (-4..+4) for large cities above threshold. */
  currentMoraleScore?: number | null;
  /** Optional urban racial/ancestry composition (shares summing to 100%; unset defaults to 100% Human). */
  raceComposition?: RaceComposition | null;
  /**
   * Single explicit GM override for the non-stacking +0.5 gp urban racial trade bonus
   * (null/undefined = auto from elven/dwarven mastery OR non-human diversity >= cutoff; RULES.md §3.6).
   */
  racialTradeBonusOverride?: boolean | null;
  /**
   * Stage 10 Customize: Free City flag.
   * When true, excludes the settlement's urban revenue & expenses from its territorial lord's ledger.
   */
  isFreeCity?: boolean;
  /**
   * Stage 10 Customize: Optional per-settlement urban tax rate override in gp/urban family/mo
   * (null/undefined = inherit domain's defaultUrbanTaxRateGp).
   */
  customUrbanTaxRateGp?: number | null;
  /**
   * Stage 10 Customize: When true, settlement pays its own liturgies -> excluded from domain liturgy expense.
   */
  selfPaidLiturgies?: boolean;
  /**
   * Stage 10 Customize: Monthly monopoly revenue rate in gp/urban family/mo (default 0, e.g. 0.81).
   */
  monopolyRatePerFamilyGp?: number;
  /** Optional GM notes describing monopolies, charters, or urban fiscal arrangements. */
  monopolyNotes?: string;
  /**
   * Optional GM lock protecting this settlement's urbanFamilies from Domain Big-Brush
   * bulk redistribution when "Keep pinned fixed" is enabled (omitted/false by default).
   */
  pinnedInDomainBrush?: boolean;
  /** Stage 13a: Optional per-settlement market profile, craft specialization & GM DM overrides. */
  market?: SettlementMarketData;
  tags: string[];
  notes: string;
}

export function getEffectiveMarketClass(
  settlement: Pick<SettlementRecord, 'settlementType' | 'marketClassOverride'>,
): MarketClass {
  return (
    settlement.marketClassOverride ??
    SETTLEMENT_TYPE_BY_ID[settlement.settlementType].defaultMarketClass
  );
}

/**
 * Evaluates normalized racial shares on a settlement for urban bonus calculations
 * (RULES.md §3.6; JJ p. 404). Unset raceComposition defaults cleanly to 100% Human.
 */
function evaluateSettlementRacialShares(comp: RaceComposition | null | undefined): {
  humansPct: number;
  elvesPct: number;
  dwarvesPct: number;
  halflingsPct: number;
  otherPct: number;
  nonHumanSharePct: number;
  minoritySharePct: number;
  autoElvenOrDwarvenMastery: boolean;
} {
  if (!comp) {
    return {
      humansPct: 100,
      elvesPct: 0,
      dwarvesPct: 0,
      halflingsPct: 0,
      otherPct: 0,
      nonHumanSharePct: 0,
      minoritySharePct: 0,
      autoElvenOrDwarvenMastery: false,
    };
  }

  const h = Number.isFinite(comp.humans) ? Math.max(0, comp.humans) : 0;
  const e = Number.isFinite(comp.elves) ? Math.max(0, comp.elves) : 0;
  const d = Number.isFinite(comp.dwarves) ? Math.max(0, comp.dwarves) : 0;
  const ha = Number.isFinite(comp.halflings) ? Math.max(0, comp.halflings) : 0;
  const otherList = Array.isArray(comp.other)
    ? comp.other.map((o) => (Number.isFinite(o.pct) ? Math.max(0, o.pct) : 0))
    : [];
  const otherSum = otherList.reduce((acc, v) => acc + v, 0);
  const total = h + e + d + ha + otherSum;

  if (total <= 0) {
    const def = createDefaultRaceComposition();
    return {
      humansPct: def.humans,
      elvesPct: 0,
      dwarvesPct: 0,
      halflingsPct: 0,
      otherPct: 0,
      nonHumanSharePct: 0,
      minoritySharePct: 0,
      autoElvenOrDwarvenMastery: false,
    };
  }

  const scale = 100 / total;
  const humansPct = h * scale;
  const elvesPct = e * scale;
  const dwarvesPct = d * scale;
  const halflingsPct = ha * scale;
  const otherPct = otherSum * scale;
  const nonHumanSharePct = Math.max(0, 100 - humansPct);

  const allShares = [humansPct, elvesPct, dwarvesPct, halflingsPct, ...otherList.map((v) => v * scale)];
  const maxRacePct = Math.max(...allShares);
  const minoritySharePct = Math.max(0, 100 - maxRacePct);

  // Elven or dwarven settlement: elves >= 50%, dwarves >= 50%, or combined elves+dwarves >= 50% and exceeding humans
  const autoElvenOrDwarvenMastery =
    elvesPct >= 50 - 1e-6 ||
    dwarvesPct >= 50 - 1e-6 ||
    (elvesPct + dwarvesPct >= 50 - 1e-6 && elvesPct + dwarvesPct > humansPct);

  return {
    humansPct,
    elvesPct,
    dwarvesPct,
    halflingsPct,
    otherPct,
    nonHumanSharePct,
    minoritySharePct,
    autoElvenOrDwarvenMastery,
  };
}

export type RacialTradeBonusReason =
  | 'none'
  | 'elven_dwarven_mastery'
  | 'non_human_diversity'
  | 'both_non_stacking'
  | 'override_on'
  | 'override_off';

export interface SettlementUrbanRevenueBreakdown {
  urbanFamilies: number;
  estimatedPersons: number;
  effectiveMarketClass: MarketClass;
  isMarketClassOverridden: boolean;
  strongholdOnlyWarning: boolean;
  dissolvesBelowThreshold: boolean;
  isFreeCity: boolean;
  selfPaidLiturgies: boolean;
  serviceRatePerFamilyGp: number;
  taxRatePerFamilyGp: number;
  isCustomTaxRate: boolean;
  liturgiesRatePerFamilyGp: number;
  monopolyRatePerFamilyGp: number;
  monopolyMonthlyGp: number;
  baseTradeRatePerFamilyGp: number;
  nonHumanSharePct: number;
  minoritySharePct: number;
  /** True when non-human share meets cutoff (JJ p. 404 positive externalities). */
  autoDiversityQualified: boolean;
  /** True when settlement qualifies as elven or dwarven (mastery bonus). */
  autoMasteryQualified: boolean;
  /** Auto-evaluated non-stacking racial trade bonus eligibility (mastery OR diversity). */
  autoRacialTradeBonusActive: boolean;
  /** Final active state of the single non-stacking racial trade bonus. */
  isRacialTradeBonusActive: boolean;
  /** True when GM `racialTradeBonusOverride` is explicitly set. */
  isRacialTradeBonusOverridden: boolean;
  /** Single non-stacking trade bonus gp/urban family/mo (at most 1x racialTradeBonusGp, never doubled). */
  racialTradeBonusPerFamilyGp: number;
  racialTradeBonusReason: RacialTradeBonusReason;
  /** Optional JJ p. 404 cultural-diversity morale penalty (-1 when toggle enabled and multiracial). */
  culturalDiversityMoralePenalty: number;
  tradeRatePerFamilyGp: number;
  uncappedTradeRatePerFamilyGp: number;
  tradeRateCapped: boolean;
  grossMonthlyGp: number;
  expensesMonthlyGp: number;
  netMonthlyGp: number;
  formulaSummary: string;
  sourceRef: string;
}

/**
 * Computes inspectable baseline ACKS II monthly urban revenue & expenses
 * (ACKS II Revised Rulebook p. 352) plus C1028 non-stacking racial urban trade bonus
 * (RULES.md §3.6; JJ p. 404), Stage 7b Transitional urban trade cap (RR p. 354),
 * and Stage 10 per-settlement Customize fiscal overrides.
 */
export function computeSettlementUrbanRevenue(
  settlement: Pick<
    SettlementRecord,
    | 'settlementType'
    | 'urbanFamilies'
    | 'marketClassOverride'
    | 'isFortified'
    | 'raceComposition'
    | 'racialTradeBonusOverride'
    | 'isFreeCity'
    | 'customUrbanTaxRateGp'
    | 'selfPaidLiturgies'
    | 'monopolyRatePerFamilyGp'
  >,
  rates?: {
    taxRateGp?: number;
    liturgiesRateGp?: number;
    garrisonRateGp?: number;
    titheRateGp?: number;
    upkeepRateGp?: number;
    /** Optional per-family urban trade cap (e.g. 1 gp/fam for Transitional domains, RR p. 354). */
    maxTradeRatePerFamilyGp?: number;
  },
  demographicRules: DemographicRulesConfig = DEFAULT_DEMOGRAPHIC_RULES,
): SettlementUrbanRevenueBreakdown {
  const urbanFamilies = Number.isFinite(settlement.urbanFamilies)
    ? Math.max(0, Math.floor(settlement.urbanFamilies))
    : 0;
  const personsPerFamily =
    Number.isFinite(demographicRules.personsPerFamily) && demographicRules.personsPerFamily > 0
      ? demographicRules.personsPerFamily
      : 5;
  const estimatedPersons = Math.round(urbanFamilies * personsPerFamily);

  const effectiveMarketClass = getEffectiveMarketClass(settlement);
  const isMarketClassOverridden = settlement.marketClassOverride !== null;
  const isFreeCity = Boolean(settlement.isFreeCity);
  const selfPaidLiturgies = Boolean(settlement.selfPaidLiturgies);
  const serviceRatePerFamilyGp = 4;

  const isCustomTaxRate =
    settlement.customUrbanTaxRateGp !== null &&
    settlement.customUrbanTaxRateGp !== undefined &&
    Number.isFinite(settlement.customUrbanTaxRateGp);
  const taxRatePerFamilyGp = isCustomTaxRate
    ? Math.max(0, settlement.customUrbanTaxRateGp as number)
    : Math.max(0, rates?.taxRateGp ?? 2);

  const liturgiesRatePerFamilyGp = selfPaidLiturgies
    ? 0
    : Math.max(0, rates?.liturgiesRateGp ?? 1);
  const garrisonRateGp = Math.max(0, rates?.garrisonRateGp ?? 2);
  const titheRateGp = Math.max(0, rates?.titheRateGp ?? 1);
  const upkeepRateGp = Math.max(0, rates?.upkeepRateGp ?? 1);
  const monopolyRatePerFamilyGp =
    typeof settlement.monopolyRatePerFamilyGp === 'number' &&
    Number.isFinite(settlement.monopolyRatePerFamilyGp)
      ? Math.max(0, settlement.monopolyRatePerFamilyGp)
      : 0;

  const racial = evaluateSettlementRacialShares(settlement.raceComposition);
  const cutoff = Number.isFinite(demographicRules.nonHumanDiversityCutoffPct)
    ? Math.max(0, demographicRules.nonHumanDiversityCutoffPct)
    : 5;

  // RULES.md §3.6 (non-stacking): qualifies if elven/dwarven settlement OR non-human share >= cutoff
  const autoMasteryQualified = racial.autoElvenOrDwarvenMastery;
  const autoDiversityQualified =
    cutoff <= 0
      ? racial.nonHumanSharePct > 1e-6
      : racial.nonHumanSharePct >= cutoff - 1e-6;
  const autoRacialTradeBonusActive = autoMasteryQualified || autoDiversityQualified;

  const isRacialTradeBonusOverridden =
    settlement.racialTradeBonusOverride !== null &&
    settlement.racialTradeBonusOverride !== undefined;
  const isRacialTradeBonusActive = isRacialTradeBonusOverridden
    ? Boolean(settlement.racialTradeBonusOverride)
    : autoRacialTradeBonusActive;

  let racialTradeBonusReason: RacialTradeBonusReason = 'none';
  if (isRacialTradeBonusOverridden) {
    racialTradeBonusReason = isRacialTradeBonusActive ? 'override_on' : 'override_off';
  } else if (autoMasteryQualified && autoDiversityQualified) {
    racialTradeBonusReason = 'both_non_stacking';
  } else if (autoMasteryQualified) {
    racialTradeBonusReason = 'elven_dwarven_mastery';
  } else if (autoDiversityQualified) {
    racialTradeBonusReason = 'non_human_diversity';
  }

  // Optional JJ p. 404 cultural-diversity morale penalty only triggers when truly multiracial
  const isMultiracialForMorale =
    cutoff <= 0
      ? racial.nonHumanSharePct > 1e-6 && racial.minoritySharePct > 1e-6
      : racial.nonHumanSharePct >= cutoff - 1e-6 && racial.minoritySharePct >= cutoff - 1e-6;
  const culturalDiversityMoralePenalty =
    demographicRules.enableCulturalDiversityMoralePenalty && isMultiracialForMorale ? -1 : 0;

  const belowMinimum = urbanFamilies < 75;
  if (belowMinimum && !settlement.isFortified) {
    return {
      urbanFamilies,
      estimatedPersons,
      effectiveMarketClass,
      isMarketClassOverridden,
      strongholdOnlyWarning: true,
      dissolvesBelowThreshold: true,
      isFreeCity,
      selfPaidLiturgies,
      serviceRatePerFamilyGp,
      taxRatePerFamilyGp,
      isCustomTaxRate,
      liturgiesRatePerFamilyGp,
      monopolyRatePerFamilyGp,
      monopolyMonthlyGp: 0,
      baseTradeRatePerFamilyGp: 0,
      nonHumanSharePct: racial.nonHumanSharePct,
      minoritySharePct: racial.minoritySharePct,
      autoDiversityQualified,
      autoMasteryQualified,
      autoRacialTradeBonusActive,
      isRacialTradeBonusActive,
      isRacialTradeBonusOverridden,
      racialTradeBonusPerFamilyGp: 0,
      racialTradeBonusReason,
      culturalDiversityMoralePenalty,
      tradeRatePerFamilyGp: 0,
      uncappedTradeRatePerFamilyGp: 0,
      tradeRateCapped: false,
      grossMonthlyGp: 0,
      expensesMonthlyGp: 0,
      netMonthlyGp: 0,
      formulaSummary: '< 75 urban fam: dissolves into rural peasantry (0 gp urban rev)',
      sourceRef: 'ACKS II RR p. 352',
    };
  }

  const baseTradeRatePerFamilyGp = belowMinimum
    ? 0
    : MARKET_CLASS_BY_ID[effectiveMarketClass].tradeRevenuePerFamilyGp;
  const configuredBonus = Number.isFinite(demographicRules.racialTradeBonusGp)
    ? Math.max(0, demographicRules.racialTradeBonusGp)
    : 0.5;
  const racialTradeBonusPerFamilyGp =
    !belowMinimum && isRacialTradeBonusActive ? configuredBonus : 0;
  const uncappedTradeRatePerFamilyGp = baseTradeRatePerFamilyGp + racialTradeBonusPerFamilyGp;
  const maxTradeRate =
    typeof rates?.maxTradeRatePerFamilyGp === 'number' &&
    Number.isFinite(rates.maxTradeRatePerFamilyGp)
      ? Math.max(0, rates.maxTradeRatePerFamilyGp)
      : null;
  const tradeRateCapped =
    maxTradeRate !== null && uncappedTradeRatePerFamilyGp > maxTradeRate + 1e-9;
  const tradeRatePerFamilyGp = tradeRateCapped ? maxTradeRate! : uncappedTradeRatePerFamilyGp;

  const monopolyMonthlyGp = urbanFamilies * monopolyRatePerFamilyGp;
  const grossPerFamily =
    serviceRatePerFamilyGp + taxRatePerFamilyGp + tradeRatePerFamilyGp + monopolyRatePerFamilyGp;
  const expensePerFamily = garrisonRateGp + liturgiesRatePerFamilyGp + titheRateGp + upkeepRateGp;
  const grossMonthlyGp = urbanFamilies * grossPerFamily;
  const expensesMonthlyGp = urbanFamilies * expensePerFamily;
  const netMonthlyGp = grossMonthlyGp - expensesMonthlyGp;

  const tradeFormulaPart = tradeRateCapped
    ? `${tradeRatePerFamilyGp.toFixed(1)} trade (capped from ${uncappedTradeRatePerFamilyGp.toFixed(1)}, Transitional)`
    : racialTradeBonusPerFamilyGp > 0
      ? `${baseTradeRatePerFamilyGp.toFixed(1)} trade (+${racialTradeBonusPerFamilyGp.toFixed(1)} racial)`
      : `${tradeRatePerFamilyGp.toFixed(1)} trade`;
  const monopolyPart =
    monopolyRatePerFamilyGp > 0 ? ` + ${monopolyRatePerFamilyGp.toFixed(2)} monop` : '';
  const liturgyNote = selfPaidLiturgies ? ' [self-paid lit]' : '';

  const sourceRef = tradeRateCapped
    ? 'ACKS II RR pp. 352, 354'
    : racialTradeBonusPerFamilyGp > 0
      ? 'ACKS II RR p. 352; JJ p. 404; RULES.md §3.6'
      : 'ACKS II RR p. 352';

  return {
    urbanFamilies,
    estimatedPersons,
    effectiveMarketClass,
    isMarketClassOverridden,
    strongholdOnlyWarning: belowMinimum,
    dissolvesBelowThreshold: false,
    isFreeCity,
    selfPaidLiturgies,
    serviceRatePerFamilyGp,
    taxRatePerFamilyGp,
    isCustomTaxRate,
    liturgiesRatePerFamilyGp,
    monopolyRatePerFamilyGp,
    monopolyMonthlyGp,
    baseTradeRatePerFamilyGp,
    nonHumanSharePct: racial.nonHumanSharePct,
    minoritySharePct: racial.minoritySharePct,
    autoDiversityQualified,
    autoMasteryQualified,
    autoRacialTradeBonusActive,
    isRacialTradeBonusActive,
    isRacialTradeBonusOverridden,
    racialTradeBonusPerFamilyGp,
    racialTradeBonusReason,
    culturalDiversityMoralePenalty,
    tradeRatePerFamilyGp,
    uncappedTradeRatePerFamilyGp,
    tradeRateCapped,
    grossMonthlyGp,
    expensesMonthlyGp,
    netMonthlyGp,
    formulaSummary: `${urbanFamilies.toLocaleString()} fam × (4 svc + ${taxRatePerFamilyGp} tax + ${tradeFormulaPart}${monopolyPart}) − ${expensePerFamily} exp${liturgyNote}`,
    sourceRef,
  };
}

// ---------------------------------------------------------------------------
// Judges Journal Geographical / Terrain Features (JJ p. 62–78)
// Strictly separate from Hex Terrain Types!
// ---------------------------------------------------------------------------

export type FeatureCategory =
  | 'valuable'
  | 'unique'
  | 'dangerous'
  | 'lair'
  | 'custom';

export interface FeatureCategoryMeta {
  id: FeatureCategory;
  label: string;
  shortLabel: string;
  color: string;
  sourceRef: string;
}

export const FEATURE_CATEGORY_CATALOG: readonly FeatureCategoryMeta[] = [
  {
    id: 'valuable',
    label: 'Valuable Terrain Encounter',
    shortLabel: 'Valuable',
    color: '#52b788',
    sourceRef: 'ACKS II JJ p. 63–65',
  },
  {
    id: 'unique',
    label: 'Unique Terrain Encounter',
    shortLabel: 'Unique',
    color: '#a882dd',
    sourceRef: 'ACKS II JJ p. 67–69',
  },
  {
    id: 'dangerous',
    label: 'Dangerous Terrain Encounter',
    shortLabel: 'Dangerous',
    color: '#df6557',
    sourceRef: 'ACKS II JJ p. 65–67',
  },
  {
    id: 'lair',
    label: 'Lair',
    shortLabel: 'Lair',
    color: '#e09145',
    sourceRef: 'ACKS II JJ p. 62–78',
  },
  {
    id: 'custom',
    label: 'Custom Feature',
    shortLabel: 'Custom',
    color: '#5aa9d6',
    sourceRef: 'GM Custom',
  },
] as const;

export const FEATURE_CATEGORY_BY_ID: Record<FeatureCategory, FeatureCategoryMeta> =
  Object.fromEntries(
    FEATURE_CATEGORY_CATALOG.map((item) => [item.id, item]),
  ) as Record<FeatureCategory, FeatureCategoryMeta>;

export function isFeatureCategory(value: unknown): value is FeatureCategory {
  return typeof value === 'string' && Object.hasOwn(FEATURE_CATEGORY_BY_ID, value);
}

export interface FeaturePreset {
  id: string;
  category: Exclude<FeatureCategory, 'custom'>;
  label: string;
  summary: string;
  sourceRef: string;
}

export const FEATURE_PRESET_CATALOG: readonly FeaturePreset[] = [
  // Valuable Terrain Encounters (JJ p. 63–65)
  { id: 'valuable:cache', category: 'valuable', label: 'Cache', summary: 'Hidden supply stash, buried hoard, or forgotten goods', sourceRef: 'JJ p. 63' },
  { id: 'valuable:food', category: 'valuable', label: 'Food', summary: 'Abundant game, orchard, fishery, or edible forage', sourceRef: 'JJ p. 63' },
  { id: 'valuable:fountain', category: 'valuable', label: 'Fountain', summary: 'Pure spring, restorative well, or blessed water source', sourceRef: 'JJ p. 63' },
  { id: 'valuable:hidden_settlement', category: 'valuable', label: 'Hidden Settlement', summary: 'Secluded enclave, hermitage, or concealed community', sourceRef: 'JJ p. 64' },
  { id: 'valuable:monster_carcass', category: 'valuable', label: 'Monster Carcass', summary: 'Remains of a slain creature with salvageable special components', sourceRef: 'JJ p. 64' },
  { id: 'valuable:ore', category: 'valuable', label: 'Ore / Mineral Vein', summary: 'Stone, iron, copper, silver/lead, gemstone, or gold deposit (+land value / mine site)', sourceRef: 'JJ p. 64' },
  { id: 'valuable:ruin', category: 'valuable', label: 'Ruin', summary: 'Ancient structure, abandoned tower, or dungeon entrance', sourceRef: 'JJ p. 64' },
  { id: 'valuable:safe_haven', category: 'valuable', label: 'Safe Haven', summary: 'Sheltered camp, cave, or defensible resting site', sourceRef: 'JJ p. 64' },
  { id: 'valuable:shortcut', category: 'valuable', label: 'Shortcut', summary: 'Hidden pass, ford, or trail easing travel through the hex', sourceRef: 'JJ p. 65' },
  { id: 'valuable:useful_herbs', category: 'valuable', label: 'Useful Herbs', summary: 'Medicinal, alchemical, or rare botanical stand', sourceRef: 'JJ p. 65' },
  { id: 'valuable:vista', category: 'valuable', label: 'Vista', summary: 'Commanding vantage point aiding scouting and navigation', sourceRef: 'JJ p. 65' },

  // Unique Terrain Encounters (JJ p. 67–69)
  { id: 'unique:complex_map', category: 'unique', label: 'Complex Map', summary: 'Labyrinthine topography, shifting paths, or unusual landmark network', sourceRef: 'JJ p. 67' },
  { id: 'unique:curse', category: 'unique', label: 'Curse', summary: 'Blighted ground or lingering arcane/divine malediction', sourceRef: 'JJ p. 67' },
  { id: 'unique:empowering_place', category: 'unique', label: 'Empowering Place', summary: 'Site granting boons or heightened vitality/prowess', sourceRef: 'JJ p. 67' },
  { id: 'unique:lesser_terrain', category: 'unique', label: 'Lesser Terrain', summary: 'Anomalous pocket biome embedded within surrounding terrain', sourceRef: 'JJ p. 68' },
  { id: 'unique:magical_place', category: 'unique', label: 'Magical Place', summary: 'Enchanted glade, standing stones, or persistent arcane phenomenon', sourceRef: 'JJ p. 68' },
  { id: 'unique:magical_resource', category: 'unique', label: 'Magical Resource', summary: 'Source of eldritch reagents, star-metal, or arcane material', sourceRef: 'JJ p. 68' },
  { id: 'unique:monstrous_shadow', category: 'unique', label: 'Monstrous Shadow', summary: 'Hunting ground or territorial sign of a legendary creature', sourceRef: 'JJ p. 68' },
  { id: 'unique:place_of_power', category: 'unique', label: 'Place of Power', summary: 'Ley nexus, sinkhole of evil, or consecrated holy locus', sourceRef: 'JJ p. 68' },
  { id: 'unique:portal', category: 'unique', label: 'Portal', summary: 'Gate to another plane, distant region, or underworld', sourceRef: 'JJ p. 69' },
  { id: 'unique:relic', category: 'unique', label: 'Relic', summary: 'Lost artifact, monumental statue, or relic of a past age', sourceRef: 'JJ p. 69' },
  { id: 'unique:truly_unique', category: 'unique', label: 'Truly Unique', summary: 'Singular campaign-defining wonder or anomaly', sourceRef: 'JJ p. 69' },

  // Dangerous Terrain Encounters (JJ p. 65–67)
  { id: 'dangerous:awful_despoiling', category: 'dangerous', label: 'Awful Despoiling', summary: 'Corrupted, defiled, or magically ruined zone', sourceRef: 'JJ p. 65' },
  { id: 'dangerous:challenge', category: 'dangerous', label: 'Challenge', summary: 'Natural obstacle requiring skill, climbing, or crossing checks', sourceRef: 'JJ p. 65' },
  { id: 'dangerous:enshrouding_terrain', category: 'dangerous', label: 'Enshrouding Terrain', summary: 'Dense mist, canopy, or maze impairing visibility and navigation', sourceRef: 'JJ p. 66' },
  { id: 'dangerous:foul_fountain', category: 'dangerous', label: 'Foul Fountain', summary: 'Tainted spring, acidic pool, or cursed water source', sourceRef: 'JJ p. 66' },
  { id: 'dangerous:hazard', category: 'dangerous', label: 'Hazard', summary: 'Rockslide, quicksand, sinkhole, gorge, or environmental peril', sourceRef: 'JJ p. 66' },
  { id: 'dangerous:plague', category: 'dangerous', label: 'Plague', summary: 'Miasma, contagion vector, or disease-ridden ground', sourceRef: 'JJ p. 66' },
  { id: 'dangerous:poison', category: 'dangerous', label: 'Poison', summary: 'Venomous flora, toxic fumes, or poisoned earth', sourceRef: 'JJ p. 66' },
  { id: 'dangerous:rough_going', category: 'dangerous', label: 'Rough Going', summary: 'Broken ground, scree, briars, or bog slowing movement', sourceRef: 'JJ p. 66' },
  { id: 'dangerous:spoilage', category: 'dangerous', label: 'Spoilage', summary: 'Rot, pests, or dampness ruining rations and gear', sourceRef: 'JJ p. 67' },
  { id: 'dangerous:trap', category: 'dangerous', label: 'Trap', summary: 'Natural snare, hunter pitfall, or ancient mechanical trap', sourceRef: 'JJ p. 67' },
  { id: 'dangerous:wasteland', category: 'dangerous', label: 'Wasteland', summary: 'Barren scar reducing hex fertility (-1 Land Value, min 3)', sourceRef: 'JJ p. 67' },

  // Lairs (JJ p. 62–78)
  { id: 'lair:monster_lair', category: 'lair', label: 'Monster Lair', summary: 'Wilderness den or nest of dangerous beasts or monsters', sourceRef: 'JJ p. 62–78' },
  { id: 'lair:humanoid_camp', category: 'lair', label: 'Humanoid Camp / Den', summary: 'Beastmen, orc, goblin, or tribal warband encampment', sourceRef: 'JJ p. 62–78' },
  { id: 'lair:undead_crypt', category: 'lair', label: 'Undead Crypt / Barrow', summary: 'Haunted tomb, cairn, or necromantic burial site', sourceRef: 'JJ p. 62–78' },
  { id: 'lair:bandit_hideout', category: 'lair', label: 'Bandit / Raider Hideout', summary: 'Outlaw camp, toll-ambush site, or smuggler roost', sourceRef: 'JJ p. 62–78' },
  { id: 'lair:apex_lair', category: 'lair', label: 'Dragon / Apex Lair', summary: 'Territory and hoard of a major apex monster', sourceRef: 'JJ p. 62–78' },
] as const;

export const FEATURE_PRESET_BY_ID: Record<string, FeaturePreset> = Object.fromEntries(
  FEATURE_PRESET_CATALOG.map((item) => [item.id, item]),
);

export function getFeaturePresetsForCategory(
  category: Exclude<FeatureCategory, 'custom'>,
): FeaturePreset[] {
  return FEATURE_PRESET_CATALOG.filter((item) => item.category === category);
}

/**
 * Reusable user-defined custom geographical feature type stored in campaign JSON.
 */
export interface CustomFeatureTemplate {
  id: string;
  name: string;
  color: string;
  summary: string;
}

export interface GeoFeatureRecord {
  /** Stable persistent identifier. */
  id: string;
  name: string;
  category: FeatureCategory;
  /** Built-in Judges Journal preset ID, CustomFeatureTemplate ID, or 'custom:ad_hoc'. */
  subtypeId: string;
  /** Editable display label for the feature's subtype/kind. */
  subtypeLabel: string;
  /** Authoritative map image X coordinate (px). */
  x: number;
  /** Authoritative map image Y coordinate (px). */
  y: number;
  /** Optional marker color override (defaults to category or custom template color). */
  customColor: string | null;
  tags: string[];
  notes: string;
}

export function getFeatureDisplayColor(
  feature: Pick<GeoFeatureRecord, 'category' | 'subtypeId' | 'customColor'>,
  customTemplates: readonly CustomFeatureTemplate[],
): string {
  if (feature.customColor && feature.customColor.trim().length > 0) {
    return feature.customColor;
  }
  if (feature.category === 'custom') {
    const tpl = customTemplates.find((t) => t.id === feature.subtypeId);
    if (tpl && tpl.color.trim().length > 0) return tpl.color;
  }
  return FEATURE_CATEGORY_BY_ID[feature.category].color;
}

// ---------------------------------------------------------------------------
// World State Container (Unified Undo/Redo Target)
// ---------------------------------------------------------------------------

export interface CampaignWorldState {
  hexLayers: MultiscaleHexLayers;
  settlements: SettlementRecord[];
  features: GeoFeatureRecord[];
  customFeatureTemplates: CustomFeatureTemplate[];
  domains: DomainRecord[];
  domainTerritories: DomainTerritoryPiece[];
  rulers: RulerCharacterRecord[];
  politicsRules: PoliticsRulesConfig;
  demographicRules: DemographicRulesConfig;
  mines: MineRecord[];
  miningRules: MiningRulesConfig;
  marketRules: MarketRulesConfig;
  marketState?: CampaignMarketState;
  tradeRoutes: TradeRouteRecord[];
  hexRoads: HexRoadRecord[];
  campaignClock: CampaignClockState;
}

export function createStableId(
  prefix: 'stl' | 'ftr' | 'tpl' | 'dom' | 'min' | 'rlr' | 'evt' | 'snp' | 'trt' | 'road' | 'mkt',
): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  const rand = Math.random().toString(36).slice(2).padEnd(8, '0').slice(0, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function createSettlementFromCandidate(
  candidate: DetectedSettlementCandidate,
): SettlementRecord {
  const defaults = visualHintToDefaultSettlement(candidate.visualHint);
  return {
    id: candidate.recognized ? `stl-map-${candidate.slug}` : createStableId('stl'),
    ...(!candidate.recognized ? { detectionAnchor: { ...candidate.position } } : {}),
    name: candidate.name,
    x: candidate.position.x,
    y: candidate.position.y,
    settlementType: defaults.settlementType,
    urbanFamilies: defaults.urbanFamilies,
    marketClassOverride: null,
    isFortified: defaults.isFortified,
    source: 'recognized',
    tags: candidate.recognized ? ['map-recognized'] : ['map-detected'],
    notes: candidate.iconNote ?? '',
  };
}

/**
 * Generic slugs are local to a scan. Match by original location, giving each
 * anchor to at most one candidate. A crowded cluster may need to reassign a
 * prior match to its next-nearest anchor to leave room for another label.
 */
function matchGenericDetections(
  existing: readonly SettlementRecord[],
  candidates: readonly DetectedSettlementCandidate[],
  radius: number,
): Set<DetectedSettlementCandidate> {
  const anchors = existing.filter(
    (s) => s.source === 'recognized' &&
      (s.detectionAnchor || /^stl-map-detected-\d+$/.test(s.id) || s.tags.includes('map-detected')),
  );
  const choices = [];
  for (const candidate of candidates) {
    if (candidate.recognized) continue;
    const { x, y } = candidate.position;
    const neighbors = [];
    for (const s of anchors) {
      const anchor = s.detectionAnchor ?? s;
      const distance = Math.hypot(anchor.x - x, anchor.y - y);
      if (distance <= radius) neighbors.push({ id: s.id, distance });
    }
    if (!neighbors.length) continue;
    neighbors.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
    choices.push({ candidate, neighbors });
  }
  choices.sort((a, b) =>
    a.neighbors[0]!.distance - b.neighbors[0]!.distance ||
    a.candidate.position.x - b.candidate.position.x ||
    a.candidate.position.y - b.candidate.position.y,
  );

  type Choice = (typeof choices)[number];
  const matches = new Map<string, Choice>();
  function assign(choice: Choice, visited: Set<string>): boolean {
    const free = choice.neighbors.find(({ id }) => !matches.has(id));
    if (free) {
      matches.set(free.id, choice);
      return true;
    }
    for (const { id } of choice.neighbors) {
      if (visited.has(id)) continue;
      visited.add(id);
      if (assign(matches.get(id)!, visited)) {
        matches.set(id, choice);
        return true;
      }
    }
    return false;
  }
  for (const choice of choices) assign(choice, new Set());
  return new Set([...matches.values()].map(({ candidate }) => candidate));
}

/** Recognition is additive. An absent label never deletes a GM's settlement. */
export function mergeRecognizedSettlements(
  existing: readonly SettlementRecord[],
  candidates: readonly DetectedSettlementCandidate[],
  dedupeRadiusPx = 90,
): { merged: SettlementRecord[]; addedCount: number; skippedCount: number } {
  const matched = matchGenericDetections(existing, candidates, dedupeRadiusPx);
  const merged = [...existing];
  const names = new Set(existing.map((s) => s.name.trim().toLowerCase()));
  let nextNumber = 1;
  for (const candidate of candidates) {
    if (matched.has(candidate)) continue;
    if (candidate.recognized && merged.some((s) =>
      s.id === `stl-map-${candidate.slug}` ||
      (s.name.trim().toLowerCase() === candidate.name.trim().toLowerCase() &&
        Math.hypot(s.x - candidate.position.x, s.y - candidate.position.y) <= dedupeRadiusPx),
    )) continue;

    const created = createSettlementFromCandidate(candidate);
    if (!candidate.recognized && names.has(created.name.toLowerCase())) {
      while (names.has(`detected settlement #${nextNumber}`)) nextNumber++;
      created.name = `Detected Settlement #${nextNumber++}`;
    }
    names.add(created.name.toLowerCase());
    merged.push(created);
  }

  const addedCount = merged.length - existing.length;
  return { merged, addedCount, skippedCount: candidates.length - addedCount };
}

// ---------------------------------------------------------------------------
// Spatial Containment Helpers (Derived from Authoritative (x, y) Coordinates)
// ---------------------------------------------------------------------------

export function getEntityHexCoord(
  entity: { x: number; y: number },
  baseGridConfig: HexGridConfig,
  resolution: HexResolutionMiles,
  calibration: ScaleCalibration,
): AxialCoord {
  const activeConfig = gridConfigForResolution(baseGridConfig, resolution);
  return imagePointToHex({ x: entity.x, y: entity.y }, activeConfig, calibration);
}

export function getSettlementsInHex(
  settlements: readonly SettlementRecord[],
  coord: AxialCoord,
  baseGridConfig: HexGridConfig,
  resolution: HexResolutionMiles,
  calibration: ScaleCalibration,
): SettlementRecord[] {
  const targetKey = hexKey(coord);
  return settlements.filter(
    (s) => hexKey(getEntityHexCoord(s, baseGridConfig, resolution, calibration)) === targetKey,
  );
}

/** Build each scale once, on first use. Recreate when features or grid geometry change. */
export function createHexFeatureIndex(
  features: readonly GeoFeatureRecord[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
) {
  const layers = new Map<HexResolutionMiles, Map<string, GeoFeatureRecord[]>>();
  return (resolution: HexResolutionMiles, coord: AxialCoord): readonly GeoFeatureRecord[] => {
    let layer = layers.get(resolution);
    if (!layer) {
      layer = new Map<string, GeoFeatureRecord[]>();
      const grid = gridConfigForResolution(baseConfig, resolution);
      for (const feature of features) {
        const key = hexKey(imagePointToHex(feature, grid, calibration));
        const bucket = layer.get(key);
        if (bucket) bucket.push(feature);
        else layer.set(key, [feature]);
      }
      layers.set(resolution, layer);
    }
    return layer.get(hexKey(coord)) ?? [];
  };
}

export type HexFeatureIndex = ReturnType<typeof createHexFeatureIndex>;

export function getFeaturesInHex(
  features: readonly GeoFeatureRecord[],
  coord: AxialCoord,
  baseGridConfig: HexGridConfig,
  resolution: HexResolutionMiles,
  calibration: ScaleCalibration,
): GeoFeatureRecord[] {
  const targetKey = hexKey(coord);
  return features.filter(
    (f) => hexKey(getEntityHexCoord(f, baseGridConfig, resolution, calibration)) === targetKey,
  );
}

export function sanitizeSettlementTags(tags: readonly string[]): string[] {
  return normalizeTags(tags);
}
