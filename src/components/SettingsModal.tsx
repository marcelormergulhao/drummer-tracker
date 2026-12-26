/** Settings modal for local storage status, GitHub Gist Cloud Sync, portable JSON backup/Smart Merge, and starter sample restore. */
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Unplug,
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
import {
  decodePairingCode,
  encodePairingCode,
  isGistSyncConfigured,
  normalizeGistId,
  type CreateGistResult,
  type GistSyncConfig,
  type GistSyncResult,
} from '../domain/gistSync';
import { toLocalDateKey } from '../domain/practiceEngine';
import type { StoreSnapshot } from '../storage/db';
import { useDialog } from '../hooks/useDialog';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: StoreSnapshot;
  isOnline: boolean;
  syncConfig: GistSyncConfig | null;
  syncing: boolean;
  onSaveSyncConfig: (config: GistSyncConfig) => GistSyncConfig;
  onDisconnectSync: () => void;
  onCreateSyncGist: (token: string) => Promise<CreateGistResult>;
  onSyncNow: () => Promise<GistSyncResult>;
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
  syncConfig,
  syncing,
  onSaveSyncConfig,
  onDisconnectSync,
  onCreateSyncGist,
  onSyncNow,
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

  const [tokenInput, setTokenInput] = useState('');
  const [gistIdInput, setGistIdInput] = useState('');
  const [pairingInput, setPairingInput] = useState('');
  const [revealedPairingCode, setRevealedPairingCode] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPendingImport(null);
      setImportMode('merge');
      setStatusMessage(null);
      setErrorMessage(null);
      setBusy(false);
      setPairingInput('');
      setRevealedPairingCode(null);
    } else {
      setTokenInput(syncConfig?.token ?? '');
      setGistIdInput(syncConfig?.gistId ?? '');
    }
  }, [open, syncConfig]);

  if (!open) return null;

  const isConfigured = isGistSyncConfigured(syncConfig);
  const controlsDisabled = busy || syncing;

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
    if (controlsDisabled) return;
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

  async function handleCreatePrivateGist() {
    if (controlsDisabled) return;
    setErrorMessage(null);
    setStatusMessage(null);
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      setErrorMessage('Enter your GitHub fine-grained token (Gists: Read & Write) first.');
      return;
    }
    const result = await onCreateSyncGist(trimmed);
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    setGistIdInput(result.gistId);
    setRevealedPairingCode(null);
    setStatusMessage(
      result.warning
        ? `Private Sync Gist created (${result.gistId}). ${result.warning}`
        : `Private Sync Gist created (${result.gistId}). Use Copy Pairing Code to link your tablet.`,
    );
  }

  function handleSaveSyncSettings() {
    if (controlsDisabled) return;
    setErrorMessage(null);
    setStatusMessage(null);
    const trimmedToken = tokenInput.trim();
    const normalizedGist = normalizeGistId(gistIdInput);
    if (!trimmedToken) {
      setErrorMessage('Enter your GitHub fine-grained token.');
      return;
    }
    if (!normalizedGist) {
      setErrorMessage('Enter a valid Gist ID (or gist.github.com URL), or tap Create Private Sync Gist.');
      return;
    }
    const saved = onSaveSyncConfig({
      token: trimmedToken,
      gistId: normalizedGist,
      ...(syncConfig?.lastSyncedAt ? { lastSyncedAt: syncConfig.lastSyncedAt } : {}),
      ...(syncConfig?.lastSyncSummary ? { lastSyncSummary: syncConfig.lastSyncSummary } : {}),
    });
    setTokenInput(saved.token);
    setGistIdInput(saved.gistId);
    setRevealedPairingCode(null);
    setStatusMessage('Cloud Sync connected on this device. Tap Sync Now whenever you want to sync.');
  }

  function handleApplyPairingCode() {
    if (controlsDisabled) return;
    setErrorMessage(null);
    setStatusMessage(null);
    const decoded = decodePairingCode(pairingInput);
    if (!decoded.ok) {
      setErrorMessage(decoded.error);
      return;
    }
    const saved = onSaveSyncConfig({ token: decoded.token, gistId: decoded.gistId });
    setTokenInput(saved.token);
    setGistIdInput(saved.gistId);
    setPairingInput('');
    setRevealedPairingCode(null);
    setStatusMessage('Pairing code applied. Tap Sync Now to merge your data from GitHub Gist.');
  }

  async function handleCopyPairingCode() {
    if (!isConfigured || !syncConfig) return;
    setErrorMessage(null);
    const code = encodePairingCode(syncConfig);
    setRevealedPairingCode(code);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setStatusMessage(
          'Pairing code copied to clipboard. Paste it into Settings → Cloud Sync on your other device, then delete it from messages.',
        );
        return;
      }
    } catch {
      // Fallback to showing the pairing code box below.
    }
    setStatusMessage(
      'Pairing code generated below. Copy it to your other device and keep it private.',
    );
  }

  async function handleSyncNowClick() {
    if (controlsDisabled) return;
    setErrorMessage(null);
    setStatusMessage(null);
    const result = await onSyncNow();
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    setStatusMessage(result.warning ? `${result.message} ${result.warning}` : result.message);
  }

  function handleDisconnectClick() {
    if (controlsDisabled) return;
    onDisconnectSync();
    setTokenInput('');
    setGistIdInput('');
    setPairingInput('');
    setRevealedPairingCode(null);
    setErrorMessage(null);
    setStatusMessage('Cloud Sync disconnected and credentials cleared from this device.');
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

          <section className="settings-card" data-testid="cloud-sync-card">
            <div className="settings-card-title">
              <Cloud size={18} aria-hidden="true" />
              <h3>Cloud Sync (GitHub Gist)</h3>
              {isConfigured && <span className="sync-connected-pill">Connected · Manual</span>}
            </div>
            <p className="muted-text">
              Sync songs, BPM progress, SM-2 schedules, Feeders, logs, and chart screenshots between Desktop and Tablet via your own private GitHub Gist. Sync runs only when you tap <strong>Sync</strong>.
            </p>
            <p className="sync-setup-hint">
              Create a fine-grained GitHub Personal Access Token scoped strictly to{' '}
              <strong>Account permissions → Gists: Read &amp; Write</strong>.{' '}
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noopener noreferrer"
                className="sync-doc-link"
              >
                Create token on GitHub <ExternalLink size={13} aria-hidden="true" />
              </a>
            </p>

            {isConfigured && syncConfig ? (
              <div className="sync-connected-box">
                <div className="sync-meta-row">
                  <span className="muted-text">Private Gist ID:</span>
                  <code className="sync-gist-code">{syncConfig.gistId}</code>
                </div>
                <div className="sync-meta-row">
                  <span className="muted-text">Last synced:</span>
                  <span>
                    {syncConfig.lastSyncedAt
                      ? new Date(syncConfig.lastSyncedAt).toLocaleString()
                      : 'Not synced yet'}
                  </span>
                </div>
                {syncConfig.lastSyncSummary && (
                  <p className="muted-text sync-last-summary">{syncConfig.lastSyncSummary}</p>
                )}

                <div className="settings-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={controlsDisabled}
                    onClick={() => void handleSyncNowClick()}
                  >
                    <RefreshCw
                      size={16}
                      className={syncing ? 'is-spinning' : undefined}
                      aria-hidden="true"
                    />
                    {syncing ? 'Syncing…' : 'Sync Now'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={controlsDisabled}
                    onClick={() => void handleCopyPairingCode()}
                  >
                    <Copy size={16} aria-hidden="true" />
                    Copy Pairing Code
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-danger-outline"
                    disabled={controlsDisabled}
                    onClick={handleDisconnectClick}
                  >
                    <Unplug size={16} aria-hidden="true" />
                    Disconnect Sync
                  </button>
                </div>

                {revealedPairingCode && (
                  <div className="sync-pairing-preview" data-testid="pairing-code-preview">
                    <label htmlFor="sync-pairing-readonly" className="sync-field-label">
                      Pairing Code (for your other device)
                    </label>
                    <input
                      id="sync-pairing-readonly"
                      type="text"
                      className="sync-input sync-code-input"
                      readOnly
                      value={revealedPairingCode}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <p className="sync-security-note">
                      Contains your GitHub token — paste only on your own devices and delete it from chats afterward.
                    </p>
                  </div>
                )}

                <p className="sync-security-note">
                  Credentials stay strictly on this device and are excluded from JSON exports and Gist uploads.
                </p>
              </div>
            ) : (
              <>
                <div className="sync-form-grid">
                  <label className="sync-field" htmlFor="sync-github-token">
                    <span className="sync-field-label">GitHub Token (Gists Read &amp; Write)</span>
                    <input
                      id="sync-github-token"
                      type="password"
                      className="sync-input"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="github_pat_..."
                      value={tokenInput}
                      disabled={controlsDisabled}
                      onChange={(e) => setTokenInput(e.target.value)}
                    />
                  </label>
                  <label className="sync-field" htmlFor="sync-gist-id">
                    <span className="sync-field-label">Gist ID (optional if creating new)</span>
                    <input
                      id="sync-gist-id"
                      type="text"
                      className="sync-input"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Leave blank to create a new private Gist"
                      value={gistIdInput}
                      disabled={controlsDisabled}
                      onChange={(e) => setGistIdInput(e.target.value)}
                    />
                  </label>
                </div>

                <div className="settings-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={controlsDisabled}
                    onClick={() => void handleCreatePrivateGist()}
                  >
                    <Cloud size={16} aria-hidden="true" />
                    {syncing ? 'Creating…' : 'Create Private Sync Gist'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={controlsDisabled}
                    onClick={handleSaveSyncSettings}
                  >
                    Save Sync Settings
                  </button>
                </div>

                <div className="sync-pairing-box">
                  <label className="sync-field" htmlFor="sync-pairing-code">
                    <span className="sync-field-label">
                      <KeyRound size={14} aria-hidden="true" /> Second Device? Paste Pairing Code
                    </span>
                    <input
                      id="sync-pairing-code"
                      type="text"
                      className="sync-input sync-code-input"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Paste base64 pairing code copied from your first device"
                      value={pairingInput}
                      disabled={controlsDisabled}
                      onChange={(e) => setPairingInput(e.target.value)}
                    />
                  </label>
                  <div className="settings-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={controlsDisabled}
                      onClick={handleApplyPairingCode}
                    >
                      Apply Pairing Code
                    </button>
                  </div>
                </div>
              </>
            )}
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
                disabled={controlsDisabled}
                onClick={handleExportJson}
              >
                <Download size={16} aria-hidden="true" />
                Export JSON
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={controlsDisabled}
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
                    disabled={controlsDisabled}
                    onClick={() => void handleConfirmImport()}
                  >
                    Confirm Import
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={controlsDisabled}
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
                disabled={controlsDisabled}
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
