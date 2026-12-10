import { describe, expect, it } from 'vitest';
import {
  createEmptyMultiscaleLayers,
  hexKey,
  type HexRecord,
} from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import { assignTerritoryPieces, sanitizeDomainRecord } from '../src/politics/domains';
import { createDefaultPoliticsRules } from '../src/politics/politicsTypes';
import { createDefaultRaceComposition, type DomainDemographicSummary } from '../src/simulation/demographicTypes';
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

describe('Stage 11: ACKS II Monthly Morale, Independent City Morale & Population Growth', () => {
  it('enforces RR pp. 348-349 2d6 Domain Morale Roll rules (nat 2/12, shift toward base, repression cap 0)', () => {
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

  it('computes RR p. 349 monthly morale modifiers and RR pp. 340/353 Prestige Growth categories accurately', () => {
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
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        occupationMonths: 4,
        pillagedThisMonth: true,
      },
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

  it('produces deterministic seeded domain & city turn proposals, respects Rebellious (-4), Stagnant rule, and carrying capacity caps', () => {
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
      inputs: {
        ...createDefaultDomainMonthlyTurnInputs(),
        agriculturalInvestmentGp: 2000,
      },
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
    expect(cityProp.moraleRoll.modifierBreakdown).toContainEqual({
      label: 'Taxes (5 gp/fam)',
      value: -3,
    });
    expect(createSeededRng('abc')()).toBeCloseTo(createSeededRng('abc')(), 12);
  });

  it('distributes approved rural deltas proportionally across hexes while conserving exact serfdom & church ratios', () => {
    const baseProfile = {
      ruralFamilies: 300,
      churchMode: 'percent' as const,
      churchSharePct: 20,
      churchFamilies: 60,
      secularSerfdom: { full_serf: 120, two_thirds_serf: 60, one_third_serf: 30, freeholder: 30 },
      churchSerfdom: { full_serf: 60, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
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
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = mkHex(0, 0, 300);
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = mkHex(1, 0, 100);

    const territories = assignTerritoryPieces([], 'dom-a', [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);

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
});
