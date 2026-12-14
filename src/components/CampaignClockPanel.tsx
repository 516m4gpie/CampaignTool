import { SectionNav } from './SectionNav';
import type { SectionRequest } from './workspaceNavigation';
import { memo, useEffect, useMemo, useState } from 'react';
import { formatSignedDelta } from '../utils/formatters';
import {
  CAMPAIGN_EVENT_CATEGORIES,
  CAMPAIGN_EVENT_CATEGORY_BY_ID,
  MONTH_SHORT_NAMES,
  diffWorldSnapshots,
  formatCampaignDate,
  parseCampaignDateInput,
  type CampaignCalendarMode,
  type CampaignClockState,
  type CampaignDate,
  type CampaignEventCategory,
  type CampaignWorldSnapshot,
  type WorkspaceMode,
} from '../campaign/campaignClock';
import type { DomainRecord } from '../politics/domains';

interface CampaignClockPanelProps {
  sectionRequest?: SectionRequest;
  clock: CampaignClockState;
  liveSnapshot: CampaignWorldSnapshot;
  domains: readonly DomainRecord[];
  onSwitchWorkspaceMode: (mode: WorkspaceMode) => void;
  onSetDate: (next: CampaignDate) => void;
  onAdvanceDays: (days: number) => void;
  onAdvanceMonths: (months: number) => void;
  onChangeCalendarMode: (mode: CampaignCalendarMode) => void;
  onChangeClockOption: (
    patch: Partial<
      Pick<CampaignClockState, 'autoLogEditsInCampaignMode' | 'autoSnapshotOnMonthAdvance'>
    >,
  ) => void;
  onCaptureBaseline: () => void;
  onCaptureSnapshot: (label?: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onAddManualEvent: (input: {
    category: CampaignEventCategory;
    title: string;
    details: string;
    domainId: string | null;
  }) => void;
  onDeleteEvent: (eventId: string) => void;
  onClearAutoEvents: () => void;
  onOpenDomain: (domainId: string) => void;
  onOpenMonthlyTurn?: () => void;
  onClose: () => void;
}

export const CampaignClockPanel = memo(function CampaignClockPanel({
  sectionRequest,
  clock,
  liveSnapshot,
  domains,
  onSwitchWorkspaceMode,
  onSetDate,
  onAdvanceDays,
  onAdvanceMonths,
  onChangeCalendarMode,
  onChangeClockOption,
  onCaptureBaseline,
  onCaptureSnapshot,
  onDeleteSnapshot,
  onAddManualEvent,
  onDeleteEvent,
  onClearAutoEvents,
  onOpenDomain,
  onOpenMonthlyTurn,
  onClose,
}: CampaignClockPanelProps) {
  const formattedCurrent = formatCampaignDate(clock.currentDate);
  const [dateDraft, setDateDraft] = useState(formattedCurrent);
  const [dateError, setDateError] = useState<string | null>(null);
  const [snapshotLabelDraft, setSnapshotLabelDraft] = useState('');
  const [rawCompareTargetId, setCompareTargetId] = useState<string>('baseline');

  // Manual chronicle event form
  const [eventCategory, setEventCategory] = useState<CampaignEventCategory>('custom');
  const [eventTitle, setEventTitle] = useState('');
  const [eventDetails, setEventDetails] = useState('');
  const [rawEventDomainId, setEventDomainId] = useState<string>('');

  // Chronicle filters
  const [filterSource, setFilterSource] = useState<'all' | 'manual' | 'auto'>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterQuery, setFilterQuery] = useState('');
  const [showAllSnapshots, setShowAllSnapshots] = useState(false);
  const [showAllChronicle, setShowAllChronicle] = useState(false);

  useEffect(() => {
    setDateDraft(formattedCurrent);
    setDateError(null);
  }, [formattedCurrent]);

  const domainById = useMemo(() => new Map(domains.map((d) => [d.id, d])), [domains]);

  // Derive validated IDs against live snapshots/domains so deleted entries never linger (M-25)
  const compareTargetId = useMemo(() => {
    if (rawCompareTargetId === 'baseline' && clock.baselineSnapshot) {
      return 'baseline';
    }
    if (clock.snapshots.some((s) => s.id === rawCompareTargetId)) {
      return rawCompareTargetId;
    }
    if (clock.baselineSnapshot) {
      return 'baseline';
    }
    return clock.snapshots[0]?.id ?? '';
  }, [rawCompareTargetId, clock.baselineSnapshot, clock.snapshots]);

  const eventDomainId = rawEventDomainId && domainById.has(rawEventDomainId) ? rawEventDomainId : '';

  const compareSnapshot = useMemo<CampaignWorldSnapshot | null>(() => {
    if (compareTargetId === 'baseline') {
      return clock.baselineSnapshot;
    }
    return clock.snapshots.find((s) => s.id === compareTargetId) ?? null;
  }, [compareTargetId, clock.baselineSnapshot, clock.snapshots]);

  const evolutionDiff = useMemo(() => {
    if (!compareSnapshot) return null;
    return diffWorldSnapshots(compareSnapshot, liveSnapshot, clock.calendarMode);
  }, [compareSnapshot, liveSnapshot, clock.calendarMode]);

  const filteredEvents = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return clock.events
      .slice()
      .reverse()
      .filter((ev) => {
        if (filterSource !== 'all' && ev.source !== filterSource) return false;
        if (filterCategory !== 'all' && ev.category !== filterCategory) return false;
        if (q) {
          const domName = ev.domainId ? domainById.get(ev.domainId)?.name ?? '' : '';
          const haystack = `${formatCampaignDate(ev.date)} ${ev.title} ${ev.details} ${domName}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      });
  }, [clock.events, filterSource, filterCategory, filterQuery, domainById]);

  const handleApplyDate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseCampaignDateInput(dateDraft, clock.calendarMode);
    if (!parsed) {
      setDateError('Enter a valid dd-mm-yyyy date (e.g. 15-03-1028).');
      return;
    }
    setDateError(null);
    onSetDate(parsed);
  };

  const handleAddEventSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = eventTitle.trim();
    if (!trimmed) return;
    onAddManualEvent({
      category: eventCategory,
      title: trimmed,
      details: eventDetails.trim(),
      domainId: eventDomainId || null,
    });
    setEventTitle('');
    setEventDetails('');
  };

  const isCampaign = clock.workspaceMode === 'campaign';
  const monthLabel = MONTH_SHORT_NAMES[clock.currentDate.month - 1] ?? '';

  return (
    <aside
      id="campaign-clock-panel"
      className="controls-drawer controls-drawer--wide"
      aria-label="Campaign Mode, Clock, World Evolution, and Chronicle"
    >
      <div className="drawer-header">
        <div>
          <h2 className="drawer-title">
            {isCampaign ? 'Campaign Mode & Timeline' : 'Generative Mode & Start Clock'}
          </h2>
          <p className="drawer-subtitle">
            {isCampaign
              ? `In-game tracking active · ${formattedCurrent} (${monthLabel})`
              : `GM worldbuilding setup · Start date ${formatCampaignDate(clock.startDate)}`}
          </p>
        </div>
        <button
          id="close-clock-panel-btn"
          type="button"
          className="btn-dismiss"
          aria-label="Close Campaign Timeline panel"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <SectionNav label="Campaign sections" request={sectionRequest} items={[
        ['workspace-mode-section', 'Mode'],
        ['clock-section', 'Clock'],
        ['evolution-section', 'Evolution'],
        ['chronicle-section', 'Chronicle'],
      ]} />
      <div className="drawer-body">
        {/* 1. Generative vs Campaign Mode Switcher */}
        <section className="drawer-section" id="workspace-mode-section">
          <div className="field-label-row">
            <h3 className="section-heading">Workspace Mode</h3>
            <span
              id="clock-mode-badge"
              className={`domain-pill ${isCampaign ? 'domain-pill--enabled' : 'domain-pill--mixed'}`}
            >
              {isCampaign ? 'Campaign Mode (In-Play)' : 'Generative Mode (Setup)'}
            </span>
          </div>

          <div className="button-row">
            <button
              id="drawer-mode-generative-btn"
              type="button"
              className={`btn btn-sm${!isCampaign ? ' btn-toggled' : ''}`}
              aria-pressed={!isCampaign}
              onClick={() => onSwitchWorkspaceMode('generative')}
            >
              Generative Mode
            </button>
            <button
              id="drawer-mode-campaign-btn"
              type="button"
              className={`btn btn-sm${isCampaign ? ' btn-toggled' : ' btn-primary'}`}
              aria-pressed={isCampaign}
              onClick={() => onSwitchWorkspaceMode('campaign')}
            >
              Campaign Mode
            </button>
          </div>

          <p className="field-hint">
            {isCampaign
              ? 'Campaign Mode tracks in-game world evolution at the current dd-mm-yyyy date. Edits to hexes, populations, settlements, mines, domains, and rulers are logged as dated chronicle entries and compared against the campaign baseline.'
              : 'Generative Mode is for GM worldbuilding: place terrain, features, settlements, mines, domains, and baseline populations freely without generating in-game chronicle entries. Switching to Campaign Mode captures a baseline snapshot automatically.'}
          </p>
        </section>

        {/* 2. dd-mm-yyyy Clock & Time Stepper */}
        <section className="drawer-section" id="clock-section">
          <div className="field-label-row">
            <h3 className="section-heading">
              {isCampaign ? 'Campaign Clock (dd-mm-yyyy)' : 'Campaign Start Date (dd-mm-yyyy)'}
            </h3>
            <span id="clock-current-date-readout" className="mono-badge">
              {formattedCurrent}
            </span>
          </div>

          <form className="inline-input-row" onSubmit={handleApplyDate}>
            <input
              id="clock-date-input"
              type="text"
              className="text-input mono-value"
              placeholder="dd-mm-yyyy"
              aria-label="Campaign date in dd-mm-yyyy format"
              value={dateDraft}
              onChange={(e) => {
                setDateDraft(e.target.value);
                setDateError(null);
              }}
            />
            <button id="clock-apply-date-btn" type="submit" className="btn btn-xs btn-primary">
              Set Date
            </button>
          </form>
          {dateError && (
            <div className="demo-warning-box" role="alert">
              {dateError}
            </div>
          )}

          <div className="button-row" style={{ flexWrap: 'wrap' }}>
            <button
              id="clock-prev-month-btn"
              type="button"
              className="btn btn-xs"
              title="Step back 1 month"
              onClick={() => onAdvanceMonths(-1)}
            >
              −1 Month
            </button>
            <button
              id="clock-prev-day-btn"
              type="button"
              className="btn btn-xs"
              title="Step back 1 day"
              onClick={() => onAdvanceDays(-1)}
            >
              −1 Day
            </button>
            <button
              id="clock-next-day-btn"
              type="button"
              className="btn btn-xs btn-primary"
              title="Advance 1 day"
              onClick={() => onAdvanceDays(1)}
            >
              +1 Day
            </button>
            <button
              id="clock-next-week-btn"
              type="button"
              className="btn btn-xs"
              title="Advance 7 days (1 week)"
              onClick={() => onAdvanceDays(7)}
            >
              +7 Days
            </button>
            <button
              id="clock-next-month-btn"
              type="button"
              className="btn btn-xs btn-primary"
              title="Advance 1 month"
              onClick={() => onAdvanceMonths(1)}
            >
              +1 Month
            </button>
            <button
              id="clock-next-year-btn"
              type="button"
              className="btn btn-xs"
              title="Advance 12 months (1 year)"
              onClick={() => onAdvanceMonths(12)}
            >
              +1 Year
            </button>
          </div>

          {onOpenMonthlyTurn && (
            <button
              id="open-monthly-turn-from-clock-btn"
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onOpenMonthlyTurn}
            >
              Run Monthly Morale &amp; Growth Turn (Stage 11)…
            </button>
          )}

          <div className="fiscal-settings-box">
            <div className="field-block">
              <label htmlFor="clock-calendar-mode-select">Calendar System</label>
              <select
                id="clock-calendar-mode-select"
                className="select-input"
                value={clock.calendarMode}
                onChange={(e) =>
                  onChangeCalendarMode(
                    e.target.value === 'fantasy_30' ? 'fantasy_30' : 'standard',
                  )
                }
              >
                <option value="standard">Standard 12-Month (28/29/30/31 days)</option>
                <option value="fantasy_30">Uniform 12 × 30-Day Months (360 days/yr)</option>
              </select>
            </div>

            <label className="toggle-row" htmlFor="clock-autolog-toggle">
              <span>Auto-log map &amp; domain edits while in Campaign Mode</span>
              <input
                id="clock-autolog-toggle"
                type="checkbox"
                checked={clock.autoLogEditsInCampaignMode}
                onChange={(e) =>
                  onChangeClockOption({ autoLogEditsInCampaignMode: e.target.checked })
                }
              />
            </label>

            <label className="toggle-row" htmlFor="clock-autosnap-toggle">
              <span>Auto-capture world snapshot when advancing by month</span>
              <input
                id="clock-autosnap-toggle"
                type="checkbox"
                checked={clock.autoSnapshotOnMonthAdvance}
                onChange={(e) =>
                  onChangeClockOption({ autoSnapshotOnMonthAdvance: e.target.checked })
                }
              />
            </label>
          </div>
        </section>

        {/* 3. World & Domain Evolution Tracker (Snapshots & Baseline Deltas) */}
        <section className="drawer-section" id="evolution-section">
          <div className="field-label-row">
            <h3 className="section-heading">World State Evolution</h3>
            <span className="muted-inline">
              {clock.baselineSnapshot
                ? `Baseline: ${formatCampaignDate(clock.baselineSnapshot.date)}`
                : 'No baseline yet'}
            </span>
          </div>

          <div className="inline-input-row">
            <input
              id="snapshot-label-input"
              type="text"
              className="text-input"
              aria-label="Snapshot label"
              placeholder="Snapshot label (optional, e.g. End of Spring)…"
              value={snapshotLabelDraft}
              onChange={(e) => setSnapshotLabelDraft(e.target.value)}
            />
            <button
              id="capture-snapshot-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => {
                onCaptureSnapshot(snapshotLabelDraft.trim() || undefined);
                setSnapshotLabelDraft('');
              }}
            >
              + Snapshot
            </button>
            <button
              id="capture-baseline-btn"
              type="button"
              className="btn btn-xs"
              title="Set or refresh the Campaign Baseline snapshot to the current world state"
              onClick={onCaptureBaseline}
            >
              {clock.baselineSnapshot ? 'Reset Baseline' : 'Set Baseline'}
            </button>
          </div>

          {(clock.baselineSnapshot || clock.snapshots.length > 0) && (
            <div className="field-block">
              <label htmlFor="evolution-compare-select">Compare Current State Against</label>
              <select
                id="evolution-compare-select"
                className="select-input"
                value={compareTargetId}
                onChange={(e) => setCompareTargetId(e.target.value)}
              >
                {clock.baselineSnapshot && (
                  <option value="baseline">
                    Campaign Baseline ({formatCampaignDate(clock.baselineSnapshot.date)}) —{' '}
                    {Math.round(clock.baselineSnapshot.totalFamilies).toLocaleString()} fam
                  </option>
                )}
                {clock.snapshots.map((snap) => (
                  <option key={snap.id} value={snap.id}>
                    {formatCampaignDate(snap.date)} · {snap.label} (
                    {Math.round(snap.totalFamilies).toLocaleString()} fam)
                  </option>
                ))}
              </select>
            </div>
          )}

          {evolutionDiff ? (
            <div id="world-evolution-diff-box" className="lv-summary-box">
              <div className="revenue-summary-row">
                <strong>
                  {formatCampaignDate(evolutionDiff.fromDate)} →{' '}
                  {formatCampaignDate(evolutionDiff.toDate)}
                </strong>
                <span className="mono-badge">
                  {evolutionDiff.elapsedDays >= 0 ? '+' : ''}
                  {evolutionDiff.elapsedDays} days
                </span>
              </div>
              <dl className="summary-dl" style={{ marginTop: 6 }}>
                <div className="summary-dl-row">
                  <dt>Total Families Δ</dt>
                  <dd className="mono-value">
                    <strong>{formatSignedDelta(evolutionDiff.deltaTotalFamilies)}</strong>
                    <span className="muted-inline">
                      {' '}
                      (now {Math.round(liveSnapshot.totalFamilies).toLocaleString()})
                    </span>
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Rural / Urban / Miner Δ</dt>
                  <dd className="mono-value">
                    {formatSignedDelta(evolutionDiff.deltaRuralFamilies)} /{' '}
                    {formatSignedDelta(evolutionDiff.deltaUrbanFamilies)} /{' '}
                    {formatSignedDelta(evolutionDiff.deltaMinerFamilies)}
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Combined Domain Net gp/mo Δ</dt>
                  <dd className="mono-value">
                    {formatSignedDelta(evolutionDiff.deltaNetMonthlyIncomeGp, ' gp')}
                  </dd>
                </div>
              </dl>

              {evolutionDiff.changedDomains.length > 0 ? (
                <div className="mini-entity-list" style={{ marginTop: 6 }}>
                  {evolutionDiff.changedDomains.map((d) => (
                    <button
                      key={d.domainId}
                      type="button"
                      className="mini-entity-pill"
                      disabled={d.status === 'removed'}
                      onClick={() => d.status !== 'removed' && onOpenDomain(d.domainId)}
                    >
                      <span>
                        <strong>{d.name}</strong>
                        {d.status === 'created' ? ' (New)' : d.status === 'removed' ? ' (Removed)' : ''}
                        {d.liegeChanged ? ' · Allegiance' : ''}
                        {d.rulerChanged ? ' · Ruler' : ''}
                      </span>
                      <span className="muted-inline">
                        {formatSignedDelta(d.deltaFamilies, ' fam')} ·{' '}
                        {formatSignedDelta(d.deltaNetIncomeGp, ' gp')}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="field-hint" style={{ marginTop: 4 }}>
                  No domain or population changes since this snapshot yet.
                </p>
              )}
            </div>
          ) : (
            <p className="field-hint">
              Enter <strong>Campaign Mode</strong> or click <strong>Set Baseline</strong> to lock a
              reference snapshot and track population, territory, and treasury changes over time.
            </p>
          )}

          {clock.snapshots.length > 0 && (
            <div className="mini-entity-list" style={{ marginTop: 6 }}>
              {(showAllSnapshots
                ? clock.snapshots.slice().reverse()
                : clock.snapshots.slice().reverse().slice(0, 6)
              ).map((snap) => (
                <div key={snap.id} className="mini-entity-pill">
                  <span>
                    <span className="mono-value">{formatCampaignDate(snap.date)}</span> ·{' '}
                    <strong>{snap.label}</strong>
                  </span>
                  <span className="inline-check">
                    <span className="muted-inline">
                      {Math.round(snap.totalFamilies).toLocaleString()} fam
                    </span>
                    <button
                      type="button"
                      className="btn-dismiss"
                      title="Delete snapshot"
                      aria-label={`Delete snapshot ${snap.label}`}
                      onClick={() => onDeleteSnapshot(snap.id)}
                    >
                      ×
                    </button>
                  </span>
                </div>
              ))}
              {clock.snapshots.length > 6 && (
                <button
                  id="toggle-all-snapshots-btn"
                  type="button"
                  className="btn btn-xs"
                  aria-expanded={showAllSnapshots}
                  onClick={() => setShowAllSnapshots((prev) => !prev)}
                >
                  {showAllSnapshots
                    ? 'Show recent 6 snapshots'
                    : `Show all ${clock.snapshots.length} snapshots (6 shown)`}
                </button>
              )}
            </div>
          )}
        </section>

        {/* 4. In-Game Chronicle & Event Log */}
        <section className="drawer-section" id="chronicle-section">
          <div className="field-label-row">
            <h3 className="section-heading">Campaign Chronicle ({clock.events.length})</h3>
            {clock.events.some((ev) => ev.source === 'auto') && (
              <button
                id="clear-auto-events-btn"
                type="button"
                className="btn btn-xs"
                onClick={onClearAutoEvents}
              >
                Clear Auto-Logs
              </button>
            )}
          </div>

          <form className="fiscal-settings-box" onSubmit={handleAddEventSubmit}>
            <div className="two-col-inputs">
              <div className="field-block">
                <label htmlFor="new-event-category-select">Category</label>
                <select
                  id="new-event-category-select"
                  className="select-input"
                  value={eventCategory}
                  onChange={(e) => setEventCategory(e.target.value as CampaignEventCategory)}
                >
                  {CAMPAIGN_EVENT_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-block">
                <label htmlFor="new-event-domain-select">Linked Domain (optional)</label>
                <select
                  id="new-event-domain-select"
                  className="select-input"
                  value={eventDomainId}
                  onChange={(e) => setEventDomainId(e.target.value)}
                >
                  <option value="">World / General</option>
                  {domains.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field-block">
              <label htmlFor="new-event-title-input">
                Log In-Game Event on {formattedCurrent}
              </label>
              <input
                id="new-event-title-input"
                type="text"
                className="text-input"
                placeholder="e.g. Border raid burns 40 farms, Baron swears fealty, Plague subsides…"
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
              />
            </div>

            <div className="field-block">
              <textarea
                id="new-event-details-input"
                className="notes-input"
                rows={2}
                aria-label="Event details and GM notes"
                placeholder="Optional GM notes, casualties, treaties, or session summary…"
                value={eventDetails}
                onChange={(e) => setEventDetails(e.target.value)}
              />
            </div>

            <button
              id="add-campaign-event-btn"
              type="submit"
              className="btn btn-xs btn-primary"
              disabled={!eventTitle.trim()}
            >
              + Log Event ({formattedCurrent})
            </button>
          </form>

          {/* Chronicle Filters */}
          <div className="two-col-inputs" style={{ marginTop: 8 }}>
            <select
              id="chronicle-source-filter"
              className="select-input"
              aria-label="Filter chronicle by source"
              value={filterSource}
              onChange={(e) =>
                setFilterSource(e.target.value as 'all' | 'manual' | 'auto')
              }
            >
              <option value="all">All Entries ({clock.events.length})</option>
              <option value="manual">Manual Events Only</option>
              <option value="auto">Auto-Tracked Edits Only</option>
            </select>
            <select
              id="chronicle-category-filter"
              className="select-input"
              aria-label="Filter chronicle by category"
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
            >
              <option value="all">All Categories</option>
              {CAMPAIGN_EVENT_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          {(clock.events.length >= 4 || filterQuery.length > 0) && (
            <input
              id="chronicle-search-input"
              type="search"
              className="text-input"
              aria-label="Search chronicle entries"
              placeholder="Search chronicle by date, title, or domain…"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
            />
          )}

          {filteredEvents.length === 0 ? (
            <p className="field-hint">
              {clock.events.length === 0
                ? isCampaign
                  ? 'No chronicle entries yet. Log a game event above or edit domains/pops in Campaign Mode to record dated changes automatically.'
                  : 'No chronicle entries yet. Switch to Campaign Mode when play begins to track in-game changes by dd-mm-yyyy date.'
                : 'No chronicle entries match the current filter.'}
            </p>
          ) : (
            <div id="campaign-chronicle-list" className="chronicle-list">
              {filteredEvents.length > 120 && (
                <div className="field-label-row">
                  <span className="muted-inline">
                    {showAllChronicle
                      ? `Showing all ${filteredEvents.length} entries`
                      : `Showing 120 of ${filteredEvents.length} entries`}
                  </span>
                  <button
                    id="toggle-all-chronicle-btn"
                    type="button"
                    className="btn btn-xs"
                    aria-expanded={showAllChronicle}
                    onClick={() => setShowAllChronicle((prev) => !prev)}
                  >
                    {showAllChronicle ? 'Show recent 120' : 'Show all'}
                  </button>
                </div>
              )}
              {(showAllChronicle ? filteredEvents : filteredEvents.slice(0, 120)).map((ev) => {
                const catMeta = CAMPAIGN_EVENT_CATEGORY_BY_ID[ev.category];
                const dom = ev.domainId ? domainById.get(ev.domainId) : null;
                return (
                  <div key={ev.id} className="chronicle-item">
                    <div className="chronicle-item-header">
                      <span className="inline-check">
                        <span className="mono-badge">{formatCampaignDate(ev.date)}</span>
                        <span
                          className="domain-swatch-dot"
                          style={{ backgroundColor: catMeta.color }}
                          title={catMeta.label}
                        />
                        <span className="muted-inline">
                          {ev.source === 'auto' ? 'Auto' : 'Event'}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn-dismiss"
                        title="Delete chronicle entry"
                        aria-label={`Delete event ${ev.title}`}
                        onClick={() => onDeleteEvent(ev.id)}
                      >
                        ×
                      </button>
                    </div>
                    <div className="chronicle-item-title">{ev.title}</div>
                    {(ev.details || dom) && (
                      <div className="chronicle-item-meta">
                        {dom && (
                          <button
                            type="button"
                            className="btn btn-xs"
                            style={{ marginRight: 6 }}
                            onClick={() => onOpenDomain(dom.id)}
                          >
                            {dom.name}
                          </button>
                        )}
                        {ev.details && <span>{ev.details}</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
});
