import { useDeferredValue, useMemo, useState } from 'react';
import type { HexResolutionMiles, MultiscaleHexLayers } from '../campaign/hexData';
import {
  FEATURE_CATEGORY_BY_ID,
  type FeatureCategory,
  type GeoFeatureRecord,
} from '../campaign/worldEntities';
import type { AxialCoord, HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import type { Size } from '../map/viewport';
import type { DomainRecord, DomainTerritoryPiece } from '../politics/domains';
import {
  MAX_MAP_PREVIEW_HEXES,
  TERRAIN_LAIR_DICE_TABLE,
  estimateMapHexCount,
  planBulkOutlandsFeatureGeneration,
  planSingleHexFeatureGeneration,
  type BulkOutlandsScope,
  type ClaimedOutlandPolicy,
  type SingleHexGenerationMode,
} from '../simulation/featureGenerator';

function nextRandomSeed(prefix: string): string {
  const token = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${token}`;
}

// ---------------------------------------------------------------------------
// 1. Single-Hex Seeded Random Feature Generator
// ---------------------------------------------------------------------------

export interface SingleHexFeatureGeneratorProps {
  imageSize?: Size;
  coord: AxialCoord;
  activeResolution: HexResolutionMiles;
  hexLayers: MultiscaleHexLayers;
  existingFeatures: readonly GeoFeatureRecord[];
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  onAddGeneratedFeatures: (features: GeoFeatureRecord[], description: string) => void;
  onClose?: () => void;
}

export function SingleHexFeatureGenerator({
  imageSize,
  coord,
  activeResolution,
  hexLayers,
  existingFeatures,
  domains,
  territories,
  baseConfig,
  calibration,
  onAddGeneratedFeatures,
  onClose,
}: SingleHexFeatureGeneratorProps) {
  const [seed, setSeed] = useState<string>('c1028-hex');
  const [mode, setMode] = useState<SingleHexGenerationMode>('stock_hex');
  const [includeLairs, setIncludeLairs] = useState<boolean>(true);
  const [forcedCategory, setForcedCategory] = useState<
    'auto' | Exclude<FeatureCategory, 'custom'>
  >('auto');
  const [claimedPolicy, setClaimedPolicy] = useState<ClaimedOutlandPolicy>('unsettled_full');

  const plan = useMemo(
    () =>
      planSingleHexFeatureGeneration({
        imageSize,
        request: {
          coord,
          resolution: activeResolution,
          seed,
          mode,
          includeLairs,
          forcedCategory,
          claimedPolicy,
        },
        hexLayers,
        existingFeatures,
        domains,
        territories,
        baseConfig,
        calibration,
      }),
    [
      imageSize,
      coord,
      activeResolution,
      seed,
      mode,
      includeLairs,
      forcedCategory,
      claimedPolicy,
      hexLayers,
      existingFeatures,
      domains,
      territories,
      baseConfig,
      calibration,
    ],
  );

  const terrainSpec = TERRAIN_LAIR_DICE_TABLE[plan.terrain];

  const handleApply = () => {
    if (plan.features.length === 0) return;
    onAddGeneratedFeatures(
      plan.features,
      `Generated ${plan.features.length} feature${plan.features.length === 1 ? '' : 's'} on (${coord.q},${coord.r}) [seed: ${plan.seed}]`,
    );
    // Advance seed slightly so repeated rolls produce fresh results if clicked again
    setSeed(nextRandomSeed('hex'));
    onClose?.();
  };

  return (
    <div id="hex-feature-gen-panel" className="big-brush-box">
      <div className="field-label-row">
        <span className="field-label">Seeded Random Generation (JJ Ch. 2)</span>
        <span className="mono-badge">
          {plan.terrain} · {terrainSpec.formula}
        </span>
      </div>

      <div className="input-inline">
        <input
          id="hex-feature-gen-seed"
          type="text"
          className="text-input"
          aria-label="Random generation seed"
          placeholder="Seed string…"
          value={seed}
          onChange={(e) => setSeed(e.target.value)}
        />
        <button
          id="hex-feature-gen-new-seed-btn"
          type="button"
          className="btn btn-xs"
          onClick={() => setSeed(nextRandomSeed('hex'))}
          title="Roll a fresh random seed"
        >
          Re-seed
        </button>
      </div>

      <div className="grid-two-col">
        <div className="field-stack">
          <label className="field-label" htmlFor="hex-feature-gen-mode">
            Procedure
          </label>
          <select
            id="hex-feature-gen-mode"
            className="select-input"
            value={mode}
            onChange={(e) => setMode(e.target.value as SingleHexGenerationMode)}
          >
            <option value="stock_hex">Stock Hex (JJ p. 69)</option>
            <option value="single_feature">Roll 1 Feature</option>
          </select>
        </div>

        <div className="field-stack">
          <label className="field-label" htmlFor="hex-feature-gen-category">
            Category
          </label>
          <select
            id="hex-feature-gen-category"
            className="select-input"
            value={forcedCategory}
            onChange={(e) =>
              setForcedCategory(e.target.value as 'auto' | Exclude<FeatureCategory, 'custom'>)
            }
          >
            <option value="auto">Auto (JJ p. 69 1d10)</option>
            <option value="valuable">Valuable (1d12)</option>
            <option value="dangerous">Dangerous (1d12)</option>
            <option value="unique">Unique (1d12)</option>
            <option value="lair">Lair (JJ p. 44)</option>
          </select>
        </div>
      </div>

      {forcedCategory === 'auto' && (
        <label className="checkbox-row">
          <input
            id="hex-feature-gen-include-lairs"
            type="checkbox"
            checked={includeLairs}
            onChange={(e) => setIncludeLairs(e.target.checked)}
          />
          <span>Include Lairs (50% Lair / 20% Val / 20% Dang / 10% Uniq)</span>
        </label>
      )}

      {mode === 'stock_hex' && plan.territoryClass !== 'unsettled' && (
        <div className="field-stack">
          <label className="field-label" htmlFor="hex-feature-gen-claimed-policy">
            Claimed hex scaling ({plan.territoryClass})
          </label>
          <select
            id="hex-feature-gen-claimed-policy"
            className="select-input"
            value={claimedPolicy}
            onChange={(e) => setClaimedPolicy(e.target.value as ClaimedOutlandPolicy)}
          >
            <option value="unsettled_full">Full 100% (Unsettled rate)</option>
            <option value="jj_settled_max">JJ p. 69 Max (66% Out / 50% Bord / 33% Civ)</option>
          </select>
        </div>
      )}

      {/* Inspectable Dry-Run Preview */}
      <div id="hex-feature-gen-preview" className="revenue-summary-box">
        <div className="revenue-formula">{plan.slotFormulaNote}</div>
        {plan.features.length > 0 ? (
          <div className="big-brush-item-list" style={{ marginTop: 4 }}>
            {plan.features.map((f) => {
              const cat = FEATURE_CATEGORY_BY_ID[f.category];
              return (
                <div key={f.id} className="big-brush-item-row is-changed">
                  <span
                    className="entity-card-badge"
                    style={{ borderColor: cat.color, color: cat.color }}
                  >
                    {cat.shortLabel}
                  </span>
                  <span className="entity-dir-name">{f.name}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="revenue-formula" style={{ marginTop: 4 }}>
            {plan.terrain === 'water' && mode === 'stock_hex'
              ? 'Water hexes are exempt from land hex stocking (JJ pp. 69, 71–78). Switch to "Roll 1 Feature" to force a roll.'
              : '0 features rolled for this seed/configuration.'}
          </div>
        )}
      </div>

      <div className="button-row">
        <button
          id="apply-hex-feature-gen-btn"
          type="button"
          className="btn btn-primary btn-xs"
          disabled={plan.features.length === 0}
          onClick={handleApply}
        >
          Add {plan.features.length} Generated Feature{plan.features.length === 1 ? '' : 's'}
        </button>
        {onClose && (
          <button type="button" className="btn btn-xs" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Bulk Outlands (Non-Civilized) Non-Destructive Seeded Feature Generator
// ---------------------------------------------------------------------------

export interface BulkOutlandsFeatureGeneratorProps {
  imageSize: Size;
  hexLayers: MultiscaleHexLayers;
  existingFeatures: readonly GeoFeatureRecord[];
  domains: readonly DomainRecord[];
  territories: readonly DomainTerritoryPiece[];
  baseConfig: HexGridConfig;
  calibration: ScaleCalibration;
  selectedCoords?: readonly AxialCoord[];
  selectedResolution?: HexResolutionMiles;
  defaultScope?: BulkOutlandsScope;
  onAddGeneratedFeatures: (features: GeoFeatureRecord[], description: string) => void;
  onClose?: () => void;
}

export function BulkOutlandsFeatureGenerator({
  imageSize,
  hexLayers,
  existingFeatures,
  domains,
  territories,
  baseConfig,
  calibration,
  selectedCoords = [],
  selectedResolution = 6,
  defaultScope,
  onAddGeneratedFeatures,
  onClose,
}: BulkOutlandsFeatureGeneratorProps) {
  const editedOutlandCount = useMemo(
    () =>
      Object.values(hexLayers.hexes6mi).filter(
        (h) => !h.civilized && h.terrain !== 'water',
      ).length,
    [hexLayers.hexes6mi],
  );

  const initialScope: BulkOutlandsScope =
    defaultScope ??
    (selectedCoords.length > 0
      ? 'selected_outlands'
      : editedOutlandCount > 0
        ? 'edited_outlands'
        : 'all_map_outlands');

  const [seed, setSeed] = useState<string>('c1028-outlands');
  const [scope, setScope] = useState<BulkOutlandsScope>(initialScope);
  const [includeLairs, setIncludeLairs] = useState<boolean>(true);
  const [claimedPolicy, setClaimedPolicy] = useState<ClaimedOutlandPolicy>('unsettled_full');
  const [skipWaterHexes, setSkipWaterHexes] = useState<boolean>(true);

  const deferredSeed = useDeferredValue(seed);

  const effectiveScope: BulkOutlandsScope =
    scope === 'selected_outlands' && selectedCoords.length === 0 ? 'edited_outlands' : scope;

  const estimate = effectiveScope === 'all_map_outlands'
    ? estimateMapHexCount(imageSize, 6, baseConfig, calibration)
    : 0;
  const tooLarge = estimate > MAX_MAP_PREVIEW_HEXES;
  const pending = seed !== deferredSeed;
  const plan = useMemo(
    () => {
      if (tooLarge) return null;
      return planBulkOutlandsFeatureGeneration({
        request: {
          seed: deferredSeed,
          scope: effectiveScope,
          includeLairs,
          claimedPolicy,
          skipWaterHexes,
          selectedCoords,
          selectedResolution,
        },
        imageSize,
        hexLayers,
        existingFeatures,
        domains,
        territories,
        baseConfig,
        calibration,
      });
    },
    [
      tooLarge,
      deferredSeed,
      effectiveScope,
      includeLairs,
      claimedPolicy,
      skipWaterHexes,
      selectedCoords,
      selectedResolution,
      imageSize,
      hexLayers,
      existingFeatures,
      domains,
      territories,
      baseConfig,
      calibration,
    ],
  );

  const handleApply = () => {
    if (!plan || pending || plan.featuresToCreate.length === 0) return;
    onAddGeneratedFeatures(
      plan.featuresToCreate,
      `Bulk generated ${plan.featuresToCreate.length} outland feature${
        plan.featuresToCreate.length === 1 ? '' : 's'
      } across ${plan.stockedHexCount} hex${plan.stockedHexCount === 1 ? '' : 'es'} [seed: ${plan.seed}]`,
    );
    onClose?.();
  };

  return (
    <div id="bulk-feature-gen-panel" className="big-brush-box">
      <div className="field-label-row">
        <span className="field-label">Bulk Outlands Generation (JJ p. 69)</span>
        <span className="mono-badge">Non-destructive</span>
      </div>

      <p className="field-hint big-brush-intro">
        Stocks eligible 6-mile hexes from the seed. Skips hexes marked Settled, hexes in Civilized
        domains and any hex that already has features.
      </p>

      <div className="field-stack">
        <label className="field-label" htmlFor="bulk-feature-gen-scope">
          Target hex scope
        </label>
        <select
          id="bulk-feature-gen-scope"
          className="select-input"
          value={effectiveScope}
          onChange={(e) => setScope(e.target.value as BulkOutlandsScope)}
        >
          <option value="edited_outlands">
            Edited outland 6-mi hexes ({editedOutlandCount})
          </option>
          <option value="all_map_outlands">All map outland 6-mi hexes</option>
          {selectedCoords.length > 0 && (
            <option value="selected_outlands">
              Selected outland hexes ({selectedCoords.length} selected)
            </option>
          )}
        </select>
      </div>

      <div className="input-inline">
        <input
          id="bulk-feature-gen-seed"
          type="text"
          className="text-input"
          aria-label="Bulk generation seed"
          placeholder="Seed string…"
          value={seed}
          onChange={(e) => setSeed(e.target.value)}
        />
        <button
          id="bulk-feature-gen-new-seed-btn"
          type="button"
          className="btn btn-xs"
          onClick={() => setSeed(nextRandomSeed('outlands'))}
          title="Roll a fresh random seed"
        >
          Re-seed
        </button>
      </div>

      <div className="field-stack">
        <label className="field-label" htmlFor="bulk-feature-gen-claimed-policy">
          Borderlands and Outlands hexes
        </label>
        <select
          id="bulk-feature-gen-claimed-policy"
          className="select-input"
          value={claimedPolicy}
          onChange={(e) => setClaimedPolicy(e.target.value as ClaimedOutlandPolicy)}
        >
          <option value="unsettled_full">Full 100% (Unsettled rate)</option>
          <option value="jj_settled_max">JJ p. 69 Max (66% Outlands / 50% Borderlands)</option>
          <option value="jj_unclaimed_only">Unclaimed hexes only (JJ RAW)</option>
        </select>
      </div>

      <label className="checkbox-row">
        <input
          id="bulk-feature-gen-include-lairs"
          type="checkbox"
          checked={includeLairs}
          onChange={(e) => setIncludeLairs(e.target.checked)}
        />
        <span>Include Lairs (50% Lair / 20% Val / 20% Dang / 10% Uniq)</span>
      </label>

      <label className="checkbox-row">
        <input
          id="bulk-feature-gen-skip-water"
          type="checkbox"
          checked={skipWaterHexes}
          onChange={(e) => setSkipWaterHexes(e.target.checked)}
        />
        <span>Skip Water / Ocean hexes (JJ pp. 69, 71–78)</span>
      </label>

      {/* Live Dry-Run Summary */}
      {!plan ? (
        <div role="alert" className="field-hint">
          {Number.isFinite(estimate)
            ? `Whole-map preview may cover up to ${estimate.toLocaleString()} hexes. The limit is ${MAX_MAP_PREVIEW_HEXES.toLocaleString()}.`
            : 'Check the grid origin and scale before previewing the whole map.'}{' '}
          Select a smaller region or choose edited hexes.
        </div>
      ) : pending ? (
        <div role="status">Updating preview…</div>
      ) : (
        <div id="bulk-feature-gen-preview" className="revenue-summary-box">
          <div className="revenue-summary-row">
            <span>Eligible outland hexes</span>
            <strong id="bulk-gen-eligible-count" className="mono-value">
              {plan.eligibleOutlandHexCount.toLocaleString()} /{' '}
              {plan.candidateHexCount.toLocaleString()}
            </strong>
          </div>
          <div className="revenue-summary-row">
            <span>Features to create</span>
            <strong id="bulk-gen-feature-count" className="mono-value">
              {plan.featuresToCreate.length.toLocaleString()}
            </strong>
          </div>
          <div className="revenue-formula">
            Lairs: {plan.countsByCategory.lair} · Valuable: {plan.countsByCategory.valuable} ·
            Dangerous: {plan.countsByCategory.dangerous} · Unique: {plan.countsByCategory.unique}
          </div>
          <div className="revenue-formula">
            Skipped: {plan.skippedExistingCount} existing-feature · {plan.skippedCivilizedCount}{' '}
            settled or Civilized · {plan.skippedWaterCount} water
            {plan.skippedClaimedCount > 0 ? ` · ${plan.skippedClaimedCount} claimed` : ''}
          </div>
        </div>
      )}

      <div className="button-row">
        <button
          id="apply-bulk-feature-gen-btn"
          type="button"
          className="btn btn-primary btn-xs"
          disabled={!plan || pending || plan.featuresToCreate.length === 0}
          onClick={handleApply}
        >
          {!plan || pending ? 'Generate Features' :
            `Generate ${plan.featuresToCreate.length.toLocaleString()} Feature${plan.featuresToCreate.length === 1 ? '' : 's'}`}
        </button>
        {onClose && (
          <button type="button" className="btn btn-xs" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
