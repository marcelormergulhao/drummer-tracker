/** Lazy-loaded Guitar Pro / MusicXML parser powered by @coderline/alphatab. */
import {
  mapMidiToDrumHit,
  type ParsedTabBar,
  type ParsedTabHit,
  type ParsedTabScore,
  type ParsedTabTrack,
} from './tabImport';

function cleanText(raw?: string | null): string {
  return (raw ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function isGhostDynamics(dynamics: number): boolean {
  // alphaTab DynamicValue enum: PPP=0, PP=1, P=2, MP=3, MF=4, F=5, FF=6, FFF=7
  return dynamics >= 0 && dynamics <= 1;
}

function isAccentDynamics(dynamics: number): boolean {
  return dynamics >= 6;
}

/**
 * Reads a browser File into a Uint8Array with FileReader fallback for older WebViews / jsdom.
 */
export function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer().then((buf) => new Uint8Array(buf));
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Dynamically imports @coderline/alphatab so the parser chunk stays off the initial load path
 * while still being precached offline by the PWA service worker.
 */
export async function parseTabFileBytes(
  bytes: Uint8Array,
  fileName: string,
): Promise<ParsedTabScore> {
  const alphaTab = await import('@coderline/alphatab');

  let score;
  try {
    const settings = new alphaTab.Settings();
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  } catch {
    throw new Error(
      `Could not parse "${fileName}". Make sure it is a valid Guitar Pro or MusicXML file.`,
    );
  }

  const masterBars = score.masterBars ?? [];
  if (masterBars.length === 0) {
    throw new Error(`No measures found in "${fileName}".`);
  }

  // Compute cumulative timeline seconds and bar tempos across masterBars
  const barTimings: {
    index: number;
    numerator: number;
    denominator: number;
    bpm: number;
    startSec: number;
    durationSec: number;
    marker?: string;
    tickDuration: number;
  }[] = [];

  let currentBpm = score.tempo > 0 ? score.tempo : 120;
  let elapsedSec = 0;

  for (let i = 0; i < masterBars.length; i += 1) {
    const mb = masterBars[i];
    const tempoAuto = mb.tempoAutomations?.find((a) => a.value > 0);
    if (tempoAuto) {
      currentBpm = tempoAuto.value;
    }

    const numerator = mb.timeSignatureNumerator > 0 ? mb.timeSignatureNumerator : 4;
    const denominator = mb.timeSignatureDenominator > 0 ? mb.timeSignatureDenominator : 4;
    const tickDuration = Math.max(1, mb.calculateDuration());
    // alphaTab uses 960 ticks per quarter note
    const quarterNotes = tickDuration / 960;
    const durationSec = quarterNotes * (60 / Math.max(30, currentBpm));

    const markerPart = cleanText(mb.section?.marker);
    const textPart = cleanText(mb.section?.text);
    const marker =
      textPart && markerPart && textPart !== markerPart
        ? `${markerPart} ${textPart}`
        : textPart || markerPart || undefined;

    barTimings.push({
      index: i,
      numerator,
      denominator,
      bpm: currentBpm,
      startSec: elapsedSec,
      durationSec,
      marker,
      tickDuration,
    });

    elapsedSec += durationSec;
  }

  const parsedTracks: ParsedTabTrack[] = [];

  for (const track of score.tracks ?? []) {
    const percStaff =
      track.staves?.find((st) => st.isPercussion) ??
      (track.playbackInfo?.primaryChannel === 9 ? track.staves?.[0] : undefined);
    if (!percStaff) continue;

    const articulations = track.percussionArticulations ?? [];
    let noteCount = 0;

    const bars: ParsedTabBar[] = barTimings.map((timing, barIdx) => {
      const staffBar = percStaff.bars?.[barIdx];
      const hits: ParsedTabHit[] = [];

      if (staffBar) {
        for (const voice of staffBar.voices ?? []) {
          for (const beat of voice.beats ?? []) {
            if (beat.isEmpty || beat.isRest) continue;
            const posInBar = Math.max(
              0,
              Math.min(0.9999, (beat.playbackStart ?? 0) / timing.tickDuration),
            );
            for (const note of beat.notes ?? []) {
              if (note.isTieDestination || !note.isVisible) continue;
              const artic =
                note.percussionArticulation >= 0
                  ? articulations[note.percussionArticulation]
                  : undefined;

              const midi = artic?.outputMidiNumber ?? note.realValue ?? 0;

              const mapped = mapMidiToDrumHit(midi, {
                isGhost: Boolean(note.isGhost) || isGhostDynamics(note.dynamics),
                isAccent: Number(note.accentuated ?? 0) > 0 || isAccentDynamics(note.dynamics),
                elementType: artic?.elementType,
              });

              if (mapped) {
                hits.push({
                  posInBar,
                  voice: mapped.voice,
                  hit: mapped.hit,
                });
                noteCount += 1;
              }
            }
          }
        }
      }

      return {
        index: timing.index,
        numerator: timing.numerator,
        denominator: timing.denominator,
        bpm: timing.bpm,
        startSec: timing.startSec,
        durationSec: timing.durationSec,
        marker: timing.marker,
        hits,
      };
    });

    parsedTracks.push({
      index: track.index,
      name: cleanText(track.name) || `Drum Track ${parsedTracks.length + 1}`,
      noteCount,
      bars,
    });
  }

  if (parsedTracks.length === 0) {
    throw new Error('No drum track found in this file.');
  }

  // Sort richest drumkit track first
  parsedTracks.sort((a, b) => b.noteCount - a.noteCount || a.index - b.index);

  return {
    title: cleanText(score.title),
    artist: cleanText(score.artist),
    defaultBpm: score.tempo > 0 ? Math.round(score.tempo) : 120,
    tracks: parsedTracks,
  };
}
