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

export const CAMPAIGN_SCHEMA_VERSION = 3;
export const CAMPAIGN_STORAGE_KEY = 'c1028.campaign.v3';
export const LEGACY_V2_STORAGE_KEY = 'c1028.campaign.v2';
export const LEGACY_V1_STORAGE_KEY = 'c1028.campaign.v1';
export const LEGACY_STAGE2_STORAGE_KEY = 'c1028.stage2.gridConfig.v1';

export interface CampaignMapReference {
  fileName: string | null;
  width: number;
  height: number;
}

export interface CampaignDocumentV3 {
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
}

export type CampaignDocument = CampaignDocumentV3;

function sanitizeResolutionMiles(raw: unknown): HexResolutionMiles {
  if (raw === 3 || raw === 1) return raw;
  return 6;
}

export function createInitialCampaignDocument(
  overrides?: Partial<
    Pick<
      CampaignDocumentV3,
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
    >
  >,
): CampaignDocumentV3 {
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

function sanitizeHexMap(raw: unknown): Record<string, HexRecord> {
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
    };

    if (!isHexRecordEmpty(record)) {
      result[canonicalKey] = record;
    }
  }
  return result;
}

function sanitizeSettlements(raw: unknown): SettlementRecord[] {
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

/**
 * Serializes a v3 campaign document (multiscale hexes + settlements + geographical
 * features + custom feature templates) to deterministic, human-readable JSON.
 */
export function serializeCampaignDocument(doc: CampaignDocumentV3): string {
  const sortedSettlements = sanitizeSettlements(doc.settlements).sort((a, b) =>
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedFeatures = sanitizeFeatures(doc.features).sort((a, b) =>
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const sortedTemplates = sanitizeCustomFeatureTemplates(doc.customFeatureTemplates).sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );

  const normalized: CampaignDocumentV3 = {
    schemaVersion: CAMPAIGN_SCHEMA_VERSION,
    app: 'C1028',
    campaignName: doc.campaignName.trim() || 'Arrat Campaign',
    updatedAt: doc.updatedAt || new Date().toISOString(),
    mapReference: {
      fileName: doc.mapReference.fileName,
      width: Math.max(0, Math.round(doc.mapReference.width)),
      height: Math.max(0, Math.round(doc.mapReference.height)),
    },
    calibration: sanitizeCalibration(doc.calibration),
    grid: sanitizeGridConfig(doc.grid),
    hexes6mi: sortAndPruneHexMap(doc.hexes6mi),
    hexes3mi: sortAndPruneHexMap(doc.hexes3mi),
    hexes1mi: sortAndPruneHexMap(doc.hexes1mi),
    settlements: sortedSettlements,
    features: sortedFeatures,
    customFeatureTemplates: sortedTemplates,
  };

  return `${JSON.stringify(normalized, null, 2)}\n`;
}

/**
 * Parses and validates/migrates a saved JSON campaign file (v1, v2, or v3 -> v3).
 * Throws descriptive errors for malformed JSON, non-C1028 files, or unsupported future versions.
 */
export function parseAndMigrateCampaignDocument(rawJson: string): CampaignDocumentV3 {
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
  // v1 -> v3: preserves hexes6mi (defaults hasRiver/hasMaritimeAccess=false), empty 3m/1m/entities
  // v2 -> v3: preserves all 6m/3m/1m hexes, initializes empty settlements/features/templates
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
    hexes3mi: version >= 2 ? sanitizeHexMap(obj.hexes3mi) : {},
    hexes1mi: version >= 2 ? sanitizeHexMap(obj.hexes1mi) : {},
    settlements: version >= 3 ? sanitizeSettlements(obj.settlements) : [],
    features: version >= 3 ? sanitizeFeatures(obj.features) : [],
    customFeatureTemplates:
      version >= 3 ? sanitizeCustomFeatureTemplates(obj.customFeatureTemplates) : [],
  };
}

/**
 * Loads the persisted campaign from browser storage, automatically migrating
 * v2, v1, or Stage 2 grid/calibration settings if v3 storage is absent.
 */
export function loadCampaignFromStorage(storage: Pick<Storage, 'getItem'>): CampaignDocumentV3 {
  try {
    const savedV3 = storage.getItem(CAMPAIGN_STORAGE_KEY);
    if (savedV3) {
      return parseAndMigrateCampaignDocument(savedV3);
    }

    const savedV2 = storage.getItem(LEGACY_V2_STORAGE_KEY);
    if (savedV2) {
      return parseAndMigrateCampaignDocument(savedV2);
    }

    const savedV1 = storage.getItem(LEGACY_V1_STORAGE_KEY);
    if (savedV1) {
      return parseAndMigrateCampaignDocument(savedV1);
    }

    const legacyStage2 = storage.getItem(LEGACY_STAGE2_STORAGE_KEY);
    if (legacyStage2) {
      const parsed = JSON.parse(legacyStage2) as {
        config?: unknown;
        calibration?: unknown;
      };
      return createInitialCampaignDocument({
        grid: sanitizeGridConfig(parsed.config),
        calibration: sanitizeCalibration(parsed.calibration),
      });
    }
  } catch {
    // Fall back cleanly if local storage contains corrupted data
  }

  return createInitialCampaignDocument();
}

export function saveCampaignToStorage(
  storage: Pick<Storage, 'setItem'>,
  doc: CampaignDocumentV3,
): void {
  try {
    storage.setItem(CAMPAIGN_STORAGE_KEY, serializeCampaignDocument(doc));
  } catch {
    // Ignore quota or restricted storage errors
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
