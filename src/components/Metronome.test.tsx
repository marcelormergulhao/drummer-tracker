import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { type DrummerRepository } from '../storage/db';
import { createSeededTestRepository } from '../test/sampleSongsFixture';
import { stopAllAudioSources } from '../audio/playbackCoordinator';

interface FakeOscillator {
  type: string;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface FakeGain {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function installFakeAudioContext(options?: { state?: AudioContextState; rejectResume?: boolean }) {
  const createdOscillators: FakeOscillator[] = [];
  const createdGains: FakeGain[] = [];
  const contexts: FakeAudioContext[] = [];
  const closeSpy = vi.fn().mockResolvedValue(undefined);

  class FakeAudioContext {
    currentTime = 0;
    sampleRate = 44100;
    state: AudioContextState = options?.state ?? 'running';
    destination = {};
    resume = options?.rejectResume
      ? vi.fn().mockRejectedValue(new Error('Autoplay blocked'))
      : vi.fn().mockResolvedValue(undefined);
    close = closeSpy;

    constructor() {
      contexts.push(this);
    }

    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) };
    }

    createOscillator() {
      const osc: FakeOscillator = {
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
      return {
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
    }

    createGain() {
      const node: FakeGain = {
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
  return { createdOscillators, createdGains, contexts, closeSpy };
}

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

describe('Precision Metronome, Persistent Nav Bar & Audio Hand-Off Behavioral UI', () => {
  const openRepos: DrummerRepository[] = [];
  const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');

  function makeRepo(name: string): DrummerRepository {
    const repo = createSeededTestRepository(`drummer-metro-${name}-${Math.random().toString(36).slice(2)}`);
    openRepos.push(repo);
    return repo;
  }

  afterEach(async () => {
    stopAllAudioSources();
    while (openRepos.length > 0) {
      await openRepos.pop()?.close();
    }
    if (originalAudioContext) {
      Object.defineProperty(window, 'AudioContext', originalAudioContext);
    } else {
      delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    }
    delete (window as unknown as { YT?: unknown }).YT;
    delete (window as unknown as { onYouTubeIframeAPIReady?: unknown }).onYouTubeIframeAPIReady;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function openMetronomeTab(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByRole('heading', { name: /Holiday/i });
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('button', { name: 'Metronome' }));
    await screen.findByTestId('metronome-view');
  }

  // @rule F2-R2
  it('starts and stops Web Audio lookahead metronome with beat flasher, subdivisions, Tap Tempo, and clean master-gain stop', async () => {
    const user = userEvent.setup();
    const { createdOscillators, createdGains, contexts, closeSpy } = installFakeAudioContext();
    const repo = makeRepo('main-tab');
    const { unmount } = render(<App repository={repo} />);
    await openMetronomeTab(user);

    // Seeded active song (Holiday) starts metronome at 148 BPM
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('148');

    // Switch to 1/16 subdivision so lookahead schedules both beat 1 accent (1200 Hz) and subdivision clicks (620 Hz)
    await user.click(screen.getByRole('button', { name: '1/16' }));
    expect(screen.getByRole('button', { name: '1/16' })).toHaveAttribute('aria-pressed', 'true');

    // Start Metronome
    await user.click(screen.getByRole('button', { name: /Start Metronome/i }));
    expect(screen.getByRole('button', { name: /Stop Metronome/i })).toHaveAttribute('aria-pressed', 'true');

    // Advance AudioContext slightly past one 1/16th step (~0.101s at 148 BPM) so lookahead schedules beat 1 + subdivision
    act(() => {
      contexts[0].currentTime = 0.12;
    });
    await waitFor(() => {
      expect(createdOscillators.length).toBeGreaterThanOrEqual(2);
    });
    const freqs = createdOscillators.map((o) => o.frequency.setValueAtTime.mock.calls[0]?.[0]);
    expect(freqs).toContain(1200);
    expect(freqs).toContain(620);

    // Visual beat flasher lights up Beat 1
    await waitFor(() => {
      const flasher = screen.getByTestId('metronome-beat-flasher');
      expect(flasher.querySelector('[data-beat="1"]')).toHaveAttribute('data-active', 'true');
    });

    // Stop Metronome -> master gain is muted & disconnected immediately
    const masterGain = createdGains[0];
    await user.click(screen.getByRole('button', { name: /Stop Metronome/i }));
    expect(screen.getByRole('button', { name: /Start Metronome/i })).toHaveAttribute('aria-pressed', 'false');
    expect(masterGain.gain.setValueAtTime).toHaveBeenCalledWith(0, 0.12);
    expect(masterGain.disconnect).toHaveBeenCalledTimes(1);

    // Tap Tempo updates BPM from averaged timestamps (500ms apart -> 120 BPM)
    let now = 10_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const tapBtn = screen.getByRole('button', { name: /Tap Tempo/i });
    await user.click(tapBtn);
    now += 500;
    await user.click(tapBtn);
    now += 500;
    await user.click(tapBtn);
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('120');

    // Toggle Gap Click and Auto-Ladder modes
    const gapToggle = screen.getByRole('button', { name: /Gap Click Off/i });
    await user.click(gapToggle);
    expect(screen.getByRole('button', { name: /Gap Click On/i })).toHaveAttribute('aria-pressed', 'true');

    const ladderToggle = screen.getByRole('button', { name: /Auto-Ladder Off/i });
    await user.click(ladderToggle);
    expect(screen.getByRole('button', { name: /Auto-Ladder On/i })).toHaveAttribute('aria-pressed', 'true');

    unmount();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  // @rule F2-R2
  it('keeps visual beat flasher running during Gap Click muted bars while muting audio clicks, and steps BPM in Auto-Ladder', async () => {
    const user = userEvent.setup();
    const { createdOscillators, contexts } = installFakeAudioContext();
    const repo = makeRepo('gap-and-ladder');
    render(<App repository={repo} />);
    await openMetronomeTab(user);

    // Set BPM to 240 (0.25s/beat -> 1.0s per bar)
    const bpmInput = screen.getByRole('spinbutton', { name: 'Metronome BPM' });
    await user.clear(bpmInput);
    await user.type(bpmInput, '240{Enter}');
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('240');

    // Configure Gap Click: 1 bar ON, 1 bar MUTE
    await user.click(screen.getByRole('button', { name: /Gap Click Off/i }));
    const barsOnInput = screen.getByRole('spinbutton', { name: 'Gap Click bars on' });
    await user.clear(barsOnInput);
    await user.type(barsOnInput, '1{Enter}');

    // Configure Auto-Ladder: +10 BPM every 1 bar, cap 260
    await user.click(screen.getByRole('button', { name: /Auto-Ladder Off/i }));
    const stepInput = screen.getByRole('spinbutton', { name: 'Auto-Ladder step BPM' });
    await user.clear(stepInput);
    await user.type(stepInput, '10{Enter}');
    const everyInput = screen.getByRole('spinbutton', { name: 'Auto-Ladder every N bars' });
    await user.clear(everyInput);
    await user.type(everyInput, '1{Enter}');
    const capInput = screen.getByRole('spinbutton', { name: 'Auto-Ladder cap BPM' });
    await user.clear(capInput);
    await user.type(capInput, '260{Enter}');

    await user.click(screen.getByRole('button', { name: /Start Metronome/i }));

    // Advance AudioContext clock through Bar 1 (audible: 4 clicks) into Bar 2 (muted: 0 new clicks, BPM -> 250)
    const ctx = contexts[0];
    expect(ctx).toBeDefined();

    // Advance in small steps so the lookahead interval schedules bar 1 and enters bar 2
    for (const t of [0.25, 0.5, 0.75, 1.05, 1.3]) {
      await act(async () => {
        ctx.currentTime = t;
        await new Promise((r) => setTimeout(r, 40));
      });
    }

    // Bar 2 should display MUTED BAR (GAP) and BPM stepped from 240 -> 250
    await waitFor(() => {
      expect(screen.getByTestId('gap-muted-badge')).toHaveTextContent('MUTED BAR (GAP)');
    });
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('250');

    // Toggling subdivision or focusing/blurring BPM input without editing must NOT clobber Auto-Ladder's stepped BPM (250)
    await user.click(bpmInput);
    await user.tab();
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('250');
    expect(bpmInput).toHaveValue(250);
    await user.click(screen.getByRole('button', { name: '1/8' }));
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('250');

    // Only the 4 clicks from Bar 1 were scheduled as oscillators (Bar 2 was muted)
    expect(createdOscillators.length).toBe(4);
  });

  it('commits drafted BPM and mode inputs immediately on typing and before Start Metronome without needing Enter/blur', async () => {
    const user = userEvent.setup();
    installFakeAudioContext();
    const repo = makeRepo('draft-start');
    render(<App repository={repo} />);
    await openMetronomeTab(user);

    // Type an out-of-range BPM (500) and tap Start directly without pressing Enter/blur -> clamps to 300 immediately
    const bpmInput = screen.getByRole('spinbutton', { name: 'Metronome BPM' });
    await user.clear(bpmInput);
    await user.type(bpmInput, '500');
    await user.click(screen.getByRole('button', { name: /Start Metronome/i }));

    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('300');
    expect(bpmInput).toHaveValue(300);

    // Typing an in-range BPM updates immediately on change (supports spinner clicks too)
    await user.clear(bpmInput);
    await user.type(bpmInput, '135');
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('135');
  });

  // @rule F2-R2 (guard)
  it('degrades gracefully when AudioContext is unavailable or resume() rejects', async () => {
    const user = userEvent.setup();
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    const repo = makeRepo('no-audio');
    const { unmount } = render(<App repository={repo} />);
    await screen.findByRole('heading', { name: /Holiday/i });

    // Start from nav bar on Today tab when AudioContext is unavailable -> dismissible alert
    await user.click(within(screen.getByTestId('nav-metronome-bar')).getByRole('button', { name: /Start click/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Web Audio API is unavailable/i);
    await user.click(screen.getByRole('button', { name: /Dismiss metronome error/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();

    // Suspended context whose resume() rejects on Metronome tab
    installFakeAudioContext({ state: 'suspended', rejectResume: true });
    render(<App repository={makeRepo('resume-reject')} />);
    await openMetronomeTab(user);

    await user.click(screen.getByRole('button', { name: /Start Metronome/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Autoplay blocked/i);
    expect(screen.getByRole('button', { name: /Start Metronome/i })).toHaveAttribute('aria-pressed', 'false');
  });

  // @rule F2-R1, F2-R2
  it('syncs persistent nav-bar metronome in Song Studio (sections + Tempo Ladder) & Feeders and enforces mutual audio hand-off across YouTube, Metronome, and Drum Synth', async () => {
    const user = userEvent.setup();
    installFakeAudioContext();

    let capturedEvents: MockYTOptions['events'] | undefined;
    const mockPlayer: MockYTPlayer = {
      destroy: vi.fn(),
      setPlaybackRate: vi.fn(),
      getCurrentTime: vi.fn(() => 10),
      getDuration: vi.fn(() => 232),
      seekTo: vi.fn(),
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      getVideoData: vi.fn(() => ({ title: 'Holiday' })),
    };

    class MockYTPlayerCtor {
      constructor(_el: HTMLElement, opts: MockYTOptions) {
        capturedEvents = opts.events;
        return mockPlayer;
      }
    }

    (window as unknown as { YT?: { Player: unknown } }).YT = {
      Player: MockYTPlayerCtor,
    };

    const repo = makeRepo('handoff');
    await repo.init();
    // Attach a YouTube URL to Holiday so YouTubePlayer mounts
    await repo.patchSong('song-holiday', { youtubeUrl: 'https://www.youtube.com/watch?v=A1OqtIqzScI' });

    render(<App repository={repo} />);
    await screen.findByRole('heading', { name: /Holiday/i });
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const navMetro = screen.getByTestId('nav-metronome-bar');

    await user.click(within(nav).getByRole('button', { name: 'Songs' }));
    await user.click(await screen.findByRole('button', { name: /Open Studio for Holiday/i }));
    await screen.findByTestId('song-studio');

    // No redundant inline compact-metronome-bar exists; nav-bar auto-syncs to Intro & Tom March workingBpm (118 BPM)
    expect(screen.queryByTestId('compact-metronome-bar')).not.toBeInTheDocument();
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('118 BPM');

    // Manual nudge (-5 -> 113) resets when switching to Chorus & Crash-Ride Drive which also has workingBpm 118 (syncKey)
    await user.click(within(navMetro).getByRole('button', { name: 'Decrease tempo by 5 BPM' }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('113 BPM');
    await user.click(screen.getByRole('button', { name: /^3 Chorus & Crash-Ride Drive/i }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('118 BPM');
    await user.click(screen.getByRole('button', { name: /^1 Intro & Tom March/i }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('118 BPM');

    // Stepping up Tempo Ladder (5/5 Clean Reps -> +5 BPM: 118 -> 123 BPM) auto-syncs nav-bar BPM
    const ladderCard = screen.getByTestId('tempo-ladder-card');
    const cleanBtn = within(ladderCard).getByRole('button', { name: /Clean Rep/i });
    for (let i = 0; i < 5; i += 1) {
      await user.click(cleanBtn);
    }
    await waitFor(() => {
      expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('123 BPM');
    });

    // Wait for mock YouTube player to mount and trigger PLAYING (state = 1)
    await waitFor(() => expect(capturedEvents?.onReady).toBeDefined());
    act(() => {
      capturedEvents?.onReady?.({ target: mockPlayer });
      capturedEvents?.onStateChange?.({ data: 1, target: mockPlayer });
    });

    // 1. Starting nav-bar Metronome pauses playing YouTube
    await user.click(within(navMetro).getByRole('button', { name: /Start click/i }));
    expect(within(navMetro).getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');
    expect(mockPlayer.pauseVideo).toHaveBeenCalledTimes(1);

    // 2. Starting Drum Synth preview stops running Metronome
    await user.click(screen.getByRole('button', { name: /Play Preview/i }));
    expect(screen.getByRole('button', { name: /Stop Preview/i })).toHaveAttribute('aria-pressed', 'true');
    expect(within(navMetro).getByRole('button', { name: /Start click/i })).toHaveAttribute('aria-pressed', 'false');

    // 3. Starting nav-bar Metronome again stops Drum Synth
    await user.click(within(navMetro).getByRole('button', { name: /Start click/i }));
    expect(within(navMetro).getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Play Preview/i })).toHaveAttribute('aria-pressed', 'false');

    // 4. YouTube entering PLAYING state stops running Metronome
    act(() => {
      capturedEvents?.onStateChange?.({ data: 1, target: mockPlayer });
    });
    await waitFor(() => {
      expect(within(navMetro).getByRole('button', { name: /Start click/i })).toHaveAttribute('aria-pressed', 'false');
    });

    // Switch to Feeders tab -> nav-bar metronome auto-syncs to first feeder's defaultBpm (Crash-Ride Drive = 132 BPM)
    await user.click(within(nav).getByRole('button', { name: 'Feeders' }));
    await screen.findByTestId('feeders-view');
    expect(screen.queryByTestId('compact-metronome-bar')).not.toBeInTheDocument();
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('132 BPM');

    // Select another feeder -> BPM auto-syncs to Single-Pedal Kick Doubles (104 BPM)
    await user.click(screen.getByRole('button', { name: /Single-Pedal Kick Doubles/i }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('104 BPM');
  });

  // @rule F2-R2
  it('persists shared metronome settings & live playback across tab switches and supports nav-bar nudges, Gap toggle, and muted-bar pulse', async () => {
    const user = userEvent.setup();
    const { createdOscillators, contexts } = installFakeAudioContext();
    const repo = makeRepo('shared-across-tabs');
    render(<App repository={repo} />);

    await openMetronomeTab(user);
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const navMetro = screen.getByTestId('nav-metronome-bar');
    const accentsCard = screen.getByTestId('metronome-accent-pattern');

    // Configure 1/8 subdivision, mute Beat 1, accent Beat 1 (&), enable Gap Click (1 ON / 1 MUTE) at 240 BPM
    await user.click(screen.getByRole('button', { name: '1/8' }));
    await user.click(within(accentsCard).getByRole('button', { name: 'Beat 1 (1): accent' }));
    await user.click(within(accentsCard).getByRole('button', { name: 'Beat 1 (&): normal' }));
    await user.click(screen.getByRole('button', { name: /Gap Click Off/i }));
    const barsOnInput = screen.getByRole('spinbutton', { name: 'Gap Click bars on' });
    await user.clear(barsOnInput);
    await user.type(barsOnInput, '1{Enter}');
    const bpmInput = screen.getByRole('spinbutton', { name: 'Metronome BPM' });
    await user.clear(bpmInput);
    await user.type(bpmInput, '240{Enter}');

    // Nav bar immediately reflects 240 BPM and Gap On
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('240 BPM');
    expect(within(navMetro).getByRole('button', { name: /Gap mode on/i })).toHaveAttribute('aria-pressed', 'true');

    // Switch to Today tab -> settings persist without resetting!
    await user.click(within(nav).getByRole('button', { name: 'Today' }));
    await screen.findByTestId('today-view');
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('240 BPM');
    expect(within(navMetro).getByRole('button', { name: /Gap mode on/i })).toHaveAttribute('aria-pressed', 'true');

    // Test nav-bar -5, -1, +1, +5 nudges live (240 -> 235 -> 234 -> 235 -> 240)
    await user.click(within(navMetro).getByRole('button', { name: 'Decrease tempo by 5 BPM' }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('235 BPM');
    await user.click(within(navMetro).getByRole('button', { name: 'Decrease tempo by 1 BPM' }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('234 BPM');
    await user.click(within(navMetro).getByRole('button', { name: 'Increase tempo by 1 BPM' }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('235 BPM');
    await user.click(within(navMetro).getByRole('button', { name: 'Increase tempo by 5 BPM' }));
    expect(within(navMetro).getByTestId('nav-metronome-bpm')).toHaveTextContent('240 BPM');

    // Start from nav bar on Today -> Beat 1 is muted (0 oscillators at t=0), Beat 1 (&) accent fires 1200 Hz
    await user.click(within(navMetro).getByRole('button', { name: /Start click/i }));
    expect(within(navMetro).getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');
    expect(createdOscillators.length).toBe(0);

    act(() => {
      contexts[0].currentTime = 0.12;
    });
    await waitFor(() => expect(createdOscillators.length).toBeGreaterThanOrEqual(1));
    expect(createdOscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(1200, expect.any(Number));

    // Switching tabs keeps the metronome running and preserves all settings
    await user.click(within(nav).getByRole('button', { name: 'Songs' }));
    await screen.findByRole('heading', { name: 'Repertoire Shelf' });
    expect(within(navMetro).getByRole('button', { name: /Stop click/i })).toHaveAttribute('aria-pressed', 'true');

    // Advance into Bar 2 (muted Gap bar at 240 BPM = 1.0s/bar) -> nav-bar beat pulse signals muted bar
    for (const t of [0.35, 0.65, 0.95, 1.15]) {
      await act(async () => {
        contexts[0].currentTime = t;
        await new Promise((r) => setTimeout(r, 35));
      });
    }
    await waitFor(() => {
      expect(within(navMetro).getByTestId('nav-metronome-pulse')).toHaveAttribute('data-muted-bar', 'true');
    });

    // Toggle Gap off from nav bar -> immediately clears muted-bar state without waiting for next bar
    await user.click(within(navMetro).getByRole('button', { name: /Gap mode on/i }));
    expect(within(navMetro).getByTestId('nav-metronome-pulse')).toHaveAttribute('data-muted-bar', 'false');
    await user.click(within(nav).getByRole('button', { name: 'Metronome' }));
    await screen.findByTestId('metronome-view');
    expect(screen.getByRole('button', { name: /Stop Metronome/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '1/8' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Gap Click Off/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Beat 1 (&): accent' })).toBeInTheDocument();

    await user.click(within(navMetro).getByRole('button', { name: /Stop click/i }));
    expect(screen.getByRole('button', { name: /Start Metronome/i })).toHaveAttribute('aria-pressed', 'false');
  });

  // @rule F2-R2
  it('configures main-beat and subdivision accents (Accent / Mute / presets) and applies them to scheduled clicks', async () => {
    const user = userEvent.setup();
    const { createdOscillators, contexts } = installFakeAudioContext();
    const repo = makeRepo('accents');
    render(<App repository={repo} />);

    await openMetronomeTab(user);
    const accentsCard = screen.getByTestId('metronome-accent-pattern');

    // Switch to 1/8 subdivision -> 8 step buttons (1 & 2 & 3 & 4 &)
    await user.click(screen.getByRole('button', { name: '1/8' }));
    const beat1Btn = within(accentsCard).getByRole('button', { name: 'Beat 1 (1): accent' });
    const beat1AndBtn = within(accentsCard).getByRole('button', { name: 'Beat 1 (&): normal' });

    // Cycle Beat 1 from accent -> mute, and cycle Beat 1 (&) from normal -> accent
    await user.click(beat1Btn);
    expect(within(accentsCard).getByRole('button', { name: 'Beat 1 (1): mute' })).toBeInTheDocument();
    await user.click(beat1AndBtn);
    expect(within(accentsCard).getByRole('button', { name: 'Beat 1 (&): accent' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Beat flasher pad 1 updates its label to MUTE
    expect(screen.getByTestId('metronome-beat-flasher')).toHaveTextContent('MUTE');

    // Start metronome at 240 BPM (1/8 step = 0.125s): Beat 1 (muted) fires NO oscillator; Beat 1 '&' (accented) fires 1200 Hz!
    const bpmInput = screen.getByLabelText('Metronome BPM');
    await user.clear(bpmInput);
    await user.type(bpmInput, '240');

    await user.click(screen.getByRole('button', { name: /Start Metronome/i }));
    expect(createdOscillators.length).toBe(0);

    act(() => {
      contexts[0].currentTime = 0.12;
    });
    await waitFor(() => expect(createdOscillators.length).toBeGreaterThanOrEqual(1));
    expect(createdOscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(
      1200,
      expect.any(Number),
    );

    // 2 & 4 preset accents beats 2 & 4 cleanly
    await user.click(within(accentsCard).getByRole('button', { name: '2 & 4' }));
    expect(within(accentsCard).getByRole('button', { name: 'Beat 2 (2): accent' })).toBeInTheDocument();
    expect(within(accentsCard).getByRole('button', { name: 'Beat 4 (4): accent' })).toBeInTheDocument();

    // Switching 1/8 -> 1/16 preserves Beat 2 & Beat 4 accents
    await user.click(screen.getByRole('button', { name: '1/16' }));
    expect(within(accentsCard).getByRole('button', { name: 'Beat 2 (2): accent' })).toBeInTheDocument();
    expect(within(accentsCard).getByRole('button', { name: 'Beat 4 (4): accent' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Stop Metronome/i }));
  });

  // @rule F2-R2
  it('supports multi-meter switching (3/4, 6/8, 5/4, 7/8, 12/8), meter-aware accent presets, and 3/4 bar-accurate Gap Click + Auto-Ladder', async () => {
    const user = userEvent.setup();
    const { createdOscillators, contexts } = installFakeAudioContext();
    const repo = makeRepo('multi-meter-metro');
    render(<App repository={repo} />);
    await openMetronomeTab(user);

    const meterGroup = screen.getByTestId('metronome-meter-selector');
    const flasher = screen.getByTestId('metronome-beat-flasher');
    const navMetro = screen.getByTestId('nav-metronome-bar');
    const accentsCard = screen.getByTestId('metronome-accent-pattern');

    // Switch to 6/8 -> 6 beat pads, 6 nav dots, subdivision defaults to 1/8, preset "1 & 4" available
    await user.click(within(meterGroup).getByRole('button', { name: '6/8' }));
    expect(flasher).toHaveAttribute('data-beats', '6');
    expect(within(navMetro).getByTestId('nav-metronome-meter')).toHaveTextContent('6/8');
    expect(within(navMetro).getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '6');
    expect(screen.getByRole('button', { name: '1/8' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(accentsCard).getByRole('button', { name: '1 & 4' }));
    expect(within(accentsCard).getByRole('button', { name: 'Beat 4 (4): accent' })).toBeInTheDocument();

    // Switch to 7/8 -> 7 beat pads & 2+2+3 preset
    await user.click(within(meterGroup).getByRole('button', { name: '7/8' }));
    expect(flasher).toHaveAttribute('data-beats', '7');
    expect(within(navMetro).getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '7');
    await user.click(within(accentsCard).getByRole('button', { name: '2+2+3 (1, 3, 5)' }));
    expect(within(accentsCard).getByRole('button', { name: 'Beat 5 (5): accent' })).toBeInTheDocument();

    // Switch to 12/8 -> 4 compound pads (keeps nav bar compact), 1/4. & 1/8 & 1/16 subdivisions, All 4 pulses preset
    await user.click(within(meterGroup).getByRole('button', { name: '12/8' }));
    expect(flasher).toHaveAttribute('data-beats', '4');
    expect(within(navMetro).getByTestId('nav-metronome-meter')).toHaveTextContent('12/8');
    expect(within(navMetro).getByTestId('nav-metronome-pulse')).toHaveAttribute('data-beats', '4');
    expect(screen.getByRole('button', { name: '1/4.' })).toBeInTheDocument();
    await user.click(within(accentsCard).getByRole('button', { name: 'All 4 pulses' }));
    expect(within(accentsCard).getByRole('button', { name: 'Beat 4 (10): accent' })).toBeInTheDocument();

    // Switch to 3/4 at 240 BPM (0.25s/beat -> 0.75s/bar!) with 1/4 + Gap Click (1 ON / 1 MUTE) + Auto-Ladder (+10 every 1 bar)
    await user.click(within(meterGroup).getByRole('button', { name: '3/4' }));
    expect(flasher).toHaveAttribute('data-beats', '3');
    await user.click(screen.getByRole('button', { name: '1/4' }));

    const bpmInput = screen.getByRole('spinbutton', { name: 'Metronome BPM' });
    await user.clear(bpmInput);
    await user.type(bpmInput, '240{Enter}');
    await user.click(screen.getByRole('button', { name: /Gap Click Off/i }));
    const barsOnInput = screen.getByRole('spinbutton', { name: 'Gap Click bars on' });
    await user.clear(barsOnInput);
    await user.type(barsOnInput, '1{Enter}');
    await user.click(screen.getByRole('button', { name: /Auto-Ladder Off/i }));
    const stepInput = screen.getByRole('spinbutton', { name: 'Auto-Ladder step BPM' });
    await user.clear(stepInput);
    await user.type(stepInput, '10{Enter}');
    const everyInput = screen.getByRole('spinbutton', { name: 'Auto-Ladder every N bars' });
    await user.clear(everyInput);
    await user.type(everyInput, '1{Enter}');
    const capInput = screen.getByRole('spinbutton', { name: 'Auto-Ladder cap BPM' });
    await user.clear(capInput);
    await user.type(capInput, '260{Enter}');

    await user.click(screen.getByRole('button', { name: /Start Metronome/i }));
    const ctx = contexts[0];
    // 3 beats at 240 BPM = 0.75s -> entering Bar 2 (muted) after ONLY 3 clicks!
    for (const t of [0.25, 0.5, 0.8]) {
      await act(async () => {
        ctx.currentTime = t;
        await new Promise((r) => setTimeout(r, 40));
      });
    }
    await waitFor(() => {
      expect(screen.getByTestId('gap-muted-badge')).toHaveTextContent('MUTED BAR (GAP)');
    });
    expect(screen.getByTestId('metronome-bpm-readout')).toHaveTextContent('250');
    expect(createdOscillators.length).toBe(3);

    await user.click(screen.getByRole('button', { name: /Stop Metronome/i }));
  });
});
