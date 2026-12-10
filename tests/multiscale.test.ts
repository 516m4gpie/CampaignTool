import { describe, expect, it } from 'vitest';
import {
  createEmptyMultiscaleLayers,
  setHexCivilizedStatus,
  updateHexRecords,
} from '../src/campaign/hexData';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  getHexVertices,
  hexToImagePoint,
  type HexGridConfig,
} from '../src/geometry/hexGrid';
import {
  findIntersectingHexes,
  resolveHexAtResolution,
} from '../src/geometry/multiscale';
import {
  getHexPartPolygon,
  polygonArea,
  polygonIntersectionArea,
  type HexSplitAxis,
} from '../src/geometry/polygonIntersection';

describe('Stage 4 non-nesting multiscale spatial intersection and area conservation', () => {
  const configs: Array<{ label: string; cfg: HexGridConfig }> = [
    { label: 'flat-top', cfg: ARRAT_DEFAULT_HEX_GRID },
    {
      label: 'pointy-top',
      cfg: { ...ARRAT_DEFAULT_HEX_GRID, orientation: 'pointy-top', originX: 90, originY: 110 },
    },
  ];

  it('conserves 100% of hex area across all non-nesting resolution pairs (6<->3, 6<->1, 3<->1)', () => {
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
        const overlaps = findIntersectingHexes(
          { q: 5, r: 4 },
          srcRes,
          dstRes,
          cfg,
          ARRAT_DEFAULT_CALIBRATION,
        );
        expect(overlaps.length).toBeGreaterThan(0);

        const totalSourceFrac = overlaps.reduce((acc, ov) => acc + ov.sourceFraction, 0);
        expect(totalSourceFrac).toBeCloseTo(1.0, 9);

        // Expected ratio of areas: (srcRes / dstRes)^2 equals sum of targetFractions
        const totalTargetFrac = overlaps.reduce((acc, ov) => acc + ov.targetFraction, 0);
        const expectedAreaRatio = (srcRes / dstRes) ** 2;
        expect(totalTargetFrac).toBeCloseTo(expectedAreaRatio, 8);
      }
    }
  });

  it('exhibits exact 6-mile -> 3-mile non-nesting symmetry (1 full + 6 halves = 4.000 three-mile hexes)', () => {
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
});

describe('Future half-hex convex split geometry (vertical, horizontal, diagonal)', () => {
  const axes: HexSplitAxis[] = ['horizontal', 'vertical', 'diag-ne-sw', 'diag-nw-se'];

  it('splits any regular hex into two exact 50% complementary convex halves with zero overlap', () => {
    const coord = { q: 3, r: 2 };
    const fullVerts = getHexVertices(coord, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const center = hexToImagePoint(coord, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    const fullArea = polygonArea(fullVerts);

    for (const axis of axes) {
      const negHalf = getHexPartPolygon(fullVerts, center, {
        kind: 'half',
        axis,
        side: 'negative',
      });
      const posHalf = getHexPartPolygon(fullVerts, center, {
        kind: 'half',
        axis,
        side: 'positive',
      });

      const negArea = polygonArea(negHalf);
      const posArea = polygonArea(posHalf);
      const overlap = polygonIntersectionArea(negHalf, posHalf);

      expect(negArea / fullArea).toBeCloseTo(0.5, 9);
      expect(posArea / fullArea).toBeCloseTo(0.5, 9);
      expect(overlap).toBeCloseTo(0, 9);
    }
  });
});
