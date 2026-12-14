import { CAMPAIGN_SCHEMA_VERSION, type CampaignMapReference } from '../persistence/campaignFile';
import type { MapImageInfo } from '../persistence/mapImageStore';
import type { useMapLibrary } from '../persistence/useMapLibrary';
import { MapLibraryPanel } from './MapLibraryPanel';
import { memo, useRef, useState } from 'react';
import type { GridDetectionResult } from '../geometry/gridDetector';
import {
  computeHexMetrics,
  type HexGridConfig,
  type HexOrientation,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { supportsLocalReferenceMaps, type LoadedMapImage, type LocalReferenceMapEntry } from '../map/imageLoader';
import {
  ACKS_II_DEFAULT_GROWTH_LIMITS,
  C1028_DEFAULT_GROWTH_LIMITS,
  type DemographicRulesConfig,
} from '../simulation/demographicTypes';
import {
  BERGREGAL_PRESET_BY_ID,
  BERGREGAL_PRESET_CATALOG,
  type BergregalPresetId,
  type MiningRulesConfig,
} from '../simulation/miningTypes';
import type { MapInteractionMode } from './MapViewport';

interface MapSetupPanelProps {
  campaignName: string;
  onChangeCampaignName: (name: string) => void;
  mapImage: LoadedMapImage;
  library: ReturnType<typeof useMapLibrary>;
  reference: CampaignMapReference;
  onReattach?: () => void;
  onOpenBrowserMap: (info: MapImageInfo) => void;
  onPairBrowserMap: (info: MapImageInfo) => void;
  localMaps: readonly LocalReferenceMapEntry[];
  selectedLocalUrl: string;
  isLoadingMap: boolean;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  interactionMode: MapInteractionMode;
  isDetectingGrid: boolean;
  lastDetection: GridDetectionResult | null;
  detectionError: string | null;
  demographicRules: DemographicRulesConfig;
  miningRules: MiningRulesConfig;
  onSelectLocalMapUrl: (url: string) => void;
  onUploadMapFile: (file: File) => void;
  onDetectFromCurrentMap: () => void;
  onDetectFromPairedLocalUrl: (url: string, name: string) => void;
  onDetectFromPairedFile: (file: File) => void;
  onChangeGridConfig: (patch: Partial<HexGridConfig>) => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onResetCalibrationPoints: () => void;
  onResetArratPreset: () => void;
  onOpenScalePanel: () => void;
  onChangeDemographicRules: (next: DemographicRulesConfig) => void;
  onChangeMiningRules: (next: MiningRulesConfig) => void;
  onSaveCampaign: () => void;
  onRequestLoadCampaign: () => void;
  onResetCampaign: () => void;
  onClose: () => void;
}

export const MapSetupPanel = memo(function MapSetupPanel({
  campaignName,
  onChangeCampaignName,
  mapImage,
  library,
  reference,
  onReattach,
  onOpenBrowserMap,
  onPairBrowserMap,
  localMaps,
  selectedLocalUrl,
  isLoadingMap,
  hexGridConfig,
  calibration,
  interactionMode,
  isDetectingGrid,
  lastDetection,
  detectionError,
  demographicRules,
  miningRules,
  onSelectLocalMapUrl,
  onUploadMapFile,
  onDetectFromCurrentMap,
  onDetectFromPairedLocalUrl,
  onDetectFromPairedFile,
  onChangeGridConfig,
  onChangeInteractionMode,
  onResetCalibrationPoints,
  onResetArratPreset,
  onOpenScalePanel,
  onChangeDemographicRules,
  onChangeMiningRules,
  onSaveCampaign,
  onRequestLoadCampaign,
  onResetCampaign,
  onClose,
}: MapSetupPanelProps) {
  const primaryMapInputRef = useRef<HTMLInputElement | null>(null);
  const pairMapInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmResetCampaign, setConfirmResetCampaign] = useState(false);

  const otherLocalMaps = localMaps.filter((m) => m.name !== mapImage.name);
  const defaultPartner =
    otherLocalMaps.find((m) => m.name.toLowerCase().includes('hex')) ??
    otherLocalMaps[0] ??
    null;
  const [selectedPairUrl, setSelectedPairUrl] = useState<string>(defaultPartner?.url ?? '');
  const effectivePairUrl = otherLocalMaps.some((m) => m.url === selectedPairUrl)
    ? selectedPairUrl
    : (defaultPartner?.url ?? '');

  const metrics = computeHexMetrics(hexGridConfig.hexMiles, calibration.pixelsPerMile);
  const isC1028Density =
    demographicRules.growthLimitsPer6Mi.outlands === C1028_DEFAULT_GROWTH_LIMITS.outlands &&
    demographicRules.growthLimitsPer6Mi.borderlands === C1028_DEFAULT_GROWTH_LIMITS.borderlands &&
    demographicRules.growthLimitsPer6Mi.civilized === C1028_DEFAULT_GROWTH_LIMITS.civilized;
  const isAcksDensity =
    demographicRules.growthLimitsPer6Mi.outlands === ACKS_II_DEFAULT_GROWTH_LIMITS.outlands &&
    demographicRules.growthLimitsPer6Mi.borderlands === ACKS_II_DEFAULT_GROWTH_LIMITS.borderlands &&
    demographicRules.growthLimitsPer6Mi.civilized === ACKS_II_DEFAULT_GROWTH_LIMITS.civilized;

  const activeBergregalDescription =
    miningRules.bergregalPreset === 'custom'
      ? `Custom rates: ${(miningRules.zehntRate * 100).toFixed(1)}% Zehnt + ${(miningRules.mintPreemptionRate * 100).toFixed(1)}% Mint + ${(miningRules.erbkuxShare * 128).toFixed(1)}/128 Erbkux (configure exact numbers in Settings → Mining & Bergrecht Rules).`
      : BERGREGAL_PRESET_BY_ID[miningRules.bergregalPreset].description;

  const handlePrimaryUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onUploadMapFile(file);
    e.target.value = '';
  };

  const handlePairUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onDetectFromPairedFile(file);
    e.target.value = '';
  };

  const handleBergregalPresetChange = (presetId: BergregalPresetId) => {
    if (presetId === 'custom') {
      onChangeMiningRules({ ...miningRules, bergregalPreset: 'custom' });
      return;
    }
    const preset = BERGREGAL_PRESET_BY_ID[presetId];
    onChangeMiningRules({
      ...miningRules,
      bergregalPreset: presetId,
      zehntRate: preset.zehntRate,
      mintPreemptionRate: preset.mintPreemptionRate,
      erbkuxShare: preset.erbkuxShare,
    });
  };

  return (
    <aside
      id="map-setup-panel"
      className="controls-drawer controls-drawer--wide"
      aria-label="Unified Map Setup and Campaign Rules"
    >
      <div className="drawer-header">
        <div>
          <h2 className="drawer-title">Map Setup &amp; Campaign</h2>
          <p className="drawer-subtitle">
            Open maps, align the hex grid and set campaign rules
          </p>
        </div>
        <button
          id="close-map-setup-btn"
          type="button"
          className="btn-dismiss"
          aria-label="Close Map Setup panel"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="drawer-body">
        <input
          ref={primaryMapInputRef}
          id="setup-primary-map-input"
          type="file"
          accept="image/*"
          className="visually-hidden"
          onChange={handlePrimaryUpload}
        />
        <input
          ref={pairMapInputRef}
          id="setup-pair-map-input"
          type="file"
          accept="image/*"
          className="visually-hidden"
          onChange={handlePairUpload}
        />

        {/* Step 1: Campaign Name & Map Images */}
        <section className="drawer-section">
          <h3 className="section-heading">1. Campaign &amp; Map Image</h3>
          <div className="field-block">
            <label htmlFor="setup-campaign-name-input">Campaign name</label>
            <input
              id="setup-campaign-name-input"
              type="text"
              className="text-input"
              value={campaignName}
              onChange={(e) => onChangeCampaignName(e.target.value)}
            />
          </div>

          <div className="lv-summary-box">
            <div className="revenue-summary-row">
              <strong>Active Map</strong>
              <span className="mono-value">
                {mapImage.width} × {mapImage.height} px
              </span>
            </div>
            <div className="field-hint">
              {mapImage.name}
            </div>
          </div>

          {onReattach && (
            <div className="lv-summary-box map-library" id="setup-expected-map">
              <strong>Saved map · {reference.fileName || 'Original image'}
                {reference.width > 0 && reference.height > 0 && ` (${reference.width} × ${reference.height} px)`}
              </strong>
              <p className="field-hint">
                Reattach the original to keep the saved coordinates and calibration. Opening a different map replaces the reference.
              </p>
              <button type="button" className="btn btn-primary btn-xs" onClick={onReattach}
                id="setup-reattach-map-btn">Reattach map…</button>
            </div>
          )}

          <div className="action-row">
            <button
              id="setup-upload-map-btn"
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => primaryMapInputRef.current?.click()}
            >
              {isLoadingMap ? 'Open another map…' : 'Open map image…'}
            </button>
            <button
              id="setup-upload-pair-btn"
              type="button"
              className="btn btn-xs"
              disabled={isDetectingGrid}
              title="Use a second image for grid detection without saving it or switching maps"
              onClick={() => pairMapInputRef.current?.click()}
            >
              Open paired hexmap…
            </button>
          </div>

          <MapLibraryPanel library={library} reference={reference} onOpen={onOpenBrowserMap}
            onPair={onPairBrowserMap} detecting={isDetectingGrid} loading={isLoadingMap} />

          {supportsLocalReferenceMaps() && (
            <div className="lv-summary-box" id="setup-local-references">
              <strong>Local folder · <code>references/</code></strong>
              <p className="field-hint">
                The local server reads these files directly. Add images to the folder and reload to find them here.
              </p>
              {localMaps.length > 0 && <select
                aria-label="Local reference maps"
                id="setup-local-map-select"
                className="select-input"
                value={selectedLocalUrl}
                onChange={(e) => {
                  if (e.target.value) onSelectLocalMapUrl(e.target.value);
                }}
              >
                {!selectedLocalUrl && <option value="">Choose reference map…</option>}
                {localMaps.map((entry) => (
                  <option key={entry.url} value={entry.url}>
                    {entry.name}
                  </option>
                ))}
              </select>}
            </div>
          )}
        </section>

        {/* Step 2: Generate / Detect 6-Mile Hex Grid */}
        <section className="drawer-section">
          <div className="field-label-row">
            <h3 className="section-heading">2. Generate 6-Mile Hex Grid</h3>
            <button
              type="button"
              className="btn btn-xs"
              onClick={onOpenScalePanel}
            >
              Fine-Tune Scale…
            </button>
          </div>

          <p className="field-hint">
            Open a hexmap (or pair a hexless + hexmap version) for automatic grid detection, or
            calibrate directly onto a hexless map.
          </p>

          {otherLocalMaps.length > 0 && (
            <div className="field-block">
              <label htmlFor="setup-pair-local-select">Paired local map for auto-detection</label>
              <div className="inline-input-row">
                <select
                  id="setup-pair-local-select"
                  className="select-input"
                  value={effectivePairUrl}
                  onChange={(e) => setSelectedPairUrl(e.target.value)}
                >
                  {otherLocalMaps.map((m) => (
                    <option key={m.url} value={m.url}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <button
                  id="setup-detect-pair-btn"
                  type="button"
                  className="btn btn-xs btn-primary"
                  disabled={isDetectingGrid || !effectivePairUrl}
                  onClick={() => {
                    const entry = otherLocalMaps.find((m) => m.url === effectivePairUrl);
                    if (entry) onDetectFromPairedLocalUrl(entry.url, entry.name);
                  }}
                >
                  {isDetectingGrid ? 'Detecting…' : 'Detect Pair'}
                </button>
              </div>
            </div>
          )}

          <div className="action-row">
            <button
              id="setup-detect-single-btn"
              type="button"
              className="btn btn-xs"
              disabled={isDetectingGrid}
              onClick={onDetectFromCurrentMap}
            >
              {isDetectingGrid ? 'Detecting…' : 'Detect Single Hexmap'}
            </button>
            <button
              id="setup-calibrate-distance-btn"
              type="button"
              className={`btn btn-xs${interactionMode === 'calibrate-scale' ? ' btn-toggled' : ''}`}
              aria-pressed={interactionMode === 'calibrate-scale'}
              onClick={() => {
                if (interactionMode === 'calibrate-scale') {
                  onChangeInteractionMode('select');
                  onResetCalibrationPoints();
                } else {
                  onResetCalibrationPoints();
                  onChangeInteractionMode('calibrate-scale');
                  onOpenScalePanel();
                }
              }}
            >
              2-Point Scale
            </button>
            <button
              id="setup-pick-origin-btn"
              type="button"
              className={`btn btn-xs${interactionMode === 'pick-origin' ? ' btn-toggled' : ''}`}
              aria-pressed={interactionMode === 'pick-origin'}
              onClick={() =>
                onChangeInteractionMode(
                  interactionMode === 'pick-origin' ? 'select' : 'pick-origin',
                )
              }
            >
              Pick Origin
            </button>
            <button
              id="setup-arrat-preset-btn"
              type="button"
              className="btn btn-xs"
              onClick={onResetArratPreset}
            >
              Arrat Preset
            </button>
          </div>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="setup-orientation-select">Orientation</label>
              <select
                id="setup-orientation-select"
                className="select-input"
                value={hexGridConfig.orientation}
                onChange={(e) =>
                  onChangeGridConfig({ orientation: e.target.value as HexOrientation })
                }
              >
                <option value="flat-top">Flat-top</option>
                <option value="pointy-top">Pointy-top</option>
              </select>
            </div>
            <div className="field-block">
              <span className="field-label">Current Scale</span>
              <div className="static-readout mono-value">
                {calibration.pixelsPerMile.toFixed(2)} px/mi ({metrics.flatToFlatPx.toFixed(1)} px)
              </div>
            </div>
          </div>

          <label className="toggle-row" htmlFor="setup-grid-visible-checkbox">
            <span>Show hex grid overlay</span>
            <input
              id="setup-grid-visible-checkbox"
              type="checkbox"
              checked={hexGridConfig.visible}
              onChange={(e) => onChangeGridConfig({ visible: e.target.checked })}
            />
          </label>

          {lastDetection && (
            <div className="lv-summary-box">
              <strong>
                Detected ({lastDetection.method === 'paired-diff' ? 'Paired' : 'Single'}):
              </strong>{' '}
              {lastDetection.orientation}, {lastDetection.pixelsPerMile.toFixed(2)} px/mi, origin (
              {lastDetection.originX.toFixed(1)}, {lastDetection.originY.toFixed(1)}) · confidence{' '}
              {lastDetection.confidence}
            </div>
          )}
          {detectionError && <div className="inline-error">{detectionError}</div>}
        </section>

        {/* Step 3: Campaign Rules & Creation Toggles */}
        <section className="drawer-section">
          <h3 className="section-heading">3. Campaign Rules &amp; Toggles</h3>

          <div className="field-block">
            <span className="field-label">Population Density Preset (families per 6-mi hex)</span>
            <div className="action-row">
              <button
                id="setup-density-c1028-btn"
                type="button"
                className={`btn btn-xs${isC1028Density ? ' btn-toggled' : ''}`}
                aria-pressed={isC1028Density}
                onClick={() =>
                  onChangeDemographicRules({
                    ...demographicRules,
                    growthLimitsPer6Mi: { ...C1028_DEFAULT_GROWTH_LIMITS },
                  })
                }
              >
                C1028 (340 / 700 / 1,400)
              </button>
              <button
                id="setup-density-acks-btn"
                type="button"
                className={`btn btn-xs${isAcksDensity ? ' btn-toggled' : ''}`}
                aria-pressed={isAcksDensity}
                onClick={() =>
                  onChangeDemographicRules({
                    ...demographicRules,
                    growthLimitsPer6Mi: { ...ACKS_II_DEFAULT_GROWTH_LIMITS },
                  })
                }
              >
                ACKS II (185 / 375 / 780)
              </button>
            </div>
          </div>

          <label className="toggle-row" htmlFor="setup-quarry-friction-toggle">
            <span>Quarry transport friction (−50% landlocked Std Stone / −2 gp Prized)</span>
            <input
              id="setup-quarry-friction-toggle"
              type="checkbox"
              checked={miningRules.enableQuarryTransportFriction}
              onChange={(e) =>
                onChangeMiningRules({
                  ...miningRules,
                  enableQuarryTransportFriction: e.target.checked,
                })
              }
            />
          </label>
          <p className="field-hint">
            Waived automatically when a quarry hex has a river/sea, an active construction flag, or
            lies ≤ 24 miles from a Town/City (≥ 500 urban families).
          </p>

          <label className="toggle-row" htmlFor="setup-hydraulic-tech-toggle">
            <span>Human hydraulic metallurgy unlocked (+2 gp FT / +1 gp Seas; Dwarves always +4 gp)</span>
            <input
              id="setup-hydraulic-tech-toggle"
              type="checkbox"
              checked={miningRules.humanHydraulicTechUnlocked}
              onChange={(e) =>
                onChangeMiningRules({
                  ...miningRules,
                  humanHydraulicTechUnlocked: e.target.checked,
                })
              }
            />
          </label>

          <div className="two-col-inputs">
            <div className="field-block">
              <label htmlFor="setup-seasonal-slot-select">Seasonal Bergsmän Ag Cap</label>
              <select
                id="setup-seasonal-slot-select"
                className="select-input"
                value={String(miningRules.seasonalAgCapSlot)}
                onChange={(e) =>
                  onChangeMiningRules({
                    ...miningRules,
                    seasonalAgCapSlot: e.target.value === '0.5' ? 0.5 : 1.0,
                  })
                }
              >
                <option value="1">1.0 slot (full farm, default)</option>
                <option value="0.5">0.5 slot (upland half-holding)</option>
              </select>
            </div>

            <div className="field-block">
              <label htmlFor="setup-bergregal-preset-select">Crown Bergregal Preset</label>
              <select
                id="setup-bergregal-preset-select"
                className="select-input"
                value={miningRules.bergregalPreset}
                onChange={(e) =>
                  handleBergregalPresetChange(e.target.value as BergregalPresetId)
                }
              >
                {BERGREGAL_PRESET_CATALOG.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
                <option value="custom">Custom rates…</option>
              </select>
            </div>
          </div>
          <p className="field-hint">{activeBergregalDescription}</p>
        </section>

        {/* Step 4: Save / Load Campaign JSON */}
        <section className="drawer-section">
          <h3 className="section-heading">4. Save &amp; Load Campaign File</h3>
          <p className="field-hint">
            Autosave keeps one campaign in this browser (schema v{CAMPAIGN_SCHEMA_VERSION}).
            Export the current campaign before loading another.
          </p>
          <p className="field-hint">
            To move a campaign, copy the <code>.c1028.json</code> file and the original images.
            Load the JSON first, then reattach the map and check the grid.
          </p>
          <div className="action-row">
            <button
              id="setup-save-json-btn"
              type="button"
              className="btn btn-primary btn-xs"
              onClick={onSaveCampaign}
            >
              Save JSON…
            </button>
            <button
              id="setup-load-json-btn"
              type="button"
              className="btn btn-xs"
              onClick={onRequestLoadCampaign}
            >
              Load JSON…
            </button>
            {!confirmResetCampaign ? (
              <button
                id="setup-reset-campaign-btn"
                type="button"
                className="btn btn-xs btn-subtle-danger"
                onClick={() => setConfirmResetCampaign(true)}
              >
                Reset Campaign
              </button>
            ) : (
              <div className="confirm-row">
                <button
                  id="setup-confirm-reset-campaign-btn"
                  type="button"
                  className="btn btn-xs btn-danger"
                  onClick={() => {
                    setConfirmResetCampaign(false);
                    onResetCampaign();
                  }}
                >
                  Confirm Clear All
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => setConfirmResetCampaign(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
});
