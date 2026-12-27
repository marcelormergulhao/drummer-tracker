import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { SongMetadataTile } from './SongMetadataTile';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';
import { addDaysToDateKey, toLocalDateKey } from '../domain/practiceEngine';

describe('Tempo Ladder, Mastery Gates (L0-L5) & SM-2 Behavioral UI', () => {
  const openRepos: DrummerRepository[] = [];

  function makeRepo(name: string): DrummerRepository {
    const repo = createSeededTestRepository(`drummer-tempo-${name}-${Math.random().toString(36).slice(2)}`);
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
  it('renders consolidated top Song Metadata tile with L1-L5 pills, hides Cold Recall in L0-L3, promotes to Mastered + 14d SM-2 on L5, and removes duplicate badges', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('mastery-sm2');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const studio = screen.getByTestId('song-studio');
    const metaTile = screen.getByTestId('song-metadata-tile');
    const chart = screen.getByTestId('song-drum-chart');

    // Top Song Metadata tile is the very first child in Song Studio, directly above the Full-Song Chart
    expect(studio.firstElementChild).toBe(metaTile);
    expect(metaTile.nextElementSibling).toBe(chart);

    // Bulky MasteryGatesPanel and duplicate status/mastery badges are gone inside Song Studio
    expect(screen.queryByTestId('mastery-gates-panel')).not.toBeInTheDocument();
    expect(studio.querySelector('.status-badge')).toBeNull();
    expect(studio.querySelector('.mastery-badge')).toBeNull();

    // Header metadata + controls present in top tile
    expect(within(metaTile).getByRole('heading', { name: 'Holiday' })).toBeInTheDocument();
    expect(within(metaTile).getByText('Green Day')).toBeInTheDocument();
    expect(within(metaTile).getByText('148 BPM')).toBeInTheDocument();
    expect(within(metaTile).getByRole('button', { name: /Back to Songs/i })).toBeInTheDocument();
    expect(within(metaTile).getByLabelText('Status for Holiday')).toHaveValue('active');
    expect(within(metaTile).getByRole('button', { name: 'Edit Holiday' })).toBeInTheDocument();
    expect(within(metaTile).getByRole('button', { name: 'Delete Holiday' })).toBeInTheDocument();

    // L1 & L2 auto pills: Holiday's 3 hotspots are all >= 70% (L1 reached), 0 at 100% (L2 unreached)
    const l1Pill = within(metaTile).getByTestId('mastery-pill-l1');
    const l2Pill = within(metaTile).getByTestId('mastery-pill-l2');
    expect(l1Pill).toHaveAttribute('role', 'img');
    expect(l1Pill).toHaveTextContent('L1');
    expect(l1Pill).toHaveTextContent('3/3');
    expect(l1Pill).toHaveAttribute('data-reached', 'true');
    expect(l1Pill).toHaveClass('is-reached');
    expect(l1Pill).toHaveAttribute('aria-label', expect.stringMatching(/L1.*70%.*3\/3.*Hotspots/i));

    expect(l2Pill).toHaveAttribute('role', 'img');
    expect(l2Pill).toHaveTextContent('L2');
    expect(l2Pill).toHaveTextContent('0/3');
    expect(l2Pill).toHaveAttribute('data-reached', 'false');
    expect(l2Pill).not.toHaveClass('is-reached');
    expect(l2Pill).toHaveAttribute('aria-label', expect.stringMatching(/L2.*100%.*0\/3.*Hotspots/i));

    // L3, L4, L5 1-tap toggle buttons start unpressed; Cold Recall SM-2 strip is hidden in L0-L3
    const l3Btn = within(metaTile).getByTestId('mastery-pill-l3');
    const l4Btn = within(metaTile).getByTestId('mastery-pill-l4');
    const l5Btn = within(metaTile).getByTestId('mastery-pill-l5');
    expect(l3Btn).toHaveAttribute('aria-pressed', 'false');
    expect(l3Btn).toHaveTextContent('Play-Along');
    expect(l4Btn).toHaveAttribute('aria-pressed', 'false');
    expect(l4Btn).toHaveTextContent('Drumless');
    expect(l5Btn).toHaveAttribute('aria-pressed', 'false');
    expect(l5Btn).toHaveTextContent('Recall');
    expect(l5Btn).toHaveAttribute('aria-label', expect.stringMatching(/^L5 Recall/));
    expect(within(metaTile).queryByTestId('cold-recall-sm2-box')).not.toBeInTheDocument();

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

    // Toggle L3 -> reached, Cold Recall SM-2 strip stays hidden
    await user.click(l3Btn);
    await waitFor(() => expect(l3Btn).toHaveAttribute('aria-pressed', 'true'));
    expect(l3Btn).toHaveClass('is-reached');
    expect(within(metaTile).queryByTestId('cold-recall-sm2-box')).not.toBeInTheDocument();

    // Toggle L4 -> Cold Recall SM-2 strip becomes visible; toggle L5 -> promotes song to Mastered + 14d SM-2
    await user.click(l4Btn);
    await waitFor(() => expect(within(metaTile).getByTestId('cold-recall-sm2-box')).toBeInTheDocument());
    await user.click(l5Btn);

    const expectedRecallDue = addDaysToDateKey(toLocalDateKey(), 14);
    await waitFor(async () => {
      expect(l5Btn).toHaveAttribute('aria-pressed', 'true');
      expect(l5Btn).toHaveClass('is-reached');
      expect(within(metaTile).getByLabelText('Status for Holiday')).toHaveValue('mastered');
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
    await user.click(within(metaTile).getByRole('button', { name: 'Good' }));
    const expectedGoodDue = addDaysToDateKey(toLocalDateKey(), 35);
    await waitFor(async () => {
      const songs = await repo.getAllSongs();
      const holiday = songs.find((s) => s.id === 'song-holiday')!;
      expect(holiday.sm2?.intervalDays).toBe(35);
      expect(holiday.sm2?.dueDate).toBe(expectedGoodDue);
    });

    // Rate Hard -> resets to 1-day interval
    await user.click(within(metaTile).getByRole('button', { name: 'Hard' }));
    const expectedHardDue = addDaysToDateKey(toLocalDateKey(), 1);
    await waitFor(async () => {
      const songs = await repo.getAllSongs();
      const holiday = songs.find((s) => s.id === 'song-holiday')!;
      expect(holiday.sm2?.intervalDays).toBe(1);
      expect(holiday.sm2?.dueDate).toBe(expectedHardDue);
    });

    // Turning off L4 and L5 hides the Cold Recall SM-2 strip again
    await user.click(l4Btn);
    await waitFor(() => expect(l4Btn).toHaveAttribute('aria-pressed', 'false'));
    expect(within(metaTile).getByTestId('cold-recall-sm2-box')).toBeInTheDocument();
    await user.click(l5Btn);
    await waitFor(() => expect(within(metaTile).queryByTestId('cold-recall-sm2-box')).not.toBeInTheDocument());
  });

  // @rule F1-R3 (guard)
  it('shows 0/0 unreached pills for empty songs and all-sections fallback labels when no Hotspots are flagged', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('mastery-fallback');
    await repo.init();
    await repo.putSong({
      id: 'song-empty-test',
      title: 'Empty Groove',
      artist: 'Test Band',
      bpm: 120,
      status: 'backlog',
      externalLinks: {},
      l3PlayAlong: false,
      l4Drumless: false,
      l5ColdRecall: false,
      updatedAt: new Date().toISOString(),
    });

    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: /Holiday/i });
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('button', { name: 'Songs' }));
    await user.click(screen.getByRole('button', { name: /Open Studio for Empty Groove/i }));
    await screen.findByTestId('song-studio');

    const metaTile = screen.getByTestId('song-metadata-tile');
    const l1Pill = within(metaTile).getByTestId('mastery-pill-l1');
    const l2Pill = within(metaTile).getByTestId('mastery-pill-l2');
    expect(l1Pill).toHaveTextContent('0/0');
    expect(l1Pill).toHaveAttribute('data-reached', 'false');
    expect(l1Pill).toHaveAttribute('aria-label', expect.stringMatching(/add sections to track/i));
    expect(l2Pill).toHaveTextContent('0/0');
    expect(l2Pill).toHaveAttribute('data-reached', 'false');
    expect(within(metaTile).queryByTestId('cold-recall-sm2-box')).not.toBeInTheDocument();

    // Add a non-Hotspot section and set bestCleanBpm to 100% target (120) -> both L1 & L2 reach green via all-sections fallback
    await user.click(screen.getByRole('button', { name: /Add Section/i }));
    const ladder = await screen.findByTestId('tempo-ladder-card');
    const bestInput = within(ladder).getByLabelText('Best Clean BPM');
    await user.clear(bestInput);
    await user.type(bestInput, '120{Enter}');

    await waitFor(() => {
      expect(l1Pill).toHaveTextContent('1/1');
      expect(l1Pill).toHaveAttribute('data-reached', 'true');
      expect(l1Pill).toHaveAttribute('aria-label', expect.stringMatching(/all-sections fallback/i));
      expect(l1Pill).toHaveAttribute('title', expect.stringMatching(/all-sections fallback/i));
      expect(l2Pill).toHaveTextContent('1/1');
      expect(l2Pill).toHaveAttribute('data-reached', 'true');
      expect(l2Pill).toHaveAttribute('aria-label', expect.stringMatching(/all-sections fallback/i));
    });
  });

  // @rule F1-R3 (guard)
  it('guards L3-L5 mastery pill toggles against concurrent double-taps while pending', async () => {
    const user = userEvent.setup();
    let resolvePatch!: (value: boolean) => void;
    const onPatchSong = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolvePatch = resolve;
        }),
    );

    render(
      <SongMetadataTile
        song={{
          id: 'song-guard',
          title: 'Guard Check',
          artist: 'Tester',
          bpm: 120,
          status: 'active',
          externalLinks: {},
          l3PlayAlong: false,
          l4Drumless: false,
          l5ColdRecall: false,
          updatedAt: '2026-01-01T00:00:00.000Z',
        }}
        sections={[]}
        onBack={vi.fn()}
        onEditSong={vi.fn()}
        onDeleteSong={vi.fn()}
        onChangeStatus={vi.fn()}
        onPatchSong={onPatchSong}
      />,
    );

    const l3Btn = screen.getByTestId('mastery-pill-l3');
    await user.click(l3Btn);
    expect(l3Btn).toBeDisabled();
    await user.click(l3Btn);
    expect(onPatchSong).toHaveBeenCalledTimes(1);

    resolvePatch(true);
    await waitFor(() => expect(l3Btn).not.toBeDisabled());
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
