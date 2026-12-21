import { axialRound, hexToImagePoint, type AxialCoord, type HexGridConfig, type ScaleCalibration } from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import type { HexResolutionMiles } from './hexData';

/** A physical road can exist without a pair of trading settlements. */
export interface HexRoadRecord {
  id: string;
  mode: 'road' | 'trail';
  isActive: boolean;
  resolution: HexResolutionMiles;
  /** Ordered adjacent cells, always in the grid on which this road was drawn. */
  hexes: AxialCoord[];
}

export function hexSteps(a: AxialCoord, b: AxialCoord): number {
  const dq = b.q - a.q;
  const dr = b.r - a.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

/** Fill skipped cells between clicked bends. Use the same path for preview and save. */
export function traceHexRoad(bends: readonly AxialCoord[]): AxialCoord[] {
  const path = bends.slice(0, 1);
  for (let i = 1; i < bends.length; i++) {
    const a = bends[i - 1]!;
    const b = bends[i]!;
    const count = hexSteps(a, b);
    for (let j = 1; j <= count; j++) {
      path.push(axialRound(a.q + (b.q - a.q) * j / count, a.r + (b.r - a.r) * j / count));
    }
  }
  return path;
}

export function hexRoadPolyline(
  road: Pick<HexRoadRecord, 'resolution' | 'hexes'>,
  grid: HexGridConfig,
  calibration: ScaleCalibration,
) {
  const config = gridConfigForResolution(grid, road.resolution);
  return road.hexes.map(coord => hexToImagePoint(coord, config, calibration));
}
