import { describe, expect, it } from 'vitest';
import {
  advanceCampaignDateByDays,
  advanceCampaignDateByMonths,
  appendCampaignSnapshot,
  captureWorldSnapshot,
  createDefaultCampaignClockState,
  daysBetweenCampaignDates,
  diffWorldSnapshots,
  formatCampaignDate,
  parseCampaignDateInput,
  sanitizeCampaignClockState,
} from '../src/campaign/campaignClock';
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
    const feb = { day: 28, month: 2, year: 1028 };
    expect(advanceCampaignDateByDays(feb, 1, 'standard')).toEqual({ ...feb, day: 29 });
    expect(advanceCampaignDateByDays(feb, 2, 'standard')).toEqual({ ...feb, day: 1, month: 3 });
    for (const [year, lastDay] of [[1027, 28], [1028, 29]] as const) {
      expect(advanceCampaignDateByMonths({ day: 31, month: 1, year }, 1, 'standard'))
        .toEqual({ day: lastDay, month: 2, year });
    }

    const jan = { day: 1, month: 1, year: 1028 };
    for (const [calendar, length, december] of [['standard', 366, 31], ['fantasy_30', 360, 30]] as const) {
      const next = { ...jan, year: 1029 };
      expect(daysBetweenCampaignDates(jan, next, calendar)).toBe(length);
      expect(advanceCampaignDateByDays(next, -1, calendar)).toEqual({ day: december, month: 12, year: 1028 });
      const first = { ...jan, year: -9999 };
      const last = { day: december, month: 12, year: 99999 };
      for (const [date, step] of [[first, -1], [last, 1]] as const) {
        expect(parseCampaignDateInput(formatCampaignDate(date), calendar)).toEqual(date);
        expect(advanceCampaignDateByDays(date, step, calendar)).toEqual(date);
        expect(advanceCampaignDateByMonths(date, step * 12, calendar)).toEqual(date);
      }
    }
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

});
