import {
  createDefaultHexRecord,
  getLayerForResolution,
  hasAnyKeys,
  hexKey,
  parseHexKey,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import {
  computeHexMetrics,
  getHexVertices,
  hexToImagePoint,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from './hexGrid';
import {
  polygonArea,
  polygonBoundingBox,
  polygonIntersectionArea,
} from './polygonIntersection';

export interface HexOverlap {
  coord: AxialCoord;
  key: string;
  resolutionMiles: HexResolutionMiles;
  overlapAreaPx2: number;
  /** Fraction of the source hex's area covered by this target hex (sums to 1.0 across all overlaps). */
  sourceFraction: number;
  /** Fraction of the target hex's area covered by the source hex. */
  targetFraction: number;
}

export interface ParentOverlapRecord extends HexOverlap {
  record: HexRecord | null;
}

export interface FineOverrideOverlap extends HexOverlap {
  record: HexRecord;
}

export type HexViewProvenance = 'direct' | 'inherited' | 'empty';

export interface ResolvedHexView {
  coord: AxialCoord;
  key: string;
  resolutionMiles: HexResolutionMiles;
  provenance: HexViewProvenance;
  /**
   * Effective record for display/inspection:
   * - If `direct`: the stored HexRecord at `resolutionMiles`.
   * - If `inherited`: derived from the dominant overlapping coarser record (without duplicating stored data).
   * - If `empty`: implicit unedited default record.
   */
  record: HexRecord;
  /** Exact area-weighted overlaps with coarser resolution hexes (populated for 3-mi and 1-mi views). */
  parentOverlaps: ParentOverlapRecord[];
  /** True when a fine hex straddles multiple coarser hexes with differing data. */
  straddlesBoundary: boolean;
  /** Any stored finer-resolution override hexes intersecting this coarser hex (populated for 6-mi and 3-mi views). */
  fineOverrides: FineOverrideOverlap[];
}

const MIN_SIGNIFICANT_FRACTION = 1e-6;

/**
 * Derives the exact HexGridConfig for a target resolution (6, 3, or 1 mile)
 * anchored to the exact same canonical image-pixel origin, orientation, and scale.
 */
export function gridConfigForResolution(
  baseConfig: HexGridConfig,
  resolutionMiles: HexResolutionMiles,
): HexGridConfig {
  if (baseConfig.hexMiles === resolutionMiles) {
    return baseConfig;
  }
  return {
    ...baseConfig,
    hexMiles: resolutionMiles,
  };
}

/**
 * Computes exact polygon intersection weights between a single hex at `sourceResolution`
 * and all overlapping hexes at `targetResolution` using Sutherland–Hodgman convex clipping.
 * Because regular hex grids at 6 / 3 / 1 miles do not nest cleanly, exact area weights
 * guarantee sum(sourceFraction) === 1.0 with zero territory duplication or loss.
 */
export function findIntersectingHexes(
  sourceCoord: AxialCoord,
  sourceResolution: HexResolutionMiles,
  targetResolution: HexResolutionMiles,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): HexOverlap[] {
  const sourceCfg = gridConfigForResolution(baseConfig, sourceResolution);
  const targetCfg = gridConfigForResolution(baseConfig, targetResolution);

  const sourceVerts = getHexVertices(sourceCoord, sourceCfg, calibration);
  const sourceArea = polygonArea(sourceVerts);
  if (sourceArea <= 0) return [];

  const sourceBox = polygonBoundingBox(sourceVerts);
  const targetMetrics = computeHexMetrics(targetResolution, calibration.pixelsPerMile);
  const targetSampleHex = getHexVertices({ q: 0, r: 0 }, targetCfg, calibration);
  const targetArea = polygonArea(targetSampleHex);
  if (targetArea <= 0) return [];

  // Enumerate candidate target axial coordinates whose bounding box can reach sourceBox
  const pad = targetMetrics.radiusPx * 1.15;
  const minX = sourceBox.minX - pad;
  const maxX = sourceBox.maxX + pad;
  const minY = sourceBox.minY - pad;
  const maxY = sourceBox.maxY + pad;

  const overlaps: HexOverlap[] = [];

  if (targetCfg.orientation === 'flat-top') {
    const colStep = 1.5 * targetMetrics.radiusPx;
    const minQ = Math.floor((minX - targetCfg.originX) / colStep) - 1;
    const maxQ = Math.ceil((maxX - targetCfg.originX) / colStep) + 1;

    for (let q = minQ; q <= maxQ; q++) {
      const minR =
        Math.floor((minY - targetCfg.originY) / targetMetrics.flatToFlatPx - 0.5 * q) - 1;
      const maxR =
        Math.ceil((maxY - targetCfg.originY) / targetMetrics.flatToFlatPx - 0.5 * q) + 1;
      for (let r = minR; r <= maxR; r++) {
        const targetVerts = getHexVertices({ q, r }, targetCfg, calibration);
        const area = polygonIntersectionArea(sourceVerts, targetVerts);
        const sourceFraction = area / sourceArea;
        if (sourceFraction > MIN_SIGNIFICANT_FRACTION) {
          overlaps.push({
            coord: { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r },
            key: hexKey({ q, r }),
            resolutionMiles: targetResolution,
            overlapAreaPx2: area,
            sourceFraction,
            targetFraction: area / targetArea,
          });
        }
      }
    }
  } else {
    const rowStep = 1.5 * targetMetrics.radiusPx;
    const minR = Math.floor((minY - targetCfg.originY) / rowStep) - 1;
    const maxR = Math.ceil((maxY - targetCfg.originY) / rowStep) + 1;

    for (let r = minR; r <= maxR; r++) {
      const minQ =
        Math.floor((minX - targetCfg.originX) / targetMetrics.flatToFlatPx - 0.5 * r) - 1;
      const maxQ =
        Math.ceil((maxX - targetCfg.originX) / targetMetrics.flatToFlatPx - 0.5 * r) + 1;
      for (let q = minQ; q <= maxQ; q++) {
        const targetVerts = getHexVertices({ q, r }, targetCfg, calibration);
        const area = polygonIntersectionArea(sourceVerts, targetVerts);
        const sourceFraction = area / sourceArea;
        if (sourceFraction > MIN_SIGNIFICANT_FRACTION) {
          overlaps.push({
            coord: { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r },
            key: hexKey({ q, r }),
            resolutionMiles: targetResolution,
            overlapAreaPx2: area,
            sourceFraction,
            targetFraction: area / targetArea,
          });
        }
      }
    }
  }

  return overlaps.sort((a, b) => {
    if (Math.abs(b.sourceFraction - a.sourceFraction) > 1e-6) {
      return b.sourceFraction - a.sourceFraction;
    }
    return a.coord.q !== b.coord.q ? a.coord.q - b.coord.q : a.coord.r - b.coord.r;
  });
}

/**
 * Finds all stored finer-resolution override hexes (3-mi and/or 1-mi) that intersect
 * a given coarser hex, returning their exact overlap fractions.
 */
export function findFineOverridesInHex(
  coarseCoord: AxialCoord,
  coarseResolution: HexResolutionMiles,
  layers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): FineOverrideOverlap[] {
  const finerResolutions: HexResolutionMiles[] =
    coarseResolution === 6 ? [3, 1] : coarseResolution === 3 ? [1] : [];

  const results: FineOverrideOverlap[] = [];
  for (const fineRes of finerResolutions) {
    const fineLayer = getLayerForResolution(layers, fineRes);
    if (!hasAnyKeys(fineLayer)) continue;

    // Bounded O(1) lookup via intersecting fine hexes instead of scanning the entire fine layer
    const candidates = findIntersectingHexes(
      coarseCoord,
      coarseResolution,
      fineRes,
      baseConfig,
      calibration,
    );
    for (const ov of candidates) {
      const rec = fineLayer[ov.key];
      if (!rec) continue;
      if (ov.sourceFraction > MIN_SIGNIFICANT_FRACTION) {
        results.push({
          ...ov,
          record: rec,
        });
      }
    }
  }

  return results.sort((a, b) => b.sourceFraction - a.sourceFraction);
}

function pickDominantParentRecord(
  overlaps: readonly ParentOverlapRecord[],
  centerParentKey: string | null,
): HexRecord | null {
  const first = overlaps[0];
  if (!first) return null;
  const topFraction = first.sourceFraction;
  // Collect top-tied overlaps (exact ties within 1e-6, e.g. 50/50 boundary-straddling hexes).
  // Prefer the parent containing the fine hex center (matching resolveOverlayRecordFast),
  // falling back to the first populated tied parent if the center parent is unedited.
  let firstPopulatedTie: HexRecord | null = null;
  for (let i = 0; i < overlaps.length; i++) {
    const ov = overlaps[i];
    if (!ov) continue;
    if (i > 0 && topFraction - ov.sourceFraction > 1e-6) break;
    if (ov.record !== null) {
      if (centerParentKey && ov.key === centerParentKey) {
        return ov.record;
      }
      if (!firstPopulatedTie) {
        firstPopulatedTie = ov.record;
      }
    }
  }
  return firstPopulatedTie;
}

function parentRecordSignature(rec: HexRecord | null): string {
  if (!rec) return 'null';
  return [
    rec.terrain ?? '',
    rec.civilized ? '1' : '0',
    rec.hasRiver ? '1' : '0',
    rec.hasMaritimeAccess ? '1' : '0',
    rec.name,
  ].join('|');
}

function hasDifferingParentData(overlaps: readonly ParentOverlapRecord[]): boolean {
  const first = overlaps[0];
  if (!first || overlaps.length <= 1) return false;
  const firstSig = parentRecordSignature(first.record);
  for (let i = 1; i < overlaps.length; i++) {
    const ov = overlaps[i];
    if (ov && parentRecordSignature(ov.record) !== firstSig) {
      return true;
    }
  }
  return false;
}

/** Center projection used in the canvas, carrying-capacity and land-value paths. */
export function hexSourcesAtCenter(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  layers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
) {
  const direct = getLayerForResolution(layers, resolution)[hexKey(coord)] ?? null;
  if (resolution === 6) return { direct, rec3: null, rec6: null };
  const center = hexToImagePoint(coord, gridConfigForResolution(baseConfig, resolution), calibration);
  const parentKey = (res: 3 | 6) =>
    hexKey(imagePointToHex(center, gridConfigForResolution(baseConfig, res), calibration));
  const rec3 = resolution === 1 ? layers.hexes3mi[parentKey(3)] ?? null : null;
  const rec6 = layers.hexes6mi[parentKey(6)] ?? null;
  return { direct, rec3, rec6 };
}

/**
 * In v11 a terrain-less record can add a positive flag, but false is also
 * the default for a sparse record. An explicit terrain starts a new set of
 * flags. The nullable eligibility override can express either boolean.
 */
export function resolveGeography(
  direct: HexRecord | null,
  rec3: HexRecord | null,
  rec6: HexRecord | null,
) {
  let hasRiver = false;
  let civilized = false;
  let hasMaritimeAccess = false;
  let domainsEnabledOverride: boolean | null = null;
  for (const rec of [direct, rec3, rec6]) {
    if (!rec) continue;
    hasRiver ||= rec.hasRiver;
    civilized ||= rec.civilized;
    hasMaritimeAccess ||= rec.hasMaritimeAccess;
    domainsEnabledOverride ??= rec.domainsEnabledOverride;
    if (rec.terrain != null) break;
  }
  return {
    terrain: direct?.terrain ?? rec3?.terrain ?? rec6?.terrain ?? null,
    hasRiver, civilized, hasMaritimeAccess, domainsEnabledOverride,
  };
}

/**
 * Resolves the unified single-world view of any hex at 6-mile, 3-mile, or 1-mile
 * resolution using hierarchical sparse overrides + exact polygon area inheritance.
 */
export function resolveHexAtResolution(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  layers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): ResolvedHexView {
  const key = hexKey(coord);
  const activeLayer = getLayerForResolution(layers, resolution);
  const directRecord = activeLayer[key] ?? null;

  const activeCenter =
    resolution < 6
      ? hexToImagePoint(coord, gridConfigForResolution(baseConfig, resolution), calibration)
      : null;

  // Compute parent overlaps from 6-mi (and 3-mi parent records when at 1-mi)
  const parentOverlaps: ParentOverlapRecord[] = [];
  if (resolution < 6) {
    const overlaps6 = findIntersectingHexes(coord, resolution, 6, baseConfig, calibration);
    for (const ov of overlaps6) {
      parentOverlaps.push({
        ...ov,
        record: layers.hexes6mi[ov.key] ?? null,
      });
    }
  }

  // Check 3-mile parent overrides when inspecting a 1-mile hex (using the same dominant-parent rule)
  let inheritedFrom3mi: HexRecord | null = null;
  let overlaps3Records: ParentOverlapRecord[] = [];
  if (resolution === 1 && hasAnyKeys(layers.hexes3mi)) {
    const centerParent3Key = activeCenter
      ? hexKey(imagePointToHex(activeCenter, gridConfigForResolution(baseConfig, 3), calibration))
      : null;
    overlaps3Records = findIntersectingHexes(coord, 1, 3, baseConfig, calibration).map((ov) => ({
      ...ov,
      record: layers.hexes3mi[ov.key] ?? null,
    }));
    inheritedFrom3mi = pickDominantParentRecord(overlaps3Records, centerParent3Key);
  }

  const straddlesBoundary =
    hasDifferingParentData(parentOverlaps) || hasDifferingParentData(overlaps3Records);

  const fineOverrides = findFineOverridesInHex(
    coord,
    resolution,
    layers,
    baseConfig,
    calibration,
  );

  // Derive inherited view from dominant 3-mi override (if 1-mi) or dominant 6-mi parent
  const centerParent6Key = activeCenter
    ? hexKey(imagePointToHex(activeCenter, gridConfigForResolution(baseConfig, 6), calibration))
    : null;
  const dominant6mi = pickDominantParentRecord(parentOverlaps, centerParent6Key);
  const source = directRecord ?? inheritedFrom3mi ?? dominant6mi;

  if (source) {
    return {
      coord,
      key,
      resolutionMiles: resolution,
      provenance: directRecord ? 'direct' : 'inherited',
      record: {
        ...source,
        ...resolveGeography(directRecord, inheritedFrom3mi, dominant6mi),
        id: key,
        q: coord.q === 0 ? 0 : coord.q,
        r: coord.r === 0 ? 0 : coord.r,
      },
      parentOverlaps,
      straddlesBoundary,
      fineOverrides,
    };
  }

  return {
    coord,
    key,
    resolutionMiles: resolution,
    provenance: 'empty',
    record: createDefaultHexRecord(coord),
    parentOverlaps,
    straddlesBoundary,
    fineOverrides,
  };
}

/**
 * Fast O(1) display lookup for Canvas 2D thematic overlays at 6 / 3 / 1 mile resolutions.
 * Checks direct override at active resolution first, then projects the hex center into
 * coarser layers (3-mi -> 6-mi) so 60fps rendering stays instantaneous even at 1-mile zoom.
 */
export function resolveOverlayRecordFast(
  coord: AxialCoord,
  resolution: HexResolutionMiles,
  layers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): { record: HexRecord; isDirect: boolean } | null {
  const { direct, rec3, rec6 } = hexSourcesAtCenter(coord, resolution, layers, baseConfig, calibration);
  const source = direct ?? rec3 ?? rec6;
  if (!source) return null;
  const record = source.terrain != null || resolution === 6
    ? source
    : { ...source, ...resolveGeography(direct, rec3, rec6) };
  return { record, isDirect: direct !== null };
}

/**
 * Computes the set of coarser hex keys (at 6-mi or 3-mi) that contain at least one
 * finer-resolution override, so the canvas can display a subtle indicator pip.
 */
export function computeCoarseHexesWithFineOverrides(
  coarseResolution: HexResolutionMiles,
  layers: MultiscaleHexLayers,
  baseConfig: HexGridConfig,
  calibration: ScaleCalibration,
): Set<string> {
  const result = new Set<string>();
  const finerResolutions: HexResolutionMiles[] =
    coarseResolution === 6 ? [3, 1] : coarseResolution === 3 ? [1] : [];

  for (const fineRes of finerResolutions) {
    const fineLayer = getLayerForResolution(layers, fineRes);
    for (const key of Object.keys(fineLayer)) {
      const fineCoord = parseHexKey(key);
      if (!fineCoord) continue;
      // Include every coarse hex with positive geometric overlap (matches findFineOverridesInHex)
      const overlaps = findIntersectingHexes(
        fineCoord,
        fineRes,
        coarseResolution,
        baseConfig,
        calibration,
      );
      for (const ov of overlaps) {
        result.add(ov.key);
      }
    }
  }
  return result;
}
