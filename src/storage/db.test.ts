import { afterEach, describe, expect, it } from 'vitest';
import { createBackupPayload } from '../domain/backup';
import { createRepository, type DrummerRepository } from './db';

describe('IndexedDB Persistence & Starter Seed', () => {
  const openRepos: DrummerRepository[] = [];

  function makeRepo(suffix: string): DrummerRepository {
    const repo = createRepository(`drummer-tracker-test-${suffix}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      const repo = openRepos.pop();
      await repo?.close();
    }
  });

  it('seeds 2 starter songs (1 active, 1 backlog), sections, and 32 Pad/Kit feeders on first launch', async () => {
    const repo = makeRepo('first-launch');
    await repo.init();

    const snapshot = await repo.getSnapshot();

    expect(snapshot.songs).toHaveLength(2);
    const holiday = snapshot.songs.find((s) => s.title === 'Holiday' && s.artist === 'Green Day');
    const lockedOut = snapshot.songs.find(
      (s) => s.title === 'Locked Out of Heaven' && s.artist === 'Bruno Mars',
    );

    expect(holiday).toBeDefined();
    expect(holiday?.status).toBe('active');
    expect(holiday?.bpm).toBe(148);
    expect(holiday?.youtubeUrl).toBeUndefined();
    expect(holiday?.externalLinks.songsterr).toBeTruthy();

    expect(lockedOut).toBeDefined();
    expect(lockedOut?.status).toBe('backlog');
    expect(lockedOut?.bpm).toBe(144);

    const holidaySections = snapshot.sections.filter((sec) => sec.songId === holiday?.id);
    const lockedOutSections = snapshot.sections.filter((sec) => sec.songId === lockedOut?.id);
    expect(holidaySections.length).toBeGreaterThanOrEqual(4);
    expect(holidaySections.some((sec) => sec.isHotspot)).toBe(true);
    expect(lockedOutSections.length).toBeGreaterThanOrEqual(4);
    expect(lockedOutSections.some((sec) => sec.isHotspot)).toBe(true);
    expect(lockedOutSections.every((sec) => sec.bestCleanBpm === 0)).toBe(true);

    expect(snapshot.feeders).toHaveLength(32);
    expect(snapshot.feeders.filter((f) => f.surface === 'pad').length).toBe(12);
    expect(snapshot.feeders.filter((f) => f.surface === 'kit').length).toBe(20);
  });

  it('does not duplicate seeded records when initialized more than once', async () => {
    const dbName = `drummer-tracker-test-idempotent-${Math.random().toString(36).slice(2)}`;
    const first = createRepository(dbName);
    openRepos.push(first);
    await first.init();
    const initial = await first.getSnapshot();
    await first.close();

    const second = createRepository(dbName);
    openRepos.push(second);
    await second.init();
    const reloaded = await second.getSnapshot();

    expect(reloaded.songs).toHaveLength(initial.songs.length);
    expect(reloaded.sections).toHaveLength(initial.sections.length);
    expect(reloaded.feeders).toHaveLength(initial.feeders.length);
  });

  it('preserves user deletions across reloads without re-seeding starter items', async () => {
    const dbName = `drummer-tracker-test-delete-${Math.random().toString(36).slice(2)}`;
    const first = createRepository(dbName);
    openRepos.push(first);
    await first.init();

    const before = await first.getSnapshot();
    const backlogSong = before.songs.find((s) => s.status === 'backlog')!;
    const firstFeeder = before.feeders[0];

    await first.deleteSong(backlogSong.id);
    await first.deleteFeeder(firstFeeder.id);
    await first.close();

    const second = createRepository(dbName);
    openRepos.push(second);
    await second.init();

    const after = await second.getSnapshot();
    expect(after.songs).toHaveLength(1);
    expect(after.songs.some((s) => s.id === backlogSong.id)).toBe(false);
    expect(after.sections.some((sec) => sec.songId === backlogSong.id)).toBe(false);
    expect(after.feeders).toHaveLength(31);
    expect(after.feeders.some((f) => f.id === firstFeeder.id)).toBe(false);
  });

  // @rule F5-R3 (guard)
  it('syncs expanded feeder catalog once on existing v1 installs without overwriting user edits or resurrecting later deletions', async () => {
    const dbName = `drummer-tracker-test-catalog-sync-${Math.random().toString(36).slice(2)}`;
    // Simulate a legacy v1 install: starterSeeded = true, no feederCatalogVersion, only 1 customized feeder + 1 custom song
    const { openDB } = await import('idb');
    const legacyDb = await openDB(dbName, 1, {
      upgrade(db) {
        db.createObjectStore('songs', { keyPath: 'id' });
        const sec = db.createObjectStore('sections', { keyPath: 'id' });
        sec.createIndex('by-songId', 'songId');
        db.createObjectStore('feeders', { keyPath: 'id' });
        const logs = db.createObjectStore('practiceLogs', { keyPath: 'id' });
        logs.createIndex('by-date', 'date');
        db.createObjectStore('meta', { keyPath: 'key' });
      },
    });
    await legacyDb.put('meta', { key: 'starterSeeded', value: true });
    await legacyDb.put('feeders', {
      id: 'feeder-moeller-stamina',
      name: 'My Edited Moeller Drill',
      surface: 'pad',
      tags: ['16th Stamina'],
      defaultBpm: 140,
      notes: 'Custom edited note',
      updatedAt: '2026-06-01T00:00:00.000Z',
    });
    legacyDb.close();

    // First init runs one-time additive catalog sync
    const first = createRepository(dbName);
    openRepos.push(first);
    await first.init();
    const synced = await first.getSnapshot();
    expect(synced.feeders).toHaveLength(32);
    expect(synced.songs).toHaveLength(0); // Did not re-add deleted starter songs
    const edited = synced.feeders.find((f) => f.id === 'feeder-moeller-stamina');
    expect(edited?.name).toBe('My Edited Moeller Drill');
    expect(edited?.defaultBpm).toBe(140);

    // Deleting a newly synced feeder stays deleted on next init
    await first.deleteFeeder('feeder-pad-paradiddle-flow');
    await first.close();

    const second = createRepository(dbName);
    openRepos.push(second);
    await second.init();
    const afterDelete = await second.getSnapshot();
    expect(afterDelete.feeders).toHaveLength(31);
    expect(afterDelete.feeders.some((f) => f.id === 'feeder-pad-paradiddle-flow')).toBe(false);
  });

  it('enforces single-Active song invariant transactionally via setSongStatus (demoting practiced to review and unstarted to backlog)', async () => {
    const dbName = `drummer-tracker-test-active-${Math.random().toString(36).slice(2)}`;
    const first = createRepository(dbName);
    openRepos.push(first);
    await first.init();

    // Seeded: Holiday (active, practiced bestCleanBpm > 0), Locked Out of Heaven (backlog, unstarted bestCleanBpm === 0)
    await first.setSongStatus('song-locked-out-of-heaven', 'active');

    let snap = await first.getSnapshot();
    expect(snap.songs.filter((s) => s.status === 'active')).toHaveLength(1);
    expect(snap.songs.find((s) => s.id === 'song-locked-out-of-heaven')?.status).toBe('active');
    expect(snap.songs.find((s) => s.id === 'song-holiday')?.status).toBe('review');

    // Now switch back to Holiday: Locked Out of Heaven has bestCleanBpm === 0 -> demotes to backlog
    await first.setSongStatus('song-holiday', 'active');
    await first.close();

    const second = createRepository(dbName);
    openRepos.push(second);
    await second.init();
    snap = await second.getSnapshot();

    expect(snap.songs.filter((s) => s.status === 'active')).toHaveLength(1);
    expect(snap.songs.find((s) => s.id === 'song-holiday')?.status).toBe('active');
    expect(snap.songs.find((s) => s.id === 'song-locked-out-of-heaven')?.status).toBe('backlog');
  });

  it('supports batch putSections for chapter import/reordering and cascades deleteSong', async () => {
    const repo = makeRepo('batch-sections');
    await repo.init();

    const customSong = {
      id: 'song-custom',
      title: 'Everlong',
      artist: 'Foo Fighters',
      bpm: 158,
      status: 'active' as const,
      externalLinks: {},
      l3PlayAlong: false,
      l4Drumless: false,
      l5ColdRecall: false,
      updatedAt: '2026-03-01T00:00:00.000Z',
    };
    // Creating an active song via putSong should also demote Holiday to review
    await repo.putSong(customSong);

    const sections = [
      {
        id: 'sec-e2',
        songId: 'song-custom',
        name: 'Chorus',
        order: 2,
        startSec: 30,
        endSec: 60,
        targetBpm: 158,
        workingBpm: 120,
        bestCleanBpm: 0,
        streak: 0,
        stepBpm: 5 as const,
        isHotspot: true,
        tags: ['16th Stamina'],
        screenshots: [],
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 'sec-e1',
        songId: 'song-custom',
        name: 'Intro',
        order: 1,
        startSec: 0,
        endSec: 30,
        targetBpm: 158,
        workingBpm: 120,
        bestCleanBpm: 0,
        streak: 0,
        stepBpm: 5 as const,
        isHotspot: false,
        tags: [],
        screenshots: [],
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
    ];
    await repo.putSections(sections);

    const snap = await repo.getSnapshot();
    expect(snap.songs.filter((s) => s.status === 'active').map((s) => s.id)).toEqual(['song-custom']);
    expect(snap.songs.find((s) => s.id === 'song-holiday')?.status).toBe('review');

    const customSections = await repo.getSectionsBySong('song-custom');
    expect(customSections.map((s) => s.name)).toEqual(['Intro', 'Chorus']);

    await repo.deleteSong('song-custom');
    expect(await repo.getSectionsBySong('song-custom')).toHaveLength(0);
  });

  it('merges concurrent patchSection writes transactionally without lost updates', async () => {
    const repo = makeRepo('patch-section-concurrent');
    await repo.init();

    await Promise.all([
      repo.patchSection('sec-holiday-intro', { note: 'Updated note' }),
      repo.patchSection('sec-holiday-intro', (cur) => ({
        ...cur,
        tags: [...cur.tags, 'Ghost Notes'],
      })),
      repo.patchSection('sec-holiday-intro', (cur) => ({
        ...cur,
        isHotspot: !cur.isHotspot,
      })),
    ]);

    const sections = await repo.getSectionsBySong('song-holiday');
    const intro = sections.find((s) => s.id === 'sec-holiday-intro')!;
    expect(intro.note).toBe('Updated note');
    expect(intro.tags).toContain('Ghost Notes');
    expect(intro.isHotspot).toBe(false);
  });

  it('merges concurrent patchFeeder writes transactionally without lost updates', async () => {
    const repo = makeRepo('patch-feeder-concurrent');
    await repo.init();

    await Promise.all([
      repo.patchFeeder('feeder-moeller-stamina', { name: 'Moeller Stamina Pro' }),
      repo.patchFeeder('feeder-moeller-stamina', (cur) => ({
        ...cur,
        defaultBpm: 136,
      })),
    ]);

    const feeders = await repo.getAllFeeders();
    const updated = feeders.find((f) => f.id === 'feeder-moeller-stamina')!;
    expect(updated.name).toBe('Moeller Stamina Pro');
    expect(updated.defaultBpm).toBe(136);
  });

  it('merges concurrent patchSong writes transactionally for Mastery Gates, SM-2, and single-Active enforcement', async () => {
    const repo = makeRepo('patch-song-concurrent');
    await repo.init();

    await Promise.all([
      repo.patchSong('song-holiday', (cur) => ({ ...cur, l3PlayAlong: true })),
      repo.patchSong('song-holiday', (cur) => ({
        ...cur,
        l4Drumless: true,
        l5ColdRecall: true,
        status: 'mastered',
        sm2: {
          easeFactor: 2.5,
          intervalDays: 14,
          repetitions: 0,
          dueDate: '2026-06-01',
        },
      })),
    ]);

    let snap = await repo.getSnapshot();
    const holiday = snap.songs.find((s) => s.id === 'song-holiday')!;
    expect(holiday.l3PlayAlong).toBe(true);
    expect(holiday.l4Drumless).toBe(true);
    expect(holiday.l5ColdRecall).toBe(true);
    expect(holiday.status).toBe('mastered');
    expect(holiday.sm2?.dueDate).toBe('2026-06-01');

    // Promoting Locked Out of Heaven to active via patchSong keeps single-Active invariant
    await repo.patchSong('song-holiday', { status: 'active' });
    await repo.patchSong('song-locked-out-of-heaven', { status: 'active' });

    snap = await repo.getSnapshot();
    expect(snap.songs.filter((s) => s.status === 'active').map((s) => s.id)).toEqual([
      'song-locked-out-of-heaven',
    ]);
    expect(snap.songs.find((s) => s.id === 'song-holiday')?.status).toBe('review');
  });

  // @rule F6-R1 (guard), F6-R2 (guard)
  it('imports JSON backups atomically via Smart Merge & Full Replace (preserving screenshots and single-Active) and reloads starter samples', async () => {
    const repo = makeRepo('backup-roundtrip');
    await repo.init();

    const baseSnap = await repo.getSnapshot();
    const shotUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const incoming = createBackupPayload({
      songs: [
        {
          ...baseSnap.songs[0],
          title: 'Holiday Newer',
          updatedAt: '2029-03-01T00:00:00.000Z',
        },
        {
          id: 'song-sync-active',
          title: 'Synced Active',
          artist: 'Sync Band',
          bpm: 132,
          status: 'active',
          externalLinks: {},
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: '2029-04-01T00:00:00.000Z',
        },
      ],
      sections: [
        {
          ...baseSnap.sections[0],
          screenshots: [
            {
              id: 'shot-roundtrip',
              name: 'chart.png',
              mimeType: 'image/png',
              dataUrl: shotUrl,
              createdAt: '2029-03-01T00:00:00.000Z',
            },
          ],
          updatedAt: '2029-03-01T00:00:00.000Z',
        },
      ],
      feeders: baseSnap.feeders,
      practiceLogs: [],
    });

    const mergeSummary = await repo.importBackup(incoming, 'merge');
    expect(mergeSummary.songsAdded).toBe(1);
    expect(mergeSummary.songsUpdated).toBe(1);

    let snap = await repo.getSnapshot();
    expect(snap.songs.filter((s) => s.status === 'active').map((s) => s.id)).toEqual(['song-sync-active']);
    expect(snap.sections.find((s) => s.id === baseSnap.sections[0].id)?.screenshots[0].dataUrl).toBe(shotUrl);

    // Full replace to a single custom song
    const replaceSummary = await repo.importBackup(
      createBackupPayload({
        songs: [
          {
            id: 'song-custom-only',
            title: 'Custom Only',
            artist: 'Me',
            bpm: 100,
            status: 'active',
            externalLinks: {},
            l3PlayAlong: false,
            l4Drumless: false,
            l5ColdRecall: false,
            updatedAt: '2029-05-01T00:00:00.000Z',
          },
        ],
        sections: [],
        feeders: [],
        practiceLogs: [],
      }),
      'replace',
    );
    expect(replaceSummary.songsAdded).toBe(1);
    expect((await repo.getAllSongs()).map((s) => s.id)).toEqual(['song-custom-only']);

    // Reload Starter Samples restores missing starters without deleting custom song or stealing Active
    const restored = await repo.reloadStarterSamples();
    expect(restored.songsAdded).toBe(2);
    expect(restored.feedersAdded).toBe(32);

    snap = await repo.getSnapshot();
    expect(snap.songs.filter((s) => s.status === 'active').map((s) => s.id)).toEqual(['song-custom-only']);
    expect(snap.songs.find((s) => s.id === 'song-holiday')?.status).toBe('backlog');
  });

  // @rule F6-R4 (guard)
  it('records deletion tombstones (including cascade sections), applies incoming tombstones on merge, and clears tombstones on Reload Starter Samples', async () => {
    const repo = makeRepo('tombstones');
    await repo.init();

    const initial = await repo.getSnapshot();
    const holidaySections = initial.sections.filter((s) => s.songId === 'song-holiday');
    const firstFeeder = initial.feeders[0];
    await repo.putPracticeLog({
      id: 'log-tombstone-test',
      date: '2026-06-01',
      mode: 'weekday',
      kitMinutes: 20,
      padMinutes: 10,
      completedBlocks: ['warmup'],
      updatedAt: '2026-06-01T10:00:00.000Z',
    });

    // Delete song (cascade sections), feeder, and practice log -> tombstones recorded in meta
    await repo.deleteSong('song-holiday');
    await repo.deleteFeeder(firstFeeder.id);
    await repo.deletePracticeLog('log-tombstone-test');

    let snap = await repo.getSnapshot();
    expect(snap.tombstones?.songs?.['song-holiday']).toBeTruthy();
    for (const sec of holidaySections) {
      expect(snap.tombstones?.sections?.[sec.id]).toBeTruthy();
    }
    expect(snap.tombstones?.feeders?.[firstFeeder.id]).toBeTruthy();
    expect(snap.tombstones?.practiceLogs?.['log-tombstone-test']).toBeTruthy();

    // Merging an older remote backup containing the deleted song does NOT resurrect it
    const staleRemote = createBackupPayload({
      songs: initial.songs,
      sections: initial.sections,
      feeders: initial.feeders,
      practiceLogs: [],
    });
    await repo.importBackup(staleRemote, 'merge');
    snap = await repo.getSnapshot();
    expect(snap.songs.some((s) => s.id === 'song-holiday')).toBe(false);
    expect(snap.feeders.some((f) => f.id === firstFeeder.id)).toBe(false);

    // Reload Starter Samples restores Holiday & firstFeeder, clears their tombstones, and stamps fresh updatedAt
    const restored = await repo.reloadStarterSamples();
    expect(restored.songsAdded).toBe(1);
    expect(restored.feedersAdded).toBe(1);

    snap = await repo.getSnapshot();
    expect(snap.songs.some((s) => s.id === 'song-holiday')).toBe(true);
    expect(snap.tombstones?.songs?.['song-holiday']).toBeUndefined();
    expect(snap.tombstones?.feeders?.[firstFeeder.id]).toBeUndefined();

    // Merging a recent-but-older remote tombstone (e.g. from another device before restore) keeps restored Holiday!
    const recentBeforeRestore = new Date(Date.now() - 60_000).toISOString();
    const oldRemoteTombstonePayload = createBackupPayload({
      songs: [],
      sections: [],
      feeders: [],
      practiceLogs: [],
      tombstones: {
        songs: { 'song-holiday': recentBeforeRestore },
      },
    });
    expect(oldRemoteTombstonePayload.tombstones?.songs?.['song-holiday']).toBe(recentBeforeRestore);
    await repo.importBackup(oldRemoteTombstonePayload, 'merge');
    snap = await repo.getSnapshot();
    expect(snap.songs.some((s) => s.id === 'song-holiday')).toBe(true);
    expect(snap.tombstones?.songs?.['song-holiday']).toBeUndefined();

    // Incoming newer tombstone deletes an existing local song from IndexedDB
    const deleteLockedOutPayload = createBackupPayload({
      songs: [],
      sections: [],
      feeders: [],
      practiceLogs: [],
      tombstones: {
        songs: { 'song-locked-out-of-heaven': '2099-01-01T00:00:00.000Z' },
      },
    });
    const mergeSummary = await repo.importBackup(deleteLockedOutPayload, 'merge');
    expect(mergeSummary.songsDeleted).toBe(1);
    snap = await repo.getSnapshot();
    expect(snap.songs.some((s) => s.id === 'song-locked-out-of-heaven')).toBe(false);
    expect(snap.sections.some((s) => s.songId === 'song-locked-out-of-heaven')).toBe(false);
  });
});
