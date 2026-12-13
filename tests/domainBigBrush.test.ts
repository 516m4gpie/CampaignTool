import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  type HexRecord,
} from '../src/campaign/hexData';
import { getEntityHexCoord, type SettlementRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import { assignTerritoryPieces, sanitizeDomainRecord } from '../src/politics/domains';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRaceComposition,
  createDefaultRuralProfile,
} from '../src/simulation/demographicTypes';
import { computeDomainDemographics, inspectHexDemographics } from '../src/simulation/demographics';
import {
  applyDomainBigBrush,
  applyHexRuralRedistribution,
  applySettlementUrbanRedistribution,
  distributeUrbanFamiliesByPriority,
  planDomainBigBrush,
  planHexRuralRedistribution,
  planSettlementUrbanRedistribution,
  type DomainBigBrushRequest,
} from '../src/simulation/domainBigBrush';
import { computeDomainEconomies } from '../src/simulation/economy';
import {
  arratGrid,
  brushRequest,
  cell,
  eastHalf,
  fiscalDomain,
  geometry,
  makeHex,
  makeSettlement,
  serfdom,
  simulationWorld,
  westHalf,
} from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const DEMO_RULES = createDefaultDemographicRules();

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
  it('fills minimums, defaults and caps in order, then routes overflow to the city', () => {
    const allocate = (targetUrbanFamilies: number) =>
      distributeUrbanFamiliesByPriority({
        settlements: [
          town('stl-v1', 'Oakhaven', 'village', 0),
          town('stl-city', 'Aurelia', 'city', 0),
          town('stl-lt', 'Millford', 'large_town', 0),
          town('stl-v2', 'Briarwood', 'village', 0),
        ],
        targetUrbanFamilies,
        mode: 'priority_by_tier',
        applyUrban: true,
        respectPinned: true,
      });
    const shortage = allocate(2800);
    expect(shortage.plannedTotal).toBe(2800);
    expect(shortage.allocations.map((a) => [a.settlementId, a.plannedUrbanFamilies, a.belowMin])).toEqual([
      ['stl-city', 2500, false],
      ['stl-lt', 300, true],
      ['stl-v1', 0, true],
      ['stl-v2', 0, true],
    ]);
    expect(shortage.warnings.length).toBeGreaterThanOrEqual(3);
    const defaults = allocate(4150);
    expect(defaults.allocations.map((a) => a.plannedUrbanFamilies)).toEqual([3000, 850, 150, 150]);
    expect(defaults.warnings).toEqual([]);
    const midBand = allocate(5500);
    expect(midBand.plannedTotal).toBe(5500);
    for (const a of midBand.allocations) {
      expect(a.plannedUrbanFamilies).toBeGreaterThanOrEqual(a.minFamilies);
      if (a.maxFamilies !== null) expect(a.plannedUrbanFamilies).toBeLessThanOrEqual(a.maxFamilies);
    }
    expect(midBand.warnings).toEqual([]);
    const overflow = allocate(7500);
    expect(overflow.plannedTotal).toBe(7500);
    expect(overflow.allocations.map((a) => a.plannedUrbanFamilies)).toEqual([5753, 1249, 249, 249]);
    expect(overflow.allocations[0]!.aboveMax).toBe(true);
    expect(overflow.warnings.some((w) => w.includes('overflow'))).toBe(true);
  });

  it('supports unbounded cities, pinned towns and proportional growth', () => {
    const settlements = [
      town('stl-metro', 'Imperial Seat', 'metropolis', 22000),
      town('stl-vil', 'Riverbend', 'village', 150),
      town('stl-ham', 'Crossroads', 'hamlet', 30),
    ];

    // Large urban target: Village caps at 249, Hamlet caps at 74, Metropolis absorbs the rest cleanly
    const res = distributeUrbanFamiliesByPriority({
      settlements,
      targetUrbanFamilies: 35000,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });
    expect(res.plannedTotal).toBe(35000);
    const byId = new Map(res.allocations.map((a) => [a.settlementId, a]));
    expect(byId.get('stl-vil')!.plannedUrbanFamilies).toBeLessThanOrEqual(249);
    expect(byId.get('stl-ham')!.plannedUrbanFamilies).toBeLessThanOrEqual(74);
    expect(byId.get('stl-ham')!.plannedUrbanFamilies).toBeGreaterThan(0);
    expect(byId.get('stl-metro')!.plannedUrbanFamilies).toBeGreaterThanOrEqual(20000);
    expect(res.warnings).toEqual([]);

    // Pinned settlement stays fixed while unpinned settlement receives remainder
    const pinnedRes = distributeUrbanFamiliesByPriority({
      settlements: [
        town('stl-city', 'Capital', 'city', 3200, { pinnedInDomainBrush: true }),
        town('stl-lt', 'Portside', 'large_town', 700),
      ],
      targetUrbanFamilies: 4200,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });
    expect(pinnedRes.allocations.map((a) => [a.settlementId, a.plannedUrbanFamilies])).toEqual([
      ['stl-city', 3200],
      ['stl-lt', 1000],
    ]);

    // Scale existing preserves relative ratios (3:1 -> 3000 & 1000)
    const scaled = distributeUrbanFamiliesByPriority({
      settlements: [town('stl-a', 'Alpha', 'city', 3000), town('stl-b', 'Beta', 'large_town', 1000)],
      targetUrbanFamilies: 2000,
      mode: 'scale_existing',
      applyUrban: true,
      respectPinned: true,
    });
    expect(scaled.allocations.map((a) => a.plannedUrbanFamilies)).toEqual([1500, 500]);
  });

  it('handles over-budget pins and empty starting populations', () => {
    // 1. Pinned sum > target -> unpinned set to 0 with warning
    const pinnedOver = distributeUrbanFamiliesByPriority({
      settlements: [
        town('stl-c', 'Capital', 'city', 3000, { pinnedInDomainBrush: true }),
        town('stl-v', 'Ham', 'village', 150),
      ],
      targetUrbanFamilies: 2000,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });
    expect(pinnedOver.allocations.map((a) => a.plannedUrbanFamilies)).toEqual([3000, 0]);
    expect(pinnedOver.warnings.some((w) => w.includes('exceeding target'))).toBe(true);

    // 2. All settlements pinned -> warning when target differs
    const allPinned = distributeUrbanFamiliesByPriority({
      settlements: [town('stl-c', 'Capital', 'city', 3000, { pinnedInDomainBrush: true })],
      targetUrbanFamilies: 4000,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });
    expect(allPinned.plannedTotal).toBe(3000);
    expect(allPinned.warnings.some((w) => w.includes('are pinned'))).toBe(true);

    // 3. scale_existing with all unpinned settlements at 0 falls back to priority_by_tier
    //    and emits exactly ONE overflow warning (no duplicate exceeds tier max warning)
    const zeroFallback = distributeUrbanFamiliesByPriority({
      settlements: [town('stl-v1', 'Oakhaven', 'village', 0), town('stl-v2', 'Briarwood', 'village', 0)],
      targetUrbanFamilies: 1000,
      mode: 'scale_existing',
      applyUrban: true,
      respectPinned: true,
    });
    expect(zeroFallback.plannedTotal).toBe(1000);
    expect(zeroFallback.warnings.length).toBe(1);
    expect(zeroFallback.warnings[0]).toContain('overflow');
  });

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

  it('fills empty cells or scales existing families', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Barony' }, '#3e78b2');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1100, 10);

    const territories = assignTerritoryPieces([], 'dom-1', [cell(6), cell(6, 1), cell(6, 2)]);

    // fill_empty keeps (0,0) fixed at 1100 and splits remaining 1400 evenly (700, 700) into empty hexes
    const filled = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules),
      request: brushRequest('dom-1', { applyRural: true, targetRuralFamilies: 2500, ruralMode: 'fill_empty' }),
    });

    expect(filled.hexLayers.hexes6mi['0,0']!.demographics?.whole.ruralFamilies).toBe(1100);
    expect(filled.hexLayers.hexes6mi['1,0']!.demographics?.whole.ruralFamilies).toBe(700);
    expect(filled.hexLayers.hexes6mi['2,0']!.demographics?.whole.ruralFamilies).toBe(700);

    // scale_existing doubles every hex proportionally (2500 -> 5000 => 2200, 1400, 1400)
    const scaled = applyDomainBigBrush({
      ...simulationWorld(filled.hexLayers, [dom], territories, rules),
      request: brushRequest('dom-1', {
        applyRural: true,
        targetRuralFamilies: 5000,
        ruralMode: 'scale_existing',
      }),
    });

    expect(scaled.hexLayers.hexes6mi['0,0']!.demographics?.whole.ruralFamilies).toBe(2200);
    expect(scaled.hexLayers.hexes6mi['1,0']!.demographics?.whole.ruralFamilies).toBe(1400);
    expect(scaled.hexLayers.hexes6mi['2,0']!.demographics?.whole.ruralFamilies).toBe(1400);
  });

  it('balances the church share around a pinned monastery', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Abbey Shire' }, '#5a8f69');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    // Pinned monastery hex: 1000 families, 100% church
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1000, 100, { pinnedInDomainBrush: true });

    const territories = assignTerritoryPieces([], 'dom-1', [cell(6), cell(6, 1), cell(6, 2)]);

    // Target 4000 rural + 40% church overall (= 1600 church total).
    // Pinned hex already has 1000 church -> unpinned 3000 need 600 church = 20% each.
    const applied = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules),
      request: brushRequest('dom-1', {
        applyRural: true,
        targetRuralFamilies: 4000,
        applyChurchPct: true,
        targetChurchPct: 40,
      }),
    });

    const demo = computeDomainDemographics([dom], territories, [], applied.hexLayers, ...arratGrid, rules).get(
      'dom-1',
    )!;

    expect(demo.ruralFamilies).toBe(4000);
    expect(demo.churchFamilies).toBe(1600);
    expect(demo.churchSharePct).toBeCloseTo(40, 5);
    expect(applied.hexLayers.hexes6mi['0,0']!.demographics?.whole.churchSharePct).toBe(100);
    expect(applied.hexLayers.hexes6mi['1,0']!.demographics?.whole.churchSharePct).toBe(20);
    expect(applied.hexLayers.hexes6mi['2,0']!.demographics?.whole.churchSharePct).toBe(20);
  });

  it('preserves hex, half and settlement pins through export', () => {
    const doc = createInitialCampaignDocument({
      campaignName: 'Big Brush Pin Test',
      calibration: ARRAT_DEFAULT_CALIBRATION,
      grid: ARRAT_DEFAULT_HEX_GRID,
    });

    const hexWhole = makeHexWithRural(0, 0, 500, 15, { pinnedInDomainBrush: true });
    const hexSplit = createDefaultHexRecord({ q: 1, r: 0 });
    hexSplit.demographics = {
      ...createDefaultHexDemographics(300),
      halfOverrides: {
        axis: 'vertical',
        negative: { ...createDefaultRuralProfile(150), pinnedInDomainBrush: true },
        positive: createDefaultRuralProfile(150),
      },
    };
    doc.hexes6mi['0,0'] = hexWhole;
    doc.hexes6mi['1,0'] = hexSplit;
    doc.settlements = [
      town('stl-pinned', 'Pinned City', 'city', 3000, { pinnedInDomainBrush: true }),
      town('stl-free', 'Open Town', 'large_town', 850),
    ];

    const json = serializeCampaignDocument(doc);
    const parsed = parseAndMigrateCampaignDocument(json);

    expect(parsed.hexes6mi['0,0']!.demographics?.whole.pinnedInDomainBrush).toBe(true);
    expect(parsed.hexes6mi['1,0']!.demographics?.halfOverrides?.negative.pinnedInDomainBrush).toBe(true);
    expect(parsed.hexes6mi['1,0']!.demographics?.halfOverrides?.positive.pinnedInDomainBrush).toBeUndefined();

    const byId = new Map(parsed.settlements.map((s) => [s.id, s]));
    expect(byId.get('stl-pinned')?.pinnedInDomainBrush).toBe(true);
    expect(byId.get('stl-free')?.pinnedInDomainBrush).toBeUndefined();
  });

  it('returns an empty plan for a landless domain', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-empty', name: 'Landless Title' }, '#999999');
    const plan = planDomainBigBrush({
      ...geometry,
      request: brushRequest('dom-empty', {
        applyRural: true,
        targetRuralFamilies: 500,
        applyChurchPct: true,
        targetChurchPct: 10,
        applyUrban: true,
        targetUrbanFamilies: 300,
      }),
      domains: [dom],
      territories: [],
      settlements: [],
      hexLayers: createEmptyMultiscaleLayers(),
    });

    expect(plan.hasAnyChanges).toBe(false);
    expect(plan.warnings.length).toBe(3);
  });

  it('uses local classifications on split cells and fine overrides', () => {
    const domCiv = sanitizeDomainRecord(
      { id: 'dom-civ', name: 'Civilized March', classification: 'civilized' },
      '#3e78b2',
    );
    const domOut = sanitizeDomainRecord(
      { id: 'dom-out', name: 'Outland Wilds', classification: 'outlands' },
      '#888844',
    );
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    // Mark (2,0) 6-mi as water so an unedited 3-mi piece inside it inherits 0 carrying capacity
    layers.hexes6mi['2,0'] = { ...createDefaultHexRecord({ q: 2, r: 0 }), terrain: 'water' };

    // Civilized owns 1 full 6-mi (cap 1400) + 1 half of split (1,0) (cap 700, NOT averaged 435!)
    // + 1 unedited 3-mi piece centered on water hex (2,0) (cap 0)
    const cfg3 = gridConfigForResolution(ARRAT_DEFAULT_HEX_GRID, 3);
    const waterCenter = hexToImagePoint({ q: 2, r: 0 }, ...arratGrid);
    // (4, 0) at 3-mi is centered exactly on (2, 0) at 6-mi
    expect(hexToImagePoint({ q: 4, r: 0 }, cfg3, ARRAT_DEFAULT_CALIBRATION).x).toBeCloseTo(waterCenter.x, 3);

    let territories = assignTerritoryPieces([], 'dom-civ', [cell(6), cell(6, 1, 0, westHalf), cell(3, 4)]);
    territories = assignTerritoryPieces(territories, 'dom-out', [cell(6, 1, 0, eastHalf)]);

    const plan = planDomainBigBrush({
      ...simulationWorld(layers, [domCiv, domOut], territories, rules),
      request: brushRequest('dom-civ', { applyRural: true, targetRuralFamilies: 1500 }),
    });

    const byKey = new Map(plan.ruralSlots.map((s) => [s.slotId, s]));
    expect(byKey.get('6:0,0:whole')!.carryingCapacity).toBeCloseTo(1400, 3);
    expect(byKey.get('6:1,0:negative')!.carryingCapacity).toBeCloseTo(700, 3);
    expect(byKey.get('3:4,0:whole')!.carryingCapacity).toBe(0);
    // 1500 split 1400 : 700 : 0 -> exact 1000 : 500 : 0
    expect(byKey.get('6:0,0:whole')!.plannedRawRural).toBe(1000);
    expect(byKey.get('6:1,0:negative')!.plannedRawRural).toBe(500);
    expect(byKey.get('3:4,0:whole')!.plannedRawRural).toBe(0);
  });

  it('applies serfdom changes only to the selected estates', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Free Marches' }, '#5a8f69');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    // Pin hex (0,0) at 1000 full serfs so we verify pins stay locked
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1000, 0, { pinnedInDomainBrush: true });
    layers.hexes6mi['1,0'] = makeHexWithRural(1, 0, 1000, 20);
    layers.hexes6mi['2,0'] = makeHexWithRural(2, 0, 1000, 20);

    const territories = assignTerritoryPieces([], 'dom-1', [cell(6), cell(6, 1), cell(6, 2)]);

    // 1. Apply 50/50 Full/Free to BOTH secular & church on unpinned hexes (1,0) & (2,0)
    const bothRes = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules),
      request: brushRequest('dom-1', {
        targetRuralFamilies: 3000,
        ruralMode: 'scale_existing',
        applySerfdom: true,
        targetSerfdomShares: { full_serf: 50, freeholder: 50 },
        serfdomScope: 'both',
      }),
    });

    // Pinned (0,0) remains 1000 full serfs
    expect(bothRes.hexLayers.hexes6mi['0,0']!.demographics?.whole.secularSerfdom).toEqual(
      serfdom({ full_serf: 1000 }),
    );
    // Unpinned (1,0) gets 400/400 secular and 100/100 church
    expect(bothRes.hexLayers.hexes6mi['1,0']!.demographics?.whole.secularSerfdom).toEqual(
      serfdom({ full_serf: 400, freeholder: 400 }),
    );
    expect(bothRes.hexLayers.hexes6mi['1,0']!.demographics?.whole.churchSerfdom).toEqual(
      serfdom({ full_serf: 100, freeholder: 100 }),
    );
    // Overall pooled: 2000 full + 1000 free = 1/3 exact -> Freedom +1
    const demoBoth = computeDomainDemographics(
      [dom],
      territories,
      [],
      bothRes.hexLayers,
      ...arratGrid,
      rules,
    ).get('dom-1')!;
    expect(demoBoth.freedomMorale.moraleModifier).toBe(1);
    expect(bothRes.plan.plannedFreedomMorale.moraleModifier).toBe(1);

    // 2. Apply church_only = 100% Free -> secular stays 400/400, church becomes 200 free
    const churchOnlyRes = applyDomainBigBrush({
      ...simulationWorld(bothRes.hexLayers, [dom], territories, rules),
      request: brushRequest('dom-1', {
        targetRuralFamilies: 3000,
        ruralMode: 'scale_existing',
        applySerfdom: true,
        targetSerfdomShares: { freeholder: 100 },
        serfdomScope: 'church_only',
      }),
    });
    expect(churchOnlyRes.hexLayers.hexes6mi['1,0']!.demographics?.whole.secularSerfdom).toEqual(
      serfdom({ full_serf: 400, freeholder: 400 }),
    );
    expect(churchOnlyRes.hexLayers.hexes6mi['1,0']!.demographics?.whole.churchSerfdom).toEqual(
      serfdom({ freeholder: 200 }),
    );

    // 3. Apply secular_only = 100% 1/3 Serf -> church stays 200 free, secular becomes 800 one_third_serf
    const secularOnlyRes = applyDomainBigBrush({
      ...simulationWorld(churchOnlyRes.hexLayers, [dom], territories, rules),
      request: brushRequest('dom-1', {
        targetRuralFamilies: 3000,
        ruralMode: 'scale_existing',
        applySerfdom: true,
        targetSerfdomShares: { one_third_serf: 100 },
        serfdomScope: 'secular_only',
      }),
    });
    expect(secularOnlyRes.hexLayers.hexes6mi['1,0']!.demographics?.whole.secularSerfdom).toEqual(
      serfdom({ one_third_serf: 800 }),
    );
    expect(secularOnlyRes.hexLayers.hexes6mi['1,0']!.demographics?.whole.churchSerfdom).toEqual(
      serfdom({ freeholder: 200 }),
    );
  });

  it('applies ancestry changes only to the selected population', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Border Duchy' }, '#3e78b2');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1000, 0);
    layers.hexes6mi['1,0'] = makeHexWithRural(1, 0, 1000, 0, { pinnedInDomainBrush: true });

    const territories = assignTerritoryPieces([], 'dom-1', [cell(6), cell(6, 1)]);

    const settlements = [
      town('stl-open', 'Crossroads City', 'city', 3000, { q: 0, r: 0 }),
      town('stl-pinned', 'Human Bastion', 'large_town', 800, { q: 1, r: 0, pinnedInDomainBrush: true }),
    ];

    // 1. Apply 70% Humans, 20% Dwarves, 10% Elves to rural_and_urban
    const applied = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules, settlements),
      request: brushRequest('dom-1', {
        targetRuralFamilies: 2000,
        ruralMode: 'scale_existing',
        targetUrbanFamilies: 3800,
        applyRaceComposition: true,
        targetRaceComposition: { humans: 70, dwarves: 20, elves: 10, halflings: 0 },
        raceScope: 'rural_and_urban',
      }),
    });

    expect(applied.hexLayers.hexes6mi['0,0']!.demographics?.whole.raceComposition).toEqual({
      humans: 70,
      elves: 10,
      dwarves: 20,
      halflings: 0,
    });
    // Pinned hex (1,0) remains 100% Human
    expect(applied.hexLayers.hexes6mi['1,0']!.demographics?.whole.raceComposition.humans).toBe(100);

    const byId = new Map(applied.settlements.map((s) => [s.id, s]));
    expect(byId.get('stl-open')!.raceComposition).toEqual({ humans: 70, elves: 10, dwarves: 20, halflings: 0 });
    // Pinned settlement remains default/unset
    expect(byId.get('stl-pinned')!.raceComposition).toBeUndefined();

    // 2. Apply urban_only back to 100% Human -> clears settlement.raceComposition to null while keeping rural hex at 70/20/10
    const urbanReset = applyDomainBigBrush({
      ...simulationWorld(applied.hexLayers, [dom], territories, rules, applied.settlements),
      request: brushRequest('dom-1', {
        targetRuralFamilies: 2000,
        ruralMode: 'scale_existing',
        targetUrbanFamilies: 3800,
        applyRaceComposition: true,
        targetRaceComposition: { humans: 100, dwarves: 0, elves: 0, halflings: 0 },
        raceScope: 'urban_only',
      }),
    });
    const byId2 = new Map(urbanReset.settlements.map((s) => [s.id, s]));
    expect(byId2.get('stl-open')!.raceComposition).toBeNull();
    expect(urbanReset.hexLayers.hexes6mi['0,0']!.demographics?.whole.raceComposition.dwarves).toBe(20);
  });

  it('balances unequal capacities uniformly by area', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Highridge' }, '#7d6aa8');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    // Civilized (cap 1400) vs Outlands (cap 340) -> carrying_capacity produces a steep skew
    const hex0 = makeHexWithRural(0, 0, 0, 0, { terrain: 'plains' });
    hex0.demographics!.classificationOverride = 'civilized';
    const hex1 = makeHexWithRural(1, 0, 0, 0, { terrain: 'mountains' });
    hex1.demographics!.classificationOverride = 'outlands';
    layers.hexes6mi['0,0'] = hex0;
    layers.hexes6mi['1,0'] = hex1;

    const territories = assignTerritoryPieces([], 'dom-1', [cell(6), cell(6, 1)]);

    const skewed = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules),
      request: brushRequest('dom-1', { applyRural: true, targetRuralFamilies: 1200 }),
    });
    const skewedPlains = skewed.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies;
    const skewedMtns = skewed.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies;
    expect(skewedPlains).toBeGreaterThan(skewedMtns * 2);
    expect(skewedPlains + skewedMtns).toBe(1200);

    // Fix domain total at 1,200 and redistribute uniformly by hex area -> 600 / 600
    const even = applyDomainBigBrush({
      ...simulationWorld(skewed.hexLayers, [dom], territories, rules),
      request: brushRequest('dom-1', { applyRural: true, targetRuralFamilies: 1200, ruralMode: 'uniform' }),
    });
    expect(even.plan.hasAnyChanges).toBe(true);
    expect(even.plan.currentRuralTotal).toBe(1200);
    expect(even.plan.plannedRuralTotal).toBe(1200);
    expect(even.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(600);
    expect(even.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(600);
  });

  it('keeps the rural total fixed on hex edits', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Crownland' }, '#3d7ab8');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Borderland' }, '#b85c3d');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1200, 10, { terrain: 'plains' });
    layers.hexes6mi['1,0'] = makeHexWithRural(1, 0, 200, 10, { terrain: 'plains' });
    layers.hexes6mi['2,0'] = makeHexWithRural(2, 0, 200, 10, { terrain: 'plains' });

    const terr3 = assignTerritoryPieces([], 'dom-a', [cell(6), cell(6, 1), cell(6, 2)]);

    // 1. Reduce Hex (0,0) from 1,200 -> 600 with fixed domain total 1,600 -> Hex (1,0) & (2,0) become 500 & 500
    const step1 = applyHexRuralRedistribution({
      ...simulationWorld(layers, [domA], terr3, rules),
      request: {
        domainId: 'dom-a',
        resolution: 6,
        coord: { q: 0, r: 0 },
        halfSide: 'whole',
        targetHexRuralFamilies: 600,
        redistributionMode: 'scale_existing',
        respectPinned: true,
      },
    });
    expect(step1.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(600);
    expect(step1.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(500);
    expect(step1.hexLayers.hexes6mi['2,0']!.demographics!.whole.ruralFamilies).toBe(500);
    // Editing with fixed total does NOT force-pin the edited hex
    expect(step1.hexLayers.hexes6mi['0,0']!.demographics!.whole.pinnedInDomainBrush).toBeFalsy();

    // 2. Pin Hex (1,0) at 500, then edit Hex (0,0) to 900 -> Hex (1,0) stays 500, Hex (2,0) becomes 200
    const withPinned = {
      ...step1.hexLayers,
      hexes6mi: {
        ...step1.hexLayers.hexes6mi,
        ['1,0']: makeHexWithRural(1, 0, 500, 10, { terrain: 'plains', pinnedInDomainBrush: true }),
      },
    };
    const step2 = applyHexRuralRedistribution({
      ...simulationWorld(withPinned, [domA], terr3, rules),
      request: {
        domainId: 'dom-a',
        resolution: 6,
        coord: { q: 0, r: 0 },
        halfSide: 'whole',
        targetHexRuralFamilies: 900,
        redistributionMode: 'scale_existing',
        respectPinned: true,
      },
    });
    expect(step2.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(900);
    expect(step2.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(500);
    expect(step2.hexLayers.hexes6mi['2,0']!.demographics!.whole.ruralFamilies).toBe(200);

    // 3. Plan preview flags exceedsFixedTotal accurately when target > fixedTotal - otherPinned
    const overflow = {
      ...geometry,
      request: {
        domainId: 'dom-a',
        resolution: 6,
        coord: { q: 0, r: 0 },
        halfSide: 'whole',
        targetHexRuralFamilies: 1300,
        redistributionMode: 'scale_existing',
        respectPinned: true,
      },
      domains: [domA],
      territories: terr3,
      settlements: [],
      hexLayers: withPinned,
      demographicRules: rules,
    } as const;
    const overflowPlan = planHexRuralRedistribution(overflow);
    const rejected = applyHexRuralRedistribution(overflow);
    expect(rejected.redistributionPlan.canRedistribute).toBe(false);
    expect(rejected.hexLayers).toBe(withPinned);
    expect(overflowPlan).toMatchObject({
      canRedistribute: false,
      maxHexRawToKeepFixed: 1100,
      exceedsFixedTotal: true,
    });

    // 4. Split half-hex conservation: Domain A owns (0,0) full + (2,0) negative half; Domain B owns (2,0) positive half
    const splitLayers = createEmptyMultiscaleLayers();
    splitLayers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 700, 0, { terrain: 'plains' });
    splitLayers.hexes6mi['2,0'] = makeHexWithRural(2, 0, 600, 0, { terrain: 'plains' });
    let splitTerr = assignTerritoryPieces([], 'dom-a', [cell(6), cell(6, 2, 0, westHalf)]);
    splitTerr = assignTerritoryPieces(splitTerr, 'dom-b', [cell(6, 2, 0, eastHalf)]);

    const splitRedist = applyHexRuralRedistribution({
      ...simulationWorld(splitLayers, [domA, domB], splitTerr, rules),
      request: {
        domainId: 'dom-a',
        resolution: 6,
        coord: { q: 2, r: 0 },
        halfSide: 'negative',
        targetHexRuralFamilies: 100,
        redistributionMode: 'uniform',
        respectPinned: true,
      },
    });
    const splitDemo = computeDomainDemographics(
      [domA, domB],
      splitTerr,
      [],
      splitRedist.hexLayers,
      ...arratGrid,
      rules,
    );
    expect(splitDemo.get('dom-a')!.ruralFamilies).toBeCloseTo(1000, 1);
    expect(splitDemo.get('dom-b')!.ruralFamilies).toBeCloseTo(300, 1);
    expect(splitRedist.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(900);

    // 5. Un-overridden 3-mi hex inside a single 6-mi domain materializes cleanly and conserves domain total
    const fineLayers = createEmptyMultiscaleLayers();
    fineLayers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1000, 0, { terrain: 'plains' });
    const fineTerr = assignTerritoryPieces([], 'dom-a', [cell(6)]);
    const fineRedist = applyHexRuralRedistribution({
      ...simulationWorld(fineLayers, [domA], fineTerr, rules),
      request: {
        domainId: 'dom-a',
        resolution: 3,
        coord: { q: 0, r: 0 },
        halfSide: 'whole',
        targetHexRuralFamilies: 400,
        redistributionMode: 'uniform',
        respectPinned: true,
      },
    });
    expect(fineRedist.hexLayers.hexes3mi['0,0']!.demographics?.whole.ruralFamilies).toBe(400);
    expect(fineRedist.hexLayers.hexes6mi['0,0']!.demographics?.whole.ruralFamilies).toBe(800);
    const fineDemo = computeDomainDemographics([domA], fineTerr, [], fineRedist.hexLayers, ...arratGrid, rules);
    expect(fineDemo.get('dom-a')!.ruralFamilies).toBeCloseTo(1000, 1);
  });

  it('a cached preview applies the same changes as a fresh plan', () => {
    const dom = fiscalDomain({ id: 'dom-1', name: 'Duchy', color: '#8866cc' });
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'plains',
      civilized: true,
      demographics: createDefaultHexDemographics(200),
    });
    const territories = assignTerritoryPieces([], dom.id, [cell(6)]);
    const request: DomainBigBrushRequest = brushRequest(dom.id, {
      applyRural: true,
      targetRuralFamilies: 400,
      ruralMode: 'scale_existing',
      urbanMode: 'scale_existing',
    });

    const plan = planDomainBigBrush({ ...simulationWorld(layers, [dom], territories, DEMO_RULES), request });

    const direct = applyDomainBigBrush({ ...simulationWorld(layers, [dom], territories, DEMO_RULES), request });
    const withPlan = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, DEMO_RULES),
      request,
      precomputedPlan: plan,
    });

    expect(withPlan.hexLayers.hexes6mi['0,0']?.demographics?.whole?.ruralFamilies).toBeCloseTo(400, 4);
    expect(withPlan.hexLayers).toEqual(direct.hexLayers);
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

  it('preserves vacant enclaves and lone foreign halves', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Coarse Lord' }, '#3e78b2');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Fine Enclave' }, '#c94c4c');
    const rules = createDefaultDemographicRules();

    // Case 1: Empty 6-mi hex owned by A with empty 3-mi enclave owned by B
    const layersZero = createEmptyMultiscaleLayers();
    let terrZero = assignTerritoryPieces([], 'dom-a', [cell(6)]);
    terrZero = assignTerritoryPieces(terrZero, 'dom-b', [cell(3)]);

    const resZero = applyDomainBigBrush({
      ...simulationWorld(layersZero, [domA, domB], terrZero, rules),
      request: brushRequest('dom-a', {
        applyRural: true,
        targetRuralFamilies: 600,
        applyChurchPct: true,
        targetChurchPct: 20,
      }),
    });

    const inspectB = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: resZero.hexLayers,
      domains: [domA, domB],
      territories: terrZero,
      rules,
    });
    expect(inspectB.totalRuralFamilies).toBe(0);
    expect(resZero.hexLayers.hexes3mi['0,0']?.demographics?.explicitOverride).toBe(true);

    // Case 2: Populated 6-mi hex owned by A with a LONE foreign 3-mi HALF-hex owned by B
    const layersHalf = createEmptyMultiscaleLayers();
    layersHalf.hexes6mi['0,0'] = makeHexWithRural(0, 0, 400, 10);
    let terrHalf = assignTerritoryPieces([], 'dom-a', [cell(6)]);
    terrHalf = assignTerritoryPieces(terrHalf, 'dom-b', [cell(3, 0, 0, westHalf)]);

    const beforeHalf = computeDomainDemographics([domA, domB], terrHalf, [], layersHalf, ...arratGrid, rules);
    const domBStartRural = beforeHalf.get('dom-b')!.ruralFamilies;

    const resHalf = applyDomainBigBrush({
      ...simulationWorld(layersHalf, [domA, domB], terrHalf, rules),
      request: brushRequest('dom-a', {
        applyRural: true,
        targetRuralFamilies: 800,
        applyChurchPct: true,
        targetChurchPct: 25,
      }),
    });

    const afterHalf = computeDomainDemographics(
      [domA, domB],
      terrHalf,
      [],
      resHalf.hexLayers,
      ...arratGrid,
      rules,
    );
    // Foreign lone 3-mi half keeps its original inherited population; A receives ~800 total (within <=1 fam integer storage quantization)!
    expect(afterHalf.get('dom-b')!.ruralFamilies).toBeCloseTo(domBStartRural, 0);
    expect(Math.abs(afterHalf.get('dom-a')!.ruralFamilies - 800)).toBeLessThanOrEqual(1);
    expect(afterHalf.get('dom-a')!.churchSharePct).toBeCloseTo(25, 0);
  });

  it('isolates the serfdom and ancestry of each owner', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Elven March' }, '#5ca977');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Human Barony' }, '#3e78b2');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 200, 0);

    let terr = assignTerritoryPieces([], 'dom-a', [cell(6, 0, 0, westHalf)]);
    terr = assignTerritoryPieces(terr, 'dom-b', [cell(6, 0, 0, eastHalf)]);

    const res = applyDomainBigBrush({
      ...simulationWorld(layers, [domA, domB], terr, rules),
      request: brushRequest('dom-a', {
        targetRuralFamilies: 100,
        ruralMode: 'scale_existing',
        applySerfdom: true,
        targetSerfdomShares: { freeholder: 100 },
        serfdomScope: 'both',
        applyRaceComposition: true,
        targetRaceComposition: { humans: 20, elves: 80, dwarves: 0, halflings: 0 },
        raceScope: 'rural_only',
      }),
    });

    const demo = computeDomainDemographics([domA, domB], terr, [], res.hexLayers, ...arratGrid, rules);
    expect(demo.get('dom-a')!.freedomMorale.moraleModifier).toBe(2);
    expect(demo.get('dom-a')!.totalRaceComposition.elves).toBeCloseTo(80, 1);
    expect(demo.get('dom-b')!.freedomMorale.moraleModifier).toBe(0);
    expect(demo.get('dom-b')!.totalRaceComposition.humans).toBeCloseTo(100, 1);
  });

  it('updates population, revenue and preview after changing an override', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Valemarch' }, '#3d7ab8');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 0, 0, { terrain: 'plains' });
    layers.hexes6mi['1,0'] = makeHexWithRural(1, 0, 0, 0, { terrain: 'plains' });

    const territories = assignTerritoryPieces([], 'dom-1', [cell(6), cell(6, 1)]);
    const settlements: SettlementRecord[] = [
      town('stl-c', 'Valecity', 'city', 0, { q: 0, r: 0 }),
      town('stl-v', 'Oakhurst', 'village', 0, { q: 1, r: 0 }),
    ];

    // Apply Big Brush: 2,000 rural (25% church) + 3,100 urban (3,000 city + 100 village)
    const brushed = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules, settlements),
      request: brushRequest('dom-1', {
        applyRural: true,
        targetRuralFamilies: 2000,
        applyChurchPct: true,
        targetChurchPct: 25,
        applyUrban: true,
        targetUrbanFamilies: 3100,
      }),
    });

    const econBefore = computeDomainEconomies(
      simulationWorld(brushed.hexLayers, [dom], territories, rules, brushed.settlements),
    ).get('dom-1')!;

    // Now manually edit Hex (0,0) from 1,000 -> 1,400 rural and Valecity -> 3,200 urban
    const villageFamAfterBrush = brushed.settlements.find((s) => s.id === 'stl-v')!.urbanFamilies;
    const expectedUrbanAfterEdit = 3200 + villageFamAfterBrush;
    const editedLayers = {
      ...brushed.hexLayers,
      hexes6mi: {
        ...brushed.hexLayers.hexes6mi,
        ['0,0']: makeHexWithRural(0, 0, 1400, 25, { terrain: 'plains' }),
      },
    };
    const editedSettlements = brushed.settlements.map((s) =>
      s.id === 'stl-c' ? { ...s, urbanFamilies: 3200 } : s,
    );

    const demoAfter = computeDomainDemographics(
      [dom],
      territories,
      editedSettlements,
      editedLayers,
      ...arratGrid,
      rules,
    ).get('dom-1')!;
    expect(Math.round(demoAfter.ruralFamilies)).toBe(2400);
    expect(demoAfter.urbanFamilies).toBe(expectedUrbanAfterEdit);
    expect(demoAfter.churchSharePct).toBeCloseTo(25, 1);

    const econAfter = computeDomainEconomies(
      simulationWorld(editedLayers, [dom], territories, rules, editedSettlements),
    ).get('dom-1')!;
    expect(Math.round(econAfter.ruralFamilies)).toBe(2400);
    expect(econAfter.urbanFamilies).toBe(expectedUrbanAfterEdit);
    expect(econAfter.ruralLandRevenueGp).toBeGreaterThan(econBefore.ruralLandRevenueGp);

    const nextPlan = planDomainBigBrush({
      ...simulationWorld(editedLayers, [dom], territories, rules, editedSettlements),
      request: brushRequest('dom-1', {
        targetRuralFamilies: 2400,
        ruralMode: 'scale_existing',
        targetChurchPct: 25,
        targetUrbanFamilies: expectedUrbanAfterEdit,
      }),
    });
    expect(Math.round(nextPlan.currentRuralTotal)).toBe(2400);
    expect(nextPlan.currentUrbanTotal).toBe(expectedUrbanAfterEdit);
  });

  it('includes exclusive fine cells in the rural budget', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Greenvale' }, '#4a8f5c');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1000, 10, { terrain: 'plains' });
    // GM switches to 3-mi scale and directly edits center 3-mi hex (0,0) to 500 fam (no 3-mi territory piece)
    const rec3 = createDefaultHexRecord({ q: 0, r: 0 });
    rec3.terrain = 'plains';
    rec3.demographics = {
      ...createDefaultHexDemographics(500, { explicitOverride: true }),
      whole: { ...createDefaultRuralProfile(500), churchMode: 'percent', churchSharePct: 10 },
    };
    layers.hexes3mi['0,0'] = rec3;

    const territories = assignTerritoryPieces([], 'dom-1', [cell(6)]);

    // computeDomainDemographics: 0.75 * 1000 + 500 = 1,250
    const demoBefore = computeDomainDemographics([dom], territories, [], layers, ...arratGrid, rules).get(
      'dom-1',
    )!;
    expect(demoBefore.ruralFamilies).toBeCloseTo(1250, 1);

    // planDomainBigBrush MUST match 1,250 exactly and expose 3:0,0:whole as editable
    const previewPlan = planDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules),
      request: brushRequest('dom-1', { applyRural: true, targetRuralFamilies: 2000, targetChurchPct: 10 }),
    });
    expect(previewPlan.currentRuralTotal).toBeCloseTo(1250, 1);
    const fineSlot = previewPlan.ruralSlots.find((s) => s.slotId === '3:0,0:whole');
    expect(fineSlot).toBeDefined();
    expect(fineSlot!.isReadOnlyShared).toBe(false);

    // Applying Big Brush to target 2,000 must land computeDomainDemographics at 2,000 (within <= 1 quantization)
    const applied = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules),
      request: brushRequest('dom-1', { applyRural: true, targetRuralFamilies: 2000, targetChurchPct: 10 }),
    });
    const demoAfter = computeDomainDemographics(
      [dom],
      territories,
      [],
      applied.hexLayers,
      ...arratGrid,
      rules,
    ).get('dom-1')!;
    expect(Math.abs(demoAfter.ruralFamilies - 2000)).toBeLessThanOrEqual(1);

    // Pinning the 3-mi override keeps it fixed at 500 while distributing remaining 1,500 into 6-mi (0,0)
    const pinnedApplied = applyDomainBigBrush({
      ...simulationWorld(layers, [dom], territories, rules),
      request: brushRequest('dom-1', {
        applyRural: true,
        targetRuralFamilies: 2000,
        targetChurchPct: 10,
        slotPinOverrides: { '3:0,0:whole': true },
      }),
    });
    expect(pinnedApplied.hexLayers.hexes3mi['0,0']!.demographics?.whole.ruralFamilies).toBe(500);
    const demoPinned = computeDomainDemographics(
      [dom],
      territories,
      [],
      pinnedApplied.hexLayers,
      ...arratGrid,
      rules,
    ).get('dom-1')!;
    expect(Math.abs(demoPinned.ruralFamilies - 2000)).toBeLessThanOrEqual(1);
  });

  it('keeps shared fine cells read-only', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Westmark' }, '#3d7ab8');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Eastmark' }, '#b85c3d');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHexWithRural(0, 0, 1000, 0, { terrain: 'plains' });
    layers.hexes6mi['1,0'] = makeHexWithRural(1, 0, 1000, 0, { terrain: 'plains' });
    // 3-mi hex (1,0) straddles 6-mi (0,0) and 6-mi (1,0)
    const straddle3 = createDefaultHexRecord({ q: 1, r: 0 });
    straddle3.terrain = 'plains';
    straddle3.demographics = createDefaultHexDemographics(400, { explicitOverride: true });
    layers.hexes3mi['1,0'] = straddle3;

    let territories = assignTerritoryPieces([], 'dom-a', [cell(6)]);
    territories = assignTerritoryPieces(territories, 'dom-b', [cell(6, 1)]);

    const demoBefore = computeDomainDemographics([domA, domB], territories, [], layers, ...arratGrid, rules);
    const beforeA = demoBefore.get('dom-a')!.ruralFamilies;
    const beforeB = demoBefore.get('dom-b')!.ruralFamilies;

    const appliedA = applyDomainBigBrush({
      ...simulationWorld(layers, [domA, domB], territories, rules),
      request: brushRequest('dom-a', { applyRural: true, targetRuralFamilies: 1500 }),
    });

    expect(appliedA.plan.currentRuralTotal).toBeCloseTo(beforeA, 1);
    const sharedSlot = appliedA.plan.ruralSlots.find((s) => s.slotId === '3:1,0:whole');
    expect(sharedSlot).toBeDefined();
    expect(sharedSlot!.isReadOnlyShared).toBe(true);
    expect(sharedSlot!.changed).toBe(false);
    expect(appliedA.plan.pinnedRuralSlotCount).toBe(0);

    // Straddling 3-mi hex stays untouched at 400 and Domain B stays 100% unchanged
    expect(appliedA.hexLayers.hexes3mi['1,0']!.demographics?.whole.ruralFamilies).toBe(400);
    const demoAfter = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      appliedA.hexLayers,
      ...arratGrid,
      rules,
    );
    expect(Math.abs(demoAfter.get('dom-a')!.ruralFamilies - 1500)).toBeLessThanOrEqual(1);
    expect(demoAfter.get('dom-b')!.ruralFamilies).toBeCloseTo(beforeB, 4);
  });

  it('uses whole cells to compensate for partially covered slots', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const domB = fiscalDomain({ id: 'dom-b', name: 'Enclave B' });
    let territories = assignTerritoryPieces([], domA.id, [cell(6), cell(6, 1)]);
    // Carve 25% of (0,0) with a centered 3-mi enclave -> (0,0) has uncarvedFraction = 0.75, (1,0) has 1.0
    territories = assignTerritoryPieces(territories, domB.id, [cell(3)]);
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', civilized: true });
    layers.hexes6mi['1,0'] = makeHex(1, 0, { terrain: 'farmland', civilized: true });

    const target = 501;
    const applied = applyDomainBigBrush({
      ...simulationWorld(layers, [domA, domB], territories, DEMO_RULES),
      request: brushRequest(domA.id, { applyRural: true, targetRuralFamilies: target, ruralMode: 'uniform' }),
    });

    const demoAfter = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      applied.hexLayers,
      ...arratGrid,
      DEMO_RULES,
    ).get(domA.id)!;
    expect(Math.round(demoAfter.ruralFamilies)).toBe(target);
  });

  it('can redistribute one side of an uncustomized split', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    let territories = assignTerritoryPieces([], domA.id, [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, domA.id, [cell(6, 0, 0, eastHalf)]);
    territories = assignTerritoryPieces(territories, domA.id, [cell(6, 1)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'farmland',
      civilized: true,
      demographics: createDefaultHexDemographics(200), // halfOverrides === null
    });
    layers.hexes6mi['1,0'] = makeHex(1, 0, {
      terrain: 'farmland',
      civilized: true,
      demographics: createDefaultHexDemographics(200),
    });

    const plan = planHexRuralRedistribution({
      ...simulationWorld(layers, [domA], territories, DEMO_RULES),
      request: {
        domainId: domA.id,
        resolution: 6,
        coord: { q: 0, r: 0 },
        halfSide: 'negative',
        targetHexRuralFamilies: 150,
        redistributionMode: 'scale_existing',
      },
    });
    expect(plan.canRedistribute).toBe(true);
    expect(plan.fixedDomainRuralTotal).toBe(400);

    const applied = applyHexRuralRedistribution({
      ...simulationWorld(layers, [domA], territories, DEMO_RULES),
      request: {
        domainId: domA.id,
        resolution: 6,
        coord: { q: 0, r: 0 },
        halfSide: 'negative',
        targetHexRuralFamilies: 150,
        redistributionMode: 'scale_existing',
      },
    });
    const demoAfter = computeDomainDemographics(
      [domA],
      territories,
      [],
      applied.hexLayers,
      ...arratGrid,
      DEMO_RULES,
    ).get(domA.id)!;
    expect(demoAfter.ruralFamilies).toBeCloseTo(400, 4);
    expect(applied.hexLayers.hexes6mi['0,0']!.demographics?.halfOverrides?.negative.ruralFamilies).toBe(150);
  });

  it('clips the protected enclave to the claimed half', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const domB = fiscalDomain({ id: 'dom-b', name: 'Barony B' });
    const cfg6 = gridConfigForResolution(BASE_GRID, 6);

    // Find a 3-mi hex straddling the border between 6-mi (0,0) and 6-mi (1,0)
    const p0 = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
    const p1 = hexToImagePoint({ q: 1, r: 0 }, cfg6, CALIBRATION);
    const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    const border3 = getEntityHexCoord(mid, BASE_GRID, 3, CALIBRATION);
    const border3Key = hexKey(border3);

    // Domain A owns 6-mi (0,0) (populated with 400 fam) and 6-mi (1,0) (empty: 0 fam)
    // Domain B owns ONLY the 'positive' (eastern, over (1,0)) half of border3
    let territories = assignTerritoryPieces([], domA.id, [cell(6), cell(6, 1)]);
    territories = assignTerritoryPieces(territories, domB.id, [
      { resolution: 3, coord: border3, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'farmland',
      civilized: true,
      demographics: createDefaultHexDemographics(400),
    });
    layers.hexes6mi['1,0'] = makeHex(1, 0, {
      terrain: 'farmland',
      civilized: true,
      demographics: createDefaultHexDemographics(0),
    });

    const beforeB = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      layers,
      ...arratGrid,
      DEMO_RULES,
    ).get(domB.id)!;

    const applied = applyDomainBigBrush({
      ...simulationWorld(layers, [domA, domB], territories, DEMO_RULES),
      request: brushRequest(domA.id, {
        applyRural: true,
        targetRuralFamilies: 800,
        ruralMode: 'uniform',
        respectPinned: false,
      }),
    });

    // Domain B's frozen positive half (over empty (1,0)) must remain unchanged (~beforeB)
    // rather than inheriting half of (0,0)'s 400 families via whole-hex sampling
    const afterB = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      applied.hexLayers,
      ...arratGrid,
      DEMO_RULES,
    ).get(domB.id)!;
    expect(afterB.ruralFamilies).toBeCloseTo(beforeB.ruralFamilies, 0);
    expect(
      applied.hexLayers.hexes3mi[border3Key]?.demographics?.halfOverrides?.positive.ruralFamilies,
    ).toBeLessThanOrEqual(Math.ceil(beforeB.ruralFamilies) + 1);
  });
});
