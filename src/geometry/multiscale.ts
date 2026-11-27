import {
  createDefaultHexRecord,
  getLayerForResolution,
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
    const fineKeys = Object.keys(fineLayer);
    if (fineKeys.length === 0) continue;

    // Fast path: check bounding-box intersection against stored overrides rather than enumerating all fine hexes
    const coarseCfg = gridConfigForResolution(baseConfig, coarseResolution);
    const fineCfg = gridConfigForResolution(baseConfig, fineRes);
    const coarseVerts = getHexVertices(coarseCoord, coarseCfg, calibration);
    const coarseArea = polygonArea(coarseVerts);
    const fineSampleArea = polygonArea(getHexVertices({ q: 0, r: 0 }, fineCfg, calibration));

    for (const key of fineKeys) {
      const rec = fineLayer[key];
      const fineCoord = parseHexKey(key);
      if (!rec || !fineCoord) continue;
      const fineVerts = getHexVertices(fineCoord, fineCfg, calibration);
      const area = polygonIntersectionArea(coarseVerts, fineVerts);
      const sourceFraction = area / coarseArea;
      if (sourceFraction > MIN_SIGNIFICANT_FRACTION) {
        results.push({
          coord: fineCoord,
          key,
          resolutionMiles: fineRes,
          overlapAreaPx2: area,
          sourceFraction,
          targetFraction: area / fineSampleArea,
          record: rec,
        });
      }
    }
  }

  return results.sort((a, b) => b.sourceFraction - a.sourceFraction);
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

  // Compute parent overlaps from the next coarser populated layer (for 3-mi -> 6-mi; for 1-mi -> 3-mi then 6-mi)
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

  // Also check 3-mile parent overrides when inspecting a 1-mile hex
  let inheritedFrom3mi: HexRecord | null = null;
  if (resolution === 1 && Object.keys(layers.hexes3mi).length > 0) {
    const overlaps3 = findIntersectingHexes(coord, 1, 3, baseConfig, calibration);
    for (const ov of overlaps3) {
      const rec3 = layers.hexes3mi[ov.key];
      if (rec3) {
        inheritedFrom3mi = rec3;
        break;
      }
    }
  }

  const fineOverrides = findFineOverridesInHex(
    coord,
    resolution,
    layers,
    baseConfig,
    calibration,
  );

  if (directRecord) {
    return {
      coord,
      key,
      resolutionMiles: resolution,
      provenance: 'direct',
      record: directRecord,
      parentOverlaps,
      straddlesBoundary: parentOverlaps.length > 1,
      fineOverrides,
    };
  }

  // Derive inherited view from 3-mi override (if 1-mi) or dominant populated 6-mi parent
  const dominant6mi = parentOverlaps.find((ov) => ov.record !== null)?.record ?? null;
  const inheritedSource = inheritedFrom3mi ?? dominant6mi;

  if (inheritedSource) {
    return {
      coord,
      key,
      resolutionMiles: resolution,
      provenance: 'inherited',
      record: {
        ...inheritedSource,
        id: key,
        q: coord.q === 0 ? 0 : coord.q,
        r: coord.r === 0 ? 0 : coord.r,
      },
      parentOverlaps,
      straddlesBoundary: parentOverlaps.length > 1,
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
    straddlesBoundary: parentOverlaps.length > 1,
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
  const key = hexKey(coord);
  const direct = getLayerForResolution(layers, resolution)[key];
  if (direct) {
    return { record: direct, isDirect: true };
  }

  if (resolution === 6) {
    return null;
  }

  const activeCfg = gridConfigForResolution(baseConfig, resolution);
  const center = hexToImagePoint(coord, activeCfg, calibration);

  if (resolution === 1 && Object.keys(layers.hexes3mi).length > 0) {
    const cfg3 = gridConfigForResolution(baseConfig, 3);
    const parent3 = imagePointToHex(center, cfg3, calibration);
    const rec3 = layers.hexes3mi[hexKey(parent3)];
    if (rec3) {
      return { record: rec3, isDirect: false };
    }
  }

  if (Object.keys(layers.hexes6mi).length > 0) {
    const cfg6 = gridConfigForResolution(baseConfig, 6);
    const parent6 = imagePointToHex(center, cfg6, calibration);
    const rec6 = layers.hexes6mi[hexKey(parent6)];
    if (rec6) {
      return { record: rec6, isDirect: false };
    }
  }

  return null;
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
  const coarseCfg = gridConfigForResolution(baseConfig, coarseResolution);

  for (const fineRes of finerResolutions) {
    const fineLayer = getLayerForResolution(layers, fineRes);
    const fineCfg = gridConfigForResolution(baseConfig, fineRes);
    for (const key of Object.keys(fineLayer)) {
      const fineCoord = parseHexKey(key);
      if (!fineCoord) continue;
      // Map the fine hex's center + vertices to find any touched coarse hex
      const center = hexToImagePoint(fineCoord, fineCfg, calibration);
      result.add(hexKey(imagePointToHex(center, coarseCfg, calibration)));
    }
  }
  return result;
}
