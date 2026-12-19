import { describe, expect, it } from 'vitest';
import {
  createEmptyMultiscaleLayers,
  hexKey,
} from '../src/campaign/hexData';
import { getEntityHexCoord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { findIntersectingHexes, gridConfigForResolution } from '../src/geometry/multiscale';
import { assignTerritoryPieces } from '../src/politics/domains';
import { computeHexCarryingCapacity } from '../src/simulation/demographics';
import { createDefaultDemographicRules, createDefaultHexDemographics } from '../src/simulation/demographicTypes';
import { planDomainBigBrush } from '../src/simulation/domainBigBrush';
import {
  createDefaultMineRecord,
  evaluateMine,
  getDefaultCharterTierForDeposit,
  getIndustrialImprovementCap,
  getMineAgCapSlotsDeducted,
  rollMineCapacityAndReserves,
} from '../src/simulation/mining';
import {
  MINE_DEPOSIT_CATALOG,
  createDefaultMiningRules,
  type MineDepositType,
  type MineRecord,
} from '../src/simulation/miningTypes';
import {
  arratGrid,
  brushRequest,
  cell,
  fiscalDomain,
  geometry,
  makeHex,
  makeSettlement,
  simulationWorld,
} from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const DEMO_RULES = createDefaultDemographicRules();
const MINING_RULES = createDefaultMiningRules();

function miningWorld(hasRiver: boolean) {
  const hexLayers = createEmptyMultiscaleLayers();
  hexLayers.hexes6mi['4,4'] = makeHex(4, 4, {
    civilized: true, terrain: 'mountains', hasRiver,
    landValue: {
      baseRoll: 4, rolledFormula: '2d3', oreMode: 'bta_mines', jjOreGrade: null,
      improvementBonus: 0, landValueOverride: 4,
    },
  });
  const domain = fiscalDomain({ id: 'dom-baron', name: 'Barony of Bergmark' });
  const territories = assignTerritoryPieces([], domain.id, [cell(6, 4, 4)]);
  const center = hexToImagePoint({ q: 4, r: 4 }, ...arratGrid);
  return { hexLayers, domain, territories, center };
}

describe('mine accounts', () => {
  it('matches the eleven deposit reference values', () => {
    const { hexLayers, domain, territories, center } = miningWorld(true);
    const rules = createDefaultMiningRules();

    const expected: Record<
      MineDepositType,
      { dwarfLr: number; ftLr: number; seasLr: number; t3Crown: number; t3Erbkux: number; t3Gewerk: number }
    > = {
      stone_std: { dwarfLr: 10, ftLr: 9, seasLr: 5, t3Crown: 0.0, t3Erbkux: 1.0, t3Gewerk: 3.0 },
      copper: { dwarfLr: 10, ftLr: 9, seasLr: 5, t3Crown: 1.63, t3Erbkux: 0.23, t3Gewerk: 2.14 },
      iron: { dwarfLr: 10, ftLr: 9, seasLr: 5, t3Crown: 1.97, t3Erbkux: 0.22, t3Gewerk: 1.81 },
      stone_prized: { dwarfLr: 12, ftLr: 11, seasLr: 6, t3Crown: 0.0, t3Erbkux: 1.5, t3Gewerk: 4.5 },
      silver_lead: { dwarfLr: 12, ftLr: 11, seasLr: 5, t3Crown: 2.63, t3Erbkux: 0.26, t3Gewerk: 3.11 },
      ornamental: { dwarfLr: 12, ftLr: 11, seasLr: 5, t3Crown: 1.75, t3Erbkux: 0.29, t3Gewerk: 3.96 },
      electrum: { dwarfLr: 13, ftLr: 12, seasLr: 6, t3Crown: 2.79, t3Erbkux: 0.29, t3Gewerk: 3.92 },
      gold: { dwarfLr: 14, ftLr: 13, seasLr: 6, t3Crown: 2.89, t3Erbkux: 0.32, t3Gewerk: 4.8 },
      gem_semi: { dwarfLr: 14, ftLr: 13, seasLr: 6, t3Crown: 1.93, t3Erbkux: 0.35, t3Gewerk: 5.73 },
      rock_salt: { dwarfLr: 14, ftLr: 13, seasLr: 0, t3Crown: 1.93, t3Erbkux: 0.35, t3Gewerk: 5.73 },
      brilliant: { dwarfLr: 20, ftLr: 17, seasLr: 8, t3Crown: 2.36, t3Erbkux: 0.46, t3Gewerk: 9.18 },
    };

    expect(MINE_DEPOSIT_CATALOG).toHaveLength(Object.keys(expected).length);
    for (const meta of MINE_DEPOSIT_CATALOG) {
      const human = rollMineCapacityAndReserves(meta.id, 'human_full_time', 4242);
      const dwarf = rollMineCapacityAndReserves(meta.id, 'dwarf_bta', 4242);
      expect(dwarf.sustainableCapacity, meta.id).toBe(human.sustainableCapacity * 2);
      expect(dwarf.depositReserves, meta.id).toBe(human.depositReserves * 2);
      const exp = expected[meta.id];
      const baseCtx = {
        ...geometry,
        hexLayers,
        domains: [domain],
        territories,
        settlements: [],
        features: [],
        rules,
      };

      const dwarfMine: MineRecord = {
        ...createDefaultMineRecord({
          id: `d-${meta.id}`,
          x: center.x,
          y: center.y,
          depositType: meta.id,
          laborRegime: 'dwarf_bta',
          rules,
        }),
        assignedFamilies: 1,
      };
      const ftT1Mine: MineRecord = {
        ...createDefaultMineRecord({
          id: `ft1-${meta.id}`,
          x: center.x,
          y: center.y,
          depositType: meta.id,
          laborRegime: 'human_full_time',
          rules,
        }),
        charterTier: 1,
        assignedFamilies: 1,
      };
      const ftT3Mine: MineRecord = { ...ftT1Mine, id: `ft3-${meta.id}`, charterTier: 3 };
      const seasT1Mine: MineRecord = {
        ...createDefaultMineRecord({
          id: `s1-${meta.id}`,
          x: center.x,
          y: center.y,
          depositType: meta.id,
          laborRegime: 'human_seasonal',
          rules,
        }),
        charterTier: 1,
        assignedFamilies: 1,
      };

      const dEval = evaluateMine(dwarfMine, baseCtx);
      const ft1Eval = evaluateMine(ftT1Mine, baseCtx);
      const ft3Eval = evaluateMine(ftT3Mine, baseCtx);
      const s1Eval = evaluateMine(seasT1Mine, baseCtx);

      expect(dEval.effectiveActiveLrGp).toBe(exp.dwarfLr);
      expect(ft1Eval.effectiveActiveLrGp).toBe(exp.ftLr);
      expect(s1Eval.effectiveActiveLrGp).toBe(exp.seasLr);
      // Strict Dwarven superiority across every mineral
      expect(dEval.effectiveActiveLrGp).toBeGreaterThan(ft1Eval.effectiveActiveLrGp);

      // Exact Tier 3 Crown, Erbkux, and Gewerken split & conservation
      expect(ft3Eval.regalianTotalGp).toBeCloseTo(exp.t3Crown, 2);
      expect(ft3Eval.surfaceErbkuxOrGaleTotalGp).toBeCloseTo(exp.t3Erbkux, 2);
      expect(ft3Eval.privateGewerkenSurplusGp).toBeCloseTo(exp.t3Gewerk, 2);
      expect(ft3Eval.territorialNetCashGp + ft3Eval.privateGewerkenSurplusGp).toBeCloseTo(
        ft1Eval.totalEconomicSurplusGp,
        6,
      );
      expect(ft3Eval.totalXpIncomeGp).toBeCloseTo(ft1Eval.totalEconomicSurplusGp, 6);
    }
  });

  it('applies labor, charter, transport and woodland rules to the same mining district', () => {
    const { hexLayers, domain, territories, center } = miningWorld(false);
    const rules = createDefaultMiningRules();
    const context = { ...geometry, hexLayers, territories, domains: [domain], features: [], settlements: [], rules };
    const seasonal = {
      ...createDefaultMineRecord({ ...center, id: 'iron', depositType: 'iron', laborRegime: 'human_seasonal' }),
      assignedFamilies: 100,
    };
    const dwarf = { ...seasonal, id: 'dwarf', laborRegime: 'dwarf_bta' as const, assignedFamilies: 200 };
    for (const [seasonalAgCapSlot, slots] of [[1, 100], [0.5, 50]] as const) {
      const miningRules = { ...rules, seasonalAgCapSlot };
      expect(getMineAgCapSlotsDeducted(seasonal, miningRules)).toBe(slots);
      expect(getMineAgCapSlotsDeducted(dwarf, miningRules)).toBe(0);
      const capacity = computeHexCarryingCapacity({
        ...context, coord: { q: 4, r: 4 }, resolution: 6, hexRecord: hexLayers.hexes6mi['4,4']!,
        rules: DEMO_RULES, mines: [seasonal, dwarf], miningRules,
      });
      expect(capacity.minerFamiliesDeducted).toBe(slots);
      expect(capacity.effectiveMaxRuralFamilies).toBe(1400 - slots);
    }

    expect(getDefaultCharterTierForDeposit('iron', rules)).toBe(2);
    expect(getDefaultCharterTierForDeposit('silver_lead', rules)).toBe(3);
    expect(getDefaultCharterTierForDeposit('gold', { ...rules, defaultCharterTierMode: 'all_t1' })).toBe(1);
    const silver: MineRecord = {
      ...createDefaultMineRecord({ ...center, id: 'silver', depositType: 'silver_lead', laborRegime: 'human_full_time' }),
      charterTier: 3, assignedFamilies: 100,
    };
    for (const [bergregalPreset, tax] of [['saxon_german', 262.5], ['bohemian_1300', 393.75]] as const) {
      const result = evaluateMine(silver, { ...context, rules: { ...rules, bergregalPreset } });
      expect(result.regalianTotalGp, bergregalPreset).toBeCloseTo(tax, 2);
    }

    const quarry: MineRecord = {
      ...createDefaultMineRecord({ ...center, id: 'quarry', depositType: 'stone_std', laborRegime: 'human_full_time' }),
      charterTier: 1, assignedFamilies: 100,
    };
    const town = makeSettlement('Stonehaven', center.x + 10 * CALIBRATION.pixelsPerMile, center.y, 550, {
      settlementType: 'small_town', isFortified: true,
    });
    for (const [enabled, nearby, penalty] of [[true, false, true], [false, false, false], [true, true, false]] as const) {
      const result = evaluateMine(quarry, {
        ...context, settlements: nearby ? [town] : [], rules: { ...rules, enableQuarryTransportFriction: enabled },
      });
      expect(result.quarryTransportPenaltyApplied).toBe(penalty);
      expect(result.effectiveActiveLrGp).toBe(penalty ? 4 : 9);
    }

    hexLayers.hexes6mi['4,4']!.terrain = 'forest';
    for (const [assignedFamilies, status] of [[200, 'sustainable'], [240, 'despoiling']] as const) {
      const iron = { ...seasonal, assignedFamilies };
      const result = evaluateMine(iron, { ...context, allMines: [iron] });
      expect(result.woodlandCoppiceStatus, status).toBe(status);
      expect(result.despoilingMonthlyUnits > 0).toBe(status === 'despoiling');
    }
    const early = { ...rules, humanHydraulicTechUnlocked: false };
    expect(getIndustrialImprovementCap('human_full_time', rules)).toBe(2);
    expect(getIndustrialImprovementCap('human_full_time', early)).toBe(1);
    expect(getIndustrialImprovementCap('dwarf_bta', early)).toBe(4);
  });
});

describe('mine capacity', () => {
  it('keeps a straddling override from consuming a neighboring mine', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const domB = fiscalDomain({ id: 'dom-b', name: 'Barony B' });
    const cfg6 = gridConfigForResolution(BASE_GRID, 6);
    const cfg3 = gridConfigForResolution(BASE_GRID, 3);
    const cfg1 = gridConfigForResolution(BASE_GRID, 1);

    const center6 = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
    const c3 = getEntityHexCoord(center6, BASE_GRID, 3, CALIBRATION);
    const c3Center = hexToImagePoint(c3, cfg3, CALIBRATION);
    // Find a 1-mi hex strictly straddling the border of c3 (partial overlap fraction)
    const straddleOv = findIntersectingHexes(c3, 3, 1, ...arratGrid).find(
      (ov) => ov.targetFraction > 0.15 && ov.targetFraction < 0.85,
    );
    expect(straddleOv).toBeDefined();
    const straddle1 = straddleOv!.coord;

    let territories = assignTerritoryPieces([], domA.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, domB.id, [
      { resolution: 3, coord: c3, part: { kind: 'full' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'farmland',
      civilized: true,
      demographics: createDefaultHexDemographics(200),
    });
    layers.hexes1mi[hexKey(straddle1)] = makeHex(straddle1.q, straddle1.r, {
      demographics: createDefaultHexDemographics(10, { explicitOverride: true }),
    });

    // Place a mine inside BOTH straddle1 AND Domain B's 3-mi enclave c3
    const p1 = hexToImagePoint(straddle1, cfg1, CALIBRATION);
    const dx = c3Center.x - p1.x;
    const dy = c3Center.y - p1.y;
    const len = Math.hypot(dx, dy);
    const stepPx = (CALIBRATION.pixelsPerMile / Math.sqrt(3)) * 0.45;
    const minePt = { x: p1.x + (dx / len) * stepPx, y: p1.y + (dy / len) * stepPx };
    expect(getEntityHexCoord(minePt, BASE_GRID, 1, CALIBRATION)).toEqual(straddle1);
    expect(getEntityHexCoord(minePt, BASE_GRID, 3, CALIBRATION)).toEqual(c3);

    const mine = {
      ...createDefaultMineRecord({ id: 'm-straddle', x: minePt.x, y: minePt.y, depositType: 'iron' }),
      assignedFamilies: 20,
    };

    const brushReq = brushRequest(domA.id, {
      applyRural: true,
      targetRuralFamilies: 200,
      ruralMode: 'scale_existing' as const,
      respectPinned: false,
    });
    const planAWithout = planDomainBigBrush({
      ...simulationWorld(layers, [domA, domB], territories, DEMO_RULES),
      request: brushReq,
      mines: [],
      miningRules: MINING_RULES,
    });
    const planAWith = planDomainBigBrush({
      ...simulationWorld(layers, [domA, domB], territories, DEMO_RULES),
      request: brushReq,
      mines: [mine],
      miningRules: MINING_RULES,
    });
    // Mine is inside Domain B's 3-mi enclave, so Domain A's carrying capacity must be untouched
    const capAWithout = planAWithout.ruralSlots.reduce((s, x) => s + x.carryingCapacity, 0);
    const capAWith = planAWith.ruralSlots.reduce((s, x) => s + x.carryingCapacity, 0);
    expect(capAWith).toBeCloseTo(capAWithout, 4);
  });
});
