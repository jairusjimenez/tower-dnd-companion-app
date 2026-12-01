import { useId } from 'react';
import { normalizeSpellElement } from '@shared/index';

export interface SpellElementTheme {
  label: 'Fire' | 'Water' | 'Wind' | 'Earth' | 'Light' | 'Dark';
  color: string;
  hi: string;
  lo: string;
  glow: string;
}

export const SPELL_ELEMENT_THEME: Record<SpellElementTheme['label'], SpellElementTheme> = {
  Fire: {
    label: 'Fire',
    color: '#fb923c',
    hi: '#fef08a',
    lo: '#991b1b',
    glow: 'rgba(249, 115, 22, 0.38)',
  },
  Water: {
    label: 'Water',
    color: '#38bdf8',
    hi: '#e0f2fe',
    lo: '#075985',
    glow: 'rgba(56, 189, 248, 0.38)',
  },
  Wind: {
    label: 'Wind',
    color: '#34d399',
    hi: '#d1fae5',
    lo: '#065f46',
    glow: 'rgba(52, 211, 153, 0.36)',
  },
  Earth: {
    label: 'Earth',
    color: '#f59e0b',
    hi: '#fde68a',
    lo: '#78350f',
    glow: 'rgba(245, 158, 11, 0.36)',
  },
  Light: {
    label: 'Light',
    color: '#fde047',
    hi: '#ffffff',
    lo: '#a16207',
    glow: 'rgba(253, 224, 71, 0.42)',
  },
  Dark: {
    label: 'Dark',
    color: '#c084fc',
    hi: '#f3e8ff',
    lo: '#4c1d95',
    glow: 'rgba(168, 85, 247, 0.4)',
  },
};

export function getSpellElementTheme(raw?: string): SpellElementTheme {
  const norm = normalizeSpellElement(raw);
  return SPELL_ELEMENT_THEME[norm as SpellElementTheme['label']] || SPELL_ELEMENT_THEME.Light;
}

export function SpellSigilSvg({ element, size }: { element?: string; size?: number }) {
  const uid = useId().replace(/:/g, '');
  const theme = getSpellElementTheme(element);
  const gMain = `${uid}-m`;
  const gGlow = `${uid}-g`;

  const renderDefs = () => (
    <defs>
      <linearGradient id={gMain} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={theme.hi} />
        <stop offset="55%" stopColor={theme.color} />
        <stop offset="100%" stopColor={theme.lo} />
      </linearGradient>
      <radialGradient id={gGlow} cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor={theme.glow} />
        <stop offset="100%" stopColor="rgba(0,0,0,0)" />
      </radialGradient>
    </defs>
  );

  const svgStyle = size ? { width: size, height: size } : undefined;

  if (theme.label === 'Fire') {
    return (
      <svg viewBox="0 0 64 64" style={svgStyle}>
        {renderDefs()}
        <circle cx="32" cy="34" r="24" fill={`url(#${gGlow})`} />
        <path
          d="M32 10 C38 20 48 26 46 39 C45 48 39 54 32 54 C24 54 18 47 18 38 C18 29 24 24 27 19 C28 24 31 26 32 10 Z"
          fill={`url(#${gMain})`}
          stroke="#450a0a"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M32 28 C36 33 39 38 38 44 C37 48 35 50 32 50 C28 50 26 47 26 43 C26 38 29 34 32 28 Z"
          fill="#fef08a"
          opacity="0.9"
        />
      </svg>
    );
  }

  if (theme.label === 'Water') {
    return (
      <svg viewBox="0 0 64 64" style={svgStyle}>
        {renderDefs()}
        <circle cx="32" cy="34" r="24" fill={`url(#${gGlow})`} />
        <path
          d="M32 10 C32 10 48 28 48 40 C48 49 41 55 32 55 C23 55 16 49 16 40 C16 28 32 10 32 10 Z"
          fill={`url(#${gMain})`}
          stroke="#082f49"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M24 37 C24 43 27 47 32 48" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
      </svg>
    );
  }

  if (theme.label === 'Wind') {
    return (
      <svg viewBox="0 0 64 64" style={svgStyle}>
        {renderDefs()}
        <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
        <path d="M12 24 H39 C45 24 47 16 40 14 C35 13 33 17 34 20" fill="none" stroke={`url(#${gMain})`} strokeWidth="4.2" strokeLinecap="round" />
        <path d="M10 34 H46 C53 34 54 44 46 46 C41 47 38 43 39 40" fill="none" stroke={`url(#${gMain})`} strokeWidth="4.2" strokeLinecap="round" />
        <path d="M18 44 H32 C37 44 38 51 32 52" fill="none" stroke={theme.hi} strokeWidth="3.2" strokeLinecap="round" opacity="0.85" />
      </svg>
    );
  }

  if (theme.label === 'Earth') {
    return (
      <svg viewBox="0 0 64 64" style={svgStyle}>
        {renderDefs()}
        <circle cx="32" cy="34" r="24" fill={`url(#${gGlow})`} />
        <polygon points="32,10 47,26 42,52 22,52 17,26" fill={`url(#${gMain})`} stroke="#451a03" strokeWidth="1.8" strokeLinejoin="round" />
        <polygon points="32,12 20,27 32,48" fill="#fff" opacity="0.28" />
        <line x1="20" y1="27" x2="44" y2="27" stroke={theme.hi} strokeWidth="1.4" opacity="0.7" />
      </svg>
    );
  }

  if (theme.label === 'Dark') {
    return (
      <svg viewBox="0 0 64 64" style={svgStyle}>
        {renderDefs()}
        <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
        <path
          d="M39 14 C26 14 17 23 17 34 C17 45 26 54 39 54 C31 50 27 42 27 34 C27 25 31 18 39 14 Z"
          fill={`url(#${gMain})`}
          stroke="#1e1b4b"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <polygon points="44,24 46,29 51,31 46,33 44,38 42,33 37,31 42,29" fill="#f3e8ff" />
      </svg>
    );
  }

  // Light (Solar Starburst)
  return (
    <svg viewBox="0 0 64 64" style={svgStyle}>
      {renderDefs()}
      <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
      <polygon
        points="32,9 37,25 54,32 37,39 32,55 27,39 10,32 27,25"
        fill={`url(#${gMain})`}
        stroke="#713f12"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="6" fill="#fff" opacity="0.9" />
    </svg>
  );
}
