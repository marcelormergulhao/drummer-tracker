export type SongStatus = 'backlog' | 'active' | 'review' | 'mastered';

export interface ExternalLinks {
  songsterr?: string;
  moises?: string;
  soundslice?: string;
  grooveScribe?: string;
}

export interface Sm2State {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueDate: string; // YYYY-MM-DD
  lastReviewedAt?: string; // ISO timestamp
}

export type DrumSubdivision = '16th' | 'triplet';

export type TimeSignature = '4/4' | '3/4' | '6/8' | '5/4' | '7/8' | '12/8';

export type DrumVoice =
  | 'crash'
  | 'ride'
  | 'hihat'
  | 'highTom'
  | 'midTom'
  | 'floorTom'
  | 'snare'
  | 'kick';

export type DrumHit = 'hit' | 'accent' | 'ghost' | 'open';

export type StickingMark = 'R' | 'L' | 'K';

export interface DrumPattern {
  bars: 1 | 2;
  subdivision: DrumSubdivision;
  timeSignature?: TimeSignature;
  rows: Partial<Record<DrumVoice, (DrumHit | null)[]>>;
  sticking?: (StickingMark | null)[];
}

export interface ScreenshotAttachment {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  createdAt: string;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  status: SongStatus;
  youtubeUrl?: string;
  externalLinks: ExternalLinks;
  l3PlayAlong: boolean;
  l4Drumless: boolean;
  l5ColdRecall: boolean;
  sm2?: Sm2State;
  updatedAt: string;
}

export interface Section {
  id: string;
  songId: string;
  name: string;
  order: number;
  startSec?: number;
  endSec?: number;
  targetBpm: number;
  workingBpm: number;
  bestCleanBpm: number;
  streak: number;
  stepBpm: 3 | 5;
  isHotspot: boolean;
  tags: string[];
  note?: string;
  link?: string;
  pattern?: DrumPattern;
  repeatCount?: number;
  screenshots: ScreenshotAttachment[];
  sm2?: Sm2State;
  updatedAt: string;
}

export type FeederSurface = 'pad' | 'kit';

export interface Feeder {
  id: string;
  name: string;
  surface: FeederSurface;
  tags: string[];
  defaultBpm: number;
  notes: string;
  pattern?: DrumPattern;
  updatedAt: string;
}

export type PracticeMode = 'weekday' | 'pad-only' | 'weekend';

export type PracticeBlockId = 'warmup' | 'review' | 'hotspot' | 'playalong';

export interface PracticeLog {
  id: string;
  date: string; // YYYY-MM-DD
  mode: PracticeMode;
  kitMinutes: number;
  padMinutes: number;
  songId?: string;
  completedBlocks: PracticeBlockId[];
  note?: string;
  updatedAt: string;
}

export interface BackupTombstones {
  songs?: Record<string, string>;
  sections?: Record<string, string>;
  feeders?: Record<string, string>;
  practiceLogs?: Record<string, string>;
}

export interface BackupPayload {
  schemaVersion: number;
  exportedAt: string;
  songs: Song[];
  sections: Section[];
  feeders: Feeder[];
  practiceLogs: PracticeLog[];
  tombstones?: BackupTombstones;
}

export type AppTab = 'today' | 'songs' | 'feeders' | 'metronome';
