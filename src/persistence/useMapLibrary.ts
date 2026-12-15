import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadImageFromFile, type LoadedMapImage, type LocalReferenceMapEntry } from '../map/imageLoader';
import { hasSavedMapReference, readStoredCampaignRevision, type CampaignMapReference } from './campaignFile';
import { describeMap, mapImageStore, matchesChosenMap, matchesMap, type MapImageInfo } from './mapImageStore';

const CHOICE_KEY = 'c1028.map-choice.v1';

// The hint belongs to one local autosave. Imported JSON never carries it.
// 'missing' prevents e.g. a deleted image being replaced by a namesake.
type Choice = 'local' | 'missing' | { id: string } | null;

function readChoice(storage: Storage | null, revision: string | null, ref: CampaignMapReference): Choice {
  if (!revision) return null;
  try {
    const saved = JSON.parse(storage?.getItem(CHOICE_KEY) ?? 'null');
    if (saved?.revision !== revision || saved.fileName !== ref.fileName ||
        saved.width !== ref.width || saved.height !== ref.height) return null;
    const value = saved.choice;
    if (value === 'local' || value === 'missing') return value;
    return typeof value?.id === 'string' ? { id: value.id } : null;
  } catch {
    return null;
  }
}

export function matchBrowserMap(
  ref: CampaignMapReference,
  items: MapImageInfo[],
  local: LocalReferenceMapEntry | null,
  choice: Choice,
): MapImageInfo | LocalReferenceMapEntry | 'ambiguous' | null {
  if (choice === 'local') return local;
  if (choice === 'missing') return null;
  if (choice) return items.find((item) =>
    item.id === choice.id && matchesChosenMap(ref, item.name, item.width, item.height)) ?? null;
  const matches = items.filter((item) => matchesMap(item, ref));
  if (matches.length > 1 || (local && matches.length)) return 'ambiguous';
  return matches[0] ?? local;
}

export async function readBrowserMap(info: MapImageInfo): Promise<File> {
  const blob = await mapImageStore.get(info.id);
  if (!(blob instanceof Blob) || blob.size !== info.size) {
    throw new Error('Stored map is missing or damaged. Reopen the original file.');
  }
  return new File([blob], info.name, { type: info.type });
}

export async function decodeBrowserMap(file: File, info: MapImageInfo): Promise<LoadedMapImage> {
  const loaded = await loadImageFromFile(file);
  if (loaded.width !== info.width || loaded.height !== info.height) {
    loaded.revoke?.();
    throw new Error('Stored map dimensions changed. Reopen the original file.');
  }
  return loaded;
}

function storageMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'QuotaExceededError') return 'Browser storage is full.';
  return error instanceof Error ? error.message : 'Browser map storage is unavailable.';
}

export function useMapLibrary(
  storage: Storage | null,
  initialRevision: string | null,
  reference: CampaignMapReference,
) {
  const [initialChoice] = useState(() => readChoice(storage, initialRevision, reference));
  const committed = useRef({ revision: initialRevision, reference });
  const [choice, setChoice] = useState<Choice>(initialChoice);
  const [items, setItems] = useState<MapImageInfo[]>([]);
  const [active, setActive] = useState<{
    file: File; width: number; height: number; id: string | null;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [ambiguous, setAmbiguous] = useState(false);
  const [removing, setRemoving] = useState(false);
  const reads = useRef(0);
  const writes = useRef(0);

  const remember = useCallback((revision: string | null) => {
    if (!storage || !revision || !hasSavedMapReference(reference)) return;
    try {
      if (readStoredCampaignRevision(storage) !== revision) return;
      storage.setItem(CHOICE_KEY, JSON.stringify({ ...reference, revision, choice }));
    } catch {
      // A best-effort hint must never pause or override the campaign autosave.
    }
  }, [storage, reference, choice]);

  // A pagehide flush may be the last thing this tab does. Link the hint to
  // the new revision in that same call, without waiting for another render.
  const onSaved = useCallback((revision: string) => {
    if (committed.current.revision === revision && committed.current.reference === reference) return;
    committed.current = { revision, reference };
    remember(revision);
  }, [reference, remember]);

  // An ID can change independently of the JSON (a completed cache write,
  // deletion or another copy with the same name and dimensions). Importing
  // creates a new reference object even if the name and dimensions match.
  // Wait for that document to save before replacing the old campaign's hint.
  useLayoutEffect(() => {
    if (choice && committed.current.reference === reference) remember(committed.current.revision);
  }, [reference, choice, remember]);

  const refresh = useCallback(async () => {
    const token = ++reads.current;
    try {
      const maps = await mapImageStore.list();
      if (token !== reads.current) return null;
      setItems(maps);
      // Refresh can also discover removals made in another tab.
      setActive((prev) => prev?.id && !maps.some((map) => map.id === prev.id)
        ? { ...prev, id: null } : prev);
      setError('');
      return maps;
    } catch (err) {
      if (token === reads.current) setError(storageMessage(err));
      return null;
    }
  }, []);

  const cancelWrite = useCallback(() => {
    writes.current++;
    setSaving(false);
  }, []);

  useEffect(() => () => {
    reads.current++;
    writes.current++;
  }, []);

  const save = useCallback(async (file: File, width: number, height: number) => {
    const token = ++writes.current;
    setSaving(true);
    setError('');
    try {
      const info = await describeMap(file, width, height);
      if (token !== writes.current) return;
      await mapImageStore.put(info, file);
      if (token !== writes.current) return;
      setActive({ file, width, height, id: info.id });
      setChoice({ id: info.id });
      void refresh();
    } catch (err) {
      if (token === writes.current) setError(storageMessage(err));
    } finally {
      if (token === writes.current) setSaving(false);
    }
  }, [refresh]);

  const opened = useCallback((map: LoadedMapImage, file?: File, stored?: MapImageInfo) => {
    cancelWrite();
    setAmbiguous(false);
    setActive(file ? { file, width: map.width, height: map.height, id: stored?.id ?? null } : null);
    if (!file) {
      setChoice('local');
    } else if (stored) {
      setError('');
      setChoice({ id: stored.id });
      const now = Date.now();
      setItems((prev) => prev.map((item) => item.id === stored.id ? { ...item, lastUsed: now } : item));
      const token = writes.current;
      void mapImageStore.touch(stored.id, now).catch((err) => {
        if (token === writes.current) setError(storageMessage(err));
      });
    } else {
      setChoice('missing');
      void save(file, map.width, map.height);
    }
  }, [cancelWrite, save]);

  const remove = useCallback(async (id: string) => {
    setRemoving(true);
    try {
      await mapImageStore.remove(id);
      setActive((prev) => prev?.id === id ? { ...prev, id: null } : prev);
      setChoice((prev) => prev && typeof prev === 'object' && prev.id === id ? 'missing' : prev);
      await refresh();
    } catch (err) {
      setError(storageMessage(err));
    } finally {
      setRemoving(false);
    }
  }, [refresh]);

  const adoptCurrentMap = useCallback((source: LoadedMapImage['source']) => {
    setAmbiguous(false);
    if (source === 'local-reference') setChoice('local');
    else setChoice(active?.id ? { id: active.id } : 'missing');
  }, [active]);

  return {
    items, active, saving, removing, error, ambiguous, initialChoice, onSaved,
    unresolved: choice === null,
    setAmbiguous, setChoice, refresh, opened, adoptCurrentMap, cancelWrite, save, remove,
  };
}
