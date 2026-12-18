import { useEffect, useState, type KeyboardEvent } from 'react';
import { CheckCircle2, Flame, RotateCcw, Sparkles, TrendingUp } from 'lucide-react';
import type { Section } from '../domain/types';
import type { SectionPatch } from '../storage/db';
import {
  DECODE_THRESHOLD_RATIO,
  MAX_BPM,
  MIN_BPM,
  STREAK_TARGET,
  applyCleanRep,
  applyManualBpms,
  applyMissedRep,
  createInitialHotspotSm2,
  getSectionProgressPercent,
  isHotspotDecoded,
  rateSm2,
  type Sm2Rating,
} from '../domain/practiceEngine';

interface TempoLadderCardProps {
  section: Section;
  onPatchSection: (patch: SectionPatch) => Promise<boolean> | void;
}

const STREAK_INDICES = [0, 1, 2, 3, 4] as const;

export function TempoLadderCard({ section, onPatchSection }: TempoLadderCardProps) {
  const [draftWorking, setDraftWorking] = useState(String(section.workingBpm));
  const [draftBest, setDraftBest] = useState(String(section.bestCleanBpm));
  const [draftTarget, setDraftTarget] = useState(String(section.targetBpm));
  const [celebrationMsg, setCelebrationMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraftWorking(String(section.workingBpm));
  }, [section.id, section.workingBpm]);

  useEffect(() => {
    setDraftBest(String(section.bestCleanBpm));
  }, [section.id, section.bestCleanBpm]);

  useEffect(() => {
    setDraftTarget(String(section.targetBpm));
  }, [section.id, section.targetBpm]);

  useEffect(() => {
    setCelebrationMsg(null);
  }, [section.id]);

  const progressPct = getSectionProgressPercent(section);
  const progressBarWidth = Math.min(100, Math.max(0, progressPct));
  const decodedThresholdBpm = Math.ceil(section.targetBpm * DECODE_THRESHOLD_RATIO);
  const hotspotDecoded = isHotspotDecoded(section);

  function commitBpmField(field: 'workingBpm' | 'bestCleanBpm' | 'targetBpm', raw: string) {
    const trimmed = raw.trim();
    const fallback = section[field];
    const parsed = trimmed === '' ? NaN : Number(trimmed);
    if (!Number.isFinite(parsed)) {
      if (field === 'workingBpm') setDraftWorking(String(fallback));
      else if (field === 'bestCleanBpm') setDraftBest(String(fallback));
      else setDraftTarget(String(fallback));
      return;
    }

    const preview = applyManualBpms(section, { [field]: parsed });
    const nextVal = preview[field];
    if (field === 'workingBpm') setDraftWorking(String(nextVal));
    else if (field === 'bestCleanBpm') setDraftBest(String(nextVal));
    else setDraftTarget(String(nextVal));

    if (nextVal !== fallback || preview.sm2 !== section.sm2) {
      void onPatchSection((cur) => applyManualBpms(cur, { [field]: parsed }));
    }
  }

  function handleBpmKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
    field: 'workingBpm' | 'bestCleanBpm' | 'targetBpm',
    raw: string,
  ) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitBpmField(field, raw);
    }
  }

  function handleCleanRepClick() {
    const willStepUp = section.streak + 1 >= STREAK_TARGET;
    const preview = applyCleanRep(section);
    setCelebrationMsg(
      willStepUp ? `5/5 clean! Stepped up to ${preview.workingBpm} BPM` : null,
    );
    void onPatchSection((cur) => applyCleanRep(cur));
  }

  function handleMissedClick() {
    setCelebrationMsg(null);
    void onPatchSection((cur) => applyMissedRep(cur));
  }

  function handleStepChange(stepBpm: 3 | 5) {
    if (section.stepBpm === stepBpm) return;
    void onPatchSection({ stepBpm });
  }

  function handleRateSm2(rating: Sm2Rating) {
    void onPatchSection((cur) => ({
      ...cur,
      sm2: rateSm2(cur.sm2 ?? createInitialHotspotSm2(), rating),
    }));
  }

  return (
    <section
      className="studio-card tempo-ladder-card"
      data-testid="tempo-ladder-card"
      aria-label="Tempo Ladder"
    >
      <div className="ladder-header">
        <div className="ladder-title-group">
          <span className="eyebrow">Tempo Ladder</span>
          <div className="ladder-heading-row">
            <h2>{section.name}</h2>
            <span
              className={`ladder-pct-badge ${progressPct >= 100 ? 'is-complete' : progressPct >= 70 ? 'is-decoded' : ''}`}
            >
              {progressPct}%
            </span>
          </div>
        </div>

        <div className="step-toggle-group" role="group" aria-label="Tempo step size">
          <button
            type="button"
            className={`step-toggle-btn ${section.stepBpm === 3 ? 'is-active' : ''}`}
            aria-pressed={section.stepBpm === 3}
            onClick={() => handleStepChange(3)}
          >
            +3 BPM
          </button>
          <button
            type="button"
            className={`step-toggle-btn ${section.stepBpm === 5 ? 'is-active' : ''}`}
            aria-pressed={section.stepBpm === 5}
            onClick={() => handleStepChange(5)}
          >
            +5 BPM
          </button>
        </div>
      </div>

      <div className="ladder-progress-wrap">
        <div
          className="ladder-progress-track"
          role="progressbar"
          aria-label="Best clean BPM progress toward target"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressBarWidth}
        >
          <div className="ladder-progress-fill" style={{ width: `${progressBarWidth}%` }} />
          <span
            className="ladder-decode-marker"
            title={`70% decoded threshold (${decodedThresholdBpm} BPM)`}
            aria-hidden="true"
          />
        </div>
        <div className="ladder-progress-caption">
          <span>
            Best Clean <strong>{section.bestCleanBpm}</strong> / {section.targetBpm} BPM
          </span>
          <span>70% unlock: {decodedThresholdBpm} BPM</span>
        </div>
      </div>

      <div className="ladder-bpm-grid">
        <label className="ladder-bpm-box is-working">
          <span>Working BPM</span>
          <input
            type="number"
            min={MIN_BPM}
            max={MAX_BPM}
            className="ladder-bpm-input"
            aria-label="Working BPM"
            value={draftWorking}
            onChange={(e) => setDraftWorking(e.target.value)}
            onBlur={() => commitBpmField('workingBpm', draftWorking)}
            onKeyDown={(e) => handleBpmKeyDown(e, 'workingBpm', draftWorking)}
          />
        </label>

        <label className="ladder-bpm-box">
          <span>Best Clean BPM</span>
          <input
            type="number"
            min={0}
            max={MAX_BPM}
            className="ladder-bpm-input"
            aria-label="Best Clean BPM"
            value={draftBest}
            onChange={(e) => setDraftBest(e.target.value)}
            onBlur={() => commitBpmField('bestCleanBpm', draftBest)}
            onKeyDown={(e) => handleBpmKeyDown(e, 'bestCleanBpm', draftBest)}
          />
        </label>

        <label className="ladder-bpm-box">
          <span>Target BPM</span>
          <input
            type="number"
            min={MIN_BPM}
            max={MAX_BPM}
            className="ladder-bpm-input"
            aria-label="Target BPM"
            value={draftTarget}
            onChange={(e) => setDraftTarget(e.target.value)}
            onBlur={() => commitBpmField('targetBpm', draftTarget)}
            onKeyDown={(e) => handleBpmKeyDown(e, 'targetBpm', draftTarget)}
          />
        </label>
      </div>

      <div className="ladder-streak-row">
        <div className="streak-pips" aria-label={`Clean streak ${section.streak} of ${STREAK_TARGET}`}>
          {STREAK_INDICES.map((idx) => (
            <span
              key={idx}
              className={`streak-pip ${idx < section.streak ? 'is-filled' : ''}`}
              aria-hidden="true"
            />
          ))}
        </div>
        <span className="streak-counter">
          {section.streak} / {STREAK_TARGET}
        </span>
      </div>

      {celebrationMsg && (
        <div className="ladder-celebration" role="status">
          <Sparkles size={16} aria-hidden="true" />
          <span>{celebrationMsg}</span>
        </div>
      )}

      <div className="ladder-actions">
        <button
          type="button"
          className="btn-ladder-clean"
          onClick={handleCleanRepClick}
        >
          <CheckCircle2 size={20} aria-hidden="true" />
          <span>Clean Rep (+1)</span>
        </button>

        <button
          type="button"
          className="btn-ladder-missed"
          onClick={handleMissedClick}
        >
          <RotateCcw size={18} aria-hidden="true" />
          <span>Missed (-5 BPM)</span>
        </button>
      </div>

      {section.isHotspot && (
        <div className="sm2-inline-box" data-testid="hotspot-sm2-box">
          <div className="sm2-inline-info">
            <span className="sm2-inline-title">
              <Flame size={14} aria-hidden="true" className="hotspot-icon" />
              <strong>Hotspot SM-2 Review</strong>
            </span>
            {hotspotDecoded ? (
              <span className="sm2-inline-meta">
                {section.sm2
                  ? `Next due ${section.sm2.dueDate} · ${section.sm2.intervalDays}d interval · EF ${section.sm2.easeFactor.toFixed(2)}`
                  : 'Decoded (≥70%) · Rate a cold pass to schedule next review'}
              </span>
            ) : (
              <span className="sm2-inline-meta">
                <TrendingUp size={13} aria-hidden="true" /> Unlocks at 70% ({decodedThresholdBpm} BPM)
              </span>
            )}
          </div>

          {hotspotDecoded && (
            <div className="sm2-rating-row" role="group" aria-label="Rate hotspot cold review">
              <button
                type="button"
                className="sm2-rate-btn is-hard"
                onClick={() => handleRateSm2('hard')}
              >
                Hard
              </button>
              <button
                type="button"
                className="sm2-rate-btn is-good"
                onClick={() => handleRateSm2('good')}
              >
                Good
              </button>
              <button
                type="button"
                className="sm2-rate-btn is-easy"
                onClick={() => handleRateSm2('easy')}
              >
                Easy
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
