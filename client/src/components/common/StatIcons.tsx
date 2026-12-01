import React from 'react';

export interface StatTheme {
  label: string;
  color: string;
  glow: string;
  bg: string;
}

export const STAT_THEMES: Record<string, StatTheme> = {
  STR: {
    label: 'Strength',
    color: '#f87171',
    glow: 'rgba(248, 113, 113, 0.34)',
    bg: 'rgba(127, 29, 29, 0.24)',
  },
  AGI: {
    label: 'Agility',
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.34)',
    bg: 'rgba(6, 78, 59, 0.24)',
  },
  VIT: {
    label: 'Vitality',
    color: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.34)',
    bg: 'rgba(120, 53, 15, 0.24)',
  },
  INT: {
    label: 'Intelligence',
    color: '#60a5fa',
    glow: 'rgba(96, 165, 250, 0.34)',
    bg: 'rgba(30, 58, 138, 0.26)',
  },
  PER: {
    label: 'Perception',
    color: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.34)',
    bg: 'rgba(8, 51, 68, 0.28)',
  },
  LUCK: {
    label: 'Luck',
    color: '#c084fc',
    glow: 'rgba(192, 132, 252, 0.36)',
    bg: 'rgba(88, 28, 135, 0.26)',
  },
};

export function getStatTheme(statKey?: string): StatTheme {
  const key = String(statKey || '').trim().toUpperCase();
  return (
    STAT_THEMES[key] || {
      label: key || 'Stat',
      color: '#38bdf8',
      glow: 'rgba(56, 189, 248, 0.32)',
      bg: 'rgba(15, 23, 42, 0.35)',
    }
  );
}

export const COMBAT_STAT_THEMES: Record<'AC' | 'DR' | 'MOVE', { color: string; glow: string }> = {
  AC: { color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.3)' },
  DR: { color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.3)' },
  MOVE: { color: '#34d399', glow: 'rgba(52, 211, 153, 0.3)' },
};

export const PASSIVE_TIER_THEMES: Record<string, { color: string; glow: string }> = {
  Normal: { color: '#94a3b8', glow: 'rgba(148, 163, 184, 0.24)' },
  Advanced: { color: '#34d399', glow: 'rgba(52, 211, 153, 0.3)' },
  Rare: { color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.34)' },
  'Super Rare': { color: '#a78bfa', glow: 'rgba(167, 139, 250, 0.36)' },
  'Super Super Rare': { color: '#f472b6', glow: 'rgba(244, 114, 182, 0.38)' },
  Legendary: { color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.42)' },
  Mythic: { color: '#f87171', glow: 'rgba(248, 113, 113, 0.44)' },
};

export function getPassiveTierTheme(tier?: string): { color: string; glow: string } {
  return PASSIVE_TIER_THEMES[String(tier || 'Normal')] || PASSIVE_TIER_THEMES.Normal;
}

export function StatSigilSvg({ statKey, size = 34 }: { statKey: string; size?: number }) {
  const key = String(statKey || '').toUpperCase();
  const uid = `st-${key.toLowerCase()}`;

  if (key === 'STR') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-blade`} x1="10" y1="6" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fecaca" />
            <stop offset="48%" stopColor="#f87171" />
            <stop offset="100%" stopColor="#991b1b" />
          </linearGradient>
        </defs>
        <path d="M37 7L41 11L23 30L18 25L37 7Z" fill={`url(#${uid}-blade)`} stroke="#fee2e2" strokeWidth="1.2" />
        <path d="M15 22L26 33" stroke="#fbbf24" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M18 30L10 38" stroke="#fca5a5" strokeWidth="3.4" strokeLinecap="round" />
        <circle cx="9.5" cy="38.5" r="2.6" fill="#fbbf24" stroke="#7f1d1d" strokeWidth="1" />
      </svg>
    );
  }

  if (key === 'AGI') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-g`} x1="8" y1="10" x2="40" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#d1fae5" />
            <stop offset="50%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#047857" />
          </linearGradient>
        </defs>
        <path d="M10 17C18 12 28 12 37 15C30 18 24 21 16 23" fill={`url(#${uid}-g)`} stroke="#a7f3d0" strokeWidth="1.2" />
        <path d="M27 10L16 24H25L20 39L35 21H26L27 10Z" fill={`url(#${uid}-g)`} stroke="#ecfdf5" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M9 31H17" stroke="#6ee7b7" strokeWidth="2.2" strokeLinecap="round" opacity="0.8" />
      </svg>
    );
  }

  if (key === 'VIT') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-g`} x1="12" y1="8" x2="36" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef3c7" />
            <stop offset="45%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>
        <path
          d="M24 41C24 41 10 31.5 10 19.5C10 14.3 14.1 10.5 19 10.5C21.8 10.5 24 12.2 24 14.2C24 12.2 26.2 10.5 29 10.5C33.9 10.5 38 14.3 38 19.5C38 31.5 24 41 24 41Z"
          fill={`url(#${uid}-g)`}
          stroke="#fef3c7"
          strokeWidth="1.4"
        />
        <path d="M24 19V29M19 24H29" stroke="#451a03" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
      </svg>
    );
  }

  if (key === 'INT') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={`${uid}-g`} cx="45%" cy="35%" r="60%">
            <stop offset="0%" stopColor="#eff6ff" />
            <stop offset="45%" stopColor="#60a5fa" />
            <stop offset="100%" stopColor="#1d4ed8" />
          </radialGradient>
        </defs>
        <polygon points="24,6 37,18 32,39 16,39 11,18" fill={`url(#${uid}-g)`} stroke="#bfdbfe" strokeWidth="1.4" />
        <polygon points="24,11 31,20 24,33 17,20" fill="#dbeafe" opacity="0.45" />
        <path d="M24 15L26 21L32 23L26 25L24 31L22 25L16 23L22 21Z" fill="#eff6ff" />
      </svg>
    );
  }

  if (key === 'PER') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={`${uid}-g`} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#ecfeff" />
            <stop offset="50%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#0e7490" />
          </radialGradient>
        </defs>
        <path
          d="M7 24C11.5 15.5 17.5 12 24 12C30.5 12 36.5 15.5 41 24C36.5 32.5 30.5 36 24 36C17.5 36 11.5 32.5 7 24Z"
          fill="#082f49"
          stroke="#67e8f9"
          strokeWidth="1.6"
        />
        <circle cx="24" cy="24" r="7.5" fill={`url(#${uid}-g)`} />
        <circle cx="24" cy="24" r="3" fill="#083344" />
        <circle cx="26.2" cy="21.5" r="1.4" fill="#ffffff" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`${uid}-g`} cx="45%" cy="38%" r="60%">
          <stop offset="0%" stopColor="#faf5ff" />
          <stop offset="45%" stopColor="#c084fc" />
          <stop offset="100%" stopColor="#6b21a8" />
        </radialGradient>
      </defs>
      <path
        d="M24 6L28.5 19.5L42 24L28.5 28.5L24 42L19.5 28.5L6 24L19.5 19.5L24 6Z"
        fill={`url(#${uid}-g)`}
        stroke="#f3e8ff"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="24" r="3.5" fill="#fdf4ff" />
    </svg>
  );
}

export function CombatStatSvg({ kind, size = 26 }: { kind: 'AC' | 'DR' | 'MOVE'; size?: number }) {
  if (kind === 'AC') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="cbt-ac-g" x1="8" y1="4" x2="28" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#bae6fd" />
            <stop offset="50%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#0369a1" />
          </linearGradient>
        </defs>
        <path d="M18 4L29 8.5V17.5C29 24.5 24 29.8 18 32.5C12 29.8 7 24.5 7 17.5V8.5L18 4Z" fill="url(#cbt-ac-g)" stroke="#e0f2fe" strokeWidth="1.3" />
        <path d="M18 8V28" stroke="#0c4a6e" strokeWidth="1.6" opacity="0.55" />
      </svg>
    );
  }

  if (kind === 'DR') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="cbt-dr-g" x1="8" y1="4" x2="28" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef3c7" />
            <stop offset="50%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>
        <path d="M18 4L29 8.5V17.5C29 24.5 24 29.8 18 32.5C12 29.8 7 24.5 7 17.5V8.5L18 4Z" fill="url(#cbt-dr-g)" stroke="#fef9c3" strokeWidth="1.3" />
        <path d="M13.5 18L16.5 21L23 14.5" stroke="#451a03" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="cbt-mv-g" x1="8" y1="6" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#d1fae5" />
          <stop offset="50%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
      </defs>
      <path d="M13 8H21V20L28 22.5C29.5 23 30 25 28.5 26.5H10V18L13 8Z" fill="url(#cbt-mv-g)" stroke="#ecfdf5" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M7 14C10 12.5 13 13 16 14.5M8 18C10.5 17 12.5 17.2 14.5 18.2" stroke="#a7f3d0" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function PassiveSigilSvg({ tier, size = 36 }: { tier?: string; size?: number }) {
  const theme = getPassiveTierTheme(tier);
  const uid = `pas-${String(tier || 'normal').replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`${uid}-bg`} cx="45%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
          <stop offset="45%" stopColor={theme.color} />
          <stop offset="100%" stopColor="#0f172a" />
        </radialGradient>
      </defs>
      <polygon
        points="24,5 39,14 39,34 24,43 9,34 9,14"
        fill={`url(#${uid}-bg)`}
        stroke={theme.color}
        strokeWidth="1.8"
      />
      <polygon points="24,11 33,16.5 33,31.5 24,37 15,31.5 15,16.5" fill="rgba(15, 23, 42, 0.42)" stroke="#f8fafc" strokeOpacity="0.45" strokeWidth="1" />
      <path d="M24 14L26.8 21.2L34 24L26.8 26.8L24 34L21.2 26.8L14 24L21.2 21.2Z" fill="#f8fafc" />
    </svg>
  );
}
