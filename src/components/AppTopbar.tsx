import { memo, type ChangeEvent, type RefObject } from 'react';
import {
  formatCampaignDate,
  type CampaignClockState,
  type WorkspaceMode,
} from '../campaign/campaignClock';
import {
  SUPPORTED_RESOLUTIONS,
  type HexResolutionMiles,
} from '../campaign/hexData';
import type { HexOverlayMode } from '../map/canvasRenderer';
import type { LoadedMapImage, LocalReferenceMapEntry } from '../map/imageLoader';
import type { MapInteractionMode } from './MapViewport';

export type ActiveDrawer =
  | 'none'
  | 'inspector'
  | 'domains'
  | 'rulers'
  | 'settlements'
  | 'clock'
  | 'monthly_turn'
  | 'grid'
  | 'setup';

function formatZoomPercent(scale: number): string {
  const pct = scale * 100;
  if (pct >= 100) return `${Math.round(pct)}%`;
  if (pct >= 10) return `${pct.toFixed(1)}%`;
  return `${pct.toFixed(2)}%`;
}

function sourceBadgeLabel(source: LoadedMapImage['source']): string {
  switch (source) {
    case 'local-reference':
      return 'Local Reference';
    case 'file':
      return 'Opened File';
    case 'sample':
      return 'Sample Sheet';
  }
}

export interface AppTopbarProps {
  mapImage: LoadedMapImage;
  localMaps: readonly LocalReferenceMapEntry[];
  selectedLocalUrl: string;
  onSelectLocalMap: (event: ChangeEvent<HTMLSelectElement>) => void;
  mapFileInputRef: RefObject<HTMLInputElement | null>;
  campaignFileInputRef: RefObject<HTMLInputElement | null>;
  onMapFileInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onCampaignFileInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  campaignClock: CampaignClockState;
  activeDrawer: ActiveDrawer;
  onToggleDrawer: (drawer: Exclude<ActiveDrawer, 'none'>) => void;
  onSwitchWorkspaceMode: (mode: WorkspaceMode) => void;
  onAdvanceDays: (days: number) => void;
  onAdvanceMonths: (months: number) => void;
  activeResolution: HexResolutionMiles;
  onSwitchResolution: (res: HexResolutionMiles) => void;
  interactionMode: MapInteractionMode;
  onSelectToolSelect: () => void;
  onToggleToolBrush: () => void;
  overlayMode: HexOverlayMode;
  onChangeOverlayMode: (mode: HexOverlayMode) => void;
  gridVisible: boolean;
  onToggleGrid: () => void;
  domainCount: number;
  rulerCount: number;
  settlementCount: number;
  selectedHexCount: number;
  isLoading: boolean;
  scale: number;
  onSaveCampaignFile: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFitToView: () => void;
  onResetActualSize: () => void;
}

export const AppTopbar = memo(function AppTopbar({
  mapImage,
  localMaps,
  selectedLocalUrl,
  onSelectLocalMap,
  mapFileInputRef,
  campaignFileInputRef,
  onMapFileInputChange,
  onCampaignFileInputChange,
  campaignClock,
  activeDrawer,
  onToggleDrawer,
  onSwitchWorkspaceMode,
  onAdvanceDays,
  onAdvanceMonths,
  activeResolution,
  onSwitchResolution,
  interactionMode,
  onSelectToolSelect,
  onToggleToolBrush,
  overlayMode,
  onChangeOverlayMode,
  gridVisible,
  onToggleGrid,
  domainCount,
  rulerCount,
  settlementCount,
  selectedHexCount,
  isLoading,
  scale,
  onSaveCampaignFile,
  onZoomOut,
  onZoomIn,
  onFitToView,
  onResetActualSize,
}: AppTopbarProps) {
  const isBrushActive =
    interactionMode === 'paint-select' || interactionMode === 'paint-deselect';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <h1 className="brand-title">C1028</h1>
        <span className="topbar-divider" aria-hidden="true" />
        <div className="map-meta">
          <span
            id="map-name-label"
            className={
              localMaps.length > 1 && selectedLocalUrl
                ? 'visually-hidden'
                : 'map-name'
            }
            title={mapImage.name}
          >
            {mapImage.name}
          </span>
          <span id="map-dimensions-label" className="map-dimensions">
            {mapImage.width} × {mapImage.height} px
          </span>
          <span className={`source-tag source-tag--${mapImage.source}`}>
            {sourceBadgeLabel(mapImage.source)}
          </span>
        </div>

        {localMaps.length > 1 && (
          <select
            id="local-map-selector"
            className="local-map-select"
            aria-label="Select local reference map"
            value={selectedLocalUrl}
            onChange={onSelectLocalMap}
          >
            {!selectedLocalUrl && <option value="">Local references…</option>}
            {localMaps.map((entry) => (
              <option key={entry.url} value={entry.url}>
                {entry.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <nav className="topbar-controls" aria-label="Map viewer controls">
        <input
          ref={mapFileInputRef}
          id="map-file-input"
          type="file"
          accept="image/*"
          className="visually-hidden"
          onChange={onMapFileInputChange}
        />
        <input
          ref={campaignFileInputRef}
          id="campaign-file-input"
          type="file"
          accept=".json,application/json"
          className="visually-hidden"
          onChange={onCampaignFileInputChange}
        />

        <div
          className="control-group mode-toggle-group"
          role="group"
          aria-label="Workspace mode (Generative vs Campaign)"
        >
          <button
            id="mode-generative-btn"
            type="button"
            className={`btn btn-group-item${campaignClock.workspaceMode === 'generative' ? ' btn-toggled' : ''}`}
            aria-pressed={campaignClock.workspaceMode === 'generative'}
            title="Generative Mode: GM worldbuilding & baseline setup (edits do not log to chronicle)"
            onClick={() => onSwitchWorkspaceMode('generative')}
          >
            Gen
          </button>
          <button
            id="mode-campaign-btn"
            type="button"
            className={`btn btn-group-item${campaignClock.workspaceMode === 'campaign' ? ' btn-campaign-active' : ''}`}
            aria-pressed={campaignClock.workspaceMode === 'campaign'}
            title="Campaign Mode: In-game play with dd-mm-yyyy clock, dated chronicle & evolution deltas"
            onClick={() => onSwitchWorkspaceMode('campaign')}
          >
            Campaign
          </button>
        </div>

        {campaignClock.workspaceMode === 'campaign' ? (
          <div className="topbar-clock-group" role="group" aria-label="Campaign clock (dd-mm-yyyy)">
            <button
              id="open-clock-panel-btn"
              type="button"
              className="topbar-clock-date-btn"
              aria-expanded={activeDrawer === 'clock'}
              aria-controls="campaign-clock-panel"
              title="Open Campaign Timeline, Clock & World Evolution"
              onClick={() => onToggleDrawer('clock')}
            >
              {formatCampaignDate(campaignClock.currentDate)}
            </button>
            <button
              id="topbar-clock-plus-day-btn"
              type="button"
              className="topbar-clock-step-btn"
              title="Advance campaign date by 1 day"
              onClick={() => onAdvanceDays(1)}
            >
              +1d
            </button>
            <button
              id="topbar-clock-plus-month-btn"
              type="button"
              className="topbar-clock-step-btn"
              title="Advance campaign date by 1 month"
              onClick={() => onAdvanceMonths(1)}
            >
              +1m
            </button>
            <button
              id="topbar-monthly-turn-btn"
              type="button"
              className="topbar-clock-step-btn"
              title="Run Stage 11 Monthly Morale & Population Growth Turn"
              onClick={() => onToggleDrawer('monthly_turn')}
            >
              Turn
            </button>
          </div>
        ) : (
          <button
            id="open-clock-panel-btn"
            type="button"
            className={`btn${activeDrawer === 'clock' ? ' btn-toggled' : ''}`}
            aria-expanded={activeDrawer === 'clock'}
            aria-controls="campaign-clock-panel"
            title="Configure campaign start date (dd-mm-yyyy), baseline snapshot & chronicle"
            onClick={() => onToggleDrawer('clock')}
          >
            Clock ({formatCampaignDate(campaignClock.currentDate)})
          </button>
        )}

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
              {res}m
            </button>
          ))}
        </div>

        <div className="control-group" role="group" aria-label="Selection tools">
          <button
            id="tool-select-btn"
            type="button"
            className={`btn btn-group-item${interactionMode === 'select' ? ' btn-toggled' : ''}`}
            title="Click to select hex, drag to pan (V)"
            onClick={onSelectToolSelect}
          >
            Select
          </button>
          <button
            id="tool-brush-btn"
            type="button"
            className={`btn btn-group-item${isBrushActive ? ' btn-toggled' : ''}`}
            title="Draw over multiple hexes to select them (B · Hold Alt to erase · Space/Middle-drag to pan)"
            onClick={onToggleToolBrush}
          >
            Brush
          </button>
        </div>

        <select
          id="overlay-mode-select"
          className="local-map-select overlay-select"
          aria-label="Map hex overlay mode"
          value={overlayMode}
          onChange={(e) => onChangeOverlayMode(e.target.value as HexOverlayMode)}
        >
          <option value="terrain">Overlay: Terrain</option>
          <option value="political">Overlay: Political (Domains)</option>
          <option value="political_realms">Overlay: Political (Realms)</option>
          <option value="political_rulers">Overlay: Political (Rulers)</option>
          <option value="political_domain_types">Overlay: Domain Types</option>
          <option value="civilization">Overlay: Civilized</option>
          <option value="pop_density">Overlay: Pop Density</option>
          <option value="freedom">Overlay: Freedom / Serfdom</option>
          <option value="church_share">Overlay: Church Share</option>
          <option value="land_value">Overlay: Land Value</option>
          <option value="rural_revenue">Overlay: Rural Revenue</option>
          <option value="mines">Overlay: Mines &amp; Quarries</option>
          <option value="none">Overlay: None</option>
        </select>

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

        <button
          id="open-domains-panel-btn"
          type="button"
          className={`btn${activeDrawer === 'domains' ? ' btn-toggled' : ''}`}
          aria-expanded={activeDrawer === 'domains'}
          aria-controls="domains-panel"
          title="Open Domains, Vassalage & Direct Political Ownership (D)"
          onClick={() => onToggleDrawer('domains')}
        >
          Domains{domainCount > 0 ? ` (${domainCount})` : ''}
        </button>

        <button
          id="open-rulers-panel-btn"
          type="button"
          className={`btn${activeDrawer === 'rulers' ? ' btn-toggled' : ''}`}
          aria-expanded={activeDrawer === 'rulers'}
          aria-controls="rulers-panel"
          title="Open Ruler Characters, Levels, Proficiencies & Feudal Rules"
          onClick={() => onToggleDrawer('rulers')}
        >
          Rulers{rulerCount > 0 ? ` (${rulerCount})` : ''}
        </button>

        <button
          id="open-settlements-panel-btn"
          type="button"
          className={`btn${activeDrawer === 'settlements' ? ' btn-toggled' : ''}`}
          aria-expanded={activeDrawer === 'settlements'}
          aria-controls="settlements-panel"
          title="Open Settlements, Stronghold Values & RR p. 338 Benchmarks"
          onClick={() => onToggleDrawer('settlements')}
        >
          Settlements{settlementCount > 0 ? ` (${settlementCount})` : ''}
        </button>

        <button
          id="open-inspector-btn"
          type="button"
          className={`btn${activeDrawer === 'inspector' ? ' btn-toggled' : ''}`}
          aria-expanded={activeDrawer === 'inspector'}
          aria-controls="hex-inspector-panel"
          title="Open Hex Inspector & Campaign Save/Load (I)"
          onClick={() => onToggleDrawer('inspector')}
        >
          Inspector{selectedHexCount > 0 ? ` (${selectedHexCount})` : ''}
        </button>

        <div className="control-group" role="group" aria-label="Campaign persistence">
          <button
            id="topbar-save-json-btn"
            type="button"
            className="btn btn-group-item"
            title="Export campaign to portable .c1028.json file"
            onClick={onSaveCampaignFile}
          >
            Save
          </button>
          <button
            id="topbar-load-json-btn"
            type="button"
            className="btn btn-group-item"
            title="Import a saved .c1028.json campaign file"
            onClick={() => campaignFileInputRef.current?.click()}
          >
            Load
          </button>
        </div>

        <button
          id="open-map-setup-btn"
          type="button"
          className={`btn${activeDrawer === 'setup' ? ' btn-toggled' : ' btn-primary'}`}
          aria-expanded={activeDrawer === 'setup'}
          aria-controls="map-setup-panel"
          title="Upload map(s), generate/detect hex grid, and configure campaign toggles"
          onClick={() => onToggleDrawer('setup')}
          disabled={isLoading}
        >
          {isLoading ? 'Loading…' : 'Map Setup'}
        </button>

        <span className="topbar-divider" aria-hidden="true" />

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
    </header>
  );
});
