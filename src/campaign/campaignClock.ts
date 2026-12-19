/**
 * Stage 12 Foundation: Generative Mode vs. Campaign Mode, `dd-mm-yyyy` Campaign Clock,
 * Dated World-State Snapshots, Delta Evolution Tracking & In-Game Event Chronicle.
 *
 * Pure deterministic data structures and calculations (no React/DOM dependencies).
 */

import type { SettlementRecord } from './worldEntities';
import type { DomainRecord } from '../politics/domains';
import type { DomainType, RulerCharacterRecord } from '../politics/politicsTypes';
import type { DomainDemographicSummary } from '../simulation/demographicTypes';
import type { DomainFiscalLedger } from '../simulation/economyTypes';
import type { MineRecord } from '../simulation/miningTypes';

// ---------------------------------------------------------------------------
// 1. Workspace Mode & Calendar Types
// ---------------------------------------------------------------------------

/**
 * - 'generative': GM worldbuilding mode — edit terrain, features, pops, settlements,
 *   mines, domains, and baseline numbers without cluttering the in-game chronicle.
 * - 'campaign': In-play tracking mode — `dd-mm-yyyy` clock is active, changes to domains
 *   and world state are logged as dated in-game events, and live deltas are tracked
 *   against the campaign baseline & dated snapshots.
 */
export type WorkspaceMode = 'generative' | 'campaign';

export function isWorkspaceMode(value: unknown): value is WorkspaceMode {
  return value === 'generative' || value === 'campaign';
}

/**
 * - 'standard': Gregorian-style 12-month calendar (31, 28/29, 31, 30, ...; leap years divisible by 4/400).
 * - 'fantasy_30': Uniform 12 × 30-day months (360 days/year).
 */
export type CampaignCalendarMode = 'standard' | 'fantasy_30';

export function isCampaignCalendarMode(value: unknown): value is CampaignCalendarMode {
  return value === 'standard' || value === 'fantasy_30';
}

export interface CampaignDate {
  /** 1-based day of month (1..daysInMonth). */
  day: number;
  /** 1-based month of year (1..12). */
  month: number;
  /** Integer campaign year (e.g. 1028). */
  year: number;
}

export const MIN_CAMPAIGN_YEAR = -9999;
export const MAX_CAMPAIGN_YEAR = 99999;

function clampYear(year: number): number {
  return Math.max(MIN_CAMPAIGN_YEAR, Math.min(MAX_CAMPAIGN_YEAR, Math.trunc(year)));
}

export const DEFAULT_CAMPAIGN_DATE: Readonly<CampaignDate> = {
  day: 1,
  month: 1,
  year: 1028,
};

const STANDARD_MONTH_DAYS: readonly number[] = [
  31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
];

export const MONTH_SHORT_NAMES: readonly string[] = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(
  year: number,
  month: number,
  calendarMode: CampaignCalendarMode = 'standard',
): number {
  const m = Math.max(1, Math.min(12, Math.floor(month)));
  if (calendarMode === 'fantasy_30') {
    return 30;
  }
  if (m === 2 && isLeapYear(year)) {
    return 29;
  }
  return STANDARD_MONTH_DAYS[m - 1] ?? 30;
}

export function sanitizeCampaignDate(
  raw: unknown,
  calendarMode: CampaignCalendarMode = 'standard',
  fallback: CampaignDate = DEFAULT_CAMPAIGN_DATE,
): CampaignDate {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const year =
    typeof obj.year === 'number' && Number.isFinite(obj.year)
      ? clampYear(obj.year)
      : fallback.year;
  const month =
    typeof obj.month === 'number' && Number.isFinite(obj.month)
      ? Math.max(1, Math.min(12, Math.trunc(obj.month)))
      : fallback.month;
  const maxDay = getDaysInMonth(year, month, calendarMode);
  const day =
    typeof obj.day === 'number' && Number.isFinite(obj.day)
      ? Math.max(1, Math.min(maxDay, Math.trunc(obj.day)))
      : Math.min(maxDay, fallback.day);
  return { day, month, year };
}

/**
 * Sanitizes a historical date belonging to a recorded chronicle event or world snapshot.
 * If `recordCalendarMode` is known, validates against that original calendar; otherwise
 * accepts days valid in either supported calendar so switching the live calendar mode
 * never silently rewrites or clamps historical dates on save/reload.
 */
export function sanitizeHistoricalCampaignDate(
  raw: unknown,
  recordCalendarMode?: CampaignCalendarMode | null,
  fallback: CampaignDate = DEFAULT_CAMPAIGN_DATE,
): CampaignDate {
  if (recordCalendarMode === 'standard' || recordCalendarMode === 'fantasy_30') {
    return sanitizeCampaignDate(raw, recordCalendarMode, fallback);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const year =
    typeof obj.year === 'number' && Number.isFinite(obj.year)
      ? clampYear(obj.year)
      : fallback.year;
  const month =
    typeof obj.month === 'number' && Number.isFinite(obj.month)
      ? Math.max(1, Math.min(12, Math.trunc(obj.month)))
      : fallback.month;
  const maxDay = Math.max(
    getDaysInMonth(year, month, 'standard'),
    getDaysInMonth(year, month, 'fantasy_30'),
  );
  const day =
    typeof obj.day === 'number' && Number.isFinite(obj.day)
      ? Math.max(1, Math.min(maxDay, Math.trunc(obj.day)))
      : Math.min(maxDay, fallback.day);
  return { day, month, year };
}

/** Formats a campaign date strictly as `dd-mm-yyyy` (e.g. `05-03-1028`). */
export function formatCampaignDate(date: CampaignDate): string {
  const dd = String(Math.max(1, Math.trunc(date.day))).padStart(2, '0');
  const mm = String(Math.max(1, Math.min(12, Math.trunc(date.month)))).padStart(2, '0');
  const y = Math.trunc(date.year);
  const yyyy = y < 0 ? `-${String(Math.abs(y)).padStart(4, '0')}` : String(y).padStart(4, '0');
  return `${dd}-${mm}-${yyyy}`;
}

/**
 * Parses a `dd-mm-yyyy` string (also accepts `/` or `.` separators).
 * Returns null if invalid or day exceeds the target month's length.
 */
export function parseCampaignDateInput(
  raw: string,
  calendarMode: CampaignCalendarMode = 'standard',
): CampaignDate | null {
  const trimmed = raw.trim();
  const match = /^(\d{1,2})[-/.](\d{1,2})[-/.](-?\d{1,5})$/.exec(trimmed);
  if (!match || !match[1] || !match[2] || !match[3]) return null;
  const day = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const year = Number.parseInt(match[3], 10);
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) {
    return null;
  }
  if (year !== clampYear(year) || month < 1 || month > 12) return null;
  const maxDay = getDaysInMonth(year, month, calendarMode);
  if (day < 1 || day > maxDay) return null;
  return { day, month, year };
}

export function compareCampaignDates(a: CampaignDate, b: CampaignDate): -1 | 0 | 1 {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return 0;
}

export function areCampaignDatesEqual(a: CampaignDate, b: CampaignDate): boolean {
  return a.day === b.day && a.month === b.month && a.year === b.year;
}

/** Advances (or rewinds) a campaign date by an exact integer number of days. */
export function advanceCampaignDateByDays(
  date: CampaignDate,
  deltaDays: number,
  calendarMode: CampaignCalendarMode = 'standard',
): CampaignDate {
  const steps = Number.isFinite(deltaDays) ? Math.trunc(deltaDays) : 0;
  let { day, month, year } = sanitizeCampaignDate(date, calendarMode);
  if (steps === 0) return { day, month, year };

  if (steps > 0) {
    let remaining = steps;
    while (remaining > 0) {
      const dim = getDaysInMonth(year, month, calendarMode);
      const room = dim - day;
      if (remaining <= room) {
        day += remaining;
        remaining = 0;
      } else {
        remaining -= room + 1;
        day = 1;
        month += 1;
        if (month > 12) {
          if (year === MAX_CAMPAIGN_YEAR) return { year, month: 12, day: dim };
          month = 1;
          year += 1;
        }
      }
    }
  } else {
    let remaining = -steps;
    while (remaining > 0) {
      if (remaining < day) {
        day -= remaining;
        remaining = 0;
      } else {
        remaining -= day;
        month -= 1;
        if (month < 1) {
          if (year === MIN_CAMPAIGN_YEAR) return { year, month: 1, day: 1 };
          month = 12;
          year -= 1;
        }
        day = getDaysInMonth(year, month, calendarMode);
      }
    }
  }

  return { day, month, year };
}

/**
 * Advances (or rewinds) a campaign date by an integer number of months,
 * clamping the day to the last valid day of the resulting month.
 */
export function advanceCampaignDateByMonths(
  date: CampaignDate,
  deltaMonths: number,
  calendarMode: CampaignCalendarMode = 'standard',
): CampaignDate {
  const steps = Number.isFinite(deltaMonths) ? Math.trunc(deltaMonths) : 0;
  const clean = sanitizeCampaignDate(date, calendarMode);
  if (steps === 0) return clean;

  // Stop at the first/last supported month, retaining the day when possible.
  const totalMonths = Math.max(
    MIN_CAMPAIGN_YEAR * 12,
    Math.min(MAX_CAMPAIGN_YEAR * 12 + 11, clean.year * 12 + clean.month - 1 + steps),
  );
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = totalMonths - nextYear * 12 + 1;
  const maxDay = getDaysInMonth(nextYear, nextMonth, calendarMode);
  return {
    day: Math.min(clean.day, maxDay),
    month: nextMonth,
    year: nextYear,
  };
}

/** Converts a campaign date to a monotonic integer day index for exact day-difference math. */
export function campaignDateToDayNumber(
  date: CampaignDate,
  calendarMode: CampaignCalendarMode = 'standard',
): number {
  const clean = sanitizeCampaignDate(date, calendarMode);
  if (calendarMode === 'fantasy_30') {
    return clean.year * 360 + (clean.month - 1) * 30 + (clean.day - 1);
  }
  // Exact proleptic Gregorian day count via Rata Die / Howard Hinnant algorithm
  const y = clean.year - (clean.month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400; // [0, 399]
  const m = clean.month;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + clean.day - 1; // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy; // [0, 146096]
  return era * 146097 + doe;
}

export function daysBetweenCampaignDates(
  from: CampaignDate,
  to: CampaignDate,
  calendarMode: CampaignCalendarMode = 'standard',
): number {
  return campaignDateToDayNumber(to, calendarMode) - campaignDateToDayNumber(from, calendarMode);
}

// ---------------------------------------------------------------------------
// 2. Campaign Event Log (Chronicle) & Dated World-State Snapshots
// ---------------------------------------------------------------------------

export type CampaignEventCategory =
  | 'demographics'
  | 'politics'
  | 'territory'
  | 'settlement'
  | 'economy'
  | 'mining'
  | 'military'
  | 'clock'
  | 'custom';

export const CAMPAIGN_EVENT_CATEGORIES: readonly {
  id: CampaignEventCategory;
  label: string;
  color: string;
}[] = [
  { id: 'politics', label: 'Politics & Vassalage', color: '#8c5eb8' },
  { id: 'territory', label: 'Territory & Borders', color: '#3e78b2' },
  { id: 'demographics', label: 'Population & Serfdom', color: '#4e9a63' },
  { id: 'settlement', label: 'Settlements & Strongholds', color: '#d49a3a' },
  { id: 'economy', label: 'Treasury & Taxation', color: '#c9a66b' },
  { id: 'mining', label: 'Mines & Quarries', color: '#a67c52' },
  { id: 'military', label: 'Warfare & Raids', color: '#c94c4c' },
  { id: 'clock', label: 'Time & Checkpoints', color: '#5665b8' },
  { id: 'custom', label: 'Chronicle / Game Event', color: '#3e9896' },
] as const;

export const CAMPAIGN_EVENT_CATEGORY_BY_ID: Record<
  CampaignEventCategory,
  (typeof CAMPAIGN_EVENT_CATEGORIES)[number]
> = Object.fromEntries(CAMPAIGN_EVENT_CATEGORIES.map((c) => [c.id, c])) as Record<
  CampaignEventCategory,
  (typeof CAMPAIGN_EVENT_CATEGORIES)[number]
>;

export function isCampaignEventCategory(value: unknown): value is CampaignEventCategory {
  return typeof value === 'string' && Object.hasOwn(CAMPAIGN_EVENT_CATEGORY_BY_ID, value);
}

export interface CampaignEventRecord {
  /** Stable identifier ('evt-...'). */
  id: string;
  /** In-game date when the event occurred (`dd-mm-yyyy`). */
  date: CampaignDate;
  /** Original calendar under which this event's date was recorded (preserved across calendar switches). */
  calendarMode?: CampaignCalendarMode;
  category: CampaignEventCategory;
  /** 'auto' when recorded from a Campaign Mode world edit; 'manual' for GM chronicle notes. */
  source: 'auto' | 'manual';
  title: string;
  details: string;
  /** Optional entity links for filtering and navigation. */
  domainId?: string | null;
  rulerId?: string | null;
  settlementId?: string | null;
  mineId?: string | null;
  featureId?: string | null;
  hexKey?: string | null;
  /** Optional coalescing key to merge rapid consecutive edits to the same target on the same day. */
  coalesceKey?: string;
}

export interface DomainSnapshotEntry {
  domainId: string;
  name: string;
  domainType: DomainType;
  rulerId: string | null;
  liegeDomainId: string | null;
  effectiveSixMileHexes: number;
  ruralFamilies: number;
  urbanFamilies: number;
  minerFamilies: number;
  totalFamilies: number;
  totalStrongholdValueGp: number;
  totalRevenueGp: number;
  netMonthlyIncomeGp: number;
}

export interface SettlementSnapshotEntry {
  settlementId: string;
  name: string;
  urbanFamilies: number;
  strongholdValueGp: number;
}

export interface CampaignWorldSnapshot {
  /** Stable identifier ('snp-...'). */
  id: string;
  date: CampaignDate;
  /** Original calendar under which this snapshot's date was recorded (preserved across calendar switches). */
  calendarMode?: CampaignCalendarMode;
  label: string;
  totalRuralFamilies: number;
  totalUrbanFamilies: number;
  totalMinerFamilies: number;
  totalFamilies: number;
  domainCount: number;
  rulerCount: number;
  settlementCount: number;
  mineCount: number;
  editedHexCount: number;
  totalNetMonthlyIncomeGp: number;
  domains: DomainSnapshotEntry[];
  settlements: SettlementSnapshotEntry[];
}

export interface CampaignClockState {
  workspaceMode: WorkspaceMode;
  currentDate: CampaignDate;
  startDate: CampaignDate;
  calendarMode: CampaignCalendarMode;
  /** Automatically log world edits while in Campaign Mode (default true). */
  autoLogEditsInCampaignMode: boolean;
  /** Automatically capture a dated world snapshot whenever advancing by >= 1 month (default true). */
  autoSnapshotOnMonthAdvance: boolean;
  /** Reference world snapshot captured when entering Campaign Mode (or refreshed in Gen Mode). */
  baselineSnapshot: CampaignWorldSnapshot | null;
  /** Chronological dated world snapshots for tracking evolution over time. */
  snapshots: CampaignWorldSnapshot[];
  /** Dated in-game chronicle entries (manual GM events + auto-tracked Campaign Mode edits). */
  events: CampaignEventRecord[];
}

export function createDefaultCampaignClockState(): CampaignClockState {
  return {
    workspaceMode: 'generative',
    currentDate: { ...DEFAULT_CAMPAIGN_DATE },
    startDate: { ...DEFAULT_CAMPAIGN_DATE },
    calendarMode: 'standard',
    autoLogEditsInCampaignMode: true,
    autoSnapshotOnMonthAdvance: true,
    baselineSnapshot: null,
    snapshots: [],
    events: [],
  };
}

// ---------------------------------------------------------------------------
// 3. Snapshot Capture & Evolution Delta Computation
// ---------------------------------------------------------------------------

function round2(n: number): number {
  const v = Math.round(n * 100) / 100;
  return Math.abs(v) < 1e-9 ? 0 : v;
}

export function captureWorldSnapshot(params: {
  id: string;
  date: CampaignDate;
  calendarMode?: CampaignCalendarMode;
  label: string;
  domains: readonly DomainRecord[];
  rulers: readonly RulerCharacterRecord[];
  settlements: readonly SettlementRecord[];
  mines: readonly MineRecord[];
  domainDemographics: ReadonlyMap<string, DomainDemographicSummary>;
  domainEconomies: ReadonlyMap<string, DomainFiscalLedger>;
  regionalTotals: {
    ruralFamilies: number;
    urbanFamilies: number;
    minerFamilies: number;
    totalFamilies: number;
  };
  hexStats: { total: number };
}): CampaignWorldSnapshot {
  const {
    id,
    date,
    calendarMode,
    label,
    domains,
    rulers,
    settlements,
    mines,
    domainDemographics,
    domainEconomies,
    regionalTotals,
    hexStats,
  } = params;

  let totalNetMonthlyIncomeGp = 0;
  const domainEntries: DomainSnapshotEntry[] = domains.map((d) => {
    const demo = domainDemographics.get(d.id);
    const ledger = domainEconomies.get(d.id);
    const net = ledger?.netMonthlyIncomeGp ?? 0;
    totalNetMonthlyIncomeGp += net;
    const domainType: DomainType =
      d.domainType ?? (d.isDwarvenDomain ? 'dwarven' : 'regular');
    return {
      domainId: d.id,
      name: d.name,
      domainType,
      rulerId: d.rulerId ?? null,
      liegeDomainId: d.liegeDomainId ?? null,
      effectiveSixMileHexes: round2(ledger?.effectiveSixMileHexes ?? 0),
      ruralFamilies: round2(demo?.ruralFamilies ?? ledger?.ruralFamilies ?? 0),
      urbanFamilies: round2(demo?.urbanFamilies ?? ledger?.urbanFamilies ?? 0),
      minerFamilies: round2(demo?.minerFamilies ?? ledger?.minerFamilies ?? 0),
      totalFamilies: round2(demo?.totalFamilies ?? ledger?.totalFamilies ?? 0),
      totalStrongholdValueGp: Math.round(ledger?.totalStrongholdValueGp ?? 0),
      totalRevenueGp: round2(ledger?.totalRevenueGp ?? 0),
      netMonthlyIncomeGp: round2(net),
    };
  });

  const settlementEntries: SettlementSnapshotEntry[] = settlements.map((s) => ({
    settlementId: s.id,
    name: s.name,
    urbanFamilies: Math.round(s.urbanFamilies),
    strongholdValueGp: Math.round(s.strongholdValueGp ?? 0),
  }));

  return {
    id,
    date: { ...date },
    ...(calendarMode ? { calendarMode } : {}),
    label,
    totalRuralFamilies: round2(regionalTotals.ruralFamilies),
    totalUrbanFamilies: round2(regionalTotals.urbanFamilies),
    totalMinerFamilies: round2(regionalTotals.minerFamilies),
    totalFamilies: round2(regionalTotals.totalFamilies),
    domainCount: domains.length,
    rulerCount: rulers.length,
    settlementCount: settlements.length,
    mineCount: mines.length,
    editedHexCount: hexStats.total,
    totalNetMonthlyIncomeGp: round2(totalNetMonthlyIncomeGp),
    domains: domainEntries,
    settlements: settlementEntries,
  };
}

export interface DomainEvolutionDelta {
  domainId: string;
  name: string;
  status: 'existing' | 'created' | 'removed';
  deltaFamilies: number;
  deltaRuralFamilies: number;
  deltaUrbanFamilies: number;
  deltaMinerFamilies: number;
  deltaSixMileHexes: number;
  deltaNetIncomeGp: number;
  deltaStrongholdValueGp: number;
  rulerChanged: boolean;
  liegeChanged: boolean;
  domainTypeChanged: boolean;
  currentTotalFamilies: number;
  currentNetIncomeGp: number;
}

export interface WorldEvolutionDiff {
  fromDate: CampaignDate;
  toDate: CampaignDate;
  elapsedDays: number;
  deltaRuralFamilies: number;
  deltaUrbanFamilies: number;
  deltaMinerFamilies: number;
  deltaTotalFamilies: number;
  deltaNetMonthlyIncomeGp: number;
  deltaDomainCount: number;
  deltaSettlementCount: number;
  deltaMineCount: number;
  changedDomains: DomainEvolutionDelta[];
  hasAnyChange: boolean;
}

export function diffWorldSnapshots(
  from: CampaignWorldSnapshot,
  to: CampaignWorldSnapshot,
  calendarMode: CampaignCalendarMode = 'standard',
): WorldEvolutionDiff {
  const fromById = new Map(from.domains.map((d) => [d.domainId, d]));
  const toById = new Map(to.domains.map((d) => [d.domainId, d]));
  const allIds = new Set<string>([...fromById.keys(), ...toById.keys()]);

  const changedDomains: DomainEvolutionDelta[] = [];

  for (const id of allIds) {
    const prev = fromById.get(id);
    const curr = toById.get(id);

    if (prev && curr) {
      const deltaFamilies = round2(curr.totalFamilies - prev.totalFamilies);
      const deltaRuralFamilies = round2(curr.ruralFamilies - prev.ruralFamilies);
      const deltaUrbanFamilies = round2(curr.urbanFamilies - prev.urbanFamilies);
      const deltaMinerFamilies = round2(curr.minerFamilies - prev.minerFamilies);
      const deltaSixMileHexes = round2(curr.effectiveSixMileHexes - prev.effectiveSixMileHexes);
      const deltaNetIncomeGp = round2(curr.netMonthlyIncomeGp - prev.netMonthlyIncomeGp);
      const deltaStrongholdValueGp = Math.round(
        curr.totalStrongholdValueGp - prev.totalStrongholdValueGp,
      );
      const rulerChanged = prev.rulerId !== curr.rulerId;
      const liegeChanged = prev.liegeDomainId !== curr.liegeDomainId;
      const domainTypeChanged = prev.domainType !== curr.domainType;

      if (
        deltaFamilies !== 0 ||
        deltaRuralFamilies !== 0 ||
        deltaUrbanFamilies !== 0 ||
        deltaMinerFamilies !== 0 ||
        deltaSixMileHexes !== 0 ||
        deltaNetIncomeGp !== 0 ||
        deltaStrongholdValueGp !== 0 ||
        rulerChanged ||
        liegeChanged ||
        domainTypeChanged ||
        prev.name !== curr.name
      ) {
        changedDomains.push({
          domainId: id,
          name: curr.name,
          status: 'existing',
          deltaFamilies,
          deltaRuralFamilies,
          deltaUrbanFamilies,
          deltaMinerFamilies,
          deltaSixMileHexes,
          deltaNetIncomeGp,
          deltaStrongholdValueGp,
          rulerChanged,
          liegeChanged,
          domainTypeChanged,
          currentTotalFamilies: curr.totalFamilies,
          currentNetIncomeGp: curr.netMonthlyIncomeGp,
        });
      }
    } else if (!prev && curr) {
      changedDomains.push({
        domainId: id,
        name: curr.name,
        status: 'created',
        deltaFamilies: curr.totalFamilies,
        deltaRuralFamilies: curr.ruralFamilies,
        deltaUrbanFamilies: curr.urbanFamilies,
        deltaMinerFamilies: curr.minerFamilies,
        deltaSixMileHexes: curr.effectiveSixMileHexes,
        deltaNetIncomeGp: curr.netMonthlyIncomeGp,
        deltaStrongholdValueGp: curr.totalStrongholdValueGp,
        rulerChanged: curr.rulerId !== null,
        liegeChanged: curr.liegeDomainId !== null,
        domainTypeChanged: false,
        currentTotalFamilies: curr.totalFamilies,
        currentNetIncomeGp: curr.netMonthlyIncomeGp,
      });
    } else if (prev && !curr) {
      changedDomains.push({
        domainId: id,
        name: prev.name,
        status: 'removed',
        deltaFamilies: -prev.totalFamilies,
        deltaRuralFamilies: -prev.ruralFamilies,
        deltaUrbanFamilies: -prev.urbanFamilies,
        deltaMinerFamilies: -prev.minerFamilies,
        deltaSixMileHexes: -prev.effectiveSixMileHexes,
        deltaNetIncomeGp: -prev.netMonthlyIncomeGp,
        deltaStrongholdValueGp: -prev.totalStrongholdValueGp,
        rulerChanged: false,
        liegeChanged: false,
        domainTypeChanged: false,
        currentTotalFamilies: 0,
        currentNetIncomeGp: 0,
      });
    }
  }

  changedDomains.sort((a, b) => Math.abs(b.deltaFamilies) - Math.abs(a.deltaFamilies));

  const deltaRuralFamilies = round2(to.totalRuralFamilies - from.totalRuralFamilies);
  const deltaUrbanFamilies = round2(to.totalUrbanFamilies - from.totalUrbanFamilies);
  const deltaMinerFamilies = round2(to.totalMinerFamilies - from.totalMinerFamilies);
  const deltaTotalFamilies = round2(to.totalFamilies - from.totalFamilies);
  const deltaNetMonthlyIncomeGp = round2(to.totalNetMonthlyIncomeGp - from.totalNetMonthlyIncomeGp);
  const deltaDomainCount = to.domainCount - from.domainCount;
  const deltaSettlementCount = to.settlementCount - from.settlementCount;
  const deltaMineCount = to.mineCount - from.mineCount;

  const hasAnyChange =
    deltaRuralFamilies !== 0 ||
    deltaUrbanFamilies !== 0 ||
    deltaMinerFamilies !== 0 ||
    deltaTotalFamilies !== 0 ||
    deltaNetMonthlyIncomeGp !== 0 ||
    deltaDomainCount !== 0 ||
    deltaSettlementCount !== 0 ||
    deltaMineCount !== 0 ||
    changedDomains.length > 0;

  return {
    fromDate: from.date,
    toDate: to.date,
    elapsedDays: daysBetweenCampaignDates(from.date, to.date, calendarMode),
    deltaRuralFamilies,
    deltaUrbanFamilies,
    deltaMinerFamilies,
    deltaTotalFamilies,
    deltaNetMonthlyIncomeGp,
    deltaDomainCount,
    deltaSettlementCount,
    deltaMineCount,
    changedDomains,
    hasAnyChange,
  };
}

// ---------------------------------------------------------------------------
// 4. Event Coalescing & Sanitization Helpers
// ---------------------------------------------------------------------------

export const MAX_CAMPAIGN_EVENTS = 1000;
export const MAX_CAMPAIGN_SNAPSHOTS = 240;

// Legacy records with no recorded calendar match only other legacy records.
function sameRecordedDate(
  a: Pick<CampaignEventRecord, 'date' | 'calendarMode'>,
  b: Pick<CampaignEventRecord, 'date' | 'calendarMode'>,
): boolean {
  return a.calendarMode === b.calendarMode && areCampaignDatesEqual(a.date, b.date);
}

/**
 * Appends a Campaign Mode event to the chronicle.
 * If the latest event is an `'auto'` event on the same `dd-mm-yyyy` date with the same
 * `coalesceKey`, replaces it in place so rapid numeric/text edits don't flood the log.
 */
export function appendCampaignEvent(
  events: readonly CampaignEventRecord[],
  next: CampaignEventRecord,
): CampaignEventRecord[] {
  const last = events.length > 0 ? events[events.length - 1] : null;
  if (
    last &&
    next.source === 'auto' &&
    last.source === 'auto' &&
    next.coalesceKey &&
    last.coalesceKey === next.coalesceKey &&
    sameRecordedDate(last, next)
  ) {
    const replaced = events.slice();
    replaced[replaced.length - 1] = { ...next, id: last.id };
    return replaced;
  }
  const appended = [...events, next];
  if (appended.length > MAX_CAMPAIGN_EVENTS) {
    return appended.slice(appended.length - MAX_CAMPAIGN_EVENTS);
  }
  return appended;
}

/** Appends or replaces a snapshot for the same `(calendar, date, label)`, keeping snapshots bounded. */
export function appendCampaignSnapshot(
  snapshots: readonly CampaignWorldSnapshot[],
  next: CampaignWorldSnapshot,
): CampaignWorldSnapshot[] {
  const nextList = snapshots.slice();
  const existingIdx = nextList.findIndex(
    (s) => sameRecordedDate(s, next) && s.label === next.label,
  );
  const existing = existingIdx >= 0 ? nextList[existingIdx] : undefined;
  if (existing) {
    nextList[existingIdx] = { ...next, id: existing.id };
  } else {
    nextList.push(next);
  }
  nextList.sort((a, b) => compareCampaignDates(a.date, b.date));
  if (nextList.length > MAX_CAMPAIGN_SNAPSHOTS) {
    return nextList.slice(nextList.length - MAX_CAMPAIGN_SNAPSHOTS);
  }
  return nextList;
}

function sanitizeDomainSnapshotEntry(raw: unknown): DomainSnapshotEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const domainId = typeof obj.domainId === 'string' ? obj.domainId.trim() : '';
  if (!domainId) return null;
  const domainType: DomainType =
    obj.domainType === 'barbarian' ||
    obj.domainType === 'transitional' ||
    obj.domainType === 'dwarven' ||
    obj.domainType === 'elven'
      ? obj.domainType
      : 'regular';
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? round2(v) : 0);
  return {
    domainId,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Unnamed Domain',
    domainType,
    rulerId: typeof obj.rulerId === 'string' && obj.rulerId.trim() ? obj.rulerId.trim() : null,
    liegeDomainId:
      typeof obj.liegeDomainId === 'string' && obj.liegeDomainId.trim()
        ? obj.liegeDomainId.trim()
        : null,
    effectiveSixMileHexes: Math.max(0, num(obj.effectiveSixMileHexes)),
    ruralFamilies: Math.max(0, num(obj.ruralFamilies)),
    urbanFamilies: Math.max(0, num(obj.urbanFamilies)),
    minerFamilies: Math.max(0, num(obj.minerFamilies)),
    totalFamilies: Math.max(0, num(obj.totalFamilies)),
    totalStrongholdValueGp: Math.max(0, Math.round(num(obj.totalStrongholdValueGp))),
    totalRevenueGp: num(obj.totalRevenueGp),
    netMonthlyIncomeGp: num(obj.netMonthlyIncomeGp),
  };
}

function sanitizeSettlementSnapshotEntry(raw: unknown): SettlementSnapshotEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const settlementId = typeof obj.settlementId === 'string' ? obj.settlementId.trim() : '';
  if (!settlementId) return null;
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
  return {
    settlementId,
    name:
      typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Unnamed Settlement',
    urbanFamilies: num(obj.urbanFamilies),
    strongholdValueGp: num(obj.strongholdValueGp),
  };
}

export function sanitizeCampaignWorldSnapshot(
  raw: unknown,
  fallbackId = 'snp-imported',
): CampaignWorldSnapshot | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id =
    typeof obj.id === 'string' && obj.id.trim().length > 0 ? obj.id.trim() : fallbackId;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? round2(v) : 0);
  const nonNegInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;

  const domains: DomainSnapshotEntry[] = Array.isArray(obj.domains)
    ? obj.domains
        .map(sanitizeDomainSnapshotEntry)
        .filter((d): d is DomainSnapshotEntry => d !== null)
    : [];
  const settlements: SettlementSnapshotEntry[] = Array.isArray(obj.settlements)
    ? obj.settlements
        .map(sanitizeSettlementSnapshotEntry)
        .filter((s): s is SettlementSnapshotEntry => s !== null)
    : [];
  const recordCalendarMode = isCampaignCalendarMode(obj.calendarMode)
    ? obj.calendarMode
    : undefined;

  return {
    id,
    date: sanitizeHistoricalCampaignDate(obj.date, recordCalendarMode),
    ...(recordCalendarMode ? { calendarMode: recordCalendarMode } : {}),
    label:
      typeof obj.label === 'string' && obj.label.trim().length > 0
        ? obj.label.trim()
        : 'World Snapshot',
    totalRuralFamilies: Math.max(0, num(obj.totalRuralFamilies)),
    totalUrbanFamilies: Math.max(0, num(obj.totalUrbanFamilies)),
    totalMinerFamilies: Math.max(0, num(obj.totalMinerFamilies)),
    totalFamilies: Math.max(0, num(obj.totalFamilies)),
    domainCount: nonNegInt(obj.domainCount),
    rulerCount: nonNegInt(obj.rulerCount),
    settlementCount: nonNegInt(obj.settlementCount),
    mineCount: nonNegInt(obj.mineCount),
    editedHexCount: nonNegInt(obj.editedHexCount),
    totalNetMonthlyIncomeGp: num(obj.totalNetMonthlyIncomeGp),
    domains,
    settlements,
  };
}

export function sanitizeCampaignEvents(raw: unknown): CampaignEventRecord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CampaignEventRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const id =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `evt-imported-${i + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const title =
      typeof obj.title === 'string' && obj.title.trim().length > 0
        ? obj.title.trim()
        : 'Campaign Event';
    const optStr = (v: unknown) =>
      typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;

    const domainId = optStr(obj.domainId);
    const rulerId = optStr(obj.rulerId);
    const settlementId = optStr(obj.settlementId);
    const mineId = optStr(obj.mineId);
    const featureId = optStr(obj.featureId);
    const hexKeyStr = optStr(obj.hexKey);
    const coalesceKey = optStr(obj.coalesceKey);
    const recordCalendarMode = isCampaignCalendarMode(obj.calendarMode)
      ? obj.calendarMode
      : undefined;

    out.push({
      id,
      date: sanitizeHistoricalCampaignDate(obj.date, recordCalendarMode),
      ...(recordCalendarMode ? { calendarMode: recordCalendarMode } : {}),
      category: isCampaignEventCategory(obj.category) ? obj.category : 'custom',
      source: obj.source === 'auto' ? 'auto' : 'manual',
      title,
      details: typeof obj.details === 'string' ? obj.details : '',
      ...(domainId ? { domainId } : {}),
      ...(rulerId ? { rulerId } : {}),
      ...(settlementId ? { settlementId } : {}),
      ...(mineId ? { mineId } : {}),
      ...(featureId ? { featureId } : {}),
      ...(hexKeyStr ? { hexKey: hexKeyStr } : {}),
      ...(coalesceKey ? { coalesceKey } : {}),
    });
  }
  return out.length > MAX_CAMPAIGN_EVENTS ? out.slice(out.length - MAX_CAMPAIGN_EVENTS) : out;
}

export function sanitizeCampaignClockState(raw: unknown): CampaignClockState {
  const def = createDefaultCampaignClockState();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return def;
  }
  const obj = raw as Record<string, unknown>;
  const calendarMode: CampaignCalendarMode = isCampaignCalendarMode(obj.calendarMode)
    ? obj.calendarMode
    : def.calendarMode;
  const startDate = sanitizeCampaignDate(obj.startDate, calendarMode, def.startDate);
  const currentDate = sanitizeCampaignDate(obj.currentDate, calendarMode, startDate);

  const baselineSnapshot = sanitizeCampaignWorldSnapshot(obj.baselineSnapshot, 'snp-baseline');

  const seenSnap = new Set<string>();
  const snapshots: CampaignWorldSnapshot[] = [];
  if (Array.isArray(obj.snapshots)) {
    for (let i = 0; i < obj.snapshots.length; i++) {
      const snap = sanitizeCampaignWorldSnapshot(obj.snapshots[i], `snp-imported-${i + 1}`);
      if (!snap || seenSnap.has(snap.id)) continue;
      seenSnap.add(snap.id);
      snapshots.push(snap);
    }
  }
  snapshots.sort((a, b) => compareCampaignDates(a.date, b.date));

  return {
    workspaceMode: isWorkspaceMode(obj.workspaceMode) ? obj.workspaceMode : def.workspaceMode,
    currentDate,
    startDate,
    calendarMode,
    autoLogEditsInCampaignMode:
      typeof obj.autoLogEditsInCampaignMode === 'boolean'
        ? obj.autoLogEditsInCampaignMode
        : def.autoLogEditsInCampaignMode,
    autoSnapshotOnMonthAdvance:
      typeof obj.autoSnapshotOnMonthAdvance === 'boolean'
        ? obj.autoSnapshotOnMonthAdvance
        : def.autoSnapshotOnMonthAdvance,
    baselineSnapshot,
    snapshots:
      snapshots.length > MAX_CAMPAIGN_SNAPSHOTS
        ? snapshots.slice(snapshots.length - MAX_CAMPAIGN_SNAPSHOTS)
        : snapshots,
    events: sanitizeCampaignEvents(obj.events),
  };
}
