/** Manual 1-tap GitHub Gist sync engine, device-local credential storage, and pairing code encoder/decoder. */
import type { BackupPayload, BackupTombstones } from './types';
import {
  createBackupPayload,
  parseAndValidateBackup,
  pruneTombstones,
  type BackupMergeSummary,
} from './backup';
import type { DrummerRepository, StoreSnapshot } from '../storage/db';

export const SYNC_GIST_FILENAME = 'drummer-tracker-sync.json';
export const SYNC_GIST_API_BASE = 'https://api.github.com/gists';
export const SYNC_CONFIG_STORAGE_KEY = 'drummer-tracker:gist-sync:v1';
export const SYNC_PAYLOAD_WARN_BYTES = 8 * 1024 * 1024;
export const SYNC_PAYLOAD_MAX_BYTES = 10 * 1024 * 1024;

const GIST_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface GistSyncConfig {
  token: string;
  gistId: string;
  lastSyncedAt?: string;
  lastSyncSummary?: string;
}

export type PairingCodeDecodeResult =
  | { ok: true; token: string; gistId: string }
  | { ok: false; error: string };

export type CreateGistResult =
  | { ok: true; gistId: string; warning?: string; payloadBytes: number }
  | { ok: false; error: string };

export type GistSyncResult =
  | {
      ok: true;
      syncedAt: string;
      pushed: boolean;
      summary: BackupMergeSummary;
      message: string;
      warning?: string;
      payloadBytes: number;
    }
  | {
      ok: false;
      error: string;
      localUpdated?: boolean;
    };

function getDefaultStorage(): Storage | null {
  try {
    const candidate =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeGistId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Allow pasting a full gist.github.com URL by extracting the final path segment.
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      if (url.hostname === 'gist.github.com' || url.hostname === 'api.github.com') {
        const parts = url.pathname.split('/').filter(Boolean);
        const candidate = parts[parts.length - 1] ?? '';
        return GIST_ID_RE.test(candidate) ? candidate : null;
      }
      return null;
    }
  } catch {
    return null;
  }
  return GIST_ID_RE.test(trimmed) ? trimmed : null;
}

export function isGistSyncConfigured(config: GistSyncConfig | null): config is GistSyncConfig {
  return Boolean(config && config.token.trim().length > 0 && normalizeGistId(config.gistId));
}

export function loadGistSyncConfig(storage: Storage | null = getDefaultStorage()): GistSyncConfig | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SYNC_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const token = typeof record.token === 'string' ? record.token.trim() : '';
    const gistId = typeof record.gistId === 'string' ? normalizeGistId(record.gistId) : null;
    if (!token || !gistId) return null;
    return {
      token,
      gistId,
      ...(typeof record.lastSyncedAt === 'string' && record.lastSyncedAt.trim()
        ? { lastSyncedAt: record.lastSyncedAt }
        : {}),
      ...(typeof record.lastSyncSummary === 'string' && record.lastSyncSummary.trim()
        ? { lastSyncSummary: record.lastSyncSummary }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveGistSyncConfig(
  config: GistSyncConfig,
  storage: Storage | null = getDefaultStorage(),
): GistSyncConfig {
  const token = config.token.trim();
  const gistId = normalizeGistId(config.gistId);
  if (!token) throw new Error('GitHub token is required.');
  if (!gistId) throw new Error('Gist ID must be a valid GitHub Gist ID or URL.');

  const clean: GistSyncConfig = {
    token,
    gistId,
    ...(config.lastSyncedAt ? { lastSyncedAt: config.lastSyncedAt } : {}),
    ...(config.lastSyncSummary ? { lastSyncSummary: config.lastSyncSummary } : {}),
  };

  if (storage) {
    try {
      storage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore quota/private-mode storage failures; in-memory state still works for the session.
    }
  }
  return clean;
}

export function clearGistSyncConfig(storage: Storage | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SYNC_CONFIG_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodePairingCode(credentials: { token: string; gistId: string }): string {
  const token = credentials.token.trim();
  const gistId = normalizeGistId(credentials.gistId);
  if (!token || !gistId) {
    throw new Error('Both GitHub token and Gist ID are required to generate a pairing code.');
  }
  const json = JSON.stringify({ token, gistId });
  return bytesToBase64(new TextEncoder().encode(json));
}

export function decodePairingCode(raw: string): PairingCodeDecodeResult {
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned) {
    return { ok: false, error: 'Paste a pairing code from your other device first.' };
  }

  let parsed: unknown;
  try {
    const json = new TextDecoder().decode(base64ToBytes(cleaned));
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Invalid pairing code. Copy the full pairing code and try again.' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Pairing code format is invalid.' };
  }

  const record = parsed as Record<string, unknown>;
  const token = typeof record.token === 'string' ? record.token.trim() : '';
  const gistId = typeof record.gistId === 'string' ? normalizeGistId(record.gistId) : null;
  if (!token || !gistId) {
    return { ok: false, error: 'Pairing code is missing a valid GitHub token or Gist ID.' };
  }

  return { ok: true, token, gistId };
}

export function measureUtf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function canonicalizeTombstones(tombstones: BackupTombstones | undefined): BackupTombstones | undefined {
  if (!tombstones) return undefined;
  const out: BackupTombstones = {};
  for (const key of ['songs', 'sections', 'feeders', 'practiceLogs'] as const) {
    const bucket = tombstones[key];
    if (!bucket) continue;
    const sortedKeys = Object.keys(bucket).sort();
    if (sortedKeys.length === 0) continue;
    const sortedBucket: Record<string, string> = {};
    for (const id of sortedKeys) {
      sortedBucket[id] = bucket[id];
    }
    out[key] = sortedBucket;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function canonicalizePayloadForComparison(payload: BackupPayload, now: string): string {
  const tombstones = canonicalizeTombstones(pruneTombstones(payload.tombstones, now));
  const canonical = {
    schemaVersion: payload.schemaVersion,
    songs: [...payload.songs].sort((a, b) => a.id.localeCompare(b.id)),
    sections: [...payload.sections].sort((a, b) => a.id.localeCompare(b.id)),
    feeders: [...payload.feeders].sort((a, b) => a.id.localeCompare(b.id)),
    practiceLogs: [...payload.practiceLogs].sort((a, b) => a.id.localeCompare(b.id)),
    ...(tombstones ? { tombstones } : {}),
  };
  return JSON.stringify(canonical);
}

export function areSyncPayloadsEqual(
  a: BackupPayload,
  b: BackupPayload,
  now = new Date().toISOString(),
): boolean {
  return canonicalizePayloadForComparison(a, now) === canonicalizePayloadForComparison(b, now);
}

function githubHeaders(token: string, withJsonBody = false): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(withJsonBody ? { 'Content-Type': 'application/json' } : {}),
  };
}

function mapGitHubHttpError(status: number, headers: Headers): string {
  if (status === 401) {
    return 'GitHub rejected your token (401 Unauthorized). Check or regenerate your fine-grained Gists token in Settings.';
  }
  if (status === 404) {
    return 'Sync Gist not found (404). Verify the Gist ID or create a new private Sync Gist in Settings.';
  }
  if (
    status === 429 ||
    (status === 403 && (headers.get('x-ratelimit-remaining') === '0' || Boolean(headers.get('retry-after'))))
  ) {
    return `GitHub API rate limit reached (${status}). Wait a few minutes and try syncing again.`;
  }
  if (status === 403) {
    return 'GitHub denied access (403). Confirm your token has Gists (Read & Write) permission.';
  }
  return `GitHub sync request failed (HTTP ${status}). Your local data is safe.`;
}

function checkOnline(isOnline?: boolean): boolean {
  if (typeof isOnline === 'boolean') return isOnline;
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    return new URL(raw).protocol === 'https:';
  } catch {
    return false;
  }
}

export async function createPrivateSyncGist(
  token: string,
  snapshot: StoreSnapshot,
  fetchImpl: typeof fetch = fetch,
  isOnline?: boolean,
): Promise<CreateGistResult> {
  if (!checkOnline(isOnline)) {
    return { ok: false, error: 'You are offline. Connect to the internet to create a private Sync Gist.' };
  }

  const trimmedToken = token.trim();
  if (!trimmedToken) {
    return { ok: false, error: 'Enter your GitHub fine-grained token first.' };
  }

  const payload = createBackupPayload(snapshot);
  const json = JSON.stringify(payload);
  const payloadBytes = measureUtf8Bytes(json);

  if (payloadBytes > SYNC_PAYLOAD_MAX_BYTES) {
    return {
      ok: false,
      error: `Sync payload is ${formatMegabytes(payloadBytes)}, exceeding the 10 MB limit. Remove or trim large chart screenshots before creating a Sync Gist.`,
    };
  }

  const warning =
    payloadBytes > SYNC_PAYLOAD_WARN_BYTES
      ? `Sync payload is ${formatMegabytes(payloadBytes)} (approaching the 10 MB limit). Consider trimming large chart screenshots.`
      : undefined;

  let response: Response;
  try {
    response = await fetchImpl(SYNC_GIST_API_BASE, {
      method: 'POST',
      headers: githubHeaders(trimmedToken, true),
      body: JSON.stringify({
        description: 'Drummer Tracker Cloud Sync',
        public: false,
        files: {
          [SYNC_GIST_FILENAME]: { content: json },
        },
      }),
    });
  } catch {
    return {
      ok: false,
      error: 'Network error reaching GitHub while creating Sync Gist. Check your connection and try again.',
    };
  }

  if (!response.ok) {
    return { ok: false, error: mapGitHubHttpError(response.status, response.headers) };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, error: 'GitHub returned an unreadable response while creating Sync Gist.' };
  }

  const gistId =
    typeof body === 'object' && body !== null && typeof (body as { id?: unknown }).id === 'string'
      ? normalizeGistId((body as { id: string }).id)
      : null;

  if (!gistId) {
    return { ok: false, error: 'GitHub did not return a valid Gist ID.' };
  }

  return { ok: true, gistId, payloadBytes, ...(warning ? { warning } : {}) };
}

function formatSyncSummaryMessage(summary: BackupMergeSummary, pushed: boolean): string {
  const added = summary.songsAdded + summary.sectionsAdded + summary.feedersAdded + summary.logsAdded;
  const updated = summary.songsUpdated + summary.sectionsUpdated + summary.feedersUpdated + summary.logsUpdated;
  const deleted = summary.songsDeleted + summary.sectionsDeleted + summary.feedersDeleted + summary.logsDeleted;

  const parts: string[] = [];
  if (added > 0) parts.push(`+${added} new`);
  if (updated > 0) parts.push(`${updated} updated`);
  if (deleted > 0) parts.push(`${deleted} removed`);

  if (!pushed && parts.length === 0) {
    return 'Synced — already up to date.';
  }
  if (!pushed) {
    return `Synced (${parts.join(', ')} from remote).`;
  }
  if (parts.length === 0) {
    return 'Synced — pushed local changes to GitHub Gist.';
  }
  return `Synced (${parts.join(', ')}; pushed merged state).`;
}

export async function runGistSync(options: {
  config: GistSyncConfig;
  repository: DrummerRepository;
  fetchImpl?: typeof fetch;
  isOnline?: boolean;
  now?: string;
}): Promise<GistSyncResult> {
  const { config, repository, fetchImpl = fetch, isOnline, now = new Date().toISOString() } = options;

  if (!checkOnline(isOnline)) {
    return { ok: false, error: 'You are offline. Connect to the internet to sync with GitHub Gist.' };
  }

  const token = config.token.trim();
  const gistId = normalizeGistId(config.gistId);
  if (!token || !gistId) {
    return { ok: false, error: 'Configure a valid GitHub token and Gist ID in Settings → Cloud Sync first.' };
  }

  const gistUrl = `${SYNC_GIST_API_BASE}/${encodeURIComponent(gistId)}`;

  // 1. Pull remote Gist metadata & content
  let pullRes: Response;
  try {
    pullRes = await fetchImpl(gistUrl, {
      method: 'GET',
      headers: githubHeaders(token),
    });
  } catch {
    return {
      ok: false,
      error: 'Network error reaching GitHub. Check your internet connection — your local data is safe.',
    };
  }

  if (!pullRes.ok) {
    return { ok: false, error: mapGitHubHttpError(pullRes.status, pullRes.headers) };
  }

  let gistBody: unknown;
  try {
    gistBody = await pullRes.json();
  } catch {
    return { ok: false, error: 'GitHub returned unreadable Gist JSON. Local data was not modified.' };
  }

  const files =
    typeof gistBody === 'object' && gistBody !== null && typeof (gistBody as { files?: unknown }).files === 'object'
      ? ((gistBody as { files: Record<string, unknown> }).files ?? null)
      : null;

  const fileEntry = files?.[SYNC_GIST_FILENAME] as
    | { content?: unknown; truncated?: unknown; raw_url?: unknown }
    | undefined;

  if (!fileEntry || typeof fileEntry !== 'object') {
    return {
      ok: false,
      error: `Gist does not contain ${SYNC_GIST_FILENAME}. Verify the Gist ID or create a new private Sync Gist in Settings.`,
    };
  }

  // 2. Handle GitHub >1 MB truncation via raw_url
  let rawText: string;
  if (fileEntry.truncated === true) {
    if (!isSafeHttpsUrl(fileEntry.raw_url)) {
      return {
        ok: false,
        error: 'Remote Gist file was truncated and did not provide a valid HTTPS raw_url. Local data was not modified.',
      };
    }
    try {
      const rawRes = await fetchImpl(fileEntry.raw_url, { method: 'GET' });
      if (!rawRes.ok) {
        return {
          ok: false,
          error: `Failed to download full truncated Gist payload (HTTP ${rawRes.status}). Local data was not modified.`,
        };
      }
      rawText = await rawRes.text();
    } catch {
      return {
        ok: false,
        error: 'Network error downloading full truncated Gist payload. Local data was not modified.',
      };
    }
  } else if (typeof fileEntry.content === 'string') {
    rawText = fileEntry.content;
  } else {
    return { ok: false, error: 'Remote Gist file has no readable content. Local data was not modified.' };
  }

  // 3. Validate remote JSON at the trust boundary before mutating local IndexedDB
  const validated = parseAndValidateBackup(rawText);
  if (!validated.ok) {
    return {
      ok: false,
      error: `Remote Gist backup is invalid and was not applied: ${validated.error}`,
    };
  }

  // 4 & 5. Merge + persist atomically to local IndexedDB
  let summary: BackupMergeSummary;
  let postMergeSnapshot: StoreSnapshot;
  try {
    summary = await repository.importBackup(validated.payload, 'merge');
    postMergeSnapshot = await repository.getSnapshot();
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Failed to save merged sync data locally: ${err.message}`
          : 'Failed to save merged sync data locally.',
    };
  }

  // 6. Serialize merged payload, enforce 8 MB warn / 10 MB block, and skip PATCH if unchanged
  const mergedPayload = createBackupPayload(postMergeSnapshot, now);
  const mergedJson = JSON.stringify(mergedPayload);
  const payloadBytes = measureUtf8Bytes(mergedJson);
  const warning =
    payloadBytes > SYNC_PAYLOAD_WARN_BYTES && payloadBytes <= SYNC_PAYLOAD_MAX_BYTES
      ? `Sync payload is ${formatMegabytes(payloadBytes)} (approaching the 10 MB limit). Consider trimming large chart screenshots.`
      : undefined;

  if (areSyncPayloadsEqual(validated.payload, mergedPayload, now)) {
    return {
      ok: true,
      syncedAt: now,
      pushed: false,
      summary,
      message: formatSyncSummaryMessage(summary, false),
      payloadBytes,
      ...(warning ? { warning } : {}),
    };
  }

  if (payloadBytes > SYNC_PAYLOAD_MAX_BYTES) {
    return {
      ok: false,
      localUpdated: true,
      error: `Merged sync payload is ${formatMegabytes(payloadBytes)}, exceeding the 10 MB limit. Local data was merged, but upload was blocked — remove large chart screenshots and sync again.`,
    };
  }

  // 7. Push merged payload to GitHub Gist
  let pushRes: Response;
  try {
    pushRes = await fetchImpl(gistUrl, {
      method: 'PATCH',
      headers: githubHeaders(token, true),
      body: JSON.stringify({
        files: {
          [SYNC_GIST_FILENAME]: { content: mergedJson },
        },
      }),
    });
  } catch {
    return {
      ok: false,
      localUpdated: true,
      error: 'Local merge succeeded, but a network error interrupted uploading to GitHub. Try syncing again.',
    };
  }

  if (!pushRes.ok) {
    return {
      ok: false,
      localUpdated: true,
      error: mapGitHubHttpError(pushRes.status, pushRes.headers),
    };
  }

  return {
    ok: true,
    syncedAt: now,
    pushed: true,
    summary,
    message: formatSyncSummaryMessage(summary, true),
    payloadBytes,
    ...(warning ? { warning } : {}),
  };
}
