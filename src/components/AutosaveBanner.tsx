import { useState, type ReactNode } from 'react';
import type { AutosaveState } from '../persistence/useCampaignAutosave';

interface AutosaveBannerProps {
  state: AutosaveState;
  onExportJson: () => void;
  onLoadJson?: () => void;
  onRetry: () => void;
  onOverwriteStorage: () => void;
  onDownloadUnreadable: () => void;
  onReloadLatest: () => void;
}

function formatSavedAt(lastSavedAt: string | null): string {
  if (!lastSavedAt) return 'No autosave has succeeded in this tab yet.';
  const date = new Date(lastSavedAt);
  return `Last successful autosave: ${Number.isNaN(date.getTime()) ? lastSavedAt : date.toLocaleString()}.`;
}

/**
 * Persistent (non-dismissable) warning shown whenever this tab's edits may not
 * be in browser storage. Disappears only once a save succeeds.
 */
export function AutosaveBanner({
  state,
  onExportJson,
  onLoadJson,
  onRetry,
  onOverwriteStorage,
  onDownloadUnreadable,
  onReloadLatest,
}: AutosaveBannerProps) {
  const [confirmOverwriteKind, setConfirmOverwriteKind] = useState<
    'paused-recovery' | 'paused-conflict' | null
  >(null);

  if (state.kind === 'ok') return null;

  const isConfirming = confirmOverwriteKind === state.kind;

  let message: string;
  let actions: ReactNode;
  switch (state.kind) {
    case 'unavailable':
      message = 'Browser storage is unavailable. Changes exist only in this tab. Export JSON before closing or reloading.';
      actions = <button type="button" className="btn" onClick={onExportJson}>Export JSON</button>;
      break;
    case 'failed':
      message = `Autosave failed: ${state.error}. Recent changes exist only in this tab. Export JSON before reloading. ${formatSavedAt(state.lastSavedAt)}`;
      actions = (
        <>
          <button type="button" className="btn" onClick={onExportJson}>Export JSON</button>
          <button type="button" className="btn" onClick={onRetry}>Retry</button>
        </>
      );
      break;
    case 'paused-recovery':
      message = `The campaign stored in this browser could not be read (${state.failures
        .map((f) => `${f.key}: ${f.error}`)
        .join('; ')}). Autosave is paused so the stored data is not overwritten. Download the stored data, load a JSON backup, or overwrite storage to continue with the campaign shown here.`;
      actions = (
        <>
          <button type="button" className="btn" onClick={onDownloadUnreadable}>
            Download stored data
          </button>
          {onLoadJson && (
            <button type="button" className="btn" onClick={onLoadJson}>
              Load JSON backup
            </button>
          )}
          {!isConfirming ? (
            <button
              type="button"
              className="btn btn-subtle-danger"
              onClick={() => setConfirmOverwriteKind('paused-recovery')}
            >
              Overwrite storage &amp; resume autosave
            </button>
          ) : (
            <div className="confirm-row">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmOverwriteKind(null);
                  onOverwriteStorage();
                }}
              >
                Confirm overwrite storage
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmOverwriteKind(null)}
              >
                Cancel
              </button>
            </div>
          )}
        </>
      );
      break;
    case 'paused-conflict':
      message = `This campaign was saved from another tab. Autosave is paused here so newer data is not overwritten. ${formatSavedAt(state.lastSavedAt)}`;
      actions = (
        <>
          <button type="button" className="btn" onClick={onReloadLatest}>Reload latest</button>
          <button type="button" className="btn" onClick={onExportJson}>Export JSON</button>
          {!isConfirming ? (
            <button
              type="button"
              className="btn btn-subtle-danger"
              onClick={() => setConfirmOverwriteKind('paused-conflict')}
            >
              Keep this tab &amp; overwrite
            </button>
          ) : (
            <div className="confirm-row">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmOverwriteKind(null);
                  onOverwriteStorage();
                }}
              >
                Confirm overwrite other tab
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmOverwriteKind(null)}
              >
                Cancel
              </button>
            </div>
          )}
        </>
      );
      break;
  }

  return (
    <div id="autosave-banner" className="autosave-banner" role="alert" data-state={state.kind}>
      <span>{message}</span>
      <div className="autosave-banner-actions">{actions}</div>
    </div>
  );
}
