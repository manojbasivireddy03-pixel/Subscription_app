type AudioContextCtor = typeof AudioContext;

let audio: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (audio) return audio;
  const Ctor: AudioContextCtor | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audio = new Ctor();
  } catch {
    audio = null;
  }
  return audio;
}

/**
 * Browsers only let a page make sound after the user has touched it. Call once at start-up:
 * the first tap anywhere unlocks audio so a later job offer can beep on its own.
 */
export function primeAlerts(): () => void {
  const unlock = () => {
    const ctx = audioContext();
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => undefined);
  };
  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  return () => window.removeEventListener('pointerdown', unlock);
}

/** Two short rising tones, synthesised: no audio files to ship or cache. */
function beep(): void {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running') return;
  const start = ctx.currentTime;
  const tones: Array<[frequency: number, offset: number]> = [
    [880, 0],
    [1174.66, 0.18],
  ];
  for (const [frequency, offset] of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start + offset);
    osc.stop(start + offset + 0.18);
  }
}

/** Get the technician's attention for a new job offer. Silent where the phone forbids it. */
export function alertNewOffer(): void {
  try {
    if ('vibrate' in navigator) navigator.vibrate([180, 90, 180]);
  } catch {
    /* vibration blocked: carry on */
  }
  try {
    beep();
  } catch {
    /* audio blocked: carry on */
  }
}
