import {
  hexKey,
  normalizeTags,
  type HexResolutionMiles,
} from '../campaign/hexData';
import type {
  GeoFeatureRecord,
  SettlementRecord,
} from '../campaign/worldEntities';
import {
  getHexVertices,
  hexToImagePoint,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { findIntersectingHexes, gridConfigForResolution } from '../geometry/multiscale';
import {
  boxesOverlap,
  clipConvexPolygon,
  getHexPartPolygon,
  getSplitAxisNormal,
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
  DEFAULT_DOMAIN_FISCAL_SETTINGS,
  DOMAIN_MONOPOLY_TIER_BY_ID,
  createDefaultDomainFiscalSettings,
  isDomainMonopolyScope,
  isDomainMonopolyTier,
  type DomainFiscalSettings,
  type DomainMonopolyRecord,
  type DomainMonopolyTier,
} from '../simulation/economyTypes';
import type { MineRecord } from '../simulation/miningTypes';
import {
  isCharacterAlignment,
  isDomainType,
  isNobleTitleTier,
  isTributeMode,
  isVassalageRelationship,
  sanitizeDwarvenVaultConfig,
  type CharacterAlignment,
  type DomainSenateConfig,
  type DomainType,
  type DwarvenVaultConfig,
  type NobleTitleTier,
  type SenateFactionRecord,
  type SenateSenatorRecord,
  type TributeMode,
  type VassalageRelationship,
} from './politicsTypes';

// ---------------------------------------------------------------------------
// Domain Types, Classifications & Cartographic Palette (PROJECT.md §4)
// ---------------------------------------------------------------------------

export type DomainKind =
  | 'knightly_estate'
  | 'barony'
  | 'county'
  | 'duchy'
  | 'kingdom'
  | 'free_city'
  | 'ecclesiastical'
  | 'tribal_wilderness'
  | 'other';

export interface DomainKindMeta {
  id: DomainKind;
  label: string;
  shortLabel: string;
}

export const DOMAIN_KIND_CATALOG: readonly DomainKindMeta[] = [
  { id: 'knightly_estate', label: 'Knightly Estate', shortLabel: 'Estate' },
  { id: 'barony', label: 'Barony', shortLabel: 'Barony' },
  { id: 'county', label: 'County', shortLabel: 'County' },
  { id: 'duchy', label: 'Duchy', shortLabel: 'Duchy' },
  { id: 'kingdom', label: 'Kingdom / Realm', shortLabel: 'Kingdom' },
  { id: 'free_city', label: 'Free City', shortLabel: 'Free City' },
  { id: 'ecclesiastical', label: 'Ecclesiastical Territory', shortLabel: 'Ecclesiastical' },
  { id: 'tribal_wilderness', label: 'Wilderness / Tribal Domain', shortLabel: 'Wilderness' },
  { id: 'other', label: 'Custom / Other', shortLabel: 'Other' },
] as const;

export const DOMAIN_KIND_BY_ID: Record<DomainKind, DomainKindMeta> = Object.fromEntries(
  DOMAIN_KIND_CATALOG.map((item) => [item.id, item]),
) as Record<DomainKind, DomainKindMeta>;

export function isDomainKind(value: unknown): value is DomainKind {
  return typeof value === 'string' && Object.hasOwn(DOMAIN_KIND_BY_ID, value);
}

export type DomainClassification = 'civilized' | 'borderlands' | 'outlands';

export interface DomainClassificationMeta {
  id: DomainClassification;
  label: string;
  /** C1028 default per-6-mi hex family growth limit (RULES.md §3.4). */
  c1028DefaultCapPer6MiHex: number;
  /** Baseline ACKS II per-6-mi hex family growth limit (RR p. 340). */
  acksDefaultCapPer6MiHex: number;
}

export const DOMAIN_CLASSIFICATION_CATALOG: readonly DomainClassificationMeta[] = [
  {
    id: 'civilized',
    label: 'Civilized',
    c1028DefaultCapPer6MiHex: 1400,
    acksDefaultCapPer6MiHex: 780,
  },
  {
    id: 'borderlands',
    label: 'Borderlands',
    c1028DefaultCapPer6MiHex: 700,
    acksDefaultCapPer6MiHex: 375,
  },
  {
    id: 'outlands',
    label: 'Outlands',
    c1028DefaultCapPer6MiHex: 340,
    acksDefaultCapPer6MiHex: 185,
  },
] as const;

export const DOMAIN_CLASSIFICATION_BY_ID: Record<
  DomainClassification,
  DomainClassificationMeta
> = Object.fromEntries(
  DOMAIN_CLASSIFICATION_CATALOG.map((item) => [item.id, item]),
) as Record<DomainClassification, DomainClassificationMeta>;

export function isDomainClassification(value: unknown): value is DomainClassification {
  return typeof value === 'string' && Object.hasOwn(DOMAIN_CLASSIFICATION_BY_ID, value);
}

/** Curated heraldic/cartographic palette for political map overlays. */
export const DOMAIN_COLOR_PALETTE: readonly string[] = [
  '#c94c4c', // Crimson Burgundy
  '#3e78b2', // Royal Azure
  '#4e9a63', // Emerald Forest
  '#d49a3a', // Heraldic Ochre
  '#8c5eb8', // Imperial Plum
  '#3e9896', // Baltic Teal
  '#c96d3e', // Terracotta Rust
  '#7d9444', // Olive Moss
  '#5665b8', // Indigo Banner
  '#bf5b85', // Rose Carmine
  '#a67c52', // Burnished Bronze
  '#4f8da8', // Slate Cerulean
] as const;

export function pickNextDomainColor(existingDomains: readonly DomainRecord[]): string {
  const used = new Set(existingDomains.map((d) => d.color.toLowerCase()));
  for (const color of DOMAIN_COLOR_PALETTE) {
    if (!used.has(color.toLowerCase())) {
      return color;
    }
  }
  return DOMAIN_COLOR_PALETTE[existingDomains.length % DOMAIN_COLOR_PALETTE.length] ?? '#c9a66b';
}

export function getDomainKindDisplayLabel(
  domain: Pick<DomainRecord, 'kind' | 'customKindLabel'>,
): string {
  const custom = domain.customKindLabel.trim();
  if (custom.length > 0) {
    return custom;
  }
  return DOMAIN_KIND_BY_ID[domain.kind].label;
}

export interface DomainRecord {
  id: string;
  name: string;
  kind: DomainKind;
  customKindLabel: string;
  classification: DomainClassification;
  color: string;
  seatSettlementId: string | null;
  /**
   * Stage 7: ACKS II domain type (RR pp. 353–355): 'regular' | 'barbarian' | 'transitional' | 'dwarven' | 'elven'.
   * Kept synced with Stage 9 `isDwarvenDomain` (`domainType === 'dwarven'`).
   */
  domainType?: DomainType;
  /** RR p. 354: Optional campaign year when a Clanhold decreed transition (20 years required to become Ordinary). */
  transitionalStartedYear?: number | null;
  /** RR pp. 355–358: Optional Senatorial Republic governance configuration hosted by this domain/realm. */
  senate?: DomainSenateConfig | null;
  /** Stage 9: When true, domain follows By This Axe dwarven vault mining rules by default (synced with domainType === 'dwarven'). */
  isDwarvenDomain?: boolean;
  /** Pure ACKS II / BtA Ch. 7–9 Dwarven Vault settings (omitted when default or non-dwarven). */
  dwarvenVault?: DwarvenVaultConfig;
  /** RR p. 355: True when non-elven troops garrison an Elven Fastness (loses Animal Friendship & auto militia credit). */
  hasNonElvenGarrison?: boolean;
  /** Stage 7: Character ruler ID (RulerCharacterRecord.id). Multiple domains may share one ruler (personal union). */
  rulerId?: string | null;
  /** Stage 7: Domain-level feudal liege (DomainRecord.id). Changing allegiance never transfers land or estates. */
  liegeDomainId?: string | null;
  /** Stage 7: Vassal relationship to liege ('henchman' | 'non_henchman' | 'distant_non_henchman', RR p. 347). */
  vassalageRelationship?: VassalageRelationship;
  /** Stage 7: How monthly feudal tribute to liege is determined ('rr_formula' | 'custom_gp' | 'exempt'). */
  tributeMode?: TributeMode;
  /** Stage 7: Negotiated / GM-overridden monthly tribute gp when tributeMode === 'custom_gp' (RR p. 343). */
  customTributeGp?: number;
  /** Optional treaty or negotiation terms for this domain's tribute agreement with its liege. */
  tributeNotes?: string;
  /** True when the domain switched lieges and its tribute terms were reset pending renegotiation. */
  tributeNeedsRenegotiation?: boolean;
  /** Stage 7: Ceremonial Office granted by liege (RR p. 346: +1 loyalty to own vassals). */
  holdsCeremonialOffice?: boolean;
  /** Stage 7: Predominant domain religion/alignment for RR pp. 347–348 ruler-vs-domain morale checks. */
  domainAlignment?: CharacterAlignment;
  /** Stage 7: Optional explicit Noble Title Tier override (null/undefined = auto from RR p. 343 table). */
  titleTierOverride?: NobleTitleTier | null;
  /** Stage 11: Current domain morale score (-4 Rebellious .. +4 Stalwart; null/undefined = base morale). */
  currentMoraleScore?: number | null;
  /** Stage 10 domain fiscal rates, stronghold value, and manual tribute/mining placeholders. */
  fiscal?: DomainFiscalSettings;
  tags: string[];
  notes: string;
}

export interface DomainTerritoryPiece {
  /** Stable canonical key encoding resolution, axial coords, and full/half part. */
  id: string;
  domainId: string;
  resolution: HexResolutionMiles;
  q: number;
  r: number;
  part: HexPartSelector;
}

export type DomainBrushShape = 'full' | HexSplitAxis;

export interface TerritoryTarget {
  resolution: HexResolutionMiles;
  coord: AxialCoord;
  part: HexPartSelector;
}

export const HEX_SPLIT_AXES: readonly {
  axis: HexSplitAxis;
  label: string;
  shortLabel: string;
  negativeLabel: string;
  positiveLabel: string;
}[] = [
  {
    axis: 'horizontal',
    label: 'Horizontal (N / S)',
    shortLabel: 'H (N/S)',
    negativeLabel: 'North (top)',
    positiveLabel: 'South (bottom)',
  },
  {
    axis: 'vertical',
    label: 'Vertical (W / E)',
    shortLabel: 'V (W/E)',
    negativeLabel: 'West (left)',
    positiveLabel: 'East (right)',
  },
  {
    axis: 'diag-ne-sw',
    label: 'Diagonal ╱ (NW / SE)',
    shortLabel: '╱ (NW/SE)',
    negativeLabel: 'NW half',
    positiveLabel: 'SE half',
  },
  {
    axis: 'diag-nw-se',
    label: 'Diagonal ╲ (SW / NE)',
    shortLabel: '╲ (SW/NE)',
    negativeLabel: 'SW half',
    positiveLabel: 'NE half',
  },
] as const;

export function isHexSplitAxis(value: unknown): value is HexSplitAxis {
  return (
    value === 'horizontal' ||
    value === 'vertical' ||
    value === 'diag-ne-sw' ||
    value === 'diag-nw-se'
  );
}

export function isHexHalfSide(value: unknown): value is HexHalfSide {
  return value === 'negative' || value === 'positive';
}

export function oppositeHalfSide(side: HexHalfSide): HexHalfSide {
  return side === 'negative' ? 'positive' : 'negative';
}

export function territoryPieceKey(
  resolution: HexResolutionMiles,
  coord: AxialCoord,
  part: HexPartSelector,
): string {
  const key = hexKey(coord);
  if (part.kind === 'full') {
    return `${resolution}:${key}:full`;
  }
  return `${resolution}:${key}:half:${part.axis}:${part.side}`;
}

export function formatHexPartLabel(part: HexPartSelector): string {
  if (part.kind === 'full') return 'Full hex';
  const meta = HEX_SPLIT_AXES.find((a) => a.axis === part.axis);
  if (!meta) return `Half (${part.axis} ${part.side})`;
  return part.side === 'negative' ? meta.negativeLabel : meta.positiveLabel;
}

export function formatHexPartShortLabel(part: HexPartSelector): string {
  if (part.kind === 'full') return 'Full';
  switch (part.axis) {
    case 'horizontal':
      return part.side === 'negative' ? 'N' : 'S';
    case 'vertical':
      return part.side === 'negative' ? 'W' : 'E';
    case 'diag-ne-sw':
      return part.side === 'negative' ? 'NW' : 'SE';
    case 'diag-nw-se':
      return part.side === 'negative' ? 'SW' : 'NE';
  }
}

/**
 * Given an image-space cursor point and the center of its containing hex,
 * determines which side of the chosen split axis the cursor lies on.
 */
export function resolveHalfSideForPoint(
  point: Point,
  hexCenter: Point,
  axis: HexSplitAxis,
): HexHalfSide {
  const normal = getSplitAxisNormal(axis);
  const dot = (point.x - hexCenter.x) * normal.x + (point.y - hexCenter.y) * normal.y;
  return dot >= 0 ? 'positive' : 'negative';
}

export function resolvePartSelectorForPoint(
  point: Point,
  coord: AxialCoord,
  brushShape: DomainBrushShape,
  activeGridConfig: HexGridConfig,
  calibration: ScaleCalibration,
): HexPartSelector {
  if (brushShape === 'full') {
    return { kind: 'full' };
  }
  const center = hexToImagePoint(coord, activeGridConfig, calibration);
  const side = resolveHalfSideForPoint(point, center, brushShape);
  return { kind: 'half', axis: brushShape, side };
}

// ---------------------------------------------------------------------------
// Exact Geometric Helpers
// ---------------------------------------------------------------------------

/** Geometric area of a regular hex of flat-to-flat distance d miles: (√3 / 2) * d². */
export const SQRT3_OVER_2 = Math.sqrt(3) / 2;
export const SIX_MILE_HEX_AREA_SQ_MI = SQRT3_OVER_2 * 36; // ~31.1769 sq mi

export function getTerritoryPieceSixMileHexUnits(
  resolution: HexResolutionMiles,
  part: HexPartSelector,
): number {
  const resScale = (resolution / 6) * (resolution / 6);
  return part.kind === 'half' ? resScale * 0.5 : resScale;
}

export function getTerritoryPieceAreaSqMi(
  resolution: HexResolutionMiles,
  part: HexPartSelector,
): number {
  return getTerritoryPieceSixMileHexUnits(resolution, part) * SIX_MILE_HEX_AREA_SQ_MI;
}

export function getTerritoryPiecePolygon(
  piece: Pick<DomainTerritoryPiece, 'resolution' | 'q' | 'r' | 'part'>,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): Point[] {
  const cfg = gridConfigForResolution(baseConfig, piece.resolution);
  const coord: AxialCoord = { q: piece.q, r: piece.r };
  const fullVerts = getHexVertices(coord, cfg, calibration);
  if (piece.part.kind === 'full') {
    return fullVerts;
  }
  const center = hexToImagePoint(coord, cfg, calibration);
  return getHexPartPolygon(fullVerts, center, piece.part);
}

/**
 * Tests whether an image-space point lies inside a specific hex (and, if half-hex,
 * on the piece's half-plane side).
 */
export function isPointInTerritoryPiece(
  point: Point,
  piece: Pick<DomainTerritoryPiece, 'resolution' | 'q' | 'r' | 'part'>,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): boolean {
  const cfg = gridConfigForResolution(baseConfig, piece.resolution);
  const hit = imagePointToHex(point, cfg, calibration);
  if (hit.q !== piece.q || hit.r !== piece.r) {
    return false;
  }
  if (piece.part.kind === 'full') {
    return true;
  }
  const center = hexToImagePoint({ q: piece.q, r: piece.r }, cfg, calibration);
  const normal = getSplitAxisNormal(piece.part.axis);
  const sign = piece.part.side === 'positive' ? 1 : -1;
  const dot = (point.x - center.x) * normal.x * sign + (point.y - center.y) * normal.y * sign;
  return dot >= -1e-9;
}

// ---------------------------------------------------------------------------
// Territory Assignment & Conflict Resolution (Zero Same-Resolution Overlap)
// ---------------------------------------------------------------------------

function normalizeCoordZero(coord: AxialCoord): AxialCoord {
  return {
    q: coord.q === 0 ? 0 : coord.q,
    r: coord.r === 0 ? 0 : coord.r,
  };
}

function territoryCellKey(resolution: HexResolutionMiles, coord: AxialCoord): string {
  const q = coord.q === 0 ? 0 : coord.q;
  const r = coord.r === 0 ? 0 : coord.r;
  return `${resolution}:${q},${r}`;
}

function makeTerritoryPiece(
  domainId: string,
  resolution: HexResolutionMiles,
  coord: AxialCoord,
  part: HexPartSelector,
): DomainTerritoryPiece {
  const normalized = normalizeCoordZero(coord);
  return {
    id: territoryPieceKey(resolution, normalized, part),
    domainId,
    resolution,
    q: normalized.q,
    r: normalized.r,
    part,
  };
}

function applyTerritoryTargetToCell(
  onCell: readonly DomainTerritoryPiece[],
  domainId: string,
  resolution: HexResolutionMiles,
  coord: AxialCoord,
  part: HexPartSelector,
  options?: { splitOwnFull?: boolean },
): DomainTerritoryPiece[] {
  if (part.kind === 'full') {
    return [makeTerritoryPiece(domainId, resolution, coord, { kind: 'full' })];
  }

  // Half-hex target
  const { axis, side } = part;
  const oppSide = oppositeHalfSide(side);
  const fullExisting = onCell.find((p) => p.part.kind === 'full');

  if (fullExisting) {
    if (fullExisting.domainId === domainId && !options?.splitOwnFull) {
      // Already owns the entire hex — preserve full ownership during painting
      return [fullExisting];
    }
    // Split existing full hex: previous owner keeps complementary half (or drops it if splitOwnFull)
    const next: DomainTerritoryPiece[] = [];
    if (fullExisting.domainId !== domainId) {
      next.push(
        makeTerritoryPiece(fullExisting.domainId, resolution, coord, {
          kind: 'half',
          axis,
          side: oppSide,
        }),
      );
    }
    next.push(makeTerritoryPiece(domainId, resolution, coord, part));
    return next;
  }

  const sameAxisHalves = onCell.filter(
    (p) => p.part.kind === 'half' && p.part.axis === axis,
  );

  if (sameAxisHalves.length > 0 && sameAxisHalves.length === onCell.length) {
    const otherHalf = sameAxisHalves.find(
      (p) => p.part.kind === 'half' && p.part.side === oppSide,
    );
    if (otherHalf && otherHalf.domainId === domainId) {
      // Coalesce both complementary halves owned by the same domain into one full hex
      return [makeTerritoryPiece(domainId, resolution, coord, { kind: 'full' })];
    }
    const next: DomainTerritoryPiece[] = [];
    if (otherHalf) {
      next.push(otherHalf);
    }
    next.push(makeTerritoryPiece(domainId, resolution, coord, part));
    return next;
  }

  // Either empty cell or conflicting split axis: set clean half-hex piece
  return [makeTerritoryPiece(domainId, resolution, coord, part)];
}

function indexTerritoriesByCell(
  pieces: readonly DomainTerritoryPiece[],
): Map<string, DomainTerritoryPiece[]> {
  const byCell = new Map<string, DomainTerritoryPiece[]>();
  for (const piece of pieces) {
    const key = territoryCellKey(piece.resolution, piece);
    const bucket = byCell.get(key);
    if (bucket) {
      bucket.push(piece);
    } else {
      byCell.set(key, [piece]);
    }
  }
  return byCell;
}

function flattenTerritoryIndex(
  byCell: ReadonlyMap<string, DomainTerritoryPiece[]>,
): DomainTerritoryPiece[] {
  const result: DomainTerritoryPiece[] = [];
  for (const bucket of byCell.values()) {
    for (const piece of bucket) {
      result.push(piece);
    }
  }
  return result;
}

export interface TerritoryAssignmentEntry {
  domainId: string;
  resolution: HexResolutionMiles;
  coord: AxialCoord;
  part: HexPartSelector;
}

/**
 * Normalizes a sequence of territory assignments in O(N) time by indexing pieces
 * by `(resolution, q, r)` while preserving the exact same split, coalesce, and
 * non-overlap invariants as sequential `assignTerritoryPieces` calls.
 */
export function normalizeTerritoryPieces(
  entries: readonly TerritoryAssignmentEntry[],
): DomainTerritoryPiece[] {
  if (entries.length === 0) return [];

  const byCell = new Map<string, DomainTerritoryPiece[]>();
  for (const entry of entries) {
    const coord = normalizeCoordZero(entry.coord);
    const key = territoryCellKey(entry.resolution, coord);
    const onCell = byCell.get(key) ?? [];
    byCell.set(
      key,
      applyTerritoryTargetToCell(onCell, entry.domainId, entry.resolution, coord, entry.part),
    );
  }
  return flattenTerritoryIndex(byCell);
}

/**
 * Assigns one or more full-hex or half-hex territory targets to `domainId`.
 * Guarantees zero overlap among same-resolution territory pieces:
 * - Full target replaces any existing full or half pieces on that hex.
 * - Half target on another domain's full hex automatically splits the full hex so the
 *   previous owner retains the complementary half.
 * - Half target when `domainId` already owns the complementary half on the same axis
 *   automatically coalesces both halves into a single full hex piece.
 * - Half target on a different-axis split replaces the conflicting pieces on that hex.
 */
export function assignTerritoryPieces(
  existing: readonly DomainTerritoryPiece[],
  domainId: string,
  targets: readonly TerritoryTarget[],
  options?: { splitOwnFull?: boolean },
): DomainTerritoryPiece[] {
  if (targets.length === 0) return existing.slice();

  const byCell = indexTerritoriesByCell(existing);

  for (const target of targets) {
    const coord = normalizeCoordZero(target.coord);
    const key = territoryCellKey(target.resolution, coord);
    const onCell = byCell.get(key) ?? [];
    byCell.set(
      key,
      applyTerritoryTargetToCell(onCell, domainId, target.resolution, coord, target.part, options),
    );
  }

  return flattenTerritoryIndex(byCell);
}

/**
 * Unassigns full or half-hex territory targets.
 * - Erasing a half-hex from a full hex leaves the complementary half intact.
 * - If `filterDomainId` is provided, only pieces belonging to that domain are affected.
 */
export function unassignTerritoryPieces(
  existing: readonly DomainTerritoryPiece[],
  targets: readonly TerritoryTarget[],
  filterDomainId?: string,
): DomainTerritoryPiece[] {
  if (targets.length === 0) return existing.slice();

  const byCell = indexTerritoriesByCell(existing);

  for (const target of targets) {
    const coord = normalizeCoordZero(target.coord);
    const key = territoryCellKey(target.resolution, coord);
    const onCell = byCell.get(key);
    if (!onCell || onCell.length === 0) continue;

    const next: DomainTerritoryPiece[] = [];
    for (const piece of onCell) {
      if (filterDomainId && piece.domainId !== filterDomainId) {
        next.push(piece);
        continue;
      }

      if (target.part.kind === 'full') {
        // Remove entire piece
        continue;
      }

      const { axis, side } = target.part;
      if (piece.part.kind === 'full') {
        // Carve out the erased half, keeping the complementary half
        next.push(
          makeTerritoryPiece(piece.domainId, piece.resolution, coord, {
            kind: 'half',
            axis,
            side: oppositeHalfSide(side),
          }),
        );
      } else if (piece.part.axis === axis && piece.part.side === side) {
        // Remove exact matching half
        continue;
      } else {
        // Different split axis or opposite side on same axis — keep untouched
        next.push(piece);
      }
    }

    if (next.length > 0) {
      byCell.set(key, next);
    } else {
      byCell.delete(key);
    }
  }

  return flattenTerritoryIndex(byCell);
}

/**
 * Removes a domain and cleans up all direct territory pieces, settlement overrides,
 * senator links, vassal links, and mine regalian/surface domain references.
 */
export function removeDomainCascade(
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  settlements: readonly SettlementRecord[],
  domainId: string,
  mines: readonly MineRecord[] = [],
): {
  domains: DomainRecord[];
  territories: DomainTerritoryPiece[];
  settlements: SettlementRecord[];
  mines: MineRecord[];
} {
  return {
    domains: domains
      .filter((d) => d.id !== domainId)
      .map((d) => {
        let next: DomainRecord =
          d.liegeDomainId === domainId
            ? {
                ...d,
                liegeDomainId: null,
                tributeMode: undefined,
                customTributeGp: undefined,
                tributeNotes: undefined,
                tributeNeedsRenegotiation: undefined,
              }
            : d;
        if (next.senate?.leadingSenators.some((s) => s.domainId === domainId)) {
          next = {
            ...next,
            senate: {
              ...next.senate,
              leadingSenators: next.senate.leadingSenators.map((s) =>
                s.domainId === domainId ? { ...s, domainId: null } : s,
              ),
            },
          };
        }
        return next;
      }),
    territories: territories.filter((p) => p.domainId !== domainId),
    settlements: settlements.map((s) =>
      s.domainIdOverride === domainId ? { ...s, domainIdOverride: null } : s,
    ),
    mines: mines.map((m) => {
      if (m.regalianDomainId !== domainId && m.surfaceOwnerDomainId !== domainId) {
        return m;
      }
      const clearedSurface = m.surfaceOwnerDomainId === domainId;
      return {
        ...m,
        regalianDomainId: m.regalianDomainId === domainId ? null : m.regalianDomainId,
        surfaceOwnerDomainId: clearedSurface ? null : m.surfaceOwnerDomainId,
        surfaceOwnerMode:
          clearedSurface && m.surfaceOwnerMode === 'custom_domain'
            ? 'territorial_lord'
            : m.surfaceOwnerMode,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Point Containment, Multiscale Enclave Accounting & Derived Summaries
// ---------------------------------------------------------------------------

const RESOLUTION_PRIORITY: readonly HexResolutionMiles[] = [1, 3, 6] as const;

/**
 * Computes a deterministic preference score for a matching piece at a point.
 * When a point lies on a half-hex split line (|dot| <= 1e-9), both halves pass
 * `isPointInTerritoryPiece`; preferring the `'positive'` side matches
 * `resolveHalfSideForPoint` (`dot >= 0 => 'positive'`) and stays invariant
 * across live territory mutations and `serializeCampaignDocument` sorting.
 */
function compareMatchingPiecesAtPoint(
  a: DomainTerritoryPiece,
  b: DomainTerritoryPiece,
  point: Point,
  hexCenter: Point,
): number {
  // Full hex takes precedence over a half-hex if both ever appeared defensively
  if (a.part.kind !== b.part.kind) {
    return a.part.kind === 'full' ? -1 : 1;
  }
  if (a.part.kind === 'half' && b.part.kind === 'half') {
    const na = getSplitAxisNormal(a.part.axis);
    const nb = getSplitAxisNormal(b.part.axis);
    const signedA =
      ((point.x - hexCenter.x) * na.x + (point.y - hexCenter.y) * na.y) *
      (a.part.side === 'positive' ? 1 : -1);
    const signedB =
      ((point.x - hexCenter.x) * nb.x + (point.y - hexCenter.y) * nb.y) *
      (b.part.side === 'positive' ? 1 : -1);

    // If one point is strictly deeper inside its half-plane beyond boundary epsilon, it wins
    if (Math.abs(signedA - signedB) > 1e-9) {
      return signedB - signedA;
    }

    // On the split line itself (|dot| <= 1e-9), 'positive' deterministically wins
    // (consistent with resolveHalfSideForPoint).
    if (a.part.side !== b.part.side) {
      return a.part.side === 'positive' ? -1 : 1;
    }
    if (a.part.axis !== b.part.axis) {
      return a.part.axis.localeCompare(b.part.axis);
    }
  }
  return a.id.localeCompare(b.id) || a.domainId.localeCompare(b.domainId);
}

interface TerritorySpatialIndex {
  length: number;
  byResCell: Record<HexResolutionMiles, Map<string, DomainTerritoryPiece[]>>;
  byRes: Record<HexResolutionMiles, DomainTerritoryPiece[]>;
}

const territorySpatialIndexCache = new WeakMap<
  readonly DomainTerritoryPiece[],
  TerritorySpatialIndex
>();

function getTerritorySpatialIndex(
  territories: readonly DomainTerritoryPiece[],
): TerritorySpatialIndex {
  const cached = territorySpatialIndexCache.get(territories);
  if (cached && cached.length === territories.length) {
    return cached;
  }
  const byResCell: Record<HexResolutionMiles, Map<string, DomainTerritoryPiece[]>> = {
    6: new Map(),
    3: new Map(),
    1: new Map(),
  };
  const byRes: Record<HexResolutionMiles, DomainTerritoryPiece[]> = {
    6: [],
    3: [],
    1: [],
  };
  for (const piece of territories) {
    byRes[piece.resolution].push(piece);
    const cellKey = hexKey({ q: piece.q, r: piece.r });
    const map = byResCell[piece.resolution];
    const bucket = map.get(cellKey);
    if (bucket) {
      bucket.push(piece);
    } else {
      map.set(cellKey, [piece]);
    }
  }
  const next: TerritorySpatialIndex = {
    length: territories.length,
    byResCell,
    byRes,
  };
  territorySpatialIndexCache.set(territories, next);
  return next;
}

function isPointInMatchedCellPiece(
  point: Point,
  piece: DomainTerritoryPiece,
  hexCenter: Point,
): boolean {
  if (piece.part.kind === 'full') return true;
  const n = getSplitAxisNormal(piece.part.axis);
  const dot = (point.x - hexCenter.x) * n.x + (point.y - hexCenter.y) * n.y;
  const eps = 1e-6;
  return piece.part.side === 'positive' ? dot >= -eps : dot <= eps;
}

/**
 * Finds the direct owning domain at a canonical image-pixel point, checking
 * finest resolution first (1-mi overrides 3-mi, which overrides 6-mi).
 * On a half-hex split line where both halves match, applies an explicit
 * array-order-independent tie-break (`positive` side wins, matching
 * `resolveHalfSideForPoint`).
 */
export function findDirectDomainAtPoint(
  point: Point,
  territories: readonly DomainTerritoryPiece[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): { domainId: string; piece: DomainTerritoryPiece } | null {
  if (territories.length === 0) return null;
  const index = getTerritorySpatialIndex(territories);

  for (const res of RESOLUTION_PRIORITY) {
    const cellMap = index.byResCell[res];
    if (cellMap.size === 0) continue;
    const cfg = gridConfigForResolution(baseConfig, res);
    const coord = imagePointToHex(point, cfg, calibration);
    const bucket = cellMap.get(hexKey(coord));
    if (!bucket || bucket.length === 0) continue;

    let best: DomainTerritoryPiece | null = null;
    let hexCenter: Point | null = null;
    for (const piece of bucket) {
      if (piece.part.kind === 'half') {
        if (!hexCenter) {
          hexCenter = hexToImagePoint(coord, cfg, calibration);
        }
        if (!isPointInMatchedCellPiece(point, piece, hexCenter)) continue;
      }
      if (!best) {
        best = piece;
      } else {
        if (!hexCenter) {
          hexCenter = hexToImagePoint(coord, cfg, calibration);
        }
        if (compareMatchingPiecesAtPoint(piece, best, point, hexCenter) < 0) {
          best = piece;
        }
      }
    }
    if (best) {
      return { domainId: best.domainId, piece: best };
    }
  }
  return null;
}

export function getSettlementDirectDomain(
  settlement: Pick<SettlementRecord, 'x' | 'y' | 'domainIdOverride'>,
  territories: readonly DomainTerritoryPiece[],
  validDomainIds: ReadonlySet<string>,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): { domainId: string | null; isOverride: boolean } {
  if (settlement.domainIdOverride && validDomainIds.has(settlement.domainIdOverride)) {
    return { domainId: settlement.domainIdOverride, isOverride: true };
  }
  const hit = findDirectDomainAtPoint(
    { x: settlement.x, y: settlement.y },
    territories,
    baseConfig,
    calibration,
  );
  if (hit && validDomainIds.has(hit.domainId)) {
    return { domainId: hit.domainId, isOverride: false };
  }
  return { domainId: null, isOverride: false };
}

export interface HexOwnershipInfo {
  /** Direct pieces stored at `activeResolution` on this exact hex. */
  directPieces: DomainTerritoryPiece[];
  /** Any pieces at OTHER resolutions whose polygon overlaps this hex. */
  crossResolutionOverlaps: Array<{
    piece: DomainTerritoryPiece;
    fractionOfHex: number;
  }>;
}

export function inspectHexOwnership(
  coord: AxialCoord,
  activeResolution: HexResolutionMiles,
  territories: readonly DomainTerritoryPiece[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): HexOwnershipInfo {
  const q = coord.q === 0 ? 0 : coord.q;
  const r = coord.r === 0 ? 0 : coord.r;
  const index = getTerritorySpatialIndex(territories);
  const directPieces = (index.byResCell[activeResolution].get(hexKey({ q, r })) ?? []).slice();

  const crossResolutionOverlaps: Array<{
    piece: DomainTerritoryPiece;
    fractionOfHex: number;
  }> = [];

  const otherResolutions: HexResolutionMiles[] = (
    [6, 3, 1] as const
  ).filter((res) => res !== activeResolution && index.byResCell[res].size > 0);

  if (otherResolutions.length > 0) {
    const activeCfg = gridConfigForResolution(baseConfig, activeResolution);
    const hexPoly = getHexVertices({ q, r }, activeCfg, calibration);
    const hexArea = polygonArea(hexPoly);
    const hexBox = polygonBoundingBox(hexPoly);

    if (hexArea > 0) {
      for (const otherRes of otherResolutions) {
        const overlaps = findIntersectingHexes(
          { q, r },
          activeResolution,
          otherRes,
          baseConfig,
          calibration,
        );
        const otherMap = index.byResCell[otherRes];
        for (const ov of overlaps) {
          const bucket = otherMap.get(ov.key);
          if (!bucket) continue;
          for (const piece of bucket) {
            const piecePoly = getTerritoryPiecePolygon(piece, baseConfig, calibration);
            const pieceBox = polygonBoundingBox(piecePoly);
            if (!boxesOverlap(hexBox, pieceBox)) continue;
            const interArea = polygonIntersectionArea(hexPoly, piecePoly);
            const fraction = interArea / hexArea;
            if (fraction > 1e-5) {
              crossResolutionOverlaps.push({ piece, fractionOfHex: fraction });
            }
          }
        }
      }
    }
  }

  return { directPieces, crossResolutionOverlaps };
}

interface PiecePolygonEntry {
  piece: DomainTerritoryPiece;
  polygon: Point[];
  box: BoundingBox;
  rawAreaPx2: number;
}

export interface EffectivePieceArea {
  piece: DomainTerritoryPiece;
  rawSixMileHexes: number;
  effectiveSixMileHexes: number;
  carvedOutSixMileHexes: number;
  effectiveAreaSqMi: number;
}

/**
 * Computes exact non-overlapping effective area for every territory piece across
 * 6-mi, 3-mi, and 1-mi resolutions. Finer-resolution pieces carve exact geometric
 * area out of overlapping coarser pieces (using exact convex inclusion-exclusion so
 * 1-mi + 3-mi overlaps inside a 6-mi hex never double-subtract), guaranteeing
 * total effective area === exact geometric union area.
 */
export function computeEffectivePieceAreas(
  territories: readonly DomainTerritoryPiece[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): Map<string, EffectivePieceArea> {
  const result = new Map<string, EffectivePieceArea>();
  if (territories.length === 0) return result;

  const sample6Cfg = gridConfigForResolution(baseConfig, 6);
  const sixMileHexAreaPx2 = polygonArea(getHexVertices({ q: 0, r: 0 }, sample6Cfg, calibration));
  if (sixMileHexAreaPx2 <= 0) return result;

  const byRes: Record<HexResolutionMiles, PiecePolygonEntry[]> = { 6: [], 3: [], 1: [] };
  for (const piece of territories) {
    const polygon = getTerritoryPiecePolygon(piece, baseConfig, calibration);
    byRes[piece.resolution].push({
      piece,
      polygon,
      box: polygonBoundingBox(polygon),
      rawAreaPx2: polygonArea(polygon),
    });
  }

  // 1-mile pieces are finest: never carved out
  for (const p1 of byRes[1]) {
    const rawSix = p1.rawAreaPx2 / sixMileHexAreaPx2;
    result.set(p1.piece.id, {
      piece: p1.piece,
      rawSixMileHexes: rawSix,
      effectiveSixMileHexes: rawSix,
      carvedOutSixMileHexes: 0,
      effectiveAreaSqMi: rawSix * SIX_MILE_HEX_AREA_SQ_MI,
    });
  }

  // 3-mile pieces: subtract overlapping 1-mile pieces (which are mutually disjoint)
  for (const p3 of byRes[3]) {
    let carvedPx2 = 0;
    for (const p1 of byRes[1]) {
      if (!boxesOverlap(p3.box, p1.box)) continue;
      carvedPx2 += polygonIntersectionArea(p3.polygon, p1.polygon);
    }
    const effectivePx2 = Math.max(0, p3.rawAreaPx2 - carvedPx2);
    const rawSix = p3.rawAreaPx2 / sixMileHexAreaPx2;
    const effSix = effectivePx2 / sixMileHexAreaPx2;
    result.set(p3.piece.id, {
      piece: p3.piece,
      rawSixMileHexes: rawSix,
      effectiveSixMileHexes: effSix,
      carvedOutSixMileHexes: Math.max(0, rawSix - effSix),
      effectiveAreaSqMi: effSix * SIX_MILE_HEX_AREA_SQ_MI,
    });
  }

  // 6-mile pieces: subtract union of overlapping 3-mile and 1-mile pieces via exact inclusion-exclusion:
  // Area(P6 ∩ (U3 ∪ U1)) = Σ Area(P6 ∩ P3) + Σ Area(P6 ∩ P1) - Σ Area(P6 ∩ P1 ∩ P3)
  for (const p6 of byRes[6]) {
    const overlapping3: PiecePolygonEntry[] = [];
    let carvedPx2 = 0;

    for (const p3 of byRes[3]) {
      if (!boxesOverlap(p6.box, p3.box)) continue;
      const area = polygonIntersectionArea(p6.polygon, p3.polygon);
      if (area > 1e-6) {
        carvedPx2 += area;
        overlapping3.push(p3);
      }
    }

    for (const p1 of byRes[1]) {
      if (!boxesOverlap(p6.box, p1.box)) continue;
      const p6And1 = clipConvexPolygon(p6.polygon, p1.polygon);
      const area61 = polygonArea(p6And1);
      if (area61 <= 1e-6) continue;
      let alreadyCoveredBy3 = 0;
      const box61 = polygonBoundingBox(p6And1);
      for (const p3 of overlapping3) {
        if (!boxesOverlap(box61, p3.box)) continue;
        alreadyCoveredBy3 += polygonIntersectionArea(p6And1, p3.polygon);
      }
      carvedPx2 += Math.max(0, area61 - alreadyCoveredBy3);
    }

    const effectivePx2 = Math.max(0, p6.rawAreaPx2 - carvedPx2);
    const rawSix = p6.rawAreaPx2 / sixMileHexAreaPx2;
    const effSix = effectivePx2 / sixMileHexAreaPx2;
    result.set(p6.piece.id, {
      piece: p6.piece,
      rawSixMileHexes: rawSix,
      effectiveSixMileHexes: effSix,
      carvedOutSixMileHexes: Math.max(0, rawSix - effSix),
      effectiveAreaSqMi: effSix * SIX_MILE_HEX_AREA_SQ_MI,
    });
  }

  return result;
}

export interface DomainSummary {
  domainId: string;
  fullPieceCount: number;
  halfPieceCount: number;
  totalPieceCount: number;
  countsByResolution: Record<HexResolutionMiles, number>;
  effectiveSixMileHexes: number;
  effectiveAreaSqMi: number;
  carvedOutSixMileHexes: number;
  directSettlementIds: string[];
  directUrbanFamilies: number;
  directFeatureCount: number;
  focusPoint: Point | null;
}

export function computeDomainSummaries(
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  settlements: readonly SettlementRecord[],
  features: readonly GeoFeatureRecord[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
  pieceAreas: ReadonlyMap<string, EffectivePieceArea> = computeEffectivePieceAreas(territories, baseConfig, calibration),
): Map<string, DomainSummary> {
  const summaries = new Map<string, DomainSummary>();
  const validDomainIds = new Set<string>();
  const centroidAccum = new Map<string, { wx: number; wy: number; w: number }>();

  for (const domain of domains) {
    validDomainIds.add(domain.id);
    summaries.set(domain.id, {
      domainId: domain.id,
      fullPieceCount: 0,
      halfPieceCount: 0,
      totalPieceCount: 0,
      countsByResolution: { 6: 0, 3: 0, 1: 0 },
      effectiveSixMileHexes: 0,
      effectiveAreaSqMi: 0,
      carvedOutSixMileHexes: 0,
      directSettlementIds: [],
      directUrbanFamilies: 0,
      directFeatureCount: 0,
      focusPoint: null,
    });
    centroidAccum.set(domain.id, { wx: 0, wy: 0, w: 0 });
  }

  for (const piece of territories) {
    const summary = summaries.get(piece.domainId);
    if (!summary) continue;

    summary.totalPieceCount += 1;
    if (piece.part.kind === 'full') {
      summary.fullPieceCount += 1;
    } else {
      summary.halfPieceCount += 1;
    }
    summary.countsByResolution[piece.resolution] += 1;

    const areaInfo = pieceAreas.get(piece.id);
    if (areaInfo) {
      summary.effectiveSixMileHexes += areaInfo.effectiveSixMileHexes;
      summary.effectiveAreaSqMi += areaInfo.effectiveAreaSqMi;
      summary.carvedOutSixMileHexes += areaInfo.carvedOutSixMileHexes;
    }

    const poly = getTerritoryPiecePolygon(piece, baseConfig, calibration);
    if (poly.length >= 3) {
      let cx = 0;
      let cy = 0;
      for (const pt of poly) {
        cx += pt.x;
        cy += pt.y;
      }
      cx /= poly.length;
      cy /= poly.length;
      const weight = Math.max(1e-4, areaInfo?.effectiveSixMileHexes ?? 0.01);
      const acc = centroidAccum.get(piece.domainId)!;
      acc.wx += cx * weight;
      acc.wy += cy * weight;
      acc.w += weight;
    }
  }

  // Attribute direct settlements
  for (const settlement of settlements) {
    const { domainId } = getSettlementDirectDomain(
      settlement,
      territories,
      validDomainIds,
      baseConfig,
      calibration,
    );
    if (!domainId) continue;
    const summary = summaries.get(domainId);
    if (!summary) continue;
    summary.directSettlementIds.push(settlement.id);
    summary.directUrbanFamilies += settlement.urbanFamilies;
  }

  // Attribute direct geographical features
  for (const feature of features) {
    const hit = findDirectDomainAtPoint(
      { x: feature.x, y: feature.y },
      territories,
      baseConfig,
      calibration,
    );
    if (!hit) continue;
    const summary = summaries.get(hit.domainId);
    if (summary) {
      summary.directFeatureCount += 1;
    }
  }

  // Finalize focusPoint (territory centroid, falling back to seat settlement)
  const settlementById = new Map(settlements.map((s) => [s.id, s]));
  for (const domain of domains) {
    const summary = summaries.get(domain.id)!;
    const acc = centroidAccum.get(domain.id)!;
    if (acc.w > 0) {
      summary.focusPoint = { x: acc.wx / acc.w, y: acc.wy / acc.w };
    } else if (domain.seatSettlementId) {
      const seat = settlementById.get(domain.seatSettlementId);
      if (seat) {
        summary.focusPoint = { x: seat.x, y: seat.y };
      }
    }
  }

  return summaries;
}

// ---------------------------------------------------------------------------
// Precomputed Political Overlay & Contiguous Outer Border Geometry
// ---------------------------------------------------------------------------

export interface DomainRenderPolygon {
  piece: DomainTerritoryPiece;
  vertices: Point[];
  /** Precomputed image-pixel bounding box for viewport culling (P-04). */
  bounds: BoundingBox;
}

export interface DomainRenderGeometry {
  domain: DomainRecord;
  /** Polygons grouped in painter order (6-mi -> 3-mi -> 1-mi so enclaves draw cleanly on top). */
  polygons: DomainRenderPolygon[];
  /** Outer political border segments (shared interior edges between adjacent pieces removed). */
  outerEdges: Array<[Point, Point]>;
  /** Aggregate image-pixel bounding box across all polygons for O(1) viewport culling (P-04). */
  bounds: BoundingBox | null;
  labelPoint: Point | null;
}

/**
 * Shared canonical undirected edge key (0.25 px quantization) reused by both
 * `buildDomainRenderGeometry` and `projectPoliticalMapGeometries` (M-15).
 */
export function canonicalEdgeKey(a: Point, b: Point): string {
  const ax = Math.round(a.x * 4);
  const ay = Math.round(a.y * 4);
  const bx = Math.round(b.x * 4);
  const by = Math.round(b.y * 4);
  if (ax < bx || (ax === bx && ay <= by)) {
    return `${ax},${ay}|${bx},${by}`;
  }
  return `${bx},${by}|${ax},${ay}`;
}

/**
 * O(1) cached lookup of direct territory pieces stored at `(resolution, coord)`.
 */
export function getDirectTerritoriesInHex(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  territories: readonly DomainTerritoryPiece[],
): readonly DomainTerritoryPiece[] {
  if (territories.length === 0) return [];
  const index = getTerritorySpatialIndex(territories);
  return index.byResCell[resolution].get(hexKey(coord)) ?? [];
}

const domainMapCache = new WeakMap<
  readonly DomainRecord[],
  { length: number; map: Map<string, DomainRecord> }
>();

/**
 * O(1) WeakMap-cached domain-by-id lookup map to avoid rebuilding `new Map(domains)`
 * per visible hex during canvas overlay rendering (P-01).
 */
export function getDomainMapCached(
  domains: readonly DomainRecord[],
): ReadonlyMap<string, DomainRecord> {
  const cached = domainMapCache.get(domains);
  if (cached && cached.length === domains.length) {
    return cached.map;
  }
  const map = new Map<string, DomainRecord>();
  for (const d of domains) {
    map.set(d.id, d);
  }
  domainMapCache.set(domains, { length: domains.length, map });
  return map;
}

/**
 * Builds precomputed convex polygons and contiguous outer border segments for every
 * domain. Shared interior edges between adjacent full/half pieces of the same domain
 * at the same resolution cancel out so political borders trace cleanly around the
 * domain exterior—including diagonal, horizontal, and vertical half-hex cuts.
 */
export function buildDomainRenderGeometry(
  domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[],
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): DomainRenderGeometry[] {
  const piecesByDomain = new Map<string, DomainTerritoryPiece[]>();
  for (const piece of territories) {
    const list = piecesByDomain.get(piece.domainId);
    if (list) {
      list.push(piece);
    } else {
      piecesByDomain.set(piece.domainId, [piece]);
    }
  }

  const resOrder: Record<HexResolutionMiles, number> = { 6: 0, 3: 1, 1: 2 };
  const result: DomainRenderGeometry[] = [];

  for (const domain of domains) {
    const domainPieces = (piecesByDomain.get(domain.id) ?? []).slice().sort((a, b) => {
      if (a.resolution !== b.resolution) return resOrder[a.resolution] - resOrder[b.resolution];
      if (a.q !== b.q) return a.q - b.q;
      return a.r - b.r;
    });

    const polygons: DomainRenderPolygon[] = [];
    const edgeMapsByRes: Record<
      HexResolutionMiles,
      Map<string, { count: number; edge: [Point, Point] }>
    > = {
      6: new Map(),
      3: new Map(),
      1: new Map(),
    };

    let domainBounds: BoundingBox | null = null;
    let wx = 0;
    let wy = 0;
    let totalWeight = 0;

    for (const piece of domainPieces) {
      const vertices = getTerritoryPiecePolygon(piece, baseConfig, calibration);
      if (vertices.length < 3) continue;
      const polyBounds = polygonBoundingBox(vertices);
      polygons.push({ piece, vertices, bounds: polyBounds });
      if (!domainBounds) {
        domainBounds = { ...polyBounds };
      } else {
        if (polyBounds.minX < domainBounds.minX) domainBounds.minX = polyBounds.minX;
        if (polyBounds.minY < domainBounds.minY) domainBounds.minY = polyBounds.minY;
        if (polyBounds.maxX > domainBounds.maxX) domainBounds.maxX = polyBounds.maxX;
        if (polyBounds.maxY > domainBounds.maxY) domainBounds.maxY = polyBounds.maxY;
      }

      const area = polygonArea(vertices);
      let cx = 0;
      let cy = 0;
      for (const pt of vertices) {
        cx += pt.x;
        cy += pt.y;
      }
      cx /= vertices.length;
      cy /= vertices.length;
      wx += cx * area;
      wy += cy * area;
      totalWeight += area;

      const edgeMap = edgeMapsByRes[piece.resolution];
      for (let i = 0; i < vertices.length; i++) {
        const a = vertices[i]!;
        const b = vertices[(i + 1) % vertices.length]!;
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.25) continue;
        const key = canonicalEdgeKey(a, b);
        const existingEdge = edgeMap.get(key);
        if (existingEdge) {
          existingEdge.count += 1;
        } else {
          edgeMap.set(key, { count: 1, edge: [a, b] });
        }
      }
    }

    const outerEdges: Array<[Point, Point]> = [];
    for (const res of [6, 3, 1] as const) {
      for (const entry of edgeMapsByRes[res].values()) {
        // Interior shared edges appear twice (once per adjacent piece); outer borders appear once.
        if (entry.count === 1) {
          outerEdges.push(entry.edge);
        }
      }
    }

    result.push({
      domain,
      polygons,
      outerEdges,
      bounds: domainBounds,
      labelPoint: totalWeight > 0 ? { x: wx / totalWeight, y: wy / totalWeight } : null,
    });
  }

  return result;
}

function sanitizeNonNegNumber(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, raw) : fallback;
}

export function sanitizeDomainMonopolies(raw: unknown): DomainMonopolyRecord[] {
  if (!Array.isArray(raw)) return [];
  const result: DomainMonopolyRecord[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawId = typeof obj.id === 'string' && obj.id.trim().length > 0 ? obj.id.trim() : '';
    let id = rawId || `monop-${i + 1}`;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${rawId || `monop-${i + 1}`}-${suffix}`;
      suffix++;
    }
    seenIds.add(id);

    const tier: DomainMonopolyTier = isDomainMonopolyTier(obj.tier) ? obj.tier : 'common';
    const fallbackRate = DOMAIN_MONOPOLY_TIER_BY_ID[tier].defaultRateGp;
    const ratePerFamilyGp = sanitizeNonNegNumber(obj.ratePerFamilyGp, fallbackRate);
    const scope = isDomainMonopolyScope(obj.scope) ? obj.scope : 'personal_domain';
    const includeFreeCities = obj.includeFreeCities === true;
    const name = typeof obj.name === 'string' ? obj.name : '';
    const notes = typeof obj.notes === 'string' ? obj.notes : '';

    result.push({
      id,
      name,
      tier,
      ratePerFamilyGp,
      scope,
      includeFreeCities,
      notes,
    });
  }
  return result;
}

export function sanitizeDomainFiscalSettings(raw: unknown): DomainFiscalSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return createDefaultDomainFiscalSettings();
  }
  const obj = raw as Record<string, unknown>;
  const d = DEFAULT_DOMAIN_FISCAL_SETTINGS;
  const monopolies = sanitizeDomainMonopolies(obj.monopolies);
  return {
    ruralTaxRateGp: sanitizeNonNegNumber(obj.ruralTaxRateGp, d.ruralTaxRateGp),
    defaultUrbanTaxRateGp: sanitizeNonNegNumber(
      obj.defaultUrbanTaxRateGp,
      d.defaultUrbanTaxRateGp,
    ),
    liturgyRateGp: sanitizeNonNegNumber(obj.liturgyRateGp, d.liturgyRateGp),
    titheRateGp: sanitizeNonNegNumber(obj.titheRateGp, d.titheRateGp),
    upkeepRateGp: sanitizeNonNegNumber(obj.upkeepRateGp, d.upkeepRateGp),
    garrisonRateGp: sanitizeNonNegNumber(obj.garrisonRateGp, d.garrisonRateGp),
    strongholdValueGp: sanitizeNonNegNumber(obj.strongholdValueGp, d.strongholdValueGp),
    ...(obj.assumeMinimumStrongholdBuilt === true
      ? { assumeMinimumStrongholdBuilt: true }
      : {}),
    manualTributeReceivedGp: sanitizeNonNegNumber(
      obj.manualTributeReceivedGp,
      d.manualTributeReceivedGp,
    ),
    manualTributePaidGp: sanitizeNonNegNumber(obj.manualTributePaidGp, d.manualTributePaidGp),
    manualMiningRevenueGp: sanitizeNonNegNumber(
      obj.manualMiningRevenueGp,
      d.manualMiningRevenueGp,
    ),
    ...(monopolies.length > 0 ? { monopolies } : {}),
  };
}

export function getEffectiveDomainType(
  domain: Pick<DomainRecord, 'domainType' | 'isDwarvenDomain'>,
): DomainType {
  if (isDomainType(domain.domainType)) {
    return domain.domainType;
  }
  if (domain.isDwarvenDomain === true) {
    return 'dwarven';
  }
  return 'regular';
}

/** A clanhold is Outlands even if its stored tag has not been corrected yet (RR p. 353). */
export function getEffectiveDomainClassification(
  domain: Pick<DomainRecord, 'classification' | 'domainType' | 'isDwarvenDomain'>,
): DomainClassification {
  return getEffectiveDomainType(domain) === 'barbarian' ? 'outlands' : domain.classification;
}

export function sanitizeDomainSenateConfig(
  raw: unknown,
  fallbackDomainName = '',
): DomainSenateConfig | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const name =
    typeof obj.name === 'string' && obj.name.trim().length > 0
      ? obj.name.trim()
      : fallbackDomainName
        ? `Senate of ${fallbackDomainName}`
        : 'Realm Senate';
  const totalSeats =
    typeof obj.totalSeats === 'number' && Number.isFinite(obj.totalSeats)
      ? Math.max(1, Math.min(20000, Math.round(obj.totalSeats)))
      : 15;
  const inDispute = obj.inDispute === true;
  const establishedYear =
    typeof obj.establishedYear === 'number' && Number.isFinite(obj.establishedYear)
      ? Math.round(obj.establishedYear)
      : null;
  const requirementsOfOffice =
    typeof obj.requirementsOfOffice === 'string' ? obj.requirementsOfOffice.trim() : '';
  const notes = typeof obj.notes === 'string' ? obj.notes : '';

  const factions: SenateFactionRecord[] = [];
  const seenFactionIds = new Set<string>();
  if (Array.isArray(obj.factions)) {
    for (let i = 0; i < obj.factions.length; i++) {
      const f = obj.factions[i];
      if (typeof f !== 'object' || f === null) continue;
      const fo = f as Record<string, unknown>;
      const fId =
        typeof fo.id === 'string' && fo.id.trim().length > 0
          ? fo.id.trim()
          : `fac-${i + 1}`;
      if (seenFactionIds.has(fId)) continue;
      seenFactionIds.add(fId);
      factions.push({
        id: fId,
        name:
          typeof fo.name === 'string' && fo.name.trim().length > 0
            ? fo.name.trim()
            : `Faction ${factions.length + 1}`,
        alignment: isCharacterAlignment(fo.alignment) ? fo.alignment : 'lawful',
        agenda: typeof fo.agenda === 'string' ? fo.agenda.trim() : '',
        color:
          typeof fo.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(fo.color.trim())
            ? fo.color.trim()
            : (DOMAIN_COLOR_PALETTE[factions.length % DOMAIN_COLOR_PALETTE.length] ?? '#c9a66b'),
      });
    }
  }

  const leadingSenators: SenateSenatorRecord[] = [];
  const seenSenatorIds = new Set<string>();
  if (Array.isArray(obj.leadingSenators)) {
    for (let i = 0; i < obj.leadingSenators.length; i++) {
      const s = obj.leadingSenators[i];
      if (typeof s !== 'object' || s === null) continue;
      const so = s as Record<string, unknown>;
      const sId =
        typeof so.id === 'string' && so.id.trim().length > 0
          ? so.id.trim()
          : `sen-${i + 1}`;
      if (seenSenatorIds.has(sId)) continue;
      seenSenatorIds.add(sId);
      const rulerId =
        typeof so.rulerId === 'string' && so.rulerId.trim().length > 0
          ? so.rulerId.trim()
          : null;
      const domainId =
        typeof so.domainId === 'string' && so.domainId.trim().length > 0
          ? so.domainId.trim()
          : null;
      const rawFactionId =
        typeof so.factionId === 'string' && so.factionId.trim().length > 0
          ? so.factionId.trim()
          : null;
      const factionId = rawFactionId && seenFactionIds.has(rawFactionId) ? rawFactionId : null;
      const influenceVotes =
        typeof so.influenceVotes === 'number' && Number.isFinite(so.influenceVotes)
          ? Math.max(1, Math.min(20000, Math.round(so.influenceVotes)))
          : 1;
      leadingSenators.push({
        id: sId,
        name:
          typeof so.name === 'string' && so.name.trim().length > 0
            ? so.name.trim()
            : `Senator ${leadingSenators.length + 1}`,
        ...(rulerId ? { rulerId } : {}),
        ...(domainId ? { domainId } : {}),
        ...(factionId ? { factionId } : {}),
        influenceVotes,
        ...(so.isOfficeholder === true ? { isOfficeholder: true } : {}),
        policyObjectives:
          typeof so.policyObjectives === 'string' ? so.policyObjectives.trim() : '',
        notes: typeof so.notes === 'string' ? so.notes : '',
      });
    }
  }

  const hasContent =
    enabled ||
    inDispute ||
    establishedYear !== null ||
    requirementsOfOffice.length > 0 ||
    notes.trim().length > 0 ||
    factions.length > 0 ||
    leadingSenators.length > 0;
  if (!hasContent) {
    return null;
  }

  return {
    enabled,
    name,
    totalSeats,
    inDispute,
    ...(establishedYear !== null ? { establishedYear } : {}),
    requirementsOfOffice,
    factions,
    leadingSenators,
    notes,
  };
}

export function sanitizeDomainRecord(
  raw: Partial<DomainRecord> & { id: string },
  fallbackColor: string,
): DomainRecord {
  const cleanId = raw.id.trim();
  const cleanName =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim()
      : 'Unnamed Domain';
  const domainType: DomainType = isDomainType(raw.domainType)
    ? raw.domainType
    : raw.isDwarvenDomain === true
      ? 'dwarven'
      : 'regular';
  const isDwarvenDomain = domainType === 'dwarven';
  const dwarvenVault = isDwarvenDomain ? sanitizeDwarvenVaultConfig(raw.dwarvenVault) : undefined;
  const hasNonElvenGarrison = domainType === 'elven' && raw.hasNonElvenGarrison === true;
  const transitionalStartedYear =
    typeof raw.transitionalStartedYear === 'number' &&
    Number.isFinite(raw.transitionalStartedYear)
      ? Math.round(raw.transitionalStartedYear)
      : null;
  const senate = sanitizeDomainSenateConfig(raw.senate, cleanName);
  const rulerId =
    typeof raw.rulerId === 'string' && raw.rulerId.trim().length > 0 ? raw.rulerId.trim() : null;
  const rawLiegeId =
    typeof raw.liegeDomainId === 'string' && raw.liegeDomainId.trim().length > 0
      ? raw.liegeDomainId.trim()
      : null;
  const liegeDomainId = rawLiegeId && rawLiegeId !== cleanId ? rawLiegeId : null;
  const vassalageRelationship = isVassalageRelationship(raw.vassalageRelationship)
    ? raw.vassalageRelationship
    : 'henchman';
  const tributeMode = isTributeMode(raw.tributeMode) ? raw.tributeMode : 'rr_formula';
  const customTributeGp = sanitizeNonNegNumber(raw.customTributeGp, 0);
  // A dormant fixed amount can be restored after using the formula, even when it is zero.
  const hasCustomTribute = tributeMode === 'custom_gp' || raw.customTributeGp === 0 || customTributeGp > 0;
  const tributeNotes = typeof raw.tributeNotes === 'string' ? raw.tributeNotes.trim() : '';
  const tributeNeedsRenegotiation = Boolean(liegeDomainId) && raw.tributeNeedsRenegotiation === true;
  const holdsCeremonialOffice = raw.holdsCeremonialOffice === true;
  const domainAlignment = isCharacterAlignment(raw.domainAlignment)
    ? raw.domainAlignment
    : 'lawful';
  const titleTierOverride = isNobleTitleTier(raw.titleTierOverride)
    ? raw.titleTierOverride
    : null;
  const currentMoraleScore =
    typeof raw.currentMoraleScore === 'number' && Number.isFinite(raw.currentMoraleScore)
      ? Math.max(-4, Math.min(4, Math.round(raw.currentMoraleScore)))
      : null;

  return {
    id: cleanId,
    name: cleanName,
    kind: isDomainKind(raw.kind) ? raw.kind : 'barony',
    customKindLabel:
      typeof raw.customKindLabel === 'string' ? raw.customKindLabel.trim() : '',
    classification: isDomainClassification(raw.classification)
      ? raw.classification
      : 'civilized',
    color:
      typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color.trim())
        ? raw.color.trim()
        : fallbackColor,
    seatSettlementId:
      typeof raw.seatSettlementId === 'string' && raw.seatSettlementId.trim().length > 0
        ? raw.seatSettlementId.trim()
        : null,
    ...(domainType !== 'regular' ? { domainType } : {}),
    ...(transitionalStartedYear !== null ? { transitionalStartedYear } : {}),
    ...(senate ? { senate } : {}),
    ...(isDwarvenDomain ? { isDwarvenDomain: true } : {}),
    ...(dwarvenVault ? { dwarvenVault } : {}),
    ...(hasNonElvenGarrison ? { hasNonElvenGarrison: true } : {}),
    ...(rulerId ? { rulerId } : {}),
    ...(liegeDomainId ? { liegeDomainId } : {}),
    ...(vassalageRelationship !== 'henchman' ? { vassalageRelationship } : {}),
    ...(tributeMode !== 'rr_formula' ? { tributeMode } : {}),
    ...(hasCustomTribute ? { customTributeGp } : {}),
    ...(tributeNotes.length > 0 ? { tributeNotes } : {}),
    ...(tributeNeedsRenegotiation ? { tributeNeedsRenegotiation: true } : {}),
    ...(holdsCeremonialOffice ? { holdsCeremonialOffice: true } : {}),
    ...(domainAlignment !== 'lawful' ? { domainAlignment } : {}),
    ...(titleTierOverride ? { titleTierOverride } : {}),
    ...(currentMoraleScore !== null ? { currentMoraleScore } : {}),
    fiscal: sanitizeDomainFiscalSettings(raw.fiscal),
    tags: Array.isArray(raw.tags)
      ? normalizeTags(raw.tags.filter((t): t is string => typeof t === 'string'))
      : [],
    notes: typeof raw.notes === 'string' ? raw.notes : '',
  };
}
