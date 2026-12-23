/** Per-section chart screenshot uploader, thumbnail strip, and fullscreen tap-to-zoom lightbox backed by compressed IndexedDB images. */
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ScreenshotAttachment } from '../domain/types';
import { compressImageFile } from '../storage/imageCompression';
import { useDialog } from '../hooks/useDialog';

type SectionScreenshotsProps =
  | {
      screenshots: ScreenshotAttachment[];
      compactReadOnly: true;
      onAdd?: (attachments: ScreenshotAttachment[]) => Promise<boolean> | boolean | void;
      onRemove?: (attachmentId: string) => Promise<boolean> | boolean | void;
    }
  | {
      screenshots: ScreenshotAttachment[];
      compactReadOnly?: false;
      onAdd: (attachments: ScreenshotAttachment[]) => Promise<boolean> | boolean | void;
      onRemove: (attachmentId: string) => Promise<boolean> | boolean | void;
    };

export function SectionScreenshots({
  screenshots,
  compactReadOnly = false,
  onAdd,
  onRemove,
}: SectionScreenshotsProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState<ScreenshotAttachment | null>(null);

  async function handleFilesChange(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    setUploading(true);
    setError(null);

    try {
      const created: ScreenshotAttachment[] = [];
      const errors: string[] = [];
      const now = new Date().toISOString();

      for (const file of files) {
        try {
          const compressed = await compressImageFile(file);
          created.push({
            id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: compressed.name,
            mimeType: compressed.mimeType,
            dataUrl: compressed.dataUrl,
            createdAt: now,
          });
        } catch (err) {
          errors.push(err instanceof Error ? err.message : `Failed to process "${file.name}".`);
        }
      }

      if (created.length > 0 && onAdd) {
        const saved = await onAdd(created);
        if (saved === false) {
          errors.push('Could not save chart screenshot to local storage.');
        }
      }
      if (errors.length > 0) {
        setError(errors.join(' '));
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  if (compactReadOnly && screenshots.length === 0) {
    return null;
  }

  return (
    <div
      className={`screenshots-block ${compactReadOnly ? 'is-compact' : ''}`}
      data-testid="section-screenshots"
    >
      {compactReadOnly ? (
        <div className="screenshots-compact-header">
          <span className="screenshots-title">Chart Screenshots ({screenshots.length})</span>
          <span className="muted-inline">Tap to zoom</span>
        </div>
      ) : (
        <div className="screenshots-header">
          <div>
            <span className="screenshots-title">
              Chart Screenshots ({screenshots.length})
            </span>
            <p className="muted-inline">
              Compressed offline in IndexedDB · Tap any chart to zoom fullscreen
            </p>
          </div>

          <label className="btn-secondary screenshot-upload-btn">
            <ImagePlus size={16} aria-hidden="true" />
            <span>{uploading ? 'Compressing…' : 'Attach Screenshot'}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label="Upload chart screenshots"
              disabled={uploading}
              onChange={(e) => void handleFilesChange(e)}
            />
          </label>
        </div>
      )}

      {!compactReadOnly && error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {screenshots.length > 0 && (
        <ul className="screenshots-grid">
          {screenshots.map((shot) => (
            <li key={shot.id} className="screenshot-card">
              <button
                type="button"
                className="screenshot-thumb-btn"
                aria-label={`Zoom screenshot ${shot.name}`}
                onClick={() => setZoomed(shot)}
              >
                <img src={shot.dataUrl} alt={shot.name} className="screenshot-thumb-img" />
                <span className="screenshot-thumb-overlay" aria-hidden="true">
                  <ZoomIn size={16} />
                  <span>Zoom</span>
                </span>
              </button>

              <div className="screenshot-card-footer">
                <span className="screenshot-name" title={shot.name}>
                  {shot.name}
                </span>
                {!compactReadOnly && onRemove && (
                  <button
                    type="button"
                    className="icon-button icon-button-danger"
                    aria-label={`Remove screenshot ${shot.name}`}
                    onClick={() => {
                      void Promise.resolve(onRemove(shot.id)).then((removed) => {
                        if (removed === false) {
                          setError('Could not remove chart screenshot from local storage.');
                        }
                      });
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <ScreenshotLightboxModal screenshot={zoomed} onClose={() => setZoomed(null)} />
    </div>
  );
}

interface ScreenshotLightboxModalProps {
  screenshot: ScreenshotAttachment | null;
  onClose: () => void;
}

function ScreenshotLightboxModal({ screenshot, onClose }: ScreenshotLightboxModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useDialog(Boolean(screenshot), onClose, closeBtnRef);
  const [magnified, setMagnified] = useState(false);

  useEffect(() => {
    setMagnified(false);
  }, [screenshot?.id]);

  if (!screenshot) return null;

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog modal-dialog-lightbox"
      aria-modal="true"
      aria-labelledby="screenshot-lightbox-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel lightbox-panel">
        <div className="modal-header">
          <h2 id="screenshot-lightbox-title" className="lightbox-title">
            {screenshot.name}
          </h2>
          <div className="lightbox-actions">
            <button
              type="button"
              className={`pill-btn ${magnified ? 'is-active' : ''}`}
              aria-pressed={magnified}
              onClick={() => setMagnified((prev) => !prev)}
            >
              {magnified ? <ZoomOut size={16} aria-hidden="true" /> : <ZoomIn size={16} aria-hidden="true" />}
              <span>{magnified ? 'Fit Screen' : 'Zoom 1.5x'}</span>
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className="icon-button"
              aria-label="Close screenshot lightbox"
              onClick={onClose}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={`lightbox-stage ${magnified ? 'is-magnified' : ''}`}>
          <img
            src={screenshot.dataUrl}
            alt={screenshot.name}
            className="lightbox-img"
            onClick={() => setMagnified((prev) => !prev)}
          />
        </div>
      </div>
    </dialog>
  );
}
