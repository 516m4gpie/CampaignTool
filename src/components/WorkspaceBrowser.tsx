import { memo, useMemo, useState } from 'react';
import type { WorldEntityRef } from '../map/canvasRenderer';
import type { DomainSummary } from '../politics/domains';
import { SettlementBadges, SettlementScopePicker, type SettlementScopeProps } from './SettlementScope';
import type { FeudalRealmNetwork } from '../politics/rulers';
import { DomainTree } from './DomainTree';
import { TASKS, type ActiveDrawer, type Editor, type Task } from './workspaceNavigation';

const lists = {
  sovereign: 'Realms',
  domain: 'Domain hierarchy',
  ruler: 'Rulers',
  settlement: 'Settlements',
  feature: 'Features',
  mine: 'Mines and quarries',
};
type List = keyof typeof lists;
type NamedRecord = { id: string; name: string };

interface WorkspaceBrowserProps extends SettlementScopeProps {
  territoryControls: React.ReactNode;
  taskSummary: React.ReactNode;
  task: Task;
  activeDrawer: ActiveDrawer;
  onToggleDrawer: (drawer: Editor) => void;
  network: FeudalRealmNetwork;
  domainSummaries: ReadonlyMap<string, DomainSummary>;
  rulers: readonly NamedRecord[];
  features: readonly NamedRecord[];
  mines: readonly NamedRecord[];
  activeDomainId: string | null;
  activeRulerId: string | null;
  selectedEntity: WorldEntityRef | null;
  onOpenDomain: (id: string) => void;
  onOpenRuler: (id: string) => void;
  onSelectEntity: (entity: WorldEntityRef) => void;
  onFocusDomain: (id: string) => void;
  onFocusRealm: (id: string) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
}

const PAGE_SIZE = 50;

export const WorkspaceBrowser = memo(function WorkspaceBrowser({
  territoryControls, taskSummary,
  task, activeDrawer, onToggleDrawer, domains, network, domainSummaries,
  rulers, directory, onScope, features, mines, activeDomainId, activeRulerId, selectedEntity,
  onOpenDomain, onOpenRuler, onSelectEntity, onFocusDomain, onFocusRealm, onFocusEntity,
}: WorkspaceBrowserProps) {
  const [list, setList] = useState<List>(TASKS[task].list);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const tree = list === 'sovereign' || list === 'domain';
  const settlements = useMemo(() => directory.rows.map((row) => row.settlement), [directory.rows]);
  const records: readonly NamedRecord[] = {
    sovereign: [], domain: [], ruler: rulers,
    settlement: settlements, feature: features, mine: mines,
  }[list];
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? records.filter((row) => row.name.toLowerCase().includes(term)) : records;
  }, [records, query]);
  const kind = tree ? null : list;
  const selected = kind === 'ruler' ? activeRulerId
    : selectedEntity?.kind === kind ? selectedEntity.id : null;

  function open(id: string) {
    if (kind === 'ruler') onOpenRuler(id);
    else if (kind) onSelectEntity({ kind, id });
  }

  return (
    <>
      <div className="drawer-header">
        <h2 className="drawer-title">{taskSummary ? TASKS[task].label : 'Campaign browser'}</h2>
      </div>
      <div className="drawer-body">
        {territoryControls}
        {taskSummary}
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
          {list === 'settlement' && (
            <SettlementScopePicker id="browser-settlement-scope" domains={domains}
              directory={directory} onScope={onScope} />
          )}
          <input type="search" className="text-input" aria-label="Find by name"
            placeholder="Find by name…" value={query} onChange={(event) => {
              setQuery(event.target.value);
              setLimit(PAGE_SIZE);
            }} />
        </div>
        {tree ? (
          <DomainTree
            key={list}
            domains={domains}
            network={network}
            summaries={domainSummaries}
            activeId={activeDomainId}
            query={query}
            startCollapsed={list === 'sovereign'}
            onSelect={onOpenDomain}
            onFocus={onFocusDomain}
            onFocusRealm={onFocusRealm}
          />
        ) : (
          <div className="browser-results">
            {matches.length === 0 && (
              <p className="field-hint">
                {query.trim() ? 'No names match.' : `No ${lists[list].toLowerCase()} yet.`}
              </p>
            )}
            {matches.slice(0, limit).map((record) => {
              const info = kind === 'settlement' && directory.index.get(record.id);
              return (
                <div className="browser-row" key={record.id}>
                  <button type="button" className="browser-name" aria-pressed={record.id === selected}
                    onClick={() => open(record.id)}>
                    {info ? (
                      <span className="browser-settlement">
                        <strong>{record.name}</strong>
                        <span>{info.owningDomain?.name ?? 'Unclaimed'}
                          {' · '}{info.settlement.urbanFamilies.toLocaleString()} fam
                        </span>
                        <span className="action-row"><SettlementBadges info={info} /></span>
                      </span>
                    ) : <span>{record.name}</span>}
                  </button>
                  {kind && kind !== 'ruler' && (
                    <button type="button" className="btn btn-xs" aria-label={`Focus ${record.name}`}
                      onClick={() => onFocusEntity({ kind, id: record.id })}>
                      Focus
                    </button>
                  )}
                </div>
              );
            })}
            {matches.length > limit && (
              <button type="button" className="btn btn-sm" onClick={() => setLimit(limit + PAGE_SIZE)}>
                Show more ({matches.length - limit} remaining)
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
});
