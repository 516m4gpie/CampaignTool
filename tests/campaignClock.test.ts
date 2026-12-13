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
  DEFAULT_HISTORY_LIMIT,
  commitGestureHistoryState,
  createHistoryState,
  redoHistoryState,
  undoHistoryState,
} from '../src/campaign/hexData';
import {
  createInitialCampaignDocument,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
} from '../src/persistence/campaignFile';
import { sanitizeDomainRecord } from '../src/politics/domains';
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
    const liege = 'domain:dom-1:liegeDomainId';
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

  it('groups a 175-piece brush drag into 1 undo step without exceeding the 50-step limit, and is StrictMode-safe', () => {
    interface State {
      pieces: number[];
    }
    const initial: State = { pieces: [] };
    let history = createHistoryState(initial);

    // Start brush stroke: capture pre-drag baseline
    const baseline = history.present;
    for (let i = 1; i <= 175; i += 1) {
      const next: State = { pieces: [...history.present.pieces, i] };
      // Simulate React StrictMode invoking the updater twice with the same prev state
      const strictPass1 = commitGestureHistoryState(history, next, baseline, DEFAULT_HISTORY_LIMIT);
      const strictPass2 = commitGestureHistoryState(history, next, baseline, DEFAULT_HISTORY_LIMIT);
      expect(strictPass2).toEqual(strictPass1);
      history = strictPass1;
    }

    expect(history.present.pieces).toHaveLength(175);
    expect(history.past).toHaveLength(1);

    // One Undo removes all 175 pieces
    const undone = undoHistoryState(history);
    expect(undone.present.pieces).toEqual([]);
    expect(undone.past).toHaveLength(0);

    // One Redo restores all 175 pieces
    const redone = redoHistoryState(undone);
    expect(redone.present.pieces).toHaveLength(175);

    // A second distinct brush gesture pushes a second independent undo step
    const baseline2 = redone.present;
    let afterSecond = commitGestureHistoryState(redone, { pieces: [...redone.present.pieces, 176] }, baseline2);
    afterSecond = commitGestureHistoryState(
      afterSecond,
      { pieces: [...afterSecond.present.pieces, 177] },
      baseline2,
    );
    expect(afterSecond.past).toHaveLength(2);
    expect(undoHistoryState(afterSecond).present.pieces).toHaveLength(175);
    expect(undoHistoryState(undoHistoryState(afterSecond)).present.pieces).toHaveLength(0);
  });
});
