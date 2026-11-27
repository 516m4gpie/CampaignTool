import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { renderMapViewport } from '../map/canvasRenderer';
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

export interface MapViewportHandle {
  fitToView: () => void;
  resetActualSize: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

interface MapViewportProps {
  mapImage: LoadedMapImage;
  onScaleChange: (scale: number) => void;
  onCursorChange: (point: Point | null) => void;
}

const WHEEL_SENSITIVITY = 0.0018;
const PINCH_WHEEL_SENSITIVITY = 0.008;
const KEYBOARD_PAN_STEP = 64;
const KEYBOARD_PAN_FAST_STEP = 192;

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
  function MapViewport({ mapImage, onScaleChange, onCursorChange }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const viewportRef = useRef<ViewportState>({ offsetX: 0, offsetY: 0, scale: 1 });
    const sizeRef = useRef<Size>({ width: 0, height: 0 });
    const imageRef = useRef<LoadedMapImage>(mapImage);
    const rafIdRef = useRef<number | null>(null);
    const activePointersRef = useRef<Map<number, Point>>(new Map());
    const lastPinchDistRef = useRef<number | null>(null);
    const [isPanning, setIsPanning] = useState(false);

    imageRef.current = mapImage;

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

      renderMapViewport({
        ctx,
        viewportSize: size,
        devicePixelRatio: dpr,
        image: imageRef.current.element,
        imageSize: getImageSize(),
        viewport: viewportRef.current,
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

    // Fit whenever the loaded map image changes
    useEffect(() => {
      if (sizeRef.current.width > 0 && sizeRef.current.height > 0) {
        fitToView();
      }
    }, [mapImage.id, fitToView]);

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

        const imagePoint = screenToImage(anchor, next);
        onCursorChange(isPointInsideImage(imagePoint, imageSize) ? imagePoint : null);
      };

      canvas.addEventListener('wheel', handleWheel, { passive: false });
      return () => {
        canvas.removeEventListener('wheel', handleWheel);
      };
    }, [applyViewport, getImageSize, onCursorChange]);

    // Keyboard shortcuts: +, -, 0 (fit), 1 (100%), Arrow keys (pan)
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
    }, [applyViewport, fitToView, getImageSize, resetActualSize, zoomByCenter]);

    const getLocalPoint = (event: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>): Point => {
      const rect = event.currentTarget.getBoundingClientRect();
      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
      // Allow primary button (left click / touch) or middle mouse button for panning
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) {
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);

      const local = getLocalPoint(event);
      activePointersRef.current.set(event.pointerId, local);

      if (activePointersRef.current.size === 2) {
        const pts = Array.from(activePointersRef.current.values());
        lastPinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      } else {
        lastPinchDistRef.current = null;
      }

      setIsPanning(true);
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const local = getLocalPoint(event);
      const pointers = activePointersRef.current;

      if (pointers.has(event.pointerId)) {
        const prev = pointers.get(event.pointerId)!;
        pointers.set(event.pointerId, local);

        if (pointers.size === 1) {
          const dx = local.x - prev.x;
          const dy = local.y - prev.y;
          applyViewport(
            panViewport(viewportRef.current, dx, dy, sizeRef.current, getImageSize()),
          );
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

      const imagePoint = screenToImage(local, viewportRef.current);
      const imageSize = getImageSize();
      onCursorChange(isPointInsideImage(imagePoint, imageSize) ? imagePoint : null);
    };

    const releasePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
      activePointersRef.current.delete(event.pointerId);
      if (activePointersRef.current.size < 2) {
        lastPinchDistRef.current = null;
      }
      if (activePointersRef.current.size === 0) {
        setIsPanning(false);
      }
    };

    const handlePointerLeave = () => {
      if (activePointersRef.current.size === 0) {
        onCursorChange(null);
      }
    };

    const handleDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
      const local = getLocalPoint(event);
      const size = sizeRef.current;
      const imageSize = getImageSize();
      const bounds = computeZoomBounds(size, imageSize);
      const factor = event.shiftKey ? 0.5 : 2;
      applyViewport(
        zoomByFactorAtPoint(viewportRef.current, factor, local, bounds, size, imageSize),
      );
    };

    return (
      <div
        ref={containerRef}
        id="map-viewport-container"
        className={`map-viewport-container${isPanning ? ' is-panning' : ''}`}
      >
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
