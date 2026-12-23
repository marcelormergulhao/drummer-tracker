/** Pure drum notation step-grid transforms, repeat-count clamping, and 5-line SVG staff geometry builder. */
import type { DrumHit, DrumPattern, DrumSubdivision, DrumVoice, StickingMark } from './types';

export const MIN_REPEAT_COUNT = 1;
export const MAX_REPEAT_COUNT = 64;

export function clampRepeatCount(value: number): number {
  if (!Number.isFinite(value)) return MIN_REPEAT_COUNT;
  return Math.max(MIN_REPEAT_COUNT, Math.min(MAX_REPEAT_COUNT, Math.round(value)));
}

export function normalizeRepeatCount(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return clampRepeatCount(value);
}

export interface DrumVoiceSpec {
  id: DrumVoice;
  label: string;
  shortLabel: string;
  group: 'cymbal' | 'tom' | 'snare' | 'kick';
  shape: 'x' | 'oval';
  layer: 'upper' | 'lower';
  /** Half-step staff position relative to top staff line (0 = top line F5, positive = downward, negative = upward). */
  staffSlot: number;
  ledgerLine?: boolean;
}

export const DRUM_VOICES: readonly DrumVoiceSpec[] = [
  { id: 'crash', label: 'Crash', shortLabel: 'CR', group: 'cymbal', shape: 'x', layer: 'upper', staffSlot: -2, ledgerLine: true },
  { id: 'ride', label: 'Ride', shortLabel: 'RD', group: 'cymbal', shape: 'x', layer: 'upper', staffSlot: 0 },
  { id: 'hihat', label: 'Hi-Hat', shortLabel: 'HH', group: 'cymbal', shape: 'x', layer: 'upper', staffSlot: -1 },
  { id: 'highTom', label: 'High Tom', shortLabel: 'HT', group: 'tom', shape: 'oval', layer: 'upper', staffSlot: 1 },
  { id: 'midTom', label: 'Mid Tom', shortLabel: 'MT', group: 'tom', shape: 'oval', layer: 'upper', staffSlot: 2 },
  { id: 'floorTom', label: 'Floor Tom', shortLabel: 'FT', group: 'tom', shape: 'oval', layer: 'upper', staffSlot: 5 },
  { id: 'snare', label: 'Snare', shortLabel: 'SD', group: 'snare', shape: 'oval', layer: 'upper', staffSlot: 3 },
  { id: 'kick', label: 'Kick', shortLabel: 'BD', group: 'kick', shape: 'oval', layer: 'lower', staffSlot: 7 },
] as const;

export function getStepsPerBeat(subdivision: DrumSubdivision): number {
  return subdivision === 'triplet' ? 3 : 4;
}

export function getStepsPerBar(subdivision: DrumSubdivision): number {
  return getStepsPerBeat(subdivision) * 4;
}

export function getTotalSteps(bars: 1 | 2, subdivision: DrumSubdivision): number {
  return bars * getStepsPerBar(subdivision);
}

export function createEmptyPattern(
  bars: 1 | 2 = 1,
  subdivision: DrumSubdivision = '16th',
): DrumPattern {
  return {
    bars,
    subdivision,
    rows: {},
  };
}

export function cycleVoiceStep(voice: DrumVoice, current: DrumHit | null): DrumHit | null {
  if (voice === 'hihat') {
    if (current === null) return 'hit';
    if (current === 'hit') return 'open';
    return null;
  }
  if (voice === 'snare') {
    if (current === null) return 'hit';
    if (current === 'hit') return 'accent';
    if (current === 'accent') return 'ghost';
    return null;
  }
  return current === null ? 'hit' : null;
}

export function cycleStickingStep(current: StickingMark | null): StickingMark | null {
  if (current === null) return 'R';
  if (current === 'R') return 'L';
  if (current === 'L') return 'K';
  return null;
}

const HIT_PRIORITY: Record<DrumHit, number> = {
  ghost: 1,
  hit: 2,
  open: 3,
  accent: 4,
};

function remapTrack<T>(
  source: (T | null)[],
  oldBars: 1 | 2,
  oldSub: DrumSubdivision,
  newBars: 1 | 2,
  newSub: DrumSubdivision,
  shouldReplace: (existing: T, incoming: T) => boolean = () => false,
): (T | null)[] {
  const newLength = getTotalSteps(newBars, newSub);
  const result: (T | null)[] = Array(newLength).fill(null);

  if (oldSub === newSub) {
    const copyLen = Math.min(source.length, newLength);
    for (let i = 0; i < copyLen; i += 1) {
      result[i] = source[i] ?? null;
    }
    return result;
  }

  const oldPerBeat = getStepsPerBeat(oldSub);
  const newPerBeat = getStepsPerBeat(newSub);
  const sharedBeats = Math.min(oldBars, newBars) * 4;

  for (let beat = 0; beat < sharedBeats; beat += 1) {
    for (let sub = 0; sub < oldPerBeat; sub += 1) {
      const value = source[beat * oldPerBeat + sub] ?? null;
      if (value === null) continue;
      const mappedSub = Math.min(newPerBeat - 1, Math.round((sub / oldPerBeat) * newPerBeat));
      const targetIdx = beat * newPerBeat + mappedSub;
      const existing = result[targetIdx];
      if (existing === null || shouldReplace(existing, value)) {
        result[targetIdx] = value;
      }
    }
  }
  return result;
}

export function resizePattern(
  pattern: DrumPattern,
  bars: 1 | 2,
  subdivision: DrumSubdivision,
): DrumPattern {
  const nextRows: Partial<Record<DrumVoice, (DrumHit | null)[]>> = {};

  for (const voice of DRUM_VOICES) {
    const row = pattern.rows[voice.id];
    if (!row) continue;
    const remapped = remapTrack(
      row,
      pattern.bars,
      pattern.subdivision,
      bars,
      subdivision,
      (existing, incoming) => HIT_PRIORITY[incoming] > HIT_PRIORITY[existing],
    );
    if (remapped.some((hit) => hit !== null)) {
      nextRows[voice.id] = remapped;
    }
  }

  let nextSticking: (StickingMark | null)[] | undefined;
  if (pattern.sticking && pattern.sticking.some((m) => m !== null)) {
    const remapped = remapTrack(
      pattern.sticking,
      pattern.bars,
      pattern.subdivision,
      bars,
      subdivision,
    );
    if (remapped.some((m) => m !== null)) {
      nextSticking = remapped;
    }
  }

  return {
    bars,
    subdivision,
    rows: nextRows,
    ...(nextSticking ? { sticking: nextSticking } : {}),
  };
}

export function togglePatternVoiceStep(
  pattern: DrumPattern,
  voice: DrumVoice,
  stepIndex: number,
): DrumPattern {
  const total = getTotalSteps(pattern.bars, pattern.subdivision);
  if (stepIndex < 0 || stepIndex >= total) return pattern;

  const existing = pattern.rows[voice];
  const nextRow: (DrumHit | null)[] = Array.from({ length: total }, (_, idx) => existing?.[idx] ?? null);
  nextRow[stepIndex] = cycleVoiceStep(voice, nextRow[stepIndex]);

  const nextRows = { ...pattern.rows };
  if (nextRow.some((hit) => hit !== null)) {
    nextRows[voice] = nextRow;
  } else {
    delete nextRows[voice];
  }

  return { ...pattern, rows: nextRows };
}

export function togglePatternStickingStep(pattern: DrumPattern, stepIndex: number): DrumPattern {
  const total = getTotalSteps(pattern.bars, pattern.subdivision);
  if (stepIndex < 0 || stepIndex >= total) return pattern;

  const nextSticking: (StickingMark | null)[] = Array.from(
    { length: total },
    (_, idx) => pattern.sticking?.[idx] ?? null,
  );
  nextSticking[stepIndex] = cycleStickingStep(nextSticking[stepIndex]);

  if (!nextSticking.some((mark) => mark !== null)) {
    const { sticking: _removed, ...rest } = pattern;
    return rest;
  }

  return { ...pattern, sticking: nextSticking };
}

export function getStepLabels(bars: number, subdivision: DrumSubdivision): string[] {
  const perBar =
    subdivision === 'triplet'
      ? ['1', '&', 'a', '2', '&', 'a', '3', '&', 'a', '4', '&', 'a']
      : ['1', 'e', '&', 'a', '2', 'e', '&', 'a', '3', 'e', '&', 'a', '4', 'e', '&', 'a'];
  const count = Math.max(1, Math.floor(bars));
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(...perBar);
  }
  return out;
}

/** Picks visual measure count in musical phrase multiples of pattern.bars for wide read-only staves. */
export function computeResponsiveDisplayBars(
  patternBars: 1 | 2,
  containerWidthPx: number,
): 1 | 2 | 4 {
  if (!Number.isFinite(containerWidthPx) || containerWidthPx < 900) {
    return patternBars;
  }
  if (containerWidthPx >= 1400) {
    return 4;
  }
  return 2;
}

export interface StaffBarline {
  x: number;
  kind: 'start' | 'measure' | 'end' | 'repeat-start' | 'repeat-end';
}

export interface StaffRepeatInfo {
  count: number;
  startX: number;
  endX: number;
  dotTopY: number;
  dotBottomY: number;
  badge: {
    x: number;
    y: number;
    width: number;
    height: number;
    textX: number;
    textY: number;
    label: string;
  };
}

export interface StaffStepColumn {
  stepIndex: number;
  barIndex: number;
  beatIndex: number;
  subIndex: number;
  x: number;
  width: number;
  label: string;
  isDownbeat: boolean;
  isBeatStart: boolean;
  sticking: StickingMark | null;
}

export interface StaffNotehead {
  stepIndex: number;
  voice: DrumVoice;
  hit: DrumHit;
  x: number;
  y: number;
  shape: 'x' | 'oval';
  ledgerLine: boolean;
  openRing?: { x: number; y: number };
  accent?: { x: number; y: number };
  ghost: boolean;
}

export interface StaffStem {
  stepIndex: number;
  layer: 'upper' | 'lower';
  x: number;
  y1: number;
  y2: number;
}

export interface StaffBeam {
  barIndex: number;
  beatIndex: number;
  layer: 'upper' | 'lower';
  x1: number;
  x2: number;
  y: number;
  level: 1 | 2;
}

export interface StaffTripletBracket {
  barIndex: number;
  beatIndex: number;
  x1: number;
  x2: number;
  y: number;
  labelX: number;
}

export interface DrumStaffLayout {
  width: number;
  height: number;
  totalSteps: number;
  stepsPerBar: number;
  stepsPerBeat: number;
  staffLines: number[];
  barlines: StaffBarline[];
  clef: { x: number; topY: number; bottomY: number };
  timeSignature: { x: number; topY: number; bottomY: number; numerator: string; denominator: string };
  stepColumns: StaffStepColumn[];
  noteheads: StaffNotehead[];
  stems: StaffStem[];
  beams: StaffBeam[];
  tripletBrackets: StaffTripletBracket[];
  repeat?: StaffRepeatInfo;
  hasSticking: boolean;
  beatLabelY: number;
  stickingY: number;
}

// Vertical tiers top-to-bottom: Triplet(12) < HighAccent(26) < OpenRing(38)/Accent(36) < UpperBeam(48) < Staff(88..144)
const TRIPLET_BRACKET_Y = 12;
const ACCENT_Y_STACKED = 26;
const ACCENT_Y_NORMAL = 36;
const OPEN_RING_Y = 38;
const UPPER_BEAM_Y = 48;
const UPPER_BEAM_SUB_Y = 55;
const STAFF_TOP_Y = 88;
const STAFF_LINE_GAP = 14; // Half-slot = 7px
const LOWER_BEAM_SUB_Y = 163;
const LOWER_BEAM_Y = 170;
const BEAT_LABEL_Y = 190;
const STICKING_Y = 210;
const LEFT_MARGIN = 16;
const CLEF_X = 28;
const TIME_SIG_X = 50;
const REPEAT_START_X = 66;
const FIRST_NOTE_OFFSET = 78;
const FIRST_NOTE_OFFSET_REPEAT = 96;
const RIGHT_PADDING = 24;
const RIGHT_PADDING_REPEAT = 38;
const REPEAT_END_EXTRA_GAP = 14;
const BAR_GAP = 22;

function addLayerBeams(
  beams: StaffBeam[],
  steps: { sub: number; x: number }[],
  barIndex: number,
  beatIndex: number,
  layer: 'upper' | 'lower',
  subdivision: DrumSubdivision,
  primaryY: number,
  secondaryY: number,
) {
  if (steps.length < 2) return;

  beams.push({
    barIndex,
    beatIndex,
    layer,
    x1: steps[0].x,
    x2: steps[steps.length - 1].x,
    y: primaryY,
    level: 1,
  });

  if (subdivision !== '16th') return;

  let runStart: number | null = null;
  for (let i = 0; i < steps.length; i += 1) {
    const cur = steps[i];
    const next = steps[i + 1];
    const consecutive = Boolean(next && next.sub - cur.sub === 1);
    if (consecutive) {
      if (runStart === null) runStart = cur.x;
    } else if (runStart !== null) {
      beams.push({
        barIndex,
        beatIndex,
        layer,
        x1: runStart,
        x2: cur.x,
        y: secondaryY,
        level: 2,
      });
      runStart = null;
    } else if (cur.sub === 1 || cur.sub === 3) {
      // Short 16th stub beam for isolated off-beat 16ths (e.g. '1' + 'a' syncopation)
      const stubDir = cur.sub === 3 ? -8 : 8;
      beams.push({
        barIndex,
        beatIndex,
        layer,
        x1: Math.min(cur.x, cur.x + stubDir),
        x2: Math.max(cur.x, cur.x + stubDir),
        y: secondaryY,
        level: 2,
      });
    }
  }
}

export interface DrumStaffLayoutOptions {
  /** Optional visual display bar count (in phrase multiples of pattern.bars) for wide read-only staves. */
  displayBars?: 1 | 2 | 4;
  /** Optional section repeat count; when > 1, frames the staff with |: / :| repeat barlines and ×N badge. */
  repeatCount?: number;
}

export function buildDrumStaffLayout(
  pattern: DrumPattern,
  options?: DrumStaffLayoutOptions,
): DrumStaffLayout {
  const stepsPerBeat = getStepsPerBeat(pattern.subdivision);
  const stepsPerBar = getStepsPerBar(pattern.subdivision);
  const sourceTotalSteps = getTotalSteps(pattern.bars, pattern.subdivision);
  const requestedBars = options?.displayBars ?? pattern.bars;
  const effectiveBars =
    requestedBars >= pattern.bars && requestedBars % pattern.bars === 0
      ? requestedBars
      : pattern.bars;
  const totalSteps = effectiveBars * stepsPerBar;
  const labels = getStepLabels(effectiveBars, pattern.subdivision);
  const clampedRepeat =
    options?.repeatCount !== undefined && Number.isFinite(options.repeatCount)
      ? clampRepeatCount(options.repeatCount)
      : MIN_REPEAT_COUNT;
  const effectiveRepeatCount = clampedRepeat > 1 ? clampedRepeat : undefined;
  const hasRepeat = effectiveRepeatCount !== undefined;

  const stepSpacing =
    effectiveBars >= 2
      ? pattern.subdivision === '16th'
        ? 28
        : 34
      : pattern.subdivision === '16th'
        ? 38
        : 46;

  const staffLines = Array.from({ length: 5 }, (_, i) => STAFF_TOP_Y + i * STAFF_LINE_GAP);
  const hasSticking = Boolean(pattern.sticking?.some((m) => m !== null));
  const firstNoteOffset = hasRepeat ? FIRST_NOTE_OFFSET_REPEAT : FIRST_NOTE_OFFSET;

  const stepColumns: StaffStepColumn[] = [];
  for (let stepIndex = 0; stepIndex < totalSteps; stepIndex += 1) {
    const barIndex = Math.floor(stepIndex / stepsPerBar);
    const inBar = stepIndex % stepsPerBar;
    const beatIndex = Math.floor(inBar / stepsPerBeat);
    const subIndex = inBar % stepsPerBeat;
    const x = firstNoteOffset + stepIndex * stepSpacing + barIndex * BAR_GAP;
    const sourceStep = stepIndex % sourceTotalSteps;

    stepColumns.push({
      stepIndex,
      barIndex,
      beatIndex,
      subIndex,
      x,
      width: stepSpacing,
      label: labels[stepIndex],
      isDownbeat: inBar === 0,
      isBeatStart: subIndex === 0,
      sticking: pattern.sticking?.[sourceStep] ?? null,
    });
  }

  const lastX = stepColumns[stepColumns.length - 1]?.x ?? firstNoteOffset;
  const endBarX = lastX + Math.round(stepSpacing * 0.65) + (hasRepeat ? REPEAT_END_EXTRA_GAP : 0);
  const width = endBarX + (hasRepeat ? RIGHT_PADDING_REPEAT : RIGHT_PADDING);
  const height = hasSticking ? 224 : 204;

  const barlines: StaffBarline[] = [{ x: LEFT_MARGIN, kind: 'start' }];
  if (hasRepeat) {
    barlines.push({ x: REPEAT_START_X, kind: 'repeat-start' });
  }
  for (let bar = 1; bar < effectiveBars; bar += 1) {
    const prevBarEnd = stepColumns[bar * stepsPerBar - 1].x;
    const nextBarStart = stepColumns[bar * stepsPerBar].x;
    barlines.push({ x: Math.round((prevBarEnd + nextBarStart) / 2), kind: 'measure' });
  }
  barlines.push({ x: endBarX, kind: hasRepeat ? 'repeat-end' : 'end' });

  let repeat: StaffRepeatInfo | undefined;
  if (hasRepeat) {
    const badgeWidth = effectiveRepeatCount >= 10 ? 40 : 34;
    const badgeHeight = 22;
    const badgeX = endBarX - 10;
    const badgeY = 56;
    repeat = {
      count: effectiveRepeatCount,
      startX: REPEAT_START_X,
      endX: endBarX,
      dotTopY: (staffLines[1] + staffLines[2]) / 2,
      dotBottomY: (staffLines[2] + staffLines[3]) / 2,
      badge: {
        x: badgeX,
        y: badgeY,
        width: badgeWidth,
        height: badgeHeight,
        textX: badgeX + badgeWidth / 2,
        textY: badgeY + 15,
        label: `×${effectiveRepeatCount}`,
      },
    };
  }

  const noteheads: StaffNotehead[] = [];
  const stems: StaffStem[] = [];
  const beams: StaffBeam[] = [];
  const tripletBrackets: StaffTripletBracket[] = [];

  const upperStepStem = new Map<number, { x: number; lowestY: number }>();
  const lowerStepStem = new Map<number, { x: number; y: number }>();

  for (let stepIndex = 0; stepIndex < totalSteps; stepIndex += 1) {
    const col = stepColumns[stepIndex];
    const sourceStep = stepIndex % sourceTotalSteps;
    const hasOpenHiHat = pattern.rows.hihat?.[sourceStep] === 'open';
    let lowestUpperY: number | null = null;

    for (const spec of DRUM_VOICES) {
      const hit = pattern.rows[spec.id]?.[sourceStep] ?? null;
      if (!hit) continue;

      const y = STAFF_TOP_Y + spec.staffSlot * (STAFF_LINE_GAP / 2);
      const isOpen = spec.id === 'hihat' && hit === 'open';
      const isAccent = hit === 'accent';
      const isGhost = spec.id === 'snare' && hit === 'ghost';

      noteheads.push({
        stepIndex,
        voice: spec.id,
        hit,
        x: col.x,
        y,
        shape: spec.shape,
        ledgerLine: Boolean(spec.ledgerLine),
        openRing: isOpen ? { x: col.x, y: OPEN_RING_Y } : undefined,
        accent: isAccent
          ? { x: col.x, y: hasOpenHiHat ? ACCENT_Y_STACKED : ACCENT_Y_NORMAL }
          : undefined,
        ghost: isGhost,
      });

      if (spec.layer === 'upper') {
        lowestUpperY = lowestUpperY === null ? y : Math.max(lowestUpperY, y);
      } else {
        const stemX = col.x - 5.5;
        stems.push({
          stepIndex,
          layer: 'lower',
          x: stemX,
          y1: y + 2,
          y2: LOWER_BEAM_Y,
        });
        lowerStepStem.set(stepIndex, { x: stemX, y });
      }
    }

    if (lowestUpperY !== null) {
      const stemX = col.x + 5.5;
      stems.push({
        stepIndex,
        layer: 'upper',
        x: stemX,
        y1: lowestUpperY - 1,
        y2: UPPER_BEAM_Y,
      });
      upperStepStem.set(stepIndex, { x: stemX, lowestY: lowestUpperY });
    }
  }

  const totalBeats = effectiveBars * 4;
  for (let globalBeat = 0; globalBeat < totalBeats; globalBeat += 1) {
    const barIndex = Math.floor(globalBeat / 4);
    const beatIndex = globalBeat % 4;
    const beatStartStep = globalBeat * stepsPerBeat;

    const upperSteps: { sub: number; x: number }[] = [];
    const lowerSteps: { sub: number; x: number }[] = [];

    for (let sub = 0; sub < stepsPerBeat; sub += 1) {
      const step = beatStartStep + sub;
      const upper = upperStepStem.get(step);
      if (upper) upperSteps.push({ sub, x: upper.x });
      const lower = lowerStepStem.get(step);
      if (lower) lowerSteps.push({ sub, x: lower.x });
    }

    addLayerBeams(
      beams,
      upperSteps,
      barIndex,
      beatIndex,
      'upper',
      pattern.subdivision,
      UPPER_BEAM_Y,
      UPPER_BEAM_SUB_Y,
    );
    addLayerBeams(
      beams,
      lowerSteps,
      barIndex,
      beatIndex,
      'lower',
      pattern.subdivision,
      LOWER_BEAM_Y,
      LOWER_BEAM_SUB_Y,
    );

    if (pattern.subdivision === 'triplet' && (upperSteps.length > 0 || lowerSteps.length > 0)) {
      const x1 = stepColumns[beatStartStep].x - 8;
      const x2 = stepColumns[beatStartStep + stepsPerBeat - 1].x + 8;
      tripletBrackets.push({
        barIndex,
        beatIndex,
        x1,
        x2,
        y: TRIPLET_BRACKET_Y,
        labelX: (x1 + x2) / 2,
      });
    }
  }

  return {
    width,
    height,
    totalSteps,
    stepsPerBar,
    stepsPerBeat,
    staffLines,
    barlines,
    clef: {
      x: CLEF_X,
      topY: staffLines[1],
      bottomY: staffLines[3],
    },
    timeSignature: {
      x: TIME_SIG_X,
      topY: staffLines[1] + 4,
      bottomY: staffLines[3] + 4,
      numerator: '4',
      denominator: '4',
    },
    stepColumns,
    noteheads,
    stems,
    beams,
    tripletBrackets,
    ...(repeat ? { repeat } : {}),
    hasSticking,
    beatLabelY: BEAT_LABEL_Y,
    stickingY: STICKING_Y,
  };
}
