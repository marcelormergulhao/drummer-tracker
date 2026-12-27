import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createBackupPayload } from '../domain/backup';
import {
  SYNC_GIST_FILENAME,
  clearGistSyncConfig,
  decodePairingCode,
  loadGistSyncConfig,
} from '../domain/gistSync';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';

const openRepos: DrummerRepository[] = [];
const origCreateObjectURL = URL.createObjectURL;
const origRevokeObjectURL = URL.revokeObjectURL;

function makeRepo(tag: string) {
  const repo = createSeededTestRepository(`test-settings-backup-${tag}-${Date.now()}-${Math.random()}`);
  openRepos.push(repo);
  return repo;
}

afterEach(async () => {
  URL.createObjectURL = origCreateObjectURL;
  URL.revokeObjectURL = origRevokeObjectURL;
  clearGistSyncConfig();
  vi.restoreAllMocks();
  while (openRepos.length > 0) {
    await openRepos.pop()?.close();
  }
});

describe('Settings Modal: JSON Backup, Smart Merge, Full Replace & Starter Restore', () => {
  // @rule F6-R1, F6-R2
  it('exports a JSON backup file, rejects malformed imports without mutating data, and completes Smart Merge & Full Replace', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('export-import');
    await repo.init();

    const createObjectURLSpy = vi.fn(() => 'blob:mock-backup');
    const revokeObjectURLSpy = vi.fn();
    URL.createObjectURL = createObjectURLSpy;
    URL.revokeObjectURL = revokeObjectURLSpy;
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: 'Holiday' });

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    const modal = within(dialog);

    // 1. Export JSON triggers download and shows status feedback
    await user.click(modal.getByRole('button', { name: /Export JSON/i }));
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-backup');
    expect(await modal.findByRole('status')).toHaveTextContent(/Exported 2 songs/i);

    // 2. Invalid JSON upload surfaces alert and leaves IndexedDB untouched
    const fileInput = modal.getByLabelText('Choose JSON backup file') as HTMLInputElement;
    const badFile = new File(['{corrupt json'], 'broken.json', { type: 'application/json' });
    await user.upload(fileInput, badFile);
    expect(await modal.findByRole('alert')).toHaveTextContent(/not valid JSON/i);
    expect((await repo.getAllSongs()).length).toBe(2);

    // 3. Valid backup with a newer song & a brand-new song via Smart Merge (default)
    const snap = await repo.getSnapshot();
    const incomingPayload = createBackupPayload({
      songs: [
        {
          ...snap.songs[0],
          title: 'Holiday (Tablet Sync)',
          updatedAt: '2029-01-01T00:00:00.000Z',
        },
        {
          id: 'song-imported',
          title: 'Everlong',
          artist: 'Foo Fighters',
          bpm: 158,
          status: 'backlog',
          externalLinks: {},
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: '2029-01-01T00:00:00.000Z',
        },
      ],
      sections: snap.sections,
      feeders: snap.feeders,
      practiceLogs: [],
    });

    const mergeFile = new File([JSON.stringify(incomingPayload)], 'tablet-sync.json', {
      type: 'application/json',
    });
    await user.upload(fileInput, mergeFile);
    expect(await modal.findByTestId('import-confirm-box')).toBeVisible();
    await user.click(modal.getByRole('button', { name: 'Confirm Import' }));

    expect(await modal.findByRole('status')).toHaveTextContent(/Smart Merge complete/i);
    await waitFor(async () => {
      const songs = await repo.getAllSongs();
      expect(songs).toHaveLength(3);
      expect(songs.find((s) => s.id === 'song-holiday')?.title).toBe('Holiday (Tablet Sync)');
      expect(songs.some((s) => s.id === 'song-imported')).toBe(true);
    });

    // 4. Full Replace replaces local DB cleanly
    const replacePayload = createBackupPayload({
      songs: [
        {
          id: 'song-only-one',
          title: 'Only Replaced Song',
          artist: 'Test Artist',
          bpm: 110,
          status: 'active',
          externalLinks: {},
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: '2029-02-01T00:00:00.000Z',
        },
      ],
      sections: [],
      feeders: [],
      practiceLogs: [],
    });
    const replaceFile = new File([JSON.stringify(replacePayload)], 'replace.json', {
      type: 'application/json',
    });
    await user.upload(fileInput, replaceFile);
    await user.click(await modal.findByRole('radio', { name: /Full Replace/i }));
    await user.click(modal.getByRole('button', { name: 'Confirm Import' }));

    expect(await modal.findByRole('status')).toHaveTextContent(/Full Replace complete/i);
    await waitFor(async () => {
      const songs = await repo.getAllSongs();
      expect(songs.map((s) => s.id)).toEqual(['song-only-one']);
    });

    // 5. Reload Built-in Feeders restores 32 built-in feeders without deleting custom active song or adding mock songs
    await user.click(modal.getByRole('button', { name: /Reload Built-in Feeders/i }));
    expect(await modal.findByRole('status')).toHaveTextContent(/Restored 32 built-in feeders/i);

    const afterRestore = await repo.getAllSongs();
    expect(afterRestore.map((s) => s.id)).toEqual(['song-only-one']);
    expect(afterRestore.some((s) => s.id === 'song-only-one' && s.status === 'active')).toBe(true);
    expect((await repo.getAllFeeders())).toHaveLength(32);
  });

  // @rule F6-R3, F6-R4
  it('supports Cloud Sync setup (Create Private Sync Gist, Copy/Paste Pairing Code), top-bar 1-tap Sync, Disconnect Sync, and 401 error handling', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('cloud-sync');
    await repo.init();

    let remoteGistContent = '';
    let failNextWith401 = false;

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (failNextWith401) {
        return new Response(JSON.stringify({ message: 'Bad credentials' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { files: Record<string, { content: string }> };
        remoteGistContent = body.files[SYNC_GIST_FILENAME].content;
        return new Response(JSON.stringify({ id: 'gist_ui_123' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'gist_ui_123',
            files: {
              [SYNC_GIST_FILENAME]: {
                truncated: false,
                content: remoteGistContent,
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { files: Record<string, { content: string }> };
        remoteGistContent = body.files[SYNC_GIST_FILENAME].content;
        return new Response(JSON.stringify({ id: 'gist_ui_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: 'Holiday' });

    // Top-bar Sync button is hidden until configured, and zero auto-sync calls happen on mount
    expect(screen.queryByRole('button', { name: /^Sync$/i })).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Open Settings -> Cloud Sync -> Create Private Sync Gist
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    const modal = within(dialog);

    await user.type(modal.getByLabelText(/GitHub Token/i), 'github_pat_test_secret');
    await user.click(modal.getByRole('button', { name: /Create Private Sync Gist/i }));

    expect(await modal.findByRole('status')).toHaveTextContent(/Private Sync Gist created/i);
    expect(modal.getByText('gist_ui_123')).toBeInTheDocument();
    expect(remoteGistContent).not.toContain('github_pat_test_secret');

    // Copy Pairing Code reveals valid base64 pairing code with security notice
    await user.click(modal.getByRole('button', { name: /Copy Pairing Code/i }));
    const preview = await modal.findByTestId('pairing-code-preview');
    const codeInput = within(preview).getByRole('textbox') as HTMLInputElement;
    const pairingCode = codeInput.value;
    expect(decodePairingCode(pairingCode)).toEqual({
      ok: true,
      token: 'github_pat_test_secret',
      gistId: 'gist_ui_123',
    });

    // Close Settings -> Top-bar 1-tap Sync button is now visible
    await user.click(modal.getByRole('button', { name: 'Close settings' }));
    const topBarSyncBtn = screen.getByRole('button', { name: /^Sync$/i });
    expect(topBarSyncBtn).toBeVisible();

    // Simulate another device adding a song and deleting Locked Out of Heaven via tombstone in remote Gist
    const remoteParsed = JSON.parse(remoteGistContent);
    remoteParsed.songs.push({
      id: 'song-from-tablet',
      title: 'Back in Black',
      artist: 'AC/DC',
      bpm: 94,
      status: 'backlog',
      externalLinks: {},
      l3PlayAlong: false,
      l4Drumless: false,
      l5ColdRecall: false,
      updatedAt: '2029-05-01T00:00:00.000Z',
    });
    remoteParsed.tombstones = {
      songs: { 'song-locked-out-of-heaven': '2029-05-01T00:00:00.000Z' },
    };
    remoteGistContent = JSON.stringify(remoteParsed);

    await user.click(topBarSyncBtn);
    expect(await screen.findByTestId('sync-feedback-banner')).toHaveTextContent(/Synced/i);

    await waitFor(async () => {
      const songs = await repo.getAllSongs();
      expect(songs.some((s) => s.id === 'song-from-tablet')).toBe(true);
      expect(songs.some((s) => s.id === 'song-locked-out-of-heaven')).toBe(false);
    });

    // Disconnect Sync clears stored credentials and hides top-bar Sync button
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const dialog2 = await screen.findByRole('dialog', { name: 'Settings' });
    const modal2 = within(dialog2);
    await user.click(modal2.getByRole('button', { name: /Disconnect Sync/i }));
    expect(await modal2.findByRole('status')).toHaveTextContent(/disconnected/i);
    expect(loadGistSyncConfig()).toBeNull();

    // Paste Pairing Code reconnects cleanly
    await user.type(modal2.getByLabelText(/Paste Pairing Code/i), pairingCode);
    await user.click(modal2.getByRole('button', { name: /Apply Pairing Code/i }));
    expect(await modal2.findByRole('status')).toHaveTextContent(/Pairing code applied/i);

    // 401 error surfaces alert without losing local data
    failNextWith401 = true;
    await user.click(modal2.getByRole('button', { name: /Sync Now/i }));
    expect(await modal2.findByRole('alert')).toHaveTextContent(/401 Unauthorized/i);
    expect((await repo.getAllSongs()).some((s) => s.id === 'song-from-tablet')).toBe(true);
  });
});
