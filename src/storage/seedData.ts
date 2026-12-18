import type { DrumHit, DrumPattern, Feeder, Section, Song } from '../domain/types';

const SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z';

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

export interface SeedBundle {
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
}

export function createStarterSeed(): SeedBundle {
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
      updatedAt: SEED_TIMESTAMP,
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
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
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
      screenshots: [],
      updatedAt: SEED_TIMESTAMP,
    },
  ];

  const feeders: Feeder[] = [
    {
      id: 'feeder-moeller-stamina',
      name: 'Moeller 8th/16th Stamina',
      surface: 'pad',
      tags: ['16th Stamina'],
      defaultBpm: 124,
      notes: 'Whip down-up accents on 8ths and 16ths with zero forearm tension (Green Day / Foo Fighters).',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({
            0: 'accent', 1: 'hit', 2: 'hit', 3: 'hit',
            4: 'accent', 5: 'hit', 6: 'hit', 7: 'hit',
            8: 'accent', 9: 'hit', 10: 'hit', 11: 'hit',
            12: 'accent', 13: 'hit', 14: 'hit', 15: 'hit',
          }),
        },
        sticking: [
          'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L',
          'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-snare-ghost-grid',
      name: 'Snare Accent/Ghost Grid',
      surface: 'pad',
      tags: ['Ghost Notes'],
      defaultBpm: 96,
      notes: 'Keep loud backbeats at 9–12 in. stick height and ghost taps under 1 in. (Bruno Mars / Paramore).',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({
            0: 'ghost', 2: 'ghost', 4: 'accent', 7: 'ghost',
            8: 'ghost', 9: 'ghost', 12: 'accent', 15: 'ghost',
          }),
        },
        sticking: [
          'R', null, 'R', null, 'L', null, null, 'L',
          'R', 'L', null, null, 'L', null, null, 'L',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kick-doubles',
      name: 'Single-Pedal Kick Doubles',
      surface: 'kit',
      tags: ['Kick Doubles'],
      defaultBpm: 104,
      notes: 'Slide or heel-toe 16th kick doubles underneath steady 8th-note hi-hats and backbeats.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 12: 'accent' }),
          kick: makeRow({ 0: 'hit', 1: 'hit', 6: 'hit', 7: 'hit', 10: 'hit', 11: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-linear-fill-rlkk',
      name: 'Linear Fill R-L-K-K',
      surface: 'kit',
      tags: ['Linear Fill'],
      defaultBpm: 108,
      notes: 'Clean 4-note R-L-K-K linear groupings moving from snare to toms, landing squarely on Beat 1.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({ 0: 'accent', 1: 'hit' }),
          highTom: makeRow({ 4: 'hit', 5: 'hit' }),
          midTom: makeRow({ 8: 'hit', 9: 'hit' }),
          floorTom: makeRow({ 12: 'hit', 13: 'hit' }),
          kick: makeRow({ 2: 'hit', 3: 'hit', 6: 'hit', 7: 'hit', 10: 'hit', 11: 'hit', 14: 'hit', 15: 'hit' }),
        },
        sticking: [
          'R', 'L', 'K', 'K', 'R', 'L', 'K', 'K',
          'R', 'L', 'K', 'K', 'R', 'L', 'K', 'K',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-crash-ride-drive',
      name: 'Crash-Ride Drive & Transitions',
      surface: 'kit',
      tags: ['Crash Ride'],
      defaultBpm: 132,
      notes: 'Switch smoothly from closed hi-hat verse feel to open crash-ride chorus wash without rushing.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          crash: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 12: 'accent', 14: 'hit', 15: 'hit' }),
          kick: makeRow({ 0: 'hit', 6: 'hit', 8: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-gap-click-pocket',
      name: 'Gap-Click Pocket Lock',
      surface: 'kit',
      tags: ['Half-Time Shift', 'Ghost Notes'],
      defaultBpm: 100,
      notes: 'Play 2 bars on click, 2 bars silent gap click; focus on landing back on Beat 1 without drifting.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 8: 'accent', 11: 'ghost', 15: 'ghost' }),
          kick: makeRow({ 0: 'hit', 6: 'hit', 10: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
  ];

  return { songs, sections, feeders };
}
