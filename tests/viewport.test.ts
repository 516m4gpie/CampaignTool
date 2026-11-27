import { describe, expect, it } from 'vitest';
import {
  centerImageAtScale,
  clampPan,
  clampScale,
  computeFitScale,
  computeZoomBounds,
  fitImageToViewport,
  imageToScreen,
  isPointInsideImage,
  panViewport,
  preserveCenterOnResize,
  screenToImage,
  zoomAtPoint,
  zoomByFactorAtPoint,
} from '../src/map/viewport';

describe('viewport coordinate transforms and camera math', () => {
  const viewportSize = { width: 1200, height: 800 };
  const imageSize = { width: 4000, height: 3000 };

  it('round-trips screen and image coordinates accurately', () => {
    const vp = { offsetX: -240.5, offsetY: 112.25, scale: 1.75 };
    const original = { x: 1234.5, y: 890.25 };
    const screen = imageToScreen(original, vp);
    const back = screenToImage(screen, vp);
    expect(back.x).toBeCloseTo(original.x, 9);
    expect(back.y).toBeCloseTo(original.y, 9);
  });

  it('fits a large map cleanly centered inside the viewport with padding', () => {
    const vp = fitImageToViewport(viewportSize, imageSize, 40);
    const expectedScale = Math.min((1200 - 80) / 4000, (800 - 80) / 3000);
    expect(vp.scale).toBeCloseTo(expectedScale, 9);

    const topLeft = imageToScreen({ x: 0, y: 0 }, vp);
    const bottomRight = imageToScreen({ x: imageSize.width, y: imageSize.height }, vp);
    expect(topLeft.x).toBeGreaterThanOrEqual(40 - 1e-6);
    expect(topLeft.y).toBeGreaterThanOrEqual(40 - 1e-6);
    expect(bottomRight.x).toBeLessThanOrEqual(viewportSize.width - 40 + 1e-6);
    expect(bottomRight.y).toBeLessThanOrEqual(viewportSize.height - 40 + 1e-6);

    // Centered horizontally and vertically
    expect(topLeft.x + bottomRight.x).toBeCloseTo(viewportSize.width, 6);
    expect(topLeft.y + bottomRight.y).toBeCloseTo(viewportSize.height, 6);
  });

  it('keeps the cursor-anchored image point stationary when zooming', () => {
    const initial = fitImageToViewport(viewportSize, imageSize);
    const bounds = computeZoomBounds(viewportSize, imageSize);
    const anchorScreen = { x: 740, y: 310 };
    const imageBefore = screenToImage(anchorScreen, initial);

    const zoomedIn = zoomByFactorAtPoint(initial, 2.5, anchorScreen, bounds);
    const imageAfter = screenToImage(anchorScreen, zoomedIn);

    expect(zoomedIn.scale).toBeCloseTo(initial.scale * 2.5, 9);
    expect(imageAfter.x).toBeCloseTo(imageBefore.x, 8);
    expect(imageAfter.y).toBeCloseTo(imageBefore.y, 8);
  });

  it('clamps scale within computed zoom bounds and handles non-finite input', () => {
    const bounds = computeZoomBounds(viewportSize, imageSize);
    expect(clampScale(0.0001, bounds)).toBe(bounds.minScale);
    expect(clampScale(9999, bounds)).toBe(bounds.maxScale);
    expect(clampScale(Number.NaN, bounds)).toBe(bounds.minScale);

    const vp = fitImageToViewport(viewportSize, imageSize);
    const clampedMax = zoomAtPoint(vp, 9999, { x: 600, y: 400 }, bounds);
    expect(clampedMax.scale).toBe(bounds.maxScale);
  });

  it('pans by exact screen deltas and prevents dragging the map completely off-screen', () => {
    const initial = centerImageAtScale(viewportSize, imageSize, 1);
    const moved = panViewport(initial, 150, -90, viewportSize, imageSize);
    expect(moved.offsetX).toBe(initial.offsetX + 150);
    expect(moved.offsetY).toBe(initial.offsetY - 90);

    // Attempt extreme pan far off to the right and bottom
    const extreme = clampPan(
      { scale: 1, offsetX: 50_000, offsetY: -50_000 },
      viewportSize,
      imageSize,
      72,
    );
    const leftEdge = imageToScreen({ x: 0, y: 0 }, extreme).x;
    const bottomEdge = imageToScreen({ x: 0, y: imageSize.height }, extreme).y;
    expect(leftEdge).toBeLessThanOrEqual(viewportSize.width - 72 + 1e-6);
    expect(bottomEdge).toBeGreaterThanOrEqual(72 - 1e-6);
  });

  it('preserves map center position across viewport resize', () => {
    const initial = centerImageAtScale(viewportSize, imageSize, 1);
    const centerImageBefore = screenToImage(
      { x: viewportSize.width / 2, y: viewportSize.height / 2 },
      initial,
    );

    const resizedSize = { width: 1600, height: 900 };
    const afterResize = preserveCenterOnResize(
      initial,
      viewportSize,
      resizedSize,
      imageSize,
    );
    const centerImageAfter = screenToImage(
      { x: resizedSize.width / 2, y: resizedSize.height / 2 },
      afterResize,
    );

    expect(centerImageAfter.x).toBeCloseTo(centerImageBefore.x, 8);
    expect(centerImageAfter.y).toBeCloseTo(centerImageBefore.y, 8);
  });

  it('handles degenerate zero dimensions safely and checks image bounds accurately', () => {
    expect(computeFitScale({ width: 0, height: 0 }, imageSize)).toBe(1);
    expect(isPointInsideImage({ x: 0, y: 0 }, imageSize)).toBe(true);
    expect(isPointInsideImage({ x: 4000, y: 3000 }, imageSize)).toBe(true);
    expect(isPointInsideImage({ x: -0.1, y: 10 }, imageSize)).toBe(false);
    expect(isPointInsideImage({ x: 4001, y: 10 }, imageSize)).toBe(false);
  });
});
