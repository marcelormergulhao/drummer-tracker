import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createBackupPayload } from '../domain/backup';
import { createRepository, type DrummerRepository } from '../storage/db';

const openRepos: DrummerRepository[] = [];
const origCreateObjectURL = URL.createObjectURL;
const origRevokeObjectURL = URL.revokeObjectURL;

function makeRepo(tag: string) {
  const repo = createRepository(`test-settings-backup-${tag}-${Date.now()}-${Math.random()}`);
  openRepos.push(repo);
  return repo;
}

afterEach(async () => {
  URL.createObjectURL = origCreateObjectURL;
  URL.revokeObjectURL = origRevokeObjectURL;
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

    // 5. Reload Starter Samples restores starter songs & feeders without deleting custom active song
    await user.click(modal.getByRole('button', { name: /Reload Starter Samples/i }));
    expect(await modal.findByRole('status')).toHaveTextContent(/Restored 2 starter songs/i);

    const afterRestore = await repo.getAllSongs();
    expect(afterRestore.some((s) => s.id === 'song-only-one' && s.status === 'active')).toBe(true);
    expect(afterRestore.some((s) => s.id === 'song-holiday' && s.status === 'backlog')).toBe(true);
    expect(afterRestore.some((s) => s.id === 'song-locked-out-of-heaven')).toBe(true);
  });
});
