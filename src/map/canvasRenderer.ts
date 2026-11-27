import {
  TERRAIN_BY_ID,
  hexKey,
  isHexDomainsEnabled,
  type HexResolutionMiles,
  type MultiscaleHexLayers,
} from '../campaign/hexData';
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
  gridConfigForResolution,
  resolveOverlayRecordFast,
} from '../geometry/multiscale';
import {
  computeVisibleImageRect,
  imageToScreen,
  type Point,
  type Size,
  type ViewportState,
} from './viewport';

export type RenderableMapSource = HTMLImageElement | HTMLCanvasElement;

export type HexOverlayMode = 'none' | 'terrain' | 'civilization';

export interface HexGridRenderState {
  config: HexGridConfig;
  activeResolution: HexResolutionMiles;
  calibration: ScaleCalibration;
  hoveredHex?: AxialCoord | null;
  highlightOrigin?: boolean;
  overlayMode?: HexOverlayMode;
  hexLayers?: MultiscaleHexLayers;
  selectedHexKeys?: ReadonlySet<string>;
  coarseHexesWithOverrides?: ReadonlySet<string>;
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
export const MIN_SCREEN_HEX_PX_FOR_GRID = 7;
const MIN_SCREEN_HEX_PX_FOR_LABELS = 44;

const CIVILIZED_FILL = 'rgba(216, 176, 88, 0.30)';
const UNCIVILIZED_DOMAIN_FILL = 'rgba(196, 78, 66, 0.34)';
const UNCIVILIZED_DOMAIN_STROKE = 'rgba(235, 118, 104, 0.85)';
const SELECTED_FILL = 'rgba(226, 190, 120, 0.24)';
const SELECTED_STROKE = '#f0cf85';
const FINE_OVERRIDE_ACCENT = '#e8c47a';

function traceHexPath(
  ctx: CanvasRenderingContext2D,
  coord: AxialCoord,
  config: HexGridConfig,
  calibration: ScaleCalibration,
  viewport: ViewportState,
): void {
  const verts = getHexVertices(coord, config, calibration);
  const v0 = imageToScreen(verts[0], viewport);
  ctx.moveTo(v0.x, v0.y);
  for (let i = 1; i < 6; i++) {
    const vi = imageToScreen(verts[i], viewport);
    ctx.lineTo(vi.x, vi.y);
  }
  ctx.closePath();
}

function layersHaveAnyData(layers: MultiscaleHexLayers | undefined): boolean {
  if (!layers) return false;
  return (
    Object.keys(layers.hexes6mi).length > 0 ||
    Object.keys(layers.hexes3mi).length > 0 ||
    Object.keys(layers.hexes1mi).length > 0
  );
}

function drawHexGridLayer(
  ctx: CanvasRenderingContext2D,
  viewport: ViewportState,
  viewportSize: Size,
  imageSize: Size,
  mapBounds: { x: number; y: number; w: number; h: number },
  hexGrid: HexGridRenderState,
): void {
  const {
    config: baseConfig,
    activeResolution,
    calibration,
    hoveredHex,
    highlightOrigin,
    overlayMode = 'none',
    hexLayers,
    selectedHexKeys,
    coarseHexesWithOverrides,
  } = hexGrid;

  const activeConfig = gridConfigForResolution(baseConfig, activeResolution);
  const hasSelection = Boolean(selectedHexKeys && selectedHexKeys.size > 0);
  const hasOverlay = overlayMode !== 'none' && layersHaveAnyData(hexLayers);
  const shouldDrawGridLines = activeConfig.visible && activeConfig.opacity > 0;
  const hasOverridePips = Boolean(
    coarseHexesWithOverrides && coarseHexesWithOverrides.size > 0,
  );

  if (
    !shouldDrawGridLines &&
    !hasSelection &&
    !hasOverlay &&
    !highlightOrigin &&
    !hasOverridePips
  ) {
    return;
  }

  const metrics = computeHexMetrics(activeConfig.hexMiles, calibration.pixelsPerMile);
  const screenFlatPx = metrics.flatToFlatPx * viewport.scale;

  // Prevent rendering tens of thousands of sub-7px hexes when zoomed far out at 1-mile resolution
  const gridTooDense = screenFlatPx < MIN_SCREEN_HEX_PX_FOR_GRID;
  if (gridTooDense && !highlightOrigin) {
    return;
  }

  const visibleHexes = getVisibleHexes(
    viewport,
    viewportSize,
    imageSize,
    activeConfig,
    calibration,
  );
  if (visibleHexes.length === 0) {
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapBounds.x, mapBounds.y, mapBounds.w, mapBounds.h);
  ctx.clip();

  // 1. Optional thematic fill overlay (Terrain or Civilized / Domain Eligibility, with multiscale inheritance)
  if (hasOverlay && hexLayers) {
    ctx.globalAlpha = 1;
    for (const coord of visibleHexes) {
      const resolved = resolveOverlayRecordFast(
        coord,
        activeResolution,
        hexLayers,
        baseConfig,
        calibration,
      );
      if (!resolved) continue;
      const { record, isDirect } = resolved;

      if (overlayMode === 'terrain') {
        if (!record.terrain) continue;
        const meta = TERRAIN_BY_ID[record.terrain];
        ctx.beginPath();
        traceHexPath(ctx, coord, activeConfig, calibration, viewport);
        ctx.fillStyle = meta.overlayFill;
        ctx.fill();
      } else if (overlayMode === 'civilization') {
        if (record.civilized) {
          ctx.beginPath();
          traceHexPath(ctx, coord, activeConfig, calibration, viewport);
          ctx.fillStyle = CIVILIZED_FILL;
          ctx.fill();
        } else if (isHexDomainsEnabled(record)) {
          ctx.beginPath();
          traceHexPath(ctx, coord, activeConfig, calibration, viewport);
          ctx.fillStyle = UNCIVILIZED_DOMAIN_FILL;
          ctx.fill();
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = UNCIVILIZED_DOMAIN_STROKE;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Visually distinguish direct fine-resolution overrides from inherited regional cells
      if (isDirect && activeResolution < 6 && screenFlatPx >= 16) {
        ctx.save();
        ctx.beginPath();
        traceHexPath(ctx, coord, activeConfig, calibration, viewport);
        ctx.strokeStyle = FINE_OVERRIDE_ACCENT;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 2. Base hex grid lines at active resolution (single batched stroke for uniform alpha)
  if (shouldDrawGridLines && !gridTooDense) {
    ctx.beginPath();
    for (const coord of visibleHexes) {
      traceHexPath(ctx, coord, activeConfig, calibration, viewport);
    }
    ctx.globalAlpha = Math.min(1, Math.max(0, activeConfig.opacity));
    ctx.strokeStyle = activeConfig.color;
    ctx.lineWidth = Math.max(0.5, activeConfig.lineWidth);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // 3. Subtle diamond marker on coarser hexes that contain finer-resolution overrides
  if (hasOverridePips && coarseHexesWithOverrides && screenFlatPx >= 18) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = FINE_OVERRIDE_ACCENT;
    ctx.strokeStyle = '#1b1f25';
    ctx.lineWidth = 1.25;
    const pipSize = Math.min(5, Math.max(3, screenFlatPx * 0.05));
    for (const coord of visibleHexes) {
      if (!coarseHexesWithOverrides.has(hexKey(coord))) continue;
      const center = imageToScreen(
        hexToImagePoint(coord, activeConfig, calibration),
        viewport,
      );
      const yOffset = screenFlatPx * 0.28;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y - yOffset - pipSize);
      ctx.lineTo(center.x + pipSize, center.y - yOffset);
      ctx.lineTo(center.x, center.y - yOffset + pipSize);
      ctx.lineTo(center.x - pipSize, center.y - yOffset);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Selected hexes highlight (single or multi-hex brush selection)
  if (hasSelection && selectedHexKeys && !gridTooDense) {
    ctx.beginPath();
    let drawnSelected = 0;
    for (const coord of visibleHexes) {
      if (!selectedHexKeys.has(hexKey(coord))) continue;
      traceHexPath(ctx, coord, activeConfig, calibration, viewport);
      drawnSelected += 1;
    }
    if (drawnSelected > 0) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = SELECTED_FILL;
      ctx.fill();
      ctx.strokeStyle = SELECTED_STROKE;
      ctx.lineWidth = Math.max(2, activeConfig.lineWidth + 0.9);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  // 5. Subtle hovered hex highlight
  if (hoveredHex && !gridTooDense) {
    ctx.beginPath();
    traceHexPath(ctx, hoveredHex, activeConfig, calibration, viewport);
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = '#c9a66b';
    ctx.fill();
    ctx.globalAlpha = Math.min(1, Math.max(0.6, activeConfig.opacity + 0.25));
    ctx.strokeStyle = '#f5dea6';
    ctx.lineWidth = Math.max(1.5, activeConfig.lineWidth + 0.5);
    ctx.stroke();
  }

  // 6. Optional axial coordinate labels when zoomed in enough to read comfortably
  if (
    activeConfig.visible &&
    activeConfig.showCoordinates &&
    screenFlatPx >= MIN_SCREEN_HEX_PX_FOR_LABELS
  ) {
    const fontSize = Math.min(13, Math.max(9, Math.round(screenFlatPx * 0.16)));
    ctx.globalAlpha = Math.min(0.92, Math.max(0.45, activeConfig.opacity + 0.2));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20, 23, 27, 0.72)';
    ctx.fillStyle = '#f3ebd8';

    for (const coord of visibleHexes) {
      const center = imageToScreen(
        hexToImagePoint(coord, activeConfig, calibration),
        viewport,
      );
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

  // 7. Origin hex (0, 0) center marker when actively aligning/picking origin
  if (highlightOrigin) {
    const originScreen = imageToScreen(
      { x: activeConfig.originX, y: activeConfig.originY },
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

  if (calibrationOverlay) {
    drawCalibrationOverlay(ctx, viewport, calibrationOverlay);
  }

  if (!visible.coversViewport) {
    ctx.strokeStyle = FRAME_BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(drawX - 0.5, drawY - 0.5, drawW + 1, drawH + 1);
  }

  ctx.restore();
}
