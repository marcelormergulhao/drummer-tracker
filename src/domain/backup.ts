/** Portable JSON backup validation, 90-day deletion tombstones, Smart Merge, Full Replace, and starter sample restore. */
import type {
  BackupPayload,
  BackupTombstones,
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
  TimeSignature,
} from './types';
import { resolveStatusTransition, sanitizeHttpUrl } from './songStudio';
import { getTimeSignatureSpec, isTimeSignature, normalizeRepeatCount } from './drumNotation';

export const BACKUP_SCHEMA_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 50 * 1024 * 1024;
export const TOMBSTONE_MAX_AGE_DAYS = 90;
const TOMBSTONE_MAX_AGE_MS = TOMBSTONE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

export type TombstoneBucket = keyof BackupTombstones;
export type BackupImportMode = 'merge' | 'replace';

export interface BackupStoreData {
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
  practiceLogs: PracticeLog[];
  tombstones?: BackupTombstones;
}

export interface BackupMergeSummary {
  mode: BackupImportMode;
  songsAdded: number;
  songsUpdated: number;
  songsDeleted: number;
  sectionsAdded: number;
  sectionsUpdated: number;
  sectionsDeleted: number;
  feedersAdded: number;
  feedersUpdated: number;
  feedersDeleted: number;
  logsAdded: number;
  logsUpdated: number;
  logsDeleted: number;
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
  let timeSignature: TimeSignature | undefined;
  if (raw.timeSignature !== undefined && raw.timeSignature !== null) {
    if (!isTimeSignature(raw.timeSignature)) {
      throw new Error(`${ctx}.pattern.timeSignature is invalid`);
    }
    timeSignature = raw.timeSignature;
  }
  if (timeSignature && !getTimeSignatureSpec(timeSignature).supportsTriplet && raw.subdivision === 'triplet') {
    throw new Error(`${ctx}.pattern.subdivision must be 16th for ${timeSignature}`);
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
    ...(timeSignature ? { timeSignature } : {}),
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

const TOMBSTONE_BUCKETS: TombstoneBucket[] = ['songs', 'sections', 'feeders', 'practiceLogs'];

function validateTombstoneMap(raw: unknown, ctx: string): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) throw new Error(`${ctx} must be an object`);
  const clean: Record<string, string> = {};
  for (const [id, deletedAt] of Object.entries(raw)) {
    if (!id.trim()) continue;
    if (!isNonEmptyString(deletedAt) || !Number.isFinite(Date.parse(deletedAt))) {
      throw new Error(`${ctx}.${id} must be a valid ISO timestamp`);
    }
    clean[id] = deletedAt;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function validateTombstones(raw: unknown): BackupTombstones | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) throw new Error('tombstones must be an object');
  const out: BackupTombstones = {};
  for (const bucket of TOMBSTONE_BUCKETS) {
    const validated = validateTombstoneMap(raw[bucket], `tombstones.${bucket}`);
    if (validated) out[bucket] = validated;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function pruneTombstones(
  tombstones: BackupTombstones | undefined,
  now = new Date().toISOString(),
): BackupTombstones | undefined {
  if (!tombstones) return undefined;
  const nowMs = Date.parse(now);
  const out: BackupTombstones = {};

  for (const bucket of TOMBSTONE_BUCKETS) {
    const entries = tombstones[bucket];
    if (!entries) continue;
    const kept: Record<string, string> = {};
    for (const [id, deletedAt] of Object.entries(entries)) {
      if (!id.trim() || typeof deletedAt !== 'string') continue;
      const deletedMs = Date.parse(deletedAt);
      if (!Number.isFinite(deletedMs)) continue;
      if (Number.isFinite(nowMs) && nowMs - deletedMs > TOMBSTONE_MAX_AGE_MS) continue;
      kept[id] = deletedAt;
    }
    if (Object.keys(kept).length > 0) {
      out[bucket] = kept;
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export function createBackupPayload(
  snapshot: BackupStoreData,
  exportedAt = new Date().toISOString(),
): BackupPayload {
  const tombstones = pruneTombstones(snapshot.tombstones, exportedAt);
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    songs: snapshot.songs,
    sections: snapshot.sections,
    feeders: snapshot.feeders,
    practiceLogs: snapshot.practiceLogs,
    ...(tombstones ? { tombstones } : {}),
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
    const tombstones = validateTombstones(parsed.tombstones);

    return {
      ok: true,
      payload: {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: parsed.exportedAt,
        songs,
        sections,
        feeders,
        practiceLogs,
        ...(tombstones ? { tombstones } : {}),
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

function mergeTombstoneBucket(
  localMap: Record<string, string> | undefined,
  incomingMap: Record<string, string> | undefined,
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [id, deletedAt] of Object.entries(localMap ?? {})) {
    merged[id] = deletedAt;
  }
  for (const [id, deletedAt] of Object.entries(incomingMap ?? {})) {
    const existing = merged[id];
    if (!existing || compareTimestamp(deletedAt, existing) > 0) {
      merged[id] = deletedAt;
    }
  }
  return merged;
}

function mergeByIdNewestWins<T extends { id: string; updatedAt: string }>(
  local: T[],
  incoming: T[],
  localTombstones: Record<string, string> | undefined,
  incomingTombstones: Record<string, string> | undefined,
): {
  items: T[];
  tombstones: Record<string, string>;
  added: number;
  updated: number;
  deleted: number;
} {
  const mergedTombstones = mergeTombstoneBucket(localTombstones, incomingTombstones);
  const localMap = new Map<string, T>();
  for (const item of local) {
    localMap.set(item.id, item);
  }

  const incomingMap = new Map<string, T>();
  for (const item of incoming) {
    const prev = incomingMap.get(item.id);
    if (!prev || compareTimestamp(item.updatedAt, prev.updatedAt) > 0) {
      incomingMap.set(item.id, item);
    }
  }

  const allIds = new Set<string>([...localMap.keys(), ...incomingMap.keys()]);
  const resultMap = new Map<string, T>();
  let added = 0;
  let updated = 0;
  let deleted = 0;

  for (const id of allIds) {
    const loc = localMap.get(id);
    const inc = incomingMap.get(id);

    let winner: T;
    let source: 'local' | 'incoming';
    if (loc && inc) {
      if (compareTimestamp(inc.updatedAt, loc.updatedAt) > 0) {
        winner = inc;
        source = 'incoming';
      } else {
        winner = loc;
        source = 'local';
      }
    } else if (inc) {
      winner = inc;
      source = 'incoming';
    } else {
      winner = loc!;
      source = 'local';
    }

    const deletedAt = mergedTombstones[id];
    if (deletedAt) {
      if (compareTimestamp(winner.updatedAt, deletedAt) > 0) {
        // Newer edit or restoration beats the tombstone and clears it.
        delete mergedTombstones[id];
      } else {
        // Tombstone suppresses older record.
        if (loc) deleted += 1;
        continue;
      }
    }

    resultMap.set(id, winner);
    if (!loc && source === 'incoming') {
      added += 1;
    } else if (loc && source === 'incoming') {
      updated += 1;
    }
  }

  return {
    items: Array.from(resultMap.values()),
    tombstones: mergedTombstones,
    added,
    updated,
    deleted,
  };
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
  const localPruned = pruneTombstones(local.tombstones, now);
  const incomingPruned = pruneTombstones(incoming.tombstones, now);

  const songsRes = mergeByIdNewestWins(
    local.songs,
    incoming.songs,
    localPruned?.songs,
    incomingPruned?.songs,
  );
  const sectionsRes = mergeByIdNewestWins(
    local.sections,
    incoming.sections,
    localPruned?.sections,
    incomingPruned?.sections,
  );
  const feedersRes = mergeByIdNewestWins(
    local.feeders,
    incoming.feeders,
    localPruned?.feeders,
    incomingPruned?.feeders,
  );
  const logsRes = mergeByIdNewestWins(
    local.practiceLogs,
    incoming.practiceLogs,
    localPruned?.practiceLogs,
    incomingPruned?.practiceLogs,
  );

  const validSongIds = new Set(songsRes.items.map((s) => s.id));
  const cleanSections = sectionsRes.items
    .filter((sec) => validSongIds.has(sec.songId))
    .sort((a, b) => a.order - b.order);

  const normalizedSongs = enforceSingleActiveSong(songsRes.items, cleanSections, now);
  const activeSong = normalizedSongs.find((s) => s.status === 'active') ?? null;

  const nextTombstones = pruneTombstones(
    {
      songs: songsRes.tombstones,
      sections: sectionsRes.tombstones,
      feeders: feedersRes.tombstones,
      practiceLogs: logsRes.tombstones,
    },
    now,
  );

  return {
    merged: {
      songs: normalizedSongs,
      sections: cleanSections,
      feeders: feedersRes.items,
      practiceLogs: logsRes.items,
      ...(nextTombstones ? { tombstones: nextTombstones } : {}),
    },
    summary: {
      mode: 'merge',
      songsAdded: songsRes.added,
      songsUpdated: songsRes.updated,
      songsDeleted: songsRes.deleted,
      sectionsAdded: sectionsRes.added,
      sectionsUpdated: sectionsRes.updated,
      sectionsDeleted: sectionsRes.deleted,
      feedersAdded: feedersRes.added,
      feedersUpdated: feedersRes.updated,
      feedersDeleted: feedersRes.deleted,
      logsAdded: logsRes.added,
      logsUpdated: logsRes.updated,
      logsDeleted: logsRes.deleted,
      activeSongId: activeSong?.id ?? null,
    },
  };
}

export function prepareFullReplace(
  incoming: BackupPayload,
  now = new Date().toISOString(),
): { data: BackupStoreData; summary: BackupMergeSummary } {
  const pruned = pruneTombstones(incoming.tombstones, now);
  const songsRes = mergeByIdNewestWins([], incoming.songs, undefined, pruned?.songs);
  const sectionsRes = mergeByIdNewestWins([], incoming.sections, undefined, pruned?.sections);
  const feedersRes = mergeByIdNewestWins([], incoming.feeders, undefined, pruned?.feeders);
  const logsRes = mergeByIdNewestWins([], incoming.practiceLogs, undefined, pruned?.practiceLogs);

  const validSongIds = new Set(songsRes.items.map((s) => s.id));
  const uniqueSections = sectionsRes.items
    .filter((sec) => validSongIds.has(sec.songId))
    .sort((a, b) => a.order - b.order);

  const normalizedSongs = enforceSingleActiveSong(songsRes.items, uniqueSections, now);
  const activeSong = normalizedSongs.find((s) => s.status === 'active') ?? null;
  const nextTombstones = pruneTombstones(
    {
      songs: songsRes.tombstones,
      sections: sectionsRes.tombstones,
      feeders: feedersRes.tombstones,
      practiceLogs: logsRes.tombstones,
    },
    now,
  );

  return {
    data: {
      songs: normalizedSongs,
      sections: uniqueSections,
      feeders: feedersRes.items,
      practiceLogs: logsRes.items,
      ...(nextTombstones ? { tombstones: nextTombstones } : {}),
    },
    summary: {
      mode: 'replace',
      songsAdded: normalizedSongs.length,
      songsUpdated: 0,
      songsDeleted: 0,
      sectionsAdded: uniqueSections.length,
      sectionsUpdated: 0,
      sectionsDeleted: 0,
      feedersAdded: feedersRes.items.length,
      feedersUpdated: 0,
      feedersDeleted: 0,
      logsAdded: logsRes.items.length,
      logsUpdated: 0,
      logsDeleted: 0,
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
