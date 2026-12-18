export type AudioSourceId = 'metronome' | 'drum-synth' | 'youtube' | (string & {});

interface ActiveSource {
  id: AudioSourceId;
  stop: () => void;
}

let activeSource: ActiveSource | null = null;

export function claimAudioSource(id: AudioSourceId, stopFn: () => void): void {
  const previous = activeSource;
  activeSource = { id, stop: stopFn };

  if (previous && (previous.id !== id || previous.stop !== stopFn)) {
    try {
      previous.stop();
    } catch {
      // Never let a broken player teardown block a newly claimed audio source.
    }
  }
}

export function releaseAudioSource(id: AudioSourceId, stopFn?: () => void): void {
  if (!activeSource || activeSource.id !== id) return;
  if (stopFn && activeSource.stop !== stopFn) return;
  activeSource = null;
}

export function stopAllAudioSources(): void {
  const previous = activeSource;
  activeSource = null;
  if (previous) {
    try {
      previous.stop();
    } catch {
      // Ignore teardown errors when stopping all sources.
    }
  }
}

export function getActiveAudioSource(): AudioSourceId | null {
  return activeSource?.id ?? null;
}
