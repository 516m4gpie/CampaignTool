import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, type MultiscaleHexLayers } from '../src/campaign/hexData';
import { type SettlementRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import { assignTerritoryPieces, type DomainTerritoryPiece } from '../src/politics/domains';
import {
  ACKS_II_DEFAULT_GROWTH_LIMITS,
  C1028_DEFAULT_GROWTH_LIMITS,
  addSerfdomCounts,
  applyRoundingMode,
  computeDomainDemographics,
  computeFreedomMorale,
  computeHexCarryingCapacity,
  computeRegionalDemographicsSummary,
  countAdjacentFishableWaterHexes,
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
  evaluateHexOverlayDemographicsFast,
  formatRaceMixShort,
  getAxialNeighbors,
  getNonHumanSharePct,
  inspectHexDemographics,
  mergeHalfDemographicsIntoWhole,
  mergeWeightedRaceCompositions,
  normalizeRaceComposition,
  normalizeSerfdomCounts,
  raceCompositionFromCounts,
  raceCountsFromComposition,
  resolveChurchSplit,
  sampleInheritedDemographicsForHex,
  scaleSerfdomCounts,
  serfdomCountsFromShares,
  splitWholeDemographicsToHalves,
  updateProfileRuralFamilies,
  type DemographicRulesConfig,
  type RaceComposition,
  type RuralDemographicProfile,
} from '../src/simulation/demographics';
import { DEFAULT_DEMOGRAPHIC_RULES, isDefaultHumanRaceComposition } from '../src/simulation/demographicTypes';
import { computeDomainEconomies } from '../src/simulation/economy';
import {
  arratGrid,
  cell,
  eastHalf,
  fiscalDomain,
  geometry,
  makeDomain,
  makeHex,
  makeSettlement,
  serfdom,
  simulationWorld,
  westHalf,
} from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const DEMO_RULES = createDefaultDemographicRules();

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

  it('counts distinct littoral neighbors on land', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'farmland' });
    // Mark 2 adjacent axial neighbors as water
    layers.hexes6mi['1,0'] = makeHex(1, 0, { terrain: 'water' });
    layers.hexes6mi['0,-1'] = makeHex(0, -1, { terrain: 'water' });
    layers.hexes6mi['-1,0'] = makeHex(-1, 0, { terrain: 'plains' });

    expect(getAxialNeighbors({ q: 0, r: 0 })).toHaveLength(6);
    expect(countAdjacentFishableWaterHexes({ q: 0, r: 0 }, 6, layers, ...arratGrid)).toBe(2);

    const rulesOff = createDefaultDemographicRules(); // enableLittoralWaterBonus = false
    const capOff = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: layers.hexes6mi['0,0'],
      hexLayers: layers,
      domains: [],
      territories: [],
      rules: rulesOff,
    });
    expect(capOff).toMatchObject({
      adjacentWaterHexCount: 2,
      littoralBonusHexUnits: 0,
      computedMaxRuralFamilies: 1400,
    });

    const rulesOn: DemographicRulesConfig = { ...rulesOff, enableLittoralWaterBonus: true };
    const capOn = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: layers.hexes6mi['0,0'],
      hexLayers: layers,
      domains: [],
      territories: [],
      rules: rulesOn,
    });
    expect(capOn.adjacentWaterHexCount).toBe(2);
    expect(capOn.littoralBonusHexUnits).toBe(2);
    expect(capOn.computedMaxRuralFamilies).toBe(1400 * 3); // 1 + 2 adjacent water hexes
  });

  it('accounts for rivers, miners, water and local overrides', () => {
    const emptyLayers = createEmptyMultiscaleLayers();
    const baseRules = createDefaultDemographicRules();

    // River default multiplier 1.0 vs custom 1.5 + 100 miner families deducted
    const riverHex = makeHex(0, 0, {
      civilized: true,
      hasRiver: true,
      demographics: { ...createDefaultHexDemographics(500), minerFamilies: 100 },
    });

    const capDefaultRiver = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: riverHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      rules: baseRules,
    });
    expect(capDefaultRiver).toMatchObject({
      riverMultiplier: 1,
      minerFamiliesDeducted: 100,
      computedMaxRuralFamilies: 1300,
    });

    const customRiverRules: DemographicRulesConfig = { ...baseRules, majorRiverCapMultiplier: 1.5 };
    const capCustomRiver = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: riverHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      rules: customRiverRules,
    });
    expect(capCustomRiver.riverMultiplier).toBe(1.5);
    expect(capCustomRiver.computedMaxRuralFamilies).toBe(1400 * 1.5 - 100); // 2000

    // Miners exceeding cap clamps computed cap to 0
    const heavyMineHex = makeHex(1, 0, {
      civilized: false,
      demographics: { ...createDefaultHexDemographics(0), minerFamilies: 500 },
    });
    const capClamped = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 1, r: 0 },
      resolution: 6,
      hexRecord: heavyMineHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      rules: baseRules,
    });
    expect(capClamped.computedMaxRuralFamilies).toBe(0);

    // Water hex has computed cap = 0, but GM maxRuralFamiliesOverride still works and preserves computed = 0
    const waterHex = makeHex(2, 0, {
      terrain: 'water',
      demographics: { ...createDefaultHexDemographics(0), maxRuralFamiliesOverride: 250 },
    });
    const capWater = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 2, r: 0 },
      resolution: 6,
      hexRecord: waterHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      rules: baseRules,
    });
    expect(capWater).toMatchObject({
      isWaterHex: true,
      computedMaxRuralFamilies: 0,
      isOverridden: true,
      effectiveMaxRuralFamilies: 250,
    });
  });

  it('prefers explicit classification over ownership and terrain', () => {
    const emptyLayers = createEmptyMultiscaleLayers();
    const rules = createDefaultDemographicRules();
    const domCiv = makeDomain('d-civ', 'Civ');
    const domOut = makeDomain('d-out', 'Out', { classification: 'outlands' });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, domOut.id, [cell(6, 0, 0, eastHalf)]);

    const hexNoOverride = makeHex(0, 0, { civilized: false });
    const capHalfAvg = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: hexNoOverride,
      hexLayers: emptyLayers,
      domains: [domCiv, domOut],
      territories,
      rules,
    });
    expect(capHalfAvg.classificationSource).toBe('domain');
    expect(capHalfAvg.classification).toBe('civilized'); // negative half primary
    expect(capHalfAvg.baseCapPer6Mi).toBe((1400 + 340) / 2); // 870
    expect(capHalfAvg.computedMaxRuralFamilies).toBe(870);

    // Explicit hex classificationOverride beats domain
    const hexWithOverride = makeHex(0, 0, {
      demographics: { ...createDefaultHexDemographics(0), classificationOverride: 'borderlands' },
    });
    const capOverride = computeHexCarryingCapacity({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: hexWithOverride,
      hexLayers: emptyLayers,
      domains: [domCiv, domOut],
      territories,
      rules,
    });
    expect(capOverride).toMatchObject({
      classificationSource: 'hex_override',
      classification: 'borderlands',
      computedMaxRuralFamilies: 700,
    });
  });

  it('replaces land capacity with water at finer scales', () => {
    const dom = makeDomain('d-civ', 'Heartland');
    const territories = assignTerritoryPieces([], dom.id, [cell(6)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'farmland' });
    // Centered 3-mi hex edited to Water (0 capacity) with no demographics or 3-mi territory
    layers.hexes3mi['0,0'] = makeHex(0, 0, { terrain: 'water' });

    const fineInsp = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      domains: [dom],
      territories,
      rules: DEMO_RULES,
    });
    expect(fineInsp.cap.effectiveMaxRuralFamilies).toBe(0);

    const domSummary = computeDomainDemographics([dom], territories, [], layers, ...arratGrid, DEMO_RULES).get(
      dom.id,
    )!;
    const regional = computeRegionalDemographicsSummary([dom], territories, [], layers, ...arratGrid, DEMO_RULES);

    expect(domSummary.ruralCarryingCapacity).toBeCloseTo(1050, 6);
    expect(regional.ruralCarryingCapacity).toBeCloseTo(1050, 6);
  });

  it('limits a fine classification to its claimed side', () => {
    const domCiv = makeDomain('d-civ', 'Heartland');
    const domOut = makeDomain('d-out', 'Wild Marches', { classification: 'outlands' });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, domOut.id, [cell(3, 0, 0, westHalf)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'farmland' });

    const summaries = computeDomainDemographics(
      [domCiv, domOut],
      territories,
      [],
      layers,
      ...arratGrid,
      DEMO_RULES,
    );
    const regional = computeRegionalDemographicsSummary(
      [domCiv, domOut],
      territories,
      [],
      layers,
      ...arratGrid,
      DEMO_RULES,
    );

    // Outlands owns 1/8 of 6-mi hex -> 340 / 8 = 42.5
    expect(summaries.get(domOut.id)!.ruralCarryingCapacity).toBeCloseTo(42.5, 6);
    // Civilized still owns 7/8 of 6-mi hex -> 1,400 * 7 / 8 = 1,225
    expect(summaries.get(domCiv.id)!.ruralCarryingCapacity).toBeCloseTo(1225, 6);
    expect(regional.ruralCarryingCapacity).toBeCloseTo(1267.5, 6);

    // Fine inspector on the lone half-claimed 3-mi hex averages both halves: 42.5 + 175 = 217.5
    const fineInsp = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      domains: [domCiv, domOut],
      territories,
      rules: DEMO_RULES,
    });
    expect(fineInsp.cap.effectiveMaxRuralFamilies).toBeCloseTo(217.5, 6);
  });

  it('checks each customized half against its own cap', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A', classification: 'civilized' });
    let territories = assignTerritoryPieces([], domA.id, [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, domA.id, [cell(6, 0, 0, eastHalf)]);

    const layers = createEmptyMultiscaleLayers();
    const baseDemo = createDefaultHexDemographics(900);
    const halves = splitWholeDemographicsToHalves(baseDemo.whole, 'vertical', 'round');
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'farmland',
      civilized: true,
      demographics: {
        ...baseDemo,
        halfOverrides: {
          axis: 'vertical',
          negative: { ...halves.negative, ruralFamilies: 100 }, // under 700 cap
          positive: { ...halves.positive, ruralFamilies: 850 }, // over 700 cap!
        },
      },
    });

    const summary = computeDomainDemographics([domA], territories, [], layers, ...arratGrid, DEMO_RULES).get(
      domA.id,
    )!;
    expect(summary.warnings.some((w) => w.includes('exceeds half-hex cap'))).toBe(true);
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

  it('preserves integer totals under proportional rounding', () => {
    // Empty/zero input defaults to all full_serf
    expect(normalizeSerfdomCounts(null, 50)).toEqual(serfdom({ full_serf: 50 }));
    expect(normalizeSerfdomCounts({ full_serf: -10, freeholder: Number.NaN }, 25)).toEqual(
      serfdom({ full_serf: 25 }),
    );

    // Equal 4-way split of 10 -> [2.5, 2.5, 2.5, 2.5] -> tie-break by SERFDOM_CATEGORIES order => [3, 3, 2, 2]
    const eq10 = serfdomCountsFromShares(
      { full_serf: 1, two_thirds_serf: 1, one_third_serf: 1, freeholder: 1 },
      10,
    );
    expect(eq10).toEqual({ full_serf: 3, two_thirds_serf: 3, one_third_serf: 2, freeholder: 2 });

    // Sum invariant across arbitrary weights
    const scaled = normalizeSerfdomCounts(
      { full_serf: 3, two_thirds_serf: 7, one_third_serf: 11, freeholder: 5 },
      100,
    );
    expect(scaled.full_serf + scaled.two_thirds_serf + scaled.one_third_serf + scaled.freeholder).toBe(100);

    // Component addition
    expect(addSerfdomCounts(eq10, scaled)).toEqual({
      full_serf: eq10.full_serf + scaled.full_serf,
      two_thirds_serf: eq10.two_thirds_serf + scaled.two_thirds_serf,
      one_third_serf: eq10.one_third_serf + scaled.one_third_serf,
      freeholder: eq10.freeholder + scaled.freeholder,
    });
  });

  it('converts between percentages and church counts with each rounding policy', () => {
    // IEEE-754 boundary cases: 100 * 0.14 = 14.000000000000002, 100 * 0.29 = 28.999999999999996
    expect(applyRoundingMode((100 * 14) / 100, 'ceil')).toBe(14);
    expect(applyRoundingMode((100 * 29) / 100, 'floor')).toBe(29);
    expect(applyRoundingMode(12.4, 'round')).toBe(12);
    expect(applyRoundingMode(12.4, 'ceil')).toBe(13);
    expect(applyRoundingMode(12.6, 'floor')).toBe(12);

    const baseProfile: RuralDemographicProfile = {
      ...createDefaultRuralProfile(101),
      churchMode: 'percent',
      churchSharePct: 12.5, // 101 * 0.125 = 12.625
    };

    expect(resolveChurchSplit(baseProfile, 'round').churchFamilies).toBe(13);
    expect(resolveChurchSplit(baseProfile, 'floor').churchFamilies).toBe(12);
    expect(resolveChurchSplit(baseProfile, 'ceil').churchFamilies).toBe(13);

    // Clamping in families mode: 0 <= N_church <= N_rural
    const overChurch: RuralDemographicProfile = {
      ...createDefaultRuralProfile(80),
      churchMode: 'families',
      churchFamilies: 150,
    };
    const clampedHigh = resolveChurchSplit(overChurch);
    expect(clampedHigh.churchFamilies).toBe(80);
    expect(clampedHigh.secularFamilies).toBe(0);

    const underChurch: RuralDemographicProfile = {
      ...createDefaultRuralProfile(80),
      churchMode: 'families',
      churchFamilies: -20,
    };
    const clampedLow = resolveChurchSplit(underChurch);
    expect(clampedLow.churchFamilies).toBe(0);
    expect(clampedLow.secularFamilies).toBe(80);
  });

  it('separates the church ledger from secular morale', () => {
    // 100 rural families: 60 secular (all full serfs), 40 church (all freeholders)
    const profile: RuralDemographicProfile = {
      ruralFamilies: 100,
      churchMode: 'families',
      churchSharePct: 40,
      churchFamilies: 40,
      secularSerfdom: serfdom({ full_serf: 60 }),
      churchSerfdom: serfdom({ freeholder: 40 }),
      raceComposition: normalizeRaceComposition(null),
    };

    const split = resolveChurchSplit(profile);
    expect(split).toMatchObject({ ruralFamilies: 100, secularFamilies: 60, churchFamilies: 40 });
    expect(split.effectiveChurchSharePct).toBeCloseTo(40, 8);

    // Pooled serfdom includes church peasants' actual statuses (60 full, 40 free => W = 120 / 300 = 0.4 => +1 morale)
    expect(split.pooledSerfdom).toEqual(serfdom({ full_serf: 60, freeholder: 40 }));
    expect(computeFreedomMorale(split.pooledSerfdom).moraleModifier).toBe(1);

    // Now test when church peasants are FULL SERFS on church estates!
    // Secular: 60 full serfs; Church: 40 full serfs.
    // Pooled morale uses actual status => 100 full serfs (+0 morale).
    // Secular revenue view treats 40 church families as functional freeholders => 60 full_serf + 40 freeholder = 100 (NO double count!).
    const churchSerfsProfile: RuralDemographicProfile = { ...profile, churchSerfdom: serfdom({ full_serf: 40 }) };
    const split2 = resolveChurchSplit(churchSerfsProfile);
    expect(split2.pooledSerfdom).toEqual(serfdom({ full_serf: 100 }));
    expect(computeFreedomMorale(split2.pooledSerfdom).moraleModifier).toBe(0);
    expect(split2.secularRevenueView.secularLordSerfdom).toEqual(serfdom({ full_serf: 60 }));
    expect(split2.secularRevenueView.churchAsSecularFreeholders).toBe(40);
    expect(split2.secularRevenueView.effectiveSecularTaxSerfdom).toEqual(
      serfdom({ full_serf: 60, freeholder: 40 }),
    );
    const revSum =
      split2.secularRevenueView.effectiveSecularTaxSerfdom.full_serf +
      split2.secularRevenueView.effectiveSecularTaxSerfdom.two_thirds_serf +
      split2.secularRevenueView.effectiveSecularTaxSerfdom.one_third_serf +
      split2.secularRevenueView.effectiveSecularTaxSerfdom.freeholder;
    expect(revSum).toBe(100);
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
    expect(cleaned.other![0]).toEqual({ id: 'gnomes', label: 'Gnomes', pct: 20 });
    expect(getNonHumanSharePct(cleaned)).toBeCloseTo(40, 8);
    expect(formatRaceMixShort(cleaned)).toBe('60% Humans, 20% Elves, 20% Gnomes');
    expect(formatRaceMixShort(null)).toBe('100% Humans');
  });

  it('preserves counts in weighted race mixtures', () => {
    const compA: RaceComposition = { humans: 100, elves: 0, dwarves: 0, halflings: 0 };
    const compB: RaceComposition = { humans: 0, elves: 50, dwarves: 50, halflings: 0 };

    const merged = mergeWeightedRaceCompositions([
      { weight: 300, composition: compA },
      { weight: 100, composition: compB },
    ]);
    expect(merged.humans).toBeCloseTo(75, 8);
    expect(merged.elves).toBeCloseTo(12.5, 8);
    expect(merged.dwarves).toBeCloseTo(12.5, 8);
    expect(merged.halflings).toBe(0);

    const counts = raceCountsFromComposition(merged, 400);
    expect(counts).toEqual({ humans: 300, elves: 50, dwarves: 50, halflings: 0, other: [] });

    const roundTrip = raceCompositionFromCounts(counts);
    expect(roundTrip.humans).toBeCloseTo(75, 8);
    expect(roundTrip.elves).toBeCloseTo(12.5, 8);
    expect(roundTrip.dwarves).toBeCloseTo(12.5, 8);
  });

  it('splits and rejoins odd household counts losslessly', () => {
    const whole: RuralDemographicProfile = {
      ruralFamilies: 101,
      churchMode: 'families',
      churchSharePct: (21 / 101) * 100,
      churchFamilies: 21,
      secularSerfdom: { full_serf: 33, two_thirds_serf: 19, one_third_serf: 15, freeholder: 13 }, // sums to 80
      churchSerfdom: { full_serf: 5, two_thirds_serf: 7, one_third_serf: 3, freeholder: 6 }, // sums to 21
      raceComposition: { humans: 70, elves: 20, dwarves: 10, halflings: 0 },
    };

    const halves = splitWholeDemographicsToHalves(whole, 'vertical');
    expect(halves.axis).toBe('vertical');
    expect(halves.negative.ruralFamilies + halves.positive.ruralFamilies).toBe(101);
    expect(halves.negative.churchFamilies + halves.positive.churchFamilies).toBe(21);

    // Every single serfdom category sums back identically
    expect(addSerfdomCounts(halves.negative.secularSerfdom, halves.positive.secularSerfdom)).toEqual(
      whole.secularSerfdom,
    );
    expect(addSerfdomCounts(halves.negative.churchSerfdom, halves.positive.churchSerfdom)).toEqual(
      whole.churchSerfdom,
    );

    // Coalesce back to whole with zero loss
    const merged = mergeHalfDemographicsIntoWhole(halves);
    expect(merged.ruralFamilies).toBe(101);
    expect(merged.churchFamilies).toBe(21);
    expect(merged.secularSerfdom).toEqual(whole.secularSerfdom);
    expect(merged.churchSerfdom).toEqual(whole.churchSerfdom);
    expect(merged.raceComposition.humans).toBeCloseTo(70, 6);
    expect(merged.raceComposition.elves).toBeCloseTo(20, 6);
    expect(merged.raceComposition.dwarves).toBeCloseTo(10, 6);
  });
});

describe('spatial accounting', () => {
  it('splits uncustomized half-hexes 50/50 between two domains and respects independent customized halves + warnings', () => {
    const rules = createDefaultDemographicRules();
    const domWest = makeDomain('d-west', 'West Barony');
    const domEast = makeDomain('d-east', 'East Barony');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domWest.id, [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, domEast.id, [cell(6, 0, 0, eastHalf)]);

    // 1. Default 50/50 uncustomized half-hex
    const layers50 = createEmptyMultiscaleLayers();
    layers50.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(1000),
    });

    const summary50 = computeDomainDemographics(
      [domWest, domEast],
      territories,
      [],
      layers50,
      ...arratGrid,
      rules,
    );
    expect(summary50.get(domWest.id)!.ruralFamilies).toBeCloseTo(500, 6);
    expect(summary50.get(domEast.id)!.ruralFamilies).toBeCloseTo(500, 6);
    expect(summary50.get(domWest.id)!.ruralCarryingCapacity).toBeCloseTo(700, 6);
    expect(summary50.get(domEast.id)!.ruralCarryingCapacity).toBeCloseTo(700, 6);

    // 2. Customized half-hex: West = 800 (exceeds 700 half-cap!), East = 200 (freeholders, elves)
    // Combined = 1000 <= 1400 whole cap -> single-half warning only
    const layersCustom = createEmptyMultiscaleLayers();
    layersCustom.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(1000),
        halfOverrides: {
          axis: 'vertical',
          negative: {
            ...createDefaultRuralProfile(800),
            churchMode: 'percent',
            churchSharePct: 10,
            secularSerfdom: serfdom({ full_serf: 720 }),
            churchSerfdom: serfdom({ full_serf: 80 }),
            raceComposition: { humans: 100, elves: 0, dwarves: 0, halflings: 0 },
          },
          positive: {
            ...createDefaultRuralProfile(200),
            churchMode: 'percent',
            churchSharePct: 0,
            secularSerfdom: serfdom({ freeholder: 200 }),
            churchSerfdom: serfdom({}),
            raceComposition: { humans: 0, elves: 100, dwarves: 0, halflings: 0 },
          },
        },
      },
    });

    const inspectSingleExcess = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layersCustom,
      domains: [domWest, domEast],
      territories,
      rules,
    });
    expect(inspectSingleExcess.isHalfCustomized).toBe(true);
    expect(inspectSingleExcess.halves).not.toBeNull();
    expect(inspectSingleExcess.halves!.negative.halfMaxRuralFamilies).toBe(700);
    expect(inspectSingleExcess.halves!.negative.exceedsHalfCap).toBe(true);
    expect(inspectSingleExcess.halves!.positive.exceedsHalfCap).toBe(false);
    expect(inspectSingleExcess.halves!.combinedExceedsHexCap).toBe(false);
    expect(inspectSingleExcess.warnings.length).toBe(1);

    const summaryCustom = computeDomainDemographics(
      [domWest, domEast],
      territories,
      [],
      layersCustom,
      ...arratGrid,
      rules,
    );
    expect(summaryCustom.get(domWest.id)!.ruralFamilies).toBeCloseTo(800, 6);
    expect(summaryCustom.get(domWest.id)!.churchFamilies).toBeCloseTo(80, 6);
    expect(summaryCustom.get(domWest.id)!.freedomMorale.moraleModifier).toBe(0);
    expect(summaryCustom.get(domWest.id)!.exceedsCap).toBe(true);
    expect(summaryCustom.get(domWest.id)!.warnings.length).toBeGreaterThan(0);

    expect(summaryCustom.get(domEast.id)!.ruralFamilies).toBeCloseTo(200, 6);
    expect(summaryCustom.get(domEast.id)!.freedomMorale.moraleModifier).toBe(2);
    expect(summaryCustom.get(domEast.id)!.ruralRaceComposition.elves).toBeCloseTo(100, 6);
    expect(summaryCustom.get(domEast.id)!.exceedsCap).toBe(false);

    // 3. Combined excess: West = 900, East = 750 => both halves exceed 700 AND combined 1650 > 1400
    layersCustom.hexes6mi['0,0'].demographics!.halfOverrides!.negative = updateProfileRuralFamilies(
      layersCustom.hexes6mi['0,0'].demographics!.halfOverrides!.negative,
      900,
    );
    layersCustom.hexes6mi['0,0'].demographics!.halfOverrides!.positive = updateProfileRuralFamilies(
      layersCustom.hexes6mi['0,0'].demographics!.halfOverrides!.positive,
      750,
    );
    const inspectCombinedExcess = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layersCustom,
      domains: [domWest, domEast],
      territories,
      rules,
    });
    expect(inspectCombinedExcess.halves!.negative.exceedsHalfCap).toBe(true);
    expect(inspectCombinedExcess.halves!.positive.exceedsHalfCap).toBe(true);
    expect(inspectCombinedExcess.halves!.combinedExceedsHexCap).toBe(true);
    expect(inspectCombinedExcess.exceedsHexCap).toBe(true);
    expect(inspectCombinedExcess.warnings.length).toBe(3);
  });

  it('charges one thirty-sixth of the parent to a 1-mile enclave until it has its own profile', () => {
    const rules = createDefaultDemographicRules();
    const domMain = makeDomain('d-main', 'Main Barony');
    const domEnclave = makeDomain('d-enc', 'Enclave Estate');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domMain.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, domEnclave.id, [cell(1)]);

    const layers: MultiscaleHexLayers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(360),
        whole: {
          ...createDefaultRuralProfile(360),
          churchMode: 'percent',
          churchSharePct: 10, // 36 church, 324 secular
          secularSerfdom: serfdom({ two_thirds_serf: 324 }),
          churchSerfdom: serfdom({ two_thirds_serf: 36 }),
        },
      },
    });

    // Inherited 1-mi inspection gets exact 1/36 = 10 rural families without duplication
    const inspect1mi = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 1,
      hexLayers: layers,
      domains: [domMain, domEnclave],
      territories,
      rules,
    });
    expect(inspect1mi.totalRuralFamilies).toBeCloseTo(10, 6);
    expect(inspect1mi.churchSplit.churchFamilies).toBeCloseTo(1, 6);
    expect(inspect1mi.freedomMorale.moraleModifier).toBe(1);

    const summaries = computeDomainDemographics(
      [domMain, domEnclave],
      territories,
      [],
      layers,
      ...arratGrid,
      rules,
    );
    const regional = computeRegionalDemographicsSummary(
      [domMain, domEnclave],
      territories,
      [],
      layers,
      ...arratGrid,
      rules,
    );

    const mainSum = summaries.get(domMain.id)!;
    const encSum = summaries.get(domEnclave.id)!;

    expect(encSum.ruralFamilies).toBeCloseTo(10, 6); // 1/36 of 360
    expect(mainSum.ruralFamilies).toBeCloseTo(350, 6); // 35/36 of 360
    expect(mainSum.ruralFamilies + encSum.ruralFamilies).toBeCloseTo(360, 6);
    expect(regional.ruralFamilies).toBeCloseTo(360, 6);

    expect(encSum.churchFamilies).toBeCloseTo(1, 6);
    expect(mainSum.churchFamilies).toBeCloseTo(35, 6);
    expect(regional.churchFamilies).toBeCloseTo(36, 6);

    expect(mainSum.ruralCarryingCapacity + encSum.ruralCarryingCapacity).toBeCloseTo(
      regional.ruralCarryingCapacity,
      6,
    );
    // Explicit 1-mi rural demographic override with 50 freeholder dwarf families
    layers.hexes1mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(50),
        whole: {
          ...createDefaultRuralProfile(50),
          secularSerfdom: serfdom({ freeholder: 50 }),
          raceComposition: { humans: 0, elves: 0, dwarves: 100, halflings: 0 },
        },
      },
    });

    const overridden = computeDomainDemographics(
      [domMain, domEnclave],
      territories,
      [],
      layers,
      ...arratGrid,
      rules,
    );
    const updated = computeRegionalDemographicsSummary(
      [domMain, domEnclave],
      territories,
      [],
      layers,
      ...arratGrid,
      rules,
    );

    expect(overridden.get(domMain.id)!.ruralFamilies).toBeCloseTo(350, 6);
    expect(overridden.get(domEnclave.id)!.ruralFamilies).toBeCloseTo(50, 6);
    expect(overridden.get(domEnclave.id)!.ruralRaceComposition.dwarves).toBeCloseTo(100, 6);
    expect(updated.ruralFamilies).toBeCloseTo(400, 6);

    // Same total (400) when the 1-mi rural override sits inside a single 6-mi domain (no 1-mi territory piece)
    const singleDomainTerritories = assignTerritoryPieces([], domMain.id, [cell(6)]);
    const singleSummaries = computeDomainDemographics(
      [domMain],
      singleDomainTerritories,
      [],
      layers,
      ...arratGrid,
      rules,
    );
    expect(singleSummaries.get(domMain.id)!.ruralFamilies).toBeCloseTo(400, 6);
    expect(singleSummaries.get(domMain.id)!.ruralRaceComposition.dwarves).toBeCloseTo((50 / 400) * 100, 5);
  });

  it('subtracts nested 3-mile and 1-mile claims exactly once', () => {
    const rules = createDefaultDemographicRules();
    const dom6 = makeDomain('d-6', 'County');
    const dom3 = makeDomain('d-3', 'Sub-Barony');
    const dom1 = makeDomain('d-1', 'Free Estate');

    // Place 6-mi at (0,0), 3-mi at (0,0) (inside 6-mi), and 1-mi at (0,0) (inside BOTH 3-mi & 6-mi)
    // PLUS a second 1-mi at (1,1) which straddles the edge of 3-mi (0,0) inside 6-mi (0,0)!
    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, dom6.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, dom3.id, [cell(3)]);
    territories = assignTerritoryPieces(territories, dom1.id, [cell(1), cell(1, 1, 1)]);

    // Case A: Only 6-mi demographics (360 fam) -> sum across all 3 domains MUST equal exactly 360!
    const layersOnly6 = createEmptyMultiscaleLayers();
    layersOnly6.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(360),
    });

    const sumA = computeDomainDemographics([dom6, dom3, dom1], territories, [], layersOnly6, ...arratGrid, rules);
    const regA = computeRegionalDemographicsSummary(
      [dom6, dom3, dom1],
      territories,
      [],
      layersOnly6,
      ...arratGrid,
      rules,
    );

    const totalDomainsA =
      sumA.get(dom6.id)!.ruralFamilies + sumA.get(dom3.id)!.ruralFamilies + sumA.get(dom1.id)!.ruralFamilies;
    expect(totalDomainsA).toBeCloseTo(360, 6);
    expect(regA.ruralFamilies).toBeCloseTo(360, 6);
    expect(sumA.get(dom1.id)!.ruralFamilies).toBeCloseTo(20, 6); // 2 full 1-mi hexes inside 6-mi (0,0) = 2/36 * 360 = 20

    // Case B: Simultaneous 6-mi (360) + 3-mi override (90) + 1-mi override at (0,0) (25)
    const layersAll3 = createEmptyMultiscaleLayers();
    layersAll3.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(360),
    });
    layersAll3.hexes3mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(90),
    });
    layersAll3.hexes1mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(25),
    });

    // Pure nested territories for crisp analytic expectations:
    // 6-mi: 3/4 * 360 = 270; 3-mi: 8/9 * 90 = 80; 1-mi: 25 => exact total = 375!
    let nestedTerritories: DomainTerritoryPiece[] = [];
    nestedTerritories = assignTerritoryPieces(nestedTerritories, dom6.id, [cell(6)]);
    nestedTerritories = assignTerritoryPieces(nestedTerritories, dom3.id, [cell(3)]);
    nestedTerritories = assignTerritoryPieces(nestedTerritories, dom1.id, [cell(1)]);

    const sumB = computeDomainDemographics(
      [dom6, dom3, dom1],
      nestedTerritories,
      [],
      layersAll3,
      ...arratGrid,
      rules,
    );
    const regB = computeRegionalDemographicsSummary(
      [dom6, dom3, dom1],
      nestedTerritories,
      [],
      layersAll3,
      ...arratGrid,
      rules,
    );

    expect(sumB.get(dom6.id)!.ruralFamilies).toBeCloseTo(270, 6);
    expect(sumB.get(dom3.id)!.ruralFamilies).toBeCloseTo(80, 6);
    expect(sumB.get(dom1.id)!.ruralFamilies).toBeCloseTo(25, 6);
    expect(regB.ruralFamilies).toBeCloseTo(375, 6);
    expect(
      sumB.get(dom6.id)!.ruralFamilies + sumB.get(dom3.id)!.ruralFamilies + sumB.get(dom1.id)!.ruralFamilies,
    ).toBeCloseTo(regB.ruralFamilies, 6);
  });

  it('reconciles urban and rural subtotals with the region', () => {
    const rules = createDefaultDemographicRules();
    const domA = makeDomain('d-a', 'Barony A');
    const domB = makeDomain('d-b', 'Barony B', { classification: 'borderlands' });

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domA.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, domB.id, [cell(6, 1)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(600),
        whole: {
          ...createDefaultRuralProfile(600),
          churchMode: 'percent',
          churchSharePct: 10,
          secularSerfdom: serfdom({ full_serf: 240, two_thirds_serf: 300 }),
          churchSerfdom: serfdom({ one_third_serf: 60 }),
          raceComposition: { humans: 80, elves: 20, dwarves: 0, halflings: 0 },
        },
      },
    });
    layers.hexes6mi['1,0'] = makeHex(1, 0, {
      civilized: false,
      demographics: {
        ...createDefaultHexDemographics(400),
        whole: {
          ...createDefaultRuralProfile(400),
          churchMode: 'families',
          churchSharePct: 12.5,
          churchFamilies: 50,
          secularSerfdom: serfdom({ freeholder: 350 }),
          churchSerfdom: serfdom({ freeholder: 50 }),
          raceComposition: { humans: 100, elves: 0, dwarves: 0, halflings: 0 },
        },
      },
    });

    const cfg6 = gridConfigForResolution(BASE_GRID, 6);
    const centerA = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
    const centerB = hexToImagePoint({ q: 1, r: 0 }, cfg6, CALIBRATION);

    const settlements: SettlementRecord[] = [
      makeSettlement('stl-a', centerA.x, centerA.y, 200, {
        raceComposition: { humans: 50, elves: 0, dwarves: 50, halflings: 0 },
      }),
      makeSettlement('stl-b', centerB.x, centerB.y, 100, {
        raceComposition: { humans: 100, elves: 0, dwarves: 0, halflings: 0 },
      }),
    ];

    const summaries = computeDomainDemographics(
      [domA, domB],
      territories,
      settlements,
      layers,
      ...arratGrid,
      rules,
    );
    const regional = computeRegionalDemographicsSummary(
      [domA, domB],
      territories,
      settlements,
      layers,
      ...arratGrid,
      rules,
    );

    const sA = summaries.get(domA.id)!;
    const sB = summaries.get(domB.id)!;

    expect(sA).toMatchObject({
      ruralFamilies: 600,
      urbanFamilies: 200,
      totalFamilies: 800,
      estimatedRuralPersons: 3000,
      estimatedUrbanPersons: 1000,
      estimatedTotalPersons: 4000,
    });

    expect(sB).toMatchObject({ ruralFamilies: 400, urbanFamilies: 100, totalFamilies: 500 });

    // Regional vs sum-of-domains exact consistency
    expect(regional.ruralFamilies).toBeCloseTo(sA.ruralFamilies + sB.ruralFamilies, 6);
    expect(regional.urbanFamilies).toBe(sA.urbanFamilies + sB.urbanFamilies);
    expect(regional.totalFamilies).toBeCloseTo(sA.totalFamilies + sB.totalFamilies, 6);
    expect(regional.estimatedTotalPersons).toBe(sA.estimatedTotalPersons + sB.estimatedTotalPersons);
    expect(regional.churchFamilies).toBeCloseTo(sA.churchFamilies + sB.churchFamilies, 6);
    expect(regional.ruralCarryingCapacity).toBeCloseTo(sA.ruralCarryingCapacity + sB.ruralCarryingCapacity, 6);

    // Check total racial mix consistency:
    // Rural A: 480 H, 120 E; Urban A: 100 H, 100 D; Rural B: 400 H; Urban B: 100 H
    // Total (1300 fam): 1080 H, 120 E, 100 D
    expect(regional.totalRaceComposition.humans).toBeCloseTo((1080 / 1300) * 100, 6);
    expect(regional.totalRaceComposition.elves).toBeCloseTo((120 / 1300) * 100, 6);
    expect(regional.totalRaceComposition.dwarves).toBeCloseTo((100 / 1300) * 100, 6);
  });

  it('samples whole, split and inherited cells for the overlay', () => {
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(700),
        whole: {
          ...createDefaultRuralProfile(700),
          churchMode: 'percent',
          churchSharePct: 20,
          secularSerfdom: serfdom({ one_third_serf: 560 }),
          churchSerfdom: serfdom({ one_third_serf: 140 }),
        },
      },
    });
    layers.hexes6mi['1,0'] = makeHex(1, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(600),
        halfOverrides: splitWholeDemographicsToHalves(createDefaultRuralProfile(600), 'horizontal'),
      },
    });

    // Unedited hex -> null
    expect(
      evaluateHexOverlayDemographicsFast({ q: 5, r: 5 }, 6, layers, [], [], BASE_GRID, CALIBRATION, rules),
    ).toBeNull();

    // Direct 6-mi whole hex
    const sample6 = evaluateHexOverlayDemographicsFast(
      { q: 0, r: 0 },
      6,
      layers,
      [],
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(sample6).not.toBeNull();
    expect(sample6!.whole.ruralFamilies).toBe(700);
    expect(sample6!.whole.maxRuralFamilies).toBe(1400);
    expect(sample6!.whole.capUtilizationPct).toBeCloseTo(50, 6);
    expect(sample6!.whole.moraleModifier).toBe(2);
    expect(sample6!.whole.churchSharePct).toBeCloseTo(20, 6);
    expect(sample6!.halfSplit).toBeUndefined();

    // Direct 6-mi customized half-hex
    const sampleHalf = evaluateHexOverlayDemographicsFast(
      { q: 1, r: 0 },
      6,
      layers,
      [],
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(sampleHalf?.halfSplit).toBeDefined();
    expect(sampleHalf!.halfSplit!.axis).toBe('horizontal');
    expect(sampleHalf!.halfSplit!.negative.ruralFamilies).toBe(300);
    expect(sampleHalf!.halfSplit!.positive.ruralFamilies).toBe(300);

    // Inherited 1-mi hex inside 6-mi (0,0) -> exact 1/36 scaling
    const sample1Inherited = evaluateHexOverlayDemographicsFast(
      { q: 0, r: 0 },
      1,
      layers,
      [],
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(sample1Inherited).not.toBeNull();
    expect(sample1Inherited!.whole.ruralFamilies).toBeCloseTo(700 / 36, 6);
    expect(sample1Inherited!.whole.moraleModifier).toBe(2);
    expect(sample1Inherited!.whole.churchSharePct).toBeCloseTo(20, 6);
  });

  it('retains inherited families under a terrain-only edit', () => {
    const rules = createDefaultDemographicRules();
    const domMain = makeDomain('d-main', 'Main Barony');
    const domEnc = makeDomain('d-enc', 'Forest Enclave');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domMain.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, domEnc.id, [cell(1)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(360),
    });
    // Terrain-only / domain-flag 1-mi override with NO demographics field
    layers.hexes1mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'forest', domainsEnabledOverride: true });

    const inspect1 = inspectHexDemographics({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 1,
      hexLayers: layers,
      domains: [domMain, domEnc],
      territories,
      rules,
    });
    expect(inspect1.totalRuralFamilies).toBeCloseTo(10, 6); // 1/36 of 360

    const overlay1 = evaluateHexOverlayDemographicsFast(
      { q: 0, r: 0 },
      1,
      layers,
      [domMain, domEnc],
      territories,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(overlay1).not.toBeNull();
    expect(overlay1!.whole.ruralFamilies).toBeCloseTo(10, 6);

    const summaries = computeDomainDemographics([domMain, domEnc], territories, [], layers, ...arratGrid, rules);
    expect(summaries.get(domEnc.id)!.ruralFamilies).toBeCloseTo(10, 6);
    expect(summaries.get(domMain.id)!.ruralFamilies).toBeCloseTo(350, 6);
  });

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

  it('clips a 1-mile sample to its parent profiles', () => {
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(900),
        halfOverrides: {
          axis: 'vertical',
          negative: {
            ...createDefaultRuralProfile(720), // West half: 720 fam => 720 / 18 = 40 fam per 1-mi hex
            secularSerfdom: serfdom({ full_serf: 720 }),
          },
          positive: {
            ...createDefaultRuralProfile(180), // East half: 180 fam => 180 / 18 = 10 fam per 1-mi hex
            secularSerfdom: serfdom({ freeholder: 180 }),
          },
        },
      },
    });

    // Flat-top 1-mi hex (-2, 1) lies strictly west of (0,0) center inside 6-mi (0,0); (2, -1) lies strictly east
    const westSample = evaluateHexOverlayDemographicsFast(
      { q: -2, r: 1 },
      1,
      layers,
      [],
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    const eastSample = evaluateHexOverlayDemographicsFast(
      { q: 2, r: -1 },
      1,
      layers,
      [],
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(westSample).not.toBeNull();
    expect(westSample!.whole.ruralFamilies).toBeCloseTo(40, 6);
    expect(westSample!.whole.moraleModifier).toBe(0);

    expect(eastSample).not.toBeNull();
    expect(eastSample!.whole.ruralFamilies).toBeCloseTo(10, 6);
    expect(eastSample!.whole.moraleModifier).toBe(2);
  });

  it('domain and regional demographic totals and estimated persons include miner households once while keeping peasant cap & morale intact', () => {
    const dom = makeDomain('d-mine', 'Iron Barony');
    const territories = assignTerritoryPieces([], dom.id, [cell(6)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'hills',
      demographics: { ...createDefaultHexDemographics(100), minerFamilies: 20 },
    });

    const domDemo = computeDomainDemographics([dom], territories, [], layers, ...arratGrid, DEMO_RULES).get(
      dom.id,
    )!;
    const regional = computeRegionalDemographicsSummary([dom], territories, [], layers, ...arratGrid, DEMO_RULES);
    const ledger = computeDomainEconomies(simulationWorld(layers, [dom], territories, DEMO_RULES)).get(dom.id)!;

    expect(domDemo).toMatchObject({ ruralFamilies: 100, minerFamilies: 20, totalFamilies: 120 });
    expect(domDemo.estimatedTotalPersons).toBe(120 * DEMO_RULES.personsPerFamily);
    // Agricultural cap deducted miners 1:1 -> 1,400 - 20 = 1,380; serfdom morale counts only the 100 peasants
    expect(domDemo.ruralCarryingCapacity).toBe(1380);
    expect(domDemo.freedomMorale.totalFamilies).toBe(100);
    expect(domDemo.totalFamilies).toBe(ledger.totalFamilies);

    expect(regional).toMatchObject({ ruralFamilies: 100, minerFamilies: 20, totalFamilies: 120 });
    expect(regional.estimatedTotalPersons).toBe(120 * DEMO_RULES.personsPerFamily);
  });

  it('inspectHexDemographics Case 2 matches sampleInheritedDemographicsForHex and indexed domain calculations match totals', () => {
    const dom = fiscalDomain({ id: 'dom-1', name: 'County', color: '#55aa77' });
    const layers = createEmptyMultiscaleLayers();
    const demo = createDefaultHexDemographics(360);
    demo.whole.churchSharePct = 25;
    layers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', civilized: true, demographics: demo });
    const territories = assignTerritoryPieces([], dom.id, [cell(6)]);

    const coord3 = { q: 0, r: 0 };
    const inspection = inspectHexDemographics({
      ...geometry,
      coord: coord3,
      resolution: 3,
      hexLayers: layers,
      domains: [dom],
      territories,
      rules: DEMO_RULES,
    });
    const sampled = sampleInheritedDemographicsForHex(
      coord3,
      3,
      layers,
      BASE_GRID,
      CALIBRATION,
      DEMO_RULES.churchRoundingMode,
    );
    expect(sampled).not.toBeNull();
    expect(inspection.totalRuralFamilies).toBeCloseTo(sampled!.ruralFamilies, 6);

    const demoSummaries = computeDomainDemographics([dom], territories, [], layers, ...arratGrid, DEMO_RULES);
    expect(demoSummaries.get(dom.id)!.ruralFamilies).toBeCloseTo(360, 4);

    const economies = computeDomainEconomies({
      ...simulationWorld(layers, [dom], territories, DEMO_RULES),
      rulers: [],
      mines: [],
    });
    const ledger = economies.get(dom.id)!;
    expect(ledger.secularRuralFamilies).toBeCloseTo(270, 4);
    expect(ledger.churchRuralFamilies).toBeCloseTo(90, 4);
    expect(ledger.ruralLandRevenueGp).toBeGreaterThan(0);
  });
});
