import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  ITEM_TIER_META,
  extractEnchantLevel,
  resolveItemDisplayTier,
  type EquipmentItem,
  type EquipmentSlot,
  type InventoryItem,
} from '@shared/index';
import { EquipmentArtSvg, InventoryItemSvg } from '../common/EquipmentIcons';

export type InspectedArsenalItem =
  | { source: 'equipped'; slot: EquipmentSlot; item: EquipmentItem }
  | { source: 'inventory'; item: InventoryItem };

export function ItemInspectorModal({
  inspected,
  locked = false,
  onClose,
  onEquip,
  onUnequip,
  onUse,
  onTrade,
}: {
  inspected: InspectedArsenalItem | null;
  locked?: boolean;
  onClose: () => void;
  onEquip?: (itemId: string) => void;
  onUnequip?: (slot: EquipmentSlot) => void;
  onUse?: (item: InventoryItem) => void;
  onTrade?: (itemId: string) => void;
}) {
  useEffect(() => {
    if (!inspected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspected, onClose]);

  if (!inspected) return null;

  const item = inspected.item;
  const tier = resolveItemDisplayTier(item);
  const tierMeta = ITEM_TIER_META[tier];
  const enchant = extractEnchantLevel(item);
  const isEquipped = inspected.source === 'equipped';
  const invItem = inspected.source === 'inventory' ? inspected.item : null;
  const cat = String(invItem?.category || (isEquipped ? inspected.item.type : 'relic')).toLowerCase();
  const isConsumable = cat === 'consumable' || cat === 'potion';
  const isMaterial = cat === 'material';
  const isEquippable = !isEquipped && !isConsumable && !isMaterial && cat !== 'skill_book';

  const statChips: Array<{ label: string; highlight?: boolean }> = [];
  if (item.damageDice) statChips.push({ label: `${item.damageDice} ${item.damageType || ''}`.trim(), highlight: true });
  if (item.attackBonus) statChips.push({ label: `+${item.attackBonus} Hit`, highlight: true });
  if (item.rangeSpaces && cat === 'weapon') statChips.push({ label: `${item.rangeSpaces} Sp Range` });
  if (item.acBonus) statChips.push({ label: `+${item.acBonus} AC`, highlight: true });
  if (item.drBonus) statChips.push({ label: `+${item.drBonus} DR`, highlight: true });
  if (invItem?.healHp) statChips.push({ label: `Restores +${invItem.healHp} HP`, highlight: true });
  if (invItem?.healMp) statChips.push({ label: `Restores +${invItem.healMp} MP`, highlight: true });
  if (invItem?.qty && invItem.qty > 1) statChips.push({ label: `Stack ×${invItem.qty}` });

  const slotLabel = isEquipped
    ? `Equipped • ${inspected.slot.replace(/([A-Z])/g, ' $1').toUpperCase()}`
    : `${cat.replace('_', ' ').toUpperCase()}${invItem?.slot ? ` • ${String(invItem.slot).toUpperCase()}` : ''}`;

  return createPortal(
    <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className={`modal-card rpg-inspector-card rpg-sheet-card tier-${tierMeta.cssKey}`}
        style={{ maxWidth: '400px', width: '92vw', padding: 0, overflowX: 'hidden', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-inspector-banner" style={{ background: `linear-gradient(90deg, ${tierMeta.color}, transparent)` }} />
        <div className="rpg-sheet-handle" aria-hidden="true" />
        <div style={{ padding: '16px 18px 18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <span className="tag" style={{ borderColor: tierMeta.color, color: tierMeta.color, background: 'rgba(10,15,28,0.85)' }}>
                {tierMeta.label}
              </span>
              {enchant > 0 && <span className="tag tag-cyan">+{enchant} Enchanted</span>}
            </div>
            <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={onClose}>
              Close
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px' }}>
            <div
              className="rpg-inspector-pedestal"
              style={{
                borderColor: tierMeta.color,
                boxShadow: `0 0 26px ${tierMeta.glow}, inset 0 0 16px rgba(0,0,0,0.85)`,
              }}
            >
              {item.artUrl ? (
                <img src={item.artUrl} alt={item.name} style={{ width: '74px', height: '74px', objectFit: 'contain' }} />
              ) : isEquipped ? (
                <EquipmentArtSvg slot={inspected.slot} item={item} tier={tier} />
              ) : (
                <InventoryItemSvg item={invItem!} tier={tier} />
              )}
            </div>

            <div>
              <h3 style={{ margin: 0, color: tierMeta.color, fontSize: '1.12rem' }}>{item.name}</h3>
              <div className="small muted" style={{ letterSpacing: '0.06em', marginTop: '2px' }}>
                {slotLabel}
              </div>
            </div>

            {statChips.length > 0 && (
              <div className="stat-pills" style={{ justifyContent: 'center', marginTop: '4px' }}>
                {statChips.map((chip) => (
                  <span
                    key={chip.label}
                    className="stat-pill"
                    style={chip.highlight ? { borderColor: tierMeta.color, color: '#f8fafc', fontWeight: 700 } : undefined}
                  >
                    {chip.label}
                  </span>
                ))}
              </div>
            )}

            {(item.notes || isMaterial) && (
              <div
                className="small"
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '9px 11px',
                  borderRadius: '8px',
                  background: 'rgba(6, 10, 20, 0.78)',
                  border: '1px solid rgba(148, 163, 184, 0.2)',
                  color: '#cbd5e1',
                  lineHeight: 1.4,
                }}
              >
                {item.notes || ''}
                {isMaterial && (
                  <div className="muted" style={{ marginTop: item.notes ? '4px' : 0, fontSize: '0.72rem' }}>
                    Crafting Material — Bring to Settlement Workshops in the Town tab.
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="btn-row mt-md" style={{ justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {isEquipped && onUnequip && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{ minHeight: '40px', padding: '8px 16px' }}
                disabled={locked}
                title={locked ? 'Locked while session and story beat are active' : undefined}
                onClick={() => {
                  onUnequip(inspected.slot);
                  onClose();
                }}
              >
                Unequip to Bag
              </button>
            )}
            {invItem && isConsumable && onUse && (
              <button
                type="button"
                className="btn btn-sm btn-cyan"
                style={{ minHeight: '40px', padding: '8px 16px' }}
                onClick={() => {
                  onUse(invItem);
                  onClose();
                }}
              >
                Use Item
              </button>
            )}
            {invItem && isEquippable && onEquip && (
              <button
                type="button"
                className="btn btn-sm btn-gold"
                style={{ minHeight: '40px', padding: '8px 16px' }}
                disabled={locked}
                title={locked ? 'Locked while session and story beat are active' : undefined}
                onClick={() => {
                  onEquip(invItem.id);
                  onClose();
                }}
              >
                Equip
              </button>
            )}
            {invItem && onTrade && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{ minHeight: '40px', padding: '8px 16px' }}
                onClick={() => {
                  onTrade(invItem.id);
                  onClose();
                }}
              >
                Trade
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
