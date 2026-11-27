import type { AxialCoord } from '../geometry/hexGrid';

export type TerrainType =
  | 'farmland'
  | 'plains'
  | 'forest'
  | 'dense_forest'
  | 'hills'
  | 'mountains'
  | 'marsh'
  | 'water'
  | 'wasteland';

export interface TerrainMeta {
  id: TerrainType;
  label: string;
  /** Translucent fill color for the Stage 3 terrain map overlay. */
  overlayFill: string;
  /** Swatch color for UI legends and selectors. */
  swatchColor: string;
}

export const TERRAIN_CATALOG: readonly TerrainMeta[] = [
  {
    id: 'farmland',
    label: 'Farmland',
    overlayFill: 'rgba(216, 179, 86, 0.34)',
    swatchColor: '#d8b356',
  },
  {
    id: 'plains',
    label: 'Plains / Grassland',
    overlayFill: 'rgba(167, 194, 107, 0.30)',
    swatchColor: '#a7c26b',
  },
  {
    id: 'forest',
    label: 'Forest / Woods',
    overlayFill: 'rgba(72, 134, 78, 0.34)',
    swatchColor: '#48864e',
  },
  {
    id: 'dense_forest',
    label: 'Dense Forest',
    overlayFill: 'rgba(34, 92, 56, 0.42)',
    swatchColor: '#225c38',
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
    label: 'Marsh / Swamp',
    overlayFill: 'rgba(84, 136, 124, 0.38)',
    swatchColor: '#54887c',
  },
  {
    id: 'water',
    label: 'Water / Lake / Coast',
    overlayFill: 'rgba(72, 128, 178, 0.38)',
    swatchColor: '#4880b2',
  },
  {
    id: 'wasteland',
    label: 'Wasteland / Barren',
    overlayFill: 'rgba(156, 98, 76, 0.38)',
    swatchColor: '#9c624c',
  },
] as const;

export const TERRAIN_BY_ID: Record<TerrainType, TerrainMeta> = Object.fromEntries(
  TERRAIN_CATALOG.map((item) => [item.id, item]),
) as Record<TerrainType, TerrainMeta>;

export function isTerrainType(value: unknown): value is TerrainType {
  return typeof value === 'string' && value in TERRAIN_BY_ID;
}

export interface HexRecord {
  /** Canonical stable identifier for this 6-mile hex: "${q},${r}". */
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
  tags: string[];
  notes: string;
}

export function hexKey(coord: AxialCoord): string {
  const q = coord.q === 0 ? 0 : coord.q;
  const r = coord.r === 0 ? 0 : coord.r;
  return `${q},${r}`;
}

export function parseHexKey(key: string): AxialCoord | null {
  const match = /^(-?\d+),(-?\d+)$/.exec(key.trim());
  if (!match) return null;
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
    hex.tags.length === 0 &&
    hex.notes.trim() === ''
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

/**
 * Sets civilization status on a hex.
 * When declaring a hex civilized and its terrain is currently unset (null),
 * naturally defaults its terrain to 'farmland' while keeping any explicit terrain
 * already assigned and allowing the GM to change it freely afterwards.
 */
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

export function getOrDefaultHexRecord(
  hexes: Readonly<Record<string, HexRecord>>,
  coord: AxialCoord,
): HexRecord {
  return hexes[hexKey(coord)] ?? createDefaultHexRecord(coord);
}

/**
 * Immutably updates one or more 6-mile hex records and prunes any record
 * that returns to an empty default state so sparse campaign saves stay compact.
 */
export function updateHexRecords(
  hexes: Readonly<Record<string, HexRecord>>,
  coords: readonly AxialCoord[],
  updater: (current: HexRecord) => HexRecord,
): Record<string, HexRecord> {
  if (coords.length === 0) {
    return { ...hexes };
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
  allTags: string[];
}

export function summarizeHexSelection(
  hexes: Readonly<Record<string, HexRecord>>,
  coords: readonly AxialCoord[],
): SelectionSummary {
  if (coords.length === 0) {
    return {
      count: 0,
      civilizedCount: 0,
      uncivilizedCount: 0,
      domainsEnabledCount: 0,
      uncivilizedDomainsCount: 0,
      commonTerrain: null,
      commonDomainsOverride: null,
      allTags: [],
    };
  }

  let civilizedCount = 0;
  let domainsEnabledCount = 0;
  let uncivilizedDomainsCount = 0;
  let commonTerrain: TerrainType | null | 'mixed' | undefined;
  let commonDomainsOverride: boolean | null | 'mixed' | undefined;
  const tagPool: string[] = [];

  for (const coord of coords) {
    const rec = getOrDefaultHexRecord(hexes, coord);
    if (rec.civilized) {
      civilizedCount += 1;
    }
    const domainsEnabled = isHexDomainsEnabled(rec);
    if (domainsEnabled) {
      domainsEnabledCount += 1;
      if (!rec.civilized) {
        uncivilizedDomainsCount += 1;
      }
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

    tagPool.push(...rec.tags);
  }

  return {
    count: coords.length,
    civilizedCount,
    uncivilizedCount: coords.length - civilizedCount,
    domainsEnabledCount,
    uncivilizedDomainsCount,
    commonTerrain: commonTerrain ?? null,
    commonDomainsOverride: commonDomainsOverride ?? null,
    allTags: normalizeTags(tagPool),
  };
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

export function undoHistoryState<T>(history: UndoRedoState<T>): UndoRedoState<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistoryState<T>(history: UndoRedoState<T>): UndoRedoState<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}
