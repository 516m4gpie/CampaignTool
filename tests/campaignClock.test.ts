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
import { sanitizeDomainRecord } from '../src/politics/domains';
import { createDefaultDomainFiscalSettings } from '../src/simulation/economyTypes';
import type { DomainFiscalLedger } from '../src/simulation/economyTypes';
import type { DomainDemographicSummary } from '../src/simulation/demographicTypes';

describe('Stage 12: Generative vs Campaign Mode & dd-mm-yyyy Clock', () => {
  it('formats, parses, and validates dd-mm-yyyy dates across leap years and 30-day fantasy calendars', () => {
    expect(formatCampaignDate({ day: 1, month: 1, year: 1028 })).toBe('01-01-1028');
    expect(formatCampaignDate({ day: 29, month: 2, year: 1028 })).toBe('29-02-1028');

    // 1028 is divisible by 4 -> leap year (Feb has 29 days); 1027 is not
    expect(parseCampaignDateInput('29-02-1028', 'standard')).toEqual({
      day: 29,
      month: 2,
      year: 1028,
    });
    expect(parseCampaignDateInput('29-02-1027', 'standard')).toBeNull();
    expect(parseCampaignDateInput('31-04-1028', 'standard')).toBeNull();
    expect(parseCampaignDateInput('15-13-1028', 'standard')).toBeNull();

    // 30-day fantasy calendar allows 30-02 but rejects 31-01
    expect(parseCampaignDateInput('30-02-1028', 'fantasy_30')).toEqual({
      day: 30,
      month: 2,
      year: 1028,
    });
    expect(parseCampaignDateInput('31-01-1028', 'fantasy_30')).toBeNull();
  });

  it('advances and rewinds dates accurately by days and months across boundaries', () => {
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
      daysBetweenCampaignDates(
        { day: 1, month: 1, year: 1028 },
        { day: 1, month: 1, year: 1029 },
        'standard',
      ),
    ).toBe(366); // 1028 is a leap year
    expect(
      daysBetweenCampaignDates(
        { day: 1, month: 1, year: 1028 },
        { day: 1, month: 1, year: 1029 },
        'fantasy_30',
      ),
    ).toBe(360);
  });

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
      regionalTotals: {
        ruralFamilies: 500,
        urbanFamilies: 0,
        minerFamilies: 0,
        totalFamilies: 500,
      },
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
      regionalTotals: {
        ruralFamilies: 820,
        urbanFamilies: 0,
        minerFamilies: 0,
        totalFamilies: 820,
      },
      hexStats: { total: 3 },
    });

    const diff = diffWorldSnapshots(baseline, later, 'standard');
    expect(diff.elapsedDays).toBe(60); // Jan (31) + Feb (29, leap year 1028)
    expect(diff.deltaTotalFamilies).toBe(320);
    expect(diff.deltaNetMonthlyIncomeGp).toBe(1900);
    expect(diff.deltaDomainCount).toBe(1);
    expect(diff.hasAnyChange).toBe(true);

    const aDelta = diff.changedDomains.find((d) => d.domainId === domA.id)!;
    expect(aDelta.status).toBe('existing');
    expect(aDelta.deltaFamilies).toBe(120);
    expect(aDelta.deltaNetIncomeGp).toBe(800);
    expect(aDelta.rulerChanged).toBe(true);

    const bDelta = diff.changedDomains.find((d) => d.domainId === domB.id)!;
    expect(bDelta.status).toBe('created');
    expect(bDelta.deltaFamilies).toBe(200);
  });

  it('coalesces rapid same-day auto events without collapsing manual events or different days', () => {
    const d1 = { day: 5, month: 3, year: 1028 };
    const d2 = { day: 6, month: 3, year: 1028 };

    let events = appendCampaignEvent([], {
      id: 'evt-1',
      date: d1,
      category: 'settlement',
      source: 'auto',
      title: 'Updated settlement Arrat',
      details: 'Urban 150 → 160 fam',
      coalesceKey: 'settlement:stl-1',
    });
    // Same day, same coalesceKey -> coalesces into evt-1
    events = appendCampaignEvent(events, {
      id: 'evt-2',
      date: d1,
      category: 'settlement',
      source: 'auto',
      title: 'Updated settlement Arrat',
      details: 'Urban 160 → 175 fam',
      coalesceKey: 'settlement:stl-1',
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.id).toBe('evt-1');
    expect(events[0]!.details).toBe('Urban 160 → 175 fam');

    // Manual event on same day never coalesces
    events = appendCampaignEvent(events, {
      id: 'evt-3',
      date: d1,
      category: 'military',
      source: 'manual',
      title: 'Orc raid repelled at East Ford',
      details: '12 militia lost',
    });
    expect(events).toHaveLength(2);

    // Next day same coalesceKey -> new entry
    events = appendCampaignEvent(events, {
      id: 'evt-4',
      date: d2,
      category: 'settlement',
      source: 'auto',
      title: 'Updated settlement Arrat',
      details: 'Urban 175 → 190 fam',
      coalesceKey: 'settlement:stl-1',
    });
    expect(events).toHaveLength(3);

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
});
