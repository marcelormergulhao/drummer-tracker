import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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

  it('opens to the Today tab by default showing Holiday as the active song and 4 practice blocks', async () => {
    render(<App repository={makeRepo('today')} />);

    const todayTab = await screen.findByRole('tab', { name: /Today/i });
    expect(todayTab).toHaveAttribute('aria-selected', 'true');

    expect(await screen.findByRole('heading', { name: /Holiday/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Green Day/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Song-Linked Warm-Up/i)).toBeInTheDocument();
    expect(screen.getByText(/Spaced Review/i)).toBeInTheDocument();
    expect(screen.getByText(/Hotspot Tempo Ladder/i)).toBeInTheDocument();
    expect(screen.getByText(/Context Play-Along/i)).toBeInTheDocument();
  });

  it('switches cleanly across Songs, Feeders, and Metronome tabs with seeded IndexedDB data', async () => {
    const user = userEvent.setup();
    render(<App repository={makeRepo('tabs')} />);

    await screen.findByRole('heading', { name: /Holiday/i });

    await user.click(screen.getByRole('tab', { name: /Songs/i }));
    expect(screen.getByRole('tab', { name: /Songs/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Locked Out of Heaven')).toBeInTheDocument();
    expect(screen.getByText('Bruno Mars')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Feeders/i }));
    expect(screen.getByRole('tab', { name: /Feeders/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Moeller 8th/16th Stamina')).toBeInTheDocument();
    expect(screen.getByText('Snare Accent/Ghost Grid')).toBeInTheDocument();
    expect(screen.getByText('Single-Pedal Kick Doubles')).toBeInTheDocument();
    expect(screen.getByText('Linear Fill R-L-K-K')).toBeInTheDocument();
    expect(screen.getByText('Crash-Ride Drive & Transitions')).toBeInTheDocument();
    expect(screen.getByText('Gap-Click Pocket Lock')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Metronome/i }));
    expect(screen.getByRole('tab', { name: /Metronome/i })).toHaveAttribute('aria-selected', 'true');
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
    await screen.findByRole('heading', { name: /Holiday/i });

    const wakeButton = screen.getByRole('button', { name: /Screen Wake Lock/i });
    expect(wakeButton).not.toBeDisabled();
    expect(wakeButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(wakeButton);
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
    expect(wakeButton).toHaveAttribute('aria-pressed', 'true');

    await user.click(wakeButton);
    await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    expect(wakeButton).toHaveAttribute('aria-pressed', 'false');
    unmount();

    // Unsupported browser path
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: undefined,
    });

    render(<App repository={makeRepo('wakelock-off')} />);
    await screen.findByRole('heading', { name: /Holiday/i });

    const unsupportedBtn = screen.getByRole('button', { name: /Screen Wake Lock/i });
    expect(unsupportedBtn).toBeDisabled();
    expect(unsupportedBtn).toHaveTextContent(/Wake Lock N\/A/i);
  });

  it('opens and closes the Settings modal showing database counts and backup placeholders', async () => {
    const user = userEvent.setup();
    render(<App repository={makeRepo('settings')} />);
    await screen.findByRole('heading', { name: /Holiday/i });

    await user.click(screen.getByRole('button', { name: /Settings/i }));

    const dialog = screen.getByRole('dialog', { name: /Settings/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/JSON Backup/i);
    expect(dialog).toHaveTextContent(/Reload Sample Data/i);
    expect(dialog).toHaveTextContent(/2 songs/i);
    expect(dialog).toHaveTextContent(/6 feeders/i);

    await user.click(screen.getByRole('button', { name: /Close settings/i }));
    expect(screen.queryByRole('dialog', { name: /Settings/i })).not.toBeInTheDocument();
  });
});
