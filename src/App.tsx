import { useCallback, useEffect, useRef, useState } from 'react';
import { MapViewport, type MapViewportHandle } from './components/MapViewport';
import {
  fetchLocalReferenceMaps,
  loadImageFromFile,
  loadImageFromUrl,
  type LoadedMapImage,
  type LocalReferenceMapEntry,
} from './map/imageLoader';
import { createSampleCartographicMap } from './map/sampleMap';
import type { Point } from './map/viewport';

function formatZoomPercent(scale: number): string {
  const pct = scale * 100;
  if (pct >= 100) {
    return `${Math.round(pct)}%`;
  }
  if (pct >= 10) {
    return `${pct.toFixed(1)}%`;
  }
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

export function App() {
  const viewportRef = useRef<MapViewportHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [mapImage, setMapImage] = useState<LoadedMapImage>(() =>
    createSampleCartographicMap(),
  );
  const [localMaps, setLocalMaps] = useState<LocalReferenceMapEntry[]>([]);
  const [selectedLocalUrl, setSelectedLocalUrl] = useState<string>('');
  const [scale, setScale] = useState<number>(1);
  const [cursorPoint, setCursorPoint] = useState<Point | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sampleNoticeDismissed, setSampleNoticeDismissed] = useState<boolean>(false);

  const replaceMapImage = useCallback((next: LoadedMapImage) => {
    setMapImage((previous) => {
      previous.revoke?.();
      return next;
    });
    setErrorMessage(null);
    setCursorPoint(null);
  }, []);

  // Revoke any object URL on unmount
  useEffect(() => {
    return () => {
      mapImage.revoke?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-discover map images placed in the local gitignored references/ directory
  useEffect(() => {
    let cancelled = false;
    async function initLocalMaps() {
      const discovered = await fetchLocalReferenceMaps();
      if (cancelled || discovered.length === 0) {
        return;
      }
      setLocalMaps(discovered);
      const first = discovered[0];
      setIsLoading(true);
      try {
        const loaded = await loadImageFromUrl(first.url, first.name, 'local-reference');
        if (!cancelled) {
          setSelectedLocalUrl(first.url);
          replaceMapImage(loaded);
        } else {
          loaded.revoke?.();
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(err instanceof Error ? err.message : 'Failed to load local map.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }
    void initLocalMaps();
    return () => {
      cancelled = true;
    };
  }, [replaceMapImage]);

  const handleOpenFile = useCallback(
    async (file: File) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const loaded = await loadImageFromFile(file);
        setSelectedLocalUrl('');
        replaceMapImage(loaded);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Could not open map image.');
      } finally {
        setIsLoading(false);
      }
    },
    [replaceMapImage],
  );

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleOpenFile(file);
    }
    // Reset input so re-selecting the same filename triggers onChange
    event.target.value = '';
  };

  const handleSelectLocalMap = async (event: React.ChangeEvent<HTMLSelectElement>) => {
    const url = event.target.value;
    if (!url) return;
    const match = localMaps.find((entry) => entry.url === url);
    if (!match) return;

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const loaded = await loadImageFromUrl(match.url, match.name, 'local-reference');
      setSelectedLocalUrl(match.url);
      replaceMapImage(loaded);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load selected map.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleOpenFile(file);
    }
  };

  return (
    <div
      className="app-shell"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <header className="topbar">
        <div className="topbar-left">
          <h1 className="brand-title">C1028</h1>
          <span className="topbar-divider" aria-hidden="true" />
          <div className="map-meta">
            <span id="map-name-label" className="map-name" title={mapImage.name}>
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
              onChange={handleSelectLocalMap}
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
            ref={fileInputRef}
            id="map-file-input"
            type="file"
            accept="image/*"
            className="visually-hidden"
            onChange={handleFileInputChange}
          />
          <button
            id="open-map-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
          >
            {isLoading ? 'Loading…' : 'Open Map Image'}
          </button>

          <span className="topbar-divider" aria-hidden="true" />

          <div className="control-group" role="group" aria-label="Zoom controls">
            <button
              id="zoom-out-btn"
              type="button"
              className="btn btn-icon"
              title="Zoom out (-)"
              aria-label="Zoom out"
              onClick={() => viewportRef.current?.zoomOut()}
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
              onClick={() => viewportRef.current?.zoomIn()}
            >
              +
            </button>
          </div>

          <button
            id="fit-view-btn"
            type="button"
            className="btn"
            title="Fit map to viewport (0 or F)"
            onClick={() => viewportRef.current?.fitToView()}
          >
            Fit
          </button>
          <button
            id="actual-size-btn"
            type="button"
            className="btn"
            title="Actual pixel size 100% (1)"
            onClick={() => viewportRef.current?.resetActualSize()}
          >
            100%
          </button>
        </nav>
      </header>

      <main className="workspace">
        <MapViewport
          ref={viewportRef}
          mapImage={mapImage}
          onScaleChange={setScale}
          onCursorChange={setCursorPoint}
        />

        {mapImage.source === 'sample' && !sampleNoticeDismissed && (
          <aside
            id="sample-map-notice"
            className="floating-notice"
            role="status"
            aria-live="polite"
          >
            <div className="floating-notice-text">
              <strong>Sample reference sheet active.</strong> No map image was detected in{' '}
              <code>references/</code>. Drop your map image onto this window, click{' '}
              <em>Open Map Image</em>, or place it in <code>references/</code> for automatic
              loading.
            </div>
            <button
              id="dismiss-sample-notice-btn"
              type="button"
              className="btn-dismiss"
              aria-label="Dismiss notice"
              onClick={() => setSampleNoticeDismissed(true)}
            >
              ×
            </button>
          </aside>
        )}

        {errorMessage && (
          <div id="error-banner" className="error-banner" role="alert">
            <span>{errorMessage}</span>
            <button
              id="dismiss-error-btn"
              type="button"
              className="btn-dismiss"
              aria-label="Dismiss error"
              onClick={() => setErrorMessage(null)}
            >
              ×
            </button>
          </div>
        )}

        <footer className="status-hud" aria-label="Map coordinates and controls">
          <span id="cursor-coords-readout" className="hud-coords">
            {cursorPoint
              ? `Image px: ${Math.round(cursorPoint.x)}, ${Math.round(cursorPoint.y)}`
              : 'Image px: —'}
          </span>
          <span className="hud-separator" aria-hidden="true">
            ·
          </span>
          <span className="hud-hint">
            Drag to pan · Scroll to zoom · Double-click to zoom in · Keys: + − 0 1 Arrows
          </span>
        </footer>

        {isDraggingFile && (
          <div id="drop-overlay" className="drop-overlay" aria-hidden="true">
            <div className="drop-overlay-card">
              <div className="drop-overlay-title">Drop Map Image to View</div>
              <div className="drop-overlay-subtitle">
                PNG, JPEG, WebP, BMP, SVG — original file is read-only and never modified
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
