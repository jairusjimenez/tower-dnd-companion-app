const MUTE_KEY = 'tower-vtt-chest-muted';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!sharedAudioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function isChestAudioMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setChestAudioMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  peakGain: number,
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playChestTensionClick(): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 185, 0, 0.055, 'triangle', 0.09);
    playTone(ctx, 260, 0.02, 0.045, 'square', 0.04);
  } catch {
    // ignore audio errors
  }
}

const TIER_CHORDS: Record<string, number[]> = {
  Common: [523.25, 783.99],
  Uncommon: [587.33, 739.99, 880.0],
  Rare: [659.25, 830.61, 987.77, 1318.51],
  Epic: [698.46, 880.0, 1046.5, 1318.51, 1396.91],
  Legendary: [783.99, 987.77, 1174.66, 1479.98, 1567.98, 1975.53],
  Mythic: [880.0, 1108.73, 1318.51, 1661.22, 1760.0, 2217.46, 2637.02],
};

export function playChestBurstFanfare(tier = 'Common'): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    // Metallic latch pop + warm bass impact for higher tiers
    playTone(ctx, 320, 0, 0.07, 'triangle', 0.11);
    const notes = TIER_CHORDS[tier] || TIER_CHORDS.Common;
    if (notes.length >= 4) {
      playTone(ctx, 110, 0.02, 0.35, 'sine', 0.14);
    }
    notes.forEach((freq, idx) => {
      const delay = 0.04 + idx * 0.065;
      playTone(ctx, freq, delay, 0.38, idx % 2 === 0 ? 'triangle' : 'sine', 0.085);
    });
  } catch {
    // ignore audio errors
  }
}

export function playDiceRollSfx(): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    [220, 295, 250, 340].forEach((freq, idx) => {
      playTone(ctx, freq, idx * 0.055, 0.045, 'triangle', 0.06);
    });
  } catch {
    // ignore
  }
}

export function playCombatHitSfx(isCrit = false): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, isCrit ? 110 : 145, 0, 0.14, 'sawtooth', isCrit ? 0.12 : 0.085);
    playTone(ctx, isCrit ? 520 : 280, 0.02, 0.09, 'triangle', 0.08);
    if (isCrit) {
      playTone(ctx, 880, 0.06, 0.24, 'triangle', 0.09);
      playTone(ctx, 1318.51, 0.11, 0.3, 'sine', 0.08);
    }
  } catch {
    // ignore
  }
}

export function playCombatMissSfx(): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 210, 0, 0.08, 'sine', 0.05);
    playTone(ctx, 155, 0.05, 0.1, 'sine', 0.045);
  } catch {
    // ignore
  }
}

export function playLevelUpSfx(): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, idx) => {
      playTone(ctx, freq, idx * 0.075, 0.34, idx % 2 === 0 ? 'triangle' : 'sine', 0.09);
    });
  } catch {
    // ignore
  }
}

export function playJobAwakenSfx(): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 146.83, 0, 0.45, 'sine', 0.11);
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((freq, idx) => {
      playTone(ctx, freq, 0.04 + idx * 0.07, 0.42, 'triangle', 0.085);
    });
  } catch {
    // ignore
  }
}

export function playGachaTickSfx(): void {
  if (isChestAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 640, 0, 0.03, 'triangle', 0.045);
  } catch {
    // ignore
  }
}
