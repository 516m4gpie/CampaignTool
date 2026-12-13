import { describe, expect, it } from 'vitest';
import {
  addTagsToHex,
  createHistoryState,
  getOrDefaultHexRecord,
  hexKey,
  isHexDomainsEnabled,
  parseTagInput,
  pushHistoryState,
  redoHistoryState,
  removeTagFromHex,
  setHexCivilizedStatus,
  summarizeHexSelection,
  undoHistoryState,
  updateHexRecords,
  type HexRecord,
} from '../src/campaign/hexData';
import {
  CAMPAIGN_SCHEMA_VERSION,
  CAMPAIGN_STORAGE_KEY,
  LEGACY_STAGE2_STORAGE_KEY,
  buildCampaignDownloadFilename,
  createInitialCampaignDocument,
  loadCampaignFromStorage,
  parseAndMigrateCampaignDocument,
  saveCampaignToStorage,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';

describe('Stage 3 hex data model, civilization rules, and bulk editing', () => {
  it('enforces civilized default farmland + domains enabled while allowing terrain overrides', () => {
    let hexes: Record<string, HexRecord> = {};
    const coord = { q: 12, r: 7 };

    // Unedited hex: non-civilized, domains disabled by default, terrain unset
    const initial = getOrDefaultHexRecord(hexes, coord);
    expect(initial.civilized).toBe(false);
    expect(isHexDomainsEnabled(initial)).toBe(false);
    expect(initial.terrain).toBeNull();

    // Declaring civilized defaults terrain to farmland and enables domains
    hexes = updateHexRecords(hexes, [coord], (rec) => setHexCivilizedStatus(rec, true));
    const civilized = getOrDefaultHexRecord(hexes, coord);
    expect(civilized.civilized).toBe(true);
    expect(civilized.terrain).toBe('farmland');
    expect(isHexDomainsEnabled(civilized)).toBe(true);

    // GM can freely change a civilized hex's terrain (e.g., to forest)
    hexes = updateHexRecords(hexes, [coord], (rec) => ({ ...rec, terrain: 'forest' }));
    const civilizedForest = getOrDefaultHexRecord(hexes, coord);
    expect(civilizedForest.civilized).toBe(true);
    expect(civilizedForest.terrain).toBe('forest');

    // Re-declaring civilized preserves explicit non-null terrain unless forceFarmland is passed
    hexes = updateHexRecords(hexes, [coord], (rec) => setHexCivilizedStatus(rec, true));
    expect(getOrDefaultHexRecord(hexes, coord).terrain).toBe('forest');
  });

  it('keeps domains disabled on non-civilized hexes by default but supports explicit opt-in (e.g. orc/beastmen domains)', () => {
    let hexes: Record<string, HexRecord> = {};
    const orcHex = { q: 30, r: 4 };

    // Wild forest hex with no domain override
    hexes = updateHexRecords(hexes, [orcHex], (rec) => ({ ...rec, terrain: 'dense_forest' }));
    expect(isHexDomainsEnabled(getOrDefaultHexRecord(hexes, orcHex))).toBe(false);

    // Explicitly enable domains on non-civilized hex (orc domain)
    hexes = updateHexRecords(hexes, [orcHex], (rec) => ({
      ...rec,
      domainsEnabledOverride: true,
      tags: ['orc-domain'],
    }));
    const updated = getOrDefaultHexRecord(hexes, orcHex);
    expect(updated.civilized).toBe(false);
    expect(updated.domainsEnabledOverride).toBe(true);
    expect(isHexDomainsEnabled(updated)).toBe(true);
    expect(updated.terrain).toBe('dense_forest');
  });

  it('supports bulk updates, case-insensitive tag deduplication, sparse pruning, and selection summary', () => {
    const coords = [
      { q: 10, r: 5 },
      { q: 11, r: 5 },
      { q: 12, r: 5 },
    ];
    let hexes: Record<string, HexRecord> = {};

    // Bulk declare first two civilized, third remains uncivilized with orc domain override
    hexes = updateHexRecords(hexes, coords.slice(0, 2), (rec) =>
      setHexCivilizedStatus(rec, true),
    );
    hexes = updateHexRecords(hexes, [coords[2]!], (rec) => ({
      ...rec,
      terrain: 'hills',
      domainsEnabledOverride: true,
    }));

    // Bulk add tags with duplicates/casing variations
    const parsed = parseTagInput(' borderland ,  Borderland, imperial-road ');
    expect(parsed).toEqual(['borderland', 'imperial-road']);
    hexes = updateHexRecords(hexes, coords, (rec) => addTagsToHex(rec, parsed));

    const summary = summarizeHexSelection(hexes, coords);
    expect(summary.count).toBe(3);
    expect(summary.civilizedCount).toBe(2);
    expect(summary.uncivilizedCount).toBe(1);
    expect(summary.domainsEnabledCount).toBe(3);
    expect(summary.uncivilizedDomainsCount).toBe(1);
    expect(summary.commonTerrain).toBe('mixed');
    expect(summary.allTags).toEqual(['borderland', 'imperial-road']);

    // Removing tag and clearing all fields prunes empty records automatically
    hexes = updateHexRecords(hexes, [coords[0]!], (rec) => ({
      ...removeTagFromHex(removeTagFromHex(rec, 'BORDERLAND'), 'imperial-road'),
      civilized: false,
      terrain: null,
      notes: '',
      name: '',
      domainsEnabledOverride: null,
    }));
    expect(hexes[hexKey(coords[0]!)]).toBeUndefined();
    expect(Object.keys(hexes)).toHaveLength(2);
  });

  it('supports bounded undo/redo history for hex edits', () => {
    let history = createHistoryState<Record<string, HexRecord>>({});
    const step1 = updateHexRecords(history.present, [{ q: 1, r: 1 }], (r) =>
      setHexCivilizedStatus(r, true),
    );
    history = pushHistoryState(history, step1, 2);

    const step2 = updateHexRecords(history.present, [{ q: 1, r: 1 }], (r) => ({
      ...r,
      terrain: 'hills',
    }));
    history = pushHistoryState(history, step2, 2);

    expect(history.present['1,1']!.terrain).toBe('hills');
    history = undoHistoryState(history);
    expect(history.present['1,1']!.terrain).toBe('farmland');
    history = undoHistoryState(history);
    expect(history.present['1,1']).toBeUndefined();
    history = redoHistoryState(history);
    expect(history.present['1,1']!.terrain).toBe('farmland');
  });
});

describe('Stage 3–4 versioned campaign persistence and migrations (Stage 2 -> v1 -> v2)', () => {
  it('round-trips v2 multiscale campaign JSON with sorted hex keys, river/maritime flags, and 3-mi/1-mi overrides', () => {
    const doc = createInitialCampaignDocument({
      campaignName: 'Arrat Succession',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
    });
    doc.hexes6mi = updateHexRecords(
      doc.hexes6mi,
      [
        { q: 25, r: 10 },
        { q: 5, r: 2 },
      ],
      (rec) => ({
        ...setHexCivilizedStatus(rec, true),
        hasRiver: true,
        hasMaritimeAccess: rec.q === 5,
        tags: ['imperial-heartland'],
        notes: 'Fertile valley.',
      }),
    );
    doc.hexes1mi = updateHexRecords(doc.hexes1mi, [{ q: 12, r: 8 }], (rec) => ({
      ...rec,
      name: 'Silver Quarry Estate',
      civilized: true,
      terrain: 'hills',
      hasRiver: true,
    }));

    const json = serializeCampaignDocument(doc);
    const parsed = parseAndMigrateCampaignDocument(json);

    expect(parsed.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(parsed.campaignName).toBe('Arrat Succession');
    expect(parsed.mapReference).toEqual({
      fileName: 'hexless map.webp',
      width: 5800,
      height: 6200,
    });
    expect(Object.keys(parsed.hexes6mi)).toEqual(['5,2', '25,10']);
    expect(parsed.hexes6mi['25,10']!.terrain).toBe('farmland');
    expect(parsed.hexes6mi['25,10']!.hasRiver).toBe(true);
    expect(parsed.hexes6mi['25,10']!.hasMaritimeAccess).toBe(false);
    expect(parsed.hexes6mi['5,2']!.hasMaritimeAccess).toBe(true);
    expect(parsed.hexes1mi['12,8']!.name).toBe('Silver Quarry Estate');
    expect(parsed.hexes1mi['12,8']!.terrain).toBe('hills');
    expect(buildCampaignDownloadFilename('Arrat Succession')).toBe(
      'arrat-succession.c1028.json',
    );
  });

  it('migrates schemaVersion 1 campaign JSON cleanly into schemaVersion 3 without losing data', () => {
    const legacyV1Json = JSON.stringify({
      schemaVersion: 1,
      app: 'C1028',
      campaignName: 'Legacy V1 Campaign',
      updatedAt: '2026-11-27T15:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {
        '10,4': {
          id: '10,4',
          q: 10,
          r: 4,
          name: 'Old County',
          civilized: true,
          domainsEnabledOverride: null,
          terrain: 'farmland',
          tags: ['heartland'],
          notes: 'Preserved across upgrade.',
        },
      },
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV1Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.hexes6mi['10,4']!.name).toBe('Old County');
    expect(migrated.hexes6mi['10,4']!.hasRiver).toBe(false);
    expect(migrated.hexes6mi['10,4']!.hasMaritimeAccess).toBe(false);
    expect(migrated.hexes3mi).toEqual({});
    expect(migrated.hexes1mi).toEqual({});
    expect(migrated.settlements).toEqual([]);
    expect(migrated.features).toEqual([]);
    expect(migrated.customFeatureTemplates).toEqual([]);
  });

  it('migrates schemaVersion 2 and round-trips schemaVersion 3 settlements, features, and custom templates', () => {
    const legacyV2Json = JSON.stringify({
      schemaVersion: 2,
      app: 'C1028',
      campaignName: 'Legacy V2 Campaign',
      updatedAt: '2026-11-27T16:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {},
      hexes3mi: {
        '2,1': {
          id: '2,1',
          q: 2,
          r: 1,
          name: 'River Bend',
          civilized: true,
          domainsEnabledOverride: null,
          terrain: 'farmland',
          hasRiver: true,
          hasMaritimeAccess: false,
          tags: [],
          notes: '',
        },
      },
      hexes1mi: {},
    });

    const migratedV2 = parseAndMigrateCampaignDocument(legacyV2Json);
    expect(migratedV2.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migratedV2.hexes3mi['2,1']!.hasRiver).toBe(true);
    expect(migratedV2.settlements).toEqual([]);
    expect(migratedV2.domains).toEqual([]);
    expect(migratedV2.domainTerritories).toEqual([]);

    // Populate v3 settlements, features, and custom templates and round-trip
    migratedV2.settlements = [
      {
        id: 'stl-sp',
        name: 'Sloven Pass',
        x: 1315,
        y: 2265,
        settlementType: 'city',
        urbanFamilies: 2600,
        marketClassOverride: 'II',
        isFortified: true,
        source: 'recognized',
        tags: ['imperial-pass'],
        notes: 'Market Class II override.',
      },
    ];
    migratedV2.customFeatureTemplates = [
      { id: 'tpl-abbey', name: 'Abbey', color: '#e6c229', summary: 'Monastic holding' },
    ];
    migratedV2.features = [
      {
        id: 'ftr-ore',
        name: 'Blackpeak Iron Vein',
        category: 'valuable',
        subtypeId: 'valuable:ore',
        subtypeLabel: 'Ore / Mineral Vein',
        x: 1820,
        y: 2350,
        customColor: null,
        tags: ['mine-site'],
        notes: '+1 land value candidate',
      },
    ];

    const v5Json = serializeCampaignDocument(migratedV2);
    const reparsed = parseAndMigrateCampaignDocument(v5Json);
    expect(reparsed.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(reparsed.settlements).toHaveLength(1);
    expect(reparsed.settlements[0]!.name).toBe('Sloven Pass');
    expect(reparsed.settlements[0]!.marketClassOverride).toBe('II');
    expect(reparsed.features).toHaveLength(1);
    expect(reparsed.features[0]!.subtypeId).toBe('valuable:ore');
    expect(reparsed.customFeatureTemplates).toHaveLength(1);
    expect(reparsed.customFeatureTemplates[0]!.name).toBe('Abbey');
  });

  it('migrates schemaVersion 3 losslessly to schemaVersion 5 and round-trips domains, half-hex territories, and settlement overrides', () => {
    const legacyV3Json = JSON.stringify({
      schemaVersion: 3,
      app: 'C1028',
      campaignName: 'Arrat v3',
      updatedAt: '2026-11-27T17:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {
        '4,5': {
          id: '4,5',
          q: 4,
          r: 5,
          name: 'River March',
          civilized: true,
          domainsEnabledOverride: null,
          terrain: 'farmland',
          hasRiver: true,
          hasMaritimeAccess: false,
          tags: [],
          notes: '',
        },
      },
      hexes3mi: {},
      hexes1mi: {},
      settlements: [
        {
          id: 'stl-sp',
          name: 'Sloven Pass',
          x: 1315,
          y: 2265,
          settlementType: 'city',
          urbanFamilies: 2600,
          marketClassOverride: 'II',
          isFortified: true,
          source: 'recognized',
          tags: [],
          notes: '',
        },
      ],
      features: [],
      customFeatureTemplates: [],
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV3Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.hexes6mi['4,5']!.hasRiver).toBe(true);
    expect(migrated.settlements[0]!.domainIdOverride).toBeNull();
    expect(migrated.domains).toEqual([]);
    expect(migrated.domainTerritories).toEqual([]);

    // Populate domains, full + half-hex territories, and settlement override
    migrated.domains = [
      {
        id: 'dom-west',
        name: 'Barony of Westmarch',
        kind: 'barony',
        customKindLabel: '',
        classification: 'civilized',
        color: '#3e78b2',
        seatSettlementId: 'stl-sp',
        tags: ['crown-march'],
        notes: 'Holds west bank of the river.',
      },
      {
        id: 'dom-east',
        name: 'Free City of Sloven Pass',
        kind: 'free_city',
        customKindLabel: 'Imperial Free City',
        classification: 'civilized',
        color: '#c94c4c',
        seatSettlementId: 'stl-sp',
        tags: [],
        notes: '',
      },
    ];
    migrated.settlements[0]!.domainIdOverride = 'dom-east';
    migrated.domainTerritories = [
      {
        id: '6:4,5:half:vertical:negative',
        domainId: 'dom-west',
        resolution: 6,
        q: 4,
        r: 5,
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
      {
        id: '6:4,5:half:vertical:positive',
        domainId: 'dom-east',
        resolution: 6,
        q: 4,
        r: 5,
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
      {
        id: '1:0,0:full',
        domainId: 'dom-east',
        resolution: 1,
        q: 0,
        r: 0,
        part: { kind: 'full' },
      },
      // Orphaned territory piece referencing non-existent domain should be stripped
      {
        id: '6:9,9:full',
        domainId: 'dom-ghost',
        resolution: 6,
        q: 9,
        r: 9,
        part: { kind: 'full' },
      },
    ];

    const v5Raw = serializeCampaignDocument(migrated);
    const reparsed = parseAndMigrateCampaignDocument(v5Raw);
    expect(reparsed.domains).toHaveLength(2);
    expect(reparsed.domainTerritories).toHaveLength(3);
    expect(reparsed.domainTerritories.some((t) => t.domainId === 'dom-ghost')).toBe(false);
    expect(reparsed.settlements[0]!.domainIdOverride).toBe('dom-east');
    const halfWest = reparsed.domainTerritories.find(
      (t) => t.domainId === 'dom-west' && t.q === 4 && t.r === 5,
    );
    expect(halfWest?.part).toEqual({ kind: 'half', axis: 'vertical', side: 'negative' });
  });

  it('migrates schemaVersion 4 losslessly to schemaVersion 5 and round-trips Stage 8 demographics, half-hex overrides, races, and rules config', () => {
    const legacyV4Json = JSON.stringify({
      schemaVersion: 4,
      app: 'C1028',
      campaignName: 'Arrat v4',
      updatedAt: '2026-11-27T18:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {
        '4,5': {
          id: '4,5',
          q: 4,
          r: 5,
          name: 'Border Crossing',
          civilized: true,
          domainsEnabledOverride: null,
          terrain: 'farmland',
          hasRiver: true,
          hasMaritimeAccess: false,
          tags: ['river-valley'],
          notes: '',
        },
      },
      hexes3mi: {},
      hexes1mi: {},
      settlements: [
        {
          id: 'stl-khaz',
          name: 'Khazad-Arrat',
          x: 2000,
          y: 2500,
          settlementType: 'large_town',
          urbanFamilies: 850,
          marketClassOverride: null,
          isFortified: true,
          source: 'manual',
          domainIdOverride: null,
          tags: [],
          notes: '',
        },
      ],
      features: [],
      customFeatureTemplates: [],
      domains: [
        {
          id: 'dom-a',
          name: 'Barony of Arrat',
          kind: 'barony',
          customKindLabel: '',
          classification: 'civilized',
          color: '#3e78b2',
          seatSettlementId: 'stl-khaz',
          tags: [],
          notes: '',
        },
      ],
      domainTerritories: [
        {
          id: '6:4,5:full',
          domainId: 'dom-a',
          resolution: 6,
          q: 4,
          r: 5,
          part: { kind: 'full' },
        },
      ],
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV4Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.demographicRules.growthLimitsPer6Mi).toEqual({
      outlands: 340,
      borderlands: 700,
      civilized: 1400,
    });
    expect(migrated.demographicRules.personsPerFamily).toBe(5);
    expect(migrated.demographicRules.majorRiverCapMultiplier).toBe(1.0);
    expect(migrated.hexes6mi['4,5']!.demographics).toBeUndefined();
    expect(migrated.domains[0]!.fiscal?.ruralTaxRateGp).toBe(2);

    // Populate v6 demographics, half-hex overrides, settlement racial mix & custom rules
    migrated.demographicRules.majorRiverCapMultiplier = 1.25;
    migrated.demographicRules.enableLittoralWaterBonus = true;
    migrated.demographicRules.churchRoundingMode = 'floor';
    migrated.hexes6mi['4,5']!.demographics = {
      whole: {
        ruralFamilies: 800,
        churchMode: 'percent',
        churchSharePct: 15,
        churchFamilies: 120,
        secularSerfdom: { full_serf: 340, two_thirds_serf: 0, one_third_serf: 0, freeholder: 340 },
        churchSerfdom: { full_serf: 120, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
        raceComposition: { humans: 85, elves: 5, dwarves: 10, halflings: 0 },
      },
      halfOverrides: {
        axis: 'vertical',
        negative: {
          ruralFamilies: 500,
          churchMode: 'families',
          churchSharePct: 20,
          churchFamilies: 100,
          secularSerfdom: { full_serf: 200, two_thirds_serf: 0, one_third_serf: 0, freeholder: 200 },
          churchSerfdom: { full_serf: 100, two_thirds_serf: 0, one_third_serf: 0, freeholder: 0 },
          raceComposition: { humans: 90, elves: 0, dwarves: 10, halflings: 0 },
        },
        positive: {
          ruralFamilies: 300,
          churchMode: 'percent',
          churchSharePct: 10,
          churchFamilies: 30,
          secularSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 0, freeholder: 270 },
          churchSerfdom: { full_serf: 0, two_thirds_serf: 0, one_third_serf: 30, freeholder: 0 },
          raceComposition: { humans: 75, elves: 15, dwarves: 10, halflings: 0 },
        },
      },
      classificationOverride: 'borderlands',
      minerFamilies: 40,
      maxRuralFamiliesOverride: 950,
    };
    migrated.settlements[0]!.raceComposition = {
      humans: 15,
      elves: 5,
      dwarves: 80,
      halflings: 0,
    };
    migrated.settlements[0]!.racialTradeBonusOverride = true;

    const v6Json = serializeCampaignDocument(migrated);
    const reparsed = parseAndMigrateCampaignDocument(v6Json);
    expect(reparsed.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(reparsed.demographicRules.majorRiverCapMultiplier).toBe(1.25);
    expect(reparsed.demographicRules.enableLittoralWaterBonus).toBe(true);
    expect(reparsed.demographicRules.churchRoundingMode).toBe('floor');
    expect(reparsed.hexes6mi['4,5']!.demographics?.minerFamilies).toBe(40);
    expect(reparsed.hexes6mi['4,5']!.demographics?.maxRuralFamiliesOverride).toBe(950);
    expect(reparsed.hexes6mi['4,5']!.demographics?.halfOverrides?.negative.ruralFamilies).toBe(500);
    expect(reparsed.hexes6mi['4,5']!.demographics?.halfOverrides?.positive.ruralFamilies).toBe(300);
    expect(reparsed.settlements[0]!.raceComposition?.dwarves).toBe(80);
    expect(reparsed.settlements[0]!.racialTradeBonusOverride).toBe(true);
  });

  it('migrates schemaVersion 5 losslessly to current schema (folding racial overrides & preserving Stage 10 landValue, fiscal settings, and settlement Customize fields)', () => {
    const legacyV5Json = JSON.stringify({
      schemaVersion: 5,
      app: 'C1028',
      campaignName: 'Arrat v5',
      updatedAt: '2026-11-27T20:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {
        '2,3': {
          id: '2,3',
          q: 2,
          r: 3,
          name: 'Sloven Vale',
          civilized: true,
          domainsEnabledOverride: null,
          terrain: 'farmland',
          hasRiver: true,
          hasMaritimeAccess: false,
          tags: [],
          notes: '',
        },
      },
      hexes3mi: {},
      hexes1mi: {},
      settlements: [
        {
          id: 'stl-a',
          name: 'Dwarven Hold',
          x: 1000,
          y: 1200,
          settlementType: 'large_village',
          urbanFamilies: 300,
          marketClassOverride: null,
          isFortified: true,
          source: 'manual',
          racialMasteryOverride: true,
          diversityBonusOverride: false,
          tags: [],
          notes: '',
        },
        {
          id: 'stl-b',
          name: 'Blocked Town',
          x: 1500,
          y: 1600,
          settlementType: 'small_town',
          urbanFamilies: 550,
          marketClassOverride: null,
          isFortified: false,
          source: 'manual',
          racialMasteryOverride: false,
          tags: [],
          notes: '',
        },
      ],
      features: [],
      customFeatureTemplates: [],
      domains: [
        {
          id: 'dom-sp',
          name: 'Personal Domain',
          kind: 'duchy',
          customKindLabel: '',
          classification: 'civilized',
          color: '#3e78b2',
          seatSettlementId: 'stl-a',
          tags: [],
          notes: '',
        },
      ],
      domainTerritories: [],
      demographicRules: {
        personsPerFamily: 5,
        growthLimitsPer6Mi: { outlands: 340, borderlands: 700, civilized: 1400 },
        enableLittoralWaterBonus: false,
        majorRiverCapMultiplier: 1.0,
        churchRoundingMode: 'round',
        nonHumanDiversityCutoffPct: 5,
        nonHumanDiversityBonusGp: 0.75,
        elvenDwarvenMasteryBonusGp: 0.5,
        enableCulturalDiversityMoralePenalty: false,
      },
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV5Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.demographicRules.racialTradeBonusGp).toBe(0.75);
    expect(migrated.settlements[0]!.racialTradeBonusOverride).toBe(true);
    expect(migrated.settlements[1]!.racialTradeBonusOverride).toBe(false);
    expect(migrated.domains[0]!.fiscal).toEqual({
      ruralTaxRateGp: 2,
      defaultUrbanTaxRateGp: 2,
      liturgyRateGp: 1,
      titheRateGp: 1,
      upkeepRateGp: 1,
      garrisonRateGp: 2,
      strongholdValueGp: 0,
      manualTributeReceivedGp: 0,
      manualTributePaidGp: 0,
      manualMiningRevenueGp: 0,
    });

    // Populate Stage 10 fields and verify deterministic round-trip
    migrated.hexes6mi['2,3']!.landValue = {
      baseRoll: 7,
      rolledFormula: '2d3+3',
      oreMode: 'jj_lv_bonus',
      jjOreGrade: 'precious',
      improvementBonus: 2,
      landValueOverride: 8,
    };
    migrated.settlements[0]!.isFreeCity = false;
    migrated.settlements[0]!.customUrbanTaxRateGp = 1;
    migrated.settlements[0]!.selfPaidLiturgies = true;
    migrated.settlements[0]!.monopolyRatePerFamilyGp = 0.81;
    migrated.settlements[0]!.monopolyNotes = 'Salt + brewing charter (0.64 + 0.17)';
    migrated.settlements[1]!.isFreeCity = true;
    migrated.domains[0]!.fiscal = {
      ruralTaxRateGp: 1,
      defaultUrbanTaxRateGp: 1,
      liturgyRateGp: 1,
      titheRateGp: 1,
      upkeepRateGp: 1,
      garrisonRateGp: 2,
      strongholdValueGp: 120000,
      manualTributeReceivedGp: 15025,
      manualTributePaidGp: 15745,
      manualMiningRevenueGp: 4300,
    };

    const roundTripped = parseAndMigrateCampaignDocument(serializeCampaignDocument(migrated));
    expect(roundTripped.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(roundTripped.hexes6mi['2,3']!.landValue).toEqual({
      baseRoll: 7,
      rolledFormula: '2d3+3',
      oreMode: 'jj_lv_bonus',
      jjOreGrade: 'precious',
      improvementBonus: 2,
      landValueOverride: 8,
    });
    const stA = roundTripped.settlements.find((s) => s.id === 'stl-a');
    const stB = roundTripped.settlements.find((s) => s.id === 'stl-b');
    expect(stA?.customUrbanTaxRateGp).toBe(1);
    expect(stA?.selfPaidLiturgies).toBe(true);
    expect(stA?.monopolyRatePerFamilyGp).toBe(0.81);
    expect(stA?.monopolyNotes).toBe('Salt + brewing charter (0.64 + 0.17)');
    expect(stB?.isFreeCity).toBe(true);
    expect(roundTripped.domains[0]!.fiscal?.strongholdValueGp).toBe(120000);
    expect(roundTripped.domains[0]!.fiscal?.manualTributeReceivedGp).toBe(15025);
    expect(roundTripped.domains[0]!.fiscal?.manualMiningRevenueGp).toBe(4300);

    // Mixed legacy overrides (racialMasteryOverride: false + diversityBonusOverride: true -> true)
    // plus negative/malformed Stage 10 numeric fields are clamped safely
    const malformedV5 = parseAndMigrateCampaignDocument(
      JSON.stringify({
        schemaVersion: 5,
        app: 'C1028',
        campaignName: 'Edge Sanitize',
        mapReference: {},
        calibration: {},
        grid: {},
        hexes3mi: {},
        hexes1mi: {},
        features: [],
        customFeatureTemplates: [],
        domainTerritories: [],
        demographicRules: {},
        hexes6mi: {
          '1,1': {
            id: '1,1',
            q: 1,
            r: 1,
            civilized: true,
            terrain: 'farmland',
            landValue: {
              baseRoll: -3,
              oreMode: 'invalid_mode',
              improvementBonus: 9,
              landValueOverride: -1,
            },
          },
        },
        settlements: [
          {
            id: 'stl-mix',
            name: 'Mixed Legacy',
            x: 100,
            y: 100,
            settlementType: 'village',
            urbanFamilies: 150,
            racialMasteryOverride: false,
            diversityBonusOverride: true,
            customUrbanTaxRateGp: -5,
            monopolyRatePerFamilyGp: -2,
          },
        ],
        domains: [
          {
            id: 'dom-bad',
            name: 'Negative Rates',
            fiscal: {
              ruralTaxRateGp: -4,
              strongholdValueGp: -1000,
              manualMiningRevenueGp: Number.NaN,
            },
          },
        ],
      }),
    );
    expect(malformedV5.hexes6mi['1,1']!.landValue?.baseRoll).toBe(0);
    expect(malformedV5.hexes6mi['1,1']!.landValue?.oreMode).toBe('bta_mines');
    expect(malformedV5.hexes6mi['1,1']!.landValue?.improvementBonus).toBe(3);
    expect(malformedV5.hexes6mi['1,1']!.landValue?.landValueOverride).toBe(0);
    expect(malformedV5.settlements[0]!.racialTradeBonusOverride).toBe(true);
    expect(malformedV5.settlements[0]!.customUrbanTaxRateGp).toBe(0);
    expect(malformedV5.settlements[0]!.monopolyRatePerFamilyGp).toBeUndefined();
    expect(malformedV5.domains[0]!.fiscal?.ruralTaxRateGp).toBe(0);
    expect(malformedV5.domains[0]!.fiscal?.strongholdValueGp).toBe(0);
    expect(malformedV5.domains[0]!.fiscal?.manualMiningRevenueGp).toBe(0);
  });

  it('migrates schemaVersion 6 losslessly to schemaVersion 7 and round-trips Stage 9 mines, miningRules, and isDwarvenDomain', () => {
    const legacyV6Json = JSON.stringify({
      schemaVersion: 6,
      app: 'C1028',
      campaignName: 'Arrat v6',
      updatedAt: '2026-11-28T10:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {},
      hexes3mi: {},
      hexes1mi: {},
      settlements: [
        {
          id: 'stl-bergstadt',
          name: 'Silberstadt',
          x: 500,
          y: 500,
          settlementType: 'village',
          urbanFamilies: 150,
          marketClassOverride: null,
          isFortified: true,
          source: 'manual',
          selfPaidLiturgies: true,
          tags: [],
          notes: '',
        },
      ],
      features: [],
      customFeatureTemplates: [],
      domains: [
        {
          id: 'dom-crown',
          name: 'Crown of Arrat',
          kind: 'kingdom',
          customKindLabel: '',
          classification: 'civilized',
          color: '#3e78b2',
          seatSettlementId: null,
          tags: [],
          notes: '',
        },
        {
          id: 'dom-dwarf',
          name: 'Karak Ironhold',
          kind: 'other',
          customKindLabel: 'Dwarven Vault',
          classification: 'borderlands',
          color: '#b86b43',
          seatSettlementId: null,
          isDwarvenDomain: true,
          tags: [],
          notes: '',
        },
      ],
      domainTerritories: [],
      demographicRules: {
        personsPerFamily: 5,
        growthLimitsPer6Mi: { outlands: 340, borderlands: 700, civilized: 1400 },
        enableLittoralWaterBonus: false,
        majorRiverCapMultiplier: 1.0,
        churchRoundingMode: 'round',
        nonHumanDiversityCutoffPct: 5,
        racialTradeBonusGp: 0.5,
        enableCulturalDiversityMoralePenalty: false,
      },
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV6Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.mines).toEqual([]);
    expect(migrated.miningRules.humanGrossMultiplier).toBe(0.7);
    expect(migrated.miningRules.seasonalAgCapSlot).toBe(1.0);
    expect(migrated.miningRules.bergregalPreset).toBe('saxon_german');
    expect(migrated.miningRules.enableQuarryTransportFriction).toBe(true);
    expect(migrated.miningRules.humanHydraulicTechUnlocked).toBe(true);
    expect(migrated.domains.find((d) => d.id === 'dom-dwarf')?.isDwarvenDomain).toBe(true);
    expect(migrated.domains.find((d) => d.id === 'dom-crown')?.isDwarvenDomain).toBeUndefined();

    // Populate Stage 9 mines & custom toggles and verify lossless v7 round-trip
    migrated.miningRules = {
      ...migrated.miningRules,
      seasonalAgCapSlot: 0.5,
      bergregalPreset: 'bohemian_1300',
      zehntRate: 0.125,
      mintPreemptionRate: 0.1,
      enableQuarryTransportFriction: false,
      humanHydraulicTechUnlocked: false,
    };
    migrated.mines = [
      {
        id: 'min-silver',
        name: 'Silberberg Shaft',
        x: 512.5,
        y: 508.25,
        depositType: 'silver_lead',
        laborRegime: 'human_full_time',
        charterTier: 4,
        regalianDomainId: 'dom-crown',
        surfaceOwnerMode: 'church',
        surfaceOwnerDomainId: null,
        assignedFamilies: 300,
        sustainableCapacity: 500,
        depositReserves: 90000,
        initialReserves: 120000,
        industrialImprovementBonus: 2,
        isShallowPhaseOverride: null,
        linkedSettlementId: 'stl-bergstadt',
        hasActiveConstructionNearby: false,
        timberAccessDenied: true,
        manualRevenueOverrideGp: null,
        tags: ['bergfreiheit'],
        notes: 'Chartered 1024',
      },
      {
        id: 'min-dwarf',
        name: 'Invited Dwarven Guild',
        x: 600,
        y: 620,
        depositType: 'gold',
        laborRegime: 'dwarf_bta',
        charterTier: 1,
        regalianDomainId: 'dom-nonexistent',
        surfaceOwnerMode: 'territorial_lord',
        surfaceOwnerDomainId: null,
        assignedFamilies: 200,
        sustainableCapacity: 400,
        depositReserves: 96000,
        initialReserves: 96000,
        industrialImprovementBonus: 4,
        isShallowPhaseOverride: null,
        linkedSettlementId: 'stl-nonexistent',
        hasActiveConstructionNearby: false,
        timberAccessDenied: false,
        manualRevenueOverrideGp: null,
        tags: [],
        notes: '',
      },
    ];

    // Also verify per-settlement strongholdValueGp round-trips cleanly (omitted when 0/negative)
    migrated.settlements[0] = {
      ...migrated.settlements[0]!,
      isFortified: true,
      strongholdValueGp: 35000,
    };

    const v7RoundTrip = parseAndMigrateCampaignDocument(serializeCampaignDocument(migrated));
    expect(v7RoundTrip.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(v7RoundTrip.settlements[0]!.strongholdValueGp).toBe(35000);
    expect(v7RoundTrip.miningRules.seasonalAgCapSlot).toBe(0.5);
    expect(v7RoundTrip.miningRules.bergregalPreset).toBe('bohemian_1300');
    expect(v7RoundTrip.miningRules.zehntRate).toBe(0.125);
    expect(v7RoundTrip.miningRules.mintPreemptionRate).toBe(0.1);
    expect(v7RoundTrip.miningRules.enableQuarryTransportFriction).toBe(false);
    expect(v7RoundTrip.miningRules.humanHydraulicTechUnlocked).toBe(false);
    expect(v7RoundTrip.mines).toHaveLength(2);
    const silver = v7RoundTrip.mines.find((m) => m.id === 'min-silver')!;
    const dwarf = v7RoundTrip.mines.find((m) => m.id === 'min-dwarf')!;
    expect(silver.regalianDomainId).toBe('dom-crown');
    expect(silver.surfaceOwnerMode).toBe('church');
    expect(silver.linkedSettlementId).toBe('stl-bergstadt');
    expect(silver.timberAccessDenied).toBe(true);
    // Dangling foreign keys sanitized cleanly to null
    expect(dwarf.regalianDomainId).toBeNull();
    expect(dwarf.linkedSettlementId).toBeNull();
    expect(dwarf.industrialImprovementBonus).toBe(4);
  });

  it('migrates schemaVersion 7 losslessly to schemaVersion 8 and round-trips Stage 7 rulers, domainTypes, vassalage, and politicsRules', () => {
    const legacyV7Json = JSON.stringify({
      schemaVersion: 7,
      app: 'C1028',
      campaignName: 'Arrat Realm v7',
      updatedAt: '2026-11-29T12:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: {
        visible: true,
        hexMiles: 6,
        orientation: 'flat-top',
        originX: 54.3,
        originY: 122.0,
        opacity: 0.6,
        color: '#c9a66b',
        lineWidth: 1.5,
        showCoordinates: false,
      },
      hexes6mi: {},
      hexes3mi: {},
      hexes1mi: {},
      settlements: [],
      features: [],
      customFeatureTemplates: [],
      domains: [
        {
          id: 'dom-dwarf',
          name: 'Karak Ironhold',
          kind: 'other',
          customKindLabel: 'Dwarven Vault',
          classification: 'borderlands',
          color: '#b8823c',
          seatSettlementId: null,
          isDwarvenDomain: true,
          tags: [],
          notes: '',
        },
        {
          id: 'dom-elf',
          name: 'Silverwood',
          kind: 'duchy',
          customKindLabel: '',
          classification: 'civilized',
          color: '#4e9a63',
          seatSettlementId: null,
          tags: [],
          notes: '',
        },
      ],
      domainTerritories: [],
      demographicRules: {
        personsPerFamily: 5,
        growthLimitsPer6Mi: { outlands: 340, borderlands: 700, civilized: 1400 },
        enableLittoralWaterBonus: false,
        majorRiverCapMultiplier: 1.0,
        churchRoundingMode: 'round',
        nonHumanDiversityCutoffPct: 5,
        racialTradeBonusGp: 0.5,
        enableCulturalDiversityMoralePenalty: false,
      },
      mines: [],
      miningRules: {
        humanGrossMultiplier: 0.7,
        seasonalFarmShare: 0.5,
        seasonalAgCapSlot: 1.0,
        defaultCharterTierMode: 'split_t2_t3',
        bergregalPreset: 'saxon_german',
        zehntRate: 0.1,
        mintPreemptionRate: 0.05,
        erbkuxShare: 4 / 128,
        quarryGaleRate: 0.25,
        enableQuarryTransportFriction: true,
        quarryLandlockedPenalty: 0.5,
        quarryPrizedLandlockedPenaltyGp: 2,
        woodlandSustainableCap: 100,
        humanHydraulicTechUnlocked: true,
        enableBergrechtCharters: true,
        enableDespoiling: true,
      },
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV7Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.rulers).toEqual([]);
    expect(migrated.politicsRules.enableElvenUnderHumanLoyaltyPenalty).toBe(false);
    // v7 isDwarvenDomain migrates cleanly to domainType: 'dwarven'
    expect(migrated.domains.find((d) => d.id === 'dom-dwarf')?.domainType).toBe('dwarven');
    expect(migrated.domains.find((d) => d.id === 'dom-dwarf')?.isDwarvenDomain).toBe(true);

    // Add rulers, vassalage, domainTypes, and opt-in rules, plus a dangling rulerId to verify sanitization
    migrated.rulers = [
      {
        id: 'rlr-1',
        name: 'King Valerian',
        honorific: 'King',
        dynasty: 'House Valerian',
        race: 'human',
        characterClass: 'Fighter',
        level: 10,
        alignment: 'lawful',
        charisma: 16,
        proficiencies: {
          leadership: true,
          command: true,
          diplomacy: true,
          intimidation: false,
          seduction: false,
          mysticAura: false,
          manualOfArms: true,
          bloodOfAncientKings: true,
          militaryStrategyRanks: 2,
          bargainingRanks: 1,
        },
        customDomainMoraleMod: 1,
        customVassalLoyaltyMod: 0,
        customMaxVassalsMod: 1,
        color: '#c94c4c',
        tags: ['monarch'],
        notes: 'Overlord of Arrat',
      },
    ];
    migrated.politicsRules = {
      ...migrated.politicsRules,
      nonHenchmanBaseLoyalty: 0,
      distantVassalLoyaltyPenalty: -1,
      enableElvenUnderHumanLoyaltyPenalty: true,
      elvenUnderHumanLoyaltyPenalty: -2,
      titleCultureSet: 'auran',
    };
    migrated.domains = migrated.domains.map((d) =>
      d.id === 'dom-elf'
        ? {
            ...d,
            domainType: 'elven',
            rulerId: 'rlr-missing',
            liegeDomainId: 'dom-dwarf',
            vassalageRelationship: 'non_henchman',
            tributeMode: 'custom_gp',
            customTributeGp: 1500,
            holdsCeremonialOffice: true,
            domainAlignment: 'neutral',
            titleTierOverride: 'duke',
          }
        : { ...d, rulerId: 'rlr-1' },
    );

    const v8RoundTrip = parseAndMigrateCampaignDocument(serializeCampaignDocument(migrated));
    expect(v8RoundTrip.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(v8RoundTrip.rulers).toHaveLength(1);
    expect(v8RoundTrip.rulers[0]!.proficiencies.bloodOfAncientKings).toBe(true);
    expect(v8RoundTrip.rulers[0]!.proficiencies.militaryStrategyRanks).toBe(2);
    expect(v8RoundTrip.politicsRules.nonHenchmanBaseLoyalty).toBe(0);
    expect(v8RoundTrip.politicsRules.distantVassalLoyaltyPenalty).toBe(-1);
    expect(v8RoundTrip.politicsRules.enableElvenUnderHumanLoyaltyPenalty).toBe(true);
    expect(v8RoundTrip.politicsRules.titleCultureSet).toBe('auran');
    const elfDom = v8RoundTrip.domains.find((d) => d.id === 'dom-elf')!;
    expect(elfDom.domainType).toBe('elven');
    expect(elfDom.rulerId).toBeUndefined(); // dangling rulerId cleaned up
    expect(elfDom.liegeDomainId).toBe('dom-dwarf');
    expect(elfDom.vassalageRelationship).toBe('non_henchman');
    expect(elfDom.tributeMode).toBe('custom_gp');
    expect(elfDom.customTributeGp).toBe(1500);
    expect(elfDom.holdsCeremonialOffice).toBe(true);
    expect(elfDom.domainAlignment).toBe('neutral');
    expect(elfDom.titleTierOverride).toBe('duke');
    expect(v8RoundTrip.domains.find((d) => d.id === 'dom-dwarf')?.rulerId).toBe('rlr-1');
  });

  it('rejects malformed JSON and unsupported future schema versions', () => {
    expect(() => parseAndMigrateCampaignDocument('{not json')).toThrow(/not valid JSON/i);
    expect(() =>
      parseAndMigrateCampaignDocument(
        JSON.stringify({ app: 'C1028', schemaVersion: CAMPAIGN_SCHEMA_VERSION + 1 }),
      ),
    ).toThrow(/newer than supported/i);
    expect(() =>
      parseAndMigrateCampaignDocument(
        JSON.stringify({ app: 'OtherApp', schemaVersion: 1 }),
      ),
    ).toThrow(/Unsupported campaign file/i);
  });

  it('migrates legacy Stage 2 gridConfig localStorage seamlessly when v4 campaign storage is absent', () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    store.set(
      LEGACY_STAGE2_STORAGE_KEY,
      JSON.stringify({
        config: {
          visible: true,
          orientation: 'flat-top',
          originX: 60.5,
          originY: 130.0,
          opacity: 0.75,
          color: '#22d3ee',
          lineWidth: 2,
          showCoordinates: true,
        },
        calibration: { pixelsPerMile: 25.5 },
      }),
    );

    const migrated = loadCampaignFromStorage(fakeStorage);
    expect(migrated.calibration.pixelsPerMile).toBe(25.5);
    expect(migrated.grid.originX).toBe(60.5);
    expect(migrated.grid.showCoordinates).toBe(true);
    expect(migrated.hexes6mi).toEqual({});
    expect(migrated.hexes3mi).toEqual({});
    expect(migrated.hexes1mi).toEqual({});
    expect(migrated.settlements).toEqual([]);
    expect(migrated.features).toEqual([]);
    expect(migrated.domains).toEqual([]);
    expect(migrated.domainTerritories).toEqual([]);

    // Saving v4 writes under CAMPAIGN_STORAGE_KEY and reloads cleanly
    migrated.hexes6mi = updateHexRecords(migrated.hexes6mi, [{ q: 2, r: 3 }], (r) =>
      setHexCivilizedStatus(r, true),
    );
    saveCampaignToStorage(fakeStorage, migrated);
    expect(store.has(CAMPAIGN_STORAGE_KEY)).toBe(true);
    const reloaded = loadCampaignFromStorage(fakeStorage);
    expect(reloaded.hexes6mi['2,3']!.civilized).toBe(true);
    expect(reloaded.hexes6mi['2,3']!.terrain).toBe('farmland');
  });

  it('migrates schemaVersion 8 to v9 cleanly and round-trips Generative/Campaign mode, dd-mm-yyyy clock, snapshots & chronicle events', () => {
    const legacyV8Json = JSON.stringify({
      schemaVersion: 8,
      app: 'C1028',
      campaignName: 'Arrat v8',
      updatedAt: '2026-12-04T15:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {},
      hexes3mi: {},
      hexes1mi: {},
      settlements: [],
      features: [],
      customFeatureTemplates: [],
      domains: [],
      domainTerritories: [],
      rulers: [],
      politicsRules: {
        enableElvenUnderHumanLoyaltyPenalty: false,
        elvenUnderHumanLoyaltyPenalty: -2,
        enableClanholdOverOrdinaryMoralePenalty: true,
        enableTributeInefficiency: true,
        tributeRoundingMode: 'nearest_5',
        titleCultureSet: 'common',
      },
      demographicRules: {},
      mines: [],
      miningRules: {},
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV8Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.campaignClock.workspaceMode).toBe('generative');
    expect(migrated.campaignClock.currentDate).toEqual({ day: 1, month: 1, year: 1028 });
    expect(migrated.campaignClock.baselineSnapshot).toBeNull();
    expect(migrated.campaignClock.events).toEqual([]);

    // Populate Campaign Mode clock, baseline snapshot, checkpoint snapshot, and dated events
    migrated.campaignClock = {
      workspaceMode: 'campaign',
      currentDate: { day: 14, month: 4, year: 1028 },
      startDate: { day: 1, month: 1, year: 1028 },
      calendarMode: 'standard',
      autoLogEditsInCampaignMode: true,
      autoSnapshotOnMonthAdvance: true,
      baselineSnapshot: {
        id: 'snp-baseline',
        date: { day: 1, month: 1, year: 1028 },
        label: 'Campaign Baseline',
        totalRuralFamilies: 600,
        totalUrbanFamilies: 150,
        totalMinerFamilies: 40,
        totalFamilies: 790,
        domainCount: 1,
        rulerCount: 1,
        settlementCount: 1,
        mineCount: 1,
        editedHexCount: 2,
        totalNetMonthlyIncomeGp: 2400,
        domains: [],
        settlements: [],
      },
      snapshots: [
        {
          id: 'snp-feb',
          date: { day: 1, month: 2, year: 1028 },
          label: 'Monthly Checkpoint',
          totalRuralFamilies: 620,
          totalUrbanFamilies: 155,
          totalMinerFamilies: 40,
          totalFamilies: 815,
          domainCount: 1,
          rulerCount: 1,
          settlementCount: 1,
          mineCount: 1,
          editedHexCount: 2,
          totalNetMonthlyIncomeGp: 2520,
          domains: [],
          settlements: [],
        },
      ],
      events: [
        {
          id: 'evt-1',
          date: { day: 14, month: 4, year: 1028 },
          category: 'military',
          source: 'manual',
          title: 'Spring Border Skirmish',
          details: 'Militia held the river crossing',
        },
      ],
    };

    const json = serializeCampaignDocument(migrated);
    const reparsed = parseAndMigrateCampaignDocument(json);
    expect(reparsed.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(reparsed.campaignClock.workspaceMode).toBe('campaign');
    expect(reparsed.campaignClock.currentDate).toEqual({ day: 14, month: 4, year: 1028 });
    expect(reparsed.campaignClock.baselineSnapshot?.totalFamilies).toBe(790);
    expect(reparsed.campaignClock.snapshots).toHaveLength(1);
    expect(reparsed.campaignClock.events).toHaveLength(1);
    expect(reparsed.campaignClock.events[0]!.title).toBe('Spring Border Skirmish');
  });

  it('migrates schemaVersion 9 to v10 cleanly and round-trips Stage 11 simulationRules and domain/city currentMoraleScore', () => {
    const legacyV9Json = JSON.stringify({
      schemaVersion: 9,
      app: 'C1028',
      campaignName: 'Arrat v9',
      updatedAt: '2026-12-04T15:45:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {},
      hexes3mi: {},
      hexes1mi: {},
      settlements: [
        {
          id: 'stl-metro',
          name: 'Grand City',
          x: 400,
          y: 400,
          settlementType: 'small_city',
          urbanFamilies: 3200,
          marketClassOverride: null,
          isFortified: true,
          source: 'manual',
          tags: [],
          notes: '',
        },
      ],
      features: [],
      customFeatureTemplates: [],
      domains: [
        {
          id: 'dom-crown',
          name: 'Crownlands',
          kind: 'kingdom',
          customKindLabel: '',
          classification: 'civilized',
          color: '#c94c4c',
          seatSettlementId: 'stl-metro',
          tags: [],
          notes: '',
        },
      ],
      domainTerritories: [],
      rulers: [],
      politicsRules: {},
      demographicRules: {},
      mines: [],
      miningRules: {},
      campaignClock: {
        workspaceMode: 'campaign',
        currentDate: { day: 1, month: 5, year: 1028 },
        startDate: { day: 1, month: 1, year: 1028 },
        calendarMode: 'standard',
      },
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV9Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.simulationRules.enableIndependentCityMorale).toBe(true);
    expect(migrated.simulationRules.independentCityMoraleMinFamilies).toBe(2500);
    expect(migrated.simulationRules.useStagnantDomainsRule).toBe(false);

    migrated.domains[0]!.currentMoraleScore = 3;
    migrated.settlements[0]!.currentMoraleScore = -2;
    migrated.simulationRules.independentCityMoraleMinFamilies = 2000;
    migrated.simulationRules.useStagnantDomainsRule = true;
    migrated.simulationRules.defaultCalamityPenalty = -1;

    const roundTrip = parseAndMigrateCampaignDocument(serializeCampaignDocument(migrated));
    expect(roundTrip.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(roundTrip.domains[0]!.currentMoraleScore).toBe(3);
    expect(roundTrip.settlements[0]!.currentMoraleScore).toBe(-2);
    expect(roundTrip.simulationRules.independentCityMoraleMinFamilies).toBe(2000);
    expect(roundTrip.simulationRules.useStagnantDomainsRule).toBe(true);
    expect(roundTrip.simulationRules.defaultCalamityPenalty).toBe(-1);
  });

  it('migrates schemaVersion 10 to v11 cleanly and round-trips Transitional domains and Senatorial Republic configs', () => {
    const legacyV10Json = JSON.stringify({
      schemaVersion: 10,
      app: 'C1028',
      campaignName: 'Arrat v10',
      updatedAt: '2026-12-04T16:00:00.000Z',
      mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
      calibration: { pixelsPerMile: 24 },
      grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
      hexes6mi: {},
      hexes3mi: {},
      hexes1mi: {},
      settlements: [],
      features: [],
      customFeatureTemplates: [],
      domains: [
        {
          id: 'dom-republic',
          name: 'Republic of Arrat',
          kind: 'kingdom',
          customKindLabel: 'Senatorial Republic',
          classification: 'civilized',
          color: '#3e78b2',
          seatSettlementId: null,
          tags: [],
          notes: '',
        },
        {
          id: 'dom-march',
          name: 'Raknar March',
          kind: 'barony',
          customKindLabel: '',
          classification: 'borderlands',
          color: '#c98c42',
          seatSettlementId: null,
          liegeDomainId: 'dom-republic',
          tags: [],
          notes: '',
        },
      ],
      domainTerritories: [],
      rulers: [
        {
          id: 'rlr-consul',
          name: 'Valerian',
          honorific: 'Consul',
          dynasty: 'House Valerian',
          race: 'human',
          characterClass: 'Fighter',
          level: 10,
          alignment: 'lawful',
          charisma: 16,
          proficiencies: { leadership: true },
          color: '#3e78b2',
          tags: [],
          notes: '',
        },
      ],
      politicsRules: {},
      demographicRules: {},
      mines: [],
      miningRules: {},
      campaignClock: {
        workspaceMode: 'campaign',
        currentDate: { day: 1, month: 6, year: 1028 },
        startDate: { day: 1, month: 1, year: 1028 },
        calendarMode: 'standard',
      },
      simulationRules: {
        enableIndependentCityMorale: true,
        independentCityMoraleMinFamilies: 2500,
      },
    });

    const migrated = parseAndMigrateCampaignDocument(legacyV10Json);
    expect(migrated.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    expect(migrated.domains).toHaveLength(2);

    // Populate Transitional domain & Senatorial Republic config (including one dangling senator ref to verify pruning)
    migrated.domains[1]!.domainType = 'transitional';
    migrated.domains[1]!.transitionalStartedYear = 1015;
    migrated.domains[0]!.senate = {
      enabled: true,
      name: 'Grand Senate of Arrat',
      totalSeats: 50,
      inDispute: false,
      establishedYear: 980,
      requirementsOfOffice: 'Count or >= 550 families',
      factions: [
        {
          id: 'fac-opt',
          name: 'Optimates',
          alignment: 'lawful',
          agenda: 'Preserve border forts',
          color: '#3e78b2',
        },
      ],
      leadingSenators: [
        {
          id: 'sen-1',
          name: 'Ulrand Valerian',
          rulerId: 'rlr-consul',
          domainId: 'dom-march',
          factionId: 'fac-opt',
          influenceVotes: 18,
          isOfficeholder: true,
          policyObjectives: 'Build strongholds on border with neighboring realm',
          notes: '',
        },
        {
          id: 'sen-2',
          name: 'Dangling Senator',
          rulerId: 'rlr-nonexistent',
          domainId: 'dom-nonexistent',
          factionId: 'fac-missing',
          influenceVotes: 6,
          policyObjectives: '',
          notes: '',
        },
      ],
      notes: 'Founded after the Barons War',
    };

    const roundTrip = parseAndMigrateCampaignDocument(serializeCampaignDocument(migrated));
    expect(roundTrip.schemaVersion).toBe(CAMPAIGN_SCHEMA_VERSION);
    const rep = roundTrip.domains.find((d) => d.id === 'dom-republic')!;
    const march = roundTrip.domains.find((d) => d.id === 'dom-march')!;
    expect(march.domainType).toBe('transitional');
    expect(march.transitionalStartedYear).toBe(1015);
    expect(rep.senate?.enabled).toBe(true);
    expect(rep.senate?.name).toBe('Grand Senate of Arrat');
    expect(rep.senate?.totalSeats).toBe(50);
    expect(rep.senate?.establishedYear).toBe(980);
    expect(rep.senate?.factions).toHaveLength(1);
    expect(rep.senate?.leadingSenators).toHaveLength(2);
    expect(rep.senate?.leadingSenators[0]!.rulerId).toBe('rlr-consul');
    expect(rep.senate?.leadingSenators[0]!.domainId).toBe('dom-march');
    expect(rep.senate?.leadingSenators[0]!.isOfficeholder).toBe(true);
    // Dangling links pruned cleanly on parse
    expect(rep.senate?.leadingSenators[1]!.rulerId).toBeUndefined();
    expect(rep.senate?.leadingSenators[1]!.domainId).toBeUndefined();
    expect(rep.senate?.leadingSenators[1]!.factionId).toBeUndefined();
  });
});
