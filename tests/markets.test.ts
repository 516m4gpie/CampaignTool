import { describe, expect, it } from 'vitest';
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
  createDefaultMarketRules,
} from '../src/simulation/marketTypes';
import {
  computeCommodityPrice,
  computeDynamicSettlementProduction,
  computeMarketImpact,
  evaluateCampaignMarkets,
  roundHalfEven,
} from '../src/simulation/markets';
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

  it('applies the price floor to every commodity and respects an optional ceiling', () => {
    const rules = createDefaultMarketRules();
    expect(COMMODITY_CATALOG).toHaveLength(29);
    for (const { id } of COMMODITY_CATALOG) {
      const cheap = computeCommodityPrice({
        commodityId: id, dm: -6, marketClass: 'VI', roll4d4Minus10: -6, rules,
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
    expect(computeCommodityPrice({ ...grain, rules })).toMatchObject({
      clampedByCeiling: true, finalPriceGp: 0.22,
    });
    expect(computeCommodityPrice({ ...grain, rules: { ...rules, priceCeilingSteps: null } })).toMatchObject({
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
