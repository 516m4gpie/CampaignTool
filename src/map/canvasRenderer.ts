import { computeVisibleImageRect, type Size, type ViewportState } from './viewport';

export type RenderableMapSource = HTMLImageElement | HTMLCanvasElement;

export interface MapRenderParams {
  ctx: CanvasRenderingContext2D;
  viewportSize: Size;
  devicePixelRatio: number;
  image: RenderableMapSource;
  imageSize: Size;
  viewport: ViewportState;
}

const BACKDROP_COLOR = '#14171b';
const FRAME_BORDER_COLOR = 'rgba(206, 178, 124, 0.32)';
const SHADOW_COLOR = 'rgba(0, 0, 0, 0.52)';
const PIXEL_CRISP_SCALE_THRESHOLD = 3;

/**
 * Renders the geographical background image into the viewport canvas.
 * Uses source-rectangle clipping for smooth pan/zoom on high-resolution maps
 * (e.g. 5800×6200 px). Future overlays (hex grids, political borders,
 * settlements) will render as subsequent layers in the same coordinate space.
 */
export function renderMapViewport({
  ctx,
  viewportSize,
  devicePixelRatio,
  image,
  imageSize,
  viewport,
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

  // Crisp subtle framing line around map edges when visible
  if (!visible.coversViewport) {
    ctx.strokeStyle = FRAME_BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(drawX - 0.5, drawY - 0.5, drawW + 1, drawH + 1);
  }

  ctx.restore();
}
