import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CAMPAIGN_STORAGE_META_KEY,
  saveCampaignToStorage,
  serializeCampaignDocument,
  type CampaignDocumentV6,
  type CampaignStorageReadFailure,
} from './campaignFile';

/**
 * Browser autosave status. Anything other than `ok` means edits made in this
 * tab may not be in browser storage and the GM should be told persistently.
 */
export type AutosaveState =
  | { kind: 'ok'; lastSavedAt: string | null }
  | { kind: 'failed'; error: string; lastSavedAt: string | null }
  | { kind: 'paused-recovery'; failures: CampaignStorageReadFailure[]; lastSavedAt: null }
  | { kind: 'paused-conflict'; lastSavedAt: string | null };

interface UseCampaignAutosaveArgs {
  storage: Storage;
  initialFailures: CampaignStorageReadFailure[];
  initialRevision: string | null;
  /**
   * Campaign as loaded from the current storage key, or `null` if it came from
   * a legacy key / fresh start (and therefore must be written once).
   */
  initialStoredDocument: CampaignDocumentV6 | null;
  /** Autosave waits until the app has finished its startup work (e.g. map discovery). */
  enabled: boolean;
  /** Must change identity whenever saved campaign content changes. */
  buildDocument: () => CampaignDocumentV6;
}

/** Serialization ignoring the volatile `updatedAt`, used to skip no-op writes. */
function contentKey(doc: CampaignDocumentV6): string {
  // Fixed placeholder: the serializer replaces an empty updatedAt with "now".
  return serializeCampaignDocument({ ...doc, updatedAt: '1970-01-01T00:00:00.000Z' });
}

export interface CampaignAutosaveControls {
  state: AutosaveState;
  /** Retries a failed save with the normal stale-tab check. */
  retry: () => void;
  /** Explicit GM choice: write this tab's campaign even over newer/unreadable storage. */
  overwriteStorage: () => void;
}

/**
 * Autosaves on every change of `buildDocument`, but never silently:
 * - pauses when startup could not read existing storage (no blank overwrite);
 * - pauses when another tab has written a newer revision (no stale overwrite);
 * - reports quota/storage errors instead of swallowing them.
 */
export function useCampaignAutosave({
  storage,
  initialFailures,
  initialRevision,
  initialStoredDocument,
  enabled,
  buildDocument,
}: UseCampaignAutosaveArgs): CampaignAutosaveControls {
  const revisionRef = useRef<string | null>(initialRevision);
  const [state, setState] = useState<AutosaveState>(() =>
    initialFailures.length > 0
      ? { kind: 'paused-recovery', failures: initialFailures, lastSavedAt: null }
      : { kind: 'ok', lastSavedAt: null },
  );
  const pausedRef = useRef(initialFailures.length > 0);
  const lastSavedAtRef = useRef<string | null>(null);
  // Content currently in storage as far as this tab knows. Writes of identical
  // content are skipped so merely opening a tab never displaces another tab.
  const storedContentRef = useRef<string | null | undefined>(undefined);
  if (storedContentRef.current === undefined) {
    storedContentRef.current = initialStoredDocument ? contentKey(initialStoredDocument) : null;
  }

  const save = useCallback(
    (mode: 'auto' | 'retry' | 'force') => {
      const doc = buildDocument();
      const key = contentKey(doc);
      if (mode === 'auto' && key === storedContentRef.current) return;
      const result = saveCampaignToStorage(
        storage,
        doc,
        mode === 'force' ? {} : { expectedRevision: revisionRef.current },
      );
      if (result.ok) {
        storedContentRef.current = key;
        revisionRef.current = result.revision;
        lastSavedAtRef.current = result.savedAt;
        pausedRef.current = false;
        setState({ kind: 'ok', lastSavedAt: result.savedAt });
      } else if (result.reason === 'conflict') {
        pausedRef.current = true;
        setState({ kind: 'paused-conflict', lastSavedAt: lastSavedAtRef.current });
      } else {
        setState({ kind: 'failed', error: result.error, lastSavedAt: lastSavedAtRef.current });
      }
    },
    [storage, buildDocument],
  );

  useEffect(() => {
    if (!enabled || pausedRef.current) return;
    save('auto');
  }, [save, enabled]);

  // Detect writes from other tabs immediately, before this tab next edits.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== storage) return;
      if (event.key !== CAMPAIGN_STORAGE_META_KEY && event.key !== null) return;
      if (event.key === CAMPAIGN_STORAGE_META_KEY && event.newValue === revisionRef.current) return;
      if (pausedRef.current) return;
      pausedRef.current = true;
      setState({ kind: 'paused-conflict', lastSavedAt: lastSavedAtRef.current });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [storage]);

  // Warn before closing/reloading while this tab holds unsaved edits.
  const hasUnsaved = state.kind !== 'ok';
  useEffect(() => {
    if (!hasUnsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsaved]);

  const retry = useCallback(() => save('retry'), [save]);
  const overwriteStorage = useCallback(() => save('force'), [save]);

  return { state, retry, overwriteStorage };
}
