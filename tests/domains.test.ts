import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers } from '../src/campaign/hexData';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import {
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  computeDomainSummaries,
  findDirectDomainAtPoint,
  resolvePartSelectorForPoint,
  getSettlementDirectDomain,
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
  fiscalDomain,
  geometry,
  makeDomain,
  makeSettlement,
  westHalf,
} from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const RULES = createDefaultDemographicRules();

describe('territory ownership', () => {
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

    const west = resolvePartSelectorForPoint({ ...center, x: center.x - 1 }, coord, 'vertical', ...arratGrid);
    const east = resolvePartSelectorForPoint({ ...center, x: center.x + 1 }, coord, 'vertical', ...arratGrid);
    expect(west).toEqual(westHalf);
    expect(east).toEqual({ ...westHalf, side: 'positive' });
    const livePosFirst = assignTerritoryPieces(
      assignTerritoryPieces([], domEast.id, [cell(6, 0, 0, east)]), domWest.id, [cell(6, 0, 0, west)],
    );
    expect(livePosFirst[0]!.part).toEqual(east);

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
});
