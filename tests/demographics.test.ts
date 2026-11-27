import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  type HexRecord,
  type MultiscaleHexLayers,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  assignTerritoryPieces,
  type DomainClassification,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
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
  scaleSerfdomCounts,
  serfdomCountsFromShares,
  splitWholeDemographicsToHalves,
  updateProfileRuralFamilies,
  type DemographicRulesConfig,
  type RaceComposition,
  type RuralDemographicProfile,
} from '../src/simulation/demographics';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;

function makeDomain(
  id: string,
  name: string,
  classification: DomainClassification = 'civilized',
): DomainRecord {
  return {
    id,
    name,
    kind: 'barony',
    customKindLabel: '',
    classification,
    color: '#c94c4c',
    seatSettlementId: null,
    tags: [],
    notes: '',
  };
}

function makeHex(
  q: number,
  r: number,
  overrides: Partial<HexRecord> = {},
): HexRecord {
  return {
    ...createDefaultHexRecord({ q, r }),
    ...overrides,
  };
}

function makeSettlement(
  id: string,
  x: number,
  y: number,
  urbanFamilies: number,
  extra: Partial<SettlementRecord> = {},
): SettlementRecord {
  return {
    id,
    name: id,
    x,
    y,
    settlementType: 'village',
    urbanFamilies,
    marketClassOverride: null,
    isFortified: false,
    source: 'manual',
    tags: [],
    notes: '',
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// 1. Carrying Capacity & Littoral Bonus (RULES.md §3.4–3.5)
// ---------------------------------------------------------------------------

describe('Carrying Capacity & Littoral Bonus', () => {
  it('computes base caps for Outlands/Borderlands/Civilized across C1028 and ACKS II presets', () => {
    const emptyLayers = createEmptyMultiscaleLayers();
    const c1028Rules = createDefaultDemographicRules();
    const acksRules: DemographicRulesConfig = {
      ...createDefaultDemographicRules(),
      growthLimitsPer6Mi: { ...ACKS_II_DEFAULT_GROWTH_LIMITS },
    };

    const cases: Array<{ cls: DomainClassification; c1028: number; acks: number }> = [
      { cls: 'outlands', c1028: C1028_DEFAULT_GROWTH_LIMITS.outlands, acks: ACKS_II_DEFAULT_GROWTH_LIMITS.outlands },
      { cls: 'borderlands', c1028: C1028_DEFAULT_GROWTH_LIMITS.borderlands, acks: ACKS_II_DEFAULT_GROWTH_LIMITS.borderlands },
      { cls: 'civilized', c1028: C1028_DEFAULT_GROWTH_LIMITS.civilized, acks: ACKS_II_DEFAULT_GROWTH_LIMITS.civilized },
    ];

    for (const c of cases) {
      const dom = makeDomain(`dom-${c.cls}`, c.cls, c.cls);
      const territories = assignTerritoryPieces([], dom.id, [
        { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      ]);
      const hex = makeHex(0, 0, { civilized: c.cls === 'civilized' });

      const capC1028 = computeHexCarryingCapacity({
        coord: { q: 0, r: 0 },
        resolution: 6,
        hexRecord: hex,
        hexLayers: emptyLayers,
        domains: [dom],
        territories,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: c1028Rules,
      });
      expect(capC1028.classification).toBe(c.cls);
      expect(capC1028.classificationSource).toBe('domain');
      expect(capC1028.computedMaxRuralFamilies).toBe(c.c1028);
      expect(capC1028.effectiveMaxRuralFamilies).toBe(c.c1028);

      const capAcks = computeHexCarryingCapacity({
        coord: { q: 0, r: 0 },
        resolution: 6,
        hexRecord: hex,
        hexLayers: emptyLayers,
        domains: [dom],
        territories,
        baseConfig: BASE_GRID,
        calibration: CALIBRATION,
        rules: acksRules,
      });
      expect(capAcks.computedMaxRuralFamilies).toBe(c.acks);
      expect(capAcks.effectiveMaxRuralFamilies).toBe(c.acks);
    }
  });

  it('scales area accurately for 6-mi (1), 3-mi (1/4), and 1-mi (1/36) resolutions', () => {
    const emptyLayers = createEmptyMultiscaleLayers();
    const rules = createDefaultDemographicRules();
    const hex = makeHex(0, 0, { civilized: true });

    const cap6 = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: hex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules,
    });
    const cap3 = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexRecord: hex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules,
    });
    const cap1 = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 1,
      hexRecord: hex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules,
    });

    expect(cap6.areaScaleFactor).toBe(1);
    expect(cap6.computedMaxRuralFamilies).toBe(1400);

    expect(cap3.areaScaleFactor).toBe(0.25);
    expect(cap3.computedMaxRuralFamilies).toBe(350);

    expect(cap1.areaScaleFactor).toBeCloseTo(1 / 36, 10);
    expect(cap1.computedMaxRuralFamilies).toBe(Math.round((1400 / 36) * 100) / 100);
  });

  it('applies littoral water bonus (+1 hex-limit per adjacent water hex) only when enabled', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'farmland' });
    // Mark 2 adjacent axial neighbors as water
    layers.hexes6mi['1,0'] = makeHex(1, 0, { terrain: 'water' });
    layers.hexes6mi['0,-1'] = makeHex(0, -1, { terrain: 'water' });
    layers.hexes6mi['-1,0'] = makeHex(-1, 0, { terrain: 'plains' });

    expect(getAxialNeighbors({ q: 0, r: 0 })).toHaveLength(6);
    expect(
      countAdjacentFishableWaterHexes({ q: 0, r: 0 }, 6, layers, BASE_GRID, CALIBRATION),
    ).toBe(2);

    const rulesOff = createDefaultDemographicRules(); // enableLittoralWaterBonus = false
    const capOff = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: layers.hexes6mi['0,0'],
      hexLayers: layers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: rulesOff,
    });
    expect(capOff.adjacentWaterHexCount).toBe(2);
    expect(capOff.littoralBonusHexUnits).toBe(0);
    expect(capOff.computedMaxRuralFamilies).toBe(1400);

    const rulesOn: DemographicRulesConfig = {
      ...rulesOff,
      enableLittoralWaterBonus: true,
    };
    const capOn = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: layers.hexes6mi['0,0'],
      hexLayers: layers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: rulesOn,
    });
    expect(capOn.adjacentWaterHexCount).toBe(2);
    expect(capOn.littoralBonusHexUnits).toBe(2);
    expect(capOn.computedMaxRuralFamilies).toBe(1400 * 3); // 1 + 2 adjacent water hexes
  });

  it('applies major river multiplier, minerFamilies deduction, water hex = 0, and GM override preserving computed cap', () => {
    const emptyLayers = createEmptyMultiscaleLayers();
    const baseRules = createDefaultDemographicRules();

    // River default multiplier 1.0 vs custom 1.5 + 100 miner families deducted
    const riverHex = makeHex(0, 0, {
      civilized: true,
      hasRiver: true,
      demographics: {
        ...createDefaultHexDemographics(500),
        minerFamilies: 100,
      },
    });

    const capDefaultRiver = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: riverHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: baseRules,
    });
    expect(capDefaultRiver.riverMultiplier).toBe(1);
    expect(capDefaultRiver.minerFamiliesDeducted).toBe(100);
    expect(capDefaultRiver.computedMaxRuralFamilies).toBe(1300);

    const customRiverRules: DemographicRulesConfig = {
      ...baseRules,
      majorRiverCapMultiplier: 1.5,
    };
    const capCustomRiver = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: riverHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: customRiverRules,
    });
    expect(capCustomRiver.riverMultiplier).toBe(1.5);
    expect(capCustomRiver.computedMaxRuralFamilies).toBe(1400 * 1.5 - 100); // 2000

    // Miners exceeding cap clamps computed cap to 0
    const heavyMineHex = makeHex(1, 0, {
      civilized: false,
      demographics: {
        ...createDefaultHexDemographics(0),
        minerFamilies: 500,
      },
    });
    const capClamped = computeHexCarryingCapacity({
      coord: { q: 1, r: 0 },
      resolution: 6,
      hexRecord: heavyMineHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: baseRules,
    });
    expect(capClamped.computedMaxRuralFamilies).toBe(0);

    // Water hex has computed cap = 0, but GM maxRuralFamiliesOverride still works and preserves computed = 0
    const waterHex = makeHex(2, 0, {
      terrain: 'water',
      demographics: {
        ...createDefaultHexDemographics(0),
        maxRuralFamiliesOverride: 250,
      },
    });
    const capWater = computeHexCarryingCapacity({
      coord: { q: 2, r: 0 },
      resolution: 6,
      hexRecord: waterHex,
      hexLayers: emptyLayers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: baseRules,
    });
    expect(capWater.isWaterHex).toBe(true);
    expect(capWater.computedMaxRuralFamilies).toBe(0);
    expect(capWater.isOverridden).toBe(true);
    expect(capWater.effectiveMaxRuralFamilies).toBe(250);
  });

  it('respects classification priority (hex_override > domain > civilized_default) and averages differing half-owner classifications', () => {
    const emptyLayers = createEmptyMultiscaleLayers();
    const rules = createDefaultDemographicRules();
    const domCiv = makeDomain('d-civ', 'Civ', 'civilized');
    const domOut = makeDomain('d-out', 'Out', 'outlands');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    territories = assignTerritoryPieces(territories, domOut.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const hexNoOverride = makeHex(0, 0, { civilized: false });
    const capHalfAvg = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: hexNoOverride,
      hexLayers: emptyLayers,
      domains: [domCiv, domOut],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules,
    });
    expect(capHalfAvg.classificationSource).toBe('domain');
    expect(capHalfAvg.classification).toBe('civilized'); // negative half primary
    expect(capHalfAvg.baseCapPer6Mi).toBe((1400 + 340) / 2); // 870
    expect(capHalfAvg.computedMaxRuralFamilies).toBe(870);

    // Explicit hex classificationOverride beats domain
    const hexWithOverride = makeHex(0, 0, {
      demographics: {
        ...createDefaultHexDemographics(0),
        classificationOverride: 'borderlands',
      },
    });
    const capOverride = computeHexCarryingCapacity({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexRecord: hexWithOverride,
      hexLayers: emptyLayers,
      domains: [domCiv, domOut],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules,
    });
    expect(capOverride.classificationSource).toBe('hex_override');
    expect(capOverride.classification).toBe('borderlands');
    expect(capOverride.computedMaxRuralFamilies).toBe(700);
  });
});

// ---------------------------------------------------------------------------
// 2. Freedom Morale & Deterministic Serfdom Normalization (RULES.md §3.7)
// ---------------------------------------------------------------------------

describe('Serfdom Normalization & Freedom Morale Boundaries', () => {
  it('handles N = 0 cleanly with null averageFreedom and moraleModifier (never NaN)', () => {
    const res = computeFreedomMorale({
      full_serf: 0,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    });
    expect(res.totalFamilies).toBe(0);
    expect(res.weightedNumerator).toBe(0);
    expect(res.weightedDenominator).toBe(0);
    expect(res.averageFreedom).toBeNull();
    expect(res.moraleModifier).toBeNull();
    expect(Number.isNaN(res.averageFreedom)).toBe(false);
  });

  it('enforces exact integer morale boundaries at W = N-1 (+0), W = N (+1), W = 2N-1 (+1), W = 2N (+2)', () => {
    // N = 100
    // W = 99 (= N - 1): 1 full_serf (0) + 99 two_thirds_serf (1) => W = 99 < 100 => +0
    const mBelowOneThird = computeFreedomMorale({
      full_serf: 1,
      two_thirds_serf: 99,
      one_third_serf: 0,
      freeholder: 0,
    });
    expect(mBelowOneThird.weightedNumerator).toBe(99);
    expect(mBelowOneThird.weightedDenominator).toBe(300);
    expect(mBelowOneThird.moraleModifier).toBe(0);

    // W = 100 (= N): 100 two_thirds_serf => W = 100 => exact 1/3 => +1
    const mAtOneThird = computeFreedomMorale({
      full_serf: 0,
      two_thirds_serf: 100,
      one_third_serf: 0,
      freeholder: 0,
    });
    expect(mAtOneThird.weightedNumerator).toBe(100);
    expect(mAtOneThird.moraleModifier).toBe(1);

    // W = 199 (= 2N - 1): 1 two_thirds_serf (1) + 99 one_third_serf (2) => W = 199 < 200 => +1
    const mBelowTwoThirds = computeFreedomMorale({
      full_serf: 0,
      two_thirds_serf: 1,
      one_third_serf: 99,
      freeholder: 0,
    });
    expect(mBelowTwoThirds.weightedNumerator).toBe(199);
    expect(mBelowTwoThirds.moraleModifier).toBe(1);

    // W = 200 (= 2N): 100 one_third_serf => W = 200 => exact 2/3 => +2
    const mAtTwoThirds = computeFreedomMorale({
      full_serf: 0,
      two_thirds_serf: 0,
      one_third_serf: 100,
      freeholder: 0,
    });
    expect(mAtTwoThirds.weightedNumerator).toBe(200);
    expect(mAtTwoThirds.moraleModifier).toBe(2);

    // Test exact 1/3 and 2/3 with fractional polygon-weighted counts (e.g. scaled by 1/36)
    const fracOneThird = computeFreedomMorale(
      scaleSerfdomCounts(
        { full_serf: 0, two_thirds_serf: 100, one_third_serf: 0, freeholder: 0 },
        1 / 36,
      ),
    );
    expect(fracOneThird.moraleModifier).toBe(1);

    const fracTwoThirds = computeFreedomMorale(
      scaleSerfdomCounts(
        { full_serf: 0, two_thirds_serf: 0, one_third_serf: 100, freeholder: 0 },
        1 / 36,
      ),
    );
    expect(fracTwoThirds.moraleModifier).toBe(2);
  });

  it('normalizes serfdom counts deterministically using Hamilton apportionment and SERFDOM_CATEGORIES tie-break', () => {
    // Empty/zero input defaults to all full_serf
    expect(normalizeSerfdomCounts(null, 50)).toEqual({
      full_serf: 50,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    });
    expect(normalizeSerfdomCounts({ full_serf: -10, freeholder: Number.NaN }, 25)).toEqual({
      full_serf: 25,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    });

    // Equal 4-way split of 10 -> [2.5, 2.5, 2.5, 2.5] -> tie-break by SERFDOM_CATEGORIES order => [3, 3, 2, 2]
    const eq10 = serfdomCountsFromShares(
      { full_serf: 1, two_thirds_serf: 1, one_third_serf: 1, freeholder: 1 },
      10,
    );
    expect(eq10).toEqual({
      full_serf: 3,
      two_thirds_serf: 3,
      one_third_serf: 2,
      freeholder: 2,
    });

    // Sum invariant across arbitrary weights
    const scaled = normalizeSerfdomCounts(
      { full_serf: 3, two_thirds_serf: 7, one_third_serf: 11, freeholder: 5 },
      100,
    );
    expect(
      scaled.full_serf + scaled.two_thirds_serf + scaled.one_third_serf + scaled.freeholder,
    ).toBe(100);

    // Component addition
    expect(addSerfdomCounts(eq10, scaled)).toEqual({
      full_serf: eq10.full_serf + scaled.full_serf,
      two_thirds_serf: eq10.two_thirds_serf + scaled.two_thirds_serf,
      one_third_serf: eq10.one_third_serf + scaled.one_third_serf,
      freeholder: eq10.freeholder + scaled.freeholder,
    });
  });
});

// ---------------------------------------------------------------------------
// 3. Church / Ecclesiastical Estates (RULES.md §3.7)
// ---------------------------------------------------------------------------

describe('Church Estates & Secular Revenue vs Pooled Morale Views', () => {
  it('supports percent vs families mode, rounding modes, IEEE-754 stability, and clamping', () => {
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

  it('maintains independent church serfdom, pooled morale view, and secular-revenue freeholder view with zero double counting', () => {
    // 100 rural families: 60 secular (all full serfs), 40 church (all freeholders)
    const profile: RuralDemographicProfile = {
      ruralFamilies: 100,
      churchMode: 'families',
      churchSharePct: 40,
      churchFamilies: 40,
      secularSerfdom: { full_serf: 60, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 40 },
      raceComposition: normalizeRaceComposition(null),
    };

    const split = resolveChurchSplit(profile);
    expect(split.ruralFamilies).toBe(100);
    expect(split.secularFamilies).toBe(60);
    expect(split.churchFamilies).toBe(40);
    expect(split.effectiveChurchSharePct).toBeCloseTo(40, 8);

    // Pooled serfdom includes church peasants' actual statuses (60 full, 40 free => W = 120 / 300 = 0.4 => +1 morale)
    expect(split.pooledSerfdom).toEqual({
      full_serf: 60,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 40,
    });
    expect(computeFreedomMorale(split.pooledSerfdom).moraleModifier).toBe(1);

    // Now test when church peasants are FULL SERFS on church estates!
    // Secular: 60 full serfs; Church: 40 full serfs.
    // Pooled morale uses actual status => 100 full serfs (+0 morale).
    // Secular revenue view treats 40 church families as functional freeholders => 60 full_serf + 40 freeholder = 100 (NO double count!).
    const churchSerfsProfile: RuralDemographicProfile = {
      ...profile,
      churchSerfdom: { full_serf: 40, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
    };
    const split2 = resolveChurchSplit(churchSerfsProfile);
    expect(split2.pooledSerfdom).toEqual({
      full_serf: 100,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    });
    expect(computeFreedomMorale(split2.pooledSerfdom).moraleModifier).toBe(0);
    expect(split2.secularRevenueView.secularLordSerfdom).toEqual({
      full_serf: 60,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    });
    expect(split2.secularRevenueView.churchAsSecularFreeholders).toBe(40);
    expect(split2.secularRevenueView.effectiveSecularTaxSerfdom).toEqual({
      full_serf: 60,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 40,
    });
    const revSum =
      split2.secularRevenueView.effectiveSecularTaxSerfdom.full_serf +
      split2.secularRevenueView.effectiveSecularTaxSerfdom.two_thirds_serf +
      split2.secularRevenueView.effectiveSecularTaxSerfdom.one_third_serf +
      split2.secularRevenueView.effectiveSecularTaxSerfdom.freeholder;
    expect(revSum).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// 4. Racial / Ancestry Composition (RULES.md §3.6)
// ---------------------------------------------------------------------------

describe('Racial Composition Normalization, Weighted Merge & Round-Trip', () => {
  it('defaults null/empty/negative inputs to 100% Human and dedupes/cleans custom races', () => {
    expect(normalizeRaceComposition(null)).toEqual({
      humans: 100,
      elves: 0,
      dwarves: 0,
      halflings: 0,
    });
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
    expect(cleaned.humans).toBe(60);
    expect(cleaned.elves).toBe(20);
    expect(cleaned.halflings).toBe(0);
    expect(cleaned.other).toHaveLength(1);
    expect(cleaned.other![0]).toEqual({ id: 'gnomes', label: 'Gnomes', pct: 20 });
    expect(getNonHumanSharePct(cleaned)).toBeCloseTo(40, 8);
    expect(formatRaceMixShort(cleaned)).toBe('60% Humans, 20% Elves, 20% Gnomes');
    expect(formatRaceMixShort(null)).toBe('100% Humans');
  });

  it('merges weighted compositions and round-trips exact counts', () => {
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
    expect(counts).toEqual({
      humans: 300,
      elves: 50,
      dwarves: 50,
      halflings: 0,
      other: [],
    });

    const roundTrip = raceCompositionFromCounts(counts);
    expect(roundTrip.humans).toBeCloseTo(75, 8);
    expect(roundTrip.elves).toBeCloseTo(12.5, 8);
    expect(roundTrip.dwarves).toBeCloseTo(12.5, 8);
  });
});

// ---------------------------------------------------------------------------
// 5. Half-Hex Splits, Per-Half Overrides, Warnings & Lossless Coalescing
// ---------------------------------------------------------------------------

describe('Half-Hex Demographics: 50/50 Split, Overrides, Cap Warnings & Lossless Merge', () => {
  it('splits odd rural, odd church, and odd serfdom counts losslessly across halves and coalesces back identically', () => {
    const whole: RuralDemographicProfile = {
      ruralFamilies: 101,
      churchMode: 'families',
      churchSharePct: (21 / 101) * 100,
      churchFamilies: 21,
      secularSerfdom: {
        full_serf: 33,
        two_thirds_serf: 19,
        one_third_serf: 15,
        freeholder: 13,
      }, // sums to 80
      churchSerfdom: {
        full_serf: 5,
        two_thirds_serf: 7,
        one_third_serf: 3,
        freeholder: 6,
      }, // sums to 21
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

  it('splits uncustomized half-hexes 50/50 between two domains and respects independent customized halves + warnings', () => {
    const rules = createDefaultDemographicRules();
    const domWest = makeDomain('d-west', 'West Barony', 'civilized');
    const domEast = makeDomain('d-east', 'East Barony', 'civilized');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domWest.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    territories = assignTerritoryPieces(territories, domEast.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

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
      BASE_GRID,
      CALIBRATION,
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
            secularSerfdom: { full_serf: 720, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
            churchSerfdom: { full_serf: 80, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
            raceComposition: { humans: 100, elves: 0, dwarves: 0, halflings: 0 },
          },
          positive: {
            ...createDefaultRuralProfile(200),
            churchMode: 'percent',
            churchSharePct: 0,
            secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 200 },
            churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
            raceComposition: { humans: 0, elves: 100, dwarves: 0, halflings: 0 },
          },
        },
      },
    });

    const inspectSingleExcess = inspectHexDemographics({
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layersCustom,
      domains: [domWest, domEast],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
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
      BASE_GRID,
      CALIBRATION,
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
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layersCustom,
      domains: [domWest, domEast],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules,
    });
    expect(inspectCombinedExcess.halves!.negative.exceedsHalfCap).toBe(true);
    expect(inspectCombinedExcess.halves!.positive.exceedsHalfCap).toBe(true);
    expect(inspectCombinedExcess.halves!.combinedExceedsHexCap).toBe(true);
    expect(inspectCombinedExcess.exceedsHexCap).toBe(true);
    expect(inspectCombinedExcess.warnings.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 6. Multiscale Exact Conservation & Inclusion-Exclusion
// ---------------------------------------------------------------------------

describe('Multiscale Exact Conservation (6-mi / 3-mi / 1-mi) & Overlay Sampling', () => {
  it('conserves exact 1/36 + 35/36 rural population when a 1-mi enclave has NO 1-mi rural override', () => {
    const rules = createDefaultDemographicRules();
    const domMain = makeDomain('d-main', 'Main Barony', 'civilized');
    const domEnclave = makeDomain('d-enc', 'Enclave Estate', 'civilized');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domMain.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domEnclave.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const layers: MultiscaleHexLayers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(360),
        whole: {
          ...createDefaultRuralProfile(360),
          churchMode: 'percent',
          churchSharePct: 10, // 36 church, 324 secular
          secularSerfdom: { full_serf: 0, two_thirds_serf: 324, one_third_serf: 0, freeholder: 0 },
          churchSerfdom: { full_serf: 0, two_thirds_serf: 36, one_third_serf: 0, freeholder: 0 },
        },
      },
    });

    // Inherited 1-mi inspection gets exact 1/36 = 10 rural families without duplication
    const inspect1mi = inspectHexDemographics({
      coord: { q: 0, r: 0 },
      resolution: 1,
      hexLayers: layers,
      domains: [domMain, domEnclave],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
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
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    const regional = computeRegionalDemographicsSummary(
      [domMain, domEnclave],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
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
  });

  it('carves 1/36 of 6-mi base and adds 100% of 1-mi rural override with zero duplication', () => {
    const rules = createDefaultDemographicRules();
    const domMain = makeDomain('d-main', 'Main Barony', 'civilized');
    const domEnclave = makeDomain('d-enc', 'Mining Enclave', 'civilized');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domMain.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domEnclave.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(360),
    });
    // Explicit 1-mi rural demographic override with 50 freeholder dwarf families
    layers.hexes1mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(50),
        whole: {
          ...createDefaultRuralProfile(50),
          secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 50 },
          raceComposition: { humans: 0, elves: 0, dwarves: 100, halflings: 0 },
        },
      },
    });

    const summaries = computeDomainDemographics(
      [domMain, domEnclave],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    const regional = computeRegionalDemographicsSummary(
      [domMain, domEnclave],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      rules,
    );

    expect(summaries.get(domMain.id)!.ruralFamilies).toBeCloseTo(350, 6);
    expect(summaries.get(domEnclave.id)!.ruralFamilies).toBeCloseTo(50, 6);
    expect(summaries.get(domEnclave.id)!.ruralRaceComposition.dwarves).toBeCloseTo(100, 6);
    expect(regional.ruralFamilies).toBeCloseTo(400, 6);

    // Same total (400) when the 1-mi rural override sits inside a single 6-mi domain (no 1-mi territory piece)
    const singleDomainTerritories = assignTerritoryPieces([], domMain.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    const singleSummaries = computeDomainDemographics(
      [domMain],
      singleDomainTerritories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(singleSummaries.get(domMain.id)!.ruralFamilies).toBeCloseTo(400, 6);
    expect(singleSummaries.get(domMain.id)!.ruralRaceComposition.dwarves).toBeCloseTo(
      (50 / 400) * 100,
      5,
    );
  });

  it('handles simultaneous 6-mi, 3-mi, and 1-mi overlap via exact inclusion-exclusion with zero double-subtraction', () => {
    const rules = createDefaultDemographicRules();
    const dom6 = makeDomain('d-6', 'County', 'civilized');
    const dom3 = makeDomain('d-3', 'Sub-Barony', 'civilized');
    const dom1 = makeDomain('d-1', 'Free Estate', 'civilized');

    // Place 6-mi at (0,0), 3-mi at (0,0) (inside 6-mi), and 1-mi at (0,0) (inside BOTH 3-mi & 6-mi)
    // PLUS a second 1-mi at (1,1) which straddles the edge of 3-mi (0,0) inside 6-mi (0,0)!
    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, dom6.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, dom3.id, [
      { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, dom1.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 1, coord: { q: 1, r: 1 }, part: { kind: 'full' } },
    ]);

    // Case A: Only 6-mi demographics (360 fam) -> sum across all 3 domains MUST equal exactly 360!
    const layersOnly6 = createEmptyMultiscaleLayers();
    layersOnly6.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      demographics: createDefaultHexDemographics(360),
    });

    const sumA = computeDomainDemographics(
      [dom6, dom3, dom1],
      territories,
      [],
      layersOnly6,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    const regA = computeRegionalDemographicsSummary(
      [dom6, dom3, dom1],
      territories,
      [],
      layersOnly6,
      BASE_GRID,
      CALIBRATION,
      rules,
    );

    const totalDomainsA =
      sumA.get(dom6.id)!.ruralFamilies +
      sumA.get(dom3.id)!.ruralFamilies +
      sumA.get(dom1.id)!.ruralFamilies;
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
    nestedTerritories = assignTerritoryPieces(nestedTerritories, dom6.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    nestedTerritories = assignTerritoryPieces(nestedTerritories, dom3.id, [
      { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    nestedTerritories = assignTerritoryPieces(nestedTerritories, dom1.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const sumB = computeDomainDemographics(
      [dom6, dom3, dom1],
      nestedTerritories,
      [],
      layersAll3,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    const regB = computeRegionalDemographicsSummary(
      [dom6, dom3, dom1],
      nestedTerritories,
      [],
      layersAll3,
      BASE_GRID,
      CALIBRATION,
      rules,
    );

    expect(sumB.get(dom6.id)!.ruralFamilies).toBeCloseTo(270, 6);
    expect(sumB.get(dom3.id)!.ruralFamilies).toBeCloseTo(80, 6);
    expect(sumB.get(dom1.id)!.ruralFamilies).toBeCloseTo(25, 6);
    expect(regB.ruralFamilies).toBeCloseTo(375, 6);
    expect(
      sumB.get(dom6.id)!.ruralFamilies +
        sumB.get(dom3.id)!.ruralFamilies +
        sumB.get(dom1.id)!.ruralFamilies,
    ).toBeCloseTo(regB.ruralFamilies, 6);
  });

  it('keeps urban and rural accounting explicit and matches regional vs sum-of-domains consistency', () => {
    const rules = createDefaultDemographicRules();
    const domA = makeDomain('d-a', 'Barony A', 'civilized');
    const domB = makeDomain('d-b', 'Barony B', 'borderlands');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domA.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domB.id, [
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHex(0, 0, {
      civilized: true,
      demographics: {
        ...createDefaultHexDemographics(600),
        whole: {
          ...createDefaultRuralProfile(600),
          churchMode: 'percent',
          churchSharePct: 10,
          secularSerfdom: { full_serf: 240, two_thirds_serf: 300, one_third_serf: 0, freeholder: 0 },
          churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 60, freeholder: 0 },
          raceComposition: { humans: 80, elves: 20, dwarves: 0, halflings: 0 },
        },
      },
    });
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHex(1, 0, {
      civilized: false,
      demographics: {
        ...createDefaultHexDemographics(400),
        whole: {
          ...createDefaultRuralProfile(400),
          churchMode: 'families',
          churchSharePct: 12.5,
          churchFamilies: 50,
          secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 350 },
          churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 50 },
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
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    const regional = computeRegionalDemographicsSummary(
      [domA, domB],
      territories,
      settlements,
      layers,
      BASE_GRID,
      CALIBRATION,
      rules,
    );

    const sA = summaries.get(domA.id)!;
    const sB = summaries.get(domB.id)!;

    expect(sA.ruralFamilies).toBe(600);
    expect(sA.urbanFamilies).toBe(200);
    expect(sA.totalFamilies).toBe(800);
    expect(sA.estimatedRuralPersons).toBe(3000);
    expect(sA.estimatedUrbanPersons).toBe(1000);
    expect(sA.estimatedTotalPersons).toBe(4000);

    expect(sB.ruralFamilies).toBe(400);
    expect(sB.urbanFamilies).toBe(100);
    expect(sB.totalFamilies).toBe(500);

    // Regional vs sum-of-domains exact consistency
    expect(regional.ruralFamilies).toBeCloseTo(sA.ruralFamilies + sB.ruralFamilies, 6);
    expect(regional.urbanFamilies).toBe(sA.urbanFamilies + sB.urbanFamilies);
    expect(regional.totalFamilies).toBeCloseTo(sA.totalFamilies + sB.totalFamilies, 6);
    expect(regional.estimatedTotalPersons).toBe(sA.estimatedTotalPersons + sB.estimatedTotalPersons);
    expect(regional.churchFamilies).toBeCloseTo(sA.churchFamilies + sB.churchFamilies, 6);
    expect(regional.ruralCarryingCapacity).toBeCloseTo(
      sA.ruralCarryingCapacity + sB.ruralCarryingCapacity,
      6,
    );

    // Check total racial mix consistency:
    // Rural A: 480 H, 120 E; Urban A: 100 H, 100 D; Rural B: 400 H; Urban B: 100 H
    // Total (1300 fam): 1080 H, 120 E, 100 D
    expect(regional.totalRaceComposition.humans).toBeCloseTo((1080 / 1300) * 100, 6);
    expect(regional.totalRaceComposition.elves).toBeCloseTo((120 / 1300) * 100, 6);
    expect(regional.totalRaceComposition.dwarves).toBeCloseTo((100 / 1300) * 100, 6);
  });

  it('samples O(1) overlay demographics cleanly across whole, half-split, inherited, and unedited hexes', () => {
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
          secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 560, freeholder: 0 },
          churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 140, freeholder: 0 },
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
      evaluateHexOverlayDemographicsFast(
        { q: 5, r: 5 },
        6,
        layers,
        [],
        [],
        BASE_GRID,
        CALIBRATION,
        rules,
      ),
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

  it('inherits parent demographics consistently when a 1-mi hex overrides only terrain/flags (demographics undefined)', () => {
    const rules = createDefaultDemographicRules();
    const domMain = makeDomain('d-main', 'Main Barony', 'civilized');
    const domEnc = makeDomain('d-enc', 'Forest Enclave', 'civilized');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domMain.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domEnc.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(360),
    });
    // Terrain-only / domain-flag 1-mi override with NO demographics field
    layers.hexes1mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'forest',
      domainsEnabledOverride: true,
    });

    const inspect1 = inspectHexDemographics({
      coord: { q: 0, r: 0 },
      resolution: 1,
      hexLayers: layers,
      domains: [domMain, domEnc],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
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

    const summaries = computeDomainDemographics(
      [domMain, domEnc],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(summaries.get(domEnc.id)!.ruralFamilies).toBeCloseTo(10, 6);
    expect(summaries.get(domMain.id)!.ruralFamilies).toBeCloseTo(350, 6);
  });

  it('uses each half-owner domain classification for halfMaxRuralFamilies and warnings on mixed-classification split hexes', () => {
    const rules = createDefaultDemographicRules();
    const domCiv = makeDomain('d-civ', 'Civilized West', 'civilized'); // half cap = 700
    const domOut = makeDomain('d-out', 'Outlands East', 'outlands'); // half cap = 170

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    territories = assignTerritoryPieces(territories, domOut.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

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
      coord: { q: 0, r: 0 },
      resolution: 6,
      hexLayers: layers,
      domains: [domCiv, domOut],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules,
    });
    expect(insp.halves).not.toBeNull();
    expect(insp.halves!.negative.halfMaxRuralFamilies).toBe(700);
    expect(insp.halves!.negative.exceedsHalfCap).toBe(false);
    expect(insp.halves!.positive.halfMaxRuralFamilies).toBe(170);
    expect(insp.halves!.positive.exceedsHalfCap).toBe(true);

    const summaries = computeDomainDemographics(
      [domCiv, domOut],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      rules,
    );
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

  it('samples inherited 1-mi cells inside a 6-mi halfOverrides hex using exact half-plane density (areaScale * 2)', () => {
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
            secularSerfdom: { full_serf: 720, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
          },
          positive: {
            ...createDefaultRuralProfile(180), // East half: 180 fam => 180 / 18 = 10 fam per 1-mi hex
            secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 180 },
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
});
