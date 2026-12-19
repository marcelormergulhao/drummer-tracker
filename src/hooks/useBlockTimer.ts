import { useCallback, useEffect, useRef, useState } from 'react';
import { playSoftChime } from '../audio/chime';

export interface BlockTimerState {
  running: boolean;
  remainingSeconds: number;
  completed: boolean;
  start: () => void;
  pause: () => void;
  reset: () => void;
}

export function formatTimerSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useBlockTimer(defaultSeconds: number): BlockTimerState {
  const [running, setRunning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(defaultSeconds);
  const [completed, setCompleted] = useState(false);

  const endTimeMsRef = useRef<number | null>(null);
  const remainingRef = useRef(defaultSeconds);
  remainingRef.current = remainingSeconds;

  useEffect(() => {
    if (!running) return;

    const tick = () => {
      if (endTimeMsRef.current === null) return;
      const msLeft = endTimeMsRef.current - Date.now();
      if (msLeft <= 0) {
        endTimeMsRef.current = null;
        setRemainingSeconds(0);
        setRunning(false);
        setCompleted(true);
        playSoftChime();
      } else {
        const nextSecs = Math.ceil(msLeft / 1000);
        setRemainingSeconds((prev) => (prev === nextSecs ? prev : nextSecs));
      }
    };

    const intervalId = window.setInterval(tick, 250);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [running]);

  const start = useCallback(() => {
    const startFrom = remainingRef.current > 0 ? remainingRef.current : defaultSeconds;
    remainingRef.current = startFrom;
    setRemainingSeconds(startFrom);
    setCompleted(false);
    endTimeMsRef.current = Date.now() + startFrom * 1000;
    setRunning(true);
  }, [defaultSeconds]);

  const pause = useCallback(() => {
    if (endTimeMsRef.current !== null) {
      const secsLeft = Math.max(0, Math.ceil((endTimeMsRef.current - Date.now()) / 1000));
      remainingRef.current = secsLeft;
      setRemainingSeconds(secsLeft);
      endTimeMsRef.current = null;
    }
    setRunning(false);
  }, []);

  const reset = useCallback(() => {
    endTimeMsRef.current = null;
    remainingRef.current = defaultSeconds;
    setRunning(false);
    setCompleted(false);
    setRemainingSeconds(defaultSeconds);
  }, [defaultSeconds]);

  return {
    running,
    remainingSeconds,
    completed,
    start,
    pause,
    reset,
  };
}
