import type { CSSProperties, SVGProps } from 'react';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number;
  strokeWidth?: number;
  style?: CSSProperties;
}

function baseProps(size: number, strokeWidth: number, className?: string): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    className: className ? `ui-icon ${className}` : 'ui-icon',
  };
}

export function SwordsIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" />
      <line x1="13" y1="19" x2="19" y2="13" />
      <line x1="16" y1="16" x2="20" y2="20" />
      <line x1="19" y1="21" x2="21" y2="19" />
      <polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5" />
      <line x1="5" y1="14" x2="9" y2="18" />
      <line x1="7" y1="17" x2="4" y2="20" />
      <line x1="3" y1="19" x2="5" y2="21" />
    </svg>
  );
}

export function ShieldIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M12 3l8 3.5V12c0 5-3.4 8.2-8 9.5C7.4 20.2 4 17 4 12V6.5L12 3z" />
      <path d="M12 7.5v9" />
    </svg>
  );
}

export function BoltIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <polygon points="13 2 4 14 11.5 14 11 22 20 10 12.5 10 13 2" />
    </svg>
  );
}

export function BootIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M8 4h6v8l5 2.2c1.2.5 1.5 2 .5 3.1-.4.4-1 .7-1.6.7H6V13l2-9z" />
      <path d="M4 9h3" />
      <path d="M3 13h3" />
    </svg>
  );
}

export function SparklesIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" />
      <path d="M5 16l.6 1.4L7 18l-1.4.6L5 20l-.6-1.4L3 18l1.4-.6L5 16z" />
    </svg>
  );
}

export function BooksIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <line x1="9" y1="7" x2="16" y2="7" />
      <line x1="9" y1="11" x2="14" y2="11" />
    </svg>
  );
}

export function MoonIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8z" />
    </svg>
  );
}

export function TentIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M3 20L12 4l9 16H3z" />
      <path d="M12 4l-2-2" />
      <path d="M12 4l2-2" />
      <path d="M9.5 20L12 13.5 14.5 20" />
    </svg>
  );
}

export function ScrollIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M8 21h10a2 2 0 0 0 2-2v-1H10v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2h4" />
      <path d="M18 18V5a2 2 0 0 0-2-2H6" />
      <line x1="10" y1="8" x2="15" y2="8" />
      <line x1="10" y1="12" x2="15" y2="12" />
    </svg>
  );
}

export function CompassIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" />
    </svg>
  );
}

export function SearchIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <circle cx="11" cy="11" r="7" />
      <line x1="20" y1="20" x2="16" y2="16" />
    </svg>
  );
}

export function CartIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="18" cy="20" r="1.5" />
      <path d="M2.5 3.5h3l2.2 11h10.8l2-7.5H6.5" />
    </svg>
  );
}

export function CoinIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v9" />
      <path d="M14.5 9.5a2.2 2.2 0 0 0-2.5-1.2c-1.4 0-2.3.7-2.3 1.7s.8 1.5 2.4 1.9 2.5.9 2.5 2-.9 1.9-2.5 1.9a2.5 2.5 0 0 1-2.5-1.3" />
    </svg>
  );
}

export function CrownIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18z" />
      <line x1="4" y1="21" x2="20" y2="21" />
    </svg>
  );
}

export function LockIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function UnlockIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 7.6-1.6" />
    </svg>
  );
}

export function VoteIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M5 13l4 4L19 7" />
      <rect x="3" y="4" width="18" height="16" rx="2" />
    </svg>
  );
}

export function SkullIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M12 3a7 7 0 0 0-7 7c0 2.7 1.5 4.8 3 6v3h8v-3c1.5-1.2 3-3.3 3-6a7 7 0 0 0-7-7z" />
      <circle cx="9.5" cy="10.5" r="1.2" />
      <circle cx="14.5" cy="10.5" r="1.2" />
      <line x1="10" y1="19" x2="10" y2="16.5" />
      <line x1="14" y1="19" x2="14" y2="16.5" />
    </svg>
  );
}

export function FlameIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M12 2.5c2.8 3.2 6.5 6.4 6.5 11a6.5 6.5 0 1 1-13 0c0-2.5 1.3-4.9 3-6.7.2 1.8 1.2 2.8 2.2 3.1C10.5 7.4 11.1 4.8 12 2.5z" />
    </svg>
  );
}

export function FilmIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <line x1="7" y1="5" x2="7" y2="19" />
      <line x1="17" y1="5" x2="17" y2="19" />
      <line x1="3" y1="12" x2="21" y2="12" />
    </svg>
  );
}

export function StarIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <polygon points="12 3 14.9 8.9 21.4 9.8 16.7 14.4 17.8 20.8 12 17.8 6.2 20.8 7.3 14.4 2.6 9.8 9.1 8.9 12 3" />
    </svg>
  );
}

export function UserIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <circle cx="12" cy="8" r="4" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

export function LogOutIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

export function HeartPlusIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M12 20s-7-4.4-8.8-8.7C2 8.4 3.8 5 7.2 5c2 0 3.6 1 4.8 2.6C13.2 6 14.8 5 16.8 5 20.2 5 22 8.4 20.8 11.3 19 15.6 12 20 12 20z" />
      <line x1="12" y1="9.5" x2="12" y2="15" />
      <line x1="9.25" y1="12.25" x2="14.75" y2="12.25" />
    </svg>
  );
}

export function HammerIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M14.5 5.5l4 4-2 2-4-4 2-2z" />
      <path d="M12.5 7.5L4 16l2.5 2.5 8.5-8.5" />
      <path d="M10.5 5.5L13 3l3.5 3.5" />
    </svg>
  );
}

export function LandmarkIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <polygon points="12 3 3 8 21 8 12 3" />
      <line x1="5" y1="10" x2="5" y2="18" />
      <line x1="10" y1="10" x2="10" y2="18" />
      <line x1="14" y1="10" x2="14" y2="18" />
      <line x1="19" y1="10" x2="19" y2="18" />
      <line x1="3" y1="20" x2="21" y2="20" />
    </svg>
  );
}

export function PawIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <circle cx="6.5" cy="8.5" r="2" />
      <circle cx="10.5" cy="5.5" r="2" />
      <circle cx="15" cy="6.5" r="2" />
      <circle cx="18" cy="10.5" r="1.8" />
      <path d="M7.5 14.5c0-2 2-3.5 4.5-3.5s4.5 1.5 4.5 3.5c0 2.3-1.8 4-4.5 4s-4.5-1.7-4.5-4z" />
    </svg>
  );
}

export function SparkSummonIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <circle cx="12" cy="12" r="8.5" strokeDasharray="3 2.5" />
      <path d="M12 5.5l1.5 4.2 4.2 1.5-4.2 1.5L12 17l-1.5-4.3-4.2-1.5 4.2-1.5L12 5.5z" />
    </svg>
  );
}

export function TreatIcon({ size = 16, strokeWidth = 1.85, className, ...rest }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)} {...rest}>
      <path d="M17.5 7.5a2.2 2.2 0 1 0-1.9-3.3 2.2 2.2 0 0 0-3.1 2.1l-6.2 6.2a2.2 2.2 0 1 0-2.1 3.1 2.2 2.2 0 1 0 3.3 1.9l6.2-6.2a2.2 2.2 0 0 0 3.8-3.8z" />
    </svg>
  );
}

export function UiSymbolIcon({
  symbol,
  hint = '',
  size = 16,
  strokeWidth = 1.85,
  className,
}: {
  symbol?: string;
  hint?: string;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  const key = `${symbol || ''} ${hint}`.toLowerCase();
  if (key.includes('⚔') || key.includes('warrior') || key.includes('fighter') || key.includes('goblin') || key.includes('combat')) {
    return <SwordsIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('🔮') || key.includes('✨') || key.includes('mage') || key.includes('wizard') || key.includes('arcane')) {
    return <SparklesIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('💚') || key.includes('🩺') || key.includes('healer') || key.includes('cleric') || key.includes('priest')) {
    return <HeartPlusIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('🛡') || key.includes('paladin') || key.includes('guardian') || key.includes('tank')) {
    return <ShieldIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('🛒') || key.includes('caravan') || key.includes('merchant') || key.includes('market')) {
    return <CartIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('⛏') || key.includes('⚒') || key.includes('forge') || key.includes('smith') || key.includes('mine') || key.includes('anvil')) {
    return <HammerIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('🏛') || key.includes('shrine') || key.includes('temple') || key.includes('ruin') || key.includes('castle') || key.includes('city')) {
    return <LandmarkIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('🏕') || key.includes('camp') || key.includes('outpost') || key.includes('village')) {
    return <TentIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('👑') || key.includes('king') || key.includes('royal') || key.includes('crown')) {
    return <CrownIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('🐾') || key.includes('pet') || key.includes('paw') || key.includes('companion')) {
    return <PawIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('summon') || key.includes('familiar')) {
    return <SparkSummonIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('treat') || key.includes('biscuit') || key.includes('jerky')) {
    return <TreatIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  if (key.includes('⚡') || key.includes('rogue') || key.includes('assassin') || key.includes('ranger')) {
    return <BoltIcon size={size} strokeWidth={strokeWidth} className={className} />;
  }
  return <CompassIcon size={size} strokeWidth={strokeWidth} className={className} />;
}
