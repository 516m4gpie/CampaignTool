import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  isHexDomainsEnabled,
  type MultiscaleHexLayers,
} from '../src/campaign/hexData';
import { type SettlementRecord } from '../src/campaign/worldEntities';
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
  computeHexCarryingCapacity,
  computeRegionalDemographicsSummary,
  resolveHexRecordForCap,
} from '../src/simulation/demographics';
import {
  applyDomainBigBrush,
  applyHexRuralRedistribution,
  distributeUrbanFamiliesByPriority,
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

it('uses the clipped fine half for the brush and monthly turn, preserving the opposite side', () => {
  const world = splitWorld();
  const brushed = brush(world, 'b', 180);
  expect(brushed.plan.currentRuralTotal).toBeCloseTo(120);
  const turn = applyMonthlyRuralDeltas(world, [{ domainId: 'b', deltaFamilies: 60 }]);
  for (const { hexLayers } of [turn, brushed]) {
    const updated = { ...world, hexLayers };
    expectPopulation(updated, [360, 180, 0, 0]);
    expectPopulation(reload(updated), [360, 180, 0, 0]);
    const profiles = hexLayers.hexes3mi['0,0']!.demographics!.halfOverrides!;
    expect(profiles.negative.churchFamilies).toBe(45);
    expect(profiles.positive.ruralFamilies).toBe(0);
  }
  expect(world.hexLayers.hexes3mi).toEqual({});
});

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

it('leaves inheritance live when only the unclaimed fine half overlaps a write', () => {
  const world = splitWorld();
  const turn = applyMonthlyRuralDeltas(world, [{ domainId: 'd', deltaFamilies: 12 }]);
  for (const { hexLayers } of [turn, brush(world, 'd', 12)]) {
    expect(hexLayers.hexes3mi).toEqual({});
    expectPopulation({ ...world, hexLayers }, [360, 120, 0, 12]);
  }
  const simultaneous = applyMonthlyRuralDeltas(world, [
    { domainId: 'd', deltaFamilies: 12 },
    { domainId: 'b', deltaFamilies: 20 },
  ]);
  expectPopulation({ ...world, hexLayers: simultaneous.hexLayers }, [360, 140, 0, 12]);
});

it('freezes two foreign halves independently on a coarse write', () => {
  const world = splitWorld(true);
  const turn = applyMonthlyRuralDeltas(world, [{ domainId: 'a', deltaFamilies: 60 }]);
  for (const { hexLayers } of [turn, brush(world, 'a', 420)]) {
    expectPopulation(reload({ ...world, hexLayers }), [420, 120, 0, 0]);
    expect(hexLayers.hexes3mi['0,0']?.demographics?.halfOverrides?.negative.churchFamilies).toBe(30);
  }
});

it('does not reorient population profiles to match a repainted ownership boundary', () => {
  const world = splitWorld();
  world.territories = assignTerritoryPieces([], 'a', [
    { coord: center, resolution: 6, part: { ...west, axis: 'horizontal' } },
  ]);
  const turn = applyMonthlyRuralDeltas(world, [{ domainId: 'a', deltaFamilies: 12 }]);
  expect(turn.byDomain.get('a')).toEqual({ appliedDelta: 0, unallocatedDelta: 12 });
  expect(turn.hexLayers).toBe(world.hexLayers);
  expect(brush(world, 'a', 50).hexLayers).toEqual(world.hexLayers);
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

it('measures growth, loss and exhaustion across twenty partially owned hexes', () => {
  const world = carvedWorld(20);
  // Each stored family in this setup contributes 0.75. Use independent expected totals.
  for (const [deltaFamilies, expected] of [
    [20, 20.25],
    [-20, -20.25],
    [40, 39.75],
    [-40, -39.75],
    [60, 60],
    [-7000, -6000],
  ] as const) {
    const turn = applyMonthlyRuralDeltas(world, [{ domainId: 'a', deltaFamilies }]);
    const result = turn.byDomain.get('a')!;
    expect
      .soft(result, 'requested ' + deltaFamilies)
      .toEqual({ appliedDelta: expected, unallocatedDelta: deltaFamilies - expected });
    expectPopulation(reload({ ...world, hexLayers: turn.hexLayers }), [6000 + expected, 2000, 0, 0]);
  }
});

it('prefers an exact whole-cell change for either sign', () => {
  for (const deltaFamilies of [1, -1]) {
    const world = carvedWorld(2);
    world.territories = world.territories.filter((p) => p.resolution === 6 || p.q === 0);
    const turn = applyMonthlyRuralDeltas(world, [{ domainId: 'a', deltaFamilies }]);
    expect(turn.byDomain.get('a')).toEqual({ appliedDelta: deltaFamilies, unallocatedDelta: 0 });
    expectPopulation({ ...world, hexLayers: turn.hexLayers }, [700 + deltaFamilies, 100, 0, 0]);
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

describe('allocation order', () => {
  it('uses coordinates to resolve ties before and after reload', () => {
    for (const deltaFamilies of [1, -1]) {
      const world = carvedWorld(2);
      world.territories = world.territories.filter((p) => p.resolution === 6).reverse();
      for (const input of [world, reload(world)]) {
        const turn = applyMonthlyRuralDeltas(input, [{ domainId: 'a', deltaFamilies }]);
        const brushed = brush(input, 'a', 800 + deltaFamilies);
        expect(turn.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(400 + deltaFamilies);
        expect(turn.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(400);
        expect(brushed.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(
          deltaFamilies > 0 ? 401 : 400,
        );
        expect(brushed.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(
          deltaFamilies > 0 ? 400 : 399,
        );
      }
    }
  });

  it('breaks urban ties by settlement ID', () => {
    const towns: SettlementRecord[] = ['b', 'a'].map((id) => ({
      id,
      name: id,
      x: 0,
      y: 0,
      settlementType: 'village',
      urbanFamilies: 100,
      marketClassOverride: null,
      isFortified: false,
      source: 'manual',
      tags: [],
      notes: '',
    }));
    for (const settlements of [towns, towns.slice().reverse()]) {
      const { allocations } = distributeUrbanFamiliesByPriority({
        settlements,
        targetUrbanFamilies: 201,
        applyUrban: true,
        mode: 'scale_existing',
        respectPinned: false,
      });
      expect(allocations.find((s) => s.settlementId === 'a')!.plannedUrbanFamilies).toBe(101);
    }
  });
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

  it('propagates geography through sparse layers and stops at explicit terrain', () => {
    const hexLayers = createEmptyMultiscaleLayers();
    const lookup = (resolution: 3 | 1) =>
      resolveHexRecordForCap(center, resolution, hexLayers, baseConfig, calibration);
    const landValue = (resolution: 3 | 1) =>
      evaluateHexLandValue({ baseConfig, calibration, coord: center, resolution, hexLayers, features: [] });
    hexLayers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'water' });
    hexLayers.hexes3mi['0,0'] = makeHex(0, 0, {
      demographics: createDefaultHexDemographics(10, { explicitOverride: true }),
    });
    const water = lookup(3);
    expect(water.terrain).toBe('water');
    expect(
      computeHexCarryingCapacity({
        baseConfig,
        calibration,
        coord: center,
        resolution: 3,
        hexRecord: water,
        hexLayers,
        domains: [],
        territories: [],
        rules: demographicRules,
      }).effectiveMaxRuralFamilies,
    ).toBe(0);

    hexLayers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', hasRiver: true, civilized: true });
    hexLayers.hexes3mi['0,0'] = makeHex(0, 0, { notes: 'Watchtower' });
    hexLayers.hexes1mi['0,0'] = makeHex(0, 0, {
      demographics: createDefaultHexDemographics(15, { explicitOverride: true }),
    });
    expect(lookup(1)).toMatchObject({
      terrain: 'farmland',
      hasRiver: true,
      civilized: true,
      demographics: { whole: { ruralFamilies: 15 } },
    });
    expect(landValue(1)).toMatchObject({ effectiveLV: 7, isRiverOverride: true });
    hexLayers.hexes3mi['0,0'] = makeHex(0, 0, { terrain: 'mountains' });
    expect(landValue(3)).toMatchObject({ effectiveLV: 4, isRiverOverride: false });

    hexLayers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'plains', civilized: true });
    hexLayers.hexes3mi['0,0'] = makeHex(0, 0, { hasRiver: true });
    expect(lookup(1)).toMatchObject({ terrain: 'plains', hasRiver: true, civilized: true });
  });
});
