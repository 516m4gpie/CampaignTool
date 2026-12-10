import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPPORTED_RESOLUTIONS,
  commitGestureHistoryState,
  countEditedHexesAcrossLayers,
  createEmptyMultiscaleLayers,
  createHistoryState,
  getLayerForResolution,
  hexKey,
  isHexDomainsEnabled,
  normalizeTags,
  parseHexKey,
  pushHistoryState,
  redoHistoryState,
  undoHistoryState,
  updateHexRecords,
  withUpdatedLayerForResolution,
  type HexRecord,
  type HexResolutionMiles,
  type UndoRedoState,
} from './campaign/hexData';
import {
  advanceCampaignDateByDays,
  advanceCampaignDateByMonths,
  appendCampaignEvent,
  appendCampaignSnapshot,
  captureWorldSnapshot,
  createDefaultCampaignClockState,
  formatCampaignDate,
  sanitizeCampaignDate,
  type CampaignCalendarMode,
  type CampaignClockState,
  type CampaignDate,
  type CampaignEventCategory,
  type WorkspaceMode,
} from './campaign/campaignClock';
import {
  createStableId,
  getEntityHexCoord,
  mergeRecognizedSettlements,
  type CampaignWorldState,
  type CustomFeatureTemplate,
  type FeatureCategory,
  type GeoFeatureRecord,
  type SettlementRecord,
} from './campaign/worldEntities';
import { CampaignClockPanel } from './components/CampaignClockPanel';
import { DomainsPanel } from './components/DomainsPanel';
import { GridControlsPanel } from './components/GridControlsPanel';
import { HexInspectorPanel } from './components/HexInspectorPanel';
import { MapSetupPanel } from './components/MapSetupPanel';
import {
  MonthlyTurnPanel,
  type ApprovedMonthlyTurnPayload,
} from './components/MonthlyTurnPanel';
import { RulersPanel } from './components/RulersPanel';
import { SettlementsPanel } from './components/SettlementsPanel';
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
  hexToImagePoint,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from './geometry/hexGrid';
import {
  computeCoarseHexesWithFineOverrides,
  gridConfigForResolution,
  resolveHexAtResolution,
} from './geometry/multiscale';
import { detectSettlementsFromMapImage } from './geometry/settlementDetector';
import {
  MIN_SCREEN_HEX_PX_FOR_GRID,
  type HexOverlayMode,
  type WorldEntityRef,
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
  CAMPAIGN_STORAGE_KEY,
  CAMPAIGN_STORAGE_KEYS_IN_PRIORITY,
  evaluateMapReferenceMatch,
  findMatchingLocalReferenceMap,
  hasSavedMapReference,
  loadCampaignStartup,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
  type CampaignDocumentV10,
  type CampaignMapReference,
} from './persistence/campaignFile';
import { useCampaignAutosave } from './persistence/useCampaignAutosave';
import { AutosaveBanner } from './components/AutosaveBanner';
import {
  HEX_SPLIT_AXES,
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  computeDomainSummaries,
  findDirectDomainAtPoint,
  removeDomainCascade,
  unassignTerritoryPieces,
  type DomainBrushShape,
  type DomainClassification,
  type DomainKind,
  type DomainRecord,
  type DomainTerritoryPiece,
  type TerritoryTarget,
} from './politics/domains';
import {
  DOMAIN_TYPE_CATALOG,
  createDefaultPoliticsRules,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
} from './politics/politicsTypes';
import {
  computeFeudalRealmNetwork,
  computeRulerSummaries,
  createDefaultRulerRecord,
  isPoliticalOverlayMode,
  projectPoliticalMapGeometries,
  wouldCreateVassalCycle,
  type DomainFeudalDirectMetrics,
} from './politics/rulers';
import {
  computeDomainDemographics,
  computeRegionalDemographicsSummary,
  createDefaultDemographicRules,
  evaluateHexOverlayDemographicsFast,
  mergeHalfDemographicsIntoWhole,
  type DemographicRulesConfig,
} from './simulation/demographics';
import {
  applyDomainBigBrush,
  applyHexRuralRedistribution,
  applySettlementUrbanRedistribution,
  type DomainBigBrushRequest,
  type HexRuralRedistributionRequest,
  type SettlementUrbanRedistributionRequest,
} from './simulation/domainBigBrush';
import {
  computeDomainEconomies,
  createDefaultDomainFiscalSettings,
  evaluateHexOverlayEconomyFast,
} from './simulation/economy';
import { createDefaultMineRecord } from './simulation/mining';
import {
  MINE_DEPOSIT_BY_ID,
  createDefaultMiningRules,
  type MineDepositType,
  type MineRecord,
  type MiningRulesConfig,
} from './simulation/miningTypes';
import {
  applyDomainRuralDeltaToHexLayers,
  createDefaultSimulationRules,
  getMoraleLevelMeta,
  type SimulationRulesConfig,
} from './simulation/moraleSimulation';

type ActiveDrawer =
  | 'none'
  | 'inspector'
  | 'domains'
  | 'rulers'
  | 'settlements'
  | 'clock'
  | 'monthly_turn'
  | 'grid'
  | 'setup';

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

  const [startupLoad] = useState(() => loadCampaignStartup(window.localStorage));
  const initialCampaign: CampaignDocumentV10 = startupLoad.doc;
  const [campaignName, setCampaignName] = useState<string>(initialCampaign.campaignName);
  const [simulationRules, setSimulationRules] = useState<SimulationRulesConfig>(
    initialCampaign.simulationRules,
  );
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
  const [worldHistory, setWorldHistory] = useState<UndoRedoState<CampaignWorldState>>(() =>
    createHistoryState({
      hexLayers: {
        hexes6mi: initialCampaign.hexes6mi,
        hexes3mi: initialCampaign.hexes3mi,
        hexes1mi: initialCampaign.hexes1mi,
      },
      settlements: initialCampaign.settlements,
      features: initialCampaign.features,
      customFeatureTemplates: initialCampaign.customFeatureTemplates,
      domains: initialCampaign.domains,
      domainTerritories: initialCampaign.domainTerritories,
      rulers: initialCampaign.rulers,
      politicsRules: initialCampaign.politicsRules,
      demographicRules: initialCampaign.demographicRules,
      mines: initialCampaign.mines,
      miningRules: initialCampaign.miningRules,
      campaignClock: initialCampaign.campaignClock,
    }),
  );

  const [overlayMode, setOverlayMode] = useState<HexOverlayMode>('terrain');
  const [showDomainBorders, setShowDomainBorders] = useState<boolean>(true);
  const [activeDomainId, setActiveDomainId] = useState<string | null>(
    initialCampaign.domains[0]?.id ?? null,
  );
  const [activeRulerId, setActiveRulerId] = useState<string | null>(
    initialCampaign.rulers[0]?.id ?? null,
  );
  const [domainBrushShape, setDomainBrushShape] = useState<DomainBrushShape>('full');
  const [autoEnableUncivilizedDomains, setAutoEnableUncivilizedDomains] =
    useState<boolean>(false);
  const [showSettlements, setShowSettlements] = useState<boolean>(true);
  const [showFeatures, setShowFeatures] = useState<boolean>(true);
  const [showMines, setShowMines] = useState<boolean>(true);
  const [selectedEntity, setSelectedEntity] = useState<WorldEntityRef | null>(null);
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
  // Persisted map reference kept independent of the currently displayed raster
  // so reloading or importing JSON never silently overwrites the expected map.
  const [savedMapReference, setSavedMapReference] = useState<CampaignMapReference>(
    () => initialCampaign.mapReference,
  );
  const [mapMismatchDismissed, setMapMismatchDismissed] = useState<boolean>(false);
  const [localMaps, setLocalMaps] = useState<LocalReferenceMapEntry[]>([]);
  // Autosave waits for startup local-map discovery so the transient sample map
  // reference is never written over the stored one on mount.
  const [initialMapSettled, setInitialMapSettled] = useState<boolean>(false);
  const [selectedLocalUrl, setSelectedLocalUrl] = useState<string>('');
  const [scale, setScale] = useState<number>(1);
  // Ref-isolated cursor HUD state so 60–120 Hz mousemove triggers zero App/drawer re-renders (H-14)
  const cursorCoordsElRef = useRef<HTMLSpanElement | null>(null);
  const cursorHexElRef = useRef<HTMLSpanElement | null>(null);
  const lastCursorHudRef = useRef<{
    rx: number | null;
    ry: number | null;
    hexStr: string | null;
  }>({ rx: null, ry: null, hexStr: null });
  const activeResolutionRef = useRef<HexResolutionMiles>(activeResolution);
  activeResolutionRef.current = activeResolution;
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDetectingGrid, setIsDetectingGrid] = useState<boolean>(false);
  const [isRecognizingSettlements, setIsRecognizingSettlements] = useState<boolean>(false);
  const [lastDetection, setLastDetection] = useState<GridDetectionResult | null>(null);
  const [detectionError, setDetectionError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [sampleNoticeDismissed, setSampleNoticeDismissed] = useState<boolean>(false);

  const world = worldHistory.present;
  const worldPresentRef = useRef<CampaignWorldState>(world);
  worldPresentRef.current = world;
  const domainBrushBaselineRef = useRef<CampaignWorldState | null>(null);
  const hexLayers = world.hexLayers;
  const settlements = world.settlements;
  const features = world.features;
  const customFeatureTemplates = world.customFeatureTemplates;
  const domains = world.domains;
  const domainTerritories = world.domainTerritories;
  const rulers = world.rulers;
  const politicsRules = world.politicsRules;
  const demographicRules = world.demographicRules;
  const mines = world.mines;
  const miningRules = world.miningRules;
  const campaignClock = world.campaignClock;

  const mapRefMatch = useMemo(
    () => evaluateMapReferenceMatch(savedMapReference, mapImage),
    [savedMapReference, mapImage],
  );

  const activeDomain = useMemo(
    () => domains.find((d) => d.id === activeDomainId) ?? null,
    [domains, activeDomainId],
  );

  const domainGeometries = useMemo(
    () =>
      buildDomainRenderGeometry(
        domains,
        domainTerritories,
        hexGridConfig,
        calibration,
      ),
    [domains, domainTerritories, hexGridConfig, calibration],
  );

  const domainSummaries = useMemo(
    () =>
      computeDomainSummaries(
        domains,
        domainTerritories,
        settlements,
        features,
        hexGridConfig,
        calibration,
      ),
    [domains, domainTerritories, settlements, features, hexGridConfig, calibration],
  );

  const domainDemographics = useMemo(
    () =>
      computeDomainDemographics(
        domains,
        domainTerritories,
        settlements,
        hexLayers,
        hexGridConfig,
        calibration,
        demographicRules,
        mines,
        miningRules,
      ),
    [
      domains,
      domainTerritories,
      settlements,
      hexLayers,
      hexGridConfig,
      calibration,
      demographicRules,
      mines,
      miningRules,
    ],
  );

  const domainEconomies = useMemo(
    () =>
      computeDomainEconomies({
        domains,
        territories: domainTerritories,
        settlements,
        features,
        hexLayers,
        baseConfig: hexGridConfig,
        calibration,
        demographicRules,
        mines,
        miningRules,
        rulers,
        politicsRules,
      }),
    [
      domains,
      domainTerritories,
      settlements,
      features,
      hexLayers,
      hexGridConfig,
      calibration,
      demographicRules,
      mines,
      miningRules,
      rulers,
      politicsRules,
    ],
  );

  const feudalRealmNetwork = useMemo(() => {
    const directMetricsByDomainId = new Map<string, DomainFeudalDirectMetrics>();
    for (const dom of domains) {
      const ledger = domainEconomies.get(dom.id);
      let maxUrban = 0;
      if (ledger) {
        for (const s of ledger.includedSettlements) {
          if (s.urbanFamilies > maxUrban) maxUrban = s.urbanFamilies;
        }
      }
      directMetricsByDomainId.set(dom.id, {
        directFamilies: ledger?.totalFamilies ?? 0,
        directSixMileHexes:
          ledger?.effectiveSixMileHexes ??
          domainSummaries.get(dom.id)?.effectiveSixMileHexes ??
          0,
        directGrossRevenueGp: ledger ? ledger.totalRevenueGp - ledger.tributeReceivedGp : 0,
        directNetIncomeBeforeTributeGp: ledger
          ? ledger.netMonthlyIncomeGp - ledger.tributeReceivedGp + ledger.tributePaidGp
          : 0,
        directRuralFamilies: ledger?.ruralFamilies ?? 0,
        directUrbanFamilies: ledger?.urbanFamilies ?? 0,
        maxUrbanSettlementFamilies: maxUrban,
      });
    }
    return computeFeudalRealmNetwork({
      domains,
      rulers,
      directMetricsByDomainId,
      politicsRules,
    });
  }, [domains, rulers, domainEconomies, domainSummaries, politicsRules]);

  const rulerSummaries = useMemo(() => {
    const domainNetIncomeById = new Map<
      string,
      { netMonthlyIncomeGp: number; incomeForXpPurposesGp: number }
    >();
    for (const [id, ledger] of domainEconomies.entries()) {
      domainNetIncomeById.set(id, {
        netMonthlyIncomeGp: ledger.netMonthlyIncomeGp,
        incomeForXpPurposesGp: ledger.incomeForXpPurposesGp,
      });
    }
    return computeRulerSummaries({
      rulers,
      domains,
      realmNetwork: feudalRealmNetwork,
      domainNetIncomeById,
      politicsRules,
    });
  }, [rulers, domains, feudalRealmNetwork, domainEconomies, politicsRules]);

  const displayDomainGeometries = useMemo(() => {
    if (!isPoliticalOverlayMode(overlayMode) || overlayMode === 'political') {
      return domainGeometries;
    }
    return projectPoliticalMapGeometries({
      mode: overlayMode,
      baseGeometries: domainGeometries,
      domains,
      rulers,
      realmNetwork: feudalRealmNetwork,
    });
  }, [overlayMode, domainGeometries, domains, rulers, feudalRealmNetwork]);

  const displayActiveDomainId = useMemo(() => {
    if (!activeDomainId) return null;
    if (overlayMode === 'political_realms') {
      return feudalRealmNetwork.byDomainId.get(activeDomainId)?.sovereignDomainId ?? activeDomainId;
    }
    if (overlayMode === 'political_rulers') {
      const dom = domains.find((d) => d.id === activeDomainId);
      if (dom?.rulerId) {
        const match = displayDomainGeometries.find((g) => g.domain.rulerId === dom.rulerId);
        return match?.domain.id ?? activeDomainId;
      }
    }
    return activeDomainId;
  }, [activeDomainId, overlayMode, feudalRealmNetwork, domains, displayDomainGeometries]);

  const regionalDemographics = useMemo(
    () =>
      computeRegionalDemographicsSummary(
        domains,
        domainTerritories,
        settlements,
        hexLayers,
        hexGridConfig,
        calibration,
        demographicRules,
        mines,
        miningRules,
      ),
    [
      domains,
      domainTerritories,
      settlements,
      hexLayers,
      hexGridConfig,
      calibration,
      demographicRules,
      mines,
      miningRules,
    ],
  );

  const hexesWithMines = useMemo(() => {
    const map = new Map<string, { count: number; totalFamilies: number; color: string }>();
    for (const m of mines) {
      const coord = getEntityHexCoord(m, hexGridConfig, activeResolution, calibration);
      const key = hexKey(coord);
      const prev = map.get(key);
      const color = MINE_DEPOSIT_BY_ID[m.depositType].color;
      if (prev) {
        map.set(key, {
          count: prev.count + 1,
          totalFamilies: prev.totalFamilies + m.assignedFamilies,
          color: prev.color,
        });
      } else {
        map.set(key, { count: 1, totalFamilies: m.assignedFamilies, color });
      }
    }
    return map;
  }, [mines, hexGridConfig, activeResolution, calibration]);

  const sampleOverlayDemographics = useMemo(() => {
    const cache = new Map<
      string,
      ReturnType<typeof evaluateHexOverlayDemographicsFast>
    >();
    return (coord: AxialCoord) => {
      const k = hexKey(coord);
      if (cache.has(k)) {
        return cache.get(k) ?? null;
      }
      const res = evaluateHexOverlayDemographicsFast(
        coord,
        activeResolution,
        hexLayers,
        domains,
        domainTerritories,
        hexGridConfig,
        calibration,
        demographicRules,
        mines,
        miningRules,
      );
      cache.set(k, res);
      return res;
    };
  }, [
    activeResolution,
    hexLayers,
    domains,
    domainTerritories,
    hexGridConfig,
    calibration,
    demographicRules,
    mines,
    miningRules,
  ]);

  const sampleOverlayEconomy = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof evaluateHexOverlayEconomyFast>>();
    return (coord: AxialCoord) => {
      const k = hexKey(coord);
      if (cache.has(k)) {
        return cache.get(k) ?? null;
      }
      const res = evaluateHexOverlayEconomyFast(
        coord,
        activeResolution,
        hexLayers,
        domains,
        domainTerritories,
        features,
        hexGridConfig,
        calibration,
        demographicRules,
      );
      cache.set(k, res);
      return res;
    };
  }, [
    activeResolution,
    hexLayers,
    domains,
    domainTerritories,
    features,
    hexGridConfig,
    calibration,
    demographicRules,
  ]);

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

  const buildLiveWorldSnapshot = useCallback(
    () =>
      captureWorldSnapshot({
        id: 'snp-live',
        date: campaignClock.currentDate,
        calendarMode: campaignClock.calendarMode,
        label: 'Current State',
        domains,
        rulers,
        settlements,
        mines,
        domainDemographics,
        domainEconomies,
        regionalTotals: {
          ruralFamilies: regionalDemographics.ruralFamilies,
          urbanFamilies: regionalDemographics.urbanFamilies,
          minerFamilies: regionalDemographics.minerFamilies,
          totalFamilies: regionalDemographics.totalFamilies,
        },
        hexStats: layerCounts,
      }),
    [
      campaignClock.currentDate,
      campaignClock.calendarMode,
      domains,
      rulers,
      settlements,
      mines,
      domainDemographics,
      domainEconomies,
      regionalDemographics,
      layerCounts,
    ],
  );

  // Only materialize liveWorldSnapshot on render while the Timeline / Clock drawer is open (P-05)
  const liveWorldSnapshot = useMemo(
    () => (activeDrawer === 'clock' ? buildLiveWorldSnapshot() : null),
    [activeDrawer, buildLiveWorldSnapshot],
  );

  const buildCurrentCampaignDocument = useCallback((): CampaignDocumentV10 => {
    return {
      schemaVersion: CAMPAIGN_SCHEMA_VERSION,
      app: 'C1028',
      campaignName: campaignName.trim() || 'Arrat Campaign',
      updatedAt: new Date().toISOString(),
      mapReference: {
        fileName: savedMapReference.fileName,
        width: savedMapReference.width,
        height: savedMapReference.height,
      },
      calibration,
      grid: { ...hexGridConfig, hexMiles: activeResolution },
      hexes6mi: hexLayers.hexes6mi,
      hexes3mi: hexLayers.hexes3mi,
      hexes1mi: hexLayers.hexes1mi,
      settlements,
      features,
      customFeatureTemplates,
      domains,
      domainTerritories,
      rulers,
      politicsRules,
      demographicRules,
      mines,
      miningRules,
      campaignClock,
      simulationRules,
    };
  }, [
    campaignName,
    savedMapReference.fileName,
    savedMapReference.width,
    savedMapReference.height,
    calibration,
    hexGridConfig,
    activeResolution,
    hexLayers,
    settlements,
    features,
    customFeatureTemplates,
    domains,
    domainTerritories,
    rulers,
    politicsRules,
    demographicRules,
    mines,
    miningRules,
    campaignClock,
    simulationRules,
  ]);

  const autosave = useCampaignAutosave({
    storage: window.localStorage,
    initialFailures: startupLoad.failures,
    initialRevision: startupLoad.revision,
    initialStoredDocument:
      startupLoad.sourceKey === CAMPAIGN_STORAGE_KEY ? startupLoad.doc : null,
    enabled: initialMapSettled,
    buildDocument: buildCurrentCampaignDocument,
  });

  const handleDownloadUnreadableStorage = useCallback(() => {
    for (const key of CAMPAIGN_STORAGE_KEYS_IN_PRIORITY) {
      if (!startupLoad.failures.some((f) => f.key === key)) continue;
      let raw: string | null = null;
      try {
        raw = window.localStorage.getItem(key);
      } catch {
        raw = null;
      }
      if (raw == null) continue;
      const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `unreadable-${key}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }, [startupLoad.failures]);

  useEffect(() => {
    if (!statusToast) return;
    const timer = window.setTimeout(() => setStatusToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [statusToast]);

  const replaceMapImage = useCallback((next: LoadedMapImage) => {
    setMapImage((previous) => {
      previous.revoke?.();
      return next;
    });
    setErrorMessage(null);
    lastCursorHudRef.current = { rx: null, ry: null, hexStr: null };
    if (cursorCoordsElRef.current) {
      cursorCoordsElRef.current.textContent = 'Image px: —';
    }
    if (cursorHexElRef.current) {
      cursorHexElRef.current.textContent = `Hex (${activeResolutionRef.current} mi): —`;
    }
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
      const discovered = await fetchLocalReferenceMaps().catch(
        () => [] as LocalReferenceMapEntry[],
      );
      if (cancelled) return;
      if (discovered.length === 0) {
        setInitialMapSettled(true);
        return;
      }
      setLocalMaps(discovered);

      const savedRef = initialCampaign.mapReference;
      const hasSaved = hasSavedMapReference(savedRef);
      const target = hasSaved
        ? findMatchingLocalReferenceMap(discovered, savedRef)
        : discovered[0];

      if (!target) {
        // Campaign expects a specific map not present in references/; keep savedMapReference
        // untouched and let the mismatch banner tell the GM which map to reopen.
        setInitialMapSettled(true);
        return;
      }

      setIsLoading(true);
      try {
        const loaded = await loadImageFromUrl(target.url, target.name, 'local-reference');
        if (!cancelled) {
          setSelectedLocalUrl(target.url);
          replaceMapImage(loaded);
          if (!hasSaved) {
            setSavedMapReference({
              fileName: loaded.name,
              width: loaded.width,
              height: loaded.height,
            });
          }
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
          setInitialMapSettled(true);
        }
      }
    }
    void initLocalMaps();
    return () => {
      cancelled = true;
    };
  }, [initialCampaign.mapReference, replaceMapImage]);

  const handleOpenMapFile = useCallback(
    async (file: File) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const loaded = await loadImageFromFile(file);
        setSelectedLocalUrl('');
        replaceMapImage(loaded);
        setSavedMapReference({
          fileName: loaded.name,
          width: loaded.width,
          height: loaded.height,
        });
        setMapMismatchDismissed(false);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Could not open map image.');
      } finally {
        setIsLoading(false);
      }
    },
    [replaceMapImage],
  );

  const handleLoadCampaignFile = useCallback(
    async (file: File) => {
      setErrorMessage(null);
      try {
        const text = await file.text();
        const loaded = parseAndMigrateCampaignDocument(text);
        domainBrushBaselineRef.current = null;
        setCampaignName(loaded.campaignName);
        setSimulationRules(loaded.simulationRules);
        setSavedMapReference(loaded.mapReference);
        setMapMismatchDismissed(false);
        setCalibration(loaded.calibration);
        setHexGridConfig({ ...loaded.grid, hexMiles: 6 });
        setActiveResolution(
          loaded.grid.hexMiles === 3 || loaded.grid.hexMiles === 1
            ? loaded.grid.hexMiles
            : 6,
        );
        setWorldHistory(
          createHistoryState({
            hexLayers: {
              hexes6mi: loaded.hexes6mi,
              hexes3mi: loaded.hexes3mi,
              hexes1mi: loaded.hexes1mi,
            },
            settlements: loaded.settlements,
            features: loaded.features,
            customFeatureTemplates: loaded.customFeatureTemplates,
            domains: loaded.domains,
            domainTerritories: loaded.domainTerritories,
            rulers: loaded.rulers,
            politicsRules: loaded.politicsRules,
            demographicRules: loaded.demographicRules,
            mines: loaded.mines,
            miningRules: loaded.miningRules,
            campaignClock: loaded.campaignClock,
          }),
        );
        setActiveDomainId(loaded.domains[0]?.id ?? null);
        setActiveRulerId(loaded.rulers[0]?.id ?? null);
        setSelectedHexKeys(new Set());
        setSelectedEntity(null);
        setInteractionMode('select');
        setCalibrationPoints({ pointA: null, pointB: null });

        // If a matching local reference map is already discovered, load it automatically
        const matchingLocal = findMatchingLocalReferenceMap(localMaps, loaded.mapReference);
        if (matchingLocal && matchingLocal.url !== selectedLocalUrl) {
          setIsLoading(true);
          try {
            const loadedImg = await loadImageFromUrl(
              matchingLocal.url,
              matchingLocal.name,
              'local-reference',
            );
            setSelectedLocalUrl(matchingLocal.url);
            replaceMapImage(loadedImg);
          } catch {
            // Keep current raster; mismatch banner will still identify expected map
          } finally {
            setIsLoading(false);
          }
        }

        const counts = countEditedHexesAcrossLayers({
          hexes6mi: loaded.hexes6mi,
          hexes3mi: loaded.hexes3mi,
          hexes1mi: loaded.hexes1mi,
        });
        setStatusToast(
          `Loaded "${loaded.campaignName}" (${loaded.domains.length} domains, ${loaded.rulers.length} rulers, ${loaded.settlements.length} settlements, ${loaded.mines.length} mines, ${loaded.features.length} features, ${counts.total} hexes).`,
        );
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to load campaign JSON file.',
        );
      }
    },
    [localMaps, selectedLocalUrl, replaceMapImage],
  );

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
    setStatusToast(
      `Saved ${filename} (${domains.length} domains, ${rulers.length} rulers, ${settlements.length} settlements, ${mines.length} mines, ${features.length} features, ${layerCounts.total} hexes).`,
    );
  }, [
    buildCurrentCampaignDocument,
    domains.length,
    rulers.length,
    settlements.length,
    mines.length,
    features.length,
    layerCounts.total,
  ]);

  const handleResetCampaign = useCallback(() => {
    domainBrushBaselineRef.current = null;
    setCampaignName('Arrat Campaign');
    setSimulationRules(createDefaultSimulationRules());
    setSavedMapReference(
      mapImage.source === 'sample'
        ? { fileName: null, width: 0, height: 0 }
        : { fileName: mapImage.name, width: mapImage.width, height: mapImage.height },
    );
    setMapMismatchDismissed(false);
    setWorldHistory(
      createHistoryState({
        hexLayers: createEmptyMultiscaleLayers(),
        settlements: [],
        features: [],
        customFeatureTemplates: [],
        domains: [],
        domainTerritories: [],
        rulers: [],
        politicsRules: createDefaultPoliticsRules(),
        demographicRules: createDefaultDemographicRules(),
        mines: [],
        miningRules: createDefaultMiningRules(),
        campaignClock: createDefaultCampaignClockState(),
      }),
    );
    setActiveDomainId(null);
    setActiveRulerId(null);
    setSelectedHexKeys(new Set());
    setSelectedEntity(null);
    setInteractionMode('select');
    setStatusToast('Cleared campaign hexes, domains, rulers, settlements, mines, and features.');
  }, [mapImage.source, mapImage.name, mapImage.width, mapImage.height]);

  // -------------------------------------------------------------------------
  // Stage 12: Generative vs. Campaign Mode, dd-mm-yyyy Clock & Event Chronicle
  // -------------------------------------------------------------------------

  const withCampaignAutoEvent = useCallback(
    (
      clock: CampaignClockState,
      input: {
        category: CampaignEventCategory;
        title: string;
        details?: string;
        domainId?: string | null;
        rulerId?: string | null;
        settlementId?: string | null;
        mineId?: string | null;
        hexKey?: string | null;
        coalesceKey?: string;
      },
    ): CampaignClockState => {
      if (clock.workspaceMode !== 'campaign' || !clock.autoLogEditsInCampaignMode) {
        return clock;
      }
      return {
        ...clock,
        events: appendCampaignEvent(clock.events, {
          id: createStableId('evt'),
          date: { ...clock.currentDate },
          calendarMode: clock.calendarMode,
          category: input.category,
          source: 'auto',
          title: input.title,
          details: input.details ?? '',
          ...(input.domainId ? { domainId: input.domainId } : {}),
          ...(input.rulerId ? { rulerId: input.rulerId } : {}),
          ...(input.settlementId ? { settlementId: input.settlementId } : {}),
          ...(input.mineId ? { mineId: input.mineId } : {}),
          ...(input.hexKey ? { hexKey: input.hexKey } : {}),
          ...(input.coalesceKey ? { coalesceKey: input.coalesceKey } : {}),
        }),
      };
    },
    [],
  );

  const handleSwitchWorkspaceMode = useCallback(
    (nextMode: WorkspaceMode) => {
      const curClock = worldPresentRef.current.campaignClock;
      if (curClock.workspaceMode === nextMode) return;
      const willCaptureBaseline = nextMode === 'campaign' && !curClock.baselineSnapshot;
      const snapshotForBaseline = willCaptureBaseline ? buildLiveWorldSnapshot() : null;
      setWorldHistory((prev) => {
        const prevClock = prev.present.campaignClock;
        if (prevClock.workspaceMode === nextMode) return prev;
        let nextClock: CampaignClockState;
        if (nextMode === 'campaign' && !prevClock.baselineSnapshot && snapshotForBaseline) {
          const baseline = {
            ...snapshotForBaseline,
            id: 'snp-baseline',
            date: { ...prevClock.currentDate },
            calendarMode: prevClock.calendarMode,
            label: 'Campaign Baseline',
          };
          nextClock = {
            ...prevClock,
            workspaceMode: 'campaign',
            startDate: prevClock.events.length === 0 ? { ...prevClock.currentDate } : prevClock.startDate,
            baselineSnapshot: baseline,
          };
        } else {
          nextClock = { ...prevClock, workspaceMode: nextMode };
        }
        return pushHistoryState(prev, { ...prev.present, campaignClock: nextClock });
      });
      setStatusToast(
        nextMode === 'campaign'
          ? willCaptureBaseline
            ? `Campaign Mode active (${formatCampaignDate(curClock.currentDate)}) — baseline snapshot captured.`
            : `Campaign Mode active (${formatCampaignDate(curClock.currentDate)}) — tracking in-game changes.`
          : 'Generative Mode active — GM worldbuilding edits will not append to the in-game chronicle.',
      );
    },
    [buildLiveWorldSnapshot],
  );

  const handleSetCampaignDate = useCallback((nextDate: CampaignDate) => {
    setWorldHistory((prev) => {
      const prevClock = prev.present.campaignClock;
      const clean = sanitizeCampaignDate(nextDate, prevClock.calendarMode);
      const nextClock: CampaignClockState =
        prevClock.workspaceMode === 'generative'
          ? { ...prevClock, currentDate: clean, startDate: clean }
          : { ...prevClock, currentDate: clean };
      return pushHistoryState(prev, { ...prev.present, campaignClock: nextClock });
    });
  }, []);

  const handleAdvanceDays = useCallback((days: number) => {
    setWorldHistory((prev) => {
      const prevClock = prev.present.campaignClock;
      const nextDate = advanceCampaignDateByDays(prevClock.currentDate, days, prevClock.calendarMode);
      const nextClock: CampaignClockState =
        prevClock.workspaceMode === 'generative'
          ? { ...prevClock, currentDate: nextDate, startDate: nextDate }
          : { ...prevClock, currentDate: nextDate };
      return pushHistoryState(prev, { ...prev.present, campaignClock: nextClock });
    });
  }, []);

  const handleAdvanceMonths = useCallback(
    (months: number) => {
      const curClock = worldPresentRef.current.campaignClock;
      const willAutoSnapshot =
        curClock.workspaceMode === 'campaign' &&
        months > 0 &&
        curClock.autoSnapshotOnMonthAdvance;
      const checkpointSnapshot = willAutoSnapshot ? buildLiveWorldSnapshot() : null;
      setWorldHistory((prev) => {
        const prevClock = prev.present.campaignClock;
        const nextDate = advanceCampaignDateByMonths(
          prevClock.currentDate,
          months,
          prevClock.calendarMode,
        );
        if (prevClock.workspaceMode === 'generative') {
          return pushHistoryState(prev, {
            ...prev.present,
            campaignClock: { ...prevClock, currentDate: nextDate, startDate: nextDate },
          });
        }
        const nextSnapshots =
          months > 0 && prevClock.autoSnapshotOnMonthAdvance && checkpointSnapshot
            ? appendCampaignSnapshot(prevClock.snapshots, {
                ...checkpointSnapshot,
                id: createStableId('snp'),
                date: nextDate,
                calendarMode: prevClock.calendarMode,
                label: `Monthly Checkpoint`,
              })
            : prevClock.snapshots;
        return pushHistoryState(prev, {
          ...prev.present,
          campaignClock: {
            ...prevClock,
            currentDate: nextDate,
            snapshots: nextSnapshots,
          },
        });
      });
    },
    [buildLiveWorldSnapshot],
  );

  const handleChangeCalendarMode = useCallback((mode: CampaignCalendarMode) => {
    const curClock = worldPresentRef.current.campaignClock;
    const nextCurrent = sanitizeCampaignDate(curClock.currentDate, mode);
    const nextStart = sanitizeCampaignDate(curClock.startDate, mode);
    const adjusted =
      nextCurrent.day !== curClock.currentDate.day ||
      nextStart.day !== curClock.startDate.day;
    setWorldHistory((prev) => {
      const prevClock = prev.present.campaignClock;
      return pushHistoryState(prev, {
        ...prev.present,
        campaignClock: {
          ...prevClock,
          calendarMode: mode,
          currentDate: sanitizeCampaignDate(prevClock.currentDate, mode),
          startDate: sanitizeCampaignDate(prevClock.startDate, mode),
        },
      });
    });
    if (adjusted) {
      setStatusToast(
        `Switched calendar to ${mode === 'fantasy_30' ? '30-day months' : 'Standard'} (active date adjusted to ${formatCampaignDate(nextCurrent)}; historical chronicle & snapshot dates preserved).`,
      );
    }
  }, []);

  const handleChangeClockOption = useCallback(
    (
      patch: Partial<
        Pick<CampaignClockState, 'autoLogEditsInCampaignMode' | 'autoSnapshotOnMonthAdvance'>
      >,
    ) => {
      setWorldHistory((prev) => ({
        ...prev,
        present: {
          ...prev.present,
          campaignClock: { ...prev.present.campaignClock, ...patch },
        },
      }));
    },
    [],
  );

  const handleCaptureBaseline = useCallback(() => {
    const curDate = worldPresentRef.current.campaignClock.currentDate;
    const snap = buildLiveWorldSnapshot();
    setWorldHistory((prev) => {
      const prevClock = prev.present.campaignClock;
      return pushHistoryState(prev, {
        ...prev.present,
        campaignClock: {
          ...prevClock,
          startDate: { ...prevClock.currentDate },
          baselineSnapshot: {
            ...snap,
            id: 'snp-baseline',
            date: { ...prevClock.currentDate },
            calendarMode: prevClock.calendarMode,
            label: 'Campaign Baseline',
          },
        },
      });
    });
    setStatusToast(
      `Captured Campaign Baseline snapshot at ${formatCampaignDate(curDate)}.`,
    );
  }, [buildLiveWorldSnapshot]);

  const handleCaptureSnapshot = useCallback(
    (label?: string) => {
      const curDate = worldPresentRef.current.campaignClock.currentDate;
      const snap = buildLiveWorldSnapshot();
      setWorldHistory((prev) => {
        const prevClock = prev.present.campaignClock;
        return pushHistoryState(prev, {
          ...prev.present,
          campaignClock: {
            ...prevClock,
            snapshots: appendCampaignSnapshot(prevClock.snapshots, {
              ...snap,
              id: createStableId('snp'),
              date: { ...prevClock.currentDate },
              calendarMode: prevClock.calendarMode,
              label: label?.trim() || `Snapshot (${formatCampaignDate(prevClock.currentDate)})`,
            }),
          },
        });
      });
      setStatusToast(`Saved world snapshot at ${formatCampaignDate(curDate)}.`);
    },
    [buildLiveWorldSnapshot],
  );

  const handleDeleteSnapshot = useCallback((snapshotId: string) => {
    setWorldHistory((prev) => {
      const prevClock = prev.present.campaignClock;
      return pushHistoryState(prev, {
        ...prev.present,
        campaignClock: {
          ...prevClock,
          snapshots: prevClock.snapshots.filter((s) => s.id !== snapshotId),
        },
      });
    });
  }, []);

  const handleAddManualEvent = useCallback(
    (input: {
      category: CampaignEventCategory;
      title: string;
      details: string;
      domainId: string | null;
    }) => {
      setWorldHistory((prev) => {
        const prevClock = prev.present.campaignClock;
        return pushHistoryState(prev, {
          ...prev.present,
          campaignClock: {
            ...prevClock,
            events: appendCampaignEvent(prevClock.events, {
              id: createStableId('evt'),
              date: { ...prevClock.currentDate },
              calendarMode: prevClock.calendarMode,
              category: input.category,
              source: 'manual',
              title: input.title,
              details: input.details,
              ...(input.domainId ? { domainId: input.domainId } : {}),
            }),
          },
        });
      });
    },
    [],
  );

  const handleDeleteEvent = useCallback((eventId: string) => {
    setWorldHistory((prev) => {
      const prevClock = prev.present.campaignClock;
      return pushHistoryState(prev, {
        ...prev.present,
        campaignClock: {
          ...prevClock,
          events: prevClock.events.filter((ev) => ev.id !== eventId),
        },
      });
    });
  }, []);

  const handleClearAutoEvents = useCallback(() => {
    setWorldHistory((prev) => {
      const prevClock = prev.present.campaignClock;
      return pushHistoryState(prev, {
        ...prev.present,
        campaignClock: {
          ...prevClock,
          events: prevClock.events.filter((ev) => ev.source !== 'auto'),
        },
      });
    });
  }, []);

  const handleApplyMonthlyTurn = useCallback(
    (payload: ApprovedMonthlyTurnPayload) => {
      const curWorld = worldPresentRef.current;
      if (curWorld.campaignClock.workspaceMode !== 'campaign') {
        setStatusToast('Switch to Campaign Mode before applying a Monthly Turn.');
        return;
      }

      const domainMoraleById = new Map(
        payload.domainResults.map((r) => [r.domainId, r.finalMorale]),
      );
      const cityMoraleById = new Map(
        payload.cityResults.map((c) => [c.settlementId, c.finalMorale]),
      );

      const computePostTurnWorld = (world: typeof curWorld) => {
        const prevClock = world.campaignClock;
        if (prevClock.workspaceMode !== 'campaign') return null;

        // 1. Apply rural deltas ONCE with full multiscale & half-hex awareness
        let nextLayers = world.hexLayers;
        const appliedByDomainId = new Map<string, number>();
        let totalAppliedRuralDelta = 0;
        let totalUnallocated = 0;

        for (const dr of payload.domainResults) {
          if (dr.finalRuralDelta !== 0) {
            const res = applyDomainRuralDeltaToHexLayers({
              domainId: dr.domainId,
              deltaFamilies: dr.finalRuralDelta,
              territories: world.domainTerritories,
              hexLayers: nextLayers,
              baseConfig: hexGridConfig,
              calibration,
              demographicRules: world.demographicRules,
            });
            nextLayers = res.hexLayers;
            appliedByDomainId.set(dr.domainId, res.appliedDelta);
            totalAppliedRuralDelta += res.appliedDelta;
            totalUnallocated += Math.abs(res.unallocatedDelta);
          }
        }

        const nextDomains = world.domains.map((d) =>
          domainMoraleById.has(d.id)
            ? { ...d, currentMoraleScore: domainMoraleById.get(d.id)! }
            : d,
        );
        const nextSettlements = world.settlements.map((s) =>
          cityMoraleById.has(s.id)
            ? { ...s, currentMoraleScore: cityMoraleById.get(s.id)! }
            : s,
        );

        const summaryParts: string[] = payload.domainResults.slice(0, 6).map((dr) => {
          const meta = getMoraleLevelMeta(dr.finalMorale);
          const applied = appliedByDomainId.get(dr.domainId) ?? 0;
          const dSign = applied >= 0 ? '+' : '';
          return `${dr.domainName}: ${dr.finalMorale >= 0 ? '+' : ''}${dr.finalMorale} ${meta.label}, ${dSign}${applied} fam`;
        });
        if (payload.cityResults.length > 0) {
          summaryParts.push(
            ...payload.cityResults.slice(0, 4).map((cr) => {
              const meta = getMoraleLevelMeta(cr.finalMorale);
              return `City ${cr.settlementName}: ${cr.finalMorale >= 0 ? '+' : ''}${cr.finalMorale} ${meta.label}`;
            }),
          );
        }

        const nextDate = payload.advanceMonthOnApply
          ? advanceCampaignDateByMonths(prevClock.currentDate, 1, prevClock.calendarMode)
          : prevClock.currentDate;
        const nextEvents = appendCampaignEvent(prevClock.events, {
          id: createStableId('evt'),
          date: { ...prevClock.currentDate },
          calendarMode: prevClock.calendarMode,
          category: 'clock',
          source: 'manual',
          title: `Monthly Turn Resolved (${payload.domainResults.length} domains${
            payload.cityResults.length > 0 ? `, ${payload.cityResults.length} cities` : ''
          })`,
          details: summaryParts.join(' · '),
        });

        // 2. Recompute post-turn checkpoint directly from the committed post-turn world
        // so family counts AND fiscal revenues/net income match a manual snapshot identically.
        let nextSnapshots = prevClock.snapshots;
        if (payload.advanceMonthOnApply && prevClock.autoSnapshotOnMonthAdvance) {
          const postDomainDemo = computeDomainDemographics(
            nextDomains,
            world.domainTerritories,
            nextSettlements,
            nextLayers,
            hexGridConfig,
            calibration,
            world.demographicRules,
            world.mines,
            world.miningRules,
          );
          const postDomainEcon = computeDomainEconomies({
            domains: nextDomains,
            territories: world.domainTerritories,
            settlements: nextSettlements,
            features: world.features,
            hexLayers: nextLayers,
            baseConfig: hexGridConfig,
            calibration,
            demographicRules: world.demographicRules,
            mines: world.mines,
            miningRules: world.miningRules,
            rulers: world.rulers,
            politicsRules: world.politicsRules,
          });
          const postRegional = computeRegionalDemographicsSummary(
            nextDomains,
            world.domainTerritories,
            nextSettlements,
            nextLayers,
            hexGridConfig,
            calibration,
            world.demographicRules,
            world.mines,
            world.miningRules,
          );
          const postHexStats = countEditedHexesAcrossLayers(nextLayers);
          const postTurnSnapshot = captureWorldSnapshot({
            id: createStableId('snp'),
            date: nextDate,
            calendarMode: prevClock.calendarMode,
            label: 'Monthly Turn Checkpoint',
            domains: nextDomains,
            rulers: world.rulers,
            settlements: nextSettlements,
            mines: world.mines,
            domainDemographics: postDomainDemo,
            domainEconomies: postDomainEcon,
            regionalTotals: {
              ruralFamilies: postRegional.ruralFamilies,
              urbanFamilies: postRegional.urbanFamilies,
              minerFamilies: postRegional.minerFamilies,
              totalFamilies: postRegional.totalFamilies,
            },
            hexStats: postHexStats,
          });
          nextSnapshots = appendCampaignSnapshot(prevClock.snapshots, postTurnSnapshot);
        }

        const nextClock: CampaignClockState = {
          ...prevClock,
          currentDate: nextDate,
          events: nextEvents,
          snapshots: nextSnapshots,
        };

        return {
          nextWorld: {
            ...world,
            hexLayers: nextLayers,
            domains: nextDomains,
            settlements: nextSettlements,
            campaignClock: nextClock,
          },
          totalAppliedRuralDelta,
          totalUnallocated,
        };
      };

      const prepared = computePostTurnWorld(curWorld);
      if (!prepared) return;

      setWorldHistory((prev) => {
        const computed =
          prev.present === curWorld ? prepared : computePostTurnWorld(prev.present);
        if (!computed) return prev;
        return pushHistoryState(prev, computed.nextWorld);
      });

      setStatusToast(
        `Applied Monthly Turn (${payload.domainResults.length} domains, ${
          prepared.totalAppliedRuralDelta >= 0 ? '+' : ''
        }${prepared.totalAppliedRuralDelta} rural fam${
          prepared.totalUnallocated > 0 ? ` · ${prepared.totalUnallocated} unallocated` : ''
        }${payload.advanceMonthOnApply ? '; advanced +1 month' : ''}).`,
      );
    },
    [hexGridConfig, calibration],
  );

  const handleUseCurrentMapAsReference = useCallback(() => {
    setSavedMapReference({
      fileName: mapImage.source === 'sample' ? null : mapImage.name,
      width: mapImage.width,
      height: mapImage.height,
    });
    setMapMismatchDismissed(false);
  }, [mapImage.source, mapImage.name, mapImage.width, mapImage.height]);

  const handleChangeDemographicRules = useCallback((nextRules: DemographicRulesConfig) => {
    setWorldHistory((prev) =>
      pushHistoryState(prev, {
        ...prev.present,
        demographicRules: {
          ...nextRules,
          growthLimitsPer6Mi: { ...nextRules.growthLimitsPer6Mi },
        },
      }),
    );
  }, []);

  const handleChangeMiningRules = useCallback((nextRules: MiningRulesConfig) => {
    setWorldHistory((prev) =>
      pushHistoryState(prev, {
        ...prev.present,
        miningRules: { ...nextRules },
      }),
    );
  }, []);

  const handleChangePoliticsRules = useCallback((nextRules: PoliticsRulesConfig) => {
    setWorldHistory((prev) =>
      pushHistoryState(prev, {
        ...prev.present,
        politicsRules: { ...nextRules },
      }),
    );
  }, []);

  const handleCreateRuler = useCallback(
    (name: string) => {
      const newId = createStableId('rlr');
      setWorldHistory((prev) => {
        const nextRuler = createDefaultRulerRecord(newId, name, prev.present.rulers);
        return pushHistoryState(prev, {
          ...prev.present,
          rulers: [...prev.present.rulers, nextRuler],
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'politics',
            title: `New ruler added: ${name.trim()}`,
            rulerId: newId,
          }),
        });
      });
      setActiveRulerId(newId);
    },
    [withCampaignAutoEvent],
  );

  const handleUpdateRuler = useCallback(
    (id: string, patch: Partial<RulerCharacterRecord>) => {
      setWorldHistory((prev) => {
        const existing = prev.present.rulers.find((r) => r.id === id);
        if (!existing) return prev;
        const summaryBits: string[] = [];
        if (typeof patch.level === 'number' && patch.level !== existing.level) {
          summaryBits.push(`Level ${existing.level} → ${patch.level}`);
        }
        if (typeof patch.charisma === 'number' && patch.charisma !== existing.charisma) {
          summaryBits.push(`CHA ${existing.charisma} → ${patch.charisma}`);
        }
        if (patch.alignment && patch.alignment !== existing.alignment) {
          summaryBits.push(`Alignment → ${patch.alignment}`);
        }
        const changedFields = Object.keys(patch).sort().join(',');
        return pushHistoryState(prev, {
          ...prev.present,
          rulers: prev.present.rulers.map((r) => (r.id === id ? { ...r, ...patch } : r)),
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'politics',
            title: `Updated ruler ${patch.name?.trim() || existing.name}`,
            details: summaryBits.join(' · '),
            rulerId: id,
            coalesceKey: `ruler:${id}:${changedFields}`,
          }),
        });
      });
    },
    [withCampaignAutoEvent],
  );

  const handleDeleteRuler = useCallback(
    (id: string) => {
      setWorldHistory((prev) => {
        const existing = prev.present.rulers.find((r) => r.id === id);
        return pushHistoryState(prev, {
          ...prev.present,
          rulers: prev.present.rulers.filter((r) => r.id !== id),
          domains: prev.present.domains.map((d) => {
            let next = d.rulerId === id ? { ...d, rulerId: null } : d;
            if (next.senate?.leadingSenators.some((s) => s.rulerId === id)) {
              next = {
                ...next,
                senate: {
                  ...next.senate,
                  leadingSenators: next.senate.leadingSenators.map((s) =>
                    s.rulerId === id ? { ...s, rulerId: null } : s,
                  ),
                },
              };
            }
            return next;
          }),
          campaignClock: existing
            ? withCampaignAutoEvent(prev.present.campaignClock, {
                category: 'politics',
                title: `Ruler removed: ${existing.name}`,
              })
            : prev.present.campaignClock,
        });
      });
      setActiveRulerId((curr) => (curr === id ? null : curr));
    },
    [withCampaignAutoEvent],
  );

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

  const handleSelectLocalMapByUrl = useCallback(
    async (url: string) => {
      if (!url) return;
      const match = localMaps.find((entry) => entry.url === url);
      if (!match) return;

      setIsLoading(true);
      setErrorMessage(null);
      try {
        const loaded = await loadImageFromUrl(match.url, match.name, 'local-reference');
        setSelectedLocalUrl(match.url);
        replaceMapImage(loaded);
        setSavedMapReference({
          fileName: loaded.name,
          width: loaded.width,
          height: loaded.height,
        });
        setMapMismatchDismissed(false);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load selected map.');
      } finally {
        setIsLoading(false);
      }
    },
    [localMaps, replaceMapImage],
  );

  const handleSelectLocalMap = (event: React.ChangeEvent<HTMLSelectElement>) => {
    void handleSelectLocalMapByUrl(event.target.value);
  };

  const handleSwitchResolution = useCallback((nextRes: HexResolutionMiles) => {
    setActiveResolution(nextRes);
    setSelectedHexKeys(new Set());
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

  const handleRecognizeSettlements = useCallback(async () => {
    setIsRecognizingSettlements(true);
    setErrorMessage(null);
    await new Promise((resolve) => window.setTimeout(resolve, 16));
    try {
      const result = detectSettlementsFromMapImage(mapImage.element, {
        width: mapImage.width,
        height: mapImage.height,
      });

      if (result.candidates.length === 0) {
        setStatusToast(
          'No crimson settlement labels detected on this map. Place settlements manually or open the Arrat map.',
        );
        return;
      }

      const merged = mergeRecognizedSettlements(settlements, result.candidates);
      if (merged.addedCount > 0) {
        setWorldHistory((prev) =>
          pushHistoryState(prev, {
            ...prev.present,
            settlements: mergeRecognizedSettlements(
              prev.present.settlements,
              result.candidates,
            ).merged,
          }),
        );
      }

      setShowSettlements(true);
      setStatusToast(
        merged.addedCount > 0
          ? `Recognized ${merged.addedCount} settlement${merged.addedCount === 1 ? '' : 's'} from map (${Math.round(result.elapsedMs)} ms${merged.skippedCount > 0 ? ` · ${merged.skippedCount} already present` : ''}). Drag any marker to adjust its hex.`
          : `All ${result.candidates.length} recognized map settlements are already present.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Settlement label recognition failed.',
      );
    } finally {
      setIsRecognizingSettlements(false);
    }
  }, [mapImage, settlements]);

  const handleCursorChange = useCallback(
    (point: Point | null, hex: AxialCoord | null) => {
      const rx = point ? Math.round(point.x) : null;
      const ry = point ? Math.round(point.y) : null;
      const res = activeResolutionRef.current;
      const hexStr = hex
        ? `Hex (${res} mi): ${formatHexCoord(hex)}`
        : `Hex (${res} mi): —`;
      const prev = lastCursorHudRef.current;
      if (rx !== prev.rx || ry !== prev.ry) {
        prev.rx = rx;
        prev.ry = ry;
        if (cursorCoordsElRef.current) {
          cursorCoordsElRef.current.textContent =
            rx !== null && ry !== null ? `Image px: ${rx}, ${ry}` : 'Image px: —';
        }
      }
      if (hexStr !== prev.hexStr) {
        prev.hexStr = hexStr;
        if (cursorHexElRef.current) {
          cursorHexElRef.current.textContent = hexStr;
        }
      }
    },
    [],
  );

  // Keep the HUD resolution label synced when activeResolution changes while cursor is idle
  useEffect(() => {
    lastCursorHudRef.current.hexStr = null;
    if (cursorHexElRef.current) {
      cursorHexElRef.current.textContent = `Hex (${activeResolution} mi): —`;
    }
  }, [activeResolution]);

  const handleToggleInspectorShortcut = useCallback(() => {
    setActiveDrawer((curr) => (curr === 'inspector' ? 'none' : 'inspector'));
  }, []);

  const handleToggleDomainsShortcut = useCallback(() => {
    setActiveDrawer((curr) => (curr === 'domains' ? 'none' : 'domains'));
  }, []);

  const handleHexClick = useCallback((coord: AxialCoord, additive: boolean) => {
    const key = hexKey(coord);
    setSelectedEntity(null);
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

  const handleEntityClick = useCallback(
    (entity: WorldEntityRef) => {
      const match =
        entity.kind === 'settlement'
          ? settlements.find((s) => s.id === entity.id)
          : entity.kind === 'mine'
            ? mines.find((m) => m.id === entity.id)
            : features.find((f) => f.id === entity.id);
      if (!match) return;
      const coord = getEntityHexCoord(match, hexGridConfig, activeResolution, calibration);
      setSelectedEntity(entity);
      setSelectedHexKeys(new Set([hexKey(coord)]));
      setActiveDrawer('inspector');
    },
    [settlements, mines, features, hexGridConfig, activeResolution, calibration],
  );

  const handleFocusEntity = useCallback(
    (entity: WorldEntityRef) => {
      const match =
        entity.kind === 'settlement'
          ? settlements.find((s) => s.id === entity.id)
          : entity.kind === 'mine'
            ? mines.find((m) => m.id === entity.id)
            : features.find((f) => f.id === entity.id);
      if (!match) return;
      viewportRef.current?.focusImagePoint({ x: match.x, y: match.y }, 0.72);
    },
    [settlements, mines, features],
  );

  const handleSelectEntityFromDirectory = useCallback(
    (entity: WorldEntityRef) => {
      handleEntityClick(entity);
      handleFocusEntity(entity);
    },
    [handleEntityClick, handleFocusEntity],
  );

  const handleEntityMove = useCallback(
    (entity: WorldEntityRef, nextImagePoint: Point) => {
      const nextX = Math.round(nextImagePoint.x * 10) / 10;
      const nextY = Math.round(nextImagePoint.y * 10) / 10;
      const nextCoord = getEntityHexCoord(
        { x: nextX, y: nextY },
        hexGridConfig,
        activeResolution,
        calibration,
      );

      const currentEntity =
        entity.kind === 'settlement'
          ? settlements.find((s) => s.id === entity.id)
          : entity.kind === 'mine'
            ? mines.find((m) => m.id === entity.id)
            : features.find((f) => f.id === entity.id);
      if (!currentEntity) return;

      const movedName = currentEntity.name;
      const prevCoordKey = hexKey(
        getEntityHexCoord(currentEntity, hexGridConfig, activeResolution, calibration),
      );

      setWorldHistory((prev) => {
        if (entity.kind === 'settlement') {
          return pushHistoryState(prev, {
            ...prev.present,
            settlements: prev.present.settlements.map((s) =>
              s.id === entity.id ? { ...s, x: nextX, y: nextY } : s,
            ),
          });
        }
        if (entity.kind === 'mine') {
          return pushHistoryState(prev, {
            ...prev.present,
            mines: prev.present.mines.map((m) =>
              m.id === entity.id ? { ...m, x: nextX, y: nextY } : m,
            ),
          });
        }
        return pushHistoryState(prev, {
          ...prev.present,
          features: prev.present.features.map((f) =>
            f.id === entity.id ? { ...f, x: nextX, y: nextY } : f,
          ),
        });
      });

      const nextCoordKey = hexKey(nextCoord);
      setSelectedEntity(entity);
      setSelectedHexKeys(new Set([nextCoordKey]));
      setActiveDrawer('inspector');
      if (movedName && prevCoordKey !== nextCoordKey) {
        setStatusToast(
          `Moved "${movedName}" to ${activeResolution}-mi Hex ${formatHexCoord(nextCoord)}.`,
        );
      }
    },
    [settlements, mines, features, hexGridConfig, activeResolution, calibration],
  );

  const handlePaintHexes = useCallback(
    (coords: AxialCoord[], action: 'add' | 'remove') => {
      if (coords.length === 0) return;
      setSelectedEntity(null);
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
    setSelectedEntity(null);
  }, []);

  /**
   * Edits selected hexes on the active resolution layer.
   */
  const handleUpdateSelectedHexes = useCallback(
    (updater: (current: HexRecord) => HexRecord) => {
      if (selectedCoords.length === 0) return;
      const singleHex = selectedCoords.length === 1 ? hexKey(selectedCoords[0]) : null;
      setWorldHistory((prev) => {
        const layers = prev.present.hexLayers;
        const activeLayer = getLayerForResolution(layers, activeResolution);
        const updatedLayer = updateHexRecords(activeLayer, selectedCoords, (storedOrDefault) => {
          const key = hexKey({ q: storedOrDefault.q, r: storedOrDefault.r });
          const hasDirect = key in activeLayer;
          const baseRecord =
            hasDirect || activeResolution === 6
              ? storedOrDefault
              : {
                  ...resolveHexAtResolution(
                    { q: storedOrDefault.q, r: storedOrDefault.r },
                    activeResolution,
                    layers,
                    hexGridConfig,
                    calibration,
                  ).record,
                  // Never clone unscaled 6-mi/3-mi parent demographics or parent LV roll into a new fine override
                  demographics: undefined,
                  landValue: undefined,
                };
          return updater(baseRecord);
        });
        return pushHistoryState(prev, {
          ...prev.present,
          hexLayers: withUpdatedLayerForResolution(layers, activeResolution, updatedLayer),
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'demographics',
            title: singleHex
              ? `Updated ${activeResolution}-mi hex (${singleHex})`
              : `Updated ${selectedCoords.length} × ${activeResolution}-mi hexes`,
            hexKey: singleHex,
            coalesceKey: singleHex
              ? `hex:${activeResolution}:${singleHex}`
              : `hexes:${activeResolution}:${selectedCoords.length}`,
          }),
        });
      });
    },
    [selectedCoords, activeResolution, hexGridConfig, calibration, withCampaignAutoEvent],
  );

  const createSettlementRecordAtPoint = useCallback(
    (point: Point, defaultName?: string): SettlementRecord => ({
      id: createStableId('stl'),
      name: defaultName?.trim() || 'New Settlement',
      x: Math.round(point.x * 10) / 10,
      y: Math.round(point.y * 10) / 10,
      settlementType: 'village',
      urbanFamilies: 150,
      marketClassOverride: null,
      isFortified: false,
      source: 'manual',
      tags: [],
      notes: '',
    }),
    [],
  );

  const handleAddSettlementOnHex = useCallback(
    (coord: AxialCoord) => {
      const activeCfg = gridConfigForResolution(hexGridConfig, activeResolution);
      const center = hexToImagePoint(coord, activeCfg, calibration);
      const targetKey = hexKey(coord);

      const existingInHex = settlements.filter(
        (s) =>
          hexKey(getEntityHexCoord(s, hexGridConfig, activeResolution, calibration)) ===
          targetKey,
      );
      const idx = existingInHex.length;
      const angle = idx * 1.4;
      const maxOffsetR = computeHexMetrics(activeResolution, calibration.pixelsPerMile).radiusPx * 0.45;
      const offsetR = idx === 0 ? 0 : Math.min(28, maxOffsetR, 16 + idx * 4);
      const pos: Point = {
        x: center.x + Math.cos(angle) * offsetR,
        y: center.y + Math.sin(angle) * offsetR,
      };
      const hexRec = getLayerForResolution(hexLayers, activeResolution)[targetKey];
      const baseName =
        idx === 0 && hexRec?.name.trim()
          ? hexRec.name.trim()
          : idx === 0
            ? 'New Settlement'
            : `Settlement ${idx + 1}`;
      const created = createSettlementRecordAtPoint(pos, baseName);

      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          settlements: [...prev.present.settlements, created],
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'settlement',
            title: `Settlement founded: ${created.name}`,
            details: `${created.urbanFamilies.toLocaleString()} urban fam at ${activeResolution}-mi hex (${targetKey})`,
            settlementId: created.id,
            hexKey: targetKey,
          }),
        }),
      );

      setShowSettlements(true);
      setSelectedEntity({ kind: 'settlement', id: created.id });
    },
    [
      settlements,
      hexLayers,
      hexGridConfig,
      activeResolution,
      calibration,
      createSettlementRecordAtPoint,
      withCampaignAutoEvent,
    ],
  );

  const handleToggleSettlementPresence = useCallback(
    (coord: AxialCoord, present: boolean) => {
      if (present) {
        handleAddSettlementOnHex(coord);
        return;
      }
      const targetKey = hexKey(coord);
      setWorldHistory((prev) => {
        const removedIds = new Set<string>();
        const removedNames: string[] = [];
        const remaining = prev.present.settlements.filter((s) => {
          const sameHex =
            hexKey(getEntityHexCoord(s, hexGridConfig, activeResolution, calibration)) ===
            targetKey;
          if (sameHex) {
            removedIds.add(s.id);
            removedNames.push(s.name);
          }
          return !sameHex;
        });
        if (removedIds.size === 0) return prev;
        return pushHistoryState(prev, {
          ...prev.present,
          settlements: remaining,
          domains: prev.present.domains.map((d) =>
            d.seatSettlementId && removedIds.has(d.seatSettlementId)
              ? { ...d, seatSettlementId: null }
              : d,
          ),
          mines: prev.present.mines.map((m) =>
            m.linkedSettlementId && removedIds.has(m.linkedSettlementId)
              ? { ...m, linkedSettlementId: null }
              : m,
          ),
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'settlement',
            title:
              removedNames.length === 1
                ? `Settlement removed: ${removedNames[0]}`
                : `Removed ${removedNames.length} settlements at ${activeResolution}-mi hex (${targetKey})`,
            details: removedNames.length > 1 ? removedNames.join(', ') : undefined,
            hexKey: targetKey,
          }),
        });
      });
      setSelectedEntity((curr) => (curr?.kind === 'settlement' ? null : curr));
    },
    [
      handleAddSettlementOnHex,
      hexGridConfig,
      activeResolution,
      calibration,
      withCampaignAutoEvent,
    ],
  );

  const handleUpdateSettlement = useCallback(
    (id: string, patch: Partial<SettlementRecord>) => {
      setWorldHistory((prev) => {
        const existing = prev.present.settlements.find((s) => s.id === id);
        if (!existing) return prev;
        const bits: string[] = [];
        if (typeof patch.urbanFamilies === 'number' && patch.urbanFamilies !== existing.urbanFamilies) {
          bits.push(
            `Urban ${existing.urbanFamilies.toLocaleString()} → ${patch.urbanFamilies.toLocaleString()} fam`,
          );
        }
        if (
          typeof patch.strongholdValueGp === 'number' &&
          patch.strongholdValueGp !== (existing.strongholdValueGp ?? 0)
        ) {
          bits.push(`Stronghold ${patch.strongholdValueGp.toLocaleString()} gp`);
        }
        const changedFields = Object.keys(patch).sort().join(',');
        return pushHistoryState(prev, {
          ...prev.present,
          settlements: prev.present.settlements.map((s) =>
            s.id === id ? { ...s, ...patch } : s,
          ),
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'settlement',
            title: `Updated settlement ${patch.name?.trim() || existing.name}`,
            details: bits.join(' · '),
            settlementId: id,
            coalesceKey: `settlement:${id}:${changedFields}`,
          }),
        });
      });
    },
    [withCampaignAutoEvent],
  );

  const handleDeleteSettlement = useCallback(
    (id: string) => {
      setWorldHistory((prev) => {
        const existing = prev.present.settlements.find((s) => s.id === id);
        return pushHistoryState(prev, {
          ...prev.present,
          settlements: prev.present.settlements.filter((s) => s.id !== id),
          domains: prev.present.domains.map((d) =>
            d.seatSettlementId === id ? { ...d, seatSettlementId: null } : d,
          ),
          mines: prev.present.mines.map((m) =>
            m.linkedSettlementId === id ? { ...m, linkedSettlementId: null } : m,
          ),
          campaignClock: existing
            ? withCampaignAutoEvent(prev.present.campaignClock, {
                category: 'settlement',
                title: `Settlement removed: ${existing.name}`,
              })
            : prev.present.campaignClock,
        });
      });
      setSelectedEntity((curr) =>
        curr?.kind === 'settlement' && curr.id === id ? null : curr,
      );
    },
    [withCampaignAutoEvent],
  );

  const createMineRecordAtPoint = useCallback(
    (point: Point, depositType: MineDepositType): MineRecord => {
      const hit = findDirectDomainAtPoint(point, domainTerritories, hexGridConfig, calibration);
      const enclosingDomain = hit ? domains.find((d) => d.id === hit.domainId) ?? null : null;
      return createDefaultMineRecord({
        id: createStableId('min'),
        x: Math.round(point.x * 10) / 10,
        y: Math.round(point.y * 10) / 10,
        depositType,
        laborRegime: enclosingDomain?.isDwarvenDomain ? 'dwarf_bta' : undefined,
        rules: miningRules,
      });
    },
    [domainTerritories, domains, hexGridConfig, calibration, miningRules],
  );

  const handleAddMineOnHex = useCallback(
    (coord: AxialCoord, depositType: MineDepositType) => {
      const activeCfg = gridConfigForResolution(hexGridConfig, activeResolution);
      const center = hexToImagePoint(coord, activeCfg, calibration);
      const created = createMineRecordAtPoint(center, depositType);
      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          mines: [...prev.present.mines, created],
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'mining',
            title: `Mine / quarry opened: ${created.name}`,
            mineId: created.id,
            hexKey: hexKey(coord),
          }),
        }),
      );
      setShowMines(true);
      setSelectedEntity({ kind: 'mine', id: created.id });
      setStatusToast(`Added ${created.name} at ${activeResolution}-mi Hex ${formatHexCoord(coord)}.`);
    },
    [hexGridConfig, activeResolution, calibration, createMineRecordAtPoint, withCampaignAutoEvent],
  );

  const handleUpdateMine = useCallback(
    (id: string, patch: Partial<MineRecord>) => {
      setWorldHistory((prev) => {
        const existing = prev.present.mines.find((m) => m.id === id);
        if (!existing) return prev;
        const bits: string[] = [];
        if (
          typeof patch.assignedFamilies === 'number' &&
          patch.assignedFamilies !== existing.assignedFamilies
        ) {
          bits.push(`Miners ${existing.assignedFamilies} → ${patch.assignedFamilies} fam`);
        }
        const changedFields = Object.keys(patch).sort().join(',');
        return pushHistoryState(prev, {
          ...prev.present,
          mines: prev.present.mines.map((m) => (m.id === id ? { ...m, ...patch } : m)),
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'mining',
            title: `Updated mine ${patch.name?.trim() || existing.name}`,
            details: bits.join(' · '),
            mineId: id,
            coalesceKey: `mine:${id}:${changedFields}`,
          }),
        });
      });
    },
    [withCampaignAutoEvent],
  );

  const handleDeleteMine = useCallback(
    (id: string) => {
      setWorldHistory((prev) => {
        const existing = prev.present.mines.find((m) => m.id === id);
        return pushHistoryState(prev, {
          ...prev.present,
          mines: prev.present.mines.filter((m) => m.id !== id),
          campaignClock: existing
            ? withCampaignAutoEvent(prev.present.campaignClock, {
                category: 'mining',
                title: `Mine / quarry closed: ${existing.name}`,
              })
            : prev.present.campaignClock,
        });
      });
      setSelectedEntity((curr) => (curr?.kind === 'mine' && curr.id === id ? null : curr));
    },
    [withCampaignAutoEvent],
  );

  const handleAddFeatureOnHex = useCallback(
    (
      coord: AxialCoord,
      category: FeatureCategory,
      subtypeId: string,
      subtypeLabel: string,
      name: string,
    ) => {
      const activeCfg = gridConfigForResolution(hexGridConfig, activeResolution);
      const center = hexToImagePoint(coord, activeCfg, calibration);
      const targetKey = hexKey(coord);

      const existingCount = features.filter(
        (f) =>
          hexKey(getEntityHexCoord(f, hexGridConfig, activeResolution, calibration)) ===
          targetKey,
      ).length;
      const angle = (existingCount + 0.5) * 1.5;
      const maxOffsetR = computeHexMetrics(activeResolution, calibration.pixelsPerMile).radiusPx * 0.45;
      const offsetR = Math.min(34, maxOffsetR, 22 + existingCount * 5);
      const created: GeoFeatureRecord = {
        id: createStableId('ftr'),
        name: name.trim() || subtypeLabel,
        category,
        subtypeId,
        subtypeLabel,
        x: Math.round((center.x + Math.cos(angle) * offsetR) * 10) / 10,
        y: Math.round((center.y + Math.sin(angle) * offsetR) * 10) / 10,
        customColor: null,
        tags: [],
        notes: '',
      };

      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          features: [...prev.present.features, created],
        }),
      );

      setShowFeatures(true);
      setSelectedEntity({ kind: 'feature', id: created.id });
    },
    [features, hexGridConfig, activeResolution, calibration],
  );

  const mapImageSize = useMemo(
    () => ({ width: mapImage.width, height: mapImage.height }),
    [mapImage.width, mapImage.height],
  );

  const handleAddGeneratedFeatures = useCallback(
    (generated: GeoFeatureRecord[], description: string) => {
      if (generated.length === 0) return;

      const dedupeAgainst = (
        items: readonly GeoFeatureRecord[],
        existing: readonly GeoFeatureRecord[],
      ): GeoFeatureRecord[] => {
        const existingIds = new Set(existing.map((f) => f.id));
        const uniqueNew: GeoFeatureRecord[] = [];
        for (let i = 0; i < items.length; i++) {
          let item = items[i];
          if (existingIds.has(item.id)) {
            item = { ...item, id: `${item.id}-${Date.now().toString(36)}-${i}` };
          }
          existingIds.add(item.id);
          uniqueNew.push(item);
        }
        return uniqueNew;
      };

      const curFeatures = worldPresentRef.current.features;
      const preparedNew = dedupeAgainst(generated, curFeatures);

      setWorldHistory((prev) => {
        const uniqueNew =
          prev.present.features === curFeatures
            ? preparedNew
            : dedupeAgainst(preparedNew, prev.present.features);
        if (uniqueNew.length === 0) return prev;

        return pushHistoryState(prev, {
          ...prev.present,
          features: [...prev.present.features, ...uniqueNew],
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'territory',
            title: `Generated ${uniqueNew.length} geographical feature${
              uniqueNew.length === 1 ? '' : 's'
            }`,
            details: description,
          }),
        });
      });

      setShowFeatures(true);
      if (preparedNew.length === 1) {
        setSelectedEntity({ kind: 'feature', id: preparedNew[0].id });
      }
      setStatusToast(description);
    },
    [withCampaignAutoEvent],
  );

  const handleUpdateFeature = useCallback(
    (id: string, patch: Partial<GeoFeatureRecord>) => {
      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          features: prev.present.features.map((f) => (f.id === id ? { ...f, ...patch } : f)),
        }),
      );
    },
    [],
  );

  const handleDeleteFeature = useCallback((id: string) => {
    setWorldHistory((prev) =>
      pushHistoryState(prev, {
        ...prev.present,
        features: prev.present.features.filter((f) => f.id !== id),
      }),
    );
    setSelectedEntity((curr) =>
      curr?.kind === 'feature' && curr.id === id ? null : curr,
    );
  }, []);

  const handleAddCustomTemplate = useCallback(
    (name: string, color: string, summary: string) => {
      const tpl: CustomFeatureTemplate = {
        id: createStableId('tpl'),
        name: name.trim(),
        color,
        summary,
      };
      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          customFeatureTemplates: [...prev.present.customFeatureTemplates, tpl],
        }),
      );
    },
    [],
  );

  const handleUpdateCustomTemplate = useCallback(
    (id: string, patch: Partial<CustomFeatureTemplate>) => {
      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          customFeatureTemplates: prev.present.customFeatureTemplates.map((t) =>
            t.id === id ? { ...t, ...patch } : t,
          ),
        }),
      );
    },
    [],
  );

  const handleDeleteCustomTemplate = useCallback((id: string) => {
    setWorldHistory((prev) => {
      const deleted = prev.present.customFeatureTemplates.find((t) => t.id === id);
      return pushHistoryState(prev, {
        ...prev.present,
        customFeatureTemplates: prev.present.customFeatureTemplates.filter(
          (t) => t.id !== id,
        ),
        features: prev.present.features.map((f) =>
          f.category === 'custom' && f.subtypeId === id
            ? {
                ...f,
                subtypeId: 'custom:ad_hoc',
                customColor: f.customColor ?? deleted?.color ?? null,
              }
            : f,
        ),
      });
    });
  }, []);

  // -------------------------------------------------------------------------
  // Stage 6: Domains & Direct Political Ownership Handlers
  // -------------------------------------------------------------------------

  const handleCreateDomain = useCallback(
    (input: {
      name: string;
      kind: DomainKind;
      classification: DomainClassification;
      color: string;
    }) => {
      const created: DomainRecord = {
        id: createStableId('dom'),
        name: input.name.trim() || 'New Domain',
        kind: input.kind,
        customKindLabel: '',
        classification: input.classification,
        color: input.color,
        seatSettlementId: null,
        fiscal: createDefaultDomainFiscalSettings(),
        tags: [],
        notes: '',
      };
      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          domains: [...prev.present.domains, created],
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'politics',
            title: `Domain created: ${created.name}`,
            domainId: created.id,
          }),
        }),
      );
      setActiveDomainId(created.id);
      setShowDomainBorders(true);
      setStatusToast(`Created domain "${created.name}".`);
    },
    [withCampaignAutoEvent],
  );

  const handleUpdateDomain = useCallback(
    (id: string, patch: Partial<DomainRecord>) => {
      const curDomains = worldPresentRef.current.domains;
      if (
        'liegeDomainId' in patch &&
        patch.liegeDomainId &&
        wouldCreateVassalCycle(curDomains, id, patch.liegeDomainId)
      ) {
        setStatusToast('Cannot assign liege: that vassalage link would create a feudal cycle.');
        return;
      }
      setWorldHistory((prev) => {
        const existing = prev.present.domains.find((d) => d.id === id);
        if (!existing) return prev;
        if (
          'liegeDomainId' in patch &&
          patch.liegeDomainId &&
          wouldCreateVassalCycle(prev.present.domains, id, patch.liegeDomainId)
        ) {
          return prev;
        }
        const isFiscalOnly = Object.keys(patch).length === 1 && 'fiscal' in patch;
        const bits: string[] = [];
        if ('liegeDomainId' in patch && patch.liegeDomainId !== (existing.liegeDomainId ?? null)) {
          const liegeName = patch.liegeDomainId
            ? prev.present.domains.find((d) => d.id === patch.liegeDomainId)?.name ??
              patch.liegeDomainId
            : 'Independent Sovereign';
          bits.push(`Allegiance → ${liegeName}`);
        }
        if ('rulerId' in patch && patch.rulerId !== (existing.rulerId ?? null)) {
          const rulerName = patch.rulerId
            ? prev.present.rulers.find((r) => r.id === patch.rulerId)?.name ?? patch.rulerId
            : 'Unassigned';
          bits.push(`Ruler → ${rulerName}`);
        }
        if (patch.domainType && patch.domainType !== existing.domainType) {
          bits.push(`Type → ${patch.domainType}`);
        }
        const changedFields = Object.keys(patch).sort().join(',');
        return pushHistoryState(prev, {
          ...prev.present,
          domains: prev.present.domains.map((d) => {
            if (d.id !== id) return d;
            const next: DomainRecord = { ...d, ...patch };
            if ('domainType' in patch && !('isDwarvenDomain' in patch)) {
              next.isDwarvenDomain = patch.domainType === 'dwarven' ? true : undefined;
            } else if ('isDwarvenDomain' in patch && !('domainType' in patch)) {
              if (patch.isDwarvenDomain) {
                next.domainType = 'dwarven';
              } else if (d.domainType === 'dwarven') {
                next.domainType = 'regular';
              }
            }
            return {
              ...next,
              tags: normalizeTags(next.tags),
            };
          }),
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: isFiscalOnly ? 'economy' : 'politics',
            title: isFiscalOnly
              ? `Updated fiscal policy for ${existing.name}`
              : `Updated domain ${patch.name?.trim() || existing.name}`,
            details: bits.join(' · '),
            domainId: id,
            coalesceKey: isFiscalOnly ? `domain-fiscal:${id}` : `domain:${id}:${changedFields}`,
          }),
        });
      });
    },
    [withCampaignAutoEvent],
  );

  const handleApplyDomainBigBrush = useCallback(
    (request: DomainBigBrushRequest) => {
      const curWorld = worldPresentRef.current;
      const curDomain = curWorld.domains.find((d) => d.id === request.domainId);
      if (!curDomain) return;

      const precomputed = applyDomainBigBrush({
        request,
        domains: curWorld.domains,
        territories: curWorld.domainTerritories,
        settlements: curWorld.settlements,
        hexLayers: curWorld.hexLayers,
        baseConfig: hexGridConfig,
        calibration,
        demographicRules: curWorld.demographicRules,
        mines: curWorld.mines,
        miningRules: curWorld.miningRules,
      });
      if (!precomputed.plan.hasAnyChanges) {
        return;
      }

      setWorldHistory((prev) => {
        const domain = prev.present.domains.find((d) => d.id === request.domainId);
        if (!domain) return prev;
        const result =
          prev.present === curWorld
            ? precomputed
            : applyDomainBigBrush({
                request,
                domains: prev.present.domains,
                territories: prev.present.domainTerritories,
                settlements: prev.present.settlements,
                hexLayers: prev.present.hexLayers,
                baseConfig: hexGridConfig,
                calibration,
                demographicRules: prev.present.demographicRules,
                mines: prev.present.mines,
                miningRules: prev.present.miningRules,
              });
        if (!result.plan.hasAnyChanges) return prev;

        const bits: string[] = [];
        if (request.applyRural) {
          const curR = Math.round(result.plan.currentRuralTotal);
          const nextR = Math.round(result.plan.plannedRuralTotal);
          bits.push(
            curR === nextR
              ? `Redistributed ${nextR.toLocaleString()} rural fam (${request.ruralMode})`
              : `Rural ${curR.toLocaleString()} → ${nextR.toLocaleString()} fam`,
          );
        }
        if (request.applyChurchPct) {
          bits.push(
            `Church ${result.plan.currentChurchSharePct.toFixed(1)}% → ${result.plan.plannedChurchSharePct.toFixed(1)}%`,
          );
        }
        if (request.applyUrban) {
          bits.push(
            result.plan.currentUrbanTotal === result.plan.plannedUrbanTotal
              ? `Redistributed ${result.plan.plannedUrbanTotal.toLocaleString()} urban fam (${request.urbanMode})`
              : `Urban ${result.plan.currentUrbanTotal.toLocaleString()} → ${result.plan.plannedUrbanTotal.toLocaleString()} fam`,
          );
        }
        if (request.applySerfdom) {
          const prevMod = result.plan.currentFreedomMorale.moraleModifier;
          const nextMod = result.plan.plannedFreedomMorale.moraleModifier;
          bits.push(
            `Serfdom (${request.serfdomScope ?? 'both'}) Freedom ${prevMod === null ? 'N/A' : `+${prevMod}`} → ${nextMod === null ? 'N/A' : `+${nextMod}`}`,
          );
        }
        if (request.applyRaceComposition) {
          bits.push(`Races (${request.raceScope ?? 'rural_and_urban'})`);
        }
        if (bits.length === 0) {
          bits.push('Updated big-brush pin locks');
        }

        return pushHistoryState(prev, {
          ...prev.present,
          hexLayers: result.hexLayers,
          settlements: result.settlements,
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'demographics',
            title: `Domain big-brush edit for ${domain.name}`,
            details: bits.join(' · '),
            domainId: domain.id,
            coalesceKey: `domain-big-brush:${domain.id}`,
          }),
        });
      });

      const parts: string[] = [];
      if (request.applyRural) parts.push(`rural ${request.targetRuralFamilies.toLocaleString()}`);
      if (request.applyChurchPct) parts.push(`church ${request.targetChurchPct}%`);
      if (request.applyUrban) parts.push(`urban ${request.targetUrbanFamilies.toLocaleString()}`);
      if (request.applySerfdom) parts.push('serfdom');
      if (request.applyRaceComposition) parts.push('races');
      setStatusToast(
        parts.length > 0
          ? `Applied domain big-brush to ${curDomain.name} (${parts.join(', ')}).`
          : `Updated big-brush pins for ${curDomain.name}.`,
      );
    },
    [hexGridConfig, calibration, withCampaignAutoEvent],
  );

  const handleRedistributeHexRuralWithinDomain = useCallback(
    (request: HexRuralRedistributionRequest) => {
      const curWorld = worldPresentRef.current;
      const curDomain = curWorld.domains.find((d) => d.id === request.domainId);
      if (!curDomain) return;

      const precomputed = applyHexRuralRedistribution({
        request,
        domains: curWorld.domains,
        territories: curWorld.domainTerritories,
        settlements: curWorld.settlements,
        hexLayers: curWorld.hexLayers,
        baseConfig: hexGridConfig,
        calibration,
        demographicRules: curWorld.demographicRules,
        mines: curWorld.mines,
        miningRules: curWorld.miningRules,
      });
      if (
        !precomputed.redistributionPlan.canRedistribute ||
        !precomputed.redistributionPlan.brushPlan?.hasAnyChanges
      ) {
        return;
      }

      setWorldHistory((prev) => {
        const domain = prev.present.domains.find((d) => d.id === request.domainId);
        if (!domain) return prev;
        const result =
          prev.present === curWorld
            ? precomputed
            : applyHexRuralRedistribution({
                request,
                domains: prev.present.domains,
                territories: prev.present.domainTerritories,
                settlements: prev.present.settlements,
                hexLayers: prev.present.hexLayers,
                baseConfig: hexGridConfig,
                calibration,
                demographicRules: prev.present.demographicRules,
                mines: prev.present.mines,
                miningRules: prev.present.miningRules,
              });
        if (
          !result.redistributionPlan.canRedistribute ||
          !result.redistributionPlan.brushPlan?.hasAnyChanges
        ) {
          return prev;
        }
        const bp = result.redistributionPlan.brushPlan;
        const hexLabel = `(${request.coord.q},${request.coord.r})`;
        return pushHistoryState(prev, {
          ...prev.present,
          hexLayers: result.hexLayers,
          settlements: result.settlements,
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'demographics',
            title: `Redistributed rural families in ${domain.name}`,
            details: `Hex ${hexLabel} ${result.redistributionPlan.currentHexRawRural.toLocaleString()} → ${result.redistributionPlan.targetHexRawRural.toLocaleString()} fam · Domain ${result.redistributionPlan.fixedDomainRuralTotal.toLocaleString()} → ${Math.round(bp.plannedRuralTotal).toLocaleString()} fam (${request.redistributionMode})`,
            domainId: domain.id,
            coalesceKey: `hex-redistribute:${domain.id}:${request.resolution}:${hexLabel}`,
          }),
        });
      });

      setStatusToast(
        `Set hex (${request.coord.q},${request.coord.r}) to ${Math.max(0, Math.round(request.targetHexRuralFamilies)).toLocaleString()} fam and redistributed remaining ${curDomain.name} rural families.`,
      );
    },
    [hexGridConfig, calibration, withCampaignAutoEvent],
  );

  const handleRedistributeSettlementUrbanWithinDomain = useCallback(
    (request: SettlementUrbanRedistributionRequest) => {
      const curWorld = worldPresentRef.current;
      const curDomain = curWorld.domains.find((d) => d.id === request.domainId);
      if (!curDomain) return;
      const stlName =
        curWorld.settlements.find((s) => s.id === request.settlementId)?.name ?? 'Settlement';

      const precomputed = applySettlementUrbanRedistribution({
        request,
        domains: curWorld.domains,
        territories: curWorld.domainTerritories,
        settlements: curWorld.settlements,
        baseConfig: hexGridConfig,
        calibration,
      });
      if (
        !precomputed.redistributionPlan.canRedistribute ||
        !precomputed.redistributionPlan.hasAnyChanges
      ) {
        return;
      }

      setWorldHistory((prev) => {
        const domain = prev.present.domains.find((d) => d.id === request.domainId);
        if (!domain) return prev;
        const result =
          prev.present === curWorld
            ? precomputed
            : applySettlementUrbanRedistribution({
                request,
                domains: prev.present.domains,
                territories: prev.present.domainTerritories,
                settlements: prev.present.settlements,
                baseConfig: hexGridConfig,
                calibration,
              });
        if (!result.redistributionPlan.canRedistribute || !result.redistributionPlan.hasAnyChanges) {
          return prev;
        }
        const rp = result.redistributionPlan;
        return pushHistoryState(prev, {
          ...prev.present,
          settlements: result.settlements,
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'demographics',
            title: `Redistributed urban families in ${domain.name}`,
            details: `${stlName} ${rp.currentSettlementUrbanFamilies.toLocaleString()} → ${rp.targetSettlementUrbanFamilies.toLocaleString()} fam · Domain urban ${rp.fixedDomainUrbanTotal.toLocaleString()} → ${rp.plannedDomainUrbanTotal.toLocaleString()} fam (${request.redistributionMode})`,
            domainId: domain.id,
            coalesceKey: `urban-redistribute:${domain.id}:${request.settlementId}`,
          }),
        });
      });

      setStatusToast(
        `Set ${stlName} to ${Math.max(0, Math.round(request.targetSettlementUrbanFamilies)).toLocaleString()} urban fam and redistributed remaining ${curDomain.name} urban families.`,
      );
    },
    [hexGridConfig, calibration, withCampaignAutoEvent],
  );

  const reconcileHalfDemographicsWithTerritories = useCallback(
    (
      layers: CampaignWorldState['hexLayers'],
      nextTerritories: readonly DomainTerritoryPiece[],
      roundingMode: DemographicRulesConfig['churchRoundingMode'],
    ): CampaignWorldState['hexLayers'] => {
      let nextLayers = layers;
      for (const res of [6, 3, 1] as const) {
        const layer = getLayerForResolution(nextLayers, res);
        let updatedLayer: Record<string, HexRecord> | null = null;
        for (const [key, rec] of Object.entries(layer)) {
          const halfOv = rec.demographics?.halfOverrides;
          if (!halfOv) continue;
          const stillSplitSameAxis = nextTerritories.some(
            (p) =>
              p.resolution === res &&
              p.q === rec.q &&
              p.r === rec.r &&
              p.part.kind === 'half' &&
              p.part.axis === halfOv.axis,
          );
          if (!stillSplitSameAxis) {
            if (!updatedLayer) updatedLayer = { ...layer };
            const mergedWhole = mergeHalfDemographicsIntoWhole(halfOv, roundingMode);
            updatedLayer[key] = {
              ...rec,
              demographics: {
                ...rec.demographics!,
                whole: mergedWhole,
                halfOverrides: null,
              },
            };
          }
        }
        if (updatedLayer) {
          nextLayers = withUpdatedLayerForResolution(nextLayers, res, updatedLayer);
        }
      }
      return nextLayers;
    },
    [],
  );

  const handleDeleteDomain = useCallback(
    (id: string) => {
      const deleted = domains.find((d) => d.id === id);
      const remaining = domains.filter((d) => d.id !== id);
      setWorldHistory((prev) => {
        const target = prev.present.domains.find((d) => d.id === id);
        const cleaned = removeDomainCascade(
          prev.present.domains,
          prev.present.domainTerritories,
          prev.present.settlements,
          id,
          prev.present.mines,
        );
        const reconciledLayers = reconcileHalfDemographicsWithTerritories(
          prev.present.hexLayers,
          cleaned.territories,
          prev.present.demographicRules.churchRoundingMode,
        );
        return pushHistoryState(prev, {
          ...prev.present,
          hexLayers: reconciledLayers,
          domains: cleaned.domains,
          domainTerritories: cleaned.territories,
          settlements: cleaned.settlements,
          mines: cleaned.mines,
          campaignClock: target
            ? withCampaignAutoEvent(prev.present.campaignClock, {
                category: 'politics',
                title: `Domain dissolved: ${target.name}`,
              })
            : prev.present.campaignClock,
        });
      });
      if (activeDomainId === id) {
        setActiveDomainId(remaining[0]?.id ?? null);
        if (interactionMode === 'paint-domain' || interactionMode === 'erase-domain') {
          setInteractionMode('select');
        }
      }
      if (deleted) {
        setStatusToast(`Deleted domain "${deleted.name}" and unassigned its territory.`);
      }
    },
    [
      domains,
      activeDomainId,
      interactionMode,
      reconcileHalfDemographicsWithTerritories,
      withCampaignAutoEvent,
    ],
  );

  const handleAssignDomainTargets = useCallback(
    (
      domainId: string,
      targets: TerritoryTarget[],
      options?: { splitOwnFull?: boolean },
    ) => {
      if (!domainId || targets.length === 0) return;

      const eligibleTargets: TerritoryTarget[] = [];
      const coordsToAutoEnable: Record<HexResolutionMiles, AxialCoord[]> = {
        6: [],
        3: [],
        1: [],
      };
      let skippedCount = 0;

      for (const target of targets) {
        const resolved = resolveHexAtResolution(
          target.coord,
          target.resolution,
          hexLayers,
          hexGridConfig,
          calibration,
        );
        if (isHexDomainsEnabled(resolved.record)) {
          eligibleTargets.push(target);
        } else if (autoEnableUncivilizedDomains) {
          eligibleTargets.push(target);
          coordsToAutoEnable[target.resolution].push(target.coord);
        } else {
          skippedCount += 1;
        }
      }

      if (eligibleTargets.length === 0) {
        if (skippedCount > 0) {
          setStatusToast(
            `Skipped ${skippedCount} non-civilized hex${skippedCount === 1 ? '' : 'es'} (domains disabled). Mark hexes Civilized or enable "Auto-enable domains on non-civilized hexes" in Domains.`,
          );
        }
        return;
      }

      setWorldHistory((prev) => {
        let nextLayers = prev.present.hexLayers;
        for (const res of [6, 3, 1] as const) {
          const toEnable = coordsToAutoEnable[res];
          if (toEnable.length === 0) continue;
          const activeLayer = getLayerForResolution(nextLayers, res);
          const updatedLayer = updateHexRecords(activeLayer, toEnable, (storedOrDefault) => {
            const key = hexKey({ q: storedOrDefault.q, r: storedOrDefault.r });
            const hasDirect = key in activeLayer;
            const baseRecord =
              hasDirect || res === 6
                ? storedOrDefault
                : {
                    ...resolveHexAtResolution(
                      { q: storedOrDefault.q, r: storedOrDefault.r },
                      res,
                      nextLayers,
                      hexGridConfig,
                      calibration,
                    ).record,
                    demographics: undefined,
                    landValue: undefined,
                  };
            return {
              ...baseRecord,
              domainsEnabledOverride: true,
            };
          });
          nextLayers = withUpdatedLayerForResolution(nextLayers, res, updatedLayer);
        }

        const nextTerritories = assignTerritoryPieces(
          prev.present.domainTerritories,
          domainId,
          eligibleTargets,
          options,
        );

        nextLayers = reconcileHalfDemographicsWithTerritories(
          nextLayers,
          nextTerritories,
          prev.present.demographicRules.churchRoundingMode,
        );

        const territoriesUnchanged =
          nextTerritories.length === prev.present.domainTerritories.length &&
          nextTerritories.every(
            (p, idx) =>
              p.id === prev.present.domainTerritories[idx].id &&
              p.domainId === prev.present.domainTerritories[idx].domainId,
          );
        if (territoriesUnchanged && nextLayers === prev.present.hexLayers) {
          return prev;
        }

        const targetDomain = prev.present.domains.find((d) => d.id === domainId);
        return commitGestureHistoryState(
          prev,
          {
            ...prev.present,
            hexLayers: nextLayers,
            domainTerritories: nextTerritories,
            campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
              category: 'territory',
              title: `Territory updated for ${targetDomain?.name ?? 'domain'}`,
              details: `Assigned ${eligibleTargets.length} piece${eligibleTargets.length === 1 ? '' : 's'}`,
              domainId,
              coalesceKey: `territory-assign:${domainId}`,
            }),
          },
          domainBrushBaselineRef.current,
        );
      });

      setShowDomainBorders(true);
      if (skippedCount > 0) {
        setStatusToast(
          `Assigned ${eligibleTargets.length} piece${eligibleTargets.length === 1 ? '' : 's'} (skipped ${skippedCount} non-civilized hex${skippedCount === 1 ? '' : 'es'}).`,
        );
      }
    },
    [
      hexLayers,
      hexGridConfig,
      calibration,
      autoEnableUncivilizedDomains,
      reconcileHalfDemographicsWithTerritories,
      withCampaignAutoEvent,
    ],
  );

  const handleUnassignDomainTargets = useCallback(
    (targets: TerritoryTarget[], filterDomainId?: string) => {
      if (targets.length === 0) return;
      setWorldHistory((prev) => {
        const nextTerritories = unassignTerritoryPieces(
          prev.present.domainTerritories,
          targets,
          filterDomainId,
        );
        const nextLayers = reconcileHalfDemographicsWithTerritories(
          prev.present.hexLayers,
          nextTerritories,
          prev.present.demographicRules.churchRoundingMode,
        );
        const unchanged =
          nextTerritories.length === prev.present.domainTerritories.length &&
          nextTerritories.every(
            (p, idx) =>
              p.id === prev.present.domainTerritories[idx].id &&
              p.domainId === prev.present.domainTerritories[idx].domainId,
          );
        if (unchanged && nextLayers === prev.present.hexLayers) return prev;
        const removedCount = Math.max(
          1,
          Math.abs(prev.present.domainTerritories.length - nextTerritories.length),
        );
        const targetDomain = filterDomainId
          ? prev.present.domains.find((d) => d.id === filterDomainId)
          : null;
        return commitGestureHistoryState(
          prev,
          {
            ...prev.present,
            hexLayers: nextLayers,
            domainTerritories: nextTerritories,
            campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
              category: 'territory',
              title: targetDomain
                ? `Territory unassigned from ${targetDomain.name}`
                : 'Territory unassigned',
              details: `Removed ${removedCount} piece${removedCount === 1 ? '' : 's'}`,
              ...(filterDomainId ? { domainId: filterDomainId } : {}),
              coalesceKey: `territory-unassign:${filterDomainId ?? 'all'}`,
            }),
          },
          domainBrushBaselineRef.current,
        );
      });
    },
    [reconcileHalfDemographicsWithTerritories, withCampaignAutoEvent],
  );

  const handleDomainBrushStrokeStart = useCallback(() => {
    domainBrushBaselineRef.current = worldPresentRef.current;
  }, []);

  const handleDomainBrushStrokeEnd = useCallback(() => {
    domainBrushBaselineRef.current = null;
  }, []);

  const handlePaintDomainTargets = useCallback(
    (targets: TerritoryTarget[], action: 'assign' | 'unassign') => {
      if (action === 'assign') {
        if (!activeDomainId) {
          setStatusToast('Create or select a domain before painting territory.');
          return;
        }
        handleAssignDomainTargets(activeDomainId, targets);
      } else {
        handleUnassignDomainTargets(targets);
      }
    },
    [activeDomainId, handleAssignDomainTargets, handleUnassignDomainTargets],
  );

  const handleFocusDomain = useCallback(
    (id: string) => {
      const summary = domainSummaries.get(id);
      if (!summary?.focusPoint) return;
      viewportRef.current?.focusImagePoint(summary.focusPoint, 0.55);
    },
    [domainSummaries],
  );

  const handleSelectDomainHexes = useCallback(
    (id: string) => {
      const keys = new Set<string>();
      for (const piece of domainTerritories) {
        if (piece.domainId === id && piece.resolution === activeResolution) {
          keys.add(hexKey({ q: piece.q, r: piece.r }));
        }
      }
      setSelectedEntity(null);
      setSelectedHexKeys(keys);
      if (keys.size > 0) {
        setActiveDrawer('inspector');
      }
    },
    [domainTerritories, activeResolution],
  );

  const handleAssignSelectedHexesToDomain = useCallback(
    (id: string) => {
      if (selectedCoords.length === 0) return;
      handleAssignDomainTargets(
        id,
        selectedCoords.map((coord) => ({
          resolution: activeResolution,
          coord,
          part: { kind: 'full' },
        })),
      );
    },
    [selectedCoords, activeResolution, handleAssignDomainTargets],
  );

  const handleOpenDomainsDrawer = useCallback((focusDomainId?: string) => {
    if (focusDomainId) {
      setActiveDomainId(focusDomainId);
    }
    setActiveDrawer('domains');
  }, []);

  const handleUndo = useCallback(() => {
    domainBrushBaselineRef.current = null;
    setWorldHistory((prev) => undoHistoryState(prev));
  }, []);

  const handleRedo = useCallback(() => {
    domainBrushBaselineRef.current = null;
    setWorldHistory((prev) => redoHistoryState(prev));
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
        return;
      }

      if (interactionMode === 'place-settlement') {
        const created = createSettlementRecordAtPoint(imagePoint, 'New Settlement');
        const coord = getEntityHexCoord(created, hexGridConfig, activeResolution, calibration);
        setWorldHistory((prev) =>
          pushHistoryState(prev, {
            ...prev.present,
            settlements: [...prev.present.settlements, created],
          }),
        );
        setShowSettlements(true);
        setSelectedEntity({ kind: 'settlement', id: created.id });
        setSelectedHexKeys(new Set([hexKey(coord)]));
        setActiveDrawer('inspector');
        setInteractionMode('select');
        setStatusToast(
          `Placed settlement at ${activeResolution}-mi Hex ${formatHexCoord(coord)}.`,
        );
        return;
      }

      if (interactionMode === 'place-feature') {
        const created: GeoFeatureRecord = {
          id: createStableId('ftr'),
          name: 'Ruin',
          category: 'valuable',
          subtypeId: 'valuable:ruin',
          subtypeLabel: 'Ruin',
          x: Math.round(imagePoint.x * 10) / 10,
          y: Math.round(imagePoint.y * 10) / 10,
          customColor: null,
          tags: [],
          notes: '',
        };
        const coord = getEntityHexCoord(created, hexGridConfig, activeResolution, calibration);
        setWorldHistory((prev) =>
          pushHistoryState(prev, {
            ...prev.present,
            features: [...prev.present.features, created],
          }),
        );
        setShowFeatures(true);
        setSelectedEntity({ kind: 'feature', id: created.id });
        setSelectedHexKeys(new Set([hexKey(coord)]));
        setActiveDrawer('inspector');
        setInteractionMode('select');
        setStatusToast(
          `Placed geographical feature at ${activeResolution}-mi Hex ${formatHexCoord(coord)}.`,
        );
        return;
      }

      if (interactionMode === 'place-mine') {
        const created = createMineRecordAtPoint(imagePoint, 'iron');
        const coord = getEntityHexCoord(created, hexGridConfig, activeResolution, calibration);
        setWorldHistory((prev) =>
          pushHistoryState(prev, {
            ...prev.present,
            mines: [...prev.present.mines, created],
          }),
        );
        setShowMines(true);
        setSelectedEntity({ kind: 'mine', id: created.id });
        setSelectedHexKeys(new Set([hexKey(coord)]));
        setActiveDrawer('inspector');
        setInteractionMode('select');
        setStatusToast(
          `Placed ${created.name} at ${activeResolution}-mi Hex ${formatHexCoord(coord)}.`,
        );
      }
    },
    [
      interactionMode,
      createSettlementRecordAtPoint,
      createMineRecordAtPoint,
      hexGridConfig,
      activeResolution,
      calibration,
    ],
  );

  const handleEscapeShortcut = useCallback(() => {
    if (interactionMode !== 'select') {
      setInteractionMode('select');
      setCalibrationPoints({ pointA: null, pointB: null });
    } else if (selectedHexKeys.size > 0 || selectedEntity !== null) {
      setSelectedHexKeys(new Set());
      setSelectedEntity(null);
    }
  }, [interactionMode, selectedHexKeys.size, selectedEntity]);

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

          <div
            className="control-group mode-toggle-group"
            role="group"
            aria-label="Workspace mode (Generative vs Campaign)"
          >
            <button
              id="mode-generative-btn"
              type="button"
              className={`btn btn-group-item${campaignClock.workspaceMode === 'generative' ? ' btn-toggled' : ''}`}
              aria-pressed={campaignClock.workspaceMode === 'generative'}
              title="Generative Mode: GM worldbuilding & baseline setup (edits do not log to chronicle)"
              onClick={() => handleSwitchWorkspaceMode('generative')}
            >
              Gen
            </button>
            <button
              id="mode-campaign-btn"
              type="button"
              className={`btn btn-group-item${campaignClock.workspaceMode === 'campaign' ? ' btn-campaign-active' : ''}`}
              aria-pressed={campaignClock.workspaceMode === 'campaign'}
              title="Campaign Mode: In-game play with dd-mm-yyyy clock, dated chronicle & evolution deltas"
              onClick={() => handleSwitchWorkspaceMode('campaign')}
            >
              Campaign
            </button>
          </div>

          {campaignClock.workspaceMode === 'campaign' ? (
            <div className="topbar-clock-group" role="group" aria-label="Campaign clock (dd-mm-yyyy)">
              <button
                id="open-clock-panel-btn"
                type="button"
                className="topbar-clock-date-btn"
                aria-expanded={activeDrawer === 'clock'}
                aria-controls="campaign-clock-panel"
                title="Open Campaign Timeline, Clock & World Evolution"
                onClick={() =>
                  setActiveDrawer((curr) => (curr === 'clock' ? 'none' : 'clock'))
                }
              >
                {formatCampaignDate(campaignClock.currentDate)}
              </button>
              <button
                id="topbar-clock-plus-day-btn"
                type="button"
                className="topbar-clock-step-btn"
                title="Advance campaign date by 1 day"
                onClick={() => handleAdvanceDays(1)}
              >
                +1d
              </button>
              <button
                id="topbar-clock-plus-month-btn"
                type="button"
                className="topbar-clock-step-btn"
                title="Advance campaign date by 1 month"
                onClick={() => handleAdvanceMonths(1)}
              >
                +1m
              </button>
              <button
                id="topbar-monthly-turn-btn"
                type="button"
                className="topbar-clock-step-btn"
                title="Run Stage 11 Monthly Morale & Population Growth Turn"
                onClick={() =>
                  setActiveDrawer((curr) => (curr === 'monthly_turn' ? 'none' : 'monthly_turn'))
                }
              >
                Turn
              </button>
            </div>
          ) : (
            <button
              id="open-clock-panel-btn"
              type="button"
              className={`btn${activeDrawer === 'clock' ? ' btn-toggled' : ''}`}
              aria-expanded={activeDrawer === 'clock'}
              aria-controls="campaign-clock-panel"
              title="Configure campaign start date (dd-mm-yyyy), baseline snapshot & chronicle"
              onClick={() =>
                setActiveDrawer((curr) => (curr === 'clock' ? 'none' : 'clock'))
              }
            >
              Clock ({formatCampaignDate(campaignClock.currentDate)})
            </button>
          )}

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
            <option value="political">Overlay: Political (Domains)</option>
            <option value="political_realms">Overlay: Political (Realms)</option>
            <option value="political_rulers">Overlay: Political (Rulers)</option>
            <option value="political_domain_types">Overlay: Domain Types</option>
            <option value="civilization">Overlay: Civilized</option>
            <option value="pop_density">Overlay: Pop Density</option>
            <option value="freedom">Overlay: Freedom / Serfdom</option>
            <option value="church_share">Overlay: Church Share</option>
            <option value="land_value">Overlay: Land Value</option>
            <option value="rural_revenue">Overlay: Rural Revenue</option>
            <option value="mines">Overlay: Mines &amp; Quarries</option>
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
            id="open-domains-panel-btn"
            type="button"
            className={`btn${activeDrawer === 'domains' ? ' btn-toggled' : ''}`}
            aria-expanded={activeDrawer === 'domains'}
            aria-controls="domains-panel"
            title="Open Domains, Vassalage & Direct Political Ownership (D)"
            onClick={() =>
              setActiveDrawer((curr) => (curr === 'domains' ? 'none' : 'domains'))
            }
          >
            Domains{domains.length > 0 ? ` (${domains.length})` : ''}
          </button>

          <button
            id="open-rulers-panel-btn"
            type="button"
            className={`btn${activeDrawer === 'rulers' ? ' btn-toggled' : ''}`}
            aria-expanded={activeDrawer === 'rulers'}
            aria-controls="rulers-panel"
            title="Open Ruler Characters, Levels, Proficiencies & Feudal Rules"
            onClick={() =>
              setActiveDrawer((curr) => (curr === 'rulers' ? 'none' : 'rulers'))
            }
          >
            Rulers{rulers.length > 0 ? ` (${rulers.length})` : ''}
          </button>

          <button
            id="open-settlements-panel-btn"
            type="button"
            className={`btn${activeDrawer === 'settlements' ? ' btn-toggled' : ''}`}
            aria-expanded={activeDrawer === 'settlements'}
            aria-controls="settlements-panel"
            title="Open Settlements, Stronghold Values & RR p. 338 Benchmarks"
            onClick={() =>
              setActiveDrawer((curr) => (curr === 'settlements' ? 'none' : 'settlements'))
            }
          >
            Settlements{settlements.length > 0 ? ` (${settlements.length})` : ''}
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

          <div className="control-group" role="group" aria-label="Campaign persistence">
            <button
              id="topbar-save-json-btn"
              type="button"
              className="btn btn-group-item"
              title="Export campaign to portable .c1028.json file"
              onClick={handleSaveCampaignFile}
            >
              Save
            </button>
            <button
              id="topbar-load-json-btn"
              type="button"
              className="btn btn-group-item"
              title="Import a saved .c1028.json campaign file"
              onClick={() => campaignFileInputRef.current?.click()}
            >
              Load
            </button>
          </div>

          <button
            id="open-map-setup-btn"
            type="button"
            className={`btn${activeDrawer === 'setup' ? ' btn-toggled' : ' btn-primary'}`}
            aria-expanded={activeDrawer === 'setup'}
            aria-controls="map-setup-panel"
            title="Upload map(s), generate/detect hex grid, and configure campaign toggles"
            onClick={() =>
              setActiveDrawer((curr) => (curr === 'setup' ? 'none' : 'setup'))
            }
            disabled={isLoading}
          >
            {isLoading ? 'Loading…' : 'Map Setup'}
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
          settlements={settlements}
          features={features}
          mines={mines}
          customFeatureTemplates={customFeatureTemplates}
          domainGeometries={displayDomainGeometries}
          showDomainBorders={showDomainBorders}
          activeDomainId={displayActiveDomainId}
          activeDomainColor={activeDomain?.color ?? '#c9a66b'}
          domainBrushShape={domainBrushShape}
          showSettlements={showSettlements}
          showFeatures={showFeatures}
          showMines={showMines}
          selectedEntity={selectedEntity}
          selectedHexKeys={selectedHexKeys}
          coarseHexesWithOverrides={coarseHexesWithOverrides}
          hexesWithMines={hexesWithMines}
          sampleOverlayDemographics={sampleOverlayDemographics}
          sampleOverlayEconomy={sampleOverlayEconomy}
          interactionMode={interactionMode}
          calibrationPoints={calibrationPoints}
          onScaleChange={setScale}
          onCursorChange={handleCursorChange}
          onHexClick={handleHexClick}
          onEntityClick={handleEntityClick}
          onEntityMove={handleEntityMove}
          onPaintHexes={handlePaintHexes}
          onPaintDomainTargets={handlePaintDomainTargets}
          onDomainBrushStrokeStart={handleDomainBrushStrokeStart}
          onDomainBrushStrokeEnd={handleDomainBrushStrokeEnd}
          onClearSelection={handleClearSelection}
          onMapClick={handleMapClick}
          onToggleGridShortcut={handleToggleGrid}
          onModeShortcut={setInteractionMode}
          onToggleInspectorShortcut={handleToggleInspectorShortcut}
          onToggleDomainsShortcut={handleToggleDomainsShortcut}
          onUndoShortcut={handleUndo}
          onRedoShortcut={handleRedo}
          onEscapeShortcut={handleEscapeShortcut}
        />

        {(overlayMode === 'pop_density' ||
          overlayMode === 'freedom' ||
          overlayMode === 'church_share' ||
          overlayMode === 'land_value' ||
          overlayMode === 'rural_revenue' ||
          overlayMode === 'mines' ||
          overlayMode === 'political_domain_types') && (
          <div id="demographic-overlay-legend" className="overlay-legend-pill" aria-hidden="true">
            {overlayMode === 'political_domain_types' && (
              <>
                <strong>Domain Types (RR):</strong>
                {DOMAIN_TYPE_CATALOG.map((dt) => (
                  <span key={dt.id} className="legend-item">
                    <span className="legend-swatch" style={{ background: dt.mapColor }} />
                    {dt.shortLabel}
                  </span>
                ))}
              </>
            )}
            {overlayMode === 'pop_density' && (
              <>
                <strong>Pop Density:</strong>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(142, 188, 112, 0.7)' }} />
                  Low
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(224, 176, 74, 0.8)' }} />
                  50%
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(212, 98, 50, 0.85)' }} />
                  100% Cap
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(208, 66, 58, 0.9)' }} />
                  Over Cap
                </span>
              </>
            )}
            {overlayMode === 'freedom' && (
              <>
                <strong>Freedom Morale:</strong>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(176, 78, 70, 0.85)' }} />
                  +0 (&lt; 1/3)
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(218, 178, 74, 0.85)' }} />
                  +1 (1/3–2/3)
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(74, 168, 114, 0.85)' }} />
                  +2 (≥ 2/3)
                </span>
              </>
            )}
            {overlayMode === 'church_share' && (
              <>
                <strong>Church Land Share:</strong>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(148, 102, 206, 0.35)' }} />
                  Low
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(148, 102, 206, 0.65)' }} />
                  50%
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(148, 102, 206, 0.95)' }} />
                  100%
                </span>
              </>
            )}
            {overlayMode === 'land_value' && (
              <>
                <strong>Land Value (gp/fam):</strong>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(176, 98, 72, 0.85)' }} />
                  2–3
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(208, 152, 74, 0.85)' }} />
                  4–5
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(218, 192, 74, 0.85)' }} />
                  6–7
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(78, 174, 114, 0.85)' }} />
                  8–9+
                </span>
              </>
            )}
            {overlayMode === 'rural_revenue' && (
              <>
                <strong>Rural Revenue (gp/mo):</strong>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(112, 152, 118, 0.7)' }} />
                  Low
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(169, 167, 91, 0.8)' }} />
                  Mid
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'rgba(226, 182, 64, 0.9)' }} />
                  High (12k+)
                </span>
              </>
            )}
            {overlayMode === 'mines' && (
              <>
                <strong>Mines &amp; Quarries:</strong>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: '#7e8894' }} />
                  Iron / Stone
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: '#c6d1dc' }} />
                  Silver-Lead
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: '#e6b83c' }} />
                  Gold
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: '#d98a4a' }} />
                  Dwarf Ring
                </span>
              </>
            )}
          </div>
        )}

        {interactionMode !== 'select' && (
          <div id="mode-banner" className="mode-banner" role="status" aria-live="polite">
            <span>
              {interactionMode === 'paint-select'
                ? `Brush Select (${activeResolution}-mi): Draw over hexes to select (Alt-drag to erase · Space/Middle-drag to pan).`
                : interactionMode === 'paint-deselect'
                  ? `Brush Erase (${activeResolution}-mi): Draw over hexes to remove them from selection.`
                  : interactionMode === 'paint-domain'
                    ? `Assign Territory (${activeResolution}-mi) → ${activeDomain?.name ?? 'Select a domain'}: Click or drag to assign (Alt-drag to erase).`
                    : interactionMode === 'erase-domain'
                      ? `Erase Domain Territory (${activeResolution}-mi): Click or drag over full or half-hexes to unassign.`
                      : interactionMode === 'place-settlement'
                        ? 'Place Settlement: Click any location on the map to place a settlement marker.'
                        : interactionMode === 'place-feature'
                          ? 'Place Geographical Feature: Click any location on the map to place a feature marker.'
                          : interactionMode === 'place-mine'
                            ? 'Place Mine / Quarry: Click any location on the map to place a mine or quarry marker.'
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
            {(interactionMode === 'paint-domain' || interactionMode === 'erase-domain') && (
              <div className="banner-brush-controls">
                <button
                  type="button"
                  className={`btn btn-xs${domainBrushShape === 'full' ? ' btn-toggled' : ''}`}
                  onClick={() => setDomainBrushShape('full')}
                >
                  Full
                </button>
                {HEX_SPLIT_AXES.map((a) => (
                  <button
                    key={a.axis}
                    type="button"
                    className={`btn btn-xs${domainBrushShape === a.axis ? ' btn-toggled' : ''}`}
                    title={a.label}
                    onClick={() => setDomainBrushShape(a.axis)}
                  >
                    {a.shortLabel}
                  </button>
                ))}
                <button
                  id="toggle-domain-erase-btn"
                  type="button"
                  className={`btn btn-xs${interactionMode === 'erase-domain' ? ' btn-toggled' : ''}`}
                  onClick={() =>
                    setInteractionMode((curr) =>
                      curr === 'erase-domain' ? 'paint-domain' : 'erase-domain',
                    )
                  }
                >
                  {interactionMode === 'erase-domain' ? 'Erasing' : 'Erase'}
                </button>
              </div>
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

        {mapRefMatch.status === 'mismatch' &&
          !mapMismatchDismissed &&
          interactionMode === 'select' &&
          !gridTooDenseToDraw && (
            <aside
              id="map-reference-mismatch-notice"
              className="floating-notice"
              role="status"
              aria-live="polite"
            >
              <div className="floating-notice-text">
                <strong>Expected campaign map:</strong>{' '}
                {mapRefMatch.expected.fileName
                  ? `"${mapRefMatch.expected.fileName}"`
                  : 'Original map'}
                {mapRefMatch.expected.width > 0 && mapRefMatch.expected.height > 0
                  ? ` (${mapRefMatch.expected.width} × ${mapRefMatch.expected.height})`
                  : ''}
                . Currently displaying <em>{mapRefMatch.displayedName}</em> (
                {mapRefMatch.displayedWidth} × {mapRefMatch.displayedHeight}). Saved reference is
                preserved until you open or choose a map.
              </div>
              <button
                id="reopen-expected-map-btn"
                type="button"
                className="btn btn-xs"
                onClick={() => mapFileInputRef.current?.click()}
              >
                Open Map…
              </button>
              {mapImage.source !== 'sample' && (
                <button
                  id="use-current-map-ref-btn"
                  type="button"
                  className="btn btn-xs"
                  onClick={handleUseCurrentMapAsReference}
                >
                  Use Current
                </button>
              )}
              <button
                id="dismiss-map-mismatch-btn"
                type="button"
                className="btn-dismiss"
                aria-label="Dismiss map mismatch notice"
                onClick={() => setMapMismatchDismissed(true)}
              >
                ×
              </button>
            </aside>
          )}

        {mapImage.source === 'sample' &&
          mapRefMatch.status !== 'mismatch' &&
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

        <AutosaveBanner
          state={autosave.state}
          onExportJson={handleSaveCampaignFile}
          onRetry={autosave.retry}
          onOverwriteStorage={autosave.overwriteStorage}
          onDownloadUnreadable={handleDownloadUnreadableStorage}
          onReloadLatest={() => window.location.reload()}
        />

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

        {activeDrawer === 'setup' && (
          <MapSetupPanel
            campaignName={campaignName}
            onChangeCampaignName={setCampaignName}
            mapImage={mapImage}
            localMaps={localMaps}
            selectedLocalUrl={selectedLocalUrl}
            isLoadingMap={isLoading}
            hexGridConfig={hexGridConfig}
            calibration={calibration}
            interactionMode={interactionMode}
            isDetectingGrid={isDetectingGrid}
            lastDetection={lastDetection}
            detectionError={detectionError}
            demographicRules={demographicRules}
            miningRules={miningRules}
            onSelectLocalMapUrl={(url) => void handleSelectLocalMapByUrl(url)}
            onUploadMapFile={(file) => void handleOpenMapFile(file)}
            onDetectFromCurrentMap={handleDetectFromCurrentMap}
            onDetectFromPairedLocalUrl={handleDetectFromPairedLocalUrl}
            onDetectFromPairedFile={handleDetectFromPairedFile}
            onChangeGridConfig={handleUpdateGridConfig}
            onChangeInteractionMode={setInteractionMode}
            onResetCalibrationPoints={() =>
              setCalibrationPoints({ pointA: null, pointB: null })
            }
            onResetArratPreset={handleResetArratPreset}
            onOpenScalePanel={() => setActiveDrawer('grid')}
            onChangeDemographicRules={handleChangeDemographicRules}
            onChangeMiningRules={handleChangeMiningRules}
            onSaveCampaign={handleSaveCampaignFile}
            onRequestLoadCampaign={() => campaignFileInputRef.current?.click()}
            onResetCampaign={handleResetCampaign}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {activeDrawer === 'settlements' && (
          <SettlementsPanel
            activeResolution={activeResolution}
            settlements={settlements}
            domains={domains}
            territories={domainTerritories}
            domainEconomies={domainEconomies}
            demographicRules={demographicRules}
            hexGridConfig={hexGridConfig}
            calibration={calibration}
            showSettlements={showSettlements}
            selectedEntity={selectedEntity}
            interactionMode={interactionMode}
            isRecognizingSettlements={isRecognizingSettlements}
            onUpdateSettlement={handleUpdateSettlement}
            onRedistributeSettlementUrbanWithinDomain={handleRedistributeSettlementUrbanWithinDomain}
            onDeleteSettlement={handleDeleteSettlement}
            onToggleShowSettlements={setShowSettlements}
            onRecognizeSettlements={() => void handleRecognizeSettlements()}
            onChangeInteractionMode={setInteractionMode}
            onFocusEntity={handleFocusEntity}
            onOpenDomain={(domId) => {
              setActiveDomainId(domId);
              setActiveDrawer('domains');
            }}
            onClose={() => setActiveDrawer('none')}
          />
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

        {activeDrawer === 'clock' && liveWorldSnapshot && (
          <CampaignClockPanel
            clock={campaignClock}
            liveSnapshot={liveWorldSnapshot}
            domains={domains}
            onSwitchWorkspaceMode={handleSwitchWorkspaceMode}
            onSetDate={handleSetCampaignDate}
            onAdvanceDays={handleAdvanceDays}
            onAdvanceMonths={handleAdvanceMonths}
            onChangeCalendarMode={handleChangeCalendarMode}
            onChangeClockOption={handleChangeClockOption}
            onCaptureBaseline={handleCaptureBaseline}
            onCaptureSnapshot={handleCaptureSnapshot}
            onDeleteSnapshot={handleDeleteSnapshot}
            onAddManualEvent={handleAddManualEvent}
            onDeleteEvent={handleDeleteEvent}
            onClearAutoEvents={handleClearAutoEvents}
            onOpenDomain={(domId) => {
              setActiveDomainId(domId);
              setActiveDrawer('domains');
            }}
            onOpenMonthlyTurn={() => setActiveDrawer('monthly_turn')}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {activeDrawer === 'monthly_turn' && (
          <MonthlyTurnPanel
            campaignName={campaignName}
            clock={campaignClock}
            domains={domains}
            territories={domainTerritories}
            rulers={rulers}
            settlements={settlements}
            realmNetwork={feudalRealmNetwork}
            domainDemographics={domainDemographics}
            domainEconomies={domainEconomies}
            politicsRules={politicsRules}
            simulationRules={simulationRules}
            hexGridConfig={hexGridConfig}
            calibration={calibration}
            onChangeSimulationRules={setSimulationRules}
            onSwitchWorkspaceMode={handleSwitchWorkspaceMode}
            onApplyMonthlyTurn={handleApplyMonthlyTurn}
            onOpenDomain={(domId) => {
              setActiveDomainId(domId);
              setActiveDrawer('domains');
            }}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {activeDrawer === 'rulers' && (
          <RulersPanel
            rulers={rulers}
            domains={domains}
            realmNetwork={feudalRealmNetwork}
            rulerSummaries={rulerSummaries}
            politicsRules={politicsRules}
            activeRulerId={activeRulerId}
            onSelectRuler={setActiveRulerId}
            onCreateRuler={handleCreateRuler}
            onUpdateRuler={handleUpdateRuler}
            onDeleteRuler={handleDeleteRuler}
            onChangePoliticsRules={handleChangePoliticsRules}
            onOpenDomain={(domId) => {
              setActiveDomainId(domId);
              setActiveDrawer('domains');
            }}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {activeDrawer === 'domains' && (
          <DomainsPanel
            activeResolution={activeResolution}
            overlayMode={overlayMode}
            showDomainBorders={showDomainBorders}
            domains={domains}
            territories={domainTerritories}
            rulers={rulers}
            realmNetwork={feudalRealmNetwork}
            politicsRules={politicsRules}
            currentCampaignYear={campaignClock.currentDate.year}
            workspaceMode={campaignClock.workspaceMode}
            domainSummaries={domainSummaries}
            domainDemographics={domainDemographics}
            domainEconomies={domainEconomies}
            demographicRules={demographicRules}
            miningRules={miningRules}
            settlements={settlements}
            hexLayers={hexLayers}
            baseConfig={hexGridConfig}
            calibration={calibration}
            mines={mines}
            activeDomainId={activeDomainId}
            domainBrushShape={domainBrushShape}
            autoEnableUncivilizedDomains={autoEnableUncivilizedDomains}
            interactionMode={interactionMode}
            selectedHexCount={selectedCoords.length}
            canUndo={worldHistory.past.length > 0}
            canRedo={worldHistory.future.length > 0}
            onSelectDomain={setActiveDomainId}
            onCreateDomain={handleCreateDomain}
            onUpdateDomain={handleUpdateDomain}
            onDeleteDomain={handleDeleteDomain}
            onFocusDomain={handleFocusDomain}
            onSelectDomainHexes={handleSelectDomainHexes}
            onAssignSelectedHexesToDomain={handleAssignSelectedHexesToDomain}
            onApplyDomainBigBrush={handleApplyDomainBigBrush}
            onChangeDomainBrushShape={setDomainBrushShape}
            onToggleAutoEnableUncivilized={setAutoEnableUncivilizedDomains}
            onToggleShowDomainBorders={setShowDomainBorders}
            onChangeOverlayMode={setOverlayMode}
            onChangeInteractionMode={setInteractionMode}
            onChangeDemographicRules={handleChangeDemographicRules}
            onChangeMiningRules={handleChangeMiningRules}
            onOpenRulersDrawer={(rulerId) => {
              if (rulerId) setActiveRulerId(rulerId);
              setActiveDrawer('rulers');
            }}
            onFocusEntity={handleFocusEntity}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {activeDrawer === 'inspector' && (
          <HexInspectorPanel
            campaignName={campaignName}
            onChangeCampaignName={setCampaignName}
            activeResolution={activeResolution}
            hexLayers={hexLayers}
            settlements={settlements}
            features={features}
            mines={mines}
            customFeatureTemplates={customFeatureTemplates}
            domains={domains}
            domainTerritories={domainTerritories}
            demographicRules={demographicRules}
            miningRules={miningRules}
            regionalDemographics={regionalDemographics}
            activeDomainId={activeDomainId}
            showSettlements={showSettlements}
            showFeatures={showFeatures}
            showMines={showMines}
            selectedEntity={selectedEntity}
            interactionMode={interactionMode}
            isRecognizingSettlements={isRecognizingSettlements}
            hexGridConfig={hexGridConfig}
            calibration={calibration}
            imageSize={mapImageSize}
            selectedCoords={selectedCoords}
            canUndo={worldHistory.past.length > 0}
            canRedo={worldHistory.future.length > 0}
            onUpdateSelectedHexes={handleUpdateSelectedHexes}
            onRedistributeHexRuralWithinDomain={handleRedistributeHexRuralWithinDomain}
            onRedistributeSettlementUrbanWithinDomain={handleRedistributeSettlementUrbanWithinDomain}
            onChangeDemographicRules={handleChangeDemographicRules}
            onChangeMiningRules={handleChangeMiningRules}
            onAssignDomainTargets={handleAssignDomainTargets}
            onUnassignDomainTargets={handleUnassignDomainTargets}
            onOpenDomainsDrawer={handleOpenDomainsDrawer}
            onToggleSettlementPresence={handleToggleSettlementPresence}
            onAddSettlementOnHex={handleAddSettlementOnHex}
            onUpdateSettlement={handleUpdateSettlement}
            onDeleteSettlement={handleDeleteSettlement}
            onAddFeatureOnHex={handleAddFeatureOnHex}
            onAddGeneratedFeatures={handleAddGeneratedFeatures}
            onUpdateFeature={handleUpdateFeature}
            onDeleteFeature={handleDeleteFeature}
            onAddMineOnHex={handleAddMineOnHex}
            onUpdateMine={handleUpdateMine}
            onDeleteMine={handleDeleteMine}
            onAddCustomTemplate={handleAddCustomTemplate}
            onUpdateCustomTemplate={handleUpdateCustomTemplate}
            onDeleteCustomTemplate={handleDeleteCustomTemplate}
            onToggleShowSettlements={setShowSettlements}
            onToggleShowFeatures={setShowFeatures}
            onToggleShowMines={setShowMines}
            onRecognizeSettlements={() => void handleRecognizeSettlements()}
            onChangeInteractionMode={setInteractionMode}
            onSelectEntityFromDirectory={handleSelectEntityFromDirectory}
            onFocusEntity={handleFocusEntity}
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
          <span id="cursor-coords-readout" ref={cursorCoordsElRef} className="hud-coords">
            Image px: —
          </span>
          <span className="hud-separator" aria-hidden="true">
            ·
          </span>
          <span id="cursor-hex-readout" ref={cursorHexElRef} className="hud-hex">
            {`Hex (${activeResolution} mi): —`}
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
            {domains.length} domains · {settlements.length} towns · {mines.length} mines ·{' '}
            {features.length} features · {layerCounts.total} hexes
          </span>
          <span className="hud-separator" aria-hidden="true">
            ·
          </span>
          <span className="hud-hint">
            Click hex/pin · Drag pin · B: brush · D: domains · G: grid · I: inspector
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
