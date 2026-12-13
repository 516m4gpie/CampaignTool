import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey, type HexRecord } from '../src/campaign/hexData';
import { type SettlementRecord } from '../src/campaign/worldEntities';
import { findIntersectingHexes } from '../src/geometry/multiscale';
import { assignTerritoryPieces, sanitizeDomainRecord } from '../src/politics/domains';
import { createDefaultPoliticsRules } from '../src/politics/politicsTypes';
import { computeDomainDemographics, computeRegionalDemographicsSummary } from '../src/simulation/demographics';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRaceComposition,
  createDefaultRuralProfile,
  type DomainDemographicSummary,
} from '../src/simulation/demographicTypes';
import { createDefaultDomainFiscalSettings, type DomainFiscalLedger } from '../src/simulation/economyTypes';
import {
  applyDomainRuralDeltaToHexLayers,
  buildDomainMonthlyMoraleModifiers,
  createDefaultDomainMonthlyTurnInputs,
  createDefaultSimulationRules,
  createSeededRng,
  getMoraleLevelMeta,
  getPrestigeGrowthDice,
  proposeCityMonthlyTurn,
  proposeDomainMonthlyTurn,
  resolveMoraleRoll,
  rollExplodingNd10,
  scaleRuralProfileToFamilies,
} from '../src/simulation/moraleSimulation';
import {
  arratGrid,
  cell,
  eastHalf,
  fiscalDomain,
  geometry,
  makeHex,
  makePopulatedHex,
  serfdom,
  westHalf,
} from './fixtures';

const DEMO_RULES = createDefaultDemographicRules();

describe('monthly proposals', () => {
  it('handles natural extremes, repression and movement toward base morale', () => {
    // Natural 2 ALWAYS reduces morale by 2 even with +10 modifier
    const nat2 = resolveMoraleRoll({
      die1: 1,
      die2: 1,
      modifierBreakdown: [{ label: 'Huge Liturgy', value: 10 }],
      startingMorale: 2,
      baseMorale: 2,
      isRepressed: false,
    });
    expect(nat2.proposedMorale).toBe(0);
    expect(nat2.moraleDelta).toBe(-2);

    // Natural 12 ALWAYS increases morale by 2 even with -10 modifier
    const nat12 = resolveMoraleRoll({
      die1: 6,
      die2: 6,
      modifierBreakdown: [{ label: 'Calamity + Pillage', value: -10 }],
      startingMorale: -2,
      baseMorale: -2,
      isRepressed: false,
    });
    expect(nat12.proposedMorale).toBe(0);
    expect(nat12.moraleDelta).toBe(2);

    // Adjusted 6–8 shifts 1 step toward base morale
    const shiftUp = resolveMoraleRoll({
      die1: 3,
      die2: 4,
      modifierBreakdown: [],
      startingMorale: -1,
      baseMorale: 2,
      isRepressed: false,
    });
    expect(shiftUp.proposedMorale).toBe(0);

    const shiftDown = resolveMoraleRoll({
      die1: 4,
      die2: 4,
      modifierBreakdown: [],
      startingMorale: 3,
      baseMorale: 1,
      isRepressed: false,
    });
    expect(shiftDown.proposedMorale).toBe(2);

    // Repression caps current morale at 0 (Apathetic)
    const repressed = resolveMoraleRoll({
      die1: 5,
      die2: 5,
      modifierBreakdown: [{ label: 'Repressing 2 gp/fam', value: 2 }],
      startingMorale: 0,
      baseMorale: 1,
      isRepressed: true,
    });
    expect(repressed.proposedMorale).toBe(0);
    expect(repressed.cappedByRepression).toBe(true);
  });

  it('applies monthly modifiers and prestige shifts', () => {
    // Marcus example (RR p. 349): unpaid tithes (-1) + taxes 4 gp/fam (-2) = -3
    const marcusMods = buildDomainMonthlyMoraleModifiers({
      garrisonRateGp: 2,
      liturgyRateGp: 1,
      taxRateGp: 4,
      titheRateGp: 0,
      inputs: createDefaultDomainMonthlyTurnInputs(),
    });
    expect(marcusMods.reduce((a, m) => a + m.value, 0)).toBe(-3);

    // Occupation: month 1 = 0, month 3 = -2; Pillage overrides occupation (-4, non-stacking)
    const occMo1 = buildDomainMonthlyMoraleModifiers({
      garrisonRateGp: 2,
      liturgyRateGp: 1,
      taxRateGp: 2,
      titheRateGp: 1,
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), occupationMonths: 1 },
    });
    expect(occMo1).toEqual([]);

    const occMo3 = buildDomainMonthlyMoraleModifiers({
      garrisonRateGp: 2,
      liturgyRateGp: 1,
      taxRateGp: 2,
      titheRateGp: 1,
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), occupationMonths: 3 },
    });
    expect(occMo3.reduce((a, m) => a + m.value, 0)).toBe(-2);

    const pillagedAndOcc = buildDomainMonthlyMoraleModifiers({
      garrisonRateGp: 2,
      liturgyRateGp: 1,
      taxRateGp: 2,
      titheRateGp: 1,
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), occupationMonths: 4, pillagedThisMonth: true },
    });
    expect(pillagedAndOcc.reduce((a, m) => a + m.value, 0)).toBe(-4);

    // RR p. 340, 353–354 Brythumbria example: 210 families -> Regular 4d10, Dwarven 3d10, Elven 2d10, Barbarian/Transitional 5d20
    expect(getPrestigeGrowthDice(210, 'regular')).toMatchObject({ count: 4, sides: 10 });
    expect(getPrestigeGrowthDice(210, 'dwarven')).toMatchObject({ count: 3, sides: 10 });
    expect(getPrestigeGrowthDice(210, 'elven')).toMatchObject({ count: 2, sides: 10 });
    expect(getPrestigeGrowthDice(210, 'barbarian')).toMatchObject({ count: 5, sides: 20 });
    expect(getPrestigeGrowthDice(210, 'transitional')).toMatchObject({ count: 5, sides: 20 });

    // Exploding 1d10! helper produces deterministic explosions when rng rolls 10s
    let step = 0;
    const riggedRng = () => {
      const vals = [0.95, 0.95, 0.35]; // 10, 10, 4 -> total 24
      return vals[step++] ?? 0.0;
    };
    const exploded = rollExplodingNd10(1, riggedRng);
    expect(exploded.dice).toEqual([10, 10, 4]);
    expect(exploded.total).toBe(24);
  });

  it('repeats seeded proposals for domains and cities', () => {
    const dom = sanitizeDomainRecord(
      {
        id: 'dom-val',
        name: 'Valeria',
        domainType: 'regular',
        classification: 'civilized',
        currentMoraleScore: 1,
      },
      '#3e78b2',
    );
    const demo = {
      ruralFamilies: 1200,
      ruralCarryingCapacity: 1205, // tight cap (+5 headroom)
      freedomMorale: { moraleModifier: 1 },
    } as unknown as DomainDemographicSummary;
    const ledger = {
      fiscal: createDefaultDomainFiscalSettings(),
      ruralFamilies: 1200,
      incomeForXpPurposesGp: 4000,
      totalStrongholdValueGp: 30_000,
      minimumStrongholdValueGp: 30_000,
    } as unknown as DomainFiscalLedger;

    const p1 = proposeDomainMonthlyTurn({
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
        rulerAdventuredThisMonth: true,
        agriculturalInvestmentGp: 2000,
      },
      seed: 'deterministic-seed-1028',
    });
    const p2 = proposeDomainMonthlyTurn({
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
        rulerAdventuredThisMonth: true,
        agriculturalInvestmentGp: 2000,
      },
      seed: 'deterministic-seed-1028',
    });
    expect(p1).toEqual(p2);
    expect(p1.populationGrowth.thousandsBlocks).toBe(2); // ceil(1200/1000)
    expect(p1.populationGrowth.investmentIncrease.formula).toBe('2d10'); // 2,000 gp / 1,000 gp
    expect(p1.populationGrowth.proposedRuralFamilies).toBeLessThanOrEqual(1205);

    // RR p. 354: Transitional domain halves investment efficiency (2,000 gp = 1d10 instead of 2d10)
    const transProp = proposeDomainMonthlyTurn({
      domain: { ...dom, domainType: 'transitional' },
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), agriculturalInvestmentGp: 2000 },
      seed: 'deterministic-seed-1028',
    });
    expect(transProp.populationGrowth.investmentIncrease.formula).toBe('1d10');

    // Rebellious (-4) blocks all growth and applies -4d10 per 1,000 shrinkage
    const rebDom = { ...dom, currentMoraleScore: -4 };
    const rebProp = proposeDomainMonthlyTurn({
      domain: rebDom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo: { ...demo, ruralCarryingCapacity: 5000 } as DomainDemographicSummary,
      ledger,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        pillagedThisMonth: true,
        calamityPenalty: -4,
        rulerAdventuredThisMonth: true,
        agriculturalInvestmentGp: 3000,
      },
      seed: 'rebel-seed',
    });
    expect(rebProp.moraleRoll.proposedMorale).toBe(-4);
    expect(getMoraleLevelMeta(-4).label).toBe('Rebellious');
    expect(rebProp.populationGrowth.rebelliousBlockedGrowth).toBe(true);
    expect(rebProp.populationGrowth.naturalIncrease.total).toBe(0);
    expect(rebProp.populationGrowth.prestigeIncrease.total).toBe(0);
    expect(rebProp.populationGrowth.investmentIncrease.total).toBe(0);
    expect(rebProp.populationGrowth.moraleChange.sign).toBe(-1);
    expect(rebProp.populationGrowth.proposedDelta).toBeLessThan(0);

    // Independent City Morale uses settlement's own customUrbanTaxRateGp
    const bigCity: SettlementRecord = {
      id: 'stl-cap',
      name: 'Highport',
      x: 500,
      y: 500,
      settlementType: 'small_city',
      urbanFamilies: 3000,
      marketClassOverride: null,
      isFortified: true,
      source: 'manual',
      customUrbanTaxRateGp: 5, // heavy urban taxation (-3 on city morale roll!)
      currentMoraleScore: 0,
      tags: [],
      notes: '',
    };
    const cityProp = proposeCityMonthlyTurn({
      settlement: bigCity,
      owningDomain: dom,
      owningDomainBaseMorale: 1,
      owningDomainLedger: ledger,
      domainInputs: createDefaultDomainMonthlyTurnInputs(),
      seed: 'city-seed-1',
    });
    expect(cityProp.moraleRoll.modifierBreakdown).toContainEqual({ label: 'Taxes (5 gp/fam)', value: -3 });
    expect(createSeededRng('abc')()).toBeCloseTo(createSeededRng('abc')(), 12);
  });

  it('caps growth at a known zero capacity', () => {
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
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), agriculturalInvestmentGp: 10_000 },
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
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), agriculturalInvestmentGp: 10_000 },
      seed: 'zero-cap-seed',
    });
    expect(unknownCap.populationGrowth.carryingCapacity).toBeNull();
    expect(unknownCap.populationGrowth.proposedDelta).toBeGreaterThan(0);
    expect(unknownCap.populationGrowth.cappedByCarryingCapacity).toBe(false);
  });

  it('recomputes growth deterministically after a morale override', () => {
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
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), agriculturalInvestmentGp: 5000 },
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
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), agriculturalInvestmentGp: 5000 },
      seed: 'override-seed',
      moraleOverride: -4,
    });
    expect(overriddenProp.moraleRoll).toEqual(baseProp.moraleRoll);
    expect(overriddenProp.populationGrowth.effectiveMoraleUsed).toBe(-4);
    expect(overriddenProp.populationGrowth.rebelliousBlockedGrowth).toBe(true);
    expect(overriddenProp.populationGrowth.naturalIncrease.total).toBe(0);
    expect(overriddenProp.populationGrowth.investmentIncrease.total).toBe(0);
    expect(overriddenProp.populationGrowth.proposedDelta).toBeLessThan(0);

    // Large investments must produce the same result for a fixed seed.ally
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
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), agriculturalInvestmentGp: 999_999_999_999 },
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
      inputs: { ...createDefaultDomainMonthlyTurnInputs(), agriculturalInvestmentGp: 999_999_999_999 },
      seed: 'huge-seed',
    });
    expect(elapsedMs).toBeLessThan(50);
    expect(huge1).toEqual(huge2);
    expect(huge1.populationGrowth.naturalIncrease.dice).toEqual([]);
    expect(huge1.populationGrowth.naturalIncrease.formula).toContain('(approx)');
    expect(Number.isFinite(huge1.populationGrowth.proposedDelta)).toBe(true);
  });

  it('handles invalid modifiers and garrison penalties', () => {
    const nanRoll = resolveMoraleRoll({
      die1: 3,
      die2: 4,
      modifierBreakdown: [{ label: 'Corrupt', value: Number.NaN }],
      startingMorale: 0,
      baseMorale: 0,
      isRepressed: false,
    });
    expect(nanRoll.moraleDelta).toBe(0);
    expect(Number.isFinite(nanRoll.adjustedTotal)).toBe(true);

    const lowGar05 = buildDomainMonthlyMoraleModifiers({
      garrisonRateGp: 0.5,
      liturgyRateGp: 1,
      taxRateGp: 2,
      titheRateGp: 1,
      inputs: createDefaultDomainMonthlyTurnInputs(),
    });
    expect(lowGar05.find((m) => m.label.includes('Low garrison'))?.value).toBe(-2);

    const lowGar15 = buildDomainMonthlyMoraleModifiers({
      garrisonRateGp: 1.5,
      liturgyRateGp: 1,
      taxRateGp: 2,
      titheRateGp: 1,
      inputs: createDefaultDomainMonthlyTurnInputs(),
    });
    expect(lowGar15.find((m) => m.label.includes('Low garrison'))?.value).toBe(-1);
  });

  it('applies local rules to domain and city proposals', () => {
    const dom = fiscalDomain({
      id: 'dom-tax',
      name: 'High-Tax Barony',
      fiscal: {
        ...createDefaultDomainFiscalSettings(),
        ruralTaxRateGp: 4, // -2 morale mod
        defaultUrbanTaxRateGp: 4, // -2 morale mod
        titheRateGp: 0, // -1 morale mod
      },
    });
    const prop = proposeDomainMonthlyTurn({
      domain: dom,
      ruler: null,
      liegeDomain: null,
      realmNode: null,
      demo: null,
      ledger: null,
      politicsRules: createDefaultPoliticsRules(),
      simulationRules: createDefaultSimulationRules(),
      inputs: createDefaultDomainMonthlyTurnInputs(),
      seed: 'm05-test',
    });
    expect(prop.moraleRoll.totalModifier).toBe(-3);

    const city: SettlementRecord = {
      id: 'stl-city',
      name: 'High-Tax City',
      x: 0,
      y: 0,
      settlementType: 'city',
      urbanFamilies: 2500,
      marketClassOverride: null,
      isFortified: true,
      source: 'manual',
      tags: [],
      notes: '',
    };
    const cityProp = proposeCityMonthlyTurn({
      settlement: city,
      owningDomain: dom,
      owningDomainBaseMorale: 0,
      owningDomainLedger: null,
      domainInputs: createDefaultDomainMonthlyTurnInputs(),
      seed: 'm05-city',
    });
    expect(cityProp.moraleRoll.totalModifier).toBe(-3);
  });
});

describe('applying population changes', () => {
  it('distributes approved rural deltas proportionally across hexes while conserving exact serfdom & church ratios', () => {
    const baseProfile = {
      ruralFamilies: 300,
      churchMode: 'percent' as const,
      churchSharePct: 20,
      churchFamilies: 60,
      secularSerfdom: { full_serf: 120, two_thirds_serf: 60, one_third_serf: 30, freeholder: 30 },
      churchSerfdom: serfdom({ full_serf: 60 }),
      raceComposition: createDefaultRaceComposition(),
    };
    const scaled = scaleRuralProfileToFamilies(baseProfile, 400);
    expect(scaled.ruralFamilies).toBe(400);
    expect(scaled.churchFamilies).toBe(80); // 20%
    const secSum =
      scaled.secularSerfdom.full_serf +
      scaled.secularSerfdom.two_thirds_serf +
      scaled.secularSerfdom.one_third_serf +
      scaled.secularSerfdom.freeholder;
    expect(secSum).toBe(320);

    const layers = createEmptyMultiscaleLayers();
    const mkHex = (q: number, r: number, fam: number): HexRecord => ({
      id: hexKey({ q, r }),
      q,
      r,
      name: `Hex ${q},${r}`,
      civilized: true,
      domainsEnabledOverride: null,
      terrain: 'farmland',
      hasRiver: false,
      hasMaritimeAccess: false,
      tags: [],
      notes: '',
      demographics: {
        whole: scaleRuralProfileToFamilies(baseProfile, fam),
        halfOverrides: null,
        classificationOverride: null,
        minerFamilies: 0,
        maxRuralFamiliesOverride: null,
      },
    });
    layers.hexes6mi['0,0'] = mkHex(0, 0, 300);
    layers.hexes6mi['1,0'] = mkHex(1, 0, 100);

    const territories = assignTerritoryPieces([], 'dom-a', [cell(6), cell(6, 1)]);

    const res = applyDomainRuralDeltaToHexLayers({
      domainId: 'dom-a',
      deltaFamilies: 40,
      territories,
      hexLayers: layers,
    });
    expect(res.appliedDelta).toBe(40);
    expect(res.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(330);
    expect(res.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(110);

    // Negative loss never goes below 0
    const loss = applyDomainRuralDeltaToHexLayers({
      domainId: 'dom-a',
      deltaFamilies: -1000,
      territories,
      hexLayers: res.hexLayers,
    });
    expect(loss.appliedDelta).toBe(-440);
    expect(loss.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(0);
    expect(loss.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(0);
  });

  it('isolates owners even before half profiles exist', () => {
    const domA = sanitizeDomainRecord({ id: 'dom-a', name: 'Domain A' }, '#3e78b2');
    const domB = sanitizeDomainRecord({ id: 'dom-b', name: 'Domain B' }, '#c94c4c');
    const rules = createDefaultDemographicRules();

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makePopulatedHex(0, 0, 100);

    let territories = assignTerritoryPieces([], 'dom-a', [cell(6, 0, 0, westHalf)]);
    territories = assignTerritoryPieces(territories, 'dom-b', [cell(6, 0, 0, eastHalf)]);

    const res = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: 'dom-a',
      deltaFamilies: 20,
      territories,
      hexLayers: layers,
      demographicRules: rules,
    });
    expect(res.appliedDelta).toBe(20);
    expect(res.unallocatedDelta).toBe(0);

    const demo = computeDomainDemographics([domA, domB], territories, [], res.hexLayers, ...arratGrid, rules);
    expect(demo.get('dom-a')?.ruralFamilies).toBe(70);
    expect(demo.get('dom-b')?.ruralFamilies).toBe(50);

    const regional = computeRegionalDemographicsSummary(
      [domA, domB],
      territories,
      [],
      res.hexLayers,
      ...arratGrid,
      rules,
    );
    expect(regional.ruralFamilies).toBe(120);

    // Large loss on Domain A cannot shrink Domain B
    const loss = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: 'dom-a',
      deltaFamilies: -100,
      territories,
      hexLayers: res.hexLayers,
      demographicRules: rules,
    });
    expect(loss.appliedDelta).toBe(-70);
    expect(loss.unallocatedDelta).toBe(-30);

    const demoAfterLoss = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      loss.hexLayers,
      ...arratGrid,
      rules,
    );
    expect(demoAfterLoss.get('dom-a')?.ruralFamilies).toBe(0);
    expect(demoAfterLoss.get('dom-b')?.ruralFamilies).toBe(50);
  });

  it('grows inherited enclaves and protects them from coarse edits', () => {
    const outer = sanitizeDomainRecord({ id: 'dom-outer', name: 'Outer Realm' }, '#3e78b2');
    const enclave = sanitizeDomainRecord({ id: 'dom-enclave', name: 'Enclave' }, '#4e9a63');
    const pioneer = sanitizeDomainRecord({ id: 'dom-pioneer', name: 'Empty Frontier' }, '#d49a3a');
    const unlanded = sanitizeDomainRecord({ id: 'dom-unlanded', name: 'Exiles' }, '#8c5eb8');
    const rules = createDefaultDemographicRules();

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makePopulatedHex(0, 0, 360);

    let territories = assignTerritoryPieces([], 'dom-outer', [cell(6)]);
    territories = assignTerritoryPieces(territories, 'dom-enclave', [cell(3)]);
    territories = assignTerritoryPieces(territories, 'dom-pioneer', [cell(6, 3)]);

    const pre = computeDomainDemographics(
      [outer, enclave, pioneer],
      territories,
      [],
      layers,
      ...arratGrid,
      rules,
    );
    expect(pre.get('dom-enclave')?.ruralFamilies).toBeCloseTo(90, 5);
    expect(pre.get('dom-outer')?.ruralFamilies).toBeCloseTo(270, 5);

    // Grow the 3-mile enclave by +20: enclave goes 90 -> 110, outer stays 270
    const grownEnclave = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: 'dom-enclave',
      deltaFamilies: 20,
      territories,
      hexLayers: layers,
      demographicRules: rules,
    });
    expect(grownEnclave.appliedDelta).toBe(20);
    expect(grownEnclave.unallocatedDelta).toBe(0);

    const postEnclave = computeDomainDemographics(
      [outer, enclave],
      territories,
      [],
      grownEnclave.hexLayers,
      ...arratGrid,
      rules,
    );
    expect(postEnclave.get('dom-enclave')?.ruralFamilies).toBeCloseTo(110, 5);
    expect(postEnclave.get('dom-outer')?.ruralFamilies).toBeCloseTo(270, 5);

    // Reverse case: grow the 6-mile outer domain while enclave has NO 3-mi demographics yet
    const grownOuter = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: 'dom-outer',
      deltaFamilies: 20,
      territories,
      hexLayers: layers,
      demographicRules: rules,
    });
    const postOuter = computeDomainDemographics(
      [outer, enclave],
      territories,
      [],
      grownOuter.hexLayers,
      ...arratGrid,
      rules,
    );
    expect(postOuter.get('dom-enclave')?.ruralFamilies).toBeCloseTo(90, 5);
    expect(Math.round(postOuter.get('dom-outer')?.ruralFamilies ?? 0)).toBe(290);

    // Empty owned hex receives positive investment/growth delta
    const grownEmpty = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: 'dom-pioneer',
      deltaFamilies: 15,
      territories,
      hexLayers: layers,
      demographicRules: rules,
    });
    expect(grownEmpty.appliedDelta).toBe(15);
    expect(grownEmpty.unallocatedDelta).toBe(0);
    expect(grownEmpty.hexLayers.hexes6mi['3,0']?.demographics?.whole.ruralFamilies).toBe(15);

    // Unlanded domain reports unallocatedDelta transparently
    const noLand = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: unlanded.id,
      deltaFamilies: 12,
      territories,
      hexLayers: layers,
      demographicRules: rules,
    });
    expect(noLand.appliedDelta).toBe(0);
    expect(noLand.unallocatedDelta).toBe(12);
  });

  it('finds exclusive fine overrides under coarse ownership', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const territories = assignTerritoryPieces([], domA.id, [cell(6)]);
    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(400),
    });
    // Cover 100% of 6-mi (0,0) with 3-mi demographic overrides
    const overlapping3 = findIntersectingHexes({ q: 0, r: 0 }, 6, 3, ...arratGrid);
    for (const ov of overlapping3) {
      layers.hexes3mi[ov.key] = makeHex(ov.coord.q, ov.coord.r, {
        demographics: createDefaultHexDemographics(100, { explicitOverride: true }),
      });
    }

    const beforeDemo = computeDomainDemographics([domA], territories, [], layers, ...arratGrid, DEMO_RULES).get(
      domA.id,
    )!;

    const applied = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: domA.id,
      deltaFamilies: 25,
      territories,
      hexLayers: layers,
      demographicRules: DEMO_RULES,
    });

    expect(applied.appliedDelta).toBe(25);
    expect(applied.unallocatedDelta).toBe(0);

    const afterDemo = computeDomainDemographics(
      [domA],
      territories,
      [],
      applied.hexLayers,
      ...arratGrid,
      DEMO_RULES,
    ).get(domA.id)!;
    expect(afterDemo.ruralFamilies).toBeCloseTo(beforeDemo.ruralFamilies + 25, 4);
  });

  it('protects zero and partial enclave claims', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const domB = fiscalDomain({ id: 'dom-b', name: 'Enclave B' });

    // 1. 0-family foreign 3-mi enclave centered inside 6-mi (0,0)
    let territories = assignTerritoryPieces([], domA.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, domB.id, [cell(3)]);

    const layersZero = createEmptyMultiscaleLayers();
    layersZero.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(0),
    });

    const appliedZero = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: domA.id,
      deltaFamilies: 120,
      territories,
      hexLayers: layersZero,
      demographicRules: DEMO_RULES,
    });

    const demoAfterZero = computeDomainDemographics(
      [domA, domB],
      territories,
      [],
      appliedZero.hexLayers,
      ...arratGrid,
      DEMO_RULES,
    );
    expect(demoAfterZero.get(domB.id)!.ruralFamilies).toBe(0);
    expect(demoAfterZero.get(domA.id)!.ruralFamilies).toBeCloseTo(120, 1);

    // 2. Lone foreign 3-mi half-hex: foreign west half freezes at pre-edit baseline while domA's east half grows
    let terrHalf = assignTerritoryPieces([], domA.id, [cell(6)]);
    terrHalf = assignTerritoryPieces(terrHalf, domB.id, [cell(3, 0, 0, westHalf)]);

    const layersHalf = createEmptyMultiscaleLayers();
    layersHalf.hexes6mi['0,0'] = makeHex(0, 0, {
      civilized: true,
      terrain: 'farmland',
      demographics: createDefaultHexDemographics(400),
    });

    const beforeHalf = computeDomainDemographics(
      [domA, domB],
      terrHalf,
      [],
      layersHalf,
      ...arratGrid,
      DEMO_RULES,
    );
    const bBefore = beforeHalf.get(domB.id)!.ruralFamilies;
    const aBefore = beforeHalf.get(domA.id)!.ruralFamilies;

    const appliedHalf = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: domA.id,
      deltaFamilies: 140,
      territories: terrHalf,
      hexLayers: layersHalf,
      demographicRules: DEMO_RULES,
    });

    const afterHalf = computeDomainDemographics(
      [domA, domB],
      terrHalf,
      [],
      appliedHalf.hexLayers,
      ...arratGrid,
      DEMO_RULES,
    );
    expect(afterHalf.get(domB.id)!.ruralFamilies).toBeCloseTo(bBefore, 1);
    expect(afterHalf.get(domA.id)!.ruralFamilies).toBeCloseTo(aBefore + 140, 2);
  });

  it('rounds losses symmetrically and redistributes excess shrinkage', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const territories = assignTerritoryPieces([], domA.id, [cell(6), cell(6, 1)]);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = makeHex(0, 0, { demographics: createDefaultHexDemographics(5) });
    layers.hexes6mi['1,0'] = makeHex(1, 0, { demographics: createDefaultHexDemographics(50) });

    // Remove 55 families -> must drain both slots cleanly to 0 with 0 unallocated
    const drained = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: domA.id,
      deltaFamilies: -55,
      territories,
      hexLayers: layers,
      demographicRules: DEMO_RULES,
    });
    expect(drained.appliedDelta).toBe(-55);
    expect(drained.unallocatedDelta).toBe(0);
    expect(drained.hexLayers.hexes6mi['0,0']!.demographics!.whole.ruralFamilies).toBe(0);
    expect(drained.hexLayers.hexes6mi['1,0']!.demographics!.whole.ruralFamilies).toBe(0);
  });

  it('rescales church and serfdom counts under the requested rounding mode', () => {
    const prof = {
      ...createDefaultRuralProfile(100),
      churchMode: 'families' as const,
      churchFamilies: 15,
      churchSharePct: 15,
    };
    const floored = scaleRuralProfileToFamilies(prof, 10, 'floor');
    expect(floored.churchFamilies).toBe(1); // floor(1.5) = 1
    expect(floored.churchSharePct).toBeCloseTo(10, 4);

    const ceiled = scaleRuralProfileToFamilies(prof, 10, 'ceil');
    expect(ceiled.churchFamilies).toBe(2); // ceil(1.5) = 2
    expect(ceiled.churchSharePct).toBeCloseTo(20, 4);

    const nanScaled = scaleRuralProfileToFamilies(prof, Number.NaN);
    expect(nanScaled.ruralFamilies).toBe(0);
    expect(Number.isFinite(nanScaled.churchSharePct)).toBe(true);
  });

  it('retains independent halves when a whole cell has one owner', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const territories = assignTerritoryPieces([], domA.id, [cell(6)]);
    const layers = createEmptyMultiscaleLayers();
    const baseDemo = createDefaultHexDemographics(200);
    baseDemo.halfOverrides = {
      axis: 'vertical',
      negative: { ...createDefaultRuralProfile(140), churchSharePct: 25 },
      positive: { ...createDefaultRuralProfile(60), churchSharePct: 5 },
    };
    layers.hexes6mi['0,0'] = makeHex(0, 0, { terrain: 'farmland', civilized: true, demographics: baseDemo });

    const applied = applyDomainRuralDeltaToHexLayers({
      ...geometry,
      domainId: domA.id,
      deltaFamilies: 20,
      hexLayers: layers,
      territories,
      demographicRules: DEMO_RULES,
    });
    expect(applied.appliedDelta).toBe(20);
    const outDemo = applied.hexLayers.hexes6mi['0,0']!.demographics!;
    expect(outDemo.halfOverrides).not.toBeNull();
    expect(outDemo.halfOverrides?.axis).toBe('vertical');
    expect(outDemo.halfOverrides?.negative.churchSharePct).toBe(25);
    expect(outDemo.halfOverrides?.positive.churchSharePct).toBe(5);
    expect(outDemo.halfOverrides!.negative.ruralFamilies + outDemo.halfOverrides!.positive.ruralFamilies).toBe(
      220,
    );
  });
});
