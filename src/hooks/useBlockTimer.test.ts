import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { playSoftChime, resetChimeAudioContextForTests } from '../audio/chime';
import { formatTimerSeconds, useBlockTimer } from './useBlockTimer';

describe('useBlockTimer & playSoftChime', () => {
  const originalAudioContext = window.AudioContext;

  beforeEach(() => {
    vi.useFakeTimers();
    resetChimeAudioContextForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetChimeAudioContextForTests();
    if (originalAudioContext) {
      window.AudioContext = originalAudioContext;
    } else {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    }
  });

  it('formats countdown seconds as MM:SS', () => {
    expect(formatTimerSeconds(300)).toBe('05:00');
    expect(formatTimerSeconds(900)).toBe('15:00');
    expect(formatTimerSeconds(65)).toBe('01:05');
    expect(formatTimerSeconds(0)).toBe('00:00');
  });

  it('does not throw when AudioContext is unavailable', () => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    expect(() => playSoftChime()).not.toThrow();
  });

  // @rule F3-R2 (guard)
  it('counts down using wall-clock time, supports pause/reset, and chimes once on completion', () => {
    const startOsc = vi.fn();
    const stopOsc = vi.fn();
    const createOscillator = vi.fn(() => ({
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: startOsc,
      stop: stopOsc,
      onended: null as (() => void) | null,
    }));
    const createGain = vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));

    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      createOscillator = createOscillator;
      createGain = createGain;
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
    }

    window.AudioContext = MockAudioContext as unknown as typeof AudioContext;

    const { result } = renderHook(() => useBlockTimer(5));
    expect(result.current.running).toBe(false);
    expect(result.current.remainingSeconds).toBe(5);
    expect(result.current.completed).toBe(false);

    act(() => {
      result.current.start();
    });
    expect(result.current.running).toBe(true);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current.remainingSeconds).toBe(3);

    act(() => {
      result.current.pause();
    });
    expect(result.current.running).toBe(false);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.remainingSeconds).toBe(3);

    act(() => {
      result.current.start();
    });
    act(() => {
      vi.advanceTimersByTime(3500);
    });

    expect(result.current.running).toBe(false);
    expect(result.current.remainingSeconds).toBe(0);
    expect(result.current.completed).toBe(true);
    // 2-note chime triggered exactly once
    expect(createOscillator).toHaveBeenCalledTimes(2);
    expect(startOsc).toHaveBeenCalledTimes(2);

    // Advancing further must not chime again
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(createOscillator).toHaveBeenCalledTimes(2);

    act(() => {
      result.current.reset();
    });
    expect(result.current.running).toBe(false);
    expect(result.current.remainingSeconds).toBe(5);
    expect(result.current.completed).toBe(false);
  });
});
