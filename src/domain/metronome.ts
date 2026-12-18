export type MetronomeSubdivision = '1/4' | '1/8' | '1/16' | 'triplet';

export const MIN_METRONOME_BPM = 30;
export const MAX_METRONOME_BPM = 300;
export const METRONOME_BEATS_PER_BAR = 4;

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

export function getMetronomeStepsPerBeat(subdivision: MetronomeSubdivision): number {
  switch (subdivision) {
    case '1/4':
      return 1;
    case '1/8':
      return 2;
    case '1/16':
      return 4;
    case 'triplet':
      return 3;
  }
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
