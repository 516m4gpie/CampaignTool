import { describe, expect, it } from 'vitest';
import type { GeoFeatureRecord, SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import {
  polygonArea,
  polygonIntersectionArea,
  type HexSplitAxis,
} from '../src/geometry/polygonIntersection';
import {
  SIX_MILE_HEX_AREA_SQ_MI,
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  computeDomainSummaries,
  computeEffectivePieceAreas,
  findDirectDomainAtPoint,
  getSettlementDirectDomain,
  getTerritoryPiecePolygon,
  inspectHexOwnership,
  removeDomainCascade,
  resolveHalfSideForPoint,
  unassignTerritoryPieces,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';

const TEST_GRID = { ...ARRAT_DEFAULT_HEX_GRID, originX: 500, originY: 500, hexMiles: 6 as const };
const TEST_CAL = { ...ARRAT_DEFAULT_CALIBRATION, pixelsPerMile: 24 };

const DOMAIN_A: DomainRecord = {
  id: 'dom-a',
  name: 'County of Arrat',
  kind: 'county',
  customKindLabel: '',
  classification: 'civilized',
  color: '#3e78b2',
  seatSettlementId: null,
  tags: [],
  notes: '',
};

const DOMAIN_B: DomainRecord = {
  id: 'dom-b',
  name: 'Barony of Eastmarch',
  kind: 'barony',
  customKindLabel: '',
  classification: 'borderlands',
  color: '#c94c4c',
  seatSettlementId: null,
  tags: [],
  notes: '',
};

const DOMAIN_C: DomainRecord = {
  id: 'dom-c',
  name: 'Knighthood of Riverbend',
  kind: 'knightly_estate',
  customKindLabel: '',
  classification: 'civilized',
  color: '#4e9a63',
  seatSettlementId: null,
  tags: [],
  notes: '',
};

describe('Stage 6: Domains, Direct Political Ownership & Half-Hex Territory Geometry', () => {
  it('splits full hexes into exact non-overlapping complementary halves and coalesces matching halves back to full', () => {
    // Assign full 6-mi hex (0,0) to Domain A
    let territories: DomainTerritoryPiece[] = assignTerritoryPieces([], DOMAIN_A.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    expect(territories).toHaveLength(1);
    expect(territories[0]!.domainId).toBe(DOMAIN_A.id);
    expect(territories[0]!.part).toEqual({ kind: 'full' });

    // Assign East half (vertical positive) to Domain B -> automatically splits Domain A to West half!
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [
      {
        resolution: 6,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
    ]);
    expect(territories).toHaveLength(2);
    const pieceA = territories.find((p) => p.domainId === DOMAIN_A.id)!;
    const pieceB = territories.find((p) => p.domainId === DOMAIN_B.id)!;
    expect(pieceA.part).toEqual({ kind: 'half', axis: 'vertical', side: 'negative' });
    expect(pieceB.part).toEqual({ kind: 'half', axis: 'vertical', side: 'positive' });

    // Verify exact 50/50 polygon areas and 0 overlap
    const polyA = getTerritoryPiecePolygon(pieceA, TEST_GRID, TEST_CAL);
    const polyB = getTerritoryPiecePolygon(pieceB, TEST_GRID, TEST_CAL);
    const fullPoly = getTerritoryPiecePolygon(
      { resolution: 6, q: 0, r: 0, part: { kind: 'full' } },
      TEST_GRID,
      TEST_CAL,
    );
    expect(polygonArea(polyA) / polygonArea(fullPoly)).toBeCloseTo(0.5, 6);
    expect(polygonArea(polyB) / polygonArea(fullPoly)).toBeCloseTo(0.5, 6);
    expect(polygonIntersectionArea(polyA, polyB)).toBeCloseTo(0, 6);

    // Assigning the West half to Domain B coalesces both halves into a single full hex for Domain B
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [
      {
        resolution: 6,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
    ]);
    expect(territories).toHaveLength(1);
    expect(territories[0]!.domainId).toBe(DOMAIN_B.id);
    expect(territories[0]!.part).toEqual({ kind: 'full' });

    // Erasing the North half from Domain B's full hex leaves South half intact
    territories = unassignTerritoryPieces(territories, [
      {
        resolution: 6,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'horizontal', side: 'negative' },
      },
    ]);
    expect(territories).toHaveLength(1);
    expect(territories[0]!.domainId).toBe(DOMAIN_B.id);
    expect(territories[0]!.part).toEqual({ kind: 'half', axis: 'horizontal', side: 'positive' });
  });

  it('resolves cursor side deterministically for horizontal, vertical, and both diagonal split axes', () => {
    const center = { x: 500, y: 500 };
    expect(resolveHalfSideForPoint({ x: 500, y: 470 }, center, 'horizontal')).toBe('negative');
    expect(resolveHalfSideForPoint({ x: 500, y: 530 }, center, 'horizontal')).toBe('positive');
    expect(resolveHalfSideForPoint({ x: 470, y: 500 }, center, 'vertical')).toBe('negative');
    expect(resolveHalfSideForPoint({ x: 530, y: 500 }, center, 'vertical')).toBe('positive');
    expect(resolveHalfSideForPoint({ x: 470, y: 470 }, center, 'diag-ne-sw')).toBe('negative');
    expect(resolveHalfSideForPoint({ x: 530, y: 530 }, center, 'diag-ne-sw')).toBe('positive');
    expect(resolveHalfSideForPoint({ x: 470, y: 530 }, center, 'diag-nw-se')).toBe('negative');
    expect(resolveHalfSideForPoint({ x: 530, y: 470 }, center, 'diag-nw-se')).toBe('positive');

    const axes: HexSplitAxis[] = ['horizontal', 'vertical', 'diag-ne-sw', 'diag-nw-se'];
    for (const axis of axes) {
      let territories = assignTerritoryPieces([], DOMAIN_A.id, [
        { resolution: 6, coord: { q: 1, r: 1 }, part: { kind: 'full' } },
      ]);
      territories = assignTerritoryPieces(territories, DOMAIN_B.id, [
        { resolution: 6, coord: { q: 1, r: 1 }, part: { kind: 'half', axis, side: 'positive' } },
      ]);
      const areas = computeEffectivePieceAreas(territories, TEST_GRID, TEST_CAL);
      let sumSix = 0;
      for (const a of areas.values()) sumSix += a.effectiveSixMileHexes;
      expect(sumSix).toBeCloseTo(1.0, 6);
    }
  });

  it('conserves exact non-overlapping area across multiscale enclaves (6-mi + 3-mi + 1-mi) via inclusion-exclusion', () => {
    // Domain A holds 6-mi (0,0) = 1.000 six-mi hex
    // Domain B holds centered 3-mi (0,0) inside 6-mi (0,0) = 0.250 six-mi hex
    // Domain C holds centered 1-mi (0,0) inside BOTH 3-mi (0,0) and 6-mi (0,0) = 1/36 six-mi hex
    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, DOMAIN_A.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [
      { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, DOMAIN_C.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const areas = computeEffectivePieceAreas(territories, TEST_GRID, TEST_CAL);
    const areaA = areas.get('6:0,0:full')!;
    const areaB = areas.get('3:0,0:full')!;
    const areaC = areas.get('1:0,0:full')!;

    // 1-mi enclave gets exact 1/36
    expect(areaC.effectiveSixMileHexes).toBeCloseTo(1 / 36, 6);
    // 3-mi barony gets 1/4 - 1/36 = 8/36 = 2/9
    expect(areaB.effectiveSixMileHexes).toBeCloseTo(0.25 - 1 / 36, 6);
    // 6-mi county gets 1 - 1/4 = 0.75 (NO double subtraction of the 1-mi enclave inside 3-mi!)
    expect(areaA.effectiveSixMileHexes).toBeCloseTo(0.75, 6);
    // Total effective area === exact 1.000000 six-mile hex (zero duplication, zero loss!)
    expect(
      areaA.effectiveSixMileHexes +
        areaB.effectiveSixMileHexes +
        areaC.effectiveSixMileHexes,
    ).toBeCloseTo(1.0, 6);
    expect(
      areaA.effectiveAreaSqMi + areaB.effectiveAreaSqMi + areaC.effectiveAreaSqMi,
    ).toBeCloseTo(SIX_MILE_HEX_AREA_SQ_MI, 4);
  });

  it('attributes settlements and features by exact half-hex side, finer enclave priority, and explicit settlement override', () => {
    const center = hexToImagePoint({ q: 0, r: 0 }, TEST_GRID, TEST_CAL);

    // Split 6-mi (0,0) vertically: West = Domain A, East = Domain B; plus 1-mi (0,0) enclave = Domain C
    let territories = assignTerritoryPieces([], DOMAIN_A.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [
      {
        resolution: 6,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
    ]);
    territories = assignTerritoryPieces(territories, DOMAIN_C.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const settlements: SettlementRecord[] = [
      {
        id: 'stl-west',
        name: 'Westford',
        x: center.x - 40,
        y: center.y,
        settlementType: 'village',
        urbanFamilies: 150,
        marketClassOverride: null,
        isFortified: false,
        source: 'manual',
        domainIdOverride: null,
        tags: [],
        notes: '',
      },
      {
        id: 'stl-east',
        name: 'Eastkeep',
        x: center.x + 40,
        y: center.y,
        settlementType: 'small_town',
        urbanFamilies: 550,
        marketClassOverride: null,
        isFortified: true,
        source: 'manual',
        domainIdOverride: null,
        tags: [],
        notes: '',
      },
      {
        id: 'stl-enclave',
        name: 'Center Manor',
        x: center.x + 2,
        y: center.y,
        settlementType: 'hamlet',
        urbanFamilies: 40,
        marketClassOverride: null,
        isFortified: true,
        source: 'manual',
        domainIdOverride: null,
        tags: [],
        notes: '',
      },
      {
        id: 'stl-freecity',
        name: 'Chartered Port',
        x: center.x - 35,
        y: center.y + 10,
        settlementType: 'city',
        urbanFamilies: 2600,
        marketClassOverride: 'II',
        isFortified: true,
        source: 'manual',
        domainIdOverride: DOMAIN_B.id, // Explicitly overridden to Domain B despite sitting in Domain A's West half
        tags: [],
        notes: '',
      },
    ];

    const features: GeoFeatureRecord[] = [
      {
        id: 'ftr-1',
        name: 'Old Watchtower',
        category: 'valuable',
        subtypeId: 'valuable:ruin',
        subtypeLabel: 'Ruin',
        x: center.x - 30,
        y: center.y - 10,
        customColor: null,
        tags: [],
        notes: '',
      },
    ];

    const validIds = new Set([DOMAIN_A.id, DOMAIN_B.id, DOMAIN_C.id]);
    expect(
      getSettlementDirectDomain(settlements[0]!, territories, validIds, TEST_GRID, TEST_CAL),
    ).toEqual({ domainId: DOMAIN_A.id, isOverride: false });
    expect(
      getSettlementDirectDomain(settlements[1]!, territories, validIds, TEST_GRID, TEST_CAL),
    ).toEqual({ domainId: DOMAIN_B.id, isOverride: false });
    // Center Manor sits inside 1-mi enclave (0,0) -> Domain C overrides 6-mi split
    expect(
      getSettlementDirectDomain(settlements[2]!, territories, validIds, TEST_GRID, TEST_CAL),
    ).toEqual({ domainId: DOMAIN_C.id, isOverride: false });
    // Explicit override beats coordinate lookup
    expect(
      getSettlementDirectDomain(settlements[3]!, territories, validIds, TEST_GRID, TEST_CAL),
    ).toEqual({ domainId: DOMAIN_B.id, isOverride: true });

    const summaries = computeDomainSummaries(
      [DOMAIN_A, DOMAIN_B, DOMAIN_C],
      territories,
      settlements,
      features,
      TEST_GRID,
      TEST_CAL,
    );
    expect(summaries.get(DOMAIN_A.id)!.directSettlementIds).toEqual(['stl-west']);
    expect(summaries.get(DOMAIN_A.id)!.directUrbanFamilies).toBe(150);
    expect(summaries.get(DOMAIN_A.id)!.directFeatureCount).toBe(1);
    expect(summaries.get(DOMAIN_B.id)!.directSettlementIds).toEqual([
      'stl-east',
      'stl-freecity',
    ]);
    expect(summaries.get(DOMAIN_B.id)!.directUrbanFamilies).toBe(3150);
    expect(summaries.get(DOMAIN_C.id)!.directSettlementIds).toEqual(['stl-enclave']);
    expect(summaries.get(DOMAIN_C.id)!.directUrbanFamilies).toBe(40);

    // Direct point lookup verifies finest resolution priority
    expect(findDirectDomainAtPoint({ x: center.x, y: center.y }, territories, TEST_GRID, TEST_CAL)?.domainId).toBe(
      DOMAIN_C.id,
    );

    // Inspecting 6-mi (0,0) reports 2 direct half pieces + 1 cross-resolution 1-mi overlap
    const info = inspectHexOwnership({ q: 0, r: 0 }, 6, territories, TEST_GRID, TEST_CAL);
    expect(info.directPieces).toHaveLength(2);
    expect(info.crossResolutionOverlaps).toHaveLength(1);
    expect(info.crossResolutionOverlaps[0]!.piece.domainId).toBe(DOMAIN_C.id);
    expect(info.crossResolutionOverlaps[0]!.fractionOfHex).toBeCloseTo(1 / 36, 5);

    // Cascade delete cleans up territories and settlement overrides
    const cascaded = removeDomainCascade(
      [DOMAIN_A, DOMAIN_B, DOMAIN_C],
      territories,
      settlements,
      DOMAIN_B.id,
    );
    expect(cascaded.domains).toHaveLength(2);
    expect(cascaded.territories.some((p) => p.domainId === DOMAIN_B.id)).toBe(false);
    expect(
      cascaded.settlements.find((s) => s.id === 'stl-freecity')!.domainIdOverride,
    ).toBeNull();
  });

  it('extracts contiguous outer border edges by cancelling shared interior edges between adjacent hexes', () => {
    const territories = assignTerritoryPieces([], DOMAIN_A.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);
    const geoms = buildDomainRenderGeometry([DOMAIN_A], territories, TEST_GRID, TEST_CAL);
    expect(geoms).toHaveLength(1);
    expect(geoms[0]!.polygons).toHaveLength(2);
    // Two adjacent hexes share 1 interior edge (counted twice -> cancelled), leaving 6 + 6 - 2 = 10 outer border edges
    expect(geoms[0]!.outerEdges).toHaveLength(10);
    expect(geoms[0]!.labelPoint).not.toBeNull();
  });
});
