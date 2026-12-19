import type { Section, Sm2State, Song } from './types';

export const MIN_BPM = 30;
export const MAX_BPM = 300;
export const STREAK_TARGET = 5;
export const RESET_PENALTY_BPM = 5;
export const MIN_RESET_BPM = 40;
export const DECODE_THRESHOLD_RATIO = 0.7;
export const DEFAULT_EASE_FACTOR = 2.5;
export const MIN_EASE_FACTOR = 1.3;
export const MAX_EASE_FACTOR = 3.0;
export const INITIAL_HOTSPOT_INTERVAL_DAYS = 1;
export const INITIAL_COLD_RECALL_INTERVAL_DAYS = 14;
export const DAILY_REVIEW_CAP = 2;

export type Sm2Rating = 'hard' | 'good' | 'easy';
export type ManualMasteryGate = 'l3PlayAlong' | 'l4Drumless' | 'l5ColdRecall';
export type MasteryLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface SongMasterySummary {
  level: MasteryLevel;
  label: `L${MasteryLevel}`;
  l0Mapped: boolean;
  l1Decoded: boolean;
  l2UpToSpeed: boolean;
  l3PlayAlong: boolean;
  l4Drumless: boolean;
  l5ColdRecall: boolean;
  decodedCount: number;
  atSpeedCount: number;
  gateSectionCount: number;
  usingAllSectionsFallback: boolean;
}

export interface DueSectionReviewItem {
  kind: 'section';
  id: string;
  songId: string;
  songTitle: string;
  sectionId: string;
  label: string;
  workingBpm: number;
  targetBpm: number;
  bestCleanBpm: number;
  sm2: Sm2State;
}

export interface DueSongReviewItem {
  kind: 'song';
  id: string;
  songId: string;
  songTitle: string;
  label: string;
  bpm: number;
  sm2: Sm2State;
}

export type DueReviewItem = DueSectionReviewItem | DueSongReviewItem;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function toLocalDateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return `${utcDate.getUTCFullYear()}-${pad2(utcDate.getUTCMonth() + 1)}-${pad2(utcDate.getUTCDate())}`;
}

export function clampBpm(value: number, min = MIN_BPM, max = MAX_BPM): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function isSectionDecoded(section: Pick<Section, 'bestCleanBpm' | 'targetBpm'>): boolean {
  return section.targetBpm > 0 && section.bestCleanBpm / section.targetBpm >= DECODE_THRESHOLD_RATIO;
}

export function isHotspotDecoded(section: Pick<Section, 'isHotspot' | 'bestCleanBpm' | 'targetBpm'>): boolean {
  return section.isHotspot && isSectionDecoded(section);
}

export function createInitialHotspotSm2(todayKey: string = toLocalDateKey()): Sm2State {
  return {
    easeFactor: DEFAULT_EASE_FACTOR,
    intervalDays: INITIAL_HOTSPOT_INTERVAL_DAYS,
    repetitions: 0,
    dueDate: addDaysToDateKey(todayKey, INITIAL_HOTSPOT_INTERVAL_DAYS),
  };
}

export function createInitialColdRecallSm2(todayKey: string = toLocalDateKey()): Sm2State {
  return {
    easeFactor: DEFAULT_EASE_FACTOR,
    intervalDays: INITIAL_COLD_RECALL_INTERVAL_DAYS,
    // Start at repetitions=2 so passing Good/Easy reviews scale forward from 14d instead of collapsing to 1d/4d.
    repetitions: 2,
    dueDate: addDaysToDateKey(todayKey, INITIAL_COLD_RECALL_INTERVAL_DAYS),
  };
}

export function ensureHotspotSm2(section: Section, todayKey: string = toLocalDateKey()): Section {
  if (!isHotspotDecoded(section) || section.sm2) return section;
  return {
    ...section,
    sm2: createInitialHotspotSm2(todayKey),
  };
}

export function getSectionProgressPercent(section: Pick<Section, 'bestCleanBpm' | 'targetBpm'>): number {
  if (section.targetBpm <= 0 || section.bestCleanBpm <= 0) return 0;
  return Math.round((section.bestCleanBpm / section.targetBpm) * 100);
}

export function applyCleanRep(section: Section, todayKey: string = toLocalDateKey()): Section {
  const nextStreak = section.streak + 1;
  if (nextStreak < STREAK_TARGET) {
    return {
      ...section,
      streak: nextStreak,
    };
  }

  const bestCleanBpm = Math.max(section.bestCleanBpm, section.workingBpm);
  const nextWorkingBpm =
    section.workingBpm < section.targetBpm
      ? Math.min(section.targetBpm, section.workingBpm + section.stepBpm)
      : Math.min(MAX_BPM, section.workingBpm + section.stepBpm);

  return ensureHotspotSm2(
    {
      ...section,
      workingBpm: nextWorkingBpm,
      bestCleanBpm,
      streak: 0,
    },
    todayKey,
  );
}

export function applyMissedRep(section: Section): Section {
  const workingBpm =
    section.workingBpm < MIN_RESET_BPM
      ? Math.max(MIN_BPM, section.workingBpm)
      : Math.max(MIN_RESET_BPM, section.workingBpm - RESET_PENALTY_BPM);

  return {
    ...section,
    workingBpm,
    streak: 0,
  };
}

export function applyManualBpms(
  section: Section,
  patch: { workingBpm?: number; targetBpm?: number; bestCleanBpm?: number },
  todayKey: string = toLocalDateKey(),
): Section {
  const next: Section = {
    ...section,
    workingBpm:
      patch.workingBpm !== undefined
        ? clampBpm(patch.workingBpm, MIN_BPM, MAX_BPM)
        : section.workingBpm,
    targetBpm:
      patch.targetBpm !== undefined
        ? clampBpm(patch.targetBpm, MIN_BPM, MAX_BPM)
        : section.targetBpm,
    bestCleanBpm:
      patch.bestCleanBpm !== undefined
        ? clampBpm(patch.bestCleanBpm, 0, MAX_BPM)
        : section.bestCleanBpm,
  };
  return ensureHotspotSm2(next, todayKey);
}

export function computeSongMastery(song: Song, sections: Section[]): SongMasterySummary {
  const l0Mapped = sections.length > 0;
  const hotspots = sections.filter((s) => s.isHotspot);
  const usingAllSectionsFallback = l0Mapped && hotspots.length === 0;
  const gateSections = hotspots.length > 0 ? hotspots : sections;

  const decodedCount = gateSections.filter((s) => isSectionDecoded(s)).length;
  const atSpeedCount = gateSections.filter(
    (s) => s.targetBpm > 0 && s.bestCleanBpm >= s.targetBpm,
  ).length;

  const l1Decoded = gateSections.length > 0 && decodedCount === gateSections.length;
  const l2UpToSpeed = gateSections.length > 0 && atSpeedCount === gateSections.length;
  const { l3PlayAlong, l4Drumless, l5ColdRecall } = song;

  const level: MasteryLevel = l5ColdRecall
    ? 5
    : l4Drumless
      ? 4
      : l3PlayAlong
        ? 3
        : l2UpToSpeed
          ? 2
          : l1Decoded
            ? 1
            : 0;

  return {
    level,
    label: `L${level}`,
    l0Mapped,
    l1Decoded,
    l2UpToSpeed,
    l3PlayAlong,
    l4Drumless,
    l5ColdRecall,
    decodedCount,
    atSpeedCount,
    gateSectionCount: gateSections.length,
    usingAllSectionsFallback,
  };
}

export function toggleSongMasteryGate(
  song: Song,
  gate: ManualMasteryGate,
  checked: boolean,
  todayKey: string = toLocalDateKey(),
): Song {
  const next: Song = {
    ...song,
    [gate]: checked,
  };

  if (gate === 'l5ColdRecall' && checked) {
    next.status = 'mastered';
  }

  if ((gate === 'l4Drumless' || gate === 'l5ColdRecall') && checked && !next.sm2) {
    next.sm2 = createInitialColdRecallSm2(todayKey);
  }

  return next;
}

export function rateSm2(
  state: Sm2State,
  rating: Sm2Rating,
  todayKey: string = toLocalDateKey(),
  nowIso: string = new Date().toISOString(),
): Sm2State {
  let intervalDays: number;
  let repetitions: number;
  let easeFactor: number;

  if (rating === 'hard') {
    intervalDays = 1;
    repetitions = 0;
    easeFactor = Math.max(MIN_EASE_FACTOR, round2(state.easeFactor - 0.15));
  } else if (rating === 'good') {
    intervalDays =
      state.repetitions === 0
        ? 1
        : state.repetitions === 1
          ? 3
          : Math.max(1, Math.round(state.intervalDays * state.easeFactor));
    repetitions = state.repetitions + 1;
    easeFactor = state.easeFactor;
  } else {
    intervalDays =
      state.repetitions === 0
        ? 4
        : state.repetitions === 1
          ? 7
          : Math.max(1, Math.round(state.intervalDays * state.easeFactor * 1.3));
    repetitions = state.repetitions + 1;
    easeFactor = Math.min(MAX_EASE_FACTOR, round2(state.easeFactor + 0.15));
  }

  return {
    easeFactor,
    intervalDays,
    repetitions,
    dueDate: addDaysToDateKey(todayKey, intervalDays),
    lastReviewedAt: nowIso,
  };
}

export function getDueReviewItems(
  songs: Song[],
  sections: Section[],
  todayKey: string = toLocalDateKey(),
  limit: number = DAILY_REVIEW_CAP,
): DueReviewItem[] {
  if (limit <= 0) return [];

  const songMap = new Map<string, Song>();
  for (const song of songs) {
    songMap.set(song.id, song);
  }

  const items: DueReviewItem[] = [];

  for (const song of songs) {
    if (song.status === 'backlog') continue;
    if ((song.l4Drumless || song.l5ColdRecall) && song.sm2 && song.sm2.dueDate <= todayKey) {
      items.push({
        kind: 'song',
        id: song.id,
        songId: song.id,
        songTitle: song.title,
        label: `${song.title} · Cold Recall`,
        bpm: song.bpm,
        sm2: song.sm2,
      });
    }
  }

  for (const section of sections) {
    const song = songMap.get(section.songId);
    if (!song || song.status === 'backlog') continue;
    if (!isHotspotDecoded(section) || !section.sm2) continue;
    if (section.sm2.dueDate <= todayKey) {
      items.push({
        kind: 'section',
        id: section.id,
        songId: song.id,
        songTitle: song.title,
        sectionId: section.id,
        label: `${song.title} · ${section.name}`,
        workingBpm: section.workingBpm,
        targetBpm: section.targetBpm,
        bestCleanBpm: section.bestCleanBpm,
        sm2: section.sm2,
      });
    }
  }

  items.sort(
    (a, b) =>
      a.sm2.dueDate.localeCompare(b.sm2.dueDate) ||
      a.kind.localeCompare(b.kind) ||
      a.id.localeCompare(b.id),
  );

  return items.slice(0, limit);
}
