import { describe, expect, it } from 'vitest';
import type { Feeder, PracticeLog, Section, Song } from './types';
import {
  computePracticeStats,
  computeRepertoireProgress,
  matchWarmUpFeeders,
  pickDailyDefaultFeeder,
  selectPriorityHotspots,
} from './todaySession';

function makeSection(overrides: Partial<Section> & { id: string; name: string }): Section {
  return {
    songId: 'song-1',
    order: 1,
    targetBpm: 140,
    workingBpm: 100,
    bestCleanBpm: 0,
    streak: 0,
    stepBpm: 5,
    isHotspot: false,
    tags: [],
    screenshots: [],
    updatedAt: '2026-03-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeFeeder(overrides: Partial<Feeder> & { id: string; name: string }): Feeder {
  return {
    surface: 'kit',
    tags: [],
    defaultBpm: 110,
    notes: '',
    updatedAt: '2026-03-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSong(overrides: Partial<Song> & { id: string; title: string }): Song {
  return {
    artist: 'Artist',
    bpm: 120,
    status: 'backlog',
    externalLinks: {},
    l3PlayAlong: false,
    l4Drumless: false,
    l5ColdRecall: false,
    updatedAt: '2026-03-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeLog(overrides: Partial<PracticeLog> & { id: string; date: string }): PracticeLog {
  return {
    mode: 'weekday',
    kitMinutes: 25,
    padMinutes: 5,
    completedBlocks: ['warmup', 'hotspot'],
    updatedAt: '2026-03-01T18:00:00.000Z',
    ...overrides,
  };
}

describe('todaySession domain logic', () => {
  describe('matchWarmUpFeeders', () => {
    const feeders: Feeder[] = [
      makeFeeder({ id: 'f-kit-crash', name: 'Crash-Ride Drive', surface: 'kit', tags: ['Crash Ride'] }),
      makeFeeder({ id: 'f-pad-stamina', name: 'Moeller Stamina', surface: 'pad', tags: ['16th Stamina'] }),
      makeFeeder({ id: 'f-pad-ghost', name: 'Snare Ghost Grid', surface: 'pad', tags: ['Ghost Notes'] }),
      makeFeeder({ id: 'f-kit-kick', name: 'Kick Doubles', surface: 'kit', tags: ['Kick Doubles'] }),
    ];

    it('matches feeders sharing >= 1 hotspot tag case-insensitively and sorts pad feeders first', () => {
      const sections: Section[] = [
        makeSection({ id: 's1', name: 'Verse', isHotspot: false, tags: ['Ghost Notes'] }),
        makeSection({ id: 's2', name: 'Chorus', isHotspot: true, tags: ['crash ride', '16TH STAMINA'] }),
      ];

      const result = matchWarmUpFeeders(sections, feeders, false);
      expect(result.isFallback).toBe(false);
      // Only hotspot tags used (Ghost Notes from non-hotspot Verse should not match)
      expect(result.feeders.map((f) => f.id)).toEqual(['f-pad-stamina', 'f-kit-crash']);
    });

    it('falls back to all section tags when hotspots have no tags', () => {
      const sections: Section[] = [
        makeSection({ id: 's1', name: 'Intro', isHotspot: true, tags: [] }),
        makeSection({ id: 's2', name: 'Verse', isHotspot: false, tags: ['Ghost Notes'] }),
      ];

      const result = matchWarmUpFeeders(sections, feeders, false);
      expect(result.isFallback).toBe(false);
      expect(result.feeders.map((f) => f.id)).toEqual(['f-pad-ghost']);
    });

    it('prefers pad feeders first in padOnly mode even when only kit feeders match hotspot tags', () => {
      const sections: Section[] = [
        makeSection({ id: 's1', name: 'Breakdown', isHotspot: true, tags: ['Kick Doubles'] }),
      ];

      const normal = matchWarmUpFeeders(sections, feeders, false);
      expect(normal.isFallback).toBe(false);
      expect(normal.feeders.map((f) => f.id)).toEqual(['f-kit-kick']);

      const padOnly = matchWarmUpFeeders(sections, feeders, true);
      expect(padOnly.feeders[0].surface).toBe('pad');
      expect(padOnly.feeders.map((f) => f.id)).toEqual(['f-pad-stamina', 'f-pad-ghost', 'f-kit-kick']);
      expect(padOnly.isFallback).toBe(true);
    });

    // @rule F3-R1 (guard)
    it('ranks by tag overlap first on normal Kit days (pad wins ties), strictly pad-first on Pad-Only days, and rotates daily default deterministically', () => {
      const richFeeders: Feeder[] = [
        ...feeders,
        makeFeeder({
          id: 'f-kit-double-match',
          name: 'Heavy Breakdown',
          surface: 'kit',
          tags: ['Crash Ride', '16th Stamina'],
        }),
      ];
      const sections: Section[] = [
        makeSection({ id: 's2', name: 'Chorus', isHotspot: true, tags: ['Crash Ride', '16th Stamina'] }),
      ];

      // Normal Kit day: 2-tag Kit match outranks 1-tag Pad match
      const normal = matchWarmUpFeeders(sections, richFeeders, false);
      expect(normal.feeders[0].id).toBe('f-kit-double-match');
      expect(normal.feeders[1].id).toBe('f-pad-stamina');

      // Pad-Only day: Pad match still outranks 2-tag Kit match
      const padDay = matchWarmUpFeeders(sections, richFeeders, true);
      expect(padDay.feeders[0].id).toBe('f-pad-stamina');

      // Deterministic daily rotation by todayKey
      const pickA1 = pickDailyDefaultFeeder(normal.feeders, '2026-04-01');
      const pickA2 = pickDailyDefaultFeeder(normal.feeders, '2026-04-01');
      expect(pickA1?.id).toBe(pickA2?.id);
      const distinctIds = new Set(
        ['2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04'].map(
          (d) => pickDailyDefaultFeeder(normal.feeders, d)?.id,
        ),
      );
      expect(distinctIds.size).toBeGreaterThan(1);
    });

    // @rule F3-R1 (guard)
    it('sets isFallback=true and returns all feeders pad-first when zero tags match', () => {
      const sections: Section[] = [
        makeSection({ id: 's1', name: 'Solo', isHotspot: true, tags: ['Double Bass'] }),
      ];

      const result = matchWarmUpFeeders(sections, feeders, false);
      expect(result.isFallback).toBe(true);
      expect(result.feeders.map((f) => f.id)).toEqual([
        'f-pad-stamina',
        'f-pad-ghost',
        'f-kit-crash',
        'f-kit-kick',
      ]);
    });
  });

  describe('selectPriorityHotspots', () => {
    it('selects hotspots sorted by lowest bestCleanBpm/targetBpm ratio first with order tie-break', () => {
      const sections: Section[] = [
        makeSection({ id: 's1', name: 'Intro', order: 1, isHotspot: true, bestCleanBpm: 118, targetBpm: 148 }),
        makeSection({ id: 's2', name: 'Verse', order: 2, isHotspot: false, bestCleanBpm: 50, targetBpm: 148 }),
        makeSection({ id: 's3', name: 'Chorus', order: 3, isHotspot: true, bestCleanBpm: 118, targetBpm: 148 }),
        makeSection({ id: 's4', name: 'Bridge', order: 4, isHotspot: true, bestCleanBpm: 100, targetBpm: 148 }),
      ];

      const result = selectPriorityHotspots(sections);
      expect(result.map((s) => s.id)).toEqual(['s4', 's1', 's3']);
    });

    it('falls back to all sections sorted by lowest ratio when no sections are flagged as hotspots', () => {
      const sections: Section[] = [
        makeSection({ id: 's1', name: 'Intro', order: 1, isHotspot: false, bestCleanBpm: 120, targetBpm: 140 }),
        makeSection({ id: 's2', name: 'Outro', order: 2, isHotspot: false, bestCleanBpm: 80, targetBpm: 140 }),
      ];

      const result = selectPriorityHotspots(sections);
      expect(result.map((s) => s.id)).toEqual(['s2', 's1']);
    });
  });

  describe('computePracticeStats', () => {
    // @rule F3-R2 (guard)
    it('computes consecutive streak ending today, collapsing multiple logs on the same date', () => {
      const logs: PracticeLog[] = [
        makeLog({ id: 'l1', date: '2026-03-08', kitMinutes: 20, padMinutes: 10 }),
        makeLog({ id: 'l2', date: '2026-03-09', kitMinutes: 0, padMinutes: 30, mode: 'pad-only' }),
        makeLog({ id: 'l3', date: '2026-03-10', kitMinutes: 25, padMinutes: 5 }),
        makeLog({ id: 'l4', date: '2026-03-10', kitMinutes: 15, padMinutes: 0, mode: 'weekend' }),
      ];

      const stats = computePracticeStats(logs, '2026-03-10');
      expect(stats.currentStreakDays).toBe(3);
      expect(stats.totalKitMinutes).toBe(60);
      expect(stats.totalPadMinutes).toBe(45);
      expect(stats.totalSessions).toBe(4);
      expect(stats.sessionsLast7Days).toBe(4);
    });

    // @rule F3-R2 (guard)
    it('keeps streak alive when yesterday is logged even if today is not yet logged', () => {
      const logs: PracticeLog[] = [
        makeLog({ id: 'l1', date: '2026-03-08', kitMinutes: 30, padMinutes: 0 }),
        makeLog({ id: 'l2', date: '2026-03-09', kitMinutes: 25, padMinutes: 5 }),
      ];

      const stats = computePracticeStats(logs, '2026-03-10');
      expect(stats.currentStreakDays).toBe(2);
    });

    it('breaks streak on a missing day and counts only logs within last 7 days', () => {
      const logs: PracticeLog[] = [
        makeLog({ id: 'l1', date: '2026-03-01', kitMinutes: 30, padMinutes: 10 }),
        makeLog({ id: 'l2', date: '2026-03-07', kitMinutes: 25, padMinutes: 5 }),
        makeLog({ id: 'l3', date: '2026-03-08', kitMinutes: 25, padMinutes: 5 }),
      ];

      const stats = computePracticeStats(logs, '2026-03-10');
      expect(stats.currentStreakDays).toBe(0);
      expect(stats.sessionsLast7Days).toBe(2);
      expect(stats.totalSessions).toBe(3);
    });

    // @rule F3-R2 (guard)
    it('handles DST/month boundaries safely via addDaysToDateKey', () => {
      const logs: PracticeLog[] = [
        makeLog({ id: 'l1', date: '2026-02-28', kitMinutes: 20, padMinutes: 10 }),
        makeLog({ id: 'l2', date: '2026-03-01', kitMinutes: 20, padMinutes: 10 }),
      ];

      const stats = computePracticeStats(logs, '2026-03-01');
      expect(stats.currentStreakDays).toBe(2);
    });
  });

  describe('computeRepertoireProgress', () => {
    it('counts mastered (status=mastered or L5), status buckets, goal percent, and ordered summaries', () => {
      const songs: Song[] = [
        makeSong({ id: 's-backlog', title: 'Locked Out of Heaven', status: 'backlog' }),
        makeSong({ id: 's-active', title: 'Holiday', status: 'active' }),
        makeSong({ id: 's-review', title: 'Everlong', status: 'review', l3PlayAlong: true }),
        makeSong({ id: 's-mastered', title: 'Billie Jean', status: 'mastered', l5ColdRecall: true }),
        makeSong({ id: 's-l5', title: 'Smells Like Teen Spirit', status: 'review', l5ColdRecall: true }),
      ];

      const sectionsBySong: Record<string, Section[]> = {
        's-active': [
          makeSection({ id: 'sec-1', songId: 's-active', name: 'Intro', isHotspot: true, bestCleanBpm: 118, targetBpm: 148 }),
        ],
        's-review': [
          makeSection({ id: 'sec-2', songId: 's-review', name: 'Chorus', isHotspot: true, bestCleanBpm: 158, targetBpm: 158 }),
        ],
      };

      const progress = computeRepertoireProgress(songs, sectionsBySong, 12);
      expect(progress.masteredCount).toBe(2);
      expect(progress.activeCount).toBe(1);
      expect(progress.reviewCount).toBe(2);
      expect(progress.backlogCount).toBe(1);
      expect(progress.yearlyGoal).toBe(12);
      expect(progress.goalPercent).toBe(17); // Math.round((2 / 12) * 100)
      expect(progress.songs.map((item) => item.song.id)).toEqual([
        's-mastered',
        's-l5',
        's-active',
        's-review',
        's-backlog',
      ]);
      expect(progress.songs.find((item) => item.song.id === 's-active')?.mastery.label).toBe('L1');
      expect(progress.songs.find((item) => item.song.id === 's-l5')?.mastery.label).toBe('L5');
    });
  });
});
