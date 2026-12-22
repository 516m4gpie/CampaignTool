import { useMemo, useState } from 'react';
import type {
  HexRecord,
  HexResolutionMiles,
  MultiscaleHexLayers,
} from '../campaign/hexData';
import type { GeoFeatureRecord, HexFeatureIndex } from '../campaign/worldEntities';
import type { AxialCoord, HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import {
  getEffectiveDomainClassification,
  type DomainRecord,
} from '../politics/domains';
import { getRecommendedCashGarrisonGp } from '../politics/dwarvenVault';
import {
  DEFAULT_DOMAIN_FISCAL_SETTINGS,
  DOMAIN_MONOPOLY_TIER_BY_ID,
  DOMAIN_MONOPOLY_TIER_CATALOG,
  STRONGHOLD_MAINTENANCE_RATE_MONTHLY,
  createDefaultDomainFiscalSettings,
  createDefaultDomainMonopolyRecord,
  createDefaultHexLandValueData,
  hasNonEmptyLandValue,
  type DomainFiscalSettings,
  type DomainFiscalLedger,
  type DomainMonopolyRecord,
  type DomainMonopolyScope,
  type DomainMonopolyTier,
  type HexLandValueData,
  type HexOreMode,
  type JjOreGrade,
} from '../simulation/economyTypes';
import {
  evaluateHexLandValue,
  rollHexLandValue,
} from '../simulation/economy';
import { formatGp } from '../utils/formatters';
import { DraftNumberInput, parseDraftNumber } from './DraftNumberInput';

function mineCharge(gp: number): string {
  return gp > 0 ? ` + ${formatGp(gp)} gp mines` : '';
}

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) {
    return Math.round(rounded).toLocaleString();
  }
  return rounded.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

// ---------------------------------------------------------------------------
// 1. Hex Land Value Section (HexInspectorPanel — Single + Bulk)
// ---------------------------------------------------------------------------

export interface HexLandValueSectionProps {
  activeResolution: HexResolutionMiles;
  selectedCoords: readonly AxialCoord[];
  hexLayers: MultiscaleHexLayers;
  features: readonly GeoFeatureRecord[];
  featureIndex?: HexFeatureIndex;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  onUpdateSelectedHexes: (updater: (current: HexRecord) => HexRecord) => void;
}

export function HexLandValueSection({
  activeResolution,
  selectedCoords,
  hexLayers,
  features,
  featureIndex,
  hexGridConfig,
  calibration,
  onUpdateSelectedHexes,
}: HexLandValueSectionProps) {
  const [rollNonce, setRollNonce] = useState(1);
  const [bulkLvValue, setBulkLvValue] = useState<number | null>(null);

  const isSingle = selectedCoords.length === 1;
  const singleCoord = isSingle ? selectedCoords[0] : null;

  const singleBreakdown = useMemo(() => {
    if (!singleCoord) return null;
    return evaluateHexLandValue({
      coord: singleCoord,
      resolution: activeResolution,
      hexLayers,
      features,
      featureIndex,
      baseConfig: hexGridConfig,
      calibration,
    });
  }, [singleCoord, activeResolution, hexLayers, features, featureIndex, hexGridConfig, calibration]);

  const directSingleHex = singleCoord
    ? (activeResolution === 6
        ? hexLayers.hexes6mi
        : activeResolution === 3
          ? hexLayers.hexes3mi
          : hexLayers.hexes1mi)[`${singleCoord.q},${singleCoord.r}`] ?? null
    : null;

  const currentLvData: HexLandValueData =
    directSingleHex?.landValue ?? createDefaultHexLandValueData();

  const patchLandValue = (
    patchFn: (lv: HexLandValueData, rec: HexRecord) => HexLandValueData,
  ) => {
    onUpdateSelectedHexes((rec) => {
      const existing: HexLandValueData =
        rec.landValue ??
        (isSingle && singleBreakdown?.isInherited
          ? {
              baseRoll: singleBreakdown.isRolled ? singleBreakdown.baseValue : null,
              rolledFormula: singleBreakdown.isRolled ? singleBreakdown.diceFormula : null,
              oreMode: singleBreakdown.oreMode,
              jjOreGrade: singleBreakdown.jjOreGradeSetting,
              improvementBonus: singleBreakdown.improvementBonusRequested,
              landValueOverride: singleBreakdown.isOverridden
                ? singleBreakdown.effectiveLV
                : null,
            }
          : createDefaultHexLandValueData());
      const next = patchFn(existing, rec);
      return {
        ...rec,
        landValue: hasNonEmptyLandValue(next) ? next : undefined,
      };
    });
  };

  const handleRollSelected = () => {
    const seed = `c1028-lv-${rollNonce}-${Date.now()}`;
    setRollNonce((n) => n + 1);
    patchLandValue((lv, rec) => {
      const rolled = rollHexLandValue({
        terrain: rec.terrain,
        hasRiver: rec.hasRiver,
        civilized: rec.civilized,
        coord: { q: rec.q, r: rec.r },
        resolution: activeResolution,
        seed,
      });
      if (!rolled) return lv;
      return {
        ...lv,
        baseRoll: rolled.baseRoll,
        rolledFormula: rolled.rolledFormula,
      };
    });
  };

  const handleApplyBulkLv = (valueToApply: number | null = bulkLvValue) => {
    if (valueToApply === null || !Number.isFinite(valueToApply)) return;
    const clamped = Math.max(0, valueToApply);
    patchLandValue((lv) => ({
      ...lv,
      landValueOverride: clamped,
    }));
  };

  if (selectedCoords.length === 0) return null;

  if (!isSingle) {
    return (
      <section id="hex-land-value-section" className="drawer-section">
        <div className="field-label-row">
          <h3 className="section-heading">Land Value (RULES.md §3.2)</h3>
          <span className="mono-badge">{selectedCoords.length} hexes</span>
        </div>

        <p className="field-hint">
          Terrain × River table: Major River <code>2d3+3</code>, Farmland/Plains/Forest/Scrub{' '}
          <code>3d3</code>, Hills/Jungle/Marsh <code>2d4</code>, Barren/Desert/Mtn/Tundra{' '}
          <code>2d3</code>, Water <code>0</code>.
        </p>

        <div className="field-block">
          <label htmlFor="bulk-set-lv-input">Set Land Value for Selected Hexes (gp/fam)</label>
          <div className="input-inline">
            <DraftNumberInput
              id="bulk-set-lv-input"
              min={0}
              step={0.5}
              allowEmpty
              placeholder="e.g. 6"
              className="num-input"
              value={bulkLvValue}
              onCommit={(val) => setBulkLvValue(val)}
              onCommitEmpty={() => setBulkLvValue(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const parsed = parseDraftNumber(
                    e.currentTarget.value,
                    { min: 0, allowEmpty: true },
                    'commit',
                  );
                  if (parsed.kind === 'valid') {
                    handleApplyBulkLv(parsed.value);
                  }
                }
              }}
            />
            <button
              id="bulk-apply-lv-btn"
              type="button"
              className="btn btn-xs btn-primary"
              disabled={bulkLvValue === null}
              onClick={() => handleApplyBulkLv()}
            >
              Set LV ({selectedCoords.length})
            </button>
          </div>
        </div>

        <div className="button-row">
          <button
            id="bulk-roll-land-value-btn"
            type="button"
            className="btn btn-xs"
            onClick={handleRollSelected}
          >
            Roll Land Value ({selectedCoords.length})
          </button>
          <button
            id="bulk-clear-lv-override-btn"
            type="button"
            className="btn btn-xs"
            onClick={() =>
              patchLandValue((lv) => ({ ...lv, landValueOverride: null }))
            }
          >
            Clear Overrides
          </button>
        </div>

        <div className="field-block">
          <span className="field-label">Bulk Ore / Quarry Mode</span>
          <div className="button-row" role="group" aria-label="Bulk Ore / Quarry Mode">
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => patchLandValue((lv) => ({ ...lv, oreMode: 'bta_mines' }))}
            >
              BtA Mines (LV unchanged)
            </button>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => patchLandValue((lv) => ({ ...lv, oreMode: 'jj_lv_bonus' }))}
            >
              JJ Ore LV Bonus
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!singleBreakdown) return null;

  return (
    <section id="hex-land-value-section" className="drawer-section">
      <div className="field-label-row">
        <h3 className="section-heading">Local land value (RULES.md §3.2)</h3>
        <span
          id="hex-effective-lv-badge"
          className={`domain-pill ${
            singleBreakdown.isOverridden
              ? 'domain-pill--mixed'
              : singleBreakdown.effectiveLV > 0
                ? 'domain-pill--enabled'
                : 'domain-pill--disabled'
          }`}
        >
          LV {formatGp(singleBreakdown.effectiveLV)} gp/fam
        </span>
      </div>

      <div className="lv-summary-box">
        <div className="revenue-summary-row">
          <span>Terrain × River dice</span>
          <strong id="hex-lv-dice-label" className="mono-value">
            {singleBreakdown.diceFormula}
            {singleBreakdown.isRiverOverride ? ' (River)' : ''}
          </strong>
        </div>
        <div className="revenue-summary-row">
          <span>Base value</span>
          <strong id="hex-lv-base-value" className="mono-value">
            {singleBreakdown.baseValue} gp{' '}
            <span className="muted-inline">
              ({singleBreakdown.isRolled ? 'Rolled' : 'Est. avg'}
              {singleBreakdown.isInherited ? ' · Inherited' : ''})
            </span>
          </strong>
        </div>
        {singleBreakdown.wastelandCount > 0 && (
          <div className="revenue-summary-row">
            <span>Wasteland features ({singleBreakdown.wastelandCount}×, JJ p. 66)</span>
            <strong id="hex-lv-wasteland-penalty" className="mono-value">
              {singleBreakdown.wastelandPenalty} gp (min 3)
            </strong>
          </div>
        )}
        {singleBreakdown.oreFeatureCount > 0 && (
          <div className="revenue-summary-row">
            <span>
              Ore features ({singleBreakdown.oreFeatureCount}×,{' '}
              {singleBreakdown.oreMode === 'bta_mines' ? 'BtA mines' : 'JJ p. 63'})
            </span>
            <strong id="hex-lv-ore-bonus" className="mono-value">
              {singleBreakdown.oreBonus > 0
                ? `+${singleBreakdown.oreBonus} gp (${singleBreakdown.oreGrade === 'precious' ? 'gold/gems' : 'standard'})`
                : '0 gp (Stage 9 mines)'}
            </strong>
          </div>
        )}
        {singleBreakdown.improvementBonusRequested > 0 && (
          <div className="revenue-summary-row">
            <span>Land improvement (BtA p. 183)</span>
            <strong className="mono-value">
              +{singleBreakdown.improvementBonusApplied} gp
              {singleBreakdown.improvementBonusApplied <
                singleBreakdown.improvementBonusRequested && ' (cap 9)'}
            </strong>
          </div>
        )}
        <div className="revenue-formula" id="hex-lv-formula-readout">
          {singleBreakdown.formulaSummary} · {singleBreakdown.sourceRef}
        </div>
      </div>

      {singleBreakdown.isInherited && (
        <p className="field-hint">
          Inherited from parent hex — rolling or changing settings creates a local{' '}
          {activeResolution}-mi override.
        </p>
      )}

      <div className="button-row">
        <button
          id="roll-hex-land-value-btn"
          type="button"
          className="btn btn-xs btn-primary"
          disabled={singleBreakdown.dice === null}
          onClick={handleRollSelected}
        >
          {singleBreakdown.isRolled && !singleBreakdown.isInherited
            ? 'Re-roll Land Value'
            : 'Roll Land Value'}
        </button>
        {singleBreakdown.isRolled && !singleBreakdown.isInherited && (
          <button
            id="clear-hex-lv-roll-btn"
            type="button"
            className="btn btn-xs"
            onClick={() =>
              patchLandValue((lv) => ({ ...lv, baseRoll: null, rolledFormula: null }))
            }
          >
            Reset Roll
          </button>
        )}
      </div>

      <div className="two-col-inputs">
        <div className="field-block">
          <label htmlFor="hex-ore-mode-select">Ore / Quarry Mode</label>
          <select
            id="hex-ore-mode-select"
            className="select-input select-input--compact"
            value={singleBreakdown.oreMode}
            onChange={(e) => {
              const mode = e.target.value as HexOreMode;
              patchLandValue((lv) => ({ ...lv, oreMode: mode }));
            }}
          >
            <option value="bta_mines">BtA Active (Explicit Mines)</option>
            <option value="jj_lv_bonus">BtA Inactive (JJ LV Bonus)</option>
          </select>
        </div>

        <div className="field-block">
          <label htmlFor="hex-lv-improvement-select">Improvement (+25k gp ea)</label>
          <select
            id="hex-lv-improvement-select"
            className="select-input select-input--compact"
            value={singleBreakdown.improvementBonusRequested}
            onChange={(e) => {
              const bonus = Math.min(3, Math.max(0, Number.parseInt(e.target.value, 10) || 0));
              patchLandValue((lv) => ({ ...lv, improvementBonus: bonus }));
            }}
          >
            <option value={0}>+0 gp (None)</option>
            <option value={1}>+1 gp (25,000 gp)</option>
            <option value={2}>+2 gp (50,000 gp)</option>
            <option value={3}>+3 gp (75,000 gp, max LV 9)</option>
          </select>
        </div>
      </div>

      {singleBreakdown.oreMode === 'jj_lv_bonus' && (
        <div className="field-block">
          <label htmlFor="hex-ore-grade-select">JJ p. 63 Ore Deposit Grade</label>
          <select
            id="hex-ore-grade-select"
            className="select-input select-input--compact"
            value={
              singleBreakdown.isInherited
                ? (singleBreakdown.jjOreGradeSetting ?? 'auto')
                : (currentLvData.jjOreGrade ?? 'auto')
            }
            onChange={(e) => {
              const v = e.target.value;
              patchLandValue((lv) => ({
                ...lv,
                jjOreGrade: v === 'auto' ? null : (v as JjOreGrade),
              }));
            }}
          >
            <option value="auto">Auto from feature name/notes</option>
            <option value="standard">Stone / Iron / Copper / Silver-Lead (+1, min 5)</option>
            <option value="precious">Gemstones / Gold (+2, min 7)</option>
          </select>
        </div>
      )}

      <div className="field-block">
        <div className="field-label-row">
          <label htmlFor="hex-lv-override-input">GM Land Value Override (gp/fam)</label>
          {singleBreakdown.isOverridden && !singleBreakdown.isInherited && (
            <button
              id="clear-hex-lv-override-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => patchLandValue((lv) => ({ ...lv, landValueOverride: null }))}
            >
              Clear
            </button>
          )}
        </div>
        <DraftNumberInput
          id="hex-lv-override-input"
          commitOnValidLive={false}
          min={0}
          step={0.5}
          allowEmpty
          placeholder={
            singleBreakdown.isInherited && singleBreakdown.isOverridden
              ? `Inherited override (${singleBreakdown.effectiveLV} gp)`
              : `Computed (${singleBreakdown.computedLV} gp)`
          }
          className="num-input"
          value={
            !singleBreakdown.isInherited && currentLvData.landValueOverride !== null
              ? currentLvData.landValueOverride
              : null
          }
          onCommit={(val) =>
            patchLandValue((lv) => ({
              ...lv,
              landValueOverride: Math.max(0, val),
            }))
          }
          onCommitEmpty={() => {
            if (directSingleHex?.landValue?.landValueOverride == null) return;
            patchLandValue((lv) => ({ ...lv, landValueOverride: null }));
          }}
        />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. Domain Monthly Fiscal Ledger & Settings Section (DomainsPanel)
// ---------------------------------------------------------------------------

export interface DomainFiscalLedgerSectionProps {
  domain: DomainRecord;
  ledger: DomainFiscalLedger | null;
  onUpdateFiscal: (nextFiscal: DomainFiscalSettings) => void;
}

export function DomainFiscalLedgerSection({
  domain,
  ledger,
  onUpdateFiscal,
}: DomainFiscalLedgerSectionProps) {
  const [expandedState, setExpandedState] = useState<{
    domainId: string;
    settings: boolean;
    monopolies: boolean;
    settlements: boolean;
    mines: boolean;
  }>({
    domainId: domain.id,
    settings: false,
    monopolies: false,
    settlements: false,
    mines: false,
  });
  const settingsExpanded = expandedState.domainId === domain.id && expandedState.settings;
  const monopoliesExpanded = expandedState.domainId === domain.id && expandedState.monopolies;
  const settlementsExpanded = expandedState.domainId === domain.id && expandedState.settlements;
  const minesExpanded = expandedState.domainId === domain.id && expandedState.mines;
  const toggleLedgerSection = (key: 'settings' | 'monopolies' | 'settlements' | 'mines') => {
    setExpandedState((prev) => {
      const base =
        prev.domainId === domain.id
          ? prev
          : {
              domainId: domain.id,
              settings: false,
              monopolies: false,
              settlements: false,
              mines: false,
            };
      return { ...base, [key]: !base[key] };
    });
  };

  const fiscal: DomainFiscalSettings = domain.fiscal ?? DEFAULT_DOMAIN_FISCAL_SETTINGS;
  const domainMonopolies: readonly DomainMonopolyRecord[] = fiscal.monopolies ?? [];

  const patchFiscal = (partial: Partial<DomainFiscalSettings>) => {
    const merged: DomainFiscalSettings = {
      ...createDefaultDomainFiscalSettings(),
      ...fiscal,
      ...partial,
    };
    if (!merged.monopolies || merged.monopolies.length === 0) {
      delete merged.monopolies;
    }
    onUpdateFiscal(merged);
  };

  const addMonopoly = (tier: DomainMonopolyTier) => {
    const existingIds = new Set(domainMonopolies.map((m) => m.id));
    let idx = domainMonopolies.length + 1;
    let id = `monop-${Date.now()}-${idx}`;
    while (existingIds.has(id)) {
      idx++;
      id = `monop-${Date.now()}-${idx}`;
    }
    const created = createDefaultDomainMonopolyRecord({
      id,
      tier,
      scope: 'personal_domain',
      includeFreeCities: false,
    });
    patchFiscal({ monopolies: [...domainMonopolies, created] });
  };

  const updateMonopoly = (monopolyId: string, patch: Partial<DomainMonopolyRecord>) => {
    patchFiscal({
      monopolies: domainMonopolies.map((m) => (m.id === monopolyId ? { ...m, ...patch } : m)),
    });
  };

  const removeMonopoly = (monopolyId: string) => {
    const next = domainMonopolies.filter((m) => m.id !== monopolyId);
    patchFiscal({ monopolies: next.length > 0 ? next : undefined });
  };

  const parseNonNeg = (raw: string): number => {
    if (raw.trim() === '') return 0;
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  };

  if (!ledger) return null;

  const monopolyContributionById = new Map(
    ledger.domainMonopolyContributions.map((item) => [item.monopolyId, item]),
  );

  return (
    <section id="domain-fiscal-ledger-section" className="control-section">
      <div className="section-title-row">
        <h3 className="section-heading">{domain.name} · Monthly ledger (gp)</h3>
        <div className="button-row">
          <button
            id="toggle-domain-monopolies-btn"
            type="button"
            className={`btn btn-xs${monopoliesExpanded ? ' btn-toggled' : ''}`}
            aria-expanded={monopoliesExpanded}
            onClick={() => toggleLedgerSection('monopolies')}
          >
            {monopoliesExpanded
              ? 'Hide Monopolies'
              : domainMonopolies.length > 0
                ? `Monopolies (${domainMonopolies.length})`
                : 'Monopolies'}
          </button>
          <button
            id="toggle-domain-fiscal-settings-btn"
            type="button"
            className={`btn btn-xs${settingsExpanded ? ' btn-toggled' : ''}`}
            aria-expanded={settingsExpanded}
            onClick={() => toggleLedgerSection('settings')}
          >
            {settingsExpanded ? 'Hide Rates' : 'Rates & Tribute'}
          </button>
        </div>
      </div>

      <p className="field-hint">
        This ledger includes tribute received and paid. Vassal treasuries are separate.
      </p>

      {/* Domain-Level Monopolies Editor */}
      {monopoliesExpanded && (
        <div id="domain-monopolies-box" className="demo-subbox fiscal-settings-box">
          <p className="field-hint">
            Generic monopoly presets: Common <code>0.17</code>, Generic <code>0.31</code>,
            Precious <code>0.64</code> gp/urban fam/mo (or Custom). Additive with any
            per-settlement monopoly overrides.
          </p>

          <div className="button-row">
            <button
              id="add-monopoly-common-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => addMonopoly('common')}
            >
              + Common (0.17)
            </button>
            <button
              id="add-monopoly-generic-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => addMonopoly('generic')}
            >
              + Generic (0.31)
            </button>
            <button
              id="add-monopoly-precious-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => addMonopoly('precious')}
            >
              + Precious (0.64)
            </button>
            <button
              id="add-monopoly-custom-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => addMonopoly('custom')}
            >
              + Custom
            </button>
          </div>

          {domainMonopolies.length === 0 ? (
            <p className="field-hint">No domain monopoly charters configured yet.</p>
          ) : (
            domainMonopolies.map((monop) => {
              const contrib = monopolyContributionById.get(monop.id);
              return (
                <div
                  key={monop.id}
                  className="monopoly-charter-card"
                  data-monopoly-id={monop.id}
                >
                  <div className="monopoly-charter-header">
                    <input
                      id={`monop-name-${monop.id}`}
                      type="text"
                      className="text-input"
                      aria-label="Monopoly merchandise name"
                      placeholder="Merchandise (e.g. Salt, Gems)"
                      value={monop.name}
                      onChange={(e) => updateMonopoly(monop.id, { name: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn btn-xs btn-danger"
                      onClick={() => removeMonopoly(monop.id)}
                    >
                      Remove
                    </button>
                  </div>

                  <div className="two-col-inputs">
                    <div className="field-block">
                      <label htmlFor={`monop-tier-${monop.id}`}>Category</label>
                      <select
                        id={`monop-tier-${monop.id}`}
                        className="select-input"
                        value={monop.tier}
                        onChange={(e) => {
                          const nextTier = e.target.value as DomainMonopolyTier;
                          updateMonopoly(
                            monop.id,
                            nextTier === 'custom'
                              ? { tier: 'custom' }
                              : {
                                  tier: nextTier,
                                  ratePerFamilyGp: DOMAIN_MONOPOLY_TIER_BY_ID[nextTier].defaultRateGp,
                                },
                          );
                        }}
                      >
                        {DOMAIN_MONOPOLY_TIER_CATALOG.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.id === 'custom'
                              ? item.label
                              : `${item.shortLabel} (${item.defaultRateGp.toFixed(2)})`}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field-block">
                      <label htmlFor={`monop-rate-${monop.id}`}>Rate (gp/fam/mo)</label>
                      <DraftNumberInput
                        id={`monop-rate-${monop.id}`}
                        min={0}
                        step={0.01}
                        className="num-input"
                        value={monop.ratePerFamilyGp}
                        onCommit={(nextRate) => {
                          const presetRate = DOMAIN_MONOPOLY_TIER_BY_ID[monop.tier].defaultRateGp;
                          const matchesPreset =
                            monop.tier !== 'custom' && Math.abs(nextRate - presetRate) < 1e-9;
                          updateMonopoly(monop.id, {
                            ratePerFamilyGp: nextRate,
                            tier: matchesPreset ? monop.tier : 'custom',
                          });
                        }}
                      />
                    </div>
                  </div>

                  <div className="field-block">
                    <label htmlFor={`monop-scope-${monop.id}`}>Scope</label>
                    <select
                      id={`monop-scope-${monop.id}`}
                      className="select-input"
                      value={monop.scope}
                      onChange={(e) =>
                        updateMonopoly(monop.id, {
                          scope: e.target.value as DomainMonopolyScope,
                        })
                      }
                    >
                      <option value="personal_domain">Personal Domain (direct urban pops)</option>
                      <option value="whole_realm">Whole Realm (direct + vassal urban pops)</option>
                    </select>
                  </div>

                  <label className="checkbox-row" htmlFor={`monop-freecity-${monop.id}`}>
                    <input
                      id={`monop-freecity-${monop.id}`}
                      type="checkbox"
                      checked={monop.includeFreeCities}
                      onChange={(e) =>
                        updateMonopoly(monop.id, { includeFreeCities: e.target.checked })
                      }
                    />
                    <span>Include Free Cities in monopoly base</span>
                  </label>

                  <div className="field-block">
                    <label htmlFor={`monop-notes-${monop.id}`}>Notes</label>
                    <input
                      id={`monop-notes-${monop.id}`}
                      type="text"
                      className="text-input"
                      placeholder="Charter grantor or notes (optional)"
                      value={monop.notes}
                      onChange={(e) => updateMonopoly(monop.id, { notes: e.target.value })}
                    />
                  </div>

                  {contrib && (
                    <div className="revenue-formula" data-monopoly-formula={monop.id}>
                      {contrib.formulaSummary}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Configurable Domain Fiscal Settings */}
      {settingsExpanded && (
        <div id="domain-fiscal-settings-box" className="demo-subbox fiscal-settings-box">
          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="fiscal-rural-tax">Rural tax (gp/fam)</label>
              <input
                id="fiscal-rural-tax"
                type="number"
                min={0}
                step={0.5}
                className="num-input"
                value={fiscal.ruralTaxRateGp}
                onChange={(e) =>
                  patchFiscal({ ruralTaxRateGp: parseNonNeg(e.target.value) })
                }
              />
            </div>
            <div className="field-block">
              <label htmlFor="fiscal-urban-tax">Default urban tax</label>
              <input
                id="fiscal-urban-tax"
                type="number"
                min={0}
                step={0.5}
                className="num-input"
                value={fiscal.defaultUrbanTaxRateGp}
                onChange={(e) =>
                  patchFiscal({ defaultUrbanTaxRateGp: parseNonNeg(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="fiscal-garrison-rate">
                Garrison (gp/fam)
                {(ledger.autoMilitiaGarrisonCreditGp ?? 0) > 0
                  ? ` +${ledger.autoMilitiaGarrisonCreditGp} militia`
                  : ''}
              </label>
              <input
                id="fiscal-garrison-rate"
                type="number"
                min={0}
                step={0.5}
                className="num-input"
                value={fiscal.garrisonRateGp}
                onChange={(e) =>
                  patchFiscal({ garrisonRateGp: parseNonNeg(e.target.value) })
                }
              />
              {(ledger.autoMilitiaGarrisonCreditGp ?? 0) > 0 && (() => {
                const rawCash = getRecommendedCashGarrisonGp(
                  getEffectiveDomainClassification(domain),
                  domain,
                );
                return fiscal.garrisonRateGp !== rawCash ? (
                  <button
                    id="apply-raw-militia-garrison-btn"
                    type="button"
                    className="btn btn-xs"
                    style={{ marginTop: 4 }}
                    onClick={() => patchFiscal({ garrisonRateGp: rawCash })}
                  >
                    Set RAW cash ({rawCash} gp/fam)
                  </button>
                ) : null;
              })()}
            </div>
            <div className="field-block">
              <label htmlFor="fiscal-liturgy-rate">Liturgies (gp/fam)</label>
              <input
                id="fiscal-liturgy-rate"
                type="number"
                min={0}
                step={0.5}
                className="num-input"
                value={fiscal.liturgyRateGp}
                onChange={(e) =>
                  patchFiscal({ liturgyRateGp: parseNonNeg(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="fiscal-tithe-rate">Tithe (gp/fam)</label>
              <input
                id="fiscal-tithe-rate"
                type="number"
                min={0}
                step={0.5}
                className="num-input"
                value={fiscal.titheRateGp}
                onChange={(e) =>
                  patchFiscal({ titheRateGp: parseNonNeg(e.target.value) })
                }
              />
            </div>
            <div className="field-block">
              <label htmlFor="fiscal-upkeep-rate">Upkeep (gp/fam)</label>
              <input
                id="fiscal-upkeep-rate"
                type="number"
                min={0}
                step={0.5}
                className="num-input"
                value={fiscal.upkeepRateGp}
                onChange={(e) =>
                  patchFiscal({ upkeepRateGp: parseNonNeg(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="field-block">
            <label htmlFor="fiscal-stronghold-value">
              Additional / Rural Stronghold Value (gp) · +{STRONGHOLD_MAINTENANCE_RATE_MONTHLY * 100}%/mo upkeep (settlement strongholds roll up automatically)
            </label>
            <input
              id="fiscal-stronghold-value"
              type="number"
              min={0}
              step={5000}
              className="num-input"
              value={fiscal.strongholdValueGp}
              onChange={(e) =>
                patchFiscal({ strongholdValueGp: parseNonNeg(e.target.value) })
              }
            />
          </div>

          <label className="checkbox-row" htmlFor="fiscal-assume-min-stronghold-checkbox">
            <input
              id="fiscal-assume-min-stronghold-checkbox"
              type="checkbox"
              checked={fiscal.assumeMinimumStrongholdBuilt === true}
              onChange={(e) =>
                patchFiscal({
                  assumeMinimumStrongholdBuilt: e.target.checked ? true : undefined,
                })
              }
            />
            <span>
              Assume minimum stronghold built (clears RR p. 348 morale penalty &amp; shortfall; no extra 0.5%/mo upkeep)
            </span>
          </label>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="fiscal-tribute-in">External Tribute Received (gp)</label>
              <input
                id="fiscal-tribute-in"
                type="number"
                min={0}
                step={50}
                className="num-input"
                title="Additive off-map or non-vassal tribute received (subsidies, foreign treaties). In-realm vassal tribute is edited in Allegiance / Realm Totals."
                value={fiscal.manualTributeReceivedGp}
                onChange={(e) =>
                  patchFiscal({ manualTributeReceivedGp: parseNonNeg(e.target.value) })
                }
              />
            </div>
            <div className="field-block">
              <label htmlFor="fiscal-tribute-out">External Tribute Paid (gp)</label>
              <input
                id="fiscal-tribute-out"
                type="number"
                min={0}
                step={50}
                className="num-input"
                title="Additive off-map or non-vassal tribute paid (Danegeld, foreign overlord). In-realm liege tribute override is edited in Allegiance."
                value={fiscal.manualTributePaidGp}
                onChange={(e) =>
                  patchFiscal({ manualTributePaidGp: parseNonNeg(e.target.value) })
                }
              />
            </div>
          </div>

          <div className="field-block">
            <label htmlFor="fiscal-mining-rev">Manual Mining Revenue (gp/mo · Stage 9 hook)</label>
            <input
              id="fiscal-mining-rev"
              type="number"
              min={0}
              step={100}
              className="num-input"
              value={fiscal.manualMiningRevenueGp}
              onChange={(e) =>
                patchFiscal({ manualMiningRevenueGp: parseNonNeg(e.target.value) })
              }
            />
          </div>
        </div>
      )}

      {/* Family Basis Strip */}
      <div className="ledger-basis-strip">
        <span>
          Serf-eq: <strong>{formatNum(ledger.serfEquivalent)}</strong>
        </span>
        <span>
          Free-eq: <strong>{formatNum(ledger.freeholderEquivalent)}</strong>
        </span>
        <span>
          Urban: <strong>{formatNum(ledger.urbanFamilies)}</strong>
        </span>
        {ledger.minerFamilies > 0 && (
          <span>
            Miners: <strong>{formatNum(ledger.minerFamilies)}</strong>
          </span>
        )}
        <span>
          Avg LV:{' '}
          <strong>
            {ledger.weightedAverageLV !== null ? ledger.weightedAverageLV.toFixed(2) : '—'}
          </strong>
        </span>
      </div>

      {/* Revenue Table */}
      <div className="ledger-block">
        <h4 className="ledger-subheading">Secular Revenue</h4>
        <dl className="summary-dl ledger-dl">
          <div className="summary-dl-row">
            <dt>
              Land Revenue
              {(() => {
                const subParts: string[] = [];
                if ((ledger.piltgarinFamilies ?? 0) > 0 || ledger.manualMiningRevenueGp > 0) {
                  subParts.push(`${formatGp(ledger.ruralLandRevenueGp)} rural`);
                }
                if ((ledger.piltgarinFamilies ?? 0) > 0) {
                  subParts.push(`${formatGp(ledger.piltgarinLandRevenueGp ?? 0)} piltgarin`);
                }
                if (ledger.manualMiningRevenueGp > 0) {
                  subParts.push(`${formatGp(ledger.manualMiningRevenueGp)} manual mining`);
                }
                return subParts.length > 0 ? ` (${subParts.join(' + ')})` : '';
              })()}
              {(ledger.transitionalHalfLandRevDiscountGp ?? 0) > 0
                ? ` (−${formatGp(ledger.transitionalHalfLandRevDiscountGp ?? 0)} gp transitional half-LV >125/hex)`
                : ''}
            </dt>
            <dd id="ledger-land-revenue" className="mono-value">
              {formatGp(ledger.landRevenueGp)} gp
            </dd>
          </div>
          {(ledger.miningRevenueGp > 0 || ledger.mineContributions.length > 0) && (
            <div className="summary-dl-row">
              <dt>
                Mines &amp; Bergrecht
                {ledger.miningRegalianRevenueGp > 0 || ledger.miningErbkuxRevenueGp > 0
                  ? ` (Regal ${formatGp(ledger.miningRegalianRevenueGp)} · Erbkux ${formatGp(ledger.miningErbkuxRevenueGp)})`
                  : ''}
              </dt>
              <dd id="ledger-mining-revenue" className="mono-value">
                {formatGp(ledger.miningRevenueGp)} gp
              </dd>
            </div>
          )}
          <div className="summary-dl-row">
            <dt>
              Service Revenue (4×{' '}
              {formatNum(
                ledger.serfEquivalent +
                  (ledger.piltgarinFamilies ?? 0) +
                  ledger.fiscalUrbanFamilies,
              )}
              )
            </dt>
            <dd id="ledger-service-revenue" className="mono-value">
              {formatGp(ledger.serviceRevenueGp)} gp
            </dd>
          </div>
          <div className="summary-dl-row">
            <dt>
              Taxes ({formatGp(ledger.ruralTaxRevenueGp)} rural + {formatGp(ledger.urbanTaxRevenueGp)}{' '}
              urban)
            </dt>
            <dd id="ledger-tax-revenue" className="mono-value">
              {formatGp(ledger.taxRevenueGp)} gp
            </dd>
          </div>
          <div className="summary-dl-row">
            <dt>
              Trade Revenue
              {ledger.includedSettlements.some((s) => s.transitionalTradeCapped)
                ? ' (capped ≤1 gp/fam, RR p. 354)'
                : ''}
            </dt>
            <dd id="ledger-trade-revenue" className="mono-value">
              {formatGp(ledger.tradeRevenueGp)} gp
            </dd>
          </div>
          <div className="summary-dl-row">
            <dt>
              Monopolies
              {ledger.domainMonopolyContributions.length > 0 &&
              ledger.settlementMonopolyRevenueGp > 0
                ? ` (${ledger.domainMonopolyContributions.length} charter${ledger.domainMonopolyContributions.length === 1 ? '' : 's'} ${formatGp(ledger.domainMonopolyRevenueGp)} + local ${formatGp(ledger.settlementMonopolyRevenueGp)})`
                : ledger.domainMonopolyContributions.length > 0
                  ? ` (${ledger.domainMonopolyContributions.length} charter${ledger.domainMonopolyContributions.length === 1 ? '' : 's'})`
                  : ledger.settlementMonopolyRevenueGp > 0
                    ? ' (local settlements)'
                    : ''}
            </dt>
            <dd id="ledger-monopoly-revenue" className="mono-value">
              {formatGp(ledger.monopolyRevenueGp)} gp
            </dd>
          </div>
          {ledger.tributeReceivedGp > 0 && (
            <div className="summary-dl-row">
              <dt>
                Tribute Received
                {ledger.autoTributeReceivedGp > 0 && ledger.manualTributeReceivedGp > 0
                  ? ` (${formatGp(ledger.autoTributeReceivedGp)} vassals + ${formatGp(ledger.manualTributeReceivedGp)} external)`
                  : ledger.autoTributeReceivedGp > 0
                    ? ledger.tributeEfficiencyRate < 1
                      ? ` (vassals · ${Math.round(ledger.tributeEfficiencyRate * 100)}% eff)`
                      : ' (vassals)'
                    : ' (external)'}
              </dt>
              <dd id="ledger-tribute-in" className="mono-value">
                {formatGp(ledger.tributeReceivedGp)} gp
              </dd>
            </div>
          )}
          <div className="summary-dl-row ledger-total-row">
            <dt>Total Revenue</dt>
            <dd id="ledger-total-revenue" className="mono-value">
              <strong>{formatGp(ledger.totalRevenueGp)} gp</strong>
            </dd>
          </div>
        </dl>
      </div>

      {/* Expenses Table */}
      <div className="ledger-block">
        <h4 className="ledger-subheading">Secular Expenses</h4>
        <dl className="summary-dl ledger-dl">
          <div className="summary-dl-row">
            <dt>
              Garrison ({ledger.fiscal.garrisonRateGp}×{' '}
              {formatNum(ledger.garrisonBaseFamilies)} fam{mineCharge(ledger.miningGarrisonExpenseGp)}
              {(ledger.autoMilitiaGarrisonCreditGp ?? 0) > 0
                ? ` · +${ledger.autoMilitiaGarrisonCreditGp} gp/fam auto militia`
                : ''}
              )
            </dt>
            <dd id="ledger-garrison-expense" className="mono-value">
              {formatGp(ledger.garrisonExpenseGp)} gp
            </dd>
          </div>
          <div className="summary-dl-row">
            <dt>
              Liturgies ({ledger.fiscal.liturgyRateGp}×{' '}
              {formatNum(ledger.liturgyBaseFamilies)}{mineCharge(ledger.miningLiturgyExpenseGp)})
            </dt>
            <dd id="ledger-liturgy-expense" className="mono-value">
              {formatGp(ledger.liturgyExpenseGp)} gp
            </dd>
          </div>
          <div className="summary-dl-row">
            <dt>
              Tithe ({ledger.fiscal.titheRateGp}×{' '}
              {formatNum(ledger.titheBaseFamilies)}{mineCharge(ledger.miningTitheExpenseGp)})
            </dt>
            <dd id="ledger-tithe-expense" className="mono-value">
              {formatGp(ledger.titheExpenseGp)} gp
            </dd>
          </div>
          <div className="summary-dl-row">
            <dt>
              Upkeep &amp; Maint.
              {ledger.strongholdMaintenanceGp > 0
                ? ` (+${formatGp(ledger.strongholdMaintenanceGp)} stronghold 0.5%)`
                : ''}
            </dt>
            <dd id="ledger-upkeep-expense" className="mono-value">
              {formatGp(ledger.upkeepExpenseGp)} gp
            </dd>
          </div>
          {(ledger.tributePaidGp > 0 || ledger.hasLiege) && (
            <div
              className="summary-dl-row"
              title={
                ledger.tributeNotes
                  ? `${ledger.tributePaidFormula} · Notes: ${ledger.tributeNotes}`
                  : ledger.tributePaidFormula
              }
            >
              <dt>
                Tribute Paid
                {(() => {
                  const feudalTag =
                    ledger.tributeMode === 'exempt'
                      ? 'exempt'
                      : ledger.tributeMode === 'custom_gp'
                        ? 'negotiated'
                        : 'feudal liege';
                  const renegSuffix = ledger.tributeNeedsRenegotiation ? ' · renegotiate' : '';
                  if (ledger.hasLiege && ledger.manualTributePaidGp > 0) {
                    return ` (${formatGp(ledger.autoTributePaidGp)} ${feudalTag} + ${formatGp(ledger.manualTributePaidGp)} external${renegSuffix})`;
                  }
                  if (ledger.hasLiege) {
                    return ` (${feudalTag}${renegSuffix})`;
                  }
                  return ' (external)';
                })()}
              </dt>
              <dd id="ledger-tribute-out" className="mono-value">
                {formatGp(ledger.tributePaidGp)} gp
              </dd>
            </div>
          )}
          <div className="summary-dl-row ledger-total-row">
            <dt>Total Expenses</dt>
            <dd id="ledger-total-expenses" className="mono-value">
              <strong>{formatGp(ledger.totalExpensesGp)} gp</strong>
            </dd>
          </div>
          <div className="summary-dl-row">
            <dt>Expenses Excl. Garrison</dt>
            <dd id="ledger-expenses-ex-garrison" className="mono-value">
              {formatGp(ledger.totalExpensesExcludingGarrisonGp)} gp
            </dd>
          </div>
        </dl>
      </div>

      {/* Net Income & Income for XP Purposes */}
      <div className="revenue-summary-box ledger-net-box">
        <div className="revenue-summary-row">
          <span>Net Monthly Income</span>
          <strong
            id="ledger-net-income"
            className={`mono-value ${ledger.netMonthlyIncomeGp >= 0 ? 'revenue-net' : 'ledger-negative'}`}
          >
            {formatGp(ledger.netMonthlyIncomeGp)} gp/mo
          </strong>
        </div>
        <div className="revenue-summary-row">
          <span>Income for XP Purposes (JJ p. 406)</span>
          <strong id="ledger-xp-income" className="mono-value">
            {formatGp(ledger.incomeForXpPurposesGp)} gp/mo
          </strong>
        </div>
        <div className="revenue-formula" id="ledger-xp-formula">
          {ledger.incomeForXpFormulaSummary}
        </div>
      </div>

      {/* Stronghold Valuation & RR p. 338 Minimum Benchmark */}
      {(ledger.totalStrongholdValueGp > 0 || ledger.minimumStrongholdValueGp > 0) && (
        <div id="ledger-stronghold-box" className="lv-summary-box stronghold-benchmark-box">
          <div className="revenue-summary-row">
            <strong>Stronghold Value (RR p. 338)</strong>
            <span
              className={`domain-pill ${
                ledger.minimumStrongholdValueGp <= 0
                  ? ''
                  : ledger.strongholdBenchmarkDeltaGp >= 0
                    ? 'domain-pill--enabled'
                    : 'domain-pill--mixed'
              }`}
            >
              {ledger.assumeMinimumStrongholdBuilt &&
              ledger.totalStrongholdValueGp < ledger.minimumStrongholdValueGp
                ? `${ledger.totalStrongholdValueGp.toLocaleString()} gp · Assumed min built`
                : `${ledger.totalStrongholdValueGp.toLocaleString()} gp${
                    ledger.minimumStrongholdValueGp > 0
                      ? ledger.strongholdBenchmarkDeltaGp >= 0
                        ? ' · Meets min'
                        : ` · −${Math.abs(ledger.strongholdBenchmarkDeltaGp).toLocaleString()} gp`
                      : ''
                  }`}
            </span>
          </div>
          <div className="field-hint">
            Settlements {ledger.settlementStrongholdValueGp.toLocaleString()} gp + Rural/Extra{' '}
            {ledger.domainExtraStrongholdValueGp.toLocaleString()} gp · Min benchmark:{' '}
            <strong>{ledger.minimumStrongholdValueGp.toLocaleString()} gp</strong> (
            {ledger.effectiveSixMileHexes.toFixed(2)} × 6-mi hex)
          </div>
          <label className="checkbox-row" htmlFor="ledger-assume-min-stronghold-checkbox">
            <input
              id="ledger-assume-min-stronghold-checkbox"
              type="checkbox"
              checked={fiscal.assumeMinimumStrongholdBuilt === true}
              onChange={(e) =>
                patchFiscal({
                  assumeMinimumStrongholdBuilt: e.target.checked ? true : undefined,
                })
              }
            />
            <span>Assume min stronghold built (no penalty, no extra 0.5%/mo upkeep)</span>
          </label>
        </div>
      )}

      {/* Domain-Level Monopolies Breakdown */}
      {ledger.domainMonopolyContributions.length > 0 && (
        <div id="ledger-domain-monopolies-block" className="ledger-block">
          <div className="field-label-row">
            <h4 className="ledger-subheading">
              Domain Monopolies ({ledger.domainMonopolyContributions.length})
            </h4>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => toggleLedgerSection('monopolies')}
            >
              {monopoliesExpanded ? 'Hide Editor' : 'Edit'}
            </button>
          </div>
          <div className="ledger-settlement-list">
            {ledger.domainMonopolyContributions.map((m) => (
              <div
                key={m.monopolyId}
                className="ledger-settlement-row"
                title={m.formulaSummary}
              >
                <span>
                  <strong>{m.name}</strong> (
                  {m.ratePerFamilyGp.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 4,
                  })}{' '}
                  gp × {m.totalUrbanFamilies.toLocaleString()} fam ·{' '}
                  {m.scope === 'whole_realm' ? 'Realm' : 'Domain'}
                  {m.includeFreeCities ? ' + Free Cities' : ''})
                </span>
                <span className="mono-value">+{formatGp(m.monthlyRevenueGp)} gp</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Included Settlements & Excluded Free Cities Breakdown */}
      {(ledger.includedSettlements.length > 0 || ledger.excludedFreeCities.length > 0) && (
        <div className="ledger-block">
          <div className="field-label-row">
            <h4 className="ledger-subheading">
              Urban Settlements ({ledger.includedSettlements.length} included
              {ledger.excludedFreeCities.length > 0
                ? ` · ${ledger.excludedFreeCities.length} free city excl.`
                : ''}
              )
            </h4>
            <button
              type="button"
              className="btn btn-xs"
              aria-expanded={settlementsExpanded}
              onClick={() => toggleLedgerSection('settlements')}
            >
              {settlementsExpanded ? 'Hide' : 'Details'}
            </button>
          </div>
          {settlementsExpanded && (
            <div className="ledger-settlement-list">
              {ledger.includedSettlements.map((s) => (
                <div key={s.settlementId} className="ledger-settlement-row">
                  <span>
                    <strong>{s.name}</strong> ({s.urbanFamilies.toLocaleString()} fam · Cl.{' '}
                    {s.effectiveMarketClass}
                    {s.strongholdValueGp > 0
                      ? ` · SH ${s.strongholdValueGp.toLocaleString()} gp`
                      : ''}
                    {s.selfPaidLiturgies ? ' · self-lit' : ''}
                    {s.monopolyRatePerFamilyGp > 0
                      ? ` · monop ${s.monopolyRatePerFamilyGp.toFixed(2)}`
                      : ''}
                    )
                  </span>
                  <span className="mono-value">
                    +{formatGp(s.netContributionGp)} gp
                  </span>
                </div>
              ))}
              {ledger.excludedFreeCities.map((s) => (
                <div
                  key={s.settlementId}
                  className="ledger-settlement-row ledger-settlement-row--excluded"
                >
                  <span>
                    <strong>{s.name}</strong> ({s.urbanFamilies.toLocaleString()} fam · Free City
                    {s.strongholdValueGp > 0
                      ? ` · SH ${s.strongholdValueGp.toLocaleString()} gp`
                      : ''}
                    )
                  </span>
                  <span className="mono-value">Excluded</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Stage 9 Mines & Quarries Breakdown */}
      {ledger.mineContributions.length > 0 && (
        <div className="ledger-block">
          <div className="field-label-row">
            <h4 className="ledger-subheading">
              Mines &amp; Quarries ({ledger.mineContributions.length})
            </h4>
            <button
              type="button"
              className="btn btn-xs"
              aria-expanded={minesExpanded}
              onClick={() => toggleLedgerSection('mines')}
            >
              {minesExpanded ? 'Hide' : 'Details'}
            </button>
          </div>
          {minesExpanded && (
            <div className="ledger-settlement-list">
              {ledger.mineContributions.map((m) => (
                <div key={`${m.mineId}-${m.role}`} className="ledger-settlement-row">
                  <span>
                    <strong>{m.name}</strong> ({m.depositShortLabel} ·{' '}
                    {m.laborRegime === 'dwarf_bta' ? 'Dwarf BtA' : `T${m.effectiveCharterTier}`} ·{' '}
                    {m.assignedFamilies} fam
                    {m.role === 'regalian_only'
                      ? ' · Crown Bergregal'
                      : m.role === 'surface_only'
                        ? ' · Surface Erbkux'
                        : ''}
                    )
                  </span>
                  <span className="mono-value">
                    {m.netCashToDomainGp >= 0 ? '+' : ''}
                    {formatGp(m.netCashToDomainGp)} gp
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Ecclesiastical Estates Side-Readout (strictly separate from secular treasury) */}
      <div
        id="ledger-church-side-readout"
        className="demo-subbox ledger-church-box"
        aria-label="Ecclesiastical estates side readout"
      >
        <div className="field-label-row">
          <span className="field-label">Ecclesiastical Estates (Separate Side-Readout)</span>
          <strong id="ledger-church-revenue" className="mono-value">
            {formatGp(ledger.ecclesiasticalEstates.estimatedLandlordRevenueGp)} gp/mo
          </strong>
        </div>
        <p className="field-hint">
          {formatNum(ledger.ecclesiasticalEstates.churchFamilies)} church fam (
          {formatNum(ledger.ecclesiasticalEstates.churchSerfEquivalent)} church serf-eq)
          {ledger.ecclesiasticalEstates.estimatedMiningErbkuxGp > 0
            ? ` · +${formatGp(ledger.ecclesiasticalEstates.estimatedMiningErbkuxGp)} gp Church Erbkux`
            : ''}{' '}
          · {ledger.ecclesiasticalEstates.formulaSummary}. Excluded from secular lord treasury.
        </p>
      </div>
    </section>
  );
}
