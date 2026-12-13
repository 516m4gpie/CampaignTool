import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey, type TerrainType } from '../src/campaign/hexData';
import { createHexFeatureIndex, getFeaturesInHex, type GeoFeatureRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
  type AxialCoord,
} from '../src/geometry/hexGrid';
import {
  computeCoarseHexesWithFineOverrides,
  findFineOverridesInHex,
  findIntersectingHexes,
  gridConfigForResolution,
} from '../src/geometry/multiscale';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  evaluateHexOverlayDemographicsFast,
  inspectHexDemographics,
} from '../src/simulation/demographics';
import {
  createDefaultHexLandValueData,
  evaluateHexLandValue,
  evaluateHexOverlayEconomyFast,
  getTerrainLandValueDice,
  inferOreGradeFromFeatures,
  rollHexLandValue,
  type HexLandValueData,
} from '../src/simulation/economy';
import { geometry, makeHex, serfdom } from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const RULES = createDefaultDemographicRules();

function makeLV(overrides: Partial<HexLandValueData> = {}): HexLandValueData {
  return { ...createDefaultHexLandValueData(), ...overrides };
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

function findStraddling3MiHex() {
  const candidates3 = findIntersectingHexes({ q: 0, r: 0 }, 6, 3, BASE_GRID, CALIBRATION);
  return candidates3.find((c3) => {
    const parents = findIntersectingHexes(c3.coord, 3, 6, BASE_GRID, CALIBRATION).map((p) => p.key);
    return parents.includes('0,0') && parents.includes('1,0') && parents.length === 2;
  })?.coord;
}

describe('land value', () => {
  it('indexes each scale once and agrees with a full scan for occupied and empty hexes', () => {
    const point = { q: 1, r: -1 };
    const ore = makeFeature('gold', point, 'valuable:ore', { tags: ['gold'] });
    const features = [ore, makeFeature('w', point, 'dangerous:wasteland')];
    let reads = 0;
    const tracked = features.map((f) => ({ ...f, get x() { reads++; return f.x; } }));
    const index = createHexFeatureIndex(tracked, BASE_GRID, CALIBRATION);
    const hexLayers = createEmptyMultiscaleLayers();
    for (const resolution of [6, 3, 1] as const) {
      const occupied = { q: 6 / resolution, r: -6 / resolution };
      for (const coord of [occupied, { q: 10, r: 10 }]) {
        const input = { ...geometry, features, coord, resolution, hexLayers };
        expect(evaluateHexLandValue({ ...input, featureIndex: index })).toEqual(evaluateHexLandValue(input));
        const count = reads;
        expect(index(resolution, coord).map((f) => f.id)).toEqual(
          getFeaturesInHex(features, coord, BASE_GRID, resolution, CALIBRATION).map((f) => f.id),
        );
        expect(reads).toBe(count);
      }
    }
    expect(reads).toBe(3 * features.length);
  });


  it('maps terrain and river bonuses to the campaign dice table', () => {
    const dice3d3: TerrainType[] = ['farmland', 'plains', 'forest', 'dense_forest', 'scrubland'];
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
    const riverTerrains: Array<TerrainType | null> = [null, 'farmland', 'hills', 'mountains', 'desert'];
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

  it('repeats seeded rolls within the dice bounds', () => {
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
      rollHexLandValue({ terrain: 'water', hasRiver: true, coord: { q: 0, r: 0 }, resolution: 6, seed: 1 }),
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

  it('stacks wasteland penalties down to the minimum', () => {
    const coord = { q: 1, r: 1 };
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey(coord)] = makeHex(1, 1, { terrain: 'plains', landValue: makeLV({ baseRoll: 5 }) });

    const w1 = makeFeature('w1', coord, 'dangerous:wasteland');
    const w2 = makeFeature('w2', coord, 'dangerous:wasteland');
    const w3 = makeFeature('w3', coord, 'dangerous:wasteland');
    const w4 = makeFeature('w4', coord, 'dangerous:wasteland');

    const oneWasteland = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [w1],
    });
    expect(oneWasteland).toMatchObject({ wastelandCount: 1, wastelandPenalty: -1, effectiveLV: 4 });

    // 4 wastelands on base 5 -> floored at 3 (penalty -2)
    const fourWastelands = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [w1, w2, w3, w4],
    });
    expect(fourWastelands).toMatchObject({ wastelandCount: 4, wastelandPenalty: -2, effectiveLV: 3 });

    // Base 2 (mountains 2d3 min roll) + wasteland must NEVER raise LV to 3
    layers.hexes6mi[hexKey(coord)] = makeHex(1, 1, { terrain: 'mountains', landValue: makeLV({ baseRoll: 2 }) });
    const baseTwo = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [w1, w2],
    });
    expect(baseTwo).toMatchObject({ baseValue: 2, wastelandPenalty: 0, effectiveLV: 2 });
  });

  it('selects mining or ore-grade bonuses without stacking', () => {
    const coord = { q: 2, r: 0 };
    const ironOre = makeFeature('ore-iron', coord, 'valuable:ore', {
      name: 'Iron Ridge Vein',
      notes: 'Rich hematite deposit',
    });
    const goldOre = makeFeature('ore-gold', coord, 'valuable:ore', {
      name: 'Highland Seam',
      notes: 'Alluvial gold and quartz',
    });
    const gemTagOre = makeFeature('ore-gem', coord, 'valuable:ore', { name: 'Deep Quarry', tags: ['sapphire'] });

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
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [goldOre],
    });
    expect(btaEval).toMatchObject({ oreFeatureCount: 1, oreBonus: 0, oreGrade: null, effectiveLV: 3 });

    // Mode 2: jj_lv_bonus + standard ore -> +1 (min 5): base 3 -> 5 (+2 bonus)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'mountains',
      landValue: makeLV({ baseRoll: 3, oreMode: 'jj_lv_bonus' }),
    });
    const stdFloorEval = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [ironOre],
    });
    expect(stdFloorEval).toMatchObject({ oreGrade: 'standard', oreBonus: 2, effectiveLV: 5 });

    // Standard ore above floor: base 6 -> 7 (+1 bonus)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'plains',
      landValue: makeLV({ baseRoll: 6, oreMode: 'jj_lv_bonus' }),
    });
    const stdAboveEval = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [ironOre],
    });
    expect(stdAboveEval.oreBonus).toBe(1);
    expect(stdAboveEval.effectiveLV).toBe(7);

    // Precious ore auto-inferred: base 4 -> max(7, 4+2) = 7 (+3 bonus)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'mountains',
      landValue: makeLV({ baseRoll: 4, oreMode: 'jj_lv_bonus' }),
    });
    const preciousFloorEval = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [goldOre],
    });
    expect(preciousFloorEval).toMatchObject({ oreGrade: 'precious', oreBonus: 3, effectiveLV: 7 });

    // Explicit jjOreGrade override ('precious' on an iron feature)
    layers.hexes6mi[hexKey(coord)] = makeHex(2, 0, {
      terrain: 'hills',
      landValue: makeLV({ baseRoll: 7, oreMode: 'jj_lv_bonus', jjOreGrade: 'precious' }),
    });
    const overrideGradeEval = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [ironOre],
    });
    expect(overrideGradeEval).toMatchObject({ oreGrade: 'precious', oreBonus: 2, effectiveLV: 9 });
  });

  it('caps improvements and preserves the underlying roll across overrides', () => {
    const coord = { q: 0, r: 0 };
    const layers = createEmptyMultiscaleLayers();

    // Base 7 + improvement 3 -> capped at 9 (applied +2)
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      terrain: 'farmland',
      landValue: makeLV({ baseRoll: 7, improvementBonus: 3 }),
    });
    const capped = evaluateHexLandValue({ ...geometry, coord, resolution: 6, hexLayers: layers, features: [] });
    expect(capped).toMatchObject({
      improvementBonusRequested: 3,
      improvementBonusApplied: 2,
      computedLV: 9,
      effectiveLV: 9,
    });

    // GM override > 9 preserves computedLV non-destructively
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      terrain: 'farmland',
      landValue: makeLV({ baseRoll: 7, improvementBonus: 3, landValueOverride: 11 }),
    });
    const overNine = evaluateHexLandValue({ ...geometry, coord, resolution: 6, hexLayers: layers, features: [] });
    expect(overNine).toMatchObject({ computedLV: 9, effectiveLV: 11, isOverridden: true });

    // Inheritance from 6-mi to 3-mi child hex
    const inherited3 = evaluateHexLandValue({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [],
    });
    expect(inherited3.isInherited).toBe(true);
    expect(inherited3.effectiveLV).toBe(11);

    // Water hex defaults to 0 but honors explicit GM override
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      terrain: 'water',
      landValue: makeLV({ landValueOverride: 4 }),
    });
    const waterOverride = evaluateHexLandValue({
      ...geometry,
      coord,
      resolution: 6,
      hexLayers: layers,
      features: [],
    });
    expect(waterOverride).toMatchObject({ computedLV: 0, effectiveLV: 4, isOverridden: true });
  });

  it('keeps automatic and explicit ore grades distinct', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'hills',
      landValue: {
        baseRoll: 5,
        rolledFormula: '2d4',
        oreMode: 'jj_lv_bonus',
        jjOreGrade: null,
        improvementBonus: 0,
        landValueOverride: null,
      },
    });
    const center = hexToImagePoint({ q: 0, r: 0 }, BASE_GRID, CALIBRATION);
    const goldFeature: GeoFeatureRecord = {
      id: 'feat-gold',
      name: 'Gold Vein',
      category: 'valuable',
      subtypeId: 'valuable:ore',
      subtypeLabel: 'Ore Deposit',
      customColor: null,
      x: center.x,
      y: center.y,
      notes: 'Rich gold seam',
      tags: [],
    };

    const autoBreakdown = evaluateHexLandValue({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [goldFeature],
    });
    expect(autoBreakdown).toMatchObject({ isInherited: true, oreGrade: 'precious', jjOreGradeSetting: null });

    layers.hexes6mi['0,0'].landValue!.jjOreGrade = 'standard';
    const explicitBreakdown = evaluateHexLandValue({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [goldFeature],
    });
    expect(explicitBreakdown.oreGrade).toBe('standard');
    expect(explicitBreakdown.jjOreGradeSetting).toBe('standard');
  });
});

describe('overlays', () => {
  it('uses area only when neither parent contributes serfs, independent of pixel scale', () => {
    const coord = findStraddling3MiHex();
    expect(coord).toBeDefined();
    const layers = createEmptyMultiscaleLayers();
    const rules = createDefaultDemographicRules();
    const parent = (q: number, landValueOverride: number, free: boolean) => {
      const demographics = createDefaultHexDemographics(100);
      demographics.whole.secularSerfdom = free ? serfdom({ freeholder: 100 }) : serfdom({ full_serf: 100 });
      return makeHex(q, 0, {
        civilized: true,
        terrain: 'farmland',
        demographics,
        landValue: makeLV({ landValueOverride }),
      });
    };
    layers.hexes6mi['1,0'] = parent(1, 8, true);
    for (const free of [false, true]) {
      layers.hexes6mi['0,0'] = parent(0, 4, free);
      const sample = (scale: number) =>
        evaluateHexOverlayEconomyFast(
          coord!,
          3,
          layers,
          [],
          [],
          [],
          BASE_GRID,
          { ...CALIBRATION, pixelsPerMile: CALIBRATION.pixelsPerMile * scale },
          rules,
        )!.whole.effectiveLV;
      const value = sample(1);
      if (free) {
        expect(value).toBeGreaterThan(4);
        expect(value).toBeLessThan(8);
      } else expect(value).toBeCloseTo(4, 6);
      expect(sample(3)).toBeCloseTo(value, 6);
    }
  });

  it('overlays sample straddling non-nesting 3-mi cells matching the inspector and override indicators mark every overlapping coarse hex', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'forest', // LV = 6
      demographics: createDefaultHexDemographics(360),
    });

    // Straddling 3-mi hex (1,0) overlaps 6-mi (0,0) and empty 6-mi (1,0) equally (1/8 of 6-mi (0,0) = 45 fam)
    const straddling = { q: 1, r: 0 };
    const insp = inspectHexDemographics({
      ...geometry,
      coord: straddling,
      resolution: 3,
      hexLayers: layers,
      domains: [],
      territories: [],
      rules: RULES,
    });
    expect(insp.totalRuralFamilies).toBeCloseTo(45, 6);

    const demoOverlay = evaluateHexOverlayDemographicsFast(
      straddling,
      3,
      layers,
      [],
      [],
      BASE_GRID,
      CALIBRATION,
      RULES,
    );
    expect(demoOverlay).not.toBeNull();
    expect(demoOverlay!.whole.ruralFamilies).toBeCloseTo(45, 6);

    const econOverlay = evaluateHexOverlayEconomyFast(
      straddling,
      3,
      layers,
      [],
      [],
      [],
      BASE_GRID,
      CALIBRATION,
      RULES,
    );
    expect(econOverlay).not.toBeNull();
    expect(econOverlay!.whole.ruralFamilies).toBeCloseTo(45, 6);
    expect(econOverlay!.whole.effectiveLV).toBeCloseTo(6, 6);
    // 45 full serfs * (6 LV + 4 service + 2 default tax) = 540 gp/mo
    expect(econOverlay!.whole.ruralRevenueGp).toBeCloseTo(540, 6);

    // Override indicator pip on straddling 3-mi (1,0) must mark BOTH 6-mi (0,0) and 6-mi (1,0)
    const layersWithOverride = createEmptyMultiscaleLayers();
    layersWithOverride.hexes3mi['1,0'] = makeHex(1, 0, { notes: 'Border watchtower' });
    const coarseIndicators = computeCoarseHexesWithFineOverrides(6, layersWithOverride, BASE_GRID, CALIBRATION);
    expect(coarseIndicators.has('0,0')).toBe(true);
    expect(coarseIndicators.has('1,0')).toBe(true);
    // Matches findFineOverridesInHex on both coarse hexes
    expect(findFineOverridesInHex({ q: 0, r: 0 }, 6, layersWithOverride, BASE_GRID, CALIBRATION)).toHaveLength(1);
    expect(findFineOverridesInHex({ q: 1, r: 0 }, 6, layersWithOverride, BASE_GRID, CALIBRATION)).toHaveLength(1);
  });
});
