import { describe, expect, it } from 'vitest';
import {
  createEmptyMultiscaleLayers,
  hasAnyKeys,
  setHexCivilizedStatus,
  updateHexRecords,
} from '../src/campaign/hexData';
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
import {
  findFineOverridesInHex,
  findIntersectingHexes,
  resolveHexAtResolution,
  resolveOverlayRecordFast,
} from '../src/geometry/multiscale';
import {
  getHexPartPolygon,
  polygonArea,
  polygonIntersectionArea,
  type HexSplitAxis,
} from '../src/geometry/polygonIntersection';
import {
  centerImageAtScale,
  clampPan,
  clampScale,
  computeFitScale,
  computeVisibleImageRect,
  computeZoomBounds,
  fitImageToViewport,
  imageToScreen,
  isPointInsideImage,
  panViewport,
  preserveCenterOnResize,
  screenToImage,
  zoomAtPoint,
  zoomByFactorAtPoint,
} from '../src/map/viewport';
import { makeHex } from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;

describe('grid coordinates', () => {
  it('matches Arrat distances, vertices and neighboring centers', () => {
    const metrics = computeHexMetrics(ARRAT_DEFAULT_HEX_GRID.hexMiles, ARRAT_DEFAULT_CALIBRATION.pixelsPerMile);
    expect(metrics.flatToFlatPx).toBeCloseTo(144, 9);
    expect(metrics.radiusPx).toBeCloseTo(144 / Math.sqrt(3), 9);
    expect(metrics.pointToPointPx).toBeCloseTo((2 * 144) / Math.sqrt(3), 9);
    const vertices = getHexVertices({ q: 0, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    expect(vertices).toHaveLength(6);

    const ys = vertices.map((v) => v.y);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    // Flat-to-flat height is exact 144 px, top edge at y=50, bottom edge at y=194
    expect(maxY - minY).toBeCloseTo(144, 9);
    expect(minY).toBeCloseTo(50, 9);
    expect(maxY).toBeCloseTo(194, 9);

    // Every edge has equal length = radiusPx
    const { radiusPx } = metrics;
    for (let i = 0; i < 6; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % 6];
      expect(Math.hypot(b!.x - a!.x, b!.y - a!.y)).toBeCloseTo(radiusPx, 8);
    }
    const c00 = hexToImagePoint({ q: 0, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const c01 = hexToImagePoint({ q: 0, r: 1 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const c10 = hexToImagePoint({ q: 1, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);

    expect(c01.x - c00.x).toBeCloseTo(0, 9);
    expect(c01.y - c00.y).toBeCloseTo(144, 9);
    expect(c10.x - c00.x).toBeCloseTo(72 * Math.sqrt(3), 9);
    expect(c10.y - c00.y).toBeCloseTo(72, 9);
  });

  it('round-trips both orientations and normalizes signed zero', () => {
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
    const rounded = axialRound(-0.0001, -0.0001);
    expect(Object.is(rounded.q, 0)).toBe(true);
    expect(Object.is(rounded.r, 0)).toBe(true);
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
});

describe('multiscale geometry', () => {
  const configs: Array<{ label: string; cfg: HexGridConfig }> = [
    { label: 'flat-top', cfg: ARRAT_DEFAULT_HEX_GRID },
    {
      label: 'pointy-top',
      cfg: { ...ARRAT_DEFAULT_HEX_GRID, orientation: 'pointy-top', originX: 90, originY: 110 },
    },
  ];

  const axes: HexSplitAxis[] = ['horizontal', 'vertical', 'diag-ne-sw', 'diag-nw-se'];

  it('conserves intersected area, including six partial neighbors', () => {
    const pairs: Array<[6 | 3 | 1, 6 | 3 | 1]> = [
      [6, 3],
      [3, 6],
      [6, 1],
      [1, 6],
      [3, 1],
      [1, 3],
    ];

    for (const { cfg } of configs) {
      for (const [srcRes, dstRes] of pairs) {
        const overlaps = findIntersectingHexes({ q: 5, r: 4 }, srcRes, dstRes, cfg, ARRAT_DEFAULT_CALIBRATION);
        expect(overlaps.length).toBeGreaterThan(0);

        const totalSourceFrac = overlaps.reduce((acc, ov) => acc + ov.sourceFraction, 0);
        expect(totalSourceFrac).toBeCloseTo(1.0, 9);

        // Expected ratio of areas: (srcRes / dstRes)^2 equals sum of targetFractions
        const totalTargetFrac = overlaps.reduce((acc, ov) => acc + ov.targetFraction, 0);
        const expectedAreaRatio = (srcRes / dstRes) ** 2;
        expect(totalTargetFrac).toBeCloseTo(expectedAreaRatio, 8);
      }
    }
    const overlaps = findIntersectingHexes(
      { q: 0, r: 0 },
      6,
      3,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(overlaps).toHaveLength(7);
    // Centered 3-mile hex (0,0) covers exact 25% of 6-mile hex (100% of itself)
    expect(overlaps[0]!.coord).toEqual({ q: 0, r: 0 });
    expect(overlaps[0]!.sourceFraction).toBeCloseTo(0.25, 9);
    expect(overlaps[0]!.targetFraction).toBeCloseTo(1.0, 9);
    // 6 surrounding 3-mile hexes each cover exact 12.5% of 6-mile hex (50% of themselves)
    for (let i = 1; i < 7; i++) {
      expect(overlaps[i]!.sourceFraction).toBeCloseTo(0.125, 9);
      expect(overlaps[i]!.targetFraction).toBeCloseTo(0.5, 9);
    }
  });

  it('splits any regular hex into two exact 50% complementary convex halves with zero overlap', () => {
    const coord = { q: 3, r: 2 };
    const fullVerts = getHexVertices(coord, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const center = hexToImagePoint(coord, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const fullArea = polygonArea(fullVerts);

    for (const axis of axes) {
      const negHalf = getHexPartPolygon(fullVerts, center, { kind: 'half', axis, side: 'negative' });
      const posHalf = getHexPartPolygon(fullVerts, center, { kind: 'half', axis, side: 'positive' });

      const negArea = polygonArea(negHalf);
      const posArea = polygonArea(posHalf);
      const overlap = polygonIntersectionArea(negHalf, posHalf);

      expect(negArea / fullArea).toBeCloseTo(0.5, 9);
      expect(posArea / fullArea).toBeCloseTo(0.5, 9);
      expect(overlap).toBeCloseTo(0, 9);
    }
  });

  it('inherits regional 6-mile data at 3-mile and 1-mile without duplicating data, and respects fine overrides', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi = updateHexRecords(layers.hexes6mi, [{ q: 0, r: 0 }], (r) => ({
      ...setHexCivilizedStatus(r, true),
      hasRiver: true,
      tags: ['river-valley'],
    }));

    // Unedited 3-mile hex (0, 0) inherits directly from 6-mile (0, 0)
    const center3 = resolveHexAtResolution(
      { q: 0, r: 0 },
      3,
      layers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(center3.provenance).toBe('inherited');
    expect(center3.record.civilized).toBe(true);
    expect(center3.record.terrain).toBe('farmland');
    expect(center3.record.hasRiver).toBe(true);
    expect(center3.straddlesBoundary).toBe(false);
    expect(layers.hexes3mi['0,0']).toBeUndefined(); // not duplicated!

    // Edge-straddling 3-mile hex (1, 0) reports exact 50/50 split between two 6-mile hexes
    const straddle3 = resolveHexAtResolution(
      { q: 1, r: 0 },
      3,
      layers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(straddle3.straddlesBoundary).toBe(true);
    expect(straddle3.parentOverlaps).toHaveLength(2);
    expect(straddle3.parentOverlaps[0]!.sourceFraction).toBeCloseTo(0.5, 9);
    expect(straddle3.parentOverlaps[1]!.sourceFraction).toBeCloseTo(0.5, 9);

    // Adding a 1-mile fine override (e.g. a knightly forest estate) overrides ONLY that 1-mile hex
    layers.hexes1mi = updateHexRecords(layers.hexes1mi, [{ q: 0, r: 0 }], (r) => ({
      ...r,
      name: 'Knightly Copse',
      civilized: true,
      terrain: 'forest',
    }));

    const fine1 = resolveHexAtResolution(
      { q: 0, r: 0 },
      1,
      layers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(fine1.provenance).toBe('direct');
    expect(fine1.record.terrain).toBe('forest');
    expect(fine1.record.name).toBe('Knightly Copse');

    // Underlying 6-mile hex (0, 0) remains intact as farmland AND surfaces the 1-mile override!
    const parent6 = resolveHexAtResolution(
      { q: 0, r: 0 },
      6,
      layers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
    );
    expect(parent6.provenance).toBe('direct');
    expect(parent6.record.terrain).toBe('farmland');
    expect(parent6.fineOverrides).toHaveLength(1);
    expect(parent6.fineOverrides[0]!.resolutionMiles).toBe(1);
    expect(parent6.fineOverrides[0]!.sourceFraction).toBeCloseTo(1 / 36, 9);
  });

  it('uses the same center parent for inspection and rendering while reporting boundary differences', () => {
    const layers = createEmptyMultiscaleLayers();
    const coord3 = { q: 1, r: 0 };

    const unsetView = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(unsetView.straddlesBoundary).toBe(false);

    const p0 = makeHex(0, 0, { terrain: 'forest' });
    const p1 = makeHex(1, 0, { terrain: 'forest' });
    layers.hexes6mi['0,0'] = p0;
    layers.hexes6mi['1,0'] = p1;
    const sameParentsView = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(sameParentsView.straddlesBoundary).toBe(false);

    layers.hexes6mi['1,0'] = makeHex(1, 0, { terrain: 'mountains' });
    const diffParentsView = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    const fastRec = resolveOverlayRecordFast(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(diffParentsView.straddlesBoundary).toBe(true);
    expect(fastRec).not.toBeNull();
    expect(diffParentsView.record.terrain).toBe(fastRec!.record.terrain);

    // One populated neighbor cannot supply geography across a 50/50 boundary.
    delete layers.hexes6mi[fastRec!.record.id];
    const sparse = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(sparse).toMatchObject({ provenance: 'empty', straddlesBoundary: true, record: { terrain: null } });
    expect(sparse.parentOverlaps.filter((ov) => ov.record)).toHaveLength(1);
    expect(resolveOverlayRecordFast(coord3, 3, layers, BASE_GRID, CALIBRATION)).toBeNull();

    layers.hexes3mi['1,0'] = makeHex(1, 0, { terrain: null, hasRiver: true });
    const direct = resolveHexAtResolution(coord3, 3, layers, BASE_GRID, CALIBRATION);
    expect(direct.record).toMatchObject({ terrain: null, hasRiver: true });
    expect(direct.record).toEqual(resolveOverlayRecordFast(coord3, 3, layers, BASE_GRID, CALIBRATION)?.record);
  });

  it('indexes only intersecting, populated fine overrides', () => {
    const layers = createEmptyMultiscaleLayers();
    expect(hasAnyKeys(layers.hexes3mi)).toBe(false);
    layers.hexes3mi['0,0'] = makeHex(0, 0, { terrain: 'hills' });
    layers.hexes1mi['0,0'] = makeHex(0, 0, { terrain: 'farmland' });
    layers.hexes1mi['40,40'] = makeHex(40, 40, { terrain: 'marsh' });

    expect(hasAnyKeys(layers.hexes3mi)).toBe(true);
    const overrides = findFineOverridesInHex({ q: 0, r: 0 }, 6, layers, BASE_GRID, CALIBRATION);
    expect(overrides.some((o) => o.resolutionMiles === 3 && o.key === '0,0')).toBe(true);
    expect(overrides.some((o) => o.resolutionMiles === 1 && o.key === '0,0')).toBe(true);
    expect(overrides.some((o) => o.key === '40,40')).toBe(false);
  });
});

describe('viewport', () => {
  const viewportSize = { width: 1200, height: 800 };
  const imageSize = { width: 4000, height: 3000 };

  it('centers a padded image and round-trips screen coordinates', () => {
    const offsetView = { offsetX: -240.5, offsetY: 112.25, scale: 1.75 };
    const original = { x: 1234.5, y: 890.25 };
    const screen = imageToScreen(original, offsetView);
    const back = screenToImage(screen, offsetView);
    expect(back.x).toBeCloseTo(original.x, 9);
    expect(back.y).toBeCloseTo(original.y, 9);
    const vp = fitImageToViewport(viewportSize, imageSize, 40);
    const expectedScale = Math.min((1200 - 80) / 4000, (800 - 80) / 3000);
    expect(vp.scale).toBeCloseTo(expectedScale, 9);

    const topLeft = imageToScreen({ x: 0, y: 0 }, vp);
    const bottomRight = imageToScreen({ x: imageSize.width, y: imageSize.height }, vp);
    expect(topLeft.x).toBeGreaterThanOrEqual(40 - 1e-6);
    expect(topLeft.y).toBeGreaterThanOrEqual(40 - 1e-6);
    expect(bottomRight.x).toBeLessThanOrEqual(viewportSize.width - 40 + 1e-6);
    expect(bottomRight.y).toBeLessThanOrEqual(viewportSize.height - 40 + 1e-6);

    // Centered horizontally and vertically
    expect(topLeft.x + bottomRight.x).toBeCloseTo(viewportSize.width, 6);
    expect(topLeft.y + bottomRight.y).toBeCloseTo(viewportSize.height, 6);
  });

  it('keeps the cursor anchored and clamps zoom to the computed limits', () => {
    const initial = fitImageToViewport(viewportSize, imageSize);
    const bounds = computeZoomBounds(viewportSize, imageSize);
    const anchorScreen = { x: 740, y: 310 };
    const imageBefore = screenToImage(anchorScreen, initial);

    const zoomedIn = zoomByFactorAtPoint(initial, 2.5, anchorScreen, bounds);
    const imageAfter = screenToImage(anchorScreen, zoomedIn);

    expect(zoomedIn.scale).toBeCloseTo(initial.scale * 2.5, 9);
    expect(imageAfter.x).toBeCloseTo(imageBefore.x, 8);
    expect(imageAfter.y).toBeCloseTo(imageBefore.y, 8);

    expect(clampScale(0.0001, bounds)).toBe(bounds.minScale);
    expect(clampScale(9999, bounds)).toBe(bounds.maxScale);
    expect(clampScale(Number.NaN, bounds)).toBe(bounds.minScale);

    const clampedMax = zoomAtPoint(initial, 9999, { x: 600, y: 400 }, bounds);
    expect(clampedMax.scale).toBe(bounds.maxScale);
  });

  it('preserves the center on resize and clamps extreme pans', () => {
    const initial = centerImageAtScale(viewportSize, imageSize, 1);
    const moved = panViewport(initial, 150, -90, viewportSize, imageSize);
    expect(moved.offsetX).toBe(initial.offsetX + 150);
    expect(moved.offsetY).toBe(initial.offsetY - 90);

    // Attempt extreme pan far off to the right and bottom
    const extreme = clampPan({ scale: 1, offsetX: 50_000, offsetY: -50_000 }, viewportSize, imageSize, 72);
    const leftEdge = imageToScreen({ x: 0, y: 0 }, extreme).x;
    const bottomEdge = imageToScreen({ x: 0, y: imageSize.height }, extreme).y;
    expect(leftEdge).toBeLessThanOrEqual(viewportSize.width - 72 + 1e-6);
    expect(bottomEdge).toBeGreaterThanOrEqual(72 - 1e-6);

    const centerImageBefore = screenToImage({ x: viewportSize.width / 2, y: viewportSize.height / 2 }, initial);

    const resizedSize = { width: 1600, height: 900 };
    const afterResize = preserveCenterOnResize(initial, viewportSize, resizedSize, imageSize);
    const centerImageAfter = screenToImage({ x: resizedSize.width / 2, y: resizedSize.height / 2 }, afterResize);

    expect(centerImageAfter.x).toBeCloseTo(centerImageBefore.x, 8);
    expect(centerImageAfter.y).toBeCloseTo(centerImageBefore.y, 8);

    const smallImage = { width: 1000, height: 1000 };
    const smallSize = { width: 200, height: 200 };
    const largeSize = { width: 1600, height: 1600 };
    const smallBounds = computeZoomBounds(smallSize, smallImage);
    const largeBounds = computeZoomBounds(largeSize, smallImage);
    const resized = preserveCenterOnResize(
      { scale: smallBounds.minScale, offsetX: 0, offsetY: 0 },
      smallSize,
      largeSize,
      smallImage,
    );
    expect(resized.scale).toBeGreaterThanOrEqual(largeBounds.minScale);
    expect(resized.scale).toBeLessThanOrEqual(largeBounds.maxScale);
  });
  it('clips drawing to image bounds even with degenerate dimensions', () => {
    expect(computeFitScale({ width: 0, height: 0 }, imageSize)).toBe(1);
    expect(isPointInsideImage({ x: 0, y: 0 }, imageSize)).toBe(true);
    expect(isPointInsideImage({ x: 4000, y: 3000 }, imageSize)).toBe(true);
    expect(isPointInsideImage({ x: -0.1, y: 10 }, imageSize)).toBe(false);
    expect(isPointInsideImage({ x: 4001, y: 10 }, imageSize)).toBe(false);
    const largeMap = { width: 5800, height: 6200 };

    // Overview fit: full image visible, does not cover whole viewport
    const fitted = fitImageToViewport(viewportSize, largeMap);
    const fullRect = computeVisibleImageRect(fitted, viewportSize, largeMap);
    expect(fullRect).not.toBeNull();
    expect(fullRect!).toMatchObject({ sx: 0, sy: 0, sw: 5800, sh: 6200, coversViewport: false });

    // Zoomed in 200% at center: only ~602x402 source pixels drawn, covers entire viewport
    const zoomed = centerImageAtScale(viewportSize, largeMap, 2);
    const cropped = computeVisibleImageRect(zoomed, viewportSize, largeMap);
    expect(cropped).not.toBeNull();
    expect(cropped!.coversViewport).toBe(true);
    expect(cropped!.sw).toBeLessThan(700);
    expect(cropped!.sh).toBeLessThan(500);
    // Destination rect still aligns exactly with imageToScreen(sx, sy)
    const mapped = imageToScreen({ x: cropped!.sx, y: cropped!.sy }, zoomed);
    expect(cropped!.dx).toBeCloseTo(mapped.x, 9);
    expect(cropped!.dy).toBeCloseTo(mapped.y, 9);

    // Completely off-screen returns null
    const offscreen = computeVisibleImageRect({ scale: 1, offsetX: 5000, offsetY: 5000 }, viewportSize, largeMap);
    expect(offscreen).toBeNull();
  });
});
