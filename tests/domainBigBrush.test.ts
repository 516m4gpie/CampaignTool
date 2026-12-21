import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  type HexRecord,
} from '../src/campaign/hexData';
import { type SettlementRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import { assignTerritoryPieces, sanitizeDomainRecord } from '../src/politics/domains';
import {
  createDefaultDemographicRules,
  createDefaultRaceComposition,
} from '../src/simulation/demographicTypes';
import { computeDomainDemographics } from '../src/simulation/demographics';
import {
  applyDomainBigBrush,
  applySettlementUrbanRedistribution,
  planDomainBigBrush,
  planSettlementUrbanRedistribution,
} from '../src/simulation/domainBigBrush';
import {
  arratGrid,
  brushRequest,
  cell,
  eastHalf,
  geometry,
  makeDomain,
  makeSettlement,
  serfdom,
  simulationWorld,
  westHalf,
} from './fixtures';

function town(
  id: string,
  name: string,
  settlementType: SettlementRecord['settlementType'],
  urbanFamilies: number,
  options?: {
    q?: number;
    r?: number;
    domainIdOverride?: string | null;
    pinnedInDomainBrush?: boolean;
    isFreeCity?: boolean;
  },
): SettlementRecord {
  const pt = hexToImagePoint({ q: options?.q ?? 0, r: options?.r ?? 0 }, ...arratGrid);
  return makeSettlement(id, pt.x, pt.y, urbanFamilies, {
    name,
    settlementType,
    domainIdOverride: options?.domainIdOverride ?? null,
    ...(options?.pinnedInDomainBrush ? { pinnedInDomainBrush: true } : {}),
    ...(options?.isFreeCity ? { isFreeCity: true } : {}),
  });
}

function makeHexWithRural(
  q: number,
  r: number,
  ruralFamilies: number,
  churchSharePct = 0,
  options?: { pinnedInDomainBrush?: boolean; terrain?: HexRecord['terrain'] },
): HexRecord {
  const base = createDefaultHexRecord({ q, r });
  const churchFamilies = Math.round((ruralFamilies * churchSharePct) / 100);
  const secularFamilies = ruralFamilies - churchFamilies;
  return {
    ...base,
    civilized: true,
    terrain: options?.terrain ?? 'farmland',
    demographics: {
      whole: {
        ruralFamilies,
        churchMode: 'percent',
        churchSharePct,
        churchFamilies,
        secularSerfdom: serfdom({ full_serf: secularFamilies }),
        churchSerfdom: serfdom({ full_serf: churchFamilies }),
        raceComposition: createDefaultRaceComposition(),
        ...(options?.pinnedInDomainBrush ? { pinnedInDomainBrush: true } : {}),
      },
      halfOverrides: null,
      classificationOverride: null,
      minerFamilies: 0,
      maxRuralFamiliesOverride: null,
    },
  };
}

describe('urban allocation', () => {
  it('keeps the urban total fixed on settlement edits', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Crownland' }, '#3d7ab8');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Neighbor' }, '#b85c3d');
    let territories = assignTerritoryPieces([], 'dom-a', [cell(6), cell(6, 1), cell(6, 2)]);
    territories = assignTerritoryPieces(territories, 'dom-b', [cell(6, 3)]);

    const settlements: SettlementRecord[] = [
      town('stl-city', 'Highcity', 'city', 3000, { q: 0, r: 0 }),
      town('stl-town1', 'Westtown', 'small_town', 800, { q: 1, r: 0 }),
      town('stl-town2', 'Easttown', 'small_town', 800, { q: 2, r: 0 }),
      town('stl-foreign', 'Othertown', 'small_town', 500, { q: 3, r: 0 }),
    ];

    // 1. Reduce Highcity 3,000 -> 2,600 with fixed domain urban total 4,600 (priority_by_tier)
    //    -> both small towns rise from 800 -> 1,000; foreign settlement untouched; Highcity not forced pinned
    const res1 = applySettlementUrbanRedistribution({
      ...geometry,
      request: {
        domainId: 'dom-a',
        settlementId: 'stl-city',
        targetSettlementUrbanFamilies: 2600,
        redistributionMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories,
      settlements,
    });
    const byId1 = new Map(res1.settlements.map((s) => [s.id, s]));
    expect(byId1.get('stl-city')!.urbanFamilies).toBe(2600);
    expect(byId1.get('stl-city')!.pinnedInDomainBrush).toBeFalsy();
    expect(byId1.get('stl-town1')!.urbanFamilies).toBe(1000);
    expect(byId1.get('stl-town2')!.urbanFamilies).toBe(1000);
    expect(byId1.get('stl-foreign')!.urbanFamilies).toBe(500);
    expect(res1.redistributionPlan.fixedDomainUrbanTotal).toBe(4600);
    expect(res1.redistributionPlan.plannedDomainUrbanTotal).toBe(4600);

    // 2. Pin Westtown at 1,000 and raise Highcity to 3,200 (scale_existing)
    //    -> Westtown stays 1,000, Easttown absorbs -600 -> 400, total stays 4,600
    const withPinned = res1.settlements.map((s) =>
      s.id === 'stl-town1' ? { ...s, pinnedInDomainBrush: true } : s,
    );
    const res2 = applySettlementUrbanRedistribution({
      ...geometry,
      request: {
        domainId: 'dom-a',
        settlementId: 'stl-city',
        targetSettlementUrbanFamilies: 3200,
        redistributionMode: 'scale_existing',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories,
      settlements: withPinned,
    });
    const byId2 = new Map(res2.settlements.map((s) => [s.id, s]));
    expect(byId2.get('stl-city')!.urbanFamilies).toBe(3200);
    expect(byId2.get('stl-town1')!.urbanFamilies).toBe(1000);
    expect(byId2.get('stl-town2')!.urbanFamilies).toBe(400);

    // 3. Overflow check: requesting 4,000 when Westtown is pinned at 1,000 -> max = 3,600, exceedsFixedTotal = true
    const overflow = {
      ...geometry,
      request: {
        domainId: 'dom-a',
        settlementId: 'stl-city',
        targetSettlementUrbanFamilies: 4000,
        redistributionMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories,
      settlements: withPinned,
    } as const;
    const overflowPlan = planSettlementUrbanRedistribution(overflow);
    const rejected = applySettlementUrbanRedistribution(overflow);
    expect(rejected.redistributionPlan.canRedistribute).toBe(false);
    expect(rejected.settlements).toEqual(withPinned);
    expect(overflowPlan).toMatchObject({
      canRedistribute: false,
      maxSettlementUrbanToKeepFixed: 3600,
      exceedsFixedTotal: true,
      plannedDomainUrbanTotal: 5000,
    });

    // 4. Single-settlement domain reports canRedistribute = false cleanly
    const singlePlan = planSettlementUrbanRedistribution({
      ...geometry,
      request: {
        domainId: 'dom-b',
        settlementId: 'stl-foreign',
        targetSettlementUrbanFamilies: 700,
        redistributionMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories,
      settlements,
    });
    expect(singlePlan.canRedistribute).toBe(false);
    expect(singlePlan.reason).toContain('only has one direct settlement');
  });
});

describe('domain distribution', () => {
  it('balances capacity, church share and settlement targets together', () => {
    const dom = sanitizeDomainRecord(
      { id: 'dom-1', name: 'Duchy of Arrat', classification: 'civilized' },
      '#3e78b2',
    );
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['2,0'] = { ...createDefaultHexRecord({ q: 2, r: 0 }), civilized: true };

    // 2 full 6-mi hexes (cap 1400 each) + 1 half 6-mi hex (cap 700) => total cap 3500
    const territories = assignTerritoryPieces([], 'dom-1', [cell(6), cell(6, 1), cell(6, 2, 0, westHalf)]);

    const settlements = [
      town('stl-city', 'Arrat City', 'city', 0, { q: 0, r: 0 }),
      town('stl-town', 'Eastford', 'large_town', 0, { q: 1, r: 0 }),
    ];

    const applied = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules, settlements),
      request: brushRequest('dom-1', {
        applyRural: true,
        targetRuralFamilies: 2500,
        applyChurchPct: true,
        targetChurchPct: 20,
        applyUrban: true,
        targetUrbanFamilies: 3850,
      }),
    });

    // Exact carrying-capacity split: 1000, 1000, 500; church 20% on every hex
    const demo = computeDomainDemographics(
      [dom],
      territories,
      applied.settlements,
      applied.hexLayers,
      ...arratGrid,
      rules,
    ).get('dom-1')!;

    expect(demo.ruralFamilies).toBe(2500);
    expect(demo.churchFamilies).toBe(500);
    expect(demo.churchSharePct).toBeCloseTo(20, 5);
    expect(demo.urbanFamilies).toBe(3850);

    expect(applied.hexLayers.hexes6mi['0,0']!.demographics?.whole.ruralFamilies).toBe(1000);
    expect(applied.hexLayers.hexes6mi['1,0']!.demographics?.whole.ruralFamilies).toBe(1000);
    expect(applied.hexLayers.hexes6mi['2,0']!.demographics?.halfOverrides?.negative.ruralFamilies).toBe(500);
    expect(applied.hexLayers.hexes6mi['2,0']!.demographics?.halfOverrides?.positive.ruralFamilies).toBe(0);

    // Urban: 3850 = exact defaults for City (3000) + Large Town (850)
    const stlById = new Map(applied.settlements.map((s) => [s.id, s]));
    expect(stlById.get('stl-city')!.urbanFamilies).toBe(3000);
    expect(stlById.get('stl-town')!.urbanFamilies).toBe(850);
    expect(stlById.get('stl-city')!.settlementType).toBe('city');

    // Church-only pass updates church % to 35% without altering rural family counts
    const churchOnly = applyDomainBigBrush({
      ...simulationWorld(applied.hexLayers, [dom], territories, rules, applied.settlements),
      request: brushRequest('dom-1', {
        targetRuralFamilies: 2500,
        ruralMode: 'scale_existing',
        applyChurchPct: true,
        targetChurchPct: 35,
        targetUrbanFamilies: 3850,
      }),
    });

    const demoAfterChurch = computeDomainDemographics(
      [dom],
      territories,
      churchOnly.settlements,
      churchOnly.hexLayers,
      ...arratGrid,
      rules,
    ).get('dom-1')!;
    expect(demoAfterChurch.ruralFamilies).toBe(2500);
    expect(demoAfterChurch.churchSharePct).toBeCloseTo(35, 5);
    expect(churchOnly.hexLayers.hexes6mi['0,0']!.demographics?.whole.churchSharePct).toBe(35);
  });
});

describe('ownership boundaries', () => {
  it('isolates split owners and nested foreign territory', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Domain A' }, '#3e78b2');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Domain B' }, '#c94c4c');
    const rules = createDefaultDemographicRules();

    // 1. Split hex shared between A and B without halfOverrides
    const layers1 = createEmptyMultiscaleLayers();
    layers1.hexes6mi['0,0'] = makeHexWithRural(0, 0, 200, 10);

    let terr1 = assignTerritoryPieces([], 'dom-a', [cell(6, 0, 0, westHalf)]);
    terr1 = assignTerritoryPieces(terr1, 'dom-b', [cell(6, 0, 0, eastHalf)]);

    const res1 = applyDomainBigBrush({
      ...simulationWorld(layers1, [domA, domB], terr1, rules),
      request: brushRequest('dom-a', {
        applyRural: true,
        targetRuralFamilies: 400,
        applyChurchPct: true,
        targetChurchPct: 25,
      }),
    });

    const demo1 = computeDomainDemographics([domA, domB], terr1, [], res1.hexLayers, ...arratGrid, rules);
    expect(demo1.get('dom-a')!.ruralFamilies).toBe(400);
    expect(demo1.get('dom-a')!.churchFamilies).toBe(100);
    expect(demo1.get('dom-b')!.ruralFamilies).toBe(100);
    expect(demo1.get('dom-b')!.churchFamilies).toBe(10);

    // 2. Coarse 6-mi hex owned by A with a 3-mi enclave owned by B inheriting from (0,0)
    const layers2 = createEmptyMultiscaleLayers();
    layers2.hexes6mi['0,0'] = makeHexWithRural(0, 0, 400, 10);

    const cfg3 = gridConfigForResolution(ARRAT_DEFAULT_HEX_GRID, 3);
    const center6 = hexToImagePoint({ q: 0, r: 0 }, ...arratGrid);
    // Find a 3-mi hex centered near (0,0) 6-mi center -> (0,0) at 3-mi shares exact origin
    expect(hexToImagePoint({ q: 0, r: 0 }, cfg3, ARRAT_DEFAULT_CALIBRATION).x).toBeCloseTo(center6.x, 3);

    let terr2 = assignTerritoryPieces([], 'dom-a', [cell(6)]);
    terr2 = assignTerritoryPieces(terr2, 'dom-b', [cell(3)]);

    const before2 = computeDomainDemographics([domA, domB], terr2, [], layers2, ...arratGrid, rules);
    const domBBeforeRural = before2.get('dom-b')!.ruralFamilies;
    const domBBeforeChurch = before2.get('dom-b')!.churchFamilies;
    expect(domBBeforeRural).toBeGreaterThan(0);

    const res2 = applyDomainBigBrush({
      ...simulationWorld(layers2, [domA, domB], terr2, rules),
      request: brushRequest('dom-a', {
        applyRural: true,
        targetRuralFamilies: 900,
        applyChurchPct: true,
        targetChurchPct: 50,
      }),
    });

    const after2 = computeDomainDemographics([domA, domB], terr2, [], res2.hexLayers, ...arratGrid, rules);
    // Domain B's 3-mi enclave was frozen before A's 6-mi hex changed -> 0 leakage!
    expect(after2.get('dom-b')!.ruralFamilies).toBeCloseTo(domBBeforeRural, 0);
    expect(after2.get('dom-b')!.churchFamilies).toBeCloseTo(domBBeforeChurch, 0);
    // Domain A hits its target 900 rural & ~50% church on its uncarved area
    expect(after2.get('dom-a')!.ruralFamilies).toBeCloseTo(900, 0);
    expect(after2.get('dom-a')!.churchSharePct).toBeCloseTo(50, 0);
  });

  it('uses the 125 fam/6-mi hex Barbarian Clanhold carrying capacity in Big Brush planning (full and split hexes)', () => {
    const rules = createDefaultDemographicRules();
    const domBarb = makeDomain('dom-barb', 'Steppe Clanhold', {
      domainType: 'barbarian',
      classification: 'borderlands', // stale legacy tag -> still Outlands + 125 cap
    });
    const domOut = makeDomain('dom-out', 'Frontier March', {
      domainType: 'regular',
      classification: 'outlands',
    });
    const layers = createEmptyMultiscaleLayers();
    let terr = assignTerritoryPieces([], domBarb.id, [cell(6, 0, 0), cell(6, 1, 0, westHalf)]);
    terr = assignTerritoryPieces(terr, domOut.id, [cell(6, 1, 0, eastHalf)]);

    const plan = planDomainBigBrush({
      ...simulationWorld(layers, [domBarb, domOut], terr, rules),
      request: brushRequest(domBarb.id, {
        applyRural: true,
        targetRuralFamilies: 150,
        ruralMode: 'carrying_capacity',
      }),
    });

    // 1 full 6-mi hex (125) + 1 half 6-mi hex (62.5) = 187.5 total carrying capacity
    expect(plan.ruralCarryingCapacityTotal).toBeCloseTo(187.5, 4);
    expect(plan.ruralSlots).toHaveLength(2);
    const fullSlot = plan.ruralSlots.find((s) => s.halfSide === 'whole');
    const halfSlot = plan.ruralSlots.find((s) => s.halfSide === 'negative');
    expect(fullSlot?.carryingCapacity).toBeCloseTo(125, 4);
    expect(halfSlot?.carryingCapacity).toBeCloseTo(62.5, 4);
    // Proportional 2:1 distribution across 125 and 62.5 gives 100 and 50 families
    expect(fullSlot?.plannedRawRural).toBe(100);
    expect(halfSlot?.plannedRawRural).toBe(50);
  });
});
