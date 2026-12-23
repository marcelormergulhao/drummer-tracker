/** Shared Web Audio metronome controller hook owning live engine, tempo, accents, subdivision, Auto-Ladder, Gap Click, and tick subscription across all tabs. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  MAX_METRONOME_BPM,
  clampMetronomeBpm,
  createBackbeatAccentPattern,
  createDefaultAccentPattern,
  cycleAccentLevel,
  recordTapTempo,
  resizeAccentPattern,
  type AutoLadderConfig,
  type GapClickConfig,
  type MetronomeAccentLevel,
  type MetronomeSubdivision,
} from '../domain/metronome';
import {
  createMetronomeEngine,
  type MetronomeConfig,
  type MetronomeEngine,
  type MetronomeTick,
} from '../audio/metronomeEngine';

export type MetronomeStartOverrides = Pick<
  Partial<MetronomeConfig>,
  'bpm' | 'autoLadder' | 'gapClick'
>;

export interface SharedMetronomeController {
  bpm: number;
  subdivision: MetronomeSubdivision;
  accents: MetronomeAccentLevel[];
  autoLadder: AutoLadderConfig;
  gapClick: GapClickConfig;
  isPlaying: boolean;
  audioError: string | null;
  subscribeTick: (listener: () => void) => () => void;
  getTick: () => MetronomeTick | null;
  togglePlay: (overrides?: MetronomeStartOverrides) => void;
  stop: () => void;
  setUserBpm: (nextBpm: number) => void;
  nudgeBpm: (delta: number) => void;
  syncContextBpm: (nextBpm: number, syncKey?: string) => void;
  tapTempo: () => void;
  setSubdivision: (nextSub: MetronomeSubdivision) => void;
  cycleStepAccent: (stepIndex: number) => void;
  applyAccentPreset: (preset: 'beat1' | 'backbeat') => void;
  setAutoLadder: (
    next: AutoLadderConfig | ((prev: AutoLadderConfig) => AutoLadderConfig),
  ) => void;
  setGapClick: (next: GapClickConfig | ((prev: GapClickConfig) => GapClickConfig)) => void;
  toggleGapMode: () => void;
  clearAudioError: () => void;
}

function defaultLadderCap(bpm: number): number {
  return Math.min(MAX_METRONOME_BPM, Math.max(bpm + 20, 160));
}

export function useMetronomeTick(
  metronome: Pick<SharedMetronomeController, 'subscribeTick' | 'getTick'>,
): MetronomeTick | null {
  return useSyncExternalStore(metronome.subscribeTick, metronome.getTick, metronome.getTick);
}

export function useSharedMetronome(initialBpm?: number): SharedMetronomeController {
  const bootBpm = clampMetronomeBpm(initialBpm ?? 120);
  const [bpm, setBpmState] = useState(bootBpm);
  const [subdivision, setSubdivisionState] = useState<MetronomeSubdivision>('1/4');
  const [accents, setAccentsState] = useState<MetronomeAccentLevel[]>(() =>
    createDefaultAccentPattern('1/4'),
  );
  const [autoLadder, setAutoLadderState] = useState<AutoLadderConfig>(() => ({
    enabled: false,
    stepBpm: 5,
    everyBars: 4,
    maxBpm: defaultLadderCap(bootBpm),
  }));
  const [gapClick, setGapClickState] = useState<GapClickConfig>({
    enabled: false,
    barsOn: 3,
    barsMute: 1,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const engineRef = useRef<MetronomeEngine | null>(null);
  const tapTimestampsRef = useRef<number[]>([]);
  const mountedRef = useRef(true);
  const hydratedInitialRef = useRef(initialBpm !== undefined);
  const userTouchedBpmRef = useRef(false);
  const lastContextSyncRef = useRef<{ key: string; bpm: number } | null>(null);

  // High-frequency tick store kept outside App React state so active playback never re-renders the whole tree
  const tickRef = useRef<MetronomeTick | null>(null);
  const tickListenersRef = useRef<Set<() => void>>(new Set());

  // Refs mirror latest config synchronously so rapid nudges & chained updates never see stale state
  const bpmRef = useRef(bpm);
  const subdivisionRef = useRef(subdivision);
  const accentsRef = useRef(accents);
  const autoLadderRef = useRef(autoLadder);
  const gapClickRef = useRef(gapClick);
  const isPlayingRef = useRef(isPlaying);

  const setTickImmediate = useCallback((nextTick: MetronomeTick | null) => {
    if (tickRef.current === nextTick) return;
    tickRef.current = nextTick;
    for (const listener of tickListenersRef.current) {
      listener();
    }
  }, []);

  const subscribeTick = useCallback((listener: () => void) => {
    tickListenersRef.current.add(listener);
    return () => {
      tickListenersRef.current.delete(listener);
    };
  }, []);

  const getTick = useCallback(() => tickRef.current, []);

  // Apply async hydrated initial BPM once when IndexedDB finishes loading (if user hasn't interacted yet)
  useEffect(() => {
    if (initialBpm === undefined || hydratedInitialRef.current) return;
    hydratedInitialRef.current = true;
    if (userTouchedBpmRef.current) return;
    const clamped = clampMetronomeBpm(initialBpm);
    bpmRef.current = clamped;
    setBpmState(clamped);
    const nextAutoLadder: AutoLadderConfig = {
      ...autoLadderRef.current,
      maxBpm: defaultLadderCap(clamped),
    };
    autoLadderRef.current = nextAutoLadder;
    setAutoLadderState(nextAutoLadder);
    engineRef.current?.update({ bpm: clamped });
  }, [initialBpm]);

  // Push non-BPM config updates into the running engine without ever clobbering Auto-Ladder BPM
  useEffect(() => {
    engineRef.current?.update({ subdivision, autoLadder, gapClick, accents });
  }, [subdivision, autoLadder, gapClick, accents]);

  // Cleanly dispose Web Audio clock on App unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const applyBpmImmediate = useCallback((nextBpm: number) => {
    const clamped = clampMetronomeBpm(nextBpm);
    bpmRef.current = clamped;
    setBpmState(clamped);
    engineRef.current?.update({ bpm: clamped });
  }, []);

  const setUserBpm = useCallback(
    (nextBpm: number) => {
      userTouchedBpmRef.current = true;
      applyBpmImmediate(nextBpm);
    },
    [applyBpmImmediate],
  );

  const nudgeBpm = useCallback(
    (delta: number) => {
      userTouchedBpmRef.current = true;
      applyBpmImmediate(bpmRef.current + delta);
    },
    [applyBpmImmediate],
  );

  const syncContextBpm = useCallback(
    (nextBpm: number, syncKey?: string) => {
      const clamped = clampMetronomeBpm(nextBpm);
      if (syncKey !== undefined) {
        const prev = lastContextSyncRef.current;
        if (prev && prev.key === syncKey && prev.bpm === clamped) {
          return;
        }
        lastContextSyncRef.current = { key: syncKey, bpm: clamped };
      } else {
        lastContextSyncRef.current = null;
      }
      userTouchedBpmRef.current = true;
      applyBpmImmediate(clamped);
    },
    [applyBpmImmediate],
  );

  const tapTempo = useCallback(() => {
    const res = recordTapTempo(tapTimestampsRef.current, Date.now());
    tapTimestampsRef.current = res.timestamps;
    if (res.bpm !== null) {
      userTouchedBpmRef.current = true;
      applyBpmImmediate(res.bpm);
    }
  }, [applyBpmImmediate]);

  const setSubdivision = useCallback((nextSub: MetronomeSubdivision) => {
    const prevSub = subdivisionRef.current;
    if (nextSub === prevSub) return;
    subdivisionRef.current = nextSub;
    const resized = resizeAccentPattern(accentsRef.current, prevSub, nextSub);
    accentsRef.current = resized;
    setAccentsState(resized);
    setSubdivisionState(nextSub);
  }, []);

  const cycleStepAccent = useCallback((stepIndex: number) => {
    const next = accentsRef.current.map((level, idx) =>
      idx === stepIndex ? cycleAccentLevel(level) : level,
    );
    accentsRef.current = next;
    setAccentsState(next);
  }, []);

  const applyAccentPreset = useCallback((preset: 'beat1' | 'backbeat') => {
    const sub = subdivisionRef.current;
    const next =
      preset === 'backbeat'
        ? createBackbeatAccentPattern(sub)
        : createDefaultAccentPattern(sub);
    accentsRef.current = next;
    setAccentsState(next);
  }, []);

  const setAutoLadder = useCallback(
    (updater: AutoLadderConfig | ((prev: AutoLadderConfig) => AutoLadderConfig)) => {
      const next = typeof updater === 'function' ? updater(autoLadderRef.current) : updater;
      autoLadderRef.current = next;
      setAutoLadderState(next);
    },
    [],
  );

  const setGapClick = useCallback(
    (updater: GapClickConfig | ((prev: GapClickConfig) => GapClickConfig)) => {
      const next = typeof updater === 'function' ? updater(gapClickRef.current) : updater;
      gapClickRef.current = next;
      setGapClickState(next);
    },
    [],
  );

  const toggleGapMode = useCallback(() => {
    const next: GapClickConfig = {
      ...gapClickRef.current,
      enabled: !gapClickRef.current.enabled,
    };
    gapClickRef.current = next;
    setGapClickState(next);
  }, []);

  const stop = useCallback(() => {
    engineRef.current?.stop();
    isPlayingRef.current = false;
    setIsPlaying(false);
    setTickImmediate(null);
  }, [setTickImmediate]);

  const togglePlay = useCallback(
    (overrides?: MetronomeStartOverrides) => {
      if (isPlayingRef.current) {
        engineRef.current?.stop();
        isPlayingRef.current = false;
        setIsPlaying(false);
        setTickImmediate(null);
        return;
      }

      const startConfig: MetronomeConfig = {
        bpm: overrides?.bpm !== undefined ? clampMetronomeBpm(overrides.bpm) : bpmRef.current,
        subdivision: subdivisionRef.current,
        autoLadder: overrides?.autoLadder
          ? { ...overrides.autoLadder }
          : { ...autoLadderRef.current },
        gapClick: overrides?.gapClick ? { ...overrides.gapClick } : { ...gapClickRef.current },
        accents: [...accentsRef.current],
      };

      if (overrides?.bpm !== undefined) {
        userTouchedBpmRef.current = true;
        bpmRef.current = startConfig.bpm;
        setBpmState(startConfig.bpm);
      }
      if (overrides?.autoLadder) {
        autoLadderRef.current = startConfig.autoLadder;
        setAutoLadderState(startConfig.autoLadder);
      }
      if (overrides?.gapClick) {
        gapClickRef.current = startConfig.gapClick;
        setGapClickState(startConfig.gapClick);
      }

      if (!engineRef.current) {
        engineRef.current = createMetronomeEngine();
      }

      const result = engineRef.current.start(startConfig, {
        onTick: (nextTick) => {
          if (mountedRef.current) {
            setTickImmediate(nextTick);
          }
        },
        onBpmChange: (nextBpm) => {
          if (mountedRef.current) {
            bpmRef.current = nextBpm;
            setBpmState(nextBpm);
          }
        },
        onStop: () => {
          if (mountedRef.current) {
            isPlayingRef.current = false;
            setIsPlaying(false);
            setTickImmediate(null);
          }
        },
        onError: (errMessage) => {
          if (mountedRef.current) {
            setAudioError(errMessage);
            isPlayingRef.current = false;
            setIsPlaying(false);
            setTickImmediate(null);
          }
        },
      });

      if (result.ok) {
        setAudioError(null);
        isPlayingRef.current = true;
        setIsPlaying(true);
      } else {
        setAudioError(result.error ?? 'Web Audio metronome unavailable.');
        isPlayingRef.current = false;
        setIsPlaying(false);
        setTickImmediate(null);
      }
    },
    [setTickImmediate],
  );

  const clearAudioError = useCallback(() => {
    setAudioError(null);
  }, []);

  return useMemo(
    () => ({
      bpm,
      subdivision,
      accents,
      autoLadder,
      gapClick,
      isPlaying,
      audioError,
      subscribeTick,
      getTick,
      togglePlay,
      stop,
      setUserBpm,
      nudgeBpm,
      syncContextBpm,
      tapTempo,
      setSubdivision,
      cycleStepAccent,
      applyAccentPreset,
      setAutoLadder,
      setGapClick,
      toggleGapMode,
      clearAudioError,
    }),
    [
      bpm,
      subdivision,
      accents,
      autoLadder,
      gapClick,
      isPlaying,
      audioError,
      subscribeTick,
      getTick,
      togglePlay,
      stop,
      setUserBpm,
      nudgeBpm,
      syncContextBpm,
      tapTempo,
      setSubdivision,
      cycleStepAccent,
      applyAccentPreset,
      setAutoLadder,
      setGapClick,
      toggleGapMode,
      clearAudioError,
    ],
  );
}
