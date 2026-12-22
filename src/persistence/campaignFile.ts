import {
  createDefaultCampaignClockState,
  sanitizeCampaignClockState,
  type CampaignClockState,
} from '../campaign/campaignClock';
import {
  hexKey,
  isHexRecordEmpty,
  isTerrainType,
  normalizeTags,
  parseHexKey,
  type HexRecord,
  type HexResolutionMiles,
} from '../campaign/hexData';
import { hexSteps, type HexRoadRecord } from '../campaign/hexRoads';
import {
  FEATURE_PRESET_BY_ID,
  SETTLEMENT_TYPE_BY_ID,
  isFeatureCategory,
  isMarketClass,
  isSettlementTypeId,
  type CustomFeatureTemplate,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  clampPixelsPerMile,
  type CalibrationSegment,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import type { HexPartSelector } from '../geometry/polygonIntersection';
import {
  DOMAIN_COLOR_PALETTE,
  isDomainClassification,
  isHexHalfSide,
  isHexSplitAxis,
  normalizeTerritoryPieces,
  sanitizeDomainRecord,
  type DomainRecord,
  type DomainTerritoryPiece,
  type TerritoryAssignmentEntry,
} from '../politics/domains';
import {
  createDefaultPoliticsRules,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
} from '../politics/politicsTypes';
import {
  sanitizeDomainVassalLinks,
  sanitizePoliticsRules,
  sanitizeRulerRecord,
} from '../politics/rulers';
import { normalizeRaceComposition } from '../simulation/demographics';
import { hashFnv1a32 } from '../simulation/prng';
import {
  BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI,
  DEFAULT_DEMOGRAPHIC_RULES,
  createDefaultDemographicRules,
  createDefaultRaceComposition,
  createDefaultSerfdomCounts,
  createZeroSerfdomCounts,
  hasNonEmptyDemographics,
  isDefaultHumanRaceComposition,
  type ChurchShareMode,
  type CustomRaceShare,
  type DemographicRulesConfig,
  type HalfHexDemographicsOverride,
  type HexDemographics,
  type RaceComposition,
  type RoundingMode,
  type RuralDemographicProfile,
  type SerfdomCounts,
} from '../simulation/demographicTypes';
import {
  hasNonEmptyLandValue,
  type HexLandValueData,
  type HexOreMode,
  type JjOreGrade,
} from '../simulation/economyTypes';
import {
  BERGREGAL_PRESET_BY_ID,
  createDefaultMiningRules,
  isBergrechtCharterTier,
  isMineDepositType,
  isMineLaborRegime,
  type BergregalPresetId,
  type DefaultCharterTierMode,
  type MineRecord,
  type MineSurfaceOwnerMode,
  type MiningRulesConfig,
} from '../simulation/miningTypes';
import {
  createDefaultSimulationRules,
  sanitizeSimulationRules,
  type SimulationRulesConfig,
} from '../simulation/moraleSimulation';
import {
  createDefaultCampaignMarketState,
  createDefaultMarketRules,
  isDefaultCampaignMarketState,
  isDefaultMarketRules,
  sanitizeCampaignMarketState,
  sanitizeMarketRules,
  sanitizeSettlementMarketData,
  sanitizeTradeRoutes,
  type CampaignMarketState,
  type MarketRulesConfig,
  type TradeRouteRecord,
} from '../simulation/marketTypes';

export const CAMPAIGN_SCHEMA_VERSION = 11;
export const CAMPAIGN_STORAGE_KEY = 'c1028.campaign.v11';
export const LEGACY_V10_STORAGE_KEY = 'c1028.campaign.v10';
export const LEGACY_V9_STORAGE_KEY = 'c1028.campaign.v9';
export const LEGACY_V8_STORAGE_KEY = 'c1028.campaign.v8';
export const LEGACY_V7_STORAGE_KEY = 'c1028.campaign.v7';
export const LEGACY_V6_STORAGE_KEY = 'c1028.campaign.v6';
export const LEGACY_V5_STORAGE_KEY = 'c1028.campaign.v5';
export const LEGACY_V4_STORAGE_KEY = 'c1028.campaign.v4';
export const LEGACY_V3_STORAGE_KEY = 'c1028.campaign.v3';
export const LEGACY_V2_STORAGE_KEY = 'c1028.campaign.v2';
export const LEGACY_V1_STORAGE_KEY = 'c1028.campaign.v1';
export const LEGACY_STAGE2_STORAGE_KEY = 'c1028.stage2.gridConfig.v1';

export interface CampaignMapReference {
  fileName: string | null;
  width: number;
  height: number;
}

export interface CampaignDocumentV11 {
  schemaVersion: typeof CAMPAIGN_SCHEMA_VERSION;
  app: 'C1028';
  campaignName: string;
  updatedAt: string;
  mapReference: CampaignMapReference;
  calibration: ScaleCalibration;
  grid: HexGridConfig;
  /** Primary regional 6-mile hex records keyed by canonical axial "${q},${r}". */
  hexes6mi: Record<string, HexRecord>;
  /** Sparse 3-mile hex override records (inherit from 6-mile where absent). */
  hexes3mi: Record<string, HexRecord>;
  /** Sparse 1-mile hex override records (inherit from 3-mile / 6-mile where absent). */
  hexes1mi: Record<string, HexRecord>;
  /** Independent settlement entities anchored by precise image pixel coordinates. */
  settlements: SettlementRecord[];
  /** Independent geographical / terrain feature entities anchored by image pixel coordinates. */
  features: GeoFeatureRecord[];
  /** User-defined reusable custom geographical feature templates. */
  customFeatureTemplates: CustomFeatureTemplate[];
  /** Political domains (estates, baronies, counties, duchies, free cities, ecclesiastical realms, transitional & senatorial republics). */
  domains: DomainRecord[];
  /** Direct territorial holdings (full hexes and half-hexes across 6-mi / 3-mi / 1-mi grids). */
  domainTerritories: DomainTerritoryPiece[];
  /** Stage 7 character rulers (with levels, Charisma, proficiencies, and personal unions). */
  rulers: RulerCharacterRecord[];
  /** Stage 7 configurable feudal allegiance, loyalty & tribute rules. */
  politicsRules: PoliticsRulesConfig;
  /** Campaign-level configurable demographic, serfdom, church, and racial urban rules. */
  demographicRules: DemographicRulesConfig;
  /** Stage 9 coordinate-anchored mines & quarries (multiscale-safe). */
  mines: MineRecord[];
  /** Stage 9 configurable medieval human mining, quarrying & Bergrecht rules. */
  miningRules: MiningRulesConfig;
  /** Stage 12 foundation: Generative vs. Campaign mode, `dd-mm-yyyy` clock, baseline/dated snapshots & chronicle. */
  campaignClock: CampaignClockState;
  /** Stage 11 configurable monthly morale, independent city morale & growth simulation rules. */
  simulationRules: SimulationRulesConfig;
  /** Stage 13a configurable ACKS II RAW & optional C1028 dynamic market rules (backfilled with defaults on older v11 saves). */
  marketRules: MarketRulesConfig;
  /** Stage 13c monthly market state: active annual harvest carryover & roll nonces (omitted from JSON when default). */
  marketState?: CampaignMarketState;
  /** Stage 13b mapped trade routes (omitted from JSON when empty for v11 backwards-compatible export parity). */
  tradeRoutes: TradeRouteRecord[];
  /** Roads independent of settlement trade. Older v11 documents omit this array. */
  hexRoads: HexRoadRecord[];
}

export type CampaignDocumentV10 = CampaignDocumentV11;
export type CampaignDocumentV9 = CampaignDocumentV11;
export type CampaignDocumentV8 = CampaignDocumentV11;
export type CampaignDocumentV7 = CampaignDocumentV11;
export type CampaignDocumentV6 = CampaignDocumentV11;
export type CampaignDocumentV5 = CampaignDocumentV11;
export type CampaignDocumentV4 = CampaignDocumentV11;
export type CampaignDocument = CampaignDocumentV11;

function sanitizeResolutionMiles(raw: unknown): HexResolutionMiles {
  if (raw === 3 || raw === 1) return raw;
  return 6;
}

export function createInitialCampaignDocument(
  overrides?: Partial<
    Pick<
      CampaignDocumentV11,
      | 'campaignName'
      | 'mapReference'
      | 'calibration'
      | 'grid'
      | 'hexes6mi'
      | 'hexes3mi'
      | 'hexes1mi'
      | 'settlements'
      | 'features'
      | 'customFeatureTemplates'
      | 'domains'
      | 'domainTerritories'
      | 'rulers'
      | 'politicsRules'
      | 'demographicRules'
      | 'mines'
      | 'miningRules'
      | 'campaignClock'
      | 'simulationRules'
      | 'marketRules'
      | 'marketState'
      | 'tradeRoutes'
      | 'hexRoads'
    >
  >,
): CampaignDocumentV11 {
  return {
    schemaVersion: CAMPAIGN_SCHEMA_VERSION,
    app: 'C1028',
    campaignName: overrides?.campaignName ?? 'Arrat Campaign',
    updatedAt: new Date().toISOString(),
    mapReference: overrides?.mapReference ?? {
      fileName: null,
      width: 0,
      height: 0,
    },
    calibration: overrides?.calibration
      ? { ...overrides.calibration }
      : { ...ARRAT_DEFAULT_CALIBRATION },
    grid: overrides?.grid ? { ...overrides.grid } : { ...ARRAT_DEFAULT_HEX_GRID },
    hexes6mi: overrides?.hexes6mi ?? {},
    hexes3mi: overrides?.hexes3mi ?? {},
    hexes1mi: overrides?.hexes1mi ?? {},
    settlements: overrides?.settlements ?? [],
    features: overrides?.features ?? [],
    customFeatureTemplates: overrides?.customFeatureTemplates ?? [],
    domains: overrides?.domains ?? [],
    domainTerritories: overrides?.domainTerritories ?? [],
    rulers: overrides?.rulers ?? [],
    politicsRules: overrides?.politicsRules
      ? { ...overrides.politicsRules }
      : createDefaultPoliticsRules(),
    demographicRules: overrides?.demographicRules
      ? {
          ...overrides.demographicRules,
          growthLimitsPer6Mi: { ...overrides.demographicRules.growthLimitsPer6Mi },
        }
      : createDefaultDemographicRules(),
    mines: overrides?.mines ?? [],
    miningRules: overrides?.miningRules
      ? { ...overrides.miningRules }
      : createDefaultMiningRules(),
    campaignClock: overrides?.campaignClock
      ? sanitizeCampaignClockState(overrides.campaignClock)
      : createDefaultCampaignClockState(),
    simulationRules: overrides?.simulationRules
      ? sanitizeSimulationRules(overrides.simulationRules)
      : createDefaultSimulationRules(),
    marketRules: overrides?.marketRules
      ? sanitizeMarketRules(overrides.marketRules)
      : createDefaultMarketRules(),
    marketState: overrides?.marketState
      ? sanitizeCampaignMarketState(overrides.marketState)
      : createDefaultCampaignMarketState(),
    tradeRoutes: overrides?.tradeRoutes ? sanitizeTradeRoutes(overrides.tradeRoutes) : [],
    hexRoads: parseHexRoads(overrides?.hexRoads),
  };
}

function sanitizeCalibrationSegment(raw: unknown): CalibrationSegment | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const a = obj.pointA as Record<string, unknown> | undefined;
  const b = obj.pointB as Record<string, unknown> | undefined;
  const knownMiles = obj.knownMiles;
  if (
    !a ||
    !b ||
    typeof a.x !== 'number' ||
    typeof a.y !== 'number' ||
    typeof b.x !== 'number' ||
    typeof b.y !== 'number' ||
    typeof knownMiles !== 'number' ||
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y) ||
    !Number.isFinite(knownMiles) ||
    knownMiles <= 0
  ) {
    return undefined;
  }
  return {
    pointA: { x: a.x, y: a.y },
    pointB: { x: b.x, y: b.y },
    knownMiles,
  };
}

function sanitizeCalibration(raw: unknown): ScaleCalibration {
  if (typeof raw !== 'object' || raw === null) {
    return { ...ARRAT_DEFAULT_CALIBRATION };
  }
  const obj = raw as Record<string, unknown>;
  const pixelsPerMile =
    typeof obj.pixelsPerMile === 'number'
      ? clampPixelsPerMile(obj.pixelsPerMile)
      : ARRAT_DEFAULT_CALIBRATION.pixelsPerMile;
  const referenceSegment = sanitizeCalibrationSegment(obj.referenceSegment);
  return referenceSegment ? { pixelsPerMile, referenceSegment } : { pixelsPerMile };
}

function sanitizeGridConfig(raw: unknown): HexGridConfig {
  if (typeof raw !== 'object' || raw === null) {
    return { ...ARRAT_DEFAULT_HEX_GRID };
  }
  const obj = raw as Record<string, unknown>;
  return {
    visible: typeof obj.visible === 'boolean' ? obj.visible : ARRAT_DEFAULT_HEX_GRID.visible,
    hexMiles: sanitizeResolutionMiles(obj.hexMiles),
    orientation:
      obj.orientation === 'flat-top' || obj.orientation === 'pointy-top'
        ? obj.orientation
        : ARRAT_DEFAULT_HEX_GRID.orientation,
    originX:
      typeof obj.originX === 'number' && Number.isFinite(obj.originX)
        ? obj.originX
        : ARRAT_DEFAULT_HEX_GRID.originX,
    originY:
      typeof obj.originY === 'number' && Number.isFinite(obj.originY)
        ? obj.originY
        : ARRAT_DEFAULT_HEX_GRID.originY,
    opacity:
      typeof obj.opacity === 'number' && Number.isFinite(obj.opacity)
        ? Math.min(1, Math.max(0, obj.opacity))
        : ARRAT_DEFAULT_HEX_GRID.opacity,
    color:
      typeof obj.color === 'string' && obj.color.trim().length > 0
        ? obj.color
        : ARRAT_DEFAULT_HEX_GRID.color,
    lineWidth:
      typeof obj.lineWidth === 'number' && Number.isFinite(obj.lineWidth)
        ? Math.min(4, Math.max(0.5, obj.lineWidth))
        : ARRAT_DEFAULT_HEX_GRID.lineWidth,
    showCoordinates:
      typeof obj.showCoordinates === 'boolean'
        ? obj.showCoordinates
        : ARRAT_DEFAULT_HEX_GRID.showCoordinates,
  };
}

function sanitizeRoundingMode(raw: unknown): RoundingMode {
  if (raw === 'floor' || raw === 'ceil' || raw === 'round') return raw;
  return 'round';
}

function sanitizePositiveNumber(raw: unknown, fallback: number, min = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(min, raw);
  }
  return fallback;
}

export function sanitizeDemographicRules(raw: unknown): DemographicRulesConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return createDefaultDemographicRules();
  }
  const obj = raw as Record<string, unknown>;
  const rawLimits =
    typeof obj.growthLimitsPer6Mi === 'object' && obj.growthLimitsPer6Mi !== null
      ? (obj.growthLimitsPer6Mi as Record<string, unknown>)
      : {};

  const rawBarbCap = obj.barbarianMaxFamiliesPer6Mi;
  const customBarbarianCap =
    typeof rawBarbCap === 'number' && Number.isFinite(rawBarbCap) && rawBarbCap >= 0
      ? Math.round(rawBarbCap)
      : BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI;

  return {
    personsPerFamily: sanitizePositiveNumber(
      obj.personsPerFamily,
      DEFAULT_DEMOGRAPHIC_RULES.personsPerFamily,
      0.5,
    ),
    growthLimitsPer6Mi: {
      outlands: Math.round(
        sanitizePositiveNumber(
          rawLimits.outlands,
          DEFAULT_DEMOGRAPHIC_RULES.growthLimitsPer6Mi.outlands,
          0,
        ),
      ),
      borderlands: Math.round(
        sanitizePositiveNumber(
          rawLimits.borderlands,
          DEFAULT_DEMOGRAPHIC_RULES.growthLimitsPer6Mi.borderlands,
          0,
        ),
      ),
      civilized: Math.round(
        sanitizePositiveNumber(
          rawLimits.civilized,
          DEFAULT_DEMOGRAPHIC_RULES.growthLimitsPer6Mi.civilized,
          0,
        ),
      ),
    },
    ...(customBarbarianCap !== BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI
      ? { barbarianMaxFamiliesPer6Mi: customBarbarianCap }
      : {}),
    enableLittoralWaterBonus:
      typeof obj.enableLittoralWaterBonus === 'boolean'
        ? obj.enableLittoralWaterBonus
        : DEFAULT_DEMOGRAPHIC_RULES.enableLittoralWaterBonus,
    majorRiverCapMultiplier: sanitizePositiveNumber(
      obj.majorRiverCapMultiplier,
      DEFAULT_DEMOGRAPHIC_RULES.majorRiverCapMultiplier,
      0,
    ),
    churchRoundingMode: sanitizeRoundingMode(obj.churchRoundingMode),
    nonHumanDiversityCutoffPct: Math.min(
      100,
      sanitizePositiveNumber(
        obj.nonHumanDiversityCutoffPct,
        DEFAULT_DEMOGRAPHIC_RULES.nonHumanDiversityCutoffPct,
        0,
      ),
    ),
    racialTradeBonusGp: sanitizePositiveNumber(
      obj.racialTradeBonusGp !== undefined
        ? obj.racialTradeBonusGp
        : obj.nonHumanDiversityBonusGp !== undefined
          ? obj.nonHumanDiversityBonusGp
          : obj.elvenDwarvenMasteryBonusGp,
      DEFAULT_DEMOGRAPHIC_RULES.racialTradeBonusGp,
      0,
    ),
    enableCulturalDiversityMoralePenalty:
      typeof obj.enableCulturalDiversityMoralePenalty === 'boolean'
        ? obj.enableCulturalDiversityMoralePenalty
        : DEFAULT_DEMOGRAPHIC_RULES.enableCulturalDiversityMoralePenalty,
  };
}

function sanitizeSerfdomCounts(raw: unknown, fallbackTotal: number): SerfdomCounts {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return fallbackTotal > 0 ? createDefaultSerfdomCounts(fallbackTotal) : createZeroSerfdomCounts();
  }
  const obj = raw as Record<string, unknown>;
  const full =
    typeof obj.full_serf === 'number' && Number.isFinite(obj.full_serf)
      ? Math.max(0, Math.round(obj.full_serf))
      : 0;
  const twoThirds =
    typeof obj.two_thirds_serf === 'number' && Number.isFinite(obj.two_thirds_serf)
      ? Math.max(0, Math.round(obj.two_thirds_serf))
      : 0;
  const oneThird =
    typeof obj.one_third_serf === 'number' && Number.isFinite(obj.one_third_serf)
      ? Math.max(0, Math.round(obj.one_third_serf))
      : 0;
  const free =
    typeof obj.freeholder === 'number' && Number.isFinite(obj.freeholder)
      ? Math.max(0, Math.round(obj.freeholder))
      : 0;
  return {
    full_serf: full,
    two_thirds_serf: twoThirds,
    one_third_serf: oneThird,
    freeholder: free,
  };
}

function sanitizeRaceComposition(raw: unknown): RaceComposition | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const other: CustomRaceShare[] = [];
  if (Array.isArray(obj.other)) {
    for (const item of obj.other) {
      if (typeof item !== 'object' || item === null) continue;
      const entry = item as Record<string, unknown>;
      const label =
        typeof entry.label === 'string' && entry.label.trim().length > 0
          ? entry.label.trim()
          : typeof entry.id === 'string' && entry.id.trim().length > 0
            ? entry.id.trim()
            : '';
      if (!label) continue;
      const pct =
        typeof entry.pct === 'number' && Number.isFinite(entry.pct) ? Math.max(0, entry.pct) : 0;
      if (pct <= 0) continue;
      other.push({
        id: typeof entry.id === 'string' ? entry.id : label,
        label,
        pct,
      });
    }
  }
  return normalizeRaceComposition({
    humans: typeof obj.humans === 'number' ? obj.humans : 0,
    elves: typeof obj.elves === 'number' ? obj.elves : 0,
    dwarves: typeof obj.dwarves === 'number' ? obj.dwarves : 0,
    halflings: typeof obj.halflings === 'number' ? obj.halflings : 0,
    ...(other.length > 0 ? { other } : {}),
  });
}

function sanitizeRuralProfile(raw: unknown): RuralDemographicProfile {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      ruralFamilies: 0,
      churchMode: 'percent',
      churchSharePct: 0,
      churchFamilies: 0,
      secularSerfdom: createZeroSerfdomCounts(),
      churchSerfdom: createZeroSerfdomCounts(),
      raceComposition: createDefaultRaceComposition(),
    };
  }
  const obj = raw as Record<string, unknown>;
  const ruralFamilies =
    typeof obj.ruralFamilies === 'number' && Number.isFinite(obj.ruralFamilies)
      ? Math.max(0, Math.round(obj.ruralFamilies))
      : 0;
  const churchMode: ChurchShareMode = obj.churchMode === 'families' ? 'families' : 'percent';
  const churchSharePct =
    typeof obj.churchSharePct === 'number' && Number.isFinite(obj.churchSharePct)
      ? Math.min(100, Math.max(0, obj.churchSharePct))
      : 0;
  const churchFamilies =
    typeof obj.churchFamilies === 'number' && Number.isFinite(obj.churchFamilies)
      ? Math.min(ruralFamilies, Math.max(0, Math.round(obj.churchFamilies)))
      : 0;
  const approxChurch =
    churchMode === 'families'
      ? churchFamilies
      : Math.min(ruralFamilies, Math.round((ruralFamilies * churchSharePct) / 100));
  const approxSecular = Math.max(0, ruralFamilies - approxChurch);

  return {
    ruralFamilies,
    churchMode,
    churchSharePct,
    churchFamilies,
    secularSerfdom: sanitizeSerfdomCounts(obj.secularSerfdom, approxSecular),
    churchSerfdom: sanitizeSerfdomCounts(obj.churchSerfdom, approxChurch),
    raceComposition: sanitizeRaceComposition(obj.raceComposition) ?? createDefaultRaceComposition(),
    ...(obj.pinnedInDomainBrush === true ? { pinnedInDomainBrush: true } : {}),
  };
}

function sanitizeHexDemographics(
  raw: unknown,
  options?: { preserveExplicitZero?: boolean },
): HexDemographics | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const hasAnyRecognizedField =
    obj.explicitOverride === true ||
    obj.whole !== undefined ||
    obj.halfOverrides !== undefined ||
    obj.classificationOverride !== undefined ||
    obj.minerFamilies !== undefined ||
    obj.maxRuralFamiliesOverride !== undefined;
  if (!hasAnyRecognizedField) {
    return null;
  }

  const whole = sanitizeRuralProfile(obj.whole);
  let halfOverrides: HalfHexDemographicsOverride | null = null;
  if (typeof obj.halfOverrides === 'object' && obj.halfOverrides !== null) {
    const ho = obj.halfOverrides as Record<string, unknown>;
    if (isHexSplitAxis(ho.axis)) {
      halfOverrides = {
        axis: ho.axis,
        negative: sanitizeRuralProfile(ho.negative),
        positive: sanitizeRuralProfile(ho.positive),
      };
    }
  }

  const classificationOverride = isDomainClassification(obj.classificationOverride)
    ? obj.classificationOverride
    : null;
  const minerFamilies =
    typeof obj.minerFamilies === 'number' && Number.isFinite(obj.minerFamilies)
      ? Math.max(0, Math.round(obj.minerFamilies))
      : 0;
  const maxRuralFamiliesOverride =
    typeof obj.maxRuralFamiliesOverride === 'number' &&
    Number.isFinite(obj.maxRuralFamiliesOverride)
      ? Math.max(0, Math.round(obj.maxRuralFamiliesOverride))
      : null;

  // On fine layers (3-mi / 1-mi), an explicit demographics object—even with
  // 0 rural families and default settings—masks inherited coarser population
  // rather than being equivalent to "absent / inherit".
  const explicitOverride = Boolean(options?.preserveExplicitZero) || obj.explicitOverride === true;

  const result: HexDemographics = {
    whole,
    halfOverrides,
    classificationOverride,
    minerFamilies,
    maxRuralFamiliesOverride,
    ...(explicitOverride ? { explicitOverride: true } : {}),
  };
  return hasNonEmptyDemographics(result) ? result : null;
}

function sanitizeHexLandValue(raw: unknown): HexLandValueData | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const baseRoll =
    typeof obj.baseRoll === 'number' && Number.isFinite(obj.baseRoll)
      ? Math.max(0, Math.round(obj.baseRoll))
      : null;
  const rolledFormula =
    typeof obj.rolledFormula === 'string' && obj.rolledFormula.trim().length > 0
      ? obj.rolledFormula.trim()
      : null;
  const oreMode: HexOreMode = obj.oreMode === 'jj_lv_bonus' ? 'jj_lv_bonus' : 'bta_mines';
  const jjOreGrade: JjOreGrade | null =
    obj.jjOreGrade === 'precious' || obj.jjOreGrade === 'standard' ? obj.jjOreGrade : null;
  const improvementBonus =
    typeof obj.improvementBonus === 'number' && Number.isFinite(obj.improvementBonus)
      ? Math.min(3, Math.max(0, Math.round(obj.improvementBonus)))
      : 0;
  const landValueOverride =
    typeof obj.landValueOverride === 'number' && Number.isFinite(obj.landValueOverride)
      ? Math.max(0, Math.round(obj.landValueOverride * 100) / 100)
      : null;

  const result: HexLandValueData = {
    baseRoll,
    ...(rolledFormula ? { rolledFormula } : {}),
    oreMode,
    ...(jjOreGrade ? { jjOreGrade } : {}),
    improvementBonus,
    landValueOverride,
  };
  return hasNonEmptyLandValue(result) ? result : null;
}

function sanitizeHexMap(
  raw: unknown,
  options?: { preserveExplicitZeroDemographics?: boolean },
): Record<string, HexRecord> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }

  const result: Record<string, HexRecord> = {};
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    const coord = parseHexKey(key);
    if (!coord || typeof entry !== 'object' || entry === null) {
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const canonicalKey = `${coord.q},${coord.r}`;
    const demographics = sanitizeHexDemographics(obj.demographics, {
      preserveExplicitZero: options?.preserveExplicitZeroDemographics,
    });
    const landValue = sanitizeHexLandValue(obj.landValue);
    const record: HexRecord = {
      id: canonicalKey,
      q: coord.q,
      r: coord.r,
      name: typeof obj.name === 'string' ? obj.name : '',
      civilized: typeof obj.civilized === 'boolean' ? obj.civilized : false,
      domainsEnabledOverride:
        typeof obj.domainsEnabledOverride === 'boolean'
          ? obj.domainsEnabledOverride
          : null,
      terrain: isTerrainType(obj.terrain) ? obj.terrain : null,
      hasRiver: typeof obj.hasRiver === 'boolean' ? obj.hasRiver : false,
      hasMaritimeAccess:
        typeof obj.hasMaritimeAccess === 'boolean' ? obj.hasMaritimeAccess : false,
      tags: Array.isArray(obj.tags)
        ? normalizeTags(obj.tags.filter((t): t is string => typeof t === 'string'))
        : [],
      notes: typeof obj.notes === 'string' ? obj.notes : '',
      ...(demographics ? { demographics } : {}),
      ...(landValue ? { landValue } : {}),
    };

    if (!isHexRecordEmpty(record)) {
      result[canonicalKey] = record;
    }
  }
  return result;
}

function sanitizeSettlements(
  raw: unknown,
  validDomainIds?: ReadonlySet<string>,
): SettlementRecord[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const result: SettlementRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.x !== 'number' ||
      typeof obj.y !== 'number' ||
      !Number.isFinite(obj.x) ||
      !Number.isFinite(obj.y)
    ) {
      continue;
    }
    const rawId =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `stl-imported-${i + 1}`;
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    // Older generic detections only stored a numbered ID and the marker position.
    const anchor = obj.detectionAnchor;
    const detectionAnchor = isRecord(anchor) &&
      typeof anchor.x === 'number' && Number.isFinite(anchor.x) &&
      typeof anchor.y === 'number' && Number.isFinite(anchor.y)
      ? { x: anchor.x, y: anchor.y }
      : /^stl-map-detected-\d+$/.test(rawId) ? { x: obj.x, y: obj.y } : null;
    const settlementType = isSettlementTypeId(obj.settlementType)
      ? obj.settlementType
      : 'village';
    const fallbackFamilies = SETTLEMENT_TYPE_BY_ID[settlementType].defaultFamilies;
    const urbanFamilies =
      typeof obj.urbanFamilies === 'number' && Number.isFinite(obj.urbanFamilies)
        ? Math.max(0, Math.floor(obj.urbanFamilies))
        : fallbackFamilies;

    const rawRace = sanitizeRaceComposition(obj.raceComposition);
    const raceComposition =
      rawRace && !isDefaultHumanRaceComposition(rawRace) ? rawRace : null;

    // Lossless v5 -> v6 migration: fold legacy racialMasteryOverride / diversityBonusOverride into single racialTradeBonusOverride
    let racialTradeBonusOverride: boolean | null = null;
    if (typeof obj.racialTradeBonusOverride === 'boolean') {
      racialTradeBonusOverride = obj.racialTradeBonusOverride;
    } else {
      const legacyMastery =
        typeof obj.racialMasteryOverride === 'boolean' ? obj.racialMasteryOverride : null;
      const legacyDiv =
        typeof obj.diversityBonusOverride === 'boolean' ? obj.diversityBonusOverride : null;
      if (legacyMastery === true || legacyDiv === true) {
        racialTradeBonusOverride = true;
      } else if (legacyMastery === false || legacyDiv === false) {
        racialTradeBonusOverride = false;
      }
    }

    const isFreeCity = typeof obj.isFreeCity === 'boolean' ? obj.isFreeCity : false;
    const customUrbanTaxRateGp =
      typeof obj.customUrbanTaxRateGp === 'number' && Number.isFinite(obj.customUrbanTaxRateGp)
        ? Math.max(0, obj.customUrbanTaxRateGp)
        : null;
    const selfPaidLiturgies =
      typeof obj.selfPaidLiturgies === 'boolean' ? obj.selfPaidLiturgies : false;
    const monopolyRatePerFamilyGp =
      typeof obj.monopolyRatePerFamilyGp === 'number' &&
      Number.isFinite(obj.monopolyRatePerFamilyGp)
        ? Math.max(0, obj.monopolyRatePerFamilyGp)
        : 0;
    const monopolyNotes = typeof obj.monopolyNotes === 'string' ? obj.monopolyNotes : '';
    const strongholdValueGp =
      typeof obj.strongholdValueGp === 'number' && Number.isFinite(obj.strongholdValueGp)
        ? Math.max(0, Math.round(obj.strongholdValueGp))
        : 0;
    const currentMoraleScore =
      typeof obj.currentMoraleScore === 'number' && Number.isFinite(obj.currentMoraleScore)
        ? Math.max(-4, Math.min(4, Math.round(obj.currentMoraleScore)))
        : null;
    const market = sanitizeSettlementMarketData(obj.market);

    result.push({
      id: rawId,
      name:
        typeof obj.name === 'string' && obj.name.trim().length > 0
          ? obj.name.trim()
          : 'Unnamed Settlement',
      x: Math.round(obj.x * 10) / 10,
      y: Math.round(obj.y * 10) / 10,
      settlementType,
      urbanFamilies,
      marketClassOverride: isMarketClass(obj.marketClassOverride)
        ? obj.marketClassOverride
        : null,
      isFortified: typeof obj.isFortified === 'boolean' ? obj.isFortified : false,
      ...(strongholdValueGp > 0 ? { strongholdValueGp } : {}),
      source: obj.source === 'recognized' ? 'recognized' : 'manual',
      ...(obj.source === 'recognized' && detectionAnchor ? { detectionAnchor } : {}),
      domainIdOverride:
        typeof obj.domainIdOverride === 'string' &&
        obj.domainIdOverride.trim().length > 0 &&
        (!validDomainIds || validDomainIds.has(obj.domainIdOverride.trim()))
          ? obj.domainIdOverride.trim()
          : null,
      ...(currentMoraleScore !== null ? { currentMoraleScore } : {}),
      ...(raceComposition ? { raceComposition } : {}),
      ...(racialTradeBonusOverride !== null ? { racialTradeBonusOverride } : {}),
      ...(isFreeCity ? { isFreeCity } : {}),
      ...(customUrbanTaxRateGp !== null ? { customUrbanTaxRateGp } : {}),
      ...(selfPaidLiturgies ? { selfPaidLiturgies } : {}),
      ...(monopolyRatePerFamilyGp > 0 ? { monopolyRatePerFamilyGp } : {}),
      ...(monopolyNotes.trim().length > 0 ? { monopolyNotes } : {}),
      ...(obj.pinnedInDomainBrush === true ? { pinnedInDomainBrush: true } : {}),
      ...(market ? { market } : {}),
      tags: Array.isArray(obj.tags)
        ? normalizeTags(obj.tags.filter((t): t is string => typeof t === 'string'))
        : [],
      notes: typeof obj.notes === 'string' ? obj.notes : '',
    });
  }
  return result;
}

function sanitizeCustomFeatureTemplates(raw: unknown): CustomFeatureTemplate[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const result: CustomFeatureTemplate[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const rawId =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `tpl-imported-${i + 1}`;
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const name =
      typeof obj.name === 'string' && obj.name.trim().length > 0
        ? obj.name.trim()
        : 'Custom Feature';
    const color =
      typeof obj.color === 'string' && obj.color.trim().length > 0
        ? obj.color.trim()
        : '#5aa9d6';
    const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';

    result.push({ id: rawId, name, color, summary });
  }
  return result;
}

function sanitizeFeatures(raw: unknown): GeoFeatureRecord[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const result: GeoFeatureRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.x !== 'number' ||
      typeof obj.y !== 'number' ||
      !Number.isFinite(obj.x) ||
      !Number.isFinite(obj.y)
    ) {
      continue;
    }
    const rawId =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `ftr-imported-${i + 1}`;
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const category = isFeatureCategory(obj.category) ? obj.category : 'custom';
    const subtypeId =
      typeof obj.subtypeId === 'string' && obj.subtypeId.trim().length > 0
        ? obj.subtypeId.trim()
        : 'custom:ad_hoc';
    const preset = FEATURE_PRESET_BY_ID[subtypeId];
    const subtypeLabel =
      typeof obj.subtypeLabel === 'string' && obj.subtypeLabel.trim().length > 0
        ? obj.subtypeLabel.trim()
        : preset?.label ?? 'Custom Feature';

    result.push({
      id: rawId,
      name:
        typeof obj.name === 'string' && obj.name.trim().length > 0
          ? obj.name.trim()
          : subtypeLabel,
      category,
      subtypeId,
      subtypeLabel,
      x: Math.round(obj.x * 10) / 10,
      y: Math.round(obj.y * 10) / 10,
      customColor:
        typeof obj.customColor === 'string' && obj.customColor.trim().length > 0
          ? obj.customColor.trim()
          : null,
      tags: Array.isArray(obj.tags)
        ? normalizeTags(obj.tags.filter((t): t is string => typeof t === 'string'))
        : [],
      notes: typeof obj.notes === 'string' ? obj.notes : '',
    });
  }
  return result;
}

function sortAndPruneHexMap(hexes: Readonly<Record<string, HexRecord>>): Record<string, HexRecord> {
  const sorted: Record<string, HexRecord> = {};
  const keys = Object.keys(hexes).sort((a, b) => {
    const pa = parseHexKey(a);
    const pb = parseHexKey(b);
    if (!pa || !pb) return a.localeCompare(b);
    return pa.q !== pb.q ? pa.q - pb.q : pa.r - pb.r;
  });

  for (const key of keys) {
    const rec = hexes[key];
    if (rec && !isHexRecordEmpty(rec)) {
      sorted[key] = rec;
    }
  }
  return sorted;
}

function sanitizeRulers(raw: unknown): RulerCharacterRecord[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const result: RulerCharacterRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const rawId =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `rlr-imported-${i + 1}`;
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const fallbackColor = DOMAIN_COLOR_PALETTE[result.length % DOMAIN_COLOR_PALETTE.length];
    result.push(
      sanitizeRulerRecord(
        {
          id: rawId,
          name: typeof obj.name === 'string' ? obj.name : undefined,
          honorific: typeof obj.honorific === 'string' ? obj.honorific : undefined,
          dynasty: typeof obj.dynasty === 'string' ? obj.dynasty : undefined,
          race: obj.race as RulerCharacterRecord['race'],
          customRaceLabel:
            typeof obj.customRaceLabel === 'string' ? obj.customRaceLabel : undefined,
          characterClass:
            typeof obj.characterClass === 'string' ? obj.characterClass : undefined,
          level: typeof obj.level === 'number' ? obj.level : undefined,
          alignment: obj.alignment as RulerCharacterRecord['alignment'],
          charisma: typeof obj.charisma === 'number' ? obj.charisma : undefined,
          charismaModOverride:
            typeof obj.charismaModOverride === 'number' ? obj.charismaModOverride : null,
          proficiencies: obj.proficiencies as RulerCharacterRecord['proficiencies'],
          customDomainMoraleMod:
            typeof obj.customDomainMoraleMod === 'number' ? obj.customDomainMoraleMod : undefined,
          customVassalLoyaltyMod:
            typeof obj.customVassalLoyaltyMod === 'number' ? obj.customVassalLoyaltyMod : undefined,
          customMaxVassalsMod:
            typeof obj.customMaxVassalsMod === 'number' ? obj.customMaxVassalsMod : undefined,
          color: typeof obj.color === 'string' ? obj.color : undefined,
          tags: Array.isArray(obj.tags)
            ? obj.tags.filter((t): t is string => typeof t === 'string')
            : [],
          notes: typeof obj.notes === 'string' ? obj.notes : '',
        },
        fallbackColor ?? '#c9a66b',
      ),
    );
  }
  return result;
}

function sanitizeDomains(
  raw: unknown,
  validSettlementIds?: ReadonlySet<string>,
  validRulerIds?: ReadonlySet<string>,
): DomainRecord[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const result: DomainRecord[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const rawId =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `dom-imported-${i + 1}`;
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const fallbackColor = DOMAIN_COLOR_PALETTE[result.length % DOMAIN_COLOR_PALETTE.length] ?? '#c9a66b';
    const rawRulerId =
      typeof obj.rulerId === 'string' && obj.rulerId.trim().length > 0
        ? obj.rulerId.trim()
        : null;
    const sanitized = sanitizeDomainRecord(
      {
        id: rawId,
        name: typeof obj.name === 'string' ? obj.name : undefined,
        kind: obj.kind as DomainRecord['kind'],
        customKindLabel:
          typeof obj.customKindLabel === 'string' ? obj.customKindLabel : undefined,
        classification: obj.classification as DomainRecord['classification'],
        color: typeof obj.color === 'string' ? obj.color : undefined,
        seatSettlementId:
          typeof obj.seatSettlementId === 'string' &&
          obj.seatSettlementId.trim().length > 0 &&
          (!validSettlementIds || validSettlementIds.has(obj.seatSettlementId.trim()))
            ? obj.seatSettlementId.trim()
            : null,
        domainType: obj.domainType as DomainRecord['domainType'],
        transitionalStartedYear:
          typeof obj.transitionalStartedYear === 'number'
            ? obj.transitionalStartedYear
            : null,
        senate: obj.senate as DomainRecord['senate'],
        isDwarvenDomain: obj.isDwarvenDomain === true ? true : undefined,
        dwarvenVault: obj.dwarvenVault as DomainRecord['dwarvenVault'],
        hasNonElvenGarrison: obj.hasNonElvenGarrison === true ? true : undefined,
        rulerId:
          rawRulerId && (!validRulerIds || validRulerIds.has(rawRulerId))
            ? rawRulerId
            : null,
        liegeDomainId:
          typeof obj.liegeDomainId === 'string' && obj.liegeDomainId.trim().length > 0
            ? obj.liegeDomainId.trim()
            : null,
        vassalageRelationship:
          obj.vassalageRelationship as DomainRecord['vassalageRelationship'],
        tributeMode: obj.tributeMode as DomainRecord['tributeMode'],
        customTributeGp:
          typeof obj.customTributeGp === 'number' ? obj.customTributeGp : undefined,
        tributeNotes: typeof obj.tributeNotes === 'string' ? obj.tributeNotes : undefined,
        tributeNeedsRenegotiation: obj.tributeNeedsRenegotiation === true ? true : undefined,
        holdsCeremonialOffice: obj.holdsCeremonialOffice === true ? true : undefined,
        domainAlignment: obj.domainAlignment as DomainRecord['domainAlignment'],
        titleTierOverride: obj.titleTierOverride as DomainRecord['titleTierOverride'],
        currentMoraleScore:
          typeof obj.currentMoraleScore === 'number' ? obj.currentMoraleScore : null,
        fiscal: obj.fiscal as DomainRecord['fiscal'],
        tags: Array.isArray(obj.tags)
          ? obj.tags.filter((t): t is string => typeof t === 'string')
          : [],
        notes: typeof obj.notes === 'string' ? obj.notes : '',
      },
      fallbackColor,
    );
    result.push(sanitized);
  }
  // Prune any dangling senator rulerId / domainId references after all domain IDs are known
  const pruned = result.map((dom) => {
    if (!dom.senate || dom.senate.leadingSenators.length === 0) return dom;
    const nextSenators = dom.senate.leadingSenators.map((sen) => {
      const nextRulerId =
        sen.rulerId && (!validRulerIds || validRulerIds.has(sen.rulerId))
          ? sen.rulerId
          : undefined;
      const nextDomainId =
        sen.domainId && seenIds.has(sen.domainId) ? sen.domainId : undefined;
      if (nextRulerId === sen.rulerId && nextDomainId === sen.domainId) return sen;
      const copy = { ...sen };
      if (nextRulerId) copy.rulerId = nextRulerId;
      else delete copy.rulerId;
      if (nextDomainId) copy.domainId = nextDomainId;
      else delete copy.domainId;
      return copy;
    });
    return {
      ...dom,
      senate: {
        ...dom.senate,
        leadingSenators: nextSenators,
      },
    };
  });
  return sanitizeDomainVassalLinks(pruned);
}

function sanitizeHexPartSelector(raw: unknown): HexPartSelector | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.kind === 'full') {
    return { kind: 'full' };
  }
  if (obj.kind === 'half' && isHexSplitAxis(obj.axis) && isHexHalfSide(obj.side)) {
    return { kind: 'half', axis: obj.axis, side: obj.side };
  }
  return null;
}

function sanitizeDomainTerritories(
  raw: unknown,
  validDomainIds: ReadonlySet<string>,
): DomainTerritoryPiece[] {
  if (!Array.isArray(raw)) return [];
  const entries: TerritoryAssignmentEntry[] = [];

  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const domainId = typeof obj.domainId === 'string' ? obj.domainId.trim() : '';
    if (!domainId || !validDomainIds.has(domainId)) continue;
    const resolution = sanitizeResolutionMiles(obj.resolution);
    const q = obj.q;
    const r = obj.r;
    if (
      typeof q !== 'number' ||
      typeof r !== 'number' ||
      !Number.isSafeInteger(q) ||
      !Number.isSafeInteger(r)
    ) {
      continue;
    }
    const part = sanitizeHexPartSelector(obj.part);
    if (!part) continue;

    entries.push({
      domainId,
      resolution,
      coord: { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r },
      part,
    });
  }

  // Run through cell-indexed normalizeTerritoryPieces in O(N) time to guarantee
  // strict same-resolution non-overlap and identical split/coalesce semantics.
  return normalizeTerritoryPieces(entries);
}

function sortTerritories(territories: readonly DomainTerritoryPiece[]): DomainTerritoryPiece[] {
  return territories.slice().sort((a, b) => {
    if (a.resolution !== b.resolution) return b.resolution - a.resolution;
    if (a.q !== b.q) return a.q - b.q;
    if (a.r !== b.r) return a.r - b.r;
    return a.id.localeCompare(b.id);
  });
}

function sanitizeMiningRules(raw: unknown): MiningRulesConfig {
  const d = createDefaultMiningRules();
  if (typeof raw !== 'object' || raw === null) return d;
  const obj = raw as Record<string, unknown>;

  const clampRatio = (val: unknown, fallback: number): number =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : fallback;

  const bergregalPreset: BergregalPresetId =
    obj.bergregalPreset === 'saxon_german' ||
    obj.bergregalPreset === 'bohemian_1300' ||
    obj.bergregalPreset === 'custom'
      ? obj.bergregalPreset
      : d.bergregalPreset;

  const presetMeta =
    bergregalPreset !== 'custom' ? BERGREGAL_PRESET_BY_ID[bergregalPreset] : null;

  const defaultCharterTierMode: DefaultCharterTierMode =
    obj.defaultCharterTierMode === 'all_t1' || obj.defaultCharterTierMode === 'split_t2_t3'
      ? obj.defaultCharterTierMode
      : d.defaultCharterTierMode;

  return {
    humanGrossMultiplier:
      typeof obj.humanGrossMultiplier === 'number' &&
      Number.isFinite(obj.humanGrossMultiplier) &&
      obj.humanGrossMultiplier > 0 &&
      obj.humanGrossMultiplier <= 2
        ? obj.humanGrossMultiplier
        : d.humanGrossMultiplier,
    seasonalFarmShare: clampRatio(obj.seasonalFarmShare, d.seasonalFarmShare),
    seasonalAgCapSlot: obj.seasonalAgCapSlot === 0.5 ? 0.5 : 1.0,
    defaultCharterTierMode,
    bergregalPreset,
    zehntRate: presetMeta ? presetMeta.zehntRate : clampRatio(obj.zehntRate, d.zehntRate),
    mintPreemptionRate: presetMeta
      ? presetMeta.mintPreemptionRate
      : clampRatio(obj.mintPreemptionRate, d.mintPreemptionRate),
    erbkuxShare: presetMeta ? presetMeta.erbkuxShare : clampRatio(obj.erbkuxShare, d.erbkuxShare),
    quarryGaleRate: clampRatio(obj.quarryGaleRate, d.quarryGaleRate),
    enableQuarryTransportFriction:
      typeof obj.enableQuarryTransportFriction === 'boolean'
        ? obj.enableQuarryTransportFriction
        : d.enableQuarryTransportFriction,
    quarryLandlockedPenalty: clampRatio(obj.quarryLandlockedPenalty, d.quarryLandlockedPenalty),
    prizedStoneLandlockedPenaltyGp:
      typeof obj.prizedStoneLandlockedPenaltyGp === 'number' &&
      Number.isFinite(obj.prizedStoneLandlockedPenaltyGp) &&
      obj.prizedStoneLandlockedPenaltyGp >= 0
        ? obj.prizedStoneLandlockedPenaltyGp
        : d.prizedStoneLandlockedPenaltyGp,
    woodlandSustainableCap:
      typeof obj.woodlandSustainableCap === 'number' &&
      Number.isFinite(obj.woodlandSustainableCap) &&
      obj.woodlandSustainableCap >= 0
        ? Math.round(obj.woodlandSustainableCap)
        : d.woodlandSustainableCap,
    humanHydraulicTechUnlocked:
      typeof obj.humanHydraulicTechUnlocked === 'boolean'
        ? obj.humanHydraulicTechUnlocked
        : d.humanHydraulicTechUnlocked,
    enableBergrechtCharters:
      typeof obj.enableBergrechtCharters === 'boolean'
        ? obj.enableBergrechtCharters
        : d.enableBergrechtCharters,
    enableDespoiling:
      typeof obj.enableDespoiling === 'boolean' ? obj.enableDespoiling : d.enableDespoiling,
  };
}

function sanitizeMines(
  raw: unknown,
  validDomainIds?: ReadonlySet<string>,
  validSettlementIds?: ReadonlySet<string>,
): MineRecord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: MineRecord[] = [];

  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    if (!id || seen.has(id)) continue;
    const x = obj.x;
    const y = obj.y;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
      continue;
    }
    seen.add(id);

    const depositType = isMineDepositType(obj.depositType) ? obj.depositType : 'iron';
    const laborRegime = isMineLaborRegime(obj.laborRegime) ? obj.laborRegime : 'human_seasonal';
    const charterTier = isBergrechtCharterTier(obj.charterTier) ? obj.charterTier : 2;
    const surfaceOwnerMode: MineSurfaceOwnerMode =
      obj.surfaceOwnerMode === 'church' ||
      obj.surfaceOwnerMode === 'custom_domain' ||
      obj.surfaceOwnerMode === 'territorial_lord'
        ? obj.surfaceOwnerMode
        : 'territorial_lord';

    const rawRegDomain =
      typeof obj.regalianDomainId === 'string' && obj.regalianDomainId.trim().length > 0
        ? obj.regalianDomainId.trim()
        : null;
    const regalianDomainId =
      rawRegDomain && (!validDomainIds || validDomainIds.has(rawRegDomain)) ? rawRegDomain : null;

    const rawSurfDomain =
      typeof obj.surfaceOwnerDomainId === 'string' && obj.surfaceOwnerDomainId.trim().length > 0
        ? obj.surfaceOwnerDomainId.trim()
        : null;
    const surfaceOwnerDomainId =
      rawSurfDomain && (!validDomainIds || validDomainIds.has(rawSurfDomain))
        ? rawSurfDomain
        : null;

    const rawLinkedStl =
      typeof obj.linkedSettlementId === 'string' && obj.linkedSettlementId.trim().length > 0
        ? obj.linkedSettlementId.trim()
        : null;
    const linkedSettlementId =
      rawLinkedStl && (!validSettlementIds || validSettlementIds.has(rawLinkedStl))
        ? rawLinkedStl
        : null;

    const assignedFamilies =
      typeof obj.assignedFamilies === 'number' && Number.isFinite(obj.assignedFamilies)
        ? Math.max(0, Math.round(obj.assignedFamilies))
        : 0;
    const sustainableCapacity =
      typeof obj.sustainableCapacity === 'number' && Number.isFinite(obj.sustainableCapacity)
        ? Math.max(0, Math.round(obj.sustainableCapacity))
        : 100;
    const depositReserves =
      typeof obj.depositReserves === 'number' && Number.isFinite(obj.depositReserves)
        ? Math.max(0, Math.round(obj.depositReserves))
        : sustainableCapacity * 240;
    const initialReserves =
      typeof obj.initialReserves === 'number' && Number.isFinite(obj.initialReserves)
        ? Math.max(depositReserves, Math.round(obj.initialReserves))
        : Math.max(depositReserves, sustainableCapacity * 240);
    const industrialImprovementBonus =
      typeof obj.industrialImprovementBonus === 'number' &&
      Number.isFinite(obj.industrialImprovementBonus)
        ? Math.max(0, Math.min(4, Math.round(obj.industrialImprovementBonus)))
        : 0;
    const manualRevenueOverrideGp =
      typeof obj.manualRevenueOverrideGp === 'number' && Number.isFinite(obj.manualRevenueOverrideGp)
        ? obj.manualRevenueOverrideGp
        : null;

    out.push({
      id,
      name:
        typeof obj.name === 'string' && obj.name.trim().length > 0
          ? obj.name.trim()
          : 'Unnamed Mine',
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      depositType,
      laborRegime,
      charterTier,
      regalianDomainId,
      surfaceOwnerMode,
      surfaceOwnerDomainId,
      assignedFamilies,
      sustainableCapacity,
      depositReserves,
      initialReserves,
      industrialImprovementBonus,
      isShallowPhaseOverride:
        typeof obj.isShallowPhaseOverride === 'boolean' ? obj.isShallowPhaseOverride : null,
      linkedSettlementId,
      hasActiveConstructionNearby: Boolean(obj.hasActiveConstructionNearby),
      timberAccessDenied: Boolean(obj.timberAccessDenied),
      manualRevenueOverrideGp,
      tags: Array.isArray(obj.tags)
        ? normalizeTags(obj.tags.filter((t): t is string => typeof t === 'string'))
        : [],
      notes: typeof obj.notes === 'string' ? obj.notes : '',
    });
  }

  return out;
}

export interface SerializedCampaignPayload {
  /** Deterministic pretty-printed v11 JSON string ready to persist. */
  json: string;
  /** Canonical JSON with the volatile top-level `updatedAt` normalized away for no-op comparison. */
  contentKey: string;
  /** Effective `updatedAt` timestamp written into `json`. */
  savedAt: string;
}

/**
 * Normalizes and serializes a v11 campaign document once, returning both the
 * persisted JSON and a volatile-timestamp-free `contentKey` so autosave can
 * detect no-op writes without serializing the campaign twice.
 */
export function prepareSerializedCampaign(doc: CampaignDocument): SerializedCampaignPayload {
  const prelimSettlements = sanitizeSettlements(doc.settlements);
  const validSettlementIds = new Set(prelimSettlements.map((s) => s.id));
  const sortedRulers = sanitizeRulers(doc.rulers).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const validRulerIds = new Set(sortedRulers.map((r) => r.id));
  const sortedDomains = sanitizeDomains(doc.domains, validSettlementIds, validRulerIds).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const validDomainIds = new Set(sortedDomains.map((d) => d.id));
  const sortedSettlements = prelimSettlements
    .map((s) =>
      s.domainIdOverride && !validDomainIds.has(s.domainIdOverride)
        ? { ...s, domainIdOverride: null }
        : s,
    )
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const sortedFeatures = sanitizeFeatures(doc.features).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedTemplates = sanitizeCustomFeatureTemplates(doc.customFeatureTemplates).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedTerritories = sortTerritories(
    sanitizeDomainTerritories(doc.domainTerritories, validDomainIds),
  );
  const sortedMines = sanitizeMines(doc.mines, validDomainIds, validSettlementIds).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedTradeRoutes = sanitizeTradeRoutes(doc.tradeRoutes, validSettlementIds).sort(
    (a, b) => a.id.localeCompare(b.id),
  );
  const savedAt = doc.updatedAt || new Date().toISOString();

  const sanitizedMarketRules = sanitizeMarketRules(doc.marketRules);
  const rawMarketState = sanitizeCampaignMarketState(doc.marketState, validSettlementIds);
  const sortedPriceResets: Record<string, number> = {};
  for (const k of Object.keys(rawMarketState.priceResetNonceBySettlement).sort()) {
    sortedPriceResets[k] = rawMarketState.priceResetNonceBySettlement[k]!;
  }
  const sanitizedMarketState: CampaignMarketState = {
    ...rawMarketState,
    priceResetNonceBySettlement: sortedPriceResets,
  };
  const normalized: Omit<
    CampaignDocument,
    'marketRules' | 'marketState' | 'tradeRoutes' | 'hexRoads'
  > & {
    marketRules?: MarketRulesConfig;
    marketState?: CampaignMarketState;
    tradeRoutes?: TradeRouteRecord[];
    hexRoads?: HexRoadRecord[];
  } = {
    schemaVersion: CAMPAIGN_SCHEMA_VERSION,
    app: 'C1028',
    campaignName: doc.campaignName.trim() || 'Arrat Campaign',
    updatedAt: savedAt,
    mapReference: {
      fileName: doc.mapReference.fileName,
      width: Math.max(0, Math.round(doc.mapReference.width)),
      height: Math.max(0, Math.round(doc.mapReference.height)),
    },
    calibration: sanitizeCalibration(doc.calibration),
    grid: sanitizeGridConfig(doc.grid),
    hexes6mi: sortAndPruneHexMap(sanitizeHexMap(doc.hexes6mi)),
    hexes3mi: sortAndPruneHexMap(
      sanitizeHexMap(doc.hexes3mi, { preserveExplicitZeroDemographics: true }),
    ),
    hexes1mi: sortAndPruneHexMap(
      sanitizeHexMap(doc.hexes1mi, { preserveExplicitZeroDemographics: true }),
    ),
    settlements: sortedSettlements,
    features: sortedFeatures,
    customFeatureTemplates: sortedTemplates,
    domains: sortedDomains,
    domainTerritories: sortedTerritories,
    rulers: sortedRulers,
    politicsRules: sanitizePoliticsRules(doc.politicsRules),
    demographicRules: sanitizeDemographicRules(doc.demographicRules),
    mines: sortedMines,
    miningRules: sanitizeMiningRules(doc.miningRules),
    campaignClock: sanitizeCampaignClockState(doc.campaignClock),
    simulationRules: sanitizeSimulationRules(doc.simulationRules),
    ...(isDefaultMarketRules(sanitizedMarketRules) ? {} : { marketRules: sanitizedMarketRules }),
    ...(isDefaultCampaignMarketState(sanitizedMarketState)
      ? {}
      : { marketState: sanitizedMarketState }),
    ...(sortedTradeRoutes.length > 0 ? { tradeRoutes: sortedTradeRoutes } : {}),
    ...(doc.hexRoads?.length ? { hexRoads: [...doc.hexRoads].sort((a, b) => a.id.localeCompare(b.id)) } : {}),
  };

  const json = `${JSON.stringify(normalized, null, 2)}\n`;
  // Top-level 2-space-indented "updatedAt" cannot appear inside any JSON string
  // (newlines/quotes are escaped) or nested object (indented >= 4 spaces).
  const updatedAtLine = `\n  "updatedAt": ${JSON.stringify(savedAt)},\n`;
  const contentKey = json.replace(updatedAtLine, '\n  "updatedAt": "1970-01-01T00:00:00.000Z",\n');
  return { json, contentKey, savedAt };
}

/**
 * Serializes a v11 campaign document to deterministic JSON.
 */
export function serializeCampaignDocument(doc: CampaignDocument): string {
  return prepareSerializedCampaign(doc).json;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Dropping a broken point could silently connect two disconnected sections.
function parseHexRoads(raw: unknown): HexRoadRecord[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error('Invalid hexRoads collection.');
  const ids = new Set<string>();
  return raw.map((road, i) => {
    if (!isRecord(road) || typeof road.id !== 'string' || !road.id.trim() || ids.has(road.id) ||
        (road.mode !== 'road' && road.mode !== 'trail') || typeof road.isActive !== 'boolean' ||
        (road.resolution !== 6 && road.resolution !== 3 && road.resolution !== 1) ||
        !Array.isArray(road.hexes) || road.hexes.length < 2) {
      throw new Error(`Invalid hexRoads[${i}] record.`);
    }
    ids.add(road.id);
    const hexes = road.hexes.map((cell: unknown) => {
      if (!isRecord(cell) || !Number.isSafeInteger(cell.q) || !Number.isSafeInteger(cell.r)) {
        throw new Error(`Invalid hexRoads[${i}] coordinates.`);
      }
      return { q: Number(cell.q), r: Number(cell.r) };
    });
    if (hexes.some((cell, j) => j > 0 && hexSteps(hexes[j - 1]!, cell) !== 1)) {
      throw new Error(`Disconnected path in hexRoads[${i}].`);
    }
    return { id: road.id, mode: road.mode, isActive: road.isActive, resolution: road.resolution, hexes };
  });
}

// Validate the containers before any sanitizer can turn a broken save into an
// apparently valid empty world. Older schemas only require what they exported.
function validateCampaignStructure(obj: Record<string, unknown>, version: number) {
  function invalid(field: string, expected: string): never {
    throw new Error(`Invalid v${version} campaign: expected ${field} to be ${expected}.`);
  }

  function records(field: string, value: unknown): asserts value is Record<string, unknown>[] {
    if (!Array.isArray(value) || !value.every(isRecord)) invalid(field, 'an array of records');
  }

  if (version >= 11) {
    if (obj.app !== 'C1028') invalid('app', '"C1028"');
    if (typeof obj.campaignName !== 'string') invalid('campaignName', 'a string');
    if (typeof obj.updatedAt !== 'string') invalid('updatedAt', 'a string');
  }

  const objects = ['mapReference', 'calibration', 'grid'];
  if (version >= 5) objects.push('demographicRules');
  if (version >= 7) objects.push('miningRules');
  if (version >= 8) objects.push('politicsRules');
  if (version >= 10) objects.push('simulationRules');
  for (const field of objects) {
    if (!isRecord(obj[field])) invalid(field, 'an object');
  }

  for (const field of version >= 2 ? ['hexes6mi', 'hexes3mi', 'hexes1mi'] : ['hexes6mi']) {
    const layer = obj[field];
    if (!isRecord(layer)) invalid(field, 'a hex map');
    for (const key in layer) {
      if (!isRecord(layer[key])) invalid(`${field}[${key}]`, 'a hex record');
      if (version >= 11) {
        const coord = parseHexKey(key);
        if (!coord || hexKey(coord) !== key) invalid(`${field}[${key}]`, 'a canonical q,r key');
      }
    }
  }

  const arrays: string[] = [];
  if (version >= 3) arrays.push('settlements', 'features', 'customFeatureTemplates');
  if (version >= 4) arrays.push('domains', 'domainTerritories');
  if (version >= 7) arrays.push('mines');
  if (version >= 8) arrays.push('rulers');
  for (const field of arrays) {
    const entries = obj[field];
    records(field, entries);
    // Keep legacy ID migrations and territorial conflict resolution intact.
    // In current saves, skipping duplicate or unlocatable entities loses data.
    if (version < 11 || field === 'domainTerritories') continue;
    const ids = new Set<string>();
    const needsPoint = field === 'settlements' || field === 'features' || field === 'mines';
    for (const [i, entry] of entries.entries()) {
      const id = typeof entry.id === 'string' ? entry.id.trim() : '';
      if (!id || ids.has(id)) invalid(`${field}[${i}].id`, 'a unique nonempty ID');
      ids.add(id);
      if (needsPoint && (!Number.isFinite(entry.x) || !Number.isFinite(entry.y))) {
        invalid(`${field}[${i}]`, 'a record with finite x and y coordinates');
      }
    }
  }

  if (version >= 9) {
    const clock = obj.campaignClock;
    if (!isRecord(clock)) invalid('campaignClock', 'an object');
    for (const field of ['events', 'snapshots']) {
      if (version >= 11 || field in clock) records(`campaignClock.${field}`, clock[field]);
    }
  }
}

/**
 * Parses and validates/migrates a saved JSON campaign file (v1..v11 -> v11).
 * Throws descriptive errors for malformed JSON, non-C1028 files, or unsupported future versions.
 */
export function parseAndMigrateCampaignDocument(rawJson: string): CampaignDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Campaign file is not valid JSON.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Campaign file must contain a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.app !== undefined && obj.app !== 'C1028') {
    throw new Error(`Unsupported campaign file app identifier: "${String(obj.app)}".`);
  }

  const version = obj.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('Campaign file is missing a valid numeric schemaVersion.');
  }
  if (version > CAMPAIGN_SCHEMA_VERSION) {
    throw new Error(
      `Campaign file uses schemaVersion ${version}, which is newer than supported version ${CAMPAIGN_SCHEMA_VERSION}.`,
    );
  }

  validateCampaignStructure(obj, version);
  const rawMapRef = obj.mapReference as Record<string, unknown>;

  // Lossless migrations:
  // v1..v9 -> v10: preserves all earlier data; initializes simulationRules with defaults
  // (independent city morale >= 2,500 fam enabled, Stagnant Domains off, calamity default 0).
  const prelimSettlements = version >= 3 ? sanitizeSettlements(obj.settlements) : [];
  const validSettlementIds = new Set(prelimSettlements.map((s) => s.id));
  const rulers = version >= 8 ? sanitizeRulers(obj.rulers) : [];
  const validRulerIds = new Set(rulers.map((r) => r.id));
  const domains =
    version >= 4 ? sanitizeDomains(obj.domains, validSettlementIds, validRulerIds) : [];
  const validDomainIds = new Set(domains.map((d) => d.id));
  const settlements =
    version >= 3 ? sanitizeSettlements(obj.settlements, validDomainIds) : [];
  const domainTerritories =
    version >= 4 ? sanitizeDomainTerritories(obj.domainTerritories, validDomainIds) : [];
  const politicsRules =
    version >= 8 ? sanitizePoliticsRules(obj.politicsRules) : createDefaultPoliticsRules();
  const demographicRules =
    version >= 5 ? sanitizeDemographicRules(obj.demographicRules) : createDefaultDemographicRules();
  const mines =
    version >= 7 ? sanitizeMines(obj.mines, validDomainIds, validSettlementIds) : [];
  const miningRules =
    version >= 7 ? sanitizeMiningRules(obj.miningRules) : createDefaultMiningRules();
  const campaignClock =
    version >= 9 ? sanitizeCampaignClockState(obj.campaignClock) : createDefaultCampaignClockState();
  const simulationRules =
    version >= 10 ? sanitizeSimulationRules(obj.simulationRules) : createDefaultSimulationRules();
  const marketRules = sanitizeMarketRules(obj.marketRules);
  const marketState = sanitizeCampaignMarketState(obj.marketState, validSettlementIds);
  const tradeRoutes = sanitizeTradeRoutes(obj.tradeRoutes, validSettlementIds);

  return {
    schemaVersion: CAMPAIGN_SCHEMA_VERSION,
    app: 'C1028',
    campaignName:
      typeof obj.campaignName === 'string' && obj.campaignName.trim().length > 0
        ? obj.campaignName.trim()
        : 'Arrat Campaign',
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.length > 0
        ? obj.updatedAt
        : new Date().toISOString(),
    mapReference: {
      fileName: typeof rawMapRef.fileName === 'string' ? rawMapRef.fileName : null,
      width:
        typeof rawMapRef.width === 'number' && Number.isFinite(rawMapRef.width)
          ? Math.max(0, Math.round(rawMapRef.width))
          : 0,
      height:
        typeof rawMapRef.height === 'number' && Number.isFinite(rawMapRef.height)
          ? Math.max(0, Math.round(rawMapRef.height))
          : 0,
    },
    calibration: sanitizeCalibration(obj.calibration),
    grid: sanitizeGridConfig(obj.grid),
    hexes6mi: sanitizeHexMap(obj.hexes6mi),
    hexes3mi:
      version >= 2
        ? sanitizeHexMap(obj.hexes3mi, { preserveExplicitZeroDemographics: true })
        : {},
    hexes1mi:
      version >= 2
        ? sanitizeHexMap(obj.hexes1mi, { preserveExplicitZeroDemographics: true })
        : {},
    settlements,
    features: version >= 3 ? sanitizeFeatures(obj.features) : [],
    customFeatureTemplates:
      version >= 3 ? sanitizeCustomFeatureTemplates(obj.customFeatureTemplates) : [],
    domains,
    domainTerritories,
    rulers,
    politicsRules,
    demographicRules,
    mines,
    miningRules,
    campaignClock,
    simulationRules,
    marketRules,
    marketState,
    tradeRoutes,
    hexRoads: parseHexRoads(obj.hexRoads),
  };
}

/** Legacy v11 marker. Only read when the campaign has no embedded revision. */
export const CAMPAIGN_STORAGE_META_KEY = 'c1028.campaign.v11.meta';

/** Campaign storage keys in recovery priority order (newest schema first). */
export const CAMPAIGN_STORAGE_KEYS_IN_PRIORITY: readonly string[] = [
  CAMPAIGN_STORAGE_KEY,
  LEGACY_V10_STORAGE_KEY,
  LEGACY_V9_STORAGE_KEY,
  LEGACY_V8_STORAGE_KEY,
  LEGACY_V7_STORAGE_KEY,
  LEGACY_V6_STORAGE_KEY,
  LEGACY_V5_STORAGE_KEY,
  LEGACY_V4_STORAGE_KEY,
  LEGACY_V3_STORAGE_KEY,
  LEGACY_V2_STORAGE_KEY,
  LEGACY_V1_STORAGE_KEY,
  LEGACY_STAGE2_STORAGE_KEY,
];

export interface CampaignStorageReadFailure {
  key: string;
  error: string;
}

export interface CampaignStartupLoad {
  /** Recovered campaign, or a fresh campaign when nothing could be recovered. */
  doc: CampaignDocument;
  /** Storage key the campaign was recovered from; `null` for a fresh campaign. */
  sourceKey: string | null;
  /**
   * Keys that held data which could not be read. When non-empty, the caller
   * must not autosave until the GM explicitly decides, because the first
   * write would replace the unreadable entry.
   */
  failures: CampaignStorageReadFailure[];
  /** Opaque revision of the current save, or `null` if that key was absent. */
  revision: string | null;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Accessing the property itself can throw in restricted browser contexts. */
export function getBrowserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// The browser-only revision is the first field of an otherwise ordinary v11
// document. Read just the header, even for multi-megabyte saves and storage events.
export function embeddedCampaignRevision(raw: string | null): string | null {
  if (!raw) return null;
  return /^\{\s*"_autosaveRevision":\s*"([a-zA-Z0-9-]+)",/.exec(raw.slice(0, 128))?.[1] ?? null;
}

function revisionForSave(storage: Pick<Storage, 'getItem'>, raw: string | null): string | null {
  if (raw === null) return null;
  const revision = embeddedCampaignRevision(raw);
  if (revision !== null) return revision;
  // Older writers could leave a missing or stale separate marker. Fingerprint
  // only these payloads so a new legacy write differs even before its storage event.
  const marker = storage.getItem(CAMPAIGN_STORAGE_META_KEY);
  return `legacy:${marker ?? ''}:${raw.length}:${hashFnv1a32(raw)}`;
}

/** Let read failures propagate to the save error handler. They are not empty storage. */
export function readStoredCampaignRevision(storage: Pick<Storage, 'getItem'>): string | null {
  return revisionForSave(storage, storage.getItem(CAMPAIGN_STORAGE_KEY));
}

/**
 * Loads the persisted campaign from browser storage, distinguishing missing
 * storage from failed recovery. Tries each key from newest to oldest schema;
 * an unreadable key is recorded in `failures` and recovery continues with the
 * next legacy key rather than silently falling back to a blank campaign.
 */
export function loadCampaignStartup(storage: Pick<Storage, 'getItem'> | null): CampaignStartupLoad {
  const failures: CampaignStorageReadFailure[] = [];
  let revision: string | null = null;
  if (!storage) return { doc: createInitialCampaignDocument(), sourceKey: null, failures, revision };

  for (const key of CAMPAIGN_STORAGE_KEYS_IN_PRIORITY) {
    let raw: string | null;
    try {
      raw = storage.getItem(key);
    } catch (err) {
      failures.push({ key, error: `Could not read browser storage: ${describeError(err)}` });
      continue;
    }
    if (raw === null) continue;

    try {
      if (key === CAMPAIGN_STORAGE_KEY) revision = revisionForSave(storage, raw);
      if (key === LEGACY_STAGE2_STORAGE_KEY) {
        const parsed: unknown = JSON.parse(raw);
        if (!isRecord(parsed) || !isRecord(parsed.config) || !isRecord(parsed.calibration)) {
          throw new Error('Invalid legacy grid settings.');
        }
        const doc = createInitialCampaignDocument({
          grid: sanitizeGridConfig(parsed.config),
          calibration: sanitizeCalibration(parsed.calibration),
        });
        return { doc, sourceKey: key, failures, revision };
      }
      return { doc: parseAndMigrateCampaignDocument(raw), sourceKey: key, failures, revision };
    } catch (err) {
      failures.push({ key, error: describeError(err) });
    }
  }

  return { doc: createInitialCampaignDocument(), sourceKey: null, failures, revision };
}

/**
 * Loads the persisted campaign from browser storage, automatically migrating
 * v1..v10 or Stage 2 grid/calibration settings if v11 storage is absent.
 * Convenience wrapper around `loadCampaignStartup` that discards failure details.
 */
export function loadCampaignFromStorage(storage: Pick<Storage, 'getItem'>): CampaignDocument {
  return loadCampaignStartup(storage).doc;
}

export type CampaignSaveResult =
  | { ok: true; revision: string; savedAt: string }
  | { ok: false; reason: 'conflict'; storedRevision: string | null }
  | { ok: false; reason: 'error'; error: string };

export interface SaveCampaignOptions {
  /**
   * Revision this tab last loaded or wrote. When provided (including `null`),
   * the save is refused with `reason: 'conflict'` if storage holds a different
   * revision, i.e. another tab has written since. Omit to overwrite
   * unconditionally (explicit GM choice).
   */
  expectedRevision?: string | null;
  /**
   * Optional payload obtained from `prepareSerializedCampaign(doc)` so callers
   * that inspect `contentKey` before saving do not serialize the document twice.
   */
  prepared?: SerializedCampaignPayload;
}

function generateRevisionToken(): string {
  return typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

/**
 * Writes the campaign to browser storage and reports the outcome. Never
 * throws: quota and restricted-storage errors are returned as
 * `{ ok: false, reason: 'error' }` so the UI can show an unsaved state.
 */
export function saveCampaignToStorage(
  storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>>,
  doc: CampaignDocument,
  options: SaveCampaignOptions = {},
): CampaignSaveResult {
  try {
    if (options.expectedRevision !== undefined) {
      if (!storage.getItem) throw new Error('Cannot check the stored campaign revision.');
      const stored = readStoredCampaignRevision({ getItem: storage.getItem.bind(storage) });
      if (stored !== options.expectedRevision) {
        return { ok: false, reason: 'conflict', storedRevision: stored };
      }
    }
    const prepared = options.prepared ?? prepareSerializedCampaign(doc);
    const revision = generateRevisionToken();
    // Insert the header without serializing the campaign twice. A quota error
    // now leaves both the previous document and its revision intact.
    const raw = `{\n  "_autosaveRevision": "${revision}",${prepared.json.slice(1)}`;
    storage.setItem(CAMPAIGN_STORAGE_KEY, raw);
    return { ok: true, revision, savedAt: prepared.savedAt };
  } catch (err) {
    return { ok: false, reason: 'error', error: describeError(err) };
  }
}

export function buildCampaignDownloadFilename(campaignName: string): string {
  const slug = campaignName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'c1028-campaign'}.c1028.json`;
}

export function hasSavedMapReference(ref: CampaignMapReference | null | undefined): boolean {
  if (!ref) return false;
  return Boolean(ref.fileName && ref.fileName.trim().length > 0) || (ref.width > 0 && ref.height > 0);
}

function normalizeMapPathSeparators(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

// Prefer exact paths after normalizing Windows separators. Case-insensitive
// fallback is safe only when there is a single candidate.
export function findMatchingLocalReferenceMap<T extends { name: string }>(
  localMaps: readonly T[],
  mapReference: CampaignMapReference | null | undefined,
): T | null {
  const expected = mapReference?.fileName?.trim();
  if (!expected) return null;
  const exact = localMaps.find((entry) => entry.name === expected);
  if (exact) return exact;
  const path = normalizeMapPathSeparators(expected);
  const lower = path.toLowerCase();
  const matches = localMaps.filter((entry) => normalizeMapPathSeparators(entry.name).toLowerCase() === lower);
  if (matches.length <= 1) return matches[0] ?? null;
  return matches.find((entry) => normalizeMapPathSeparators(entry.name) === path) ?? null;
}

type MapMismatchReason = 'missing-raster' | 'different-file' | 'different-dimensions';

export type MapReferenceMatchResult =
  | { status: 'none' }
  | { status: 'matched' }
  | {
      status: 'mismatch';
      reason: MapMismatchReason;
      expected: CampaignMapReference;
      displayedName: string;
      displayedWidth: number;
      displayedHeight: number;
    };

/**
 * Compares the campaign's saved `mapReference` against the currently displayed
 * raster image so pixel-anchored overlays never silently appear on the wrong
 * background without telling the GM which map the campaign expects.
 */
export function evaluateMapReferenceMatch(
  savedRef: CampaignMapReference,
  displayed: {
    name: string;
    width: number;
    height: number;
    source: 'sample' | 'file' | 'local-reference';
  },
): MapReferenceMatchResult {
  if (!hasSavedMapReference(savedRef)) {
    return { status: 'none' };
  }

  // The local server can save a relative path. A file picker only supplies
  // the basename. Keep paths significant between two local reference maps.
  const rawPath = savedRef.fileName?.trim();
  const normalizedPath = rawPath ? normalizeMapPathSeparators(rawPath) : undefined;
  const expectedName = displayed.source === 'file' ? normalizedPath?.split('/').pop() : normalizedPath;
  const normalizedDisplayedName = normalizeMapPathSeparators(displayed.name.trim());
  const mismatch = (reason: MapMismatchReason): MapReferenceMatchResult => ({
    status: 'mismatch',
    reason,
    expected: savedRef,
    displayedName: displayed.name,
    displayedWidth: displayed.width,
    displayedHeight: displayed.height,
  });
  if (displayed.source === 'sample') return mismatch('missing-raster');
  if (expectedName && normalizedDisplayedName.toLowerCase() !== expectedName.toLowerCase()) {
    return mismatch('different-file');
  }
  if (savedRef.width > 0 && savedRef.height > 0 &&
      (displayed.width !== savedRef.width || displayed.height !== savedRef.height)) {
    return mismatch('different-dimensions');
  }

  return { status: 'matched' };
}

