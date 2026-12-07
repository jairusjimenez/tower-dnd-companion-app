import type { SettlementBuildingType } from '@shared/index';

export interface TownTheme {
  label: string;
  color: string;
  glow: string;
  bg: string;
}

export const BUILDING_THEMES: Record<SettlementBuildingType, TownTheme> = {
  wall: {
    label: 'Circular Wall',
    color: '#94a3b8',
    glow: 'rgba(148, 163, 184, 0.34)',
    bg: 'rgba(51, 65, 85, 0.32)',
  },
  forge: {
    label: 'Forge',
    color: '#fb923c',
    glow: 'rgba(251, 146, 60, 0.34)',
    bg: 'rgba(124, 45, 18, 0.28)',
  },
  alchemy_lab: {
    label: 'Alchemy Lab',
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.34)',
    bg: 'rgba(6, 78, 59, 0.28)',
  },
  arcane_study: {
    label: 'Arcane Study',
    color: '#c084fc',
    glow: 'rgba(192, 132, 252, 0.36)',
    bg: 'rgba(88, 28, 135, 0.28)',
  },
  inn: {
    label: 'Sanctuary Inn',
    color: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.34)',
    bg: 'rgba(120, 53, 15, 0.28)',
  },
  shrine: {
    label: 'Spire Shrine',
    color: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.38)',
    bg: 'rgba(12, 74, 110, 0.3)',
  },
};

export function getBuildingTheme(type: SettlementBuildingType): TownTheme {
  return BUILDING_THEMES[type] || BUILDING_THEMES.forge;
}

export const RESIDENT_ROLE_THEMES: Record<string, { label: string; color: string; glow: string }> = {
  blacksmith: { label: 'Blacksmith', color: '#fb923c', glow: 'rgba(251, 146, 60, 0.32)' },
  alchemist: { label: 'Alchemist', color: '#34d399', glow: 'rgba(52, 211, 153, 0.32)' },
  enchanter: { label: 'Enchanter', color: '#c084fc', glow: 'rgba(192, 132, 252, 0.34)' },
  innkeeper: { label: 'Innkeeper', color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.32)' },
  oracle: { label: 'Oracle', color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.36)' },
  merchant: { label: 'Merchant', color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.34)' },
  villager: { label: 'Villager', color: '#94a3b8', glow: 'rgba(148, 163, 184, 0.24)' },
};

export function getResidentRoleTheme(role?: string): { label: string; color: string; glow: string } {
  const key = String(role || 'villager').toLowerCase();
  return RESIDENT_ROLE_THEMES[key] || RESIDENT_ROLE_THEMES.villager;
}

export function BuildingSigilSvg({ type, size = 38 }: { type: SettlementBuildingType; size?: number }) {
  if (type === 'wall') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path
          d="M10 35V16L16 12L22 16V35M26 35V16L32 12L38 16V35"
          stroke="#cbd5e1"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="8" y="23" width="32" height="6" rx="2" fill="rgba(148,163,184,0.35)" stroke="#e2e8f0" strokeWidth="1.4" />
        <line x1="6" y1="36" x2="42" y2="36" stroke="#94a3b8" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'forge') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="twn-forge-g" x1="10" y1="12" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fed7aa" />
            <stop offset="50%" stopColor="#fb923c" />
            <stop offset="100%" stopColor="#9a3412" />
          </linearGradient>
        </defs>
        <path
          d="M9 22H36C39 22 41 24 41 26C38 27.5 35 28 32 28H29L32 37H14L17 28H12C9.5 28 8 25.5 9 22Z"
          fill="url(#twn-forge-g)"
          stroke="#ffedd5"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <path d="M18 11L25 18M25 11L18 18" stroke="#fde047" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="33" cy="14" r="1.8" fill="#fef08a" />
        <circle cx="29" cy="10" r="1.3" fill="#fb923c" />
      </svg>
    );
  }

  if (type === 'alchemy_lab') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id="twn-alch-g" cx="45%" cy="40%" r="60%">
            <stop offset="0%" stopColor="#d1fae5" />
            <stop offset="50%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#065f46" />
          </radialGradient>
        </defs>
        <path d="M20 9H28V16L37 31C38.5 34 36.5 38 33 38H15C11.5 38 9.5 34 11 31L20 16V9Z" fill="rgba(6,78,59,0.55)" stroke="#a7f3d0" strokeWidth="1.4" />
        <path d="M14 27H34L36.5 31.5C37.5 33.8 36 36.5 33 36.5H15C12 36.5 10.5 33.8 11.5 31.5L14 27Z" fill="url(#twn-alch-g)" />
        <rect x="18" y="7" width="12" height="3" rx="1.5" fill="#6ee7b7" />
        <circle cx="21" cy="31" r="1.8" fill="#ecfdf5" />
        <circle cx="27" cy="33" r="1.3" fill="#ecfdf5" />
      </svg>
    );
  }

  if (type === 'arcane_study') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id="twn-arc-g" cx="45%" cy="35%" r="60%">
            <stop offset="0%" stopColor="#faf5ff" />
            <stop offset="48%" stopColor="#c084fc" />
            <stop offset="100%" stopColor="#581c87" />
          </radialGradient>
        </defs>
        <ellipse cx="24" cy="25" rx="16" ry="6" transform="rotate(-18 24 25)" stroke="#d8b4fe" strokeWidth="1.4" strokeOpacity="0.65" />
        <polygon points="24,7 34,24 24,41 14,24" fill="url(#twn-arc-g)" stroke="#f3e8ff" strokeWidth="1.4" />
        <polygon points="24,12 29,24 24,35 19,24" fill="#f3e8ff" opacity="0.35" />
      </svg>
    );
  }

  if (type === 'inn') {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="twn-inn-g" x1="12" y1="12" x2="36" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef3c7" />
            <stop offset="50%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>
        <path d="M8 22L24 10L40 22" stroke="#fde68a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="13" y="21" width="22" height="17" rx="3" fill="rgba(120,53,15,0.55)" stroke="#fbbf24" strokeWidth="1.4" />
        <path d="M24 23C24 23 29 27.5 29 31.5C29 34.2 26.8 36 24 36C21.2 36 19 34.2 19 31.5C19 27.5 24 23 24 23Z" fill="url(#twn-inn-g)" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="twn-shr-g" cx="50%" cy="40%" r="60%">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="50%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#075985" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="18" r="10" stroke="#7dd3fc" strokeWidth="1.3" strokeOpacity="0.6" />
      <path d="M24 7L26.5 14.5L34 17L26.5 19.5L24 27L21.5 19.5L14 17L21.5 14.5L24 7Z" fill="url(#twn-shr-g)" stroke="#e0f2fe" strokeWidth="1.1" />
      <path d="M14 39H34L31 31H17L14 39Z" fill="url(#twn-shr-g)" stroke="#bae6fd" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function CampCrestSvg({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="twn-camp-g" x1="10" y1="8" x2="30" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="50%" stopColor="#fb923c" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="18" fill="rgba(15, 23, 42, 0.9)" stroke="#fbbf24" strokeOpacity="0.55" strokeWidth="1.4" />
      <path d="M20 9C20 9 27 16 27 21.5C27 25.4 23.9 28.5 20 28.5C16.1 28.5 13 25.4 13 21.5C13 16 20 9 20 9Z" fill="url(#twn-camp-g)" />
      <path d="M20 16C20 16 23 19.5 23 22.5C23 24.2 21.7 25.5 20 25.5C18.3 25.5 17 24.2 17 22.5C17 19.5 20 16 20 16Z" fill="#fef9c3" />
      <path d="M12 31L28 29M12 29L28 31" stroke="#d97706" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function GoldCoinSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="twn-gold-g" cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="55%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#b45309" />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="9.5" fill="url(#twn-gold-g)" stroke="#fde68a" strokeWidth="1.2" />
      <circle cx="12" cy="12" r="5.5" stroke="#78350f" strokeOpacity="0.55" strokeWidth="1.2" />
    </svg>
  );
}

export function ManaStoneSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="twn-stone-g" x1="6" y1="3" x2="18" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="48%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#7e22ce" />
        </linearGradient>
      </defs>
      <polygon points="12,2.5 19.5,9.5 16,21 8,21 4.5,9.5" fill="url(#twn-stone-g)" stroke="#bae6fd" strokeWidth="1.2" />
      <polygon points="12,5.5 16,10.5 12,18 8,10.5" fill="#f0f9ff" opacity="0.32" />
    </svg>
  );
}
