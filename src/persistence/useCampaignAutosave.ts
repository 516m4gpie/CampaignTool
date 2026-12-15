import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CAMPAIGN_STORAGE_KEY,
  CAMPAIGN_STORAGE_META_KEY,
  embeddedCampaignRevision,
  prepareSerializedCampaign,
  saveCampaignToStorage,
  type CampaignDocument,
  type CampaignStorageReadFailure,
} from './campaignFile';

/**
 * Default coalescing window for automatic browser saves. Rapid edits (typing,
 * slider drags, territory brush strokes) coalesce into a single save shortly
 * after the user pauses, while `pagehide`, `visibilitychange`, and
 * `beforeunload` flush any pending save synchronously.
 */
export const AUTOSAVE_DEBOUNCE_MS = 300;

/**
 * Browser autosave status. Anything other than `ok` means edits made in this
 * tab may not be in browser storage and the GM should be told persistently.
 */
export type AutosaveState =
  | { kind: 'ok'; lastSavedAt: string | null }
  | { kind: 'unavailable'; lastSavedAt: null }
  | { kind: 'failed'; error: string; lastSavedAt: string | null }
  | { kind: 'paused-recovery'; failures: CampaignStorageReadFailure[]; lastSavedAt: null }
  | { kind: 'paused-conflict'; lastSavedAt: string | null };

export interface CampaignAutosaveControllerArgs {
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  initialFailures: CampaignStorageReadFailure[];
  initialRevision: string | null;
  /**
   * Campaign as loaded from the current storage key, or `null` if it came from
   * a legacy key / fresh start (and therefore must be written once).
   */
  initialStoredDocument: CampaignDocument | null;
  /** Coalescing delay in milliseconds (defaults to `AUTOSAVE_DEBOUNCE_MS`). */
  debounceMs?: number;
  onStateChange?: (state: AutosaveState) => void;
  /** Runs synchronously on a successful save or content match, including during pagehide. */
  onSaved?: (revision: string) => void;
  scheduleTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancelTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

function initialAutosaveState(
  storage: CampaignAutosaveControllerArgs['storage'],
  failures: CampaignStorageReadFailure[],
): AutosaveState {
  if (!storage) return { kind: 'unavailable', lastSavedAt: null };
  if (failures.length) return { kind: 'paused-recovery', failures, lastSavedAt: null };
  return { kind: 'ok', lastSavedAt: null };
}

export interface CampaignAutosaveController {
  getState: () => AutosaveState;
  hasPending: () => boolean;
  schedule: (buildDocument: () => CampaignDocument) => void;
  /** Synchronously flushes any queued debounced autosave; returns `true` when state is `ok`. */
  flush: () => boolean;
  retry: (buildDocument?: () => CampaignDocument) => void;
  overwriteStorage: (buildDocument?: () => CampaignDocument) => void;
  handleExternalStorageEvent: (event: {
    key: string | null;
    newValue: string | null;
    storageArea?: unknown;
  }) => void;
  dispose: () => void;
}

/**
 * Pure, timer-injectable state machine for coalesced, conflict-aware browser
 * autosave. Keeps rapid edits off the main thread while guaranteeing prompt
 * persistence after edits finish or before the tab closes/hides.
 */
export function createCampaignAutosaveController({
  storage,
  initialFailures,
  initialRevision,
  initialStoredDocument,
  debounceMs = AUTOSAVE_DEBOUNCE_MS,
  onStateChange,
  onSaved,
  scheduleTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
  cancelTimer = (id) => globalThis.clearTimeout(id),
}: CampaignAutosaveControllerArgs): CampaignAutosaveController {
  let revision: string | null = initialRevision;
  let paused = !storage || initialFailures.length > 0;
  let lastSavedAt: string | null = null;
  let state: AutosaveState = initialAutosaveState(storage, initialFailures);

  // Lazily initialized on the first save so startup mount does zero serialization.
  let storedContentKey: string | null | undefined = undefined;
  let latestBuildDocument: (() => CampaignDocument) | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;

  const setState = (next: AutosaveState) => {
    state = next;
    onStateChange?.(next);
  };

  const clearPendingTimer = () => {
    if (pendingTimer !== null) {
      cancelTimer(pendingTimer);
      pendingTimer = null;
    }
  };

  const ensureStoredContentKey = () => {
    if (storedContentKey === undefined) {
      storedContentKey = initialStoredDocument
        ? prepareSerializedCampaign(initialStoredDocument).contentKey
        : null;
    }
  };

  const runSave = (mode: 'auto' | 'retry' | 'force') => {
    if (!storage || !latestBuildDocument) return;
    ensureStoredContentKey();

    const doc = latestBuildDocument();
    const prepared = prepareSerializedCampaign(doc);
    if (mode === 'auto' && prepared.contentKey === storedContentKey) {
      // Choosing a different copy of the same map needn't change portable JSON.
      if (revision !== null) onSaved?.(revision);
      return;
    }

    const result = saveCampaignToStorage(storage, doc, {
      ...(mode === 'force' ? {} : { expectedRevision: revision }),
      prepared,
    });

    if (result.ok) {
      storedContentKey = prepared.contentKey;
      revision = result.revision;
      lastSavedAt = result.savedAt;
      paused = false;
      setState({ kind: 'ok', lastSavedAt: result.savedAt });
      onSaved?.(revision);
    } else if (result.reason === 'conflict') {
      paused = true;
      setState({ kind: 'paused-conflict', lastSavedAt });
    } else {
      setState({ kind: 'failed', error: result.error, lastSavedAt });
    }
  };

  const schedule = (buildDocument: () => CampaignDocument) => {
    latestBuildDocument = buildDocument;
    if (paused) return;
    clearPendingTimer();
    if (debounceMs <= 0) {
      runSave('auto');
      return;
    }
    pendingTimer = scheduleTimer(() => {
      pendingTimer = null;
      if (paused) return;
      runSave('auto');
    }, debounceMs);
  };

  const flush = (): boolean => {
    if (pendingTimer === null) {
      return state.kind === 'ok';
    }
    clearPendingTimer();
    if (!paused) {
      runSave('auto');
    }
    return state.kind === 'ok';
  };

  const retry = (buildDocument?: () => CampaignDocument) => {
    if (buildDocument) latestBuildDocument = buildDocument;
    clearPendingTimer();
    runSave('retry');
  };

  const overwriteStorage = (buildDocument?: () => CampaignDocument) => {
    if (buildDocument) latestBuildDocument = buildDocument;
    clearPendingTimer();
    runSave('force');
  };

  const handleExternalStorageEvent = (event: {
    key: string | null;
    newValue: string | null;
    storageArea?: unknown;
  }) => {
    if (event.storageArea !== undefined && event.storageArea !== storage) return;
    if (event.key === CAMPAIGN_STORAGE_KEY) {
      // Deletion and unmarked writes from older builds also invalidate this tab.
      if (revision !== null && embeddedCampaignRevision(event.newValue) === revision) return;
    } else if (event.key !== CAMPAIGN_STORAGE_META_KEY && event.key !== null) {
      return;
    }
    clearPendingTimer();
    if (paused) return;
    paused = true;
    setState({ kind: 'paused-conflict', lastSavedAt });
  };

  return {
    getState: () => state,
    hasPending: () => pendingTimer !== null,
    schedule,
    flush,
    retry,
    overwriteStorage,
    handleExternalStorageEvent,
    dispose: clearPendingTimer,
  };
}

interface UseCampaignAutosaveArgs {
  /** The hosted welcome screen has no campaign edits to save yet. */
  enabled?: boolean;
  onSaved?: CampaignAutosaveControllerArgs['onSaved'];
  storage: Storage | null;
  initialFailures: CampaignStorageReadFailure[];
  initialRevision: string | null;
  /**
   * Campaign as loaded from the current storage key, or `null` if it came from
   * a legacy key / fresh start (and therefore must be written once).
   */
  initialStoredDocument: CampaignDocument | null;
  /** Must change identity whenever saved campaign content changes. */
  buildDocument: () => CampaignDocument;
  /** Optional override for the coalescing window (defaults to `AUTOSAVE_DEBOUNCE_MS`). */
  debounceMs?: number;
}

export interface CampaignAutosaveControls {
  state: AutosaveState;
  /** Synchronously flushes any pending debounced autosave. */
  flush: () => boolean;
  /** Retries a failed save with the normal stale-tab check. */
  retry: () => void;
  /** Explicit GM choice: write this tab's campaign even over newer/unreadable storage. */
  overwriteStorage: () => void;
}

/**
 * Coalesces autosaves on rapid changes of `buildDocument` while never failing silently:
 * - pauses when startup could not read existing storage (no blank overwrite);
 * - pauses when another tab has written a newer revision (no stale overwrite);
 * - reports quota/storage errors instead of swallowing them;
 * - flushes pending saves synchronously on tab hide/close/reload.
 */
export function useCampaignAutosave({
  enabled = true,
  onSaved,
  storage,
  initialFailures,
  initialRevision,
  initialStoredDocument,
  buildDocument,
  debounceMs = AUTOSAVE_DEBOUNCE_MS,
}: UseCampaignAutosaveArgs): CampaignAutosaveControls {
  const [state, setState] = useState<AutosaveState>(() =>
    initialAutosaveState(storage, initialFailures),
  );

  const buildDocumentRef = useRef(buildDocument);
  const onSavedRef = useRef(onSaved);
  useLayoutEffect(() => {
    buildDocumentRef.current = buildDocument;
    onSavedRef.current = onSaved;
  });

  const [controller] = useState<CampaignAutosaveController>(() =>
    createCampaignAutosaveController({
      storage,
      initialFailures,
      initialRevision,
      initialStoredDocument,
      debounceMs,
      onStateChange: setState,
      onSaved: (revision) => onSavedRef.current?.(revision),
    }),
  );

  useEffect(() => {
    if (!enabled) return;
    controller.schedule(() => buildDocumentRef.current());
    return controller.dispose;
  }, [controller, buildDocument, enabled]);

  // Detect writes from other tabs immediately, before this tab next edits.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      controller.handleExternalStorageEvent(event);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [controller]);

  // Flush pending coalesced edits on hide/close/reload and warn if edits remain unsaved.
  useEffect(() => {
    if (!enabled) return;
    const onPageHide = () => {
      controller.flush();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        controller.flush();
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (controller.hasPending()) {
        controller.flush();
      }
      if (controller.getState().kind !== 'ok') {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [controller, enabled]);

  const flush = useCallback(() => controller.flush(), [controller]);
  const retry = useCallback(() => controller.retry(() => buildDocumentRef.current()), [controller]);
  const overwriteStorage = useCallback(
    () => controller.overwriteStorage(() => buildDocumentRef.current()),
    [controller],
  );

  return { state, flush, retry, overwriteStorage };
}
