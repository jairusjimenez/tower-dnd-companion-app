import { useId } from 'react';
import {
  ITEM_TIER_META,
  resolveItemDisplayTier,
  type ChestTier,
  type EquipmentItem,
  type EquipmentSlot,
  type InventoryItem,
} from '@shared/index';

function resolveTheme(
  name: string,
  empty: boolean,
  tier?: ChestTier,
): { hi: string; mid: string; lo: string; glow: string } {
  if (empty) return { hi: '#64748b', mid: '#475569', lo: '#1e293b', glow: 'rgba(71, 85, 105, 0.12)' };
  const tMeta = tier ? ITEM_TIER_META[tier] : null;
  if (/crimson|blood|fire|flame|ruby/.test(name)) {
    return { hi: '#fecaca', mid: '#ef4444', lo: '#7f1d1d', glow: tMeta?.glow || 'rgba(239, 68, 68, 0.36)' };
  }
  if (/obsidian|shadow|dark|void|night|abyssal/.test(name)) {
    return { hi: '#e9d5ff', mid: '#a855f7', lo: '#3b0764', glow: tMeta?.glow || 'rgba(168, 85, 247, 0.36)' };
  }
  if (/azure|mana|shinsu|frost|ice|clear|prism|mithril|runic/.test(name)) {
    return { hi: '#e0f2fe', mid: '#38bdf8', lo: '#075985', glow: tMeta?.glow || 'rgba(56, 189, 248, 0.36)' };
  }
  if (/dragonbone|gold|sun|sovereign|celestial/.test(name)) {
    return { hi: '#fef08a', mid: '#f59e0b', lo: '#78350f', glow: tMeta?.glow || 'rgba(251, 191, 36, 0.42)' };
  }
  if (/iron|steel|plate/.test(name)) {
    return { hi: '#f1f5f9', mid: '#94a3b8', lo: '#334155', glow: tMeta?.glow || 'rgba(148, 163, 184, 0.3)' };
  }
  if (/leather|oak|hide|wood|bone|sinew|emerald|chitin/.test(name)) {
    return { hi: '#fde68a', mid: '#d97706', lo: '#451a03', glow: tMeta?.glow || 'rgba(217, 119, 6, 0.3)' };
  }
  if (tMeta && tier !== 'Common') {
    return { hi: '#f8fafc', mid: tMeta.color, lo: '#1e293b', glow: tMeta.glow };
  }
  return { hi: '#fef08a', mid: '#fbbf24', lo: '#78350f', glow: 'rgba(251, 191, 36, 0.28)' };
}

export function EquipmentArtSvg({
  slot,
  item,
  tier,
}: {
  slot: EquipmentSlot | string;
  item?: EquipmentItem | InventoryItem | string | null;
  tier?: ChestTier;
}) {
  const uid = useId().replace(/:/g, '');
  const name = String(typeof item === 'string' ? item : item?.name || '').toLowerCase();
  const resolvedTier = item ? tier || resolveItemDisplayTier(item) : undefined;
  const { hi, mid, lo, glow } = resolveTheme(name, !item, resolvedTier);
  const gMetal = `${uid}-m`;
  const gWood = `${uid}-w`;
  const gGlow = `${uid}-g`;

  const renderDefs = () => (
    <defs>
      <linearGradient id={gMetal} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={hi} />
        <stop offset="52%" stopColor={mid} />
        <stop offset="100%" stopColor={lo} />
      </linearGradient>
      <linearGradient id={gWood} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#d97706" />
        <stop offset="60%" stopColor="#78350f" />
        <stop offset="100%" stopColor="#451a03" />
      </linearGradient>
      <radialGradient id={gGlow} cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor={glow} />
        <stop offset="100%" stopColor="rgba(0,0,0,0)" />
      </radialGradient>
    </defs>
  );

  if (slot === 'mainHand') {
    if (/crossbow/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
          <path d="M16 20 Q32 8 48 20" fill="none" stroke={`url(#${gMetal})`} strokeWidth="4.5" strokeLinecap="round" />
          <line x1="16" y1="20" x2="32" y2="34" stroke="#cbd5e1" strokeWidth="1.5" />
          <line x1="48" y1="20" x2="32" y2="34" stroke="#cbd5e1" strokeWidth="1.5" />
          <rect x="29.5" y="14" width="5" height="36" rx="2" fill={`url(#${gWood})`} stroke="#0f172a" strokeWidth="1.2" />
          <polygon points="32,7 36,16 28,16" fill={hi} />
        </svg>
      );
    }
    if (/bow/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
          <path d="M22 10 C42 18 42 46 22 54" fill="none" stroke={`url(#${gWood})`} strokeWidth="4.5" strokeLinecap="round" />
          <line x1="22" y1="10" x2="22" y2="54" stroke="#e2e8f0" strokeWidth="1.5" />
          <line x1="12" y1="32" x2="50" y2="32" stroke={`url(#${gMetal})`} strokeWidth="2.8" strokeLinecap="round" />
          <polygon points="54,32 45,27 45,37" fill={hi} />
        </svg>
      );
    }
    if (/staff|wand|rod/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="44" cy="18" r="16" fill={`url(#${gGlow})`} />
          <line x1="14" y1="53" x2="40" y2="23" stroke={`url(#${gWood})`} strokeWidth="5.5" strokeLinecap="round" />
          <circle cx="44" cy="18" r="8.5" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.4" />
          <circle cx="42" cy="16" r="3" fill="#fff" opacity="0.85" />
        </svg>
      );
    }
    if (/axe|hammer|maul|mace/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
          <line x1="16" y1="52" x2="42" y2="22" stroke={`url(#${gWood})`} strokeWidth="5" strokeLinecap="round" />
          <path d="M32 14 L50 18 C52 28 45 36 36 33 L32 22 Z" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M48 19 C50 26 46 32 40 32" fill="none" stroke={hi} strokeWidth="1.5" opacity="0.7" />
        </svg>
      );
    }
    if (/dagger|knife|shiv/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="32" cy="32" r="22" fill={`url(#${gGlow})`} />
          <polygon points="46,16 32,37 27,32" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="22" y1="30" x2="34" y2="42" stroke="#fbbf24" strokeWidth="3.5" strokeLinecap="round" />
          <line x1="26" y1="38" x2="18" y2="46" stroke={`url(#${gWood})`} strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
    }
    if (/spear|lance|halberd/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="34" cy="30" r="24" fill={`url(#${gGlow})`} />
          <line x1="12" y1="52" x2="42" y2="22" stroke={`url(#${gWood})`} strokeWidth="4.2" strokeLinecap="round" />
          <polygon points="53,11 45,25 39,19" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    }
    // Sword / Greatsword
    return (
      <svg viewBox="0 0 64 64">
        {renderDefs()}
        <circle cx="34" cy="30" r="24" fill={`url(#${gGlow})`} />
        <polygon points="50,10 54,14 30,42 22,34" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.5" strokeLinejoin="round" />
        <line x1="48" y1="14" x2="27" y2="37" stroke={hi} strokeWidth="1.4" opacity="0.65" />
        <path d="M16 32 L32 48" stroke="#fbbf24" strokeWidth="4.2" strokeLinecap="round" />
        <line x1="22" y1="42" x2="12" y2="52" stroke={`url(#${gWood})`} strokeWidth="4.5" strokeLinecap="round" />
        <circle cx="11" cy="53" r="3.2" fill="#fbbf24" stroke="#0f172a" strokeWidth="1" />
      </svg>
    );
  }

  if (slot === 'offHand') {
    if (/orb|prism/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="32" cy="32" r="25" fill={`url(#${gGlow})`} />
          <circle cx="32" cy="32" r="17" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.6" />
          <ellipse cx="26" cy="25" rx="5" ry="3.5" fill="#fff" opacity="0.55" transform="rotate(-25 26 25)" />
        </svg>
      );
    }
    if (/tome|book|grimoire/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          {renderDefs()}
          <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
          <rect x="16" y="12" width="32" height="40" rx="4" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.6" />
          <rect x="16" y="12" width="7" height="40" rx="2" fill={lo} />
          <polygon points="35,23 39,31 35,39 31,31" fill="#fef08a" />
        </svg>
      );
    }
    // Shield / Buckler
    return (
      <svg viewBox="0 0 64 64">
        {renderDefs()}
        <circle cx="32" cy="32" r="25" fill={`url(#${gGlow})`} />
        <path
          d="M15 13 L49 13 L49 31 C49 45 32 54 32 54 C32 54 15 45 15 31 Z"
          fill={`url(#${gMetal})`}
          stroke="#0f172a"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M20 18 L44 18 L44 31 C44 41 32 48 32 48 C32 48 20 41 20 31 Z"
          fill="rgba(15, 23, 42, 0.35)"
          stroke={hi}
          strokeWidth="1.2"
          opacity="0.7"
        />
        <circle cx="32" cy="30" r="4.5" fill="#fbbf24" stroke="#0f172a" strokeWidth="1.2" />
      </svg>
    );
  }

  if (slot === 'head') {
    return (
      <svg viewBox="0 0 64 64">
        {renderDefs()}
        <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
        <path
          d="M15 39 C15 19 23 12 32 12 C41 12 49 19 49 39 L44 48 L36 43 L32 34 L28 43 L20 48 Z"
          fill={`url(#${gMetal})`}
          stroke="#0f172a"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M24 22 C28 16 36 16 40 22" fill="none" stroke={hi} strokeWidth="1.6" opacity="0.75" />
        <polygon points="32,18 35,23 32,28 29,23" fill="#fbbf24" />
      </svg>
    );
  }

  if (slot === 'body') {
    const isHeavy = /plate|carapace|mail|armor/.test(name);
    return (
      <svg viewBox="0 0 64 64">
        {renderDefs()}
        <circle cx="32" cy="32" r="25" fill={`url(#${gGlow})`} />
        <path
          d="M18 13 L26 11 L32 18 L38 11 L46 13 L53 24 L45 30 L43 53 L21 53 L19 30 L11 24 Z"
          fill={`url(#${gMetal})`}
          stroke="#0f172a"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <line x1="32" y1="19" x2="32" y2="51" stroke={lo} strokeWidth="2" />
        {isHeavy ? (
          <path d="M22 26 L42 26 M23 34 L41 34" stroke={hi} strokeWidth="1.6" opacity="0.7" />
        ) : (
          <path d="M25 23 L32 28 L39 23" fill="none" stroke="#fbbf24" strokeWidth="1.8" opacity="0.85" />
        )}
      </svg>
    );
  }

  if (slot === 'boots') {
    return (
      <svg viewBox="0 0 64 64">
        {renderDefs()}
        <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
        <path
          d="M17 14 L30 14 L30 37 L48 42 L48 51 L17 51 Z"
          fill={`url(#${gMetal})`}
          stroke="#0f172a"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <rect x="17" y="14" width="13" height="6" fill={hi} opacity="0.45" />
        <line x1="17" y1="47" x2="48" y2="47" stroke="#0f172a" strokeWidth="2" />
      </svg>
    );
  }

  // Relic slot (Ring / Amulet / Sigil)
  if (/ring|band/.test(name)) {
    return (
      <svg viewBox="0 0 64 64">
        {renderDefs()}
        <circle cx="32" cy="34" r="22" fill={`url(#${gGlow})`} />
        <circle cx="32" cy="36" r="14" fill="none" stroke={`url(#${gMetal})`} strokeWidth="6" />
        <polygon points="32,12 39,21 32,28 25,21" fill="#38bdf8" stroke="#fff" strokeWidth="1.2" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 64 64">
      {renderDefs()}
      <circle cx="32" cy="32" r="24" fill={`url(#${gGlow})`} />
      <polygon points="32,9 51,29 32,55 13,29" fill={`url(#${gMetal})`} stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="round" />
      <polygon points="32,14 43,28 32,46 21,28" fill="rgba(255,255,255,0.22)" />
      <circle cx="32" cy="29" r="5" fill="#fff" opacity="0.8" />
    </svg>
  );
}

export function InventoryItemSvg({ item, tier }: { item: InventoryItem; tier?: ChestTier }) {
  const uid = useId().replace(/:/g, '');
  const cat = String(item?.category || 'relic').toLowerCase();
  const name = String(item?.name || '').toLowerCase();
  const resolvedTier = tier || resolveItemDisplayTier(item);
  const tMeta = ITEM_TIER_META[resolvedTier];

  // Potions & Consumables (matches both 'consumable' and 'potion')
  if (cat === 'consumable' || cat === 'potion' || /potion|elixir|tonic|flask|vial/.test(name)) {
    const isMana = /mana|mp|azure|blue|shinsu|elixir/.test(name);
    const isTonic = /tonic|revival|greater|sovereign/.test(name);
    const liqHi = isTonic ? '#fde047' : isMana ? '#bae6fd' : '#fecaca';
    const liqLo = isTonic ? '#d97706' : isMana ? '#0284c7' : '#b91c1c';
    const flaskGlow = isTonic ? 'rgba(251, 191, 36, 0.4)' : isMana ? 'rgba(56, 189, 248, 0.4)' : 'rgba(239, 68, 68, 0.4)';
    const gLiq = `${uid}-liq`;
    const gFg = `${uid}-fg`;
    return (
      <svg viewBox="0 0 64 64">
        <defs>
          <linearGradient id={gLiq} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={liqHi} />
            <stop offset="100%" stopColor={liqLo} />
          </linearGradient>
          <radialGradient id={gFg} cx="50%" cy="55%" r="48%">
            <stop offset="0%" stopColor={flaskGlow} />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>
        </defs>
        <circle cx="32" cy="36" r="24" fill={`url(#${gFg})`} />
        <rect x="26" y="8" width="12" height="7" rx="2" fill="#d97706" stroke="#451a03" strokeWidth="1.2" />
        <path
          d="M27 15 L37 15 L39 23 L48 33 C52 39 48 53 38 55 L26 55 C16 53 12 39 16 33 L25 23 Z"
          fill={`url(#${gLiq})`}
          stroke="#e2e8f0"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <ellipse cx="25" cy="39" rx="3.5" ry="6" fill="#fff" opacity="0.45" transform="rotate(-18 25 39)" />
      </svg>
    );
  }

  // Skill Books & Scrolls
  if (cat === 'skill_book' || /book|scroll|tome|manual/.test(name)) {
    return (
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="24" fill={tMeta.glow} />
        <rect x="15" y="12" width="34" height="40" rx="4" fill="#312e81" stroke="#c084fc" strokeWidth="2" />
        <rect x="15" y="12" width="7" height="40" rx="2" fill="#1e1b4b" />
        <polygon points="35,23 41,32 35,41 29,32" fill="#fbbf24" />
      </svg>
    );
  }

  // Materials (Ore, Leather, Bone, Sinew, Mana Crystal, Chitin, Shadow Ash)
  if (cat === 'material' || /ore|leather|bone|sinew|crystal|chitin|ash|shard|scrap/.test(name)) {
    const gMat = `${uid}-mat`;
    if (/ore|mithril/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          <defs>
            <linearGradient id={gMat} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={/mithril/.test(name) ? '#bae6fd' : '#cbd5e1'} />
              <stop offset="100%" stopColor={/mithril/.test(name) ? '#0369a1' : '#334155'} />
            </linearGradient>
          </defs>
          <circle cx="32" cy="34" r="23" fill={tMeta.glow} />
          <polygon points="18,46 13,30 26,16 44,18 51,34 40,48" fill={`url(#${gMat})`} stroke="#0f172a" strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="27,24 37,26 33,35 23,32" fill={/mithril/.test(name) ? '#38bdf8' : '#f59e0b'} opacity="0.85" />
        </svg>
      );
    }
    if (/leather|hide|chitin|carapace/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          <defs>
            <linearGradient id={gMat} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={/chitin/.test(name) ? '#a78bfa' : '#d97706'} />
              <stop offset="100%" stopColor={/chitin/.test(name) ? '#4c1d95' : '#451a03'} />
            </linearGradient>
          </defs>
          <circle cx="32" cy="34" r="23" fill={tMeta.glow} />
          <path
            d="M16 18 C24 14 40 14 48 18 L45 32 L50 46 C40 50 24 50 14 46 L19 32 Z"
            fill={`url(#${gMat})`}
            stroke="#0f172a"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <line x1="22" y1="26" x2="42" y2="26" stroke="#fef08a" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.65" />
        </svg>
      );
    }
    if (/bone|dragonbone/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          <circle cx="32" cy="32" r="23" fill={tMeta.glow} />
          <path
            d="M16 40 C12 40 11 46 15 49 C18 52 24 50 24 46 L44 26 C48 26 52 22 49 17 C46 13 40 15 40 20 L20 40 Z"
            fill={/dragon/.test(name) ? '#fde68a' : '#f1f5f9'}
            stroke="#0f172a"
            strokeWidth="1.8"
          />
        </svg>
      );
    }
    if (/sinew|cord|thread/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          <circle cx="32" cy="32" r="22" fill={tMeta.glow} />
          <ellipse cx="32" cy="32" rx="16" ry="11" fill="none" stroke="#fde68a" strokeWidth="5" />
          <ellipse cx="32" cy="32" rx="11" ry="7" fill="none" stroke="#b45309" strokeWidth="3" />
          <path d="M24 23 L40 41" stroke="#fef08a" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    }
    if (/crystal|mana|shard/.test(name)) {
      return (
        <svg viewBox="0 0 64 64">
          <defs>
            <linearGradient id={gMat} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="45%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#0369a1" />
            </linearGradient>
          </defs>
          <circle cx="32" cy="32" r="24" fill="rgba(56, 189, 248, 0.35)" />
          <polygon points="32,8 46,24 41,52 23,52 18,24" fill={`url(#${gMat})`} stroke="#0f172a" strokeWidth="1.6" />
          <polygon points="32,10 21,24 32,36" fill="#fff" opacity="0.55" />
        </svg>
      );
    }
    // Ash / Powder
    return (
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="34" r="22" fill={tMeta.glow} />
        <path d="M14 48 C18 32 26 24 32 22 C38 24 46 32 50 48 Z" fill="#4c1d95" stroke="#c084fc" strokeWidth="1.6" />
        <circle cx="28" cy="38" r="2.5" fill="#e879f9" />
        <circle cx="37" cy="34" r="2" fill="#f472b6" />
      </svg>
    );
  }

  // Coin Pouch / Bag
  if (/pouch|bag|coin/.test(name)) {
    return (
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="34" r="23" fill={tMeta.glow} />
        <path d="M24 14 L40 14 L36 22 L48 34 C51 44 45 53 32 53 C19 53 13 44 16 34 L28 22 Z" fill="#b45309" stroke="#0f172a" strokeWidth="1.8" />
        <line x1="25" y1="22" x2="39" y2="22" stroke="#fde047" strokeWidth="3" strokeLinecap="round" />
        <circle cx="32" cy="38" r="6" fill="#fbbf24" stroke="#78350f" strokeWidth="1.2" />
      </svg>
    );
  }

  // Weapon / Armor / Relic Equipment
  const slot: EquipmentSlot = item.slot
    ? (item.slot as EquipmentSlot)
    : cat === 'weapon'
      ? 'mainHand'
      : cat === 'armor'
        ? 'body'
        : 'relic';
  return <EquipmentArtSvg slot={slot} item={item} tier={resolvedTier} />;
}
