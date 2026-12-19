import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  isHexDomainsEnabled,
  type MultiscaleHexLayers,
} from '../src/campaign/hexData';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';
import { resolveHexAtResolution, resolveOverlayRecordFast } from '../src/geometry/multiscale';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import { assignTerritoryPieces, sanitizeDomainRecord, type DomainTerritoryPiece } from '../src/politics/domains';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
} from '../src/simulation/demographicTypes';
import {
  computeDomainDemographics,
  computeRegionalDemographicsSummary,
  resolveHexRecordForCap,
} from '../src/simulation/demographics';
import {
  applyDomainBigBrush,
  applyHexRuralRedistribution,
  type DomainBigBrushRequest,
} from '../src/simulation/domainBigBrush';
import { evaluateHexLandValue } from '../src/simulation/economy';
import { applyMonthlyRuralDeltas } from '../src/simulation/moraleSimulation';
import { asymmetricHoldings, brushRequest, makeHex } from './fixtures';

const baseConfig = ARRAT_DEFAULT_HEX_GRID;
const calibration = ARRAT_DEFAULT_CALIBRATION;
const demographicRules = createDefaultDemographicRules();
const domains = ['a', 'b', 'c', 'd'].map((id) => sanitizeDomainRecord({ id, name: id }, '#123456'));
const center = { q: 0, r: 0 };
const west = { kind: 'half', axis: 'vertical', side: 'negative' } as const;
const east = { ...west, side: 'positive' } as const;
const full = { kind: 'full' } as const;

function setup(territories: DomainTerritoryPiece[], hexLayers: MultiscaleHexLayers) {
  return { domains, territories, hexLayers, settlements: [], baseConfig, calibration, demographicRules };
}

type World = ReturnType<typeof setup>;

function reload({ territories, hexLayers }: World) {
  const doc = createInitialCampaignDocument({ ...hexLayers, domains, domainTerritories: territories });
  const loaded = parseAndMigrateCampaignDocument(serializeCampaignDocument(doc));
  return setup(loaded.domainTerritories, {
    hexes6mi: loaded.hexes6mi,
    hexes3mi: loaded.hexes3mi,
    hexes1mi: loaded.hexes1mi,
  });
}

function expectPopulation(world: World, expected: number[]) {
  const args = [
    domains,
    world.territories,
    [],
    world.hexLayers,
    baseConfig,
    calibration,
    demographicRules,
  ] as const;
  const summary = computeDomainDemographics(...args);
  domains.forEach(({ id }, i) => {
    expect(summary.get(id)!.ruralFamilies, id).toBeCloseTo(expected[i]!, 6);
  });
  const region = computeRegionalDemographicsSummary(...args);
  expect(region.ruralFamilies).toBeCloseTo(
    expected.reduce((a, b) => a + b, 0),
    6,
  );
}

function brush(world: World, domainId: string, targetRuralFamilies: number) {
  const request: DomainBigBrushRequest = brushRequest(domainId, {
    targetRuralFamilies,
    applyRural: true,
    ruralMode: 'scale_existing',
    respectPinned: false,
  });
  return applyDomainBigBrush({ ...world, request });
}

function splitWorld(twoFineOwners = false) {
  const { territories, hexLayers } = asymmetricHoldings();
  const holdings = twoFineOwners
    ? assignTerritoryPieces(territories, 'c', [{ coord: center, resolution: 3, part: east }])
    : territories;
  return setup(holdings, hexLayers);
}

function carvedWorld(count: number) {
  const layers = createEmptyMultiscaleLayers();
  const coarse = Array.from({ length: count }, (_, q) => ({
    coord: { q, r: 0 },
    resolution: 6 as const,
    part: full,
  }));
  for (const { coord } of coarse) {
    layers.hexes6mi[hexKey(coord)] = {
      ...createDefaultHexRecord(coord),
      terrain: 'farmland',
      civilized: true,
      hasRiver: true,
      hasMaritimeAccess: true,
      domainsEnabledOverride: false,
      demographics: createDefaultHexDemographics(400),
    };
  }
  const territories = assignTerritoryPieces(
    assignTerritoryPieces([], 'a', coarse),
    'b',
    coarse.map(({ coord }) => ({ coord: { q: 2 * coord.q, r: 0 }, resolution: 3, part: full })),
  );
  return setup(territories, layers);
}

it('plans against one snapshot and combines simultaneous writes to opposite halves', () => {
  for (const both of [false, true]) {
    const world = splitWorld(both);
    const changes = ['a', 'b', ...(both ? ['c'] : [])].map((domainId) => ({ domainId, deltaFamilies: 60 }));
    const turn = applyMonthlyRuralDeltas(world, changes);
    const reversed = applyMonthlyRuralDeltas(reload(world), changes.slice().reverse());
    for (const result of [turn, reversed]) {
      expectPopulation({ ...world, hexLayers: result.hexLayers }, [420, 180, both ? 60 : 0, 0]);
      for (const { domainId } of changes) {
        expect(result.byDomain.get(domainId)).toEqual({ appliedDelta: 60, unallocatedDelta: 0 });
      }
    }
    expect(turn.hexLayers.hexes3mi).toEqual(reversed.hexLayers.hexes3mi);
  }
});

it('keeps a nested 3-mile profile editable outside a 1-mile override', () => {
  const layers = createEmptyMultiscaleLayers();
  layers.hexes3mi['0,0'] = makeHex(0, 0, {
    demographics: createDefaultHexDemographics(90, { explicitOverride: true }),
  });
  layers.hexes1mi['0,0'] = makeHex(0, 0, {
    demographics: createDefaultHexDemographics(0, { explicitOverride: true }),
  });
  const world = setup(assignTerritoryPieces([], 'a', [{ coord: center, resolution: 6, part: full }]), layers);
  // Only 8/9 of the stored 3-mile population counts. Losing 8 families removes 9 raw.
  expectPopulation(world, [80, 0, 0, 0]);
  const turn = applyMonthlyRuralDeltas(world, [{ domainId: 'a', deltaFamilies: -8 }]);
  expect(turn.byDomain.get('a')).toEqual({ appliedDelta: -8, unallocatedDelta: 0 });
  for (const { hexLayers } of [turn, brush(world, 'a', 72)]) {
    expect(hexLayers.hexes3mi['0,0']?.demographics?.whole.ruralFamilies).toBe(81);
    expect(hexLayers.hexes1mi).toEqual(layers.hexes1mi);
    expectPopulation(reload({ ...world, hexLayers }), [72, 0, 0, 0]);
  }
});

it('keeps fractional totals fixed and rejects an edit that would round away a fraction', () => {
  const world = carvedWorld(2);
  world.territories = world.territories.filter((p) => p.resolution === 6 || p.q === 0);
  world.hexLayers.hexes6mi['0,0']!.demographics = createDefaultHexDemographics(401);
  const edit = (targetHexRuralFamilies: number) =>
    applyHexRuralRedistribution({
      ...world,
      request: {
        domainId: 'a',
        coord: center,
        resolution: 6,
        halfSide: 'whole',
        targetHexRuralFamilies,
        redistributionMode: 'scale_existing',
      },
    });
  const allowed = edit(405);
  expect(allowed.redistributionPlan.canRedistribute).toBe(true);
  expectPopulation({ ...world, hexLayers: allowed.hexLayers }, [700.75, 100, 0, 0]);
  const refused = edit(402);
  expect(refused.redistributionPlan.canRedistribute).toBe(false);
  expect(refused.hexLayers).toBe(world.hexLayers);
});

describe('geographic inheritance', () => {
  it('inherits geography and eligibility through sparse records at both finer scales', () => {
    const world = carvedWorld(1);
    const { hexLayers } = applyMonthlyRuralDeltas(world, [{ domainId: 'a', deltaFamilies: 90 }]);
    hexLayers.hexes1mi['0,0'] = { ...createDefaultHexRecord(center), notes: 'Survey' };
    for (const resolution of [3, 1] as const) {
      const args = [center, resolution, hexLayers, baseConfig, calibration] as const;
      const view = resolveHexAtResolution(...args);
      expect(view.provenance).toBe('direct');
      for (const record of [
        view.record,
        resolveOverlayRecordFast(...args)!.record,
        resolveHexRecordForCap(...args),
      ]) {
        expect(record).toMatchObject({
          terrain: 'farmland',
          civilized: true,
          hasRiver: true,
          hasMaritimeAccess: true,
        });
        expect(isHexDomainsEnabled(record)).toBe(false);
      }
      const lv = { coord: center, resolution, baseConfig, calibration, features: [] };
      expect(evaluateHexLandValue({ ...lv, hexLayers })).toEqual(
        evaluateHexLandValue({ ...lv, hexLayers: world.hexLayers }),
      );
    }
    const fine = hexLayers.hexes1mi['0,0']!;
    fine.domainsEnabledOverride = true;
    expect(
      isHexDomainsEnabled(resolveHexAtResolution(center, 1, hexLayers, baseConfig, calibration).record),
    ).toBe(true);
    fine.terrain = 'forest';
    expect(resolveOverlayRecordFast(center, 1, hexLayers, baseConfig, calibration)!.record).toMatchObject({
      terrain: 'forest',
      civilized: false,
      hasRiver: false,
    });
  });
});
