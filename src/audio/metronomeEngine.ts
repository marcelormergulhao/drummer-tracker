/** Web Audio lookahead metronome engine supporting multi-meter bars, subdivisions, accents, Auto-Ladder, and Gap Click. */
import type { TimeSignature } from '../domain/types';
import { DEFAULT_TIME_SIGNATURE, resolveTimeSignature } from '../domain/drumNotation';
import {
  clampMetronomeBpm,
  computeAutoLadderBpm,
  getMetronomeBeatsPerBar,
  getMetronomeStepDurationSec,
  getMetronomeStepsPerBeat,
  isGapClickMutedBar,
  normalizeMetronomeSubdivision,
  resolveStepClickVoice,
  type AutoLadderConfig,
  type GapClickConfig,
  type MetronomeAccentLevel,
  type MetronomeSubdivision,
} from '../domain/metronome';
import { claimAudioSource, releaseAudioSource } from './playbackCoordinator';

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export interface MetronomeConfig {
  bpm: number;
  timeSignature?: TimeSignature;
  subdivision: MetronomeSubdivision;
  autoLadder: AutoLadderConfig;
  gapClick: GapClickConfig;
  accents?: MetronomeAccentLevel[];
}

export interface MetronomeTick {
  beat: number; // 1..beatsPerBar
  subIndex: number; // 0..stepsPerBeat-1
  barIndex: number; // 0-based bar counter
  isMutedBar: boolean;
  bpm: number;
  accentLevel: MetronomeAccentLevel;
}

export interface MetronomeCallbacks {
  onTick?: (tick: MetronomeTick) => void;
  onBpmChange?: (bpm: number) => void;
  onStop?: () => void;
  onError?: (message: string) => void;
}

export interface MetronomeEngine {
  start(config: MetronomeConfig, callbacks?: MetronomeCallbacks): { ok: boolean; error?: string };
  update(partial: Partial<MetronomeConfig>): void;
  stop(): void;
  dispose(): void;
  isPlaying(): boolean;
}

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.1;

function triggerClick(
  ctx: AudioContext,
  output: AudioNode,
  time: number,
  freq: number,
  gainPeak: number,
  duration: number,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, time);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.65), time + duration);

  gain.gain.setValueAtTime(Math.max(0.0001, gainPeak), time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  osc.connect(gain);
  gain.connect(output);
  osc.start(time);
  osc.stop(time + duration + 0.01);
}

export function createMetronomeEngine(): MetronomeEngine {
  let ctx: AudioContext | null = null;
  let sessionGain: GainNode | null = null;
  let sessionToken = 0;
  let playing = false;
  let intervalId: number | null = null;
  let nextStepTime = 0;
  let beatIndex = 0;
  let subIndex = 0;
  let barIndex = 0;
  let lastReportedBpm = 120;
  let activeConfig: MetronomeConfig = {
    bpm: 120,
    timeSignature: DEFAULT_TIME_SIGNATURE,
    subdivision: '1/4',
    autoLadder: { enabled: false, stepBpm: 5, everyBars: 4, maxBpm: 160 },
    gapClick: { enabled: false, barsOn: 3, barsMute: 1 },
  };
  let callbacks: MetronomeCallbacks = {};
  const visualTimers = new Set<number>();

  function clearVisualTimers() {
    for (const timerId of visualTimers) {
      window.clearTimeout(timerId);
    }
    visualTimers.clear();
  }

  function silenceSessionGain() {
    if (!sessionGain) return;
    const gainToClose = sessionGain;
    sessionGain = null;
    try {
      if (ctx) {
        if (typeof gainToClose.gain.cancelScheduledValues === 'function') {
          gainToClose.gain.cancelScheduledValues(ctx.currentTime);
        }
        gainToClose.gain.setValueAtTime(0, ctx.currentTime);
      }
      if (typeof gainToClose.disconnect === 'function') {
        gainToClose.disconnect();
      }
    } catch {
      // Ignore audio graph disconnect errors during stop/teardown
    }
  }

  function stopInternal(notifyStop: boolean) {
    const onStopCb = notifyStop ? callbacks.onStop : undefined;
    sessionToken += 1;
    playing = false;
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    clearVisualTimers();
    silenceSessionGain();
    releaseAudioSource('metronome', stopFromCoordinator);
    callbacks = {};
    onStopCb?.();
  }

  function stopFromCoordinator() {
    if (!playing) return;
    stopInternal(true);
  }

  function schedule() {
    if (!playing || !ctx || !sessionGain) return;

    // Catch up cleanly if the tab was backgrounded
    if (nextStepTime < ctx.currentTime - 0.15) {
      nextStepTime = ctx.currentTime + 0.02;
    }

    while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      const timeSignature = resolveTimeSignature(activeConfig.timeSignature);
      const beatsPerBar = getMetronomeBeatsPerBar(timeSignature);
      const effectiveSub = normalizeMetronomeSubdivision(activeConfig.subdivision, timeSignature);
      const stepsPerBeat = getMetronomeStepsPerBeat(effectiveSub, timeSignature);
      if (subIndex >= stepsPerBeat) {
        subIndex = 0;
        beatIndex += 1;
      }
      if (beatIndex >= beatsPerBar) {
        beatIndex = 0;
        barIndex += 1;
        const wrappedBpm = computeAutoLadderBpm(activeConfig.bpm, barIndex, activeConfig.autoLadder);
        if (wrappedBpm !== activeConfig.bpm) {
          activeConfig = { ...activeConfig, bpm: wrappedBpm };
        }
      }

      const currentBeat = beatIndex;
      const currentSub = subIndex;
      const currentBar = barIndex;
      const currentBpm = clampMetronomeBpm(activeConfig.bpm);
      const isMutedBar = isGapClickMutedBar(currentBar, activeConfig.gapClick);
      const playAt = nextStepTime;

      const globalStep = currentBeat * stepsPerBeat + currentSub;
      const accentLevel: MetronomeAccentLevel =
        activeConfig.accents?.[globalStep] ??
        (currentSub === 0 && currentBeat === 0 ? 'accent' : 'normal');

      if (!isMutedBar) {
        const voice = resolveStepClickVoice(accentLevel, currentSub === 0);
        if (voice) {
          triggerClick(ctx, sessionGain, playAt, voice.freq, voice.gain, voice.duration);
        }
      }

      const tickPayload: MetronomeTick = {
        beat: currentBeat + 1,
        subIndex: currentSub,
        barIndex: currentBar,
        isMutedBar,
        bpm: currentBpm,
        accentLevel,
      };

      const delayMs = Math.max(0, Math.round((playAt - ctx.currentTime) * 1000));
      const tickCb = callbacks.onTick;
      const bpmCb = callbacks.onBpmChange;
      const emitVisual = () => {
        tickCb?.(tickPayload);
        if (tickPayload.bpm !== lastReportedBpm) {
          lastReportedBpm = tickPayload.bpm;
          bpmCb?.(tickPayload.bpm);
        }
      };

      if (tickCb || bpmCb) {
        if (delayMs <= 4) {
          emitVisual();
        } else {
          const timerId = window.setTimeout(() => {
            visualTimers.delete(timerId);
            if (playing) emitVisual();
          }, delayMs);
          visualTimers.add(timerId);
        }
      }

      const stepDuration = getMetronomeStepDurationSec(currentBpm, effectiveSub, timeSignature);
      nextStepTime += stepDuration;

      subIndex += 1;
      if (subIndex >= stepsPerBeat) {
        subIndex = 0;
        beatIndex += 1;
        if (beatIndex >= beatsPerBar) {
          beatIndex = 0;
          barIndex += 1;

          const steppedBpm = computeAutoLadderBpm(currentBpm, barIndex, activeConfig.autoLadder);
          if (steppedBpm !== currentBpm) {
            activeConfig = { ...activeConfig, bpm: steppedBpm };
          }
        }
      }
    }
  }

  function beginScheduling(token: number) {
    if (!ctx || !playing || token !== sessionToken) return;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1, ctx.currentTime);
    masterGain.connect(ctx.destination);
    sessionGain = masterGain;

    beatIndex = 0;
    subIndex = 0;
    barIndex = 0;
    nextStepTime = ctx.currentTime + 0.02;
    schedule();
    intervalId = window.setInterval(schedule, LOOKAHEAD_MS);
  }

  return {
    start(config, nextCallbacks = {}) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) {
        return { ok: false, error: 'Web Audio API is unavailable in this browser.' };
      }

      try {
        if (!ctx || ctx.state === 'closed') {
          ctx = new Ctor();
        }
      } catch (err) {
        ctx = null;
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to start Web Audio metronome.',
        };
      }

      stopInternal(false);
      const token = sessionToken;
      activeConfig = {
        bpm: clampMetronomeBpm(config.bpm),
        timeSignature: resolveTimeSignature(config.timeSignature),
        subdivision: config.subdivision,
        autoLadder: { ...config.autoLadder },
        gapClick: { ...config.gapClick },
        accents: config.accents ? [...config.accents] : undefined,
      };
      lastReportedBpm = activeConfig.bpm;
      callbacks = nextCallbacks;
      playing = true;
      claimAudioSource('metronome', stopFromCoordinator);

      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void Promise.resolve(ctx.resume()).then(
          () => beginScheduling(token),
          (err) => {
            if (token !== sessionToken) return;
            const errCb = callbacks.onError;
            stopInternal(false);
            errCb?.(err instanceof Error ? err.message : 'Audio playback was blocked by the browser.');
          },
        );
      } else {
        beginScheduling(token);
      }

      return { ok: true };
    },

    update(partial) {
      const next: MetronomeConfig = { ...activeConfig };
      if (partial.bpm !== undefined) {
        const nextBpm = clampMetronomeBpm(partial.bpm);
        next.bpm = nextBpm;
        lastReportedBpm = nextBpm;
      }
      if (partial.timeSignature !== undefined) {
        next.timeSignature = resolveTimeSignature(partial.timeSignature);
      }
      if (partial.subdivision !== undefined) {
        next.subdivision = partial.subdivision;
      }
      if (partial.autoLadder !== undefined) {
        next.autoLadder = { ...partial.autoLadder };
      }
      if (partial.gapClick !== undefined) {
        next.gapClick = { ...partial.gapClick };
      }
      if (partial.accents !== undefined) {
        next.accents = [...partial.accents];
      }
      activeConfig = next;
    },

    stop() {
      stopInternal(false);
    },

    dispose() {
      stopInternal(false);
      if (ctx && typeof ctx.close === 'function') {
        void Promise.resolve(ctx.close()).catch(() => {
          // Ignore close errors during teardown
        });
      }
      ctx = null;
    },

    isPlaying() {
      return playing;
    },
  };
}
