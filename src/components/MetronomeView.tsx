/** Full-screen precision multi-meter metronome view synced with the shared Web Audio metronome controller. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Hand, Play, Square, TrendingUp, VolumeX } from 'lucide-react';
import { SUPPORTED_TIME_SIGNATURES } from '../domain/drumNotation';
import {
  MAX_METRONOME_BPM,
  METRONOME_SUBDIVISION_LABELS,
  MIN_METRONOME_BPM,
  getMetronomeMeterSpec,
  getMetronomeStepLabels,
  getMetronomeStepsPerBeat,
  type AutoLadderConfig,
  type GapClickConfig,
} from '../domain/metronome';
import {
  useMetronomeTick,
  type MetronomeStartOverrides,
  type SharedMetronomeController,
} from '../hooks/useSharedMetronome';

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
  metronome: SharedMetronomeController;
}

export function MetronomeView({ metronome }: MetronomeViewProps) {
  const {
    bpm,
    timeSignature,
    subdivision,
    accents,
    autoLadder,
    gapClick,
    isPlaying,
  } = metronome;
  const tick = useMetronomeTick(metronome);

  const [bpmDraft, setBpmDraft] = useState(String(bpm));
  const [ladderStepDraft, setLadderStepDraft] = useState(String(autoLadder.stepBpm));
  const [ladderBarsDraft, setLadderBarsDraft] = useState(String(autoLadder.everyBars));
  const [ladderMaxDraft, setLadderMaxDraft] = useState(String(autoLadder.maxBpm));
  const [gapOnDraft, setGapOnDraft] = useState(String(gapClick.barsOn));
  const [gapMuteDraft, setGapMuteDraft] = useState(String(gapClick.barsMute));

  const bpmInputFocusedRef = useRef(false);
  const bpmDraftDirtyRef = useRef(false);

  // Keep draft BPM in sync with external changes (nav-bar nudges, Tap Tempo, Auto-Ladder, context sync)
  useEffect(() => {
    if (!bpmInputFocusedRef.current) {
      setBpmDraft(String(bpm));
    }
  }, [bpm]);

  useEffect(() => {
    setLadderStepDraft(String(autoLadder.stepBpm));
  }, [autoLadder.stepBpm]);

  useEffect(() => {
    setLadderBarsDraft(String(autoLadder.everyBars));
  }, [autoLadder.everyBars]);

  useEffect(() => {
    setLadderMaxDraft(String(autoLadder.maxBpm));
  }, [autoLadder.maxBpm]);

  useEffect(() => {
    setGapOnDraft(String(gapClick.barsOn));
  }, [gapClick.barsOn]);

  useEffect(() => {
    setGapMuteDraft(String(gapClick.barsMute));
  }, [gapClick.barsMute]);

  function resolveAllDrafts(): MetronomeStartOverrides {
    const resolvedStep = clampInt(ladderStepDraft, autoLadder.stepBpm, 1, 50);
    const resolvedBars = clampInt(ladderBarsDraft, autoLadder.everyBars, 1, 64);
    const resolvedMax = clampInt(
      ladderMaxDraft,
      autoLadder.maxBpm,
      MIN_METRONOME_BPM,
      MAX_METRONOME_BPM,
    );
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

    const overrides: MetronomeStartOverrides = {
      autoLadder: resolvedAutoLadder,
      gapClick: resolvedGapClick,
    };

    if (bpmDraftDirtyRef.current) {
      const resolvedBpm = clampInt(bpmDraft, bpm, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
      bpmDraftDirtyRef.current = false;
      setBpmDraft(String(resolvedBpm));
      overrides.bpm = resolvedBpm;
    }

    setLadderStepDraft(String(resolvedStep));
    setLadderBarsDraft(String(resolvedBars));
    setLadderMaxDraft(String(resolvedMax));
    setGapOnDraft(String(resolvedGapOn));
    setGapMuteDraft(String(resolvedGapMute));

    return overrides;
  }

  function handleTogglePlay() {
    if (isPlaying) {
      metronome.stop();
      return;
    }
    metronome.togglePlay(resolveAllDrafts());
  }

  function handleBpmDraftChange(raw: string) {
    setBpmDraft(raw);
    const parsed = parseInRangeInt(raw, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    if (parsed !== null) {
      metronome.setUserBpm(parsed);
    }
  }

  function commitBpmDraft() {
    const next = clampInt(bpmDraft, bpm, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    setBpmDraft(String(next));
    metronome.setUserBpm(next);
  }

  function handleLadderStepChange(raw: string) {
    setLadderStepDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 50);
    if (parsed !== null) {
      metronome.setAutoLadder((prev) => ({ ...prev, stepBpm: parsed }));
    }
  }

  function commitLadderStep() {
    const next = clampInt(ladderStepDraft, autoLadder.stepBpm, 1, 50);
    setLadderStepDraft(String(next));
    metronome.setAutoLadder((prev) => ({ ...prev, stepBpm: next }));
  }

  function handleLadderBarsChange(raw: string) {
    setLadderBarsDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 64);
    if (parsed !== null) {
      metronome.setAutoLadder((prev) => ({ ...prev, everyBars: parsed }));
    }
  }

  function commitLadderBars() {
    const next = clampInt(ladderBarsDraft, autoLadder.everyBars, 1, 64);
    setLadderBarsDraft(String(next));
    metronome.setAutoLadder((prev) => ({ ...prev, everyBars: next }));
  }

  function handleLadderMaxChange(raw: string) {
    setLadderMaxDraft(raw);
    const parsed = parseInRangeInt(raw, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    if (parsed !== null) {
      metronome.setAutoLadder((prev) => ({ ...prev, maxBpm: parsed }));
    }
  }

  function commitLadderMax() {
    const next = clampInt(ladderMaxDraft, autoLadder.maxBpm, MIN_METRONOME_BPM, MAX_METRONOME_BPM);
    setLadderMaxDraft(String(next));
    metronome.setAutoLadder((prev) => ({ ...prev, maxBpm: next }));
  }

  function handleGapOnChange(raw: string) {
    setGapOnDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 16);
    if (parsed !== null) {
      metronome.setGapClick((prev) => ({ ...prev, barsOn: parsed }));
    }
  }

  function commitGapOn() {
    const next = clampInt(gapOnDraft, gapClick.barsOn, 1, 16);
    setGapOnDraft(String(next));
    metronome.setGapClick((prev) => ({ ...prev, barsOn: next }));
  }

  function handleGapMuteChange(raw: string) {
    setGapMuteDraft(raw);
    const parsed = parseInRangeInt(raw, 1, 16);
    if (parsed !== null) {
      metronome.setGapClick((prev) => ({ ...prev, barsMute: parsed }));
    }
  }

  function commitGapMute() {
    const next = clampInt(gapMuteDraft, gapClick.barsMute, 1, 16);
    setGapMuteDraft(String(next));
    metronome.setGapClick((prev) => ({ ...prev, barsMute: next }));
  }

  const isMutedBar = Boolean(isPlaying && gapClick.enabled && tick?.isMutedBar);
  const meterSpec = getMetronomeMeterSpec(timeSignature);
  const beats = Array.from({ length: meterSpec.beatsPerBar }, (_, idx) => idx + 1);
  const stepsPerBeat = getMetronomeStepsPerBeat(subdivision, timeSignature);
  const stepLabels = getMetronomeStepLabels(subdivision, timeSignature);

  return (
    <div className="metronome-layout" data-testid="metronome-view">
      <div className="metronome-shell">
        <div className="metronome-header-row">
          <div>
            <span className="eyebrow">Web Audio Lookahead Clock · Offline Ready</span>
            <h1>Precision Metronome</h1>
          </div>

          <div className="metronome-status-pills">
            <span className="bar-counter-pill" data-testid="metronome-meter-pill">
              {timeSignature}
            </span>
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

        {/* High-Visibility Visual Beat Flasher */}
        <div
          className={`beat-flasher-stage ${isMutedBar ? 'is-muted-bar' : ''}`}
          style={{ '--beat-count': meterSpec.beatsPerBar } as CSSProperties}
          data-beats={meterSpec.beatsPerBar}
          role="group"
          aria-label="Visual beat flasher"
          data-testid="metronome-beat-flasher"
        >
          {beats.map((beatNum) => {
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
              onClick={() => metronome.nudgeBpm(-5)}
            >
              -5
            </button>
            <button
              type="button"
              className="pill-btn bpm-nudge-btn"
              aria-label="Decrease BPM by 1"
              onClick={() => metronome.nudgeBpm(-1)}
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
                bpmDraftDirtyRef.current = false;
              }}
              onChange={(e) => {
                bpmDraftDirtyRef.current = true;
                handleBpmDraftChange(e.target.value);
              }}
              onBlur={() => {
                bpmInputFocusedRef.current = false;
                if (bpmDraftDirtyRef.current) {
                  bpmDraftDirtyRef.current = false;
                  commitBpmDraft();
                } else {
                  setBpmDraft(String(bpm));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  bpmDraftDirtyRef.current = false;
                  commitBpmDraft();
                  e.currentTarget.blur();
                }
              }}
            />
            <button
              type="button"
              className="pill-btn bpm-nudge-btn"
              aria-label="Increase BPM by 1"
              onClick={() => metronome.nudgeBpm(1)}
            >
              +1
            </button>
            <button
              type="button"
              className="pill-btn bpm-nudge-btn"
              aria-label="Increase BPM by 5"
              onClick={() => metronome.nudgeBpm(5)}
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
            onClick={metronome.tapTempo}
          >
            <Hand size={20} aria-hidden="true" />
            <span>Tap Tempo</span>
          </button>
        </div>

        {/* Time Signature Selector */}
        <div className="metronome-subdivision-row">
          <span className="metronome-section-label">Time Signature</span>
          <div
            className="control-cluster"
            role="group"
            aria-label="Metronome time signature"
            data-testid="metronome-meter-selector"
          >
            {SUPPORTED_TIME_SIGNATURES.map((ts) => (
              <button
                key={ts}
                type="button"
                className={`pill-btn subdivision-pill meter-pill ${timeSignature === ts ? 'is-active' : ''}`}
                aria-pressed={timeSignature === ts}
                onClick={() => metronome.setTimeSignature(ts)}
              >
                {ts}
              </button>
            ))}
          </div>
        </div>

        {/* Subdivision Selector */}
        <div className="metronome-subdivision-row">
          <span className="metronome-section-label">Subdivision</span>
          <div className="control-cluster" role="group" aria-label="Metronome subdivision">
            {meterSpec.allowedSubdivisions.map((subId) => (
              <button
                key={subId}
                type="button"
                className={`pill-btn subdivision-pill ${subdivision === subId ? 'is-active' : ''}`}
                aria-pressed={subdivision === subId}
                onClick={() => metronome.setSubdivision(subId)}
              >
                {METRONOME_SUBDIVISION_LABELS[subId]}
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
              {meterSpec.accentPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="pill-btn accent-preset-btn"
                  onClick={() => metronome.applyAccentPreset(preset.id)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className="accent-beats-grid"
            style={{ '--beat-count': meterSpec.beatsPerBar } as CSSProperties}
            data-beats={meterSpec.beatsPerBar}
            data-steps-per-beat={stepsPerBeat}
          >
            {beats.map((beatNum, beatIdx) => (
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
                      onClick={() => metronome.cycleStepAccent(globalStep)}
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
                onClick={() => metronome.setAutoLadder((prev) => ({ ...prev, enabled: !prev.enabled }))}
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
                onClick={metronome.toggleGapMode}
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
