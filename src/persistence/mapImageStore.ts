import { evaluateMapReferenceMatch, type CampaignMapReference } from './campaignFile';

export interface MapImageInfo {
  id: string;
  name: string;
  type: string;
  size: number;
  width: number;
  height: number;
  lastUsed: number;
}

export interface MapImageStore {
  list(): Promise<MapImageInfo[]>;
  get(id: string): Promise<Blob | undefined>;
  put(info: MapImageInfo, blob: Blob): Promise<void>;
  touch(id: string, lastUsed: number): Promise<void>;
  remove(id: string): Promise<void>;
}

export function matchesMap(info: MapImageInfo, ref: CampaignMapReference): boolean {
  return info.name === ref.fileName && info.width === ref.width && info.height === ref.height;
}

// Only use a basename or partial legacy reference for a file the user chose.
// Automatic matching of imported documents still requires a full exact match.
export function matchesChosenMap(ref: CampaignMapReference, name: string, width: number, height: number) {
  return evaluateMapReferenceMatch(ref, { name, width, height, source: 'file' }).status === 'matched';
}

function validInfo(value: MapImageInfo): boolean {
  return value != null && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string' && value.name.length > 0 && typeof value.type === 'string' &&
    Number.isSafeInteger(value.size) && value.size > 0 && Number.isFinite(value.lastUsed) &&
    Number.isSafeInteger(value.width) && value.width > 0 &&
    Number.isSafeInteger(value.height) && value.height > 0;
}

// Hash the original file only on insertion. Identical bytes under a new name
// must remain addressable by that name for portable campaign references.
export async function describeMap(file: File, width: number, height: number): Promise<MapImageInfo> {
  const { name, type, size } = file;
  let id: string;
  // Web Crypto requires the entire input in memory in addition to the decoded map.
  if (globalThis.crypto?.subtle && size <= 64 * 1024 * 1024) {
    const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const hash = Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
    id = `${hash}:${name}`;
  } else {
    // Keep distinct entries when hashing is unavailable or too memory-intensive.
    id = globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}-${Date.now()}`;
  }
  return { id, name, type, size, width, height, lastUsed: Date.now() };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) throw new Error('Browser map storage is unavailable.');
    const request = indexedDB.open('c1028.map-images', 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Map storage is blocked. Close other campaign tabs and retry.'));
    };
    request.onupgradeneeded = () => {
      if (blocked) {
        request.transaction?.abort();
        return;
      }
      request.result.createObjectStore('maps', { keyPath: 'id' });
      request.result.createObjectStore('images');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// Keep metadata and bytes in separate stores so listing a large collection
// never reads the images. Resolve writes only after the whole transaction commits.
async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  start: (tx: IDBTransaction) => () => T,
): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      tx.onabort = () => reject(tx.error ?? new Error('Map storage operation was cancelled.'));
      try {
        const result = start(tx);
        tx.oncomplete = () => {
          try { resolve(result()); } catch (error) { reject(error); }
        };
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export const mapImageStore: MapImageStore = {
  list: () => transact(['maps'], 'readonly', (tx) => {
    const request = tx.objectStore('maps').getAll();
    return () => {
      if (!request.result.every(validInfo)) throw new Error('Damaged map list. Open the original file to continue.');
      return request.result;
    };
  }),
  get: (id) => transact(['images'], 'readonly', (tx) => {
    const request = tx.objectStore('images').get(id);
    return () => request.result;
  }),
  put: (info, blob) => transact(['maps', 'images'], 'readwrite', (tx) => {
    tx.objectStore('maps').put(info);
    tx.objectStore('images').put(blob, info.id);
    return () => undefined;
  }),
  touch: (id, lastUsed) => transact(['maps'], 'readwrite', (tx) => {
    const maps = tx.objectStore('maps');
    const read = maps.get(id);
    read.onsuccess = () => {
      // A concurrent removal must never recreate an orphaned entry.
      if (read.result) maps.put({ ...read.result, lastUsed });
    };
    return () => undefined;
  }),
  remove: (id) => transact(['maps', 'images'], 'readwrite', (tx) => {
    tx.objectStore('maps').delete(id);
    tx.objectStore('images').delete(id);
    return () => undefined;
  }),
};
