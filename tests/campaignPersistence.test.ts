import { describe, expect, it } from 'vitest';
import { setHexCivilizedStatus, updateHexRecords } from '../src/campaign/hexData';
import {
  CAMPAIGN_SCHEMA_VERSION,
  CAMPAIGN_STORAGE_KEY,
  LEGACY_STAGE2_STORAGE_KEY,
  createInitialCampaignDocument,
  loadCampaignFromStorage,
  parseAndMigrateCampaignDocument,
  saveCampaignToStorage,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';

// Deliberately independent of current defaults. Add a collection only when its schema introduced it.
function legacySave(schemaVersion: number, contents: Record<string, unknown>) {
  return JSON.stringify({
    schemaVersion,
    app: 'C1028',
    campaignName: 'Arrat v' + schemaVersion,
    updatedAt: '2026-11-27T15:00:00.000Z',
    mapReference: { fileName: 'hexless map.webp', width: 5800, height: 6200 },
    calibration: { pixelsPerMile: 24 },
    grid: { visible: true, hexMiles: 6, orientation: 'flat-top', originX: 54.3, originY: 122 },
    hexes6mi: { '10,4': { q: 10, r: 4, name: 'Old County', civilized: true, terrain: 'farmland' } },
    ...(schemaVersion >= 2 && {
      hexes3mi: { '2,1': { name: 'River Bend', hasRiver: true } }, hexes1mi: {},
    }),
    ...(schemaVersion >= 3 && {
      settlements: [{ id: 'town', x: 54, y: 122, urbanFamilies: 125 }],
      features: [], customFeatureTemplates: [],
    }),
    ...(schemaVersion >= 4 && {
      domains: [{ id: 'march', name: 'March', seatSettlementId: 'town' }],
      domainTerritories: [{ domainId: 'march', resolution: 6, q: 10, r: 4, part: { kind: 'full' } }],
    }),
    ...(schemaVersion >= 5 && { demographicRules: { personsPerFamily: 6 } }),
    ...(schemaVersion >= 7 && {
      mines: [{ id: 'pit', x: 54, y: 122, depositType: 'iron' }], miningRules: { humanGrossMultiplier: 0.8 },
    }),
    ...(schemaVersion >= 8 && {
      rulers: [{ id: 'ruler', name: 'Ada' }], politicsRules: { titleCultureSet: 'auran' },
    }),
    ...(schemaVersion >= 9 && {
      campaignClock: { workspaceMode: 'campaign', currentDate: { day: 1, month: 5, year: 1028 } },
    }),
    ...(schemaVersion >= 10 && { simulationRules: { useStagnantDomainsRule: true } }),
    ...contents,
  });
}

describe('campaign files', () => {
  it('recovers the old grid-only save and upgrades it on the next edit', () => {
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

    migrated.hexes6mi = updateHexRecords(migrated.hexes6mi, [{ q: 2, r: 3 }], (r) =>
      setHexCivilizedStatus(r, true),
    );
    saveCampaignToStorage(fakeStorage, migrated);
    expect(store.has(CAMPAIGN_STORAGE_KEY)).toBe(true);
    const reloaded = loadCampaignFromStorage(fakeStorage);
    expect(reloaded.hexes6mi['2,3']!.civilized).toBe(true);
    expect(reloaded.hexes6mi['2,3']!.terrain).toBe('farmland');
    expect(store.has(LEGACY_STAGE2_STORAGE_KEY)).toBe(true);
  });
});

describe('schema migration', () => {
  it('upgrades v1–v10 campaigns without dropping data or requiring fields from later versions', () => {
    for (let version = 1; version <= 10; version++) {
      const label = 'v' + version;
      const migrated = parseAndMigrateCampaignDocument(legacySave(version, {}));
      expect(migrated, label).toMatchObject({
        schemaVersion: CAMPAIGN_SCHEMA_VERSION,
        campaignName: 'Arrat ' + label,
        hexes6mi: { '10,4': { name: 'Old County', hasRiver: false, hasMaritimeAccess: false } },
        settlements: version >= 3 ? [{ id: 'town', urbanFamilies: 125 }] : [],
        domains: version >= 4 ? [{ id: 'march', seatSettlementId: 'town' }] : [],
        domainTerritories: version >= 4 ? [{ domainId: 'march', q: 10, r: 4 }] : [],
        demographicRules: { personsPerFamily: version >= 5 ? 6 : 5 },
        mines: version >= 7 ? [{ id: 'pit', depositType: 'iron' }] : [],
        miningRules: { humanGrossMultiplier: version >= 7 ? 0.8 : 0.7 },
        rulers: version >= 8 ? [{ id: 'ruler', name: 'Ada' }] : [],
        campaignClock: { currentDate: { day: 1, month: version >= 9 ? 5 : 1, year: 1028 } },
        simulationRules: { useStagnantDomainsRule: version >= 10 },
      });
      if (version >= 8) expect(migrated.politicsRules.titleCultureSet, label).toBe('auran');
      if (version >= 2) expect(migrated.hexes3mi['2,1'], label).toMatchObject({ name: 'River Bend', hasRiver: true });
      else expect(migrated.hexes3mi, label).toEqual({});
      const json = serializeCampaignDocument(migrated);
      expect(serializeCampaignDocument(parseAndMigrateCampaignDocument(json)), label).toEqual(json);
    }
  });

  it('v10 · round-trips government and senate settings', () => {
    const legacy = legacySave(10, {
      domains: [
        { id: 'dom-republic', name: 'Republic of Arrat', kind: 'kingdom' },
        { id: 'dom-march', name: 'Raknar March', liegeDomainId: 'dom-republic' },
      ],
      rulers: [{ id: 'rlr-consul', name: 'Valerian' }],
      domainTerritories: [],
    });
    const migrated = parseAndMigrateCampaignDocument(legacy);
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

  it('falls back for inherited property names in imported catalogs', () => {
    const doc = createInitialCampaignDocument();
    const parsed = parseAndMigrateCampaignDocument(JSON.stringify({
      ...doc,
      domains: [{ id: 'a', kind: 'toString', classification: 'constructor', domainType: '__proto__',
        fiscal: { monopolies: [{ id: 'm', tier: 'constructor' }] } }],
      settlements: [{ id: 's', x: 1, y: 1, settlementType: 'toString', marketClassOverride: '__proto__' }],
      features: [{ id: 'f', x: 1, y: 1, category: 'constructor' }],
      mines: [{ id: 'm', x: 1, y: 1, depositType: 'constructor', laborRegime: 'toString' }],
      hexes6mi: { '0,0': { terrain: 'toString', notes: 'Keep' } },
      campaignClock: { ...doc.campaignClock, events: [{ id: 'e', category: '__proto__' }] },
    }));
    expect(parsed.domains[0]).toMatchObject({ kind: 'barony', classification: 'civilized' });
    expect(parsed.domains[0]?.domainType).toBeUndefined();
    expect(parsed.domains[0]?.fiscal?.monopolies?.[0]).toMatchObject({ tier: 'common', ratePerFamilyGp: 0.17 });
    expect(parsed.settlements[0]).toMatchObject({ settlementType: 'village', marketClassOverride: null });
    expect(parsed.features[0]?.category).toBe('custom');
    expect(parsed.mines[0]).toMatchObject({ depositType: 'iron', laborRegime: 'human_seasonal' });
    expect(parsed.hexes6mi['0,0']).toMatchObject({ terrain: null, notes: 'Keep' });
    expect(parsed.campaignClock.events[0]?.category).toBe('custom');
  });
});
