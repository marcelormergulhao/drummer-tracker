import { useMemo } from 'react';
import { Award, ChevronRight } from 'lucide-react';
import type { Section, Song } from '../domain/types';
import {
  DEFAULT_YEARLY_SONG_GOAL,
  computeRepertoireProgress,
  groupSectionsBySong,
} from '../domain/todaySession';

interface RepertoireShelfCardProps {
  songs: Song[];
  sections: Section[];
  onOpenSong: (songId: string) => void;
  yearlyGoal?: number;
}

export function RepertoireShelfCard({
  songs,
  sections,
  onOpenSong,
  yearlyGoal = DEFAULT_YEARLY_SONG_GOAL,
}: RepertoireShelfCardProps) {
  const progress = useMemo(
    () => computeRepertoireProgress(songs, groupSectionsBySong(sections), yearlyGoal),
    [songs, sections, yearlyGoal],
  );

  const featuredSongs = useMemo(
    () =>
      progress.songs
        .filter(({ song, isMastered }) => isMastered || song.status === 'active' || song.status === 'review')
        .slice(0, 8),
    [progress.songs],
  );

  return (
    <section
      className="studio-card repertoire-shelf-card"
      data-testid="repertoire-shelf-card"
      aria-label="12-month repertoire goal"
    >
      <div className="repertoire-shelf-header">
        <div className="repertoire-shelf-title">
          <Award size={18} aria-hidden="true" className="mode-icon-amber" />
          <div>
            <h2>12-Month Repertoire Goal</h2>
            <p className="muted-text">1 full song mastered per month (L5 Cold Recall)</p>
          </div>
        </div>
        <span className="repertoire-goal-pill">
          <strong>
            {progress.masteredCount} / {progress.yearlyGoal}
          </strong>{' '}
          mastered ({progress.goalPercent}%)
        </span>
      </div>

      <div
        className="ladder-progress-track"
        role="progressbar"
        aria-label="12-month repertoire goal progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.goalPercent}
      >
        <div className="ladder-progress-fill" style={{ width: `${progress.goalPercent}%` }} />
      </div>

      <div className="repertoire-breakdown">
        <span className="status-badge status-mastered">Mastered {progress.masteredCount}</span>
        <span className="status-badge status-active">Active {progress.activeCount}</span>
        <span className="status-badge status-review">Review {progress.reviewCount}</span>
        <span className="status-badge status-backlog">Backlog {progress.backlogCount}</span>
      </div>

      {featuredSongs.length > 0 ? (
        <ul className="repertoire-chips" aria-label="Mastered and active songs">
          {featuredSongs.map(({ song, mastery, isMastered }) => (
            <li key={song.id}>
              <button
                type="button"
                className={`repertoire-song-chip ${isMastered ? 'is-mastered' : `status-${song.status}`}`}
                onClick={() => onOpenSong(song.id)}
              >
                <span className={`mastery-badge mastery-level-${mastery.level}`}>{mastery.label}</span>
                <span className="repertoire-chip-title">{song.title}</span>
                <ChevronRight size={14} aria-hidden="true" className="repertoire-chip-arrow" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted-text">Promote a song to Active or Mastered to display it on your 12-month shelf.</p>
      )}
    </section>
  );
}
