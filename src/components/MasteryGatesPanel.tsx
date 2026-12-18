import { Award, CalendarClock, Check, Circle } from 'lucide-react';
import type { Section, Song } from '../domain/types';
import type { SongPatch } from '../storage/db';
import {
  computeSongMastery,
  createInitialColdRecallSm2,
  rateSm2,
  toggleSongMasteryGate,
  type ManualMasteryGate,
  type Sm2Rating,
} from '../domain/practiceEngine';

interface MasteryGatesPanelProps {
  song: Song;
  sections: Section[];
  onPatchSong: (patch: SongPatch) => Promise<boolean> | void;
}

export function MasteryGatesPanel({ song, sections, onPatchSong }: MasteryGatesPanelProps) {
  const mastery = computeSongMastery(song, sections);
  const coldRecallActive = song.l4Drumless || song.l5ColdRecall;

  function handleToggleGate(gate: ManualMasteryGate, checked: boolean) {
    void onPatchSong((cur) => toggleSongMasteryGate(cur, gate, checked));
  }

  function handleRateColdRecall(rating: Sm2Rating) {
    void onPatchSong((cur) => ({
      ...cur,
      sm2: rateSm2(cur.sm2 ?? createInitialColdRecallSm2(), rating),
    }));
  }

  return (
    <section
      className="studio-card mastery-gates-card"
      data-testid="mastery-gates-panel"
      aria-label="Mastery Gates"
    >
      <div className="mastery-header">
        <div className="mastery-title-row">
          <Award size={18} aria-hidden="true" className="hotspot-icon" />
          <h2>Mastery Gates</h2>
        </div>
        <span
          className={`mastery-badge mastery-level-${mastery.level}`}
          data-testid="mastery-level-badge"
        >
          {mastery.label}
        </span>
      </div>

      {mastery.usingAllSectionsFallback && (
        <p className="mastery-fallback-note">
          No Hotspots flagged — evaluating L1 &amp; L2 across all {mastery.gateSectionCount} sections.
        </p>
      )}

      <ul className="mastery-gates-list">
        <li className={`mastery-gate-row is-auto ${mastery.l0Mapped ? 'is-met' : ''}`}>
          <span className="gate-status-icon" aria-hidden="true">
            {mastery.l0Mapped ? <Check size={15} /> : <Circle size={15} />}
          </span>
          <span className="gate-label">L0 · Mapped</span>
          <span className="gate-meta">
            {sections.length} {sections.length === 1 ? 'section' : 'sections'}
          </span>
        </li>

        <li className={`mastery-gate-row is-auto ${mastery.l1Decoded ? 'is-met' : ''}`}>
          <span className="gate-status-icon" aria-hidden="true">
            {mastery.l1Decoded ? <Check size={15} /> : <Circle size={15} />}
          </span>
          <span className="gate-label">L1 · Decoded (≥70%)</span>
          <span className="gate-meta">
            {mastery.decodedCount}/{mastery.gateSectionCount}
          </span>
        </li>

        <li className={`mastery-gate-row is-auto ${mastery.l2UpToSpeed ? 'is-met' : ''}`}>
          <span className="gate-status-icon" aria-hidden="true">
            {mastery.l2UpToSpeed ? <Check size={15} /> : <Circle size={15} />}
          </span>
          <span className="gate-label">L2 · Up to Speed (100%)</span>
          <span className="gate-meta">
            {mastery.atSpeedCount}/{mastery.gateSectionCount}
          </span>
        </li>

        <li className={`mastery-gate-row is-manual ${song.l3PlayAlong ? 'is-met' : ''}`}>
          <label className="gate-checkbox-label">
            <input
              type="checkbox"
              className="gate-checkbox"
              checked={song.l3PlayAlong}
              onChange={(e) => handleToggleGate('l3PlayAlong', e.target.checked)}
            />
            <span className="gate-label">L3 · Full Play-Along</span>
            <span className="gate-meta">With drums</span>
          </label>
        </li>

        <li className={`mastery-gate-row is-manual ${song.l4Drumless ? 'is-met' : ''}`}>
          <label className="gate-checkbox-label">
            <input
              type="checkbox"
              className="gate-checkbox"
              checked={song.l4Drumless}
              onChange={(e) => handleToggleGate('l4Drumless', e.target.checked)}
            />
            <span className="gate-label">L4 · Drumless Lock</span>
            <span className="gate-meta">Moises / stem</span>
          </label>
        </li>

        <li className={`mastery-gate-row is-manual ${song.l5ColdRecall ? 'is-met' : ''}`}>
          <label className="gate-checkbox-label">
            <input
              type="checkbox"
              className="gate-checkbox"
              checked={song.l5ColdRecall}
              onChange={(e) => handleToggleGate('l5ColdRecall', e.target.checked)}
            />
            <span className="gate-label">L5 · Cold Recall (14d)</span>
            <span className="gate-meta">→ Mastered</span>
          </label>
        </li>
      </ul>

      {coldRecallActive && song.sm2 && (
        <div className="sm2-inline-box cold-recall-box" data-testid="cold-recall-sm2-box">
          <div className="sm2-inline-info">
            <span className="sm2-inline-title">
              <CalendarClock size={14} aria-hidden="true" className="cold-recall-icon" />
              <strong>Cold Recall SM-2</strong>
            </span>
            <span className="sm2-inline-meta">
              Due {song.sm2.dueDate} · {song.sm2.intervalDays}d interval · EF{' '}
              {song.sm2.easeFactor.toFixed(2)}
            </span>
          </div>
          <div className="sm2-rating-row" role="group" aria-label="Rate whole-song cold recall">
            <button
              type="button"
              className="sm2-rate-btn is-hard"
              onClick={() => handleRateColdRecall('hard')}
            >
              Hard
            </button>
            <button
              type="button"
              className="sm2-rate-btn is-good"
              onClick={() => handleRateColdRecall('good')}
            >
              Good
            </button>
            <button
              type="button"
              className="sm2-rate-btn is-easy"
              onClick={() => handleRateColdRecall('easy')}
            >
              Easy
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
