import { describe, expect, it } from 'vitest';
import type { Feeder, Section, Song } from './types';
import {
  BUILT_IN_TECHNIQUE_TAGS,
  GENRE_PRESETS,
  collectTechniqueTags,
  createSectionsFromPreset,
  formatSeconds,
  normalizeYouTubeUrl,
  parseYouTubeChapters,
  parseYouTubeVideoId,
  resolveStatusTransition,
  sanitizeHttpUrl,
} from './songStudio';

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: 'Holiday',
    artist: 'Green Day',
    bpm: 148,
    status: 'backlog',
    externalLinks: {},
    l3PlayAlong: false,
    l4Drumless: false,
    l5ColdRecall: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSection(overrides: Partial<Section> = {}): Section {
  return {
    id: 'sec-1',
    songId: 'song-1',
    name: 'Intro',
    order: 1,
    targetBpm: 148,
    workingBpm: 110,
    bestCleanBpm: 0,
    streak: 0,
    stepBpm: 5,
    isHotspot: false,
    tags: [],
    screenshots: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('parseYouTubeVideoId', () => {
  it('extracts 11-character IDs from watch, youtu.be, embed, and shorts URLs', () => {
    expect(parseYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('https://youtube.com/watch?v=A1b2C3d4E5f&t=42s')).toBe('A1b2C3d4E5f');
    expect(parseYouTubeVideoId('https://m.youtube.com/watch?list=PL123&v=abc_123-XYZ')).toBe('abc_123-XYZ');
    expect(parseYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abcdef')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeVideoId('https://www.youtube.com/shorts/9bZkp7q19f0')).toBe('9bZkp7q19f0');
    expect(parseYouTubeVideoId('  youtube.com/watch?v=dQw4w9WgXcQ  ')).toBe('dQw4w9WgXcQ');
  });

  it('returns null for empty, non-YouTube, or malformed video IDs', () => {
    expect(parseYouTubeVideoId('')).toBeNull();
    expect(parseYouTubeVideoId(undefined)).toBeNull();
    expect(parseYouTubeVideoId('https://vimeo.com/123456789')).toBeNull();
    expect(parseYouTubeVideoId('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseYouTubeVideoId('https://www.youtube.com/watch?v=waytoolongvideoid123')).toBeNull();
    expect(parseYouTubeVideoId('javascript:alert(1)')).toBeNull();
    expect(parseYouTubeVideoId('not a url at all')).toBeNull();
  });
});

describe('sanitizeHttpUrl', () => {
  // @rule F4-R2 (guard)
  it('accepts valid http and https URLs and rejects unsafe schemes', () => {
    expect(sanitizeHttpUrl('https://www.songsterr.com/a/wsa/test')).toBe('https://www.songsterr.com/a/wsa/test');
    expect(sanitizeHttpUrl('  http://studio.moises.ai/track  ')).toBe('http://studio.moises.ai/track');
    expect(sanitizeHttpUrl('javascript:alert("xss")')).toBeUndefined();
    expect(sanitizeHttpUrl('JAVASCRIPT:void(0)')).toBeUndefined();
    expect(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(sanitizeHttpUrl('ftp://example.com/file')).toBeUndefined();
    expect(sanitizeHttpUrl('not-a-url')).toBeUndefined();
    expect(sanitizeHttpUrl('   ')).toBeUndefined();
    expect(sanitizeHttpUrl(undefined)).toBeUndefined();
  });

  it('normalizes schemeless YouTube URLs consistently while rejecting unsafe schemes', () => {
    expect(normalizeYouTubeUrl('youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'https://youtube.com/watch?v=dQw4w9WgXcQ',
    );
    expect(normalizeYouTubeUrl('youtu.be/9bZkp7q19f0')).toBe('https://youtu.be/9bZkp7q19f0');
    expect(normalizeYouTubeUrl('javascript:alert(1)')).toBeUndefined();
  });
});

describe('parseYouTubeChapters', () => {
  it('parses MM:SS, H:MM:SS, dashes, and explicit ranges while skipping non-matching lines', () => {
    const input = [
      'Tracklist / Drum breakdown:',
      '',
      '0:00 Intro',
      '0:45–1:15 Bridge',
      '1:23 - Chorus',
      'Random comment line without timestamps',
      '01:05:10 Outro',
    ].join('\n');

    const chapters = parseYouTubeChapters(input, 4000);

    expect(chapters).toEqual([
      { name: 'Intro', startSec: 0, endSec: 45 },
      { name: 'Bridge', startSec: 45, endSec: 75 },
      { name: 'Chorus', startSec: 83, endSec: 3910 },
      { name: 'Outro', startSec: 3910, endSec: 4000 },
    ]);
  });

  it('orders unsorted chapters and leaves last endSec undefined when no fallback duration is given', () => {
    const input = ['1:10 Chorus', '0:00 Intro', '0:32 - Verse 1'].join('\n');
    const chapters = parseYouTubeChapters(input);

    expect(chapters).toEqual([
      { name: 'Intro', startSec: 0, endSec: 32 },
      { name: 'Verse 1', startSec: 32, endSec: 70 },
      { name: 'Chorus', startSec: 70, endSec: undefined },
    ]);
  });

  // @rule F4-R2 (guard)
  it('ignores invalid seconds (>= 60) and returns empty array for blank input', () => {
    expect(parseYouTubeChapters('')).toEqual([]);
    expect(parseYouTubeChapters('0:75 Bad Timestamp\n1:00 Good Chorus')).toEqual([
      { name: 'Good Chorus', startSec: 60, endSec: undefined },
    ]);
  });
});

describe('formatSeconds', () => {
  it('formats seconds as M:SS or H:MM:SS', () => {
    expect(formatSeconds(0)).toBe('0:00');
    expect(formatSeconds(28)).toBe('0:28');
    expect(formatSeconds(83)).toBe('1:23');
    expect(formatSeconds(3910)).toBe('1:05:10');
    expect(formatSeconds(undefined)).toBe('');
  });
});

describe('GENRE_PRESETS', () => {
  it('defines 4 genre presets and builds starter section skeletons with clean defaults', () => {
    expect(GENRE_PRESETS.map((p) => p.label)).toEqual([
      'Pop-Punk / Indie Rock',
      'J-Rock / Anime',
      'Funk-Pop',
      'Heavy / Alt Rock',
    ]);

    const created = createSectionsFromPreset('song-9', 140, 'funk-pop', 1, '2026-02-01T00:00:00.000Z');
    expect(created.length).toBeGreaterThanOrEqual(4);
    expect(created[0].songId).toBe('song-9');
    expect(created[0].order).toBe(1);
    expect(created[0].targetBpm).toBe(140);
    expect(created[0].workingBpm).toBe(105);
    expect(created[0].bestCleanBpm).toBe(0);
    expect(created[created.length - 1].order).toBe(created.length);
  });
});

describe('resolveStatusTransition', () => {
  // @rule F4-R1 (guard)
  it('demotes a previously active practiced song to review when another song becomes active', () => {
    const oldActive = makeSong({ id: 'song-a', status: 'active' });
    const nextActive = makeSong({ id: 'song-b', title: 'Locked Out', status: 'backlog' });
    const sectionsBySong: Record<string, Section[]> = {
      'song-a': [makeSection({ id: 'sec-a1', songId: 'song-a', bestCleanBpm: 118 })],
      'song-b': [makeSection({ id: 'sec-b1', songId: 'song-b', bestCleanBpm: 0 })],
    };

    const result = resolveStatusTransition(
      [oldActive, nextActive],
      sectionsBySong,
      'song-b',
      'active',
      '2026-03-01T12:00:00.000Z',
    );

    expect(result.find((s) => s.id === 'song-a')?.status).toBe('review');
    expect(result.find((s) => s.id === 'song-b')?.status).toBe('active');
    expect(result.find((s) => s.id === 'song-a')?.updatedAt).toBe('2026-03-01T12:00:00.000Z');
  });

  // @rule F4-R1 (guard)
  it('demotes a previously active unstarted song to backlog when another song becomes active', () => {
    const oldActive = makeSong({ id: 'song-a', status: 'active' });
    const nextActive = makeSong({ id: 'song-b', status: 'review' });
    const sectionsBySong: Record<string, Section[]> = {
      'song-a': [makeSection({ id: 'sec-a1', songId: 'song-a', bestCleanBpm: 0 })],
      'song-b': [],
    };

    const result = resolveStatusTransition(
      [oldActive, nextActive],
      sectionsBySong,
      'song-b',
      'active',
      '2026-03-01T12:00:00.000Z',
    );

    expect(result.find((s) => s.id === 'song-a')?.status).toBe('backlog');
    expect(result.find((s) => s.id === 'song-b')?.status).toBe('active');
  });

  it('treats manual mastery checks (L3/L4/L5) as practiced when demoting an active song', () => {
    const oldActive = makeSong({ id: 'song-a', status: 'active', l3PlayAlong: true });
    const nextActive = makeSong({ id: 'song-b', status: 'backlog' });

    const result = resolveStatusTransition([oldActive, nextActive], {}, 'song-b', 'active');

    expect(result.find((s) => s.id === 'song-a')?.status).toBe('review');
    expect(result.find((s) => s.id === 'song-b')?.status).toBe('active');
  });

  it('updates only the target song when transitioning to a non-active status', () => {
    const active = makeSong({ id: 'song-a', status: 'active' });
    const backlog = makeSong({ id: 'song-b', status: 'backlog' });

    const result = resolveStatusTransition([active, backlog], {}, 'song-b', 'mastered');

    expect(result.find((s) => s.id === 'song-a')?.status).toBe('active');
    expect(result.find((s) => s.id === 'song-b')?.status).toBe('mastered');
  });

  // @rule F4-R1 (guard)
  it('leaves songs unchanged when targetSongId does not exist', () => {
    const active = makeSong({ id: 'song-a', status: 'active' });
    const result = resolveStatusTransition([active], {}, 'non-existent', 'active');
    expect(result).toEqual([active]);
  });
});

describe('collectTechniqueTags', () => {
  it('returns built-in tags followed by deduplicated sorted custom tags from sections and feeders', () => {
    const sections: Section[] = [
      makeSection({ tags: ['Ghost Notes', 'Paradiddle Groove', '  Double Bass  '] }),
    ];
    const feeders: Feeder[] = [
      {
        id: 'f-1',
        name: 'Test Feeder',
        surface: 'pad',
        tags: ['Crash Ride', 'Anacrusis Fill', 'Paradiddle Groove'],
        defaultBpm: 100,
        notes: '',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const tags = collectTechniqueTags(sections, feeders);
    expect(tags.slice(0, BUILT_IN_TECHNIQUE_TAGS.length)).toEqual([...BUILT_IN_TECHNIQUE_TAGS]);
    expect(tags.slice(BUILT_IN_TECHNIQUE_TAGS.length)).toEqual([
      'Anacrusis Fill',
      'Double Bass',
      'Paradiddle Groove',
    ]);
  });
});
