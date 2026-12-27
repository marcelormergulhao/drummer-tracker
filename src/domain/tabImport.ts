/** Pure Guitar Pro / MusicXML drum-track analyzer: sections, multi-meter grooves, technique tags, hotspots, and YouTube offset math. */
import type {
  DrumHit,
  DrumPattern,
  DrumSubdivision,
  DrumVoice,
  Section,
  TimeSignature,
} from './types';
import {
  DEFAULT_TIME_SIGNATURE,
  DRUM_VOICES,
  clampRepeatCount,
  getStepsPerBar,
  getTimeSignatureSpec,
  parseTimeSignature,
  resolveTimeSignature,
} from './drumNotation';
import { BUILT_IN_TECHNIQUE_TAGS, makeSectionRecord } from './songStudio';

export const SUPPORTED_TAB_EXTENSIONS = [
  '.gp',
  '.gp5',
  '.gpx',
  '.gp4',
  '.gp3',
  '.musicxml',
  '.mxl',
  '.xml',
] as const;

export const TAB_FILE_ACCEPT = SUPPORTED_TAB_EXTENSIONS.join(',');
export const MAX_TAB_FILE_BYTES = 10 * 1024 * 1024;

export interface ParsedTabHit {
  /** Normalized position within the bar in [0, 1). */
  posInBar: number;
  voice: DrumVoice;
  hit: DrumHit;
}

export interface ParsedTabBar {
  index: number;
  numerator: number;
  denominator: number;
  bpm: number;
  startSec: number;
  durationSec: number;
  marker?: string;
  hits: ParsedTabHit[];
}

export interface ParsedTabTrack {
  index: number;
  name: string;
  noteCount: number;
  bars: ParsedTabBar[];
}

export interface ParsedTabScore {
  title: string;
  artist: string;
  defaultBpm: number;
  tracks: ParsedTabTrack[];
}

export interface ImportedSectionCandidate {
  id: string;
  name: string;
  barStart: number;
  barEnd: number;
  startSec: number;
  endSec: number;
  targetBpm: number;
  isHotspot: boolean;
  hotspotScore: number;
  hotspotReasons: string[];
  tags: string[];
  pattern?: DrumPattern;
  repeatCount: number;
  meterNote?: string;
  included: boolean;
}

export interface TabImportAnalysis {
  title: string;
  artist: string;
  primaryBpm: number;
  trackIndex: number;
  trackName: string;
  usedAutoSegmentation: boolean;
  sections: ImportedSectionCandidate[];
}

export type TabImportMode = 'replace' | 'append';

const BUILT_IN_TAG_SET = new Set<string>(BUILT_IN_TECHNIQUE_TAGS);

const HIT_PRIORITY: Record<DrumHit, number> = {
  ghost: 1,
  hit: 2,
  open: 3,
  accent: 4,
};

export function validateTabFile(file: { name: string; size: number }): string | null {
  const lower = file.name.trim().toLowerCase();
  const supported = SUPPORTED_TAB_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!supported) {
    return `Unsupported file type. Choose a Guitar Pro (${SUPPORTED_TAB_EXTENSIONS.slice(0, 5).join(', ')}) or MusicXML (.musicxml, .mxl, .xml) file.`;
  }
  if (file.size <= 0) {
    return 'Selected tab file is empty.';
  }
  if (file.size > MAX_TAB_FILE_BYTES) {
    return 'Tab file is too large (max 10 MB).';
  }
  return null;
}

export interface MidiHitOptions {
  isGhost?: boolean;
  isAccent?: boolean;
  elementType?: string;
}

export function mapMidiToDrumHit(
  midiNumber: number,
  options: MidiHitOptions = {},
): { voice: DrumVoice; hit: DrumHit } | null {
  const { isGhost = false, isAccent = false, elementType = '' } = options;
  const label = elementType.toLowerCase();

  // Check standard General MIDI percussion note numbers (0-indexed)
  switch (midiNumber) {
    case 35:
    case 36:
      return { voice: 'kick', hit: 'hit' };
    case 37:
    case 38:
    case 39:
    case 40:
      return {
        voice: 'snare',
        hit: isGhost ? 'ghost' : isAccent ? 'accent' : 'hit',
      };
    case 42:
    case 44:
      return { voice: 'hihat', hit: 'hit' };
    case 46:
      return { voice: 'hihat', hit: 'open' };
    case 41:
    case 43:
      return { voice: 'floorTom', hit: 'hit' };
    case 45:
    case 47:
      return { voice: 'midTom', hit: 'hit' };
    case 48:
    case 50:
      return { voice: 'highTom', hit: 'hit' };
    case 49:
    case 52:
    case 55:
    case 57:
      return { voice: 'crash', hit: 'hit' };
    case 51:
    case 53:
    case 59:
      return { voice: 'ride', hit: 'hit' };
    default:
      break;
  }

  // Fallback by articulation elementType name when MIDI number is custom/unset
  if (label.includes('kick') || label.includes('bass drum')) {
    return { voice: 'kick', hit: 'hit' };
  }
  if (label.includes('snare') || label.includes('sidestick')) {
    return {
      voice: 'snare',
      hit: isGhost ? 'ghost' : isAccent ? 'accent' : 'hit',
    };
  }
  if (label.includes('hihat') || label.includes('hi-hat')) {
    return {
      voice: 'hihat',
      hit: label.includes('open') || label.includes('half') ? 'open' : 'hit',
    };
  }
  if (label.includes('floor') || label.includes('low tom')) {
    return { voice: 'floorTom', hit: 'hit' };
  }
  if (label.includes('mid tom') || label.includes('middle tom')) {
    return { voice: 'midTom', hit: 'hit' };
  }
  if (label.includes('high tom')) {
    return { voice: 'highTom', hit: 'hit' };
  }
  if (label.includes('crash') || label.includes('china') || label.includes('splash')) {
    return { voice: 'crash', hit: 'hit' };
  }
  if (label.includes('ride')) {
    return { voice: 'ride', hit: 'hit' };
  }
  return null;
}

function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm) || bpm <= 0) return 120;
  return Math.max(30, Math.min(300, Math.round(bpm)));
}

function normalizeLabel(text?: string): string {
  return (text ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function chooseBarSubdivision(
  hits: ParsedTabHit[],
  timeSignature: TimeSignature,
): DrumSubdivision {
  const spec = getTimeSignatureSpec(timeSignature);
  if (!spec.supportsTriplet || hits.length === 0) return '16th';

  const steps16 = getStepsPerBar('16th', timeSignature);
  const stepsTriplet = getStepsPerBar('triplet', timeSignature);
  let err16 = 0;
  let errTriplet = 0;
  let pureTripletHits = 0;
  let pure16thHits = 0;

  for (const h of hits) {
    const pos = Math.max(0, Math.min(0.9999, h.posInBar));
    const d16 = Math.abs(pos * steps16 - Math.round(pos * steps16)) / steps16;
    const dTriplet = Math.abs(pos * stepsTriplet - Math.round(pos * stepsTriplet)) / stepsTriplet;
    err16 += d16;
    errTriplet += dTriplet;
    if (dTriplet < 0.015 && d16 > 0.02) pureTripletHits += 1;
    if (d16 < 0.015 && dTriplet > 0.02) pure16thHits += 1;
  }

  if (pureTripletHits >= 2 && pureTripletHits > pure16thHits && errTriplet < err16 * 0.85) {
    return 'triplet';
  }
  return '16th';
}

function quantizeSingleBar(
  hits: ParsedTabHit[],
  subdivision: DrumSubdivision,
  timeSignature: TimeSignature,
): DrumPattern {
  const steps = getStepsPerBar(subdivision, timeSignature);
  const rows: Partial<Record<DrumVoice, (DrumHit | null)[]>> = {};

  for (const h of hits) {
    const pos = Math.max(0, Math.min(0.9999, h.posInBar));
    const step = Math.min(steps - 1, Math.max(0, Math.round(pos * steps) % steps));
    const row = (rows[h.voice] ??= Array<DrumHit | null>(steps).fill(null));
    const existing = row[step];
    if (existing === null || HIT_PRIORITY[h.hit] > HIT_PRIORITY[existing]) {
      row[step] = h.hit;
    }
  }

  return {
    bars: 1,
    subdivision,
    ...(timeSignature !== DEFAULT_TIME_SIGNATURE ? { timeSignature } : {}),
    rows,
  };
}

function patternFingerprint(pattern: DrumPattern): string {
  const parts: string[] = [resolveTimeSignature(pattern.timeSignature), pattern.subdivision];
  for (const spec of DRUM_VOICES) {
    const row = pattern.rows[spec.id];
    if (!row) continue;
    const encoded = row.map((h) => (h ? h[0] : '.')).join('');
    parts.push(`${spec.id}:${encoded}`);
  }
  return parts.join('|');
}

function mergeTwoBars(barA: DrumPattern, barB: DrumPattern): DrumPattern {
  const subdivision = barA.subdivision;
  const timeSignature = resolveTimeSignature(barA.timeSignature);
  const stepsPerBar = getStepsPerBar(subdivision, timeSignature);
  const rows: Partial<Record<DrumVoice, (DrumHit | null)[]>> = {};

  for (const spec of DRUM_VOICES) {
    const a = barA.rows[spec.id];
    const b = barB.rows[spec.id];
    if (!a && !b) continue;
    const combined: (DrumHit | null)[] = Array<DrumHit | null>(stepsPerBar * 2).fill(null);
    for (let i = 0; i < stepsPerBar; i += 1) {
      combined[i] = a?.[i] ?? null;
      combined[stepsPerBar + i] = b?.[i] ?? null;
    }
    rows[spec.id] = combined;
  }

  return {
    bars: 2,
    subdivision,
    ...(timeSignature !== DEFAULT_TIME_SIGNATURE ? { timeSignature } : {}),
    rows,
  };
}

function barGrooveBucket(bar: ParsedTabBar): string {
  const counts: Record<DrumVoice, number> = {
    crash: 0,
    ride: 0,
    hihat: 0,
    highTom: 0,
    midTom: 0,
    floorTom: 0,
    snare: 0,
    kick: 0,
  };
  let openHh = 0;
  for (const h of bar.hits) {
    counts[h.voice] += 1;
    if (h.voice === 'hihat' && h.hit === 'open') openHh += 1;
  }

  let leadCymbal = 'none';
  if (counts.ride >= 4) leadCymbal = 'ride';
  else if (counts.crash >= 4) leadCymbal = 'crash';
  else if (counts.hihat >= 3) leadCymbal = openHh >= 2 ? 'hihat-open' : 'hihat';
  else if (counts.highTom + counts.midTom + counts.floorTom >= 4) leadCymbal = 'toms';

  const densityTier = bar.hits.length === 0 ? 0 : bar.hits.length <= 8 ? 1 : bar.hits.length <= 16 ? 2 : 3;
  const bpmBucket = Math.round(clampBpm(bar.bpm) / 10) * 10;
  return `${bar.numerator}/${bar.denominator}|${bpmBucket}|${leadCymbal}|d${densityTier}`;
}

interface RawSegment {
  name: string;
  bars: ParsedTabBar[];
}

function segmentBars(bars: ParsedTabBar[]): { segments: RawSegment[]; usedAutoSegmentation: boolean } {
  if (bars.length === 0) return { segments: [], usedAutoSegmentation: false };

  const markerStarts: { barIdx: number; name: string }[] = [];
  for (let i = 0; i < bars.length; i += 1) {
    const label = normalizeLabel(bars[i].marker);
    if (label) {
      markerStarts.push({ barIdx: i, name: label });
    }
  }

  if (markerStarts.length >= 2) {
    const segments: RawSegment[] = [];
    if (markerStarts[0].barIdx > 0) {
      segments.push({
        name: 'Intro',
        bars: bars.slice(0, markerStarts[0].barIdx),
      });
    }
    for (let i = 0; i < markerStarts.length; i += 1) {
      const start = markerStarts[i].barIdx;
      const end = i + 1 < markerStarts.length ? markerStarts[i + 1].barIdx : bars.length;
      if (end > start) {
        segments.push({
          name: markerStarts[i].name,
          bars: bars.slice(start, end),
        });
      }
    }
    return { segments, usedAutoSegmentation: false };
  }

  // Deterministic groove-change auto-segmentation when <2 markers exist
  const MIN_BARS = 4;
  const MAX_BARS = 16;
  const buckets = bars.map(barGrooveBucket);
  const ranges: { start: number; end: number }[] = [];
  let segStart = 0;

  for (let i = 1; i < bars.length; i += 1) {
    const segLen = i - segStart;
    const prevBucket = buckets[i - 1];
    const curBucket = buckets[i];
    const nextBucket = buckets[i + 1];

    // Split on sustained groove change (at least 2 bars of the new groove, or tempo/meter shift)
    const meterOrTempoShift =
      bars[i].numerator !== bars[i - 1].numerator ||
      bars[i].denominator !== bars[i - 1].denominator ||
      Math.abs(bars[i].bpm - bars[i - 1].bpm) >= 8;
    const sustainedChange = curBucket !== prevBucket && (nextBucket === curBucket || meterOrTempoShift);

    if (segLen >= MAX_BARS || (segLen >= MIN_BARS && sustainedChange)) {
      ranges.push({ start: segStart, end: i });
      segStart = i;
    }
  }
  ranges.push({ start: segStart, end: bars.length });

  // Merge tiny trailing tail (<3 bars) into previous segment if we have >1 segment
  if (ranges.length > 1) {
    const last = ranges[ranges.length - 1];
    if (last.end - last.start < 3) {
      ranges[ranges.length - 2].end = last.end;
      ranges.pop();
    }
  }

  return {
    segments: ranges.map((r, idx) => ({
      name: `Part ${idx + 1}`,
      bars: bars.slice(r.start, r.end),
    })),
    usedAutoSegmentation: true,
  };
}

function dominantBpm(bars: ParsedTabBar[], fallback: number): number {
  const durationByBpm = new Map<number, number>();
  for (const bar of bars) {
    const b = clampBpm(bar.bpm);
    durationByBpm.set(b, (durationByBpm.get(b) ?? 0) + Math.max(0.1, bar.durationSec));
  }
  let bestBpm = clampBpm(fallback);
  let bestDur = -1;
  for (const [b, dur] of durationByBpm.entries()) {
    if (dur > bestDur) {
      bestDur = dur;
      bestBpm = b;
    }
  }
  return bestBpm;
}

function dominantMeter(bars: ParsedTabBar[]): { numerator: number; denominator: number } {
  const counts = new Map<string, { numerator: number; denominator: number; count: number }>();
  for (const bar of bars) {
    const key = `${bar.numerator}/${bar.denominator}`;
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { numerator: bar.numerator, denominator: bar.denominator, count: 1 });
  }
  let best = { numerator: 4, denominator: 4, count: -1 };
  for (const entry of counts.values()) {
    if (entry.count > best.count) best = entry;
  }
  return { numerator: best.numerator, denominator: best.denominator };
}

function hasAnyHit(pattern: DrumPattern): boolean {
  return Object.values(pattern.rows).some((row) => row?.some((h) => h !== null));
}

function extractDominantGroove(
  matchingBars: ParsedTabBar[],
  timeSignature: TimeSignature,
): {
  pattern?: DrumPattern;
  subdivision: DrumSubdivision;
  quantizedBars: DrumPattern[];
} {
  if (matchingBars.length === 0) {
    return { pattern: undefined, subdivision: '16th', quantizedBars: [] };
  }

  const allHits = matchingBars.flatMap((b) => b.hits);
  const subdivision = chooseBarSubdivision(allHits, timeSignature);
  const quantizedBars = matchingBars.map((b) =>
    quantizeSingleBar(b.hits, subdivision, timeSignature),
  );

  // Ignore lone trailing transition fill bar when picking the repeating groove
  const groovePool =
    quantizedBars.length >= 4 ? quantizedBars.slice(0, quantizedBars.length - 1) : quantizedBars;
  const nonEmptyPool = groovePool.filter(hasAnyHit);
  if (nonEmptyPool.length === 0) {
    return { pattern: undefined, subdivision, quantizedBars };
  }

  const fps = nonEmptyPool.map(patternFingerprint);

  // Detect repeating 2-bar alternating phrase (A-B-A-B where A != B)
  if (nonEmptyPool.length >= 4) {
    const pairCounts = new Map<string, { count: number; a: DrumPattern; b: DrumPattern }>();
    for (let i = 0; i < nonEmptyPool.length - 1; i += 2) {
      if (fps[i] === fps[i + 1]) continue;
      const pairKey = `${fps[i]}##${fps[i + 1]}`;
      const existing = pairCounts.get(pairKey);
      if (existing) existing.count += 1;
      else pairCounts.set(pairKey, { count: 1, a: nonEmptyPool[i], b: nonEmptyPool[i + 1] });
    }
    let bestPair: { count: number; a: DrumPattern; b: DrumPattern } | null = null;
    for (const entry of pairCounts.values()) {
      if (entry.count >= 2 && (!bestPair || entry.count > bestPair.count)) {
        bestPair = entry;
      }
    }
    if (bestPair) {
      return {
        pattern: mergeTwoBars(bestPair.a, bestPair.b),
        subdivision,
        quantizedBars,
      };
    }
  }

  // Otherwise choose the most repeated 1-bar groove
  const counts = new Map<string, { count: number; pattern: DrumPattern }>();
  for (let i = 0; i < nonEmptyPool.length; i += 1) {
    const key = fps[i];
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { count: 1, pattern: nonEmptyPool[i] });
  }
  let best = nonEmptyPool[0];
  let bestCount = -1;
  for (const entry of counts.values()) {
    if (entry.count > bestCount) {
      bestCount = entry.count;
      best = entry.pattern;
    }
  }

  return { pattern: best, subdivision, quantizedBars };
}

function analyzeSectionTechniques(
  bars: ParsedTabBar[],
  quantizedBars: DrumPattern[],
  subdivision: DrumSubdivision,
  sectionBpm: number,
  songBpm: number,
  isOddOrUnsupportedMeter: boolean,
): { tags: string[]; score: number; reasons: string[] } {
  const detected = new Set<string>();
  const reasons: string[] = [];
  let score = 0;

  let hasGhost = false;
  let hasOpenHh = false;
  let hasKickDoubles = false;
  let hasTomFill = false;
  let hasCrashRide = false;
  let hasRideControl = false;
  let has16thStamina = false;
  let hasLinearFill = false;
  let hasRudiments = false;
  let syncopatedBars = 0;
  let halfTimeBars = 0;
  let peakHitsPerBar = 0;
  let maxConsecutive16ths = 0;

  for (const bar of bars) {
    // Normalize bar hit density to a 4-quarter-note bar so longer meters (e.g. 12/8 = 6 quarters) don't false-positive
    const barQuarters = Math.max(1, bar.numerator * (4 / Math.max(1, bar.denominator)));
    const normalizedHits = (bar.hits.length * 4) / barQuarters;
    peakHitsPerBar = Math.max(peakHitsPerBar, normalizedHits);
    for (const h of bar.hits) {
      if (h.voice === 'snare' && h.hit === 'ghost') hasGhost = true;
      if (h.voice === 'hihat' && h.hit === 'open') hasOpenHh = true;
    }
  }

  for (const qp of quantizedBars) {
    const qpTs = resolveTimeSignature(qp.timeSignature);
    const qpSpec = getTimeSignatureSpec(qpTs);
    const steps = getStepsPerBar(qp.subdivision, qpTs);
    const kick = qp.rows.kick ?? [];
    const snare = qp.rows.snare ?? [];
    const hihat = qp.rows.hihat ?? [];
    const crash = qp.rows.crash ?? [];
    const ride = qp.rows.ride ?? [];
    const highTom = qp.rows.highTom ?? [];
    const midTom = qp.rows.midTom ?? [];
    const floorTom = qp.rows.floorTom ?? [];

    // Kick doubles (adjacent 16th steps)
    if (qp.subdivision === '16th') {
      for (let i = 0; i < steps - 1; i += 1) {
        if (kick[i] && kick[i + 1]) {
          hasKickDoubles = true;
          break;
        }
      }
    }

    // Cymbal patterns
    if (crash.filter(Boolean).length >= 4) hasCrashRide = true;
    if (ride.filter(Boolean).length >= 4) hasRideControl = true;

    // Tom fills
    const tomCount =
      highTom.filter(Boolean).length +
      midTom.filter(Boolean).length +
      floorTom.filter(Boolean).length;
    if (tomCount >= 3) hasTomFill = true;

    // Snare rudiment density
    const snareHits = snare.filter(Boolean).length;
    const snareAccentsOrGhosts = snare.filter((h) => h === 'accent' || h === 'ghost').length;
    if (snareHits >= 8 && snareAccentsOrGhosts >= 2) hasRudiments = true;

    // Stamina / continuous 16th runs
    let run = 0;
    let activeSteps = 0;
    let singleVoiceSteps = 0;
    let hasKickInBar = false;
    let hasHandInBar = false;
    let offbeatSyncopation = false;

    for (let i = 0; i < steps; i += 1) {
      const voicesAtStep = [
        kick[i],
        snare[i],
        hihat[i],
        crash[i],
        ride[i],
        highTom[i],
        midTom[i],
        floorTom[i],
      ].filter(Boolean).length;

      if (voicesAtStep > 0) {
        activeSteps += 1;
        run += 1;
        maxConsecutive16ths = Math.max(maxConsecutive16ths, run);
        if (voicesAtStep === 1) singleVoiceSteps += 1;
      } else {
        run = 0;
      }

      if (kick[i]) hasKickInBar = true;
      if (snare[i] || highTom[i] || midTom[i] || floorTom[i]) hasHandInBar = true;

      const isOffbeatStep =
        qp.subdivision === '16th' &&
        (qpSpec.denominator === 8 ? i % 2 === 1 : i % 4 === 1 || i % 4 === 3);
      if (isOffbeatStep) {
        if (kick[i] || snare[i] === 'accent') {
          offbeatSyncopation = true;
        }
      }
    }

    const hihatStaminaThreshold = Math.round(12 * (steps / 16));
    if (
      qp.subdivision === '16th' &&
      (run >= 8 ||
        maxConsecutive16ths >= 8 ||
        (hihat.filter(Boolean).length >= hihatStaminaThreshold && sectionBpm >= 115))
    ) {
      has16thStamina = true;
    }

    if (activeSteps >= 8 && hasKickInBar && hasHandInBar && singleVoiceSteps / activeSteps >= 0.8) {
      hasLinearFill = true;
    }

    if (offbeatSyncopation) syncopatedBars += 1;

    // Half-time backbeat check (4/4 only: snare on beat 3, none on beats 2 & 4)
    if (qpTs === '4/4') {
      const beat2 = qp.subdivision === '16th' ? 4 : 3;
      const beat3 = qp.subdivision === '16th' ? 8 : 6;
      const beat4 = qp.subdivision === '16th' ? 12 : 9;
      if (snare[beat3] && !snare[beat2] && !snare[beat4]) {
        halfTimeBars += 1;
      }
    }
  }

  if (hasGhost) {
    detected.add('Ghost Notes');
    score += 2;
    reasons.push('Ghost notes');
  }
  if (hasKickDoubles) {
    detected.add('Kick Doubles');
    score += 3;
    reasons.push('Kick doubles');
  }
  if (has16thStamina) {
    detected.add('16th Stamina');
    score += 2;
  }
  if (hasCrashRide) detected.add('Crash Ride');
  if (hasRideControl) detected.add('Ride Control');
  if (hasOpenHh) detected.add('Open Hi-Hat');
  if (hasTomFill) {
    detected.add('Tom Fills');
    score += 2.5;
    reasons.push('Tom fills');
  }
  if (hasLinearFill) {
    detected.add('Linear Fill');
    score += 2.5;
    reasons.push('Linear fill');
  }
  if (subdivision === 'triplet') {
    detected.add('Triplets / Shuffle');
    score += 1;
  }
  if (hasRudiments) {
    detected.add('Rudiments');
    score += 1.5;
  }
  if (syncopatedBars >= 2) {
    detected.add('Syncopation');
    score += 1.5;
  }

  const tempoShift = Math.abs(sectionBpm - songBpm) >= 8;
  const isHalfTime =
    (quantizedBars.length > 0 && halfTimeBars / quantizedBars.length >= 0.5) ||
    sectionBpm <= songBpm * 0.82;
  if (isHalfTime) {
    detected.add('Half-Time Shift');
    score += 1.5;
  }
  if (tempoShift) {
    score += 2.5;
    reasons.push('Tempo shift');
  }
  if (isOddOrUnsupportedMeter) {
    score += 3;
    reasons.push('Odd meter');
  }

  // Peak density / fast fills contribution
  if (maxConsecutive16ths >= 10 || peakHitsPerBar >= 20) {
    score += 3;
    if (!reasons.includes('Tom fills')) reasons.unshift('Fast fills');
  } else if (peakHitsPerBar >= 14) {
    score += 1.5;
    if (reasons.length === 0) reasons.push('High density');
  }

  const tags = Array.from(detected).filter((tag) => BUILT_IN_TAG_SET.has(tag));
  return {
    tags,
    score: Math.round(score * 10) / 10,
    reasons: reasons.slice(0, 2),
  };
}

export function analyzeTabTrack(score: ParsedTabScore, trackIndex: number): TabImportAnalysis {
  const track = score.tracks.find((t) => t.index === trackIndex) ?? score.tracks[0];
  if (!track) {
    throw new Error('No drum track found in this file.');
  }

  const primaryBpm = dominantBpm(track.bars, score.defaultBpm);
  const { segments, usedAutoSegmentation } = segmentBars(track.bars);

  const candidates: ImportedSectionCandidate[] = segments.map((seg, idx) => {
    const first = seg.bars[0];
    const last = seg.bars[seg.bars.length - 1];
    const startSec = Math.max(0, Math.floor(first.startSec));
    const endSec = Math.max(startSec + 1, Math.round(last.startSec + last.durationSec));
    const targetBpm = dominantBpm(seg.bars, primaryBpm);
    const meter = dominantMeter(seg.bars);
    const supportedMeter = parseTimeSignature(meter.numerator, meter.denominator);
    const meterNote = supportedMeter
      ? undefined
      : `${meter.numerator}/${meter.denominator} — meter not supported by staff editor`;
    const isOddOrUnsupportedMeter =
      !supportedMeter || getTimeSignatureSpec(supportedMeter).isOddMeter;

    const matchingBars = supportedMeter
      ? seg.bars.filter(
          (b) => b.numerator === meter.numerator && b.denominator === meter.denominator,
        )
      : [];
    const { pattern, subdivision, quantizedBars } = supportedMeter
      ? extractDominantGroove(matchingBars, supportedMeter)
      : { pattern: undefined, subdivision: '16th' as DrumSubdivision, quantizedBars: [] };

    const tech = analyzeSectionTechniques(
      seg.bars,
      quantizedBars,
      subdivision,
      targetBpm,
      primaryBpm,
      isOddOrUnsupportedMeter,
    );

    const sectionBarSpan = seg.bars.length;
    const patternBars = pattern?.bars ?? 1;
    const repeatCount = clampRepeatCount(Math.max(1, Math.round(sectionBarSpan / patternBars)));

    return {
      id: `imp-${idx + 1}`,
      name: seg.name,
      barStart: first.index + 1,
      barEnd: last.index + 1,
      startSec,
      endSec,
      targetBpm,
      isHotspot: false,
      hotspotScore: tech.score,
      hotspotReasons: tech.reasons,
      tags: tech.tags,
      pattern,
      repeatCount,
      meterNote,
      included: true,
    };
  });

  // Auto-flag up to the top 3 hardest sections with positive scores
  const maxHotspots = Math.min(3, Math.max(1, Math.ceil(candidates.length / 3)));
  const ranked = [...candidates]
    .filter((c) => c.hotspotScore > 0)
    .sort((a, b) => b.hotspotScore - a.hotspotScore || a.barStart - b.barStart);

  for (const winner of ranked.slice(0, maxHotspots)) {
    winner.isHotspot = true;
  }

  return {
    title: normalizeLabel(score.title),
    artist: normalizeLabel(score.artist),
    primaryBpm,
    trackIndex: track.index,
    trackName: normalizeLabel(track.name) || 'Drums',
    usedAutoSegmentation,
    sections: candidates,
  };
}

export function applyVideoOffset(
  startSec: number,
  endSec: number,
  offsetSec: number,
): { startSec: number; endSec: number } {
  const delta = Number.isFinite(offsetSec) ? Math.round(offsetSec) : 0;
  const shiftedStart = Math.max(0, Math.round(startSec) + delta);
  const shiftedEnd = Math.max(shiftedStart + 1, Math.round(endSec) + delta);
  return { startSec: shiftedStart, endSec: shiftedEnd };
}

export function getDefaultImportMode(existingSections: Section[]): TabImportMode {
  const hasProgress = existingSections.some(
    (sec) => sec.bestCleanBpm > 0 || sec.screenshots.length > 0,
  );
  return hasProgress ? 'append' : 'replace';
}

export function buildSectionsFromTabDrafts(params: {
  songId: string;
  drafts: ImportedSectionCandidate[];
  offsetSec: number;
  startOrder?: number;
  now?: string;
}): Section[] {
  const now = params.now ?? new Date().toISOString();
  const startOrder = params.startOrder ?? 1;
  const nonce = Math.random().toString(36).slice(2, 6);

  return params.drafts
    .filter((d) => d.included)
    .map((draft, idx) => {
      const { startSec, endSec } = applyVideoOffset(draft.startSec, draft.endSec, params.offsetSec);
      const base = makeSectionRecord({
        id: `sec-${params.songId}-tab-${nonce}-${idx + 1}`,
        songId: params.songId,
        name: normalizeLabel(draft.name) || `Section ${idx + 1}`,
        order: startOrder + idx,
        targetBpm: draft.targetBpm,
        startSec,
        endSec,
        isHotspot: draft.isHotspot,
        tags: draft.tags,
        now,
      });

      const barLabel = `Bars ${draft.barStart}–${draft.barEnd}`;
      const note = draft.meterNote ? `${draft.meterNote} (${barLabel})` : barLabel;
      const repeatCount = clampRepeatCount(draft.repeatCount);

      return {
        ...base,
        note,
        repeatCount,
        ...(draft.pattern ? { pattern: draft.pattern } : {}),
      };
    });
}
