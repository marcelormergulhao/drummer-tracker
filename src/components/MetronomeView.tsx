import { useEffect, useRef, useState } from 'react';
import { Hand, Play, Square, TrendingUp, VolumeX } from 'lucide-react';
import {
  MAX_METRONOME_BPM,
  MIN_METRONOME_BPM,
  clampMetronomeBpm,
  createBackbeatAccentPattern,
  createDefaultAccentPattern,
  cycleAccentLevel,
  getMetronomeStepLabels,
  getMetronomeStepsPerBeat,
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

const SUBDIVISIONS: { id: MetronomeSubdivision; label: string }[] = [
  { id: '1/4', label: '1/4' },
  { id: '1/8', label: '1/8' },
  { id: '1/16', label: '1/16' },
  { id: 'triplet', label: 'Triplets' },
];

const BEATS = [1, 2, 3, 4] as const;

function clampInt(raw: string, fallback: number, min: number, max: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function parseInRangeInt(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

interface MetronomeViewProps {
  initialBpm: number;
}

export function MetronomeView({ initialBpm }: MetronomeViewProps) {
  const safeInitial = clampMetronomeBpm(initialBpm);
  const initialCap = Math.min(MAX_METRONOME_BPM, Math.max(safeInitial + 20, 160));
  const [bpm, setBpm] = useState(safeInitial);
  const [bpmDraft, setBpmDraft] = useState(String(safeInitial));
  const [subdivision, setSubdivision] = useState<MetronomeSubdivision>('1/4');
  const [accents, setAccents] = useState<MetronomeAccentLevel[]>(() =>
    createDefaultAccentPattern('1/4'),
  );

  const [autoLadder, setAutoLadder] = useState<AutoLadderConfig>({
    enabled: false,
    stepBpm: 5,
    everyBars: 4,
    maxBpm: initialCap,
  });
  const [ladderStepDraft, setLadderStepDraft] = useState('5');
  const [ladderBarsDraft, setLadderBarsDraft] = useState('4');
  const [ladderMaxDraft, setLadderMaxDraft] = useState(String(initialCap));

  const [gapClick, setGapClick] = useState<GapClickConfig>({
    enabled: false,
    barsOn: 3,
    barsMute: 1,
  });
  const [gapOnDraft, setGapOnDraft] = useState('3');
  const [gapMuteDraft, setGapMuteDraft] = useState('1');

  const [isPlaying, setIsPlaying] = useState(false);
  const [tick, setTick] = useState<MetronomeTick | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const engineRef = useRef<MetronomeEngine | null>(null);
  const tapTimestampsRef = useRef<number[]>([]);
  const mountedRef = useRef(true);
  const bpmInputFocusedRef = useRef(false);

  // Push non-BPM config updates into the running engine without ever clobbering Auto-Ladder BPM
  useEffect(() => {
    engineRef.current?.update({ subdivision, autoLadder, gapClick, accents });
  }, [subdivision, autoLadder, gapClick, accents]);

  function handleChangeSubdivision(nextSub: MetronomeSubdivision) {
    if (nextSub === subdivision) return;
    setAccents((prev) => resizeAccentPattern(prev, subdivision, nextSub));
    setSubdivision(nextSub);
  }

  function handleToggleAccentStep(stepIndex: number) {
    setAccents((prev) =>
      prev.map((level, idx) => (idx === stepIndex ? cycleAccentLevel(level) : level)),
    );
  }

  // Cleanly dispose Web Audio clock on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  function applyUserBpm(next: number) {
    const clamped = clampMetronomeBpm(next);
    setBpm(clamped);
    setBpmDraft(String(clamped));
    engineRef.current?.update({ bpm: clamped });
  }

  function resolveAllDrafts(): MetronomeConfig {
    const resolvedBpm = clampInt(bpmDraft, bpm, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    const resolvedStep = clampInt(ladderStepDraft, autoLadder.stepBpm, 1, 50);
    const resolvedBars = clampInt(ladderBarsDraft, autoLadder.everyBars, 1, 64);
    const resolvedMax = clampInt(ladderMaxDraft, autoLadder.maxBpm, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    const resolvedGapOn = clampInt(gapOnDraft, gapClick.barsOn, 1, 16);
    const resolvedGapMute = clampInt(gapMuteDraft, gapClick.barsMute, 1, 16);

    const resolvedAutoLadder: AutoLadderConfig = {
      ...autoLadder,
      stepBpm: resolvedStep,
      everyBars: resolvedBars,
      maxBpm: resolvedMax,
    };
    const resolvedGapClick: GapClickConfig = {
      ...gapClick,
      barsOn: resolvedGapOn,
      barsMute: resolvedGapMute,
    };

    setBpm(resolvedBpm);
    setBpmDraft(String(resolvedBpm));
    setAutoLadder(resolvedAutoLadder);
    setLadderStepDraft(String(resolvedStep));
    setLadderBarsDraft(String(resolvedBars));
    setLadderMaxDraft(String(resolvedMax));
    setGapClick(resolvedGapClick);
    setGapOnDraft(String(resolvedGapOn));
    setGapMuteDraft(String(resolvedGapMute));

    return {
      bpm: resolvedBpm,
      subdivision,
      autoLadder: resolvedAutoLadder,
      gapClick: resolvedGapClick,
      accents,
    };
  }

  function handleTogglePlay() {
    if (isPlaying) {
      engineRef.current?.stop();
      setIsPlaying(false);
      setTick(null);
      return;
    }

    const startConfig = resolveAllDrafts();

    if (!engineRef.current) {
      engineRef.current = createMetronomeEngine();
    }

    const result = engineRef.current.start(startConfig, {
      onTick: (nextTick) => {
        if (mountedRef.current) {
          setTick(nextTick);
        }
      },
      onBpmChange: (nextBpm) => {
        if (mountedRef.current) {
          setBpm(nextBpm);
          if (!bpmInputFocusedRef.current) {
            setBpmDraft(String(nextBpm));
          }
        }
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
    });

    if (result.ok) {
      setAudioError(null);
      setIsPlaying(true);
    } else {
      setAudioError(result.error ?? 'Web Audio metronome unavailable.');
      setIsPlaying(false);
      setTick(null);
    }
  }

  function handleTapTempo() {
    const res = recordTapTempo(tapTimestampsRef.current, Date.now());
    tapTimestampsRef.current = res.timestamps;
    if (res.bpm !== null) {
      applyUserBpm(res.bpm);
    }
  }

  function handleBpmDraftChange(raw: string) {
    setBpmDraft(raw);
    const parsed = parseInRangeInt(raw, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    if (parsed !== null) {
      setBpm(parsed);
      engineRef.current?.update({ bpm: parsed });
    }
  }

  function commitBpmDraft() {
    const next = clampInt(bpmDraft, bpm, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    applyUserBpm(next);
  }

  function handleLadderStepChange(raw: string) {
    setLadderStepDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 50);
    if (parsed !== null) {
      setAutoLadder((prev) => ({ ...prev, stepBpm: parsed }));
    }
  }

  function commitLadderStep() {
    const next = clampInt(ladderStepDraft, autoLadder.stepBpm, 1, 50);
    setLadderStepDraft(String(next));
    setAutoLadder((prev) => ({ ...prev, stepBpm: next }));
  }

  function handleLadderBarsChange(raw: string) {
    setLadderBarsDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 64);
    if (parsed !== null) {
      setAutoLadder((prev) => ({ ...prev, everyBars: parsed }));
    }
  }

  function commitLadderBars() {
    const next = clampInt(ladderBarsDraft, autoLadder.everyBars, 1, 64);
    setLadderBarsDraft(String(next));
    setAutoLadder((prev) => ({ ...prev, everyBars: next }));
  }

  function handleLadderMaxChange(raw: string) {
    setLadderMaxDraft(raw);
    const parsed = parseInRangeInt(raw, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    if (parsed !== null) {
      setAutoLadder((prev) => ({ ...prev, maxBpm: parsed }));
    }
  }

  function commitLadderMax() {
    const next = clampInt(ladderMaxDraft, autoLadder.maxBpm, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    setLadderMaxDraft(String(next));
    setAutoLadder((prev) => ({ ...prev, maxBpm: next }));
  }

  function handleGapOnChange(raw: string) {
    setGapOnDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 16);
    if (parsed !== null) {
      setGapClick((prev) => ({ ...prev, barsOn: parsed }));
    }
  }

  function commitGapOn() {
    const next = clampInt(gapOnDraft, gapClick.barsOn, 1, 16);
    setGapOnDraft(String(next));
    setGapClick((prev) => ({ ...prev, barsOn: next }));
  }

  function handleGapMuteChange(raw: string) {
    setGapMuteDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 16);
    if (parsed !== null) {
      setGapClick((prev) => ({ ...prev, barsMute: parsed }));
    }
  }

  function commitGapMute() {
    const next = clampInt(gapMuteDraft, gapClick.barsMute, 1, 16);
    setGapMuteDraft(String(next));
    setGapClick((prev) => ({ ...prev, barsMute: next }));
  }

  const isMutedBar = Boolean(isPlaying && tick?.isMutedBar);
  const stepsPerBeat = getMetronomeStepsPerBeat(subdivision);
  const stepLabels = getMetronomeStepLabels(subdivision);

  return (
    <div className="metronome-layout" data-testid="metronome-view">
      <div className="metronome-shell">
        <div className="metronome-header-row">
          <div>
            <span className="eyebrow">Web Audio Lookahead Clock · Offline Ready</span>
            <h1>Precision Metronome</h1>
          </div>

          <div className="metronome-status-pills">
            <span className="bar-counter-pill" data-testid="metronome-bar-counter">
              Bar {isPlaying && tick ? tick.barIndex + 1 : 1}
            </span>
            {isMutedBar && (
              <span className="gap-muted-badge" data-testid="gap-muted-badge">
                <VolumeX size={15} aria-hidden="true" />
                <span>MUTED BAR (GAP)</span>
              </span>
            )}
          </div>
        </div>

        {/* High-Visibility 4-Beat Visual Flasher */}
        <div
          className={`beat-flasher-stage ${isMutedBar ? 'is-muted-bar' : ''}`}
          role="group"
          aria-label="Visual beat flasher"
          data-testid="metronome-beat-flasher"
        >
          {BEATS.map((beatNum) => {
            const active = isPlaying && tick?.beat === beatNum;
            const isSub = active && tick !== null && tick.subIndex > 0;
            const mainLevel = accents[(beatNum - 1) * stepsPerBeat] ?? 'normal';
            const padLabel =
              mainLevel === 'accent' ? 'ACCENT' : mainLevel === 'mute' ? 'MUTE' : 'BEAT';
            return (
              <div
                key={beatNum}
                data-beat={beatNum}
                data-active={active ? 'true' : 'false'}
                className={`beat-pad ${mainLevel === 'accent' ? 'is-downbeat-pad' : ''} ${mainLevel === 'mute' ? 'is-muted-pad' : ''} ${active ? 'is-lit' : ''} ${isSub ? 'is-sub-lit' : ''} ${isMutedBar && active ? 'is-gap-lit' : ''}`}
              >
                <span className="beat-pad-number">{beatNum}</span>
                <span className="beat-pad-label">{padLabel}</span>
              </div>
            );
          })}
        </div>

        {/* Primary BPM Readout & Nudge Controls */}
        <div className="metronome-tempo-panel">
          <div className="metronome-bpm-display">
            <span className="bpm-giant" data-testid="metronome-bpm-readout">
              {bpm}
            </span>
            <span className="bpm-unit">BPM</span>
          </div>

          <div className="metronome-bpm-controls" role="group" aria-label="Adjust BPM">
            <button
              type="button"
              className="pill-btn bpm-nudge-btn"
              aria-label="Decrease BPM by 5"
              onClick={() => applyUserBpm(bpm - 5)}
            >
              -5
            </button>
            <button
              type="button"
              className="pill-btn bpm-nudge-btn"
              aria-label="Decrease BPM by 1"
              onClick={() => applyUserBpm(bpm - 1)}
            >
              -1
            </button>
            <input
              type="number"
              className="text-input metronome-bpm-input"
              aria-label="Metronome BPM"
              min={MIN_METRONOME_BPM}
              max={MAX_METRONOME_BPM}
              value={bpmDraft}
              onFocus={() => {
                bpmInputFocusedRef.current = true;
              }}
              onChange={(e) => handleBpmDraftChange(e.target.value)}
              onBlur={() => {
                bpmInputFocusedRef.current = false;
                commitBpmDraft();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitBpmDraft();
                }
              }}
            />
            <button
              type="button"
              className="pill-btn bpm-nudge-btn"
              aria-label="Increase BPM by 1"
              onClick={() => applyUserBpm(bpm + 1)}
            >
              +1
            </button>
            <button
              type="button"
              className="pill-btn bpm-nudge-btn"
              aria-label="Increase BPM by 5"
              onClick={() => applyUserBpm(bpm + 5)}
            >
              +5
            </button>
          </div>
        </div>

        {/* Large >= 48px Transport & Tap Tempo Controls */}
        <div className="metronome-primary-actions">
          <button
            type="button"
            className={`metronome-transport-btn ${isPlaying ? 'is-running' : ''}`}
            aria-pressed={isPlaying}
            onClick={handleTogglePlay}
          >
            {isPlaying ? <Square size={20} aria-hidden="true" /> : <Play size={20} aria-hidden="true" />}
            <span>{isPlaying ? 'Stop Metronome' : 'Start Metronome'}</span>
          </button>

          <button
            type="button"
            className="metronome-tap-btn"
            onClick={handleTapTempo}
          >
            <Hand size={20} aria-hidden="true" />
            <span>Tap Tempo</span>
          </button>
        </div>

        {audioError && (
          <div className="form-error metronome-error" role="alert">
            {audioError}
          </div>
        )}

        {/* Subdivision Selector */}
        <div className="metronome-subdivision-row">
          <span className="metronome-section-label">Subdivision</span>
          <div className="control-cluster" role="group" aria-label="Metronome subdivision">
            {SUBDIVISIONS.map((sub) => (
              <button
                key={sub.id}
                type="button"
                className={`pill-btn subdivision-pill ${subdivision === sub.id ? 'is-active' : ''}`}
                aria-pressed={subdivision === sub.id}
                onClick={() => handleChangeSubdivision(sub.id)}
              >
                {sub.label}
              </button>
            ))}
          </div>
        </div>

        {/* Configurable Beat & Subdivision Accents */}
        <section className="metronome-accents-card" aria-label="Accent pattern" data-testid="metronome-accent-pattern">
          <div className="metronome-accents-header">
            <div>
              <span className="metronome-section-label">Accents</span>
              <span className="muted-inline">Tap any beat or subdivision to cycle Normal → Accent → Mute</span>
            </div>
            <div className="control-cluster" role="group" aria-label="Accent presets">
              <button
                type="button"
                className="pill-btn accent-preset-btn"
                onClick={() => setAccents(createDefaultAccentPattern(subdivision))}
              >
                Beat 1
              </button>
              <button
                type="button"
                className="pill-btn accent-preset-btn"
                onClick={() => setAccents(createBackbeatAccentPattern(subdivision))}
              >
                2 &amp; 4
              </button>
            </div>
          </div>

          <div className="accent-beats-grid" data-steps-per-beat={stepsPerBeat}>
            {BEATS.map((beatNum, beatIdx) => (
              <div key={beatNum} className="accent-beat-group" role="group" aria-label={`Beat ${beatNum} accents`}>
                {Array.from({ length: stepsPerBeat }, (_, subIdx) => {
                  const globalStep = beatIdx * stepsPerBeat + subIdx;
                  const level = accents[globalStep] ?? 'normal';
                  const label = stepLabels[globalStep] ?? String(beatNum);
                  const isActiveStep =
                    isPlaying && tick?.beat === beatNum && tick?.subIndex === subIdx;
                  const stateGlyph = level === 'accent' ? '>' : level === 'mute' ? '—' : '·';
                  return (
                    <button
                      key={globalStep}
                      type="button"
                      data-step={globalStep}
                      data-level={level}
                      className={`accent-step-btn is-${level} ${subIdx === 0 ? 'is-main-beat' : 'is-sub-beat'} ${isActiveStep ? 'is-playing-step' : ''}`}
                      aria-label={`Beat ${beatNum} (${label}): ${level}`}
                      aria-pressed={level === 'accent'}
                      onClick={() => handleToggleAccentStep(globalStep)}
                    >
                      <span className="accent-step-glyph" aria-hidden="true">
                        {stateGlyph}
                      </span>
                      <span className="accent-step-label">{label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </section>

        {/* Auto-Ladder & Gap Click Mode Cards */}
        <div className="metronome-features">
          <section className="feature-tile mode-card" aria-label="Auto-Ladder Mode">
            <div className="mode-card-header">
              <div className="mode-card-title">
                <TrendingUp size={17} aria-hidden="true" className="mode-icon-amber" />
                <strong>Auto-Ladder</strong>
              </div>
              <button
                type="button"
                className={`pill-btn mode-toggle-btn ${autoLadder.enabled ? 'is-active' : ''}`}
                aria-pressed={autoLadder.enabled}
                onClick={() => setAutoLadder((prev) => ({ ...prev, enabled: !prev.enabled }))}
              >
                {autoLadder.enabled ? 'Auto-Ladder On' : 'Auto-Ladder Off'}
              </button>
            </div>
            <p className="mode-card-hint">
              Automatically step tempo up by +{autoLadder.stepBpm} BPM every {autoLadder.everyBars}{' '}
              {autoLadder.everyBars === 1 ? 'bar' : 'bars'} up to {autoLadder.maxBpm} BPM.
            </p>
            <div className="mode-inputs-grid">
              <label className="form-field">
                <span>+X BPM</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="text-input"
                  aria-label="Auto-Ladder step BPM"
                  value={ladderStepDraft}
                  onChange={(e) => handleLadderStepChange(e.target.value)}
                  onBlur={commitLadderStep}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitLadderStep();
                    }
                  }}
                />
              </label>
              <label className="form-field">
                <span>Every N bars</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  className="text-input"
                  aria-label="Auto-Ladder every N bars"
                  value={ladderBarsDraft}
                  onChange={(e) => handleLadderBarsChange(e.target.value)}
                  onBlur={commitLadderBars}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitLadderBars();
                    }
                  }}
                />
              </label>
              <label className="form-field">
                <span>Cap BPM</span>
                <input
                  type="number"
                  min={MIN_METRONOME_BPM}
                  max={MAX_METRONOME_BPM}
                  className="text-input"
                  aria-label="Auto-Ladder cap BPM"
                  value={ladderMaxDraft}
                  onChange={(e) => handleLadderMaxChange(e.target.value)}
                  onBlur={commitLadderMax}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitLadderMax();
                    }
                  }}
                />
              </label>
            </div>
          </section>

          <section className="feature-tile mode-card" aria-label="Gap Click Mode">
            <div className="mode-card-header">
              <div className="mode-card-title">
                <VolumeX size={17} aria-hidden="true" className="mode-icon-sky" />
                <strong>Gap Click</strong>
              </div>
              <button
                type="button"
                className={`pill-btn mode-toggle-btn ${gapClick.enabled ? 'is-active' : ''}`}
                aria-pressed={gapClick.enabled}
                onClick={() => setGapClick((prev) => ({ ...prev, enabled: !prev.enabled }))}
              >
                {gapClick.enabled ? 'Gap Click On' : 'Gap Click Off'}
              </button>
            </div>
            <p className="mode-card-hint">
              Play {gapClick.barsOn} {gapClick.barsOn === 1 ? 'bar' : 'bars'} ON, then mute{' '}
              {gapClick.barsMute} {gapClick.barsMute === 1 ? 'bar' : 'bars'} while visual beat pads stay lit.
            </p>
            <div className="mode-inputs-grid mode-inputs-two">
              <label className="form-field">
                <span>Bars ON</span>
                <input
                  type="number"
                  min={1}
                  max={16}
                  className="text-input"
                  aria-label="Gap Click bars on"
                  value={gapOnDraft}
                  onChange={(e) => handleGapOnChange(e.target.value)}
                  onBlur={commitGapOn}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitGapOn();
                    }
                  }}
                />
              </label>
              <label className="form-field">
                <span>Bars MUTE</span>
                <input
                  type="number"
                  min={1}
                  max={16}
                  className="text-input"
                  aria-label="Gap Click bars mute"
                  value={gapMuteDraft}
                  onChange={(e) => handleGapMuteChange(e.target.value)}
                  onBlur={commitGapMute}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitGapMute();
                    }
                  }}
                />
              </label>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
