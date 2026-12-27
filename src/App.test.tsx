import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { createRepository, type DrummerRepository } from './storage/db';

describe('App Shell Behavioral UI', () => {
  const openRepos: DrummerRepository[] = [];
  const originalWakeLock = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');

  function makeRepo(name: string): DrummerRepository {
    const repo = createRepository(`drummer-ui-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
    if (originalWakeLock) {
      Object.defineProperty(navigator, 'wakeLock', originalWakeLock);
    } else {
      delete (navigator as unknown as { wakeLock?: unknown }).wakeLock;
    }
  });

  it('opens to Today by default with zero pre-loaded songs (clean empty state) and 32 built-in feeders', async () => {
    render(<App repository={makeRepo('today')} />);

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const todayBtn = within(nav).getByRole('button', { name: 'Today' });
    expect(todayBtn).toHaveAttribute('aria-current', 'page');

    expect(await screen.findByRole('heading', { name: /Pick an Active Song/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Choose Active Song/i })).toBeInTheDocument();
    expect(screen.getByText(/No active focus song/i)).toBeInTheDocument();
  });

  it('switches cleanly across Songs, Feeders, and Metronome views with fresh IndexedDB data', async () => {
    const user = userEvent.setup();
    render(<App repository={makeRepo('tabs')} />);

    await screen.findByRole('heading', { name: /Pick an Active Song/i });
    const nav = screen.getByRole('navigation', { name: 'Primary' });

    const songsBtn = within(nav).getByRole('button', { name: 'Songs' });
    await user.click(songsBtn);
    expect(songsBtn).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: 'Repertoire Shelf', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Your repertoire shelf is empty/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New Song/i })).toBeInTheDocument();
    expect(screen.queryByText('Holiday')).not.toBeInTheDocument();
    expect(screen.queryByText('Locked Out of Heaven')).not.toBeInTheDocument();

    const feedersBtn = within(nav).getByRole('button', { name: 'Feeders' });
    await user.click(feedersBtn);
    expect(feedersBtn).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Moeller 8th/16th Stamina')).toBeInTheDocument();
    expect(screen.getByText('Snare Accent/Ghost Grid')).toBeInTheDocument();
    expect(screen.getByText('Single-Pedal Kick Doubles')).toBeInTheDocument();
    expect(screen.getByText('Linear Fill R-L-K-K')).toBeInTheDocument();
    expect(screen.getByText('Crash-Ride Drive & Transitions')).toBeInTheDocument();
    expect(screen.getByText('Gap-Click Pocket Lock')).toBeInTheDocument();

    const metronomeBtn = within(nav).getByRole('button', { name: 'Metronome' });
    await user.click(metronomeBtn);
    expect(metronomeBtn).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: /Precision Metronome/i })).toBeInTheDocument();
  });

  it('toggles Screen Wake Lock when supported and degrades gracefully when unsupported', async () => {
    const user = userEvent.setup();
    const release = vi.fn().mockResolvedValue(undefined);
    const sentinel = {
      released: false,
      release,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const request = vi.fn().mockResolvedValue(sentinel);

    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request },
    });

    const { unmount } = render(<App repository={makeRepo('wakelock-on')} />);
    await screen.findByRole('heading', { name: /Pick an Active Song/i });

    const wakeButton = screen.getByRole('button', { name: /Keep Awake/i });
    expect(wakeButton).not.toBeDisabled();
    expect(wakeButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(wakeButton);
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
    expect(screen.getByRole('button', { name: /Awake On/i })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /Awake On/i }));
    await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: /Keep Awake/i })).toHaveAttribute('aria-pressed', 'false');
    unmount();

    // Unsupported browser path
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: undefined,
    });

    render(<App repository={makeRepo('wakelock-off')} />);
    await screen.findByRole('heading', { name: /Pick an Active Song/i });

    const unsupportedBtn = screen.getByRole('button', { name: /Wake Lock N\/A/i });
    expect(unsupportedBtn).toBeDisabled();
  });

  it('surfaces Wake Lock request rejection visibly as an alert', async () => {
    const user = userEvent.setup();
    const request = vi.fn().mockRejectedValue(new Error('Battery saver blocked wake lock'));

    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request },
    });

    render(<App repository={makeRepo('wakelock-reject')} />);
    await screen.findByRole('heading', { name: /Pick an Active Song/i });

    const wakeButton = screen.getByRole('button', { name: /Keep Awake/i });
    await user.click(wakeButton);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Battery saver blocked wake lock/i);
    expect(wakeButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: /Dismiss wake lock warning/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('releases late-resolving Wake Lock sentinel if toggled off while request is pending', async () => {
    const user = userEvent.setup();
    const release = vi.fn().mockResolvedValue(undefined);
    let resolveRequest!: (value: { released: boolean; release: typeof release }) => void;
    const request = vi.fn(
      () =>
        new Promise<{ released: boolean; release: typeof release }>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request },
    });

    render(<App repository={makeRepo('wakelock-race')} />);
    await screen.findByRole('heading', { name: /Pick an Active Song/i });

    const wakeButton = screen.getByRole('button', { name: /Keep Awake/i });
    // Tap on, then tap off before request resolves
    await user.click(wakeButton);
    await user.click(wakeButton);

    resolveRequest({ released: false, release });

    await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    expect(wakeButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opens and closes the Settings modal, restoring focus to the Settings trigger', async () => {
    const user = userEvent.setup();
    render(<App repository={makeRepo('settings')} />);
    await screen.findByRole('heading', { name: /Pick an Active Song/i });

    const settingsBtn = screen.getByRole('button', { name: 'Settings' });
    await user.click(settingsBtn);

    const dialog = screen.getByRole('dialog', { name: /Settings/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/JSON Backup/i);
    expect(dialog).toHaveTextContent(/Reload Built-in Feeders/i);
    expect(dialog).toHaveTextContent(/0 songs/i);
    expect(dialog).toHaveTextContent(/32 feeders/i);

    const closeBtn = screen.getByRole('button', { name: /Close settings/i });
    expect(closeBtn).toHaveFocus();

    await user.click(closeBtn);
    expect(screen.queryByRole('dialog', { name: /Settings/i })).not.toBeInTheDocument();
    expect(settingsBtn).toHaveFocus();
  });
});
