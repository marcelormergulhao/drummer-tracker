import type { DrumHit, DrumPattern, DrumSubdivision, DrumVoice, StickingMark } from './types';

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

export const VOICE_SPEC_MAP: Record<DrumVoice, DrumVoiceSpec> = Object.fromEntries(
  DRUM_VOICES.map((spec) => [spec.id, spec]),
) as Record<DrumVoice, DrumVoiceSpec>;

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

function remapRow(
  source: (DrumHit | null)[],
  oldBars: 1 | 2,
  oldSub: DrumSubdivision,
  newBars: 1 | 2,
  newSub: DrumSubdivision,
): (DrumHit | null)[] {
  const newLength = getTotalSteps(newBars, newSub);
  const result: (DrumHit | null)[] = Array(newLength).fill(null);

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
      const hit = source[beat * oldPerBeat + sub] ?? null;
      if (!hit) continue;
      const mappedSub = Math.min(newPerBeat - 1, Math.round((sub / oldPerBeat) * newPerBeat));
      const targetIdx = beat * newPerBeat + mappedSub;
      const existing = result[targetIdx];
      if (!existing || HIT_PRIORITY[hit] > HIT_PRIORITY[existing]) {
        result[targetIdx] = hit;
      }
    }
  }
  return result;
}

function remapSticking(
  source: (StickingMark | null)[],
  oldBars: 1 | 2,
  oldSub: DrumSubdivision,
  newBars: 1 | 2,
  newSub: DrumSubdivision,
): (StickingMark | null)[] {
  const newLength = getTotalSteps(newBars, newSub);
  const result: (StickingMark | null)[] = Array(newLength).fill(null);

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
      const mark = source[beat * oldPerBeat + sub] ?? null;
      if (!mark) continue;
      const mappedSub = Math.min(newPerBeat - 1, Math.round((sub / oldPerBeat) * newPerBeat));
      const targetIdx = beat * newPerBeat + mappedSub;
      if (!result[targetIdx]) {
        result[targetIdx] = mark;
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
    const remapped = remapRow(row, pattern.bars, pattern.subdivision, bars, subdivision);
    if (remapped.some((hit) => hit !== null)) {
      nextRows[voice.id] = remapped;
    }
  }

  let nextSticking: (StickingMark | null)[] | undefined;
  if (pattern.sticking && pattern.sticking.some((m) => m !== null)) {
    const remapped = remapSticking(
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

export function getStepLabels(bars: 1 | 2, subdivision: DrumSubdivision): string[] {
  const perBar =
    subdivision === 'triplet'
      ? ['1', '&', 'a', '2', '&', 'a', '3', '&', 'a', '4', '&', 'a']
      : ['1', 'e', '&', 'a', '2', 'e', '&', 'a', '3', 'e', '&', 'a', '4', 'e', '&', 'a'];
  return bars === 2 ? [...perBar, ...perBar] : [...perBar];
}

export interface StaffBarline {
  x: number;
  kind: 'start' | 'measure' | 'end';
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
  hasSticking: boolean;
  beatLabelY: number;
  stickingY: number;
}

const STAFF_TOP_Y = 66;
const STAFF_LINE_GAP = 14; // Half-slot = 7px
const UPPER_BEAM_Y = 26;
const UPPER_BEAM_SUB_Y = 33;
const LOWER_BEAM_Y = 148;
const LOWER_BEAM_SUB_Y = 141;
const BEAT_LABEL_Y = 168;
const STICKING_Y = 188;
const LEFT_MARGIN = 16;
const CLEF_X = 28;
const TIME_SIG_X = 50;
const FIRST_NOTE_OFFSET = 78;
const RIGHT_PADDING = 24;
const BAR_GAP = 22;

export function buildDrumStaffLayout(pattern: DrumPattern): DrumStaffLayout {
  const stepsPerBeat = getStepsPerBeat(pattern.subdivision);
  const stepsPerBar = getStepsPerBar(pattern.subdivision);
  const totalSteps = getTotalSteps(pattern.bars, pattern.subdivision);
  const labels = getStepLabels(pattern.bars, pattern.subdivision);

  const stepSpacing =
    pattern.bars === 2
      ? pattern.subdivision === '16th'
        ? 28
        : 34
      : pattern.subdivision === '16th'
        ? 38
        : 46;

  const staffLines = Array.from({ length: 5 }, (_, i) => STAFF_TOP_Y + i * STAFF_LINE_GAP);
  const hasSticking = Boolean(pattern.sticking?.some((m) => m !== null));

  const stepColumns: StaffStepColumn[] = [];
  for (let stepIndex = 0; stepIndex < totalSteps; stepIndex += 1) {
    const barIndex = Math.floor(stepIndex / stepsPerBar);
    const inBar = stepIndex % stepsPerBar;
    const beatIndex = Math.floor(inBar / stepsPerBeat);
    const subIndex = inBar % stepsPerBeat;
    const x = FIRST_NOTE_OFFSET + stepIndex * stepSpacing + barIndex * BAR_GAP;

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
      sticking: pattern.sticking?.[stepIndex] ?? null,
    });
  }

  const lastX = stepColumns[stepColumns.length - 1]?.x ?? FIRST_NOTE_OFFSET;
  const endBarX = lastX + Math.round(stepSpacing * 0.65);
  const width = endBarX + RIGHT_PADDING;
  const height = hasSticking ? 202 : 182;

  const barlines: StaffBarline[] = [{ x: LEFT_MARGIN, kind: 'start' }];
  if (pattern.bars === 2) {
    const bar1End = stepColumns[stepsPerBar - 1].x;
    const bar2Start = stepColumns[stepsPerBar].x;
    barlines.push({ x: Math.round((bar1End + bar2Start) / 2), kind: 'measure' });
  }
  barlines.push({ x: endBarX, kind: 'end' });

  const noteheads: StaffNotehead[] = [];
  const stems: StaffStem[] = [];
  const beams: StaffBeam[] = [];
  const tripletBrackets: StaffTripletBracket[] = [];

  // Track active upper/lower stem positions per step for beat beaming
  const upperStepStem = new Map<number, { x: number; lowestY: number }>();
  const lowerStepStem = new Map<number, { x: number; y: number }>();

  for (let stepIndex = 0; stepIndex < totalSteps; stepIndex += 1) {
    const col = stepColumns[stepIndex];
    const hasOpenHiHat = pattern.rows.hihat?.[stepIndex] === 'open';
    let lowestUpperY: number | null = null;

    for (const spec of DRUM_VOICES) {
      const hit = pattern.rows[spec.id]?.[stepIndex] ?? null;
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
        openRing: isOpen ? { x: col.x, y: UPPER_BEAM_Y - 10 } : undefined,
        accent: isAccent
          ? { x: col.x, y: hasOpenHiHat ? UPPER_BEAM_Y - 20 : UPPER_BEAM_Y - 11 }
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

  // Group stems into beat beams (and triplet brackets)
  const totalBeats = pattern.bars * 4;
  for (let globalBeat = 0; globalBeat < totalBeats; globalBeat += 1) {
    const barIndex = Math.floor(globalBeat / 4);
    const beatIndex = globalBeat % 4;
    const beatStartStep = globalBeat * stepsPerBeat;

    const upperSteps: { step: number; sub: number; x: number }[] = [];
    const lowerSteps: { step: number; sub: number; x: number }[] = [];

    for (let sub = 0; sub < stepsPerBeat; sub += 1) {
      const step = beatStartStep + sub;
      const upper = upperStepStem.get(step);
      if (upper) upperSteps.push({ step, sub, x: upper.x });
      const lower = lowerStepStem.get(step);
      if (lower) lowerSteps.push({ step, sub, x: lower.x });
    }

    if (upperSteps.length >= 2) {
      beams.push({
        barIndex,
        beatIndex,
        layer: 'upper',
        x1: upperSteps[0].x,
        x2: upperSteps[upperSteps.length - 1].x,
        y: UPPER_BEAM_Y,
        level: 1,
      });

      if (pattern.subdivision === '16th') {
        // Draw secondary 16th beams between consecutive 16th-step hits (delta === 1)
        let runStart: number | null = null;
        for (let i = 0; i < upperSteps.length; i += 1) {
          const cur = upperSteps[i];
          const next = upperSteps[i + 1];
          const consecutive = next && next.sub - cur.sub === 1;
          if (consecutive) {
            if (runStart === null) runStart = cur.x;
          } else {
            if (runStart !== null) {
              beams.push({
                barIndex,
                beatIndex,
                layer: 'upper',
                x1: runStart,
                x2: cur.x,
                y: UPPER_BEAM_SUB_Y,
                level: 2,
              });
              runStart = null;
            } else if (cur.sub === 1 || cur.sub === 3) {
              // Short stub beam for isolated off-beat 16th inside a beamed beat
              const stubDir = cur.sub === 3 ? -8 : 8;
              beams.push({
                barIndex,
                beatIndex,
                layer: 'upper',
                x1: Math.min(cur.x, cur.x + stubDir),
                x2: Math.max(cur.x, cur.x + stubDir),
                y: UPPER_BEAM_SUB_Y,
                level: 2,
              });
            }
          }
        }
      }
    }

    if (lowerSteps.length >= 2) {
      beams.push({
        barIndex,
        beatIndex,
        layer: 'lower',
        x1: lowerSteps[0].x,
        x2: lowerSteps[lowerSteps.length - 1].x,
        y: LOWER_BEAM_Y,
        level: 1,
      });
      if (pattern.subdivision === '16th') {
        for (let i = 0; i < lowerSteps.length - 1; i += 1) {
          if (lowerSteps[i + 1].sub - lowerSteps[i].sub === 1) {
            beams.push({
              barIndex,
              beatIndex,
              layer: 'lower',
              x1: lowerSteps[i].x,
              x2: lowerSteps[i + 1].x,
              y: LOWER_BEAM_SUB_Y,
              level: 2,
            });
          }
        }
      }
    }

    if (pattern.subdivision === 'triplet' && (upperSteps.length > 0 || lowerSteps.length > 0)) {
      const x1 = stepColumns[beatStartStep].x - 8;
      const x2 = stepColumns[beatStartStep + stepsPerBeat - 1].x + 8;
      tripletBrackets.push({
        barIndex,
        beatIndex,
        x1,
        x2,
        y: 12,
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
    hasSticking,
    beatLabelY: BEAT_LABEL_Y,
    stickingY: STICKING_Y,
  };
}
