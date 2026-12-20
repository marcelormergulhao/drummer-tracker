import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { createRepository, type DrummerRepository } from '../storage/db';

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
    const repo = createRepository(`drummer-studio-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
    delete (window as unknown as { YT?: unknown }).YT;
    delete (window as unknown as { onYouTubeIframeAPIReady?: unknown }).onYouTubeIframeAPIReady;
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

    // Select Main Groove, toggle Hotspot, add a custom technique tag
    await user.click(mainGrooveBtn);
    const hotspotBtn = screen.getByRole('button', { name: /Hotspot/i });
    expect(hotspotBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(hotspotBtn);
    await waitFor(() => expect(hotspotBtn).toHaveAttribute('aria-pressed', 'true'));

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
});
