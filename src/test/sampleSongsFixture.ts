/** Test-only sample songs & sections fixture (Holiday + Locked Out of Heaven) extracted from production seedData. */
import type { DrumHit, DrumPattern, Section, Song } from '../domain/types';
import { createRepository, type DrummerRepository } from '../storage/db';

const FIXTURE_TIMESTAMP = '2026-01-01T00:00:00.000Z';

function makeRow(hits: Record<number, DrumHit>, length = 16): (DrumHit | null)[] {
  return Array.from({ length }, (_, idx) => hits[idx] ?? null);
}

const HOLIDAY_INTRO_PATTERN: DrumPattern = {
  bars: 1,
  subdivision: '16th',
  rows: {
    crash: makeRow({ 0: 'hit' }),
    floorTom: makeRow({ 0: 'hit', 2: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 14: 'hit' }),
    snare: makeRow({ 4: 'accent', 12: 'accent' }),
    kick: makeRow({ 0: 'hit', 4: 'hit', 8: 'hit', 12: 'hit' }),
  },
};

const HOLIDAY_CHORUS_PATTERN: DrumPattern = {
  bars: 1,
  subdivision: '16th',
  rows: {
    crash: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
    snare: makeRow({ 4: 'accent', 12: 'accent' }),
    kick: makeRow({ 0: 'hit', 6: 'hit', 8: 'hit', 10: 'hit' }),
  },
};

const HOLIDAY_BRIDGE_PATTERN: DrumPattern = {
  bars: 1,
  subdivision: '16th',
  rows: {
    hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'open' }),
    snare: makeRow({ 8: 'accent', 14: 'hit', 15: 'hit' }),
    kick: makeRow({ 0: 'hit', 6: 'hit', 10: 'hit' }),
  },
};

const LOCKED_OUT_VERSE_PATTERN: DrumPattern = {
  bars: 1,
  subdivision: '16th',
  rows: {
    hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'open', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
    snare: makeRow({ 4: 'accent', 7: 'ghost', 9: 'ghost', 12: 'accent', 15: 'ghost' }),
    kick: makeRow({ 0: 'hit', 6: 'hit', 10: 'hit', 11: 'hit' }),
  },
};

const LOCKED_OUT_CHORUS_PATTERN: DrumPattern = {
  bars: 1,
  subdivision: '16th',
  rows: {
    hihat: makeRow({ 0: 'hit', 2: 'open', 4: 'hit', 6: 'open', 8: 'hit', 10: 'open', 12: 'hit', 14: 'open' }),
    snare: makeRow({ 4: 'accent', 12: 'accent' }),
    kick: makeRow({ 0: 'hit', 4: 'hit', 8: 'hit', 12: 'hit' }),
  },
};

export interface SampleSongsFixture {
  songs: Song[];
  sections: Section[];
}

export function createSampleSongsFixture(): SampleSongsFixture {
  const songs: Song[] = [
    {
      id: 'song-holiday',
      title: 'Holiday',
      artist: 'Green Day',
      bpm: 148,
      status: 'active',
      externalLinks: {
        songsterr: 'https://www.songsterr.com/?pattern=Green+Day+Holiday',
        moises: 'https://studio.moises.ai/',
      },
      l3PlayAlong: false,
      l4Drumless: false,
      l5ColdRecall: false,
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'song-locked-out-of-heaven',
      title: 'Locked Out of Heaven',
      artist: 'Bruno Mars',
      bpm: 144,
      status: 'backlog',
      externalLinks: {
        songsterr: 'https://www.songsterr.com/?pattern=Bruno+Mars+Locked+Out+of+Heaven',
        moises: 'https://studio.moises.ai/',
      },
      l3PlayAlong: false,
      l4Drumless: false,
      l5ColdRecall: false,
      updatedAt: FIXTURE_TIMESTAMP,
    },
  ];

  const sections: Section[] = [
    {
      id: 'sec-holiday-intro',
      songId: 'song-holiday',
      name: 'Intro & Tom March',
      order: 1,
      startSec: 0,
      endSec: 24,
      targetBpm: 148,
      workingBpm: 118,
      bestCleanBpm: 118,
      streak: 0,
      stepBpm: 5,
      isHotspot: true,
      tags: ['16th Stamina', 'Crash Ride'],
      note: 'Relaxed wrists on floor-tom/snare driving march into beat 1 crash.',
      pattern: HOLIDAY_INTRO_PATTERN,
      repeatCount: 8,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-holiday-verse',
      songId: 'song-holiday',
      name: 'Verse 1 Driving Groove',
      order: 2,
      startSec: 24,
      endSec: 54,
      targetBpm: 148,
      workingBpm: 126,
      bestCleanBpm: 126,
      streak: 0,
      stepBpm: 5,
      isHotspot: false,
      tags: ['Crash Ride'],
      note: 'Consistent 8th-note push with authoritative backbeat on 2 and 4.',
      repeatCount: 8,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-holiday-chorus',
      songId: 'song-holiday',
      name: 'Chorus & Crash-Ride Drive',
      order: 3,
      startSec: 54,
      endSec: 84,
      targetBpm: 148,
      workingBpm: 118,
      bestCleanBpm: 118,
      streak: 0,
      stepBpm: 5,
      isHotspot: true,
      tags: ['Crash Ride', '16th Stamina'],
      note: 'Moeller down-up wash on crash-ride without tensing the forearm.',
      pattern: HOLIDAY_CHORUS_PATTERN,
      repeatCount: 8,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-holiday-bridge',
      songId: 'song-holiday',
      name: 'Bridge Half-Time & Snare Build',
      order: 4,
      startSec: 128,
      endSec: 168,
      targetBpm: 148,
      workingBpm: 108,
      bestCleanBpm: 108,
      streak: 0,
      stepBpm: 3,
      isHotspot: true,
      tags: ['Half-Time Shift', 'Linear Fill'],
      note: 'Hold the pocket through the vocal break, then nail the snare build back in.',
      pattern: HOLIDAY_BRIDGE_PATTERN,
      repeatCount: 4,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-holiday-outro',
      songId: 'song-holiday',
      name: 'Final Chorus & Outro Fills',
      order: 5,
      startSec: 168,
      endSec: 232,
      targetBpm: 148,
      workingBpm: 120,
      bestCleanBpm: 120,
      streak: 0,
      stepBpm: 5,
      isHotspot: false,
      tags: ['Linear Fill', 'Crash Ride'],
      note: 'Keep stamina even through the double chorus and final stabs.',
      repeatCount: 8,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-locked-verse',
      songId: 'song-locked-out-of-heaven',
      name: 'Intro & Reggae-Rock Verse',
      order: 1,
      startSec: 0,
      endSec: 45,
      targetBpm: 144,
      workingBpm: 105,
      bestCleanBpm: 0,
      streak: 0,
      stepBpm: 3,
      isHotspot: true,
      tags: ['Ghost Notes', 'Kick Doubles'],
      note: 'Crisp hi-hat barks and whisper-quiet snare ghost notes between backbeats.',
      pattern: LOCKED_OUT_VERSE_PATTERN,
      repeatCount: 8,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-locked-prechorus',
      songId: 'song-locked-out-of-heaven',
      name: 'Pre-Chorus Syncopated Build',
      order: 2,
      startSec: 45,
      endSec: 68,
      targetBpm: 144,
      workingBpm: 108,
      bestCleanBpm: 0,
      streak: 0,
      stepBpm: 3,
      isHotspot: true,
      tags: ['Ghost Notes', 'Linear Fill'],
      note: 'Tighten the 16th-note lift into the chorus crash without rushing.',
      repeatCount: 4,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-locked-chorus',
      songId: 'song-locked-out-of-heaven',
      name: 'Chorus Four-on-the-Floor Drive',
      order: 3,
      startSec: 68,
      endSec: 102,
      targetBpm: 144,
      workingBpm: 115,
      bestCleanBpm: 0,
      streak: 0,
      stepBpm: 5,
      isHotspot: false,
      tags: ['16th Stamina', 'Kick Doubles'],
      note: 'Steady dance-rock kick pulse with bright open hi-hat accents.',
      pattern: LOCKED_OUT_CHORUS_PATTERN,
      repeatCount: 8,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
    {
      id: 'sec-locked-bridge',
      songId: 'song-locked-out-of-heaven',
      name: 'Bridge Breakdown & Final Chorus',
      order: 4,
      startSec: 150,
      endSec: 233,
      targetBpm: 144,
      workingBpm: 105,
      bestCleanBpm: 0,
      streak: 0,
      stepBpm: 3,
      isHotspot: true,
      tags: ['Ghost Notes', 'Half-Time Shift'],
      note: 'Drop dynamics cleanly on the breakdown before exploding back into the hook.',
      repeatCount: 8,
      screenshots: [],
      updatedAt: FIXTURE_TIMESTAMP,
    },
  ];

  return { songs, sections };
}

export async function seedSampleSongs(repo: DrummerRepository): Promise<DrummerRepository> {
  await repo.init();
  const { songs, sections } = createSampleSongsFixture();
  for (const song of songs) {
    await repo.putSong(song);
  }
  await repo.putSections(sections);
  return repo;
}

export function createSeededTestRepository(dbName: string): DrummerRepository {
  const repo = createRepository(dbName);
  let seededFixture = false;
  return {
    ...repo,
    async init() {
      await repo.init();
      if (seededFixture) return;
      seededFixture = true;
      const { songs, sections } = createSampleSongsFixture();
      for (const song of songs) {
        await repo.putSong(song);
      }
      await repo.putSections(sections);
    },
  };
}
