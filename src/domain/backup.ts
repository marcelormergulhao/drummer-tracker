import type {
  BackupPayload,
  DrumHit,
  DrumPattern,
  DrumSubdivision,
  DrumVoice,
  ExternalLinks,
  Feeder,
  FeederSurface,
  PracticeBlockId,
  PracticeLog,
  PracticeMode,
  ScreenshotAttachment,
  Section,
  Sm2State,
  Song,
  SongStatus,
  StickingMark,
} from './types';
import { resolveStatusTransition, sanitizeHttpUrl } from './songStudio';
import { normalizeRepeatCount } from './drumNotation';

export const BACKUP_SCHEMA_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 50 * 1024 * 1024;

export type BackupImportMode = 'merge' | 'replace';

export interface BackupStoreData {
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
  practiceLogs: PracticeLog[];
}

export interface BackupMergeSummary {
  mode: BackupImportMode;
  songsAdded: number;
  songsUpdated: number;
  sectionsAdded: number;
  sectionsUpdated: number;
  feedersAdded: number;
  feedersUpdated: number;
  logsAdded: number;
  logsUpdated: number;
  activeSongId: string | null;
}

export interface StarterRestoreSummary {
  songsAdded: number;
  sectionsAdded: number;
  feedersAdded: number;
}

export type BackupValidationResult =
  | { ok: true; payload: BackupPayload }
  | { ok: false; error: string };

const VALID_SONG_STATUSES = new Set<SongStatus>(['backlog', 'active', 'review', 'mastered']);
const VALID_SURFACES = new Set<FeederSurface>(['pad', 'kit']);
const VALID_MODES = new Set<PracticeMode>(['weekday', 'pad-only', 'weekend']);
const VALID_BLOCKS = new Set<PracticeBlockId>(['warmup', 'review', 'hotspot', 'playalong']);
const VALID_SUBDIVISIONS = new Set<DrumSubdivision>(['16th', 'triplet']);
const VALID_VOICES = new Set<DrumVoice>([
  'crash',
  'ride',
  'hihat',
  'highTom',
  'midTom',
  'floorTom',
  'snare',
  'kick',
]);
const VALID_HITS = new Set<DrumHit>(['hit', 'accent', 'ghost', 'open']);
const VALID_STICKINGS = new Set<StickingMark>(['R', 'L', 'K']);
const SAFE_RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateSm2(raw: unknown, ctx: string): Sm2State | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) throw new Error(`${ctx}.sm2 must be an object`);
  if (
    !isFiniteNumber(raw.easeFactor) ||
    !isFiniteNumber(raw.intervalDays) ||
    !isFiniteNumber(raw.repetitions) ||
    !isNonEmptyString(raw.dueDate)
  ) {
    throw new Error(`${ctx}.sm2 is missing required fields`);
  }
  return {
    easeFactor: raw.easeFactor,
    intervalDays: raw.intervalDays,
    repetitions: raw.repetitions,
    dueDate: raw.dueDate,
    ...(typeof raw.lastReviewedAt === 'string' ? { lastReviewedAt: raw.lastReviewedAt } : {}),
  };
}

function validatePattern(raw: unknown, ctx: string): DrumPattern | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) throw new Error(`${ctx}.pattern must be an object`);
  if (raw.bars !== 1 && raw.bars !== 2) {
    throw new Error(`${ctx}.pattern.bars must be 1 or 2`);
  }
  if (!VALID_SUBDIVISIONS.has(raw.subdivision as DrumSubdivision)) {
    throw new Error(`${ctx}.pattern.subdivision must be 16th or triplet`);
  }
  if (!isRecord(raw.rows)) {
    throw new Error(`${ctx}.pattern.rows must be an object`);
  }

  const rows: Partial<Record<DrumVoice, (DrumHit | null)[]>> = {};
  for (const [voice, cells] of Object.entries(raw.rows)) {
    if (!VALID_VOICES.has(voice as DrumVoice)) continue;
    if (!Array.isArray(cells)) {
      throw new Error(`${ctx}.pattern.rows.${voice} must be an array`);
    }
    rows[voice as DrumVoice] = cells.map((cell) => {
      if (cell === null || cell === undefined) return null;
      if (!VALID_HITS.has(cell as DrumHit)) {
        throw new Error(`${ctx}.pattern.rows.${voice} contains invalid hit`);
      }
      return cell as DrumHit;
    });
  }

  let sticking: (StickingMark | null)[] | undefined;
  if (raw.sticking !== undefined) {
    if (!Array.isArray(raw.sticking)) {
      throw new Error(`${ctx}.pattern.sticking must be an array`);
    }
    sticking = raw.sticking.map((mark) => {
      if (mark === null || mark === undefined) return null;
      if (!VALID_STICKINGS.has(mark as StickingMark)) {
        throw new Error(`${ctx}.pattern.sticking contains invalid mark`);
      }
      return mark as StickingMark;
    });
  }

  return {
    bars: raw.bars,
    subdivision: raw.subdivision as DrumSubdivision,
    rows,
    ...(sticking ? { sticking } : {}),
  };
}

function validateScreenshots(raw: unknown, ctx: string): ScreenshotAttachment[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error(`${ctx}.screenshots must be an array`);
  return raw.map((item, idx) => {
    if (!isRecord(item)) throw new Error(`${ctx}.screenshots[${idx}] must be an object`);
    if (
      !isNonEmptyString(item.id) ||
      !isNonEmptyString(item.name) ||
      !isNonEmptyString(item.mimeType) ||
      !isNonEmptyString(item.dataUrl) ||
      !isNonEmptyString(item.createdAt)
    ) {
      throw new Error(`${ctx}.screenshots[${idx}] is missing required fields`);
    }
    if (!SAFE_RASTER_DATA_URL_RE.test(item.dataUrl)) {
      throw new Error(`${ctx}.screenshots[${idx}] must be a valid base64 PNG, JPEG, or WebP data URL`);
    }
    return {
      id: item.id,
      name: item.name,
      mimeType: item.mimeType,
      dataUrl: item.dataUrl,
      createdAt: item.createdAt,
    };
  });
}

function validateExternalLinks(raw: unknown, ctx: string): ExternalLinks {
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) throw new Error(`${ctx}.externalLinks must be an object`);
  const links: ExternalLinks = {};
  for (const key of ['songsterr', 'moises', 'soundslice', 'grooveScribe'] as const) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim()) {
      const safe = sanitizeHttpUrl(val);
      if (safe) links[key] = safe;
    }
  }
  return links;
}

function validateSong(raw: unknown, idx: number): Song {
  const ctx = `songs[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${ctx} must be an object`);
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.title) || typeof raw.artist !== 'string') {
    throw new Error(`${ctx} is missing id, title, or artist`);
  }
  if (!isFiniteNumber(raw.bpm) || raw.bpm < 20 || raw.bpm > 400) {
    throw new Error(`${ctx}.bpm must be a valid number`);
  }
  if (!VALID_SONG_STATUSES.has(raw.status as SongStatus)) {
    throw new Error(`${ctx}.status is invalid`);
  }
  if (
    typeof raw.l3PlayAlong !== 'boolean' ||
    typeof raw.l4Drumless !== 'boolean' ||
    typeof raw.l5ColdRecall !== 'boolean' ||
    !isNonEmptyString(raw.updatedAt)
  ) {
    throw new Error(`${ctx} is missing mastery flags or updatedAt`);
  }
  const safeYoutube = typeof raw.youtubeUrl === 'string' ? sanitizeHttpUrl(raw.youtubeUrl) : undefined;
  const sm2 = validateSm2(raw.sm2, ctx);

  return {
    id: raw.id,
    title: raw.title,
    artist: raw.artist,
    bpm: raw.bpm,
    status: raw.status as SongStatus,
    ...(safeYoutube ? { youtubeUrl: safeYoutube } : {}),
    externalLinks: validateExternalLinks(raw.externalLinks, ctx),
    l3PlayAlong: raw.l3PlayAlong,
    l4Drumless: raw.l4Drumless,
    l5ColdRecall: raw.l5ColdRecall,
    ...(sm2 ? { sm2 } : {}),
    updatedAt: raw.updatedAt,
  };
}

function validateSection(raw: unknown, idx: number): Section {
  const ctx = `sections[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${ctx} must be an object`);
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.songId) || !isNonEmptyString(raw.name)) {
    throw new Error(`${ctx} is missing id, songId, or name`);
  }
  if (
    !isFiniteNumber(raw.order) ||
    !isFiniteNumber(raw.targetBpm) ||
    !isFiniteNumber(raw.workingBpm) ||
    !isFiniteNumber(raw.bestCleanBpm) ||
    !isFiniteNumber(raw.streak) ||
    (raw.stepBpm !== 3 && raw.stepBpm !== 5) ||
    typeof raw.isHotspot !== 'boolean' ||
    !Array.isArray(raw.tags) ||
    !isNonEmptyString(raw.updatedAt)
  ) {
    throw new Error(`${ctx} has invalid tempo, streak, tags, or updatedAt fields`);
  }
  const tags = raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
  const pattern = validatePattern(raw.pattern, ctx);
  const repeatCount = normalizeRepeatCount(raw.repeatCount);
  const screenshots = validateScreenshots(raw.screenshots, ctx);
  const sm2 = validateSm2(raw.sm2, ctx);
  const safeLink = typeof raw.link === 'string' ? sanitizeHttpUrl(raw.link) : undefined;

  return {
    id: raw.id,
    songId: raw.songId,
    name: raw.name,
    order: raw.order,
    ...(isFiniteNumber(raw.startSec) ? { startSec: raw.startSec } : {}),
    ...(isFiniteNumber(raw.endSec) ? { endSec: raw.endSec } : {}),
    targetBpm: raw.targetBpm,
    workingBpm: raw.workingBpm,
    bestCleanBpm: raw.bestCleanBpm,
    streak: raw.streak,
    stepBpm: raw.stepBpm,
    isHotspot: raw.isHotspot,
    tags,
    ...(typeof raw.note === 'string' && raw.note.length > 0 ? { note: raw.note } : {}),
    ...(safeLink ? { link: safeLink } : {}),
    ...(pattern ? { pattern } : {}),
    ...(repeatCount !== undefined ? { repeatCount } : {}),
    screenshots,
    ...(sm2 ? { sm2 } : {}),
    updatedAt: raw.updatedAt,
  };
}

function validateFeeder(raw: unknown, idx: number): Feeder {
  const ctx = `feeders[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${ctx} must be an object`);
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.name) ||
    !VALID_SURFACES.has(raw.surface as FeederSurface) ||
    !Array.isArray(raw.tags) ||
    !isFiniteNumber(raw.defaultBpm) ||
    typeof raw.notes !== 'string' ||
    !isNonEmptyString(raw.updatedAt)
  ) {
    throw new Error(`${ctx} has invalid fields`);
  }
  const tags = raw.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
  const pattern = validatePattern(raw.pattern, ctx);

  return {
    id: raw.id,
    name: raw.name,
    surface: raw.surface as FeederSurface,
    tags,
    defaultBpm: raw.defaultBpm,
    notes: raw.notes,
    ...(pattern ? { pattern } : {}),
    updatedAt: raw.updatedAt,
  };
}

function validatePracticeLog(raw: unknown, idx: number): PracticeLog {
  const ctx = `practiceLogs[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${ctx} must be an object`);
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.date) ||
    !VALID_MODES.has(raw.mode as PracticeMode) ||
    !isFiniteNumber(raw.kitMinutes) ||
    !isFiniteNumber(raw.padMinutes) ||
    !Array.isArray(raw.completedBlocks) ||
    !isNonEmptyString(raw.updatedAt)
  ) {
    throw new Error(`${ctx} has invalid fields`);
  }
  const completedBlocks = raw.completedBlocks.filter((b): b is PracticeBlockId =>
    VALID_BLOCKS.has(b as PracticeBlockId),
  );

  return {
    id: raw.id,
    date: raw.date,
    mode: raw.mode as PracticeMode,
    kitMinutes: Math.max(0, Math.round(raw.kitMinutes)),
    padMinutes: Math.max(0, Math.round(raw.padMinutes)),
    ...(typeof raw.songId === 'string' && raw.songId.trim() ? { songId: raw.songId } : {}),
    completedBlocks,
    ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note } : {}),
    updatedAt: raw.updatedAt,
  };
}

export function createBackupPayload(
  snapshot: BackupStoreData,
  exportedAt = new Date().toISOString(),
): BackupPayload {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    songs: snapshot.songs,
    sections: snapshot.sections,
    feeders: snapshot.feeders,
    practiceLogs: snapshot.practiceLogs,
  };
}

export function parseAndValidateBackup(rawText: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Backup root must be a JSON object.' };
  }

  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup schemaVersion (${String(parsed.schemaVersion)}). Expected ${BACKUP_SCHEMA_VERSION}.`,
    };
  }

  if (!isNonEmptyString(parsed.exportedAt)) {
    return { ok: false, error: 'Backup is missing exportedAt timestamp.' };
  }

  if (
    !Array.isArray(parsed.songs) ||
    !Array.isArray(parsed.sections) ||
    !Array.isArray(parsed.feeders) ||
    !Array.isArray(parsed.practiceLogs)
  ) {
    return {
      ok: false,
      error: 'Backup must include songs, sections, feeders, and practiceLogs arrays.',
    };
  }

  try {
    const songs = parsed.songs.map(validateSong);
    const sections = parsed.sections.map(validateSection);
    const feeders = parsed.feeders.map(validateFeeder);
    const practiceLogs = parsed.practiceLogs.map(validatePracticeLog);

    return {
      ok: true,
      payload: {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: parsed.exportedAt,
        songs,
        sections,
        feeders,
        practiceLogs,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid backup data: ${err.message}` : 'Invalid backup data.',
    };
  }
}

function compareTimestamp(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isFinite(ta) && Number.isFinite(tb)) {
    if (ta !== tb) return ta - tb;
  }
  return a.localeCompare(b);
}

function mergeByIdNewestWins<T extends { id: string; updatedAt: string }>(
  local: T[],
  incoming: T[],
): { items: T[]; added: number; updated: number } {
  const map = new Map<string, T>();
  for (const item of local) {
    map.set(item.id, item);
  }

  let added = 0;
  let updated = 0;

  for (const candidate of incoming) {
    const existing = map.get(candidate.id);
    if (!existing) {
      map.set(candidate.id, candidate);
      added += 1;
    } else if (compareTimestamp(candidate.updatedAt, existing.updatedAt) > 0) {
      map.set(candidate.id, candidate);
      updated += 1;
    }
  }

  return { items: Array.from(map.values()), added, updated };
}

export function enforceSingleActiveSong(
  songs: Song[],
  sections: Section[],
  now = new Date().toISOString(),
): Song[] {
  const activeSongs = songs.filter((s) => s.status === 'active');
  if (activeSongs.length <= 1) return songs;

  const sortedActives = [...activeSongs].sort((a, b) => {
    const cmp = compareTimestamp(b.updatedAt, a.updatedAt);
    if (cmp !== 0) return cmp;
    return a.id.localeCompare(b.id);
  });
  const winner = sortedActives[0];

  const sectionsBySong: Record<string, Section[]> = {};
  for (const sec of sections) {
    (sectionsBySong[sec.songId] ??= []).push(sec);
  }

  return resolveStatusTransition(songs, sectionsBySong, winner.id, 'active', now);
}

export function mergeBackupSmart(
  local: BackupStoreData,
  incoming: BackupPayload,
  now = new Date().toISOString(),
): { merged: BackupStoreData; summary: BackupMergeSummary } {
  const songsRes = mergeByIdNewestWins(local.songs, incoming.songs);
  const sectionsRes = mergeByIdNewestWins(local.sections, incoming.sections);
  const feedersRes = mergeByIdNewestWins(local.feeders, incoming.feeders);
  const logsRes = mergeByIdNewestWins(local.practiceLogs, incoming.practiceLogs);

  const validSongIds = new Set(songsRes.items.map((s) => s.id));
  const cleanSections = sectionsRes.items
    .filter((sec) => validSongIds.has(sec.songId))
    .sort((a, b) => a.order - b.order);

  const normalizedSongs = enforceSingleActiveSong(songsRes.items, cleanSections, now);
  const activeSong = normalizedSongs.find((s) => s.status === 'active') ?? null;

  return {
    merged: {
      songs: normalizedSongs,
      sections: cleanSections,
      feeders: feedersRes.items,
      practiceLogs: logsRes.items,
    },
    summary: {
      mode: 'merge',
      songsAdded: songsRes.added,
      songsUpdated: songsRes.updated,
      sectionsAdded: sectionsRes.added,
      sectionsUpdated: sectionsRes.updated,
      feedersAdded: feedersRes.added,
      feedersUpdated: feedersRes.updated,
      logsAdded: logsRes.added,
      logsUpdated: logsRes.updated,
      activeSongId: activeSong?.id ?? null,
    },
  };
}

export function prepareFullReplace(
  incoming: BackupPayload,
  now = new Date().toISOString(),
): { data: BackupStoreData; summary: BackupMergeSummary } {
  const uniqueSongs = Array.from(new Map(incoming.songs.map((s) => [s.id, s])).values());
  const validSongIds = new Set(uniqueSongs.map((s) => s.id));
  const uniqueSections = Array.from(new Map(incoming.sections.map((s) => [s.id, s])).values())
    .filter((sec) => validSongIds.has(sec.songId))
    .sort((a, b) => a.order - b.order);
  const uniqueFeeders = Array.from(new Map(incoming.feeders.map((f) => [f.id, f])).values());
  const uniqueLogs = Array.from(new Map(incoming.practiceLogs.map((l) => [l.id, l])).values());

  const normalizedSongs = enforceSingleActiveSong(uniqueSongs, uniqueSections, now);
  const activeSong = normalizedSongs.find((s) => s.status === 'active') ?? null;

  return {
    data: {
      songs: normalizedSongs,
      sections: uniqueSections,
      feeders: uniqueFeeders,
      practiceLogs: uniqueLogs,
    },
    summary: {
      mode: 'replace',
      songsAdded: normalizedSongs.length,
      songsUpdated: 0,
      sectionsAdded: uniqueSections.length,
      sectionsUpdated: 0,
      feedersAdded: uniqueFeeders.length,
      feedersUpdated: 0,
      logsAdded: uniqueLogs.length,
      logsUpdated: 0,
      activeSongId: activeSong?.id ?? null,
    },
  };
}

export function computeMissingStarterSamples(
  local: Pick<BackupStoreData, 'songs' | 'sections' | 'feeders'>,
  seed: Pick<BackupStoreData, 'songs' | 'sections' | 'feeders'>,
): { songs: Song[]; sections: Section[]; feeders: Feeder[] } {
  const existingSongIds = new Set(local.songs.map((s) => s.id));
  const existingSectionIds = new Set(local.sections.map((s) => s.id));
  const existingFeederIds = new Set(local.feeders.map((f) => f.id));
  const hasExistingActive = local.songs.some((s) => s.status === 'active');

  const missingSongs = seed.songs
    .filter((s) => !existingSongIds.has(s.id))
    .map((s) =>
      hasExistingActive && s.status === 'active'
        ? { ...s, status: 'backlog' as SongStatus }
        : s,
    );

  const restoredSongIds = new Set(missingSongs.map((s) => s.id));
  const missingSections = seed.sections.filter(
    (sec) => !existingSectionIds.has(sec.id) && (restoredSongIds.has(sec.songId) || existingSongIds.has(sec.songId)),
  );
  const missingFeeders = seed.feeders.filter((f) => !existingFeederIds.has(f.id));

  return {
    songs: missingSongs,
    sections: missingSections,
    feeders: missingFeeders,
  };
}
