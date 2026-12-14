import type { MapInteractionMode } from './MapViewport';
import { TASKS, type Editor, type Task, type EditorSection } from './workspaceNavigation';
import { navigateStrip } from './SectionNav';

interface TaskStripProps {
  task: Task;
  onSwitch: (next: Task) => void;
  browserVisible: boolean;
  onToggleBrowser: () => void;
  inspectorVisible: boolean;
  onToggleInspector: () => void;
}

export function TaskStrip({
  task, onSwitch, browserVisible, onToggleBrowser, inspectorVisible, onToggleInspector,
}: TaskStripProps) {
  return (
    <div className="task-strip">
      <button type="button" className="btn btn-sm" aria-controls="campaign-browser"
        aria-expanded={browserVisible} onClick={onToggleBrowser}>
        <span aria-hidden="true">{browserVisible ? '‹' : '›'}</span> Browser
      </button>
      <nav className="task-list" aria-label="Worldbuilding tasks" onKeyDown={navigateStrip}>
        {(Object.keys(TASKS) as Task[]).map((id) => (
          <button type="button" key={id} id={`task-${id}`} className="task"
            aria-current={task === id ? 'step' : undefined} onClick={() => onSwitch(id)}>
            {TASKS[id].label}
          </button>
        ))}
      </nav>
      <button type="button" className="btn btn-sm" aria-controls="workspace-inspector"
        aria-expanded={inspectorVisible} onClick={onToggleInspector}>
        Inspector <span aria-hidden="true">{inspectorVisible ? '›' : '‹'}</span>
      </button>
    </div>
  );
}

interface MapToolsProps {
  task: Task;
  mode: MapInteractionMode;
  onChangeTool: (mode: MapInteractionMode) => void;
  domainName?: string;
  hasLiege: boolean;
  selectedHexCount: number;
  onOpen: (editor: Editor, section?: EditorSection) => void;
  onSummary: () => void;
  onRulerLimits: () => void;
  onClearSelection: () => void;
}

export function MapTools({
  task, mode, onChangeTool, domainName, hasLiege, selectedHexCount, onOpen, onClearSelection,
  onSummary, onRulerLimits,
}: MapToolsProps) {
  const brushing = mode === 'paint-select' || mode === 'paint-deselect';
  function tool(id: MapInteractionMode, label: string, disabled = false) {
    return (
      <button type="button" className={`btn${mode === id ? ' btn-toggled' : ''}`}
        disabled={disabled} aria-pressed={mode === id}
        onClick={() => onChangeTool(mode === id ? 'select' : id)}>
        {label}
      </button>
    );
  }
  return (
    <nav className="map-tools" aria-label={`${TASKS[task].label} tools`}>
      <div className="control-group" role="group" aria-label="Selection tools">
        <button id="tool-select-btn" type="button" aria-pressed={mode === 'select'}
          className={`btn btn-group-item${mode === 'select' ? ' btn-toggled' : ''}`}
          title="Click to select a hex, drag to pan (V)" onClick={() => onChangeTool('select')}>
          Select
        </button>
        <button id="tool-brush-btn" type="button" aria-pressed={brushing}
          className={`btn btn-group-item${brushing ? ' btn-toggled' : ''}`}
          title="Brush selection (B) · Alt to deselect · Space or middle drag to pan"
          onClick={() => onChangeTool(brushing ? 'select' : 'paint-select')}>
          Brush
        </button>
      </div>
      <span className="topbar-divider" aria-hidden="true" />
      {task === 'territory' && (
        <>
          <button type="button" className="btn" onClick={() => onOpen('inspector')}>
            Inspect hexes
          </button>
          {tool('place-feature', 'Place feature')}
          <button type="button" className="btn"
            onClick={() => onOpen('inspector', selectedHexCount ? 'hex-features-section' : 'features-overview-section')}>
            {selectedHexCount > 1 ? 'Outlands' : 'Features'}
          </button>
        </>
      )}
      {(task === 'realms' || task === 'domains') && (
        <>
          <button type="button" className="btn" onClick={() => onOpen('domains', domainName ? 'domain-overview-section' : 'domain-create-section')}>
            Manage domains
          </button>
          {hasLiege ? (
            <button type="button" className="btn" onClick={() => {
              onChangeTool('paint-select');
              onOpen('domains', 'domain-transfer-section');
            }}>
              Select for transfer
            </button>
          ) : tool('paint-domain', 'Paint land', !domainName)}
        </>
      )}
      {task === 'settlements' && (
        <>
          <button type="button" className="btn" onClick={() => onOpen('settlements')}>
            Roster
          </button>
          {tool('place-settlement', 'Place settlement')}
        </>
      )}
      {(task === 'population' || task === 'review') && (
        <>
          <button type="button" className="btn" onClick={onSummary}>Summary</button>
          <button type="button" className="btn"
            onClick={() => onOpen('domains', !domainName ? 'domain-create-section'
              : task === 'population' ? 'domain-demographics-section' : 'domain-fiscal-ledger-section')}>
            {!domainName ? 'Manage domains' : task === 'population' ? 'Domain population' : 'Domain ledger'}
          </button>
        </>
      )}
      {task === 'population' && (
        <>
          <button type="button" className="btn" disabled={!selectedHexCount}
            onClick={() => onOpen('inspector', 'hex-demographics-section')}>Local population</button>
          {tool('place-mine', 'Place mine')}
        </>
      )}
      {task === 'review' && (
        <button type="button" className="btn" onClick={onRulerLimits}>Ruler limits</button>
      )}
      {task !== 'territory' && task !== 'settlements' && (
        <span className="map-target" title={domainName}>
          {(task === 'realms' || task === 'domains') && (!hasLiege || mode === 'paint-domain')
            ? 'Paint target' : 'Domain'} · {domainName ?? 'None'}
        </span>
      )}
      <button type="button" className="btn btn-secondary selection-count"
        title="Inspect selected hexes (I)" onClick={() => onOpen('inspector')}>
        {selectedHexCount} selected
      </button>
      {selectedHexCount > 0 && (
        <button type="button" className="btn btn-xs" onClick={onClearSelection}>Clear</button>
      )}
    </nav>
  );
}
