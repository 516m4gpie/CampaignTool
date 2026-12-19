import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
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
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import { computeFeudalRealmNetwork } from '../src/politics/rulers';
import { findIntersectingHexes } from '../src/geometry/multiscale';
import { cell, makeDomain } from './fixtures';
import {
  applyTerritoryClassificationFixes,
  auditTerritoryClassifications,
  createTerritoryClassificationIndex,
  evaluateHexTerritoryClassificationFast,
  stepDownTerritoryClassification,
} from '../src/politics/territoryClassification';

const grid = ARRAT_DEFAULT_HEX_GRID;
const cal = ARRAT_DEFAULT_CALIBRATION;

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

describe('ACKS II territory classifications, JJ p. 71 coastal sea, and Verify/Fix audit', () => {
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
    const domLandless = makeDomain('d-landless', 'Titular County', { classification: 'borderlands' });

    let territories = assignTerritoryPieces([], domCiv.id, [cell(6), cell(6, 8)]);
    territories = assignTerritoryPieces(territories, domStraddle.id, [cell(6, 7), cell(6, 9)]);
    territories = assignTerritoryPieces(territories, domBordEdge.id, [cell(6, 12)]);
    territories = assignTerritoryPieces(territories, domOut.id, [cell(6, 13), cell(6, 20)]);
    // The titular county still has a stored claim, entirely superseded by finer ownership.
    const distant = cell(6, 24);
    territories = assignTerritoryPieces(territories, domLandless.id, [distant]);
    const fine = findIntersectingHexes(distant.coord, 6, 3, grid, cal).map(({ coord }) => cell(3, coord.q, coord.r));
    territories = assignTerritoryPieces(territories, domOut.id, fine);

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

    // A report must not overwrite edits the GM made after the audit.
    const manual = { ...domCiv, classification: 'borderlands' as const };
    const stale = applyTerritoryClassificationFixes([manual, ...domains.slice(1)], report);
    expect(stale.changedCount).toBe(3);
    expect(stale.domains[0]).toBe(manual);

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

    // Coincident centers must agree across the three map scales.
    for (const [q, expected] of [[1, 'civilized'], [2, 'borderlands'], [3, 'borderlands'], [4, 'unsettled']] as const) {
      for (const scale of [6, 3, 1] as const) {
        const coord = { q: q * 6 / scale, r: 0 };
        const { whole } = evaluateHexTerritoryClassificationFast(coord, scale, layers, idx, grid, cal);
        if (q < 4) expect(whole.shoreDistanceMiles).toBeCloseTo(q * 6);
        expect(whole, q + ' offshore at ' + scale + ' mi').toMatchObject({
          classification: expected, isWater: true, source: q === 4 ? 'sea_open' : 'sea_coastal',
        });
      }
    }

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
});
