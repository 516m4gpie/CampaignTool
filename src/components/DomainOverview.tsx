import type { DomainRecord } from '../politics/domains';
import type { HexOverlayMode } from '../map/canvasRenderer';
import type { DomainRealmNode, FeudalRealmNetwork } from '../politics/rulers';
import type { DomainDemographicSummary } from '../simulation/demographicTypes';
import { domainPath } from './DomainTree';

interface DomainOverviewProps {
  domain: DomainRecord;
  overlay: HexOverlayMode;
  byId: ReadonlyMap<string, DomainRecord>;
  network: FeudalRealmNetwork;
  demographics: ReadonlyMap<string, DomainDemographicSummary>;
  rulers: readonly { id: string; name: string }[];
  onOpenRuler?: (id: string) => void;
  onSelect: (id: string) => void;
  onShowDirect: () => void;
  onShowRealm: () => void;
  onFocusRealm: (id: string) => void;
}

const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });

export function HoldingsTable({ node, demographics, label = 'Direct and inclusive holdings' }: {
  node: DomainRealmNode;
  demographics: ReadonlyMap<string, DomainDemographicSummary>;
  label?: string;
}) {
  const directCap = demographics.get(node.domainId)?.ruralCarryingCapacity;
  const caps = [node.domainId, ...node.allSubordinateDomainIds]
    .map((id) => demographics.get(id)?.ruralCarryingCapacity);
  const inclusiveCap = caps.every((cap) => cap !== undefined)
    ? format(caps.reduce((sum, cap) => sum + cap, 0)) : '—';

  return (
    <>
      <table aria-label={label}>
        <thead>
          <tr><th>Holdings</th><th>Direct</th><th>Incl. vassals</th></tr>
        </thead>
        <tbody>
          <tr><th>6-mi hexes</th><td>{format(node.directSixMileHexes)}</td><td>{format(node.realmTotalSixMileHexes)}</td></tr>
          <tr><th>Families</th><td>{format(node.directFamilies)}</td><td>{format(node.realmTotalFamilies)}</td></tr>
          <tr><th>Rural capacity</th><td>{directCap === undefined ? '—' : format(directCap)}</td><td>{inclusiveCap}</td></tr>
        </tbody>
      </table>
      {caps.some((cap) => cap === undefined) && (
        <p className="warning-inline">Rural capacity is unavailable for one or more domains.</p>
      )}
    </>
  );
}

export function DomainOverview({
  domain, overlay, byId, network, demographics, rulers, onOpenRuler, onSelect,
  onShowDirect, onShowRealm, onFocusRealm,
}: DomainOverviewProps) {
  const node = network.byDomainId.get(domain.id);
  if (!node) return null;
  const ruler = rulers.find((r) => r.id === node.rulerId);
  const ancestors = domainPath(network, domain.id).slice(0, -1);
  return (
    <section className="control-section domain-overview" id="domain-overview-section">
      {ancestors.length > 0 && (
        <nav className="action-row" aria-label="Lieges">
          {ancestors.map((id) => (
            <button type="button" className="btn btn-xs" key={id}
              onClick={() => onSelect(id)}>{byId.get(id)?.name} ›</button>
          ))}
        </nav>
      )}
      <div className="section-title-row">
        <h3 className="section-heading">{domain.name}</h3>
        {ruler && onOpenRuler && (
          <button type="button" className="btn btn-xs" onClick={() => onOpenRuler(ruler.id)}>
            {ruler.name}
          </button>
        )}
      </div>
      <HoldingsTable node={node} demographics={demographics} />
      <p className="field-hint">
        {node.liegeDomainId ? 'Subtree' : 'Sovereign realm'} · {node.totalDomainsInRealm} domain{node.totalDomainsInRealm === 1 ? '' : 's'}.
        {' '}Assignments go directly to {domain.name}.
      </p>
      <div className="action-row">
        <button type="button" className="btn btn-xs" aria-pressed={overlay === 'political'}
          onClick={onShowDirect}>Show direct lands</button>
        <button type="button" className="btn btn-xs" aria-pressed={overlay === 'political_realms' && !node.liegeDomainId}
          onClick={onShowRealm}>Show sovereign realm</button>
        <button type="button" className="btn btn-xs"
          disabled={!network.byDomainId.get(node.sovereignDomainId)?.realmTotalSixMileHexes}
          onClick={() => onFocusRealm(node.sovereignDomainId)}>Focus realm</button>
      </div>
    </section>
  );
}
