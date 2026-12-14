import { useLayoutEffect, useRef } from 'react';
import type { RenderableMapSource } from '../map/canvasRenderer';

interface CampaignStartProps {
  sample: RenderableMapSource;
  error: string | null;
  loading: boolean;
  canAutosave: boolean;
  onOpenMap: () => void;
  onImport: () => void;
  onTrySample: () => void;
}

export function CampaignStart({
  sample, error, loading, canAutosave, onOpenMap, onImport, onTrySample,
}: CampaignStartProps) {
  const preview = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    // Crop the western coast and compass from the existing sample sheet.
    preview.current?.getContext('2d')?.drawImage(sample, 80, 120, 960, 1320, 0, 0, 960, 1320);
  }, [sample]);

  return (
    <main className="campaign-start" aria-labelledby="start-title">
      <div className="start-sheet">
        <div className="start-chart" aria-hidden="true">
          <canvas width={960} height={1320} ref={preview} />
        </div>
        <div className="start-content">
          <p className="start-edition">C1028 &nbsp; / &nbsp; ACKS II</p>
          <h1 id="start-title">Campaign atlas</h1>
          <p>Drop a map image or campaign JSON here, or choose a file from your device.</p>
          <div className="start-actions">
            <button type="button" className="btn btn-primary" id="start-open-map" onClick={onOpenMap}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 5.5 9 3l6 2.5L21 3v15.5L15 21l-6-2.5L3 21zM9 3v15.5M15 5.5V21" />
              </svg>
              Open map
            </button>
            <button type="button" className="btn" id="start-import" onClick={onImport}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 3h9l5 5v13H6v-4M15 3v5h5M2 12h11m-4-4 4 4-4 4" />
              </svg>
              Import campaign
            </button>
            <button type="button" className="btn" id="start-sample" onClick={onTrySample}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9.5" />
                <path d="m16.5 7.5-2.8 6.2-6.2 2.8 2.8-6.2z" />
              </svg>
              Try sample
            </button>
          </div>
          {loading && <p role="status">Opening map…</p>}
          {error && <p className="start-error" role="alert">{error}</p>}
          <div className="start-note">
            <strong>Moving a campaign?</strong> Import the <code>.c1028.json</code> file first, then reattach the original map.
            <p>{canAutosave
              ? 'Saves stay in this browser profile. Keep backups of both files.'
              : 'Autosave is unavailable. Export your campaign before closing this tab.'}</p>
          </div>
        </div>
      </div>
    </main>
  );
}
