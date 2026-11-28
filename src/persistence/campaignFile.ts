import {
  isHexRecordEmpty,
  isTerrainType,
  normalizeTags,
  parseHexKey,
  type HexRecord,
  type HexResolutionMiles,
} from '../campaign/hexData';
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
import { normalizeRaceComposition } from '../simulation/demographics';
import {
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

export const CAMPAIGN_SCHEMA_VERSION = 6;
export const CAMPAIGN_STORAGE_KEY = 'c1028.campaign.v6';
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

export interface CampaignDocumentV6 {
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
  /** Political domains (estates, baronies, counties, duchies, free cities, ecclesiastical realms, etc.). */
  domains: DomainRecord[];
  /** Direct territorial holdings (full hexes and half-hexes across 6-mi / 3-mi / 1-mi grids). */
  domainTerritories: DomainTerritoryPiece[];
  /** Campaign-level configurable demographic, serfdom, church, and racial urban rules. */
  demographicRules: DemographicRulesConfig;
}

export type CampaignDocumentV5 = CampaignDocumentV6;
export type CampaignDocumentV4 = CampaignDocumentV6;
export type CampaignDocument = CampaignDocumentV6;

function sanitizeResolutionMiles(raw: unknown): HexResolutionMiles {
  if (raw === 3 || raw === 1) return raw;
  return 6;
}

export function createInitialCampaignDocument(
  overrides?: Partial<
    Pick<
      CampaignDocumentV6,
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
      | 'demographicRules'
    >
  >,
): CampaignDocumentV6 {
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
    demographicRules: overrides?.demographicRules
      ? {
          ...overrides.demographicRules,
          growthLimitsPer6Mi: { ...overrides.demographicRules.growthLimitsPer6Mi },
        }
      : createDefaultDemographicRules(),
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
      source: obj.source === 'recognized' ? 'recognized' : 'manual',
      domainIdOverride:
        typeof obj.domainIdOverride === 'string' &&
        obj.domainIdOverride.trim().length > 0 &&
        (!validDomainIds || validDomainIds.has(obj.domainIdOverride.trim()))
          ? obj.domainIdOverride.trim()
          : null,
      ...(raceComposition ? { raceComposition } : {}),
      ...(racialTradeBonusOverride !== null ? { racialTradeBonusOverride } : {}),
      ...(isFreeCity ? { isFreeCity } : {}),
      ...(customUrbanTaxRateGp !== null ? { customUrbanTaxRateGp } : {}),
      ...(selfPaidLiturgies ? { selfPaidLiturgies } : {}),
      ...(monopolyRatePerFamilyGp > 0 ? { monopolyRatePerFamilyGp } : {}),
      ...(monopolyNotes.trim().length > 0 ? { monopolyNotes } : {}),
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

function sanitizeDomains(
  raw: unknown,
  validSettlementIds?: ReadonlySet<string>,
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

    const fallbackColor = DOMAIN_COLOR_PALETTE[result.length % DOMAIN_COLOR_PALETTE.length];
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
  return result;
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

export interface SerializedCampaignPayload {
  /** Deterministic pretty-printed v6 JSON string ready to persist. */
  json: string;
  /** Canonical JSON with the volatile top-level `updatedAt` normalized away for no-op comparison. */
  contentKey: string;
  /** Effective `updatedAt` timestamp written into `json`. */
  savedAt: string;
}

/**
 * Normalizes and serializes a v6 campaign document once, returning both the
 * persisted JSON and a volatile-timestamp-free `contentKey` so autosave can
 * detect no-op writes without serializing the campaign twice.
 */
export function prepareSerializedCampaign(doc: CampaignDocumentV6): SerializedCampaignPayload {
  const prelimSettlements = sanitizeSettlements(doc.settlements);
  const validSettlementIds = new Set(prelimSettlements.map((s) => s.id));
  const sortedDomains = sanitizeDomains(doc.domains, validSettlementIds).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const validDomainIds = new Set(sortedDomains.map((d) => d.id));
  const sortedSettlements = sanitizeSettlements(doc.settlements, validDomainIds).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedFeatures = sanitizeFeatures(doc.features).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedTemplates = sanitizeCustomFeatureTemplates(doc.customFeatureTemplates).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedTerritories = sortTerritories(
    sanitizeDomainTerritories(doc.domainTerritories, validDomainIds),
  );
  const savedAt = doc.updatedAt || new Date().toISOString();

  const normalized: CampaignDocumentV6 = {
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
    demographicRules: sanitizeDemographicRules(doc.demographicRules),
  };

  const json = `${JSON.stringify(normalized, null, 2)}\n`;
  // Top-level 2-space-indented "updatedAt" cannot appear inside any JSON string
  // (newlines/quotes are escaped) or nested object (indented >= 4 spaces).
  const updatedAtLine = `\n  "updatedAt": ${JSON.stringify(savedAt)},\n`;
  const contentKey = json.replace(updatedAtLine, '\n  "updatedAt": "1970-01-01T00:00:00.000Z",\n');
  return { json, contentKey, savedAt };
}

/**
 * Serializes a v6 campaign document (multiscale hexes + demographics + land value +
 * settlements w/ Customize overrides + geographical features + custom templates +
 * domains w/ fiscal settings + full/half-hex territories + demographic rules config)
 * to deterministic, human-readable JSON.
 */
export function serializeCampaignDocument(doc: CampaignDocumentV6): string {
  return prepareSerializedCampaign(doc).json;
}

/**
 * Parses and validates/migrates a saved JSON campaign file (v1, v2, v3, v4, v5, or v6 -> v6).
 * Throws descriptive errors for malformed JSON, non-C1028 files, or unsupported future versions.
 */
export function parseAndMigrateCampaignDocument(rawJson: string): CampaignDocumentV6 {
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

  const rawMapRef =
    typeof obj.mapReference === 'object' && obj.mapReference !== null
      ? (obj.mapReference as Record<string, unknown>)
      : {};

  // Lossless migrations:
  // v1 -> v6: preserves hexes6mi (defaults hasRiver/hasMaritimeAccess=false), empty 3m/1m/entities/domains, default demographicRules
  // v2 -> v6: preserves all 6m/3m/1m hexes, initializes empty settlements/features/templates/domains, default demographicRules
  // v3 -> v6: preserves all hexes, settlements, features & templates; initializes empty domains/territories, default demographicRules
  // v4 -> v6: preserves all hexes, settlements, features, templates, domains (adds default fiscal) & territories; default demographicRules
  // v5 -> v6: preserves all demographics, migrates legacy racial bonus rules & settlement racialMasteryOverride/diversityBonusOverride -> racialTradeBonusOverride, adds default DomainRecord.fiscal
  const prelimSettlements = version >= 3 ? sanitizeSettlements(obj.settlements) : [];
  const validSettlementIds = new Set(prelimSettlements.map((s) => s.id));
  const domains = version >= 4 ? sanitizeDomains(obj.domains, validSettlementIds) : [];
  const validDomainIds = new Set(domains.map((d) => d.id));
  const settlements =
    version >= 3 ? sanitizeSettlements(obj.settlements, validDomainIds) : [];
  const domainTerritories =
    version >= 4 ? sanitizeDomainTerritories(obj.domainTerritories, validDomainIds) : [];
  const demographicRules =
    version >= 5 ? sanitizeDemographicRules(obj.demographicRules) : createDefaultDemographicRules();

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
    demographicRules,
  };
}

/**
 * Small companion key holding the revision token of the last successful
 * autosave. Every successful `saveCampaignToStorage` rewrites it, so a tab can
 * detect that another tab has written since it last loaded/saved without
 * parsing the (potentially large) campaign document.
 */
export const CAMPAIGN_STORAGE_META_KEY = 'c1028.campaign.v6.meta';

/** Campaign storage keys in recovery priority order (newest schema first). */
export const CAMPAIGN_STORAGE_KEYS_IN_PRIORITY: readonly string[] = [
  CAMPAIGN_STORAGE_KEY,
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
  doc: CampaignDocumentV6;
  /** Storage key the campaign was recovered from; `null` for a fresh campaign. */
  sourceKey: string | null;
  /**
   * Keys that held data which could not be read. When non-empty, the caller
   * must not autosave until the GM explicitly decides, because the first
   * write would replace the unreadable entry.
   */
  failures: CampaignStorageReadFailure[];
  /** Revision token present in storage at load time (`null` if none). */
  revision: string | null;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Reads the raw revision token written alongside the last successful autosave. */
export function readStoredCampaignRevision(storage: Pick<Storage, 'getItem'>): string | null {
  try {
    return storage.getItem(CAMPAIGN_STORAGE_META_KEY);
  } catch {
    return null;
  }
}

/**
 * Loads the persisted campaign from browser storage, distinguishing missing
 * storage from failed recovery. Tries each key from newest to oldest schema;
 * an unreadable key is recorded in `failures` and recovery continues with the
 * next legacy key rather than silently falling back to a blank campaign.
 */
export function loadCampaignStartup(storage: Pick<Storage, 'getItem'>): CampaignStartupLoad {
  const failures: CampaignStorageReadFailure[] = [];
  const revision = readStoredCampaignRevision(storage);

  for (const key of CAMPAIGN_STORAGE_KEYS_IN_PRIORITY) {
    let raw: string | null;
    try {
      raw = storage.getItem(key);
    } catch (err) {
      failures.push({ key, error: `Could not read browser storage: ${describeError(err)}` });
      continue;
    }
    if (!raw) continue;

    try {
      if (key === LEGACY_STAGE2_STORAGE_KEY) {
        const parsed = JSON.parse(raw) as { config?: unknown; calibration?: unknown };
        const doc = createInitialCampaignDocument({
          grid: sanitizeGridConfig(parsed?.config),
          calibration: sanitizeCalibration(parsed?.calibration),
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
 * v5, v4, v3, v2, v1, or Stage 2 grid/calibration settings if v6 storage is absent.
 * Convenience wrapper around `loadCampaignStartup` that discards failure details.
 */
export function loadCampaignFromStorage(storage: Pick<Storage, 'getItem'>): CampaignDocumentV6 {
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

function generateRevisionToken(updatedAt: string): string {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return JSON.stringify({ updatedAt, token: random });
}

/**
 * Writes the campaign to browser storage and reports the outcome. Never
 * throws: quota and restricted-storage errors are returned as
 * `{ ok: false, reason: 'error' }` so the UI can show an unsaved state.
 */
export function saveCampaignToStorage(
  storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>>,
  doc: CampaignDocumentV6,
  options: SaveCampaignOptions = {},
): CampaignSaveResult {
  try {
    if (options.expectedRevision !== undefined && typeof storage.getItem === 'function') {
      const stored = readStoredCampaignRevision(storage as Pick<Storage, 'getItem'>);
      if (stored !== options.expectedRevision) {
        return { ok: false, reason: 'conflict', storedRevision: stored };
      }
    }
    const prepared = options.prepared ?? prepareSerializedCampaign(doc);
    const revision = generateRevisionToken(prepared.savedAt);
    storage.setItem(CAMPAIGN_STORAGE_KEY, prepared.json);
    storage.setItem(CAMPAIGN_STORAGE_META_KEY, revision);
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

/**
 * Finds a discovered local reference map matching the campaign's saved
 * `mapReference.fileName` (exact match first, then case-insensitive).
 */
export function findMatchingLocalReferenceMap<T extends { name: string }>(
  localMaps: readonly T[],
  mapReference: CampaignMapReference | null | undefined,
): T | null {
  const expected = mapReference?.fileName?.trim();
  if (!expected) return null;
  const exact = localMaps.find((entry) => entry.name === expected);
  if (exact) return exact;
  const lower = expected.toLowerCase();
  return localMaps.find((entry) => entry.name.toLowerCase() === lower) ?? null;
}

export type MapReferenceMatchResult =
  | { status: 'none' }
  | { status: 'matched' }
  | {
      status: 'mismatch';
      reason: 'missing-raster' | 'different-file' | 'different-dimensions';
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

  const expectedName = savedRef.fileName?.trim() || null;
  const hasExpectedDims = savedRef.width > 0 && savedRef.height > 0;

  if (expectedName !== null) {
    if (displayed.source === 'sample') {
      return {
        status: 'mismatch',
        reason: 'missing-raster',
        expected: savedRef,
        displayedName: displayed.name,
        displayedWidth: displayed.width,
        displayedHeight: displayed.height,
      };
    }
    if (displayed.name.trim().toLowerCase() !== expectedName.toLowerCase()) {
      return {
        status: 'mismatch',
        reason: 'different-file',
        expected: savedRef,
        displayedName: displayed.name,
        displayedWidth: displayed.width,
        displayedHeight: displayed.height,
      };
    }
    if (
      hasExpectedDims &&
      (displayed.width !== savedRef.width || displayed.height !== savedRef.height)
    ) {
      return {
        status: 'mismatch',
        reason: 'different-dimensions',
        expected: savedRef,
        displayedName: displayed.name,
        displayedWidth: displayed.width,
        displayedHeight: displayed.height,
      };
    }
    return { status: 'matched' };
  }

  if (
    hasExpectedDims &&
    (displayed.width !== savedRef.width || displayed.height !== savedRef.height)
  ) {
    return {
      status: 'mismatch',
      reason: 'different-dimensions',
      expected: savedRef,
      displayedName: displayed.name,
      displayedWidth: displayed.width,
      displayedHeight: displayed.height,
    };
  }

  return { status: 'matched' };
}

