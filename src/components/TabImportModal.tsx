/** Guided Guitar Pro / MusicXML import review panel and modal for Song Studio & New Song onboarding. */
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { ExternalLink, FileMusic, Flame, Music2, Upload, X } from 'lucide-react';
import type { Section, Song } from '../domain/types';
import { resolveTimeSignature } from '../domain/drumNotation';
import {
  BUILT_IN_TECHNIQUE_TAGS,
  buildUltimateGuitarSearchUrl,
  formatSeconds,
} from '../domain/songStudio';
import {
  TAB_FILE_ACCEPT,
  analyzeTabTrack,
  applyVideoOffset,
  buildSectionsFromTabDrafts,
  getDefaultImportMode,
  validateTabFile,
  type ImportedSectionCandidate,
  type ParsedTabScore,
  type TabImportMode,
} from '../domain/tabImport';
import { parseTabFileBytes, readFileBytes } from '../domain/tabFileLoader';
import { useDialog } from '../hooks/useDialog';

export interface TabReviewPanelProps {
  score: ParsedTabScore;
  selectedTrackIndex: number;
  usedAutoSegmentation: boolean;
  drafts: ImportedSectionCandidate[];
  offsetSec: number;
  importMode?: TabImportMode;
  existingSectionCount?: number;
  onSelectTrack: (trackIndex: number) => void;
  onChangeOffset: (offsetSec: number) => void;
  onChangeImportMode?: (mode: TabImportMode) => void;
  onUpdateDraft: (
    id: string,
    updater: (draft: ImportedSectionCandidate) => ImportedSectionCandidate,
  ) => void;
}

export function TabReviewPanel({
  score,
  selectedTrackIndex,
  usedAutoSegmentation,
  drafts,
  offsetSec,
  importMode,
  existingSectionCount = 0,
  onSelectTrack,
  onChangeOffset,
  onChangeImportMode,
  onUpdateDraft,
}: TabReviewPanelProps) {
  const includedCount = drafts.filter((d) => d.included).length;

  return (
    <div className="tab-review-panel" data-testid="tab-review-panel">
      <div className="tab-review-controls">
        {score.tracks.length > 1 && (
          <label className="form-field">
            <span>Drum Track</span>
            <select
              className="select-input"
              aria-label="Select drum track"
              value={selectedTrackIndex}
              onChange={(e) => onSelectTrack(Number(e.target.value))}
            >
              {score.tracks.map((track) => (
                <option key={track.index} value={track.index}>
                  {track.name} ({track.noteCount} hits)
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="form-field">
          <span>YouTube Video Offset (sec)</span>
          <input
            type="number"
            className="text-input"
            aria-label="YouTube video offset in seconds"
            value={offsetSec}
            onChange={(e) => {
              const next = Number(e.target.value);
              onChangeOffset(Number.isFinite(next) ? next : 0);
            }}
          />
        </label>

        {existingSectionCount > 0 && importMode && onChangeImportMode && (
          <fieldset className="tab-mode-fieldset">
            <legend>Existing Sections ({existingSectionCount})</legend>
            <div className="control-cluster" role="radiogroup" aria-label="Import section mode">
              <button
                type="button"
                role="radio"
                aria-checked={importMode === 'replace'}
                className={`pill-btn ${importMode === 'replace' ? 'is-active' : ''}`}
                onClick={() => onChangeImportMode('replace')}
              >
                Replace existing
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={importMode === 'append'}
                className={`pill-btn ${importMode === 'append' ? 'is-active' : ''}`}
                onClick={() => onChangeImportMode('append')}
              >
                Append after existing
              </button>
            </div>
          </fieldset>
        )}
      </div>

      <p className="muted-text tab-review-summary">
        {includedCount} of {drafts.length} sections selected ·{' '}
        {usedAutoSegmentation
          ? 'Auto-segmented by drum groove changes (no rehearsal markers found)'
          : 'Extracted from score rehearsal markers'}
      </p>

      <ul className="tab-candidate-list">
        {drafts.map((draft) => {
          const shifted = applyVideoOffset(draft.startSec, draft.endSec, offsetSec);
          return (
            <li
              key={draft.id}
              className={`tab-candidate-row ${draft.included ? '' : 'is-excluded'}`}
              data-testid={`tab-candidate-${draft.id}`}
            >
              <div className="tab-candidate-top">
                <label className="tab-include-check">
                  <input
                    type="checkbox"
                    aria-label={`Include ${draft.name}`}
                    checked={draft.included}
                    onChange={() =>
                      onUpdateDraft(draft.id, (cur) => ({ ...cur, included: !cur.included }))
                    }
                  />
                </label>

                <input
                  type="text"
                  className="text-input tab-candidate-name"
                  aria-label={`Section name for bars ${draft.barStart} to ${draft.barEnd}`}
                  value={draft.name}
                  disabled={!draft.included}
                  onChange={(e) =>
                    onUpdateDraft(draft.id, (cur) => ({ ...cur, name: e.target.value }))
                  }
                />

                <div className="tab-candidate-meta">
                  <span className="time-chip">
                    {formatSeconds(shifted.startSec) || '0:00'}–{formatSeconds(shifted.endSec)}
                  </span>
                  <span className="bpm-chip">{draft.targetBpm} BPM</span>
                  {draft.pattern ? (
                    <>
                      {resolveTimeSignature(draft.pattern.timeSignature) !== '4/4' && (
                        <span className="chart-meta-chip is-meter">
                          {resolveTimeSignature(draft.pattern.timeSignature)}
                        </span>
                      )}
                      <span className="ref-mini-chip" title="Drum groove extracted">
                        <Music2 size={12} aria-hidden="true" />
                        <span>{draft.pattern.bars}B groove</span>
                      </span>
                    </>
                  ) : draft.meterNote ? (
                    <span className="tab-meter-note">{draft.meterNote}</span>
                  ) : null}
                </div>

                <button
                  type="button"
                  className={`hotspot-toggle tab-hotspot-btn ${draft.isHotspot ? 'is-hotspot' : ''}`}
                  aria-pressed={draft.isHotspot}
                  disabled={!draft.included}
                  onClick={() =>
                    onUpdateDraft(draft.id, (cur) => ({ ...cur, isHotspot: !cur.isHotspot }))
                  }
                >
                  <Flame size={15} aria-hidden="true" />
                  <span>{draft.isHotspot ? 'Hotspot' : 'Mark Hotspot'}</span>
                </button>
              </div>

              {draft.included && (
                <div className="tab-candidate-details">
                  {draft.hotspotReasons.length > 0 && (
                    <div className="tab-reason-chips">
                      {draft.hotspotReasons.map((reason) => (
                        <span key={reason} className="tab-reason-pill">
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="tab-tag-toggles" role="group" aria-label={`Tags for ${draft.name}`}>
                    {BUILT_IN_TECHNIQUE_TAGS.map((tag) => {
                      const active = draft.tags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          className={`tag-toggle-btn tab-mini-tag ${active ? 'is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() =>
                            onUpdateDraft(draft.id, (cur) => ({
                              ...cur,
                              tags: cur.tags.includes(tag)
                                ? cur.tags.filter((t) => t !== tag)
                                : [...cur.tags, tag],
                            }))
                          }
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface TabImportModalProps {
  open: boolean;
  song: Song;
  existingSections: Section[];
  onClose: () => void;
  onApplyImport: (sections: Section[], mode: TabImportMode) => Promise<boolean> | boolean;
}

export function TabImportModal({
  open,
  song,
  existingSections,
  onClose,
  onApplyImport,
}: TabImportModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useDialog(open, onClose, closeBtnRef);

  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [score, setScore] = useState<ParsedTabScore | null>(null);
  const [trackIndex, setTrackIndex] = useState(0);
  const [usedAutoSeg, setUsedAutoSeg] = useState(false);
  const [drafts, setDrafts] = useState<ImportedSectionCandidate[]>([]);
  const [offsetSec, setOffsetSec] = useState(0);
  const [importMode, setImportMode] = useState<TabImportMode>('replace');

  useEffect(() => {
    if (!open) return;
    setParsing(false);
    setSaving(false);
    setError(null);
    setFileName(null);
    setScore(null);
    setTrackIndex(0);
    setUsedAutoSeg(false);
    setDrafts([]);
    setOffsetSec(0);
    setImportMode(getDefaultImportMode(existingSections));
  }, [open, existingSections]);

  if (!open) return null;

  const ugUrl = buildUltimateGuitarSearchUrl(song.title, song.artist);

  function loadTrackAnalysis(parsed: ParsedTabScore, nextTrackIdx: number) {
    const analysis = analyzeTabTrack(parsed, nextTrackIdx);
    setTrackIndex(analysis.trackIndex);
    setUsedAutoSeg(analysis.usedAutoSegmentation);
    setDrafts(analysis.sections);
  }

  async function processFile(file: File) {
    const validationErr = validateTabFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setParsing(true);
    setError(null);
    try {
      const bytes = await readFileBytes(file);
      const parsed = await parseTabFileBytes(bytes, file.name);
      setScore(parsed);
      setFileName(file.name);
      loadTrackAnalysis(parsed, parsed.tracks[0].index);
    } catch (err) {
      setScore(null);
      setDrafts([]);
      setError(err instanceof Error ? err.message : 'Failed to parse tab file.');
    } finally {
      setParsing(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void processFile(file);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  }

  async function handleConfirmImport() {
    const selected = drafts.filter((d) => d.included);
    if (selected.length === 0) {
      setError('Select at least one section to import.');
      return;
    }

    const startOrder =
      importMode === 'append' && existingSections.length > 0
        ? Math.max(...existingSections.map((s) => s.order)) + 1
        : 1;

    const built = buildSectionsFromTabDrafts({
      songId: song.id,
      drafts,
      offsetSec,
      startOrder,
    });

    setSaving(true);
    setError(null);
    try {
      const ok = await onApplyImport(built, importMode);
      if (ok) {
        onClose();
      } else {
        setError('Could not save imported sections.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog modal-dialog-wide"
      aria-modal="true"
      aria-labelledby="tab-import-modal-title"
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
          <h2 id="tab-import-modal-title">Import Tab File — {song.title}</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-button"
            aria-label="Close tab import dialog"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <div
            className="tab-dropzone"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
          >
            <div className="tab-dropzone-actions">
              <a
                className="btn-secondary"
                href={ugUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} aria-hidden="true" />
                <span>Search Ultimate Guitar (Guitar Pro)</span>
              </a>

              <input
                ref={fileInputRef}
                type="file"
                accept={TAB_FILE_ACCEPT}
                className="sr-only-input"
                aria-label="Choose Guitar Pro or MusicXML file"
                onChange={handleFileChange}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={parsing}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} aria-hidden="true" />
                <span>{parsing ? 'Parsing Tab…' : fileName ? 'Choose Different File' : 'Choose Tab File'}</span>
              </button>
            </div>
            <p className="muted-text tab-dropzone-hint">
              {fileName ? (
                <>
                  <FileMusic size={14} aria-hidden="true" /> Loaded <strong>{fileName}</strong>{' '}
                  (100% local — raw file is discarded after import)
                </>
              ) : (
                'Drop or select a Guitar Pro (.gp, .gp5, .gpx, .gp4, .gp3) or MusicXML (.musicxml, .mxl, .xml) file.'
              )}
            </p>
          </div>

          {score && drafts.length > 0 && (
            <TabReviewPanel
              score={score}
              selectedTrackIndex={trackIndex}
              usedAutoSegmentation={usedAutoSeg}
              drafts={drafts}
              offsetSec={offsetSec}
              importMode={importMode}
              existingSectionCount={existingSections.length}
              onSelectTrack={(idx) => loadTrackAnalysis(score, idx)}
              onChangeOffset={setOffsetSec}
              onChangeImportMode={setImportMode}
              onUpdateDraft={(id, updater) =>
                setDrafts((prev) => prev.map((d) => (d.id === id ? updater(d) : d)))
              }
            />
          )}

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!score || drafts.every((d) => !d.included) || saving}
              onClick={() => void handleConfirmImport()}
            >
              {saving
                ? 'Importing…'
                : `Import ${drafts.filter((d) => d.included).length} Sections`}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
