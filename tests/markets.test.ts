import { describe, expect, it } from 'vitest';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import {
  createEmptyMultiscaleLayers,
  createDefaultHexRecord,
  hexKey,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import {
  createDefaultHexDemographics,
  createDefaultRaceComposition,
} from '../src/simulation/demographicTypes';
import {
  COMMODITY_BY_ID,
  COMMODITY_CATALOG,
  JJ_P202_ENVIRONMENTAL_DM,
  MARKET_CLASS_DETAILS,
  createDefaultMarketRules,
  sanitizeSettlementMarketData,
} from '../src/simulation/marketTypes';
import {
  computeCommodityPrice,
  computeDynamicSettlementProduction,
  computeMarketImpact,
  computeMineMarketContribution,
  evaluateCampaignMarkets,
  generateRawSettlementDms,
  roundHalfEven,
  supplyDemandToDm,
} from '../src/simulation/markets';
import { createDefaultMineRecord } from '../src/simulation/mining';

function makeSettlement(overrides: Partial<SettlementRecord> = {}): SettlementRecord {
  return {
    id: 'stl-1',
    name: 'Testburg',
    x: 200,
    y: 200,
    settlementType: 'large_town',
    urbanFamilies: 1000,
    marketClassOverride: null,
    isFortified: true,
    source: 'manual',
    tags: [],
    notes: '',
    ...overrides,
  };
}

describe('Stage 13a: ACKS II RAW Market Catalogs, Impact & Pricing', () => {
  it('defines all 29 RR p. 374 merchandise categories and verified Market Class I-VI tables', () => {
    expect(COMMODITY_CATALOG).toHaveLength(29);
    const common = COMMODITY_CATALOG.filter((c) => c.tier === 'common');
    const precious = COMMODITY_CATALOG.filter((c) => c.tier === 'precious');
    expect(common).toHaveLength(19);
    expect(precious).toHaveLength(10);

    // Verify JJ p. 203 Class III road range typo fix (96 mi = 16 hexes, not 18)
    expect(MARKET_CLASS_DETAILS.III.roadRangeMiles).toBe(96);
    expect(MARKET_CLASS_DETAILS.III.roadRangeHexes6Mi).toBe(16);
    expect(MARKET_CLASS_DETAILS.I.baselineCargoSt).toBe(30000);
    expect(MARKET_CLASS_DETAILS.VI.tollCpPerSt).toBe(0);
    expect(MARKET_CLASS_DETAILS.VI.commonTariffPct).toBe(0);

    // Spot check JJ p. 202 Environmental Matrix values
    expect(JJ_P202_ENVIRONMENTAL_DM.grain_vegetables.age_2001_plus).toBe(3);
    expect(JJ_P202_ENVIRONMENTAL_DM.grain_vegetables.river_bank).toBe(-1);
    expect(JJ_P202_ENVIRONMENTAL_DM.precious_metals.age_0_20).toBe(-1.5);
    expect(JJ_P202_ENVIRONMENTAL_DM.gems.age_2001_plus).toBe(2);
  });

  it('computes RR p. 375 banker rounding, step-down class, and RR p. 41 steady trade route overflow', () => {
    expect(roundHalfEven(0.5)).toBe(0);
    expect(roundHalfEven(1.5)).toBe(2);
    expect(roundHalfEven(2.5)).toBe(2);
    expect(roundHalfEven(3.5)).toBe(4);

    // Alakyrum Salt vector: Class I (30,000 st baseline) with 30,000 st cargo => Impact 1 (1,000 st/day salt)
    const alakyrum = computeMarketImpact({
      totalCargoSt: 30000,
      marketClass: 'I',
      urbanFamilies: 20000,
    });
    expect(alakyrum.effectiveMarketClass).toBe('I');
    expect(alakyrum.effectiveImpact).toBe(1);
    expect(COMMODITY_BY_ID.salt.baseStonesByClass.I * alakyrum.effectiveImpact).toBe(1000);

    // Small cargo in Class I steps down market class until impact >= 1
    const smallTrader = computeMarketImpact({
      totalCargoSt: 1000,
      marketClass: 'I',
      urbanFamilies: 25000,
    });
    expect(smallTrader.steppedDownClass).toBe(true);
    expect(smallTrader.effectiveMarketClass).toBe('IV');
    expect(smallTrader.effectiveImpact).toBe(1);

    // RR p. 41 Steady Trade Route: level 6 Venturer (+3 impact) on Class IV impact 9 -> 12 -> overflow -4 & Class III
    const steady = computeMarketImpact({
      totalCargoSt: 9000,
      marketClass: 'IV',
      urbanFamilies: 1000,
      steadyRouteVenturerLevel: 6,
    });
    expect(steady.steadyRouteBonus).toBe(3);
    expect(steady.shiftedUpClassBySteadyRoute).toBe(true);
    expect(steady.effectiveMarketClass).toBe('III');
    expect(steady.effectiveImpact).toBe(8);
  });

  it('enforces configurable price floor & ceiling so extreme RAW rolls never go <= 0 gp/st', () => {
    const rules = createDefaultMarketRules();

    // Salt (0.15 / 0.02) at -13 steps would be -0.11 gp/st without floor; default floor = max(0.02, 0.20*0.15) = 0.03
    const cheapSalt = computeCommodityPrice({
      commodityId: 'salt',
      dm: -6,
      marketClass: 'VI',
      roll4d4Minus10: -6,
      rules,
    });
    expect(cheapSalt.unclampedPriceGp).toBeLessThan(0);
    expect(cheapSalt.clampedByFloor).toBe(true);
    expect(cheapSalt.finalPriceGp).toBe(0.03);

    // Gems (7500 / 750) at -13 steps would be -2,250 gp/st; default floor = 1,500 gp/st
    const cheapGems = computeCommodityPrice({
      commodityId: 'gems',
      dm: -6,
      marketClass: 'VI',
      roll4d4Minus10: -6,
      rules,
    });
    expect(cheapGems.finalPriceGp).toBe(1500);
    expect(cheapGems.clampedByFloor).toBe(true);

    // Ceiling clamp (+10 steps default) vs null unlimited
    const priceyGrain = computeCommodityPrice({
      commodityId: 'grain_vegetables',
      dm: 6,
      marketClass: 'I',
      roll4d4Minus10: 6,
      grainSeasonStep: 1,
      rules,
    });
    expect(priceyGrain.clampedByCeiling).toBe(true);
    expect(priceyGrain.finalPriceGp).toBe(0.22);

    const uncappedGrain = computeCommodityPrice({
      commodityId: 'grain_vegetables',
      dm: 6,
      marketClass: 'I',
      roll4d4Minus10: 6,
      grainSeasonStep: 1,
      rules: { ...rules, priceCeilingSteps: null },
    });
    expect(uncappedGrain.clampedByCeiling).toBe(false);
    expect(uncappedGrain.finalPriceGp).toBe(0.26);
  });

  it('generates deterministic ACKS II RAW DMs (JJ pp. 201-202) with truncated env sums and racial mods', () => {
    const settlement = makeSettlement({
      id: 'stl-dwarf-hold',
      raceComposition: {
        ...createDefaultRaceComposition(),
        humans: 10,
        dwarves: 90,
      },
      market: {
        ageBand: 'age_2001_plus',
        envWaterOverride: 'river_bank',
        envBiomeOverride: 'grasslands',
        envElevationOverride: 'plains',
      },
    });

    const a = generateRawSettlementDms({
      settlement,
      effectiveLv: 6,
      campaignSeed: 'seed-alpha',
    });
    const b = generateRawSettlementDms({
      settlement,
      effectiveLv: 6,
      campaignSeed: 'seed-alpha',
    });
    expect(a.byCommodity).toEqual(b.byCommodity);
    expect(a.racialProfile).toBe('dwarf');
    // Grain env raw sum: +3 (2001+) + -1 (river) + -1 (grasslands) + -0.5 (plains) = +0.5 -> trunc = 0
    expect(a.byCommodity.grain_vegetables.envRawSum).toBe(0.5);
    expect(a.byCommodity.grain_vegetables.envMod).toBe(0);
    // Dwarf racial modifiers: -2 common_metal, +2 grain_vegetables
    expect(a.byCommodity.common_metal.racialMod).toBe(-2);
    expect(a.byCommodity.grain_vegetables.racialMod).toBe(2);
  });
});

describe('Stage 13a: Optional C1028 Sub-Module A Production-to-Market Bridge', () => {
  it('matches Python-verified TC1–TC4 equilibrium benchmarks (docs/MARKETS_AND_DYNAMIC_TRADE.md §5.1)', () => {
    const rules = createDefaultMarketRules();

    // TC1 Balanced County (Cl.IV): 1,000 urban / 8,000 rural (50/20/20/10 at LV 6)
    const tc1 = computeDynamicSettlementProduction({
      urbanFamilies: 1000,
      hinterlandHexes: [
        { terrain: 'farmland', ruralFamilies: 4000, effectiveLv: 6, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
        { terrain: 'plains', ruralFamilies: 1600, effectiveLv: 6, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
        { terrain: 'forest', ruralFamilies: 1600, effectiveLv: 6, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
        { terrain: 'hills', ruralFamilies: 800, effectiveLv: 6, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
      ],
      mines: [],
      hasCoast: false,
      hasRiver: false,
      rules,
    });
    for (const balancedGood of [
      'grain_vegetables',
      'beer_ale',
      'pottery',
      'common_wood',
      'wine_spirits',
      'oils_sauces',
      'preserved_meat',
      'textiles',
      'clothing',
      'tools',
      'armor_weapons',
    ] as const) {
      expect(tc1.dm[balancedGood]).toBe(0);
    }

    // TC2 Freie Bergstadt (Cl.IV): 500 urban / 2,600 rural (2 forest hexes) / 300 human FT miners
    const tc2 = computeDynamicSettlementProduction({
      urbanFamilies: 500,
      hinterlandHexes: [
        { terrain: 'forest', ruralFamilies: 1200, effectiveLv: 5, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
        { terrain: 'forest', ruralFamilies: 800, effectiveLv: 5, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
        { terrain: 'hills', ruralFamilies: 600, effectiveLv: 4, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
      ],
      mines: [
        { depositType: 'iron', laborRegime: 'human_full_time', assignedFamilies: 150 },
        { depositType: 'silver_lead', laborRegime: 'human_full_time', assignedFamilies: 150 },
      ],
      hasCoast: false,
      hasRiver: false,
      woodlandSustainableCap: 100,
      rules,
    });
    expect(tc2.dm.common_metal).toBe(-4);
    expect(tc2.dm.precious_metals).toBe(-3);
    expect(tc2.dm.armor_weapons).toBe(-1);
    expect(tc2.excessSmelterFtEquiv).toBe(100);
    expect(tc2.dm.common_wood).toBe(1);
    expect(tc2.dm.grain_vegetables).toBe(4);
    expect(tc2.dm.salt).toBe(4);

    // TC3 Coastal Cloth Port (Cl.II): 6,000 urban / 28,000 rural (coast + river, cloth_town)
    const tc3 = computeDynamicSettlementProduction({
      urbanFamilies: 6000,
      hinterlandHexes: [
        { terrain: 'farmland', ruralFamilies: 16000, effectiveLv: 8, hasRiver: true, hasMaritimeAccess: false, weight: 1 },
        { terrain: 'plains', ruralFamilies: 8000, effectiveLv: 7, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
        { terrain: 'forest', ruralFamilies: 4000, effectiveLv: 6, hasRiver: false, hasMaritimeAccess: true, weight: 1 },
      ],
      mines: [],
      hasCoast: true,
      hasRiver: true,
      craftSpecialization: 'cloth_town',
      rules,
    });
    expect(tc3.dm.clothing).toBe(-4);
    expect(tc3.dm.textiles).toBe(-3);
    expect(tc3.dm.salt).toBe(-3);
    expect(tc3.dm.preserved_fish).toBe(-3);
    expect(tc3.dm.common_wood).toBe(4);

    // TC4 Dwarven Vault (Cl.IV): 500 urban / 200 rural / 400 dwarf miners, 100% dwarf
    const tc4 = computeDynamicSettlementProduction({
      urbanFamilies: 500,
      hinterlandHexes: [
        { terrain: 'mountains', ruralFamilies: 200, effectiveLv: 4, hasRiver: false, hasMaritimeAccess: false, weight: 1 },
      ],
      mines: [
        { depositType: 'iron', laborRegime: 'dwarf_bta', assignedFamilies: 200 },
        { depositType: 'gold', laborRegime: 'dwarf_bta', assignedFamilies: 200 },
      ],
      hasCoast: false,
      hasRiver: false,
      dwarvesPct: 100,
      rules,
    });
    expect(tc4.dm.common_metal).toBe(-4);
    expect(tc4.dm.precious_metals).toBe(-4);
    expect(tc4.dm.armor_weapons).toBe(-3);
    expect(tc4.dm.tools).toBe(-2);
    expect(tc4.dm.grain_vegetables).toBe(4);
    expect(tc4.dm.common_wood).toBe(4);
  });

  it('conserves 100% value on Stage 9 mine conversions and isolates quarry building_stone from the 29 goods', () => {
    // Silver-lead (25 gp/fam dwarf * 0.70 human FT = 17.5 gp/fam) splits 2/3 precious + 1/3 common
    const ag = computeMineMarketContribution({
      depositType: 'silver_lead',
      laborRegime: 'human_full_time',
      assignedFamilies: 100,
    });
    const reconValueGp =
      (ag.valueEquivByCommodity.precious_metals ?? 0) * COMMODITY_BY_ID.precious_metals.basePriceGp +
      (ag.valueEquivByCommodity.common_metal ?? 0) * COMMODITY_BY_ID.common_metal.basePriceGp;
    expect(reconValueGp).toBeCloseTo(ag.grossMonthlyGp, 6);
    expect(ag.buildingStoneSt).toBe(0);

    // Rock salt forbids seasonal labor (0 output)
    const saltSeas = computeMineMarketContribution({
      depositType: 'rock_salt',
      laborRegime: 'human_seasonal',
      assignedFamilies: 100,
    });
    expect(saltSeas.grossMonthlyGp).toBe(0);
    expect(saltSeas.valueEquivByCommodity.salt ?? 0).toBe(0);

    // Quarry routes exclusively to building_stone pseudo-good (never pollutes 29 trade commodities)
    const quarry = computeMineMarketContribution({
      depositType: 'stone_std',
      laborRegime: 'dwarf_bta',
      assignedFamilies: 1,
    });
    expect(Object.keys(quarry.valueEquivByCommodity)).toHaveLength(0);
    expect(quarry.buildingStoneSt).toBeCloseTo(1588.8889, 2);

    // Zero-demand guard never produces NaN
    expect(
      supplyDemandToDm({
        supplySt: 100,
        demandSt: 0,
        elasticity: -0.73,
        beta: 0.45,
        dmMin: -4,
        dmMax: 4,
      }),
    ).toEqual({ dm: 0, ratio: 1.0 });
  });

  it('conserves rural families without double-counting across Voronoi and Gravity catchments', () => {
    const baseConfig = ARRAT_DEFAULT_HEX_GRID;
    const calibration = ARRAT_DEFAULT_CALIBRATION;
    const ptA = hexToImagePoint({ q: 0, r: 0 }, baseConfig, calibration);
    const ptB = hexToImagePoint({ q: 2, r: 0 }, baseConfig, calibration);

    const sA = makeSettlement({ id: 'stl-a', name: 'Alpha', x: ptA.x, y: ptA.y, urbanFamilies: 1000 });
    const sB = makeSettlement({ id: 'stl-b', name: 'Beta', x: ptB.x, y: ptB.y, urbanFamilies: 1000 });

    const hexLayers = createEmptyMultiscaleLayers();
    for (const coord of [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
      { q: 2, r: 0 },
    ]) {
      hexLayers.hexes6mi[hexKey(coord)] = {
        ...createDefaultHexRecord(coord),
        terrain: 'farmland',
        civilized: true,
        demographics: createDefaultHexDemographics(500),
      };
    }

    const mine = {
      ...createDefaultMineRecord({
        id: 'min-1',
        name: 'Quarry Alpha',
        x: ptA.x,
        y: ptA.y,
        depositType: 'stone_std',
        laborRegime: 'human_full_time',
      }),
      assignedFamilies: 10,
    };

    for (const catchmentMode of ['voronoi', 'gravity'] as const) {
      const res = evaluateCampaignMarkets({
        settlements: [sA, sB],
        hexLayers,
        features: [],
        mines: [mine],
        baseConfig,
        calibration,
        marketRules: {
          ...createDefaultMarketRules(),
          dynamicMarketsEnabled: true,
          catchmentMode,
        },
      });
      const totalRural =
        (res.bySettlementId.get('stl-a')?.catchment.assignedRuralFamilies ?? 0) +
        (res.bySettlementId.get('stl-b')?.catchment.assignedRuralFamilies ?? 0);
      expect(totalRural).toBe(1500);
      // Quarry building stone appears only on its assigned settlement, never double-counted
      const totalStone =
        (res.bySettlementId.get('stl-a')?.catchment.buildingStoneSupplySt ?? 0) +
        (res.bySettlementId.get('stl-b')?.catchment.buildingStoneSupplySt ?? 0);
      expect(totalStone).toBeGreaterThan(10000);
    }
  });

  it('prevents 0-family fortified keeps from swallowing nearby rural hexes or mines and enforces Gems Class V/VI gating & GM overrides', () => {
    const baseConfig = ARRAT_DEFAULT_HEX_GRID;
    const calibration = ARRAT_DEFAULT_CALIBRATION;
    const ptFort = hexToImagePoint({ q: 0, r: 0 }, baseConfig, calibration);
    const ptTown = hexToImagePoint({ q: 1, r: 0 }, baseConfig, calibration);

    const fort = makeSettlement({
      id: 'stl-fort',
      name: 'Border Keep',
      x: ptFort.x,
      y: ptFort.y,
      settlementType: 'hamlet',
      urbanFamilies: 0,
      isFortified: true,
      market: { dmOverrides: { gems: 1 } },
    });
    const town = makeSettlement({
      id: 'stl-town',
      name: 'Market Town',
      x: ptTown.x,
      y: ptTown.y,
      settlementType: 'large_village',
      urbanFamilies: 300,
      isFortified: false,
      market: { dmOverrides: { gems: -2, salt: 8 } },
    });

    const hexLayers = createEmptyMultiscaleLayers();
    hexLayers.hexes6mi[hexKey({ q: 0, r: 0 })] = {
      ...createDefaultHexRecord({ q: 0, r: 0 }),
      terrain: 'farmland',
      civilized: true,
      demographics: createDefaultHexDemographics(400),
    };

    const ironMine = {
      ...createDefaultMineRecord({
        id: 'min-fort',
        name: 'Keep Iron',
        x: ptFort.x,
        y: ptFort.y,
        depositType: 'iron',
        laborRegime: 'human_full_time',
      }),
      assignedFamilies: 50,
    };

    const res = evaluateCampaignMarkets({
      settlements: [fort, town],
      hexLayers,
      features: [],
      mines: [ironMine],
      baseConfig,
      calibration,
      marketRules: { ...createDefaultMarketRules(), dynamicMarketsEnabled: true },
    });

    // 0-family keep does NOT capture hex (0,0) or the iron mine; Market Town receives all 400 rural fam + mine
    expect(res.bySettlementId.get('stl-fort')?.catchment.assignedRuralFamilies).toBe(0);
    expect(res.bySettlementId.get('stl-fort')?.catchment.assignedMineCount).toBe(0);
    expect(res.bySettlementId.get('stl-town')?.catchment.assignedRuralFamilies).toBe(400);
    expect(res.bySettlementId.get('stl-town')?.catchment.assignedMineCount).toBe(1);

    // Gems Class VI w/ |DM| < 2 is gated unavailable; Class V w/ DM -2 is available; GM override ±8 takes precedence
    expect(res.bySettlementId.get('stl-fort')?.commodities.gems.gemsDmGatedUnavailable).toBe(true);
    expect(res.bySettlementId.get('stl-town')?.commodities.gems.gemsDmGatedUnavailable).toBe(false);
    expect(res.bySettlementId.get('stl-town')?.commodities.salt.effectiveDm).toBe(8);
    expect(res.bySettlementId.get('stl-town')?.commodities.salt.source).toBe('override');
    expect(Object.is(sanitizeSettlementMarketData({ dmOverrides: { salt: -0 } })?.dmOverrides?.salt, 0)).toBe(true);
  });
});

describe('Stage 13a: Backwards-Compatible v11 Save Persistence', () => {
  it('loads legacy v11 saves without marketRules/settlement.market and round-trips Stage 13a overrides losslessly', () => {
    const legacyDoc = createInitialCampaignDocument({
      settlements: [makeSettlement({ id: 'stl-legacy', name: 'Oldtown' })],
    });
    // Simulate a pre-Stage-13a v11 save file lacking marketRules and settlement.market
    const rawObj = JSON.parse(serializeCampaignDocument(legacyDoc)) as Record<string, unknown>;
    delete rawObj.marketRules;
    const migrated = parseAndMigrateCampaignDocument(JSON.stringify(rawObj));
    expect(migrated.schemaVersion).toBe(11);
    expect(migrated.marketRules?.dynamicMarketsEnabled).toBe(false);
    expect(migrated.marketRules?.catchmentMode).toBe('voronoi');
    expect(migrated.settlements[0]?.market).toBeUndefined();

    // Round-trip non-default marketRules & settlement market overrides
    const updatedDoc = createInitialCampaignDocument({
      marketRules: {
        ...createDefaultMarketRules(),
        dynamicMarketsEnabled: true,
        catchmentMode: 'gravity',
        priceCeilingSteps: null,
        marketSeed: 'arrat-1028',
      },
      settlements: [
        makeSettlement({
          id: 'stl-port',
          name: 'Saltport',
          market: {
            ageBand: 'age_1001_2000',
            craftSpecialization: 'cloth_town',
            dmOverrides: { salt: -3, spices: 4 },
          },
        }),
      ],
    });

    const parsed = parseAndMigrateCampaignDocument(serializeCampaignDocument(updatedDoc));
    expect(parsed.marketRules?.dynamicMarketsEnabled).toBe(true);
    expect(parsed.marketRules?.catchmentMode).toBe('gravity');
    expect(parsed.marketRules?.priceCeilingSteps).toBeNull();
    expect(parsed.marketRules?.marketSeed).toBe('arrat-1028');
    expect(parsed.settlements[0]?.market?.ageBand).toBe('age_1001_2000');
    expect(parsed.settlements[0]?.market?.craftSpecialization).toBe('cloth_town');
    expect(parsed.settlements[0]?.market?.dmOverrides).toEqual({ salt: -3, spices: 4 });

    // Empty market data sanitizes to undefined (no JSON bloat)
    expect(sanitizeSettlementMarketData({ ageBand: 'age_101_1000', craftSpecialization: 'none' })).toBeUndefined();
  });
});
