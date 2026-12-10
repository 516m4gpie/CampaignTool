import { memo, useMemo, useState } from 'react';
import { formatGpCompact } from '../utils/formatters';
import {
  MARKET_CLASSES,
  SETTLEMENT_TYPE_BY_ID,
  computeSettlementUrbanRevenue,
  getEffectiveMarketClass,
  getEntityHexCoord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  formatHexCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import type { HexResolutionMiles } from '../campaign/hexData';
import type { WorldEntityRef } from '../map/canvasRenderer';
import {
  getSettlementDirectDomain,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import type { DemographicRulesConfig } from '../simulation/demographicTypes';
import {
  MINIMUM_STRONGHOLD_VALUE_PER_6MI_HEX_GP,
  STRONGHOLD_MAINTENANCE_RATE_MONTHLY,
  getSettlementFiscalRatesForDomain,
  type DomainFiscalLedger,
} from '../simulation/economy';
import type { MapInteractionMode } from './MapViewport';
import { SettlementEditorCard } from './WorldEntitiesSection';

type SettlementSortMode = 'stronghold_desc' | 'families_desc' | 'name_asc' | 'market_asc';

interface SettlementsPanelProps {
  activeResolution: HexResolutionMiles;
  settlements: readonly SettlementRecord[];
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  domainEconomies: ReadonlyMap<string, DomainFiscalLedger>;
  demographicRules: DemographicRulesConfig;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  showSettlements: boolean;
  selectedEntity: WorldEntityRef | null;
  interactionMode: MapInteractionMode;
  isRecognizingSettlements: boolean;
  onUpdateSettlement: (id: string, patch: Partial<SettlementRecord>) => void;
  onRedistributeSettlementUrbanWithinDomain?: (
    request: import('../simulation/domainBigBrush').SettlementUrbanRedistributionRequest,
  ) => void;
  onDeleteSettlement: (id: string) => void;
  onToggleShowSettlements: (show: boolean) => void;
  onRecognizeSettlements: () => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onFocusEntity: (ref: WorldEntityRef) => void;
  onOpenDomain: (domainId: string) => void;
  onClose: () => void;
}

export const SettlementsPanel = memo(function SettlementsPanel({
  activeResolution,
  settlements,
  domains,
  territories,
  domainEconomies,
  demographicRules,
  hexGridConfig,
  calibration,
  showSettlements,
  selectedEntity,
  interactionMode,
  isRecognizingSettlements,
  onUpdateSettlement,
  onRedistributeSettlementUrbanWithinDomain,
  onDeleteSettlement,
  onToggleShowSettlements,
  onRecognizeSettlements,
  onChangeInteractionMode,
  onFocusEntity,
  onOpenDomain,
  onClose,
}: SettlementsPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [rawDomainFilter, setDomainFilter] = useState<string>('all');
  const [fortifiedOnly, setFortifiedOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SettlementSortMode>('stronghold_desc');
  const selectedSettlementId =
    selectedEntity?.kind === 'settlement' ? selectedEntity.id : null;
  const [expandedOverride, setExpandedOverride] = useState<{
    forSelectedId: string | null;
    id: string | null;
  }>({
    forSelectedId: selectedSettlementId,
    id: selectedSettlementId,
  });
  const expandedSettlementId =
    expandedOverride.forSelectedId === selectedSettlementId
      ? expandedOverride.id
      : selectedSettlementId;
  const setExpandedSettlementId = (
    updater: string | null | ((prev: string | null) => string | null),
  ) => {
    setExpandedOverride((prev) => {
      const current =
        prev.forSelectedId === selectedSettlementId ? prev.id : selectedSettlementId;
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { forSelectedId: selectedSettlementId, id: next };
    });
  };
  const [benchmarksExpanded, setBenchmarksExpanded] = useState(true);

  const validDomainIds = useMemo(() => new Set(domains.map((d) => d.id)), [domains]);
  const domainFilter =
    rawDomainFilter === 'all' ||
    rawDomainFilter === 'unclaimed' ||
    validDomainIds.has(rawDomainFilter)
      ? rawDomainFilter
      : 'all';
  const domainById = useMemo(
    () => new Map(domains.map((d) => [d.id, d])),
    [domains],
  );

  const enrichedSettlements = useMemo(() => {
    return settlements.map((s) => {
      const { domainId, isOverride } = getSettlementDirectDomain(
        s,
        territories,
        validDomainIds,
        hexGridConfig,
        calibration,
      );
      const owningDomain = domainId ? domainById.get(domainId) ?? null : null;
      const derivedDomainId = isOverride
        ? getSettlementDirectDomain(
            { ...s, domainIdOverride: null },
            territories,
            validDomainIds,
            hexGridConfig,
            calibration,
          ).domainId
        : domainId;
      const derivedDomainName = derivedDomainId
        ? domainById.get(derivedDomainId)?.name ?? null
        : null;
      const revenue = computeSettlementUrbanRevenue(
        s,
        getSettlementFiscalRatesForDomain(owningDomain),
        demographicRules,
      );
      const coord = getEntityHexCoord(s, hexGridConfig, activeResolution, calibration);
      const strongholdValueGp =
        typeof s.strongholdValueGp === 'number' &&
        Number.isFinite(s.strongholdValueGp) &&
        s.strongholdValueGp > 0
          ? Math.round(s.strongholdValueGp)
          : 0;
      const marketRank = MARKET_CLASSES.indexOf(getEffectiveMarketClass(s));

      return {
        settlement: s,
        owningDomain,
        derivedDomainName,
        revenue,
        coord,
        strongholdValueGp,
        marketRank: marketRank === -1 ? 99 : marketRank,
      };
    });
  }, [
    settlements,
    territories,
    validDomainIds,
    domainById,
    hexGridConfig,
    calibration,
    demographicRules,
    activeResolution,
  ]);

  const campaignTotals = useMemo(() => {
    let totalUrbanFamilies = 0;
    let fortifiedCount = 0;
    let totalSettlementStrongholdGp = 0;
    let totalDomainExtraStrongholdGp = 0;
    let totalMinStrongholdGp = 0;

    for (const item of enrichedSettlements) {
      totalUrbanFamilies += item.settlement.urbanFamilies;
      if (item.settlement.isFortified || item.strongholdValueGp > 0) {
        fortifiedCount += 1;
      }
      totalSettlementStrongholdGp += item.strongholdValueGp;
    }

    for (const ledger of domainEconomies.values()) {
      totalDomainExtraStrongholdGp += ledger.domainExtraStrongholdValueGp;
      totalMinStrongholdGp += ledger.minimumStrongholdValueGp;
    }

    return {
      count: enrichedSettlements.length,
      totalUrbanFamilies,
      fortifiedCount,
      totalSettlementStrongholdGp,
      totalDomainExtraStrongholdGp,
      totalAllStrongholdGp: totalSettlementStrongholdGp + totalDomainExtraStrongholdGp,
      totalMinStrongholdGp,
    };
  }, [enrichedSettlements, domainEconomies]);

  const domainBenchmarkRows = useMemo(() => {
    return domains
      .map((dom) => {
        const ledger = domainEconomies.get(dom.id);
        return {
          domain: dom,
          ledger,
          perHexRate: MINIMUM_STRONGHOLD_VALUE_PER_6MI_HEX_GP[dom.classification],
        };
      })
      .filter(
        (row) =>
          row.ledger &&
          (row.ledger.effectiveSixMileHexes > 0 || row.ledger.totalStrongholdValueGp > 0),
      );
  }, [domains, domainEconomies]);

  const filteredSettlements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = enrichedSettlements.filter((item) => {
      if (fortifiedOnly && !item.settlement.isFortified && item.strongholdValueGp <= 0) {
        return false;
      }
      if (domainFilter === 'unclaimed' && item.owningDomain !== null) {
        return false;
      }
      if (
        domainFilter !== 'all' &&
        domainFilter !== 'unclaimed' &&
        item.owningDomain?.id !== domainFilter
      ) {
        return false;
      }
      if (q.length > 0) {
        const hay = [
          item.settlement.name,
          SETTLEMENT_TYPE_BY_ID[item.settlement.settlementType].label,
          item.owningDomain?.name ?? '',
          ...item.settlement.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortMode) {
        case 'stronghold_desc':
          return (
            b.strongholdValueGp - a.strongholdValueGp ||
            b.settlement.urbanFamilies - a.settlement.urbanFamilies ||
            a.settlement.name.localeCompare(b.settlement.name)
          );
        case 'families_desc':
          return (
            b.settlement.urbanFamilies - a.settlement.urbanFamilies ||
            a.settlement.name.localeCompare(b.settlement.name)
          );
        case 'market_asc':
          return (
            a.marketRank - b.marketRank ||
            b.settlement.urbanFamilies - a.settlement.urbanFamilies ||
            a.settlement.name.localeCompare(b.settlement.name)
          );
        case 'name_asc':
          return a.settlement.name.localeCompare(b.settlement.name);
      }
    });

    return list;
  }, [enrichedSettlements, searchQuery, domainFilter, fortifiedOnly, sortMode]);

  return (
    <aside
      id="settlements-panel"
      className="controls-drawer controls-drawer--wide"
      aria-label="Settlements and Stronghold Values"
    >
      <div className="drawer-header">
        <div>
          <h2 className="drawer-title">Settlements &amp; Strongholds</h2>
          <p className="drawer-subtitle">
            Urban markets, stronghold values &amp; ACKS II RR p. 338 benchmarks
          </p>
        </div>
        <button
          id="close-settlements-panel-btn"
          type="button"
          className="btn-dismiss"
          aria-label="Close Settlements panel"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="drawer-body">
        {/* Quick Actions & Summary */}
        <section className="drawer-section">
          <div className="action-row">
            <button
              id="settlements-tab-place-btn"
              type="button"
              className={`btn btn-xs${interactionMode === 'place-settlement' ? ' btn-toggled' : ' btn-primary'}`}
              aria-pressed={interactionMode === 'place-settlement'}
              onClick={() =>
                onChangeInteractionMode(
                  interactionMode === 'place-settlement' ? 'select' : 'place-settlement',
                )
              }
            >
              {interactionMode === 'place-settlement' ? 'Placing… (Click Map)' : '+ Place Settlement'}
            </button>
            <button
              id="settlements-tab-recognize-btn"
              type="button"
              className="btn btn-xs"
              disabled={isRecognizingSettlements}
              onClick={onRecognizeSettlements}
            >
              {isRecognizingSettlements ? 'Scanning…' : 'Recognize Labels'}
            </button>
            <label className="inline-check" htmlFor="settlements-tab-show-pins">
              <input
                id="settlements-tab-show-pins"
                type="checkbox"
                checked={showSettlements}
                onChange={(e) => onToggleShowSettlements(e.target.checked)}
              />
              <span>Pins</span>
            </label>
          </div>

          <div className="settlements-kpi-grid">
            <div className="kpi-chip">
              <span className="kpi-label">Settlements</span>
              <strong id="settlements-total-count" className="mono-value">
                {campaignTotals.count}
              </strong>
              <span className="kpi-sub">{campaignTotals.fortifiedCount} fortified</span>
            </div>
            <div className="kpi-chip">
              <span className="kpi-label">Urban Families</span>
              <strong id="settlements-total-families" className="mono-value">
                {campaignTotals.totalUrbanFamilies.toLocaleString()}
              </strong>
              <span className="kpi-sub">
                ~{(campaignTotals.totalUrbanFamilies * demographicRules.personsPerFamily).toLocaleString()} pop
              </span>
            </div>
            <div className="kpi-chip">
              <span className="kpi-label">Settlement Strongholds</span>
              <strong id="settlements-total-stronghold" className="mono-value">
                {campaignTotals.totalSettlementStrongholdGp.toLocaleString()} gp
              </strong>
              <span className="kpi-sub">
                {campaignTotals.totalDomainExtraStrongholdGp > 0
                  ? `+${campaignTotals.totalDomainExtraStrongholdGp.toLocaleString()} gp rural`
                  : 'rolls into domains'}
              </span>
            </div>
          </div>
        </section>

        {/* ACKS II RR p. 338 Domain Stronghold Benchmarks */}
        {domainBenchmarkRows.length > 0 && (
          <section className="drawer-section">
            <div className="field-label-row">
              <h3 className="section-heading">Domain Stronghold Benchmarks (RR p. 338)</h3>
              <button
                type="button"
                className="btn btn-xs"
                aria-expanded={benchmarksExpanded}
                onClick={() => setBenchmarksExpanded((prev) => !prev)}
              >
                {benchmarksExpanded ? 'Hide' : 'Show'}
              </button>
            </div>
            {benchmarksExpanded && (
              <div className="stronghold-benchmark-list">
                {domainBenchmarkRows.map(({ domain, ledger, perHexRate }) => {
                  if (!ledger) return null;
                  const meets = ledger.strongholdBenchmarkDeltaGp >= 0;
                  return (
                    <div key={domain.id} className="stronghold-benchmark-row">
                      <div className="stronghold-benchmark-head">
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onOpenDomain(domain.id)}
                          title="Open domain in Domains panel"
                        >
                          <span
                            className="domain-swatch-dot"
                            style={{ backgroundColor: domain.color }}
                          />
                          <strong>{domain.name}</strong>
                        </button>
                        <span
                          className={`domain-pill ${
                            meets ? 'domain-pill--enabled' : 'domain-pill--mixed'
                          }`}
                        >
                          {ledger.totalStrongholdValueGp.toLocaleString()} /{' '}
                          {ledger.minimumStrongholdValueGp.toLocaleString()} gp
                        </span>
                      </div>
                      <div className="field-hint">
                        {domain.classification} ({perHexRate.toLocaleString()} gp/hex ×{' '}
                        {ledger.effectiveSixMileHexes.toFixed(2)} hex) · Settlements{' '}
                        {ledger.settlementStrongholdValueGp.toLocaleString()} gp
                        {ledger.domainExtraStrongholdValueGp > 0
                          ? ` + Rural ${ledger.domainExtraStrongholdValueGp.toLocaleString()} gp`
                          : ''}
                        {ledger.strongholdMaintenanceGp > 0
                          ? ` · ${formatGpCompact(ledger.strongholdMaintenanceGp)}/mo`
                          : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Filter & Sort Controls */}
        <section className="drawer-section">
          <div className="field-block">
            <label htmlFor="settlements-search-input">Filter settlements</label>
            <input
              id="settlements-search-input"
              type="text"
              className="text-input"
              placeholder="Search name, type, domain, or tag…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="settlements-domain-filter">Domain</label>
              <select
                id="settlements-domain-filter"
                className="select-input"
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
              >
                <option value="all">All domains ({settlements.length})</option>
                <option value="unclaimed">Unclaimed only</option>
                {domains.map((dom) => (
                  <option key={dom.id} value={dom.id}>
                    {dom.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-block">
              <label htmlFor="settlements-sort-select">Sort by</label>
              <select
                id="settlements-sort-select"
                className="select-input"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SettlementSortMode)}
              >
                <option value="stronghold_desc">Stronghold value (high → low)</option>
                <option value="families_desc">Population (high → low)</option>
                <option value="market_asc">Market Class (I → VI)</option>
                <option value="name_asc">Name (A → Z)</option>
              </select>
            </div>
          </div>
          <label className="toggle-row" htmlFor="settlements-fortified-filter">
            <span>Fortified / strongholds only</span>
            <input
              id="settlements-fortified-filter"
              type="checkbox"
              checked={fortifiedOnly}
              onChange={(e) => setFortifiedOnly(e.target.checked)}
            />
          </label>
        </section>

        {/* Settlement Roster */}
        <section className="drawer-section">
          <h3 className="section-heading">
            Settlement Roster ({filteredSettlements.length}
            {filteredSettlements.length !== settlements.length ? ` of ${settlements.length}` : ''})
          </h3>

          {filteredSettlements.length === 0 ? (
            <p className="field-hint">
              {settlements.length === 0
                ? 'No settlements placed yet. Click "+ Place Settlement" or "Recognize Labels" above.'
                : 'No settlements match the current filter.'}
            </p>
          ) : (
            <div className="settlement-roster-list">
              {filteredSettlements.map((item) => {
                const s = item.settlement;
                const isExpanded = expandedSettlementId === s.id;
                const isSelected =
                  selectedEntity?.kind === 'settlement' && selectedEntity.id === s.id;
                return (
                  <div
                    key={s.id}
                    className={`settlement-roster-card${isSelected ? ' entity-card--active' : ''}`}
                    data-roster-settlement-id={s.id}
                  >
                    <div className="settlement-roster-top">
                      <div className="settlement-roster-title-group">
                        <span className="entity-card-badge entity-card-badge--settlement">
                          Cl. {item.revenue.effectiveMarketClass}
                        </span>
                        <strong className="entity-card-title">{s.name}</strong>
                        {s.isFortified && (
                          <span className="domain-pill domain-pill--enabled" title="Fortified / Stronghold">
                            Fort
                          </span>
                        )}
                        {s.isFreeCity && (
                          <span className="domain-pill domain-pill--mixed" title="Free City">
                            Free
                          </span>
                        )}
                      </div>
                      <div className="entity-card-actions">
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => onFocusEntity({ kind: 'settlement', id: s.id })}
                          title="Center map on this settlement"
                        >
                          Focus
                        </button>
                        <button
                          type="button"
                          className={`btn btn-xs${isExpanded ? ' btn-toggled' : ''}`}
                          onClick={() =>
                            setExpandedSettlementId((curr) => (curr === s.id ? null : s.id))
                          }
                        >
                          {isExpanded ? 'Done' : 'Edit'}
                        </button>
                      </div>
                    </div>

                    <div className="settlement-roster-meta">
                      <span>
                        {SETTLEMENT_TYPE_BY_ID[s.settlementType].label} ·{' '}
                        {s.urbanFamilies.toLocaleString()} fam · Hex ({activeResolution}m){' '}
                        {formatHexCoord(item.coord)}
                      </span>
                      <span>
                        {item.owningDomain ? item.owningDomain.name : 'Unclaimed'} · Net{' '}
                        <strong className="mono-value">
                          {formatGpCompact(item.revenue.netMonthlyGp)}/mo
                        </strong>
                      </span>
                    </div>

                    {/* Inline Stronghold Value Quick-Editor */}
                    <div className="settlement-roster-stronghold-row">
                      <label htmlFor={`roster-sh-${s.id}`}>Stronghold (gp)</label>
                      <input
                        id={`roster-sh-${s.id}`}
                        type="number"
                        min={0}
                        step={5000}
                        className="num-input num-input--compact"
                        value={item.strongholdValueGp}
                        onChange={(e) => {
                          const raw = Number.parseFloat(e.target.value);
                          const nextVal = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                          onUpdateSettlement(s.id, {
                            strongholdValueGp: nextVal,
                            ...(nextVal > 0 && !s.isFortified ? { isFortified: true } : {}),
                          });
                        }}
                      />
                      <span className="muted-inline mono-value">
                        {item.strongholdValueGp > 0
                          ? `${formatGpCompact(item.strongholdValueGp * STRONGHOLD_MAINTENANCE_RATE_MONTHLY)}/mo`
                          : '—'}
                      </span>
                    </div>

                    {isExpanded && (
                      <div className="settlement-roster-expanded">
                        <SettlementEditorCard
                          settlement={s}
                          isHighlighted={isSelected}
                          domains={domains}
                          domainTerritories={territories}
                          allSettlements={settlements}
                          hexGridConfig={hexGridConfig}
                          calibration={calibration}
                          owningDomain={item.owningDomain}
                          derivedDomainName={item.derivedDomainName}
                          demographicRules={demographicRules}
                          onUpdate={onUpdateSettlement}
                          onRedistributeUrbanWithinDomain={
                            onRedistributeSettlementUrbanWithinDomain
                          }
                          onDelete={onDeleteSettlement}
                          onFocus={(stl) => onFocusEntity({ kind: 'settlement', id: stl.id })}
                        />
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
