import type { DrumHit, DrumPattern, DrumVoice } from '../domain/types';
import { DRUM_VOICES, getStepsPerBeat, getTotalSteps } from '../domain/drumNotation';

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export function isWebAudioSupported(): boolean {
  return getAudioContextCtor() !== null;
}

export interface DrumSynthController {
  start(pattern: DrumPattern, bpm: number, onStep: (stepIndex: number) => void): { ok: boolean; error?: string };
  update(pattern: DrumPattern, bpm: number): void;
  stop(): void;
  dispose(): void;
  isPlaying(): boolean;
}

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.1;

function createNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.floor(sampleRate * 0.6);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function triggerTone(
  ctx: AudioContext,
  time: number,
  startFreq: number,
  endFreq: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, time);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), time + duration);

  gain.gain.setValueAtTime(Math.max(0.0001, gainPeak), time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(time);
  osc.stop(time + duration + 0.01);
}

function triggerNoise(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer | null,
  time: number,
  duration: number,
  gainPeak: number,
  filterType: BiquadFilterType,
  filterFreq: number,
) {
  if (!noiseBuffer || typeof ctx.createBufferSource !== 'function') return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.0001, gainPeak), time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  if (typeof ctx.createBiquadFilter === 'function') {
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, time);
    src.connect(filter);
    filter.connect(gain);
  } else {
    src.connect(gain);
  }

  gain.connect(ctx.destination);
  src.start(time);
  src.stop(time + duration + 0.01);
}

function triggerVoice(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer | null,
  voice: DrumVoice,
  hit: DrumHit,
  time: number,
) {
  switch (voice) {
    case 'kick':
      triggerTone(ctx, time, 145, 42, 0.14, 0.9, 'sine');
      triggerTone(ctx, time, 95, 36, 0.06, 0.35, 'triangle');
      break;
    case 'snare': {
      const level = hit === 'accent' ? 0.85 : hit === 'ghost' ? 0.2 : 0.55;
      triggerTone(ctx, time, 210, 125, 0.09, level * 0.6, 'triangle');
      triggerNoise(ctx, noiseBuffer, time, hit === 'ghost' ? 0.06 : 0.14, level, 'highpass', 1400);
      break;
    }
    case 'hihat': {
      const isOpen = hit === 'open';
      triggerNoise(
        ctx,
        noiseBuffer,
        time,
        isOpen ? 0.28 : 0.055,
        isOpen ? 0.35 : 0.28,
        'highpass',
        6800,
      );
      break;
    }
    case 'crash':
      triggerNoise(ctx, noiseBuffer, time, 0.52, 0.42, 'highpass', 3800);
      triggerTone(ctx, time, 620, 480, 0.18, 0.08, 'square');
      break;
    case 'ride':
      triggerNoise(ctx, noiseBuffer, time, 0.22, 0.22, 'bandpass', 5600);
      triggerTone(ctx, time, 2950, 2900, 0.24, 0.1, 'sine');
      break;
    case 'highTom':
      triggerTone(ctx, time, 230, 145, 0.16, 0.65, 'sine');
      break;
    case 'midTom':
      triggerTone(ctx, time, 175, 105, 0.18, 0.65, 'sine');
      break;
    case 'floorTom':
      triggerTone(ctx, time, 125, 65, 0.22, 0.72, 'sine');
      break;
  }
}

export function createDrumSynth(): DrumSynthController {
  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let playing = false;
  let intervalId: number | null = null;
  let nextStepTime = 0;
  let currentStep = 0;
  let activePattern: DrumPattern | null = null;
  let activeBpm = 120;
  let stepCallback: ((stepIndex: number) => void) | null = null;
  const visualTimers = new Set<number>();

  function clearVisualTimers() {
    for (const timerId of visualTimers) {
      window.clearTimeout(timerId);
    }
    visualTimers.clear();
  }

  function schedule() {
    if (!playing || !ctx || !activePattern) return;

    const totalSteps = getTotalSteps(activePattern.bars, activePattern.subdivision);
    const stepsPerBeat = getStepsPerBeat(activePattern.subdivision);
    const stepDuration = 60 / Math.max(30, Math.min(300, activeBpm)) / stepsPerBeat;

    // Catch up cleanly if the tab was backgrounded
    if (nextStepTime < ctx.currentTime - 0.15) {
      nextStepTime = ctx.currentTime + 0.02;
    }

    while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      const stepToPlay = currentStep % totalSteps;
      const playAt = nextStepTime;

      for (const spec of DRUM_VOICES) {
        const hit = activePattern.rows[spec.id]?.[stepToPlay] ?? null;
        if (hit) {
          triggerVoice(ctx, noiseBuffer, spec.id, hit, playAt);
        }
      }

      const delayMs = Math.max(0, Math.round((playAt - ctx.currentTime) * 1000));
      const cb = stepCallback;
      if (cb) {
        if (delayMs <= 4) {
          cb(stepToPlay);
        } else {
          const timerId = window.setTimeout(() => {
            visualTimers.delete(timerId);
            if (playing) cb(stepToPlay);
          }, delayMs);
          visualTimers.add(timerId);
        }
      }

      nextStepTime += stepDuration;
      currentStep = (stepToPlay + 1) % totalSteps;
    }
  }

  function stop() {
    playing = false;
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    clearVisualTimers();
    stepCallback = null;
  }

  return {
    start(pattern, bpm, onStep) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) {
        return { ok: false, error: 'Web Audio API is unavailable in this browser.' };
      }

      try {
        if (!ctx) {
          ctx = new Ctor();
          noiseBuffer = createNoiseBuffer(ctx);
        }
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          void ctx.resume();
        }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to start Web Audio synth.',
        };
      }

      stop();
      activePattern = pattern;
      activeBpm = bpm;
      stepCallback = onStep;
      currentStep = 0;
      nextStepTime = ctx.currentTime + 0.02;
      playing = true;

      schedule();
      intervalId = window.setInterval(schedule, LOOKAHEAD_MS);
      return { ok: true };
    },

    update(pattern, bpm) {
      activePattern = pattern;
      activeBpm = bpm;
    },

    stop,

    dispose() {
      stop();
      if (ctx && typeof ctx.close === 'function') {
        void ctx.close().catch(() => {
          // Ignore close errors during teardown
        });
      }
      ctx = null;
      noiseBuffer = null;
    },

    isPlaying() {
      return playing;
    },
  };
}
