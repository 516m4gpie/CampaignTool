import { useEffect, useMemo, useState } from 'react';
import type { MultiscaleHexLayers } from '../campaign/hexData';
import type { SettlementRecord } from '../campaign/worldEntities';
import type { HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { DomainRecord, DomainTerritoryPiece } from '../politics/domains';
import type {
  DemographicRulesConfig,
  DomainDemographicSummary,
} from '../simulation/demographicTypes';
import {
  planDomainBigBrush,
  type DomainBigBrushRequest,
  type DomainBigBrushRuralMode,
  type DomainBigBrushUrbanMode,
} from '../simulation/domainBigBrush';
import type { MineRecord, MiningRulesConfig } from '../simulation/miningTypes';

export interface DomainBigBrushControlsProps {
  domain: DomainRecord;
  activeDemo: DomainDemographicSummary;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules: DemographicRulesConfig;
  mines: readonly MineRecord[];
  miningRules: MiningRulesConfig;
  onApplyBigBrush: (request: DomainBigBrushRequest) => void;
  onFocusEntity?: (entity: WorldEntityRef) => void;
}

const CHURCH_PCT_PRESETS = [0, 10, 20, 25, 33] as const;

export function DomainBigBrushControls({
  domain,
  activeDemo,
  domains,
  territories,
  settlements,
  hexLayers,
  baseConfig,
  calibration,
  demographicRules,
  mines,
  miningRules,
  onApplyBigBrush,
  onFocusEntity,
}: DomainBigBrushControlsProps) {
  const roundedCurrentRural = Math.round(activeDemo.ruralFamilies);
  const roundedCurrentChurchPct = Math.round(activeDemo.churchSharePct * 10) / 10;
  const roundedCurrentUrban = Math.round(activeDemo.urbanFamilies);

  const [applyRural, setApplyRural] = useState(false);
  const [targetRural, setTargetRural] = useState<number>(roundedCurrentRural);
  const [ruralMode, setRuralMode] = useState<DomainBigBrushRuralMode>(
    roundedCurrentRural > 0 ? 'scale_existing' : 'carrying_capacity',
  );

  const [applyChurchPct, setApplyChurchPct] = useState(false);
  const [targetChurchPct, setTargetChurchPct] = useState<number>(roundedCurrentChurchPct);

  const [applyUrban, setApplyUrban] = useState(false);
  const [targetUrban, setTargetUrban] = useState<number>(roundedCurrentUrban);
  const [urbanMode, setUrbanMode] = useState<DomainBigBrushUrbanMode>('priority_by_tier');

  const [respectPinned, setRespectPinned] = useState(true);
  const [slotPinOverrides, setSlotPinOverrides] = useState<Record<string, boolean>>({});
  const [settlementPinOverrides, setSettlementPinOverrides] = useState<Record<string, boolean>>({});
  const [showBreakdown, setShowBreakdown] = useState(false);

  // Reset drafts whenever the selected domain changes
  useEffect(() => {
    setApplyRural(false);
    setTargetRural(Math.round(activeDemo.ruralFamilies));
    setRuralMode(activeDemo.ruralFamilies > 0 ? 'scale_existing' : 'carrying_capacity');
    setApplyChurchPct(false);
    setTargetChurchPct(Math.round(activeDemo.churchSharePct * 10) / 10);
    setApplyUrban(false);
    setTargetUrban(Math.round(activeDemo.urbanFamilies));
    setUrbanMode('priority_by_tier');
    setRespectPinned(true);
    setSlotPinOverrides({});
    setSettlementPinOverrides({});
  }, [domain.id]);

  // Keep unchecked draft inputs synced with live domain totals (e.g. after Undo/Apply/Hex edit)
  useEffect(() => {
    if (!applyRural) setTargetRural(roundedCurrentRural);
  }, [applyRural, roundedCurrentRural]);

  useEffect(() => {
    if (!applyChurchPct) setTargetChurchPct(roundedCurrentChurchPct);
  }, [applyChurchPct, roundedCurrentChurchPct]);

  useEffect(() => {
    if (!applyUrban) setTargetUrban(roundedCurrentUrban);
  }, [applyUrban, roundedCurrentUrban]);

  const request: DomainBigBrushRequest = useMemo(
    () => ({
      domainId: domain.id,
      applyRural,
      targetRuralFamilies: targetRural,
      ruralMode,
      applyChurchPct,
      targetChurchPct,
      applyUrban,
      targetUrbanFamilies: targetUrban,
      urbanMode,
      respectPinned,
      slotPinOverrides,
      settlementPinOverrides,
    }),
    [
      domain.id,
      applyRural,
      targetRural,
      ruralMode,
      applyChurchPct,
      targetChurchPct,
      applyUrban,
      targetUrban,
      urbanMode,
      respectPinned,
      slotPinOverrides,
      settlementPinOverrides,
    ],
  );

  const plan = useMemo(
    () =>
      planDomainBigBrush({
        request,
        domains,
        territories,
        settlements,
        hexLayers,
        baseConfig,
        calibration,
        demographicRules,
        mines,
        miningRules,
      }),
    [
      request,
      domains,
      territories,
      settlements,
      hexLayers,
      baseConfig,
      calibration,
      demographicRules,
      mines,
      miningRules,
    ],
  );

  const hasTerritorySlots = plan.ruralSlots.length > 0;
  const hasSettlements = plan.settlements.length > 0;
  const totalPinnedCount = plan.pinnedRuralSlotCount + plan.pinnedSettlementCount;

  const handleReset = () => {
    setApplyRural(false);
    setTargetRural(roundedCurrentRural);
    setRuralMode(roundedCurrentRural > 0 ? 'scale_existing' : 'carrying_capacity');
    setApplyChurchPct(false);
    setTargetChurchPct(roundedCurrentChurchPct);
    setApplyUrban(false);
    setTargetUrban(roundedCurrentUrban);
    setUrbanMode('priority_by_tier');
    setSlotPinOverrides({});
    setSettlementPinOverrides({});
  };

  const handleApply = () => {
    if (!plan.hasAnyChanges) return;
    onApplyBigBrush(request);
    setApplyRural(false);
    setApplyChurchPct(false);
    setApplyUrban(false);
    setSlotPinOverrides({});
    setSettlementPinOverrides({});
  };

  const toggleSlotPin = (slotId: string, currentPinned: boolean) => {
    setSlotPinOverrides((prev) => ({
      ...prev,
      [slotId]: !currentPinned,
    }));
  };

  const toggleSettlementPin = (settlementId: string, currentPinned: boolean) => {
    setSettlementPinOverrides((prev) => ({
      ...prev,
      [settlementId]: !currentPinned,
    }));
  };

  return (
    <div id="domain-big-brush-panel" className="big-brush-box">
      <p className="field-hint big-brush-intro">
        Edit domain-wide totals to automatically redefine individual hexes and settlements.
        Pinned items stay untouched when &ldquo;Keep pinned fixed&rdquo; is checked.
      </p>

      {/* 1. Rural Families */}
      <div className="big-brush-group">
        <label className="checkbox-row big-brush-toggle">
          <input
            id="big-brush-apply-rural"
            type="checkbox"
            checked={applyRural}
            disabled={!hasTerritorySlots}
            onChange={(e) => setApplyRural(e.target.checked)}
          />
          <span>
            <strong>Rural Families</strong>
            {hasTerritorySlots
              ? ` (${plan.ruralSlots.length} hex slot${plan.ruralSlots.length === 1 ? '' : 's'}, cap ${Math.round(plan.ruralCarryingCapacityTotal).toLocaleString()})`
              : ' (no territory hexes)'}
          </span>
        </label>

        {hasTerritorySlots && (
          <div className="grid-two-col">
            <div className="field-stack">
              <label className="field-label" htmlFor="big-brush-rural-input">
                Target rural fam
              </label>
              <input
                id="big-brush-rural-input"
                type="number"
                min={0}
                step={50}
                className="num-input"
                value={targetRural}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  setTargetRural(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
                  setApplyRural(true);
                }}
              />
            </div>

            <div className="field-stack">
              <label className="field-label" htmlFor="big-brush-rural-mode">
                Distribution
              </label>
              <select
                id="big-brush-rural-mode"
                className="select-input"
                value={ruralMode}
                onChange={(e) => {
                  setRuralMode(e.target.value as DomainBigBrushRuralMode);
                  setApplyRural(true);
                }}
              >
                <option value="carrying_capacity">By carrying capacity</option>
                <option value="scale_existing">Scale existing</option>
                <option value="fill_empty">Fill empty hexes only</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 2. Church Property % */}
      <div className="big-brush-group">
        <label className="checkbox-row big-brush-toggle">
          <input
            id="big-brush-apply-church"
            type="checkbox"
            checked={applyChurchPct}
            disabled={!hasTerritorySlots}
            onChange={(e) => setApplyChurchPct(e.target.checked)}
          />
          <span>
            <strong>Church Property %</strong> (peasants on church estates)
          </span>
        </label>

        {hasTerritorySlots && (
          <>
            <div className="input-inline">
              <input
                id="big-brush-church-input"
                type="number"
                min={0}
                max={100}
                step={1}
                className="num-input"
                value={targetChurchPct}
                onChange={(e) => {
                  const parsed = Number.parseFloat(e.target.value);
                  setTargetChurchPct(
                    Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0,
                  );
                  setApplyChurchPct(true);
                }}
              />
              <span className="muted-inline">%</span>
              <div className="preset-chip-row">
                {CHURCH_PCT_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={`btn btn-xxs${
                      applyChurchPct && Math.abs(targetChurchPct - pct) < 0.05
                        ? ' btn-toggled'
                        : ''
                    }`}
                    onClick={() => {
                      setTargetChurchPct(pct);
                      setApplyChurchPct(true);
                    }}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* 3. Urban Families */}
      <div className="big-brush-group">
        <label className="checkbox-row big-brush-toggle">
          <input
            id="big-brush-apply-urban"
            type="checkbox"
            checked={applyUrban}
            disabled={!hasSettlements}
            onChange={(e) => setApplyUrban(e.target.checked)}
          />
          <span>
            <strong>Urban Families</strong>
            {hasSettlements
              ? ` (${plan.settlements.length} settlement${plan.settlements.length === 1 ? '' : 's'})`
              : ' (no direct settlements)'}
          </span>
        </label>

        {hasSettlements ? (
          <div className="grid-two-col">
            <div className="field-stack">
              <label className="field-label" htmlFor="big-brush-urban-input">
                Target urban fam
              </label>
              <input
                id="big-brush-urban-input"
                type="number"
                min={0}
                step={50}
                className="num-input"
                value={targetUrban}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  setTargetUrban(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
                  setApplyUrban(true);
                }}
              />
            </div>

            <div className="field-stack">
              <label className="field-label" htmlFor="big-brush-urban-mode">
                Distribution
              </label>
              <select
                id="big-brush-urban-mode"
                className="select-input"
                value={urbanMode}
                onChange={(e) => {
                  setUrbanMode(e.target.value as DomainBigBrushUrbanMode);
                  setApplyUrban(true);
                }}
              >
                <option value="priority_by_tier">Priority by tier size</option>
                <option value="scale_existing">Scale existing</option>
              </select>
            </div>
          </div>
        ) : (
          <p className="field-hint">
            Place or assign at least one settlement in this domain to distribute urban families by
            settlement tier priority.
          </p>
        )}
      </div>

      {/* Pinned Preservation Option */}
      <label className="checkbox-row">
        <input
          id="big-brush-respect-pinned"
          type="checkbox"
          checked={respectPinned}
          onChange={(e) => setRespectPinned(e.target.checked)}
        />
        <span>
          Keep pinned hexes/settlements fixed
          {totalPinnedCount > 0 ? ` (${totalPinnedCount} pinned)` : ''}
        </span>
      </label>

      {/* Live Planned Summary */}
      <div id="big-brush-preview-summary" className="revenue-summary-box">
        <div className="revenue-summary-row">
          <span>Rural</span>
          <strong className="mono-value">
            {Math.round(plan.currentRuralTotal).toLocaleString()} &rarr;{' '}
            {Math.round(plan.plannedRuralTotal).toLocaleString()} fam
          </strong>
        </div>
        <div className="revenue-summary-row">
          <span>Church share</span>
          <strong className="mono-value">
            {plan.currentChurchSharePct.toFixed(1)}% &rarr; {plan.plannedChurchSharePct.toFixed(1)}%
            ({Math.round(plan.plannedChurchFamilies).toLocaleString()} fam)
          </strong>
        </div>
        {hasSettlements && (
          <div className="revenue-summary-row">
            <span>Urban</span>
            <strong className="mono-value">
              {plan.currentUrbanTotal.toLocaleString()} &rarr;{' '}
              {plan.plannedUrbanTotal.toLocaleString()} fam
            </strong>
          </div>
        )}
      </div>

      {plan.warnings.length > 0 && (
        <div id="big-brush-warnings" className="demo-warning-box" role="alert">
          {plan.warnings.slice(0, 6).map((w, i) => (
            <div key={i}>&#9888; {w}</div>
          ))}
        </div>
      )}

      {/* Expandable Per-Settlement & Per-Hex Breakdown with Pin Toggles */}
      {(hasSettlements || hasTerritorySlots) && (
        <div>
          <button
            id="toggle-big-brush-breakdown-btn"
            type="button"
            className="btn btn-xs"
            aria-expanded={showBreakdown}
            onClick={() => setShowBreakdown((prev) => !prev)}
          >
            {showBreakdown
              ? 'Hide hex & settlement breakdown'
              : `Preview breakdown (${plan.ruralSlots.length} hexes, ${plan.settlements.length} settlements)`}
          </button>

          {showBreakdown && (
            <div className="big-brush-breakdown">
              {hasSettlements && (
                <div className="big-brush-breakdown-block">
                  <div className="field-label">
                    Settlements (priority by required tier size)
                  </div>
                  <div className="big-brush-item-list">
                    {plan.settlements.map((s) => (
                      <div
                        key={s.settlementId}
                        className={`big-brush-item-row${s.changed ? ' is-changed' : ''}`}
                      >
                        <div className="big-brush-item-main">
                          <button
                            type="button"
                            className="big-brush-link-btn"
                            onClick={() =>
                              onFocusEntity?.({ kind: 'settlement', id: s.settlementId })
                            }
                            title="Focus settlement on map"
                          >
                            {s.name}
                          </button>
                          <span className="muted-inline">
                            {s.typeLabel} (min {s.minFamilies.toLocaleString()})
                            {s.isFreeCity ? ' · Free City' : ''}
                          </span>
                        </div>
                        <div className="big-brush-item-right">
                          <span
                            className={`mono-value${
                              s.belowMin || s.aboveMax ? ' big-brush-warn-text' : ''
                            }`}
                          >
                            {s.currentUrbanFamilies.toLocaleString()} &rarr;{' '}
                            {s.plannedUrbanFamilies.toLocaleString()}
                          </span>
                          <button
                            type="button"
                            className={`btn btn-xxs${s.isPinned ? ' btn-toggled' : ''}`}
                            onClick={() => toggleSettlementPin(s.settlementId, s.isPinned)}
                            title={
                              s.isPinned
                                ? 'Unpin settlement for domain big-brush'
                                : 'Pin settlement so domain big-brush keeps its population fixed'
                            }
                          >
                            {s.isPinned ? 'Pinned' : 'Pin'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {hasTerritorySlots && (
                <div className="big-brush-breakdown-block">
                  <div className="field-label">
                    Territory Hexes ({plan.ruralSlots.length})
                  </div>
                  <div className="big-brush-item-list">
                    {plan.ruralSlots.map((slot) => (
                      <div
                        key={slot.slotId}
                        className={`big-brush-item-row${slot.changed ? ' is-changed' : ''}`}
                      >
                        <div className="big-brush-item-main">
                          <span className="mono-value">
                            ({slot.q},{slot.r}) {slot.partLabel}
                          </span>
                          <span className="muted-inline">
                            cap {Math.round(slot.carryingCapacity).toLocaleString()} · ch{' '}
                            {slot.plannedChurchPct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="big-brush-item-right">
                          <span
                            className={`mono-value${
                              slot.exceedsCap ? ' big-brush-warn-text' : ''
                            }`}
                          >
                            {Math.round(slot.currentEffectiveRural).toLocaleString()} &rarr;{' '}
                            {Math.round(slot.plannedEffectiveRural).toLocaleString()}
                          </span>
                          <button
                            type="button"
                            className={`btn btn-xxs${slot.isPinned ? ' btn-toggled' : ''}`}
                            onClick={() => toggleSlotPin(slot.slotId, slot.isPinned)}
                            title={
                              slot.isPinned
                                ? 'Unpin hex for domain big-brush'
                                : 'Pin hex so domain big-brush keeps its population & church % fixed'
                            }
                          >
                            {slot.isPinned ? 'Pinned' : 'Pin'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="button-row">
        <button
          id="apply-domain-big-brush-btn"
          type="button"
          className="btn btn-primary btn-xs"
          disabled={!plan.hasAnyChanges}
          onClick={handleApply}
        >
          Apply to Domain
          {plan.hasAnyChanges
            ? ` (${plan.changedRuralSlotCount} hex${plan.changedRuralSlotCount === 1 ? '' : 'es'}${
                plan.changedSettlementCount > 0
                  ? `, ${plan.changedSettlementCount} stl`
                  : ''
              })`
            : ''}
        </button>
        <button
          id="reset-domain-big-brush-btn"
          type="button"
          className="btn btn-xs"
          disabled={
            !applyRural &&
            !applyChurchPct &&
            !applyUrban &&
            Object.keys(slotPinOverrides).length === 0 &&
            Object.keys(settlementPinOverrides).length === 0
          }
          onClick={handleReset}
        >
          Reset
        </button>
      </div>
    </div>
  );
}
