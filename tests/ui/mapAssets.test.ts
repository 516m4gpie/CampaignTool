import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchLocalReferenceMaps,
  isSupportedImageFile,
  loadImageFromFile,
  loadImageFromUrl,
} from '../../src/map/imageLoader';
import { createSampleCartographicMap } from '../../src/map/sampleMap';
import { describeMap, mapImageStore } from '../../src/persistence/mapImageStore';
import { matchBrowserMap } from '../../src/persistence/useMapLibrary';
import { formatGp, formatGpCompact, formatSigned, formatSignedDelta } from '../../src/utils/formatters';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('browser map storage', () => {
  it('distinguishes content, names, dimensions and a competing local-file match', async () => {
    const info = (data: string, name = 'map.png') => describeMap(new File([data], name), 8, 6);
    const first = await info('abc');
    expect((await info('abc')).id).toBe(first.id);
    expect((await info('xyz')).id).not.toBe(first.id);
    expect((await info('abc', 'copy.png')).id).not.toBe(first.id);
    const local = { name: first.name, url: '/local' };
    const ref = { fileName: first.name, width: 8, height: 6 };
    expect(matchBrowserMap({ ...ref, height: 3 }, [first], null, null)).toBeNull();
    expect(matchBrowserMap(ref, [first], local, null)).toBe('ambiguous');
    expect(matchBrowserMap(ref, [first], local, 'local')).toBe(local);
    expect(matchBrowserMap(ref, [first], local, { id: first.id })).toBe(first);
  });

  it('rejects blocked upgrades, closes a late connection and propagates transaction aborts', async () => {
    const request = {} as IDBOpenDBRequest;
    vi.stubGlobal('indexedDB', { open: () => request });
    const close = vi.fn();
    const tx = { objectStore: () => ({ getAll: () => ({ result: [] }) }), error: new Error('aborted') };
    Object.assign(request, { result: { close, transaction: () => tx } });
    const blocked = mapImageStore.list();
    request.onblocked!(new Event('blocked') as IDBVersionChangeEvent);
    await expect(blocked).rejects.toThrow(/blocked/i);
    request.onsuccess!(new Event('success'));
    expect(close).toHaveBeenCalledOnce();
    const read = mapImageStore.list();
    request.onsuccess!(new Event('success'));
    await Promise.resolve();
    (tx as unknown as IDBTransaction).onabort!(new Event('abort'));
    await expect(read).rejects.toThrow('aborted');
    expect(close).toHaveBeenCalledTimes(2);
  });
});

describe('canvas fallback', () => {
  it('renders a fallback canvas or reports a missing 2D context', () => {
    const gradient = { addColorStop: vi.fn() };
    const noop = vi.fn();
    const mockCtx = {
      save: noop,
      restore: noop,
      fillRect: noop,
      strokeRect: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      translate: noop,
      rotate: noop,
      createRadialGradient: vi.fn(() => gradient),
      createLinearGradient: vi.fn(() => gradient),
    };
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(mockCtx as unknown as CanvasRenderingContext2D);

    const sample = createSampleCartographicMap();
    expect(sample).toMatchObject({ source: 'sample', width: 2400, height: 1600 });
    expect(sample.name).toContain('Sample');
    expect(sample.element).toBeInstanceOf(HTMLCanvasElement);
    context.mockReturnValue(null);
    expect(() => createSampleCartographicMap()).toThrow(/2D canvas context/i);
  });
});

describe('image loading', () => {
  it('filters by extension and MIME type before decoding', async () => {
    expect(isSupportedImageFile(new File(['x'], 'arrat.webp', { type: 'image/webp' }))).toBe(true);
    expect(isSupportedImageFile(new File(['x'], 'arrat.PNG', { type: '' }))).toBe(true);
    expect(isSupportedImageFile(new File(['x'], 'map.svg', { type: '' }))).toBe(true);
    expect(isSupportedImageFile(new File(['{}'], 'save.json', { type: 'application/json' }))).toBe(false);
    expect(isSupportedImageFile(new File(['hi'], 'notes.txt', { type: 'text/plain' }))).toBe(false);
    const badFile = new File(['{}'], 'campaign.json', { type: 'application/json' });
    await expect(loadImageFromFile(badFile)).rejects.toThrow(/Unsupported file/i);
  });

  it('resolves valid image dimensions and revokes object URLs on error or zero size', async () => {
    const origImage = globalThis.Image;
    try {
      class SuccessImage {
        decoding = '';
        naturalWidth = 1200;
        naturalHeight = 900;
        width = 1200;
        height = 900;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
        async decode() {}
      }
      globalThis.Image = SuccessImage as unknown as typeof Image;

      const loaded = await loadImageFromUrl('/maps/arrat.webp', 'arrat.webp', 'local-reference');
      expect(loaded).toMatchObject({ width: 1200, height: 900, source: 'local-reference' });

      const revoke = vi.spyOn(URL, 'revokeObjectURL');
      const selected = await loadImageFromFile(new File(['image'], 'map.png', { type: 'image/png' }));
      expect(selected).toMatchObject({ name: 'map.png', width: 1200, height: 900, source: 'file' });
      expect(revoke).not.toHaveBeenCalled();
      selected.revoke?.();
      expect(revoke).toHaveBeenCalledWith(expect.stringMatching(/^blob:/));

      // Zero-dimension image should reject and invoke revoke()
      class ZeroImage extends SuccessImage {
        naturalWidth = 0;
        naturalHeight = 0;
        width = 0;
        height = 0;
      }
      globalThis.Image = ZeroImage as unknown as typeof Image;
      const revokeZero = vi.fn();
      await expect(loadImageFromUrl('blob:zero', 'empty.png', 'file', revokeZero)).rejects.toThrow(
        /invalid dimensions/i,
      );
      expect(revokeZero).toHaveBeenCalledTimes(1);

      // Decode failure should reject and invoke revoke()
      class FailingImage {
        decoding = '';
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onerror?.());
        }
      }
      globalThis.Image = FailingImage as unknown as typeof Image;
      const revokeFail = vi.fn();
      await expect(loadImageFromUrl('blob:bad', 'corrupt.png', 'file', revokeFail)).rejects.toThrow(
        /Failed to decode image/i,
      );
      expect(revokeFail).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.Image = origImage;
    }
  });

  it('fetchLocalReferenceMaps parses valid JSON lists and safely handles non-JSON / errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        maps: [
          { name: 'hexmap.webp', url: '/__local-maps/file?name=hexmap.webp' },
          { name: 123, url: '/bad' },
          null,
        ],
      }),
    } as unknown as Response);

    const list = await fetchLocalReferenceMaps();
    expect(fetch).toHaveBeenCalledWith('/__local-maps/list', { cache: 'no-store' });
    expect(list).toEqual([{ name: 'hexmap.webp', url: '/__local-maps/file?name=hexmap.webp' }]);

    // Non-JSON content-type returns []
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ 'content-type': 'text/html' }),
      json: async () => ({ maps: [] }),
    } as unknown as Response);
    expect(await fetchLocalReferenceMaps()).toEqual([]);

    // Network failure returns []
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
    expect(await fetchLocalReferenceMaps()).toEqual([]);
  });
});

it('formats gp, compact gp, signed integers, and signed deltas cleanly', () => {
  expect(formatGp(Number.NaN)).toBe('0');
  expect(formatGp(Number.POSITIVE_INFINITY)).toBe('0');
  expect(formatGp(-0)).toBe('0');
  expect(formatGp(-0.001)).toBe('0');
  expect(formatGp(1250)).toBe((1250).toLocaleString());
  expect(formatGp(12.5)).toBe(
    (12.5).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  );

  expect(formatGpCompact(Number.NaN)).toBe('0 gp');
  expect(formatGpCompact(1500.4)).toBe(`${(1500).toLocaleString()} gp`);
  expect(formatGpCompact(42.25)).toBe(`${(42.25).toLocaleString(undefined, { maximumFractionDigits: 2 })} gp`);

  expect(formatSigned(0)).toBe('+0');
  expect(formatSigned(-0)).toBe('+0');
  expect(formatSigned(3)).toBe('+3');
  expect(formatSigned(-2)).toBe('-2');

  expect(formatSignedDelta(0, ' fam')).toBe('0 fam');
  expect(formatSignedDelta(-0.04, ' gp')).toBe('0 gp');
  expect(formatSignedDelta(12.34, ' gp')).toBe('+12.3 gp');
  expect(formatSignedDelta(-5, '%')).toBe('-5%');
});
