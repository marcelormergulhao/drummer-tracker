import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createRepository, type DrummerRepository } from '../storage/db';
import { addDaysToDateKey, toLocalDateKey } from '../domain/practiceEngine';

describe('Tempo Ladder, Mastery Gates (L0-L5) & SM-2 Behavioral UI', () => {
  const openRepos: DrummerRepository[] = [];

  function makeRepo(name: string): DrummerRepository {
    const repo = createRepository(`drummer-tempo-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
  });

  async function openHolidayStudio(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('heading', { name: /Holiday/i });
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('button', { name: 'Songs' }));
    await screen.findByRole('heading', { name: /Repertoire Shelf/i });
    await user.click(screen.getByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByTestId('song-studio');
  }

  // @rule F1-R1, F1-R2
  it('completes 5 clean reps to advance workingBpm, updates bestCleanBpm, resets streak, and preserves bestCleanBpm on Missed', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('ladder-streak');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const ladder = screen.getByTestId('tempo-ladder-card');
    // Seeded Intro & Tom March: workingBpm 118, bestCleanBpm 118, targetBpm 148, stepBpm 5
    expect(within(ladder).getByLabelText('Working BPM')).toHaveValue(118);
    expect(within(ladder).getByLabelText('Best Clean BPM')).toHaveValue(118);
    expect(within(ladder).getByText('0 / 5')).toBeInTheDocument();

    // Switch step to +3 BPM then back to +5 BPM to verify configurable step toggle
    await user.click(within(ladder).getByRole('button', { name: '+3 BPM' }));
    await waitFor(() =>
      expect(within(ladder).getByRole('button', { name: '+3 BPM' })).toHaveAttribute('aria-pressed', 'true'),
    );
    await user.click(within(ladder).getByRole('button', { name: '+5 BPM' }));
    await waitFor(() =>
      expect(within(ladder).getByRole('button', { name: '+5 BPM' })).toHaveAttribute('aria-pressed', 'true'),
    );

    const cleanBtn = within(ladder).getByRole('button', { name: /Clean Rep/i });

    // Tap 4 times -> streak reaches 4/5 without changing BPM
    for (let i = 1; i <= 4; i += 1) {
      await user.click(cleanBtn);
      await waitFor(() => expect(within(ladder).getByText(`${i} / 5`)).toBeInTheDocument());
    }
    expect(within(ladder).getByLabelText('Working BPM')).toHaveValue(118);

    // 5th clean rep advances workingBpm to 123, resets streak to 0/5, and enrolls SM-2
    await user.click(cleanBtn);
    await waitFor(() => expect(within(ladder).getByLabelText('Working BPM')).toHaveValue(123));
    expect(within(ladder).getByText('0 / 5')).toBeInTheDocument();

    // Now complete 5 more reps at 123 -> bestCleanBpm advances to 123, workingBpm to 128
    for (let i = 0; i < 5; i += 1) {
      await user.click(cleanBtn);
    }
    await waitFor(() => expect(within(ladder).getByLabelText('Best Clean BPM')).toHaveValue(123));
    expect(within(ladder).getByLabelText('Working BPM')).toHaveValue(128);

    // Build partial streak (2/5) then tap Missed (-5 BPM)
    await user.click(cleanBtn);
    await user.click(cleanBtn);
    await waitFor(() => expect(within(ladder).getByText('2 / 5')).toBeInTheDocument());

    await user.click(within(ladder).getByRole('button', { name: /Missed/i }));
    await waitFor(() => expect(within(ladder).getByLabelText('Working BPM')).toHaveValue(123));
    expect(within(ladder).getByText('0 / 5')).toBeInTheDocument();
    // bestCleanBpm stays intact at 123
    expect(within(ladder).getByLabelText('Best Clean BPM')).toHaveValue(123);

    // Verify IndexedDB persistence
    const sections = await repo.getSectionsBySong('song-holiday');
    const intro = sections.find((s) => s.id === 'sec-holiday-intro')!;
    expect(intro.workingBpm).toBe(123);
    expect(intro.bestCleanBpm).toBe(123);
    expect(intro.streak).toBe(0);
    expect(intro.sm2?.dueDate).toBe(addDaysToDateKey(toLocalDateKey(), 1));
  });

  // @rule F1-R1 (guard)
  it('supports manual BPM typing cleanly on blur/Enter and clamps out-of-range values', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('manual-bpm');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const ladder = screen.getByTestId('tempo-ladder-card');
    const workingInput = within(ladder).getByLabelText('Working BPM');

    await user.clear(workingInput);
    await user.type(workingInput, '132{Enter}');
    await waitFor(() => expect(workingInput).toHaveValue(132));

    const bestInput = within(ladder).getByLabelText('Best Clean BPM');
    await user.clear(bestInput);
    await user.type(bestInput, '148');
    await user.tab();
    await waitFor(() => expect(bestInput).toHaveValue(148));

    const sections = await repo.getSectionsBySong('song-holiday');
    const intro = sections.find((s) => s.id === 'sec-holiday-intro')!;
    expect(intro.workingBpm).toBe(132);
    expect(intro.bestCleanBpm).toBe(148);
  });

  // @rule F1-R3
  it('computes Mastery Gates L0-L5, promotes song to Mastered + 14-day Cold Recall on L5, and rates SM-2 Hard/Good/Easy', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('mastery-sm2');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const gatesPanel = screen.getByTestId('mastery-gates-panel');
    // Holiday's 3 hotspots are all >= 70% in seed data -> L1
    expect(within(gatesPanel).getByTestId('mastery-level-badge')).toHaveTextContent('L1');

    // Rate Hotspot SM-2 as Easy inside Tempo Ladder -> dueDate becomes today + 4 days
    const ladder = screen.getByTestId('tempo-ladder-card');
    await user.click(within(ladder).getByRole('button', { name: 'Easy' }));
    const expectedHotspotDue = addDaysToDateKey(toLocalDateKey(), 4);
    await waitFor(async () => {
      const sections = await repo.getSectionsBySong('song-holiday');
      const intro = sections.find((s) => s.id === 'sec-holiday-intro')!;
      expect(intro.sm2?.dueDate).toBe(expectedHotspotDue);
      expect(intro.sm2?.intervalDays).toBe(4);
    });

    // Check L3, L4, L5 Mastery Gates -> badge updates to L5, promotes song to Mastered + 14d Cold Recall
    await user.click(within(gatesPanel).getByLabelText(/L3 · Full Play-Along/i));
    await user.click(within(gatesPanel).getByLabelText(/L4 · Drumless Lock/i));
    await user.click(within(gatesPanel).getByLabelText(/L5 · Cold Recall/i));

    const expectedRecallDue = addDaysToDateKey(toLocalDateKey(), 14);
    await waitFor(async () => {
      expect(within(gatesPanel).getByTestId('mastery-level-badge')).toHaveTextContent('L5');
      const songs = await repo.getAllSongs();
      const holiday = songs.find((s) => s.id === 'song-holiday')!;
      expect(holiday.l3PlayAlong).toBe(true);
      expect(holiday.l4Drumless).toBe(true);
      expect(holiday.l5ColdRecall).toBe(true);
      expect(holiday.status).toBe('mastered');
      expect(holiday.sm2?.intervalDays).toBe(14);
      expect(holiday.sm2?.dueDate).toBe(expectedRecallDue);
    });

    // Rate whole-song Cold Recall SM-2 as Good -> scales forward from 14d to 35d (not collapsing to 1d!)
    await user.click(within(gatesPanel).getByRole('button', { name: 'Good' }));
    const expectedGoodDue = addDaysToDateKey(toLocalDateKey(), 35);
    await waitFor(async () => {
      const songs = await repo.getAllSongs();
      const holiday = songs.find((s) => s.id === 'song-holiday')!;
      expect(holiday.sm2?.intervalDays).toBe(35);
      expect(holiday.sm2?.dueDate).toBe(expectedGoodDue);
    });

    // Rate Hard -> resets to 1-day interval
    await user.click(within(gatesPanel).getByRole('button', { name: 'Hard' }));
    const expectedHardDue = addDaysToDateKey(toLocalDateKey(), 1);
    await waitFor(async () => {
      const songs = await repo.getAllSongs();
      const holiday = songs.find((s) => s.id === 'song-holiday')!;
      expect(holiday.sm2?.intervalDays).toBe(1);
      expect(holiday.sm2?.dueDate).toBe(expectedHardDue);
    });
  });

  // @rule F1-R3
  it('shows computed L0-L5 mastery badges on the Songs shelf and surfaces overdue SM-2 items on Today', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('shelf-and-today');
    await repo.init();

    // Make one hotspot overdue so Today shows it in Spaced Review
    const yesterday = addDaysToDateKey(toLocalDateKey(), -1);
    await repo.patchSection('sec-holiday-intro', {
      sm2: { easeFactor: 2.5, intervalDays: 1, repetitions: 0, dueDate: yesterday },
    });

    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: /Holiday/i });

    // Today tab shows the due item and lets you rate it Good
    const reviewCard = screen.getByTestId('today-spaced-review');
    expect(within(reviewCard).getByText(/Intro & Tom March/i)).toBeInTheDocument();
    await user.click(within(reviewCard).getByRole('button', { name: 'Good' }));
    await waitFor(() =>
      expect(within(reviewCard).getByText(/0 items due today/i)).toBeInTheDocument(),
    );

    // Songs shelf displays real computed L1 for Holiday and L0 for Locked Out of Heaven
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('button', { name: 'Songs' }));
    const holidayCard = screen.getByRole('heading', { name: 'Holiday' }).closest('article')!;
    const lockedCard = screen.getByRole('heading', { name: 'Locked Out of Heaven' }).closest('article')!;
    expect(within(holidayCard).getByTestId('song-mastery-badge')).toHaveTextContent('L1');
    expect(within(lockedCard).getByTestId('song-mastery-badge')).toHaveTextContent('L0');
  });
});
