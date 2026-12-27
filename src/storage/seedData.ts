/** Built-in Pad/Kit technique feeder catalog seeded on first launch (starts with zero pre-loaded songs). */
import type { DrumHit, Feeder, Section, Song, StickingMark } from '../domain/types';

const SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z';
export const FEEDER_CATALOG_VERSION = 2;

function makeRow(hits: Record<number, DrumHit>, length = 16): (DrumHit | null)[] {
  return Array.from({ length }, (_, idx) => hits[idx] ?? null);
}

function makeSticking(marks: Record<number, StickingMark>, length = 16): (StickingMark | null)[] {
  return Array.from({ length }, (_, idx) => marks[idx] ?? null);
}

export interface SeedBundle {
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
}

export function createStarterSeed(): SeedBundle {
  const songs: Song[] = [];
  const sections: Section[] = [];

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
    // --- Expanded Pad Drills (10 new -> 12 Pad total) ---
    {
      id: 'feeder-pad-singles-doubles',
      name: 'Singles to Doubles Pyramid',
      surface: 'pad',
      tags: ['Rudiments', '16th Stamina'],
      defaultBpm: 108,
      notes: 'Alternate 1 bar of crisp 16th single strokes with 1 bar of rebound double strokes without changing volume.',
      pattern: {
        bars: 2,
        subdivision: '16th',
        rows: {
          snare: makeRow(
            {
              0: 'accent', 1: 'hit', 2: 'hit', 3: 'hit',
              4: 'accent', 5: 'hit', 6: 'hit', 7: 'hit',
              8: 'accent', 9: 'hit', 10: 'hit', 11: 'hit',
              12: 'accent', 13: 'hit', 14: 'hit', 15: 'hit',
              16: 'accent', 17: 'hit', 18: 'hit', 19: 'hit',
              20: 'accent', 21: 'hit', 22: 'hit', 23: 'hit',
              24: 'accent', 25: 'hit', 26: 'hit', 27: 'hit',
              28: 'accent', 29: 'hit', 30: 'hit', 31: 'hit',
            },
            32,
          ),
        },
        sticking: [
          'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L',
          'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L',
          'R', 'R', 'L', 'L', 'R', 'R', 'L', 'L',
          'R', 'R', 'L', 'L', 'R', 'R', 'L', 'L',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-paradiddle-flow',
      name: 'Single Paradiddle Accent Flow',
      surface: 'pad',
      tags: ['Rudiments', 'Ghost Notes'],
      defaultBpm: 104,
      notes: 'RLRR LRLL with strong beat-start accents and whisper-quiet inner taps.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({
            0: 'accent', 1: 'ghost', 2: 'ghost', 3: 'ghost',
            4: 'accent', 5: 'ghost', 6: 'ghost', 7: 'ghost',
            8: 'accent', 9: 'ghost', 10: 'ghost', 11: 'ghost',
            12: 'accent', 13: 'ghost', 14: 'ghost', 15: 'ghost',
          }),
        },
        sticking: [
          'R', 'L', 'R', 'R', 'L', 'R', 'L', 'L',
          'R', 'L', 'R', 'R', 'L', 'R', 'L', 'L',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-paradiddle-inversions',
      name: 'Inward Paradiddle Inversions',
      surface: 'pad',
      tags: ['Rudiments', 'Syncopation'],
      defaultBpm: 96,
      notes: 'RLLR LRRL inward paradiddles build effortless off-beat accents and funky backbeat displacements.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({
            0: 'accent', 1: 'ghost', 2: 'ghost', 3: 'accent',
            4: 'ghost', 5: 'ghost', 6: 'hit', 7: 'accent',
            8: 'accent', 9: 'ghost', 10: 'ghost', 11: 'accent',
            12: 'ghost', 13: 'ghost', 14: 'hit', 15: 'accent',
          }),
        },
        sticking: [
          'R', 'L', 'L', 'R', 'L', 'R', 'R', 'L',
          'R', 'L', 'L', 'R', 'L', 'R', 'R', 'L',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-six-stroke-roll',
      name: '6-Stroke Roll Triplet Flow',
      surface: 'pad',
      tags: ['Rudiments', 'Triplets / Shuffle'],
      defaultBpm: 94,
      notes: 'R-ll-rr-L accent framing across triplets; keep the doubled inner notes relaxed and bouncy.',
      pattern: {
        bars: 1,
        subdivision: 'triplet',
        rows: {
          snare: makeRow(
            {
              0: 'accent', 1: 'ghost', 2: 'ghost',
              3: 'ghost', 4: 'ghost', 5: 'accent',
              6: 'accent', 7: 'ghost', 8: 'ghost',
              9: 'ghost', 10: 'ghost', 11: 'accent',
            },
            12,
          ),
        },
        sticking: ['R', 'L', 'L', 'R', 'R', 'L', 'R', 'L', 'L', 'R', 'R', 'L'],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-triplet-accent-grid',
      name: 'Triplet Accent Shift Grid',
      surface: 'pad',
      tags: ['Triplets / Shuffle', 'Rudiments'],
      defaultBpm: 100,
      notes: 'Shift the triplet accent across beat, middle, and skip partial without rushing the rebound.',
      pattern: {
        bars: 1,
        subdivision: 'triplet',
        rows: {
          snare: makeRow(
            {
              0: 'accent', 1: 'ghost', 2: 'ghost',
              3: 'ghost', 4: 'accent', 5: 'ghost',
              6: 'ghost', 7: 'ghost', 8: 'accent',
              9: 'accent', 10: 'ghost', 11: 'accent',
            },
            12,
          ),
        },
        sticking: ['R', 'L', 'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L'],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-16th-accent-shift',
      name: '16th-Note Accent Displacement',
      surface: 'pad',
      tags: ['Syncopation', '16th Stamina'],
      defaultBpm: 102,
      notes: 'Move the accent through 1, e, &, a across the bar to sharpen hand independence and off-beat control.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({
            0: 'accent', 1: 'ghost', 2: 'ghost', 3: 'ghost',
            4: 'ghost', 5: 'accent', 6: 'ghost', 7: 'ghost',
            8: 'ghost', 9: 'ghost', 10: 'accent', 11: 'ghost',
            12: 'ghost', 13: 'ghost', 14: 'ghost', 15: 'accent',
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
      id: 'feeder-pad-syncopated-ghosts',
      name: 'Syncopated Snare Ghost Pocket',
      surface: 'pad',
      tags: ['Ghost Notes', 'Syncopation'],
      defaultBpm: 92,
      notes: 'Hold crisp 2 & 4 accents while feathering off-beat 16th ghost notes underneath.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({
            1: 'ghost', 3: 'ghost', 4: 'accent', 6: 'ghost',
            7: 'ghost', 9: 'ghost', 11: 'ghost', 12: 'accent',
            14: 'ghost', 15: 'ghost',
          }),
        },
        sticking: makeSticking({
          1: 'L', 3: 'L', 4: 'R', 6: 'L', 7: 'L',
          9: 'L', 11: 'L', 12: 'R', 14: 'L', 15: 'L',
        }),
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-linear-combo',
      name: 'Pad Linear R-L-R-L / Foot Sim',
      surface: 'pad',
      tags: ['Linear Fill', 'Rudiments'],
      defaultBpm: 112,
      notes: 'Quietly rehearse R-L-K-K and R-L-R-K linear phrasing on a pad by tapping your right foot on K.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({
            0: 'accent', 1: 'hit', 4: 'accent', 5: 'hit', 6: 'hit',
            8: 'accent', 9: 'hit', 12: 'accent', 13: 'hit', 14: 'hit',
          }),
          kick: makeRow({ 2: 'hit', 3: 'hit', 7: 'hit', 10: 'hit', 11: 'hit', 15: 'hit' }),
        },
        sticking: [
          'R', 'L', 'K', 'K', 'R', 'L', 'R', 'K',
          'R', 'L', 'K', 'K', 'R', 'L', 'R', 'K',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-halftime-shuffle-hands',
      name: 'Half-Time Shuffle Pad Hands',
      surface: 'pad',
      tags: ['Half-Time Shift', 'Triplets / Shuffle', 'Ghost Notes'],
      defaultBpm: 88,
      notes: 'Quiet pad drill for Purdie/Rosanna shuffle hand spacing: right-hand skip notes + soft left-hand ghosts + Beat 3 backbeat.',
      pattern: {
        bars: 1,
        subdivision: 'triplet',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 3: 'hit', 5: 'hit', 6: 'hit', 8: 'hit', 9: 'hit', 11: 'hit' }, 12),
          snare: makeRow({ 1: 'ghost', 4: 'ghost', 6: 'accent', 7: 'ghost', 10: 'ghost' }, 12),
        },
        sticking: ['R', 'L', 'R', 'R', 'L', 'R', 'L', 'L', 'R', 'R', 'L', 'R'],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-pad-punk-endurance',
      name: 'Up-Tempo Right-Hand Endurance',
      surface: 'pad',
      tags: ['16th Stamina', 'Crash Ride'],
      defaultBpm: 152,
      notes: 'Relaxed rebound 8th-note lead hand with steady 2 & 4 left-hand backbeats for punk/alt-rock choruses.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 12: 'accent' }),
        },
        sticking: makeSticking({
          0: 'R', 2: 'R', 4: 'L', 6: 'R', 8: 'R', 10: 'R', 12: 'L', 14: 'R',
        }),
      },
      updatedAt: SEED_TIMESTAMP,
    },
    // --- Expanded Kit Drills (16 new -> 20 Kit total) ---
    {
      id: 'feeder-kit-open-hihat-barks',
      name: 'Open Hi-Hat Upbeat Barks',
      surface: 'kit',
      tags: ['Open Hi-Hat', 'Syncopation'],
      defaultBpm: 112,
      notes: 'Snap the hi-hat open on the "&" of 2 and 4 and close cleanly on the next downbeat.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'open', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'open' }),
          snare: makeRow({ 4: 'accent', 12: 'accent' }),
          kick: makeRow({ 0: 'hit', 6: 'hit', 8: 'hit', 14: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-disco-offbeat-hihat',
      name: 'Disco & Dance-Rock Off-Beat Hi-Hat',
      surface: 'kit',
      tags: ['Open Hi-Hat', '16th Stamina'],
      defaultBpm: 122,
      notes: 'Four-on-the-floor kick driving alternating closed downbeats and bright open upbeat hi-hats.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'open', 4: 'hit', 6: 'open', 8: 'hit', 10: 'open', 12: 'hit', 14: 'open' }),
          snare: makeRow({ 4: 'accent', 12: 'accent' }),
          kick: makeRow({ 0: 'hit', 4: 'hit', 8: 'hit', 12: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-two-hand-16th-hihat',
      name: 'Two-Hand 16th Hi-Hat Funk',
      surface: 'kit',
      tags: ['16th Stamina', 'Open Hi-Hat', 'Syncopation'],
      defaultBpm: 100,
      notes: 'Alternating R-L 16ths on hi-hat dropping the right hand to snare on 2 & 4 with a beat-4 "&" bark.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({
            0: 'hit', 1: 'hit', 2: 'hit', 3: 'hit',
            5: 'hit', 6: 'hit', 7: 'hit',
            8: 'hit', 9: 'hit', 10: 'hit', 11: 'hit',
            13: 'hit', 14: 'open', 15: 'hit',
          }),
          snare: makeRow({ 4: 'accent', 12: 'accent' }),
          kick: makeRow({ 0: 'hit', 3: 'hit', 8: 'hit', 10: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-ride-bell-rock',
      name: 'Ride Bell Quarter-Note Drive',
      surface: 'kit',
      tags: ['Ride Control', 'Kick Doubles'],
      defaultBpm: 128,
      notes: 'Consistent shoulder-on-bell ride pulse with tight 16th kick doubles into beat 3.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          ride: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 12: 'accent' }),
          kick: makeRow({ 0: 'hit', 6: 'hit', 7: 'hit', 8: 'hit', 14: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-jazz-swing-ride',
      name: 'Swing Ride & Triplet Comping',
      surface: 'kit',
      tags: ['Ride Control', 'Triplets / Shuffle'],
      defaultBpm: 118,
      notes: 'Spang-a-lang triplet ride pattern with feathered kick and conversational snare comping.',
      pattern: {
        bars: 1,
        subdivision: 'triplet',
        rows: {
          ride: makeRow({ 0: 'hit', 3: 'hit', 5: 'hit', 6: 'hit', 9: 'hit', 11: 'hit' }, 12),
          snare: makeRow({ 2: 'ghost', 8: 'hit', 11: 'ghost' }, 12),
          kick: makeRow({ 0: 'hit', 6: 'hit' }, 12),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-ride-crash-transition',
      name: 'Ride Verse to Crash-Ride Chorus',
      surface: 'kit',
      tags: ['Ride Control', 'Crash Ride'],
      defaultBpm: 136,
      notes: '2-bar dynamic lift: tight 8th ride in bar 1 opening into big crash-ride chorus wash in bar 2.',
      pattern: {
        bars: 2,
        subdivision: '16th',
        rows: {
          ride: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }, 32),
          crash: makeRow({ 16: 'hit', 18: 'hit', 20: 'hit', 22: 'hit', 24: 'hit', 26: 'hit', 28: 'hit', 30: 'hit' }, 32),
          snare: makeRow({ 4: 'accent', 12: 'accent', 14: 'hit', 15: 'hit', 20: 'accent', 28: 'accent' }, 32),
          kick: makeRow({ 0: 'hit', 8: 'hit', 10: 'hit', 16: 'hit', 22: 'hit', 24: 'hit', 26: 'hit' }, 32),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-syncopated-kicks',
      name: 'Syncopated 16th Kick Grid',
      surface: 'kit',
      tags: ['Syncopation', 'Kick Doubles'],
      defaultBpm: 98,
      notes: 'Land kick notes cleanly on the "e" and "a" partials without flams against the 8th-note hi-hat.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 12: 'accent' }),
          kick: makeRow({ 0: 'hit', 3: 'hit', 7: 'hit', 10: 'hit', 11: 'hit', 15: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-four-on-floor-fills',
      name: 'Four-on-the-Floor Independence',
      surface: 'kit',
      tags: ['Syncopation', 'Open Hi-Hat'],
      defaultBpm: 120,
      notes: 'Keep an unwavering quarter-note kick pulse while shifting snare accents and open hi-hat syncopation on top.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'open', 8: 'hit', 10: 'open', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 7: 'ghost', 12: 'accent', 15: 'hit' }),
          kick: makeRow({ 0: 'hit', 4: 'hit', 8: 'hit', 12: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-triplet-kick-snare',
      name: 'Triplet Kick-Snare Power Groove',
      surface: 'kit',
      tags: ['Triplets / Shuffle', 'Kick Doubles'],
      defaultBpm: 106,
      notes: 'Heavy Bonham-inspired triplet kick skips leading into authoritative backbeats on 2 and 4.',
      pattern: {
        bars: 1,
        subdivision: 'triplet',
        rows: {
          hihat: makeRow({ 0: 'hit', 3: 'hit', 6: 'hit', 9: 'hit' }, 12),
          snare: makeRow({ 3: 'accent', 9: 'accent' }, 12),
          kick: makeRow({ 0: 'hit', 2: 'hit', 5: 'hit', 6: 'hit', 8: 'hit', 11: 'hit' }, 12),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-linear-groove',
      name: 'Linear Funk Groove (K-H-S-H)',
      surface: 'kit',
      tags: ['Linear Fill', 'Syncopation', 'Ghost Notes'],
      defaultBpm: 94,
      notes: 'Zero simultaneous limb hits: weave kick, hi-hat, and ghosted/accented snare into one crisp linear pocket.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 1: 'hit', 2: 'hit', 5: 'hit', 6: 'open', 9: 'hit', 10: 'hit', 13: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 7: 'ghost', 12: 'accent', 15: 'ghost' }),
          kick: makeRow({ 0: 'hit', 3: 'hit', 8: 'hit', 11: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-16th-tom-descent',
      name: '16th-Note Tom-Around Descent',
      surface: 'kit',
      tags: ['Tom Fills', '16th Stamina'],
      defaultBpm: 118,
      notes: 'Classic 4-notes-per-drum descent from snare -> high tom -> mid tom -> floor tom without rushing.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          snare: makeRow({ 0: 'accent', 1: 'hit', 2: 'hit', 3: 'hit' }),
          highTom: makeRow({ 4: 'accent', 5: 'hit', 6: 'hit', 7: 'hit' }),
          midTom: makeRow({ 8: 'accent', 9: 'hit', 10: 'hit', 11: 'hit' }),
          floorTom: makeRow({ 12: 'accent', 13: 'hit', 14: 'hit', 15: 'hit' }),
        },
        sticking: [
          'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L',
          'R', 'L', 'R', 'L', 'R', 'L', 'R', 'L',
        ],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-triplet-tom-fill',
      name: 'Triplet Tom-Around & Kick Break',
      surface: 'kit',
      tags: ['Tom Fills', 'Triplets / Shuffle', 'Linear Fill'],
      defaultBpm: 110,
      notes: 'R-L-K triplet bursts cascading down the toms for rock and anime/J-rock chorus turnarounds.',
      pattern: {
        bars: 1,
        subdivision: 'triplet',
        rows: {
          snare: makeRow({ 0: 'accent', 1: 'hit' }, 12),
          highTom: makeRow({ 3: 'hit', 4: 'hit' }, 12),
          midTom: makeRow({ 6: 'hit', 7: 'hit' }, 12),
          floorTom: makeRow({ 9: 'hit', 10: 'hit' }, 12),
          kick: makeRow({ 2: 'hit', 5: 'hit', 8: 'hit', 11: 'hit' }, 12),
        },
        sticking: ['R', 'L', 'K', 'R', 'L', 'K', 'R', 'L', 'K', 'R', 'L', 'K'],
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-groove-to-tom-fill',
      name: '2-Bar Rock Groove into Tom Fill',
      surface: 'kit',
      tags: ['Tom Fills', 'Crash Ride'],
      defaultBpm: 132,
      notes: 'Hold steady bar-1 pocket then transition smoothly into a beat-3 tom turnaround without speeding up.',
      pattern: {
        bars: 2,
        subdivision: '16th',
        rows: {
          crash: makeRow({ 0: 'hit' }, 32),
          hihat: makeRow({ 2: 'hit', 4: 'hit', 6: 'hit', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit', 16: 'hit', 18: 'hit', 20: 'hit', 22: 'hit' }, 32),
          snare: makeRow({ 4: 'accent', 12: 'accent', 20: 'accent', 24: 'accent', 25: 'hit' }, 32),
          highTom: makeRow({ 26: 'hit', 27: 'hit' }, 32),
          midTom: makeRow({ 28: 'hit', 29: 'hit' }, 32),
          floorTom: makeRow({ 30: 'hit', 31: 'hit' }, 32),
          kick: makeRow({ 0: 'hit', 6: 'hit', 8: 'hit', 16: 'hit', 22: 'hit' }, 32),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-halftime-shuffle',
      name: 'Half-Time Shuffle (Purdie Feel)',
      surface: 'kit',
      tags: ['Half-Time Shift', 'Triplets / Shuffle', 'Ghost Notes'],
      defaultBpm: 90,
      notes: 'Shuffled hi-hat with quiet triplet snare ghosts and a huge beat-3 backbeat over syncopated kicks.',
      pattern: {
        bars: 1,
        subdivision: 'triplet',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 3: 'hit', 5: 'hit', 6: 'hit', 8: 'hit', 9: 'hit', 11: 'open' }, 12),
          snare: makeRow({ 1: 'ghost', 4: 'ghost', 6: 'accent', 7: 'ghost', 10: 'ghost' }, 12),
          kick: makeRow({ 0: 'hit', 5: 'hit', 8: 'hit' }, 12),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-halftime-breakdown',
      name: 'Heavy Half-Time Breakdown Groove',
      surface: 'kit',
      tags: ['Half-Time Shift', 'Crash Ride', 'Kick Doubles'],
      defaultBpm: 140,
      notes: 'Drop into a massive half-time crash pulse with beat-3 snare and tight 16th double-kick pickups.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          crash: makeRow({ 0: 'hit', 4: 'hit', 8: 'hit', 12: 'hit' }),
          snare: makeRow({ 8: 'accent' }),
          kick: makeRow({ 0: 'hit', 1: 'hit', 6: 'hit', 10: 'hit', 11: 'hit', 14: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
    {
      id: 'feeder-kit-funk-ghost-pocket',
      name: 'Funk-Pop Ghost-Note Groove',
      surface: 'kit',
      tags: ['Ghost Notes', 'Syncopation', 'Open Hi-Hat'],
      defaultBpm: 102,
      notes: 'Tight hi-hat with beat-2 "&" bark, whispered snare ghosts on e/a partials, and dancing kick.',
      pattern: {
        bars: 1,
        subdivision: '16th',
        rows: {
          hihat: makeRow({ 0: 'hit', 2: 'hit', 4: 'hit', 6: 'open', 8: 'hit', 10: 'hit', 12: 'hit', 14: 'hit' }),
          snare: makeRow({ 4: 'accent', 7: 'ghost', 9: 'ghost', 12: 'accent', 15: 'ghost' }),
          kick: makeRow({ 0: 'hit', 2: 'hit', 10: 'hit', 14: 'hit' }),
        },
      },
      updatedAt: SEED_TIMESTAMP,
    },
  ];

  return { songs, sections, feeders };
}
