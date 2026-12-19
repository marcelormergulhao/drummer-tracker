import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Feeder, PracticeLog, Section, Song } from '../domain/types';
import { createStarterSeed } from './seedData';

const DEFAULT_DB_NAME = 'drummer-tracker';
const DB_VERSION = 1;
const SEED_META_KEY = 'starterSeeded';

interface MetaRecord {
  key: string;
  value: boolean | string | number;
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
}

export interface DrummerRepository {
  init(): Promise<void>;
  getSnapshot(): Promise<StoreSnapshot>;
  getAllSongs(): Promise<Song[]>;
  putSong(song: Song): Promise<void>;
  deleteSong(songId: string): Promise<void>;
  getAllSections(): Promise<Section[]>;
  getSectionsBySong(songId: string): Promise<Section[]>;
  putSection(section: Section): Promise<void>;
  deleteSection(sectionId: string): Promise<void>;
  getAllFeeders(): Promise<Feeder[]>;
  putFeeder(feeder: Feeder): Promise<void>;
  deleteFeeder(feederId: string): Promise<void>;
  getAllPracticeLogs(): Promise<PracticeLog[]>;
  putPracticeLog(log: PracticeLog): Promise<void>;
  deletePracticeLog(logId: string): Promise<void>;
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

  return {
    async init() {
      const db = await getDb();
      const seeded = await db.get('meta', SEED_META_KEY);
      if (seeded?.value === true) return;

      const bundle = createStarterSeed();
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
      await tx.done;
    },

    async getSnapshot() {
      const db = await getDb();
      const tx = db.transaction(['songs', 'sections', 'feeders', 'practiceLogs'], 'readonly');
      const [songs, sections, feeders, practiceLogs] = await Promise.all([
        tx.objectStore('songs').getAll(),
        tx.objectStore('sections').getAll(),
        tx.objectStore('feeders').getAll(),
        tx.objectStore('practiceLogs').getAll(),
      ]);
      await tx.done;
      return {
        songs,
        sections: sections.sort((a, b) => a.order - b.order),
        feeders,
        practiceLogs,
      };
    },

    async getAllSongs() {
      const db = await getDb();
      return db.getAll('songs');
    },

    async putSong(song) {
      const db = await getDb();
      await db.put('songs', song);
    },

    async deleteSong(songId) {
      const db = await getDb();
      const tx = db.transaction(['songs', 'sections'], 'readwrite');
      await tx.objectStore('songs').delete(songId);
      const sectionStore = tx.objectStore('sections');
      const linkedIds = await sectionStore.index('by-songId').getAllKeys(songId);
      for (const id of linkedIds) {
        await sectionStore.delete(id);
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
      await db.put('sections', section);
    },

    async deleteSection(sectionId) {
      const db = await getDb();
      await db.delete('sections', sectionId);
    },

    async getAllFeeders() {
      const db = await getDb();
      return db.getAll('feeders');
    },

    async putFeeder(feeder) {
      const db = await getDb();
      await db.put('feeders', feeder);
    },

    async deleteFeeder(feederId) {
      const db = await getDb();
      await db.delete('feeders', feederId);
    },

    async getAllPracticeLogs() {
      const db = await getDb();
      return db.getAll('practiceLogs');
    },

    async putPracticeLog(log) {
      const db = await getDb();
      await db.put('practiceLogs', log);
    },

    async deletePracticeLog(logId) {
      const db = await getDb();
      await db.delete('practiceLogs', logId);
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
