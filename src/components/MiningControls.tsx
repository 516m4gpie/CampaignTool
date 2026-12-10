import { useMemo, useState } from 'react';
import {
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import {
  getEntityHexCoord,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import {
  formatHexCoord,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { DomainRecord, DomainTerritoryPiece } from '../politics/domains';
import { evaluateHexLandValue } from '../simulation/economy';
import {
  evaluateMine,
  getDefaultCharterTierForDeposit,
  getIndustrialImprovementCap,
  getMinesInHex,
  rollMineCapacityAndReserves,
} from '../simulation/mining';
import {
  BERGREGAL_PRESET_BY_ID,
  BERGREGAL_PRESET_CATALOG,
  BERGRECHT_CHARTER_BY_TIER,
  BERGRECHT_CHARTER_CATALOG,
  MINE_DEPOSIT_BY_ID,
  MINE_DEPOSIT_CATALOG,
  MINE_LABOR_REGIME_CATALOG,
  createDefaultMiningRules,
  type BergrechtCharterTier,
  type BergregalPresetId,
  type DefaultCharterTierMode,
  type MineDepositType,
  type MineLaborRegime,
  type MineRecord,
  type MineSurfaceOwnerMode,
  type MiningRulesConfig,
} from '../simulation/miningTypes';
import type { MapInteractionMode } from './MapViewport';

function formatGp(val: number): string {
  const clean = Math.abs(val) < 1e-9 ? 0 : val;
  return clean.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

// ---------------------------------------------------------------------------
// 1. Campaign-Wide Mining & Bergrecht Rules Config (All 7 GM-Ratified Dials)
// ---------------------------------------------------------------------------

interface MiningRulesSectionProps {
  rules: MiningRulesConfig;
  onChange: (next: MiningRulesConfig) => void;
  defaultExpanded?: boolean;
}

export function MiningRulesSection({
  rules,
  onChange,
  defaultExpanded = false,
}: MiningRulesSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const patch = (p: Partial<MiningRulesConfig>) => onChange({ ...rules, ...p });

  const handleSelectPreset = (preset: BergregalPresetId) => {
    if (preset === 'custom') {
      patch({ bergregalPreset: 'custom' });
      return;
    }
    const meta = BERGREGAL_PRESET_BY_ID[preset];
    patch({
      bergregalPreset: preset,
      zehntRate: meta.zehntRate,
      mintPreemptionRate: meta.mintPreemptionRate,
      erbkuxShare: meta.erbkuxShare,
    });
  };

  return (
    <section className="drawer-section" id="mining-rules-section">
      <div className="field-label-row">
        <h3 className="section-heading">Mining &amp; Bergrecht Rules (Stage 9)</h3>
        <button
          id="toggle-mining-rules-btn"
          type="button"
          className={`btn btn-xs${expanded ? ' btn-toggled' : ''}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Hide Rules' : 'Configure…'}
        </button>
      </div>

      {!expanded && (
        <p className="field-hint">
          Human {Math.round(rules.humanGrossMultiplier * 100)}% Dwarf gross · Seasonal cap{' '}
          {rules.seasonalAgCapSlot}× ·{' '}
          {rules.bergregalPreset === 'saxon_german'
            ? 'Saxon 10%+5%'
            : rules.bergregalPreset === 'bohemian_1300'
              ? 'Bohemian 12.5%+10%'
              : `Custom ${Math.round(rules.zehntRate * 100)}%+${Math.round(rules.mintPreemptionRate * 100)}%`}{' '}
          · Quarry friction {rules.enableQuarryTransportFriction ? 'ON' : 'OFF'} · Human hydraulic{' '}
          {rules.humanHydraulicTechUnlocked ? '+2 gp' : '+1 gp'}.
        </p>
      )}

      {expanded && (
        <div className="demo-subbox">
          {/* Dial 1 & 2: Human efficiency & Seasonal ag-cap slot */}
          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="mining-rule-efficiency">Human Efficiency (× Dwarf Gross)</label>
              <input
                id="mining-rule-efficiency"
                type="number"
                min={0.4}
                max={1.0}
                step={0.05}
                className="num-input"
                value={rules.humanGrossMultiplier}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value);
                  if (Number.isFinite(val) && val > 0 && val <= 1.5) {
                    patch({ humanGrossMultiplier: Math.round(val * 100) / 100 });
                  }
                }}
              />
            </div>

            <div className="field-block">
              <label htmlFor="mining-rule-seasonal-cap">Seasonal Ag Cap Slot</label>
              <select
                id="mining-rule-seasonal-cap"
                className="select-input"
                value={String(rules.seasonalAgCapSlot)}
                onChange={(e) =>
                  patch({ seasonalAgCapSlot: e.target.value === '0.5' ? 0.5 : 1.0 })
                }
              >
                <option value="1">1.0 slot / family (Default)</option>
                <option value="0.5">0.5 slot / family (Dense upland valleys)</option>
              </select>
            </div>
          </div>

          {/* Dial 3: Default Bergrecht charter tier */}
          <div className="field-block">
            <label htmlFor="mining-rule-default-tier">Default Human Mine Charter Tier</label>
            <select
              id="mining-rule-default-tier"
              className="select-input"
              value={rules.defaultCharterTierMode}
              onChange={(e) =>
                patch({ defaultCharterTierMode: e.target.value as DefaultCharterTierMode })
              }
            >
              <option value="split_t2_t3">
                Split Defaults (Tier 2 Iron/Copper/Stone · Tier 3 Silver/Gold/Gems/Salt)
              </option>
              <option value="all_t1">Tier 1 Direct Control everywhere until chartered</option>
            </select>
          </div>

          {/* Dial 4: Crown Bergregal Royalty Preset w/ Clear Inline Descriptions */}
          <div className="field-block">
            <label htmlFor="mining-rule-bergregal-preset">
              Crown Bergregal Royalty Split (Tier 3 / Tier 4)
            </label>
            <select
              id="mining-rule-bergregal-preset"
              className="select-input"
              value={rules.bergregalPreset}
              onChange={(e) => handleSelectPreset(e.target.value as BergregalPresetId)}
            >
              {BERGREGAL_PRESET_CATALOG.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
              <option value="custom">Custom Royalty Rates…</option>
            </select>
            <div className="field-hint" style={{ marginTop: 4 }}>
              {BERGREGAL_PRESET_CATALOG.map((preset) => (
                <div
                  key={preset.id}
                  style={{
                    marginBottom: 4,
                    opacity: rules.bergregalPreset === preset.id ? 1 : 0.72,
                  }}
                >
                  <strong>{preset.id === 'saxon_german' ? 'Saxon/German:' : 'Bohemian 1300:'}</strong>{' '}
                  {preset.description}
                </div>
              ))}
            </div>
          </div>

          {rules.bergregalPreset === 'custom' && (
            <div className="two-col-inputs">
              <div className="field-block">
                <label htmlFor="mining-rule-zehnt">Zehnt (% gross)</label>
                <input
                  id="mining-rule-zehnt"
                  type="number"
                  min={0}
                  max={50}
                  step={0.5}
                  className="num-input"
                  value={Math.round(rules.zehntRate * 1000) / 10}
                  onChange={(e) => {
                    const val = Number.parseFloat(e.target.value);
                    if (Number.isFinite(val)) {
                      patch({ zehntRate: Math.max(0, Math.min(1, val / 100)) });
                    }
                  }}
                />
              </div>
              <div className="field-block">
                <label htmlFor="mining-rule-mint">Mint Preemption (% Ag/El/Au)</label>
                <input
                  id="mining-rule-mint"
                  type="number"
                  min={0}
                  max={50}
                  step={0.5}
                  className="num-input"
                  value={Math.round(rules.mintPreemptionRate * 1000) / 10}
                  onChange={(e) => {
                    const val = Number.parseFloat(e.target.value);
                    if (Number.isFinite(val)) {
                      patch({ mintPreemptionRate: Math.max(0, Math.min(1, val / 100)) });
                    }
                  }}
                />
              </div>
            </div>
          )}

          {/* Dial 5: Quarry Transport Friction */}
          <label className="toggle-row" htmlFor="mining-rule-quarry-friction">
            <span>
              Quarry transport friction (−50% landlocked Std Stone / −2 gp Prized unless river/sea
              or ≤ 24 mi from Town/Castle build)
            </span>
            <input
              id="mining-rule-quarry-friction"
              type="checkbox"
              checked={rules.enableQuarryTransportFriction}
              onChange={(e) => patch({ enableQuarryTransportFriction: e.target.checked })}
            />
          </label>

          {/* Dial 7: Timeline-Aware Human Hydraulic Tech */}
          <label className="toggle-row" htmlFor="mining-rule-human-hydraulic">
            <span>
              Human water-powered blast furnaces &amp; stamp-mills unlocked in timeline (+2 gp FT /
              +1 gp Seasonal; off caps humans at +1 gp · Dwarves always have +4 gp)
            </span>
            <input
              id="mining-rule-human-hydraulic"
              type="checkbox"
              checked={rules.humanHydraulicTechUnlocked}
              onChange={(e) => patch({ humanHydraulicTechUnlocked: e.target.checked })}
            />
          </label>

          {/* Dial 6: Woodland Coppice Cap & Despoiling */}
          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="mining-rule-woodland-cap">Woodland Coppice Cap (FT smelters)</label>
              <input
                id="mining-rule-woodland-cap"
                type="number"
                min={0}
                step={25}
                className="num-input"
                value={rules.woodlandSustainableCap}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(val) && val >= 0) {
                    patch({ woodlandSustainableCap: val });
                  }
                }}
              />
            </div>
            <div className="field-block" style={{ justifyContent: 'flex-end' }}>
              <label className="toggle-row" htmlFor="mining-rule-despoiling">
                <span>Track BtA Despoiling</span>
                <input
                  id="mining-rule-despoiling"
                  type="checkbox"
                  checked={rules.enableDespoiling}
                  onChange={(e) => patch({ enableDespoiling: e.target.checked })}
                />
              </label>
            </div>
          </div>

          <label className="toggle-row" htmlFor="mining-rule-bergrecht-enabled">
            <span>Enable Bergrecht Charters (Tiers 1–4; off forces Tier 1 Direct Control)</span>
            <input
              id="mining-rule-bergrecht-enabled"
              type="checkbox"
              checked={rules.enableBergrechtCharters}
              onChange={(e) => patch({ enableBergrechtCharters: e.target.checked })}
            />
          </label>

          <button
            id="reset-mining-rules-btn"
            type="button"
            className="btn btn-xs"
            onClick={() => onChange(createDefaultMiningRules())}
          >
            Reset Mining Defaults
          </button>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. Single Mine / Quarry Editor Card w/ Inspectable Breakdown
// ---------------------------------------------------------------------------

interface MineEditorCardProps {
  mine: MineRecord;
  allMines: readonly MineRecord[];
  isHighlighted: boolean;
  hexLayers: MultiscaleHexLayers;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  rules: MiningRulesConfig;
  onUpdate: (id: string, patch: Partial<MineRecord>) => void;
  onDelete: (id: string) => void;
  onFocus: (mine: MineRecord) => void;
}

export function MineEditorCard({
  mine,
  allMines,
  isHighlighted,
  hexLayers,
  domains,
  territories,
  settlements,
  features,
  baseConfig,
  calibration,
  rules,
  onUpdate,
  onDelete,
  onFocus,
}: MineEditorCardProps) {
  const [rollSeedCounter, setRollSeedCounter] = useState(1);
  const depositMeta = MINE_DEPOSIT_BY_ID[mine.depositType];

  const evaluation = useMemo(
    () =>
      evaluateMine(mine, {
        hexLayers,
        domains,
        territories,
        settlements,
        features,
        allMines,
        baseConfig,
        calibration,
        rules,
        resolveHexLandValue: (coord) =>
          evaluateHexLandValue({
            coord,
            resolution: 6,
            hexLayers,
            features,
            baseConfig,
            calibration,
          }),
      }),
    [
      mine,
      hexLayers,
      domains,
      territories,
      settlements,
      features,
      allMines,
      baseConfig,
      calibration,
      rules,
    ],
  );

  const isDwarvenMine = mine.laborRegime === 'dwarf_bta';
  const isHumanMine =
    mine.laborRegime === 'human_seasonal' || mine.laborRegime === 'human_full_time';
  const improvementCap = getIndustrialImprovementCap(mine.laborRegime, rules);

  const territorialDomain = evaluation.territorialDomainId
    ? domains.find((d) => d.id === evaluation.territorialDomainId) ?? null
    : null;

  const handleToggleDwarvenMine = (checked: boolean) => {
    if (checked) {
      onUpdate(mine.id, {
        laborRegime: 'dwarf_bta',
        charterTier: 1,
        sustainableCapacity: Math.max(200, mine.sustainableCapacity),
      });
    } else {
      const nextRegime: MineLaborRegime =
        depositMeta.bergregalScope === 'upper' ? 'human_full_time' : 'human_seasonal';
      onUpdate(mine.id, {
        laborRegime: nextRegime,
        charterTier: getDefaultCharterTierForDeposit(mine.depositType, rules),
        industrialImprovementBonus: Math.min(
          getIndustrialImprovementCap(nextRegime, rules),
          mine.industrialImprovementBonus,
        ),
      });
    }
  };

  const handleDepositChange = (nextDeposit: MineDepositType) => {
    const nextMeta = MINE_DEPOSIT_BY_ID[nextDeposit];
    const nextPatch: Partial<MineRecord> = { depositType: nextDeposit };
    if (mine.laborRegime === 'human_seasonal' && nextMeta.forbidsSeasonal) {
      nextPatch.laborRegime = 'human_full_time';
    }
    if (isHumanMine) {
      nextPatch.charterTier = getDefaultCharterTierForDeposit(nextDeposit, rules);
    }
    onUpdate(mine.id, nextPatch);
  };

  const handleRollCapacity = () => {
    const seed =
      Math.round(mine.x * 31 + mine.y * 17) ^
      (rollSeedCounter * 2654435761) ^
      mine.depositType.length * 997;
    const rolled = rollMineCapacityAndReserves(mine.depositType, mine.laborRegime, seed);
    setRollSeedCounter((c) => c + 1);
    onUpdate(mine.id, {
      sustainableCapacity: rolled.sustainableCapacity,
      depositReserves: rolled.depositReserves,
      initialReserves: rolled.depositReserves,
    });
  };

  return (
    <div
      className={`entity-card${isHighlighted ? ' entity-card--active' : ''}`}
      data-mine-id={mine.id}
    >
      <div className="entity-card-header">
        <span
          className="entity-card-badge"
          style={{
            backgroundColor: depositMeta.color,
            color: '#14171b',
            fontWeight: 700,
          }}
        >
          {isDwarvenMine
            ? 'Dwarf BtA'
            : mine.laborRegime === 'work_gang'
              ? 'Work Gang'
              : `T${evaluation.effectiveCharterTier}`}
        </span>
        <strong className="entity-card-title">{mine.name}</strong>
        <div className="entity-card-actions">
          <button
            type="button"
            className="btn btn-xs"
            title="Center map on this mine/quarry"
            onClick={() => onFocus(mine)}
          >
            Focus
          </button>
          <button
            type="button"
            className="btn btn-xs btn-subtle-danger"
            title="Remove mine/quarry"
            aria-label={`Delete mine ${mine.name}`}
            onClick={() => onDelete(mine.id)}
          >
            ×
          </button>
        </div>
      </div>

      <div className="field-block">
        <label htmlFor={`mine-name-${mine.id}`}>Mine / Quarry name</label>
        <input
          id={`mine-name-${mine.id}`}
          type="text"
          className="text-input"
          value={mine.name}
          onChange={(e) => onUpdate(mine.id, { name: e.target.value })}
        />
      </div>

      <div className="field-block">
        <label htmlFor={`mine-deposit-${mine.id}`}>Mineral / Stone deposit</label>
        <select
          id={`mine-deposit-${mine.id}`}
          className="select-input"
          value={mine.depositType}
          onChange={(e) => handleDepositChange(e.target.value as MineDepositType)}
        >
          {MINE_DEPOSIT_CATALOG.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label} (Human FT {d.humanFtLrBaseGp} / Seas {d.humanSeasLrBaseGp} · Dwarf{' '}
              {d.dwarfLrGp} gp)
            </option>
          ))}
        </select>
      </div>

      {/* Independent Per-Mine Dwarven Checkbox (distinct from DomainRecord.isDwarvenDomain!) */}
      <label className="toggle-row" htmlFor={`mine-dwarven-${mine.id}`}>
        <span>Dwarven Mine (Invited / Vault Dwarves — BtA rules)</span>
        <input
          id={`mine-dwarven-${mine.id}`}
          type="checkbox"
          checked={isDwarvenMine}
          onChange={(e) => handleToggleDwarvenMine(e.target.checked)}
        />
      </label>

      <div className="field-block">
        <label htmlFor={`mine-regime-${mine.id}`}>Labor regime</label>
        <select
          id={`mine-regime-${mine.id}`}
          className="select-input"
          value={mine.laborRegime}
          onChange={(e) => {
            const nextRegime = e.target.value as MineLaborRegime;
            onUpdate(mine.id, {
              laborRegime: nextRegime,
              industrialImprovementBonus: Math.min(
                getIndustrialImprovementCap(nextRegime, rules),
                mine.industrialImprovementBonus,
              ),
            });
          }}
        >
          {MINE_LABOR_REGIME_CATALOG.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </div>

      {isHumanMine && rules.enableBergrechtCharters && (
        <div className="field-block">
          <label htmlFor={`mine-tier-${mine.id}`}>Bergrecht Charter Tier</label>
          <select
            id={`mine-tier-${mine.id}`}
            className="select-input"
            value={mine.charterTier}
            onChange={(e) =>
              onUpdate(mine.id, {
                charterTier: Number(e.target.value) as BergrechtCharterTier,
              })
            }
          >
            {BERGRECHT_CHARTER_CATALOG.map((c) => (
              <option key={c.tier} value={c.tier}>
                {c.label}
              </option>
            ))}
          </select>
          <p className="field-hint">
            {BERGRECHT_CHARTER_BY_TIER[mine.charterTier].description}
          </p>
        </div>
      )}

      <div className="two-col-inputs">
        <div className="field-block">
          <label htmlFor={`mine-fam-${mine.id}`}>
            {mine.laborRegime === 'work_gang' ? 'Work gangs' : 'Assigned families'}
          </label>
          <input
            id={`mine-fam-${mine.id}`}
            type="number"
            min={0}
            step={10}
            className="num-input"
            value={mine.assignedFamilies}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              onUpdate(mine.id, { assignedFamilies: Number.isFinite(v) ? Math.max(0, v) : 0 });
            }}
          />
        </div>

        <div className="field-block">
          <div className="field-label-row">
            <label htmlFor={`mine-cap-${mine.id}`}>Sustainable cap</label>
            <button
              type="button"
              className="btn btn-xs"
              title="Seeded BtA Table 5 capacity & reserves roll"
              onClick={handleRollCapacity}
            >
              Roll
            </button>
          </div>
          <input
            id={`mine-cap-${mine.id}`}
            type="number"
            min={0}
            step={50}
            className="num-input"
            value={mine.sustainableCapacity}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              onUpdate(mine.id, {
                sustainableCapacity: Number.isFinite(v) ? Math.max(0, v) : 0,
              });
            }}
          />
        </div>
      </div>

      <div className="two-col-inputs">
        <div className="field-block">
          <label htmlFor={`mine-reserves-${mine.id}`}>Reserves (fam-mo)</label>
          <input
            id={`mine-reserves-${mine.id}`}
            type="number"
            min={0}
            step={1000}
            className="num-input"
            value={mine.depositReserves}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              const next = Number.isFinite(v) ? Math.max(0, v) : 0;
              onUpdate(mine.id, {
                depositReserves: next,
                initialReserves: Math.max(mine.initialReserves, next),
              });
            }}
          />
        </div>

        <div className="field-block">
          <label htmlFor={`mine-imp-${mine.id}`}>
            Industrial Impr. (+0..+{improvementCap} gp)
          </label>
          <input
            id={`mine-imp-${mine.id}`}
            type="number"
            min={0}
            max={improvementCap}
            step={1}
            className="num-input"
            disabled={improvementCap === 0}
            value={mine.industrialImprovementBonus}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              onUpdate(mine.id, {
                industrialImprovementBonus: Number.isFinite(v)
                  ? Math.max(0, Math.min(improvementCap, v))
                  : 0,
              });
            }}
          />
        </div>
      </div>

      {/* Authority & Estate Rights Routing (Tier 3 / Tier 4) */}
      {isHumanMine && evaluation.effectiveCharterTier >= 3 && (
        <div className="demo-subbox">
          <span className="field-label">Bergrecht Estate &amp; Royalty Routing</span>

          {depositMeta.isRegalian && domains.length > 0 && (
            <div className="field-block">
              <label htmlFor={`mine-regalian-${mine.id}`}>Crown Bergregal holder (Zehnt/Mint)</label>
              <select
                id={`mine-regalian-${mine.id}`}
                className="select-input"
                value={mine.regalianDomainId ?? 'auto'}
                onChange={(e) =>
                  onUpdate(mine.id, {
                    regalianDomainId: e.target.value === 'auto' ? null : e.target.value,
                  })
                }
              >
                <option value="auto">
                  Territorial Lord ({territorialDomain?.name ?? 'Unclaimed'})
                </option>
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    Crown / Liege: {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field-block">
            <label htmlFor={`mine-surface-${mine.id}`}>
              Surface landowner ({depositMeta.isQuarry ? '25% Quarry Gale' : '4/128 Erbkux'})
            </label>
            <select
              id={`mine-surface-${mine.id}`}
              className="select-input"
              value={mine.surfaceOwnerMode}
              onChange={(e) =>
                onUpdate(mine.id, {
                  surfaceOwnerMode: e.target.value as MineSurfaceOwnerMode,
                })
              }
            >
              <option value="territorial_lord">
                Territorial Hex (splits by hex Church share s)
              </option>
              <option value="church">100% Church / Monastic Estate</option>
              <option value="custom_domain">Custom Secular Domain…</option>
            </select>
          </div>

          {mine.surfaceOwnerMode === 'custom_domain' && domains.length > 0 && (
            <div className="field-block">
              <label htmlFor={`mine-surf-dom-${mine.id}`}>Secular surface owner domain</label>
              <select
                id={`mine-surf-dom-${mine.id}`}
                className="select-input"
                value={mine.surfaceOwnerDomainId ?? ''}
                onChange={(e) =>
                  onUpdate(mine.id, {
                    surfaceOwnerDomainId: e.target.value || null,
                  })
                }
              >
                <option value="">Select domain…</option>
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {evaluation.effectiveCharterTier === 4 && (
            <div className="field-block">
              <label htmlFor={`mine-bergstadt-${mine.id}`}>Linked Freie Bergstadt settlement</label>
              <select
                id={`mine-bergstadt-${mine.id}`}
                className="select-input"
                value={mine.linkedSettlementId ?? ''}
                onChange={(e) =>
                  onUpdate(mine.id, { linkedSettlementId: e.target.value || null })
                }
              >
                <option value="">None linked yet…</option>
                {settlements.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.urbanFamilies.toLocaleString()} urban fam)
                  </option>
                ))}
              </select>
            </div>
          )}

          {depositMeta.isSmelted && (
            <label className="toggle-row" htmlFor={`mine-timber-${mine.id}`}>
              <span>Timber access denied (−1 gp/fam fuel dispute)</span>
              <input
                id={`mine-timber-${mine.id}`}
                type="checkbox"
                checked={mine.timberAccessDenied}
                onChange={(e) => onUpdate(mine.id, { timberAccessDenied: e.target.checked })}
              />
            </label>
          )}
        </div>
      )}

      {depositMeta.isQuarry && (
        <label className="toggle-row" htmlFor={`mine-build-${mine.id}`}>
          <span>Active Stronghold / Cathedral build ≤ 24 mi (waives quarry friction)</span>
          <input
            id={`mine-build-${mine.id}`}
            type="checkbox"
            checked={mine.hasActiveConstructionNearby}
            onChange={(e) => onUpdate(mine.id, { hasActiveConstructionNearby: e.target.checked })}
          />
        </label>
      )}

      {/* Non-destructive GM Manual Net Revenue Override */}
      <div className="field-block">
        <label htmlFor={`mine-override-${mine.id}`}>GM net override (gp/mo, optional)</label>
        <input
          id={`mine-override-${mine.id}`}
          type="number"
          step={10}
          placeholder="Auto-calculated"
          className="num-input"
          value={mine.manualRevenueOverrideGp ?? ''}
          onChange={(e) => {
            const raw = e.target.value.trim();
            if (raw === '') {
              onUpdate(mine.id, { manualRevenueOverrideGp: null });
              return;
            }
            const parsed = Number.parseFloat(raw);
            onUpdate(mine.id, {
              manualRevenueOverrideGp: Number.isFinite(parsed) ? parsed : null,
            });
          }}
        />
      </div>

      {/* Inspectable Breakdown Summary Box */}
      <div className="revenue-summary-box">
        <div className="revenue-summary-row">
          <span>
            Active LR · Ag Slots · Freedom
          </span>
          <span className="mono-value">
            {formatGp(evaluation.effectiveActiveLrGp)} gp · −{formatGp(evaluation.agCapSlotsDeducted)}{' '}
            cap · {evaluation.freedomWeight !== null ? `w=${evaluation.freedomWeight}` : 'N/A'}
          </span>
        </div>
        <div className="revenue-summary-row">
          <span>Territorial Net Cash</span>
          <strong className="mono-value revenue-net">
            {formatGp(evaluation.territorialNetCashGp)} gp/mo
          </strong>
        </div>
        {evaluation.regalianTotalGp > 0 && (
          <div className="revenue-summary-row">
            <span>
              Crown Bergregal (Zehnt {formatGp(evaluation.regalianZehntGp)}
              {evaluation.regalianMintPreemptionGp > 0
                ? ` + Mint ${formatGp(evaluation.regalianMintPreemptionGp)}`
                : ''}
              )
            </span>
            <span className="mono-value">{formatGp(evaluation.regalianTotalGp)} gp</span>
          </div>
        )}
        {evaluation.surfaceErbkuxOrGaleTotalGp > 0 && (
          <div className="revenue-summary-row">
            <span>
              {depositMeta.isQuarry ? 'Quarry Gale' : 'Surface Erbkux'} (Sec{' '}
              {formatGp(evaluation.secularSurfaceErbkuxGp)} · Ch{' '}
              {formatGp(evaluation.churchSurfaceErbkuxGp)})
            </span>
            <span className="mono-value">
              {formatGp(evaluation.surfaceErbkuxOrGaleTotalGp)} gp
            </span>
          </div>
        )}
        {evaluation.privateGewerkenSurplusGp > 0 && (
          <div className="revenue-summary-row">
            <span>Private Miners / Gewerken Surplus</span>
            <span className="mono-value">{formatGp(evaluation.privateGewerkenSurplusGp)} gp</span>
          </div>
        )}
        <div className="revenue-summary-row">
          <span>Total Campaign XP (JJ p. 406)</span>
          <strong className="mono-value">{formatGp(evaluation.totalXpIncomeGp)} gp/mo</strong>
        </div>
        <div className="revenue-formula">{evaluation.formulaSummary}</div>
        {evaluation.warnings.length > 0 && (
          <div className="field-hint" style={{ color: '#e6b86a', marginTop: 4 }}>
            {evaluation.warnings.map((w, idx) => (
              <div key={idx}>⚠ {w}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Hex Mines Section (Inside HexInspectorPanel when a single hex is selected)
// ---------------------------------------------------------------------------

interface HexMinesSectionProps {
  coord: AxialCoord;
  activeResolution: HexResolutionMiles;
  mines: readonly MineRecord[];
  hexLayers: MultiscaleHexLayers;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  rules: MiningRulesConfig;
  selectedEntity: WorldEntityRef | null;
  onAddMineOnHex: (coord: AxialCoord, depositType: MineDepositType) => void;
  onUpdateMine: (id: string, patch: Partial<MineRecord>) => void;
  onDeleteMine: (id: string) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
}

export function HexMinesSection({
  coord,
  activeResolution,
  mines,
  hexLayers,
  domains,
  territories,
  settlements,
  features,
  baseConfig,
  calibration,
  rules,
  selectedEntity,
  onAddMineOnHex,
  onUpdateMine,
  onDeleteMine,
  onFocusEntity,
}: HexMinesSectionProps) {
  const [newDeposit, setNewDeposit] = useState<MineDepositType>('iron');

  const hexMines = useMemo(
    () => getMinesInHex(mines, coord, baseConfig, activeResolution, calibration),
    [mines, coord, baseConfig, activeResolution, calibration],
  );

  return (
    <section className="drawer-section" id="hex-mines-section">
      <div className="field-label-row">
        <h3 className="section-heading">
          Mines &amp; Quarries ({hexMines.length})
        </h3>
      </div>

      <div className="tag-add-row">
        <select
          id="hex-new-mine-deposit"
          className="select-input"
          aria-label="Deposit type for new mine"
          value={newDeposit}
          onChange={(e) => setNewDeposit(e.target.value as MineDepositType)}
        >
          {MINE_DEPOSIT_CATALOG.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
        <button
          id="add-hex-mine-btn"
          type="button"
          className="btn btn-primary"
          onClick={() => onAddMineOnHex(coord, newDeposit)}
        >
          + Add Mine
        </button>
      </div>

      {hexMines.length === 0 ? (
        <p className="field-hint">
          No mines or quarries in hex {formatHexCoord(coord)} ({activeResolution}-mi). Mines anchor
          to exact map coordinates so switching resolution never duplicates or drops them.
        </p>
      ) : (
        <div className="entity-card-stack">
          {hexMines.map((m) => (
            <MineEditorCard
              key={m.id}
              mine={m}
              allMines={mines}
              isHighlighted={selectedEntity?.kind === 'mine' && selectedEntity.id === m.id}
              hexLayers={hexLayers}
              domains={domains}
              territories={territories}
              settlements={settlements}
              features={features}
              baseConfig={baseConfig}
              calibration={calibration}
              rules={rules}
              onUpdate={onUpdateMine}
              onDelete={onDeleteMine}
              onFocus={(target) => onFocusEntity({ kind: 'mine', id: target.id })}
            />
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 4. World Mines Overview Directory (Inside HexInspectorPanel when no hex selected)
// ---------------------------------------------------------------------------

interface MinesOverviewSectionProps {
  mines: readonly MineRecord[];
  showMines: boolean;
  interactionMode: MapInteractionMode;
  activeResolution: HexResolutionMiles;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  onToggleShowMines: (show: boolean) => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onSelectEntity: (entity: WorldEntityRef) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
}

export function MinesOverviewSection({
  mines,
  showMines,
  interactionMode,
  activeResolution,
  baseConfig,
  calibration,
  onToggleShowMines,
  onChangeInteractionMode,
  onSelectEntity,
  onFocusEntity,
}: MinesOverviewSectionProps) {
  const totalAssigned = mines.reduce((sum, m) => sum + m.assignedFamilies, 0);

  return (
    <section className="drawer-section" id="mines-overview-section">
      <div className="field-label-row">
        <h3 className="section-heading">
          Mines &amp; Quarries ({mines.length} · {totalAssigned.toLocaleString()} fam)
        </h3>
        <button
          id="place-mine-mode-btn"
          type="button"
          className={`btn btn-xs${interactionMode === 'place-mine' ? ' btn-toggled' : ''}`}
          onClick={() =>
            onChangeInteractionMode(interactionMode === 'place-mine' ? 'select' : 'place-mine')
          }
        >
          {interactionMode === 'place-mine' ? 'Placing…' : '+ Place on Map'}
        </button>
      </div>

      <label className="toggle-row" htmlFor="toggle-show-mines">
        <span>Show mine &amp; quarry markers</span>
        <input
          id="toggle-show-mines"
          type="checkbox"
          checked={showMines}
          onChange={(e) => onToggleShowMines(e.target.checked)}
        />
      </label>

      {mines.length === 0 ? (
        <p className="field-hint">
          No mines or quarries placed yet. Click <em>+ Place on Map</em> or select a hex to add one.
        </p>
      ) : (
        <div id="mine-directory-list" className="entity-directory-list">
          {mines.map((m) => {
            const meta = MINE_DEPOSIT_BY_ID[m.depositType];
            const coord = getEntityHexCoord(m, baseConfig, activeResolution, calibration);
            const badge =
              m.laborRegime === 'dwarf_bta'
                ? 'Dwarf'
                : m.laborRegime === 'work_gang'
                  ? 'Gang'
                  : `T${m.charterTier}`;
            return (
              <button
                key={m.id}
                type="button"
                className="entity-dir-row"
                onClick={() => {
                  onSelectEntity({ kind: 'mine', id: m.id });
                  onFocusEntity({ kind: 'mine', id: m.id });
                }}
              >
                <span className="entity-dir-name">
                  <span
                    className="legend-swatch"
                    style={{ backgroundColor: meta.color, marginRight: 6 }}
                    aria-hidden="true"
                  />
                  {m.name}
                </span>
                <span className="entity-dir-meta">
                  {meta.shortLabel} · {badge} · {m.assignedFamilies} fam · {formatHexCoord(coord)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
