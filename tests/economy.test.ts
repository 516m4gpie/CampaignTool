import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  type HexRecord,
  type TerrainType,
} from '../src/campaign/hexData';
import type { GeoFeatureRecord, SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
  type AxialCoord,
} from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  assignTerritoryPieces,
  type DomainClassification,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
  type DemographicRulesConfig,
} from '../src/simulation/demographics';
import {
  STRONGHOLD_MAINTENANCE_RATE_MONTHLY,
  computeChurchSerfEquivalent,
  computeDomainEconomies,
  computeSerfFreeholderEquivalence,
  createDefaultDomainFiscalSettings,
  createDefaultHexLandValueData,
  evaluateHexLandValue,
  evaluateHexOverlayEconomyFast,
  getTerrainLandValueDice,
  inferOreGradeFromFeatures,
  rollHexLandValue,
  type DomainFiscalSettings,
  type HexLandValueData,
} from '../src/simulation/economy';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;

function makeDomain(
  id: string,
  name: string,
  fiscalOverrides: Partial<DomainFiscalSettings> = {},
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
    fiscal: {
      ...createDefaultDomainFiscalSettings(),
      ...fiscalOverrides,
    },
    tags: [],
    notes: '',
  };
}

function makeHex(q: number, r: number, overrides: Partial<HexRecord> = {}): HexRecord {
  return {
    ...createDefaultHexRecord({ q, r }),
    ...overrides,
  };
}

function makeLV(overrides: Partial<HexLandValueData> = {}): HexLandValueData {
  return {
    ...createDefaultHexLandValueData(),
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

function makeFeature(
  id: string,
  coord: AxialCoord,
  subtypeId: string,
  extra: Partial<GeoFeatureRecord> = {},
  resolution: 6 | 3 | 1 = 6,
): GeoFeatureRecord {
  const cfg = gridConfigForResolution(BASE_GRID, resolution);
  const pt = hexToImagePoint(coord, cfg, CALIBRATION);
  const category = subtypeId.startsWith('dangerous:')
    ? 'dangerous'
    : subtypeId.startsWith('valuable:')
      ? 'valuable'
      : 'custom';
  return {
    id,
    name: id,
    category,
    subtypeId,
    subtypeLabel: subtypeId,
    x: pt.x,
    y: pt.y,
    customColor: null,
    tags: [],
    notes: '',
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// 1. Land Value Rules (RULES.md §3.2)
// ---------------------------------------------------------------------------

describe('Hex Land Value Rules (RULES.md §3.2)', () => {
  it('maps every terrain category and river override to the exact C1028 dice table', () => {
    const dice3d3: TerrainType[] = [
      'farmland',
      'plains',
      'forest',
      'dense_forest',
      'scrubland',
    ];
    for (const terrain of dice3d3) {
      const spec = getTerrainLandValueDice(terrain, false);
      expect(spec).toEqual({
        count: 3,
        sides: 3,
        bonus: 0,
        label: '3d3',
        min: 3,
        max: 9,
        expected: 6,
        isRiverOverride: false,
      });
    }

    const dice2d4: TerrainType[] = ['hills', 'jungle', 'marsh'];
    for (const terrain of dice2d4) {
      const spec = getTerrainLandValueDice(terrain, false);
      expect(spec).toEqual({
        count: 2,
        sides: 4,
        bonus: 0,
        label: '2d4',
        min: 2,
        max: 8,
        expected: 5,
        isRiverOverride: false,
      });
    }

    const dice2d3: TerrainType[] = ['wasteland', 'desert', 'mountains', 'tundra'];
    for (const terrain of dice2d3) {
      const spec = getTerrainLandValueDice(terrain, false);
      expect(spec).toEqual({
        count: 2,
        sides: 3,
        bonus: 0,
        label: '2d3',
        min: 2,
        max: 6,
        expected: 4,
        isRiverOverride: false,
      });
    }

    // Water always yields null even if hasRiver or civilized is set
    expect(getTerrainLandValueDice('water', false)).toBeNull();
    expect(getTerrainLandValueDice('water', true, true)).toBeNull();

    // River overrides any non-water terrain (including null terrain and mountains) to 2d3+3
    const riverTerrains: Array<TerrainType | null> = [
      null,
      'farmland',
      'hills',
      'mountains',
      'desert',
    ];
    for (const terrain of riverTerrains) {
      expect(getTerrainLandValueDice(terrain, true)).toEqual({
        count: 2,
        sides: 3,
        bonus: 3,
        label: '2d3+3',
        min: 5,
        max: 9,
        expected: 7,
        isRiverOverride: true,
      });
    }

    // Unset terrain: civilized -> 3d3, non-civilized without river -> null
    expect(getTerrainLandValueDice(null, false, true)?.label).toBe('3d3');
    expect(getTerrainLandValueDice(null, false, false)).toBeNull();
  });

  it('produces deterministic seeded rolls within [min, max] and varies across seeds/coords', () => {
    const r1 = rollHexLandValue({
      terrain: 'plains',
      hasRiver: false,
      coord: { q: 3, r: -2 },
      resolution: 6,
      seed: 'campaign-c1028',
    });
    const r2 = rollHexLandValue({
      terrain: 'plains',
      hasRiver: false,
      coord: { q: 3, r: -2 },
      resolution: 6,
      seed: 'campaign-c1028',
    });
    expect(r1).not.toBeNull();
    expect(r1).toEqual(r2);
    expect(r1!.rolledFormula).toBe('3d3');
    expect(r1!.diceRolls).toHaveLength(3);
    expect(r1!.baseRoll).toBeGreaterThanOrEqual(3);
    expect(r1!.baseRoll).toBeLessThanOrEqual(9);

    // Check river 2d3+3 range and variation across 30 seeds
    const riverResults = new Set<number>();
    for (let s = 0; s < 30; s++) {
      const roll = rollHexLandValue({
        terrain: 'desert',
        hasRiver: true,
        coord: { q: 0, r: 0 },
        resolution: 6,
        seed: s,
      });
      expect(roll).not.toBeNull();
      expect(roll!.rolledFormula).toBe('2d3+3');
      expect(roll!.baseRoll).toBeGreaterThanOrEqual(5);
      expect(roll!.baseRoll).toBeLessThanOrEqual(9);
      expect(roll!.diceRolls.every((d) => d >= 1 && d <= 3)).toBe(true);
      riverResults.add(roll!.baseRoll);
    }
    expect(riverResults.size).toBeGreaterThan(1);

    // Water and unset return null
    expect(
      rollHexLandValue({
        terrain: 'water',
        hasRiver: true,
        coord: { q: 0, r: 0 },
        resolution: 6,
        seed: 1,
      }),
    ).toBeNull();
    expect(
      rollHexLandValue({
        terrain: null,
        hasRiver: false,
        civilized: false,
        coord: { q: 0, r: 0 },
        resolution: 6,
        seed: 1,
      }),
    ).toBeNull();
  });

  it('stacks dangerous:wasteland features (-1 per feature, min 3) without raising a base 2 roll', () => {
    const coord = { q: 1, r: 1 };
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey(coord)] = makeHex(1, 1, {
      terrain: 'plains',
      landValue: makeLV({ baseRoll: 5 }),
    });

    const w1 = makeFeature('w1', coord, 'dangerous:wasteland');
    const w2 = makeFeature('w2', coord, 'dangerous:wasteland');
    const w3 = makeFeature('w3', coord, 'dangerous:wasteland');
    const w4 = makeFeature('w4', coord, 'dangerous:wasteland');

    const oneWasteland = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [w1],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(oneWasteland.wastelandCount).toBe(1);
    expect(oneWasteland.wastelandPenalty).toBe(-1);
    expect(oneWasteland.effectiveLV).toBe(4);

    // 4 wastelands on base 5 -> floored at 3 (penalty -2)
    const fourWastelands = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [w1, w2, w3, w4],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(fourWastelands.wastelandCount).toBe(4);
    expect(fourWastelands.wastelandPenalty).toBe(-2);
    expect(fourWastelands.effectiveLV).toBe(3);

    // Base 2 (mountains 2d3 min roll) + wasteland must NEVER raise LV to 3
    layers.hexes6mi[hexKey(coord)] = makeHex(1, 1, {
      terrain: 'mountains',
      landValue: makeLV({ baseRoll: 2 }),
    });
    const baseTwo = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [w1, w2],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(baseTwo.baseValue).toBe(2);
    expect(baseTwo.wastelandPenalty).toBe(0);
    expect(baseTwo.effectiveLV).toBe(2);
  });

  it('handles per-hex Ore mode (bta_mines vs jj_lv_bonus), auto-inference, and explicit grade override', () => {
    const coord = { q: 2, r: 0 };
    const ironOre = makeFeature('ore-iron', coord, 'valuable:ore', {
      name: 'Iron Ridge Vein',
      notes: 'Rich hematite deposit',
    });
    const goldOre = makeFeature('ore-gold', coord, 'valuable:ore', {
      name: 'Highland Seam',
      notes: 'Alluvial gold and quartz',
    });
    const gemTagOre = makeFeature('ore-gem', coord, 'valuable:ore', {
      name: 'Deep Quarry',
      tags: ['sapphire'],
    });

    expect(inferOreGradeFromFeatures([ironOre])).toBe('standard');
    expect(inferOreGradeFromFeatures([goldOre])).toBe('precious');
    expect(inferOreGradeFromFeatures([gemTagOre])).toBe('precious');

    // Mode 1: bta_mines leaves LV untouched
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'mountains',
      landValue: makeLV({ baseRoll: 3, oreMode: 'bta_mines' }),
    });
    const btaEval = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [goldOre],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(btaEval.oreFeatureCount).toBe(1);
    expect(btaEval.oreBonus).toBe(0);
    expect(btaEval.oreGrade).toBeNull();
    expect(btaEval.effectiveLV).toBe(3);

    // Mode 2: jj_lv_bonus + standard ore -> +1 (min 5): base 3 -> 5 (+2 bonus)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'mountains',
      landValue: makeLV({ baseRoll: 3, oreMode: 'jj_lv_bonus' }),
    });
    const stdFloorEval = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [ironOre],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(stdFloorEval.oreGrade).toBe('standard');
    expect(stdFloorEval.oreBonus).toBe(2);
    expect(stdFloorEval.effectiveLV).toBe(5);

    // Standard ore above floor: base 6 -> 7 (+1 bonus)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'plains',
      landValue: makeLV({ baseRoll: 6, oreMode: 'jj_lv_bonus' }),
    });
    const stdAboveEval = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [ironOre],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(stdAboveEval.oreBonus).toBe(1);
    expect(stdAboveEval.effectiveLV).toBe(7);

    // Precious ore auto-inferred: base 4 -> max(7, 4+2) = 7 (+3 bonus)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'mountains',
      landValue: makeLV({ baseRoll: 4, oreMode: 'jj_lv_bonus' }),
    });
    const preciousFloorEval = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [goldOre],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(preciousFloorEval.oreGrade).toBe('precious');
    expect(preciousFloorEval.oreBonus).toBe(3);
    expect(preciousFloorEval.effectiveLV).toBe(7);

    // Explicit jjOreGrade override ('precious' on an iron feature)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'hills',
      landValue: makeLV({ baseRoll: 7, oreMode: 'jj_lv_bonus', jjOreGrade: 'precious' }),
    });
    const overrideGradeEval = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [ironOre],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(overrideGradeEval.oreGrade).toBe('precious');
    expect(overrideGradeEval.oreBonus).toBe(2);
    expect(overrideGradeEval.effectiveLV).toBe(9);
  });

  it('caps land improvement at LV 9, respects non-destructive GM override (water & >9), and inherits across resolutions', () => {
    const coord = { q: 0, r: 0 };
    const layers = createEmptyMultiscaleLayers();

    // Base 7 + improvement 3 -> capped at 9 (applied +2)
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      terrain: 'farmland',
      landValue: makeLV({ baseRoll: 7, improvementBonus: 3 }),
    });
    const capped = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(capped.improvementBonusRequested).toBe(3);
    expect(capped.improvementBonusApplied).toBe(2);
    expect(capped.computedLV).toBe(9);
    expect(capped.effectiveLV).toBe(9);

    // GM override > 9 preserves computedLV non-destructively
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      terrain: 'farmland',
      landValue: makeLV({ baseRoll: 7, improvementBonus: 3, landValueOverride: 11 }),
    });
    const overNine = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(overNine.computedLV).toBe(9);
    expect(overNine.effectiveLV).toBe(11);
    expect(overNine.isOverridden).toBe(true);

    // Inheritance from 6-mi to 3-mi child hex
    const inherited3 = evaluateHexLandValue({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(inherited3.isInherited).toBe(true);
    expect(inherited3.effectiveLV).toBe(11);

    // Water hex defaults to 0 but honors explicit GM override
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      terrain: 'water',
      landValue: makeLV({ landValueOverride: 4 }),
    });
    const waterOverride = evaluateHexLandValue({
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(waterOverride.computedLV).toBe(0);
    expect(waterOverride.effectiveLV).toBe(4);
    expect(waterOverride.isOverridden).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. Serf vs. Freeholder Equivalence & Zero-Family Guard (RULES.md §3.7)
// ---------------------------------------------------------------------------

describe('Serf vs. Freeholder Equivalence & Zero-Family Safety', () => {
  it('conserves serfEquivalent + freeholderEquivalent === ruralFamilies across all 4 categories + church', () => {
    const eq1 = computeSerfFreeholderEquivalence(
      {
        full_serf: 400,
        two_thirds_serf: 150,
        one_third_serf: 90,
        freeholder: 260,
      },
      100,
    );
    // serfEq = 400 + 100 + 30 = 530; freeEq = 50 + 60 + 260 + 100 = 470
    expect(eq1.secularFamilies).toBe(900);
    expect(eq1.churchFamilies).toBe(100);
    expect(eq1.ruralFamilies).toBe(1000);
    expect(eq1.serfEquivalent).toBe(530);
    expect(eq1.freeholderEquivalent).toBe(470);
    expect(eq1.serfEquivalent + eq1.freeholderEquivalent).toBe(eq1.ruralFamilies);

    // Non-divisible-by-3 counts still satisfy exact conservation
    const eq2 = computeSerfFreeholderEquivalence(
      {
        full_serf: 17,
        two_thirds_serf: 11,
        one_third_serf: 7,
        freeholder: 5,
      },
      13,
    );
    expect(eq2.ruralFamilies).toBe(53);
    expect(eq2.serfEquivalent).toBeCloseTo(17 + 22 / 3 + 7 / 3, 10);
    expect(eq2.serfEquivalent + eq2.freeholderEquivalent).toBe(eq2.ruralFamilies);

    // Church serf equivalent uses church's own 4-category serfdom
    const churchEq = computeChurchSerfEquivalent({
      full_serf: 60,
      two_thirds_serf: 30,
      one_third_serf: 15,
      freeholder: 45,
    });
    expect(churchEq.churchFamilies).toBe(150);
    expect(churchEq.churchSerfEquivalent).toBe(85);
    expect(churchEq.churchFreeholderEquivalent).toBe(65);
    expect(churchEq.churchSerfEquivalent + churchEq.churchFreeholderEquivalent).toBe(150);
  });

  it('handles zero-family domains cleanly without NaN and with weightedAverageLV: null', () => {
    const domain = makeDomain('dom-empty', 'Empty Barony');
    const ledgers = computeDomainEconomies({
      domains: [domain],
      territories: [],
      settlements: [],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    });

    const ledger = ledgers.get('dom-empty')!;
    expect(ledger).toBeDefined();
    expect(ledger.ruralFamilies).toBe(0);
    expect(ledger.serfEquivalent).toBe(0);
    expect(ledger.freeholderEquivalent).toBe(0);
    expect(ledger.urbanFamilies).toBe(0);
    expect(ledger.totalFamilies).toBe(0);
    expect(ledger.weightedAverageLV).toBeNull();
    expect(ledger.totalRevenueGp).toBe(0);
    expect(ledger.totalExpensesGp).toBe(0);
    expect(ledger.netMonthlyIncomeGp).toBe(0);
    expect(ledger.incomeForXpPurposesGp).toBe(0);
    expect(ledger.ecclesiasticalEstates.estimatedLandlordRevenueGp).toBe(0);
    expect(Number.isNaN(ledger.netMonthlyIncomeGp)).toBe(false);
    expect(Number.isNaN(ledger.incomeForXpPurposesGp)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 3. GM Spreadsheet Golden Vector (domain calculations simplified example.xlsx)
// ---------------------------------------------------------------------------

describe('GM Spreadsheet Golden Vector (domain calculations simplified example.xlsx)', () => {
  it('reproduces every single revenue, expense, net, and XP income figure to the exact gp', () => {
    const domain = makeDomain('dom-gm', 'Principality of SP', {
      ruralTaxRateGp: 1,
      defaultUrbanTaxRateGp: 1,
      liturgyRateGp: 1,
      titheRateGp: 1,
      upkeepRateGp: 1,
      garrisonRateGp: 2,
      strongholdValueGp: 0,
      manualTributeReceivedGp: 15025,
      manualTributePaidGp: 15745,
      manualMiningRevenueGp: 4300, // 150*14 + 220*10
    });

    const layers = createEmptyMultiscaleLayers();
    let territories: DomainTerritoryPiece[] = [];

    // 14 civilized 6-mi hexes, all LV = 7 (via landValueOverride: 7), 10% church land share
    // 13 hexes × 870 rural fam (87 church, 783 secular: 400 full + 90 2/3 + 60 1/3 + 233 free -> 480 serf-eq each)
    //  1 hex  × 854 rural fam (85 church, 769 secular: 500 full + 60 2/3 + 60 1/3 + 149 free -> 560 serf-eq)
    // Totals: 12,164 rural fam, 1,216 church fam, 6,800 serf-eq, 5,364 freeholder-eq, 370 miners (150 + 220)
    const hexCoords: AxialCoord[] = Array.from({ length: 14 }, (_, i) => ({ q: i, r: 0 }));

    hexCoords.forEach((coord, idx) => {
      const isLast = idx === 13;
      const ruralFamilies = isLast ? 854 : 870;
      const churchFamilies = isLast ? 85 : 87;
      const secularSerfdom = isLast
        ? { full_serf: 500, two_thirds_serf: 60, one_third_serf: 60, freeholder: 149 }
        : { full_serf: 400, two_thirds_serf: 90, one_third_serf: 60, freeholder: 233 };
      const minerFamilies = idx === 0 ? 150 : idx === 1 ? 220 : 0;

      const demo = createDefaultHexDemographics(ruralFamilies);
      demo.whole = {
        ...createDefaultRuralProfile(ruralFamilies),
        ruralFamilies,
        churchMode: 'percent',
        churchSharePct: 10,
        churchFamilies,
        secularSerfdom,
        churchSerfdom: {
          full_serf: churchFamilies,
          two_thirds_serf: 0,
          one_third_serf: 0,
          freeholder: 0,
        },
      };
      demo.minerFamilies = minerFamilies;

      layers.hexes6mi[hexKey(coord)] = makeHex(coord.q, coord.r, {
        civilized: true,
        terrain: 'farmland',
        demographics: demo,
        landValue: makeLV({ landValueOverride: 7 }),
      });

      territories = assignTerritoryPieces(territories, domain.id, [
        { resolution: 6, coord, part: { kind: 'full' } },
      ]);
    });

    const cfg6 = gridConfigForResolution(BASE_GRID, 6);
    const ptAt = (q: number) => hexToImagePoint({ q, r: 0 }, cfg6, CALIBRATION);

    const settlements: SettlementRecord[] = [
      makeSettlement('stl-sp', ptAt(0).x, ptAt(0).y, 2600, {
        name: 'SP',
        settlementType: 'city',
        marketClassOverride: 'II',
        selfPaidLiturgies: true,
        customUrbanTaxRateGp: 1,
        monopolyRatePerFamilyGp: 0.81,
      }),
      makeSettlement('stl-brod', ptAt(1).x, ptAt(1).y, 250, {
        name: 'Brod',
        settlementType: 'large_village',
        selfPaidLiturgies: false,
        monopolyRatePerFamilyGp: 0.81,
      }),
      makeSettlement('stl-v1', ptAt(2).x, ptAt(2).y, 150, {
        name: 'Village 1',
        settlementType: 'village',
        selfPaidLiturgies: false,
        monopolyRatePerFamilyGp: 0.81,
      }),
      makeSettlement('stl-v2', ptAt(3).x, ptAt(3).y, 100, {
        name: 'Village 2',
        settlementType: 'village',
        selfPaidLiturgies: false,
        monopolyRatePerFamilyGp: 0.81,
      }),
      makeSettlement('stl-v3', ptAt(4).x, ptAt(4).y, 100, {
        name: 'Village 3',
        settlementType: 'village',
        selfPaidLiturgies: false,
        monopolyRatePerFamilyGp: 0.81,
      }),
      makeSettlement('stl-v4', ptAt(5).x, ptAt(5).y, 100, {
        name: 'Village 4',
        settlementType: 'village',
        selfPaidLiturgies: false,
        monopolyRatePerFamilyGp: 0.81,
      }),
      makeSettlement('stl-hamlet', ptAt(6).x, ptAt(6).y, 33, {
        name: 'Stronghold Hamlet',
        settlementType: 'hamlet',
        isFortified: true,
        selfPaidLiturgies: true,
        monopolyRatePerFamilyGp: 0.81,
      }),
    ];

    const ledgers = computeDomainEconomies({
      domains: [domain],
      territories,
      settlements,
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    });

    const ledger = ledgers.get(domain.id)!;
    expect(ledger).toBeDefined();

    // Family bases
    expect(ledger.ruralFamilies).toBe(12164);
    expect(ledger.serfEquivalent).toBe(6800);
    expect(ledger.freeholderEquivalent).toBe(5364);
    expect(ledger.churchRuralFamilies).toBe(1216);
    expect(ledger.urbanFamilies).toBe(3333);
    expect(ledger.domainPaidLiturgyUrbanFamilies).toBe(700);
    expect(ledger.minerFamilies).toBe(370);
    expect(ledger.totalFamilies).toBe(15867);
    expect(ledger.weightedAverageLV).toBeCloseTo(7, 10);

    // Secular Revenues
    expect(ledger.ruralLandRevenueGp).toBeCloseTo(47600, 6);
    expect(ledger.manualMiningRevenueGp).toBe(4300);
    expect(ledger.landRevenueGp).toBeCloseTo(51900, 6);
    expect(ledger.serviceRevenueGp).toBeCloseTo(40532, 6);
    expect(ledger.taxRevenueGp).toBeCloseTo(15497, 6);
    expect(ledger.tradeRevenueGp).toBeCloseTo(6025, 6);
    expect(ledger.monopolyRevenueGp).toBeCloseTo(2699.73, 2);
    expect(ledger.tributeReceivedGp).toBe(15025);
    expect(ledger.totalRevenueGp).toBeCloseTo(131678.73, 2);

    // Secular Expenses
    expect(ledger.garrisonExpenseGp).toBeCloseTo(31734, 6);
    expect(ledger.liturgyExpenseGp).toBeCloseTo(7870, 6);
    expect(ledger.titheExpenseGp).toBeCloseTo(10503, 6);
    expect(ledger.upkeepExpenseGp).toBeCloseTo(10503, 6);
    expect(ledger.tributePaidGp).toBe(15745);
    expect(ledger.totalExpensesGp).toBeCloseTo(76355, 6);
    expect(ledger.totalExpensesExcludingGarrisonGp).toBeCloseTo(44621, 6);

    // Net & XP Income
    expect(ledger.netMonthlyIncomeGp).toBeCloseTo(55323.73, 2);
    expect(ledger.freeholderXpAdjustmentGp).toBeCloseTo(42912, 6);
    expect(ledger.incomeForXpPurposesGp).toBeCloseTo(98235.73, 2);

    // Ecclesiastical estates side-readout is kept strictly separate from secular treasury
    expect(ledger.ecclesiasticalEstates.churchFamilies).toBe(1216);
    expect(ledger.ecclesiasticalEstates.churchSerfEquivalent).toBe(1216);
    expect(ledger.ecclesiasticalEstates.estimatedLandlordRevenueGp).toBeCloseTo(
      1216 * (7 + 4),
      6,
    );
  });
});

// ---------------------------------------------------------------------------
// 4. Ecclesiastical Side-Readout, Free Cities, Stronghold Maintenance & Custom Urban Tax
// ---------------------------------------------------------------------------

describe('Ecclesiastical Side-Readout, Free Cities, Stronghold Maintenance & Urban Overrides', () => {
  it('computes church landlord revenue from churchSerfdom without inflating secular treasury', () => {
    const domain = makeDomain('dom-eccl', 'County of Vale', {
      ruralTaxRateGp: 2,
    });
    const layers = createEmptyMultiscaleLayers();
    const coord = { q: 0, r: 0 };

    // 1000 rural families: 400 church (300 full_serf + 60 two_thirds_serf + 40 freeholder -> 340 churchSerfEq)
    // and 600 secular (all full_serf -> 600 serfEq)
    const demo = createDefaultHexDemographics(1000);
    demo.whole = {
      ...createDefaultRuralProfile(1000),
      ruralFamilies: 1000,
      churchMode: 'families',
      churchFamilies: 400,
      churchSharePct: 40,
      secularSerfdom: { full_serf: 600, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      churchSerfdom: { full_serf: 300, two_thirds_serf: 60, one_third_serf: 0, freeholder: 40 },
    };
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: demo,
      landValue: makeLV({ landValueOverride: 6 }),
    });

    const territories = assignTerritoryPieces([], domain.id, [
      { resolution: 6, coord, part: { kind: 'full' } },
    ]);

    const ledger = computeDomainEconomies({
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    }).get(domain.id)!;

    // Secular treasury receives land/service ONLY from the 600 secular serfs, tax from all 1000 rural
    expect(ledger.serfEquivalent).toBe(600);
    expect(ledger.freeholderEquivalent).toBe(400);
    expect(ledger.ruralLandRevenueGp).toBe(600 * 6);
    expect(ledger.ruralServiceRevenueGp).toBe(600 * 4);
    expect(ledger.ruralTaxRevenueGp).toBe(1000 * 2);
    expect(ledger.totalRevenueGp).toBe(600 * 6 + 600 * 4 + 1000 * 2);

    // Ecclesiastical side-readout = 340 church serf-eq * (6 + 4) = 3,400 gp/mo
    expect(ledger.ecclesiasticalEstates.churchFamilies).toBe(400);
    expect(ledger.ecclesiasticalEstates.churchSerfEquivalent).toBe(340);
    expect(ledger.ecclesiasticalEstates.churchFreeholderEquivalent).toBe(60);
    expect(ledger.ecclesiasticalEstates.estimatedLandlordRevenueGp).toBe(3400);
  });

  it('excludes Free Cities from secular treasury, applies 0.5% stronghold maintenance, custom urban tax, and non-stacking racial trade bonus', () => {
    const domain = makeDomain('dom-urban', 'Duchy of Northmark', {
      defaultUrbanTaxRateGp: 2,
      strongholdValueGp: 100000, // 0.5% = 500 gp/mo
    });

    const coord = { q: 0, r: 0 };
    const territories = assignTerritoryPieces([], domain.id, [
      { resolution: 6, coord, part: { kind: 'full' } },
    ]);
    const center = hexToImagePoint(coord, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);

    // 1) Included settlement: Elven-majority AND >=5% non-human (both qualify -> NON-STACKING +0.5 gp, NEVER +1.0!)
    //    Also has customUrbanTaxRateGp = 3 overriding domain default 2
    const includedCity = makeSettlement('stl-elven-port', center.x, center.y, 1000, {
      name: 'Silvanport',
      settlementType: 'large_town', // Class IV -> base trade 1.5 gp
      customUrbanTaxRateGp: 3,
      raceComposition: { humans: 20, elves: 70, dwarves: 10, halflings: 0 },
    });

    // 2) Free City: must be excluded from secular lord's totals and placed in excludedFreeCities
    const freeCity = makeSettlement('stl-free-city', center.x + 2, center.y + 2, 2000, {
      name: 'Free City of Oakhaven',
      settlementType: 'small_city',
      isFreeCity: true,
    });

    const rules: DemographicRulesConfig = {
      ...createDefaultDemographicRules(),
      racialTradeBonusGp: 0.5,
      nonHumanDiversityCutoffPct: 5,
    };

    const ledger = computeDomainEconomies({
      domains: [domain],
      territories,
      settlements: [includedCity, freeCity],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: rules,
    }).get(domain.id)!;

    // Free City exclusion check
    expect(ledger.includedSettlements).toHaveLength(1);
    expect(ledger.excludedFreeCities).toHaveLength(1);
    expect(ledger.excludedFreeCities[0]!.settlementId).toBe('stl-free-city');
    expect(ledger.excludedFreeCities[0]!.isFreeCity).toBe(true);
    expect(ledger.excludedFreeCities[0]!.grossRevenueGp).toBeGreaterThan(0);
    expect(ledger.urbanFamilies).toBe(1000); // Free city's 2000 NOT included

    // Custom urban tax check (3 gp instead of 2 gp)
    expect(ledger.includedSettlements[0]!.isCustomUrbanTaxRate).toBe(true);
    expect(ledger.includedSettlements[0]!.effectiveUrbanTaxRateGp).toBe(3);
    expect(ledger.urbanTaxRevenueGp).toBe(3000);

    // Non-stacking racial trade bonus check: 1.5 base + 0.5 racial = 2.0 (NEVER 2.5!)
    expect(ledger.includedSettlements[0]!.baseTradeRateGp).toBe(1.5);
    expect(ledger.includedSettlements[0]!.racialTradeBonusGp).toBe(0.5);
    expect(ledger.includedSettlements[0]!.effectiveTradeRateGp).toBe(2.0);
    expect(ledger.tradeRevenueGp).toBe(2000);

    // Stronghold maintenance check: 100,000 * 0.005 = 500 gp/mo added to upkeep
    expect(STRONGHOLD_MAINTENANCE_RATE_MONTHLY).toBe(0.005);
    expect(ledger.strongholdMaintenanceGp).toBe(500);
    expect(ledger.familyUpkeepExpenseGp).toBe(1000);
    expect(ledger.upkeepExpenseGp).toBe(1500);
  });
});

// ---------------------------------------------------------------------------
// 5. Multiscale Conservation (6m / 3m / 1m + Half-Hexes) & Fast Overlay
// ---------------------------------------------------------------------------

describe('Multiscale Conservation & Fast Economy Overlay', () => {
  it('conserves rural revenue exactly on uncustomized 50/50 split half-hexes between two domains', () => {
    const domA = makeDomain('dom-a', 'Barony A', { ruralTaxRateGp: 2 });
    const domB = makeDomain('dom-b', 'Barony B', { ruralTaxRateGp: 2 });
    const coord = { q: 0, r: 0 };

    const demo = createDefaultHexDemographics(1000);
    demo.whole = {
      ...createDefaultRuralProfile(1000),
      ruralFamilies: 1000,
      churchMode: 'families',
      churchFamilies: 100,
      churchSharePct: 10,
      secularSerfdom: { full_serf: 600, two_thirds_serf: 150, one_third_serf: 90, freeholder: 60 },
      churchSerfdom: { full_serf: 100, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
    };

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: demo,
      landValue: makeLV({ landValueOverride: 8 }),
    });

    const rules = createDefaultDemographicRules();

    // Baseline: Domain A owns whole hex
    const wholeTerritories = assignTerritoryPieces([], domA.id, [
      { resolution: 6, coord, part: { kind: 'full' } },
    ]);
    const wholeLedger = computeDomainEconomies({
      domains: [domA],
      territories: wholeTerritories,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: rules,
    }).get(domA.id)!;

    // Split 50/50 along vertical axis between Domain A and Domain B
    let splitTerritories = assignTerritoryPieces([], domA.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    splitTerritories = assignTerritoryPieces(splitTerritories, domB.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const splitLedgers = computeDomainEconomies({
      domains: [domA, domB],
      territories: splitTerritories,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: rules,
    });
    const ledA = splitLedgers.get(domA.id)!;
    const ledB = splitLedgers.get(domB.id)!;

    expect(ledA.ruralFamilies).toBeCloseTo(500, 6);
    expect(ledB.ruralFamilies).toBeCloseTo(500, 6);
    expect(ledA.ruralLandRevenueGp + ledB.ruralLandRevenueGp).toBeCloseTo(
      wholeLedger.ruralLandRevenueGp,
      6,
    );
    expect(ledA.totalRevenueGp + ledB.totalRevenueGp).toBeCloseTo(wholeLedger.totalRevenueGp, 6);
    expect(
      ledA.ecclesiasticalEstates.estimatedLandlordRevenueGp +
        ledB.ecclesiasticalEstates.estimatedLandlordRevenueGp,
    ).toBeCloseTo(wholeLedger.ecclesiasticalEstates.estimatedLandlordRevenueGp, 6);
  });

  it('attributes exact independent revenue to each half owner when halfOverrides is customized', () => {
    const domA = makeDomain('dom-a', 'West Barony', { ruralTaxRateGp: 2 });
    const domB = makeDomain('dom-b', 'East Barony', { ruralTaxRateGp: 1 });
    const coord = { q: 1, r: -1 };

    const demo = createDefaultHexDemographics(0);
    demo.halfOverrides = {
      axis: 'vertical',
      negative: {
        ...createDefaultRuralProfile(600),
        ruralFamilies: 600,
        secularSerfdom: { full_serf: 600, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      },
      positive: {
        ...createDefaultRuralProfile(300),
        ruralFamilies: 300,
        secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 300 },
      },
    };

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey(coord)] = makeHex(1, -1, {
      civilized: true,
      terrain: 'farmland',
      demographics: demo,
      landValue: makeLV({ landValueOverride: 6 }),
    });

    let territories = assignTerritoryPieces([], domA.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    territories = assignTerritoryPieces(territories, domB.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const ledgers = computeDomainEconomies({
      domains: [domA, domB],
      territories,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    });

    const ledA = ledgers.get(domA.id)!;
    const ledB = ledgers.get(domB.id)!;

    // West (Domain A): 600 full serfs @ LV 6, tax 2 -> land 3600, svc 2400, tax 1200
    expect(ledA.ruralFamilies).toBeCloseTo(600, 6);
    expect(ledA.serfEquivalent).toBeCloseTo(600, 6);
    expect(ledA.ruralLandRevenueGp).toBeCloseTo(3600, 6);
    expect(ledA.ruralServiceRevenueGp).toBeCloseTo(2400, 6);
    expect(ledA.ruralTaxRevenueGp).toBeCloseTo(1200, 6);

    // East (Domain B): 300 freeholders @ LV 6, tax 1 -> land 0, svc 0, tax 300
    expect(ledB.ruralFamilies).toBeCloseTo(300, 6);
    expect(ledB.serfEquivalent).toBeCloseTo(0, 6);
    expect(ledB.freeholderEquivalent).toBeCloseTo(300, 6);
    expect(ledB.ruralLandRevenueGp).toBeCloseTo(0, 6);
    expect(ledB.ruralServiceRevenueGp).toBeCloseTo(0, 6);
    expect(ledB.ruralTaxRevenueGp).toBeCloseTo(300, 6);

    // Fast overlay returns valid whole + halfSplit matching exact per-half rural revenue
    const overlay = evaluateHexOverlayEconomyFast(
      coord,
      6,
      layers,
      [domA, domB],
      territories,
      [],
      BASE_GRID,
      CALIBRATION,
      createDefaultDemographicRules(),
    );
    expect(overlay).not.toBeNull();
    expect(overlay!.whole.effectiveLV).toBe(6);
    expect(overlay!.whole.ruralFamilies).toBe(900);
    expect(overlay!.halfSplit).toBeDefined();
    expect(overlay!.halfSplit!.axis).toBe('vertical');
    expect(overlay!.halfSplit!.negative.ruralFamilies).toBe(600);
    expect(overlay!.halfSplit!.negative.ruralRevenueGp).toBeCloseTo(600 * (6 + 4) + 600 * 2, 6);
    expect(overlay!.halfSplit!.positive.ruralFamilies).toBe(300);
    expect(overlay!.halfSplit!.positive.ruralRevenueGp).toBeCloseTo(0 + 300 * 1, 6);
    expect(overlay!.whole.ruralRevenueGp).toBeCloseTo(
      overlay!.halfSplit!.negative.ruralRevenueGp + overlay!.halfSplit!.positive.ruralRevenueGp,
      6,
    );
  });

  it('conserves rural land revenue, serf-equivalent, and church revenue across 3-mi and 1-mi enclaves carved out of a 6-mi domain', () => {
    const domHost = makeDomain('dom-host', 'Host Duchy');
    const domEnclave3 = makeDomain('dom-enc3', '3-mi Priory');
    const domEnclave1 = makeDomain('dom-enc1', '1-mi Estate');

    const demo = createDefaultHexDemographics(1200);
    demo.whole = {
      ...createDefaultRuralProfile(1200),
      ruralFamilies: 1200,
      churchMode: 'families',
      churchFamilies: 240,
      churchSharePct: 20,
      secularSerfdom: { full_serf: 720, two_thirds_serf: 120, one_third_serf: 60, freeholder: 60 },
      churchSerfdom: { full_serf: 180, two_thirds_serf: 60, one_third_serf: 0, freeholder: 0 },
    };

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      hasRiver: true,
      demographics: demo,
      landValue: makeLV({ baseRoll: 7 }),
    });

    const rules = createDefaultDemographicRules();

    // Baseline: Host owns full 6-mi hex (0,0)
    const baseTerr = assignTerritoryPieces([], domHost.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    const baseLedger = computeDomainEconomies({
      domains: [domHost],
      territories: baseTerr,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: rules,
    }).get(domHost.id)!;

    // Carve a 3-mi enclave at (0,0) AND a nested 1-mi enclave at (0,0) inside the 6-mi hex
    let carvedTerr = assignTerritoryPieces(baseTerr, domEnclave3.id, [
      { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    carvedTerr = assignTerritoryPieces(carvedTerr, domEnclave1.id, [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const carvedLedgers = computeDomainEconomies({
      domains: [domHost, domEnclave3, domEnclave1],
      territories: carvedTerr,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: rules,
    });

    const host = carvedLedgers.get(domHost.id)!;
    const enc3 = carvedLedgers.get(domEnclave3.id)!;
    const enc1 = carvedLedgers.get(domEnclave1.id)!;

    // Every enclave must have strictly positive shares and sum to exact original whole
    expect(enc3.ruralLandRevenueGp).toBeGreaterThan(0);
    expect(enc1.ruralLandRevenueGp).toBeGreaterThan(0);
    expect(host.ruralLandRevenueGp).toBeLessThan(baseLedger.ruralLandRevenueGp);

    expect(host.ruralFamilies + enc3.ruralFamilies + enc1.ruralFamilies).toBeCloseTo(
      baseLedger.ruralFamilies,
      5,
    );
    expect(host.serfEquivalent + enc3.serfEquivalent + enc1.serfEquivalent).toBeCloseTo(
      baseLedger.serfEquivalent,
      5,
    );
    expect(host.ruralLandRevenueGp + enc3.ruralLandRevenueGp + enc1.ruralLandRevenueGp).toBeCloseTo(
      baseLedger.ruralLandRevenueGp,
      5,
    );
    expect(
      host.ecclesiasticalEstates.estimatedLandlordRevenueGp +
        enc3.ecclesiasticalEstates.estimatedLandlordRevenueGp +
        enc1.ecclesiasticalEstates.estimatedLandlordRevenueGp,
    ).toBeCloseTo(baseLedger.ecclesiasticalEstates.estimatedLandlordRevenueGp, 5);

    // Fast overlay returns null on completely unedited hex and inherited sample on 3-mi/1-mi hex
    const emptyOverlay = evaluateHexOverlayEconomyFast(
      { q: 9, r: 9 },
      6,
      layers,
      [domHost],
      carvedTerr,
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(emptyOverlay).toBeNull();

    const inherited3Overlay = evaluateHexOverlayEconomyFast(
      { q: 0, r: 0 },
      3,
      layers,
      [domHost, domEnclave3, domEnclave1],
      carvedTerr,
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(inherited3Overlay).not.toBeNull();
    expect(inherited3Overlay!.whole.effectiveLV).toBe(7);
    expect(inherited3Overlay!.whole.ruralFamilies).toBeCloseTo(300, 6); // 1200 * (3/6)^2
    expect(inherited3Overlay!.whole.ruralRevenueGp).toBeGreaterThan(0);
  });

  it('applies finer 3-mi/1-mi landValue overrides without finer demographics in computeDomainEconomies while conserving rural families', () => {
    const dom = makeDomain('dom-fine-lv', 'Valley Barony', { ruralTaxRateGp: 2 });
    const layers = createEmptyMultiscaleLayers();

    // 6-mi hex (0,0) has 1,000 full serfs and LV = 6
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(1000),
      landValue: makeLV({ landValueOverride: 6 }),
    });

    // Centered 3-mi hex (0,0) covers exact 1/4 of 6-mi (0,0) and overrides ONLY landValue -> LV 9 (no demographics override)
    layers.hexes3mi[hexKey({ q: 0, r: 0 })] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      landValue: makeLV({ landValueOverride: 9 }),
    });

    const terr = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const rules = createDefaultDemographicRules();
    const ledger = computeDomainEconomies({
      domains: [dom],
      territories: terr,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: rules,
    }).get(dom.id)!;

    // Exact family conservation: still 1,000 rural families & 1,000 serf-eq
    expect(ledger.ruralFamilies).toBeCloseTo(1000, 5);
    expect(ledger.serfEquivalent).toBeCloseTo(1000, 5);
    // 250 serfs at LV 9 (2,250 gp) + 750 serfs at LV 6 (4,500 gp) = 6,750 gp
    expect(ledger.ruralLandRevenueGp).toBeCloseTo(250 * 9 + 750 * 6, 4);
    expect(ledger.weightedAverageLV).toBeCloseTo(6.75, 4);

    // Matches overlay sampler on the 3-mi cell
    const overlay3 = evaluateHexOverlayEconomyFast(
      { q: 0, r: 0 },
      3,
      layers,
      [dom],
      terr,
      [],
      BASE_GRID,
      CALIBRATION,
      rules,
    );
    expect(overlay3!.whole.effectiveLV).toBe(9);
  });

  it('treats <75 urban family hamlets as 0 gp urban revenue & expenses in the fiscal ledger (matching RULES.md §1 & settlement card) while respecting free city exclusion', () => {
    const dom = makeDomain('dom-hamlet', 'Border Barony', { defaultUrbanTaxRateGp: 2 });
    const coord = { q: 0, r: 0 };
    const terr = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord, part: { kind: 'full' } },
    ]);
    const center = hexToImagePoint(coord, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);

    const includedHamlet = makeSettlement('stl-ham-1', center.x, center.y, 40, {
      name: 'Millstead',
      settlementType: 'hamlet',
      isFortified: false,
      customUrbanTaxRateGp: 1,
      selfPaidLiturgies: false,
      monopolyRatePerFamilyGp: 0.5,
    });
    const freeHamlet = makeSettlement('stl-ham-2', center.x + 2, center.y, 50, {
      name: 'Charter Hamlet',
      settlementType: 'hamlet',
      isFortified: true,
      isFreeCity: true,
    });

    const ledger = computeDomainEconomies({
      domains: [dom],
      territories: terr,
      settlements: [includedHamlet, freeHamlet],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    }).get(dom.id)!;

    expect(ledger.includedSettlements).toHaveLength(1);
    expect(ledger.excludedFreeCities).toHaveLength(1);
    expect(ledger.urbanFamilies).toBe(40);
    expect(ledger.tradeRevenueGp).toBe(0);
    expect(ledger.urbanServiceRevenueGp).toBe(0);
    expect(ledger.urbanTaxRevenueGp).toBe(0);
    expect(ledger.monopolyRevenueGp).toBe(0);
    expect(ledger.liturgyExpenseGp).toBe(0);
    expect(ledger.garrisonExpenseGp).toBe(0);
    expect(ledger.titheExpenseGp).toBe(0);
    expect(ledger.upkeepExpenseGp).toBe(0);
    expect(ledger.totalRevenueGp).toBe(0);
    expect(ledger.totalExpensesGp).toBe(0);
    expect(ledger.netMonthlyIncomeGp).toBe(0);
  });

  it('rolls per-settlement strongholdValueGp into domain totals & 0.5% maintenance without double-counting, excludes Free Cities, and computes RR p. 338 benchmarks', () => {
    const domCiv = {
      ...makeDomain('dom-civ', 'Civilized Barony', { strongholdValueGp: 10000 }),
      classification: 'civilized' as const,
    };
    const domBorder = {
      ...makeDomain('dom-border', 'Border March', { strongholdValueGp: 0 }),
      classification: 'borderlands' as const,
    };
    const domOut = {
      ...makeDomain('dom-out', 'Outlands Keep', { strongholdValueGp: 15000 }),
      classification: 'outlands' as const,
    };

    const c0 = { q: 0, r: 0 };
    const c1 = { q: 1, r: 0 };
    const c2 = { q: 2, r: 0 };
    const pt0 = hexToImagePoint(c0, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);
    const pt1 = hexToImagePoint(c1, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);

    // Civilized owns 1.5 six-mile hexes -> RR p. 338 min = 30,000 × 1.5 = 45,000 gp
    // Borderlands owns 0.5 six-mile hex -> RR p. 338 min = 22,500 × 0.5 = 11,250 gp
    // Outlands owns 1.0 six-mile hex -> RR p. 338 min = 15,000 × 1.0 = 15,000 gp
    let territories = assignTerritoryPieces([], domCiv.id, [
      { resolution: 6, coord: c0, part: { kind: 'full' } },
      { resolution: 6, coord: c1, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    territories = assignTerritoryPieces(territories, domBorder.id, [
      { resolution: 6, coord: c1, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);
    territories = assignTerritoryPieces(territories, domOut.id, [
      { resolution: 6, coord: c2, part: { kind: 'full' } },
    ]);

    const keepTown = makeSettlement('stl-keep', pt0.x, pt0.y, 550, {
      name: 'Stonebridge',
      settlementType: 'small_town',
      isFortified: true,
      strongholdValueGp: 40000,
    });
    const freeWalledCity = makeSettlement('stl-free', pt0.x + 5, pt0.y, 1600, {
      name: 'Freehaven',
      settlementType: 'small_city',
      isFortified: true,
      isFreeCity: true,
      strongholdValueGp: 90000,
    });
    const borderTower = makeSettlement('stl-tower', pt1.x + 15, pt1.y, 85, {
      name: 'Watchford',
      settlementType: 'small_village',
      isFortified: true,
      strongholdValueGp: 8000,
    });

    const ledgers = computeDomainEconomies({
      domains: [domCiv, domBorder, domOut],
      territories,
      settlements: [keepTown, freeWalledCity, borderTower],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    });

    const civ = ledgers.get(domCiv.id)!;
    // 40,000 settlement + 10,000 rural extra = 50,000 total (Free City 90,000 excluded!)
    expect(civ.effectiveSixMileHexes).toBeCloseTo(1.5, 4);
    expect(civ.settlementStrongholdValueGp).toBe(40000);
    expect(civ.domainExtraStrongholdValueGp).toBe(10000);
    expect(civ.totalStrongholdValueGp).toBe(50000);
    expect(civ.minimumStrongholdValueGp).toBe(45000);
    expect(civ.strongholdBenchmarkDeltaGp).toBe(5000);
    expect(civ.strongholdMaintenanceGp).toBeCloseTo(250, 6); // 0.5% of 50,000
    expect(civ.includedSettlements.find((s) => s.settlementId === 'stl-keep')?.strongholdValueGp).toBe(40000);
    expect(civ.excludedFreeCities.find((s) => s.settlementId === 'stl-free')?.strongholdValueGp).toBe(90000);

    const border = ledgers.get(domBorder.id)!;
    expect(border.effectiveSixMileHexes).toBeCloseTo(0.5, 4);
    expect(border.settlementStrongholdValueGp).toBe(8000);
    expect(border.domainExtraStrongholdValueGp).toBe(0);
    expect(border.totalStrongholdValueGp).toBe(8000);
    expect(border.minimumStrongholdValueGp).toBe(11250);
    expect(border.strongholdBenchmarkDeltaGp).toBe(-3250);
    expect(border.strongholdMaintenanceGp).toBeCloseTo(40, 6); // 0.5% of 8,000

    const out = ledgers.get(domOut.id)!;
    expect(out.effectiveSixMileHexes).toBeCloseTo(1.0, 4);
    expect(out.settlementStrongholdValueGp).toBe(0);
    expect(out.domainExtraStrongholdValueGp).toBe(15000);
    expect(out.totalStrongholdValueGp).toBe(15000);
    expect(out.minimumStrongholdValueGp).toBe(15000);
    expect(out.strongholdBenchmarkDeltaGp).toBe(0);
    expect(out.strongholdMaintenanceGp).toBeCloseTo(75, 6); // 0.5% of 15,000
  });
});
