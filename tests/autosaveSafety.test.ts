import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_SCHEMA_VERSION,
  CAMPAIGN_STORAGE_KEY,
  CAMPAIGN_STORAGE_META_KEY,
  LEGACY_V5_STORAGE_KEY,
  createInitialCampaignDocument,
  loadCampaignStartup,
  parseAndMigrateCampaignDocument,
  readStoredCampaignRevision,
  saveCampaignToStorage,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';

function createFakeStorage(options: { quotaBytes?: number } = {}) {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      if (options.quotaBytes !== undefined) {
        let used = 0;
        for (const [key, value] of store) if (key !== k) used += key.length + value.length;
        if (used + k.length + v.length > options.quotaBytes) {
          const err = new Error('The quota has been exceeded.');
          err.name = 'QuotaExceededError';
          throw err;
        }
      }
      store.set(k, v);
    },
  };
}

function namedCampaign(name: string) {
  return { ...createInitialCampaignDocument(), campaignName: name, updatedAt: new Date().toISOString() };
}

describe('autosave safety (review findings #3, #4, #5)', () => {
  it('reports quota failures instead of swallowing them and leaves the previous save intact', () => {
    const storage = createFakeStorage();
    const first = saveCampaignToStorage(storage, namedCampaign('Original'));
    expect(first.ok).toBe(true);
    const savedBefore = storage.getItem(CAMPAIGN_STORAGE_KEY);

    const tight = createFakeStorage({
      quotaBytes: [...storage.store].reduce((n, [k, v]) => n + k.length + v.length, 0) + 10,
    });
    for (const [k, v] of storage.store) tight.store.set(k, v);
    const result = saveCampaignToStorage(tight, namedCampaign('Renamed '.repeat(500)));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('error');
      if (result.reason === 'error') expect(result.error).toMatch(/quota/i);
    }
    expect(tight.getItem(CAMPAIGN_STORAGE_KEY)).toBe(savedBefore);
    expect(loadCampaignStartup(tight).doc.campaignName).toBe('Original');
  });

  it('distinguishes unreadable current storage from missing storage and preserves the bad entry', () => {
    const storage = createFakeStorage();
    const unsupported = JSON.stringify({
      ...JSON.parse(serializeCampaignDocument(namedCampaign('Future'))),
      schemaVersion: CAMPAIGN_SCHEMA_VERSION + 1,
    });
    storage.setItem(CAMPAIGN_STORAGE_KEY, unsupported);

    const startup = loadCampaignStartup(storage);
    expect(startup.sourceKey).toBeNull();
    expect(startup.failures).toHaveLength(1);
    expect(startup.failures[0]!.key).toBe(CAMPAIGN_STORAGE_KEY);
    expect(startup.failures[0]!.error).toMatch(/newer than supported/);
    // Loading must never write; the unreadable entry stays byte-identical.
    expect(storage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(unsupported);

    const empty = loadCampaignStartup(createFakeStorage());
    expect(empty.failures).toEqual([]);
    expect(empty.sourceKey).toBeNull();
  });

  it('continues to legacy keys when the current key is unreadable, still reporting the failure', () => {
    const storage = createFakeStorage();
    storage.setItem(CAMPAIGN_STORAGE_KEY, '{not json');
    const legacy = JSON.parse(serializeCampaignDocument(namedCampaign('Legacy V5')));
    storage.setItem(LEGACY_V5_STORAGE_KEY, JSON.stringify({ ...legacy, schemaVersion: 5 }));

    const startup = loadCampaignStartup(storage);
    expect(startup.sourceKey).toBe(LEGACY_V5_STORAGE_KEY);
    expect(startup.doc.campaignName).toBe('Legacy V5');
    expect(startup.failures.map((f) => f.key)).toEqual([CAMPAIGN_STORAGE_KEY]);
  });

  it('refuses a stale-tab save (including view-only changes) after another tab has written', () => {
    const storage = createFakeStorage();
    saveCampaignToStorage(storage, namedCampaign('Shared'));

    // Both tabs open the same stored revision.
    const tabA = loadCampaignStartup(storage);
    const tabB = loadCampaignStartup(storage);
    expect(tabA.revision).not.toBeNull();
    expect(tabA.revision).toBe(tabB.revision);

    // Tab A renames and autosaves.
    const savedA = saveCampaignToStorage(
      storage,
      { ...tabA.doc, campaignName: 'Renamed in A', updatedAt: new Date().toISOString() },
      { expectedRevision: tabA.revision },
    );
    expect(savedA.ok).toBe(true);

    // Tab B only switches the view resolution; its write must be refused.
    const viewOnly = { ...tabB.doc, grid: { ...tabB.doc.grid, hexMiles: 3 as const } };
    const savedB = saveCampaignToStorage(storage, viewOnly, { expectedRevision: tabB.revision });
    expect(savedB.ok).toBe(false);
    if (!savedB.ok) expect(savedB.reason).toBe('conflict');
    expect(loadCampaignStartup(storage).doc.campaignName).toBe('Renamed in A');

    // Tab A keeps saving normally with its updated revision.
    if (!savedA.ok) throw new Error('unreachable');
    const savedA2 = saveCampaignToStorage(
      storage,
      { ...tabA.doc, campaignName: 'Renamed again', updatedAt: new Date().toISOString() },
      { expectedRevision: savedA.revision },
    );
    expect(savedA2.ok).toBe(true);

    // Explicit overwrite (no expected revision) is still possible as a GM choice.
    const forced = saveCampaignToStorage(storage, viewOnly);
    expect(forced.ok).toBe(true);
    expect(loadCampaignStartup(storage).doc.grid.hexMiles).toBe(3);
  });

  it('treats a pre-existing save without a revision marker as compatible on first write', () => {
    const storage = createFakeStorage();
    storage.setItem(CAMPAIGN_STORAGE_KEY, serializeCampaignDocument(namedCampaign('Old Save')));
    const startup = loadCampaignStartup(storage);
    expect(startup.revision).toBeNull();
    expect(startup.failures).toEqual([]);
    const result = saveCampaignToStorage(storage, startup.doc, { expectedRevision: startup.revision });
    expect(result.ok).toBe(true);
    expect(storage.getItem(CAMPAIGN_STORAGE_META_KEY)).toBeNull();
    expect(readStoredCampaignRevision(storage)).not.toBeNull();
  });
});

describe('campaign file structure and atomic browser saves', () => {
  it.each([
    ['domains', 'broken'], ['settlements', {}], ['hexes6mi', []], ['hexes3mi', null],
    ['hexes1mi', { '0,0': 42 }], ['customFeatureTemplates', [null]], ['rulers', undefined],
    ['domainTerritories', {}], ['mines', null], ['features', ''], ['grid', []],
    ['mapReference', null], ['campaignClock', {}], ['simulationRules', undefined],
  ] as const)('rejects invalid %s before sanitizing or replacing data', (field, invalid) => {
    const raw = JSON.stringify({ ...namedCampaign('Damaged'), [field]: invalid });
    expect(() => parseAndMigrateCampaignDocument(raw)).toThrow(field);
    const storage = createFakeStorage();
    storage.setItem(CAMPAIGN_STORAGE_KEY, raw);
    const startup = loadCampaignStartup(storage);
    expect(startup.sourceKey).toBeNull();
    expect(startup.failures).toHaveLength(1);
    expect(storage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(raw);
  });

  it('rejects truncated legacy files and malformed collections introduced in that version', () => {
    expect(() => parseAndMigrateCampaignDocument('{"schemaVersion":1}')).toThrow();
    const legacy = { ...namedCampaign('Legacy'), schemaVersion: 4, domains: null };
    expect(() => parseAndMigrateCampaignDocument(JSON.stringify(legacy))).toThrow('domains');
  });

  it('migrates a split v11 save in one write and keeps the revision out of exports', () => {
    const storage = createFakeStorage();
    storage.setItem(CAMPAIGN_STORAGE_KEY, serializeCampaignDocument(namedCampaign('Old')));
    storage.setItem(CAMPAIGN_STORAGE_META_KEY, 'old-token');
    const startup = loadCampaignStartup(storage);
    expect(startup.revision).toBe('old-token');
    const writes: string[] = [];
    const result = saveCampaignToStorage({
      getItem: storage.getItem,
      setItem(key, value) {
        writes.push(key);
        storage.setItem(key, value);
      },
    }, namedCampaign('New'), { expectedRevision: startup.revision });
    expect(writes).toEqual([CAMPAIGN_STORAGE_KEY]);
    if (!result.ok) throw new Error('Expected the migration to succeed');
    const reloaded = loadCampaignStartup(storage);
    expect(reloaded.doc.campaignName).toBe('New');
    expect(reloaded.revision).toBe(result.revision);
    expect(readStoredCampaignRevision(storage)).toBe(result.revision);
    expect(serializeCampaignDocument(reloaded.doc)).not.toContain('_autosaveRevision');
  });

  it('refuses to write when checking the revision fails, even with no previous token', () => {
    const storage = createFakeStorage();
    const result = saveCampaignToStorage({
      ...storage,
      getItem() { throw new Error('Access denied'); },
    }, namedCampaign('New'), { expectedRevision: null });
    expect(result).toMatchObject({ ok: false, reason: 'error' });
    expect(storage.store.size).toBe(0);
  });
});
