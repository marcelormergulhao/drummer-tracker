/** Consolidated full-width Song Studio header tile combining song metadata, actions, compact L1–L5 mastery pills, and conditional Cold Recall SM-2 strip. */
import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarClock, Pencil, Trash2 } from 'lucide-react';
import type { Section, Song, SongStatus } from '../domain/types';
import type { SongPatch } from '../storage/db';
import {
  computeSongMastery,
  createInitialColdRecallSm2,
  rateSm2,
  toggleSongMasteryGate,
  type ManualMasteryGate,
  type Sm2Rating,
} from '../domain/practiceEngine';
import { Sm2RatingButtons } from './Sm2RatingButtons';

export interface SongMetadataTileProps {
  song: Song;
  sections: Section[];
  onBack: () => void;
  onEditSong: () => void;
  onDeleteSong: () => void;
  onChangeStatus: (status: SongStatus) => Promise<boolean> | void;
  onPatchSong: (patch: SongPatch) => Promise<boolean> | void;
}

const MANUAL_PILLS: {
  gate: ManualMasteryGate;
  code: 'L3' | 'L4' | 'L5';
  caption: string;
  testId: string;
  ariaLabel: string;
  title: string;
}[] = [
  {
    gate: 'l3PlayAlong',
    code: 'L3',
    caption: 'Play-Along',
    testId: 'mastery-pill-l3',
    ariaLabel: 'L3 Play-Along: full song with drums',
    title: 'L3 · Full Play-Along: tap to toggle when you can play the full song with drums',
  },
  {
    gate: 'l4Drumless',
    code: 'L4',
    caption: 'Drumless',
    testId: 'mastery-pill-l4',
    ariaLabel: 'L4 Drumless Lock: play full song on drumless stem',
    title: 'L4 · Drumless Lock: tap to toggle when you can hold the full song on a drumless track (activates Cold Recall SM-2)',
  },
  {
    gate: 'l5ColdRecall',
    code: 'L5',
    caption: 'Recall',
    testId: 'mastery-pill-l5',
    ariaLabel: 'L5 Recall (14-day Cold Recall): promote to Mastered',
    title: 'L5 · Cold Recall (14d): tap to promote song to Mastered and schedule 14-day Cold Recall SM-2',
  },
];

export function SongMetadataTile({
  song,
  sections,
  onBack,
  onEditSong,
  onDeleteSong,
  onChangeStatus,
  onPatchSong,
}: SongMetadataTileProps) {
  const mastery = useMemo(() => computeSongMastery(song, sections), [song, sections]);
  const coldRecallActive = song.l4Drumless || song.l5ColdRecall;

  // Guard per manual gate so rapid double-taps on one pill do not race while L3->L4->L5 sequential taps remain instant.
  const busyGatesRef = useRef<Record<ManualMasteryGate, boolean>>({
    l3PlayAlong: false,
    l4Drumless: false,
    l5ColdRecall: false,
  });
  const [busyGates, setBusyGates] = useState<Record<ManualMasteryGate, boolean>>({
    l3PlayAlong: false,
    l4Drumless: false,
    l5ColdRecall: false,
  });

  async function handleToggleGate(gate: ManualMasteryGate) {
    if (busyGatesRef.current[gate]) return;
    busyGatesRef.current[gate] = true;
    setBusyGates((prev) => ({ ...prev, [gate]: true }));
    try {
      await onPatchSong((cur) => toggleSongMasteryGate(cur, gate, !cur[gate]));
    } finally {
      busyGatesRef.current[gate] = false;
      setBusyGates((prev) => ({ ...prev, [gate]: false }));
    }
  }

  function handleRateColdRecall(rating: Sm2Rating) {
    return onPatchSong((cur) => ({
      ...cur,
      sm2: rateSm2(cur.sm2 ?? createInitialColdRecallSm2(), rating),
    }));
  }

  const scopeText =
    mastery.gateSectionCount === 0
      ? 'sections (add sections to track)'
      : mastery.usingAllSectionsFallback
        ? 'sections (all-sections fallback — no Hotspots flagged)'
        : mastery.gateSectionCount === 1
          ? 'Hotspot'
          : 'Hotspots';

  const l1Label = `L1 Decoded (≥70% target BPM): ${mastery.decodedCount}/${mastery.gateSectionCount} ${scopeText} — ${mastery.l1Decoded ? 'Reached' : 'Not yet reached'}`;
  const l2Label = `L2 Up to Speed (100% target BPM): ${mastery.atSpeedCount}/${mastery.gateSectionCount} ${scopeText} — ${mastery.l2UpToSpeed ? 'Reached' : 'Not yet reached'}`;

  return (
    <section
      className="studio-card song-metadata-tile"
      data-testid="song-metadata-tile"
      aria-label={`Song Metadata for ${song.title}`}
    >
      <div className="song-meta-main">
        <div className="song-meta-identity">
          <button type="button" className="btn-secondary song-meta-back-btn" onClick={onBack}>
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to Songs</span>
          </button>

          <div className="song-meta-title-wrap">
            <h1 className="song-meta-title">{song.title}</h1>
            <div className="song-meta-sub">
              <span className="song-meta-artist">{song.artist}</span>
              <span className="bpm-chip">{song.bpm} BPM</span>
            </div>
          </div>
        </div>

        <div
          className="mastery-pills-row"
          role="group"
          aria-label="Song mastery gates L1 to L5"
          data-testid="mastery-pills"
        >
          <div
            role="img"
            className={`mastery-pill is-auto ${mastery.l1Decoded ? 'is-reached' : ''}`}
            data-testid="mastery-pill-l1"
            data-reached={String(mastery.l1Decoded)}
            aria-label={l1Label}
            title={l1Label}
          >
            <span className="mastery-pill-code">L1</span>
            <span className="mastery-pill-caption">
              {mastery.decodedCount}/{mastery.gateSectionCount}
            </span>
          </div>

          <div
            role="img"
            className={`mastery-pill is-auto ${mastery.l2UpToSpeed ? 'is-reached' : ''}`}
            data-testid="mastery-pill-l2"
            data-reached={String(mastery.l2UpToSpeed)}
            aria-label={l2Label}
            title={l2Label}
          >
            <span className="mastery-pill-code">L2</span>
            <span className="mastery-pill-caption">
              {mastery.atSpeedCount}/{mastery.gateSectionCount}
            </span>
          </div>

          {MANUAL_PILLS.map(({ gate, code, caption, testId, ariaLabel, title }) => {
            const reached = song[gate];
            return (
              <button
                key={gate}
                type="button"
                className={`mastery-pill is-toggle ${reached ? 'is-reached' : ''}`}
                data-testid={testId}
                data-reached={String(reached)}
                aria-pressed={reached}
                aria-label={ariaLabel}
                title={title}
                disabled={busyGates[gate]}
                onClick={() => void handleToggleGate(gate)}
              >
                <span className="mastery-pill-code">{code}</span>
                <span className="mastery-pill-caption">{caption}</span>
              </button>
            );
          })}
        </div>

        <div className="song-meta-actions">
          <select
            className="select-input status-select"
            aria-label={`Status for ${song.title}`}
            value={song.status}
            onChange={(e) => void onChangeStatus(e.target.value as SongStatus)}
          >
            <option value="backlog">Backlog</option>
            <option value="active">Active</option>
            <option value="review">Review</option>
            <option value="mastered">Mastered</option>
          </select>

          <button
            type="button"
            className="icon-button"
            aria-label={`Edit ${song.title}`}
            title="Edit song details"
            onClick={onEditSong}
          >
            <Pencil size={18} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="icon-button icon-button-danger"
            aria-label={`Delete ${song.title}`}
            title="Delete song"
            onClick={onDeleteSong}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {coldRecallActive && (
        <div className="sm2-inline-box cold-recall-strip" data-testid="cold-recall-sm2-box">
          <div className="cold-recall-strip-info">
            <span className="sm2-inline-title">
              <CalendarClock size={15} aria-hidden="true" className="cold-recall-icon" />
              <strong>Cold Recall SM-2</strong>
            </span>
            <span className="sm2-inline-meta">
              {song.sm2
                ? `Due ${song.sm2.dueDate} · ${song.sm2.intervalDays}d interval · EF ${song.sm2.easeFactor.toFixed(2)}`
                : 'Ready (14d Cold Recall) · Rate a cold pass to schedule next review'}
            </span>
          </div>
          <Sm2RatingButtons
            ariaLabel="Rate whole-song cold recall"
            onRate={handleRateColdRecall}
          />
        </div>
      )}
    </section>
  );
}
