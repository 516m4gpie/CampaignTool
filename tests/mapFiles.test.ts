import fs from 'node:fs';
import { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import {
  evaluateMapReferenceMatch,
  findMatchingLocalReferenceMap,
  type CampaignMapReference,
} from '../src/persistence/campaignFile';
import { createLocalMapsMiddleware } from '../vite.config';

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
      const wave = Math.sin(x * 0.017) * 14 + Math.cos(y * 0.021) * 12 + (((x * 13 + y * 7) % 11) - 5);
      hexlessData[idx] = Math.min(255, Math.max(0, Math.round(226 + wave)));
      hexlessData[idx + 1] = Math.min(255, Math.max(0, Math.round(212 + wave)));
      hexlessData[idx + 2] = Math.min(255, Math.max(0, Math.round(182 + wave)));
      hexlessData[idx + 3] = 255;
    }
  }

  const hexless: RgbaBuffer = { data: hexlessData, width, height };
  const hexmap: RgbaBuffer = { data: new Uint8ClampedArray(hexlessData), width, height };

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
      if (center.x < -150 || center.x > width + 150 || center.y < -150 || center.y > height + 150) {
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

describe('grid detection', () => {
  it('recovers the grid from paired images in either orientation', () => {
    for (const [orientation, scale, x, y, yTolerance] of [
      ['flat-top', 18, 41.5, 63, 1.5],
      ['pointy-top', 16, 52, 38, 1.8],
    ] as const) {
      const { hexless, hexmap } = makeSyntheticMapBuffers(720, 720, orientation, scale, x, y);
      const grid = detectHexGridFromPairedBuffers(hexless, hexmap, { hexMiles: 6 });
      expect.soft(grid, orientation).toMatchObject({ method: 'paired-diff', orientation });
      expect.soft(grid.flatToFlatPx, orientation).toBeCloseTo(scale * 6, 0);
      expect.soft(grid.pixelsPerMile, orientation).toBeCloseTo(scale, 0);
      expect.soft(Math.abs(grid.originX - x), orientation).toBeLessThan(1.8);
      expect.soft(Math.abs(grid.originY - y), orientation).toBeLessThan(yTolerance);
      if (orientation === 'flat-top') expect(grid.confidence).toBe('high');
    }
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

  it('rejects mismatched dimensions, empty buffers and invalid RGBA lengths', () => {
    const a: RgbaBuffer = { data: new Uint8ClampedArray(100 * 100 * 4), width: 100, height: 100 };
    const b: RgbaBuffer = { data: new Uint8ClampedArray(120 * 100 * 4), width: 120, height: 100 };
    expect(() => detectHexGridFromPairedBuffers(a, b)).toThrow(/matching|identical/i);

    expect(() =>
      detectHexGridFromSingleBuffer({ width: 10, height: 10, data: new Uint8ClampedArray(12) }),
    ).toThrow(/RGBA buffer length/i);
    expect(() =>
      detectHexGridFromPairedBuffers(
        { width: 0, height: 10, data: new Uint8ClampedArray(0) },
        { width: 0, height: 10, data: new Uint8ClampedArray(0) },
      ),
    ).toThrow(/dimensions/i);
  });
});

describe('saved map references', () => {
  it('matches discovered local maps by exact or case-insensitive filename rather than picking first', () => {
    const discovered = [
      { name: 'hexmap.jpg', url: '/__local-maps/hexmap.jpg' },
      { name: 'Arrat_Hexless.webp', url: '/__local-maps/Arrat_Hexless.webp' },
      { name: 'map with hexes.webp', url: '/__local-maps/map%20with%20hexes.webp' },
    ];
    expect(
      findMatchingLocalReferenceMap(discovered, { fileName: 'Arrat_Hexless.webp', width: 4096, height: 3072 })
        ?.url,
    ).toBe('/__local-maps/Arrat_Hexless.webp');

    expect(
      findMatchingLocalReferenceMap(discovered, { fileName: 'arrat_hexless.webp', width: 4096, height: 3072 })
        ?.url,
    ).toBe('/__local-maps/Arrat_Hexless.webp');

    expect(
      findMatchingLocalReferenceMap(discovered, { fileName: 'custom-640x480.png', width: 640, height: 480 }),
    ).toBeNull();
  });

  it('prefers a case-exact Windows path and never guesses between case variants', () => {
    const maps = [{ name: 'West/Realm.png' }, { name: 'west/realm.png' }];
    const saved = { fileName: 'west\\realm.png', width: 800, height: 600 };
    expect(findMatchingLocalReferenceMap(maps, saved)).toBe(maps[1]);
    expect(findMatchingLocalReferenceMap(maps, { ...saved, fileName: 'WEST/REALM.PNG' })).toBeNull();
  });

  it('detects missing raster, wrong filename, wrong dimensions, and matched maps cleanly', () => {
    const saved: CampaignMapReference = { fileName: 'arrat-640.png', width: 640, height: 480 };

    const onSample = evaluateMapReferenceMatch(saved, {
      name: 'Sample Sheet',
      width: 2400,
      height: 1600,
      source: 'sample',
    });
    expect(onSample.status).toBe('mismatch');
    if (onSample.status === 'mismatch') {
      expect(onSample.reason).toBe('missing-raster');
      expect(onSample.expected).toEqual(saved);
    }

    const wrongFile = evaluateMapReferenceMatch(saved, {
      name: 'other.png',
      width: 640,
      height: 480,
      source: 'local-reference',
    });
    expect(wrongFile.status).toBe('mismatch');
    if (wrongFile.status === 'mismatch') expect(wrongFile.reason).toBe('different-file');

    const wrongDims = evaluateMapReferenceMatch(saved, {
      name: 'arrat-640.png',
      width: 1280,
      height: 960,
      source: 'file',
    });
    expect(wrongDims.status).toBe('mismatch');
    if (wrongDims.status === 'mismatch') expect(wrongDims.reason).toBe('different-dimensions');

    expect(
      evaluateMapReferenceMatch(saved, { name: 'ARRAT-640.PNG', width: 640, height: 480, source: 'file' }).status,
    ).toBe('matched');

    const nested = { ...saved, fileName: 'west/arrat-640.png' };
    const winNested = { ...saved, fileName: 'west\\arrat-640.png' };
    const picked = { name: saved.fileName!, width: 640, height: 480, source: 'file' as const };
    expect(evaluateMapReferenceMatch(nested, picked).status).toBe('matched');
    expect(evaluateMapReferenceMatch(winNested, picked).status).toBe('matched');
    expect(
      evaluateMapReferenceMatch(winNested, { ...picked, name: 'west/arrat-640.png', source: 'local-reference' }).status,
    ).toBe('matched');
    expect(
      findMatchingLocalReferenceMap([{ name: 'west/arrat-640.png' }], winNested),
    ).toEqual({ name: 'west/arrat-640.png' });
    expect(evaluateMapReferenceMatch(nested, { ...picked, name: 'east/arrat-640.png', source: 'local-reference' }))
      .toMatchObject({ status: 'mismatch', reason: 'different-file' });
    expect(evaluateMapReferenceMatch({ ...saved, fileName: null }, { ...picked, source: 'sample' }))
      .toMatchObject({ status: 'mismatch', reason: 'missing-raster' });

    expect(
      evaluateMapReferenceMatch(
        { fileName: null, width: 0, height: 0 },
        { name: 'Sample Sheet', width: 2400, height: 1600, source: 'sample' },
      ).status,
    ).toBe('none');
  });
});
interface MockResponseResult {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  nextCalled: boolean;
}

function invokeMiddleware(
  middleware: ReturnType<typeof createLocalMapsMiddleware>,
  url: string,
  method = 'GET',
): Promise<MockResponseResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const headers: Record<string, string> = {};
    let settled = false;
    let nextCalled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({ statusCode: mockRes.statusCode, headers, body: Buffer.concat(chunks), nextCalled });
    };

    const mockRes = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        callback();
      },
    }) as unknown as ServerResponse & { statusCode: number; headersSent: boolean };

    mockRes.statusCode = 200;
    mockRes.headersSent = false;
    mockRes.setHeader = ((name: string, value: string | number | readonly string[]) => {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return mockRes;
    }) as ServerResponse['setHeader'];

    const origEnd = mockRes.end.bind(mockRes);
    mockRes.end = ((...args: unknown[]) => {
      mockRes.headersSent = true;
      const result = (origEnd as (...a: unknown[]) => ServerResponse)(...args);
      finish();
      return result;
    }) as ServerResponse['end'];

    mockRes.on('finish', finish);
    mockRes.on('close', finish);

    const mockReq = { method, url } as IncomingMessage;

    middleware(mockReq, mockRes, () => {
      nextCalled = true;
      finish();
    });
  });
}

describe('local map files', () => {
  let tmpRoot: string;
  let refsDir: string;
  let outsideDir: string;
  let middleware: ReturnType<typeof createLocalMapsMiddleware>;

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'c1028-local-maps-'));
    refsDir = path.join(tmpRoot, 'references');
    outsideDir = path.join(tmpRoot, 'outside');
    fs.mkdirSync(refsDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    fs.writeFileSync(path.join(refsDir, 'valid.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(refsDir, 'vector.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    fs.writeFileSync(path.join(refsDir, 'notes.txt'), 'not an image');
    fs.mkdirSync(path.join(refsDir, 'dir-as-image.png'), { recursive: true });
    fs.writeFileSync(path.join(outsideDir, 'secret.png'), Buffer.from([1, 2, 3, 4]));
    fs.symlinkSync(path.join(outsideDir, 'secret.png'), path.join(refsDir, 'escaped-link.png'));

    middleware = createLocalMapsMiddleware(refsDir);
  });

  afterAll(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('returns a client error for invalid, escaped or missing files', async () => {
    const failures = [
      ['http://[::1', 400],
      ['/__local-maps/%E0%A4%A.png', 400],
      ['/__local-maps/..%2Foutside%2Fsecret.png', 403],
      ['/__local-maps/escaped-link.png', 403],
      ['/__local-maps/notes.txt', 404],
      ['/__local-maps/missing.png', 404],
      ['/__local-maps/dir-as-image.png', 404],
    ] as const;
    for (const [url, status] of failures)
      expect.soft((await invokeMiddleware(middleware, url)).statusCode, url).toBe(status);
    expect((await invokeMiddleware(middleware, '/__local-maps/valid.png', 'POST')).nextCalled).toBe(true);
  });

  it('serves valid PNG with nosniff and SVG with both nosniff and sandbox CSP', async () => {
    const pngRes = await invokeMiddleware(middleware, '/__local-maps/valid.png');
    expect(pngRes.statusCode).toBe(200);
    expect(pngRes.headers['content-type']).toBe('image/png');
    expect(pngRes.headers['x-content-type-options']).toBe('nosniff');
    expect(pngRes.headers['content-security-policy']).toBeUndefined();
    expect(pngRes.body).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const svgRes = await invokeMiddleware(middleware, '/__local-maps/vector.svg');
    expect(svgRes.statusCode).toBe(200);
    expect(svgRes.headers['content-type']).toBe('image/svg+xml');
    expect(svgRes.headers['x-content-type-options']).toBe('nosniff');
    expect(svgRes.headers['content-security-policy']).toBe('sandbox');

    const listRes = await invokeMiddleware(middleware, '/__local-maps/list');
    expect(listRes.statusCode).toBe(200);
    expect(listRes.headers['x-content-type-options']).toBe('nosniff');
    const parsed = JSON.parse(listRes.body.toString('utf8')) as { maps: Array<{ name: string }> };
    expect(parsed.maps.some((m) => m.name === 'valid.png')).toBe(true);
  });
});
