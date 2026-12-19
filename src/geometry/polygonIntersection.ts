import type { Point } from '../map/viewport';

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type HexSplitAxis =
  | 'horizontal'
  | 'vertical'
  | 'diag-ne-sw'
  | 'diag-nw-se';

export type HexHalfSide = 'negative' | 'positive';

export type HexPartSelector =
  | { kind: 'full' }
  | { kind: 'half'; axis: HexSplitAxis; side: HexHalfSide };

const EPSILON = 1e-9;

export function polygonBoundingBox(poly: readonly Point[]): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of poly) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return { minX, minY, maxX, maxY };
}

export function boxesOverlap(a: BoundingBox, b: BoundingBox): boolean {
  return (
    a.maxX > b.minX + EPSILON &&
    b.maxX > a.minX + EPSILON &&
    a.maxY > b.minY + EPSILON &&
    b.maxY > a.minY + EPSILON
  );
}

/**
 * Signed area of a simple polygon (positive for counter-clockwise in standard Y-up,
 * or clockwise in screen Y-down).
 */
export function signedPolygonArea(poly: readonly Point[]): number {
  const n = poly.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return 0.5 * sum;
}

export function polygonArea(poly: readonly Point[]): number {
  return Math.abs(signedPolygonArea(poly));
}

/** Area centroid of a clipped polygon. Repeated vertices contribute zero area. */
export function polygonCentroid(poly: readonly Point[]): Point {
  const origin = poly[0];
  if (!origin) return { x: 0, y: 0 };
  // Triangulate relative to a local origin to avoid large map-coordinate products.
  let weight = 0;
  let x = 0;
  let y = 0;
  for (let i = 1; i + 1 < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[i + 1]!;
    const area2 = (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
    weight += area2;
    x += (origin.x + a.x + b.x) * area2;
    y += (origin.y + a.y + b.y) * area2;
  }
  if (Math.abs(weight) <= EPSILON) return { ...origin };
  return { x: x / (3 * weight), y: y / (3 * weight) };
}

function ensurePositiveWinding(poly: readonly Point[]): Point[] {
  if (signedPolygonArea(poly) >= 0) {
    return poly.slice();
  }
  return poly.slice().reverse();
}

/**
 * Clips a convex polygon against an oriented half-plane defined by point `origin`
 * and unit-like inward normal `(nx, ny)` keeping all points with
 * `(p - origin) · normal >= 0`.
 */
export function clipConvexPolygonByHalfPlane(
  subject: readonly Point[],
  origin: Point,
  nx: number,
  ny: number,
): Point[] {
  if (subject.length < 3) return [];

  const evalSide = (p: Point): number => (p.x - origin.x) * nx + (p.y - origin.y) * ny;

  const output: Point[] = [];
  const count = subject.length;
  for (let i = 0; i < count; i++) {
    const curr = subject[i]!;
    const prev = subject[(i + count - 1) % count]!;
    const currVal = evalSide(curr);
    const prevVal = evalSide(prev);
    const currInside = currVal >= -EPSILON;
    const prevInside = prevVal >= -EPSILON;

    if (currInside !== prevInside) {
      const denom = prevVal - currVal;
      if (Math.abs(denom) > EPSILON) {
        const t = prevVal / denom;
        output.push({
          x: prev.x + t * (curr.x - prev.x),
          y: prev.y + t * (curr.y - prev.y),
        });
      }
    }
    if (currInside) {
      output.push(curr);
    }
  }

  return output.length >= 3 ? output : [];
}

/**
 * Exact Sutherland–Hodgman intersection of two convex polygons (such as hexes at
 * different non-nesting resolutions or half-hex territory pieces).
 */
export function clipConvexPolygon(
  subject: readonly Point[],
  clip: readonly Point[],
): Point[] {
  if (subject.length < 3 || clip.length < 3) return [];

  const clipCCW = ensurePositiveWinding(clip);
  let output = ensurePositiveWinding(subject);

  for (let i = 0; i < clipCCW.length; i++) {
    if (output.length < 3) return [];
    const edgeStart = clipCCW[i]!;
    const edgeEnd = clipCCW[(i + 1) % clipCCW.length]!;
    const ex = edgeEnd.x - edgeStart.x;
    const ey = edgeEnd.y - edgeStart.y;
    // Inward normal for positive-signed-area winding is (-ey, ex)
    output = clipConvexPolygonByHalfPlane(output, edgeStart, -ey, ex);
  }

  return output;
}

export function polygonIntersectionArea(
  polyA: readonly Point[],
  polyB: readonly Point[],
): number {
  if (polyA.length < 3 || polyB.length < 3) return 0;
  if (!boxesOverlap(polygonBoundingBox(polyA), polygonBoundingBox(polyB))) {
    return 0;
  }
  const clipped = clipConvexPolygon(polyA, polyB);
  return polygonArea(clipped);
}

/**
 * Axis normal vectors (in screen/image coordinates where +X is East, +Y is South)
 * passing through the hex center for exact 50/50 half-hex splits:
 * - 'horizontal': cut along E–W line -> 'negative' = North (top), 'positive' = South (bottom)
 * - 'vertical':   cut along N–S line -> 'negative' = West (left), 'positive' = East (right)
 * - 'diag-ne-sw': cut along 60°/240° SW–NE axis -> 'negative' = NW, 'positive' = SE
 * - 'diag-nw-se': cut along 120°/300° NW–SE axis -> 'negative' = SW, 'positive' = NE
 */
export function getSplitAxisNormal(axis: HexSplitAxis): Point {
  const sin60 = Math.sqrt(3) / 2;
  const cos60 = 0.5;
  switch (axis) {
    case 'horizontal':
      return { x: 0, y: 1 };
    case 'vertical':
      return { x: 1, y: 0 };
    case 'diag-ne-sw':
      // Line direction (+cos60, -sin60) [NE]; normal pointing SE is (+sin60, +cos60)
      return { x: sin60, y: cos60 };
    case 'diag-nw-se':
      // Line direction (+cos60, +sin60) [SE]; normal pointing NE is (+sin60, -cos60)
      return { x: sin60, y: -cos60 };
  }
}

/**
 * Splits any regular hex polygon into an exact 50% area convex half-hex polygon
 * along a horizontal, vertical, or diagonal axis through its center.
 */
export function getHexPartPolygon(
  fullHexVertices: readonly Point[],
  center: Point,
  part: HexPartSelector,
): Point[] {
  if (part.kind === 'full') {
    return fullHexVertices.slice();
  }
  const normal = getSplitAxisNormal(part.axis);
  const sign = part.side === 'positive' ? 1 : -1;
  return clipConvexPolygonByHalfPlane(
    fullHexVertices,
    center,
    normal.x * sign,
    normal.y * sign,
  );
}

/**
 * Returns true if `point` lies inside or on the boundary of convex polygon `poly`
 * (works regardless of CW or CCW vertex winding).
 */
export function isPointInConvexPolygon(
  point: Point,
  poly: readonly Point[],
  eps = 1e-6,
): boolean {
  if (poly.length < 3) return false;
  let hasPos = false;
  let hasNeg = false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (cross > eps) hasPos = true;
    else if (cross < -eps) hasNeg = true;
    if (hasPos && hasNeg) return false;
  }
  return true;
}
