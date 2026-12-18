import { useEffect } from 'react';
import { Database, Download, RotateCcw, Upload, Wifi, WifiOff, X } from 'lucide-react';
import type { StoreSnapshot } from '../storage/db';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: StoreSnapshot;
  isOnline: boolean;
}

export function SettingsModal({ open, onClose, snapshot, isOnline }: SettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="settings-modal-title">Settings</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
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
              <span>{isOnline ? 'Online · Offline PWA cache ready' : 'Offline Mode · Running from local cache'}</span>
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-title">
              <Download size={18} aria-hidden="true" />
              <h3>JSON Backup &amp; Smart Merge</h3>
            </div>
            <p className="muted-text">
              Single-file JSON export/import with Smart Merge (newest timestamp wins) and Full Replace is scheduled for Issue #8.
            </p>
            <div className="settings-actions">
              <button type="button" className="btn-secondary" disabled>
                <Download size={16} aria-hidden="true" />
                Export JSON (Coming in #8)
              </button>
              <button type="button" className="btn-secondary" disabled>
                <Upload size={16} aria-hidden="true" />
                Import JSON (Coming in #8)
              </button>
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-title">
              <RotateCcw size={18} aria-hidden="true" />
              <h3>Reload Sample Data</h3>
            </div>
            <p className="muted-text">
              Restore starter songs and Pad/Kit feeders without wiping your custom songs (wired in Issue #8).
            </p>
            <div className="settings-actions">
              <button type="button" className="btn-secondary" disabled>
                <RotateCcw size={16} aria-hidden="true" />
                Reload Samples (Coming in #8)
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
