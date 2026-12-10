import { describe, expect, it } from 'vitest';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  type HexRecord,
} from '../src/campaign/hexData';
import {
  computeSettlementUrbanRevenue,
  type SettlementRecord,
} from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import {
  computeCoarseHexesWithFineOverrides,
  findFineOverridesInHex,
  gridConfigForResolution,
} from '../src/geometry/multiscale';
import {
  assignTerritoryPieces,
  type DomainClassification,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../src/politics/domains';
import {
  computeDomainDemographics,
  computeRegionalDemographicsSummary,
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  evaluateHexOverlayDemographicsFast,
  inspectHexDemographics,
} from '../src/simulation/demographics';
import {
  computeDomainEconomies,
  evaluateHexLandValue,
  evaluateHexOverlayEconomyFast,
  getSettlementFiscalRatesForDomain,
} from '../src/simulation/economy';
import type { DomainFiscalSettings } from '../src/simulation/economyTypes';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;
const RULES = createDefaultDemographicRules();

function makeHex(q: number, r: number, patch: Partial<HexRecord> = {}): HexRecord {
  return {
    ...createDefaultHexRecord({ q, r }),
    ...patch,
  };
}

function makeDomain(
  id: string,
  name: string,
  classification: DomainClassification = 'civilized',
  fiscal?: Partial<DomainFiscalSettings>,
): DomainRecord {
  return {
    id,
    name,
    kind: 'barony',
    customKindLabel: '',
    classification,
    color: '#c94c4c',
    seatSettlementId: null,
    tags: [],
    notes: '',
    ...(fiscal ? { fiscal: fiscal as DomainFiscalSettings } : {}),
  };
}

function makeSettlement(
  id: string,
  x: number,
  y: number,
  urbanFamilies: number,
  patch: Partial<SettlementRecord> = {},
): SettlementRecord {
  return {
    id,
    name: id,
    x,
    y,
    settlementType: urbanFamilies < 75 ? 'hamlet' : 'village',
    urbanFamilies,
    isFortified: false,
    marketClassOverride: null,
    domainIdOverride: null,
    tags: [],
    notes: '',
    source: 'manual',
    ...patch,
  };
}

describe('multiscale calculations & settlement income (review findings #7, #8, #9, #10, #11)', () => {
  it('#7: domain ledger applies finer terrain and river edits that change Land Value while conserving all 360 families', () => {
    const dom = makeDomain('d-forest', 'Sylvan Barony', 'civilized');
    const territories = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'forest', // expected LV = 6 gp/fam
      demographics: createDefaultHexDemographics(360),
    });
    // Centered 3-mi cell edited to Mountains (expected LV = 4 gp/fam), NO demographics or landValue override
    layers.hexes3mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'mountains',
    });

    const fineLv = evaluateHexLandValue({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      features: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
    });
    expect(fineLv.effectiveLV).toBe(4);

    const ledger = computeDomainEconomies({
      domains: [dom],
      territories,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: RULES,
    }).get(dom.id)!;

    // 1/4 area (90 fam) @ 4 gp/fam = 360 gp; 3/4 area (270 fam) @ 6 gp/fam = 1,620 gp -> 1,980 gp
    expect(ledger.ruralFamilies).toBeCloseTo(360, 6);
    expect(ledger.ruralLandRevenueGp).toBeCloseTo(1980, 6);
    const summedContributionFamilies = ledger.ruralContributions.reduce(
      (sum, c) => sum + c.ruralFamilies,
      0,
    );
    expect(summedContributionFamilies).toBeCloseTo(360, 6);

    // Also verify a finer river edit (Forest 6 -> River 7 on 1/4 of area -> 90*7 + 270*6 = 2,250 gp)
    const layersRiver = createEmptyMultiscaleLayers();
    layersRiver.hexes6mi['0,0'] = layers.hexes6mi['0,0'];
    layersRiver.hexes3mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'forest',
      hasRiver: true,
    });
    const riverLedger = computeDomainEconomies({
      domains: [dom],
      territories,
      settlements: [],
      features: [],
      hexLayers: layersRiver,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: RULES,
    }).get(dom.id)!;
    expect(riverLedger.ruralFamilies).toBeCloseTo(360, 6);
    expect(riverLedger.ruralLandRevenueGp).toBeCloseTo(2250, 6);
  });

  it('#8a: fine terrain-only Water edit reduces domain and regional carrying capacity from 1,400 to 1,050', () => {
    const dom = makeDomain('d-civ', 'Heartland', 'civilized');
    const territories = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
    });
    // Centered 3-mi hex edited to Water (0 capacity) with no demographics or 3-mi territory
    layers.hexes3mi['0,0'] = makeHex(0, 0, {
      terrain: 'water',
    });

    const fineInsp = inspectHexDemographics({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      domains: [dom],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: RULES,
    });
    expect(fineInsp.cap.effectiveMaxRuralFamilies).toBe(0);

    const domSummary = computeDomainDemographics(
      [dom],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      RULES,
    ).get(dom.id)!;
    const regional = computeRegionalDemographicsSummary(
      [dom],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      RULES,
    );

    expect(domSummary.ruralCarryingCapacity).toBeCloseTo(1050, 6);
    expect(regional.ruralCarryingCapacity).toBeCloseTo(1050, 6);
  });

  it('#8b: lone fine half-hex claim only changes classification on the claimed half (42.5 outlands, 1,225 civilized)', () => {
    const domCiv = makeDomain('d-civ', 'Heartland', 'civilized');
    const domOut = makeDomain('d-out', 'Wild Marches', 'outlands');

    let territories: DomainTerritoryPiece[] = [];
    territories = assignTerritoryPieces(territories, domCiv.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domOut.id, [
      {
        resolution: 3,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
    });

    const summaries = computeDomainDemographics(
      [domCiv, domOut],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      RULES,
    );
    const regional = computeRegionalDemographicsSummary(
      [domCiv, domOut],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      RULES,
    );

    // Outlands owns 1/8 of 6-mi hex -> 340 / 8 = 42.5
    expect(summaries.get(domOut.id)!.ruralCarryingCapacity).toBeCloseTo(42.5, 6);
    // Civilized still owns 7/8 of 6-mi hex -> 1,400 * 7 / 8 = 1,225
    expect(summaries.get(domCiv.id)!.ruralCarryingCapacity).toBeCloseTo(1225, 6);
    expect(regional.ruralCarryingCapacity).toBeCloseTo(1267.5, 6);

    // Fine inspector on the lone half-claimed 3-mi hex averages both halves: 42.5 + 175 = 217.5
    const fineInsp = inspectHexDemographics({
      coord: { q: 0, r: 0 },
      resolution: 3,
      hexLayers: layers,
      domains: [domCiv, domOut],
      territories,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      rules: RULES,
    });
    expect(fineInsp.cap.effectiveMaxRuralFamilies).toBeCloseTo(217.5, 6);
  });

  it('#9: settlement card and domain ledger agree on <75 hamlets (0 gp) and custom domain tax/garrison rates on villages (300 gp net)', () => {
    const domDefault = makeDomain('d-def', 'Default Barony', 'civilized');
    const domCustom = makeDomain('d-cust', 'High-Tax Barony', 'civilized', {
      defaultUrbanTaxRateGp: 5,
      garrisonRateGp: 4,
    });

    const terrDefault = assignTerritoryPieces([], domDefault.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    const terrCustom = assignTerritoryPieces([], domCustom.id, [
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);

    const c0 = hexToImagePoint({ q: 0, r: 0 }, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);
    const c1 = hexToImagePoint({ q: 1, r: 0 }, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);

    const hamlet50 = makeSettlement('stl-hamlet', c0.x, c0.y, 50, {
      settlementType: 'hamlet',
      isFortified: false,
    });
    const village100 = makeSettlement('stl-village', c1.x, c1.y, 100, {
      settlementType: 'village',
    });

    // 1. 50-family non-fortified hamlet: 0 gp gross and net in BOTH card and ledger
    const hamletCard = computeSettlementUrbanRevenue(
      hamlet50,
      getSettlementFiscalRatesForDomain(domDefault),
      RULES,
    );
    const hamletLedger = computeDomainEconomies({
      domains: [domDefault],
      territories: terrDefault,
      settlements: [hamlet50],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: RULES,
    }).get(domDefault.id)!;

    expect(hamletCard.grossMonthlyGp).toBe(0);
    expect(hamletCard.netMonthlyGp).toBe(0);
    expect(hamletLedger.totalRevenueGp).toBe(0);
    expect(hamletLedger.totalExpensesGp).toBe(0);
    expect(hamletLedger.netMonthlyIncomeGp).toBe(0);
    expect(hamletLedger.includedSettlements[0]!.grossRevenueGp).toBe(0);
    expect(hamletLedger.includedSettlements[0]!.netContributionGp).toBe(0);

    // 2. 100-family village in domain with 5 gp urban tax and 4 gp garrison: 300 gp net in BOTH card and ledger
    const villageCard = computeSettlementUrbanRevenue(
      village100,
      getSettlementFiscalRatesForDomain(domCustom),
      RULES,
    );
    const villageLedger = computeDomainEconomies({
      domains: [domCustom],
      territories: terrCustom,
      settlements: [village100],
      features: [],
      hexLayers: createEmptyMultiscaleLayers(),
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: RULES,
    }).get(domCustom.id)!;

    expect(villageCard.grossMonthlyGp).toBe(1000);
    expect(villageCard.expensesMonthlyGp).toBe(700);
    expect(villageCard.netMonthlyGp).toBe(300);
    expect(villageLedger.totalRevenueGp).toBe(villageCard.grossMonthlyGp);
    expect(villageLedger.totalExpensesGp).toBe(villageCard.expensesMonthlyGp);
    expect(villageLedger.netMonthlyIncomeGp).toBe(villageCard.netMonthlyGp);
    expect(villageLedger.includedSettlements[0]!.netContributionGp).toBe(300);
  });

  it('#10: domain and regional demographic totals and estimated persons include miner households once while keeping peasant cap & morale intact', () => {
    const dom = makeDomain('d-mine', 'Iron Barony', 'civilized');
    const territories = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'hills',
      demographics: {
        ...createDefaultHexDemographics(100),
        minerFamilies: 20,
      },
    });

    const domDemo = computeDomainDemographics(
      [dom],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      RULES,
    ).get(dom.id)!;
    const regional = computeRegionalDemographicsSummary(
      [dom],
      territories,
      [],
      layers,
      BASE_GRID,
      CALIBRATION,
      RULES,
    );
    const ledger = computeDomainEconomies({
      domains: [dom],
      territories,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: RULES,
    }).get(dom.id)!;

    expect(domDemo.ruralFamilies).toBe(100);
    expect(domDemo.minerFamilies).toBe(20);
    expect(domDemo.totalFamilies).toBe(120);
    expect(domDemo.estimatedTotalPersons).toBe(120 * RULES.personsPerFamily);
    // Agricultural cap deducted miners 1:1 -> 1,400 - 20 = 1,380; serfdom morale counts only the 100 peasants
    expect(domDemo.ruralCarryingCapacity).toBe(1380);
    expect(domDemo.freedomMorale.totalFamilies).toBe(100);
    expect(domDemo.totalFamilies).toBe(ledger.totalFamilies);

    expect(regional.ruralFamilies).toBe(100);
    expect(regional.minerFamilies).toBe(20);
    expect(regional.totalFamilies).toBe(120);
    expect(regional.estimatedTotalPersons).toBe(120 * RULES.personsPerFamily);
  });

  it('#11: overlays sample straddling non-nesting 3-mi cells matching the inspector and override indicators mark every overlapping coarse hex', () => {
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'forest', // LV = 6
      demographics: createDefaultHexDemographics(360),
    });

    // Straddling 3-mi hex (1,0) overlaps 6-mi (0,0) and empty 6-mi (1,0) equally (1/8 of 6-mi (0,0) = 45 fam)
    const straddling = { q: 1, r: 0 };
    const insp = inspectHexDemographics({
      coord: straddling,
      resolution: 3,
      hexLayers: layers,
      domains: [],
      territories: [],
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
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
    const coarseIndicators = computeCoarseHexesWithFineOverrides(
      6,
      layersWithOverride,
      BASE_GRID,
      CALIBRATION,
    );
    expect(coarseIndicators.has('0,0')).toBe(true);
    expect(coarseIndicators.has('1,0')).toBe(true);
    // Matches findFineOverridesInHex on both coarse hexes
    expect(
      findFineOverridesInHex({ q: 0, r: 0 }, 6, layersWithOverride, BASE_GRID, CALIBRATION),
    ).toHaveLength(1);
    expect(
      findFineOverridesInHex({ q: 1, r: 0 }, 6, layersWithOverride, BASE_GRID, CALIBRATION),
    ).toHaveLength(1);
  });
});
