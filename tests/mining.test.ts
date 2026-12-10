import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  type MultiscaleHexLayers,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import type { DomainRecord, DomainTerritoryPiece } from '../src/politics/domains';
import {
  computeDomainDemographics,
  computeHexCarryingCapacity,
  computeRegionalDemographicsSummary,
} from '../src/simulation/demographics';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
} from '../src/simulation/demographicTypes';
import { computeDomainEconomies } from '../src/simulation/economy';
import { createDefaultDomainFiscalSettings } from '../src/simulation/economyTypes';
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

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const BASE_CAL = ARRAT_DEFAULT_CALIBRATION;
const DEMO_RULES = createDefaultDemographicRules();

function makeDomain(overrides: Partial<DomainRecord> & { id: string; name: string }): DomainRecord {
  return {
    kind: 'barony',
    customKindLabel: '',
    classification: 'civilized',
    color: '#3e78b2',
    seatSettlementId: null,
    fiscal: createDefaultDomainFiscalSettings(),
    tags: [],
    notes: '',
    ...overrides,
  };
}

function makeFull6MiPiece(domainId: string, q: number, r: number): DomainTerritoryPiece {
  return {
    id: `6:${q},${r}:full`,
    domainId,
    resolution: 6,
    q,
    r,
    part: { kind: 'full' },
  };
}

function buildSingleHexWorld(params: {
  q?: number;
  r?: number;
  terrain?: 'mountains' | 'forest' | 'farmland' | 'hills';
  hasRiver?: boolean;
  lvOverride?: number | null;
  churchSharePct?: number;
  classification?: 'civilized' | 'borderlands' | 'outlands';
  garrisonRateGp?: number;
  isDwarvenDomain?: boolean;
}): {
  hexLayers: MultiscaleHexLayers;
  domain: DomainRecord;
  territories: DomainTerritoryPiece[];
  center: { x: number; y: number };
} {
  const q = params.q ?? 4;
  const r = params.r ?? 4;
  const key = hexKey({ q, r });
  const hexLayers = createEmptyMultiscaleLayers();
  const hex = createDefaultHexRecord({ q, r });
  hex.civilized = true;
  hex.terrain = params.terrain ?? 'mountains';
  hex.hasRiver = Boolean(params.hasRiver);
  if (params.lvOverride !== undefined) {
    hex.landValue = {
      baseRoll: params.lvOverride,
      rolledFormula: '2d3',
      oreMode: 'bta_mines',
      jjOreGrade: null,
      improvementBonus: 0,
      landValueOverride: params.lvOverride,
    };
  }
  if (params.churchSharePct && params.churchSharePct > 0) {
    const demo = createDefaultHexDemographics(100);
    demo.whole.churchSharePct = params.churchSharePct;
    hex.demographics = demo;
  }
  hexLayers.hexes6mi[key] = hex;

  const fiscal = createDefaultDomainFiscalSettings();
  if (params.garrisonRateGp !== undefined) {
    fiscal.garrisonRateGp = params.garrisonRateGp;
  }
  const domain = makeDomain({
    id: 'dom-baron',
    name: 'Barony of Bergmark',
    classification: params.classification ?? 'civilized',
    isDwarvenDomain: params.isDwarvenDomain,
    fiscal,
  });
  const territories = [makeFull6MiPiece(domain.id, q, r)];
  const center = hexToImagePoint({ q, r }, BASE_GRID, BASE_CAL);
  return { hexLayers, domain, territories, center };
}

describe('Stage 9: Medieval Human Mining, Quarrying & Bergrecht Engine', () => {
  it('matches all 11 calibrated deposit types from docs/HUMAN_MINING_AND_BERGRECHT.md §4.3 & §7.1', () => {
    const { hexLayers, domain, territories, center } = buildSingleHexWorld({
      terrain: 'mountains',
      hasRiver: true, // avoids landlocked quarry penalty for baseline table check
      lvOverride: 4,
    });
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

    for (const meta of MINE_DEPOSIT_CATALOG) {
      const exp = expected[meta.id];
      const baseCtx = {
        hexLayers,
        domains: [domain],
        territories,
        settlements: [],
        features: [],
        baseConfig: BASE_GRID,
        calibration: BASE_CAL,
        rules,
      };

      const dwarfMine: MineRecord = {
        ...createDefaultMineRecord({ id: `d-${meta.id}`, x: center.x, y: center.y, depositType: meta.id, laborRegime: 'dwarf_bta', rules }),
        assignedFamilies: 1,
      };
      const ftT1Mine: MineRecord = {
        ...createDefaultMineRecord({ id: `ft1-${meta.id}`, x: center.x, y: center.y, depositType: meta.id, laborRegime: 'human_full_time', rules }),
        charterTier: 1,
        assignedFamilies: 1,
      };
      const ftT3Mine: MineRecord = {
        ...ftT1Mine,
        id: `ft3-${meta.id}`,
        charterTier: 3,
      };
      const seasT1Mine: MineRecord = {
        ...createDefaultMineRecord({ id: `s1-${meta.id}`, x: center.x, y: center.y, depositType: meta.id, laborRegime: 'human_seasonal', rules }),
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

  it('verifies Seasonal Bergsmän Iron beats Full-Time Iron on LV 4 and conserves surplus across Tiers 1–3', () => {
    const { hexLayers, domain, territories, center } = buildSingleHexWorld({
      terrain: 'mountains',
      lvOverride: 4,
    });
    const ctx = {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: createDefaultMiningRules(),
    };

    const seasBase = {
      ...createDefaultMineRecord({ id: 's-iron', x: center.x, y: center.y, depositType: 'iron', laborRegime: 'human_seasonal' }),
      assignedFamilies: 100,
    };
    const ftBase = {
      ...createDefaultMineRecord({ id: 'ft-iron', x: center.x, y: center.y, depositType: 'iron', laborRegime: 'human_full_time' }),
      charterTier: 1 as const,
      assignedFamilies: 100,
    };

    const seasT1 = evaluateMine({ ...seasBase, charterTier: 1 }, ctx);
    const seasT2 = evaluateMine({ ...seasBase, charterTier: 2 }, ctx);
    const seasT3 = evaluateMine({ ...seasBase, charterTier: 3 }, ctx);
    const ftT1 = evaluateMine(ftBase, ctx);

    // On LV 4: Seasonal Iron T1 nets 6 gp/fam vs Full-Time Iron T1 net 4 gp/fam
    expect(seasT1.territorialNetCashGp).toBeCloseTo(600, 4);
    expect(ftT1.territorialNetCashGp).toBeCloseTo(400, 4);
    expect(seasT1.territorialNetCashGp).toBeGreaterThan(ftT1.territorialNetCashGp);

    // Tier 2 Bergsmän: Net = 2.8333/fam (283.33), Private = 3.1667/fam (316.67), XP = 600
    expect(seasT2.territorialNetCashGp).toBeCloseTo(283.3333, 2);
    expect(seasT2.privateGewerkenSurplusGp).toBeCloseTo(316.6667, 2);
    expect(seasT2.totalXpIncomeGp).toBeCloseTo(600, 4);
    expect(seasT2.freedomWeight).toBe(2);

    // Tier 3 conserves the exact same 600 gp total XP
    expect(seasT3.totalXpIncomeGp).toBeCloseTo(600, 4);
    expect(seasT3.freedomWeight).toBe(3);
  });

  it('routes split authority cleanly (Crown Bergregal vs. Baron Territorial Lord vs. 100% Church Estate Erbkux) with zero double-counting', () => {
    const { hexLayers, domain: baron, territories, center } = buildSingleHexWorld({
      terrain: 'mountains',
      lvOverride: 4,
      churchSharePct: 100,
    });
    const crown = makeDomain({
      id: 'dom-crown',
      name: 'Kingdom of Arrat',
      kind: 'kingdom',
      classification: 'civilized',
    });

    const silverMine: MineRecord = {
      ...createDefaultMineRecord({
        id: 'min-church-silver',
        x: center.x,
        y: center.y,
        depositType: 'silver_lead',
        laborRegime: 'human_full_time',
      }),
      charterTier: 3,
      regalianDomainId: crown.id,
      surfaceOwnerMode: 'territorial_lord', // picks up hex's 100% churchSharePct!
      assignedFamilies: 100,
    };

    const ledgers = computeDomainEconomies({
      domains: [baron, crown],
      territories,
      settlements: [],
      features: [],
      hexLayers,
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      demographicRules: DEMO_RULES,
      mines: [silverMine],
      miningRules: createDefaultMiningRules(),
    });

    const baronLedger = ledgers.get(baron.id)!;
    const crownLedger = ledgers.get(crown.id)!;

    // Crown receives Zehnt (1.75) + Mint (0.875) = 262.50 gp/mo, 0 expenses
    expect(crownLedger.miningRevenueGp).toBeCloseTo(262.5, 2);
    expect(crownLedger.miningRegalianRevenueGp).toBeCloseTo(262.5, 2);
    expect(crownLedger.netMonthlyIncomeGp).toBeCloseTo(262.5, 2);

    // Church Estate side-readout receives 100% of Erbkux = 100 * (4/128) * (11 - 2.625) = 26.17 gp/mo
    expect(baronLedger.ecclesiasticalEstates.estimatedMiningErbkuxGp).toBeCloseTo(26.171875, 3);
    // Baron collects 2 gp/fam tax (200) and pays 2 gp/fam garrison (200) -> 0 net from mine
    expect(baronLedger.miningRevenueGp).toBeCloseTo(200, 2);
    expect(baronLedger.miningErbkuxRevenueGp).toBe(0);
    // Private Gewerken surplus (311.33 gp) adds to Baron's XP income
    expect(baronLedger.miningFreeholderXpAdjustmentGp).toBeCloseTo(311.328125, 3);
    // Strict global conservation: Crown (262.5) + Church (26.17) + Baron Mine Net (0) + Gewerken (311.33) === 600.00
    expect(
      crownLedger.miningRevenueGp +
        baronLedger.ecclesiasticalEstates.estimatedMiningErbkuxGp +
        (baronLedger.miningRevenueGp - 200) +
        baronLedger.miningFreeholderXpAdjustmentGp,
    ).toBeCloseTo(600, 4);
  });

  it('verifies all 7 GM-ratified Stage 9 toggles and Dwarven independence', () => {
    const { hexLayers, domain, territories, center } = buildSingleHexWorld({
      terrain: 'mountains',
      hasRiver: false, // landlocked!
      lvOverride: 4,
    });
    const baseRules = createDefaultMiningRules();

    // Ruling #2: Seasonal Ag Cap Slot toggle (1.0 default vs 0.5 dense upland)
    const seasMine = {
      ...createDefaultMineRecord({ id: 'm-seas', x: center.x, y: center.y, depositType: 'iron', laborRegime: 'human_seasonal' }),
      assignedFamilies: 100,
    };
    const dwarfMine = {
      ...createDefaultMineRecord({ id: 'm-dwarf', x: center.x, y: center.y, depositType: 'iron', laborRegime: 'dwarf_bta' }),
      assignedFamilies: 200,
    };
    expect(getMineAgCapSlotsDeducted(seasMine, baseRules)).toBe(100);
    expect(getMineAgCapSlotsDeducted(seasMine, { ...baseRules, seasonalAgCapSlot: 0.5 })).toBe(50);
    expect(getMineAgCapSlotsDeducted(dwarfMine, baseRules)).toBe(0);

    const capDefault = computeHexCarryingCapacity({
      coord: { q: 4, r: 4 },
      resolution: 6,
      hexRecord: hexLayers.hexes6mi['4,4']!,
      hexLayers,
      domains: [domain],
      territories,
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: DEMO_RULES,
      mines: [seasMine, dwarfMine],
      miningRules: baseRules,
    });
    expect(capDefault.minerFamiliesDeducted).toBe(100); // Dwarf 0 + Seasonal 100
    expect(capDefault.effectiveMaxRuralFamilies).toBe(1300); // 1400 - 100

    const capHalf = computeHexCarryingCapacity({
      coord: { q: 4, r: 4 },
      resolution: 6,
      hexRecord: hexLayers.hexes6mi['4,4']!,
      hexLayers,
      domains: [domain],
      territories,
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: DEMO_RULES,
      mines: [seasMine, dwarfMine],
      miningRules: { ...baseRules, seasonalAgCapSlot: 0.5 },
    });
    expect(capHalf.minerFamiliesDeducted).toBe(50);
    expect(capHalf.effectiveMaxRuralFamilies).toBe(1350);

    // Ruling #3: Split T2/T3 vs All T1 default charter tiers
    expect(getDefaultCharterTierForDeposit('iron', baseRules)).toBe(2);
    expect(getDefaultCharterTierForDeposit('stone_std', baseRules)).toBe(2);
    expect(getDefaultCharterTierForDeposit('silver_lead', baseRules)).toBe(3);
    expect(getDefaultCharterTierForDeposit('gold', baseRules)).toBe(3);
    expect(
      getDefaultCharterTierForDeposit('gold', { ...baseRules, defaultCharterTierMode: 'all_t1' }),
    ).toBe(1);

    // Ruling #4: Saxon/German (10%+5%) vs Bohemian 1300 (12.5%+10%) Bergregal preset
    const silverMine: MineRecord = {
      ...createDefaultMineRecord({ id: 'm-ag', x: center.x, y: center.y, depositType: 'silver_lead', laborRegime: 'human_full_time' }),
      charterTier: 3,
      assignedFamilies: 100,
    };
    const saxonEval = evaluateMine(silverMine, {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: baseRules,
    });
    const bohemEval = evaluateMine(silverMine, {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: { ...baseRules, bergregalPreset: 'bohemian_1300' },
    });
    // Saxon: 10% + 5% of 17.50 = 2.625 * 100 = 262.5 gp; Bohemian: 12.5% + 10% = 3.9375 * 100 = 393.75 gp
    expect(saxonEval.regalianTotalGp).toBeCloseTo(262.5, 2);
    expect(bohemEval.regalianTotalGp).toBeCloseTo(393.75, 2);
    expect(bohemEval.regalianTotalGp - saxonEval.regalianTotalGp).toBeCloseTo(131.25, 2);

    // Ruling #5: Quarry Transport Friction toggle & 24-mi Town immunity
    const quarryMine: MineRecord = {
      ...createDefaultMineRecord({ id: 'm-quarry', x: center.x, y: center.y, depositType: 'stone_std', laborRegime: 'human_full_time' }),
      charterTier: 1,
      assignedFamilies: 100,
    };
    const landlockedEval = evaluateMine(quarryMine, {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: baseRules,
    });
    expect(landlockedEval.quarryTransportPenaltyApplied).toBe(true);
    expect(landlockedEval.effectiveActiveLrGp).toBe(4); // floor(9 * 0.5)

    const frictionOffEval = evaluateMine(quarryMine, {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: { ...baseRules, enableQuarryTransportFriction: false },
    });
    expect(frictionOffEval.quarryTransportPenaltyApplied).toBe(false);
    expect(frictionOffEval.effectiveActiveLrGp).toBe(9);

    const nearbyTown: SettlementRecord = {
      id: 'stl-town',
      name: 'Stonehaven',
      x: center.x + 10 * BASE_CAL.pixelsPerMile, // 10 miles <= 24 mi
      y: center.y,
      settlementType: 'small_town',
      urbanFamilies: 550,
      marketClassOverride: null,
      isFortified: true,
      source: 'manual',
      tags: [],
      notes: '',
    };
    const townImmunityEval = evaluateMine(quarryMine, {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [nearbyTown],
      features: [],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: baseRules,
    });
    expect(townImmunityEval.quarryTransportPenaltyApplied).toBe(false);
    expect(townImmunityEval.effectiveActiveLrGp).toBe(9);

    // Ruling #6: Woodland Charcoal Sustainability Cap (100 FT / 200 Seasonal in forested hexes)
    hexLayers.hexes6mi['4,4']!.terrain = 'forest';
    const sustainableIron: MineRecord = {
      ...createDefaultMineRecord({ id: 'm-fe-ok', x: center.x, y: center.y, depositType: 'iron', laborRegime: 'human_seasonal' }),
      assignedFamilies: 200, // 200 * 0.5 = 100 FT-eq === cap
    };
    const okCoppice = evaluateMine(sustainableIron, {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      allMines: [sustainableIron],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: baseRules,
    });
    expect(okCoppice.woodlandCoppiceStatus).toBe('sustainable');
    expect(okCoppice.despoilingMonthlyUnits).toBe(0);

    const overCoppice = evaluateMine(
      { ...sustainableIron, assignedFamilies: 240 }, // 120 FT-eq > 100 cap
      {
        hexLayers,
        domains: [domain],
        territories,
        settlements: [],
        features: [],
        allMines: [{ ...sustainableIron, assignedFamilies: 240 }],
        baseConfig: BASE_GRID,
        calibration: BASE_CAL,
        rules: baseRules,
      },
    );
    expect(overCoppice.woodlandCoppiceStatus).toBe('despoiling');
    expect(overCoppice.despoilingMonthlyUnits).toBeGreaterThan(0);

    // Ruling #7: Timeline-aware human hydraulic tech (+2 FT unlocked vs +1 early; Dwarves ALWAYS +4)
    expect(getIndustrialImprovementCap('human_full_time', baseRules)).toBe(2);
    expect(
      getIndustrialImprovementCap('human_full_time', {
        ...baseRules,
        humanHydraulicTechUnlocked: false,
      }),
    ).toBe(1);
    expect(
      getIndustrialImprovementCap('dwarf_bta', {
        ...baseRules,
        humanHydraulicTechUnlocked: false,
      }),
    ).toBe(4);
  });

  it('verifies Borderlands Bergstadt scenario, pooled freedom morale, 0-family no-NaN edge case, and seeded capacity roller', () => {
    const { hexLayers, domain, territories, center } = buildSingleHexWorld({
      terrain: 'mountains',
      lvOverride: 4,
      classification: 'borderlands',
      garrisonRateGp: 3,
    });

    // 200 1/3-serf farmers + 300 Tier 4 Free Silver Miners + 150 urban Bergstadt (selfPaidLiturgies)
    const demo = createDefaultHexDemographics(200);
    demo.whole.secularSerfdom = {
      full_serf: 0,
      two_thirds_serf: 0,
      one_third_serf: 200,
      freeholder: 0,
    };
    hexLayers.hexes6mi['4,4']!.demographics = demo;

    const bergstadt: SettlementRecord = {
      id: 'stl-bergstadt',
      name: 'Silberstadt',
      x: center.x + 12,
      y: center.y + 8,
      settlementType: 'village',
      urbanFamilies: 150,
      marketClassOverride: null,
      isFortified: true,
      source: 'manual',
      selfPaidLiturgies: true,
      tags: [],
      notes: '',
    };

    const silverMine: MineRecord = {
      ...createDefaultMineRecord({
        id: 'min-bergstadt-ag',
        x: center.x,
        y: center.y,
        depositType: 'silver_lead',
        laborRegime: 'human_full_time',
      }),
      charterTier: 4,
      linkedSettlementId: bergstadt.id,
      assignedFamilies: 300,
    };

    const domDemo = computeDomainDemographics(
      [domain],
      territories,
      [bergstadt],
      hexLayers,
      BASE_GRID,
      BASE_CAL,
      DEMO_RULES,
      [silverMine],
      createDefaultMiningRules(),
    ).get(domain.id)!;

    const regional = computeRegionalDemographicsSummary(
      [domain],
      territories,
      [bergstadt],
      hexLayers,
      BASE_GRID,
      BASE_CAL,
      DEMO_RULES,
      [silverMine],
      createDefaultMiningRules(),
    );

    // Zero double-counting: 200 rural + 300 miners + 150 urban = 650 total families
    expect(domDemo.ruralFamilies).toBe(200);
    expect(domDemo.minerFamilies).toBe(300);
    expect(domDemo.urbanFamilies).toBe(150);
    expect(domDemo.totalFamilies).toBe(650);
    expect(regional.totalFamilies).toBe(650);

    // Freedom morale pools 200 (weight 2) + 300 (weight 3) = 1300 / 1500 = 0.8667 -> +2!
    expect(domDemo.freedomMorale.weightedNumerator).toBe(1300);
    expect(domDemo.freedomMorale.weightedDenominator).toBe(1500);
    expect(domDemo.freedomMorale.moraleModifier).toBe(2);

    // Borderlands Bergstadt Campaign XP = 1,500 (miners) + 800 (farmers) + 300 (urban) = 2,600 gp/mo!
    const ledger = computeDomainEconomies({
      domains: [domain],
      territories,
      settlements: [bergstadt],
      features: [],
      hexLayers,
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      demographicRules: DEMO_RULES,
      mines: [silverMine],
      miningRules: createDefaultMiningRules(),
    }).get(domain.id)!;
    expect(ledger.incomeForXpPurposesGp).toBeCloseTo(2600, 2);

    // 0-family mine produces clean zeros, never NaN
    const emptyMine: MineRecord = { ...silverMine, id: 'min-zero', assignedFamilies: 0 };
    const zeroEval = evaluateMine(emptyMine, {
      hexLayers,
      domains: [domain],
      territories,
      settlements: [],
      features: [],
      baseConfig: BASE_GRID,
      calibration: BASE_CAL,
      rules: createDefaultMiningRules(),
    });
    expect(zeroEval.territorialNetCashGp).toBe(0);
    expect(zeroEval.totalXpIncomeGp).toBe(0);
    expect(Number.isNaN(zeroEval.totalEconomicSurplusGp)).toBe(false);

    // Seeded capacity roller is deterministic and preserves 2x Dwarf vs Human scaling
    const r1 = rollMineCapacityAndReserves('silver_lead', 'human_full_time', 4242);
    const r2 = rollMineCapacityAndReserves('silver_lead', 'human_full_time', 4242);
    const rDwarf = rollMineCapacityAndReserves('silver_lead', 'dwarf_bta', 4242);
    expect(r1).toEqual(r2);
    expect(rDwarf.sustainableCapacity).toBe(r1.sustainableCapacity * 2);
  });
});
