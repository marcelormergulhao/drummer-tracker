import type { Feeder, PracticeLog, PracticeMode, Section, Song } from './types';
import {
  addDaysToDateKey,
  computeSongMastery,
  toLocalDateKey,
  type SongMasterySummary,
} from './practiceEngine';

export const MAX_SESSION_MINUTES = 300;
export const DEFAULT_YEARLY_SONG_GOAL = 12;

export const MODE_DEFAULT_MINUTES: Record<PracticeMode, { kit: number; pad: number }> = {
  weekday: { kit: 25, pad: 5 },
  'pad-only': { kit: 0, pad: 30 },
  weekend: { kit: 45, pad: 15 },
};

export interface WarmUpMatchResult {
  feeders: Feeder[];
  matchedTags: string[];
  isFallback: boolean;
}

export interface PracticeStats {
  currentStreakDays: number;
  totalKitMinutes: number;
  totalPadMinutes: number;
  totalSessions: number;
  sessionsLast7Days: number;
}

export interface RepertoireSongSummary {
  song: Song;
  mastery: SongMasterySummary;
  isMastered: boolean;
}

export interface RepertoireProgress {
  masteredCount: number;
  activeCount: number;
  reviewCount: number;
  backlogCount: number;
  yearlyGoal: number;
  goalPercent: number;
  songs: RepertoireSongSummary[];
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase();
}

function sortPadFirstByName(feeders: Feeder[]): Feeder[] {
  return [...feeders].sort((a, b) => {
    if (a.surface !== b.surface) return a.surface === 'pad' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function clampSessionMinutes(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_SESSION_MINUTES, Math.max(0, Math.round(value)));
}

export function groupSectionsBySong(sections: Section[]): Record<string, Section[]> {
  const map: Record<string, Section[]> = {};
  for (const section of sections) {
    (map[section.songId] ??= []).push(section);
  }
  return map;
}

export function matchWarmUpFeeders(
  activeSongSections: Section[],
  feeders: Feeder[],
  padOnly: boolean,
): WarmUpMatchResult {
  const hotspots = activeSongSections.filter((s) => s.isHotspot);
  const hotspotTags = hotspots.flatMap((s) => s.tags).filter((t) => t.trim().length > 0);
  const sourceTags =
    hotspotTags.length > 0
      ? hotspotTags
      : activeSongSections.flatMap((s) => s.tags).filter((t) => t.trim().length > 0);

  const normalizedTagSet = new Set(sourceTags.map(normalizeTag));
  const uniqueTags = Array.from(new Set(sourceTags.map((t) => t.trim())));

  if (normalizedTagSet.size === 0 || feeders.length === 0) {
    return {
      feeders: sortPadFirstByName(feeders),
      matchedTags: [],
      isFallback: true,
    };
  }

  const scored = feeders
    .map((feeder) => {
      const overlap = feeder.tags.reduce(
        (count, tag) => (normalizedTagSet.has(normalizeTag(tag)) ? count + 1 : count),
        0,
      );
      return { feeder, overlap };
    })
    .filter((entry) => entry.overlap > 0);

  if (scored.length === 0) {
    return {
      feeders: sortPadFirstByName(feeders),
      matchedTags: uniqueTags,
      isFallback: true,
    };
  }

  scored.sort((a, b) => {
    if (padOnly) {
      if (a.feeder.surface !== b.feeder.surface) {
        return a.feeder.surface === 'pad' ? -1 : 1;
      }
      if (b.overlap !== a.overlap) return b.overlap - a.overlap;
      return a.feeder.name.localeCompare(b.feeder.name);
    }

    // Normal Kit day: rank by tag overlap descending first, with pad as tie-breaker
    if (b.overlap !== a.overlap) return b.overlap - a.overlap;
    if (a.feeder.surface !== b.feeder.surface) {
      return a.feeder.surface === 'pad' ? -1 : 1;
    }
    return a.feeder.name.localeCompare(b.feeder.name);
  });

  const matchedFeeders = scored.map((entry) => entry.feeder);

  if (padOnly && !matchedFeeders.some((f) => f.surface === 'pad')) {
    const padFeeders = feeders
      .filter((f) => f.surface === 'pad')
      .sort((a, b) => a.name.localeCompare(b.name));
    if (padFeeders.length > 0) {
      return {
        feeders: [...padFeeders, ...matchedFeeders],
        matchedTags: uniqueTags,
        isFallback: true,
      };
    }
  }

  return {
    feeders: matchedFeeders,
    matchedTags: uniqueTags,
    isFallback: false,
  };
}

/** Deterministically rotates daily warm-up default across top-ranked matched feeders using YYYY-MM-DD. */
export function pickDailyDefaultFeeder(matchedFeeders: Feeder[], todayKey: string): Feeder | null {
  if (matchedFeeders.length === 0) return null;
  const poolSize = Math.min(matchedFeeders.length, 4);
  let hash = 0;
  for (let i = 0; i < todayKey.length; i += 1) {
    hash = (hash * 31 + todayKey.charCodeAt(i)) >>> 0;
  }
  return matchedFeeders[hash % poolSize];
}

export function selectPriorityHotspots(activeSongSections: Section[]): Section[] {
  const hotspots = activeSongSections.filter((s) => s.isHotspot);
  const pool = hotspots.length > 0 ? hotspots : activeSongSections;

  return [...pool].sort((a, b) => {
    const ratioA = a.targetBpm > 0 ? a.bestCleanBpm / a.targetBpm : 0;
    const ratioB = b.targetBpm > 0 ? b.bestCleanBpm / b.targetBpm : 0;
    if (ratioA !== ratioB) return ratioA - ratioB;
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id);
  });
}

export function computePracticeStats(
  logs: PracticeLog[],
  todayKey: string = toLocalDateKey(),
): PracticeStats {
  let totalKitMinutes = 0;
  let totalPadMinutes = 0;
  let sessionsLast7Days = 0;
  const uniqueDates = new Set<string>();
  const windowStart = addDaysToDateKey(todayKey, -6);

  for (const log of logs) {
    totalKitMinutes += Math.max(0, Math.round(log.kitMinutes));
    totalPadMinutes += Math.max(0, Math.round(log.padMinutes));
    if (log.date) {
      uniqueDates.add(log.date);
      if (log.date >= windowStart && log.date <= todayKey) {
        sessionsLast7Days += 1;
      }
    }
  }

  let currentStreakDays = 0;
  let cursor: string | null = null;
  if (uniqueDates.has(todayKey)) {
    cursor = todayKey;
  } else {
    const yesterday = addDaysToDateKey(todayKey, -1);
    if (uniqueDates.has(yesterday)) {
      cursor = yesterday;
    }
  }

  while (cursor && uniqueDates.has(cursor)) {
    currentStreakDays += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }

  return {
    currentStreakDays,
    totalKitMinutes,
    totalPadMinutes,
    totalSessions: logs.length,
    sessionsLast7Days,
  };
}

function getRepertoireSortRank(song: Song, isMastered: boolean): number {
  if (isMastered) return 0;
  if (song.status === 'active') return 1;
  if (song.status === 'review') return 2;
  return 3;
}

export function computeRepertoireProgress(
  songs: Song[],
  sectionsBySong: Record<string, Section[]>,
  yearlyGoal: number = DEFAULT_YEARLY_SONG_GOAL,
): RepertoireProgress {
  let masteredCount = 0;
  let activeCount = 0;
  let reviewCount = 0;
  let backlogCount = 0;

  const summaries: RepertoireSongSummary[] = songs.map((song) => {
    const mastery = computeSongMastery(song, sectionsBySong[song.id] ?? []);
    const isMastered = song.status === 'mastered' || mastery.level === 5;
    if (isMastered) masteredCount += 1;
    if (song.status === 'active') activeCount += 1;
    if (song.status === 'review') reviewCount += 1;
    if (song.status === 'backlog') backlogCount += 1;
    return { song, mastery, isMastered };
  });

  summaries.sort((a, b) => {
    const rankDiff = getRepertoireSortRank(a.song, a.isMastered) - getRepertoireSortRank(b.song, b.isMastered);
    if (rankDiff !== 0) return rankDiff;
    if (b.mastery.level !== a.mastery.level) return b.mastery.level - a.mastery.level;
    return a.song.title.localeCompare(b.song.title);
  });

  const goalPercent =
    yearlyGoal > 0 ? Math.min(100, Math.round((masteredCount / yearlyGoal) * 100)) : 0;

  return {
    masteredCount,
    activeCount,
    reviewCount,
    backlogCount,
    yearlyGoal,
    goalPercent,
    songs: summaries,
  };
}
