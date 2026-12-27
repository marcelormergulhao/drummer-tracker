import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBackupPayload } from './backup';
import {
  SYNC_CONFIG_STORAGE_KEY,
  SYNC_GIST_API_BASE,
  SYNC_GIST_FILENAME,
  SYNC_PAYLOAD_MAX_BYTES,
  SYNC_PAYLOAD_WARN_BYTES,
  areSyncPayloadsEqual,
  clearGistSyncConfig,
  createPrivateSyncGist,
  decodePairingCode,
  encodePairingCode,
  isGistSyncConfigured,
  loadGistSyncConfig,
  normalizeGistId,
  runGistSync,
  saveGistSyncConfig,
} from './gistSync';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';

function makeJsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('GitHub Gist Cloud Sync Engine', () => {
  const openRepos: DrummerRepository[] = [];

  function makeRepo(tag: string): DrummerRepository {
    const repo = createSeededTestRepository(`gist-sync-${tag}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
    vi.restoreAllMocks();
  });

  // @rule F6-R3 (guard)
  it('encodes/decodes pairing codes, normalizes gist IDs/URLs, and stores/clears credentials locally', () => {
    const storage = createMemoryStorage();

    expect(normalizeGistId('abc123DEF_9')).toBe('abc123DEF_9');
    expect(normalizeGistId('https://gist.github.com/drummer/abc123def456')).toBe('abc123def456');
    expect(normalizeGistId('https://evil.example.com/abc123')).toBeNull();
    expect(normalizeGistId('../escape')).toBeNull();

    const code = encodePairingCode({ token: 'github_pat_abc123', gistId: 'gist98765' });
    const decoded = decodePairingCode(`  ${code}\n `);
    expect(decoded).toEqual({ ok: true, token: 'github_pat_abc123', gistId: 'gist98765' });

    expect(decodePairingCode('').ok).toBe(false);
    expect(decodePairingCode('!!!not-base64!!!').ok).toBe(false);
    expect(decodePairingCode(btoa(JSON.stringify({ token: 'only-token' }))).ok).toBe(false);
    expect(decodePairingCode(btoa(JSON.stringify({ token: 't', gistId: '../bad' }))).ok).toBe(false);

    const saved = saveGistSyncConfig(
      { token: ' github_pat_abc123 ', gistId: 'https://gist.github.com/me/gist98765' },
      storage,
    );
    expect(saved).toEqual({ token: 'github_pat_abc123', gistId: 'gist98765' });
    expect(isGistSyncConfigured(saved)).toBe(true);
    expect(loadGistSyncConfig(storage)).toEqual(saved);
    expect(storage.getItem(SYNC_CONFIG_STORAGE_KEY)).toContain('gist98765');

    clearGistSyncConfig(storage);
    expect(loadGistSyncConfig(storage)).toBeNull();
    expect(isGistSyncConfigured(null)).toBe(false);
  });

  // @rule F6-R3 (guard)
  it('createPrivateSyncGist uploads a private gist without credentials and blocks when offline', async () => {
    const repo = makeRepo('create-gist');
    await repo.init();
    const snap = await repo.getSnapshot();

    const offlineRes = await createPrivateSyncGist('github_pat_secret', snap, vi.fn(), false);
    expect(offlineRes.ok).toBe(false);

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body)) as {
        public: boolean;
        files: Record<string, { content: string }>;
      };
      expect(parsedBody.public).toBe(false);
      expect(parsedBody.files[SYNC_GIST_FILENAME]?.content).toBeTruthy();
      // Credential exclusion check
      expect(parsedBody.files[SYNC_GIST_FILENAME].content).not.toContain('github_pat_secret');
      return makeJsonResponse({ id: 'new_private_gist_01' }, 201);
    });

    const created = await createPrivateSyncGist(
      'github_pat_secret',
      snap,
      fetchMock as unknown as typeof fetch,
      true,
    );
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.gistId).toBe('new_private_gist_01');
    }
    expect(fetchMock).toHaveBeenCalledWith(
      SYNC_GIST_API_BASE,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  // @rule F6-R3 (guard), F6-R4 (guard)
  it('runs Pull -> Validate -> Merge -> Save Local -> Push, propagates tombstones, and excludes credentials from Gist payload', async () => {
    const repo = makeRepo('full-sync');
    await repo.init();

    // Local device adds a custom song & deletes Locked Out of Heaven (recording tombstone)
    await repo.putSong({
      id: 'song-desktop-new',
      title: 'Everlong',
      artist: 'Foo Fighters',
      bpm: 158,
      status: 'backlog',
      externalLinks: {},
      l3PlayAlong: false,
      l4Drumless: false,
      l5ColdRecall: false,
      updatedAt: '2026-12-24T12:00:00.000Z',
    });
    await repo.deleteSong('song-locked-out-of-heaven');

    const baseSnap = await repo.getSnapshot();
    const remotePayload = createBackupPayload(
      {
        songs: [
          {
            id: 'song-tablet-new',
            title: 'In Bloom',
            artist: 'Nirvana',
            bpm: 155,
            status: 'backlog',
            externalLinks: {},
            l3PlayAlong: false,
            l4Drumless: false,
            l5ColdRecall: false,
            updatedAt: '2026-12-24T13:00:00.000Z',
          },
          {
            id: 'song-locked-out-of-heaven',
            title: 'Locked Out of Heaven',
            artist: 'Bruno Mars',
            bpm: 144,
            status: 'backlog',
            externalLinks: {},
            l3PlayAlong: false,
            l4Drumless: false,
            l5ColdRecall: false,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        sections: [],
        feeders: baseSnap.feeders,
        practiceLogs: [],
      },
      '2026-12-24T13:00:00.000Z',
    );

    let pushedContent = '';
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'GET') {
        return makeJsonResponse({
          id: 'gist_sync_1',
          files: {
            [SYNC_GIST_FILENAME]: {
              truncated: false,
              content: JSON.stringify(remotePayload),
            },
          },
        });
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { files: Record<string, { content: string }> };
        pushedContent = body.files[SYNC_GIST_FILENAME].content;
        return makeJsonResponse({ id: 'gist_sync_1' }, 200);
      }
      return makeJsonResponse({}, 500);
    });

    const result = await runGistSync({
      config: { token: 'github_pat_top_secret', gistId: 'gist_sync_1' },
      repository: repo,
      fetchImpl: fetchMock as unknown as typeof fetch,
      isOnline: true,
      now: '2026-12-25T10:00:00.000Z',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pushed).toBe(true);
      expect(result.summary.songsAdded).toBe(1);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Local DB has both desktop & tablet songs, and Locked Out stays deleted by local tombstone
    const after = await repo.getSnapshot();
    expect(after.songs.some((s) => s.id === 'song-desktop-new')).toBe(true);
    expect(after.songs.some((s) => s.id === 'song-tablet-new')).toBe(true);
    expect(after.songs.some((s) => s.id === 'song-locked-out-of-heaven')).toBe(false);

    // Uploaded Gist payload excludes credentials and carries tombstone
    expect(pushedContent).not.toContain('github_pat_top_secret');
    expect(pushedContent).not.toContain('gist_sync_1');
    const pushedParsed = JSON.parse(pushedContent);
    expect(pushedParsed.tombstones.songs['song-locked-out-of-heaven']).toBeTruthy();
  });

  // @rule F6-R3 (guard)
  it('fetches full payload from raw_url when GitHub marks file truncated: true', async () => {
    const repo = makeRepo('truncated');
    await repo.init();
    const snap = await repo.getSnapshot();

    const fullRemote = createBackupPayload({
      songs: [
        ...snap.songs,
        {
          id: 'song-from-raw-url',
          title: 'Raw URL Groove',
          artist: 'Large Gist',
          bpm: 112,
          status: 'backlog',
          externalLinks: {},
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: '2026-12-25T09:00:00.000Z',
        },
      ],
      sections: snap.sections,
      feeders: snap.feeders,
      practiceLogs: [],
    });

    const rawUrl = 'https://gist.githubusercontent.com/drummer/gist_trunc/raw/rev1/drummer-tracker-sync.json';
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url) === `${SYNC_GIST_API_BASE}/gist_trunc` && init?.method === 'GET') {
        return makeJsonResponse({
          id: 'gist_trunc',
          files: {
            [SYNC_GIST_FILENAME]: {
              truncated: true,
              content: '{"partial":',
              raw_url: rawUrl,
            },
          },
        });
      }
      if (String(url) === rawUrl) {
        return new Response(JSON.stringify(fullRemote), { status: 200 });
      }
      return makeJsonResponse({ id: 'gist_trunc' }, 200);
    });

    const result = await runGistSync({
      config: { token: 'pat_trunc', gistId: 'gist_trunc' },
      repository: repo,
      fetchImpl: fetchMock as unknown as typeof fetch,
      isOnline: true,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      // Remote was a strict superset of local -> merged matches remote -> PATCH skipped!
      expect(result.pushed).toBe(false);
    }
    expect(fetchMock).toHaveBeenCalledWith(rawUrl, expect.objectContaining({ method: 'GET' }));
    expect(fetchMock).toHaveBeenCalledTimes(2); // GET gist + GET raw_url, no PATCH!
    expect((await repo.getAllSongs()).some((s) => s.id === 'song-from-raw-url')).toBe(true);
  });

  // @rule F6-R3 (guard)
  it('skips PATCH when remote already matches merged state (ignoring exportedAt differences)', async () => {
    const repo = makeRepo('skip-patch');
    await repo.init();
    const snap = await repo.getSnapshot();
    const remote = createBackupPayload(snap, '2026-12-01T00:00:00.000Z');
    const local = createBackupPayload(snap, '2026-12-25T15:00:00.000Z');

    expect(areSyncPayloadsEqual(remote, local, '2026-12-25T15:00:00.000Z')).toBe(true);

    const fetchMock = vi.fn(async () =>
      makeJsonResponse({
        id: 'gist_same',
        files: {
          [SYNC_GIST_FILENAME]: {
            truncated: false,
            content: JSON.stringify(remote),
          },
        },
      }),
    );

    const res = await runGistSync({
      config: { token: 'pat_same', gistId: 'gist_same' },
      repository: repo,
      fetchImpl: fetchMock as unknown as typeof fetch,
      isOnline: true,
      now: '2026-12-25T15:00:00.000Z',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.pushed).toBe(false);
      expect(res.message).toMatch(/up to date/i);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // @rule F6-R3 (guard)
  it('handles offline, 401, 404, 429 rate-limit, and corrupt remote JSON without mutating local IndexedDB', async () => {
    const repo = makeRepo('error-guards');
    await repo.init();
    const beforeSongs = await repo.getAllSongs();

    // Offline
    const offlineFetch = vi.fn();
    const offlineRes = await runGistSync({
      config: { token: 'pat', gistId: 'g1' },
      repository: repo,
      fetchImpl: offlineFetch as unknown as typeof fetch,
      isOnline: false,
    });
    expect(offlineRes.ok).toBe(false);
    expect(offlineFetch).not.toHaveBeenCalled();

    // 401 Unauthorized
    const unauthRes = await runGistSync({
      config: { token: 'bad', gistId: 'g1' },
      repository: repo,
      fetchImpl: vi.fn(async () => makeJsonResponse({ message: 'Bad credentials' }, 401)) as unknown as typeof fetch,
      isOnline: true,
    });
    expect(unauthRes.ok).toBe(false);
    if (!unauthRes.ok) expect(unauthRes.error).toMatch(/401/);

    // 404 Not Found
    const notFoundRes = await runGistSync({
      config: { token: 'pat', gistId: 'missing' },
      repository: repo,
      fetchImpl: vi.fn(async () => makeJsonResponse({ message: 'Not Found' }, 404)) as unknown as typeof fetch,
      isOnline: true,
    });
    expect(notFoundRes.ok).toBe(false);
    if (!notFoundRes.ok) expect(notFoundRes.error).toMatch(/404/);

    // 403 Rate Limit
    const rateLimitRes = await runGistSync({
      config: { token: 'pat', gistId: 'g1' },
      repository: repo,
      fetchImpl: vi.fn(async () =>
        makeJsonResponse({ message: 'API rate limit exceeded' }, 403, { 'x-ratelimit-remaining': '0' }),
      ) as unknown as typeof fetch,
      isOnline: true,
    });
    expect(rateLimitRes.ok).toBe(false);
    if (!rateLimitRes.ok) expect(rateLimitRes.error).toMatch(/rate limit/i);

    // Corrupt JSON in remote gist -> must NOT mutate IndexedDB
    const corruptRes = await runGistSync({
      config: { token: 'pat', gistId: 'g1' },
      repository: repo,
      fetchImpl: vi.fn(async () =>
        makeJsonResponse({
          id: 'g1',
          files: {
            [SYNC_GIST_FILENAME]: { truncated: false, content: '{not valid backup' },
          },
        }),
      ) as unknown as typeof fetch,
      isOnline: true,
    });
    expect(corruptRes.ok).toBe(false);
    if (!corruptRes.ok) expect(corruptRes.error).toMatch(/invalid/i);

    expect(await repo.getAllSongs()).toEqual(beforeSongs);
  });

  // @rule F6-R3 (guard)
  it('warns above 8 MB (still pushing) and blocks PATCH above 10 MB with an actionable message', async () => {
    const repo = makeRepo('size-limits');
    await repo.init();
    const snap = await repo.getSnapshot();
    const emptyRemote = createBackupPayload({ songs: [], sections: [], feeders: [], practiceLogs: [] });

    // > 8 MB (under 10 MB) -> pushes with warning
    const warnPadding = 'A'.repeat(SYNC_PAYLOAD_WARN_BYTES + 200_000);
    await repo.patchSection(snap.sections[0].id, {
      screenshots: [
        {
          id: 'shot-warn',
          name: 'big.png',
          mimeType: 'image/png',
          dataUrl: `data:image/png;base64,${warnPadding}`,
          createdAt: '2026-12-25T10:00:00.000Z',
        },
      ],
    });

    const warnFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'GET') {
        return makeJsonResponse({
          id: 'g_size',
          files: { [SYNC_GIST_FILENAME]: { truncated: false, content: JSON.stringify(emptyRemote) } },
        });
      }
      return makeJsonResponse({ id: 'g_size' }, 200);
    });

    const warnRes = await runGistSync({
      config: { token: 'pat', gistId: 'g_size' },
      repository: repo,
      fetchImpl: warnFetch as unknown as typeof fetch,
      isOnline: true,
    });
    expect(warnRes.ok).toBe(true);
    if (warnRes.ok) {
      expect(warnRes.pushed).toBe(true);
      expect(warnRes.warning).toMatch(/approaching the 10 MB limit/i);
    }
    expect(warnFetch).toHaveBeenCalledTimes(2);

    // > 10 MB -> blocks PATCH cleanly without losing local data
    const blockPadding = 'B'.repeat(SYNC_PAYLOAD_MAX_BYTES + 200_000);
    await repo.patchSection(snap.sections[0].id, {
      screenshots: [
        {
          id: 'shot-over',
          name: 'huge.png',
          mimeType: 'image/png',
          dataUrl: `data:image/png;base64,${blockPadding}`,
          createdAt: '2026-12-25T10:01:00.000Z',
        },
      ],
    });

    const blockFetch = vi.fn(async () =>
      makeJsonResponse({
        id: 'g_size',
        files: { [SYNC_GIST_FILENAME]: { truncated: false, content: JSON.stringify(emptyRemote) } },
      }),
    );

    const blockRes = await runGistSync({
      config: { token: 'pat', gistId: 'g_size' },
      repository: repo,
      fetchImpl: blockFetch as unknown as typeof fetch,
      isOnline: true,
    });
    expect(blockRes.ok).toBe(false);
    if (!blockRes.ok) {
      expect(blockRes.error).toMatch(/exceeding the 10 MB limit/i);
    }
    // Only GET ran; PATCH was blocked
    expect(blockFetch).toHaveBeenCalledTimes(1);
  });
});
