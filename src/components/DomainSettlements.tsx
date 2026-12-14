import { getEffectiveMarketClass, type SettlementRecord } from '../campaign/worldEntities';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { DomainRecord, DomainSummary } from '../politics/domains';
import type { SettlementScope } from './SettlementScope';

interface DomainSettlementsProps {
  domain: DomainRecord;
  summary: DomainSummary;
  settlements: readonly SettlementRecord[];
  onSetSeat: (domainId: string, seatId: string | null) => void;
  onRoster: (scope: SettlementScope) => void;
  onInspect: (ref: WorldEntityRef) => void;
  onFocus: (ref: WorldEntityRef) => void;
}

export function DomainSettlements({
  domain, summary, settlements, onSetSeat, onRoster, onInspect, onFocus,
}: DomainSettlementsProps) {
  const seat = settlements.find((s) => s.id === domain.seatSettlementId);
  const directIds = new Set(summary.directSettlementIds);
  return (
    <section className="control-section" aria-label="Domain settlements" id="domain-settlements-section">
      <div className="action-row">
        <button type="button" className="btn btn-xs"
          onClick={() => onRoster({ kind: 'direct', domainId: domain.id })}>
          Direct settlements ({directIds.size})
        </button>
        <button type="button" className="btn btn-xs"
          onClick={() => onRoster({ kind: 'realm', domainId: domain.id })}>
          Realm settlements
        </button>
      </div>
      {seat && (
        <div className="action-row">
          Seat
          <button type="button" className="btn btn-xs"
            onClick={() => onInspect({ kind: 'settlement', id: seat.id })}>{seat.name}</button>
          <button type="button" className="btn btn-xs"
            onClick={() => onFocus({ kind: 'settlement', id: seat.id })}>Focus seat</button>
        </div>
      )}
      <details>
        <summary>Capital and direct settlements</summary>
        <label className="field-stack">
          <span className="field-label">Capital / Seat Settlement</span>
          <select id="edit-domain-seat-select" className="select-input"
            value={domain.seatSettlementId ?? ''}
            onChange={(e) => onSetSeat(domain.id, e.target.value || null)}>
            <option value="">None / Unassigned</option>
            {settlements.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.urbanFamilies.toLocaleString()} fam)
              </option>
            ))}
          </select>
        </label>
        <div className="mini-entity-list">
          {settlements.filter((s) => directIds.has(s.id)).map((s) => (
            <div className="browser-row" key={s.id}>
              <button type="button" className="browser-name"
                onClick={() => onInspect({ kind: 'settlement', id: s.id })}>
                {s.name} [{getEffectiveMarketClass(s)}] · {s.urbanFamilies.toLocaleString()} fam
                {s.domainIdOverride === domain.id ? ' · override' : ''}
              </button>
              <button type="button" className="btn btn-xs" aria-label={`Focus ${s.name}`}
                onClick={() => onFocus({ kind: 'settlement', id: s.id })}>Focus</button>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
