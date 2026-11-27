import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  hexCoordEquals,
  imagePointToHex,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import {
  renderMapViewport,
  type CalibrationMeasureOverlay,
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

export type MapInteractionMode = 'pan' | 'pick-origin' | 'calibrate-scale';

export interface MapViewportHandle {
  fitToView: () => void;
  resetActualSize: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

interface MapViewportProps {
  mapImage: LoadedMapImage;
  hexGridConfig: HexGridConfig;
  calibration: ScaleCalibration;
  interactionMode: MapInteractionMode;
  calibrationPoints: { pointA: Point | null; pointB: Point | null };
  onScaleChange: (scale: number) => void;
  onCursorChange: (point: Point | null, hex: AxialCoord | null) => void;
  onMapClick?: (imagePoint: Point) => void;
  onToggleGridShortcut?: () => void;
  onCancelModeShortcut?: () => void;
}

const WHEEL_SENSITIVITY = 0.0018;
const PINCH_WHEEL_SENSITIVITY = 0.008;
const KEYBOARD_PAN_STEP = 64;
const KEYBOARD_PAN_FAST_STEP = 192;
const CLICK_DRAG_THRESHOLD_PX = 5;

function normalizeWheelDeltaY(event: WheelEvent): number {
  if (event.deltaMode === 1) {
    return event.deltaY * 16;
  }
  if (event.deltaMode === 2) {
    return event.deltaY * 400;
  }
  return event.deltaY;
}

export const MapViewport = forwardRef<MapViewportHandle, MapViewportProps>(
  function MapViewport(
    {
      mapImage,
      hexGridConfig,
      calibration,
      interactionMode,
      calibrationPoints,
      onScaleChange,
      onCursorChange,
      onMapClick,
      onToggleGridShortcut,
      onCancelModeShortcut,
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
    const calibrationRef = useRef<ScaleCalibration>(calibration);
    const interactionModeRef = useRef<MapInteractionMode>(interactionMode);
    const calibrationPointsRef = useRef(calibrationPoints);

    const hoveredHexRef = useRef<AxialCoord | null>(null);
    const cursorImagePointRef = useRef<Point | null>(null);
    const rafIdRef = useRef<number | null>(null);
    const activePointersRef = useRef<Map<number, Point>>(new Map());
    const pointerDownOriginRef = useRef<{ id: number; point: Point; moved: boolean } | null>(
      null,
    );
    const lastPinchDistRef = useRef<number | null>(null);
    const [isPanning, setIsPanning] = useState(false);

    imageRef.current = mapImage;
    hexConfigRef.current = hexGridConfig;
    calibrationRef.current = calibration;
    interactionModeRef.current = interactionMode;
    calibrationPointsRef.current = calibrationPoints;

    const getImageSize = useCallback((): Size => {
      return { width: imageRef.current.width, height: imageRef.current.height };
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

      renderMapViewport({
        ctx,
        viewportSize: size,
        devicePixelRatio: dpr,
        image: imageRef.current.element,
        imageSize: getImageSize(),
        viewport: viewportRef.current,
        hexGrid: {
          config: hexConfigRef.current,
          calibration: calibrationRef.current,
          hoveredHex:
            hexConfigRef.current.visible && mode === 'pan' ? hoveredHexRef.current : null,
          highlightOrigin: mode === 'pick-origin',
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

    // Refit when loading a map of different dimensions; preserve pan/zoom when comparing same-size maps
    useEffect(() => {
      const prev = prevImageDimsRef.current;
      const sameDims =
        prev !== null && prev.width === mapImage.width && prev.height === mapImage.height;
      prevImageDimsRef.current = { width: mapImage.width, height: mapImage.height };

      if (sizeRef.current.width > 0 && sizeRef.current.height > 0) {
        if (sameDims) {
          scheduleRender();
        } else {
          fitToView();
        }
      }
    }, [mapImage.id, mapImage.width, mapImage.height, fitToView, scheduleRender]);

    // Re-render whenever hex grid, scale calibration, or interactive overlay state changes
    useEffect(() => {
      scheduleRender();
    }, [hexGridConfig, calibration, interactionMode, calibrationPoints, scheduleRender]);

    const updateCursorTracking = useCallback(
      (localPoint: Point | null) => {
        if (!localPoint) {
          const hadHover = hoveredHexRef.current !== null || cursorImagePointRef.current !== null;
          cursorImagePointRef.current = null;
          hoveredHexRef.current = null;
          onCursorChange(null, null);
          if (hadHover) {
            scheduleRender();
          }
          return;
        }

        const imagePoint = screenToImage(localPoint, viewportRef.current);
        const imageSize = getImageSize();
        if (!isPointInsideImage(imagePoint, imageSize)) {
          const hadHover = hoveredHexRef.current !== null || cursorImagePointRef.current !== null;
          cursorImagePointRef.current = null;
          hoveredHexRef.current = null;
          onCursorChange(null, null);
          if (hadHover) {
            scheduleRender();
          }
          return;
        }

        cursorImagePointRef.current = imagePoint;
        const nextHex = hexConfigRef.current.visible
          ? imagePointToHex(imagePoint, hexConfigRef.current, calibrationRef.current)
          : null;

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
      [getImageSize, onCursorChange, scheduleRender],
    );

    // Observe container resize and preserve map framing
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

    // Wheel zoom (non-passive so browser zoom/scroll does not hijack map zoom)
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
      return () => {
        canvas.removeEventListener('wheel', handleWheel);
      };
    }, [applyViewport, getImageSize, updateCursorTracking]);

    // Keyboard shortcuts: +, -, 0/F (fit), 1 (100%), G (toggle grid), Esc (cancel tool), Arrows (pan)
    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey) {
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
            onToggleGridShortcut?.();
            break;
          case 'Escape':
            onCancelModeShortcut?.();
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

      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [
      applyViewport,
      fitToView,
      getImageSize,
      onCancelModeShortcut,
      onToggleGridShortcut,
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

      if (activePointersRef.current.size === 1) {
        pointerDownOriginRef.current = {
          id: event.pointerId,
          point: local,
          moved: false,
        };
      } else {
        pointerDownOriginRef.current = null;
      }

      if (activePointersRef.current.size === 2) {
        const pts = Array.from(activePointersRef.current.values());
        lastPinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      } else {
        lastPinchDistRef.current = null;
      }

      if (interactionModeRef.current === 'pan' || event.button === 1) {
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

          if (!origin || origin.moved || interactionModeRef.current === 'pan') {
            const dx = local.x - prev.x;
            const dy = local.y - prev.y;
            applyViewport(
              panViewport(viewportRef.current, dx, dy, sizeRef.current, getImageSize()),
            );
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
      const wasCleanClick =
        event.type === 'pointerup' &&
        origin !== null &&
        origin.id === event.pointerId &&
        !origin.moved &&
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

      if (wasCleanClick && interactionModeRef.current !== 'pan' && onMapClick) {
        const local = getLocalPoint(event);
        const imagePoint = screenToImage(local, viewportRef.current);
        if (isPointInsideImage(imagePoint, getImageSize())) {
          onMapClick(imagePoint);
        }
      }
    };

    const handlePointerLeave = () => {
      if (activePointersRef.current.size === 0) {
        updateCursorTracking(null);
      }
    };

    const handleDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
      if (interactionModeRef.current !== 'pan') {
        return;
      }
      const local = getLocalPoint(event);
      const size = sizeRef.current;
      const imageSize = getImageSize();
      const bounds = computeZoomBounds(size, imageSize);
      const factor = event.shiftKey ? 0.5 : 2;
      applyViewport(
        zoomByFactorAtPoint(viewportRef.current, factor, local, bounds, size, imageSize),
      );
    };

    const containerClass = [
      'map-viewport-container',
      isPanning ? 'is-panning' : '',
      !isPanning && interactionMode !== 'pan' ? 'is-crosshair' : '',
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
