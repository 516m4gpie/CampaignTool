import { describe, expect, it } from 'vitest';
import {
  advanceCampaignDateByDays,
  advanceCampaignDateByMonths,
  appendCampaignEvent,
  appendCampaignSnapshot,
  captureWorldSnapshot,
  createDefaultCampaignClockState,
  daysBetweenCampaignDates,
  diffWorldSnapshots,
  formatCampaignDate,
  parseCampaignDateInput,
  sanitizeCampaignClockState,
} from '../src/campaign/campaignClock';
import {
  pushHistoryState,
  createHistoryState,
  redoHistoryState,
  undoHistoryState,
} from '../src/campaign/hexData';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import {
  commitTerritoryEdit,
  hexSelectionKey,
  moveWorldEntity,
  placeWorldEntity,
  type EntityPlacement,
} from '../src/campaign/worldEdits';
import type { CampaignWorldState } from '../src/campaign/worldEntities';
import { hexToImagePoint } from '../src/geometry/hexGrid';
import { createDefaultMineRecord } from '../src/simulation/mining';
import { arratGrid, cell, makeSettlement } from './fixtures';
import { assignTerritoryPieces, sanitizeDomainRecord, unassignTerritoryPieces } from '../src/politics/domains';
import { type DomainDemographicSummary } from '../src/simulation/demographicTypes';
import { createDefaultDomainFiscalSettings, type DomainFiscalLedger } from '../src/simulation/economyTypes';

describe('calendar', () => {
  it('parses dates and advances through leap years and 30-day months', () => {
    expect(formatCampaignDate({ day: 1, month: 1, year: 1028 })).toBe('01-01-1028');
    expect(formatCampaignDate({ day: 29, month: 2, year: 1028 })).toBe('29-02-1028');

    // 1028 is divisible by 4 -> leap year (Feb has 29 days); 1027 is not
    expect(parseCampaignDateInput('29-02-1028', 'standard')).toEqual({ day: 29, month: 2, year: 1028 });
    expect(parseCampaignDateInput('29-02-1027', 'standard')).toBeNull();
    expect(parseCampaignDateInput('31-04-1028', 'standard')).toBeNull();
    expect(parseCampaignDateInput('15-13-1028', 'standard')).toBeNull();

    // 30-day fantasy calendar allows 30-02 but rejects 31-01
    expect(parseCampaignDateInput('30-02-1028', 'fantasy_30')).toEqual({ day: 30, month: 2, year: 1028 });
    expect(parseCampaignDateInput('31-01-1028', 'fantasy_30')).toBeNull();
    // Leap year February crossing (1028)
    expect(advanceCampaignDateByDays({ day: 28, month: 2, year: 1028 }, 1, 'standard')).toEqual({
      day: 29,
      month: 2,
      year: 1028,
    });
    expect(advanceCampaignDateByDays({ day: 28, month: 2, year: 1028 }, 2, 'standard')).toEqual({
      day: 1,
      month: 3,
      year: 1028,
    });
    // Year boundary forward & backward
    expect(advanceCampaignDateByDays({ day: 31, month: 12, year: 1028 }, 1, 'standard')).toEqual({
      day: 1,
      month: 1,
      year: 1029,
    });
    expect(advanceCampaignDateByDays({ day: 1, month: 1, year: 1029 }, -1, 'standard')).toEqual({
      day: 31,
      month: 12,
      year: 1028,
    });

    // Month advancement with end-of-month clamping
    expect(advanceCampaignDateByMonths({ day: 31, month: 1, year: 1028 }, 1, 'standard')).toEqual({
      day: 29,
      month: 2,
      year: 1028,
    });
    expect(advanceCampaignDateByMonths({ day: 31, month: 1, year: 1027 }, 1, 'standard')).toEqual({
      day: 28,
      month: 2,
      year: 1027,
    });
    expect(advanceCampaignDateByMonths({ day: 15, month: 1, year: 1028 }, -2, 'standard')).toEqual({
      day: 15,
      month: 11,
      year: 1027,
    });

    // Exact day counts
    expect(
      daysBetweenCampaignDates({ day: 1, month: 1, year: 1028 }, { day: 1, month: 1, year: 1029 }, 'standard'),
    ).toBe(366); // 1028 is a leap year
    expect(
      daysBetweenCampaignDates({ day: 1, month: 1, year: 1028 }, { day: 1, month: 1, year: 1029 }, 'fantasy_30'),
    ).toBe(360);
  });

  it('stops at the persisted year limits in both calendars', () => {
    expect(parseCampaignDateInput('01-01--10000')).toBeNull();
    expect(parseCampaignDateInput('01-01-100000')).toBeNull();
    for (const calendar of ['standard', 'fantasy_30'] as const) {
      const first = { day: 1, month: 1, year: -9999 };
      const last = { day: calendar === 'standard' ? 31 : 30, month: 12, year: 99999 };
      for (const [date, direction] of [[first, -1], [last, 1]] as const) {
        expect(parseCampaignDateInput(formatCampaignDate(date), calendar)).toEqual(date);
        expect(advanceCampaignDateByDays(date, direction, calendar)).toEqual(date);
        expect(advanceCampaignDateByMonths(date, direction * 12, calendar)).toEqual(date);
        const doc = createInitialCampaignDocument();
        doc.campaignClock.calendarMode = calendar;
        doc.campaignClock.currentDate = advanceCampaignDateByDays(date, direction * 365, calendar);
        expect(parseAndMigrateCampaignDocument(serializeCampaignDocument(doc)).campaignClock.currentDate).toEqual(date);
      }
    }
  });

  it('retains historical dates and transitional domains when switching calendars', () => {
    const doc = createInitialCampaignDocument({ campaignName: 'Calendar Test' });
    const clock = createDefaultCampaignClockState();
    clock.workspaceMode = 'campaign';
    clock.calendarMode = 'fantasy_30'; // switched away from standard
    clock.currentDate = { day: 30, month: 1, year: 1028 };
    clock.events = [
      {
        id: 'evt-std',
        date: { day: 31, month: 1, year: 1028 },
        calendarMode: 'standard',
        category: 'custom',
        source: 'manual',
        title: 'Recorded under standard calendar',
        details: '',
      },
      {
        id: 'evt-legacy',
        date: { day: 31, month: 1, year: 1028 },
        category: 'custom',
        source: 'manual',
        title: 'Legacy event without calendarMode',
        details: '',
      },
    ];
    const transDom = sanitizeDomainRecord(
      { id: 'dom-tr', name: 'Border March', domainType: 'transitional' },
      '#d49a3a',
    );
    clock.snapshots = [
      captureWorldSnapshot({
        id: 'snp-1',
        date: { day: 31, month: 1, year: 1028 },
        calendarMode: 'standard',
        label: 'Jan 31 Checkpoint',
        domains: [transDom],
        rulers: [],
        settlements: [],
        mines: [],
        domainDemographics: new Map(),
        domainEconomies: new Map(),
        regionalTotals: { ruralFamilies: 0, urbanFamilies: 0, minerFamilies: 0, totalFamilies: 0 },
        hexStats: { total: 0 },
      }),
    ];
    doc.campaignClock = clock;

    const serialized = serializeCampaignDocument(doc);
    const reloaded = parseAndMigrateCampaignDocument(serialized);

    expect(reloaded.campaignClock.events[0]!.date).toEqual({ day: 31, month: 1, year: 1028 });
    expect(reloaded.campaignClock.events[0]!.calendarMode).toBe('standard');
    expect(reloaded.campaignClock.events[1]!.date).toEqual({ day: 31, month: 1, year: 1028 });
    expect(reloaded.campaignClock.snapshots[0]!.date).toEqual({ day: 31, month: 1, year: 1028 });
    expect(reloaded.campaignClock.snapshots[0]!.domains[0]!.domainType).toBe('transitional');

    // Also verify Feb 30 from fantasy_30 survives switching back to standard
    const backToStd = sanitizeCampaignClockState({
      ...reloaded.campaignClock,
      calendarMode: 'standard',
      events: [
        {
          id: 'evt-f30',
          date: { day: 30, month: 2, year: 1028 },
          calendarMode: 'fantasy_30',
          category: 'custom',
          source: 'manual',
          title: 'Feb 30 festival',
          details: '',
        },
      ],
    });
    expect(backToStd.events[0]!.date).toEqual({ day: 30, month: 2, year: 1028 });
  });
});

describe('history', () => {
  it('captures world snapshots and computes domain & regional evolution deltas', () => {
    const domA = sanitizeDomainRecord(
      { id: 'dom-a', name: 'Crownlands', domainType: 'regular', rulerId: 'rlr-1' },
      '#c94c4c',
    );
    const domB = sanitizeDomainRecord(
      { id: 'dom-b', name: 'West March', domainType: 'regular', liegeDomainId: 'dom-a' },
      '#3e78b2',
    );

    const makeLedger = (domainId: string, hexes: number, totalFam: number, netGp: number) =>
      ({
        domainId,
        fiscal: createDefaultDomainFiscalSettings(),
        effectiveSixMileHexes: hexes,
        ruralFamilies: totalFam,
        urbanFamilies: 0,
        minerFamilies: 0,
        totalFamilies: totalFam,
        totalStrongholdValueGp: 30_000,
        totalRevenueGp: netGp + 500,
        netMonthlyIncomeGp: netGp,
      }) as unknown as DomainFiscalLedger;

    const baseline = captureWorldSnapshot({
      id: 'snp-base',
      date: { day: 1, month: 1, year: 1028 },
      label: 'Campaign Baseline',
      domains: [domA],
      rulers: [],
      settlements: [],
      mines: [],
      domainDemographics: new Map<string, DomainDemographicSummary>(),
      domainEconomies: new Map([[domA.id, makeLedger(domA.id, 2, 500, 3200)]]),
      regionalTotals: { ruralFamilies: 500, urbanFamilies: 0, minerFamilies: 0, totalFamilies: 500 },
      hexStats: { total: 2 },
    });

    // Two months later: Crownlands grew by +120 families & +800 gp/mo, and West March was founded
    const later = captureWorldSnapshot({
      id: 'snp-mar',
      date: { day: 1, month: 3, year: 1028 },
      label: 'Spring Checkpoint',
      domains: [{ ...domA, rulerId: 'rlr-2' }, domB],
      rulers: [],
      settlements: [],
      mines: [],
      domainDemographics: new Map<string, DomainDemographicSummary>(),
      domainEconomies: new Map([
        [domA.id, makeLedger(domA.id, 2, 620, 4000)],
        [domB.id, makeLedger(domB.id, 1, 200, 1100)],
      ]),
      regionalTotals: { ruralFamilies: 820, urbanFamilies: 0, minerFamilies: 0, totalFamilies: 820 },
      hexStats: { total: 3 },
    });

    const diff = diffWorldSnapshots(baseline, later, 'standard');
    expect(diff.elapsedDays).toBe(60); // Jan (31) + Feb (29, leap year 1028)
    expect(diff).toMatchObject({
      deltaTotalFamilies: 320,
      deltaNetMonthlyIncomeGp: 1900,
      deltaDomainCount: 1,
      hasAnyChange: true,
    });

    const aDelta = diff.changedDomains.find((d) => d.domainId === domA.id)!;
    expect(aDelta).toMatchObject({
      status: 'existing',
      deltaFamilies: 120,
      deltaNetIncomeGp: 800,
      rulerChanged: true,
    });

    const bDelta = diff.changedDomains.find((d) => d.domainId === domB.id)!;
    expect(bDelta.status).toBe('created');
    expect(bDelta.deltaFamilies).toBe(200);

    const d1 = { day: 5, month: 3, year: 1028 };
    const d2 = { ...d1, day: 6 };
    // Snapshots sort chronologically & sanitize malformed state safely
    const s2 = captureWorldSnapshot({
      id: 'snp-2',
      date: d2,
      label: 'Day 6',
      domains: [],
      rulers: [],
      settlements: [],
      mines: [],
      domainDemographics: new Map(),
      domainEconomies: new Map(),
      regionalTotals: { ruralFamilies: 0, urbanFamilies: 0, minerFamilies: 0, totalFamilies: 0 },
      hexStats: { total: 0 },
    });
    const s1 = { ...s2, id: 'snp-1', date: d1, label: 'Day 5' };
    const snaps = appendCampaignSnapshot(appendCampaignSnapshot([], s2), s1);
    expect(snaps.map((s) => s.id)).toEqual(['snp-1', 'snp-2']);

    let history = [s1]; // Legacy snapshot without a recorded calendar.
    for (const calendarMode of ['standard', 'fantasy_30', 'standard'] as const) {
      history = appendCampaignSnapshot(history, { ...s1, calendarMode, id: calendarMode });
    }
    expect(history.map((s) => s.id)).toEqual(['snp-1', 'standard', 'fantasy_30']);

    const sanitized = sanitizeCampaignClockState({
      workspaceMode: 'invalid',
      currentDate: { day: 99, month: 2, year: 1027 },
      calendarMode: 'standard',
    });
    expect(sanitized.workspaceMode).toBe(createDefaultCampaignClockState().workspaceMode);
    expect(sanitized.currentDate).toEqual({ day: 28, month: 2, year: 1027 });
  });

  it('coalesces repeated edits only for the same key, day and automatic source', () => {
    const d1 = { day: 5, month: 3, year: 1028 };
    const d2 = { ...d1, day: 6 };

    function edit(id: string, details: string, coalesceKey: string, date = d1) {
      return {
        id,
        date,
        category: 'politics' as const,
        source: 'auto' as const,
        title: 'Updated domain Barony',
        domainId: 'dom-1',
        details,
        coalesceKey,
      };
    }
    const [a, b, c] = [cell(6).coord, cell(6, 1).coord, cell(6, 2).coord] as const;
    expect(hexSelectionKey(6, [a, b])).toBe(hexSelectionKey(6, [b, a]));
    expect(hexSelectionKey(6, [a, b])).not.toBe(hexSelectionKey(6, [b, c]));
    expect(hexSelectionKey(6, [a, b])).not.toBe(hexSelectionKey(3, [a, b]));

    const liege = 'domain:dom-1:liegeDomainId';
    let calendars = appendCampaignEvent([], edit('legacy', '', liege));
    for (const calendarMode of ['standard', 'fantasy_30', 'fantasy_30'] as const) {
      calendars = appendCampaignEvent(calendars, { ...edit(calendarMode, '', liege), calendarMode });
    }
    expect(calendars.map((e) => e.id)).toEqual(['legacy', 'standard', 'fantasy_30']);
    const ruler = 'domain:dom-1:rulerId';
    let events = appendCampaignEvent([], edit('e1', 'Allegiance → Empire', liege));
    events = appendCampaignEvent(events, edit('e2', 'Ruler → Baron Vane', ruler));
    expect(events.map((e) => e.details)).toEqual(['Allegiance → Empire', 'Ruler → Baron Vane']);
    events = appendCampaignEvent(events, edit('e3', 'Ruler → Lady Elara', ruler));
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ id: 'e2', details: 'Ruler → Lady Elara' });
    events = appendCampaignEvent(events, edit('e4', 'Ruler → Lord Ash', ruler, d2));
    expect(events).toHaveLength(3);
    events = appendCampaignEvent(events, { ...edit('e5', 'Manual entry', ruler, d2), source: 'manual' });
    expect(events).toHaveLength(4);
  });

  function world(): CampaignWorldState {
    const doc = createInitialCampaignDocument();
    doc.campaignClock.workspaceMode = 'campaign';
    doc.campaignClock.autoLogEditsInCampaignMode = true;
    return { ...doc, hexLayers: doc };
  }

  it('records creation and drop together with each marker, including its link and undo', () => {
    const origin = cell(6).coord;
    const { x, y } = hexToImagePoint(origin, ...arratGrid);
    const to = hexToImagePoint(cell(6, 2).coord, ...arratGrid);
    const placements: EntityPlacement[] = [
      { kind: 'settlement', record: makeSettlement('town', x, y, 100) },
      { kind: 'mine', record: createDefaultMineRecord({ id: 'mine', x, y, depositType: 'iron' }) },
      { kind: 'feature', record: {
        id: 'ruin', x, y, category: 'valuable', name: 'Ruin', subtypeId: 'valuable:ruin',
        subtypeLabel: 'Ruin', tags: [], customColor: null, notes: '',
      } },
    ];
    for (const placement of placements) {
      const initial = world();
      const entity = { kind: placement.kind, id: placement.record.id };
      const placed = placeWorldEntity(initial, placement, 6, origin);
      expect(moveWorldEntity(placed, entity, { x, y }, 6, ...arratGrid)).toBe(placed);
      const moved = moveWorldEntity(placed, entity, to, 6, ...arratGrid);
      const events = sanitizeCampaignClockState(moved.campaignClock).events;
      expect(events.map((e) => e.hexKey)).toEqual(['0,0', '2,0']);
      for (const event of events) expect(event).toHaveProperty(`${entity.kind}Id`, entity.id);
      expect(moved[`${entity.kind}s`][0]).toMatchObject(to);
      const history = pushHistoryState(pushHistoryState(createHistoryState(initial), placed), moved);
      const undone = undoHistoryState(history);
      expect(undone.present).toBe(placed);
      expect(undoHistoryState(undone).present).toBe(initial);
      initial.campaignClock.autoLogEditsInCampaignMode = false;
      expect(placeWorldEntity(initial, placement, 6, origin).campaignClock.events).toHaveLength(0);
    }
  });

  it('summarizes all batches once per stroke and undoes the territory and event together', () => {
    const initial = world();
    let history = createHistoryState(initial);
    const stroke = { baseline: initial, eventId: 'brush-1' };
    const cells = Array.from({ length: 175 }, (_, q) => cell(6, q));
    for (const batch of [cells.slice(0, 100), cells.slice(90)]) {
      const domainTerritories = assignTerritoryPieces(history.present.domainTerritories, 'a', batch);
      const next = { ...history.present, domainTerritories };
      const commit = () => commitTerritoryEdit(history, next, 'assign', 'a', stroke);
      const firstPass = commit();
      expect(commit()).toEqual(firstPass);
      history = firstPass;
    }
    expect(history.past).toHaveLength(1);
    expect(history.present.domainTerritories).toHaveLength(175);
    expect(history.present.campaignClock.events).toMatchObject([{ id: 'brush-1', details: 'Changed 175 hexes' }]);
    const undone = undoHistoryState(history);
    expect(undone.present).toBe(initial);
    expect(redoHistoryState(undone).present).toBe(history.present);
    const erase = { baseline: history.present, eventId: 'brush-2' };
    for (const batch of [cells.slice(0, 5), cells.slice(4, 8)]) {
      const domainTerritories = unassignTerritoryPieces(history.present.domainTerritories, batch);
      history = commitTerritoryEdit(history, { ...history.present, domainTerritories }, 'unassign', undefined, erase);
    }
    expect(history.present.campaignClock.events.map((e) => e.details)).toEqual(['Changed 175 hexes', 'Changed 8 hexes']);
    expect(undoHistoryState(history).present).toBe(erase.baseline);
  });
});
