import { describe, expect, it } from 'vitest';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  axialRound,
  computePixelsPerMileFromSegment,
  hexToImagePoint,
  imagePointToHex,
  type HexGridConfig,
} from '../src/geometry/hexGrid';
import { findIntersectingHexes } from '../src/geometry/multiscale';
import {
  clampScale,
  computeZoomBounds,
  fitImageToViewport,
  screenToImage,
  zoomAtPoint,
  zoomByFactorAtPoint,
} from '../src/map/viewport';

describe('grid coordinates', () => {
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
      const origin = hexToImagePoint({ q: 0, r: 0 }, config, ARRAT_DEFAULT_CALIBRATION);
      const neighbor = hexToImagePoint({ q: 1, r: 0 }, config, ARRAT_DEFAULT_CALIBRATION);
      expect(computePixelsPerMileFromSegment(origin, neighbor, 6)).toBeCloseTo(24, 9);
      expect(() => computePixelsPerMileFromSegment(origin, origin, 6)).toThrow();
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
});

describe('multiscale geometry', () => {
  const configs: Array<{ label: string; cfg: HexGridConfig }> = [
    { label: 'flat-top', cfg: ARRAT_DEFAULT_HEX_GRID },
    {
      label: 'pointy-top',
      cfg: { ...ARRAT_DEFAULT_HEX_GRID, orientation: 'pointy-top', originX: 90, originY: 110 },
    },
  ];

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
});

describe('viewport', () => {
  const viewportSize = { width: 1200, height: 800 };
  const imageSize = { width: 4000, height: 3000 };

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
});
