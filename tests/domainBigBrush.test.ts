import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  type HexRecord,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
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
import {
  computeDomainDemographics,
  inspectHexDemographics,
} from '../src/simulation/demographics';
import {
  applyDomainBigBrush,
  applyHexRuralRedistribution,
  applySettlementUrbanRedistribution,
  distributeUrbanFamiliesByPriority,
  planDomainBigBrush,
  planHexRuralRedistribution,
  planSettlementUrbanRedistribution,
} from '../src/simulation/domainBigBrush';
import { computeDomainEconomies } from '../src/simulation/economy';

function makeSettlement(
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
  const pt = hexToImagePoint(
    { q: options?.q ?? 0, r: options?.r ?? 0 },
    ARRAT_DEFAULT_HEX_GRID,
    ARRAT_DEFAULT_CALIBRATION,
  );
  return {
    id,
    name,
    x: pt.x,
    y: pt.y,
    settlementType,
    urbanFamilies,
    marketClassOverride: null,
    isFortified: false,
    source: 'manual',
    domainIdOverride: options?.domainIdOverride ?? null,
    ...(options?.pinnedInDomainBrush ? { pinnedInDomainBrush: true } : {}),
    ...(options?.isFreeCity ? { isFreeCity: true } : {}),
    tags: [],
    notes: '',
  };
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
        secularSerfdom: {
          full_serf: secularFamilies,
          two_thirds_serf: 0,
          one_third_serf: 0,
          freeholder: 0,
        },
        churchSerfdom: {
          full_serf: churchFamilies,
          two_thirds_serf: 0,
          one_third_serf: 0,
          freeholder: 0,
        },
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

describe('Domain-Level Big Brush (Rural, Church %, Priority Urban)', () => {
  it('distributes scarce urban pops in strict priority order by required settlement tier size', () => {
    const settlements = [
      makeSettlement('stl-v1', 'Oakhaven', 'village', 150),
      makeSettlement('stl-city', 'Aurelia', 'city', 3000),
      makeSettlement('stl-lt', 'Millford', 'large_town', 850),
      makeSettlement('stl-v2', 'Briarwood', 'village', 150),
    ];

    // Total required minimums = 2500 + 625 + 100 + 100 = 3325.
    // With 2800 families, City gets its full 2500 minimum first, Large Town gets 300, Villages get 0.
    const res = distributeUrbanFamiliesByPriority({
      settlements,
      targetUrbanFamilies: 2800,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });

    expect(res.plannedTotal).toBe(2800);
    expect(res.allocations.map((a) => [a.settlementId, a.plannedUrbanFamilies])).toEqual([
      ['stl-city', 2500],
      ['stl-lt', 300],
      ['stl-v1', 0],
      ['stl-v2', 0],
    ]);
    expect(res.allocations[0]!.belowMin).toBe(false);
    expect(res.allocations[1]!.belowMin).toBe(true);
    expect(res.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('fills exact defaults, water-fills within tier caps, and routes overflow to the highest tier', () => {
    const settlements = [
      makeSettlement('stl-city', 'Aurelia', 'city', 0),
      makeSettlement('stl-lt', 'Millford', 'large_town', 0),
      makeSettlement('stl-v1', 'Oakhaven', 'village', 0),
      makeSettlement('stl-v2', 'Briarwood', 'village', 0),
    ];

    // Exact sum of defaults: 3000 + 850 + 150 + 150 = 4150
    const atDefaults = distributeUrbanFamiliesByPriority({
      settlements,
      targetUrbanFamilies: 4150,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });
    expect(atDefaults.allocations.map((a) => a.plannedUrbanFamilies)).toEqual([3000, 850, 150, 150]);
    expect(atDefaults.warnings).toEqual([]);

    // Mid-band water-filling (5500): every settlement stays within [minFamilies, maxFamilies]
    const midBand = distributeUrbanFamiliesByPriority({
      settlements,
      targetUrbanFamilies: 5500,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });
    expect(midBand.plannedTotal).toBe(5500);
    for (const a of midBand.allocations) {
      expect(a.plannedUrbanFamilies).toBeGreaterThanOrEqual(a.minFamilies);
      if (a.maxFamilies !== null) {
        expect(a.plannedUrbanFamilies).toBeLessThanOrEqual(a.maxFamilies);
      }
    }
    expect(midBand.warnings).toEqual([]);

    // Overflow beyond combined caps (4999 + 1249 + 249 + 249 = 6746):
    // lower tiers stay capped at maxFamilies and +754 overflow goes to City (5753) with warning.
    const overflow = distributeUrbanFamiliesByPriority({
      settlements,
      targetUrbanFamilies: 7500,
      mode: 'priority_by_tier',
      applyUrban: true,
      respectPinned: true,
    });
    expect(overflow.plannedTotal).toBe(7500);
    expect(overflow.allocations.map((a) => a.plannedUrbanFamilies)).toEqual([5753, 1249, 249, 249]);
    expect(overflow.allocations[0]!.aboveMax).toBe(true);
    expect(overflow.warnings.some((w) => w.includes('overflow'))).toBe(true);
  });

  it('handles unbounded Metropolis + Hamlet + pinned settlements and scale_existing mode', () => {
    const settlements = [
      makeSettlement('stl-metro', 'Imperial Seat', 'metropolis', 22000),
      makeSettlement('stl-vil', 'Riverbend', 'village', 150),
      makeSettlement('stl-ham', 'Crossroads', 'hamlet', 30),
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
        makeSettlement('stl-city', 'Capital', 'city', 3200, { pinnedInDomainBrush: true }),
        makeSettlement('stl-lt', 'Portside', 'large_town', 700),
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
      settlements: [
        makeSettlement('stl-a', 'Alpha', 'city', 3000),
        makeSettlement('stl-b', 'Beta', 'large_town', 1000),
      ],
      targetUrbanFamilies: 2000,
      mode: 'scale_existing',
      applyUrban: true,
      respectPinned: true,
    });
    expect(scaled.allocations.map((a) => a.plannedUrbanFamilies)).toEqual([1500, 500]);
  });

  it('distributes rural families by carrying capacity across empty full & half hexes plus church % and urban pops in one pass', () => {
    const dom = sanitizeDomainRecord(
      { id: 'dom-1', name: 'Duchy of Arrat', classification: 'civilized' },
      '#3e78b2',
    );
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 2, r: 0 })] = {
      ...createDefaultHexRecord({ q: 2, r: 0 }),
      civilized: true,
    };

    // 2 full 6-mi hexes (cap 1400 each) + 1 half 6-mi hex (cap 700) => total cap 3500
    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      {
        resolution: 6,
        coord: { q: 2, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
    ]);

    const settlements = [
      makeSettlement('stl-city', 'Arrat City', 'city', 0, { q: 0, r: 0 }),
      makeSettlement('stl-town', 'Eastford', 'large_town', 0, { q: 1, r: 0 }),
    ];

    const applied = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 2500,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 20,
        applyUrban: true,
        targetUrbanFamilies: 3850,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    // Exact carrying-capacity split: 1000, 1000, 500; church 20% on every hex
    const demo = computeDomainDemographics(
      [dom],
      territories,
      applied.settlements,
      applied.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;

    expect(demo.ruralFamilies).toBe(2500);
    expect(demo.churchFamilies).toBe(500);
    expect(demo.churchSharePct).toBeCloseTo(20, 5);
    expect(demo.urbanFamilies).toBe(3850);

    expect(applied.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(1000);
    expect(applied.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(1000);
    expect(
      applied.hexLayers.hexes6mi[hexKey({ q: 2, r: 0 })]!.demographics?.halfOverrides?.negative
        .ruralFamilies,
    ).toBe(500);
    expect(
      applied.hexLayers.hexes6mi[hexKey({ q: 2, r: 0 })]!.demographics?.halfOverrides?.positive
        .ruralFamilies,
    ).toBe(0);

    // Urban: 3850 = exact defaults for City (3000) + Large Town (850)
    const stlById = new Map(applied.settlements.map((s) => [s.id, s]));
    expect(stlById.get('stl-city')!.urbanFamilies).toBe(3000);
    expect(stlById.get('stl-town')!.urbanFamilies).toBe(850);
    expect(stlById.get('stl-city')!.settlementType).toBe('city');

    // Church-only pass updates church % to 35% without altering rural family counts
    const churchOnly = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: false,
        targetRuralFamilies: 2500,
        ruralMode: 'scale_existing',
        applyChurchPct: true,
        targetChurchPct: 35,
        applyUrban: false,
        targetUrbanFamilies: 3850,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: applied.settlements,
      hexLayers: applied.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const demoAfterChurch = computeDomainDemographics(
      [dom],
      territories,
      churchOnly.settlements,
      churchOnly.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;
    expect(demoAfterChurch.ruralFamilies).toBe(2500);
    expect(demoAfterChurch.churchSharePct).toBeCloseTo(35, 5);
    expect(churchOnly.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.churchSharePct).toBe(35);
  });

  it('supports fill_empty and scale_existing rural modes to preserve GM-specified hexes', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Barony' }, '#3e78b2');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1100, 10);

    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'full' } },
    ]);

    // fill_empty keeps (0,0) fixed at 1100 and splits remaining 1400 evenly (700, 700) into empty hexes
    const filled = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 2500,
        ruralMode: 'fill_empty',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    expect(filled.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(1100);
    expect(filled.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(700);
    expect(filled.hexLayers.hexes6mi[hexKey({ q: 2, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(700);

    // scale_existing doubles every hex proportionally (2500 -> 5000 => 2200, 1400, 1400)
    const scaled = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 5000,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: filled.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    expect(scaled.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(2200);
    expect(scaled.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(1400);
    expect(scaled.hexLayers.hexes6mi[hexKey({ q: 2, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(1400);
  });

  it('balances residual church property % across unpinned hexes when a monastery hex is pinned', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Abbey Shire' }, '#5a8f69');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    // Pinned monastery hex: 1000 families, 100% church
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1000, 100, {
      pinnedInDomainBrush: true,
    });

    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'full' } },
    ]);

    // Target 4000 rural + 40% church overall (= 1600 church total).
    // Pinned hex already has 1000 church -> unpinned 3000 need 600 church = 20% each.
    const applied = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 4000,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 40,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const demo = computeDomainDemographics(
      [dom],
      territories,
      [],
      applied.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;

    expect(demo.ruralFamilies).toBe(4000);
    expect(demo.churchFamilies).toBe(1600);
    expect(demo.churchSharePct).toBeCloseTo(40, 5);
    expect(applied.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.churchSharePct).toBe(100);
    expect(applied.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.churchSharePct).toBe(20);
    expect(applied.hexLayers.hexes6mi[hexKey({ q: 2, r: 0 })]!.demographics?.whole.churchSharePct).toBe(20);
  });

  it('never leaks across split half-hexes or into overlapping foreign finer enclaves', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Domain A' }, '#3e78b2');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Domain B' }, '#c94c4c');
    const rules = createDefaultDemographicRules();

    // 1. Split hex shared between A and B without halfOverrides
    const layers1 = createEmptyMultiscaleLayers();
    layers1.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 200, 10);

    let terr1 = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    terr1 = assignTerritoryPieces(terr1, 'dom-b', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const res1 = applyDomainBigBrush({
      request: {
        domainId: 'dom-a',
        applyRural: true,
        targetRuralFamilies: 400,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 25,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories: terr1,
      settlements: [],
      hexLayers: layers1,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const demo1 = computeDomainDemographics(
      [domA, domB],
      terr1,
      [],
      res1.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(demo1.get('dom-a')!.ruralFamilies).toBe(400);
    expect(demo1.get('dom-a')!.churchFamilies).toBe(100);
    expect(demo1.get('dom-b')!.ruralFamilies).toBe(100);
    expect(demo1.get('dom-b')!.churchFamilies).toBe(10);

    // 2. Coarse 6-mi hex owned by A with a 3-mi enclave owned by B inheriting from (0,0)
    const layers2 = createEmptyMultiscaleLayers();
    layers2.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 400, 10);

    const cfg3 = gridConfigForResolution(ARRAT_DEFAULT_HEX_GRID, 3);
    const center6 = hexToImagePoint({ q: 0, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    // Find a 3-mi hex centered near (0,0) 6-mi center -> (0,0) at 3-mi shares exact origin
    expect(hexToImagePoint({ q: 0, r: 0 }, cfg3, ARRAT_DEFAULT_CALIBRATION).x).toBeCloseTo(center6.x, 3);

    let terr2 = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    terr2 = assignTerritoryPieces(terr2, 'dom-b', [
      { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const before2 = computeDomainDemographics(
      [domA, domB],
      terr2,
      [],
      layers2,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    const domBBeforeRural = before2.get('dom-b')!.ruralFamilies;
    const domBBeforeChurch = before2.get('dom-b')!.churchFamilies;
    expect(domBBeforeRural).toBeGreaterThan(0);

    const res2 = applyDomainBigBrush({
      request: {
        domainId: 'dom-a',
        applyRural: true,
        targetRuralFamilies: 900,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 50,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories: terr2,
      settlements: [],
      hexLayers: layers2,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const after2 = computeDomainDemographics(
      [domA, domB],
      terr2,
      [],
      res2.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    // Domain B's 3-mi enclave was frozen before A's 6-mi hex changed -> 0 leakage!
    expect(after2.get('dom-b')!.ruralFamilies).toBeCloseTo(domBBeforeRural, 0);
    expect(after2.get('dom-b')!.churchFamilies).toBeCloseTo(domBBeforeChurch, 0);
    // Domain A hits its target 900 rural & ~50% church on its uncarved area
    expect(after2.get('dom-a')!.ruralFamilies).toBeCloseTo(900, 0);
    expect(after2.get('dom-a')!.churchSharePct).toBeCloseTo(50, 0);
  });

  it('persists pinnedInDomainBrush on hexes, half-hexes, and settlements losslessly in schema v11', () => {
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
    doc.hexes6mi[hexKey({ q: 0, r: 0 })] = hexWhole;
    doc.hexes6mi[hexKey({ q: 1, r: 0 })] = hexSplit;
    doc.settlements = [
      makeSettlement('stl-pinned', 'Pinned City', 'city', 3000, { pinnedInDomainBrush: true }),
      makeSettlement('stl-free', 'Open Town', 'large_town', 850),
    ];

    const json = serializeCampaignDocument(doc);
    const parsed = parseAndMigrateCampaignDocument(json);

    expect(
      parsed.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.pinnedInDomainBrush,
    ).toBe(true);
    expect(
      parsed.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.halfOverrides?.negative
        .pinnedInDomainBrush,
    ).toBe(true);
    expect(
      parsed.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.halfOverrides?.positive
        .pinnedInDomainBrush,
    ).toBeUndefined();

    const byId = new Map(parsed.settlements.map((s) => [s.id, s]));
    expect(byId.get('stl-pinned')?.pinnedInDomainBrush).toBe(true);
    expect(byId.get('stl-free')?.pinnedInDomainBrush).toBeUndefined();
  });

  it('planDomainBigBrush reports zero changes and warnings gracefully on an unlanded domain', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-empty', name: 'Landless Title' }, '#999999');
    const plan = planDomainBigBrush({
      request: {
        domainId: 'dom-empty',
        applyRural: true,
        targetRuralFamilies: 500,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 10,
        applyUrban: true,
        targetUrbanFamilies: 300,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories: [],
      settlements: [],
      hexLayers: createEmptyMultiscaleLayers(),
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
    });

    expect(plan.hasAnyChanges).toBe(false);
    expect(plan.warnings.length).toBe(3);
  });

  it('matches buildCapacityAtoms on split civilized/outlands hexes and fine hexes inheriting water terrain', () => {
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
    layers.hexes6mi[hexKey({ q: 2, r: 0 })] = {
      ...createDefaultHexRecord({ q: 2, r: 0 }),
      terrain: 'water',
    };

    // Civilized owns 1 full 6-mi (cap 1400) + 1 half of split (1,0) (cap 700, NOT averaged 435!)
    // + 1 unedited 3-mi piece centered on water hex (2,0) (cap 0)
    const cfg3 = gridConfigForResolution(ARRAT_DEFAULT_HEX_GRID, 3);
    const waterCenter = hexToImagePoint({ q: 2, r: 0 }, ARRAT_DEFAULT_HEX_GRID, ARRAT_DEFAULT_CALIBRATION);
    // (4, 0) at 3-mi is centered exactly on (2, 0) at 6-mi
    expect(hexToImagePoint({ q: 4, r: 0 }, cfg3, ARRAT_DEFAULT_CALIBRATION).x).toBeCloseTo(
      waterCenter.x,
      3,
    );

    let territories = assignTerritoryPieces([], 'dom-civ', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      {
        resolution: 6,
        coord: { q: 1, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
      { resolution: 3, coord: { q: 4, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, 'dom-out', [
      {
        resolution: 6,
        coord: { q: 1, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
    ]);

    const plan = planDomainBigBrush({
      request: {
        domainId: 'dom-civ',
        applyRural: true,
        targetRuralFamilies: 1500,
        ruralMode: 'carrying_capacity',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domCiv, domOut],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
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

  it('freezes 0-family foreign 3-mi enclaves and lone foreign 3-mi half-hexes cleanly without leaking or breaking conservation', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Coarse Lord' }, '#3e78b2');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Fine Enclave' }, '#c94c4c');
    const rules = createDefaultDemographicRules();

    // Case 1: Empty 6-mi hex owned by A with empty 3-mi enclave owned by B
    const layersZero = createEmptyMultiscaleLayers();
    let terrZero = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    terrZero = assignTerritoryPieces(terrZero, 'dom-b', [
      { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const resZero = applyDomainBigBrush({
      request: {
        domainId: 'dom-a',
        applyRural: true,
        targetRuralFamilies: 600,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 20,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories: terrZero,
      settlements: [],
      hexLayers: layersZero,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const inspectB = inspectHexDemographics({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: resZero.hexLayers,
      domains: [domA, domB],
      territories: terrZero,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      rules,
    });
    expect(inspectB.totalRuralFamilies).toBe(0);
    expect(resZero.hexLayers.hexes3mi[hexKey({ q: 0, r: 0 })]?.demographics?.explicitOverride).toBe(true);

    // Case 2: Populated 6-mi hex owned by A with a LONE foreign 3-mi HALF-hex owned by B
    const layersHalf = createEmptyMultiscaleLayers();
    layersHalf.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 400, 10);
    let terrHalf = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    terrHalf = assignTerritoryPieces(terrHalf, 'dom-b', [
      {
        resolution: 3,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
    ]);

    const beforeHalf = computeDomainDemographics(
      [domA, domB],
      terrHalf,
      [],
      layersHalf,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    const domBStartRural = beforeHalf.get('dom-b')!.ruralFamilies;

    const resHalf = applyDomainBigBrush({
      request: {
        domainId: 'dom-a',
        applyRural: true,
        targetRuralFamilies: 800,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 25,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories: terrHalf,
      settlements: [],
      hexLayers: layersHalf,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const afterHalf = computeDomainDemographics(
      [domA, domB],
      terrHalf,
      [],
      resHalf.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    // Foreign lone 3-mi half keeps its original inherited population; A receives ~800 total (within <=1 fam integer storage quantization)!
    expect(afterHalf.get('dom-b')!.ruralFamilies).toBeCloseTo(domBStartRural, 0);
    expect(Math.abs(afterHalf.get('dom-a')!.ruralFamilies - 800)).toBeLessThanOrEqual(1);
    expect(afterHalf.get('dom-a')!.churchSharePct).toBeCloseTo(25, 0);
  });

  it('handles pinned-exceeds-target, all-pinned, and scale_existing all-zero urban fallback without duplicate warnings', () => {
    // 1. Pinned sum > target -> unpinned set to 0 with warning
    const pinnedOver = distributeUrbanFamiliesByPriority({
      settlements: [
        makeSettlement('stl-c', 'Capital', 'city', 3000, { pinnedInDomainBrush: true }),
        makeSettlement('stl-v', 'Ham', 'village', 150),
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
      settlements: [
        makeSettlement('stl-c', 'Capital', 'city', 3000, { pinnedInDomainBrush: true }),
      ],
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
      settlements: [
        makeSettlement('stl-v1', 'Oakhaven', 'village', 0),
        makeSettlement('stl-v2', 'Briarwood', 'village', 0),
      ],
      targetUrbanFamilies: 1000,
      mode: 'scale_existing',
      applyUrban: true,
      respectPinned: true,
    });
    expect(zeroFallback.plannedTotal).toBe(1000);
    expect(zeroFallback.warnings.length).toBe(1);
    expect(zeroFallback.warnings[0]).toContain('overflow');
  });

  it('applies domain-wide serfdom mix across both, church_only, and secular_only scopes while respecting pins', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Free Marches' }, '#5a8f69');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    // Pin hex (0,0) at 1000 full serfs so we verify pins stay locked
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1000, 0, {
      pinnedInDomainBrush: true,
    });
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHexWithRural(1, 0, 1000, 20);
    layers.hexes6mi[hexKey({ q: 2, r: 0 })] = makeHexWithRural(2, 0, 1000, 20);

    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'full' } },
    ]);

    // 1. Apply 50/50 Full/Free to BOTH secular & church on unpinned hexes (1,0) & (2,0)
    const bothRes = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: false,
        targetRuralFamilies: 3000,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        applySerfdom: true,
        targetSerfdomShares: { full_serf: 50, freeholder: 50 },
        serfdomScope: 'both',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    // Pinned (0,0) remains 1000 full serfs
    expect(bothRes.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.secularSerfdom).toEqual({
      full_serf: 1000,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    });
    // Unpinned (1,0) gets 400/400 secular and 100/100 church
    expect(bothRes.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.secularSerfdom).toEqual({
      full_serf: 400,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 400,
    });
    expect(bothRes.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.churchSerfdom).toEqual({
      full_serf: 100,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 100,
    });
    // Overall pooled: 2000 full + 1000 free = 1/3 exact -> Freedom +1
    const demoBoth = computeDomainDemographics(
      [dom],
      territories,
      [],
      bothRes.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;
    expect(demoBoth.freedomMorale.moraleModifier).toBe(1);
    expect(bothRes.plan.plannedFreedomMorale.moraleModifier).toBe(1);

    // 2. Apply church_only = 100% Free -> secular stays 400/400, church becomes 200 free
    const churchOnlyRes = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: false,
        targetRuralFamilies: 3000,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        applySerfdom: true,
        targetSerfdomShares: { freeholder: 100 },
        serfdomScope: 'church_only',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: bothRes.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(
      churchOnlyRes.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.secularSerfdom,
    ).toEqual({ full_serf: 400, two_thirds_serf: 0, one_third_serf: 0, freeholder: 400 });
    expect(
      churchOnlyRes.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.churchSerfdom,
    ).toEqual({ full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 200 });

    // 3. Apply secular_only = 100% 1/3 Serf -> church stays 200 free, secular becomes 800 one_third_serf
    const secularOnlyRes = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: false,
        targetRuralFamilies: 3000,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        applySerfdom: true,
        targetSerfdomShares: { one_third_serf: 100 },
        serfdomScope: 'secular_only',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: churchOnlyRes.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(
      secularOnlyRes.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.secularSerfdom,
    ).toEqual({ full_serf: 0, two_thirds_serf: 0, one_third_serf: 800, freeholder: 0 });
    expect(
      secularOnlyRes.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.churchSerfdom,
    ).toEqual({ full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 200 });
  });

  it('applies domain-wide racial composition across rural_and_urban, rural_only, and urban_only scopes while respecting pins', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Border Duchy' }, '#3e78b2');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1000, 0);
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHexWithRural(1, 0, 1000, 0, {
      pinnedInDomainBrush: true,
    });

    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);

    const settlements = [
      makeSettlement('stl-open', 'Crossroads City', 'city', 3000, { q: 0, r: 0 }),
      makeSettlement('stl-pinned', 'Human Bastion', 'large_town', 800, {
        q: 1,
        r: 0,
        pinnedInDomainBrush: true,
      }),
    ];

    // 1. Apply 70% Humans, 20% Dwarves, 10% Elves to rural_and_urban
    const applied = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: false,
        targetRuralFamilies: 2000,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 3800,
        urbanMode: 'priority_by_tier',
        applyRaceComposition: true,
        targetRaceComposition: { humans: 70, dwarves: 20, elves: 10, halflings: 0 },
        raceScope: 'rural_and_urban',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    expect(applied.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.raceComposition).toEqual({
      humans: 70,
      elves: 10,
      dwarves: 20,
      halflings: 0,
    });
    // Pinned hex (1,0) remains 100% Human
    expect(applied.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.raceComposition.humans).toBe(100);

    const byId = new Map(applied.settlements.map((s) => [s.id, s]));
    expect(byId.get('stl-open')!.raceComposition).toEqual({
      humans: 70,
      elves: 10,
      dwarves: 20,
      halflings: 0,
    });
    // Pinned settlement remains default/unset
    expect(byId.get('stl-pinned')!.raceComposition).toBeUndefined();

    // 2. Apply urban_only back to 100% Human -> clears settlement.raceComposition to null while keeping rural hex at 70/20/10
    const urbanReset = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: false,
        targetRuralFamilies: 2000,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 3800,
        urbanMode: 'priority_by_tier',
        applyRaceComposition: true,
        targetRaceComposition: { humans: 100, dwarves: 0, elves: 0, halflings: 0 },
        raceScope: 'urban_only',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: applied.settlements,
      hexLayers: applied.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    const byId2 = new Map(urbanReset.settlements.map((s) => [s.id, s]));
    expect(byId2.get('stl-open')!.raceComposition).toBeNull();
    expect(urbanReset.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.raceComposition.dwarves).toBe(20);
  });

  it('isolates split-hex serfdom and racial big-brush edits strictly to the owned half', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Elven March' }, '#5ca977');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Human Barony' }, '#3e78b2');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 200, 0);

    let terr = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    terr = assignTerritoryPieces(terr, 'dom-b', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const res = applyDomainBigBrush({
      request: {
        domainId: 'dom-a',
        applyRural: false,
        targetRuralFamilies: 100,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        applySerfdom: true,
        targetSerfdomShares: { freeholder: 100 },
        serfdomScope: 'both',
        applyRaceComposition: true,
        targetRaceComposition: { humans: 20, elves: 80, dwarves: 0, halflings: 0 },
        raceScope: 'rural_only',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories: terr,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const demo = computeDomainDemographics(
      [domA, domB],
      terr,
      [],
      res.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(demo.get('dom-a')!.freedomMorale.moraleModifier).toBe(2);
    expect(demo.get('dom-a')!.totalRaceComposition.elves).toBeCloseTo(80, 1);
    expect(demo.get('dom-b')!.freedomMorale.moraleModifier).toBe(0);
    expect(demo.get('dom-b')!.totalRaceComposition.humans).toBeCloseTo(100, 1);
  });

  it('recomputes domain demographics, economy, and big-brush current totals immediately after hex and settlement edits', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Valemarch' }, '#3d7ab8');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 0, 0, { terrain: 'plains' });
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHexWithRural(1, 0, 0, 0, { terrain: 'plains' });

    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);
    const settlements: SettlementRecord[] = [
      makeSettlement('stl-c', 'Valecity', 'city', 0, { q: 0, r: 0 }),
      makeSettlement('stl-v', 'Oakhurst', 'village', 0, { q: 1, r: 0 }),
    ];

    // Apply Big Brush: 2,000 rural (25% church) + 3,100 urban (3,000 city + 100 village)
    const brushed = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 2000,
        ruralMode: 'carrying_capacity',
        applyChurchPct: true,
        targetChurchPct: 25,
        applyUrban: true,
        targetUrbanFamilies: 3100,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    const econBefore = computeDomainEconomies({
      domains: [dom],
      territories,
      settlements: brushed.settlements,
      features: [],
      hexLayers: brushed.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    }).get('dom-1')!;

    // Now manually edit Hex (0,0) from 1,000 -> 1,400 rural and Valecity -> 3,200 urban
    const villageFamAfterBrush = brushed.settlements.find((s) => s.id === 'stl-v')!.urbanFamilies;
    const expectedUrbanAfterEdit = 3200 + villageFamAfterBrush;
    const editedLayers = {
      ...brushed.hexLayers,
      hexes6mi: {
        ...brushed.hexLayers.hexes6mi,
        [hexKey({ q: 0, r: 0 })]: makeHexWithRural(0, 0, 1400, 25, { terrain: 'plains' }),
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
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;
    expect(Math.round(demoAfter.ruralFamilies)).toBe(2400);
    expect(demoAfter.urbanFamilies).toBe(expectedUrbanAfterEdit);
    expect(demoAfter.churchSharePct).toBeCloseTo(25, 1);

    const econAfter = computeDomainEconomies({
      domains: [dom],
      territories,
      settlements: editedSettlements,
      features: [],
      hexLayers: editedLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    }).get('dom-1')!;
    expect(Math.round(econAfter.ruralFamilies)).toBe(2400);
    expect(econAfter.urbanFamilies).toBe(expectedUrbanAfterEdit);
    expect(econAfter.ruralLandRevenueGp).toBeGreaterThan(econBefore.ruralLandRevenueGp);

    const nextPlan = planDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: false,
        targetRuralFamilies: 2400,
        ruralMode: 'scale_existing',
        applyChurchPct: false,
        targetChurchPct: 25,
        applyUrban: false,
        targetUrbanFamilies: expectedUrbanAfterEdit,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: editedSettlements,
      hexLayers: editedLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(Math.round(nextPlan.currentRuralTotal)).toBe(2400);
    expect(nextPlan.currentUrbanTotal).toBe(expectedUrbanAfterEdit);
  });

  it('keeps exclusive 3-mi hex demographic overrides inside a 6-mi domain synced with domain demographics and big brush', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Greenvale' }, '#4a8f5c');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1000, 10, {
      terrain: 'plains',
    });
    // GM switches to 3-mi scale and directly edits center 3-mi hex (0,0) to 500 fam (no 3-mi territory piece)
    const rec3 = createDefaultHexRecord({ q: 0, r: 0 });
    rec3.terrain = 'plains';
    rec3.demographics = {
      ...createDefaultHexDemographics(500, { explicitOverride: true }),
      whole: {
        ...createDefaultRuralProfile(500),
        churchMode: 'percent',
        churchSharePct: 10,
      },
    };
    layers.hexes3mi[hexKey({ q: 0, r: 0 })] = rec3;

    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    // computeDomainDemographics: 0.75 * 1000 + 500 = 1,250
    const demoBefore = computeDomainDemographics(
      [dom],
      territories,
      [],
      layers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;
    expect(demoBefore.ruralFamilies).toBeCloseTo(1250, 1);

    // planDomainBigBrush MUST match 1,250 exactly and expose 3:0,0:whole as editable
    const previewPlan = planDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 2000,
        ruralMode: 'carrying_capacity',
        applyChurchPct: false,
        targetChurchPct: 10,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(previewPlan.currentRuralTotal).toBeCloseTo(1250, 1);
    const fineSlot = previewPlan.ruralSlots.find((s) => s.slotId === '3:0,0:whole');
    expect(fineSlot).toBeDefined();
    expect(fineSlot!.isReadOnlyShared).toBe(false);

    // Applying Big Brush to target 2,000 must land computeDomainDemographics at 2,000 (within <= 1 quantization)
    const applied = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 2000,
        ruralMode: 'carrying_capacity',
        applyChurchPct: false,
        targetChurchPct: 10,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    const demoAfter = computeDomainDemographics(
      [dom],
      territories,
      [],
      applied.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;
    expect(Math.abs(demoAfter.ruralFamilies - 2000)).toBeLessThanOrEqual(1);

    // Pinning the 3-mi override keeps it fixed at 500 while distributing remaining 1,500 into 6-mi (0,0)
    const pinnedApplied = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 2000,
        ruralMode: 'carrying_capacity',
        applyChurchPct: false,
        targetChurchPct: 10,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
        slotPinOverrides: { '3:0,0:whole': true },
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(pinnedApplied.hexLayers.hexes3mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(500);
    const demoPinned = computeDomainDemographics(
      [dom],
      territories,
      [],
      pinnedApplied.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    ).get('dom-1')!;
    expect(Math.abs(demoPinned.ruralFamilies - 2000)).toBeLessThanOrEqual(1);
  });

  it('treats straddling 3-mi demographic overrides across two 6-mi domains as read-only shared without mutating neighbors', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Westmark' }, '#3d7ab8');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Eastmark' }, '#b85c3d');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1000, 0, { terrain: 'plains' });
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHexWithRural(1, 0, 1000, 0, { terrain: 'plains' });
    // 3-mi hex (1,0) straddles 6-mi (0,0) and 6-mi (1,0)
    const straddle3 = createDefaultHexRecord({ q: 1, r: 0 });
    straddle3.terrain = 'plains';
    straddle3.demographics = createDefaultHexDemographics(400, { explicitOverride: true });
    layers.hexes3mi[hexKey({ q: 1, r: 0 })] = straddle3;

    let territories = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, 'dom-b', [
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);

    const demoBefore = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      layers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    const beforeA = demoBefore.get('dom-a')!.ruralFamilies;
    const beforeB = demoBefore.get('dom-b')!.ruralFamilies;

    const appliedA = applyDomainBigBrush({
      request: {
        domainId: 'dom-a',
        applyRural: true,
        targetRuralFamilies: 1500,
        ruralMode: 'carrying_capacity',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });

    expect(appliedA.plan.currentRuralTotal).toBeCloseTo(beforeA, 1);
    const sharedSlot = appliedA.plan.ruralSlots.find((s) => s.slotId === '3:1,0:whole');
    expect(sharedSlot).toBeDefined();
    expect(sharedSlot!.isReadOnlyShared).toBe(true);
    expect(sharedSlot!.changed).toBe(false);
    expect(appliedA.plan.pinnedRuralSlotCount).toBe(0);

    // Straddling 3-mi hex stays untouched at 400 and Domain B stays 100% unchanged
    expect(appliedA.hexLayers.hexes3mi[hexKey({ q: 1, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(400);
    const demoAfter = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      appliedA.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(Math.abs(demoAfter.get('dom-a')!.ruralFamilies - 1500)).toBeLessThanOrEqual(1);
    expect(demoAfter.get('dom-b')!.ruralFamilies).toBeCloseTo(beforeB, 4);
  });

  it('rebalances a non-uniform carrying-capacity distribution evenly using uniform mode while keeping domain total fixed', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-1', name: 'Highridge' }, '#7d6aa8');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    // Civilized (cap 1400) vs Outlands (cap 340) -> carrying_capacity produces a steep skew
    const hex0 = makeHexWithRural(0, 0, 0, 0, { terrain: 'plains' });
    hex0.demographics!.classificationOverride = 'civilized';
    const hex1 = makeHexWithRural(1, 0, 0, 0, { terrain: 'mountains' });
    hex1.demographics!.classificationOverride = 'outlands';
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = hex0;
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = hex1;

    const territories = assignTerritoryPieces([], 'dom-1', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);

    const skewed = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 1200,
        ruralMode: 'carrying_capacity',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    const skewedPlains =
      skewed.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics!.whole.ruralFamilies;
    const skewedMtns =
      skewed.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics!.whole.ruralFamilies;
    expect(skewedPlains).toBeGreaterThan(skewedMtns * 2);
    expect(skewedPlains + skewedMtns).toBe(1200);

    // Fix domain total at 1,200 and redistribute uniformly by hex area -> 600 / 600
    const even = applyDomainBigBrush({
      request: {
        domainId: 'dom-1',
        applyRural: true,
        targetRuralFamilies: 1200,
        ruralMode: 'uniform',
        applyChurchPct: false,
        targetChurchPct: 0,
        applyUrban: false,
        targetUrbanFamilies: 0,
        urbanMode: 'priority_by_tier',
        respectPinned: true,
      },
      domains: [dom],
      territories,
      settlements: [],
      hexLayers: skewed.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(even.plan.hasAnyChanges).toBe(true);
    expect(even.plan.currentRuralTotal).toBe(1200);
    expect(even.plan.plannedRuralTotal).toBe(1200);
    expect(even.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(600);
    expect(even.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(600);
  });

  it('redistributes single-hex edits within a fixed domain total across 6-mi, pinned, split half-hex, and 3-mi cells', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Crownland' }, '#3d7ab8');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Borderland' }, '#b85c3d');
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1200, 10, { terrain: 'plains' });
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHexWithRural(1, 0, 200, 10, { terrain: 'plains' });
    layers.hexes6mi[hexKey({ q: 2, r: 0 })] = makeHexWithRural(2, 0, 200, 10, { terrain: 'plains' });

    const terr3 = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'full' } },
    ]);

    // 1. Reduce Hex (0,0) from 1,200 -> 600 with fixed domain total 1,600 -> Hex (1,0) & (2,0) become 500 & 500
    const step1 = applyHexRuralRedistribution({
      request: {
        domainId: 'dom-a',
        resolution: 6,
        coord: { q: 0, r: 0 },
        halfSide: 'whole',
        targetHexRuralFamilies: 600,
        redistributionMode: 'scale_existing',
        respectPinned: true,
      },
      domains: [domA],
      territories: terr3,
      settlements: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(step1.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(600);
    expect(step1.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(500);
    expect(step1.hexLayers.hexes6mi[hexKey({ q: 2, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(500);
    // Editing with fixed total does NOT force-pin the edited hex
    expect(step1.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics!.whole.pinnedInDomainBrush).toBeFalsy();

    // 2. Pin Hex (1,0) at 500, then edit Hex (0,0) to 900 -> Hex (1,0) stays 500, Hex (2,0) becomes 200
    const withPinned = {
      ...step1.hexLayers,
      hexes6mi: {
        ...step1.hexLayers.hexes6mi,
        [hexKey({ q: 1, r: 0 })]: makeHexWithRural(1, 0, 500, 10, {
          terrain: 'plains',
          pinnedInDomainBrush: true,
        }),
      },
    };
    const step2 = applyHexRuralRedistribution({
      request: {
        domainId: 'dom-a',
        resolution: 6,
        coord: { q: 0, r: 0 },
        halfSide: 'whole',
        targetHexRuralFamilies: 900,
        redistributionMode: 'scale_existing',
        respectPinned: true,
      },
      domains: [domA],
      territories: terr3,
      settlements: [],
      hexLayers: withPinned,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(step2.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(900);
    expect(step2.hexLayers.hexes6mi[hexKey({ q: 1, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(500);
    expect(step2.hexLayers.hexes6mi[hexKey({ q: 2, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(200);

    // 3. Plan preview flags exceedsFixedTotal accurately when target > fixedTotal - otherPinned
    const overflow = {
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
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    } as const;
    const overflowPlan = planHexRuralRedistribution(overflow);
    const rejected = applyHexRuralRedistribution(overflow);
    expect(rejected.redistributionPlan.canRedistribute).toBe(false);
    expect(rejected.hexLayers).toBe(withPinned);
    expect(overflowPlan.canRedistribute).toBe(false);
    expect(overflowPlan.maxHexRawToKeepFixed).toBe(1100);
    expect(overflowPlan.exceedsFixedTotal).toBe(true);

    // 4. Split half-hex conservation: Domain A owns (0,0) full + (2,0) negative half; Domain B owns (2,0) positive half
    const splitLayers = createEmptyMultiscaleLayers();
    splitLayers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 700, 0, { terrain: 'plains' });
    splitLayers.hexes6mi[hexKey({ q: 2, r: 0 })] = makeHexWithRural(2, 0, 600, 0, { terrain: 'plains' });
    let splitTerr = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    splitTerr = assignTerritoryPieces(splitTerr, 'dom-b', [
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const splitRedist = applyHexRuralRedistribution({
      request: {
        domainId: 'dom-a',
        resolution: 6,
        coord: { q: 2, r: 0 },
        halfSide: 'negative',
        targetHexRuralFamilies: 100,
        redistributionMode: 'uniform',
        respectPinned: true,
      },
      domains: [domA, domB],
      territories: splitTerr,
      settlements: [],
      hexLayers: splitLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    const splitDemo = computeDomainDemographics(
      [domA, domB],
      splitTerr,
      [],
      splitRedist.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(splitDemo.get('dom-a')!.ruralFamilies).toBeCloseTo(1000, 1);
    expect(splitDemo.get('dom-b')!.ruralFamilies).toBeCloseTo(300, 1);
    expect(splitRedist.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics!.whole.ruralFamilies).toBe(900);

    // 5. Un-overridden 3-mi hex inside a single 6-mi domain materializes cleanly and conserves domain total
    const fineLayers = createEmptyMultiscaleLayers();
    fineLayers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHexWithRural(0, 0, 1000, 0, { terrain: 'plains' });
    const fineTerr = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    const fineRedist = applyHexRuralRedistribution({
      request: {
        domainId: 'dom-a',
        resolution: 3,
        coord: { q: 0, r: 0 },
        halfSide: 'whole',
        targetHexRuralFamilies: 400,
        redistributionMode: 'uniform',
        respectPinned: true,
      },
      domains: [domA],
      territories: fineTerr,
      settlements: [],
      hexLayers: fineLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(fineRedist.hexLayers.hexes3mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(400);
    expect(fineRedist.hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })]!.demographics?.whole.ruralFamilies).toBe(800);
    const fineDemo = computeDomainDemographics(
      [domA],
      fineTerr,
      [],
      fineRedist.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(fineDemo.get('dom-a')!.ruralFamilies).toBeCloseTo(1000, 1);
  });

  it('redistributes single-settlement urban edits within a fixed domain urban total while respecting pins and neighbors', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Crownland' }, '#3d7ab8');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Neighbor' }, '#b85c3d');
    let territories = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, 'dom-b', [
      { resolution: 6, coord: { q: 3, r: 0 }, part: { kind: 'full' } },
    ]);

    const settlements: SettlementRecord[] = [
      makeSettlement('stl-city', 'Highcity', 'city', 3000, { q: 0, r: 0 }),
      makeSettlement('stl-town1', 'Westtown', 'small_town', 800, { q: 1, r: 0 }),
      makeSettlement('stl-town2', 'Easttown', 'small_town', 800, { q: 2, r: 0 }),
      makeSettlement('stl-foreign', 'Othertown', 'small_town', 500, { q: 3, r: 0 }),
    ];

    // 1. Reduce Highcity 3,000 -> 2,600 with fixed domain urban total 4,600 (priority_by_tier)
    //    -> both small towns rise from 800 -> 1,000; foreign settlement untouched; Highcity not forced pinned
    const res1 = applySettlementUrbanRedistribution({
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
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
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
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
    });
    const byId2 = new Map(res2.settlements.map((s) => [s.id, s]));
    expect(byId2.get('stl-city')!.urbanFamilies).toBe(3200);
    expect(byId2.get('stl-town1')!.urbanFamilies).toBe(1000);
    expect(byId2.get('stl-town2')!.urbanFamilies).toBe(400);

    // 3. Overflow check: requesting 4,000 when Westtown is pinned at 1,000 -> max = 3,600, exceedsFixedTotal = true
    const overflow = {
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
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
    } as const;
    const overflowPlan = planSettlementUrbanRedistribution(overflow);
    const rejected = applySettlementUrbanRedistribution(overflow);
    expect(rejected.redistributionPlan.canRedistribute).toBe(false);
    expect(rejected.settlements).toEqual(withPinned);
    expect(overflowPlan.canRedistribute).toBe(false);
    expect(overflowPlan.maxSettlementUrbanToKeepFixed).toBe(3600);
    expect(overflowPlan.exceedsFixedTotal).toBe(true);
    expect(overflowPlan.plannedDomainUrbanTotal).toBe(5000);

    // 4. Single-settlement domain reports canRedistribute = false cleanly
    const singlePlan = planSettlementUrbanRedistribution({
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
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
    });
    expect(singlePlan.canRedistribute).toBe(false);
    expect(singlePlan.reason).toContain('only has one direct settlement');
  });
});


