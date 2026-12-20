import { describe, expect, it, vi } from 'vitest';
import {
  computeAutoLadderBpm,
  getMetronomeStepsPerBeat,
  isGapClickMutedBar,
  recordTapTempo,
} from './metronome';
import {
  claimAudioSource,
  getActiveAudioSource,
  releaseAudioSource,
  stopAllAudioSources,
} from '../audio/playbackCoordinator';

describe('Pure Domain: Metronome Math', () => {
  it('maps subdivisions to exact steps per beat', () => {
    expect(getMetronomeStepsPerBeat('1/4')).toBe(1);
    expect(getMetronomeStepsPerBeat('1/8')).toBe(2);
    expect(getMetronomeStepsPerBeat('1/16')).toBe(4);
    expect(getMetronomeStepsPerBeat('triplet')).toBe(3);
  });

  // @rule F2-R2 (guard)
  it('computes Tap Tempo from averaged intervals, clamps to [30, 300], and resets after idle pause > 2.5s', () => {
    // First tap has no BPM yet
    const tap1 = recordTapTempo([], 1000);
    expect(tap1).toEqual({ timestamps: [1000], bpm: null });

    // Second tap 500ms later -> 120 BPM
    const tap2 = recordTapTempo(tap1.timestamps, 1500);
    expect(tap2.bpm).toBe(120);
    expect(tap2.timestamps).toEqual([1000, 1500]);

    // Third tap 500ms later -> still 120 BPM
    const tap3 = recordTapTempo(tap2.timestamps, 2000);
    expect(tap3.bpm).toBe(120);

    // Slightly faster taps average smoothly: [1000, 1500, 2000, 2400] -> avg = 1400 / 3 = 466.67ms -> 129 BPM
    const tap4 = recordTapTempo(tap3.timestamps, 2400);
    expect(tap4.bpm).toBe(129);

    // Idle gap > 2500ms resets history cleanly
    const afterIdle = recordTapTempo(tap4.timestamps, 5200);
    expect(afterIdle).toEqual({ timestamps: [5200], bpm: null });

    // Clamping high: 100ms apart (600 BPM) clamps to 300 BPM
    const fast = recordTapTempo([1000], 1100);
    expect(fast.bpm).toBe(300);

    // Clamping low: 2400ms apart (25 BPM, within 2500ms gap) clamps to 30 BPM
    const slow = recordTapTempo([1000], 3400);
    expect(slow.bpm).toBe(30);

    // Respects maxTaps sliding window (keeps most recent 4 taps when maxTaps=4)
    let stamps: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      stamps = recordTapTempo(stamps, 1000 + i * 400, 2500, 4).timestamps;
    }
    expect(stamps).toEqual([1800, 2200, 2600, 3000]);
  });

  // @rule F2-R2 (guard)
  it('steps BPM via Auto-Ladder every N completed bars and respects maxBpm & 300 BPM cap', () => {
    const cfg = { enabled: true, stepBpm: 5, everyBars: 4, maxBpm: 140 };

    // Disabled never changes BPM
    expect(computeAutoLadderBpm(120, 4, { ...cfg, enabled: false })).toBe(120);

    // Bar 0 and non-multiples stay at current BPM
    expect(computeAutoLadderBpm(120, 0, cfg)).toBe(120);
    expect(computeAutoLadderBpm(120, 3, cfg)).toBe(120);

    // Multiples of everyBars step up by +stepBpm
    expect(computeAutoLadderBpm(120, 4, cfg)).toBe(125);
    expect(computeAutoLadderBpm(125, 8, cfg)).toBe(130);

    // Clamps to maxBpm
    expect(computeAutoLadderBpm(138, 12, cfg)).toBe(140);
    expect(computeAutoLadderBpm(140, 16, cfg)).toBe(140);

    // Never drops tempo downward if currentBpm is already above maxBpm
    expect(computeAutoLadderBpm(200, 4, { enabled: true, stepBpm: 5, everyBars: 4, maxBpm: 168 })).toBe(200);

    // Never exceeds global 300 BPM ceiling even if maxBpm > 300
    expect(computeAutoLadderBpm(298, 4, { enabled: true, stepBpm: 10, everyBars: 2, maxBpm: 350 })).toBe(300);
  });

  // @rule F2-R2 (guard)
  it('alternates Gap Click ON and MUTE bars accurately across cycles', () => {
    // Disabled is never muted
    expect(isGapClickMutedBar(0, { enabled: false, barsOn: 2, barsMute: 1 })).toBe(false);
    expect(isGapClickMutedBar(2, { enabled: false, barsOn: 2, barsMute: 1 })).toBe(false);

    // 3 bars ON, 1 bar MUTE: 0,1,2 ON -> 3 MUTE -> 4,5,6 ON -> 7 MUTE
    const threeOnOneMute = { enabled: true, barsOn: 3, barsMute: 1 };
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((bar) => isGapClickMutedBar(bar, threeOnOneMute))).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      true,
    ]);

    // 2 bars ON, 2 bars MUTE
    const twoOnTwoMute = { enabled: true, barsOn: 2, barsMute: 2 };
    expect([0, 1, 2, 3, 4, 5].map((bar) => isGapClickMutedBar(bar, twoOnTwoMute))).toEqual([
      false,
      false,
      true,
      true,
      false,
      false,
    ]);

    // Clamps invalid 0 values safely to >= 1
    expect(isGapClickMutedBar(0, { enabled: true, barsOn: 0, barsMute: 0 })).toBe(false);
    expect(isGapClickMutedBar(1, { enabled: true, barsOn: 0, barsMute: 0 })).toBe(true);
  });
});

describe('Audio Playback Coordinator: Mutual Hand-Off', () => {
  // @rule F2-R1 (guard)
  it('auto-stops the previous active source across YouTube <-> Metronome <-> Drum Synth', () => {
    stopAllAudioSources();

    const stopYouTube = vi.fn(() => releaseAudioSource('youtube', stopYouTube));
    const stopMetronome = vi.fn(() => releaseAudioSource('metronome', stopMetronome));
    const stopSynth = vi.fn(() => releaseAudioSource('drum-synth', stopSynth));

    claimAudioSource('youtube', stopYouTube);
    expect(getActiveAudioSource()).toBe('youtube');

    // Starting Metronome pauses YouTube and keeps Metronome claimed
    claimAudioSource('metronome', stopMetronome);
    expect(stopYouTube).toHaveBeenCalledTimes(1);
    expect(getActiveAudioSource()).toBe('metronome');

    // Starting Drum Synth stops Metronome
    claimAudioSource('drum-synth', stopSynth);
    expect(stopMetronome).toHaveBeenCalledTimes(1);
    expect(getActiveAudioSource()).toBe('drum-synth');

    // YouTube resuming stops Drum Synth
    claimAudioSource('youtube', stopYouTube);
    expect(stopSynth).toHaveBeenCalledTimes(1);
    expect(getActiveAudioSource()).toBe('youtube');

    // Releasing another source does not disturb the active source
    releaseAudioSource('metronome', stopMetronome);
    expect(getActiveAudioSource()).toBe('youtube');

    // Releasing active source clears it
    releaseAudioSource('youtube', stopYouTube);
    expect(getActiveAudioSource()).toBeNull();
  });

  // @rule F2-R1 (guard)
  it('isolates exceptions thrown by a broken stop callback so new sources still claim cleanly', () => {
    stopAllAudioSources();

    const brokenStop = vi.fn(() => {
      throw new Error('YouTube iframe detached');
    });
    const stopMetronome = vi.fn();

    claimAudioSource('youtube', brokenStop);
    expect(() => claimAudioSource('metronome', stopMetronome)).not.toThrow();
    expect(brokenStop).toHaveBeenCalledTimes(1);
    expect(getActiveAudioSource()).toBe('metronome');

    stopAllAudioSources();
    expect(stopMetronome).toHaveBeenCalledTimes(1);
    expect(getActiveAudioSource()).toBeNull();
  });
});
