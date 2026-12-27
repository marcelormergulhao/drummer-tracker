/** Today 4-block weekday session runner with Warm-Up/Hotspot 1-tap BPM sync, SM-2 spaced review, Pad-Only mode, and session logger. */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ExternalLink,
  Flame,
  Gauge,
  Headphones,
  ListMusic,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react';
import type {
  Feeder,
  PracticeBlockId,
  PracticeLog,
  PracticeMode,
  Section,
  Song,
  TimeSignature,
} from '../domain/types';
import { resolveTimeSignature } from '../domain/drumNotation';
import type { SectionPatch } from '../storage/db';
import {
  STREAK_TARGET,
  applyCleanRep,
  applyMissedRep,
  computeSongMastery,
  getSectionProgressPercent,
  type DueReviewItem,
  type Sm2Rating,
} from '../domain/practiceEngine';
import { sanitizeHttpUrl } from '../domain/songStudio';
import {
  DEFAULT_YEARLY_SONG_GOAL,
  MODE_DEFAULT_MINUTES,
  clampSessionMinutes,
  computePracticeStats,
  computeRepertoireProgress,
  groupSectionsBySong,
  matchWarmUpFeeders,
  pickDailyDefaultFeeder,
  selectPriorityHotspots,
} from '../domain/todaySession';
import { formatTimerSeconds, useBlockTimer } from '../hooks/useBlockTimer';
import { DrumStaffSvg } from './DrumStaffSvg';
import { RepertoireShelfCard } from './RepertoireShelfCard';
import { Sm2RatingButtons } from './Sm2RatingButtons';

interface TodayViewProps {
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
  practiceLogs: PracticeLog[];
  dueReviewItems: DueReviewItem[];
  todayKey: string;
  onOpenSong: (songId: string) => void;
  onOpenSongsTab: () => void;
  onOpenFeeder: (feederId: string) => void;
  onPatchSection: (sectionId: string, patch: SectionPatch) => Promise<boolean>;
  onRateDueReview: (item: DueReviewItem, rating: Sm2Rating) => Promise<boolean>;
  onSavePracticeLog: (log: PracticeLog) => Promise<boolean>;
  onDeletePracticeLog: (logId: string) => Promise<boolean>;
  onSyncMetronomeBpm?: (bpm: number, syncKey?: string, timeSignature?: TimeSignature) => void;
}

const STREAK_INDICES = [0, 1, 2, 3, 4] as const;

const MODE_OPTIONS: { id: PracticeMode; label: string }[] = [
  { id: 'weekday', label: 'Weekday 30m' },
  { id: 'pad-only', label: 'Pad-Only' },
  { id: 'weekend', label: 'Weekend / Free' },
];

const MODE_LABELS: Record<PracticeMode, string> = {
  weekday: 'Weekday',
  'pad-only': 'Pad-Only',
  weekend: 'Weekend',
};

interface BlockTimerControlsProps {
  blockLabel: string;
  defaultSeconds: number;
}

function BlockTimerControls({ blockLabel, defaultSeconds }: BlockTimerControlsProps) {
  const timer = useBlockTimer(defaultSeconds);

  return (
    <div className="block-timer-controls" role="group" aria-label={`${blockLabel} timer`}>
      <span
        className={`timer-readout ${timer.running ? 'is-running' : ''} ${timer.completed ? 'is-complete' : ''}`}
      >
        <Timer size={14} aria-hidden="true" />
        <span>{timer.completed ? 'Done!' : formatTimerSeconds(timer.remainingSeconds)}</span>
      </span>
      <button
        type="button"
        className={`timer-btn ${timer.running ? 'is-active' : ''}`}
        aria-label={timer.running ? `Pause ${blockLabel} timer` : `Start ${blockLabel} timer`}
        onClick={timer.running ? timer.pause : timer.start}
      >
        {timer.running ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="timer-btn"
        aria-label={`Reset ${blockLabel} timer`}
        onClick={timer.reset}
      >
        <RotateCcw size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

export function TodayView({
  songs,
  sections,
  feeders,
  practiceLogs,
  dueReviewItems,
  todayKey,
  onOpenSong,
  onOpenSongsTab,
  onOpenFeeder,
  onPatchSection,
  onRateDueReview,
  onSavePracticeLog,
  onDeletePracticeLog,
  onSyncMetronomeBpm,
}: TodayViewProps) {
  const [padOnly, setPadOnly] = useState(false);
  const [completedBlocks, setCompletedBlocks] = useState<PracticeBlockId[]>([]);
  const [expandedDoneBlocks, setExpandedDoneBlocks] = useState<PracticeBlockId[]>([]);
  const [manualFeederId, setManualFeederId] = useState<string | null>(null);
  const [manualHotspotId, setManualHotspotId] = useState<string | null>(null);
  const [hotspotCelebration, setHotspotCelebration] = useState<string | null>(null);

  // Session Logger state
  const [sessionMode, setSessionMode] = useState<PracticeMode>('weekday');
  const [draftKitMin, setDraftKitMin] = useState(String(MODE_DEFAULT_MINUTES.weekday.kit));
  const [draftPadMin, setDraftPadMin] = useState(String(MODE_DEFAULT_MINUTES.weekday.pad));
  const [sessionNote, setSessionNote] = useState('');
  const [loggingBusy, setLoggingBusy] = useState(false);
  const [logSavedMsg, setLogSavedMsg] = useState<string | null>(null);

  const activeSong = useMemo(
    () => songs.find((song) => song.status === 'active') ?? null,
    [songs],
  );

  const sectionsBySong = useMemo(() => groupSectionsBySong(sections), [sections]);

  const activeSections = useMemo(
    () => (activeSong ? sectionsBySong[activeSong.id] ?? [] : []),
    [activeSong, sectionsBySong],
  );

  const activeHotspots = useMemo(
    () => activeSections.filter((sec) => sec.isHotspot),
    [activeSections],
  );

  const activeMastery = useMemo(
    () => (activeSong ? computeSongMastery(activeSong, activeSections) : null),
    [activeSong, activeSections],
  );

  const warmUpMatch = useMemo(
    () => matchWarmUpFeeders(activeSections, feeders, padOnly),
    [activeSections, feeders, padOnly],
  );

  const priorityHotspots = useMemo(
    () => selectPriorityHotspots(activeSections),
    [activeSections],
  );

  const stats = useMemo(
    () => computePracticeStats(practiceLogs, todayKey),
    [practiceLogs, todayKey],
  );

  const repertoire = useMemo(
    () => computeRepertoireProgress(songs, sectionsBySong, DEFAULT_YEARLY_SONG_GOAL),
    [songs, sectionsBySong],
  );

  // Reset manual feeder selection when switching active song or Pad-Only Day mode
  useEffect(() => {
    setManualFeederId(null);
  }, [activeSong?.id, padOnly]);

  // Reset manual hotspot selection when active song changes
  useEffect(() => {
    setManualHotspotId(null);
    setHotspotCelebration(null);
  }, [activeSong?.id]);

  const selectedFeeder = useMemo(() => {
    if (manualFeederId) {
      const explicit = feeders.find((f) => f.id === manualFeederId);
      if (explicit) return explicit;
    }
    return pickDailyDefaultFeeder(warmUpMatch.feeders, todayKey) ?? feeders[0] ?? null;
  }, [feeders, manualFeederId, warmUpMatch.feeders, todayKey]);

  function handleNextMatchedFeeder() {
    if (warmUpMatch.feeders.length <= 1 || !selectedFeeder) return;
    const currentIdx = warmUpMatch.feeders.findIndex((f) => f.id === selectedFeeder.id);
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % warmUpMatch.feeders.length : 0;
    setManualFeederId(warmUpMatch.feeders[nextIdx].id);
  }

  const selectedHotspot = useMemo(() => {
    if (manualHotspotId) {
      const explicit = priorityHotspots.find((s) => s.id === manualHotspotId);
      if (explicit) return explicit;
    }
    return priorityHotspots[0] ?? null;
  }, [manualHotspotId, priorityHotspots]);

  const recentLogs = useMemo(
    () =>
      [...practiceLogs]
        .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 5),
    [practiceLogs],
  );

  const externalLinks = useMemo(() => {
    if (!activeSong) return [];
    const entries: { label: string; url: string | undefined }[] = [
      { label: 'Songsterr', url: sanitizeHttpUrl(activeSong.externalLinks.songsterr) },
      { label: 'Moises', url: sanitizeHttpUrl(activeSong.externalLinks.moises) },
      { label: 'Soundslice', url: sanitizeHttpUrl(activeSong.externalLinks.soundslice) },
      { label: 'Groove Scribe', url: sanitizeHttpUrl(activeSong.externalLinks.grooveScribe) },
    ];
    return entries.filter((entry): entry is { label: string; url: string } => Boolean(entry.url));
  }, [activeSong]);

  function applyModeDefaults(nextMode: PracticeMode) {
    setSessionMode(nextMode);
    setDraftKitMin(String(MODE_DEFAULT_MINUTES[nextMode].kit));
    setDraftPadMin(String(MODE_DEFAULT_MINUTES[nextMode].pad));
    setLogSavedMsg(null);
  }

  function handleTogglePadOnly() {
    const nextPadOnly = !padOnly;
    setPadOnly(nextPadOnly);
    applyModeDefaults(nextPadOnly ? 'pad-only' : 'weekday');
  }

  function toggleBlockDone(blockId: PracticeBlockId) {
    setCompletedBlocks((prev) => {
      const wasDone = prev.includes(blockId);
      if (wasDone) {
        setExpandedDoneBlocks((exp) => exp.filter((id) => id !== blockId));
        return prev.filter((id) => id !== blockId);
      }
      setExpandedDoneBlocks((exp) => exp.filter((id) => id !== blockId));
      return [...prev, blockId];
    });
  }

  function toggleBlockExpand(blockId: PracticeBlockId) {
    setExpandedDoneBlocks((prev) =>
      prev.includes(blockId) ? prev.filter((id) => id !== blockId) : [...prev, blockId],
    );
  }

  function isBlockCollapsed(blockId: PracticeBlockId): boolean {
    return completedBlocks.includes(blockId) && !expandedDoneBlocks.includes(blockId);
  }

  function handleInlineCleanRep() {
    if (!selectedHotspot) return;
    const willStepUp = selectedHotspot.streak + 1 >= STREAK_TARGET;
    const preview = applyCleanRep(selectedHotspot);
    setHotspotCelebration(
      willStepUp ? `5/5 clean! Stepped up to ${preview.workingBpm} BPM` : null,
    );
    void onPatchSection(selectedHotspot.id, (cur) => applyCleanRep(cur));
  }

  function handleInlineMissedRep() {
    if (!selectedHotspot) return;
    setHotspotCelebration(null);
    void onPatchSection(selectedHotspot.id, (cur) => applyMissedRep(cur));
  }

  function commitMinutesDraft(raw: string, setter: (val: string) => void) {
    const trimmed = raw.trim();
    const parsed = trimmed === '' ? 0 : Number(trimmed);
    setter(String(clampSessionMinutes(parsed)));
  }

  async function handleLogSession(event: FormEvent) {
    event.preventDefault();
    if (loggingBusy) return;

    const kitMinutes = clampSessionMinutes(draftKitMin.trim() === '' ? 0 : Number(draftKitMin));
    const padMinutes = clampSessionMinutes(draftPadMin.trim() === '' ? 0 : Number(draftPadMin));
    setDraftKitMin(String(kitMinutes));
    setDraftPadMin(String(padMinutes));

    const trimmedNote = sessionNote.trim();
    const record: PracticeLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: todayKey,
      mode: sessionMode,
      kitMinutes,
      padMinutes,
      songId: activeSong?.id,
      completedBlocks: [...completedBlocks],
      note: trimmedNote || undefined,
      updatedAt: new Date().toISOString(),
    };

    setLoggingBusy(true);
    try {
      const ok = await onSavePracticeLog(record);
      if (ok) {
        setSessionNote('');
        setLogSavedMsg('Session logged to local history.');
      }
    } finally {
      setLoggingBusy(false);
    }
  }

  const hotspotProgressPct = selectedHotspot ? getSectionProgressPercent(selectedHotspot) : 0;

  return (
    <div className="today-layout" data-testid="today-view">
      {/* Top Focus & Stats Strip */}
      <section className={`hero-card ${padOnly ? 'is-pad-only' : ''}`}>
        <div className="hero-main">
          <div className="hero-eyebrow-row">
            <span className="eyebrow">Current Focus Song</span>
            {padOnly && (
              <span className="surface-badge surface-pad">Quiet Pad-Only Day Active</span>
            )}
          </div>

          {activeSong ? (
            <>
              <div className="hero-title-row">
                <h1>{activeSong.title}</h1>
                {activeMastery && (
                  <span className={`mastery-badge mastery-level-${activeMastery.level}`}>
                    {activeMastery.label}
                  </span>
                )}
              </div>
              <p className="hero-subtitle">
                {activeSong.artist} · <strong>{activeSong.bpm} BPM</strong> ·{' '}
                {activeSections.length} sections · {activeHotspots.length} hotspots
              </p>
            </>
          ) : (
            <>
              <h1>Pick an Active Song</h1>
              <p className="hero-subtitle">
                Promote a song from Backlog in the Songs tab to start today&apos;s song-linked plan.
              </p>
            </>
          )}

          <div className="hero-actions">
            {activeSong ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => onOpenSong(activeSong.id)}
              >
                <Play size={16} aria-hidden="true" />
                <span>Open Studio</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={onOpenSongsTab}
              >
                <ListMusic size={16} aria-hidden="true" />
                <span>Choose Active Song</span>
              </button>
            )}

            <button
              type="button"
              className={`pad-only-toggle ${padOnly ? 'is-active' : ''}`}
              aria-pressed={padOnly}
              onClick={handleTogglePadOnly}
            >
              <Headphones size={16} aria-hidden="true" />
              <span>Pad-Only Day</span>
            </button>
          </div>
        </div>

        <div className="hero-metrics" data-testid="today-stats-strip">
          <div className="metric-box">
            <span className="metric-value">{stats.currentStreakDays} d</span>
            <span className="metric-label">Streak</span>
          </div>
          <div className="metric-box">
            <span className="metric-value metric-kit">{stats.totalKitMinutes} min</span>
            <span className="metric-label">Kit</span>
          </div>
          <div className="metric-box">
            <span className="metric-value metric-pad">{stats.totalPadMinutes} min</span>
            <span className="metric-label">Pad</span>
          </div>
          <div className="metric-box">
            <span className="metric-value">
              {repertoire.masteredCount} / {repertoire.yearlyGoal}
            </span>
            <span className="metric-label">Repertoire</span>
          </div>
        </div>
      </section>

      {/* Flexible 4-Block 30-Min Checklist */}
      <section className="blocks-grid" aria-label="30-minute weekday practice blocks">
        {/* Block 1: Song-Linked Warm-Up */}
        {(() => {
          const done = completedBlocks.includes('warmup');
          const collapsed = isBlockCollapsed('warmup');
          return (
            <article
              className={`block-card ${done ? 'is-done' : ''} ${collapsed ? 'is-collapsed' : ''}`}
              data-testid="today-block-warmup"
            >
              <div className="block-top-row">
                <div className="block-header">
                  <label className="block-done-toggle">
                    <input
                      type="checkbox"
                      className="block-done-checkbox"
                      aria-label="Mark Warm-Up done"
                      checked={done}
                      onChange={() => toggleBlockDone('warmup')}
                    />
                    <span className="block-badge">5 min</span>
                  </label>
                  <h2>1. Song-Linked Warm-Up</h2>
                  {collapsed && selectedFeeder && (
                    <span className="block-collapsed-summary">
                      {selectedFeeder.name} · {selectedFeeder.defaultBpm} BPM
                    </span>
                  )}
                </div>
                <div className="block-top-actions">
                  <BlockTimerControls blockLabel="Warm-Up" defaultSeconds={5 * 60} />
                  {done && (
                    <button
                      type="button"
                      className="btn-secondary block-collapse-toggle"
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? 'Show Warm-Up details' : 'Hide Warm-Up details'}
                      onClick={() => toggleBlockExpand('warmup')}
                    >
                      {collapsed ? (
                        <>
                          <ChevronDown size={15} aria-hidden="true" />
                          <span>Show</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp size={15} aria-hidden="true" />
                          <span>Hide</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {!collapsed && (
                <>
                  <div className="warmup-match-bar">
                    {warmUpMatch.isFallback ? (
                      <span className="warmup-fallback-badge">
                        {padOnly
                          ? 'Pad-Only fallback · Quiet pad drill prioritized'
                          : 'Fallback drill · Pick any Feeder below'}
                      </span>
                    ) : (
                      <div className="feeder-meta">
                        <span className="warmup-match-label">Matched tags:</span>
                        {warmUpMatch.matchedTags.slice(0, 4).map((tag) => (
                          <span key={tag} className="tag-chip">
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {feeders.length > 0 && selectedFeeder ? (
                    <>
                      <div className="warmup-selector-row">
                        <select
                          className="select-input warmup-feeder-select"
                          aria-label="Select warm-up feeder"
                          value={selectedFeeder.id}
                          onChange={(e) => setManualFeederId(e.target.value)}
                        >
                          {warmUpMatch.feeders.length > 0 && !warmUpMatch.isFallback ? (
                            <>
                              <optgroup label="Matched to Active Song">
                                {warmUpMatch.feeders.map((feeder) => (
                                  <option key={feeder.id} value={feeder.id}>
                                    {feeder.name} ({feeder.surface.toUpperCase()} · {feeder.defaultBpm} BPM)
                                  </option>
                                ))}
                              </optgroup>
                              {feeders.some((f) => !warmUpMatch.feeders.some((m) => m.id === f.id)) && (
                                <optgroup label="Other Feeders">
                                  {feeders
                                    .filter((f) => !warmUpMatch.feeders.some((m) => m.id === f.id))
                                    .map((feeder) => (
                                      <option key={feeder.id} value={feeder.id}>
                                        {feeder.name} ({feeder.surface.toUpperCase()} · {feeder.defaultBpm} BPM)
                                      </option>
                                    ))}
                                </optgroup>
                              )}
                            </>
                          ) : (
                            warmUpMatch.feeders.map((feeder) => (
                              <option key={feeder.id} value={feeder.id}>
                                {feeder.name} ({feeder.surface.toUpperCase()} · {feeder.defaultBpm} BPM)
                              </option>
                            ))
                          )}
                        </select>

                        {warmUpMatch.feeders.length > 1 && (
                          <button
                            type="button"
                            className="btn-secondary"
                            aria-label="Next matched warm-up"
                            onClick={handleNextMatchedFeeder}
                          >
                            <Shuffle size={15} aria-hidden="true" />
                            <span>Next Match</span>
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn-secondary sync-bpm-btn"
                          title={`Sync nav-bar metronome to ${selectedFeeder.name} (${selectedFeeder.defaultBpm} BPM · ${resolveTimeSignature(selectedFeeder.pattern?.timeSignature)})`}
                          onClick={() =>
                            onSyncMetronomeBpm?.(
                              selectedFeeder.defaultBpm,
                              undefined,
                              resolveTimeSignature(selectedFeeder.pattern?.timeSignature),
                            )
                          }
                        >
                          <Gauge size={15} aria-hidden="true" />
                          <span>Sync {selectedFeeder.defaultBpm} BPM</span>
                        </button>

                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => onOpenFeeder(selectedFeeder.id)}
                        >
                          <Sliders size={15} aria-hidden="true" />
                          <span>Open in Feeders</span>
                        </button>
                      </div>

                      <div className="warmup-feeder-summary">
                        <div className="warmup-feeder-title-row">
                          <strong data-testid="warmup-selected-name">{selectedFeeder.name}</strong>
                          <span className={`surface-badge surface-${selectedFeeder.surface}`}>
                            {selectedFeeder.surface.toUpperCase()} · {selectedFeeder.defaultBpm} BPM
                          </span>
                        </div>
                        {selectedFeeder.notes && <p className="muted-text">{selectedFeeder.notes}</p>}
                      </div>

                      {selectedFeeder.pattern && (
                        <DrumStaffSvg
                          pattern={selectedFeeder.pattern}
                          title={selectedFeeder.name}
                          responsiveMeasures
                        />
                      )}
                    </>
                  ) : (
                    <div className="placeholder-pill">
                      No Feeders in your library yet. Add a Pad or Kit drill in the Feeders tab.
                    </div>
                  )}
                </>
              )}
            </article>
          );
        })()}

        {/* Block 2: Spaced Review */}
        {(() => {
          const done = completedBlocks.includes('review');
          const collapsed = isBlockCollapsed('review');
          return (
            <article
              className={`block-card ${done ? 'is-done' : ''} ${collapsed ? 'is-collapsed' : ''}`}
              data-testid="today-spaced-review"
            >
              <div className="block-top-row">
                <div className="block-header">
                  <label className="block-done-toggle">
                    <input
                      type="checkbox"
                      className="block-done-checkbox"
                      aria-label="Mark Spaced Review done"
                      checked={done}
                      onChange={() => toggleBlockDone('review')}
                    />
                    <span className="block-badge">5 min</span>
                  </label>
                  <h2>2. Spaced Review</h2>
                  {collapsed && (
                    <span className="block-collapsed-summary">
                      {dueReviewItems.length === 0
                        ? '0 due today'
                        : `${dueReviewItems.length} due today`}
                    </span>
                  )}
                </div>
                <div className="block-top-actions">
                  <BlockTimerControls blockLabel="Spaced Review" defaultSeconds={5 * 60} />
                  {done && (
                    <button
                      type="button"
                      className="btn-secondary block-collapse-toggle"
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? 'Show Spaced Review details' : 'Hide Spaced Review details'}
                      onClick={() => toggleBlockExpand('review')}
                    >
                      {collapsed ? (
                        <>
                          <ChevronDown size={15} aria-hidden="true" />
                          <span>Show</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp size={15} aria-hidden="true" />
                          <span>Hide</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {!collapsed && (
                <>
                  <p className="muted-text">
                    SM-2 cold checks (max 2 due items/day) appear once hotspots reach 70% target BPM.
                  </p>

                  {padOnly && (
                    <div className="pad-only-tip">
                      Pad-Only Day: run cold-recall checks quietly on a practice pad (sticking, accents, and
                      mental form) before rating.
                    </div>
                  )}

                  {dueReviewItems.length === 0 ? (
                    <div className="placeholder-pill">
                      0 items due today · Hotspots enroll automatically at ≥70% target BPM
                    </div>
                  ) : (
                    <ul className="due-review-list">
                      {dueReviewItems.map((item) => (
                        <li key={`${item.kind}-${item.id}`} className="due-review-item">
                          <div className="due-review-info">
                            <strong>{item.label}</strong>
                            <span className="due-review-meta">
                              {item.kind === 'section'
                                ? `${item.workingBpm}/${item.targetBpm} BPM · Due ${item.sm2.dueDate}`
                                : `Full song · ${item.bpm} BPM · Due ${item.sm2.dueDate}`}
                            </span>
                          </div>
                          <Sm2RatingButtons
                            ariaLabel={`Rate ${item.label}`}
                            onRate={(rating) => onRateDueReview(item, rating)}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </article>
          );
        })()}

        {/* Block 3: Hotspot Tempo Ladder */}
        {(() => {
          const done = completedBlocks.includes('hotspot');
          const collapsed = isBlockCollapsed('hotspot');
          return (
            <article
              className={`block-card ${done ? 'is-done' : ''} ${collapsed ? 'is-collapsed' : ''}`}
              data-testid="today-block-hotspot"
            >
              <div className="block-top-row">
                <div className="block-header">
                  <label className="block-done-toggle">
                    <input
                      type="checkbox"
                      className="block-done-checkbox"
                      aria-label="Mark Hotspot Ladder done"
                      checked={done}
                      onChange={() => toggleBlockDone('hotspot')}
                    />
                    <span className="block-badge is-accent">15 min</span>
                  </label>
                  <h2>3. Hotspot Tempo Ladder</h2>
                  {collapsed && selectedHotspot && (
                    <span className="block-collapsed-summary">
                      {selectedHotspot.name} · {selectedHotspot.workingBpm}/{selectedHotspot.targetBpm} BPM
                    </span>
                  )}
                </div>
                <div className="block-top-actions">
                  <BlockTimerControls blockLabel="Hotspot Ladder" defaultSeconds={15 * 60} />
                  {done && (
                    <button
                      type="button"
                      className="btn-secondary block-collapse-toggle"
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? 'Show Hotspot Ladder details' : 'Hide Hotspot Ladder details'}
                      onClick={() => toggleBlockExpand('hotspot')}
                    >
                      {collapsed ? (
                        <>
                          <ChevronDown size={15} aria-hidden="true" />
                          <span>Show</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp size={15} aria-hidden="true" />
                          <span>Hide</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {!collapsed && (
                <>
                  {activeSong && selectedHotspot ? (
                    <>
                      <div className="hotspot-switcher" role="group" aria-label="Priority hotspots">
                        {priorityHotspots.map((sec) => {
                          const active = sec.id === selectedHotspot.id;
                          return (
                            <button
                              key={sec.id}
                              type="button"
                              className={`pill-btn hotspot-pill ${active ? 'is-active' : ''}`}
                              aria-pressed={active}
                              onClick={() => {
                                setManualHotspotId(sec.id);
                                setHotspotCelebration(null);
                              }}
                            >
                              {sec.isHotspot && (
                                <Flame size={14} aria-hidden="true" className="hotspot-icon" />
                              )}
                              <span>{sec.name}</span>
                              <span className="hotspot-pill-bpm">
                                {sec.bestCleanBpm}/{sec.targetBpm}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {padOnly && (
                        <div className="pad-only-tip">
                          Pad-Only Day: drill fills, accents, and stickings for{' '}
                          <strong>{selectedHotspot.name}</strong> quietly on your practice pad at{' '}
                          <strong>{selectedHotspot.workingBpm} BPM</strong>.
                        </div>
                      )}

                      {selectedHotspot.pattern && (
                        <DrumStaffSvg
                          pattern={selectedHotspot.pattern}
                          title={selectedHotspot.name}
                          responsiveMeasures
                        />
                      )}

                      <div className="inline-ladder-box">
                        <div className="inline-ladder-metrics">
                          <div className="inline-bpm-readout">
                            <span className="inline-metric-label">Working</span>
                            <strong className="inline-working-bpm">{selectedHotspot.workingBpm} BPM</strong>
                          </div>
                          <div className="inline-bpm-readout">
                            <span className="inline-metric-label">Best / Target</span>
                            <strong>
                              {selectedHotspot.bestCleanBpm} / {selectedHotspot.targetBpm} BPM ({hotspotProgressPct}%)
                            </strong>
                          </div>
                          <div className="inline-ladder-metric-actions">
                            <button
                              type="button"
                              className="btn-secondary sync-bpm-btn"
                              title={`Sync nav-bar metronome to ${selectedHotspot.name} (${selectedHotspot.workingBpm} BPM · ${resolveTimeSignature(selectedHotspot.pattern?.timeSignature)})`}
                              onClick={() =>
                                onSyncMetronomeBpm?.(
                                  selectedHotspot.workingBpm,
                                  undefined,
                                  resolveTimeSignature(selectedHotspot.pattern?.timeSignature),
                                )
                              }
                            >
                              <Gauge size={15} aria-hidden="true" />
                              <span>Sync {selectedHotspot.workingBpm} BPM</span>
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => onOpenSong(activeSong.id)}
                            >
                              <Play size={15} aria-hidden="true" />
                              <span>Open in Studio</span>
                            </button>
                          </div>
                        </div>

                        <div className="ladder-streak-row">
                          <div
                            className="streak-pips"
                            role="img"
                            aria-label={`Clean streak ${selectedHotspot.streak} of ${STREAK_TARGET}`}
                          >
                            {STREAK_INDICES.map((idx) => (
                              <span
                                key={idx}
                                className={`streak-pip ${idx < selectedHotspot.streak ? 'is-filled' : ''}`}
                                aria-hidden="true"
                              />
                            ))}
                          </div>
                          <span className="streak-counter">
                            {selectedHotspot.streak} / {STREAK_TARGET}
                          </span>
                        </div>

                        <div className="ladder-celebration-slot" role="status" aria-live="polite">
                          {hotspotCelebration && (
                            <div className="ladder-celebration">
                              <Sparkles size={16} aria-hidden="true" />
                              <span>{hotspotCelebration}</span>
                            </div>
                          )}
                        </div>

                        <div className="ladder-actions">
                          <button
                            type="button"
                            className="btn-ladder-clean"
                            onClick={handleInlineCleanRep}
                          >
                            <CheckCircle2 size={20} aria-hidden="true" />
                            <span>Clean Rep (+1)</span>
                          </button>

                          <button
                            type="button"
                            className="btn-ladder-missed"
                            onClick={handleInlineMissedRep}
                          >
                            <RotateCcw size={18} aria-hidden="true" />
                            <span>Missed (-5 BPM)</span>
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="placeholder-pill">
                      {activeSong
                        ? 'No sections mapped yet for this song. Open Song Studio to add Hotspots.'
                        : 'Select an active song in the Songs tab to run inline Hotspot Tempo Ladders.'}
                    </div>
                  )}
                </>
              )}
            </article>
          );
        })()}

        {/* Block 4: Context Play-Along */}
        {(() => {
          const done = completedBlocks.includes('playalong');
          const collapsed = isBlockCollapsed('playalong');
          return (
            <article
              className={`block-card ${done ? 'is-done' : ''} ${collapsed ? 'is-collapsed' : ''}`}
              data-testid="today-block-playalong"
            >
              <div className="block-top-row">
                <div className="block-header">
                  <label className="block-done-toggle">
                    <input
                      type="checkbox"
                      className="block-done-checkbox"
                      aria-label="Mark Play-Along done"
                      checked={done}
                      onChange={() => toggleBlockDone('playalong')}
                    />
                    <span className="block-badge">5 min</span>
                  </label>
                  <h2>4. Context Play-Along</h2>
                  {collapsed && activeSong && (
                    <span className="block-collapsed-summary">
                      {activeSong.title} · {activeSong.bpm} BPM
                    </span>
                  )}
                </div>
                <div className="block-top-actions">
                  <BlockTimerControls blockLabel="Play-Along" defaultSeconds={5 * 60} />
                  {done && (
                    <button
                      type="button"
                      className="btn-secondary block-collapse-toggle"
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? 'Show Play-Along details' : 'Hide Play-Along details'}
                      onClick={() => toggleBlockExpand('playalong')}
                    >
                      {collapsed ? (
                        <>
                          <ChevronDown size={15} aria-hidden="true" />
                          <span>Show</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp size={15} aria-hidden="true" />
                          <span>Hide</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {!collapsed && (
                <>
                  <p className="muted-text">
                    Finish on a musical run-through connecting drills back to the full track.
                  </p>

                  {padOnly && (
                    <div className="pad-only-tip">
                      Pad-Only Day: put on headphones and tap through the full song form on your practice
                      pad at 75–100% speed to lock transitions.
                    </div>
                  )}

                  {activeSong ? (
                    <div className="handoff-row">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => onOpenSong(activeSong.id)}
                      >
                        <Play size={16} aria-hidden="true" />
                        <span>Open Song Studio</span>
                      </button>

                      {externalLinks.map((item) => (
                        <a
                          key={item.label}
                          className="link-pill"
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.label} <ExternalLink size={14} aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="handoff-row">
                      <button type="button" className="btn-secondary" onClick={onOpenSongsTab}>
                        <ListMusic size={16} aria-hidden="true" />
                        <span>Browse Songs</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </article>
          );
        })()}
      </section>

      {/* Bottom Row: Session Logger & 12-Month Repertoire Shelf */}
      <div className="today-bottom-grid">
        <section
          className="studio-card session-logger-card"
          data-testid="session-logger-card"
          aria-label="Log Practice Session"
        >
          <div className="session-logger-header">
            <div className="repertoire-shelf-title">
              <ClipboardCheck size={18} aria-hidden="true" className="mode-icon-amber" />
              <div>
                <h2>Log Practice Session</h2>
                <p className="muted-text">
                  {completedBlocks.length} / 4 blocks checked · {stats.sessionsLast7Days} sessions
                  in last 7 days
                </p>
              </div>
            </div>
          </div>

          <form className="session-logger-form" onSubmit={(e) => void handleLogSession(e)}>
            <div className="control-cluster" role="group" aria-label="Session mode">
              {MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pill-btn ${sessionMode === opt.id ? 'is-active' : ''}`}
                  aria-pressed={sessionMode === opt.id}
                  onClick={() => applyModeDefaults(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="session-minutes-grid">
              <label className="field-label">
                <span>Kit (min)</span>
                <input
                  type="number"
                  min={0}
                  max={300}
                  className="text-input"
                  value={draftKitMin}
                  onChange={(e) => setDraftKitMin(e.target.value)}
                  onBlur={() => commitMinutesDraft(draftKitMin, setDraftKitMin)}
                />
              </label>

              <label className="field-label">
                <span>Pad (min)</span>
                <input
                  type="number"
                  min={0}
                  max={300}
                  className="text-input"
                  value={draftPadMin}
                  onChange={(e) => setDraftPadMin(e.target.value)}
                  onBlur={() => commitMinutesDraft(draftPadMin, setDraftPadMin)}
                />
              </label>
            </div>

            <label className="field-label">
              <span>Session note (optional)</span>
              <input
                type="text"
                className="text-input"
                maxLength={140}
                placeholder="e.g. Bridge fill clicked at 115 BPM"
                value={sessionNote}
                onChange={(e) => setSessionNote(e.target.value)}
              />
            </label>

            <div className="session-submit-row">
              <button type="submit" className="btn-primary" disabled={loggingBusy}>
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>{loggingBusy ? 'Saving…' : 'Log Session'}</span>
              </button>
              {logSavedMsg && (
                <span className="session-saved-feedback" role="status">
                  {logSavedMsg}
                </span>
              )}
            </div>
          </form>

          {recentLogs.length > 0 && (
            <div className="recent-sessions-wrap">
              <h3 className="recent-sessions-heading">Recent Sessions</h3>
              <ul className="recent-sessions-list">
                {recentLogs.map((log) => (
                  <li key={log.id} className="recent-session-item">
                    <div className="recent-session-main">
                      <div className="recent-session-top">
                        <strong>{log.date}</strong>
                        <span
                          className={`surface-badge ${log.mode === 'pad-only' ? 'surface-pad' : 'surface-kit'}`}
                        >
                          {MODE_LABELS[log.mode]}
                        </span>
                        <span className="recent-session-mins">
                          Kit {log.kitMinutes}m · Pad {log.padMinutes}m
                        </span>
                        {log.completedBlocks.length > 0 && (
                          <span className="tag-chip">{log.completedBlocks.length}/4 blocks</span>
                        )}
                      </div>
                      {log.note && <p className="recent-session-note">{log.note}</p>}
                    </div>
                    <button
                      type="button"
                      className="icon-button icon-button-danger"
                      aria-label={`Delete session log ${log.date}`}
                      onClick={() => void onDeletePracticeLog(log.id)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <RepertoireShelfCard songs={songs} sections={sections} onOpenSong={onOpenSong} />
      </div>
    </div>
  );
}
