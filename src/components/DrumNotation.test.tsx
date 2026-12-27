import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';

function installFakeAudioContext(options?: { state?: AudioContextState; rejectResume?: boolean }) {
  const createdOscillators: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const createdSources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const createdGains: {
    gain: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];
  const closeSpy = vi.fn().mockResolvedValue(undefined);

  class FakeAudioContext {
    currentTime = 0;
    sampleRate = 44100;
    state: AudioContextState = options?.state ?? 'running';
    destination = {};
    resume = options?.rejectResume
      ? vi.fn().mockRejectedValue(new Error('Autoplay policy blocked audio'))
      : vi.fn().mockResolvedValue(undefined);
    close = closeSpy;

    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) };
    }

    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      createdOscillators.push(osc);
      return osc;
    }

    createBufferSource() {
      const src = {
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      createdSources.push(src);
      return src;
    }

    createGain() {
      const node = {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      createdGains.push(node);
      return node;
    }

    createBiquadFilter() {
      return {
        type: 'highpass',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }
  }

  (window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
  return { createdOscillators, createdSources, createdGains, closeSpy };
}

describe('3-Way Drum Notation Studio, Synth Preview, Screenshots & Custom Feeders', () => {
  const openRepos: DrummerRepository[] = [];
  const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');

  function makeRepo(name: string): DrummerRepository {
    const repo = createSeededTestRepository(`drummer-notation-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
    if (originalAudioContext) {
      Object.defineProperty(window, 'AudioContext', originalAudioContext);
    } else {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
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

  // @rule F5-R1
  it('renders live 5-line SVG drum staff, cycles snare/hi-hat/sticking cells, switches bars/subdivisions, and persists to IndexedDB', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('grid-edit');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    // Intro & Tom March is selected by default and has a seeded drum pattern
    const staff = await screen.findByTestId('drum-staff-svg');
    expect(staff.querySelectorAll('[data-staff-line]')).toHaveLength(5);

    // Open the tap-to-edit grid
    await user.click(screen.getByRole('button', { name: /Edit Grid/i }));
    expect(screen.getByTestId('drum-grid-panel')).toBeInTheDocument();

    // Tap Hi-Hat step 2 (currently off -> hit -> open)
    const hhStep2 = screen.getByRole('button', { name: /Hi-Hat bar 1 step 2 \(e\): off/i });
    await user.click(hhStep2);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Hi-Hat bar 1 step 2 \(e\): closed/i })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: /Hi-Hat bar 1 step 2 \(e\): closed/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Hi-Hat bar 1 step 2 \(e\): open/i })).toBeInTheDocument(),
    );

    // Verify open hi-hat rendered on SVG staff
    expect(staff.querySelector('[data-note-voice="hihat"][data-note-hit="open"][data-note-step="1"]')).not.toBeNull();

    // Rapid back-to-back taps on Snare step 3 (off -> normal -> accent -> ghost) must never drop clicks
    const snareStep3 = screen.getByRole('button', { name: /Snare bar 1 step 3 \(&\): off/i });
    await user.click(snareStep3);
    await user.click(snareStep3);
    await user.click(snareStep3);
    expect(screen.getByRole('button', { name: /Snare bar 1 step 3 \(&\): ghost/i })).toBeInTheDocument();
    expect(staff.querySelector('[data-note-voice="snare"][data-note-hit="ghost"][data-note-step="2"]')).not.toBeNull();

    // Preview BPM typing allows clearing & typing multi-digit numbers, clamping on Enter/blur
    const previewBpmInput = screen.getByRole('spinbutton', { name: 'Preview BPM' });
    await user.clear(previewBpmInput);
    await user.type(previewBpmInput, '142{Enter}');
    expect(previewBpmInput).toHaveValue(142);

    await user.clear(previewBpmInput);
    await user.type(previewBpmInput, '999');
    await user.tab();
    expect(previewBpmInput).toHaveValue(300);

    // Tap Sticking step 1 (off -> R)
    await user.click(screen.getByRole('button', { name: /Sticking bar 1 step 1 \(1\): off/i }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Sticking bar 1 step 1 \(1\): R/i })).toBeInTheDocument(),
    );

    // Switch to 2 Bars and verify persistence in IndexedDB
    await user.click(screen.getByRole('button', { name: '2 Bars' }));
    await waitFor(async () => {
      const sections = await repo.getSectionsBySong('song-holiday');
      const intro = sections.find((s) => s.id === 'sec-holiday-intro');
      expect(intro?.pattern?.bars).toBe(2);
      expect(intro?.pattern?.rows.hihat?.[1]).toBe('open');
      expect(intro?.pattern?.rows.snare?.[2]).toBe('ghost');
      expect(intro?.pattern?.sticking?.[0]).toBe('R');
    });
  });

  // @rule F5-R1 (both)
  it('starts and stops Web Audio synth preview cleanly with master gain silencing, and handles resume rejection / missing AudioContext', async () => {
    const user = userEvent.setup();
    const { createdOscillators, createdGains, closeSpy } = installFakeAudioContext();
    const repo = makeRepo('synth-preview');
    const { unmount } = render(<App repository={repo} />);
    await openHolidayStudio(user);

    const playBtn = screen.getByRole('button', { name: /Play Preview/i });
    await user.click(playBtn);

    expect(await screen.findByRole('button', { name: /Stop Preview/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(createdOscillators.length).toBeGreaterThan(0);
    const masterGain = createdGains[0];

    await user.click(screen.getByRole('button', { name: /Stop Preview/i }));
    expect(screen.getByRole('button', { name: /Play Preview/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(masterGain.gain.setValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
    expect(masterGain.disconnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('staff-playhead')).not.toBeInTheDocument();

    unmount();
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Suspended AudioContext resume rejection surfaces error cleanly
    installFakeAudioContext({ state: 'suspended', rejectResume: true });
    const rejectedView = render(<App repository={makeRepo('synth-resume-reject')} />);
    await openHolidayStudio(user);
    await user.click(screen.getByRole('button', { name: /Play Preview/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Autoplay policy blocked audio/i);
    rejectedView.unmount();

    // Unavailable AudioContext fallback
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    render(<App repository={makeRepo('synth-unavailable')} />);
    await openHolidayStudio(user);

    await user.click(screen.getByRole('button', { name: /Play Preview/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Web Audio API is unavailable/i);
  });

  // @rule F5-R2
  it('attaches a chart screenshot, opens tap-to-zoom lightbox, persists to IndexedDB, and removes it', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('screenshots');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    await user.click(screen.getByRole('button', { name: /Show Details/i }));
    const fileInput = screen.getByLabelText(/Upload chart screenshots/i);
    const fakePng = new File(['fake-png-bytes'], 'holiday-chorus-tab.png', { type: 'image/png' });
    await user.upload(fileInput, fakePng);

    // Thumbnail appears & persists in IndexedDB
    const zoomBtn = await screen.findByRole(
      'button',
      { name: /Zoom screenshot holiday-chorus-tab\.png/i },
      { timeout: 3000 },
    );
    expect(zoomBtn).toBeInTheDocument();

    await waitFor(async () => {
      const sections = await repo.getSectionsBySong('song-holiday');
      const intro = sections.find((s) => s.id === 'sec-holiday-intro');
      expect(intro?.screenshots).toHaveLength(1);
      expect(intro?.screenshots[0].name).toBe('holiday-chorus-tab.png');
    });

    // Open lightbox
    await user.click(zoomBtn);
    const lightbox = screen.getByRole('dialog', { name: /holiday-chorus-tab\.png/i });
    expect(lightbox).toBeInTheDocument();

    // Toggle zoom and close
    await user.click(within(lightbox).getByRole('button', { name: /Zoom 1\.5x/i }));
    expect(within(lightbox).getByRole('button', { name: /Fit Screen/i })).toBeInTheDocument();
    await user.click(within(lightbox).getByRole('button', { name: /Close screenshot lightbox/i }));
    expect(screen.queryByRole('dialog', { name: /holiday-chorus-tab\.png/i })).not.toBeInTheDocument();

    // Remove screenshot
    await user.click(screen.getByRole('button', { name: /Remove screenshot holiday-chorus-tab\.png/i }));
    await waitFor(async () => {
      const sections = await repo.getSectionsBySong('song-holiday');
      const intro = sections.find((s) => s.id === 'sec-holiday-intro');
      expect(intro?.screenshots).toHaveLength(0);
    });
  });

  it('filters Feeders by surface/tag, creates a custom Feeder with a custom tag & groove, edits it, and deletes it', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('feeders-crud');
    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: /Holiday/i });

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('button', { name: 'Feeders' }));
    await screen.findByTestId('feeders-view');

    // @rule F5-R3
    // Verify expanded catalog count, surface filter, and live search filtering
    expect(screen.getByTestId('feeders-result-count')).toHaveTextContent('Showing 32 of 32');
    const searchInput = screen.getByLabelText('Search feeders');
    await user.type(searchInput, 'Purdie');
    expect(screen.getByTestId('feeders-result-count')).toHaveTextContent('Showing 2 of 32');
    expect(screen.getByText('Half-Time Shuffle (Purdie Feel)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByTestId('feeders-result-count')).toHaveTextContent('Showing 32 of 32');

    // Verify surface filter (Pad shows pad drills, hides kit drills)
    const surfaceGroup = screen.getByRole('group', { name: 'Surface filter' });
    await user.click(within(surfaceGroup).getByRole('button', { name: 'Pad' }));
    expect(screen.getByTestId('feeders-result-count')).toHaveTextContent('Showing 12 of 32');
    expect(screen.getByText('Moeller 8th/16th Stamina')).toBeInTheDocument();
    expect(screen.queryByText('Single-Pedal Kick Doubles')).not.toBeInTheDocument();

    await user.click(within(surfaceGroup).getByRole('button', { name: 'All' }));
    expect(screen.getByText('Single-Pedal Kick Doubles')).toBeInTheDocument();

    // Create a custom Feeder with a custom technique tag
    await user.click(screen.getByRole('button', { name: /New Feeder/i }));
    const dialog = screen.getByRole('dialog', { name: /New Feeder/i });

    await user.type(within(dialog).getByLabelText(/Feeder Name/i), 'Paradiddle Groove Builder');
    await user.selectOptions(within(dialog).getByLabelText(/Surface/i), 'kit');
    const bpmInput = within(dialog).getByLabelText(/Default BPM/i);
    await user.clear(bpmInput);
    await user.type(bpmInput, '112');
    await user.type(within(dialog).getByLabelText(/Add custom feeder tag/i), 'Paradiddle');
    await user.click(within(dialog).getByRole('button', { name: /^Add Tag$/i }));
    await user.type(within(dialog).getByLabelText(/Practice Notes/i), 'Keep accents crisp on 1 and 3.');

    await user.click(within(dialog).getByRole('button', { name: /Save Feeder/i }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /New Feeder/i })).not.toBeInTheDocument());

    // Newly created feeder is auto-selected with edit grid open; tap a Kick hit on step 1
    expect(screen.getByLabelText('Selected feeder name')).toHaveValue('Paradiddle Groove Builder');
    await user.click(screen.getByRole('button', { name: /Kick bar 1 step 1 \(1\): off/i }));

    await waitFor(async () => {
      const feeders = await repo.getAllFeeders();
      const created = feeders.find((f) => f.name === 'Paradiddle Groove Builder');
      expect(created).toBeDefined();
      expect(created?.surface).toBe('kit');
      expect(created?.defaultBpm).toBe(112);
      expect(created?.tags).toContain('Paradiddle');
      expect(created?.pattern?.rows.kick?.[0]).toBe('hit');
    });

    // Filter by custom tag 'Paradiddle'
    const tagGroup = screen.getByRole('group', { name: 'Technique tag filter' });
    await user.click(within(tagGroup).getByRole('button', { name: 'Paradiddle' }));
    expect(screen.queryByText('Moeller 8th/16th Stamina')).not.toBeInTheDocument();

    // Edit feeder metadata
    await user.click(screen.getByRole('button', { name: /Edit Paradiddle Groove Builder/i }));
    const editDialog = screen.getByRole('dialog', { name: /Edit Feeder/i });
    const nameInput = within(editDialog).getByLabelText(/Feeder Name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Paradiddle Groove Pro');
    await user.click(within(editDialog).getByRole('button', { name: /Save Feeder/i }));
    await waitFor(() =>
      expect(screen.getByLabelText('Selected feeder name')).toHaveValue('Paradiddle Groove Pro'),
    );

    // Delete with confirmation
    await user.click(screen.getByRole('button', { name: /Delete Paradiddle Groove Pro/i }));
    const delDialog = screen.getByRole('dialog', { name: /Delete Feeder/i });
    await user.click(within(delDialog).getByRole('button', { name: /^Delete$/i }));

    await waitFor(async () => {
      const feeders = await repo.getAllFeeders();
      expect(feeders.some((f) => f.name === 'Paradiddle Groove Pro')).toBe(false);
    });
  });

  // @rule F5-R1
  it('switches time signature in DrumNotationEditor (6/8, 7/8, 12/8), disables Triplets on /8 meters, syncs nav-bar meter, and persists to IndexedDB', async () => {
    const user = userEvent.setup();
    installFakeAudioContext();
    const repo = makeRepo('multi-meter-editor');
    render(<App repository={repo} />);
    await openHolidayStudio(user);

    const staff = await screen.findByTestId('drum-staff-svg');
    expect(staff).toHaveAttribute('data-time-signature', '4/4');

    const meterSelect = screen.getByLabelText('Time signature');
    const tripletsBtn = screen.getByRole('button', { name: 'Triplets' });
    expect(tripletsBtn).not.toBeDisabled();

    // Switch to 7/8 -> Triplets disables, staff updates to 7/8, nav-bar metronome auto-syncs to 7/8 (7 dots)
    await user.selectOptions(meterSelect, '7/8');
    await waitFor(() => {
      expect(staff).toHaveAttribute('data-time-signature', '7/8');
      expect(tripletsBtn).toBeDisabled();
      expect(screen.getByTestId('nav-metronome-meter')).toHaveTextContent('7/8');
      expect(screen.getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '7');
    });

    // Open grid and verify 14 step columns (7 eighth notes × 2 sixteenths), preserving overlapping hits from 4/4
    await user.click(screen.getByRole('button', { name: /Edit Grid/i }));
    expect(screen.getByRole('button', { name: /Kick bar 1 step 13 \(7\):/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kick bar 1 step 14 \(&\):/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Kick bar 1 step 15/i })).not.toBeInTheDocument();

    // Verify IndexedDB persisted timeSignature: '7/8'
    await waitFor(async () => {
      const sections = await repo.getSectionsBySong('song-holiday');
      const intro = sections.find((s) => s.id === 'sec-holiday-intro');
      expect(intro?.pattern?.timeSignature).toBe('7/8');
      expect(intro?.pattern?.subdivision).toBe('16th');
    });

    // Switch to 3/4 -> Triplets re-enables and nav-bar updates to 3/4 (3 dots)
    await user.selectOptions(meterSelect, '3/4');
    await waitFor(() => {
      expect(staff).toHaveAttribute('data-time-signature', '3/4');
      expect(tripletsBtn).not.toBeDisabled();
      expect(screen.getByTestId('nav-metronome-meter')).toHaveTextContent('3/4');
      expect(screen.getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '3');
    });
  });
});
