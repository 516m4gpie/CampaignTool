export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * 2D camera state mapping map-image pixels to viewport CSS pixels:
 *   screenX = offsetX + imageX * scale
 *   screenY = offsetY + imageY * scale
 */
export interface ViewportState {
  offsetX: number;
  offsetY: number;
  scale: number;
}

export interface ZoomBounds {
  minScale: number;
  maxScale: number;
}

export const DEFAULT_FIT_PADDING = 36;
export const DEFAULT_PAN_MARGIN = 72;
export const ZOOM_BUTTON_FACTOR = 1.25;

export function computeFitScale(
  viewportSize: Size,
  imageSize: Size,
  padding = DEFAULT_FIT_PADDING,
): number {
  if (
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    imageSize.width <= 0 ||
    imageSize.height <= 0
  ) {
    return 1;
  }

  const availableWidth = Math.max(1, viewportSize.width - padding * 2);
  const availableHeight = Math.max(1, viewportSize.height - padding * 2);
  return Math.min(availableWidth / imageSize.width, availableHeight / imageSize.height);
}

export function computeZoomBounds(
  viewportSize: Size,
  imageSize: Size,
  padding = DEFAULT_FIT_PADDING,
): ZoomBounds {
  const fitScale = computeFitScale(viewportSize, imageSize, padding);
  const minScale = Math.max(0.01, Math.min(fitScale * 0.25, 0.2));
  const maxScale = Math.max(16, fitScale * 16);
  return { minScale, maxScale };
}

export function clampScale(scale: number, bounds: ZoomBounds): number {
  if (!Number.isFinite(scale)) {
    return bounds.minScale;
  }
  return Math.min(bounds.maxScale, Math.max(bounds.minScale, scale));
}

export function imageToScreen(point: Point, viewport: ViewportState): Point {
  return {
    x: viewport.offsetX + point.x * viewport.scale,
    y: viewport.offsetY + point.y * viewport.scale,
  };
}

export function screenToImage(point: Point, viewport: ViewportState): Point {
  return {
    x: (point.x - viewport.offsetX) / viewport.scale,
    y: (point.y - viewport.offsetY) / viewport.scale,
  };
}

export function isPointInsideImage(point: Point, imageSize: Size): boolean {
  return (
    point.x >= 0 &&
    point.y >= 0 &&
    point.x <= imageSize.width &&
    point.y <= imageSize.height
  );
}

export function fitImageToViewport(
  viewportSize: Size,
  imageSize: Size,
  padding = DEFAULT_FIT_PADDING,
): ViewportState {
  const bounds = computeZoomBounds(viewportSize, imageSize, padding);
  const scale = clampScale(computeFitScale(viewportSize, imageSize, padding), bounds);
  return {
    scale,
    offsetX: (viewportSize.width - imageSize.width * scale) / 2,
    offsetY: (viewportSize.height - imageSize.height * scale) / 2,
  };
}

export function centerImageAtScale(
  viewportSize: Size,
  imageSize: Size,
  targetScale: number,
  bounds?: ZoomBounds,
): ViewportState {
  const resolvedBounds = bounds ?? computeZoomBounds(viewportSize, imageSize);
  const scale = clampScale(targetScale, resolvedBounds);
  return {
    scale,
    offsetX: (viewportSize.width - imageSize.width * scale) / 2,
    offsetY: (viewportSize.height - imageSize.height * scale) / 2,
  };
}

export function clampPan(
  viewport: ViewportState,
  viewportSize: Size,
  imageSize: Size,
  margin = DEFAULT_PAN_MARGIN,
): ViewportState {
  if (
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    imageSize.width <= 0 ||
    imageSize.height <= 0
  ) {
    return viewport;
  }

  const renderedWidth = imageSize.width * viewport.scale;
  const renderedHeight = imageSize.height * viewport.scale;

  const visibleMarginX = Math.min(margin, renderedWidth * 0.5, viewportSize.width * 0.45);
  const visibleMarginY = Math.min(margin, renderedHeight * 0.5, viewportSize.height * 0.45);

  const minOffsetX = visibleMarginX - renderedWidth;
  const maxOffsetX = viewportSize.width - visibleMarginX;
  const minOffsetY = visibleMarginY - renderedHeight;
  const maxOffsetY = viewportSize.height - visibleMarginY;

  return {
    scale: viewport.scale,
    offsetX: Math.min(maxOffsetX, Math.max(minOffsetX, viewport.offsetX)),
    offsetY: Math.min(maxOffsetY, Math.max(minOffsetY, viewport.offsetY)),
  };
}

export function panViewport(
  viewport: ViewportState,
  deltaX: number,
  deltaY: number,
  viewportSize?: Size,
  imageSize?: Size,
): ViewportState {
  const moved: ViewportState = {
    scale: viewport.scale,
    offsetX: viewport.offsetX + deltaX,
    offsetY: viewport.offsetY + deltaY,
  };
  if (viewportSize && imageSize) {
    return clampPan(moved, viewportSize, imageSize);
  }
  return moved;
}

/**
 * Zoom to targetScale while keeping the image point under anchorScreen stationary.
 */
export function zoomAtPoint(
  viewport: ViewportState,
  targetScale: number,
  anchorScreen: Point,
  bounds: ZoomBounds,
  viewportSize?: Size,
  imageSize?: Size,
): ViewportState {
  const nextScale = clampScale(targetScale, bounds);
  if (nextScale === viewport.scale) {
    return viewport;
  }

  const anchorImage = screenToImage(anchorScreen, viewport);
  const nextViewport: ViewportState = {
    scale: nextScale,
    offsetX: anchorScreen.x - anchorImage.x * nextScale,
    offsetY: anchorScreen.y - anchorImage.y * nextScale,
  };

  if (viewportSize && imageSize) {
    return clampPan(nextViewport, viewportSize, imageSize);
  }
  return nextViewport;
}

export function zoomByFactorAtPoint(
  viewport: ViewportState,
  factor: number,
  anchorScreen: Point,
  bounds: ZoomBounds,
  viewportSize?: Size,
  imageSize?: Size,
): ViewportState {
  if (!Number.isFinite(factor) || factor <= 0) {
    return viewport;
  }
  return zoomAtPoint(
    viewport,
    viewport.scale * factor,
    anchorScreen,
    bounds,
    viewportSize,
    imageSize,
  );
}

/**
 * Keeps the image center anchored at the same relative position when the canvas resizes.
 */
export function preserveCenterOnResize(
  viewport: ViewportState,
  previousSize: Size,
  nextSize: Size,
  imageSize: Size,
): ViewportState {
  if (previousSize.width <= 0 || previousSize.height <= 0) {
    return fitImageToViewport(nextSize, imageSize);
  }
  const dx = (nextSize.width - previousSize.width) / 2;
  const dy = (nextSize.height - previousSize.height) / 2;
  return clampPan(
    {
      scale: viewport.scale,
      offsetX: viewport.offsetX + dx,
      offsetY: viewport.offsetY + dy,
    },
    nextSize,
    imageSize,
  );
}
