import {
  getLayerForResolution,
  hexKey,
  parseHexKey,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
  type TerrainType,
} from '../campaign/hexData';
import {
  computeSettlementUrbanRevenue,
  getFeaturesInHex,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  getHexVertices,
  hexToImagePoint,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import {
  gridConfigForResolution,
  resolveOverlayRecordFast,
} from '../geometry/multiscale';
import {
  boxesOverlap,
  clipConvexPolygon,
  getHexPartPolygon,
  type HexHalfSide,
  type HexSplitAxis,
} from '../geometry/polygonIntersection';
import {
  findDirectDomainAtPoint,
  getSettlementDirectDomain,
  getTerritoryPiecePolygon,
  sanitizeDomainFiscalSettings,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import type { DemographicRulesConfig, SerfdomCounts } from './demographicTypes';
import {
  buildDemographicAtoms,
  buildDisjointCarvingAtResolution,
  computeUncarvedAreaPx2,
  makePolyEntry,
  resolveChurchSplit,
  sampleInheritedDemographicsForHex,
  type PolyEntry,
  type TerritoryPolyEntry,
} from './demographics';
import {
  DEFAULT_DOMAIN_FISCAL_SETTINGS,
  STRONGHOLD_MAINTENANCE_RATE_MONTHLY,
  createDefaultHexLandValueData,
  type DomainFiscalLedger,
  type DomainFiscalSettings,
  type HexLandValueBreakdown,
  type HexLandValueData,
  type HexOreMode,
  type HexOverlayEconomyResult,
  type HexOverlayEconomySample,
  type HexRuralFiscalContribution,
  type JjOreGrade,
  type SerfFreeholderEquivalence,
  type SettlementFiscalLineItem,
  type TerrainLandValueDice,
} from './economyTypes';

// Re-export all Stage 10 economic contracts and constants
export * from './economyTypes';

const EPS = 1e-9;
const AREA_EPS = 1e-6;

const PRECIOUS_ORE_REGEX =
  /\b(gold|gem|gems|gemstone|gemstones|diamond|ruby|emerald|sapphire|jewel|precious)\b/i;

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

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value - Math.round(value)) < 1e-6) {
    return String(Math.round(value));
  }
  return Number(value.toFixed(2)).toString();
}

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG (FNV-1a 32-bit + Mulberry32)
// ---------------------------------------------------------------------------

function hashFnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 1. Hex Land Value Dice, Seeded Roll & Evaluation (RULES.md §3.2)
// ---------------------------------------------------------------------------

/**
 * Returns the C1028 Terrain × River Land Value dice specification (RULES.md §3.2; BtA p. 177).
 * - `water`: `null` (0 gp/fam)
 * - Any non-water terrain + `hasRiver`: `2d3+3` (overrides base terrain dice)
 * - `farmland | plains | forest | dense_forest | scrubland` (or unset + `civilized`): `3d3`
 * - `hills | jungle | marsh`: `2d4`
 * - `wasteland | desert | mountains | tundra`: `2d3`
 * - Unset (`terrain === null && !hasRiver && !civilized`): `null`
 */
export function getTerrainLandValueDice(
  terrain: TerrainType | null,
  hasRiver: boolean,
  civilized = false,
): TerrainLandValueDice | null {
  if (terrain === 'water') {
    return null;
  }

  if (hasRiver) {
    return {
      count: 2,
      sides: 3,
      bonus: 3,
      label: '2d3+3',
      min: 5,
      max: 9,
      expected: 7,
      isRiverOverride: true,
    };
  }

  if (terrain === null) {
    if (civilized) {
      return {
        count: 3,
        sides: 3,
        bonus: 0,
        label: '3d3',
        min: 3,
        max: 9,
        expected: 6,
        isRiverOverride: false,
      };
    }
    return null;
  }

  switch (terrain) {
    case 'farmland':
    case 'plains':
    case 'forest':
    case 'dense_forest':
    case 'scrubland':
      return {
        count: 3,
        sides: 3,
        bonus: 0,
        label: '3d3',
        min: 3,
        max: 9,
        expected: 6,
        isRiverOverride: false,
      };

    case 'hills':
    case 'jungle':
    case 'marsh':
      return {
        count: 2,
        sides: 4,
        bonus: 0,
        label: '2d4',
        min: 2,
        max: 8,
        expected: 5,
        isRiverOverride: false,
      };

    case 'wasteland':
    case 'desert':
    case 'mountains':
    case 'tundra':
      return {
        count: 2,
        sides: 3,
        bonus: 0,
        label: '2d3',
        min: 2,
        max: 6,
        expected: 4,
        isRiverOverride: false,
      };
  }
}

/**
 * Deterministically rolls base hex Land Value using FNV-1a + Mulberry32 seeded by
 * `${seed ?? 0}:${resolution}:${coord.q},${coord.r}`. Returns `null` for water or
 * completely unset non-civilized hexes.
 */
export function rollHexLandValue(params: {
  terrain: TerrainType | null;
  hasRiver: boolean;
  civilized?: boolean;
  coord: AxialCoord;
  resolution: HexResolutionMiles;
  seed?: number | string;
}): { baseRoll: number; rolledFormula: string; diceRolls: number[] } | null {
  const dice = getTerrainLandValueDice(
    params.terrain,
    params.hasRiver,
    Boolean(params.civilized),
  );
  if (!dice) {
    return null;
  }

  const q = normalizeZero(params.coord.q);
  const r = normalizeZero(params.coord.r);
  const seedInput = `${params.seed ?? 0}:${params.resolution}:${q},${r}`;
  const rng = mulberry32(hashFnv1a32(seedInput));

  const diceRolls: number[] = [];
  let sum = 0;
  for (let i = 0; i < dice.count; i++) {
    const roll = Math.floor(rng() * dice.sides) + 1;
    diceRolls.push(roll);
    sum += roll;
  }

  return {
    baseRoll: sum + dice.bonus,
    rolledFormula: dice.label,
    diceRolls,
  };
}

/**
 * Infers Judges Journal p. 63 ore grade (`'precious'` vs `'standard'`) from
 * `valuable:ore` GeoFeatureRecord names, notes, and tags.
 */
export function inferOreGradeFromFeatures(
  oreFeatures: readonly GeoFeatureRecord[],
): JjOreGrade {
  for (const feature of oreFeatures) {
    if (PRECIOUS_ORE_REGEX.test(feature.name)) {
      return 'precious';
    }
    if (PRECIOUS_ORE_REGEX.test(feature.notes)) {
      return 'precious';
    }
    if (feature.tags.some((tag) => PRECIOUS_ORE_REGEX.test(tag))) {
      return 'precious';
    }
  }
  return 'standard';
}

/**
 * Resolves effective `(terrain, hasRiver, civilized)` and `HexLandValueData` (with
 * coarser-layer inheritance from `1m -> 3m -> 6m` via hex center projection).
 */
function resolveHexTerrainAndLandValue(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  hexLayers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): {
  terrain: TerrainType | null;
  hasRiver: boolean;
  civilized: boolean;
  lvData: HexLandValueData;
  isInherited: boolean;
} {
  const cleanCoord: AxialCoord = { q: normalizeZero(coord.q), r: normalizeZero(coord.r) };
  const key = hexKey(cleanCoord);
  const direct = getLayerForResolution(hexLayers, resolution)[key] ?? null;

  // Fast terrain/river/civilized resolution: direct record first, falling back to coarser parent
  // if no direct record exists OR if direct record left terrain/river/civilized all unset.
  let terrain: TerrainType | null = direct?.terrain ?? null;
  let hasRiver = Boolean(direct?.hasRiver);
  let civilized = Boolean(direct?.civilized);

  if (!direct || (terrain === null && !hasRiver && !civilized && resolution < 6)) {
    const resolved = resolveOverlayRecordFast(
      cleanCoord,
      resolution,
      hexLayers,
      baseConfig,
      calibration,
    );
    if (!direct && resolved) {
      terrain = resolved.record.terrain;
      hasRiver = resolved.record.hasRiver;
      civilized = resolved.record.civilized;
    } else if (direct && resolution < 6) {
      const center = hexToImagePoint(
        cleanCoord,
        gridConfigForResolution(baseConfig, resolution),
        calibration,
      );
      let parentRec: HexRecord | null = null;
      if (resolution === 1 && Object.keys(hexLayers.hexes3mi).length > 0) {
        const p3 = imagePointToHex(center, gridConfigForResolution(baseConfig, 3), calibration);
        parentRec = hexLayers.hexes3mi[hexKey(p3)] ?? null;
      }
      if (!parentRec && Object.keys(hexLayers.hexes6mi).length > 0) {
        const p6 = imagePointToHex(center, gridConfigForResolution(baseConfig, 6), calibration);
        parentRec = hexLayers.hexes6mi[hexKey(p6)] ?? null;
      }
      if (parentRec) {
        terrain = parentRec.terrain;
        hasRiver = parentRec.hasRiver;
        civilized = parentRec.civilized;
      }
    }
  }

  // Land value data resolution: direct first, then coarser layer (1m -> 3m -> 6m) at hex center
  if (direct?.landValue != null) {
    return {
      terrain,
      hasRiver,
      civilized,
      lvData: direct.landValue,
      isInherited: false,
    };
  }

  if (resolution < 6) {
    const center = hexToImagePoint(
      cleanCoord,
      gridConfigForResolution(baseConfig, resolution),
      calibration,
    );

    if (resolution === 1 && Object.keys(hexLayers.hexes3mi).length > 0) {
      const p3 = imagePointToHex(center, gridConfigForResolution(baseConfig, 3), calibration);
      const rec3 = hexLayers.hexes3mi[hexKey(p3)];
      if (rec3?.landValue != null) {
        return {
          terrain,
          hasRiver,
          civilized,
          lvData: rec3.landValue,
          isInherited: true,
        };
      }
    }

    if (Object.keys(hexLayers.hexes6mi).length > 0) {
      const p6 = imagePointToHex(center, gridConfigForResolution(baseConfig, 6), calibration);
      const rec6 = hexLayers.hexes6mi[hexKey(p6)];
      if (rec6?.landValue != null) {
        return {
          terrain,
          hasRiver,
          civilized,
          lvData: rec6.landValue,
          isInherited: true,
        };
      }
    }
  }

  return {
    terrain,
    hasRiver,
    civilized,
    lvData: createDefaultHexLandValueData(),
    isInherited: false,
  };
}

/**
 * Evaluates a hex's full inspectable Land Value breakdown (RULES.md §3.2):
 * Terrain × River base dice (rolled or expected) -> Wasteland penalty (JJ p. 66) ->
 * Ore bonus when `oreMode === 'jj_lv_bonus'` (JJ p. 63) -> Land Improvement (RR p. 341;
 * BtA p. 183, cap 9) -> optional non-destructive GM `landValueOverride`.
 */
export function evaluateHexLandValue(params: {
  coord: AxialCoord;
  resolution: HexResolutionMiles;
  hexLayers: MultiscaleHexLayers;
  features: readonly GeoFeatureRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
}): HexLandValueBreakdown {
  const { coord, resolution, hexLayers, features, baseConfig, calibration } = params;
  const cleanCoord: AxialCoord = { q: normalizeZero(coord.q), r: normalizeZero(coord.r) };

  const { terrain, hasRiver, civilized, lvData, isInherited } = resolveHexTerrainAndLandValue(
    cleanCoord,
    resolution,
    hexLayers,
    baseConfig,
    calibration,
  );

  const hexFeatures =
    features.length > 0
      ? getFeaturesInHex(features, cleanCoord, baseConfig, resolution, calibration)
      : [];

  let wastelandCount = 0;
  const oreFeatures: GeoFeatureRecord[] = [];
  for (const f of hexFeatures) {
    if (f.subtypeId === 'dangerous:wasteland') {
      wastelandCount += 1;
    } else if (f.subtypeId === 'valuable:ore') {
      oreFeatures.push(f);
    }
  }

  const dice = getTerrainLandValueDice(terrain, hasRiver, civilized);
  const isWater = terrain === 'water';
  const diceFormula = isWater ? '0 (Water)' : (dice?.label ?? 'Unset');
  const isRiverOverride = dice?.isRiverOverride ?? false;
  const oreMode: HexOreMode = lvData.oreMode === 'jj_lv_bonus' ? 'jj_lv_bonus' : 'bta_mines';
  const improvementBonusRequested = clamp(Math.round(safeNonNeg(lvData.improvementBonus)), 0, 3);
  const isOverridden =
    lvData.landValueOverride !== null &&
    lvData.landValueOverride !== undefined &&
    Number.isFinite(lvData.landValueOverride);

  if (isWater) {
    const effectiveLV = isOverridden ? normalizeZero(Math.max(0, lvData.landValueOverride!)) : 0;
    const formulaSummary = isOverridden
      ? `0 (Water) -> GM Override: ${formatCompact(effectiveLV)} gp/fam`
      : '0 (Water)';

    return {
      dice: null,
      diceFormula: '0 (Water)',
      isRiverOverride: false,
      isRolled: false,
      baseValue: 0,
      wastelandCount,
      wastelandPenalty: 0,
      oreMode,
      oreFeatureCount: oreFeatures.length,
      oreGrade: null,
      oreBonus: 0,
      improvementBonusRequested,
      improvementBonusApplied: 0,
      computedLV: 0,
      effectiveLV,
      isOverridden,
      isInherited,
      formulaSummary,
      sourceRef: 'BtA p. 177; RULES.md §3.2',
    };
  }

  const isRolled =
    lvData.baseRoll !== null &&
    lvData.baseRoll !== undefined &&
    Number.isFinite(lvData.baseRoll);
  const baseValue = normalizeZero(
    isRolled ? Math.max(0, lvData.baseRoll!) : (dice?.expected ?? 0),
  );

  // 1. Wasteland penalty (JJ p. 66): -1 per Wasteland feature, minimum 3; never raises base <= 3
  let afterWasteland = baseValue;
  if (baseValue > 0 && wastelandCount > 0) {
    afterWasteland = baseValue <= 3 ? baseValue : Math.max(3, baseValue - wastelandCount);
  }
  const wastelandPenalty = normalizeZero(afterWasteland - baseValue);

  // 2. Ore bonus (RULES.md §3.2; JJ p. 63)
  let oreGrade: JjOreGrade | null = null;
  let afterOre = afterWasteland;
  if (oreMode === 'jj_lv_bonus' && oreFeatures.length > 0) {
    oreGrade =
      lvData.jjOreGrade === 'precious' || lvData.jjOreGrade === 'standard'
        ? lvData.jjOreGrade
        : inferOreGradeFromFeatures(oreFeatures);
    afterOre =
      oreGrade === 'precious'
        ? Math.max(7, afterWasteland + 2)
        : Math.max(5, afterWasteland + 1);
  }
  const oreBonus = normalizeZero(afterOre - afterWasteland);

  // 3. Land improvement (RR p. 341; BtA p. 183): +0..+3, capped never above 9
  let afterImp = afterOre;
  if (afterOre < 9 && !(baseValue === 0 && oreBonus === 0)) {
    afterImp = Math.min(9, afterOre + improvementBonusRequested);
  }
  const improvementBonusApplied = normalizeZero(afterImp - afterOre);

  const computedLV = normalizeZero(afterImp);
  const effectiveLV = isOverridden
    ? normalizeZero(Math.max(0, lvData.landValueOverride!))
    : computedLV;

  // Build concise inspectable formula summary & source citations
  const baseLabel = isRolled
    ? `${formatCompact(baseValue)} (rolled ${lvData.rolledFormula ?? diceFormula})`
    : dice
      ? `${formatCompact(baseValue)} (${dice.label} avg)`
      : '0 (unset)';
  const parts: string[] = [baseLabel];
  if (wastelandPenalty < 0) {
    parts.push(
      `${formatCompact(wastelandPenalty)} wasteland (${wastelandCount})`,
    );
  }
  if (oreBonus > 0) {
    parts.push(`+${formatCompact(oreBonus)} ore (${oreGrade})`);
  }
  if (improvementBonusApplied > 0) {
    parts.push(`+${formatCompact(improvementBonusApplied)} imp`);
  }

  let formulaSummary = `${parts.join(' ')} = ${formatCompact(computedLV)} gp/fam`;
  if (isOverridden) {
    formulaSummary += ` [Override: ${formatCompact(effectiveLV)} gp/fam]`;
  }

  const refs: string[] = ['BtA p. 177', 'RULES.md §3.2'];
  if (wastelandCount > 0) refs.push('JJ p. 66');
  if (oreBonus > 0) refs.push('JJ p. 63');
  if (improvementBonusApplied > 0) refs.push('RR p. 341', 'BtA p. 183');

  return {
    dice,
    diceFormula,
    isRiverOverride,
    isRolled,
    baseValue,
    wastelandCount,
    wastelandPenalty,
    oreMode,
    oreFeatureCount: oreFeatures.length,
    oreGrade,
    oreBonus,
    improvementBonusRequested,
    improvementBonusApplied,
    computedLV,
    effectiveLV,
    isOverridden,
    isInherited,
    formulaSummary,
    sourceRef: refs.join('; '),
  };
}

// ---------------------------------------------------------------------------
// 2. Serf vs. Freeholder Equivalence & Church Landlord Readout (RULES.md §3.7)
// ---------------------------------------------------------------------------

/**
 * Converts secular-lord 4-category serfdom counts + church family count into exact
 * serf-equivalent and freeholder-equivalent family totals (RULES.md §3.7):
 * - `serfEquivalent = full + (2/3)*two_thirds + (1/3)*one_third`
 * - `freeholderEquivalent = (1/3)*two_thirds + (2/3)*one_third + free + churchFamilies`
 * Guarantees `serfEquivalent + freeholderEquivalent === ruralFamilies` with zero drift.
 */
export function computeSerfFreeholderEquivalence(
  secularSerfdom: SerfdomCounts,
  churchFamilies: number,
): SerfFreeholderEquivalence {
  const full = safeNonNeg(secularSerfdom.full_serf);
  const twoThirds = safeNonNeg(secularSerfdom.two_thirds_serf);
  const oneThird = safeNonNeg(secularSerfdom.one_third_serf);
  const free = safeNonNeg(secularSerfdom.freeholder);
  const church = safeNonNeg(churchFamilies);

  const secularFamilies = normalizeZero(full + twoThirds + oneThird + free);
  const ruralFamilies = normalizeZero(secularFamilies + church);
  const serfEquivalent = normalizeZero(full + (2 * twoThirds + oneThird) / 3);
  const freeholderEquivalent = normalizeZero(Math.max(0, ruralFamilies - serfEquivalent));

  return {
    ruralFamilies,
    secularFamilies,
    churchFamilies: normalizeZero(church),
    serfEquivalent,
    freeholderEquivalent,
  };
}

/**
 * Computes church-estate peasants' serf-equivalent and freeholder-equivalent totals
 * from the church families' own 4-category serfdom distribution (RULES.md §3.7).
 */
export function computeChurchSerfEquivalent(churchSerfdom: SerfdomCounts): {
  churchFamilies: number;
  churchSerfEquivalent: number;
  churchFreeholderEquivalent: number;
} {
  const full = safeNonNeg(churchSerfdom.full_serf);
  const twoThirds = safeNonNeg(churchSerfdom.two_thirds_serf);
  const oneThird = safeNonNeg(churchSerfdom.one_third_serf);
  const free = safeNonNeg(churchSerfdom.freeholder);

  const churchFamilies = normalizeZero(full + twoThirds + oneThird + free);
  const churchSerfEquivalent = normalizeZero(full + (2 * twoThirds + oneThird) / 3);
  const churchFreeholderEquivalent = normalizeZero(
    Math.max(0, churchFamilies - churchSerfEquivalent),
  );

  return {
    churchFamilies,
    churchSerfEquivalent,
    churchFreeholderEquivalent,
  };
}

// ---------------------------------------------------------------------------
// 3. Multiscale Domain Fiscal Ledger Engine (ACKS II RR p. 341–352; JJ p. 406)
// ---------------------------------------------------------------------------

/**
 * Converts a domain's configured fiscal settings into the rate input expected
 * by `computeSettlementUrbanRevenue`, ensuring settlement cards and the domain
 * fiscal ledger always evaluate urban income with identical rates.
 */
export function getSettlementFiscalRatesForDomain(
  domain?: Pick<DomainRecord, 'fiscal'> | null,
): {
  taxRateGp: number;
  liturgiesRateGp: number;
  garrisonRateGp: number;
  titheRateGp: number;
  upkeepRateGp: number;
} {
  const fiscal = sanitizeDomainFiscalSettings(domain?.fiscal);
  return {
    taxRateGp: fiscal.defaultUrbanTaxRateGp,
    liturgiesRateGp: fiscal.liturgyRateGp,
    garrisonRateGp: fiscal.garrisonRateGp,
    titheRateGp: fiscal.titheRateGp,
    upkeepRateGp: fiscal.upkeepRateGp,
  };
}

interface DomainLedgerAccumulator {
  domainId: string;
  fiscal: DomainFiscalSettings;
  ruralFamilies: number;
  secularRuralFamilies: number;
  churchRuralFamilies: number;
  serfEquivalent: number;
  freeholderEquivalent: number;
  minerFamilies: number;
  urbanFamilies: number;
  /** Urban families in included settlements meeting the >= 75 family urban fiscal threshold (RR p. 352). */
  fiscalUrbanFamilies: number;
  domainPaidLiturgyUrbanFamilies: number;
  ruralLandRevenueGp: number;
  urbanServiceRevenueGp: number;
  urbanTaxRevenueGp: number;
  tradeRevenueGp: number;
  monopolyRevenueGp: number;
  freeholderXpAdjustmentGp: number;
  churchSerfEquivalent: number;
  churchFreeholderEquivalent: number;
  churchEstateRevenueGp: number;
  includedSettlements: SettlementFiscalLineItem[];
  excludedFreeCities: SettlementFiscalLineItem[];
  ruralContributions: HexRuralFiscalContribution[];
}

/**
 * Computes exact, non-overlapping monthly fiscal ledgers for every domain across
 * 6-mi, 3-mi, and 1-mi territory pieces, full/half-hex splits (50/50 or customized
 * `halfOverrides`), finer enclaves, finer demographic overrides, direct settlements,
 * free cities, ecclesiastical estates side-readout, stronghold maintenance, and XP income.
 */
export function computeDomainEconomies(params: {
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules: DemographicRulesConfig;
}): Map<string, DomainFiscalLedger> {
  const {
    domains,
    territories,
    settlements,
    features,
    hexLayers,
    baseConfig,
    calibration,
    demographicRules,
  } = params;

  const result = new Map<string, DomainFiscalLedger>();
  if (domains.length === 0) return result;

  const validDomainIds = new Set(domains.map((d) => d.id));
  const accByDomain = new Map<string, DomainLedgerAccumulator>();

  for (const domain of domains) {
    accByDomain.set(domain.id, {
      domainId: domain.id,
      fiscal: sanitizeDomainFiscalSettings(domain.fiscal),
      ruralFamilies: 0,
      secularRuralFamilies: 0,
      churchRuralFamilies: 0,
      serfEquivalent: 0,
      freeholderEquivalent: 0,
      minerFamilies: 0,
      urbanFamilies: 0,
      fiscalUrbanFamilies: 0,
      domainPaidLiturgyUrbanFamilies: 0,
      ruralLandRevenueGp: 0,
      urbanServiceRevenueGp: 0,
      urbanTaxRevenueGp: 0,
      tradeRevenueGp: 0,
      monopolyRevenueGp: 0,
      freeholderXpAdjustmentGp: 0,
      churchSerfEquivalent: 0,
      churchFreeholderEquivalent: 0,
      churchEstateRevenueGp: 0,
      includedSettlements: [],
      excludedFreeCities: [],
      ruralContributions: [],
    });
  }

  // 1. Prepare territory polygon entries by resolution
  const territoryByRes: Record<HexResolutionMiles, TerritoryPolyEntry[]> = {
    6: [],
    3: [],
    1: [],
  };
  for (const piece of territories) {
    if (!validDomainIds.has(piece.domainId)) continue;
    const entry = makePolyEntry(getTerritoryPiecePolygon(piece, baseConfig, calibration));
    if (!entry) continue;
    territoryByRes[piece.resolution].push({ ...entry, piece });
  }

  // 2. Build demographic atoms & disjoint multiscale carving sets
  const demoAtoms = buildDemographicAtoms(
    hexLayers,
    baseConfig,
    calibration,
    demographicRules.churchRoundingMode,
  );

  const emptySet = new Set<string>();
  const carve3Both = buildDisjointCarvingAtResolution(
    3,
    demoAtoms.cellKeysByRes[3],
    territoryByRes[3],
    baseConfig,
    calibration,
  );
  const carve3OnlyT = buildDisjointCarvingAtResolution(
    3,
    emptySet,
    territoryByRes[3],
    baseConfig,
    calibration,
  );
  const carve3OnlyD = buildDisjointCarvingAtResolution(
    3,
    demoAtoms.cellKeysByRes[3],
    [],
    baseConfig,
    calibration,
  );

  const carve1Both = buildDisjointCarvingAtResolution(
    1,
    demoAtoms.cellKeysByRes[1],
    territoryByRes[1],
    baseConfig,
    calibration,
  );
  const carve1OnlyT = buildDisjointCarvingAtResolution(
    1,
    emptySet,
    territoryByRes[1],
    baseConfig,
    calibration,
  );
  const carve1OnlyD = buildDisjointCarvingAtResolution(
    1,
    demoAtoms.cellKeysByRes[1],
    [],
    baseConfig,
    calibration,
  );

  const pickCarve = (
    resT: HexResolutionMiles,
    resD: HexResolutionMiles,
  ): { carve3: readonly PolyEntry[]; carve1: readonly PolyEntry[] } => {
    const tNeeds3 = resT === 6;
    const dNeeds3 = resD === 6;
    const carve3 =
      tNeeds3 && dNeeds3
        ? carve3Both
        : tNeeds3
          ? carve3OnlyT
          : dNeeds3
            ? carve3OnlyD
            : [];

    const tNeeds1 = resT > 1;
    const dNeeds1 = resD > 1;
    const carve1 =
      tNeeds1 && dNeeds1
        ? carve1Both
        : tNeeds1
          ? carve1OnlyT
          : dNeeds1
            ? carve1OnlyD
            : [];

    return { carve3, carve1 };
  };

  // Cache per-hex Land Value evaluation by "${resolution}:${cellKey}"
  const lvCache = new Map<string, HexLandValueBreakdown>();
  const getCachedLV = (res: HexResolutionMiles, cellKey: string): HexLandValueBreakdown => {
    const cacheKey = `${res}:${cellKey}`;
    const cached = lvCache.get(cacheKey);
    if (cached) return cached;
    const coord = parseHexKey(cellKey) ?? { q: 0, r: 0 };
    const breakdown = evaluateHexLandValue({
      coord,
      resolution: res,
      hexLayers,
      features,
      baseConfig,
      calibration,
    });
    lvCache.set(cacheKey, breakdown);
    return breakdown;
  };

  // Precompute finer LV/terrain override cells (hexes at 3-mi or 1-mi with no explicit
  // demographics whose landValue, terrain, river, or civilized status can alter effectiveLV)
  // so coarser demographic atoms accurately use finer effectiveLV over those sub-regions
  // without duplicating or losing any rural families.
  interface LvOverrideCell extends PolyEntry {
    resolution: HexResolutionMiles;
    cellKey: string;
  }
  const lvOnlyCellsByRes: Record<3 | 1, LvOverrideCell[]> = { 3: [], 1: [] };
  for (const res of [3, 1] as const) {
    const layer = getLayerForResolution(hexLayers, res);
    const cfg = gridConfigForResolution(baseConfig, res);
    for (const [key, rec] of Object.entries(layer)) {
      if (!rec || rec.demographics != null) continue;
      if (rec.landValue == null && rec.terrain == null && !rec.hasRiver && !rec.civilized) continue;
      const coord = parseHexKey(key);
      if (!coord) continue;
      const polyEntry = makePolyEntry(getHexVertices(coord, cfg, calibration));
      if (!polyEntry) continue;
      lvOnlyCellsByRes[res].push({ ...polyEntry, resolution: res, cellKey: key });
    }
  }

  // 3. Exact convex-polygon rural, miner, serf-equivalent, XP & church estate aggregation
  for (const resT of [6, 3, 1] as const) {
    const tList = territoryByRes[resT];
    if (tList.length === 0) continue;

    for (const resD of [6, 3, 1] as const) {
      const aList = demoAtoms.byRes[resD];
      if (aList.length === 0) continue;
      const { carve3, carve1 } = pickCarve(resT, resD);

      const activeLv3 = resD === 6 ? lvOnlyCellsByRes[3] : [];
      const activeLv1 = resD > 1 ? lvOnlyCellsByRes[1] : [];

      for (const tEntry of tList) {
        const acc = accByDomain.get(tEntry.piece.domainId)!;
        const fiscal = acc.fiscal;
        const freeholderExpenseOffset =
          fiscal.liturgyRateGp + fiscal.titheRateGp + fiscal.upkeepRateGp;

        for (const atom of aList) {
          if (!boxesOverlap(tEntry.box, atom.box)) continue;
          const clipped = clipConvexPolygon(tEntry.polygon, atom.polygon);
          const interEntry = makePolyEntry(clipped);
          if (!interEntry) continue;

          const effAreaPx2 =
            carve3.length > 0 || carve1.length > 0
              ? computeUncarvedAreaPx2(interEntry, carve3, carve1)
              : interEntry.areaPx2;
          if (effAreaPx2 <= AREA_EPS) continue;

          const equiv = computeSerfFreeholderEquivalence(
            atom.secularSerfdom,
            atom.churchFamilies,
          );
          const churchEq = computeChurchSerfEquivalent(atom.churchSerfdom);

          const addContribution = (
            areaPx2: number,
            lvRes: HexResolutionMiles,
            lvCellKey: string,
          ) => {
            if (areaPx2 <= AREA_EPS) return;
            const fraction = clamp(areaPx2 / atom.areaPx2, 0, 1);
            const effectiveLV = getCachedLV(lvRes, lvCellKey).effectiveLV;

            const contribRural = atom.ruralFamilies * fraction;
            const contribSecular = atom.secularFamilies * fraction;
            const contribChurch = atom.churchFamilies * fraction;
            const contribMiners = atom.minerFamilies * fraction;
            const contribSerfEq = equiv.serfEquivalent * fraction;
            const contribFreeEq = equiv.freeholderEquivalent * fraction;
            const contribChurchSerfEq = churchEq.churchSerfEquivalent * fraction;
            const contribChurchFreeEq = churchEq.churchFreeholderEquivalent * fraction;

            const contribRuralLandRev = contribSerfEq * effectiveLV;
            const contribChurchEstateRev = contribChurchSerfEq * (effectiveLV + 4);
            const contribFreeholderXpAdj =
              contribFreeEq * (effectiveLV + 4 - freeholderExpenseOffset);

            acc.ruralFamilies += contribRural;
            acc.secularRuralFamilies += contribSecular;
            acc.churchRuralFamilies += contribChurch;
            acc.serfEquivalent += contribSerfEq;
            acc.freeholderEquivalent += contribFreeEq;
            acc.minerFamilies += contribMiners;
            acc.ruralLandRevenueGp += contribRuralLandRev;
            acc.freeholderXpAdjustmentGp += contribFreeholderXpAdj;
            acc.churchSerfEquivalent += contribChurchSerfEq;
            acc.churchFreeholderEquivalent += contribChurchFreeEq;
            acc.churchEstateRevenueGp += contribChurchEstateRev;

            if (contribRural > EPS || contribMiners > EPS) {
              acc.ruralContributions.push({
                resolution: lvRes,
                cellKey: lvCellKey,
                areaFraction: normalizeZero(fraction),
                effectiveLV,
                ruralFamilies: normalizeZero(contribRural),
                minerFamilies: normalizeZero(contribMiners),
                serfEquivalent: normalizeZero(contribSerfEq),
                freeholderEquivalent: normalizeZero(contribFreeEq),
                churchFamilies: normalizeZero(contribChurch),
                churchSerfEquivalent: normalizeZero(contribChurchSerfEq),
                ruralLandRevenueGp: normalizeZero(contribRuralLandRev),
                churchEstateRevenueGp: normalizeZero(contribChurchEstateRev),
                freeholderXpAdjustmentGp: normalizeZero(contribFreeholderXpAdj),
              });
            }
          };

          if (activeLv3.length === 0 && activeLv1.length === 0) {
            addContribution(effAreaPx2, atom.resolution, atom.cellKey);
            continue;
          }

          // Sub-partition effAreaPx2 across finer 1-mi LV-only cells, 3-mi LV-only cells, and remainder
          let usedByFinerLvPx2 = 0;

          for (const lv1 of activeLv1) {
            if (!boxesOverlap(interEntry.box, lv1.box)) continue;
            const subPoly = makePolyEntry(clipConvexPolygon(interEntry.polygon, lv1.polygon));
            if (!subPoly) continue;
            const subEff =
              carve3.length > 0 || carve1.length > 0
                ? computeUncarvedAreaPx2(subPoly, carve3, carve1)
                : subPoly.areaPx2;
            if (subEff > AREA_EPS) {
              usedByFinerLvPx2 += subEff;
              addContribution(subEff, 1, lv1.cellKey);
            }
          }

          for (const lv3 of activeLv3) {
            if (!boxesOverlap(interEntry.box, lv3.box)) continue;
            const subPoly = makePolyEntry(clipConvexPolygon(interEntry.polygon, lv3.polygon));
            if (!subPoly) continue;
            const totalLv3Eff =
              carve3.length > 0 || carve1.length > 0
                ? computeUncarvedAreaPx2(subPoly, carve3, carve1)
                : subPoly.areaPx2;
            if (totalLv3Eff <= AREA_EPS) continue;

            // Subtract any uncarved overlap already attributed to pairwise-disjoint 1-mi LV-only cells
            let coveredByLv1 = 0;
            for (const lv1 of activeLv1) {
              if (!boxesOverlap(subPoly.box, lv1.box)) continue;
              const sub13 = makePolyEntry(clipConvexPolygon(subPoly.polygon, lv1.polygon));
              if (!sub13) continue;
              coveredByLv1 +=
                carve3.length > 0 || carve1.length > 0
                  ? computeUncarvedAreaPx2(sub13, carve3, carve1)
                  : sub13.areaPx2;
            }
            const subEff = Math.max(0, totalLv3Eff - coveredByLv1);
            if (subEff > AREA_EPS) {
              usedByFinerLvPx2 += subEff;
              addContribution(subEff, 3, lv3.cellKey);
            }
          }

          const remainingPx2 = Math.max(0, effAreaPx2 - usedByFinerLvPx2);
          if (remainingPx2 > AREA_EPS) {
            addContribution(remainingPx2, atom.resolution, atom.cellKey);
          }
        }
      }
    }
  }

  // 4. Direct Settlements (including Free City exclusion, custom urban tax, self-paid liturgies, monopolies)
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

    const fiscal = acc.fiscal;
    const n = Number.isFinite(settlement.urbanFamilies)
      ? Math.max(0, Math.floor(settlement.urbanFamilies))
      : 0;

    const selfPaidLiturgies = Boolean(settlement.selfPaidLiturgies);
    const isFreeCity = Boolean(settlement.isFreeCity);

    // Share one authoritative urban settlement calculation with SettlementEditorCard:
    // - Non-fortified < 75 hamlet: dissolves into rural peasantry (0 gp urban rev & expenses, RR p. 352)
    // - Fortified < 75 stronghold hamlet: 0 gp trade rev, retains service/tax/monopoly/expenses (GM spreadsheet)
    const urbanBreakdown = computeSettlementUrbanRevenue(
      settlement,
      getSettlementFiscalRatesForDomain({ fiscal }),
      demographicRules,
    );

    const qualifiesUrbanFiscal = n >= 75 || Boolean(settlement.isFortified);
    const effectiveUrbanTaxRateGp = urbanBreakdown.taxRatePerFamilyGp;
    const isCustomUrbanTaxRate = urbanBreakdown.isCustomTaxRate;
    const effectiveTradeRateGp = urbanBreakdown.tradeRatePerFamilyGp;
    const baseTradeRateGp = urbanBreakdown.baseTradeRatePerFamilyGp;
    const racialTradeBonusGp = urbanBreakdown.racialTradeBonusPerFamilyGp;
    const monopolyRatePerFamilyGp = qualifiesUrbanFiscal
      ? urbanBreakdown.monopolyRatePerFamilyGp
      : 0;

    const serviceRevenueGp = qualifiesUrbanFiscal ? urbanBreakdown.serviceRatePerFamilyGp * n : 0;
    const taxRevenueGp = qualifiesUrbanFiscal ? effectiveUrbanTaxRateGp * n : 0;
    const tradeRevenueGp = qualifiesUrbanFiscal ? effectiveTradeRateGp * n : 0;
    const monopolyRevenueGp = urbanBreakdown.monopolyMonthlyGp;
    const grossRevenueGp = urbanBreakdown.grossMonthlyGp;

    const garrisonExpenseGp = qualifiesUrbanFiscal ? fiscal.garrisonRateGp * n : 0;
    const liturgyExpenseGp = qualifiesUrbanFiscal ? urbanBreakdown.liturgiesRatePerFamilyGp * n : 0;
    const titheExpenseGp = qualifiesUrbanFiscal ? fiscal.titheRateGp * n : 0;
    const upkeepExpenseGp = qualifiesUrbanFiscal ? fiscal.upkeepRateGp * n : 0;
    const totalExpensesGp = urbanBreakdown.expensesMonthlyGp;
    const netContributionGp = urbanBreakdown.netMonthlyGp;

    const lineItem: SettlementFiscalLineItem = {
      settlementId: settlement.id,
      name: settlement.name,
      urbanFamilies: n,
      isFreeCity,
      effectiveMarketClass: urbanBreakdown.effectiveMarketClass,
      effectiveUrbanTaxRateGp: normalizeZero(effectiveUrbanTaxRateGp),
      isCustomUrbanTaxRate,
      effectiveTradeRateGp: normalizeZero(effectiveTradeRateGp),
      baseTradeRateGp: normalizeZero(baseTradeRateGp),
      racialTradeBonusGp: normalizeZero(racialTradeBonusGp),
      monopolyRatePerFamilyGp: normalizeZero(monopolyRatePerFamilyGp),
      monopolyNotes: settlement.monopolyNotes ?? '',
      selfPaidLiturgies,
      serviceRevenueGp: normalizeZero(serviceRevenueGp),
      taxRevenueGp: normalizeZero(taxRevenueGp),
      tradeRevenueGp: normalizeZero(tradeRevenueGp),
      monopolyRevenueGp: normalizeZero(monopolyRevenueGp),
      grossRevenueGp: normalizeZero(grossRevenueGp),
      garrisonExpenseGp: normalizeZero(garrisonExpenseGp),
      liturgyExpenseGp: normalizeZero(liturgyExpenseGp),
      titheExpenseGp: normalizeZero(titheExpenseGp),
      upkeepExpenseGp: normalizeZero(upkeepExpenseGp),
      totalExpensesGp: normalizeZero(totalExpensesGp),
      netContributionGp: normalizeZero(netContributionGp),
    };

    if (isFreeCity) {
      acc.excludedFreeCities.push(lineItem);
    } else {
      acc.includedSettlements.push(lineItem);
      acc.urbanFamilies += n;
      if (qualifiesUrbanFiscal) {
        acc.fiscalUrbanFamilies += n;
        if (!selfPaidLiturgies) {
          acc.domainPaidLiturgyUrbanFamilies += n;
        }
      }
      acc.urbanServiceRevenueGp += serviceRevenueGp;
      acc.urbanTaxRevenueGp += taxRevenueGp;
      acc.tradeRevenueGp += tradeRevenueGp;
      acc.monopolyRevenueGp += monopolyRevenueGp;
    }
  }

  // 5. Finalize DomainFiscalLedger for every domain
  for (const domain of domains) {
    const acc = accByDomain.get(domain.id)!;
    const fiscal = acc.fiscal;

    const ruralFamilies = acc.ruralFamilies <= EPS ? 0 : normalizeZero(acc.ruralFamilies);
    const secularRuralFamilies =
      acc.secularRuralFamilies <= EPS ? 0 : normalizeZero(acc.secularRuralFamilies);
    const churchRuralFamilies =
      acc.churchRuralFamilies <= EPS ? 0 : normalizeZero(acc.churchRuralFamilies);
    const serfEquivalent = acc.serfEquivalent <= EPS ? 0 : normalizeZero(acc.serfEquivalent);
    const freeholderEquivalent =
      acc.freeholderEquivalent <= EPS ? 0 : normalizeZero(acc.freeholderEquivalent);
    const urbanFamilies = acc.urbanFamilies;
    const fiscalUrbanFamilies = acc.fiscalUrbanFamilies;
    const domainPaidLiturgyUrbanFamilies = acc.domainPaidLiturgyUrbanFamilies;
    const minerFamilies = acc.minerFamilies <= EPS ? 0 : normalizeZero(acc.minerFamilies);
    const totalFamilies = normalizeZero(ruralFamilies + urbanFamilies + minerFamilies);

    const ruralLandRevenueGp =
      acc.ruralLandRevenueGp <= EPS ? 0 : normalizeZero(acc.ruralLandRevenueGp);
    const weightedAverageLV =
      serfEquivalent > EPS ? normalizeZero(ruralLandRevenueGp / serfEquivalent) : null;

    // Secular Revenue
    const manualMiningRevenueGp = normalizeZero(fiscal.manualMiningRevenueGp);
    const landRevenueGp = normalizeZero(ruralLandRevenueGp + manualMiningRevenueGp);
    const ruralServiceRevenueGp = normalizeZero(serfEquivalent * 4);
    const urbanServiceRevenueGp = normalizeZero(acc.urbanServiceRevenueGp);
    const serviceRevenueGp = normalizeZero(ruralServiceRevenueGp + urbanServiceRevenueGp);
    const ruralTaxRevenueGp = normalizeZero(ruralFamilies * fiscal.ruralTaxRateGp);
    const urbanTaxRevenueGp = normalizeZero(acc.urbanTaxRevenueGp);
    const taxRevenueGp = normalizeZero(ruralTaxRevenueGp + urbanTaxRevenueGp);
    const tradeRevenueGp = normalizeZero(acc.tradeRevenueGp);
    const monopolyRevenueGp = normalizeZero(acc.monopolyRevenueGp);
    const tributeReceivedGp = normalizeZero(fiscal.manualTributeReceivedGp);
    const totalRevenueGp = normalizeZero(
      landRevenueGp +
        serviceRevenueGp +
        taxRevenueGp +
        tradeRevenueGp +
        monopolyRevenueGp +
        tributeReceivedGp,
    );

    // Secular Expenses (< 75 urban family hamlets incur 0 gp urban expenses per RR p. 352)
    const garrisonBaseFamilies = ruralFamilies + fiscalUrbanFamilies + minerFamilies;
    const garrisonExpenseGp = normalizeZero(garrisonBaseFamilies * fiscal.garrisonRateGp);
    const ruralLiturgyExpenseGp = normalizeZero(serfEquivalent * fiscal.liturgyRateGp);
    const urbanLiturgyExpenseGp = normalizeZero(
      domainPaidLiturgyUrbanFamilies * fiscal.liturgyRateGp,
    );
    const minerLiturgyExpenseGp = normalizeZero(minerFamilies * fiscal.liturgyRateGp);
    const liturgyExpenseGp = normalizeZero(
      ruralLiturgyExpenseGp + urbanLiturgyExpenseGp + minerLiturgyExpenseGp,
    );
    const titheBaseFamilies = serfEquivalent + fiscalUrbanFamilies + minerFamilies;
    const titheExpenseGp = normalizeZero(titheBaseFamilies * fiscal.titheRateGp);
    const familyUpkeepExpenseGp = normalizeZero(titheBaseFamilies * fiscal.upkeepRateGp);
    const strongholdMaintenanceGp =
      fiscal.strongholdValueGp > 0
        ? normalizeZero(fiscal.strongholdValueGp * STRONGHOLD_MAINTENANCE_RATE_MONTHLY)
        : 0;
    const upkeepExpenseGp = normalizeZero(familyUpkeepExpenseGp + strongholdMaintenanceGp);
    const tributePaidGp = normalizeZero(fiscal.manualTributePaidGp);
    const totalExpensesGp = normalizeZero(
      garrisonExpenseGp +
        liturgyExpenseGp +
        titheExpenseGp +
        upkeepExpenseGp +
        tributePaidGp,
    );
    const totalExpensesExcludingGarrisonGp = normalizeZero(
      liturgyExpenseGp + titheExpenseGp + upkeepExpenseGp + tributePaidGp,
    );

    // Net & XP Income
    const netMonthlyIncomeGp = normalizeZero(totalRevenueGp - totalExpensesGp);
    const freeholderXpAdjustmentGp =
      Math.abs(acc.freeholderXpAdjustmentGp) <= EPS
        ? 0
        : normalizeZero(acc.freeholderXpAdjustmentGp);
    const incomeForXpPurposesGp = normalizeZero(
      netMonthlyIncomeGp + freeholderXpAdjustmentGp,
    );
    const incomeForXpFormulaSummary =
      freeholderEquivalent > EPS
        ? `Net ${formatCompact(netMonthlyIncomeGp)} gp + Freeholder XP Adj ${formatCompact(freeholderXpAdjustmentGp)} gp (${formatCompact(freeholderEquivalent)} free-eq fam) = ${formatCompact(incomeForXpPurposesGp)} gp/mo`
        : `Net ${formatCompact(netMonthlyIncomeGp)} gp (0 freeholder-eq fam) = ${formatCompact(incomeForXpPurposesGp)} gp/mo`;

    // Ecclesiastical Estates Side-Readout (strictly excluded from secular treasury)
    const churchSerfEquivalent =
      acc.churchSerfEquivalent <= EPS ? 0 : normalizeZero(acc.churchSerfEquivalent);
    const churchFreeholderEquivalent =
      acc.churchFreeholderEquivalent <= EPS ? 0 : normalizeZero(acc.churchFreeholderEquivalent);
    const estimatedLandlordRevenueGp =
      acc.churchEstateRevenueGp <= EPS ? 0 : normalizeZero(acc.churchEstateRevenueGp);
    const churchFormulaSummary =
      churchRuralFamilies > EPS
        ? `${formatCompact(churchSerfEquivalent)} church serf-eq × (LV + 4) = ${formatCompact(estimatedLandlordRevenueGp)} gp/mo (separate from secular treasury)`
        : '0 church families';

    result.set(domain.id, {
      domainId: domain.id,
      fiscal,
      ruralFamilies,
      secularRuralFamilies,
      churchRuralFamilies,
      serfEquivalent,
      freeholderEquivalent,
      urbanFamilies,
      domainPaidLiturgyUrbanFamilies,
      minerFamilies,
      totalFamilies,
      weightedAverageLV,
      ruralLandRevenueGp,
      manualMiningRevenueGp,
      landRevenueGp,
      ruralServiceRevenueGp,
      urbanServiceRevenueGp,
      serviceRevenueGp,
      ruralTaxRevenueGp,
      urbanTaxRevenueGp,
      taxRevenueGp,
      tradeRevenueGp,
      monopolyRevenueGp,
      tributeReceivedGp,
      totalRevenueGp,
      garrisonExpenseGp,
      ruralLiturgyExpenseGp,
      urbanLiturgyExpenseGp,
      minerLiturgyExpenseGp,
      liturgyExpenseGp,
      titheExpenseGp,
      familyUpkeepExpenseGp,
      strongholdMaintenanceGp,
      upkeepExpenseGp,
      tributePaidGp,
      totalExpensesGp,
      totalExpensesExcludingGarrisonGp,
      netMonthlyIncomeGp,
      freeholderXpAdjustmentGp,
      incomeForXpPurposesGp,
      incomeForXpFormulaSummary,
      ecclesiasticalEstates: {
        churchFamilies: churchRuralFamilies,
        churchSerfEquivalent,
        churchFreeholderEquivalent,
        estimatedLandlordRevenueGp,
        formulaSummary: churchFormulaSummary,
      },
      includedSettlements: acc.includedSettlements,
      excludedFreeCities: acc.excludedFreeCities,
      ruralContributions: acc.ruralContributions,
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// 4. Fast Thematic Map Overlay Economy Sampler ('land_value' & 'rural_revenue')
// ---------------------------------------------------------------------------

/**
 * Fast per-hex overlay evaluator for `'land_value'` and `'rural_revenue'` map overlays
 * across 6-mi, 3-mi, and 1-mi zoom levels. Returns `null` for completely unedited hexes
 * with `effectiveLV === 0 && ruralFamilies === 0`.
 */
export function evaluateHexOverlayEconomyFast(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  hexLayers: MultiscaleHexLayers,
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  features: readonly GeoFeatureRecord[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  demographicRules: DemographicRulesConfig,
): HexOverlayEconomyResult | null {
  const q = normalizeZero(coord.q);
  const r = normalizeZero(coord.r);
  const cleanCoord: AxialCoord = { q, r };
  const key = hexKey(cleanCoord);
  const activeCfg = gridConfigForResolution(baseConfig, resolution);
  const center = hexToImagePoint(cleanCoord, activeCfg, calibration);

  const lv = evaluateHexLandValue({
    coord: cleanCoord,
    resolution,
    hexLayers,
    features,
    baseConfig,
    calibration,
  });
  const isWater = lv.diceFormula === '0 (Water)';

  const direct = getLayerForResolution(hexLayers, resolution)[key];
  const hasDirectDemo = Boolean(direct?.demographics);

  // Resolve owning domain rural tax rate(s)
  const domainById = new Map<string, DomainRecord>();
  for (const d of domains) {
    domainById.set(d.id, d);
  }
  const directPieces = territories.filter(
    (p) => p.resolution === resolution && p.q === q && p.r === r,
  );

  const taxRateForDomainId = (domainId: string | null): number => {
    if (!domainId) return DEFAULT_DOMAIN_FISCAL_SETTINGS.ruralTaxRateGp;
    const dom = domainById.get(domainId);
    if (!dom) return DEFAULT_DOMAIN_FISCAL_SETTINGS.ruralTaxRateGp;
    return sanitizeDomainFiscalSettings(dom.fiscal).ruralTaxRateGp;
  };

  const resolveHalfTaxRate = (axis: HexSplitAxis, side: HexHalfSide): number => {
    const exactHalf = directPieces.find(
      (p) => p.part.kind === 'half' && p.part.axis === axis && p.part.side === side,
    );
    if (exactHalf) return taxRateForDomainId(exactHalf.domainId);

    const fullPiece = directPieces.find((p) => p.part.kind === 'full');
    if (fullPiece) return taxRateForDomainId(fullPiece.domainId);

    if (resolution < 6 && territories.length > 0) {
      const fullVerts = getHexVertices(cleanCoord, activeCfg, calibration);
      const halfPoly = getHexPartPolygon(fullVerts, center, { kind: 'half', axis, side });
      if (halfPoly.length >= 3) {
        let cx = 0;
        let cy = 0;
        for (const pt of halfPoly) {
          cx += pt.x;
          cy += pt.y;
        }
        const hit = findDirectDomainAtPoint(
          { x: cx / halfPoly.length, y: cy / halfPoly.length },
          territories,
          baseConfig,
          calibration,
        );
        if (hit) return taxRateForDomainId(hit.domainId);
      }
    }

    return DEFAULT_DOMAIN_FISCAL_SETTINGS.ruralTaxRateGp;
  };

  const resolveWholeTaxRate = (): number => {
    const fullPiece = directPieces.find((p) => p.part.kind === 'full');
    if (fullPiece) return taxRateForDomainId(fullPiece.domainId);

    if (
      directPieces.length === 2 &&
      directPieces[0].part.kind === 'half' &&
      directPieces[1].part.kind === 'half' &&
      directPieces[0].part.axis === directPieces[1].part.axis
    ) {
      const r0 = taxRateForDomainId(directPieces[0].domainId);
      const r1 = taxRateForDomainId(directPieces[1].domainId);
      return (r0 + r1) / 2;
    }

    if (directPieces.length === 1) {
      return taxRateForDomainId(directPieces[0].domainId);
    }

    if (territories.length > 0) {
      const hit = findDirectDomainAtPoint(center, territories, baseConfig, calibration);
      if (hit) return taxRateForDomainId(hit.domainId);
    }

    return DEFAULT_DOMAIN_FISCAL_SETTINGS.ruralTaxRateGp;
  };

  const makeSample = (
    ruralFamilies: number,
    serfEquivalent: number,
    ruralTaxRateGp: number,
  ): HexOverlayEconomySample => {
    const cleanRural = ruralFamilies <= EPS ? 0 : normalizeZero(ruralFamilies);
    const cleanSerfEq = serfEquivalent <= EPS ? 0 : normalizeZero(serfEquivalent);
    const ruralRevenueGp = normalizeZero(
      cleanSerfEq * (lv.effectiveLV + 4) + cleanRural * ruralTaxRateGp,
    );
    return {
      effectiveLV: lv.effectiveLV,
      isRolled: lv.isRolled,
      isOverridden: lv.isOverridden,
      isWater,
      ruralFamilies: cleanRural,
      serfEquivalent: cleanSerfEq,
      ruralRevenueGp,
    };
  };

  const roundingMode = demographicRules.churchRoundingMode;

  if (hasDirectDemo && direct?.demographics) {
    const demo = direct.demographics;

    if (demo.halfOverrides) {
      const { axis, negative, positive } = demo.halfOverrides;
      const negSplit = resolveChurchSplit(negative, roundingMode);
      const posSplit = resolveChurchSplit(positive, roundingMode);
      const negEquiv = computeSerfFreeholderEquivalence(
        negSplit.secularSerfdom,
        negSplit.churchFamilies,
      );
      const posEquiv = computeSerfFreeholderEquivalence(
        posSplit.secularSerfdom,
        posSplit.churchFamilies,
      );

      const negTax = resolveHalfTaxRate(axis, 'negative');
      const posTax = resolveHalfTaxRate(axis, 'positive');
      const negSample = makeSample(negEquiv.ruralFamilies, negEquiv.serfEquivalent, negTax);
      const posSample = makeSample(posEquiv.ruralFamilies, posEquiv.serfEquivalent, posTax);

      const totalRural = normalizeZero(negSample.ruralFamilies + posSample.ruralFamilies);
      const totalSerfEq = normalizeZero(negSample.serfEquivalent + posSample.serfEquivalent);
      const totalRev = normalizeZero(negSample.ruralRevenueGp + posSample.ruralRevenueGp);

      if (!isWater && !lv.isOverridden && lv.effectiveLV <= EPS && totalRural <= EPS) {
        return null;
      }

      return {
        whole: {
          effectiveLV: lv.effectiveLV,
          isRolled: lv.isRolled,
          isOverridden: lv.isOverridden,
          isWater,
          ruralFamilies: totalRural,
          serfEquivalent: totalSerfEq,
          ruralRevenueGp: totalRev,
        },
        halfSplit: {
          axis,
          negative: negSample,
          positive: posSample,
        },
      };
    }

    const split = resolveChurchSplit(demo.whole, roundingMode);
    const equiv = computeSerfFreeholderEquivalence(split.secularSerfdom, split.churchFamilies);
    if (!isWater && !lv.isOverridden && lv.effectiveLV <= EPS && equiv.ruralFamilies <= EPS) {
      return null;
    }
    return {
      whole: makeSample(equiv.ruralFamilies, equiv.serfEquivalent, resolveWholeTaxRate()),
    };
  }

  // Inherited demographics at 3-mi or 1-mi: exact O(1) polygon intersection against overlapping coarser hexes
  if (resolution < 6) {
    const inherited = sampleInheritedDemographicsForHex(
      cleanCoord,
      resolution,
      hexLayers,
      baseConfig,
      calibration,
      roundingMode,
    );
    if (inherited) {
      const equiv = computeSerfFreeholderEquivalence(
        inherited.secularSerfdom,
        inherited.churchFamilies,
      );
      const hasDirectLvEdit = Boolean(
        direct &&
          (direct.landValue != null ||
            direct.terrain != null ||
            direct.hasRiver ||
            direct.civilized),
      );
      const taxRate = resolveWholeTaxRate();

      if (hasDirectLvEdit) {
        if (!isWater && !lv.isOverridden && lv.effectiveLV <= EPS && equiv.ruralFamilies <= EPS) {
          return null;
        }
        return {
          whole: makeSample(equiv.ruralFamilies, equiv.serfEquivalent, taxRate),
        };
      }

      // Weight effective LV across contributing coarser cells (handles straddling cells
      // whose center rounds into an empty neighbor)
      let weightedLvSum = 0;
      let weightedLvDenom = 0;
      let totalLandRev = 0;
      let totalRural = 0;
      let totalSerfEq = 0;
      for (const c of inherited.contributions) {
        const cCoord = parseHexKey(c.cellKey);
        if (!cCoord) continue;
        const cLv = evaluateHexLandValue({
          coord: cCoord,
          resolution: c.resolution,
          hexLayers,
          features,
          baseConfig,
          calibration,
        });
        const cEquiv = computeSerfFreeholderEquivalence(c.secularSerfdom, c.churchFamilies);
        const weight = cEquiv.serfEquivalent > EPS ? cEquiv.serfEquivalent : c.areaPx2;
        weightedLvSum += cLv.effectiveLV * weight;
        weightedLvDenom += weight;
        totalLandRev += cEquiv.serfEquivalent * cLv.effectiveLV;
        totalRural += cEquiv.ruralFamilies;
        totalSerfEq += cEquiv.serfEquivalent;
      }

      const effectiveLV =
        weightedLvDenom > EPS ? normalizeZero(weightedLvSum / weightedLvDenom) : lv.effectiveLV;
      const cleanRural = totalRural <= EPS ? 0 : normalizeZero(totalRural);
      const cleanSerfEq = totalSerfEq <= EPS ? 0 : normalizeZero(totalSerfEq);
      const ruralRevenueGp = normalizeZero(
        totalLandRev + cleanSerfEq * 4 + cleanRural * taxRate,
      );

      if (!isWater && !lv.isOverridden && effectiveLV <= EPS && cleanRural <= EPS) {
        return null;
      }

      return {
        whole: {
          effectiveLV,
          isRolled: lv.isRolled,
          isOverridden: lv.isOverridden,
          isWater,
          ruralFamilies: cleanRural,
          serfEquivalent: cleanSerfEq,
          ruralRevenueGp,
        },
      };
    }
  }

  // No demographics on this hex: return null if completely unedited with effectiveLV === 0
  if (!isWater && !lv.isOverridden && lv.effectiveLV <= EPS) {
    return null;
  }

  return {
    whole: makeSample(0, 0, resolveWholeTaxRate()),
  };
}
