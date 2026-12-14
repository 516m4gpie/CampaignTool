import { memo, type ChangeEvent, type RefObject } from 'react';
import {
  formatCampaignDate,
  type CampaignClockState,
  type WorkspaceMode,
} from '../campaign/campaignClock';
import type { LoadedMapImage, LocalReferenceMapEntry } from '../map/imageLoader';
import type { ActiveDrawer, Editor } from './workspaceNavigation';

function sourceBadgeLabel(source: LoadedMapImage['source'], fileStatus: string): string {
  switch (source) {
    case 'local-reference':
      return 'Local Reference';
    case 'file':
      return fileStatus;
    case 'sample':
      return 'Sample Sheet';
  }
}

export interface AppTopbarProps {
  mapImage: LoadedMapImage;
  fileStatus: string;
  localMaps: readonly LocalReferenceMapEntry[];
  selectedLocalUrl: string;
  onSelectLocalMap: (event: ChangeEvent<HTMLSelectElement>) => void;
  mapFileInputRef: RefObject<HTMLInputElement | null>;
  campaignFileInputRef: RefObject<HTMLInputElement | null>;
  onMapFileInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onCampaignFileInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  campaignClock: CampaignClockState;
  activeDrawer: ActiveDrawer;
  onToggleDrawer: (drawer: Editor) => void;
  onSwitchWorkspaceMode: (mode: WorkspaceMode) => void;
  onAdvanceDays: (days: number) => void;
  onAdvanceMonths: (months: number) => void;
  isLoading: boolean;
  onSaveCampaignFile: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export const AppTopbar = memo(function AppTopbar({
  mapImage, fileStatus, localMaps, selectedLocalUrl, onSelectLocalMap,
  mapFileInputRef, campaignFileInputRef, onMapFileInputChange, onCampaignFileInputChange,
  campaignClock, activeDrawer, onToggleDrawer, onSwitchWorkspaceMode,
  onAdvanceDays, onAdvanceMonths, isLoading, onSaveCampaignFile,
  canUndo, canRedo, onUndo, onRedo,
}: AppTopbarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <h1 className="brand-title">C1028</h1>
        <button className="btn" type="button" popoverTarget="file-menu">
          File <span aria-hidden="true">▾</span>
        </button>
        <div id="file-menu" className="file-menu" popover="auto">
          <button type="button" id="topbar-save-json-btn" className="btn"
            popoverTarget="file-menu" popoverTargetAction="hide" onClick={onSaveCampaignFile}>
            Save campaign JSON
          </button>
          <button type="button" id="topbar-load-json-btn" className="btn"
            popoverTarget="file-menu" popoverTargetAction="hide"
            onClick={() => campaignFileInputRef.current?.click()}>
            Load campaign JSON…
          </button>
          <button type="button" className="btn"
            popoverTarget="file-menu" popoverTargetAction="hide"
            onClick={() => mapFileInputRef.current?.click()}>
            Open map image…
          </button>
          <button
            id="open-map-setup-btn"
            popoverTarget="file-menu"
            popoverTargetAction="hide"
            type="button"
            className={`btn${activeDrawer === 'setup' ? ' btn-toggled' : ' btn-primary'}`}
            aria-expanded={activeDrawer === 'setup'}
            aria-controls="map-setup-panel"
            title="Upload map(s), generate/detect hex grid, and configure campaign toggles"
            onClick={() => onToggleDrawer('setup')}
          >
            Map Setup
          </button>
        </div>
        <div className="control-group" role="group" aria-label="Campaign history">
          <button type="button" id="topbar-undo-btn" className="btn btn-group-item"
            disabled={!canUndo} title="Undo campaign edit (Ctrl+Z)" onClick={onUndo}>Undo</button>
          <button type="button" id="topbar-redo-btn" className="btn btn-group-item"
            disabled={!canRedo} title="Redo last edit (Ctrl+Y)" onClick={onRedo}>Redo</button>
        </div>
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
            {isLoading ? 'Loading…' : sourceBadgeLabel(mapImage.source, fileStatus)}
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

      <nav className="topbar-controls" aria-label="Campaign controls">
        <input
          ref={mapFileInputRef}
          id="map-file-input"
          type="file"
          accept="image/*"
          hidden
          onChange={onMapFileInputChange}
        />
        <input
          ref={campaignFileInputRef}
          id="campaign-file-input"
          type="file"
          accept=".json,application/json"
          hidden
          onChange={onCampaignFileInputChange}
        />

        <button
          type="button"
          className={`btn${activeDrawer === 'settings' ? ' btn-toggled' : ''}`}
          aria-expanded={activeDrawer === 'settings'}
          aria-controls="campaign-settings-panel"
          title="Campaign rules"
          onClick={() => onToggleDrawer('settings')}
        >
          Settings
        </button>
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
            Generative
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
      </nav>
    </header>
  );
});
