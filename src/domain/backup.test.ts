import { describe, expect, it } from 'vitest';
import {
  BACKUP_SCHEMA_VERSION,
  computeMissingStarterSamples,
  createBackupPayload,
  enforceSingleActiveSong,
  mergeBackupSmart,
  parseAndValidateBackup,
  prepareFullReplace,
  type BackupStoreData,
} from './backup';
import { createStarterSeed } from '../storage/seedData';
import type { BackupPayload, PracticeLog, Section, Song } from './types';

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-a',
    title: 'Song A',
    artist: 'Band A',
    bpm: 120,
    status: 'backlog',
    externalLinks: {},
    l3PlayAlong: false,
    l4Drumless: false,
    l5ColdRecall: false,
    updatedAt: '2026-06-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeSection(overrides: Partial<Section> = {}): Section {
  return {
    id: 'sec-a-1',
    songId: 'song-a',
    name: 'Chorus',
    order: 0,
    targetBpm: 120,
    workingBpm: 90,
    bestCleanBpm: 90,
    streak: 2,
    stepBpm: 5,
    isHotspot: true,
    tags: ['Ghost Notes'],
    screenshots: [],
    updatedAt: '2026-06-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeLog(overrides: Partial<PracticeLog> = {}): PracticeLog {
  return {
    id: 'log-1',
    date: '2026-06-01',
    mode: 'weekday',
    kitMinutes: 25,
    padMinutes: 5,
    completedBlocks: ['warmup', 'hotspot'],
    updatedAt: '2026-06-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('Pure Domain: Backup Validation, Smart Merge & Starter Restore', () => {
  // @rule F6-R1 (guard)
  it('validates a well-formed BackupPayload including base64 raster screenshots', () => {
    const data: BackupStoreData = {
      songs: [makeSong({ status: 'active' })],
      sections: [
        makeSection({
          screenshots: [
            {
              id: 'shot-1',
              name: 'chorus.png',
              mimeType: 'image/png',
              dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
              createdAt: '2026-06-01T10:00:00.000Z',
            },
          ],
        }),
      ],
      feeders: [],
      practiceLogs: [makeLog()],
    };

    const payload = createBackupPayload(data, '2026-06-02T12:00:00.000Z');
    const parsed = parseAndValidateBackup(JSON.stringify(payload));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
      expect(parsed.payload.sections[0].screenshots[0].dataUrl).toBe('data:image/png;base64,iVBORw0KGgo=');
    }
  });

  // @rule F4-R4 (guard)
  it('validates and clamps section repeatCount (1..64) while staying backwards-compatible when omitted', () => {
    const rawPayload = {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-06-02T12:00:00.000Z',
      songs: [makeSong({ status: 'active' })],
      sections: [
        makeSection({ id: 'sec-legacy' }),
        { ...makeSection({ id: 'sec-valid', order: 1 }), repeatCount: 8 },
        { ...makeSection({ id: 'sec-low', order: 2 }), repeatCount: 0 },
        { ...makeSection({ id: 'sec-neg', order: 3 }), repeatCount: -4 },
        { ...makeSection({ id: 'sec-high', order: 4 }), repeatCount: 250 },
        { ...makeSection({ id: 'sec-float', order: 5 }), repeatCount: 3.6 },
        { ...makeSection({ id: 'sec-bad', order: 6 }), repeatCount: 'eight' },
      ],
      feeders: [],
      practiceLogs: [],
    };

    const parsed = parseAndValidateBackup(JSON.stringify(rawPayload));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const byId = Object.fromEntries(parsed.payload.sections.map((s) => [s.id, s]));
      expect(byId['sec-legacy'].repeatCount).toBeUndefined();
      expect(byId['sec-valid'].repeatCount).toBe(8);
      expect(byId['sec-low'].repeatCount).toBe(1);
      expect(byId['sec-neg'].repeatCount).toBe(1);
      expect(byId['sec-high'].repeatCount).toBe(64);
      expect(byId['sec-float'].repeatCount).toBe(4);
      expect(byId['sec-bad'].repeatCount).toBeUndefined();
    }
  });

  // @rule F6-R1 (guard)
  it('rejects malformed JSON, unsupported schemaVersion, missing arrays, and unsafe SVG data URLs', () => {
    expect(parseAndValidateBackup('{not json').ok).toBe(false);
    expect(parseAndValidateBackup('[]').ok).toBe(false);

    const wrongVer = parseAndValidateBackup(
      JSON.stringify({ schemaVersion: 99, exportedAt: '2026-06-01T00:00:00Z', songs: [], sections: [], feeders: [], practiceLogs: [] }),
    );
    expect(wrongVer.ok).toBe(false);

    const missingArrays = parseAndValidateBackup(
      JSON.stringify({ schemaVersion: 1, exportedAt: '2026-06-01T00:00:00Z', songs: [] }),
    );
    expect(missingArrays.ok).toBe(false);

    const svgPayload: BackupPayload = createBackupPayload({
      songs: [makeSong()],
      sections: [
        makeSection({
          screenshots: [
            {
              id: 'shot-svg',
              name: 'bad.svg',
              mimeType: 'image/svg+xml',
              dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
              createdAt: '2026-06-01T10:00:00.000Z',
            },
          ],
        }),
      ],
      feeders: [],
      practiceLogs: [],
    });
    const svgCheck = parseAndValidateBackup(JSON.stringify(svgPayload));
    expect(svgCheck.ok).toBe(false);
  });

  // @rule F6-R1 (guard)
  it('Smart Merge picks newer updatedAt, keeps older local untouched, adds new items, and enforces single-Active invariant', () => {
    const local: BackupStoreData = {
      songs: [
        makeSong({ id: 'song-local-active', title: 'Local Active', status: 'active', updatedAt: '2026-06-01T10:00:00.000Z' }),
        makeSong({ id: 'song-shared', title: 'Old Local Title', status: 'backlog', updatedAt: '2026-06-01T08:00:00.000Z' }),
        makeSong({ id: 'song-local-newer', title: 'Newer Local Title', status: 'review', updatedAt: '2026-06-05T10:00:00.000Z' }),
      ],
      sections: [
        makeSection({ id: 'sec-local-active', songId: 'song-local-active', bestCleanBpm: 95 }),
        makeSection({ id: 'sec-shared', songId: 'song-shared', workingBpm: 80, updatedAt: '2026-06-01T08:00:00.000Z' }),
      ],
      feeders: [],
      practiceLogs: [makeLog({ id: 'log-local' })],
    };

    const incoming: BackupPayload = createBackupPayload({
      songs: [
        makeSong({ id: 'song-shared', title: 'Updated Remote Title', status: 'backlog', updatedAt: '2026-06-02T08:00:00.000Z' }),
        makeSong({ id: 'song-local-newer', title: 'Stale Remote Title', status: 'backlog', updatedAt: '2026-06-01T10:00:00.000Z' }),
        makeSong({ id: 'song-remote-active', title: 'Remote Active', status: 'active', updatedAt: '2026-06-03T12:00:00.000Z' }),
      ],
      sections: [
        makeSection({ id: 'sec-shared', songId: 'song-shared', workingBpm: 110, updatedAt: '2026-06-02T08:00:00.000Z' }),
        makeSection({ id: 'sec-orphan', songId: 'song-does-not-exist', name: 'Orphan' }),
      ],
      feeders: [],
      practiceLogs: [makeLog({ id: 'log-remote', date: '2026-06-03' })],
    });

    const { merged, summary } = mergeBackupSmart(local, incoming, '2026-06-06T00:00:00.000Z');

    expect(summary.songsAdded).toBe(1);
    expect(summary.songsUpdated).toBe(1);
    expect(summary.logsAdded).toBe(1);

    // Newer remote wins on song-shared; newer local preserved on song-local-newer
    expect(merged.songs.find((s) => s.id === 'song-shared')?.title).toBe('Updated Remote Title');
    expect(merged.songs.find((s) => s.id === 'song-local-newer')?.title).toBe('Newer Local Title');
    expect(merged.sections.find((s) => s.id === 'sec-shared')?.workingBpm).toBe(110);
    // Orphan section stripped
    expect(merged.sections.some((s) => s.id === 'sec-orphan')).toBe(false);

    // Single-Active invariant: remote active is newer (Jun 3 vs Jun 1), practiced local active demotes to review
    const actives = merged.songs.filter((s) => s.status === 'active');
    expect(actives.map((s) => s.id)).toEqual(['song-remote-active']);
    expect(merged.songs.find((s) => s.id === 'song-local-active')?.status).toBe('review');
  });

  // @rule F6-R1 (guard)
  it('prepareFullReplace and enforceSingleActiveSong guarantee at most one active song', () => {
    const songs = [
      makeSong({ id: 's1', status: 'active', updatedAt: '2026-06-01T00:00:00.000Z' }),
      makeSong({ id: 's2', status: 'active', updatedAt: '2026-06-02T00:00:00.000Z' }),
    ];
    const normalized = enforceSingleActiveSong(songs, [], '2026-06-03T00:00:00.000Z');
    expect(normalized.filter((s) => s.status === 'active').map((s) => s.id)).toEqual(['s2']);
    expect(normalized.find((s) => s.id === 's1')?.status).toBe('backlog');

    const { data } = prepareFullReplace(
      createBackupPayload({ songs, sections: [], feeders: [], practiceLogs: [] }),
    );
    expect(data.songs.filter((s) => s.status === 'active').map((s) => s.id)).toEqual(['s2']);
  });

  // @rule F6-R2 (guard)
  it('computeMissingStarterSamples restores only missing starters and keeps existing active song untouched', () => {
    const seed = createStarterSeed();
    const customActive = makeSong({ id: 'song-custom', title: 'Custom Focus', status: 'active' });

    // Local has custom active song + one of the starter songs; Holiday & some feeders are missing
    const missing = computeMissingStarterSamples(
      {
        songs: [customActive, seed.songs[1]],
        sections: seed.sections.filter((s) => s.songId === seed.songs[1].id),
        feeders: [seed.feeders[0]],
      },
      seed,
    );

    expect(missing.songs.map((s) => s.id)).toEqual(['song-holiday']);
    // Must demote restored starter Holiday to backlog since user already has an active focus song
    expect(missing.songs[0].status).toBe('backlog');
    expect(missing.sections.every((s) => s.songId === 'song-holiday')).toBe(true);
    expect(missing.feeders.length).toBe(seed.feeders.length - 1);
  });
});
