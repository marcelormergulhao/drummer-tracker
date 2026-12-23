/** Embedded YouTube video deck with speed presets, A-B looping, Mark Start/End, 1-tap section Listen handle, and offline/blocked fallback. */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Link2,
  Repeat,
  Scissors,
  Sparkles,
  WifiOff,
  Youtube,
} from 'lucide-react';
import type { Section, Song } from '../domain/types';
import {
  formatSeconds,
  normalizeYouTubeUrl,
  parseYouTubeVideoId,
  sanitizeHttpUrl,
} from '../domain/songStudio';
import { claimAudioSource, releaseAudioSource } from '../audio/playbackCoordinator';

interface YTPlayerInstance {
  destroy(): void;
  setPlaybackRate(rate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
  getVideoData?: () => { title?: string; video_id?: string };
}

interface YTPlayerConstructor {
  new (
    element: HTMLElement,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    },
  ): YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: { Player?: YTPlayerConstructor };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const SPEED_PRESETS = [0.5, 0.75, 1.0] as const;

let ytApiPromise: Promise<YTPlayerConstructor> | null = null;

function loadYouTubeIframeApi(): Promise<YTPlayerConstructor> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube API requires a browser environment'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT.Player);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTPlayerConstructor>((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      if (window.YT?.Player) {
        resolve(window.YT.Player);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API loaded without Player constructor'));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        script.remove();
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export interface YouTubePlayerHandle {
  listenToSection: (startSec: number, endSec?: number) => boolean;
}

interface YouTubePlayerProps {
  song: Song;
  selectedSection: Section | null;
  isOnline: boolean;
  controlRef?: Ref<YouTubePlayerHandle>;
  onPlayerReadyChange?: (ready: boolean) => void;
  onSwapYoutubeUrl: (nextUrl: string | undefined) => Promise<void> | void;
  onSyncTitle: (title: string) => Promise<void> | void;
  onMarkStart: (seconds: number) => Promise<void> | void;
  onMarkEnd: (seconds: number) => Promise<void> | void;
  onDurationDetected?: (seconds: number) => void;
}

export function YouTubePlayer({
  song,
  selectedSection,
  isOnline,
  controlRef,
  onPlayerReadyChange,
  onSwapYoutubeUrl,
  onSyncTitle,
  onMarkStart,
  onMarkEnd,
  onDurationDetected,
}: YouTubePlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const skipInitialLoopSeekRef = useRef(false);
  const seekGraceUntilRef = useRef(0);
  const onDurationRef = useRef(onDurationDetected);
  onDurationRef.current = onDurationDetected;
  const onReadyChangeRef = useRef(onPlayerReadyChange);
  onReadyChangeRef.current = onPlayerReadyChange;

  const videoId = parseYouTubeVideoId(song.youtubeUrl);

  const [playerReady, setPlayerReady] = useState(false);
  const [embedError, setEmbedError] = useState<{ videoId: string; code: number } | null>(null);
  const [apiFailedForVideo, setApiFailedForVideo] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [loopActive, setLoopActive] = useState(false);
  const [detectedTitle, setDetectedTitle] = useState<string | null>(null);
  const [swapUrlInput, setSwapUrlInput] = useState(song.youtubeUrl ?? '');
  const [swapError, setSwapError] = useState<string | null>(null);

  useEffect(() => {
    setSwapUrlInput(song.youtubeUrl ?? '');
    setSwapError(null);
  }, [song.id, song.youtubeUrl]);

  const activeEmbedError = embedError && embedError.videoId === videoId ? embedError.code : null;
  const activeApiFailed = apiFailedForVideo !== null && apiFailedForVideo === videoId;
  const canEmbed = isOnline && Boolean(videoId) && activeEmbedError === null && !activeApiFailed;

  // Reset per-video player UI state when video or connectivity changes
  useEffect(() => {
    setPlayerReady(false);
    setPlaybackRate(1.0);
    setDetectedTitle(null);
    setLoopActive(false);
    if (isOnline) {
      setApiFailedForVideo(null);
    }
  }, [videoId, isOnline]);

  const pauseForCoordinator = useCallback(() => {
    setLoopActive(false);
    try {
      playerRef.current?.pauseVideo?.();
    } catch {
      // Ignore pause errors on partially torn-down YouTube iframes.
    }
    releaseAudioSource('youtube', pauseForCoordinator);
  }, []);

  useEffect(() => {
    onReadyChangeRef.current?.(canEmbed && playerReady);
  }, [canEmbed, playerReady]);

  useEffect(
    () => () => {
      onReadyChangeRef.current?.(false);
    },
    [],
  );

  useImperativeHandle(
    controlRef,
    () => ({
      listenToSection(startSec: number, endSec?: number): boolean {
        const player = playerRef.current;
        if (!canEmbed || !playerReady || !player) return false;
        if (!Number.isFinite(startSec) || startSec < 0) return false;

        claimAudioSource('youtube', pauseForCoordinator);
        try {
          player.seekTo(startSec, true);
          player.playVideo();
        } catch {
          releaseAudioSource('youtube', pauseForCoordinator);
          setLoopActive(false);
          return false;
        }
        const shouldLoop = endSec !== undefined && endSec > startSec;
        if (shouldLoop) {
          skipInitialLoopSeekRef.current = true;
          seekGraceUntilRef.current = Date.now() + 1200;
        } else {
          skipInitialLoopSeekRef.current = false;
          seekGraceUntilRef.current = 0;
        }
        setLoopActive(shouldLoop);
        return true;
      },
    }),
    [canEmbed, playerReady, pauseForCoordinator],
  );

  useEffect(() => {
    if (!canEmbed || !videoId) return;

    let cancelled = false;
    let createdPlayer: YTPlayerInstance | null = null;
    const currentVideoId = videoId;

    async function mountPlayer() {
      try {
        const PlayerCtor = await loadYouTubeIframeApi();
        if (cancelled || !hostRef.current) return;

        hostRef.current.innerHTML = '';
        const targetDiv = document.createElement('div');
        hostRef.current.appendChild(targetDiv);

        createdPlayer = new PlayerCtor(targetDiv, {
          videoId: currentVideoId,
          width: '100%',
          height: '100%',
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: ({ target }) => {
              if (cancelled) return;
              playerRef.current = target;
              setPlayerReady(true);
              const duration = target.getDuration?.();
              if (typeof duration === 'number' && duration > 0) {
                onDurationRef.current?.(Math.floor(duration));
              }
              const ytTitle = target.getVideoData?.()?.title?.trim();
              if (ytTitle) {
                setDetectedTitle(ytTitle);
              }
            },
            onStateChange: ({ data }) => {
              if (cancelled) return;
              if (data === 1) {
                claimAudioSource('youtube', pauseForCoordinator);
              } else if (data === 0 || data === 2 || data === -1) {
                releaseAudioSource('youtube', pauseForCoordinator);
              }
            },
            onError: ({ data }) => {
              if (cancelled) return;
              releaseAudioSource('youtube', pauseForCoordinator);
              setEmbedError({ videoId: currentVideoId, code: data });
              setPlayerReady(false);
              setLoopActive(false);
            },
          },
        });
        playerRef.current = createdPlayer;
      } catch {
        if (!cancelled) {
          setApiFailedForVideo(currentVideoId);
          setPlayerReady(false);
        }
      }
    }

    void mountPlayer();

    return () => {
      cancelled = true;
      releaseAudioSource('youtube', pauseForCoordinator);
      setPlayerReady(false);
      if (createdPlayer) {
        try {
          createdPlayer.destroy();
        } catch {
          // Ignore destroy errors from partially initialized YouTube iframes.
        }
      }
      if (playerRef.current === createdPlayer) {
        playerRef.current = null;
      }
    };
  }, [canEmbed, videoId, pauseForCoordinator]);

  const loopStart = selectedSection?.startSec;
  const loopEnd = selectedSection?.endSec;
  const canLoop =
    playerReady &&
    loopStart !== undefined &&
    loopEnd !== undefined &&
    loopEnd > loopStart;

  // Turn off loop automatically if the selected section lacks a valid A-B range
  useEffect(() => {
    if (!canLoop && loopActive) {
      setLoopActive(false);
    }
  }, [canLoop, loopActive]);

  useEffect(() => {
    if (!loopActive || !canLoop || loopStart === undefined || loopEnd === undefined) return;

    const player = playerRef.current;
    if (!player) return;

    const skipInitialSeek = skipInitialLoopSeekRef.current;
    skipInitialLoopSeekRef.current = false;

    if (!skipInitialSeek) {
      const now = player.getCurrentTime?.();
      if (typeof now === 'number' && (now < loopStart || now >= loopEnd)) {
        player.seekTo(loopStart, true);
      }
    }

    const timer = window.setInterval(() => {
      const current = playerRef.current?.getCurrentTime?.();
      if (typeof current !== 'number') return;
      if (current >= loopStart - 0.5 && current < loopEnd) {
        seekGraceUntilRef.current = 0;
        return;
      }
      if (
        current >= loopEnd ||
        (current < loopStart - 0.5 && Date.now() >= seekGraceUntilRef.current)
      ) {
        seekGraceUntilRef.current = Date.now() + 1200;
        playerRef.current?.seekTo(loopStart, true);
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [loopActive, canLoop, loopStart, loopEnd]);

  function handleSpeedChange(rate: number) {
    setPlaybackRate(rate);
    playerRef.current?.setPlaybackRate?.(rate);
  }

  function handleMarkStart() {
    const current = playerRef.current?.getCurrentTime?.();
    if (typeof current === 'number' && Number.isFinite(current)) {
      void onMarkStart(Math.max(0, Math.floor(current)));
    }
  }

  function handleMarkEnd() {
    const current = playerRef.current?.getCurrentTime?.();
    if (typeof current === 'number' && Number.isFinite(current)) {
      void onMarkEnd(Math.max(0, Math.floor(current)));
    }
  }

  async function handleSwapSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = swapUrlInput.trim();
    if (!trimmed) {
      setSwapError(null);
      await onSwapYoutubeUrl(undefined);
      return;
    }
    const safe = normalizeYouTubeUrl(trimmed);
    if (!safe) {
      setSwapError('Enter a valid http(s) YouTube URL.');
      return;
    }
    setSwapError(null);
    await onSwapYoutubeUrl(safe);
  }

  const youtubeExternalHref =
    sanitizeHttpUrl(song.youtubeUrl) ??
    (videoId ? `https://www.youtube.com/watch?v=${videoId}` : undefined);

  const externalHandoffs: { label: string; href: string }[] = [];
  if (youtubeExternalHref) {
    externalHandoffs.push({ label: 'Open in YouTube', href: youtubeExternalHref });
  }
  const songsterrHref = sanitizeHttpUrl(song.externalLinks.songsterr);
  if (songsterrHref) externalHandoffs.push({ label: 'Songsterr', href: songsterrHref });
  const moisesHref = sanitizeHttpUrl(song.externalLinks.moises);
  if (moisesHref) externalHandoffs.push({ label: 'Moises', href: moisesHref });
  const soundsliceHref = sanitizeHttpUrl(song.externalLinks.soundslice);
  if (soundsliceHref) externalHandoffs.push({ label: 'Soundslice', href: soundsliceHref });
  const grooveScribeHref = sanitizeHttpUrl(song.externalLinks.grooveScribe);
  if (grooveScribeHref) externalHandoffs.push({ label: 'Groove Scribe', href: grooveScribeHref });

  const fallbackReason = !isOnline
    ? {
        icon: WifiOff,
        title: 'Offline Mode — YouTube unavailable',
        detail:
          'Your sections, timestamps, Hotspots, and technique tags remain 100% editable offline.',
      }
    : activeEmbedError === 101 || activeEmbedError === 150
      ? {
          icon: AlertTriangle,
          title: `Embedding blocked by video owner (Error ${activeEmbedError})`,
          detail:
            'Open the track in YouTube/Moises/Songsterr below, or swap in an embeddable drum cover URL.',
        }
      : activeEmbedError !== null || activeApiFailed
        ? {
            icon: AlertTriangle,
            title:
              activeEmbedError !== null
                ? `YouTube player unavailable (Error ${activeEmbedError})`
                : 'Could not load YouTube IFrame API',
            detail:
              'Use the 1-tap external links below or paste another YouTube URL to retry.',
          }
        : {
            icon: Youtube,
            title: 'No YouTube video linked',
            detail:
              'Optional: paste any YouTube song or drum-cover link below for speed presets, A–B looping, and live Mark Start/End.',
          };

  const FallbackIcon = fallbackReason.icon;

  return (
    <section className="studio-card player-card" aria-label="YouTube Video Deck">
      {canEmbed ? (
        <>
          <div className="video-stage">
            <div ref={hostRef} className="video-host" />
            {!playerReady && (
              <div className="video-loading-overlay">Loading YouTube player…</div>
            )}
          </div>

          <div className="player-toolbar">
            <div className="control-cluster" role="group" aria-label="Playback speed">
              {SPEED_PRESETS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  className={`pill-btn ${playbackRate === rate ? 'is-active' : ''}`}
                  aria-pressed={playbackRate === rate}
                  disabled={!playerReady}
                  onClick={() => handleSpeedChange(rate)}
                >
                  {rate === 1 ? '1.0x' : `${rate}x`}
                </button>
              ))}
            </div>

            <div className="control-cluster">
              <button
                type="button"
                className={`pill-btn ${loopActive ? 'is-active' : ''}`}
                aria-pressed={loopActive}
                disabled={!canLoop}
                title={
                  canLoop
                    ? `Loop ${formatSeconds(loopStart)} – ${formatSeconds(loopEnd)}`
                    : 'Select a section with valid Start and End times to enable A–B Loop'
                }
                onClick={() => setLoopActive((prev) => !prev)}
              >
                <Repeat size={16} aria-hidden="true" />
                <span>A–B Loop</span>
              </button>

              <button
                type="button"
                className="pill-btn"
                disabled={!playerReady || !selectedSection}
                onClick={handleMarkStart}
              >
                <Scissors size={16} aria-hidden="true" />
                <span>Mark Start</span>
              </button>

              <button
                type="button"
                className="pill-btn"
                disabled={!playerReady || !selectedSection}
                onClick={handleMarkEnd}
              >
                <Scissors size={16} aria-hidden="true" />
                <span>Mark End</span>
              </button>
            </div>
          </div>

          {detectedTitle && detectedTitle !== song.title && (
            <div className="sync-title-bar">
              <span className="muted-inline">YouTube title: {detectedTitle}</span>
              <button
                type="button"
                className="btn-secondary btn-compact"
                onClick={() => void onSyncTitle(detectedTitle)}
              >
                <Sparkles size={15} aria-hidden="true" />
                Sync Title
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="player-fallback">
          <div className="fallback-header">
            <span className="fallback-icon" aria-hidden="true">
              <FallbackIcon size={22} />
            </span>
            <div>
              <h3>{fallbackReason.title}</h3>
              <p className="muted-text">{fallbackReason.detail}</p>
            </div>
          </div>
        </div>
      )}

      {externalHandoffs.length > 0 && (
        <div className="handoff-row" aria-label="External links">
          {externalHandoffs.map((item) => (
            <a
              key={item.label}
              className="link-pill"
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{item.label}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          ))}
        </div>
      )}

      <form className="swap-url-form" onSubmit={(e) => void handleSwapSubmit(e)} noValidate>
        <div className="swap-url-input-wrap">
          <Link2 size={16} aria-hidden="true" className="swap-url-icon" />
          <input
            type="url"
            className="text-input swap-url-input"
            aria-label="Swap YouTube URL"
            placeholder="Paste YouTube or drum-cover URL…"
            value={swapUrlInput}
            onChange={(e) => setSwapUrlInput(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-secondary">
          Apply URL
        </button>
      </form>
      {swapError && (
        <p className="field-hint is-warn" role="alert">
          {swapError}
        </p>
      )}
    </section>
  );
}
