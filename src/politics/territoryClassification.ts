import {
  hexKey,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import type { SettlementRecord } from '../campaign/worldEntities';
import {
  getHexVertices,
  hexToImagePoint,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import {
  gridConfigForResolution,
  resolveOverlayRecordFast,
} from '../geometry/multiscale';
import {
  getHexPartPolygon,
  isPointInConvexPolygon,
  type HexHalfSide,
  type HexSplitAxis,
} from '../geometry/polygonIntersection';
import type { Point } from '../map/viewport';
import type { DomainDemographicSummary } from '../simulation/demographicTypes';
import {
  computeDomainSummaries,
  findDirectDomainAtPoint,
  getEffectiveDomainType,
  getSettlementDirectDomain,
  type DomainClassification,
  type DomainRecord,
  type DomainSummary,
  type DomainTerritoryPiece,
} from './domains';
import type { DomainType } from './politicsTypes';
import type { DomainBaseMoraleBreakdown, FeudalRealmNetwork } from './rulers';

// ---------------------------------------------------------------------------
// ACKS II Territory Classifications (RR pp. 337–340, 353–355; JJ pp. 41–44, 69, 71–73, 209–210)
// ---------------------------------------------------------------------------

export type TerritoryClassification = DomainClassification | 'unsettled';

/** Minimum urban families to qualify as a Large Town / City hub (RR pp. 338, 352). */
export const LARGE_TOWN_MIN_FAMILIES = 625;
/** Minimum urban families for an urban settlement (RR p. 352). */
export const URBAN_SETTLEMENT_MIN_FAMILIES = 75;

/** Standard founding / audit distance thresholds from a Large Town or City (RR p. 338; JJ p. 209). */
export const CIVILIZED_HUB_RADIUS_MILES = 48;
export const BORDERLANDS_HUB_RADIUS_MILES = 72;

/** Transitional / Semi-Barbarian same-realm distance thresholds (RR p. 354). */
export const TRANSITIONAL_CIVILIZED_RADIUS_MILES = 24;
export const TRANSITIONAL_BORDERLANDS_RADIUS_MILES = 48;

/** Sea hex distance thresholds from claimed shoreland (JJ p. 71). */
export const SEA_SAME_CLASS_MAX_MILES = 6;
export const SEA_STEP_DOWN_MAX_MILES = 24;

/** RR p. 340 population & hex advancement thresholds (kept at ACKS II counts per RULES.md §3.4). */
export const ADVANCEMENT_BORDERLANDS_MIN_HEXES = 5;
export const ADVANCEMENT_BORDERLANDS_MIN_FAMILIES = 925;
export const ADVANCEMENT_CIVILIZED_MIN_HEXES = 7;
export const ADVANCEMENT_CIVILIZED_MIN_FAMILIES = 1200;

const DISTANCE_EPSILON_MILES = 1e-4;

export interface TerritoryClassificationMeta {
  id: TerritoryClassification;
  label: string;
  shortLabel: string;
  rank: 0 | 1 | 2 | 3;
  /** Translucent land fill color for the Territory Class map overlay. */
  overlayFill: string;
  /** Translucent coastal/sea fill color for water hexes in the Territory Class overlay. */
  seaOverlayFill: string;
  /** Solid swatch color for legends and badges. */
  swatchColor: string;
  /** JJ p. 42 land traveling encounter table column summary. */
  landEncounterCol: string;
  /** JJ p. 72 sea encounter table column summary. */
  seaEncounterCol: string;
  /** JJ pp. 44 & 72 1d20 monster rarity summary. */
  monsterRarity: string;
  /** JJ p. 41 stationary night encounter frequency. */
  nightRestFreq: string;
}

export const TERRITORY_CLASSIFICATION_CATALOG: readonly TerritoryClassificationMeta[] = [
  {
    id: 'civilized',
    label: 'Civilized',
    shortLabel: 'CIV',
    rank: 3,
    overlayFill: 'rgba(54, 158, 102, 0.36)',
    seaOverlayFill: 'rgba(46, 168, 146, 0.30)',
    swatchColor: '#369e66',
    landEncounterCol: 'Col 2 (Col 1 on road/river)',
    seaEncounterCol: 'Col 2 (Col 1 on trade route)',
    monsterRarity: '1–14 Common · 15–19 Uncommon · 20 Rare',
    nightRestFreq: '1 / 7 nights',
  },
  {
    id: 'borderlands',
    label: 'Borderlands',
    shortLabel: 'BRD',
    rank: 2,
    overlayFill: 'rgba(216, 158, 52, 0.38)',
    seaOverlayFill: 'rgba(194, 168, 72, 0.28)',
    swatchColor: '#d89e34',
    landEncounterCol: 'Col 3 (Col 2 on road/river)',
    seaEncounterCol: 'Col 3 (Col 2 on trade route)',
    monsterRarity: '1–12 Common · 13–18 Uncommon · 19–20 Rare',
    nightRestFreq: '1 / 3 nights',
  },
  {
    id: 'outlands',
    label: 'Outlands',
    shortLabel: 'OUT',
    rank: 1,
    overlayFill: 'rgba(202, 92, 66, 0.38)',
    seaOverlayFill: 'rgba(182, 104, 86, 0.28)',
    swatchColor: '#ca5c42',
    landEncounterCol: 'Col 4 (Col 3 on road/river)',
    seaEncounterCol: 'Col 4 (Col 3 on trade route)',
    monsterRarity: '1–10 Common · 11–15 Uncommon · 16–19 Rare · 20 Very Rare',
    nightRestFreq: '1 / 12 hours',
  },
  {
    id: 'unsettled',
    label: 'Unsettled',
    shortLabel: 'UNS',
    rank: 0,
    overlayFill: 'rgba(84, 98, 118, 0.22)',
    seaOverlayFill: 'rgba(58, 84, 118, 0.16)',
    swatchColor: '#546276',
    landEncounterCol: 'Col 5 (Col 4 on road/river)',
    seaEncounterCol: 'Col 5 (Col 4 on trade route)',
    monsterRarity: '1–8 Common · 9–14 Uncommon · 15–18 Rare · 19–20 Very Rare',
    nightRestFreq: '1 / 12 hours (day & night)',
  },
] as const;

export const TERRITORY_CLASSIFICATION_BY_ID: Record<
  TerritoryClassification,
  TerritoryClassificationMeta
> = Object.fromEntries(
  TERRITORY_CLASSIFICATION_CATALOG.map((item) => [item.id, item]),
) as Record<TerritoryClassification, TerritoryClassificationMeta>;

export function getEffectiveDomainClassification(
  domain: Pick<DomainRecord, 'classification' | 'domainType' | 'isDwarvenDomain'>,
): DomainClassification {
  return getEffectiveDomainType(domain) === 'barbarian' ? 'outlands' : domain.classification;
}

export function stepDownTerritoryClassification(
  cls: TerritoryClassification,
): TerritoryClassification {
  switch (cls) {
    case 'civilized':
      return 'borderlands';
    case 'borderlands':
      return 'outlands';
    case 'outlands':
    case 'unsettled':
      return 'unsettled';
  }
}

export function higherDomainClassification(
  a: DomainClassification,
  b: DomainClassification,
): DomainClassification {
  return TERRITORY_CLASSIFICATION_BY_ID[a].rank >= TERRITORY_CLASSIFICATION_BY_ID[b].rank
    ? a
    : b;
}

export function higherTerritoryClassification(
  a: TerritoryClassification,
  b: TerritoryClassification,
): TerritoryClassification {
  return TERRITORY_CLASSIFICATION_BY_ID[a].rank >= TERRITORY_CLASSIFICATION_BY_ID[b].rank
    ? a
    : b;
}

// ---------------------------------------------------------------------------
// Exact Image-Space Polygon & Distance Helpers
// ---------------------------------------------------------------------------

function distancePointToSegmentPx(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

export function distancePointToConvexPolygonPx(point: Point, polygon: readonly Point[]): number {
  if (polygon.length === 0) return Number.POSITIVE_INFINITY;
  if (polygon.length === 1) {
    return Math.hypot(point.x - polygon[0]!.x, point.y - polygon[0]!.y);
  }
  if (isPointInConvexPolygon(point, polygon)) {
    return 0;
  }
  let minDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const d = distancePointToSegmentPx(point, a, b);
    if (d < minDist) {
      minDist = d;
    }
  }
  return minDist;
}

function polygonCentroid(polygon: readonly Point[]): Point {
  if (polygon.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const pt of polygon) {
    sx += pt.x;
    sy += pt.y;
  }
  return { x: sx / polygon.length, y: sy / polygon.length };
}

function getPiecePolygonAndCentroid(
  piece: DomainTerritoryPiece,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): { polygon: Point[]; centroid: Point } {
  const cfg = gridConfigForResolution(baseConfig, piece.resolution);
  const coord: AxialCoord = { q: piece.q, r: piece.r };
  const center = hexToImagePoint(coord, cfg, calibration);
  const fullVerts = getHexVertices(coord, cfg, calibration);
  if (piece.part.kind === 'full') {
    return { polygon: fullVerts, centroid: center };
  }
  const poly = getHexPartPolygon(fullVerts, center, piece.part);
  if (poly.length < 3) {
    return { polygon: fullVerts, centroid: center };
  }
  return { polygon: poly, centroid: polygonCentroid(poly) };
}

function distanceMiles(a: Point, b: Point, pixelsPerMile: number): number {
  if (pixelsPerMile <= 0) return Number.POSITIVE_INFINITY;
  return Math.hypot(a.x - b.x, a.y - b.y) / pixelsPerMile;
}

// ---------------------------------------------------------------------------
// Domain Classification Verification & Fix Engine
// ---------------------------------------------------------------------------

export interface TerritoryAuditOptions {
  /**
   * When true, also credits RR p. 340 population/hex advancement criteria
   * (≥5 hexes & ≥925 fam + morale ≥ +1 -> Borderlands; ≥7 hexes & ≥1,200 fam + morale ≥ +1 -> Civilized;
   * or owned urban settlement ≥75 fam within 72/48 mi of a distinct same-realm Large Town/City).
   * Defaults to false (strict RR pp. 338, 353–354 distance & special-domain verification).
   */
  includePopulationAdvancement?: boolean;
}

export type DomainAuditStatus = 'ok' | 'mismatch' | 'unverifiable_no_territory';

export interface DomainClassificationAuditEntry {
  domainId: string;
  domainName: string;
  domainType: DomainType;
  currentClassification: DomainClassification;
  expectedClassification: DomainClassification;
  status: DomainAuditStatus;
  isCorrect: boolean;
  pieceCount: number;
  /** Farthest territory piece's nearest-hub distance in miles (null if no pieces or no qualifying hubs). */
  maxPieceDistanceToHubMiles: number | null;
  /** Qualifying hub associated with the limiting (farthest) piece, if any. */
  limitingHubName: string | null;
  /** Human-readable explanation of why this classification is expected. */
  reason: string;
}

export interface DomainClassificationFix {
  domainId: string;
  domainName: string;
  from: DomainClassification;
  to: DomainClassification;
  reason: string;
}

export interface TerritoryClassificationAuditReport {
  includePopulationAdvancement: boolean;
  totalDomains: number;
  checkedDomains: number;
  validCount: number;
  mismatchCount: number;
  unverifiableCount: number;
  qualifyingHubCount: number;
  entries: DomainClassificationAuditEntry[];
  fixes: DomainClassificationFix[];
  mismatchedDomainIds: ReadonlySet<string>;
}

interface QualifyingHub {
  id: string;
  name: string;
  x: number;
  y: number;
  urbanFamilies: number;
  directDomainId: string | null;
  sovereignDomainId: string | null;
}

export function auditTerritoryClassifications(params: {
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  realmNetwork?: FeudalRealmNetwork;
  domainSummaries?: ReadonlyMap<string, DomainSummary>;
  domainDemographics?: ReadonlyMap<string, DomainDemographicSummary>;
  domainBaseMorale?: ReadonlyMap<string, DomainBaseMoraleBreakdown>;
  options?: TerritoryAuditOptions;
}): TerritoryClassificationAuditReport {
  const {
    domains,
    territories,
    settlements,
    hexGridConfig,
    calibration,
    realmNetwork,
    domainSummaries,
    domainDemographics,
    domainBaseMorale,
    options,
  } = params;
  const includeAdvancement = options?.includePopulationAdvancement === true;
  const ppm = calibration.pixelsPerMile;
  const validDomainIds = new Set(domains.map((d) => d.id));
  const resolvedSummaries = includeAdvancement
    ? domainSummaries ??
      computeDomainSummaries(domains, territories, settlements, [], hexGridConfig, calibration)
    : undefined;

  const sovereignOf = (domainId: string | null): string | null => {
    if (!domainId) return null;
    return realmNetwork?.byDomainId.get(domainId)?.sovereignDomainId ?? domainId;
  };

  // 1. Index territory piece centroids per domain
  const pieceCentroidsByDomain = new Map<string, Point[]>();
  for (const piece of territories) {
    const { centroid } = getPiecePolygonAndCentroid(piece, hexGridConfig, calibration);
    let list = pieceCentroidsByDomain.get(piece.domainId);
    if (!list) {
      list = [];
      pieceCentroidsByDomain.set(piece.domainId, list);
    }
    list.push(centroid);
  }

  // 2. Identify qualifying Large Town / City hubs (≥ 625 urban families) & owned urban settlements (≥ 75 fam)
  const qualifyingHubs: QualifyingHub[] = [];
  const urbanSettlementsByDomain = new Map<string, SettlementRecord[]>();

  for (const s of settlements) {
    if (s.urbanFamilies < URBAN_SETTLEMENT_MIN_FAMILIES) continue;
    const directRes = getSettlementDirectDomain(
      s,
      territories,
      validDomainIds,
      hexGridConfig,
      calibration,
    );
    const directDomainId = directRes.domainId;
    if (directDomainId) {
      let owned = urbanSettlementsByDomain.get(directDomainId);
      if (!owned) {
        owned = [];
        urbanSettlementsByDomain.set(directDomainId, owned);
      }
      owned.push(s);
    }
    if (s.urbanFamilies >= LARGE_TOWN_MIN_FAMILIES) {
      qualifyingHubs.push({
        id: s.id,
        name: s.name,
        x: s.x,
        y: s.y,
        urbanFamilies: s.urbanFamilies,
        directDomainId,
        sovereignDomainId: sovereignOf(directDomainId),
      });
    }
  }

  const measurePiecesToHubs = (
    centroids: readonly Point[],
    hubs: readonly QualifyingHub[],
  ): { maxDistMiles: number | null; limitingHubName: string | null } => {
    if (centroids.length === 0 || hubs.length === 0) {
      return { maxDistMiles: null, limitingHubName: null };
    }
    let maxMinDist = -1;
    let limitingHubName: string | null = null;
    for (const pt of centroids) {
      let bestDist = Number.POSITIVE_INFINITY;
      let bestName: string | null = null;
      for (const hub of hubs) {
        const d = distanceMiles(pt, hub, ppm);
        if (d < bestDist) {
          bestDist = d;
          bestName = hub.name;
        }
      }
      if (bestDist > maxMinDist) {
        maxMinDist = bestDist;
        limitingHubName = bestName;
      }
    }
    return {
      maxDistMiles: Number.isFinite(maxMinDist) && maxMinDist >= 0 ? maxMinDist : null,
      limitingHubName,
    };
  };

  const measurePiecesToPoints = (
    centroids: readonly Point[],
    targets: readonly { x: number; y: number; label: string }[],
  ): { maxDistMiles: number | null; limitingLabel: string | null } => {
    if (centroids.length === 0 || targets.length === 0) {
      return { maxDistMiles: null, limitingLabel: null };
    }
    let maxMinDist = -1;
    let limitingLabel: string | null = null;
    for (const pt of centroids) {
      let bestDist = Number.POSITIVE_INFINITY;
      let bestLabel: string | null = null;
      for (const target of targets) {
        const d = distanceMiles(pt, target, ppm);
        if (d < bestDist) {
          bestDist = d;
          bestLabel = target.label;
        }
      }
      if (bestDist > maxMinDist) {
        maxMinDist = bestDist;
        limitingLabel = bestLabel;
      }
    }
    return {
      maxDistMiles: Number.isFinite(maxMinDist) && maxMinDist >= 0 ? maxMinDist : null,
      limitingLabel,
    };
  };

  const entryByDomainId = new Map<string, DomainClassificationAuditEntry>();
  const expectedByDomainId = new Map<string, DomainClassification>();

  // Pass 1: Non-transitional domains (regular, barbarian, dwarven, elven)
  for (const domain of domains) {
    const domainType = getEffectiveDomainType(domain);
    if (domainType === 'transitional') continue;

    const centroids = pieceCentroidsByDomain.get(domain.id) ?? [];
    const pieceCount = centroids.length;

    if (domainType === 'barbarian') {
      const expected: DomainClassification = 'outlands';
      const isCorrect = domain.classification === expected;
      expectedByDomainId.set(domain.id, expected);
      entryByDomainId.set(domain.id, {
        domainId: domain.id,
        domainName: domain.name,
        domainType,
        currentClassification: domain.classification,
        expectedClassification: expected,
        status: isCorrect ? 'ok' : 'mismatch',
        isCorrect,
        pieceCount,
        maxPieceDistanceToHubMiles: null,
        limitingHubName: null,
        reason: isCorrect
          ? 'Barbarian Clanhold is Outlands (RR p. 353).'
          : 'Barbarian Clanhold must always be Outlands (RR p. 353).',
      });
      continue;
    }

    if (pieceCount === 0) {
      expectedByDomainId.set(domain.id, domain.classification);
      entryByDomainId.set(domain.id, {
        domainId: domain.id,
        domainName: domain.name,
        domainType,
        currentClassification: domain.classification,
        expectedClassification: domain.classification,
        status: 'unverifiable_no_territory',
        isCorrect: true,
        pieceCount: 0,
        maxPieceDistanceToHubMiles: null,
        limitingHubName: null,
        reason: 'No territory pieces painted; paint land to verify distance rules.',
      });
      continue;
    }

    const { maxDistMiles, limitingHubName } = measurePiecesToHubs(centroids, qualifyingHubs);
    let distanceClass: DomainClassification;
    let distanceReason: string;
    if (maxDistMiles === null) {
      distanceClass = 'outlands';
      distanceReason = `No Large Town/City (≥${LARGE_TOWN_MIN_FAMILIES} fam) on map → Outlands (RR p. 338)`;
    } else if (maxDistMiles <= CIVILIZED_HUB_RADIUS_MILES + DISTANCE_EPSILON_MILES) {
      distanceClass = 'civilized';
      distanceReason = `All ${pieceCount} piece${pieceCount === 1 ? '' : 's'} within ${maxDistMiles.toFixed(1)} mi of ${limitingHubName} (≤ ${CIVILIZED_HUB_RADIUS_MILES} mi) → Civilized`;
    } else if (maxDistMiles <= BORDERLANDS_HUB_RADIUS_MILES + DISTANCE_EPSILON_MILES) {
      distanceClass = 'borderlands';
      distanceReason = `Farthest piece is ${maxDistMiles.toFixed(1)} mi from ${limitingHubName} (${CIVILIZED_HUB_RADIUS_MILES}–${BORDERLANDS_HUB_RADIUS_MILES} mi) → Borderlands`;
    } else {
      distanceClass = 'outlands';
      distanceReason = `Farthest piece is ${maxDistMiles.toFixed(1)} mi from ${limitingHubName} (> ${BORDERLANDS_HUB_RADIUS_MILES} mi) → Outlands`;
    }

    let expected: DomainClassification = distanceClass;
    let reason = distanceReason;

    if (includeAdvancement && expected !== 'civilized') {
      let advancementClass: DomainClassification = 'outlands';
      let advancementReason = '';

      const demo = domainDemographics?.get(domain.id);
      const effHexes = resolvedSummaries?.get(domain.id)?.effectiveSixMileHexes ?? 0;
      const totalFamilies = demo?.totalFamilies ?? 0;
      const effectiveMorale =
        domain.currentMoraleScore ??
        domainBaseMorale?.get(domain.id)?.totalBaseMorale ??
        null;

      if (effectiveMorale !== null && effectiveMorale >= 1) {
        if (
          effHexes >= ADVANCEMENT_CIVILIZED_MIN_HEXES - 1e-6 &&
          totalFamilies >= ADVANCEMENT_CIVILIZED_MIN_FAMILIES
        ) {
          advancementClass = 'civilized';
          advancementReason = `RR p. 340 advancement: ${effHexes.toFixed(1)} hexes, ${Math.round(totalFamilies).toLocaleString()} fam, morale ${effectiveMorale >= 0 ? `+${effectiveMorale}` : effectiveMorale} → Civilized`;
        } else if (
          effHexes >= ADVANCEMENT_BORDERLANDS_MIN_HEXES - 1e-6 &&
          totalFamilies >= ADVANCEMENT_BORDERLANDS_MIN_FAMILIES
        ) {
          advancementClass = 'borderlands';
          advancementReason = `RR p. 340 advancement: ${effHexes.toFixed(1)} hexes, ${Math.round(totalFamilies).toLocaleString()} fam, morale ${effectiveMorale >= 0 ? `+${effectiveMorale}` : effectiveMorale} → Borderlands`;
        }
      }

      // RR p. 340 bullet 3: owned urban settlement (≥75 fam) within 48 / 72 mi of a distinct same-realm Large Town/City
      const domSovId = sovereignOf(domain.id);
      const ownedUrban = urbanSettlementsByDomain.get(domain.id) ?? [];
      const friendlyHubs = qualifyingHubs.filter(
        (h) => h.sovereignDomainId !== null && h.sovereignDomainId === domSovId,
      );
      if (ownedUrban.length > 0 && friendlyHubs.length > 0) {
        for (const town of ownedUrban) {
          for (const hub of friendlyHubs) {
            if (hub.id === town.id) continue;
            const d = distanceMiles(town, hub, ppm);
            if (d <= CIVILIZED_HUB_RADIUS_MILES + DISTANCE_EPSILON_MILES) {
              if (TERRITORY_CLASSIFICATION_BY_ID.civilized.rank > TERRITORY_CLASSIFICATION_BY_ID[advancementClass].rank) {
                advancementClass = 'civilized';
                advancementReason = `RR p. 340 advancement: urban settlement ${town.name} is ${d.toFixed(1)} mi from friendly hub ${hub.name} (≤ ${CIVILIZED_HUB_RADIUS_MILES} mi) → Civilized`;
              }
            } else if (d <= BORDERLANDS_HUB_RADIUS_MILES + DISTANCE_EPSILON_MILES) {
              if (TERRITORY_CLASSIFICATION_BY_ID.borderlands.rank > TERRITORY_CLASSIFICATION_BY_ID[advancementClass].rank) {
                advancementClass = 'borderlands';
                advancementReason = `RR p. 340 advancement: urban settlement ${town.name} is ${d.toFixed(1)} mi from friendly hub ${hub.name} (≤ ${BORDERLANDS_HUB_RADIUS_MILES} mi) → Borderlands`;
              }
            }
          }
        }
      }

      const combined = higherDomainClassification(distanceClass, advancementClass);
      if (combined !== distanceClass && advancementReason) {
        expected = combined;
        reason = advancementReason;
      }
    }

    const isCorrect = domain.classification === expected;
    expectedByDomainId.set(domain.id, expected);
    entryByDomainId.set(domain.id, {
      domainId: domain.id,
      domainName: domain.name,
      domainType,
      currentClassification: domain.classification,
      expectedClassification: expected,
      status: isCorrect ? 'ok' : 'mismatch',
      isCorrect,
      pieceCount,
      maxPieceDistanceToHubMiles: maxDistMiles,
      limitingHubName,
      reason,
    });
  }

  // Pass 2: Transitional / Semi-Barbarian domains (RR p. 354)
  for (const domain of domains) {
    const domainType = getEffectiveDomainType(domain);
    if (domainType !== 'transitional') continue;

    const centroids = pieceCentroidsByDomain.get(domain.id) ?? [];
    const pieceCount = centroids.length;

    if (pieceCount === 0) {
      expectedByDomainId.set(domain.id, domain.classification);
      entryByDomainId.set(domain.id, {
        domainId: domain.id,
        domainName: domain.name,
        domainType,
        currentClassification: domain.classification,
        expectedClassification: domain.classification,
        status: 'unverifiable_no_territory',
        isCorrect: true,
        pieceCount: 0,
        maxPieceDistanceToHubMiles: null,
        limitingHubName: null,
        reason: 'No territory pieces painted; paint land to verify Transitional rules (RR p. 354).',
      });
      continue;
    }

    const domSovId = sovereignOf(domain.id);
    const sameRealmHubs = qualifyingHubs.filter(
      (h) => h.sovereignDomainId !== null && h.sovereignDomainId === domSovId,
    );

    const hubCheck = measurePiecesToHubs(centroids, sameRealmHubs);

    // Same-realm civilized areas (Pass 1 civilized domains + same-realm qualifying hubs)
    const sameRealmCivTargets: { x: number; y: number; label: string }[] = sameRealmHubs.map(
      (h) => ({ x: h.x, y: h.y, label: h.name }),
    );
    for (const other of domains) {
      if (other.id === domain.id) continue;
      if (getEffectiveDomainType(other) === 'transitional') continue;
      if (sovereignOf(other.id) !== domSovId) continue;
      if (expectedByDomainId.get(other.id) !== 'civilized') continue;
      for (const pt of pieceCentroidsByDomain.get(other.id) ?? []) {
        sameRealmCivTargets.push({ x: pt.x, y: pt.y, label: other.name });
      }
    }

    let expected: DomainClassification;
    let maxDistMiles: number | null = hubCheck.maxDistMiles;
    let limitingHubName: string | null = hubCheck.limitingHubName;
    let reason: string;

    if (
      hubCheck.maxDistMiles !== null &&
      hubCheck.maxDistMiles <= TRANSITIONAL_CIVILIZED_RADIUS_MILES + DISTANCE_EPSILON_MILES
    ) {
      expected = 'civilized';
      reason = `Transitional (RR p. 354): all ${pieceCount} piece${pieceCount === 1 ? '' : 's'} within ${hubCheck.maxDistMiles.toFixed(1)} mi of same-realm hub ${hubCheck.limitingHubName} (≤ ${TRANSITIONAL_CIVILIZED_RADIUS_MILES} mi) → Civilized`;
    } else {
      const civAreaCheck = measurePiecesToPoints(centroids, sameRealmCivTargets);
      if (
        civAreaCheck.maxDistMiles !== null &&
        civAreaCheck.maxDistMiles <= TRANSITIONAL_BORDERLANDS_RADIUS_MILES + DISTANCE_EPSILON_MILES
      ) {
        expected = 'borderlands';
        maxDistMiles = civAreaCheck.maxDistMiles;
        limitingHubName = civAreaCheck.limitingLabel;
        reason = `Transitional (RR p. 354): all ${pieceCount} piece${pieceCount === 1 ? '' : 's'} within ${civAreaCheck.maxDistMiles.toFixed(1)} mi of same-realm civilized area (${civAreaCheck.limitingLabel}, ≤ ${TRANSITIONAL_BORDERLANDS_RADIUS_MILES} mi) → Borderlands`;
      } else {
        expected = 'outlands';
        if (civAreaCheck.maxDistMiles !== null) {
          maxDistMiles = civAreaCheck.maxDistMiles;
          limitingHubName = civAreaCheck.limitingLabel;
          reason = `Transitional (RR p. 354): farthest piece is ${civAreaCheck.maxDistMiles.toFixed(1)} mi from same-realm civilized area (${civAreaCheck.limitingLabel}, > ${TRANSITIONAL_BORDERLANDS_RADIUS_MILES} mi) → Outlands`;
        } else {
          reason = `Transitional (RR p. 354): no same-realm Large Town/City or civilized area → Outlands`;
        }
      }
    }

    const isCorrect = domain.classification === expected;
    expectedByDomainId.set(domain.id, expected);
    entryByDomainId.set(domain.id, {
      domainId: domain.id,
      domainName: domain.name,
      domainType,
      currentClassification: domain.classification,
      expectedClassification: expected,
      status: isCorrect ? 'ok' : 'mismatch',
      isCorrect,
      pieceCount,
      maxPieceDistanceToHubMiles: maxDistMiles,
      limitingHubName,
      reason,
    });
  }

  const statusOrder: Record<DomainAuditStatus, number> = {
    mismatch: 0,
    unverifiable_no_territory: 1,
    ok: 2,
  };

  const entries = [...entryByDomainId.values()].sort((a, b) => {
    const diff = statusOrder[a.status] - statusOrder[b.status];
    if (diff !== 0) return diff;
    return a.domainName.localeCompare(b.domainName);
  });

  const fixes: DomainClassificationFix[] = [];
  const mismatchedDomainIds = new Set<string>();
  let validCount = 0;
  let mismatchCount = 0;
  let unverifiableCount = 0;

  for (const entry of entries) {
    if (entry.status === 'mismatch') {
      mismatchCount += 1;
      mismatchedDomainIds.add(entry.domainId);
      fixes.push({
        domainId: entry.domainId,
        domainName: entry.domainName,
        from: entry.currentClassification,
        to: entry.expectedClassification,
        reason: entry.reason,
      });
    } else if (entry.status === 'unverifiable_no_territory') {
      unverifiableCount += 1;
    } else {
      validCount += 1;
    }
  }

  return {
    includePopulationAdvancement: includeAdvancement,
    totalDomains: domains.length,
    checkedDomains: domains.length - unverifiableCount,
    validCount,
    mismatchCount,
    unverifiableCount,
    qualifyingHubCount: qualifyingHubs.length,
    entries,
    fixes,
    mismatchedDomainIds,
  };
}

/**
 * Pure helper applying verified classification fixes to a domains array.
 * Preserves all unrelated fields and returns the exact list of applied changes.
 */
export function applyTerritoryClassificationFixes(
  domains: readonly DomainRecord[],
  report: TerritoryClassificationAuditReport,
): {
  domains: DomainRecord[];
  changedCount: number;
  changes: DomainClassificationFix[];
} {
  if (report.fixes.length === 0) {
    return { domains: [...domains], changedCount: 0, changes: [] };
  }
  const fixById = new Map(report.fixes.map((f) => [f.domainId, f]));
  const applied: DomainClassificationFix[] = [];
  const nextDomains = domains.map((d) => {
    const fix = fixById.get(d.id);
    if (!fix || d.classification === fix.to) {
      return d;
    }
    applied.push({ ...fix, from: d.classification });
    return {
      ...d,
      classification: fix.to,
    };
  });
  return {
    domains: nextDomains,
    changedCount: applied.length,
    changes: applied,
  };
}

// ---------------------------------------------------------------------------
// Fast Multiscale Hex & Coastal Sea Classifier (Map Overlay & Inspector)
// ---------------------------------------------------------------------------

export type HexClassificationSource =
  | 'domain'
  | 'sea_coastal'
  | 'sea_open'
  | 'unclaimed';

export interface TerritoryClassificationCellSample {
  classification: TerritoryClassification;
  source: HexClassificationSource;
  isWater: boolean;
  domainId?: string;
  domainName?: string;
  isMismatched?: boolean;
  /** For coastal sea hexes (JJ p. 71): distance from claimed shoreland in miles. */
  shoreDistanceMiles?: number;
  shoreDomainName?: string;
}

export interface HexOverlayTerritoryClassificationResult {
  whole: TerritoryClassificationCellSample;
  halfSplit?: {
    axis: HexSplitAxis;
    negative: TerritoryClassificationCellSample;
    positive: TerritoryClassificationCellSample;
  };
}

interface IndexedShorePiece {
  pieceId: string;
  domainId: string;
  domainName: string;
  classification: DomainClassification;
  polygon: Point[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TerritoryClassificationIndex {
  domainById: ReadonlyMap<string, DomainRecord>;
  effectiveClassByDomainId: ReadonlyMap<string, DomainClassification>;
  mismatchedDomainIds: ReadonlySet<string>;
  /** Direct territory pieces indexed by `${resolutionMiles}:${q},${r}`. */
  piecesByResAndKey: ReadonlyMap<string, DomainTerritoryPiece[]>;
  /** All territories (for enclosing/finer fallback via findDirectDomainAtPoint). */
  territories: readonly DomainTerritoryPiece[];
  /** Spatial hash of claimed land pieces for O(1) JJ p. 71 sea classification. */
  seaCellSizePx: number;
  shoreBuckets: ReadonlyMap<string, IndexedShorePiece[]>;
}

function bucketKey(bx: number, by: number): string {
  return `${bx},${by}`;
}

export function createTerritoryClassificationIndex(params: {
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  hexLayers: MultiscaleHexLayers;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  mismatchedDomainIds?: ReadonlySet<string>;
}): TerritoryClassificationIndex {
  const {
    domains,
    territories,
    hexLayers,
    hexGridConfig,
    calibration,
    mismatchedDomainIds = new Set<string>(),
  } = params;

  const domainById = new Map<string, DomainRecord>();
  const effectiveClassByDomainId = new Map<string, DomainClassification>();
  for (const d of domains) {
    domainById.set(d.id, d);
    effectiveClassByDomainId.set(d.id, getEffectiveDomainClassification(d));
  }

  const piecesByResAndKey = new Map<string, DomainTerritoryPiece[]>();
  const seaCellSizePx = Math.max(1, SEA_STEP_DOWN_MAX_MILES * Math.max(1e-6, calibration.pixelsPerMile));
  const shoreBuckets = new Map<string, IndexedShorePiece[]>();

  for (const piece of territories) {
    const dom = domainById.get(piece.domainId);
    if (!dom) continue;

    const k = `${piece.resolution}:${piece.q},${piece.r}`;
    let list = piecesByResAndKey.get(k);
    if (!list) {
      list = [];
      piecesByResAndKey.set(k, list);
    }
    list.push(piece);

    // Exclude water-terrain pieces from being treated as shoreland for JJ p. 71 sea rules
    const resolved = resolveOverlayRecordFast(
      { q: piece.q, r: piece.r },
      piece.resolution,
      hexLayers,
      hexGridConfig,
      calibration,
    );
    if (resolved?.record.terrain === 'water') {
      continue;
    }

    const { polygon } = getPiecePolygonAndCentroid(piece, hexGridConfig, calibration);
    if (polygon.length < 3) continue;

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const pt of polygon) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }

    const indexed: IndexedShorePiece = {
      pieceId: piece.id,
      domainId: dom.id,
      domainName: dom.name,
      classification: effectiveClassByDomainId.get(dom.id) ?? dom.classification,
      polygon,
      minX,
      minY,
      maxX,
      maxY,
    };

    const bx0 = Math.floor(minX / seaCellSizePx);
    const bx1 = Math.floor(maxX / seaCellSizePx);
    const by0 = Math.floor(minY / seaCellSizePx);
    const by1 = Math.floor(maxY / seaCellSizePx);
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bk = bucketKey(bx, by);
        let bucket = shoreBuckets.get(bk);
        if (!bucket) {
          bucket = [];
          shoreBuckets.set(bk, bucket);
        }
        bucket.push(indexed);
      }
    }
  }

  return {
    domainById,
    effectiveClassByDomainId,
    mismatchedDomainIds,
    piecesByResAndKey,
    territories,
    seaCellSizePx,
    shoreBuckets,
  };
}

function samplePointDomainClassification(
  point: Point,
  index: TerritoryClassificationIndex,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): TerritoryClassificationCellSample {
  const hit = findDirectDomainAtPoint(point, index.territories, baseConfig, calibration);
  if (hit) {
    const dom = index.domainById.get(hit.domainId);
    if (dom) {
      return {
        classification: index.effectiveClassByDomainId.get(dom.id) ?? dom.classification,
        source: 'domain',
        isWater: false,
        domainId: dom.id,
        domainName: dom.name,
        isMismatched: index.mismatchedDomainIds.has(dom.id),
      };
    }
  }
  return {
    classification: 'unsettled',
    source: 'unclaimed',
    isWater: false,
  };
}

/**
 * Evaluates a hex's ACKS II territory classification (`civilized`, `borderlands`, `outlands`, `unsettled`)
 * at `activeResolution`:
 * - Water hexes (`terrain === 'water'`) use JJ p. 71 shoreland distance:
 *   `≤ 6 mi` = shoreland class, `> 6` & `< 24 mi` = 1 step worse, `≥ 24 mi` = `unsettled`.
 * - Claimed land hexes inherit their owning domain's effective classification (supporting half-hex splits).
 * - Unclaimed land hexes are always `unsettled` (RR p. 338; JJ pp. 69, 209), independent of `HexRecord.civilized`.
 */
export function evaluateHexTerritoryClassificationFast(
  coord: AxialCoord,
  activeResolution: HexResolutionMiles,
  hexLayers: MultiscaleHexLayers,
  index: TerritoryClassificationIndex,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): HexOverlayTerritoryClassificationResult {
  const cfg = gridConfigForResolution(baseConfig, activeResolution);
  const center = hexToImagePoint(coord, cfg, calibration);
  const resolved = resolveOverlayRecordFast(
    coord,
    activeResolution,
    hexLayers,
    baseConfig,
    calibration,
  );

  // 1. Water / Sea hexes (JJ p. 71)
  if (resolved?.record.terrain === 'water') {
    const ppm = calibration.pixelsPerMile;
    if (ppm <= 0 || index.shoreBuckets.size === 0) {
      return {
        whole: {
          classification: 'unsettled',
          source: 'sea_open',
          isWater: true,
        },
      };
    }

    const bx = Math.floor(center.x / index.seaCellSizePx);
    const by = Math.floor(center.y / index.seaCellSizePx);
    const seen = new Set<string>();
    const halfHexMiles = activeResolution / 2;
    const maxEdgeDistPx = (SEA_STEP_DOWN_MAX_MILES - halfHexMiles + DISTANCE_EPSILON_MILES) * ppm;

    let bestClass: TerritoryClassification = 'unsettled';
    let bestRank = 0;
    let bestDistMiles = Number.POSITIVE_INFINITY;
    let bestShoreDomainName: string | undefined;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = index.shoreBuckets.get(bucketKey(bx + dx, by + dy));
        if (!bucket) continue;
        for (const shore of bucket) {
          if (seen.has(shore.pieceId)) continue;
          seen.add(shore.pieceId);

          // Fast AABB reject before exact point-to-polygon check
          const clampedX = Math.max(shore.minX, Math.min(center.x, shore.maxX));
          const clampedY = Math.max(shore.minY, Math.min(center.y, shore.maxY));
          if (Math.hypot(center.x - clampedX, center.y - clampedY) > maxEdgeDistPx) {
            continue;
          }

          const edgeDistPx = distancePointToConvexPolygonPx(center, shore.polygon);
          const shoreDistMiles = edgeDistPx / ppm + halfHexMiles;

          let candidate: TerritoryClassification;
          if (shoreDistMiles <= SEA_SAME_CLASS_MAX_MILES + DISTANCE_EPSILON_MILES) {
            candidate = shore.classification;
          } else if (shoreDistMiles < SEA_STEP_DOWN_MAX_MILES - DISTANCE_EPSILON_MILES) {
            candidate = stepDownTerritoryClassification(shore.classification);
          } else {
            candidate = 'unsettled';
          }

          const rank = TERRITORY_CLASSIFICATION_BY_ID[candidate].rank;
          if (
            rank > bestRank ||
            (rank === bestRank && rank > 0 && shoreDistMiles < bestDistMiles)
          ) {
            bestClass = candidate;
            bestRank = rank;
            bestDistMiles = shoreDistMiles;
            bestShoreDomainName = shore.domainName;
          }
        }
      }
    }

    if (bestClass !== 'unsettled') {
      return {
        whole: {
          classification: bestClass,
          source: 'sea_coastal',
          isWater: true,
          shoreDistanceMiles: bestDistMiles,
          shoreDomainName: bestShoreDomainName,
        },
      };
    }

    return {
      whole: {
        classification: 'unsettled',
        source: 'sea_open',
        isWater: true,
      },
    };
  }

  // 2. Land hexes: check direct pieces at activeResolution first (O(1))
  const directKey = `${activeResolution}:${hexKey(coord)}`;
  const directPieces = index.piecesByResAndKey.get(directKey);

  if (directPieces && directPieces.length > 0) {
    const fullPiece = directPieces.find((p) => p.part.kind === 'full');
    if (fullPiece) {
      const dom = index.domainById.get(fullPiece.domainId);
      if (dom) {
        return {
          whole: {
            classification: index.effectiveClassByDomainId.get(dom.id) ?? dom.classification,
            source: 'domain',
            isWater: false,
            domainId: dom.id,
            domainName: dom.name,
            isMismatched: index.mismatchedDomainIds.has(dom.id),
          },
        };
      }
    }

    // Half-hex pieces at activeResolution
    const halfPieces = directPieces.filter(
      (p): p is DomainTerritoryPiece & { part: { kind: 'half'; axis: HexSplitAxis; side: HexHalfSide } } =>
        p.part.kind === 'half',
    );
    if (halfPieces.length > 0) {
      const axis = halfPieces[0]!.part.axis;
      const negPiece = halfPieces.find((p) => p.part.side === 'negative');
      const posPiece = halfPieces.find((p) => p.part.side === 'positive');
      const fullVerts = getHexVertices(coord, cfg, calibration);

      const resolveHalf = (
        piece: DomainTerritoryPiece | undefined,
        side: HexHalfSide,
      ): TerritoryClassificationCellSample => {
        if (piece) {
          const dom = index.domainById.get(piece.domainId);
          if (dom) {
            return {
              classification: index.effectiveClassByDomainId.get(dom.id) ?? dom.classification,
              source: 'domain',
              isWater: false,
              domainId: dom.id,
              domainName: dom.name,
              isMismatched: index.mismatchedDomainIds.has(dom.id),
            };
          }
        }
        const halfPoly = getHexPartPolygon(fullVerts, center, { kind: 'half', axis, side });
        const halfCenter = halfPoly.length >= 3 ? polygonCentroid(halfPoly) : center;
        return samplePointDomainClassification(halfCenter, index, baseConfig, calibration);
      };

      const negSample = resolveHalf(negPiece, 'negative');
      const posSample = resolveHalf(posPiece, 'positive');
      const whole =
        TERRITORY_CLASSIFICATION_BY_ID[negSample.classification].rank >=
        TERRITORY_CLASSIFICATION_BY_ID[posSample.classification].rank
          ? negSample
          : posSample;

      if (
        negSample.classification === posSample.classification &&
        negSample.domainId === posSample.domainId &&
        negSample.isMismatched === posSample.isMismatched
      ) {
        return { whole };
      }

      return {
        whole,
        halfSplit: {
          axis,
          negative: negSample,
          positive: posSample,
        },
      };
    }
  }

  // 3. No direct piece at activeResolution -> check enclosing coarser (or center-covering finer) domain
  return {
    whole: samplePointDomainClassification(center, index, baseConfig, calibration),
  };
}
