import { memo, useMemo, useState } from 'react';
import { formatSigned } from '../utils/formatters';
import { DraftNumberInput } from './DraftNumberInput';
import { DOMAIN_COLOR_PALETTE, type DomainRecord } from '../politics/domains';
import {
  CHARACTER_ALIGNMENTS,
  CHARACTER_RACES,
  TITLE_CULTURE_SETS,
  type CharacterAlignment,
  type CharacterRace,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
  type RulerProficiencies,
  type TitleCultureSet,
} from '../politics/politicsTypes';
import {
  getCharismaModifier,
  type FeudalRealmNetwork,
  type RulerSummary,
} from '../politics/rulers';

interface RulersPanelProps {
  rulers: readonly RulerCharacterRecord[];
  domains: readonly DomainRecord[];
  realmNetwork: FeudalRealmNetwork;
  rulerSummaries: ReadonlyMap<string, RulerSummary>;
  politicsRules: PoliticsRulesConfig;
  activeRulerId: string | null;
  onSelectRuler: (id: string | null) => void;
  onCreateRuler: (name: string) => void;
  onUpdateRuler: (id: string, patch: Partial<RulerCharacterRecord>) => void;
  onDeleteRuler: (id: string) => void;
  onChangePoliticsRules: (next: PoliticsRulesConfig) => void;
  onOpenDomain: (domainId: string) => void;
  onClose: () => void;
}

export const RulersPanel = memo(function RulersPanel({
  rulers,
  domains,
  realmNetwork,
  rulerSummaries,
  politicsRules,
  activeRulerId,
  onSelectRuler,
  onCreateRuler,
  onUpdateRuler,
  onDeleteRuler,
  onChangePoliticsRules,
  onOpenDomain,
  onClose,
}: RulersPanelProps) {
  const [newRulerName, setNewRulerName] = useState('');
  const [rulesExpanded, setRulesExpanded] = useState(true);
  const [confirmDeleteRulerId, setConfirmDeleteRulerId] = useState<string | null>(null);

  const effectiveActiveId =
    activeRulerId && rulers.some((r) => r.id === activeRulerId)
      ? activeRulerId
      : (rulers[0]?.id ?? null);
  const activeRuler = rulers.find((r) => r.id === effectiveActiveId) ?? null;
  const activeSummary = activeRuler ? rulerSummaries.get(activeRuler.id) ?? null : null;

  const domainById = useMemo(() => new Map(domains.map((d) => [d.id, d])), [domains]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRulerName.trim();
    if (!trimmed) return;
    onCreateRuler(trimmed);
    setNewRulerName('');
  };

  const patchProf = (patch: Partial<RulerProficiencies>) => {
    if (!activeRuler) return;
    onUpdateRuler(activeRuler.id, {
      proficiencies: { ...activeRuler.proficiencies, ...patch },
    });
  };

  return (
    <aside
      id="rulers-panel"
      className="controls-drawer controls-drawer--wide"
      aria-label="Rulers, Characters, Personal Unions, and Feudal Rules"
    >
      <div className="drawer-header">
        <div>
          <h2 className="drawer-title">Rulers &amp; Feudal Politics</h2>
          <p className="drawer-subtitle">
            Character levels, Charisma, proficiencies &amp; personal unions (RR)
          </p>
        </div>
        <button
          id="close-rulers-panel-btn"
          type="button"
          className="btn-dismiss"
          aria-label="Close Rulers panel"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="drawer-body">
        {/* Create Ruler */}
        <section className="drawer-section">
          <h3 className="section-heading">Ruler Characters ({rulers.length})</h3>
          <form className="inline-input-row" onSubmit={handleCreate}>
            <input
              id="new-ruler-name-input"
              type="text"
              className="text-input"
              placeholder="New ruler name (e.g. Duke Valerian)…"
              value={newRulerName}
              onChange={(e) => setNewRulerName(e.target.value)}
            />
            <button
              id="create-ruler-btn"
              type="submit"
              className="btn btn-primary btn-xs"
              disabled={!newRulerName.trim()}
            >
              + Add
            </button>
          </form>

          {rulers.length > 0 && (
            <div className="mini-entity-list" style={{ marginTop: 8 }}>
              {rulers.map((r) => {
                const sum = rulerSummaries.get(r.id);
                const chaMod = getCharismaModifier(r.charisma, r.charismaModOverride);
                const isSelected = r.id === activeRuler?.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={`mini-entity-pill${isSelected ? ' is-active' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectRuler(r.id)}
                  >
                    <span className="inline-check">
                      <span
                        className="domain-swatch-dot"
                        style={{ backgroundColor: r.color }}
                      />
                      <strong>
                        {r.honorific ? `${r.honorific} ` : ''}
                        {r.name}
                      </strong>
                    </span>
                    <span className="muted-inline">
                      L{r.level} · CHA {formatSigned(chaMod)} ·{' '}
                      {sum?.heldDomainIds.length ?? 0} dom
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Active Ruler Character Sheet & Personal Union Summary */}
        {activeRuler && activeSummary && (
          <>
            <section className="drawer-section">
              <div className="field-label-row">
                <h3 className="section-heading">Character Attributes</h3>
                {confirmDeleteRulerId !== activeRuler.id ? (
                  <button
                    id="delete-ruler-btn"
                    type="button"
                    className="btn btn-xs btn-subtle-danger"
                    onClick={() => setConfirmDeleteRulerId(activeRuler.id)}
                  >
                    Delete Ruler
                  </button>
                ) : (
                  <div className="confirm-row">
                    <button
                      id="confirm-delete-ruler-btn"
                      type="button"
                      className="btn btn-xs btn-danger"
                      onClick={() => {
                        setConfirmDeleteRulerId(null);
                        onDeleteRuler(activeRuler.id);
                      }}
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      onClick={() => setConfirmDeleteRulerId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="ruler-name-input">Name</label>
                  <input
                    id="ruler-name-input"
                    type="text"
                    className="text-input"
                    value={activeRuler.name}
                    onChange={(e) => onUpdateRuler(activeRuler.id, { name: e.target.value })}
                  />
                </div>
                <div className="field-block">
                  <label htmlFor="ruler-honorific-input">Style / Honorific</label>
                  <input
                    id="ruler-honorific-input"
                    type="text"
                    className="text-input"
                    placeholder="e.g. Duke, Baron, Ard-rí"
                    value={activeRuler.honorific}
                    onChange={(e) => onUpdateRuler(activeRuler.id, { honorific: e.target.value })}
                  />
                </div>
              </div>

              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="ruler-dynasty-input">House / Dynasty</label>
                  <input
                    id="ruler-dynasty-input"
                    type="text"
                    className="text-input"
                    placeholder="e.g. House Valerian"
                    value={activeRuler.dynasty}
                    onChange={(e) => onUpdateRuler(activeRuler.id, { dynasty: e.target.value })}
                  />
                </div>
                <div className="field-block">
                  <label htmlFor="ruler-class-input">Class</label>
                  <input
                    id="ruler-class-input"
                    type="text"
                    className="text-input"
                    placeholder="Fighter, Paladin, Vaultguard…"
                    value={activeRuler.characterClass}
                    onChange={(e) =>
                      onUpdateRuler(activeRuler.id, { characterClass: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="ruler-race-select">Race</label>
                  <select
                    id="ruler-race-select"
                    className="select-input"
                    value={activeRuler.race}
                    onChange={(e) =>
                      onUpdateRuler(activeRuler.id, { race: e.target.value as CharacterRace })
                    }
                  >
                    {CHARACTER_RACES.map((rc) => (
                      <option key={rc.id} value={rc.id}>
                        {rc.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-block">
                  <label htmlFor="ruler-alignment-select">Alignment</label>
                  <select
                    id="ruler-alignment-select"
                    className="select-input"
                    value={activeRuler.alignment}
                    onChange={(e) =>
                      onUpdateRuler(activeRuler.id, {
                        alignment: e.target.value as CharacterAlignment,
                      })
                    }
                  >
                    {CHARACTER_ALIGNMENTS.map((al) => (
                      <option key={al.id} value={al.id}>
                        {al.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {activeRuler.race === 'other' && (
                <div className="field-block">
                  <label htmlFor="ruler-custom-race-input">Custom Race Label</label>
                  <input
                    id="ruler-custom-race-input"
                    type="text"
                    className="text-input"
                    placeholder="e.g. Nobiran, Zaharan, Half-Elf…"
                    value={activeRuler.customRaceLabel ?? ''}
                    onChange={(e) =>
                      onUpdateRuler(activeRuler.id, {
                        customRaceLabel: e.target.value.trim() ? e.target.value : undefined,
                      })
                    }
                  />
                </div>
              )}

              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="ruler-level-input">Level (0–14)</label>
                  <input
                    id="ruler-level-input"
                    type="number"
                    min={0}
                    max={14}
                    step={1}
                    className="num-input"
                    value={activeRuler.level}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10);
                      onUpdateRuler(activeRuler.id, {
                        level: Number.isFinite(n) ? Math.max(0, Math.min(14, n)) : 0,
                      });
                    }}
                  />
                </div>
                <div className="field-block">
                  <label htmlFor="ruler-cha-input">
                    Charisma (3–18 · Mod {formatSigned(activeSummary.charismaMod)})
                  </label>
                  <DraftNumberInput
                    id="ruler-cha-input"
                    min={3}
                    max={18}
                    step={1}
                    integer
                    className="num-input"
                    value={activeRuler.charisma}
                    onCommit={(val) => onUpdateRuler(activeRuler.id, { charisma: val })}
                  />
                </div>
              </div>

              <div className="field-block">
                <label htmlFor="ruler-cha-override-input">
                  CHA Modifier Override (optional, blank = RR p. 18 table)
                </label>
                <DraftNumberInput
                  id="ruler-cha-override-input"
                  min={-4}
                  max={4}
                  step={1}
                  integer
                  allowEmpty
                  className="num-input"
                  placeholder={`Auto (${formatSigned(getCharismaModifier(activeRuler.charisma))})`}
                  value={
                    typeof activeRuler.charismaModOverride === 'number'
                      ? activeRuler.charismaModOverride
                      : null
                  }
                  onCommit={(val) =>
                    onUpdateRuler(activeRuler.id, { charismaModOverride: val })
                  }
                  onCommitEmpty={() =>
                    onUpdateRuler(activeRuler.id, { charismaModOverride: null })
                  }
                />
              </div>

              <div className="field-block">
                <span className="field-label">Map Color (Political: Rulers mode)</span>
                <div className="swatch-row" role="radiogroup" aria-label="Ruler map color">
                  {DOMAIN_COLOR_PALETTE.map((c) => {
                    const isActive = activeRuler.color.toLowerCase() === c.toLowerCase();
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        aria-label={`Ruler color ${c}`}
                        className={`color-swatch${isActive ? ' is-active' : ''}`}
                        style={{ backgroundColor: c }}
                        title={c}
                        onClick={() => onUpdateRuler(activeRuler.id, { color: c })}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="field-block">
                <label htmlFor="ruler-notes-input">Character Notes</label>
                <textarea
                  id="ruler-notes-input"
                  className="notes-input"
                  rows={2}
                  placeholder="Feudal oaths, personality, heirs, magic items, political ambitions…"
                  value={activeRuler.notes}
                  onChange={(e) => onUpdateRuler(activeRuler.id, { notes: e.target.value })}
                />
              </div>
            </section>

            {/* Proficiencies & Character Modifiers */}
            <section className="drawer-section">
              <h3 className="section-heading">Proficiencies &amp; Modifiers (RR)</h3>
              <label className="toggle-row" htmlFor="prof-leadership">
                <span>Leadership (+1 max henchman vassals, +1 base morale)</span>
                <input
                  id="prof-leadership"
                  type="checkbox"
                  checked={activeRuler.proficiencies.leadership}
                  onChange={(e) => patchProf({ leadership: e.target.checked })}
                />
              </label>
              <label className="toggle-row" htmlFor="prof-blood-kings">
                <span>Blood of Ancient Kings (+1 loyalty of all vassals, RR p. 166)</span>
                <input
                  id="prof-blood-kings"
                  type="checkbox"
                  checked={activeRuler.proficiencies.bloodOfAncientKings}
                  onChange={(e) => patchProf({ bloodOfAncientKings: e.target.checked })}
                />
              </label>
              <label className="toggle-row" htmlFor="prof-command">
                <span>Command (+2 morale to henchmen &amp; troops, RR p. 108)</span>
                <input
                  id="prof-command"
                  type="checkbox"
                  checked={activeRuler.proficiencies.command}
                  onChange={(e) => patchProf({ command: e.target.checked })}
                />
              </label>
              <label className="toggle-row" htmlFor="prof-diplomacy">
                <span>Diplomacy (+1 parley reaction rolls, RR p. 109)</span>
                <input
                  id="prof-diplomacy"
                  type="checkbox"
                  checked={activeRuler.proficiencies.diplomacy}
                  onChange={(e) => patchProf({ diplomacy: e.target.checked })}
                />
              </label>
              <label className="toggle-row" htmlFor="prof-intimidation">
                <span>Intimidation (+1 threat reaction rolls, RR p. 112)</span>
                <input
                  id="prof-intimidation"
                  type="checkbox"
                  checked={activeRuler.proficiencies.intimidation}
                  onChange={(e) => patchProf({ intimidation: e.target.checked })}
                />
              </label>
              <label className="toggle-row" htmlFor="prof-seduction">
                <span>Seduction (+1 reaction rolls, RR p. 117)</span>
                <input
                  id="prof-seduction"
                  type="checkbox"
                  checked={activeRuler.proficiencies.seduction}
                  onChange={(e) => patchProf({ seduction: e.target.checked })}
                />
              </label>
              <label className="toggle-row" htmlFor="prof-mystic-aura">
                <span>Mystic Aura (+1 awe reaction rolls, stacks, RR p. 115)</span>
                <input
                  id="prof-mystic-aura"
                  type="checkbox"
                  checked={activeRuler.proficiencies.mysticAura}
                  onChange={(e) => patchProf({ mysticAura: e.target.checked })}
                />
              </label>
              <label className="toggle-row" htmlFor="prof-manual-arms">
                <span>Manual of Arms (Inspect &amp; Train troops, RR p. 352)</span>
                <input
                  id="prof-manual-arms"
                  type="checkbox"
                  checked={activeRuler.proficiencies.manualOfArms}
                  onChange={(e) => patchProf({ manualOfArms: e.target.checked })}
                />
              </label>

              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="prof-mil-strat">Military Strategy (0–3)</label>
                  <input
                    id="prof-mil-strat"
                    type="number"
                    min={0}
                    max={3}
                    step={1}
                    className="num-input"
                    value={activeRuler.proficiencies.militaryStrategyRanks}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10);
                      patchProf({
                        militaryStrategyRanks: Number.isFinite(n) ? Math.max(0, Math.min(3, n)) : 0,
                      });
                    }}
                  />
                </div>
                <div className="field-block">
                  <label htmlFor="prof-bargaining">Bargaining (0–3)</label>
                  <input
                    id="prof-bargaining"
                    type="number"
                    min={0}
                    max={3}
                    step={1}
                    className="num-input"
                    value={activeRuler.proficiencies.bargainingRanks}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10);
                      patchProf({
                        bargainingRanks: Number.isFinite(n) ? Math.max(0, Math.min(3, n)) : 0,
                      });
                    }}
                  />
                </div>
              </div>

              <div className="three-col-inputs" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                <div className="field-block">
                  <label htmlFor="ruler-custom-morale">Morale +/-</label>
                  <DraftNumberInput
                    id="ruler-custom-morale"
                    min={-10}
                    max={10}
                    step={1}
                    integer
                    className="num-input"
                    value={activeRuler.customDomainMoraleMod}
                    onCommit={(n) =>
                      onUpdateRuler(activeRuler.id, { customDomainMoraleMod: n })
                    }
                  />
                </div>
                <div className="field-block">
                  <label htmlFor="ruler-custom-loyalty">Loyalty +/-</label>
                  <DraftNumberInput
                    id="ruler-custom-loyalty"
                    min={-10}
                    max={10}
                    step={1}
                    integer
                    className="num-input"
                    value={activeRuler.customVassalLoyaltyMod}
                    onCommit={(n) =>
                      onUpdateRuler(activeRuler.id, { customVassalLoyaltyMod: n })
                    }
                  />
                </div>
                <div className="field-block">
                  <label htmlFor="ruler-custom-vassals">Max Vassals +/-</label>
                  <DraftNumberInput
                    id="ruler-custom-vassals"
                    min={-10}
                    max={20}
                    step={1}
                    integer
                    className="num-input"
                    value={activeRuler.customMaxVassalsMod}
                    onCommit={(n) =>
                      onUpdateRuler(activeRuler.id, { customMaxVassalsMod: n })
                    }
                  />
                </div>
              </div>
            </section>

            {/* Personal Union & Campaign XP Summary */}
            <section className="drawer-section">
              <h3 className="section-heading">Personal Union &amp; Authority</h3>
              <dl className="summary-dl">
                <div className="summary-dl-row">
                  <dt>Held Domains</dt>
                  <dd className="mono-value">
                    {activeSummary.heldDomainIds.length}
                    {activeSummary.highestTitleLabel ? ` (${activeSummary.highestTitleLabel})` : ''}
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Henchman Vassals</dt>
                  <dd className="mono-value">
                    <span className={activeSummary.overHenchmanLimit ? 'ledger-negative' : ''}>
                      {activeSummary.directHenchmanVassalCount} / {activeSummary.maxHenchmanVassals} max
                    </span>
                    {activeSummary.directNonHenchmanVassalCount > 0
                      ? ` (+${activeSummary.directNonHenchmanVassalCount} non-hench)`
                      : ''}
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Resident Families (Direct / Realm)</dt>
                  <dd className="mono-value">
                    {Math.round(activeSummary.directFamiliesTotal).toLocaleString()} /{' '}
                    {Math.round(activeSummary.realmFamiliesTotal).toLocaleString()} fam
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Combined Net / XP Income</dt>
                  <dd className="mono-value">
                    {Math.round(activeSummary.combinedNetMonthlyIncomeGp).toLocaleString()} /{' '}
                    {Math.round(activeSummary.combinedIncomeForXpGp).toLocaleString()} gp
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Personal Authority (RR p. 348)</dt>
                  <dd className="mono-value">
                    <strong>{formatSigned(activeSummary.personalAuthorityMod)}</strong>
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Monthly XP (Thresh {activeSummary.monthlyXpThresholdGp.toLocaleString()})</dt>
                  <dd className="mono-value">
                    +{Math.round(activeSummary.estimatedMonthlyXpEarned).toLocaleString()} XP/mo
                  </dd>
                </div>
              </dl>

              {activeSummary.heldDomainIds.length > 0 && (
                <div className="mini-entity-list" style={{ marginTop: 6 }}>
                  {activeSummary.heldDomainIds.map((domId) => {
                    const dom = domainById.get(domId);
                    const node = realmNetwork.byDomainId.get(domId);
                    if (!dom) return null;
                    return (
                      <button
                        key={dom.id}
                        type="button"
                        className="mini-entity-pill"
                        onClick={() => onOpenDomain(dom.id)}
                      >
                        <span>
                          <strong>{dom.name}</strong> ({node?.effectiveTitleLabel ?? 'Baron'})
                        </span>
                        <span className="muted-inline">
                          {Math.round(node?.directFamilies ?? 0).toLocaleString()} dir fam
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {/* Campaign Politics Rules (including opt-in Elven-under-Human loyalty penalty) */}
        <section className="drawer-section">
          <div className="field-label-row">
            <h3 className="section-heading">Feudal &amp; Allegiance Rules</h3>
            <button
              type="button"
              className="btn btn-xs"
              aria-expanded={rulesExpanded}
              onClick={() => setRulesExpanded((prev) => !prev)}
            >
              {rulesExpanded ? 'Hide' : 'Show'}
            </button>
          </div>
          {rulesExpanded && (
            <div className="fiscal-settings-box">
              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="politics-non-henchman-loyalty">
                    Non-Henchman Vassal Base Loyalty
                  </label>
                  <select
                    id="politics-non-henchman-loyalty"
                    className="select-input"
                    value={politicsRules.nonHenchmanBaseLoyalty}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10);
                      onChangePoliticsRules({
                        ...politicsRules,
                        nonHenchmanBaseLoyalty: Number.isFinite(n)
                          ? Math.max(-4, Math.min(0, n))
                          : -1,
                      });
                    }}
                  >
                    <option value={0}>0 (No penalty)</option>
                    <option value={-1}>−1 (C1028 default)</option>
                    <option value={-2}>−2 (ACKS II RAW · RR p. 347)</option>
                    <option value={-3}>−3</option>
                    <option value={-4}>−4</option>
                  </select>
                </div>

                <div className="field-block">
                  <label
                    htmlFor="politics-distant-vassal-penalty"
                    title="Extra loyalty penalty when a non-henchman vassal is outside trade range of the liege's largest urban settlement (RR p. 347)"
                  >
                    Distant Vassal Penalty (extra)
                  </label>
                  <select
                    id="politics-distant-vassal-penalty"
                    className="select-input"
                    value={politicsRules.distantVassalLoyaltyPenalty}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10);
                      onChangePoliticsRules({
                        ...politicsRules,
                        distantVassalLoyaltyPenalty: Number.isFinite(n)
                          ? Math.max(-4, Math.min(0, n))
                          : -2,
                      });
                    }}
                  >
                    <option value={0}>0 (No distance penalty)</option>
                    <option value={-1}>−1</option>
                    <option value={-2}>−2 (ACKS II RAW default)</option>
                    <option value={-3}>−3</option>
                    <option value={-4}>−4</option>
                  </select>
                </div>
              </div>

              <label className="toggle-row" htmlFor="politics-elven-human-penalty-toggle">
                <span>
                  Optional: Elven vassal loyalty penalty under Human overlord (off by default)
                </span>
                <input
                  id="politics-elven-human-penalty-toggle"
                  type="checkbox"
                  checked={politicsRules.enableElvenUnderHumanLoyaltyPenalty}
                  onChange={(e) =>
                    onChangePoliticsRules({
                      ...politicsRules,
                      enableElvenUnderHumanLoyaltyPenalty: e.target.checked,
                    })
                  }
                />
              </label>

              {politicsRules.enableElvenUnderHumanLoyaltyPenalty && (
                <div className="field-block">
                  <label htmlFor="politics-elven-penalty-val">
                    Elven-under-Human loyalty modifier (−6 to 0)
                  </label>
                  <DraftNumberInput
                    id="politics-elven-penalty-val"
                    min={-6}
                    max={0}
                    step={1}
                    integer
                    className="num-input"
                    value={politicsRules.elvenUnderHumanLoyaltyPenalty}
                    onCommit={(val) =>
                      onChangePoliticsRules({
                        ...politicsRules,
                        elvenUnderHumanLoyaltyPenalty: val,
                      })
                    }
                  />
                </div>
              )}

              <label className="toggle-row" htmlFor="politics-clanhold-morale-toggle">
                <span>Barbarian Clanhold overlord −2 morale on ordinary vassals (RR p. 354)</span>
                <input
                  id="politics-clanhold-morale-toggle"
                  type="checkbox"
                  checked={politicsRules.enableClanholdOverOrdinaryMoralePenalty}
                  onChange={(e) =>
                    onChangePoliticsRules({
                      ...politicsRules,
                      enableClanholdOverOrdinaryMoralePenalty: e.target.checked,
                    })
                  }
                />
              </label>

              <label className="toggle-row" htmlFor="politics-tribute-ineff-toggle">
                <span>Tribute Inefficiency when &gt; 8 direct vassals (RR p. 347)</span>
                <input
                  id="politics-tribute-ineff-toggle"
                  type="checkbox"
                  checked={politicsRules.enableTributeInefficiency}
                  onChange={(e) =>
                    onChangePoliticsRules({
                      ...politicsRules,
                      enableTributeInefficiency: e.target.checked,
                    })
                  }
                />
              </label>

              <div className="two-col-inputs">
                <div className="field-block">
                  <label htmlFor="politics-tribute-rounding">Tribute Formula (RR p. 344)</label>
                  <select
                    id="politics-tribute-rounding"
                    className="select-input"
                    value={politicsRules.tributeRoundingMode}
                    onChange={(e) =>
                      onChangePoliticsRules({
                        ...politicsRules,
                        tributeRoundingMode: e.target.value === 'exact' ? 'exact' : 'nearest_5',
                      })
                    }
                  >
                    <option value="nearest_5">Nearest 5 gp (RR table)</option>
                    <option value="exact">Exact 18 × F^0.6</option>
                  </select>
                </div>

                <div className="field-block">
                  <label htmlFor="politics-title-culture">Title Naming Culture</label>
                  <select
                    id="politics-title-culture"
                    className="select-input"
                    value={politicsRules.titleCultureSet}
                    onChange={(e) =>
                      onChangePoliticsRules({
                        ...politicsRules,
                        titleCultureSet: e.target.value as TitleCultureSet,
                      })
                    }
                  >
                    {TITLE_CULTURE_SETS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
});
