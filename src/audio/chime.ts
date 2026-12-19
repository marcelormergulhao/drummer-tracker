type AudioContextCtor = typeof AudioContext;

let sharedChimeCtx: AudioContext | null = null;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function scheduleTwoNoteChime(ctx: AudioContext) {
  const now = ctx.currentTime;
  const notes = [
    { freq: 880, offset: 0, duration: 0.28 },
    { freq: 1174.66, offset: 0.14, duration: 0.42 },
  ];

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startAt = now + note.offset;
    const endAt = startAt + note.duration;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(0.12, startAt + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Ignore teardown disconnect errors
      }
    };
    osc.start(startAt);
    osc.stop(endAt + 0.02);
  }
}

export function playSoftChime(): void {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return;

  try {
    if (!sharedChimeCtx || sharedChimeCtx.state === 'closed') {
      sharedChimeCtx = new Ctor();
    }
    const ctx = sharedChimeCtx;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void Promise.resolve(ctx.resume()).then(
        () => {
          try {
            scheduleTwoNoteChime(ctx);
          } catch {
            // Never throw from optional completion chime
          }
        },
        () => {
          // Ignore autoplay/resume rejection silently
        },
      );
      return;
    }
    scheduleTwoNoteChime(ctx);
  } catch {
    // Never throw when Web Audio is unavailable or blocked
  }
}

export function resetChimeAudioContextForTests(): void {
  if (sharedChimeCtx && typeof sharedChimeCtx.close === 'function') {
    void Promise.resolve(sharedChimeCtx.close()).catch(() => {});
  }
  sharedChimeCtx = null;
}
