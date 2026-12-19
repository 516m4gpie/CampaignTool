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
import { DEFAULT_DEMOGRAPHIC_RULES, isDefaultHumanRaceComposition } from '../src/simulation/demographicTypes';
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
});
