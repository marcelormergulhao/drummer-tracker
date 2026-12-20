import { describe, expect, it } from 'vitest';
import type { Section, Sm2State, Song } from './types';
import {
  DAILY_REVIEW_CAP,
  MAX_BPM,
  MIN_BPM,
  MIN_RESET_BPM,
  addDaysToDateKey,
  applyCleanRep,
  applyManualBpms,
  applyMissedRep,
  computeSongMastery,
  ensureHotspotSm2,
  getDueReviewItems,
  getSectionProgressPercent,
  rateSm2,
  toLocalDateKey,
  toggleSongMasteryGate,
} from './practiceEngine';

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: 'Holiday',
    artist: 'Green Day',
    bpm: 148,
    status: 'active',
    externalLinks: {},
    l3PlayAlong: false,
    l4Drumless: false,
    l5ColdRecall: false,
    updatedAt: '2026-05-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeSection(overrides: Partial<Section> = {}): Section {
  return {
    id: 'sec-1',
    songId: 'song-1',
    name: 'Chorus',
    order: 1,
    targetBpm: 148,
    workingBpm: 118,
    bestCleanBpm: 0,
    streak: 0,
    stepBpm: 5,
    isHotspot: true,
    tags: [],
    screenshots: [],
    updatedAt: '2026-05-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('Local calendar date helpers', () => {
  it('formats local year/month/day without UTC date shifting near midnight', () => {
    const lateNight = new Date(2026, 4, 9, 23, 55, 0); // May 9, 2026 23:55 local
    expect(toLocalDateKey(lateNight)).toBe('2026-05-09');
  });

  it('adds days across month, leap-year, and DST boundaries deterministically', () => {
    expect(addDaysToDateKey('2026-05-30', 3)).toBe('2026-06-02');
    expect(addDaysToDateKey('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysToDateKey('2026-12-25', 14)).toBe('2027-01-08');
    // Spring-forward & fall-back DST windows
    expect(addDaysToDateKey('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDaysToDateKey('2026-11-01', 1)).toBe('2026-11-02');
  });
});

describe('Tempo Ladder rules', () => {
  // @rule F1-R1 (guard)
  it('increments streak from 0 to 4 without advancing BPM, then steps up on the 5th clean rep', () => {
    let sec = makeSection({ workingBpm: 100, targetBpm: 148, bestCleanBpm: 90, streak: 0, stepBpm: 5 });

    for (let rep = 1; rep <= 4; rep += 1) {
      sec = applyCleanRep(sec, '2026-05-10');
      expect(sec.streak).toBe(rep);
      expect(sec.workingBpm).toBe(100);
      expect(sec.bestCleanBpm).toBe(90);
    }

    // 5th clean rep completes the set at 100 BPM
    sec = applyCleanRep(sec, '2026-05-10');
    expect(sec.streak).toBe(0);
    expect(sec.bestCleanBpm).toBe(100);
    expect(sec.workingBpm).toBe(105);
  });

  // @rule F1-R1 (guard)
  it('snaps cleanly to targetBpm instead of overshooting when stepBpm would cross targetBpm', () => {
    const sec = makeSection({ workingBpm: 146, targetBpm: 148, bestCleanBpm: 140, streak: 4, stepBpm: 5 });
    const next = applyCleanRep(sec, '2026-05-10');

    expect(next.bestCleanBpm).toBe(146);
    expect(next.workingBpm).toBe(148);
    expect(next.streak).toBe(0);
  });

  it('supports optional overspeeding above targetBpm up to MAX_BPM', () => {
    const atTarget = makeSection({ workingBpm: 148, targetBpm: 148, bestCleanBpm: 148, streak: 4, stepBpm: 3 });
    const overspeed = applyCleanRep(atTarget, '2026-05-10');
    expect(overspeed.workingBpm).toBe(151);
    expect(overspeed.bestCleanBpm).toBe(148);

    const nearCap = makeSection({ workingBpm: 298, targetBpm: 200, bestCleanBpm: 295, streak: 4, stepBpm: 5 });
    const capped = applyCleanRep(nearCap, '2026-05-10');
    expect(capped.workingBpm).toBe(MAX_BPM);
    expect(capped.bestCleanBpm).toBe(298);
  });

  it('auto-enrolls Hotspot into SM-2 only once bestCleanBpm reaches >= 70% of targetBpm', () => {
    // 100 / 148 = 67.5% -> NOT enrolled
    const below70 = makeSection({
      workingBpm: 100,
      targetBpm: 148,
      bestCleanBpm: 0,
      streak: 4,
      isHotspot: true,
      sm2: undefined,
    });
    const afterBelow = applyCleanRep(below70, '2026-05-10');
    expect(afterBelow.bestCleanBpm).toBe(100);
    expect(afterBelow.sm2).toBeUndefined();

    // 104 / 148 = 70.27% -> enrolled with initial 1-day interval
    const at70 = makeSection({
      workingBpm: 104,
      targetBpm: 148,
      bestCleanBpm: 100,
      streak: 4,
      isHotspot: true,
      sm2: undefined,
    });
    const after70 = applyCleanRep(at70, '2026-05-10');
    expect(after70.bestCleanBpm).toBe(104);
    expect(after70.sm2).toEqual({
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      dueDate: '2026-05-11',
    });

    // Non-hotspot crossing 70% does NOT enroll into SM-2
    const nonHotspot = makeSection({
      workingBpm: 120,
      targetBpm: 148,
      bestCleanBpm: 0,
      streak: 4,
      isHotspot: false,
      sm2: undefined,
    });
    expect(applyCleanRep(nonHotspot, '2026-05-10').sm2).toBeUndefined();
  });

  // @rule F1-R2 (guard)
  it('drops workingBpm by 5, resets streak to 0, clamps at MIN_RESET_BPM, and preserves bestCleanBpm on Missed', () => {
    const sec = makeSection({ workingBpm: 118, bestCleanBpm: 125, streak: 3 });
    const missed = applyMissedRep(sec);

    expect(missed.workingBpm).toBe(113);
    expect(missed.streak).toBe(0);
    expect(missed.bestCleanBpm).toBe(125);

    const low = makeSection({ workingBpm: 42, bestCleanBpm: 80, streak: 2 });
    const clamped = applyMissedRep(low);
    expect(clamped.workingBpm).toBe(MIN_RESET_BPM);
    expect(clamped.streak).toBe(0);
    expect(clamped.bestCleanBpm).toBe(80);
  });

  // @rule F1-R1 (guard)
  it('clamps manual BPM edits to safe bounds and enrolls SM-2 if a Hotspot crosses 70%', () => {
    const sec = makeSection({ targetBpm: 140, workingBpm: 90, bestCleanBpm: 0, isHotspot: true });
    const updated = applyManualBpms(
      sec,
      { workingBpm: 10, targetBpm: 400, bestCleanBpm: 250 },
      '2026-05-10',
    );
    expect(updated.workingBpm).toBe(MIN_BPM);
    expect(updated.targetBpm).toBe(MAX_BPM);
    expect(updated.bestCleanBpm).toBe(250);
    expect(updated.sm2?.dueDate).toBe('2026-05-11');

    const zeroBest = applyManualBpms(sec, { bestCleanBpm: -20 }, '2026-05-10');
    expect(zeroBest.bestCleanBpm).toBe(0);
    expect(zeroBest.sm2).toBeUndefined();
  });

  it('computes section progress percentage cleanly', () => {
    expect(getSectionProgressPercent(makeSection({ bestCleanBpm: 111, targetBpm: 148 }))).toBe(75);
    expect(getSectionProgressPercent(makeSection({ bestCleanBpm: 0, targetBpm: 148 }))).toBe(0);
    expect(getSectionProgressPercent(makeSection({ bestCleanBpm: 160, targetBpm: 148 }))).toBe(108);
  });
});

describe('Mastery Gates (L0-L5)', () => {
  // @rule F1-R3 (guard)
  it('stays at L0 with l0Mapped=false when zero sections exist', () => {
    const summary = computeSongMastery(makeSong(), []);
    expect(summary.level).toBe(0);
    expect(summary.label).toBe('L0');
    expect(summary.l0Mapped).toBe(false);
    expect(summary.l1Decoded).toBe(false);
    expect(summary.l2UpToSpeed).toBe(false);
    expect(summary.gateSectionCount).toBe(0);
    expect(summary.usingAllSectionsFallback).toBe(false);
  });

  it('computes L1 and L2 strictly from Hotspots when hotspots exist', () => {
    const song = makeSong();
    const sections = [
      makeSection({ id: 'h1', isHotspot: true, targetBpm: 100, bestCleanBpm: 70 }),
      makeSection({ id: 'h2', isHotspot: true, targetBpm: 100, bestCleanBpm: 100 }),
      // Non-hotspot at 0 BPM should NOT block L1/L2 when hotspots exist
      makeSection({ id: 'n1', isHotspot: false, targetBpm: 100, bestCleanBpm: 0 }),
    ];

    const atL1 = computeSongMastery(song, sections);
    expect(atL1.level).toBe(1);
    expect(atL1.l0Mapped).toBe(true);
    expect(atL1.l1Decoded).toBe(true);
    expect(atL1.l2UpToSpeed).toBe(false);
    expect(atL1.decodedCount).toBe(2);
    expect(atL1.atSpeedCount).toBe(1);
    expect(atL1.gateSectionCount).toBe(2);
    expect(atL1.usingAllSectionsFallback).toBe(false);

    sections[0].bestCleanBpm = 100;
    const atL2 = computeSongMastery(song, sections);
    expect(atL2.level).toBe(2);
    expect(atL2.l2UpToSpeed).toBe(true);
    expect(atL2.atSpeedCount).toBe(2);
  });

  it('falls back to all sections when zero Hotspots are flagged', () => {
    const song = makeSong();
    const sections = [
      makeSection({ id: 's1', isHotspot: false, targetBpm: 100, bestCleanBpm: 75 }),
      makeSection({ id: 's2', isHotspot: false, targetBpm: 100, bestCleanBpm: 60 }),
    ];

    const notYetL1 = computeSongMastery(song, sections);
    expect(notYetL1.usingAllSectionsFallback).toBe(true);
    expect(notYetL1.level).toBe(0);
    expect(notYetL1.decodedCount).toBe(1);
    expect(notYetL1.gateSectionCount).toBe(2);

    sections[1].bestCleanBpm = 70;
    const nowL1 = computeSongMastery(song, sections);
    expect(nowL1.level).toBe(1);
    expect(nowL1.l1Decoded).toBe(true);
  });

  // @rule F1-R3 (guard)
  it('advances sequential mastery through L3, L4, L5 and promotes song to mastered + 14-day cold recall', () => {
    let song = makeSong({ status: 'active' });
    const sections = [makeSection({ isHotspot: true, targetBpm: 148, bestCleanBpm: 148 })];

    song = toggleSongMasteryGate(song, 'l3PlayAlong', true, '2026-05-10');
    expect(song.l3PlayAlong).toBe(true);
    expect(song.sm2).toBeUndefined();
    expect(computeSongMastery(song, sections).level).toBe(3);

    song = toggleSongMasteryGate(song, 'l4Drumless', true, '2026-05-10');
    expect(song.l4Drumless).toBe(true);
    expect(song.status).toBe('active');
    expect(song.sm2).toEqual({
      easeFactor: 2.5,
      intervalDays: 14,
      repetitions: 2,
      dueDate: '2026-05-24',
    });
    expect(computeSongMastery(song, sections).level).toBe(4);

    song = toggleSongMasteryGate(song, 'l5ColdRecall', true, '2026-05-10');
    expect(song.l5ColdRecall).toBe(true);
    expect(song.status).toBe('mastered');
    expect(computeSongMastery(song, sections).level).toBe(5);
    expect(computeSongMastery(song, sections).label).toBe('L5');
  });

  it('reflects highest achieved manual gate (L3-L5) in mastery level while keeping L1/L2 hotspot counts honest', () => {
    const song = toggleSongMasteryGate(makeSong({ status: 'active' }), 'l5ColdRecall', true, '2026-05-10');
    const sections = [makeSection({ isHotspot: true, targetBpm: 148, bestCleanBpm: 118 })];

    const mastery = computeSongMastery(song, sections);
    expect(mastery.level).toBe(5);
    expect(mastery.label).toBe('L5');
    expect(mastery.l1Decoded).toBe(true);
    expect(mastery.l2UpToSpeed).toBe(false);
    expect(mastery.decodedCount).toBe(1);
    expect(mastery.atSpeedCount).toBe(0);
  });
});

describe('SM-2 Spaced Repetition Engine', () => {
  it('advances 14-day Cold Recall intervals on Good/Easy instead of collapsing to 1d, and resets on Hard', () => {
    const song = toggleSongMasteryGate(makeSong(), 'l4Drumless', true, '2026-05-10');
    const initialRecall = song.sm2!;
    expect(initialRecall.intervalDays).toBe(14);
    expect(initialRecall.dueDate).toBe('2026-05-24');

    const good = rateSm2(initialRecall, 'good', '2026-05-24', '2026-05-24T12:00:00.000Z');
    expect(good.intervalDays).toBe(35); // round(14 * 2.5)
    expect(good.repetitions).toBe(3);
    expect(good.dueDate).toBe('2026-06-28');

    const easy = rateSm2(initialRecall, 'easy', '2026-05-24', '2026-05-24T12:00:00.000Z');
    expect(easy.intervalDays).toBe(46); // round(14 * 2.5 * 1.3)
    expect(easy.easeFactor).toBe(2.65);
    expect(easy.dueDate).toBe('2026-07-09');

    const hard = rateSm2(initialRecall, 'hard', '2026-05-24', '2026-05-24T12:00:00.000Z');
    expect(hard.intervalDays).toBe(1);
    expect(hard.repetitions).toBe(0);
    expect(hard.easeFactor).toBe(2.35);
    expect(hard.dueDate).toBe('2026-05-25');
  });
  it('progresses intervals and ease factor accurately for Hard, Good, and Easy ratings', () => {
    const initial: Sm2State = {
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      dueDate: '2026-05-10',
    };

    const g1 = rateSm2(initial, 'good', '2026-05-10', '2026-05-10T12:00:00.000Z');
    expect(g1).toEqual({
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 1,
      dueDate: '2026-05-11',
      lastReviewedAt: '2026-05-10T12:00:00.000Z',
    });

    const g2 = rateSm2(g1, 'good', '2026-05-11', '2026-05-11T12:00:00.000Z');
    expect(g2.intervalDays).toBe(3);
    expect(g2.repetitions).toBe(2);
    expect(g2.dueDate).toBe('2026-05-14');

    const g3 = rateSm2(g2, 'good', '2026-05-14', '2026-05-14T12:00:00.000Z');
    expect(g3.intervalDays).toBe(8); // round(3 * 2.5) = 8
    expect(g3.repetitions).toBe(3);
    expect(g3.dueDate).toBe('2026-05-22');

    // Hard resets repetitions to 0, sets 1-day interval, lowers ease by 0.15 (min 1.3)
    const hard = rateSm2(g3, 'hard', '2026-05-22', '2026-05-22T12:00:00.000Z');
    expect(hard.intervalDays).toBe(1);
    expect(hard.repetitions).toBe(0);
    expect(hard.easeFactor).toBe(2.35);
    expect(hard.dueDate).toBe('2026-05-23');

    const easeFloor = rateSm2({ ...initial, easeFactor: 1.35 }, 'hard', '2026-05-10', '2026-05-10T12:00:00.000Z');
    expect(easeFloor.easeFactor).toBe(1.3);

    // Easy progressions & ease ceiling (3.0)
    const e1 = rateSm2(initial, 'easy', '2026-05-10', '2026-05-10T12:00:00.000Z');
    expect(e1.intervalDays).toBe(4);
    expect(e1.repetitions).toBe(1);
    expect(e1.easeFactor).toBe(2.65);
    expect(e1.dueDate).toBe('2026-05-14');

    const e2 = rateSm2(e1, 'easy', '2026-05-14', '2026-05-14T12:00:00.000Z');
    expect(e2.intervalDays).toBe(7);
    expect(e2.repetitions).toBe(2);
    expect(e2.easeFactor).toBe(2.8);

    const e3 = rateSm2({ ...e2, easeFactor: 2.95 }, 'easy', '2026-05-21', '2026-05-21T12:00:00.000Z');
    expect(e3.easeFactor).toBe(3.0);
    expect(e3.intervalDays).toBe(27); // round(7 * 2.95 * 1.3) = 27
  });

  // @rule F1-R3 (guard)
  it('selects at most 2 most-overdue eligible items per day, excluding backlog songs and <70% hotspots', () => {
    const activeSong = makeSong({ id: 'song-active', title: 'Holiday', status: 'active' });
    const masteredSong = makeSong({
      id: 'song-mastered',
      title: 'Everlong',
      status: 'mastered',
      l4Drumless: true,
      l5ColdRecall: true,
      sm2: { easeFactor: 2.5, intervalDays: 14, repetitions: 1, dueDate: '2026-05-05' },
    });
    const backlogSong = makeSong({
      id: 'song-backlog',
      title: 'Backlog Track',
      status: 'backlog',
      l4Drumless: true,
      sm2: { easeFactor: 2.5, intervalDays: 14, repetitions: 0, dueDate: '2026-05-01' },
    });

    const sections = [
      // Eligible, overdue May 7
      makeSection({
        id: 'sec-due-older',
        songId: 'song-active',
        name: 'Bridge',
        isHotspot: true,
        targetBpm: 148,
        bestCleanBpm: 110,
        sm2: { easeFactor: 2.5, intervalDays: 1, repetitions: 0, dueDate: '2026-05-07' },
      }),
      // Eligible, due today May 10
      makeSection({
        id: 'sec-due-today',
        songId: 'song-active',
        name: 'Chorus',
        isHotspot: true,
        targetBpm: 148,
        bestCleanBpm: 120,
        sm2: { easeFactor: 2.5, intervalDays: 3, repetitions: 1, dueDate: '2026-05-10' },
      }),
      // Ineligible: < 70%
      makeSection({
        id: 'sec-below-70',
        songId: 'song-active',
        name: 'Solo',
        isHotspot: true,
        targetBpm: 148,
        bestCleanBpm: 90,
        sm2: { easeFactor: 2.5, intervalDays: 1, repetitions: 0, dueDate: '2026-05-02' },
      }),
      // Ineligible: backlog song
      makeSection({
        id: 'sec-backlog',
        songId: 'song-backlog',
        name: 'Verse',
        isHotspot: true,
        targetBpm: 140,
        bestCleanBpm: 120,
        sm2: { easeFactor: 2.5, intervalDays: 1, repetitions: 0, dueDate: '2026-05-01' },
      }),
      // Ineligible: future due date
      makeSection({
        id: 'sec-future',
        songId: 'song-active',
        name: 'Intro',
        isHotspot: true,
        targetBpm: 148,
        bestCleanBpm: 130,
        sm2: { easeFactor: 2.5, intervalDays: 3, repetitions: 1, dueDate: '2026-05-15' },
      }),
    ];

    const due = getDueReviewItems([activeSong, masteredSong, backlogSong], sections, '2026-05-10');
    expect(due).toHaveLength(DAILY_REVIEW_CAP);
    expect(due.map((item) => item.id)).toEqual(['song-mastered', 'sec-due-older']);
    expect(due[0].kind).toBe('song');
    expect(due[1].kind).toBe('section');
  });

  it('auto-enrolls SM-2 via ensureHotspotSm2 when toggling Hotspot ON for a >=70% section', () => {
    const decodedNonHotspot = makeSection({
      isHotspot: true,
      targetBpm: 148,
      bestCleanBpm: 118,
      sm2: undefined,
    });
    const enrolled = ensureHotspotSm2(decodedNonHotspot, '2026-05-10');
    expect(enrolled.sm2?.dueDate).toBe('2026-05-11');
  });
});
