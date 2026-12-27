/** Web Audio drum kit lookahead synthesizer synced with multi-meter DrumPattern step timing and playbackCoordinator. */
import type { DrumHit, DrumPattern, DrumVoice } from '../domain/types';
import {
  DRUM_VOICES,
  getPatternStepDurationSec,
  getTotalSteps,
  normalizePatternSubdivision,
  resolveTimeSignature,
} from '../domain/drumNotation';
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

export interface DrumSynthController {
  start(
    pattern: DrumPattern,
    bpm: number,
    onStep: (stepIndex: number) => void,
    onError?: (message: string) => void,
    onStop?: () => void,
  ): { ok: boolean; error?: string };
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
  output: AudioNode,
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
  gain.connect(output);
  osc.start(time);
  osc.stop(time + duration + 0.01);
}

function triggerNoise(
  ctx: AudioContext,
  output: AudioNode,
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

  gain.connect(output);
  src.start(time);
  src.stop(time + duration + 0.01);
}

function triggerVoice(
  ctx: AudioContext,
  output: AudioNode,
  noiseBuffer: AudioBuffer | null,
  voice: DrumVoice,
  hit: DrumHit,
  time: number,
) {
  switch (voice) {
    case 'kick':
      triggerTone(ctx, output, time, 145, 42, 0.14, 0.9, 'sine');
      triggerTone(ctx, output, time, 95, 36, 0.06, 0.35, 'triangle');
      break;
    case 'snare': {
      const level = hit === 'accent' ? 0.85 : hit === 'ghost' ? 0.2 : 0.55;
      triggerTone(ctx, output, time, 210, 125, 0.09, level * 0.6, 'triangle');
      triggerNoise(ctx, output, noiseBuffer, time, hit === 'ghost' ? 0.06 : 0.14, level, 'highpass', 1400);
      break;
    }
    case 'hihat': {
      const isOpen = hit === 'open';
      triggerNoise(
        ctx,
        output,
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
      triggerNoise(ctx, output, noiseBuffer, time, 0.52, 0.42, 'highpass', 3800);
      triggerTone(ctx, output, time, 620, 480, 0.18, 0.08, 'square');
      break;
    case 'ride':
      triggerNoise(ctx, output, noiseBuffer, time, 0.22, 0.22, 'bandpass', 5600);
      triggerTone(ctx, output, time, 2950, 2900, 0.24, 0.1, 'sine');
      break;
    case 'highTom':
      triggerTone(ctx, output, time, 230, 145, 0.16, 0.65, 'sine');
      break;
    case 'midTom':
      triggerTone(ctx, output, time, 175, 105, 0.18, 0.65, 'sine');
      break;
    case 'floorTom':
      triggerTone(ctx, output, time, 125, 65, 0.22, 0.72, 'sine');
      break;
  }
}

export function createDrumSynth(): DrumSynthController {
  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let sessionGain: GainNode | null = null;
  let sessionToken = 0;
  let playing = false;
  let intervalId: number | null = null;
  let nextStepTime = 0;
  let currentStep = 0;
  let activePattern: DrumPattern | null = null;
  let activeBpm = 120;
  let stepCallback: ((stepIndex: number) => void) | null = null;
  let stopCallback: (() => void) | null = null;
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

  function schedule() {
    if (!playing || !ctx || !activePattern || !sessionGain) return;

    const timeSignature = resolveTimeSignature(activePattern.timeSignature);
    const effectiveSub = normalizePatternSubdivision(activePattern.subdivision, timeSignature);
    const totalSteps = getTotalSteps(activePattern.bars, effectiveSub, timeSignature);
    const stepDuration = getPatternStepDurationSec(activeBpm, effectiveSub, timeSignature);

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
          triggerVoice(ctx, sessionGain, noiseBuffer, spec.id, hit, playAt);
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

  function stopInternal(notifyStop: boolean) {
    const onStopCb = notifyStop ? stopCallback : null;
    sessionToken += 1;
    playing = false;
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    clearVisualTimers();
    silenceSessionGain();
    releaseAudioSource('drum-synth', stopFromCoordinator);
    stepCallback = null;
    stopCallback = null;
    onStopCb?.();
  }

  function stopFromCoordinator() {
    if (!playing) return;
    stopInternal(true);
  }

  function stop() {
    stopInternal(false);
  }

  function beginScheduling(token: number) {
    if (!ctx || !playing || token !== sessionToken) return;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1, ctx.currentTime);
    masterGain.connect(ctx.destination);
    sessionGain = masterGain;

    currentStep = 0;
    nextStepTime = ctx.currentTime + 0.02;
    schedule();
    intervalId = window.setInterval(schedule, LOOKAHEAD_MS);
  }

  return {
    start(pattern, bpm, onStep, onError, onStop) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) {
        return { ok: false, error: 'Web Audio API is unavailable in this browser.' };
      }

      let createdCtx: AudioContext | null = null;
      try {
        if (!ctx) {
          createdCtx = new Ctor();
          const builtNoise = createNoiseBuffer(createdCtx);
          ctx = createdCtx;
          noiseBuffer = builtNoise;
        }
      } catch (err) {
        if (createdCtx && typeof createdCtx.close === 'function') {
          void createdCtx.close().catch(() => {});
        }
        ctx = null;
        noiseBuffer = null;
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to start Web Audio synth.',
        };
      }

      stop();
      const token = sessionToken;
      activePattern = pattern;
      activeBpm = bpm;
      stepCallback = onStep;
      stopCallback = onStop ?? null;
      playing = true;
      claimAudioSource('drum-synth', stopFromCoordinator);

      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void Promise.resolve(ctx.resume()).then(
          () => beginScheduling(token),
          (err) => {
            if (token !== sessionToken) return;
            stop();
            onError?.(err instanceof Error ? err.message : 'Audio playback was blocked by the browser.');
          },
        );
      } else {
        beginScheduling(token);
      }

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
