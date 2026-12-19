import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey } from '../src/campaign/hexData';
import { type GeoFeatureRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
  type AxialCoord,
} from '../src/geometry/hexGrid';
import {
  computeCoarseHexesWithFineOverrides,
  findFineOverridesInHex,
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
  inferOreGradeFromFeatures,
  rollHexLandValue,
  type HexLandValueData,
} from '../src/simulation/economy';
import { geometry, makeHex } from './fixtures';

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

describe('land value', () => {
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
});

describe('overlays', () => {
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
