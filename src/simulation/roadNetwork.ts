import { hexKey, type HexResolutionMiles } from '../campaign/hexData';
import { hexRoadPolyline, type HexRoadRecord } from '../campaign/hexRoads';
import { type SettlementRecord } from '../campaign/worldEntities';
import { imagePointToHex, segmentDistancePx, type HexGridConfig, type ScaleCalibration } from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import { polygonBoundingBox, type BoundingBox } from '../geometry/polygonIntersection';
import type { Point } from '../map/viewport';
import type { TradeRouteRecord } from './marketTypes';
import { computeTradeRoutePolyline } from './tradeRoutes';
import { findDirectDomainAtPoint, getTerritoryPiecePolygon, type DomainTerritoryPiece } from '../politics/domains';

const EPS = 1e-9;

type Road = TradeRouteRecord | HexRoadRecord;

interface Segment extends BoundingBox {
  road: Road;
  a: Point;
  b: Point;
  miles: number;
  cuts: number[];
}

function pointAt(s: Segment, t: number): Point {
  return { x: s.a.x + t * (s.b.x - s.a.x), y: s.a.y + t * (s.b.y - s.a.y) };
}

// Split a road at a crossing, including T junctions and collinear overlaps.
function cutAt(s: Segment, a: Point, b: Point) {
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
  const ex = b.x - a.x, ey = b.y - a.y;
  const ax = a.x - s.a.x, ay = a.y - s.a.y;
  const det = dx * ey - dy * ex;
  const cross = ax * dy - ay * dx;
  const add = (t: number) => { if (t > EPS && t < 1 - EPS) s.cuts.push(t); };
  if (Math.abs(det) <= EPS) {
    if (Math.abs(cross) > EPS) return;
    const squared = dx * dx + dy * dy;
    add((ax * dx + ay * dy) / squared);
    add(((ax + ex) * dx + (ay + ey) * dy) / squared);
  } else {
    const u = cross / det;
    if (u >= -EPS && u <= 1 + EPS) add((ax * ey - ay * ex) / det);
  }
}

// Sweep in x so only nearby roads, claims and town markers need exact tests.
function splitRoads(roads: Segment[], boundaries: Point[][]) {
  const shapes = boundaries.map(points => ({ ...polygonBoundingBox(points), points }))
    .sort((a, b) => a.minX - b.minX);
  const active = new Set<typeof shapes[number]>();
  roads.sort((a, b) => a.minX - b.minX);
  let next = 0;
  for (const [i, road] of roads.entries()) {
    for (let j = i + 1; j < roads.length; j++) {
      const other = roads[j]!;
      if (other.minX > road.maxX + EPS) break;
      if (other.minY > road.maxY + EPS || other.maxY < road.minY - EPS) continue;
      cutAt(road, other.a, other.b);
      cutAt(other, road.a, road.b);
    }
    while (next < shapes.length && shapes[next]!.minX <= road.maxX + EPS) active.add(shapes[next++]!);
    for (const shape of active) {
      if (shape.maxX < road.minX - EPS) {
        active.delete(shape);
        continue;
      }
      if (shape.minX > road.maxX + EPS || shape.minY > road.maxY + EPS || shape.maxY < road.minY - EPS) continue;
      const poly = shape.points;
      for (let k = 0; k < poly.length; k++) cutAt(road, poly[k]!, poly[(k + 1) % poly.length]!);
    }
  }
}

export interface RoadJunction {
  point: Point;
  links: RoadLink[];
}

interface RoadLink {
  to: RoadJunction;
  miles: number;
  road?: Road;
  domainId?: string;
}

function link(a: RoadJunction, b: RoadJunction, miles: number, road?: Road, domainId?: string) {
  if (a === b) return;
  a.links.push({ to: b, miles, road, domainId });
  b.links.push({ to: a, miles, road, domainId });
}

export interface RoadNetworkInput {
  settlements: readonly SettlementRecord[];
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  tradeRoutes?: readonly TradeRouteRecord[];
  hexRoads?: readonly HexRoadRecord[];
}

/** Shared physical network. The territory audit also needs exact boundary cuts and ownership. */
export function buildRoadNetwork(
  { settlements, hexGridConfig: grid, calibration: cal, tradeRoutes = [], hexRoads = [] }: RoadNetworkInput,
  territories?: readonly DomainTerritoryPiece[],
): Map<string, RoadJunction> {
  const result = new Map<string, RoadJunction>();
  if ((!tradeRoutes.length && !hexRoads.length) || !(cal.pixelsPerMile > 0)) return result;

  const nodes = new Map<string, RoadJunction>();
  function node(p: Point): RoadJunction {
    // The same analytic crossing computed from either segment can differ by roundoff.
    const key = `${Math.round(p.x * 1e6)},${Math.round(p.y * 1e6)}`;
    let value = nodes.get(key);
    if (!value) {
      value = { point: { x: p.x, y: p.y }, links: [] };
      nodes.set(key, value);
    }
    return value;
  }

  const roads: Segment[] = [];
  function addPath(points: Point[], road: Road) {
    const override = 'distanceMilesOverride' in road ? road.distanceMilesOverride : null;
    // Keep full precision at the 24 mi boundary. The market display rounds
    // whole routes to tenths, which would accumulate across junctions.
    let pixelsPerMile = cal.pixelsPerMile;
    if (override && override > 0) {
      let length = 0;
      for (let i = 1; i < points.length; i++) length += segmentDistancePx(points[i - 1]!, points[i]!);
      pixelsPerMile = length / override;
    }
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const leg = segmentDistancePx(a, b);
      if (leg > EPS) roads.push({ road, a, b, miles: leg / pixelsPerMile, cuts: [0, 1], ...polygonBoundingBox([a, b]) });
    }
  }

  const byId = new Map(settlements.map(s => [s.id, s]));
  for (const route of [...tradeRoutes].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!route.isActive || (route.mode !== 'road' && route.mode !== 'trail')) continue;
    addPath(computeTradeRoutePolyline(route, byId), route);
  }

  // A settlement anywhere in a road cell joins that hex's center. This also
  // connects older settlement-based roads to independently drawn hex roads.
  const centers = new Map<HexResolutionMiles, Map<string, RoadJunction>>();
  for (const road of [...hexRoads].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!road.isActive) continue;
    const path = hexRoadPolyline(road, grid, cal);
    addPath(path, road);
    let cells = centers.get(road.resolution);
    if (!cells) {
      cells = new Map();
      centers.set(road.resolution, cells);
    }
    road.hexes.forEach((coord, i) => cells.set(hexKey(coord), node(path[i]!)));
  }
  if (!roads.length) return result;
  for (const [resolution, cells] of centers) {
    const cfg = gridConfigForResolution(grid, resolution);
    for (const settlement of settlements) {
      const center = cells.get(hexKey(imagePointToHex(settlement, cfg, cal)));
      if (center) link(center, node(settlement), 0);
    }
  }

  // Ownership is constant inside each open interval. Resolving its midpoint
  // honors split hexes and finer claims without counting a corner touch.
  const boundaries = territories?.map(piece => getTerritoryPiecePolygon(piece, grid, cal)) ?? [];
  // Include villages and keeps along a route, even without explicit waypoints.
  for (const settlement of settlements) boundaries.push([settlement]);
  splitRoads(roads, boundaries);
  for (const segment of roads) {
    segment.cuts.sort((a, b) => a - b);
    let start = 0;
    for (const end of segment.cuts) {
      if (end - start <= EPS) continue;
      const owner = territories && findDirectDomainAtPoint(pointAt(segment, (start + end) / 2), territories, grid, cal);
      link(node(pointAt(segment, start)), node(pointAt(segment, end)), segment.miles * (end - start), segment.road, owner?.domainId);
      start = end;
    }
  }

  for (const settlement of settlements) {
    const junction = node(settlement);
    if (junction.links.length) result.set(settlement.id, junction);
  }
  return result;
}

interface RoadPath {
  miles: number;
  sourceId: string;
  previous?: RoadJunction;
  via?: Road;
}

/** Bounded shortest paths. Revisit a junction only when its distance improves. */
export function shortestRoadPaths(
  sources: ReadonlyMap<string, RoadJunction>,
  limit: number,
): Map<RoadJunction, RoadPath> {
  const paths = new Map<RoadJunction, RoadPath>();
  const queue = new Set<RoadJunction>();
  for (const [sourceId, source] of sources) {
    if (paths.has(source)) continue;
    paths.set(source, { sourceId, miles: 0 });
    queue.add(source);
  }
  for (const here of queue) {
    queue.delete(here);
    const path = paths.get(here)!;
    for (const { to, miles, road } of here.links) {
      const distance = path.miles + miles;
      if (distance > limit + EPS || distance >= (paths.get(to)?.miles ?? Infinity) - EPS) continue;
      paths.set(to, { sourceId: path.sourceId, miles: distance, previous: here, via: road });
      queue.add(to);
    }
  }
  return paths;
}
