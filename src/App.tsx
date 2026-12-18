import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  Drum,
  ExternalLink,
  Flame,
  Gauge,
  ListMusic,
  Moon,
  Settings,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import type { AppTab, Feeder, Section, Song, SongStatus } from './domain/types';
import {
  createInitialColdRecallSm2,
  createInitialHotspotSm2,
  getDueReviewItems,
  rateSm2,
  toLocalDateKey,
  type DueReviewItem,
  type Sm2Rating,
} from './domain/practiceEngine';
import { sanitizeHttpUrl } from './domain/songStudio';
import {
  drummerRepository,
  type DrummerRepository,
  type FeederPatch,
  type SectionPatch,
  type SongPatch,
  type StoreSnapshot,
} from './storage/db';
import { useWakeLock } from './hooks/useWakeLock';
import { FeedersView } from './components/FeedersView';
import { SettingsModal } from './components/SettingsModal';
import { SongsView } from './components/SongsView';

interface AppProps {
  repository?: DrummerRepository;
}

const EMPTY_SNAPSHOT: StoreSnapshot = {
  songs: [],
  sections: [],
  feeders: [],
  practiceLogs: [],
};

const NAV_TABS: { id: AppTab; label: string; icon: typeof CalendarCheck2 }[] = [
  { id: 'today', label: 'Today', icon: CalendarCheck2 },
  { id: 'songs', label: 'Songs', icon: ListMusic },
  { id: 'feeders', label: 'Feeders', icon: Sliders },
  { id: 'metronome', label: 'Metronome', icon: Gauge },
];

export function App({ repository = drummerRepository }: AppProps) {
  const [activeTab, setActiveTab] = useState<AppTab>('today');
  const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<StoreSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const snapshotSeqRef = useRef(0);

  const wakeLock = useWakeLock();

  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      const seq = ++snapshotSeqRef.current;
      try {
        await repository.init();
        const data = await repository.getSnapshot();
        if (!cancelled && seq === snapshotSeqRef.current) {
          setSnapshot(data);
          setLoadError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load local database');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [repository]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const activeSong = useMemo(
    () => snapshot.songs.find((song) => song.status === 'active') ?? null,
    [snapshot.songs],
  );

  const activeSections = useMemo(
    () => (activeSong ? snapshot.sections.filter((sec) => sec.songId === activeSong.id) : []),
    [activeSong, snapshot.sections],
  );

  const activeHotspots = useMemo(
    () => activeSections.filter((sec) => sec.isHotspot),
    [activeSections],
  );

  const matchedFeeders = useMemo(() => {
    const activeTags = new Set(activeSections.flatMap((sec) => sec.tags));
    const pool =
      activeTags.size === 0
        ? snapshot.feeders
        : snapshot.feeders.filter((f) => f.tags.some((t) => activeTags.has(t)));
    const source = pool.length > 0 ? pool : snapshot.feeders;
    return [...source]
      .sort((a, b) => (a.surface === b.surface ? a.name.localeCompare(b.name) : a.surface === 'pad' ? -1 : 1))
      .slice(0, 3);
  }, [activeSections, snapshot.feeders]);

  const dueReviewItems = useMemo(
    () => getDueReviewItems(snapshot.songs, snapshot.sections, toLocalDateKey()),
    [snapshot.songs, snapshot.sections],
  );

  async function refreshSnapshot() {
    const seq = ++snapshotSeqRef.current;
    const data = await repository.getSnapshot();
    if (seq === snapshotSeqRef.current) {
      setSnapshot(data);
    }
  }

  async function runMutation(action: () => Promise<unknown>): Promise<boolean> {
    try {
      setWriteError(null);
      await action();
      await refreshSnapshot();
      return true;
    } catch (err) {
      setWriteError(err instanceof Error ? err.message : 'Failed to save changes locally.');
      return false;
    }
  }

  function handleSaveSong(song: Song): Promise<boolean> {
    return runMutation(() => repository.putSong(song));
  }

  function handlePatchSong(songId: string, patch: SongPatch): Promise<boolean> {
    return runMutation(() => repository.patchSong(songId, patch));
  }

  function handleRateDueReview(item: DueReviewItem, rating: Sm2Rating): Promise<boolean> {
    if (item.kind === 'section') {
      return handlePatchSection(item.sectionId, (cur) => ({
        ...cur,
        sm2: rateSm2(cur.sm2 ?? createInitialHotspotSm2(), rating),
      }));
    }
    return handlePatchSong(item.songId, (cur) => ({
      ...cur,
      sm2: rateSm2(cur.sm2 ?? createInitialColdRecallSm2(), rating),
    }));
  }

  function handleDeleteSong(songId: string): Promise<boolean> {
    return runMutation(() => repository.deleteSong(songId));
  }

  function handleChangeSongStatus(songId: string, nextStatus: SongStatus): Promise<boolean> {
    return runMutation(() => repository.setSongStatus(songId, nextStatus));
  }

  function handlePutSection(section: Section): Promise<boolean> {
    return runMutation(() => repository.putSection(section));
  }

  function handlePatchSection(sectionId: string, patch: SectionPatch): Promise<boolean> {
    return runMutation(() => repository.patchSection(sectionId, patch));
  }

  function handlePutSections(sections: Section[]): Promise<boolean> {
    return runMutation(() => repository.putSections(sections));
  }

  function handleDeleteSection(sectionId: string): Promise<boolean> {
    return runMutation(() => repository.deleteSection(sectionId));
  }

  function handleSaveFeeder(feeder: Feeder): Promise<boolean> {
    return runMutation(() => repository.putFeeder(feeder));
  }

  function handlePatchFeeder(feederId: string, patch: FeederPatch): Promise<boolean> {
    return runMutation(() => repository.patchFeeder(feederId, patch));
  }

  function handleDeleteFeeder(feederId: string): Promise<boolean> {
    return runMutation(() => repository.deleteFeeder(feederId));
  }

  const activeSongsterr = sanitizeHttpUrl(activeSong?.externalLinks.songsterr);
  const activeMoises = sanitizeHttpUrl(activeSong?.externalLinks.moises);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Drum size={22} />
          </span>
          <div className="brand-text">
            <span className="brand-name">Drummer Tracker</span>
            <span className="brand-sub">1 Song / Month Studio</span>
          </div>
        </div>

        <div className="top-bar-center">
          {activeSong ? (
            <button
              type="button"
              className="focus-pill"
              onClick={() => {
                setSelectedSongId(activeSong.id);
                setActiveTab('songs');
              }}
              title="Open Active Song in Song Studio"
            >
              <span className="status-dot" aria-hidden="true" />
              <span className="focus-pill-label">Active:</span>
              <strong>{activeSong.title}</strong>
              <span className="focus-pill-meta">
                {activeSong.artist} · {activeSong.bpm} BPM
              </span>
            </button>
          ) : (
            <div className="focus-pill focus-pill-empty">No active focus song</div>
          )}
        </div>

        <div className="top-bar-actions">
          <button
            type="button"
            className={`wake-button ${wakeLock.active ? 'is-active' : ''}`}
            aria-pressed={wakeLock.active}
            disabled={!wakeLock.supported}
            title={
              wakeLock.supported
                ? wakeLock.active
                  ? 'Screen Wake Lock active — tap to release'
                  : 'Keep tablet screen awake during practice'
                : 'Screen Wake Lock is not supported in this browser'
            }
            onClick={() => void wakeLock.toggle()}
          >
            {wakeLock.active ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            <span>
              {!wakeLock.supported ? 'Wake Lock N/A' : wakeLock.active ? 'Awake On' : 'Keep Awake'}
            </span>
          </button>

          <button
            type="button"
            className="icon-button"
            aria-label="Settings"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      <nav className="tab-nav" aria-label="Primary">
        {NAV_TABS.map(({ id, label, icon: Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={selected ? 'page' : undefined}
              className={`tab-button ${selected ? 'is-selected' : ''}`}
              onClick={() => {
                if (id === 'songs') setSelectedSongId(null);
                setActiveTab(id);
              }}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {wakeLock.error && (
        <div className="wake-error-banner" role="alert">
          <span>Screen Wake Lock unavailable: {wakeLock.error}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss wake lock warning"
            onClick={wakeLock.clearError}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {writeError && (
        <div className="wake-error-banner" role="alert">
          <span>Storage save failed: {writeError}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss storage error"
            onClick={() => setWriteError(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <main className="workspace">
        {loading ? (
          <div className="state-banner">Loading local drum studio…</div>
        ) : loadError ? (
          <div className="state-banner is-error">Storage error: {loadError}</div>
        ) : activeTab === 'today' ? (
          <div className="today-layout">
            <section className="hero-card">
              <div className="hero-main">
                <span className="eyebrow">Current Focus Song</span>
                {activeSong ? (
                  <>
                    <h1>{activeSong.title}</h1>
                    <p className="hero-subtitle">
                      {activeSong.artist} · <strong>{activeSong.bpm} BPM</strong> ·{' '}
                      {activeSections.length} sections · {activeHotspots.length} hotspots
                    </p>
                  </>
                ) : (
                  <>
                    <h1>Pick an Active Song</h1>
                    <p className="hero-subtitle">Promote a song from Backlog in the Songs tab to start today&apos;s plan.</p>
                  </>
                )}
              </div>
              <div className="hero-metrics">
                <div className="metric-box">
                  <span className="metric-value">30m</span>
                  <span className="metric-label">Weekday Template</span>
                </div>
                <div className="metric-box">
                  <span className="metric-value">{activeHotspots.length}</span>
                  <span className="metric-label">Hotspots Ready</span>
                </div>
                <div className="metric-box">
                  <span className="metric-value">{matchedFeeders.length}</span>
                  <span className="metric-label">Linked Feeders</span>
                </div>
              </div>
            </section>

            <section className="blocks-grid" aria-label="30-minute weekday practice blocks">
              <article className="block-card">
                <div className="block-header">
                  <span className="block-badge">5 min</span>
                  <h2>1. Song-Linked Warm-Up</h2>
                </div>
                <p className="muted-text">
                  Pad or snare drills matched to your active song&apos;s technique tags.
                </p>
                <ul className="compact-list">
                  {matchedFeeders.map((feeder) => (
                    <li key={feeder.id}>
                      <span>{feeder.name}</span>
                      <span className={`surface-badge surface-${feeder.surface}`}>
                        {feeder.surface.toUpperCase()} · {feeder.defaultBpm} BPM
                      </span>
                    </li>
                  ))}
                </ul>
              </article>

              <article className="block-card" data-testid="today-spaced-review">
                <div className="block-header">
                  <span className="block-badge">5 min</span>
                  <h2>2. Spaced Review</h2>
                </div>
                <p className="muted-text">
                  SM-2 cold checks (max 2 due items/day) appear once hotspots reach 70% target BPM.
                </p>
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
                        <div className="sm2-rating-row" role="group" aria-label={`Rate ${item.label}`}>
                          <button
                            type="button"
                            className="sm2-rate-btn is-hard"
                            onClick={() => void handleRateDueReview(item, 'hard')}
                          >
                            Hard
                          </button>
                          <button
                            type="button"
                            className="sm2-rate-btn is-good"
                            onClick={() => void handleRateDueReview(item, 'good')}
                          >
                            Good
                          </button>
                          <button
                            type="button"
                            className="sm2-rate-btn is-easy"
                            onClick={() => void handleRateDueReview(item, 'easy')}
                          >
                            Easy
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </article>

              <article className="block-card">
                <div className="block-header">
                  <span className="block-badge is-accent">15 min</span>
                  <h2>3. Hotspot Tempo Ladder</h2>
                </div>
                <p className="muted-text">
                  Isolate tricky sections from {activeSong?.title ?? 'your active song'} and lock 5 clean reps.
                </p>
                <ul className="compact-list">
                  {activeHotspots.map((sec) => (
                    <li key={sec.id}>
                      <span className="hotspot-name">
                        <Flame size={15} aria-hidden="true" className="hotspot-icon" />
                        {sec.name}
                      </span>
                      <span className="bpm-chip">
                        {sec.workingBpm} / {sec.targetBpm} BPM
                      </span>
                    </li>
                  ))}
                </ul>
              </article>

              <article className="block-card">
                <div className="block-header">
                  <span className="block-badge">5 min</span>
                  <h2>4. Context Play-Along</h2>
                </div>
                <p className="muted-text">
                  Finish on a musical run-through connecting drills back to the full track.
                </p>
                {activeSong && (
                  <div className="handoff-row">
                    {activeSongsterr && (
                      <a
                        className="link-pill"
                        href={activeSongsterr}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Songsterr <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    )}
                    {activeMoises && (
                      <a
                        className="link-pill"
                        href={activeMoises}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Moises <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}
              </article>
            </section>
          </div>
        ) : activeTab === 'songs' ? (
          <SongsView
            songs={snapshot.songs}
            sections={snapshot.sections}
            feeders={snapshot.feeders}
            selectedSongId={selectedSongId}
            isOnline={isOnline}
            onSelectSong={setSelectedSongId}
            onSaveSong={handleSaveSong}
            onPatchSong={handlePatchSong}
            onDeleteSong={handleDeleteSong}
            onChangeSongStatus={handleChangeSongStatus}
            onPutSection={handlePutSection}
            onPatchSection={handlePatchSection}
            onPutSections={handlePutSections}
            onDeleteSection={handleDeleteSection}
          />
        ) : activeTab === 'feeders' ? (
          <FeedersView
            feeders={snapshot.feeders}
            sections={snapshot.sections}
            onSaveFeeder={handleSaveFeeder}
            onPatchFeeder={handlePatchFeeder}
            onDeleteFeeder={handleDeleteFeeder}
          />
        ) : (
          <div className="metronome-layout">
            <div className="metronome-shell">
              <span className="eyebrow">Web Audio Lookahead Engine · Coming in Issue #6</span>
              <h1>Precision Metronome</h1>
              <div className="metronome-bpm-display">
                <span className="bpm-giant">{activeSong?.bpm ?? 120}</span>
                <span className="bpm-unit">BPM</span>
              </div>
              <div className="beat-flasher-preview" aria-hidden="true">
                <span className="beat-dot is-downbeat" />
                <span className="beat-dot" />
                <span className="beat-dot" />
                <span className="beat-dot" />
              </div>
              <div className="metronome-features">
                <div className="feature-tile">
                  <strong>Subdivisions</strong>
                  <span>1/4 · 1/8 · 1/16 · Triplet</span>
                </div>
                <div className="feature-tile">
                  <strong>Tap Tempo</strong>
                  <span>Instant groove lock</span>
                </div>
                <div className="feature-tile">
                  <strong>Auto-Ladder</strong>
                  <span>+X BPM every N bars</span>
                </div>
                <div className="feature-tile">
                  <strong>Gap Click</strong>
                  <span>X bars ON / Y bars MUTE</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        snapshot={snapshot}
        isOnline={isOnline}
      />
    </div>
  );
}

export default App;
