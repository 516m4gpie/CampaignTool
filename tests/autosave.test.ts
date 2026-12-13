/// <reference types="vite/client" />
import { describe, expect, it, vi } from 'vitest';
import {
  CAMPAIGN_SCHEMA_VERSION,
  CAMPAIGN_STORAGE_KEY,
  CAMPAIGN_STORAGE_META_KEY,
  createInitialCampaignDocument,
  LEGACY_V5_STORAGE_KEY,
  loadCampaignStartup,
  parseAndMigrateCampaignDocument,
  prepareSerializedCampaign,
  readStoredCampaignRevision,
  saveCampaignToStorage,
  serializeCampaignDocument,
  type CampaignDocumentV6,
} from '../src/persistence/campaignFile';
import {
  AUTOSAVE_DEBOUNCE_MS,
  createCampaignAutosaveController,
  type AutosaveState,
} from '../src/persistence/useCampaignAutosave';
import { type DomainTerritoryPiece } from '../src/politics/domains';
import { makeDomain } from './fixtures';

function createTrackedStorage(options: { quotaBytes?: number } = {}) {
  const store = new Map<string, string>();
  let campaignWrites = 0;
  return {
    store,
    get campaignWrites() {
      return campaignWrites;
    },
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
      if (k === CAMPAIGN_STORAGE_KEY) {
        campaignWrites += 1;
      }
      store.set(k, v);
    },
  };
}

function namedCampaign(name: string) {
  return { ...createInitialCampaignDocument(), campaignName: name, updatedAt: new Date().toISOString() };
}

function buildLargeTerritoryCampaign(pieceCount: number): CampaignDocumentV6 {
  const domA = makeDomain('dom-a', 'Barony North', { color: '#3e78b2' });
  const domB = makeDomain('dom-b', 'Barony South', { color: '#3e78b2' });
  const territories: DomainTerritoryPiece[] = [];
  const cols = 100;
  for (let i = 0; i < pieceCount; i++) {
    const q = i % cols;
    const r = Math.floor(i / cols);
    territories.push({
      id: `1:${q},${r}:full`,
      domainId: i % 2 === 0 ? domA.id : domB.id,
      resolution: 1,
      q,
      r,
      part: { kind: 'full' },
    });
  }
  return createInitialCampaignDocument({
    campaignName: `Stress ${pieceCount}`,
    domains: [domA, domB],
    domainTerritories: territories,
  });
}

describe('browser storage', () => {
  it('preserves the prior save on quota failure', () => {
    const storage = createTrackedStorage();
    const first = saveCampaignToStorage(storage, namedCampaign('Original'));
    expect(first.ok).toBe(true);
    const savedBefore = storage.getItem(CAMPAIGN_STORAGE_KEY);

    const tight = createTrackedStorage({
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

  it('distinguishes empty storage from an unsupported version', () => {
    const storage = createTrackedStorage();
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

    const empty = loadCampaignStartup(createTrackedStorage());
    expect(empty.failures).toEqual([]);
    expect(empty.sourceKey).toBeNull();
  });

  it('recovers a legacy save when the current save is corrupt', () => {
    const storage = createTrackedStorage();
    storage.setItem(CAMPAIGN_STORAGE_KEY, '{not json');
    const legacy = JSON.parse(serializeCampaignDocument(namedCampaign('Legacy V5')));
    storage.setItem(LEGACY_V5_STORAGE_KEY, JSON.stringify({ ...legacy, schemaVersion: 5 }));

    const startup = loadCampaignStartup(storage);
    expect(startup.sourceKey).toBe(LEGACY_V5_STORAGE_KEY);
    expect(startup.doc.campaignName).toBe('Legacy V5');
    expect(startup.failures.map((f) => f.key)).toEqual([CAMPAIGN_STORAGE_KEY]);
  });

  it('rejects stale edits after another tab writes', () => {
    const storage = createTrackedStorage();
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

  it('atomically upgrades legacy saves with and without a separate revision marker', () => {
    for (const token of [null, 'old-token']) {
      const storage = createTrackedStorage();
      const original = serializeCampaignDocument(namedCampaign('Old'));
      storage.setItem(CAMPAIGN_STORAGE_KEY, original);
      if (token) storage.setItem(CAMPAIGN_STORAGE_META_KEY, token);
      const startup = loadCampaignStartup(storage);
      expect(startup.revision).not.toBeNull();
      expect(startup.revision).toBe(readStoredCampaignRevision(storage));
      expect(startup.failures).toEqual([]);

      const changed = original.replace('"Old"', '"New"');
      storage.setItem(CAMPAIGN_STORAGE_KEY, changed);
      for (const expectedRevision of [null, startup.revision]) {
        expect(saveCampaignToStorage(storage, startup.doc, { expectedRevision })).toMatchObject({
          ok: false, reason: 'conflict',
        });
        expect(storage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(changed);
      }
      storage.setItem(CAMPAIGN_STORAGE_KEY, original);
      const writes: string[] = [];
      const result = saveCampaignToStorage(
        {
          getItem: storage.getItem,
          setItem(key, value) {
            writes.push(key);
            storage.setItem(key, value);
          },
        },
        token ? namedCampaign('New') : startup.doc,
        { expectedRevision: startup.revision },
      );
      expect(writes).toEqual([CAMPAIGN_STORAGE_KEY]);
      if (!token) expect(storage.getItem(CAMPAIGN_STORAGE_META_KEY)).toBeNull();
      if (!result.ok) throw new Error('Failed to upgrade ' + token);
      const reloaded = loadCampaignStartup(storage);
      expect(reloaded.doc.campaignName).toBe(token ? 'New' : 'Old');
      expect(reloaded.revision).toBe(result.revision);
      expect(readStoredCampaignRevision(storage)).toBe(result.revision);
      expect(serializeCampaignDocument(reloaded.doc)).not.toContain('_autosaveRevision');
    }
  });

  it('fails closed when the revision cannot be read', () => {
    const storage = createTrackedStorage();
    const result = saveCampaignToStorage(
      {
        ...storage,
        getItem() {
          throw new Error('Access denied');
        },
      },
      namedCampaign('New'),
      { expectedRevision: null },
    );
    expect(result).toMatchObject({ ok: false, reason: 'error' });
    expect(saveCampaignToStorage(
      { setItem: storage.setItem }, namedCampaign('New'), { expectedRevision: null },
    )).toMatchObject({ ok: false, reason: 'error' });
    expect(storage.store.size).toBe(0);
  });

  it('preserves invalid saves and validates collections against their schema', () => {
    const valid = namedCampaign('Damaged');
    const malformed = [
      ['domains', 'broken'],
      ['settlements', {}],
      ['hexes6mi', []],
      ['hexes3mi', null],
      ['hexes1mi', { '0,0': 42 }],
      ['hexes6mi', { broken: { terrain: 'hills' } }],
      ['hexes3mi', { '0,0': {}, '00,0': { name: 'Collision' } }],
      ['domains', [{ id: 'a' }, { id: ' a ' }]],
      ['mines', [{ id: '', x: 1, y: 1 }]],
      ['settlements', [{ id: 's', x: null, y: 2 }]],
      ['features', [{ id: 'f', x: 1 }]],
      ['customFeatureTemplates', [null]],
      ['rulers', undefined],
      ['domainTerritories', {}],
      ['mines', null],
      ['features', ''],
      ['grid', []],
      ['mapReference', null],
      ['campaignClock', {}],
      ['simulationRules', undefined],
    ] as const;
    for (const [field, invalid] of malformed) {
      const raw = JSON.stringify({ ...valid, [field]: invalid });
      expect.soft(() => parseAndMigrateCampaignDocument(raw), field).toThrow(field);
      const storage = createTrackedStorage();
      storage.setItem(CAMPAIGN_STORAGE_KEY, raw);
      const startup = loadCampaignStartup(storage);
      expect.soft(startup.sourceKey, field).toBeNull();
      expect.soft(startup.failures, field).toHaveLength(1);
      expect.soft(storage.getItem(CAMPAIGN_STORAGE_KEY), field).toBe(raw);
    }
    expect(() => parseAndMigrateCampaignDocument('{"schemaVersion":1}')).toThrow();
    const legacy = { ...namedCampaign('Legacy'), schemaVersion: 4, domains: null };
    expect(() => parseAndMigrateCampaignDocument(JSON.stringify(legacy))).toThrow('domains');
  });
});

describe('autosave scheduling', () => {
  it('ignores only the top-level timestamp when comparing revisions', () => {
    const dom = {
      ...makeDomain('dom-note', 'Note Barony', { color: '#3e78b2' }),
      notes: 'Literal note:\n  "updatedAt": "2026-01-01T00:00:00.000Z",\nend',
    };
    const docA: CampaignDocumentV6 = {
      ...createInitialCampaignDocument({ campaignName: 'Key Check', domains: [dom] }),
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const docB: CampaignDocumentV6 = { ...docA, updatedAt: '2026-11-28T12:00:00.000Z' };
    const prepA = prepareSerializedCampaign(docA);
    const prepB = prepareSerializedCampaign(docB);

    expect(prepA.json).toBe(serializeCampaignDocument(docA));
    expect(prepA.contentKey).toBe(prepB.contentKey);
    // Note text must remain intact inside contentKey
    expect(prepA.contentKey).toContain(
      'Literal note:\\n  \\"updatedAt\\": \\"2026-01-01T00:00:00.000Z\\",\\nend',
    );
  });

  it('coalesces rapid edits and flushes once on demand', () => {
    vi.useFakeTimers();
    try {
      const storage = createTrackedStorage();
      const base = createInitialCampaignDocument({ campaignName: 'Initial' });
      const seeded = saveCampaignToStorage(storage, base);
      expect(seeded.ok).toBe(true);
      const startup = loadCampaignStartup(storage);
      expect(storage.campaignWrites).toBe(1);

      const states: AutosaveState[] = [];
      const controller = createCampaignAutosaveController({
        storage,
        initialFailures: startup.failures,
        initialRevision: startup.revision,
        initialStoredDocument: startup.doc,
        debounceMs: AUTOSAVE_DEBOUNCE_MS,
        onStateChange: (next) => states.push(next),
      });

      // Simulate typing 20 characters quickly (every 25 ms, well inside 300 ms debounce)
      let currentName = 'Initial';
      for (let i = 1; i <= 20; i++) {
        currentName = `Campaign Edit ${i}`;
        const nameSnapshot = currentName;
        controller.schedule(() => ({
          ...startup.doc,
          campaignName: nameSnapshot,
          updatedAt: new Date().toISOString(),
        }));
        vi.advanceTimersByTime(25);
      }

      // Zero writes happened while rapid edits were still in progress
      expect(storage.campaignWrites).toBe(1);
      expect(controller.hasPending()).toBe(true);

      // Once the user pauses for AUTOSAVE_DEBOUNCE_MS, exactly 1 write persists the final value
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
      expect(storage.campaignWrites).toBe(2);
      expect(controller.hasPending()).toBe(false);
      expect(loadCampaignStartup(storage).doc.campaignName).toBe('Campaign Edit 20');
      expect(states.at(-1)?.kind).toBe('ok');

      // Another edit followed immediately by tab close/hide -> flush() persists synchronously
      controller.schedule(() => ({
        ...startup.doc,
        campaignName: 'Saved Before Reload',
        updatedAt: new Date().toISOString(),
      }));
      expect(controller.hasPending()).toBe(true);
      expect(storage.campaignWrites).toBe(2);

      const flushedOk = controller.flush();
      expect(flushedOk).toBe(true);
      expect(controller.hasPending()).toBe(false);
      expect(storage.campaignWrites).toBe(3);
      expect(loadCampaignStartup(storage).doc.campaignName).toBe('Saved Before Reload');

      // Advancing timers after flush must not cause a duplicate write
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS * 2);
      expect(storage.campaignWrites).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels the timer on a tab conflict and warns before unloading', () => {
    vi.useFakeTimers();
    try {
      const storage = createTrackedStorage();
      const base = createInitialCampaignDocument({ campaignName: 'Shared' });
      saveCampaignToStorage(storage, base);
      const startup = loadCampaignStartup(storage);

      const controller = createCampaignAutosaveController({
        storage,
        initialFailures: startup.failures,
        initialRevision: startup.revision,
        initialStoredDocument: startup.doc,
        debounceMs: AUTOSAVE_DEBOUNCE_MS,
      });

      // Unchanged content after startup does not write to storage
      controller.schedule(() => ({ ...startup.doc, updatedAt: new Date().toISOString() }));
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
      expect(storage.campaignWrites).toBe(1);

      // Schedule an edit, then another tab writes to storage before the debounce expires
      controller.schedule(() => ({
        ...startup.doc,
        campaignName: 'Stale Local Edit',
        updatedAt: new Date().toISOString(),
      }));
      expect(controller.hasPending()).toBe(true);

      const otherTab = createTrackedStorage();
      saveCampaignToStorage(otherTab, base);
      controller.handleExternalStorageEvent({
        key: CAMPAIGN_STORAGE_KEY,
        newValue: otherTab.getItem(CAMPAIGN_STORAGE_KEY),
        storageArea: storage,
      });

      expect(controller.hasPending()).toBe(false);
      expect(controller.getState().kind).toBe('paused-conflict');
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS * 2);
      expect(storage.campaignWrites).toBe(1);

      // Explicit overwrite writes immediately even while paused
      controller.overwriteStorage();
      expect(storage.campaignWrites).toBe(2);
      expect(controller.getState().kind).toBe('ok');
      expect(loadCampaignStartup(storage).doc.campaignName).toBe('Stale Local Edit');

      // Quota failure during synchronous flush reports false so beforeunload can warn the GM
      const tight = createTrackedStorage({ quotaBytes: 120 });
      const tightController = createCampaignAutosaveController({
        storage: tight,
        initialFailures: [],
        initialRevision: null,
        initialStoredDocument: null,
        debounceMs: AUTOSAVE_DEBOUNCE_MS,
      });
      tightController.schedule(() => createInitialCampaignDocument({ campaignName: 'Too Big' }));
      expect(tightController.flush()).toBe(false);
      expect(tightController.getState().kind).toBe('failed');
    } finally {
      vi.useRealTimers();
    }
  });
});

it('round-trips 8,000 one-mile claims with both owners intact', () => {
  const campaign = buildLargeTerritoryCampaign(8_000);
  const timed = import.meta.env.MODE === 'performance';
  if (timed) {
    // Warm up the same serialization and migration paths before measuring.
    parseAndMigrateCampaignDocument(serializeCampaignDocument(buildLargeTerritoryCampaign(1_000)));
  }

  const start = performance.now();
  const json = serializeCampaignDocument(campaign);
  const serialized = performance.now();
  const parsed = parseAndMigrateCampaignDocument(json);
  const finished = performance.now();

  const pieces = parsed.domainTerritories;
  expect(pieces).toHaveLength(8_000);
  expect(pieces[0]!.id).toBe('1:0,0:full');
  expect(pieces[7_999]!.id).toBe('1:99,79:full');
  // The file format sorts claims, so compare owners by stable piece ID.
  const owners = new Map(campaign.domainTerritories.map((piece) => [piece.id, piece.domainId]));
  const changed = pieces.filter((piece) => {
    const matches = owners.get(piece.id) === piece.domainId;
    owners.delete(piece.id);
    return !matches;
  });
  expect(changed).toEqual([]);
  expect(owners.size).toBe(0);

  // Run wall-clock checks alone so that concurrent test workers cannot exhaust the budget.
  if (timed) {
    const saveMs = serialized - start;
    const loadMs = finished - serialized;
    console.log(`8,000 claims took ${saveMs.toFixed(1)} ms to save and ${loadMs.toFixed(1)} ms to load.`);
    expect(saveMs, 'serialization time in ms').toBeLessThan(150);
    expect(loadMs, 'parsing time in ms').toBeLessThan(150);
  }
});
