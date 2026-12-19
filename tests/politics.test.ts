import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey, type HexRecord } from '../src/campaign/hexData';
import { type SettlementRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID } from '../src/geometry/hexGrid';
import {
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  removeDomainCascade,
  sanitizeDomainRecord,
} from '../src/politics/domains';
import {
  createDefaultDomainSenateConfig,
  createDefaultPoliticsRules,
} from '../src/politics/politicsTypes';
import {
  computeFeudalRealmNetwork,
  computeRulerSummaries,
  computeTributeDeviationAssessment,
  createDefaultRulerRecord,
  evaluateDomainBaseMorale,
  evaluateSenateSummary,
  evaluateVassalLoyalty,
  getRecommendedSenateBounds,
  getSenateCharacteristics,
  projectPoliticalMapGeometries,
  resolveDomainTributePatch,
  sanitizeDomainVassalLinks,
  wouldCreateVassalCycle,
} from '../src/politics/rulers';
import {
  createDefaultDemographicRules,
  createDefaultHexDemographics,
  createDefaultRuralProfile,
} from '../src/simulation/demographicTypes';
import { computeDomainEconomies } from '../src/simulation/economy';
import { createDefaultHexLandValueData } from '../src/simulation/economyTypes';
import { cell, fiscalDomain, serfdom, simulationWorld } from './fixtures';

const BASE_GRID = ARRAT_DEFAULT_HEX_GRID;
const CALIBRATION = ARRAT_DEFAULT_CALIBRATION;

function revenueHex(q: number, r: number, families: number, lv = 6): HexRecord {
  const demo = createDefaultHexDemographics(families);
  demo.whole = {
    ...createDefaultRuralProfile(families),
    ruralFamilies: families,
    secularSerfdom: serfdom({ full_serf: families }),
  };
  return {
    id: hexKey({ q, r }),
    q,
    r,
    name: '',
    civilized: true,
    domainsEnabledOverride: null,
    terrain: 'farmland',
    hasRiver: false,
    hasMaritimeAccess: false,
    demographics: demo,
    landValue: { ...createDefaultHexLandValueData(), landValueOverride: lv },
    tags: [],
    notes: '',
  };
}

describe('rulers and tribute', () => {
  it('routes tribute bottom up', () => {
    const rKing = {
      ...createDefaultRulerRecord('rlr-k', 'King Roland'),
      level: 10,
      charisma: 16,
      color: '#d49a3a',
    };
    const rDuke = {
      ...createDefaultRulerRecord('rlr-d', 'Duke Cassian'),
      level: 8,
      charisma: 13,
      color: '#8c5eb8',
    };

    // Personal union: Duke Cassian holds BOTH dom-duke (vassal of King) AND dom-marche (independent)
    const domKing = sanitizeDomainRecord({ id: 'dom-king', name: 'Crownlands', rulerId: rKing.id }, '#c94c4c');
    const domDuke = sanitizeDomainRecord(
      { id: 'dom-duke', name: 'West Duchy', rulerId: rDuke.id, liegeDomainId: domKing.id },
      '#3e78b2',
    );
    const domBaron = sanitizeDomainRecord(
      { id: 'dom-baron', name: 'Oak Barony', liegeDomainId: domDuke.id },
      '#4e9a63',
    );
    const domMarche = sanitizeDomainRecord(
      { id: 'dom-marche', name: 'Free Marche', rulerId: rDuke.id },
      '#3e9896',
    );

    // Cycle protection
    expect(wouldCreateVassalCycle([domKing, domDuke, domBaron], domKing.id, domBaron.id)).toBe(true);
    expect(wouldCreateVassalCycle([domKing, domDuke, domBaron], domBaron.id, domKing.id)).toBe(false);
    const brokenCycle = sanitizeDomainVassalLinks([
      { ...domKing, liegeDomainId: domBaron.id },
      domDuke,
      domBaron,
    ]);
    expect(brokenCycle.some((d) => !d.liegeDomainId)).toBe(true);

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = revenueHex(0, 0, 500, 6);
    layers.hexes6mi['1,0'] = revenueHex(1, 0, 400, 6);
    layers.hexes6mi['2,0'] = revenueHex(2, 0, 100, 6);
    layers.hexes6mi['3,0'] = revenueHex(3, 0, 200, 6);

    let territories = assignTerritoryPieces([], domKing.id, [cell(6)]);
    territories = assignTerritoryPieces(territories, domDuke.id, [cell(6, 1)]);
    territories = assignTerritoryPieces(territories, domBaron.id, [cell(6, 2)]);
    territories = assignTerritoryPieces(territories, domMarche.id, [cell(6, 3)]);

    const domains = [domKing, domDuke, domBaron, domMarche];
    const rulers = [rKing, rDuke];
    const ledgers = computeDomainEconomies({
      ...simulationWorld(layers, domains, territories, createDefaultDemographicRules(), [] as SettlementRecord[]),
      rulers,
    });

    // Baron (100 fam) pays 18 * 100^0.6 = 285 gp to Duke
    const lBaron = ledgers.get(domBaron.id)!;
    expect(lBaron.autoTributePaidGp).toBe(285);
    expect(lBaron.tributePaidGp).toBe(285);

    // Duke (400 direct + 100 Baron = 500 realm fam) receives 285 gp from Baron, pays 18 * 500^0.6 = 750 gp to King
    const lDuke = ledgers.get(domDuke.id)!;
    expect(lDuke.autoTributeReceivedGp).toBe(285);
    expect(lDuke.autoTributePaidGp).toBe(750);

    // King receives 750 gp from Duke (NOT Duke's gross revenue!) and pays 0 tribute
    const lKing = ledgers.get(domKing.id)!;
    expect(lKing.autoTributeReceivedGp).toBe(750);
    expect(lKing.autoTributePaidGp).toBe(0);

    // Changing Baron's allegiance directly to King transfers ZERO hexes or families from Baron
    const switchedDomains = domains.map((d) => (d.id === domBaron.id ? { ...d, liegeDomainId: domKing.id } : d));
    const ledgersAfterSwitch = computeDomainEconomies({
      ...simulationWorld(layers, switchedDomains, territories, createDefaultDemographicRules()),
      rulers,
    });
    expect(ledgersAfterSwitch.get(domBaron.id)!.ruralFamilies).toBe(100);
    expect(ledgersAfterSwitch.get(domBaron.id)!.effectiveSixMileHexes).toBeCloseTo(1, 5);
    // Duke now only has 400 realm fam -> pays 18 * 400^0.6 = 655 gp; King receives 655 + 285 = 940 gp
    expect(ledgersAfterSwitch.get(domDuke.id)!.autoTributePaidGp).toBe(655);
    expect(ledgersAfterSwitch.get(domKing.id)!.autoTributeReceivedGp).toBe(940);

    // Personal union summary for Duke Cassian (holds West Duchy + Free Marche)
    const directMap = new Map(
      domains.map((d) => {
        const l = ledgers.get(d.id)!;
        return [
          d.id,
          {
            directFamilies: l.totalFamilies,
            directSixMileHexes: l.effectiveSixMileHexes,
            directGrossRevenueGp: l.totalRevenueGp - l.tributeReceivedGp,
            directNetIncomeBeforeTributeGp: l.netMonthlyIncomeGp,
          },
        ];
      }),
    );
    const network = computeFeudalRealmNetwork({ domains, rulers, directMetricsByDomainId: directMap });
    const rulerSums = computeRulerSummaries({
      rulers,
      domains,
      realmNetwork: network,
      domainNetIncomeById: new Map(
        Array.from(ledgers.entries()).map(([id, l]) => [
          id,
          { netMonthlyIncomeGp: l.netMonthlyIncomeGp, incomeForXpPurposesGp: l.incomeForXpPurposesGp },
        ]),
      ),
    });
    const dukeSum = rulerSums.get(rDuke.id)!;
    expect(dukeSum.heldDomainIds).toEqual([domDuke.id, domMarche.id]);
    expect(dukeSum.directFamiliesTotal).toBe(600); // 400 + 200
    expect(dukeSum.realmFamiliesTotal).toBe(700); // (400 + 100 Baron) + 200 Marche

    // Political Map Mode projections (non-destructive)
    const baseGeoms = buildDomainRenderGeometry(domains, territories, BASE_GRID, CALIBRATION);
    const realmGeoms = projectPoliticalMapGeometries({
      mode: 'political_realms',
      baseGeometries: baseGeoms,
      domains,
      rulers,
      realmNetwork: network,
    });
    // Crownlands + West Duchy + Oak Barony merge into 1 sovereign realm; Free Marche is separate -> 2 realms!
    expect(realmGeoms).toHaveLength(2);

    const rulerGeoms = projectPoliticalMapGeometries({
      mode: 'political_rulers',
      baseGeometries: baseGeoms,
      domains,
      rulers,
      realmNetwork: network,
    });
    // King (1 dom), Duke Cassian personal union (2 doms merged), Oak Barony unruled (1 dom) -> 3 groups!
    expect(rulerGeoms).toHaveLength(3);
    const dukeGroup = rulerGeoms.find((g) => g.domain.color === rDuke.color)!;
    expect(dukeGroup.polygons).toHaveLength(2);

    const typeGeoms = projectPoliticalMapGeometries({
      mode: 'political_domain_types',
      baseGeometries: baseGeoms,
      domains,
      rulers,
      realmNetwork: network,
    });
    expect(typeGeoms).toHaveLength(4);
    // Underlying domains untouched
    expect(domains[1]!.color).toBe('#3e78b2');
  });

  it('keeps valid treaties below a broken liege cycle and repairs only the cycle itself', () => {
    const domains = [
      fiscalDomain({ id: 'v', name: 'March', liegeDomainId: 'a', tributeMode: 'custom_gp',
        customTributeGp: 45, tributeNeedsRenegotiation: true }),
      fiscalDomain({ id: 'a', name: 'East', liegeDomainId: 'b' }),
      fiscalDomain({ id: 'b', name: 'West', liegeDomainId: 'a' }),
    ];
    const repaired = sanitizeDomainVassalLinks(domains);
    expect(repaired[0]).toEqual(domains[0]);
    expect(repaired.filter((d) => !d.liegeDomainId)).toHaveLength(1);
    expect(sanitizeDomainVassalLinks(repaired)).toEqual(repaired);
    expect(domains.map((d) => d.liegeDomainId)).toEqual(['a', 'b', 'a']);
  });
});

describe('government', () => {
  it('awards senate leadership by vote and suspends realm benefits during disputes', () => {
    // RR p. 356 Size of the Senate & Characteristics (Auran Empire example: 600 seats, L14 ruler -> min L7)
    expect(getRecommendedSenateBounds(3000)).toMatchObject({ minSeats: 4, maxSeats: 15 });
    expect(getRecommendedSenateBounds(25000)).toMatchObject({ minSeats: 4, maxSeats: 50 });
    expect(getRecommendedSenateBounds(100000)).toMatchObject({ minSeats: 16, maxSeats: 225 });
    expect(getRecommendedSenateBounds(500000)).toMatchObject({ minSeats: 51, maxSeats: 1500 });
    expect(getRecommendedSenateBounds(2000000)).toMatchObject({ minSeats: 225, maxSeats: 6000 });

    const auranChar = getSenateCharacteristics(600, 14);
    expect(auranChar).toMatchObject({
      minSenatorLevel: 7,
      leadingSenatorsDice: '3d6+2',
      influenceVotesDice: '2d10×5',
    });

    // Faction majority (>50% Ruling Faction vs plurality Leading Faction) & minor seats
    const senateCfg = {
      ...createDefaultDomainSenateConfig('Auran Republic'),
      enabled: true,
      totalSeats: 20,
      inDispute: false,
      factions: [
        { id: 'fac-opt', name: 'Optimates', alignment: 'lawful' as const, agenda: '', color: '#3e78b2' },
        { id: 'fac-pop', name: 'Populares', alignment: 'neutral' as const, agenda: '', color: '#c94c4c' },
      ],
      leadingSenators: [
        { id: 'one', name: 'Valerian', factionId: 'fac-opt', influenceVotes: 7, policyObjectives: '', notes: '' },
        { id: 'two', name: 'Tiberius', factionId: 'fac-opt', influenceVotes: 4, policyObjectives: '', notes: '' },
        { id: 'three', name: 'Cassius', factionId: 'fac-pop', influenceVotes: 5, policyObjectives: '', notes: '' },
      ],
    };
    // Two Optimates split their votes. The Populares always have five seats.
    for (const [votes, ruling, leading, tied, invalid] of [
      [7, 'fac-opt', null, [], false], // 11 of 20
      [5, null, 'fac-opt', [], false], // 9 of 20
      [1, null, null, ['fac-opt', 'fac-pop'], false],
      [12, null, null, [], true], // 21 votes for 20 seats
    ] as const) {
      const leadingSenators = senateCfg.leadingSenators.map(senator =>
        senator.id === 'one' ? { ...senator, influenceVotes: votes } : senator);
      const summary = evaluateSenateSummary({ ...senateCfg, leadingSenators }, 10000, 9);
      expect(summary, 'Valerian votes ' + votes).toMatchObject({
        rulingFactionId: ruling, leadingFactionId: leading, tiedLeadingFactionIds: tied,
        seatAllocationInvalid: invalid,
      });
      if (!invalid) expect(summary.independentMinorSeats).toBe(20 - votes - 9);
    }

    // Realm propagation: Sovereign Republic -> Non-Henchman Vassal & Distant Non-Henchman Vassal
    const consul = createDefaultRulerRecord('rlr-consul', 'Consul Marcus');
    consul.charisma = 10; // CHA 0 so loyalty math is pure
    consul.level = 10;

    const local = fiscalDomain({
      id: 'near', name: 'Local Province', liegeDomainId: 'rep', vassalageRelationship: 'non_henchman',
    });
    const distant = { ...local, id: 'far', vassalageRelationship: 'distant_non_henchman' as const };
    for (const [inDispute, base, distance, expectedNear, expectedFar] of [
      [false, -1, -2, 1, -1], [false, -2, -2, 0, -2],
      [false, 0, -1, 2, 1], [true, -1, -2, -1, -3],
    ] as const) {
      const republic = fiscalDomain({
        id: 'rep', name: 'Republic of Arrat', rulerId: consul.id, senate: { ...senateCfg, inDispute },
      });
      const { byDomainId } = computeFeudalRealmNetwork({
        domains: [republic, local, distant], rulers: [consul], directMetricsByDomainId: new Map(),
        politicsRules: {
          ...createDefaultPoliticsRules(), nonHenchmanBaseLoyalty: base, distantVassalLoyaltyPenalty: distance,
        },
      });
      const node = byDomainId.get(local.id)!;
      expect(node.senatorialHostDomainId).toBe(republic.id);
      expect(node.senatorialBenefitsActive).toBe(!inDispute);
      expect(node.vassalLoyalty).toMatchObject({
        baseRelationshipMod: base, senateLoyaltyMod: inDispute ? 0 : 2, effectiveLoyalty: expectedNear,
      });
      expect(byDomainId.get(distant.id)!.vassalLoyalty!.effectiveLoyalty).toBe(expectedFar);
      const morale = evaluateDomainBaseMorale({
        domain: local, ruler: null, liegeDomain: republic, inActiveSenatorialRealm: node.senatorialBenefitsActive,
        monthlyDomainIncomeGp: 0, totalStrongholdValueGp: 30000, minimumStrongholdValueGp: 30000,
        garrisonRateGp: 2, freedomMoraleMod: 0,
      });
      expect(morale.senateMoraleMod).toBe(inDispute ? 0 : 1);
    }
  });

  it('tracks negotiated tribute overrides, RR benchmarks, deviation loyalty opt-in, and liege-switch resets', () => {
    const domLiegeA = sanitizeDomainRecord({ id: 'dom-a', name: 'Duchy North' }, '#3e78b2');
    const domLiegeB = sanitizeDomainRecord({ id: 'dom-b', name: 'Duchy South' }, '#4e9a63');
    const domVassal = sanitizeDomainRecord(
      {
        id: 'dom-v',
        name: 'River Barony',
        liegeDomainId: domLiegeA.id,
        tributeMode: 'custom_gp',
        customTributeGp: 500,
        tributeNotes: 'Charter of 1024',
      },
      '#c94c4c',
    );

    const layers = createEmptyMultiscaleLayers();
    layers.hexes6mi['0,0'] = revenueHex(0, 0, 500, 6);
    let territories = assignTerritoryPieces([], domLiegeA.id, [cell(6, 0)]);
    territories = assignTerritoryPieces(territories, domVassal.id, [cell(6, 1)]);

    const rulesOff = createDefaultPoliticsRules();
    const rulesOn = { ...rulesOff, enableTributeDeviationLoyaltyMod: true, tributeDeviationThresholdPct: 25 };
    // Negotiated tribute remains fixed even when the population doubles.
    for (const [families, benchmark] of [[100, 285], [200, 430]] as const) {
      layers.hexes6mi['1,0'] = revenueHex(1, 0, families);
      const economy = computeDomainEconomies({
        ...simulationWorld(layers, [domLiegeA, domLiegeB, domVassal], territories, createDefaultDemographicRules()),
        politicsRules: rulesOff,
      });
      const account = economy.get(domVassal.id)!;
      expect(account).toMatchObject({
        autoTributePaidGp: 500, rrBenchmarkTributeGp: benchmark, tributeDeltaFromBenchmarkGp: 500 - benchmark,
      });
      expect(Boolean(account.tributeDeviationWarning)).toBe(families === 100);
      expect(economy.get(domLiegeA.id)!.autoTributeReceivedGp).toBe(500);
    }
    for (const [paid, benchmark, expected] of [[500, 285, -2], [370, 285, -1], [0, 285, 2], [100, 0, -1]] as const) {
      const assessment = computeTributeDeviationAssessment({
        tributeMode: paid ? 'custom_gp' : 'exempt', tributePaidToLiegeGp: paid,
        rrBenchmarkTributeGp: benchmark, politicsRules: rulesOn,
      });
      expect(assessment.loyaltyMod, paid + ' vs ' + benchmark).toBe(expected);
    }
    for (const [politicsRules, penalty] of [[rulesOff, 0], [rulesOn, -2]] as const) {
      const loyalty = evaluateVassalLoyalty({
        vassalDomain: domVassal, liegeDomain: domLiegeA, vassalRuler: null, liegeRuler: null,
        tributeMode: 'custom_gp', tributePaidToLiegeGp: 500, rrBenchmarkTributeGp: 285, politicsRules,
      });
      expect(loyalty).toMatchObject({ tributeDeviationMod: penalty, effectiveLoyalty: penalty });
    }

    // Switching liege resets tribute terms & flags renegotiation
    const switchPatch = resolveDomainTributePatch({
      existing: domVassal,
      patch: { liegeDomainId: domLiegeB.id },
      currentRrBenchmarkGp: 435,
      politicsRules: rulesOff,
    });
    expect(switchPatch).toMatchObject({
      liegeDomainId: domLiegeB.id,
      tributeMode: undefined,
      customTributeGp: undefined,
      tributeNotes: undefined,
      tributeNeedsRenegotiation: true,
    });

    // Newly swearing fealty respects campaign defaultVassalTributeMode === 'custom_gp'
    const swearLocked = resolveDomainTributePatch({
      existing: sanitizeDomainRecord({ id: 'dom-free', name: 'Freehold' }, '#666666'),
      patch: { liegeDomainId: domLiegeA.id },
      currentRrBenchmarkGp: 435,
      politicsRules: { defaultVassalTributeMode: 'custom_gp' },
    });
    expect(swearLocked).toMatchObject({
      liegeDomainId: domLiegeA.id,
      tributeMode: 'custom_gp',
      customTributeGp: 435,
      tributeNeedsRenegotiation: undefined,
    });

    // Becoming independent clears tribute terms & renegotiation flag
    const indepPatch = resolveDomainTributePatch({
      existing: { ...domVassal, tributeNeedsRenegotiation: true },
      patch: { liegeDomainId: null },
      currentRrBenchmarkGp: 435,
      politicsRules: rulesOff,
    });
    expect(indepPatch).toMatchObject({
      liegeDomainId: null,
      tributeMode: undefined,
      customTributeGp: undefined,
      tributeNotes: undefined,
      tributeNeedsRenegotiation: undefined,
    });

    // Deleting a liege clears stale tribute terms on former vassals
    const cascade = removeDomainCascade(
      [domLiegeA, { ...domVassal, tributeNeedsRenegotiation: true }],
      territories,
      [],
      domLiegeA.id,
    );
    expect(cascade.domains[0]).toMatchObject({
      id: domVassal.id,
      liegeDomainId: null,
      tributeMode: undefined,
      customTributeGp: undefined,
      tributeNotes: undefined,
      tributeNeedsRenegotiation: undefined,
    });
  });
});
