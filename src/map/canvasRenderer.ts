import {
  computeHexMetrics,
  formatHexCoord,
  getHexVertices,
  getVisibleHexes,
  hexToImagePoint,
  segmentDistancePx,
  type AxialCoord,
  type HexGridConfig,
  type ScaleCalibration,
} from '../geometry/hexGrid';
import {
  computeVisibleImageRect,
  imageToScreen,
  type Point,
  type Size,
  type ViewportState,
} from './viewport';

export type RenderableMapSource = HTMLImageElement | HTMLCanvasElement;

export interface HexGridRenderState {
  config: HexGridConfig;
  calibration: ScaleCalibration;
  hoveredHex?: AxialCoord | null;
  highlightOrigin?: boolean;
}

export interface CalibrationMeasureOverlay {
  pointA: Point | null;
  pointB: Point | null;
  previewPoint?: Point | null;
  pixelsPerMile: number;
}

export interface MapRenderParams {
  ctx: CanvasRenderingContext2D;
  viewportSize: Size;
  devicePixelRatio: number;
  image: RenderableMapSource;
  imageSize: Size;
  viewport: ViewportState;
  hexGrid?: HexGridRenderState;
  calibrationOverlay?: CalibrationMeasureOverlay | null;
}

const BACKDROP_COLOR = '#14171b';
const FRAME_BORDER_COLOR = 'rgba(206, 178, 124, 0.32)';
const SHADOW_COLOR = 'rgba(0, 0, 0, 0.52)';
const PIXEL_CRISP_SCALE_THRESHOLD = 3;
const MIN_SCREEN_HEX_PX_FOR_LABELS = 44;

function drawHexGridLayer(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  viewportSize: Size,
  imageSize: Size,
  mapBounds: { x: number; y: number; w: number; h: number },
  hexGrid: HexGridRenderState,
): void {
  const { config, calibration, hoveredHex, highlightOrigin } = hexGrid;
  if (!config.visible || config.opacity <= 0) {
    return;
  }

  const metrics = computeHexMetrics(config.hexMiles, calibration.pixelsPerMile);
  const screenFlatPx = metrics.flatToFlatPx * viewport.scale;

  // Avoid solid soup if zoomed far out where hexes are sub-4px on screen
  if (screenFlatPx < 4) {
    return;
  }

  const visibleHexes = getVisibleHexes(
    viewport,
    viewportSize,
    imageSize,
    config,
    calibration,
  );
  if (visibleHexes.length === 0) {
    return;
  }

  ctx.save();
  // Clip grid cleanly to the map sheet rectangle
  ctx.beginPath();
  ctx.rect(mapBounds.x, mapBounds.y, mapBounds.w, mapBounds.h);
  ctx.clip();

  // Single batched stroke pass so shared hex edges composite uniformly with globalAlpha
  ctx.beginPath();
  for (const coord of visibleHexes) {
    const verts = getHexVertices(coord, config, calibration);
    const v0 = imageToScreen(verts[0], viewport);
    ctx.moveTo(v0.x, v0.y);
    for (let i = 1; i < 6; i++) {
      const vi = imageToScreen(verts[i], viewport);
      ctx.lineTo(vi.x, vi.y);
    }
    ctx.closePath();
  }

  ctx.globalAlpha = Math.min(1, Math.max(0, config.opacity));
  ctx.strokeStyle = config.color;
  ctx.lineWidth = Math.max(0.5, config.lineWidth);
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Subtle hovered hex highlight
  if (hoveredHex) {
    const verts = getHexVertices(hoveredHex, config, calibration);
    ctx.beginPath();
    const v0 = imageToScreen(verts[0], viewport);
    ctx.moveTo(v0.x, v0.y);
    for (let i = 1; i < 6; i++) {
      const vi = imageToScreen(verts[i], viewport);
      ctx.lineTo(vi.x, vi.y);
    }
    ctx.closePath();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = '#c9a66b';
    ctx.fill();
    ctx.globalAlpha = Math.min(1, Math.max(0.55, config.opacity + 0.25));
    ctx.strokeStyle = '#d8b87f';
    ctx.lineWidth = Math.max(1.5, config.lineWidth + 0.5);
    ctx.stroke();
  }

  // Optional axial coordinate labels when zoomed in enough to read comfortably
  if (config.showCoordinates && screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS) {
    const fontSize = Math.min(13, Math.max(9, Math.round(screenFlatPx * 0.16)));
    ctx.globalAlpha = Math.min(0.92, Math.max(0.45, config.opacity + 0.2));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20, 23, 27, 0.72)';
    ctx.fillStyle = '#f3ebd8';

    for (const coord of visibleHexes) {
      const center = imageToScreen(hexToImagePoint(coord, config, calibration), viewport);
      if (
        center.x < mapBounds.x ||
        center.x > mapBounds.x + mapBounds.w ||
        center.y < mapBounds.y ||
        center.y > mapBounds.y + mapBounds.h
      ) {
        continue;
      }
      const label = formatHexCoord(coord);
      ctx.strokeText(label, center.x, center.y);
      ctx.fillText(label, center.x, center.y);
    }
  }

  // Mark origin hex (0, 0) center when actively aligning/picking origin
  if (highlightOrigin) {
    const originScreen = imageToScreen(
      { x: config.originX, y: config.originY },
      viewport,
    );
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = '#e2be78';
    ctx.fillStyle = '#1b1f25';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(originScreen.x, originScreen.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(originScreen.x - 13, originScreen.y);
    ctx.lineTo(originScreen.x + 13, originScreen.y);
    ctx.moveTo(originScreen.x, originScreen.y - 13);
    ctx.lineTo(originScreen.x, originScreen.y + 13);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCalibrationMarker(ctx: CanvasRenderingContext2D, pt: Point, label: string): void {
  ctx.save();
  ctx.fillStyle = '#1b1f25';
  ctx.strokeStyle = '#e2be78';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(pt.x - 11, pt.y);
  ctx.lineTo(pt.x + 11, pt.y);
  ctx.moveTo(pt.x, pt.y - 11);
  ctx.lineTo(pt.x, pt.y + 11);
  ctx.stroke();

  ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#1b1f25';
  ctx.fillRect(pt.x + 9, pt.y - 22, 22, 16);
  ctx.strokeStyle = 'rgba(226, 190, 120, 0.7)';
  ctx.lineWidth = 1;
  ctx.strokeRect(pt.x + 9, pt.y - 22, 22, 16);
  ctx.fillStyle = '#f3ebd8';
  ctx.fillText(label, pt.x + 16, pt.y - 9);
  ctx.restore();
}

function drawCalibrationOverlay(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  overlay: CalibrationMeasureOverlay,
): void {
  const { pointA, pointB, previewPoint, pixelsPerMile } = overlay;
  if (!pointA) return;

  const screenA = imageToScreen(pointA, viewport);
  const endImage = pointB ?? previewPoint ?? null;

  ctx.save();
  if (endImage) {
    const screenB = imageToScreen(endImage, viewport);

    // Shadowed brass measuring line
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(12, 14, 18, 0.75)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(screenA.x, screenA.y);
    ctx.lineTo(screenB.x, screenB.y);
    ctx.stroke();

    ctx.strokeStyle = '#e2be78';
    ctx.lineWidth = 2;
    if (!pointB) {
      ctx.setLineDash([7, 5]);
    }
    ctx.beginPath();
    ctx.moveTo(screenA.x, screenA.y);
    ctx.lineTo(screenB.x, screenB.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const pxDist = segmentDistancePx(pointA, endImage);
    const milesDist = pixelsPerMile > 0 ? pxDist / pixelsPerMile : 0;
    const label = `${pxDist.toFixed(1)} px (${milesDist.toFixed(2)} mi)`;
    const midX = (screenA.x + screenB.x) / 2;
    const midY = (screenA.y + screenB.y) / 2;

    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const textW = ctx.measureText(label).width;
    const padX = 8;
    const boxW = textW + padX * 2;
    const boxH = 24;
    ctx.fillStyle = 'rgba(24, 28, 34, 0.92)';
    ctx.strokeStyle = 'rgba(226, 190, 120, 0.65)';
    ctx.lineWidth = 1;
    ctx.fillRect(midX - boxW / 2, midY - boxH - 8, boxW, boxH);
    ctx.strokeRect(midX - boxW / 2, midY - boxH - 8, boxW, boxH);
    ctx.fillStyle = '#f3ebd8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, midX, midY - boxH / 2 - 8);

    if (pointB) {
      drawCalibrationMarker(ctx, screenB, 'B');
    }
  }

  drawCalibrationMarker(ctx, screenA, 'A');
  ctx.restore();
}

/**
 * Renders the geographical background image and optional hex-grid / scale-calibration
 * overlays into the viewport canvas. Uses source-rectangle clipping for smooth pan/zoom
 * on high-resolution maps (e.g. 5800×6200 px).
 */
export function renderMapViewport({
  ctx,
  viewportSize,
  devicePixelRatio,
  image,
  imageSize,
  viewport,
  hexGrid,
  calibrationOverlay,
}: MapRenderParams): void {
  const dpr = Math.max(1, devicePixelRatio || 1);

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const visible = computeVisibleImageRect(viewport, viewportSize, imageSize);

  // Dark cartographer desk backdrop (only needed when map edges are inside the viewport)
  if (!visible || !visible.coversViewport) {
    ctx.fillStyle = BACKDROP_COLOR;
    ctx.fillRect(0, 0, viewportSize.width, viewportSize.height);
  }

  if (!visible) {
    ctx.restore();
    return;
  }

  const drawX = viewport.offsetX;
  const drawY = viewport.offsetY;
  const drawW = imageSize.width * viewport.scale;
  const drawH = imageSize.height * viewport.scale;

  // Drop shadow under the map sheet (skip expensive blur when map fills the viewport)
  if (!visible.coversViewport) {
    ctx.save();
    ctx.shadowColor = SHADOW_COLOR;
    ctx.shadowBlur = 28;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = '#0d0f12';
    ctx.fillRect(drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Smooth interpolation at overview/medium zoom; crisp pixels at deep zoom
  const smooth = viewport.scale < PIXEL_CRISP_SCALE_THRESHOLD;
  ctx.imageSmoothingEnabled = smooth;
  if (smooth) {
    ctx.imageSmoothingQuality = 'high';
  }

  ctx.drawImage(
    image,
    visible.sx,
    visible.sy,
    visible.sw,
    visible.sh,
    visible.dx,
    visible.dy,
    visible.dw,
    visible.dh,
  );

  // Optional Stage 2 hex grid overlay clipped to map sheet
  if (hexGrid) {
    drawHexGridLayer(
      ctx,
      viewport,
      viewportSize,
      imageSize,
      { x: drawX, y: drawY, w: drawW, h: drawH },
      hexGrid,
    );
  }

  // Optional interactive 2-point distance calibration overlay
  if (calibrationOverlay) {
    drawCalibrationOverlay(ctx, viewport, calibrationOverlay);
  }

  // Crisp subtle framing line around map edges when visible
  if (!visible.coversViewport) {
    ctx.strokeStyle = FRAME_BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(drawX - 0.5, drawY - 0.5, drawW + 1, drawH + 1);
  }

  ctx.restore();
}
