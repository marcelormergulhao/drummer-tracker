import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  RotateCcw,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { BackupPayload } from '../domain/types';
import {
  MAX_BACKUP_FILE_BYTES,
  createBackupPayload,
  parseAndValidateBackup,
  type BackupImportMode,
  type BackupMergeSummary,
  type StarterRestoreSummary,
} from '../domain/backup';
import { toLocalDateKey } from '../domain/practiceEngine';
import type { StoreSnapshot } from '../storage/db';
import { useDialog } from '../hooks/useDialog';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: StoreSnapshot;
  isOnline: boolean;
  onImportBackup: (
    payload: BackupPayload,
    mode: BackupImportMode,
  ) => Promise<BackupMergeSummary | null>;
  onReloadSamples: () => Promise<StarterRestoreSummary | null>;
}

interface PendingImport {
  fileName: string;
  payload: BackupPayload;
}

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

export function SettingsModal({
  open,
  onClose,
  snapshot,
  isOnline,
  onImportBackup,
  onReloadSamples,
}: SettingsModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useDialog(open, onClose, closeButtonRef);

  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [importMode, setImportMode] = useState<BackupImportMode>('merge');
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPendingImport(null);
      setImportMode('merge');
      setStatusMessage(null);
      setErrorMessage(null);
      setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const swControlled =
    typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);

  const connectionLabel = isOnline
    ? swControlled
      ? 'Online · Offline PWA cache ready'
      : 'Online · Service Worker not active yet'
    : swControlled
      ? 'Offline Mode · Running from local cache'
      : 'Offline Mode · Local IndexedDB active';

  function handleExportJson() {
    setErrorMessage(null);
    const payload = createBackupPayload(snapshot);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const fileName = `drummer-tracker-backup-${toLocalDateKey()}.json`;
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setStatusMessage(
        `Exported ${payload.songs.length} songs, ${payload.sections.length} sections, ${payload.feeders.length} feeders, and ${payload.practiceLogs.length} logs (${fileName}).`,
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setStatusMessage(null);
    setErrorMessage(null);

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setPendingImport(null);
      setErrorMessage('Backup file exceeds the 50 MB limit.');
      return;
    }

    try {
      const text = await readFileAsText(file);
      const result = parseAndValidateBackup(text);
      if (!result.ok) {
        setPendingImport(null);
        setErrorMessage(result.error);
        return;
      }
      setPendingImport({ fileName: file.name, payload: result.payload });
      setImportMode('merge');
    } catch {
      setPendingImport(null);
      setErrorMessage('Could not read the selected backup file.');
    }
  }

  async function handleConfirmImport() {
    if (!pendingImport || busy) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const summary = await onImportBackup(pendingImport.payload, importMode);
      if (!summary) {
        setErrorMessage('Import failed while writing to local IndexedDB.');
        return;
      }
      setPendingImport(null);
      if (summary.mode === 'replace') {
        setStatusMessage(
          `Full Replace complete: loaded ${summary.songsAdded} songs, ${summary.sectionsAdded} sections, ${summary.feedersAdded} feeders, and ${summary.logsAdded} logs.`,
        );
      } else {
        setStatusMessage(
          `Smart Merge complete: +${summary.songsAdded} new / ${summary.songsUpdated} updated songs, +${summary.sectionsAdded} new / ${summary.sectionsUpdated} updated sections, +${summary.feedersAdded} feeders, +${summary.logsAdded} logs.`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleReloadSamples() {
    if (busy) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const summary = await onReloadSamples();
      if (!summary) {
        setErrorMessage('Could not restore starter samples.');
        return;
      }
      const total = summary.songsAdded + summary.sectionsAdded + summary.feedersAdded;
      if (total === 0) {
        setStatusMessage('All starter songs, sections, and feeders are already present.');
      } else {
        setStatusMessage(
          `Restored ${summary.songsAdded} starter songs, ${summary.sectionsAdded} sections, and ${summary.feedersAdded} feeders without removing custom items.`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="settings-modal-title">Settings</h2>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          {errorMessage && (
            <div className="settings-feedback is-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {statusMessage && (
            <div className="settings-feedback is-success" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          <section className="settings-card">
            <div className="settings-card-title">
              <Database size={18} aria-hidden="true" />
              <h3>Local IndexedDB Storage</h3>
            </div>
            <p className="muted-text">
              All practice data is stored locally on this device for offline tablet sessions.
            </p>
            <div className="stats-strip">
              <span className="stat-chip">{snapshot.songs.length} songs</span>
              <span className="stat-chip">{snapshot.sections.length} sections</span>
              <span className="stat-chip">{snapshot.feeders.length} feeders</span>
              <span className="stat-chip">{snapshot.practiceLogs.length} practice logs</span>
            </div>
            <div className="connection-row">
              {isOnline ? <Wifi size={16} aria-hidden="true" /> : <WifiOff size={16} aria-hidden="true" />}
              <span>{connectionLabel}</span>
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-title">
              <Download size={18} aria-hidden="true" />
              <h3>JSON Backup &amp; Smart Merge</h3>
            </div>
            <p className="muted-text">
              Export one portable JSON file (including drum notation and chart screenshots) to back up or sync between PC and tablet.
            </p>
            <div className="settings-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={handleExportJson}
              >
                <Download size={16} aria-hidden="true" />
                Export JSON
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} aria-hidden="true" />
                Import JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                aria-label="Choose JSON backup file"
                className="visually-hidden-input"
                onChange={(e) => void handleFileSelected(e)}
              />
            </div>

            {pendingImport && (
              <div className="import-confirm-box" data-testid="import-confirm-box">
                <div className="import-confirm-header">
                  <strong>Ready to import: {pendingImport.fileName}</strong>
                  <span className="muted-text">
                    {pendingImport.payload.songs.length} songs · {pendingImport.payload.sections.length} sections ·{' '}
                    {pendingImport.payload.feeders.length} feeders · {pendingImport.payload.practiceLogs.length} logs
                  </span>
                </div>

                <div className="import-mode-group" role="radiogroup" aria-label="Import mode">
                  <label className={`import-mode-option ${importMode === 'merge' ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="backup-import-mode"
                      value="merge"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                    />
                    <span>
                      <strong>Smart Merge (Recommended)</strong> — Keeps all local items and updates matching IDs only when the backup timestamp is newer.
                    </span>
                  </label>
                  <label className={`import-mode-option ${importMode === 'replace' ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="backup-import-mode"
                      value="replace"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                    />
                    <span>
                      <strong>Full Replace</strong> — Overwrites local IndexedDB data with this backup file.
                    </span>
                  </label>
                </div>

                <div className="settings-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy}
                    onClick={() => void handleConfirmImport()}
                  >
                    Confirm Import
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => setPendingImport(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="settings-card">
            <div className="settings-card-title">
              <RotateCcw size={18} aria-hidden="true" />
              <h3>Reload Sample Data</h3>
            </div>
            <p className="muted-text">
              Restore missing starter songs and Pad/Kit feeders without wiping or overwriting your custom songs.
            </p>
            <div className="settings-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void handleReloadSamples()}
              >
                <RotateCcw size={16} aria-hidden="true" />
                Reload Starter Samples
              </button>
            </div>
          </section>
        </div>
      </div>
    </dialog>
  );
}
