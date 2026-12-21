import { useEffect, useMemo, useState } from 'react';
import { hashFnv1a32 } from '../simulation/prng';
import { DraftNumberInput } from './DraftNumberInput';
import {
  hexKey,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import type { SettlementRecord } from '../campaign/worldEntities';
import {
  hexToImagePoint,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import type { HexHalfSide, HexSplitAxis } from '../geometry/polygonIntersection';
import {
  DOMAIN_CLASSIFICATION_CATALOG,
  findDirectDomainAtPoint,
  formatHexPartLabel,
  type DomainClassification,
  type DomainRecord,
  type DomainTerritoryPiece,
} from '../politics/domains';
import {
  ACKS_II_DEFAULT_GROWTH_LIMITS,
  BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI,
  C1028_DEFAULT_GROWTH_LIMITS,
  CORE_RACE_CATALOG,
  SERFDOM_CATALOG,
  applyRuralFamiliesToDemographics,
  applyRuralProfileTransformToDemographics,
  buildSeedHexDemographicsFromInspection,
  computeFreedomMorale,
  createDefaultHexDemographics,
  createDefaultRaceComposition,
  getBarbarianMaxFamiliesPer6Mi,
  inspectHexDemographics,
  mergeHalfDemographicsIntoWhole,
  normalizeRaceComposition,
  normalizeSerfdomCounts,
  raceCompositionFromCounts,
  raceCountsFromComposition,
  resolveChurchSplit,
  resolveOrSeedHexDemographics,
  serfdomCountsFromShares,
  splitWholeDemographicsToHalves,
  updateProfileRuralFamilies,
  type ChurchShareMode,
  type CustomRaceShare,
  type DemographicRulesConfig,
  type HexDemographics,
  type HexDemographicsInspection,
  type RaceComposition,
  type RoundingMode,
  type RuralDemographicProfile,
  type SerfdomCategory,
  type SerfdomCounts,
} from '../simulation/demographics';
import {
  planHexRuralRedistribution,
  sampleInheritedCell,
  type HexRedistributionMode,
  type HexRuralRedistributionRequest,
} from '../simulation/domainBigBrush';

// ---------------------------------------------------------------------------
// 1. Campaign-Level Demographic Rules Configuration Section
// ---------------------------------------------------------------------------

export interface DemographicRulesSectionProps {
  rules: DemographicRulesConfig;
  onChangeRules: (next: DemographicRulesConfig) => void;
  defaultExpanded?: boolean;
}

export function DemographicRulesSection({
  rules,
  onChangeRules,
  defaultExpanded = false,
}: DemographicRulesSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const isC1028Preset =
    rules.growthLimitsPer6Mi.outlands === C1028_DEFAULT_GROWTH_LIMITS.outlands &&
    rules.growthLimitsPer6Mi.borderlands === C1028_DEFAULT_GROWTH_LIMITS.borderlands &&
    rules.growthLimitsPer6Mi.civilized === C1028_DEFAULT_GROWTH_LIMITS.civilized;

  const isAcksPreset =
    rules.growthLimitsPer6Mi.outlands === ACKS_II_DEFAULT_GROWTH_LIMITS.outlands &&
    rules.growthLimitsPer6Mi.borderlands === ACKS_II_DEFAULT_GROWTH_LIMITS.borderlands &&
    rules.growthLimitsPer6Mi.civilized === ACKS_II_DEFAULT_GROWTH_LIMITS.civilized;

  const patch = (partial: Partial<DemographicRulesConfig>) => {
    onChangeRules({
      ...rules,
      ...partial,
      growthLimitsPer6Mi: partial.growthLimitsPer6Mi
        ? { ...partial.growthLimitsPer6Mi }
        : { ...rules.growthLimitsPer6Mi },
    });
  };

  return (
    <section id="demographic-rules-section" className="drawer-section">
      <div className="field-label-row">
        <h3 className="section-heading">Demographic Rules Config</h3>
        <button
          id="toggle-demo-rules-btn"
          type="button"
          className="btn btn-xs"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Hide' : 'Configure'}
        </button>
      </div>

      {!expanded ? (
        <p className="field-hint">
          Limits: {rules.growthLimitsPer6Mi.outlands}/{rules.growthLimitsPer6Mi.borderlands}/
          {rules.growthLimitsPer6Mi.civilized} fam/6-mi · {rules.personsPerFamily} pers/fam · River
          ×{rules.majorRiverCapMultiplier.toFixed(2)} · Littoral{' '}
          {rules.enableLittoralWaterBonus ? 'On' : 'Off'}
        </p>
      ) : (
        <div className="demo-rules-body">
          <div className="field-block">
            <span className="field-label">Per-6-mi Hex Growth Limits (RULES.md §3.4)</span>
            <div className="button-row">
              <button
                id="preset-c1028-limits-btn"
                type="button"
                className={`btn btn-xs${isC1028Preset ? ' btn-toggled' : ''}`}
                onClick={() =>
                  patch({ growthLimitsPer6Mi: { ...C1028_DEFAULT_GROWTH_LIMITS } })
                }
              >
                C1028 (340/700/1400)
              </button>
              <button
                id="preset-acks-limits-btn"
                type="button"
                className={`btn btn-xs${isAcksPreset ? ' btn-toggled' : ''}`}
                onClick={() =>
                  patch({ growthLimitsPer6Mi: { ...ACKS_II_DEFAULT_GROWTH_LIMITS } })
                }
              >
                ACKS II (185/375/780)
              </button>
            </div>
            <div className="three-col-inputs">
              <div className="field-block">
                <label htmlFor="rules-cap-outlands">Outlands</label>
                <DraftNumberInput
                  id="rules-cap-outlands"
                  min={0}
                  step={10}
                  integer
                  className="num-input"
                  value={rules.growthLimitsPer6Mi.outlands}
                  onCommit={(v) =>
                    patch({
                      growthLimitsPer6Mi: {
                        ...rules.growthLimitsPer6Mi,
                        outlands: v,
                      },
                    })
                  }
                />
              </div>
              <div className="field-block">
                <label htmlFor="rules-cap-borderlands">Borderlands</label>
                <DraftNumberInput
                  id="rules-cap-borderlands"
                  min={0}
                  step={10}
                  integer
                  className="num-input"
                  value={rules.growthLimitsPer6Mi.borderlands}
                  onCommit={(v) =>
                    patch({
                      growthLimitsPer6Mi: {
                        ...rules.growthLimitsPer6Mi,
                        borderlands: v,
                      },
                    })
                  }
                />
              </div>
              <div className="field-block">
                <label htmlFor="rules-cap-civilized">Civilized</label>
                <DraftNumberInput
                  id="rules-cap-civilized"
                  min={0}
                  step={20}
                  integer
                  className="num-input"
                  value={rules.growthLimitsPer6Mi.civilized}
                  onCommit={(v) =>
                    patch({
                      growthLimitsPer6Mi: {
                        ...rules.growthLimitsPer6Mi,
                        civilized: v,
                      },
                    })
                  }
                />
              </div>
            </div>
            <div className="field-block" style={{ marginTop: 6 }}>
              <label htmlFor="rules-cap-barbarian">
                Barbarian Clanhold cap / 6-mi hex (RR p. 353, always Outlands)
              </label>
              <DraftNumberInput
                id="rules-cap-barbarian"
                min={0}
                step={5}
                integer
                className="num-input"
                value={getBarbarianMaxFamiliesPer6Mi(rules)}
                onCommit={(v) =>
                  patch({
                    barbarianMaxFamiliesPer6Mi:
                      v === BARBARIAN_CLANHOLD_MAX_FAMILIES_PER_6MI ? undefined : v,
                  })
                }
              />
            </div>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="rules-persons-per-family">Persons / family</label>
              <DraftNumberInput
                id="rules-persons-per-family"
                min={0.5}
                step={0.5}
                className="num-input"
                value={rules.personsPerFamily}
                onCommit={(v) => patch({ personsPerFamily: v })}
              />
            </div>

            <div className="field-block">
              <label htmlFor="rules-river-mult">River cap multiplier</label>
              <DraftNumberInput
                id="rules-river-mult"
                min={0.1}
                step={0.05}
                className="num-input"
                value={rules.majorRiverCapMultiplier}
                onCommit={(v) => patch({ majorRiverCapMultiplier: v })}
              />
            </div>
          </div>

          <label className="toggle-row" htmlFor="rules-littoral-toggle">
            <span>Littoral water bonus (+1 limit / adj. water hex, RR p. 340)</span>
            <input
              id="rules-littoral-toggle"
              type="checkbox"
              checked={rules.enableLittoralWaterBonus}
              onChange={(e) => patch({ enableLittoralWaterBonus: e.target.checked })}
            />
          </label>

          <div className="field-block">
            <label htmlFor="rules-church-rounding">Church share rounding (RULES.md §4 #4)</label>
            <select
              id="rules-church-rounding"
              className="select-input"
              value={rules.churchRoundingMode}
              onChange={(e) => patch({ churchRoundingMode: e.target.value as RoundingMode })}
            >
              <option value="round">Round nearest (standard)</option>
              <option value="floor">Floor (round down)</option>
              <option value="ceil">Ceiling (round up)</option>
            </select>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="rules-div-cutoff">Non-human diversity %</label>
              <DraftNumberInput
                id="rules-div-cutoff"
                min={0}
                max={100}
                step={1}
                className="num-input"
                value={rules.nonHumanDiversityCutoffPct}
                onCommit={(v) => patch({ nonHumanDiversityCutoffPct: v })}
              />
            </div>

            <div className="field-block">
              <label htmlFor="rules-racial-bonus">Racial trade bonus (gp)</label>
              <DraftNumberInput
                id="rules-racial-bonus"
                min={0}
                step={0.1}
                className="num-input"
                title="Non-stacking single bonus for elven/dwarven settlements OR non-human share >= cutoff (RULES.md §3.6)"
                value={rules.racialTradeBonusGp}
                onCommit={(v) => patch({ racialTradeBonusGp: v })}
              />
            </div>
          </div>

          <label className="toggle-row" htmlFor="rules-div-morale-toggle">
            <span>Cultural diversity morale penalty (−1, JJ p. 404)</span>
            <input
              id="rules-div-morale-toggle"
              type="checkbox"
              checked={rules.enableCulturalDiversityMoralePenalty}
              onChange={(e) =>
                patch({ enableCulturalDiversityMoralePenalty: e.target.checked })
              }
            />
          </label>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. Reusable Racial / Ancestry Composition Editor (Rural & Urban)
// ---------------------------------------------------------------------------

export interface RaceMixEditorProps {
  idPrefix: string;
  composition: RaceComposition | null | undefined;
  totalFamilies?: number;
  onChange: (next: RaceComposition) => void;
  compact?: boolean;
}

export function RaceMixEditor({
  idPrefix,
  composition,
  totalFamilies,
  onChange,
  compact = false,
}: RaceMixEditorProps) {
  const [inputMode, setInputMode] = useState<'pct' | 'counts'>('pct');
  const [newRaceLabel, setNewRaceLabel] = useState('');

  // Derive effective mode so dropping totalFamilies to 0 never traps the editor in hidden 'counts' mode (H-18)
  const effectiveInputMode: 'pct' | 'counts' =
    totalFamilies !== undefined && totalFamilies > 0 ? inputMode : 'pct';

  const normalized = normalizeRaceComposition(composition ?? createDefaultRaceComposition());
  const counts =
    totalFamilies !== undefined ? raceCountsFromComposition(normalized, totalFamilies) : null;
  // Preserve 0% custom races from composition.other so rows stay editable until deleted via × (H-18)
  const rawOther = composition?.other ?? [];
  const normalizedOtherById = new Map((normalized.other ?? []).map((o) => [o.id, o]));
  const otherList: CustomRaceShare[] =
    rawOther.length > 0
      ? rawOther.map((o) => normalizedOtherById.get(o.id) ?? { ...o, pct: 0 })
      : (normalized.other ?? []);

  const preserveOtherEntries = (
    result: RaceComposition,
    sourceOther: readonly CustomRaceShare[],
  ): RaceComposition => {
    if (sourceOther.length === 0) return result;
    const keptOther: CustomRaceShare[] = sourceOther.map((o) => {
      const normalizedMatch = result.other?.find((r) => r.id === o.id);
      return normalizedMatch ?? { ...o, pct: 0 };
    });
    return {
      ...result,
      other: keptOther,
    };
  };

  const handleCorePctCommit = (
    key: 'humans' | 'elves' | 'dwarves' | 'halflings',
    clamped: number,
  ) => {
    const next: RaceComposition = {
      ...normalized,
      [key]: clamped,
      other: otherList.map((o) => ({ ...o })),
    };
    const otherSum =
      (key === 'humans' ? 0 : next.humans) +
      (key === 'elves' ? 0 : next.elves) +
      (key === 'dwarves' ? 0 : next.dwarves) +
      (key === 'halflings' ? 0 : next.halflings) +
      otherList.reduce((acc, o) => acc + o.pct, 0);
    if (key !== 'humans' && clamped + (otherSum - next.humans) <= 100) {
      next.humans = Math.max(0, Math.round((100 - clamped - (otherSum - next.humans)) * 100) / 100);
      onChange(preserveOtherEntries(normalizeRaceComposition(next), otherList));
      return;
    }
    onChange(preserveOtherEntries(normalizeRaceComposition(next), otherList));
  };

  const handleCoreCountCommit = (
    key: 'humans' | 'elves' | 'dwarves' | 'halflings',
    val: number,
  ) => {
    if (!counts) return;
    onChange(
      preserveOtherEntries(
        raceCompositionFromCounts({
          ...counts,
          [key]: val,
        }),
        otherList,
      ),
    );
  };

  const handleOtherPctCommit = (id: string, val: number) => {
    // Only remove custom race entries via the × button; allow 0% while editing (H-18)
    const nextOther: CustomRaceShare[] = otherList.map((o) =>
      o.id === id ? { ...o, pct: val } : { ...o },
    );
    const nonHumanWithoutTarget =
      normalized.elves +
      normalized.dwarves +
      normalized.halflings +
      nextOther.reduce((acc, o) => acc + o.pct, 0);
    const nextHumans =
      nonHumanWithoutTarget <= 100
        ? Math.round((100 - nonHumanWithoutTarget) * 100) / 100
        : normalized.humans;
    const result = normalizeRaceComposition({
      ...normalized,
      humans: nextHumans,
      other: nextOther,
    });
    onChange(preserveOtherEntries(result, nextOther));
  };

  const handleOtherCountCommit = (id: string, val: number) => {
    if (!counts) return;
    const nextOtherCounts = otherList.map((o) => ({
      id: o.id,
      label: o.label,
      count:
        o.id === id
          ? Math.max(0, Math.round(val))
          : counts.other.find((c) => c.id === o.id)?.count ?? 0,
    }));
    onChange(
      preserveOtherEntries(
        raceCompositionFromCounts({
          ...counts,
          other: nextOtherCounts,
        }),
        otherList,
      ),
    );
  };

  const handleAddCustomRace = () => {
    const label = newRaceLabel.trim();
    if (!label) return;
    const asciiSlug = label
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const hasNonAscii = /[^\u0020-\u007e]/.test(label);
    const hashSuffix = hashFnv1a32(label.toLowerCase()).toString(36);
    const slug =
      asciiSlug.length === 0
        ? `custom-${hashSuffix}`
        : hasNonAscii
          ? `${asciiSlug}-${hashSuffix}`
          : asciiSlug;
    if (otherList.some((o) => o.id === slug)) {
      setNewRaceLabel('');
      return;
    }
    const addedPct = 5;
    const nextOther: CustomRaceShare[] = [...otherList, { id: slug, label, pct: addedPct }];
    const nextHumans = Math.max(0, normalized.humans - addedPct);
    onChange(
      normalizeRaceComposition({
        ...normalized,
        humans: nextHumans,
        other: nextOther,
      }),
    );
    setNewRaceLabel('');
  };

  const handleRemoveCustomRace = (id: string) => {
    const removed = otherList.find((o) => o.id === id);
    const nextOther = otherList.filter((o) => o.id !== id);
    onChange(
      normalizeRaceComposition({
        ...normalized,
        humans: normalized.humans + (removed?.pct ?? 0),
        other: nextOther,
      }),
    );
  };

  return (
    <div className={`race-mix-editor${compact ? ' race-mix-editor--compact' : ''}`}>
      <div className="field-label-row">
        <span className="field-label">Racial / Ancestry Mix</span>
        {totalFamilies !== undefined && totalFamilies > 0 && (
          <div className="mini-toggle-group">
            <button
              type="button"
              className={`btn btn-xxs${effectiveInputMode === 'pct' ? ' btn-toggled' : ''}`}
              onClick={() => setInputMode('pct')}
            >
              %
            </button>
            <button
              type="button"
              className={`btn btn-xxs${effectiveInputMode === 'counts' ? ' btn-toggled' : ''}`}
              onClick={() => setInputMode('counts')}
            >
              Fam
            </button>
          </div>
        )}
      </div>

      {/* Stacked proportion bar */}
      <div className="stacked-bar" aria-hidden="true">
        {CORE_RACE_CATALOG.map((race) => {
          const pct = normalized[race.id];
          if (pct <= 0) return null;
          return (
            <span
              key={race.id}
              className="stacked-bar-seg"
              style={{ width: `${pct}%`, backgroundColor: race.color }}
              title={`${race.label}: ${pct.toFixed(1)}%`}
            />
          );
        })}
        {otherList.map((entry) => (
          <span
            key={entry.id}
            className="stacked-bar-seg"
            style={{ width: `${entry.pct}%`, backgroundColor: '#9c7cc9' }}
            title={`${entry.label}: ${entry.pct.toFixed(1)}%`}
          />
        ))}
      </div>

      {/* Quick Presets */}
      <div className="preset-chip-row">
        <button
          id={`${idPrefix}-race-preset-human`}
          type="button"
          className="btn btn-xxs"
          onClick={() => onChange(createDefaultRaceComposition())}
        >
          100% Human
        </button>
        <button
          id={`${idPrefix}-race-preset-mixed`}
          type="button"
          className="btn btn-xxs"
          onClick={() =>
            onChange({ humans: 90, elves: 3, dwarves: 5, halflings: 2 })
          }
        >
          90/10 Mixed
        </button>
        <button
          id={`${idPrefix}-race-preset-elf`}
          type="button"
          className="btn btn-xxs"
          onClick={() =>
            onChange({ humans: 0, elves: 100, dwarves: 0, halflings: 0 })
          }
        >
          Elven
        </button>
        <button
          id={`${idPrefix}-race-preset-dwarf`}
          type="button"
          className="btn btn-xxs"
          onClick={() =>
            onChange({ humans: 0, elves: 0, dwarves: 100, halflings: 0 })
          }
        >
          Dwarven
        </button>
      </div>

      <div className="four-col-inputs">
        {CORE_RACE_CATALOG.map((race) => {
          const pctVal = Math.round(normalized[race.id] * 10) / 10;
          const famVal = counts ? counts[race.id] : 0;
          return (
            <div key={race.id} className="field-block">
              <label htmlFor={`${idPrefix}-race-${race.id}`}>
                <span
                  className="race-dot"
                  style={{ backgroundColor: race.color }}
                  aria-hidden="true"
                />
                {race.label}
              </label>
              <DraftNumberInput
                id={`${idPrefix}-race-${race.id}`}
                min={0}
                max={effectiveInputMode === 'pct' ? 100 : undefined}
                step={effectiveInputMode === 'pct' ? 1 : 5}
                integer={effectiveInputMode === 'counts'}
                commitOnValidLive={false}
                className="num-input num-input--xs"
                value={effectiveInputMode === 'pct' ? pctVal : famVal}
                onCommit={(val) =>
                  effectiveInputMode === 'pct'
                    ? handleCorePctCommit(race.id, val)
                    : handleCoreCountCommit(race.id, val)
                }
              />
            </div>
          );
        })}
      </div>

      {otherList.length > 0 && (
        <div className="custom-race-list">
          {otherList.map((entry) => {
            const famVal =
              counts?.other.find((o) => o.id === entry.id)?.count ??
              Math.round((totalFamilies ?? 0) * (entry.pct / 100));
            return (
              <div key={entry.id} className="custom-race-row">
                <span className="custom-race-label">{entry.label}</span>
                <DraftNumberInput
                  min={0}
                  max={effectiveInputMode === 'pct' ? 100 : undefined}
                  step={effectiveInputMode === 'pct' ? 1 : 5}
                  integer={effectiveInputMode === 'counts'}
                  commitOnValidLive={false}
                  className="num-input num-input--xs"
                  aria-label={
                    effectiveInputMode === 'pct'
                      ? `${entry.label} percentage`
                      : `${entry.label} families`
                  }
                  value={
                    effectiveInputMode === 'pct'
                      ? Math.round(entry.pct * 10) / 10
                      : famVal
                  }
                  onCommit={(val) =>
                    effectiveInputMode === 'pct'
                      ? handleOtherPctCommit(entry.id, val)
                      : handleOtherCountCommit(entry.id, val)
                  }
                />
                <span className="muted-inline">
                  {effectiveInputMode === 'pct' ? '%' : 'fam'}
                </span>
                <button
                  type="button"
                  className="btn btn-xxs btn-subtle-danger"
                  aria-label={`Remove ${entry.label}`}
                  onClick={() => handleRemoveCustomRace(entry.id)}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="tag-add-row">
        <input
          id={`${idPrefix}-add-race-input`}
          type="text"
          className="text-input text-input--xs"
          placeholder="Add ancestry (e.g. Gnomes, Orcs)…"
          value={newRaceLabel}
          onChange={(e) => setNewRaceLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddCustomRace();
            }
          }}
        />
        <button
          id={`${idPrefix}-add-race-btn`}
          type="button"
          className="btn btn-xxs"
          disabled={!newRaceLabel.trim()}
          onClick={handleAddCustomRace}
        >
          + Race
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Reusable 4-Category Serfdom Editor (Counts or % / Presets)
// ---------------------------------------------------------------------------

export interface SerfdomEditorProps {
  idPrefix: string;
  title: string;
  targetFamilies: number;
  counts: SerfdomCounts;
  onChange: (next: SerfdomCounts) => void;
}

export function SerfdomEditor({
  idPrefix,
  title,
  targetFamilies,
  counts,
  onChange,
}: SerfdomEditorProps) {
  const [editByPct, setEditByPct] = useState(false);
  const normalized = normalizeSerfdomCounts(counts, targetFamilies);
  const morale = computeFreedomMorale(normalized);

  const handleCountCommit = (cat: SerfdomCategory, clamped: number) => {
    const remainder = Math.max(0, targetFamilies - clamped);
    const others = { ...normalized, [cat]: 0 };
    const othersSum =
      others.full_serf + others.two_thirds_serf + others.one_third_serf + others.freeholder;

    if (othersSum === 0) {
      // Put remainder into full_serf (or freeholder if editing full_serf)
      const fallbackCat: SerfdomCategory = cat === 'full_serf' ? 'freeholder' : 'full_serf';
      onChange({
        full_serf: 0,
        two_thirds_serf: 0,
        one_third_serf: 0,
        freeholder: 0,
        [cat]: clamped,
        [fallbackCat]: remainder,
      });
      return;
    }

    const distributedOthers = normalizeSerfdomCounts(others, remainder);
    onChange({
      ...distributedOthers,
      [cat]: clamped,
    });
  };

  const handlePctCommit = (cat: SerfdomCategory, clampedPct: number) => {
    const remPct = Math.max(0, 100 - clampedPct);
    const others: Record<SerfdomCategory, number> = {
      full_serf: cat === 'full_serf' ? 0 : normalized.full_serf,
      two_thirds_serf: cat === 'two_thirds_serf' ? 0 : normalized.two_thirds_serf,
      one_third_serf: cat === 'one_third_serf' ? 0 : normalized.one_third_serf,
      freeholder: cat === 'freeholder' ? 0 : normalized.freeholder,
    };
    const otherSum =
      others.full_serf + others.two_thirds_serf + others.one_third_serf + others.freeholder;
    const shares: Record<SerfdomCategory, number> = {
      full_serf: 0,
      two_thirds_serf: 0,
      one_third_serf: 0,
      freeholder: 0,
    };
    shares[cat] = clampedPct;
    if (otherSum <= 0) {
      const fallbackCat: SerfdomCategory = cat === 'full_serf' ? 'freeholder' : 'full_serf';
      shares[fallbackCat] = remPct;
    } else {
      for (const k of ['full_serf', 'two_thirds_serf', 'one_third_serf', 'freeholder'] as const) {
        if (k === cat) continue;
        shares[k] = (others[k] / otherSum) * remPct;
      }
    }
    onChange(serfdomCountsFromShares(shares, targetFamilies));
  };

  return (
    <div className="serfdom-editor">
      <div className="field-label-row">
        <span className="field-label">
          {title} ({targetFamilies.toLocaleString()} fam)
        </span>
        <div className="mini-toggle-group">
          <button
            type="button"
            className={`btn btn-xxs${!editByPct ? ' btn-toggled' : ''}`}
            onClick={() => setEditByPct(false)}
          >
            #
          </button>
          <button
            type="button"
            className={`btn btn-xxs${editByPct ? ' btn-toggled' : ''}`}
            onClick={() => setEditByPct(true)}
          >
            %
          </button>
        </div>
      </div>

      {targetFamilies > 0 && (
        <div className="stacked-bar" aria-hidden="true">
          {SERFDOM_CATALOG.map((cat) => {
            const pct = (normalized[cat.id] / targetFamilies) * 100;
            if (pct <= 0) return null;
            return (
              <span
                key={cat.id}
                className="stacked-bar-seg"
                style={{ width: `${pct}%`, backgroundColor: cat.color }}
                title={`${cat.label}: ${normalized[cat.id]} (${pct.toFixed(1)}%)`}
              />
            );
          })}
        </div>
      )}

      <div className="preset-chip-row">
        <button
          id={`${idPrefix}-preset-serf`}
          type="button"
          className="btn btn-xxs"
          disabled={targetFamilies === 0}
          onClick={() =>
            onChange(serfdomCountsFromShares({ full_serf: 100 }, targetFamilies))
          }
        >
          100% Serf
        </button>
        <button
          id={`${idPrefix}-preset-mixed`}
          type="button"
          className="btn btn-xxs"
          disabled={targetFamilies === 0}
          onClick={() =>
            onChange(
              serfdomCountsFromShares({ full_serf: 50, freeholder: 50 }, targetFamilies),
            )
          }
        >
          50/50
        </button>
        <button
          id={`${idPrefix}-preset-one-third`}
          type="button"
          className="btn btn-xxs"
          disabled={targetFamilies === 0}
          onClick={() =>
            onChange(serfdomCountsFromShares({ one_third_serf: 100 }, targetFamilies))
          }
        >
          1/3 Serf (+2)
        </button>
        <button
          id={`${idPrefix}-preset-free`}
          type="button"
          className="btn btn-xxs"
          disabled={targetFamilies === 0}
          onClick={() =>
            onChange(serfdomCountsFromShares({ freeholder: 100 }, targetFamilies))
          }
        >
          100% Free
        </button>
      </div>

      <div className="four-col-inputs">
        {SERFDOM_CATALOG.map((cat) => {
          const val = editByPct
            ? targetFamilies > 0
              ? Math.round((normalized[cat.id] / targetFamilies) * 1000) / 10
              : 0
            : normalized[cat.id];
          return (
            <div key={cat.id} className="field-block">
              <label htmlFor={`${idPrefix}-${cat.id}`}>
                <span
                  className="race-dot"
                  style={{ backgroundColor: cat.color }}
                  aria-hidden="true"
                />
                {cat.shortLabel}
              </label>
              <DraftNumberInput
                id={`${idPrefix}-${cat.id}`}
                min={0}
                max={editByPct ? 100 : targetFamilies}
                step={editByPct ? 5 : 1}
                integer={!editByPct}
                commitOnValidLive={false}
                disabled={targetFamilies === 0}
                className="num-input num-input--xs"
                value={val}
                onCommit={(nextVal) =>
                  editByPct
                    ? handlePctCommit(cat.id, nextVal)
                    : handleCountCommit(cat.id, nextVal)
                }
              />
            </div>
          );
        })}
      </div>

      {targetFamilies > 0 && morale.averageFreedom !== null && (
        <div className="serfdom-micro-readout">
          <span>Freedom: {(morale.averageFreedom * 100).toFixed(1)}%</span>
          <span>
            Sub-morale: <strong>+{morale.moraleModifier}</strong>
          </span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Rural Profile Editor (Whole Hex or Single Customized Half-Hex)
// ---------------------------------------------------------------------------

interface RuralProfileEditorProps {
  idPrefix: string;
  profile: RuralDemographicProfile;
  maxCap: number;
  roundingMode: RoundingMode;
  onChange: (next: RuralDemographicProfile) => void;
}

function RuralProfileEditor({
  idPrefix,
  profile,
  maxCap,
  roundingMode,
  onChange,
}: RuralProfileEditorProps) {
  const split = resolveChurchSplit(profile, roundingMode);

  const handleRuralFamiliesChange = (nextCount: number) => {
    onChange(updateProfileRuralFamilies(profile, nextCount, roundingMode));
  };

  const handleChurchModeChange = (mode: ChurchShareMode) => {
    const next: RuralDemographicProfile = {
      ...profile,
      churchMode: mode,
      churchFamilies: split.churchFamilies,
      churchSharePct: Math.round(split.effectiveChurchSharePct * 10) / 10,
      secularSerfdom: split.secularSerfdom,
      churchSerfdom: split.churchSerfdom,
    };
    onChange(next);
  };

  const handleChurchPctChange = (pct: number) => {
    const clamped = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
    const temp: RuralDemographicProfile = {
      ...profile,
      churchMode: 'percent',
      churchSharePct: clamped,
    };
    const nextSplit = resolveChurchSplit(temp, roundingMode);
    onChange({
      ...temp,
      churchFamilies: nextSplit.churchFamilies,
      secularSerfdom: nextSplit.secularSerfdom,
      churchSerfdom: nextSplit.churchSerfdom,
    });
  };

  const handleChurchFamiliesChange = (count: number) => {
    const clamped = Number.isFinite(count)
      ? Math.min(profile.ruralFamilies, Math.max(0, Math.round(count)))
      : 0;
    const temp: RuralDemographicProfile = {
      ...profile,
      churchMode: 'families',
      churchFamilies: clamped,
    };
    const nextSplit = resolveChurchSplit(temp, roundingMode);
    onChange({
      ...temp,
      churchSharePct: Math.round(nextSplit.effectiveChurchSharePct * 10) / 10,
      secularSerfdom: nextSplit.secularSerfdom,
      churchSerfdom: nextSplit.churchSerfdom,
    });
  };

  return (
    <div className="rural-profile-editor">
      <div className="field-block">
        <div className="field-label-row">
          <label htmlFor={`${idPrefix}-rural-families`}>Rural peasant families</label>
          <span className="mono-badge">
            Cap: {Number.isInteger(maxCap) ? maxCap.toLocaleString() : maxCap.toFixed(1)}
          </span>
        </div>
        <input
          id={`${idPrefix}-rural-families`}
          type="number"
          min={0}
          step={10}
          className="num-input"
          value={profile.ruralFamilies}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            handleRuralFamiliesChange(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
          }}
        />
        {maxCap > 0 && (
          <div className="preset-chip-row">
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
              <button
                key={frac}
                type="button"
                className="btn btn-xxs"
                onClick={() => handleRuralFamiliesChange(Math.round(maxCap * frac))}
              >
                {frac === 0 ? '0' : `${Math.round(frac * 100)}%`}
              </button>
            ))}
          </div>
        )}
        <label className="checkbox-row" style={{ marginTop: 4 }}>
          <input
            id={`${idPrefix}-pin-domain-brush`}
            type="checkbox"
            checked={Boolean(profile.pinnedInDomainBrush)}
            onChange={(e) => {
              const next: RuralDemographicProfile = { ...profile };
              if (e.target.checked) {
                next.pinnedInDomainBrush = true;
              } else {
                delete next.pinnedInDomainBrush;
              }
              onChange(next);
            }}
          />
          <span>Pin hex from domain big-brush edits</span>
        </label>
      </div>

      {/* Ecclesiastical Estate / Church Land Share (RULES.md §3.7) */}
      <div className="demo-subbox">
        <div className="field-label-row">
          <span className="field-label">Church Land Share (Ecclesiastical Estates)</span>
          <div className="mini-toggle-group">
            <button
              id={`${idPrefix}-church-mode-pct`}
              type="button"
              className={`btn btn-xxs${profile.churchMode === 'percent' ? ' btn-toggled' : ''}`}
              onClick={() => handleChurchModeChange('percent')}
            >
              %
            </button>
            <button
              id={`${idPrefix}-church-mode-fam`}
              type="button"
              className={`btn btn-xxs${profile.churchMode === 'families' ? ' btn-toggled' : ''}`}
              onClick={() => handleChurchModeChange('families')}
            >
              Fam
            </button>
          </div>
        </div>

        <div className="two-col-inputs">
          {profile.churchMode === 'percent' ? (
            <div className="field-block">
              <label htmlFor={`${idPrefix}-church-pct`}>Church land %</label>
              <input
                id={`${idPrefix}-church-pct`}
                type="number"
                min={0}
                max={100}
                step={5}
                className="num-input num-input--xs"
                value={profile.churchSharePct}
                onChange={(e) => handleChurchPctChange(Number.parseFloat(e.target.value))}
              />
            </div>
          ) : (
            <div className="field-block">
              <label htmlFor={`${idPrefix}-church-fam`}>Church families</label>
              <input
                id={`${idPrefix}-church-fam`}
                type="number"
                min={0}
                max={profile.ruralFamilies}
                step={5}
                className="num-input num-input--xs"
                value={split.churchFamilies}
                onChange={(e) => handleChurchFamiliesChange(Number.parseInt(e.target.value, 10))}
              />
            </div>
          )}

          <div className="field-block">
            <span className="field-label">Split (no double-count)</span>
            <div className="mono-readout-inline">
              Secular {split.secularFamilies} · Church {split.churchFamilies}
            </div>
          </div>
        </div>
      </div>

      {/* Secular Peasant Serfdom */}
      <SerfdomEditor
        idPrefix={`${idPrefix}-secular`}
        title="Secular-Lord Peasant Serfdom"
        targetFamilies={split.secularFamilies}
        counts={split.secularSerfdom}
        onChange={(nextSerf) =>
          onChange({
            ...profile,
            secularSerfdom: nextSerf,
            churchSerfdom: split.churchSerfdom,
          })
        }
      />

      {/* Church Estate Peasant Serfdom (Independent!) */}
      {split.churchFamilies > 0 && (
        <SerfdomEditor
          idPrefix={`${idPrefix}-church`}
          title="Church Estate Peasant Serfdom"
          targetFamilies={split.churchFamilies}
          counts={split.churchSerfdom}
          onChange={(nextSerf) =>
            onChange({
              ...profile,
              secularSerfdom: split.secularSerfdom,
              churchSerfdom: nextSerf,
            })
          }
        />
      )}

      {/* Racial Composition */}
      <RaceMixEditor
        idPrefix={`${idPrefix}-rural`}
        composition={profile.raceComposition}
        totalFamilies={profile.ruralFamilies}
        onChange={(nextRace) => onChange({ ...profile, raceComposition: nextRace })}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Hex Inspector Demographics Section (Single Hex + Half-Hex + Bulk Edit)
// ---------------------------------------------------------------------------

interface HexFixedDomainRedistributionBoxProps {
  domain: DomainRecord;
  resolution: HexResolutionMiles;
  coord: AxialCoord;
  halfSide: 'whole' | HexHalfSide;
  currentHexRural: number;
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  settlements: readonly SettlementRecord[];
  hexLayers: MultiscaleHexLayers;
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules: DemographicRulesConfig;
  mines?: readonly import('../simulation/miningTypes').MineRecord[];
  miningRules?: import('../simulation/miningTypes').MiningRulesConfig;
  onApply: (request: HexRuralRedistributionRequest) => void;
}

function HexFixedDomainRedistributionBox({
  domain,
  resolution,
  coord,
  halfSide,
  currentHexRural,
  domains,
  territories,
  settlements,
  hexLayers,
  baseConfig,
  calibration,
  demographicRules,
  mines,
  miningRules,
  onApply,
}: HexFixedDomainRedistributionBoxProps) {
  const [enabled, setEnabled] = useState(false);
  const [targetHexRural, setTargetHexRural] = useState<number>(currentHexRural);
  const [mode, setMode] = useState<HexRedistributionMode>('scale_existing');
  const [respectPinned, setRespectPinned] = useState(true);

  useEffect(() => {
    setTargetHexRural(currentHexRural);
  }, [currentHexRural]);

  const request: HexRuralRedistributionRequest = useMemo(
    () => ({
      domainId: domain.id,
      resolution,
      coord,
      halfSide,
      targetHexRuralFamilies: targetHexRural,
      redistributionMode: mode,
      respectPinned,
    }),
    [domain.id, resolution, coord, halfSide, targetHexRural, mode, respectPinned],
  );

  const plan = useMemo(() => {
    if (!enabled) return null;
    return planHexRuralRedistribution({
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
    });
  }, [
    enabled,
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
  ]);

  return (
    <div id="hex-fixed-domain-redistribute-box" className="half-hex-inspector-box">
      <label className="checkbox-row" htmlFor="hex-fix-domain-total-toggle">
        <input
          id="hex-fix-domain-total-toggle"
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            const next = e.target.checked;
            setEnabled(next);
            if (next) setTargetHexRural(currentHexRural);
          }}
        />
        <span>
          Fix <strong>{domain.name}</strong> rural total &amp; redistribute delta to other hexes
        </span>
      </label>

      {enabled && plan && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {!plan.canRedistribute && plan.otherEditableSlotCount === 0 ? (
            <p className="field-hint">{plan.reason}</p>
          ) : (
            <>
              <div className="grid-two-col">
                <div className="field-stack">
                  <label className="field-label" htmlFor="hex-redistribute-target-input">
                    New fam for this hex
                  </label>
                  <input
                    id="hex-redistribute-target-input"
                    type="number"
                    min={0}
                    step={25}
                    className="num-input"
                    value={targetHexRural}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      setTargetHexRural(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
                    }}
                  />
                </div>

                <div className="field-stack">
                  <label className="field-label" htmlFor="hex-redistribute-mode-select">
                    Other hexes
                  </label>
                  <select
                    id="hex-redistribute-mode-select"
                    className="select-input"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as HexRedistributionMode)}
                  >
                    <option value="scale_existing">Scale other hexes</option>
                    <option value="uniform">Uniform (even by hex area)</option>
                    <option value="carrying_capacity">By carrying capacity</option>
                  </select>
                </div>
              </div>

              <label className="checkbox-row" htmlFor="hex-redistribute-respect-pinned">
                <input
                  id="hex-redistribute-respect-pinned"
                  type="checkbox"
                  checked={respectPinned}
                  onChange={(e) => setRespectPinned(e.target.checked)}
                />
                <span>Keep other pinned hexes fixed</span>
              </label>

              {plan.brushPlan && (
                <div id="hex-redistribute-preview" className="revenue-summary-box">
                  <div className="revenue-summary-row">
                    <span>This hex</span>
                    <strong className="mono-value">
                      {plan.currentHexRawRural.toLocaleString()} &rarr;{' '}
                      {plan.targetHexRawRural.toLocaleString()} fam
                    </strong>
                  </div>
                  <div className="revenue-summary-row">
                    <span>{domain.name} total</span>
                    <strong className="mono-value">
                      {plan.fixedDomainRuralTotal.toLocaleString()} &rarr;{' '}
                      {Math.round(plan.brushPlan.plannedRuralTotal).toLocaleString()} fam
                    </strong>
                  </div>
                  <div className="revenue-formula">
                    Redistributes across {plan.otherEditableSlotCount} other editable hex slot
                    {plan.otherEditableSlotCount === 1 ? '' : 's'}. Max without raising domain
                    total: {plan.maxHexRawToKeepFixed.toLocaleString()} fam.
                  </div>
                </div>
              )}

              {!plan.canRedistribute && !plan.exceedsFixedTotal && (
                <div className="demo-warning-box" role="alert">{plan.reason}</div>
              )}
              {plan.exceedsFixedTotal && (
                <div className="demo-warning-box" role="alert">
                  <div>
                    &#9888; {targetHexRural.toLocaleString()} fam exceeds available{' '}
                    {plan.maxHexRawToKeepFixed.toLocaleString()} fam from other unpinned hexes.
                  </div>
                  <button
                    id="hex-redistribute-clamp-btn"
                    type="button"
                    className="btn btn-xxs"
                    style={{ marginTop: 4 }}
                    onClick={() => setTargetHexRural(plan.maxHexRawToKeepFixed)}
                  >
                    Set to max ({plan.maxHexRawToKeepFixed.toLocaleString()} fam)
                  </button>
                </div>
              )}

              <button
                id="hex-redistribute-apply-btn"
                type="button"
                className="btn btn-primary btn-xs"
                disabled={!plan.canRedistribute || plan.exceedsFixedTotal || !plan.brushPlan?.hasAnyChanges}
                onClick={() => onApply(request)}
              >
                Apply &amp; Redistribute ({plan.brushPlan?.changedRuralSlotCount ?? 0} hex
                {(plan.brushPlan?.changedRuralSlotCount ?? 0) === 1 ? '' : 'es'})
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export interface HexDemographicsSectionProps {
  activeResolution: HexResolutionMiles;
  selectedCoords: readonly AxialCoord[];
  hexLayers: MultiscaleHexLayers;
  domains: readonly DomainRecord[];
  domainTerritories: readonly DomainTerritoryPiece[];
  settlements?: readonly SettlementRecord[];
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  demographicRules: DemographicRulesConfig;
  mines?: readonly import('../simulation/miningTypes').MineRecord[];
  miningRules?: import('../simulation/miningTypes').MiningRulesConfig;
  onUpdateSelectedHexes: (updater: (current: HexRecord) => HexRecord) => void;
  onRedistributeHexRuralWithinDomain?: (request: HexRuralRedistributionRequest) => void;
}

export function HexDemographicsSection({
  activeResolution,
  selectedCoords,
  hexLayers,
  domains,
  domainTerritories,
  settlements = [],
  hexGridConfig,
  calibration,
  demographicRules,
  mines,
  miningRules,
  onUpdateSelectedHexes,
  onRedistributeHexRuralWithinDomain,
}: HexDemographicsSectionProps) {
  const activeSingleHexKey =
    selectedCoords.length === 1 && selectedCoords[0]
      ? `${activeResolution}:${hexKey(selectedCoords[0])}`
      : '';
  const [halfTabState, setHalfTabState] = useState<{ hexKey: string; side: HexHalfSide }>({
    hexKey: activeSingleHexKey,
    side: 'negative',
  });
  const activeHalfTab: HexHalfSide =
    halfTabState.hexKey === activeSingleHexKey ? halfTabState.side : 'negative';
  const setActiveHalfTab = (side: HexHalfSide) =>
    setHalfTabState({ hexKey: activeSingleHexKey, side });
  const [bulkFamiliesInput, setBulkFamiliesInput] = useState<string>('200');
  const [bulkChurchPctInput, setBulkChurchPctInput] = useState<string>('10');

  const domainById = useMemo(() => new Map(domains.map((d) => [d.id, d])), [domains]);

  const activeLayer =
    activeResolution === 6
      ? hexLayers.hexes6mi
      : activeResolution === 3
        ? hexLayers.hexes3mi
        : hexLayers.hexes1mi;

  const bulkSummary = useMemo(() => {
    if (selectedCoords.length <= 1) return null;
    let totalRural = 0;
    let totalCap = 0;
    let directDemoCount = 0;
    const inspectionByKey = new Map<string, HexDemographicsInspection>();
    for (const coord of selectedCoords) {
      const key = hexKey(coord);
      if (activeLayer[key]?.demographics != null) {
        directDemoCount += 1;
      }
      const insp = inspectHexDemographics({
        coord,
        resolution: activeResolution,
        hexLayers,
        domains,
        territories: domainTerritories,
        baseConfig: hexGridConfig,
        calibration,
        rules: demographicRules,
        mines,
        miningRules,
      });
      inspectionByKey.set(key, insp);
      totalRural += insp.totalRuralFamilies;
      totalCap += insp.cap.effectiveMaxRuralFamilies;
    }
    return { totalRural, totalCap, directDemoCount, inspectionByKey };
  }, [
    selectedCoords,
    activeLayer,
    activeResolution,
    hexLayers,
    domains,
    domainTerritories,
    hexGridConfig,
    calibration,
    demographicRules,
    mines,
    miningRules,
  ]);

  const singleCoord = selectedCoords.length === 1 ? selectedCoords[0] : null;
  const singleInspection = useMemo(() => {
    if (!singleCoord) return null;
    return inspectHexDemographics({
      coord: singleCoord,
      resolution: activeResolution,
      hexLayers,
      domains,
      territories: domainTerritories,
      baseConfig: hexGridConfig,
      calibration,
      rules: demographicRules,
      mines,
      miningRules,
    });
  }, [
    singleCoord,
    activeResolution,
    hexLayers,
    domains,
    domainTerritories,
    hexGridConfig,
    calibration,
    demographicRules,
    mines,
    miningRules,
  ]);

  if (selectedCoords.length === 0) return null;

  // Bulk Edit Mode (multiple hexes selected)
  if (selectedCoords.length > 1 && bulkSummary) {
    const { totalRural, totalCap, directDemoCount, inspectionByKey } = bulkSummary;

    const applyBulkFamilies = (count: number) => {
      const safeCount = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
      onUpdateSelectedHexes((rec) => {
        const insp = inspectionByKey.get(rec.id);
        const prevDemo = insp
          ? resolveOrSeedHexDemographics(rec.demographics, insp, activeResolution)
          : rec.demographics ??
            createDefaultHexDemographics(0, { explicitOverride: activeResolution < 6 });
        return {
          ...rec,
          demographics: applyRuralFamiliesToDemographics(
            prevDemo,
            safeCount,
            demographicRules.churchRoundingMode,
            { explicitOverride: activeResolution < 6 },
          ),
        };
      });
    };

    const applyBulkProfileTransform = (
      transform: (profile: RuralDemographicProfile) => RuralDemographicProfile,
    ) => {
      onUpdateSelectedHexes((rec) => {
        const insp = inspectionByKey.get(rec.id);
        const prevDemo = insp
          ? resolveOrSeedHexDemographics(rec.demographics, insp, activeResolution)
          : rec.demographics ??
            createDefaultHexDemographics(0, { explicitOverride: activeResolution < 6 });
        return {
          ...rec,
          demographics: applyRuralProfileTransformToDemographics(
            prevDemo,
            transform,
            demographicRules.churchRoundingMode,
            { explicitOverride: activeResolution < 6 },
          ),
        };
      });
    };

    const handleClearBulkDemoOverrides = () => {
      onUpdateSelectedHexes((rec) => ({
        ...rec,
        demographics: undefined,
      }));
    };

    const applyBulkSerfdom = (shares: Partial<Record<SerfdomCategory, number>>) => {
      applyBulkProfileTransform((profile) => {
        const split = resolveChurchSplit(profile, demographicRules.churchRoundingMode);
        return {
          ...profile,
          secularSerfdom: serfdomCountsFromShares(shares, split.secularFamilies),
          churchSerfdom: serfdomCountsFromShares(shares, split.churchFamilies),
        };
      });
    };

    const applyBulkChurchPct = (pct: number) => {
      const clamped = Math.min(100, Math.max(0, pct));
      applyBulkProfileTransform((profile) => {
        const temp: RuralDemographicProfile = {
          ...profile,
          churchMode: 'percent',
          churchSharePct: clamped,
        };
        const split = resolveChurchSplit(temp, demographicRules.churchRoundingMode);
        return {
          ...temp,
          churchFamilies: split.churchFamilies,
          secularSerfdom: split.secularSerfdom,
          churchSerfdom: split.churchSerfdom,
        };
      });
    };

    const applyBulkRacePreset = (raceComposition: RaceComposition) => {
      applyBulkProfileTransform((profile) => ({
        ...profile,
        raceComposition,
      }));
    };

    return (
      <section id="hex-demographics-section" className="drawer-section">
        <div className="field-label-row">
          <h3 className="section-heading">Population · {selectedCoords.length} selected hexes</h3>
          <span className="domain-pill domain-pill--enabled">
            {Math.round(totalRural).toLocaleString()} fam
          </span>
        </div>

        <div className="metrics-summary">
          <span>
            Selected rural pop: <strong>{Math.round(totalRural).toLocaleString()}</strong> /{' '}
            {Math.round(totalCap).toLocaleString()} cap (
            {totalCap > 0 ? `${Math.round((totalRural / totalCap) * 100)}%` : '—'})
          </span>
          <span>
            Est. rural persons:{' '}
            <strong>
              {Math.round(totalRural * demographicRules.personsPerFamily).toLocaleString()}
            </strong>
          </span>
        </div>

        <div className="field-block">
          <label htmlFor="bulk-rural-families-input">Set rural families per hex</label>
          <div className="input-inline">
            <input
              id="bulk-rural-families-input"
              type="number"
              min={0}
              step={25}
              className="num-input"
              value={bulkFamiliesInput}
              onChange={(e) => setBulkFamiliesInput(e.target.value)}
            />
            <button
              id="apply-bulk-rural-families-btn"
              type="button"
              className="btn btn-xs btn-primary"
              onClick={() => applyBulkFamilies(Number.parseInt(bulkFamiliesInput, 10) || 0)}
            >
              Apply
            </button>
          </div>
        </div>

        <div className="field-block">
          <label htmlFor="bulk-church-pct-input">Set church land share (%)</label>
          <div className="input-inline">
            <input
              id="bulk-church-pct-input"
              type="number"
              min={0}
              max={100}
              step={5}
              className="num-input"
              value={bulkChurchPctInput}
              onChange={(e) => setBulkChurchPctInput(e.target.value)}
            />
            <button
              id="apply-bulk-church-pct-btn"
              type="button"
              className="btn btn-xs"
              onClick={() => applyBulkChurchPct(Number.parseFloat(bulkChurchPctInput) || 0)}
            >
              Apply
            </button>
          </div>
        </div>

        <div className="field-block">
          <span className="field-label">Bulk Serfdom Preset</span>
          <div className="preset-chip-row">
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() => applyBulkSerfdom({ full_serf: 100 })}
            >
              100% Serf
            </button>
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() => applyBulkSerfdom({ full_serf: 50, freeholder: 50 })}
            >
              50/50 (+1)
            </button>
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() => applyBulkSerfdom({ one_third_serf: 100 })}
            >
              1/3 Serf (+2)
            </button>
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() => applyBulkSerfdom({ freeholder: 100 })}
            >
              100% Free (+2)
            </button>
          </div>
        </div>

        <div className="field-block">
          <span className="field-label">Bulk Racial Preset</span>
          <div className="preset-chip-row">
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() => applyBulkRacePreset(createDefaultRaceComposition())}
            >
              100% Human
            </button>
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() =>
                applyBulkRacePreset({ humans: 90, elves: 3, dwarves: 5, halflings: 2 })
              }
            >
              90/10 Mixed
            </button>
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() =>
                applyBulkRacePreset({ humans: 0, elves: 100, dwarves: 0, halflings: 0 })
              }
            >
              Elven
            </button>
            <button
              type="button"
              className="btn btn-xxs"
              onClick={() =>
                applyBulkRacePreset({ humans: 0, elves: 0, dwarves: 100, halflings: 0 })
              }
            >
              Dwarven
            </button>
          </div>
        </div>

        {activeResolution < 6 && directDemoCount > 0 && (
          <div className="field-block">
            <button
              id="bulk-clear-demo-override-btn"
              type="button"
              className="btn btn-xs btn-full"
              onClick={handleClearBulkDemoOverrides}
            >
              Restore Inherited Demographics ({directDemoCount})
            </button>
          </div>
        )}
      </section>
    );
  }

  // Single Hex Mode
  const coord = selectedCoords[0]!;
  const inspection = singleInspection!;

  const directRec = activeLayer[hexKey(coord)];
  const hasDirectDemoOverride = activeResolution < 6 && directRec?.demographics != null;
  const inheritedFallbackDemo = buildSeedHexDemographicsFromInspection(inspection, {
    explicitOverride: activeResolution < 6,
  });
  const storedDemo: HexDemographics = directRec?.demographics ?? inheritedFallbackDemo;

  // Detect whether this hex is split into half-hex territory pieces at activeResolution
  const directHalfPieces = domainTerritories.filter(
    (p) =>
      p.resolution === activeResolution &&
      p.q === coord.q &&
      p.r === coord.r &&
      p.part.kind === 'half',
  );
  const firstHalfPiece = directHalfPieces[0];
  const directFullPiece = domainTerritories.find(
    (p) =>
      p.resolution === activeResolution &&
      p.q === coord.q &&
      p.r === coord.r &&
      p.part.kind === 'full',
  );
  const demographicAxis: HexSplitAxis | null = storedDemo.halfOverrides?.axis ??
    (firstHalfPiece?.part.kind === 'half' ? firstHalfPiece.part.axis : null);
  const crossedSplit = firstHalfPiece?.part.kind === 'half' && firstHalfPiece.part.axis !== demographicAxis;
  const ownerForHalf = (side: HexHalfSide) => directFullPiece ?? directHalfPieces.find(
    (p) => p.part.kind === 'half' && p.part.axis === demographicAxis && p.part.side === side,
  );
  const negOwnerPiece = ownerForHalf('negative');
  const posOwnerPiece = ownerForHalf('positive');
  const negOwnerName = negOwnerPiece
    ? domainById.get(negOwnerPiece.domainId)?.name ?? negOwnerPiece.domainId
    : crossedSplit ? 'Crosses ownership boundary' : 'Unclaimed';
  const posOwnerName = posOwnerPiece
    ? domainById.get(posOwnerPiece.domainId)?.name ?? posOwnerPiece.domainId
    : crossedSplit ? 'Crosses ownership boundary' : 'Unclaimed';

  // Resolve owning domain & slot for optional "Fix domain rural total & redistribute" workflow
  let redistributeDomainId: string | null = null;
  let redistributeHalfSide: 'whole' | HexHalfSide = 'whole';
  let redistributeCurrentRural = storedDemo.whole.ruralFamilies;
  if (storedDemo.halfOverrides) {
    redistributeHalfSide = activeHalfTab;
    redistributeCurrentRural = storedDemo.halfOverrides[activeHalfTab].ruralFamilies;
    redistributeDomainId =
      (activeHalfTab === 'negative' ? negOwnerPiece : posOwnerPiece)?.domainId ?? null;
  } else if (directFullPiece) {
    redistributeDomainId = directFullPiece.domainId;
  } else if (
    directHalfPieces.length >= 2 &&
    negOwnerPiece &&
    posOwnerPiece &&
    negOwnerPiece.domainId === posOwnerPiece.domainId
  ) {
    redistributeDomainId = negOwnerPiece.domainId;
  } else if (directHalfPieces.length === 0) {
    const centerPt = hexToImagePoint(
      coord,
      gridConfigForResolution(hexGridConfig, activeResolution),
      calibration,
    );
    const hit = findDirectDomainAtPoint(centerPt, domainTerritories, hexGridConfig, calibration);
    redistributeDomainId = hit?.domainId ?? null;
  }
  const redistributeOwnerDomain = redistributeDomainId
    ? domainById.get(redistributeDomainId) ?? null
    : null;

  const commitDemographics = (updater: (current: HexDemographics) => HexDemographics) => {
    onUpdateSelectedHexes((rec) => {
      const base = resolveOrSeedHexDemographics(rec.demographics, inspection, activeResolution);
      const next = updater(base);
      return {
        ...rec,
        demographics: activeResolution < 6 ? { ...next, explicitOverride: true } : next,
      };
    });
  };

  const handleClearSingleDemoOverride = () => {
    onUpdateSelectedHexes((rec) => ({
      ...rec,
      demographics: undefined,
    }));
  };

  const handleToggleHalfCustomization = (enabled: boolean) => {
    if (!demographicAxis) return;
    if (enabled) {
      const sampled = directRec?.demographics ? null : sampleInheritedCell(
        coord, activeResolution, hexLayers, hexGridConfig, calibration,
        demographicRules.churchRoundingMode, demographicAxis,
      );
      commitDemographics((cur) => ({
        ...cur,
        whole: sampled?.whole ?? cur.whole,
        halfOverrides: sampled?.halfOverrides ?? splitWholeDemographicsToHalves(
          cur.whole,
          demographicAxis,
          demographicRules.churchRoundingMode,
        ),
      }));
    } else {
      commitDemographics((cur) => {
        if (!cur.halfOverrides) return cur;
        const mergedWhole = mergeHalfDemographicsIntoWhole(
          cur.halfOverrides,
          demographicRules.churchRoundingMode,
        );
        return {
          ...cur,
          whole: mergedWhole,
          halfOverrides: null,
        };
      });
    }
  };

  const capPctLabel =
    inspection.capUtilizationPct !== null ? `${Math.round(inspection.capUtilizationPct)}%` : '—';

  return (
    <section id="hex-demographics-section" className="drawer-section">
      <div className="field-label-row">
        <h3 className="section-heading">Local population &amp; serfdom</h3>
        <span
          id="hex-pop-cap-pill"
          className={`domain-pill ${
            inspection.exceedsHexCap
              ? 'domain-pill--danger'
              : inspection.totalRuralFamilies > 0
                ? 'domain-pill--enabled'
                : 'domain-pill--disabled'
          }`}
        >
          {Math.round(inspection.totalRuralFamilies).toLocaleString()} /{' '}
          {Number.isInteger(inspection.cap.effectiveMaxRuralFamilies)
            ? inspection.cap.effectiveMaxRuralFamilies.toLocaleString()
            : inspection.cap.effectiveMaxRuralFamilies.toFixed(1)}{' '}
          ({capPctLabel})
        </span>
      </div>

      {activeResolution < 6 && !hasDirectDemoOverride && (
        <p className="field-hint">
          No local population override. This hex inherits population from coarser hexes where available.
        </p>
      )}
      {hasDirectDemoOverride && (
        <div className="field-label-row">
          <span className="field-hint">
            Direct {activeResolution}-mi demographic override active
          </span>
          <button
            id="clear-demo-override-btn"
            type="button"
            className="btn btn-xxs"
            onClick={handleClearSingleDemoOverride}
          >
            Inherit from parent
          </button>
        </div>
      )}

      {/* Inspectable Carrying Capacity & Override Card */}
      <div className="revenue-summary-box" aria-label="Hex rural carrying capacity breakdown">
        <div className="revenue-summary-row">
          <span>Effective rural families / Est. persons</span>
          <strong id="hex-rural-pop-readout" className="mono-value">
            {Math.round(inspection.totalRuralFamilies).toLocaleString()} fam (~
            {Math.round(inspection.estimatedRuralPersons).toLocaleString()} pers)
          </strong>
        </div>
        <div className="revenue-summary-row">
          <span>
            Max rural cap (
            {inspection.cap.isBarbarianCap
              ? 'barbarian · outlands'
              : inspection.cap.classification}
            ){inspection.cap.isOverridden ? ' *override' : ''}
          </span>
          <strong id="hex-max-cap-readout" className="mono-value">
            {Number.isInteger(inspection.cap.effectiveMaxRuralFamilies)
              ? inspection.cap.effectiveMaxRuralFamilies.toLocaleString()
              : inspection.cap.effectiveMaxRuralFamilies.toFixed(1)}{' '}
            fam
          </strong>
        </div>
        {inspection.cap.isOverridden && (
          <div className="revenue-summary-row">
            <span>Computed base cap</span>
            <span className="mono-value">
              {Number.isInteger(inspection.cap.computedMaxRuralFamilies)
                ? inspection.cap.computedMaxRuralFamilies.toLocaleString()
                : inspection.cap.computedMaxRuralFamilies.toFixed(1)}{' '}
              fam
            </span>
          </div>
        )}
        <div className="revenue-formula">{inspection.cap.formulaSummary}</div>
      </div>

      {inspection.warnings.length > 0 && (
        <div id="hex-demo-warnings" className="demo-warning-box" role="alert">
          {inspection.warnings.map((w, idx) => (
            <div key={idx}>⚠ {w}</div>
          ))}
        </div>
      )}

      {/* Classification Override, GM Max Cap Override & Stage 9 Miner Hook */}
      <div className="three-col-inputs">
        <div className="field-block">
          <label htmlFor="hex-class-override-select">Class cap</label>
          <select
            id="hex-class-override-select"
            className="select-input select-input--compact"
            value={storedDemo.classificationOverride ?? 'auto'}
            onChange={(e) => {
              const val = e.target.value;
              commitDemographics((cur) => ({
                ...cur,
                classificationOverride:
                  val === 'auto' ? null : (val as DomainClassification),
              }));
            }}
          >
            <option value="auto">
              Auto (
              {inspection.cap.isBarbarianCap
                ? 'barbarian · outlands'
                : inspection.cap.classification}
              )
            </option>
            {DOMAIN_CLASSIFICATION_CATALOG.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field-block">
          <label htmlFor="hex-max-cap-override">GM cap override</label>
          <input
            id="hex-max-cap-override"
            type="number"
            min={0}
            step={20}
            placeholder="Auto"
            className="num-input num-input--xs"
            value={storedDemo.maxRuralFamiliesOverride ?? ''}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (raw === '') {
                commitDemographics((cur) => ({ ...cur, maxRuralFamiliesOverride: null }));
                return;
              }
              const parsed = Number.parseInt(raw, 10);
              if (Number.isFinite(parsed) && parsed >= 0) {
                commitDemographics((cur) => ({ ...cur, maxRuralFamiliesOverride: parsed }));
              }
            }}
          />
        </div>

        <div className="field-block">
          <label htmlFor="hex-miner-deduction" title="Reserved Stage 9 hook: miner families deducted 1:1 from agricultural cap">
            Miners (cap −)
          </label>
          <input
            id="hex-miner-deduction"
            type="number"
            min={0}
            step={5}
            className="num-input num-input--xs"
            value={storedDemo.minerFamilies ?? 0}
            onChange={(e) => {
              const parsed = Number.parseInt(e.target.value, 10);
              commitDemographics((cur) => ({
                ...cur,
                minerFamilies: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
              }));
            }}
          />
        </div>
      </div>

      {/* Half-Hex Demographic Override Toggle (visible when hex is split) */}
      {demographicAxis && (
        <div id="half-hex-demo-box" className="half-hex-inspector-box">
          <label className="toggle-row" htmlFor="hex-half-demo-override-toggle">
            <span>Customize each half-hex independently</span>
            <input
              id="hex-half-demo-override-toggle"
              type="checkbox"
              checked={Boolean(storedDemo.halfOverrides)}
              onChange={(e) => handleToggleHalfCustomization(e.target.checked)}
            />
          </label>

          {storedDemo.halfOverrides && (
            <p className="field-hint">
              These population profiles are independent of ownership. Uncheck to merge them
              into one uniform profile. This may change totals under finer overrides.
              {crossedSplit && ' Domain edits skip this hex until the population and ownership splits align.'}
            </p>
          )}
          {!storedDemo.halfOverrides ? (
            <p className="field-hint">
              Default: each half automatically derives <strong>50%</strong> of this hex’s rural
              families ({(inspection.totalRuralFamilies / 2).toFixed(1)} fam) and max pop (
              {(inspection.cap.effectiveMaxRuralFamilies / 2).toFixed(1)} fam):{' '}
              <strong>
                {formatHexPartLabel({
                  kind: 'half',
                  axis: demographicAxis,
                  side: 'negative',
                })}
              </strong>{' '}
              ({negOwnerName}) &amp;{' '}
              <strong>
                {formatHexPartLabel({
                  kind: 'half',
                  axis: demographicAxis,
                  side: 'positive',
                })}
              </strong>{' '}
              ({posOwnerName}).
            </p>
          ) : (
            <div className="segmented-control" role="tablist" aria-label="Half-hex demographic editor">
              <button
                id="half-demo-tab-negative"
                type="button"
                role="tab"
                aria-selected={activeHalfTab === 'negative'}
                aria-controls="half-demo-tabpanel"
                className={`seg-btn${activeHalfTab === 'negative' ? ' is-active' : ''}`}
                onClick={() => setActiveHalfTab('negative')}
              >
                {formatHexPartLabel({
                  kind: 'half',
                  axis: demographicAxis,
                  side: 'negative',
                })}{' '}
                ({storedDemo.halfOverrides.negative.ruralFamilies})
              </button>
              <button
                id="half-demo-tab-positive"
                type="button"
                role="tab"
                aria-selected={activeHalfTab === 'positive'}
                aria-controls="half-demo-tabpanel"
                className={`seg-btn${activeHalfTab === 'positive' ? ' is-active' : ''}`}
                onClick={() => setActiveHalfTab('positive')}
              >
                {formatHexPartLabel({
                  kind: 'half',
                  axis: demographicAxis,
                  side: 'positive',
                })}{' '}
                ({storedDemo.halfOverrides.positive.ruralFamilies})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Active Profile Editor (Whole Hex OR Selected Half-Hex) */}
      {storedDemo.halfOverrides ? (
        <div
          id="half-demo-tabpanel"
          role="tabpanel"
          aria-labelledby={
            activeHalfTab === 'negative' ? 'half-demo-tab-negative' : 'half-demo-tab-positive'
          }
        >
          <p className="field-hint">
            Editing{' '}
            <strong>
              {formatHexPartLabel({
                kind: 'half',
                axis: storedDemo.halfOverrides.axis,
                side: activeHalfTab,
              })}
            </strong>{' '}
            — Owner: <strong>{activeHalfTab === 'negative' ? negOwnerName : posOwnerName}</strong>
          </p>
          <RuralProfileEditor
            idPrefix={`hex-half-${activeHalfTab}`}
            profile={storedDemo.halfOverrides[activeHalfTab]}
            maxCap={
              inspection.halves
                ? inspection.halves[activeHalfTab].halfMaxRuralFamilies
                : inspection.cap.effectiveMaxRuralFamilies / 2
            }
            roundingMode={demographicRules.churchRoundingMode}
            onChange={(nextHalfProfile) =>
              commitDemographics((cur) => {
                if (!cur.halfOverrides) return cur;
                const nextHalfOverrides = {
                  ...cur.halfOverrides,
                  [activeHalfTab]: nextHalfProfile,
                };
                return {
                  ...cur,
                  halfOverrides: nextHalfOverrides,
                  whole: mergeHalfDemographicsIntoWhole(
                    nextHalfOverrides,
                    demographicRules.churchRoundingMode,
                  ),
                };
              })
            }
          />
        </div>
      ) : (
        <RuralProfileEditor
          idPrefix="hex-whole"
          profile={storedDemo.whole}
          maxCap={inspection.cap.effectiveMaxRuralFamilies}
          roundingMode={demographicRules.churchRoundingMode}
          onChange={(nextWhole) =>
            commitDemographics((cur) => ({
              ...cur,
              whole: nextWhole,
            }))
          }
        />
      )}

      {redistributeOwnerDomain && onRedistributeHexRuralWithinDomain && (
        <HexFixedDomainRedistributionBox
          key={`${redistributeOwnerDomain.id}:${activeResolution}:${hexKey(coord)}:${redistributeHalfSide}`}
          domain={redistributeOwnerDomain}
          resolution={activeResolution}
          coord={coord}
          halfSide={redistributeHalfSide}
          currentHexRural={redistributeCurrentRural}
          domains={domains}
          territories={domainTerritories}
          settlements={settlements}
          hexLayers={hexLayers}
          baseConfig={hexGridConfig}
          calibration={calibration}
          demographicRules={demographicRules}
          mines={mines}
          miningRules={miningRules}
          onApply={onRedistributeHexRuralWithinDomain}
        />
      )}

      {/* Inspectable Freedom Morale & Secular Revenue View (RULES.md §3.7) */}
      <div
        id="hex-morale-breakdown-box"
        className="revenue-summary-box"
        aria-label="Freedom morale and secular revenue breakdown"
      >
        <div className="revenue-summary-row">
          <span>Freedom Morale (pooled)</span>
          <strong id="hex-freedom-morale-value" className="mono-value revenue-net">
            {inspection.freedomMorale.moraleModifier === null
              ? 'N/A (0 fam)'
              : `+${inspection.freedomMorale.moraleModifier} (${(
                  (inspection.freedomMorale.averageFreedom ?? 0) * 100
                ).toFixed(1)}%)`}
          </strong>
        </div>
        <div className="revenue-formula">{inspection.freedomMorale.formulaSummary}</div>
        {inspection.churchSplit.churchFamilies > 0 && (
          <div className="revenue-formula">
            Secular rev view (Stage 10): {inspection.churchSplit.secularFamilies} secular peasants
            + {inspection.churchSplit.churchFamilies} church fam counted as freeholders (dues →
            church).
          </div>
        )}
      </div>
    </section>
  );
}
