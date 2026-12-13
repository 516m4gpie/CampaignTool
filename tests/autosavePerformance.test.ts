import { describe, expect, it, vi } from 'vitest';
import {
  CAMPAIGN_STORAGE_KEY,
  createInitialCampaignDocument,
  loadCampaignStartup,
  parseAndMigrateCampaignDocument,
  prepareSerializedCampaign,
  saveCampaignToStorage,
  serializeCampaignDocument,
  type CampaignDocumentV6,
} from '../src/persistence/campaignFile';
import {
  AUTOSAVE_DEBOUNCE_MS,
  createCampaignAutosaveController,
  type AutosaveState,
} from '../src/persistence/useCampaignAutosave';
import {
  assignTerritoryPieces,
  normalizeTerritoryPieces,
  unassignTerritoryPieces,
  type DomainRecord,
  type DomainTerritoryPiece,
  type TerritoryAssignmentEntry,
} from '../src/politics/domains';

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

function makeDomain(id: string, name: string): DomainRecord {
  return {
    id,
    name,
    kind: 'barony',
    customKindLabel: '',
    classification: 'civilized',
    color: '#3e78b2',
    seatSettlementId: null,
    tags: [],
    notes: '',
  };
}

function buildLargeTerritoryCampaign(pieceCount: number): CampaignDocumentV6 {
  const domA = makeDomain('dom-a', 'Barony North');
  const domB = makeDomain('dom-b', 'Barony South');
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

describe('autosave performance & territory normalization (review finding #14)', () => {
  it('normalizeTerritoryPieces preserves exact split, coalesce, conflict, and unassign semantics', () => {
    const entries: TerritoryAssignmentEntry[] = [
      // Cell (0,0): full dom-a -> east half dom-b splits -> west half dom-b coalesces to full dom-b
      { domainId: 'dom-a', resolution: 1, coord: { q: -0, r: -0 }, part: { kind: 'full' } },
      {
        domainId: 'dom-b',
        resolution: 1,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
      {
        domainId: 'dom-b',
        resolution: 1,
        coord: { q: 0, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'negative' },
      },
      // Cell (1,0): full dom-a -> north half dom-b splits into south dom-a + north dom-b
      { domainId: 'dom-a', resolution: 1, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      {
        domainId: 'dom-b',
        resolution: 1,
        coord: { q: 1, r: 0 },
        part: { kind: 'half', axis: 'horizontal', side: 'negative' },
      },
      // Cell (2,0): vertical half then conflicting horizontal half replaces it cleanly
      {
        domainId: 'dom-a',
        resolution: 1,
        coord: { q: 2, r: 0 },
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
      {
        domainId: 'dom-b',
        resolution: 1,
        coord: { q: 2, r: 0 },
        part: { kind: 'half', axis: 'horizontal', side: 'positive' },
      },
    ];

    const normalized = normalizeTerritoryPieces(entries);
    expect(normalized).toEqual([
      { id: '1:0,0:full', domainId: 'dom-b', resolution: 1, q: 0, r: 0, part: { kind: 'full' } },
      {
        id: '1:1,0:half:horizontal:positive',
        domainId: 'dom-a',
        resolution: 1,
        q: 1,
        r: 0,
        part: { kind: 'half', axis: 'horizontal', side: 'positive' },
      },
      {
        id: '1:1,0:half:horizontal:negative',
        domainId: 'dom-b',
        resolution: 1,
        q: 1,
        r: 0,
        part: { kind: 'half', axis: 'horizontal', side: 'negative' },
      },
      {
        id: '1:2,0:half:horizontal:positive',
        domainId: 'dom-b',
        resolution: 1,
        q: 2,
        r: 0,
        part: { kind: 'half', axis: 'horizontal', side: 'positive' },
      },
    ]);

    // Verify batch assign + unassign with filterDomainId on the indexed implementation
    const afterUnassign = unassignTerritoryPieces(
      normalized,
      [
        { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
        { resolution: 1, coord: { q: 1, r: 0 }, part: { kind: 'full' } },
      ],
      'dom-b',
    );
    expect(afterUnassign).toEqual([
      {
        id: '1:0,0:half:vertical:positive',
        domainId: 'dom-b',
        resolution: 1,
        q: 0,
        r: 0,
        part: { kind: 'half', axis: 'vertical', side: 'positive' },
      },
      {
        id: '1:1,0:half:horizontal:positive',
        domainId: 'dom-a',
        resolution: 1,
        q: 1,
        r: 0,
        part: { kind: 'half', axis: 'horizontal', side: 'positive' },
      },
      {
        id: '1:2,0:half:horizontal:positive',
        domainId: 'dom-b',
        resolution: 1,
        q: 2,
        r: 0,
        part: { kind: 'half', axis: 'horizontal', side: 'positive' },
      },
    ]);

    // Re-assigning complementary half coalesces (0,0) back to full
    const coalesced = assignTerritoryPieces(afterUnassign, 'dom-b', [
      { resolution: 1, coord: { q: 0, r: 0 }, part: { kind: 'half', axis: 'vertical', side: 'negative' } },
    ]);
    expect(coalesced.find((p) => p.q === 0 && p.r === 0)?.part).toEqual({ kind: 'full' });
  });

  it('serializes and parses 8,000 one-mile pieces accurately in linear time (no quadratic blowup)', () => {
    const doc1k = buildLargeTerritoryCampaign(1_000);
    const doc8k = buildLargeTerritoryCampaign(8_000);

    // Warm up JIT once
    const warmJson = serializeCampaignDocument(doc1k);
    parseAndMigrateCampaignDocument(warmJson);

    const t0 = performance.now();
    const json8k = serializeCampaignDocument(doc8k);
    const serializeMs = performance.now() - t0;

    const t1 = performance.now();
    const parsed8k = parseAndMigrateCampaignDocument(json8k);
    const parseMs = performance.now() - t1;

    expect(parsed8k.domainTerritories).toHaveLength(8_000);
    expect(parsed8k.domainTerritories[0]!.id).toBe('1:0,0:full');
    expect(parsed8k.domainTerritories[7_999]!.id).toBe('1:99,79:full');

    // Previously ~368ms serialize / ~356ms parse due to O(N^2) scanning;
    // with O(N) cell indexing, both complete well under 150ms even on slow CI CPUs.
    expect(serializeMs).toBeLessThan(150);
    expect(parseMs).toBeLessThan(150);
  });

  it('prepareSerializedCampaign normalizes only the top-level updatedAt for contentKey comparison', () => {
    const dom = {
      ...makeDomain('dom-note', 'Note Barony'),
      notes: 'Literal note:\n  "updatedAt": "2026-01-01T00:00:00.000Z",\nend',
    };
    const docA: CampaignDocumentV6 = {
      ...createInitialCampaignDocument({
        campaignName: 'Key Check',
        domains: [dom],
      }),
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const docB: CampaignDocumentV6 = {
      ...docA,
      updatedAt: '2026-11-28T12:00:00.000Z',
    };
    const prepA = prepareSerializedCampaign(docA);
    const prepB = prepareSerializedCampaign(docB);

    expect(prepA.json).toBe(serializeCampaignDocument(docA));
    expect(prepA.contentKey).toBe(prepB.contentKey);
    // Note text must remain intact inside contentKey
    expect(prepA.contentKey).toContain('Literal note:\\n  \\"updatedAt\\": \\"2026-01-01T00:00:00.000Z\\",\\nend');
  });

  it('coalesces rapid edits into a single storage write and flushes promptly on demand', () => {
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

  it('cancels pending debounced saves on external tab conflict and warns on failed flush', () => {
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
