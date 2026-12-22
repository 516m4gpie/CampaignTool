import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  getLayerForResolution,
  hasAnyKeys,
  hexKey,
  parseHexKey,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import type { SettlementRecord } from '../campaign/worldEntities';
import {
  getHexVertices,
  hexToImagePoint,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import {
  findIntersectingHexes,
  gridConfigForResolution,
  hexSourcesAtCenter,
  resolveGeography,
  resolveHexAtResolution,
  resolveOverlayRecordFast,
} from '../geometry/multiscale';
import {
  boxesOverlap,
  clipConvexPolygon,
  getHexPartPolygon,
  isPointInConvexPolygon,
  polygonArea,
  polygonBoundingBox,
  polygonIntersectionArea,
  type BoundingBox,
  type HexHalfSide,
  type HexPartSelector,
  type HexSplitAxis,
} from '../geometry/polygonIntersection';
import type { Point } from '../map/viewport';
import {
  findDirectDomainAtPoint,
  formatHexPartLabel,
  getDirectTerritoriesInHex,
  getDomainMapCached,
  getEffectiveDomainClassification,
  getEffectiveDomainType,
  getSettlementDirectDomain,
  getTerritoryPiecePolygon,
  resolveHalfSideForPoint,
  type DomainClassification,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import {
  CORE_RACE_CATALOG,
  SERFDOM_CATEGORIES,
  createDefaultHexDemographics,
  createDefaultRaceComposition,
  createDefaultSerfdomCounts,
  createZeroSerfdomCounts,
  getBarbarianMaxFamiliesPer6Mi,
  isDefaultHumanRaceComposition,
  type ChurchSplitResult,
  type CustomRaceShare,
  type DemographicRulesConfig,
  type DomainDemographicSummary,
  type FreedomMoraleBreakdown,
  type HalfHexDemographicInspection,
  type HalfHexDemographicsOverride,
  type HexCapBreakdown,
  type HexDemographics,
  type HexDemographicsInspection,
  type HexOverlayDemographicSample,
  type RaceComposition,
  type RegionalDemographicsSummary,
  type RoundingMode,
  type RuralDemographicProfile,
  type SerfdomCategory,
  type SerfdomCounts,
} from './demographicTypes';
import {
  getMineAgCapSlotsDeducted,
  getMineFreedomWeight,
  getMinesInHex,
} from './mining';
import {
  DEFAULT_MINING_RULES,
  type MineRecord,
  type MiningRulesConfig,
} from './miningTypes';

// Re-export all Stage 8 demographic contracts and constants
export * from './demographicTypes';

const EPS = 1e-9;
const AREA_EPS = 1e-6;

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function safeNonNeg(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function roundToTwo(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Math.round(value * 100) / 100;
  return normalizeZero(r);
}

function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value - Math.round(value)) < 1e-6) {
    return String(Math.round(value));
  }
  return Number(value.toFixed(2)).toString();
}

/**
 * Deterministic Hamilton (largest-remainder) integer apportionment.
 * Guarantees non-negative integers summing to `targetTotal`, with deterministic
 * tie-breaking by original array index.
 */
function apportionHamilton(weights: readonly number[], targetTotal: number): number[] {
  const n = weights.length;
  const target = Number.isFinite(targetTotal) ? Math.max(0, Math.round(targetTotal)) : 0;
  if (n === 0 || target === 0) {
    return new Array<number>(n).fill(0);
  }

  const clean = weights.map((w) => safeNonNeg(w));
  const weightSum = clean.reduce((acc, v) => acc + v, 0);
  if (weightSum <= 0) {
    const fallback = new Array<number>(n).fill(0);
    fallback[0] = target;
    return fallback;
  }

  // Exact integer shortcut when input already sums to target
  if (
    Math.abs(weightSum - target) < 1e-12 &&
    clean.every((v) => Math.abs(v - Math.round(v)) < 1e-12)
  ) {
    return clean.map((v) => Math.round(v));
  }

  const floors = new Array<number>(n);
  const remainders: Array<{ index: number; rem: number }> = [];
  let floorSum = 0;

  for (let i = 0; i < n; i++) {
    const exact = (clean[i]! * target) / weightSum;
    const fl = Math.floor(exact);
    floors[i] = fl;
    floorSum += fl;
    remainders.push({ index: i, rem: exact - fl });
  }

  let deficit = target - floorSum;
  if (deficit > 0) {
    remainders.sort((a, b) => {
      if (Math.abs(b.rem - a.rem) > 1e-12) {
        return b.rem - a.rem;
      }
      return a.index - b.index;
    });
    for (let i = 0; i < deficit && i < n; i++) {
      const idx = remainders[i]!.index;
      floors[idx] = (floors[idx] ?? 0) + 1;
    }
  } else if (deficit < 0) {
    remainders.sort((a, b) => {
      if (Math.abs(a.rem - b.rem) > 1e-12) {
        return a.rem - b.rem;
      }
      return b.index - a.index;
    });
    for (let i = 0; i < n && deficit < 0; i++) {
      const idx = remainders[i]!.index;
      if ((floors[idx] ?? 0) > 0) {
        floors[idx] = floors[idx]! - 1;
        deficit += 1;
      }
    }
  }

  return floors;
}

// ---------------------------------------------------------------------------
// 1. Serfdom & Freedom Morale (RULES.md §3.7)
// ---------------------------------------------------------------------------

/**
 * Normalizes a partial serfdom count object into exact non-negative integers
 * summing to `Math.max(0, Math.round(targetTotal))`.
 * If input sum <= 0 and targetTotal > 0, assigns all families to `full_serf`.
 * Uses deterministic largest-remainder (Hamilton) apportionment with tie-breaking
 * by `SERFDOM_CATEGORIES` order.
 */
export function normalizeSerfdomCounts(
  counts: Partial<SerfdomCounts> | null | undefined,
  targetTotal: number,
): SerfdomCounts {
  const target = Number.isFinite(targetTotal) ? Math.max(0, Math.round(targetTotal)) : 0;
  if (target === 0) {
    return createZeroSerfdomCounts();
  }
  if (!counts) {
    return createDefaultSerfdomCounts(target);
  }

  const weights = SERFDOM_CATEGORIES.map((cat) => safeNonNeg(counts[cat]));
  const total = weights.reduce((acc, v) => acc + v, 0);
  if (total <= 0) {
    return createDefaultSerfdomCounts(target);
  }

  const apportioned = apportionHamilton(weights, target);
  return {
    full_serf: apportioned[0] ?? 0,
    two_thirds_serf: apportioned[1] ?? 0,
    one_third_serf: apportioned[2] ?? 0,
    freeholder: apportioned[3] ?? 0,
  };
}

/**
 * Converts arbitrary non-negative category shares/weights into deterministic
 * largest-remainder integer serfdom counts summing to `targetTotal`.
 */
export function serfdomCountsFromShares(
  shares: Partial<Record<SerfdomCategory, number>>,
  targetTotal: number,
): SerfdomCounts {
  return normalizeSerfdomCounts(shares, targetTotal);
}

/**
 * Component-wise addition of two serfdom count vectors (preserves fractional
 * precision for multiscale polygon area aggregation).
 */
export function addSerfdomCounts(a: SerfdomCounts, b: SerfdomCounts): SerfdomCounts {
  return {
    full_serf: normalizeZero(safeNonNeg(a.full_serf) + safeNonNeg(b.full_serf)),
    two_thirds_serf: normalizeZero(safeNonNeg(a.two_thirds_serf) + safeNonNeg(b.two_thirds_serf)),
    one_third_serf: normalizeZero(safeNonNeg(a.one_third_serf) + safeNonNeg(b.one_third_serf)),
    freeholder: normalizeZero(safeNonNeg(a.freeholder) + safeNonNeg(b.freeholder)),
  };
}

/**
 * Scales a serfdom count vector by a non-negative factor (preserves fractional
 * precision for multiscale polygon area aggregation).
 */
export function scaleSerfdomCounts(counts: SerfdomCounts, factor: number): SerfdomCounts {
  const f = safeNonNeg(factor);
  return {
    full_serf: normalizeZero(safeNonNeg(counts.full_serf) * f),
    two_thirds_serf: normalizeZero(safeNonNeg(counts.two_thirds_serf) * f),
    one_third_serf: normalizeZero(safeNonNeg(counts.one_third_serf) * f),
    freeholder: normalizeZero(safeNonNeg(counts.freeholder) * f),
  };
}

/**
 * Computes the C1028 family-weighted freedom average and domain morale modifier
 * (+0 below 1/3, +1 from 1/3 to below 2/3, +2 at or above 2/3; RULES.md §3.7).
 * Uses exact integer comparisons whenever counts are integers and a 1e-9 boundary
 * tolerance for fractional area-weighted counts. Never produces NaN on N = 0.
 */
export function computeFreedomMorale(counts: SerfdomCounts): FreedomMoraleBreakdown {
  const clean: SerfdomCounts = {
    full_serf: safeNonNeg(counts.full_serf),
    two_thirds_serf: safeNonNeg(counts.two_thirds_serf),
    one_third_serf: safeNonNeg(counts.one_third_serf),
    freeholder: safeNonNeg(counts.freeholder),
  };

  const N =
    clean.full_serf + clean.two_thirds_serf + clean.one_third_serf + clean.freeholder;

  if (N <= EPS) {
    return {
      totalFamilies: 0,
      counts: createZeroSerfdomCounts(),
      weightedNumerator: 0,
      weightedDenominator: 0,
      averageFreedom: null,
      moraleModifier: null,
      formulaSummary: 'N = 0 rural families -> freedom morale undefined',
    };
  }

  const W =
    clean.two_thirds_serf + 2 * clean.one_third_serf + 3 * clean.freeholder;
  const weightedDenominator = 3 * N;
  const averageFreedom = clamp(W / weightedDenominator, 0, 1);

  let moraleModifier: 0 | 1 | 2;
  if (Number.isInteger(W) && Number.isInteger(N)) {
    if (W < N) {
      moraleModifier = 0;
    } else if (W < 2 * N) {
      moraleModifier = 1;
    } else {
      moraleModifier = 2;
    }
  } else if (averageFreedom < 1 / 3 - EPS) {
    moraleModifier = 0;
  } else if (averageFreedom < 2 / 3 - EPS) {
    moraleModifier = 1;
  } else {
    moraleModifier = 2;
  }

  const pctStr = (averageFreedom * 100).toFixed(1);
  const formulaSummary = `F = ${formatCompactNumber(W)} / ${formatCompactNumber(weightedDenominator)} (${pctStr}%) -> +${moraleModifier} morale`;

  return {
    totalFamilies: N,
    counts: clean,
    weightedNumerator: W,
    weightedDenominator,
    averageFreedom,
    moraleModifier,
    formulaSummary,
  };
}

// ---------------------------------------------------------------------------
// 2. Church / Ecclesiastical Estates (RULES.md §3.7)
// ---------------------------------------------------------------------------

/**
 * Applies a configurable rounding mode while snapping values within 1e-9 of an
 * exact integer to prevent IEEE-754 boundary drift (e.g. 100 * 0.14 = 14.000000000000002).
 */
export function applyRoundingMode(value: number, mode: RoundingMode): number {
  if (!Number.isFinite(value)) return 0;
  const nearest = Math.round(value);
  if (Math.abs(value - nearest) < EPS) {
    return normalizeZero(nearest);
  }
  switch (mode) {
    case 'round':
      return normalizeZero(Math.round(value));
    case 'floor':
      return normalizeZero(Math.floor(value));
    case 'ceil':
      return normalizeZero(Math.ceil(value));
  }
}

/**
 * Resolves secular-lord vs. church-estate peasant splits and serfdom distributions
 * without double counting (RULES.md §3.7).
 */
export function resolveChurchSplit(
  profile: RuralDemographicProfile,
  roundingMode: RoundingMode = 'round',
): ChurchSplitResult {
  const ruralFamilies = Number.isFinite(profile.ruralFamilies)
    ? Math.max(0, Math.round(profile.ruralFamilies))
    : 0;

  let churchFamilies: number;
  if (profile.churchMode === 'families') {
    const rawChurch = Number.isFinite(profile.churchFamilies)
      ? Math.round(profile.churchFamilies)
      : 0;
    churchFamilies = clamp(rawChurch, 0, ruralFamilies);
  } else {
    const sharePct = clamp(profile.churchSharePct, 0, 100);
    const rawChurch = applyRoundingMode((ruralFamilies * sharePct) / 100, roundingMode);
    churchFamilies = clamp(rawChurch, 0, ruralFamilies);
  }

  const secularFamilies = ruralFamilies - churchFamilies;
  const effectiveChurchSharePct =
    ruralFamilies > 0 ? (churchFamilies / ruralFamilies) * 100 : 0;

  const secularSerfdom = normalizeSerfdomCounts(profile.secularSerfdom, secularFamilies);
  const churchSerfdom = normalizeSerfdomCounts(profile.churchSerfdom, churchFamilies);
  const pooledSerfdom = addSerfdomCounts(secularSerfdom, churchSerfdom);

  const effectiveSecularTaxSerfdom: SerfdomCounts = {
    full_serf: secularSerfdom.full_serf,
    two_thirds_serf: secularSerfdom.two_thirds_serf,
    one_third_serf: secularSerfdom.one_third_serf,
    freeholder: secularSerfdom.freeholder + churchFamilies,
  };

  return {
    ruralFamilies,
    churchFamilies,
    secularFamilies,
    effectiveChurchSharePct,
    secularSerfdom,
    churchSerfdom,
    pooledSerfdom,
    secularRevenueView: {
      secularLordSerfdom: secularSerfdom,
      churchAsSecularFreeholders: churchFamilies,
      effectiveSecularTaxSerfdom,
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Races / Ancestry Composition (RULES.md §3.6)
// ---------------------------------------------------------------------------

function slugifyRaceId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Normalizes a partial racial composition: clamps negatives/NaNs, cleans & dedupes
 * `other` entries by lowercase id (filtering 0% entries), and scales to exact sum === 100
 * (defaulting to 100% Human when total <= 0).
 */
export function normalizeRaceComposition(
  comp: Partial<RaceComposition> | null | undefined,
): RaceComposition {
  if (!comp) {
    return createDefaultRaceComposition();
  }

  let humans = safeNonNeg(comp.humans);
  let elves = safeNonNeg(comp.elves);
  let dwarves = safeNonNeg(comp.dwarves);
  let halflings = safeNonNeg(comp.halflings);

  const otherMap = new Map<string, CustomRaceShare>();
  if (Array.isArray(comp.other)) {
    for (const item of comp.other) {
      if (!item) continue;
      const pct = safeNonNeg(item.pct);
      if (pct <= EPS) continue;
      const rawId = typeof item.id === 'string' ? item.id.trim().toLowerCase() : '';
      const rawLabel = typeof item.label === 'string' ? item.label.trim() : '';
      const id = rawId || slugifyRaceId(rawLabel);
      if (!id) continue;
      const label = rawLabel || id;

      const existing = otherMap.get(id);
      if (existing) {
        existing.pct += pct;
        if (!existing.label && label) existing.label = label;
      } else {
        otherMap.set(id, { id, label, pct });
      }
    }
  }

  const otherList = Array.from(otherMap.values()).filter((o) => o.pct > EPS);
  const otherSum = otherList.reduce((acc, o) => acc + o.pct, 0);
  const total = humans + elves + dwarves + halflings + otherSum;

  if (total <= EPS) {
    return createDefaultRaceComposition();
  }

  const scale = 100 / total;
  humans *= scale;
  elves *= scale;
  dwarves *= scale;
  halflings *= scale;
  const scaledOther: CustomRaceShare[] = otherList
    .map((o) => ({ id: o.id, label: o.label, pct: o.pct * scale }))
    .filter((o) => o.pct > EPS);

  // Enforce exact sum === 100 by correcting floating-point dust on the largest share
  const currentSum =
    humans + elves + dwarves + halflings + scaledOther.reduce((acc, o) => acc + o.pct, 0);
  const diff = 100 - currentSum;
  if (diff !== 0) {
    const candidates: Array<{ value: number; apply: (delta: number) => void }> = [
      { value: humans, apply: (d) => { humans = Math.max(0, humans + d); } },
      { value: elves, apply: (d) => { elves = Math.max(0, elves + d); } },
      { value: dwarves, apply: (d) => { dwarves = Math.max(0, dwarves + d); } },
      { value: halflings, apply: (d) => { halflings = Math.max(0, halflings + d); } },
      ...scaledOther.map((o) => ({
        value: o.pct,
        apply: (d: number) => { o.pct = Math.max(0, o.pct + d); },
      })),
    ];
    let best = candidates[0]!;
    for (let i = 1; i < candidates.length; i++) {
      const cand = candidates[i]!;
      if (cand.value > best.value) {
        best = cand;
      }
    }
    best.apply(diff);
  }

  const result: RaceComposition = {
    humans: normalizeZero(humans),
    elves: normalizeZero(elves),
    dwarves: normalizeZero(dwarves),
    halflings: normalizeZero(halflings),
  };
  if (scaledOther.length > 0) {
    result.other = scaledOther;
  }
  return result;
}

/**
 * Merges multiple racial compositions weighted by positive weights (e.g. family counts).
 * Defaults to 100% Human if total positive weight is 0.
 */
export function mergeWeightedRaceCompositions(
  entries: ReadonlyArray<{ weight: number; composition: RaceComposition | null | undefined }>,
): RaceComposition {
  let humans = 0;
  let elves = 0;
  let dwarves = 0;
  let halflings = 0;
  let totalWeight = 0;
  const otherMap = new Map<string, CustomRaceShare>();

  for (const entry of entries) {
    const w = safeNonNeg(entry.weight);
    if (w <= EPS) continue;
    const norm = normalizeRaceComposition(entry.composition);
    totalWeight += w;
    humans += w * norm.humans;
    elves += w * norm.elves;
    dwarves += w * norm.dwarves;
    halflings += w * norm.halflings;
    if (norm.other) {
      for (const o of norm.other) {
        const key = o.id.toLowerCase();
        const existing = otherMap.get(key);
        if (existing) {
          existing.pct += w * o.pct;
        } else {
          otherMap.set(key, { id: key, label: o.label, pct: w * o.pct });
        }
      }
    }
  }

  if (totalWeight <= EPS) {
    return createDefaultRaceComposition();
  }

  return normalizeRaceComposition({
    humans,
    elves,
    dwarves,
    halflings,
    other: Array.from(otherMap.values()),
  });
}

/**
 * Converts a racial percentage composition into deterministic integer family counts
 * summing to `totalFamilies` via Hamilton largest-remainder apportionment.
 */
export function raceCountsFromComposition(
  comp: RaceComposition | null | undefined,
  totalFamilies: number,
): {
  humans: number;
  elves: number;
  dwarves: number;
  halflings: number;
  other: Array<{ id: string; label: string; count: number }>;
} {
  const target = Number.isFinite(totalFamilies) ? Math.max(0, Math.round(totalFamilies)) : 0;
  const norm = normalizeRaceComposition(comp);
  const otherMeta = norm.other ?? [];

  if (target === 0) {
    return {
      humans: 0,
      elves: 0,
      dwarves: 0,
      halflings: 0,
      other: otherMeta.map((o) => ({ id: o.id, label: o.label, count: 0 })),
    };
  }

  const weights = [
    norm.humans,
    norm.elves,
    norm.dwarves,
    norm.halflings,
    ...otherMeta.map((o) => o.pct),
  ];
  const counts = apportionHamilton(weights, target);

  return {
    humans: counts[0] ?? 0,
    elves: counts[1] ?? 0,
    dwarves: counts[2] ?? 0,
    halflings: counts[3] ?? 0,
    other: otherMeta.map((o, idx) => ({
      id: o.id,
      label: o.label,
      count: counts[4 + idx] ?? 0,
    })),
  };
}

/**
 * Converts racial family counts into a normalized `RaceComposition` summing to 100%.
 */
export function raceCompositionFromCounts(counts: {
  humans: number;
  elves: number;
  dwarves: number;
  halflings: number;
  other?: Array<{ id: string; label: string; count: number }>;
}): RaceComposition {
  return normalizeRaceComposition({
    humans: counts.humans,
    elves: counts.elves,
    dwarves: counts.dwarves,
    halflings: counts.halflings,
    other: counts.other?.map((o) => ({
      id: o.id,
      label: o.label,
      pct: o.count,
    })),
  });
}

/**
 * Returns the total non-human percentage share in [0, 100].
 */
export function getNonHumanSharePct(comp: RaceComposition | null | undefined): number {
  const norm = normalizeRaceComposition(comp);
  const nonHuman = 100 - norm.humans;
  return nonHuman <= EPS ? 0 : clamp(nonHuman, 0, 100);
}

/**
 * Formats a concise human-readable racial mix summary (e.g. "100% Humans",
 * "80% Humans, 20% Elves").
 */
export function formatRaceMixShort(comp: RaceComposition | null | undefined): string {
  const norm = normalizeRaceComposition(comp);
  if (isDefaultHumanRaceComposition(norm)) {
    return '100% Humans';
  }

  const items: Array<{ label: string; pct: number; order: number }> = [];
  CORE_RACE_CATALOG.forEach((meta, idx) => {
    const pct = norm[meta.id];
    if (pct >= 0.05) {
      items.push({ label: meta.label, pct, order: idx });
    }
  });
  (norm.other ?? []).forEach((o, idx) => {
    if (o.pct >= 0.05) {
      items.push({ label: o.label, pct: o.pct, order: CORE_RACE_CATALOG.length + idx });
    }
  });

  if (items.length === 0) {
    return '100% Humans';
  }

  items.sort((a, b) => {
    if (Math.abs(b.pct - a.pct) > 1e-6) {
      return b.pct - a.pct;
    }
    return a.order - b.order;
  });

  return items
    .map((item) => {
      const pctText =
        Math.abs(item.pct - Math.round(item.pct)) < 0.05
          ? `${Math.round(item.pct)}%`
          : `${item.pct.toFixed(1)}%`;
      return `${pctText} ${item.label}`;
    })
    .join(', ');
}

// ---------------------------------------------------------------------------
// 4. Half-Hex Split, Merge & Profile Resize Helpers
// ---------------------------------------------------------------------------

/**
 * Splits integer serfdom counts summing to `total` into two integer vectors
 * summing to `targetA` and `total - targetA`, such that `a[cat] + b[cat] === totalCounts[cat]`
 * for every category with zero loss or duplication.
 */
function splitSerfdomCountsExact(
  totalCounts: SerfdomCounts,
  targetA: number,
): { a: SerfdomCounts; b: SerfdomCounts } {
  const clean = SERFDOM_CATEGORIES.map((cat) => Math.max(0, Math.round(safeNonNeg(totalCounts[cat]))));
  const total = clean.reduce((acc, v) => acc + v, 0);
  const clampedA = clamp(Math.round(targetA), 0, total);

  if (total === 0) {
    return { a: createZeroSerfdomCounts(), b: createZeroSerfdomCounts() };
  }

  const aArr = apportionHamilton(clean, clampedA);
  const bArr = clean.map((v, idx) => v - (aArr[idx] ?? 0));

  return {
    a: {
      full_serf: aArr[0] ?? 0,
      two_thirds_serf: aArr[1] ?? 0,
      one_third_serf: aArr[2] ?? 0,
      freeholder: aArr[3] ?? 0,
    },
    b: {
      full_serf: bArr[0] ?? 0,
      two_thirds_serf: bArr[1] ?? 0,
      one_third_serf: bArr[2] ?? 0,
      freeholder: bArr[3] ?? 0,
    },
  };
}

/**
 * Splits a whole-hex rural demographic profile cleanly into `negative` and `positive`
 * halves along `axis` with ZERO loss or duplication across rural families, church
 * families, secular serfdom, and church serfdom.
 */
export function splitWholeDemographicsToHalves(
  whole: RuralDemographicProfile,
  axis: HexSplitAxis,
  roundingMode: RoundingMode = 'round',
): HalfHexDemographicsOverride {
  const split = resolveChurchSplit(whole, roundingMode);
  const wholeRural = split.ruralFamilies;
  const wholeChurch = split.churchFamilies;

  const negRural = Math.ceil(wholeRural / 2);
  const posRural = wholeRural - negRural;

  const negChurch = clamp(Math.ceil(wholeChurch / 2), 0, negRural);
  const posChurch = wholeChurch - negChurch;

  const negSecular = negRural - negChurch;
  const { a: negSecularSerfdom, b: posSecularSerfdom } = splitSerfdomCountsExact(
    split.secularSerfdom,
    negSecular,
  );
  const { a: negChurchSerfdom, b: posChurchSerfdom } = splitSerfdomCountsExact(
    split.churchSerfdom,
    negChurch,
  );

  const raceNorm = normalizeRaceComposition(whole.raceComposition);
  const cloneRace = (): RaceComposition => ({
    ...raceNorm,
    ...(raceNorm.other ? { other: raceNorm.other.map((o) => ({ ...o })) } : {}),
  });

  // Preserve exact integer church counts across any rounding mode when churchFamilies > 0
  const halfChurchMode = wholeChurch > 0 ? 'families' : whole.churchMode;

  const negative: RuralDemographicProfile = {
    ruralFamilies: negRural,
    churchMode: halfChurchMode,
    churchSharePct: negRural > 0 ? (negChurch / negRural) * 100 : 0,
    churchFamilies: negChurch,
    secularSerfdom: negSecularSerfdom,
    churchSerfdom: negChurchSerfdom,
    raceComposition: cloneRace(),
    ...(whole.pinnedInDomainBrush ? { pinnedInDomainBrush: true } : {}),
  };

  const positive: RuralDemographicProfile = {
    ruralFamilies: posRural,
    churchMode: halfChurchMode,
    churchSharePct: posRural > 0 ? (posChurch / posRural) * 100 : 0,
    churchFamilies: posChurch,
    secularSerfdom: posSecularSerfdom,
    churchSerfdom: posChurchSerfdom,
    raceComposition: cloneRace(),
    ...(whole.pinnedInDomainBrush ? { pinnedInDomainBrush: true } : {}),
  };

  return { axis, negative, positive };
}

/**
 * Losslessly coalesces two customized half-hex profiles back into a single
 * whole-hex rural demographic profile.
 */
export function mergeHalfDemographicsIntoWhole(
  halfOverrides: HalfHexDemographicsOverride,
  roundingMode: RoundingMode = 'round',
): RuralDemographicProfile {
  const negSplit = resolveChurchSplit(halfOverrides.negative, roundingMode);
  const posSplit = resolveChurchSplit(halfOverrides.positive, roundingMode);

  const ruralFamilies = negSplit.ruralFamilies + posSplit.ruralFamilies;
  const churchFamilies = negSplit.churchFamilies + posSplit.churchFamilies;
  const secularSerfdom = addSerfdomCounts(negSplit.secularSerfdom, posSplit.secularSerfdom);
  const churchSerfdom = addSerfdomCounts(negSplit.churchSerfdom, posSplit.churchSerfdom);

  const raceComposition =
    ruralFamilies > 0
      ? mergeWeightedRaceCompositions([
          { weight: negSplit.ruralFamilies, composition: halfOverrides.negative.raceComposition },
          { weight: posSplit.ruralFamilies, composition: halfOverrides.positive.raceComposition },
        ])
      : mergeWeightedRaceCompositions([
          { weight: 1, composition: halfOverrides.negative.raceComposition },
          { weight: 1, composition: halfOverrides.positive.raceComposition },
        ]);

  const churchSharePct = ruralFamilies > 0 ? (churchFamilies / ruralFamilies) * 100 : 0;
  const bothPinned =
    Boolean(halfOverrides.negative.pinnedInDomainBrush) &&
    Boolean(halfOverrides.positive.pinnedInDomainBrush);

  return {
    ruralFamilies,
    churchMode: churchFamilies > 0 ? 'families' : 'percent',
    churchSharePct,
    churchFamilies,
    secularSerfdom,
    churchSerfdom,
    raceComposition,
    ...(bothPinned ? { pinnedInDomainBrush: true } : {}),
  };
}

/**
 * Resizes a rural profile's `ruralFamilies`, updating/clamping `churchFamilies`
 * and proportionally normalizing `secularSerfdom` and `churchSerfdom`.
 */
export function updateProfileRuralFamilies(
  profile: RuralDemographicProfile,
  nextRuralFamilies: number,
  roundingMode: RoundingMode = 'round',
): RuralDemographicProfile {
  const nextRural = Number.isFinite(nextRuralFamilies)
    ? Math.max(0, Math.round(nextRuralFamilies))
    : 0;

  let nextChurch: number;
  let nextChurchSharePct: number;

  if (profile.churchMode === 'families') {
    const rawChurch = Number.isFinite(profile.churchFamilies)
      ? Math.max(0, Math.round(profile.churchFamilies))
      : 0;
    nextChurch = clamp(rawChurch, 0, nextRural);
    nextChurchSharePct = nextRural > 0 ? (nextChurch / nextRural) * 100 : 0;
  } else {
    nextChurchSharePct = clamp(profile.churchSharePct, 0, 100);
    nextChurch = clamp(
      applyRoundingMode((nextRural * nextChurchSharePct) / 100, roundingMode),
      0,
      nextRural,
    );
  }

  const nextSecular = nextRural - nextChurch;
  const secularSerfdom = normalizeSerfdomCounts(profile.secularSerfdom, nextSecular);
  const churchSerfdom = normalizeSerfdomCounts(profile.churchSerfdom, nextChurch);

  return {
    ...profile,
    ruralFamilies: nextRural,
    churchFamilies: nextChurch,
    churchSharePct: nextChurchSharePct,
    secularSerfdom,
    churchSerfdom,
    raceComposition: normalizeRaceComposition(profile.raceComposition),
  };
}

function withExplicitOverrideFlag(
  demo: HexDemographics,
  explicitOverride?: boolean,
): HexDemographics {
  if (explicitOverride || demo.explicitOverride) {
    return { ...demo, explicitOverride: true };
  }
  return demo;
}

/**
 * Materializes a concrete integer `HexDemographics` seeded from an effective
 * (direct or inherited) `HexDemographicsInspection`.
 */
export function buildSeedHexDemographicsFromInspection(
  inspection: HexDemographicsInspection,
  options?: { explicitOverride?: boolean },
): HexDemographics {
  const inheritedRuralInt = Math.max(0, Math.round(inspection.totalRuralFamilies));
  const inheritedChurchInt = Math.min(
    inheritedRuralInt,
    Math.max(0, Math.round(inspection.churchSplit.churchFamilies)),
  );
  const inheritedSecularInt = Math.max(0, inheritedRuralInt - inheritedChurchInt);
  return {
    whole: {
      ruralFamilies: inheritedRuralInt,
      churchMode: 'percent',
      churchSharePct: Math.round(inspection.churchSplit.effectiveChurchSharePct * 10) / 10,
      churchFamilies: inheritedChurchInt,
      secularSerfdom: normalizeSerfdomCounts(
        inspection.churchSplit.secularSerfdom,
        inheritedSecularInt,
      ),
      churchSerfdom: normalizeSerfdomCounts(
        inspection.churchSplit.churchSerfdom,
        inheritedChurchInt,
      ),
      raceComposition: normalizeRaceComposition(inspection.raceComposition),
    },
    halfOverrides: null,
    classificationOverride: null,
    minerFamilies: 0,
    maxRuralFamiliesOverride: null,
    ...(options?.explicitOverride ? { explicitOverride: true } : {}),
  };
}

/**
 * Returns a hex's direct demographic record if present, or seeds one from its
 * effective (inherited) demographics so composition-only edits (church share,
 * serfdom, race) preserve inherited population rather than resetting to 0.
 * On fine layers (`3-mi` / `1-mi`), marks `explicitOverride: true` so explicit
 * zero-family overrides remain distinct from "inherit from coarser layer".
 */
export function resolveOrSeedHexDemographics(
  directDemo: HexDemographics | null | undefined,
  inspection: HexDemographicsInspection,
  resolution: HexResolutionMiles,
): HexDemographics {
  const explicitOverride = resolution < 6;
  if (directDemo) {
    return withExplicitOverrideFlag(directDemo, explicitOverride);
  }
  return buildSeedHexDemographicsFromInspection(inspection, { explicitOverride });
}

/**
 * Sets whole-hex rural families on a demographic record, preserving church
 * share, serfdom ratios, and racial mix, and clearing any per-half override.
 */
export function applyRuralFamiliesToDemographics(
  current: HexDemographics,
  count: number,
  roundingMode: RoundingMode = 'round',
  options?: { explicitOverride?: boolean },
): HexDemographics {
  const n = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  const nextWhole = updateProfileRuralFamilies(current.whole, n, roundingMode);
  return withExplicitOverrideFlag(
    {
      ...current,
      whole: nextWhole,
      halfOverrides: null,
    },
    options?.explicitOverride,
  );
}

/**
 * Applies a profile transformation (church share, serfdom shares, or racial
 * mix) to whole-hex demographics or both customized halves, preserving family
 * counts and explicit fine-hex override status.
 */
export function applyRuralProfileTransformToDemographics(
  current: HexDemographics,
  transform: (profile: RuralDemographicProfile) => RuralDemographicProfile,
  roundingMode: RoundingMode = 'round',
  options?: { explicitOverride?: boolean },
): HexDemographics {
  if (current.halfOverrides) {
    const nextHalfOverrides = {
      axis: current.halfOverrides.axis,
      negative: transform(current.halfOverrides.negative),
      positive: transform(current.halfOverrides.positive),
    };
    return withExplicitOverrideFlag(
      {
        ...current,
        halfOverrides: nextHalfOverrides,
        whole: mergeHalfDemographicsIntoWhole(nextHalfOverrides, roundingMode),
      },
      options?.explicitOverride,
    );
  }
  return withExplicitOverrideFlag(
    {
      ...current,
      whole: transform(current.whole),
    },
    options?.explicitOverride,
  );
}

// ---------------------------------------------------------------------------
// 5. Carrying Capacity & Littoral Bonus (RULES.md §3.4–3.5; RR p. 340)
// ---------------------------------------------------------------------------

const AXIAL_DIRECTIONS: readonly AxialCoord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
] as const;

export function getAxialNeighbors(coord: AxialCoord): AxialCoord[] {
  const q = normalizeZero(coord.q);
  const r = normalizeZero(coord.r);
  return AXIAL_DIRECTIONS.map((d) => ({
    q: normalizeZero(q + d.q),
    r: normalizeZero(r + d.r),
  }));
}

/**
 * Counts how many of the 6 immediate axial neighbor hexes at `resolution`
 * resolve to `terrain === 'water'` (for RR p. 340 littoral growth-limit bonus).
 */
export function countAdjacentFishableWaterHexes(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): number {
  let count = 0;
  for (const neighbor of getAxialNeighbors(coord)) {
    const resolved = resolveOverlayRecordFast(
      neighbor,
      resolution,
      hexLayers,
      baseConfig,
      calibration,
    );
    if (resolved?.record.terrain === 'water') {
      count += 1;
    }
  }
  return count;
}

interface DomainCapSpec {
  classification: DomainClassification;
  isBarbarian: boolean;
  baseCapPer6Mi: number;
  label: string;
}

/**
 * Resolves a domain's effective territory classification and 6-mile base carrying capacity.
 * Barbarian Clanholds are always Outlands and capped at 125 peasant families per 6-mile hex
 * (RR p. 353, configurable via `rules.barbarianMaxFamiliesPer6Mi`).
 */
function getDomainCapSpec(
  domain: DomainRecord,
  rules: DemographicRulesConfig,
): DomainCapSpec {
  const classification = getEffectiveDomainClassification(domain);
  const isBarbarian = getEffectiveDomainType(domain) === 'barbarian';
  const baseCapPer6Mi = isBarbarian
    ? safeNonNeg(getBarbarianMaxFamiliesPer6Mi(rules))
    : safeNonNeg(rules.growthLimitsPer6Mi[classification]);
  const label = isBarbarian ? 'barbarian · outlands' : classification;
  return { classification, isBarbarian, baseCapPer6Mi, label };
}

/**
 * Computes inspectable agricultural carrying capacity (maximum rural families)
 * for a single hex at 6-mi, 3-mi, or 1-mi resolution.
 */
export function computeHexCarryingCapacity(params: {
  coord: AxialCoord;
  resolution: HexResolutionMiles;
  hexRecord: HexRecord;
  hexLayers: MultiscaleHexLayers;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  rules: DemographicRulesConfig;
  mines?: readonly MineRecord[];
  miningRules?: MiningRulesConfig;
}): HexCapBreakdown {
  const {
    coord,
    resolution,
    hexRecord,
    hexLayers,
    domains,
    territories,
    baseConfig,
    calibration,
    rules,
    mines = [],
    miningRules = DEFAULT_MINING_RULES,
  } = params;

  const q = normalizeZero(coord.q);
  const r = normalizeZero(coord.r);
  const domainById = getDomainMapCached(domains);

  let classification: DomainClassification;
  let classificationLabel: string;
  let classificationSource: 'hex_override' | 'domain' | 'civilized_default';
  let isBarbarianCap = false;
  let baseCapPer6Mi: number;

  if (hexRecord.demographics?.classificationOverride != null) {
    classification = hexRecord.demographics.classificationOverride;
    classificationLabel = classification;
    classificationSource = 'hex_override';
    baseCapPer6Mi = safeNonNeg(rules.growthLimitsPer6Mi[classification]);
  } else {
    const directPieces = getDirectTerritoriesInHex({ q, r }, resolution, territories).filter(
      (p) => domainById.has(p.domainId),
    );

    if (directPieces.length >= 2) {
      // Sort deterministically: negative side first
      const sorted = directPieces.slice().sort((a, b) => {
        const aSide = a.part.kind === 'half' ? (a.part.side === 'negative' ? 0 : 1) : 2;
        const bSide = b.part.kind === 'half' ? (b.part.side === 'negative' ? 0 : 1) : 2;
        if (aSide !== bSide) return aSide - bSide;
        return a.id.localeCompare(b.id);
      });
      const specA = getDomainCapSpec(domainById.get(sorted[0]!.domainId)!, rules);
      const specB = getDomainCapSpec(domainById.get(sorted[1]!.domainId)!, rules);
      classification = specA.classification;
      classificationLabel =
        specA.label === specB.label
          ? specA.label
          : `${specA.label}/${specB.label} split`;
      classificationSource = 'domain';
      isBarbarianCap = specA.isBarbarian || specB.isBarbarian;
      baseCapPer6Mi = (specA.baseCapPer6Mi + specB.baseCapPer6Mi) / 2;
    } else if (directPieces.length === 1) {
      const onlyPiece = directPieces[0]!;
      const dom = domainById.get(onlyPiece.domainId)!;
      const spec = getDomainCapSpec(dom, rules);
      classification = spec.classification;
      classificationLabel = spec.label;
      classificationSource = 'domain';
      isBarbarianCap = spec.isBarbarian;
      if (onlyPiece.part.kind === 'half') {
        const capClaimed = spec.baseCapPer6Mi;
        const defaultCompClass: DomainClassification = hexRecord.civilized
          ? 'civilized'
          : 'outlands';
        let compLabel: string = defaultCompClass;
        let capComp = safeNonNeg(rules.growthLimitsPer6Mi[defaultCompClass]);
        if (resolution < 6 && territories.length > 0) {
          const coarserTerritories = territories.filter((p) => p.resolution > resolution);
          if (coarserTerritories.length > 0) {
            const cfg = gridConfigForResolution(baseConfig, resolution);
            const fullVerts = getHexVertices({ q, r }, cfg, calibration);
            const center = hexToImagePoint({ q, r }, cfg, calibration);
            const oppositeSide: HexHalfSide =
              onlyPiece.part.side === 'negative' ? 'positive' : 'negative';
            const compPoly = getHexPartPolygon(fullVerts, center, {
              kind: 'half',
              axis: onlyPiece.part.axis,
              side: oppositeSide,
            });
            if (compPoly.length >= 3) {
              let cx = 0;
              let cy = 0;
              for (const pt of compPoly) {
                cx += pt.x;
                cy += pt.y;
              }
              const hit = findDirectDomainAtPoint(
                { x: cx / compPoly.length, y: cy / compPoly.length },
                coarserTerritories,
                baseConfig,
                calibration,
              );
              const compDom = hit ? domainById.get(hit.domainId) : undefined;
              if (compDom) {
                const compSpec = getDomainCapSpec(compDom, rules);
                compLabel = compSpec.label;
                capComp = compSpec.baseCapPer6Mi;
                if (compSpec.isBarbarian) isBarbarianCap = true;
              }
            }
          }
        }
        if (compLabel !== spec.label) {
          classificationLabel = `${spec.label}/${compLabel} split`;
        }
        baseCapPer6Mi = (capClaimed + capComp) / 2;
      } else {
        baseCapPer6Mi = spec.baseCapPer6Mi;
      }
    } else {
      // For finer resolutions without a direct piece, check coarser enclosing domain
      let enclosingDomain: DomainRecord | null = null;
      if (resolution < 6 && territories.length > 0) {
        const coarserTerritories = territories.filter((p) => p.resolution > resolution);
        if (coarserTerritories.length > 0) {
          const cfg = gridConfigForResolution(baseConfig, resolution);
          const center = hexToImagePoint({ q, r }, cfg, calibration);
          const hit = findDirectDomainAtPoint(center, coarserTerritories, baseConfig, calibration);
          if (hit) {
            enclosingDomain = domainById.get(hit.domainId) ?? null;
          }
        }
      }

      if (enclosingDomain) {
        const spec = getDomainCapSpec(enclosingDomain, rules);
        classification = spec.classification;
        classificationLabel = spec.label;
        classificationSource = 'domain';
        isBarbarianCap = spec.isBarbarian;
        baseCapPer6Mi = spec.baseCapPer6Mi;
      } else {
        classification = hexRecord.civilized ? 'civilized' : 'outlands';
        classificationLabel = classification;
        classificationSource = 'civilized_default';
        baseCapPer6Mi = safeNonNeg(rules.growthLimitsPer6Mi[classification]);
      }
    }
  }

  const areaScaleFactor = (resolution / 6) ** 2;
  const isWaterHex = hexRecord.terrain === 'water';
  const adjacentWaterHexCount = isWaterHex
    ? 0
    : countAdjacentFishableWaterHexes(
        { q, r },
        resolution,
        hexLayers,
        baseConfig,
        calibration,
      );
  const littoralBonusHexUnits =
    !isWaterHex && rules.enableLittoralWaterBonus ? adjacentWaterHexCount : 0;

  const hasRiver = Boolean(hexRecord.hasRiver);
  const riverMultiplier = hasRiver
    ? Math.max(0, Number.isFinite(rules.majorRiverCapMultiplier) ? rules.majorRiverCapMultiplier : 1)
    : 1;

  const legacyHexMiners = safeNonNeg(hexRecord.demographics?.minerFamilies);
  const mineRecordAgSlots =
    mines.length > 0
      ? getMinesInHex(mines, { q, r }, baseConfig, resolution, calibration).reduce(
          (sum, m) => sum + getMineAgCapSlotsDeducted(m, miningRules),
          0,
        )
      : 0;
  const minerFamiliesDeducted = normalizeZero(legacyHexMiners + mineRecordAgSlots);

  const computedMaxRuralFamilies = isWaterHex
    ? 0
    : roundToTwo(
        Math.max(
          0,
          baseCapPer6Mi *
            areaScaleFactor *
            (1 + littoralBonusHexUnits) *
            riverMultiplier -
            minerFamiliesDeducted,
        ),
      );

  const rawOverride = hexRecord.demographics?.maxRuralFamiliesOverride;
  const isOverridden =
    rawOverride !== null && rawOverride !== undefined && Number.isFinite(rawOverride);
  const effectiveMaxRuralFamilies = isOverridden
    ? roundToTwo(Math.max(0, rawOverride))
    : computedMaxRuralFamilies;

  const parts: string[] = [];
  if (isWaterHex) {
    parts.push('Water hex -> 0 computed cap');
  } else {
    parts.push(`${formatCompactNumber(baseCapPer6Mi)} (${classificationLabel})`);
    if (resolution !== 6) {
      parts.push(`× 1/${Math.round(1 / areaScaleFactor)} (${resolution}-mi)`);
    }
    if (littoralBonusHexUnits > 0) {
      parts.push(`× ${1 + littoralBonusHexUnits} (+${littoralBonusHexUnits} littoral)`);
    }
    if (hasRiver && Math.abs(riverMultiplier - 1) > EPS) {
      parts.push(`× ${formatCompactNumber(riverMultiplier)} (river)`);
    }
    if (minerFamiliesDeducted > 0) {
      parts.push(`− ${formatCompactNumber(minerFamiliesDeducted)} miners`);
    }
    parts.push(`= ${formatCompactNumber(computedMaxRuralFamilies)}`);
  }
  if (isOverridden) {
    parts.push(`[GM override: ${formatCompactNumber(effectiveMaxRuralFamilies)}]`);
  }

  return {
    classification,
    classificationSource,
    ...(isBarbarianCap ? { isBarbarianCap: true } : {}),
    baseCapPer6Mi,
    areaScaleFactor,
    isWaterHex,
    adjacentWaterHexCount,
    littoralBonusHexUnits,
    hasRiver,
    riverMultiplier,
    minerFamiliesDeducted,
    computedMaxRuralFamilies,
    effectiveMaxRuralFamilies,
    isOverridden,
    formulaSummary: parts.join(' '),
  };
}

// ---------------------------------------------------------------------------
// 6. Internal Spatial Partition & Exact Inclusion-Exclusion Helpers
// ---------------------------------------------------------------------------

export interface PolyEntry {
  polygon: Point[];
  box: BoundingBox;
  areaPx2: number;
}

export interface DemographicAtom extends PolyEntry {
  resolution: HexResolutionMiles;
  cellKey: string;
  ruralFamilies: number;
  minerFamilies: number;
  churchFamilies: number;
  secularFamilies: number;
  secularSerfdom: SerfdomCounts;
  churchSerfdom: SerfdomCounts;
  pooledSerfdom: SerfdomCounts;
  raceComposition: RaceComposition;
}

interface CapacityAtom extends PolyEntry {
  resolution: HexResolutionMiles;
  cellKey: string;
  carryingCapacity: number;
  isWaterHex: boolean;
  hasMaxOverride: boolean;
  /** True when created solely from a fine terrain/river/civilized edit with no direct territory or demographics. */
  isTerrainOnlyOverride?: boolean;
}

export interface ActiveMineCapSlot {
  x: number;
  y: number;
  agSlots: number;
}

/** Precomputes positive agricultural carrying-capacity deductions for all coordinate-anchored mines. */
export function buildActiveMineCapSlots(
  mines: readonly MineRecord[],
  miningRules: MiningRulesConfig = DEFAULT_MINING_RULES,
): ActiveMineCapSlot[] {
  const out: ActiveMineCapSlot[] = [];
  for (const mine of mines) {
    const agSlots = getMineAgCapSlotsDeducted(mine, miningRules);
    if (agSlots > EPS && Number.isFinite(mine.x) && Number.isFinite(mine.y)) {
      out.push({ x: mine.x, y: mine.y, agSlots });
    }
  }
  return out;
}

function pointInsideAnyPoly(point: Point, polys: readonly PolyEntry[]): boolean {
  for (const p of polys) {
    if (
      point.x < p.box.minX - 1e-6 ||
      point.x > p.box.maxX + 1e-6 ||
      point.y < p.box.minY - 1e-6 ||
      point.y > p.box.maxY + 1e-6
    ) {
      continue;
    }
    if (isPointInConvexPolygon(point, p.polygon)) {
      return true;
    }
  }
  return false;
}

/**
 * Sums and marks as consumed every unconsumed mine falling inside `subject`
 * and outside all finer carving polygons (`carve3` / `carve1`).
 */
export function consumeMinesInUncarvedPoly(
  subject: PolyEntry,
  carve3: readonly PolyEntry[],
  carve1: readonly PolyEntry[],
  activeMines: readonly ActiveMineCapSlot[],
  consumed: Set<number>,
): number {
  let sum = 0;
  for (let i = 0; i < activeMines.length; i++) {
    if (consumed.has(i)) continue;
    const m = activeMines[i]!;
    if (
      m.x < subject.box.minX - 1e-6 ||
      m.x > subject.box.maxX + 1e-6 ||
      m.y < subject.box.minY - 1e-6 ||
      m.y > subject.box.maxY + 1e-6
    ) {
      continue;
    }
    if (!isPointInConvexPolygon(m, subject.polygon)) continue;
    if (carve3.length > 0 && pointInsideAnyPoly(m, carve3)) continue;
    if (carve1.length > 0 && pointInsideAnyPoly(m, carve1)) continue;
    consumed.add(i);
    sum += m.agSlots;
  }
  return sum;
}

export interface TerritoryPolyEntry extends PolyEntry {
  piece: DomainTerritoryPiece;
}

export function makePolyEntry(polygon: Point[]): PolyEntry | null {
  if (polygon.length < 3) return null;
  const areaPx2 = polygonArea(polygon);
  if (areaPx2 <= AREA_EPS) return null;
  return {
    polygon,
    box: polygonBoundingBox(polygon),
    areaPx2,
  };
}

/**
 * Computes Area(subject \ (U(carve3) ∪ U(carve1))) where polygons inside `carve3`
 * are mutually disjoint and polygons inside `carve1` are mutually disjoint.
 * Exact 2-level inclusion-exclusion on convex polygons guarantees zero double-subtraction.
 */
export function computeUncarvedAreaPx2(
  subject: PolyEntry,
  carve3: readonly PolyEntry[],
  carve1: readonly PolyEntry[],
): number {
  let carvedPx2 = 0;
  const overlapping3: PolyEntry[] = [];

  for (const p3 of carve3) {
    if (!boxesOverlap(subject.box, p3.box)) continue;
    const area3 = polygonIntersectionArea(subject.polygon, p3.polygon);
    if (area3 > AREA_EPS) {
      carvedPx2 += area3;
      overlapping3.push(p3);
    }
  }

  for (const p1 of carve1) {
    if (!boxesOverlap(subject.box, p1.box)) continue;
    const sAnd1 = clipConvexPolygon(subject.polygon, p1.polygon);
    const area1 = polygonArea(sAnd1);
    if (area1 <= AREA_EPS) continue;

    let alreadyCoveredBy3 = 0;
    if (overlapping3.length > 0) {
      const box1 = polygonBoundingBox(sAnd1);
      for (const p3 of overlapping3) {
        if (!boxesOverlap(box1, p3.box)) continue;
        alreadyCoveredBy3 += polygonIntersectionArea(sAnd1, p3.polygon);
      }
    }
    carvedPx2 += Math.max(0, area1 - alreadyCoveredBy3);
  }

  return Math.max(0, subject.areaPx2 - carvedPx2);
}

/**
 * A 3-mile profile only governs the area left after 1-mile overrides and
 * territories. Test exclusivity against that area, but keep using the full
 * polygon as the denominator when scaling raw families.
 */
export function ownsFineProfile(
  resolution: 1 | 3,
  poly: PolyEntry,
  ownedAreaPx2: number,
  carve1: readonly PolyEntry[],
): boolean {
  if (ownedAreaPx2 <= AREA_EPS) return false;
  const affectedArea = resolution === 3 && carve1.length > 0
    ? computeUncarvedAreaPx2(poly, [], carve1)
    : poly.areaPx2;
  return affectedArea > AREA_EPS && ownedAreaPx2 >= affectedArea * (1 - 1e-3);
}

/**
 * Builds mutually disjoint convex carving polygons at a single resolution from
 * optional full-hex override cells (which cover 100% of their hex) plus optional
 * territory pieces at that resolution.
 */
export function buildDisjointCarvingAtResolution(
  resolution: HexResolutionMiles,
  fullCellKeys: ReadonlySet<string>,
  territoryPieces: readonly TerritoryPolyEntry[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): PolyEntry[] {
  const result: PolyEntry[] = [];
  const cfg = gridConfigForResolution(baseConfig, resolution);

  for (const key of fullCellKeys) {
    const coord = parseHexKey(key);
    if (!coord) continue;
    const entry = makePolyEntry(getHexVertices(coord, cfg, calibration));
    if (entry) result.push(entry);
  }

  for (const tEntry of territoryPieces) {
    const key = hexKey({ q: tEntry.piece.q, r: tEntry.piece.r });
    // If this cell is already covered 100% by a full cell entry, skip to keep set disjoint
    if (fullCellKeys.has(key)) continue;
    result.push(tEntry);
  }

  return result;
}

/**
 * Builds demographic atoms across 6-mi, 3-mi, and 1-mi layers from all hex records
 * that have explicit `demographics != null`.
 */
export function buildDemographicAtoms(
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  roundingMode: RoundingMode,
): {
  byRes: Record<HexResolutionMiles, DemographicAtom[]>;
  cellKeysByRes: Record<HexResolutionMiles, Set<string>>;
} {
  const byRes: Record<HexResolutionMiles, DemographicAtom[]> = { 6: [], 3: [], 1: [] };
  const cellKeysByRes: Record<HexResolutionMiles, Set<string>> = {
    6: new Set(),
    3: new Set(),
    1: new Set(),
  };

  for (const res of [6, 3, 1] as const) {
    const layer = getLayerForResolution(hexLayers, res);
    const cfg = gridConfigForResolution(baseConfig, res);

    for (const [key, rec] of Object.entries(layer)) {
      if (!rec || rec.demographics == null) continue;
      const coord = parseHexKey(key);
      if (!coord) continue;

      const fullVerts = getHexVertices(coord, cfg, calibration);
      const demo = rec.demographics;
      const totalMiners = safeNonNeg(demo.minerFamilies);
      cellKeysByRes[res].add(key);

      if (demo.halfOverrides) {
        const center = hexToImagePoint(coord, cfg, calibration);
        const { axis, negative, positive } = demo.halfOverrides;
        const sides: Array<{ side: HexHalfSide; profile: RuralDemographicProfile }> = [
          { side: 'negative', profile: negative },
          { side: 'positive', profile: positive },
        ];
        for (const item of sides) {
          const halfPoly = getHexPartPolygon(fullVerts, center, {
            kind: 'half',
            axis,
            side: item.side,
          });
          const entry = makePolyEntry(halfPoly);
          if (!entry) continue;
          const split = resolveChurchSplit(item.profile, roundingMode);
          byRes[res].push({
            ...entry,
            resolution: res,
            cellKey: key,
            ruralFamilies: split.ruralFamilies,
            minerFamilies: totalMiners * 0.5,
            churchFamilies: split.churchFamilies,
            secularFamilies: split.secularFamilies,
            secularSerfdom: split.secularSerfdom,
            churchSerfdom: split.churchSerfdom,
            pooledSerfdom: split.pooledSerfdom,
            raceComposition: normalizeRaceComposition(item.profile.raceComposition),
          });
        }
      } else {
        const entry = makePolyEntry(fullVerts);
        if (!entry) continue;
        const split = resolveChurchSplit(demo.whole, roundingMode);
        byRes[res].push({
          ...entry,
          resolution: res,
          cellKey: key,
          ruralFamilies: split.ruralFamilies,
          minerFamilies: totalMiners,
          churchFamilies: split.churchFamilies,
          secularFamilies: split.secularFamilies,
          secularSerfdom: split.secularSerfdom,
          churchSerfdom: split.churchSerfdom,
          pooledSerfdom: split.pooledSerfdom,
          raceComposition: normalizeRaceComposition(demo.whole.raceComposition),
        });
      }
    }
  }

  return { byRes, cellKeysByRes };
}

/**
 * Project the same farming population as the regional ledger onto the 6-mile grid.
 * A finer profile replaces the covered part of each coarser one, even at zero
 * families. Clip halves individually since their densities need not match.
 */
export function ruralFamiliesBy6MiHex(
  layers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): Map<string, number> {
  const totals = new Map<string, number>();
  const grid = gridConfigForResolution(baseConfig, 6);
  // Church rounding only affects how the rural total is divided between owners.
  const { byRes } = buildDemographicAtoms({ ...layers, hexes6mi: {} }, grid, calibration, 'round');
  type Fragment = PolyEntry & { ruralFamilies: number };
  const byCell = new Map<string, Record<HexResolutionMiles, Fragment[]>>();
  function add(key: string, resolution: HexResolutionMiles, part: Fragment) {
    let cell = byCell.get(key);
    if (!cell) {
      cell = { 6: [], 3: [], 1: [] };
      byCell.set(key, cell);
    }
    cell[resolution].push(part);
  }

  for (const res of [3, 1] as const) {
    for (const atom of byRes[res]) {
      const coord = parseHexKey(atom.cellKey)!;
      const targets = findIntersectingHexes(coord, res, 6, grid, calibration);
      for (const target of targets) {
        if (targets.length === 1) {
          add(target.key, res, atom);
          continue;
        }
        const boundary = getHexVertices(target.coord, grid, calibration);
        const clipped = makePolyEntry(clipConvexPolygon(atom.polygon, boundary));
        if (clipped) {
          add(target.key, res, {
            ...clipped,
            ruralFamilies: atom.ruralFamilies * (clipped.areaPx2 / atom.areaPx2),
          });
        }
      }
    }
  }

  // Only coarse cells that actually intersect an override need polygons.
  const overlapping = createEmptyMultiscaleLayers();
  const count = (p: RuralDemographicProfile) => Math.round(safeNonNeg(p.ruralFamilies));
  for (const [key, hex] of Object.entries(layers.hexes6mi)) {
    const demo = hex?.demographics;
    if (!demo) continue;
    if (byCell.has(key)) {
      overlapping.hexes6mi[key] = hex;
      continue;
    }
    const halves = demo.halfOverrides;
    const total = halves ? count(halves.negative) + count(halves.positive) : count(demo.whole);
    if (total > 0) totals.set(key, total);
  }
  if (!byCell.size) return totals;
  for (const atom of buildDemographicAtoms(overlapping, grid, calibration, 'round').byRes[6]) {
    add(atom.cellKey, 6, atom);
  }

  for (const [key, cell] of byCell) {
    let total = 0;
    for (const res of [6, 3, 1] as const) {
      const carve3 = res === 6 ? cell[3] : [];
      const carve1 = res > 1 ? cell[1] : [];
      for (const part of cell[res]) {
        const area = computeUncarvedAreaPx2(part, carve3, carve1);
        if (area > AREA_EPS) total += part.ruralFamilies * (area / part.areaPx2);
      }
    }
    if (total > 0) totals.set(key, total);
  }
  return totals;
}

/**
 * Resolves the effective HexRecord for carrying-capacity evaluation of a cell
 * `(resolution, coord)`, properly scaling inherited parent `minerFamilies` and
 * `maxRuralFamiliesOverride` when no direct HexRecord exists at `resolution`.
 */
export function resolveHexRecordForCap(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): HexRecord {
  const cleanCoord: AxialCoord = { q: normalizeZero(coord.q), r: normalizeZero(coord.r) };
  const key = hexKey(cleanCoord);
  const { direct, rec3, rec6 } = hexSourcesAtCenter(cleanCoord, resolution, hexLayers, baseConfig, calibration);
  if (resolution === 6) return direct ?? createDefaultHexRecord(cleanCoord);

  let demographics = direct?.demographics ?? null;
  if (!demographics) {
    const demoParent =
      rec3?.demographics != null
        ? { rec: rec3, res: 3 as const }
        : rec6?.demographics != null
          ? { rec: rec6, res: 6 as const }
          : null;
    if (demoParent && demoParent.rec.demographics) {
      const scale = (resolution / demoParent.res) ** 2;
      const parentDemo = demoParent.rec.demographics;
      demographics = {
        ...parentDemo,
        minerFamilies:
          parentDemo.minerFamilies != null ? parentDemo.minerFamilies * scale : 0,
        maxRuralFamiliesOverride:
          parentDemo.maxRuralFamiliesOverride != null
            ? parentDemo.maxRuralFamiliesOverride * scale
            : null,
      };
    }
  }

  const base = direct ?? rec3 ?? rec6 ?? createDefaultHexRecord(cleanCoord);
  return {
    ...base,
    id: key,
    q: cleanCoord.q,
    r: cleanCoord.r,
    ...resolveGeography(direct, rec3, rec6),
    demographics,
  };
}

/**
 * Builds carrying-capacity atoms across 6-mi, 3-mi, and 1-mi for all cells that
 * either have explicit rural demographics or direct territory pieces.
 * Handles split half-hexes owned by domains of differing classifications (or containing
 * mines) by emitting two half-atoms whose capacities sum cleanly to the whole-hex cap.
 */
function buildCapacityAtoms(
  hexLayers: MultiscaleHexLayers,
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  rules: DemographicRulesConfig,
  mines: readonly MineRecord[] = [],
): {
  byRes: Record<HexResolutionMiles, CapacityAtom[]>;
  cellKeysByRes: Record<HexResolutionMiles, Set<string>>;
  loneHalfPolysByRes: Record<HexResolutionMiles, PolyEntry[]>;
} {
  const byRes: Record<HexResolutionMiles, CapacityAtom[]> = { 6: [], 3: [], 1: [] };
  // Full-hex cell keys that carve 100% of their hex from coarser capacity atoms
  const cellKeysByRes: Record<HexResolutionMiles, Set<string>> = {
    6: new Set(),
    3: new Set(),
    1: new Set(),
  };
  // Candidate cell keys (also includes lone half-hex territory cells that only carve half)
  const candidateKeysByRes: Record<HexResolutionMiles, Set<string>> = {
    6: new Set(),
    3: new Set(),
    1: new Set(),
  };
  const loneHalfPolysByRes: Record<HexResolutionMiles, PolyEntry[]> = { 6: [], 3: [], 1: [] };

  const domainById = new Map(domains.map((d) => [d.id, d]));
  const piecesByResAndCell: Record<HexResolutionMiles, Map<string, DomainTerritoryPiece[]>> = {
    6: new Map(),
    3: new Map(),
    1: new Map(),
  };

  for (const piece of territories) {
    if (!domainById.has(piece.domainId)) continue;
    const key = hexKey({ q: piece.q, r: piece.r });
    candidateKeysByRes[piece.resolution].add(key);
    const map = piecesByResAndCell[piece.resolution];
    const list = map.get(key);
    if (list) list.push(piece);
    else map.set(key, [piece]);
  }

  for (const res of [6, 3, 1] as const) {
    const layer = getLayerForResolution(hexLayers, res);
    for (const [key, rec] of Object.entries(layer)) {
      if (!rec) continue;
      const affectsCap =
        rec.demographics != null ||
        (res < 6 && (rec.terrain != null || rec.hasRiver || rec.civilized));
      if (affectsCap) {
        candidateKeysByRes[res].add(key);
        cellKeysByRes[res].add(key);
      }
    }
  }

  // Track which cells contain >= 1 mine so split-hex territories with mines always emit half-atoms
  const mineCellKeysByRes: Record<HexResolutionMiles, Set<string>> = {
    6: new Set(),
    3: new Set(),
    1: new Set(),
  };
  if (mines.length > 0) {
    for (const res of [6, 3, 1] as const) {
      const cfg = gridConfigForResolution(baseConfig, res);
      for (const m of mines) {
        const mc = imagePointToHex({ x: m.x, y: m.y }, cfg, calibration);
        mineCellKeysByRes[res].add(hexKey(mc));
      }
    }
  }

  for (const res of [6, 3, 1] as const) {
    const cfg = gridConfigForResolution(baseConfig, res);
    const cellPieceMap = piecesByResAndCell[res];
    const layer = getLayerForResolution(hexLayers, res);
    const coarserTerritories =
      res < 6 ? territories.filter((p) => p.resolution > res && domainById.has(p.domainId)) : [];

    for (const key of candidateKeysByRes[res]) {
      const coord = parseHexKey(key);
      if (!coord) continue;

      const directRec = layer[key];
      const hasDirectCapRecord = Boolean(
        directRec &&
          (directRec.demographics != null ||
            (res < 6 && (directRec.terrain != null || directRec.hasRiver || directRec.civilized))),
      );
      const hexRecord = resolveHexRecordForCap(coord, res, hexLayers, baseConfig, calibration);
      const fullVerts = getHexVertices(coord, cfg, calibration);
      const directPieces = cellPieceMap.get(key) ?? [];
      const isTerrainOnlyOverride =
        res < 6 &&
        directPieces.length === 0 &&
        directRec?.demographics == null &&
        hasDirectCapRecord;

      const [p0, p1] = directPieces;
      const isLoneHalf = directPieces.length === 1 && p0 !== undefined && p0.part.kind === 'half';

      // Case A: Lone half-hex claim with NO direct hex record at this resolution.
      // Emit ONLY the claimed half atom so the complementary half stays uncarved and
      // keeps the exact classification of any coarser owning domain(s).
      if (isLoneHalf && p0 && !hasDirectCapRecord) {
        const piece = p0;
        const center = hexToImagePoint(coord, cfg, calibration);
        const halfPoly = getHexPartPolygon(fullVerts, center, piece.part);
        const entry = makePolyEntry(halfPoly);
        if (!entry) continue;
        const syntheticFull: DomainTerritoryPiece = { ...piece, part: { kind: 'full' } };
        const cap = computeHexCarryingCapacity({
          coord,
          resolution: res,
          hexRecord,
          hexLayers,
          domains,
          territories: [syntheticFull],
          baseConfig,
          calibration,
          rules,
        });
        byRes[res].push({
          ...entry,
          resolution: res,
          cellKey: key,
          carryingCapacity: cap.effectiveMaxRuralFamilies / 2,
          isWaterHex: cap.isWaterHex,
          hasMaxOverride: cap.isOverridden,
        });
        loneHalfPolysByRes[res].push(entry);
        continue;
      }

      // Every remaining case covers the full hex at this resolution
      cellKeysByRes[res].add(key);

      // Case B: Lone half-hex claim WITH a direct hex record (e.g. terrain/river/demo override)
      // and no hex-level classification/cap override -> evaluate each half under its own owner
      if (
        isLoneHalf &&
        p0 &&
        hexRecord.demographics?.classificationOverride == null &&
        hexRecord.demographics?.maxRuralFamiliesOverride == null
      ) {
        const piece = p0;
        const piecePart = piece.part as { kind: 'half'; axis: HexSplitAxis; side: HexHalfSide };
        const center = hexToImagePoint(coord, cfg, calibration);

        // Claimed half
        const claimedEntry = makePolyEntry(getHexPartPolygon(fullVerts, center, piecePart));
        if (claimedEntry) {
          const syntheticFull: DomainTerritoryPiece = { ...piece, part: { kind: 'full' } };
          const capClaimed = computeHexCarryingCapacity({
            coord,
            resolution: res,
            hexRecord,
            hexLayers,
            domains,
            territories: [syntheticFull],
            baseConfig,
            calibration,
            rules,
          });
          byRes[res].push({
            ...claimedEntry,
            resolution: res,
            cellKey: key,
            carryingCapacity: capClaimed.effectiveMaxRuralFamilies / 2,
            isWaterHex: capClaimed.isWaterHex,
            hasMaxOverride: capClaimed.isOverridden,
          });
        }

        // Complementary half (inherits coarser domain classification at its centroid, or hex civilized default)
        const oppositeSide: HexHalfSide = piecePart.side === 'negative' ? 'positive' : 'negative';
        const compEntry = makePolyEntry(
          getHexPartPolygon(fullVerts, center, {
            kind: 'half',
            axis: piecePart.axis,
            side: oppositeSide,
          }),
        );
        if (compEntry) {
          let compTerritories: DomainTerritoryPiece[] = [];
          if (coarserTerritories.length > 0) {
            let cx = 0;
            let cy = 0;
            for (const pt of compEntry.polygon) {
              cx += pt.x;
              cy += pt.y;
            }
            const hit = findDirectDomainAtPoint(
              { x: cx / compEntry.polygon.length, y: cy / compEntry.polygon.length },
              coarserTerritories,
              baseConfig,
              calibration,
            );
            if (hit) {
              compTerritories = [
                {
                  ...hit.piece,
                  resolution: res,
                  q: coord.q,
                  r: coord.r,
                  part: { kind: 'full' },
                },
              ];
            }
          }
          const capComp = computeHexCarryingCapacity({
            coord,
            resolution: res,
            hexRecord,
            hexLayers,
            domains,
            territories: compTerritories,
            baseConfig,
            calibration,
            rules,
          });
          byRes[res].push({
            ...compEntry,
            resolution: res,
            cellKey: key,
            carryingCapacity: capComp.effectiveMaxRuralFamilies / 2,
            isWaterHex: capComp.isWaterHex,
            hasMaxOverride: capComp.isOverridden,
          });
        }
        continue;
      }

      // Case C: Two half-owners with different effective base caps / classifications (e.g.,
      // Barbarian Clanhold 125 vs Regular Outlands 340, or Outlands vs Borderlands), or containing
      // a mine so per-half mine ag-cap deductions stay isolated to the owning half, with no hex-level override.
      const isTwoHalfSplit =
        directPieces.length === 2 &&
        p0 !== undefined &&
        p1 !== undefined &&
        p0.part.kind === 'half' &&
        p1.part.kind === 'half' &&
        p0.part.axis === p1.part.axis;
      const capSpecsDiffer = (() => {
        if (!isTwoHalfSplit || !p0 || !p1) return false;
        const spec0 = getDomainCapSpec(domainById.get(p0.domainId)!, rules);
        const spec1 = getDomainCapSpec(domainById.get(p1.domainId)!, rules);
        return (
          spec0.classification !== spec1.classification ||
          spec0.isBarbarian !== spec1.isBarbarian ||
          Math.abs(spec0.baseCapPer6Mi - spec1.baseCapPer6Mi) > EPS
        );
      })();
      const shouldEmitHalfAtoms =
        isTwoHalfSplit &&
        p0 !== undefined &&
        p1 !== undefined &&
        hexRecord.demographics?.classificationOverride == null &&
        hexRecord.demographics?.maxRuralFamiliesOverride == null &&
        (capSpecsDiffer || mineCellKeysByRes[res].has(key));

      if (shouldEmitHalfAtoms) {
        const center = hexToImagePoint(coord, cfg, calibration);
        for (const piece of directPieces) {
          const halfPoly = getHexPartPolygon(fullVerts, center, piece.part);
          const entry = makePolyEntry(halfPoly);
          if (!entry) continue;
          const syntheticFull: DomainTerritoryPiece = { ...piece, part: { kind: 'full' } };
          const cap = computeHexCarryingCapacity({
            coord,
            resolution: res,
            hexRecord,
            hexLayers,
            domains,
            territories: [syntheticFull],
            baseConfig,
            calibration,
            rules,
          });
          byRes[res].push({
            ...entry,
            resolution: res,
            cellKey: key,
            carryingCapacity: cap.effectiveMaxRuralFamilies / 2,
            isWaterHex: cap.isWaterHex,
            hasMaxOverride: cap.isOverridden,
          });
        }
      } else {
        const entry = makePolyEntry(fullVerts);
        if (!entry) continue;
        const cap = computeHexCarryingCapacity({
          coord,
          resolution: res,
          hexRecord,
          hexLayers,
          domains,
          territories,
          baseConfig,
          calibration,
          rules,
        });
        byRes[res].push({
          ...entry,
          resolution: res,
          cellKey: key,
          carryingCapacity: cap.effectiveMaxRuralFamilies,
          isWaterHex: cap.isWaterHex,
          hasMaxOverride: cap.isOverridden,
          ...(isTerrainOnlyOverride ? { isTerrainOnlyOverride: true } : {}),
        });
      }
    }
  }

  return { byRes, cellKeysByRes, loneHalfPolysByRes };
}

export interface InheritedCoarseCellContribution {
  resolution: HexResolutionMiles;
  cellKey: string;
  areaPx2: number;
  ruralFamilies: number;
  churchFamilies: number;
  secularSerfdom: SerfdomCounts;
}

export interface InheritedDemographicsSample {
  ruralFamilies: number;
  churchFamilies: number;
  secularFamilies: number;
  secularSerfdom: SerfdomCounts;
  churchSerfdom: SerfdomCounts;
  pooledSerfdom: SerfdomCounts;
  raceComposition: RaceComposition;
  contributions: InheritedCoarseCellContribution[];
}

/**
 * Exact O(1) polygon-intersection sampler for inherited demographics on a fine
 * hex (`3-mi` or `1-mi`) without scanning the entire campaign. Inspects only
 * the 1–3 overlapping coarser hexes via `findIntersectingHexes` and clips
 * against their whole/half demographic polygons (with 3-mi carving 6-mi),
 * matching `inspectHexDemographics` even along non-nesting straddling edges.
 * Returns `null` when no overlapping coarser hex carries demographics.
 */
export function sampleInheritedDemographicsForHex(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  roundingMode: RoundingMode,
  part: HexPartSelector = { kind: 'full' },
): InheritedDemographicsSample | null {
  if (resolution === 6) return null;

  const has3 = resolution === 1 && hasAnyKeys(hexLayers.hexes3mi);
  const has6 = hasAnyKeys(hexLayers.hexes6mi);
  if (!has3 && !has6) return null;

  const cleanCoord: AxialCoord = { q: normalizeZero(coord.q), r: normalizeZero(coord.r) };
  const activeCfg = gridConfigForResolution(baseConfig, resolution);
  const fullVerts = getHexVertices(cleanCoord, activeCfg, calibration);
  const queryVerts =
    part.kind === 'half'
      ? getHexPartPolygon(fullVerts, hexToImagePoint(cleanCoord, activeCfg, calibration), part)
      : fullVerts;
  const queryPoly = makePolyEntry(queryVerts);
  if (!queryPoly) return null;

  const localAtomsByRes: Record<3 | 6, DemographicAtom[]> = { 3: [], 6: [] };
  const carve3Polys: PolyEntry[] = [];

  const collectAtCoarseRes = (coarseRes: 3 | 6) => {
    const layer = getLayerForResolution(hexLayers, coarseRes);
    const coarseCfg = gridConfigForResolution(baseConfig, coarseRes);
    const overlaps = findIntersectingHexes(
      cleanCoord,
      resolution,
      coarseRes,
      baseConfig,
      calibration,
    );
    for (const ov of overlaps) {
      const rec = layer[ov.key];
      if (!rec?.demographics) continue;
      const demo = rec.demographics;
      const fullVerts = getHexVertices(ov.coord, coarseCfg, calibration);
      const totalMiners = safeNonNeg(demo.minerFamilies);
      if (coarseRes === 3) {
        const fullEntry = makePolyEntry(fullVerts);
        if (fullEntry) carve3Polys.push(fullEntry);
      }
      if (demo.halfOverrides) {
        const parentCenter = hexToImagePoint(ov.coord, coarseCfg, calibration);
        const { axis, negative, positive } = demo.halfOverrides;
        for (const item of [
          { side: 'negative' as const, profile: negative },
          { side: 'positive' as const, profile: positive },
        ]) {
          const halfPoly = getHexPartPolygon(fullVerts, parentCenter, {
            kind: 'half',
            axis,
            side: item.side,
          });
          const entry = makePolyEntry(halfPoly);
          if (!entry) continue;
          const split = resolveChurchSplit(item.profile, roundingMode);
          localAtomsByRes[coarseRes].push({
            ...entry,
            resolution: coarseRes,
            cellKey: ov.key,
            ruralFamilies: split.ruralFamilies,
            minerFamilies: totalMiners * 0.5,
            churchFamilies: split.churchFamilies,
            secularFamilies: split.secularFamilies,
            secularSerfdom: split.secularSerfdom,
            churchSerfdom: split.churchSerfdom,
            pooledSerfdom: split.pooledSerfdom,
            raceComposition: normalizeRaceComposition(item.profile.raceComposition),
          });
        }
      } else {
        const entry = makePolyEntry(fullVerts);
        if (!entry) continue;
        const split = resolveChurchSplit(demo.whole, roundingMode);
        localAtomsByRes[coarseRes].push({
          ...entry,
          resolution: coarseRes,
          cellKey: ov.key,
          ruralFamilies: split.ruralFamilies,
          minerFamilies: totalMiners,
          churchFamilies: split.churchFamilies,
          secularFamilies: split.secularFamilies,
          secularSerfdom: split.secularSerfdom,
          churchSerfdom: split.churchSerfdom,
          pooledSerfdom: split.pooledSerfdom,
          raceComposition: normalizeRaceComposition(demo.whole.raceComposition),
        });
      }
    }
  };

  if (has3) collectAtCoarseRes(3);
  if (has6) collectAtCoarseRes(6);

  if (localAtomsByRes[3].length === 0 && localAtomsByRes[6].length === 0) {
    return null;
  }

  let ruralFamilies = 0;
  let churchFamilies = 0;
  let secularFamilies = 0;
  let secularSerfdom = createZeroSerfdomCounts();
  let churchSerfdom = createZeroSerfdomCounts();
  let pooledSerfdom = createZeroSerfdomCounts();
  const raceEntries: Array<{ weight: number; composition: RaceComposition }> = [];
  const fallbackRaceEntries: Array<{ weight: number; composition: RaceComposition }> = [];
  const contributions: InheritedCoarseCellContribution[] = [];

  for (const coarseRes of [3, 6] as const) {
    const carve3 = coarseRes === 6 ? carve3Polys : [];
    for (const atom of localAtomsByRes[coarseRes]) {
      if (!boxesOverlap(queryPoly.box, atom.box)) continue;
      const clipped = clipConvexPolygon(queryPoly.polygon, atom.polygon);
      const interEntry = makePolyEntry(clipped);
      if (!interEntry) continue;

      const effAreaPx2 =
        carve3.length > 0 ? computeUncarvedAreaPx2(interEntry, carve3, []) : interEntry.areaPx2;
      if (effAreaPx2 <= AREA_EPS) continue;

      const fraction = effAreaPx2 / atom.areaPx2;
      const contribRural = atom.ruralFamilies * fraction;
      const contribChurch = atom.churchFamilies * fraction;
      const contribSecularSerfdom = scaleSerfdomCounts(atom.secularSerfdom, fraction);

      ruralFamilies += contribRural;
      churchFamilies += contribChurch;
      secularFamilies += atom.secularFamilies * fraction;
      secularSerfdom = addSerfdomCounts(secularSerfdom, contribSecularSerfdom);
      churchSerfdom = addSerfdomCounts(
        churchSerfdom,
        scaleSerfdomCounts(atom.churchSerfdom, fraction),
      );
      pooledSerfdom = addSerfdomCounts(
        pooledSerfdom,
        scaleSerfdomCounts(atom.pooledSerfdom, fraction),
      );

      contributions.push({
        resolution: coarseRes,
        cellKey: atom.cellKey,
        areaPx2: effAreaPx2,
        ruralFamilies: contribRural,
        churchFamilies: contribChurch,
        secularSerfdom: contribSecularSerfdom,
      });

      if (contribRural > EPS) {
        raceEntries.push({ weight: contribRural, composition: atom.raceComposition });
      }
      fallbackRaceEntries.push({ weight: effAreaPx2, composition: atom.raceComposition });
    }
  }

  if (contributions.length === 0) {
    return null;
  }

  const raceComposition =
    raceEntries.length > 0
      ? mergeWeightedRaceCompositions(raceEntries)
      : mergeWeightedRaceCompositions(fallbackRaceEntries);

  return {
    ruralFamilies: normalizeZero(ruralFamilies),
    churchFamilies: normalizeZero(churchFamilies),
    secularFamilies: normalizeZero(secularFamilies),
    secularSerfdom,
    churchSerfdom,
    pooledSerfdom,
    raceComposition,
    contributions,
  };
}

// ---------------------------------------------------------------------------
// 7. Hex Inspection, Domain Aggregation, Regional Summary & Fast Overlay
// ---------------------------------------------------------------------------

/**
 * Inspects complete rural demographics, carrying capacity, church split, freedom
 * morale, racial mix, per-half breakdown, and warnings for a single hex at
 * 6-mi, 3-mi, or 1-mi resolution.
 */
export function inspectHexDemographics(params: {
  coord: AxialCoord;
  resolution: HexResolutionMiles;
  hexLayers: MultiscaleHexLayers;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  rules: DemographicRulesConfig;
  mines?: readonly MineRecord[];
  miningRules?: MiningRulesConfig;
}): HexDemographicsInspection {
  const {
    coord,
    resolution,
    hexLayers,
    domains,
    territories,
    baseConfig,
    calibration,
    rules,
    mines = [],
    miningRules = DEFAULT_MINING_RULES,
  } = params;

  const q = normalizeZero(coord.q);
  const r = normalizeZero(coord.r);
  const personsPerFamily =
    Number.isFinite(rules.personsPerFamily) && rules.personsPerFamily > 0
      ? rules.personsPerFamily
      : 5;
  const roundingMode = rules.churchRoundingMode;

  const resolved = resolveHexAtResolution({ q, r }, resolution, hexLayers, baseConfig, calibration);
  const capHexRecord = resolveHexRecordForCap({ q, r }, resolution, hexLayers, baseConfig, calibration);

  const cap = computeHexCarryingCapacity({
    coord: { q, r },
    resolution,
    hexRecord: capHexRecord,
    hexLayers,
    domains,
    territories,
    baseConfig,
    calibration,
    rules,
    mines,
    miningRules,
  });

  // Case 1: Direct demographic record at this resolution (or 6-mi base hex)
  if (
    (resolved.provenance === 'direct' && resolved.record.demographics != null) ||
    resolution === 6
  ) {
    const demo =
      (resolved.provenance === 'direct' ? resolved.record.demographics : null) ??
      createDefaultHexDemographics(0);

    if (demo.halfOverrides) {
      const { axis, negative, positive } = demo.halfOverrides;
      const domainById = new Map(domains.map((d) => [d.id, d]));

      const directPieces = territories.filter(
        (p) => p.resolution === resolution && p.q === q && p.r === r,
      );
      const cfg = gridConfigForResolution(baseConfig, resolution);
      const hexCenter = hexToImagePoint({ q, r }, cfg, calibration);
      const fullVerts = getHexVertices({ q, r }, cfg, calibration);
      const hexMines =
        mines.length > 0 ? getMinesInHex(mines, { q, r }, baseConfig, resolution, calibration) : [];
      const legacyHexMiners = safeNonNeg(capHexRecord.demographics?.minerFamilies);

      const findHalfDomainId = (side: HexHalfSide): string | null => {
        const exactHalf = directPieces.find(
          (p) => p.part.kind === 'half' && p.part.axis === axis && p.part.side === side,
        );
        if (exactHalf) return exactHalf.domainId;
        const fullPiece = directPieces.find((p) => p.part.kind === 'full');
        if (fullPiece) return fullPiece.domainId;
        if (resolution < 6 && territories.length > 0) {
          const halfPoly = getHexPartPolygon(fullVerts, hexCenter, { kind: 'half', axis, side });
          if (halfPoly.length >= 3) {
            let cx = 0;
            let cy = 0;
            for (const pt of halfPoly) {
              cx += pt.x;
              cy += pt.y;
            }
            const hit = findDirectDomainAtPoint(
              { x: cx / halfPoly.length, y: cy / halfPoly.length },
              territories.filter((p) => p.resolution > resolution),
              baseConfig,
              calibration,
            );
            if (hit) return hit.domainId;
          }
        }
        return null;
      };

      const negDomainId = findHalfDomainId('negative');
      const posDomainId = findHalfDomainId('positive');

      const computeHalfMaxForSide = (side: HexHalfSide, domainId: string | null): number => {
        if (
          demo.classificationOverride != null ||
          demo.maxRuralFamiliesOverride != null ||
          cap.isWaterHex
        ) {
          return cap.effectiveMaxRuralFamilies / 2;
        }
        const dom = domainId ? domainById.get(domainId) : undefined;
        const sideBaseCap = dom
          ? getDomainCapSpec(dom, rules).baseCapPer6Mi
          : safeNonNeg(rules.growthLimitsPer6Mi[capHexRecord.civilized ? 'civilized' : 'outlands']);
        const littoralFactor = 1 + cap.littoralBonusHexUnits;
        const halfGross =
          sideBaseCap * cap.areaScaleFactor * littoralFactor * cap.riverMultiplier * 0.5;
        let sideMineSlots = legacyHexMiners * 0.5;
        for (const m of hexMines) {
          if (resolveHalfSideForPoint({ x: m.x, y: m.y }, hexCenter, axis) === side) {
            sideMineSlots += getMineAgCapSlotsDeducted(m, miningRules);
          }
        }
        return Math.max(0, roundToTwo(halfGross - sideMineSlots));
      };

      const buildHalfInspection = (
        side: HexHalfSide,
        domainId: string | null,
        profile: RuralDemographicProfile,
      ): HalfHexDemographicInspection => {
        const halfMaxRuralFamilies = computeHalfMaxForSide(side, domainId);
        const split = resolveChurchSplit(profile, roundingMode);
        const morale = computeFreedomMorale(split.pooledSerfdom);
        const capUtilizationPct =
          halfMaxRuralFamilies > 0 ? (split.ruralFamilies / halfMaxRuralFamilies) * 100 : null;
        const exceedsHalfCap = split.ruralFamilies > halfMaxRuralFamilies + EPS;
        return {
          side,
          domainId,
          profile,
          halfMaxRuralFamilies,
          capUtilizationPct,
          exceedsHalfCap,
          churchSplit: split,
          freedomMorale: morale,
          estimatedPersons: Math.round(split.ruralFamilies * personsPerFamily),
        };
      };

      const negInspect = buildHalfInspection('negative', negDomainId, negative);
      const posInspect = buildHalfInspection('positive', posDomainId, positive);

      const totalRuralFamilies =
        negInspect.churchSplit.ruralFamilies + posInspect.churchSplit.ruralFamilies;
      const totalChurchFamilies =
        negInspect.churchSplit.churchFamilies + posInspect.churchSplit.churchFamilies;
      const totalSecularFamilies =
        negInspect.churchSplit.secularFamilies + posInspect.churchSplit.secularFamilies;
      const secularSerfdom = addSerfdomCounts(
        negInspect.churchSplit.secularSerfdom,
        posInspect.churchSplit.secularSerfdom,
      );
      const churchSerfdom = addSerfdomCounts(
        negInspect.churchSplit.churchSerfdom,
        posInspect.churchSplit.churchSerfdom,
      );
      const pooledSerfdom = addSerfdomCounts(secularSerfdom, churchSerfdom);

      const pooledChurchSplit: ChurchSplitResult = {
        ruralFamilies: totalRuralFamilies,
        churchFamilies: totalChurchFamilies,
        secularFamilies: totalSecularFamilies,
        effectiveChurchSharePct:
          totalRuralFamilies > 0 ? (totalChurchFamilies / totalRuralFamilies) * 100 : 0,
        secularSerfdom,
        churchSerfdom,
        pooledSerfdom,
        secularRevenueView: {
          secularLordSerfdom: secularSerfdom,
          churchAsSecularFreeholders: totalChurchFamilies,
          effectiveSecularTaxSerfdom: {
            ...secularSerfdom,
            freeholder: secularSerfdom.freeholder + totalChurchFamilies,
          },
        },
      };

      const freedomMorale = computeFreedomMorale(pooledSerfdom);
      const raceComposition =
        totalRuralFamilies > 0
          ? mergeWeightedRaceCompositions([
              {
                weight: negInspect.churchSplit.ruralFamilies,
                composition: negative.raceComposition,
              },
              {
                weight: posInspect.churchSplit.ruralFamilies,
                composition: positive.raceComposition,
              },
            ])
          : mergeWeightedRaceCompositions([
              { weight: 1, composition: negative.raceComposition },
              { weight: 1, composition: positive.raceComposition },
            ]);

      const combinedExceedsHexCap = totalRuralFamilies > cap.effectiveMaxRuralFamilies + EPS;
      const warnings: string[] = [];
      if (negInspect.exceedsHalfCap) {
        const label = formatHexPartLabel({ kind: 'half', axis, side: 'negative' });
        warnings.push(
          `${label} exceeds half-hex cap (${formatCompactNumber(negInspect.churchSplit.ruralFamilies)} / ${formatCompactNumber(negInspect.halfMaxRuralFamilies)} fam)`,
        );
      }
      if (posInspect.exceedsHalfCap) {
        const label = formatHexPartLabel({ kind: 'half', axis, side: 'positive' });
        warnings.push(
          `${label} exceeds half-hex cap (${formatCompactNumber(posInspect.churchSplit.ruralFamilies)} / ${formatCompactNumber(posInspect.halfMaxRuralFamilies)} fam)`,
        );
      }
      if (combinedExceedsHexCap) {
        warnings.push(
          `Combined rural families (${formatCompactNumber(totalRuralFamilies)}) exceed hex cap (${formatCompactNumber(cap.effectiveMaxRuralFamilies)} fam)`,
        );
      }

      return {
        resolution,
        cap,
        isHalfCustomized: true,
        totalRuralFamilies,
        estimatedRuralPersons: Math.round(totalRuralFamilies * personsPerFamily),
        capUtilizationPct:
          cap.effectiveMaxRuralFamilies > 0
            ? (totalRuralFamilies / cap.effectiveMaxRuralFamilies) * 100
            : null,
        exceedsHexCap: combinedExceedsHexCap,
        churchSplit: pooledChurchSplit,
        freedomMorale,
        raceComposition,
        halves: {
          axis,
          negative: negInspect,
          positive: posInspect,
          combinedExceedsHexCap,
        },
        warnings,
      };
    }

    // Whole-hex direct record
    const churchSplit = resolveChurchSplit(demo.whole, roundingMode);
    const totalRuralFamilies = churchSplit.ruralFamilies;
    const freedomMorale = computeFreedomMorale(churchSplit.pooledSerfdom);
    const raceComposition = normalizeRaceComposition(demo.whole.raceComposition);
    const exceedsHexCap = totalRuralFamilies > cap.effectiveMaxRuralFamilies + EPS;
    const warnings: string[] = [];
    if (exceedsHexCap) {
      warnings.push(
        `Rural families (${formatCompactNumber(totalRuralFamilies)}) exceed hex cap (${formatCompactNumber(cap.effectiveMaxRuralFamilies)} fam)`,
      );
    }

    return {
      resolution,
      cap,
      isHalfCustomized: false,
      totalRuralFamilies,
      estimatedRuralPersons: Math.round(totalRuralFamilies * personsPerFamily),
      capUtilizationPct:
        cap.effectiveMaxRuralFamilies > 0
          ? (totalRuralFamilies / cap.effectiveMaxRuralFamilies) * 100
          : null,
      exceedsHexCap,
      churchSplit,
      freedomMorale,
      raceComposition,
      halves: null,
      warnings,
    };
  }

  // Case 2: Inherited demographics from coarser layer(s) — exact O(1) area-weighted derivation (P-02)
  if (resolution < 6) {
    const sampled = sampleInheritedDemographicsForHex(
      { q, r },
      resolution,
      hexLayers,
      baseConfig,
      calibration,
      roundingMode,
    );
    if (sampled) {
      const churchSplit: ChurchSplitResult = {
        ruralFamilies: sampled.ruralFamilies,
        churchFamilies: sampled.churchFamilies,
        secularFamilies: sampled.secularFamilies,
        effectiveChurchSharePct:
          sampled.ruralFamilies > EPS ? (sampled.churchFamilies / sampled.ruralFamilies) * 100 : 0,
        secularSerfdom: sampled.secularSerfdom,
        churchSerfdom: sampled.churchSerfdom,
        pooledSerfdom: sampled.pooledSerfdom,
        secularRevenueView: {
          secularLordSerfdom: sampled.secularSerfdom,
          churchAsSecularFreeholders: sampled.churchFamilies,
          effectiveSecularTaxSerfdom: {
            ...sampled.secularSerfdom,
            freeholder: sampled.secularSerfdom.freeholder + sampled.churchFamilies,
          },
        },
      };

      const freedomMorale = computeFreedomMorale(sampled.pooledSerfdom);
      const exceedsHexCap = sampled.ruralFamilies > cap.effectiveMaxRuralFamilies + EPS;
      const warnings: string[] = [];
      if (exceedsHexCap) {
        warnings.push(
          `Inherited rural families (${formatCompactNumber(sampled.ruralFamilies)}) exceed hex cap (${formatCompactNumber(cap.effectiveMaxRuralFamilies)} fam)`,
        );
      }

      return {
        resolution,
        cap,
        isHalfCustomized: false,
        totalRuralFamilies: sampled.ruralFamilies,
        estimatedRuralPersons: Math.round(sampled.ruralFamilies * personsPerFamily),
        capUtilizationPct:
          cap.effectiveMaxRuralFamilies > 0
            ? (sampled.ruralFamilies / cap.effectiveMaxRuralFamilies) * 100
            : null,
        exceedsHexCap,
        churchSplit,
        freedomMorale,
        raceComposition: sampled.raceComposition,
        halves: null,
        warnings,
      };
    }
  }

  // Case 3: Empty unedited hex
  const zeroSplit = resolveChurchSplit(createDefaultHexDemographics(0).whole, roundingMode);
  return {
    resolution,
    cap,
    isHalfCustomized: false,
    totalRuralFamilies: 0,
    estimatedRuralPersons: 0,
    capUtilizationPct: cap.effectiveMaxRuralFamilies > 0 ? 0 : null,
    exceedsHexCap: false,
    churchSplit: zeroSplit,
    freedomMorale: computeFreedomMorale(zeroSplit.pooledSerfdom),
    raceComposition: createDefaultRaceComposition(),
    halves: null,
    warnings: [],
  };
}

/**
 * Computes exact, non-overlapping demographic summaries for every domain across
 * 6-mi, 3-mi, and 1-mi territory pieces, half-hex splits (50/50 or customized),
 * finer territory enclaves, finer rural demographic overrides, and direct settlements.
 */
function addMineFreedomToSerfdom(
  counts: SerfdomCounts,
  families: number,
  weight: 0 | 1 | 2 | 3 | null,
): SerfdomCounts {
  if (weight === null || families <= 0) return counts;
  if (weight === 0) return { ...counts, full_serf: counts.full_serf + families };
  if (weight === 1) return { ...counts, two_thirds_serf: counts.two_thirds_serf + families };
  if (weight === 2) return { ...counts, one_third_serf: counts.one_third_serf + families };
  return { ...counts, freeholder: counts.freeholder + families };
}

/** One polygon walk for the Inspector totals and for checking committed edits. */
function visitRuralContributions(
  territories: readonly DomainTerritoryPiece[],
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  roundingMode: RoundingMode,
  validDomainIds: ReadonlySet<string> | null,
  visit: (domainId: string, atom: DemographicAtom, fraction: number) => void,
) {
  // Prepare territory polygon entries by resolution
  const territoryByRes: Record<HexResolutionMiles, TerritoryPolyEntry[]> = {
    6: [],
    3: [],
    1: [],
  };
  for (const piece of territories) {
    if (validDomainIds && !validDomainIds.has(piece.domainId)) continue;
    const entry = makePolyEntry(getTerritoryPiecePolygon(piece, baseConfig, calibration));
    if (!entry) continue;
    territoryByRes[piece.resolution].push({ ...entry, piece });
  }

  // Build demographic atoms across all resolutions
  const demoAtoms = buildDemographicAtoms(hexLayers, baseConfig, calibration, roundingMode);
  // Precompute mutually disjoint carving polygon sets for all (R_t, R_d) combinations
  const emptySet = new Set<string>();
  const demoCarve3Both = buildDisjointCarvingAtResolution(
    3,
    demoAtoms.cellKeysByRes[3],
    territoryByRes[3],
    baseConfig,
    calibration,
  );
  const demoCarve3OnlyT = buildDisjointCarvingAtResolution(
    3,
    emptySet,
    territoryByRes[3],
    baseConfig,
    calibration,
  );
  const demoCarve3OnlyD = buildDisjointCarvingAtResolution(
    3,
    demoAtoms.cellKeysByRes[3],
    [],
    baseConfig,
    calibration,
  );

  const demoCarve1Both = buildDisjointCarvingAtResolution(
    1,
    demoAtoms.cellKeysByRes[1],
    territoryByRes[1],
    baseConfig,
    calibration,
  );
  const demoCarve1OnlyT = buildDisjointCarvingAtResolution(
    1,
    emptySet,
    territoryByRes[1],
    baseConfig,
    calibration,
  );
  const demoCarve1OnlyD = buildDisjointCarvingAtResolution(
    1,
    demoAtoms.cellKeysByRes[1],
    [],
    baseConfig,
    calibration,
  );

  const pickDemoCarve = (
    resT: HexResolutionMiles,
    resD: HexResolutionMiles,
  ): { carve3: readonly PolyEntry[]; carve1: readonly PolyEntry[] } => {
    const tNeeds3 = resT === 6;
    const dNeeds3 = resD === 6;
    const carve3 =
      tNeeds3 && dNeeds3
        ? demoCarve3Both
        : tNeeds3
          ? demoCarve3OnlyT
          : dNeeds3
            ? demoCarve3OnlyD
            : [];

    const tNeeds1 = resT > 1;
    const dNeeds1 = resD > 1;
    const carve1 =
      tNeeds1 && dNeeds1
        ? demoCarve1Both
        : tNeeds1
          ? demoCarve1OnlyT
          : dNeeds1
            ? demoCarve1OnlyD
            : [];

    return { carve3, carve1 };
  };

  // 1. Exact rural population, church, serfdom, and racial mix aggregation (indexed by cellKey, P-03)
  const demoAtomsByResCell: Record<HexResolutionMiles, Map<string, DemographicAtom[]>> = {
    6: new Map(),
    3: new Map(),
    1: new Map(),
  };
  for (const res of [6, 3, 1] as const) {
    const map = demoAtomsByResCell[res];
    for (const atom of demoAtoms.byRes[res]) {
      const bucket = map.get(atom.cellKey);
      if (bucket) bucket.push(atom);
      else map.set(atom.cellKey, [atom]);
    }
  }

  for (const resT of [6, 3, 1] as const) {
    const tList = territoryByRes[resT];
    if (tList.length === 0) continue;

    for (const resD of [6, 3, 1] as const) {
      const atomCellMap = demoAtomsByResCell[resD];
      if (atomCellMap.size === 0) continue;
      const { carve3, carve1 } = pickDemoCarve(resT, resD);

      for (const tEntry of tList) {
        const tCoord = { q: tEntry.piece.q, r: tEntry.piece.r };
        const candidateAtoms =
          resT === resD
            ? (atomCellMap.get(hexKey(tCoord)) ?? [])
            : (() => {
                const matched: DemographicAtom[] = [];
                for (const ov of findIntersectingHexes(tCoord, resT, resD, baseConfig, calibration)) {
                  const bucket = atomCellMap.get(ov.key);
                  if (bucket) matched.push(...bucket);
                }
                return matched;
              })();

        for (const atom of candidateAtoms) {
          if (!boxesOverlap(tEntry.box, atom.box)) continue;
          const clipped = clipConvexPolygon(tEntry.polygon, atom.polygon);
          const interEntry = makePolyEntry(clipped);
          if (!interEntry) continue;

          const effAreaPx2 =
            carve3.length > 0 || carve1.length > 0
              ? computeUncarvedAreaPx2(interEntry, carve3, carve1)
              : interEntry.areaPx2;
          if (effAreaPx2 <= AREA_EPS) continue;

          const fraction = effAreaPx2 / atom.areaPx2;
          visit(tEntry.piece.domainId, atom, fraction);
        }
      }
    }
  }

  return { territoryByRes, demoCarve3OnlyT, demoCarve1OnlyT };
}

/** Measure effective families without recomputing capacities, morale or settlement data. */
export function computeDomainRuralTotals(
  territories: readonly DomainTerritoryPiece[],
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  roundingMode: RoundingMode,
): Map<string, number> {
  const totals = new Map<string, number>();
  visitRuralContributions(
    territories, hexLayers, baseConfig, calibration, roundingMode, null,
    (id, atom, fraction) => {
      totals.set(id, (totals.get(id) ?? 0) + atom.ruralFamilies * fraction);
    },
  );
  return totals;
}

export function computeDomainDemographics(
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  settlements: readonly SettlementRecord[],
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  rules: DemographicRulesConfig,
  mines: readonly MineRecord[] = [],
  miningRules: MiningRulesConfig = DEFAULT_MINING_RULES,
): Map<string, DomainDemographicSummary> {
  const result = new Map<string, DomainDemographicSummary>();
  if (domains.length === 0) return result;

  const personsPerFamily =
    Number.isFinite(rules.personsPerFamily) && rules.personsPerFamily > 0
      ? rules.personsPerFamily
      : 5;
  const roundingMode = rules.churchRoundingMode;
  const validDomainIds = new Set(domains.map((d) => d.id));

  interface DomainAccumulator {
    ruralFamilies: number;
    minerFamilies: number;
    urbanFamilies: number;
    ruralCarryingCapacity: number;
    churchFamilies: number;
    secularFamilies: number;
    pooledSerfdom: SerfdomCounts;
    secularSerfdom: SerfdomCounts;
    churchSerfdom: SerfdomCounts;
    ruralRaceEntries: Array<{ weight: number; composition: RaceComposition }>;
    urbanRaceEntries: Array<{ weight: number; composition: RaceComposition | null | undefined }>;
    warnings: string[];
  }

  const accByDomain = new Map<string, DomainAccumulator>();
  for (const dom of domains) {
    accByDomain.set(dom.id, {
      ruralFamilies: 0,
      minerFamilies: 0,
      urbanFamilies: 0,
      ruralCarryingCapacity: 0,
      churchFamilies: 0,
      secularFamilies: 0,
      pooledSerfdom: createZeroSerfdomCounts(),
      secularSerfdom: createZeroSerfdomCounts(),
      churchSerfdom: createZeroSerfdomCounts(),
      ruralRaceEntries: [],
      urbanRaceEntries: [],
      warnings: [],
    });
  }

  const { territoryByRes, demoCarve3OnlyT, demoCarve1OnlyT } = visitRuralContributions(
    territories, hexLayers, baseConfig, calibration, roundingMode, validDomainIds,
    (domainId, atom, fraction) => {
      const acc = accByDomain.get(domainId)!;
      const contribRural = atom.ruralFamilies * fraction;
      acc.ruralFamilies += contribRural;
      acc.minerFamilies += atom.minerFamilies * fraction;
      acc.churchFamilies += atom.churchFamilies * fraction;
      acc.secularFamilies += atom.secularFamilies * fraction;
      acc.secularSerfdom = addSerfdomCounts(
        acc.secularSerfdom,
        scaleSerfdomCounts(atom.secularSerfdom, fraction),
      );
      acc.churchSerfdom = addSerfdomCounts(
        acc.churchSerfdom,
        scaleSerfdomCounts(atom.churchSerfdom, fraction),
      );
      acc.pooledSerfdom = addSerfdomCounts(
        acc.pooledSerfdom,
        scaleSerfdomCounts(atom.pooledSerfdom, fraction),
      );
      if (contribRural > EPS) {
        acc.ruralRaceEntries.push({
          weight: contribRural,
          composition: atom.raceComposition,
        });
      }
    },
  );

  const capAtoms = buildCapacityAtoms(
    hexLayers,
    domains,
    territories,
    baseConfig,
    calibration,
    rules,
    mines,
  );

  // 2. Exact carrying capacity aggregation (using CapacityAtoms indexed by cellKey, P-03)
  const capAtomsByResCell: Record<HexResolutionMiles, Map<string, CapacityAtom[]>> = {
    6: new Map(),
    3: new Map(),
    1: new Map(),
  };
  for (const res of [6, 3, 1] as const) {
    const map = capAtomsByResCell[res];
    for (const kAtom of capAtoms.byRes[res]) {
      const bucket = map.get(kAtom.cellKey);
      if (bucket) bucket.push(kAtom);
      else map.set(kAtom.cellKey, [kAtom]);
    }
  }

  const capCarve3Both = buildDisjointCarvingAtResolution(
    3,
    capAtoms.cellKeysByRes[3],
    territoryByRes[3],
    baseConfig,
    calibration,
  );
  const capCarve3OnlyK = [
    ...buildDisjointCarvingAtResolution(3, capAtoms.cellKeysByRes[3], [], baseConfig, calibration),
    ...capAtoms.loneHalfPolysByRes[3],
  ];
  const capCarve1Both = buildDisjointCarvingAtResolution(
    1,
    capAtoms.cellKeysByRes[1],
    territoryByRes[1],
    baseConfig,
    calibration,
  );
  const capCarve1OnlyK = [
    ...buildDisjointCarvingAtResolution(1, capAtoms.cellKeysByRes[1], [], baseConfig, calibration),
    ...capAtoms.loneHalfPolysByRes[1],
  ];

  const pickCapCarve = (
    resT: HexResolutionMiles,
    resK: HexResolutionMiles,
  ): { carve3: readonly PolyEntry[]; carve1: readonly PolyEntry[] } => {
    const tNeeds3 = resT === 6;
    const kNeeds3 = resK === 6;
    const carve3 =
      tNeeds3 && kNeeds3
        ? capCarve3Both
        : tNeeds3
          ? demoCarve3OnlyT
          : kNeeds3
            ? capCarve3OnlyK
            : [];

    const tNeeds1 = resT > 1;
    const kNeeds1 = resK > 1;
    const carve1 =
      tNeeds1 && kNeeds1
        ? capCarve1Both
        : tNeeds1
          ? demoCarve1OnlyT
          : kNeeds1
            ? capCarve1OnlyK
            : [];

    return { carve3, carve1 };
  };

  const activeMines = buildActiveMineCapSlots(mines, miningRules);
  const consumedMines = new Set<number>();

  // Iterate finest-first so every mine deducts strictly from its single finest owning atom
  for (const resT of [1, 3, 6] as const) {
    const tList = territoryByRes[resT];
    if (tList.length === 0) continue;

    for (const resK of [1, 3, 6] as const) {
      const capCellMap = capAtomsByResCell[resK];
      if (capCellMap.size === 0) continue;
      const { carve3, carve1 } = pickCapCarve(resT, resK);

      for (const tEntry of tList) {
        const acc = accByDomain.get(tEntry.piece.domainId)!;
        const tCoord = { q: tEntry.piece.q, r: tEntry.piece.r };
        const candidateCaps =
          resT === resK
            ? (capCellMap.get(hexKey(tCoord)) ?? [])
            : (() => {
                const matched: CapacityAtom[] = [];
                for (const ov of findIntersectingHexes(tCoord, resT, resK, baseConfig, calibration)) {
                  const bucket = capCellMap.get(ov.key);
                  if (bucket) matched.push(...bucket);
                }
                return matched;
              })();

        for (const kAtom of candidateCaps) {
          if (!boxesOverlap(tEntry.box, kAtom.box)) continue;
          const clipped = clipConvexPolygon(tEntry.polygon, kAtom.polygon);
          const interEntry = makePolyEntry(clipped);
          if (!interEntry) continue;

          const effAreaPx2 =
            carve3.length > 0 || carve1.length > 0
              ? computeUncarvedAreaPx2(interEntry, carve3, carve1)
              : interEntry.areaPx2;
          if (effAreaPx2 <= AREA_EPS) continue;

          const fraction = effAreaPx2 / kAtom.areaPx2;
          const baseCap = kAtom.carryingCapacity * fraction;
          const localMineSlots =
            activeMines.length > 0
              ? consumeMinesInUncarvedPoly(interEntry, carve3, carve1, activeMines, consumedMines)
              : 0;
          acc.ruralCarryingCapacity +=
            kAtom.isWaterHex || kAtom.hasMaxOverride
              ? baseCap
              : Math.max(0, baseCap - localMineSlots);
        }
      }
    }
  }

  // 3. Direct settlements (urban families & urban racial mix kept strictly separate from rural)
  for (const settlement of settlements) {
    const { domainId } = getSettlementDirectDomain(
      settlement,
      territories,
      validDomainIds,
      baseConfig,
      calibration,
    );
    if (!domainId) continue;
    const acc = accByDomain.get(domainId);
    if (!acc) continue;

    const urbanFam = Number.isFinite(settlement.urbanFamilies)
      ? Math.max(0, Math.floor(settlement.urbanFamilies))
      : 0;
    acc.urbanFamilies += urbanFam;
    if (urbanFam > 0) {
      acc.urbanRaceEntries.push({
        weight: urbanFam,
        composition: settlement.raceComposition,
      });
    }
  }

  // 4. Inspectable per-piece cap warnings (e.g., individual customized half-hexes exceeding cap)
  const inspectedCellsPerDomain = new Map<string, Set<string>>();
  for (const piece of territories) {
    const acc = accByDomain.get(piece.domainId);
    if (!acc) continue;
    const rec = getLayerForResolution(hexLayers, piece.resolution)[
      hexKey({ q: piece.q, r: piece.r })
    ];
    if (!rec?.demographics) continue;

    const sideTag = piece.part.kind === 'half' ? piece.part.side : 'whole';
    const cellId = `${piece.resolution}:${piece.q},${piece.r}:${sideTag}`;
    let seen = inspectedCellsPerDomain.get(piece.domainId);
    if (!seen) {
      seen = new Set();
      inspectedCellsPerDomain.set(piece.domainId, seen);
    }
    if (seen.has(cellId)) continue;
    seen.add(cellId);

    const inspection = inspectHexDemographics({
      coord: { q: piece.q, r: piece.r },
      resolution: piece.resolution,
      hexLayers,
      domains,
      territories,
      baseConfig,
      calibration,
      rules,
      mines,
      miningRules,
    });

    if (inspection.halves && piece.part.kind === 'half' && piece.part.axis === inspection.halves.axis) {
      const sideInspect =
        piece.part.side === 'negative' ? inspection.halves.negative : inspection.halves.positive;
      if (sideInspect.exceedsHalfCap) {
        acc.warnings.push(
          `Hex (${piece.q},${piece.r}) ${formatHexPartLabel(piece.part)} exceeds half-hex cap (${formatCompactNumber(sideInspect.churchSplit.ruralFamilies)} / ${formatCompactNumber(sideInspect.halfMaxRuralFamilies)} fam)`,
        );
      }
    } else if (inspection.halves && piece.part.kind === 'full') {
      for (const side of ['negative', 'positive'] as const) {
        const sideInspect =
          side === 'negative' ? inspection.halves.negative : inspection.halves.positive;
        if (sideInspect.exceedsHalfCap) {
          acc.warnings.push(
            `Hex (${piece.q},${piece.r}) ${formatHexPartLabel({ kind: 'half', axis: inspection.halves.axis, side })} exceeds half-hex cap (${formatCompactNumber(sideInspect.churchSplit.ruralFamilies)} / ${formatCompactNumber(sideInspect.halfMaxRuralFamilies)} fam)`,
          );
        }
      }
    } else if (inspection.exceedsHexCap) {
      acc.warnings.push(
        `Hex (${piece.q},${piece.r}) at ${piece.resolution}-mi exceeds cap (${formatCompactNumber(inspection.totalRuralFamilies)} / ${formatCompactNumber(inspection.cap.effectiveMaxRuralFamilies)} fam)`,
      );
    }
  }

  // 4b. Accumulate Stage 9 coordinate-anchored MineRecord families and freedom morale
  // (ag-cap deductions are applied atom-by-atom in Step 2 above to prevent cross-hex leakage)
  if (mines.length > 0) {
    for (const mine of mines) {
      const n = Number.isFinite(mine.assignedFamilies)
        ? Math.max(0, Math.floor(mine.assignedFamilies))
        : 0;
      if (n <= 0) continue;
      const hit = findDirectDomainAtPoint(
        { x: mine.x, y: mine.y },
        territories,
        baseConfig,
        calibration,
      );
      if (!hit) continue;
      const acc = accByDomain.get(hit.domainId);
      if (!acc) continue;

      acc.minerFamilies += n;
      const weight = getMineFreedomWeight(mine, miningRules);
      acc.pooledSerfdom = addMineFreedomToSerfdom(acc.pooledSerfdom, n, weight);
    }
  }

  // 5. Finalize DomainDemographicSummary objects
  for (const dom of domains) {
    const acc = accByDomain.get(dom.id)!;
    const ruralFamilies = acc.ruralFamilies <= EPS ? 0 : normalizeZero(acc.ruralFamilies);
    const minerFamilies = acc.minerFamilies <= EPS ? 0 : normalizeZero(acc.minerFamilies);
    const piltgarinFamilies =
      getEffectiveDomainType(dom) === 'dwarven'
        ? Math.max(0, Math.round(dom.dwarvenVault?.piltgarinFamilies ?? 0))
        : 0;
    const urbanFamilies = acc.urbanFamilies;
    const totalFamilies = normalizeZero(
      ruralFamilies + minerFamilies + piltgarinFamilies + urbanFamilies,
    );
    const churchFamilies = acc.churchFamilies <= EPS ? 0 : normalizeZero(acc.churchFamilies);
    const secularFamilies = acc.secularFamilies <= EPS ? 0 : normalizeZero(acc.secularFamilies);
    const ruralCarryingCapacity =
      acc.ruralCarryingCapacity <= EPS ? 0 : normalizeZero(acc.ruralCarryingCapacity);

    const capUtilizationPct =
      ruralCarryingCapacity > EPS ? (ruralFamilies / ruralCarryingCapacity) * 100 : null;
    const exceedsCap = ruralFamilies > ruralCarryingCapacity + EPS;

    const warnings = acc.warnings.slice();
    if (exceedsCap) {
      warnings.unshift(
        `Domain rural families (${formatCompactNumber(ruralFamilies)}) exceed carrying capacity (${formatCompactNumber(ruralCarryingCapacity)} fam)`,
      );
    }

    const ruralRaceComposition = mergeWeightedRaceCompositions(acc.ruralRaceEntries);
    const urbanRaceComposition = mergeWeightedRaceCompositions(acc.urbanRaceEntries);
    const totalRaceComposition = mergeWeightedRaceCompositions([
      { weight: ruralFamilies, composition: ruralRaceComposition },
      { weight: urbanFamilies, composition: urbanRaceComposition },
    ]);

    const secularRevenueFreeholderEquiv: SerfdomCounts = {
      full_serf: acc.secularSerfdom.full_serf,
      two_thirds_serf: acc.secularSerfdom.two_thirds_serf,
      one_third_serf: acc.secularSerfdom.one_third_serf,
      freeholder: acc.secularSerfdom.freeholder + churchFamilies,
    };

    result.set(dom.id, {
      domainId: dom.id,
      ruralFamilies,
      minerFamilies,
      ...(piltgarinFamilies > 0 ? { piltgarinFamilies } : {}),
      urbanFamilies,
      totalFamilies,
      estimatedRuralPersons: Math.round(ruralFamilies * personsPerFamily),
      estimatedUrbanPersons: Math.round(urbanFamilies * personsPerFamily),
      estimatedTotalPersons: Math.round(totalFamilies * personsPerFamily),
      ruralCarryingCapacity,
      capUtilizationPct,
      exceedsCap,
      churchFamilies,
      secularFamilies,
      churchSharePct: ruralFamilies > EPS ? (churchFamilies / ruralFamilies) * 100 : 0,
      pooledSerfdom: acc.pooledSerfdom,
      secularSerfdom: acc.secularSerfdom,
      churchSerfdom: acc.churchSerfdom,
      secularRevenueFreeholderEquiv,
      freedomMorale: computeFreedomMorale(acc.pooledSerfdom),
      ruralRaceComposition,
      urbanRaceComposition,
      totalRaceComposition,
      warnings,
    });
  }

  return result;
}

/**
 * Computes exact regional demographic totals across all rural hexes (6-mi / 3-mi / 1-mi
 * with exact inclusion-exclusion carving of finer rural overrides) plus miner households
 * and all urban settlements.
 */
export function computeRegionalDemographicsSummary(
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  settlements: readonly SettlementRecord[],
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  rules: DemographicRulesConfig,
  mines: readonly MineRecord[] = [],
  miningRules: MiningRulesConfig = DEFAULT_MINING_RULES,
): RegionalDemographicsSummary {
  const personsPerFamily =
    Number.isFinite(rules.personsPerFamily) && rules.personsPerFamily > 0
      ? rules.personsPerFamily
      : 5;
  const roundingMode = rules.churchRoundingMode;

  const demoAtoms = buildDemographicAtoms(hexLayers, baseConfig, calibration, roundingMode);
  const capAtoms = buildCapacityAtoms(
    hexLayers,
    domains,
    territories,
    baseConfig,
    calibration,
    rules,
    mines,
  );
  const activeMines = buildActiveMineCapSlots(mines, miningRules);
  const consumedMines = new Set<number>();

  const demoCarve3 = buildDisjointCarvingAtResolution(
    3,
    demoAtoms.cellKeysByRes[3],
    [],
    baseConfig,
    calibration,
  );
  const demoCarve1 = buildDisjointCarvingAtResolution(
    1,
    demoAtoms.cellKeysByRes[1],
    [],
    baseConfig,
    calibration,
  );

  let ruralFamilies = 0;
  let minerFamilies = 0;
  let churchFamilies = 0;
  let pooledSerfdom = createZeroSerfdomCounts();
  const raceEntries: Array<{ weight: number; composition: RaceComposition | null | undefined }> = [];

  for (const res of [6, 3, 1] as const) {
    const carve3 = res === 6 ? demoCarve3 : [];
    const carve1 = res > 1 ? demoCarve1 : [];
    for (const atom of demoAtoms.byRes[res]) {
      const effAreaPx2 =
        carve3.length > 0 || carve1.length > 0
          ? computeUncarvedAreaPx2(atom, carve3, carve1)
          : atom.areaPx2;
      if (effAreaPx2 <= AREA_EPS) continue;

      const fraction = effAreaPx2 / atom.areaPx2;
      const contribRural = atom.ruralFamilies * fraction;
      ruralFamilies += contribRural;
      minerFamilies += atom.minerFamilies * fraction;
      churchFamilies += atom.churchFamilies * fraction;
      pooledSerfdom = addSerfdomCounts(
        pooledSerfdom,
        scaleSerfdomCounts(atom.pooledSerfdom, fraction),
      );
      if (contribRural > EPS) {
        raceEntries.push({ weight: contribRural, composition: atom.raceComposition });
      }
    }
  }

  const capCarve3 = [
    ...buildDisjointCarvingAtResolution(3, capAtoms.cellKeysByRes[3], [], baseConfig, calibration),
    ...capAtoms.loneHalfPolysByRes[3],
  ];
  const capCarve1 = [
    ...buildDisjointCarvingAtResolution(1, capAtoms.cellKeysByRes[1], [], baseConfig, calibration),
    ...capAtoms.loneHalfPolysByRes[1],
  ];

  // Non-terrain-only coarser atoms define the active claimed/populated regional footprint
  const activeFootprint6 = capAtoms.byRes[6].filter((a) => !a.isTerrainOnlyOverride);
  const activeFootprint3 = capAtoms.byRes[3].filter((a) => !a.isTerrainOnlyOverride);

  let ruralCarryingCapacity = 0;
  // Iterate finest-first so every mine deducts strictly from its single finest owning atom
  for (const res of [1, 3, 6] as const) {
    const carve3 = res === 6 ? capCarve3 : [];
    const carve1 = res > 1 ? capCarve1 : [];
    for (const kAtom of capAtoms.byRes[res]) {
      if (kAtom.isTerrainOnlyOverride) {
        // Terrain-only fine overrides only replace carrying capacity where they
        // overlap an existing coarser claimed/populated footprint.
        let coveredAreaPx2 = 0;
        const fineCarve1 = res === 3 ? capCarve1 : [];
        let localMineSlots = 0;
        if (res === 1) {
          for (const parent3 of activeFootprint3) {
            if (!boxesOverlap(kAtom.box, parent3.box)) continue;
            const clipped = makePolyEntry(clipConvexPolygon(kAtom.polygon, parent3.polygon));
            if (!clipped) continue;
            coveredAreaPx2 += clipped.areaPx2;
            if (activeMines.length > 0) {
              localMineSlots += consumeMinesInUncarvedPoly(
                clipped,
                [],
                [],
                activeMines,
                consumedMines,
              );
            }
          }
          for (const parent6 of activeFootprint6) {
            if (!boxesOverlap(kAtom.box, parent6.box)) continue;
            const clipped = makePolyEntry(clipConvexPolygon(kAtom.polygon, parent6.polygon));
            if (!clipped) continue;
            coveredAreaPx2 +=
              activeFootprint3.length > 0
                ? computeUncarvedAreaPx2(clipped, activeFootprint3, [])
                : clipped.areaPx2;
            if (activeMines.length > 0) {
              localMineSlots += consumeMinesInUncarvedPoly(
                clipped,
                activeFootprint3,
                [],
                activeMines,
                consumedMines,
              );
            }
          }
        } else {
          for (const parent6 of activeFootprint6) {
            if (!boxesOverlap(kAtom.box, parent6.box)) continue;
            const clipped = makePolyEntry(clipConvexPolygon(kAtom.polygon, parent6.polygon));
            if (!clipped) continue;
            coveredAreaPx2 +=
              fineCarve1.length > 0
                ? computeUncarvedAreaPx2(clipped, [], fineCarve1)
                : clipped.areaPx2;
            if (activeMines.length > 0) {
              localMineSlots += consumeMinesInUncarvedPoly(
                clipped,
                [],
                fineCarve1,
                activeMines,
                consumedMines,
              );
            }
          }
        }
        if (coveredAreaPx2 > AREA_EPS && kAtom.carryingCapacity > EPS) {
          const atomCap = kAtom.carryingCapacity * Math.min(1, coveredAreaPx2 / kAtom.areaPx2);
          ruralCarryingCapacity +=
            kAtom.isWaterHex || kAtom.hasMaxOverride
              ? atomCap
              : Math.max(0, atomCap - localMineSlots);
        }
        continue;
      }

      const effAreaPx2 =
        carve3.length > 0 || carve1.length > 0
          ? computeUncarvedAreaPx2(kAtom, carve3, carve1)
          : kAtom.areaPx2;
      if (effAreaPx2 <= AREA_EPS) continue;

      const fraction = effAreaPx2 / kAtom.areaPx2;
      const atomCap = kAtom.carryingCapacity * fraction;
      const localMineSlots =
        activeMines.length > 0
          ? consumeMinesInUncarvedPoly(kAtom, carve3, carve1, activeMines, consumedMines)
          : 0;
      ruralCarryingCapacity +=
        kAtom.isWaterHex || kAtom.hasMaxOverride
          ? atomCap
          : Math.max(0, atomCap - localMineSlots);
    }
  }

  let urbanFamilies = 0;
  for (const settlement of settlements) {
    const uFam = Number.isFinite(settlement.urbanFamilies)
      ? Math.max(0, Math.floor(settlement.urbanFamilies))
      : 0;
    urbanFamilies += uFam;
    if (uFam > 0) {
      raceEntries.push({ weight: uFam, composition: settlement.raceComposition });
    }
  }

  if (mines.length > 0) {
    for (const mine of mines) {
      const n = Number.isFinite(mine.assignedFamilies)
        ? Math.max(0, Math.floor(mine.assignedFamilies))
        : 0;
      if (n <= 0) continue;
      minerFamilies += n;
      const weight = getMineFreedomWeight(mine, miningRules);
      pooledSerfdom = addMineFreedomToSerfdom(pooledSerfdom, n, weight);
    }
  }

  let piltgarinFamilies = 0;
  for (const dom of domains) {
    if (getEffectiveDomainType(dom) === 'dwarven') {
      const pf = dom.dwarvenVault?.piltgarinFamilies ?? 0;
      if (Number.isFinite(pf) && pf > 0) {
        piltgarinFamilies += Math.round(pf);
      }
    }
  }

  ruralFamilies = ruralFamilies <= EPS ? 0 : normalizeZero(ruralFamilies);
  minerFamilies = minerFamilies <= EPS ? 0 : normalizeZero(minerFamilies);
  churchFamilies = churchFamilies <= EPS ? 0 : normalizeZero(churchFamilies);
  ruralCarryingCapacity = ruralCarryingCapacity <= EPS ? 0 : normalizeZero(ruralCarryingCapacity);
  const totalFamilies = normalizeZero(
    ruralFamilies + minerFamilies + piltgarinFamilies + urbanFamilies,
  );

  return {
    ruralFamilies,
    minerFamilies,
    ...(piltgarinFamilies > 0 ? { piltgarinFamilies } : {}),
    urbanFamilies,
    totalFamilies,
    estimatedTotalPersons: Math.round(totalFamilies * personsPerFamily),
    ruralCarryingCapacity,
    capUtilizationPct:
      ruralCarryingCapacity > EPS ? (ruralFamilies / ruralCarryingCapacity) * 100 : null,
    churchFamilies,
    churchSharePct: ruralFamilies > EPS ? (churchFamilies / ruralFamilies) * 100 : 0,
    freedomMorale: computeFreedomMorale(pooledSerfdom),
    totalRaceComposition: mergeWeightedRaceCompositions(raceEntries),
  };
}

function buildOverlaySample(
  ruralFamilies: number,
  maxRuralFamilies: number,
  pooledSerfdom: SerfdomCounts,
  churchSharePct: number,
): HexOverlayDemographicSample {
  const morale = computeFreedomMorale(pooledSerfdom);
  return {
    ruralFamilies: ruralFamilies <= EPS ? 0 : normalizeZero(ruralFamilies),
    maxRuralFamilies: maxRuralFamilies <= EPS ? 0 : normalizeZero(maxRuralFamilies),
    capUtilizationPct:
      maxRuralFamilies > EPS ? (ruralFamilies / maxRuralFamilies) * 100 : null,
    averageFreedom: morale.averageFreedom,
    moraleModifier: morale.moraleModifier,
    churchSharePct: ruralFamilies > EPS ? churchSharePct : 0,
  };
}

/**
 * Fast O(1) demographic sampler for Canvas 2D thematic overlays (`pop_density`,
 * `freedom`, `church_share`) across 6-mi, 3-mi, and 1-mi zoom levels.
 * Uses exact polygon intersections against the 1–3 overlapping coarser hexes
 * for inherited fine hexes so straddling boundary cells match `inspectHexDemographics`.
 */
export function evaluateHexOverlayDemographicsFast(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  hexLayers: MultiscaleHexLayers,
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  rules: DemographicRulesConfig,
  mines: readonly MineRecord[] = [],
  miningRules: MiningRulesConfig = DEFAULT_MINING_RULES,
): {
  whole: HexOverlayDemographicSample;
  halfSplit?: {
    axis: HexSplitAxis;
    negative: HexOverlayDemographicSample;
    positive: HexOverlayDemographicSample;
  };
} | null {
  const q = normalizeZero(coord.q);
  const r = normalizeZero(coord.r);
  const roundingMode = rules.churchRoundingMode;

  const direct = getLayerForResolution(hexLayers, resolution)[hexKey({ q, r })];
  if (direct?.demographics) {
    const demo = direct.demographics;
    const capHexRecord = resolveHexRecordForCap({ q, r }, resolution, hexLayers, baseConfig, calibration);
    const cap = computeHexCarryingCapacity({
      coord: { q, r },
      resolution,
      hexRecord: capHexRecord,
      hexLayers,
      domains,
      territories,
      baseConfig,
      calibration,
      rules,
      mines,
      miningRules,
    });

    if (demo.halfOverrides) {
      const { axis } = demo.halfOverrides;
      const domainById = getDomainMapCached(domains);
      const directPieces = getDirectTerritoriesInHex({ q, r }, resolution, territories);
      const cfg = gridConfigForResolution(baseConfig, resolution);
      const hexCenter = hexToImagePoint({ q, r }, cfg, calibration);
      const fullVerts = getHexVertices({ q, r }, cfg, calibration);
      const hexMines =
        mines.length > 0 ? getMinesInHex(mines, { q, r }, baseConfig, resolution, calibration) : [];
      const legacyHexMiners = safeNonNeg(capHexRecord.demographics?.minerFamilies);

      const computeHalfMax = (side: HexHalfSide): number => {
        if (
          demo.classificationOverride != null ||
          demo.maxRuralFamiliesOverride != null ||
          cap.isWaterHex
        ) {
          return cap.effectiveMaxRuralFamilies / 2;
        }
        const piece =
          directPieces.find(
            (p) => p.part.kind === 'half' && p.part.axis === axis && p.part.side === side,
          ) ?? directPieces.find((p) => p.part.kind === 'full');
        let dom = piece ? domainById.get(piece.domainId) : undefined;
        if (!dom && resolution < 6 && territories.length > 0) {
          const halfPoly = getHexPartPolygon(fullVerts, hexCenter, { kind: 'half', axis, side });
          if (halfPoly.length >= 3) {
            let cx = 0;
            let cy = 0;
            for (const pt of halfPoly) {
              cx += pt.x;
              cy += pt.y;
            }
            const hit = findDirectDomainAtPoint(
              { x: cx / halfPoly.length, y: cy / halfPoly.length },
              territories.filter((p) => p.resolution > resolution),
              baseConfig,
              calibration,
            );
            if (hit) dom = domainById.get(hit.domainId);
          }
        }
        const sideBaseCap = dom
          ? getDomainCapSpec(dom, rules).baseCapPer6Mi
          : safeNonNeg(rules.growthLimitsPer6Mi[capHexRecord.civilized ? 'civilized' : 'outlands']);
        const littoralFactor = 1 + cap.littoralBonusHexUnits;
        const halfGross =
          sideBaseCap * cap.areaScaleFactor * littoralFactor * cap.riverMultiplier * 0.5;
        let sideMineSlots = legacyHexMiners * 0.5;
        for (const m of hexMines) {
          if (resolveHalfSideForPoint({ x: m.x, y: m.y }, hexCenter, axis) === side) {
            sideMineSlots += getMineAgCapSlotsDeducted(m, miningRules);
          }
        }
        return Math.max(0, roundToTwo(halfGross - sideMineSlots));
      };

      const negHalfMax = computeHalfMax('negative');
      const posHalfMax = computeHalfMax('positive');
      const negSplit = resolveChurchSplit(demo.halfOverrides.negative, roundingMode);
      const posSplit = resolveChurchSplit(demo.halfOverrides.positive, roundingMode);

      const totalRural = negSplit.ruralFamilies + posSplit.ruralFamilies;
      const totalChurch = negSplit.churchFamilies + posSplit.churchFamilies;
      const pooledSerfdom = addSerfdomCounts(negSplit.pooledSerfdom, posSplit.pooledSerfdom);

      return {
        whole: buildOverlaySample(
          totalRural,
          cap.effectiveMaxRuralFamilies,
          pooledSerfdom,
          totalRural > 0 ? (totalChurch / totalRural) * 100 : 0,
        ),
        halfSplit: {
          axis,
          negative: buildOverlaySample(
            negSplit.ruralFamilies,
            negHalfMax,
            negSplit.pooledSerfdom,
            negSplit.effectiveChurchSharePct,
          ),
          positive: buildOverlaySample(
            posSplit.ruralFamilies,
            posHalfMax,
            posSplit.pooledSerfdom,
            posSplit.effectiveChurchSharePct,
          ),
        },
      };
    }

    const split = resolveChurchSplit(demo.whole, roundingMode);
    return {
      whole: buildOverlaySample(
        split.ruralFamilies,
        cap.effectiveMaxRuralFamilies,
        split.pooledSerfdom,
        split.effectiveChurchSharePct,
      ),
    };
  }

  if (resolution === 6) {
    return null;
  }

  // Inherited at 3-mi or 1-mi: exact O(1) polygon intersection against overlapping coarser hexes
  const inherited = sampleInheritedDemographicsForHex(
    { q, r },
    resolution,
    hexLayers,
    baseConfig,
    calibration,
    roundingMode,
  );
  if (!inherited) {
    return null;
  }

  const capHexRecord = resolveHexRecordForCap({ q, r }, resolution, hexLayers, baseConfig, calibration);
  const cap = computeHexCarryingCapacity({
    coord: { q, r },
    resolution,
    hexRecord: capHexRecord,
    hexLayers,
    domains,
    territories,
    baseConfig,
    calibration,
    rules,
    mines,
    miningRules,
  });

  const churchSharePct =
    inherited.ruralFamilies > EPS
      ? (inherited.churchFamilies / inherited.ruralFamilies) * 100
      : 0;

  return {
    whole: buildOverlaySample(
      inherited.ruralFamilies,
      cap.effectiveMaxRuralFamilies,
      inherited.pooledSerfdom,
      churchSharePct,
    ),
  };
}
