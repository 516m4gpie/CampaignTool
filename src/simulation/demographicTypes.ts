import type { HexSplitAxis } from '../geometry/polygonIntersection';
import type { DomainClassification } from '../politics/domains';

// ---------------------------------------------------------------------------
// Campaign-Level Demographic Rules Configuration (RULES.md §3.3–3.7, §4)
// ---------------------------------------------------------------------------

export type RoundingMode = 'round' | 'floor' | 'ceil';

export interface GrowthLimitsPer6MiHex {
  outlands: number;
  borderlands: number;
  civilized: number;
}

export const C1028_DEFAULT_GROWTH_LIMITS: Readonly<GrowthLimitsPer6MiHex> = {
  outlands: 340,
  borderlands: 700,
  civilized: 1400,
};

export const ACKS_II_DEFAULT_GROWTH_LIMITS: Readonly<GrowthLimitsPer6MiHex> = {
  outlands: 185,
  borderlands: 375,
  civilized: 780,
};

/** ACKS II RR p. 353 Barbarian Clanhold rural population cap per 6-mile hex. */
export const BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI = 125;

export interface DemographicRulesConfig {
  /** Persons per family for estimated headcount (RULES.md §3.3, default 5). */
  personsPerFamily: number;
  /** Base rural peasant family cap per 6-mile hex by classification (RULES.md §3.4). */
  growthLimitsPer6Mi: GrowthLimitsPer6MiHex;
  /**
   * Optional ACKS II RR p. 353 Barbarian Clanhold rural cap per 6-mile hex (default 125).
   * Omitted when equal to the default 125 for backwards-compatible save parity.
   */
  barbarianMaxFamiliesPer6Mi?: number;
  /** Optional RR p. 340 littoral hex bonus: +1 hex-limit per adjacent fishable water hex. */
  enableLittoralWaterBonus: boolean;
  /** Major river (hasRiver) growth-limit multiplier (default 1.0 until changed by GM, RULES.md §4 #2). */
  majorRiverCapMultiplier: number;
  /** Rounding convention for fractional church land shares (RULES.md §4 #4). */
  churchRoundingMode: RoundingMode;
  /** Minimum non-human % share required to trigger JJ p. 404 urban diversity bonus (default 5). */
  nonHumanDiversityCutoffPct: number;
  /**
   * Single non-stacking urban trade revenue bonus gp/urban family/mo (default 0.5, RULES.md §3.6),
   * awarded at most once if the settlement is elven/dwarven OR has non-human share >= cutoff.
   */
  racialTradeBonusGp: number;
  /** Optional JJ p. 404 cultural diversity morale penalty toggle (default false, RULES.md §3.6). */
  enableCulturalDiversityMoralePenalty: boolean;
}

export function getBarbarianMaxFamiliesPer6Mi(
  rules?: Pick<DemographicRulesConfig, 'barbarianMaxFamiliesPer6Mi'> | null,
): number {
  const raw = rules?.barbarianMaxFamiliesPer6Mi;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  return BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI;
}

export function createDefaultDemographicRules(): DemographicRulesConfig {
  return {
    personsPerFamily: 5,
    growthLimitsPer6Mi: { ...C1028_DEFAULT_GROWTH_LIMITS },
    enableLittoralWaterBonus: false,
    majorRiverCapMultiplier: 1.0,
    churchRoundingMode: 'round',
    nonHumanDiversityCutoffPct: 5,
    racialTradeBonusGp: 0.5,
    enableCulturalDiversityMoralePenalty: false,
  };
}

const _defaultDemographicRules = createDefaultDemographicRules();
export const DEFAULT_DEMOGRAPHIC_RULES: Readonly<
  Omit<DemographicRulesConfig, 'growthLimitsPer6Mi'> & {
    readonly growthLimitsPer6Mi: Readonly<DemographicRulesConfig['growthLimitsPer6Mi']>;
  }
> = Object.freeze({
  ..._defaultDemographicRules,
  growthLimitsPer6Mi: Object.freeze({ ..._defaultDemographicRules.growthLimitsPer6Mi }),
});

// ---------------------------------------------------------------------------
// Peasant Serfdom & Level of Freedom (RULES.md §3.7)
// ---------------------------------------------------------------------------

export type SerfdomCategory =
  | 'full_serf'
  | 'two_thirds_serf'
  | 'one_third_serf'
  | 'freeholder';

export interface SerfdomCategoryMeta {
  id: SerfdomCategory;
  label: string;
  shortLabel: string;
  /** Exact integer freedom weight 0..3 representing 0, 1/3, 2/3, 1. */
  freedomWeight: 0 | 1 | 2 | 3;
  color: string;
}

export const SERFDOM_CATALOG: readonly SerfdomCategoryMeta[] = [
  { id: 'full_serf', label: 'Full Serf', shortLabel: 'Full', freedomWeight: 0, color: '#a8514a' },
  { id: 'two_thirds_serf', label: '2/3 Serf', shortLabel: '2/3', freedomWeight: 1, color: '#c48345' },
  { id: 'one_third_serf', label: '1/3 Serf', shortLabel: '1/3', freedomWeight: 2, color: '#c9b355' },
  { id: 'freeholder', label: 'Free Peasant', shortLabel: 'Free', freedomWeight: 3, color: '#56a674' },
] as const;

export const SERFDOM_CATEGORIES: readonly SerfdomCategory[] = [
  'full_serf',
  'two_thirds_serf',
  'one_third_serf',
  'freeholder',
] as const;

export const SERFDOM_FREEDOM_WEIGHTS: Readonly<Record<SerfdomCategory, 0 | 1 | 2 | 3>> = {
  full_serf: 0,
  two_thirds_serf: 1,
  one_third_serf: 2,
  freeholder: 3,
};

export interface SerfdomCounts {
  full_serf: number;
  two_thirds_serf: number;
  one_third_serf: number;
  freeholder: number;
}

export function createZeroSerfdomCounts(): SerfdomCounts {
  return {
    full_serf: 0,
    two_thirds_serf: 0,
    one_third_serf: 0,
    freeholder: 0,
  };
}

export function createDefaultSerfdomCounts(totalFamilies: number): SerfdomCounts {
  const n = Number.isFinite(totalFamilies) ? Math.max(0, Math.round(totalFamilies)) : 0;
  return {
    full_serf: n,
    two_thirds_serf: 0,
    one_third_serf: 0,
    freeholder: 0,
  };
}

// ---------------------------------------------------------------------------
// Races / Ancestry Composition (RULES.md §3.6)
// ---------------------------------------------------------------------------

export type CoreRaceId = 'humans' | 'elves' | 'dwarves' | 'halflings';

export interface CoreRaceMeta {
  id: CoreRaceId;
  label: string;
  color: string;
}

export const CORE_RACE_CATALOG: readonly CoreRaceMeta[] = [
  { id: 'humans', label: 'Humans', color: '#c9a66b' },
  { id: 'elves', label: 'Elves', color: '#5ca977' },
  { id: 'dwarves', label: 'Dwarves', color: '#b86b43' },
  { id: 'halflings', label: 'Halflings', color: '#6b9ac4' },
] as const;

export interface CustomRaceShare {
  id: string;
  label: string;
  /** Share percentage in [0, 100]. */
  pct: number;
}

/**
 * Racial / ancestry share distribution summing to 100%.
 * Unset/null always defaults to 100% Human.
 */
export interface RaceComposition {
  humans: number;
  elves: number;
  dwarves: number;
  halflings: number;
  other?: CustomRaceShare[];
}

export function createDefaultRaceComposition(): RaceComposition {
  return {
    humans: 100,
    elves: 0,
    dwarves: 0,
    halflings: 0,
  };
}

export function isDefaultHumanRaceComposition(
  comp: RaceComposition | null | undefined,
): boolean {
  if (!comp) return true;
  const hasOther = Boolean(comp.other && comp.other.some((o) => Math.abs(o.pct) >= 1e-6));
  return (
    Math.abs(comp.humans - 100) < 1e-6 &&
    Math.abs(comp.elves) < 1e-6 &&
    Math.abs(comp.dwarves) < 1e-6 &&
    Math.abs(comp.halflings) < 1e-6 &&
    !hasOther
  );
}

// ---------------------------------------------------------------------------
// Hex Rural Demographics & Optional Per-Half Override Model
// ---------------------------------------------------------------------------

export type ChurchShareMode = 'percent' | 'families';

export interface RuralDemographicProfile {
  /** Total rural peasant families (includes both secular-lord and church families; no double counting). */
  ruralFamilies: number;
  /** Authoring mode for church split: percentage of ruralFamilies or explicit integer count. */
  churchMode: ChurchShareMode;
  /** Church land share percentage in [0, 100] (authoritative when churchMode === 'percent'). */
  churchSharePct: number;
  /** Explicit church family count in [0, ruralFamilies] (authoritative when churchMode === 'families'). */
  churchFamilies: number;
  /** Serfdom distribution of secular-lord peasant families (sums to N_secular). */
  secularSerfdom: SerfdomCounts;
  /** Independent serfdom distribution of church peasant families (sums to N_church). */
  churchSerfdom: SerfdomCounts;
  /** Racial composition of rural families (shares summing to 100%). */
  raceComposition: RaceComposition;
  /**
   * Optional GM lock protecting this hex/half-hex from Domain Big-Brush bulk redistribution
   * when "Keep pinned fixed" is enabled (omitted/false by default).
   */
  pinnedInDomainBrush?: boolean;
}

export interface HalfHexDemographicsOverride {
  axis: HexSplitAxis;
  negative: RuralDemographicProfile;
  positive: RuralDemographicProfile;
}

export interface HexDemographics {
  /** Authoritative whole-hex rural demographics (used directly or split 50/50 unless halfOverrides is set). */
  whole: RuralDemographicProfile;
  /**
   * Optional independent per-half rural demographics when a hex is split along `axis`.
   * When null/undefined, split halves automatically derive 50% of `whole`.
   */
  halfOverrides?: HalfHexDemographicsOverride | null;
  /** Optional explicit classification override for cap calculation (null = derive from domain / civilized). */
  classificationOverride?: DomainClassification | null;
  /** Reserved Stage 9 hook: free miner families deducted 1:1 from agricultural max pop (default 0). */
  minerFamilies?: number;
  /** Optional explicit GM max rural families override (null = use computed cap; never overwrites computed). */
  maxRuralFamiliesOverride?: number | null;
  /**
   * When true (used on 3-mi / 1-mi fine hexes), this record explicitly overrides
   * coarser inherited demographics even when all counts/settings are zero/default.
   * Absent (`undefined`/`null`) `HexRecord.demographics` means "inherit from coarser layer(s)".
   */
  explicitOverride?: boolean;
}

export function createDefaultRuralProfile(ruralFamilies = 0): RuralDemographicProfile {
  const n = Number.isFinite(ruralFamilies) ? Math.max(0, Math.round(ruralFamilies)) : 0;
  return {
    ruralFamilies: n,
    churchMode: 'percent',
    churchSharePct: 0,
    churchFamilies: 0,
    secularSerfdom: createDefaultSerfdomCounts(n),
    churchSerfdom: createZeroSerfdomCounts(),
    raceComposition: createDefaultRaceComposition(),
  };
}

export function createDefaultHexDemographics(
  ruralFamilies = 0,
  options?: { explicitOverride?: boolean },
): HexDemographics {
  return {
    whole: createDefaultRuralProfile(ruralFamilies),
    halfOverrides: null,
    classificationOverride: null,
    minerFamilies: 0,
    maxRuralFamiliesOverride: null,
    ...(options?.explicitOverride ? { explicitOverride: true } : {}),
  };
}

export function isRuralProfileEmpty(profile: RuralDemographicProfile | null | undefined): boolean {
  if (!profile) return true;
  if (profile.pinnedInDomainBrush) return false;
  const hasNonFullSerf =
    profile.secularSerfdom.two_thirds_serf > 0 ||
    profile.secularSerfdom.one_third_serf > 0 ||
    profile.secularSerfdom.freeholder > 0 ||
    profile.churchSerfdom.two_thirds_serf > 0 ||
    profile.churchSerfdom.one_third_serf > 0 ||
    profile.churchSerfdom.freeholder > 0;
  return (
    profile.ruralFamilies === 0 &&
    profile.churchSharePct === 0 &&
    profile.churchFamilies === 0 &&
    !hasNonFullSerf &&
    isDefaultHumanRaceComposition(profile.raceComposition)
  );
}

export function hasNonEmptyDemographics(demo: HexDemographics | null | undefined): boolean {
  if (!demo) return false;
  if (demo.explicitOverride) return true;
  if (!isRuralProfileEmpty(demo.whole)) return true;
  if (demo.halfOverrides) return true;
  if (demo.classificationOverride != null) return true;
  if ((demo.minerFamilies ?? 0) > 0) return true;
  if (demo.maxRuralFamiliesOverride != null) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Calculation Output Contracts (implemented in src/simulation/demographics.ts)
// ---------------------------------------------------------------------------

export interface FreedomMoraleBreakdown {
  totalFamilies: number;
  counts: SerfdomCounts;
  /** Exact weighted numerator W = N_2/3 + 2*N_1/3 + 3*N_free. */
  weightedNumerator: number;
  /** Exact denominator 3 * N. */
  weightedDenominator: number;
  /** Effective freedom in [0, 1], or null when totalFamilies === 0 (never NaN). */
  averageFreedom: number | null;
  /** Freedom-related domain morale modifier (+0, +1, +2), or null when totalFamilies === 0. */
  moraleModifier: 0 | 1 | 2 | null;
  formulaSummary: string;
}

export interface ChurchSplitResult {
  ruralFamilies: number;
  churchFamilies: number;
  secularFamilies: number;
  effectiveChurchSharePct: number;
  secularSerfdom: SerfdomCounts;
  churchSerfdom: SerfdomCounts;
  /** Pooled counts (secular + church actual statuses) used for land value and domain morale. */
  pooledSerfdom: SerfdomCounts;
  /**
   * Secular revenue view (RULES.md §3.7): church families are reported separately as
   * functionally freeholders relative to the secular lord (while landlord dues go to the church).
   */
  secularRevenueView: {
    secularLordSerfdom: SerfdomCounts;
    churchAsSecularFreeholders: number;
    effectiveSecularTaxSerfdom: SerfdomCounts;
  };
}

export interface HexCapBreakdown {
  classification: DomainClassification;
  classificationSource: 'hex_override' | 'domain' | 'civilized_default';
  /** True when the effective base cap reflects a Barbarian Clanhold (RR p. 353, 125 fam/6-mi hex). */
  isBarbarianCap?: boolean;
  baseCapPer6Mi: number;
  areaScaleFactor: number;
  isWaterHex: boolean;
  adjacentWaterHexCount: number;
  littoralBonusHexUnits: number;
  hasRiver: boolean;
  riverMultiplier: number;
  minerFamiliesDeducted: number;
  computedMaxRuralFamilies: number;
  effectiveMaxRuralFamilies: number;
  isOverridden: boolean;
  formulaSummary: string;
}

export interface HalfHexDemographicInspection {
  side: 'negative' | 'positive';
  domainId: string | null;
  profile: RuralDemographicProfile;
  halfMaxRuralFamilies: number;
  capUtilizationPct: number | null;
  exceedsHalfCap: boolean;
  churchSplit: ChurchSplitResult;
  freedomMorale: FreedomMoraleBreakdown;
  estimatedPersons: number;
}

export interface HexDemographicsInspection {
  resolution: 6 | 3 | 1;
  cap: HexCapBreakdown;
  /** True when the hex has active per-half demographic overrides. */
  isHalfCustomized: boolean;
  /** Total rural families across the hex (whole, or neg + pos when customized). */
  totalRuralFamilies: number;
  estimatedRuralPersons: number;
  capUtilizationPct: number | null;
  exceedsHexCap: boolean;
  /** Pooled church split across the hex. */
  churchSplit: ChurchSplitResult;
  /** Pooled freedom morale across all rural families in the hex. */
  freedomMorale: FreedomMoraleBreakdown;
  /** Family-weighted rural racial composition across the hex. */
  raceComposition: RaceComposition;
  /** Populated when `isHalfCustomized` is true. */
  halves: {
    axis: HexSplitAxis;
    negative: HalfHexDemographicInspection;
    positive: HalfHexDemographicInspection;
    combinedExceedsHexCap: boolean;
  } | null;
  warnings: string[];
}

export interface DomainDemographicSummary {
  domainId: string;
  ruralFamilies: number;
  minerFamilies: number;
  /** BtA Ch. 9: Dwarven Vault underground mushroom-farming families (exempt from surface ag caps). */
  piltgarinFamilies?: number;
  urbanFamilies: number;
  totalFamilies: number;
  estimatedRuralPersons: number;
  estimatedUrbanPersons: number;
  estimatedTotalPersons: number;
  ruralCarryingCapacity: number;
  capUtilizationPct: number | null;
  exceedsCap: boolean;
  churchFamilies: number;
  secularFamilies: number;
  churchSharePct: number;
  /** Pooled secular + church serfdom counts (land value & domain morale basis). */
  pooledSerfdom: SerfdomCounts;
  /** Secular-lord serfdom counts (excluding church families). */
  secularSerfdom: SerfdomCounts;
  /** Church-estate peasants' own actual serfdom counts. */
  churchSerfdom: SerfdomCounts;
  /** Secular revenue view (church families counted separately as functional freeholders). */
  secularRevenueFreeholderEquiv: SerfdomCounts;
  freedomMorale: FreedomMoraleBreakdown;
  ruralRaceComposition: RaceComposition;
  urbanRaceComposition: RaceComposition;
  totalRaceComposition: RaceComposition;
  /** Inspectable list of cap or demographic warnings across the domain's holdings. */
  warnings: string[];
}

export interface RegionalDemographicsSummary {
  ruralFamilies: number;
  minerFamilies: number;
  piltgarinFamilies?: number;
  urbanFamilies: number;
  totalFamilies: number;
  estimatedTotalPersons: number;
  ruralCarryingCapacity: number;
  capUtilizationPct: number | null;
  churchFamilies: number;
  churchSharePct: number;
  freedomMorale: FreedomMoraleBreakdown;
  totalRaceComposition: RaceComposition;
}

export interface HexOverlayDemographicSample {
  ruralFamilies: number;
  maxRuralFamilies: number;
  capUtilizationPct: number | null;
  averageFreedom: number | null;
  moraleModifier: 0 | 1 | 2 | null;
  churchSharePct: number;
}
