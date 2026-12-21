import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers } from '../src/campaign/hexData';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';
import { assignTerritoryPieces, type DomainTerritoryPiece } from '../src/politics/domains';
import {
  ACKS_II_DEFAULT_GROWTH_LIMITS,
  C1028_DEFAULT_GROWTH_LIMITS,
  computeDomainDemographics,
  computeFreedomMorale,
  computeHexCarryingCapacity,
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
  evaluateHexOverlayDemographicsFast,
  formatRaceMixShort,
  getNonHumanSharePct,
  inspectHexDemographics,
  normalizeRaceComposition,
  raceCountsFromComposition,
  raceCompositionFromCounts,
  scaleSerfdomCounts,
} from '../src/simulation/demographics';
import {
  BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI,
  DEFAULT_DEMOGRAPHIC_RULES,
  isDefaultHumanRaceComposition,
} from '../src/simulation/demographicTypes';
import { sanitizeDemographicRules } from '../src/persistence/campaignFile';
import {
  arratGrid,
  cell,
  eastHalf,
  geometry,
  makeDomain,
  makeHex,
  serfdom,
  westHalf,
} from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;

describe('carrying capacity', () => {
  it('computes both rule presets by classification and scales capacity by area', () => {
    expect(Object.isFrozen(DEFAULT_DEMOGRAPHIC_RULES)).toBe(true);
    expect(Object.isFrozen(DEFAULT_DEMOGRAPHIC_RULES.growthLimitsPer6Mi)).toBe(true);
    const standard = createDefaultDemographicRules();
    const acks = { ...standard, growthLimitsPer6Mi: { ...ACKS_II_DEFAULT_GROWTH_LIMITS } };
    const base = { ...geometry, coord: { q: 0, r: 0 }, hexLayers: createEmptyMultiscaleLayers() };
    for (const classification of ['outlands', 'borderlands', 'civilized'] as const) {
      const dom = makeDomain('dom-' + classification, classification, { classification });
      const claim = {
        ...base,
        resolution: 6 as const,
        domains: [dom],
        territories: assignTerritoryPieces([], dom.id, [cell(6)]),
        hexRecord: makeHex(0, 0, { civilized: classification === 'civilized' }),
      };
      for (const [rules, limits] of [
        [standard, C1028_DEFAULT_GROWTH_LIMITS],
        [acks, ACKS_II_DEFAULT_GROWTH_LIMITS],
      ] as const) {
        const max = limits[classification];
        expect
          .soft(computeHexCarryingCapacity({ ...claim, rules }), classification)
          .toMatchObject({
            classification,
            classificationSource: 'domain',
            computedMaxRuralFamilies: max,
            effectiveMaxRuralFamilies: max,
          });
      }
    }
    for (const [resolution, area, capacity] of [
      [6, 1, 1400],
      [3, 0.25, 350],
      [1, 1 / 36, 38.89],
    ] as const) {
      const cap = computeHexCarryingCapacity({
        ...base,
        resolution,
        hexRecord: makeHex(0, 0, { civilized: true }),
        domains: [],
        territories: [],
        rules: standard,
      });
      expect.soft(cap.areaScaleFactor, resolution + ' mi').toBeCloseTo(area, 10);
      expect.soft(cap.computedMaxRuralFamilies, resolution + ' mi').toBe(capacity);
    }
  });
});

describe('household composition', () => {
  it('scores freedom at the exact integer thresholds and handles empty estates', () => {
    const res = computeFreedomMorale(serfdom({}));
    expect(res).toMatchObject({
      totalFamilies: 0,
      weightedNumerator: 0,
      weightedDenominator: 0,
      averageFreedom: null,
      moraleModifier: null,
    });
    expect(Number.isNaN(res.averageFreedom)).toBe(false);
    // N = 100
    // W = 99 (= N - 1): 1 full_serf (0) + 99 two_thirds_serf (1) => W = 99 < 100 => +0
    const mBelowOneThird = computeFreedomMorale(serfdom({ full_serf: 1, two_thirds_serf: 99 }));
    expect(mBelowOneThird).toMatchObject({ weightedNumerator: 99, weightedDenominator: 300, moraleModifier: 0 });

    // W = 100 (= N): 100 two_thirds_serf => W = 100 => exact 1/3 => +1
    const mAtOneThird = computeFreedomMorale(serfdom({ two_thirds_serf: 100 }));
    expect(mAtOneThird.weightedNumerator).toBe(100);
    expect(mAtOneThird.moraleModifier).toBe(1);

    // W = 199 (= 2N - 1): 1 two_thirds_serf (1) + 99 one_third_serf (2) => W = 199 < 200 => +1
    const mBelowTwoThirds = computeFreedomMorale(serfdom({ two_thirds_serf: 1, one_third_serf: 99 }));
    expect(mBelowTwoThirds.weightedNumerator).toBe(199);
    expect(mBelowTwoThirds.moraleModifier).toBe(1);

    // W = 200 (= 2N): 100 one_third_serf => W = 200 => exact 2/3 => +2
    const mAtTwoThirds = computeFreedomMorale(serfdom({ one_third_serf: 100 }));
    expect(mAtTwoThirds.weightedNumerator).toBe(200);
    expect(mAtTwoThirds.moraleModifier).toBe(2);

    // Test exact 1/3 and 2/3 with fractional polygon-weighted counts (e.g. scaled by 1/36)
    const fracOneThird = computeFreedomMorale(scaleSerfdomCounts(serfdom({ two_thirds_serf: 100 }), 1 / 36));
    expect(fracOneThird.moraleModifier).toBe(1);

    const fracTwoThirds = computeFreedomMorale(scaleSerfdomCounts(serfdom({ one_third_serf: 100 }), 1 / 36));
    expect(fracTwoThirds.moraleModifier).toBe(2);
  });

  it('normalizes incomplete race shares and combines duplicates', () => {
    expect(isDefaultHumanRaceComposition({ humans: 100 - 1e-9, elves: 1e-9, dwarves: 0, halflings: 0 })).toBe(
      true,
    );

    expect(normalizeRaceComposition(null)).toEqual({ humans: 100, elves: 0, dwarves: 0, halflings: 0 });
    expect(normalizeRaceComposition({ humans: -5, elves: Number.NaN })).toEqual({
      humans: 100,
      elves: 0,
      dwarves: 0,
      halflings: 0,
    });

    const cleaned = normalizeRaceComposition({
      humans: 60,
      elves: 20,
      dwarves: 0,
      halflings: -10,
      other: [
        { id: 'Gnomes', label: 'Gnomes', pct: 10 },
        { id: 'gnomes', label: 'gnomes duplicate', pct: 10 },
        { id: 'orcs', label: 'Orcs', pct: 0 },
      ],
    });
    expect(cleaned).toMatchObject({ humans: 60, elves: 20, halflings: 0 });
    expect(cleaned.other).toHaveLength(1);
    const counts = raceCountsFromComposition(cleaned, 400);
    expect(counts).toMatchObject({ humans: 240, elves: 80 });
    expect(raceCompositionFromCounts(counts)).toEqual(cleaned);
    expect(cleaned.other![0]).toEqual({ id: 'gnomes', label: 'Gnomes', pct: 20 });
    expect(getNonHumanSharePct(cleaned)).toBeCloseTo(40, 8);
    expect(formatRaceMixShort(cleaned)).toBe('60% Humans, 20% Elves, 20% Gnomes');
    expect(formatRaceMixShort(null)).toBe('100% Humans');
  });
});

describe('spatial accounting', () => {
  it('uses the local classification for each half', () => {
    const rules = createDefaultDemographicRules();
    const domCiv = makeDomain('d-civ', 'Civilized West'); // half cap = 700
    const domOut = makeDomain('d-out', 'Outlands East', { classification: 'outlands' }); // half cap = 170

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, domOut.id, [cell(6, 0, 0, eastHalf)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(750),
        halfOverrides: {
          axis: 'vertical',
          negative: createDefaultRuralProfile(500), // 500 <= 700 (OK)
          positive: createDefaultRuralProfile(250), // 250 > 170 (OVER CAP!)
        },
      },
    });

    const insp = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layers,
      domains: [domCiv, domOut],
      territories,
      rules,
    });
    expect(insp.halves).not.toBeNull();
    expect(insp.halves!.negative.halfMaxRuralFamilies).toBe(700);
    expect(insp.halves!.negative.exceedsHalfCap).toBe(false);
    expect(insp.halves!.positive.halfMaxRuralFamilies).toBe(170);
    expect(insp.halves!.positive.exceedsHalfCap).toBe(true);

    const summaries = computeDomainDemographics([domCiv, domOut], territories, [], layers, ...arratGrid, rules);
    expect(summaries.get(domCiv.id)!.ruralCarryingCapacity).toBeCloseTo(700, 6);
    expect(summaries.get(domCiv.id)!.exceedsCap).toBe(false);
    expect(summaries.get(domCiv.id)!.warnings).toHaveLength(0);

    expect(summaries.get(domOut.id)!.ruralCarryingCapacity).toBeCloseTo(170, 6);
    expect(summaries.get(domOut.id)!.exceedsCap).toBe(true);
    expect(summaries.get(domOut.id)!.warnings.length).toBeGreaterThan(0);

    const overlay = evaluateHexOverlayDemographicsFast(
      { q: 0, r: 0 },
      6,
      layers,
      [domCiv, domOut],
      territories,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(overlay?.halfSplit?.negative.maxRuralFamilies).toBe(700);
    expect(overlay?.halfSplit?.positive.maxRuralFamilies).toBe(170);
  });

  it('caps Barbarian Clanholds at 125 fam/6-mi hex and classifies them as Outlands across resolutions and legacy stale tags', () => {
    const rules = createDefaultDemographicRules(); // C1028 340 / 700 / 1400
    // Deliberately carry a stale legacy 'civilized' classification tag to prove effective Outlands + 125 cap
    const barb = makeDomain('barb', 'Steppe Clanhold', {
      domainType: 'barbarian',
      classification: 'civilized',
    });
    const territories = assignTerritoryPieces([], barb.id, [cell(6, 0, 0)]);
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(125),
    });

    const cap6 = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: layers.hexes6mi['0,0'],
      hexLayers: layers,
      domains: [barb],
      territories,
      rules,
    });
    expect(cap6.classification).toBe('outlands');
    expect(cap6.isBarbarianCap).toBe(true);
    expect(cap6.baseCapPer6Mi).toBe(BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI);
    expect(cap6.effectiveMaxRuralFamilies).toBe(125);
    expect(cap6.formulaSummary).toContain('125 (barbarian · outlands)');

    // 3-mi and 1-mi hexes inside the 6-mi barbarian territory scale 125 proportionally
    const cap3 = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexRecord: makeHex(0, 0, { civilized: true }),
      hexLayers: layers,
      domains: [barb],
      territories,
      rules,
    });
    expect(cap3.classification).toBe('outlands');
    expect(cap3.isBarbarianCap).toBe(true);
    expect(cap3.effectiveMaxRuralFamilies).toBeCloseTo(31.25, 2);

    const cap1 = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 1,
      hexRecord: makeHex(0, 0, { civilized: true }),
      hexLayers: layers,
      domains: [barb],
      territories,
      rules,
    });
    expect(cap1.classification).toBe('outlands');
    expect(cap1.effectiveMaxRuralFamilies).toBeCloseTo(125 / 36, 2);

    // Domain summary carrying capacity matches 125 (not 340 or 1400)
    const summaries = computeDomainDemographics([barb], territories, [], layers, ...arratGrid, rules);
    expect(summaries.get(barb.id)!.ruralCarryingCapacity).toBeCloseTo(125, 6);
    expect(summaries.get(barb.id)!.exceedsCap).toBe(false);

    // Explicit GM max override and configurable barbarianMaxFamiliesPer6Mi work cleanly
    const customRules = sanitizeDemographicRules({ ...rules, barbarianMaxFamiliesPer6Mi: 200 });
    expect(customRules.barbarianMaxFamiliesPer6Mi).toBe(200);
    expect(
      sanitizeDemographicRules({ ...rules, barbarianMaxFamiliesPer6Mi: 125 }).barbarianMaxFamiliesPer6Mi,
    ).toBeUndefined();
    const customCap = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: layers.hexes6mi['0,0'],
      hexLayers: layers,
      domains: [barb],
      territories,
      rules: customRules,
    });
    expect(customCap.effectiveMaxRuralFamilies).toBe(200);

    const gmOverrideCap = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: makeHex(0, 0, {
        demographics: { ...createDefaultHexDemographics(100), maxRuralFamiliesOverride: 90 },
      }),
      hexLayers: layers,
      domains: [barb],
      territories,
      rules,
    });
    expect(gmOverrideCap.effectiveMaxRuralFamilies).toBe(90);
    expect(gmOverrideCap.isOverridden).toBe(true);
  });

  it('splits carrying capacity accurately between a Barbarian Clanhold (125) and Regular Outlands (340) sharing a hex', () => {
    const rules = createDefaultDemographicRules();
    const domBarb = makeDomain('dom-barb', 'Wolf Clanhold', {
      domainType: 'barbarian',
      classification: 'outlands',
    });
    const domOut = makeDomain('dom-out', 'Frontier March', {
      domainType: 'regular',
      classification: 'outlands',
    });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domBarb.id, [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, domOut.id, [cell(6, 0, 0, eastHalf)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      demographics: {
        ...createDefaultHexDemographics(220),
        halfOverrides: {
          axis: 'vertical',
          negative: createDefaultRuralProfile(80), // 80 > 62.5 (OVER barbarian half cap)
          positive: createDefaultRuralProfile(140), // 140 <= 170 (OK regular outlands half cap)
        },
      },
    });

    const insp = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layers,
      domains: [domBarb, domOut],
      territories,
      rules,
    });
    expect(insp.cap.classification).toBe('outlands');
    expect(insp.cap.isBarbarianCap).toBe(true);
    expect(insp.cap.effectiveMaxRuralFamilies).toBe(232.5);
    expect(insp.halves!.negative.halfMaxRuralFamilies).toBe(62.5);
    expect(insp.halves!.negative.exceedsHalfCap).toBe(true);
    expect(insp.halves!.positive.halfMaxRuralFamilies).toBe(170);
    expect(insp.halves!.positive.exceedsHalfCap).toBe(false);

    // buildCapacityAtoms must emit separate half-atoms even though both sides are 'outlands'
    const summaries = computeDomainDemographics([domBarb, domOut], territories, [], layers, ...arratGrid, rules);
    expect(summaries.get(domBarb.id)!.ruralCarryingCapacity).toBeCloseTo(62.5, 6);
    expect(summaries.get(domBarb.id)!.exceedsCap).toBe(true);
    expect(summaries.get(domOut.id)!.ruralCarryingCapacity).toBeCloseTo(170, 6);
    expect(summaries.get(domOut.id)!.exceedsCap).toBe(false);

    const overlay = evaluateHexOverlayDemographicsFast(
      { q: 0, r: 0 },
      6,
      layers,
      [domBarb, domOut],
      territories,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(overlay?.halfSplit?.negative.maxRuralFamilies).toBe(62.5);
    expect(overlay?.halfSplit?.positive.maxRuralFamilies).toBe(170);
  });
});
