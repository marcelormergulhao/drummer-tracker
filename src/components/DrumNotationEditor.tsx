import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Grid3X3, Play, Square, Trash2 } from 'lucide-react';
import type { DrumHit, DrumPattern, DrumSubdivision, DrumVoice } from '../domain/types';
import {
  DRUM_VOICES,
  createEmptyPattern,
  getStepLabels,
  getStepsPerBar,
  getStepsPerBeat,
  getTotalSteps,
  resizePattern,
  togglePatternStickingStep,
  togglePatternVoiceStep,
} from '../domain/drumNotation';
import { createDrumSynth, type DrumSynthController } from '../audio/drumSynth';
import { DrumStaffSvg } from './DrumStaffSvg';

interface DrumNotationEditorProps {
  pattern: DrumPattern;
  bpm: number;
  title: string;
  defaultGridOpen?: boolean;
  onChange: (next: DrumPattern) => void;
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
  defaultGridOpen = false,
  onChange,
}: DrumNotationEditorProps) {
  const [gridOpen, setGridOpen] = useState(defaultGridOpen);
  const [previewBpm, setPreviewBpm] = useState(bpm);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const synthRef = useRef<DrumSynthController | null>(null);

  // Sync preview BPM when the parent section/feeder BPM changes
  useEffect(() => {
    setPreviewBpm(bpm);
  }, [bpm]);

  // Keep running synth synced with live pattern/BPM edits
  useEffect(() => {
    synthRef.current?.update(pattern, previewBpm);
  }, [pattern, previewBpm]);

  // Dispose Web Audio engine cleanly on unmount
  useEffect(() => {
    return () => {
      synthRef.current?.dispose();
      synthRef.current = null;
    };
  }, []);

  const totalSteps = getTotalSteps(pattern.bars, pattern.subdivision);
  const stepsPerBar = getStepsPerBar(pattern.subdivision);
  const stepsPerBeat = getStepsPerBeat(pattern.subdivision);
  const stepLabels = useMemo(
    () => getStepLabels(pattern.bars, pattern.subdivision),
    [pattern.bars, pattern.subdivision],
  );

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

    const result = synthRef.current.start(pattern, previewBpm, (stepIdx) => {
      setActiveStep(stepIdx);
    });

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
    if (bars === pattern.bars) return;
    onChange(resizePattern(pattern, bars, pattern.subdivision));
  }

  function handleChangeSubdivision(subdivision: DrumSubdivision) {
    if (subdivision === pattern.subdivision) return;
    onChange(resizePattern(pattern, pattern.bars, subdivision));
  }

  function handleClear() {
    onChange(createEmptyPattern(pattern.bars, pattern.subdivision));
  }

  function handleStepBpm(delta: number) {
    setPreviewBpm((prev) => Math.max(40, Math.min(260, prev + delta)));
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

          <div className="synth-bpm-control" aria-label="Preview BPM">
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
              min={40}
              max={260}
              value={previewBpm}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                if (Number.isFinite(parsed) && parsed > 0) {
                  setPreviewBpm(Math.max(40, Math.min(260, Math.round(parsed))));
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
          <div className="segmented-control" role="group" aria-label="Bar count">
            <button
              type="button"
              className={`pill-btn ${pattern.bars === 1 ? 'is-active' : ''}`}
              aria-pressed={pattern.bars === 1}
              onClick={() => handleChangeBars(1)}
            >
              1 Bar
            </button>
            <button
              type="button"
              className={`pill-btn ${pattern.bars === 2 ? 'is-active' : ''}`}
              aria-pressed={pattern.bars === 2}
              onClick={() => handleChangeBars(2)}
            >
              2 Bars
            </button>
          </div>

          <div className="segmented-control" role="group" aria-label="Subdivision">
            <button
              type="button"
              className={`pill-btn ${pattern.subdivision === '16th' ? 'is-active' : ''}`}
              aria-pressed={pattern.subdivision === '16th'}
              onClick={() => handleChangeSubdivision('16th')}
            >
              16ths
            </button>
            <button
              type="button"
              className={`pill-btn ${pattern.subdivision === 'triplet' ? 'is-active' : ''}`}
              aria-pressed={pattern.subdivision === 'triplet'}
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

      <DrumStaffSvg pattern={pattern} activeStep={activeStep} title={`${title} drum staff`} />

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
                const row = pattern.rows[spec.id];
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
                          onClick={() => onChange(togglePatternVoiceStep(pattern, spec.id, stepIdx))}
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
                  const mark = pattern.sticking?.[stepIdx] ?? null;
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
                      onClick={() => onChange(togglePatternStickingStep(pattern, stepIdx))}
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
