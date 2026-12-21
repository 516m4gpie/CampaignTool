import { memo } from 'react';
import { SUPPORTED_RESOLUTIONS, type HexResolutionMiles } from '../campaign/hexData';
import type { HexOverlayMode } from '../map/canvasRenderer';
import type { ActiveDrawer, Editor } from './workspaceNavigation';

function formatZoomPercent(scale: number): string {
  const pct = scale * 100;
  if (pct >= 100) return `${Math.round(pct)}%`;
  if (pct >= 10) return `${pct.toFixed(1)}%`;
  return `${pct.toFixed(2)}%`;
}

interface MapViewControlsProps {
  activeDrawer: ActiveDrawer;
  onToggleDrawer: (drawer: Editor) => void;
  activeResolution: HexResolutionMiles;
  onSwitchResolution: (res: HexResolutionMiles) => void;
  overlayMode: HexOverlayMode;
  onChangeOverlayMode: (mode: HexOverlayMode) => void;
  gridVisible: boolean;
  onToggleGrid: () => void;
  scale: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFitToView: () => void;
  onResetActualSize: () => void;
}

export const MapViewControls = memo(function MapViewControls({
  activeDrawer, onToggleDrawer, activeResolution, onSwitchResolution,
  overlayMode, onChangeOverlayMode, gridVisible, onToggleGrid,
  scale, onZoomOut, onZoomIn, onFitToView, onResetActualSize,
}: MapViewControlsProps) {
  return (
    <nav className="map-view-controls" aria-label="Map view">
      <select
        id="overlay-mode-select"
        className="local-map-select overlay-select"
        aria-label="Map hex overlay mode"
        value={overlayMode}
        onChange={(e) => onChangeOverlayMode(e.target.value as HexOverlayMode)}
      >
        <option value="terrain">Terrain</option>
        <option value="territory_classification">Territory Class (Encounters)</option>
        <option value="political">Political (Domains)</option>
        <option value="political_realms">Political (Realms)</option>
        <option value="political_rulers">Political (Rulers)</option>
        <option value="political_domain_types">Domain Types</option>
        <option value="civilization">Settled / Unsettled</option>
        <option value="pop_density">Pop Density</option>
        <option value="freedom">Freedom / Serfdom</option>
        <option value="church_share">Church Share</option>
        <option value="land_value">Land Value</option>
        <option value="rural_revenue">Rural Revenue</option>
        <option value="mines">Mines &amp; Quarries</option>
        <option value="market_dm">Markets &amp; Commodity DMs</option>
        <option value="trade_routes">Trade Roads</option>
        <option value="none">None</option>
      </select>

      <div className="control-group" role="group" aria-label="Hex resolution">
        {SUPPORTED_RESOLUTIONS.map((res) => (
          <button
            key={res}
            id={`res-${res}-btn`}
            type="button"
            className={`btn btn-group-item${activeResolution === res ? ' btn-toggled' : ''}`}
            aria-pressed={activeResolution === res}
            title={`Switch hex grid view to ${res}-mile resolution (preserves all campaign data)`}
            onClick={() => onSwitchResolution(res)}
          >
            {res} mi
          </button>
        ))}
      </div>

      <button
        id="toggle-grid-btn"
        type="button"
        className={`btn${gridVisible ? ' btn-toggled' : ''}`}
        aria-pressed={gridVisible}
        title="Toggle hex grid (G)"
        onClick={onToggleGrid}
      >
        Grid
      </button>

      <button
        id="open-grid-panel-btn"
        type="button"
        className={`btn${activeDrawer === 'grid' ? ' btn-toggled' : ''}`}
        aria-expanded={activeDrawer === 'grid'}
        aria-controls="grid-controls-panel"
        title="Configure scale calibration and hex grid alignment"
        onClick={() => onToggleDrawer('grid')}
      >
        Scale
      </button>

      <div className="control-group" role="group" aria-label="Zoom controls">
        <button
          id="zoom-out-btn"
          type="button"
          className="btn btn-icon"
          title="Zoom out (-)"
          aria-label="Zoom out"
          onClick={onZoomOut}
        >
          −
        </button>
        <span id="zoom-level-readout" className="zoom-readout" aria-live="polite">
          {formatZoomPercent(scale)}
        </span>
        <button
          id="zoom-in-btn"
          type="button"
          className="btn btn-icon"
          title="Zoom in (+)"
          aria-label="Zoom in"
          onClick={onZoomIn}
        >
          +
        </button>
      </div>

      <button
        id="fit-view-btn"
        type="button"
        className="btn"
        title="Fit map to viewport (0 or F)"
        onClick={onFitToView}
      >
        Fit
      </button>
      <button
        id="actual-size-btn"
        type="button"
        className="btn"
        title="Actual pixel size 100% (1)"
        onClick={onResetActualSize}
      >
        100%
      </button>
    </nav>
  );
});
