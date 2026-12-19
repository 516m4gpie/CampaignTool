import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey } from '../src/campaign/hexData';
import { computeSettlementUrbanRevenue, type SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
  type AxialCoord,
} from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import { assignTerritoryPieces, sanitizeDomainRecord, type DomainTerritoryPiece } from '../src/politics/domains';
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
  computeDomainFiscalState,
  computeSerfFreeholderEquivalence,
  createDefaultDomainFiscalSettings,
  createDefaultHexLandValueData,
  evaluateHexLandValue,
  evaluateHexOverlayEconomyFast,
  getSettlementFiscalRatesForDomain,
  type DomainFiscalSettings,
  type HexLandValueData,
} from '../src/simulation/economy';
import { createDefaultMineRecord } from '../src/simulation/mining';
import { createDefaultMiningRules } from '../src/simulation/miningTypes';
import {
  cell,
  fiscalDomain,
  geometry,
  makeDomain,
  makeHex,
  makePopulatedHex,
  makeSettlement,
  serfdom,
  simulationWorld,
} from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const DEMO_RULES = createDefaultDemographicRules();
const MINING_RULES = createDefaultMiningRules();

function makeLV(overrides: Partial<HexLandValueData> = {}): HexLandValueData {
  return { ...createDefaultHexLandValueData(), ...overrides };
}

describe('fiscal ledger', () => {
  it('conserves serf and freeholder equivalents', () => {
    const eq1 = computeSerfFreeholderEquivalence(
      { full_serf: 400, two_thirds_serf: 150, one_third_serf: 90, freeholder: 260 },
      100,
    );
    // serfEq = 400 + 100 + 30 = 530; freeEq = 50 + 60 + 260 + 100 = 470
    expect(eq1).toMatchObject({
      secularFamilies: 900,
      churchFamilies: 100,
      ruralFamilies: 1000,
      serfEquivalent: 530,
      freeholderEquivalent: 470,
    });
    expect(eq1.serfEquivalent + eq1.freeholderEquivalent).toBe(eq1.ruralFamilies);

    // Non-divisible-by-3 counts still satisfy exact conservation
    const eq2 = computeSerfFreeholderEquivalence(
      { full_serf: 17, two_thirds_serf: 11, one_third_serf: 7, freeholder: 5 },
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
    expect(churchEq).toMatchObject({
      churchFamilies: 150,
      churchSerfEquivalent: 85,
      churchFreeholderEquivalent: 65,
    });
    expect(churchEq.churchSerfEquivalent + churchEq.churchFreeholderEquivalent).toBe(150);
  });

  it('handles an empty domain without NaN', () => {
    const domain = makeDomain('dom-empty', 'Empty Barony', {
      fiscal: { ...createDefaultDomainFiscalSettings() },
    });
    const ledgers = computeDomainEconomies(
      simulationWorld(createEmptyMultiscaleLayers(), [domain], [], createDefaultDemographicRules()),
    );

    const ledger = ledgers.get('dom-empty')!;
    expect(ledger).toBeDefined();
    expect(ledger).toMatchObject({
      ruralFamilies: 0,
      serfEquivalent: 0,
      freeholderEquivalent: 0,
      urbanFamilies: 0,
      totalFamilies: 0,
      weightedAverageLV: null,
      totalRevenueGp: 0,
      totalExpensesGp: 0,
      netMonthlyIncomeGp: 0,
      incomeForXpPurposesGp: 0,
    });
    expect(ledger.ecclesiasticalEstates.estimatedLandlordRevenueGp).toBe(0);
    expect(Number.isNaN(ledger.netMonthlyIncomeGp)).toBe(false);
    expect(Number.isNaN(ledger.incomeForXpPurposesGp)).toBe(false);
  });

  it('matches each revenue, expense and XP value in the campaign spreadsheet', () => {
    const domain = makeDomain('dom-gm', 'Principality of SP', {
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        ...{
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
        },
      },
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
        churchSerfdom: serfdom({ full_serf: churchFamilies }),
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

    const ledgers = computeDomainEconomies(
      simulationWorld(layers, [domain], territories, createDefaultDemographicRules(), settlements),
    );

    const ledger = ledgers.get(domain.id)!;
    expect(ledger).toBeDefined();

    // Family bases
    expect(ledger).toMatchObject({
      ruralFamilies: 12164,
      serfEquivalent: 6800,
      freeholderEquivalent: 5364,
      churchRuralFamilies: 1216,
      urbanFamilies: 3333,
      domainPaidLiturgyUrbanFamilies: 700,
      minerFamilies: 370,
      totalFamilies: 15867,
    });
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
    expect(ledger.ecclesiasticalEstates.estimatedLandlordRevenueGp).toBeCloseTo(1216 * (7 + 4), 6);
  });

  it('separates church and secular landlord revenue', () => {
    const domain = makeDomain('dom-eccl', 'County of Vale', {
      fiscal: { ...createDefaultDomainFiscalSettings(), ruralTaxRateGp: 2 },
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
      secularSerfdom: serfdom({ full_serf: 600 }),
      churchSerfdom: { full_serf: 300, two_thirds_serf: 60, one_third_serf: 0, freeholder: 40 },
    };
    layers.hexes6mi[hexKey(coord)] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: demo,
      landValue: makeLV({ landValueOverride: 6 }),
    });

    const territories = assignTerritoryPieces([], domain.id, [{ resolution: 6, coord, part: { kind: 'full' } }]);

    const ledger = computeDomainEconomies(
      simulationWorld(layers, [domain], territories, createDefaultDemographicRules()),
    ).get(domain.id)!;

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

  it('excludes Free Cities and charges stronghold upkeep', () => {
    const domain = makeDomain('dom-urban', 'Duchy of Northmark', {
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        ...{
          defaultUrbanTaxRateGp: 2,
          strongholdValueGp: 100000, // 0.5% = 500 gp/mo
        },
      },
    });

    const coord = { q: 0, r: 0 };
    const territories = assignTerritoryPieces([], domain.id, [{ resolution: 6, coord, part: { kind: 'full' } }]);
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

    const ledger = computeDomainEconomies(
      simulationWorld(createEmptyMultiscaleLayers(), [domain], territories, rules, [includedCity, freeCity]),
    ).get(domain.id)!;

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
    expect(ledger).toMatchObject({
      strongholdMaintenanceGp: 500,
      familyUpkeepExpenseGp: 1000,
      upkeepExpenseGp: 1500,
    });
  });

  it('keeps the transitional trade cap consistent on cards and ledgers', () => {
    const dom = sanitizeDomainRecord(
      { id: 'dom-tr', name: 'Transitional March', domainType: 'transitional' },
      '#d49a3a',
    );
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makePopulatedHex(0, 0, 100);
    const territories = assignTerritoryPieces([], dom.id, [cell(6)]);

    const city: SettlementRecord = {
      id: 'stl-city',
      name: 'Marketport',
      x: 54.3,
      y: 122.0,
      settlementType: 'small_city',
      urbanFamilies: 2500,
      marketClassOverride: 'III',
      isFortified: true,
      source: 'manual',
      domainIdOverride: dom.id,
      tags: [],
      notes: '',
    };

    const standalone = computeSettlementUrbanRevenue(city, getSettlementFiscalRatesForDomain(dom), rules);
    const ledgers = computeDomainEconomies(simulationWorld(layers, [dom], territories, rules, [city]));
    const ledgerItem = ledgers.get(dom.id)?.includedSettlements[0];

    expect(standalone).toMatchObject({ tradeRateCapped: true, tradeRatePerFamilyGp: 1, netMonthlyGp: 5000 });
    expect(ledgerItem?.transitionalTradeCapped).toBe(true);
    expect(ledgerItem?.effectiveTradeRateGp).toBe(1);
    expect(ledgerItem?.netContributionGp).toBe(standalone.netMonthlyGp);
  });

  it('keeps realm transfers in sync with fiscal ledgers and excludes small hamlets from tribute', () => {
    const liege = fiscalDomain({ id: 'dom-liege', name: 'Kingdom' });
    const vassal = fiscalDomain({
      id: 'dom-vassal',
      name: 'Transitional Barony',
      liegeDomainId: liege.id,
      domainType: 'transitional',
    });

    const cfg6 = gridConfigForResolution(BASE_GRID, 6);
    const pt = hexToImagePoint({ q: 0, r: 0 }, cfg6, CALIBRATION);
    const territories = assignTerritoryPieces([], vassal.id, [cell(6)]);
    const layers = createEmptyMultiscaleLayers();
    const demo = createDefaultHexDemographics(375);
    demo.whole = {
      ...createDefaultRuralProfile(375),
      ruralFamilies: 375,
      secularSerfdom: serfdom({ full_serf: 375 }),
    };
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: demo,
      landValue: { ...createDefaultHexLandValueData(), landValueOverride: 6 },
    });

    const hamlet50: SettlementRecord = {
      id: 'stl-ham50',
      name: 'Tiny Hamlet',
      x: pt.x,
      y: pt.y,
      settlementType: 'hamlet',
      urbanFamilies: 50,
      marketClassOverride: null,
      isFortified: false,
      source: 'manual',
      tags: [],
      notes: '',
    };

    const mineOverridden = {
      ...createDefaultMineRecord({ id: 'm-ovr', x: pt.x, y: pt.y, depositType: 'gold' }),
      charterTier: 3 as const,
      assignedFamilies: 20,
      manualRevenueOverrideGp: 10, // tiny override compared to un-overridden regalian/erbkux
    };

    const { domainEconomies, feudalRealmNetwork } = computeDomainFiscalState(
      simulationWorld(layers, [liege, vassal], territories, DEMO_RULES, [hamlet50]),
    );
    expect(domainEconomies.get(vassal.id)).toMatchObject({ totalFamilies: 425, autoTributePaidGp: 630 });
    expect(domainEconomies.get(liege.id)?.autoTributeReceivedGp).toBe(630);
    expect(feudalRealmNetwork.byDomainId.get(vassal.id)).toMatchObject({
      directFamilies: 425, directFiscalFamilies: 375, tributePaidToLiegeGp: 630,
    });
    expect(feudalRealmNetwork.byDomainId.get(liege.id)).toMatchObject({
      realmTotalFamilies: 425, realmFiscalFamilies: 375, autoTributeReceivedGp: 630,
    });

    const withHamlet = computeDomainEconomies({
      ...simulationWorld(layers, [liege, vassal], territories, DEMO_RULES, [hamlet50]),
      mines: [mineOverridden],
      miningRules: MINING_RULES,
    });
    const withoutHamlet = computeDomainEconomies({
      ...simulationWorld(layers, [liege, vassal], territories, DEMO_RULES),
      mines: [mineOverridden],
      miningRules: MINING_RULES,
    });

    const vLedger = withHamlet.get(vassal.id)!;
    const vLedgerNoHamlet = withoutHamlet.get(vassal.id)!;
    // H-09: <75 unfortified hamlet must NOT inflate vassal tribute
    expect(vLedger.autoTributePaidGp).toBe(vLedgerNoHamlet.autoTributePaidGp);
    // H-09: overridden territorial mine must not report regalian/erbkux sub-totals exceeding miningRevenueGp
    expect(vLedger.miningRegalianRevenueGp).toBe(0);
    expect(vLedger.miningErbkuxRevenueGp).toBe(0);
    // M-11: weightedAverageLV reflects pre-Transitional raw LV (6), not post-discount (4)
    expect(vLedger.weightedAverageLV).toBeCloseTo(6, 6);
  });
});

describe('revenue attribution', () => {
  it('splits a uniform cell equally between its owners', () => {
    const domA = makeDomain('dom-a', 'Barony A', {
      fiscal: { ...createDefaultDomainFiscalSettings(), ruralTaxRateGp: 2 },
    });
    const domB = makeDomain('dom-b', 'Barony B', {
      fiscal: { ...createDefaultDomainFiscalSettings(), ruralTaxRateGp: 2 },
    });
    const coord = { q: 0, r: 0 };

    const demo = createDefaultHexDemographics(1000);
    demo.whole = {
      ...createDefaultRuralProfile(1000),
      ruralFamilies: 1000,
      churchMode: 'families',
      churchFamilies: 100,
      churchSharePct: 10,
      secularSerfdom: { full_serf: 600, two_thirds_serf: 150, one_third_serf: 90, freeholder: 60 },
      churchSerfdom: serfdom({ full_serf: 100 }),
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
    const wholeLedger = computeDomainEconomies(simulationWorld(layers, [domA], wholeTerritories, rules)).get(
      domA.id,
    )!;

    // Split 50/50 along vertical axis between Domain A and Domain B
    let splitTerritories = assignTerritoryPieces([], domA.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    splitTerritories = assignTerritoryPieces(splitTerritories, domB.id, [
      { resolution: 6, coord, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const splitLedgers = computeDomainEconomies(simulationWorld(layers, [domA, domB], splitTerritories, rules));
    const ledA = splitLedgers.get(domA.id)!;
    const ledB = splitLedgers.get(domB.id)!;

    expect(ledA.ruralFamilies).toBeCloseTo(500, 6);
    expect(ledB.ruralFamilies).toBeCloseTo(500, 6);
    expect(ledA.ruralLandRevenueGp + ledB.ruralLandRevenueGp).toBeCloseTo(wholeLedger.ruralLandRevenueGp, 6);
    expect(ledA.totalRevenueGp + ledB.totalRevenueGp).toBeCloseTo(wholeLedger.totalRevenueGp, 6);
    expect(
      ledA.ecclesiasticalEstates.estimatedLandlordRevenueGp +
        ledB.ecclesiasticalEstates.estimatedLandlordRevenueGp,
    ).toBeCloseTo(wholeLedger.ecclesiasticalEstates.estimatedLandlordRevenueGp, 6);
  });

  it('accounts for independent half profiles', () => {
    const domA = makeDomain('dom-a', 'West Barony', {
      fiscal: { ...createDefaultDomainFiscalSettings(), ruralTaxRateGp: 2 },
    });
    const domB = makeDomain('dom-b', 'East Barony', {
      fiscal: { ...createDefaultDomainFiscalSettings(), ruralTaxRateGp: 1 },
    });
    const coord = { q: 1, r: -1 };

    const demo = createDefaultHexDemographics(0);
    demo.halfOverrides = {
      axis: 'vertical',
      negative: {
        ...createDefaultRuralProfile(600),
        ruralFamilies: 600,
        secularSerfdom: serfdom({ full_serf: 600 }),
      },
      positive: {
        ...createDefaultRuralProfile(300),
        ruralFamilies: 300,
        secularSerfdom: serfdom({ freeholder: 300 }),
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

    const ledgers = computeDomainEconomies(
      simulationWorld(layers, [domA, domB], territories, createDefaultDemographicRules()),
    );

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

  it('conserves land and church revenue across nested ownership', () => {
    const domHost = makeDomain('dom-host', 'Host Duchy', { fiscal: { ...createDefaultDomainFiscalSettings() } });
    const domEnclave3 = makeDomain('dom-enc3', '3-mi Priory', {
      fiscal: { ...createDefaultDomainFiscalSettings() },
    });
    const domEnclave1 = makeDomain('dom-enc1', '1-mi Estate', {
      fiscal: { ...createDefaultDomainFiscalSettings() },
    });

    const demo = createDefaultHexDemographics(1200);
    demo.whole = {
      ...createDefaultRuralProfile(1200),
      ruralFamilies: 1200,
      churchMode: 'families',
      churchFamilies: 240,
      churchSharePct: 20,
      secularSerfdom: { full_serf: 720, two_thirds_serf: 120, one_third_serf: 60, freeholder: 60 },
      churchSerfdom: serfdom({ full_serf: 180, two_thirds_serf: 60 }),
    };

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      hasRiver: true,
      demographics: demo,
      landValue: makeLV({ baseRoll: 7 }),
    });

    const rules = createDefaultDemographicRules();

    // Baseline: Host owns full 6-mi hex (0,0)
    const baseTerr = assignTerritoryPieces([], domHost.id, [cell(6)]);
    const baseLedger = computeDomainEconomies(simulationWorld(layers, [domHost], baseTerr, rules)).get(
      domHost.id,
    )!;

    // Carve a 3-mi enclave at (0,0) AND a nested 1-mi enclave at (0,0) inside the 6-mi hex
    let carvedTerr = assignTerritoryPieces(baseTerr, domEnclave3.id, [cell(3)]);
    carvedTerr = assignTerritoryPieces(carvedTerr, domEnclave1.id, [cell(1)]);

    const carvedLedgers = computeDomainEconomies(
      simulationWorld(layers, [domHost, domEnclave3, domEnclave1], carvedTerr, rules),
    );

    const host = carvedLedgers.get(domHost.id)!;
    const enc3 = carvedLedgers.get(domEnclave3.id)!;
    const enc1 = carvedLedgers.get(domEnclave1.id)!;

    // Every enclave must have strictly positive shares and sum to exact original whole
    expect(enc3.ruralLandRevenueGp).toBeGreaterThan(0);
    expect(enc1.ruralLandRevenueGp).toBeGreaterThan(0);
    expect(host.ruralLandRevenueGp).toBeLessThan(baseLedger.ruralLandRevenueGp);

    expect(host.ruralFamilies + enc3.ruralFamilies + enc1.ruralFamilies).toBeCloseTo(baseLedger.ruralFamilies, 5);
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

  it('applies fine land values without duplicating families', () => {
    const dom = makeDomain('dom-fine-lv', 'Valley Barony', {
      fiscal: { ...createDefaultDomainFiscalSettings(), ruralTaxRateGp: 2 },
    });
    const layers = createEmptyMultiscaleLayers();

    // 6-mi hex (0,0) has 1,000 full serfs and LV = 6
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(1000),
      landValue: makeLV({ landValueOverride: 6 }),
    });

    // Centered 3-mi hex (0,0) covers exact 1/4 of 6-mi (0,0) and overrides ONLY landValue -> LV 9 (no demographics override)
    layers.hexes3mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      landValue: makeLV({ landValueOverride: 9 }),
    });

    const terr = assignTerritoryPieces([], dom.id, [cell(6)]);

    const rules = createDefaultDemographicRules();
    const ledger = computeDomainEconomies(simulationWorld(layers, [dom], terr, rules)).get(dom.id)!;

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

  it('excludes unfortified hamlets below 75 families', () => {
    const dom = makeDomain('dom-hamlet', 'Border Barony', {
      fiscal: { ...createDefaultDomainFiscalSettings(), defaultUrbanTaxRateGp: 2 },
    });
    const coord = { q: 0, r: 0 };
    const terr = assignTerritoryPieces([], dom.id, [{ resolution: 6, coord, part: { kind: 'full' } }]);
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
      ...geometry,
      domains: [dom],
      territories: terr,
      settlements: [includedHamlet, freeHamlet],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      demographicRules: createDefaultDemographicRules(),
    }).get(dom.id)!;

    expect(ledger.includedSettlements).toHaveLength(1);
    expect(ledger.excludedFreeCities).toHaveLength(1);
    expect(ledger).toMatchObject({
      urbanFamilies: 40,
      tradeRevenueGp: 0,
      urbanServiceRevenueGp: 0,
      urbanTaxRevenueGp: 0,
      monopolyRevenueGp: 0,
      liturgyExpenseGp: 0,
      garrisonExpenseGp: 0,
      titheExpenseGp: 0,
      upkeepExpenseGp: 0,
      totalRevenueGp: 0,
      totalExpensesGp: 0,
      netMonthlyIncomeGp: 0,
    });
  });

  it('charges stronghold maintenance on the total of direct holdings', () => {
    const domCiv = {
      ...makeDomain('dom-civ', 'Civilized Barony', {
        fiscal: { ...createDefaultDomainFiscalSettings(), strongholdValueGp: 10000 },
      }),
      classification: 'civilized' as const,
    };
    const domBorder = {
      ...makeDomain('dom-border', 'Border March', {
        fiscal: { ...createDefaultDomainFiscalSettings(), strongholdValueGp: 0 },
      }),
      classification: 'borderlands' as const,
    };
    const domOut = {
      ...makeDomain('dom-out', 'Outlands Keep', {
        fiscal: { ...createDefaultDomainFiscalSettings(), strongholdValueGp: 15000 },
      }),
      classification: 'outlands' as const,
    };

    const c0 = { q: 0, r: 0 };
    const c1 = { q: 1, r: 0 };
    const c2 = { q: 2, r: 0 };
    const pt0 = hexToImagePoint(c0, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);
    const pt1 = hexToImagePoint(c1, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);

    // Civilized owns 1.5 six-mile hexes -> RR p. 338 min = 15,000 × 1.5 = 22,500 gp
    // Borderlands owns 0.5 six-mile hex -> RR p. 338 min = 22,500 × 0.5 = 11,250 gp
    // Outlands owns 1.0 six-mile hex -> RR p. 338 min = 30,000 × 1.0 = 30,000 gp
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
      ...geometry,
      domains: [domCiv, domBorder, domOut],
      territories,
      settlements: [keepTown, freeWalledCity, borderTower],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      demographicRules: createDefaultDemographicRules(),
    });

    const civ = ledgers.get(domCiv.id)!;
    // 40,000 settlement + 10,000 rural extra = 50,000 total (Free City 90,000 excluded!)
    expect(civ.effectiveSixMileHexes).toBeCloseTo(1.5, 4);
    expect(civ).toMatchObject({
      settlementStrongholdValueGp: 40000,
      domainExtraStrongholdValueGp: 10000,
      totalStrongholdValueGp: 50000,
      minimumStrongholdValueGp: 22500,
      strongholdBenchmarkDeltaGp: 27500,
      assumeMinimumStrongholdBuilt: false,
    });
    expect(civ.strongholdMaintenanceGp).toBeCloseTo(250, 6); // 0.5% of 50,000
    expect(civ.includedSettlements.find((s) => s.settlementId === 'stl-keep')?.strongholdValueGp).toBe(40000);
    expect(civ.excludedFreeCities.find((s) => s.settlementId === 'stl-free')?.strongholdValueGp).toBe(90000);

    const border = ledgers.get(domBorder.id)!;
    expect(border.effectiveSixMileHexes).toBeCloseTo(0.5, 4);
    expect(border).toMatchObject({
      settlementStrongholdValueGp: 8000,
      domainExtraStrongholdValueGp: 0,
      totalStrongholdValueGp: 8000,
      minimumStrongholdValueGp: 11250,
      strongholdBenchmarkDeltaGp: -3250,
      assumeMinimumStrongholdBuilt: false,
    });
    expect(border.strongholdMaintenanceGp).toBeCloseTo(40, 6); // 0.5% of 8,000

    const out = ledgers.get(domOut.id)!;
    expect(out.effectiveSixMileHexes).toBeCloseTo(1.0, 4);
    expect(out).toMatchObject({
      settlementStrongholdValueGp: 0,
      domainExtraStrongholdValueGp: 15000,
      totalStrongholdValueGp: 15000,
      minimumStrongholdValueGp: 30000,
      strongholdBenchmarkDeltaGp: -15000,
      assumeMinimumStrongholdBuilt: false,
    });
    expect(out.strongholdMaintenanceGp).toBeCloseTo(75, 6); // 0.5% of 15,000

    // Turning on assumeMinimumStrongholdBuilt clears shortfall without adding extra 0.5%/mo maintenance
    const domAssumed = {
      ...domOut,
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        strongholdValueGp: 0,
        assumeMinimumStrongholdBuilt: true,
      },
    };
    const assumedLedgers = computeDomainEconomies({
      ...geometry,
      domains: [domAssumed],
      territories: assignTerritoryPieces([], domAssumed.id, [
        { resolution: 6, coord: c2, part: { kind: 'full' } },
      ]),
      settlements: [],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      demographicRules: createDefaultDemographicRules(),
    });
    const assumed = assumedLedgers.get(domAssumed.id)!;
    expect(assumed).toMatchObject({
      totalStrongholdValueGp: 0,
      minimumStrongholdValueGp: 30000,
      assumeMinimumStrongholdBuilt: true,
      strongholdBenchmarkDeltaGp: 0,
      strongholdMaintenanceGp: 0,
    });
  });

  it('uses finer terrain and rivers in the ledger', () => {
    const dom = makeDomain('d-forest', 'Sylvan Barony');
    const territories = assignTerritoryPieces([], dom.id, [cell(6)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'forest', // expected LV = 6 gp/fam
      demographics: createDefaultHexDemographics(360),
    });
    // Centered 3-mi cell edited to Mountains (expected LV = 4 gp/fam), NO demographics or landValue override
    layers.hexes3mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'mountains' });

    const fineLv = evaluateHexLandValue({
      ...geometry,
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [],
    });
    expect(fineLv.effectiveLV).toBe(4);

    const ledger = computeDomainEconomies(simulationWorld(layers, [dom], territories, DEMO_RULES)).get(dom.id)!;

    // 1/4 area (90 fam) @ 4 gp/fam = 360 gp; 3/4 area (270 fam) @ 6 gp/fam = 1,620 gp -> 1,980 gp
    expect(ledger.ruralFamilies).toBeCloseTo(360, 6);
    expect(ledger.ruralLandRevenueGp).toBeCloseTo(1980, 6);
    const summedContributionFamilies = ledger.ruralContributions.reduce((sum, c) => sum + c.ruralFamilies, 0);
    expect(summedContributionFamilies).toBeCloseTo(360, 6);

    // Also verify a finer river edit (Forest 6 -> River 7 on 1/4 of area -> 90*7 + 270*6 = 2,250 gp)
    const layersRiver = createEmptyMultiscaleLayers();
    layersRiver.hexes6mi['0,0'] = layers.hexes6mi['0,0'];
    layersRiver.hexes3mi['0,0'] = makeHex(0, 0, { civilized: true, terrain: 'forest', hasRiver: true });
    const riverLedger = computeDomainEconomies(simulationWorld(layersRiver, [dom], territories, DEMO_RULES)).get(
      dom.id,
    )!;
    expect(riverLedger.ruralFamilies).toBeCloseTo(360, 6);
    expect(riverLedger.ruralLandRevenueGp).toBeCloseTo(2250, 6);
  });

  it('agrees with settlement cards at the hamlet threshold', () => {
    const domDefault = makeDomain('d-def', 'Default Barony');
    const domCustom = makeDomain('d-cust', 'High-Tax Barony', {
      fiscal: { defaultUrbanTaxRateGp: 5, garrisonRateGp: 4 } as DomainFiscalSettings,
    });

    const terrDefault = assignTerritoryPieces([], domDefault.id, [cell(6)]);
    const terrCustom = assignTerritoryPieces([], domCustom.id, [cell(6, 1)]);

    const c0 = hexToImagePoint({ q: 0, r: 0 }, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);
    const c1 = hexToImagePoint({ q: 1, r: 0 }, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);

    const hamlet50 = makeSettlement('stl-hamlet', c0.x, c0.y, 50, {
      domainIdOverride: null,
      settlementType: 'hamlet',
      isFortified: false,
    });
    const village100 = makeSettlement('stl-village', c1.x, c1.y, 100, {
      domainIdOverride: null,
      settlementType: 'village',
    });

    // 1. 50-family non-fortified hamlet: 0 gp gross and net in BOTH card and ledger
    const hamletCard = computeSettlementUrbanRevenue(
      hamlet50,
      getSettlementFiscalRatesForDomain(domDefault),
      DEMO_RULES,
    );
    const hamletLedger = computeDomainEconomies(
      simulationWorld(createEmptyMultiscaleLayers(), [domDefault], terrDefault, DEMO_RULES, [hamlet50]),
    ).get(domDefault.id)!;

    expect(hamletCard.grossMonthlyGp).toBe(0);
    expect(hamletCard.netMonthlyGp).toBe(0);
    expect(hamletLedger).toMatchObject({ totalRevenueGp: 0, totalExpensesGp: 0, netMonthlyIncomeGp: 0 });
    expect(hamletLedger.includedSettlements[0]!.grossRevenueGp).toBe(0);
    expect(hamletLedger.includedSettlements[0]!.netContributionGp).toBe(0);

    // 2. 100-family village in domain with 5 gp urban tax and 4 gp garrison: 300 gp net in BOTH card and ledger
    const villageCard = computeSettlementUrbanRevenue(
      village100,
      getSettlementFiscalRatesForDomain(domCustom),
      DEMO_RULES,
    );
    const villageLedger = computeDomainEconomies(
      simulationWorld(createEmptyMultiscaleLayers(), [domCustom], terrCustom, DEMO_RULES, [village100]),
    ).get(domCustom.id)!;

    expect(villageCard).toMatchObject({ grossMonthlyGp: 1000, expensesMonthlyGp: 700, netMonthlyGp: 300 });
    expect(villageLedger.totalRevenueGp).toBe(villageCard.grossMonthlyGp);
    expect(villageLedger.totalExpensesGp).toBe(villageCard.expensesMonthlyGp);
    expect(villageLedger.netMonthlyIncomeGp).toBe(villageCard.netMonthlyGp);
    expect(villageLedger.includedSettlements[0]!.netContributionGp).toBe(300);
  });

  it('calculates domain-level monopolies with Helgeran presets (0.17/0.31/0.64), custom rates, and additive local overrides', () => {
    const domain = makeDomain('dom-roth', 'Rothslovien (Sloven Pass)', {
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        monopolies: [
          {
            id: 'mon-gems',
            name: 'Gems',
            tier: 'precious',
            ratePerFamilyGp: 0.64,
            scope: 'personal_domain',
            includeFreeCities: false,
            notes: 'Precious gem charter',
          },
          {
            id: 'mon-salt',
            name: 'Salt',
            tier: 'common',
            ratePerFamilyGp: 0.17,
            scope: 'personal_domain',
            includeFreeCities: false,
            notes: 'Common salt charter',
          },
        ],
      },
    });
    const grid6 = gridConfigForResolution(BASE_GRID, 6);
    const pt = (q: number) => hexToImagePoint({ q, r: 0 }, grid6, CALIBRATION);
    const territories = assignTerritoryPieces([], domain.id, [
      cell(6, 0),
      cell(6, 1),
      cell(6, 2),
      cell(6, 3),
    ]);

    const settlements: SettlementRecord[] = [
      makeSettlement('stl-sp', pt(0).x, pt(0).y, 2600, {
        name: 'Sloven Pass',
        settlementType: 'city',
        monopolyRatePerFamilyGp: 0,
      }),
      makeSettlement('stl-brod', pt(1).x, pt(1).y, 700, {
        name: 'Brod & Towns',
        settlementType: 'large_town',
        monopolyRatePerFamilyGp: 0.1, // additive local settlement charter = +70 gp
      }),
      makeSettlement('stl-fort', pt(2).x, pt(2).y, 33, {
        name: 'Stronghold Hamlet',
        settlementType: 'hamlet',
        isFortified: true,
      }),
      // Non-fortified <75 hamlet dissolves into rural peasantry (RR p. 352) -> excluded from monopoly base
      makeSettlement('stl-unfort', pt(3).x, pt(3).y, 50, {
        name: 'Unfortified Hamlet',
        settlementType: 'hamlet',
        isFortified: false,
      }),
    ];

    const ledger = computeDomainEconomies(
      simulationWorld(createEmptyMultiscaleLayers(), [domain], territories, DEMO_RULES, settlements),
    ).get(domain.id)!;

    // Qualifying urban families = 2600 + 700 + 33 = 3333 (50-fam unfortified hamlet excluded)
    expect(ledger.domainMonopolyContributions).toHaveLength(2);
    expect(ledger.domainMonopolyContributions[0]).toMatchObject({
      monopolyId: 'mon-gems',
      name: 'Gems',
      tier: 'precious',
      ratePerFamilyGp: 0.64,
      totalUrbanFamilies: 3333,
    });
    expect(ledger.domainMonopolyContributions[0]!.monthlyRevenueGp).toBeCloseTo(3333 * 0.64, 6);
    expect(ledger.domainMonopolyContributions[1]!.monthlyRevenueGp).toBeCloseTo(3333 * 0.17, 6);

    // Domain charters = 3333 * (0.64 + 0.17) = 2699.73 gp; local settlement monopoly = 700 * 0.1 = 70 gp
    expect(ledger.domainMonopolyRevenueGp).toBeCloseTo(2699.73, 4);
    expect(ledger.settlementMonopolyRevenueGp).toBeCloseTo(70, 6);
    expect(ledger.monopolyRevenueGp).toBeCloseTo(2769.73, 4);
    expect(ledger.totalRevenueGp).toBeCloseTo(
      ledger.landRevenueGp +
        ledger.serviceRevenueGp +
        ledger.taxRevenueGp +
        ledger.tradeRevenueGp +
        ledger.monopolyRevenueGp,
      6,
    );
    expect(ledger.incomeForXpPurposesGp).toBeCloseTo(ledger.netMonthlyIncomeGp, 6);
  });

  it('supports personal_domain vs whole_realm monopoly scopes and optional Free Cities across vassal tiers', () => {
    const duchy = makeDomain('dom-duchy', 'Grand Duchy', {
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        monopolies: [
          {
            id: 'm-dom-nofc',
            name: 'Timber',
            tier: 'common',
            ratePerFamilyGp: 0.17,
            scope: 'personal_domain',
            includeFreeCities: false,
            notes: '',
          },
          {
            id: 'm-dom-fc',
            name: 'Wool',
            tier: 'generic',
            ratePerFamilyGp: 0.31,
            scope: 'personal_domain',
            includeFreeCities: true,
            notes: '',
          },
          {
            id: 'm-realm-nofc',
            name: 'Gems',
            tier: 'precious',
            ratePerFamilyGp: 0.64,
            scope: 'whole_realm',
            includeFreeCities: false,
            notes: '',
          },
          {
            id: 'm-realm-fc',
            name: 'Spices',
            tier: 'custom',
            ratePerFamilyGp: 0.5,
            scope: 'whole_realm',
            includeFreeCities: true,
            notes: 'Custom imperial spice charter',
          },
        ],
      },
    });
    const county = makeDomain('dom-county', 'Vassal County', {
      liegeDomainId: duchy.id,
      fiscal: createDefaultDomainFiscalSettings(),
    });
    const barony = makeDomain('dom-barony', 'Sub-Vassal Barony', {
      liegeDomainId: county.id,
      fiscal: createDefaultDomainFiscalSettings(),
    });

    const grid6 = gridConfigForResolution(BASE_GRID, 6);
    const pt = (q: number) => hexToImagePoint({ q, r: 0 }, grid6, CALIBRATION);
    let territories = assignTerritoryPieces([], duchy.id, [cell(6, 0)]);
    territories = assignTerritoryPieces(territories, county.id, [cell(6, 1)]);
    territories = assignTerritoryPieces(territories, barony.id, [cell(6, 2)]);

    const settlements: SettlementRecord[] = [
      makeSettlement('s-d-reg', pt(0).x, pt(0).y, 1000, { name: 'Ducal Seat', settlementType: 'large_town' }),
      makeSettlement('s-d-fc', pt(0).x, pt(0).y, 400, {
        name: 'Ducal Free City',
        settlementType: 'large_village',
        isFreeCity: true,
      }),
      makeSettlement('s-c-reg', pt(1).x, pt(1).y, 500, { name: 'County Town', settlementType: 'small_town' }),
      makeSettlement('s-c-fc', pt(1).x, pt(1).y, 200, {
        name: 'County Free City',
        settlementType: 'village',
        isFreeCity: true,
      }),
      makeSettlement('s-b-reg', pt(2).x, pt(2).y, 300, { name: 'Barony Town', settlementType: 'large_village' }),
    ];

    const state = computeDomainFiscalState(
      simulationWorld(
        createEmptyMultiscaleLayers(),
        [duchy, county, barony],
        territories,
        DEMO_RULES,
        settlements,
      ),
    );

    const duchyLedger = state.domainEconomies.get(duchy.id)!;
    const countyLedger = state.domainEconomies.get(county.id)!;
    const baronyLedger = state.domainEconomies.get(barony.id)!;

    // 1. Personal Domain (no Free Cities): 1000 * 0.17 = 170
    expect(duchyLedger.domainMonopolyContributions[0]).toMatchObject({
      directUrbanFamilies: 1000,
      subordinateUrbanFamilies: 0,
      freeCityUrbanFamilies: 0,
      totalUrbanFamilies: 1000,
    });
    expect(duchyLedger.domainMonopolyContributions[0]!.monthlyRevenueGp).toBeCloseTo(170, 6);

    // 2. Personal Domain (+ Free Cities): (1000 + 400) * 0.31 = 434
    expect(duchyLedger.domainMonopolyContributions[1]).toMatchObject({
      directUrbanFamilies: 1000,
      subordinateUrbanFamilies: 0,
      freeCityUrbanFamilies: 400,
      totalUrbanFamilies: 1400,
    });
    expect(duchyLedger.domainMonopolyContributions[1]!.monthlyRevenueGp).toBeCloseTo(434, 6);

    // 3. Whole Realm (no Free Cities): (1000 + 500 + 300) * 0.64 = 1152
    expect(duchyLedger.domainMonopolyContributions[2]).toMatchObject({
      directUrbanFamilies: 1000,
      subordinateUrbanFamilies: 800,
      freeCityUrbanFamilies: 0,
      totalUrbanFamilies: 1800,
    });
    expect(duchyLedger.domainMonopolyContributions[2]!.monthlyRevenueGp).toBeCloseTo(1152, 6);

    // 4. Whole Realm (+ Free Cities): (1000 + 800 + 400 + 200) * 0.50 = 1200
    expect(duchyLedger.domainMonopolyContributions[3]).toMatchObject({
      directUrbanFamilies: 1000,
      subordinateUrbanFamilies: 800,
      freeCityUrbanFamilies: 600,
      totalUrbanFamilies: 2400,
    });
    expect(duchyLedger.domainMonopolyContributions[3]!.monthlyRevenueGp).toBeCloseTo(1200, 6);

    expect(duchyLedger.domainMonopolyRevenueGp).toBeCloseTo(170 + 434 + 1152 + 1200, 6);
    expect(duchyLedger.monopolyRevenueGp).toBeCloseTo(2956, 6);

    // Vassals do not receive the sovereign's monopoly revenue (zero double-counting)
    expect(countyLedger.monopolyRevenueGp).toBe(0);
    expect(baronyLedger.monopolyRevenueGp).toBe(0);
  });

  it('handles cyclic liege links, unfortified <75 Free City hamlets, and 0-urban domains safely', () => {
    const domA = makeDomain('dom-cyc-a', 'Cycle A', {
      liegeDomainId: 'dom-cyc-b',
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        monopolies: [
          {
            id: 'm-cyc',
            name: 'Silk',
            tier: 'custom',
            ratePerFamilyGp: 0.125,
            scope: 'whole_realm',
            includeFreeCities: true,
            notes: '',
          },
        ],
      },
    });
    const domB = makeDomain('dom-cyc-b', 'Cycle B', {
      liegeDomainId: 'dom-cyc-a',
      fiscal: createDefaultDomainFiscalSettings(),
    });
    const domEmpty = makeDomain('dom-zero-urban', 'Rural Only', {
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        monopolies: [
          {
            id: 'm-zero',
            name: 'Salt',
            tier: 'common',
            ratePerFamilyGp: 0.17,
            scope: 'personal_domain',
            includeFreeCities: true,
            notes: '',
          },
        ],
      },
    });

    const grid6 = gridConfigForResolution(BASE_GRID, 6);
    const pt = (q: number) => hexToImagePoint({ q, r: 0 }, grid6, CALIBRATION);
    let territories = assignTerritoryPieces([], domA.id, [cell(6, 0)]);
    territories = assignTerritoryPieces(territories, domB.id, [cell(6, 1)]);
    territories = assignTerritoryPieces(territories, domEmpty.id, [cell(6, 2)]);

    const settlements: SettlementRecord[] = [
      makeSettlement('s-a-town', pt(0).x, pt(0).y, 400, { name: 'A Town', settlementType: 'large_village' }),
      // Unfortified <75 hamlet marked Free City still dissolves per RR p. 352 -> 0 monopoly families
      makeSettlement('s-a-tiny-fc', pt(0).x, pt(0).y, 40, {
        name: 'Tiny Free Hamlet',
        settlementType: 'hamlet',
        isFortified: false,
        isFreeCity: true,
      }),
      makeSettlement('s-b-town', pt(1).x, pt(1).y, 200, { name: 'B Town', settlementType: 'village' }),
    ];

    const ledgers = computeDomainEconomies(
      simulationWorld(
        createEmptyMultiscaleLayers(),
        [domA, domB, domEmpty],
        territories,
        DEMO_RULES,
        settlements,
      ),
    );

    const ledgerA = ledgers.get(domA.id)!;
    const ledgerEmpty = ledgers.get(domEmpty.id)!;
    expect(Number.isFinite(ledgerA.monopolyRevenueGp)).toBe(true);
    // Unfortified <75 Free City hamlet excluded (0 freeCityUrbanFamilies); exact 3-decimal rate preserved in formula
    expect(ledgerA.domainMonopolyContributions[0]!.freeCityUrbanFamilies).toBe(0);
    expect(ledgerA.domainMonopolyContributions[0]!.formulaSummary).toContain('0.125 gp');
    expect(ledgerEmpty.domainMonopolyContributions[0]!.totalUrbanFamilies).toBe(0);
    expect(ledgerEmpty.monopolyRevenueGp).toBe(0);
  });
});
