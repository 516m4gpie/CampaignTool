import { describe, expect, it } from 'vitest';
import {
  appendCampaignEvent,
  captureWorldSnapshot,
  createDefaultCampaignClockState,
  sanitizeCampaignClockState,
} from '../src/campaign/campaignClock';
import {
  createDefaultHexRecord,
  createEmptyMultiscaleLayers,
  hexKey,
  type HexRecord,
} from '../src/campaign/hexData';
import {
  computeSettlementUrbanRevenue,
  type SettlementRecord,
} from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import { assignTerritoryPieces, sanitizeDomainRecord } from '../src/politics/domains';
import { createDefaultPoliticsRules } from '../src/politics/politicsTypes';
import { evaluateSenateSummary } from '../src/politics/rulers';
import {
  createDefaultDemographicRules,
  createDefaultRaceComposition,
  type DomainDemographicSummary,
} from '../src/simulation/demographicTypes';
import { computeDomainDemographics, computeRegionalDemographicsSummary } from '../src/simulation/demographics';
import {
  computeDomainEconomies,
  getSettlementFiscalRatesForDomain,
} from '../src/simulation/economy';
import { createDefaultDomainFiscalSettings, type DomainFiscalLedger } from '../src/simulation/economyTypes';
import {
  applyDomainRuralDeltaToHexLayers,
  createDefaultDomainMonthlyTurnInputs,
  createDefaultSimulationRules,
  proposeDomainMonthlyTurn,
  scaleRuralProfileToFamilies,
} from '../src/simulation/moraleSimulation';

function makePopulatedHex(q: number, r: number, families: number): HexRecord {
  const base = createDefaultHexRecord({ q, r });
  const profile = scaleRuralProfileToFamilies(
    {
      ruralFamilies: 100,
      churchMode: 'percent',
      churchSharePct: 20,
      churchFamilies: 20,
      secularSerfdom: { full_serf: 40, two_thirds_serf: 20, one_third_serf: 10, freeholder: 10 },
      churchSerfdom: { full_serf: 20, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
      raceComposition: createDefaultRaceComposition(),
    },
    families,
  );
  return {
    ...base,
    civilized: true,
    terrain: 'farmland',
    demographics: {
      whole: profile,
      halfOverrides: null,
      classificationOverride: null,
      minerFamilies: 0,
      maxRuralFamiliesOverride: null,
    },
  };
}

describe('Code review fixes regression suite', () => {
  it('#1: monthly growth on a split hex without halfOverrides does not leak into the neighboring domain', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Domain A' }, '#3e78b2');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Domain B' }, '#c94c4c');
    const rules = createDefaultDemographicRules();

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makePopulatedHex(0, 0, 100);

    let territories = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    territories = assignTerritoryPieces(territories, 'dom-b', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'positive' } },
    ]);

    const res = applyDomainRuralDeltaToHexLayers({
      domainId: 'dom-a',
      deltaFamilies: 20,
      territories,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(res.appliedDelta).toBe(20);
    expect(res.unallocatedDelta).toBe(0);

    const demo = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      res.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(demo.get('dom-a')?.ruralFamilies).toBe(70);
    expect(demo.get('dom-b')?.ruralFamilies).toBe(50);

    const regional = computeRegionalDemographicsSummary(
      [domA, domB],
      territories,
      [],
      res.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(regional.ruralFamilies).toBe(120);

    // Large loss on Domain A cannot shrink Domain B
    const loss = applyDomainRuralDeltaToHexLayers({
      domainId: 'dom-a',
      deltaFamilies: -100,
      territories,
      hexLayers: res.hexLayers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(loss.appliedDelta).toBe(-70);
    expect(loss.unallocatedDelta).toBe(-30);

    const demoAfterLoss = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      loss.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(demoAfterLoss.get('dom-a')?.ruralFamilies).toBe(0);
    expect(demoAfterLoss.get('dom-b')?.ruralFamilies).toBe(50);
  });

  it('#2: monthly growth works on inherited 3-mile enclaves, freezes enclaves during coarse growth, and populates empty owned hexes', () => {
    const outer = sanitizeDomainRecord({ id: 'dom-outer', name: 'Outer Realm' }, '#3e78b2');
    const enclave = sanitizeDomainRecord({ id: 'dom-enclave', name: 'Enclave' }, '#4e9a63');
    const pioneer = sanitizeDomainRecord({ id: 'dom-pioneer', name: 'Empty Frontier' }, '#d49a3a');
    const unlanded = sanitizeDomainRecord({ id: 'dom-unlanded', name: 'Exiles' }, '#8c5eb8');
    const rules = createDefaultDemographicRules();

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makePopulatedHex(0, 0, 360);

    let territories = assignTerritoryPieces([], 'dom-outer', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, 'dom-enclave', [
      { resolution: 3, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, 'dom-pioneer', [
      { resolution: 6, coord: { q: 3, r: 0 }, part: { kind: 'full' } },
    ]);

    const pre = computeDomainDemographics(
      [outer, enclave, pioneer],
      territories,
      [],
      layers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(pre.get('dom-enclave')?.ruralFamilies).toBeCloseTo(90, 5);
    expect(pre.get('dom-outer')?.ruralFamilies).toBeCloseTo(270, 5);

    // Grow the 3-mile enclave by +20: enclave goes 90 -> 110, outer stays 270
    const grownEnclave = applyDomainRuralDeltaToHexLayers({
      domainId: 'dom-enclave',
      deltaFamilies: 20,
      territories,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(grownEnclave.appliedDelta).toBe(20);
    expect(grownEnclave.unallocatedDelta).toBe(0);

    const postEnclave = computeDomainDemographics(
      [outer, enclave],
      territories,
      [],
      grownEnclave.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(postEnclave.get('dom-enclave')?.ruralFamilies).toBeCloseTo(110, 5);
    expect(postEnclave.get('dom-outer')?.ruralFamilies).toBeCloseTo(270, 5);

    // Reverse case: grow the 6-mile outer domain while enclave has NO 3-mi demographics yet
    const grownOuter = applyDomainRuralDeltaToHexLayers({
      domainId: 'dom-outer',
      deltaFamilies: 20,
      territories,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    const postOuter = computeDomainDemographics(
      [outer, enclave],
      territories,
      [],
      grownOuter.hexLayers,
      ARRAT_DEFAULT_HEX_GRID,
      ARRAT_DEFAULT_CALIBRATION,
      rules,
    );
    expect(postOuter.get('dom-enclave')?.ruralFamilies).toBeCloseTo(90, 5);
    expect(Math.round(postOuter.get('dom-outer')?.ruralFamilies ?? 0)).toBe(290);

    // Empty owned hex receives positive investment/growth delta
    const grownEmpty = applyDomainRuralDeltaToHexLayers({
      domainId: 'dom-pioneer',
      deltaFamilies: 15,
      territories,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(grownEmpty.appliedDelta).toBe(15);
    expect(grownEmpty.unallocatedDelta).toBe(0);
    expect(grownEmpty.hexLayers.hexes6mi['3,0']?.demographics?.whole.ruralFamilies).toBe(15);

    // Unlanded domain reports unallocatedDelta transparently
    const noLand = applyDomainRuralDeltaToHexLayers({
      domainId: unlanded.id,
      deltaFamilies: 12,
      territories,
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    expect(noLand.appliedDelta).toBe(0);
    expect(noLand.unallocatedDelta).toBe(12);
  });

  it('#4: switching calendar mode preserves historical event & snapshot dates (and transitional snapshot domainType) across save/reload', () => {
    const doc = createInitialCampaignDocument({ campaignName: 'Calendar Test' });
    const clock = createDefaultCampaignClockState();
    clock.workspaceMode = 'campaign';
    clock.calendarMode = 'fantasy_30'; // switched away from standard
    clock.currentDate = { day: 30, month: 1, year: 1028 };
    clock.events = [
      {
        id: 'evt-std',
        date: { day: 31, month: 1, year: 1028 },
        calendarMode: 'standard',
        category: 'custom',
        source: 'manual',
        title: 'Recorded under standard calendar',
        details: '',
      },
      {
        id: 'evt-legacy',
        date: { day: 31, month: 1, year: 1028 },
        category: 'custom',
        source: 'manual',
        title: 'Legacy event without calendarMode',
        details: '',
      },
    ];
    const transDom = sanitizeDomainRecord(
      { id: 'dom-tr', name: 'Border March', domainType: 'transitional' },
      '#d49a3a',
    );
    clock.snapshots = [
      captureWorldSnapshot({
        id: 'snp-1',
        date: { day: 31, month: 1, year: 1028 },
        calendarMode: 'standard',
        label: 'Jan 31 Checkpoint',
        domains: [transDom],
        rulers: [],
        settlements: [],
        mines: [],
        domainDemographics: new Map(),
        domainEconomies: new Map(),
        regionalTotals: { ruralFamilies: 0, urbanFamilies: 0, minerFamilies: 0, totalFamilies: 0 },
        hexStats: { total: 0 },
      }),
    ];
    doc.campaignClock = clock;

    const serialized = serializeCampaignDocument(doc);
    const reloaded = parseAndMigrateCampaignDocument(serialized);

    expect(reloaded.campaignClock.events[0]!.date).toEqual({ day: 31, month: 1, year: 1028 });
    expect(reloaded.campaignClock.events[0]!.calendarMode).toBe('standard');
    expect(reloaded.campaignClock.events[1]!.date).toEqual({ day: 31, month: 1, year: 1028 });
    expect(reloaded.campaignClock.snapshots[0]!.date).toEqual({ day: 31, month: 1, year: 1028 });
    expect(reloaded.campaignClock.snapshots[0]!.domains[0]!.domainType).toBe('transitional');

    // Also verify Feb 30 from fantasy_30 survives switching back to standard
    const backToStd = sanitizeCampaignClockState({
      ...reloaded.campaignClock,
      calendarMode: 'standard',
      events: [
        {
          id: 'evt-f30',
          date: { day: 30, month: 2, year: 1028 },
          calendarMode: 'fantasy_30',
          category: 'custom',
          source: 'manual',
          title: 'Feb 30 festival',
          details: '',
        },
      ],
    });
    expect(backToStd.events[0]!.date).toEqual({ day: 30, month: 2, year: 1028 });
  });

  it('#6: a known carrying capacity of 0 caps positive population growth at 0', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-z', name: 'Zero Cap', currentMoraleScore: 4 }, '#3e78b2');
    const demoZeroCap = {
      ruralFamilies: 100,
      ruralCarryingCapacity: 0,
      freedomMorale: { moraleModifier: 0 },
    } as unknown as DomainDemographicSummary;
    const ledger = {
      fiscal: createDefaultDomainFiscalSettings(),
      ruralFamilies: 100,
      incomeForXpPurposesGp: 500,
      totalStrongholdValueGp: 30_000,
      minimumStrongholdValueGp: 15_000,
    } as unknown as DomainFiscalLedger;

    const proposal = proposeDomainMonthlyTurn({
      domain: dom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo: demoZeroCap,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        agriculturalInvestmentGp: 10_000,
      },
      seed: 'zero-cap-seed',
    });

    expect(proposal.populationGrowth.carryingCapacity).toBe(0);
    expect(proposal.populationGrowth.uncappedDelta).toBeGreaterThan(0);
    expect(proposal.populationGrowth.proposedDelta).toBe(0);
    expect(proposal.populationGrowth.cappedByCarryingCapacity).toBe(true);

    // Unknown carrying capacity (demo === null) does not cap positive growth
    const unknownCap = proposeDomainMonthlyTurn({
      domain: dom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo: null,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        agriculturalInvestmentGp: 10_000,
      },
      seed: 'zero-cap-seed',
    });
    expect(unknownCap.populationGrowth.carryingCapacity).toBeNull();
    expect(unknownCap.populationGrowth.proposedDelta).toBeGreaterThan(0);
    expect(unknownCap.populationGrowth.cappedByCarryingCapacity).toBe(false);
  });

  it('#7: Transitional urban trade cap (<= 1 gp/fam) matches across standalone settlement view and domain ledger', () => {
    const dom = sanitizeDomainRecord(
      { id: 'dom-tr', name: 'Transitional March', domainType: 'transitional' },
      '#d49a3a',
    );
    const rules = createDefaultDemographicRules();
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makePopulatedHex(0, 0, 100);
    const territories = assignTerritoryPieces([], dom.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);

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

    const standalone = computeSettlementUrbanRevenue(
      city,
      getSettlementFiscalRatesForDomain(dom),
      rules,
    );
    const ledgers = computeDomainEconomies({
      domains: [dom],
      territories,
      settlements: [city],
      features: [],
      hexLayers: layers,
      baseConfig: ARRAT_DEFAULT_HEX_GRID,
      calibration: ARRAT_DEFAULT_CALIBRATION,
      demographicRules: rules,
    });
    const ledgerItem = ledgers.get(dom.id)?.includedSettlements[0];

    expect(standalone.tradeRateCapped).toBe(true);
    expect(standalone.tradeRatePerFamilyGp).toBe(1);
    expect(standalone.netMonthlyGp).toBe(5000);
    expect(ledgerItem?.transitionalTradeCapped).toBe(true);
    expect(ledgerItem?.effectiveTradeRateGp).toBe(1);
    expect(ledgerItem?.netContributionGp).toBe(standalone.netMonthlyGp);
  });

  it('#9: Senate evaluation exposes ties explicitly and withholds leadership when votes exceed totalSeats', () => {
    const tied = evaluateSenateSummary(
      {
        enabled: true,
        name: 'Tied Senate',
        totalSeats: 10,
        inDispute: false,
        establishedYear: 1000,
        requirementsOfOffice: '',
        notes: '',
        factions: [
          { id: 'f-alpha', name: 'Alpha', alignment: 'lawful', color: '#3e78b2', agenda: '' },
          { id: 'f-beta', name: 'Beta', alignment: 'neutral', color: '#c94c4c', agenda: '' },
        ],
        leadingSenators: [
          {
            id: 's1',
            name: 'Sen 1',
            factionId: 'f-alpha',
            rulerId: null,
            domainId: null,
            influenceVotes: 5,
            isOfficeholder: false,
            policyObjectives: '',
            notes: '',
          },
          {
            id: 's2',
            name: 'Sen 2',
            factionId: 'f-beta',
            rulerId: null,
            domainId: null,
            influenceVotes: 5,
            isOfficeholder: false,
            policyObjectives: '',
            notes: '',
          },
        ],
      },
      10_000,
      9,
    );
    expect(tied.seatAllocationInvalid).toBe(false);
    expect(tied.rulingFactionId).toBeNull();
    expect(tied.leadingFactionId).toBeNull();
    expect(tied.tiedLeadingFactionIds).toEqual(['f-alpha', 'f-beta']);

    const overAllocated = evaluateSenateSummary(
      {
        enabled: true,
        name: 'Broken Senate',
        totalSeats: 10,
        inDispute: false,
        establishedYear: 1000,
        requirementsOfOffice: '',
        notes: '',
        factions: [
          { id: 'f-alpha', name: 'Alpha', alignment: 'lawful', color: '#3e78b2', agenda: '' },
          { id: 'f-beta', name: 'Beta', alignment: 'neutral', color: '#c94c4c', agenda: '' },
        ],
        leadingSenators: [
          {
            id: 's1',
            name: 'Sen 1',
            factionId: 'f-alpha',
            rulerId: null,
            domainId: null,
            influenceVotes: 6,
            isOfficeholder: false,
            policyObjectives: '',
            notes: '',
          },
          {
            id: 's2',
            name: 'Sen 2',
            factionId: 'f-beta',
            rulerId: null,
            domainId: null,
            influenceVotes: 6,
            isOfficeholder: false,
            policyObjectives: '',
            notes: '',
          },
        ],
      },
      10_000,
      9,
    );
    expect(overAllocated.seatAllocationInvalid).toBe(true);
    expect(overAllocated.rulingFactionId).toBeNull();
    expect(overAllocated.leadingFactionId).toBeNull();
    expect(overAllocated.tiedLeadingFactionIds).toEqual([]);
    expect(overAllocated.factionTallies.every((f) => !f.isRulingFaction)).toBe(true);
    expect(overAllocated.warnings.some((w) => w.includes('exceed total senate seats'))).toBe(true);
  });

  it('#10: per-field chronicle coalesce keys keep distinct same-day domain changes while coalescing repeated edits to the same field', () => {
    const date = { day: 1, month: 1, year: 1028 };
    let events = appendCampaignEvent([], {
      id: 'e1',
      date,
      category: 'politics',
      source: 'auto',
      title: 'Updated domain Barony',
      details: 'Allegiance → Empire',
      domainId: 'dom-1',
      coalesceKey: 'domain:dom-1:liegeDomainId',
    });
    events = appendCampaignEvent(events, {
      id: 'e2',
      date,
      category: 'politics',
      source: 'auto',
      title: 'Updated domain Barony',
      details: 'Ruler → Baron Vane',
      domainId: 'dom-1',
      coalesceKey: 'domain:dom-1:rulerId',
    });
    expect(events).toHaveLength(2);
    expect(events[0]!.details).toBe('Allegiance → Empire');
    expect(events[1]!.details).toBe('Ruler → Baron Vane');

    // Repeated ruler edit on same day coalesces in place
    events = appendCampaignEvent(events, {
      id: 'e3',
      date,
      category: 'politics',
      source: 'auto',
      title: 'Updated domain Barony',
      details: 'Ruler → Lady Elara',
      domainId: 'dom-1',
      coalesceKey: 'domain:dom-1:rulerId',
    });
    expect(events).toHaveLength(2);
    expect(events[1]!.details).toBe('Ruler → Lady Elara');
  });

  it('#11 & #14: GM moraleOverride recalculates growth deterministically and massive inputs run in O(1) without blocking', () => {
    const dom = sanitizeDomainRecord({ id: 'dom-m', name: 'March', currentMoraleScore: 2 }, '#3e78b2');
    const demo = {
      ruralFamilies: 1000,
      ruralCarryingCapacity: 5000,
      freedomMorale: { moraleModifier: 1 },
    } as unknown as DomainDemographicSummary;
    const ledger = {
      fiscal: createDefaultDomainFiscalSettings(),
      ruralFamilies: 1000,
      incomeForXpPurposesGp: 3000,
      totalStrongholdValueGp: 30_000,
      minimumStrongholdValueGp: 15_000,
    } as unknown as DomainFiscalLedger;

    const baseProp = proposeDomainMonthlyTurn({
      domain: dom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        agriculturalInvestmentGp: 5000,
      },
      seed: 'override-seed',
    });
    expect(baseProp.populationGrowth.proposedDelta).toBeGreaterThan(0);

    const overriddenProp = proposeDomainMonthlyTurn({
      domain: dom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        agriculturalInvestmentGp: 5000,
      },
      seed: 'override-seed',
      moraleOverride: -4,
    });
    expect(overriddenProp.moraleRoll).toEqual(baseProp.moraleRoll);
    expect(overriddenProp.populationGrowth.effectiveMoraleUsed).toBe(-4);
    expect(overriddenProp.populationGrowth.rebelliousBlockedGrowth).toBe(true);
    expect(overriddenProp.populationGrowth.naturalIncrease.total).toBe(0);
    expect(overriddenProp.populationGrowth.investmentIncrease.total).toBe(0);
    expect(overriddenProp.populationGrowth.proposedDelta).toBeLessThan(0);

    // #14: Huge population + massive investment finishes instantaneously and deterministically
    const t0 = performance.now();
    const huge1 = proposeDomainMonthlyTurn({
      domain: dom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo: {
        ruralFamilies: 5_000_000,
        ruralCarryingCapacity: 10_000_000,
        freedomMorale: { moraleModifier: 0 },
      } as unknown as DomainDemographicSummary,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        agriculturalInvestmentGp: 999_999_999_999,
      },
      seed: 'huge-seed',
    });
    const elapsedMs = performance.now() - t0;
    const huge2 = proposeDomainMonthlyTurn({
      domain: dom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo: {
        ruralFamilies: 5_000_000,
        ruralCarryingCapacity: 10_000_000,
        freedomMorale: { moraleModifier: 0 },
      } as unknown as DomainDemographicSummary,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        agriculturalInvestmentGp: 999_999_999_999,
      },
      seed: 'huge-seed',
    });
    expect(elapsedMs).toBeLessThan(50);
    expect(huge1).toEqual(huge2);
    expect(huge1.populationGrowth.naturalIncrease.dice).toEqual([]);
    expect(huge1.populationGrowth.naturalIncrease.formula).toContain('(approx)');
    expect(Number.isFinite(huge1.populationGrowth.proposedDelta)).toBe(true);
  });
});
