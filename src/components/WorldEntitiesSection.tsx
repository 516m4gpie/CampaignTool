import { useEffect, useMemo, useState } from 'react';
import {
  FEATURE_CATEGORY_BY_ID,
  FEATURE_CATEGORY_CATALOG,
  FEATURE_PRESET_BY_ID,
  MARKET_CLASSES,
  SETTLEMENT_TYPE_BY_ID,
  SETTLEMENT_TYPE_CATALOG,
  classifySettlementByFamilies,
  computeSettlementUrbanRevenue,
  formatFamilyRange,
  getEffectiveMarketClass,
  getEntityHexCoord,
  getFeatureDisplayColor,
  getFeaturePresetsForCategory,
  sanitizeSettlementTags,
  type CustomFeatureTemplate,
  type FeatureCategory,
  type GeoFeatureRecord,
  type MarketClass,
  type SettlementRecord,
  type SettlementTypeId,
} from '../campaign/worldEntities';
import {
  normalizeTags,
  parseTagInput,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import {
  formatHexCoord,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import type { Size } from '../map/viewport';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { DomainRecord, DomainTerritoryPiece } from '../politics/domains';
import {
  DEFAULT_DEMOGRAPHIC_RULES,
  isDefaultHumanRaceComposition,
  type DemographicRulesConfig,
} from '../simulation/demographicTypes';
import {
  planSettlementUrbanRedistribution,
  type DomainBigBrushUrbanMode,
  type SettlementUrbanRedistributionRequest,
} from '../simulation/domainBigBrush';
import { getSettlementFiscalRatesForDomain } from '../simulation/economy';
import { RaceMixEditor } from './DemographicControls';
import {
  BulkOutlandsFeatureGenerator,
  SingleHexFeatureGenerator,
} from './FeatureGeneratorControls';
import { STRONGHOLD_MAINTENANCE_RATE_MONTHLY } from '../simulation/economyTypes';
import type { MapInteractionMode } from './MapViewport';

// ---------------------------------------------------------------------------
// Per-Settlement "Customize" Fiscal Overrides (Stage 10 · RULES.md §3.6)
// ---------------------------------------------------------------------------

function hasSettlementFiscalCustomizations(settlement: SettlementRecord): boolean {
  return Boolean(
    settlement.isFreeCity ||
      (settlement.customUrbanTaxRateGp !== null && settlement.customUrbanTaxRateGp !== undefined) ||
      settlement.selfPaidLiturgies ||
      (settlement.monopolyRatePerFamilyGp ?? 0) > 0 ||
      (settlement.monopolyNotes && settlement.monopolyNotes.trim().length > 0),
  );
}

function SettlementCustomizeSection({
  settlement,
  onUpdate,
}: {
  settlement: SettlementRecord;
  onUpdate: (id: string, patch: Partial<SettlementRecord>) => void;
}) {
  const hasCustom = hasSettlementFiscalCustomizations(settlement);
  const [expanded, setExpanded] = useState(hasCustom);

  return (
    <div className="demo-subbox settlement-customize-box">
      <div className="field-label-row">
        <span className="field-label">
          Customize Fiscal Rules{hasCustom ? ' (Active)' : ''}
        </span>
        <button
          id={`stl-customize-toggle-${settlement.id}`}
          type="button"
          className={`btn btn-xs${expanded ? ' btn-toggled' : ''}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Hide Customize' : 'Customize…'}
        </button>
      </div>

      {expanded && (
        <div className="settlement-customize-body">
          <label className="toggle-row" htmlFor={`stl-freecity-${settlement.id}`}>
            <span>Free City (exclude from territorial lord ledger)</span>
            <input
              id={`stl-freecity-${settlement.id}`}
              type="checkbox"
              checked={Boolean(settlement.isFreeCity)}
              onChange={(e) => onUpdate(settlement.id, { isFreeCity: e.target.checked })}
            />
          </label>

          <label className="toggle-row" htmlFor={`stl-selflit-${settlement.id}`}>
            <span>Self-paid liturgies (excluded from lord liturgy expense)</span>
            <input
              id={`stl-selflit-${settlement.id}`}
              type="checkbox"
              checked={Boolean(settlement.selfPaidLiturgies)}
              onChange={(e) => onUpdate(settlement.id, { selfPaidLiturgies: e.target.checked })}
            />
          </label>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor={`stl-tax-${settlement.id}`}>Custom urban tax (gp/fam)</label>
              <input
                id={`stl-tax-${settlement.id}`}
                type="number"
                min={0}
                step={0.5}
                placeholder="Inherit domain"
                className="num-input"
                value={
                  settlement.customUrbanTaxRateGp !== null &&
                  settlement.customUrbanTaxRateGp !== undefined
                    ? settlement.customUrbanTaxRateGp
                    : ''
                }
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (raw === '') {
                    onUpdate(settlement.id, { customUrbanTaxRateGp: null });
                    return;
                  }
                  const parsed = Number.parseFloat(raw);
                  onUpdate(settlement.id, {
                    customUrbanTaxRateGp: Number.isFinite(parsed) ? Math.max(0, parsed) : null,
                  });
                }}
              />
            </div>

            <div className="field-block">
              <label htmlFor={`stl-monop-${settlement.id}`}>Monopolies (gp/fam/mo)</label>
              <input
                id={`stl-monop-${settlement.id}`}
                type="number"
                min={0}
                step={0.01}
                placeholder="0.00"
                className="num-input"
                value={settlement.monopolyRatePerFamilyGp ?? 0}
                onChange={(e) => {
                  const parsed = Number.parseFloat(e.target.value);
                  onUpdate(settlement.id, {
                    monopolyRatePerFamilyGp:
                      Number.isFinite(parsed) && parsed > 0 ? parsed : 0,
                  });
                }}
              />
            </div>
          </div>

          <div className="field-block">
            <label htmlFor={`stl-monop-notes-${settlement.id}`}>Monopoly / Charter Notes</label>
            <input
              id={`stl-monop-notes-${settlement.id}`}
              type="text"
              className="text-input"
              placeholder="e.g. Salt & brewing charter (0.64 + 0.17 gp/fam)"
              value={settlement.monopolyNotes ?? ''}
              onChange={(e) => onUpdate(settlement.id, { monopolyNotes: e.target.value })}
            />
          </div>

          {hasCustom && (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() =>
                onUpdate(settlement.id, {
                  isFreeCity: false,
                  customUrbanTaxRateGp: null,
                  selfPaidLiturgies: false,
                  monopolyRatePerFamilyGp: 0,
                  monopolyNotes: '',
                })
              }
            >
              Reset Custom Fiscal Overrides
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Single Settlement Editor Card
// ---------------------------------------------------------------------------

interface SettlementFixedDomainUrbanRedistributionBoxProps {
  domain: DomainRecord;
  settlement: SettlementRecord;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  allSettlements: readonly SettlementRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  onApply: (request: SettlementUrbanRedistributionRequest) => void;
}

function SettlementFixedDomainUrbanRedistributionBox({
  domain,
  settlement,
  domains,
  territories,
  allSettlements,
  baseConfig,
  calibration,
  onApply,
}: SettlementFixedDomainUrbanRedistributionBoxProps) {
  const [enabled, setEnabled] = useState(false);
  const [targetUrban, setTargetUrban] = useState<number>(settlement.urbanFamilies);
  const [mode, setMode] = useState<DomainBigBrushUrbanMode>('priority_by_tier');
  const [respectPinned, setRespectPinned] = useState(true);

  useEffect(() => {
    setTargetUrban(settlement.urbanFamilies);
  }, [settlement.urbanFamilies]);

  const request: SettlementUrbanRedistributionRequest = useMemo(
    () => ({
      domainId: domain.id,
      settlementId: settlement.id,
      targetSettlementUrbanFamilies: targetUrban,
      redistributionMode: mode,
      respectPinned,
    }),
    [domain.id, settlement.id, targetUrban, mode, respectPinned],
  );

  const plan = useMemo(() => {
    if (!enabled) return null;
    return planSettlementUrbanRedistribution({
      request,
      domains,
      territories,
      settlements: allSettlements,
      baseConfig,
      calibration,
    });
  }, [enabled, request, domains, territories, allSettlements, baseConfig, calibration]);

  return (
    <div id={`stl-fixed-domain-urban-box-${settlement.id}`} className="half-hex-inspector-box">
      <label className="checkbox-row" htmlFor={`stl-fix-domain-urban-toggle-${settlement.id}`}>
        <input
          id={`stl-fix-domain-urban-toggle-${settlement.id}`}
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            const next = e.target.checked;
            setEnabled(next);
            if (next) setTargetUrban(settlement.urbanFamilies);
          }}
        />
        <span>
          Fix <strong>{domain.name}</strong> urban total &amp; redistribute delta to other
          settlements
        </span>
      </label>

      {enabled && plan && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {!plan.canRedistribute && plan.otherEditableSettlementCount === 0 ? (
            <p className="field-hint">{plan.reason}</p>
          ) : (
            <>
              <div className="grid-two-col">
                <div className="field-stack">
                  <label
                    className="field-label"
                    htmlFor={`stl-redistribute-target-${settlement.id}`}
                  >
                    New fam for {settlement.name}
                  </label>
                  <input
                    id={`stl-redistribute-target-${settlement.id}`}
                    type="number"
                    min={0}
                    step={25}
                    className="num-input"
                    value={targetUrban}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      setTargetUrban(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
                    }}
                  />
                </div>

                <div className="field-stack">
                  <label
                    className="field-label"
                    htmlFor={`stl-redistribute-mode-${settlement.id}`}
                  >
                    Other settlements
                  </label>
                  <select
                    id={`stl-redistribute-mode-${settlement.id}`}
                    className="select-input"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as DomainBigBrushUrbanMode)}
                  >
                    <option value="priority_by_tier">Priority by tier size</option>
                    <option value="scale_existing">Scale other settlements</option>
                  </select>
                </div>
              </div>

              <label
                className="checkbox-row"
                htmlFor={`stl-redistribute-respect-pinned-${settlement.id}`}
              >
                <input
                  id={`stl-redistribute-respect-pinned-${settlement.id}`}
                  type="checkbox"
                  checked={respectPinned}
                  onChange={(e) => setRespectPinned(e.target.checked)}
                />
                <span>Keep other pinned settlements fixed</span>
              </label>

              <div id={`stl-redistribute-preview-${settlement.id}`} className="revenue-summary-box">
                <div className="revenue-summary-row">
                  <span>This settlement</span>
                  <strong className="mono-value">
                    {plan.currentSettlementUrbanFamilies.toLocaleString()} &rarr;{' '}
                    {plan.targetSettlementUrbanFamilies.toLocaleString()} fam
                  </strong>
                </div>
                <div className="revenue-summary-row">
                  <span>{domain.name} urban total</span>
                  <strong className="mono-value">
                    {plan.fixedDomainUrbanTotal.toLocaleString()} &rarr;{' '}
                    {plan.plannedDomainUrbanTotal.toLocaleString()} fam
                  </strong>
                </div>
                <div className="revenue-formula">
                  Redistributes across {plan.otherEditableSettlementCount} other editable
                  settlement{plan.otherEditableSettlementCount === 1 ? '' : 's'}. Max without
                  raising domain total: {plan.maxSettlementUrbanToKeepFixed.toLocaleString()} fam.
                </div>
              </div>

              {plan.exceedsFixedTotal && (
                <div className="demo-warning-box" role="alert">
                  <div>
                    &#9888; {targetUrban.toLocaleString()} fam exceeds available{' '}
                    {plan.maxSettlementUrbanToKeepFixed.toLocaleString()} fam from other unpinned
                    settlements.
                  </div>
                  <button
                    id={`stl-redistribute-clamp-btn-${settlement.id}`}
                    type="button"
                    className="btn btn-xxs"
                    style={{ marginTop: 4 }}
                    onClick={() => setTargetUrban(plan.maxSettlementUrbanToKeepFixed)}
                  >
                    Set to max ({plan.maxSettlementUrbanToKeepFixed.toLocaleString()} fam)
                  </button>
                </div>
              )}

              {plan.warnings.length > 0 && !plan.exceedsFixedTotal && (
                <div className="demo-warning-box" role="alert">
                  {plan.warnings.slice(0, 3).map((w, idx) => (
                    <div key={idx}>&#9888; {w}</div>
                  ))}
                </div>
              )}

              <button
                id={`stl-redistribute-apply-btn-${settlement.id}`}
                type="button"
                className="btn btn-primary btn-xs"
                disabled={!plan.canRedistribute || plan.exceedsFixedTotal || !plan.hasAnyChanges}
                onClick={() => onApply(request)}
              >
                Apply &amp; Redistribute ({plan.changedSettlementCount} settlement
                {plan.changedSettlementCount === 1 ? '' : 's'})
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export interface SettlementCardProps {
  settlement: SettlementRecord;
  isHighlighted: boolean;
  domains?: readonly DomainRecord[];
  domainTerritories?: readonly DomainTerritoryPiece[];
  allSettlements?: readonly SettlementRecord[];
  hexGridConfig?: HexGridConfig;
  calibration?: ScaleCalibration;
  owningDomain?: DomainRecord | null;
  derivedDomainName?: string | null;
  demographicRules?: DemographicRulesConfig;
  onUpdate: (id: string, patch: Partial<SettlementRecord>) => void;
  onRedistributeUrbanWithinDomain?: (request: SettlementUrbanRedistributionRequest) => void;
  onDelete: (id: string) => void;
  onFocus: (settlement: SettlementRecord) => void;
}

export function SettlementEditorCard({
  settlement,
  isHighlighted,
  domains = [],
  domainTerritories,
  allSettlements,
  hexGridConfig,
  calibration,
  owningDomain = null,
  derivedDomainName = null,
  demographicRules = DEFAULT_DEMOGRAPHIC_RULES,
  onUpdate,
  onRedistributeUrbanWithinDomain,
  onDelete,
  onFocus,
}: SettlementCardProps) {
  const [tagDraft, setTagDraft] = useState('');
  const typeMeta = SETTLEMENT_TYPE_BY_ID[settlement.settlementType];
  const suggestedType = classifySettlementByFamilies(settlement.urbanFamilies);
  const effectiveOwningDomain =
    (settlement.domainIdOverride
      ? domains.find((d) => d.id === settlement.domainIdOverride) ?? null
      : null) ?? owningDomain;
  const revenue = computeSettlementUrbanRevenue(
    settlement,
    getSettlementFiscalRatesForDomain(effectiveOwningDomain),
    demographicRules,
  );

  const handleAddTags = () => {
    const parsed = parseTagInput(tagDraft);
    if (parsed.length === 0) return;
    onUpdate(settlement.id, {
      tags: sanitizeSettlementTags([...settlement.tags, ...parsed]),
    });
    setTagDraft('');
  };

  return (
    <div
      className={`entity-card${isHighlighted ? ' entity-card--active' : ''}`}
      data-settlement-id={settlement.id}
    >
      <div className="entity-card-header">
        <span className="entity-card-badge entity-card-badge--settlement">
          Class {revenue.effectiveMarketClass}
          {revenue.isMarketClassOverridden ? '*' : ''}
        </span>
        <strong className="entity-card-title">{settlement.name}</strong>
        <div className="entity-card-actions">
          <button
            type="button"
            className="btn btn-xs"
            title="Center map on this settlement"
            onClick={() => onFocus(settlement)}
          >
            Focus
          </button>
          <button
            type="button"
            className="btn btn-xs btn-subtle-danger"
            title="Remove settlement"
            aria-label={`Delete settlement ${settlement.name}`}
            onClick={() => onDelete(settlement.id)}
          >
            ×
          </button>
        </div>
      </div>

      <div className="field-block">
        <label htmlFor={`stl-name-${settlement.id}`}>Settlement name</label>
        <input
          id={`stl-name-${settlement.id}`}
          type="text"
          className="text-input settlement-name-input"
          value={settlement.name}
          onChange={(e) => onUpdate(settlement.id, { name: e.target.value })}
        />
      </div>

      <div className="field-block">
        <label htmlFor={`stl-type-${settlement.id}`}>
          Settlement type (ACKS II RR p. 352)
        </label>
        <select
          id={`stl-type-${settlement.id}`}
          className="select-input settlement-type-select"
          value={settlement.settlementType}
          onChange={(e) => {
            const nextType = e.target.value as SettlementTypeId;
            const nextMeta = SETTLEMENT_TYPE_BY_ID[nextType];
            // If current urbanFamilies is outside the newly selected type's range, snap to its default
            const outsideRange =
              settlement.urbanFamilies < nextMeta.minFamilies ||
              (nextMeta.maxFamilies !== null &&
                settlement.urbanFamilies > nextMeta.maxFamilies);
            onUpdate(settlement.id, {
              settlementType: nextType,
              ...(outsideRange ? { urbanFamilies: nextMeta.defaultFamilies } : {}),
            });
          }}
        >
          {SETTLEMENT_TYPE_CATALOG.map((meta) => (
            <option key={meta.id} value={meta.id}>
              {meta.label} ({formatFamilyRange(meta)} · Class {meta.defaultMarketClass}
              {meta.strongholdOnlyMarket ? '*' : ''})
            </option>
          ))}
        </select>
      </div>

      <div className="two-col-inputs">
        <div className="field-block">
          <label htmlFor={`stl-fam-${settlement.id}`}>Urban families</label>
          <input
            id={`stl-fam-${settlement.id}`}
            type="number"
            min={0}
            step={25}
            className="num-input settlement-families-input"
            value={settlement.urbanFamilies}
            onChange={(e) => {
              const raw = Number.parseInt(e.target.value, 10);
              const nextFam = Number.isFinite(raw) ? Math.max(0, raw) : 0;
              onUpdate(settlement.id, { urbanFamilies: nextFam });
            }}
          />
        </div>

        <div className="field-block">
          <label htmlFor={`stl-mkt-${settlement.id}`}>Market class</label>
          <select
            id={`stl-mkt-${settlement.id}`}
            className="select-input settlement-market-select"
            value={settlement.marketClassOverride ?? 'default'}
            onChange={(e) => {
              const val = e.target.value;
              onUpdate(settlement.id, {
                marketClassOverride: val === 'default' ? null : (val as MarketClass),
              });
            }}
          >
            <option value="default">
              Default (Class {typeMeta.defaultMarketClass})
            </option>
            {MARKET_CLASSES.map((mc) => (
              <option key={mc} value={mc}>
                Override: Class {mc}
              </option>
            ))}
          </select>
        </div>
      </div>

      {suggestedType !== settlement.settlementType && (
        <div className="inline-sync-hint">
          <span>
            {settlement.urbanFamilies.toLocaleString()} fam normally classifies as{' '}
            <strong>{SETTLEMENT_TYPE_BY_ID[suggestedType].label}</strong>.
          </span>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => onUpdate(settlement.id, { settlementType: suggestedType })}
          >
            Sync Type
          </button>
        </div>
      )}

      <label className="toggle-row" htmlFor={`stl-fort-${settlement.id}`}>
        <span>Fortified / Stronghold present</span>
        <input
          id={`stl-fort-${settlement.id}`}
          type="checkbox"
          checked={settlement.isFortified}
          onChange={(e) => onUpdate(settlement.id, { isFortified: e.target.checked })}
        />
      </label>

      <label className="toggle-row" htmlFor={`stl-pin-brush-${settlement.id}`}>
        <span>Pin urban pop from domain big-brush</span>
        <input
          id={`stl-pin-brush-${settlement.id}`}
          type="checkbox"
          checked={Boolean(settlement.pinnedInDomainBrush)}
          onChange={(e) =>
            onUpdate(settlement.id, {
              pinnedInDomainBrush: e.target.checked ? true : undefined,
            })
          }
        />
      </label>

      {effectiveOwningDomain &&
        domainTerritories &&
        allSettlements &&
        hexGridConfig &&
        calibration &&
        onRedistributeUrbanWithinDomain && (
          <SettlementFixedDomainUrbanRedistributionBox
            key={`${effectiveOwningDomain.id}:${settlement.id}`}
            domain={effectiveOwningDomain}
            settlement={settlement}
            domains={domains}
            territories={domainTerritories}
            allSettlements={allSettlements}
            baseConfig={hexGridConfig}
            calibration={calibration}
            onApply={onRedistributeUrbanWithinDomain}
          />
        )}

      <div className="field-block">
        <label htmlFor={`stl-shval-${settlement.id}`}>
          Stronghold value (gp)
          {(settlement.strongholdValueGp ?? 0) > 0
            ? ` · ${(Math.round((settlement.strongholdValueGp ?? 0) * STRONGHOLD_MAINTENANCE_RATE_MONTHLY * 100) / 100).toLocaleString()} gp/mo (${STRONGHOLD_MAINTENANCE_RATE_MONTHLY * 100}%)`
            : ' · optional'}
        </label>
        <input
          id={`stl-shval-${settlement.id}`}
          type="number"
          min={0}
          step={5000}
          placeholder="0"
          className="num-input settlement-stronghold-input"
          value={settlement.strongholdValueGp ?? 0}
          onChange={(e) => {
            const raw = Number.parseFloat(e.target.value);
            const nextVal = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
            onUpdate(settlement.id, {
              strongholdValueGp: nextVal,
              ...(nextVal > 0 && !settlement.isFortified ? { isFortified: true } : {}),
            });
          }}
        />
      </div>

      {domains.length > 0 && (
        <div className="field-block">
          <label htmlFor={`stl-dom-${settlement.id}`}>Direct domain jurisdiction</label>
          <select
            id={`stl-dom-${settlement.id}`}
            className="select-input settlement-domain-select"
            value={settlement.domainIdOverride ?? 'auto'}
            onChange={(e) =>
              onUpdate(settlement.id, {
                domainIdOverride: e.target.value === 'auto' ? null : e.target.value,
              })
            }
          >
            <option value="auto">
              Auto from territory ({derivedDomainName ?? 'Unclaimed'})
            </option>
            {domains.map((dom) => (
              <option key={dom.id} value={dom.id}>
                Override: {dom.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Urban Racial / Ancestry Composition & Single Non-Stacking RULES.md §3.6 Bonus */}
      <div className="demo-subbox">
        <RaceMixEditor
          idPrefix={`stl-${settlement.id}`}
          composition={settlement.raceComposition}
          totalFamilies={settlement.urbanFamilies}
          compact
          onChange={(nextRace) =>
            onUpdate(settlement.id, {
              raceComposition: isDefaultHumanRaceComposition(nextRace) ? null : nextRace,
            })
          }
        />

        <div className="field-block">
          <label htmlFor={`stl-racial-ov-${settlement.id}`}>
            Racial trade bonus (+{demographicRules.racialTradeBonusGp.toFixed(1)} gp, non-stacking)
          </label>
          <select
            id={`stl-racial-ov-${settlement.id}`}
            className="select-input select-input--compact"
            value={
              settlement.racialTradeBonusOverride === true
                ? 'on'
                : settlement.racialTradeBonusOverride === false
                  ? 'off'
                  : 'auto'
            }
            onChange={(e) => {
              const v = e.target.value;
              onUpdate(settlement.id, {
                racialTradeBonusOverride: v === 'auto' ? null : v === 'on',
              });
            }}
          >
            <option value="auto">
              Auto ({revenue.autoRacialTradeBonusActive ? 'Active' : 'Off'}
              {revenue.racialTradeBonusReason === 'both_non_stacking'
                ? ' — Elf/Dwarf & Diversity, capped 1×'
                : revenue.racialTradeBonusReason === 'elven_dwarven_mastery'
                  ? ' — Elf/Dwarf'
                  : revenue.racialTradeBonusReason === 'non_human_diversity'
                    ? ' — Diversity'
                    : ''}
              )
            </option>
            <option value="on">Force On (+{demographicRules.racialTradeBonusGp.toFixed(1)} gp)</option>
            <option value="off">Force Off (0 gp)</option>
          </select>
        </div>
      </div>

      {/* Stage 10: Per-Settlement "Customize" Fiscal Overrides (RULES.md §3.6 & GM Spreadsheet) */}
      <SettlementCustomizeSection
        settlement={settlement}
        onUpdate={onUpdate}
      />

      <div className="revenue-summary-box" aria-label="ACKS II urban revenue summary">
        {revenue.isFreeCity && (
          <div className="revenue-summary-row">
            <span>Status</span>
            <strong className="mono-value">Free City (excluded from territorial lord)</strong>
          </div>
        )}
        <div className="revenue-summary-row">
          <span>Est. urban persons</span>
          <strong className="mono-value">
            ~{revenue.estimatedPersons.toLocaleString()} pers
          </strong>
        </div>
        <div className="revenue-summary-row">
          <span>Trade rate ({revenue.effectiveMarketClass})</span>
          <strong className="mono-value">
            {revenue.tradeRatePerFamilyGp.toFixed(1)} gp/fam
            {revenue.racialTradeBonusPerFamilyGp > 0 && (
              <span className="muted-inline">
                {' '}
                (base {revenue.baseTradeRatePerFamilyGp.toFixed(1)} +
                {revenue.racialTradeBonusPerFamilyGp.toFixed(1)} racial)
              </span>
            )}
          </strong>
        </div>
        {revenue.monopolyRatePerFamilyGp > 0 && (
          <div className="revenue-summary-row">
            <span>Monopolies ({revenue.monopolyRatePerFamilyGp.toFixed(2)} gp/fam)</span>
            <strong className="mono-value">
              {revenue.monopolyMonthlyGp.toLocaleString(undefined, {
                maximumFractionDigits: 2,
              })}{' '}
              gp/mo
            </strong>
          </div>
        )}
        <div className="revenue-summary-row">
          <span>Gross urban rev</span>
          <strong className="mono-value">
            {revenue.grossMonthlyGp.toLocaleString(undefined, { maximumFractionDigits: 2 })} gp/mo
          </strong>
        </div>
        <div className="revenue-summary-row">
          <span>Net urban income</span>
          <strong className="mono-value revenue-net">
            {revenue.netMonthlyGp.toLocaleString(undefined, { maximumFractionDigits: 2 })} gp/mo
          </strong>
        </div>
        {revenue.culturalDiversityMoralePenalty < 0 && (
          <div className="revenue-summary-row">
            <span>Cultural diversity morale (JJ p. 404)</span>
            <strong className="mono-value">{revenue.culturalDiversityMoralePenalty}</strong>
          </div>
        )}
        <div className="revenue-formula">
          {revenue.formulaSummary} ·{' '}
          {effectiveOwningDomain ? `${effectiveOwningDomain.name} rates` : 'baseline rates'} ·{' '}
          {revenue.sourceRef}
        </div>
      </div>

      <div className="field-block">
        <label htmlFor={`stl-notes-${settlement.id}`}>Notes</label>
        <textarea
          id={`stl-notes-${settlement.id}`}
          className="notes-textarea"
          rows={2}
          placeholder="Fortifications, guilds, temples, or local hooks…"
          value={settlement.notes}
          onChange={(e) => onUpdate(settlement.id, { notes: e.target.value })}
        />
      </div>

      <div className="tag-add-row">
        <input
          type="text"
          className="text-input"
          placeholder="Add tag (e.g. free-city, river-port)…"
          value={tagDraft}
          onChange={(e) => setTagDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddTags();
            }
          }}
        />
        <button type="button" className="btn btn-xs" onClick={handleAddTags}>
          Tag
        </button>
      </div>
      {settlement.tags.length > 0 && (
        <div className="tag-list">
          {settlement.tags.map((tag) => (
            <span key={tag} className="tag-chip">
              <span>{tag}</span>
              <button
                type="button"
                className="tag-chip-remove"
                aria-label={`Remove tag ${tag}`}
                onClick={() =>
                  onUpdate(settlement.id, {
                    tags: settlement.tags.filter((t) => t !== tag),
                  })
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <p className="field-hint">
        Pin at ({Math.round(settlement.x)}, {Math.round(settlement.y)}) px · Drag marker on map to
        move to another hex.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Single Geographical Feature Editor Card
// ---------------------------------------------------------------------------

interface FeatureCardProps {
  feature: GeoFeatureRecord;
  customTemplates: readonly CustomFeatureTemplate[];
  isHighlighted: boolean;
  onUpdate: (id: string, patch: Partial<GeoFeatureRecord>) => void;
  onDelete: (id: string) => void;
  onFocus: (feature: GeoFeatureRecord) => void;
}

function FeatureEditorCard({
  feature,
  customTemplates,
  isHighlighted,
  onUpdate,
  onDelete,
  onFocus,
}: FeatureCardProps) {
  const catMeta = FEATURE_CATEGORY_BY_ID[feature.category];
  const color = getFeatureDisplayColor(feature, customTemplates);
  const preset = FEATURE_PRESET_BY_ID[feature.subtypeId];
  const serializedTags = feature.tags.join(', ');
  const [tagDraft, setTagDraft] = useState(serializedTags);

  useEffect(() => {
    setTagDraft(serializedTags);
  }, [feature.id, serializedTags]);

  const commitTags = () => {
    const nextTags = normalizeTags(parseTagInput(tagDraft));
    const nextSerialized = nextTags.join(', ');
    setTagDraft(nextSerialized);
    if (nextSerialized !== serializedTags) {
      onUpdate(feature.id, { tags: nextTags });
    }
  };

  const handleCategoryChange = (nextCategory: FeatureCategory) => {
    if (nextCategory === 'custom') {
      const firstTpl = customTemplates[0];
      onUpdate(feature.id, {
        category: 'custom',
        subtypeId: firstTpl ? firstTpl.id : 'custom:ad_hoc',
        subtypeLabel: firstTpl ? firstTpl.name : 'Custom Feature',
      });
      return;
    }
    const presets = getFeaturePresetsForCategory(nextCategory);
    const first = presets[0];
    if (!first) return;
    onUpdate(feature.id, {
      category: nextCategory,
      subtypeId: first.id,
      subtypeLabel: first.label,
    });
  };

  return (
    <div
      className={`entity-card${isHighlighted ? ' entity-card--active' : ''}`}
      data-feature-id={feature.id}
    >
      <div className="entity-card-header">
        <span
          className="entity-card-badge"
          style={{ borderColor: color, color }}
        >
          {catMeta.shortLabel}
        </span>
        <strong className="entity-card-title">{feature.name}</strong>
        <div className="entity-card-actions">
          <button
            type="button"
            className="btn btn-xs"
            title="Center map on this feature"
            onClick={() => onFocus(feature)}
          >
            Focus
          </button>
          <button
            type="button"
            className="btn btn-xs btn-subtle-danger"
            title="Remove feature"
            aria-label={`Delete feature ${feature.name}`}
            onClick={() => onDelete(feature.id)}
          >
            ×
          </button>
        </div>
      </div>

      <div className="field-block">
        <label htmlFor={`ftr-name-${feature.id}`}>Feature name</label>
        <input
          id={`ftr-name-${feature.id}`}
          type="text"
          className="text-input feature-name-input"
          value={feature.name}
          onChange={(e) => onUpdate(feature.id, { name: e.target.value })}
        />
      </div>

      <div className="two-col-inputs">
        <div className="field-block">
          <label htmlFor={`ftr-cat-${feature.id}`}>Category</label>
          <select
            id={`ftr-cat-${feature.id}`}
            className="select-input"
            value={feature.category}
            onChange={(e) => handleCategoryChange(e.target.value as FeatureCategory)}
          >
            {FEATURE_CATEGORY_CATALOG.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.shortLabel}
              </option>
            ))}
          </select>
        </div>

        <div className="field-block">
          <label htmlFor={`ftr-sub-${feature.id}`}>Encounter / Type</label>
          {feature.category === 'custom' ? (
            <select
              id={`ftr-sub-${feature.id}`}
              className="select-input"
              value={
                customTemplates.some((t) => t.id === feature.subtypeId)
                  ? feature.subtypeId
                  : 'custom:ad_hoc'
              }
              onChange={(e) => {
                const val = e.target.value;
                const tpl = customTemplates.find((t) => t.id === val);
                onUpdate(feature.id, {
                  subtypeId: val,
                  subtypeLabel: tpl ? tpl.name : feature.subtypeLabel || 'Custom Feature',
                });
              }}
            >
              <option value="custom:ad_hoc">Ad-hoc Custom</option>
              {customTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          ) : (
            <select
              id={`ftr-sub-${feature.id}`}
              className="select-input"
              value={feature.subtypeId}
              onChange={(e) => {
                const nextPreset = FEATURE_PRESET_BY_ID[e.target.value];
                if (nextPreset) {
                  onUpdate(feature.id, {
                    subtypeId: nextPreset.id,
                    subtypeLabel: nextPreset.label,
                  });
                }
              }}
            >
              {getFeaturePresetsForCategory(feature.category).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="two-col-inputs">
        <div className="field-block">
          <label htmlFor={`ftr-sublabel-${feature.id}`}>Display type label</label>
          <input
            id={`ftr-sublabel-${feature.id}`}
            type="text"
            className="text-input"
            value={feature.subtypeLabel}
            onChange={(e) => onUpdate(feature.id, { subtypeLabel: e.target.value })}
          />
        </div>
        <div className="field-block">
          <div className="field-label-row">
            <label htmlFor={`ftr-color-${feature.id}`}>Marker color</label>
            {feature.customColor && (
              <button
                type="button"
                className="btn btn-xxs"
                onClick={() => onUpdate(feature.id, { customColor: null })}
                title="Reset to default category/template color"
              >
                Default
              </button>
            )}
          </div>
          <input
            id={`ftr-color-${feature.id}`}
            type="color"
            className="color-input"
            value={color}
            onChange={(e) => onUpdate(feature.id, { customColor: e.target.value })}
          />
        </div>
      </div>

      {preset && (
        <p className="field-hint">
          {preset.summary} ({preset.sourceRef})
        </p>
      )}

      <div className="field-block">
        <label htmlFor={`ftr-tags-${feature.id}`}>Tags (comma-separated)</label>
        <input
          id={`ftr-tags-${feature.id}`}
          type="text"
          className="text-input"
          placeholder="e.g. ore:gold, ruin, quest-hook…"
          value={tagDraft}
          onChange={(e) => setTagDraft(e.target.value)}
          onBlur={commitTags}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitTags();
            }
          }}
        />
      </div>

      <div className="field-block">
        <label htmlFor={`ftr-notes-${feature.id}`}>GM Notes</label>
        <textarea
          id={`ftr-notes-${feature.id}`}
          className="notes-textarea"
          rows={2}
          placeholder="Describe inhabitants, treasure, hazards, or rumours…"
          value={feature.notes}
          onChange={(e) => onUpdate(feature.id, { notes: e.target.value })}
        />
      </div>

      <p className="field-hint">
        Pin at ({Math.round(feature.x)}, {Math.round(feature.y)}) px · Drag marker on map to move.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Single-Hex Settlements & Geographical Features Section
// ---------------------------------------------------------------------------

export interface HexSettlementsAndFeaturesSectionProps {
  imageSize?: Size;
  coord: AxialCoord;
  activeResolution?: HexResolutionMiles;
  hexLayers?: MultiscaleHexLayers;
  allSettlements?: readonly SettlementRecord[];
  allFeatures?: readonly GeoFeatureRecord[];
  hexSettlements: readonly SettlementRecord[];
  hexFeatures: readonly GeoFeatureRecord[];
  customFeatureTemplates: readonly CustomFeatureTemplate[];
  domains?: readonly DomainRecord[];
  domainTerritories?: readonly DomainTerritoryPiece[];
  hexGridConfig?: HexGridConfig;
  calibration?: ScaleCalibration;
  demographicRules?: DemographicRulesConfig;
  resolveSettlementDomain?: (settlement: SettlementRecord) => DomainRecord | null;
  resolveSettlementDomainName?: (settlement: SettlementRecord) => string | null;
  selectedEntity: WorldEntityRef | null;
  onToggleSettlementPresence: (coord: AxialCoord, present: boolean) => void;
  onAddSettlementOnHex: (coord: AxialCoord) => void;
  onUpdateSettlement: (id: string, patch: Partial<SettlementRecord>) => void;
  onRedistributeSettlementUrbanWithinDomain?: (
    request: SettlementUrbanRedistributionRequest,
  ) => void;
  onDeleteSettlement: (id: string) => void;
  onAddFeatureOnHex: (
    coord: AxialCoord,
    category: FeatureCategory,
    subtypeId: string,
    subtypeLabel: string,
    name: string,
  ) => void;
  onAddGeneratedFeatures?: (features: GeoFeatureRecord[], description: string) => void;
  onUpdateFeature: (id: string, patch: Partial<GeoFeatureRecord>) => void;
  onDeleteFeature: (id: string) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
}

export function HexSettlementsAndFeaturesSection({
  imageSize,
  coord,
  activeResolution = 6,
  hexLayers,
  allSettlements,
  allFeatures,
  hexSettlements,
  hexFeatures,
  customFeatureTemplates,
  domains = [],
  domainTerritories = [],
  hexGridConfig,
  calibration,
  demographicRules = DEFAULT_DEMOGRAPHIC_RULES,
  resolveSettlementDomain,
  resolveSettlementDomainName,
  selectedEntity,
  onToggleSettlementPresence,
  onAddSettlementOnHex,
  onUpdateSettlement,
  onRedistributeSettlementUrbanWithinDomain,
  onDeleteSettlement,
  onAddFeatureOnHex,
  onAddGeneratedFeatures,
  onUpdateFeature,
  onDeleteFeature,
  onFocusEntity,
}: HexSettlementsAndFeaturesSectionProps) {
  const [newFeatCategory, setNewFeatCategory] = useState<FeatureCategory>('valuable');
  const [rawFeatSubtypeId, setNewFeatSubtypeId] = useState<string>('valuable:ruin');
  const [newFeatName, setNewFeatName] = useState<string>('');
  const [showAddFeatureForm, setShowAddFeatureForm] = useState<boolean>(false);
  const [showRandomGenForm, setShowRandomGenForm] = useState<boolean>(false);

  // Guard against deleted custom feature templates lingering in subtype selection (M-25)
  const newFeatSubtypeId =
    newFeatCategory === 'custom'
      ? customFeatureTemplates.some((t) => t.id === rawFeatSubtypeId)
        ? rawFeatSubtypeId
        : (customFeatureTemplates[0]?.id ?? 'custom:ad_hoc')
      : rawFeatSubtypeId;

  const hasSettlement = hexSettlements.length > 0;
  const canGenerateRandom = Boolean(
    hexLayers && hexGridConfig && calibration && onAddGeneratedFeatures,
  );

  const handleCategorySelect = (nextCat: FeatureCategory) => {
    setNewFeatCategory(nextCat);
    if (nextCat === 'custom') {
      setNewFeatSubtypeId(customFeatureTemplates[0]?.id ?? 'custom:ad_hoc');
    } else {
      const presets = getFeaturePresetsForCategory(nextCat);
      if (presets[0]) setNewFeatSubtypeId(presets[0].id);
    }
  };

  const handleCreateFeature = () => {
    let subtypeLabel: string;
    if (newFeatCategory === 'custom') {
      const tpl = customFeatureTemplates.find((t) => t.id === newFeatSubtypeId);
      subtypeLabel = tpl ? tpl.name : 'Custom Feature';
    } else {
      subtypeLabel = FEATURE_PRESET_BY_ID[newFeatSubtypeId]?.label ?? 'Feature';
    }
    const finalName = newFeatName.trim() || subtypeLabel;
    onAddFeatureOnHex(coord, newFeatCategory, newFeatSubtypeId, subtypeLabel, finalName);
    setNewFeatName('');
    setShowAddFeatureForm(false);
  };

  return (
    <>
      {/* Settlements on this Hex */}
      <section id="hex-settlements-section" className="drawer-section">
        <div className="field-label-row">
          <h3 className="section-heading">Settlements on This Hex</h3>
          {hexSettlements.length > 0 && (
            <span className="domain-pill domain-pill--enabled">
              {hexSettlements.length}
            </span>
          )}
        </div>

        <label className="toggle-row" htmlFor="hex-has-settlement-checkbox">
          <span>Settlement present on this hex</span>
          <input
            id="hex-has-settlement-checkbox"
            type="checkbox"
            checked={hasSettlement}
            onChange={(e) => onToggleSettlementPresence(coord, e.target.checked)}
          />
        </label>

        {hasSettlement && (
          <div className="entity-card-stack">
            {hexSettlements.map((stl) => (
              <SettlementEditorCard
                key={stl.id}
                settlement={stl}
                isHighlighted={
                  selectedEntity?.kind === 'settlement' && selectedEntity.id === stl.id
                }
                domains={domains}
                domainTerritories={domainTerritories}
                allSettlements={allSettlements}
                hexGridConfig={hexGridConfig}
                calibration={calibration}
                demographicRules={demographicRules}
                owningDomain={resolveSettlementDomain?.(stl) ?? null}
                derivedDomainName={resolveSettlementDomainName?.(stl) ?? null}
                onUpdate={onUpdateSettlement}
                onRedistributeUrbanWithinDomain={onRedistributeSettlementUrbanWithinDomain}
                onDelete={onDeleteSettlement}
                onFocus={(s) => onFocusEntity({ kind: 'settlement', id: s.id })}
              />
            ))}

            <button
              id="add-another-settlement-btn"
              type="button"
              className="btn btn-full btn-xs"
              onClick={() => onAddSettlementOnHex(coord)}
            >
              + Add Another Settlement on This Hex
            </button>
          </div>
        )}
      </section>

      {/* Geographical Features on this Hex (distinct from Hex Terrain Type!) */}
      <section id="hex-features-section" className="drawer-section">
        <div className="field-label-row">
          <h3 className="section-heading">Geographical Features</h3>
          {hexFeatures.length > 0 && (
            <span className="domain-pill domain-pill--mixed">
              {hexFeatures.length}
            </span>
          )}
        </div>

        <p className="field-hint">
          Discrete sites on this hex (Judges Journal Valuable / Unique / Dangerous terrain
          encounters, Lairs, or Custom features) — separate from base hex Terrain Type.
        </p>

        {hexFeatures.length > 0 && (
          <div className="entity-card-stack">
            {hexFeatures.map((ftr) => (
              <FeatureEditorCard
                key={ftr.id}
                feature={ftr}
                customTemplates={customFeatureTemplates}
                isHighlighted={
                  selectedEntity?.kind === 'feature' && selectedEntity.id === ftr.id
                }
                onUpdate={onUpdateFeature}
                onDelete={onDeleteFeature}
                onFocus={(f) => onFocusEntity({ kind: 'feature', id: f.id })}
              />
            ))}
          </div>
        )}

        {!showAddFeatureForm && !showRandomGenForm && (
          <div className={canGenerateRandom ? 'two-col-inputs' : undefined}>
            <button
              id="open-add-feature-btn"
              type="button"
              className="btn btn-full"
              onClick={() => setShowAddFeatureForm(true)}
            >
              + Add Feature
            </button>
            {canGenerateRandom && (
              <button
                id="toggle-hex-feature-gen-btn"
                type="button"
                className="btn btn-full"
                onClick={() => setShowRandomGenForm(true)}
                title="Roll seeded random ACKS II Judges Journal terrain features & lairs for this hex"
              >
                Roll Random (JJ)
              </button>
            )}
          </div>
        )}

        {showRandomGenForm && hexLayers && hexGridConfig && calibration && onAddGeneratedFeatures && (
          <SingleHexFeatureGenerator
            imageSize={imageSize}
            coord={coord}
            activeResolution={activeResolution}
            hexLayers={hexLayers}
            existingFeatures={allFeatures ?? hexFeatures}
            domains={domains}
            territories={domainTerritories}
            baseConfig={hexGridConfig}
            calibration={calibration}
            onAddGeneratedFeatures={onAddGeneratedFeatures}
            onClose={() => setShowRandomGenForm(false)}
          />
        )}

        {showAddFeatureForm && (
          <div id="add-feature-form" className="entity-card">
            <div className="field-block">
              <label htmlFor="new-feature-category">Feature category</label>
              <select
                id="new-feature-category"
                className="select-input"
                value={newFeatCategory}
                onChange={(e) => handleCategorySelect(e.target.value as FeatureCategory)}
              >
                {FEATURE_CATEGORY_CATALOG.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-block">
              <label htmlFor="new-feature-subtype">Judges Journal entry / type</label>
              {newFeatCategory === 'custom' ? (
                <select
                  id="new-feature-subtype"
                  className="select-input"
                  value={newFeatSubtypeId}
                  onChange={(e) => setNewFeatSubtypeId(e.target.value)}
                >
                  <option value="custom:ad_hoc">Ad-hoc Custom Feature</option>
                  {customFeatureTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  id="new-feature-subtype"
                  className="select-input"
                  value={newFeatSubtypeId}
                  onChange={(e) => setNewFeatSubtypeId(e.target.value)}
                >
                  {getFeaturePresetsForCategory(newFeatCategory).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {newFeatCategory !== 'custom' && FEATURE_PRESET_BY_ID[newFeatSubtypeId] && (
              <p className="field-hint">
                {FEATURE_PRESET_BY_ID[newFeatSubtypeId].summary} (
                {FEATURE_PRESET_BY_ID[newFeatSubtypeId].sourceRef})
              </p>
            )}

            <div className="field-block">
              <label htmlFor="new-feature-name">Custom name (optional)</label>
              <input
                id="new-feature-name"
                type="text"
                className="text-input"
                placeholder="Defaults to selected entry name…"
                value={newFeatName}
                onChange={(e) => setNewFeatName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateFeature();
                  }
                }}
              />
            </div>

            <div className="two-col-inputs">
              <button
                id="confirm-add-feature-btn"
                type="button"
                className="btn btn-primary"
                onClick={handleCreateFeature}
              >
                Add Feature
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setShowAddFeatureForm(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Campaign World Directory (Settlements, Features, Map Recognition, Custom Templates)
// ---------------------------------------------------------------------------

export interface WorldEntitiesOverviewSectionProps {
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  customFeatureTemplates: readonly CustomFeatureTemplate[];
  activeResolution: HexResolutionMiles;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  imageSize?: Size;
  hexLayers?: MultiscaleHexLayers;
  domains?: readonly DomainRecord[];
  domainTerritories?: readonly DomainTerritoryPiece[];
  showSettlements: boolean;
  showFeatures: boolean;
  interactionMode: MapInteractionMode;
  isRecognizingSettlements: boolean;
  onToggleShowSettlements: (show: boolean) => void;
  onToggleShowFeatures: (show: boolean) => void;
  onRecognizeSettlements: () => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onSelectEntityFromDirectory: (entity: WorldEntityRef) => void;
  onAddGeneratedFeatures?: (features: GeoFeatureRecord[], description: string) => void;
  onAddCustomTemplate: (name: string, color: string, summary: string) => void;
  onUpdateCustomTemplate: (id: string, patch: Partial<CustomFeatureTemplate>) => void;
  onDeleteCustomTemplate: (id: string) => void;
}

export function WorldEntitiesOverviewSection({
  settlements,
  features,
  customFeatureTemplates,
  activeResolution,
  hexGridConfig,
  calibration,
  imageSize,
  hexLayers,
  domains = [],
  domainTerritories = [],
  showSettlements,
  showFeatures,
  interactionMode,
  isRecognizingSettlements,
  onToggleShowSettlements,
  onToggleShowFeatures,
  onRecognizeSettlements,
  onChangeInteractionMode,
  onSelectEntityFromDirectory,
  onAddGeneratedFeatures,
  onAddCustomTemplate,
  onUpdateCustomTemplate,
  onDeleteCustomTemplate,
}: WorldEntitiesOverviewSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [featureFilter, setFeatureFilter] = useState<'all' | FeatureCategory>('all');
  const [showBulkGen, setShowBulkGen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplColor, setTplColor] = useState('#5aa9d6');
  const [tplSummary, setTplSummary] = useState('');

  const query = searchQuery.trim().toLowerCase();

  const filteredSettlements = useMemo(() => {
    const list = [...settlements].sort((a, b) => a.name.localeCompare(b.name));
    if (!query) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        SETTLEMENT_TYPE_BY_ID[s.settlementType].label.toLowerCase().includes(query),
    );
  }, [settlements, query]);

  const filteredFeatures = useMemo(() => {
    const list = [...features].sort((a, b) => a.name.localeCompare(b.name));
    return list.filter((f) => {
      if (featureFilter !== 'all' && f.category !== featureFilter) return false;
      if (!query) return true;
      return (
        f.name.toLowerCase().includes(query) ||
        f.subtypeLabel.toLowerCase().includes(query)
      );
    });
  }, [features, featureFilter, query]);

  const totalUrbanFamilies = useMemo(
    () => settlements.reduce((sum, s) => sum + s.urbanFamilies, 0),
    [settlements],
  );

  const handleCreateTemplate = () => {
    const cleaned = tplName.trim();
    if (!cleaned) return;
    onAddCustomTemplate(cleaned, tplColor, tplSummary.trim());
    setTplName('');
    setTplSummary('');
  };

  return (
    <>
      {/* Map Recognition & Placement Tools */}
      <section className="drawer-section">
        <h3 className="section-heading">Settlements &amp; Features Tools</h3>

        <button
          id="recognize-settlements-btn"
          type="button"
          className="btn btn-primary btn-full"
          disabled={isRecognizingSettlements}
          onClick={onRecognizeSettlements}
        >
          {isRecognizingSettlements
            ? 'Recognizing Labels…'
            : 'Recognize Settlements from Map'}
        </button>

        <p className="field-hint">
          Scans the loaded map image for settlement labels and names them automatically.
          Drag any settlement or feature pin on the map to adjust its hex.
        </p>

        <div className="two-col-inputs">
          <button
            id="place-settlement-tool-btn"
            type="button"
            className={`btn${interactionMode === 'place-settlement' ? ' btn-active-tool' : ''}`}
            onClick={() =>
              onChangeInteractionMode(
                interactionMode === 'place-settlement' ? 'select' : 'place-settlement',
              )
            }
          >
            + Place Settlement
          </button>
          <button
            id="place-feature-tool-btn"
            type="button"
            className={`btn${interactionMode === 'place-feature' ? ' btn-active-tool' : ''}`}
            onClick={() =>
              onChangeInteractionMode(
                interactionMode === 'place-feature' ? 'select' : 'place-feature',
              )
            }
          >
            + Place Feature
          </button>
        </div>

        <label className="toggle-row" htmlFor="show-settlements-checkbox">
          <span>Show settlement markers ({settlements.length})</span>
          <input
            id="show-settlements-checkbox"
            type="checkbox"
            checked={showSettlements}
            onChange={(e) => onToggleShowSettlements(e.target.checked)}
          />
        </label>

        <label className="toggle-row" htmlFor="show-features-checkbox">
          <span>Show geographical features ({features.length})</span>
          <input
            id="show-features-checkbox"
            type="checkbox"
            checked={showFeatures}
            onChange={(e) => onToggleShowFeatures(e.target.checked)}
          />
        </label>
      </section>

      {/* Searchable Settlements & Features Directory */}
      <section className="drawer-section">
        <div className="field-label-row">
          <h3 className="section-heading">Settlements ({settlements.length})</h3>
          <span className="mono-value">{totalUrbanFamilies.toLocaleString()} urban fam</span>
        </div>

        {(settlements.length > 0 || features.length > 0) && (
          <input
            id="entity-search-input"
            type="text"
            className="text-input"
            placeholder="Filter settlements & features…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        )}

        {filteredSettlements.length > 0 ? (
          <div id="settlement-directory-list" className="entity-directory-list">
            {filteredSettlements.map((s) => {
              const coord = getEntityHexCoord(
                s,
                hexGridConfig,
                activeResolution,
                calibration,
              );
              const marketClass = getEffectiveMarketClass(s);
              return (
                <button
                  key={s.id}
                  type="button"
                  className="entity-dir-row"
                  onClick={() =>
                    onSelectEntityFromDirectory({ kind: 'settlement', id: s.id })
                  }
                >
                  <span className="entity-dir-name">{s.name}</span>
                  <span className="entity-dir-meta">
                    {SETTLEMENT_TYPE_BY_ID[s.settlementType].label} · Cl.{marketClass} ·{' '}
                    {formatHexCoord(coord)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="field-hint">
            {settlements.length === 0 ? (
              <>
                No settlements yet. Click <em>Recognize Settlements from Map</em>, use{' '}
                <em>+ Place Settlement</em>, or click any hex and check{' '}
                <em>Settlement present on this hex</em>.
              </>
            ) : (
              'No settlements match the current search filter.'
            )}
          </p>
        )}
      </section>

      {/* Geographical Features Directory & Bulk Outlands Generation */}
      <section className="drawer-section">
        <div className="field-label-row">
          <h3 className="section-heading">Geographical Features ({features.length})</h3>
          <div className="section-header-badges">
            {imageSize && hexLayers && onAddGeneratedFeatures && (
              <button
                id="toggle-bulk-feature-gen-btn"
                type="button"
                className={`btn btn-xs${showBulkGen ? ' btn-toggled' : ''}`}
                aria-expanded={showBulkGen}
                onClick={() => setShowBulkGen((prev) => !prev)}
                title="Seeded non-destructive bulk feature generation for outland (non-civilized) hexes"
              >
                {showBulkGen ? 'Hide Generator' : 'Generate Outlands'}
              </button>
            )}
            <select
              aria-label="Filter features by category"
              className="select-input select-input--compact"
              value={featureFilter}
              onChange={(e) =>
                setFeatureFilter(e.target.value as 'all' | FeatureCategory)
              }
            >
              <option value="all">All</option>
              {FEATURE_CATEGORY_CATALOG.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.shortLabel}
                </option>
              ))}
            </select>
          </div>
        </div>

        {showBulkGen && imageSize && hexLayers && onAddGeneratedFeatures && (
          <BulkOutlandsFeatureGenerator
            imageSize={imageSize}
            hexLayers={hexLayers}
            existingFeatures={features}
            domains={domains}
            territories={domainTerritories}
            baseConfig={hexGridConfig}
            calibration={calibration}
            onAddGeneratedFeatures={onAddGeneratedFeatures}
            onClose={() => setShowBulkGen(false)}
          />
        )}

        {filteredFeatures.length > 0 ? (
          <div id="feature-directory-list" className="entity-directory-list">
            {filteredFeatures.map((f) => {
              const coord = getEntityHexCoord(
                f,
                hexGridConfig,
                activeResolution,
                calibration,
              );
              const color = getFeatureDisplayColor(f, customFeatureTemplates);
              return (
                <button
                  key={f.id}
                  type="button"
                  className="entity-dir-row"
                  onClick={() =>
                    onSelectEntityFromDirectory({ kind: 'feature', id: f.id })
                  }
                >
                  <span className="entity-dir-name">
                    <span
                      className="terrain-dot"
                      style={{ backgroundColor: color, marginRight: 6 }}
                      aria-hidden="true"
                    />
                    {f.name}
                  </span>
                  <span className="entity-dir-meta">
                    {f.subtypeLabel} · {formatHexCoord(coord)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="field-hint">
            {features.length === 0 ? (
              <>
                No geographical features placed yet. Select any hex to add Judges Journal
                Valuable, Unique, Dangerous, Lair, or Custom features—or click{' '}
                <em>Generate Outlands</em> above.
              </>
            ) : (
              'No geographical features match the current filter.'
            )}
          </p>
        )}
      </section>

      {/* Custom Feature Templates (User-Modifiable) */}
      <section className="drawer-section">
        <h3 className="section-heading">Custom Feature Types</h3>
        <p className="field-hint">
          Define reusable custom feature types (e.g., Toll Bridge, Abbey, Shrine, Waystation)
          available whenever adding features.
        </p>

        {customFeatureTemplates.length > 0 && (
          <div className="entity-card-stack">
            {customFeatureTemplates.map((tpl) => (
              <div key={tpl.id} className="entity-card">
                <div className="template-row">
                  <input
                    type="color"
                    className="color-input color-input--sm"
                    aria-label={`Color for ${tpl.name}`}
                    value={tpl.color}
                    onChange={(e) =>
                      onUpdateCustomTemplate(tpl.id, { color: e.target.value })
                    }
                  />
                  <input
                    type="text"
                    className="text-input"
                    aria-label={`Template name ${tpl.name}`}
                    value={tpl.name}
                    onChange={(e) =>
                      onUpdateCustomTemplate(tpl.id, { name: e.target.value })
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-xs btn-subtle-danger"
                    aria-label={`Delete custom feature type ${tpl.name}`}
                    onClick={() => onDeleteCustomTemplate(tpl.id)}
                  >
                    ×
                  </button>
                </div>
                <input
                  type="text"
                  className="text-input"
                  aria-label={`Template summary ${tpl.name}`}
                  placeholder="Optional description…"
                  value={tpl.summary}
                  onChange={(e) =>
                    onUpdateCustomTemplate(tpl.id, { summary: e.target.value })
                  }
                />
              </div>
            ))}
          </div>
        )}

        <div className="template-add-row">
          <input
            id="new-template-color"
            type="color"
            className="color-input color-input--sm"
            aria-label="New custom feature color"
            value={tplColor}
            onChange={(e) => setTplColor(e.target.value)}
          />
          <input
            id="new-template-name"
            type="text"
            className="text-input"
            placeholder="e.g. Abbey, Toll Bridge…"
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCreateTemplate();
              }
            }}
          />
          <button
            id="add-custom-template-btn"
            type="button"
            className="btn btn-xs"
            disabled={tplName.trim().length === 0}
            onClick={handleCreateTemplate}
          >
            Add
          </button>
        </div>
        <input
          id="new-template-summary"
          type="text"
          className="text-input"
          placeholder="Optional short description…"
          value={tplSummary}
          onChange={(e) => setTplSummary(e.target.value)}
        />
      </section>
    </>
  );
}
