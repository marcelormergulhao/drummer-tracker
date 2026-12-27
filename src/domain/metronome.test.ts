import { describe, expect, it, vi } from 'vitest';
import {
  computeAutoLadderBpm,
  createAccentPresetPattern,
  createBackbeatAccentPattern,
  createDefaultAccentPattern,
  cycleAccentLevel,
  getMetronomeBeatsPerBar,
  getMetronomeStepDurationSec,
  getMetronomeStepLabels,
  getMetronomeStepsPerBeat,
  isGapClickMutedBar,
  normalizeMetronomeSubdivision,
  recordTapTempo,
  resizeAccentPattern,
  resolveStepClickVoice,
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

  // @rule F2-R2 (guard)
  it('creates, cycles, resizes, and resolves audio click voices for configurable beat and subdivision accents', () => {
    expect(createDefaultAccentPattern('1/4')).toEqual(['accent', 'normal', 'normal', 'normal']);
    expect(createBackbeatAccentPattern('1/4')).toEqual(['normal', 'accent', 'normal', 'accent']);
    expect(getMetronomeStepLabels('1/8')).toEqual(['1', '&', '2', '&', '3', '&', '4', '&']);
    expect(getMetronomeStepLabels('1/16')).toHaveLength(16);
    expect(getMetronomeStepLabels('triplet')).toHaveLength(12);

    expect(cycleAccentLevel('normal')).toBe('accent');
    expect(cycleAccentLevel('accent')).toBe('mute');
    expect(cycleAccentLevel('mute')).toBe('normal');

    // Resizing 1/8 -> 1/16 preserves both main beats AND aligned '&' accents
    const eighthPattern = createDefaultAccentPattern('1/8');
    eighthPattern[0] = 'mute';
    eighthPattern[1] = 'accent'; // '&' of 1
    eighthPattern[2] = 'accent'; // beat 2
    const sixteenthPattern = resizeAccentPattern(eighthPattern, '1/8', '1/16');
    expect(sixteenthPattern).toHaveLength(16);
    expect(sixteenthPattern[0]).toBe('mute'); // Beat 1 preserved
    expect(sixteenthPattern[2]).toBe('accent'); // '&' of 1 preserved
    expect(sixteenthPattern[4]).toBe('accent'); // Beat 2 preserved

    // Resizing 1/16 -> triplet preserves main beat accents cleanly
    const tripletPattern = resizeAccentPattern(sixteenthPattern, '1/16', 'triplet');
    expect(tripletPattern).toHaveLength(12);
    expect(tripletPattern[0]).toBe('mute');
    expect(tripletPattern[3]).toBe('accent');

    // Audio voice mapping
    expect(resolveStepClickVoice('accent', false)?.freq).toBe(1200);
    expect(resolveStepClickVoice('normal', true)?.freq).toBe(850);
    expect(resolveStepClickVoice('normal', false)?.freq).toBe(620);
    expect(resolveStepClickVoice('mute', true)).toBeNull();
  });

  // @rule F2-R2 (guard)
  it('computes multi-meter beat counts, quarter-note BPM step durations, subdivision normalization, labels, and presets for 3/4, 6/8, 5/4, 7/8, and 12/8', () => {
    expect(getMetronomeBeatsPerBar('3/4')).toBe(3);
    expect(getMetronomeBeatsPerBar('4/4')).toBe(4);
    expect(getMetronomeBeatsPerBar('5/4')).toBe(5);
    expect(getMetronomeBeatsPerBar('6/8')).toBe(6);
    expect(getMetronomeBeatsPerBar('7/8')).toBe(7);
    expect(getMetronomeBeatsPerBar('12/8')).toBe(4); // 4 compound dotted-quarter pads

    // Subdivision normalization across /4, 6/8, 7/8, and 12/8
    expect(normalizeMetronomeSubdivision('1/4', '6/8')).toBe('1/8');
    expect(normalizeMetronomeSubdivision('1/16', '6/8')).toBe('1/16');
    expect(normalizeMetronomeSubdivision('triplet', '7/8')).toBe('1/8');
    expect(normalizeMetronomeSubdivision('1/4', '12/8')).toBe('1/8');
    expect(normalizeMetronomeSubdivision('1/4.', '12/8')).toBe('1/4.');
    expect(normalizeMetronomeSubdivision('1/4.', '4/4')).toBe('1/4');

    // Quarter-note BPM parity at 120 BPM (quarter = 0.5s, eighth = 0.25s, 16th = 0.125s, dotted quarter = 0.75s)
    expect(getMetronomeStepDurationSec(120, '1/4', '3/4')).toBeCloseTo(0.5, 6);
    expect(getMetronomeStepDurationSec(120, '1/8', '6/8')).toBeCloseTo(0.25, 6);
    expect(getMetronomeStepDurationSec(120, '1/16', '6/8')).toBeCloseTo(0.125, 6);
    expect(getMetronomeStepDurationSec(120, '1/8', '7/8')).toBeCloseTo(0.25, 6);
    expect(getMetronomeStepDurationSec(120, '1/4.', '12/8')).toBeCloseTo(0.75, 6);
    expect(getMetronomeStepDurationSec(120, '1/8', '12/8')).toBeCloseTo(0.25, 6);
    expect(getMetronomeStepDurationSec(120, '1/16', '12/8')).toBeCloseTo(0.125, 6);

    // Labels for /8 meters
    expect(getMetronomeStepLabels('1/8', '6/8')).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(getMetronomeStepLabels('1/16', '7/8')).toHaveLength(14);
    expect(getMetronomeStepLabels('1/4.', '12/8')).toEqual(['1', '2', '3', '4']);
    expect(getMetronomeStepLabels('1/8', '12/8')).toEqual([
      '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12',
    ]);
    expect(getMetronomeStepLabels('1/16', '12/8')).toHaveLength(24);

    // Meter-aware accent presets
    expect(createAccentPresetPattern('2-3', '1/4', '3/4')).toEqual(['normal', 'accent', 'accent']);
    expect(createAccentPresetPattern('3-2', '1/4', '5/4')).toEqual([
      'accent', 'normal', 'normal', 'accent', 'normal',
    ]);
    expect(createAccentPresetPattern('1-4', '1/8', '6/8')).toEqual([
      'accent', 'normal', 'normal', 'accent', 'normal', 'normal',
    ]);
    expect(createAccentPresetPattern('2-2-3', '1/8', '7/8')).toEqual([
      'accent', 'normal', 'accent', 'normal', 'accent', 'normal', 'normal',
    ]);
    expect(createAccentPresetPattern('3-2-2', '1/8', '7/8')).toEqual([
      'accent', 'normal', 'normal', 'accent', 'normal', 'accent', 'normal',
    ]);
    const twelveEightAll = createAccentPresetPattern('all-pulses', '1/8', '12/8');
    expect(twelveEightAll).toHaveLength(12);
    expect([0, 3, 6, 9].every((i) => twelveEightAll[i] === 'accent')).toBe(true);

    // Resizing 1/8 -> 1/16 in 12/8 preserves compound beat accents
    const twelveEight16 = resizeAccentPattern(twelveEightAll, '1/8', '1/16', '12/8');
    expect(twelveEight16).toHaveLength(24);
    expect([0, 6, 12, 18].every((i) => twelveEight16[i] === 'accent')).toBe(true);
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
