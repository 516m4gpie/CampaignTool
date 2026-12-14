import { useMemo, useState } from 'react';
import { getDomainMapCached, type DomainRecord, type DomainSummary } from '../politics/domains';
import type { FeudalRealmNetwork } from '../politics/rulers';

interface DomainTreeProps {
  domains: readonly DomainRecord[];
  network: FeudalRealmNetwork;
  summaries: ReadonlyMap<string, DomainSummary>;
  activeId: string | null;
  query: string;
  startCollapsed: boolean;
  onSelect: (id: string) => void;
  onFocus: (id: string) => void;
  onFocusRealm: (id: string) => void;
}

export function domainPath(network: FeudalRealmNetwork, id: string | null) {
  const path: string[] = [];
  while (id && network.byDomainId.has(id)) {
    path.push(id);
    id = network.byDomainId.get(id)?.liegeDomainId ?? null;
  }
  return path.reverse();
}

export function DomainTree({
  domains, network, summaries, activeId, query, startCollapsed, onSelect, onFocus, onFocusRealm,
}: DomainTreeProps) {
  const [expansion, setExpansion] = useState<Map<string, boolean>>(new Map());
  const byId = getDomainMapCached(domains);
  const path = domainPath(network, activeId);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return null;
    const ids = new Set<string>();
    for (const domain of domains) {
      if (!domain.name.toLowerCase().includes(term)) continue;
      for (const id of domainPath(network, domain.id)) ids.add(id);
    }
    return ids;
  }, [domains, network, query]);

  function branch(id: string): React.ReactNode {
    const domain = byId.get(id);
    const node = network.byDomainId.get(id);
    if (!domain || !node || (visible && !visible.has(id))) return null;
    const children = node.directVassalDomainIds;
    const ancestor = id !== activeId && path.includes(id);
    const expanded = visible !== null || (expansion.get(id) ?? (!startCollapsed || ancestor));
    const realm = startCollapsed && !node.liegeDomainId;
    return (
      <li key={id}>
        <div className="browser-row">
          {children.length > 0 && !visible ? (
            <button type="button" className="tree-toggle" aria-expanded={expanded}
              aria-label={`Vassals of ${domain.name}`}
              onClick={() => setExpansion((prev) => new Map(prev).set(id, !expanded))}>
              {expanded ? '▾' : '▸'}
            </button>
          ) : <span className="tree-spacer" />}
          <button type="button" className="browser-name" aria-pressed={id === activeId}
            onClick={() => onSelect(id)}>
            <span className="domain-swatch" style={{ backgroundColor: domain.color }} />
            <span>{domain.name}</span>
          </button>
          <button type="button" className="btn btn-xs" aria-label={`Focus ${domain.name}`}
            title={realm ? 'Focus sovereign realm' : 'Focus direct holdings'}
            disabled={realm ? !node.realmTotalSixMileHexes : !node.directSixMileHexes || !summaries.get(id)?.focusPoint}
            onClick={() => realm ? onFocusRealm(id) : onFocus(id)}>
            Focus
          </button>
        </div>
        {expanded && children.length > 0 && <ul>{children.map(branch)}</ul>}
      </li>
    );
  }

  return (
    <div className="domain-tree">
      {path.length > 0 && (
        <p className="domain-path">Selected · {path.map((id) => byId.get(id)?.name).join(' › ')}</p>
      )}
      {!domains.length ? <p className="field-hint">Open Domains to create the first realm.</p>
        : visible?.size === 0 ? <p className="field-hint">No names match.</p>
        : <ul>{network.sovereignDomainIds.map(branch)}</ul>}
    </div>
  );
}
