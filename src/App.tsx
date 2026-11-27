import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPPORTED_RESOLUTIONS,
  countEditedHexesAcrossLayers,
  createEmptyMultiscaleLayers,
  createHistoryState,
  getLayerForResolution,
  hexKey,
  parseHexKey,
  pushHistoryState,
  redoHistoryState,
  undoHistoryState,
  updateHexRecords,
  withUpdatedLayerForResolution,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
  type UndoRedoState,
} from './campaign/hexData';
import { GridControlsPanel } from './components/GridControlsPanel';
import { HexInspectorPanel } from './components/HexInspectorPanel';
import {
  MapViewport,
  type MapInteractionMode,
  type MapViewportHandle,
} from './components/MapViewport';
import {
  detectHexGridFromPairedImages,
  detectHexGridFromSingleImage,
  type GridDetectionResult,
} from './geometry/gridDetector';
import {
  ARRAT_DEFAULT_CALIBRATION,
  ARRAT_DEFAULT_HEX_GRID,
  computeHexMetrics,
  formatHexCoord,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from './geometry/hexGrid';
import {
  computeCoarseHexesWithFineOverrides,
  resolveHexAtResolution,
} from './geometry/multiscale';
import {
  MIN_SCREEN_HEX_PX_FOR_GRID,
  type HexOverlayMode,
} from './map/canvasRenderer';
import {
  fetchLocalReferenceMaps,
  loadImageFromFile,
  loadImageFromUrl,
  type LoadedMapImage,
  type LocalReferenceMapEntry,
} from './map/imageLoader';
import { createSampleCartographicMap } from './map/sampleMap';
import type { Point } from './map/viewport';
import {
  CAMPAIGN_SCHEMA_VERSION,
  buildCampaignDownloadFilename,
  loadCampaignFromStorage,
  parseAndMigrateCampaignDocument,
  saveCampaignToStorage,
  serializeCampaignDocument,
  type CampaignDocumentV2,
} from './persistence/campaignFile';

type ActiveDrawer = 'none' | 'inspector' | 'grid';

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

export function App() {
  const viewportRef = useRef<MapViewportHandle | null>(null);
  const mapFileInputRef = useRef<HTMLInputElement | null>(null);
  const campaignFileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [initialCampaign] = useState<CampaignDocumentV2>(() =>
    loadCampaignFromStorage(window.localStorage),
  );
  const [campaignName, setCampaignName] = useState<string>(initialCampaign.campaignName);
  const [hexGridConfig, setHexGridConfig] = useState<HexGridConfig>({
    ...initialCampaign.grid,
    hexMiles: 6,
  });
  const [activeResolution, setActiveResolution] = useState<HexResolutionMiles>(
    initialCampaign.grid.hexMiles === 3 || initialCampaign.grid.hexMiles === 1
      ? initialCampaign.grid.hexMiles
      : 6,
  );
  const [calibration, setCalibration] = useState<ScaleCalibration>(
    initialCampaign.calibration,
  );
  const [hexHistory, setHexHistory] = useState<UndoRedoState<MultiscaleHexLayers>>(() =>
    createHistoryState({
      hexes6mi: initialCampaign.hexes6mi,
      hexes3mi: initialCampaign.hexes3mi,
      hexes1mi: initialCampaign.hexes1mi,
    }),
  );

  const [overlayMode, setOverlayMode] = useState<HexOverlayMode>('terrain');
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [interactionMode, setInteractionMode] = useState<MapInteractionMode>('select');
  const [selectedHexKeys, setSelectedHexKeys] = useState<Set<string>>(() => new Set());
  const [calibrationPoints, setCalibrationPoints] = useState<{
    pointA: Point | null;
    pointB: Point | null;
  }>({ pointA: null, pointB: null });

  const [mapImage, setMapImage] = useState<LoadedMapImage>(() =>
    createSampleCartographicMap(),
  );
  const [localMaps, setLocalMaps] = useState<LocalReferenceMapEntry[]>([]);
  const [selectedLocalUrl, setSelectedLocalUrl] = useState<string>('');
  const [scale, setScale] = useState<number>(1);
  const [cursorPoint, setCursorPoint] = useState<Point | null>(null);
  const [hoveredHex, setHoveredHex] = useState<AxialCoord | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDetectingGrid, setIsDetectingGrid] = useState<boolean>(false);
  const [lastDetection, setLastDetection] = useState<GridDetectionResult | null>(null);
  const [detectionError, setDetectionError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [sampleNoticeDismissed, setSampleNoticeDismissed] = useState<boolean>(false);

  const hexLayers = hexHistory.present;
  const layerCounts = useMemo(() => countEditedHexesAcrossLayers(hexLayers), [hexLayers]);

  const coarseHexesWithOverrides = useMemo(
    () =>
      computeCoarseHexesWithFineOverrides(
        activeResolution,
        hexLayers,
        hexGridConfig,
        calibration,
      ),
    [activeResolution, hexLayers, hexGridConfig, calibration],
  );

  const activeScreenHexPx =
    computeHexMetrics(activeResolution, calibration.pixelsPerMile).flatToFlatPx * scale;
  const gridTooDenseToDraw =
    hexGridConfig.visible && activeScreenHexPx < MIN_SCREEN_HEX_PX_FOR_GRID;

  const selectedCoords = useMemo<AxialCoord[]>(() => {
    const coords: AxialCoord[] = [];
    for (const key of selectedHexKeys) {
      const parsed = parseHexKey(key);
      if (parsed) coords.push(parsed);
    }
    return coords;
  }, [selectedHexKeys]);

  const buildCurrentCampaignDocument = useCallback((): CampaignDocumentV2 => {
    return {
      schemaVersion: CAMPAIGN_SCHEMA_VERSION,
      app: 'C1028',
      campaignName: campaignName.trim() || 'Arrat Campaign',
      updatedAt: new Date().toISOString(),
      mapReference: {
        fileName: mapImage.source === 'sample' ? null : mapImage.name,
        width: mapImage.width,
        height: mapImage.height,
      },
      calibration,
      grid: { ...hexGridConfig, hexMiles: activeResolution },
      hexes6mi: hexLayers.hexes6mi,
      hexes3mi: hexLayers.hexes3mi,
      hexes1mi: hexLayers.hexes1mi,
    };
  }, [
    campaignName,
    mapImage.source,
    mapImage.name,
    mapImage.width,
    mapImage.height,
    calibration,
    hexGridConfig,
    activeResolution,
    hexLayers,
  ]);

  useEffect(() => {
    saveCampaignToStorage(window.localStorage, buildCurrentCampaignDocument());
  }, [buildCurrentCampaignDocument]);

  useEffect(() => {
    if (!statusToast) return;
    const timer = window.setTimeout(() => setStatusToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [statusToast]);

  const replaceMapImage = useCallback((next: LoadedMapImage) => {
    setMapImage((previous) => {
      previous.revoke?.();
      return next;
    });
    setErrorMessage(null);
    setCursorPoint(null);
    setHoveredHex(null);
  }, []);

  useEffect(() => {
    return () => {
      mapImage.revoke?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initLocalMaps() {
      const discovered = await fetchLocalReferenceMaps();
      if (cancelled || discovered.length === 0) return;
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
        if (!cancelled) setIsLoading(false);
      }
    }
    void initLocalMaps();
    return () => {
      cancelled = true;
    };
  }, [replaceMapImage]);

  const handleOpenMapFile = useCallback(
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

  const handleLoadCampaignFile = useCallback(async (file: File) => {
    setErrorMessage(null);
    try {
      const text = await file.text();
      const loaded = parseAndMigrateCampaignDocument(text);
      setCampaignName(loaded.campaignName);
      setCalibration(loaded.calibration);
      setHexGridConfig({ ...loaded.grid, hexMiles: 6 });
      setActiveResolution(
        loaded.grid.hexMiles === 3 || loaded.grid.hexMiles === 1
          ? loaded.grid.hexMiles
          : 6,
      );
      setHexHistory(
        createHistoryState({
          hexes6mi: loaded.hexes6mi,
          hexes3mi: loaded.hexes3mi,
          hexes1mi: loaded.hexes1mi,
        }),
      );
      setSelectedHexKeys(new Set());
      setInteractionMode('select');
      setCalibrationPoints({ pointA: null, pointB: null });
      const counts = countEditedHexesAcrossLayers({
        hexes6mi: loaded.hexes6mi,
        hexes3mi: loaded.hexes3mi,
        hexes1mi: loaded.hexes1mi,
      });
      setStatusToast(`Loaded "${loaded.campaignName}" (${counts.total} edited hexes).`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load campaign JSON file.',
      );
    }
  }, []);

  const handleSaveCampaignFile = useCallback(() => {
    const doc = buildCurrentCampaignDocument();
    const json = serializeCampaignDocument(doc);
    const filename = buildCampaignDownloadFilename(doc.campaignName);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusToast(`Saved ${filename} (${layerCounts.total} edited hexes).`);
  }, [buildCurrentCampaignDocument, layerCounts.total]);

  const handleResetCampaign = useCallback(() => {
    setCampaignName('Arrat Campaign');
    setHexHistory(createHistoryState(createEmptyMultiscaleLayers()));
    setSelectedHexKeys(new Set());
    setStatusToast('Cleared campaign hex data.');
  }, []);

  const handleMapFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void handleOpenMapFile(file);
    event.target.value = '';
  };

  const handleCampaignFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void handleLoadCampaignFile(file);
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

  const handleSwitchResolution = useCallback((nextRes: HexResolutionMiles) => {
    setActiveResolution(nextRes);
    setSelectedHexKeys(new Set());
    setHoveredHex(null);
  }, []);

  const handleUpdateGridConfig = useCallback((patch: Partial<HexGridConfig>) => {
    setHexGridConfig((prev) => ({ ...prev, ...patch, hexMiles: 6 }));
  }, []);

  const handleToggleGrid = useCallback(() => {
    setHexGridConfig((prev) => ({ ...prev, visible: !prev.visible }));
  }, []);

  const handleResetArratPreset = useCallback(() => {
    setHexGridConfig({ ...ARRAT_DEFAULT_HEX_GRID });
    setCalibration({ ...ARRAT_DEFAULT_CALIBRATION });
    setInteractionMode('select');
    setCalibrationPoints({ pointA: null, pointB: null });
    setLastDetection(null);
    setDetectionError(null);
  }, []);

  const applyDetectionResult = useCallback((result: GridDetectionResult) => {
    setCalibration({ pixelsPerMile: result.pixelsPerMile });
    setHexGridConfig((prev) => ({
      ...prev,
      visible: true,
      orientation: result.orientation,
      originX: result.originX,
      originY: result.originY,
    }));
    setLastDetection(result);
    setDetectionError(null);
    setStatusToast(
      `Detected ${result.orientation} 6-mi grid (${result.flatToFlatPx.toFixed(1)} px · ${result.pixelsPerMile.toFixed(2)} px/mi · ${result.confidence} confidence).`,
    );
  }, []);

  const handleDetectFromCurrentMap = useCallback(async () => {
    setIsDetectingGrid(true);
    setDetectionError(null);
    await new Promise((resolve) => window.setTimeout(resolve, 16));
    try {
      const result = detectHexGridFromSingleImage(
        mapImage.element,
        { width: mapImage.width, height: mapImage.height },
        6,
      );
      applyDetectionResult(result);
    } catch (err) {
      setDetectionError(
        err instanceof Error ? err.message : 'Single-image hex grid detection failed.',
      );
    } finally {
      setIsDetectingGrid(false);
    }
  }, [applyDetectionResult, mapImage]);

  const runPairedDetection = useCallback(
    async (partnerLoader: () => Promise<LoadedMapImage>) => {
      setIsDetectingGrid(true);
      setDetectionError(null);
      await new Promise((resolve) => window.setTimeout(resolve, 16));
      let partner: LoadedMapImage | null = null;
      try {
        partner = await partnerLoader();
        const result = detectHexGridFromPairedImages(
          mapImage.element,
          { width: mapImage.width, height: mapImage.height },
          partner.element,
          { width: partner.width, height: partner.height },
          6,
        );
        applyDetectionResult(result);
      } catch (err) {
        setDetectionError(
          err instanceof Error ? err.message : 'Paired hex grid detection failed.',
        );
      } finally {
        partner?.revoke?.();
        setIsDetectingGrid(false);
      }
    },
    [applyDetectionResult, mapImage],
  );

  const handleDetectFromPairedLocalUrl = useCallback(
    (url: string, name: string) => {
      void runPairedDetection(() => loadImageFromUrl(url, name, 'local-reference'));
    },
    [runPairedDetection],
  );

  const handleDetectFromPairedFile = useCallback(
    (file: File) => {
      void runPairedDetection(() => loadImageFromFile(file));
    },
    [runPairedDetection],
  );

  const handleCursorChange = useCallback(
    (point: Point | null, hex: AxialCoord | null) => {
      setCursorPoint(point);
      setHoveredHex(hex);
    },
    [],
  );

  const handleHexClick = useCallback((coord: AxialCoord, additive: boolean) => {
    const key = hexKey(coord);
    setSelectedHexKeys((prev) => {
      if (additive) {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }
      return new Set([key]);
    });
    setActiveDrawer((curr) => (curr === 'none' ? 'inspector' : curr));
  }, []);

  const handlePaintHexes = useCallback(
    (coords: AxialCoord[], action: 'add' | 'remove') => {
      if (coords.length === 0) return;
      setSelectedHexKeys((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const coord of coords) {
          const key = hexKey(coord);
          if (action === 'add') {
            if (!next.has(key)) {
              next.add(key);
              changed = true;
            }
          } else if (next.has(key)) {
            next.delete(key);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      if (action === 'add') {
        setActiveDrawer((curr) => (curr === 'none' ? 'inspector' : curr));
      }
    },
    [],
  );

  const handleClearSelection = useCallback(() => {
    setSelectedHexKeys(new Set());
  }, []);

  /**
   * Edits selected hexes on the active resolution layer.
   * When creating a brand-new 3-mile or 1-mile override on an inherited hex,
   * seeds from the hex's resolved inherited view so partial edits (e.g. toggling
   * Major River or changing terrain) preserve inherited properties cleanly.
   */
  const handleUpdateSelectedHexes = useCallback(
    (updater: (current: HexRecord) => HexRecord) => {
      if (selectedCoords.length === 0) return;
      setHexHistory((prev) => {
        const layers = prev.present;
        const activeLayer = getLayerForResolution(layers, activeResolution);
        const updatedLayer = updateHexRecords(activeLayer, selectedCoords, (storedOrDefault) => {
          const key = hexKey({ q: storedOrDefault.q, r: storedOrDefault.r });
          const hasDirect = key in activeLayer;
          const baseRecord =
            hasDirect || activeResolution === 6
              ? storedOrDefault
              : resolveHexAtResolution(
                  { q: storedOrDefault.q, r: storedOrDefault.r },
                  activeResolution,
                  layers,
                  hexGridConfig,
                  calibration,
                ).record;
          return updater(baseRecord);
        });
        return pushHistoryState(
          prev,
          withUpdatedLayerForResolution(layers, activeResolution, updatedLayer),
        );
      });
    },
    [selectedCoords, activeResolution, hexGridConfig, calibration],
  );

  const handleUndo = useCallback(() => {
    setHexHistory((prev) => undoHistoryState(prev));
  }, []);

  const handleRedo = useCallback(() => {
    setHexHistory((prev) => redoHistoryState(prev));
  }, []);

  const handleMapClick = useCallback(
    (imagePoint: Point) => {
      if (interactionMode === 'pick-origin') {
        setHexGridConfig((prev) => ({
          ...prev,
          visible: true,
          originX: Number(imagePoint.x.toFixed(1)),
          originY: Number(imagePoint.y.toFixed(1)),
        }));
        setInteractionMode('select');
        return;
      }

      if (interactionMode === 'calibrate-scale') {
        setCalibrationPoints((prev) => {
          if (!prev.pointA || (prev.pointA && prev.pointB)) {
            return { pointA: imagePoint, pointB: null };
          }
          return { pointA: prev.pointA, pointB: imagePoint };
        });
      }
    },
    [interactionMode],
  );

  const handleEscapeShortcut = useCallback(() => {
    if (interactionMode !== 'select') {
      setInteractionMode('select');
      setCalibrationPoints({ pointA: null, pointB: null });
    } else if (selectedHexKeys.size > 0) {
      setSelectedHexKeys(new Set());
    }
  }, [interactionMode, selectedHexKeys.size]);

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
    if (dragDepthRef.current === 0) setIsDraggingFile(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.json') || file.type === 'application/json') {
      void handleLoadCampaignFile(file);
    } else {
      void handleOpenMapFile(file);
    }
  };

  const isBrushActive =
    interactionMode === 'paint-select' || interactionMode === 'paint-deselect';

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
            ref={mapFileInputRef}
            id="map-file-input"
            type="file"
            accept="image/*"
            className="visually-hidden"
            onChange={handleMapFileInputChange}
          />
          <input
            ref={campaignFileInputRef}
            id="campaign-file-input"
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            onChange={handleCampaignFileInputChange}
          />

          <div className="control-group" role="group" aria-label="Hex resolution">
            {SUPPORTED_RESOLUTIONS.map((res) => (
              <button
                key={res}
                id={`res-${res}-btn`}
                type="button"
                className={`btn btn-group-item${activeResolution === res ? ' btn-toggled' : ''}`}
                aria-pressed={activeResolution === res}
                title={`Switch hex grid view to ${res}-mile resolution (preserves all campaign data)`}
                onClick={() => handleSwitchResolution(res)}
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
              onClick={() => {
                setInteractionMode('select');
                setCalibrationPoints({ pointA: null, pointB: null });
              }}
            >
              Select
            </button>
            <button
              id="tool-brush-btn"
              type="button"
              className={`btn btn-group-item${isBrushActive ? ' btn-toggled' : ''}`}
              title="Draw over multiple hexes to select them (B · Hold Alt to erase · Space/Middle-drag to pan)"
              onClick={() => {
                setInteractionMode((curr) =>
                  curr === 'paint-select' ? 'select' : 'paint-select',
                );
                setCalibrationPoints({ pointA: null, pointB: null });
              }}
            >
              Brush
            </button>
          </div>

          <select
            id="overlay-mode-select"
            className="local-map-select overlay-select"
            aria-label="Map hex overlay mode"
            value={overlayMode}
            onChange={(e) => setOverlayMode(e.target.value as HexOverlayMode)}
          >
            <option value="terrain">Overlay: Terrain</option>
            <option value="civilization">Overlay: Civilized</option>
            <option value="none">Overlay: None</option>
          </select>

          <button
            id="toggle-grid-btn"
            type="button"
            className={`btn${hexGridConfig.visible ? ' btn-toggled' : ''}`}
            aria-pressed={hexGridConfig.visible}
            title="Toggle hex grid (G)"
            onClick={handleToggleGrid}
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
            onClick={() =>
              setActiveDrawer((curr) => (curr === 'grid' ? 'none' : 'grid'))
            }
          >
            Scale
          </button>

          <button
            id="open-inspector-btn"
            type="button"
            className={`btn${activeDrawer === 'inspector' ? ' btn-toggled' : ''}`}
            aria-expanded={activeDrawer === 'inspector'}
            aria-controls="hex-inspector-panel"
            title="Open Hex Inspector & Campaign Save/Load (I)"
            onClick={() =>
              setActiveDrawer((curr) => (curr === 'inspector' ? 'none' : 'inspector'))
            }
          >
            Inspector{selectedHexKeys.size > 0 ? ` (${selectedHexKeys.size})` : ''}
          </button>

          <button
            id="open-map-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => mapFileInputRef.current?.click()}
            disabled={isLoading}
          >
            {isLoading ? 'Loading…' : 'Open Map'}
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
          hexGridConfig={hexGridConfig}
          activeResolution={activeResolution}
          calibration={calibration}
          overlayMode={overlayMode}
          hexLayers={hexLayers}
          selectedHexKeys={selectedHexKeys}
          coarseHexesWithOverrides={coarseHexesWithOverrides}
          interactionMode={interactionMode}
          calibrationPoints={calibrationPoints}
          onScaleChange={setScale}
          onCursorChange={handleCursorChange}
          onHexClick={handleHexClick}
          onPaintHexes={handlePaintHexes}
          onClearSelection={handleClearSelection}
          onMapClick={handleMapClick}
          onToggleGridShortcut={handleToggleGrid}
          onModeShortcut={setInteractionMode}
          onToggleInspectorShortcut={() =>
            setActiveDrawer((curr) => (curr === 'inspector' ? 'none' : 'inspector'))
          }
          onUndoShortcut={handleUndo}
          onRedoShortcut={handleRedo}
          onEscapeShortcut={handleEscapeShortcut}
        />

        {interactionMode !== 'select' && (
          <div id="mode-banner" className="mode-banner" role="status" aria-live="polite">
            <span>
              {interactionMode === 'paint-select'
                ? `Brush Select (${activeResolution}-mi): Draw over hexes to select (Alt-drag to erase · Space/Middle-drag to pan).`
                : interactionMode === 'paint-deselect'
                  ? `Brush Erase (${activeResolution}-mi): Draw over hexes to remove them from selection.`
                  : interactionMode === 'pick-origin'
                    ? 'Pick Origin Mode: Click the center of hex (0, 0) on the map. Drag still pans.'
                    : !calibrationPoints.pointA
                      ? 'Scale Calibration: Click Point A of a known distance. Drag still pans.'
                      : !calibrationPoints.pointB
                        ? 'Scale Calibration: Click Point B of the known distance.'
                        : 'Scale Calibration: Enter known miles in the Scale panel and click Apply.'}
            </span>
            {isBrushActive && (
              <button
                id="toggle-brush-erase-btn"
                type="button"
                className={`btn btn-xs${interactionMode === 'paint-deselect' ? ' btn-toggled' : ''}`}
                onClick={() =>
                  setInteractionMode((curr) =>
                    curr === 'paint-deselect' ? 'paint-select' : 'paint-deselect',
                  )
                }
              >
                {interactionMode === 'paint-deselect' ? 'Erasing' : 'Erase Mode'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => {
                setInteractionMode('select');
                setCalibrationPoints({ pointA: null, pointB: null });
              }}
            >
              Done (Esc)
            </button>
          </div>
        )}

        {gridTooDenseToDraw && interactionMode === 'select' && (
          <div id="dense-grid-notice" className="mode-banner" role="status">
            <span>
              Zoom in to view the {activeResolution}-mile hex grid (currently{' '}
              {activeScreenHexPx.toFixed(1)} px/hex on screen).
            </span>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => viewportRef.current?.resetActualSize()}
            >
              Zoom 100%
            </button>
          </div>
        )}

        {mapImage.source === 'sample' &&
          !sampleNoticeDismissed &&
          interactionMode === 'select' &&
          !gridTooDenseToDraw && (
            <aside
              id="sample-map-notice"
              className="floating-notice"
              role="status"
              aria-live="polite"
            >
              <div className="floating-notice-text">
                <strong>Sample reference sheet active.</strong> No map image was detected in{' '}
                <code>references/</code>. Drop your map image onto this window, click{' '}
                <em>Open Map</em>, or place it in <code>references/</code> for automatic loading.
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

        {statusToast && (
          <div id="status-toast" className="status-toast" role="status" aria-live="polite">
            <span>{statusToast}</span>
            <button
              type="button"
              className="btn-dismiss"
              aria-label="Dismiss status message"
              onClick={() => setStatusToast(null)}
            >
              ×
            </button>
          </div>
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

        {activeDrawer === 'grid' && (
          <GridControlsPanel
            currentMapName={mapImage.name}
            localMaps={localMaps}
            config={hexGridConfig}
            calibration={calibration}
            interactionMode={interactionMode}
            calibrationPoints={calibrationPoints}
            isDetectingGrid={isDetectingGrid}
            lastDetection={lastDetection}
            detectionError={detectionError}
            onDetectFromCurrentMap={handleDetectFromCurrentMap}
            onDetectFromPairedLocalUrl={handleDetectFromPairedLocalUrl}
            onDetectFromPairedFile={handleDetectFromPairedFile}
            onChangeConfig={handleUpdateGridConfig}
            onChangeCalibration={setCalibration}
            onChangeInteractionMode={setInteractionMode}
            onResetCalibrationPoints={() =>
              setCalibrationPoints({ pointA: null, pointB: null })
            }
            onResetArratPreset={handleResetArratPreset}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {activeDrawer === 'inspector' && (
          <HexInspectorPanel
            campaignName={campaignName}
            onChangeCampaignName={setCampaignName}
            activeResolution={activeResolution}
            hexLayers={hexLayers}
            hexGridConfig={hexGridConfig}
            calibration={calibration}
            selectedCoords={selectedCoords}
            canUndo={hexHistory.past.length > 0}
            canRedo={hexHistory.future.length > 0}
            onUpdateSelectedHexes={handleUpdateSelectedHexes}
            onClearSelection={handleClearSelection}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onSaveCampaign={handleSaveCampaignFile}
            onRequestLoadCampaign={() => campaignFileInputRef.current?.click()}
            onResetCampaign={handleResetCampaign}
            onClose={() => setActiveDrawer('none')}
          />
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
          <span id="cursor-hex-readout" className="hud-hex">
            {hoveredHex
              ? `Hex (${activeResolution} mi): ${formatHexCoord(hoveredHex)}`
              : `Hex (${activeResolution} mi): —`}
          </span>
          <span className="hud-separator" aria-hidden="true">
            ·
          </span>
          <span id="scale-status-readout" className="hud-scale">
            {calibration.pixelsPerMile.toFixed(1)} px/mi
          </span>
          <span className="hud-separator" aria-hidden="true">
            ·
          </span>
          <span id="campaign-count-readout" className="hud-scale">
            {layerCounts.total} edited
          </span>
          <span className="hud-separator" aria-hidden="true">
            ·
          </span>
          <span className="hud-hint">
            Click hex · B: brush · G: grid · I: inspector · Ctrl+Z: undo
          </span>
        </footer>

        {isDraggingFile && (
          <div id="drop-overlay" className="drop-overlay" aria-hidden="true">
            <div className="drop-overlay-card">
              <div className="drop-overlay-title">Drop Map Image or Campaign JSON</div>
              <div className="drop-overlay-subtitle">
                Map images (PNG, WebP, JPG…) load read-only · Campaign files (.json) restore
                saved hex data
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
