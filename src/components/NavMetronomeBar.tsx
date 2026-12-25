/** Persistent sticky navigation bar metronome control strip synced to the shared Web Audio metronome controller. */
import { Play, Square, VolumeX } from 'lucide-react';
import { getMetronomeStepsPerBeat } from '../domain/metronome';
import { useMetronomeTick, type SharedMetronomeController } from '../hooks/useSharedMetronome';

const BEATS = [1, 2, 3, 4] as const;

interface NavMetronomeBarProps {
  metronome: SharedMetronomeController;
}

export function NavMetronomeBar({ metronome }: NavMetronomeBarProps) {
  const tick = useMetronomeTick(metronome);
  const isMutedBar = Boolean(metronome.isPlaying && metronome.gapClick.enabled && tick?.isMutedBar);
  const stepsPerBeat = getMetronomeStepsPerBeat(metronome.subdivision);

  return (
    <div
      className={`nav-metronome-bar ${metronome.isPlaying ? 'is-running' : ''} ${isMutedBar ? 'is-muted-bar' : ''}`}
      data-testid="nav-metronome-bar"
      role="toolbar"
      aria-label="Persistent Metronome"
    >
      <button
        type="button"
        className={`nav-metro-btn nav-metro-play ${metronome.isPlaying ? 'is-running' : ''}`}
        aria-pressed={metronome.isPlaying}
        aria-label={metronome.isPlaying ? 'Stop click' : 'Start click'}
        onClick={() => metronome.togglePlay()}
      >
        {metronome.isPlaying ? (
          <Square size={15} aria-hidden="true" />
        ) : (
          <Play size={15} aria-hidden="true" />
        )}
        <span>{metronome.isPlaying ? 'Stop' : 'Start'}</span>
      </button>

      <div className="nav-metro-bpm-group" role="group" aria-label="Tempo controls">
        <button
          type="button"
          className="nav-metro-btn nav-metro-nudge"
          aria-label="Decrease tempo by 5 BPM"
          onClick={() => metronome.nudgeBpm(-5)}
        >
          -5
        </button>
        <button
          type="button"
          className="nav-metro-btn nav-metro-nudge"
          aria-label="Decrease tempo by 1 BPM"
          onClick={() => metronome.nudgeBpm(-1)}
        >
          -1
        </button>
        <span className="nav-metro-bpm" data-testid="nav-metronome-bpm">
          {metronome.bpm} <span className="nav-metro-bpm-unit">BPM</span>
        </span>
        <button
          type="button"
          className="nav-metro-btn nav-metro-nudge"
          aria-label="Increase tempo by 1 BPM"
          onClick={() => metronome.nudgeBpm(1)}
        >
          +1
        </button>
        <button
          type="button"
          className="nav-metro-btn nav-metro-nudge"
          aria-label="Increase tempo by 5 BPM"
          onClick={() => metronome.nudgeBpm(5)}
        >
          +5
        </button>
      </div>

      <button
        type="button"
        className={`nav-metro-btn nav-metro-gap ${metronome.gapClick.enabled ? 'is-active' : ''}`}
        aria-pressed={metronome.gapClick.enabled}
        aria-label={`Gap mode ${metronome.gapClick.enabled ? 'on' : 'off'}`}
        title={`Gap Click (${metronome.gapClick.barsOn} ON / ${metronome.gapClick.barsMute} MUTE)`}
        onClick={metronome.toggleGapMode}
      >
        <VolumeX size={15} aria-hidden="true" />
        <span>Gap</span>
      </button>

      <div
        className={`nav-metro-pulse ${isMutedBar ? 'is-muted-bar' : ''}`}
        role="group"
        aria-label="Metronome beat pulse"
        data-testid="nav-metronome-pulse"
        data-muted-bar={isMutedBar ? 'true' : 'false'}
      >
        {BEATS.map((beatNum) => {
          const active = metronome.isPlaying && tick?.beat === beatNum;
          const mainLevel = metronome.accents[(beatNum - 1) * stepsPerBeat] ?? 'normal';
          return (
            <span
              key={beatNum}
              data-beat={beatNum}
              data-active={active ? 'true' : 'false'}
              className={`nav-beat-dot ${mainLevel === 'accent' ? 'is-accent-dot' : ''} ${mainLevel === 'mute' ? 'is-muted-dot' : ''} ${active ? 'is-lit' : ''} ${isMutedBar && active ? 'is-gap-lit' : ''}`}
            >
              {beatNum}
            </span>
          );
        })}
      </div>
    </div>
  );
}
