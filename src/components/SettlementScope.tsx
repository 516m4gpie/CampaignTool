import type { SettlementRecord } from '../campaign/worldEntities';
import type { HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import {
  getDomainMapCached, getSettlementDirectDomain, type DomainRecord, type DomainTerritoryPiece,
} from '../politics/domains';
import type { FeudalRealmNetwork } from '../politics/rulers';

export type SettlementScope =
  | { kind: 'all' | 'unclaimed' }
  | { kind: 'direct' | 'realm'; domainId: string };

export interface SettlementInfo {
  settlement: SettlementRecord;
  owningDomain: DomainRecord | null;
  isOverride: boolean;
  derivedDomainName: string | null;
  seats: DomainRecord[];
}

/** One row per marker. A seat can be outside its domain and never confers jurisdiction. */
export function indexSettlements(
  settlements: readonly SettlementRecord[], domains: readonly DomainRecord[],
  territories: readonly DomainTerritoryPiece[], grid: HexGridConfig, calibration: ScaleCalibration,
) {
  const byDomain = getDomainMapCached(domains);
  const domainIds = new Set(byDomain.keys());
  const seats = new Map<string, DomainRecord[]>();
  for (const domain of domains) {
    const id = domain.seatSettlementId;
    if (!id) continue;
    const entries = seats.get(id) ?? [];
    entries.push(domain);
    seats.set(id, entries);
  }
  const index = new Map<string, SettlementInfo>();
  for (const settlement of settlements) {
    const { domainId, isOverride } = getSettlementDirectDomain(
      settlement, territories, domainIds, grid, calibration,
    );
    const physicalId = isOverride ? getSettlementDirectDomain(
      { ...settlement, domainIdOverride: null }, territories, domainIds, grid, calibration,
    ).domainId : domainId;
    index.set(settlement.id, {
      settlement, isOverride, seats: seats.get(settlement.id) ?? [],
      owningDomain: domainId ? byDomain.get(domainId) ?? null : null,
      derivedDomainName: physicalId ? byDomain.get(physicalId)?.name ?? null : null,
    });
  }
  return index;
}

export function scopeSettlements(
  index: ReadonlyMap<string, SettlementInfo>, scope: SettlementScope, network: FeudalRealmNetwork,
) {
  const node = 'domainId' in scope ? network.byDomainId.get(scope.domainId) : undefined;
  const rootId = node?.sovereignDomainId ?? null;
  // A null filter includes all ledgers. Unclaimed towns have no domain ledger.
  let domainIds: Set<string> | null = null;
  if (scope.kind === 'unclaimed') domainIds = new Set();
  if ('domainId' in scope) {
    if (!node) scope = { kind: 'all' };
    else if (scope.kind === 'direct') domainIds = new Set([scope.domainId]);
    else {
      const root = network.byDomainId.get(node.sovereignDomainId)!;
      domainIds = new Set([root.sovereignDomainId, ...root.allSubordinateDomainIds]);
    }
  }
  const rows = Array.from(index.values()).filter(({ owningDomain }) =>
    domainIds === null || (owningDomain ? domainIds.has(owningDomain.id) : scope.kind === 'unclaimed'));
  return { index, scope, rows, domainIds, rootId };
}

export type SettlementDirectory = ReturnType<typeof scopeSettlements>;

export interface SettlementScopeProps {
  domains: readonly DomainRecord[];
  directory: SettlementDirectory;
  onScope: (scope: SettlementScope) => void;
}

export function SettlementScopePicker({
  domains, directory: { scope, rootId }, onScope, id,
}: SettlementScopeProps & { id: string }) {
  const selected = 'domainId' in scope ? scope.domainId : null;
  const root = rootId ? getDomainMapCached(domains).get(rootId) : null;
  return (
    <div className="field-block settlement-scope">
      <label htmlFor={id}>Settlement scope</label>
      <select id={id} className="select-input" value={selected ? `domain:${selected}` : scope.kind}
        onChange={(event) => {
          const value = event.target.value;
          if (value === 'all' || value === 'unclaimed') onScope({ kind: value });
          else onScope({ kind: scope.kind === 'realm' ? 'realm' : 'direct', domainId: value.slice(7) });
        }}>
        <option value="all">All settlements</option>
        <option value="unclaimed">Unclaimed only</option>
        {domains.map((d) => <option key={d.id} value={`domain:${d.id}`}>{d.name}</option>)}
      </select>
      {selected && (
        <div className="segmented-control" role="group" aria-label="Settlement jurisdiction">
          {(['direct', 'realm'] as const).map((kind) => (
            <button type="button" key={kind} aria-pressed={scope.kind === kind}
              className={`seg-btn${scope.kind === kind ? ' is-active' : ''}`}
              onClick={() => onScope({ kind, domainId: selected })}>
              {kind === 'direct' ? 'Direct' : 'Whole realm'}
            </button>
          ))}
        </div>
      )}
      {scope.kind === 'realm' && root && <span className="field-hint">{root.name} and all vassals</span>}
    </div>
  );
}

export function SettlementBadges({ info }: { info: SettlementInfo }) {
  const { settlement, seats, isOverride } = info;
  return (
    <>
      {seats.length > 0 && <span className="domain-pill domain-pill--enabled"
        title={seats.map((d) => d.name).join(', ')}>Seat</span>}
      {(settlement.isFortified || (settlement.strongholdValueGp ?? 0) > 0) && (
        <span className="domain-pill domain-pill--enabled">Fort</span>
      )}
      {isOverride && <span className="domain-pill domain-pill--mixed">Override</span>}
    </>
  );
}
