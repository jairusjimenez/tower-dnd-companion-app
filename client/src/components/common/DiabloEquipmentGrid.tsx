import {
  ITEM_TIER_META,
  extractEnchantLevel,
  resolveItemDisplayTier,
  type Character,
  type EquipmentItem,
  type EquipmentSlot,
} from '@shared/index';
import { EquipmentArtSvg } from './EquipmentIcons';

const SLOTS: Array<{ key: EquipmentSlot; label: string }> = [
  { key: 'head', label: 'Head' },
  { key: 'mainHand', label: 'Main Hand' },
  { key: 'body', label: 'Body' },
  { key: 'relic', label: 'Relic' },
  { key: 'offHand', label: 'Off-Hand' },
  { key: 'boots', label: 'Boots' },
];

export function DiabloEquipmentGrid({
  equipment,
  character,
  showActions = false,
  locked = false,
  onUnequip,
  onSelectSlot,
}: {
  equipment?: Partial<Record<EquipmentSlot, EquipmentItem | null>> | null;
  character?: Pick<Character, 'name' | 'level' | 'className' | 'race' | 'portraitUrl'> | null;
  showActions?: boolean;
  locked?: boolean;
  onUnequip?: (slot: EquipmentSlot) => void;
  onSelectSlot?: (slot: EquipmentSlot, item: EquipmentItem) => void;
}) {
  const eq = equipment || {};
  const initials = (character?.name || 'AD')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="rpg-arsenal-grid">
      {character && (
        <div className="rpg-hero-pedestal">
          <div className="rpg-hero-avatar-ring">
            {character.portraitUrl ? (
              <img src={character.portraitUrl} alt={character.name} />
            ) : (
              <div className="rpg-hero-avatar-fallback">{initials}</div>
            )}
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#f8fafc', lineHeight: 1.2 }}>
              {character.name}
            </div>
            <div className="small muted" style={{ fontSize: '0.68rem', marginTop: '2px' }}>
              Lv {character.level} • {character.className || 'Adventurer'}
            </div>
          </div>
        </div>
      )}

      {SLOTS.map((s) => {
        const item = eq[s.key];
        const filled = Boolean(item);
        const itemName = filled ? (typeof item === 'string' ? item : item?.name || 'Equipped') : 'Empty';
        const tier = filled ? resolveItemDisplayTier(item) : null;
        const tierMeta = tier ? ITEM_TIER_META[tier] : null;
        const enchant = filled ? extractEnchantLevel(item) : 0;

        const metaParts: string[] = [];
        if (filled && item && typeof item === 'object') {
          if (item.damageDice) metaParts.push(item.damageDice);
          if (item.acBonus) metaParts.push(`+${item.acBonus} AC`);
          if (item.drBonus) metaParts.push(`+${item.drBonus} DR`);
          if (item.attackBonus) metaParts.push(`+${item.attackBonus} Hit`);
        }

        const canTapInspect = filled && Boolean(onSelectSlot) && item && typeof item === 'object';

        return (
          <div
            key={s.key}
            role={canTapInspect ? 'button' : undefined}
            tabIndex={canTapInspect ? 0 : undefined}
            onClick={() => {
              if (canTapInspect && item && typeof item === 'object') {
                onSelectSlot?.(s.key, item);
              }
            }}
            onKeyDown={(e) => {
              if (canTapInspect && (e.key === 'Enter' || e.key === ' ') && item && typeof item === 'object') {
                e.preventDefault();
                onSelectSlot?.(s.key, item);
              }
            }}
            className={`rpg-gear-slot rpg-slot-${s.key} ${filled ? `filled tier-${tierMeta?.cssKey || 'common'}` : 'empty'}`}
            title={`${s.label}: ${itemName}${tier ? ` (${tier})` : ''}`}
          >
            {filled && tierMeta && (
              <div className="rpg-rarity-bar" style={{ background: tierMeta.color }} />
            )}
            <div className="d2-slot-label" style={{ marginBottom: 0 }}>
              {s.label}
            </div>
            <div
              className="rpg-icon-socket"
              style={tierMeta ? { borderColor: tierMeta.color, boxShadow: `0 0 14px ${tierMeta.glow}, inset 0 2px 8px rgba(0,0,0,0.9)` } : undefined}
            >
              {filled && item && typeof item === 'object' && item.artUrl ? (
                <img src={item.artUrl} alt={itemName} />
              ) : (
                <EquipmentArtSvg slot={s.key} item={item} tier={tier || undefined} />
              )}
              {filled && enchant > 0 && <span className="rpg-enchant-pip">+{enchant}</span>}
            </div>
            <div className="d2-slot-name" style={tierMeta ? { color: tierMeta.color } : undefined}>
              {itemName}
            </div>
            {metaParts.length > 0 && <div className="d2-slot-meta">{metaParts.join(' • ')}</div>}
            {!onSelectSlot && showActions && filled && (
              <div className="btn-row mt-xs" style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  disabled={locked}
                  onClick={() => onUnequip?.(s.key)}
                >
                  Unequip
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
