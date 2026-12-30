export type ScanSoundTone = "allowed" | "warning" | "denied";

interface AudioContextConstructor {
  new (): AudioContext;
}

let cachedContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    (window as unknown as { AudioContext?: AudioContextConstructor; webkitAudioContext?: AudioContextConstructor })
      .AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!Ctor) return null;
  if (!cachedContext) {
    try {
      cachedContext = new Ctor();
    } catch {
      return null;
    }
  }
  if (cachedContext.state === "suspended") {
    void cachedContext.resume().catch(() => {
      // Autoplay policies may block resume until next gesture
    });
  }
  return cachedContext;
}

function scheduleBeep(
  ctx: AudioContext,
  frequency: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = "sine",
): void {
  const startAt = ctx.currentTime + startOffsetSec;
  const endAt = startAt + durationSec;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(endAt + 0.01);
}

/**
 * Synthesize a lightweight offline-ready audio chime for QR scan outcomes.
 * Safely no-ops in SSR, tests without Web Audio, or restricted autoplay contexts.
 */
export function playScanSound(tone: ScanSoundTone): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (tone === "allowed") {
      scheduleBeep(ctx, 880, 0, 0.09, 0.12, "sine");
      scheduleBeep(ctx, 1175, 0.085, 0.14, 0.12, "sine");
    } else if (tone === "warning") {
      scheduleBeep(ctx, 440, 0, 0.09, 0.1, "triangle");
      scheduleBeep(ctx, 440, 0.13, 0.11, 0.1, "triangle");
    } else {
      scheduleBeep(ctx, 260, 0, 0.12, 0.11, "sawtooth");
      scheduleBeep(ctx, 185, 0.11, 0.16, 0.09, "sawtooth");
    }
  } catch {
    // Never interrupt scanning if audio synthesis fails
  }
}
