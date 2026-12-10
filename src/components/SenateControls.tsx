import { useState } from 'react';
import {
  DOMAIN_COLOR_PALETTE,
  type DomainRecord,
} from '../politics/domains';
import {
  CHARACTER_ALIGNMENTS,
  SENATE_POLICY_OBJECTIVES_TABLE,
  createDefaultDomainSenateConfig,
  type CharacterAlignment,
  type DomainSenateConfig,
  type RulerCharacterRecord,
  type SenateFactionRecord,
  type SenateSenatorRecord,
} from '../politics/politicsTypes';
import type { DomainRealmNode } from '../politics/rulers';

interface DomainSenateSectionProps {
  domain: DomainRecord;
  realmNode: DomainRealmNode | null;
  allDomains: readonly DomainRecord[];
  rulers: readonly RulerCharacterRecord[];
  currentCampaignYear?: number;
  onUpdateSenate: (nextSenate: DomainSenateConfig | null) => void;
  onSelectDomain?: (domainId: string) => void;
}

export function DomainSenateSection({
  domain,
  realmNode,
  allDomains,
  rulers,
  currentCampaignYear,
  onUpdateSenate,
  onSelectDomain,
}: DomainSenateSectionProps) {
  const senate: DomainSenateConfig =
    domain.senate ?? createDefaultDomainSenateConfig(domain.name);
  const senateSummary = realmNode?.senateSummary ?? null;

  // Inherited senate (when this domain is a vassal inside a liege's Senatorial Republic)
  const inheritedHostId =
    !senate.enabled &&
    realmNode?.senatorialHostDomainId &&
    realmNode.senatorialHostDomainId !== domain.id
      ? realmNode.senatorialHostDomainId
      : null;
  const inheritedHostDomain = inheritedHostId
    ? allDomains.find((d) => d.id === inheritedHostId) ?? null
    : null;

  // Inline faction draft state
  const [newFactionName, setNewFactionName] = useState('');
  const [newFactionAlignment, setNewFactionAlignment] = useState<CharacterAlignment>('lawful');
  const [newFactionAgenda, setNewFactionAgenda] = useState('');
  const [newFactionColor, setNewFactionColor] = useState<string>(
    DOMAIN_COLOR_PALETTE[senate.factions.length % DOMAIN_COLOR_PALETTE.length] ?? '#c9a66b',
  );

  // Inline leading senator draft state
  const [newSenatorName, setNewSenatorName] = useState('');
  const [newSenatorVotes, setNewSenatorVotes] = useState('3');
  const [newSenatorFactionId, setNewSenatorFactionId] = useState('');
  const [newSenatorRulerId, setNewSenatorRulerId] = useState('');
  const [newSenatorDomainId, setNewSenatorDomainId] = useState('');
  const [newSenatorOfficeholder, setNewSenatorOfficeholder] = useState(false);
  const [newSenatorObjective, setNewSenatorObjective] = useState('');

  // Guard against stale draft IDs after domain switch or entity deletion
  const effectiveNewSenatorFactionId = senate.factions.some((f) => f.id === newSenatorFactionId)
    ? newSenatorFactionId
    : '';
  const effectiveNewSenatorRulerId = rulers.some((r) => r.id === newSenatorRulerId)
    ? newSenatorRulerId
    : '';
  const effectiveNewSenatorDomainId = allDomains.some((d) => d.id === newSenatorDomainId)
    ? newSenatorDomainId
    : '';

  const patchSenate = (patch: Partial<DomainSenateConfig>) => {
    onUpdateSenate({
      ...senate,
      ...patch,
    });
  };

  const handleAddFaction = () => {
    const trimmed = newFactionName.trim();
    if (!trimmed) return;
    const id = `fac-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const nextFaction: SenateFactionRecord = {
      id,
      name: trimmed,
      alignment: newFactionAlignment,
      agenda: newFactionAgenda.trim(),
      color: newFactionColor,
    };
    const nextFactions = [...senate.factions, nextFaction];
    patchSenate({ factions: nextFactions });
    setNewFactionName('');
    setNewFactionAgenda('');
    setNewFactionColor(
      DOMAIN_COLOR_PALETTE[nextFactions.length % DOMAIN_COLOR_PALETTE.length] ?? '#c9a66b',
    );
  };

  const handleDeleteFaction = (factionId: string) => {
    patchSenate({
      factions: senate.factions.filter((f) => f.id !== factionId),
      leadingSenators: senate.leadingSenators.map((s) =>
        s.factionId === factionId ? { ...s, factionId: null } : s,
      ),
    });
    if (newSenatorFactionId === factionId) {
      setNewSenatorFactionId('');
    }
  };

  const handleAddSenator = () => {
    const linkedRuler = effectiveNewSenatorRulerId
      ? rulers.find((r) => r.id === effectiveNewSenatorRulerId) ?? null
      : null;
    const trimmed = newSenatorName.trim() || linkedRuler?.name || '';
    if (!trimmed) return;
    const parsedVotes = Number.parseInt(newSenatorVotes, 10);
    const votes =
      Number.isFinite(parsedVotes) && parsedVotes >= 1 ? Math.min(20000, parsedVotes) : 1;
    const id = `sen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const nextSenator: SenateSenatorRecord = {
      id,
      name: trimmed,
      ...(effectiveNewSenatorRulerId ? { rulerId: effectiveNewSenatorRulerId } : {}),
      ...(effectiveNewSenatorDomainId ? { domainId: effectiveNewSenatorDomainId } : {}),
      ...(effectiveNewSenatorFactionId ? { factionId: effectiveNewSenatorFactionId } : {}),
      influenceVotes: votes,
      ...(newSenatorOfficeholder ? { isOfficeholder: true } : {}),
      policyObjectives: newSenatorObjective.trim(),
      notes: '',
    };
    patchSenate({ leadingSenators: [...senate.leadingSenators, nextSenator] });
    setNewSenatorName('');
    setNewSenatorVotes('3');
    setNewSenatorFactionId('');
    setNewSenatorRulerId('');
    setNewSenatorDomainId('');
    setNewSenatorOfficeholder(false);
    setNewSenatorObjective('');
  };

  const handleUpdateSenatorVotes = (senatorId: string, votesRaw: string) => {
    const parsed = Number.parseInt(votesRaw, 10);
    const votes = Number.isFinite(parsed) && parsed >= 1 ? Math.min(20000, parsed) : 1;
    patchSenate({
      leadingSenators: senate.leadingSenators.map((s) =>
        s.id === senatorId ? { ...s, influenceVotes: votes } : s,
      ),
    });
  };

  const handleDeleteSenator = (senatorId: string) => {
    patchSenate({
      leadingSenators: senate.leadingSenators.filter((s) => s.id !== senatorId),
    });
  };

  const statusBadge = senate.enabled
    ? senate.inDispute
      ? { label: 'In Dispute (Suspended)', cls: 'domain-pill--disabled' }
      : { label: 'Active Republic (+1 Morale)', cls: 'domain-pill--enabled' }
    : inheritedHostDomain
      ? realmNode?.senatorialInDispute
        ? { label: `Realm Senate Disputed`, cls: 'domain-pill--disabled' }
        : { label: `In Senatorial Realm (+1)`, cls: 'domain-pill--enabled' }
      : { label: 'No Senate', cls: 'domain-pill--mixed' };

  return (
    <div id="domain-senate-section" className="demo-subbox" style={{ marginTop: 8 }}>
      <div className="field-label-row">
        <span className="field-label">Senatorial Republic / Senate (RR pp. 355–358)</span>
        <span id="domain-senate-status-badge" className={`domain-pill ${statusBadge.cls}`}>
          {statusBadge.label}
        </span>
      </div>

      {inheritedHostDomain && (
        <div className="lv-summary-box" style={{ marginBottom: 6 }}>
          <div className="revenue-summary-row">
            <span>
              Subject to <strong>{inheritedHostDomain.senate?.name ?? 'Realm Senate'}</strong> (
              {inheritedHostDomain.name})
            </span>
            {onSelectDomain && (
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => onSelectDomain(inheritedHostDomain.id)}
              >
                Open Host
              </button>
            )}
          </div>
          <div className="field-hint">
            {realmNode?.senatorialInDispute
              ? 'Realm Senate is currently in dispute (RR p. 358): +1 base morale and +2 non-henchman vassal loyalty are suspended.'
              : 'Active (automated): +1 base domain morale · +2 loyalty for non-henchman vassals. Tabletop GM reference: 1st approved extra duty/mo free · approved militia levies cause no morale loss.'}
          </div>
        </div>
      )}

      <label className="toggle-row" htmlFor="edit-domain-senate-enabled">
        <span>Enable Senate on this Domain / Realm</span>
        <input
          id="edit-domain-senate-enabled"
          type="checkbox"
          checked={senate.enabled}
          onChange={(e) => {
            const enabled = e.target.checked;
            if (enabled) {
              patchSenate({
                enabled: true,
                establishedYear:
                  senate.establishedYear ?? (currentCampaignYear ?? null),
              });
            } else {
              patchSenate({ enabled: false, inDispute: false });
            }
          }}
        />
      </label>

      {senate.enabled && (
        <>
          <label className="toggle-row" htmlFor="edit-domain-senate-dispute">
            <span>In Dispute with Senate (suspends +1 morale &amp; loyalty, RR p. 358)</span>
            <input
              id="edit-domain-senate-dispute"
              type="checkbox"
              checked={senate.inDispute}
              onChange={(e) => patchSenate({ inDispute: e.target.checked })}
            />
          </label>

          <div className="two-col-inputs">
            <label className="field-stack">
              <span className="field-label">Senate / Council Name</span>
              <input
                id="edit-domain-senate-name"
                type="text"
                className="text-input"
                value={senate.name}
                onChange={(e) => patchSenate({ name: e.target.value })}
              />
            </label>

            <label className="field-stack">
              <span className="field-label">Total Seats</span>
              <input
                id="edit-domain-senate-seats"
                type="number"
                min={1}
                max={20000}
                step={1}
                className="num-input"
                value={senate.totalSeats}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  patchSenate({
                    totalSeats: Number.isFinite(v) && v >= 1 ? Math.min(20000, v) : 4,
                  });
                }}
              />
            </label>
          </div>

          <div className="two-col-inputs">
            <label className="field-stack">
              <span className="field-label">Established Year (Optional)</span>
              <input
                id="edit-domain-senate-year"
                type="number"
                className="num-input"
                placeholder="e.g. 1028"
                value={senate.establishedYear ?? ''}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    patchSenate({ establishedYear: null });
                    return;
                  }
                  const parsed = Number.parseInt(raw, 10);
                  if (Number.isFinite(parsed)) {
                    patchSenate({ establishedYear: parsed });
                  }
                }}
              />
            </label>

            <label className="field-stack">
              <span className="field-label">Requirements of Office (RR p. 357)</span>
              <input
                id="edit-domain-senate-reqs"
                type="text"
                className="text-input"
                placeholder="e.g. Count+ or >= 550 families"
                value={senate.requirementsOfOffice}
                onChange={(e) => patchSenate({ requirementsOfOffice: e.target.value })}
              />
            </label>
          </div>

          {/* Live RR p. 356 Power Balance & Guidelines Summary */}
          {senateSummary && (
            <div id="domain-senate-power-summary" className="lv-summary-box">
              <div className="revenue-summary-row">
                <strong>Seat Distribution ({senateSummary.totalSeats} seats)</strong>
                <span className="mono-badge">
                  Leading {senateSummary.leadingSenatorVotes} · Minor{' '}
                  {senateSummary.independentMinorSeats}
                </span>
              </div>
              <div className="field-hint">
                RR p. 356 guideline ({senateSummary.recommendedSizeBracket.label}):{' '}
                <strong>
                  {senateSummary.recommendedSizeBracket.minSeats}–
                  {senateSummary.recommendedSizeBracket.maxSeats} seats
                </strong>{' '}
                · Tier ({senateSummary.characteristics.tier.label}): min L
                {senateSummary.characteristics.minSenatorLevel ?? '?'} ·{' '}
                {senateSummary.characteristics.leadingSenatorsDice} leading ·{' '}
                {senateSummary.characteristics.influenceVotesDice} votes ea.
              </div>
              {senateSummary.seatAllocationInvalid && (
                <div className="field-hint" id="domain-senate-invalid-allocation">
                  <strong>Leadership withheld:</strong> assigned leading votes (
                  {senateSummary.leadingSenatorVotes}) exceed total seats ({senateSummary.totalSeats}).
                </div>
              )}
              {senateSummary.rulingFactionId && (
                <div className="field-hint" id="domain-senate-ruling-faction">
                  <strong>Ruling Faction (&gt;50%):</strong>{' '}
                  {senateSummary.factionTallies.find(
                    (f) => f.factionId === senateSummary.rulingFactionId,
                  )?.name ?? ''}
                </div>
              )}
              {!senateSummary.rulingFactionId && senateSummary.leadingFactionId && (
                <div className="field-hint" id="domain-senate-leading-faction">
                  <strong>Leading Faction (plurality):</strong>{' '}
                  {senateSummary.factionTallies.find(
                    (f) => f.factionId === senateSummary.leadingFactionId,
                  )?.name ?? ''}
                </div>
              )}
              {!senateSummary.rulingFactionId &&
                !senateSummary.leadingFactionId &&
                senateSummary.tiedLeadingFactionIds.length > 1 && (
                  <div className="field-hint" id="domain-senate-tied-factions">
                    <strong>Tied for Plurality:</strong>{' '}
                    {senateSummary.tiedLeadingFactionIds
                      .map(
                        (fid) =>
                          senateSummary.factionTallies.find((f) => f.factionId === fid)?.name ?? fid,
                      )
                      .join(' / ')}
                  </div>
                )}
              <div className="field-hint">
                {senateSummary.benefitsActive
                  ? 'Active (automated): +1 base domain morale across realm · +2 loyalty for non-henchman vassals. Tabletop GM reference (not simulated): 1st senate-approved extra duty/mo free · approved militia levies cause no morale loss.'
                  : 'Benefits suspended while In Dispute with Senate (RR p. 358).'}
              </div>

              {senateSummary.totalSeats > 0 &&
                (senateSummary.factionTallies.length > 0 ||
                  senateSummary.unaffiliatedLeadingVotes > 0 ||
                  senateSummary.independentMinorSeats > 0) && (() => {
                  const barTotal = Math.max(
                    senateSummary.totalSeats,
                    senateSummary.leadingSenatorVotes + senateSummary.independentMinorSeats,
                  );
                  return (
                    <div
                      className="stacked-bar"
                      aria-label="Senate faction seat share"
                      style={{ marginTop: 6 }}
                    >
                      {senateSummary.factionTallies.map((ft) => {
                        const pct = Math.min(100, (ft.votes / barTotal) * 100);
                        if (pct <= 0) return null;
                        return (
                          <span
                            key={ft.factionId}
                            className="stacked-bar-seg"
                            style={{ width: `${pct}%`, backgroundColor: ft.color }}
                            title={`${ft.name}: ${ft.votes} votes (${ft.voteSharePct.toFixed(1)}%)`}
                          />
                        );
                      })}
                      {senateSummary.unaffiliatedLeadingVotes > 0 && (
                        <span
                          className="stacked-bar-seg"
                          style={{
                            width: `${(senateSummary.unaffiliatedLeadingVotes / barTotal) * 100}%`,
                            backgroundColor: '#9aa5b1',
                          }}
                          title={`Unaffiliated Leading Senators: ${senateSummary.unaffiliatedLeadingVotes} votes`}
                        />
                      )}
                      {senateSummary.independentMinorSeats > 0 && (
                        <span
                          className="stacked-bar-seg"
                          style={{
                            width: `${(senateSummary.independentMinorSeats / barTotal) * 100}%`,
                            backgroundColor: '#5c6670',
                          }}
                          title={`Independent Minor Senators: ${senateSummary.independentMinorSeats} seats`}
                        />
                      )}
                    </div>
                  );
                })()}
            </div>
          )}

          {/* Factions CRUD */}
          <div style={{ marginTop: 8 }}>
            <span className="field-label">Political Factions ({senate.factions.length})</span>
            {senate.factions.length > 0 && (
              <div className="mini-entity-list" style={{ marginTop: 4, marginBottom: 6 }}>
                {senate.factions.map((fac) => {
                  const tally = senateSummary?.factionTallies.find(
                    (t) => t.factionId === fac.id,
                  );
                  return (
                    <div
                      key={fac.id}
                      className="mini-entity-pill"
                      style={{ cursor: 'default' }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: '50%',
                            backgroundColor: fac.color,
                            display: 'inline-block',
                            flexShrink: 0,
                          }}
                        />
                        <span>
                          <strong>{fac.name}</strong> ({fac.alignment})
                          {tally
                            ? ` · ${tally.votes}v (${tally.voteSharePct.toFixed(0)}%)${
                                tally.isRulingFaction ? ' ★ Ruling' : ''
                              }`
                            : ''}
                          {fac.agenda ? ` — ${fac.agenda}` : ''}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        aria-label={`Delete faction ${fac.name}`}
                        onClick={() => handleDeleteFaction(fac.id)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="two-col-inputs">
              <input
                id="new-senate-faction-name"
                type="text"
                className="text-input"
                aria-label="New faction name"
                placeholder="New faction name (e.g. Optimates)"
                value={newFactionName}
                onChange={(e) => setNewFactionName(e.target.value)}
              />
              <select
                id="new-senate-faction-align"
                className="select-input"
                aria-label="New faction alignment"
                value={newFactionAlignment}
                onChange={(e) =>
                  setNewFactionAlignment(e.target.value as CharacterAlignment)
                }
              >
                {CHARACTER_ALIGNMENTS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 4, alignItems: 'center' }}>
              <input
                id="new-senate-faction-agenda"
                type="text"
                className="text-input"
                aria-label="New faction agenda"
                placeholder="Faction agenda (optional)"
                value={newFactionAgenda}
                onChange={(e) => setNewFactionAgenda(e.target.value)}
              />
              <input
                id="new-senate-faction-color"
                type="color"
                className="color-input"
                aria-label="Faction color"
                value={newFactionColor}
                onChange={(e) => setNewFactionColor(e.target.value)}
              />
              <button
                id="add-senate-faction-btn"
                type="button"
                className="btn btn-xs btn-secondary"
                disabled={!newFactionName.trim()}
                onClick={handleAddFaction}
              >
                + Faction
              </button>
            </div>
          </div>

          {/* Leading Senators CRUD */}
          <div style={{ marginTop: 10 }}>
            <span className="field-label">
              Leading Senators ({senate.leadingSenators.length})
            </span>
            {senate.leadingSenators.length > 0 && (
              <div className="mini-entity-list" style={{ marginTop: 4, marginBottom: 6 }}>
                {senate.leadingSenators.map((sen) => {
                  const fac = sen.factionId
                    ? senate.factions.find((f) => f.id === sen.factionId) ?? null
                    : null;
                  const linkedDom = sen.domainId
                    ? allDomains.find((d) => d.id === sen.domainId) ?? null
                    : null;
                  return (
                    <div
                      key={sen.id}
                      className="mini-entity-pill"
                      style={{ cursor: 'default', gap: 6 }}
                    >
                      <span style={{ flex: 1 }}>
                        <strong>{sen.name}</strong>
                        {fac ? ` · ${fac.name}` : ' · Independent'}
                        {sen.isOfficeholder ? ' · Office' : ''}
                        {linkedDom ? ` (${linkedDom.name})` : ''}
                        {sen.policyObjectives ? ` — ${sen.policyObjectives}` : ''}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={20000}
                        className="num-input"
                        style={{ width: 58, minHeight: 22, padding: '1px 4px' }}
                        aria-label={`Votes for ${sen.name}`}
                        value={sen.influenceVotes}
                        onChange={(e) => handleUpdateSenatorVotes(sen.id, e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        aria-label={`Delete senator ${sen.name}`}
                        onClick={() => handleDeleteSenator(sen.id)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="two-col-inputs">
              <input
                id="new-senate-senator-name"
                type="text"
                className="text-input"
                aria-label="New senator name"
                placeholder="Senator name (e.g. Ulrand Valerian)"
                value={newSenatorName}
                onChange={(e) => setNewSenatorName(e.target.value)}
              />
              <input
                id="new-senate-senator-votes"
                type="number"
                min={1}
                max={20000}
                className="num-input"
                aria-label="New senator influence votes"
                placeholder="Votes"
                title="Influence Votes controlled by this leading senator (RR p. 356)"
                value={newSenatorVotes}
                onChange={(e) => setNewSenatorVotes(e.target.value)}
              />
            </div>

            <div className="two-col-inputs" style={{ marginTop: 4 }}>
              <select
                id="new-senate-senator-faction"
                className="select-input"
                aria-label="New senator faction"
                value={effectiveNewSenatorFactionId}
                onChange={(e) => setNewSenatorFactionId(e.target.value)}
              >
                <option value="">Independent (No Faction)</option>
                {senate.factions.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>

              <select
                id="new-senate-senator-ruler"
                className="select-input"
                aria-label="Link ruler to new senator"
                value={effectiveNewSenatorRulerId}
                onChange={(e) => {
                  const rid = e.target.value;
                  setNewSenatorRulerId(rid);
                  if (rid && !newSenatorName.trim()) {
                    const r = rulers.find((item) => item.id === rid);
                    if (r) setNewSenatorName(r.name);
                  }
                }}
              >
                <option value="">Link Ruler (Optional)</option>
                {rulers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} (L{r.level})
                  </option>
                ))}
              </select>
            </div>

            <div className="two-col-inputs" style={{ marginTop: 4 }}>
              <select
                id="new-senate-senator-domain"
                className="select-input"
                aria-label="Link domain to new senator"
                value={effectiveNewSenatorDomainId}
                onChange={(e) => setNewSenatorDomainId(e.target.value)}
              >
                <option value="">Link Domain (Optional)</option>
                {allDomains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                id="new-senate-senator-objective-preset"
                className="select-input"
                aria-label="Insert policy objective preset"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    setNewSenatorObjective((prev) =>
                      prev ? `${prev}; ${e.target.value}` : e.target.value,
                    );
                  }
                }}
              >
                <option value="">+ Policy Objective (RR p. 357)…</option>
                {SENATE_POLICY_OBJECTIVES_TABLE.map((obj, idx) => (
                  <option key={idx} value={obj}>
                    {idx + 1}. {obj}
                  </option>
                ))}
              </select>
            </div>

            <input
              id="new-senate-senator-objective"
              type="text"
              className="text-input"
              style={{ marginTop: 4 }}
              aria-label="New senator policy objectives"
              placeholder="Policy objectives (secret until revealed in play)"
              value={newSenatorObjective}
              onChange={(e) => setNewSenatorObjective(e.target.value)}
            />

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: 4,
                gap: 6,
              }}
            >
              <label
                htmlFor="new-senate-senator-office"
                style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}
              >
                <input
                  id="new-senate-senator-office"
                  type="checkbox"
                  checked={newSenatorOfficeholder}
                  onChange={(e) => setNewSenatorOfficeholder(e.target.checked)}
                />
                <span>Officeholder (RR p. 346)</span>
              </label>
              <button
                id="add-senate-senator-btn"
                type="button"
                className="btn btn-xs btn-secondary"
                disabled={!newSenatorName.trim() && !effectiveNewSenatorRulerId}
                onClick={handleAddSenator}
              >
                + Leading Senator
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
