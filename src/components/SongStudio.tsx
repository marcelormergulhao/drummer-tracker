import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ClipboardPaste,
  ExternalLink,
  Flame,
  Music2,
  Pencil,
  Plus,
  Tag,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { Section, Song, SongStatus } from '../domain/types';
import {
  GENRE_PRESETS,
  createSectionsFromPreset,
  formatSeconds,
  makeSectionRecord,
  parseYouTubeChapters,
  sanitizeHttpUrl,
  type GenrePreset,
} from '../domain/songStudio';
import { YouTubePlayer } from './YouTubePlayer';

interface SongStudioProps {
  song: Song;
  sections: Section[];
  allTechniqueTags: string[];
  isOnline: boolean;
  onBack: () => void;
  onEditSong: () => void;
  onDeleteSong: () => void;
  onChangeStatus: (status: SongStatus) => Promise<void> | void;
  onUpdateSong: (updated: Song) => Promise<void> | void;
  onPutSection: (section: Section) => Promise<void> | void;
  onPutSections: (sections: Section[]) => Promise<void> | void;
  onDeleteSection: (sectionId: string) => Promise<void> | void;
}

export function SongStudio({
  song,
  sections,
  allTechniqueTags,
  isOnline,
  onBack,
  onEditSong,
  onDeleteSong,
  onChangeStatus,
  onUpdateSong,
  onPutSection,
  onPutSections,
  onDeleteSection,
}: SongStudioProps) {
  const orderedSections = useMemo(
    () => [...sections].sort((a, b) => a.order - b.order),
    [sections],
  );

  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(
    () => orderedSections[0]?.id ?? null,
  );
  const [videoDurationSec, setVideoDurationSec] = useState<number | undefined>(undefined);
  const [presetId, setPresetId] = useState<GenrePreset['id']>('pop-punk');
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [customTagInput, setCustomTagInput] = useState('');

  // Keep selectedSectionId valid as sections are added/removed or song switches
  useEffect(() => {
    if (orderedSections.length === 0) {
      setSelectedSectionId(null);
      return;
    }
    if (!selectedSectionId || !orderedSections.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId(orderedSections[0].id);
    }
  }, [orderedSections, selectedSectionId]);

  const selectedSection = useMemo(
    () => orderedSections.find((s) => s.id === selectedSectionId) ?? null,
    [orderedSections, selectedSectionId],
  );

  // Draft state for selected section text/number inputs to avoid cursor jumps during async writes
  const [draftName, setDraftName] = useState('');
  const [draftStart, setDraftStart] = useState('');
  const [draftEnd, setDraftEnd] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftLink, setDraftLink] = useState('');

  useEffect(() => {
    setDraftName(selectedSection?.name ?? '');
    setDraftStart(selectedSection?.startSec !== undefined ? String(selectedSection.startSec) : '');
    setDraftEnd(selectedSection?.endSec !== undefined ? String(selectedSection.endSec) : '');
    setDraftNote(selectedSection?.note ?? '');
    setDraftLink(selectedSection?.link ?? '');
  }, [
    selectedSection?.id,
    selectedSection?.startSec,
    selectedSection?.endSec,
  ]);

  function commitSectionPatch(patch: Partial<Section>) {
    if (!selectedSection) return;
    const updated: Section = {
      ...selectedSection,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    void onPutSection(updated);
  }

  function handleNameBlur() {
    if (!selectedSection) return;
    const trimmed = draftName.trim();
    if (!trimmed) {
      setDraftName(selectedSection.name);
      return;
    }
    if (trimmed !== selectedSection.name) {
      commitSectionPatch({ name: trimmed });
    }
  }

  function parseOptionalSeconds(raw: string): number | undefined {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return undefined;
    return Math.floor(num);
  }

  function handleStartBlur() {
    if (!selectedSection) return;
    const parsed = parseOptionalSeconds(draftStart);
    if (parsed !== selectedSection.startSec) {
      commitSectionPatch({ startSec: parsed });
    }
  }

  function handleEndBlur() {
    if (!selectedSection) return;
    const parsed = parseOptionalSeconds(draftEnd);
    if (parsed !== selectedSection.endSec) {
      commitSectionPatch({ endSec: parsed });
    }
  }

  function handleNoteBlur() {
    if (!selectedSection) return;
    const trimmed = draftNote.trim();
    const nextNote = trimmed || undefined;
    if (nextNote !== selectedSection.note) {
      commitSectionPatch({ note: nextNote });
    }
  }

  function handleLinkBlur() {
    if (!selectedSection) return;
    const trimmed = draftLink.trim();
    if (!trimmed) {
      if (selectedSection.link !== undefined) {
        commitSectionPatch({ link: undefined });
      }
      return;
    }
    const safe = sanitizeHttpUrl(trimmed);
    if (safe && safe !== selectedSection.link) {
      commitSectionPatch({ link: safe });
    }
  }

  function handleToggleHotspot() {
    if (!selectedSection) return;
    commitSectionPatch({ isHotspot: !selectedSection.isHotspot });
  }

  function handleToggleTag(tag: string) {
    if (!selectedSection) return;
    const exists = selectedSection.tags.includes(tag);
    const nextTags = exists
      ? selectedSection.tags.filter((t) => t !== tag)
      : [...selectedSection.tags, tag];
    commitSectionPatch({ tags: nextTags });
  }

  function handleAddCustomTag(event: FormEvent) {
    event.preventDefault();
    if (!selectedSection) return;
    const tag = customTagInput.trim();
    if (!tag) return;
    if (!selectedSection.tags.includes(tag)) {
      commitSectionPatch({ tags: [...selectedSection.tags, tag] });
    }
    setCustomTagInput('');
  }

  async function handleAddSection() {
    const nextOrder =
      orderedSections.length > 0 ? Math.max(...orderedSections.map((s) => s.order)) + 1 : 1;
    const newSection = makeSectionRecord({
      id: `sec-${song.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      songId: song.id,
      name: `Section ${orderedSections.length + 1}`,
      order: nextOrder,
      targetBpm: song.bpm,
    });
    await onPutSection(newSection);
    setSelectedSectionId(newSection.id);
  }

  async function handleApplyPreset() {
    const nextOrder =
      orderedSections.length > 0 ? Math.max(...orderedSections.map((s) => s.order)) + 1 : 1;
    const created = createSectionsFromPreset(song.id, song.bpm, presetId, nextOrder);
    if (created.length === 0) return;
    await onPutSections(created);
    if (!selectedSectionId) {
      setSelectedSectionId(created[0].id);
    }
  }

  async function handleImportChapters(rawText: string) {
    const parsed = parseYouTubeChapters(rawText, videoDurationSec);
    if (parsed.length === 0) return;
    const nextOrder =
      orderedSections.length > 0 ? Math.max(...orderedSections.map((s) => s.order)) + 1 : 1;
    const now = new Date().toISOString();
    const nonce = Math.random().toString(36).slice(2, 6);

    const created = parsed.map((chapter, idx) =>
      makeSectionRecord({
        id: `sec-${song.id}-ch-${nonce}-${idx + 1}`,
        songId: song.id,
        name: chapter.name,
        order: nextOrder + idx,
        targetBpm: song.bpm,
        startSec: chapter.startSec,
        endSec: chapter.endSec,
        now,
      }),
    );
    await onPutSections(created);
    setSelectedSectionId(created[0].id);
    setChaptersOpen(false);
  }

  async function handleMoveSection(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= orderedSections.length) return;
    const reordered = [...orderedSections];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    const now = new Date().toISOString();
    const normalized = reordered.map((sec, idx) => ({
      ...sec,
      order: idx + 1,
      updatedAt: now,
    }));
    await onPutSections(normalized);
  }

  async function handleDeleteSectionClick(sectionId: string) {
    await onDeleteSection(sectionId);
  }

  async function handleSwapYoutubeUrl(nextUrl: string | undefined) {
    await onUpdateSong({
      ...song,
      youtubeUrl: nextUrl,
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleSyncTitle(nextTitle: string) {
    await onUpdateSong({
      ...song,
      title: nextTitle,
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleMarkStart(sec: number) {
    if (!selectedSection) return;
    setDraftStart(String(sec));
    await onPutSection({
      ...selectedSection,
      startSec: sec,
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleMarkEnd(sec: number) {
    if (!selectedSection) return;
    setDraftEnd(String(sec));
    await onPutSection({
      ...selectedSection,
      endSec: sec,
      updatedAt: new Date().toISOString(),
    });
  }

  const trimmedDraftLink = draftLink.trim();
  const safeSectionLink = trimmedDraftLink ? sanitizeHttpUrl(trimmedDraftLink) : undefined;
  const linkInvalid = Boolean(trimmedDraftLink) && !safeSectionLink;

  return (
    <div className="studio-layout" data-testid="song-studio">
      {/* Left Pane: YouTube Player + Selected Section Reference */}
      <div className="studio-left">
        <YouTubePlayer
          song={song}
          selectedSection={selectedSection}
          isOnline={isOnline}
          onSwapYoutubeUrl={handleSwapYoutubeUrl}
          onSyncTitle={handleSyncTitle}
          onMarkStart={handleMarkStart}
          onMarkEnd={handleMarkEnd}
          onDurationDetected={setVideoDurationSec}
        />

        <section className="studio-card section-reference-card" aria-label="Selected Section Reference">
          {selectedSection ? (
            <>
              <div className="reference-header">
                <div className="reference-title-wrap">
                  <span className="eyebrow">Selected Section</span>
                  <input
                    type="text"
                    className="text-input section-name-input"
                    aria-label="Section name"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={handleNameBlur}
                  />
                </div>

                <button
                  type="button"
                  className={`hotspot-toggle ${selectedSection.isHotspot ? 'is-hotspot' : ''}`}
                  aria-pressed={selectedSection.isHotspot}
                  onClick={handleToggleHotspot}
                >
                  <Flame size={18} aria-hidden="true" />
                  <span>{selectedSection.isHotspot ? 'Hotspot On' : 'Hotspot'}</span>
                </button>
              </div>

              <div className="timing-row">
                <label className="form-field">
                  <span>Start (sec)</span>
                  <input
                    type="number"
                    min={0}
                    className="text-input"
                    value={draftStart}
                    onChange={(e) => setDraftStart(e.target.value)}
                    onBlur={handleStartBlur}
                    placeholder="0"
                  />
                </label>

                <label className="form-field">
                  <span>End (sec)</span>
                  <input
                    type="number"
                    min={0}
                    className="text-input"
                    value={draftEnd}
                    onChange={(e) => setDraftEnd(e.target.value)}
                    onBlur={handleEndBlur}
                    placeholder="30"
                  />
                </label>

                <div className="timing-preview">
                  <span className="timing-preview-label">Range</span>
                  <strong>
                    {selectedSection.startSec !== undefined || selectedSection.endSec !== undefined
                      ? `${formatSeconds(selectedSection.startSec) || '0:00'} – ${formatSeconds(selectedSection.endSec) || 'End'}`
                      : 'Not marked'}
                  </strong>
                </div>
              </div>

              <div className="tags-editor">
                <div className="tags-editor-header">
                  <Tag size={15} aria-hidden="true" />
                  <span>Technique Tags (links to daily Feeders)</span>
                </div>
                <div className="tags-picker">
                  {allTechniqueTags.map((tag) => {
                    const active = selectedSection.tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`tag-toggle-btn ${active ? 'is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => handleToggleTag(tag)}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <form className="custom-tag-form" onSubmit={handleAddCustomTag}>
                  <input
                    type="text"
                    className="text-input"
                    aria-label="Add custom technique tag"
                    placeholder="Add custom tag (e.g. Hi-Hat Bark)…"
                    value={customTagInput}
                    onChange={(e) => setCustomTagInput(e.target.value)}
                  />
                  <button type="submit" className="btn-secondary">
                    Add Tag
                  </button>
                </form>
              </div>

              <div className="reference-notes-grid">
                <label className="form-field">
                  <span>Section Notes</span>
                  <textarea
                    className="textarea-input"
                    rows={2}
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    onBlur={handleNoteBlur}
                    placeholder="Sticking cues, dynamic drops, fill landings…"
                  />
                </label>

                <div className="form-field">
                  <label htmlFor="section-ref-link">Section Reference Link (optional)</label>
                  <div className="section-link-row">
                    <input
                      id="section-ref-link"
                      type="url"
                      className="text-input"
                      aria-label="Section reference link"
                      value={draftLink}
                      onChange={(e) => setDraftLink(e.target.value)}
                      onBlur={handleLinkBlur}
                      placeholder="https://www.songsterr.com/..."
                    />
                    {safeSectionLink && (
                      <a
                        className="link-pill"
                        href={safeSectionLink}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  {linkInvalid && (
                    <span className="field-hint is-warn" role="alert">
                      Link must start with http:// or https:// to be saved.
                    </span>
                  )}
                </div>
              </div>

              <div className="notation-placeholder">
                <Music2 size={18} aria-hidden="true" className="notation-placeholder-icon" />
                <div>
                  <strong>Drum Notation &amp; Chart Screenshots</strong>
                  <p className="muted-text">
                    {selectedSection.pattern
                      ? `${selectedSection.pattern.bars}-bar built-in groove pattern saved · Live 5-line SVG staff & screenshot zoom arrive in Issue #4.`
                      : '5-line SVG drum staff editor, Web Audio synth preview & chart screenshots arrive in Issue #4.'}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-section-state">
              <h3>No sections yet</h3>
              <p className="muted-text">
                Use <strong>+ Add Section</strong>, <strong>Paste Chapters</strong>, or a{' '}
                <strong>Genre Preset</strong> on the right to map this song.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Right Pane: Song Header, Quick Actions & Sections List */}
      <div className="studio-right">
        <section className="studio-card studio-song-header">
          <div className="studio-header-top">
            <button type="button" className="btn-secondary" onClick={onBack}>
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Songs</span>
            </button>

            <div className="studio-header-actions">
              <select
                className="select-input status-select"
                aria-label={`Status for ${song.title}`}
                value={song.status}
                onChange={(e) => void onChangeStatus(e.target.value as SongStatus)}
              >
                <option value="backlog">Backlog</option>
                <option value="active">Active</option>
                <option value="review">Review</option>
                <option value="mastered">Mastered</option>
              </select>

              <button
                type="button"
                className="icon-button"
                aria-label={`Edit ${song.title}`}
                title="Edit song details"
                onClick={onEditSong}
              >
                <Pencil size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="icon-button icon-button-danger"
                aria-label={`Delete ${song.title}`}
                title="Delete song"
                onClick={onDeleteSong}
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="studio-title-block">
            <h1>{song.title}</h1>
            <p className="studio-song-meta">
              <span>{song.artist}</span>
              <span className="bpm-chip">{song.bpm} BPM</span>
              <span className={`status-badge status-${song.status}`}>{song.status}</span>
            </p>
          </div>
        </section>

        <section className="studio-card studio-sections-card" aria-label="Song Sections">
          <div className="studio-quick-actions">
            <button type="button" className="btn-primary" onClick={() => void handleAddSection()}>
              <Plus size={16} aria-hidden="true" />
              <span>Add Section</span>
            </button>

            <button
              type="button"
              className="btn-secondary"
              onClick={() => setChaptersOpen(true)}
            >
              <ClipboardPaste size={16} aria-hidden="true" />
              <span>Paste Chapters</span>
            </button>

            <div className="preset-picker">
              <select
                className="select-input"
                aria-label="Genre Preset"
                value={presetId}
                onChange={(e) => setPresetId(e.target.value as GenrePreset['id'])}
              >
                {GENRE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleApplyPreset()}
              >
                <Wand2 size={16} aria-hidden="true" />
                <span>Apply Preset</span>
              </button>
            </div>
          </div>

          <div className="sections-list-header">
            <h2>
              Sections <span className="count-pill">{orderedSections.length}</span>
            </h2>
            <span className="muted-inline">
              {orderedSections.filter((s) => s.isHotspot).length}{' '}
              {orderedSections.filter((s) => s.isHotspot).length === 1 ? 'hotspot' : 'hotspots'}
            </span>
          </div>

          {orderedSections.length === 0 ? (
            <div className="empty-section-state">
              <p className="muted-text">
                No sections mapped yet. Paste YouTube chapters or pick a Genre Preset above.
              </p>
            </div>
          ) : (
            <ul className="studio-section-list">
              {orderedSections.map((sec, idx) => {
                const isSelected = sec.id === selectedSection?.id;
                const timeRange =
                  sec.startSec !== undefined || sec.endSec !== undefined
                    ? `${formatSeconds(sec.startSec) || '0:00'} – ${formatSeconds(sec.endSec) || 'End'}`
                    : null;

                return (
                  <li
                    key={sec.id}
                    className={`studio-section-item ${isSelected ? 'is-selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="studio-section-select"
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => setSelectedSectionId(sec.id)}
                    >
                      <div className="studio-section-main">
                        <span className="section-index">{idx + 1}</span>
                        {sec.isHotspot && (
                          <Flame
                            size={15}
                            aria-hidden="true"
                            className="hotspot-icon"
                          />
                        )}
                        <span className="studio-section-name">{sec.name}</span>
                      </div>

                      <div className="studio-section-sub">
                        {timeRange && <span className="time-chip">{timeRange}</span>}
                        {sec.tags.map((tag) => (
                          <span key={tag} className="tag-chip">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </button>

                    <div className="studio-section-controls">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Move ${sec.name} up`}
                        disabled={idx === 0}
                        onClick={() => void handleMoveSection(idx, -1)}
                      >
                        <ArrowUp size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Move ${sec.name} down`}
                        disabled={idx === orderedSections.length - 1}
                        onClick={() => void handleMoveSection(idx, 1)}
                      >
                        <ArrowDown size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-button icon-button-danger"
                        aria-label={`Delete section ${sec.name}`}
                        onClick={() => void handleDeleteSectionClick(sec.id)}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <PasteChaptersModal
        open={chaptersOpen}
        fallbackDurationSec={videoDurationSec}
        onClose={() => setChaptersOpen(false)}
        onImport={handleImportChapters}
      />
    </div>
  );
}

interface PasteChaptersModalProps {
  open: boolean;
  fallbackDurationSec?: number;
  onClose: () => void;
  onImport: (rawText: string) => Promise<void> | void;
}

function PasteChaptersModal({
  open,
  fallbackDurationSec,
  onClose,
  onImport,
}: PasteChaptersModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState('');

  useEffect(() => {
    if (!open) return;
    setText('');
  }, [open]);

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
    textareaRef.current?.focus();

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

  const parsed = useMemo(
    () => parseYouTubeChapters(text, fallbackDurationSec),
    [text, fallbackDurationSec],
  );

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog modal-dialog-wide"
      aria-modal="true"
      aria-labelledby="paste-chapters-title"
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
          <h2 id="paste-chapters-title">Paste YouTube Chapters</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close paste chapters"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <form
          className="modal-body"
          onSubmit={(e) => {
            e.preventDefault();
            if (parsed.length > 0) void onImport(text);
          }}
        >
          <p className="muted-text">
            Paste timestamps from any YouTube description (e.g. <code>0:00 Intro</code>,{' '}
            <code>1:23 - Chorus</code>, <code>0:45–1:15 Bridge</code>). End times are computed
            automatically.
          </p>

          <label className="form-field">
            <span>Chapter Timestamps</span>
            <textarea
              ref={textareaRef}
              className="textarea-input chapters-textarea"
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'0:00 Intro\n0:32 - Verse 1\n1:08 Chorus\n1:45–2:15 Bridge\n2:15 Outro'}
            />
          </label>

          <div className="chapter-preview-box">
            <span className="chapter-preview-count">
              {parsed.length} {parsed.length === 1 ? 'section' : 'sections'} detected
            </span>
            {parsed.length > 0 && (
              <ul className="chapter-preview-list">
                {parsed.map((ch, idx) => (
                  <li key={`${ch.startSec}-${ch.name}-${idx}`}>
                    <strong>{ch.name}</strong>
                    <span className="time-chip">
                      {formatSeconds(ch.startSec)}
                      {ch.endSec !== undefined ? ` – ${formatSeconds(ch.endSec)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={parsed.length === 0}>
              Import {parsed.length} {parsed.length === 1 ? 'Section' : 'Sections'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
