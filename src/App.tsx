/** Root application shell managing navigation, sticky nav-bar metronome, IndexedDB hydration, Wake Lock, and cross-tab views. */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  Drum,
  Gauge,
  ListMusic,
  Moon,
  RefreshCw,
  Settings,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import type { AppTab, BackupPayload, Feeder, PracticeLog, Section, Song, SongStatus } from './domain/types';
import type { BackupImportMode, BackupMergeSummary, StarterRestoreSummary } from './domain/backup';
import {
  clearGistSyncConfig,
  createPrivateSyncGist,
  isGistSyncConfigured,
  loadGistSyncConfig,
  runGistSync,
  saveGistSyncConfig,
  type CreateGistResult,
  type GistSyncConfig,
  type GistSyncResult,
} from './domain/gistSync';
import {
  createInitialColdRecallSm2,
  createInitialHotspotSm2,
  getDueReviewItems,
  rateSm2,
  toLocalDateKey,
  type DueReviewItem,
  type Sm2Rating,
} from './domain/practiceEngine';
import {
  drummerRepository,
  type DrummerRepository,
  type FeederPatch,
  type SectionPatch,
  type SongPatch,
  type StoreSnapshot,
} from './storage/db';
import { useSharedMetronome } from './hooks/useSharedMetronome';
import { useWakeLock } from './hooks/useWakeLock';
import { FeedersView } from './components/FeedersView';
import { MetronomeView } from './components/MetronomeView';
import { NavMetronomeBar } from './components/NavMetronomeBar';
import { SettingsModal } from './components/SettingsModal';
import { SongsView } from './components/SongsView';
import { TodayView } from './components/TodayView';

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
  const [selectedFeederId, setSelectedFeederId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<StoreSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [syncConfig, setSyncConfig] = useState<GistSyncConfig | null>(() => loadGistSyncConfig());
  const [syncing, setSyncing] = useState(false);
  const [syncBanner, setSyncBanner] = useState<{
    kind: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const syncingRef = useRef(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [todayKey, setTodayKey] = useState(() => toLocalDateKey());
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
    const refreshTodayKey = () => {
      const next = toLocalDateKey();
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshTodayKey();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', refreshTodayKey);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', refreshTodayKey);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const activeSong = useMemo(
    () => snapshot.songs.find((song) => song.status === 'active') ?? null,
    [snapshot.songs],
  );

  const metronome = useSharedMetronome(loading ? undefined : (activeSong?.bpm ?? 120));

  const dueReviewItems = useMemo(
    () => getDueReviewItems(snapshot.songs, snapshot.sections, todayKey),
    [snapshot.songs, snapshot.sections, todayKey],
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

  function handleReplaceSongSections(songId: string, sections: Section[]): Promise<boolean> {
    return runMutation(() => repository.replaceSectionsForSong(songId, sections));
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

  function handleSavePracticeLog(log: PracticeLog): Promise<boolean> {
    return runMutation(() => repository.putPracticeLog(log));
  }

  function handleDeletePracticeLog(logId: string): Promise<boolean> {
    return runMutation(() => repository.deletePracticeLog(logId));
  }

  async function handleImportBackup(
    payload: BackupPayload,
    mode: BackupImportMode,
  ): Promise<BackupMergeSummary | null> {
    try {
      setWriteError(null);
      const summary = await repository.importBackup(payload, mode);
      await refreshSnapshot();
      return summary;
    } catch (err) {
      setWriteError(err instanceof Error ? err.message : 'Failed to import backup.');
      return null;
    }
  }

  async function handleReloadSamples(): Promise<StarterRestoreSummary | null> {
    try {
      setWriteError(null);
      const summary = await repository.reloadStarterSamples();
      await refreshSnapshot();
      return summary;
    } catch (err) {
      setWriteError(err instanceof Error ? err.message : 'Failed to reload starter samples.');
      return null;
    }
  }

  function handleSaveSyncConfig(next: GistSyncConfig): GistSyncConfig {
    const saved = saveGistSyncConfig(next);
    setSyncConfig(saved);
    return saved;
  }

  function handleDisconnectSync() {
    clearGistSyncConfig();
    setSyncConfig(null);
    setSyncBanner(null);
  }

  async function handleCreateSyncGist(token: string): Promise<CreateGistResult> {
    if (syncingRef.current) {
      return { ok: false, error: 'A sync operation is already in progress.' };
    }
    syncingRef.current = true;
    setSyncing(true);
    try {
      const latestSnapshot = await repository.getSnapshot();
      const result = await createPrivateSyncGist(token, latestSnapshot, undefined, isOnline);
      if (result.ok) {
        const now = new Date().toISOString();
        const saved = saveGistSyncConfig({
          token,
          gistId: result.gistId,
          lastSyncedAt: now,
          lastSyncSummary: 'Created private Sync Gist and uploaded current data.',
        });
        setSyncConfig(saved);
      }
      return result;
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }

  async function handleSyncNow(): Promise<GistSyncResult> {
    if (!isGistSyncConfigured(syncConfig)) {
      const errResult: GistSyncResult = {
        ok: false,
        error: 'Cloud Sync is not configured yet. Open Settings to connect a GitHub Gist.',
      };
      setSyncBanner({ kind: 'error', text: errResult.error });
      return errResult;
    }
    if (syncingRef.current) {
      return { ok: false, error: 'Sync is already running.' };
    }
    syncingRef.current = true;
    setSyncing(true);
    setSyncBanner(null);
    try {
      const result = await runGistSync({
        config: syncConfig,
        repository,
        isOnline,
      });
      if (result.ok) {
        await refreshSnapshot();
        const updated = saveGistSyncConfig({
          ...syncConfig,
          lastSyncedAt: result.syncedAt,
          lastSyncSummary: result.message,
        });
        setSyncConfig(updated);
        setSyncBanner({
          kind: result.warning ? 'warning' : 'success',
          text: result.warning ? `${result.message} ${result.warning}` : result.message,
        });
      } else {
        if (result.localUpdated) {
          await refreshSnapshot();
        }
        setSyncBanner({ kind: 'error', text: result.error });
      }
      return result;
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }

  function handleOpenSongStudio(songId: string) {
    setSelectedSongId(songId);
    setActiveTab('songs');
  }

  function handleOpenFeeder(feederId: string) {
    setSelectedFeederId(feederId);
    setActiveTab('feeders');
  }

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
          {isGistSyncConfigured(syncConfig) && (
            <button
              type="button"
              className={`sync-button ${syncing ? 'is-syncing' : ''}`}
              disabled={syncing}
              aria-busy={syncing}
              title={
                syncConfig.lastSyncedAt
                  ? `Sync with GitHub Gist (last synced ${new Date(syncConfig.lastSyncedAt).toLocaleString()})`
                  : 'Sync with GitHub Gist'
              }
              onClick={() => void handleSyncNow()}
            >
              <RefreshCw
                size={18}
                className={syncing ? 'is-spinning' : undefined}
                aria-hidden="true"
              />
              <span>{syncing ? 'Syncing…' : 'Sync'}</span>
            </button>
          )}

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
        <div className="tab-nav-tabs">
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
        </div>
        <NavMetronomeBar metronome={metronome} />
      </nav>

      {!settingsOpen && syncBanner && (
        <div
          className={`sync-feedback-banner is-${syncBanner.kind}`}
          data-testid="sync-feedback-banner"
          role={syncBanner.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{syncBanner.text}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss sync status"
            onClick={() => setSyncBanner(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {metronome.audioError && (
        <div className="wake-error-banner" role="alert">
          <span>Metronome audio error: {metronome.audioError}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss metronome error"
            onClick={metronome.clearAudioError}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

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
          <TodayView
            songs={snapshot.songs}
            sections={snapshot.sections}
            feeders={snapshot.feeders}
            practiceLogs={snapshot.practiceLogs}
            dueReviewItems={dueReviewItems}
            todayKey={todayKey}
            onOpenSong={handleOpenSongStudio}
            onOpenSongsTab={() => {
              setSelectedSongId(null);
              setActiveTab('songs');
            }}
            onOpenFeeder={handleOpenFeeder}
            onPatchSection={handlePatchSection}
            onRateDueReview={handleRateDueReview}
            onSavePracticeLog={handleSavePracticeLog}
            onDeletePracticeLog={handleDeletePracticeLog}
            onSyncMetronomeBpm={metronome.syncContextBpm}
          />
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
            onReplaceSongSections={handleReplaceSongSections}
            onDeleteSection={handleDeleteSection}
            onSyncMetronomeBpm={metronome.syncContextBpm}
          />
        ) : activeTab === 'feeders' ? (
          <FeedersView
            feeders={snapshot.feeders}
            sections={snapshot.sections}
            initialFeederId={selectedFeederId}
            onSaveFeeder={handleSaveFeeder}
            onPatchFeeder={handlePatchFeeder}
            onDeleteFeeder={handleDeleteFeeder}
            onSyncMetronomeBpm={metronome.syncContextBpm}
          />
        ) : (
          <MetronomeView metronome={metronome} />
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        snapshot={snapshot}
        isOnline={isOnline}
        syncConfig={syncConfig}
        syncing={syncing}
        onSaveSyncConfig={handleSaveSyncConfig}
        onDisconnectSync={handleDisconnectSync}
        onCreateSyncGist={handleCreateSyncGist}
        onSyncNow={handleSyncNow}
        onImportBackup={handleImportBackup}
        onReloadSamples={handleReloadSamples}
      />
    </div>
  );
}

export default App;
