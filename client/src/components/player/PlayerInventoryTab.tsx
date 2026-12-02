import { useMemo, useState } from 'react';
import {
  ITEM_TIER_META,
  extractEnchantLevel,
  getEquippedTotals,
  isStatsAndEquipmentLocked,
  resolveItemDisplayTier,
  type Character,
  type InventoryItem,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { DiabloEquipmentGrid } from '../common/DiabloEquipmentGrid';
import { InventoryItemSvg } from '../common/EquipmentIcons';
import { ItemInspectorModal, type InspectedArsenalItem } from '../modals/ItemInspectorModal';

export function PlayerInventoryTab({ ch }: { ch: Character }) {
  const { state, sendAction, pushLocalToast, setTradeItemId, setPendingConsumableUse } = useVtt();
  const [invFilter, setInvFilter] = useState<'all' | 'weapon' | 'armor' | 'consumable' | 'material' | 'relic'>('all');
  const [inspected, setInspected] = useState<InspectedArsenalItem | null>(null);

  // Visually merge duplicate material stacks sharing the same normalized name
  const mergedInventory = useMemo(() => {
    const out: InventoryItem[] = [];
    const matMap = new Map<string, number>();
    for (const raw of ch.inventory || []) {
      const cat = String(raw.category || '').toLowerCase();
      if (cat === 'material') {
        const key = raw.name.trim().toLowerCase();
        const existingIdx = matMap.get(key);
        if (existingIdx !== undefined) {
          out[existingIdx] = {
            ...out[existingIdx],
            qty: Number(out[existingIdx].qty || 1) + Number(raw.qty || 1),
          };
          continue;
        }
        matMap.set(key, out.length);
      }
      out.push(raw);
    }
    return out;
  }, [ch.inventory]);

  if (!state) return null;

  const isBuildLocked = isStatsAndEquipmentLocked(state);
  const totals = getEquippedTotals(ch);

  const invItems = mergedInventory.filter((i) => {
    if (invFilter === 'all') return true;
    if (invFilter === 'consumable') return i.category === 'consumable' || i.category === 'potion';
    return i.category === invFilter;
  });
  const minCells = Math.max(8, Math.ceil(invItems.length / 4) * 4);
  const emptyCellsCount = Math.max(0, minCells - invItems.length);

  return (
    <div className="two-col">
      <div className="panel card-glow-gold">
        <div className="panel-header">
          <h3>Equipped Arsenal</h3>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            {isBuildLocked && (
              <span className="tag tag-gold" title="Cannot swap gear while a story beat is active">
                Locked (Active Beat)
              </span>
            )}
            <span className="small muted">Tap slot to inspect</span>
          </div>
        </div>

        {/* Bold AC / DR / ATK Stat Medallions */}
        <div id="p-bag-equip-totals" className="rpg-loadout-stats">
          <div className="rpg-loadout-stat">
            <span className="rpg-loadout-stat-val" style={{ color: '#7dd3fc' }}>
              +{totals.armorAc}
            </span>
            <span className="rpg-loadout-stat-lbl">Armor Class</span>
          </div>
          <div className="rpg-loadout-stat">
            <span className="rpg-loadout-stat-val" style={{ color: '#6ee7b7' }}>
              +{totals.armorDr}
            </span>
            <span className="rpg-loadout-stat-lbl">Dmg Reduction</span>
          </div>
          <div className="rpg-loadout-stat">
            <span className="rpg-loadout-stat-val" style={{ color: '#fde047' }}>
              +{totals.attackBonus}
            </span>
            <span className="rpg-loadout-stat-lbl">Weapon Hit</span>
          </div>
        </div>

        <div id="p-bag-equip-grid">
          <DiabloEquipmentGrid
            equipment={ch.equipment}
            character={ch}
            locked={isBuildLocked}
            onSelectSlot={(slot, item) => setInspected({ source: 'equipped', slot, item })}
          />
        </div>
      </div>

      <div className="panel card-glow-cyan">
        <div className="panel-header">
          <h3>Backpack</h3>
          <div className="currency-pills">
            <span className="pill-gold">
              Gold: <b id="p-gold-val">{ch.currency?.gold ?? 0}</b>
            </span>
            <span className="pill-cyan" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <defs>
                  <linearGradient id="msGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="50%" stopColor="#bae6fd" />
                    <stop offset="100%" stopColor="#0284c7" />
                  </linearGradient>
                </defs>
                <polygon points="12,2 19,8 17,17 12,22 7,17 5,8" fill="url(#msGrad)" stroke="#e0f2fe" strokeWidth="1.5" />
                <polygon points="12,3 6.5,8.5 12,13" fill="#ffffff" fillOpacity="0.7" />
              </svg>
              Mana Stones: <b id="p-stones-val">{ch.currency?.manaStones ?? 0}</b>
            </span>
          </div>
        </div>

        <div className="filter-pills" id="inv-filter-pills">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'weapon', label: 'Weapons' },
              { key: 'armor', label: 'Armor' },
              { key: 'consumable', label: 'Potions' },
              { key: 'material', label: 'Materials' },
              { key: 'relic', label: 'Relics' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              className={`chip-btn readonly-allow ${invFilter === f.key ? 'active' : ''}`}
              onClick={() => setInvFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div id="p-inventory-list" className="rpg-bag-grid mt-sm">
          {invItems.map((it) => {
            const tier = resolveItemDisplayTier(it);
            const tierMeta = ITEM_TIER_META[tier];
            const enchant = extractEnchantLevel(it);
            return (
              <button
                key={it.id}
                type="button"
                className={`rpg-bag-tile tier-${tierMeta.cssKey}`}
                title={`${it.name} (${tier}) — Tap to inspect`}
                onClick={() => setInspected({ source: 'inventory', item: it })}
              >
                <div className="rpg-rarity-bar" style={{ background: tierMeta.color }} />
                <span className="rpg-bag-qty">×{it.qty || 1}</span>
                <div
                  className="rpg-icon-socket"
                  style={{
                    borderColor: tierMeta.color,
                    boxShadow: `0 0 12px ${tierMeta.glow}, inset 0 2px 8px rgba(0,0,0,0.9)`,
                  }}
                >
                  <InventoryItemSvg item={it} tier={tier} />
                  {enchant > 0 && <span className="rpg-enchant-pip">+{enchant}</span>}
                </div>
                <div className="rpg-bag-name" style={{ color: tierMeta.color }}>
                  {it.name}
                </div>
              </button>
            );
          })}
          {invItems.length === 0 ? (
            <div className="item-card small muted" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '18px 12px' }}>
              <div>No {invFilter === 'all' ? '' : `${invFilter} `}items in your backpack yet.</div>
              {invFilter !== 'all' && (
                <button
                  type="button"
                  className="btn btn-xs btn-outline mt-xs readonly-allow"
                  onClick={() => setInvFilter('all')}
                >
                  Show All Items
                </button>
              )}
            </div>
          ) : (
            Array.from({ length: emptyCellsCount }).map((_, idx) => (
              <div key={`empty-${idx}`} className="rpg-bag-tile empty" aria-hidden="true" />
            ))
          )}
        </div>
      </div>

      <ItemInspectorModal
        inspected={inspected}
        locked={isBuildLocked}
        onClose={() => setInspected(null)}
        onEquip={(itemId) => sendAction('equipment_action', { characterId: ch.id, subAction: 'equip', itemId })}
        onUnequip={(slot) => sendAction('equipment_action', { characterId: ch.id, subAction: 'unequip', slot })}
        onUse={(item) => setPendingConsumableUse({ characterId: ch.id, item })}
        onTrade={(itemId) => {
          const others = Object.values(state.characters || {}).filter((o) => o.id !== ch.id);
          if (!others.length) {
            pushLocalToast({ title: 'NO PLAYERS', message: 'No other players available to trade with.', category: 'warning' });
            return;
          }
          setTradeItemId(itemId);
        }}
      />
    </div>
  );
}
