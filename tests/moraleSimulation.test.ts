import { describe, expect, it } from 'vitest';
import { type SettlementRecord } from '../src/campaign/worldEntities';
import { sanitizeDomainRecord } from '../src/politics/domains';
import { createDefaultPoliticsRules } from '../src/politics/politicsTypes';
import { type DomainDemographicSummary } from '../src/simulation/demographicTypes';
import { createDefaultDomainFiscalSettings, type DomainFiscalLedger } from '../src/simulation/economyTypes';
import {
  createDefaultDomainMonthlyTurnInputs,
  createDefaultSimulationRules,
  createSeededRng,
  getMoraleLevelMeta,
  proposeCityMonthlyTurn,
  proposeDomainMonthlyTurn,
  resolveMoraleRoll,
} from '../src/simulation/moraleSimulation';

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
});
