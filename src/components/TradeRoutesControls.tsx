import { memo, useMemo, useState } from 'react';
import { hexKey } from '../campaign/hexData';
import type { HexRoadRecord } from '../campaign/hexRoads';
import type { SettlementRecord } from '../campaign/worldEntities';
import { DraftNumberInput } from './DraftNumberInput';
import {
  COMMODITY_BY_ID,
  COMMODITY_CATALOG,
  TRADE_ROUTE_MODE_BY_ID,
  TRADE_ROUTE_MODE_CATALOG,
  type CommodityId,
  type MarketRulesConfig,
  type TradeRouteMode,
  type TradeRouteRecord,
  type TradeRouteWaypoint,
} from '../simulation/marketTypes';
import type { TradeRouteEvaluation } from '../simulation/markets';

export interface TradeRouteDraftState {
  mode: TradeRouteMode;
  fromSettlementId: string | null;
  waypoints: TradeRouteWaypoint[];
}

export type TradeRoutesCommodityFilter = 'all' | CommodityId;

interface TradeRoutesOverlayBarProps {
  settlements: readonly SettlementRecord[];
  tradeRoutes: readonly TradeRouteRecord[];
  hexRoads: readonly HexRoadRecord[];
  hexBendCount: number | null;
  onFinishHexRoad: () => void;
  onChangeHexRoad: (id: string, action: 'toggle' | 'delete') => void;
  evaluationsById: ReadonlyMap<string, TradeRouteEvaluation>;
  marketRules: MarketRulesConfig;
  isDrawing: boolean;
  draft: TradeRouteDraftState;
  selectedRouteId: string | null;
  commodityFilter: TradeRoutesCommodityFilter;
  onChangeCommodityFilter: (next: TradeRoutesCommodityFilter) => void;
  onSelectRoute: (routeId: string | null) => void;
  onStartDrawing: (mode: TradeRouteMode, byHex?: boolean) => void;
  onChangeDraftMode: (mode: TradeRouteMode) => void;
  onUndoWaypoint: () => void;
  onCancelDrawing: () => void;
  onCreateQuickRoute: (params: {
    fromSettlementId: string;
    toSettlementId: string;
    mode: TradeRouteMode;
  }) => void;
  onUpdateRoute: (routeId: string, patch: Partial<TradeRouteRecord>) => void;
  onDeleteRoute: (routeId: string) => void;
  onToggleDynamicFlows: (enabled: boolean) => void;
  onFocusRoute: (routeId: string) => void;
}

function formatVolume(st: number): string {
  if (st >= 1000) return `${(st / 1000).toFixed(1)}k st/mo`;
  if (st >= 10) return `${Math.round(st)} st/mo`;
  return `${st.toFixed(1)} st/mo`;
}

export const TradeRoutesOverlayBar = memo(function TradeRoutesOverlayBar({
  settlements,
  tradeRoutes,
  hexRoads,
  hexBendCount,
  onFinishHexRoad,
  onChangeHexRoad,
  evaluationsById,
  marketRules,
  isDrawing,
  draft,
  selectedRouteId,
  commodityFilter,
  onChangeCommodityFilter,
  onSelectRoute,
  onStartDrawing,
  onChangeDraftMode,
  onUndoWaypoint,
  onCancelDrawing,
  onCreateQuickRoute,
  onUpdateRoute,
  onDeleteRoute,
  onToggleDynamicFlows,
  onFocusRoute,
}: TradeRoutesOverlayBarProps) {
  const [managerOpen, setManagerOpen] = useState(false);
  const [showAutomatic, setShowAutomatic] = useState(false);
  const [marketFilter, setMarketFilter] = useState('');
  const [quickFromId, setQuickFromId] = useState<string>('');
  const [quickToId, setQuickToId] = useState<string>('');
  const [quickMode, setQuickMode] = useState<TradeRouteMode>('road');

  const sortedSettlements = useMemo(
    () => [...settlements].sort((a, b) => a.name.localeCompare(b.name)),
    [settlements],
  );

  const effectiveQuickFrom =
    quickFromId && settlements.some((s) => s.id === quickFromId)
      ? quickFromId
      : (sortedSettlements[0]?.id ?? '');
  const effectiveQuickTo =
    quickToId && settlements.some((s) => s.id === quickToId) && quickToId !== effectiveQuickFrom
      ? quickToId
      : (sortedSettlements.find((s) => s.id !== effectiveQuickFrom)?.id ?? '');

  const fromDraftSettlement = draft.fromSettlementId
    ? settlements.find((s) => s.id === draft.fromSettlementId) ?? null
    : null;

  const validCount = useMemo(
    () =>
      tradeRoutes.filter((r) => evaluationsById.get(r.id)?.validation.status === 'valid').length,
    [tradeRoutes, evaluationsById],
  );

  const automaticRoutes = useMemo(
    () => Array.from(evaluationsById.values()).filter(ev => ev.isAutomatic).map(ev => ev.route),
    [evaluationsById],
  );
  const linkedMarkets = useMemo(() => {
    const ids = new Set(automaticRoutes.flatMap(r => [r.fromSettlementId, r.toSettlementId]));
    return sortedSettlements.filter(s => ids.has(s.id));
  }, [automaticRoutes, sortedSettlements]);
  const filterId = linkedMarkets.some(s => s.id === marketFilter) ? marketFilter : '';
  const visibleRoutes = showAutomatic
    ? automaticRoutes.filter(r => !filterId || r.fromSettlementId === filterId || r.toSettlementId === filterId)
    : tradeRoutes;

  const flowsActive = Boolean(
    marketRules.dynamicMarketsEnabled && marketRules.enableDynamicTradeFlows,
  );

  return (
    <div id="trade-routes-bar" className="territory-class-bar">
      {managerOpen && (
        <div
          id="trade-routes-manager"
          className="territory-audit-popover trade-routes-popover"
          role="region"
          aria-label="Trade routes manager"
        >
          <div className="territory-audit-header">
            <div>
              <strong>
                Mapped routes ({validCount} of {tradeRoutes.length} in range) · Hex roads ({hexRoads.length})
              </strong>
              <div className="territory-audit-sub">
                {flowsActive
                  ? `Sub-Module B active (${marketRules.transportCostPreset}, κ=${marketRules.tradeDampingKappa})`
                  : 'Pure ACKS II RAW (JJ p. 203 Range of Trade & DM Equalization)'}
                {' · '}Roads are hidden outside Trade Roads mode.
              </div>
            </div>
            <button
              id="close-trade-routes-manager-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => setManagerOpen(false)}
            >
              Hide
            </button>
          </div>

          <div className="trade-route-quick-add">
            <button type="button" className={`btn btn-xs${showAutomatic ? '' : ' btn-toggled'}`}
              aria-pressed={!showAutomatic} onClick={() => { setShowAutomatic(false); onSelectRoute(null); }}>
              Mapped
            </button>
            <button type="button" className={`btn btn-xs${showAutomatic ? ' btn-toggled' : ''}`}
              aria-pressed={showAutomatic} onClick={() => { setShowAutomatic(true); onSelectRoute(null); }}>
              Automatic links ({automaticRoutes.length})
            </button>
            {showAutomatic && (
              <select aria-label="Filter automatic links by market" className="select-input"
                value={filterId} onChange={e => { setMarketFilter(e.target.value); onSelectRoute(null); }}>
                <option value="">All markets</option>
                {linkedMarkets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
          </div>
          {showAutomatic ? (
            <p className="field-hint">
              Shortest paths within both markets’ ranges. Edit roads and trails under Mapped to change these links.
            </p>
          ) : sortedSettlements.length >= 2 ? (
            <div className="trade-route-quick-add">
              <select
                id="quick-route-from-select"
                aria-label="Origin settlement"
                className="select-input"
                value={effectiveQuickFrom}
                onChange={(e) => setQuickFromId(e.target.value)}
              >
                {sortedSettlements.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <span aria-hidden="true">↔</span>
              <select
                id="quick-route-to-select"
                aria-label="Destination settlement"
                className="select-input"
                value={effectiveQuickTo}
                onChange={(e) => setQuickToId(e.target.value)}
              >
                {sortedSettlements
                  .filter((s) => s.id !== effectiveQuickFrom)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
              <select
                id="quick-route-mode-select"
                aria-label="Trade route transport mode"
                className="select-input"
                value={quickMode}
                onChange={(e) => setQuickMode(e.target.value as TradeRouteMode)}
              >
                {TRADE_ROUTE_MODE_CATALOG.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.shortLabel}
                  </option>
                ))}
              </select>
              <button
                id="quick-route-add-btn"
                type="button"
                className="btn btn-xs btn-primary"
                disabled={!effectiveQuickFrom || !effectiveQuickTo || effectiveQuickFrom === effectiveQuickTo}
                onClick={() =>
                  onCreateQuickRoute({
                    fromSettlementId: effectiveQuickFrom,
                    toSettlementId: effectiveQuickTo,
                    mode: quickMode,
                  })
                }
              >
                + Add
              </button>
            </div>
          ) : (
            <p className="field-hint">Draw by hex works without settlements. Trade starts when a road connects two markets.</p>
          )}

          {/* Route List */}
          <div className="territory-audit-list trade-routes-list">
            {!showAutomatic && hexRoads.map(road => {
              const label = `${TRADE_ROUTE_MODE_BY_ID[road.mode].shortLabel} (${hexKey(road.hexes[0]!)}) → (${hexKey(road.hexes.at(-1)!)})`;
              return (
                <div
                  key={road.id}
                  className={`trade-route-card${selectedRouteId === road.id ? ' trade-route-card--selected' : ''}`}
                  onClick={() => onSelectRoute(selectedRouteId === road.id ? null : road.id)}
                >
                  <div className="trade-route-card-top">
                    <div className="trade-route-card-title">
                      <span className="legend-swatch" style={{ background: TRADE_ROUTE_MODE_BY_ID[road.mode].color }} />
                      <strong>{label}</strong>
                      <span className={`trade-status-pill trade-status-pill--${road.isActive ? 'valid' : 'closed'}`}>
                        {road.isActive ? 'Open' : 'Closed'}
                      </span>
                    </div>
                    <div className="trade-route-card-actions" onClick={e => e.stopPropagation()}>
                      <button type="button" className="btn btn-xs" onClick={() => onFocusRoute(road.id)}>Focus</button>
                      <button type="button" className="btn btn-xs" onClick={() => onChangeHexRoad(road.id, 'toggle')}>
                        {road.isActive ? 'Close road' : 'Reopen road'}
                      </button>
                      <button type="button" className="btn btn-xs btn-subtle-danger" aria-label={`Delete ${label}`}
                        onClick={() => onChangeHexRoad(road.id, 'delete')}>×</button>
                    </div>
                  </div>
                  <div className="trade-route-meta">
                    {(road.hexes.length - 1) * road.resolution} mi · {road.resolution}-mi grid · Territory access &amp; market links
                  </div>
                </div>
              );
            })}
            {showAutomatic && visibleRoutes.length === 0 ? (
              <div className="field-hint">No additional paths in range. Direct routes stay under Mapped.</div>
            ) : !showAutomatic && tradeRoutes.length === 0 && hexRoads.length === 0 ? (
              <div className="field-hint">
                No trade routes yet. Use <strong>Draw Route</strong> to trace roads/rivers with
                waypoints on the map, or use <strong>+ Add</strong> above.
              </div>
            ) : (
              visibleRoutes.map((route) => {
                const ev = evaluationsById.get(route.id);
                const modeMeta = TRADE_ROUTE_MODE_BY_ID[route.mode];
                const isSelected = selectedRouteId === route.id;
                const status = ev?.validation.status ?? 'inactive_market';
                const filteredFlows =
                  ev && commodityFilter !== 'all'
                    ? ev.activeFlows.filter((f) => f.commodityId === commodityFilter)
                    : (ev?.activeFlows ?? []);

                return (
                  <div
                    key={route.id}
                    className={`trade-route-card${isSelected ? ' trade-route-card--selected' : ''}`}
                    onClick={() => onSelectRoute(isSelected ? null : route.id)}
                  >
                    <div className="trade-route-card-top">
                      <div className="trade-route-card-title">
                        <span
                          className="legend-swatch"
                          style={{ background: modeMeta.color }}
                        />
                        <strong>
                          {route.name ||
                            `${ev?.fromSettlementName ?? route.fromSettlementId} ↔ ${ev?.toSettlementName ?? route.toSettlementId}`}
                        </strong>
                        <span className={`trade-status-pill trade-status-pill--${status}`}>
                          {status === 'valid'
                            ? 'Valid'
                            : status === 'out_of_range'
                              ? 'Out of range'
                              : status === 'closed'
                                ? 'Closed'
                                : 'Inactive'}
                        </span>
                      </div>
                      <div className="trade-route-card-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn btn-xs"
                          title="Center map on this route"
                          onClick={() => onFocusRoute(route.id)}
                        >
                          Focus
                        </button>
                        {!ev?.isAutomatic && (
                          <button
                            type="button"
                            className="btn btn-xs btn-subtle-danger"
                            aria-label={`Delete route ${ev?.fromSettlementName ?? ''} to ${ev?.toSettlementName ?? ''}`}
                            onClick={() => onDeleteRoute(route.id)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>

                    {ev && (
                      <div className="trade-route-meta">
                        <span>
                          {modeMeta.shortLabel} · {ev.validation.distanceMiles.toFixed(1)} mi /{' '}
                          {ev.validation.bindingRangeMiles} mi max
                          {ev.isAutomatic ? ' · automatic' : route.waypoints.length > 0 ? ` · ${route.waypoints.length} bends` : ''}
                          {ev.validation.isCustomsUnion ? ' · 0% customs union' : ' · tariff applies'}
                          {route.riskPct > 0 ? ` · ${Math.round(route.riskPct * 100)}% risk` : ''}
                        </span>
                        {!flowsActive && ev.rawEqualization && (
                          <span className="trade-route-eq-note">
                            JJ p. 203 RAW: {ev.rawEqualization.shiftedCommodities} DMs shifted (
                            {ev.rawEqualization.equalSize ? 'equal class ±1' : 'smaller shifted 2'})
                          </span>
                        )}
                        {flowsActive && ev.totalVolumeStPerMonth > 0 && (
                          <span className="trade-route-eq-note">
                            Active cargo: {formatVolume(ev.totalVolumeStPerMonth)} (
                            {ev.activeFlows.length} goods)
                          </span>
                        )}
                      </div>
                    )}

                    {isSelected && !ev?.isAutomatic && (
                      <div
                        className="trade-route-editor"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="three-col-inputs">
                          <div className="field-block">
                            <label htmlFor={`trt-mode-${route.id}`}>Mode</label>
                            <select
                              id={`trt-mode-${route.id}`}
                              className="select-input"
                              value={route.mode}
                              onChange={(e) =>
                                onUpdateRoute(route.id, { mode: e.target.value as TradeRouteMode })
                              }
                            >
                              {TRADE_ROUTE_MODE_CATALOG.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.shortLabel}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="field-block">
                            <label htmlFor={`trt-dist-${route.id}`}>Dist ovr (mi)</label>
                            <DraftNumberInput
                              id={`trt-dist-${route.id}`}
                              min={0}
                              step={1}
                              allowEmpty
                              commitOnValidLive={false}
                              placeholder="Auto"
                              className="num-input"
                              value={route.distanceMilesOverride}
                              onCommit={(val) =>
                                onUpdateRoute(route.id, {
                                  distanceMilesOverride:
                                    val > 0 ? Math.round(val * 10) / 10 : null,
                                })
                              }
                              onCommitEmpty={() =>
                                onUpdateRoute(route.id, { distanceMilesOverride: null })
                              }
                            />
                          </div>

                          <div className="field-block">
                            <label htmlFor={`trt-risk-${route.id}`}>Piracy/Risk (%)</label>
                            <DraftNumberInput
                              id={`trt-risk-${route.id}`}
                              min={0}
                              max={90}
                              step={5}
                              integer
                              commitOnValidLive={false}
                              className="num-input"
                              value={Math.round(route.riskPct * 100)}
                              onCommit={(val) =>
                                onUpdateRoute(route.id, {
                                  riskPct: Math.max(0, Math.min(0.9, val / 100)),
                                })
                              }
                            />
                          </div>
                        </div>

                        <div className="two-col-inputs">
                          <label className="toggle-row" htmlFor={`trt-active-${route.id}`}>
                            <span>Open / Active (uncheck = Blockaded)</span>
                            <input
                              id={`trt-active-${route.id}`}
                              type="checkbox"
                              checked={route.isActive}
                              onChange={(e) =>
                                onUpdateRoute(route.id, { isActive: e.target.checked })
                              }
                            />
                          </label>

                          <div className="field-block">
                            <label htmlFor={`trt-customs-${route.id}`}>Tariff / Customs</label>
                            <select
                              id={`trt-customs-${route.id}`}
                              className="select-input"
                              value={
                                route.customsUnionOverride === null
                                  ? 'auto'
                                  : route.customsUnionOverride
                                    ? 'free'
                                    : 'tariff'
                              }
                              onChange={(e) =>
                                onUpdateRoute(route.id, {
                                  customsUnionOverride:
                                    e.target.value === 'auto'
                                      ? null
                                      : e.target.value === 'free',
                                })
                              }
                            >
                              <option value="auto">Auto (0% same realm)</option>
                              <option value="free">Free Trade / Ruler&apos;s Privilege (0%)</option>
                              <option value="tariff">Full RR p. 372 Tariff (5%/20%)</option>
                            </select>
                          </div>
                        </div>

                        {route.waypoints.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-xs"
                            onClick={() => onUpdateRoute(route.id, { waypoints: [] })}
                          >
                            Straighten (clear {route.waypoints.length} waypoints)
                          </button>
                        )}
                      </div>
                    )}
                    {isSelected && flowsActive && filteredFlows.length > 0 && (
                      <div className="trade-route-flows-box">
                        <strong>Sub-Module B Active Flows:</strong>
                        <div className="trade-route-flows-list">
                          {filteredFlows
                            .slice()
                            .sort((a, b) => b.flowStPerMonth - a.flowStPerMonth)
                            .slice(0, 6)
                            .map((flow) => (
                              <div key={flow.commodityId} className="trade-flow-row">
                                <span>
                                  {COMMODITY_BY_ID[flow.commodityId].shortName}{' '}
                                  {flow.direction === 'from_to' ? '→' : '←'}
                                </span>
                                <span className="mono-value">
                                  {formatVolume(flow.flowStPerMonth)} · margin{' '}
                                  {flow.netMarginGpPerSt >= 0 ? '+' : ''}
                                  {flow.netMarginGpPerSt.toFixed(2)} gp/st (frt{' '}
                                  {flow.freightGpPerSt.toFixed(2)})
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Floating bottom bar */}
      <div id="demographic-overlay-legend" className="overlay-legend-pill territory-class-pill">
        <strong>Trade Roads:</strong>
        {isDrawing ? (
          <>
            <select
              id="draw-route-mode-select"
              aria-label="Drawing route transport mode"
              className="select-input market-overlay-select"
              value={draft.mode}
              onChange={(e) => onChangeDraftMode(e.target.value as TradeRouteMode)}
            >
              {TRADE_ROUTE_MODE_CATALOG.filter(m => hexBendCount === null || m.rangeKind === 'road').map((m) => (
                <option key={m.id} value={m.id}>
                  {m.shortLabel}
                </option>
              ))}
            </select>
            <span className="trade-draw-hint">
              {hexBendCount !== null
                ? (hexBendCount ? `${hexBendCount} point${hexBendCount === 1 ? '' : 's'} · Click more hexes or finish` : 'Click the first hex')
                : fromDraftSettlement
                  ? `From ${fromDraftSettlement.name} (${draft.waypoints.length} bends) → click map for bends or destination settlement`
                  : 'Click origin settlement on map'}
            </span>
            {(hexBendCount ?? draft.waypoints.length) > 0 && (
              <button
                type="button"
                className="btn btn-xs"
                onClick={onUndoWaypoint}
              >
                {hexBendCount === null ? 'Undo bend' : 'Undo point'}
              </button>
            )}
            {hexBendCount !== null && (
              <button id="finish-hex-road-btn" type="button" className="btn btn-xs btn-primary"
                disabled={hexBendCount < 2} onClick={onFinishHexRoad}>Finish</button>
            )}
            <button
              id="cancel-draw-route-btn"
              type="button"
              className="btn btn-xs"
              onClick={onCancelDrawing}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            {TRADE_ROUTE_MODE_CATALOG.map((m) => (
              <span key={m.id} className="legend-item">
                <span className="legend-swatch" style={{ background: m.color }} />
                {m.shortLabel}
              </span>
            ))}

            <button
              id="start-draw-route-btn"
              type="button"
              className="btn btn-xs btn-primary"
              title="Draw a trade road, trail, river, or sea lane between settlements (with optional waypoints)"
              onClick={() => { setManagerOpen(false); setShowAutomatic(false); onStartDrawing(draft.mode); }}
            >
              + Draw Route
            </button>

            <button id="start-hex-road-btn" type="button" className="btn btn-xs"
              title="Draw through hexes to connect territory and markets along a road or trail"
              onClick={() => { setManagerOpen(false); setShowAutomatic(false); onStartDrawing(draft.mode === 'trail' ? 'trail' : 'road', true); }}>
              + Draw by hex
            </button>

            <button
              id="open-trade-routes-manager-btn"
              type="button"
              className={`btn btn-xs${managerOpen ? ' btn-toggled' : ''}`}
              onClick={() => setManagerOpen((prev) => !prev)}
            >
              Routes ({tradeRoutes.length + hexRoads.length})
            </button>

            <select
              id="trade-route-commodity-filter"
              aria-label="Highlight commodity trade flows"
              className="select-input market-overlay-select"
              value={commodityFilter}
              onChange={(e) => onChangeCommodityFilter(e.target.value as TradeRoutesCommodityFilter)}
            >
              <option value="all">All Routes</option>
              {COMMODITY_CATALOG.map((c) => (
                <option key={c.id} value={c.id}>
                  Flow: {c.shortName}
                </option>
              ))}
            </select>

            {marketRules.dynamicMarketsEnabled && (
              <button
                id="toggle-dynamic-trade-flows-btn"
                type="button"
                className={`btn btn-xs${marketRules.enableDynamicTradeFlows ? ' btn-toggled' : ''}`}
                title="Toggle Sub-Module B transport-cost-bounded dynamic trade flows"
                onClick={() => onToggleDynamicFlows(!marketRules.enableDynamicTradeFlows)}
              >
                {marketRules.enableDynamicTradeFlows ? 'Flows: Sub-Mod B ON' : 'Flows: OFF'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
});
