/** Interactive 5-line multi-meter drum notation editor with step grid, meter/bar/subdivision controls, and live Web Audio drum synth preview. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Grid3X3, Play, Square, Trash2 } from 'lucide-react';
import type { DrumHit, DrumPattern, DrumSubdivision, DrumVoice, TimeSignature } from '../domain/types';
import {
  DRUM_VOICES,
  SUPPORTED_TIME_SIGNATURES,
  createEmptyPattern,
  getStepLabels,
  getStepsPerBar,
  getStepsPerBeat,
  getTimeSignatureSpec,
  getTotalSteps,
  normalizePatternSubdivision,
  resizePattern,
  resolveTimeSignature,
  togglePatternStickingStep,
  togglePatternVoiceStep,
} from '../domain/drumNotation';
import { createDrumSynth, type DrumSynthController } from '../audio/drumSynth';
import { DrumStaffSvg } from './DrumStaffSvg';

const MIN_BPM = 30;
const MAX_BPM = 300;

function clampBpm(value: number): number {
  return Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(value)));
}

interface DrumNotationEditorProps {
  pattern: DrumPattern;
  bpm: number;
  title: string;
  repeatCount?: number;
  defaultGridOpen?: boolean;
  onChange: (updater: (current: DrumPattern) => DrumPattern) => Promise<boolean> | void;
}

function getHitGlyph(voice: DrumVoice, hit: DrumHit | null): string {
  if (!hit) return '';
  if (voice === 'hihat') return hit === 'open' ? '○' : '×';
  if (voice === 'crash' || voice === 'ride') return '×';
  if (voice === 'snare') {
    if (hit === 'accent') return '>';
    if (hit === 'ghost') return '(o)';
    return '●';
  }
  return '●';
}

function getHitStateName(voice: DrumVoice, hit: DrumHit | null): string {
  if (!hit) return 'off';
  if (voice === 'hihat') return hit === 'open' ? 'open' : 'closed';
  if (voice === 'snare') return hit === 'hit' ? 'normal' : hit;
  return 'on';
}

export function DrumNotationEditor({
  pattern,
  bpm,
  title,
  repeatCount,
  defaultGridOpen = false,
  onChange,
}: DrumNotationEditorProps) {
  const [localPattern, setLocalPattern] = useState<DrumPattern>(pattern);
  const patternRef = useRef<DrumPattern>(pattern);
  const latestPropPatternRef = useRef<DrumPattern>(pattern);
  const pendingWritesRef = useRef(0);
  const mountedRef = useRef(true);

  const [gridOpen, setGridOpen] = useState(defaultGridOpen);
  const [previewBpm, setPreviewBpm] = useState(() => clampBpm(bpm));
  const [bpmDraft, setBpmDraft] = useState(() => String(clampBpm(bpm)));
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const synthRef = useRef<DrumSynthController | null>(null);

  // Sync incoming pattern prop when no local optimistic writes are in flight
  useEffect(() => {
    latestPropPatternRef.current = pattern;
    if (pendingWritesRef.current === 0) {
      patternRef.current = pattern;
      setLocalPattern(pattern);
    }
  }, [pattern]);

  // Sync preview BPM when the parent section/feeder BPM changes
  useEffect(() => {
    const clamped = clampBpm(bpm);
    setPreviewBpm(clamped);
    setBpmDraft(String(clamped));
  }, [bpm]);

  // Keep running synth synced with live pattern/BPM edits
  useEffect(() => {
    synthRef.current?.update(localPattern, previewBpm);
  }, [localPattern, previewBpm]);

  // Dispose Web Audio engine cleanly on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      synthRef.current?.dispose();
      synthRef.current = null;
    };
  }, []);

  const timeSignature = resolveTimeSignature(localPattern.timeSignature);
  const meterSpec = getTimeSignatureSpec(timeSignature);
  const effectiveSub = normalizePatternSubdivision(localPattern.subdivision, timeSignature);
  const totalSteps = getTotalSteps(localPattern.bars, effectiveSub, timeSignature);
  const stepsPerBar = getStepsPerBar(effectiveSub, timeSignature);
  const stepsPerBeat = getStepsPerBeat(effectiveSub, timeSignature);
  const stepLabels = useMemo(
    () => getStepLabels(localPattern.bars, effectiveSub, timeSignature),
    [localPattern.bars, effectiveSub, timeSignature],
  );

  function applyPatternUpdate(updater: (current: DrumPattern) => DrumPattern) {
    const next = updater(patternRef.current);
    patternRef.current = next;
    setLocalPattern(next);
    pendingWritesRef.current += 1;

    void Promise.resolve(onChange(updater)).then(
      (ok) => {
        pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
        if (mountedRef.current && pendingWritesRef.current === 0 && ok === false) {
          patternRef.current = latestPropPatternRef.current;
          setLocalPattern(latestPropPatternRef.current);
        }
      },
      () => {
        pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
        if (mountedRef.current && pendingWritesRef.current === 0) {
          patternRef.current = latestPropPatternRef.current;
          setLocalPattern(latestPropPatternRef.current);
        }
      },
    );
  }

  function handleTogglePlay() {
    if (isPlaying) {
      synthRef.current?.stop();
      setIsPlaying(false);
      setActiveStep(null);
      return;
    }

    if (!synthRef.current) {
      synthRef.current = createDrumSynth();
    }

    const result = synthRef.current.start(
      patternRef.current,
      previewBpm,
      (stepIdx) => {
        if (mountedRef.current) setActiveStep(stepIdx);
      },
      (errMessage) => {
        if (mountedRef.current) {
          setAudioError(errMessage);
          setIsPlaying(false);
          setActiveStep(null);
        }
      },
      () => {
        if (mountedRef.current) {
          setIsPlaying(false);
          setActiveStep(null);
        }
      },
    );

    if (result.ok) {
      setAudioError(null);
      setIsPlaying(true);
    } else {
      setAudioError(result.error ?? 'Web Audio synth unavailable.');
      setIsPlaying(false);
      setActiveStep(null);
    }
  }

  function handleChangeBars(bars: 1 | 2) {
    if (bars === patternRef.current.bars) return;
    applyPatternUpdate((cur) => resizePattern(cur, bars, cur.subdivision, cur.timeSignature));
  }

  function handleChangeSubdivision(subdivision: DrumSubdivision) {
    const curTs = resolveTimeSignature(patternRef.current.timeSignature);
    if (!getTimeSignatureSpec(curTs).supportsTriplet && subdivision === 'triplet') return;
    if (subdivision === normalizePatternSubdivision(patternRef.current.subdivision, curTs)) return;
    applyPatternUpdate((cur) => resizePattern(cur, cur.bars, subdivision, cur.timeSignature));
  }

  function handleChangeTimeSignature(nextTimeSignature: TimeSignature) {
    if (nextTimeSignature === resolveTimeSignature(patternRef.current.timeSignature)) return;
    applyPatternUpdate((cur) => resizePattern(cur, cur.bars, cur.subdivision, nextTimeSignature));
  }

  function handleClear() {
    applyPatternUpdate((cur) =>
      createEmptyPattern(cur.bars, cur.subdivision, resolveTimeSignature(cur.timeSignature)),
    );
  }

  function handleStepBpm(delta: number) {
    setPreviewBpm((prev) => {
      const next = clampBpm(prev + delta);
      setBpmDraft(String(next));
      return next;
    });
  }

  function commitBpmDraft() {
    const trimmed = bpmDraft.trim();
    if (!trimmed) {
      setBpmDraft(String(previewBpm));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setBpmDraft(String(previewBpm));
      return;
    }
    const clamped = clampBpm(parsed);
    setPreviewBpm(clamped);
    setBpmDraft(String(clamped));
  }

  return (
    <div className="drum-notation-studio" data-testid="drum-notation-editor">
      <div className="notation-toolbar">
        <div className="control-cluster">
          <button
            type="button"
            className={`pill-btn ${isPlaying ? 'is-active' : ''}`}
            aria-pressed={isPlaying}
            onClick={handleTogglePlay}
          >
            {isPlaying ? <Square size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            <span>{isPlaying ? 'Stop Preview' : 'Play Preview'}</span>
          </button>

          <div className="synth-bpm-control" role="group" aria-label="Preview BPM">
            <button
              type="button"
              className="pill-btn bpm-step-btn"
              aria-label="Decrease preview BPM"
              onClick={() => handleStepBpm(-5)}
            >
              -5
            </button>
            <input
              type="number"
              className="text-input synth-bpm-input"
              aria-label="Preview BPM"
              min={MIN_BPM}
              max={MAX_BPM}
              value={bpmDraft}
              onChange={(e) => setBpmDraft(e.target.value)}
              onBlur={commitBpmDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitBpmDraft();
                }
              }}
            />
            <span className="synth-bpm-unit">BPM</span>
            <button
              type="button"
              className="pill-btn bpm-step-btn"
              aria-label="Increase preview BPM"
              onClick={() => handleStepBpm(5)}
            >
              +5
            </button>
          </div>
        </div>

        <div className="control-cluster">
          <select
            className="select-input notation-meter-select"
            aria-label="Time signature"
            value={timeSignature}
            onChange={(e) => handleChangeTimeSignature(e.target.value as TimeSignature)}
          >
            {SUPPORTED_TIME_SIGNATURES.map((ts) => (
              <option key={ts} value={ts}>
                {ts}
              </option>
            ))}
          </select>

          <div className="segmented-control" role="group" aria-label="Bar count">
            <button
              type="button"
              className={`pill-btn ${localPattern.bars === 1 ? 'is-active' : ''}`}
              aria-pressed={localPattern.bars === 1}
              onClick={() => handleChangeBars(1)}
            >
              1 Bar
            </button>
            <button
              type="button"
              className={`pill-btn ${localPattern.bars === 2 ? 'is-active' : ''}`}
              aria-pressed={localPattern.bars === 2}
              onClick={() => handleChangeBars(2)}
            >
              2 Bars
            </button>
          </div>

          <div className="segmented-control" role="group" aria-label="Subdivision">
            <button
              type="button"
              className={`pill-btn ${effectiveSub === '16th' ? 'is-active' : ''}`}
              aria-pressed={effectiveSub === '16th'}
              onClick={() => handleChangeSubdivision('16th')}
            >
              16ths
            </button>
            <button
              type="button"
              className={`pill-btn ${effectiveSub === 'triplet' ? 'is-active' : ''}`}
              aria-pressed={effectiveSub === 'triplet'}
              disabled={!meterSpec.supportsTriplet}
              title={
                meterSpec.supportsTriplet
                  ? 'Triplet subdivision'
                  : 'Triplets are available for /4 meters only'
              }
              onClick={() => handleChangeSubdivision('triplet')}
            >
              Triplets
            </button>
          </div>

          <button
            type="button"
            className={`pill-btn ${gridOpen ? 'is-active' : ''}`}
            aria-expanded={gridOpen}
            onClick={() => setGridOpen((prev) => !prev)}
          >
            <Grid3X3 size={15} aria-hidden="true" />
            <span>{gridOpen ? 'Hide Grid' : 'Edit Grid'}</span>
            {gridOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
          </button>

          {gridOpen && (
            <button
              type="button"
              className="pill-btn icon-button-danger"
              onClick={handleClear}
              aria-label="Clear pattern"
              title="Clear all notes"
            >
              <Trash2 size={15} aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {audioError && (
        <div className="form-error" role="alert">
          {audioError}
        </div>
      )}

      <DrumStaffSvg
        pattern={localPattern}
        activeStep={activeStep}
        repeatCount={repeatCount}
        title={`${title} drum staff`}
      />

      {gridOpen && (
        <div className="drum-grid-panel" data-testid="drum-grid-panel">
          <div className="drum-grid-legend">
            <span>Tap cells to cycle:</span>
            <span>
              <strong>Hi-Hat:</strong> × Closed → ○ Open → Off
            </span>
            <span>
              <strong>Snare:</strong> ● Normal → &gt; Accent → (o) Ghost → Off
            </span>
            <span>
              <strong>Sticking:</strong> R → L → K → Off
            </span>
          </div>

          <div className="drum-grid-scroll" role="region" aria-label="Drum pattern step grid">
            <div
              className="drum-grid-table"
              style={{ '--step-count': totalSteps } as React.CSSProperties}
            >
              {/* Header row with beat labels */}
              <div className="drum-grid-row drum-grid-header-row">
                <div className="drum-grid-voice-label">Voice</div>
                {stepLabels.map((label, stepIdx) => {
                  const isBeatStart = stepIdx % stepsPerBeat === 0;
                  const isBarStart = stepIdx > 0 && stepIdx % stepsPerBar === 0;
                  return (
                    <div
                      key={`hdr-${stepIdx}`}
                      className={`drum-grid-step-header ${isBeatStart ? 'is-beat-start' : ''} ${isBarStart ? 'is-bar-start' : ''} ${activeStep === stepIdx ? 'is-playing' : ''}`}
                    >
                      {label}
                    </div>
                  );
                })}
              </div>

              {/* 8 Standard Kit Voice Rows */}
              {DRUM_VOICES.map((spec) => {
                const row = localPattern.rows[spec.id];
                return (
                  <div key={spec.id} className="drum-grid-row">
                    <div className="drum-grid-voice-label" title={spec.label}>
                      <span className="voice-short">{spec.shortLabel}</span>
                      <span className="voice-full">{spec.label}</span>
                    </div>
                    {stepLabels.map((label, stepIdx) => {
                      const hit = row?.[stepIdx] ?? null;
                      const isBeatStart = stepIdx % stepsPerBeat === 0;
                      const isBarStart = stepIdx > 0 && stepIdx % stepsPerBar === 0;
                      const barNum = Math.floor(stepIdx / stepsPerBar) + 1;
                      const stateName = getHitStateName(spec.id, hit);

                      return (
                        <button
                          key={`${spec.id}-${stepIdx}`}
                          type="button"
                          className={`drum-grid-cell voice-group-${spec.group} ${hit ? `hit-${hit}` : 'is-off'} ${isBeatStart ? 'is-beat-start' : ''} ${isBarStart ? 'is-bar-start' : ''} ${activeStep === stepIdx ? 'is-playing' : ''}`}
                          aria-label={`${spec.label} bar ${barNum} step ${stepIdx + 1} (${label}): ${stateName}`}
                          aria-pressed={hit !== null}
                          onClick={() =>
                            applyPatternUpdate((cur) => togglePatternVoiceStep(cur, spec.id, stepIdx))
                          }
                        >
                          {getHitGlyph(spec.id, hit)}
                        </button>
                      );
                    })}
                  </div>
                );
              })}

              {/* Sticking Row (R / L / K) */}
              <div className="drum-grid-row drum-grid-sticking-row">
                <div className="drum-grid-voice-label" title="Sticking (R / L / K)">
                  <span className="voice-short">STK</span>
                  <span className="voice-full">Sticking</span>
                </div>
                {stepLabels.map((label, stepIdx) => {
                  const mark = localPattern.sticking?.[stepIdx] ?? null;
                  const isBeatStart = stepIdx % stepsPerBeat === 0;
                  const isBarStart = stepIdx > 0 && stepIdx % stepsPerBar === 0;
                  const barNum = Math.floor(stepIdx / stepsPerBar) + 1;

                  return (
                    <button
                      key={`stick-${stepIdx}`}
                      type="button"
                      className={`drum-grid-cell sticking-cell ${mark ? `stick-${mark.toLowerCase()}` : 'is-off'} ${isBeatStart ? 'is-beat-start' : ''} ${isBarStart ? 'is-bar-start' : ''} ${activeStep === stepIdx ? 'is-playing' : ''}`}
                      aria-label={`Sticking bar ${barNum} step ${stepIdx + 1} (${label}): ${mark ?? 'off'}`}
                      aria-pressed={mark !== null}
                      onClick={() =>
                        applyPatternUpdate((cur) => togglePatternStickingStep(cur, stepIdx))
                      }
                    >
                      {mark ?? ''}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
