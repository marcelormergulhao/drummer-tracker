import { useEffect, useRef, useState } from 'react';
import { Gauge, Hand, Play, Square, VolumeX } from 'lucide-react';
import {
  clampMetronomeBpm,
  recordTapTempo,
  type MetronomeSubdivision,
} from '../domain/metronome';
import {
  createMetronomeEngine,
  type MetronomeEngine,
  type MetronomeTick,
} from '../audio/metronomeEngine';

const SUBDIVISIONS: { id: MetronomeSubdivision; label: string }[] = [
  { id: '1/4', label: '1/4' },
  { id: '1/8', label: '1/8' },
  { id: '1/16', label: '1/16' },
  { id: 'triplet', label: 'Triplets' },
];

const BEATS = [1, 2, 3, 4] as const;

interface CompactMetronomeBarProps {
  syncedBpm: number;
  syncKey?: string;
  contextLabel?: string;
}

export function CompactMetronomeBar({ syncedBpm, syncKey, contextLabel }: CompactMetronomeBarProps) {
  const [bpm, setBpm] = useState(() => clampMetronomeBpm(syncedBpm));
  const [subdivision, setSubdivision] = useState<MetronomeSubdivision>('1/4');
  const [gapEnabled, setGapEnabled] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [tick, setTick] = useState<MetronomeTick | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const engineRef = useRef<MetronomeEngine | null>(null);
  const tapTimestampsRef = useRef<number[]>([]);
  const mountedRef = useRef(true);

  // Auto-sync BPM whenever selected section / Tempo Ladder / Feeder BPM or active item changes
  useEffect(() => {
    const clamped = clampMetronomeBpm(syncedBpm);
    setBpm(clamped);
    engineRef.current?.update({ bpm: clamped });
  }, [syncedBpm, syncKey]);

  useEffect(() => {
    engineRef.current?.update({
      subdivision,
      gapClick: { enabled: gapEnabled, barsOn: 3, barsMute: 1 },
    });
  }, [subdivision, gapEnabled]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  function handleTogglePlay() {
    if (isPlaying) {
      engineRef.current?.stop();
      setIsPlaying(false);
      setTick(null);
      return;
    }

    if (!engineRef.current) {
      engineRef.current = createMetronomeEngine();
    }

    const result = engineRef.current.start(
      {
        bpm,
        subdivision,
        autoLadder: { enabled: false, stepBpm: 5, everyBars: 4, maxBpm: 300 },
        gapClick: { enabled: gapEnabled, barsOn: 3, barsMute: 1 },
      },
      {
        onTick: (nextTick) => {
          if (mountedRef.current) setTick(nextTick);
        },
        onStop: () => {
          if (mountedRef.current) {
            setIsPlaying(false);
            setTick(null);
          }
        },
        onError: (errMessage) => {
          if (mountedRef.current) {
            setAudioError(errMessage);
            setIsPlaying(false);
            setTick(null);
          }
        },
      },
    );

    if (result.ok) {
      setAudioError(null);
      setIsPlaying(true);
    } else {
      setAudioError(result.error ?? 'Web Audio metronome unavailable.');
      setIsPlaying(false);
      setTick(null);
    }
  }

  function applyCompactBpm(next: number) {
    const clamped = clampMetronomeBpm(next);
    setBpm(clamped);
    engineRef.current?.update({ bpm: clamped });
  }

  function handleTapTempo() {
    const res = recordTapTempo(tapTimestampsRef.current, Date.now());
    tapTimestampsRef.current = res.timestamps;
    if (res.bpm !== null) {
      applyCompactBpm(res.bpm);
    }
  }

  const isMutedBar = Boolean(isPlaying && tick?.isMutedBar);

  return (
    <section
      className="compact-metronome-bar"
      aria-label="Practice Metronome"
      data-testid="compact-metronome-bar"
    >
      <div className="compact-metro-top">
        <div className="compact-metro-title">
          <Gauge size={16} aria-hidden="true" className="mode-icon-amber" />
          <strong>Metronome</strong>
          {contextLabel && <span className="compact-metro-context">· {contextLabel}</span>}
        </div>

        <div className="compact-beat-flasher" role="group" aria-label="Compact beat flasher">
          {BEATS.map((beatNum) => {
            const active = isPlaying && tick?.beat === beatNum;
            return (
              <span
                key={beatNum}
                data-beat={beatNum}
                data-active={active ? 'true' : 'false'}
                className={`compact-beat-dot ${beatNum === 1 ? 'is-downbeat-pad' : ''} ${active ? 'is-lit' : ''} ${isMutedBar && active ? 'is-gap-lit' : ''}`}
              >
                {beatNum}
              </span>
            );
          })}
          {isMutedBar && <span className="compact-gap-muted">MUTED</span>}
        </div>
      </div>

      <div className="compact-metro-controls">
        <button
          type="button"
          className={`pill-btn compact-play-btn ${isPlaying ? 'is-active' : ''}`}
          aria-pressed={isPlaying}
          onClick={handleTogglePlay}
        >
          {isPlaying ? <Square size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          <span>{isPlaying ? 'Stop Click' : 'Start Click'}</span>
        </button>

        <div className="compact-bpm-group" role="group" aria-label="Metronome BPM">
          <button
            type="button"
            className="pill-btn bpm-step-btn"
            aria-label="Decrease metronome BPM by 5"
            onClick={() => applyCompactBpm(bpm - 5)}
          >
            -5
          </button>
          <span className="compact-bpm-value" data-testid="compact-metronome-bpm">
            {bpm} BPM
          </span>
          <button
            type="button"
            className="pill-btn bpm-step-btn"
            aria-label="Increase metronome BPM by 5"
            onClick={() => applyCompactBpm(bpm + 5)}
          >
            +5
          </button>
        </div>

        <div className="control-cluster" role="group" aria-label="Compact subdivision">
          {SUBDIVISIONS.map((sub) => (
            <button
              key={sub.id}
              type="button"
              className={`pill-btn ${subdivision === sub.id ? 'is-active' : ''}`}
              aria-pressed={subdivision === sub.id}
              onClick={() => setSubdivision(sub.id)}
            >
              {sub.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="pill-btn"
          onClick={handleTapTempo}
        >
          <Hand size={15} aria-hidden="true" />
          <span>Tap</span>
        </button>

        <button
          type="button"
          className={`pill-btn ${gapEnabled ? 'is-active' : ''}`}
          aria-pressed={gapEnabled}
          onClick={() => setGapEnabled((prev) => !prev)}
          title="Gap Click: 3 bars ON / 1 bar MUTE"
        >
          <VolumeX size={15} aria-hidden="true" />
          <span>Gap 3:1</span>
        </button>
      </div>

      {audioError && (
        <div className="form-error" role="alert">
          {audioError}
        </div>
      )}
    </section>
  );
}
