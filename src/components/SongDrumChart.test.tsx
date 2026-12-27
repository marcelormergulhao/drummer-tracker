import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';

describe('Song Studio Full-Width Concatenated Song Drum Chart (#30)', () => {
  const openRepos: DrummerRepository[] = [];

  function makeRepo(name: string): DrummerRepository {
    const repo = createSeededTestRepository(`drummer-chart-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
    vi.restoreAllMocks();
  });

  async function openHolidayStudio(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('heading', { name: /Holiday/i });
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('button', { name: 'Songs' }));
    await screen.findByRole('heading', { name: /Repertoire Shelf/i });
    await user.click(screen.getByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByTestId('song-studio');
  }

  // @rule F4-R4
  it('renders expanded full-width concatenated chart by default with repeat barlines, placeholders, hotspot cues, and 1-tap collapse/expand', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('default-chart');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const chart = screen.getByTestId('song-drum-chart');
    expect(chart).toBeInTheDocument();

    // Header summary: 5 parts · 36 bars (8 + 8 + 8 + 4 + 8)
    expect(within(chart).getByText(/5 parts · 36 bars/i)).toBeInTheDocument();

    // Exact chronological blocks
    const blocks = within(chart).getAllByTestId('song-chart-block');
    expect(blocks).toHaveLength(5);
    expect(blocks[0]).toHaveTextContent('Intro & Tom March');
    expect(blocks[1]).toHaveTextContent('Verse 1 Driving Groove');
    expect(blocks[2]).toHaveTextContent('Chorus & Crash-Ride Drive');
    expect(blocks[3]).toHaveTextContent('Bridge Half-Time & Snare Build');
    expect(blocks[4]).toHaveTextContent('Final Chorus & Outro Fills');

    // Patterned block (Intro, repeatCount 8, isHotspot true): repeat barlines + ×8 + Hotspot cue
    expect(within(blocks[0]).getByTestId('chart-drum-staff-svg')).toHaveAttribute('data-repeat-count', '8');
    expect(within(blocks[0]).getByTestId('staff-repeat-start')).toBeInTheDocument();
    expect(within(blocks[0]).getByTestId('staff-repeat-end')).toBeInTheDocument();
    expect(within(blocks[0]).getByTestId('staff-repeat-badge')).toHaveTextContent('×8');
    expect(within(blocks[0]).getByTestId('chart-hotspot-badge')).toBeInTheDocument();

    // Pattern-less block (Verse 1, repeatCount 8, not hotspot): inline placeholder + ×8 + tap-to-add copy
    expect(within(blocks[1]).queryByTestId('chart-drum-staff-svg')).not.toBeInTheDocument();
    expect(within(blocks[1]).getByTestId('chart-placeholder-repeat')).toHaveTextContent('×8');
    expect(within(blocks[1]).getByText(/No groove yet — tap to add/i)).toBeInTheDocument();
    expect(within(blocks[1]).queryByTestId('chart-hotspot-badge')).not.toBeInTheDocument();

    // Bridge block (repeatCount 4)
    expect(within(blocks[3]).getByTestId('staff-repeat-badge')).toHaveTextContent('×4');

    // 1-tap collapse & expand toggle
    const toggleBtn = within(chart).getByRole('button', { name: /Hide Chart/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggleBtn);
    expect(within(chart).queryByTestId('song-chart-block')).not.toBeInTheDocument();

    const showBtn = within(chart).getByRole('button', { name: /Show Chart/i });
    expect(showBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(showBtn);
    expect(within(chart).getAllByTestId('song-chart-block')).toHaveLength(5);
  });

  // @rule F4-R4
  it('syncs selection bidirectionally between Sections list and Full-Song Chart, and lets tapping an already-selected placeholder add a groove', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('selection-sync');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const chart = screen.getByTestId('song-drum-chart');
    const blocks = within(chart).getAllByTestId('song-chart-block');
    const scrollSpy = vi.fn();
    blocks[2].scrollIntoView = scrollSpy;

    // Default first section is selected
    expect(blocks[0]).toHaveAttribute('aria-current', 'true');
    expect(screen.getByLabelText('Section name')).toHaveValue('Intro & Tom March');

    // Select Chorus from Sections list -> highlights Chorus block in chart and scrolls into view
    const sectionsPane = screen.getByLabelText('Song Sections');
    await user.click(
      within(sectionsPane).getByRole('button', { name: /^3 Chorus & Crash-Ride Drive/i }),
    );

    expect(blocks[2]).toHaveAttribute('aria-current', 'true');
    expect(blocks[0]).not.toHaveAttribute('aria-current', 'true');
    expect(scrollSpy).toHaveBeenCalledTimes(1);

    // Tap Bridge directly inside Full-Song Chart -> updates Selected Section & Tempo Ladder (108 BPM)
    await user.click(blocks[3]);
    expect(blocks[3]).toHaveAttribute('aria-current', 'true');
    expect(screen.getByLabelText('Section name')).toHaveValue('Bridge Half-Time & Snare Build');
    const ladder = screen.getByTestId('tempo-ladder-card');
    expect(within(ladder).getByLabelText('Working BPM')).toHaveValue(108);

    // Tap pattern-less Verse placeholder once -> selects Verse without creating pattern yet, updates prompt copy
    await user.click(blocks[1]);
    expect(screen.getByLabelText('Section name')).toHaveValue('Verse 1 Driving Groove');
    expect(within(blocks[1]).queryByTestId('chart-drum-staff-svg')).not.toBeInTheDocument();
    expect(within(blocks[1]).getByText(/No groove yet — tap again to add/i)).toBeInTheDocument();

    // Tap already-selected pattern-less placeholder again -> adds empty pattern and opens notation grid
    await user.click(blocks[1]);
    await waitFor(() =>
      expect(within(blocks[1]).getByTestId('chart-drum-staff-svg')).toBeInTheDocument(),
    );
    expect(screen.getByTestId('drum-grid-panel')).toBeInTheDocument();
  });

  // @rule F4-R4 (guard)
  it('renders local BPM and valid meter chips on placeholders, ignores non-meter fractions like 5/5, and skips spurious writes on legacy section blur', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('meter-and-legacy');
    await repo.init();
    const snap = await repo.getSnapshot();
    const verse = snap.sections.find((s) => s.id === 'sec-holiday-verse')!;
    const outro = snap.sections.find((s) => s.id === 'sec-holiday-outro')!;
    // Legacy section (repeatCount omitted) with non-meter fraction "5/5 clean"
    const { repeatCount: _omitted, ...legacyVerse } = verse;
    await repo.putSection({
      ...legacyVerse,
      note: 'Hit 5/5 clean takes before bumping BPM.',
    });
    // Odd-meter placeholder with local tempo shift (9/8 unsupported meter)
    await repo.putSection({
      ...outro,
      targetBpm: 120,
      note: '9/8 — meter not supported by staff editor (Bars 33–40)',
    });
    // Non-4/4 patterned section (7/8) on Intro -> renders both 7/8 staff and 7/8 meter chip
    const intro = snap.sections.find((s) => s.id === 'sec-holiday-intro')!;
    await repo.putSection({
      ...intro,
      pattern: {
        bars: 1,
        subdivision: '16th',
        timeSignature: '7/8',
        rows: { kick: ['hit', null, null, null, null, null, null, null, null, null, null, null, null, null] },
      },
    });

    const patchSpy = vi.spyOn(repo, 'patchSection');

    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const chart = screen.getByTestId('song-drum-chart');
    const blocks = within(chart).getAllByTestId('song-chart-block');

    // Intro has a 7/8 pattern -> renders 7/8 staff AND 7/8 meter chip
    expect(within(blocks[0]).getByTestId('chart-drum-staff-svg')).toHaveAttribute('data-time-signature', '7/8');
    expect(within(blocks[0]).getByText('7/8')).toBeInTheDocument();

    // Verse has "5/5 clean" -> MUST NOT render a bogus "5/5" meter chip
    expect(within(blocks[1]).queryByText('5/5')).not.toBeInTheDocument();

    // Outro has 9/8 meter and local 120 BPM (vs Holiday 148 BPM) -> renders both chips
    expect(within(blocks[4]).getByText('120 BPM')).toBeInTheDocument();
    expect(within(blocks[4]).getByText('9/8')).toBeInTheDocument();

    // Select legacy Verse (repeatCount undefined -> draft "1"), expand Details, focus & blur Repeats (×) without changing -> zero patchSection calls
    await user.click(blocks[1]);
    await user.click(screen.getByRole('button', { name: /Show Details/i }));
    patchSpy.mockClear();
    const repeatsInput = screen.getByLabelText(/Repeats \(×\)/i);
    expect(repeatsInput).toHaveValue(1);
    await user.click(repeatsInput);
    await user.tab();
    expect(patchSpy).not.toHaveBeenCalled();
  });

  // @rule F4-R4 (guard)
  it('edits Repeats (×) via draft numeric input, clamps 1..64, removes repeat marks at 1, and persists to IndexedDB', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('repeats-edit');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const chart = screen.getByTestId('song-drum-chart');
    const introBlock = within(chart).getAllByTestId('song-chart-block')[0];
    await user.click(screen.getByRole('button', { name: /Show Details/i }));
    const repeatsInput = screen.getByLabelText(/Repeats \(×\)/i);
    expect(repeatsInput).toHaveValue(8);

    // Set repeatCount to 1 -> removes repeat barlines & ×N badge, updates total bars (36 -> 29)
    await user.clear(repeatsInput);
    await user.type(repeatsInput, '1{Enter}');

    await waitFor(() => {
      expect(within(introBlock).queryByTestId('staff-repeat-start')).not.toBeInTheDocument();
      expect(within(introBlock).queryByTestId('staff-repeat-badge')).not.toBeInTheDocument();
      expect(within(chart).getByText(/5 parts · 29 bars/i)).toBeInTheDocument();
    });

    // Out-of-bounds value (120) clamps to 64 and persists to IndexedDB
    await user.clear(repeatsInput);
    await user.type(repeatsInput, '120');
    await user.tab();

    await waitFor(async () => {
      expect(repeatsInput).toHaveValue(64);
      expect(within(introBlock).getByTestId('staff-repeat-badge')).toHaveTextContent('×64');
      const sections = await repo.getSectionsBySong('song-holiday');
      expect(sections.find((s) => s.id === 'sec-holiday-intro')?.repeatCount).toBe(64);
    });
  });
});
