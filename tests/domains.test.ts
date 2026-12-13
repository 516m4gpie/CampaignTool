import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers } from '../src/campaign/hexData';
import { createStableId, type GeoFeatureRecord, type SettlementRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import { polygonArea, polygonIntersectionArea, type HexSplitAxis } from '../src/geometry/polygonIntersection';
import { getEconomyOverlayFill, hexColorToRgba } from '../src/map/canvasRenderer';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import {
  SIX_MILE_HEX_AREA_SQ_MI,
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  canonicalEdgeKey,
  computeDomainSummaries,
  computeEffectivePieceAreas,
  findDirectDomainAtPoint,
  getDomainKindDisplayLabel,
  getSettlementDirectDomain,
  getTerritoryPiecePolygon,
  inspectHexOwnership,
  removeDomainCascade,
  resolveHalfSideForPoint,
  unassignTerritoryPieces,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import {
  computeFeudalRealmNetwork,
  createDefaultRulerRecord,
  projectPoliticalMapGeometries,
} from '../src/politics/rulers';
import { computeDomainDemographics, createDefaultDemographicRules } from '../src/simulation/demographics';
import { computeDomainEconomies } from '../src/simulation/economy';
import {
  arratGrid,
  cell,
  eastHalf,
  fiscalDomain,
  geometry,
  makeDomain,
  makeSettlement,
  westHalf,
} from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const RULES = createDefaultDemographicRules();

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

it('creates stable IDs and falls back from blank custom titles', () => {
  const id = createStableId('dom');
  expect(id.startsWith('dom-')).toBe(true);
  expect(id.length).toBeGreaterThanOrEqual(14);
  expect(getDomainKindDisplayLabel({ kind: 'barony', customKindLabel: '  March  ' })).toBe('March');
  expect(getDomainKindDisplayLabel({ kind: 'barony', customKindLabel: '' })).toBe('Barony');
});

describe('territory ownership', () => {
  it('splits and rejoins complementary claims', () => {
    // Assign full 6-mi hex (0,0) to Domain A
    let territories: DomainTerritoryPiece[] = assignTerritoryPieces([], DOMAIN_A.id, [cell(6)]);
    expect(territories).toHaveLength(1);
    expect(territories[0]!.domainId).toBe(DOMAIN_A.id);
    expect(territories[0]!.part).toEqual({ kind: 'full' });

    // Assign East half (vertical positive) to Domain B -> automatically splits Domain A to West half!
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [cell(6, 0, 0, eastHalf)]);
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
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [cell(6, 0, 0, westHalf)]);
    expect(territories).toHaveLength(1);
    expect(territories[0]!.domainId).toBe(DOMAIN_B.id);
    expect(territories[0]!.part).toEqual({ kind: 'full' });

    // Erasing the North half from Domain B's full hex leaves South half intact
    territories = unassignTerritoryPieces(territories, [
      cell(6, 0, 0, { kind: 'half', axis: 'horizontal', side: 'negative' }),
    ]);
    expect(territories).toHaveLength(1);
    expect(territories[0]!.domainId).toBe(DOMAIN_B.id);
    expect(territories[0]!.part).toEqual({ kind: 'half', axis: 'horizontal', side: 'positive' });
  });

  it('selects cursor sides on each axis', () => {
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
      let territories = assignTerritoryPieces([], DOMAIN_A.id, [cell(6, 1, 1)]);
      territories = assignTerritoryPieces(territories, DOMAIN_B.id, [
        cell(6, 1, 1, { kind: 'half', axis, side: 'positive' }),
      ]);
      const areas = computeEffectivePieceAreas(territories, TEST_GRID, TEST_CAL);
      let sumSix = 0;
      for (const a of areas.values()) sumSix += a.effectiveSixMileHexes;
      expect(sumSix).toBeCloseTo(1.0, 6);
    }
  });

  it('conserves area under nested claims', () => {
    // Domain A holds 6-mi (0,0) = 1.000 six-mi hex
    // Domain B holds centered 3-mi (0,0) inside 6-mi (0,0) = 0.250 six-mi hex
    // Domain C holds centered 1-mi (0,0) inside BOTH 3-mi (0,0) and 6-mi (0,0) = 1/36 six-mi hex
    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, DOMAIN_A.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [cell(3)]);
    territories = assignTerritoryPieces(territories, DOMAIN_C.id, [cell(1)]);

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
    expect(areaA.effectiveSixMileHexes + areaB.effectiveSixMileHexes + areaC.effectiveSixMileHexes).toBeCloseTo(
      1.0,
      6,
    );
    expect(areaA.effectiveAreaSqMi + areaB.effectiveAreaSqMi + areaC.effectiveAreaSqMi).toBeCloseTo(
      SIX_MILE_HEX_AREA_SQ_MI,
      4,
    );
  });

  it('attributes settlements and features to the finest owner', () => {
    const center = hexToImagePoint({ q: 0, r: 0 }, TEST_GRID, TEST_CAL);

    // Split 6-mi (0,0) vertically: West = Domain A, East = Domain B; plus 1-mi (0,0) enclave = Domain C
    let territories = assignTerritoryPieces([], DOMAIN_A.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, DOMAIN_B.id, [cell(6, 0, 0, eastHalf)]);
    territories = assignTerritoryPieces(territories, DOMAIN_C.id, [cell(1)]);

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
    expect(getSettlementDirectDomain(settlements[0]!, territories, validIds, TEST_GRID, TEST_CAL)).toEqual({
      domainId: DOMAIN_A.id,
      isOverride: false,
    });
    expect(getSettlementDirectDomain(settlements[1]!, territories, validIds, TEST_GRID, TEST_CAL)).toEqual({
      domainId: DOMAIN_B.id,
      isOverride: false,
    });
    // Center Manor sits inside 1-mi enclave (0,0) -> Domain C overrides 6-mi split
    expect(getSettlementDirectDomain(settlements[2]!, territories, validIds, TEST_GRID, TEST_CAL)).toEqual({
      domainId: DOMAIN_C.id,
      isOverride: false,
    });
    // Explicit override beats coordinate lookup
    expect(getSettlementDirectDomain(settlements[3]!, territories, validIds, TEST_GRID, TEST_CAL)).toEqual({
      domainId: DOMAIN_B.id,
      isOverride: true,
    });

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
    expect(summaries.get(DOMAIN_B.id)!.directSettlementIds).toEqual(['stl-east', 'stl-freecity']);
    expect(summaries.get(DOMAIN_B.id)!.directUrbanFamilies).toBe(3150);
    expect(summaries.get(DOMAIN_C.id)!.directSettlementIds).toEqual(['stl-enclave']);
    expect(summaries.get(DOMAIN_C.id)!.directUrbanFamilies).toBe(40);

    // Direct point lookup verifies finest resolution priority
    expect(
      findDirectDomainAtPoint({ x: center.x, y: center.y }, territories, TEST_GRID, TEST_CAL)?.domainId,
    ).toBe(DOMAIN_C.id);

    // Inspecting 6-mi (0,0) reports 2 direct half pieces + 1 cross-resolution 1-mi overlap
    const info = inspectHexOwnership({ q: 0, r: 0 }, 6, territories, TEST_GRID, TEST_CAL);
    expect(info.directPieces).toHaveLength(2);
    expect(info.crossResolutionOverlaps).toHaveLength(1);
    expect(info.crossResolutionOverlaps[0]!.piece.domainId).toBe(DOMAIN_C.id);
    expect(info.crossResolutionOverlaps[0]!.fractionOfHex).toBeCloseTo(1 / 36, 5);

    // Cascade delete cleans up territories and settlement overrides
    const cascaded = removeDomainCascade([DOMAIN_A, DOMAIN_B, DOMAIN_C], territories, settlements, DOMAIN_B.id);
    expect(cascaded.domains).toHaveLength(2);
    expect(cascaded.territories.some((p) => p.domainId === DOMAIN_B.id)).toBe(false);
    expect(cascaded.settlements.find((s) => s.id === 'stl-freecity')!.domainIdOverride).toBeNull();
  });

  it('findDirectDomainAtPoint & inspectHexOwnership resolve full and split-half territories via cached spatial index', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'West', color: '#aa4444' });
    const domB = fiscalDomain({ id: 'dom-b', name: 'East', color: '#4444aa' });
    let territories: DomainTerritoryPiece[] = assignTerritoryPieces([], domA.id, [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, domB.id, [cell(6, 0, 0, eastHalf)]);
    territories = assignTerritoryPieces(territories, domB.id, [cell(1)]);

    const center = hexToImagePoint({ q: 0, r: 0 }, ...arratGrid);
    // 1-mi hex radius is ~13.86 px, 6-mi radius is ~83.14 px -> offset 30 px stays inside 6-mi but outside 1-mi
    const westHit = findDirectDomainAtPoint({ x: center.x - 30, y: center.y }, territories, ...arratGrid);
    expect(westHit?.domainId).toBe(domA.id);

    const eastHit = findDirectDomainAtPoint({ x: center.x + 30, y: center.y }, territories, ...arratGrid);
    expect(eastHit?.domainId).toBe(domB.id);

    const fineHit = findDirectDomainAtPoint(center, territories, ...arratGrid);
    expect(fineHit?.domainId).toBe(domB.id);
    expect(fineHit?.piece.resolution).toBe(1);

    const ownership = inspectHexOwnership({ q: 0, r: 0 }, 6, territories, ...arratGrid);
    expect(ownership.directPieces).toHaveLength(2);
    expect(ownership.crossResolutionOverlaps.some((o) => o.piece.resolution === 1)).toBe(true);
  });

  it('resolves split-line ownership for lone and paired halves in either order', () => {
    const domEast = makeDomain('dom-east', 'Eastern Barony');
    const domWest = makeDomain('dom-west', 'Western Barony');
    const domains = [domEast, domWest];
    const validIds = new Set(domains.map((d) => d.id));

    const coord = { q: 0, r: 0 };
    const center = hexToImagePoint(coord, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);
    const settlement = makeSettlement('stl-border', center.x, center.y, 100, {
      name: 'Bridgeford',
      domainIdOverride: null,
    });

    // Build live array with POSITIVE half first, then NEGATIVE half (the exact review fixture!)
    let livePosFirst: DomainTerritoryPiece[] = [];
    livePosFirst = assignTerritoryPieces(livePosFirst, domEast.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);
    livePosFirst = assignTerritoryPieces(livePosFirst, domWest.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    expect(livePosFirst[0]!.part).toEqual({ kind: 'half', axis: 'vertical', side: 'positive' });

    // Also build reversed order (NEGATIVE first, then POSITIVE)
    const liveNegFirst: DomainTerritoryPiece[] = [livePosFirst[1]!, livePosFirst[0]!];

    // Round-trip through campaign JSON serializer (which sorts negative before positive)
    const doc = createInitialCampaignDocument({
      grid: BASE_GRID,
      calibration: CALIBRATION,
      domains,
      domainTerritories: livePosFirst,
      settlements: [settlement],
      demographicRules: RULES,
    });
    const reparsed = parseAndMigrateCampaignDocument(serializeCampaignDocument(doc));
    expect(reparsed.domainTerritories[0]!.part).toEqual({ kind: 'half', axis: 'vertical', side: 'negative' });

    const layers = createEmptyMultiscaleLayers();
    for (const territories of [livePosFirst, liveNegFirst, reparsed.domainTerritories]) {
      expect(findDirectDomainAtPoint(center, territories, ...arratGrid)?.domainId).toBe(domEast.id);
      expect(getSettlementDirectDomain(settlement, territories, validIds, ...arratGrid).domainId).toBe(
        domEast.id,
      );

      const summaries = computeDomainSummaries(domains, territories, [settlement], [], ...arratGrid);
      expect(summaries.get(domEast.id)!.directSettlementIds).toEqual([settlement.id]);
      expect(summaries.get(domWest.id)!.directSettlementIds).toEqual([]);

      const demo = computeDomainDemographics(domains, territories, [settlement], layers, ...arratGrid, RULES);
      expect(demo.get(domEast.id)!.urbanFamilies).toBe(100);
      expect(demo.get(domWest.id)!.urbanFamilies).toBe(0);

      const econ = computeDomainEconomies({
        ...geometry,
        domains,
        territories,
        settlements: [settlement],
        features: [],
        hexLayers: layers,
        demographicRules: RULES,
      });
      expect(econ.get(domEast.id)!.urbanFamilies).toBe(100);
      expect(econ.get(domWest.id)!.urbanFamilies).toBe(0);
      expect(econ.get(domEast.id)!.urbanServiceRevenueGp).toBe(400);
      expect(econ.get(domWest.id)!.urbanServiceRevenueGp).toBe(0);
    }
    const loneNeg = assignTerritoryPieces([], domWest.id, [cell(6, 0, 0, westHalf)]);
    expect(findDirectDomainAtPoint(center, loneNeg, ...arratGrid)?.domainId).toBe(domWest.id);
  });
});

describe('political map', () => {
  it('snaps reversed edges and cancels internal borders', () => {
    const a = { x: 10.02, y: 20.01 };
    const b = { x: 30.26, y: 40.49 };
    expect(canonicalEdgeKey(a, b)).toBe(canonicalEdgeKey(b, a));
    const aJitter = { x: 10.04, y: 20.02 };
    expect(canonicalEdgeKey(a, b)).toBe(canonicalEdgeKey(aJitter, b));
    const territories = assignTerritoryPieces([], DOMAIN_A.id, [cell(6), cell(6, 1)]);
    const geoms = buildDomainRenderGeometry([DOMAIN_A], territories, TEST_GRID, TEST_CAL);
    expect(geoms).toHaveLength(1);
    expect(geoms[0]!.polygons).toHaveLength(2);
    // Two adjacent hexes share 1 interior edge (counted twice -> cancelled), leaving 6 + 6 - 2 = 10 outer border edges
    expect(geoms[0]!.outerEdges).toHaveLength(10);
    expect(geoms[0]!.labelPoint).not.toBeNull();
  });

  it('buildDomainRenderGeometry & projectPoliticalMapGeometries compute accurate bounds and cancel shared interior edges', () => {
    const ruler = createDefaultRulerRecord('ruler-1', 'Duke Test');
    const domainA = fiscalDomain({ id: 'dom-a', name: 'Barony A', color: '#cc4444', rulerId: ruler.id });
    const domainB = fiscalDomain({
      id: 'dom-b',
      name: 'Barony B',
      color: '#4488cc',
      rulerId: ruler.id,
      liegeDomainId: domainA.id,
    });
    const domains = [domainA, domainB];

    let territories = assignTerritoryPieces([], domainA.id, [cell(6), cell(6, 1)]);
    territories = assignTerritoryPieces(territories, domainB.id, [cell(6, 0, 1)]);

    const geoms = buildDomainRenderGeometry(domains, territories, ...arratGrid);
    expect(geoms).toHaveLength(2);
    const geomA = geoms.find((g) => g.domain.id === domainA.id)!;
    // Two adjacent 6-mi hexagons share 1 interior edge -> 6 + 6 - 2 = 10 outer border edges
    expect(geomA.outerEdges).toHaveLength(10);
    expect(geomA.bounds).not.toBeNull();
    for (const poly of geomA.polygons) {
      for (const v of poly.vertices) {
        expect(v.x).toBeGreaterThanOrEqual(poly.bounds.minX);
        expect(v.x).toBeLessThanOrEqual(poly.bounds.maxX);
        expect(v.y).toBeGreaterThanOrEqual(poly.bounds.minY);
        expect(v.y).toBeLessThanOrEqual(poly.bounds.maxY);
        expect(v.x).toBeGreaterThanOrEqual(geomA.bounds!.minX);
        expect(v.x).toBeLessThanOrEqual(geomA.bounds!.maxX);
      }
    }

    const realmNetwork = computeFeudalRealmNetwork({
      domains,
      rulers: [ruler],
      directMetricsByDomainId: new Map(),
    });
    const realmGeoms = projectPoliticalMapGeometries({
      mode: 'political_realms',
      baseGeometries: geoms,
      domains,
      rulers: [ruler],
      realmNetwork,
    });
    expect(realmGeoms).toHaveLength(1);
    // 3 mutually adjacent hexes share 3 interior edges -> 18 - 6 = 12 outer border edges
    expect(realmGeoms[0]!.outerEdges).toHaveLength(12);
    expect(realmGeoms[0]!.bounds).not.toBeNull();
  });

  it('getEconomyOverlayFill scales rural_revenue contrast by resolution and halfFactor', () => {
    const sample = {
      effectiveLV: 6,
      isRolled: true,
      isOverridden: false,
      isWater: false,
      ruralFamilies: 25,
      serfEquivalent: 25,
      ruralRevenueGp: 150,
    };
    const fill6mi = getEconomyOverlayFill('rural_revenue', sample, 6, 1);
    const fill1mi = getEconomyOverlayFill('rural_revenue', sample, 1, 1);
    const fill1miHalf = getEconomyOverlayFill('rural_revenue', sample, 1, 0.5);

    expect(fill6mi).not.toBeNull();
    expect(fill1mi).not.toBeNull();
    expect(fill1miHalf).not.toBeNull();
    expect(fill1mi!.fill).not.toBe(fill6mi!.fill);
    expect(fill6mi!.label).toBe('150g');
  });

  it('hexColorToRgba supports #rgb, #rrggbb, rgb(...), rgba(...), and fallback', () => {
    expect(hexColorToRgba('#f08', 0.5)).toBe('rgba(255, 0, 136, 0.5)');
    expect(hexColorToRgba('#102030', 0.25)).toBe('rgba(16, 32, 48, 0.25)');
    expect(hexColorToRgba('rgb(10, 20, 30)', 0.4)).toBe('rgba(10, 20, 30, 0.4)');
    expect(hexColorToRgba('rgba(10, 20, 30, 0.9)', 0.4)).toBe('rgba(10, 20, 30, 0.4)');
    expect(hexColorToRgba('not-a-color', 0.3)).toBe('rgba(201, 166, 107, 0.3)');
  });
});
