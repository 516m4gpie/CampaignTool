import { memo, useRef, useState } from 'react';
import type { GridDetectionResult } from '../geometry/gridDetector';
import {
  clampPixelsPerMile,
  computeHexMetrics,
  computePixelsPerMileFromSegment,
  segmentDistancePx,
  type HexGridConfig,
  type HexOrientation,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import type { LocalReferenceMapEntry } from '../map/imageLoader';
import type { Point } from '../map/viewport';
import { DraftNumberInput } from './DraftNumberInput';
import type { MapInteractionMode } from './MapViewport';

interface GridControlsPanelProps {
  currentMapName: string;
  localMaps: readonly LocalReferenceMapEntry[];
  config: HexGridConfig;
  calibration: ScaleCalibration;
  interactionMode: MapInteractionMode;
  calibrationPoints: { pointA: Point | null; pointB: Point | null };
  isDetectingGrid: boolean;
  lastDetection: GridDetectionResult | null;
  detectionError: string | null;
  onDetectFromCurrentMap: () => void;
  onDetectFromPairedLocalUrl: (url: string, name: string) => void;
  onDetectFromPairedFile: (file: File) => void;
  onChangeConfig: (patch: Partial<HexGridConfig>) => void;
  onChangeCalibration: (next: ScaleCalibration) => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onResetCalibrationPoints: () => void;
  onResetArratPreset: () => void;
  onClose: () => void;
}

const COLOR_SWATCHES: Array<{ label: string; value: string }> = [
  { label: 'Cartographer Ink', value: '#1f1a14' },
  { label: 'Antique Brass', value: '#c9a66b' },
  { label: 'Parchment Ivory', value: '#f2ead7' },
  { label: 'Alignment Cyan', value: '#22d3ee' },
  { label: 'Crimson Reference', value: '#dc4c3e' },
];

export const GridControlsPanel = memo(function GridControlsPanel({
  currentMapName,
  localMaps,
  config,
  calibration,
  interactionMode,
  calibrationPoints,
  isDetectingGrid,
  lastDetection,
  detectionError,
  onDetectFromCurrentMap,
  onDetectFromPairedLocalUrl,
  onDetectFromPairedFile,
  onChangeConfig,
  onChangeCalibration,
  onChangeInteractionMode,
  onResetCalibrationPoints,
  onResetArratPreset,
  onClose,
}: GridControlsPanelProps) {
  const pairFileInputRef = useRef<HTMLInputElement | null>(null);
  const [knownMilesInput, setKnownMilesInput] = useState<string>('60');
  const [calibrationError, setCalibrationError] = useState<string | null>(null);

  const otherLocalMaps = localMaps.filter((m) => m.name !== currentMapName);
  const defaultPartner =
    otherLocalMaps.find((m) => m.name.toLowerCase().includes('hex') && m.name.endsWith('.webp')) ??
    otherLocalMaps[0] ??
    null;
  const [selectedPairUrl, setSelectedPairUrl] = useState<string>(defaultPartner?.url ?? '');

  const effectivePairUrl = otherLocalMaps.some((m) => m.url === selectedPairUrl)
    ? selectedPairUrl
    : (defaultPartner?.url ?? '');

  const metrics = computeHexMetrics(config.hexMiles, calibration.pixelsPerMile);
  const measuredPx =
    calibrationPoints.pointA && calibrationPoints.pointB
      ? segmentDistancePx(calibrationPoints.pointA, calibrationPoints.pointB)
      : null;

  const handlePixelsPerMileCommit = (parsed: number) => {
    if (Number.isFinite(parsed) && parsed > 0) {
      onChangeCalibration({
        ...calibration,
        pixelsPerMile: clampPixelsPerMile(parsed),
      });
    }
  };

  const handleHexHeightPxCommit = (parsed: number) => {
    if (Number.isFinite(parsed) && parsed > 0) {
      onChangeCalibration({
        ...calibration,
        pixelsPerMile: clampPixelsPerMile(parsed / config.hexMiles),
      });
    }
  };

  const handleOriginCommit = (axis: 'originX' | 'originY', parsed: number) => {
    if (Number.isFinite(parsed)) {
      onChangeConfig({ [axis]: parsed });
    }
  };

  const nudgeOrigin = (dx: number, dy: number) => {
    onChangeConfig({
      originX: Number((config.originX + dx).toFixed(2)),
      originY: Number((config.originY + dy).toFixed(2)),
    });
  };

  const handleOrientationChange = (orientation: HexOrientation) => {
    onChangeConfig({ orientation });
  };

  const handleStartCalibration = () => {
    setCalibrationError(null);
    if (interactionMode === 'calibrate-scale') {
      onChangeInteractionMode('select');
      onResetCalibrationPoints();
    } else {
      onResetCalibrationPoints();
      onChangeInteractionMode('calibrate-scale');
    }
  };

  const handleApplySegmentCalibration = () => {
    setCalibrationError(null);
    if (!calibrationPoints.pointA || !calibrationPoints.pointB) {
      setCalibrationError('Click two points on the map first.');
      return;
    }
    const miles = Number.parseFloat(knownMilesInput);
    try {
      const nextPpm = computePixelsPerMileFromSegment(
        calibrationPoints.pointA,
        calibrationPoints.pointB,
        miles,
      );
      onChangeCalibration({
        pixelsPerMile: Number(nextPpm.toFixed(4)),
        referenceSegment: {
          pointA: calibrationPoints.pointA,
          pointB: calibrationPoints.pointB,
          knownMiles: miles,
        },
      });
      onChangeInteractionMode('select');
    } catch (err) {
      setCalibrationError(
        err instanceof Error ? err.message : 'Invalid calibration measurement.',
      );
    }
  };

  const handlePairFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onDetectFromPairedFile(file);
    }
    event.target.value = '';
  };

  const handleDetectWithSelectedLocalPair = () => {
    const entry = otherLocalMaps.find((m) => m.url === effectivePairUrl);
    if (entry) {
      onDetectFromPairedLocalUrl(entry.url, entry.name);
    }
  };

  return (
    <aside
      id="grid-controls-panel"
      className="controls-drawer"
      aria-label="Scale calibration and 6-mile hex grid settings"
    >
      <div className="drawer-header">
        <div>
          <h2 className="drawer-title">6-Mile Hex Grid &amp; Scale</h2>
          <p className="drawer-subtitle">
            Auto-detect from map images or configure manually
          </p>
        </div>
        <button
          id="close-grid-panel-btn"
          type="button"
          className="btn-dismiss"
          aria-label="Close Grid and Scale panel"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="drawer-body">
        {/* Stage 2b: Automatic Grid Detection */}
        <section className="drawer-section">
          <h3 className="section-heading">Auto-Detect Hex Grid</h3>
          <p className="field-hint">
            Derive grid geometry automatically from (a) a paired hexless + hexmap image, or
            (b) a single map with drawn hexes.
          </p>

          <input
            ref={pairFileInputRef}
            id="pair-map-file-input"
            type="file"
            accept="image/*"
            className="visually-hidden"
            onChange={handlePairFileInputChange}
          />

          {otherLocalMaps.length > 0 && (
            <div className="field-block">
              <label htmlFor="pair-local-map-select">Paired reference map</label>
              <div className="tag-add-row">
                <select
                  id="pair-local-map-select"
                  className="select-input"
                  value={effectivePairUrl}
                  onChange={(e) => setSelectedPairUrl(e.target.value)}
                  disabled={isDetectingGrid}
                >
                  {otherLocalMaps.map((entry) => (
                    <option key={entry.url} value={entry.url}>
                      {entry.name}
                    </option>
                  ))}
                </select>
                <button
                  id="detect-paired-local-btn"
                  type="button"
                  className="btn btn-primary"
                  disabled={isDetectingGrid || !effectivePairUrl}
                  onClick={handleDetectWithSelectedLocalPair}
                >
                  {isDetectingGrid ? 'Scanning…' : 'Detect Pair'}
                </button>
              </div>
            </div>
          )}

          <div className="two-col-inputs">
            <button
              id="detect-paired-file-btn"
              type="button"
              className="btn"
              disabled={isDetectingGrid}
              title="Compare the currently displayed map against a paired image file"
              onClick={() => pairFileInputRef.current?.click()}
            >
              Pair File…
            </button>
            <button
              id="detect-single-map-btn"
              type="button"
              className="btn"
              disabled={isDetectingGrid}
              title="Estimate hex grid directly from the currently displayed hexmap alone"
              onClick={onDetectFromCurrentMap}
            >
              {isDetectingGrid ? 'Scanning…' : 'Single Map'}
            </button>
          </div>

          {lastDetection && (
            <div id="detection-result-box" className="detection-result-box" role="status">
              <div className="detection-result-header">
                <span>
                  {lastDetection.method === 'paired-diff'
                    ? 'Paired Diff'
                    : 'Single-Image Estimate'}
                </span>
                <span
                  id="detection-confidence-badge"
                  className={`domain-pill domain-pill--${
                    lastDetection.confidence === 'high'
                      ? 'enabled'
                      : lastDetection.confidence === 'medium'
                        ? 'mixed'
                        : 'disabled'
                  }`}
                >
                  {lastDetection.confidence}
                </span>
              </div>
              <div className="detection-result-stats">
                <span>
                  {lastDetection.orientation} · {lastDetection.flatToFlatPx.toFixed(2)} px (
                  {lastDetection.pixelsPerMile.toFixed(2)} px/mi)
                </span>
                <span>
                  Origin: ({lastDetection.originX}, {lastDetection.originY}) ·{' '}
                  {lastDetection.matchedEdges} edges (err {lastDetection.meanResidualPx} px)
                </span>
              </div>
            </div>
          )}

          {detectionError && (
            <p id="detection-error-msg" className="calibration-error" role="alert">
              {detectionError}
            </p>
          )}
        </section>

        <section className="drawer-section">
          <h3 className="section-heading">Visibility &amp; Style</h3>

          <label className="toggle-row" htmlFor="grid-visible-checkbox">
            <span>Show 6-mile hex grid (G)</span>
            <input
              id="grid-visible-checkbox"
              type="checkbox"
              checked={config.visible}
              onChange={(e) => onChangeConfig({ visible: e.target.checked })}
            />
          </label>

          <label className="toggle-row" htmlFor="grid-coords-checkbox">
            <span>Show axial coordinates (q, r)</span>
            <input
              id="grid-coords-checkbox"
              type="checkbox"
              checked={config.showCoordinates}
              onChange={(e) => onChangeConfig({ showCoordinates: e.target.checked })}
            />
          </label>

          <div className="field-block">
            <div className="field-label-row">
              <label htmlFor="grid-opacity-slider">Opacity</label>
              <span id="grid-opacity-value" className="mono-value">
                {Math.round(config.opacity * 100)}%
              </span>
            </div>
            <input
              id="grid-opacity-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(config.opacity * 100)}
              onChange={(e) =>
                onChangeConfig({ opacity: Number(e.target.value) / 100 })
              }
            />
          </div>

          <div className="field-block">
            <div className="field-label-row">
              <label htmlFor="grid-linewidth-slider">Line width</label>
              <span className="mono-value">{config.lineWidth.toFixed(2)} px</span>
            </div>
            <input
              id="grid-linewidth-slider"
              type="range"
              min={0.5}
              max={3}
              step={0.25}
              value={config.lineWidth}
              onChange={(e) =>
                onChangeConfig({ lineWidth: Number(e.target.value) })
              }
            />
          </div>

          <div className="field-block">
            <span className="field-label">Line color</span>
            <div className="swatch-row" role="radiogroup" aria-label="Grid line color">
              {COLOR_SWATCHES.map((swatch) => {
                const active = config.color.toLowerCase() === swatch.value.toLowerCase();
                return (
                  <button
                    key={swatch.value}
                    type="button"
                    className={`color-swatch${active ? ' is-active' : ''}`}
                    style={{ backgroundColor: swatch.value }}
                    title={swatch.label}
                    aria-label={swatch.label}
                    aria-checked={active}
                    role="radio"
                    onClick={() => onChangeConfig({ color: swatch.value })}
                  />
                );
              })}
            </div>
          </div>
        </section>

        <section className="drawer-section">
          <h3 className="section-heading">Orientation &amp; Origin</h3>

          <div className="segmented-control" role="group" aria-label="Hex orientation">
            <button
              id="orientation-flat-btn"
              type="button"
              className={`seg-btn${config.orientation === 'flat-top' ? ' is-active' : ''}`}
              aria-pressed={config.orientation === 'flat-top'}
              onClick={() => handleOrientationChange('flat-top')}
            >
              Flat-top
            </button>
            <button
              id="orientation-pointy-btn"
              type="button"
              className={`seg-btn${config.orientation === 'pointy-top' ? ' is-active' : ''}`}
              aria-pressed={config.orientation === 'pointy-top'}
              onClick={() => handleOrientationChange('pointy-top')}
            >
              Pointy-top
            </button>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="grid-origin-x-input">Origin X (px)</label>
              <DraftNumberInput
                id="grid-origin-x-input"
                step={0.1}
                className="num-input"
                value={config.originX}
                onCommit={(v) => handleOriginCommit('originX', v)}
              />
            </div>
            <div className="field-block">
              <label htmlFor="grid-origin-y-input">Origin Y (px)</label>
              <DraftNumberInput
                id="grid-origin-y-input"
                step={0.1}
                className="num-input"
                value={config.originY}
                onCommit={(v) => handleOriginCommit('originY', v)}
              />
            </div>
          </div>

          <div className="nudge-row" aria-label="Fine origin nudge">
            <button type="button" className="btn btn-xs" onClick={() => nudgeOrigin(-1, 0)}>
              ← 1px
            </button>
            <button type="button" className="btn btn-xs" onClick={() => nudgeOrigin(1, 0)}>
              → 1px
            </button>
            <button type="button" className="btn btn-xs" onClick={() => nudgeOrigin(0, -1)}>
              ↑ 1px
            </button>
            <button type="button" className="btn btn-xs" onClick={() => nudgeOrigin(0, 1)}>
              ↓ 1px
            </button>
          </div>

          <button
            id="pick-origin-btn"
            type="button"
            className={`btn btn-full${interactionMode === 'pick-origin' ? ' btn-active-tool' : ''}`}
            aria-pressed={interactionMode === 'pick-origin'}
            onClick={() =>
              onChangeInteractionMode(
                interactionMode === 'pick-origin' ? 'select' : 'pick-origin',
              )
            }
          >
            {interactionMode === 'pick-origin'
              ? 'Click a hex center on map… (Cancel)'
              : 'Pick Origin on Map'}
          </button>
        </section>

        <section className="drawer-section">
          <h3 className="section-heading">Manual Scale Calibration</h3>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="scale-ppm-input">Pixels / mile</label>
              <DraftNumberInput
                id="scale-ppm-input"
                min={0.5}
                max={1000}
                step={0.1}
                className="num-input"
                value={Number(calibration.pixelsPerMile.toFixed(4))}
                onCommit={handlePixelsPerMileCommit}
              />
            </div>
            <div className="field-block">
              <label htmlFor="scale-hex-px-input">6-mi flat-to-flat (px)</label>
              <DraftNumberInput
                id="scale-hex-px-input"
                min={3}
                max={6000}
                step={0.5}
                className="num-input"
                value={Number(metrics.flatToFlatPx.toFixed(2))}
                onCommit={handleHexHeightPxCommit}
              />
            </div>
          </div>

          <div className="metrics-summary">
            <span>Circumradius: {metrics.radiusPx.toFixed(2)} px</span>
            <span>Vertex-to-vertex: {metrics.pointToPointPx.toFixed(2)} px</span>
          </div>

          <button
            id="measure-distance-btn"
            type="button"
            className={`btn btn-full${interactionMode === 'calibrate-scale' ? ' btn-active-tool' : ''}`}
            aria-pressed={interactionMode === 'calibrate-scale'}
            onClick={handleStartCalibration}
          >
            {interactionMode === 'calibrate-scale'
              ? 'Cancel Distance Measurement'
              : 'Calibrate by 2-Point Distance'}
          </button>

          {(interactionMode === 'calibrate-scale' || measuredPx !== null) && (
            <div id="calibration-tool-box" className="calibration-box">
              <p className="calibration-status">
                {!calibrationPoints.pointA
                  ? '1. Click Point A on the map.'
                  : !calibrationPoints.pointB
                    ? '2. Click Point B on the map.'
                    : `Measured: ${measuredPx!.toFixed(2)} px`}
              </p>

              <div className="calibration-apply-row">
                <label htmlFor="known-miles-input" className="visually-hidden">
                  Known distance in miles
                </label>
                <input
                  id="known-miles-input"
                  type="number"
                  min={0.1}
                  step={1}
                  className="num-input"
                  value={knownMilesInput}
                  onChange={(e) => setKnownMilesInput(e.target.value)}
                  placeholder="Miles"
                />
                <span className="unit-suffix">miles</span>
                <button
                  id="apply-calibration-btn"
                  type="button"
                  className="btn btn-primary"
                  disabled={measuredPx === null}
                  onClick={handleApplySegmentCalibration}
                >
                  Apply
                </button>
              </div>

              {calibrationError && (
                <p className="calibration-error" role="alert">
                  {calibrationError}
                </p>
              )}
            </div>
          )}
        </section>

        <section className="drawer-section drawer-footer-section">
          <button
            id="reset-arrat-preset-btn"
            type="button"
            className="btn btn-full"
            onClick={onResetArratPreset}
          >
            Reset to Arrat 6-mi Preset (24 px/mi)
          </button>
        </section>
      </div>
    </aside>
  );
});
