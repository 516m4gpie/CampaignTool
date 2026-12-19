import type { AxialCoord } from '../geometry/hexGrid';
import {
  hasNonEmptyDemographics,
  type HexDemographics,
} from '../simulation/demographicTypes';
import {
  hasNonEmptyLandValue,
  type HexLandValueData,
} from '../simulation/economyTypes';

export type HexResolutionMiles = 6 | 3 | 1;

export const SUPPORTED_RESOLUTIONS: readonly HexResolutionMiles[] = [6, 3, 1] as const;

export type TerrainType =
  | 'farmland'
  | 'plains'
  | 'scrubland'
  | 'forest'
  | 'dense_forest'
  | 'jungle'
  | 'hills'
  | 'mountains'
  | 'marsh'
  | 'desert'
  | 'tundra'
  | 'water'
  | 'wasteland';

export interface TerrainMeta {
  id: TerrainType;
  label: string;
  /** Translucent fill color for the terrain map overlay. */
  overlayFill: string;
  /** Swatch color for UI legends and selectors. */
  swatchColor: string;
}

export const TERRAIN_CATALOG: readonly TerrainMeta[] = [
  {
    id: 'farmland',
    label: 'Farmland (Civilized)',
    overlayFill: 'rgba(216, 179, 86, 0.34)',
    swatchColor: '#d8b356',
  },
  {
    id: 'plains',
    label: 'Grassland / Plains',
    overlayFill: 'rgba(167, 194, 107, 0.30)',
    swatchColor: '#a7c26b',
  },
  {
    id: 'scrubland',
    label: 'Scrubland / Brush',
    overlayFill: 'rgba(154, 158, 92, 0.34)',
    swatchColor: '#9a9e5c',
  },
  {
    id: 'forest',
    label: 'Forest / Woods',
    overlayFill: 'rgba(72, 134, 78, 0.34)',
    swatchColor: '#48864e',
  },
  {
    id: 'dense_forest',
    label: 'Dense Forest / Taiga',
    overlayFill: 'rgba(34, 92, 56, 0.42)',
    swatchColor: '#225c38',
  },
  {
    id: 'jungle',
    label: 'Jungle',
    overlayFill: 'rgba(42, 128, 76, 0.40)',
    swatchColor: '#2a804c',
  },
  {
    id: 'hills',
    label: 'Hills',
    overlayFill: 'rgba(166, 126, 78, 0.36)',
    swatchColor: '#a67e4e',
  },
  {
    id: 'mountains',
    label: 'Mountains',
    overlayFill: 'rgba(126, 118, 116, 0.44)',
    swatchColor: '#7e7674',
  },
  {
    id: 'marsh',
    label: 'Swamp / Marsh',
    overlayFill: 'rgba(84, 136, 124, 0.38)',
    swatchColor: '#54887c',
  },
  {
    id: 'desert',
    label: 'Desert',
    overlayFill: 'rgba(214, 174, 106, 0.38)',
    swatchColor: '#d6ae6a',
  },
  {
    id: 'tundra',
    label: 'Tundra / Glacier',
    overlayFill: 'rgba(176, 196, 206, 0.38)',
    swatchColor: '#b0c4ce',
  },
  {
    id: 'water',
    label: 'Water / Lake / Coast',
    overlayFill: 'rgba(72, 128, 178, 0.38)',
    swatchColor: '#4880b2',
  },
  {
    id: 'wasteland',
    label: 'Barrens / Wasteland',
    overlayFill: 'rgba(156, 98, 76, 0.38)',
    swatchColor: '#9c624c',
  },
] as const;

export const TERRAIN_BY_ID: Record<TerrainType, TerrainMeta> = Object.fromEntries(
  TERRAIN_CATALOG.map((item) => [item.id, item]),
) as Record<TerrainType, TerrainMeta>;

export function isTerrainType(value: unknown): value is TerrainType {
  return typeof value === 'string' && Object.hasOwn(TERRAIN_BY_ID, value);
}

export interface HexRecord {
  /** Canonical stable identifier within its resolution layer: "${q},${r}". */
  id: string;
  q: number;
  r: number;
  /** Optional GM label or local region name for this hex. */
  name: string;
  /**
   * Whether the hex is declared civilized.
   * Civilized hexes enable domains by default and default to 'farmland' terrain
   * when no terrain was previously chosen.
   */
  civilized: boolean;
  /**
   * Optional explicit GM override for domain eligibility:
   * - null: inherits `civilized` (enabled for civilized, disabled for non-civilized)
   * - true: explicitly allows domains (e.g., orc or beastmen domains in non-civilized hexes)
   * - false: explicitly disallows domains even if marked civilized
   */
  domainsEnabledOverride: boolean | null;
  terrain: TerrainType | null;
  /** Optional flag: major/significant river present on the hex (affects optional land value & max pop). */
  hasRiver: boolean;
  /** Optional flag: maritime access (sea, large lakes, navigable coast — affects max pop). */
  hasMaritimeAccess: boolean;
  tags: string[];
  notes: string;
  /** Optional Stage 8 rural demographics, serfdom, church land share, racial mix & cap overrides. */
  demographics?: HexDemographics | null;
  /** Optional Stage 10 sparse land value roll, ore mode, improvement, and GM override. */
  landValue?: HexLandValueData | null;
}

export interface MultiscaleHexLayers {
  /** Primary regional 6-mile hex records. */
  hexes6mi: Record<string, HexRecord>;
  /** Sparse 3-mile hex overrides (inherit from 6-mile where absent). */
  hexes3mi: Record<string, HexRecord>;
  /** Sparse 1-mile hex overrides (inherit from 3-mile / 6-mile where absent). */
  hexes1mi: Record<string, HexRecord>;
}

export function createEmptyMultiscaleLayers(): MultiscaleHexLayers {
  return {
    hexes6mi: {},
    hexes3mi: {},
    hexes1mi: {},
  };
}

export function getLayerForResolution(
  layers: MultiscaleHexLayers,
  resolution: HexResolutionMiles,
): Record<string, HexRecord> {
  switch (resolution) {
    case 6:
      return layers.hexes6mi;
    case 3:
      return layers.hexes3mi;
    case 1:
      return layers.hexes1mi;
  }
}

export function withUpdatedLayerForResolution(
  layers: MultiscaleHexLayers,
  resolution: HexResolutionMiles,
  nextLayer: Record<string, HexRecord>,
): MultiscaleHexLayers {
  switch (resolution) {
    case 6:
      return { ...layers, hexes6mi: nextLayer };
    case 3:
      return { ...layers, hexes3mi: nextLayer };
    case 1:
      return { ...layers, hexes1mi: nextLayer };
  }
}

export function countEditedHexesAcrossLayers(layers: MultiscaleHexLayers): {
  total: number;
  count6mi: number;
  count3mi: number;
  count1mi: number;
} {
  const count6mi = Object.keys(layers.hexes6mi).length;
  const count3mi = Object.keys(layers.hexes3mi).length;
  const count1mi = Object.keys(layers.hexes1mi).length;
  return {
    total: count6mi + count3mi + count1mi,
    count6mi,
    count3mi,
    count1mi,
  };
}

export function hexKey(coord: AxialCoord): string {
  const q = coord.q === 0 ? 0 : coord.q;
  const r = coord.r === 0 ? 0 : coord.r;
  return `${q},${r}`;
}

export function parseHexKey(key: string): AxialCoord | null {
  const match = /^(-?\d+),(-?\d+)$/.exec(key.trim());
  if (!match || !match[1] || !match[2]) return null;
  const q = Number.parseInt(match[1], 10);
  const r = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(q) || !Number.isSafeInteger(r)) {
    return null;
  }
  return { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r };
}

export function createDefaultHexRecord(coord: AxialCoord): HexRecord {
  const q = coord.q === 0 ? 0 : coord.q;
  const r = coord.r === 0 ? 0 : coord.r;
  return {
    id: `${q},${r}`,
    q,
    r,
    name: '',
    civilized: false,
    domainsEnabledOverride: null,
    terrain: null,
    hasRiver: false,
    hasMaritimeAccess: false,
    tags: [],
    notes: '',
  };
}

export function isHexDomainsEnabled(
  hex: Pick<HexRecord, 'civilized' | 'domainsEnabledOverride'>,
): boolean {
  return hex.domainsEnabledOverride ?? hex.civilized;
}

export function isHexRecordEmpty(hex: HexRecord): boolean {
  return (
    hex.name.trim() === '' &&
    !hex.civilized &&
    hex.domainsEnabledOverride === null &&
    hex.terrain === null &&
    !hex.hasRiver &&
    !hex.hasMaritimeAccess &&
    hex.tags.length === 0 &&
    hex.notes.trim() === '' &&
    !hasNonEmptyDemographics(hex.demographics) &&
    !hasNonEmptyLandValue(hex.landValue)
  );
}

export function normalizeTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const cleaned = normalizeTag(raw);
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(cleaned);
    }
  }
  return result;
}

export function parseTagInput(raw: string): string[] {
  return normalizeTags(raw.split(','));
}

export function addTagsToHex(hex: HexRecord, tagsToAdd: readonly string[]): HexRecord {
  return {
    ...hex,
    tags: normalizeTags([...hex.tags, ...tagsToAdd]),
  };
}

export function removeTagFromHex(hex: HexRecord, tagToRemove: string): HexRecord {
  const target = normalizeTag(tagToRemove).toLowerCase();
  if (!target) return hex;
  return {
    ...hex,
    tags: hex.tags.filter((tag) => tag.toLowerCase() !== target),
  };
}

export function setHexCivilizedStatus(
  hex: HexRecord,
  civilized: boolean,
  options?: { forceFarmland?: boolean },
): HexRecord {
  if (civilized) {
    const nextTerrain: TerrainType =
      options?.forceFarmland || hex.terrain === null ? 'farmland' : hex.terrain;
    return {
      ...hex,
      civilized: true,
      terrain: nextTerrain,
    };
  }
  return {
    ...hex,
    civilized: false,
  };
}

/**
 * O(1) check for whether a sparse record map has at least one own enumerable key,
 * avoiding `Object.keys(record).length > 0` array allocations in hot canvas/simulation loops.
 */
export function hasAnyKeys(record: Readonly<Record<string, unknown>> | null | undefined): boolean {
  if (!record) return false;
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      return true;
    }
  }
  return false;
}

export function getOrDefaultHexRecord(
  hexes: Readonly<Record<string, HexRecord>>,
  coord: AxialCoord,
): HexRecord {
  return hexes[hexKey(coord)] ?? createDefaultHexRecord(coord);
}

export function updateHexRecords(
  hexes: Readonly<Record<string, HexRecord>>,
  coords: readonly AxialCoord[],
  updater: (current: HexRecord) => HexRecord,
): Record<string, HexRecord> {
  if (coords.length === 0) {
    return hexes as Record<string, HexRecord>;
  }
  const next: Record<string, HexRecord> = { ...hexes };
  for (const coord of coords) {
    const key = hexKey(coord);
    const current = next[key] ?? createDefaultHexRecord(coord);
    const updated = updater(current);
    const cleaned: HexRecord = {
      ...updated,
      id: key,
      q: coord.q === 0 ? 0 : coord.q,
      r: coord.r === 0 ? 0 : coord.r,
      tags: normalizeTags(updated.tags),
    };
    if (isHexRecordEmpty(cleaned)) {
      delete next[key];
    } else {
      next[key] = cleaned;
    }
  }
  return next;
}

export interface SelectionSummary {
  count: number;
  civilizedCount: number;
  uncivilizedCount: number;
  domainsEnabledCount: number;
  uncivilizedDomainsCount: number;
  commonTerrain: TerrainType | null | 'mixed';
  commonDomainsOverride: boolean | null | 'mixed';
  riverState: boolean | 'mixed';
  maritimeState: boolean | 'mixed';
  allTags: string[];
}

export function summarizeHexRecords(records: readonly HexRecord[]): SelectionSummary {
  if (records.length === 0) {
    return {
      count: 0,
      civilizedCount: 0,
      uncivilizedCount: 0,
      domainsEnabledCount: 0,
      uncivilizedDomainsCount: 0,
      commonTerrain: null,
      commonDomainsOverride: null,
      riverState: false,
      maritimeState: false,
      allTags: [],
    };
  }

  let civilizedCount = 0;
  let domainsEnabledCount = 0;
  let uncivilizedDomainsCount = 0;
  let commonTerrain: TerrainType | null | 'mixed' | undefined;
  let commonDomainsOverride: boolean | null | 'mixed' | undefined;
  let riverState: boolean | 'mixed' | undefined;
  let maritimeState: boolean | 'mixed' | undefined;
  const tagPool: string[] = [];

  for (const rec of records) {
    if (rec.civilized) civilizedCount += 1;
    const domainsEnabled = isHexDomainsEnabled(rec);
    if (domainsEnabled) {
      domainsEnabledCount += 1;
      if (!rec.civilized) uncivilizedDomainsCount += 1;
    }

    if (commonTerrain === undefined) {
      commonTerrain = rec.terrain;
    } else if (commonTerrain !== 'mixed' && commonTerrain !== rec.terrain) {
      commonTerrain = 'mixed';
    }

    if (commonDomainsOverride === undefined) {
      commonDomainsOverride = rec.domainsEnabledOverride;
    } else if (
      commonDomainsOverride !== 'mixed' &&
      commonDomainsOverride !== rec.domainsEnabledOverride
    ) {
      commonDomainsOverride = 'mixed';
    }

    if (riverState === undefined) {
      riverState = rec.hasRiver;
    } else if (riverState !== 'mixed' && riverState !== rec.hasRiver) {
      riverState = 'mixed';
    }

    if (maritimeState === undefined) {
      maritimeState = rec.hasMaritimeAccess;
    } else if (maritimeState !== 'mixed' && maritimeState !== rec.hasMaritimeAccess) {
      maritimeState = 'mixed';
    }

    tagPool.push(...rec.tags);
  }

  return {
    count: records.length,
    civilizedCount,
    uncivilizedCount: records.length - civilizedCount,
    domainsEnabledCount,
    uncivilizedDomainsCount,
    commonTerrain: commonTerrain ?? null,
    commonDomainsOverride: commonDomainsOverride ?? null,
    riverState: riverState ?? false,
    maritimeState: maritimeState ?? false,
    allTags: normalizeTags(tagPool),
  };
}

export function summarizeHexSelection(
  hexes: Readonly<Record<string, HexRecord>>,
  coords: readonly AxialCoord[],
): SelectionSummary {
  const records = coords.map((coord) => getOrDefaultHexRecord(hexes, coord));
  return summarizeHexRecords(records);
}

export interface UndoRedoState<T> {
  past: T[];
  present: T;
  future: T[];
}

export const DEFAULT_HISTORY_LIMIT = 50;

export function createHistoryState<T>(initial: T): UndoRedoState<T> {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushHistoryState<T>(
  history: UndoRedoState<T>,
  next: T,
  limit = DEFAULT_HISTORY_LIMIT,
): UndoRedoState<T> {
  const past = [...history.past, history.present];
  if (past.length > limit) {
    past.splice(0, past.length - limit);
  }
  return {
    past,
    present: next,
    future: [],
  };
}

/**
 * Replaces `present` in place without adding an undo entry, preserving `past`
 * and clearing `future` (used for live feedback on subsequent steps of a
 * multi-event gesture such as a territory brush drag).
 */
export function replacePresentHistoryState<T>(
  history: UndoRedoState<T>,
  next: T,
): UndoRedoState<T> {
  return {
    past: history.past,
    present: next,
    future: [],
  };
}

/**
 * Commits a state transition that may be part of a continuous gesture (e.g. a
 * brush drag). When `gestureBaseline` is non-null:
 * - If `gestureBaseline` is already at the top of `history.past`, this is a
 *   continuation of the same gesture, so `present` is replaced in place.
 * - Otherwise this is the first real edit of the gesture, so `history.present`
 *   (the pre-gesture state) is pushed once onto `past`.
 * Pure and StrictMode-safe (does not rely on mutating refs inside updaters).
 */
export function commitGestureHistoryState<T>(
  history: UndoRedoState<T>,
  next: T,
  gestureBaseline: T | null,
  limit = DEFAULT_HISTORY_LIMIT,
): UndoRedoState<T> {
  if (
    gestureBaseline !== null &&
    history.past.length > 0 &&
    history.past[history.past.length - 1] === gestureBaseline
  ) {
    return replacePresentHistoryState(history, next);
  }
  return pushHistoryState(history, next, limit);
}

export function undoHistoryState<T>(history: UndoRedoState<T>): UndoRedoState<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1]!;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistoryState<T>(history: UndoRedoState<T>): UndoRedoState<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0]!;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}
