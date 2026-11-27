import { screenToImage, type Point, type Size, type ViewportState } from '../map/viewport';

export type HexOrientation = 'flat-top' | 'pointy-top';

export interface AxialCoord {
  q: number;
  r: number;
}

export interface CalibrationSegment {
  pointA: Point;
  pointB: Point;
  knownMiles: number;
}

export interface ScaleCalibration {
  /** Authoritative map scale in original image pixels per campaign mile. */
  pixelsPerMile: number;
  /** Optional last measured reference segment used to derive pixelsPerMile. */
  referenceSegment?: CalibrationSegment;
}

export interface HexGridConfig {
  visible: boolean;
  /** Flat-to-flat hex size in miles (Stage 2 default: 6 miles). */
  hexMiles: number;
  orientation: HexOrientation;
  /** Center of axial hex (0, 0) in original map image pixels. */
  originX: number;
  originY: number;
  /** Stroke opacity in [0, 1]. */
  opacity: number;
  /** CSS stroke color for grid edges. */
  color: string;
  /** Stroke width in screen CSS pixels. */
  lineWidth: number;
  /** Whether to draw axial (q, r) labels when zoomed in enough. */
  showCoordinates: boolean;
}

export interface HexMetrics {
  /** Distance between opposite flat edges (in image pixels). */
  flatToFlatPx: number;
  /** Circumradius — center to any vertex (in image pixels). */
  radiusPx: number;
  /** Distance between opposite vertices (in image pixels). */
  pointToPointPx: number;
}

const SQRT3 = Math.sqrt(3);

/**
 * Verified calibration for the 5800×6200 px Arrat map pair
 * (`hexless map.webp` vs `map with hexes.webp`):
 * - Flat-top 6-mile hexes
 * - Exact flat-to-flat height = 144.00 px -> 24.00 px/mile
 * - Origin (center of axial hex 0, 0) = (54.3, 122.0) px (mean residual ~0.30 px across full map)
 */
export const ARRAT_DEFAULT_CALIBRATION: ScaleCalibration = {
  pixelsPerMile: 24,
};

export const ARRAT_DEFAULT_HEX_GRID: HexGridConfig = {
  visible: true,
  hexMiles: 6,
  orientation: 'flat-top',
  originX: 54.3,
  originY: 122.0,
  opacity: 0.55,
  color: '#1f1a14',
  lineWidth: 1.25,
  showCoordinates: false,
};

export const MIN_PIXELS_PER_MILE = 0.5;
export const MAX_PIXELS_PER_MILE = 1000;

export function clampPixelsPerMile(value: number): number {
  if (!Number.isFinite(value)) {
    return ARRAT_DEFAULT_CALIBRATION.pixelsPerMile;
  }
  return Math.min(MAX_PIXELS_PER_MILE, Math.max(MIN_PIXELS_PER_MILE, value));
}

export function computeHexMetrics(hexMiles: number, pixelsPerMile: number): HexMetrics {
  const flatToFlatPx = Math.max(1e-6, hexMiles * pixelsPerMile);
  const radiusPx = flatToFlatPx / SQRT3;
  return {
    flatToFlatPx,
    radiusPx,
    pointToPointPx: radiusPx * 2,
  };
}

/**
 * Computes pixels-per-mile from a user-measured segment between two map image pixels
 * and its known real-world campaign distance in miles.
 */
export function computePixelsPerMileFromSegment(
  pointA: Point,
  pointB: Point,
  knownMiles: number,
): number {
  if (!Number.isFinite(knownMiles) || knownMiles <= 0) {
    throw new Error('Known distance must be a positive number of miles.');
  }
  const pixelDistance = Math.hypot(pointB.x - pointA.x, pointB.y - pointA.y);
  if (!Number.isFinite(pixelDistance) || pixelDistance < 1) {
    throw new Error('Calibration points must be at least 1 pixel apart.');
  }
  return clampPixelsPerMile(pixelDistance / knownMiles);
}

export function segmentDistancePx(pointA: Point, pointB: Point): number {
  return Math.hypot(pointB.x - pointA.x, pointB.y - pointA.y);
}

/**
 * Exact center of axial hex (q, r) in original map image pixel coordinates.
 */
export function hexToImagePoint(
  coord: AxialCoord,
  config: HexGridConfig,
  calibration: ScaleCalibration,
): Point {
  const { radiusPx } = computeHexMetrics(config.hexMiles, calibration.pixelsPerMile);
  if (config.orientation === 'flat-top') {
    const x = config.originX + radiusPx * (1.5 * coord.q);
    const y = config.originY + radiusPx * (SQRT3 * 0.5 * coord.q + SQRT3 * coord.r);
    return { x, y };
  }
  const x = config.originX + radiusPx * (SQRT3 * coord.q + SQRT3 * 0.5 * coord.r);
  const y = config.originY + radiusPx * (1.5 * coord.r);
  return { x, y };
}

/**
 * Standard cube-coordinate rounding for fractional axial hex coordinates.
 */
export function axialRound(fq: number, fr: number): AxialCoord {
  const fs = -fq - fr;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);

  const qDiff = Math.abs(rq - fq);
  const rDiff = Math.abs(rr - fr);
  const sDiff = Math.abs(rs - fs);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }

  // Normalize -0 to 0 for clean display and strict equality
  return {
    q: rq === 0 ? 0 : rq,
    r: rr === 0 ? 0 : rr,
  };
}

/**
 * Maps an original map image pixel coordinate to the containing axial hex (q, r).
 */
export function imagePointToHex(
  point: Point,
  config: HexGridConfig,
  calibration: ScaleCalibration,
): AxialCoord {
  const { radiusPx } = computeHexMetrics(config.hexMiles, calibration.pixelsPerMile);
  const dx = point.x - config.originX;
  const dy = point.y - config.originY;

  if (config.orientation === 'flat-top') {
    const fq = ((2 / 3) * dx) / radiusPx;
    const fr = ((-1 / 3) * dx + (SQRT3 / 3) * dy) / radiusPx;
    return axialRound(fq, fr);
  }

  const fq = ((SQRT3 / 3) * dx - (1 / 3) * dy) / radiusPx;
  const fr = ((2 / 3) * dy) / radiusPx;
  return axialRound(fq, fr);
}

/**
 * Returns the 6 corner vertices of axial hex (q, r) in original map image pixels.
 */
export function getHexVertices(
  coord: AxialCoord,
  config: HexGridConfig,
  calibration: ScaleCalibration,
): Point[] {
  const center = hexToImagePoint(coord, config, calibration);
  const { radiusPx } = computeHexMetrics(config.hexMiles, calibration.pixelsPerMile);
  const startAngleDeg = config.orientation === 'flat-top' ? 0 : -30;

  const vertices: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const rad = ((startAngleDeg + 60 * i) * Math.PI) / 180;
    vertices.push({
      x: center.x + radiusPx * Math.cos(rad),
      y: center.y + radiusPx * Math.sin(rad),
    });
  }
  return vertices;
}

export interface VisibleHexBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Enumerates all axial hexes whose bounding box intersects the visible portion of
 * the map image inside the current viewport. Keeps rendering bounded to visible hexes.
 */
export function getVisibleHexes(
  viewport: ViewportState,
  viewportSize: Size,
  imageSize: Size,
  config: HexGridConfig,
  calibration: ScaleCalibration,
): AxialCoord[] {
  if (
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    imageSize.width <= 0 ||
    imageSize.height <= 0 ||
    viewport.scale <= 0
  ) {
    return [];
  }

  const topLeft = screenToImage({ x: 0, y: 0 }, viewport);
  const bottomRight = screenToImage(
    { x: viewportSize.width, y: viewportSize.height },
    viewport,
  );

  const { radiusPx, flatToFlatPx } = computeHexMetrics(
    config.hexMiles,
    calibration.pixelsPerMile,
  );

  // Intersect viewport bounds with image bounds, padded by one hex radius so edge hexes render cleanly
  const minX = Math.max(0, topLeft.x) - radiusPx * 1.25;
  const maxX = Math.min(imageSize.width, bottomRight.x) + radiusPx * 1.25;
  const minY = Math.max(0, topLeft.y) - radiusPx * 1.25;
  const maxY = Math.min(imageSize.height, bottomRight.y) + radiusPx * 1.25;

  if (minX > maxX || minY > maxY) {
    return [];
  }

  const results: AxialCoord[] = [];

  if (config.orientation === 'flat-top') {
    const colStep = 1.5 * radiusPx;
    const minQ = Math.floor((minX - config.originX) / colStep) - 1;
    const maxQ = Math.ceil((maxX - config.originX) / colStep) + 1;

    for (let q = minQ; q <= maxQ; q++) {
      const cx = config.originX + q * colStep;
      if (cx + radiusPx < minX - radiusPx || cx - radiusPx > maxX + radiusPx) {
        continue;
      }
      const minR = Math.floor((minY - config.originY) / flatToFlatPx - 0.5 * q) - 1;
      const maxR = Math.ceil((maxY - config.originY) / flatToFlatPx - 0.5 * q) + 1;
      for (let r = minR; r <= maxR; r++) {
        results.push({ q, r });
      }
    }
    return results;
  }

  // Pointy-top enumeration
  const rowStep = 1.5 * radiusPx;
  const minR = Math.floor((minY - config.originY) / rowStep) - 1;
  const maxR = Math.ceil((maxY - config.originY) / rowStep) + 1;

  for (let r = minR; r <= maxR; r++) {
    const cy = config.originY + r * rowStep;
    if (cy + radiusPx < minY - radiusPx || cy - radiusPx > maxY + radiusPx) {
      continue;
    }
    const minQ = Math.floor((minX - config.originX) / flatToFlatPx - 0.5 * r) - 1;
    const maxQ = Math.ceil((maxX - config.originX) / flatToFlatPx - 0.5 * r) + 1;
    for (let q = minQ; q <= maxQ; q++) {
      results.push({ q, r });
    }
  }
  return results;
}

export function hexCoordEquals(a: AxialCoord | null | undefined, b: AxialCoord | null | undefined): boolean {
  if (!a || !b) return false;
  return a.q === b.q && a.r === b.r;
}

export function formatHexCoord(coord: AxialCoord): string {
  return `${coord.q}, ${coord.r}`;
}
