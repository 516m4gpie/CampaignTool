import { describe, expect, it } from 'vitest';
import {
  detectHexGridFromPairedBuffers,
  detectHexGridFromSingleBuffer,
  type RgbaBuffer,
} from '../src/geometry/gridDetector';
import {
  getHexVertices,
  hexToImagePoint,
  type HexGridConfig,
  type HexOrientation,
  type ScaleCalibration,
} from '../src/geometry/hexGrid';

function drawLineOnRgba(
  buf: RgbaBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: [number, number, number],
  thickness = 1,
): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = Math.round(x0 + (x1 - x0) * t);
    const cy = Math.round(y0 + (y1 - y0) * t);
    for (let dy = -thickness; dy <= thickness; dy++) {
      for (let dx = -thickness; dx <= thickness; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 0 || py < 0 || px >= buf.width || py >= buf.height) continue;
        const idx = (py * buf.width + px) * 4;
        buf.data[idx] = rgb[0];
        buf.data[idx + 1] = rgb[1];
        buf.data[idx + 2] = rgb[2];
        buf.data[idx + 3] = 255;
      }
    }
  }
}

function makeSyntheticMapBuffers(
  width: number,
  height: number,
  orientation: HexOrientation,
  pixelsPerMile: number,
  originX: number,
  originY: number,
): { hexless: RgbaBuffer; hexmap: RgbaBuffer } {
  const hexlessData = new Uint8ClampedArray(width * height * 4);
  // Textured parchment background with deterministic pseudo-terrain blobs
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const wave =
        Math.sin(x * 0.017) * 14 + Math.cos(y * 0.021) * 12 + (((x * 13 + y * 7) % 11) - 5);
      hexlessData[idx] = Math.min(255, Math.max(0, Math.round(226 + wave)));
      hexlessData[idx + 1] = Math.min(255, Math.max(0, Math.round(212 + wave)));
      hexlessData[idx + 2] = Math.min(255, Math.max(0, Math.round(182 + wave)));
      hexlessData[idx + 3] = 255;
    }
  }

  const hexless: RgbaBuffer = { data: hexlessData, width, height };
  const hexmap: RgbaBuffer = {
    data: new Uint8ClampedArray(hexlessData),
    width,
    height,
  };

  const config: HexGridConfig = {
    visible: true,
    hexMiles: 6,
    orientation,
    originX,
    originY,
    opacity: 1,
    color: '#222',
    lineWidth: 1,
    showCoordinates: false,
  };
  const cal: ScaleCalibration = { pixelsPerMile };

  // Draw synthetic hex grid onto hexmap
  for (let q = -10; q <= 25; q++) {
    for (let r = -10; r <= 25; r++) {
      const center = hexToImagePoint({ q, r }, config, cal);
      if (
        center.x < -150 ||
        center.x > width + 150 ||
        center.y < -150 ||
        center.y > height + 150
      ) {
        continue;
      }
      const verts = getHexVertices({ q, r }, config, cal);
      for (let i = 0; i < 6; i++) {
        const a = verts[i];
        const b = verts[(i + 1) % 6];
        drawLineOnRgba(hexmap, a!.x, a!.y, b!.x, b!.y, [42, 34, 26], 0);
      }
    }
  }

  return { hexless, hexmap };
}

describe('Stage 2b automatic hex grid detection (paired & single image)', () => {
  it('detects flat-top hex grid accurately from paired hexless + hexmap buffers', () => {
    // 18 px/mi -> 108 px flat-to-flat, origin (41.5, 63.0)
    const { hexless, hexmap } = makeSyntheticMapBuffers(
      720,
      720,
      'flat-top',
      18,
      41.5,
      63.0,
    );

    const detected = detectHexGridFromPairedBuffers(hexless, hexmap, { hexMiles: 6 });
    expect(detected.method).toBe('paired-diff');
    expect(detected.orientation).toBe('flat-top');
    expect(detected.flatToFlatPx).toBeCloseTo(108, 0);
    expect(detected.pixelsPerMile).toBeCloseTo(18, 0);
    expect(Math.abs(detected.originX - 41.5)).toBeLessThan(1.8);
    expect(Math.abs(detected.originY - 63.0)).toBeLessThan(1.5);
    expect(detected.confidence).toBe('high');
  });

  it('detects pointy-top hex grid accurately from paired buffers', () => {
    // 16 px/mi -> 96 px flat-to-flat width, origin (52.0, 38.0)
    const { hexless, hexmap } = makeSyntheticMapBuffers(
      720,
      720,
      'pointy-top',
      16,
      52.0,
      38.0,
    );

    const detected = detectHexGridFromPairedBuffers(hexless, hexmap, { hexMiles: 6 });
    expect(detected.orientation).toBe('pointy-top');
    expect(detected.flatToFlatPx).toBeCloseTo(96, 0);
    expect(detected.pixelsPerMile).toBeCloseTo(16, 0);
    expect(Math.abs(detected.originX - 52.0)).toBeLessThan(1.8);
    expect(Math.abs(detected.originY - 38.0)).toBeLessThan(1.8);
  });

  it('estimates flat-top hex grid accurately from a single hexmap buffer without a hexless pair', () => {
    const { hexmap } = makeSyntheticMapBuffers(760, 760, 'flat-top', 20, 48.0, 74.0);

    const detected = detectHexGridFromSingleBuffer(hexmap, { hexMiles: 6 });
    expect(detected.method).toBe('single-image');
    expect(detected.orientation).toBe('flat-top');
    expect(detected.flatToFlatPx).toBeCloseTo(120, 0);
    expect(detected.pixelsPerMile).toBeCloseTo(20, 0);
    expect(Math.abs(detected.originX - 48.0)).toBeLessThan(2.0);
    expect(Math.abs(detected.originY - 74.0)).toBeLessThan(1.8);
  });

  it('rejects mismatched dimensions in paired detection', () => {
    const a: RgbaBuffer = { data: new Uint8ClampedArray(100 * 100 * 4), width: 100, height: 100 };
    const b: RgbaBuffer = { data: new Uint8ClampedArray(120 * 100 * 4), width: 120, height: 100 };
    expect(() => detectHexGridFromPairedBuffers(a, b)).toThrow(/matching|identical/i);
  });
});
