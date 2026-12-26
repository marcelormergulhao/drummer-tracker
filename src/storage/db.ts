/** IndexedDB repository managing songs, sections, feeders, practice logs, deletion tombstones, and transactional backup merges. */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  BackupPayload,
  BackupTombstones,
  Feeder,
  PracticeLog,
  Section,
  Song,
  SongStatus,
} from '../domain/types';
import {
  computeMissingStarterSamples,
  mergeBackupSmart,
  prepareFullReplace,
  pruneTombstones,
  type BackupImportMode,
  type BackupMergeSummary,
  type StarterRestoreSummary,
  type TombstoneBucket,
} from '../domain/backup';
import { resolveStatusTransition } from '../domain/songStudio';
import { FEEDER_CATALOG_VERSION, createStarterSeed } from './seedData';

const DEFAULT_DB_NAME = 'drummer-tracker';
const DB_VERSION = 1;
const SEED_META_KEY = 'starterSeeded';
const FEEDER_CATALOG_VERSION_KEY = 'feederCatalogVersion';
const TOMBSTONES_META_KEY = 'tombstones';

interface MetaRecord {
  key: string;
  value: boolean | string | number | BackupTombstones;
}

interface DrummerDbSchema extends DBSchema {
  songs: {
    key: string;
    value: Song;
  };
  sections: {
    key: string;
    value: Section;
    indexes: { 'by-songId': string };
  };
  feeders: {
    key: string;
    value: Feeder;
  };
  practiceLogs: {
    key: string;
    value: PracticeLog;
    indexes: { 'by-date': string };
  };
  meta: {
    key: string;
    value: MetaRecord;
  };
}

export interface StoreSnapshot {
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
  practiceLogs: PracticeLog[];
  tombstones?: BackupTombstones;
}

export type SongPatch = Partial<Omit<Song, 'id'>> | ((current: Song) => Song);
export type SectionPatch = Partial<Omit<Section, 'id' | 'songId'>> | ((current: Section) => Section);
export type FeederPatch = Partial<Omit<Feeder, 'id'>> | ((current: Feeder) => Feeder);

export interface DrummerRepository {
  init(): Promise<void>;
  getSnapshot(): Promise<StoreSnapshot>;
  getAllSongs(): Promise<Song[]>;
  putSong(song: Song): Promise<void>;
  patchSong(songId: string, patch: SongPatch): Promise<Song | null>;
  setSongStatus(songId: string, nextStatus: SongStatus): Promise<Song[]>;
  deleteSong(songId: string): Promise<void>;
  getAllSections(): Promise<Section[]>;
  getSectionsBySong(songId: string): Promise<Section[]>;
  putSection(section: Section): Promise<void>;
  patchSection(sectionId: string, patch: SectionPatch): Promise<Section | null>;
  putSections(sections: Section[]): Promise<void>;
  replaceSectionsForSong(songId: string, sections: Section[]): Promise<void>;
  deleteSection(sectionId: string): Promise<void>;
  getAllFeeders(): Promise<Feeder[]>;
  putFeeder(feeder: Feeder): Promise<void>;
  patchFeeder(feederId: string, patch: FeederPatch): Promise<Feeder | null>;
  deleteFeeder(feederId: string): Promise<void>;
  getAllPracticeLogs(): Promise<PracticeLog[]>;
  putPracticeLog(log: PracticeLog): Promise<void>;
  deletePracticeLog(logId: string): Promise<void>;
  importBackup(payload: BackupPayload, mode: BackupImportMode): Promise<BackupMergeSummary>;
  reloadStarterSamples(): Promise<StarterRestoreSummary>;
  close(): Promise<void>;
}

export function createRepository(dbName = DEFAULT_DB_NAME): DrummerRepository {
  let dbPromise: Promise<IDBPDatabase<DrummerDbSchema>> | null = null;

  function getDb(): Promise<IDBPDatabase<DrummerDbSchema>> {
    if (!dbPromise) {
      dbPromise = openDB<DrummerDbSchema>(dbName, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('songs')) {
            db.createObjectStore('songs', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('sections')) {
            const sectionStore = db.createObjectStore('sections', { keyPath: 'id' });
            sectionStore.createIndex('by-songId', 'songId');
          }
          if (!db.objectStoreNames.contains('feeders')) {
            db.createObjectStore('feeders', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('practiceLogs')) {
            const logStore = db.createObjectStore('practiceLogs', { keyPath: 'id' });
            logStore.createIndex('by-date', 'date');
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' });
          }
        },
      }).catch((err) => {
        dbPromise = null;
        throw err;
      });
    }
    return dbPromise;
  }

  function extractTombstones(record: MetaRecord | undefined): BackupTombstones | undefined {
    if (!record || typeof record.value !== 'object' || record.value === null) return undefined;
    return record.value as BackupTombstones;
  }

  function applyTombstoneUpdates(
    existing: BackupTombstones | undefined,
    updates: Partial<Record<TombstoneBucket, { record?: string[]; clear?: string[] }>>,
    now: string,
  ): BackupTombstones | undefined {
    const next: BackupTombstones = {
      ...(existing?.songs ? { songs: { ...existing.songs } } : {}),
      ...(existing?.sections ? { sections: { ...existing.sections } } : {}),
      ...(existing?.feeders ? { feeders: { ...existing.feeders } } : {}),
      ...(existing?.practiceLogs ? { practiceLogs: { ...existing.practiceLogs } } : {}),
    };

    for (const [bucketKey, change] of Object.entries(updates) as [
      TombstoneBucket,
      { record?: string[]; clear?: string[] } | undefined,
    ][]) {
      if (!change) continue;
      if (change.clear?.length && next[bucketKey]) {
        for (const id of change.clear) {
          delete next[bucketKey]![id];
        }
      }
      if (change.record?.length) {
        const map = (next[bucketKey] ??= {});
        for (const id of change.record) {
          map[id] = now;
        }
      }
    }

    return pruneTombstones(next, now);
  }

  return {
    async init() {
      const db = await getDb();
      const [seeded, catalogMeta] = await Promise.all([
        db.get('meta', SEED_META_KEY),
        db.get('meta', FEEDER_CATALOG_VERSION_KEY),
      ]);

      const currentCatalogVersion =
        typeof catalogMeta?.value === 'number' ? catalogMeta.value : 0;

      if (seeded?.value === true && currentCatalogVersion >= FEEDER_CATALOG_VERSION) {
        return;
      }

      const bundle = createStarterSeed();

      if (seeded?.value === true) {
        // One-time additive sync for existing installs: add missing built-in feeders without touching user edits or songs.
        const tx = db.transaction(['feeders', 'meta'], 'readwrite');
        const insideCatalog = await tx.objectStore('meta').get(FEEDER_CATALOG_VERSION_KEY);
        if (typeof insideCatalog?.value === 'number' && insideCatalog.value >= FEEDER_CATALOG_VERSION) {
          await tx.done;
          return;
        }
        const existingFeeders = await tx.objectStore('feeders').getAll();
        const existingIds = new Set(existingFeeders.map((f) => f.id));
        for (const feeder of bundle.feeders) {
          if (!existingIds.has(feeder.id)) {
            await tx.objectStore('feeders').put(feeder);
          }
        }
        await tx.objectStore('meta').put({
          key: FEEDER_CATALOG_VERSION_KEY,
          value: FEEDER_CATALOG_VERSION,
        });
        await tx.done;
        return;
      }

      const tx = db.transaction(['songs', 'sections', 'feeders', 'meta'], 'readwrite');
      // Re-check inside readwrite transaction so concurrent init() calls never double-seed.
      const insideFlag = await tx.objectStore('meta').get(SEED_META_KEY);
      if (insideFlag?.value === true) {
        await tx.done;
        return;
      }

      for (const song of bundle.songs) {
        await tx.objectStore('songs').put(song);
      }
      for (const section of bundle.sections) {
        await tx.objectStore('sections').put(section);
      }
      for (const feeder of bundle.feeders) {
        await tx.objectStore('feeders').put(feeder);
      }
      await tx.objectStore('meta').put({ key: SEED_META_KEY, value: true });
      await tx.objectStore('meta').put({
        key: FEEDER_CATALOG_VERSION_KEY,
        value: FEEDER_CATALOG_VERSION,
      });
      await tx.done;
    },

    async getSnapshot() {
      const db = await getDb();
      const tx = db.transaction(['songs', 'sections', 'feeders', 'practiceLogs', 'meta'], 'readonly');
      const [songs, sections, feeders, practiceLogs, tombstonesMeta] = await Promise.all([
        tx.objectStore('songs').getAll(),
        tx.objectStore('sections').getAll(),
        tx.objectStore('feeders').getAll(),
        tx.objectStore('practiceLogs').getAll(),
        tx.objectStore('meta').get(TOMBSTONES_META_KEY),
      ]);
      await tx.done;
      const tombstones = pruneTombstones(extractTombstones(tombstonesMeta));
      return {
        songs,
        sections: sections.sort((a, b) => a.order - b.order),
        feeders,
        practiceLogs,
        ...(tombstones ? { tombstones } : {}),
      };
    },

    async getAllSongs() {
      const db = await getDb();
      return db.getAll('songs');
    },

    async putSong(song) {
      const db = await getDb();
      const now = new Date().toISOString();
      if (song.status !== 'active') {
        const tx = db.transaction(['songs', 'meta'], 'readwrite');
        await tx.objectStore('songs').put(song);
        const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
        const current = extractTombstones(existingMeta);
        if (current?.songs?.[song.id]) {
          const next = applyTombstoneUpdates(current, { songs: { clear: [song.id] } }, now);
          if (next) {
            await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
          } else {
            await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
          }
        }
        await tx.done;
        return;
      }

      const tx = db.transaction(['songs', 'sections', 'meta'], 'readwrite');
      const songStore = tx.objectStore('songs');
      const [allSongs, allSections, existingMeta] = await Promise.all([
        songStore.getAll(),
        tx.objectStore('sections').getAll(),
        tx.objectStore('meta').get(TOMBSTONES_META_KEY),
      ]);

      const sectionsBySong: Record<string, Section[]> = {};
      for (const sec of allSections) {
        (sectionsBySong[sec.songId] ??= []).push(sec);
      }

      const existingIds = new Set(allSongs.map((s) => s.id));
      const merged = existingIds.has(song.id)
        ? allSongs.map((s) => (s.id === song.id ? song : s))
        : [...allSongs, song];

      const transitioned = resolveStatusTransition(merged, sectionsBySong, song.id, 'active', song.updatedAt);
      for (const item of transitioned) {
        const prev = allSongs.find((s) => s.id === item.id);
        if (item.id === song.id || !prev || prev.status !== item.status) {
          await songStore.put(item);
        }
      }
      const current = extractTombstones(existingMeta);
      if (current?.songs?.[song.id]) {
        const next = applyTombstoneUpdates(current, { songs: { clear: [song.id] } }, now);
        if (next) {
          await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
        } else {
          await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
        }
      }
      await tx.done;
    },

    async patchSong(songId, patch) {
      const db = await getDb();
      const tx = db.transaction(['songs', 'sections'], 'readwrite');
      const songStore = tx.objectStore('songs');
      const current = await songStore.get(songId);
      if (!current) {
        await tx.done;
        return null;
      }

      const now = new Date().toISOString();
      const updated: Song =
        typeof patch === 'function'
          ? { ...patch(current), id: current.id, updatedAt: now }
          : { ...current, ...patch, id: current.id, updatedAt: now };

      if (updated.status === 'active' && current.status !== 'active') {
        const [allSongs, allSections] = await Promise.all([
          songStore.getAll(),
          tx.objectStore('sections').getAll(),
        ]);
        const sectionsBySong: Record<string, Section[]> = {};
        for (const sec of allSections) {
          (sectionsBySong[sec.songId] ??= []).push(sec);
        }
        const merged = allSongs.map((s) => (s.id === songId ? updated : s));
        const transitioned = resolveStatusTransition(merged, sectionsBySong, songId, 'active', now);
        for (const item of transitioned) {
          const prev = allSongs.find((s) => s.id === item.id);
          if (item.id === songId || !prev || prev.status !== item.status) {
            await songStore.put(item);
          }
        }
      } else {
        await songStore.put(updated);
      }

      await tx.done;
      return updated;
    },

    async setSongStatus(songId, nextStatus) {
      const db = await getDb();
      const tx = db.transaction(['songs', 'sections'], 'readwrite');
      const songStore = tx.objectStore('songs');
      const [allSongs, allSections] = await Promise.all([
        songStore.getAll(),
        tx.objectStore('sections').getAll(),
      ]);

      const sectionsBySong: Record<string, Section[]> = {};
      for (const sec of allSections) {
        (sectionsBySong[sec.songId] ??= []).push(sec);
      }

      const transitioned = resolveStatusTransition(allSongs, sectionsBySong, songId, nextStatus);
      for (const item of transitioned) {
        const prev = allSongs.find((s) => s.id === item.id);
        if (!prev || prev.status !== item.status) {
          await songStore.put(item);
        }
      }
      await tx.done;
      return transitioned;
    },

    async deleteSong(songId) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['songs', 'sections', 'meta'], 'readwrite');
      await tx.objectStore('songs').delete(songId);
      const sectionStore = tx.objectStore('sections');
      const linkedIds = await sectionStore.index('by-songId').getAllKeys(songId);
      for (const id of linkedIds) {
        await sectionStore.delete(id);
      }
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const next = applyTombstoneUpdates(
        extractTombstones(existingMeta),
        {
          songs: { record: [songId] },
          ...(linkedIds.length > 0 ? { sections: { record: linkedIds } } : {}),
        },
        now,
      );
      if (next) {
        await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
      }
      await tx.done;
    },

    async getAllSections() {
      const db = await getDb();
      const sections = await db.getAll('sections');
      return sections.sort((a, b) => a.order - b.order);
    },

    async getSectionsBySong(songId) {
      const db = await getDb();
      const sections = await db.getAllFromIndex('sections', 'by-songId', songId);
      return sections.sort((a, b) => a.order - b.order);
    },

    async putSection(section) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['sections', 'meta'], 'readwrite');
      await tx.objectStore('sections').put(section);
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const current = extractTombstones(existingMeta);
      if (current?.sections?.[section.id]) {
        const next = applyTombstoneUpdates(current, { sections: { clear: [section.id] } }, now);
        if (next) {
          await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
        } else {
          await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
        }
      }
      await tx.done;
    },

    async patchSection(sectionId, patch) {
      const db = await getDb();
      const tx = db.transaction('sections', 'readwrite');
      const current = await tx.store.get(sectionId);
      if (!current) {
        await tx.done;
        return null;
      }
      const now = new Date().toISOString();
      const updated: Section =
        typeof patch === 'function'
          ? { ...patch(current), id: current.id, songId: current.songId, updatedAt: now }
          : { ...current, ...patch, id: current.id, songId: current.songId, updatedAt: now };
      await tx.store.put(updated);
      await tx.done;
      return updated;
    },

    async putSections(sections) {
      if (sections.length === 0) return;
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['sections', 'meta'], 'readwrite');
      const sectionStore = tx.objectStore('sections');
      for (const section of sections) {
        await sectionStore.put(section);
      }
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const current = extractTombstones(existingMeta);
      if (current?.sections) {
        const idsToClear = sections.map((s) => s.id).filter((id) => Boolean(current.sections?.[id]));
        if (idsToClear.length > 0) {
          const next = applyTombstoneUpdates(current, { sections: { clear: idsToClear } }, now);
          if (next) {
            await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
          } else {
            await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
          }
        }
      }
      await tx.done;
    },

    async replaceSectionsForSong(songId, sections) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['sections', 'meta'], 'readwrite');
      const sectionStore = tx.objectStore('sections');
      const existingIds = await sectionStore.index('by-songId').getAllKeys(songId);
      const incomingIds = new Set(sections.map((s) => s.id));
      const removedIds = existingIds.filter((id) => !incomingIds.has(id));
      for (const id of existingIds) {
        await sectionStore.delete(id);
      }
      for (const section of sections) {
        await sectionStore.put(section);
      }
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const next = applyTombstoneUpdates(
        extractTombstones(existingMeta),
        {
          sections: {
            record: removedIds,
            clear: sections.map((s) => s.id),
          },
        },
        now,
      );
      if (next) {
        await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
      } else {
        await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
      }
      await tx.done;
    },

    async deleteSection(sectionId) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['sections', 'meta'], 'readwrite');
      await tx.objectStore('sections').delete(sectionId);
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const next = applyTombstoneUpdates(
        extractTombstones(existingMeta),
        { sections: { record: [sectionId] } },
        now,
      );
      if (next) {
        await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
      }
      await tx.done;
    },

    async getAllFeeders() {
      const db = await getDb();
      return db.getAll('feeders');
    },

    async putFeeder(feeder) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['feeders', 'meta'], 'readwrite');
      await tx.objectStore('feeders').put(feeder);
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const current = extractTombstones(existingMeta);
      if (current?.feeders?.[feeder.id]) {
        const next = applyTombstoneUpdates(current, { feeders: { clear: [feeder.id] } }, now);
        if (next) {
          await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
        } else {
          await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
        }
      }
      await tx.done;
    },

    async patchFeeder(feederId, patch) {
      const db = await getDb();
      const tx = db.transaction('feeders', 'readwrite');
      const current = await tx.store.get(feederId);
      if (!current) {
        await tx.done;
        return null;
      }
      const now = new Date().toISOString();
      const updated: Feeder =
        typeof patch === 'function'
          ? { ...patch(current), id: current.id, updatedAt: now }
          : { ...current, ...patch, id: current.id, updatedAt: now };
      await tx.store.put(updated);
      await tx.done;
      return updated;
    },

    async deleteFeeder(feederId) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['feeders', 'meta'], 'readwrite');
      await tx.objectStore('feeders').delete(feederId);
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const next = applyTombstoneUpdates(
        extractTombstones(existingMeta),
        { feeders: { record: [feederId] } },
        now,
      );
      if (next) {
        await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
      }
      await tx.done;
    },

    async getAllPracticeLogs() {
      const db = await getDb();
      return db.getAll('practiceLogs');
    },

    async putPracticeLog(log) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['practiceLogs', 'meta'], 'readwrite');
      await tx.objectStore('practiceLogs').put(log);
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const current = extractTombstones(existingMeta);
      if (current?.practiceLogs?.[log.id]) {
        const next = applyTombstoneUpdates(current, { practiceLogs: { clear: [log.id] } }, now);
        if (next) {
          await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
        } else {
          await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
        }
      }
      await tx.done;
    },

    async deletePracticeLog(logId) {
      const db = await getDb();
      const now = new Date().toISOString();
      const tx = db.transaction(['practiceLogs', 'meta'], 'readwrite');
      await tx.objectStore('practiceLogs').delete(logId);
      const existingMeta = await tx.objectStore('meta').get(TOMBSTONES_META_KEY);
      const next = applyTombstoneUpdates(
        extractTombstones(existingMeta),
        { practiceLogs: { record: [logId] } },
        now,
      );
      if (next) {
        await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
      }
      await tx.done;
    },

    async importBackup(payload, mode) {
      const db = await getDb();
      const tx = db.transaction(['songs', 'sections', 'feeders', 'practiceLogs', 'meta'], 'readwrite');

      if (mode === 'replace') {
        const { data, summary } = prepareFullReplace(payload);
        await Promise.all([
          tx.objectStore('songs').clear(),
          tx.objectStore('sections').clear(),
          tx.objectStore('feeders').clear(),
          tx.objectStore('practiceLogs').clear(),
        ]);
        for (const song of data.songs) await tx.objectStore('songs').put(song);
        for (const section of data.sections) await tx.objectStore('sections').put(section);
        for (const feeder of data.feeders) await tx.objectStore('feeders').put(feeder);
        for (const log of data.practiceLogs) await tx.objectStore('practiceLogs').put(log);
        if (data.tombstones) {
          await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: data.tombstones });
        } else {
          await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
        }
        await tx.objectStore('meta').put({ key: SEED_META_KEY, value: true });
        await tx.done;
        return summary;
      }

      const [songs, sections, feeders, practiceLogs, tombstonesMeta] = await Promise.all([
        tx.objectStore('songs').getAll(),
        tx.objectStore('sections').getAll(),
        tx.objectStore('feeders').getAll(),
        tx.objectStore('practiceLogs').getAll(),
        tx.objectStore('meta').get(TOMBSTONES_META_KEY),
      ]);
      const { merged, summary } = mergeBackupSmart(
        {
          songs,
          sections,
          feeders,
          practiceLogs,
          tombstones: extractTombstones(tombstonesMeta),
        },
        payload,
      );

      const keepSongIds = new Set(merged.songs.map((s) => s.id));
      const keepSectionIds = new Set(merged.sections.map((s) => s.id));
      const keepFeederIds = new Set(merged.feeders.map((f) => f.id));
      const keepLogIds = new Set(merged.practiceLogs.map((l) => l.id));

      for (const song of songs) {
        if (!keepSongIds.has(song.id)) await tx.objectStore('songs').delete(song.id);
      }
      for (const section of sections) {
        if (!keepSectionIds.has(section.id)) await tx.objectStore('sections').delete(section.id);
      }
      for (const feeder of feeders) {
        if (!keepFeederIds.has(feeder.id)) await tx.objectStore('feeders').delete(feeder.id);
      }
      for (const log of practiceLogs) {
        if (!keepLogIds.has(log.id)) await tx.objectStore('practiceLogs').delete(log.id);
      }

      for (const song of merged.songs) await tx.objectStore('songs').put(song);
      for (const section of merged.sections) await tx.objectStore('sections').put(section);
      for (const feeder of merged.feeders) await tx.objectStore('feeders').put(feeder);
      for (const log of merged.practiceLogs) await tx.objectStore('practiceLogs').put(log);
      if (merged.tombstones) {
        await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: merged.tombstones });
      } else {
        await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
      }
      await tx.objectStore('meta').put({ key: SEED_META_KEY, value: true });
      await tx.done;
      return summary;
    },

    async reloadStarterSamples() {
      const db = await getDb();
      const now = new Date().toISOString();
      const seed = createStarterSeed();
      const tx = db.transaction(['songs', 'sections', 'feeders', 'meta'], 'readwrite');
      const [songs, sections, feeders, tombstonesMeta] = await Promise.all([
        tx.objectStore('songs').getAll(),
        tx.objectStore('sections').getAll(),
        tx.objectStore('feeders').getAll(),
        tx.objectStore('meta').get(TOMBSTONES_META_KEY),
      ]);
      const missing = computeMissingStarterSamples({ songs, sections, feeders }, seed);
      // Stamp restored starter records with `now` and clear their tombstones so restorations beat older remote tombstones.
      for (const song of missing.songs) {
        await tx.objectStore('songs').put({ ...song, updatedAt: now });
      }
      for (const section of missing.sections) {
        await tx.objectStore('sections').put({ ...section, updatedAt: now });
      }
      for (const feeder of missing.feeders) {
        await tx.objectStore('feeders').put({ ...feeder, updatedAt: now });
      }
      const currentTombstones = extractTombstones(tombstonesMeta);
      if (currentTombstones) {
        const next = applyTombstoneUpdates(
          currentTombstones,
          {
            songs: { clear: missing.songs.map((s) => s.id) },
            sections: { clear: missing.sections.map((s) => s.id) },
            feeders: { clear: missing.feeders.map((f) => f.id) },
          },
          now,
        );
        if (next) {
          await tx.objectStore('meta').put({ key: TOMBSTONES_META_KEY, value: next });
        } else {
          await tx.objectStore('meta').delete(TOMBSTONES_META_KEY);
        }
      }
      await tx.objectStore('meta').put({ key: SEED_META_KEY, value: true });
      await tx.done;
      return {
        songsAdded: missing.songs.length,
        sectionsAdded: missing.sections.length,
        feedersAdded: missing.feeders.length,
      };
    },

    async close() {
      const pending = dbPromise;
      if (!pending) return;
      try {
        const db = await pending;
        db.close();
      } finally {
        if (dbPromise === pending) {
          dbPromise = null;
        }
      }
    },
  };
}

export const drummerRepository = createRepository();
