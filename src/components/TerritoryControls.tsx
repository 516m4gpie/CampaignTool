import { useEffect, useRef } from 'react';
import {
  TERRAIN_BY_ID, TERRAIN_CATALOG, isTerrainType, setHexCivilizedStatus,
  type HexRecord, type HexResolutionMiles, type SelectionSummary, type TerrainType,
} from '../campaign/hexData';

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

interface TerritoryControlsProps {
  activeResolution: HexResolutionMiles;
  singleHex: HexRecord | null;
  summary: SelectionSummary;
  onUpdateSelectedHexes: (updater: (current: HexRecord) => HexRecord) => void;
}

export function TerritoryControls({
  activeResolution, singleHex, summary, onUpdateSelectedHexes,
}: TerritoryControlsProps) {
  const isSingle = summary.count === 1;
  const riverCheckboxRef = useRef<HTMLInputElement | null>(null);
  const maritimeCheckboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (riverCheckboxRef.current) {
      riverCheckboxRef.current.indeterminate = summary.riverState === 'mixed';
    }
    if (maritimeCheckboxRef.current) {
      maritimeCheckboxRef.current.indeterminate = summary.maritimeState === 'mixed';
    }
  }, [summary.riverState, summary.maritimeState]);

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

  if (!summary.count) {
    return <p className="inspector-help">Select a hex or brush a group to edit settled status, terrain and water.</p>;
  }

  return (
    <>
      {/* Settled Status & Domain Eligibility */}
      <section className="drawer-section">
        <h3 className="section-heading">Settled territory</h3>

        <div role="status" className="field-hint">
          {summary.count} selected · {activeResolution} mi · {summary.civilizedCount} settled
        </div>
        <div className="segmented-control" role="group" aria-label="Settled status">
          {[true, false].map((civilized) => {
            const active = (civilized ? summary.civilizedCount : summary.uncivilizedCount) === summary.count;
            const singleId = civilized ? 'hex-civilized-btn' : 'hex-uncivilized-btn';
            const bulkId = civilized ? 'bulk-declare-civilized-btn' : 'bulk-mark-uncivilized-btn';
            return (
              <button
                key={String(civilized)}
                id={isSingle ? singleId : bulkId}
                type="button"
                aria-pressed={active}
                className={`seg-btn${active ? ' is-active' : ''}`}
                onClick={() => onUpdateSelectedHexes((rec) => setHexCivilizedStatus(rec, civilized))}
              >
                {civilized ? 'Settled' : 'Unsettled'}
              </button>
            );
          })}
        </div>

        <p className="field-hint">
          Settled hexes enable domains by default and default unset terrain to{' '}
          <strong>Farmland</strong> (distinct from ACKS II Territory Class: Civilized /
          Borderlands / Outlands). Unsettled hexes disable domains unless explicitly allowed.
          Existing claims stay in place.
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
            <option value="default">Default (follows settled status)</option>
            <option value="allow">Allow domains (e.g. orc / beastmen)</option>
            <option value="disallow">Disallow domains</option>
          </select>
        </div>
      </section>

      {/* Geography, Terrain & Water Features */}
      <section className="drawer-section">
        <h3 className="section-heading">Geography &amp; Water Access</h3>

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

        <label className="toggle-row" htmlFor="hex-river-checkbox">
          <span>Major river present</span>
          <input
            ref={riverCheckboxRef}
            id="hex-river-checkbox"
            type="checkbox"
            checked={summary.riverState === true}
            onChange={(e) => {
              const checked = e.target.checked;
              onUpdateSelectedHexes((rec) => ({ ...rec, hasRiver: checked }));
            }}
          />
        </label>

        <label className="toggle-row" htmlFor="hex-maritime-checkbox">
          <span>Maritime access (sea / large lake)</span>
          <input
            ref={maritimeCheckboxRef}
            id="hex-maritime-checkbox"
            type="checkbox"
            checked={summary.maritimeState === true}
            onChange={(e) => {
              const checked = e.target.checked;
              onUpdateSelectedHexes((rec) => ({
                ...rec,
                hasMaritimeAccess: checked,
              }));
            }}
          />
        </label>
      </section>
    </>
  );
}
