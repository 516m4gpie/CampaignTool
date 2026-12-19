import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey, type HexRecord } from '../src/campaign/hexData';
import { type SettlementRecord } from '../src/campaign/worldEntities';
import { ARRAT_DEFAULT_CALIBRATION, ARRAT_DEFAULT_HEX_GRID, hexToImagePoint } from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  getEffectiveDomainType,
  removeDomainCascade,
  sanitizeDomainRecord,
} from '../src/politics/domains';
import {
  DOMAIN_TYPE_CATALOG,
  createDefaultDomainSenateConfig,
  createDefaultPoliticsRules,
  createDefaultRulerProficiencies,
  type RulerCharacterRecord,
} from '../src/politics/politicsTypes';
import {
  computeFeudalRealmNetwork,
  computePersonalAuthorityModifier,
  computeRrTributeGp,
  computeRulerSummaries,
  computeTributeDeviationAssessment,
  createDefaultRulerRecord,
  deriveNobleTitleTier,
  evaluateDomainBaseMorale,
  evaluateSenateSummary,
  evaluateVassalLoyalty,
  getCharismaModifier,
  getRecommendedSenateBounds,
  getRulerMaxHenchmanVassals,
  getRulerMonthlyXpThreshold,
  getSenateCharacteristics,
  getTributeEfficiencyRate,
  lockFormulaVassalTributes,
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
import { createDefaultMineRecord } from '../src/simulation/mining';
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
  it('applies charisma, vassal and XP thresholds', () => {
    expect(getCharismaModifier(3)).toBe(-3);
    expect(getCharismaModifier(5)).toBe(-2);
    expect(getCharismaModifier(8)).toBe(-1);
    expect(getCharismaModifier(10)).toBe(0);
    expect(getCharismaModifier(13)).toBe(1);
    expect(getCharismaModifier(16)).toBe(2);
    expect(getCharismaModifier(18)).toBe(3);

    const ruler: RulerCharacterRecord = {
      ...createDefaultRulerRecord('rlr-valerian', 'Ulrand Valerian'),
      level: 8,
      charisma: 13,
      proficiencies: { ...createDefaultRulerProficiencies(), leadership: true },
    };
    // 4 + 1 (CHA 13) + 1 (Leadership) = 6 max henchman vassals
    expect(getRulerMaxHenchmanVassals(ruler)).toBe(6);
    expect(getRulerMonthlyXpThreshold(0)).toBe(25);
    expect(getRulerMonthlyXpThreshold(8)).toBe(5000);
    expect(getRulerMonthlyXpThreshold(11)).toBe(45000);
    expect(getRulerMonthlyXpThreshold(14)).toBe(425000);

    // RR p. 348 exact example: Legate Ulrand Valerian (Level 8, income 4,450 gp -> Personal Authority 0)
    expect(computePersonalAuthorityModifier(8, 4450)).toBe(0);
    // RR p. 348 exact example: His 0th-level wife with 4,450 gp -> Personal Authority -4
    expect(computePersonalAuthorityModifier(0, 4450)).toBe(-4);
    // High-level ruler over tiny domain caps at +4
    expect(computePersonalAuthorityModifier(12, 100)).toBe(4);
    // Low-level ruler over huge empire caps at -4
    expect(computePersonalAuthorityModifier(3, 500000)).toBe(-4);
  });

  it('matches the tribute schedule and realm limits', () => {
    expect(computeRrTributeGp(0)).toBe(0);
    expect(computeRrTributeGp(100, 'nearest_5')).toBe(285);
    expect(computeRrTributeGp(1000, 'nearest_5')).toBe(1135);
    expect(computeRrTributeGp(2100, 'nearest_5')).toBe(1775);
    expect(computeRrTributeGp(10000, 'nearest_5')).toBe(4520);
    expect(computeRrTributeGp(100000, 'nearest_5')).toBe(18000);

    // RR p. 347 Tribute Inefficiency
    expect(getTributeEfficiencyRate(5)).toBe(1.0);
    expect(getTributeEfficiencyRate(8)).toBe(1.0);
    expect(getTributeEfficiencyRate(9)).toBe(0.66);
    expect(getTributeEfficiencyRate(20)).toBe(0.5); // Tarkaun Drakomir example
    expect(getTributeEfficiencyRate(216)).toBe(0.33);
    expect(getTributeEfficiencyRate(21600)).toBe(0.01);
    expect(getTributeEfficiencyRate(20, false)).toBe(1.0); // Disabled toggle

    // RR p. 343 Title Tiers
    expect(deriveNobleTitleTier(160, 1)).toBe('baron');
    expect(deriveNobleTitleTier(1100, 5)).toBe('viscount');
    expect(deriveNobleTitleTier(4600, 21)).toBe('count');
    expect(deriveNobleTitleTier(25000, 85)).toBe('duke');
    expect(deriveNobleTitleTier(100000, 341)).toBe('prince');
    expect(deriveNobleTitleTier(500000, 1365)).toBe('king');
    expect(deriveNobleTitleTier(4319990, 6000)).toBe('emperor');
  });

  it('makes elven loyalty penalties optional', () => {
    const humanKing = {
      ...createDefaultRulerRecord('rlr-king', 'King Aldric'),
      race: 'human' as const,
      charisma: 13, // +1
      proficiencies: { ...createDefaultRulerProficiencies(), bloodOfAncientKings: true }, // +1
    };
    const elfLord = { ...createDefaultRulerRecord('rlr-elf', 'Rí Aelar'), race: 'elf' as const, charisma: 16 };
    const humanKingdom = sanitizeDomainRecord(
      {
        id: 'dom-king',
        name: 'Kingdom of Arrat',
        domainType: 'regular',
        rulerId: humanKing.id,
        holdsCeremonialOffice: true, // +1
      },
      '#3e78b2',
    );
    const elvenFastness = sanitizeDomainRecord(
      {
        id: 'dom-elf',
        name: 'Silverwood Fastness',
        domainType: 'elven',
        rulerId: elfLord.id,
        liegeDomainId: humanKingdom.id,
        vassalageRelationship: 'non_henchman', // base -2
      },
      '#4e9a63',
    );

    const defaultRules = createDefaultPoliticsRules();
    expect(defaultRules).toMatchObject({
      nonHenchmanBaseLoyalty: -1,
      distantVassalLoyaltyPenalty: -2,
      enableElvenUnderHumanLoyaltyPenalty: false,
    });

    // Default C1028 (-1 non-henchman, Elven penalty OFF): Base -1 + CHA +1 + Blood +1 + Office +1 = +2
    const defaultLoyalty = evaluateVassalLoyalty({
      vassalDomain: elvenFastness,
      liegeDomain: humanKingdom,
      vassalRuler: elfLord,
      liegeRuler: humanKing,
      politicsRules: defaultRules,
    });
    expect(defaultLoyalty).toMatchObject({
      baseRelationshipMod: -1,
      elvenUnderHumanApplicable: true,
      elvenUnderHumanMod: 0,
      effectiveLoyalty: 2,
    });

    // Opt-in ON (-2) + default -1 non-henchman: Base -1 + CHA +1 + Blood +1 + Office +1 - 2 = 0
    const optInLoyalty = evaluateVassalLoyalty({
      vassalDomain: elvenFastness,
      liegeDomain: humanKingdom,
      vassalRuler: elfLord,
      liegeRuler: humanKing,
      politicsRules: {
        ...defaultRules,
        enableElvenUnderHumanLoyaltyPenalty: true,
        elvenUnderHumanLoyaltyPenalty: -2,
      },
    });
    expect(optInLoyalty.elvenUnderHumanMod).toBe(-2);
    expect(optInLoyalty.effectiveLoyalty).toBe(0);

    // Configurable non-henchman base loyalty: 0 (no penalty) and -2 (ACKS II RAW)
    const noPenaltyLoyalty = evaluateVassalLoyalty({
      vassalDomain: elvenFastness,
      liegeDomain: humanKingdom,
      vassalRuler: elfLord,
      liegeRuler: humanKing,
      politicsRules: { ...defaultRules, nonHenchmanBaseLoyalty: 0 },
    });
    expect(noPenaltyLoyalty.baseRelationshipMod).toBe(0);
    expect(noPenaltyLoyalty.effectiveLoyalty).toBe(3);

    const rawLoyalty = evaluateVassalLoyalty({
      vassalDomain: elvenFastness,
      liegeDomain: humanKingdom,
      vassalRuler: elfLord,
      liegeRuler: humanKing,
      politicsRules: { ...defaultRules, nonHenchmanBaseLoyalty: -2 },
    });
    expect(rawLoyalty.baseRelationshipMod).toBe(-2);
    expect(rawLoyalty.effectiveLoyalty).toBe(1);
  });

  it('checks clanhold obligations and morale', () => {
    const dwarfDom = sanitizeDomainRecord({ id: 'dom-dw', name: 'Karak Dûm', isDwarvenDomain: true }, '#b8823c');
    expect(getEffectiveDomainType(dwarfDom)).toBe('dwarven');
    expect(dwarfDom.isDwarvenDomain).toBe(true);

    const clanhold = sanitizeDomainRecord(
      {
        id: 'dom-clan',
        name: 'Ironwolf Clanhold',
        domainType: 'barbarian',
        classification: 'borderlands', // triggers RR p. 353 warning
      },
      '#b85d3b',
    );
    const subjectBarony = sanitizeDomainRecord(
      {
        id: 'dom-barony',
        name: 'Greenvale Barony',
        domainType: 'regular',
        classification: 'civilized',
        liegeDomainId: clanhold.id,
        domainAlignment: 'lawful',
      },
      '#3e78b2',
    );
    const baron = {
      ...createDefaultRulerRecord('rlr-baron', 'Baron Hugh'),
      level: 6,
      charisma: 13, // +1
      alignment: 'lawful' as const,
      proficiencies: { ...createDefaultRulerProficiencies(), leadership: true }, // +1
    };

    // Base morale under Barbarian Clanhold liege: CHA +1 + Auth 0 (L6 @ 1000 gp) + Leadership +1 - Stronghold 1 (half min) - Clanhold -2 + Freedom +1 = 0
    const morale = evaluateDomainBaseMorale({
      domain: subjectBarony,
      ruler: baron,
      liegeDomain: clanhold,
      monthlyDomainIncomeGp: 1000,
      totalStrongholdValueGp: 15000,
      minimumStrongholdValueGp: 30000,
      garrisonRateGp: 2,
      freedomMoraleMod: 1,
    });
    expect(morale).toMatchObject({
      rulerCharismaMod: 1,
      personalAuthorityMod: 0,
      leadershipMod: 1,
      strongholdMod: -1,
      clanholdOverlordMod: -2,
      freedomMoraleMod: 1,
      totalBaseMorale: 0,
    });

    // When assumeMinimumStrongholdBuilt is enabled on domain.fiscal, strongholdMod is cleared to 0
    const moraleAssumed = evaluateDomainBaseMorale({
      domain: {
        ...subjectBarony,
        fiscal: {
          ruralTaxRateGp: 2,
          defaultUrbanTaxRateGp: 2,
          liturgyRateGp: 1,
          titheRateGp: 1,
          upkeepRateGp: 1,
          garrisonRateGp: 2,
          strongholdValueGp: 0,
          assumeMinimumStrongholdBuilt: true,
          manualTributeReceivedGp: 0,
          manualTributePaidGp: 0,
          manualMiningRevenueGp: 0,
        },
      },
      ruler: baron,
      liegeDomain: clanhold,
      monthlyDomainIncomeGp: 1000,
      totalStrongholdValueGp: 0,
      minimumStrongholdValueGp: 30000,
      garrisonRateGp: 2,
      freedomMoraleMod: 1,
    });
    expect(moraleAssumed.strongholdMod).toBe(0);
    expect(moraleAssumed.totalBaseMorale).toBe(1);

    // Barbarian compliance warnings
    const network = computeFeudalRealmNetwork({
      domains: [clanhold, subjectBarony],
      rulers: [baron],
      directMetricsByDomainId: new Map([
        [
          clanhold.id,
          {
            directFamilies: 500,
            directSixMileHexes: 1,
            directGrossRevenueGp: 3000,
            directNetIncomeBeforeTributeGp: 1500,
            directRuralFamilies: 200, // > 125/hex!
            directUrbanFamilies: 300, // > 12.5% rural!
            maxUrbanSettlementFamilies: 300, // >= 250!
          },
        ],
        [
          subjectBarony.id,
          {
            directFamilies: 300,
            directSixMileHexes: 1,
            directGrossRevenueGp: 3000,
            directNetIncomeBeforeTributeGp: 1500,
          },
        ],
      ]),
    });
    const clanNode = network.byDomainId.get(clanhold.id)!;
    expect(clanNode.warnings.length).toBeGreaterThanOrEqual(3);
  });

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
    void hexToImagePoint({ q: 0, r: 0 }, gridConfigForResolution(BASE_GRID, 6), CALIBRATION);
  });

  it('propagates barbarian tribute rules through the hierarchy', () => {
    // Verified printed cells from ACKS II RR p. 344 Tribute by Realm Families table
    const printedTablePairs: Array<[number, number]> = [
      [100, 285],
      [200, 430],
      [300, 550],
      [400, 655],
      [500, 750],
      [1000, 1135],
      [2000, 1720],
      [5000, 2985],
      [9000, 4245],
    ];
    for (const [families, expectedGp] of printedTablePairs) {
      expect(computeRrTributeGp(families, 'nearest_5')).toBe(expectedGp);
    }

    // Barbarian sovereign -> Ordinary Duke -> Ordinary Baron sub-vassal
    const clanSov = sanitizeDomainRecord(
      { id: 'dom-horde', name: 'Steppe Horde', domainType: 'barbarian', classification: 'outlands' },
      '#b85d3b',
    );
    const ordDuke = sanitizeDomainRecord(
      {
        id: 'dom-duke-ord',
        name: 'Tributary Duchy',
        domainType: 'regular',
        classification: 'civilized',
        liegeDomainId: clanSov.id,
      },
      '#3e78b2',
    );
    const ordBaron = sanitizeDomainRecord(
      {
        id: 'dom-baron-ord',
        name: 'Sub-Vassal Barony',
        domainType: 'regular',
        classification: 'civilized',
        liegeDomainId: ordDuke.id,
      },
      '#4e9a63',
    );

    const net = computeFeudalRealmNetwork({
      domains: [clanSov, ordDuke, ordBaron],
      rulers: [],
      directMetricsByDomainId: new Map(),
    });
    expect(net.byDomainId.get(clanSov.id)!.hasBarbarianOverlord).toBe(false);
    expect(net.byDomainId.get(ordDuke.id)!.hasBarbarianOverlord).toBe(true);
    expect(net.byDomainId.get(ordBaron.id)!.hasBarbarianOverlord).toBe(true);

    const subVassalMorale = evaluateDomainBaseMorale({
      domain: ordBaron,
      ruler: null,
      liegeDomain: ordDuke,
      hasBarbarianOverlord: net.byDomainId.get(ordBaron.id)!.hasBarbarianOverlord,
      monthlyDomainIncomeGp: 0,
      totalStrongholdValueGp: 30_000,
      minimumStrongholdValueGp: 30_000,
      garrisonRateGp: 2,
      freedomMoraleMod: 0,
    });
    expect(subVassalMorale.clanholdOverlordMod).toBe(-2);
    expect(subVassalMorale.totalBaseMorale).toBe(-2);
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

  it('seeds only the first fixed tribute and clears terms left by an earlier liege', () => {
    const first = resolveDomainTributePatch({
      existing: { liegeDomainId: 'a' }, patch: { tributeMode: 'custom_gp' }, currentRrBenchmarkGp: 315,
    });
    expect(first.customTributeGp).toBe(315);
    const linked = resolveDomainTributePatch({
      existing: { tributeNotes: 'Former treaty', customTributeGp: 500 },
      patch: { liegeDomainId: 'b' }, currentRrBenchmarkGp: 315,
    });
    expect(linked).toMatchObject({ tributeNotes: undefined, customTributeGp: undefined });
  });

  it('terminates on external liege cycles', () => {
    const ruler = createDefaultRulerRecord('rul-c', 'Baron C');

    // Raw cyclic domains: C -> A -> B -> A (neither A nor B is held by rul-c)
    const domA = fiscalDomain({ id: 'dom-a', name: 'Domain A', liegeDomainId: 'dom-b' });
    const domB = fiscalDomain({ id: 'dom-b', name: 'Domain B', liegeDomainId: 'dom-a' });
    const domC = fiscalDomain({ id: 'dom-c', name: 'Domain C', rulerId: ruler.id, liegeDomainId: 'dom-a' });

    const domains = [domA, domB, domC];
    const realmNetwork = computeFeudalRealmNetwork({
      domains,
      rulers: [ruler],
      directMetricsByDomainId: new Map([
        [
          'dom-a',
          {
            directFamilies: 100,
            directSixMileHexes: 1,
            directGrossRevenueGp: 600,
            directNetIncomeBeforeTributeGp: 500,
          },
        ],
        [
          'dom-b',
          {
            directFamilies: 100,
            directSixMileHexes: 1,
            directGrossRevenueGp: 600,
            directNetIncomeBeforeTributeGp: 500,
          },
        ],
        [
          'dom-c',
          {
            directFamilies: 250,
            directSixMileHexes: 2,
            directGrossRevenueGp: 1500,
            directNetIncomeBeforeTributeGp: 1200,
          },
        ],
      ]),
    });

    const summaries = computeRulerSummaries({
      rulers: [ruler],
      domains,
      realmNetwork,
      domainNetIncomeById: new Map([['dom-c', { netMonthlyIncomeGp: 1000, incomeForXpPurposesGp: 1000 }]]),
    });

    expect(summaries.get(ruler.id)).toBeDefined();
    expect(summaries.get(ruler.id)!.heldDomainIds).toEqual(['dom-c']);
    expect(summaries.get(ruler.id)!.realmFamiliesTotal).toBe(250);

    // Even if a caller passes an empty realmNetwork with raw cyclic domains, visited guard prevents infinite loop
    const rawOnlySummaries = computeRulerSummaries({
      rulers: [ruler],
      domains,
      realmNetwork: { byDomainId: new Map(), sovereignDomainIds: [], bottomUpOrder: [] },
      domainNetIncomeById: new Map(),
    });
    expect(rawOnlySummaries.get(ruler.id)!.heldDomainIds).toEqual(['dom-c']);
    const domSelfLoop = fiscalDomain({
      id: 'dom-self',
      name: 'Self Loop',
      rulerId: ruler.id,
      liegeDomainId: 'dom-self',
    });
    const selfLoopSummaries = computeRulerSummaries({
      rulers: [ruler],
      domains: [domSelfLoop],
      realmNetwork: { byDomainId: new Map(), sovereignDomainIds: [], bottomUpOrder: [] },
      domainNetIncomeById: new Map(),
    });
    expect(selfLoopSummaries.get(ruler.id)!.heldDomainIds).toEqual(['dom-self']);
  });

  it('removes stale mine rights on domain deletion', () => {
    const domA = fiscalDomain({ id: 'dom-a', name: 'Barony A' });
    const domB = fiscalDomain({ id: 'dom-b', name: 'Barony B' });

    const territories = assignTerritoryPieces([], domA.id, [cell(6)]);
    const settlements: SettlementRecord[] = [
      {
        id: 'stl-1',
        name: 'Town',
        x: 0,
        y: 0,
        settlementType: 'small_town',
        urbanFamilies: 200,
        marketClassOverride: null,
        isFortified: false,
        source: 'manual',
        domainIdOverride: domA.id,
        tags: [],
        notes: '',
      },
    ];

    const mineDeletedRefs = {
      ...createDefaultMineRecord({ id: 'min-1', x: 0, y: 0, depositType: 'iron' }),
      regalianDomainId: domA.id,
      surfaceOwnerMode: 'custom_domain' as const,
      surfaceOwnerDomainId: domA.id,
    };
    const mineChurchMode = {
      ...createDefaultMineRecord({ id: 'min-2', x: 10, y: 10, depositType: 'silver_lead' }),
      regalianDomainId: domA.id,
      surfaceOwnerMode: 'church' as const,
      surfaceOwnerDomainId: null,
    };
    const mineOtherDomain = {
      ...createDefaultMineRecord({ id: 'min-3', x: 20, y: 20, depositType: 'copper' }),
      regalianDomainId: domB.id,
      surfaceOwnerMode: 'custom_domain' as const,
      surfaceOwnerDomainId: domB.id,
    };

    const cleaned = removeDomainCascade([domA, domB], territories, settlements, domA.id, [
      mineDeletedRefs,
      mineChurchMode,
      mineOtherDomain,
    ]);

    expect(cleaned.domains.map((d) => d.id)).toEqual(['dom-b']);
    expect(cleaned.territories).toHaveLength(0);
    expect(cleaned.settlements[0]!.domainIdOverride).toBeNull();

    const m1 = cleaned.mines.find((m) => m.id === 'min-1')!;
    expect(m1).toMatchObject({
      regalianDomainId: null,
      surfaceOwnerDomainId: null,
      surfaceOwnerMode: 'territorial_lord',
    });

    const m2 = cleaned.mines.find((m) => m.id === 'min-2')!;
    expect(m2.regalianDomainId).toBeNull();
    expect(m2.surfaceOwnerMode).toBe('church');

    const m3 = cleaned.mines.find((m) => m.id === 'min-3')!;
    expect(m3.regalianDomainId).toBe(domB.id);
    expect(m3.surfaceOwnerDomainId).toBe(domB.id);
    expect(m3.surfaceOwnerMode).toBe('custom_domain');
  });
});

describe('government', () => {
  it('matches the Raknar transitional domain example', () => {
    expect(DOMAIN_TYPE_CATALOG.map((d) => d.id)).toEqual([
      'regular',
      'barbarian',
      'transitional',
      'dwarven',
      'elven',
    ]);

    // RR p. 354 Raknar example: 10 6-mi hexes, 375 rural fam/hex (3,750 full serfs, LV 6),
    // Class V settlement of 400 urban families -> 15,000 land + 15,000 service + 7,500 tax + 2,800 urban = 40,300 gp
    const raknarDomain = sanitizeDomainRecord(
      {
        id: 'dom-raknar',
        name: 'Raknar Transitional March',
        domainType: 'transitional',
        classification: 'borderlands',
        transitionalStartedYear: 1010,
      },
      '#c98c42',
    );
    const layers = createEmptyMultiscaleLayers();
    const targets = [];
    for (let q = 0; q < 10; q++) {
      layers.hexes6mi[hexKey({ q, r: 0 })] = revenueHex(q, 0, 375, 6);
      targets.push({ resolution: 6 as const, coord: { q, r: 0 }, part: { kind: 'full' as const } });
    }
    const territories = assignTerritoryPieces([], raknarDomain.id, targets);

    const grid6 = gridConfigForResolution(BASE_GRID, 6);
    const seatPt = hexToImagePoint({ q: 0, r: 0 }, grid6, CALIBRATION);
    const raknarTown: SettlementRecord = {
      id: 'stl-raknar',
      name: 'Raknarhold',
      x: seatPt.x,
      y: seatPt.y,
      settlementType: 'large_village',
      urbanFamilies: 400,
      marketClassOverride: 'V',
      isFortified: true,
      source: 'manual',
      tags: [],
      notes: '',
    };

    const economies = computeDomainEconomies(
      simulationWorld(layers, [raknarDomain], territories, createDefaultDemographicRules(), [raknarTown]),
    );
    const ledger = economies.get(raknarDomain.id)!;
    expect(ledger.ruralFamilies).toBe(3750);
    expect(ledger.transitionalExcessRuralFamilies).toBeCloseTo(2500, 6);
    expect(ledger.transitionalHalfLandRevDiscountGp).toBeCloseTo(7500, 6);
    expect(ledger.ruralLandRevenueGp).toBeCloseTo(15000, 6);
    expect(ledger.ruralServiceRevenueGp).toBeCloseTo(15000, 6);
    expect(ledger.ruralTaxRevenueGp).toBeCloseTo(7500, 6);
    // Urban: 400 × (4 service + 2 tax + 1 trade) = 2,800 gp
    expect(ledger.urbanServiceRevenueGp + ledger.urbanTaxRevenueGp + ledger.tradeRevenueGp).toBeCloseTo(2800, 6);
    expect(ledger.totalRevenueGp).toBeCloseTo(40300, 6);

    // Trade cap verification: a Class III town (1,000 fam -> normal RR p. 352 trade 1.5 gp/fam = 1,500 gp) is capped at 1 gp/fam (1,000 gp)
    const bigTown: SettlementRecord = {
      ...raknarTown,
      id: 'stl-bigtown',
      name: 'Frontier Market',
      urbanFamilies: 1000,
      marketClassOverride: 'III',
    };
    const transEconBig = computeDomainEconomies(
      simulationWorld(layers, [raknarDomain], territories, createDefaultDemographicRules(), [bigTown]),
    ).get(raknarDomain.id)!;
    expect(transEconBig.tradeRevenueGp).toBe(1000);
    expect(transEconBig.includedSettlements[0]!.effectiveTradeRateGp).toBe(1);
    expect(transEconBig.includedSettlements[0]!.transitionalTradeCapped).toBe(true);

    const regularSame = { ...raknarDomain, domainType: 'regular' as const };
    const regEconBig = computeDomainEconomies(
      simulationWorld(layers, [regularSame], territories, createDefaultDemographicRules(), [bigTown]),
    ).get(regularSame.id)!;
    expect(regEconBig.tradeRevenueGp).toBe(1500);
    expect(regEconBig.includedSettlements[0]!.transitionalTradeCapped).toBeUndefined();

    // Ordinary vassal domain under a Transitional overlord does NOT suffer -2 morale penalty (RR p. 354)
    const ordVassal = sanitizeDomainRecord(
      {
        id: 'dom-ord-vas',
        name: 'Civilized Barony',
        domainType: 'regular',
        classification: 'civilized',
        liegeDomainId: raknarDomain.id,
      },
      '#3e78b2',
    );
    const net = computeFeudalRealmNetwork({
      domains: [raknarDomain, ordVassal],
      rulers: [],
      directMetricsByDomainId: new Map(),
    });
    expect(net.byDomainId.get(ordVassal.id)!.hasBarbarianOverlord).toBe(false);
    const ordMorale = evaluateDomainBaseMorale({
      domain: ordVassal,
      ruler: null,
      liegeDomain: raknarDomain,
      hasBarbarianOverlord: net.byDomainId.get(ordVassal.id)!.hasBarbarianOverlord,
      monthlyDomainIncomeGp: 0,
      totalStrongholdValueGp: 30_000,
      minimumStrongholdValueGp: 30_000,
      garrisonRateGp: 2,
      freedomMoraleMod: 0,
    });
    expect(ordMorale.clanholdOverlordMod).toBe(0);
  });

  it('applies seat tables, leadership and elections', () => {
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
        {
          id: 'sen-1',
          name: 'Valerian',
          factionId: 'fac-opt',
          influenceVotes: 7,
          policyObjectives: '',
          notes: '',
        },
        {
          id: 'sen-2',
          name: 'Tiberius',
          factionId: 'fac-opt',
          influenceVotes: 4,
          policyObjectives: '',
          notes: '',
        },
        {
          id: 'sen-3',
          name: 'Cassius',
          factionId: 'fac-pop',
          influenceVotes: 5,
          policyObjectives: '',
          notes: '',
        },
      ],
    };
    const summaryMaj = evaluateSenateSummary(senateCfg, 10000, 9);
    expect(summaryMaj.leadingSenatorVotes).toBe(16);
    expect(summaryMaj.independentMinorSeats).toBe(4);
    expect(summaryMaj.rulingFactionId).toBe('fac-opt'); // 11 / 20 > 50%
    expect(summaryMaj.leadingFactionId).toBeNull();
    expect(summaryMaj.benefitsActive).toBe(true);

    // Lower Optimates to 9/20 -> Leading Faction (plurality), no Ruling Faction
    const summaryPlur = evaluateSenateSummary(
      {
        ...senateCfg,
        leadingSenators: [
          {
            id: 'sen-1',
            name: 'Valerian',
            factionId: 'fac-opt',
            influenceVotes: 5,
            policyObjectives: '',
            notes: '',
          },
          {
            id: 'sen-2',
            name: 'Tiberius',
            factionId: 'fac-opt',
            influenceVotes: 4,
            policyObjectives: '',
            notes: '',
          },
          {
            id: 'sen-3',
            name: 'Cassius',
            factionId: 'fac-pop',
            influenceVotes: 5,
            policyObjectives: '',
            notes: '',
          },
        ],
      },
      10000,
      9,
    );
    expect(summaryPlur.rulingFactionId).toBeNull();
    expect(summaryPlur.leadingFactionId).toBe('fac-opt');

    // Realm propagation: Sovereign Republic -> Non-Henchman Vassal & Distant Non-Henchman Vassal
    const consul = createDefaultRulerRecord('rlr-consul', 'Consul Marcus');
    consul.charisma = 10; // CHA 0 so loyalty math is pure
    consul.level = 10;

    const republic = sanitizeDomainRecord(
      {
        id: 'dom-rep',
        name: 'Republic of Arrat',
        classification: 'civilized',
        rulerId: consul.id,
        senate: senateCfg,
      },
      '#3e78b2',
    );
    const localVassal = sanitizeDomainRecord(
      {
        id: 'dom-vas-local',
        name: 'Local Province',
        classification: 'civilized',
        liegeDomainId: republic.id,
        vassalageRelationship: 'non_henchman',
      },
      '#4e9a63',
    );
    const distantVassal = sanitizeDomainRecord(
      {
        id: 'dom-vas-dist',
        name: 'Frontier Province',
        classification: 'civilized',
        liegeDomainId: republic.id,
        vassalageRelationship: 'distant_non_henchman',
      },
      '#c94c4c',
    );

    const activeNet = computeFeudalRealmNetwork({
      domains: [republic, localVassal, distantVassal],
      rulers: [consul],
      directMetricsByDomainId: new Map(),
    });
    const repNode = activeNet.byDomainId.get(republic.id)!;
    const localNode = activeNet.byDomainId.get(localVassal.id)!;
    const distNode = activeNet.byDomainId.get(distantVassal.id)!;

    expect(repNode.senatorialBenefitsActive).toBe(true);
    expect(localNode.senatorialHostDomainId).toBe(republic.id);
    expect(localNode.senatorialBenefitsActive).toBe(true);
    // C1028 default (-1 non-henchman, -2 distance) + flat +2 active Senate bonus:
    // local = -1 + 2 = +1; distant = (-1 + -2) + 2 = -1
    expect(localNode.vassalLoyalty!.baseRelationshipMod).toBe(-1);
    expect(localNode.vassalLoyalty!.senateLoyaltyMod).toBe(2);
    expect(localNode.vassalLoyalty!.effectiveLoyalty).toBe(1);
    expect(distNode.vassalLoyalty!.baseRelationshipMod).toBe(-3);
    expect(distNode.vassalLoyalty!.senateLoyaltyMod).toBe(2);
    expect(distNode.vassalLoyalty!.effectiveLoyalty).toBe(-1);

    // Explicit ACKS II RAW (-2 non-henchman, -2 distance) + flat +2 Senate -> 0 / -2
    const rawNet = computeFeudalRealmNetwork({
      domains: [republic, localVassal, distantVassal],
      rulers: [consul],
      directMetricsByDomainId: new Map(),
      politicsRules: {
        ...createDefaultPoliticsRules(),
        nonHenchmanBaseLoyalty: -2,
        distantVassalLoyaltyPenalty: -2,
      },
    });
    expect(rawNet.byDomainId.get(localVassal.id)!.vassalLoyalty!.effectiveLoyalty).toBe(0);
    expect(rawNet.byDomainId.get(distantVassal.id)!.vassalLoyalty!.effectiveLoyalty).toBe(-2);

    // Explicit 0 non-henchman + -1 distance penalty + flat +2 Senate -> +2 / +1
    const lenientNet = computeFeudalRealmNetwork({
      domains: [republic, localVassal, distantVassal],
      rulers: [consul],
      directMetricsByDomainId: new Map(),
      politicsRules: {
        ...createDefaultPoliticsRules(),
        nonHenchmanBaseLoyalty: 0,
        distantVassalLoyaltyPenalty: -1,
      },
    });
    expect(lenientNet.byDomainId.get(localVassal.id)!.vassalLoyalty!.effectiveLoyalty).toBe(2);
    expect(lenientNet.byDomainId.get(distantVassal.id)!.vassalLoyalty!.effectiveLoyalty).toBe(1);

    // RR p. 355: Permanent +1 Base Domain Morale on every domain in the realm
    const vassalMoraleActive = evaluateDomainBaseMorale({
      domain: localVassal,
      ruler: null,
      liegeDomain: republic,
      inActiveSenatorialRealm: localNode.senatorialBenefitsActive,
      monthlyDomainIncomeGp: 0,
      totalStrongholdValueGp: 30_000,
      minimumStrongholdValueGp: 30_000,
      garrisonRateGp: 2,
      freedomMoraleMod: 0,
    });
    expect(vassalMoraleActive.senateMoraleMod).toBe(1);
    expect(vassalMoraleActive.totalBaseMorale).toBe(1);

    // RR p. 358: In Dispute suspends ALL benefits (+0 morale, +0 Senate loyalty -> reverts to -1 / -3)
    const disputedRepublic = { ...republic, senate: { ...senateCfg, inDispute: true } };
    const disputedNet = computeFeudalRealmNetwork({
      domains: [disputedRepublic, localVassal, distantVassal],
      rulers: [consul],
      directMetricsByDomainId: new Map(),
    });
    expect(disputedNet.byDomainId.get(republic.id)!.senatorialBenefitsActive).toBe(false);
    expect(disputedNet.byDomainId.get(localVassal.id)!.senatorialBenefitsActive).toBe(false);
    expect(disputedNet.byDomainId.get(localVassal.id)!.vassalLoyalty!.senateLoyaltyMod).toBe(0);
    expect(disputedNet.byDomainId.get(localVassal.id)!.vassalLoyalty!.effectiveLoyalty).toBe(-1);
    expect(disputedNet.byDomainId.get(distantVassal.id)!.vassalLoyalty!.effectiveLoyalty).toBe(-3);

    const vassalMoraleDisputed = evaluateDomainBaseMorale({
      domain: localVassal,
      ruler: null,
      liegeDomain: disputedRepublic,
      inActiveSenatorialRealm: disputedNet.byDomainId.get(localVassal.id)!.senatorialBenefitsActive,
      monthlyDomainIncomeGp: 0,
      totalStrongholdValueGp: 30_000,
      minimumStrongholdValueGp: 30_000,
      garrisonRateGp: 2,
      freedomMoraleMod: 0,
    });
    expect(vassalMoraleDisputed.senateMoraleMod).toBe(0);
    expect(vassalMoraleDisputed.totalBaseMorale).toBe(0);
  });

  it('Senate evaluation exposes ties explicitly and withholds leadership when votes exceed totalSeats', () => {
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
    expect(tied).toMatchObject({ seatAllocationInvalid: false, rulingFactionId: null, leadingFactionId: null });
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
    expect(overAllocated).toMatchObject({
      seatAllocationInvalid: true,
      rulingFactionId: null,
      leadingFactionId: null,
    });
    expect(overAllocated.tiedLeadingFactionIds).toEqual([]);
    expect(overAllocated.factionTallies.every((f) => !f.isRulingFaction)).toBe(true);
    expect(overAllocated.warnings.some((w) => w.includes('exceed total senate seats'))).toBe(true);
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
    layers.hexes6mi['1,0'] = revenueHex(1, 0, 100, 6); // 100 fam -> RR benchmark 285 gp
    let territories = assignTerritoryPieces([], domLiegeA.id, [cell(6, 0)]);
    territories = assignTerritoryPieces(territories, domVassal.id, [cell(6, 1)]);

    // Negotiated tribute stays fixed at 500 gp even when underlying population doubles to 200 fam (RR 435 gp)
    const rulesOff = createDefaultPoliticsRules();
    const econ100 = computeDomainEconomies({
      ...simulationWorld(layers, [domLiegeA, domLiegeB, domVassal], territories, createDefaultDemographicRules()),
      politicsRules: rulesOff,
    });
    const v100 = econ100.get(domVassal.id)!;
    expect(v100.autoTributePaidGp).toBe(500);
    expect(v100.rrBenchmarkTributeGp).toBe(285);
    expect(v100.tributeDeltaFromBenchmarkGp).toBe(215);
    expect(v100.tributeDeviationWarning).toContain('above the RR p. 344 estimate');
    expect(econ100.get(domLiegeA.id)!.autoTributeReceivedGp).toBe(500);

    layers.hexes6mi['1,0'] = revenueHex(1, 0, 200, 6); // RR benchmark jumps to 430 gp (18 * 200^0.6 = 432.4)
    const econ200 = computeDomainEconomies({
      ...simulationWorld(layers, [domLiegeA, domLiegeB, domVassal], territories, createDefaultDemographicRules()),
      politicsRules: rulesOff,
    });
    const v200 = econ200.get(domVassal.id)!;
    expect(v200.autoTributePaidGp).toBe(500); // fixed negotiated tribute did NOT drift
    expect(v200.rrBenchmarkTributeGp).toBe(430);
    expect(v200.tributeDeltaFromBenchmarkGp).toBe(70);
    expect(v200.tributeDeviationWarning).toBeNull(); // +16.3% < 25% threshold

    // Deviation assessment & opt-in loyalty modifier (-2..+2 stepped by 1x / 2x threshold)
    const rulesOn = {
      ...rulesOff,
      enableTributeDeviationLoyaltyMod: true,
      tributeDeviationThresholdPct: 25,
    };
    expect(
      computeTributeDeviationAssessment({
        tributeMode: 'custom_gp',
        tributePaidToLiegeGp: 500,
        rrBenchmarkTributeGp: 285,
        politicsRules: rulesOff,
      }).loyaltyMod,
    ).toBe(0);
    expect(
      computeTributeDeviationAssessment({
        tributeMode: 'custom_gp',
        tributePaidToLiegeGp: 500,
        rrBenchmarkTributeGp: 285,
        politicsRules: rulesOn,
      }).loyaltyMod,
    ).toBe(-2); // +75% >= 50% (2×25%)
    expect(
      computeTributeDeviationAssessment({
        tributeMode: 'custom_gp',
        tributePaidToLiegeGp: 370,
        rrBenchmarkTributeGp: 285,
        politicsRules: rulesOn,
      }).loyaltyMod,
    ).toBe(-1); // +29.8% >= 25%
    expect(
      computeTributeDeviationAssessment({
        tributeMode: 'exempt',
        tributePaidToLiegeGp: 0,
        rrBenchmarkTributeGp: 285,
        politicsRules: rulesOn,
      }).loyaltyMod,
    ).toBe(2); // -100% >= 50%
    expect(
      computeTributeDeviationAssessment({
        tributeMode: 'custom_gp',
        tributePaidToLiegeGp: 100,
        rrBenchmarkTributeGp: 0,
        politicsRules: rulesOn,
      }).loyaltyMod,
    ).toBe(-1);

    const loyOff = evaluateVassalLoyalty({
      vassalDomain: domVassal,
      liegeDomain: domLiegeA,
      vassalRuler: null,
      liegeRuler: null,
      tributeMode: 'custom_gp',
      tributePaidToLiegeGp: 500,
      rrBenchmarkTributeGp: 285,
      politicsRules: rulesOff,
    });
    expect(loyOff.tributeDeviationMod).toBe(0);
    expect(loyOff.effectiveLoyalty).toBe(0);

    const loyOn = evaluateVassalLoyalty({
      vassalDomain: domVassal,
      liegeDomain: domLiegeA,
      vassalRuler: null,
      liegeRuler: null,
      tributeMode: 'custom_gp',
      tributePaidToLiegeGp: 500,
      rrBenchmarkTributeGp: 285,
      politicsRules: rulesOn,
    });
    expect(loyOn.tributeDeviationMod).toBe(-2);
    expect(loyOn.effectiveLoyalty).toBe(-2);
    expect(loyOn.formulaSummary).toContain('Tribute -2');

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

    // Bulk locking snapshots only formula-driven vassals in scope and leaves fixed/exempt untouched
    const domFormula = sanitizeDomainRecord(
      {
        id: 'dom-f',
        name: 'Formula Barony',
        liegeDomainId: domLiegeA.id,
        tributeNeedsRenegotiation: true,
      },
      '#5b8fd9',
    );
    const domExempt = sanitizeDomainRecord(
      {
        id: 'dom-ex',
        name: 'Exempt March',
        liegeDomainId: domLiegeA.id,
        tributeMode: 'exempt',
      },
      '#888888',
    );
    const domOtherVassal = sanitizeDomainRecord(
      { id: 'dom-other-v', name: 'Southern Barony', liegeDomainId: domLiegeB.id },
      '#aa66cc',
    );
    const bulkDomains = [domLiegeA, domLiegeB, domVassal, domFormula, domExempt, domOtherVassal];
    const bulkNet = computeFeudalRealmNetwork({
      domains: bulkDomains,
      rulers: [],
      directMetricsByDomainId: new Map([
        [domFormula.id, { directFamilies: 100, directSixMileHexes: 1, directGrossRevenueGp: 1000, directNetIncomeBeforeTributeGp: 500 }],
        [domOtherVassal.id, { directFamilies: 200, directSixMileHexes: 1, directGrossRevenueGp: 2000, directNetIncomeBeforeTributeGp: 1000 }],
      ]),
    });
    const realmLocked = lockFormulaVassalTributes({
      domains: bulkDomains,
      realmNetwork: bulkNet,
      targetDomainIds: bulkNet.byDomainId.get(domLiegeA.id)!.allSubordinateDomainIds,
    });
    expect(realmLocked.lockedCount).toBe(1);
    expect(realmLocked.domains.find((d) => d.id === domFormula.id)).toMatchObject({
      tributeMode: 'custom_gp',
      customTributeGp: 285,
    });
    expect(realmLocked.domains.find((d) => d.id === domFormula.id)?.tributeNeedsRenegotiation).toBeUndefined();
    expect(realmLocked.domains.find((d) => d.id === domVassal.id)?.customTributeGp).toBe(500);
    expect(realmLocked.domains.find((d) => d.id === domExempt.id)?.tributeMode).toBe('exempt');
    expect(realmLocked.domains.find((d) => d.id === domOtherVassal.id)?.tributeMode).toBeUndefined();

    const allLocked = lockFormulaVassalTributes({
      domains: realmLocked.domains,
      realmNetwork: bulkNet,
    });
    expect(allLocked.lockedCount).toBe(1);
    expect(allLocked.domains.find((d) => d.id === domOtherVassal.id)).toMatchObject({
      tributeMode: 'custom_gp',
      customTributeGp: 430,
    });
  });
});
