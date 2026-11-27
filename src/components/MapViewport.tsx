import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  hexKey,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
import {
  computeHexMetrics,
  hexCoordEquals,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import { gridConfigForResolution } from '../geometry/multiscale';
import {
  renderMapViewport,
  type CalibrationMeasureOverlay,
  type HexOverlayMode,
} from '../map/canvasRenderer';
import type { LoadedMapImage } from '../map/imageLoader';
import {
  ZOOM_BUTTON_FACTOR,
  centerImageAtScale,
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
  | 'pick-origin'
  | 'calibrate-scale';

export interface MapViewportHandle {
  fitToView: () => void;
  resetActualSize: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

interface MapViewportProps {
  mapImage: LoadedMapImage;
  hexGridConfig: HexGridConfig;
  activeResolution: HexResolutionMiles;
  calibration: ScaleCalibration;
  overlayMode: HexOverlayMode;
  hexLayers: MultiscaleHexLayers;
  selectedHexKeys: ReadonlySet<string>;
  coarseHexesWithOverrides: ReadonlySet<string>;
  interactionMode: MapInteractionMode;
  calibrationPoints: { pointA: Point | null; pointB: Point | null };
  onScaleChange: (scale: number) => void;
  onCursorChange: (point: Point | null, hex: AxialCoord | null) => void;
  onHexClick: (coord: AxialCoord, additive: boolean) => void;
  onPaintHexes: (coords: AxialCoord[], action: 'add' | 'remove') => void;
  onClearSelection: () => void;
  onMapClick: (imagePoint: Point) => void;
  onToggleGridShortcut: () => void;
  onModeShortcut: (mode: MapInteractionMode) => void;
  onToggleInspectorShortcut: () => void;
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

export const MapViewport = forwardRef<MapViewportHandle, MapViewportProps>(
  function MapViewport(
    {
      mapImage,
      hexGridConfig,
      activeResolution,
      calibration,
      overlayMode,
      hexLayers,
      selectedHexKeys,
      coarseHexesWithOverrides,
      interactionMode,
      calibrationPoints,
      onScaleChange,
      onCursorChange,
      onHexClick,
      onPaintHexes,
      onClearSelection,
      onMapClick,
      onToggleGridShortcut,
      onModeShortcut,
      onToggleInspectorShortcut,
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
    const selectedHexKeysRef = useRef<ReadonlySet<string>>(selectedHexKeys);
    const coarseOverridesRef = useRef<ReadonlySet<string>>(coarseHexesWithOverrides);
    const interactionModeRef = useRef<MapInteractionMode>(interactionMode);
    const calibrationPointsRef = useRef(calibrationPoints);

    const hoveredHexRef = useRef<AxialCoord | null>(null);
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
      lastBrushImagePoint: Point | null;
    } | null>(null);
    const lastPinchDistRef = useRef<number | null>(null);
    const [isPanning, setIsPanning] = useState(false);

    imageRef.current = mapImage;
    hexConfigRef.current = hexGridConfig;
    activeResolutionRef.current = activeResolution;
    calibrationRef.current = calibration;
    overlayModeRef.current = overlayMode;
    hexLayersRef.current = hexLayers;
    selectedHexKeysRef.current = selectedHexKeys;
    coarseOverridesRef.current = coarseHexesWithOverrides;
    interactionModeRef.current = interactionMode;
    calibrationPointsRef.current = calibrationPoints;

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

      const showHoverHex =
        (hexConfigRef.current.visible ||
          mode === 'paint-select' ||
          mode === 'paint-deselect' ||
          selectedHexKeysRef.current.size > 0) &&
        mode !== 'pick-origin' &&
        mode !== 'calibrate-scale';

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
          hoveredHex: showHoverHex ? hoveredHexRef.current : null,
          highlightOrigin: mode === 'pick-origin',
          overlayMode: overlayModeRef.current,
          hexLayers: hexLayersRef.current,
          selectedHexKeys: selectedHexKeysRef.current,
          coarseHexesWithOverrides: coarseOverridesRef.current,
        },
        calibrationOverlay,
      });
    }, [getImageSize]);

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

    useImperativeHandle(
      ref,
      () => ({
        fitToView,
        resetActualSize,
        zoomIn: () => zoomByCenter(ZOOM_BUTTON_FACTOR),
        zoomOut: () => zoomByCenter(1 / ZOOM_BUTTON_FACTOR),
      }),
      [fitToView, resetActualSize, zoomByCenter],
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
      selectedHexKeys,
      coarseHexesWithOverrides,
      interactionMode,
      calibrationPoints,
      scheduleRender,
    ]);

    const updateCursorTracking = useCallback(
      (localPoint: Point | null) => {
        if (!localPoint) {
          const hadHover = hoveredHexRef.current !== null || cursorImagePointRef.current !== null;
          cursorImagePointRef.current = null;
          hoveredHexRef.current = null;
          onCursorChange(null, null);
          if (hadHover) scheduleRender();
          return;
        }

        const imagePoint = screenToImage(localPoint, viewportRef.current);
        const imageSize = getImageSize();
        if (!isPointInsideImage(imagePoint, imageSize)) {
          const hadHover = hoveredHexRef.current !== null || cursorImagePointRef.current !== null;
          cursorImagePointRef.current = null;
          hoveredHexRef.current = null;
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
        onCursorChange(imagePoint, nextHex);

        if (
          hexChanged ||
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

    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;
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
          case 'Escape':
            onEscapeShortcut();
            break;
          case 'ArrowLeft':
            event.preventDefault();
            applyViewport(
              panViewport(viewportRef.current, step, 0, sizeRef.current, getImageSize()),
            );
            break;
          case 'ArrowRight':
            event.preventDefault();
            applyViewport(
              panViewport(viewportRef.current, -step, 0, sizeRef.current, getImageSize()),
            );
            break;
          case 'ArrowUp':
            event.preventDefault();
            applyViewport(
              panViewport(viewportRef.current, 0, step, sizeRef.current, getImageSize()),
            );
            break;
          case 'ArrowDown':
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

      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
      };
    }, [
      applyViewport,
      fitToView,
      getImageSize,
      onEscapeShortcut,
      onModeShortcut,
      onRedoShortcut,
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

    const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) {
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);

      const local = getLocalPoint(event);
      activePointersRef.current.set(event.pointerId, local);

      const mode = interactionModeRef.current;
      const isMiddlePan = event.pointerType === 'mouse' && event.button === 1;
      const isBrushMode =
        (mode === 'paint-select' || mode === 'paint-deselect') &&
        !isMiddlePan &&
        !spaceHeldRef.current &&
        activePointersRef.current.size === 1;

      const brushAction: 'add' | 'remove' =
        mode === 'paint-deselect' || event.altKey ? 'remove' : 'add';

      if (activePointersRef.current.size === 1) {
        const imagePt = screenToImage(local, viewportRef.current);
        pointerDownOriginRef.current = {
          id: event.pointerId,
          point: local,
          moved: false,
          button: event.button,
          isBrushStroke: isBrushMode,
          brushAction,
          lastBrushImagePoint: isBrushMode ? imagePt : null,
        };

        if (isBrushMode && isPointInsideImage(imagePt, getImageSize())) {
          const coord = imagePointToHex(
            imagePt,
            getActiveGridConfig(),
            calibrationRef.current,
          );
          onPaintHexes([coord], brushAction);
        }
      } else {
        pointerDownOriginRef.current = null;
      }

      if (activePointersRef.current.size === 2) {
        const pts = Array.from(activePointersRef.current.values());
        lastPinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      } else {
        lastPinchDistRef.current = null;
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
          const pts = Array.from(pointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const midpoint: Point = {
            x: (pts[0].x + pts[1].x) / 2,
            y: (pts[0].y + pts[1].y) / 2,
          };

          if (lastPinchDistRef.current && lastPinchDistRef.current > 0 && dist > 0) {
            const factor = dist / lastPinchDistRef.current;
            const size = sizeRef.current;
            const imageSize = getImageSize();
            const bounds = computeZoomBounds(size, imageSize);
            applyViewport(
              zoomByFactorAtPoint(
                viewportRef.current,
                factor,
                midpoint,
                bounds,
                size,
                imageSize,
              ),
            );
          }
          lastPinchDistRef.current = dist;
        }
      }

      updateCursorTracking(local);
    };

    const releasePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const origin = pointerDownOriginRef.current;
      const wasCleanPrimaryClick =
        event.type === 'pointerup' &&
        origin !== null &&
        origin.id === event.pointerId &&
        !origin.moved &&
        !origin.isBrushStroke &&
        (event.pointerType !== 'mouse' || event.button === 0);

      activePointersRef.current.delete(event.pointerId);
      if (origin && origin.id === event.pointerId) {
        pointerDownOriginRef.current = null;
      }
      if (activePointersRef.current.size < 2) {
        lastPinchDistRef.current = null;
      }
      if (activePointersRef.current.size === 0) {
        setIsPanning(false);
      }

      if (!wasCleanPrimaryClick) return;

      const local = getLocalPoint(event);
      const imagePoint = screenToImage(local, viewportRef.current);
      const inside = isPointInsideImage(imagePoint, getImageSize());
      const mode = interactionModeRef.current;

      if (mode === 'pick-origin' || mode === 'calibrate-scale') {
        if (inside) onMapClick(imagePoint);
        return;
      }

      if (mode === 'select') {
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
      isPanning ? 'is-panning' : '',
      !isPanning && isCrosshairMode ? 'is-crosshair' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div ref={containerRef} id="map-viewport-container" className={containerClass}>
        <canvas
          ref={canvasRef}
          id="map-canvas"
          className="map-canvas"
          aria-label={`Interactive campaign map: ${mapImage.name}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={releasePointer}
          onPointerCancel={releasePointer}
          onPointerLeave={handlePointerLeave}
          onDoubleClick={handleDoubleClick}
        />
      </div>
    );
  },
);
