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
  evaluateVassalLoyalty,
  getCharismaModifier,
  getRulerMaxHenchmanVassals,
  getRulerMonthlyXpThreshold,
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
    expect(defaultRules.enableElvenUnderHumanLoyaltyPenalty).toBe(false);

    // Default OFF: Base -2 + CHA +1 + Blood +1 + Office +1 = +1 (NO racial penalty!)
    const defaultLoyalty = evaluateVassalLoyalty({
      vassalDomain: elvenFastness,
      liegeDomain: humanKingdom,
      vassalRuler: elfLord,
      liegeRuler: humanKing,
      politicsRules: defaultRules,
    });
    expect(defaultLoyalty.elvenUnderHumanApplicable).toBe(true);
    expect(defaultLoyalty.elvenUnderHumanMod).toBe(0);
    expect(defaultLoyalty.effectiveLoyalty).toBe(1);

    // Opt-in ON (-2): Base -2 + CHA +1 + Blood +1 + Office +1 - 2 = -1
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
    expect(optInLoyalty.effectiveLoyalty).toBe(-1);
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
    expect(domains[1].color).toBe('#3e78b2');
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
});
