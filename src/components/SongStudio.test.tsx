import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { getActiveAudioSource, stopAllAudioSources } from '../audio/playbackCoordinator';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';

interface MockYTOptions {
  videoId: string;
  events?: {
    onReady?: (event: { target: MockYTPlayer }) => void;
    onStateChange?: (event: { data: number; target: MockYTPlayer }) => void;
    onError?: (event: { data: number; target: MockYTPlayer }) => void;
  };
}

interface MockYTPlayer {
  destroy: ReturnType<typeof vi.fn>;
  setPlaybackRate: ReturnType<typeof vi.fn>;
  getCurrentTime: ReturnType<typeof vi.fn>;
  getDuration: ReturnType<typeof vi.fn>;
  seekTo: ReturnType<typeof vi.fn>;
  playVideo: ReturnType<typeof vi.fn>;
  pauseVideo: ReturnType<typeof vi.fn>;
  getVideoData: ReturnType<typeof vi.fn>;
}

describe('Songs Shelf & Song Studio Behavioral UI', () => {
  const openRepos: DrummerRepository[] = [];

  function makeRepo(name: string): DrummerRepository {
    const repo = createSeededTestRepository(`drummer-studio-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');
  const originalOnLine = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');

  afterEach(async () => {
    stopAllAudioSources();
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
    delete (window as unknown as { YT?: unknown }).YT;
    delete (window as unknown as { onYouTubeIframeAPIReady?: unknown }).onYouTubeIframeAPIReady;
    if (originalAudioContext) {
      Object.defineProperty(window, 'AudioContext', originalAudioContext);
    } else {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    }
    if (originalOnLine) {
      Object.defineProperty(window.navigator, 'onLine', originalOnLine);
    } else {
      delete (window.navigator as unknown as { onLine?: boolean }).onLine;
    }
    vi.useRealTimers();
  });

  async function goToSongsTab(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('heading', { name: /Holiday/i });
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('button', { name: 'Songs' }));
    await screen.findByRole('heading', { name: /Repertoire Shelf/i });
  }

  it('creates a new song without a YouTube URL, persists it, and deletes it after confirmation', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('create-song');
    render(<App repository={repo} />);
    await goToSongsTab(user);

    await user.click(screen.getByRole('button', { name: /New Song/i }));
    const dialog = screen.getByRole('dialog', { name: /New Song/i });

    await user.type(within(dialog).getByLabelText(/^Title/i), 'Everlong');
    await user.type(within(dialog).getByLabelText(/^Artist/i), 'Foo Fighters');
    const bpmInput = within(dialog).getByLabelText(/^BPM/i);
    await user.clear(bpmInput);
    await user.type(bpmInput, '158');
    await user.type(within(dialog).getByLabelText(/Songsterr URL/i), 'https://www.songsterr.com/?pattern=Everlong');

    await user.click(within(dialog).getByRole('button', { name: /Save Song/i }));

    expect(await screen.findByText('Everlong')).toBeInTheDocument();
    expect(screen.getByText('Foo Fighters')).toBeInTheDocument();

    // Verify persisted in IndexedDB
    const snap = await repo.getSnapshot();
    const saved = snap.songs.find((s) => s.title === 'Everlong');
    expect(saved).toBeDefined();
    expect(saved?.bpm).toBe(158);
    expect(saved?.youtubeUrl).toBeUndefined();
    expect(saved?.externalLinks.songsterr).toBe('https://www.songsterr.com/?pattern=Everlong');

    // Delete with confirmation
    await user.click(screen.getByRole('button', { name: /Delete Everlong/i }));
    const confirmDialog = screen.getByRole('dialog', { name: /Delete Song/i });
    await user.click(within(confirmDialog).getByRole('button', { name: /^Delete$/i }));

    await waitFor(() => expect(screen.queryByText('Everlong')).not.toBeInTheDocument());
  });

  // @rule F4-R1
  it('activates a backlog song and demotes the previously active practiced song to Review', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('single-active');
    render(<App repository={repo} />);
    await goToSongsTab(user);

    const statusSelect = screen.getByLabelText(/Status for Locked Out of Heaven/i);
    await user.selectOptions(statusSelect, 'active');

    await waitFor(async () => {
      const snap = await repo.getSnapshot();
      expect(snap.songs.find((s) => s.id === 'song-locked-out-of-heaven')?.status).toBe('active');
      expect(snap.songs.find((s) => s.id === 'song-holiday')?.status).toBe('review');
    });

    // Top bar Active Focus pill reflects the new active song
    const header = screen.getByRole('banner');
    expect(header).toHaveTextContent('Locked Out of Heaven');
  });

  // @rule F4-R2
  it('opens Song Studio, pastes YouTube chapters, toggles Hotspot, adds a custom tag, and persists edits', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('studio-chapters');
    render(<App repository={repo} />);
    await goToSongsTab(user);

    await user.click(screen.getByRole('button', { name: /Open Studio for Locked Out of Heaven/i }));
    await screen.findByRole('heading', { name: /Locked Out of Heaven/i });

    // Paste chapters
    await user.click(screen.getByRole('button', { name: /Paste Chapters/i }));
    const chapterDialog = screen.getByRole('dialog', { name: /Paste YouTube Chapters/i });
    const textarea = within(chapterDialog).getByLabelText(/Chapter Timestamps/i);
    await user.type(textarea, '0:00 Intro Vamp\n0:32 - Main Groove\n1:08 Outro Tag');
    expect(within(chapterDialog).getByText(/3 sections detected/i)).toBeInTheDocument();

    await user.click(within(chapterDialog).getByRole('button', { name: /Import 3 Sections/i }));

    // Verify new chapters appear in sections list
    const mainGrooveBtn = await screen.findByRole('button', { name: /Main Groove 0:32 – 1:08/i });
    expect(mainGrooveBtn).toBeInTheDocument();

    // Select Main Groove, toggle Hotspot, expand Details, add a custom technique tag
    await user.click(mainGrooveBtn);
    const hotspotBtn = screen.getByRole('button', { name: /Hotspot/i });
    expect(hotspotBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(hotspotBtn);
    await waitFor(() => expect(hotspotBtn).toHaveAttribute('aria-pressed', 'true'));

    await user.click(screen.getByRole('button', { name: /Show Details/i }));
    const customTagInput = screen.getByLabelText(/Add custom technique tag/i);
    await user.type(customTagInput, 'Hi-Hat Bark');
    await user.click(screen.getByRole('button', { name: /^Add Tag$/i }));

    await waitFor(async () => {
      const sections = await repo.getSectionsBySong('song-locked-out-of-heaven');
      const mainGroove = sections.find((s) => s.name === 'Main Groove');
      expect(mainGroove?.isHotspot).toBe(true);
      expect(mainGroove?.tags).toContain('Hi-Hat Bark');
      expect(mainGroove?.startSec).toBe(32);
      expect(mainGroove?.endSec).toBe(68);
    });
  });

  // @rule F4-R2 (both)
  it('handles YouTube speed presets, Mark Start/End, A–B loop wrap, and blocked embed Error 150 fallback + player remount on URL swap', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('youtube-fallback');
    await repo.init();

    // Attach a YouTube URL to Holiday before opening Studio
    const initial = await repo.getSnapshot();
    const holiday = initial.songs.find((s) => s.id === 'song-holiday')!;
    await repo.putSong({ ...holiday, youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });

    const constructedOptions: MockYTOptions[] = [];
    const createdPlayers: MockYTPlayer[] = [];
    let currentTime = 10.4;

    class FakeYTPlayer {
      constructor(_el: HTMLElement, options: MockYTOptions) {
        constructedOptions.push(options);
        const instance: MockYTPlayer = {
          destroy: vi.fn(),
          setPlaybackRate: vi.fn(),
          getCurrentTime: vi.fn(() => currentTime),
          getDuration: vi.fn().mockReturnValue(232),
          seekTo: vi.fn(),
          playVideo: vi.fn(),
          pauseVideo: vi.fn(),
          getVideoData: vi.fn().mockReturnValue({ title: 'Green Day - Holiday (Drum Cover)' }),
        };
        createdPlayers.push(instance);
        return instance as unknown as FakeYTPlayer;
      }
    }
    (window as unknown as { YT: { Player: typeof FakeYTPlayer } }).YT = { Player: FakeYTPlayer };

    render(<App repository={repo} />);
    await goToSongsTab(user);
    await user.click(screen.getByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByRole('heading', { name: /Holiday/i });

    await waitFor(() => expect(constructedOptions).toHaveLength(1));
    expect(constructedOptions[0].videoId).toBe('dQw4w9WgXcQ');
    const firstPlayer = createdPlayers[0];

    act(() => {
      constructedOptions[0].events?.onReady?.({ target: firstPlayer });
    });

    // Test 0.75x speed preset, Mark Start, and Mark End
    await user.click(screen.getByRole('button', { name: '0.75x' }));
    expect(firstPlayer.setPlaybackRate).toHaveBeenCalledWith(0.75);
    expect(screen.getByRole('button', { name: '0.75x' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /Mark Start/i }));
    currentTime = 22.9;
    await user.click(screen.getByRole('button', { name: /Mark End/i }));

    await waitFor(async () => {
      const sections = await repo.getSectionsBySong('song-holiday');
      expect(sections[0].startSec).toBe(10);
      expect(sections[0].endSec).toBe(22);
    });

    // Enable A–B Loop and advance time past endSec (22) to verify seekTo(10, true) wrap
    currentTime = 23.0;
    const loopBtn = screen.getByRole('button', { name: /A–B Loop/i });
    await user.click(loopBtn);
    await waitFor(() => expect(firstPlayer.seekTo).toHaveBeenCalledWith(10, true));

    // Trigger Error 150 (blocked embed) -> destroys failed player and shows fallback
    act(() => {
      constructedOptions[0].events?.onError?.({ data: 150, target: firstPlayer });
    });

    expect(await screen.findByText(/Embedding blocked/i)).toBeInTheDocument();
    expect(firstPlayer.destroy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: /Open in YouTube/i })).toHaveAttribute(
      'href',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
    expect(screen.getByRole('link', { name: /Songsterr/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Moises/i })).toBeInTheDocument();

    // Swap YouTube URL inline (schemeless URL should also normalize cleanly)
    const swapInput = screen.getByLabelText(/Swap YouTube URL/i);
    await user.clear(swapInput);
    await user.type(swapInput, 'youtu.be/9bZkp7q19f0');
    await user.click(screen.getByRole('button', { name: /Apply URL/i }));

    await waitFor(async () => {
      const snap = await repo.getSnapshot();
      expect(snap.songs.find((s) => s.id === 'song-holiday')?.youtubeUrl).toBe(
        'https://youtu.be/9bZkp7q19f0',
      );
    });

    // Verify new YT.Player is mounted with swapped videoId and speed pill reset to 1.0x
    await waitFor(() => expect(constructedOptions).toHaveLength(2));
    expect(constructedOptions[1].videoId).toBe('9bZkp7q19f0');
    expect(screen.getByRole('button', { name: '1.0x' })).toHaveAttribute('aria-pressed', 'true');
  });

  // @rule F4-R5
  it('keeps Selected Section details collapsed by default with Name, compact summary, and Drum Notation front-and-center, expands below staff, and preserves toggle state across section switches', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('collapsible-details');
    render(<App repository={repo} />);
    await goToSongsTab(user);

    await user.click(screen.getByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByTestId('song-studio');

    const refCard = screen.getByLabelText('Selected Section Reference');

    // Collapsed default: Name, Hotspot, Listen, Show Details, compact summary, and Drum Notation visible
    expect(within(refCard).getByLabelText('Section name')).toHaveValue('Intro & Tom March');
    expect(within(refCard).getByRole('button', { name: /Hotspot/i })).toBeInTheDocument();
    expect(within(refCard).getByRole('button', { name: /^Listen$/i })).toBeDisabled();

    const detailsToggle = within(refCard).getByRole('button', { name: /Show Details/i });
    expect(detailsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(detailsToggle).toHaveAttribute('aria-controls', 'selected-section-details');

    const summary = within(refCard).getByTestId('section-collapsed-summary');
    expect(summary).toHaveTextContent('0:00–0:24');
    expect(summary).toHaveTextContent('×8');
    expect(summary).toHaveTextContent('2 tags');

    expect(within(refCard).getByTestId('drum-notation-editor')).toBeInTheDocument();
    expect(within(refCard).getByRole('button', { name: /Play Preview/i })).toBeInTheDocument();
    expect(within(refCard).getByTestId('drum-staff-svg')).toBeInTheDocument();

    // Secondary inputs and empty screenshot uploader stay tucked inside collapsed Details
    expect(within(refCard).queryByTestId('section-details-panel')).not.toBeInTheDocument();
    expect(within(refCard).queryByLabelText(/Start \(sec\)/i)).not.toBeInTheDocument();
    expect(within(refCard).queryByLabelText(/Repeats \(×\)/i)).not.toBeInTheDocument();
    expect(within(refCard).queryByLabelText(/Section Notes/i)).not.toBeInTheDocument();
    expect(within(refCard).queryByLabelText(/Add custom technique tag/i)).not.toBeInTheDocument();
    expect(within(refCard).queryByLabelText(/Upload chart screenshots/i)).not.toBeInTheDocument();

    // Expand Details -> appears BELOW Drum Notation, hides collapsed summary
    await user.click(detailsToggle);
    expect(within(refCard).getByRole('button', { name: /Hide Details/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(within(refCard).queryByTestId('section-collapsed-summary')).not.toBeInTheDocument();

    const notationEl = within(refCard).getByTestId('drum-notation-editor');
    const detailsPanel = within(refCard).getByTestId('section-details-panel');
    expect(notationEl.compareDocumentPosition(detailsPanel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(within(detailsPanel).getByLabelText(/Start \(sec\)/i)).toHaveValue(0);
    expect(within(detailsPanel).getByLabelText(/End \(sec\)/i)).toHaveValue(24);
    expect(within(detailsPanel).getByLabelText(/Repeats \(×\)/i)).toHaveValue(8);
    expect(within(detailsPanel).getByLabelText(/Section Notes/i)).toBeInTheDocument();
    expect(within(detailsPanel).getByLabelText(/Section reference link/i)).toBeInTheDocument();
    expect(within(detailsPanel).getByLabelText(/Upload chart screenshots/i)).toBeInTheDocument();

    // Switch to another section -> Details stays EXPANDED
    const sectionsPane = screen.getByLabelText('Song Sections');
    await user.click(within(sectionsPane).getByRole('button', { name: /^3 Chorus & Crash-Ride Drive/i }));
    expect(within(refCard).getByLabelText('Section name')).toHaveValue('Chorus & Crash-Ride Drive');
    expect(within(refCard).getByTestId('section-details-panel')).toBeInTheDocument();
    expect(within(refCard).getByRole('button', { name: /Hide Details/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // Collapse Details and switch again -> Details stays COLLAPSED
    await user.click(within(refCard).getByRole('button', { name: /Hide Details/i }));
    await user.click(within(sectionsPane).getByRole('button', { name: /^4 Bridge Half-Time/i }));
    expect(within(refCard).queryByTestId('section-details-panel')).not.toBeInTheDocument();
    expect(within(refCard).getByTestId('section-collapsed-summary')).toHaveTextContent('×4');
  });

  // @rule F4-R5, F2-R1
  it('supports 1-tap Listen to seek/play/A-B loop YouTube with mutual audio hand-off, and disables gracefully when offline, unlinked, or startSec is unset', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('listen-handoff');
    await repo.init();

    // Install minimal fake AudioContext so Drum Synth Play Preview can run before Listen silences it
    class FakeAudioContext {
      currentTime = 0;
      sampleRate = 44100;
      state: AudioContextState = 'running';
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
      createBuffer(_c: number, length: number) {
        return { getChannelData: () => new Float32Array(length) };
      }
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      }
      createBufferSource() {
        return { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
            cancelScheduledValues: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      }
      createBiquadFilter() {
        return { type: 'highpass', frequency: { setValueAtTime: vi.fn() }, connect: vi.fn() };
      }
    }
    (window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext;

    const snap = await repo.getSnapshot();
    const holiday = snap.songs.find((s) => s.id === 'song-holiday')!;
    await repo.putSong({ ...holiday, youtubeUrl: 'https://www.youtube.com/watch?v=A1OqtIqzScI' });
    // Clear startSec on Outro so we can test missing startSec guard, and clear only endSec on Verse for seek-without-loop
    const outro = snap.sections.find((s) => s.id === 'sec-holiday-outro')!;
    await repo.putSection({ ...outro, startSec: undefined, endSec: undefined });
    const verse = snap.sections.find((s) => s.id === 'sec-holiday-verse')!;
    await repo.putSection({ ...verse, startSec: 24, endSec: undefined });

    const constructedOptions: MockYTOptions[] = [];
    const createdPlayers: MockYTPlayer[] = [];
    class FakeYTPlayer {
      constructor(_el: HTMLElement, options: MockYTOptions) {
        constructedOptions.push(options);
        const instance: MockYTPlayer = {
          destroy: vi.fn(),
          setPlaybackRate: vi.fn(),
          getCurrentTime: vi.fn(() => 0),
          getDuration: vi.fn().mockReturnValue(232),
          seekTo: vi.fn(),
          playVideo: vi.fn(),
          pauseVideo: vi.fn(),
          getVideoData: vi.fn().mockReturnValue({ title: 'Green Day - Holiday' }),
        };
        createdPlayers.push(instance);
        return instance as unknown as FakeYTPlayer;
      }
    }
    (window as unknown as { YT: { Player: typeof FakeYTPlayer } }).YT = { Player: FakeYTPlayer };

    render(<App repository={repo} />);
    await goToSongsTab(user);
    await user.click(screen.getByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByTestId('song-studio');

    await waitFor(() => expect(constructedOptions).toHaveLength(1));
    const player = createdPlayers[0];

    // Disabled before YouTube player is ready
    const refCard = screen.getByLabelText('Selected Section Reference');
    expect(within(refCard).getByRole('button', { name: /^Listen$/i })).toBeDisabled();

    act(() => {
      constructedOptions[0].events?.onReady?.({ target: player });
    });

    // Enabled once player is ready & section has startSec (0..24)
    const listenBtn = within(refCard).getByRole('button', { name: /^Listen$/i });
    expect(listenBtn).toBeEnabled();

    // Start Drum Synth Play Preview first, then tap Listen -> silences synth, seeks to 0, plays, enables A-B Loop
    await user.click(within(refCard).getByRole('button', { name: /Play Preview/i }));
    expect(within(refCard).getByRole('button', { name: /Stop Preview/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(listenBtn);
    expect(player.seekTo).toHaveBeenCalledWith(0, true);
    expect(player.playVideo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /A–B Loop/i })).toHaveAttribute('aria-pressed', 'true');
    // Mutual audio hand-off silenced the Drum Synth preview
    expect(within(refCard).getByRole('button', { name: /Play Preview/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Switch to Chorus (non-zero startSec=54, endSec=84) -> Listen issues exactly ONE seekTo(54, true) with no double-seek thrash
    const sectionsPane = screen.getByLabelText('Song Sections');
    await user.click(within(sectionsPane).getByRole('button', { name: /^3 Chorus & Crash-Ride Drive/i }));
    player.seekTo.mockClear();
    await user.click(within(refCard).getByRole('button', { name: /^Listen$/i }));
    expect(player.seekTo).toHaveBeenCalledTimes(1);
    expect(player.seekTo).toHaveBeenCalledWith(54, true);
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: /A–B Loop/i })).toHaveAttribute('aria-pressed', 'true');

    // Starting persistent nav-bar Metronome claims audio -> pauses YouTube and clears A–B Loop so switching sections won't seek paused iframe
    const navMetro = screen.getByTestId('nav-metronome-bar');
    await user.click(within(navMetro).getByRole('button', { name: /Start click/i }));
    expect(player.pauseVideo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /A–B Loop/i })).toHaveAttribute('aria-pressed', 'false');
    await user.click(within(navMetro).getByRole('button', { name: /Stop click/i }));

    // Switch to Verse (startSec=24, no endSec) -> Listen seeks & plays without activating A-B loop
    player.seekTo.mockClear();
    await user.click(within(sectionsPane).getByRole('button', { name: /^2 Verse 1 Driving Groove/i }));
    expect(player.seekTo).not.toHaveBeenCalled();
    await user.click(within(refCard).getByRole('button', { name: /^Listen$/i }));
    expect(player.seekTo).toHaveBeenCalledWith(24, true);
    expect(player.playVideo).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('button', { name: /A–B Loop/i })).toHaveAttribute('aria-pressed', 'false');

    // If iframe throws during Listen, playbackCoordinator releases 'youtube' cleanly without leaking
    player.playVideo.mockImplementationOnce(() => {
      throw new Error('YouTube iframe torn down');
    });
    await user.click(within(refCard).getByRole('button', { name: /^Listen$/i }));
    expect(getActiveAudioSource()).toBeNull();

    // Switch to Outro (no startSec) -> Listen disables gracefully
    await user.click(within(sectionsPane).getByRole('button', { name: /^5 Final Chorus/i }));
    expect(within(refCard).getByRole('button', { name: /^Listen$/i })).toBeDisabled();

    // Switch back to Intro (startSec=0), then go offline -> Listen disables gracefully
    await user.click(within(sectionsPane).getByRole('button', { name: /^1 Intro & Tom March/i }));
    expect(within(refCard).getByRole('button', { name: /^Listen$/i })).toBeEnabled();

    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
    act(() => {
      fireEvent(window, new Event('offline'));
    });
    expect(within(refCard).getByRole('button', { name: /^Listen$/i })).toBeDisabled();
  });

  // @rule F4-R5 (guard)
  it('keeps attached chart screenshot thumbnails visible with lightbox while collapsed, without duplicating lists when Details expands', async () => {
    const user = userEvent.setup();
    const repo = makeRepo('collapsed-screenshots');
    await repo.init();

    const snap = await repo.getSnapshot();
    const intro = snap.sections.find((s) => s.id === 'sec-holiday-intro')!;
    await repo.putSection({
      ...intro,
      screenshots: [
        {
          id: 'shot-seeded-1',
          name: 'intro-chart.png',
          mimeType: 'image/png',
          dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    render(<App repository={repo} />);
    await goToSongsTab(user);
    await user.click(screen.getByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByTestId('song-studio');

    const refCard = screen.getByLabelText('Selected Section Reference');

    // Collapsed by default, yet attached thumbnail is visible and opens lightbox while upload/remove stay tucked away
    expect(within(refCard).queryByTestId('section-details-panel')).not.toBeInTheDocument();
    expect(within(refCard).queryByLabelText(/Upload chart screenshots/i)).not.toBeInTheDocument();
    expect(within(refCard).queryByRole('button', { name: /Remove screenshot intro-chart\.png/i })).not.toBeInTheDocument();

    const zoomBtn = within(refCard).getByRole('button', { name: /Zoom screenshot intro-chart\.png/i });
    expect(zoomBtn).toBeInTheDocument();
    await user.click(zoomBtn);
    expect(screen.getByRole('dialog', { name: /intro-chart\.png/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Close screenshot lightbox/i }));

    // Expand Details -> full upload/manage controls appear inside Details with ZERO duplicate thumbnails
    await user.click(within(refCard).getByRole('button', { name: /Show Details/i }));
    expect(within(refCard).getAllByRole('button', { name: /Zoom screenshot intro-chart\.png/i })).toHaveLength(1);
    expect(within(refCard).getByLabelText(/Upload chart screenshots/i)).toBeInTheDocument();
    expect(within(refCard).getByRole('button', { name: /Remove screenshot intro-chart\.png/i })).toBeInTheDocument();
  });
});
