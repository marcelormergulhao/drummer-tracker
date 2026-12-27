import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';
import { addDaysToDateKey, toLocalDateKey } from '../domain/practiceEngine';

describe('Today Session Runner & Repertoire Progress Behavioral UI', () => {
  const openRepos: DrummerRepository[] = [];

  function makeRepo(name: string): DrummerRepository {
    const repo = createSeededTestRepository(`drummer-today-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
  });

  // @rule F3-R1, F3-R2
  it('runs a full weekday session: matched warm-up staff & metronome, SM-2 review, inline hotspot Clean Rep, and session logging', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('weekday-flow');
    await repo.init();

    // Make one hotspot overdue so Block 2 shows a due review item
    const yesterday = addDaysToDateKey(toLocalDateKey(), -1);
    await repo.patchSection('sec-holiday-intro', {
      sm2: { easeFactor: 2.5, intervalDays: 1, repetitions: 0, dueDate: yesterday },
    });

    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: /Holiday/i });

    // Block 1: Song-Linked Warm-Up picks a matched feeder + inline SVG staff + 1-tap Sync BPM (no duplicate inline metronome)
    const navMetro = screen.getByTestId('nav-metronome-bar');
    expect(screen.queryByTestId('compact-metronome-bar')).not.toBeInTheDocument();
    const warmupBlock = screen.getByTestId('today-block-warmup');
    const initialFeederName = within(warmupBlock).getByTestId('warmup-selected-name').textContent ?? '';
    expect(initialFeederName.length).toBeGreaterThan(0);
    expect(within(warmupBlock).getByTestId('drum-staff-svg')).toBeInTheDocument();
    expect(within(warmupBlock).getByRole('button', { name: /Sync \d+ BPM/i })).toBeInTheDocument();

    await user.click(within(warmupBlock).getByRole('button', { name: /Next matched warm-up/i }));
    expect(within(warmupBlock).getByTestId('warmup-selected-name').textContent).not.toBe(
      initialFeederName,
    );

    // Switch warm-up feeder via picker & tap Sync 132 BPM -> snaps nav-bar metronome to 132 BPM
    await user.selectOptions(
      within(warmupBlock).getByLabelText('Select warm-up feeder'),
      'feeder-crash-ride-drive',
    );
    await user.click(within(warmupBlock).getByRole('button', { name: /Sync 132 BPM/i }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('132 BPM');

    // Mark Block 1 done -> auto-collapses body with 1-tap Show peek & uncheck re-expand
    await user.click(within(warmupBlock).getByLabelText(/Mark Warm-Up done/i));
    expect(within(warmupBlock).queryByTestId('drum-staff-svg')).not.toBeInTheDocument();
    await user.click(within(warmupBlock).getByRole('button', { name: /Show Warm-Up details/i }));
    expect(within(warmupBlock).getByTestId('drum-staff-svg')).toBeInTheDocument();
    await user.click(within(warmupBlock).getByRole('button', { name: /Hide Warm-Up details/i }));
    expect(within(warmupBlock).queryByTestId('drum-staff-svg')).not.toBeInTheDocument();

    // Block 2: Spaced Review rates overdue item Good -> clears due items & persists
    const reviewBlock = screen.getByTestId('today-spaced-review');
    expect(within(reviewBlock).getByText(/Intro & Tom March/i)).toBeInTheDocument();
    await user.click(within(reviewBlock).getByRole('button', { name: 'Good' }));
    await waitFor(() =>
      expect(within(reviewBlock).getByText(/0 items due today/i)).toBeInTheDocument(),
    );
    await user.click(within(reviewBlock).getByLabelText(/Mark Spaced Review done/i));

    // Block 3: Hotspot Tempo Ladder selects lowest-progress priority Hotspot (Bridge 108/148) with inline staff & 1-tap Sync 108 BPM
    const hotspotBlock = screen.getByTestId('today-block-hotspot');
    expect(within(hotspotBlock).getByTestId('drum-staff-svg')).toBeInTheDocument();
    await user.click(within(hotspotBlock).getByRole('button', { name: /Sync 108 BPM/i }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('108 BPM');
    expect(within(hotspotBlock).getByText('108 BPM', { selector: 'strong' })).toBeInTheDocument();
    expect(within(hotspotBlock).getByText('0 / 5')).toBeInTheDocument();

    // Tap Clean Rep (+1) twice -> updates streak to 2/5 and persists to IndexedDB
    const cleanBtn = within(hotspotBlock).getByRole('button', { name: /Clean Rep/i });
    await user.click(cleanBtn);
    await user.click(cleanBtn);
    await waitFor(() => expect(within(hotspotBlock).getByText('2 / 5')).toBeInTheDocument());

    const holidaySections = await repo.getSectionsBySong('song-holiday');
    expect(holidaySections.find((s) => s.id === 'sec-holiday-bridge')?.streak).toBe(2);

    // Log a Weekday session with custom minutes + note
    const logger = screen.getByTestId('session-logger-card');
    expect(within(logger).getByLabelText(/Kit \(min\)/i)).toHaveValue(25);
    expect(within(logger).getByLabelText(/Pad \(min\)/i)).toHaveValue(5);

    await user.type(within(logger).getByLabelText(/Session note/i), 'Bridge snare build felt solid');
    await user.click(within(logger).getByRole('button', { name: /Log Session/i }));

    await waitFor(async () => {
      const logs = await repo.getAllPracticeLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0].mode).toBe('weekday');
      expect(logs[0].kitMinutes).toBe(25);
      expect(logs[0].padMinutes).toBe(5);
      expect(logs[0].songId).toBe('song-holiday');
      expect(logs[0].completedBlocks).toEqual(expect.arrayContaining(['warmup', 'review']));
      expect(logs[0].note).toBe('Bridge snare build felt solid');
    });

    // Stats strip reflects updated streak and minutes
    const statsStrip = screen.getByTestId('today-stats-strip');
    expect(await within(statsStrip).findByText('1 d')).toBeInTheDocument();
    expect(within(statsStrip).getByText('25 min')).toBeInTheDocument();
    expect(within(statsStrip).getByText('5 min')).toBeInTheDocument();
    expect(within(logger).getByText(/Bridge snare build felt solid/i)).toBeInTheDocument();
  });

  // @rule F3-R2
  it('toggles Pad-Only Day to adapt Blocks 2-4 and session logger defaults, and supports Weekend logging + deletion', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('pad-only-flow');
    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: /Holiday/i });

    const padToggle = screen.getByRole('button', { name: /Pad-Only Day/i });
    expect(padToggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(padToggle);
    expect(padToggle).toHaveAttribute('aria-pressed', 'true');

    // Blocks 2-4 adapt with quiet pad-friendly guidance
    expect(screen.getByTestId('today-spaced-review')).toHaveTextContent(/practice pad/i);
    expect(screen.getByTestId('today-block-hotspot')).toHaveTextContent(/practice pad/i);
    expect(screen.getByTestId('today-block-playalong')).toHaveTextContent(/practice pad/i);

    // Session logger switches to Pad-Only mode with 0 Kit / 30 Pad defaults
    const logger = screen.getByTestId('session-logger-card');
    expect(within(logger).getByRole('button', { name: 'Pad-Only' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(logger).getByLabelText(/Kit \(min\)/i)).toHaveValue(0);
    expect(within(logger).getByLabelText(/Pad \(min\)/i)).toHaveValue(30);

    await user.click(within(logger).getByRole('button', { name: /Log Session/i }));

    await waitFor(async () => {
      const logs = await repo.getAllPracticeLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0].mode).toBe('pad-only');
      expect(logs[0].kitMinutes).toBe(0);
      expect(logs[0].padMinutes).toBe(30);
    });

    // Switch to Weekend / Free mode, log, then delete the log
    await user.click(within(logger).getByRole('button', { name: /Weekend \/ Free/i }));
    expect(within(logger).getByLabelText(/Kit \(min\)/i)).toHaveValue(45);
    expect(within(logger).getByLabelText(/Pad \(min\)/i)).toHaveValue(15);

    await user.click(within(logger).getByRole('button', { name: /Log Session/i }));
    await waitFor(async () => {
      expect(await repo.getAllPracticeLogs()).toHaveLength(2);
    });

    const deleteButtons = within(logger).getAllByRole('button', { name: /Delete session log/i });
    await user.click(deleteButtons[0]);
    await waitFor(async () => {
      expect(await repo.getAllPracticeLogs()).toHaveLength(1);
    });
  });

  // @rule F3-R1 (guard)
  it('shows a clean empty state when no active song exists and jumps to Songs or Song Studio from Repertoire Shelf', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('no-active-song');
    await repo.init();
    await repo.patchSong('song-holiday', { status: 'mastered', l5ColdRecall: true });

    render(<App repository={repo} />);
    expect(await screen.findByRole('heading', { name: /Pick an Active Song/i })).toBeInTheDocument();

    // Repertoire Shelf shows 1 / 12 mastered and clickable Holiday chip
    const shelf = screen.getByTestId('repertoire-shelf-card');
    expect(within(shelf).getByText(/1 \/ 12/i)).toBeInTheDocument();
    expect(within(shelf).getByRole('button', { name: /Holiday/i })).toBeInTheDocument();

    // Clicking Choose Active Song navigates to Songs tab
    await user.click(screen.getByRole('button', { name: /Choose Active Song/i }));
    expect(await screen.findByRole('heading', { name: 'Repertoire Shelf' })).toBeInTheDocument();

    // Repertoire Shelf card is also displayed in Songs view and jumps to Song Studio
    const songsShelf = screen.getByTestId('repertoire-shelf-card');
    await user.click(within(songsShelf).getByRole('button', { name: /Holiday/i }));
    expect(await screen.findByTestId('song-studio')).toBeInTheDocument();
  });
});
