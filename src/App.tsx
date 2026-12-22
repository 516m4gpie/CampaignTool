import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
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
  summarizeHexRecords,
  undoHistoryState,
  updateHexRecords,
  withUpdatedLayerForResolution,
  type HexRecord,
  type HexResolutionMiles,
  type UndoRedoState,
} from './campaign/hexData';
import { hexRoadPolyline, traceHexRoad, type HexRoadRecord } from './campaign/hexRoads';
import {
  advanceCampaignDateByDays,
  advanceCampaignDateByMonths,
  areCampaignDatesEqual,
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
  createHexFeatureIndex,
  createStableId,
  getEntityHexCoord,
  mergeRecognizedSettlements,
  type CampaignWorldState,
  type CustomFeatureTemplate,
  type FeatureCategory,
  type GeoFeatureRecord,
  type SettlementRecord,
} from './campaign/worldEntities';
import {
  commitTerritoryEdit,
  hexSelectionKey,
  moveWorldEntity,
  placeWorldEntity,
  withCampaignAutoEvent,
  type EntityPlacement,
  type TerritoryStroke,
} from './campaign/worldEdits';
import { AppTopbar } from './components/AppTopbar';
import { MapViewControls } from './components/MapViewControls';
import { WorkspaceBrowser } from './components/WorkspaceBrowser';
import { PlanningSummary } from './components/PlanningSummary';
import { focusSection } from './components/SectionNav';
import { InspectorDrafts, useDraftState } from './components/inspectorDrafts';
import { indexSettlements, scopeSettlements, type SettlementScope } from './components/SettlementScope';
import { TerritoryControls } from './components/TerritoryControls';
import { MapTools, TaskStrip } from './components/WorkspaceTools';
import { useWorkspaceNavigation, type Task } from './components/workspaceNavigation';
import { MapFooterHud } from './components/MapFooterHud';
import type { ApprovedMonthlyTurnPayload } from './components/MonthlyTurnPanel';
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
  hexCoordEquals,
  hexToImagePoint,
  imagePointToHex,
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
  type TradeRouteRenderItem,
  type TradeRoutesRenderState,
  type WorldEntityRef,
} from './map/canvasRenderer';
import {
  fetchLocalReferenceMaps,
  loadImageFromFile,
  loadImageFromUrl,
  supportsLocalReferenceMaps,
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
  getBrowserStorage,
  hasSavedMapReference,
  loadCampaignStartup,
  parseAndMigrateCampaignDocument,
  serializeCampaignDocument,
  type CampaignDocument,
  type CampaignMapReference,
} from './persistence/campaignFile';
import { useCampaignAutosave } from './persistence/useCampaignAutosave';
import { decodeBrowserMap, matchBrowserMap, readBrowserMap, useMapLibrary } from './persistence/useMapLibrary';
import type { MapImageInfo } from './persistence/mapImageStore';
import { AutosaveBanner } from './components/AutosaveBanner';
import { CampaignStart } from './components/CampaignStart';
import {
  MarketOverlayBar,
  type MarketOverlayMetric,
} from './components/MarketControls';
import {
  TradeRoutesOverlayBar,
  type TradeRouteDraftState,
  type TradeRoutesCommodityFilter,
} from './components/TradeRoutesControls';
import { TerritoryClassificationOverlayBar } from './components/TerritoryClassificationControls';
import {
  createDefaultCampaignMarketState,
  createDefaultMarketRules,
  createDefaultTradeRouteRecord,
  isSettlementMarketDataEmpty,
  sanitizeCampaignMarketState,
  sanitizeMarketRules,
  sanitizeTradeRoutes,
  setDynamicProduction,
  TRADE_ROUTE_MODE_BY_ID,
  type MarketRulesConfig,
  type MarketStartingProfile,
  type TradeRouteMode,
  type TradeRouteRecord,
  type TradeRouteWaypoint,
} from './simulation/marketTypes';
import { advanceSettlementShockStateByOneMonth } from './simulation/marketMonthly';
import {
  evaluateCampaignMarkets,
  getDmOverlayColor,
  getMarketClassOverlayColor,
} from './simulation/markets';
import {
  HEX_SPLIT_AXES,
  assignTerritoryPieces,
  buildDomainRenderGeometry,
  computeDomainSummaries,
  computeEffectivePieceAreas,
  findDirectDomainAtPoint,
  getEffectiveDomainType,
  removeDomainCascade,
  unassignTerritoryPieces,
  type DomainBrushShape,
  type DomainClassification,
  type DomainKind,
  type DomainRecord,
  type TerritoryTarget,
} from './politics/domains';
import {
  applyTerritoryClassificationFixes,
  auditTerritoryClassifications,
  createTerritoryClassificationIndex,
  evaluateHexTerritoryClassificationFast,
} from './politics/territoryClassification';
import {
  DOMAIN_TYPE_CATALOG,
  createDefaultPoliticsRules,
  type PoliticsRulesConfig,
  type RulerCharacterRecord,
} from './politics/politicsTypes';
import {
  computeRrTributeGp,
  computeRulerSummaries,
  evaluateDomainBaseMorale,
  createDefaultRulerRecord,
  isPoliticalOverlayMode,
  lockFormulaVassalTributes,
  projectPoliticalMapGeometries,
  resolveDomainTributePatch,
  wouldCreateVassalCycle,
} from './politics/rulers';
import {
  computeDomainDemographics,
  computeRegionalDemographicsSummary,
  createDefaultDemographicRules,
  evaluateHexOverlayDemographicsFast,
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
  computeDomainFiscalState,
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
  applyMonthlyRuralDeltas,
  createDefaultSimulationRules,
  getMoraleLevelMeta,
  type SimulationRulesConfig,
} from './simulation/moraleSimulation';

const CampaignSettingsPanel = lazy(() =>
  import('./components/CampaignSettingsPanel').then((m) => ({ default: m.CampaignSettingsPanel })),
);
const CampaignClockPanel = lazy(() =>
  import('./components/CampaignClockPanel').then((m) => ({ default: m.CampaignClockPanel })),
);
const DomainsPanel = lazy(() =>
  import('./components/DomainsPanel').then((m) => ({ default: m.DomainsPanel })),
);
const GridControlsPanel = lazy(() =>
  import('./components/GridControlsPanel').then((m) => ({ default: m.GridControlsPanel })),
);
const HexInspectorPanel = lazy(() =>
  import('./components/HexInspectorPanel').then((m) => ({ default: m.HexInspectorPanel })),
);
const MapSetupPanel = lazy(() =>
  import('./components/MapSetupPanel').then((m) => ({ default: m.MapSetupPanel })),
);
const MonthlyTurnPanel = lazy(() =>
  import('./components/MonthlyTurnPanel').then((m) => ({ default: m.MonthlyTurnPanel })),
);
const RulersPanel = lazy(() =>
  import('./components/RulersPanel').then((m) => ({ default: m.RulersPanel })),
);
const SettlementsPanel = lazy(() =>
  import('./components/SettlementsPanel').then((m) => ({ default: m.SettlementsPanel })),
);

const DRAWER_LOADING_FALLBACK = (
  <aside className="controls-drawer" aria-busy="true">
    <div className="drawer-body">
      <p className="field-hint">Loading panel…</p>
    </div>
  </aside>
);

function InspectorDock({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  const drafts = useDraftState();
  return (
    <div id="workspace-inspector" className="workspace-inspector" hidden={!visible}>
      <InspectorDrafts.Provider value={drafts}>
        <Suspense fallback={DRAWER_LOADING_FALLBACK}>{children}</Suspense>
      </InspectorDrafts.Provider>
    </div>
  );
}

export function App() {
  const viewportRef = useRef<MapViewportHandle | null>(null);
  const mapFileInputRef = useRef<HTMLInputElement | null>(null);
  const campaignFileInputRef = useRef<HTMLInputElement | null>(null);
  const reattachInputRef = useRef<HTMLInputElement | null>(null);
  const pickMap = useCallback(() => mapFileInputRef.current?.click(), []);
  const pickCampaign = useCallback(() => campaignFileInputRef.current?.click(), []);
  const pickOriginal = useCallback(() => reattachInputRef.current?.click(), []);
  const dragDepthRef = useRef(0);

  const [storage] = useState(getBrowserStorage);
  const [startupLoad] = useState(() => loadCampaignStartup(storage));
  const [showStart, setShowStart] = useState(() =>
    !supportsLocalReferenceMaps() && !startupLoad.sourceKey && startupLoad.failures.length === 0,
  );
  const initialCampaign: CampaignDocument = startupLoad.doc;
  const [campaignSessionId, setCampaignSessionId] = useState(0);
  const requests = useRef({ campaign: 0, map: 0, grid: 0, settlements: 0 });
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
      marketRules: sanitizeMarketRules(initialCampaign.marketRules),
      marketState: sanitizeCampaignMarketState(
        initialCampaign.marketState,
        new Set(initialCampaign.settlements.map((s) => s.id)),
      ),
      tradeRoutes: sanitizeTradeRoutes(
        initialCampaign.tradeRoutes,
        new Set(initialCampaign.settlements.map((s) => s.id)),
      ),
      hexRoads: initialCampaign.hexRoads,
      campaignClock: initialCampaign.campaignClock,
    }),
  );

  const [marketOverlayMetric, setMarketOverlayMetric] =
    useState<MarketOverlayMetric>('market_class');
  const [selectedTradeRouteId, setSelectedTradeRouteId] = useState<string | null>(null);
  const [tradeRouteCommodityFilter, setTradeRouteCommodityFilter] =
    useState<TradeRoutesCommodityFilter>('all');
  const [tradeRouteDraft, setTradeRouteDraft] = useState<TradeRouteDraftState>({
    mode: 'road',
    fromSettlementId: null,
    waypoints: [],
  });
  const [hexRoadBends, setHexRoadBends] = useState<AxialCoord[]>([]);

  const {
    task, switchTask, overlayMode, setOverlayMode,
    panel, activeDrawer, sectionRequest, clearSectionRequest, openDrawer: setActiveDrawer, toggleDrawer: handleToggleDrawer,
    browserVisible, toggleBrowser, toggleInspector,
  } = useWorkspaceNavigation();
  const [showDomainBorders, setShowDomainBorders] = useState<boolean>(true);
  const [selectedDomainId, setActiveDomainId] = useState<string | null>(
    initialCampaign.domains[0]?.id ?? null,
  );
  const [activeRulerId, setActiveRulerId] = useState<string | null>(
    initialCampaign.rulers[0]?.id ?? null,
  );
  const [domainBrushShape, setDomainBrushShape] = useState<DomainBrushShape>('full');
  const [autoEnableUncivilizedDomains, setAutoEnableUncivilizedDomains] =
    useState<boolean>(false);
  const [territoryAuditVisible, setTerritoryAuditVisible] = useState<boolean>(false);
  const [territoryAuditAllowAdvancement, setTerritoryAuditAllowAdvancement] =
    useState<boolean>(false);
  const [showSettlements, setShowSettlements] = useState<boolean>(true);
  const [showFeatures, setShowFeatures] = useState<boolean>(true);
  const [showMines, setShowMines] = useState<boolean>(true);
  const [selectedMarkerRef, setSelectedEntity] = useState<WorldEntityRef | null>(null);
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
  const [sessionMap, setSessionMap] = useState<CampaignMapReference | null>(
    initialCampaign.mapReference,
  );
  const displayedMapRef = useRef(mapImage);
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
  const domainBrushRef = useRef<TerritoryStroke | null>(null);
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
  const marketRules = world.marketRules;
  const marketState = useMemo(
    () => world.marketState ?? createDefaultCampaignMarketState(),
    [world.marketState],
  );
  const tradeRoutes = world.tradeRoutes;
  const hexRoads = world.hexRoads;
  const campaignClock = world.campaignClock;

  const mapRefMatch = useMemo(
    () => evaluateMapReferenceMatch(savedMapReference, mapImage),
    [savedMapReference, mapImage],
  );

  const activeDomain = useMemo(
    () => domains.find((d) => d.id === selectedDomainId) ?? null,
    [domains, selectedDomainId],
  );
  const activeDomainId = activeDomain?.id ?? null;

  // Undo can remove the paint target without going through handleDeleteDomain.
  useEffect(() => {
    if (!activeDomain && (interactionMode === 'paint-domain' || interactionMode === 'erase-domain')) {
      viewportRef.current?.cancelGesture();
      setInteractionMode('select');
    }
  }, [activeDomain, interactionMode]);

  // Trade routes are strictly visible only in Trade Roads mode; leave draw mode on exit.
  useEffect(() => {
    if (overlayMode !== 'trade_routes') {
      if (interactionMode === 'draw-trade-route' || interactionMode === 'draw-hex-road') {
        setInteractionMode('select');
      }
      setSelectedTradeRouteId(null);
      setTradeRouteDraft((prev) =>
        prev.fromSettlementId || prev.waypoints.length > 0
          ? { ...prev, fromSettlementId: null, waypoints: [] }
          : prev,
      );
    }
  }, [overlayMode, interactionMode]);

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

  const pieceAreas = useMemo(
    () => computeEffectivePieceAreas(domainTerritories, hexGridConfig, calibration),
    [domainTerritories, hexGridConfig, calibration],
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
        pieceAreas,
      ),
    [domains, domainTerritories, settlements, features, hexGridConfig, calibration, pieceAreas],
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

  const featureIndex = useMemo(
    () => createHexFeatureIndex(features, hexGridConfig, calibration),
    [features, hexGridConfig, calibration],
  );

  const { domainEconomies, feudalRealmNetwork } = useMemo(
    () =>
      computeDomainFiscalState({
        domains,
        territories: domainTerritories,
        settlements,
        features,
        featureIndex,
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
      featureIndex,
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
  const feudalRealmNetworkRef = useRef(feudalRealmNetwork);
  feudalRealmNetworkRef.current = feudalRealmNetwork;

  const [settlementScope, setSettlementScope] = useState<SettlementScope>({ kind: 'all' });
  const settlementIndex = useMemo(
    () => indexSettlements(settlements, domains, domainTerritories, hexGridConfig, calibration),
    [settlements, domains, domainTerritories, hexGridConfig, calibration],
  );
  const settlementDirectory = useMemo(
    () => scopeSettlements(settlementIndex, settlementScope, feudalRealmNetwork),
    [settlementIndex, settlementScope, feudalRealmNetwork],
  );

  const unclaimedSettlements = useMemo(() => {
    let count = 0;
    for (const info of settlementIndex.values()) if (!info.owningDomain) count++;
    return count;
  }, [settlementIndex]);
  const domainRuler = activeDomain?.rulerId ? rulers.find((r) => r.id === activeDomain.rulerId) : undefined;
  const activeLedger = activeDomain ? domainEconomies.get(activeDomain.id) : undefined;
  const baseMoralePreview = useMemo(() => {
    if (!activeDomain) return null;
    const node = feudalRealmNetwork.byDomainId.get(activeDomain.id);
    return evaluateDomainBaseMorale({
      domain: activeDomain,
      ruler: domainRuler ?? null,
      liegeDomain: domains.find((d) => d.id === activeDomain.liegeDomainId) ?? null,
      hasBarbarianOverlord: node?.hasBarbarianOverlord,
      inActiveSenatorialRealm: node?.senatorialBenefitsActive,
      monthlyDomainIncomeGp: activeLedger?.incomeForXpPurposesGp ?? 0,
      totalStrongholdValueGp: activeLedger?.totalStrongholdValueGp ?? 0,
      minimumStrongholdValueGp: activeLedger?.minimumStrongholdValueGp ?? 0,
      garrisonRateGp: activeLedger?.fiscal.garrisonRateGp ?? 2,
      freedomMoraleMod: domainDemographics.get(activeDomain.id)?.freedomMorale.moraleModifier ?? null,
      politicsRules,
    });
  }, [activeDomain, domains, domainRuler, activeLedger, domainDemographics, feudalRealmNetwork, politicsRules]);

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
        featureIndex,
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
    featureIndex,
  ]);

  const territoryMode = overlayMode === 'territory_classification';
  const domainBaseMoraleById = useMemo(() => {
    if (!territoryMode || !territoryAuditAllowAdvancement) return undefined;
    const domainById = new Map(domains.map((d) => [d.id, d]));
    const rulerById = new Map(rulers.map((r) => [r.id, r]));
    const map = new Map<string, ReturnType<typeof evaluateDomainBaseMorale>>();
    for (const dom of domains) {
      const node = feudalRealmNetwork.byDomainId.get(dom.id);
      const ledger = domainEconomies.get(dom.id);
      map.set(
        dom.id,
        evaluateDomainBaseMorale({
          domain: dom,
          ruler: dom.rulerId ? rulerById.get(dom.rulerId) ?? null : null,
          liegeDomain: dom.liegeDomainId ? domainById.get(dom.liegeDomainId) ?? null : null,
          hasBarbarianOverlord: node?.hasBarbarianOverlord,
          inActiveSenatorialRealm: node?.senatorialBenefitsActive,
          monthlyDomainIncomeGp: ledger?.incomeForXpPurposesGp ?? 0,
          totalStrongholdValueGp: ledger?.totalStrongholdValueGp ?? 0,
          minimumStrongholdValueGp: ledger?.minimumStrongholdValueGp ?? 0,
          garrisonRateGp: ledger?.fiscal.garrisonRateGp ?? 2,
          freedomMoraleMod: domainDemographics.get(dom.id)?.freedomMorale.moraleModifier ?? null,
          politicsRules,
        }),
      );
    }
    return map;
  }, [
    territoryMode,
    territoryAuditAllowAdvancement,
    domains,
    rulers,
    feudalRealmNetwork,
    domainEconomies,
    domainDemographics,
    politicsRules,
  ]);

  const territoryAuditReport = useMemo(() => {
    if (!territoryMode) return null;
    return auditTerritoryClassifications({
      domains,
      pieceAreas,
      territories: domainTerritories,
      settlements,
      tradeRoutes,
      hexRoads,
      hexGridConfig,
      calibration,
      realmNetwork: feudalRealmNetwork,
      domainSummaries,
      domainDemographics,
      domainBaseMorale: domainBaseMoraleById,
      options: { includePopulationAdvancement: territoryAuditAllowAdvancement },
    });
  }, [
    territoryMode,
    pieceAreas,
    domains,
    domainTerritories,
    settlements,
    tradeRoutes,
    hexRoads,
    hexGridConfig,
    calibration,
    feudalRealmNetwork,
    domainSummaries,
    domainDemographics,
    domainBaseMoraleById,
    territoryAuditAllowAdvancement,
  ]);

  const needsTerritoryIndex = territoryMode || (panel === 'inspector' && selectedHexKeys.size === 1);
  const territoryClassificationIndex = useMemo(
    () => needsTerritoryIndex
      ? createTerritoryClassificationIndex({
        domains,
        pieceAreas,
        territories: domainTerritories,
        hexLayers,
        hexGridConfig,
        calibration,
        mismatchedDomainIds: territoryAuditVisible ? territoryAuditReport?.mismatchedDomainIds : undefined,
      })
      : null,
    [
      needsTerritoryIndex,
      pieceAreas,
      domains,
      domainTerritories,
      hexLayers,
      hexGridConfig,
      calibration,
      territoryAuditVisible,
      territoryAuditReport,
    ],
  );

  const sampleOverlayTerritoryClassification = useMemo(() => {
    if (!territoryClassificationIndex) return undefined;
    const cache = new Map<
      string,
      ReturnType<typeof evaluateHexTerritoryClassificationFast>
    >();
    return (coord: AxialCoord) => {
      const k = hexKey(coord);
      if (cache.has(k)) {
        return cache.get(k) ?? null;
      }
      const res = evaluateHexTerritoryClassificationFast(
        coord,
        activeResolution,
        hexLayers,
        territoryClassificationIndex,
        hexGridConfig,
        calibration,
      );
      cache.set(k, res);
      return res;
    };
  }, [
    activeResolution,
    hexLayers,
    territoryClassificationIndex,
    hexGridConfig,
    calibration,
  ]);

  const sovereignBySettlementId = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const [settlementId, info] of settlementIndex.entries()) {
      const owning = info.owningDomain;
      if (!owning) {
        map.set(settlementId, null);
      } else {
        const sov = feudalRealmNetwork.byDomainId.get(owning.id)?.sovereignDomainId ?? owning.id;
        map.set(settlementId, sov);
      }
    }
    return map;
  }, [settlementIndex, feudalRealmNetwork]);

  const moraleBySettlementId = useMemo(() => {
    const map = new Map<string, number>();
    for (const [settlementId, info] of settlementIndex.entries()) {
      const cityMorale = info.settlement.currentMoraleScore;
      const domainMorale = info.owningDomain?.currentMoraleScore;
      if (typeof cityMorale === 'number' && Number.isFinite(cityMorale)) {
        map.set(settlementId, cityMorale);
      } else if (typeof domainMorale === 'number' && Number.isFinite(domainMorale)) {
        map.set(settlementId, domainMorale);
      }
    }
    return map;
  }, [settlementIndex]);

  const needsMarkets =
    overlayMode === 'market_dm' ||
    overlayMode === 'trade_routes' ||
    panel === 'settlements' ||
    panel === 'inspector' ||
    panel === 'monthly_turn';
  const campaignMarkets = useMemo(() => {
    if (!needsMarkets) return null;
    return evaluateCampaignMarkets({
      settlements,
      hexLayers,
      features,
      featureIndex,
      mines,
      baseConfig: hexGridConfig,
      calibration,
      marketRules,
      miningRules,
      tradeRoutes,
      hexRoads,
      sovereignBySettlementId,
      campaignDate: campaignClock.currentDate,
      marketState,
      moraleBySettlementId,
    });
  }, [
    needsMarkets,
    settlements,
    hexLayers,
    features,
    featureIndex,
    mines,
    hexGridConfig,
    calibration,
    marketRules,
    miningRules,
    tradeRoutes,
    hexRoads,
    sovereignBySettlementId,
    campaignClock.currentDate,
    marketState,
    moraleBySettlementId,
  ]);

  // Trade routes are rendered strictly in Trade Roads overlay mode (never in other modes).
  const tradeRoutesRender = useMemo<TradeRoutesRenderState | null>(() => {
    if (overlayMode !== 'trade_routes' || !campaignMarkets) return null;
    const settlementById = new Map(settlements.map((s) => [s.id, s]));
    const flowsActive = Boolean(
      marketRules.dynamicMarketsEnabled && marketRules.enableDynamicTradeFlows,
    );
    const routes: TradeRouteRenderItem[] = [];
    const automatic: TradeRouteRenderItem[] = [];
    for (const ev of campaignMarkets.tradeRoutesById.values()) {
      const { route } = ev;
      if (ev.polyline.length < 2) continue;
      // The physical roads already show the network. Trace individual market
      // paths on demand to avoid drawing every reachable pair over the map.
      const selected = selectedTradeRouteId === route.id;
      if (ev.isAutomatic && !selected && !(flowsActive && tradeRouteCommodityFilter !== 'all')) continue;
      let dimmed = false;
      let flowDirection: 'from_to' | 'to_from' | null = null;
      let label = `${ev.validation.distanceMiles.toFixed(0)} mi`;

      if (ev.validation.status === 'closed') {
        label = 'Closed';
      } else if (ev.validation.status === 'out_of_range') {
        label = `${ev.validation.distanceMiles.toFixed(0)}>${ev.validation.bindingRangeMiles} mi`;
      } else if (flowsActive && tradeRouteCommodityFilter !== 'all') {
        const match = ev.activeFlows.find(
          (f) => f.commodityId === tradeRouteCommodityFilter && f.flowStPerMonth > 0.05,
        );
        if (match) {
          flowDirection = match.direction;
          const vol =
            match.flowStPerMonth >= 1000
              ? `${(match.flowStPerMonth / 1000).toFixed(1)}k`
              : `${Math.round(match.flowStPerMonth)}`;
          label = `${vol} st/mo`;
        } else {
          dimmed = true;
        }
      } else if (flowsActive && ev.totalVolumeStPerMonth > 0.1) {
        const top = ev.activeFlows[0];
        if (top) flowDirection = top.direction;
        const vol =
          ev.totalVolumeStPerMonth >= 1000
            ? `${(ev.totalVolumeStPerMonth / 1000).toFixed(1)}k`
            : `${Math.round(ev.totalVolumeStPerMonth)}`;
        label = `${ev.validation.distanceMiles.toFixed(0)} mi · ${vol} st`;
      } else if ((ev.rawEqualization?.shiftedCommodities ?? 0) > 0) {
        label = `${ev.validation.distanceMiles.toFixed(0)} mi · ${ev.rawEqualization!.shiftedCommodities} DM`;
      }

      if (ev.isAutomatic && !selected && !flowDirection) continue;
      (ev.isAutomatic ? automatic : routes).push({
        id: route.id,
        mode: route.mode,
        polyline: ev.polyline,
        status: ev.validation.status,
        selected,
        dimmed,
        flowDirection,
        label,
      });
    }

    for (const road of hexRoads) {
      routes.push({
        id: road.id,
        mode: road.mode,
        polyline: hexRoadPolyline(road, hexGridConfig, calibration),
        status: road.isActive ? 'valid' : 'closed',
        selected: selectedTradeRouteId === road.id,
        label: road.isActive ? `${(road.hexes.length - 1) * road.resolution} mi` : 'Closed',
      });
    }

    const focused = automatic.find(route => route.selected);
    for (const route of automatic) {
      if (route !== focused) routes.push(route);
    }
    if (focused) {
      for (const route of routes) route.dimmed = true;
      routes.push({ ...focused, dimmed: false });
    }

    let draft: TradeRoutesRenderState['draft'] = null;
    if (interactionMode === 'draw-hex-road' && hexRoadBends.length) {
      draft = {
        mode: tradeRouteDraft.mode,
        points: hexRoadPolyline({ hexes: traceHexRoad(hexRoadBends), resolution: activeResolution }, hexGridConfig, calibration),
      };
    }
    if (interactionMode === 'draw-trade-route' && tradeRouteDraft.fromSettlementId) {
      const origin = settlementById.get(tradeRouteDraft.fromSettlementId);
      if (origin) {
        draft = {
          mode: tradeRouteDraft.mode,
          points: [{ x: origin.x, y: origin.y }, ...tradeRouteDraft.waypoints],
        };
      }
    }

    return { routes, draft };
  }, [
    overlayMode,
    settlements,
    hexRoads,
    hexGridConfig,
    calibration,
    hexRoadBends,
    activeResolution,
    campaignMarkets,
    marketRules.dynamicMarketsEnabled,
    marketRules.enableDynamicTradeFlows,
    tradeRouteCommodityFilter,
    selectedTradeRouteId,
    interactionMode,
    tradeRouteDraft,
  ]);

  const sampleOverlayMarket = useMemo(() => {
    if (overlayMode !== 'market_dm' || !campaignMarkets) return undefined;
    const activeCfg = gridConfigForResolution(hexGridConfig, activeResolution);
    const cache = new Map<string, { fill: string } | null>();
    return (coord: AxialCoord) => {
      const k = hexKey(coord);
      if (cache.has(k)) return cache.get(k) ?? null;
      const key6 =
        activeResolution === 6
          ? k
          : hexKey(
              getEntityHexCoord(
                hexToImagePoint(coord, activeCfg, calibration),
                hexGridConfig,
                6,
                calibration,
              ),
            );
      const assigned = campaignMarkets.catchmentByHex6MiKey.get(key6);
      if (!assigned) {
        cache.set(k, null);
        return null;
      }
      const ev = campaignMarkets.bySettlementId.get(assigned.primarySettlementId);
      if (!ev) {
        cache.set(k, null);
        return null;
      }
      const fill =
        marketOverlayMetric === 'market_class'
          ? getMarketClassOverlayColor(ev.effectiveMarketClass)
          : getDmOverlayColor(ev.commodities[marketOverlayMetric].effectiveDm);
      const res = { fill };
      cache.set(k, res);
      return res;
    };
  }, [
    overlayMode,
    activeResolution,
    hexGridConfig,
    calibration,
    campaignMarkets,
    marketOverlayMetric,
  ]);

  const settlementMarketBadges = useMemo(() => {
    if (overlayMode !== 'market_dm' || !campaignMarkets) return undefined;
    const badges = new Map<string, { label: string; color: string }>();
    for (const [id, ev] of campaignMarkets.bySettlementId.entries()) {
      if (!ev.hasActiveMarket) continue;
      if (marketOverlayMetric === 'market_class') {
        badges.set(id, {
          label: `Cl.${ev.effectiveMarketClass}`,
          color: getMarketClassOverlayColor(ev.effectiveMarketClass),
        });
      } else {
        const dm = ev.commodities[marketOverlayMetric].effectiveDm;
        badges.set(id, {
          label: dm > 0 ? `+${dm}` : `${dm}`,
          color: getDmOverlayColor(dm),
        });
      }
    }
    return badges;
  }, [overlayMode, campaignMarkets, marketOverlayMetric]);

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

  const findMarker = useCallback((entity: WorldEntityRef) => {
    if (entity.kind === 'settlement') return settlements.find((s) => s.id === entity.id);
    if (entity.kind === 'mine') return mines.find((m) => m.id === entity.id);
    return features.find((f) => f.id === entity.id);
  }, [settlements, mines, features]);

  // Moving a marker through history or changing scale can change its containing hex.
  // Keep the hex for local edits in sync, even when the inspector is collapsed.
  const selectedMarker = useMemo(() => selectedMarkerRef && findMarker(selectedMarkerRef), [selectedMarkerRef, findMarker]);
  const selectedEntity = selectedMarker ? selectedMarkerRef : null;
  const markerKey = selectedMarker
    ? hexKey(getEntityHexCoord(selectedMarker, hexGridConfig, activeResolution, calibration)) : null;
  useLayoutEffect(() => {
    if (markerKey && !selectedHexKeys.has(markerKey)) setSelectedHexKeys(new Set([markerKey]));
  }, [markerKey, selectedHexKeys]);

  const selectedCoords = useMemo<AxialCoord[]>(() => {
    const coords: AxialCoord[] = [];
    for (const key of selectedHexKeys) {
      const parsed = parseHexKey(key);
      if (parsed) coords.push(parsed);
    }
    return coords;
  }, [selectedHexKeys]);

  const territoryInBrowser = task === 'territory' && browserVisible;
  const inspectSelection = territoryInBrowser || panel === 'inspector';
  const selectedViews = useMemo(
    () => inspectSelection ? selectedCoords.map((coord) =>
      resolveHexAtResolution(coord, activeResolution, hexLayers, hexGridConfig, calibration),
    ) : [],
    [inspectSelection, selectedCoords, activeResolution, hexLayers, hexGridConfig, calibration],
  );
  const selectionSummary = useMemo(
    () => summarizeHexRecords(selectedViews.map((view) => view.record)),
    [selectedViews],
  );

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
    () => (panel === 'clock' ? buildLiveWorldSnapshot() : null),
    [panel, buildLiveWorldSnapshot],
  );

  const buildCurrentCampaignDocument = useCallback((): CampaignDocument => {
    return {
      schemaVersion: CAMPAIGN_SCHEMA_VERSION,
      app: 'C1028',
      campaignName: campaignName.trim() || 'Arrat Campaign',
      updatedAt: new Date().toISOString(),
      mapReference: { ...savedMapReference },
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
      marketRules,
      marketState,
      tradeRoutes,
      hexRoads,
      campaignClock,
      simulationRules,
    };
  }, [
    campaignName,
    savedMapReference,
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
    marketRules,
    marketState,
    tradeRoutes,
    hexRoads,
    campaignClock,
    simulationRules,
  ]);

  const library = useMapLibrary(
    storage, startupLoad.failures.length ? null : startupLoad.revision, savedMapReference,
  );
  const { cancelWrite, opened, refresh, setAmbiguous, setChoice, initialChoice, adoptCurrentMap } = library;
  // A file left on screen from the previous campaign hasn't been chosen for
  // an import, even if its basename and dimensions happen to match.
  const needsMap = mapRefMatch.status === 'mismatch' ||
    (mapRefMatch.status === 'matched' && library.unresolved);
  const showMapNotice = (library.ambiguous || needsMap) && !mapMismatchDismissed && interactionMode === 'select';

  const autosave = useCampaignAutosave({
    enabled: !showStart,
    onSaved: library.onSaved,
    storage,
    initialFailures: startupLoad.failures,
    initialRevision: startupLoad.revision,
    initialStoredDocument:
      startupLoad.sourceKey === CAMPAIGN_STORAGE_KEY ? startupLoad.doc : null,
    buildDocument: buildCurrentCampaignDocument,
  });

  const handleDownloadUnreadableStorage = useCallback(() => {
    for (const key of CAMPAIGN_STORAGE_KEYS_IN_PRIORITY) {
      if (!startupLoad.failures.some((f) => f.key === key)) continue;
      let raw: string | null;
      try {
        raw = storage?.getItem(key) ?? null;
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
  }, [startupLoad.failures, storage]);

  useEffect(() => {
    if (!statusToast) return;
    const timer = window.setTimeout(() => setStatusToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [statusToast]);

  const invalidateGridDetection = useCallback(() => {
    requests.current.grid++;
    setIsDetectingGrid(false);
    setLastDetection(null);
    setDetectionError(null);
  }, []);

  const invalidateDetections = useCallback(() => {
    invalidateGridDetection();
    requests.current.settlements++;
    setIsRecognizingSettlements(false);
  }, [invalidateGridDetection]);

  const beginCampaignSession = useCallback((reference: CampaignMapReference | null) => {
    setShowStart(false);
    viewportRef.current?.cancelGesture();
    clearSectionRequest();
    requests.current.map++;
    setIsLoading(false);
    cancelWrite();
    setSessionMap(reference);
    setAmbiguous(false);
    if (reference) setChoice(null);
    invalidateDetections();
    setCalibrationPoints({ pointA: null, pointB: null });
    domainBrushRef.current = null;
    setSettlementScope({ kind: 'all' });
    setTerritoryAuditVisible(false);
    setTerritoryAuditAllowAdvancement(false);
    setCampaignSessionId((id) => id + 1);
  }, [clearSectionRequest, invalidateDetections, cancelWrite, setAmbiguous, setChoice]);

  // A file, a manual selection and an automatic match all compete for the
  // same raster. Only the newest request owns the loading indicator and URL.
  const loadMap = useCallback(async (
    source: File | LocalReferenceMapEntry | MapImageInfo,
    purpose:
      | 'open'
      | 'restore'
      | 'match-import'
      | { reattach: CampaignMapReference }
      | { openOrReattach: CampaignMapReference },
  ) => {
    const generation = ++requests.current.map;
    cancelWrite();
    invalidateDetections();
    setIsLoading(true);
    setErrorMessage(null);
    try {
      let loaded: LoadedMapImage;
      let file: File | undefined;
      if ('id' in source) {
        file = await readBrowserMap(source);
        if (generation !== requests.current.map) return;
        loaded = await decodeBrowserMap(file, source);
      } else if ('url' in source) {
        loaded = await loadImageFromUrl(source.url, source.name, 'local-reference');
      } else {
        file = source;
        loaded = await loadImageFromFile(source);
      }
      if (generation !== requests.current.map) {
        loaded.revoke?.();
        return;
      }
      const matchedReattachment =
        typeof purpose === 'object' &&
        'openOrReattach' in purpose &&
        evaluateMapReferenceMatch(purpose.openOrReattach, loaded).status === 'matched';
      if (typeof purpose === 'object' && 'reattach' in purpose) {
        const match = evaluateMapReferenceMatch(purpose.reattach, loaded);
        if (match.status !== 'matched') {
          loaded.revoke?.();
          throw new Error(
            `“${loaded.name}” (${loaded.width} × ${loaded.height}) does not match the saved map. ` +
            'Choose the original image, or use File → Open map image to replace the reference.',
          );
        }
        setStatusToast('Map reattached. Check the grid against the original landmarks.');
      } else if (matchedReattachment) {
        setStatusToast('Map reattached. Check the grid against the original landmarks.');
      }
      invalidateDetections();
      displayedMapRef.current.revoke?.();
      displayedMapRef.current = loaded;
      setMapImage(loaded);
      setShowStart(false);
      opened(loaded, file, 'id' in source ? source : undefined);
      setSelectedLocalUrl(!file && 'url' in source ? source.url : '');
      if (
        purpose === 'open' ||
        (typeof purpose === 'object' && 'openOrReattach' in purpose && !matchedReattachment)
      ) {
        setSavedMapReference({ fileName: loaded.name, width: loaded.width, height: loaded.height });
      } else if (purpose === 'match-import' && 'id' in source) {
        setStatusToast('Map matched by filename and dimensions. Check the grid alignment.');
      }
      setMapMismatchDismissed(false);
      lastCursorHudRef.current = { rx: null, ry: null, hexStr: null };
      if (cursorCoordsElRef.current) cursorCoordsElRef.current.textContent = 'Image px: —';
      if (cursorHexElRef.current) {
        cursorHexElRef.current.textContent = `Hex (${activeResolutionRef.current} mi): —`;
      }
    } catch (err) {
      if (generation === requests.current.map) {
        setErrorMessage(err instanceof Error ? err.message : 'Could not open map image.');
      }
    } finally {
      if (generation === requests.current.map) setIsLoading(false);
    }
  }, [invalidateDetections, cancelWrite, opened]);

  useEffect(() => {
    const pending = requests.current;
    return () => {
      pending.campaign++;
      pending.map++;
      pending.grid++;
      pending.settlements++;
      displayedMapRef.current.revoke?.();
    };
  }, []);

  // Resolve both catalogs once per session. A later manual choice or import
  // invalidates this generation, even while the catalog itself is still loading.
  useEffect(() => {
    let cancelled = false;
    const generation = requests.current.map;
    const catalog = refresh();
    void fetchLocalReferenceMaps().then(async (maps) => {
      if (cancelled) return;
      setLocalMaps(maps);
      if (!sessionMap || generation !== requests.current.map) return;
      if (!hasSavedMapReference(sessionMap)) {
        if (campaignSessionId === 0 && maps[0]) void loadMap(maps[0], 'open');
        return;
      }
      const cached = await catalog;
      if (cancelled || generation !== requests.current.map) return;
      const target = matchBrowserMap(
        sessionMap, cached ?? [], findMatchingLocalReferenceMap(maps, sessionMap),
        campaignSessionId === 0 ? initialChoice : null,
      );
      if (target === 'ambiguous') setAmbiguous(true);
      else if (target) void loadMap(target, campaignSessionId === 0 ? 'restore' : 'match-import');
    });
    return () => { cancelled = true; };
  }, [sessionMap, campaignSessionId, loadMap, refresh, initialChoice, setAmbiguous]);

  const handleOpenMap = useCallback((source: File | LocalReferenceMapEntry) => {
    // File → Open and the local folder picker explicitly replace the reference.
    requests.current.campaign++;
    return loadMap(source, 'open');
  }, [loadMap]);

  const openOrReattach = (source: File | MapImageInfo) => {
    requests.current.campaign++;
    // Drops and browser copies only have a basename. Keep the original portable
    // path on a match, including when a previously attached copy is reopened.
    return loadMap(source, { openOrReattach: savedMapReference });
  };

  const handleLoadCampaignFile = useCallback(
    async (file: File) => {
      const generation = ++requests.current.campaign;
      requests.current.map++;
      cancelWrite();
      setIsLoading(false);
      setErrorMessage(null);
      try {
        const text = await file.text();
        if (generation !== requests.current.campaign) return;
        const loaded = parseAndMigrateCampaignDocument(text);
        beginCampaignSession(loaded.mapReference);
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
            marketRules: sanitizeMarketRules(loaded.marketRules),
            marketState: sanitizeCampaignMarketState(
              loaded.marketState,
              new Set(loaded.settlements.map((s) => s.id)),
            ),
            tradeRoutes: sanitizeTradeRoutes(
              loaded.tradeRoutes,
              new Set(loaded.settlements.map((s) => s.id)),
            ),
            hexRoads: loaded.hexRoads,
            campaignClock: loaded.campaignClock,
          }),
        );
        setActiveDomainId(loaded.domains[0]?.id ?? null);
        setActiveRulerId(loaded.rulers[0]?.id ?? null);
        setSelectedHexKeys(new Set());
        setSelectedEntity(null);
        setSelectedTradeRouteId(null);
        setTradeRouteDraft({ mode: 'road', fromSettlementId: null, waypoints: [] });
        setInteractionMode('select');

        const counts = countEditedHexesAcrossLayers({
          hexes6mi: loaded.hexes6mi,
          hexes3mi: loaded.hexes3mi,
          hexes1mi: loaded.hexes1mi,
        });
        setStatusToast(
          `Loaded "${loaded.campaignName}" (${loaded.domains.length} domains, ${loaded.rulers.length} rulers, ${loaded.settlements.length} settlements, ${loaded.mines.length} mines, ${loaded.features.length} features, ${counts.total} hexes).`,
        );
      } catch (err) {
        if (generation !== requests.current.campaign) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to load campaign JSON file.',
        );
      }
    },
    [beginCampaignSession, cancelWrite],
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
    requests.current.campaign++;
    beginCampaignSession(null);
    adoptCurrentMap(mapImage.source);
    setErrorMessage(null);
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
        marketRules: createDefaultMarketRules(),
        marketState: createDefaultCampaignMarketState(),
        tradeRoutes: [],
        hexRoads: [],
        campaignClock: createDefaultCampaignClockState(),
      }),
    );
    setActiveDomainId(null);
    setActiveRulerId(null);
    setSelectedHexKeys(new Set());
    setSelectedEntity(null);
    setSelectedTradeRouteId(null);
    setTradeRouteDraft({ mode: 'road', fromSettlementId: null, waypoints: [] });
    setInteractionMode('select');
    setStatusToast('Cleared campaign hexes, domains, rulers, settlements, mines, and features.');
  }, [beginCampaignSession, adoptCurrentMap, mapImage.source, mapImage.name, mapImage.width, mapImage.height]);

  // -------------------------------------------------------------------------
  // Stage 12: Generative vs. Campaign Mode, dd-mm-yyyy Clock & Event Chronicle
  // -------------------------------------------------------------------------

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
      if (areCampaignDatesEqual(nextDate, prevClock.currentDate)) return prev;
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
        if (areCampaignDatesEqual(nextDate, prevClock.currentDate)) return prev;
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

        const { hexLayers: nextLayers, byDomain } = applyMonthlyRuralDeltas({
          territories: world.domainTerritories,
          hexLayers: world.hexLayers,
          baseConfig: hexGridConfig,
          calibration,
          demographicRules: world.demographicRules,
        }, payload.domainResults.map((dr) => ({
          domainId: dr.domainId, deltaFamilies: dr.finalRuralDelta,
        })));
        let totalAppliedRuralDelta = 0;
        let totalUnallocated = 0;
        for (const result of byDomain.values()) {
          totalAppliedRuralDelta += result.appliedDelta;
          totalUnallocated += Math.abs(result.unallocatedDelta);
        }

        const nextDomains = world.domains.map((d) =>
          domainMoraleById.has(d.id)
            ? { ...d, currentMoraleScore: domainMoraleById.get(d.id)! }
            : d,
        );
        const advanceShocks = Boolean(payload.marketTurnUpdate?.advanceSettlementShocks);
        const nextSettlements = world.settlements.map((s) => {
          let updated = s;
          if (cityMoraleById.has(s.id)) {
            updated = { ...updated, currentMoraleScore: cityMoraleById.get(s.id)! };
          }
          if (advanceShocks && updated.market?.shockState) {
            const nextShock = advanceSettlementShockStateByOneMonth(updated.market.shockState);
            const nextMarket = { ...updated.market, shockState: nextShock };
            updated = {
              ...updated,
              market: isSettlementMarketDataEmpty(nextMarket) ? undefined : nextMarket,
            };
          }
          return updated;
        });

        const prevMarketState = world.marketState ?? createDefaultCampaignMarketState();
        const nextMarketState = payload.marketTurnUpdate?.harvestRoll
          ? {
              ...prevMarketState,
              activeHarvest: payload.marketTurnUpdate.harvestRoll,
            }
          : prevMarketState;

        const summaryParts: string[] = payload.domainResults.slice(0, 6).map((dr) => {
          const meta = getMoraleLevelMeta(dr.finalMorale);
          const applied = byDomain.get(dr.domainId)?.appliedDelta ?? 0;
          const dSign = applied >= 0 ? '+' : '';
          return `${dr.domainName}: ${dr.finalMorale >= 0 ? '+' : ''}${dr.finalMorale} ${meta.label}, ${dSign}${applied.toLocaleString()} fam`;
        });
        if (payload.cityResults.length > 0) {
          summaryParts.push(
            ...payload.cityResults.slice(0, 4).map((cr) => {
              const meta = getMoraleLevelMeta(cr.finalMorale);
              return `City ${cr.settlementName}: ${cr.finalMorale >= 0 ? '+' : ''}${cr.finalMorale} ${meta.label}`;
            }),
          );
        }
        if (payload.marketTurnUpdate?.summaryNote) {
          summaryParts.push(payload.marketTurnUpdate.summaryNote);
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
        if (!areCampaignDatesEqual(nextDate, prevClock.currentDate) && prevClock.autoSnapshotOnMonthAdvance) {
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
            marketState: nextMarketState,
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
        }${prepared.totalAppliedRuralDelta.toLocaleString()} rural fam${
          prepared.totalUnallocated > 0 ? ` · ${prepared.totalUnallocated.toLocaleString()} absolute residual` : ''
        }${payload.marketTurnUpdate?.summaryNote ? ` · ${payload.marketTurnUpdate.summaryNote}` : ''}${!areCampaignDatesEqual(prepared.nextWorld.campaignClock.currentDate, curWorld.campaignClock.currentDate) ? '; advanced +1 month' : ''}).`,
      );
    },
    [hexGridConfig, calibration],
  );

  const handleUseCurrentMapAsReference = useCallback(() => {
    requests.current.campaign++;
    requests.current.map++;
    cancelWrite();
    adoptCurrentMap(mapImage.source);
    setIsLoading(false);
    setSavedMapReference({
      fileName: mapImage.source === 'sample' ? null : mapImage.name,
      width: mapImage.width,
      height: mapImage.height,
    });
    setMapMismatchDismissed(false);
  }, [mapImage.source, mapImage.name, mapImage.width, mapImage.height, cancelWrite, adoptCurrentMap]);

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

  const handleChangeMarketRules = useCallback((nextRules: MarketRulesConfig) => {
    setWorldHistory((prev) =>
      pushHistoryState(prev, {
        ...prev.present,
        marketRules: { ...nextRules },
      }),
    );
  }, []);

  const handleResetSettlementPrices = useCallback((settlementId: string) => {
    setWorldHistory((prev) => {
      const curState = prev.present.marketState ?? createDefaultCampaignMarketState();
      const nextNonce = (curState.priceResetNonceBySettlement[settlementId] ?? 0) + 1;
      return pushHistoryState(prev, {
        ...prev.present,
        marketState: {
          ...curState,
          priceResetNonceBySettlement: {
            ...curState.priceResetNonceBySettlement,
            [settlementId]: nextNonce,
          },
        },
      });
    });
    setStatusToast('Rerolled monthly 4d4 − 10 market prices for settlement.');
  }, []);

  const handleInitializeMarkets = useCallback((profiles: ReadonlyMap<string, MarketStartingProfile>) => {
    if (!profiles.size) return;
    setWorldHistory(prev => pushHistoryState(prev, {
      ...prev.present,
      settlements: prev.present.settlements.map(s => {
        const startingProfile = profiles.get(s.id);
        return startingProfile ? { ...s, market: { ...s.market, startingProfile } } : s;
      }),
      campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
        category: 'settlement',
        title: 'Initialized starting market DMs',
        details: `Reviewed JJ Step 7 inputs for ${profiles.size} markets`,
      }),
    }));
  }, []);

  const handleCreateTradeRoute = useCallback(
    (params: {
      fromSettlementId: string;
      toSettlementId: string;
      mode: TradeRouteMode;
      waypoints?: TradeRouteWaypoint[];
    }) => {
      const { fromSettlementId, toSettlementId, mode, waypoints = [] } = params;
      if (!fromSettlementId || !toSettlementId || fromSettlementId === toSettlementId) return;
      const fromS = settlements.find((s) => s.id === fromSettlementId);
      const toS = settlements.find((s) => s.id === toSettlementId);
      if (!fromS || !toS) return;
      const newId = createStableId('trt');
      const created = createDefaultTradeRouteRecord({
        id: newId,
        fromSettlementId,
        toSettlementId,
        mode,
        waypoints,
      });
      setWorldHistory((prev) =>
        pushHistoryState(prev, {
          ...prev.present,
          tradeRoutes: [...prev.present.tradeRoutes, created],
          campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
            category: 'settlement',
            title: `Trade ${TRADE_ROUTE_MODE_BY_ID[mode].label.toLowerCase()} added: ${fromS.name} ↔ ${toS.name}`,
          }),
        }),
      );
      setSelectedTradeRouteId(newId);
      setStatusToast(
        `Added ${TRADE_ROUTE_MODE_BY_ID[mode].label} trade route: ${fromS.name} ↔ ${toS.name}.`,
      );
    },
    [settlements],
  );

  const handleUpdateTradeRoute = useCallback(
    (routeId: string, patch: Partial<TradeRouteRecord>) => {
      setWorldHistory((prev) => {
        const existing = prev.present.tradeRoutes.find((r) => r.id === routeId);
        if (!existing) return prev;
        const nextRoute: TradeRouteRecord = { ...existing, ...patch };
        return pushHistoryState(prev, {
          ...prev.present,
          tradeRoutes: prev.present.tradeRoutes.map((r) => (r.id === routeId ? nextRoute : r)),
        });
      });
    },
    [],
  );

  const handleDeleteTradeRoute = useCallback((routeId: string) => {
    setWorldHistory((prev) => {
      const existing = prev.present.tradeRoutes.find((r) => r.id === routeId);
      if (!existing) return prev;
      return pushHistoryState(prev, {
        ...prev.present,
        tradeRoutes: prev.present.tradeRoutes.filter((r) => r.id !== routeId),
      });
    });
    setSelectedTradeRouteId((curr) => (curr === routeId ? null : curr));
  }, []);

  const handleFocusTradeRoute = useCallback(
    (routeId: string) => {
      const points = campaignMarkets?.tradeRoutesById.get(routeId)?.polyline
        ?? tradeRoutesRender?.routes.find(route => route.id === routeId)?.polyline;
      if (!points || points.length < 2) return;
      const midIdx = Math.floor(points.length / 2);
      const a = points[midIdx - 1]!;
      const b = points[midIdx]!;
      viewportRef.current?.focusImagePoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 0.72);
      setSelectedTradeRouteId(routeId);
    },
    [campaignMarkets, tradeRoutesRender],
  );

  const handleStartDrawTradeRoute = useCallback((mode: TradeRouteMode, byHex = false) => {
    viewportRef.current?.cancelGesture();
    setHexRoadBends([]);
    setTradeRouteDraft({ mode, fromSettlementId: null, waypoints: [] });
    setInteractionMode(byHex ? 'draw-hex-road' : 'draw-trade-route');
    setShowSettlements(true);
  }, []);

  const handleFinishHexRoad = () => {
    const mode = tradeRouteDraft.mode;
    if (hexRoadBends.length < 2 || (mode !== 'road' && mode !== 'trail')) return;
    const road: HexRoadRecord = {
      id: createStableId('road'), mode, resolution: activeResolution,
      hexes: traceHexRoad(hexRoadBends), isActive: true,
    };
    setWorldHistory(prev => pushHistoryState(prev, {
      ...prev.present,
      hexRoads: [...prev.present.hexRoads, road],
      campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
        category: 'territory',
        title: `${TRADE_ROUTE_MODE_BY_ID[mode].shortLabel} drawn across ${road.hexes.length} hexes (${activeResolution} mi grid)`,
      }),
    }));
    setSelectedTradeRouteId(road.id);
    setInteractionMode('select');
    setHexRoadBends([]);
  };

  const handleChangeHexRoad = (id: string, action: 'toggle' | 'delete') => {
    setWorldHistory(prev => pushHistoryState(prev, {
      ...prev.present,
      hexRoads: action === 'delete'
        ? prev.present.hexRoads.filter(road => road.id !== id)
        : prev.present.hexRoads.map(road => road.id === id ? { ...road, isActive: !road.isActive } : road),
    }));
    if (action === 'delete' && selectedTradeRouteId === id) setSelectedTradeRouteId(null);
  };

  const handleCancelDrawTradeRoute = useCallback(() => {
    setTradeRouteDraft((prev) => ({ ...prev, fromSettlementId: null, waypoints: [] }));
    setInteractionMode('select');
  }, []);

  const handleUndoTradeRouteWaypoint = useCallback(() => {
    setTradeRouteDraft((prev) => ({
      ...prev,
      waypoints: prev.waypoints.slice(0, -1),
    }));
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
    [],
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
    [],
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
    [],
  );

  const handleMapFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void handleOpenMap(file);
    event.target.value = '';
  };

  const handleReattach = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    requests.current.campaign++;
    void loadMap(file, { reattach: savedMapReference });
  };

  const handleTrySample = () => {
    // A pending file read or image decode must not replace the sample later.
    requests.current.campaign++;
    requests.current.map++;
    setIsLoading(false);
    setErrorMessage(null);
    setShowStart(false);
  };

  const handleCampaignFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void handleLoadCampaignFile(file);
    event.target.value = '';
  };

  const handleSelectLocalMapByUrl = useCallback(
    (url: string) => {
      const match = localMaps.find((entry) => entry.url === url);
      if (match) return handleOpenMap(match);
    },
    [localMaps, handleOpenMap],
  );

  const handleSelectLocalMap = (event: React.ChangeEvent<HTMLSelectElement>) => {
    void handleSelectLocalMapByUrl(event.target.value);
  };

  const handleSwitchResolution = useCallback((nextRes: HexResolutionMiles) => {
    if (nextRes === activeResolution) return;
    if (interactionMode === 'draw-hex-road' && hexRoadBends.length > 0) {
      setStatusToast('Finish or cancel the current road before changing grid size.');
      return;
    }
    viewportRef.current?.cancelGesture();
    setActiveResolution(nextRes);
    if (!selectedEntity) {
      setSelectedEntity(null);
      setSelectedHexKeys(new Set());
    }
  }, [activeResolution, selectedEntity, interactionMode, hexRoadBends]);

  const handleUpdateGridConfig = useCallback((patch: Partial<HexGridConfig>) => {
    if ('orientation' in patch || 'originX' in patch || 'originY' in patch) {
      invalidateGridDetection();
    }
    setHexGridConfig((prev) => ({ ...prev, ...patch, hexMiles: 6 }));
  }, [invalidateGridDetection]);

  const handleUpdateCalibration = useCallback((next: ScaleCalibration) => {
    invalidateGridDetection();
    setCalibration(next);
  }, [invalidateGridDetection]);

  const handleToggleGrid = useCallback(() => {
    setHexGridConfig((prev) => ({ ...prev, visible: !prev.visible }));
  }, []);

  const handleResetArratPreset = useCallback(() => {
    setHexGridConfig({ ...ARRAT_DEFAULT_HEX_GRID });
    setCalibration({ ...ARRAT_DEFAULT_CALIBRATION });
    setInteractionMode('select');
    setCalibrationPoints({ pointA: null, pointB: null });
    invalidateDetections();
  }, [invalidateDetections]);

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
    const generation = ++requests.current.grid;
    setIsDetectingGrid(true);
    setDetectionError(null);
    await new Promise((resolve) => window.setTimeout(resolve, 16));
    try {
      if (generation !== requests.current.grid) return;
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
      if (generation === requests.current.grid) setIsDetectingGrid(false);
    }
  }, [applyDetectionResult, mapImage]);

  const runPairedDetection = useCallback(
    async (partnerLoader: () => Promise<LoadedMapImage>) => {
      const generation = ++requests.current.grid;
      setIsDetectingGrid(true);
      setDetectionError(null);
      await new Promise((resolve) => window.setTimeout(resolve, 16));
      let partner: LoadedMapImage | null = null;
      try {
        if (generation !== requests.current.grid) return;
        partner = await partnerLoader();
        if (generation !== requests.current.grid) return;
        const result = detectHexGridFromPairedImages(
          mapImage.element,
          { width: mapImage.width, height: mapImage.height },
          partner.element,
          { width: partner.width, height: partner.height },
          6,
        );
        applyDetectionResult(result);
      } catch (err) {
        if (generation !== requests.current.grid) return;
        setDetectionError(
          err instanceof Error ? err.message : 'Paired hex grid detection failed.',
        );
      } finally {
        partner?.revoke?.();
        if (generation === requests.current.grid) setIsDetectingGrid(false);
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
    const generation = ++requests.current.settlements;
    setIsRecognizingSettlements(true);
    setErrorMessage(null);
    await new Promise((resolve) => window.setTimeout(resolve, 16));
    try {
      if (generation !== requests.current.settlements) return;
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

      const current = worldPresentRef.current.settlements;
      const merged = mergeRecognizedSettlements(current, result.candidates);
      if (merged.addedCount > 0) {
        setWorldHistory((prev) => {
          const next = prev.present.settlements === current
            ? merged
            : mergeRecognizedSettlements(prev.present.settlements, result.candidates);
          return next.addedCount
            ? pushHistoryState(prev, { ...prev.present, settlements: next.merged })
            : prev;
        });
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
      if (generation === requests.current.settlements) setIsRecognizingSettlements(false);
    }
  }, [mapImage]);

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
    handleToggleDrawer('inspector');
  }, [handleToggleDrawer]);

  const handleToggleDomainsShortcut = useCallback(() => {
    handleToggleDrawer('domains');
  }, [handleToggleDrawer]);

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
    if (panel === 'none' && !territoryInBrowser) setActiveDrawer('inspector');
  }, [panel, setActiveDrawer, territoryInBrowser]);

  const handleChangeTool = useCallback((mode: MapInteractionMode) => {
    viewportRef.current?.cancelGesture();
    setInteractionMode(mode);
    setCalibrationPoints({ pointA: null, pointB: null });
    if (mode !== 'draw-trade-route') {
      setTradeRouteDraft((prev) =>
        prev.fromSettlementId || prev.waypoints.length > 0
          ? { ...prev, fromSettlementId: null, waypoints: [] }
          : prev,
      );
    }
  }, []);

  const inspectMarker = useCallback((entity: WorldEntityRef, coord: AxialCoord) => {
    handleChangeTool('select');
    setSelectedEntity(entity);
    setSelectedHexKeys(new Set([hexKey(coord)]));
    setActiveDrawer('inspector');
  }, [handleChangeTool, setActiveDrawer]);

  const handleEntityClick = useCallback(
    (entity: WorldEntityRef) => {
      if (interactionMode === 'draw-trade-route') {
        if (entity.kind !== 'settlement') return;
        if (!tradeRouteDraft.fromSettlementId) {
          setTradeRouteDraft((prev) => ({
            ...prev,
            fromSettlementId: entity.id,
            waypoints: [],
          }));
          const origin = settlements.find((s) => s.id === entity.id);
          if (origin) {
            setStatusToast(
              `Route origin: ${origin.name}. Click map for waypoints or click destination settlement.`,
            );
          }
          return;
        }
        if (entity.id === tradeRouteDraft.fromSettlementId) return;
        handleCreateTradeRoute({
          fromSettlementId: tradeRouteDraft.fromSettlementId,
          toSettlementId: entity.id,
          mode: tradeRouteDraft.mode,
          waypoints: tradeRouteDraft.waypoints,
        });
        setTradeRouteDraft((prev) => ({ ...prev, fromSettlementId: null, waypoints: [] }));
        setInteractionMode('select');
        return;
      }
      const match = findMarker(entity);
      if (match) inspectMarker(entity, getEntityHexCoord(match, hexGridConfig, activeResolution, calibration));
    },
    [
      interactionMode,
      tradeRouteDraft,
      settlements,
      handleCreateTradeRoute,
      findMarker,
      inspectMarker,
      hexGridConfig,
      activeResolution,
      calibration,
    ],
  );

  const handleFocusEntity = useCallback(
    (entity: WorldEntityRef) => {
      const match = findMarker(entity);
      if (match) viewportRef.current?.focusImagePoint({ x: match.x, y: match.y }, 0.72);
    },
    [findMarker],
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

      const currentEntity = findMarker(entity);
      if (!currentEntity) return;

      const movedName = currentEntity.name;
      const prevCoordKey = hexKey(
        getEntityHexCoord(currentEntity, hexGridConfig, activeResolution, calibration),
      );

      setWorldHistory((prev) => {
        const next = moveWorldEntity(
          prev.present, entity, { x: nextX, y: nextY }, activeResolution, hexGridConfig, calibration,
        );
        return next === prev.present ? prev : pushHistoryState(prev, next);
      });

      const nextCoordKey = hexKey(nextCoord);
      inspectMarker(entity, nextCoord);
      if (movedName && prevCoordKey !== nextCoordKey) {
        setStatusToast(
          `Moved "${movedName}" to ${activeResolution}-mi Hex ${formatHexCoord(nextCoord)}.`,
        );
      }
    },
    [findMarker, inspectMarker, hexGridConfig, activeResolution, calibration],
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
      const firstCoord = selectedCoords[0];
      if (!firstCoord) return;
      const singleHex = selectedCoords.length === 1 ? hexKey(firstCoord) : null;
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
            coalesceKey: hexSelectionKey(activeResolution, selectedCoords),
          }),
        });
      });
    },
    [selectedCoords, activeResolution, hexGridConfig, calibration],
  );

  const handlePlaceEntity = useCallback(
    (placement: EntityPlacement, coord: AxialCoord) => {
      setWorldHistory((prev) =>
        pushHistoryState(prev, placeWorldEntity(prev.present, placement, activeResolution, coord)),
      );
      if (placement.kind === 'settlement') setShowSettlements(true);
      else if (placement.kind === 'mine') setShowMines(true);
      else setShowFeatures(true);
      inspectMarker({ kind: placement.kind, id: placement.record.id }, coord);
    },
    [activeResolution, inspectMarker],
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

      handlePlaceEntity({ kind: 'settlement', record: created }, coord);
    },
    [
      settlements,
      hexLayers,
      hexGridConfig,
      activeResolution,
      calibration,
      createSettlementRecordAtPoint,
      handlePlaceEntity,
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
          tradeRoutes: prev.present.tradeRoutes.filter(
            (r) => !removedIds.has(r.fromSettlementId) && !removedIds.has(r.toSettlementId),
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
    [],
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
          tradeRoutes: prev.present.tradeRoutes.filter(
            (r) => r.fromSettlementId !== id && r.toSettlementId !== id,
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
    [],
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
      handlePlaceEntity({ kind: 'mine', record: created }, coord);
      setStatusToast(`Added ${created.name} at ${activeResolution}-mi Hex ${formatHexCoord(coord)}.`);
    },
    [hexGridConfig, activeResolution, calibration, createMineRecordAtPoint, handlePlaceEntity],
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
    [],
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
    [],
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
      const existingCount = featureIndex(activeResolution, coord).length;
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

      handlePlaceEntity({ kind: 'feature', record: created }, coord);
    },
    [featureIndex, hexGridConfig, activeResolution, calibration, handlePlaceEntity],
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
          let item = items[i]!;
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
      const onlyNew = preparedNew.length === 1 ? preparedNew[0] : undefined;
      // Region and bulk generation must not take over a selection with a single result.
      if (onlyNew && selectedHexKeys.size === 1) {
        const coord = getEntityHexCoord(onlyNew, hexGridConfig, activeResolution, calibration);
        if (selectedHexKeys.has(hexKey(coord))) inspectMarker({ kind: 'feature', id: onlyNew.id }, coord);
      }
      setStatusToast(description);
    },
    [selectedHexKeys, hexGridConfig, activeResolution, calibration, inspectMarker],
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
      liegeDomainId?: string;
    }) => {
      const parentId = input.liegeDomainId;
      if (parentId && !worldPresentRef.current.domains.some((d) => d.id === parentId)) {
        setErrorMessage('The selected liege no longer exists. Choose a domain and try again.');
        return;
      }
      const created: DomainRecord = {
        id: createStableId('dom'),
        name: input.name.trim() || 'New Domain',
        kind: input.kind,
        customKindLabel: '',
        classification: input.classification,
        // A newly created vassal has no territory or fiscal families yet.
        ...resolveDomainTributePatch({
          existing: {},
          patch: { liegeDomainId: parentId ?? null },
          currentRrBenchmarkGp: 0,
          politicsRules: worldPresentRef.current.politicsRules,
        }),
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
            title: `${parentId ? 'Vassal' : 'Domain'} created: ${created.name}`,
            domainId: created.id,
          }),
        }),
      );
      viewportRef.current?.cancelGesture();
      setInteractionMode('select');
      setActiveDomainId(created.id);
      setActiveDrawer('domains', parentId ? 'domain-transfer-section' : 'domain-overview-section');
      setShowDomainBorders(true);
      setStatusToast(`Created domain "${created.name}".`);
    },
    [setActiveDrawer],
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
        const curNode = feudalRealmNetworkRef.current.byDomainId.get(id);
        const currentRrBenchmarkGp = curNode
          ? computeRrTributeGp(
              curNode.realmFiscalFamilies,
              prev.present.politicsRules.tributeRoundingMode,
            )
          : 0;
        const resolvedPatch = resolveDomainTributePatch({
          existing,
          patch,
          currentRrBenchmarkGp,
          politicsRules: prev.present.politicsRules,
        });
        const mergedForType = { ...existing, ...resolvedPatch };
        const effectivePatch: Partial<DomainRecord> =
          getEffectiveDomainType(mergedForType) === 'barbarian' &&
          mergedForType.classification !== 'outlands'
            ? { ...resolvedPatch, classification: 'outlands' }
            : resolvedPatch;
        const isFiscalOnly = Object.keys(effectivePatch).length === 1 && 'fiscal' in effectivePatch;
        const bits: string[] = [];
        if (
          'liegeDomainId' in effectivePatch &&
          effectivePatch.liegeDomainId !== (existing.liegeDomainId ?? null)
        ) {
          const liegeName = effectivePatch.liegeDomainId
            ? prev.present.domains.find((d) => d.id === effectivePatch.liegeDomainId)?.name ??
              effectivePatch.liegeDomainId
            : 'Independent Sovereign';
          bits.push(`Allegiance → ${liegeName}`);
          if (effectivePatch.tributeNeedsRenegotiation) {
            bits.push('Tribute reset (pending renegotiation)');
          }
        } else if (
          'tributeMode' in effectivePatch ||
          'customTributeGp' in effectivePatch ||
          'tributeNeedsRenegotiation' in effectivePatch
        ) {
          const nextMode = effectivePatch.tributeMode ?? existing.tributeMode ?? 'rr_formula';
          if (nextMode === 'exempt') {
            bits.push('Tribute → Exempt (0 gp/mo)');
          } else if (nextMode === 'custom_gp') {
            const nextGp = effectivePatch.customTributeGp ?? existing.customTributeGp ?? 0;
            bits.push(`Tribute → ${nextGp.toLocaleString()} gp/mo (negotiated)`);
          } else if ('tributeNeedsRenegotiation' in effectivePatch && !effectivePatch.tributeNeedsRenegotiation && existing.tributeNeedsRenegotiation) {
            bits.push('Tribute confirmed (RR estimate)');
          } else {
            bits.push('Tribute → RR estimate');
          }
        }
        if (
          'rulerId' in effectivePatch &&
          effectivePatch.rulerId !== (existing.rulerId ?? null)
        ) {
          const rulerName = effectivePatch.rulerId
            ? prev.present.rulers.find((r) => r.id === effectivePatch.rulerId)?.name ??
              effectivePatch.rulerId
            : 'Unassigned';
          bits.push(`Ruler → ${rulerName}`);
        }
        if (effectivePatch.domainType && effectivePatch.domainType !== existing.domainType) {
          bits.push(`Type → ${effectivePatch.domainType}`);
        }
        const changedFields = Object.keys(effectivePatch).sort().join(',');
        return pushHistoryState(prev, {
          ...prev.present,
          domains: prev.present.domains.map((d) => {
            if (d.id !== id) return d;
            const next: DomainRecord = { ...d, ...effectivePatch };
            if ('domainType' in effectivePatch && !('isDwarvenDomain' in effectivePatch)) {
              next.isDwarvenDomain = effectivePatch.domainType === 'dwarven' ? true : undefined;
            } else if ('isDwarvenDomain' in effectivePatch && !('domainType' in effectivePatch)) {
              if (effectivePatch.isDwarvenDomain) {
                next.domainType = 'dwarven';
              } else if (d.domainType === 'dwarven') {
                next.domainType = 'regular';
              }
            }
            const nextEffectiveType = getEffectiveDomainType(next);
            if (nextEffectiveType !== 'dwarven') {
              delete next.dwarvenVault;
            }
            if (nextEffectiveType !== 'elven') {
              delete next.hasNonElvenGarrison;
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
              : `Updated domain ${effectivePatch.name?.trim() || existing.name}`,
            details: bits.join(' · '),
            domainId: id,
            coalesceKey: isFiscalOnly ? `domain-fiscal:${id}` : `domain:${id}:${changedFields}`,
          }),
        });
      });
    },
    [],
  );

  const handleLockVassalTributes = useCallback((overlordDomainId?: string) => {
    const net = feudalRealmNetworkRef.current;
    const targetDomainIds = overlordDomainId
      ? net.byDomainId.get(overlordDomainId)?.allSubordinateDomainIds ?? []
      : undefined;
    const preview = lockFormulaVassalTributes({
      domains: worldPresentRef.current.domains,
      realmNetwork: net,
      targetDomainIds,
    });
    if (preview.lockedCount === 0) {
      setStatusToast('All vassals in scope already have locked or exempt tributes.');
      return;
    }
    const overlordName = overlordDomainId
      ? worldPresentRef.current.domains.find((d) => d.id === overlordDomainId)?.name ??
        overlordDomainId
      : null;
    setWorldHistory((prev) => {
      const result = lockFormulaVassalTributes({
        domains: prev.present.domains,
        realmNetwork: feudalRealmNetworkRef.current,
        targetDomainIds,
      });
      if (result.lockedCount === 0) return prev;
      return pushHistoryState(prev, {
        ...prev.present,
        domains: result.domains,
        campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
          category: 'politics',
          title: overlordName
            ? `Locked ${result.lockedCount} vassal tribute${result.lockedCount === 1 ? '' : 's'} in ${overlordName}`
            : `Locked ${result.lockedCount} vassal tribute${result.lockedCount === 1 ? '' : 's'} across campaign`,
          details: 'Snapshotted current RR p. 344 estimates into fixed negotiated tributes',
          domainId: overlordDomainId,
        }),
      });
    });
    setStatusToast(
      overlordName
        ? `Locked ${preview.lockedCount} vassal tribute${preview.lockedCount === 1 ? '' : 's'} in ${overlordName} at current RR estimates.`
        : `Locked ${preview.lockedCount} vassal tribute${preview.lockedCount === 1 ? '' : 's'} across the campaign at current RR estimates.`,
    );
  }, []);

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
    [hexGridConfig, calibration],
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
        if (precomputed.redistributionPlan.reason) setStatusToast(precomputed.redistributionPlan.reason);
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
            details: `Hex ${hexLabel} ${result.redistributionPlan.currentHexRawRural.toLocaleString()} → ${result.redistributionPlan.targetHexRawRural.toLocaleString()} fam · Domain ${result.redistributionPlan.fixedDomainRuralTotal.toLocaleString()} → ${bp.plannedRuralTotal.toLocaleString()} fam (${request.redistributionMode})`,
            domainId: domain.id,
            coalesceKey: `hex-redistribute:${domain.id}:${request.resolution}:${hexLabel}`,
          }),
        });
      });

      setStatusToast(
        `Set hex (${request.coord.q},${request.coord.r}) to ${Math.max(0, Math.round(request.targetHexRuralFamilies)).toLocaleString()} fam and redistributed remaining ${curDomain.name} rural families.`,
      );
    },
    [hexGridConfig, calibration],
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
    [hexGridConfig, calibration],
  );

  // Population profiles belong to the land. Only an explicit demographic
  // merge may flatten them, even if a single owner now holds both halves.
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
        return pushHistoryState(prev, {
          ...prev.present,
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
            `Skipped ${skippedCount} hex${skippedCount === 1 ? '' : 'es'} with domains disabled. Choose Allow domains in Territory or Auto-enable domains in Domains.`,
          );
        }
        return;
      }

      const stroke = domainBrushRef.current;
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

        const territoriesUnchanged =
          nextTerritories.length === prev.present.domainTerritories.length &&
          nextTerritories.every(
            (p, idx) =>
              p.id === prev.present.domainTerritories[idx]?.id &&
              p.domainId === prev.present.domainTerritories[idx]?.domainId,
          );
        if (territoriesUnchanged && nextLayers === prev.present.hexLayers) {
          return prev;
        }

        return commitTerritoryEdit(
          prev,
          { ...prev.present, hexLayers: nextLayers, domainTerritories: nextTerritories },
          'assign',
          domainId,
          stroke,
        );
      });

      setShowDomainBorders(true);
      if (skippedCount > 0) {
        setStatusToast(
          `Assigned ${eligibleTargets.length} piece${eligibleTargets.length === 1 ? '' : 's'} (skipped ${skippedCount} hex${skippedCount === 1 ? '' : 'es'} with domains disabled).`,
        );
      }
    },
    [
      hexLayers,
      hexGridConfig,
      calibration,
      autoEnableUncivilizedDomains,
    ],
  );

  const handleUnassignDomainTargets = useCallback(
    (targets: TerritoryTarget[], filterDomainId?: string) => {
      if (targets.length === 0) return;
      const stroke = domainBrushRef.current;
      setWorldHistory((prev) => {
        const nextTerritories = unassignTerritoryPieces(
          prev.present.domainTerritories,
          targets,
          filterDomainId,
        );
        const unchanged =
          nextTerritories.length === prev.present.domainTerritories.length &&
          nextTerritories.every(
            (p, idx) =>
              p.id === prev.present.domainTerritories[idx]?.id &&
              p.domainId === prev.present.domainTerritories[idx]?.domainId,
          );
        if (unchanged) return prev;
        return commitTerritoryEdit(
          prev,
          { ...prev.present, domainTerritories: nextTerritories },
          'unassign',
          filterDomainId,
          stroke,
        );
      });
    },
    [],
  );

  const handleDomainBrushStrokeStart = useCallback(() => {
    domainBrushRef.current = { baseline: worldPresentRef.current, eventId: createStableId('evt') };
  }, []);

  const handleDomainBrushStrokeEnd = useCallback(() => {
    domainBrushRef.current = null;
  }, []);

  const handlePaintDomainTargets = useCallback(
    (targets: TerritoryTarget[], action: 'assign' | 'unassign') => {
      if (action === 'assign') {
        if (!activeDomain) {
          setStatusToast('Create or select a domain before painting territory.');
          return;
        }
        handleAssignDomainTargets(activeDomain.id, targets);
      } else {
        handleUnassignDomainTargets(targets);
      }
    },
    [activeDomain, handleAssignDomainTargets, handleUnassignDomainTargets],
  );

  const handleFocusDomain = useCallback(
    (id: string) => {
      const summary = domainSummaries.get(id);
      if (!summary?.focusPoint) return;
      viewportRef.current?.focusImagePoint(summary.focusPoint, 0.55);
    },
    [domainSummaries],
  );

  const handleSelectDomain = useCallback((id: string | null) => {
    viewportRef.current?.cancelGesture();
    setInteractionMode((mode) => mode === 'paint-domain' || mode === 'erase-domain' ? 'select' : mode);
    setActiveDomainId(id);
  }, []);

  const handleFocusAuditDomain = useCallback(
    (id: string) => {
      handleSelectDomain(id);
      handleFocusDomain(id);
    },
    [handleSelectDomain, handleFocusDomain],
  );

  const handleVerifyTerritoryClassifications = useCallback(() => {
    setTerritoryAuditVisible(true);
  }, []);

  const handleFixTerritoryClassifications = useCallback(() => {
    const report = territoryAuditReport;
    if (!report) return;
    setTerritoryAuditVisible(true);
    if (!report.fixes.length) return;

    // Apply the same report shown in the overlay. Each button click is a
    // separate chronicle event, even for equal-sized batches on the same day.
    setWorldHistory((prev) => {
      const result = applyTerritoryClassificationFixes(prev.present.domains, report);
      if (!result.changedCount) return prev;
      const summaryDetails = result.changes
        .slice(0, 6)
        .map((c) => `${c.domainName}: ${c.from} → ${c.to}`)
        .join('; ');
      const suffix = result.changes.length > 6 ? ` (+${result.changes.length - 6} more)` : '';
      return pushHistoryState(prev, {
        ...prev.present,
        domains: result.domains,
        campaignClock: withCampaignAutoEvent(prev.present.campaignClock, {
          category: 'politics',
          title: `Fixed ${result.changedCount} territory classification${result.changedCount === 1 ? '' : 's'}`,
          details: `${summaryDetails}${suffix}`,
        }),
      });
    });
    setStatusToast(
      `Fixed ${report.mismatchCount} domain classification${report.mismatchCount === 1 ? '' : 's'}. Undo with Ctrl+Z.`,
    );
  }, [territoryAuditReport]);

  const handleFocusRealm = useCallback((rootId: string) => {
    const realms = overlayMode === 'political_realms' ? displayDomainGeometries
      : projectPoliticalMapGeometries({
          mode: 'political_realms', baseGeometries: domainGeometries,
          domains, rulers, realmNetwork: feudalRealmNetwork,
        });
    const point = realms.find((group) => group.domain.id === rootId)?.labelPoint;
    if (point) viewportRef.current?.focusImagePoint(point, 0.55);
  }, [overlayMode, displayDomainGeometries, domainGeometries, domains, rulers, feudalRealmNetwork]);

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
    [domainTerritories, activeResolution, setActiveDrawer],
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

  const handleOpenSettlementRoster = useCallback((scope?: SettlementScope) => {
    if (scope) setSettlementScope(scope);
    setActiveDrawer('settlements');
  }, [setActiveDrawer]);

  const handleSetDomainSeat = useCallback((domainId: string, seatSettlementId: string | null) => {
    handleUpdateDomain(domainId, { seatSettlementId });
  }, [handleUpdateDomain]);

  const handleOpenDomainsDrawer = useCallback((id?: string) => {
    if (id) handleSelectDomain(id);
    setActiveDrawer('domains', 'domain-overview-section');
  }, [setActiveDrawer, handleSelectDomain]);

  const handleOpenRulersDrawer = useCallback((rulerId?: string | null) => {
    if (rulerId) setActiveRulerId(rulerId);
    setActiveDrawer('rulers', rulerId ? 'ruler-attributes-section' : undefined);
  }, [setActiveDrawer]);

  const handleUndo = useCallback(() => {
    viewportRef.current?.cancelGesture();
    domainBrushRef.current = null;
    setWorldHistory((prev) => undoHistoryState(prev));
  }, []);

  const handleRedo = useCallback(() => {
    viewportRef.current?.cancelGesture();
    domainBrushRef.current = null;
    setWorldHistory((prev) => redoHistoryState(prev));
  }, []);

  const handleMapClick = useCallback(
    (imagePoint: Point) => {
      if (interactionMode === 'draw-hex-road') {
        const coord = imagePointToHex(imagePoint, gridConfigForResolution(hexGridConfig, activeResolution), calibration);
        setHexRoadBends(prev => hexCoordEquals(prev.at(-1), coord) ? prev : [...prev, coord]);
        return;
      }
      if (interactionMode === 'pick-origin') {
        handleUpdateGridConfig({
          visible: true,
          originX: Number(imagePoint.x.toFixed(1)),
          originY: Number(imagePoint.y.toFixed(1)),
        });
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
        handlePlaceEntity({ kind: 'settlement', record: created }, coord);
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
        handlePlaceEntity({ kind: 'feature', record: created }, coord);
        setStatusToast(
          `Placed geographical feature at ${activeResolution}-mi Hex ${formatHexCoord(coord)}.`,
        );
        return;
      }

      if (interactionMode === 'place-mine') {
        const created = createMineRecordAtPoint(imagePoint, 'iron');
        const coord = getEntityHexCoord(created, hexGridConfig, activeResolution, calibration);
        handlePlaceEntity({ kind: 'mine', record: created }, coord);
        setStatusToast(
          `Placed ${created.name} at ${activeResolution}-mi Hex ${formatHexCoord(coord)}.`,
        );
        return;
      }

      if (interactionMode === 'draw-trade-route' && tradeRouteDraft.fromSettlementId) {
        const pt: TradeRouteWaypoint = {
          x: Math.round(imagePoint.x * 10) / 10,
          y: Math.round(imagePoint.y * 10) / 10,
        };
        setTradeRouteDraft((prev) => ({
          ...prev,
          waypoints: [...prev.waypoints, pt],
        }));
      }
    },
    [
      interactionMode,
      tradeRouteDraft.fromSettlementId,
      handleUpdateGridConfig,
      handlePlaceEntity,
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
      setTradeRouteDraft((prev) =>
        prev.fromSettlementId || prev.waypoints.length > 0
          ? { ...prev, fromSettlementId: null, waypoints: [] }
          : prev,
      );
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
      void openOrReattach(file);
    }
  };

  const handleTransferLand = useCallback((domainId: string, targets: TerritoryTarget[]) => {
    handleChangeTool('select');
    handleAssignDomainTargets(domainId, targets);
    const name = domains.find((d) => d.id === domainId)?.name;
    setStatusToast(`Transferred ${targets.length} piece${targets.length === 1 ? '' : 's'} to ${name}.`);
  }, [domains, handleAssignDomainTargets, handleChangeTool]);

  function handleSwitchTask(next: Task) {
    if (next === task) return;
    handleChangeTool('select');
    switchTask(next);
    if ((next === 'review' || next === 'population') && !browserVisible && activeDrawer === 'none') {
      toggleBrowser();
    }
  }

  const pendingSummaryFocus = useRef(false);
  useLayoutEffect(() => {
    if (pendingSummaryFocus.current && browserVisible) {
      pendingSummaryFocus.current = false;
      focusSection(document.getElementById('planning-summary'));
    }
  }, [browserVisible]);

  function showSummary() {
    if (browserVisible) return focusSection(document.getElementById('planning-summary'));
    pendingSummaryFocus.current = true;
    toggleBrowser();
  }

  function showRulerLimits() {
    if (domainRuler) setActiveRulerId(domainRuler.id);
    setActiveDrawer('rulers', rulers.length ? 'ruler-authority-section' : undefined);
  }

  const handleZoomOut = useCallback(() => viewportRef.current?.zoomOut(), []);
  const handleZoomIn = useCallback(() => viewportRef.current?.zoomIn(), []);
  const handleFitToView = useCallback(() => viewportRef.current?.fitToView(), []);
  const handleResetActualSize = useCallback(() => viewportRef.current?.resetActualSize(), []);

  const isBrushActive =
    interactionMode === 'paint-select' || interactionMode === 'paint-deselect';

  const territoryControls = (
    <TerritoryControls
      activeResolution={activeResolution}
      singleHex={selectedViews.length === 1 ? selectedViews[0]!.record : null}
      summary={selectionSummary}
      onUpdateSelectedHexes={handleUpdateSelectedHexes}
    />
  );

  const workspace = (
    <div className="workspace">
      <aside
        id="campaign-browser"
        className="campaign-browser"
        hidden={!browserVisible}
        aria-label="Campaign browser"
      >
        <WorkspaceBrowser
          key={`${campaignSessionId}-${task}`}
          task={task}
          territoryControls={territoryInBrowser && territoryControls}
          taskSummary={(task === 'population' || task === 'review') && (
            <PlanningSummary
              review={task === 'review'}
              campaign={campaignClock.workspaceMode === 'campaign'}
              domains={domains}
              domain={activeDomain}
              network={feudalRealmNetwork}
              demographics={domainDemographics}
              region={regionalDemographics}
              ledger={activeLedger}
              morale={baseMoralePreview}
              ruler={domainRuler && rulerSummaries.get(domainRuler.id)}
              rulerName={domainRuler?.name}
              seatName={activeDomain?.seatSettlementId
                ? settlementIndex.get(activeDomain.seatSettlementId)?.settlement.name : undefined}
              unclaimed={unclaimedSettlements}
              selectedCount={selectedCoords.length}
              onSelect={handleSelectDomain}
              onOpen={setActiveDrawer}
              onRoster={(domainId) => handleOpenSettlementRoster(
                domainId ? { kind: 'direct', domainId } : { kind: 'unclaimed' },
              )}
              onRulerLimits={showRulerLimits}
            />
          )}
          activeDrawer={activeDrawer}
          onToggleDrawer={handleToggleDrawer}
          domains={domains}
          network={feudalRealmNetwork}
          domainSummaries={domainSummaries}
          rulers={rulers}
          directory={settlementDirectory}
          onScope={setSettlementScope}
          features={features}
          mines={mines}
          activeDomainId={activeDomainId}
          activeRulerId={activeRulerId}
          selectedEntity={selectedEntity}
          onOpenDomain={handleOpenDomainsDrawer}
          onOpenRuler={handleOpenRulersDrawer}
          onSelectEntity={handleEntityClick}
          onFocusDomain={handleFocusDomain}
          onFocusRealm={handleFocusRealm}
          onFocusEntity={handleFocusEntity}
        />
      </aside>

      <MapTools
        task={task}
        mode={interactionMode}
        onChangeTool={handleChangeTool}
        domainName={activeDomain?.name}
        hasLiege={!!activeDomain && !!feudalRealmNetwork.byDomainId.get(activeDomain.id)?.liegeDomainId}
        selectedHexCount={selectedHexKeys.size}
        onOpen={setActiveDrawer}
        onSummary={showSummary}
        onRulerLimits={showRulerLimits}
        onClearSelection={handleClearSelection}
      />

      <main className="map-stage">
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
          sampleOverlayTerritoryClassification={sampleOverlayTerritoryClassification}
          sampleOverlayMarket={sampleOverlayMarket}
          settlementMarketBadges={settlementMarketBadges}
          tradeRoutesRender={tradeRoutesRender}
          interactionMode={interactionMode}
          calibrationPoints={calibrationPoints}
          onScaleChange={setScale}
          onCursorChange={handleCursorChange}
          onHexClick={handleHexClick}
          onEntityClick={handleEntityClick}
          onEntityMove={handleEntityMove}
          onPaintHexes={handlePaintHexes}
          onSelectionStrokeEnd={() => {
            // Docking a panel mid-stroke would move the map under the pointer.
            if (panel === 'none' && !territoryInBrowser && selectedHexKeys.size) setActiveDrawer('inspector');
          }}
          onPaintDomainTargets={handlePaintDomainTargets}
          onDomainBrushStrokeStart={handleDomainBrushStrokeStart}
          onDomainBrushStrokeEnd={handleDomainBrushStrokeEnd}
          onClearSelection={handleClearSelection}
          onMapClick={handleMapClick}
          onToggleGridShortcut={handleToggleGrid}
          onModeShortcut={handleChangeTool}
          onToggleInspectorShortcut={handleToggleInspectorShortcut}
          onToggleDomainsShortcut={handleToggleDomainsShortcut}
          onUndoShortcut={handleUndo}
          onRedoShortcut={handleRedo}
          onEscapeShortcut={handleEscapeShortcut}
        />

        {overlayMode === 'territory_classification' && (
          <TerritoryClassificationOverlayBar
            auditVisible={territoryAuditVisible}
            allowAdvancement={territoryAuditAllowAdvancement}
            auditReport={territoryAuditReport}
            onToggleAllowAdvancement={setTerritoryAuditAllowAdvancement}
            onVerify={handleVerifyTerritoryClassifications}
            onFix={handleFixTerritoryClassifications}
            onDismissAudit={() => setTerritoryAuditVisible(false)}
            onFocusDomain={handleFocusAuditDomain}
          />
        )}

        {overlayMode === 'market_dm' && campaignMarkets && (
          <MarketOverlayBar
            metric={marketOverlayMetric}
            evaluation={campaignMarkets}
            settlements={settlements}
            marketRules={marketRules}
            campaignDate={campaignClock.currentDate}
            onInitializeMarkets={handleInitializeMarkets}
            onChangeMetric={setMarketOverlayMetric}
            dynamicMarketsEnabled={campaignMarkets?.mode === 'dynamic_production'}
            onToggleDynamicMarkets={(enabled) =>
              handleChangeMarketRules(setDynamicProduction(marketRules, enabled))
            }
          />
        )}

        {overlayMode === 'trade_routes' && campaignMarkets && (
          <TradeRoutesOverlayBar
            settlements={settlements}
            tradeRoutes={tradeRoutes}
            hexRoads={hexRoads}
            hexBendCount={interactionMode === 'draw-hex-road' ? hexRoadBends.length : null}
            onFinishHexRoad={handleFinishHexRoad}
            onChangeHexRoad={handleChangeHexRoad}
            evaluationsById={campaignMarkets.tradeRoutesById}
            marketRules={marketRules}
            isDrawing={interactionMode === 'draw-trade-route' || interactionMode === 'draw-hex-road'}
            draft={tradeRouteDraft}
            selectedRouteId={selectedTradeRouteId}
            commodityFilter={tradeRouteCommodityFilter}
            onChangeCommodityFilter={setTradeRouteCommodityFilter}
            onSelectRoute={setSelectedTradeRouteId}
            onStartDrawing={handleStartDrawTradeRoute}
            onChangeDraftMode={(mode) => setTradeRouteDraft((prev) => ({ ...prev, mode }))}
            onUndoWaypoint={interactionMode === 'draw-hex-road'
              ? () => setHexRoadBends(prev => prev.slice(0, -1)) : handleUndoTradeRouteWaypoint}
            onCancelDrawing={handleCancelDrawTradeRoute}
            onCreateQuickRoute={(params) => handleCreateTradeRoute(params)}
            onUpdateRoute={handleUpdateTradeRoute}
            onDeleteRoute={handleDeleteTradeRoute}
            onToggleDynamicFlows={(enabled) =>
              handleChangeMarketRules({
                ...marketRules,
                enableDynamicTradeFlows: enabled,
              })
            }
            onFocusRoute={handleFocusTradeRoute}
          />
        )}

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
                            : interactionMode === 'draw-hex-road'
                              ? `Draw by hex (${activeResolution} mi) · Click the start, bends and end. Skipped hexes fill in automatically.`
                            : interactionMode === 'draw-trade-route'
                              ? !tradeRouteDraft.fromSettlementId
                                ? `Draw Trade ${TRADE_ROUTE_MODE_BY_ID[tradeRouteDraft.mode].label}: Click the origin settlement on the map.`
                                : `Draw Trade ${TRADE_ROUTE_MODE_BY_ID[tradeRouteDraft.mode].label}: Click empty map to add waypoints (${tradeRouteDraft.waypoints.length}), or click destination settlement to finish.`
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

        {gridTooDenseToDraw && !showMapNotice && interactionMode === 'select' && (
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

        {showMapNotice && library.ambiguous && (
          <aside id="ambiguous-map-notice" className="floating-notice" role="status">
            <div className="floating-notice-text">
              Several maps match “{savedMapReference.fileName}”. Choose the original in Map Setup.
            </div>
            <button type="button" className="btn btn-xs" onClick={() => setActiveDrawer('setup')}>Choose map</button>
            <button type="button" className="btn-dismiss" aria-label="Dismiss map choice"
              onClick={() => setMapMismatchDismissed(true)}>×</button>
          </aside>
        )}

        {showMapNotice && !library.ambiguous && (
            <aside
              id="map-reference-mismatch-notice"
              className="floating-notice"
              role="status"
              aria-live="polite"
            >
              <div className="floating-notice-text">
                <strong>Expected campaign map:</strong>{' '}
                {savedMapReference.fileName
                  ? `"${savedMapReference.fileName}"`
                  : 'Original map'}
                {savedMapReference.width > 0 && savedMapReference.height > 0
                  ? ` (${savedMapReference.width} × ${savedMapReference.height})`
                  : ''}
                . Currently displaying <em>{mapImage.name}</em> (
                {mapImage.width} × {mapImage.height}). Reattach the original
                to keep the saved reference and grid alignment.
              </div>
              <button
                id="reopen-expected-map-btn"
                type="button"
                className="btn btn-xs"
                onClick={pickOriginal}
              >
                Reattach map…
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

        {!library.ambiguous && mapImage.source === 'sample' &&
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
                <strong>Sample reference sheet active.</strong> Drop your map image here or choose{' '}
                <em>File → Open map image</em>.
                {supportsLocalReferenceMaps() && (
                  <> For automatic loading, place it in <code>references/</code>.</>
                )}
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
      </main>

      <InspectorDock key={campaignSessionId} visible={activeDrawer !== 'none'}>
        {panel === 'settings' && (
          <CampaignSettingsPanel
            demographicRules={demographicRules}
            miningRules={miningRules}
            marketRules={marketRules}
            politicsRules={politicsRules}
            formulaVassalCount={
              domains.filter((d) => {
                const n = feudalRealmNetwork.byDomainId.get(d.id);
                return Boolean(n?.liegeDomainId) && n?.tributeMode === 'rr_formula';
              }).length
            }
            onLockAllVassalTributes={() => handleLockVassalTributes()}
            onChangeDemographicRules={handleChangeDemographicRules}
            onChangeMiningRules={handleChangeMiningRules}
            onChangeMarketRules={handleChangeMarketRules}
            onChangePoliticsRules={handleChangePoliticsRules}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'setup' && (
          <MapSetupPanel
            campaignName={campaignName}
            onChangeCampaignName={setCampaignName}
            mapImage={mapImage}
            library={library}
            reference={savedMapReference}
            onReattach={needsMap || library.ambiguous ? pickOriginal : undefined}
            onOpenBrowserMap={(info) => void openOrReattach(info)}
            onPairBrowserMap={(info) => void runPairedDetection(async () =>
              decodeBrowserMap(await readBrowserMap(info), info))}
            localMaps={localMaps}
            selectedLocalUrl={library.ambiguous ? '' : selectedLocalUrl}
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
            onUploadMapFile={(file) => void handleOpenMap(file)}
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
            onRequestLoadCampaign={pickCampaign}
            onResetCampaign={handleResetCampaign}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'settlements' && (
          <SettlementsPanel
            directory={settlementDirectory}
            onScope={setSettlementScope}
            onInspect={handleEntityClick}
            onSetSeat={handleSetDomainSeat}
            activeResolution={activeResolution}
            settlements={settlements}
            domains={domains}
            territories={domainTerritories}
            domainEconomies={domainEconomies}
            demographicRules={demographicRules}
            marketEvaluations={campaignMarkets?.bySettlementId}
            priceResetEnabled={marketRules.enablePriceReset}
            onResetSettlementPrices={handleResetSettlementPrices}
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
            onOpenDomain={handleOpenDomainsDrawer}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'grid' && (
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
            onChangeCalibration={handleUpdateCalibration}
            onChangeInteractionMode={setInteractionMode}
            onResetCalibrationPoints={() =>
              setCalibrationPoints({ pointA: null, pointB: null })
            }
            onResetArratPreset={handleResetArratPreset}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'clock' && liveWorldSnapshot && (
          <CampaignClockPanel
            sectionRequest={sectionRequest}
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
            onOpenDomain={handleOpenDomainsDrawer}
            onOpenMonthlyTurn={() => setActiveDrawer('monthly_turn')}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'monthly_turn' && (
          <MonthlyTurnPanel
            sectionRequest={sectionRequest}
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
            marketRules={marketRules}
            marketState={marketState}
            campaignMarkets={campaignMarkets}
            hexGridConfig={hexGridConfig}
            calibration={calibration}
            onChangeSimulationRules={setSimulationRules}
            onSwitchWorkspaceMode={handleSwitchWorkspaceMode}
            onApplyMonthlyTurn={handleApplyMonthlyTurn}
            onOpenDomain={handleOpenDomainsDrawer}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'rulers' && (
          <RulersPanel
            sectionRequest={sectionRequest}
            rulers={rulers}
            domains={domains}
            realmNetwork={feudalRealmNetwork}
            rulerSummaries={rulerSummaries}
            activeRulerId={activeRulerId}
            onSelectRuler={setActiveRulerId}
            onCreateRuler={handleCreateRuler}
            onUpdateRuler={handleUpdateRuler}
            onDeleteRuler={handleDeleteRuler}
            onOpenDomain={handleOpenDomainsDrawer}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'domains' && (
          <DomainsPanel
            baseMoralePreview={baseMoralePreview}
            onOpenRoster={handleOpenSettlementRoster}
            onInspect={handleEntityClick}
            onSetSeat={handleSetDomainSeat}
            sectionRequest={sectionRequest}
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
            selectedCoords={selectedCoords}
            canUndo={worldHistory.past.length > 0}
            canRedo={worldHistory.future.length > 0}
            onSelectDomain={handleSelectDomain}
            onCreateDomain={handleCreateDomain}
            onUpdateDomain={handleUpdateDomain}
            onLockRealmVassalTributes={handleLockVassalTributes}
            onDeleteDomain={handleDeleteDomain}
            onFocusDomain={handleFocusDomain}
            onFocusRealm={handleFocusRealm}
            onSelectDomainHexes={handleSelectDomainHexes}
            onTransferLand={handleTransferLand}
            onAssignSelectedHexesToDomain={handleAssignSelectedHexesToDomain}
            onApplyDomainBigBrush={handleApplyDomainBigBrush}
            onChangeDomainBrushShape={setDomainBrushShape}
            onToggleAutoEnableUncivilized={setAutoEnableUncivilizedDomains}
            onToggleShowDomainBorders={setShowDomainBorders}
            onChangeOverlayMode={setOverlayMode}
            onChangeInteractionMode={handleChangeTool}
            onOpenRulersDrawer={handleOpenRulersDrawer}
            onFocusEntity={handleFocusEntity}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {panel === 'inspector' && (
          <HexInspectorPanel
            sectionRequest={sectionRequest}
            settlementIndex={settlementIndex}
            onSetSeat={handleSetDomainSeat}
            onOpenRoster={handleOpenSettlementRoster}
            activeResolution={activeResolution}
            hexLayers={hexLayers}
            settlements={settlements}
            features={features}
            featureIndex={featureIndex}
            mines={mines}
            customFeatureTemplates={customFeatureTemplates}
            domains={domains}
            domainTerritories={domainTerritories}
            demographicRules={demographicRules}
            miningRules={miningRules}
            marketEvaluations={campaignMarkets?.bySettlementId}
            priceResetEnabled={marketRules.enablePriceReset}
            onResetSettlementPrices={handleResetSettlementPrices}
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
            resolvedViews={selectedViews}
            summary={selectionSummary}
            territoryControls={!territoryInBrowser && territoryControls}
            sampleTerritoryClassification={sampleOverlayTerritoryClassification}
            onOpenTerritoryClassMapMode={() => setOverlayMode('territory_classification')}
            canUndo={worldHistory.past.length > 0}
            canRedo={worldHistory.future.length > 0}
            onUpdateSelectedHexes={handleUpdateSelectedHexes}
            onRedistributeHexRuralWithinDomain={handleRedistributeHexRuralWithinDomain}
            onRedistributeSettlementUrbanWithinDomain={handleRedistributeSettlementUrbanWithinDomain}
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
            onSelectEntityFromDirectory={handleEntityClick}
            onFocusEntity={handleFocusEntity}
            onClearSelection={handleClearSelection}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onClose={() => setActiveDrawer('none')}
          />
        )}
      </InspectorDock>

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
    </div>
  );

  const editor = (
    <>
      <AppTopbar
        mapImage={mapImage}
        fileStatus={library.saving ? 'Saving map…' : library.active?.id ? 'Browser copy' : 'Memory only'}
        localMaps={localMaps}
        selectedLocalUrl={selectedLocalUrl}
        onSelectLocalMap={handleSelectLocalMap}
        onOpenMap={pickMap}
        onImport={pickCampaign}
        campaignClock={campaignClock}
        activeDrawer={activeDrawer}
        onToggleDrawer={handleToggleDrawer}
        onSwitchWorkspaceMode={handleSwitchWorkspaceMode}
        onAdvanceDays={handleAdvanceDays}
        onAdvanceMonths={handleAdvanceMonths}
        isLoading={isLoading}
        onSaveCampaignFile={handleSaveCampaignFile}
        canUndo={worldHistory.past.length > 0}
        canRedo={worldHistory.future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />
      <TaskStrip
        task={task}
        onSwitch={handleSwitchTask}
        browserVisible={browserVisible}
        onToggleBrowser={toggleBrowser}
        inspectorVisible={activeDrawer !== 'none'}
        onToggleInspector={toggleInspector}
      />

      <AutosaveBanner
        key={`autosave-${campaignSessionId}`}
        state={autosave.state}
        onExportJson={handleSaveCampaignFile}
        onLoadJson={pickCampaign}
        onRetry={autosave.retry}
        onOverwriteStorage={autosave.overwriteStorage}
        onDownloadUnreadable={handleDownloadUnreadableStorage}
        onReloadLatest={() => window.location.reload()}
      />

      {workspace}
      <div className="view-strip">
        <MapFooterHud
          cursorCoordsElRef={cursorCoordsElRef}
          cursorHexElRef={cursorHexElRef}
          activeResolution={activeResolution}
          pixelsPerMile={calibration.pixelsPerMile}
          domainCount={domains.length}
          settlementCount={settlements.length}
          mineCount={mines.length}
          featureCount={features.length}
          editedHexTotal={layerCounts.total}
        />

        <MapViewControls
          activeDrawer={activeDrawer}
          onToggleDrawer={handleToggleDrawer}
          activeResolution={activeResolution}
          onSwitchResolution={handleSwitchResolution}
          overlayMode={overlayMode}
          onChangeOverlayMode={setOverlayMode}
          gridVisible={hexGridConfig.visible}
          onToggleGrid={handleToggleGrid}
          scale={scale}
          onZoomOut={handleZoomOut}
          onZoomIn={handleZoomIn}
          onFitToView={handleFitToView}
          onResetActualSize={handleResetActualSize}
        />
      </div>
    </>
  );

  return (
    <div
      className="app-shell"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input ref={mapFileInputRef} id="map-file-input" type="file" accept="image/*"
        hidden onChange={handleMapFileInputChange} />
      <input ref={campaignFileInputRef} id="campaign-file-input" type="file" accept=".json,application/json"
        hidden onChange={handleCampaignFileInputChange} />
      <input ref={reattachInputRef} id="reattach-map-input" type="file" accept="image/*"
        hidden onChange={handleReattach} />
      {showStart ? (
        <CampaignStart
          sample={mapImage.element}
          error={errorMessage}
          loading={isLoading}
          canAutosave={autosave.state.kind === 'ok'}
          onOpenMap={pickMap}
          onImport={pickCampaign}
          onTrySample={handleTrySample}
        />
      ) : editor}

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
    </div>
  );
}

export default App;
