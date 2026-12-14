import { memo, useMemo, useState } from 'react';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { DomainRecord, DomainSummary } from '../politics/domains';
import { TASKS, type ActiveDrawer, type Editor, type Task } from './workspaceNavigation';

const lists = {
  sovereign: 'Sovereign domains',
  domain: 'All domains',
  ruler: 'Rulers',
  settlement: 'Settlements',
  feature: 'Features',
  mine: 'Mines and quarries',
};
type List = keyof typeof lists;
type NamedRecord = { id: string; name: string; color?: string };

interface WorkspaceBrowserProps {
  task: Task;
  activeDrawer: ActiveDrawer;
  onToggleDrawer: (drawer: Editor) => void;
  domains: readonly DomainRecord[];
  sovereignDomainIds: readonly string[];
  domainSummaries: ReadonlyMap<string, DomainSummary>;
  rulers: readonly NamedRecord[];
  settlements: readonly NamedRecord[];
  features: readonly NamedRecord[];
  mines: readonly NamedRecord[];
  activeDomainId: string | null;
  activeRulerId: string | null;
  selectedEntity: WorldEntityRef | null;
  onOpenDomain: (id: string) => void;
  onOpenRuler: (id: string) => void;
  onSelectEntity: (entity: WorldEntityRef) => void;
  onFocusDomain: (id: string) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
}

const PAGE_SIZE = 50;

export const WorkspaceBrowser = memo(function WorkspaceBrowser({
  task, activeDrawer, onToggleDrawer, domains, sovereignDomainIds, domainSummaries,
  rulers, settlements, features, mines, activeDomainId, activeRulerId, selectedEntity,
  onOpenDomain, onOpenRuler, onSelectEntity, onFocusDomain, onFocusEntity,
}: WorkspaceBrowserProps) {
  const [list, setList] = useState<List>(TASKS[task].list);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const sovereigns = useMemo(() => {
    const ids = new Set(sovereignDomainIds);
    return domains.filter((d) => ids.has(d.id));
  }, [domains, sovereignDomainIds]);
  const records: readonly NamedRecord[] = {
    sovereign: sovereigns, domain: domains, ruler: rulers,
    settlement: settlements, feature: features, mine: mines,
  }[list];
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? records.filter((row) => row.name.toLowerCase().includes(term)) : records;
  }, [records, query]);
  const kind = list === 'sovereign' ? 'domain' : list;
  const selected = kind === 'domain' ? activeDomainId : kind === 'ruler' ? activeRulerId
    : selectedEntity?.kind === kind ? selectedEntity.id : null;

  function open(id: string) {
    if (kind === 'domain') onOpenDomain(id);
    else if (kind === 'ruler') onOpenRuler(id);
    else onSelectEntity({ kind, id });
  }

  return (
    <>
      <div className="drawer-header">
        <h2 className="drawer-title">Campaign browser</h2>
      </div>
      <div className="drawer-body">
        <nav className="editor-links" aria-label="Editors">
          {([
            ['domains', 'Domains', domains.length, 'domains-panel'],
            ['rulers', 'Rulers', rulers.length, 'rulers-panel'],
            ['settlements', 'Settlements', settlements.length, 'settlements-panel'],
            ['inspector', 'Hex inspector', 0, 'hex-inspector-panel'],
          ] as const).map(([drawer, label, count, panelId]) => (
            <button type="button" key={drawer}
              id={drawer === 'inspector' ? 'open-inspector-btn' : `open-${drawer}-panel-btn`}
              aria-controls={panelId} aria-expanded={activeDrawer === drawer}
              className={`btn${activeDrawer === drawer ? ' btn-toggled' : ''}`}
              onClick={() => onToggleDrawer(drawer)}>
              {label}{count > 0 ? ` (${count})` : ''}
            </button>
          ))}
        </nav>
        <div className="browser-filter">
          <select className="select-input" aria-label="Browse by type" value={list}
            onChange={(event) => {
              setList(event.target.value as List);
              setQuery('');
              setLimit(PAGE_SIZE);
            }}>
            {Object.entries(lists).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <input type="search" className="text-input" aria-label="Find by name"
            placeholder="Find by name…" value={query} onChange={(event) => {
              setQuery(event.target.value);
              setLimit(PAGE_SIZE);
            }} />
        </div>
        <div className="browser-results">
          {matches.length === 0 && (
            <p className="field-hint">
              {query.trim() ? 'No names match.' : `No ${lists[list].toLowerCase()} yet.`}
            </p>
          )}
          {matches.slice(0, limit).map((record) => (
            <div className="browser-row" key={record.id}>
              <button type="button" className="browser-name" aria-pressed={record.id === selected}
                onClick={() => open(record.id)}>
                {kind === 'domain' && record.color && (
                  <span className="domain-swatch" style={{ backgroundColor: record.color }} />
                )}
                <span>{record.name}</span>
              </button>
              {kind !== 'ruler' && (
                <button type="button" className="btn btn-xs" aria-label={`Focus ${record.name}`}
                  disabled={kind === 'domain' && !domainSummaries.get(record.id)?.focusPoint}
                  onClick={() => kind === 'domain' ? onFocusDomain(record.id)
                    : onFocusEntity({ kind, id: record.id })}>
                  Focus
                </button>
              )}
            </div>
          ))}
          {matches.length > limit && (
            <button type="button" className="btn btn-sm" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Show more ({matches.length - limit} remaining)
            </button>
          )}
        </div>
      </div>
    </>
  );
});
