import { useState } from 'react';
import { DEFAULT_MERCHANT_STOCK, type Character, type Settlement } from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { CartIcon, CoinIcon, PawIcon, TreatIcon } from '../Icons';

interface MerchantShopPanelProps {
  settlement: Settlement;
  character?: Character | null;
  isDm?: boolean;
}

export function MerchantShopPanel({ settlement, character, isDm = false }: MerchantShopPanelProps) {
  const { state, sendAction, pushLocalToast } = useVtt();
  const [shopTab, setShopTab] = useState<'buy' | 'sell'>('buy');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dmCharId, setDmCharId] = useState<string>('');

  const merchant = (settlement.residents || []).find((r) => r.role === 'merchant');
  const partyChars = Object.values(state?.characters || {});
  const activeChar = character || (dmCharId ? state?.characters?.[dmCharId] : partyChars[0]) || null;

  if (!merchant) return null;

  const stock =
    settlement.merchantStock && settlement.merchantStock.length > 0
      ? settlement.merchantStock
      : DEFAULT_MERCHANT_STOCK;
  const gold = Number(activeChar?.currency?.gold || 0);
  const inventory = activeChar?.inventory || [];

  const handleBuy = async (itemId: string) => {
    if (!activeChar) return;
    setBusyId(itemId);
    try {
      const res = await sendAction('settlement_action', {
        subAction: 'buy_from_merchant',
        settlementId: settlement.id,
        characterId: activeChar.id,
        itemId,
      });
      if (res?.error) {
        pushLocalToast?.({ title: 'MERCHANT', message: String(res.error), category: 'warning' });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSell = async (itemId: string) => {
    if (!activeChar) return;
    setBusyId(itemId);
    try {
      const res = await sendAction('settlement_action', {
        subAction: 'sell_to_merchant',
        settlementId: settlement.id,
        characterId: activeChar.id,
        itemId,
      });
      if (res?.error) {
        pushLocalToast?.({ title: 'MERCHANT', message: String(res.error), category: 'warning' });
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="pstats-panel eh-shop-panel" style={{ marginTop: 12 }}>
      <div className="panel-head" style={{ marginBottom: 8 }}>
        <div>
          <strong className="ui-inline-head">
            <CartIcon size={16} />
            <span>{merchant.name} — Camp Shop</span>
          </strong>
          <div className="muted" style={{ fontSize: 12 }}>
            {merchant.dialogue || 'Browse camp essentials or sell spare loot for Gold.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {activeChar && (
            <span className="tag tag-gold">
              <CoinIcon size={13} />
              <span>{gold}g</span>
            </span>
          )}
          <button
            type="button"
            className={`btn btn-xs ${shopTab === 'buy' ? 'btn-gold' : 'btn-outline'}`}
            onClick={() => setShopTab('buy')}
          >
            Buy
          </button>
          <button
            type="button"
            className={`btn btn-xs ${shopTab === 'sell' ? 'btn-gold' : 'btn-outline'}`}
            onClick={() => setShopTab('sell')}
          >
            Sell ({inventory.length})
          </button>
        </div>
      </div>

      {isDm && !character && partyChars.length > 0 && (
        <div style={{ marginBottom: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 12 }}>Trading as:</span>
          <select value={activeChar?.id || ''} onChange={(e) => setDmCharId(e.target.value)}>
            {partyChars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({Number(c.currency?.gold || 0)}g)
              </option>
            ))}
          </select>
        </div>
      )}

      {shopTab === 'buy' ? (
        <div className="eh-shop-grid">
          {stock.map((item) => {
            const soldOut = item.stock !== null && item.stock !== undefined && item.stock <= 0;
            const canAfford = gold >= item.priceGold;
            return (
              <div key={item.id} className="eh-shop-item">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    {item.category === 'treat' && <TreatIcon size={13} />}
                    {item.category === 'pet_egg' && <PawIcon size={13} />}
                    <span>{item.name}</span>
                  </strong>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    {item.category === 'treat' && <span className="tag tag-green" style={{ fontSize: 10 }}>Treat</span>}
                    {item.category === 'pet_egg' && <span className="tag tag-purple" style={{ fontSize: 10 }}>Pet Egg</span>}
                    <span className="tag tag-gold">{item.priceGold}g</span>
                  </div>
                </div>
                <div className="muted" style={{ fontSize: 11, margin: '4px 0 8px' }}>
                  {item.description}
                  {item.stock !== null && item.stock !== undefined ? ` · Stock: ${item.stock}` : ''}
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-gold"
                  disabled={!activeChar || soldOut || !canAfford || busyId === item.id}
                  onClick={() => handleBuy(item.id)}
                  style={{ width: '100%' }}
                >
                  {soldOut ? 'Sold Out' : !canAfford ? `Need ${item.priceGold}g` : `Buy (${item.priceGold}g)`}
                </button>
              </div>
            );
          })}
        </div>
      ) : inventory.length === 0 ? (
        <div className="muted" style={{ fontSize: 12, padding: 8 }}>
          No items in {activeChar?.name || 'Adventurer'} inventory to sell.
        </div>
      ) : (
        <div className="eh-shop-grid">
          {inventory.map((it) => {
            const matchedStock = stock.find((s) => s.name.toLowerCase() === it.name.toLowerCase());
            const sellPrice = Math.max(1, Math.floor((matchedStock ? matchedStock.priceGold : 20) * 0.5));
            return (
              <div key={it.id} className="eh-shop-item">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>
                    {it.name} {Number(it.qty || 1) > 1 ? `×${it.qty}` : ''}
                  </strong>
                  <span className="tag tag-outline">{it.category}</span>
                </div>
                <div className="muted" style={{ fontSize: 11, margin: '4px 0 8px' }}>
                  {it.notes || 'Camp loot item'}
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  disabled={busyId === it.id}
                  onClick={() => handleSell(it.id)}
                  style={{ width: '100%' }}
                >
                  Sell 1 (+{sellPrice}g)
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
