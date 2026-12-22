import type { Feeder, Section, Song, SongStatus } from './types';

export const BUILT_IN_TECHNIQUE_TAGS = [
  'Ghost Notes',
  'Kick Doubles',
  '16th Stamina',
  'Crash Ride',
  'Linear Fill',
  'Half-Time Shift',
  'Rudiments',
  'Open Hi-Hat',
  'Triplets / Shuffle',
  'Tom Fills',
  'Syncopation',
  'Ride Control',
] as const;

export interface ParsedChapter {
  name: string;
  startSec: number;
  endSec?: number;
}

export interface GenrePreset {
  id: 'pop-punk' | 'j-rock' | 'funk-pop' | 'heavy-alt';
  label: string;
  sections: { name: string; isHotspot?: boolean; tags?: string[] }[];
}

export const GENRE_PRESETS: readonly GenrePreset[] = [
  {
    id: 'pop-punk',
    label: 'Pop-Punk / Indie Rock',
    sections: [
      { name: 'Intro', tags: ['Crash Ride'] },
      { name: 'Verse 1' },
      { name: 'Pre-Chorus', tags: ['Linear Fill'] },
      { name: 'Chorus 1', isHotspot: true, tags: ['Crash Ride', '16th Stamina'] },
      { name: 'Verse 2' },
      { name: 'Bridge / Half-Time', isHotspot: true, tags: ['Half-Time Shift'] },
      { name: 'Final Chorus & Outro', tags: ['Crash Ride'] },
    ],
  },
  {
    id: 'j-rock',
    label: 'J-Rock / Anime',
    sections: [
      { name: 'Intro Hook', isHotspot: true, tags: ['16th Stamina'] },
      { name: 'Verse A', tags: ['Ghost Notes'] },
      { name: 'Verse B / Pre-Chorus', tags: ['Linear Fill'] },
      { name: 'Chorus', isHotspot: true, tags: ['Crash Ride'] },
      { name: 'Instrumental / Solo', isHotspot: true, tags: ['Kick Doubles', 'Linear Fill'] },
      { name: 'Bridge Breakdown', tags: ['Half-Time Shift'] },
      { name: 'Final Chorus & Outro', tags: ['Crash Ride', '16th Stamina'] },
    ],
  },
  {
    id: 'funk-pop',
    label: 'Funk-Pop',
    sections: [
      { name: 'Intro Groove', tags: ['Ghost Notes'] },
      { name: 'Verse 1 Pocket', isHotspot: true, tags: ['Ghost Notes', 'Kick Doubles'] },
      { name: 'Pre-Chorus Lift', tags: ['Linear Fill'] },
      { name: 'Chorus Hook', tags: ['16th Stamina'] },
      { name: 'Verse 2', tags: ['Ghost Notes'] },
      { name: 'Bridge Breakdown', isHotspot: true, tags: ['Half-Time Shift'] },
      { name: 'Outro Vamp', tags: ['Kick Doubles'] },
    ],
  },
  {
    id: 'heavy-alt',
    label: 'Heavy / Alt Rock',
    sections: [
      { name: 'Intro Riff', tags: ['Crash Ride'] },
      { name: 'Verse 1', tags: ['Kick Doubles'] },
      { name: 'Chorus 1', tags: ['Crash Ride'] },
      { name: 'Verse 2', tags: ['Kick Doubles'] },
      { name: 'Heavy Bridge / Breakdown', isHotspot: true, tags: ['Half-Time Shift', 'Kick Doubles'] },
      { name: 'Guitar Solo', isHotspot: true, tags: ['16th Stamina', 'Linear Fill'] },
      { name: 'Final Chorus & Outro', tags: ['Crash Ride'] },
    ],
  },
];

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export function parseYouTubeVideoId(input?: string | null): string | null {
  const raw = input?.trim();
  if (!raw) return null;

  const candidate = /^https?:\/\//i.test(raw)
    ? raw
    : /^(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i.test(raw)
      ? `https://${raw}`
      : null;

  if (!candidate) return null;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const segments = url.pathname.split('/').filter(Boolean);
  let id: string | null = null;

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    id = segments[0] ?? null;
  } else if (url.pathname === '/watch') {
    id = url.searchParams.get('v');
  } else if (segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'live') {
    id = segments[1] ?? null;
  }

  return id && YOUTUBE_ID_RE.test(id) ? id : null;
}

export function sanitizeHttpUrl(input?: string | null): string | undefined {
  const trimmed = input?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function normalizeYouTubeUrl(input?: string | null): string | undefined {
  const trimmed = input?.trim();
  if (!trimmed) return undefined;
  if (parseYouTubeVideoId(trimmed)) {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return sanitizeHttpUrl(withScheme);
  }
  return sanitizeHttpUrl(trimmed);
}

function parseTimestampToken(token: string): number | null {
  const parts = token.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) return null;

  if (parts.length === 2) {
    const [minutes, seconds] = parts;
    if (seconds >= 60) return null;
    return minutes * 60 + seconds;
  }
  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts;
    if (minutes >= 60 || seconds >= 60) return null;
    return hours * 3600 + minutes * 60 + seconds;
  }
  return null;
}

const TIMESTAMP_PATTERN = '(?:\\d{1,2}:)?\\d{1,2}:\\d{2}';
const HAS_TIMESTAMP_RE = /\d:\d{2}/;
const LEADING_CHAPTER_RE = new RegExp(
  `^(${TIMESTAMP_PATTERN})(?:\\s*[-–—]\\s*(${TIMESTAMP_PATTERN}))?(?:\\s*[-–—:|•]+\\s*|\\s+)(.+)$`,
);
const TRAILING_CHAPTER_RE = new RegExp(
  `^(.+?)(?:\\s*[-–—:|•]+\\s*|\\s+)(${TIMESTAMP_PATTERN})(?:\\s*[-–—]\\s*(${TIMESTAMP_PATTERN}))?$`,
);

export function parseYouTubeChapters(text: string, fallbackDurationSec?: number): ParsedChapter[] {
  if (!text.trim()) return [];

  const rawChapters: { name: string; startSec: number; explicitEndSec?: number; idx: number }[] = [];
  const lines = text.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx].trim();
    if (!line || !HAS_TIMESTAMP_RE.test(line)) continue;

    let startToken: string | undefined;
    let endToken: string | undefined;
    let label: string | undefined;

    const leading = LEADING_CHAPTER_RE.exec(line);
    if (leading) {
      startToken = leading[1];
      endToken = leading[2];
      label = leading[3];
    } else {
      const trailing = TRAILING_CHAPTER_RE.exec(line);
      if (trailing) {
        label = trailing[1];
        startToken = trailing[2];
        endToken = trailing[3];
      }
    }

    if (!startToken || !label) continue;
    const startSec = parseTimestampToken(startToken);
    if (startSec === null) continue;

    let explicitEndSec: number | undefined;
    if (endToken) {
      const parsedEnd = parseTimestampToken(endToken);
      if (parsedEnd === null) continue;
      if (parsedEnd > startSec) explicitEndSec = parsedEnd;
    }

    const cleanName = label.replace(/^[-–—:|•\s]+|[-–—:|•\s]+$/g, '').trim();
    if (!cleanName) continue;

    rawChapters.push({ name: cleanName, startSec, explicitEndSec, idx });
  }

  rawChapters.sort((a, b) => a.startSec - b.startSec || a.idx - b.idx);

  return rawChapters.map((item, i) => {
    const next = rawChapters[i + 1];
    let endSec = item.explicitEndSec;
    if (endSec === undefined) {
      if (next && next.startSec > item.startSec) {
        endSec = next.startSec;
      } else if (fallbackDurationSec !== undefined && fallbackDurationSec > item.startSec) {
        endSec = Math.floor(fallbackDurationSec);
      }
    }
    return { name: item.name, startSec: item.startSec, endSec };
  });
}

export function formatSeconds(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) return '';
  const total = Math.floor(sec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export function makeSectionRecord(params: {
  id: string;
  songId: string;
  name: string;
  order: number;
  targetBpm: number;
  startSec?: number;
  endSec?: number;
  isHotspot?: boolean;
  tags?: string[];
  now?: string;
}): Section {
  const targetBpm = Math.max(30, Math.round(params.targetBpm));
  const workingBpm = Math.max(40, Math.round(targetBpm * 0.75));
  return {
    id: params.id,
    songId: params.songId,
    name: params.name,
    order: params.order,
    startSec: params.startSec,
    endSec: params.endSec,
    targetBpm,
    workingBpm,
    bestCleanBpm: 0,
    streak: 0,
    stepBpm: 5,
    isHotspot: params.isHotspot ?? false,
    tags: params.tags ? [...params.tags] : [],
    screenshots: [],
    updatedAt: params.now ?? new Date().toISOString(),
  };
}

export function createSectionsFromPreset(
  songId: string,
  targetBpm: number,
  presetId: GenrePreset['id'],
  startOrder = 1,
  now = new Date().toISOString(),
): Section[] {
  const preset = GENRE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return [];

  const nonce = Math.random().toString(36).slice(2, 8);
  return preset.sections.map((tpl, idx) =>
    makeSectionRecord({
      id: `sec-${songId}-${presetId}-${nonce}-${idx + 1}`,
      songId,
      name: tpl.name,
      order: startOrder + idx,
      targetBpm,
      isHotspot: tpl.isHotspot,
      tags: tpl.tags,
      now,
    }),
  );
}

function isSongPracticed(song: Song, songSections: Section[]): boolean {
  if (song.l3PlayAlong || song.l4Drumless || song.l5ColdRecall) return true;
  return songSections.some((sec) => sec.bestCleanBpm > 0);
}

export function resolveStatusTransition(
  songs: Song[],
  sectionsBySong: Record<string, Section[]>,
  targetSongId: string,
  nextStatus: SongStatus,
  now = new Date().toISOString(),
): Song[] {
  if (!songs.some((song) => song.id === targetSongId)) {
    return songs;
  }

  return songs.map((song) => {
    if (song.id === targetSongId) {
      if (song.status === nextStatus) return song;
      return { ...song, status: nextStatus, updatedAt: now };
    }

    if (nextStatus === 'active' && song.status === 'active') {
      const demoted: SongStatus = isSongPracticed(song, sectionsBySong[song.id] ?? [])
        ? 'review'
        : 'backlog';
      return { ...song, status: demoted, updatedAt: now };
    }

    return song;
  });
}

export function buildUltimateGuitarSearchUrl(title: string, artist: string): string {
  const query = [artist.trim(), title.trim()].filter(Boolean).join(' ');
  const base = 'https://www.ultimate-guitar.com/search.php?search_type=title&type=500';
  return query ? `${base}&value=${encodeURIComponent(query)}` : base;
}

export function collectTechniqueTags(sections: Section[], feeders: Feeder[]): string[] {
  const builtInSet = new Set<string>(BUILT_IN_TECHNIQUE_TAGS);
  const customSet = new Set<string>();

  for (const sec of sections) {
    for (const raw of sec.tags) {
      const tag = raw.trim();
      if (tag && !builtInSet.has(tag)) customSet.add(tag);
    }
  }
  for (const feeder of feeders) {
    for (const raw of feeder.tags) {
      const tag = raw.trim();
      if (tag && !builtInSet.has(tag)) customSet.add(tag);
    }
  }

  return [...BUILT_IN_TECHNIQUE_TAGS, ...Array.from(customSet).sort((a, b) => a.localeCompare(b))];
}
