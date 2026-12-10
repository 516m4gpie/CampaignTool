import { describe, expect, it } from 'vitest';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  axialRound,
  computeHexMetrics,
  computePixelsPerMileFromSegment,
  getHexVertices,
  getVisibleHexes,
  hexToImagePoint,
  imagePointToHex,
  type HexGridConfig,
} from '../src/geometry/hexGrid';
import { centerImageAtScale, fitImageToViewport } from '../src/map/viewport';

describe('hex grid geometry and scale calibration', () => {
  it('computes exact metrics for the Arrat 6-mile preset (24 px/mi = 144 px flat-to-flat)', () => {
    const metrics = computeHexMetrics(
      ARRAT_DEFAULT_HEX_GRID.hexMiles,
      ARRAT_DEFAULT_CALIBRATION.pixelsPerMile,
    );
    expect(metrics.flatToFlatPx).toBeCloseTo(144, 9);
    expect(metrics.radiusPx).toBeCloseTo(144 / Math.sqrt(3), 9);
    expect(metrics.pointToPointPx).toBeCloseTo((2 * 144) / Math.sqrt(3), 9);
  });

  it('round-trips axial coordinates to image pixels and back for both orientations', () => {
    const configs: HexGridConfig[] = [
      ARRAT_DEFAULT_HEX_GRID,
      { ...ARRAT_DEFAULT_HEX_GRID, orientation: 'pointy-top', originX: 120, originY: 85 },
    ];
    const samples = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
      { q: 0, r: 1 },
      { q: -3, r: 5 },
      { q: 22, r: -11 },
      { q: 45, r: 20 },
    ];

    for (const config of configs) {
      for (const coord of samples) {
        const center = hexToImagePoint(coord, config, ARRAT_DEFAULT_CALIBRATION);
        expect(imagePointToHex(center, config, ARRAT_DEFAULT_CALIBRATION)).toEqual(coord);

        // Off-center point well inside hex still maps to the same axial coordinate
        const nudged = { x: center.x + 15, y: center.y - 12 };
        expect(imagePointToHex(nudged, config, ARRAT_DEFAULT_CALIBRATION)).toEqual(coord);
      }
    }
  });

  it('produces regular hexagon vertices matching flat-to-flat distance and Arrat horizontal edge rows', () => {
    const vertices = getHexVertices(
      { q: 0, r: 0 },
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(vertices).toHaveLength(6);

    const ys = vertices.map((v) => v.y);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    // Flat-to-flat height is exact 144 px, top edge at y=50, bottom edge at y=194
    expect(maxY - minY).toBeCloseTo(144, 9);
    expect(minY).toBeCloseTo(50, 9);
    expect(maxY).toBeCloseTo(194, 9);

    // Every edge has equal length = radiusPx
    const { radiusPx } = computeHexMetrics(6, 24);
    for (let i = 0; i < 6; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % 6];
      expect(Math.hypot(b!.x - a!.x, b!.y - a!.y)).toBeCloseTo(radiusPx, 8);
    }
  });

  it('places adjacent flat-top hexes at exact 1.5*R column spacing and 144 px row spacing', () => {
    const c00 = hexToImagePoint({ q: 0, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const c01 = hexToImagePoint({ q: 0, r: 1 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const c10 = hexToImagePoint({ q: 1, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);

    expect(c01.x - c00.x).toBeCloseTo(0, 9);
    expect(c01.y - c00.y).toBeCloseTo(144, 9);
    expect(c10.x - c00.x).toBeCloseTo(72 * Math.sqrt(3), 9);
    expect(c10.y - c00.y).toBeCloseTo(72, 9);
  });

  it('computes pixels-per-mile accurately from a two-point calibration segment and rejects invalid input', () => {
    // 10 six-mile hexes vertically = 60 miles = 1440 px -> 24 px/mi
    const ppm = computePixelsPerMileFromSegment({ x: 100, y: 50 }, { x: 100, y: 1490 }, 60);
    expect(ppm).toBeCloseTo(24, 9);

    // Diagonal 3-4-5 triangle: 500 px over 20 miles = 25 px/mi
    const diag = computePixelsPerMileFromSegment({ x: 10, y: 20 }, { x: 310, y: 420 }, 20);
    expect(diag).toBeCloseTo(25, 9);

    expect(() => computePixelsPerMileFromSegment({ x: 0, y: 0 }, { x: 100, y: 0 }, 0)).toThrow();
    expect(() => computePixelsPerMileFromSegment({ x: 0, y: 0 }, { x: 100, y: 0 }, -5)).toThrow();
    expect(() => computePixelsPerMileFromSegment({ x: 50, y: 50 }, { x: 50.2, y: 50.2 }, 6)).toThrow();
  });

  it('culls visible hexes tightly when zoomed into the 5800x6200 map', () => {
    const viewportSize = { width: 1280, height: 800 };
    const imageSize = { width: 5800, height: 6200 };

    // Overview fit covers the whole map (~47 * 44 ≈ 2100–2500 hexes with 1-hex margin)
    const fitVp = fitImageToViewport(viewportSize, imageSize);
    const allVisible = getVisibleHexes(
      fitVp,
      viewportSize,
      imageSize,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(allVisible.length).toBeGreaterThan(1800);
    expect(allVisible.length).toBeLessThan(3500);

    // Zoomed in 200% at center only enumerates a small subset (~50-150 hexes)
    const zoomedVp = centerImageAtScale(viewportSize, imageSize, 2);
    const zoomedVisible = getVisibleHexes(
      zoomedVp,
      viewportSize,
      imageSize,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(zoomedVisible.length).toBeGreaterThan(15);
    expect(zoomedVisible.length).toBeLessThan(200);

    // Pointy-top also enumerates cleanly
    const pointyVisible = getVisibleHexes(
      zoomedVp,
      viewportSize,
      imageSize,
      { ...ARRAT_DEFAULT_HEX_GRID, orientation: 'pointy-top' },
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(pointyVisible.length).toBeGreaterThan(15);
    expect(pointyVisible.length).toBeLessThan(200);
  });

  it('normalizes -0 in axialRound output', () => {
    const rounded = axialRound(-0.0001, -0.0001);
    expect(Object.is(rounded.q, 0)).toBe(true);
    expect(Object.is(rounded.r, 0)).toBe(true);
  });
});
