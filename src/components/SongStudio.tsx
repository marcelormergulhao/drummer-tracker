/** Split-pane Song Studio workspace combining the top Song Metadata tile, Full-Song Drum Chart, YouTube A-B loop deck, Tempo Ladder, notation editor, and sections manager. */
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  ExternalLink,
  FileMusic,
  Flame,
  Headphones,
  Image as ImageIcon,
  Music2,
  Plus,
  Tag,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { Section, Song, SongStatus } from '../domain/types';
import type { SectionPatch, SongPatch } from '../storage/db';
import {
  GENRE_PRESETS,
  createSectionsFromPreset,
  formatSeconds,
  makeSectionRecord,
  parseYouTubeChapters,
  parseYouTubeVideoId,
  sanitizeHttpUrl,
  type GenrePreset,
} from '../domain/songStudio';
import {
  MAX_REPEAT_COUNT,
  MIN_REPEAT_COUNT,
  clampRepeatCount,
  createEmptyPattern,
} from '../domain/drumNotation';
import { ensureHotspotSm2 } from '../domain/practiceEngine';
import { useDialog } from '../hooks/useDialog';
import type { TabImportMode } from '../domain/tabImport';
import { CompactMetronomeBar } from './CompactMetronomeBar';
import { DrumNotationEditor } from './DrumNotationEditor';
import { SectionScreenshots } from './SectionScreenshots';
import { SongDrumChart } from './SongDrumChart';
import { SongMetadataTile } from './SongMetadataTile';
import { TabImportModal } from './TabImportModal';
import { TempoLadderCard } from './TempoLadderCard';
import { YouTubePlayer, type YouTubePlayerHandle } from './YouTubePlayer';

interface SongStudioProps {
  song: Song;
  sections: Section[];
  allTechniqueTags: string[];
  isOnline: boolean;
  onBack: () => void;
  onEditSong: () => void;
  onDeleteSong: () => void;
  onChangeStatus: (status: SongStatus) => Promise<boolean> | void;
  onUpdateSong: (updated: Song) => Promise<boolean> | void;
  onPatchSong: (patch: SongPatch) => Promise<boolean> | void;
  onPutSection: (section: Section) => Promise<boolean> | void;
  onPatchSection: (sectionId: string, patch: SectionPatch) => Promise<boolean> | void;
  onPutSections: (sections: Section[]) => Promise<boolean> | void;
  onReplaceSongSections?: (sections: Section[]) => Promise<boolean> | void;
  onDeleteSection: (sectionId: string) => Promise<boolean> | void;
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
  onPatchSong,
  onPutSection,
  onPatchSection,
  onPutSections,
  onReplaceSongSections,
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
  const [tabImportOpen, setTabImportOpen] = useState(false);
  const [customTagInput, setCustomTagInput] = useState('');
  const [autoOpenGridSectionId, setAutoOpenGridSectionId] = useState<string | null>(null);
  const [sectionDetailsOpen, setSectionDetailsOpen] = useState(false);
  const [youtubeReady, setYoutubeReady] = useState(false);
  const youtubeHandleRef = useRef<YouTubePlayerHandle | null>(null);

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
  const [draftName, setDraftName] = useState(() => selectedSection?.name ?? '');
  const [draftStart, setDraftStart] = useState(() =>
    selectedSection?.startSec !== undefined ? String(selectedSection.startSec) : '',
  );
  const [draftEnd, setDraftEnd] = useState(() =>
    selectedSection?.endSec !== undefined ? String(selectedSection.endSec) : '',
  );
  const [draftRepeats, setDraftRepeats] = useState(() =>
    String(clampRepeatCount(selectedSection?.repeatCount ?? MIN_REPEAT_COUNT)),
  );
  const [draftNote, setDraftNote] = useState(() => selectedSection?.note ?? '');
  const [draftLink, setDraftLink] = useState(() => selectedSection?.link ?? '');
  const notationSectionRef = useRef<HTMLDivElement | null>(null);
  const repeatsInputRef = useRef<HTMLInputElement | null>(null);
  const selectedSectionIdRef = useRef<string | null>(selectedSection?.id ?? null);
  selectedSectionIdRef.current = selectedSection?.id ?? null;

  // Sync all text/number drafts only when switching the selected section
  useEffect(() => {
    setDraftName(selectedSection?.name ?? '');
    setDraftStart(selectedSection?.startSec !== undefined ? String(selectedSection.startSec) : '');
    setDraftEnd(selectedSection?.endSec !== undefined ? String(selectedSection.endSec) : '');
    setDraftNote(selectedSection?.note ?? '');
    setDraftLink(selectedSection?.link ?? '');
    setAutoOpenGridSectionId((prev) => (prev && prev !== selectedSection?.id ? null : prev));
    // Intentionally keyed only on selectedSection?.id so live timing updates never wipe unsaved text drafts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSection?.id]);

  // Sync start/end drafts independently when updated externally (e.g. YouTube Mark Start/End)
  useEffect(() => {
    setDraftStart(selectedSection?.startSec !== undefined ? String(selectedSection.startSec) : '');
    setDraftEnd(selectedSection?.endSec !== undefined ? String(selectedSection.endSec) : '');
  }, [selectedSection?.startSec, selectedSection?.endSec]);

  // Sync repeats draft on section switch, or on external updates when input isn't actively focused
  const prevRepeatsSectionIdRef = useRef<string | null>(selectedSection?.id ?? null);
  useEffect(() => {
    const switchedSection = prevRepeatsSectionIdRef.current !== (selectedSection?.id ?? null);
    prevRepeatsSectionIdRef.current = selectedSection?.id ?? null;
    const isFocused =
      typeof document !== 'undefined' &&
      repeatsInputRef.current !== null &&
      document.activeElement === repeatsInputRef.current;
    if (switchedSection || !isFocused) {
      setDraftRepeats(String(clampRepeatCount(selectedSection?.repeatCount ?? MIN_REPEAT_COUNT)));
    }
  }, [selectedSection?.id, selectedSection?.repeatCount]);

  function commitSectionPatch(patch: SectionPatch): Promise<boolean> {
    if (!selectedSection) return Promise.resolve(false);
    return Promise.resolve(onPatchSection(selectedSection.id, patch)).then((ok) => ok !== false);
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

  async function commitRepeats(raw: string) {
    if (!selectedSection) return;
    const targetId = selectedSection.id;
    const trimmed = raw.trim();
    const fallback = clampRepeatCount(selectedSection.repeatCount ?? MIN_REPEAT_COUNT);
    const parsed = trimmed === '' ? NaN : Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraftRepeats(String(fallback));
      return;
    }
    const clamped = clampRepeatCount(parsed);
    setDraftRepeats(String(clamped));
    if (clamped !== fallback) {
      const ok = await commitSectionPatch({ repeatCount: clamped });
      if (!ok && selectedSectionIdRef.current === targetId) {
        setDraftRepeats(String(fallback));
      }
    }
  }

  function handleRepeatsKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void commitRepeats(draftRepeats);
    }
  }

  function handleRequestAddPattern(sectionId: string) {
    const target = orderedSections.find((s) => s.id === sectionId);
    if (!target) return;
    setSelectedSectionId(sectionId);
    if (!target.pattern) {
      setAutoOpenGridSectionId(sectionId);
      void onPatchSection(sectionId, (cur) =>
        cur.pattern ? cur : { ...cur, pattern: createEmptyPattern(1, '16th') },
      );
    }
    const el = notationSectionRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
    commitSectionPatch((cur) => ensureHotspotSm2({ ...cur, isHotspot: !cur.isHotspot }));
  }

  function handleToggleTag(tag: string) {
    if (!selectedSection) return;
    commitSectionPatch((cur) => ({
      ...cur,
      tags: cur.tags.includes(tag) ? cur.tags.filter((t) => t !== tag) : [...cur.tags, tag],
    }));
  }

  function handleAddCustomTag(event: FormEvent) {
    event.preventDefault();
    if (!selectedSection) return;
    const tag = customTagInput.trim();
    if (!tag) return;
    commitSectionPatch((cur) =>
      cur.tags.includes(tag) ? cur : { ...cur, tags: [...cur.tags, tag] },
    );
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

  async function handleApplyTabImport(imported: Section[], mode: TabImportMode): Promise<boolean> {
    if (imported.length === 0) return false;
    let ok = true;
    if (mode === 'replace' && onReplaceSongSections) {
      const res = await onReplaceSongSections(imported);
      ok = res !== false;
    } else {
      const res = await onPutSections(imported);
      ok = res !== false;
    }
    if (ok) {
      setSelectedSectionId(imported[0].id);
    }
    return ok;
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
    await onPatchSection(selectedSection.id, { startSec: sec });
  }

  async function handleMarkEnd(sec: number) {
    if (!selectedSection) return;
    setDraftEnd(String(sec));
    await onPatchSection(selectedSection.id, { endSec: sec });
  }

  const trimmedDraftLink = draftLink.trim();
  const safeSectionLink = trimmedDraftLink ? sanitizeHttpUrl(trimmedDraftLink) : undefined;
  const linkInvalid = Boolean(trimmedDraftLink) && !safeSectionLink;

  const hasYouTubeVideo = Boolean(parseYouTubeVideoId(song.youtubeUrl));
  const hasStartSec = selectedSection?.startSec !== undefined;
  const canListen = isOnline && hasYouTubeVideo && youtubeReady && hasStartSec;
  const listenTitle = !isOnline
    ? 'Offline — YouTube playback unavailable'
    : !hasYouTubeVideo
      ? 'Link a YouTube URL to listen to this section'
      : !hasStartSec
        ? 'Set a Start time in Details to listen'
        : !youtubeReady
          ? 'YouTube player loading or unavailable'
          : selectedSection?.endSec !== undefined &&
              selectedSection.endSec > (selectedSection.startSec ?? 0)
            ? `Listen & A–B loop ${formatSeconds(selectedSection.startSec)}–${formatSeconds(selectedSection.endSec)}`
            : `Listen from ${formatSeconds(selectedSection?.startSec)}`;

  function handleListenSection() {
    if (!selectedSection || selectedSection.startSec === undefined) return;
    youtubeHandleRef.current?.listenToSection(selectedSection.startSec, selectedSection.endSec);
  }

  const collapsedSummaryParts = useMemo(() => {
    if (!selectedSection) return [];
    const parts: string[] = [];
    if (selectedSection.startSec !== undefined || selectedSection.endSec !== undefined) {
      parts.push(
        `${formatSeconds(selectedSection.startSec) || '0:00'}–${formatSeconds(selectedSection.endSec) || 'End'}`,
      );
    }
    const repeats = clampRepeatCount(selectedSection.repeatCount ?? MIN_REPEAT_COUNT);
    if (repeats > 1) {
      parts.push(`×${repeats}`);
    }
    if (selectedSection.tags.length > 0) {
      parts.push(
        `${selectedSection.tags.length} ${selectedSection.tags.length === 1 ? 'tag' : 'tags'}`,
      );
    }
    if (selectedSection.note?.trim()) {
      parts.push('Note');
    }
    if (selectedSection.link?.trim()) {
      parts.push('Link');
    }
    return parts;
  }, [selectedSection]);

  return (
    <div className="studio-layout" data-testid="song-studio">
      {/* Consolidated Full-Width Top Song Metadata Tile (#31) */}
      <SongMetadataTile
        song={song}
        sections={orderedSections}
        onBack={onBack}
        onEditSong={onEditSong}
        onDeleteSong={onDeleteSong}
        onChangeStatus={onChangeStatus}
        onPatchSong={onPatchSong}
      />

      {/* Full-Width Concatenated Song Drum Chart (#30) */}
      <SongDrumChart
        songTitle={song.title}
        songBpm={song.bpm}
        sections={orderedSections}
        selectedSectionId={selectedSection?.id ?? null}
        onSelectSection={setSelectedSectionId}
        onRequestAddPattern={handleRequestAddPattern}
      />

      {/* Left Pane: YouTube Player + Tempo Ladder + Selected Section Reference */}
      <div className="studio-left">
        <YouTubePlayer
          song={song}
          selectedSection={selectedSection}
          isOnline={isOnline}
          controlRef={youtubeHandleRef}
          onPlayerReadyChange={setYoutubeReady}
          onSwapYoutubeUrl={handleSwapYoutubeUrl}
          onSyncTitle={handleSyncTitle}
          onMarkStart={handleMarkStart}
          onMarkEnd={handleMarkEnd}
          onDurationDetected={setVideoDurationSec}
        />

        <CompactMetronomeBar
          syncedBpm={selectedSection?.workingBpm || song.bpm}
          syncKey={selectedSection?.id ?? song.id}
          contextLabel={selectedSection ? selectedSection.name : song.title}
        />

        {selectedSection && (
          <TempoLadderCard
            section={selectedSection}
            onPatchSection={commitSectionPatch}
          />
        )}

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

                <div className="reference-header-actions">
                  <button
                    type="button"
                    className="pill-btn section-listen-btn"
                    disabled={!canListen}
                    title={listenTitle}
                    onClick={handleListenSection}
                  >
                    <Headphones size={16} aria-hidden="true" />
                    <span>Listen</span>
                  </button>

                  <button
                    type="button"
                    className={`hotspot-toggle ${selectedSection.isHotspot ? 'is-hotspot' : ''}`}
                    aria-pressed={selectedSection.isHotspot}
                    onClick={handleToggleHotspot}
                  >
                    <Flame size={18} aria-hidden="true" />
                    <span>{selectedSection.isHotspot ? 'Hotspot On' : 'Hotspot'}</span>
                  </button>

                  <button
                    type="button"
                    className={`pill-btn section-details-toggle ${sectionDetailsOpen ? 'is-active' : ''}`}
                    aria-expanded={sectionDetailsOpen}
                    aria-controls="selected-section-details"
                    onClick={() => setSectionDetailsOpen((prev) => !prev)}
                  >
                    <span>{sectionDetailsOpen ? 'Hide Details' : 'Show Details'}</span>
                    {sectionDetailsOpen ? (
                      <ChevronUp size={16} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={16} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {!sectionDetailsOpen && (
                <div
                  className="section-collapsed-summary"
                  data-testid="section-collapsed-summary"
                >
                  {collapsedSummaryParts.length > 0
                    ? collapsedSummaryParts.join(' · ')
                    : 'No timing, tags, or notes yet'}
                </div>
              )}

              <div className="reference-notation-section" ref={notationSectionRef}>
                <div className="reference-subsection-header">
                  <Music2 size={16} aria-hidden="true" className="notation-placeholder-icon" />
                  <strong>Built-in Drum Notation</strong>
                </div>

                {selectedSection.pattern ? (
                  <DrumNotationEditor
                    key={selectedSection.id}
                    pattern={selectedSection.pattern}
                    bpm={selectedSection.workingBpm || song.bpm}
                    title={selectedSection.name}
                    repeatCount={selectedSection.repeatCount}
                    defaultGridOpen={autoOpenGridSectionId === selectedSection.id}
                    onChange={(updater) =>
                      commitSectionPatch((cur) => ({
                        ...cur,
                        pattern: updater(cur.pattern ?? createEmptyPattern(1, '16th')),
                      }))
                    }
                  />
                ) : (
                  <div className="notation-empty-card">
                    <div className="notation-empty-body">
                      <strong>No built-in drum pattern yet</strong>
                      <p className="muted-text">
                        Sketch a 1- or 2-bar groove on the 5-line drum staff and preview it offline.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        setAutoOpenGridSectionId(selectedSection.id);
                        commitSectionPatch({ pattern: createEmptyPattern(1, '16th') });
                      }}
                    >
                      <Plus size={16} aria-hidden="true" />
                      <span>Add Drum Pattern</span>
                    </button>
                  </div>
                )}
              </div>

              {!sectionDetailsOpen && selectedSection.screenshots.length > 0 && (
                <SectionScreenshots
                  key={selectedSection.id}
                  screenshots={selectedSection.screenshots}
                  compactReadOnly
                  onAdd={(added) =>
                    commitSectionPatch((cur) => ({
                      ...cur,
                      screenshots: [...cur.screenshots, ...added],
                    }))
                  }
                  onRemove={(attachmentId) =>
                    commitSectionPatch((cur) => ({
                      ...cur,
                      screenshots: cur.screenshots.filter((s) => s.id !== attachmentId),
                    }))
                  }
                />
              )}

              {sectionDetailsOpen && (
                <div
                  id="selected-section-details"
                  className="section-details-panel"
                  data-testid="section-details-panel"
                >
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

                    <label className="form-field">
                      <span>Repeats (×)</span>
                      <input
                        ref={repeatsInputRef}
                        type="number"
                        min={MIN_REPEAT_COUNT}
                        max={MAX_REPEAT_COUNT}
                        className="text-input"
                        value={draftRepeats}
                        onChange={(e) => setDraftRepeats(e.target.value)}
                        onBlur={() => void commitRepeats(draftRepeats)}
                        onKeyDown={handleRepeatsKeyDown}
                        placeholder="1"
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

                  <SectionScreenshots
                    key={selectedSection.id}
                    screenshots={selectedSection.screenshots}
                    onAdd={(added) =>
                      commitSectionPatch((cur) => ({
                        ...cur,
                        screenshots: [...cur.screenshots, ...added],
                      }))
                    }
                    onRemove={(attachmentId) =>
                      commitSectionPatch((cur) => ({
                        ...cur,
                        screenshots: cur.screenshots.filter((s) => s.id !== attachmentId),
                      }))
                    }
                  />
                </div>
              )}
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

      {/* Right Pane: Quick Actions & Sections List */}
      <div className="studio-right">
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

            <button
              type="button"
              className="btn-secondary"
              onClick={() => setTabImportOpen(true)}
            >
              <FileMusic size={16} aria-hidden="true" />
              <span>Import Tab File</span>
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
                        {sec.pattern && (
                          <span className="ref-mini-chip" title="Built-in drum notation saved">
                            <Music2 size={12} aria-hidden="true" />
                            <span>{sec.pattern.bars}B</span>
                          </span>
                        )}
                        {sec.screenshots.length > 0 && (
                          <span className="ref-mini-chip" title={`${sec.screenshots.length} chart screenshot(s)`}>
                            <ImageIcon size={12} aria-hidden="true" />
                            <span>{sec.screenshots.length}</span>
                          </span>
                        )}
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

      <TabImportModal
        open={tabImportOpen}
        song={song}
        existingSections={orderedSections}
        onClose={() => setTabImportOpen(false)}
        onApplyImport={handleApplyTabImport}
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
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dialogRef = useDialog(open, onClose, textareaRef);
  const [text, setText] = useState('');

  useEffect(() => {
    if (!open) return;
    setText('');
  }, [open]);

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
