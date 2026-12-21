import { describe, expect, it } from 'vitest';
import { traceHexRoad, type HexRoadRecord } from '../src/campaign/hexRoads';
import { hexToImagePoint } from '../src/geometry/hexGrid';
import {
  createEmptyMultiscaleLayers,
  hexKey,
} from '../src/campaign/hexData';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
} from '../src/simulation/demographicTypes';
import { computeRegionalDemographicsSummary } from '../src/simulation/demographics';
import { createDefaultHexLandValueData } from '../src/simulation/economyTypes';
import { createDefaultMiningRules } from '../src/simulation/miningTypes';
import { arratGrid, geometry, makeHex, makeSettlement } from './fixtures';
import {
  COMMODITY_BY_ID,
  COMMODITY_CATALOG,
  createDefaultCampaignMarketState,
  getJjLandValuePickCounts,
  JJ_P202_ENVIRONMENTAL_DM,
  sanitizeSettlementMarketData,
  type MarketStartingProfile,
  createDefaultMarketRules,
  createDefaultTradeRouteRecord,
  type CommodityId,
} from '../src/simulation/marketTypes';
import {
  advanceSettlementShockStateByOneMonth,
  computeBlockadeCommodityShock,
  evaluateAnnualHarvestCarryover,
  getCampaignSeasonInfo,
  getMoraleSupplyMultiplier,
  rollAnnualHarvest,
} from '../src/simulation/marketMonthly';
import {
  MERCHANT_TRANSPORT_BY_ID,
  evaluateMerchantTradeTrip,
  scanBestTradeOpportunities,
} from '../src/simulation/tradeCalculator';
import {
  computeCommodityPrice,
  computeDynamicSettlementProduction,
  computeMarketImpact,
  computeStartingMarketDms,
  rollMarketLandPicks,
  generateRawSettlementDms,
  evaluateCampaignMarkets,
  roundHalfEven,
} from '../src/simulation/markets';
import {
  applyRawTradeRouteEqualization,
  computeDynamicTradeFlows,
  computeImportTariffGpPerSt,
  computeTradeRouteDistanceMiles,
  evaluateTradeRouteValidation,
  getFreightRateGpPerStMi,
  type TradeRouteEndpointInfo,
} from '../src/simulation/tradeRoutes';
import { previewMarketInitialization, startingMarketOrder } from '../src/simulation/marketInitialization';
import { createDefaultMineRecord } from '../src/simulation/mining';

describe('Market impact and prices', () => {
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

    // The Class IV base cap applies before the route bonus. A single route can
    // never turn a Class IV town into a Class I market by bringing extra cargo.
    const oversized = computeMarketImpact({
      totalCargoSt: 30000, marketClass: 'IV', urbanFamilies: 1000, steadyRouteVenturerLevel: 6,
    });
    expect(oversized.effectiveMarketClass).toBe('III');
    expect(oversized.baseImpact).toBe(10);
    expect(oversized.effectiveImpact).toBe(9);
  });

  it('defaults to Pure RAW unclamped pricing and applies optional price floor and ceiling when configured', () => {
    const rawRules = createDefaultMarketRules();
    expect(rawRules).toMatchObject({
      dynamicMarketsEnabled: false,
      transportCostPreset: 'rr_20_5_1',
      priceFloorPct: null,
      priceCeilingSteps: null,
      freightWeightMode: 'value_equiv',
      enableFiscalMarketFeedback: false,
      enableBuildingStonePseudoGood: true,
    });
    const clampedRules = { ...rawRules, priceFloorPct: 0.2, priceCeilingSteps: 10 };

    expect(COMMODITY_CATALOG).toHaveLength(29);
    // Pure RAW leaves extreme rolls unclamped
    expect(
      computeCommodityPrice({
        commodityId: 'salt', dm: -6, marketClass: 'VI', roll4d4Minus10: -6, rules: rawRules,
      }),
    ).toMatchObject({ priceFloorGp: null, clampedByFloor: false });

    // Optional 20% floor protects every commodity from <= 0 gp/st
    for (const { id } of COMMODITY_CATALOG) {
      const cheap = computeCommodityPrice({
        commodityId: id, dm: -6, marketClass: 'VI', roll4d4Minus10: -6, rules: clampedRules,
      });
      expect(cheap.finalPriceGp, id).toBeGreaterThan(0);
      if (id === 'salt' || id === 'gems') {
        expect(cheap.unclampedPriceGp).toBeLessThan(0);
        expect(cheap.clampedByFloor).toBe(true);
        expect(cheap.finalPriceGp).toBe(id === 'salt' ? 0.03 : 1500);
      }
    }
    const grain = {
      commodityId: 'grain_vegetables', dm: 6, marketClass: 'I', roll4d4Minus10: 6, grainSeasonStep: 1,
    } as const;
    expect(computeCommodityPrice({ ...grain, rules: clampedRules })).toMatchObject({
      clampedByCeiling: true, finalPriceGp: 0.22,
    });
    expect(computeCommodityPrice({ ...grain, rules: rawRules })).toMatchObject({
      clampedByCeiling: false, finalPriceGp: 0.26,
    });
  });
});

describe('Dynamic production', () => {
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
});

describe('Campaign market accounting', () => {
  const origin = hexToImagePoint({ q: 0, r: 0 }, ...arratGrid);
  const east = hexToImagePoint({ q: 1, r: 0 }, ...arratGrid);
  const town = makeSettlement('town', origin.x, origin.y, 1000, { settlementType: 'large_town' });
  const neighbor = { ...town, ...east, id: 'neighbor' };
  const marketRules = { ...createDefaultMarketRules(), dynamicMarketsEnabled: true };
  const world = { ...geometry, features: [], mines: [], settlements: [town], marketRules };

  it('matches the regional ledger across non-nested grids in both map orientations', () => {
    const hexLayers = createEmptyMultiscaleLayers();
    for (const q of [-1, 0, 1]) {
      hexLayers.hexes6mi[hexKey({ q, r: 0 })] = makeHex(q, 0, {
        terrain: 'plains', demographics: createDefaultHexDemographics(351 + q),
      });
    }
    const split = createDefaultHexDemographics();
    split.halfOverrides = {
      axis: 'horizontal', negative: createDefaultRuralProfile(11), positive: createDefaultRuralProfile(101),
    };
    hexLayers.hexes3mi['1,0'] = makeHex(1, 0, { demographics: split });
    hexLayers.hexes1mi['3,1'] = makeHex(3, 1, { demographics: createDefaultHexDemographics(7) });
    hexLayers.hexes1mi['-2,0'] = makeHex(-2, 0, { demographics: createDefaultHexDemographics(0) });
    for (const orientation of ['flat-top', 'pointy-top'] as const) {
      const baseConfig = { ...geometry.baseConfig, orientation };
      const ledger = computeRegionalDemographicsSummary(
        [], [], [town, neighbor], hexLayers, baseConfig, geometry.calibration, createDefaultDemographicRules(),
      );
      for (const catchmentMode of ['voronoi', 'gravity'] as const) {
        const markets = evaluateCampaignMarkets({
          ...world, settlements: [town, neighbor], hexLayers, baseConfig,
          marketRules: { ...marketRules, catchmentMode },
        });
        const total = [...markets.bySettlementId.values()].reduce(
          (sum, market) => sum + market.catchment.assignedRuralFamilies, 0,
        );
        expect(total).toBeCloseTo(ledger.ruralFamilies, 8);
      }
    }
  });

  it('retains fractional gravity shares and honors a zero land value override', () => {
    const hexLayers = createEmptyMultiscaleLayers();
    hexLayers.hexes6mi['0,0'] = makeHex(0, 0, {
      terrain: 'farmland', demographics: createDefaultHexDemographics(1),
      landValue: { ...createDefaultHexLandValueData(), landValueOverride: 0 },
    });
    const markets = evaluateCampaignMarkets({
      ...world, hexLayers, settlements: [town, { ...neighbor, ...origin }],
      marketRules: { ...marketRules, catchmentMode: 'gravity' },
    });
    expect(markets.bySettlementId.size).toBe(2);
    for (const market of markets.bySettlementId.values()) {
      expect(market.catchment.assignedRuralFamilies).toBe(0.5);
      expect(market.commodities.grain_vegetables.monthlySupplySt).toBe(0);
      expect(market.commodities.common_wood.monthlySupplySt).toBeGreaterThan(0);
    }
  });

  it('uses the active charter link and the campaign human mining multiplier, including seasonal work', () => {
    const hexLayers = createEmptyMultiscaleLayers();
    const mine = {
      ...createDefaultMineRecord({ ...origin, id: 'mine', depositType: 'iron', laborRegime: 'human_full_time' }),
      charterTier: 4 as const, linkedSettlementId: neighbor.id, assignedFamilies: 10,
    };
    const miningRules = { ...createDefaultMiningRules(), humanGrossMultiplier: 0.8 };
    const params = { ...world, hexLayers, miningRules, mines: [mine] };
    const linked = evaluateCampaignMarkets({ ...params, settlements: [town, { ...neighbor, urbanFamilies: 50 }] });
    const local = linked.bySettlementId.get(neighbor.id)!;
    expect(local.catchment.assignedMineCount).toBe(1);
    expect(local.commodities.common_metal.physicalMiningSt).toBeCloseTo(6.25 * 10 * 0.8);

    // A defunct charter must not divert production to an empty keep.
    const empty = { ...neighbor, urbanFamilies: 0, isFortified: true };
    const larger = { ...town, id: 'larger', urbanFamilies: 1200 };
    const stale = evaluateCampaignMarkets({ ...params, settlements: [town, larger, empty] });
    expect(stale.bySettlementId.get(larger.id)!.catchment.assignedMineCount).toBe(1);

    const disabled = evaluateCampaignMarkets({
      ...params, settlements: [town, neighbor],
      miningRules: { ...miningRules, enableBergrechtCharters: false },
      mines: [{ ...mine, laborRegime: 'human_seasonal' }],
    });
    expect(disabled.bySettlementId.get(neighbor.id)!.catchment.assignedMineCount).toBe(0);
    expect(disabled.bySettlementId.get(town.id)!.commodities.common_metal.physicalMiningSt)
      .toBeCloseTo(6.25 * 10 * 0.8 * 0.5);
  });

  it('preserves market overrides and deterministic rolls when upgrading a pre-market v11 save', () => {
    const raw = JSON.parse(serializeCampaignDocument(createInitialCampaignDocument({ settlements: [town] })));
    delete raw.marketRules;
    const doc = parseAndMigrateCampaignDocument(JSON.stringify(raw));
    expect(doc.marketRules).toMatchObject({ dynamicMarketsEnabled: false, catchmentMode: 'voronoi' });
    expect(doc.settlements[0]?.market).toBeUndefined();

    doc.settlements[0]!.market = {
      ageBand: 'age_1001_2000', craftSpecialization: 'cloth_town', dmOverrides: { salt: -3, spices: 4 },
    };
    const rolls = (campaign: typeof doc) => evaluateCampaignMarkets({
      ...world, settlements: campaign.settlements, hexLayers: createEmptyMultiscaleLayers(),
      marketRules: campaign.marketRules,
    }).bySettlementId.get(town.id)!.rawEnv;

    for (const marketSeed of ['arrat-1028', '', '  winter  ', 'a'.repeat(90)]) {
      doc.marketRules = { ...marketRules, catchmentMode: 'gravity', priceCeilingSteps: null, marketSeed };
      const before = rolls(doc);
      const saved = parseAndMigrateCampaignDocument(serializeCampaignDocument(doc));
      expect(saved.marketRules).toMatchObject({
        dynamicMarketsEnabled: true, catchmentMode: 'gravity', priceCeilingSteps: null,
      });
      expect(saved.settlements[0]?.market).toEqual(doc.settlements[0]!.market);
      expect(rolls(saved), marketSeed).toEqual(before);
    }
  });
});

describe('Guided JJ Step 7 initialization', () => {
  it('reviews all environmental columns, exact land picks and racial adjustments, retaining legacy rolls', () => {
    expect([3, 4, 5, 6, 7, 8, 9].map(v => {
      const { plusCount, minusCount } = getJjLandValuePickCounts(v);
      return [plusCount, minusCount];
    })).toEqual([[6, 1], [4, 1], [2, 1], [1, 1], [1, 2], [1, 4], [1, 6]]);
    const settlement = makeSettlement('Saltport', 0, 0, 500);
    const legacy = generateRawSettlementDms({ settlement, campaignSeed: 'step7' });
    const roll = rollMarketLandPicks(legacy.seedUsed, 6);
    expect(roll).toEqual({ positivePicks: legacy.startingProfile.positivePicks, negativePicks: legacy.startingProfile.negativePicks });
    const profile: MarketStartingProfile = {
      ...legacy.startingProfile, ageBand: 'age_0_20', waterSources: ['sea_coast', 'river_bank'],
      biomes: ['forest', 'grasslands'], elevation: 'hills', racialProfile: 'dwarf',
      landRevenue: 8, positivePicks: ['grain_vegetables'],
      negativePicks: ['salt', 'salt', 'common_metal', 'gems'],
    };
    const generated = computeStartingMarketDms(profile);
    for (const meta of COMMODITY_CATALOG) {
      const row = JJ_P202_ENVIRONMENTAL_DM[meta.id];
      const b = generated.byCommodity[meta.id];
      expect(b.envRawSum).toBe(row.age_0_20 + row.sea_coast + row.river_bank + row.forest + row.grasslands + row.hills);
      expect(b.baseRoll).toBe(legacy.byCommodity[meta.id].baseRoll);
      expect(b.baseRoll + b.envMod).toBe(Math.trunc(b.baseRoll + b.envRawSum) || 0);
      expect(b.total).toBe(b.baseRoll + b.envMod + b.lvMod + b.racialMod);
    }
    expect(generated.byCommodity.salt.lvMod).toBe(-2);
    expect(generated.byCommodity.grain_vegetables).toMatchObject({ lvMod: 1, racialMod: 2 });
    expect(generated.byCommodity.common_metal.racialMod).toBe(-2);
    // Opposite signs on a fractional environmental sum need truncation after adding 7A.
    expect(Object.values(generated.byCommodity).some(b => b.envMod !== Math.trunc(b.envRawSum))).toBe(true);
    expect(sanitizeSettlementMarketData({ startingProfile: { ...profile, negativePicks: [] } })).toBeUndefined();
    expect(sanitizeSettlementMarketData({ startingProfile: { ...profile, waterSources: ['river_bank', 'river_bank'] } })?.startingProfile?.waterSources).toEqual(['river_bank']);
  });

  it('previews the complete trade cascade, persists the inputs and re-equalizes from the same baseline on closure', () => {
    const settlements = [ ['C', 4, 250], ['B', 2, 250], ['A', 0, 1000], ['Hamlet', 1, 10] ].map(([id, q, fam]) => {
      const pt = hexToImagePoint({ q: Number(q), r: 0 }, ...arratGrid);
      return makeSettlement(String(id), pt.x, pt.y, Number(fam), { marketClassOverride: id === 'A' ? 'IV' : 'VI' });
    });
    settlements[0]!.market = { dmOverrides: { salt: -8 }, marketNotes: 'Keep me' };
    const road: HexRoadRecord = { id: 'main-road', mode: 'trail', isActive: true, resolution: 6,
      hexes: traceHexRoad([{ q: 0, r: 0 }, { q: 4, r: 0 }]) };
    const base = { ...geometry, hexLayers: createEmptyMultiscaleLayers(), features: [], mines: [], hexRoads: [road] };
    const current = evaluateCampaignMarkets({ ...base, settlements });
    const ordered = startingMarketOrder(current);
    expect(ordered.map(m => m.settlementId)).toEqual(['A', 'B', 'C']);
    const profiles = new Map(ordered.map(m => [m.settlementId, { ...m.rawEnv.startingProfile, seed: m.settlementId + '-guided' }]));
    profiles.set('A', { ...profiles.get('A')!, landRevenue: 3, positivePicks: Array(6).fill('salt'), negativePicks: ['gems'] });
    const preview = previewMarketInitialization(current, profiles);
    expect(Array.from(preview.appliedByRouteId.keys()).map(id => {
      const route = current.tradeRoutesById.get(id)!.route;
      return [route.fromSettlementId, route.toSettlementId];
    })).toEqual([['A', 'B'], ['A', 'C'], ['B', 'C']]);

    const committed = settlements.map(s => profiles.has(s.id) ? { ...s, market: { ...s.market, startingProfile: profiles.get(s.id) } } : s);
    const doc = parseAndMigrateCampaignDocument(serializeCampaignDocument(createInitialCampaignDocument({ settlements: committed, hexRoads: [road] })));
    expect(doc.schemaVersion).toBe(11);
    expect(doc.settlements.find(s => s.id === 'C')!.market).toMatchObject({ startingProfile: profiles.get('C'), marketNotes: 'Keep me', dmOverrides: { salt: -8 } });
    expect(doc.settlements.find(s => s.id === 'Hamlet')!.market).toBeUndefined();
    const evaluated = evaluateCampaignMarkets({ ...base, settlements: doc.settlements });
    const closed = evaluateCampaignMarkets({ ...base, settlements: doc.settlements, hexRoads: [{ ...road, isActive: false }],
      marketRules: { ...createDefaultMarketRules(), marketSeed: 'different campaign seed' } });
    for (const id of profiles.keys()) {
      for (const c of COMMODITY_CATALOG) {
        expect(evaluated.bySettlementId.get(id)!.commodities[c.id].rawDm)
          .toBe(preview.postTradeRawDmBySettlement.get(id)![c.id]);
        expect(closed.bySettlementId.get(id)!.commodities[c.id].rawDm)
          .toBe(preview.preTradeRawDms.get(id)![c.id]);
      }
    }
    expect(evaluated.bySettlementId.get('C')!.commodities.salt.effectiveDm).toBe(-8);
  });
});

describe('Trade routes and Sub-Module B flows', () => {
  const zeroDms = (): Record<CommodityId, number> => {
    const out = {} as Record<CommodityId, number>;
    for (const c of COMMODITY_CATALOG) out[c.id] = 0;
    return out;
  };

  it('trades over the shortest open road or trail within mutual range and never duplicates a direct link', () => {
    const a = hexToImagePoint({ q: 0, r: 0 }, ...arratGrid);
    const b = hexToImagePoint({ q: 3, r: 0 }, ...arratGrid);
    const city = makeSettlement('City', a.x + 1, a.y, 3500, { marketClassOverride: 'III' });
    const ford = makeSettlement('Ford', b.x, b.y, 90, { marketClassOverride: 'VI' });
    const base = { ...geometry, settlements: [ford, city], hexLayers: createEmptyMultiscaleLayers(), features: [], mines: [] };
    const road = (id: string, cells: [number, number][], mode: 'trail' | 'road' = 'road'): HexRoadRecord => ({
      id, mode, resolution: 6, isActive: true, hexes: traceHexRoad(cells.map(([q, r]) => ({ q, r }))),
    });
    const west = road('west', [[0, 0], [1, 0]]);
    const trail = road('trail', [[3, 0], [1, 0]], 'trail');
    const detour = road('detour', [[1, 0], [1, 1], [2, 1], [3, 0]]);
    const long = road('long', [[1, 0], [1, 2], [3, 0]]);
    const result = evaluateCampaignMarkets({ ...base, hexRoads: [detour, west, trail] });
    expect(result.tradeRoutesById.size).toBe(1);
    const auto = [...result.tradeRoutesById.values()][0]!;
    expect(auto).toMatchObject({ isAutomatic: true, route: { mode: 'trail' }, validation: { bindingRangeMiles: 24 } });
    expect(auto.validation.distanceMiles).toBeCloseTo(18);
    expect(auto.rawEqualization).not.toBeNull();
    expect(result.bySettlementId.get(city.id)!.connectedRouteIds).toEqual([auto.route.id]);

    const closed = { ...trail, isActive: false };
    const fallback = evaluateCampaignMarkets({ ...base, hexRoads: [west, closed, detour] }).tradeRoutesById.get(auto.route.id)!;
    expect(fallback.validation.distanceMiles).toBeCloseTo(24);
    expect(fallback.route.mode).toBe('road');
    expect(fallback.polyline).toContainEqual(hexToImagePoint({ q: 1, r: 1 }, ...arratGrid));
    expect(evaluateCampaignMarkets({ ...base, hexRoads: [west, long] }).tradeRoutesById.size).toBe(0);

    const direct = { ...createDefaultTradeRouteRecord({ id: 'direct', fromSettlementId: ford.id, toSettlementId: city.id }),
      riskPct: 0.1, distanceMilesOverride: 18 };
    const hexRoads = [trail, west];
    const mapped = evaluateCampaignMarkets({ ...base, hexRoads, tradeRoutes: [direct] });
    expect([...mapped.tradeRoutesById.keys()]).toEqual(['direct']);
    const parallel = evaluateCampaignMarkets({ ...base, hexRoads, tradeRoutes: [{ ...direct, distanceMilesOverride: 21 }] });
    expect(parallel.tradeRoutesById.get('direct')!.rawEqualization).toBeNull();
    expect(parallel.tradeRoutesById.get(auto.route.id)!.rawEqualization).not.toBeNull();
    const river = evaluateCampaignMarkets({ ...base, hexRoads, tradeRoutes: [{ ...direct, mode: 'river' }] });
    expect(river.tradeRoutesById.size).toBe(2);
    expect([...river.tradeRoutesById.values()].filter(e => e.rawEqualization)).toHaveLength(1);
  });

  it('joins mapped roads at crossings, measures partial overrides and never infers overland hops from water or proximity', () => {
    const base = {
      ...geometry, calibration: { ...geometry.calibration, pixelsPerMile: 10 },
      settlements: [makeSettlement('A', 0, 0, 100), makeSettlement('B', 100, 100, 100),
        makeSettlement('C', 200, 0, 0), makeSettlement('D', 100, -100, 0)],
      hexLayers: createEmptyMultiscaleLayers(), features: [], mines: [],
      marketRules: { ...createDefaultMarketRules(), dynamicMarketsEnabled: true },
    };
    const ac = { ...createDefaultTradeRouteRecord({ id: 'ac', fromSettlementId: 'A', toSettlementId: 'C' }),
      riskPct: 0.2, distanceMilesOverride: 28, capacityStPerMonthOverride: 80 };
    const bd = { ...createDefaultTradeRouteRecord({ id: 'bd', fromSettlementId: 'B', toSettlementId: 'D', mode: 'trail' }),
      riskPct: 0.1, capacityStPerMonthOverride: 40 };
    const connected = evaluateCampaignMarkets({ ...base, tradeRoutes: [ac, bd] });
    const link = [...connected.tradeRoutesById.values()].find(e => e.isAutomatic)!;
    expect(link.validation.distanceMiles).toBeCloseTo(24);
    expect(link.route.riskPct).toBeCloseTo(0.28);
    expect(link.route.capacityStPerMonthOverride).toBe(40);
    expect(link.route.waypoints).toEqual([{ x: 100, y: 0 }]);
    expect(connected.bySettlementId.get('C')!.connectedRouteIds).toEqual([]);
    for (const tradeRoutes of [[], [ac, { ...bd, mode: 'sea' as const }], [{ ...ac, distanceMilesOverride: 28.02 }, bd]]) {
      const isolated = evaluateCampaignMarkets({ ...base, tradeRoutes }).bySettlementId.get('A')!;
      expect(isolated.connectedRouteIds).toHaveLength(0);
      expect(isolated.commodities.spices.monthlySupplySt).toBeLessThan(connected.bySettlementId.get('A')!.commodities.spices.monthlySupplySt!);
    }
  });

  it('validates JJ p. 203 Range of Trade and applies Cyfaraun/Samos + equal-class RAW equalization', () => {
    const ppm = 10;
    const castle = makeSettlement('Border Castle', 0, 0, 100, { id: 'stl-castle' });
    const town = makeSettlement('Large Town', 240, 0, 1000, { id: 'stl-town' });
    const city = makeSettlement('Regional City', 960, 0, 3000, { id: 'stl-city' });
    const hamlet = makeSettlement('Tiny Keep', 100, 0, 0, { id: 'stl-hamlet', isFortified: false });

    const settlementById = new Map([castle, town, city, hamlet].map((s) => [s.id, s]));
    const endpoints = new Map<string, TradeRouteEndpointInfo>([
      [castle.id, { settlementId: castle.id, settlementName: castle.name, marketClass: 'VI', urbanFamilies: 100, hasActiveMarket: true, sovereignDomainId: 'dom-1' }],
      [town.id, { settlementId: town.id, settlementName: town.name, marketClass: 'IV', urbanFamilies: 1000, hasActiveMarket: true, sovereignDomainId: 'dom-1' }],
      [city.id, { settlementId: city.id, settlementName: city.name, marketClass: 'III', urbanFamilies: 3000, hasActiveMarket: true, sovereignDomainId: 'dom-2' }],
      [hamlet.id, { settlementId: hamlet.id, settlementName: hamlet.name, marketClass: 'VI', urbanFamilies: 0, hasActiveMarket: false, sovereignDomainId: null }],
    ]);
    const validate = (route: ReturnType<typeof createDefaultTradeRouteRecord>) =>
      evaluateTradeRouteValidation({
        route,
        from: endpoints.get(route.fromSettlementId)!,
        to: endpoints.get(route.toSettlementId)!,
        distanceMiles: computeTradeRouteDistanceMiles(route, settlementById, ppm),
      });

    const rCastleTown = createDefaultTradeRouteRecord({ id: 'trt-1', fromSettlementId: castle.id, toSettlementId: town.id, mode: 'road' });
    const rTownCity = createDefaultTradeRouteRecord({ id: 'trt-2', fromSettlementId: town.id, toSettlementId: city.id, mode: 'road' });
    const rCastleCity = createDefaultTradeRouteRecord({ id: 'trt-3', fromSettlementId: castle.id, toSettlementId: city.id, mode: 'road' });
    expect(validate(rCastleTown)).toMatchObject({ status: 'valid', distanceMiles: 24, bindingRangeMiles: 24, isCustomsUnion: true });
    expect(validate(rTownCity)).toMatchObject({ status: 'valid', distanceMiles: 72, bindingRangeMiles: 72, isCustomsUnion: false });
    expect(validate(rCastleCity)).toMatchObject({ status: 'out_of_range', distanceMiles: 96, bindingRangeMiles: 24 });

    // Waypoint detour pushes road out of range (40 > 24 mi), river restores it (40 <= 48 mi)
    const rDetour = { ...rCastleTown, waypoints: [{ x: 120, y: 160 }] };
    expect(computeTradeRouteDistanceMiles(rDetour, settlementById, ppm)).toBe(40);
    expect(validate(rDetour).status).toBe('out_of_range');
    expect(validate({ ...rDetour, mode: 'river' }).status).toBe('valid');
    expect(validate({ ...rCastleCity, distanceMilesOverride: 20 }).status).toBe('valid');
    expect(validate({ ...rCastleTown, isActive: false }).status).toBe('closed');
    expect(validate(createDefaultTradeRouteRecord({ id: 'trt-4', fromSettlementId: hamlet.id, toSettlementId: town.id, mode: 'road' })).status).toBe('inactive_market');

    // Unclaimed-to-unclaimed (null sovereigns) is not a customs union
    expect(
      evaluateTradeRouteValidation({
        route: rCastleTown,
        from: { ...endpoints.get(castle.id)!, sovereignDomainId: null },
        to: { ...endpoints.get(town.id)!, sovereignDomainId: null },
        distanceMiles: 24,
      }).isCustomsUnion,
    ).toBe(false);

    // Exact JJ p. 203 Cyfaraun (Cl.III) <-> Samos (Cl.IV) 48 mi RAW DM equalization + equal-class ±1 no-crossing
    const cyfDms = { ...zeroDms(), common_wood: -3, common_furs: -3, common_metal: -2, grain_vegetables: 1, spices: 1, silk: 1 };
    const samDms = { ...zeroDms(), common_wood: -2, common_furs: -1, common_metal: -3, grain_vegetables: -2, spices: 0, silk: 0 };
    const peerADms = { ...zeroDms(), salt: -4, wine_spirits: 0 };
    const peerBDms = { ...zeroDms(), salt: 1, wine_spirits: 1 };
    const eqEndpoints = new Map<string, TradeRouteEndpointInfo>([
      ['cyf', { settlementId: 'cyf', settlementName: 'Cyfaraun', marketClass: 'III', urbanFamilies: 4000, hasActiveMarket: true, sovereignDomainId: 'dom-1' }],
      ['sam', { settlementId: 'sam', settlementName: 'Samos', marketClass: 'IV', urbanFamilies: 1000, hasActiveMarket: true, sovereignDomainId: 'dom-1' }],
      ['peerA', { settlementId: 'peerA', settlementName: 'Peer A', marketClass: 'IV', urbanFamilies: 900, hasActiveMarket: true, sovereignDomainId: 'dom-2' }],
      ['peerB', { settlementId: 'peerB', settlementName: 'Peer B', marketClass: 'IV', urbanFamilies: 900, hasActiveMarket: true, sovereignDomainId: 'dom-2' }],
    ]);
    const rCyfSam = { ...createDefaultTradeRouteRecord({ id: 'trt-cs', fromSettlementId: 'cyf', toSettlementId: 'sam', mode: 'road' }), distanceMilesOverride: 48 };
    const rPeers = { ...createDefaultTradeRouteRecord({ id: 'trt-ab', fromSettlementId: 'peerA', toSettlementId: 'peerB', mode: 'road' }), distanceMilesOverride: 36 };
    const eqRes = applyRawTradeRouteEqualization({
      routes: [rCyfSam, rPeers],
      endpointsById: eqEndpoints,
      validationsByRouteId: new Map([
        [rCyfSam.id, evaluateTradeRouteValidation({ route: rCyfSam, from: eqEndpoints.get('cyf')!, to: eqEndpoints.get('sam')!, distanceMiles: 48 })],
        [rPeers.id, evaluateTradeRouteValidation({ route: rPeers, from: eqEndpoints.get('peerA')!, to: eqEndpoints.get('peerB')!, distanceMiles: 36 })],
      ]),
      preTradeRawDms: new Map([['cyf', cyfDms], ['sam', samDms], ['peerA', peerADms], ['peerB', peerBDms]]),
    });
    expect(eqRes.postTradeRawDmBySettlement.get('sam')).toMatchObject({
      common_wood: -3, common_furs: -3, common_metal: -2, grain_vegetables: 0, spices: 1, silk: 1,
    });
    expect(eqRes.postTradeRawDmBySettlement.get('cyf')).toEqual(cyfDms);
    expect(eqRes.postTradeRawDmBySettlement.get('peerA')).toMatchObject({ salt: -3, wine_spirits: 0 });
    expect(eqRes.postTradeRawDmBySettlement.get('peerB')).toMatchObject({ salt: 0, wine_spirits: 1 });
  });

  it('computes Sub-Module B freight, tariffs, Munro piracy diversion, multi-route hub conservation, and live flows', () => {
    expect(getFreightRateGpPerStMi('road', 'rr_20_5_1') / getFreightRateGpPerStMi('sea', 'rr_20_5_1')).toBeCloseTo(20, 4);
    expect(getFreightRateGpPerStMi('river', 'rr_20_5_1') / getFreightRateGpPerStMi('sea', 'rr_20_5_1')).toBeCloseTo(5, 4);
    expect(getFreightRateGpPerStMi('road', 'masschaele_road_anchor_8_4_1') / getFreightRateGpPerStMi('sea', 'masschaele_road_anchor_8_4_1')).toBeCloseTo(8, 4);
    expect(getFreightRateGpPerStMi('river', 'masschaele_road_anchor_8_4_1') / getFreightRateGpPerStMi('sea', 'masschaele_road_anchor_8_4_1')).toBeCloseTo(4, 4);

    expect(computeImportTariffGpPerSt({ commodityId: 'grain_vegetables', destMarketClass: 'III', isCustomsUnion: false })).toBe(0);
    expect(computeImportTariffGpPerSt({ commodityId: 'common_metal', destMarketClass: 'III', isCustomsUnion: false })).toBeCloseTo(0.05 * COMMODITY_BY_ID.common_metal.basePriceGp, 4);
    expect(computeImportTariffGpPerSt({ commodityId: 'silk', destMarketClass: 'III', isCustomsUnion: false })).toBeCloseTo(0.2 * COMMODITY_BY_ID.silk.basePriceGp, 4);
    expect(computeImportTariffGpPerSt({ commodityId: 'silk', destMarketClass: 'III', isCustomsUnion: true })).toBe(0);
    expect(computeImportTariffGpPerSt({ commodityId: 'common_metal', destMarketClass: 'VI', isCustomsUnion: false })).toBe(0);

    // Munro (1999) piracy diversion: safe sea lane beats road; 35% sea piracy shifts textiles onto road
    const mkVec = (override: Partial<Record<CommodityId, number>> = {}) => {
      const out = {} as Record<CommodityId, number>;
      for (const c of COMMODITY_CATALOG) out[c.id] = 1000;
      return { ...out, ...override };
    };
    const seaRoute = { ...createDefaultTradeRouteRecord({ id: 'trt-sea', fromSettlementId: 'A', toSettlementId: 'B', mode: 'sea' }), distanceMilesOverride: 120, customsUnionOverride: true };
    const roadRoute = { ...createDefaultTradeRouteRecord({ id: 'trt-road', fromSettlementId: 'A', toSettlementId: 'B', mode: 'road' }), distanceMilesOverride: 120, customsUnionOverride: true };
    const mkValid = (id: string, mode: 'road' | 'sea', dist = 120) => ({
      routeId: id, status: 'valid' as const, inRange: true, distanceMiles: dist, isDistanceOverridden: true,
      rangeKind: mode === 'sea' ? ('water' as const) : ('road' as const), fromRangeMiles: 384, toRangeMiles: 384,
      bindingRangeMiles: 384, bindingSettlementId: 'A', isCustomsUnion: true, reason: 'Valid',
    });
    const flowRules = { ...createDefaultMarketRules(), dynamicMarketsEnabled: true, enableDynamicTradeFlows: true, transportCostPreset: 'masschaele_road_anchor_8_4_1' as const };
    const pairInputs = new Map([
      ['A', { settlementId: 'A', marketClass: 'III' as const, sovereignDomainId: 'dom-1', supplySt: mkVec({ textiles: 4000 }), demandSt: mkVec({ textiles: 500 }), spilloverMod: {} }],
      ['B', { settlementId: 'B', marketClass: 'III' as const, sovereignDomainId: 'dom-1', supplySt: mkVec({ textiles: 200 }), demandSt: mkVec({ textiles: 3000 }), spilloverMod: {} }],
    ]);
    const safeRes = computeDynamicTradeFlows({
      settlements: pairInputs, routes: [seaRoute, roadRoute],
      validationsByRouteId: new Map([[seaRoute.id, mkValid(seaRoute.id, 'sea')], [roadRoute.id, mkValid(roadRoute.id, 'road')]]),
      rules: flowRules,
    });
    expect(safeRes.flowsByRouteId.get(seaRoute.id)?.find((f) => f.commodityId === 'textiles')?.flowStPerMonth ?? 0).toBeGreaterThan(0);
    expect(safeRes.flowsByRouteId.get(roadRoute.id)?.find((f) => f.commodityId === 'textiles')?.flowStPerMonth ?? 0).toBe(0);

    const piratedSea = { ...seaRoute, riskPct: 0.35 };
    const piracyRes = computeDynamicTradeFlows({
      settlements: pairInputs, routes: [piratedSea, roadRoute],
      validationsByRouteId: new Map([[piratedSea.id, mkValid(piratedSea.id, 'sea')], [roadRoute.id, mkValid(roadRoute.id, 'road')]]),
      rules: flowRules,
    });
    const divertedRoad = piracyRes.flowsByRouteId.get(roadRoute.id)?.find((f) => f.commodityId === 'textiles')?.flowStPerMonth ?? 0;
    const remainingSea = piracyRes.flowsByRouteId.get(piratedSea.id)?.find((f) => f.commodityId === 'textiles')?.flowStPerMonth ?? 0;
    expect(divertedRoad).toBeGreaterThan(remainingSea);
    expect(divertedRoad).toBeGreaterThan(0);

    // Multi-route hub conservation (1 hub -> 3 starving markets) + zero-demand / -0 safety
    const hubRoutes = ['D1', 'D2', 'D3'].map((dst, i) => ({
      ...createDefaultTradeRouteRecord({ id: `trt-h-${i}`, fromSettlementId: 'H', toSettlementId: dst, mode: 'river' }),
      distanceMilesOverride: 24, customsUnionOverride: true,
    }));
    const hubRes = computeDynamicTradeFlows({
      settlements: new Map([
        ['H', { settlementId: 'H', marketClass: 'III' as const, sovereignDomainId: 'r1', supplySt: mkVec({ salt: 2000 }), demandSt: mkVec({ salt: 500 }), spilloverMod: {} }],
        ['D1', { settlementId: 'D1', marketClass: 'III' as const, sovereignDomainId: 'r1', supplySt: mkVec({ salt: 50 }), demandSt: mkVec({ salt: 4000 }), spilloverMod: {} }],
        ['D2', { settlementId: 'D2', marketClass: 'III' as const, sovereignDomainId: 'r1', supplySt: mkVec({ salt: 50 }), demandSt: mkVec({ salt: 4000 }), spilloverMod: {} }],
        ['D3', { settlementId: 'D3', marketClass: 'III' as const, sovereignDomainId: 'r1', supplySt: mkVec({ salt: 50, gems: 0 }), demandSt: mkVec({ salt: 4000, gems: 0 }), spilloverMod: {} }],
      ]),
      routes: hubRoutes,
      validationsByRouteId: new Map(hubRoutes.map((r) => [r.id, mkValid(r.id, 'sea', 24)])),
      rules: flowRules,
    });
    expect(['H', 'D1', 'D2', 'D3'].reduce((s, id) => s + hubRes.effectiveSupplyBySettlement.get(id)!.salt, 0)).toBeCloseTo(2150, 2);
    expect(['H', 'D1', 'D2', 'D3'].reduce((s, id) => s + hubRes.netFlowBySettlement.get(id)!.salt, 0)).toBeCloseTo(0, 2);
    expect(hubRes.effectiveSupplyBySettlement.get('H')!.salt).toBeGreaterThanOrEqual(25);
    expect(Number.isNaN(hubRes.effectiveSupplyBySettlement.get('D3')!.gems)).toBe(false);
    expect(Object.is(hubRes.netFlowBySettlement.get('D3')!.gems, -0)).toBe(false);

    // End-to-end evaluateCampaignMarkets: river link exports grain to Bergstadt and iron back to Breadton
    const ptA = hexToImagePoint({ q: 0, r: 0 }, ...arratGrid);
    const ptB = hexToImagePoint({ q: 4, r: 0 }, ...arratGrid);
    const sGrain = makeSettlement('Breadton', ptA.x, ptA.y, 1000, { id: 'stl-plain' });
    const sMine = makeSettlement('Bergstadt', ptB.x, ptB.y, 1000, { id: 'stl-berg' });
    const hexLayers = createEmptyMultiscaleLayers();
    for (const [q, r] of [[0, 0], [-1, 0], [0, -1]] as const) {
      hexLayers.hexes6mi[hexKey({ q, r })] = makeHex(q, r, { terrain: 'farmland', civilized: true, demographics: createDefaultHexDemographics(2000) });
    }
    hexLayers.hexes6mi['4,0'] = makeHex(4, 0, { terrain: 'mountains', civilized: true, demographics: createDefaultHexDemographics(200) });
    const ironMine = { ...createDefaultMineRecord({ id: 'min-berg', name: 'Berg Iron', x: ptB.x, y: ptB.y, depositType: 'iron', laborRegime: 'human_full_time' }), assignedFamilies: 200 };
    const link = { ...createDefaultTradeRouteRecord({ id: 'trt-gb', fromSettlementId: 'stl-plain', toSettlementId: 'stl-berg', mode: 'river' }), customsUnionOverride: true };
    const baseEval = evaluateCampaignMarkets({ ...geometry, settlements: [sGrain, sMine], hexLayers, features: [], mines: [ironMine], tradeRoutes: [link], marketRules: { ...createDefaultMarketRules(), dynamicMarketsEnabled: true, enableDynamicTradeFlows: false } });
    const flowEval = evaluateCampaignMarkets({ ...geometry, settlements: [sGrain, sMine], hexLayers, features: [], mines: [ironMine], tradeRoutes: [link], marketRules: { ...createDefaultMarketRules(), dynamicMarketsEnabled: true, enableDynamicTradeFlows: true } });
    expect(flowEval.bySettlementId.get('stl-berg')!.commodities.grain_vegetables.netTradeFlowSt).toBeGreaterThan(0);
    expect(flowEval.bySettlementId.get('stl-berg')!.commodities.grain_vegetables.effectiveDm).toBeLessThanOrEqual(baseEval.bySettlementId.get('stl-berg')!.commodities.grain_vegetables.effectiveDm);
    expect(flowEval.bySettlementId.get('stl-plain')!.commodities.common_metal.netTradeFlowSt).toBeGreaterThan(0);

    const byLand = evaluateCampaignMarkets({
      ...geometry, settlements: [sGrain, sMine], hexLayers, features: [], mines: [ironMine],
      sovereignBySettlementId: new Map([[sGrain.id, 'realm'], [sMine.id, 'realm']]),
      hexRoads: [{ id: 'road', mode: 'road', resolution: 6, isActive: true, hexes: traceHexRoad([{ q: 0, r: 0 }, { q: 4, r: 0 }]) }],
      marketRules: { ...createDefaultMarketRules(), dynamicMarketsEnabled: true, enableDynamicTradeFlows: true },
    });
    const [auto] = byLand.tradeRoutesById.values();
    expect(auto!.isAutomatic).toBe(true);
    expect(auto!.totalVolumeStPerMonth).toBeGreaterThan(0);
    for (const flow of auto!.activeFlows) {
      const { commodityId } = flow;
      expect(byLand.bySettlementId.get(sMine.id)!.commodities[commodityId].netTradeFlowSt)
        .toBeCloseTo(-byLand.bySettlementId.get(sGrain.id)!.commodities[commodityId].netTradeFlowSt);
    }
  });

  it('persists tradeRoutes in schema v11, omits when empty, and prunes orphaned endpoints on load', () => {
    const sA = makeSettlement('A', 100, 100, 1000, { id: 'stl-a' });
    const sB = makeSettlement('B', 200, 100, 1000, { id: 'stl-b' });
    const emptyJson = serializeCampaignDocument(createInitialCampaignDocument({ settlements: [sA, sB] }));
    expect(JSON.parse(emptyJson)).not.toHaveProperty('tradeRoutes');
    expect(parseAndMigrateCampaignDocument(emptyJson).tradeRoutes).toEqual([]);
    expect(JSON.parse(emptyJson)).not.toHaveProperty('hexRoads');
    expect(parseAndMigrateCampaignDocument(emptyJson).hexRoads).toEqual([]);

    const validRoute = {
      ...createDefaultTradeRouteRecord({ id: 'trt-valid', fromSettlementId: 'stl-a', toSettlementId: 'stl-b', mode: 'sea', waypoints: [{ x: 250, y: 180 }] }),
      distanceMilesOverride: 64, riskPct: 0.12, customsUnionOverride: true, isActive: false,
    };
    const orphanRoute = createDefaultTradeRouteRecord({ id: 'trt-orphan', fromSettlementId: 'stl-a', toSettlementId: 'stl-missing', mode: 'road' });
    const road = { id: 'r', mode: 'road', isActive: false, resolution: 3, hexes: [{ q: -1, r: 0 }, { q: 0, r: 0 }] } as const;
    const parsed = parseAndMigrateCampaignDocument(serializeCampaignDocument(
      createInitialCampaignDocument({ settlements: [sA, sB], tradeRoutes: [validRoute, orphanRoute],
        hexRoads: [{ ...road, hexes: [...road.hexes] }] }),
    ));
    expect(parsed.schemaVersion).toBe(11);
    expect(parsed.tradeRoutes).toEqual([validRoute]);
    expect(parsed.hexRoads).toEqual([road]);
    parsed.hexRoads[0]!.hexes.push({ q: 0, r: 3 });
    expect(() => parseAndMigrateCampaignDocument(JSON.stringify(parsed))).toThrow(/Disconnected path/);
  });
});

describe('Stage 13c monthly rolls, seasonal shocks and trade calculator', () => {
  it('computes deterministic monthly 4d4-10 rolls, seasonal grain steps, war vagaries, and per-settlement price resets', () => {
    const { baseConfig, calibration } = geometry;
    const layers = createEmptyMultiscaleLayers();
    const town = makeSettlement('Oakhaven', 120, 120, 1000, {
      id: 'stl-oak',
      settlementType: 'large_town',
      market: {
        dmOverrides: { grain_vegetables: 0, common_metal: 0 },
        shockState: {
          commerceDisruptedMonths: 2,
          warProfiteersSteps: 1,
        },
      },
    });
    const rules = createDefaultMarketRules();

    const springEval = evaluateCampaignMarkets({
      settlements: [town],
      hexLayers: layers,
      features: [],
      mines: [],
      baseConfig,
      calibration,
      marketRules: rules,
      campaignDate: { day: 1, month: 4, year: 1028 }, // Spring
    });
    const autumnEval = evaluateCampaignMarkets({
      settlements: [town],
      hexLayers: layers,
      features: [],
      mines: [],
      baseConfig,
      calibration,
      marketRules: rules,
      campaignDate: { day: 1, month: 10, year: 1028 }, // Autumn
    });
    const resetEval = evaluateCampaignMarkets({
      settlements: [town],
      hexLayers: layers,
      features: [],
      mines: [],
      baseConfig,
      calibration,
      marketRules: rules,
      campaignDate: { day: 1, month: 4, year: 1028 },
      marketState: {
        ...createDefaultCampaignMarketState(),
        priceResetNonceBySettlement: { 'stl-oak': 1 },
      },
    });

    expect(getCampaignSeasonInfo(4).grainSeasonStep).toBe(1);
    expect(getCampaignSeasonInfo(10).grainSeasonStep).toBe(-1);
    expect(springEval.season.id).toBe('spring');
    expect(autumnEval.season.id).toBe('autumn');

    const oakSpring = springEval.bySettlementId.get('stl-oak')!;
    const oakAutumn = autumnEval.bySettlementId.get('stl-oak')!;
    const oakReset = resetEval.bySettlementId.get('stl-oak')!;

    // JJ pp. 111-115 Commerce Disrupted drops Class IV -> Class V; War Profiteers adds +1 step
    expect(oakSpring.baseMarketClass).toBe('IV');
    expect(oakSpring.effectiveMarketClass).toBe('V');
    expect(oakSpring.vagarySteps).toBe(1);

    const gSpring = oakSpring.commodities.grain_vegetables.monthlyPrice;
    const gAutumn = oakAutumn.commodities.grain_vegetables.monthlyPrice;
    expect(gSpring.grainSeasonStep).toBe(1);
    expect(gAutumn.grainSeasonStep).toBe(-1);
    expect(gSpring.vagarySteps).toBe(1);
    expect(gSpring.roll.roll4d4Minus10).toBeGreaterThanOrEqual(-6);
    expect(gSpring.roll.roll4d4Minus10).toBeLessThanOrEqual(6);
    // Exact RR p. 375 formula parity: Base + (4d4-10 + DM + classStep(-1 Cl.V) + season + vagaries) * step
    expect(gSpring.price.totalSteps).toBe(gSpring.roll.roll4d4Minus10 + 0 - 1 + 1 + 1);
    expect(gAutumn.price.totalSteps).toBe(gAutumn.roll.roll4d4Minus10 + 0 - 1 - 1 + 1);
    // Per-settlement Price Reset uses a distinct seed
    expect(oakReset.commodities.grain_vegetables.monthlyPrice.roll.seedUsed).not.toBe(
      gSpring.roll.seedUsed,
    );
  });

  it('matches Sub-Module D harvest carryover, siege drawdown, morale disruption, blockade flow cutoff, and v11 persistence', () => {
    const rules = {
      ...createDefaultMarketRules(),
      dynamicMarketsEnabled: true,
      enableProductionBridge: true,
      enableDynamicTradeFlows: true,
      enableSeasonalShocks: true,
    };

    // docs/MARKETS_AND_DYNAMIC_TRADE.md §5.3 harvest carryover benchmarks (5.0 mo carryover, eps = -0.73)
    const catastrophic = evaluateAnnualHarvestCarryover({
      year: 1028,
      roll2d6: [1, 1],
      carryoverBeforeMonths: 5.0,
      rules,
    });
    expect(catastrophic.availableRatio).toBeCloseTo(11 / 17, 3);
    expect(catastrophic.grainShockDm).toBe(6);
    expect(catastrophic.carryoverAfterMonths).toBe(0);

    const severe = evaluateAnnualHarvestCarryover({
      year: 1028,
      roll2d6: [1, 2],
      carryoverBeforeMonths: 5.0,
      rules,
    });
    expect(severe.grainShockDm).toBe(5);
    expect(severe.carryoverAfterMonths).toBeCloseTo(0.8, 1);

    const poor = evaluateAnnualHarvestCarryover({
      year: 1028,
      roll2d6: [2, 2],
      carryoverBeforeMonths: 5.0,
      rules,
    });
    expect(poor.grainShockDm).toBe(2);
    expect(poor.carryoverAfterMonths).toBeCloseTo(2.6, 1);

    const bumper = evaluateAnnualHarvestCarryover({
      year: 1028,
      roll2d6: [6, 6],
      carryoverBeforeMonths: 5.0,
      rules,
    });
    expect(bumper.grainShockDm).toBe(-2);

    // 2-year Great Famine (0.60x -> 0.55x)
    const yr1 = evaluateAnnualHarvestCarryover({
      year: 1028,
      roll2d6: [1, 2],
      multiplier: 0.6,
      carryoverBeforeMonths: 5.0,
      rules,
    });
    const yr2 = evaluateAnnualHarvestCarryover({
      year: 1029,
      roll2d6: [1, 2],
      multiplier: 0.55,
      carryoverBeforeMonths: yr1.carryoverAfterMonths,
      rules,
    });
    expect(yr2.availableRatio).toBeCloseTo(0.4, 3);
    expect(yr2.grainShockDm).toBe(6);

    // Siege drawdown: Grain hits +3 at Mo 1 -> +6 by Mo 3; Salt hits +6 at Mo 1; smuggling eases drawdown
    const grainMo1 = computeBlockadeCommodityShock({
      commodityId: 'grain_vegetables',
      blockadeMonths: 1,
      urbanFamilies: 1000,
      rules,
    });
    const grainMo3 = computeBlockadeCommodityShock({
      commodityId: 'grain_vegetables',
      blockadeMonths: 3,
      urbanFamilies: 1000,
      rules,
    });
    const saltMo1 = computeBlockadeCommodityShock({
      commodityId: 'salt',
      blockadeMonths: 1,
      urbanFamilies: 1000,
      rules,
    });
    const saltSmuggled = computeBlockadeCommodityShock({
      commodityId: 'salt',
      blockadeMonths: 1,
      urbanFamilies: 500,
      smugglingHeroLevel: 5,
      rules,
    });
    expect(grainMo1.shockDmDelta).toBe(3);
    expect(grainMo3.shockDmDelta).toBe(6);
    expect(saltMo1.shockDmDelta).toBe(6);
    expect(saltSmuggled.remainingStockMonths).toBeGreaterThan(saltMo1.remainingStockMonths);

    // Morale supply multipliers (RR pp. 350-351) & shock ticking
    expect(getMoraleSupplyMultiplier(-1)).toBe(1);
    expect(getMoraleSupplyMultiplier(-2)).toBe(0.8);
    expect(getMoraleSupplyMultiplier(-3)).toBe(0.5);
    expect(getMoraleSupplyMultiplier(-4)).toBe(0);
    const ticked = advanceSettlementShockStateByOneMonth({
      isBlockaded: true,
      blockadeMonths: 1,
      commerceDisruptedMonths: 2,
      commerceImprovedMonths: 1,
    });
    expect(ticked).toEqual({
      isBlockaded: true,
      blockadeMonths: 2,
      commerceDisruptedMonths: 1,
    });

    // Blockaded settlement receives 0 Sub-Module B trade inflows and incurs siege DM shock
    const { baseConfig, calibration } = geometry;
    const layers = createEmptyMultiscaleLayers();
    const sFarm = makeSettlement('Granary', 100, 100, 1000, { id: 'stl-farm' });
    const sSiege = makeSettlement('Besieged', 200, 100, 1000, {
      id: 'stl-siege',
      market: { shockState: { isBlockaded: true, blockadeMonths: 3 } },
    });
    const route = createDefaultTradeRouteRecord({
      id: 'trt-1',
      fromSettlementId: 'stl-farm',
      toSettlementId: 'stl-siege',
      mode: 'river',
    });
    const ev = evaluateCampaignMarkets({
      settlements: [sFarm, sSiege],
      hexLayers: layers,
      features: [],
      mines: [],
      baseConfig,
      calibration,
      marketRules: rules,
      tradeRoutes: [route],
      marketState: { ...createDefaultCampaignMarketState(), activeHarvest: catastrophic },
      moraleBySettlementId: new Map([['stl-farm', -3]]),
    });
    expect(ev.tradeRoutesById.get('trt-1')?.totalVolumeStPerMonth).toBe(0);
    expect(ev.bySettlementId.get('stl-siege')?.commodities.grain_vegetables.effectiveDm).toBe(6);
    expect(ev.bySettlementId.get('stl-farm')?.moraleSupplyMultiplier).toBe(0.5);

    // Schema v11 persistence: default marketState omitted; active harvest + shockState round-trip & prune orphans
    const defaultJson = serializeCampaignDocument(
      createInitialCampaignDocument({ settlements: [sFarm] }),
    );
    expect(JSON.parse(defaultJson)).not.toHaveProperty('marketState');

    const rolled = rollAnnualHarvest({
      seed: 'test-seed',
      year: 1028,
      carryoverBeforeMonths: 5,
      rules,
    });
    const saved = serializeCampaignDocument(
      createInitialCampaignDocument({
        settlements: [sFarm, sSiege],
        marketRules: rules,
        marketState: {
          activeHarvest: rolled,
          monthlyPriceRollNonce: 2,
          priceResetNonceBySettlement: { 'stl-farm': 3, 'stl-deleted': 9 },
        },
      }),
    );
    const reloaded = parseAndMigrateCampaignDocument(saved);
    expect(reloaded.schemaVersion).toBe(11);
    expect(reloaded.marketState?.activeHarvest).toEqual(rolled);
    expect(reloaded.marketState?.monthlyPriceRollNonce).toBe(2);
    expect(reloaded.marketState?.priceResetNonceBySettlement).toEqual({ 'stl-farm': 3 });
    expect(reloaded.settlements.find((s) => s.id === 'stl-siege')?.market?.shockState).toEqual({
      isBlockaded: true,
      blockadeMonths: 3,
    });
  });

  it('calculates RR pp. 372-382 merchant trade profits, corrected 7,000 st barge, steady routes, privileges, consigned cargo, and opportunities', () => {
    expect(MERCHANT_TRANSPORT_BY_ID.river_barge_large.capacityStPerUnit).toBe(7000);

    const { baseConfig, calibration } = geometry;
    const layers = createEmptyMultiscaleLayers();
    const originStl = makeSettlement('Ironforge', 100, 100, 1000, {
      id: 'stl-orig',
      settlementType: 'large_town',
      market: {
        dmOverrides: {
          common_metal: -4,
          grain_vegetables: -2,
          gems: 0,
        },
      },
    });
    const destStl = makeSettlement('Goldport', 200, 100, 3000, {
      id: 'stl-dest',
      settlementType: 'city',
      market: {
        dmOverrides: {
          common_metal: 3,
          grain_vegetables: 2,
          gems: 0,
        },
      },
    });
    const villageStl = makeSettlement('Hamlet', 250, 100, 150, {
      id: 'stl-vil',
      market: { dmOverrides: { gems: 0 } },
    });
    const rules = {
      ...createDefaultMarketRules(),
      enableExhaustionOfArbitrage: true,
    };

    const ev = evaluateCampaignMarkets({
      settlements: [originStl, destStl, villageStl],
      hexLayers: layers,
      features: [],
      mines: [],
      baseConfig,
      calibration,
      marketRules: rules,
    });
    const orig = ev.bySettlementId.get('stl-orig')!;
    const dest = ev.bySettlementId.get('stl-dest')!;
    const vil = ev.bySettlementId.get('stl-vil')!;

    // Standard hired carriage trip for Common metal (-4 -> +3)
    const baseTrip = evaluateMerchantTradeTrip({
      origin: orig,
      destination: dest,
      commodityId: 'common_metal',
      routeMode: 'road',
      distanceMiles: 48,
      transportPresetId: 'hired_carriage',
      cargoSt: 100,
      priceBasis: 'expected',
      rules,
    });
    // Origin Cl.IV (0 step) DM -4 => 2.0 + (-4)*0.2 = 1.2 gp/st; Dest Cl.III (0 step) DM +3 => 2.6 gp/st
    expect(baseTrip.buyPriceGpPerSt).toBe(1.2);
    expect(baseTrip.sellPriceGpPerSt).toBe(2.6);
    expect(baseTrip.purchaseOutlayGp).toBe(120);
    expect(baseTrip.grossSaleRevenueGp).toBe(260);
    // Tariff 5% of 2.0 base = 0.1 gp/st * 100 = 10 gp; Freight 0.0125/24 * 48 * 100 = 2.5 gp
    expect(baseTrip.destTariffGp).toBe(10);
    expect(baseTrip.freightCostGp).toBe(2.5);
    expect(baseTrip.netProfitGp).toBeGreaterThan(120);
    expect(baseTrip.exhaustionBuyChancePct).toBeGreaterThan(0);

    // Ruler's Privilege + Venturer Steady Route + Monopoly Charter increases net profit & waives fees
    const privilegedTrip = evaluateMerchantTradeTrip({
      origin: orig,
      destination: dest,
      commodityId: 'common_metal',
      routeMode: 'river',
      distanceMiles: 96,
      transportPresetId: 'river_barge_large',
      cargoSt: 100,
      priceBasis: 'expected',
      steadyRouteVenturerLevel: 6,
      hasRulersPrivilege: true,
      hasMonopolyCharter: true,
      rules,
    });
    expect(privilegedTrip.originTollGp).toBe(0);
    expect(privilegedTrip.destTollGp).toBe(0);
    expect(privilegedTrip.destTariffGp).toBe(0);
    expect(privilegedTrip.parkingCostGp).toBe(0);
    expect(privilegedTrip.unitsRequired).toBe(1);
    expect(privilegedTrip.netProfitGp).toBeGreaterThan(baseTrip.netProfitGp);

    // Consigned cargo earns commercial carriage fee minus tolls (no purchase outlay or tariff)
    const consigned = evaluateMerchantTradeTrip({
      origin: orig,
      destination: dest,
      commodityId: 'common_metal',
      routeMode: 'road',
      distanceMiles: 48,
      transportPresetId: 'wagon_4h',
      cargoSt: 320,
      priceBasis: 'expected',
      isConsignedCargo: true,
      rules,
    });
    expect(consigned.purchaseOutlayGp).toBe(0);
    expect(consigned.destTariffGp).toBe(0);
    expect(consigned.grossSaleRevenueGp).toBeCloseTo((0.0125 / 24) * 48 * 320, 2);

    // Gems in Class VI with |DM| < 2 triggers RR p. 374* warning
    const gemsWarn = evaluateMerchantTradeTrip({
      origin: orig,
      destination: vil,
      commodityId: 'gems',
      routeMode: 'road',
      distanceMiles: 24,
      transportPresetId: 'hired_carriage',
      cargoSt: 1,
      priceBasis: 'expected',
      rules,
    });
    expect(gemsWarn.warnings.some((w) => w.includes('RR p. 374*'))).toBe(true);

    // Opportunity scanner ranks profitable goods descending by net profit
    const opps = scanBestTradeOpportunities(
      {
        origin: orig,
        destination: dest,
        routeMode: 'road',
        distanceMiles: 48,
        transportPresetId: 'hired_carriage',
        cargoSt: 100,
        priceBasis: 'expected',
        rules,
      },
      5,
    );
    expect(opps.length).toBeGreaterThan(0);
    for (let i = 1; i < opps.length; i++) {
      expect(opps[i - 1]!.netProfitGp).toBeGreaterThanOrEqual(opps[i]!.netProfitGp);
    }
  });
});


