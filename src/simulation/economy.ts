import {
  getLayerForResolution,
  hexKey,
  parseHexKey,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
  type TerrainType,
} from '../campaign/hexData';
import {
  computeSettlementUrbanRevenue,
  createHexFeatureIndex,
  getFeaturesInHex,
  type HexFeatureIndex,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  getHexVertices,
  hexToImagePoint,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { findIntersectingHexes, gridConfigForResolution, hexSourcesAtCenter, resolveGeography } from '../geometry/multiscale';
import {
  boxesOverlap,
  clipConvexPolygon,
  getHexPartPolygon,
  type HexHalfSide,
  type HexSplitAxis,
} from '../geometry/polygonIntersection';
import {
  computeEffectivePieceAreas,
  findDirectDomainAtPoint,
  getDirectTerritoriesInHex,
  getDomainMapCached,
  getEffectiveDomainClassification,
  getEffectiveDomainType,
  getSettlementDirectDomain,
  getTerritoryPiecePolygon,
  sanitizeDomainFiscalSettings,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import {
  computeDomainLevySummary,
  countQualifyingVaultForestHexes,
  evaluateDwarvenVaultSummary,
  getAutoMilitiaGarrisonCreditGp,
  type DwarvenVaultSummary,
} from '../politics/dwarvenVault';
import {
  DEFAULT_POLITICS_RULES,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
} from '../politics/politicsTypes';
import {
  computeFeudalRealmNetwork,
  sanitizeDomainVassalLinks,
  type DomainFeudalDirectMetrics,
  type FeudalRealmNetwork,
} from '../politics/rulers';
import {
  getBarbarianMaxFamiliesPer6Mi,
  type DemographicRulesConfig,
  type SerfdomCounts,
} from './demographicTypes';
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
  DOMAIN_MONOPOLY_TIER_BY_ID,
  STRONGHOLD_MAINTENANCE_RATE_MONTHLY,
  computeMinimumStrongholdValueGp,
  createDefaultHexLandValueData,
  getTerrainLandValueDice,
  type DomainFiscalLedger,
  type DomainFiscalSettings,
  type DomainMonopolyLineItem,
  type HexLandValueBreakdown,
  type HexLandValueData,
  type HexOreMode,
  type HexOverlayEconomyResult,
  type HexOverlayEconomySample,
  type HexRuralFiscalContribution,
  type JjOreGrade,
  type SerfFreeholderEquivalence,
  type SettlementFiscalLineItem,
} from './economyTypes';
import { evaluateMine } from './mining';
import {
  DEFAULT_MINING_RULES,
  MINE_DEPOSIT_BY_ID,
  type DomainMineFiscalLineItem,
  type MineRecord,
  type MiningRulesConfig,
} from './miningTypes';
import { hashFnv1a32, mulberry32 } from './prng';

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
// 1. Hex Land Value Dice, Seeded Roll & Evaluation (RULES.md §3.2)
// ---------------------------------------------------------------------------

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
  const { direct, rec3, rec6 } = hexSourcesAtCenter(coord, resolution, hexLayers, baseConfig, calibration);
  const inherited = rec3?.landValue ?? rec6?.landValue;
  return {
    ...resolveGeography(direct, rec3, rec6),
    lvData: direct?.landValue ?? inherited ?? createDefaultHexLandValueData(),
    isInherited: direct?.landValue == null && inherited != null,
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
  featureIndex?: HexFeatureIndex;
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

  const hexFeatures = params.featureIndex
    ? params.featureIndex(resolution, cleanCoord)
    : getFeaturesInHex(features, cleanCoord, baseConfig, resolution, calibration);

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

  const jjOreGradeSetting: JjOreGrade | null =
    lvData.jjOreGrade === 'precious' || lvData.jjOreGrade === 'standard'
      ? lvData.jjOreGrade
      : null;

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
      jjOreGradeSetting,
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
      jjOreGradeSetting ?? inferOreGradeFromFeatures(oreFeatures);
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
    jjOreGradeSetting,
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
  domain?: Partial<Pick<DomainRecord, 'fiscal' | 'domainType' | 'isDwarvenDomain'>> | null,
): {
  taxRateGp: number;
  liturgiesRateGp: number;
  garrisonRateGp: number;
  titheRateGp: number;
  upkeepRateGp: number;
  maxTradeRatePerFamilyGp?: number;
} {
  const fiscal = sanitizeDomainFiscalSettings(domain?.fiscal);
  const isTransitional =
    domain != null &&
    getEffectiveDomainType({
      domainType: domain.domainType,
      isDwarvenDomain: domain.isDwarvenDomain,
    }) === 'transitional';
  return {
    taxRateGp: fiscal.defaultUrbanTaxRateGp,
    liturgiesRateGp: fiscal.liturgyRateGp,
    garrisonRateGp: fiscal.garrisonRateGp,
    titheRateGp: fiscal.titheRateGp,
    upkeepRateGp: fiscal.upkeepRateGp,
    ...(isTransitional ? { maxTradeRatePerFamilyGp: 1 } : {}),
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
  /** Legacy HexDemographics.minerFamilies (flat BtA expense hook). */
  hexMinerFamilies: number;
  /** Stage 9 MineRecord families resident in this domain (exact charter-tier expenses). */
  mineRecordFamilies: number;
  urbanFamilies: number;
  /** Urban families in included settlements meeting the >= 75 family urban fiscal threshold (RR p. 352). */
  fiscalUrbanFamilies: number;
  freeCityFiscalUrbanFamilies: number;
  domainPaidLiturgyUrbanFamilies: number;
  ruralLandRevenueGp: number;
  miningRevenueGp: number;
  miningRegalianRevenueGp: number;
  miningErbkuxRevenueGp: number;
  miningGarrisonExpenseGp: number;
  miningLiturgyExpenseGp: number;
  miningTitheExpenseGp: number;
  miningUpkeepExpenseGp: number;
  miningFreeholderXpAdjustmentGp: number;
  urbanServiceRevenueGp: number;
  urbanTaxRevenueGp: number;
  tradeRevenueGp: number;
  settlementMonopolyRevenueGp: number;
  domainMonopolyRevenueGp: number;
  settlementStrongholdValueGp: number;
  effectiveSixMileHexes: number;
  freeholderXpAdjustmentGp: number;
  churchSerfEquivalent: number;
  churchFreeholderEquivalent: number;
  churchEstateRevenueGp: number;
  churchMiningErbkuxGp: number;
  includedSettlements: SettlementFiscalLineItem[];
  excludedFreeCities: SettlementFiscalLineItem[];
  domainMonopolyContributions: DomainMonopolyLineItem[];
  mineContributions: DomainMineFiscalLineItem[];
  ruralContributions: HexRuralFiscalContribution[];
}

/**
 * Computes exact, non-overlapping monthly fiscal ledgers for every domain across
 * 6-mi, 3-mi, and 1-mi territory pieces, full/half-hex splits (50/50 or customized
 * `halfOverrides`), finer enclaves, finer demographic overrides, direct settlements,
 * free cities, Stage 9 mines/quarries/Bergrecht charters, domain-level monopolies,
 * ecclesiastical estates side-readout, stronghold maintenance, and XP income.
 */
export function computeDomainFiscalState(params: {
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  featureIndex?: HexFeatureIndex;
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules: DemographicRulesConfig;
  mines?: readonly MineRecord[];
  miningRules?: MiningRulesConfig;
  rulers?: readonly RulerCharacterRecord[];
  politicsRules?: PoliticsRulesConfig;
}): {
  domainEconomies: Map<string, DomainFiscalLedger>;
  feudalRealmNetwork: FeudalRealmNetwork;
} {
  const {
    domains,
    territories,
    settlements,
    features,
    hexLayers,
    baseConfig,
    calibration,
    demographicRules,
    mines = [],
    miningRules = DEFAULT_MINING_RULES,
    rulers = [],
    politicsRules = DEFAULT_POLITICS_RULES,
  } = params;

  const result = new Map<string, DomainFiscalLedger>();
  if (domains.length === 0) {
    return {
      domainEconomies: result,
      feudalRealmNetwork: { byDomainId: new Map(), sovereignDomainIds: [], bottomUpOrder: [] },
    };
  }
  const featureIndex = params.featureIndex ?? createHexFeatureIndex(features, baseConfig, calibration);

  const validDomainIds = new Set(domains.map((d) => d.id));
  const domainById = new Map(domains.map((d) => [d.id, d]));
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
      hexMinerFamilies: 0,
      mineRecordFamilies: 0,
      urbanFamilies: 0,
      fiscalUrbanFamilies: 0,
      freeCityFiscalUrbanFamilies: 0,
      domainPaidLiturgyUrbanFamilies: 0,
      ruralLandRevenueGp: 0,
      miningRevenueGp: 0,
      miningRegalianRevenueGp: 0,
      miningErbkuxRevenueGp: 0,
      miningGarrisonExpenseGp: 0,
      miningLiturgyExpenseGp: 0,
      miningTitheExpenseGp: 0,
      miningUpkeepExpenseGp: 0,
      miningFreeholderXpAdjustmentGp: 0,
      urbanServiceRevenueGp: 0,
      urbanTaxRevenueGp: 0,
      tradeRevenueGp: 0,
      settlementMonopolyRevenueGp: 0,
      domainMonopolyRevenueGp: 0,
      settlementStrongholdValueGp: 0,
      effectiveSixMileHexes: 0,
      freeholderXpAdjustmentGp: 0,
      churchSerfEquivalent: 0,
      churchFreeholderEquivalent: 0,
      churchEstateRevenueGp: 0,
      churchMiningErbkuxGp: 0,
      includedSettlements: [],
      excludedFreeCities: [],
      domainMonopolyContributions: [],
      mineContributions: [],
      ruralContributions: [],
    });
  }

  // 1. Prepare territory polygon entries by resolution & exact effective 6-mi area per domain (RR p. 338)
  const pieceAreas = computeEffectivePieceAreas(territories, baseConfig, calibration);
  const territoryByRes: Record<HexResolutionMiles, TerritoryPolyEntry[]> = {
    6: [],
    3: [],
    1: [],
  };
  for (const piece of territories) {
    if (!validDomainIds.has(piece.domainId)) continue;
    const areaInfo = pieceAreas.get(piece.id);
    if (areaInfo) {
      const domAcc = accByDomain.get(piece.domainId);
      if (domAcc) {
        domAcc.effectiveSixMileHexes += areaInfo.effectiveSixMileHexes;
      }
    }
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
      featureIndex,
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
  const demoAtomsByResCell: Record<HexResolutionMiles, Map<string, (typeof demoAtoms.byRes)[6]>> = {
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
  const lvOnlyByResCell: Record<3 | 1, Map<string, (typeof lvOnlyCellsByRes)[3][number]>> = {
    3: new Map(lvOnlyCellsByRes[3].map((c) => [c.cellKey, c])),
    1: new Map(lvOnlyCellsByRes[1].map((c) => [c.cellKey, c])),
  };

  for (const resT of [6, 3, 1] as const) {
    const tList = territoryByRes[resT];
    if (tList.length === 0) continue;

    for (const resD of [6, 3, 1] as const) {
      const atomCellMap = demoAtomsByResCell[resD];
      if (atomCellMap.size === 0) continue;
      const { carve3, carve1 } = pickCarve(resT, resD);

      const hasLv3 = resD === 6 && lvOnlyByResCell[3].size > 0;
      const hasLv1 = resD > 1 && lvOnlyByResCell[1].size > 0;

      for (const tEntry of tList) {
        const acc = accByDomain.get(tEntry.piece.domainId)!;
        const fiscal = acc.fiscal;
        const freeholderExpenseOffset =
          fiscal.liturgyRateGp + fiscal.titheRateGp + fiscal.upkeepRateGp;

        const tCoord = { q: tEntry.piece.q, r: tEntry.piece.r };
        const candidateAtoms =
          resT === resD
            ? (atomCellMap.get(hexKey(tCoord)) ?? [])
            : (() => {
                const matched: (typeof demoAtoms.byRes)[6] = [];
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
            acc.hexMinerFamilies += contribMiners;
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

          if (!hasLv3 && !hasLv1) {
            addContribution(effAreaPx2, atom.resolution, atom.cellKey);
            continue;
          }

          const atomCoord = parseHexKey(atom.cellKey);
          const localLv1: (typeof lvOnlyCellsByRes)[1] = [];
          if (hasLv1 && atomCoord) {
            for (const ov of findIntersectingHexes(atomCoord, atom.resolution, 1, baseConfig, calibration)) {
              const cell = lvOnlyByResCell[1].get(ov.key);
              if (cell) localLv1.push(cell);
            }
          }
          const localLv3: (typeof lvOnlyCellsByRes)[3] = [];
          if (hasLv3 && atomCoord) {
            for (const ov of findIntersectingHexes(atomCoord, atom.resolution, 3, baseConfig, calibration)) {
              const cell = lvOnlyByResCell[3].get(ov.key);
              if (cell) localLv3.push(cell);
            }
          }

          if (localLv1.length === 0 && localLv3.length === 0) {
            addContribution(effAreaPx2, atom.resolution, atom.cellKey);
            continue;
          }

          // Sub-partition effAreaPx2 across intersecting finer 1-mi / 3-mi LV-only cells and remainder
          let usedByFinerLvPx2 = 0;

          for (const lv1 of localLv1) {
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

          for (const lv3 of localLv3) {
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
            for (const lv1 of localLv1) {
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

    const ownerDomain = domainById.get(domainId);
    // Share one authoritative urban settlement calculation with SettlementEditorCard & SettlementsPanel:
    // - Non-fortified < 75 hamlet: dissolves into rural peasantry (0 gp urban rev & expenses, RR p. 352)
    // - Fortified < 75 stronghold hamlet: 0 gp trade rev, retains service/tax/monopoly/expenses (GM spreadsheet)
    // - Transitional domain (RR p. 354): urban trade revenue capped at <= 1 gp/family
    const urbanBreakdown = computeSettlementUrbanRevenue(
      settlement,
      getSettlementFiscalRatesForDomain({
        fiscal,
        domainType: ownerDomain?.domainType,
        isDwarvenDomain: ownerDomain?.isDwarvenDomain,
      }),
      demographicRules,
    );

    const qualifiesUrbanFiscal = n >= 75 || Boolean(settlement.isFortified);
    const effectiveUrbanTaxRateGp = urbanBreakdown.taxRatePerFamilyGp;
    const isCustomUrbanTaxRate = urbanBreakdown.isCustomTaxRate;
    const transitionalTradeCapped = qualifiesUrbanFiscal && urbanBreakdown.tradeRateCapped;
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
    const grossRevenueGp = normalizeZero(urbanBreakdown.grossMonthlyGp);

    const garrisonExpenseGp = qualifiesUrbanFiscal ? fiscal.garrisonRateGp * n : 0;
    const liturgyExpenseGp = qualifiesUrbanFiscal ? urbanBreakdown.liturgiesRatePerFamilyGp * n : 0;
    const titheExpenseGp = qualifiesUrbanFiscal ? fiscal.titheRateGp * n : 0;
    const upkeepExpenseGp = qualifiesUrbanFiscal ? fiscal.upkeepRateGp * n : 0;
    const totalExpensesGp = urbanBreakdown.expensesMonthlyGp;
    const netContributionGp = normalizeZero(urbanBreakdown.netMonthlyGp);

    const settlementStrongholdGp =
      typeof settlement.strongholdValueGp === 'number' &&
      Number.isFinite(settlement.strongholdValueGp) &&
      settlement.strongholdValueGp > 0
        ? Math.round(settlement.strongholdValueGp)
        : 0;

    const lineItem: SettlementFiscalLineItem = {
      settlementId: settlement.id,
      name: settlement.name,
      urbanFamilies: n,
      isFreeCity,
      isFortified: Boolean(settlement.isFortified),
      strongholdValueGp: settlementStrongholdGp,
      effectiveMarketClass: urbanBreakdown.effectiveMarketClass,
      effectiveUrbanTaxRateGp: normalizeZero(effectiveUrbanTaxRateGp),
      isCustomUrbanTaxRate,
      effectiveTradeRateGp: normalizeZero(effectiveTradeRateGp),
      baseTradeRateGp: normalizeZero(baseTradeRateGp),
      racialTradeBonusGp: normalizeZero(racialTradeBonusGp),
      ...(transitionalTradeCapped ? { transitionalTradeCapped: true } : {}),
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
      if (qualifiesUrbanFiscal) {
        acc.freeCityFiscalUrbanFamilies += n;
      }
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
      acc.settlementMonopolyRevenueGp += monopolyRevenueGp;
      acc.settlementStrongholdValueGp += settlementStrongholdGp;
    }
  }

  // 4b. Evaluate Stage 9 coordinate-anchored MineRecord entities (with unified or split Crown/Territorial/Surface/Church routing)
  if (mines.length > 0) {
    for (const mine of mines) {
      const ev = evaluateMine(mine, {
        hexLayers,
        domains,
        territories,
        settlements,
        features,
        allMines: mines,
        baseConfig,
        calibration,
        rules: miningRules,
        resolveHexLandValue: (coord) => getCachedLV(6, hexKey(coord)),
      });

      const meta = MINE_DEPOSIT_BY_ID[mine.depositType];

      if (ev.territorialDomainId) {
        const terrAcc = accByDomain.get(ev.territorialDomainId);
        if (terrAcc) {
          const terrGross = ev.isOverridden
            ? normalizeZero(ev.territorialNetCashGp + ev.territorialTotalExpenseGp)
            : ev.territorialDirectGrossGp;
          const regUnified =
            !ev.isOverridden && ev.regalianDomainId === ev.territorialDomainId;
          const surfUnified =
            !ev.isOverridden &&
            ev.surfaceOwnerDomainId !== null &&
            ev.surfaceOwnerDomainId === ev.territorialDomainId;

          terrAcc.mineRecordFamilies += ev.assignedFamilies;
          terrAcc.miningRevenueGp += terrGross;
          if (regUnified) {
            terrAcc.miningRegalianRevenueGp += ev.regalianTotalGp;
          }
          if (surfUnified) {
            terrAcc.miningErbkuxRevenueGp += ev.secularSurfaceErbkuxGp;
          }
          terrAcc.miningGarrisonExpenseGp += ev.territorialGarrisonExpenseGp;
          terrAcc.miningLiturgyExpenseGp += ev.territorialLiturgyExpenseGp;
          terrAcc.miningTitheExpenseGp += ev.territorialTitheExpenseGp;
          terrAcc.miningUpkeepExpenseGp += ev.territorialUpkeepExpenseGp;
          terrAcc.miningFreeholderXpAdjustmentGp += ev.freeholderXpAdjustmentGp;
          terrAcc.churchMiningErbkuxGp += ev.churchSurfaceErbkuxGp;

          terrAcc.mineContributions.push({
            mineId: mine.id,
            name: mine.name,
            depositType: mine.depositType,
            depositShortLabel: meta.shortLabel,
            laborRegime: mine.laborRegime,
            effectiveCharterTier: ev.effectiveCharterTier,
            assignedFamilies: ev.assignedFamilies,
            role: 'territorial',
            grossRevenueToDomainGp: normalizeZero(terrGross),
            regalianShareToDomainGp: regUnified ? normalizeZero(ev.regalianTotalGp) : 0,
            surfaceErbkuxToDomainGp: surfUnified ? normalizeZero(ev.secularSurfaceErbkuxGp) : 0,
            expensesToDomainGp: normalizeZero(ev.territorialTotalExpenseGp),
            netCashToDomainGp: normalizeZero(ev.territorialNetCashGp),
            privateGewerkenSurplusGp: normalizeZero(ev.privateGewerkenSurplusGp),
            churchErbkuxGp: normalizeZero(ev.churchSurfaceErbkuxGp),
            xpContributionGp: normalizeZero(ev.territorialNetCashGp + ev.freeholderXpAdjustmentGp),
            warnings: ev.warnings,
          });
        }
      }

      // External Crown Bergregal holder (distinct from territorial domain)
      if (
        ev.regalianDomainId &&
        ev.regalianDomainId !== ev.territorialDomainId &&
        ev.externalRegalianRevenueGp > EPS
      ) {
        const regAcc = accByDomain.get(ev.regalianDomainId);
        if (regAcc) {
          regAcc.miningRevenueGp += ev.externalRegalianRevenueGp;
          regAcc.miningRegalianRevenueGp += ev.externalRegalianRevenueGp;
          regAcc.mineContributions.push({
            mineId: mine.id,
            name: mine.name,
            depositType: mine.depositType,
            depositShortLabel: meta.shortLabel,
            laborRegime: mine.laborRegime,
            effectiveCharterTier: ev.effectiveCharterTier,
            assignedFamilies: ev.assignedFamilies,
            role: 'regalian_only',
            grossRevenueToDomainGp: normalizeZero(ev.externalRegalianRevenueGp),
            regalianShareToDomainGp: normalizeZero(ev.externalRegalianRevenueGp),
            surfaceErbkuxToDomainGp: 0,
            expensesToDomainGp: 0,
            netCashToDomainGp: normalizeZero(ev.externalRegalianRevenueGp),
            privateGewerkenSurplusGp: 0,
            churchErbkuxGp: 0,
            xpContributionGp: normalizeZero(ev.externalRegalianRevenueGp),
            warnings: [],
          });
        }
      }

      // External Secular Surface Owner (distinct from territorial domain)
      if (
        ev.surfaceOwnerDomainId &&
        ev.surfaceOwnerDomainId !== ev.territorialDomainId &&
        ev.externalSurfaceRevenueGp > EPS
      ) {
        const surfAcc = accByDomain.get(ev.surfaceOwnerDomainId);
        if (surfAcc) {
          surfAcc.miningRevenueGp += ev.externalSurfaceRevenueGp;
          surfAcc.miningErbkuxRevenueGp += ev.externalSurfaceRevenueGp;
          surfAcc.mineContributions.push({
            mineId: mine.id,
            name: mine.name,
            depositType: mine.depositType,
            depositShortLabel: meta.shortLabel,
            laborRegime: mine.laborRegime,
            effectiveCharterTier: ev.effectiveCharterTier,
            assignedFamilies: ev.assignedFamilies,
            role: 'surface_only',
            grossRevenueToDomainGp: normalizeZero(ev.externalSurfaceRevenueGp),
            regalianShareToDomainGp: 0,
            surfaceErbkuxToDomainGp: normalizeZero(ev.externalSurfaceRevenueGp),
            expensesToDomainGp: 0,
            netCashToDomainGp: normalizeZero(ev.externalSurfaceRevenueGp),
            privateGewerkenSurplusGp: 0,
            churchErbkuxGp: 0,
            xpContributionGp: normalizeZero(ev.externalSurfaceRevenueGp),
            warnings: [],
          });
        }
      }
    }
  }

  // Helper for RR p. 354 Transitional Domain: peasant families above 125/6-mi hex yield half land revenue.
  const computeTransitionalRuralLandAdjustment = (
    domain: DomainRecord,
    ruralFam: number,
    rawRuralLandRevGp: number,
    effectiveSixMileHexes: number,
  ): {
    adjustedRuralLandRevGp: number;
    excessRuralFamilies: number;
    halfLandRevDiscountGp: number;
  } => {
    if (
      getEffectiveDomainType(domain) !== 'transitional' ||
      effectiveSixMileHexes <= EPS ||
      ruralFam <= EPS ||
      rawRuralLandRevGp <= EPS
    ) {
      return {
        adjustedRuralLandRevGp: rawRuralLandRevGp <= EPS ? 0 : normalizeZero(rawRuralLandRevGp),
        excessRuralFamilies: 0,
        halfLandRevDiscountGp: 0,
      };
    }
    const fullRateCap = 125 * effectiveSixMileHexes;
    if (ruralFam <= fullRateCap + EPS) {
      return {
        adjustedRuralLandRevGp: normalizeZero(rawRuralLandRevGp),
        excessRuralFamilies: 0,
        halfLandRevDiscountGp: 0,
      };
    }
    const excessRuralFamilies = normalizeZero(ruralFam - fullRateCap);
    const excessFraction = clamp(excessRuralFamilies / ruralFam, 0, 1);
    const halfLandRevDiscountGp = normalizeZero(rawRuralLandRevGp * 0.5 * excessFraction);
    const adjustedRuralLandRevGp = normalizeZero(
      Math.max(0, rawRuralLandRevGp - halfLandRevDiscountGp),
    );
    return {
      adjustedRuralLandRevGp,
      excessRuralFamilies,
      halfLandRevDiscountGp,
    };
  };

  // 4b-ii. Domain-Level Monopoly Charters (Personal Domain vs. Whole Realm; optional Free Cities)
  // Only realm charters need a hierarchy. Sum the two eligible populations
  // once, leaves first, instead of building descendant lists for each charter.
  const realmUrban = new Map<string, { ordinary: number; free: number }>();
  const hasRealmCharter = domains.some((d) =>
    accByDomain.get(d.id)?.fiscal.monopolies?.some((m) => m.scope === 'whole_realm'),
  );
  if (hasRealmCharter) {
    const children = new Map<string, string[]>();
    const order: string[] = [];
    for (const d of sanitizeDomainVassalLinks(domains)) {
      if (!d.liegeDomainId) order.push(d.id);
      else {
        const siblings = children.get(d.liegeDomainId) ?? [];
        siblings.push(d.id);
        children.set(d.liegeDomainId, siblings);
      }
    }
    for (let i = 0; i < order.length; i++) {
      for (const child of children.get(order[i]!) ?? []) order.push(child);
    }
    for (const id of order.reverse()) {
      const acc = accByDomain.get(id)!;
      let ordinary = acc.fiscalUrbanFamilies;
      let free = acc.freeCityFiscalUrbanFamilies;
      for (const child of children.get(id) ?? []) {
        const totals = realmUrban.get(child)!;
        ordinary += totals.ordinary;
        free += totals.free;
      }
      realmUrban.set(id, { ordinary, free });
    }
  }

  for (const domain of domains) {
    const acc = accByDomain.get(domain.id)!;
    for (const m of acc.fiscal.monopolies ?? []) {
      const realm = m.scope === 'whole_realm' ? realmUrban.get(domain.id) : undefined;
      const directUrbanFamilies = acc.fiscalUrbanFamilies;
      const subordinateUrbanFamilies = realm ? realm.ordinary - directUrbanFamilies : 0;
      const freeCityUrbanFamilies = m.includeFreeCities ? (realm?.free ?? acc.freeCityFiscalUrbanFamilies) : 0;
      const totalUrbanFamilies =
        directUrbanFamilies + subordinateUrbanFamilies + freeCityUrbanFamilies;
      const monthlyRevenueGp = normalizeZero(totalUrbanFamilies * m.ratePerFamilyGp);
      const tierLabel = DOMAIN_MONOPOLY_TIER_BY_ID[m.tier].shortLabel;
      const displayName = m.name.trim() || DOMAIN_MONOPOLY_TIER_BY_ID[m.tier].label;
      const scopeTag = m.scope === 'whole_realm' ? 'Whole Realm' : 'Personal Domain';
      const freeCityTag = m.includeFreeCities ? ' + Free Cities' : '';
      const breakdownParts: string[] = [`${directUrbanFamilies.toLocaleString()} direct`];
      if (m.scope === 'whole_realm') {
        breakdownParts.push(`${subordinateUrbanFamilies.toLocaleString()} vassals`);
      }
      if (m.includeFreeCities) {
        breakdownParts.push(`${freeCityUrbanFamilies.toLocaleString()} free cities`);
      }
      const famDetail =
        breakdownParts.length > 1 ? ` (${breakdownParts.join(' + ')})` : '';
      const formattedRate = Number(m.ratePerFamilyGp.toFixed(4)).toString();
      const formulaSummary = `${displayName} (${tierLabel} · ${scopeTag}${freeCityTag}): ${totalUrbanFamilies.toLocaleString()} urban fam${famDetail} × ${formattedRate} gp = ${formatCompact(monthlyRevenueGp)} gp/mo`;

      acc.domainMonopolyContributions.push({
        monopolyId: m.id,
        name: displayName,
        tier: m.tier,
        ratePerFamilyGp: normalizeZero(m.ratePerFamilyGp),
        scope: m.scope,
        includeFreeCities: m.includeFreeCities,
        directUrbanFamilies,
        subordinateUrbanFamilies,
        freeCityUrbanFamilies,
        totalUrbanFamilies,
        monthlyRevenueGp,
        notes: m.notes,
        formulaSummary,
      });
      acc.domainMonopolyRevenueGp += monthlyRevenueGp;
    }
  }

  // 4c. Stage 7 Feudal Realm Network (bottom-up tribute 18×F^0.6 & RR p. 347 inefficiency)
  const directMetricsByDomainId = new Map<string, DomainFeudalDirectMetrics>();
  const transitionalAdjByDomainId = new Map<
    string,
    ReturnType<typeof computeTransitionalRuralLandAdjustment>
  >();
  const dwarvenVaultByDomainId = new Map<string, DwarvenVaultSummary>();
  for (const domain of domains) {
    const acc = accByDomain.get(domain.id)!;
    const fiscal = acc.fiscal;
    const domainType = getEffectiveDomainType(domain);
    const rFam = acc.ruralFamilies <= EPS ? 0 : normalizeZero(acc.ruralFamilies);
    const sEq = acc.serfEquivalent <= EPS ? 0 : normalizeZero(acc.serfEquivalent);
    const uFam = acc.urbanFamilies;
    const fiscalUFam = acc.fiscalUrbanFamilies;
    const hexMFam = acc.hexMinerFamilies <= EPS ? 0 : normalizeZero(acc.hexMinerFamilies);
    const mineRecFam = acc.mineRecordFamilies <= EPS ? 0 : normalizeZero(acc.mineRecordFamilies);
    const mFam = normalizeZero(hexMFam + mineRecFam);
    const totalStronghold = normalizeZero(acc.settlementStrongholdValueGp + fiscal.strongholdValueGp);

    let vaultSummary: DwarvenVaultSummary | null = null;
    if (domainType === 'dwarven') {
      const autoDetectedForestHexes = countQualifyingVaultForestHexes({
        domainId: domain.id,
        territories,
        hexLayers,
        baseConfig,
        calibration,
      });
      const workGangMineCount = acc.mineContributions.filter(
        (m) => m.role === 'territorial' && m.laborRegime === 'work_gang',
      ).length;
      vaultSummary = evaluateDwarvenVaultSummary({
        config: domain.dwarvenVault,
        ruralFamilies: rFam,
        urbanFamilies: uFam,
        minerFamilies: mFam,
        ruralTaxRateGp: fiscal.ruralTaxRateGp,
        totalStrongholdValueGp: totalStronghold,
        autoDetectedForestHexes,
        workGangMineCount,
      });
      dwarvenVaultByDomainId.set(domain.id, vaultSummary);
    }

    const piltFam = vaultSummary?.piltgarinFamilies ?? 0;
    const piltLandRev = vaultSummary?.piltgarinLandRevenueGp ?? 0;
    const piltServiceRev = vaultSummary?.piltgarinServiceRevenueGp ?? 0;
    const piltTaxRev = vaultSummary?.piltgarinTaxRevenueGp ?? 0;

    const rawRuralLandRev =
      acc.ruralLandRevenueGp <= EPS ? 0 : normalizeZero(acc.ruralLandRevenueGp);
    const transAdj = computeTransitionalRuralLandAdjustment(
      domain,
      rFam,
      rawRuralLandRev,
      acc.effectiveSixMileHexes,
    );
    transitionalAdjByDomainId.set(domain.id, transAdj);
    const directGross = normalizeZero(
      transAdj.adjustedRuralLandRevGp +
        piltLandRev +
        fiscal.manualMiningRevenueGp +
        (Math.abs(acc.miningRevenueGp) <= EPS ? 0 : acc.miningRevenueGp) +
        sEq * 4 +
        piltServiceRev +
        acc.urbanServiceRevenueGp +
        rFam * fiscal.ruralTaxRateGp +
        piltTaxRev +
        acc.urbanTaxRevenueGp +
        acc.tradeRevenueGp +
        acc.settlementMonopolyRevenueGp +
        acc.domainMonopolyRevenueGp,
    );
    const garrisonBase = rFam + piltFam + fiscalUFam + hexMFam;
    const titheBase = sEq + piltFam + fiscalUFam + hexMFam;
    const strongholdMaint =
      totalStronghold > 0 ? normalizeZero(totalStronghold * STRONGHOLD_MAINTENANCE_RATE_MONTHLY) : 0;
    const directExpensesBeforeTribute = normalizeZero(
      garrisonBase * fiscal.garrisonRateGp +
        acc.miningGarrisonExpenseGp +
        (sEq + piltFam) * fiscal.liturgyRateGp +
        acc.domainPaidLiturgyUrbanFamilies * fiscal.liturgyRateGp +
        hexMFam * fiscal.liturgyRateGp +
        acc.miningLiturgyExpenseGp +
        titheBase * fiscal.titheRateGp +
        acc.miningTitheExpenseGp +
        titheBase * fiscal.upkeepRateGp +
        acc.miningUpkeepExpenseGp +
        strongholdMaint,
    );
    const directNetBeforeTribute = normalizeZero(directGross - directExpensesBeforeTribute);
    let maxUrbanSettlementFamilies = 0;
    for (const s of acc.includedSettlements) {
      if (s.urbanFamilies > maxUrbanSettlementFamilies) {
        maxUrbanSettlementFamilies = s.urbanFamilies;
      }
    }
    directMetricsByDomainId.set(domain.id, {
      directFamilies: normalizeZero(rFam + piltFam + uFam + mFam),
      directFiscalFamilies: normalizeZero(rFam + piltFam + fiscalUFam + mFam),
      directSixMileHexes: normalizeZero(acc.effectiveSixMileHexes),
      directGrossRevenueGp: directGross,
      directNetIncomeBeforeTributeGp: directNetBeforeTribute,
      directRuralFamilies: rFam,
      directUrbanFamilies: uFam,
      maxUrbanSettlementFamilies,
      hasMonopolyCharters: (fiscal.monopolies?.length ?? 0) > 0,
      dwarvenVaultSummary: vaultSummary,
    });
  }
  const feudalNetwork = computeFeudalRealmNetwork({
    domains,
    rulers,
    directMetricsByDomainId,
    politicsRules,
    barbarianMaxFamiliesPer6Mi: getBarbarianMaxFamiliesPer6Mi(demographicRules),
  });

  // 5. Finalize DomainFiscalLedger for every domain
  for (const domain of domains) {
    const acc = accByDomain.get(domain.id)!;
    const fiscal = acc.fiscal;
    const realmNode = feudalNetwork.byDomainId.get(domain.id);
    const vaultSummary = dwarvenVaultByDomainId.get(domain.id) ?? null;

    const ruralFamilies = acc.ruralFamilies <= EPS ? 0 : normalizeZero(acc.ruralFamilies);
    const piltgarinFamilies = vaultSummary?.piltgarinFamilies ?? 0;
    const piltgarinLandRevenueGp = vaultSummary?.piltgarinLandRevenueGp ?? 0;
    const piltgarinServiceRevenueGp = vaultSummary?.piltgarinServiceRevenueGp ?? 0;
    const piltgarinTaxRevenueGp = vaultSummary?.piltgarinTaxRevenueGp ?? 0;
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
    const hexMinerFamilies = acc.hexMinerFamilies <= EPS ? 0 : normalizeZero(acc.hexMinerFamilies);
    const mineRecordFamilies =
      acc.mineRecordFamilies <= EPS ? 0 : normalizeZero(acc.mineRecordFamilies);
    const minerFamilies = normalizeZero(hexMinerFamilies + mineRecordFamilies);
    const totalFamilies = normalizeZero(
      ruralFamilies + piltgarinFamilies + urbanFamilies + minerFamilies,
    );

    const rawRuralLandRevenueGp =
      acc.ruralLandRevenueGp <= EPS ? 0 : normalizeZero(acc.ruralLandRevenueGp);
    const transitionalRuralAdj =
      transitionalAdjByDomainId.get(domain.id) ??
      computeTransitionalRuralLandAdjustment(
        domain,
        ruralFamilies,
        rawRuralLandRevenueGp,
        acc.effectiveSixMileHexes,
      );
    const ruralLandRevenueGp = transitionalRuralAdj.adjustedRuralLandRevGp;
    const weightedAverageLV =
      serfEquivalent > EPS ? normalizeZero(rawRuralLandRevenueGp / serfEquivalent) : null;

    // Secular Revenue
    const manualMiningRevenueGp = normalizeZero(fiscal.manualMiningRevenueGp);
    const landRevenueGp = normalizeZero(
      ruralLandRevenueGp + piltgarinLandRevenueGp + manualMiningRevenueGp,
    );
    const miningRevenueGp =
      Math.abs(acc.miningRevenueGp) <= EPS ? 0 : normalizeZero(acc.miningRevenueGp);
    const miningRegalianRevenueGp =
      Math.abs(acc.miningRegalianRevenueGp) <= EPS ? 0 : normalizeZero(acc.miningRegalianRevenueGp);
    const miningErbkuxRevenueGp =
      Math.abs(acc.miningErbkuxRevenueGp) <= EPS ? 0 : normalizeZero(acc.miningErbkuxRevenueGp);
    const ruralServiceRevenueGp = normalizeZero(serfEquivalent * 4 + piltgarinServiceRevenueGp);
    const urbanServiceRevenueGp = normalizeZero(acc.urbanServiceRevenueGp);
    const serviceRevenueGp = normalizeZero(ruralServiceRevenueGp + urbanServiceRevenueGp);
    const ruralTaxRevenueGp = normalizeZero(
      ruralFamilies * fiscal.ruralTaxRateGp + piltgarinTaxRevenueGp,
    );
    const urbanTaxRevenueGp = normalizeZero(acc.urbanTaxRevenueGp);
    const taxRevenueGp = normalizeZero(ruralTaxRevenueGp + urbanTaxRevenueGp);
    const tradeRevenueGp = normalizeZero(acc.tradeRevenueGp);
    const settlementMonopolyRevenueGp = normalizeZero(acc.settlementMonopolyRevenueGp);
    const domainMonopolyRevenueGp = normalizeZero(acc.domainMonopolyRevenueGp);
    const monopolyRevenueGp = normalizeZero(
      settlementMonopolyRevenueGp + domainMonopolyRevenueGp,
    );
    const autoTributeReceivedGp = normalizeZero(realmNode?.autoTributeReceivedGp ?? 0);
    const manualTributeReceivedGp = normalizeZero(fiscal.manualTributeReceivedGp);
    const tributeReceivedGp = normalizeZero(autoTributeReceivedGp + manualTributeReceivedGp);
    const tributeEfficiencyRate = realmNode?.tributeEfficiencyRate ?? 1.0;
    const totalRevenueGp = normalizeZero(
      landRevenueGp +
        miningRevenueGp +
        serviceRevenueGp +
        taxRevenueGp +
        tradeRevenueGp +
        monopolyRevenueGp +
        tributeReceivedGp,
    );

    // Secular Expenses (< 75 urban family hamlets incur 0 gp urban expenses per RR p. 352;
    // Stage 9 MineRecord families use exact charter-tier expenses without double-counting legacy hexMinerFamilies)
    const garrisonBaseFamilies =
      ruralFamilies + piltgarinFamilies + fiscalUrbanFamilies + hexMinerFamilies;
    const garrisonExpenseGp = normalizeZero(
      garrisonBaseFamilies * fiscal.garrisonRateGp + acc.miningGarrisonExpenseGp,
    );
    const ruralLiturgyExpenseGp = normalizeZero(
      (serfEquivalent + piltgarinFamilies) * fiscal.liturgyRateGp,
    );
    const urbanLiturgyExpenseGp = normalizeZero(
      domainPaidLiturgyUrbanFamilies * fiscal.liturgyRateGp,
    );
    const minerLiturgyExpenseGp = normalizeZero(
      hexMinerFamilies * fiscal.liturgyRateGp + acc.miningLiturgyExpenseGp,
    );
    const liturgyExpenseGp = normalizeZero(
      ruralLiturgyExpenseGp + urbanLiturgyExpenseGp + minerLiturgyExpenseGp,
    );
    const titheBaseFamilies =
      serfEquivalent + piltgarinFamilies + fiscalUrbanFamilies + hexMinerFamilies;
    const titheExpenseGp = normalizeZero(
      titheBaseFamilies * fiscal.titheRateGp + acc.miningTitheExpenseGp,
    );
    const familyUpkeepExpenseGp = normalizeZero(
      titheBaseFamilies * fiscal.upkeepRateGp + acc.miningUpkeepExpenseGp,
    );
    const settlementStrongholdValueGp = normalizeZero(acc.settlementStrongholdValueGp);
    const domainExtraStrongholdValueGp = normalizeZero(fiscal.strongholdValueGp);
    const totalStrongholdValueGp = normalizeZero(
      settlementStrongholdValueGp + domainExtraStrongholdValueGp,
    );
    const assumeMinimumStrongholdBuilt = fiscal.assumeMinimumStrongholdBuilt === true;
    const effectiveSixMileHexes = normalizeZero(acc.effectiveSixMileHexes);
    const minimumStrongholdValueGp = computeMinimumStrongholdValueGp(
      getEffectiveDomainClassification(domain),
      effectiveSixMileHexes,
    );
    const rawStrongholdDeltaGp = normalizeZero(
      totalStrongholdValueGp - minimumStrongholdValueGp,
    );
    const strongholdBenchmarkDeltaGp = assumeMinimumStrongholdBuilt
      ? Math.max(0, rawStrongholdDeltaGp)
      : rawStrongholdDeltaGp;
    const strongholdMaintenanceGp =
      totalStrongholdValueGp > 0
        ? normalizeZero(totalStrongholdValueGp * STRONGHOLD_MAINTENANCE_RATE_MONTHLY)
        : 0;
    const upkeepExpenseGp = normalizeZero(familyUpkeepExpenseGp + strongholdMaintenanceGp);
    const hasLiege = Boolean(realmNode?.liegeDomainId);
    const tributeMode = realmNode?.tributeMode ?? (domain.tributeMode ?? 'rr_formula');
    const rrBenchmarkTributeGp = normalizeZero(realmNode?.rrBenchmarkTributeGp ?? 0);
    const tributeDeltaFromBenchmarkGp = normalizeZero(
      realmNode?.tributeDeltaFromBenchmarkGp ?? 0,
    );
    const tributeDeviationPct = realmNode?.tributeDeviationPct ?? null;
    const tributeDeviationWarning = realmNode?.tributeDeviationWarning ?? null;
    const tributeNeedsRenegotiation = realmNode?.tributeNeedsRenegotiation ?? false;
    const tributeNotes = domain.tributeNotes ?? '';
    const autoTributePaidGp = normalizeZero(realmNode?.tributePaidToLiegeGp ?? 0);
    const manualTributePaidGp = normalizeZero(fiscal.manualTributePaidGp);
    const tributePaidGp = normalizeZero(autoTributePaidGp + manualTributePaidGp);
    const tributePaidFormula =
      realmNode?.tributePaidFormula ?? 'Independent sovereign (no liege tribute)';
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
    const miningFreeholderXpAdjustmentGp =
      Math.abs(acc.miningFreeholderXpAdjustmentGp) <= EPS
        ? 0
        : normalizeZero(acc.miningFreeholderXpAdjustmentGp);
    const ruralFreeholderXpAdj =
      Math.abs(acc.freeholderXpAdjustmentGp) <= EPS
        ? 0
        : normalizeZero(acc.freeholderXpAdjustmentGp);
    const freeholderXpAdjustmentGp = normalizeZero(
      ruralFreeholderXpAdj + miningFreeholderXpAdjustmentGp,
    );
    const incomeForXpPurposesGp = normalizeZero(
      netMonthlyIncomeGp + freeholderXpAdjustmentGp,
    );
    const incomeForXpFormulaSummary =
      freeholderEquivalent > EPS || Math.abs(miningFreeholderXpAdjustmentGp) > EPS
        ? `Net ${formatCompact(netMonthlyIncomeGp)} gp + Freeholder/Gewerken XP Adj ${formatCompact(freeholderXpAdjustmentGp)} gp${
            Math.abs(miningFreeholderXpAdjustmentGp) > EPS
              ? ` (incl. ${formatCompact(miningFreeholderXpAdjustmentGp)} gp mining)`
              : ` (${formatCompact(freeholderEquivalent)} free-eq fam)`
          } = ${formatCompact(incomeForXpPurposesGp)} gp/mo`
        : `Net ${formatCompact(netMonthlyIncomeGp)} gp (0 freeholder-eq fam) = ${formatCompact(incomeForXpPurposesGp)} gp/mo`;

    // Ecclesiastical Estates Side-Readout (strictly separate from secular treasury)
    const churchSerfEquivalent =
      acc.churchSerfEquivalent <= EPS ? 0 : normalizeZero(acc.churchSerfEquivalent);
    const churchFreeholderEquivalent =
      acc.churchFreeholderEquivalent <= EPS ? 0 : normalizeZero(acc.churchFreeholderEquivalent);
    const estimatedMiningErbkuxGp =
      acc.churchMiningErbkuxGp <= EPS ? 0 : normalizeZero(acc.churchMiningErbkuxGp);
    const ruralChurchEstatesGp =
      acc.churchEstateRevenueGp <= EPS ? 0 : normalizeZero(acc.churchEstateRevenueGp);
    const estimatedLandlordRevenueGp = normalizeZero(
      ruralChurchEstatesGp + estimatedMiningErbkuxGp,
    );
    const churchFormulaSummary =
      churchRuralFamilies > EPS && estimatedMiningErbkuxGp > EPS
        ? `${formatCompact(churchSerfEquivalent)} church serf-eq × (LV + 4) + ${formatCompact(estimatedMiningErbkuxGp)} gp Church Erbkux = ${formatCompact(estimatedLandlordRevenueGp)} gp/mo (separate from secular treasury)`
        : churchRuralFamilies > EPS
          ? `${formatCompact(churchSerfEquivalent)} church serf-eq × (LV + 4) = ${formatCompact(estimatedLandlordRevenueGp)} gp/mo (separate from secular treasury)`
          : estimatedMiningErbkuxGp > EPS
            ? `Church surface Erbkux / Quarry Gale = ${formatCompact(estimatedMiningErbkuxGp)} gp/mo (separate from secular treasury)`
            : '0 church families';

    const autoMilitiaGarrisonCreditGp = getAutoMilitiaGarrisonCreditGp(domain);
    const levySummary = computeDomainLevySummary({
      domain,
      ruralFamilies,
      fiscalFamilies: ruralFamilies + piltgarinFamilies + fiscalUrbanFamilies + minerFamilies,
    });

    result.set(domain.id, {
      domainId: domain.id,
      fiscal,
      ruralFamilies,
      secularRuralFamilies,
      churchRuralFamilies,
      serfEquivalent,
      freeholderEquivalent,
      fiscalUrbanFamilies,
      garrisonBaseFamilies,
      liturgyBaseFamilies:
        serfEquivalent + piltgarinFamilies + domainPaidLiturgyUrbanFamilies + hexMinerFamilies,
      titheBaseFamilies,
      miningGarrisonExpenseGp: acc.miningGarrisonExpenseGp,
      miningLiturgyExpenseGp: acc.miningLiturgyExpenseGp,
      miningTitheExpenseGp: acc.miningTitheExpenseGp,
      urbanFamilies,
      domainPaidLiturgyUrbanFamilies,
      minerFamilies,
      totalFamilies,
      weightedAverageLV,
      ...(transitionalRuralAdj.excessRuralFamilies > EPS
        ? {
            transitionalExcessRuralFamilies: transitionalRuralAdj.excessRuralFamilies,
            transitionalHalfLandRevDiscountGp: transitionalRuralAdj.halfLandRevDiscountGp,
          }
        : {}),
      ruralLandRevenueGp,
      manualMiningRevenueGp,
      landRevenueGp,
      miningRevenueGp,
      miningRegalianRevenueGp,
      miningErbkuxRevenueGp,
      ruralServiceRevenueGp,
      urbanServiceRevenueGp,
      serviceRevenueGp,
      ruralTaxRevenueGp,
      urbanTaxRevenueGp,
      taxRevenueGp,
      tradeRevenueGp,
      settlementMonopolyRevenueGp,
      domainMonopolyRevenueGp,
      monopolyRevenueGp,
      autoTributeReceivedGp,
      manualTributeReceivedGp,
      tributeReceivedGp,
      tributeEfficiencyRate,
      totalRevenueGp,
      garrisonExpenseGp,
      ruralLiturgyExpenseGp,
      urbanLiturgyExpenseGp,
      minerLiturgyExpenseGp,
      liturgyExpenseGp,
      titheExpenseGp,
      familyUpkeepExpenseGp,
      settlementStrongholdValueGp,
      domainExtraStrongholdValueGp,
      totalStrongholdValueGp,
      effectiveSixMileHexes,
      minimumStrongholdValueGp,
      assumeMinimumStrongholdBuilt,
      strongholdBenchmarkDeltaGp,
      strongholdMaintenanceGp,
      upkeepExpenseGp,
      hasLiege,
      tributeMode,
      rrBenchmarkTributeGp,
      tributeDeltaFromBenchmarkGp,
      tributeDeviationPct,
      tributeDeviationWarning,
      tributeNeedsRenegotiation,
      tributeNotes,
      autoTributePaidGp,
      manualTributePaidGp,
      tributePaidGp,
      tributePaidFormula,
      totalExpensesGp,
      totalExpensesExcludingGarrisonGp,
      netMonthlyIncomeGp,
      freeholderXpAdjustmentGp,
      miningFreeholderXpAdjustmentGp,
      incomeForXpPurposesGp,
      incomeForXpFormulaSummary,
      ecclesiasticalEstates: {
        churchFamilies: churchRuralFamilies,
        churchSerfEquivalent,
        churchFreeholderEquivalent,
        estimatedMiningErbkuxGp,
        estimatedLandlordRevenueGp,
        formulaSummary: churchFormulaSummary,
      },
      includedSettlements: acc.includedSettlements,
      excludedFreeCities: acc.excludedFreeCities,
      domainMonopolyContributions: acc.domainMonopolyContributions,
      mineContributions: acc.mineContributions,
      ruralContributions: acc.ruralContributions,
      ...(piltgarinFamilies > 0 ? { piltgarinFamilies, piltgarinLandRevenueGp } : {}),
      ...(autoMilitiaGarrisonCreditGp > 0 ? { autoMilitiaGarrisonCreditGp } : {}),
      ...(vaultSummary ? { dwarvenVaultSummary: vaultSummary } : {}),
      levySummary,
    });
  }

  return { domainEconomies: result, feudalRealmNetwork: feudalNetwork };
}

export function computeDomainEconomies(
  params: Parameters<typeof computeDomainFiscalState>[0],
): Map<string, DomainFiscalLedger> {
  return computeDomainFiscalState(params).domainEconomies;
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
  featureIndex?: HexFeatureIndex,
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
    featureIndex,
    baseConfig,
    calibration,
  });
  const isWater = lv.diceFormula === '0 (Water)';

  const direct = getLayerForResolution(hexLayers, resolution)[key];
  const hasDirectDemo = Boolean(direct?.demographics);

  // Resolve owning domain rural tax rate(s) using O(1) cached domain & territory indexes (P-01)
  const domainById = getDomainMapCached(domains);
  const directPieces = getDirectTerritoriesInHex(cleanCoord, resolution, territories);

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

    const [p0, p1] = directPieces;
    if (
      directPieces.length === 2 &&
      p0 &&
      p1 &&
      p0.part.kind === 'half' &&
      p1.part.kind === 'half' &&
      p0.part.axis === p1.part.axis
    ) {
      const r0 = taxRateForDomainId(p0.domainId);
      const r1 = taxRateForDomainId(p1.domainId);
      return (r0 + r1) / 2;
    }

    if (directPieces.length === 1 && p0) {
      return taxRateForDomainId(p0.domainId);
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
      // whose center rounds into an empty neighbor). Keep serf-family weights and pixel-area
      // weights strictly separate so incommensurable units are never added into one denominator.
      let serfWeightedLvSum = 0;
      let serfWeightedLvDenom = 0;
      let areaWeightedLvSum = 0;
      let areaWeightedLvDenom = 0;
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
          featureIndex,
          baseConfig,
          calibration,
        });
        const cEquiv = computeSerfFreeholderEquivalence(c.secularSerfdom, c.churchFamilies);
        if (cEquiv.serfEquivalent > EPS) {
          serfWeightedLvSum += cLv.effectiveLV * cEquiv.serfEquivalent;
          serfWeightedLvDenom += cEquiv.serfEquivalent;
        }
        if (c.areaPx2 > EPS) {
          areaWeightedLvSum += cLv.effectiveLV * c.areaPx2;
          areaWeightedLvDenom += c.areaPx2;
        }
        totalLandRev += cEquiv.serfEquivalent * cLv.effectiveLV;
        totalRural += cEquiv.ruralFamilies;
        totalSerfEq += cEquiv.serfEquivalent;
      }

      const effectiveLV =
        serfWeightedLvDenom > EPS
          ? normalizeZero(serfWeightedLvSum / serfWeightedLvDenom)
          : areaWeightedLvDenom > EPS
            ? normalizeZero(areaWeightedLvSum / areaWeightedLvDenom)
            : lv.effectiveLV;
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
