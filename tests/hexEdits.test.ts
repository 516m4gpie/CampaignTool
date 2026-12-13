import { describe, expect, it } from 'vitest';
import {
  addTagsToHex,
  createDefaultHexRecord,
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
  assignTerritoryPieces,
  normalizeTerritoryPieces,
  unassignTerritoryPieces,
  type TerritoryAssignmentEntry,
} from '../src/politics/domains';
import { cell, eastHalf, westHalf } from './fixtures';

describe('hex edits', () => {
  it('defaults civilized cells to farmland and lets the GM override wilderness eligibility', () => {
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
    const layer = { '0,0': createDefaultHexRecord({ q: 0, r: 0 }) };
    expect(updateHexRecords(layer, [], (h) => h)).toBe(layer);

    const coords = [
      { q: 10, r: 5 },
      { q: 11, r: 5 },
      { q: 12, r: 5 },
    ];
    let hexes: Record<string, HexRecord> = {};

    // Bulk declare first two civilized, third remains uncivilized with orc domain override
    hexes = updateHexRecords(hexes, coords.slice(0, 2), (rec) => setHexCivilizedStatus(rec, true));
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
    expect(summary).toMatchObject({
      count: 3,
      civilizedCount: 2,
      uncivilizedCount: 1,
      domainsEnabledCount: 3,
      uncivilizedDomainsCount: 1,
      commonTerrain: 'mixed',
    });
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
    const step1 = updateHexRecords(history.present, [{ q: 1, r: 1 }], (r) => setHexCivilizedStatus(r, true));
    history = pushHistoryState(history, step1, 2);

    const step2 = updateHexRecords(history.present, [{ q: 1, r: 1 }], (r) => ({ ...r, terrain: 'hills' }));
    history = pushHistoryState(history, step2, 2);

    expect(history.present['1,1']!.terrain).toBe('hills');
    history = undoHistoryState(history);
    expect(history.present['1,1']!.terrain).toBe('farmland');
    history = undoHistoryState(history);
    expect(history.present['1,1']).toBeUndefined();
    history = redoHistoryState(history);
    expect(history.present['1,1']!.terrain).toBe('farmland');
  });

  it('normalizes conflicts and reassembles complementary claims after filtered erasure', () => {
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

    const positive = { kind: 'half', axis: 'horizontal', side: 'positive' } as const;
    const negative = { ...positive, side: 'negative' } as const;
    const retained = [
      { id: '1:1,0:half:horizontal:positive', domainId: 'dom-a', resolution: 1, q: 1, r: 0, part: positive },
      { id: '1:2,0:half:horizontal:positive', domainId: 'dom-b', resolution: 1, q: 2, r: 0, part: positive },
    ];
    expect(normalized).toEqual([
      { id: '1:0,0:full', domainId: 'dom-b', resolution: 1, q: 0, r: 0, part: { kind: 'full' } },
      retained[0],
      { id: '1:1,0:half:horizontal:negative', domainId: 'dom-b', resolution: 1, q: 1, r: 0, part: negative },
      retained[1],
    ]);
    const afterUnassign = unassignTerritoryPieces(normalized, [cell(1, 0, 0, westHalf), cell(1, 1)], 'dom-b');
    expect(afterUnassign).toEqual([
      { id: '1:0,0:half:vertical:positive', domainId: 'dom-b', resolution: 1, q: 0, r: 0, part: eastHalf },
      ...retained,
    ]);
    const coalesced = assignTerritoryPieces(afterUnassign, 'dom-b', [cell(1, 0, 0, westHalf)]);
    expect(coalesced.find((p) => p.q === 0 && p.r === 0)?.part).toEqual({ kind: 'full' });
  });
});
