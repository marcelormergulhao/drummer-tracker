import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ExternalLink, FileMusic, Upload, X } from 'lucide-react';
import type { ExternalLinks, Song, SongStatus } from '../domain/types';
import {
  buildUltimateGuitarSearchUrl,
  normalizeYouTubeUrl,
  parseYouTubeVideoId,
  sanitizeHttpUrl,
} from '../domain/songStudio';
import {
  TAB_FILE_ACCEPT,
  analyzeTabTrack,
  validateTabFile,
  type ImportedSectionCandidate,
  type ParsedTabScore,
} from '../domain/tabImport';
import { parseTabFileBytes, readFileBytes } from '../domain/tabFileLoader';
import { useDialog } from '../hooks/useDialog';
import { TabReviewPanel } from './TabImportModal';

export interface SongFormValues {
  title: string;
  artist: string;
  bpm: number;
  status: SongStatus;
  youtubeUrl?: string;
  externalLinks: ExternalLinks;
  tabImport?: {
    drafts: ImportedSectionCandidate[];
    offsetSec: number;
  };
}

interface SongFormModalProps {
  open: boolean;
  initialSong: Song | null;
  onClose: () => void;
  onSave: (values: SongFormValues) => Promise<boolean> | boolean;
}

export function SongFormModal({ open, initialSong, onClose, onSave }: SongFormModalProps) {
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const tabFileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useDialog(open, onClose, titleInputRef);

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [bpm, setBpm] = useState('120');
  const [bpmTouched, setBpmTouched] = useState(false);
  const [status, setStatus] = useState<SongStatus>('backlog');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [songsterr, setSongsterr] = useState('');
  const [moises, setMoises] = useState('');
  const [soundslice, setSoundslice] = useState('');
  const [grooveScribe, setGrooveScribe] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Optional Guided Tab Import state (New Song onboarding only)
  const [tabParsing, setTabParsing] = useState(false);
  const [tabFileName, setTabFileName] = useState<string | null>(null);
  const [tabScore, setTabScore] = useState<ParsedTabScore | null>(null);
  const [tabTrackIndex, setTabTrackIndex] = useState(0);
  const [tabAutoSeg, setTabAutoSeg] = useState(false);
  const [tabDrafts, setTabDrafts] = useState<ImportedSectionCandidate[]>([]);
  const [tabOffsetSec, setTabOffsetSec] = useState(0);

  useEffect(() => {
    if (!open) return;
    setTitle(initialSong?.title ?? '');
    setArtist(initialSong?.artist ?? '');
    setBpm(String(initialSong?.bpm ?? 120));
    setBpmTouched(Boolean(initialSong));
    setStatus(initialSong?.status ?? 'backlog');
    setYoutubeUrl(initialSong?.youtubeUrl ?? '');
    setSongsterr(initialSong?.externalLinks.songsterr ?? '');
    setMoises(initialSong?.externalLinks.moises ?? '');
    setSoundslice(initialSong?.externalLinks.soundslice ?? '');
    setGrooveScribe(initialSong?.externalLinks.grooveScribe ?? '');
    setError(null);
    setSaving(false);
    setTabParsing(false);
    setTabFileName(null);
    setTabScore(null);
    setTabTrackIndex(0);
    setTabAutoSeg(false);
    setTabDrafts([]);
    setTabOffsetSec(0);
  }, [open, initialSong]);

  if (!open) return null;

  const trimmedYoutube = youtubeUrl.trim();
  const parsedVideoId = trimmedYoutube ? parseYouTubeVideoId(trimmedYoutube) : null;
  const ugSearchUrl = buildUltimateGuitarSearchUrl(title, artist);

  function applyTrackAnalysis(parsed: ParsedTabScore, nextTrackIndex: number, fillMetadata: boolean) {
    const analysis = analyzeTabTrack(parsed, nextTrackIndex);
    setTabTrackIndex(analysis.trackIndex);
    setTabAutoSeg(analysis.usedAutoSegmentation);
    setTabDrafts(analysis.sections);
    if (fillMetadata) {
      if (!title.trim() && analysis.title) setTitle(analysis.title);
      if (!artist.trim() && analysis.artist) setArtist(analysis.artist);
      if (!bpmTouched) setBpm(String(analysis.primaryBpm));
    }
  }

  async function handleTabFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const validationErr = validateTabFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setTabParsing(true);
    setError(null);
    try {
      const bytes = await readFileBytes(file);
      const parsed = await parseTabFileBytes(bytes, file.name);
      setTabScore(parsed);
      setTabFileName(file.name);
      applyTrackAnalysis(parsed, parsed.tracks[0].index, true);
    } catch (err) {
      setTabScore(null);
      setTabFileName(null);
      setTabDrafts([]);
      setError(err instanceof Error ? err.message : 'Failed to parse tab file.');
    } finally {
      setTabParsing(false);
    }
  }

  function clearImportedTab() {
    setTabScore(null);
    setTabFileName(null);
    setTabDrafts([]);
    setTabOffsetSec(0);
  }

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

    const cleanYoutube = trimmedYoutube ? normalizeYouTubeUrl(trimmedYoutube) : undefined;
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
      const hasIncludedDrafts = !initialSong && tabDrafts.some((d) => d.included);
      const ok = await onSave({
        title: cleanTitle,
        artist: cleanArtist,
        bpm: Math.round(parsedBpm),
        status,
        youtubeUrl: cleanYoutube,
        externalLinks,
        ...(hasIncludedDrafts
          ? { tabImport: { drafts: tabDrafts, offsetSec: tabOffsetSec } }
          : {}),
      });
      if (ok) {
        onClose();
      } else {
        setError('Could not save song to local storage.');
      }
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
                onChange={(e) => {
                  setBpm(e.target.value);
                  setBpmTouched(true);
                }}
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

          {!initialSong && (
            <fieldset className="form-fieldset tab-onboarding-fieldset">
              <legend>Guided Tab Import — Guitar Pro / MusicXML (optional)</legend>
              <div className="tab-dropzone-actions">
                <a
                  className="btn-secondary"
                  href={ugSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={15} aria-hidden="true" />
                  <span>Search Ultimate Guitar (Guitar Pro)</span>
                </a>

                <input
                  ref={tabFileInputRef}
                  type="file"
                  accept={TAB_FILE_ACCEPT}
                  className="sr-only-input"
                  aria-label="Import Guitar Pro or MusicXML file"
                  onChange={(e) => void handleTabFileChange(e)}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={tabParsing}
                  onClick={() => tabFileInputRef.current?.click()}
                >
                  <Upload size={15} aria-hidden="true" />
                  <span>
                    {tabParsing ? 'Parsing Tab…' : tabFileName ? 'Replace Tab File' : 'Import Tab File'}
                  </span>
                </button>

                {tabFileName && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={clearImportedTab}
                  >
                    Clear Tab
                  </button>
                )}
              </div>

              <p className="muted-text tab-dropzone-hint">
                {tabFileName ? (
                  <>
                    <FileMusic size={14} aria-hidden="true" /> Loaded <strong>{tabFileName}</strong>{' '}
                    · Review extracted sections below or save immediately.
                  </>
                ) : (
                  'Skip this to add a song manually, or pick a .gp / .gp5 / .gpx / .musicxml file to auto-build sections, hotspots, and grooves.'
                )}
              </p>

              {tabScore && tabDrafts.length > 0 && (
                <TabReviewPanel
                  score={tabScore}
                  selectedTrackIndex={tabTrackIndex}
                  usedAutoSegmentation={tabAutoSeg}
                  drafts={tabDrafts}
                  offsetSec={tabOffsetSec}
                  onSelectTrack={(idx) => applyTrackAnalysis(tabScore, idx, false)}
                  onChangeOffset={setTabOffsetSec}
                  onUpdateDraft={(id, updater) =>
                    setTabDrafts((prev) => prev.map((d) => (d.id === id ? updater(d) : d)))
                  }
                />
              )}
            </fieldset>
          )}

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
