import type { AxialCoord, HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import { findIntersectingHexes, resolveHexAtResolution } from '../geometry/multiscale';
import { clipConvexPolygon, type HexPartSelector } from '../geometry/polygonIntersection';
import {
  getDirectTerritoriesInHex, getTerritoryPiecePolygon,
  type DomainTerritoryPiece, type TerritoryTarget,
} from '../politics/domains';
import { computeUncarvedAreaPx2, makePolyEntry, type PolyEntry } from '../simulation/demographics';
import { isHexDomainsEnabled, type HexResolutionMiles, type MultiscaleHexLayers } from './hexData';

export interface TransferSelection {
  coords: readonly AxialCoord[];
  resolution: HexResolutionMiles;
  part: HexPartSelector;
  sourceId: string;
  territories: readonly DomainTerritoryPiece[];
  layers: MultiscaleHexLayers;
  grid: HexGridConfig;
  calibration: ScaleCalibration;
}

export interface SkippedTarget {
  coord: AxialCoord;
  reasons: string[];
  otherOwners: string[];
}

/**
 * One legal piece per selected cell, all at the same scale and split axis.
 * A write to a coarse cell cannot transfer finer claims. Reject those targets
 * and split-axis changes rather than deleting or hiding another holding.
 */
export function previewLandTransfer({
  coords, resolution, part, sourceId, territories, layers, grid, calibration,
}: TransferSelection) {
  const eligible: TerritoryTarget[] = [];
  const skipped: SkippedTarget[] = [];
  if (!coords.length) return { eligible, skipped };
  const scales = new Set(territories.map((piece) => piece.resolution));

  for (const coord of coords) {
    const reasons: string[] = [];
    const otherOwners = new Set<string>();
    const target = makePolyEntry(getTerritoryPiecePolygon({ ...coord, resolution, part }, grid, calibration));
    if (!target) {
      skipped.push({ coord, reasons: ['Invalid geometry'], otherOwners: [] });
      continue;
    }
    const view = resolveHexAtResolution(coord, resolution, layers, grid, calibration);
    if (!isHexDomainsEnabled(view.record)) reasons.push('Domains disabled');

    const direct = getDirectTerritoriesInHex(coord, resolution, territories);
    if (part.kind === 'half' && direct.some((p) => p.part.kind === 'half' && p.part.axis !== part.axis)) {
      reasons.push('Different split axis');
    }

    // Same-resolution claims are disjoint. Subtract the union of finer claims
    // from each intersection, exactly as in the demographic polygon walk.
    const ones: PolyEntry[] = [];
    const threes: PolyEntry[] = [];
    let sourceArea = 0;
    let covered = 0;
    let finer = false;
    for (const scale of [1, 3, 6] as const) {
      if (!scales.has(scale)) continue;
      const candidates = scale === resolution ? direct :
        findIntersectingHexes(coord, resolution, scale, grid, calibration, 0)
          .flatMap((hit) => getDirectTerritoriesInHex(hit.coord, scale, territories));
      for (const piece of candidates) {
        const polygon = getTerritoryPiecePolygon(piece, grid, calibration);
        const overlap = makePolyEntry(clipConvexPolygon(target.polygon, polygon));
        if (!overlap) continue;
        const area = scale === 1 ? overlap.areaPx2
          : computeUncarvedAreaPx2(overlap, scale === 6 ? threes : [], ones);
        if (scale === 1) ones.push(overlap);
        if (scale === 3) threes.push(overlap);
        if (scale < resolution) finer = true;
        covered += area;
        if (piece.domainId === sourceId) sourceArea += area;
        else if (area > 0) otherOwners.add(piece.domainId);
      }
    }

    // Only allow round-off at the scale of the existing polygon routines.
    const epsilon = Math.max(1e-6, target.areaPx2 * 1e-10);
    if (finer) reasons.push('Finer claim');
    if (covered < target.areaPx2 - epsilon) reasons.push('Unclaimed land');
    if (otherOwners.size) reasons.push('Other owner');
    if (!reasons.length && !(Math.abs(sourceArea - target.areaPx2) <= epsilon)) {
      reasons.push('Coverage uncertain');
    }
    if (reasons.length) skipped.push({ coord, reasons, otherOwners: [...otherOwners] });
    else eligible.push({ coord, resolution, part });
  }
  return { eligible, skipped };
}
