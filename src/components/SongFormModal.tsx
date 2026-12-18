import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ExternalLinks, Song, SongStatus } from '../domain/types';
import { parseYouTubeVideoId, sanitizeHttpUrl } from '../domain/songStudio';

export interface SongFormValues {
  title: string;
  artist: string;
  bpm: number;
  status: SongStatus;
  youtubeUrl?: string;
  externalLinks: ExternalLinks;
}

interface SongFormModalProps {
  open: boolean;
  initialSong: Song | null;
  onClose: () => void;
  onSave: (values: SongFormValues) => Promise<void> | void;
}

export function SongFormModal({ open, initialSong, onClose, onSave }: SongFormModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [bpm, setBpm] = useState('120');
  const [status, setStatus] = useState<SongStatus>('backlog');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [songsterr, setSongsterr] = useState('');
  const [moises, setMoises] = useState('');
  const [soundslice, setSoundslice] = useState('');
  const [grooveScribe, setGrooveScribe] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(initialSong?.title ?? '');
    setArtist(initialSong?.artist ?? '');
    setBpm(String(initialSong?.bpm ?? 120));
    setStatus(initialSong?.status ?? 'backlog');
    setYoutubeUrl(initialSong?.youtubeUrl ?? '');
    setSongsterr(initialSong?.externalLinks.songsterr ?? '');
    setMoises(initialSong?.externalLinks.moises ?? '');
    setSoundslice(initialSong?.externalLinks.soundslice ?? '');
    setGrooveScribe(initialSong?.externalLinks.grooveScribe ?? '');
    setError(null);
    setSaving(false);
  }, [open, initialSong]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (dialog) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }
    titleInputRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (dialog) {
        if (typeof dialog.close === 'function' && dialog.open) {
          dialog.close();
        } else {
          dialog.removeAttribute('open');
        }
      }
      previousFocus?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const trimmedYoutube = youtubeUrl.trim();
  const parsedVideoId = trimmedYoutube ? parseYouTubeVideoId(trimmedYoutube) : null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const cleanArtist = artist.trim();
    const parsedBpm = Number(bpm);

    if (!cleanTitle) {
      setError('Song title is required.');
      return;
    }
    if (!cleanArtist) {
      setError('Artist name is required.');
      return;
    }
    if (!Number.isFinite(parsedBpm) || parsedBpm < 30 || parsedBpm > 300) {
      setError('BPM must be a number between 30 and 300.');
      return;
    }

    const cleanYoutube = trimmedYoutube ? sanitizeHttpUrl(trimmedYoutube) : undefined;
    if (trimmedYoutube && !cleanYoutube) {
      setError('YouTube URL must be a valid http(s) link or left blank.');
      return;
    }

    const linkFields: [keyof ExternalLinks, string, string][] = [
      ['songsterr', songsterr, 'Songsterr'],
      ['moises', moises, 'Moises'],
      ['soundslice', soundslice, 'Soundslice'],
      ['grooveScribe', grooveScribe, 'Groove Scribe'],
    ];

    const externalLinks: ExternalLinks = {};
    for (const [key, raw, label] of linkFields) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const safe = sanitizeHttpUrl(trimmed);
      if (!safe) {
        setError(`${label} URL must start with http:// or https://.`);
        return;
      }
      externalLinks[key] = safe;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        title: cleanTitle,
        artist: cleanArtist,
        bpm: Math.round(parsedBpm),
        status,
        youtubeUrl: cleanYoutube,
        externalLinks,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save song.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog modal-dialog-wide"
      aria-modal="true"
      aria-labelledby="song-form-modal-title"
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
          <h2 id="song-form-modal-title">{initialSong ? 'Edit Song' : 'New Song'}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close song form"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <form className="modal-body" onSubmit={(event) => void handleSubmit(event)} noValidate>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <div className="form-grid-two">
            <label className="form-field">
              <span>Title *</span>
              <input
                ref={titleInputRef}
                type="text"
                className="text-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Everlong"
                required
              />
            </label>

            <label className="form-field">
              <span>Artist *</span>
              <input
                type="text"
                className="text-input"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="e.g., Foo Fighters"
                required
              />
            </label>
          </div>

          <div className="form-grid-two">
            <label className="form-field">
              <span>BPM *</span>
              <input
                type="number"
                className="text-input"
                min={30}
                max={300}
                value={bpm}
                onChange={(e) => setBpm(e.target.value)}
                required
              />
            </label>

            <label className="form-field">
              <span>Status</span>
              <select
                className="select-input"
                value={status}
                onChange={(e) => setStatus(e.target.value as SongStatus)}
              >
                <option value="backlog">Backlog</option>
                <option value="active">Active Focus</option>
                <option value="review">In Review</option>
                <option value="mastered">Mastered</option>
              </select>
            </label>
          </div>

          <label className="form-field">
            <span>YouTube URL (optional — works offline without one)</span>
            <input
              type="url"
              className="text-input"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
            />
            {trimmedYoutube && (
              <span className={`field-hint ${parsedVideoId ? 'is-ok' : 'is-warn'}`}>
                {parsedVideoId
                  ? `YouTube video ID detected: ${parsedVideoId}`
                  : 'Link saved, but no 11-char YouTube ID detected for inline embed.'}
              </span>
            )}
          </label>

          <fieldset className="form-fieldset">
            <legend>External Handoff Links (optional)</legend>
            <div className="form-grid-two">
              <label className="form-field">
                <span>Songsterr URL</span>
                <input
                  type="url"
                  className="text-input"
                  value={songsterr}
                  onChange={(e) => setSongsterr(e.target.value)}
                  placeholder="https://www.songsterr.com/..."
                />
              </label>

              <label className="form-field">
                <span>Moises URL</span>
                <input
                  type="url"
                  className="text-input"
                  value={moises}
                  onChange={(e) => setMoises(e.target.value)}
                  placeholder="https://studio.moises.ai/..."
                />
              </label>

              <label className="form-field">
                <span>Soundslice URL</span>
                <input
                  type="url"
                  className="text-input"
                  value={soundslice}
                  onChange={(e) => setSoundslice(e.target.value)}
                  placeholder="https://www.soundslice.com/..."
                />
              </label>

              <label className="form-field">
                <span>Groove Scribe URL</span>
                <input
                  type="url"
                  className="text-input"
                  value={grooveScribe}
                  onChange={(e) => setGrooveScribe(e.target.value)}
                  placeholder="https://www.mikeslessons.com/gscribe/..."
                />
              </label>
            </div>
          </fieldset>

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save Song'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
