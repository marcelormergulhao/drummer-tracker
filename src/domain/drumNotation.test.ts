import { describe, expect, it } from 'vitest';
import type { DrumPattern } from './types';
import {
  DRUM_VOICES,
  buildDrumStaffLayout,
  computeResponsiveDisplayBars,
  createEmptyPattern,
  cycleStickingStep,
  cycleVoiceStep,
  getPatternStepDurationSec,
  getStepLabels,
  getStepsPerBar,
  resizePattern,
  togglePatternStickingStep,
  togglePatternVoiceStep,
} from './drumNotation';

describe('drumNotation pure domain engine', () => {
  it('cycles hihat (off -> hit -> open -> off), snare (off -> hit -> accent -> ghost -> off), binary voices, and sticking', () => {
    // Hi-Hat
    expect(cycleVoiceStep('hihat', null)).toBe('hit');
    expect(cycleVoiceStep('hihat', 'hit')).toBe('open');
    expect(cycleVoiceStep('hihat', 'open')).toBeNull();

    // Snare
    expect(cycleVoiceStep('snare', null)).toBe('hit');
    expect(cycleVoiceStep('snare', 'hit')).toBe('accent');
    expect(cycleVoiceStep('snare', 'accent')).toBe('ghost');
    expect(cycleVoiceStep('snare', 'ghost')).toBeNull();

    // Binary voices
    for (const voice of ['crash', 'ride', 'highTom', 'midTom', 'floorTom', 'kick'] as const) {
      expect(cycleVoiceStep(voice, null)).toBe('hit');
      expect(cycleVoiceStep(voice, 'hit')).toBeNull();
    }

    // Sticking
    expect(cycleStickingStep(null)).toBe('R');
    expect(cycleStickingStep('R')).toBe('L');
    expect(cycleStickingStep('L')).toBe('K');
    expect(cycleStickingStep('K')).toBeNull();
  });

  it('produces correct beat/subdivision labels for 16th and triplet modes across 1 and 2 bars', () => {
    expect(getStepLabels(1, '16th')).toEqual([
      '1', 'e', '&', 'a',
      '2', 'e', '&', 'a',
      '3', 'e', '&', 'a',
      '4', 'e', '&', 'a',
    ]);
    expect(getStepLabels(2, '16th')).toHaveLength(32);

    expect(getStepLabels(1, 'triplet')).toEqual([
      '1', '&', 'a',
      '2', '&', 'a',
      '3', '&', 'a',
      '4', '&', 'a',
    ]);
    expect(getStepLabels(2, 'triplet')).toHaveLength(24);
  });

  // @rule F5-R1 (guard)
  it('creates empty patterns and resizes between 1/2 bars and 16th/triplet preserving downbeats', () => {
    const empty = createEmptyPattern(1, '16th');
    expect(empty.bars).toBe(1);
    expect(empty.subdivision).toBe('16th');
    expect(DRUM_VOICES).toHaveLength(8);

    // Put kick on Beat 1 (0) and snare accent on Beat 2 (4) + sticking R on Beat 1
    let pattern = togglePatternVoiceStep(empty, 'kick', 0);
    pattern = togglePatternVoiceStep(pattern, 'snare', 4);
    pattern = togglePatternVoiceStep(pattern, 'snare', 4); // accent
    pattern = togglePatternStickingStep(pattern, 0); // R

    expect(pattern.rows.kick?.[0]).toBe('hit');
    expect(pattern.rows.snare?.[4]).toBe('accent');
    expect(pattern.sticking?.[0]).toBe('R');

    // Expand 1 bar -> 2 bars (16 -> 32)
    const twoBar = resizePattern(pattern, 2, '16th');
    expect(twoBar.bars).toBe(2);
    expect(twoBar.rows.kick).toHaveLength(32);
    expect(twoBar.rows.kick?.[0]).toBe('hit');
    expect(twoBar.rows.kick?.[16]).toBeNull();
    expect(twoBar.rows.snare?.[4]).toBe('accent');
    expect(twoBar.sticking).toHaveLength(32);
    expect(twoBar.sticking?.[0]).toBe('R');

    // Convert 16th -> triplet (beat 1 = step 0, beat 2 = step 3)
    const triplets = resizePattern(pattern, 1, 'triplet');
    expect(triplets.subdivision).toBe('triplet');
    expect(triplets.rows.kick).toHaveLength(12);
    expect(triplets.rows.kick?.[0]).toBe('hit');
    expect(triplets.rows.snare?.[3]).toBe('accent');
    expect(triplets.sticking).toHaveLength(12);
    expect(triplets.sticking?.[0]).toBe('R');

    // Shrink 2 bars -> 1 bar
    const shrunk = resizePattern(twoBar, 1, '16th');
    expect(shrunk.rows.kick).toHaveLength(16);
    expect(shrunk.rows.snare?.[4]).toBe('accent');
  });

  it('builds deterministic 5-line SVG staff layout with cymbal x heads, open hi-hat ring, snare accent/ghost, toms, kick, beams, and barlines', () => {
    const pattern: DrumPattern = {
      bars: 2,
      subdivision: '16th',
      rows: {
        crash: Array.from({ length: 32 }, (_, i) => (i === 0 ? 'hit' : null)),
        ride: Array.from({ length: 32 }, (_, i) => (i === 16 ? 'hit' : null)),
        hihat: Array.from({ length: 32 }, (_, i) => (i === 2 ? 'hit' : i === 6 ? 'open' : null)),
        highTom: Array.from({ length: 32 }, (_, i) => (i === 8 ? 'hit' : null)),
        midTom: Array.from({ length: 32 }, (_, i) => (i === 9 ? 'hit' : null)),
        floorTom: Array.from({ length: 32 }, (_, i) => (i === 10 ? 'hit' : null)),
        snare: Array.from({ length: 32 }, (_, i) => (i === 4 ? 'accent' : i === 7 ? 'ghost' : null)),
        kick: Array.from({ length: 32 }, (_, i) => (i === 0 || i === 1 ? 'hit' : null)),
      },
      sticking: Array.from({ length: 32 }, (_, i) => (i === 0 ? 'R' : i === 4 ? 'L' : null)),
    };

    const layout = buildDrumStaffLayout(pattern);

    // 5 staff lines from top to bottom
    expect(layout.staffLines).toHaveLength(5);
    for (let i = 1; i < 5; i += 1) {
      expect(layout.staffLines[i]).toBeGreaterThan(layout.staffLines[i - 1]);
    }

    // Start, middle measure barline (2 bars), and final double barline
    expect(layout.barlines.map((b) => b.kind)).toEqual(['start', 'measure', 'end']);
    expect(layout.stepColumns).toHaveLength(32);
    expect(layout.hasSticking).toBe(true);
    expect(layout.stepColumns[0].sticking).toBe('R');
    expect(layout.stepColumns[4].sticking).toBe('L');

    // Notehead shapes & vertical ordering: Crash < Hi-Hat < Ride < High Tom < Mid Tom < Snare < Floor Tom < Kick
    const byVoice = Object.fromEntries(layout.noteheads.map((n) => [`${n.voice}-${n.stepIndex}`, n]));

    expect(byVoice['crash-0'].shape).toBe('x');
    expect(byVoice['crash-0'].ledgerLine).toBe(true);

    expect(byVoice['hihat-2'].shape).toBe('x');
    expect(byVoice['hihat-2'].openRing).toBeUndefined();

    expect(byVoice['hihat-6'].shape).toBe('x');
    expect(byVoice['hihat-6'].openRing).toBeDefined();

    expect(byVoice['ride-16'].shape).toBe('x');
    expect(byVoice['ride-16'].y).toBe(layout.staffLines[0]); // Top staff line

    expect(byVoice['snare-4'].shape).toBe('oval');
    expect(byVoice['snare-4'].accent).toBeDefined();
    expect(byVoice['snare-7'].ghost).toBe(true);

    // Vertical staff pitch ordering
    expect(byVoice['crash-0'].y).toBeLessThan(byVoice['hihat-2'].y);
    expect(byVoice['hihat-2'].y).toBeLessThan(byVoice['ride-16'].y);
    expect(byVoice['ride-16'].y).toBeLessThan(byVoice['highTom-8'].y);
    expect(byVoice['highTom-8'].y).toBeLessThan(byVoice['midTom-9'].y);
    expect(byVoice['midTom-9'].y).toBeLessThan(byVoice['snare-4'].y);
    expect(byVoice['snare-4'].y).toBeLessThan(byVoice['floorTom-10'].y);
    expect(byVoice['floorTom-10'].y).toBeLessThan(byVoice['kick-0'].y);

    // Beat 1 has upper hits at steps 0 & 2 -> upper beam; kick hits at steps 0 & 1 -> lower beam
    expect(layout.beams.some((b) => b.barIndex === 0 && b.beatIndex === 0 && b.layer === 'upper')).toBe(true);
    expect(layout.beams.some((b) => b.barIndex === 0 && b.beatIndex === 0 && b.layer === 'lower')).toBe(true);
    expect(layout.tripletBrackets).toHaveLength(0);
  });

  // @rule F5-R1 (guard)
  it('adds triplet brackets without colliding with stacked open hi-hat and snare accent, and adds lower 16th stub beams for syncopated kicks', () => {
    const tripletPattern: DrumPattern = {
      bars: 1,
      subdivision: 'triplet',
      rows: {
        hihat: Array.from({ length: 12 }, (_, i) => (i === 0 ? 'open' : null)),
        snare: Array.from({ length: 12 }, (_, i) => (i === 0 ? 'accent' : i < 3 ? 'hit' : null)),
      },
    };
    const tripletLayout = buildDrumStaffLayout(tripletPattern);
    expect(tripletLayout.totalSteps).toBe(12);
    expect(tripletLayout.barlines.map((b) => b.kind)).toEqual(['start', 'end']);
    expect(tripletLayout.tripletBrackets).toHaveLength(1);
    expect(tripletLayout.tripletBrackets[0].beatIndex).toBe(0);

    const openHh = tripletLayout.noteheads.find((n) => n.voice === 'hihat' && n.stepIndex === 0)!;
    const accentSd = tripletLayout.noteheads.find((n) => n.voice === 'snare' && n.stepIndex === 0)!;
    const bracketY = tripletLayout.tripletBrackets[0].y;
    const upperBeamY = tripletLayout.beams.find((b) => b.layer === 'upper' && b.level === 1)!.y;

    // Non-overlapping vertical stack: top(0) < triplet bracket < accent < open ring < upper beam
    expect(bracketY).toBeGreaterThan(0);
    expect(accentSd.accent!.y).toBeGreaterThan(bracketY + 8);
    expect(openHh.openRing!.y).toBeGreaterThan(accentSd.accent!.y + 8);
    expect(upperBeamY).toBeGreaterThan(openHh.openRing!.y + 5);

    // Syncopated 16th kick on '1' (0) and 'a' (3) gets primary beam + level-2 stub beam
    const kickPattern: DrumPattern = {
      bars: 1,
      subdivision: '16th',
      rows: {
        kick: Array.from({ length: 16 }, (_, i) => (i === 0 || i === 3 ? 'hit' : null)),
      },
    };
    const kickLayout = buildDrumStaffLayout(kickPattern);
    expect(kickLayout.beams.some((b) => b.layer === 'lower' && b.level === 1)).toBe(true);
    expect(kickLayout.beams.some((b) => b.layer === 'lower' && b.level === 2)).toBe(true);
  });

  // @rule F3-R1 (guard)
  it('computes responsive displayBars in musical phrase multiples and visually repeats notes across wide read-only staves', () => {
    expect(computeResponsiveDisplayBars(1, 600)).toBe(1);
    expect(computeResponsiveDisplayBars(2, 600)).toBe(2);
    expect(computeResponsiveDisplayBars(1, 1180)).toBe(2);
    expect(computeResponsiveDisplayBars(2, 1180)).toBe(2);
    expect(computeResponsiveDisplayBars(1, 1500)).toBe(4);
    expect(computeResponsiveDisplayBars(2, 1500)).toBe(4);

    const oneBar: DrumPattern = {
      bars: 1,
      subdivision: '16th',
      rows: {
        kick: Array.from({ length: 16 }, (_, i) => (i === 0 ? 'hit' : null)),
        snare: Array.from({ length: 16 }, (_, i) => (i === 4 ? 'accent' : null)),
      },
      sticking: Array.from({ length: 16 }, (_, i) => (i === 0 ? 'R' : null)),
    };

    const repeated2 = buildDrumStaffLayout(oneBar, { displayBars: 2 });
    expect(repeated2.totalSteps).toBe(32);
    expect(repeated2.barlines.map((b) => b.kind)).toEqual(['start', 'measure', 'end']);
    expect(repeated2.noteheads.filter((n) => n.voice === 'kick')).toHaveLength(2);
    expect(repeated2.stepColumns[16].sticking).toBe('R');

    const repeated4 = buildDrumStaffLayout(oneBar, { displayBars: 4 });
    expect(repeated4.totalSteps).toBe(64);
    expect(repeated4.barlines.map((b) => b.kind)).toEqual(['start', 'measure', 'measure', 'measure', 'end']);
    expect(repeated4.noteheads.filter((n) => n.voice === 'snare')).toHaveLength(4);

    // Guard: requesting fewer bars than pattern.bars falls back to pattern.bars
    const twoBar: DrumPattern = {
      bars: 2,
      subdivision: '16th',
      rows: { kick: Array.from({ length: 32 }, (_, i) => (i === 0 ? 'hit' : null)) },
    };
    expect(buildDrumStaffLayout(twoBar, { displayBars: 1 }).totalSteps).toBe(32);
  });

  // @rule F4-R4 (guard)
  it('adds repeat barlines (|: / :|) and non-overlapping ×N badge only when repeatCount > 1', () => {
    const tripletPattern: DrumPattern = {
      bars: 1,
      subdivision: 'triplet',
      rows: {
        crash: Array.from({ length: 12 }, (_, i) => (i === 11 ? 'hit' : null)),
        hihat: Array.from({ length: 12 }, (_, i) => (i === 11 ? 'open' : null)),
        snare: Array.from({ length: 12 }, (_, i) => (i === 11 ? 'accent' : i === 9 ? 'hit' : null)),
      },
    };

    // Omitted, 1, or fractional 1.4 (rounds to 1) -> zero repeat marks
    expect(buildDrumStaffLayout(tripletPattern).repeat).toBeUndefined();
    expect(buildDrumStaffLayout(tripletPattern, { repeatCount: 1 }).repeat).toBeUndefined();
    expect(buildDrumStaffLayout(tripletPattern, { repeatCount: 1.4 }).repeat).toBeUndefined();
    expect(buildDrumStaffLayout(tripletPattern, { repeatCount: 1.4 }).barlines.map((b) => b.kind)).toEqual([
      'start',
      'end',
    ]);

    // repeatCount > 1 -> left repeat-start after time sig, right repeat-end, dots in spaces 2 & 3, crisp ×N badge
    const repeated = buildDrumStaffLayout(tripletPattern, { repeatCount: 8 });
    expect(repeated.repeat).toBeDefined();
    expect(repeated.repeat?.count).toBe(8);
    expect(repeated.repeat?.badge.label).toBe('×8');
    expect(repeated.barlines.map((b) => b.kind)).toEqual(['start', 'repeat-start', 'repeat-end']);

    // Repeat start sits between time signature and first notehead; dots sit in spaces 2 & 3
    expect(repeated.repeat!.startX).toBeGreaterThan(repeated.timeSignature.x + 8);
    expect(repeated.stepColumns[0].x).toBeGreaterThan(repeated.repeat!.startX + 18);
    expect(repeated.repeat!.dotTopY).toBe((repeated.staffLines[1] + repeated.staffLines[2]) / 2);
    expect(repeated.repeat!.dotBottomY).toBe((repeated.staffLines[2] + repeated.staffLines[3]) / 2);

    // ×N badge stays clear of the last triplet bracket, crash ledger line, and staff top line
    const lastBracket = repeated.tripletBrackets[repeated.tripletBrackets.length - 1]!;
    const lastCrash = repeated.noteheads.find((n) => n.voice === 'crash')!;
    expect(repeated.repeat!.badge.x).toBeGreaterThan(lastBracket.x2);
    expect(repeated.repeat!.badge.x).toBeGreaterThan(lastCrash.x + 10);
    expect(repeated.repeat!.badge.y + repeated.repeat!.badge.height).toBeLessThan(repeated.staffLines[0]);
    expect(repeated.repeat!.badge.x + repeated.repeat!.badge.width).toBeLessThanOrEqual(repeated.width);

    // Clamps repeatCount above 64 cleanly and keeps 2-bar 16th ×64 badge inside layout bounds & clear of last crash
    const twoBar16th: DrumPattern = {
      bars: 2,
      subdivision: '16th',
      rows: {
        crash: Array.from({ length: 32 }, (_, i) => (i === 31 ? 'hit' : null)),
      },
    };
    const maxRepeated = buildDrumStaffLayout(twoBar16th, { repeatCount: 120 });
    expect(maxRepeated.repeat?.count).toBe(64);
    expect(maxRepeated.repeat?.badge.label).toBe('×64');
    expect(maxRepeated.barlines.map((b) => b.kind)).toEqual([
      'start',
      'repeat-start',
      'measure',
      'repeat-end',
    ]);
    const twoBarCrash = maxRepeated.noteheads.find((n) => n.voice === 'crash')!;
    expect(maxRepeated.repeat!.badge.x).toBeGreaterThan(twoBarCrash.x + 10);
    expect(maxRepeated.repeat!.badge.x + maxRepeated.repeat!.badge.width).toBeLessThanOrEqual(
      maxRepeated.width,
    );
  });

  // @rule F5-R1 (guard)
  it('supports multi-meter step counts, labels, quarter-note BPM timing, beaming (3+3, 2+2+3, 3+3+3+3), meter resizing, and 64-step responsive cap', () => {
    // Steps per bar across all 6 meters
    expect(getStepsPerBar('16th', '3/4')).toBe(12);
    expect(getStepsPerBar('triplet', '3/4')).toBe(9);
    expect(getStepsPerBar('16th', '5/4')).toBe(20);
    expect(getStepsPerBar('triplet', '5/4')).toBe(15);
    expect(getStepsPerBar('16th', '6/8')).toBe(12);
    expect(getStepsPerBar('16th', '7/8')).toBe(14);
    expect(getStepsPerBar('16th', '12/8')).toBe(24);

    // Count labels for /8 meters
    expect(getStepLabels(1, '16th', '6/8')).toEqual([
      '1', '&', '2', '&', '3', '&', '4', '&', '5', '&', '6', '&',
    ]);
    expect(getStepLabels(1, '16th', '7/8')).toHaveLength(14);
    expect(getStepLabels(1, '16th', '12/8')).toHaveLength(24);

    // Quarter-note BPM timing parity across all meters at 120 BPM (16th = 0.125s, triplet = 1/6s)
    expect(getPatternStepDurationSec(120, '16th', '4/4')).toBeCloseTo(0.125, 6);
    expect(getPatternStepDurationSec(120, 'triplet', '4/4')).toBeCloseTo(1 / 6, 6);
    expect(getPatternStepDurationSec(120, '16th', '6/8')).toBeCloseTo(0.125, 6);
    expect(getPatternStepDurationSec(120, '16th', '7/8')).toBeCloseTo(0.125, 6);
    expect(getPatternStepDurationSec(120, '16th', '12/8')).toBeCloseTo(0.125, 6);

    // 6/8 compound 3+3 beaming & offbeat '&' 16th stub beam
    const sixEight: DrumPattern = {
      bars: 1,
      subdivision: '16th',
      timeSignature: '6/8',
      rows: {
        hihat: ['hit', null, 'hit', null, 'hit', null, 'hit', 'hit', 'hit', null, 'hit', 'hit'],
        kick: ['hit', null, null, null, null, 'hit', null, null, null, null, null, null],
      },
    };
    const layout68 = buildDrumStaffLayout(sixEight);
    expect(layout68.timeSignature.numerator).toBe('6');
    expect(layout68.timeSignature.denominator).toBe('8');
    expect(layout68.totalSteps).toBe(12);
    expect(layout68.tripletBrackets).toHaveLength(0);
    const upperPrimary68 = layout68.beams.filter((b) => b.layer === 'upper' && b.level === 1);
    expect(upperPrimary68).toHaveLength(2); // 3+3 beam groups
    expect(layout68.beams.some((b) => b.layer === 'lower' && b.level === 2)).toBe(true); // isolated '&' 16th stub

    // 7/8 asymmetric 2+2+3 beaming
    const sevenEight: DrumPattern = {
      bars: 1,
      subdivision: '16th',
      timeSignature: '7/8',
      rows: {
        hihat: Array.from({ length: 14 }, (_, i) => (i % 2 === 0 ? 'hit' : null)),
      },
    };
    const layout78 = buildDrumStaffLayout(sevenEight);
    expect(layout78.timeSignature.numerator).toBe('7');
    expect(layout78.timeSignature.denominator).toBe('8');
    expect(layout78.beams.filter((b) => b.layer === 'upper' && b.level === 1)).toHaveLength(3); // 2+2+3 groups

    // 12/8 compound 3+3+3+3 beaming
    const twelveEight: DrumPattern = {
      bars: 1,
      subdivision: '16th',
      timeSignature: '12/8',
      rows: {
        hihat: Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? 'hit' : null)),
      },
    };
    const layout128 = buildDrumStaffLayout(twelveEight);
    expect(layout128.timeSignature.numerator).toBe('12');
    expect(layout128.timeSignature.denominator).toBe('8');
    expect(layout128.beams.filter((b) => b.layer === 'upper' && b.level === 1)).toHaveLength(4); // 3+3+3+3 groups

    // Resizing meters preserves overlapping steps per bar & auto-remaps triplet -> 16th in /8
    let base44 = createEmptyPattern(1, '16th', '4/4');
    base44 = togglePatternVoiceStep(base44, 'kick', 0); // Beat 1
    base44 = togglePatternVoiceStep(base44, 'snare', 4); // Beat 2
    base44 = togglePatternVoiceStep(base44, 'kick', 12); // Beat 4 (truncated in 3/4)

    const resized34 = resizePattern(base44, 1, '16th', '3/4');
    expect(resized34.timeSignature).toBe('3/4');
    expect(resized34.rows.kick).toHaveLength(12);
    expect(resized34.rows.kick?.[0]).toBe('hit');
    expect(resized34.rows.snare?.[4]).toBe('hit');

    const resized54 = resizePattern(base44, 1, '16th', '5/4');
    expect(resized54.timeSignature).toBe('5/4');
    expect(resized54.rows.kick).toHaveLength(20);
    expect(resized54.rows.kick?.[12]).toBe('hit');

    const triplet44 = resizePattern(base44, 1, 'triplet', '4/4');
    const converted68 = resizePattern(triplet44, 1, 'triplet', '6/8');
    expect(converted68.timeSignature).toBe('6/8');
    expect(converted68.subdivision).toBe('16th');
    expect(converted68.rows.kick).toHaveLength(12);
    expect(converted68.rows.kick?.[0]).toBe('hit');
    expect(converted68.rows.snare?.[4]).toBe('hit');

    // Left-edge isolated off-beat '&' 16th stub in 6/8 points inward (strictly within primary beam bounds)
    const leftEdge68: DrumPattern = {
      bars: 1,
      subdivision: '16th',
      timeSignature: '6/8',
      rows: {
        kick: [null, 'hit', null, null, 'hit', null, null, null, null, null, null, null],
      },
    };
    const leftEdgeLayout = buildDrumStaffLayout(leftEdge68);
    const leftPrimary = leftEdgeLayout.beams.find((b) => b.layer === 'lower' && b.level === 1)!;
    const leftStub = leftEdgeLayout.beams.find((b) => b.layer === 'lower' && b.level === 2)!;
    expect(leftStub.x1).toBeGreaterThanOrEqual(leftPrimary.x1);
    expect(leftStub.x2).toBeLessThanOrEqual(leftPrimary.x2);
  });

  // @rule F3-R1 (guard)
  it('caps responsive displayBars to a 64-step budget for wide meters like 5/4 and 12/8', () => {
    expect(computeResponsiveDisplayBars(1, 1500, 16)).toBe(4); // 4/4: 4 * 16 = 64
    expect(computeResponsiveDisplayBars(1, 1500, 12)).toBe(4); // 6/8: 4 * 12 = 48
    expect(computeResponsiveDisplayBars(1, 1500, 20)).toBe(2); // 5/4: 4 * 20 = 80 > 64 -> caps at 2
    expect(computeResponsiveDisplayBars(1, 1500, 24)).toBe(2); // 12/8: 4 * 24 = 96 > 64 -> caps at 2
  });
});
