import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadImageFromFile,
  loadImageFromUrl,
} from '../../src/map/imageLoader';
import { mapImageStore } from '../../src/persistence/mapImageStore';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('browser map storage', () => {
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

describe('image loading', () => {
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
});
