/** Pure multi-meter metronome math: quarter-note BPM step timing, beat pads, accent presets, Tap Tempo, Auto-Ladder, and Gap Click. */
import type { TimeSignature } from './types';
import { DEFAULT_TIME_SIGNATURE, resolveTimeSignature } from './drumNotation';

export type MetronomeSubdivision = '1/4' | '1/4.' | '1/8' | '1/16' | 'triplet';
export type MetronomeAccentLevel = 'accent' | 'normal' | 'mute';

export const MIN_METRONOME_BPM = 30;
export const MAX_METRONOME_BPM = 300;

export type MetronomeBeatKind = 'quarter' | 'eighth' | 'dotted-quarter';
export type MetronomeAccentPresetId =
  | 'beat1'
  | 'backbeat'
  | '2-3'
  | '3-2'
  | '1-4'
  | '2-2-3'
  | '3-2-2'
  | 'all-pulses';

export interface MetronomeAccentPreset {
  id: MetronomeAccentPresetId;
  label: string;
  /** 1-based main pad/beat numbers accented by this preset. */
  accentBeats: readonly number[];
}

export interface MetronomeMeterSpec {
  timeSignature: TimeSignature;
  /** Number of visual beat pads / nav beat dots (3..7). */
  beatsPerBar: number;
  beatKind: MetronomeBeatKind;
  /** Duration of one beat pad measured in quarter notes (1 for /4, 0.5 for 6/8 & 7/8, 1.5 for 12/8). */
  beatQuarters: number;
  allowedSubdivisions: readonly MetronomeSubdivision[];
  defaultSubdivision: MetronomeSubdivision;
  accentPresets: readonly MetronomeAccentPreset[];
}

export const METRONOME_SUBDIVISION_LABELS: Record<MetronomeSubdivision, string> = {
  '1/4': '1/4',
  '1/4.': '1/4.',
  '1/8': '1/8',
  '1/16': '1/16',
  triplet: 'Triplets',
};

export const METRONOME_METER_SPECS: Record<TimeSignature, MetronomeMeterSpec> = {
  '4/4': {
    timeSignature: '4/4',
    beatsPerBar: 4,
    beatKind: 'quarter',
    beatQuarters: 1,
    allowedSubdivisions: ['1/4', '1/8', '1/16', 'triplet'],
    defaultSubdivision: '1/4',
    accentPresets: [
      { id: 'beat1', label: 'Beat 1', accentBeats: [1] },
      { id: 'backbeat', label: '2 & 4', accentBeats: [2, 4] },
    ],
  },
  '3/4': {
    timeSignature: '3/4',
    beatsPerBar: 3,
    beatKind: 'quarter',
    beatQuarters: 1,
    allowedSubdivisions: ['1/4', '1/8', '1/16', 'triplet'],
    defaultSubdivision: '1/4',
    accentPresets: [
      { id: 'beat1', label: 'Beat 1', accentBeats: [1] },
      { id: '2-3', label: '2 & 3', accentBeats: [2, 3] },
    ],
  },
  '6/8': {
    timeSignature: '6/8',
    beatsPerBar: 6,
    beatKind: 'eighth',
    beatQuarters: 0.5,
    allowedSubdivisions: ['1/8', '1/16'],
    defaultSubdivision: '1/8',
    accentPresets: [
      { id: 'beat1', label: 'Beat 1', accentBeats: [1] },
      { id: '1-4', label: '1 & 4', accentBeats: [1, 4] },
    ],
  },
  '5/4': {
    timeSignature: '5/4',
    beatsPerBar: 5,
    beatKind: 'quarter',
    beatQuarters: 1,
    allowedSubdivisions: ['1/4', '1/8', '1/16', 'triplet'],
    defaultSubdivision: '1/4',
    accentPresets: [
      { id: 'beat1', label: 'Beat 1', accentBeats: [1] },
      { id: '3-2', label: '3+2 (1 & 4)', accentBeats: [1, 4] },
      { id: '2-3', label: '2+3 (1 & 3)', accentBeats: [1, 3] },
    ],
  },
  '7/8': {
    timeSignature: '7/8',
    beatsPerBar: 7,
    beatKind: 'eighth',
    beatQuarters: 0.5,
    allowedSubdivisions: ['1/8', '1/16'],
    defaultSubdivision: '1/8',
    accentPresets: [
      { id: 'beat1', label: 'Beat 1', accentBeats: [1] },
      { id: '2-2-3', label: '2+2+3 (1, 3, 5)', accentBeats: [1, 3, 5] },
      { id: '3-2-2', label: '3+2+2 (1, 4, 6)', accentBeats: [1, 4, 6] },
    ],
  },
  '12/8': {
    timeSignature: '12/8',
    beatsPerBar: 4,
    beatKind: 'dotted-quarter',
    beatQuarters: 1.5,
    allowedSubdivisions: ['1/4.', '1/8', '1/16'],
    defaultSubdivision: '1/8',
    accentPresets: [
      { id: 'beat1', label: 'Beat 1', accentBeats: [1] },
      { id: 'backbeat', label: '2 & 4', accentBeats: [2, 4] },
      { id: 'all-pulses', label: 'All 4 pulses', accentBeats: [1, 2, 3, 4] },
    ],
  },
};

export interface AutoLadderConfig {
  enabled: boolean;
  stepBpm: number;
  everyBars: number;
  maxBpm: number;
}

export interface GapClickConfig {
  enabled: boolean;
  barsOn: number;
  barsMute: number;
}

export interface TapTempoResult {
  timestamps: number[];
  bpm: number | null;
}

export function clampMetronomeBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 120;
  return Math.max(MIN_METRONOME_BPM, Math.min(MAX_METRONOME_BPM, Math.round(bpm)));
}

export function getMetronomeMeterSpec(timeSignature?: TimeSignature | null): MetronomeMeterSpec {
  return METRONOME_METER_SPECS[resolveTimeSignature(timeSignature)];
}

export function getMetronomeBeatsPerBar(timeSignature?: TimeSignature | null): number {
  return getMetronomeMeterSpec(timeSignature).beatsPerBar;
}

export function normalizeMetronomeSubdivision(
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): MetronomeSubdivision {
  const spec = getMetronomeMeterSpec(timeSignature);
  return spec.allowedSubdivisions.includes(subdivision) ? subdivision : spec.defaultSubdivision;
}

export function getMetronomeStepsPerBeat(
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): number {
  const spec = getMetronomeMeterSpec(timeSignature);
  const sub = normalizeMetronomeSubdivision(subdivision, spec.timeSignature);

  if (spec.beatKind === 'dotted-quarter') {
    if (sub === '1/4.') return 1;
    if (sub === '1/16') return 6;
    return 3;
  }
  if (spec.beatKind === 'eighth') {
    return sub === '1/16' ? 2 : 1;
  }

  switch (sub) {
    case '1/4':
      return 1;
    case '1/8':
      return 2;
    case '1/16':
      return 4;
    case 'triplet':
      return 3;
    default:
      return 1;
  }
}

/** Step duration in seconds using quarter-note BPM across all meters and subdivisions. */
export function getMetronomeStepDurationSec(
  bpm: number,
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): number {
  const safeBpm = clampMetronomeBpm(bpm);
  const spec = getMetronomeMeterSpec(timeSignature);
  const stepsPerBeat = getMetronomeStepsPerBeat(subdivision, spec.timeSignature);
  return ((60 / safeBpm) * spec.beatQuarters) / stepsPerBeat;
}

export function getMetronomeStepLabels(
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): string[] {
  const spec = getMetronomeMeterSpec(timeSignature);
  const sub = normalizeMetronomeSubdivision(subdivision, spec.timeSignature);
  const out: string[] = [];

  for (let beat = 1; beat <= spec.beatsPerBar; beat += 1) {
    if (spec.beatKind === 'dotted-quarter') {
      const startEighth = (beat - 1) * 3 + 1;
      if (sub === '1/4.') {
        out.push(String(beat));
      } else if (sub === '1/8') {
        out.push(String(startEighth), String(startEighth + 1), String(startEighth + 2));
      } else {
        out.push(
          String(startEighth),
          '&',
          String(startEighth + 1),
          '&',
          String(startEighth + 2),
          '&',
        );
      }
    } else if (spec.beatKind === 'eighth') {
      if (sub === '1/16') {
        out.push(String(beat), '&');
      } else {
        out.push(String(beat));
      }
    } else if (sub === '1/4') {
      out.push(String(beat));
    } else if (sub === '1/8') {
      out.push(String(beat), '&');
    } else if (sub === '1/16') {
      out.push(String(beat), 'e', '&', 'a');
    } else {
      out.push(String(beat), '&', 'a');
    }
  }
  return out;
}

export function createAccentPatternFromBeats(
  accentBeats: readonly number[],
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): MetronomeAccentLevel[] {
  const spec = getMetronomeMeterSpec(timeSignature);
  const perBeat = getMetronomeStepsPerBeat(subdivision, spec.timeSignature);
  const total = spec.beatsPerBar * perBeat;
  const beatSet = new Set(accentBeats);
  return Array.from({ length: total }, (_, idx) => {
    const isBeatStart = idx % perBeat === 0;
    const beatNum = Math.floor(idx / perBeat) + 1;
    return isBeatStart && beatSet.has(beatNum) ? 'accent' : 'normal';
  });
}

export function createDefaultAccentPattern(
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): MetronomeAccentLevel[] {
  return createAccentPatternFromBeats([1], subdivision, timeSignature);
}

export function createBackbeatAccentPattern(
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): MetronomeAccentLevel[] {
  return createAccentPatternFromBeats([2, 4], subdivision, timeSignature);
}

export function createAccentPresetPattern(
  presetId: MetronomeAccentPresetId,
  subdivision: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): MetronomeAccentLevel[] {
  const spec = getMetronomeMeterSpec(timeSignature);
  const preset = spec.accentPresets.find((p) => p.id === presetId) ?? spec.accentPresets[0];
  return createAccentPatternFromBeats(preset.accentBeats, subdivision, spec.timeSignature);
}

export function cycleAccentLevel(current: MetronomeAccentLevel): MetronomeAccentLevel {
  if (current === 'normal') return 'accent';
  if (current === 'accent') return 'mute';
  return 'normal';
}

export function resizeAccentPattern(
  current: MetronomeAccentLevel[],
  prevSub: MetronomeSubdivision,
  nextSub: MetronomeSubdivision,
  timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE,
): MetronomeAccentLevel[] {
  const spec = getMetronomeMeterSpec(timeSignature);
  const oldPerBeat = getMetronomeStepsPerBeat(prevSub, spec.timeSignature);
  const newPerBeat = getMetronomeStepsPerBeat(nextSub, spec.timeSignature);
  const next = createDefaultAccentPattern(nextSub, spec.timeSignature);

  for (let beat = 0; beat < spec.beatsPerBar; beat += 1) {
    // Always preserve each main beat's accent/mute setting
    const mainOld = current[beat * oldPerBeat];
    if (mainOld) {
      next[beat * newPerBeat] = mainOld;
    }

    // Preserve aligned subdivision accents when subdividing evenly (e.g. 1/8 <-> 1/16)
    if (newPerBeat > 1 && oldPerBeat > 1) {
      for (let sub = 1; sub < oldPerBeat; sub += 1) {
        const mappedFloat = (sub * newPerBeat) / oldPerBeat;
        if (Number.isInteger(mappedFloat) && mappedFloat < newPerBeat) {
          const prevLevel = current[beat * oldPerBeat + sub];
          if (prevLevel) {
            next[beat * newPerBeat + mappedFloat] = prevLevel;
          }
        }
      }
    }
  }

  return next;
}

export function resolveStepClickVoice(
  level: MetronomeAccentLevel,
  isMainBeat: boolean,
): { freq: number; gain: number; duration: number } | null {
  if (level === 'mute') return null;
  if (level === 'accent') {
    return { freq: 1200, gain: 0.85, duration: 0.032 };
  }
  return isMainBeat
    ? { freq: 850, gain: 0.6, duration: 0.028 }
    : { freq: 620, gain: 0.3, duration: 0.02 };
}

export function recordTapTempo(
  prevTimestamps: number[],
  nowMs: number,
  resetGapMs = 2500,
  maxTaps = 8,
): TapTempoResult {
  const limit = Math.max(2, Math.floor(maxTaps));
  const lastTap = prevTimestamps[prevTimestamps.length - 1];

  if (lastTap === undefined || nowMs - lastTap > resetGapMs || nowMs <= lastTap) {
    return { timestamps: [nowMs], bpm: null };
  }

  const timestamps = [...prevTimestamps, nowMs].slice(-limit);
  const intervals = timestamps.length - 1;
  if (intervals < 1) {
    return { timestamps, bpm: null };
  }

  const avgIntervalMs = (timestamps[timestamps.length - 1] - timestamps[0]) / intervals;
  if (avgIntervalMs <= 0) {
    return { timestamps, bpm: null };
  }

  return {
    timestamps,
    bpm: clampMetronomeBpm(60_000 / avgIntervalMs),
  };
}

export function computeAutoLadderBpm(
  currentBpm: number,
  completedBars: number,
  config: AutoLadderConfig,
): number {
  const safeCurrent = clampMetronomeBpm(currentBpm);
  if (!config.enabled) return safeCurrent;

  const everyBars = Math.max(1, Math.floor(config.everyBars || 1));
  if (completedBars <= 0 || completedBars % everyBars !== 0) {
    return safeCurrent;
  }

  const stepBpm = Math.max(0, Math.round(config.stepBpm || 0));
  const cap = Math.max(
    MIN_METRONOME_BPM,
    Math.min(Math.round(Number.isFinite(config.maxBpm) ? config.maxBpm : MAX_METRONOME_BPM), MAX_METRONOME_BPM),
  );
  if (safeCurrent >= cap) return safeCurrent;

  return Math.max(MIN_METRONOME_BPM, Math.min(cap, safeCurrent + stepBpm));
}

export function isGapClickMutedBar(barIndex: number, config: GapClickConfig): boolean {
  if (!config.enabled) return false;
  const barsOn = Math.max(1, Math.floor(config.barsOn || 1));
  const barsMute = Math.max(1, Math.floor(config.barsMute || 1));
  const cycle = barsOn + barsMute;
  const pos = ((Math.floor(barIndex) % cycle) + cycle) % cycle;
  return pos >= barsOn;
}
