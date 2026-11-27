import { useState } from 'react';
import {
  TERRAIN_BY_ID,
  TERRAIN_CATALOG,
  addTagsToHex,
  createDefaultHexRecord,
  getOrDefaultHexRecord,
  isHexDomainsEnabled,
  isTerrainType,
  parseTagInput,
  removeTagFromHex,
  setHexCivilizedStatus,
  summarizeHexSelection,
  type HexRecord,
  type TerrainType,
} from '../campaign/hexData';
import type { AxialCoord } from '../geometry/hexGrid';

interface HexInspectorPanelProps {
  campaignName: string;
  onChangeCampaignName: (name: string) => void;
  hexRecords: Readonly<Record<string, HexRecord>>;
  selectedCoords: readonly AxialCoord[];
  canUndo: boolean;
  canRedo: boolean;
  onUpdateSelectedHexes: (updater: (current: HexRecord) => HexRecord) => void;
  onClearSelection: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSaveCampaign: () => void;
  onRequestLoadCampaign: () => void;
  onResetCampaign: () => void;
  onClose: () => void;
}

function overrideToSelectValue(value: boolean | null | 'mixed'): string {
  if (value === 'mixed') return 'mixed';
  if (value === true) return 'allow';
  if (value === false) return 'disallow';
  return 'default';
}

function selectValueToOverride(value: string): boolean | null {
  if (value === 'allow') return true;
  if (value === 'disallow') return false;
  return null;
}

export function HexInspectorPanel({
  campaignName,
  onChangeCampaignName,
  hexRecords,
  selectedCoords,
  canUndo,
  canRedo,
  onUpdateSelectedHexes,
  onClearSelection,
  onUndo,
  onRedo,
  onSaveCampaign,
  onRequestLoadCampaign,
  onResetCampaign,
  onClose,
}: HexInspectorPanelProps) {
  const [tagInput, setTagInput] = useState('');
  const [bulkNoteInput, setBulkNoteInput] = useState('');
  const [confirmResetCampaign, setConfirmResetCampaign] = useState(false);

  const summary = summarizeHexSelection(hexRecords, selectedCoords);
  const isSingle = selectedCoords.length === 1;
  const singleCoord = isSingle ? selectedCoords[0] : null;
  const singleHex = singleCoord ? getOrDefaultHexRecord(hexRecords, singleCoord) : null;

  const totalEdited = Object.keys(hexRecords).length;
  let totalCivilized = 0;
  let totalUncivDomains = 0;
  for (const rec of Object.values(hexRecords)) {
    if (rec.civilized) totalCivilized += 1;
    else if (isHexDomainsEnabled(rec)) totalUncivDomains += 1;
  }

  const handleAddTags = () => {
    const parsed = parseTagInput(tagInput);
    if (parsed.length === 0) return;
    onUpdateSelectedHexes((rec) => addTagsToHex(rec, parsed));
    setTagInput('');
  };

  const handleTerrainSelect = (raw: string) => {
    if (raw === 'mixed') return;
    const nextTerrain: TerrainType | null = raw === '' ? null : isTerrainType(raw) ? raw : null;
    onUpdateSelectedHexes((rec) => ({ ...rec, terrain: nextTerrain }));
  };

  const handleDomainOverrideSelect = (raw: string) => {
    if (raw === 'mixed') return;
    const override = selectValueToOverride(raw);
    onUpdateSelectedHexes((rec) => ({ ...rec, domainsEnabledOverride: override }));
  };

  const handleAppendBulkNote = () => {
    const trimmed = bulkNoteInput.trim();
    if (!trimmed) return;
    onUpdateSelectedHexes((rec) => ({
      ...rec,
      notes: rec.notes.trim() ? `${rec.notes.trimEnd()}\n${trimmed}` : trimmed,
    }));
    setBulkNoteInput('');
  };

  const handleClearSelectedHexData = () => {
    onUpdateSelectedHexes((rec) => createDefaultHexRecord({ q: rec.q, r: rec.r }));
  };

  return (
    <aside
      id="hex-inspector-panel"
      className="controls-drawer"
      aria-label="Hex inspector and campaign data"
    >
      <div className="drawer-header">
        <div>
          <h2 id="inspector-heading" className="drawer-title">
            {isSingle && singleCoord
              ? `Hex (${singleCoord.q}, ${singleCoord.r})`
              : selectedCoords.length > 1
                ? `${selectedCoords.length} Hexes Selected`
                : 'Hex Inspector & Campaign'}
          </h2>
          <p className="drawer-subtitle">
            {isSingle
              ? '6-mile campaign hex'
              : selectedCoords.length > 1
                ? `${summary.civilizedCount} civilized · ${summary.uncivilizedCount} non-civilized`
                : `${totalEdited} edited · ${totalCivilized} civilized`}
          </p>
        </div>
        <button
          id="close-inspector-btn"
          type="button"
          className="btn-dismiss"
          aria-label="Close Hex Inspector"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="drawer-body">
        {/* Undo / Redo + Selection bar */}
        <div className="inspector-action-strip">
          <button
            id="undo-hex-btn"
            type="button"
            className="btn btn-xs"
            disabled={!canUndo}
            title="Undo last hex edit (Ctrl+Z)"
            onClick={onUndo}
          >
            Undo
          </button>
          <button
            id="redo-hex-btn"
            type="button"
            className="btn btn-xs"
            disabled={!canRedo}
            title="Redo hex edit (Ctrl+Y)"
            onClick={onRedo}
          >
            Redo
          </button>
          {selectedCoords.length > 0 && (
            <button
              id="clear-selection-btn"
              type="button"
              className="btn btn-xs"
              onClick={onClearSelection}
            >
              Clear Selection
            </button>
          )}
        </div>

        {selectedCoords.length === 0 ? (
          <section className="drawer-section">
            <h3 className="section-heading">Selection Guide</h3>
            <p className="inspector-help">
              Click any 6-mile hex to inspect or edit it. Hold <strong>Shift</strong> while
              clicking to toggle multiple hexes, or switch to <strong>Brush (B)</strong> in the
              top bar to draw over many hexes at once and declare a region civilized.
            </p>
            <div className="metrics-summary">
              <span>Edited 6-mi hexes: {totalEdited}</span>
              <span>Civilized hexes: {totalCivilized}</span>
              <span>Non-civilized w/ domains: {totalUncivDomains}</span>
            </div>
          </section>
        ) : (
          <>
            {/* Civilization & Domain Eligibility */}
            <section className="drawer-section">
              <h3 className="section-heading">Civilization &amp; Domains</h3>

              {isSingle && singleHex ? (
                <div className="segmented-control" role="group" aria-label="Civilization status">
                  <button
                    id="hex-uncivilized-btn"
                    type="button"
                    className={`seg-btn${!singleHex.civilized ? ' is-active' : ''}`}
                    onClick={() =>
                      onUpdateSelectedHexes((rec) => setHexCivilizedStatus(rec, false))
                    }
                  >
                    Non-civilized
                  </button>
                  <button
                    id="hex-civilized-btn"
                    type="button"
                    className={`seg-btn${singleHex.civilized ? ' is-active' : ''}`}
                    onClick={() =>
                      onUpdateSelectedHexes((rec) => setHexCivilizedStatus(rec, true))
                    }
                  >
                    Civilized
                  </button>
                </div>
              ) : (
                <div className="two-col-inputs">
                  <button
                    id="bulk-declare-civilized-btn"
                    type="button"
                    className="btn btn-primary"
                    title="Declare selected hexes civilized (enables domains and defaults unset terrain to Farmland)"
                    onClick={() =>
                      onUpdateSelectedHexes((rec) => setHexCivilizedStatus(rec, true))
                    }
                  >
                    Set Civilized
                  </button>
                  <button
                    id="bulk-mark-uncivilized-btn"
                    type="button"
                    className="btn"
                    onClick={() =>
                      onUpdateSelectedHexes((rec) => setHexCivilizedStatus(rec, false))
                    }
                  >
                    Non-civilized
                  </button>
                </div>
              )}

              <p className="field-hint">
                Civilized hexes enable domains by default and default unset terrain to{' '}
                <strong>Farmland</strong>. Non-civilized hexes disable domains unless explicitly
                allowed (e.g. orc or beastmen domains).
              </p>

              <div className="field-block">
                <div className="field-label-row">
                  <label htmlFor="hex-domains-select">Domain eligibility</label>
                  <span
                    id="hex-domains-badge"
                    className={`domain-pill ${
                      summary.domainsEnabledCount === summary.count
                        ? 'domain-pill--enabled'
                        : summary.domainsEnabledCount === 0
                          ? 'domain-pill--disabled'
                          : 'domain-pill--mixed'
                    }`}
                  >
                    {summary.domainsEnabledCount === summary.count
                      ? 'Enabled'
                      : summary.domainsEnabledCount === 0
                        ? 'Disabled'
                        : `${summary.domainsEnabledCount}/${summary.count} Enabled`}
                  </span>
                </div>
                <select
                  id="hex-domains-select"
                  className="select-input"
                  value={overrideToSelectValue(summary.commonDomainsOverride)}
                  onChange={(e) => handleDomainOverrideSelect(e.target.value)}
                >
                  {summary.commonDomainsOverride === 'mixed' && (
                    <option value="mixed">— Mixed overrides —</option>
                  )}
                  <option value="default">Default (follows civilization)</option>
                  <option value="allow">Allow domains (e.g. orc / beastmen)</option>
                  <option value="disallow">Disallow domains</option>
                </select>
              </div>
            </section>

            {/* Terrain & Name */}
            <section className="drawer-section">
              <h3 className="section-heading">Geography &amp; Terrain</h3>

              {isSingle && singleHex && (
                <div className="field-block">
                  <label htmlFor="hex-name-input">Hex / region label (optional)</label>
                  <input
                    id="hex-name-input"
                    type="text"
                    className="text-input"
                    placeholder="e.g. Blackwood Vale"
                    value={singleHex.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpdateSelectedHexes((rec) => ({ ...rec, name: val }));
                    }}
                  />
                </div>
              )}

              <div className="field-block">
                <div className="field-label-row">
                  <label htmlFor="hex-terrain-select">Terrain type</label>
                  {summary.commonTerrain !== null && summary.commonTerrain !== 'mixed' && (
                    <span
                      className="terrain-dot"
                      style={{
                        backgroundColor: TERRAIN_BY_ID[summary.commonTerrain].swatchColor,
                      }}
                      aria-hidden="true"
                    />
                  )}
                </div>
                <select
                  id="hex-terrain-select"
                  className="select-input"
                  value={summary.commonTerrain ?? ''}
                  onChange={(e) => handleTerrainSelect(e.target.value)}
                >
                  {summary.commonTerrain === 'mixed' && (
                    <option value="mixed">— Mixed terrain —</option>
                  )}
                  <option value="">Unset</option>
                  {TERRAIN_CATALOG.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            {/* Custom Tags */}
            <section className="drawer-section">
              <h3 className="section-heading">Custom Tags</h3>
              <div className="tag-add-row">
                <label htmlFor="hex-tag-input" className="visually-hidden">
                  Add custom tag
                </label>
                <input
                  id="hex-tag-input"
                  type="text"
                  className="text-input"
                  placeholder="borderland, orc-raids…"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTags();
                    }
                  }}
                />
                <button
                  id="add-tag-btn"
                  type="button"
                  className="btn"
                  onClick={handleAddTags}
                >
                  Add
                </button>
              </div>

              {summary.allTags.length > 0 ? (
                <div id="hex-tag-list" className="tag-list">
                  {summary.allTags.map((tag) => (
                    <span key={tag} className="tag-chip">
                      <span>{tag}</span>
                      <button
                        type="button"
                        className="tag-chip-remove"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() =>
                          onUpdateSelectedHexes((rec) => removeTagFromHex(rec, tag))
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="field-hint">No tags on selected hexes.</p>
              )}
            </section>

            {/* GM Notes */}
            <section className="drawer-section">
              <h3 className="section-heading">GM Notes</h3>
              {isSingle && singleHex ? (
                <textarea
                  id="hex-notes-textarea"
                  className="notes-textarea"
                  rows={4}
                  placeholder="Record terrain landmarks, rumours, encounters, or political notes…"
                  value={singleHex.notes}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdateSelectedHexes((rec) => ({ ...rec, notes: val }));
                  }}
                />
              ) : (
                <div className="field-block">
                  <textarea
                    id="bulk-notes-textarea"
                    className="notes-textarea"
                    rows={3}
                    placeholder="Append a note to all selected hexes…"
                    value={bulkNoteInput}
                    onChange={(e) => setBulkNoteInput(e.target.value)}
                  />
                  <button
                    id="append-bulk-note-btn"
                    type="button"
                    className="btn btn-full"
                    disabled={bulkNoteInput.trim().length === 0}
                    onClick={handleAppendBulkNote}
                  >
                    Append Note to {selectedCoords.length} Hexes
                  </button>
                </div>
              )}

              <button
                id="clear-hex-data-btn"
                type="button"
                className="btn btn-full btn-subtle-danger"
                onClick={handleClearSelectedHexData}
              >
                {isSingle ? 'Clear Hex Data' : `Clear Data on ${selectedCoords.length} Hexes`}
              </button>
            </section>
          </>
        )}

        {/* Campaign Persistence (independent of original map image) */}
        <section className="drawer-section drawer-footer-section">
          <h3 className="section-heading">Campaign Persistence</h3>
          <div className="field-block">
            <label htmlFor="campaign-name-input">Campaign name</label>
            <input
              id="campaign-name-input"
              type="text"
              className="text-input"
              value={campaignName}
              onChange={(e) => onChangeCampaignName(e.target.value)}
            />
          </div>

          <div className="two-col-inputs">
            <button
              id="save-campaign-btn"
              type="button"
              className="btn btn-primary"
              onClick={onSaveCampaign}
            >
              Save JSON
            </button>
            <button
              id="load-campaign-btn"
              type="button"
              className="btn"
              onClick={onRequestLoadCampaign}
            >
              Load JSON
            </button>
          </div>

          <p className="field-hint">
            Changes auto-save in this browser. Export JSON for portable backups independent of
            map images.
          </p>

          {!confirmResetCampaign ? (
            <button
              id="reset-campaign-btn"
              type="button"
              className="btn btn-full btn-subtle-danger"
              onClick={() => setConfirmResetCampaign(true)}
            >
              New / Clear Campaign Data
            </button>
          ) : (
            <div className="confirm-row">
              <button
                id="confirm-reset-campaign-btn"
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmResetCampaign(false);
                  onResetCampaign();
                }}
              >
                Confirm Clear All
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmResetCampaign(false)}
              >
                Cancel
              </button>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
