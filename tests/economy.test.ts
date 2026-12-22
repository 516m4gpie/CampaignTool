import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey } from '../src/campaign/hexData';
import { type SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
  type AxialCoord,
} from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  assignTerritoryPieces,
  sanitizeDomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import { createDefaultDwarvenVaultConfig } from '../src/politics/politicsTypes';
import {
  computeDomainDemographics,
  computeRegionalDemographicsSummary,
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
} from '../src/simulation/demographics';
import {
  computeDomainEconomies,
  computeDomainFiscalState,
  createDefaultDomainFiscalSettings,
  createDefaultHexLandValueData,
  evaluateHexOverlayEconomyFast,
  type HexLandValueData,
} from '../src/simulation/economy';
import { getEconomyOverlayFill } from '../src/map/canvasRenderer';
import { createDefaultMineRecord } from '../src/simulation/mining';
import { createDefaultMiningRules } from '../src/simulation/miningTypes';
import {
  cell,
  eastHalf,
  westHalf,
  fiscalDomain,
  geometry,
  makeDomain,
  makeHex,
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
  it('agrees on split-hex tax and land income in each owner’s ledger and on the map', () => {
    const owner = (id: string, ruralTaxRateGp: number) => makeDomain(id, id, {
      fiscal: { ...createDefaultDomainFiscalSettings(), ruralTaxRateGp },
    });
    const domains = [owner('west', 2), owner('east', 1)];
    const west = assignTerritoryPieces([], 'west', [cell(6, 0, 0, westHalf)]);
    const claims = assignTerritoryPieces(west, 'east', [cell(6, 0, 0, eastHalf)]);
    const demographics = createDefaultHexDemographics();
    demographics.halfOverrides = {
      axis: 'vertical',
      negative: { ...createDefaultRuralProfile(600), secularSerfdom: serfdom({ full_serf: 600 }) },
      positive: { ...createDefaultRuralProfile(300), secularSerfdom: serfdom({ freeholder: 300 }) },
    };
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true, terrain: 'farmland', demographics, landValue: makeLV({ landValueOverride: 6 }),
    });

    const ledger = computeDomainEconomies(simulationWorld(layers, domains, claims, DEMO_RULES));
    const overlay = evaluateHexOverlayEconomyFast(
      { q: 0, r: 0 }, 6, layers, domains, claims, [], BASE_GRID, CALIBRATION, DEMO_RULES,
    )!;
    for (const [id, side, land, service, tax] of [
      ['west', 'negative', 3600, 2400, 1200],
      ['east', 'positive', 0, 0, 300],
    ] as const) {
      const account = ledger.get(id)!;
      expect(account.ruralLandRevenueGp, id).toBeCloseTo(land);
      expect(account.ruralServiceRevenueGp, id).toBeCloseTo(service);
      expect(account.ruralTaxRevenueGp, id).toBeCloseTo(tax);
      expect(overlay.halfSplit![side].ruralRevenueGp, id).toBeCloseTo(land + service + tax);
    }
    expect(overlay.whole.ruralRevenueGp).toBeCloseTo(7500);
    const half = overlay.halfSplit!.positive;
    const equivalent = { ...half, ruralRevenueGp: half.ruralRevenueGp / 2 };
    expect(getEconomyOverlayFill('rural_revenue', half, 6, 0.5)?.fill)
      .toBe(getEconomyOverlayFill('rural_revenue', equivalent, 3)?.fill);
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

  it('computes BtA / RR Dwarven Vault piltgarin revenue, forest timber cap, Need-to-Feed, and RAW auto-militia net income accurately', () => {
    // Rules Lawyer verified vector: 2 Outlands 6-mi hexes, 200 peasant fam @ LV 4, 100 piltgarin (LV 4),
    // 200 Iron dwarf_bta miners (10 gp labor rev), 100 urban fam (Cl. VI, RAW 1 gp trade w/o racial bonus).
    const vaultBase = makeDomain('dom-vault', 'Azen Vault', {
      domainType: 'dwarven',
      isDwarvenDomain: true,
      classification: 'outlands',
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        garrisonRateGp: 2, // Outlands RAW cash garrison (2 gp cash + 2 gp auto militia = 4 gp effective)
        ruralTaxRateGp: 2,
        defaultUrbanTaxRateGp: 2,
        liturgyRateGp: 1,
        titheRateGp: 1,
        upkeepRateGp: 1,
      },
      dwarvenVault: {
        ...createDefaultDwarvenVaultConfig(),
        piltgarinFamilies: 100,
        aboveGroundStrongholdValueGp: 5000,
      },
    });

    const layers = createEmptyMultiscaleLayers();
    const lv4: HexLandValueData = {
      ...createDefaultHexLandValueData(),
      landValueOverride: 4,
      oreMode: 'bta_mines',
    };
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHex(0, 0, {
      terrain: 'mountains',
      landValue: lv4,
      demographics: createDefaultHexDemographics(100),
    });
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHex(1, 0, {
      terrain: 'hills',
      landValue: lv4,
      demographics: createDefaultHexDemographics(100),
    });
    // Adjacent 6-mi forest hex gives 1 qualifying forest hex -> 300 piltgarin cap
    layers.hexes6mi[hexKey({ q: 0, r: 1 })] = makeHex(0, 1, { terrain: 'forest' });

    const territories = assignTerritoryPieces([], vaultBase.id, [cell(6, 0, 0), cell(6, 1, 0)]);
    const vaultPt = hexToImagePoint({ q: 0, r: 0 }, BASE_GRID, CALIBRATION);
    const settlements: SettlementRecord[] = [
      makeSettlement('stl-vault', vaultPt.x, vaultPt.y, 100, {
        name: 'Vault Market',
        settlementType: 'village',
        racialTradeBonusOverride: false, // Pure RAW 1 gp trade (no C1028 +0.5 bonus)
        strongholdValueGp: 60000,
      }),
    ];
    const mines = [
      {
        ...createDefaultMineRecord({
          id: 'mine-iron',
          name: 'Deep Iron Seam',
          depositType: 'iron',
          laborRegime: 'dwarf_bta',
          x: vaultPt.x,
          y: vaultPt.y,
        }),
        assignedFamilies: 200,
      },
    ];

    const state = computeDomainFiscalState({
      ...simulationWorld(layers, [vaultBase], territories, DEMO_RULES, settlements),
      mines,
      miningRules: MINING_RULES,
    });
    const ledger = state.domainEconomies.get(vaultBase.id)!;

    // Gross: 800 peasant LV + 400 piltgarin LV + 2,000 mining + 1,200 rural/pilt service + 600 rural/pilt tax + 700 urban = 5,700 gp
    expect(ledger.piltgarinFamilies).toBe(100);
    expect(ledger.piltgarinLandRevenueGp).toBe(400);
    expect(ledger.totalFamilies).toBe(600);
    expect(ledger.totalRevenueGp).toBeCloseTo(5700, 4);
    // Outlands RAW cash garrison (2 gp/fam) + liturgies/tithe/upkeep (3 gp/fam) = 3,000 gp + 300 gp stronghold maint (0.5% of 60k) = 3,300 gp
    expect(ledger.garrisonExpenseGp).toBeCloseTo(1200, 4); // 600 * 2 gp
    expect(ledger.netMonthlyIncomeGp).toBeCloseTo(2400, 4); // 5700 - 3000 - 300 stronghold maint
    expect(ledger.autoMilitiaGarrisonCreditGp).toBe(2);
    expect(ledger.dwarvenVaultSummary).toMatchObject({
      piltgarinFamilies: 100,
      autoDetectedForestHexes: 1,
      qualifyingForestHexes: 1,
      piltgarinCap: 300,
      piltgarinExceedsCap: false,
      needToFeedDemand: 300, // 100 urban + 200 mining
      needToFeedSupply: 600, // 200 peasant + 4*100 piltgarin
      needToFeedShortfall: 0,
      aboveGroundExceedsCap: false, // 5k / 60k = 8.3% <= 25%
      workGangMineCount: 0,
    });
    expect(ledger.levySummary).toMatchObject({
      levyLabel: 'Dwarven Trained Militia',
      maxTroops: 133, // floor(600 * 2 / 9)
      autoGarrisonCreditGpPerFam: 2,
    });
    expect(state.feudalRealmNetwork.byDomainId.get(vaultBase.id)!.warnings).toEqual([
      'By This Axe p. 194 dwarven urban founding benchmark is ≥ 250 peasant families (currently 200).',
    ]);

    // Experimental Mycoculture adds +1 gp/piltgarin LV (+100 gp/mo)
    const expVault = {
      ...vaultBase,
      dwarvenVault: { ...vaultBase.dwarvenVault!, experimentalMycoculture: true },
    };
    const expLedger = computeDomainEconomies({
      ...simulationWorld(layers, [expVault], territories, DEMO_RULES, settlements),
      mines,
      miningRules: MINING_RULES,
    }).get(vaultBase.id)!;
    expect(expLedger.piltgarinLandRevenueGp).toBe(500);
    expect(expLedger.totalRevenueGp).toBeCloseTo(5800, 4);

    // Piltgarin families count in domain totalFamilies without inflating surface ruralFamilies vs carrying capacity
    const demos = computeDomainDemographics(
      [vaultBase],
      territories,
      settlements,
      layers,
      BASE_GRID,
      CALIBRATION,
      DEMO_RULES,
      mines,
      MINING_RULES,
    );
    const demo = demos.get(vaultBase.id)!;
    expect(demo.ruralFamilies).toBe(200);
    expect(demo.piltgarinFamilies).toBe(100);
    expect(demo.minerFamilies).toBe(200);
    expect(demo.urbanFamilies).toBe(100);
    expect(demo.totalFamilies).toBe(600);
    expect(demo.exceedsCap).toBe(false);

    const regional = computeRegionalDemographicsSummary(
      [vaultBase],
      territories,
      settlements,
      layers,
      BASE_GRID,
      CALIBRATION,
      DEMO_RULES,
      mines,
      MINING_RULES,
    );
    expect(regional.piltgarinFamilies).toBe(100);
    expect(regional.totalFamilies).toBe(600);

    // Default dwarvenVault config is omitted during sanitization, while explicit forest override 0 is preserved
    const cleanDefaultVault = sanitizeDomainRecord(
      {
        id: 'dom-clean',
        name: 'Clean Vault',
        domainType: 'dwarven',
        dwarvenVault: createDefaultDwarvenVaultConfig(),
      },
      '#9b6b3c',
    );
    expect(cleanDefaultVault.dwarvenVault).toBeUndefined();

    const zeroForestVault = sanitizeDomainRecord(
      {
        id: 'dom-zero-forest',
        name: 'Barren Vault',
        domainType: 'dwarven',
        dwarvenVault: { ...createDefaultDwarvenVaultConfig(), qualifyingForestHexesOverride: 0 },
      },
      '#9b6b3c',
    );
    expect(zeroForestVault.dwarvenVault?.qualifyingForestHexesOverride).toBe(0);
  });
});
