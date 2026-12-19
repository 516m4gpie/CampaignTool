import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  setHexCivilizedStatus,
  updateHexRecords,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import {
  assignTerritoryPieces,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import { computeFeudalRealmNetwork } from '../src/politics/rulers';
import { findIntersectingHexes } from '../src/geometry/multiscale';
import { cell } from './fixtures';
import {
  applyTerritoryClassificationFixes,
  auditTerritoryClassifications,
  createTerritoryClassificationIndex,
  evaluateHexTerritoryClassificationFast,
  stepDownTerritoryClassification,
} from '../src/politics/territoryClassification';
import {
  createDefaultRaceComposition,
  type DomainDemographicSummary,
} from '../src/simulation/demographicTypes';

const grid = ARRAT_DEFAULT_HEX_GRID;
const cal = ARRAT_DEFAULT_CALIBRATION;

function makeDomain(
  id: string,
  name: string,
  overrides: Partial<DomainRecord> = {},
): DomainRecord {
  return {
    id,
    name,
    kind: 'barony',
    customKindLabel: '',
    classification: 'civilized',
    color: '#c94c4c',
    seatSettlementId: null,
    tags: [],
    notes: '',
    ...overrides,
  };
}

function makeSettlement(
  id: string,
  name: string,
  x: number,
  y: number,
  urbanFamilies: number,
): SettlementRecord {
  return {
    id,
    name,
    x,
    y,
    urbanFamilies,
    settlementType:
      urbanFamilies >= 2500 ? 'city' : urbanFamilies >= 625 ? 'large_town' : 'small_town',
    marketClassOverride: null,
    isFortified: true,
    source: 'manual',
    tags: [],
    notes: '',
  };
}

function makeDemoSummary(
  domainId: string,
  totalFamilies: number,
): DomainDemographicSummary {
  const serfdom = {
    full_serf: totalFamilies,
    two_thirds_serf: 0,
    one_third_serf: 0,
    freeholder: 0,
  };
  return {
    domainId,
    ruralFamilies: totalFamilies,
    urbanFamilies: 0,
    minerFamilies: 0,
    totalFamilies,
    estimatedRuralPersons: totalFamilies * 5,
    estimatedUrbanPersons: 0,
    estimatedTotalPersons: totalFamilies * 5,
    ruralCarryingCapacity: totalFamilies * 2,
    capUtilizationPct: 50,
    exceedsCap: false,
    secularFamilies: totalFamilies,
    churchFamilies: 0,
    churchSharePct: 0,
    secularSerfdom: serfdom,
    churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
    pooledSerfdom: serfdom,
    secularRevenueFreeholderEquiv: serfdom,
    freedomMorale: {
      totalFamilies,
      counts: serfdom,
      weightedNumerator: 0,
      weightedDenominator: totalFamilies * 3,
      averageFreedom: 0,
      moraleModifier: 0,
      formulaSummary: '0',
    },
    ruralRaceComposition: createDefaultRaceComposition(),
    urbanRaceComposition: createDefaultRaceComposition(),
    totalRaceComposition: createDefaultRaceComposition(),
    warnings: [],
  };
}

describe('ACKS II territory classifications, JJ p. 71 coastal sea, and Verify/Fix audit', () => {
  it('uses the area centroid of a half-hex near the Civilized boundary', () => {
    // The north half of a flat-top hex is a trapezoid. Its centroid is 4/9
    // of the 3-mile height above the centerline, even with repeated vertices.
    const territories = assignTerritoryPieces([], 'north', [
      cell(6, 0, 0, { kind: 'half', axis: 'horizontal', side: 'negative' }),
    ]);
    const hub = makeSettlement('city', 'City', grid.originX, grid.originY + 46.8 * cal.pixelsPerMile, 625);
    const [entry] = auditTerritoryClassifications({
      domains: [makeDomain('north', 'North')], territories, settlements: [hub],
      hexGridConfig: grid, calibration: cal,
    }).entries;
    expect(entry?.maxPieceDistanceToHubMiles).toBeCloseTo(46.8 + 4 / 3);
    expect(entry?.expectedClassification).toBe('borderlands');
  });

  it('preserves a manual change made after the report was generated', () => {
    const domain = makeDomain('march', 'March');
    const report = auditTerritoryClassifications({
      domains: [domain], territories: assignTerritoryPieces([], domain.id, [cell(6)]),
      settlements: [], hexGridConfig: grid, calibration: cal,
    });
    expect(report.fixes[0]?.to).toBe('outlands');
    const manual = { ...domain, classification: 'borderlands' as const };
    const result = applyTerritoryClassificationFixes([manual], report);
    expect(result.changedCount).toBe(0);
    expect(result.domains[0]).toBe(manual);
  });

  it('counts civilized Transitional neighbors in the same realm, regardless of audit order', () => {
    const capital = makeDomain('cap', 'Capital');
    const vassal = (id: string) => makeDomain(id, id, {
      domainType: 'transitional', classification: 'outlands', liegeDomainId: capital.id,
    });
    const domains = [vassal('far'), vassal('border'), vassal('near'), capital];
    let territories = assignTerritoryPieces([], 'cap', [cell(6)]);
    territories = assignTerritoryPieces(territories, 'near', [cell(6, 4)]);
    territories = assignTerritoryPieces(territories, 'border', [cell(6, 12)]);
    territories = assignTerritoryPieces(territories, 'far', [cell(6, 13)]);
    const { x, y } = hexToImagePoint({ q: 0, r: 0 }, grid, cal);
    const params = {
      domains, territories, settlements: [makeSettlement('hub', 'Hub', x, y, 625)],
      hexGridConfig: grid, calibration: cal,
    };
    const realmNetwork = computeFeudalRealmNetwork({ domains, rulers: [], directMetricsByDomainId: new Map() });
    const report = auditTerritoryClassifications({ ...params, realmNetwork });
    const expected = Object.fromEntries(report.entries.map(e => [e.domainId, e.expectedClassification]));
    expect(expected).toEqual({ cap: 'civilized', near: 'civilized', border: 'borderlands', far: 'outlands' });
    const fixed = applyTerritoryClassificationFixes(domains, report);
    expect(auditTerritoryClassifications({ ...params, domains: fixed.domains.reverse() }).fixes).toEqual([]);
  });

  it('ignores a coarse claim completely replaced by finer owners in both the audit and overlay', () => {
    const domains = [makeDomain('former', 'Former'), makeDomain('owner', 'Owner', { classification: 'outlands' })];
    const coord = { q: 0, r: 0 };
    const fine = findIntersectingHexes(coord, 6, 3, grid, cal).map(h => cell(3, h.coord.q, h.coord.r));
    const territories = assignTerritoryPieces(assignTerritoryPieces([], 'former', [cell(6)]), 'owner', fine);
    const params = { domains, territories, hexGridConfig: grid, calibration: cal };
    const report = auditTerritoryClassifications({ ...params, settlements: [] });
    expect(report.entries.find(e => e.domainId === 'former')?.status).toBe('unverifiable_no_territory');
    expect(report.fixes).toEqual([]);
    const layers = createEmptyMultiscaleLayers();
    const index = createTerritoryClassificationIndex({ ...params, hexLayers: layers });
    expect(evaluateHexTerritoryClassificationFast(coord, 6, layers, index, grid, cal).whole.domainId).toBe('owner');
  });

  it('keeps the same coastal distance at coincident map centers and retains Unsettled coastal sources', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi = updateHexRecords(layers.hexes6mi, [{ q: 2, r: 0 }, { q: 4, r: 0 }], r => ({ ...r, terrain: 'water' }));
    const shore = makeDomain('coast', 'Coast', { classification: 'outlands' });
    const territories = assignTerritoryPieces([], shore.id, [cell(6)]);
    const params = { territories, hexLayers: layers, hexGridConfig: grid, calibration: cal };
    const index = createTerritoryClassificationIndex({ ...params, domains: [shore] });
    const coastal = evaluateHexTerritoryClassificationFast({ q: 2, r: 0 }, 6, layers, index, grid, cal);
    expect(coastal.whole).toMatchObject({ classification: 'unsettled', source: 'sea_coastal', shoreDomainName: 'Coast' });
    expect(coastal.whole.shoreDistanceMiles).toBeCloseTo(12);
    const civilized = createTerritoryClassificationIndex({ ...params, domains: [makeDomain('coast', 'Coast')] });
    for (const resolution of [6, 3, 1] as const) {
      const sample = (miles: number) => evaluateHexTerritoryClassificationFast(
        { q: miles / resolution, r: 0 }, resolution, layers, civilized, grid, cal,
      ).whole;
      expect(sample(12).shoreDistanceMiles).toBeCloseTo(12);
      expect(sample(24)).toMatchObject({ classification: 'unsettled', source: 'sea_open' });
    }
  });

  it('treats unclaimed hexes as always Unsettled even when marked HexRecord.civilized and adjacent to a Metropolis', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi = updateHexRecords(layers.hexes6mi, [{ q: 0, r: 0 }, { q: 1, r: 0 }], (r) =>
      setHexCivilizedStatus(r, true),
    );
    const dom = makeDomain('d-cap', 'Capital Duchy', { classification: 'civilized' });
    const territories = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const idx = createTerritoryClassificationIndex({
      domains: [dom],
      territories,
      hexLayers: layers,
      hexGridConfig: grid,
      calibration: cal,
    });

    const claimed = evaluateHexTerritoryClassificationFast(
      { q: 0, r: 0 },
      6,
      layers,
      idx,
      grid,
      cal,
    );
    expect(claimed.whole.classification).toBe('civilized');
    expect(claimed.whole.source).toBe('domain');

    // Adjacent unclaimed hex with HexRecord.civilized = true MUST still be 'unsettled' (RR p. 338; JJ p. 69)
    const unclaimed = evaluateHexTerritoryClassificationFast(
      { q: 1, r: 0 },
      6,
      layers,
      idx,
      grid,
      cal,
    );
    expect(unclaimed.whole.classification).toBe('unsettled');
    expect(unclaimed.whole.source).toBe('unclaimed');
  });

  it('audits distance boundaries (<=48 mi Civilized, 48-72 mi Borderlands, >72 mi Outlands) requiring ALL territory within range', () => {
    // Large Town (625 fam) at (0,0)
    const hubPt = hexToImagePoint({ q: 0, r: 0 }, grid, cal);
    const largeTown = makeSettlement('s-large', 'Arrat Town', hubPt.x, hubPt.y, 625);
    // Small Town (624 fam) at (20, 0) — should NOT qualify as a 625+ hub
    const smallPt = hexToImagePoint({ q: 20, r: 0 }, grid, cal);
    const smallTown = makeSettlement('s-small', 'Too Small Town', smallPt.x, smallPt.y, 624);

    // Domain A: hex (0,0) and hex (8,0) -> exactly 48 mi -> Civilized
    const domCiv = makeDomain('d-civ', 'Inner March', { classification: 'outlands' });
    // Domain B: hex (7,0) (42 mi) and hex (9,0) (54 mi) -> straddles 48 mi, all <= 72 mi -> Borderlands
    const domStraddle = makeDomain('d-straddle', 'Straddle Barony', { classification: 'civilized' });
    // Domain C: hex (12,0) (72 mi exact) -> Borderlands
    const domBordEdge = makeDomain('d-bord', 'Edge Barony', { classification: 'outlands' });
    // Domain D: hex (13,0) (78 mi > 72 mi) and near the 624-fam small town -> Outlands
    const domOut = makeDomain('d-out', 'Far March', { classification: 'civilized' });
    // Domain E: landless domain -> unverifiable, preserved
    const domLandless = makeDomain('d-landless', 'Titular County', { classification: 'borderlands' });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 8, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domStraddle.id, [
      { resolution: 6, coord: { q: 7, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 9, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domBordEdge.id, [
      { resolution: 6, coord: { q: 12, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domOut.id, [
      { resolution: 6, coord: { q: 13, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 20, r: 0 }, part: { kind: 'full' } },
    ]);

    const domains = [domCiv, domStraddle, domBordEdge, domOut, domLandless];
    const report = auditTerritoryClassifications({
      domains,
      territories,
      settlements: [largeTown, smallTown],
      hexGridConfig: grid,
      calibration: cal,
    });

    expect(report.qualifyingHubCount).toBe(1);
    expect(report.unverifiableCount).toBe(1);
    expect(report.checkedDomains).toBe(4);
    expect(report.mismatchCount).toBe(4);

    const byId = new Map(report.entries.map((e) => [e.domainId, e]));
    expect(byId.get('d-civ')?.expectedClassification).toBe('civilized');
    expect(byId.get('d-straddle')?.expectedClassification).toBe('borderlands');
    expect(byId.get('d-bord')?.expectedClassification).toBe('borderlands');
    expect(byId.get('d-out')?.expectedClassification).toBe('outlands');
    expect(byId.get('d-landless')?.status).toBe('unverifiable_no_territory');

    // Apply fixes and re-audit -> 0 mismatches
    const fixed = applyTerritoryClassificationFixes(domains, report);
    expect(fixed.changedCount).toBe(4);
    expect(fixed.domains.find((d) => d.id === 'd-landless')?.classification).toBe('borderlands');

    const reAudit = auditTerritoryClassifications({
      domains: fixed.domains,
      territories,
      settlements: [largeTown, smallTown],
      hexGridConfig: grid,
      calibration: cal,
    });
    expect(reAudit.mismatchCount).toBe(0);
    expect(reAudit.validCount).toBe(4);
  });

  it('enforces Barbarian Clanhold (always Outlands) and Transitional same-realm 24/48 mi rules (RR pp. 353–354)', () => {
    const hubA = hexToImagePoint({ q: 0, r: 0 }, grid, cal);
    const cityA = makeSettlement('city-a', 'Realm A City', hubA.x, hubA.y, 2500);
    const hubB = hexToImagePoint({ q: 20, r: 0 }, grid, cal);
    const cityB = makeSettlement('city-b', 'Foreign City', hubB.x, hubB.y, 2500);

    const domSovA = makeDomain('sov-a', 'Kingdom A', { classification: 'civilized' });
    const domSovB = makeDomain('sov-b', 'Kingdom B', { classification: 'civilized' });
    const domBarb = makeDomain('barb', 'Steppe Clanhold', {
      domainType: 'barbarian',
      classification: 'civilized', // wrong even right next to City A
    });
    const domTransCiv = makeDomain('trans-civ', 'Near Transitional', {
      domainType: 'transitional',
      liegeDomainId: 'sov-a',
      classification: 'outlands', // at 24 mi from City A (same realm) -> Civilized
    });
    const domTransBord = makeDomain('trans-bord', 'Mid Transitional', {
      domainType: 'transitional',
      liegeDomainId: 'sov-a',
      classification: 'civilized', // at 36 mi from City A (same realm, >24 & <=48) -> Borderlands
    });
    const domTransForeign = makeDomain('trans-foreign', 'Foreign-Adjacent Transitional', {
      domainType: 'transitional',
      liegeDomainId: 'sov-a',
      classification: 'civilized', // 6 mi from Foreign City B, >100 mi from Realm A -> Outlands!
    });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domSovA.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domSovB.id, [
      { resolution: 6, coord: { q: 20, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domBarb.id, [
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domTransCiv.id, [
      { resolution: 6, coord: { q: 4, r: 0 }, part: { kind: 'full' } }, // 24 mi from (0,0)
    ]);
    territories = assignTerritoryPieces(territories, domTransBord.id, [
      { resolution: 6, coord: { q: 6, r: 0 }, part: { kind: 'full' } }, // 36 mi from (0,0)
    ]);
    territories = assignTerritoryPieces(territories, domTransForeign.id, [
      { resolution: 6, coord: { q: 19, r: 0 }, part: { kind: 'full' } }, // 6 mi from foreign city B
    ]);

    const domains = [domSovA, domSovB, domBarb, domTransCiv, domTransBord, domTransForeign];
    const network = computeFeudalRealmNetwork({
      domains,
      rulers: [],
      directMetricsByDomainId: new Map(),
    });

    const report = auditTerritoryClassifications({
      domains,
      territories,
      settlements: [cityA, cityB],
      hexGridConfig: grid,
      calibration: cal,
      realmNetwork: network,
    });

    const byId = new Map(report.entries.map((e) => [e.domainId, e]));
    expect(byId.get('barb')?.expectedClassification).toBe('outlands');
    expect(byId.get('trans-civ')?.expectedClassification).toBe('civilized');
    expect(byId.get('trans-bord')?.expectedClassification).toBe('borderlands');
    expect(byId.get('trans-foreign')?.expectedClassification).toBe('outlands');
  });

  it('optionally credits RR p. 340 population/hex advancement only when includePopulationAdvancement is enabled', () => {
    const domBig = makeDomain('d-big', 'Populous Frontier', {
      classification: 'civilized',
      currentMoraleScore: 1,
    });
    const domMid = makeDomain('d-mid', 'Growing Frontier', {
      classification: 'borderlands',
      currentMoraleScore: 1,
    });
    const domLowMorale = makeDomain('d-low', 'Restless Frontier', {
      classification: 'borderlands',
      currentMoraleScore: 0,
    });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(
      territories,
      domBig.id,
      Array.from({ length: 7 }, (_, i) => ({
        resolution: 6 as const,
        coord: { q: i, r: 0 },
        part: { kind: 'full' as const },
      })),
    );
    territories = assignTerritoryPieces(
      territories,
      domMid.id,
      Array.from({ length: 5 }, (_, i) => ({
        resolution: 6 as const,
        coord: { q: i, r: 2 },
        part: { kind: 'full' as const },
      })),
    );
    territories = assignTerritoryPieces(
      territories,
      domLowMorale.id,
      Array.from({ length: 7 }, (_, i) => ({
        resolution: 6 as const,
        coord: { q: i, r: 4 },
        part: { kind: 'full' as const },
      })),
    );

    const demos = new Map<string, DomainDemographicSummary>([
      ['d-big', makeDemoSummary('d-big', 1200)],
      ['d-mid', makeDemoSummary('d-mid', 925)],
      ['d-low', makeDemoSummary('d-low', 1500)],
    ]);

    // Strict mode (default): no hubs -> all three expect Outlands
    const strictReport = auditTerritoryClassifications({
      domains: [domBig, domMid, domLowMorale],
      territories,
      settlements: [],
      hexGridConfig: grid,
      calibration: cal,
      domainDemographics: demos,
      options: { includePopulationAdvancement: false },
    });
    expect(strictReport.mismatchCount).toBe(3);

    // With RR p. 340 advancement enabled: d-big -> Civilized, d-mid -> Borderlands, d-low (morale 0) -> Outlands
    const advReport = auditTerritoryClassifications({
      domains: [domBig, domMid, domLowMorale],
      territories,
      settlements: [],
      hexGridConfig: grid,
      calibration: cal,
      domainDemographics: demos,
      options: { includePopulationAdvancement: true },
    });
    const byId = new Map(advReport.entries.map((e) => [e.domainId, e]));
    expect(byId.get('d-big')?.expectedClassification).toBe('civilized');
    expect(byId.get('d-big')?.isCorrect).toBe(true);
    expect(byId.get('d-mid')?.expectedClassification).toBe('borderlands');
    expect(byId.get('d-mid')?.isCorrect).toBe(true);
    expect(byId.get('d-low')?.expectedClassification).toBe('outlands');
    expect(byId.get('d-low')?.isCorrect).toBe(false);
  });

  it('derives JJ p. 71 coastal and open sea hex classifications across 1, 2, 3, and 4 hexes offshore', () => {
    const layers = createEmptyMultiscaleLayers();
    // Claimed Civilized shore hex at (0,0), water hexes at (1,0), (2,0), (3,0), (4,0)
    layers.hexes6mi = updateHexRecords(
      layers.hexes6mi,
      [
        { q: 1, r: 0 },
        { q: 2, r: 0 },
        { q: 3, r: 0 },
        { q: 4, r: 0 },
      ],
      (r) => ({ ...r, terrain: 'water' }),
    );
    const domShore = makeDomain('d-shore', 'Coastal Duchy', { classification: 'civilized' });
    const territories = assignTerritoryPieces([], domShore.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const idx = createTerritoryClassificationIndex({
      domains: [domShore],
      territories,
      hexLayers: layers,
      hexGridConfig: grid,
      calibration: cal,
    });

    // 1 hex (6 mi) offshore -> same as shoreland (Civilized)
    const sea1 = evaluateHexTerritoryClassificationFast({ q: 1, r: 0 }, 6, layers, idx, grid, cal);
    expect(sea1.whole.classification).toBe('civilized');
    expect(sea1.whole.source).toBe('sea_coastal');
    expect(sea1.whole.isWater).toBe(true);

    // 2 hexes (12 mi) and 3 hexes (18 mi) offshore -> 1 step down (Borderlands)
    const sea2 = evaluateHexTerritoryClassificationFast({ q: 2, r: 0 }, 6, layers, idx, grid, cal);
    expect(sea2.whole.classification).toBe('borderlands');
    expect(sea2.whole.source).toBe('sea_coastal');

    const sea3 = evaluateHexTerritoryClassificationFast({ q: 3, r: 0 }, 6, layers, idx, grid, cal);
    expect(sea3.whole.classification).toBe('borderlands');
    expect(sea3.whole.source).toBe('sea_coastal');

    // 4 hexes (24 mi) offshore -> Unsettled
    const sea4 = evaluateHexTerritoryClassificationFast({ q: 4, r: 0 }, 6, layers, idx, grid, cal);
    expect(sea4.whole.classification).toBe('unsettled');
    expect(sea4.whole.source).toBe('sea_open');

    // Verify stepDown floor
    expect(stepDownTerritoryClassification('civilized')).toBe('borderlands');
    expect(stepDownTerritoryClassification('borderlands')).toBe('outlands');
    expect(stepDownTerritoryClassification('outlands')).toBe('unsettled');
    expect(stepDownTerritoryClassification('unsettled')).toBe('unsettled');
  });

  it('handles half-hex splits with differing classifications and half-claimed / half-unsettled hexes', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = createDefaultHexRecord({ q: 0, r: 0 });
    const domCiv = makeDomain('d-civ', 'West Barony', { classification: 'civilized' });
    const domOut = makeDomain('d-out', 'East March', { classification: 'outlands' });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [
      {
        resolution: 6,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
    ]);
    territories = assignTerritoryPieces(territories, domOut.id, [
      {
        resolution: 6,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
    ]);
    // Lone half-hex at (2,0) -> negative is Borderlands, positive is Unsettled
    const domBord = makeDomain('d-bord', 'Lone March', { classification: 'borderlands' });
    territories = assignTerritoryPieces(territories, domBord.id, [
      {
        resolution: 6,
        coord: { q: 2, r: 0 },
        part: { kind: 'half', axis: 'horizontal', side: 'negative' },
      },
    ]);

    const idx = createTerritoryClassificationIndex({
      domains: [domCiv, domOut, domBord],
      territories,
      hexLayers: layers,
      hexGridConfig: grid,
      calibration: cal,
    });

    const splitBoth = evaluateHexTerritoryClassificationFast({ q: 0, r: 0 }, 6, layers, idx, grid, cal);
    expect(splitBoth.halfSplit?.negative.classification).toBe('civilized');
    expect(splitBoth.halfSplit?.positive.classification).toBe('outlands');

    const splitOne = evaluateHexTerritoryClassificationFast({ q: 2, r: 0 }, 6, layers, idx, grid, cal);
    expect(splitOne.halfSplit?.negative.classification).toBe('borderlands');
    expect(splitOne.halfSplit?.positive.classification).toBe('unsettled');
    expect(splitOne.halfSplit?.positive.source).toBe('unclaimed');
  });

  it('credits RR p. 340 same-realm urban settlement advancement and resolves 3-mi coastal sea and enclosing 6-mi domains', () => {
    const hubPt = hexToImagePoint({ q: 0, r: 0 }, grid, cal);
    const townPt = hexToImagePoint({ q: 7, r: 0 }, grid, cal); // 42 mi from hub
    const city = makeSettlement('hub', 'Capital City', hubPt.x, hubPt.y, 3000);
    const village = makeSettlement('vil', 'River Village', townPt.x, townPt.y, 120);

    const domCap = makeDomain('cap', 'Capital Duchy', { classification: 'civilized' });
    // Wide vassal domain extending to 15 hexes (90 mi), but owning a village 42 mi from same-realm Capital City
    const domWide = makeDomain('wide', 'Wide Barony', {
      liegeDomainId: 'cap',
      classification: 'civilized',
    });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCap.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 0, r: 1 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domWide.id, [
      { resolution: 6, coord: { q: 7, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 15, r: 0 }, part: { kind: 'full' } },
    ]);
    // 3-mi lone half-hex inside the 6-mi Civilized hex (0,1) claimed by an Outlands enclave
    const domEnclave = makeDomain('enc', 'Border Enclave', { classification: 'outlands' });
    territories = assignTerritoryPieces(territories, domEnclave.id, [
      {
        resolution: 3,
        coord: { q: 0, r: 2 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
    ]);

    const domains = [domCap, domWide, domEnclave];
    const network = computeFeudalRealmNetwork({
      domains,
      rulers: [],
      directMetricsByDomainId: new Map(),
    });

    // Strict distance audit flags Wide Barony as Outlands (>72 mi farthest piece)
    const strict = auditTerritoryClassifications({
      domains,
      territories,
      settlements: [city, village],
      hexGridConfig: grid,
      calibration: cal,
      realmNetwork: network,
      options: { includePopulationAdvancement: false },
    });
    expect(strict.entries.find((e) => e.domainId === 'wide')?.expectedClassification).toBe('outlands');

    // With RR p. 340 advancement enabled, River Village (42 mi <= 48 mi from friendly hub) qualifies Wide Barony as Civilized
    const withAdv = auditTerritoryClassifications({
      domains,
      territories,
      settlements: [city, village],
      hexGridConfig: grid,
      calibration: cal,
      realmNetwork: network,
      options: { includePopulationAdvancement: true },
    });
    expect(withAdv.entries.find((e) => e.domainId === 'wide')?.expectedClassification).toBe('civilized');

    // Multiscale 3-mi half-hex inside 6-mi Civilized domain (0,1): claimed half = Outlands, unclaimed half inherits enclosing 6-mi Civilized
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi = updateHexRecords(layers.hexes6mi, [{ q: 1, r: 0 }], (r) => ({
      ...r,
      terrain: 'water',
    }));
    const idx = createTerritoryClassificationIndex({
      domains,
      territories,
      hexLayers: layers,
      hexGridConfig: grid,
      calibration: cal,
    });
    const fineSplit = evaluateHexTerritoryClassificationFast({ q: 0, r: 2 }, 3, layers, idx, grid, cal);
    expect(fineSplit.halfSplit?.negative.classification).toBe('outlands');
    expect(fineSplit.halfSplit?.positive.classification).toBe('civilized');
    expect(fineSplit.halfSplit?.positive.domainId).toBe('cap');

    // 3-mi water hex (2,0) immediately adjacent to 6-mi Civilized land (0,0): <= 6 mi -> Civilized coastal sea
    const coastal3mi = evaluateHexTerritoryClassificationFast({ q: 2, r: 0 }, 3, layers, idx, grid, cal);
    expect(coastal3mi.whole.isWater).toBe(true);
    expect(coastal3mi.whole.classification).toBe('civilized');
    expect(coastal3mi.whole.source).toBe('sea_coastal');
  });
});
