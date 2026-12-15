import { useEffect, useState } from 'react';
import type { CampaignMapReference } from '../persistence/campaignFile';
import { matchesChosenMap, type MapImageInfo } from '../persistence/mapImageStore';
import type { useMapLibrary } from '../persistence/useMapLibrary';

interface MapLibraryProps {
  library: ReturnType<typeof useMapLibrary>;
  reference: CampaignMapReference;
  onOpen: (info: MapImageInfo) => void;
  onPair: (info: MapImageInfo) => void;
  detecting: boolean;
  loading: boolean;
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.ceil(bytes / 1024)} KiB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
}

export function MapLibraryPanel({ library, reference, onOpen, onPair, detecting, loading }: MapLibraryProps) {
  const { active, items, removing, saving, ambiguous, error } = library;
  const [selectedId, setSelectedId] = useState('');
  const [confirmId, setConfirmId] = useState('');
  const [estimate, setEstimate] = useState('');
  const selected = items.find((item) => item.id === selectedId);
  const canSave = active && !active.id && !ambiguous && !library.unresolved &&
    matchesChosenMap(reference, active.file.name, active.width, active.height);
  const busy = saving || removing || loading;

  useEffect(() => {
    let cancelled = false;
    async function checkSpace() {
      try {
        const space = await navigator.storage?.estimate?.();
        if (!cancelled && space?.usage != null && space.quota != null) {
          setEstimate(`Site storage uses about ${formatSize(space.usage)} of ${formatSize(space.quota)}.`);
        }
      } catch {
        // Estimates are optional even when the map database is available.
      }
    }
    void checkSpace();
    return () => { cancelled = true; };
  }, [items]);

  return (
    <div className="lv-summary-box map-library" id="map-library">
      <div className="field-label-row">
        <strong>Browser map library ({items.length})</strong>
        <button type="button" className="btn btn-xs" onClick={() => void library.refresh()} disabled={busy}>
          Refresh list
        </button>
      </div>
      <p className="field-hint">These copies stay in this browser profile. Keep the originals with your JSON backups. {estimate}</p>
      <div role="status" id="map-library-status">
        {saving ? 'Saving map…' : active?.id ? 'Active map saved in this browser.' :
          active ? 'Active map is open in memory only.' : null}
        {error && <div className="map-library-warning">{error}</div>}
        {ambiguous && <div className="map-library-warning">Several maps match {reference.fileName}. Choose the original below or reopen its file.</div>}
      </div>
      {canSave && (
        <button type="button" className="btn btn-xs" id="retry-save-map" disabled={busy}
          onClick={() => void library.save(active.file, active.width, active.height)}>
          {error ? 'Retry saving map' : 'Save map in this browser'}
        </button>
      )}
      {items.length > 0 && (
        <>
          <select className="select-input" id="browser-map-select" aria-label="Browser maps"
            value={selected?.id ?? ''} disabled={removing}
            onChange={(event) => { setSelectedId(event.target.value); setConfirmId(''); }}>
            <option value="">Choose a stored map…</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.width} × {item.height} · {formatSize(item.size)} · {item.id.slice(0, 8)}
              </option>
            ))}
          </select>
          {selected && (
            <>
              <div className="field-hint">Last used {new Date(selected.lastUsed).toLocaleString()}
                {selected.id === active?.id && ' · Currently open'}
              </div>
              {confirmId === selected.id ? (
                <>
                  <div role="alert">
                    Remove “{selected.name}” from this browser? The campaign and original file will stay intact.
                    {selected.id === active?.id && ' The open image will stay visible in this tab.'}
                    {matchesChosenMap(reference, selected.name, selected.width, selected.height) &&
                      ' This matches the saved reference. You may need to reopen the original after a reload.'}
                  </div>
                  <div className="action-row">
                    <button type="button" className="btn btn-xs btn-danger" disabled={busy} id="confirm-remove-map"
                      onClick={() => { setConfirmId(''); void library.remove(selected.id); }}>Confirm removal</button>
                    <button type="button" className="btn btn-xs" onClick={() => setConfirmId('')}>Cancel</button>
                  </div>
                </>
              ) : (
                <div className="action-row">
                  <button type="button" className="btn btn-xs btn-primary" id="open-browser-map"
                    disabled={removing} onClick={() => onOpen(selected)}>Open map</button>
                  <button type="button" className="btn btn-xs" id="pair-browser-map"
                    disabled={detecting || removing || selected.id === active?.id}
                    onClick={() => onPair(selected)}>Detect pair</button>
                  <button type="button" className="btn btn-xs btn-danger" id="remove-browser-map"
                    disabled={busy} onClick={() => setConfirmId(selected.id)}>Remove…</button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
