import { describe, expect, it } from 'vitest';
import { createEmptyMultiscaleLayers, hexKey, type HexRecord } from '../src/campaign/hexData';
import type { SettlementRecord } from '../src/campaign/worldEntities';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  hexToImagePoint,
} from '../src/geometry/hexGrid';
import { gridConfigForResolution } from '../src/geometry/multiscale';
import {
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  getEffectiveDomainType,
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
  projectPoliticalMapGeometries,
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

const BASE_GRID = { ...ARRAT_DEFAULT_HEX_GRID, hexMiles: 6 as const };
const CALIBRATION = { ...ARRAT_DEFAULT_CALIBRATION };

function makeHex(q: number, r: number, families: number, lv = 6): HexRecord {
  const demo = createDefaultHexDemographics(families);
  demo.whole = {
    ...createDefaultRuralProfile(families),
    ruralFamilies: families,
    secularSerfdom: {
      full_serf: families,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    },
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

describe('Stage 7: ACKS II Rulers, Titles, Vassalage, Domain Types & Political Map Modes', () => {
  it('computes exact RR Charisma modifiers, max henchman vassals, XP thresholds, and Personal Authority table', () => {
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
      proficiencies: {
        ...createDefaultRulerProficiencies(),
        leadership: true,
      },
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

  it('matches RR p. 344 Tribute by Realm Families (18 × F^0.6) and RR p. 347 Tribute Inefficiency brackets', () => {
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

  it('keeps Elven-under-Human vassal loyalty penalty OFF by default and applies it only when explicitly enabled', () => {
    const humanKing = {
      ...createDefaultRulerRecord('rlr-king', 'King Aldric'),
      race: 'human' as const,
      charisma: 13, // +1
      proficiencies: { ...createDefaultRulerProficiencies(), bloodOfAncientKings: true }, // +1
    };
    const elfLord = {
      ...createDefaultRulerRecord('rlr-elf', 'Rí Aelar'),
      race: 'elf' as const,
      charisma: 16,
    };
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
    expect(defaultRules.nonHenchmanBaseLoyalty).toBe(-1);
    expect(defaultRules.distantVassalLoyaltyPenalty).toBe(-2);
    expect(defaultRules.enableElvenUnderHumanLoyaltyPenalty).toBe(false);

    // Default C1028 (-1 non-henchman, Elven penalty OFF): Base -1 + CHA +1 + Blood +1 + Office +1 = +2
    const defaultLoyalty = evaluateVassalLoyalty({
      vassalDomain: elvenFastness,
      liegeDomain: humanKingdom,
      vassalRuler: elfLord,
      liegeRuler: humanKing,
      politicsRules: defaultRules,
    });
    expect(defaultLoyalty.baseRelationshipMod).toBe(-1);
    expect(defaultLoyalty.elvenUnderHumanApplicable).toBe(true);
    expect(defaultLoyalty.elvenUnderHumanMod).toBe(0);
    expect(defaultLoyalty.effectiveLoyalty).toBe(2);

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

  it('evaluates Barbarian Clanhold warnings, Clanhold-over-ordinary -2 morale, Dwarven sync, and Base Morale breakdown', () => {
    const dwarfDom = sanitizeDomainRecord(
      { id: 'dom-dw', name: 'Karak Dûm', isDwarvenDomain: true },
      '#b8823c',
    );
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
    expect(morale.rulerCharismaMod).toBe(1);
    expect(morale.personalAuthorityMod).toBe(0);
    expect(morale.leadershipMod).toBe(1);
    expect(morale.strongholdMod).toBe(-1);
    expect(morale.clanholdOverlordMod).toBe(-2);
    expect(morale.freedomMoraleMod).toBe(1);
    expect(morale.totalBaseMorale).toBe(0);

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

  it('flows multi-tier feudal tribute bottom-up in computeDomainEconomies, preserves estates on allegiance change, supports personal unions & political map modes, and prevents cycles', () => {
    const rKing = { ...createDefaultRulerRecord('rlr-k', 'King Roland'), level: 10, charisma: 16, color: '#d49a3a' };
    const rDuke = { ...createDefaultRulerRecord('rlr-d', 'Duke Cassian'), level: 8, charisma: 13, color: '#8c5eb8' };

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
    layers.hexes6mi[hexKey({ q: 0, r: 0 })] = makeHex(0, 0, 500, 6);
    layers.hexes6mi[hexKey({ q: 1, r: 0 })] = makeHex(1, 0, 400, 6);
    layers.hexes6mi[hexKey({ q: 2, r: 0 })] = makeHex(2, 0, 100, 6);
    layers.hexes6mi[hexKey({ q: 3, r: 0 })] = makeHex(3, 0, 200, 6);

    let territories = assignTerritoryPieces([], domKing.id, [
      { resolution: 6, coord: { q: 0, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domDuke.id, [
      { resolution: 6, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domBaron.id, [
      { resolution: 6, coord: { q: 2, r: 0 }, part: { kind: 'full' } },
    ]);
    territories = assignTerritoryPieces(territories, domMarche.id, [
      { resolution: 6, coord: { q: 3, r: 0 }, part: { kind: 'full' } },
    ]);

    const domains = [domKing, domDuke, domBaron, domMarche];
    const rulers = [rKing, rDuke];
    const ledgers = computeDomainEconomies({
      domains,
      territories,
      settlements: [] as SettlementRecord[],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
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
    const switchedDomains = domains.map((d) =>
      d.id === domBaron.id ? { ...d, liegeDomainId: domKing.id } : d,
    );
    const ledgersAfterSwitch = computeDomainEconomies({
      domains: switchedDomains,
      territories,
      settlements: [],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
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

  it('matches RR p. 344 Tribute by Realm Families table and propagates Barbarian Clanhold overlord morale to sub-vassals', () => {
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

  it('implements RR p. 354 Transitional / Semi-Barbarian domains (Raknar exact worked example, 1 gp/fam trade cap, and no -2 penalty on ordinary vassals)', () => {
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
      layers.hexes6mi[hexKey({ q, r: 0 })] = makeHex(q, 0, 375, 6);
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

    const economies = computeDomainEconomies({
      domains: [raknarDomain],
      territories,
      settlements: [raknarTown],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    });
    const ledger = economies.get(raknarDomain.id)!;
    expect(ledger.ruralFamilies).toBe(3750);
    expect(ledger.transitionalExcessRuralFamilies).toBeCloseTo(2500, 6);
    expect(ledger.transitionalHalfLandRevDiscountGp).toBeCloseTo(7500, 6);
    expect(ledger.ruralLandRevenueGp).toBeCloseTo(15000, 6);
    expect(ledger.ruralServiceRevenueGp).toBeCloseTo(15000, 6);
    expect(ledger.ruralTaxRevenueGp).toBeCloseTo(7500, 6);
    // Urban: 400 × (4 service + 2 tax + 1 trade) = 2,800 gp
    expect(ledger.urbanServiceRevenueGp + ledger.urbanTaxRevenueGp + ledger.tradeRevenueGp).toBeCloseTo(
      2800,
      6,
    );
    expect(ledger.totalRevenueGp).toBeCloseTo(40300, 6);

    // Trade cap verification: a Class III town (1,000 fam -> normal RR p. 352 trade 1.5 gp/fam = 1,500 gp) is capped at 1 gp/fam (1,000 gp)
    const bigTown: SettlementRecord = {
      ...raknarTown,
      id: 'stl-bigtown',
      name: 'Frontier Market',
      urbanFamilies: 1000,
      marketClassOverride: 'III',
    };
    const transEconBig = computeDomainEconomies({
      domains: [raknarDomain],
      territories,
      settlements: [bigTown],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    }).get(raknarDomain.id)!;
    expect(transEconBig.tradeRevenueGp).toBe(1000);
    expect(transEconBig.includedSettlements[0]!.effectiveTradeRateGp).toBe(1);
    expect(transEconBig.includedSettlements[0]!.transitionalTradeCapped).toBe(true);

    const regularSame = { ...raknarDomain, domainType: 'regular' as const };
    const regEconBig = computeDomainEconomies({
      domains: [regularSame],
      territories,
      settlements: [bigTown],
      features: [],
      hexLayers: layers,
      baseConfig: BASE_GRID,
      calibration: CALIBRATION,
      demographicRules: createDefaultDemographicRules(),
    }).get(regularSame.id)!;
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

  it('implements ACKS II RR pp. 355–358 Senatorial Republics (seat tables, faction majority, +1 morale, 0 non-henchman loyalty, and In Dispute suspension)', () => {
    // RR p. 356 Size of the Senate & Characteristics (Auran Empire example: 600 seats, L14 ruler -> min L7)
    expect(getRecommendedSenateBounds(3000)).toMatchObject({ minSeats: 4, maxSeats: 15 });
    expect(getRecommendedSenateBounds(25000)).toMatchObject({ minSeats: 4, maxSeats: 50 });
    expect(getRecommendedSenateBounds(100000)).toMatchObject({ minSeats: 16, maxSeats: 225 });
    expect(getRecommendedSenateBounds(500000)).toMatchObject({ minSeats: 51, maxSeats: 1500 });
    expect(getRecommendedSenateBounds(2000000)).toMatchObject({ minSeats: 225, maxSeats: 6000 });

    const auranChar = getSenateCharacteristics(600, 14);
    expect(auranChar.minSenatorLevel).toBe(7);
    expect(auranChar.leadingSenatorsDice).toBe('3d6+2');
    expect(auranChar.influenceVotesDice).toBe('2d10×5');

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
        { id: 'sen-1', name: 'Valerian', factionId: 'fac-opt', influenceVotes: 7, policyObjectives: '', notes: '' },
        { id: 'sen-2', name: 'Tiberius', factionId: 'fac-opt', influenceVotes: 4, policyObjectives: '', notes: '' },
        { id: 'sen-3', name: 'Cassius', factionId: 'fac-pop', influenceVotes: 5, policyObjectives: '', notes: '' },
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
          { id: 'sen-1', name: 'Valerian', factionId: 'fac-opt', influenceVotes: 5, policyObjectives: '', notes: '' },
          { id: 'sen-2', name: 'Tiberius', factionId: 'fac-opt', influenceVotes: 4, policyObjectives: '', notes: '' },
          { id: 'sen-3', name: 'Cassius', factionId: 'fac-pop', influenceVotes: 5, policyObjectives: '', notes: '' },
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
    const disputedRepublic = {
      ...republic,
      senate: { ...senateCfg, inDispute: true },
    };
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
});
