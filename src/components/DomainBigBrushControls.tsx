import { useMemo, useState } from 'react';
import { focusSection } from './SectionNav';
import type { MultiscaleHexLayers } from '../campaign/hexData';
import type { SettlementRecord } from '../campaign/worldEntities';
import type { HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { DomainRecord, DomainTerritoryPiece } from '../politics/domains';
import {
  SERFDOM_CATALOG,
  createDefaultRaceComposition,
  type DemographicRulesConfig,
  type DomainDemographicSummary,
  type RaceComposition,
  type SerfdomCategory,
} from '../simulation/demographicTypes';
import {
  formatRaceMixShort,
  normalizeRaceComposition,
} from '../simulation/demographics';
import {
  normalizeSerfdomShares,
  planDomainBigBrush,
  serfdomSharesFromCounts,
  type DomainBigBrushRaceScope,
  type DomainBigBrushRequest,
  type DomainBigBrushRuralMode,
  type DomainBigBrushSerfdomScope,
  type DomainBigBrushUrbanMode,
  type SerfdomShares,
} from '../simulation/domainBigBrush';
import type { MineRecord, MiningRulesConfig } from '../simulation/miningTypes';
import { RaceMixEditor } from './DemographicControls';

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

function formatMoraleShort(mod: number | null): string {
  return mod === null ? 'N/A' : `+${mod}`;
}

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
  const liveSerfdomShares = useMemo(
    () => serfdomSharesFromCounts(activeDemo.pooledSerfdom),
    [activeDemo.pooledSerfdom],
  );
  const liveRaceComposition = useMemo(
    () => normalizeRaceComposition(activeDemo.totalRaceComposition ?? createDefaultRaceComposition()),
    [activeDemo.totalRaceComposition],
  );

  const [applyRural, setApplyRural] = useState(false);
  const [lockRuralTotal, setLockRuralTotal] = useState(false);
  const [draftTargetRural, setTargetRural] = useState<number | null>(null);
  const [ruralMode, setRuralMode] = useState<DomainBigBrushRuralMode>(
    roundedCurrentRural > 0 ? 'scale_existing' : 'carrying_capacity',
  );

  const [applyChurchPct, setApplyChurchPct] = useState(false);
  const [draftTargetChurchPct, setTargetChurchPct] = useState<number | null>(null);

  const [applyUrban, setApplyUrban] = useState(false);
  const [lockUrbanTotal, setLockUrbanTotal] = useState(false);
  const [draftTargetUrban, setTargetUrban] = useState<number | null>(null);
  const [urbanMode, setUrbanMode] = useState<DomainBigBrushUrbanMode>('priority_by_tier');

  const [applySerfdom, setApplySerfdom] = useState(false);
  const [draftTargetSerfdomShares, setTargetSerfdomShares] = useState<SerfdomShares | null>(null);
  const [serfdomScope, setSerfdomScope] = useState<DomainBigBrushSerfdomScope>('both');

  const [applyRaceComposition, setApplyRaceComposition] = useState(false);
  const [draftTargetRaceComposition, setTargetRaceComposition] =
    useState<RaceComposition | null>(null);
  const [raceScope, setRaceScope] = useState<DomainBigBrushRaceScope>('rural_and_urban');

  const [respectPinned, setRespectPinned] = useState(true);
  const [slotPinOverrides, setSlotPinOverrides] = useState<Record<string, boolean>>({});
  const [settlementPinOverrides, setSettlementPinOverrides] = useState<Record<string, boolean>>({});
  const [showBreakdown, setShowBreakdown] = useState(false);

  // Derive live defaults during render instead of props-to-state useEffects (eliminates duplicate plan runs, M-26)
  const targetRural =
    !applyRural || lockRuralTotal ? roundedCurrentRural : (draftTargetRural ?? roundedCurrentRural);
  const targetChurchPct = !applyChurchPct
    ? roundedCurrentChurchPct
    : (draftTargetChurchPct ?? roundedCurrentChurchPct);
  const targetUrban =
    !applyUrban || lockUrbanTotal ? roundedCurrentUrban : (draftTargetUrban ?? roundedCurrentUrban);
  const targetSerfdomShares = !applySerfdom
    ? liveSerfdomShares
    : (draftTargetSerfdomShares ?? liveSerfdomShares);
  const targetRaceComposition = !applyRaceComposition
    ? liveRaceComposition
    : (draftTargetRaceComposition ?? liveRaceComposition);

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
      applySerfdom,
      targetSerfdomShares,
      serfdomScope,
      applyRaceComposition,
      targetRaceComposition,
      raceScope,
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
      applySerfdom,
      targetSerfdomShares,
      serfdomScope,
      applyRaceComposition,
      targetRaceComposition,
      raceScope,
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
  const hasAnyTargets = hasTerritorySlots || hasSettlements;
  const totalPinnedCount = plan.pinnedRuralSlotCount + plan.pinnedSettlementCount;

  const handleSerfdomPctChange = (cat: SerfdomCategory, raw: string) => {
    const parsed = Number.parseFloat(raw);
    const clampedPct = Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0;
    const remPct = Math.max(0, 100 - clampedPct);
    const others: SerfdomShares = {
      full_serf: cat === 'full_serf' ? 0 : targetSerfdomShares.full_serf,
      two_thirds_serf: cat === 'two_thirds_serf' ? 0 : targetSerfdomShares.two_thirds_serf,
      one_third_serf: cat === 'one_third_serf' ? 0 : targetSerfdomShares.one_third_serf,
      freeholder: cat === 'freeholder' ? 0 : targetSerfdomShares.freeholder,
    };
    const othersSum =
      others.full_serf + others.two_thirds_serf + others.one_third_serf + others.freeholder;

    let next: SerfdomShares;
    if (othersSum <= 1e-6) {
      const fallback: SerfdomCategory = cat === 'full_serf' ? 'freeholder' : 'full_serf';
      next = {
        full_serf: 0,
        two_thirds_serf: 0,
        one_third_serf: 0,
        freeholder: 0,
        [cat]: clampedPct,
        [fallback]: remPct,
      };
    } else {
      next = {
        full_serf: cat === 'full_serf' ? clampedPct : (others.full_serf / othersSum) * remPct,
        two_thirds_serf:
          cat === 'two_thirds_serf' ? clampedPct : (others.two_thirds_serf / othersSum) * remPct,
        one_third_serf:
          cat === 'one_third_serf' ? clampedPct : (others.one_third_serf / othersSum) * remPct,
        freeholder: cat === 'freeholder' ? clampedPct : (others.freeholder / othersSum) * remPct,
      };
    }
    setTargetSerfdomShares(normalizeSerfdomShares(next));
    setApplySerfdom(true);
  };

  const applySerfdomPreset = (shares: Partial<SerfdomShares>) => {
    setTargetSerfdomShares(normalizeSerfdomShares(shares));
    setApplySerfdom(true);
  };

  const handleReset = () => {
    setApplyRural(false);
    setLockRuralTotal(false);
    setTargetRural(roundedCurrentRural);
    setRuralMode(roundedCurrentRural > 0 ? 'scale_existing' : 'carrying_capacity');
    setApplyChurchPct(false);
    setTargetChurchPct(roundedCurrentChurchPct);
    setApplyUrban(false);
    setLockUrbanTotal(false);
    setTargetUrban(roundedCurrentUrban);
    setUrbanMode('priority_by_tier');
    setApplySerfdom(false);
    setTargetSerfdomShares(liveSerfdomShares);
    setSerfdomScope('both');
    setApplyRaceComposition(false);
    setTargetRaceComposition(liveRaceComposition);
    setRaceScope('rural_and_urban');
    setSlotPinOverrides({});
    setSettlementPinOverrides({});
  };

  const handleApply = () => {
    if (!plan.hasAnyChanges) return;
    onApplyBigBrush(request);
    setApplyRural(false);
    setLockRuralTotal(false);
    setApplyChurchPct(false);
    setApplyUrban(false);
    setLockUrbanTotal(false);
    setApplySerfdom(false);
    setApplyRaceComposition(false);
    setSlotPinOverrides({});
    setSettlementPinOverrides({});
  };

  const toggleSlotPin = (slotId: string, currentPinned: boolean) => {
    setSlotPinOverrides((prev) => {
      if (slotId in prev) {
        const next = { ...prev };
        delete next[slotId];
        return next;
      }
      return { ...prev, [slotId]: !currentPinned };
    });
  };

  const toggleSettlementPin = (settlementId: string, currentPinned: boolean) => {
    setSettlementPinOverrides((prev) => {
      if (settlementId in prev) {
        const next = { ...prev };
        delete next[settlementId];
        return next;
      }
      return { ...prev, [settlementId]: !currentPinned };
    });
  };

  const racePreviewFamilies =
    raceScope === 'rural_only'
      ? Math.round(plan.plannedRuralTotal)
      : raceScope === 'urban_only'
        ? Math.round(plan.plannedUrbanTotal)
        : Math.round(plan.plannedRuralTotal + plan.plannedUrbanTotal);

  const anyDraftActive =
    applyRural ||
    lockRuralTotal ||
    applyChurchPct ||
    applyUrban ||
    lockUrbanTotal ||
    applySerfdom ||
    applyRaceComposition ||
    Object.keys(slotPinOverrides).length > 0 ||
    Object.keys(settlementPinOverrides).length > 0;

  return (
    <div id="domain-big-brush-panel" className="big-brush-box">
      <p className="field-hint big-brush-intro">
        Plan changes to <strong>{domain.name}</strong>’s direct hexes and settlements.
        Vassal holdings are excluded. Review the preview before applying.
        Pinned items stay untouched when &ldquo;Keep pinned fixed&rdquo; is checked.
      </p>
      <button type="button" className="btn btn-xs" onClick={() => focusSection(document.getElementById('big-brush-preview-summary'))}>
        Review changes
      </button>

      {/* 1. Rural Families */}
      <div className="big-brush-group">
        <label className="checkbox-row big-brush-toggle">
          <input
            id="big-brush-apply-rural"
            type="checkbox"
            checked={applyRural}
            disabled={!hasTerritorySlots}
            onChange={(e) => {
              const checked = e.target.checked;
              setApplyRural(checked);
              if (!checked) setLockRuralTotal(false);
            }}
          />
          <span>
            <strong>Rural Families</strong>
            {hasTerritorySlots
              ? ` (${plan.ruralSlots.length} hex slot${plan.ruralSlots.length === 1 ? '' : 's'}, cap ${Math.round(plan.ruralCarryingCapacityTotal).toLocaleString()})`
              : ' (no territory hexes)'}
          </span>
        </label>

        {hasTerritorySlots && (
          <>
            <div className="grid-two-col">
              <div className="field-stack">
                <label className="field-label" htmlFor="big-brush-rural-input">
                  {lockRuralTotal ? 'Fixed rural fam' : 'Target rural fam'}
                </label>
                <input
                  id="big-brush-rural-input"
                  type="number"
                  min={0}
                  step={50}
                  className="num-input"
                  disabled={lockRuralTotal}
                  value={lockRuralTotal ? roundedCurrentRural : targetRural}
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
                  <option value="uniform">Uniform (even by hex area)</option>
                  <option value="scale_existing">Scale existing</option>
                  <option value="fill_empty">Fill empty hexes only</option>
                </select>
              </div>
            </div>

            <label className="checkbox-row" style={{ marginTop: 4 }}>
              <input
                id="big-brush-lock-rural-total"
                type="checkbox"
                checked={lockRuralTotal}
                onChange={(e) => {
                  const locked = e.target.checked;
                  setLockRuralTotal(locked);
                  if (locked) {
                    setTargetRural(roundedCurrentRural);
                    setApplyRural(true);
                    if (ruralMode === 'scale_existing' || ruralMode === 'fill_empty') {
                      setRuralMode('uniform');
                    }
                  }
                }}
              />
              <span>
                Fix current total ({roundedCurrentRural.toLocaleString()} fam) &amp; redistribute
                across hexes
              </span>
            </label>
          </>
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
            onChange={(e) => {
              const checked = e.target.checked;
              setApplyUrban(checked);
              if (!checked) setLockUrbanTotal(false);
            }}
          />
          <span>
            <strong>Urban Families</strong>
            {hasSettlements
              ? ` (${plan.settlements.length} settlement${plan.settlements.length === 1 ? '' : 's'})`
              : ' (no direct settlements)'}
          </span>
        </label>

        {hasSettlements ? (
          <>
            <div className="grid-two-col">
              <div className="field-stack">
                <label className="field-label" htmlFor="big-brush-urban-input">
                  {lockUrbanTotal ? 'Fixed urban fam' : 'Target urban fam'}
                </label>
                <input
                  id="big-brush-urban-input"
                  type="number"
                  min={0}
                  step={50}
                  className="num-input"
                  disabled={lockUrbanTotal}
                  value={lockUrbanTotal ? roundedCurrentUrban : targetUrban}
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

            {plan.settlements.length >= 2 && (
              <label className="checkbox-row" style={{ marginTop: 4 }}>
                <input
                  id="big-brush-lock-urban-total"
                  type="checkbox"
                  checked={lockUrbanTotal}
                  onChange={(e) => {
                    const locked = e.target.checked;
                    setLockUrbanTotal(locked);
                    if (locked) {
                      setTargetUrban(roundedCurrentUrban);
                      setApplyUrban(true);
                      if (urbanMode === 'scale_existing') {
                        setUrbanMode('priority_by_tier');
                      }
                    }
                  }}
                />
                <span>
                  Fix current total ({roundedCurrentUrban.toLocaleString()} fam) &amp; redistribute
                  across settlements
                </span>
              </label>
            )}
          </>
        ) : (
          <p className="field-hint">
            Place or assign at least one settlement in this domain to distribute urban families by
            settlement tier priority.
          </p>
        )}
      </div>

      {/* 4. Peasant Serfdom Mix */}
      <div className="big-brush-group" id="big-brush-composition">
        <div className="field-label-row">
          <label className="checkbox-row big-brush-toggle">
            <input
              id="big-brush-apply-serfdom"
              type="checkbox"
              checked={applySerfdom}
              disabled={!hasTerritorySlots}
              onChange={(e) => setApplySerfdom(e.target.checked)}
            />
            <span>
              <strong>Peasant Serfdom Mix</strong>
            </span>
          </label>
          {hasTerritorySlots && (
            <select
              id="big-brush-serfdom-scope"
              className="select-input big-brush-inline-select"
              aria-label="Serfdom target peasant pool"
              value={serfdomScope}
              onChange={(e) => {
                setSerfdomScope(e.target.value as DomainBigBrushSerfdomScope);
                setApplySerfdom(true);
              }}
            >
              <option value="both">Secular &amp; church</option>
              <option value="secular_only">Secular only</option>
              <option value="church_only">Church only</option>
            </select>
          )}
        </div>

        {hasTerritorySlots && (
          <>
            <div className="stacked-bar" role="img" aria-label="Target serfdom shares">
              {SERFDOM_CATALOG.map((cat) => {
                const pct = targetSerfdomShares[cat.id];
                if (pct <= 0) return null;
                return (
                  <span
                    key={cat.id}
                    className="stacked-bar-seg"
                    style={{ width: `${pct}%`, backgroundColor: cat.color }}
                    title={`${cat.label}: ${pct.toFixed(1)}%`}
                  />
                );
              })}
            </div>

            <div className="preset-chip-row">
              <button
                id="big-brush-serfdom-preset-full"
                type="button"
                className="btn btn-xxs"
                onClick={() => applySerfdomPreset({ full_serf: 100 })}
              >
                100% Full
              </button>
              <button
                id="big-brush-serfdom-preset-half"
                type="button"
                className="btn btn-xxs"
                onClick={() => applySerfdomPreset({ full_serf: 50, freeholder: 50 })}
              >
                50/50 Full/Free
              </button>
              <button
                id="big-brush-serfdom-preset-third"
                type="button"
                className="btn btn-xxs"
                onClick={() => applySerfdomPreset({ one_third_serf: 100 })}
              >
                100% 1/3
              </button>
              <button
                id="big-brush-serfdom-preset-free"
                type="button"
                className="btn btn-xxs"
                onClick={() => applySerfdomPreset({ freeholder: 100 })}
              >
                100% Free
              </button>
            </div>

            <div className="big-brush-serfdom-grid">
              {SERFDOM_CATALOG.map((cat) => (
                <div key={cat.id} className="field-stack">
                  <label className="field-label" htmlFor={`big-brush-serf-${cat.id}`}>
                    {cat.shortLabel} %
                  </label>
                  <input
                    id={`big-brush-serf-${cat.id}`}
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    className="num-input num-input--xs"
                    value={Math.round(targetSerfdomShares[cat.id] * 10) / 10}
                    onChange={(e) => handleSerfdomPctChange(cat.id, e.target.value)}
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 5. Racial Composition */}
      <div className="big-brush-group">
        <div className="field-label-row">
          <label className="checkbox-row big-brush-toggle">
            <input
              id="big-brush-apply-race"
              type="checkbox"
              checked={applyRaceComposition}
              disabled={!hasAnyTargets}
              onChange={(e) => setApplyRaceComposition(e.target.checked)}
            />
            <span>
              <strong>Racial Composition</strong>
            </span>
          </label>
          {hasAnyTargets && (
            <select
              id="big-brush-race-scope"
              className="select-input big-brush-inline-select"
              aria-label="Racial composition target scope"
              value={raceScope}
              onChange={(e) => {
                setRaceScope(e.target.value as DomainBigBrushRaceScope);
                setApplyRaceComposition(true);
              }}
            >
              <option value="rural_and_urban">Rural &amp; urban</option>
              <option value="rural_only">Rural hexes only</option>
              <option value="urban_only">Settlements only</option>
            </select>
          )}
        </div>

        {hasAnyTargets && (
          <RaceMixEditor
            idPrefix="big-brush-race"
            composition={targetRaceComposition}
            totalFamilies={racePreviewFamilies > 0 ? racePreviewFamilies : undefined}
            compact
            onChange={(nextRace) => {
              setTargetRaceComposition(nextRace);
              setApplyRaceComposition(true);
            }}
          />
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
        {(applySerfdom ||
          plan.currentFreedomMorale.moraleModifier !== plan.plannedFreedomMorale.moraleModifier) && (
          <div className="revenue-summary-row">
            <span>Freedom morale</span>
            <strong id="big-brush-preview-freedom" className="mono-value">
              {formatMoraleShort(plan.currentFreedomMorale.moraleModifier)} &rarr;{' '}
              {formatMoraleShort(plan.plannedFreedomMorale.moraleModifier)}
              {plan.plannedFreedomMorale.averageFreedom !== null
                ? ` (${(plan.plannedFreedomMorale.averageFreedom * 100).toFixed(1)}%)`
                : ''}
            </strong>
          </div>
        )}
        {applyRaceComposition && (
          <div className="revenue-summary-row">
            <span>Racial mix</span>
            <strong id="big-brush-preview-race" className="mono-value">
              {formatRaceMixShort(plan.plannedRaceComposition)}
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
      {hasAnyTargets && (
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
                            aria-pressed={s.isPinned}
                            onClick={() => toggleSettlementPin(s.settlementId, s.isPinned)}
                            title={
                              s.isPinned
                                ? 'Unpin settlement for domain big-brush'
                                : 'Pin settlement so domain big-brush keeps its population & race fixed'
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
                          {slot.isReadOnlyShared ? (
                            <button
                              type="button"
                              className="btn btn-xxs"
                              disabled
                              title="Straddles a domain border — kept fixed so neighboring domains stay unchanged"
                            >
                              Shared
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={`btn btn-xxs${slot.isPinned ? ' btn-toggled' : ''}`}
                              aria-pressed={slot.isPinned}
                              onClick={() => toggleSlotPin(slot.slotId, slot.isPinned)}
                              title={
                                slot.isPinned
                                  ? 'Unpin hex for domain big-brush'
                                  : 'Pin hex so domain big-brush keeps its rural profile fixed'
                              }
                            >
                              {slot.isPinned ? 'Pinned' : 'Pin'}
                            </button>
                          )}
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
          disabled={!anyDraftActive}
          onClick={handleReset}
        >
          Reset
        </button>
        <button type="button" className="btn btn-xs" onClick={() => focusSection(document.getElementById('domain-big-brush-panel'))}>
          Back to inputs
        </button>
      </div>
    </div>
  );
}
