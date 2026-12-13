import {
  createDefaultHexRecord,
  hexKey,
  parseHexKey,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import {
  SETTLEMENT_TYPE_BY_ID,
  type SettlementRecord,
  type SettlementTypeId,
} from '../campaign/worldEntities';
import {
  getHexVertices,
  hexToImagePoint,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import {
  boxesOverlap,
  clipConvexPolygon,
  getHexPartPolygon,
  type HexHalfSide,
  type HexSplitAxis,
} from '../geometry/polygonIntersection';
import {
  formatHexPartLabel,
  getSettlementDirectDomain,
  getTerritoryPiecePolygon,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import {
  DEFAULT_DEMOGRAPHIC_RULES,
  SERFDOM_CATEGORIES,
  createDefaultHexDemographics,
  createDefaultRaceComposition,
  createDefaultRuralProfile,
  createZeroSerfdomCounts,
  isDefaultHumanRaceComposition,
  type DemographicRulesConfig,
  type FreedomMoraleBreakdown,
  type HexDemographics,
  type RaceComposition,
  type RoundingMode,
  type RuralDemographicProfile,
  type SerfdomCategory,
  type SerfdomCounts,
} from './demographicTypes';
import {
  addSerfdomCounts,
  applyRoundingMode,
  buildActiveMineCapSlots,
  buildDisjointCarvingAtResolution,
  computeDomainRuralTotals,
  computeFreedomMorale,
  computeHexCarryingCapacity,
  computeUncarvedAreaPx2,
  consumeMinesInUncarvedPoly,
  makePolyEntry,
  mergeHalfDemographicsIntoWhole,
  mergeWeightedRaceCompositions,
  normalizeRaceComposition,
  normalizeSerfdomCounts,
  resolveChurchSplit,
  resolveHexRecordForCap,
  sampleInheritedDemographicsForHex,
  scaleSerfdomCounts,
  serfdomCountsFromShares,
  splitWholeDemographicsToHalves,
  type InheritedDemographicsSample,
  type PolyEntry,
} from './demographics';
import {
  DEFAULT_MINING_RULES,
  type MineRecord,
  type MiningRulesConfig,
} from './miningTypes';

// ---------------------------------------------------------------------------
// Domain-Level "Big Brush" Population, Church-Share, Serfdom & Racial Editing
// ---------------------------------------------------------------------------

export type DomainBigBrushRuralMode =
  | 'carrying_capacity'
  | 'uniform'
  | 'scale_existing'
  | 'fill_empty';

export type DomainBigBrushUrbanMode = 'priority_by_tier' | 'scale_existing';

export type DomainBigBrushSerfdomScope = 'both' | 'secular_only' | 'church_only';

export type DomainBigBrushRaceScope = 'rural_and_urban' | 'rural_only' | 'urban_only';

export type SerfdomShares = Record<SerfdomCategory, number>;

export const DEFAULT_SERFDOM_SHARES: Readonly<SerfdomShares> = {
  full_serf: 100,
  two_thirds_serf: 0,
  one_third_serf: 0,
  freeholder: 0,
};

export interface DomainBigBrushRequest {
  domainId: string;
  /** Whether to redefine rural families across the domain's hexes. */
  applyRural: boolean;
  /** Target total rural peasant families across the domain. */
  targetRuralFamilies: number;
  /** Distribution strategy for rural families across editable hexes/half-hexes. */
  ruralMode: DomainBigBrushRuralMode;
  /** Whether to redefine church land share (%) across the domain's hexes. */
  applyChurchPct: boolean;
  /** Target overall church land share percentage in [0, 100]. */
  targetChurchPct: number;
  /** Whether to redefine urban families across the domain's direct settlements. */
  applyUrban: boolean;
  /** Target total urban families across the domain's direct settlements. */
  targetUrbanFamilies: number;
  /** Distribution strategy for urban families across editable settlements. */
  urbanMode: DomainBigBrushUrbanMode;
  /** Whether to redefine peasant serfdom category shares across unpinned hexes (default false). */
  applySerfdom?: boolean;
  /** Target 4-category serfdom shares (normalized to 100%). */
  targetSerfdomShares?: Partial<SerfdomShares>;
  /** Which peasant pools receive the serfdom mix ('both' | 'secular_only' | 'church_only'; default 'both'). */
  serfdomScope?: DomainBigBrushSerfdomScope;
  /** Whether to redefine racial/ancestry composition across unpinned hexes and/or settlements (default false). */
  applyRaceComposition?: boolean;
  /** Target racial/ancestry composition (normalized to 100%). */
  targetRaceComposition?: Partial<RaceComposition>;
  /** Which entities receive the racial composition ('rural_and_urban' | 'rural_only' | 'urban_only'; default 'rural_and_urban'). */
  raceScope?: DomainBigBrushRaceScope;
  /** When true, pinned hexes/half-hexes and pinned settlements stay fixed. */
  respectPinned: boolean;
  /**
   * Optional per-slot pin overrides (slotId -> pinned boolean) layered on top of
   * stored `RuralDemographicProfile.pinnedInDomainBrush` and persisted on Apply.
   */
  slotPinOverrides?: Readonly<Record<string, boolean>>;
  /**
   * Optional per-slot direct rural family overrides (slotId -> desired raw rural families).
   * Overridden slots are held fixed at their specified raw rural count during rural
   * distribution so the remaining domain budget redistributes across other editable slots
   * without forcibly pinning the overridden slot.
   */
  slotRuralOverrides?: Readonly<Record<string, number>>;
  /**
   * Optional per-settlement pin overrides (settlementId -> pinned boolean) layered on top of
   * stored `SettlementRecord.pinnedInDomainBrush` and persisted on Apply.
   */
  settlementPinOverrides?: Readonly<Record<string, boolean>>;
  /**
   * Optional per-settlement direct urban family overrides (settlementId -> desired urban families).
   * Overridden settlements are held fixed at their specified urban count during distribution so
   * the remaining domain urban budget redistributes across other editable settlements without
   * forcibly pinning the overridden settlement.
   */
  settlementUrbanOverrides?: Readonly<Record<string, number>>;
}

export interface PlannedRuralSlot {
  slotId: string;
  resolution: HexResolutionMiles;
  key: string;
  q: number;
  r: number;
  halfSide: 'whole' | HexHalfSide;
  splitAxis: HexSplitAxis | null;
  partLabel: string;
  uncarvedFraction: number;
  carryingCapacity: number;
  currentRawRural: number;
  plannedRawRural: number;
  currentEffectiveRural: number;
  plannedEffectiveRural: number;
  currentEffectiveChurch: number;
  plannedEffectiveChurch: number;
  currentChurchPct: number;
  plannedChurchPct: number;
  /** Exact target churchSharePct to store when church % is being overridden (null if unchanged). */
  assignedChurchSharePct: number | null;
  /** Exact target serfdom shares to apply to this slot (null if unchanged). */
  assignedSerfdomShares: SerfdomShares | null;
  /** Scope for serfdom override on this slot. */
  assignedSerfdomScope: DomainBigBrushSerfdomScope;
  /** Exact target racial composition to apply to this slot (null if unchanged). */
  assignedRaceComposition: RaceComposition | null;
  storedPinned: boolean;
  isPinned: boolean;
  isRuralFixed: boolean;
  isChurchFixed: boolean;
  /** True for fine-scale demographic overrides straddling a domain border (read-only). */
  isReadOnlyShared: boolean;
  exceedsCap: boolean;
  changed: boolean;
  /** Internal baseline seeded demographics for fine pieces lacking direct demographics. */
  seededDemo: HexDemographics | null;
}

export interface PlannedSettlementAllocation {
  settlementId: string;
  name: string;
  settlementType: SettlementTypeId;
  typeLabel: string;
  minFamilies: number;
  defaultFamilies: number;
  maxFamilies: number | null;
  isFreeCity: boolean;
  currentUrbanFamilies: number;
  plannedUrbanFamilies: number;
  /** Exact target racial composition to apply to this settlement (null if unchanged). */
  assignedRaceComposition: RaceComposition | null;
  storedPinned: boolean;
  isPinned: boolean;
  belowMin: boolean;
  aboveMax: boolean;
  changed: boolean;
}

export interface DomainBigBrushPlan {
  domainId: string;
  request: DomainBigBrushRequest;
  ruralSlots: PlannedRuralSlot[];
  settlements: PlannedSettlementAllocation[];
  currentRuralTotal: number;
  plannedRuralTotal: number;
  currentChurchFamilies: number;
  plannedChurchFamilies: number;
  currentChurchSharePct: number;
  plannedChurchSharePct: number;
  ruralCarryingCapacityTotal: number;
  currentUrbanTotal: number;
  plannedUrbanTotal: number;
  currentFreedomMorale: FreedomMoraleBreakdown;
  plannedFreedomMorale: FreedomMoraleBreakdown;
  currentRaceComposition: RaceComposition;
  plannedRaceComposition: RaceComposition;
  pinnedRuralSlotCount: number;
  pinnedSettlementCount: number;
  changedRuralSlotCount: number;
  changedSettlementCount: number;
  hasAnyChanges: boolean;
  warnings: string[];
}

export interface DomainBigBrushApplyResult {
  hexLayers: MultiscaleHexLayers;
  settlements: SettlementRecord[];
  plan: DomainBigBrushPlan;
}

// ---------------------------------------------------------------------------
// Internal Utilities
// ---------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Deterministic largest-remainder integer allocation summing to exactly `total`.
 * Ties break deterministically by original item index.
 */
export function allocateIntegersProportionally(
  total: number,
  weights: readonly number[],
): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const target = Math.max(0, Math.round(total));
  if (target === 0) return new Array<number>(n).fill(0);

  const safeWeights = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  let sumWeights = safeWeights.reduce((acc, w) => acc + w, 0);
  const effectiveWeights = sumWeights > 0 ? safeWeights : new Array<number>(n).fill(1);
  if (sumWeights <= 0) sumWeights = n;

  const entries = effectiveWeights.map((w, idx) => {
    const exact = (w / sumWeights) * target;
    const base = Math.floor(exact);
    return { idx, base, frac: exact - base };
  });

  const rem = target - entries.reduce((acc, e) => acc + e.base, 0);
  entries.sort((a, b) => {
    if (Math.abs(b.frac - a.frac) > 1e-12) return b.frac - a.frac;
    return a.idx - b.idx;
  });

  for (let i = 0; i < rem && i < entries.length; i++) {
    entries[i]!.base += 1;
  }

  const out = new Array<number>(n).fill(0);
  for (const e of entries) {
    out[e.idx] = e.base;
  }
  return out;
}

/** Canonical tie order shared by the brush and monthly population changes. */
export function compareRuralSlots(a: ModifiedCoarseSlotRef, b: ModifiedCoarseSlotRef): number {
  return b.resolution - a.resolution || a.q - b.q || a.r - b.r ||
    (a.halfSide < b.halfSide ? -1 : a.halfSide > b.halfSide ? 1 : 0);
}

/**
 * Each raw family contributes only the uncovered fraction of its slot.
 * Allocate floors in storage units, then spend ONE effective remainder across
 * slots in stable order. Losses are bounded by the raw population per slot.
 */
export function allocateRawFamilies(
  target: number,
  weights: readonly number[],
  fractions: readonly number[],
  limits?: readonly number[],
): number[] {
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const maxAt = (i: number) => limits?.[i] ?? Infinity;
  const raw: number[] = [];
  let residual = target;
  const entries = weights.map((weight, i) => {
    const fraction = fractions[i]!;
    const share = totalWeight > 0 ? weight / totalWeight : 1 / weights.length;
    const exact = Math.min(maxAt(i), target * share / fraction);
    const floor = Math.floor(exact + 1e-9);
    raw.push(floor);
    residual -= floor * fraction;
    return { i, fraction, remainder: exact - floor };
  });
  const tolerance = 1e-8;
  entries.sort((a, b) => Math.abs(b.remainder - a.remainder) > tolerance
    ? b.remainder - a.remainder : a.i - b.i);
  for (const { i, fraction } of entries) {
    if (residual <= tolerance) break;
    if (raw[i]! >= maxAt(i) || fraction > residual + tolerance) continue;
    raw[i]!++;
    residual -= fraction;
  }

  // A partial slot may have won a tie when another slot fits exactly.
  // Try exchanging one raw family before settling for a nonzero residual.
  if (residual > tolerance) {
    const donors = new Map<number, number>();
    for (const { i, fraction } of entries) {
      if (raw[i]! > 0) donors.set(Math.round(fraction / tolerance), i);
    }
    for (const { i, fraction } of entries) {
      if (raw[i]! >= maxAt(i)) continue;
      const donor = donors.get(Math.round((fraction - residual) / tolerance));
      if (donor !== undefined && Math.abs(fraction - fractions[donor]! - residual) < tolerance) {
        raw[donor]!--;
        raw[i]!++;
        return raw;
      }
    }
  }

  // With mixed fractions a different slot may fit the residual better.
  // Never iterate per family, even for large GM overrides.
  if (Math.abs(residual) > tolerance) {
    let bestError = Math.abs(residual);
    let bestIndex = -1;
    let bestAdd = 0;
    for (const { i, fraction } of entries) {
      const add = clamp(Math.round(residual / fraction), -raw[i]!, maxAt(i) - raw[i]!);
      const error = Math.abs(residual - add * fraction);
      if (error + tolerance < bestError) {
        bestIndex = i;
        bestAdd = add;
        bestError = error;
      }
    }
    if (bestIndex >= 0) raw[bestIndex]! += bestAdd;
  }
  return raw;
}

function scaleSerfdomCountsExact(counts: SerfdomCounts, desired: number): SerfdomCounts {
  const target = Math.max(0, Math.round(desired));
  if (target <= 0) {
    return { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 };
  }
  const keys = ['full_serf', 'two_thirds_serf', 'one_third_serf', 'freeholder'] as const;
  const sum = keys.reduce((acc, k) => acc + Math.max(0, counts[k]), 0);
  if (sum <= 0) {
    return { full_serf: target, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 };
  }
  const alloc = allocateIntegersProportionally(
    target,
    keys.map((k) => Math.max(0, counts[k])),
  );
  return {
    full_serf: alloc[0] ?? 0,
    two_thirds_serf: alloc[1] ?? 0,
    one_third_serf: alloc[2] ?? 0,
    freeholder: alloc[3] ?? 0,
  };
}

export function buildRuralProfileFromInheritedSample(
  sample: InheritedDemographicsSample,
): RuralDemographicProfile {
  const ruralInt = Math.max(0, Math.round(sample.ruralFamilies));
  const churchInt = Math.min(ruralInt, Math.max(0, Math.round(sample.churchFamilies)));
  const secularInt = Math.max(0, ruralInt - churchInt);
  const churchSharePct = ruralInt > 0 ? Math.round((churchInt / ruralInt) * 1000) / 10 : 0;
  return {
    ruralFamilies: ruralInt,
    churchMode: churchInt > 0 ? 'families' : 'percent',
    churchSharePct,
    churchFamilies: churchInt,
    secularSerfdom: normalizeSerfdomCounts(sample.secularSerfdom, secularInt),
    churchSerfdom: normalizeSerfdomCounts(sample.churchSerfdom, churchInt),
    raceComposition: normalizeRaceComposition(sample.raceComposition),
  };
}

export function buildHexDemographicsFromInheritedSample(
  sample: InheritedDemographicsSample,
  resolution: HexResolutionMiles,
): HexDemographics {
  return {
    whole: buildRuralProfileFromInheritedSample(sample),
    halfOverrides: null,
    classificationOverride: null,
    minerFamilies: 0,
    maxRuralFamiliesOverride: null,
    ...(resolution < 6 ? { explicitOverride: true } : {}),
  };
}

/**
 * A fine split can straddle differently populated or differently owned land.
 * Intersect each side independently, including its church and ancestry mix.
 * Use the rounded combined count as the budget so a pair of odd halves cannot
 * manufacture an extra family. A tie goes to the negative side.
 */
export function sampleInheritedCell(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  layers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  roundingMode: RoundingMode,
  axis: HexSplitAxis | null,
): HexDemographics | null {
  if (resolution === 6) return null;
  if (!axis) {
    const sample = sampleInheritedDemographicsForHex(
      coord, resolution, layers, baseConfig, calibration, roundingMode,
    );
    return sample ? buildHexDemographicsFromInheritedSample(sample, resolution) : null;
  }
  const sampleSide = (side: HexHalfSide) => sampleInheritedDemographicsForHex(
    coord, resolution, layers, baseConfig, calibration, roundingMode, { kind: 'half', axis, side },
  );
  const negative = sampleSide('negative');
  const positive = sampleSide('positive');
  const counts = [negative?.ruralFamilies ?? 0, positive?.ruralFamilies ?? 0];
  const total = Math.round(counts[0]! + counts[1]! + 1e-9);
  const allocated = allocateIntegersProportionally(total, counts);
  const halfOverrides = {
    axis,
    negative: negative
      ? buildRuralProfileFromInheritedSample({ ...negative, ruralFamilies: allocated[0]! })
      : createDefaultRuralProfile(0),
    positive: positive
      ? buildRuralProfileFromInheritedSample({ ...positive, ruralFamilies: allocated[1]! })
      : createDefaultRuralProfile(0),
  };
  return {
    ...createDefaultHexDemographics(0, { explicitOverride: true }),
    whole: mergeHalfDemographicsIntoWhole(halfOverrides, roundingMode),
    halfOverrides,
  };
}

/**
 * Normalizes arbitrary non-negative 4-category serfdom shares to exact sum === 100
 * (defaulting to 100% Full Serf if all inputs are zero/invalid).
 */
export function normalizeSerfdomShares(
  raw: Partial<SerfdomShares> | null | undefined,
): SerfdomShares {
  if (!raw) return { ...DEFAULT_SERFDOM_SHARES };
  const cleaned: SerfdomShares = {
    full_serf: Number.isFinite(raw.full_serf) ? Math.max(0, raw.full_serf!) : 0,
    two_thirds_serf: Number.isFinite(raw.two_thirds_serf) ? Math.max(0, raw.two_thirds_serf!) : 0,
    one_third_serf: Number.isFinite(raw.one_third_serf) ? Math.max(0, raw.one_third_serf!) : 0,
    freeholder: Number.isFinite(raw.freeholder) ? Math.max(0, raw.freeholder!) : 0,
  };
  const sum =
    cleaned.full_serf + cleaned.two_thirds_serf + cleaned.one_third_serf + cleaned.freeholder;
  if (sum <= 1e-9) return { ...DEFAULT_SERFDOM_SHARES };
  const scaled: SerfdomShares = {
    full_serf: roundTo((cleaned.full_serf / sum) * 100, 2),
    two_thirds_serf: roundTo((cleaned.two_thirds_serf / sum) * 100, 2),
    one_third_serf: roundTo((cleaned.one_third_serf / sum) * 100, 2),
    freeholder: roundTo((cleaned.freeholder / sum) * 100, 2),
  };
  const scaledSum =
    scaled.full_serf + scaled.two_thirds_serf + scaled.one_third_serf + scaled.freeholder;
  const diff = roundTo(100 - scaledSum, 2);
  if (Math.abs(diff) > 1e-6) {
    let bestCat: SerfdomCategory = 'full_serf';
    for (const cat of SERFDOM_CATEGORIES) {
      if (scaled[cat] > scaled[bestCat]) bestCat = cat;
    }
    scaled[bestCat] = roundTo(Math.max(0, scaled[bestCat] + diff), 2);
  }
  return scaled;
}

/**
 * Converts a SerfdomCounts vector into normalized percentage shares summing to 100
 * (defaulting to 100% Full Serf when total is 0).
 */
export function serfdomSharesFromCounts(
  counts: Partial<SerfdomCounts> | null | undefined,
): SerfdomShares {
  return normalizeSerfdomShares(counts);
}

function equalSerfdomCounts(a: SerfdomCounts, b: SerfdomCounts): boolean {
  return (
    a.full_serf === b.full_serf &&
    a.two_thirds_serf === b.two_thirds_serf &&
    a.one_third_serf === b.one_third_serf &&
    a.freeholder === b.freeholder
  );
}

function equalRaceCompositions(
  a: RaceComposition | null | undefined,
  b: RaceComposition | null | undefined,
): boolean {
  const na = normalizeRaceComposition(a ?? createDefaultRaceComposition());
  const nb = normalizeRaceComposition(b ?? createDefaultRaceComposition());
  if (
    Math.abs(na.humans - nb.humans) > 1e-4 ||
    Math.abs(na.elves - nb.elves) > 1e-4 ||
    Math.abs(na.dwarves - nb.dwarves) > 1e-4 ||
    Math.abs(na.halflings - nb.halflings) > 1e-4
  ) {
    return false;
  }
  const oa = (na.other ?? []).filter((o) => o.pct > 1e-4).sort((x, y) => x.id.localeCompare(y.id));
  const ob = (nb.other ?? []).filter((o) => o.pct > 1e-4).sort((x, y) => x.id.localeCompare(y.id));
  if (oa.length !== ob.length) return false;
  for (let i = 0; i < oa.length; i++) {
    const itemA = oa[i]!;
    const itemB = ob[i]!;
    if (
      itemA.id !== itemB.id ||
      itemA.label !== itemB.label ||
      Math.abs(itemA.pct - itemB.pct) > 1e-4
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Resizes a RuralDemographicProfile to `nextRuralFamilies` and/or overrides its
 * `churchSharePct`, `serfdomShares`, and `raceComposition`, preserving exact integer conservation.
 */
function transformRuralProfile(params: {
  profile: RuralDemographicProfile;
  nextRuralFamilies: number;
  overrideChurchPct: number | null;
  overrideSerfdomShares?: SerfdomShares | null;
  serfdomScope?: DomainBigBrushSerfdomScope;
  overrideRaceComposition?: RaceComposition | null;
  roundingMode: RoundingMode;
  nextPinned: boolean;
}): RuralDemographicProfile {
  const {
    profile,
    overrideChurchPct,
    overrideSerfdomShares = null,
    serfdomScope = 'both',
    overrideRaceComposition = null,
    roundingMode,
    nextPinned,
  } = params;
  const nextRural = Math.max(0, Math.round(params.nextRuralFamilies));
  const raceNorm = overrideRaceComposition
    ? normalizeRaceComposition(overrideRaceComposition)
    : normalizeRaceComposition(profile.raceComposition);

  const pinField = nextPinned ? { pinnedInDomainBrush: true as const } : {};

  const computeSecularSerfdom = (targetSecular: number): SerfdomCounts => {
    if (overrideSerfdomShares && (serfdomScope === 'both' || serfdomScope === 'secular_only')) {
      return serfdomCountsFromShares(overrideSerfdomShares, targetSecular);
    }
    return scaleSerfdomCountsExact(profile.secularSerfdom, targetSecular);
  };

  const computeChurchSerfdom = (targetChurch: number): SerfdomCounts => {
    if (overrideSerfdomShares && (serfdomScope === 'both' || serfdomScope === 'church_only')) {
      return serfdomCountsFromShares(overrideSerfdomShares, targetChurch);
    }
    return scaleSerfdomCountsExact(profile.churchSerfdom, targetChurch);
  };

  if (overrideChurchPct !== null) {
    const pct = roundTo(clamp(overrideChurchPct, 0, 100), 2);
    const nextChurch = clamp(applyRoundingMode((nextRural * pct) / 100, roundingMode), 0, nextRural);
    const nextSecular = nextRural - nextChurch;
    return {
      ruralFamilies: nextRural,
      churchMode: 'percent',
      churchSharePct: pct,
      churchFamilies: nextChurch,
      secularSerfdom: computeSecularSerfdom(nextSecular),
      churchSerfdom: computeChurchSerfdom(nextChurch),
      raceComposition: raceNorm,
      ...pinField,
    };
  }

  // Keep existing church split mode/ratio while resizing ruralFamilies
  const oldTotal = Math.max(0, Math.round(profile.ruralFamilies));
  if (nextRural === 0) {
    return {
      ruralFamilies: 0,
      churchMode: profile.churchMode,
      churchSharePct: profile.churchMode === 'percent' ? clamp(profile.churchSharePct, 0, 100) : 0,
      churchFamilies: 0,
      secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      raceComposition: raceNorm,
      ...pinField,
    };
  }

  let nextChurch: number;
  let nextChurchPct: number;
  if (profile.churchMode === 'percent') {
    nextChurchPct = clamp(profile.churchSharePct, 0, 100);
    nextChurch = clamp(
      applyRoundingMode((nextRural * nextChurchPct) / 100, roundingMode),
      0,
      nextRural,
    );
  } else {
    const ratio = oldTotal > 0 ? clamp(profile.churchFamilies / oldTotal, 0, 1) : 0;
    nextChurch = clamp(applyRoundingMode(nextRural * ratio, roundingMode), 0, nextRural);
    nextChurchPct = roundTo((nextChurch / nextRural) * 100, 2);
  }
  const nextSecular = nextRural - nextChurch;

  return {
    ruralFamilies: nextRural,
    churchMode: profile.churchMode,
    churchSharePct: nextChurchPct,
    churchFamilies: nextChurch,
    secularSerfdom: computeSecularSerfdom(nextSecular),
    churchSerfdom: computeChurchSerfdom(nextChurch),
    raceComposition: raceNorm,
    ...pinField,
  };
}

// ---------------------------------------------------------------------------
// 1. Priority-List Urban Family Distribution
// ---------------------------------------------------------------------------

export interface UrbanDistributionResult {
  allocations: PlannedSettlementAllocation[];
  currentTotal: number;
  plannedTotal: number;
  warnings: string[];
}

/**
 * Distributes a domain's target urban families across its direct settlements using
 * a priority list ordered by required settlement tier size (`minFamilies` descending:
 * Metropolis -> Large City -> City -> Small City -> Large Town -> Small Town ->
 * Large Village -> Village -> Small Village -> Hamlet).
 *
 * - Pass 1 satisfies each unpinned settlement's required `minFamilies` in priority order.
 * - Pass 2a distributes remaining surplus proportionally up to each tier's `defaultFamilies`.
 * - Pass 2b water-fills remaining surplus proportionally up to each tier's `maxFamilies`
 *   (unbounded Metropolises absorb remaining surplus without forcing smaller tiers over cap).
 * - Pass 3 assigns any overflow above all bounded tier caps to the highest-priority tier
 *   and emits an explicit inspectable warning.
 * - `settlementType` is never mutated; pinned settlements stay fixed when `respectPinned` is true.
 */
export function distributeUrbanFamiliesByPriority(params: {
  settlements: readonly SettlementRecord[];
  targetUrbanFamilies: number;
  mode: DomainBigBrushUrbanMode;
  applyUrban: boolean;
  respectPinned: boolean;
  settlementPinOverrides?: Readonly<Record<string, boolean>>;
  settlementUrbanOverrides?: Readonly<Record<string, number>>;
}): UrbanDistributionResult {
  const {
    settlements,
    mode,
    applyUrban,
    respectPinned,
    settlementPinOverrides = {},
    settlementUrbanOverrides = {},
  } = params;
  const target = Math.max(0, Math.round(Number.isFinite(params.targetUrbanFamilies) ? params.targetUrbanFamilies : 0));
  const warnings: string[] = [];

  if (settlements.length === 0) {
    if (applyUrban && target > 0) {
      warnings.push(
        'This domain has no direct settlements; place or assign a settlement before distributing urban families.',
      );
    }
    return { allocations: [], currentTotal: 0, plannedTotal: 0, warnings };
  }

  // Sort strictly by required tier size DESC (Metropolis -> Hamlet), then default DESC,
  // then current urbanFamilies DESC, then stable ID ASC.
  const sorted = settlements.slice().sort((a, b) => {
    const metaA = SETTLEMENT_TYPE_BY_ID[a.settlementType];
    const metaB = SETTLEMENT_TYPE_BY_ID[b.settlementType];
    if (metaB.minFamilies !== metaA.minFamilies) return metaB.minFamilies - metaA.minFamilies;
    if (metaB.defaultFamilies !== metaA.defaultFamilies) {
      return metaB.defaultFamilies - metaA.defaultFamilies;
    }
    const famA = Number.isFinite(a.urbanFamilies) ? a.urbanFamilies : 0;
    const famB = Number.isFinite(b.urbanFamilies) ? b.urbanFamilies : 0;
    if (famB !== famA) return famB - famA;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  interface Entry {
    settlement: SettlementRecord;
    meta: (typeof SETTLEMENT_TYPE_BY_ID)[SettlementTypeId];
    current: number;
    planned: number;
    storedPinned: boolean;
    isPinned: boolean;
    isFixed: boolean;
  }

  const entries: Entry[] = sorted.map((s) => {
    const meta = SETTLEMENT_TYPE_BY_ID[s.settlementType];
    const current = Number.isFinite(s.urbanFamilies) ? Math.max(0, Math.floor(s.urbanFamilies)) : 0;
    const storedPinned = s.pinnedInDomainBrush === true;
    const isPinned =
      s.id in settlementPinOverrides ? Boolean(settlementPinOverrides[s.id]) : storedPinned;
    const rawUrbanOverride = Object.prototype.hasOwnProperty.call(settlementUrbanOverrides, s.id)
      ? settlementUrbanOverrides[s.id]
      : undefined;
    const hasUrbanOverride = applyUrban && typeof rawUrbanOverride === 'number' && Number.isFinite(rawUrbanOverride);
    const initialPlanned = hasUrbanOverride
      ? Math.max(0, Math.round(rawUrbanOverride))
      : current;
    return {
      settlement: s,
      meta,
      current,
      planned: initialPlanned,
      storedPinned,
      isPinned,
      isFixed: !applyUrban || hasUrbanOverride || (respectPinned && isPinned),
    };
  });

  const currentTotal = entries.reduce((acc, e) => acc + e.current, 0);

  if (applyUrban) {
    const fixedEntries = entries.filter((e) => e.isFixed);
    const editable = entries.filter((e) => !e.isFixed);
    const fixedSum = fixedEntries.reduce((acc, e) => acc + e.planned, 0);

    if (editable.length === 0) {
      if (fixedSum !== target) {
        warnings.push(
          `All ${entries.length} settlement(s) are pinned (${fixedSum.toLocaleString()} fam); unpin a settlement or disable "Keep pinned fixed" to reach ${target.toLocaleString()}.`,
        );
      }
    } else if (fixedSum > target) {
      for (const e of editable) e.planned = 0;
      warnings.push(
        `Fixed/pinned settlements already total ${fixedSum.toLocaleString()} urban fam, exceeding target ${target.toLocaleString()}; remaining unpinned settlements set to 0.`,
      );
    } else {
      let rem = target - fixedSum;
      const existingEditableSum = editable.reduce((acc, e) => acc + e.current, 0);
      const usedScaleExisting = mode === 'scale_existing' && existingEditableSum > 0;

      if (usedScaleExisting) {
        const scaled = allocateIntegersProportionally(
          rem,
          editable.map((e) => e.current),
        );
        for (let i = 0; i < editable.length; i++) {
          editable[i]!.planned = scaled[i]!;
        }
      } else {
        // Priority-list allocator by required tier population size
        for (const e of editable) e.planned = 0;

        // Pass 1: Satisfy required tier minimums in strict priority order
        for (const e of editable) {
          if (rem <= 0) break;
          const grant = Math.min(rem, e.meta.minFamilies);
          e.planned += grant;
          rem -= grant;
        }

        // Pass 2a: Fill proportionally from minFamilies up to defaultFamilies
        if (rem > 0) {
          const toDefaults = editable.map((e) => Math.max(0, e.meta.defaultFamilies - e.planned));
          const sumToDefaults = toDefaults.reduce((acc, v) => acc + v, 0);
          if (sumToDefaults > 0) {
            if (rem >= sumToDefaults) {
              for (let i = 0; i < editable.length; i++) {
                editable[i]!.planned += toDefaults[i]!;
              }
              rem -= sumToDefaults;
            } else {
              const adds = allocateIntegersProportionally(rem, toDefaults);
              for (let i = 0; i < editable.length; i++) {
                editable[i]!.planned += adds[i]!;
              }
              rem = 0;
            }
          }
        }

        // Pass 2b: Water-fill remaining surplus up to each tier's maxFamilies cap
        let guard = 0;
        while (rem > 0 && guard <= editable.length + 2) {
          guard += 1;
          const active = editable.filter(
            (e) => e.meta.maxFamilies === null || e.planned < e.meta.maxFamilies,
          );
          if (active.length === 0) break;

          const hasUnbounded = active.some((e) => e.meta.maxFamilies === null);
          if (!hasUnbounded) {
            const headrooms = active.map((e) => Math.max(0, (e.meta.maxFamilies ?? 0) - e.planned));
            const totalHeadroom = headrooms.reduce((acc, v) => acc + v, 0);
            if (totalHeadroom <= 0) break;
            if (rem >= totalHeadroom) {
              for (let i = 0; i < active.length; i++) {
                active[i]!.planned += headrooms[i]!;
              }
              rem -= totalHeadroom;
              break;
            }
            const adds = allocateIntegersProportionally(rem, headrooms);
            for (let i = 0; i < active.length; i++) {
              active[i]!.planned += adds[i]!;
            }
            rem = 0;
            break;
          }

          // Mixed bounded + unbounded (e.g. Metropolis + Cities/Towns)
          const weights = active.map((e) =>
            e.meta.maxFamilies !== null
              ? Math.max(1, e.meta.maxFamilies - e.planned)
              : Math.max(e.meta.defaultFamilies, 5000),
          );
          const adds = allocateIntegersProportionally(rem, weights);
          let leftover = 0;
          for (let i = 0; i < active.length; i++) {
            const e = active[i]!;
            const addAmt = adds[i]!;
            if (e.meta.maxFamilies !== null) {
              const room = Math.max(0, e.meta.maxFamilies - e.planned);
              if (addAmt > room) {
                e.planned += room;
                leftover += addAmt - room;
              } else {
                e.planned += addAmt;
              }
            } else {
              e.planned += addAmt;
            }
          }
          if (leftover === rem) break;
          rem = leftover;
        }

        // Pass 3: Overflow above all bounded tier caps -> assign to highest-priority tier
        if (rem > 0) {
          const capSum =
            fixedSum + editable.reduce((acc, e) => acc + (e.meta.maxFamilies ?? e.planned), 0);
          const topMin = Math.max(...editable.map((e) => e.meta.minFamilies));
          const topTier = editable.filter((e) => e.meta.minFamilies === topMin);
          const overflowAdds = allocateIntegersProportionally(
            rem,
            topTier.map((e) => Math.max(1, e.meta.defaultFamilies)),
          );
          for (let i = 0; i < topTier.length; i++) {
            topTier[i]!.planned += overflowAdds[i]!;
          }
          const topNames = topTier.map((e) => `${e.settlement.name} (${e.meta.label})`).join(', ');
          warnings.push(
            `Urban total (${target.toLocaleString()} fam) exceeds combined settlement tier caps (${capSum.toLocaleString()} fam); +${rem.toLocaleString()} overflow assigned to highest-priority tier (${topNames}).`,
          );
        }
      }

      // Inspectable tier underflow / overflow notices
      for (const e of editable) {
        if (e.planned < e.meta.minFamilies) {
          warnings.push(
            `${e.settlement.name} (${e.meta.label}) receives ${e.planned.toLocaleString()} / ${e.meta.minFamilies.toLocaleString()} required min fam.`,
          );
        } else if (
          usedScaleExisting &&
          e.meta.maxFamilies !== null &&
          e.planned > e.meta.maxFamilies
        ) {
          warnings.push(
            `${e.settlement.name} (${e.meta.label}) exceeds tier max (${e.planned.toLocaleString()} / ${e.meta.maxFamilies.toLocaleString()} fam).`,
          );
        }
      }
    }
  }

  const allocations: PlannedSettlementAllocation[] = entries.map((e) => ({
    settlementId: e.settlement.id,
    name: e.settlement.name,
    settlementType: e.settlement.settlementType,
    typeLabel: e.meta.label,
    minFamilies: e.meta.minFamilies,
    defaultFamilies: e.meta.defaultFamilies,
    maxFamilies: e.meta.maxFamilies,
    isFreeCity: Boolean(e.settlement.isFreeCity),
    currentUrbanFamilies: e.current,
    plannedUrbanFamilies: e.planned,
    assignedRaceComposition: null,
    storedPinned: e.storedPinned,
    isPinned: e.isPinned,
    belowMin: e.planned < e.meta.minFamilies,
    aboveMax: e.meta.maxFamilies !== null && e.planned > e.meta.maxFamilies,
    changed: e.planned !== e.current || e.isPinned !== e.storedPinned,
  }));

  const plannedTotal = allocations.reduce((acc, a) => acc + a.plannedUrbanFamilies, 0);

  return {
    allocations,
    currentTotal,
    plannedTotal,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 2. Full Domain Big-Brush Planner (Rural + Church % + Urban + Serfdom + Races)
// ---------------------------------------------------------------------------

export function planDomainBigBrush(params: {
  request: DomainBigBrushRequest;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules?: DemographicRulesConfig;
  mines?: readonly MineRecord[];
  miningRules?: MiningRulesConfig;
}): DomainBigBrushPlan {
  const {
    request,
    domains,
    territories,
    settlements,
    hexLayers,
    baseConfig,
    calibration,
    demographicRules = DEFAULT_DEMOGRAPHIC_RULES,
    mines = [],
    miningRules = DEFAULT_MINING_RULES,
  } = params;

  const {
    domainId,
    applyRural,
    ruralMode,
    applyChurchPct,
    applyUrban,
    urbanMode,
    respectPinned,
    slotPinOverrides = {},
    slotRuralOverrides = {},
    settlementPinOverrides = {},
    settlementUrbanOverrides = {},
  } = request;

  const applySerfdom = Boolean(request.applySerfdom);
  const serfdomScope: DomainBigBrushSerfdomScope = request.serfdomScope ?? 'both';
  const normalizedTargetSerfdomShares = normalizeSerfdomShares(request.targetSerfdomShares);

  const applyRaceComposition = Boolean(request.applyRaceComposition);
  const raceScope: DomainBigBrushRaceScope = request.raceScope ?? 'rural_and_urban';
  const normalizedTargetRace = normalizeRaceComposition(
    request.targetRaceComposition ?? createDefaultRaceComposition(),
  );
  const applyRuralRace =
    applyRaceComposition && (raceScope === 'rural_and_urban' || raceScope === 'rural_only');
  const applyUrbanRace =
    applyRaceComposition && (raceScope === 'rural_and_urban' || raceScope === 'urban_only');

  // A fixed-total edit may start with a fractional effective population.
  const requestedRural = Number.isFinite(request.targetRuralFamilies) ? request.targetRuralFamilies : 0;
  const targetRural = Math.max(0, request.slotRuralOverrides ? requestedRural : Math.round(requestedRural));
  const targetChurchPct = roundTo(clamp(request.targetChurchPct, 0, 100), 2);
  const targetUrban = Math.max(
    0,
    Math.round(Number.isFinite(request.targetUrbanFamilies) ? request.targetUrbanFamilies : 0),
  );

  const roundingMode = demographicRules.churchRoundingMode;
  const warnings: string[] = [];

  const origLayerFor = (res: HexResolutionMiles): Record<string, HexRecord> =>
    res === 6 ? hexLayers.hexes6mi : res === 3 ? hexLayers.hexes3mi : hexLayers.hexes1mi;

  // Build exact disjoint carving polygons across all resolutions (matches computeDomainDemographics)
  const demoKeys3 = new Set(
    Object.entries(hexLayers.hexes3mi)
      .filter(([, r]) => r?.demographics != null)
      .map(([k]) => k),
  );
  const demoKeys1 = new Set(
    Object.entries(hexLayers.hexes1mi)
      .filter(([, r]) => r?.demographics != null)
      .map(([k]) => k),
  );
  const terrPolysForRes = (res: HexResolutionMiles) => {
    const out: Array<PolyEntry & { piece: DomainTerritoryPiece }> = [];
    for (const p of territories) {
      if (p.resolution !== res) continue;
      const entry = makePolyEntry(getTerritoryPiecePolygon(p, baseConfig, calibration));
      if (entry) out.push({ ...entry, piece: p });
    }
    return out;
  };
  const terrPolys3 = terrPolysForRes(3);
  const terrPolys1 = terrPolysForRes(1);
  const carve3For6 = buildDisjointCarvingAtResolution(
    3,
    demoKeys3,
    terrPolys3,
    baseConfig,
    calibration,
  );
  const carve1ForCoarse = buildDisjointCarvingAtResolution(
    1,
    demoKeys1,
    terrPolys1,
    baseConfig,
    calibration,
  );

  // Detect when this domain owns both halves of the same split hex
  const domainPieces = territories.filter((p) => p.domainId === domainId);
  const ownedSidesByCell = new Map<string, { axis: HexSplitAxis; sides: Set<HexHalfSide> }>();
  for (const piece of domainPieces) {
    if (piece.part.kind !== 'half') continue;
    const cellId = `${piece.resolution}:${hexKey({ q: piece.q, r: piece.r })}`;
    const existing = ownedSidesByCell.get(cellId);
    if (existing && existing.axis === piece.part.axis) {
      existing.sides.add(piece.part.side);
    } else if (!existing) {
      ownedSidesByCell.set(cellId, {
        axis: piece.part.axis,
        sides: new Set([piece.part.side]),
      });
    }
  }

  const computeSlotUncarvedFraction = (piece: DomainTerritoryPiece): number => {
    if (piece.resolution === 1) return 1;
    const carve3 = piece.resolution === 6 ? carve3For6 : [];
    const carve1 = carve1ForCoarse;
    if (carve3.length === 0 && carve1.length === 0) return 1;
    const poly = makePolyEntry(getTerritoryPiecePolygon(piece, baseConfig, calibration));
    if (!poly || poly.areaPx2 <= 1e-6) return 0;
    const uncarved = computeUncarvedAreaPx2(poly, carve3, carve1);
    return clamp(uncarved / poly.areaPx2, 0, 1);
  };

  const computeWholeCellUncarvedFraction = (
    res: HexResolutionMiles,
    q: number,
    r: number,
  ): number => {
    if (res === 1) return 1;
    const carve3 = res === 6 ? carve3For6 : [];
    const carve1 = carve1ForCoarse;
    if (carve3.length === 0 && carve1.length === 0) return 1;
    const cfg = gridConfigForResolution(baseConfig, res);
    const poly = makePolyEntry(getHexVertices({ q, r }, cfg, calibration));
    if (!poly || poly.areaPx2 <= 1e-6) return 0;
    const uncarved = computeUncarvedAreaPx2(poly, carve3, carve1);
    return clamp(uncarved / poly.areaPx2, 0, 1);
  };

  interface WorkingSlot {
    slotId: string;
    resolution: HexResolutionMiles;
    key: string;
    q: number;
    r: number;
    halfSide: 'whole' | HexHalfSide;
    splitAxis: HexSplitAxis | null;
    partLabel: string;
    uncarvedFraction: number;
    areaWeight: number;
    carryingCapacity: number;
    isWaterHex: boolean;
    hasMaxOverride: boolean;
    slotPolys: Array<{
      poly: PolyEntry;
      carve3: readonly PolyEntry[];
      carve1: readonly PolyEntry[];
    }>;
    currentProfile: RuralDemographicProfile;
    currentRawRural: number;
    currentEffectiveRural: number;
    currentEffectiveChurch: number;
    currentChurchPct: number;
    plannedRawRural: number;
    plannedEffectiveRural: number;
    plannedChurchPct: number;
    plannedEffectiveChurch: number;
    storedPinned: boolean;
    isPinned: boolean;
    isRuralFixed: boolean;
    isChurchFixed: boolean;
    seededDemo: HexDemographics | null;
    isReadOnlyShared: boolean;
  }

  const workingSlots: WorkingSlot[] = [];
  const seenSlots = new Set<string>();

  for (const piece of domainPieces) {
    const key = hexKey({ q: piece.q, r: piece.r });
    const layer = origLayerFor(piece.resolution);
    const existingRec = layer[key];
    const hexRecordForCap = resolveHexRecordForCap(
      { q: piece.q, r: piece.r },
      piece.resolution,
      hexLayers,
      baseConfig,
      calibration,
    );
    const directDemo = existingRec?.demographics ?? null;
    const seededDemo = directDemo ? null : sampleInheritedCell(
      piece, piece.resolution, hexLayers, baseConfig, calibration, roundingMode,
      piece.part.kind === 'half' ? piece.part.axis : null,
    );
    const effectiveDemo = directDemo ?? seededDemo;
    // Repainting ownership on a different axis can put both owners inside
    // either profile. Never rotate or flatten those profiles implicitly.
    if (piece.part.kind === 'half' && effectiveDemo?.halfOverrides &&
        effectiveDemo.halfOverrides.axis !== piece.part.axis) {
      warnings.push(`Hex ${key} has a different population split. Merge its profiles in the Inspector to edit it by owner.`);
      continue;
    }

    const cellId = `${piece.resolution}:${key}`;
    const ownedHalves = ownedSidesByCell.get(cellId);
    const ownsBothHalves =
      piece.part.kind === 'half' &&
      ownedHalves != null &&
      ownedHalves.axis === piece.part.axis &&
      ownedHalves.sides.size >= 2;

    const useHalfSlot =
      piece.part.kind === 'half' && (!ownsBothHalves || effectiveDemo?.halfOverrides != null);

    // Build 1 slot (whole or single half) — OR 2 half slots when a full piece carries `halfOverrides`
    const pieceSubSlots: Array<{
      halfSide: 'whole' | HexHalfSide;
      splitAxis: HexSplitAxis | null;
      pieceForGeom: DomainTerritoryPiece;
    }> =
      piece.part.kind === 'full' && effectiveDemo?.halfOverrides != null
        ? (['negative', 'positive'] as const).map((side) => ({
            halfSide: side,
            splitAxis: effectiveDemo.halfOverrides!.axis,
            pieceForGeom: {
              ...piece,
              part: { kind: 'half', axis: effectiveDemo.halfOverrides!.axis, side },
            },
          }))
        : [
            {
              halfSide: useHalfSlot && piece.part.kind === 'half' ? piece.part.side : 'whole',
              splitAxis: useHalfSlot && piece.part.kind === 'half' ? piece.part.axis : null,
              pieceForGeom: piece,
            },
          ];

    for (const sub of pieceSubSlots) {
      const { halfSide, splitAxis, pieceForGeom } = sub;
      const slotId = `${piece.resolution}:${key}:${halfSide}`;
      if (seenSlots.has(slotId)) continue;
      seenSlots.add(slotId);

      const uncarvedFraction =
        halfSide === 'whole'
          ? computeWholeCellUncarvedFraction(piece.resolution, piece.q, piece.r)
          : computeSlotUncarvedFraction(pieceForGeom);
      if (uncarvedFraction <= 1e-6) continue;

      let currentProfile: RuralDemographicProfile;
      if (halfSide === 'whole') {
        currentProfile = effectiveDemo ? effectiveDemo.whole : createDefaultRuralProfile(0);
      } else if (effectiveDemo?.halfOverrides && effectiveDemo.halfOverrides.axis === splitAxis) {
        currentProfile = effectiveDemo.halfOverrides[halfSide];
      } else if (effectiveDemo && splitAxis) {
        currentProfile = splitWholeDemographicsToHalves(
          effectiveDemo.whole,
          splitAxis,
          roundingMode,
        )[halfSide];
      } else {
        currentProfile = createDefaultRuralProfile(0);
      }

      // For split half-hexes without a hex-level classification/max override, evaluate the
      // owning domain's own classification (matching buildCapacityAtoms) rather than averaging
      // with the complementary half's domain/unowned classification.
      const capTerritories: readonly DomainTerritoryPiece[] =
        halfSide !== 'whole' &&
        hexRecordForCap.demographics?.classificationOverride == null &&
        hexRecordForCap.demographics?.maxRuralFamiliesOverride == null
          ? [{ ...piece, part: { kind: 'full' } }]
          : territories;

      const capInfo = computeHexCarryingCapacity({
        coord: { q: piece.q, r: piece.r },
        resolution: piece.resolution,
        hexRecord: hexRecordForCap,
        hexLayers,
        domains,
        territories: capTerritories,
        baseConfig,
        calibration,
        rules: demographicRules,
      });
      const halfAreaFactor = halfSide === 'whole' ? 1 : 0.5;
      const resAreaFactor = piece.resolution === 6 ? 1 : piece.resolution === 3 ? 0.25 : 1 / 36;
      const carryingCapacity =
        capInfo.effectiveMaxRuralFamilies * halfAreaFactor * uncarvedFraction;

      const pieceCfg = gridConfigForResolution(baseConfig, piece.resolution);
      const slotPolyEntry =
        halfSide === 'whole'
          ? makePolyEntry(getHexVertices({ q: piece.q, r: piece.r }, pieceCfg, calibration))
          : makePolyEntry(getTerritoryPiecePolygon(pieceForGeom, baseConfig, calibration));
      const slotCarve3 = piece.resolution === 6 ? carve3For6 : [];
      const slotCarve1 = piece.resolution > 1 ? carve1ForCoarse : [];

      const splitNow = resolveChurchSplit(currentProfile, roundingMode);
      const currentRawRural = splitNow.ruralFamilies;
      const currentEffectiveRural = currentRawRural * uncarvedFraction;
      const currentEffectiveChurch = splitNow.churchFamilies * uncarvedFraction;
      const currentChurchPct =
        currentRawRural > 0
          ? roundTo(splitNow.effectiveChurchSharePct, 2)
          : currentProfile.churchMode === 'percent'
            ? roundTo(clamp(currentProfile.churchSharePct, 0, 100), 2)
            : 0;

      const storedPinned = currentProfile.pinnedInDomainBrush === true;
      const isPinned =
        slotId in slotPinOverrides ? Boolean(slotPinOverrides[slotId]) : storedPinned;

      const rawRuralOverride = Object.prototype.hasOwnProperty.call(slotRuralOverrides, slotId)
        ? slotRuralOverrides[slotId]
        : undefined;
      const hasRuralOverride =
        applyRural && typeof rawRuralOverride === 'number' && Number.isFinite(rawRuralOverride);
      const initialPlannedRawRural = hasRuralOverride
        ? Math.max(0, Math.round(rawRuralOverride))
        : currentRawRural;
      const initialPlannedEffectiveRural = initialPlannedRawRural * uncarvedFraction;

      const isRuralFixed =
        !applyRural ||
        hasRuralOverride ||
        (respectPinned && isPinned) ||
        (ruralMode === 'fill_empty' && currentEffectiveRural > 1e-6);
      const isChurchFixed = !applyChurchPct || (respectPinned && isPinned);

      const partLabel =
        halfSide === 'whole' || !splitAxis
          ? `${piece.resolution}-mi`
          : `${piece.resolution}-mi · ${formatHexPartLabel({ kind: 'half', axis: splitAxis, side: halfSide })}`;

      workingSlots.push({
        slotId,
        resolution: piece.resolution,
        key,
        q: piece.q,
        r: piece.r,
        halfSide,
        splitAxis,
        partLabel,
        uncarvedFraction,
        areaWeight: resAreaFactor * halfAreaFactor * uncarvedFraction,
        carryingCapacity,
        isWaterHex: capInfo.isWaterHex,
        hasMaxOverride: capInfo.isOverridden,
        slotPolys: slotPolyEntry
          ? [{ poly: slotPolyEntry, carve3: slotCarve3, carve1: slotCarve1 }]
          : [],
        currentProfile,
        currentRawRural,
        currentEffectiveRural,
        currentEffectiveChurch,
        currentChurchPct,
        plannedRawRural: initialPlannedRawRural,
        plannedEffectiveRural: initialPlannedEffectiveRural,
        plannedChurchPct: currentChurchPct,
        plannedEffectiveChurch: currentEffectiveChurch,
        storedPinned,
        isPinned,
        isRuralFixed,
        isChurchFixed,
        seededDemo,
        isReadOnlyShared: false,
      });
    }
  }

  // Also include fine-layer (3-mi / 1-mi) demographic override cells sitting inside
  // this domain's coarser (6-mi / 3-mi) territory pieces without a direct fine territory piece
  // so editing a fine hex inside a 6-mi domain stays 100% synced with Domain Big Brush.
  const domainCoarsePolys: Array<{ res: HexResolutionMiles; poly: PolyEntry }> = [];
  for (const piece of domainPieces) {
    if (piece.resolution === 1) continue;
    const entry = makePolyEntry(getTerritoryPiecePolygon(piece, baseConfig, calibration));
    if (entry) domainCoarsePolys.push({ res: piece.resolution, poly: entry });
  }

  if (domainCoarsePolys.length > 0 && (demoKeys3.size > 0 || demoKeys1.size > 0)) {
    const emptySet = new Set<string>();
    const carve3TerrOnly = buildDisjointCarvingAtResolution(
      3,
      emptySet,
      terrPolys3,
      baseConfig,
      calibration,
    );
    const carve1TerrOnly = buildDisjointCarvingAtResolution(
      1,
      emptySet,
      terrPolys1,
      baseConfig,
      calibration,
    );

    for (const fineRes of [3, 1] as const) {
      const fineLayer = origLayerFor(fineRes);
      const fineKeys = fineRes === 3 ? demoKeys3 : demoKeys1;
      if (fineKeys.size === 0) continue;
      const relevantCoarse = domainCoarsePolys.filter((cp) => cp.res > fineRes);
      if (relevantCoarse.length === 0) continue;
      const fineCfg = gridConfigForResolution(baseConfig, fineRes);

      for (const fKey of fineKeys) {
        const rec = fineLayer[fKey];
        if (!rec?.demographics) continue;
        const wholeSlotId = `${fineRes}:${fKey}:whole`;
        if (seenSlots.has(wholeSlotId)) continue;

        const coord = { q: rec.q, r: rec.r };
        const fullVerts = getHexVertices(coord, fineCfg, calibration);
        const centerPt = hexToImagePoint(coord, fineCfg, calibration);

        // Build candidate sub-slots: whole cell when unsplit, or negative/positive halves
        // when `halfOverrides` is present (matching `buildDemographicAtoms` 1:1).
        const candidates: Array<{
          slotId: string;
          halfSide: 'whole' | HexHalfSide;
          splitAxis: HexSplitAxis | null;
          poly: PolyEntry;
          profile: RuralDemographicProfile;
          halfAreaFactor: number;
          labelSuffix: string;
        }> = [];

        if (rec.demographics.halfOverrides) {
          const { axis, negative, positive } = rec.demographics.halfOverrides;
          for (const side of ['negative', 'positive'] as const) {
            const subSlotId = `${fineRes}:${fKey}:${side}`;
            if (seenSlots.has(subSlotId)) continue;
            const halfPoly = makePolyEntry(
              getHexPartPolygon(fullVerts, centerPt, { kind: 'half', axis, side }),
            );
            if (!halfPoly || halfPoly.areaPx2 <= 1e-6) continue;
            candidates.push({
              slotId: subSlotId,
              halfSide: side,
              splitAxis: axis,
              poly: halfPoly,
              profile: side === 'negative' ? negative : positive,
              halfAreaFactor: 0.5,
              labelSuffix: ` · ${formatHexPartLabel({ kind: 'half', axis, side })}`,
            });
          }
        } else {
          const finePoly = makePolyEntry(fullVerts);
          if (finePoly && finePoly.areaPx2 > 1e-6) {
            candidates.push({
              slotId: wholeSlotId,
              halfSide: 'whole',
              splitAxis: null,
              poly: finePoly,
              profile: rec.demographics.whole,
              halfAreaFactor: 1,
              labelSuffix: '',
            });
          }
        }

        if (candidates.length === 0) continue;

        const resolvedFineCapRec = resolveHexRecordForCap(
          coord,
          fineRes,
          hexLayers,
          baseConfig,
          calibration,
        );
        let capInfoCache: ReturnType<typeof computeHexCarryingCapacity> | null = null;
        const getFineCapInfo = () => {
          if (!capInfoCache) {
            capInfoCache = computeHexCarryingCapacity({
              coord,
              resolution: fineRes,
              hexRecord: resolvedFineCapRec,
              hexLayers,
              domains,
              territories: [
                {
                  id: `tmp-${fineRes}-${fKey}`,
                  domainId,
                  resolution: fineRes,
                  q: rec.q,
                  r: rec.r,
                  part: { kind: 'full' },
                },
              ],
              baseConfig,
              calibration,
              rules: demographicRules,
            });
          }
          return capInfoCache;
        };

        for (const cand of candidates) {
          // Compute effective area owned by `domainId` via coarser territories (matching computeDomainDemographics)
          let ownedAreaPx2 = 0;
          const ownedClippedPolys: Array<{
            poly: PolyEntry;
            carve3: readonly PolyEntry[];
            carve1: readonly PolyEntry[];
          }> = [];
          for (const cp of relevantCoarse) {
            if (!boxesOverlap(cp.poly.box, cand.poly.box)) continue;
            const clipped = makePolyEntry(clipConvexPolygon(cp.poly.polygon, cand.poly.polygon));
            if (!clipped || clipped.areaPx2 <= 1e-6) continue;
            const carve3 = cp.res === 6 ? carve3TerrOnly : [];
            const carve1 = fineRes === 3 ? carve1ForCoarse : carve1TerrOnly;
            const eff =
              carve3.length > 0 || carve1.length > 0
                ? computeUncarvedAreaPx2(clipped, carve3, carve1)
                : clipped.areaPx2;
            if (eff > 1e-6) {
              ownedAreaPx2 += eff;
              ownedClippedPolys.push({ poly: clipped, carve3, carve1 });
            }
          }
          const ownedFrac = clamp(ownedAreaPx2 / cand.poly.areaPx2, 0, 1);
          if (ownedFrac <= 1e-6) continue;

          seenSlots.add(cand.slotId);
          // Exclusively inside this domain (not straddling a neighbor) -> fully editable!
          const isExclusivelyOwned = ownedFrac >= 1 - 1e-3;
          const isReadOnlyShared = !isExclusivelyOwned;

          const currentProfile = cand.profile;
          const capInfo = getFineCapInfo();
          const resAreaFactor = fineRes === 3 ? 0.25 : 1 / 36;
          const carryingCapacity =
            capInfo.effectiveMaxRuralFamilies * cand.halfAreaFactor * ownedFrac;

          const splitNow = resolveChurchSplit(currentProfile, roundingMode);
          const currentRawRural = splitNow.ruralFamilies;
          const currentEffectiveRural = currentRawRural * ownedFrac;
          const currentEffectiveChurch = splitNow.churchFamilies * ownedFrac;
          const currentChurchPct =
            currentRawRural > 0
              ? roundTo(splitNow.effectiveChurchSharePct, 2)
              : currentProfile.churchMode === 'percent'
                ? roundTo(clamp(currentProfile.churchSharePct, 0, 100), 2)
                : 0;

          const storedPinned = currentProfile.pinnedInDomainBrush === true;
          const isPinned = isReadOnlyShared
            ? storedPinned
            : cand.slotId in slotPinOverrides
              ? Boolean(slotPinOverrides[cand.slotId])
              : storedPinned;

          const rawRuralOverride = Object.prototype.hasOwnProperty.call(
            slotRuralOverrides,
            cand.slotId,
          )
            ? slotRuralOverrides[cand.slotId]
            : undefined;
          const hasRuralOverride =
            !isReadOnlyShared &&
            applyRural &&
            typeof rawRuralOverride === 'number' &&
            Number.isFinite(rawRuralOverride);
          const initialPlannedRawRural = hasRuralOverride
            ? Math.max(0, Math.round(rawRuralOverride))
            : currentRawRural;
          const initialPlannedEffectiveRural = initialPlannedRawRural * ownedFrac;

          const isRuralFixed =
            isReadOnlyShared ||
            !applyRural ||
            hasRuralOverride ||
            (respectPinned && isPinned) ||
            (ruralMode === 'fill_empty' && currentEffectiveRural > 1e-6);
          const isChurchFixed =
            isReadOnlyShared || !applyChurchPct || (respectPinned && isPinned);

          workingSlots.push({
            slotId: cand.slotId,
            resolution: fineRes,
            key: fKey,
            q: rec.q,
            r: rec.r,
            halfSide: cand.halfSide,
            splitAxis: cand.splitAxis,
            partLabel: isReadOnlyShared
              ? `${fineRes}-mi override${cand.labelSuffix} (shared)`
              : `${fineRes}-mi override${cand.labelSuffix}`,
            uncarvedFraction: ownedFrac,
            areaWeight: resAreaFactor * cand.halfAreaFactor * ownedFrac,
            carryingCapacity,
            isWaterHex: capInfo.isWaterHex,
            hasMaxOverride: capInfo.isOverridden,
            slotPolys: ownedClippedPolys,
            currentProfile,
            currentRawRural,
            currentEffectiveRural,
            currentEffectiveChurch,
            currentChurchPct,
            plannedRawRural: initialPlannedRawRural,
            plannedEffectiveRural: initialPlannedEffectiveRural,
            plannedChurchPct: currentChurchPct,
            plannedEffectiveChurch: currentEffectiveChurch,
            storedPinned,
            isPinned,
            isRuralFixed,
            isChurchFixed,
            seededDemo: null,
            isReadOnlyShared,
          });
        }
      }
    }
  }

  // Deduct coordinate-anchored mine ag-cap slots strictly once against the single finest
  // uncarved slot polygon containing each mine (H-03: no cross-half or cross-scale leakage).
  const activeMines = buildActiveMineCapSlots(mines, miningRules);
  if (activeMines.length > 0 && workingSlots.length > 0) {
    const consumedMines = new Set<number>();
    const finestFirst = workingSlots.slice().sort((a, b) => {
      if (a.resolution !== b.resolution) return a.resolution - b.resolution;
      if (a.q !== b.q) return a.q - b.q;
      if (a.r !== b.r) return a.r - b.r;
      return a.halfSide.localeCompare(b.halfSide);
    });
    for (const slot of finestFirst) {
      let localMineSlots = 0;
      for (const entry of slot.slotPolys) {
        localMineSlots += consumeMinesInUncarvedPoly(
          entry.poly,
          entry.carve3,
          entry.carve1,
          activeMines,
          consumedMines,
        );
      }
      if (localMineSlots > 0 && !slot.isWaterHex && !slot.hasMaxOverride) {
        slot.carryingCapacity = Math.max(0, slot.carryingCapacity - localMineSlots);
      }
    }
  }

  // Deterministic display & allocation order: resolution DESC (6 -> 3 -> 1), q ASC, r ASC, halfSide ASC
  workingSlots.sort(compareRuralSlots);

  // --- Step A: Distribute Rural Families ---
  if (applyRural) {
    if (workingSlots.length === 0) {
      if (targetRural > 0) {
        warnings.push(
          'This domain owns no uncarved territory hexes; assign hexes before distributing rural families.',
        );
      }
    } else {
      const fixedRuralSlots = workingSlots.filter((s) => s.isRuralFixed);
      const editableRuralSlots = workingSlots.filter((s) => !s.isRuralFixed);
      const fixedRuralSum = fixedRuralSlots.reduce((acc, s) => acc + s.plannedEffectiveRural, 0);

      if (editableRuralSlots.length === 0) {
        if (Math.abs(fixedRuralSum - targetRural) > 0.5) {
          warnings.push(
            ruralMode === 'fill_empty'
              ? `All ${workingSlots.length} hex(es) already hold rural families (${Math.round(fixedRuralSum).toLocaleString()} fam); switch to "By carrying capacity", "Uniform", or "Scale existing" to redefine them.`
              : `All ${workingSlots.length} hex(es) are fixed or pinned (${Math.round(fixedRuralSum).toLocaleString()} fam); unpin a hex or disable "Keep pinned fixed" to redefine rural totals.`,
          );
        }
      } else if (fixedRuralSum > targetRural + 1e-6) {
        for (const s of editableRuralSlots) {
          s.plannedRawRural = 0;
          s.plannedEffectiveRural = 0;
        }
        warnings.push(
          `Fixed/pinned hexes already hold ${Math.round(fixedRuralSum).toLocaleString()} rural fam (above target ${targetRural.toLocaleString()}); remaining editable hexes set to 0.`,
        );
      } else {
        const remainingBudget = Math.max(0, targetRural - fixedRuralSum);
        let weights: number[];
        if (ruralMode === 'uniform') {
          weights = editableRuralSlots.map((s) => s.areaWeight);
        } else if (ruralMode === 'scale_existing') {
          const existingSum = editableRuralSlots.reduce(
            (acc, s) => acc + s.currentEffectiveRural,
            0,
          );
          if (existingSum > 1e-6) {
            weights = editableRuralSlots.map((s) => s.currentEffectiveRural);
          } else {
            const capSum = editableRuralSlots.reduce((acc, s) => acc + s.carryingCapacity, 0);
            weights =
              capSum > 1e-6
                ? editableRuralSlots.map((s) => s.carryingCapacity)
                : editableRuralSlots.map((s) => s.areaWeight);
          }
        } else {
          const capSum = editableRuralSlots.reduce((acc, s) => acc + s.carryingCapacity, 0);
          weights =
            capSum > 1e-6
              ? editableRuralSlots.map((s) => s.carryingCapacity)
              : editableRuralSlots.map((s) => s.areaWeight);
        }

        const allocations = allocateRawFamilies(
          remainingBudget, weights, editableRuralSlots.map((s) => s.uncarvedFraction),
        );
        editableRuralSlots.forEach((slot, i) => {
          slot.plannedRawRural = allocations[i]!;
          slot.plannedEffectiveRural = slot.plannedRawRural * slot.uncarvedFraction;
        });
      }
    }
  }

  // --- Step B: Distribute Church Property % ---
  let unpinnedChurchTargetPct: number | null = null;
  if (applyChurchPct) {
    if (workingSlots.length === 0) {
      warnings.push(
        'This domain owns no uncarved territory hexes; assign hexes before setting church property %.',
      );
    } else {
      const fixedChurchSlots = workingSlots.filter((s) => s.isChurchFixed);
      const editableChurchSlots = workingSlots.filter((s) => !s.isChurchFixed);

      if (editableChurchSlots.length === 0) {
        warnings.push(
          `All ${workingSlots.length} hex(es) are pinned; unpin hexes or disable "Keep pinned fixed" to update church property %.`,
        );
      } else {
        // Compute post-rural church families on fixed slots first
        const totalPostRural = workingSlots.reduce((acc, s) => acc + s.plannedEffectiveRural, 0);
        const fixedPostChurch = fixedChurchSlots.reduce((acc, s) => {
          const tmp = transformRuralProfile({
            profile: s.currentProfile,
            nextRuralFamilies: s.plannedRawRural,
            overrideChurchPct: null,
            roundingMode,
            nextPinned: s.isPinned,
          });
          const sp = resolveChurchSplit(tmp, roundingMode);
          return acc + sp.churchFamilies * s.uncarvedFraction;
        }, 0);
        const editablePostRural = editableChurchSlots.reduce(
          (acc, s) => acc + s.plannedEffectiveRural,
          0,
        );

        if (fixedChurchSlots.length === 0 || totalPostRural <= 1e-6 || editablePostRural <= 1e-6) {
          unpinnedChurchTargetPct = targetChurchPct;
          if (fixedChurchSlots.length > 0 && editablePostRural <= 1e-6 && totalPostRural > 1e-6) {
            const actualPct = (fixedPostChurch / totalPostRural) * 100;
            if (Math.abs(actualPct - targetChurchPct) > 0.2) {
              warnings.push(
                `Unpinned hexes have 0 rural families; overall church share remains ${actualPct.toFixed(1)}% from pinned hexes.`,
              );
            }
          }
        } else {
          const desiredTotalChurch = (targetChurchPct / 100) * totalPostRural;
          const neededEditableChurch = desiredTotalChurch - fixedPostChurch;
          if (neededEditableChurch < -1e-6) {
            unpinnedChurchTargetPct = 0;
            const minAchievablePct = (fixedPostChurch / totalPostRural) * 100;
            warnings.push(
              `Pinned hexes alone hold ${Math.round(fixedPostChurch).toLocaleString()} church fam (${minAchievablePct.toFixed(1)}% of domain), above target ${targetChurchPct.toFixed(1)}%; unpinned hexes set to 0%.`,
            );
          } else if (neededEditableChurch > editablePostRural + 1e-6) {
            unpinnedChurchTargetPct = 100;
            const maxAchievablePct =
              ((fixedPostChurch + editablePostRural) / totalPostRural) * 100;
            warnings.push(
              `Pinned hexes cap overall church share at ${maxAchievablePct.toFixed(1)}% (below target ${targetChurchPct.toFixed(1)}%); unpinned hexes set to 100%.`,
            );
          } else {
            unpinnedChurchTargetPct = roundTo(
              clamp((neededEditableChurch / editablePostRural) * 100, 0, 100),
              2,
            );
          }
        }
      }
    }
  }

  // Warnings when serfdom or rural race targets have no editable territory slots
  if (applySerfdom) {
    if (workingSlots.length === 0) {
      warnings.push(
        'This domain owns no uncarved territory hexes; assign hexes before setting peasant serfdom mix.',
      );
    } else if (workingSlots.every((s) => s.isReadOnlyShared || (respectPinned && s.isPinned))) {
      warnings.push(
        `All ${workingSlots.length} hex(es) are pinned or shared; unpin hexes or disable "Keep pinned fixed" to update serfdom mix.`,
      );
    }
  }
  if (applyRuralRace) {
    if (workingSlots.length === 0 && raceScope === 'rural_only') {
      warnings.push(
        'This domain owns no uncarved territory hexes; assign hexes before setting rural racial composition.',
      );
    } else if (
      workingSlots.length > 0 &&
      workingSlots.every((s) => s.isReadOnlyShared || (respectPinned && s.isPinned))
    ) {
      warnings.push(
        `All ${workingSlots.length} hex(es) are pinned or shared; unpin hexes or disable "Keep pinned fixed" to update rural racial composition.`,
      );
    }
  }

  let currentPooledSerfdom = createZeroSerfdomCounts();
  let plannedPooledSerfdom = createZeroSerfdomCounts();
  const currentRaceEntries: Array<{ weight: number; composition: RaceComposition | null | undefined }> = [];
  const plannedRaceEntries: Array<{ weight: number; composition: RaceComposition | null | undefined }> = [];

  // Finalize planned church, serfdom, race & profile metrics for every slot
  const ruralSlots: PlannedRuralSlot[] = workingSlots.map((slot) => {
    const isSlotPinnedFixed = slot.isReadOnlyShared || (respectPinned && slot.isPinned);
    const overridePct = !slot.isChurchFixed ? unpinnedChurchTargetPct : null;
    const overrideSerfdomShares =
      applySerfdom && !isSlotPinnedFixed ? normalizedTargetSerfdomShares : null;
    const overrideRace = applyRuralRace && !isSlotPinnedFixed ? normalizedTargetRace : null;

    const currentSplit = resolveChurchSplit(slot.currentProfile, roundingMode);
    const nextProf = transformRuralProfile({
      profile: slot.currentProfile,
      nextRuralFamilies: slot.plannedRawRural,
      overrideChurchPct: overridePct,
      overrideSerfdomShares,
      serfdomScope,
      overrideRaceComposition: overrideRace,
      roundingMode,
      nextPinned: slot.isReadOnlyShared ? slot.storedPinned : slot.isPinned,
    });
    const nextSplit = resolveChurchSplit(nextProf, roundingMode);
    const plannedEffectiveChurch = nextSplit.churchFamilies * slot.uncarvedFraction;
    const plannedChurchPct =
      nextSplit.ruralFamilies > 0
        ? roundTo(nextSplit.effectiveChurchSharePct, 2)
        : nextProf.churchMode === 'percent'
          ? roundTo(clamp(nextProf.churchSharePct, 0, 100), 2)
          : 0;

    currentPooledSerfdom = addSerfdomCounts(
      currentPooledSerfdom,
      scaleSerfdomCounts(currentSplit.pooledSerfdom, slot.uncarvedFraction),
    );
    plannedPooledSerfdom = addSerfdomCounts(
      plannedPooledSerfdom,
      scaleSerfdomCounts(nextSplit.pooledSerfdom, slot.uncarvedFraction),
    );
    if (slot.currentEffectiveRural > 0) {
      currentRaceEntries.push({
        weight: slot.currentEffectiveRural,
        composition: slot.currentProfile.raceComposition,
      });
    }
    if (slot.plannedEffectiveRural > 0) {
      plannedRaceEntries.push({
        weight: slot.plannedEffectiveRural,
        composition: nextProf.raceComposition,
      });
    }

    const exceedsCap = slot.plannedEffectiveRural > slot.carryingCapacity + 0.5;
    const churchPctChanged =
      overridePct !== null &&
      (slot.currentProfile.churchMode !== 'percent' ||
        Math.abs(slot.currentProfile.churchSharePct - overridePct) > 1e-4);
    const serfdomChanged =
      !equalSerfdomCounts(currentSplit.secularSerfdom, nextSplit.secularSerfdom) ||
      !equalSerfdomCounts(currentSplit.churchSerfdom, nextSplit.churchSerfdom);
    const raceChanged = !equalRaceCompositions(
      slot.currentProfile.raceComposition,
      nextProf.raceComposition,
    );
    const changed =
      !slot.isReadOnlyShared &&
      (slot.plannedRawRural !== slot.currentRawRural ||
        churchPctChanged ||
        serfdomChanged ||
        raceChanged ||
        slot.isPinned !== slot.storedPinned);

    return {
      slotId: slot.slotId,
      resolution: slot.resolution,
      key: slot.key,
      q: slot.q,
      r: slot.r,
      halfSide: slot.halfSide,
      splitAxis: slot.splitAxis,
      partLabel: slot.partLabel,
      uncarvedFraction: slot.uncarvedFraction,
      carryingCapacity: slot.carryingCapacity,
      currentRawRural: slot.currentRawRural,
      plannedRawRural: slot.plannedRawRural,
      currentEffectiveRural: slot.currentEffectiveRural,
      plannedEffectiveRural: slot.plannedEffectiveRural,
      currentEffectiveChurch: slot.currentEffectiveChurch,
      plannedEffectiveChurch,
      currentChurchPct: slot.currentChurchPct,
      plannedChurchPct,
      assignedChurchSharePct: overridePct,
      assignedSerfdomShares: overrideSerfdomShares,
      assignedSerfdomScope: serfdomScope,
      assignedRaceComposition: overrideRace,
      storedPinned: slot.storedPinned,
      isPinned: slot.isPinned,
      isRuralFixed: slot.isRuralFixed,
      isChurchFixed: slot.isChurchFixed,
      isReadOnlyShared: slot.isReadOnlyShared,
      exceedsCap,
      changed,
      seededDemo: slot.seededDemo,
    };
  });

  const currentRuralTotal = ruralSlots.reduce((acc, s) => acc + s.currentEffectiveRural, 0);
  const plannedRuralTotal = ruralSlots.reduce((acc, s) => acc + s.plannedEffectiveRural, 0);
  const currentChurchFamilies = ruralSlots.reduce((acc, s) => acc + s.currentEffectiveChurch, 0);
  const plannedChurchFamilies = ruralSlots.reduce((acc, s) => acc + s.plannedEffectiveChurch, 0);
  const ruralCarryingCapacityTotal = ruralSlots.reduce((acc, s) => acc + s.carryingCapacity, 0);

  const currentChurchSharePct =
    currentRuralTotal > 1e-6 ? (currentChurchFamilies / currentRuralTotal) * 100 : 0;
  const plannedChurchSharePct =
    plannedRuralTotal > 1e-6
      ? (plannedChurchFamilies / plannedRuralTotal) * 100
      : applyChurchPct && ruralSlots.some((s) => !s.isChurchFixed)
        ? (unpinnedChurchTargetPct ?? targetChurchPct)
        : currentChurchSharePct;

  if (applyRural && plannedRuralTotal > ruralCarryingCapacityTotal + 0.5 && ruralSlots.length > 0) {
    warnings.push(
      `Planned rural families (${Math.round(plannedRuralTotal).toLocaleString()}) exceed domain carrying capacity (${Math.round(ruralCarryingCapacityTotal).toLocaleString()} fam).`,
    );
  }

  // --- Step C: Direct Settlements, Urban Distribution & Urban Racial Composition ---
  const validDomainIds = new Set(domains.map((d) => d.id));
  const domainSettlements = settlements.filter((s) => {
    const { domainId: ownerId } = getSettlementDirectDomain(
      s,
      territories,
      validDomainIds,
      baseConfig,
      calibration,
    );
    return ownerId === domainId;
  });
  const domainSettlementById = new Map(domainSettlements.map((s) => [s.id, s]));

  const urbanResult = distributeUrbanFamiliesByPriority({
    settlements: domainSettlements,
    targetUrbanFamilies: targetUrban,
    mode: urbanMode,
    applyUrban,
    respectPinned,
    settlementPinOverrides,
    settlementUrbanOverrides,
  });
  warnings.push(...urbanResult.warnings);

  if (applyUrbanRace) {
    if (domainSettlements.length === 0 && raceScope === 'urban_only') {
      warnings.push(
        'This domain has no direct settlements; place or assign a settlement before setting urban racial composition.',
      );
    } else if (
      domainSettlements.length > 0 &&
      urbanResult.allocations.every((a) => respectPinned && a.isPinned)
    ) {
      warnings.push(
        `All ${domainSettlements.length} settlement(s) are pinned; unpin a settlement or disable "Keep pinned fixed" to update urban racial composition.`,
      );
    }
  }

  const finalSettlementAllocations: PlannedSettlementAllocation[] = urbanResult.allocations.map(
    (alloc) => {
      const stl = domainSettlementById.get(alloc.settlementId);
      const currentStlRace = stl?.raceComposition ?? null;
      const canEditRace = applyUrbanRace && !(respectPinned && alloc.isPinned);
      const assignedRace = canEditRace ? normalizedTargetRace : null;
      const effectivePlannedRace = assignedRace ?? currentStlRace;

      if (alloc.currentUrbanFamilies > 0) {
        currentRaceEntries.push({
          weight: alloc.currentUrbanFamilies,
          composition: currentStlRace,
        });
      }
      if (alloc.plannedUrbanFamilies > 0) {
        plannedRaceEntries.push({
          weight: alloc.plannedUrbanFamilies,
          composition: effectivePlannedRace,
        });
      }

      const raceChanged =
        assignedRace !== null && !equalRaceCompositions(currentStlRace, assignedRace);

      return {
        ...alloc,
        assignedRaceComposition: assignedRace,
        changed: alloc.changed || raceChanged,
      };
    },
  );

  const currentFreedomMorale = computeFreedomMorale(currentPooledSerfdom);
  const plannedFreedomMorale = computeFreedomMorale(plannedPooledSerfdom);
  const currentRaceComposition =
    currentRaceEntries.length > 0
      ? mergeWeightedRaceCompositions(currentRaceEntries)
      : createDefaultRaceComposition();
  const plannedRaceComposition =
    plannedRaceEntries.length > 0
      ? mergeWeightedRaceCompositions(plannedRaceEntries)
      : applyRaceComposition
        ? normalizedTargetRace
        : currentRaceComposition;

  const changedRuralSlotCount = ruralSlots.filter((s) => s.changed).length;
  const changedSettlementCount = finalSettlementAllocations.filter((s) => s.changed).length;

  return {
    domainId,
    request: {
      ...request,
      targetRuralFamilies: targetRural,
      targetChurchPct,
      targetUrbanFamilies: targetUrban,
      applySerfdom,
      targetSerfdomShares: normalizedTargetSerfdomShares,
      serfdomScope,
      applyRaceComposition,
      targetRaceComposition: normalizedTargetRace,
      raceScope,
    },
    ruralSlots,
    settlements: finalSettlementAllocations,
    currentRuralTotal,
    plannedRuralTotal,
    currentChurchFamilies,
    plannedChurchFamilies,
    currentChurchSharePct,
    plannedChurchSharePct,
    ruralCarryingCapacityTotal,
    currentUrbanTotal: urbanResult.currentTotal,
    plannedUrbanTotal: urbanResult.plannedTotal,
    currentFreedomMorale,
    plannedFreedomMorale,
    currentRaceComposition,
    plannedRaceComposition,
    pinnedRuralSlotCount: ruralSlots.filter((s) => s.isPinned && !s.isReadOnlyShared).length,
    pinnedSettlementCount: finalSettlementAllocations.filter((s) => s.isPinned).length,
    changedRuralSlotCount,
    changedSettlementCount,
    hasAnyChanges: changedRuralSlotCount > 0 || changedSettlementCount > 0,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 3. Atomic Multiscale-Safe Application of a Domain Big-Brush Plan
// ---------------------------------------------------------------------------

export interface ModifiedCoarseSlotRef {
  resolution: HexResolutionMiles;
  q: number;
  r: number;
  halfSide: 'whole' | HexHalfSide;
  splitAxis: HexSplitAxis | null;
}

export interface PendingForeignFineFreeze {
  resolution: HexResolutionMiles;
  key: string;
  q: number;
  r: number;
  baseline: HexDemographics;
  /** Only a side with no fine territory follows the edited coarser population. */
  inheritedSide: HexHalfSide | null;
}

/**
 * Snapshot finer holdings before any coarse write. This includes other owners
 * and unchanged fine slots of the same owner which were budgeted separately.
 */
export function collectForeignEnclaveFreezes(params: {
  modifiedSlots: readonly ModifiedCoarseSlotRef[];
  territories: readonly DomainTerritoryPiece[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  roundingMode: RoundingMode;
}): PendingForeignFineFreeze[] {
  const {
    modifiedSlots,
    territories,
    hexLayers,
    baseConfig,
    calibration,
    roundingMode,
  } = params;

  const modifiedCoarsePolys: Array<{ res: HexResolutionMiles; poly: PolyEntry }> = [];
  const editedFineCells = new Set<string>();
  for (const slot of modifiedSlots) {
    if (slot.resolution < 6) editedFineCells.add(`${slot.resolution}:${hexKey(slot)}`);
    if (slot.resolution === 1) continue;
    const cfg = gridConfigForResolution(baseConfig, slot.resolution);
    const coord = { q: slot.q, r: slot.r };
    const fullVerts = getHexVertices(coord, cfg, calibration);
    const polyVerts =
      slot.halfSide === 'whole' || !slot.splitAxis
        ? fullVerts
        : getHexPartPolygon(fullVerts, hexToImagePoint(coord, cfg, calibration), {
            kind: 'half',
            axis: slot.splitAxis,
            side: slot.halfSide,
          });
    const entry = makePolyEntry(polyVerts);
    if (entry) modifiedCoarsePolys.push({ res: slot.resolution, poly: entry });
  }

  if (modifiedCoarsePolys.length === 0) return [];

  const finePiecesByCell = new Map<string, DomainTerritoryPiece[]>();
  for (const p of territories) {
    if (p.resolution === 6) continue;
    const cId = `${p.resolution}:${hexKey({ q: p.q, r: p.r })}`;
    const list = finePiecesByCell.get(cId);
    if (list) list.push(p);
    else finePiecesByCell.set(cId, [p]);
  }

  const layerFor = (res: HexResolutionMiles): Record<string, HexRecord> =>
    res === 6 ? hexLayers.hexes6mi : res === 3 ? hexLayers.hexes3mi : hexLayers.hexes1mi;

  const pendingFreezes: PendingForeignFineFreeze[] = [];
  for (const [cellId, pieces] of finePiecesByCell) {
    const piece = pieces[0]!;
    const { resolution, q, r, part } = piece;
    const key = hexKey(piece);
    if (layerFor(resolution)[key]?.demographics) continue;
    // If only the unclaimed half overlaps, leave inheritance live. When the
    // fine cell itself is being written, refresh that half after coarse edits.
    const polygon = makePolyEntry(pieces.length === 1 && !editedFineCells.has(cellId)
      ? getTerritoryPiecePolygon(piece, baseConfig, calibration)
      : getHexVertices(piece, gridConfigForResolution(baseConfig, resolution), calibration));
    if (!polygon || !modifiedCoarsePolys.some(({ res, poly }) => {
      if (res <= resolution || !boxesOverlap(poly.box, polygon.box)) return false;
      const clipped = makePolyEntry(clipConvexPolygon(poly.polygon, polygon.polygon));
      return clipped != null && clipped.areaPx2 > 1e-6;
    })) continue;

    const baseline = sampleInheritedCell(
      piece, resolution, hexLayers, baseConfig, calibration, roundingMode,
      part.kind === 'half' ? part.axis : null,
    ) ?? createDefaultHexDemographics(0, { explicitOverride: true });
    const inheritedSide = pieces.length === 1 && part.kind === 'half'
      ? part.side === 'negative' ? 'positive' : 'negative'
      : null;
    pendingFreezes.push({ resolution, q, r, key, baseline, inheritedSide });
  }
  // An unclaimed 1-mi half must see the final 3-mi profile when both are new.
  return pendingFreezes.sort((a, b) => b.resolution - a.resolution);
}

export function applyForeignEnclaveFreezes(params: {
  pendingFreezes: readonly PendingForeignFineFreeze[];
  nextLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  roundingMode: RoundingMode;
}): void {
  const { pendingFreezes, nextLayers, baseConfig, calibration, roundingMode } = params;
  for (const { resolution, key, q, r, baseline, inheritedSide } of pendingFreezes) {
    const layer = resolution === 3 ? nextLayers.hexes3mi : nextLayers.hexes1mi;
    const record = layer[key] ?? createDefaultHexRecord({ q, r });
    // The turn may have explicitly edited one or both fine holdings.
    let demographics = record.demographics ?? baseline;
    const halves = demographics.halfOverrides;
    if (inheritedSide && halves) {
      const sample = sampleInheritedDemographicsForHex(
        { q, r }, resolution, nextLayers, baseConfig, calibration, roundingMode,
        { kind: 'half', axis: halves.axis, side: inheritedSide },
      );
      const halfOverrides = {
        ...halves,
        [inheritedSide]: sample ? buildRuralProfileFromInheritedSample(sample) : createDefaultRuralProfile(0),
      };
      demographics = {
        ...demographics,
        halfOverrides,
        whole: mergeHalfDemographicsIntoWhole(halfOverrides, roundingMode),
      };
    }
    layer[key] = { ...record, demographics };
  }
}

/** Apply the planned profiles, pins and settlements with one shared pass for finer holdings. */
export function applyDomainBigBrush(params: {
  request: DomainBigBrushRequest;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules?: DemographicRulesConfig;
  mines?: readonly MineRecord[];
  miningRules?: MiningRulesConfig;
  /** Optional precomputed plan from `planDomainBigBrush` to skip redundant planning passes (P-05). */
  precomputedPlan?: DomainBigBrushPlan;
}): DomainBigBrushApplyResult {
  const {
    request,
    domains,
    territories,
    settlements,
    hexLayers,
    baseConfig,
    calibration,
    demographicRules = DEFAULT_DEMOGRAPHIC_RULES,
    mines = [],
    miningRules = DEFAULT_MINING_RULES,
    precomputedPlan,
  } = params;

  const plan =
    precomputedPlan ??
    planDomainBigBrush({
      request,
      domains,
      territories,
      settlements,
      hexLayers,
      baseConfig,
      calibration,
      demographicRules,
      mines,
      miningRules,
    });

  if (!plan.hasAnyChanges) {
    return {
      hexLayers,
      settlements: settlements.slice(),
      plan,
    };
  }

  const roundingMode = demographicRules.churchRoundingMode;
  const next6 = { ...hexLayers.hexes6mi };
  const next3 = { ...hexLayers.hexes3mi };
  const next1 = { ...hexLayers.hexes1mi };
  const layerFor = (res: HexResolutionMiles): Record<string, HexRecord> =>
    res === 6 ? next6 : res === 3 ? next3 : next1;

  const changedRuralSlots = plan.ruralSlots.filter((s) => s.changed);

  // 1. Snapshot inherited finer holdings before mutating coarser hexes.
  const pendingFreezes =
    changedRuralSlots.length > 0
      ? collectForeignEnclaveFreezes({
          modifiedSlots: changedRuralSlots,
          territories,
          hexLayers,
          baseConfig,
          calibration,
          roundingMode,
        })
      : [];

  // 2. Write every changed rural slot (whole or half-hex) cleanly
  for (const slot of changedRuralSlots) {
    const layer = layerFor(slot.resolution);
    const coord = parseHexKey(slot.key) ?? { q: slot.q, r: slot.r };
    const existingRec = layer[slot.key] ?? createDefaultHexRecord(coord);
    const baseDemo: HexDemographics =
      existingRec.demographics ??
      slot.seededDemo ??
      createDefaultHexDemographics(0, { explicitOverride: slot.resolution < 6 });

    const overrideChurchPct = slot.assignedChurchSharePct;
    const overrideSerfdomShares = slot.assignedSerfdomShares;
    const serfdomScope = slot.assignedSerfdomScope;
    const overrideRaceComposition = slot.assignedRaceComposition;

    if (slot.halfSide === 'whole') {
      const nextWhole = transformRuralProfile({
        profile: baseDemo.whole,
        nextRuralFamilies: slot.plannedRawRural,
        overrideChurchPct,
        overrideSerfdomShares,
        serfdomScope,
        overrideRaceComposition,
        roundingMode,
        nextPinned: slot.isPinned,
      });
      layer[slot.key] = {
        ...existingRec,
        demographics: {
          ...baseDemo,
          whole: nextWhole,
          halfOverrides: null,
          ...(slot.resolution < 6 ? { explicitOverride: true } : {}),
        },
      };
    } else {
      const axis = slot.splitAxis ?? baseDemo.halfOverrides?.axis ?? 'vertical';
      const existingHalves =
        baseDemo.halfOverrides && baseDemo.halfOverrides.axis === axis
          ? baseDemo.halfOverrides
          : splitWholeDemographicsToHalves(baseDemo.whole, axis, roundingMode);
      const nextSideProf = transformRuralProfile({
        profile: existingHalves[slot.halfSide],
        nextRuralFamilies: slot.plannedRawRural,
        overrideChurchPct,
        overrideSerfdomShares,
        serfdomScope,
        overrideRaceComposition,
        roundingMode,
        nextPinned: slot.isPinned,
      });
      const nextHalf = {
        ...existingHalves,
        [slot.halfSide]: nextSideProf,
      };
      layer[slot.key] = {
        ...existingRec,
        demographics: {
          ...baseDemo,
          whole: mergeHalfDemographicsIntoWhole(nextHalf, roundingMode),
          halfOverrides: nextHalf,
          ...(slot.resolution < 6 ? { explicitOverride: true } : {}),
        },
      };
    }
  }

  // 2b. Materialize frozen baselines on overlapping foreign finer enclaves now that
  //     coarser edits are written.
  if (pendingFreezes.length > 0) {
    applyForeignEnclaveFreezes({
      pendingFreezes,
      nextLayers: { hexes6mi: next6, hexes3mi: next3, hexes1mi: next1 },
      baseConfig,
      calibration,
      roundingMode,
    });
  }

  // 3. Apply changed settlement urban allocations, racial compositions & pins
  const settlementById = new Map(plan.settlements.map((s) => [s.settlementId, s]));
  const nextSettlements = settlements.map((s) => {
    const planned = settlementById.get(s.id);
    if (!planned || !planned.changed) return s;
    const next: SettlementRecord = {
      ...s,
      urbanFamilies: planned.plannedUrbanFamilies,
    };
    if (planned.assignedRaceComposition !== null) {
      next.raceComposition = isDefaultHumanRaceComposition(planned.assignedRaceComposition)
        ? null
        : normalizeRaceComposition(planned.assignedRaceComposition);
    }
    if (planned.isPinned) {
      next.pinnedInDomainBrush = true;
    } else {
      delete next.pinnedInDomainBrush;
    }
    return next;
  });

  return {
    hexLayers: { hexes6mi: next6, hexes3mi: next3, hexes1mi: next1 },
    settlements: nextSettlements,
    plan,
  };
}

// ---------------------------------------------------------------------------
// 4. Single-Hex Edit with Fixed Domain Rural Total & Automatic Redistribution
// ---------------------------------------------------------------------------

export type HexRedistributionMode = 'scale_existing' | 'uniform' | 'carrying_capacity';

export interface HexRuralRedistributionRequest {
  domainId: string;
  resolution: HexResolutionMiles;
  coord: AxialCoord;
  halfSide: 'whole' | HexHalfSide;
  targetHexRuralFamilies: number;
  redistributionMode: HexRedistributionMode;
  respectPinned?: boolean;
}

export interface HexRuralRedistributionPlan {
  canRedistribute: boolean;
  reason?: string;
  slotId: string;
  fixedDomainRuralTotal: number;
  currentHexRawRural: number;
  targetHexRawRural: number;
  maxHexRawToKeepFixed: number;
  exceedsFixedTotal: boolean;
  otherEditableSlotCount: number;
  brushPlan: DomainBigBrushPlan | null;
}

export interface HexRuralRedistributionApplyResult {
  hexLayers: MultiscaleHexLayers;
  settlements: SettlementRecord[];
  redistributionPlan: HexRuralRedistributionPlan;
}

function buildWorkingHexLayersForHexRedistribution(params: {
  resolution: HexResolutionMiles;
  coord: AxialCoord;
  halfSide: 'whole' | HexHalfSide;
  domainId: string;
  territories: readonly DomainTerritoryPiece[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  roundingMode: RoundingMode;
}): MultiscaleHexLayers {
  const {
    resolution,
    coord,
    halfSide,
    domainId,
    territories,
    hexLayers,
    baseConfig,
    calibration,
    roundingMode,
  } = params;
  const key = hexKey(coord);
  const existingLayer =
    resolution === 6
      ? hexLayers.hexes6mi
      : resolution === 3
        ? hexLayers.hexes3mi
        : hexLayers.hexes1mi;
  const existingRec = existingLayer[key];
  const needsFineSeed = resolution < 6 && existingRec?.demographics == null;
  const needsHalfMaterialize =
    halfSide !== 'whole' && existingRec?.demographics?.halfOverrides == null;

  if (!needsFineSeed && !needsHalfMaterialize) {
    return hexLayers;
  }

  const halfPiece = halfSide === 'whole' ? null : territories.find(
    (p) => p.domainId === domainId && p.resolution === resolution &&
      p.q === coord.q && p.r === coord.r && p.part.kind === 'half',
  );
  const axis = halfPiece?.part.kind === 'half' ? halfPiece.part.axis : 'vertical';
  let nextDemo = existingRec?.demographics ?? sampleInheritedCell(
    coord, resolution, hexLayers, baseConfig, calibration, roundingMode,
    halfSide === 'whole' ? null : axis,
  ) ?? createDefaultHexDemographics(0, { explicitOverride: resolution < 6 });

  if (needsHalfMaterialize && nextDemo.halfOverrides == null) {
    nextDemo = {
      ...nextDemo,
      halfOverrides: splitWholeDemographicsToHalves(nextDemo.whole, axis, roundingMode),
    };
  }

  const nextRec: HexRecord = {
    ...(existingRec ?? createDefaultHexRecord(coord)),
    demographics: nextDemo,
  };
  if (resolution === 6) {
    return { ...hexLayers, hexes6mi: { ...hexLayers.hexes6mi, [key]: nextRec } };
  }
  return resolution === 3
    ? { ...hexLayers, hexes3mi: { ...hexLayers.hexes3mi, [key]: nextRec } }
    : { ...hexLayers, hexes1mi: { ...hexLayers.hexes1mi, [key]: nextRec } };
}

/**
 * Computes a live preview for changing a single hex (or half-hex) slot's rural families
 * while holding the owning domain's total rural population fixed and redistributing the
 * delta across the domain's other unpinned hex slots.
 */
export function planHexRuralRedistribution(params: {
  request: HexRuralRedistributionRequest;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules?: DemographicRulesConfig;
  mines?: readonly MineRecord[];
  miningRules?: MiningRulesConfig;
}): HexRuralRedistributionPlan {
  const {
    request,
    domains,
    territories,
    settlements,
    hexLayers,
    baseConfig,
    calibration,
    demographicRules = DEFAULT_DEMOGRAPHIC_RULES,
    mines = [],
    miningRules = DEFAULT_MINING_RULES,
  } = params;

  const respectPinned = request.respectPinned ?? true;
  const key = hexKey(request.coord);
  const slotId = `${request.resolution}:${key}:${request.halfSide}`;
  const targetHexRawRural = Math.max(
    0,
    Math.round(Number.isFinite(request.targetHexRuralFamilies) ? request.targetHexRuralFamilies : 0),
  );

  const workingHexLayers = buildWorkingHexLayersForHexRedistribution({
    resolution: request.resolution,
    coord: request.coord,
    halfSide: request.halfSide,
    domainId: request.domainId,
    territories,
    hexLayers,
    baseConfig,
    calibration,
    roundingMode: demographicRules.churchRoundingMode,
  });

  const basePlan = planDomainBigBrush({
    request: {
      domainId: request.domainId,
      applyRural: false,
      targetRuralFamilies: 0,
      ruralMode: request.redistributionMode,
      applyChurchPct: false,
      targetChurchPct: 0,
      applyUrban: false,
      targetUrbanFamilies: 0,
      urbanMode: 'priority_by_tier',
      respectPinned,
    },
    domains,
    territories,
    settlements,
    hexLayers: workingHexLayers,
    baseConfig,
    calibration,
    demographicRules,
    mines,
    miningRules,
  });

  const fixedDomainRuralTotal = roundTo(basePlan.currentRuralTotal, 8);
  const editedSlot = basePlan.ruralSlots.find((s) => s.slotId === slotId);
  if (!editedSlot) {
    return {
      canRedistribute: false,
      reason: 'This hex is not an editable rural slot in the selected domain.',
      slotId,
      fixedDomainRuralTotal,
      currentHexRawRural: 0,
      targetHexRawRural,
      maxHexRawToKeepFixed: 0,
      exceedsFixedTotal: false,
      otherEditableSlotCount: 0,
      brushPlan: null,
    };
  }
  if (editedSlot.isReadOnlyShared) {
    return {
      canRedistribute: false,
      reason: 'This fine-scale override straddles a domain border and cannot be redistributed.',
      slotId,
      fixedDomainRuralTotal,
      currentHexRawRural: editedSlot.currentRawRural,
      targetHexRawRural,
      maxHexRawToKeepFixed: editedSlot.currentRawRural,
      exceedsFixedTotal: false,
      otherEditableSlotCount: 0,
      brushPlan: null,
    };
  }

  const otherSlots = basePlan.ruralSlots.filter((s) => s.slotId !== slotId);
  const otherEditableSlotCount = otherSlots.filter(
    (s) => !s.isReadOnlyShared && !(respectPinned && s.isPinned),
  ).length;
  const otherFixedRural = otherSlots
    .filter((s) => s.isReadOnlyShared || (respectPinned && s.isPinned))
    .reduce((acc, s) => acc + s.currentEffectiveRural, 0);

  const maxHexEffectiveToKeepFixed = Math.max(0, fixedDomainRuralTotal - otherFixedRural);
  const maxHexRawToKeepFixed =
    editedSlot.uncarvedFraction > 1e-6
      ? Math.floor((maxHexEffectiveToKeepFixed + 1e-8) / editedSlot.uncarvedFraction)
      : 0;

  if (otherEditableSlotCount === 0) {
    return {
      canRedistribute: false,
      reason:
        otherSlots.length === 0
          ? 'This domain only has one hex slot; add more hexes to redistribute within the domain.'
          : 'All other hexes in this domain are pinned or shared; unpin another hex to redistribute.',
      slotId,
      fixedDomainRuralTotal,
      currentHexRawRural: editedSlot.currentRawRural,
      targetHexRawRural,
      maxHexRawToKeepFixed,
      exceedsFixedTotal: targetHexRawRural > maxHexRawToKeepFixed,
      otherEditableSlotCount: 0,
      brushPlan: null,
    };
  }

  const brushPlan = planDomainBigBrush({
    request: {
      domainId: request.domainId,
      applyRural: true,
      targetRuralFamilies: fixedDomainRuralTotal,
      ruralMode: request.redistributionMode,
      applyChurchPct: false,
      targetChurchPct: 0,
      applyUrban: false,
      targetUrbanFamilies: 0,
      urbanMode: 'priority_by_tier',
      respectPinned,
      slotRuralOverrides: { [slotId]: targetHexRawRural },
    },
    domains,
    territories,
    settlements,
    hexLayers: workingHexLayers,
    baseConfig,
    calibration,
    demographicRules,
    mines,
    miningRules,
  });

  return {
    canRedistribute: targetHexRawRural <= maxHexRawToKeepFixed &&
      Math.abs(brushPlan.plannedRuralTotal - basePlan.currentRuralTotal) < 1e-6,
    reason: targetHexRawRural > maxHexRawToKeepFixed
      ? 'The target exceeds the available rural families.'
      : Math.abs(brushPlan.plannedRuralTotal - basePlan.currentRuralTotal) >= 1e-6
        ? 'This allocation cannot preserve the effective total across partially covered hexes.'
        : undefined,
    slotId,
    fixedDomainRuralTotal,
    currentHexRawRural: editedSlot.currentRawRural,
    targetHexRawRural,
    maxHexRawToKeepFixed,
    exceedsFixedTotal: targetHexRawRural > maxHexRawToKeepFixed,
    otherEditableSlotCount,
    brushPlan,
  };
}

/**
 * Atomically applies a single-hex rural edit while keeping the owning domain's rural total
 * fixed and redistributing the remaining rural families across the domain's other unpinned
 * hex slots (preserving multiscale conservation, split half-hexes, and foreign enclaves).
 */
export function applyHexRuralRedistribution(params: {
  request: HexRuralRedistributionRequest;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules?: DemographicRulesConfig;
  mines?: readonly MineRecord[];
  miningRules?: MiningRulesConfig;
}): HexRuralRedistributionApplyResult {
  const {
    request,
    domains,
    territories,
    settlements,
    hexLayers,
    baseConfig,
    calibration,
    demographicRules = DEFAULT_DEMOGRAPHIC_RULES,
    mines = [],
    miningRules = DEFAULT_MINING_RULES,
  } = params;

  const redistributionPlan = planHexRuralRedistribution(params);
  if (redistributionPlan.exceedsFixedTotal || !redistributionPlan.canRedistribute ||
      !redistributionPlan.brushPlan?.hasAnyChanges) {
    return {
      hexLayers,
      settlements: settlements.slice(),
      redistributionPlan,
    };
  }

  const workingHexLayers = buildWorkingHexLayersForHexRedistribution({
    resolution: request.resolution,
    coord: request.coord,
    halfSide: request.halfSide,
    domainId: request.domainId,
    territories,
    hexLayers,
    baseConfig,
    calibration,
    roundingMode: demographicRules.churchRoundingMode,
  });

  const applied = applyDomainBigBrush({
    request: {
      domainId: request.domainId,
      applyRural: true,
      targetRuralFamilies: redistributionPlan.fixedDomainRuralTotal,
      ruralMode: request.redistributionMode,
      applyChurchPct: false,
      targetChurchPct: 0,
      applyUrban: false,
      targetUrbanFamilies: 0,
      urbanMode: 'priority_by_tier',
      respectPinned: request.respectPinned ?? true,
      slotRuralOverrides: { [redistributionPlan.slotId]: redistributionPlan.targetHexRawRural },
    },
    domains,
    territories,
    settlements,
    hexLayers: workingHexLayers,
    baseConfig,
    calibration,
    demographicRules,
    mines,
    miningRules,
    precomputedPlan: redistributionPlan.brushPlan,
  });

  // Seeding an inherited cell can itself round a fractional sample. Check
  // the original map against the proposed write before publishing any edits.
  const effectiveTotal = (layers: MultiscaleHexLayers) => computeDomainRuralTotals(
    territories, layers, baseConfig, calibration, demographicRules.churchRoundingMode,
  ).get(request.domainId) ?? 0;
  if (Math.abs(effectiveTotal(applied.hexLayers) - effectiveTotal(hexLayers)) > 1e-6) {
    return {
      hexLayers,
      settlements: settlements.slice(),
      redistributionPlan: {
        ...redistributionPlan,
        canRedistribute: false,
        reason: 'Rounding inherited families would change the domain total. No changes were applied.',
      },
    };
  }

  return {
    hexLayers: applied.hexLayers,
    settlements: applied.settlements,
    redistributionPlan: {
      ...redistributionPlan,
      brushPlan: applied.plan,
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Single-Settlement Edit with Fixed Domain Urban Total & Redistribution
// ---------------------------------------------------------------------------

export interface SettlementUrbanRedistributionRequest {
  domainId: string;
  settlementId: string;
  targetSettlementUrbanFamilies: number;
  redistributionMode: DomainBigBrushUrbanMode;
  respectPinned?: boolean;
}

export interface SettlementUrbanRedistributionPlan {
  canRedistribute: boolean;
  reason?: string;
  settlementId: string;
  fixedDomainUrbanTotal: number;
  plannedDomainUrbanTotal: number;
  currentSettlementUrbanFamilies: number;
  targetSettlementUrbanFamilies: number;
  maxSettlementUrbanToKeepFixed: number;
  exceedsFixedTotal: boolean;
  otherEditableSettlementCount: number;
  changedSettlementCount: number;
  hasAnyChanges: boolean;
  allocations: PlannedSettlementAllocation[];
  warnings: string[];
}

export interface SettlementUrbanRedistributionApplyResult {
  settlements: SettlementRecord[];
  redistributionPlan: SettlementUrbanRedistributionPlan;
}

/**
 * Computes a live preview for changing a single settlement's urban families while
 * holding the owning domain's total urban population fixed and redistributing the
 * delta across the domain's other unpinned direct settlements.
 */
export function planSettlementUrbanRedistribution(params: {
  request: SettlementUrbanRedistributionRequest;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
}): SettlementUrbanRedistributionPlan {
  const { request, domains, territories, settlements, baseConfig, calibration } = params;

  const respectPinned = request.respectPinned ?? true;
  const targetSettlementUrbanFamilies = Math.max(
    0,
    Math.round(
      Number.isFinite(request.targetSettlementUrbanFamilies)
        ? request.targetSettlementUrbanFamilies
        : 0,
    ),
  );

  const validDomainIds = new Set(domains.map((d) => d.id));
  const domainSettlements = settlements.filter((s) => {
    const { domainId: ownerId } = getSettlementDirectDomain(
      s,
      territories,
      validDomainIds,
      baseConfig,
      calibration,
    );
    return ownerId === request.domainId;
  });

  const fixedDomainUrbanTotal = domainSettlements.reduce(
    (acc, s) => acc + (Number.isFinite(s.urbanFamilies) ? Math.max(0, Math.floor(s.urbanFamilies)) : 0),
    0,
  );
  const edited = domainSettlements.find((s) => s.id === request.settlementId);
  if (!edited) {
    return {
      canRedistribute: false,
      reason: 'This settlement does not belong directly to the selected domain.',
      settlementId: request.settlementId,
      fixedDomainUrbanTotal,
      plannedDomainUrbanTotal: fixedDomainUrbanTotal,
      currentSettlementUrbanFamilies: 0,
      targetSettlementUrbanFamilies,
      maxSettlementUrbanToKeepFixed: 0,
      exceedsFixedTotal: false,
      otherEditableSettlementCount: 0,
      changedSettlementCount: 0,
      hasAnyChanges: false,
      allocations: [],
      warnings: [],
    };
  }

  const currentSettlementUrbanFamilies = Number.isFinite(edited.urbanFamilies)
    ? Math.max(0, Math.floor(edited.urbanFamilies))
    : 0;
  const otherSettlements = domainSettlements.filter((s) => s.id !== request.settlementId);
  const otherEditableSettlementCount = otherSettlements.filter(
    (s) => !(respectPinned && s.pinnedInDomainBrush === true),
  ).length;
  const otherPinnedUrban = otherSettlements
    .filter((s) => respectPinned && s.pinnedInDomainBrush === true)
    .reduce(
      (acc, s) =>
        acc + (Number.isFinite(s.urbanFamilies) ? Math.max(0, Math.floor(s.urbanFamilies)) : 0),
      0,
    );
  const maxSettlementUrbanToKeepFixed = Math.max(0, fixedDomainUrbanTotal - otherPinnedUrban);

  if (otherEditableSettlementCount === 0) {
    return {
      canRedistribute: false,
      reason:
        otherSettlements.length === 0
          ? 'This domain only has one direct settlement; add another settlement to redistribute urban families.'
          : 'All other settlements in this domain are pinned; unpin another settlement to redistribute.',
      settlementId: request.settlementId,
      fixedDomainUrbanTotal,
      plannedDomainUrbanTotal: fixedDomainUrbanTotal,
      currentSettlementUrbanFamilies,
      targetSettlementUrbanFamilies,
      maxSettlementUrbanToKeepFixed,
      exceedsFixedTotal: targetSettlementUrbanFamilies > maxSettlementUrbanToKeepFixed,
      otherEditableSettlementCount: 0,
      changedSettlementCount: 0,
      hasAnyChanges: false,
      allocations: [],
      warnings: [],
    };
  }

  const urbanResult = distributeUrbanFamiliesByPriority({
    settlements: domainSettlements,
    targetUrbanFamilies: fixedDomainUrbanTotal,
    mode: request.redistributionMode,
    applyUrban: true,
    respectPinned,
    settlementUrbanOverrides: { [request.settlementId]: targetSettlementUrbanFamilies },
  });

  const changedSettlementCount = urbanResult.allocations.filter((a) => a.changed).length;

  return {
    canRedistribute: targetSettlementUrbanFamilies <= maxSettlementUrbanToKeepFixed &&
      urbanResult.plannedTotal === fixedDomainUrbanTotal,
    settlementId: request.settlementId,
    fixedDomainUrbanTotal,
    plannedDomainUrbanTotal: urbanResult.plannedTotal,
    currentSettlementUrbanFamilies,
    targetSettlementUrbanFamilies,
    maxSettlementUrbanToKeepFixed,
    exceedsFixedTotal: targetSettlementUrbanFamilies > maxSettlementUrbanToKeepFixed,
    otherEditableSettlementCount,
    changedSettlementCount,
    hasAnyChanges: changedSettlementCount > 0,
    allocations: urbanResult.allocations,
    warnings: urbanResult.warnings,
  };
}

/**
 * Atomically applies a single-settlement urban edit while keeping the owning domain's
 * urban total fixed and redistributing the remaining urban families across the domain's
 * other unpinned direct settlements.
 */
export function applySettlementUrbanRedistribution(params: {
  request: SettlementUrbanRedistributionRequest;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
}): SettlementUrbanRedistributionApplyResult {
  const { settlements } = params;
  const redistributionPlan = planSettlementUrbanRedistribution(params);
  if (redistributionPlan.exceedsFixedTotal || !redistributionPlan.canRedistribute ||
      !redistributionPlan.hasAnyChanges) {
    return {
      settlements: settlements.slice(),
      redistributionPlan,
    };
  }

  const allocById = new Map(redistributionPlan.allocations.map((a) => [a.settlementId, a]));
  const nextSettlements = settlements.map((s) => {
    const alloc = allocById.get(s.id);
    if (!alloc || !alloc.changed) return s;
    return {
      ...s,
      urbanFamilies: alloc.plannedUrbanFamilies,
    };
  });

  return {
    settlements: nextSettlements,
    redistributionPlan,
  };
}



