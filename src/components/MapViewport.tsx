import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  hexKey,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import { traceHexRoad } from '../campaign/hexRoads';
import type {
  CustomFeatureTemplate,
  GeoFeatureRecord,
  SettlementRecord,
} from '../campaign/worldEntities';
import type { MineRecord } from '../simulation/miningTypes';
import {
  computeHexMetrics,
  hexCoordEquals,
  hexToImagePoint,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import {
  hitTestWorldEntity,
  renderMapViewport,
  type CalibrationMeasureOverlay,
  type DomainBrushPreview,
  type DraggingEntityPreview,
  type HexOverlayDemographicResult,
  type HexOverlayMarketSample,
  type HexOverlayMode,
  type TradeRoutesRenderState,
  type WorldEntityRef,
} from '../map/canvasRenderer';
import {
  resolvePartSelectorForPoint,
  territoryPieceKey,
  type DomainBrushShape,
  type DomainRenderGeometry,
  type TerritoryTarget,
} from '../politics/domains';
import type { LoadedMapImage } from '../map/imageLoader';
import {
  ZOOM_BUTTON_FACTOR,
  centerImageAtScale,
  clampPan,
  computeZoomBounds,
  fitImageToViewport,
  isPointInsideImage,
  panViewport,
  preserveCenterOnResize,
  screenToImage,
  zoomByFactorAtPoint,
  type Point,
  type Size,
  type ViewportState,
} from '../map/viewport';

export type MapInteractionMode =
  | 'select'
  | 'paint-select'
  | 'paint-deselect'
  | 'paint-domain'
  | 'erase-domain'
  | 'pick-origin'
  | 'calibrate-scale'
  | 'place-settlement'
  | 'place-feature'
  | 'place-mine'
  | 'draw-hex-road'
  | 'draw-trade-route';

export interface MapViewportHandle {
  cancelGesture: () => void;
  fitToView: () => void;
  resetActualSize: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  focusImagePoint: (point: Point, minScale?: number) => void;
}

interface MapViewportProps {
  mapImage: LoadedMapImage;
  hexGridConfig: HexGridConfig;
  activeResolution: HexResolutionMiles;
  calibration: ScaleCalibration;
  overlayMode: HexOverlayMode;
  hexLayers: MultiscaleHexLayers;
  settlements: readonly SettlementRecord[];
  features: readonly GeoFeatureRecord[];
  mines?: readonly MineRecord[];
  customFeatureTemplates: readonly CustomFeatureTemplate[];
  domainGeometries: readonly DomainRenderGeometry[];
  showDomainBorders: boolean;
  activeDomainId: string | null;
  activeDomainColor: string;
  domainBrushShape: DomainBrushShape;
  showSettlements: boolean;
  showFeatures: boolean;
  showMines?: boolean;
  selectedEntity: WorldEntityRef | null;
  selectedHexKeys: ReadonlySet<string>;
  coarseHexesWithOverrides: ReadonlySet<string>;
  hexesWithMines?: ReadonlyMap<string, { count: number; totalFamilies: number; color: string }>;
  sampleOverlayDemographics?: (coord: AxialCoord) => HexOverlayDemographicResult | null;
  sampleOverlayEconomy?: (coord: AxialCoord) => import('../simulation/economyTypes').HexOverlayEconomyResult | null;
  sampleOverlayTerritoryClassification?: (
    coord: AxialCoord,
  ) => import('../politics/territoryClassification').HexOverlayTerritoryClassificationResult | null;
  sampleOverlayMarket?: (coord: AxialCoord) => HexOverlayMarketSample | null;
  settlementMarketBadges?: ReadonlyMap<string, { label: string; color: string }>;
  tradeRoutesRender?: TradeRoutesRenderState | null;
  interactionMode: MapInteractionMode;
  calibrationPoints: { pointA: Point | null; pointB: Point | null };
  onScaleChange: (scale: number) => void;
  onCursorChange: (point: Point | null, hex: AxialCoord | null) => void;
  onHexClick: (coord: AxialCoord, additive: boolean) => void;
  onEntityClick: (entity: WorldEntityRef) => void;
  onEntityMove: (entity: WorldEntityRef, nextImagePoint: Point) => void;
  onPaintHexes: (coords: AxialCoord[], action: 'add' | 'remove') => void;
  onSelectionStrokeEnd?: () => void;
  onPaintDomainTargets: (targets: TerritoryTarget[], action: 'assign' | 'unassign') => void;
  onDomainBrushStrokeStart?: () => void;
  onDomainBrushStrokeEnd?: () => void;
  onClearSelection: () => void;
  onMapClick: (imagePoint: Point) => void;
  onToggleGridShortcut: () => void;
  onModeShortcut: (mode: MapInteractionMode) => void;
  onToggleInspectorShortcut: () => void;
  onToggleDomainsShortcut: () => void;
  onUndoShortcut: () => void;
  onRedoShortcut: () => void;
  onEscapeShortcut: () => void;
}

const WHEEL_SENSITIVITY = 0.0018;
const PINCH_WHEEL_SENSITIVITY = 0.008;
const KEYBOARD_PAN_STEP = 64;
const KEYBOARD_PAN_FAST_STEP = 192;
const CLICK_DRAG_THRESHOLD_PX = 5;

function normalizeWheelDeltaY(event: WheelEvent): number {
  if (event.deltaMode === 1) return event.deltaY * 16;
  if (event.deltaMode === 2) return event.deltaY * 400;
  return event.deltaY;
}

function sampleHexesAlongSegment(
  fromImage: Point,
  toImage: Point,
  imageSize: Size,
  config: HexGridConfig,
  calibration: ScaleCalibration,
): AxialCoord[] {
  const { radiusPx } = computeHexMetrics(config.hexMiles, calibration.pixelsPerMile);
  const stepPx = Math.max(3, radiusPx * 0.35);
  const dist = Math.hypot(toImage.x - fromImage.x, toImage.y - fromImage.y);
  const steps = Math.max(1, Math.ceil(dist / stepPx));

  const seen = new Set<string>();
  const coords: AxialCoord[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt: Point = {
      x: fromImage.x + (toImage.x - fromImage.x) * t,
      y: fromImage.y + (toImage.y - fromImage.y) * t,
    };
    if (!isPointInsideImage(pt, imageSize)) continue;
    const coord = imagePointToHex(pt, config, calibration);
    const key = hexKey(coord);
    if (!seen.has(key)) {
      seen.add(key);
      coords.push(coord);
    }
  }
  return coords;
}

function sampleDomainTargetsAlongSegment(
  fromImage: Point,
  toImage: Point,
  imageSize: Size,
  resolution: HexResolutionMiles,
  brushShape: DomainBrushShape,
  config: HexGridConfig,
  calibration: ScaleCalibration,
): TerritoryTarget[] {
  const { radiusPx } = computeHexMetrics(config.hexMiles, calibration.pixelsPerMile);
  const stepPx = Math.max(3, radiusPx * 0.25);
  const dist = Math.hypot(toImage.x - fromImage.x, toImage.y - fromImage.y);
  const steps = Math.max(1, Math.ceil(dist / stepPx));

  const seen = new Set<string>();
  const targets: TerritoryTarget[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt: Point = {
      x: fromImage.x + (toImage.x - fromImage.x) * t,
      y: fromImage.y + (toImage.y - fromImage.y) * t,
    };
    if (!isPointInsideImage(pt, imageSize)) continue;
    const coord = imagePointToHex(pt, config, calibration);
    const part = resolvePartSelectorForPoint(pt, coord, brushShape, config, calibration);
    const key = territoryPieceKey(resolution, coord, part);
    if (!seen.has(key)) {
      seen.add(key);
      targets.push({ resolution, coord, part });
    }
  }
  return targets;
}

export const MapViewport = forwardRef<MapViewportHandle, MapViewportProps>(
  function MapViewport(
    {
      mapImage,
      hexGridConfig,
      activeResolution,
      calibration,
      overlayMode,
      hexLayers,
      settlements,
      features,
      mines = [],
      customFeatureTemplates,
      domainGeometries,
      showDomainBorders,
      activeDomainId,
      activeDomainColor,
      domainBrushShape,
      showSettlements,
      showFeatures,
      showMines = true,
      selectedEntity,
      selectedHexKeys,
      coarseHexesWithOverrides,
      hexesWithMines,
      sampleOverlayDemographics,
      sampleOverlayEconomy,
      sampleOverlayTerritoryClassification,
      sampleOverlayMarket,
      settlementMarketBadges,
      tradeRoutesRender,
      interactionMode,
      calibrationPoints,
      onScaleChange,
      onCursorChange,
      onHexClick,
      onEntityClick,
      onEntityMove,
      onPaintHexes,
      onSelectionStrokeEnd,
      onPaintDomainTargets,
      onDomainBrushStrokeStart,
      onDomainBrushStrokeEnd,
      onClearSelection,
      onMapClick,
      onToggleGridShortcut,
      onModeShortcut,
      onToggleInspectorShortcut,
      onToggleDomainsShortcut,
      onUndoShortcut,
      onRedoShortcut,
      onEscapeShortcut,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const viewportRef = useRef<ViewportState>({ offsetX: 0, offsetY: 0, scale: 1 });
    const sizeRef = useRef<Size>({ width: 0, height: 0 });
    const imageRef = useRef<LoadedMapImage>(mapImage);
    const prevImageDimsRef = useRef<Size | null>(null);
    const hexConfigRef = useRef<HexGridConfig>(hexGridConfig);
    const activeResolutionRef = useRef<HexResolutionMiles>(activeResolution);
    const calibrationRef = useRef<ScaleCalibration>(calibration);
    const overlayModeRef = useRef<HexOverlayMode>(overlayMode);
    const hexLayersRef = useRef<MultiscaleHexLayers>(hexLayers);
    const settlementsRef = useRef<readonly SettlementRecord[]>(settlements);
    const featuresRef = useRef<readonly GeoFeatureRecord[]>(features);
    const minesRef = useRef<readonly MineRecord[]>(mines);
    const customTemplatesRef = useRef<readonly CustomFeatureTemplate[]>(customFeatureTemplates);
    const domainGeometriesRef = useRef<readonly DomainRenderGeometry[]>(domainGeometries);
    const showDomainBordersRef = useRef<boolean>(showDomainBorders);
    const activeDomainIdRef = useRef<string | null>(activeDomainId);
    const activeDomainColorRef = useRef<string>(activeDomainColor);
    const domainBrushShapeRef = useRef<DomainBrushShape>(domainBrushShape);
    const showSettlementsRef = useRef<boolean>(showSettlements);
    const showFeaturesRef = useRef<boolean>(showFeatures);
    const showMinesRef = useRef<boolean>(showMines);
    const selectedEntityRef = useRef<WorldEntityRef | null>(selectedEntity);
    const selectedHexKeysRef = useRef<ReadonlySet<string>>(selectedHexKeys);
    const coarseOverridesRef = useRef<ReadonlySet<string>>(coarseHexesWithOverrides);
    const hexesWithMinesRef = useRef(hexesWithMines);
    const sampleOverlayDemographicsRef = useRef(sampleOverlayDemographics);
    const sampleOverlayEconomyRef = useRef(sampleOverlayEconomy);
    const sampleOverlayTerritoryClassificationRef = useRef(sampleOverlayTerritoryClassification);
    const sampleOverlayMarketRef = useRef(sampleOverlayMarket);
    const settlementMarketBadgesRef = useRef(settlementMarketBadges);
    const tradeRoutesRenderRef = useRef(tradeRoutesRender);
    const interactionModeRef = useRef<MapInteractionMode>(interactionMode);
    const calibrationPointsRef = useRef(calibrationPoints);

    const hoveredHexRef = useRef<AxialCoord | null>(null);
    const hoveredEntityRef = useRef<WorldEntityRef | null>(null);
    const draggingEntityRef = useRef<DraggingEntityPreview | null>(null);
    const cursorImagePointRef = useRef<Point | null>(null);
    const rafIdRef = useRef<number | null>(null);
    const activePointersRef = useRef<Map<number, Point>>(new Map());
    const spaceHeldRef = useRef<boolean>(false);
    const pointerDownOriginRef = useRef<{
      id: number;
      point: Point;
      moved: boolean;
      button: number;
      isBrushStroke: boolean;
      brushAction: 'add' | 'remove';
      isDomainBrushStroke: boolean;
      domainBrushAction: 'assign' | 'unassign';
      lastBrushImagePoint: Point | null;
      hitEntity: WorldEntityRef | null;
      entityOriginImagePoint: Point | null;
    } | null>(null);
    const lastPinchDistRef = useRef<number | null>(null);
    const lastPinchMidpointRef = useRef<Point | null>(null);
    const [isPanning, setIsPanning] = useState(false);
    const [isHoveringEntity, setIsHoveringEntity] = useState(false);
    const [isDraggingEntity, setIsDraggingEntity] = useState(false);

    useLayoutEffect(() => {
      imageRef.current = mapImage;
      hexConfigRef.current = hexGridConfig;
      activeResolutionRef.current = activeResolution;
      calibrationRef.current = calibration;
      overlayModeRef.current = overlayMode;
      hexLayersRef.current = hexLayers;
      settlementsRef.current = settlements;
      featuresRef.current = features;
      minesRef.current = mines;
      customTemplatesRef.current = customFeatureTemplates;
      domainGeometriesRef.current = domainGeometries;
      showDomainBordersRef.current = showDomainBorders;
      activeDomainIdRef.current = activeDomainId;
      activeDomainColorRef.current = activeDomainColor;
      domainBrushShapeRef.current = domainBrushShape;
      showSettlementsRef.current = showSettlements;
      showFeaturesRef.current = showFeatures;
      showMinesRef.current = showMines;
      selectedEntityRef.current = selectedEntity;
      selectedHexKeysRef.current = selectedHexKeys;
      coarseOverridesRef.current = coarseHexesWithOverrides;
      hexesWithMinesRef.current = hexesWithMines;
      sampleOverlayDemographicsRef.current = sampleOverlayDemographics;
      sampleOverlayEconomyRef.current = sampleOverlayEconomy;
      sampleOverlayTerritoryClassificationRef.current = sampleOverlayTerritoryClassification;
      sampleOverlayMarketRef.current = sampleOverlayMarket;
      settlementMarketBadgesRef.current = settlementMarketBadges;
      tradeRoutesRenderRef.current = tradeRoutesRender;
      interactionModeRef.current = interactionMode;
      calibrationPointsRef.current = calibrationPoints;
    });

    const getImageSize = useCallback((): Size => {
      return { width: imageRef.current.width, height: imageRef.current.height };
    }, []);

    const getActiveGridConfig = useCallback((): HexGridConfig => {
      return gridConfigForResolution(hexConfigRef.current, activeResolutionRef.current);
    }, []);

    const drawNow = useCallback(() => {
      rafIdRef.current = null;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const size = sizeRef.current;
      if (size.width <= 0 || size.height <= 0) return;

      const dpr = window.devicePixelRatio || 1;
      const targetPixelWidth = Math.max(1, Math.round(size.width * dpr));
      const targetPixelHeight = Math.max(1, Math.round(size.height * dpr));
      if (canvas.width !== targetPixelWidth || canvas.height !== targetPixelHeight) {
        canvas.width = targetPixelWidth;
        canvas.height = targetPixelHeight;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const mode = interactionModeRef.current;
      const calPts = calibrationPointsRef.current;
      let calibrationOverlay: CalibrationMeasureOverlay | null = null;
      if (mode === 'calibrate-scale' || calPts.pointA) {
        calibrationOverlay = {
          pointA: calPts.pointA,
          pointB: calPts.pointB,
          previewPoint:
            mode === 'calibrate-scale' && calPts.pointA && !calPts.pointB
              ? cursorImagePointRef.current
              : null,
          pixelsPerMile: calibrationRef.current.pixelsPerMile,
        };
      }

      const isDomainBrushMode = mode === 'paint-domain' || mode === 'erase-domain';
      let brushPreview: DomainBrushPreview | null = null;
      if (isDomainBrushMode && hoveredHexRef.current && cursorImagePointRef.current) {
        const part = resolvePartSelectorForPoint(
          cursorImagePointRef.current,
          hoveredHexRef.current,
          domainBrushShapeRef.current,
          getActiveGridConfig(),
          calibrationRef.current,
        );
        brushPreview = {
          coord: hoveredHexRef.current,
          part,
          color: activeDomainColorRef.current,
          isErase: mode === 'erase-domain',
        };
      }

      const showHoverHex =
        (hexConfigRef.current.visible ||
          mode === 'draw-hex-road' ||
          mode === 'paint-select' ||
          mode === 'paint-deselect' ||
          selectedHexKeysRef.current.size > 0 ||
          draggingEntityRef.current !== null) &&
        mode !== 'pick-origin' &&
        mode !== 'calibrate-scale' &&
        !isDomainBrushMode;

      const roads = tradeRoutesRenderRef.current;
      let draft = roads?.draft;
      if (draft && mode === 'draw-hex-road' && hoveredHexRef.current && draft.points.length) {
        const grid = getActiveGridConfig();
        const cal = calibrationRef.current;
        const last = imagePointToHex(draft.points.at(-1)!, grid, cal);
        const next = traceHexRoad([last, hoveredHexRef.current]).slice(1);
        draft = { ...draft, points: [...draft.points, ...next.map(coord => hexToImagePoint(coord, grid, cal))] };
      } else if (draft && mode === 'draw-trade-route') {
        draft = { ...draft, cursorPoint: cursorImagePointRef.current };
      }

      renderMapViewport({
        ctx,
        viewportSize: size,
        devicePixelRatio: dpr,
        image: imageRef.current.element,
        imageSize: getImageSize(),
        viewport: viewportRef.current,
        hexGrid: {
          config: hexConfigRef.current,
          activeResolution: activeResolutionRef.current,
          calibration: calibrationRef.current,
          hoveredHex: showHoverHex
            ? draggingEntityRef.current
              ? draggingEntityRef.current.targetHexCoord
              : hoveredHexRef.current
            : null,
          highlightOrigin: mode === 'pick-origin',
          overlayMode: overlayModeRef.current,
          hexLayers: hexLayersRef.current,
          selectedHexKeys: selectedHexKeysRef.current,
          coarseHexesWithOverrides: coarseOverridesRef.current,
          hexesWithMines: hexesWithMinesRef.current,
          sampleOverlayDemographics: sampleOverlayDemographicsRef.current,
          sampleOverlayEconomy: sampleOverlayEconomyRef.current,
          sampleOverlayTerritoryClassification: sampleOverlayTerritoryClassificationRef.current,
          sampleOverlayMarket: sampleOverlayMarketRef.current,
        },
        domains: {
          geometries: domainGeometriesRef.current,
          showBorders: showDomainBordersRef.current,
          activeDomainId: activeDomainIdRef.current,
          brushPreview,
        },
        tradeRoutes: roads ? { routes: roads.routes, draft: draft ?? null } : null,
        worldEntities: {
          settlements: settlementsRef.current,
          features: featuresRef.current,
          mines: minesRef.current,
          customFeatureTemplates: customTemplatesRef.current,
          showSettlements: showSettlementsRef.current,
          showFeatures: showFeaturesRef.current,
          showMines: showMinesRef.current,
          selectedEntity: selectedEntityRef.current,
          hoveredEntity: hoveredEntityRef.current,
          draggingEntity: draggingEntityRef.current,
          settlementMarketBadges: settlementMarketBadgesRef.current,
        },
        calibrationOverlay,
      });
    }, [getActiveGridConfig, getImageSize]);

    const scheduleRender = useCallback(() => {
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(drawNow);
      }
    }, [drawNow]);

    const applyViewport = useCallback(
      (next: ViewportState) => {
        const prevScale = viewportRef.current.scale;
        viewportRef.current = next;
        if (Math.abs(next.scale - prevScale) > 1e-6) {
          onScaleChange(next.scale);
        }
        scheduleRender();
      },
      [onScaleChange, scheduleRender],
    );

    const fitToView = useCallback(() => {
      const size = sizeRef.current;
      if (size.width <= 0 || size.height <= 0) return;
      const fitted = fitImageToViewport(size, getImageSize());
      viewportRef.current = fitted;
      onScaleChange(fitted.scale);
      scheduleRender();
    }, [getImageSize, onScaleChange, scheduleRender]);

    const resetActualSize = useCallback(() => {
      const size = sizeRef.current;
      if (size.width <= 0 || size.height <= 0) return;
      const imageSize = getImageSize();
      const bounds = computeZoomBounds(size, imageSize);
      const centered = centerImageAtScale(size, imageSize, 1, bounds);
      viewportRef.current = centered;
      onScaleChange(centered.scale);
      scheduleRender();
    }, [getImageSize, onScaleChange, scheduleRender]);

    const zoomByCenter = useCallback(
      (factor: number) => {
        const size = sizeRef.current;
        if (size.width <= 0 || size.height <= 0) return;
        const imageSize = getImageSize();
        const bounds = computeZoomBounds(size, imageSize);
        const center: Point = { x: size.width / 2, y: size.height / 2 };
        applyViewport(
          zoomByFactorAtPoint(viewportRef.current, factor, center, bounds, size, imageSize),
        );
      },
      [applyViewport, getImageSize],
    );

    const focusImagePoint = useCallback(
      (point: Point, minScale = 0.7) => {
        const size = sizeRef.current;
        if (size.width <= 0 || size.height <= 0) return;
        const imageSize = getImageSize();
        const bounds = computeZoomBounds(size, imageSize);
        const targetScale = Math.min(
          bounds.maxScale,
          Math.max(bounds.minScale, Math.max(viewportRef.current.scale, minScale)),
        );
        const next = clampPan(
          {
            scale: targetScale,
            offsetX: size.width / 2 - point.x * targetScale,
            offsetY: size.height / 2 - point.y * targetScale,
          },
          size,
          imageSize,
        );
        applyViewport(next);
      },
      [applyViewport, getImageSize],
    );

    const cancelGesture = useCallback(() => {
      const origin = pointerDownOriginRef.current;
      pointerDownOriginRef.current = null;
      if (origin?.isDomainBrushStroke) onDomainBrushStrokeEnd?.();
      draggingEntityRef.current = null;
      lastPinchDistRef.current = null;
      lastPinchMidpointRef.current = null;
      const canvas = canvasRef.current;
      for (const id of activePointersRef.current.keys()) {
        if (canvas?.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      }
      activePointersRef.current.clear();
      setIsPanning(false);
      setIsDraggingEntity(false);
      scheduleRender();
    }, [onDomainBrushStrokeEnd, scheduleRender]);

    useImperativeHandle(
      ref,
      () => ({
        cancelGesture,
        fitToView,
        resetActualSize,
        zoomIn: () => zoomByCenter(ZOOM_BUTTON_FACTOR),
        zoomOut: () => zoomByCenter(1 / ZOOM_BUTTON_FACTOR),
        focusImagePoint,
      }),
      [cancelGesture, fitToView, resetActualSize, zoomByCenter, focusImagePoint],
    );

    useEffect(() => {
      const prev = prevImageDimsRef.current;
      const sameDims =
        prev !== null && prev.width === mapImage.width && prev.height === mapImage.height;
      prevImageDimsRef.current = { width: mapImage.width, height: mapImage.height };

      if (sizeRef.current.width > 0 && sizeRef.current.height > 0) {
        if (sameDims) scheduleRender();
        else fitToView();
      }
    }, [mapImage.id, mapImage.width, mapImage.height, fitToView, scheduleRender]);

    // Reset hovered hex on resolution change and redraw
    useEffect(() => {
      hoveredHexRef.current = null;
      scheduleRender();
    }, [activeResolution, scheduleRender]);

    useEffect(() => {
      scheduleRender();
    }, [
      hexGridConfig,
      calibration,
      overlayMode,
      hexLayers,
      settlements,
      features,
      mines,
      customFeatureTemplates,
      domainGeometries,
      showDomainBorders,
      activeDomainId,
      activeDomainColor,
      domainBrushShape,
      showSettlements,
      showFeatures,
      showMines,
      selectedEntity,
      selectedHexKeys,
      coarseHexesWithOverrides,
      hexesWithMines,
      sampleOverlayDemographics,
      sampleOverlayEconomy,
      sampleOverlayTerritoryClassification,
      sampleOverlayMarket,
      settlementMarketBadges,
      tradeRoutesRender,
      interactionMode,
      calibrationPoints,
      scheduleRender,
    ]);

    const updateCursorTracking = useCallback(
      (localPoint: Point | null) => {
        if (!localPoint) {
          const hadHover =
            hoveredHexRef.current !== null ||
            cursorImagePointRef.current !== null ||
            hoveredEntityRef.current !== null;
          cursorImagePointRef.current = null;
          hoveredHexRef.current = null;
          hoveredEntityRef.current = null;
          setIsHoveringEntity(false);
          onCursorChange(null, null);
          if (hadHover) scheduleRender();
          return;
        }

        const imagePoint = screenToImage(localPoint, viewportRef.current);
        const imageSize = getImageSize();
        if (!isPointInsideImage(imagePoint, imageSize)) {
          const hadHover =
            hoveredHexRef.current !== null ||
            cursorImagePointRef.current !== null ||
            hoveredEntityRef.current !== null;
          cursorImagePointRef.current = null;
          hoveredHexRef.current = null;
          hoveredEntityRef.current = null;
          setIsHoveringEntity(false);
          onCursorChange(null, null);
          if (hadHover) scheduleRender();
          return;
        }

        cursorImagePointRef.current = imagePoint;
        const nextHex = imagePointToHex(
          imagePoint,
          getActiveGridConfig(),
          calibrationRef.current,
        );
        const hexChanged = !hexCoordEquals(hoveredHexRef.current, nextHex);
        hoveredHexRef.current = nextHex;

        const nextHitEntity =
          interactionModeRef.current === 'select' && !draggingEntityRef.current
            ? hitTestWorldEntity(
                localPoint,
                viewportRef.current,
                settlementsRef.current,
                featuresRef.current,
                {
                  showSettlements: showSettlementsRef.current,
                  showFeatures: showFeaturesRef.current,
                  mines: minesRef.current,
                  showMines: showMinesRef.current,
                },
              )
            : null;
        const prevHit = hoveredEntityRef.current;
        const entityChanged =
          prevHit?.kind !== nextHitEntity?.kind || prevHit?.id !== nextHitEntity?.id;
        hoveredEntityRef.current = nextHitEntity;
        if (entityChanged) {
          setIsHoveringEntity(nextHitEntity !== null);
        }

        onCursorChange(imagePoint, nextHex);

        const isDomainBrushMode =
          interactionModeRef.current === 'paint-domain' ||
          interactionModeRef.current === 'erase-domain';
        if (
          hexChanged ||
          entityChanged ||
          isDomainBrushMode ||
          (interactionModeRef.current === 'draw-trade-route' &&
            Boolean(tradeRoutesRenderRef.current?.draft)) ||
          (interactionModeRef.current === 'calibrate-scale' &&
            calibrationPointsRef.current.pointA &&
            !calibrationPointsRef.current.pointB)
        ) {
          scheduleRender();
        }
      },
      [getActiveGridConfig, getImageSize, onCursorChange, scheduleRender],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const handleResize = () => {
        const rect = container.getBoundingClientRect();
        const nextSize: Size = { width: rect.width, height: rect.height };
        if (nextSize.width <= 0 || nextSize.height <= 0) return;

        const prevSize = sizeRef.current;
        sizeRef.current = nextSize;

        if (prevSize.width <= 0 || prevSize.height <= 0) {
          const fitted = fitImageToViewport(nextSize, getImageSize());
          viewportRef.current = fitted;
          onScaleChange(fitted.scale);
        } else {
          viewportRef.current = preserveCenterOnResize(
            viewportRef.current,
            prevSize,
            nextSize,
            getImageSize(),
          );
          onScaleChange(viewportRef.current.scale);
        }
        scheduleRender();
      };

      handleResize();
      const observer = new ResizeObserver(handleResize);
      observer.observe(container);
      window.addEventListener('resize', handleResize);

      return () => {
        observer.disconnect();
        window.removeEventListener('resize', handleResize);
        if (rafIdRef.current !== null) {
          window.cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
      };
    }, [getImageSize, onScaleChange, scheduleRender]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const handleWheel = (event: WheelEvent) => {
        event.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const anchor: Point = {
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        };

        const deltaY = normalizeWheelDeltaY(event);
        const sensitivity = event.ctrlKey ? PINCH_WHEEL_SENSITIVITY : WHEEL_SENSITIVITY;
        const factor = Math.exp(-deltaY * sensitivity);

        const size = sizeRef.current;
        if (size.width <= 0 || size.height <= 0) return;
        const imageSize = getImageSize();
        const bounds = computeZoomBounds(size, imageSize);
        const next = zoomByFactorAtPoint(
          viewportRef.current,
          factor,
          anchor,
          bounds,
          size,
          imageSize,
        );
        applyViewport(next);
        updateCursorTracking(anchor);
      };

      canvas.addEventListener('wheel', handleWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', handleWheel);
    }, [applyViewport, getImageSize, updateCursorTracking]);

    const onDomainBrushStrokeEndRef = useRef(onDomainBrushStrokeEnd);
    useLayoutEffect(() => {
      onDomainBrushStrokeEndRef.current = onDomainBrushStrokeEnd;
    });

    useEffect(() => {
      const origin = pointerDownOriginRef.current;
      if (!origin) return;
      if (
        origin.isDomainBrushStroke &&
        interactionMode !== 'paint-domain' &&
        interactionMode !== 'erase-domain'
      ) {
        origin.isDomainBrushStroke = false;
        origin.moved = true;
        onDomainBrushStrokeEndRef.current?.();
      }
      if (
        origin.isBrushStroke &&
        interactionMode !== 'paint-select' &&
        interactionMode !== 'paint-deselect'
      ) {
        origin.isBrushStroke = false;
        origin.moved = true;
      }
    }, [interactionMode]);

    useEffect(() => {
      return () => {
        if (pointerDownOriginRef.current?.isDomainBrushStroke) {
          pointerDownOriginRef.current.isDomainBrushStroke = false;
          onDomainBrushStrokeEndRef.current?.();
        }
      };
    }, []);

    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.defaultPrevented) return;
        const target = event.target instanceof HTMLElement ? event.target : null;
        const isTyping =
          target !== null &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable);

        if ((event.ctrlKey || event.metaKey) && !isTyping) {
          const lower = event.key.toLowerCase();
          if (lower === 'z' && !event.shiftKey) {
            event.preventDefault();
            onUndoShortcut();
            return;
          }
          if (lower === 'y' || (lower === 'z' && event.shiftKey)) {
            event.preventDefault();
            onRedoShortcut();
            return;
          }
        }

        if (isTyping || event.ctrlKey || event.metaKey || event.altKey) {
          return;
        }

        if (event.code === 'Space') {
          const isInteractiveControl =
            target !== null &&
            (target.tagName === 'BUTTON' ||
              target.tagName === 'A' ||
              target.tagName === 'SUMMARY' ||
              target.getAttribute('role') === 'button');
          if (isInteractiveControl) {
            return;
          }
          event.preventDefault();
          spaceHeldRef.current = true;
          return;
        }

        const step = event.shiftKey ? KEYBOARD_PAN_FAST_STEP : KEYBOARD_PAN_STEP;
        switch (event.key) {
          case '+':
          case '=':
            event.preventDefault();
            zoomByCenter(ZOOM_BUTTON_FACTOR);
            break;
          case '-':
          case '_':
            event.preventDefault();
            zoomByCenter(1 / ZOOM_BUTTON_FACTOR);
            break;
          case '0':
          case 'f':
          case 'F':
            event.preventDefault();
            fitToView();
            break;
          case '1':
            event.preventDefault();
            resetActualSize();
            break;
          case 'g':
          case 'G':
            event.preventDefault();
            onToggleGridShortcut();
            break;
          case 'v':
          case 'V':
            event.preventDefault();
            onModeShortcut('select');
            break;
          case 'b':
          case 'B':
            event.preventDefault();
            onModeShortcut('paint-select');
            break;
          case 'i':
          case 'I':
            event.preventDefault();
            onToggleInspectorShortcut();
            break;
          case 'd':
          case 'D':
            event.preventDefault();
            onToggleDomainsShortcut();
            break;
          case 'Escape':
            // Let the browser dismiss the open File menu without also clearing a selection.
            if (document.querySelector(':popover-open')) return;
            onEscapeShortcut();
            break;
          case 'ArrowLeft':
            if (target?.getAttribute('role') === 'radio') return;
            event.preventDefault();
            applyViewport(
              panViewport(viewportRef.current, step, 0, sizeRef.current, getImageSize()),
            );
            break;
          case 'ArrowRight':
            if (target?.getAttribute('role') === 'radio') return;
            event.preventDefault();
            applyViewport(
              panViewport(viewportRef.current, -step, 0, sizeRef.current, getImageSize()),
            );
            break;
          case 'ArrowUp':
            if (target?.getAttribute('role') === 'radio') return;
            event.preventDefault();
            applyViewport(
              panViewport(viewportRef.current, 0, step, sizeRef.current, getImageSize()),
            );
            break;
          case 'ArrowDown':
            if (target?.getAttribute('role') === 'radio') return;
            event.preventDefault();
            applyViewport(
              panViewport(viewportRef.current, 0, -step, sizeRef.current, getImageSize()),
            );
            break;
          default:
            break;
        }
      };

      const handleKeyUp = (event: KeyboardEvent) => {
        if (event.code === 'Space') {
          spaceHeldRef.current = false;
        }
      };

      const handleWindowBlur = () => {
        spaceHeldRef.current = false;
        if (activePointersRef.current.size === 0) {
          setIsPanning(false);
        }
      };

      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);
      window.addEventListener('blur', handleWindowBlur);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('blur', handleWindowBlur);
      };
    }, [
      applyViewport,
      fitToView,
      getImageSize,
      onEscapeShortcut,
      onModeShortcut,
      onRedoShortcut,
      onToggleDomainsShortcut,
      onToggleGridShortcut,
      onToggleInspectorShortcut,
      onUndoShortcut,
      resetActualSize,
      zoomByCenter,
    ]);

    const getLocalPoint = (
      event:
        | React.PointerEvent<HTMLCanvasElement>
        | React.MouseEvent<HTMLCanvasElement>,
    ): Point => {
      const rect = event.currentTarget.getBoundingClientRect();
      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    };

    const findEntityOrigin = (entity: WorldEntityRef): Point | null => {
      if (entity.kind === 'settlement') {
        const match = settlementsRef.current.find((s) => s.id === entity.id);
        return match ? { x: match.x, y: match.y } : null;
      }
      if (entity.kind === 'mine') {
        const match = minesRef.current.find((m) => m.id === entity.id);
        return match ? { x: match.x, y: match.y } : null;
      }
      const match = featuresRef.current.find((f) => f.id === entity.id);
      return match ? { x: match.x, y: match.y } : null;
    };

    const clampImagePoint = (pt: Point): Point => {
      const img = getImageSize();
      return {
        x: Math.round(Math.min(Math.max(0, pt.x), Math.max(0, img.width)) * 10) / 10,
        y: Math.round(Math.min(Math.max(0, pt.y), Math.max(0, img.height)) * 10) / 10,
      };
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) {
        return;
      }
      event.preventDefault();
      // Blur any active drawer input/button by focusing the map canvas (H-15)
      if (document.activeElement !== event.currentTarget) {
        event.currentTarget.focus({ preventScroll: true });
      }
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failures on detached or synthetic pointer events
      }

      const local = getLocalPoint(event);
      activePointersRef.current.set(event.pointerId, local);

      const mode = interactionModeRef.current;
      const isMiddlePan = event.pointerType === 'mouse' && event.button === 1;
      const isBrushMode =
        (mode === 'paint-select' || mode === 'paint-deselect') &&
        !isMiddlePan &&
        !spaceHeldRef.current &&
        activePointersRef.current.size === 1;
      const isDomainBrushMode =
        (mode === 'paint-domain' || mode === 'erase-domain') &&
        !isMiddlePan &&
        !spaceHeldRef.current &&
        activePointersRef.current.size === 1;

      const brushAction: 'add' | 'remove' =
        mode === 'paint-deselect' || event.altKey ? 'remove' : 'add';
      const domainBrushAction: 'assign' | 'unassign' =
        mode === 'erase-domain' || event.altKey ? 'unassign' : 'assign';

      if (activePointersRef.current.size === 1) {
        const imagePt = screenToImage(local, viewportRef.current);
        const hitEntity =
          mode === 'select' && !isMiddlePan && !spaceHeldRef.current && !event.shiftKey
            ? hitTestWorldEntity(
                local,
                viewportRef.current,
                settlementsRef.current,
                featuresRef.current,
                {
                  showSettlements: showSettlementsRef.current,
                  showFeatures: showFeaturesRef.current,
                  mines: minesRef.current,
                  showMines: showMinesRef.current,
                },
              )
            : null;
        const entityOrigin = hitEntity ? findEntityOrigin(hitEntity) : null;

        pointerDownOriginRef.current = {
          id: event.pointerId,
          point: local,
          moved: false,
          button: event.button,
          isBrushStroke: isBrushMode,
          brushAction,
          isDomainBrushStroke: isDomainBrushMode,
          domainBrushAction,
          lastBrushImagePoint: isBrushMode || isDomainBrushMode ? imagePt : null,
          hitEntity,
          entityOriginImagePoint: entityOrigin,
        };

        if (isDomainBrushMode) {
          onDomainBrushStrokeStart?.();
        }

        if (isBrushMode && isPointInsideImage(imagePt, getImageSize())) {
          const coord = imagePointToHex(
            imagePt,
            getActiveGridConfig(),
            calibrationRef.current,
          );
          onPaintHexes([coord], brushAction);
        } else if (isDomainBrushMode && isPointInsideImage(imagePt, getImageSize())) {
          const activeCfg = getActiveGridConfig();
          const coord = imagePointToHex(imagePt, activeCfg, calibrationRef.current);
          const part = resolvePartSelectorForPoint(
            imagePt,
            coord,
            domainBrushShapeRef.current,
            activeCfg,
            calibrationRef.current,
          );
          onPaintDomainTargets(
            [{ resolution: activeResolutionRef.current, coord, part }],
            domainBrushAction,
          );
        }
      } else {
        if (pointerDownOriginRef.current?.isDomainBrushStroke) {
          onDomainBrushStrokeEnd?.();
        }
        pointerDownOriginRef.current = null;
        if (draggingEntityRef.current) {
          draggingEntityRef.current = null;
          setIsDraggingEntity(false);
          scheduleRender();
        }
      }

      if (activePointersRef.current.size === 2) {
        const [p0, p1] = Array.from(activePointersRef.current.values());
        lastPinchDistRef.current =
          p0 && p1 ? Math.hypot(p1.x - p0.x, p1.y - p0.y) : null;
        lastPinchMidpointRef.current =
          p0 && p1 ? { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 } : null;
      } else {
        lastPinchDistRef.current = null;
        lastPinchMidpointRef.current = null;
      }

      if (isMiddlePan || spaceHeldRef.current) {
        setIsPanning(true);
      }
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const local = getLocalPoint(event);
      const pointers = activePointersRef.current;

      if (pointers.has(event.pointerId)) {
        const prev = pointers.get(event.pointerId)!;
        pointers.set(event.pointerId, local);

        if (pointers.size === 1) {
          const origin = pointerDownOriginRef.current;
          if (origin && origin.id === event.pointerId && origin.isBrushStroke) {
            const currentImagePt = screenToImage(local, viewportRef.current);
            const fromImagePt = origin.lastBrushImagePoint ?? currentImagePt;
            const touched = sampleHexesAlongSegment(
              fromImagePt,
              currentImagePt,
              getImageSize(),
              getActiveGridConfig(),
              calibrationRef.current,
            );
            origin.lastBrushImagePoint = currentImagePt;
            origin.moved = true;
            if (touched.length > 0) {
              onPaintHexes(touched, origin.brushAction);
            }
          } else if (
            origin &&
            origin.id === event.pointerId &&
            origin.isDomainBrushStroke
          ) {
            const currentImagePt = screenToImage(local, viewportRef.current);
            const fromImagePt = origin.lastBrushImagePoint ?? currentImagePt;
            const touched = sampleDomainTargetsAlongSegment(
              fromImagePt,
              currentImagePt,
              getImageSize(),
              activeResolutionRef.current,
              domainBrushShapeRef.current,
              getActiveGridConfig(),
              calibrationRef.current,
            );
            origin.lastBrushImagePoint = currentImagePt;
            origin.moved = true;
            if (touched.length > 0) {
              onPaintDomainTargets(touched, origin.domainBrushAction);
            }
          } else if (
            origin &&
            origin.id === event.pointerId &&
            origin.hitEntity &&
            origin.entityOriginImagePoint &&
            origin.button === 0 &&
            (!spaceHeldRef.current || draggingEntityRef.current !== null)
          ) {
            if (!origin.moved) {
              const distFromStart = Math.hypot(
                local.x - origin.point.x,
                local.y - origin.point.y,
              );
              if (distFromStart >= CLICK_DRAG_THRESHOLD_PX) {
                origin.moved = true;
                setIsDraggingEntity(true);
              }
            }
            if (origin.moved) {
              const clampedPt = clampImagePoint(screenToImage(local, viewportRef.current));
              const targetHexCoord = imagePointToHex(
                clampedPt,
                getActiveGridConfig(),
                calibrationRef.current,
              );
              draggingEntityRef.current = {
                kind: origin.hitEntity.kind,
                id: origin.hitEntity.id,
                origin: origin.entityOriginImagePoint,
                current: clampedPt,
                targetHexCoord,
              };
              onCursorChange(clampedPt, targetHexCoord);
              scheduleRender();
              return;
            }
          } else {
            if (origin && origin.id === event.pointerId && !origin.moved) {
              const distFromStart = Math.hypot(
                local.x - origin.point.x,
                local.y - origin.point.y,
              );
              if (distFromStart >= CLICK_DRAG_THRESHOLD_PX) {
                origin.moved = true;
                setIsPanning(true);
              }
            }

            if (!origin || origin.moved || origin.button === 1 || spaceHeldRef.current) {
              const dx = local.x - prev.x;
              const dy = local.y - prev.y;
              applyViewport(
                panViewport(viewportRef.current, dx, dy, sizeRef.current, getImageSize()),
              );
            }
          }
        } else if (pointers.size === 2) {
          const [p0, p1] = Array.from(pointers.values());
          if (!p0 || !p1) return;
          const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          const midpoint: Point = {
            x: (p0.x + p1.x) / 2,
            y: (p0.y + p1.y) / 2,
          };

          const size = sizeRef.current;
          const imageSize = getImageSize();
          let nextViewport = viewportRef.current;

          if (lastPinchMidpointRef.current) {
            const mdx = midpoint.x - lastPinchMidpointRef.current.x;
            const mdy = midpoint.y - lastPinchMidpointRef.current.y;
            if (mdx !== 0 || mdy !== 0) {
              nextViewport = panViewport(nextViewport, mdx, mdy, size, imageSize);
            }
          }

          if (lastPinchDistRef.current && lastPinchDistRef.current > 0 && dist > 0) {
            const factor = dist / lastPinchDistRef.current;
            const bounds = computeZoomBounds(size, imageSize);
            nextViewport = zoomByFactorAtPoint(
              nextViewport,
              factor,
              midpoint,
              bounds,
              size,
              imageSize,
            );
          }

          if (nextViewport !== viewportRef.current) {
            applyViewport(nextViewport);
          }
          lastPinchDistRef.current = dist;
          lastPinchMidpointRef.current = midpoint;
        }
      }

      updateCursorTracking(local);
    };

    const releasePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const origin = pointerDownOriginRef.current;
      const activeDrag = draggingEntityRef.current;

      const wasCleanPrimaryClick =
        event.type === 'pointerup' &&
        origin !== null &&
        origin.id === event.pointerId &&
        !origin.moved &&
        !origin.isBrushStroke &&
        !origin.isDomainBrushStroke &&
        (event.pointerType !== 'mouse' || event.button === 0);

      activePointersRef.current.delete(event.pointerId);
      if (origin && origin.id === event.pointerId) {
        if (origin.isBrushStroke && origin.brushAction === 'add' && event.type === 'pointerup') {
          onSelectionStrokeEnd?.();
        }
        if (origin.isDomainBrushStroke) {
          onDomainBrushStrokeEnd?.();
        }
        pointerDownOriginRef.current = null;
      }
      if (activePointersRef.current.size === 2) {
        const [p0, p1] = Array.from(activePointersRef.current.values());
        lastPinchDistRef.current =
          p0 && p1 ? Math.hypot(p1.x - p0.x, p1.y - p0.y) : null;
        lastPinchMidpointRef.current =
          p0 && p1 ? { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 } : null;
      } else {
        lastPinchDistRef.current = null;
        lastPinchMidpointRef.current = null;
      }
      if (activePointersRef.current.size === 0) {
        setIsPanning(false);
      }

      if (activeDrag && origin && origin.id === event.pointerId) {
        draggingEntityRef.current = null;
        setIsDraggingEntity(false);
        scheduleRender();
        if (event.type === 'pointerup') {
          onEntityMove(
            { kind: activeDrag.kind, id: activeDrag.id },
            activeDrag.current,
          );
        }
        return;
      }

      if (!wasCleanPrimaryClick) return;

      const local = getLocalPoint(event);
      const imagePoint = screenToImage(local, viewportRef.current);
      const inside = isPointInsideImage(imagePoint, getImageSize());
      const mode = interactionModeRef.current;

      if (mode === 'draw-trade-route') {
        const hitSettlement = hitTestWorldEntity(
          local,
          viewportRef.current,
          settlementsRef.current,
          featuresRef.current,
          {
            showSettlements: true,
            showFeatures: false,
            mines: [],
            showMines: false,
          },
        );
        if (hitSettlement && hitSettlement.kind === 'settlement') {
          onEntityClick(hitSettlement);
          return;
        }
        if (inside) onMapClick(imagePoint);
        return;
      }

      if (
        mode === 'draw-hex-road' ||
        mode === 'pick-origin' ||
        mode === 'calibrate-scale' ||
        mode === 'place-settlement' ||
        mode === 'place-feature' ||
        mode === 'place-mine'
      ) {
        if (inside) onMapClick(imagePoint);
        return;
      }

      if (mode === 'select') {
        if (origin?.hitEntity) {
          onEntityClick(origin.hitEntity);
          return;
        }
        // Suppress duplicate second-click hex selection during double-click zoom gestures (M-27)
        if (event.pointerType === 'mouse' && event.detail >= 2) {
          return;
        }
        if (inside) {
          const coord = imagePointToHex(
            imagePoint,
            getActiveGridConfig(),
            calibrationRef.current,
          );
          onHexClick(coord, event.shiftKey);
        } else if (!event.shiftKey) {
          onClearSelection();
        }
      }
    };

    const handlePointerLeave = () => {
      if (activePointersRef.current.size === 0) {
        updateCursorTracking(null);
      }
    };

    const handleDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
      if (interactionModeRef.current !== 'select') return;
      const local = getLocalPoint(event);
      if (
        hitTestWorldEntity(
          local,
          viewportRef.current,
          settlementsRef.current,
          featuresRef.current,
          {
            showSettlements: showSettlementsRef.current,
            showFeatures: showFeaturesRef.current,
            mines: minesRef.current,
            showMines: showMinesRef.current,
          },
        )
      ) {
        return;
      }
      const size = sizeRef.current;
      const imageSize = getImageSize();
      const bounds = computeZoomBounds(size, imageSize);
      const factor = event.shiftKey ? 0.5 : 2;
      applyViewport(
        zoomByFactorAtPoint(viewportRef.current, factor, local, bounds, size, imageSize),
      );
    };

    const isCrosshairMode = interactionMode !== 'select';
    const containerClass = [
      'map-viewport-container',
      isPanning || isDraggingEntity ? 'is-panning' : '',
      !isPanning && !isDraggingEntity && isCrosshairMode ? 'is-crosshair' : '',
      !isPanning && !isDraggingEntity && !isCrosshairMode && isHoveringEntity
        ? 'is-entity-hover'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div ref={containerRef} id="map-viewport-container" className={containerClass}>
        <canvas
          ref={canvasRef}
          id="map-canvas"
          className="map-canvas"
          tabIndex={-1}
          aria-label={`Interactive campaign map: ${mapImage.name}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={releasePointer}
          onPointerCancel={releasePointer}
          onLostPointerCapture={releasePointer}
          onPointerLeave={handlePointerLeave}
          onDoubleClick={handleDoubleClick}
        />
      </div>
    );
  },
);
