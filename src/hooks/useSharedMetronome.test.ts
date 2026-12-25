import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMetronomeTick, useSharedMetronome } from './useSharedMetronome';
import { stopAllAudioSources } from '../audio/playbackCoordinator';

function installFakeAudioContext(options?: { state?: AudioContextState; rejectResume?: boolean }) {
  const createdOscillators: Array<{
    frequency: { setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];
  const contexts: FakeAudioContext[] = [];
  const closeSpy = vi.fn().mockResolvedValue(undefined);

  class FakeAudioContext {
    currentTime = 0;
    state: AudioContextState = options?.state ?? 'running';
    destination = {};
    resume = options?.rejectResume
      ? vi.fn().mockRejectedValue(new Error('Autoplay blocked'))
      : vi.fn().mockResolvedValue(undefined);
    close = closeSpy;

    constructor() {
      contexts.push(this);
    }

    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      createdOscillators.push(osc);
      return osc;
    }

    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
  }

  (window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
  return { createdOscillators, contexts, closeSpy };
}

describe('useSharedMetronome', () => {
  const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');

  afterEach(() => {
    stopAllAudioSources();
    if (originalAudioContext) {
      Object.defineProperty(window, 'AudioContext', originalAudioContext);
    } else {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    }
    vi.restoreAllMocks();
  });

  // @rule F2-R2
  it('manages shared BPM, nudges, subdivisions, accents, Gap Click, Auto-Ladder, Tap Tempo, and clean unmount disposal', () => {
    const { closeSpy } = installFakeAudioContext();
    const { result, unmount } = renderHook(() => useSharedMetronome(148));

    expect(result.current.bpm).toBe(148);
    expect(result.current.subdivision).toBe('1/4');
    expect(result.current.gapClick.enabled).toBe(false);

    // Rapid nudges accumulate accurately and clamp within bounds
    act(() => {
      result.current.nudgeBpm(-5);
      result.current.nudgeBpm(-1);
    });
    expect(result.current.bpm).toBe(142);

    act(() => {
      result.current.setUserBpm(999);
    });
    expect(result.current.bpm).toBe(300);

    // Subdivision switch preserves accents; cycling step accents & presets update live
    act(() => {
      result.current.setSubdivision('1/8');
      result.current.applyAccentPreset('backbeat');
    });
    expect(result.current.accents).toHaveLength(8);
    expect(result.current.accents[2]).toBe('accent');
    expect(result.current.accents[6]).toBe('accent');

    act(() => {
      result.current.cycleStepAccent(0);
    });
    expect(result.current.accents[0]).toBe('accent');

    // Toggle Gap Click and start/stop playback
    act(() => {
      result.current.toggleGapMode();
      result.current.togglePlay();
    });
    expect(result.current.gapClick.enabled).toBe(true);
    expect(result.current.isPlaying).toBe(true);

    // Tap Tempo updates BPM from interval
    let now = 10_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    act(() => {
      result.current.tapTempo();
      now += 500;
      result.current.tapTempo();
    });
    expect(result.current.bpm).toBe(120);

    act(() => {
      result.current.stop();
    });
    expect(result.current.isPlaying).toBe(false);

    unmount();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  // @rule F2-R2 (guard)
  it('dedupes syncContextBpm on identical syncKey so manual nudges are preserved, and snaps when syncKey or bpm changes', () => {
    installFakeAudioContext();
    const { result } = renderHook(() => useSharedMetronome(120));

    act(() => {
      result.current.syncContextBpm(118, 'sec-1');
    });
    expect(result.current.bpm).toBe(118);

    // Manual nudge should NOT be overwritten by a repeat sync with same (bpm, syncKey)
    act(() => {
      result.current.nudgeBpm(-5);
    });
    expect(result.current.bpm).toBe(113);

    act(() => {
      result.current.syncContextBpm(118, 'sec-1');
    });
    expect(result.current.bpm).toBe(113);

    // Changing syncKey (different section with same BPM) snaps back to 118
    act(() => {
      result.current.syncContextBpm(118, 'sec-2');
    });
    expect(result.current.bpm).toBe(118);

    // Stepping Tempo Ladder (same section, new BPM) snaps to 123
    act(() => {
      result.current.syncContextBpm(123, 'sec-2');
    });
    expect(result.current.bpm).toBe(123);

    // Explicit 1-tap sync (no syncKey) always snaps even after manual nudge
    act(() => {
      result.current.nudgeBpm(-3);
      result.current.syncContextBpm(123);
    });
    expect(result.current.bpm).toBe(123);
  });

  // @rule F2-R2 (guard)
  it('surfaces and clears audio errors when AudioContext is unavailable or resume rejects', async () => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    const { result, unmount } = renderHook(() => useSharedMetronome(120));

    act(() => {
      result.current.togglePlay();
    });
    expect(result.current.isPlaying).toBe(false);
    expect(result.current.audioError).toMatch(/Web Audio API is unavailable/i);

    act(() => {
      result.current.clearAudioError();
    });
    expect(result.current.audioError).toBeNull();
    unmount();

    installFakeAudioContext({ state: 'suspended', rejectResume: true });
    const rejected = renderHook(() => useSharedMetronome(120));
    act(() => {
      rejected.result.current.togglePlay();
    });
    await waitFor(() => {
      expect(rejected.result.current.audioError).toMatch(/Autoplay blocked/i);
    });
    expect(rejected.result.current.isPlaying).toBe(false);
    rejected.unmount();
  });

  // @rule F2-R2 (guard)
  it('locks initial hydration once loaded and isolates beat ticks from host re-renders via subscribeTick', async () => {
    const { contexts } = installFakeAudioContext();
    let hostRenders = 0;

    const { result, rerender } = renderHook(
      ({ initialBpm }: { initialBpm?: number }) => {
        hostRenders += 1;
        return useSharedMetronome(initialBpm);
      },
      { initialProps: { initialBpm: undefined as number | undefined } },
    );

    // Hydrate with no active song (120 BPM fallback), then change initialBpm later -> must NOT hijack tempo/Auto-Ladder
    rerender({ initialBpm: 120 });
    expect(result.current.bpm).toBe(120);
    expect(result.current.autoLadder.maxBpm).toBe(160);

    rerender({ initialBpm: 168 });
    expect(result.current.bpm).toBe(120);
    expect(result.current.autoLadder.maxBpm).toBe(160);

    // Subscribe to ticks separately; ticking updates tick subscriber without re-rendering the host hook
    const tickHook = renderHook(() => useMetronomeTick(result.current));
    act(() => {
      result.current.togglePlay();
    });
    const rendersAfterStart = hostRenders;

    act(() => {
      contexts[0].currentTime = 0.6;
    });
    await waitFor(() => {
      expect(tickHook.result.current).not.toBeNull();
    });
    expect(hostRenders).toBe(rendersAfterStart);
    tickHook.unmount();
  });
});
