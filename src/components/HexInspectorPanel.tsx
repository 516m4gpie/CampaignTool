import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  TERRAIN_BY_ID,
  TERRAIN_CATALOG,
  addTagsToHex,
  countEditedHexesAcrossLayers,
  createDefaultHexRecord,
  isHexDomainsEnabled,
  isTerrainType,
  parseTagInput,
  removeTagFromHex,
  setHexCivilizedStatus,
  summarizeHexRecords,
  type HexRecord,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
  type TerrainType,
} from '../campaign/hexData';
import {
  getFeaturesInHex,
  getSettlementsInHex,
  type CustomFeatureTemplate,
  type FeatureCategory,
  type GeoFeatureRecord,
  type SettlementRecord,
} from '../campaign/worldEntities';
import type { AxialCoord, HexGridConfig, ScaleCalibration } from '../geometry/hexGrid';
import type { Size } from '../map/viewport';
import { resolveHexAtResolution, type ResolvedHexView } from '../geometry/multiscale';
import type { HexHalfSide, HexSplitAxis } from '../geometry/polygonIntersection';
import type { WorldEntityRef } from '../map/canvasRenderer';
import {
  HEX_SPLIT_AXES,
  findDirectDomainAtPoint,
  formatHexPartLabel,
  inspectHexOwnership,
  type DomainRecord,
  type DomainTerritoryPiece,
  type TerritoryTarget,
} from '../politics/domains';
import type {
  DemographicRulesConfig,
  RegionalDemographicsSummary,
} from '../simulation/demographicTypes';
import { formatRaceMixShort } from '../simulation/demographics';
import {
  DEFAULT_MINING_RULES,
  type MineDepositType,
  type MineRecord,
  type MiningRulesConfig,
} from '../simulation/miningTypes';
import {
  DemographicRulesSection,
  HexDemographicsSection,
} from './DemographicControls';
import { HexLandValueSection } from './EconomyControls';
import { BulkOutlandsFeatureGenerator } from './FeatureGeneratorControls';
import {
  HexMinesSection,
  MinesOverviewSection,
  MiningRulesSection,
} from './MiningControls';
import { CAMPAIGN_SCHEMA_VERSION } from '../persistence/campaignFile';
import type { MapInteractionMode } from './MapViewport';
import {
  HexSettlementsAndFeaturesSection,
  WorldEntitiesOverviewSection,
} from './WorldEntitiesSection';

interface HexInspectorPanelProps {
  campaignName: string;
  onChangeCampaignName: (name: string) => void;
  activeResolution: HexResolutionMiles;
  hexLayers: MultiscaleHexLayers;
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  mines?: readonly MineRecord[];
  customFeatureTemplates: readonly CustomFeatureTemplate[];
  domains: readonly DomainRecord[];
  domainTerritories: readonly DomainTerritoryPiece[];
  demographicRules: DemographicRulesConfig;
  miningRules?: MiningRulesConfig;
  regionalDemographics: RegionalDemographicsSummary;
  activeDomainId: string | null;
  showSettlements: boolean;
  showFeatures: boolean;
  showMines?: boolean;
  selectedEntity: WorldEntityRef | null;
  interactionMode: MapInteractionMode;
  isRecognizingSettlements: boolean;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  imageSize?: Size;
  selectedCoords: readonly AxialCoord[];
  canUndo: boolean;
  canRedo: boolean;
  onUpdateSelectedHexes: (updater: (current: HexRecord) => HexRecord) => void;
  onRedistributeHexRuralWithinDomain?: (
    request: import('../simulation/domainBigBrush').HexRuralRedistributionRequest,
  ) => void;
  onRedistributeSettlementUrbanWithinDomain?: (
    request: import('../simulation/domainBigBrush').SettlementUrbanRedistributionRequest,
  ) => void;
  onChangeDemographicRules: (next: DemographicRulesConfig) => void;
  onChangeMiningRules?: (next: MiningRulesConfig) => void;
  onAssignDomainTargets: (
    domainId: string,
    targets: TerritoryTarget[],
    options?: { splitOwnFull?: boolean },
  ) => void;
  onUnassignDomainTargets: (targets: TerritoryTarget[]) => void;
  onOpenDomainsDrawer: (focusDomainId?: string) => void;
  onToggleSettlementPresence: (coord: AxialCoord, present: boolean) => void;
  onAddSettlementOnHex: (coord: AxialCoord) => void;
  onUpdateSettlement: (id: string, patch: Partial<SettlementRecord>) => void;
  onDeleteSettlement: (id: string) => void;
  onAddFeatureOnHex: (
    coord: AxialCoord,
    category: FeatureCategory,
    subtypeId: string,
    subtypeLabel: string,
    name: string,
  ) => void;
  onAddGeneratedFeatures?: (features: GeoFeatureRecord[], description: string) => void;
  onUpdateFeature: (id: string, patch: Partial<GeoFeatureRecord>) => void;
  onDeleteFeature: (id: string) => void;
  onAddMineOnHex?: (coord: AxialCoord, depositType: MineDepositType) => void;
  onUpdateMine?: (id: string, patch: Partial<MineRecord>) => void;
  onDeleteMine?: (id: string) => void;
  onAddCustomTemplate: (name: string, color: string, summary: string) => void;
  onUpdateCustomTemplate: (id: string, patch: Partial<CustomFeatureTemplate>) => void;
  onDeleteCustomTemplate: (id: string) => void;
  onToggleShowSettlements: (show: boolean) => void;
  onToggleShowFeatures: (show: boolean) => void;
  onToggleShowMines?: (show: boolean) => void;
  onRecognizeSettlements: () => void;
  onChangeInteractionMode: (mode: MapInteractionMode) => void;
  onSelectEntityFromDirectory: (entity: WorldEntityRef) => void;
  onFocusEntity: (entity: WorldEntityRef) => void;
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

export const HexInspectorPanel = memo(function HexInspectorPanel({
  campaignName,
  onChangeCampaignName,
  activeResolution,
  hexLayers,
  settlements,
  features,
  mines = [],
  customFeatureTemplates,
  domains,
  domainTerritories,
  demographicRules,
  miningRules = DEFAULT_MINING_RULES,
  regionalDemographics,
  activeDomainId,
  showSettlements,
  showFeatures,
  showMines = true,
  selectedEntity,
  interactionMode,
  isRecognizingSettlements,
  hexGridConfig,
  calibration,
  imageSize,
  selectedCoords,
  canUndo,
  canRedo,
  onUpdateSelectedHexes,
  onRedistributeHexRuralWithinDomain,
  onRedistributeSettlementUrbanWithinDomain,
  onChangeDemographicRules,
  onChangeMiningRules,
  onAssignDomainTargets,
  onUnassignDomainTargets,
  onOpenDomainsDrawer,
  onToggleSettlementPresence,
  onAddSettlementOnHex,
  onUpdateSettlement,
  onDeleteSettlement,
  onAddFeatureOnHex,
  onAddGeneratedFeatures,
  onUpdateFeature,
  onDeleteFeature,
  onAddMineOnHex,
  onUpdateMine,
  onDeleteMine,
  onAddCustomTemplate,
  onUpdateCustomTemplate,
  onDeleteCustomTemplate,
  onToggleShowSettlements,
  onToggleShowFeatures,
  onToggleShowMines,
  onRecognizeSettlements,
  onChangeInteractionMode,
  onSelectEntityFromDirectory,
  onFocusEntity,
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
  const [showSelectedBulkGen, setShowSelectedBulkGen] = useState(false);
  const [rawAssignDomainId, setAssignDomainId] = useState<string>(
    activeDomainId ?? domains[0]?.id ?? '',
  );
  const [splitAxis, setSplitAxis] = useState<HexSplitAxis>('vertical');
  const [splitSide, setSplitSide] = useState<HexHalfSide>('negative');

  const domainById = useMemo(
    () => new Map(domains.map((d) => [d.id, d])),
    [domains],
  );

  // Sync assignDomainId only when activeDomainId changes (not on unrelated edits to any domain, M-25)
  useEffect(() => {
    if (activeDomainId) {
      setAssignDomainId(activeDomainId);
    }
  }, [activeDomainId]);

  const assignDomainId =
    rawAssignDomainId && domainById.has(rawAssignDomainId)
      ? rawAssignDomainId
      : activeDomainId && domainById.has(activeDomainId)
        ? activeDomainId
        : (domains[0]?.id ?? '');

  const riverCheckboxRef = useRef<HTMLInputElement | null>(null);
  const maritimeCheckboxRef = useRef<HTMLInputElement | null>(null);

  const resolvedViews = useMemo<ResolvedHexView[]>(() => {
    return selectedCoords.map((coord) =>
      resolveHexAtResolution(
        coord,
        activeResolution,
        hexLayers,
        hexGridConfig,
        calibration,
      ),
    );
  }, [selectedCoords, activeResolution, hexLayers, hexGridConfig, calibration]);

  const summary = useMemo(
    () => summarizeHexRecords(resolvedViews.map((v) => v.record)),
    [resolvedViews],
  );

  useEffect(() => {
    if (riverCheckboxRef.current) {
      riverCheckboxRef.current.indeterminate = summary.riverState === 'mixed';
    }
    if (maritimeCheckboxRef.current) {
      maritimeCheckboxRef.current.indeterminate = summary.maritimeState === 'mixed';
    }
  }, [summary.riverState, summary.maritimeState]);

  const isSingle = resolvedViews.length === 1;
  const singleView = isSingle ? resolvedViews[0] : null;
  const singleHex = singleView ? singleView.record : null;

  const singleHexSettlements = useMemo(() => {
    if (!singleView) return [];
    return getSettlementsInHex(
      settlements,
      singleView.coord,
      hexGridConfig,
      activeResolution,
      calibration,
    );
  }, [settlements, singleView, hexGridConfig, activeResolution, calibration]);

  const singleHexFeatures = useMemo(() => {
    if (!singleView) return [];
    return getFeaturesInHex(
      features,
      singleView.coord,
      hexGridConfig,
      activeResolution,
      calibration,
    );
  }, [features, singleView, hexGridConfig, activeResolution, calibration]);

  const singleHexOwnership = useMemo(() => {
    if (!singleView) return null;
    return inspectHexOwnership(
      singleView.coord,
      activeResolution,
      domainTerritories,
      hexGridConfig,
      calibration,
    );
  }, [singleView, activeResolution, domainTerritories, hexGridConfig, calibration]);

  const settlementDomainById = useMemo(() => {
    const map = new Map<string, DomainRecord | null>();
    for (const stl of singleHexSettlements) {
      const hit = findDirectDomainAtPoint(
        { x: stl.x, y: stl.y },
        domainTerritories,
        hexGridConfig,
        calibration,
      );
      map.set(stl.id, hit ? domainById.get(hit.domainId) ?? null : null);
    }
    return map;
  }, [singleHexSettlements, domainTerritories, hexGridConfig, calibration, domainById]);

  const { layerCounts, totalCivilized6mi, totalUncivDomains6mi } = useMemo(() => {
    const counts = countEditedHexesAcrossLayers(hexLayers);
    let civ = 0;
    let unciv = 0;
    for (const rec of Object.values(hexLayers.hexes6mi)) {
      if (rec.civilized) civ += 1;
      else if (isHexDomainsEnabled(rec)) unciv += 1;
    }
    return { layerCounts: counts, totalCivilized6mi: civ, totalUncivDomains6mi: unciv };
  }, [hexLayers]);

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

  const provenanceLabel = (() => {
    if (!singleView) return null;
    if (singleView.provenance === 'direct') {
      return activeResolution === 6 ? 'Direct 6-mi Data' : `Direct ${activeResolution}-mi Override`;
    }
    if (singleView.provenance === 'inherited') {
      return 'Inherited from 6-mi';
    }
    return 'Unedited Default';
  })();

  return (
    <aside
      id="hex-inspector-panel"
      className="controls-drawer"
      aria-label="Hex inspector and campaign data"
    >
      <div className="drawer-header">
        <div>
          <h2 id="inspector-heading" className="drawer-title">
            {isSingle && singleView
              ? `Hex (${singleView.coord.q}, ${singleView.coord.r})`
              : selectedCoords.length > 1
                ? `${selectedCoords.length} Hexes Selected`
                : 'Hex Inspector & World'}
          </h2>
          <p className="drawer-subtitle">
            {isSingle
              ? `${activeResolution}-mile hex · ${provenanceLabel}`
              : selectedCoords.length > 1
                ? `${activeResolution}-mile · ${summary.civilizedCount} civilized · ${summary.uncivilizedCount} non-civilized`
                : `${settlements.length} settlements · ${features.length} features · ${layerCounts.total} hexes`}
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
        <div className="inspector-action-strip">
          <button
            id="undo-hex-btn"
            type="button"
            className="btn btn-xs"
            disabled={!canUndo}
            title="Undo last campaign edit (Ctrl+Z)"
            onClick={onUndo}
          >
            Undo
          </button>
          <button
            id="redo-hex-btn"
            type="button"
            className="btn btn-xs"
            disabled={!canRedo}
            title="Redo campaign edit (Ctrl+Y)"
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
              World Directory
            </button>
          )}
        </div>

        {selectedCoords.length === 0 ? (
          <>
            <WorldEntitiesOverviewSection
              settlements={settlements}
              features={features}
              customFeatureTemplates={customFeatureTemplates}
              activeResolution={activeResolution}
              hexGridConfig={hexGridConfig}
              calibration={calibration}
              imageSize={imageSize}
              hexLayers={hexLayers}
              domains={domains}
              domainTerritories={domainTerritories}
              showSettlements={showSettlements}
              showFeatures={showFeatures}
              interactionMode={interactionMode}
              isRecognizingSettlements={isRecognizingSettlements}
              onToggleShowSettlements={onToggleShowSettlements}
              onToggleShowFeatures={onToggleShowFeatures}
              onRecognizeSettlements={onRecognizeSettlements}
              onChangeInteractionMode={onChangeInteractionMode}
              onSelectEntityFromDirectory={onSelectEntityFromDirectory}
              onAddGeneratedFeatures={onAddGeneratedFeatures}
              onAddCustomTemplate={onAddCustomTemplate}
              onUpdateCustomTemplate={onUpdateCustomTemplate}
              onDeleteCustomTemplate={onDeleteCustomTemplate}
            />

            <section id="regional-demographics-section" className="drawer-section">
              <h3 className="section-heading">Regional Demographics Summary</h3>
              <dl className="summary-dl">
                <div className="summary-dl-row">
                  <dt>Rural Families</dt>
                  <dd id="regional-rural-fam">
                    {Math.round(regionalDemographics.ruralFamilies).toLocaleString()}
                  </dd>
                </div>
                {regionalDemographics.minerFamilies > 0 && (
                  <div className="summary-dl-row">
                    <dt>Miner Families</dt>
                    <dd id="regional-miner-fam">
                      {Math.round(regionalDemographics.minerFamilies).toLocaleString()}
                    </dd>
                  </div>
                )}
                <div className="summary-dl-row">
                  <dt>Urban Families</dt>
                  <dd id="regional-urban-fam">
                    {Math.round(regionalDemographics.urbanFamilies).toLocaleString()}
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Total Families</dt>
                  <dd id="regional-total-fam">
                    <strong>{Math.round(regionalDemographics.totalFamilies).toLocaleString()}</strong>
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Estimated Persons (×{demographicRules.personsPerFamily})</dt>
                  <dd id="regional-total-persons">
                    ~{Math.round(regionalDemographics.estimatedTotalPersons).toLocaleString()}
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Rural Cap Utilization</dt>
                  <dd>
                    {regionalDemographics.capUtilizationPct !== null
                      ? `${Math.round(regionalDemographics.capUtilizationPct)}% (${Math.round(
                          regionalDemographics.ruralCarryingCapacity,
                        ).toLocaleString()} cap)`
                      : '—'}
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Church Share (rural)</dt>
                  <dd>
                    {Math.round(regionalDemographics.churchFamilies).toLocaleString()} fam (
                    {regionalDemographics.churchSharePct.toFixed(1)}%)
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Freedom Morale (pooled)</dt>
                  <dd>
                    {regionalDemographics.freedomMorale.moraleModifier === null
                      ? 'N/A (0 rural fam)'
                      : `+${regionalDemographics.freedomMorale.moraleModifier} (${(
                          (regionalDemographics.freedomMorale.averageFreedom ?? 0) * 100
                        ).toFixed(1)}%)`}
                  </dd>
                </div>
                <div className="summary-dl-row">
                  <dt>Racial Mix</dt>
                  <dd>{formatRaceMixShort(regionalDemographics.totalRaceComposition)}</dd>
                </div>
              </dl>
            </section>

            <DemographicRulesSection
              rules={demographicRules}
              onChangeRules={onChangeDemographicRules}
            />

            {onToggleShowMines && (
              <MinesOverviewSection
                mines={mines}
                showMines={showMines}
                interactionMode={interactionMode}
                activeResolution={activeResolution}
                baseConfig={hexGridConfig}
                calibration={calibration}
                onToggleShowMines={onToggleShowMines}
                onChangeInteractionMode={onChangeInteractionMode}
                onSelectEntity={onSelectEntityFromDirectory}
                onFocusEntity={onFocusEntity}
              />
            )}

            {onChangeMiningRules && (
              <MiningRulesSection
                rules={miningRules}
                onChange={onChangeMiningRules}
              />
            )}

            <section className="drawer-section">
              <h3 className="section-heading">Multiscale World Summary</h3>
              <p className="inspector-help">
                Switch between <strong>6m</strong>, <strong>3m</strong>, and <strong>1m</strong>{' '}
                grids in the top bar without duplicating or losing data. Settlements and
                features stay anchored to map coordinates across all resolutions.
              </p>
              <div className="metrics-summary">
                <span>6-mile hexes edited: {layerCounts.count6mi} ({totalCivilized6mi} civilized)</span>
                <span>Non-civilized 6-mi w/ domains: {totalUncivDomains6mi}</span>
                <span>3-mile overrides: {layerCounts.count3mi}</span>
                <span>1-mile overrides: {layerCounts.count1mi}</span>
              </div>
            </section>
          </>
        ) : (
          <>
            {/* Multiscale Spatial Intersection / Provenance Box */}
            {isSingle && singleView && (activeResolution < 6 || singleView.fineOverrides.length > 0) && (
              <section id="multiscale-info-section" className="drawer-section">
                <div className="field-label-row">
                  <h3 className="section-heading">
                    {activeResolution < 6 ? 'Spatial Intersections (6-mi)' : 'Finer Overrides'}
                  </h3>
                  <span
                    id="hex-provenance-badge"
                    className={`domain-pill ${
                      singleView.provenance === 'direct'
                        ? 'domain-pill--enabled'
                        : singleView.provenance === 'inherited'
                          ? 'domain-pill--mixed'
                          : 'domain-pill--disabled'
                    }`}
                  >
                    {provenanceLabel}
                  </span>
                </div>

                {activeResolution < 6 && (
                  <div id="parent-overlaps-list" className="overlap-list">
                    {singleView.parentOverlaps.map((ov) => (
                      <div key={ov.key} className="overlap-row">
                        <span className="mono-value">
                          {Math.round(ov.sourceFraction * 100)}%
                        </span>
                        <span>
                          6-mi ({ov.coord.q}, {ov.coord.r})
                        </span>
                        <span className="overlap-meta">
                          {ov.record?.terrain
                            ? TERRAIN_BY_ID[ov.record.terrain].label
                            : ov.record?.civilized
                              ? 'Civilized'
                              : 'Unedited'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {singleView.fineOverrides.length > 0 && (
                  <div id="fine-overrides-list" className="overlap-list">
                    {singleView.fineOverrides.slice(0, 6).map((ov) => (
                      <div key={`${ov.resolutionMiles}:${ov.key}`} className="overlap-row">
                        <span className="mono-value">
                          {(ov.sourceFraction * 100).toFixed(1)}%
                        </span>
                        <span>
                          {ov.resolutionMiles}-mi ({ov.coord.q}, {ov.coord.r})
                        </span>
                        <span className="overlap-meta">
                          {ov.record.name ||
                            (ov.record.terrain ? TERRAIN_BY_ID[ov.record.terrain].label : 'Edited')}
                        </span>
                      </div>
                    ))}
                    {singleView.fineOverrides.length > 6 && (
                      <p className="field-hint">
                        +{singleView.fineOverrides.length - 6} more finer overrides
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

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

            {/* Stage 10: Hex Land Value (RULES.md §3.2) */}
            <HexLandValueSection
              activeResolution={activeResolution}
              selectedCoords={selectedCoords}
              hexLayers={hexLayers}
              features={features}
              hexGridConfig={hexGridConfig}
              calibration={calibration}
              onUpdateSelectedHexes={onUpdateSelectedHexes}
            />

            {/* Direct Political Ownership (Full & Half-Hex) */}
            <section id="hex-political-ownership-section" className="drawer-section">
              <div className="field-label-row">
                <h3 className="section-heading">Direct Political Ownership</h3>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => onOpenDomainsDrawer(assignDomainId || undefined)}
                >
                  Domains…
                </button>
              </div>

              {isSingle && singleView && singleHexOwnership && (() => {
                const ownership = singleHexOwnership;
                const axisMeta =
                  HEX_SPLIT_AXES.find((a) => a.axis === splitAxis) ?? HEX_SPLIT_AXES[0]!;

                return (
                  <>
                    {ownership.directPieces.length > 0 ? (
                      <div className="ownership-list">
                        {ownership.directPieces.map((piece) => {
                          const dom = domainById.get(piece.domainId);
                          return (
                            <div key={piece.id} className="ownership-row">
                              <span
                                className="domain-swatch"
                                style={{ backgroundColor: dom?.color ?? '#c9a66b' }}
                              />
                              <button
                                type="button"
                                className="ownership-name-btn"
                                onClick={() => onOpenDomainsDrawer(piece.domainId)}
                              >
                                {dom?.name ?? piece.domainId}
                              </button>
                              <span className="ownership-part-badge">
                                {formatHexPartLabel(piece.part)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="field-hint">
                        No direct {activeResolution}-mi domain owner on this hex.
                      </p>
                    )}

                    {ownership.crossResolutionOverlaps.length > 0 && (
                      <div className="overlap-notes">
                        {ownership.crossResolutionOverlaps.map(({ piece, fractionOfHex }) => {
                          const dom = domainById.get(piece.domainId);
                          return (
                            <div key={piece.id} className="field-hint">
                              Overlaps {piece.resolution}-mi{' '}
                              <strong>{dom?.name ?? piece.domainId}</strong> (
                              {formatHexPartLabel(piece.part)},{' '}
                              {Math.round(fractionOfHex * 100)}%)
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {domains.length > 0 ? (
                      <div className="ownership-controls">
                        <div className="field-block">
                          <label htmlFor="inspector-domain-select">Target domain</label>
                          <select
                            id="inspector-domain-select"
                            className="select-input"
                            value={assignDomainId}
                            onChange={(e) => setAssignDomainId(e.target.value)}
                          >
                            {domains.map((dom) => (
                              <option key={dom.id} value={dom.id}>
                                {dom.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="button-row">
                          <button
                            id="inspector-assign-full-hex-btn"
                            type="button"
                            className="btn btn-xs btn-primary"
                            disabled={!assignDomainId}
                            onClick={() =>
                              onAssignDomainTargets(assignDomainId, [
                                {
                                  resolution: activeResolution,
                                  coord: singleView.coord,
                                  part: { kind: 'full' },
                                },
                              ])
                            }
                          >
                            Assign Full Hex
                          </button>
                          <button
                            id="inspector-clear-ownership-btn"
                            type="button"
                            className="btn btn-xs"
                            disabled={ownership.directPieces.length === 0}
                            onClick={() =>
                              onUnassignDomainTargets([
                                {
                                  resolution: activeResolution,
                                  coord: singleView.coord,
                                  part: { kind: 'full' },
                                },
                              ])
                            }
                          >
                            Clear Owner
                          </button>
                        </div>

                        <div className="half-hex-inspector-box">
                          <span className="field-label">Split &amp; Assign Half-Hex</span>
                          <div className="two-col-inputs">
                            <select
                              id="inspector-split-axis-select"
                              className="select-input"
                              aria-label="Half-hex split axis"
                              value={splitAxis}
                              onChange={(e) =>
                                setSplitAxis(e.target.value as HexSplitAxis)
                              }
                            >
                              {HEX_SPLIT_AXES.map((a) => (
                                <option key={a.axis} value={a.axis}>
                                  {a.label}
                                </option>
                              ))}
                            </select>
                            <select
                              id="inspector-split-side-select"
                              className="select-input"
                              aria-label="Half-hex side"
                              value={splitSide}
                              onChange={(e) =>
                                setSplitSide(e.target.value as HexHalfSide)
                              }
                            >
                              <option value="negative">{axisMeta.negativeLabel}</option>
                              <option value="positive">{axisMeta.positiveLabel}</option>
                            </select>
                          </div>
                          <button
                            id="inspector-assign-half-hex-btn"
                            type="button"
                            className="btn btn-xs btn-full"
                            disabled={!assignDomainId}
                            onClick={() =>
                              onAssignDomainTargets(
                                assignDomainId,
                                [
                                  {
                                    resolution: activeResolution,
                                    coord: singleView.coord,
                                    part: {
                                      kind: 'half',
                                      axis: splitAxis,
                                      side: splitSide,
                                    },
                                  },
                                ],
                                { splitOwnFull: true },
                              )
                            }
                          >
                            Assign Half-Hex ({axisMeta.shortLabel}:{' '}
                            {splitSide === 'negative'
                              ? axisMeta.negativeLabel
                              : axisMeta.positiveLabel}
                            )
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-xs btn-full"
                        onClick={() => onOpenDomainsDrawer()}
                      >
                        Create a Domain to Assign Territory…
                      </button>
                    )}
                  </>
                );
              })()}

              {!isSingle && selectedCoords.length > 1 && (
                domains.length > 0 ? (
                  <div className="ownership-controls">
                    <div className="field-block">
                      <label htmlFor="inspector-bulk-domain-select">Assign selected hexes</label>
                      <select
                        id="inspector-bulk-domain-select"
                        className="select-input"
                        value={assignDomainId}
                        onChange={(e) => setAssignDomainId(e.target.value)}
                      >
                        {domains.map((dom) => (
                          <option key={dom.id} value={dom.id}>
                            {dom.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="button-row">
                      <button
                        id="inspector-bulk-assign-domain-btn"
                        type="button"
                        className="btn btn-xs btn-primary"
                        disabled={!assignDomainId}
                        onClick={() =>
                          onAssignDomainTargets(
                            assignDomainId,
                            selectedCoords.map((coord) => ({
                              resolution: activeResolution,
                              coord,
                              part: { kind: 'full' },
                            })),
                          )
                        }
                      >
                        Assign {selectedCoords.length} Hexes
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() =>
                          onUnassignDomainTargets(
                            selectedCoords.map((coord) => ({
                              resolution: activeResolution,
                              coord,
                              part: { kind: 'full' },
                            })),
                          )
                        }
                      >
                        Clear Ownership
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-xs btn-full"
                    onClick={() => onOpenDomainsDrawer()}
                  >
                    Create a Domain to Assign Territory…
                  </button>
                )
              )}
            </section>

            {/* Stage 8: Demographics, Rural/Urban Pops, Serfdom, Church & Races */}
            <HexDemographicsSection
              activeResolution={activeResolution}
              selectedCoords={selectedCoords}
              hexLayers={hexLayers}
              domains={domains}
              domainTerritories={domainTerritories}
              settlements={settlements}
              hexGridConfig={hexGridConfig}
              calibration={calibration}
              demographicRules={demographicRules}
              mines={mines}
              miningRules={miningRules}
              onUpdateSelectedHexes={onUpdateSelectedHexes}
              onRedistributeHexRuralWithinDomain={onRedistributeHexRuralWithinDomain}
            />

            {/* Settlements & Geographical Features on Single Selected Hex */}
            {isSingle && singleView && (
              <HexSettlementsAndFeaturesSection
                key={`${activeResolution}:${singleView.key}`}
                coord={singleView.coord}
                activeResolution={activeResolution}
                hexLayers={hexLayers}
                allSettlements={settlements}
                allFeatures={features}
                hexSettlements={singleHexSettlements}
                hexFeatures={singleHexFeatures}
                customFeatureTemplates={customFeatureTemplates}
                domains={domains}
                domainTerritories={domainTerritories}
                hexGridConfig={hexGridConfig}
                calibration={calibration}
                demographicRules={demographicRules}
                resolveSettlementDomain={(stl) => settlementDomainById.get(stl.id) ?? null}
                resolveSettlementDomainName={(stl) =>
                  settlementDomainById.get(stl.id)?.name ?? null
                }
                selectedEntity={selectedEntity}
                onToggleSettlementPresence={onToggleSettlementPresence}
                onAddSettlementOnHex={onAddSettlementOnHex}
                onUpdateSettlement={onUpdateSettlement}
                onRedistributeSettlementUrbanWithinDomain={
                  onRedistributeSettlementUrbanWithinDomain
                }
                onDeleteSettlement={onDeleteSettlement}
                onAddFeatureOnHex={onAddFeatureOnHex}
                onAddGeneratedFeatures={onAddGeneratedFeatures}
                onUpdateFeature={onUpdateFeature}
                onDeleteFeature={onDeleteFeature}
                onFocusEntity={onFocusEntity}
              />
            )}

            {!isSingle && imageSize && onAddGeneratedFeatures && (
              <section className="drawer-section">
                <div className="field-label-row">
                  <h3 className="section-heading">Geographical Features (Bulk)</h3>
                  <button
                    id="toggle-selected-bulk-feature-gen-btn"
                    type="button"
                    className={`btn btn-xs${showSelectedBulkGen ? ' btn-toggled' : ''}`}
                    onClick={() => setShowSelectedBulkGen((prev) => !prev)}
                  >
                    {showSelectedBulkGen ? 'Hide Generator' : 'Generate Outlands'}
                  </button>
                </div>
                {showSelectedBulkGen ? (
                  <BulkOutlandsFeatureGenerator
                    imageSize={imageSize}
                    hexLayers={hexLayers}
                    existingFeatures={features}
                    domains={domains}
                    territories={domainTerritories}
                    baseConfig={hexGridConfig}
                    calibration={calibration}
                    selectedCoords={selectedCoords}
                    selectedResolution={activeResolution}
                    defaultScope="selected_outlands"
                    onAddGeneratedFeatures={onAddGeneratedFeatures}
                    onClose={() => setShowSelectedBulkGen(false)}
                  />
                ) : (
                  <p className="field-hint">
                    Generate seeded Judges Journal terrain features &amp; lairs across the
                    non-civilized hexes in this selection without overwriting existing features.
                  </p>
                )}
              </section>
            )}

            {/* Stage 9 Mines & Quarries on Single Selected Hex */}
            {isSingle && singleView && onAddMineOnHex && onUpdateMine && onDeleteMine && (
              <HexMinesSection
                coord={singleView.coord}
                activeResolution={activeResolution}
                mines={mines}
                hexLayers={hexLayers}
                domains={domains}
                territories={domainTerritories}
                settlements={settlements}
                features={features}
                baseConfig={hexGridConfig}
                calibration={calibration}
                rules={miningRules}
                selectedEntity={selectedEntity}
                onAddMineOnHex={onAddMineOnHex}
                onUpdateMine={onUpdateMine}
                onDeleteMine={onDeleteMine}
                onFocusEntity={onFocusEntity}
              />
            )}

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
                {activeResolution < 6
                  ? isSingle
                    ? `Clear ${activeResolution}-mi Override`
                    : `Clear ${activeResolution}-mi Overrides (${selectedCoords.length})`
                  : isSingle
                    ? 'Clear Hex Data'
                    : `Clear Data on ${selectedCoords.length} Hexes`}
              </button>
            </section>
          </>
        )}

        {/* Campaign Persistence */}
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
            Auto-saves in this browser (campaign schema v{CAMPAIGN_SCHEMA_VERSION}). A persistent
            warning appears if autosave fails or is paused. Export JSON for portable backups
            independent of map images.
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
});
