import React, { useEffect, useState } from 'react';
import {
  formatItemCategory,
  getItemCategoryTagClass,
  getItemTierTagClass,
  type ChestTier,
  type InventoryItem,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import {
  isChestAudioMuted,
  playChestBurstFanfare,
  playChestTensionClick,
  setChestAudioMuted,
} from '../../utils/chestAudio';
import { InventoryItemSvg } from '../common/EquipmentIcons';
import { GoldCoinSvg, ManaStoneSvg } from '../common/TownIcons';

const TIER_COLORS: Record<string, { border: string; glow: string; tag: string; accent: string; body: string; lid: string; rayOpacity: number }> = {
  Common: { border: '#d97706', glow: 'rgba(217, 119, 6, 0.45)', tag: 'tag-gold', accent: '#f59e0b', body: '#78350f', lid: '#92400e', rayOpacity: 0.1 },
  Uncommon: { border: '#34d399', glow: 'rgba(52, 211, 153, 0.5)', tag: 'tag-green', accent: '#34d399', body: '#065f46', lid: '#047857', rayOpacity: 0.14 },
  Rare: { border: '#38bdf8', glow: 'rgba(56, 189, 248, 0.55)', tag: 'tag-cyan', accent: '#38bdf8', body: '#075985', lid: '#0369a1', rayOpacity: 0.2 },
  Epic: { border: '#c084fc', glow: 'rgba(192, 132, 252, 0.6)', tag: 'tag-purple', accent: '#c084fc', body: '#581c87', lid: '#6b21a8', rayOpacity: 0.25 },
  Legendary: { border: '#fbbf24', glow: 'rgba(251, 191, 36, 0.72)', tag: 'tag-gold', accent: '#fbbf24', body: '#92400e', lid: '#b45309', rayOpacity: 0.32 },
  Mythic: { border: '#fb7185', glow: 'rgba(251, 113, 133, 0.78)', tag: 'tag-crimson', accent: '#fb7185', body: '#881337', lid: '#9f1239', rayOpacity: 0.38 },
};

const HOLO_TIERS = new Set(['Rare', 'Epic', 'Legendary', 'Mythic']);

function buildSparkOffsets(count: number): Array<{ sx: string; sy: string; delay: string }> {
  return Array.from({ length: count }, (_, idx) => {
    const angle = (idx / count) * Math.PI * 2;
    const dist = 62 + (idx % 3) * 20;
    return {
      sx: `${Math.round(Math.cos(angle) * dist)}px`,
      sy: `${Math.round(Math.sin(angle) * dist - 14)}px`,
      delay: `${(idx % 4) * 28}ms`,
    };
  });
}

function toPreviewInventoryItem(item: { name: string; category: string; tier?: ChestTier }): InventoryItem {
  const cat = item.category === 'weapon' || item.category === 'armor' || item.category === 'consumable' || item.category === 'relic' || item.category === 'material'
    ? item.category
    : 'relic';
  return {
    id: `reveal-${item.name}`,
    name: item.name,
    category: cat,
    qty: 1,
    tier: item.tier,
  };
}

export function ChestRevealModal() {
  const { chestReveal, setChestReveal } = useVtt();
  const [phase, setPhase] = useState<'shaking' | 'bursting' | 'revealed'>('shaking');
  const [muted, setMuted] = useState<boolean>(() => isChestAudioMuted());
  const [displayGold, setDisplayGold] = useState(0);
  const [displayStones, setDisplayStones] = useState(0);

  useEffect(() => {
    if (!chestReveal) return;
    setPhase('shaking');
    setDisplayGold(0);
    setDisplayStones(0);
    playChestTensionClick();

    const tick2 = window.setTimeout(() => playChestTensionClick(), 380);
    const tick3 = window.setTimeout(() => playChestTensionClick(), 740);
    const burstTimer = window.setTimeout(() => {
      setPhase('bursting');
      playChestBurstFanfare(chestReveal.tier || 'Common');
    }, 1050);

    return () => {
      window.clearTimeout(tick2);
      window.clearTimeout(tick3);
      window.clearTimeout(burstTimer);
    };
  }, [chestReveal]);

  useEffect(() => {
    if (!chestReveal || phase !== 'bursting') return;
    const revealTimer = window.setTimeout(() => {
      setPhase('revealed');
    }, 450);
    return () => window.clearTimeout(revealTimer);
  }, [chestReveal, phase]);

  // Animated count-up for Gold & Mana Stones
  useEffect(() => {
    if (!chestReveal || phase !== 'revealed') return;
    const targetGold = Math.max(0, Number(chestReveal.goldGained || 0));
    const targetStones = Math.max(0, Number(chestReveal.manaStonesGained || 0));
    if (targetGold === 0 && targetStones === 0) {
      setDisplayGold(0);
      setDisplayStones(0);
      return;
    }

    const durationMs = 560;
    const started = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - started) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayGold(Math.round(targetGold * eased));
      setDisplayStones(Math.round(targetStones * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [chestReveal, phase]);

  if (!chestReveal) return null;

  const tier = chestReveal.tier || 'Common';
  const pal = TIER_COLORS[tier] || TIER_COLORS.Common;
  const isHighTier = HOLO_TIERS.has(tier);
  const sparkCount = isHighTier ? 14 : 8;
  const sparks = buildSparkOffsets(sparkCount);

  const triggerManualBurst = () => {
    if (phase !== 'shaking') return;
    setPhase('bursting');
    playChestBurstFanfare(tier);
  };

  return (
    <div id="chest-reveal-modal" className="modal-backdrop" onClick={() => setChestReveal(null)}>
      <div
        className="modal-card chest-reveal-modal-card"
        style={{
          maxWidth: '480px',
          borderColor: pal.border,
          boxShadow: `0 0 38px ${pal.glow}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Rotating tier sunburst god-rays */}
        <div
          className="chest-sunburst"
          style={{
            opacity: phase === 'revealed' ? pal.rayOpacity : pal.rayOpacity * 0.75,
            background: `repeating-conic-gradient(from 0deg, ${pal.accent}44 0deg 10deg, transparent 10deg 24deg)`,
          }}
        />

        {/* Burst flash overlay */}
        {phase === 'bursting' && (
          <div
            className="chest-flash-overlay"
            style={{
              background: `radial-gradient(circle, #ffffff 0%, ${pal.accent}88 45%, transparent 75%)`,
            }}
          />
        )}

        <div className="panel-header" style={{ position: 'relative', zIndex: 2 }}>
          <div>
            <div className="badge-tower mb-xs" style={{ color: pal.accent }}>
              {tier.toUpperCase()} TREASURE CHEST
            </div>
            <h3 style={{ margin: 0 }}>
              {phase === 'shaking'
                ? 'UNLOCKING CHEST...'
                : phase === 'bursting'
                  ? 'CRACKING OPEN!'
                  : 'TREASURE REVEALED!'}
            </h3>
          </div>
          <div className="btn-row" style={{ gap: '6px' }}>
            <button
              type="button"
              className="btn btn-xs btn-outline"
              title={muted ? 'Unmute chest chimes' : 'Mute chest chimes'}
              onClick={() => {
                const next = !muted;
                setMuted(next);
                setChestAudioMuted(next);
              }}
            >
              {muted ? '🔇' : '🔊'}
            </button>
            <button type="button" className="btn btn-xs btn-outline" onClick={() => setChestReveal(null)}>
              Close
            </button>
          </div>
        </div>

        {phase !== 'revealed' ? (
          <div className="stack-form" style={{ alignItems: 'center', padding: '22px 12px', textAlign: 'center', position: 'relative', zIndex: 2 }}>
            <div
              className="chest-stage-wrap"
              onClick={triggerManualBurst}
              title="Tap chest to crack open!"
            >
              {phase === 'bursting' &&
                sparks.map((sp, i) => (
                  <span
                    key={i}
                    className="chest-spark"
                    style={
                      {
                        background: i % 2 === 0 ? '#fef08a' : pal.accent,
                        boxShadow: `0 0 8px ${pal.accent}`,
                        animationDelay: sp.delay,
                        '--sx': sp.sx,
                        '--sy': sp.sy,
                      } as React.CSSProperties
                    }
                  />
                ))}

              <div
                className={phase === 'shaking' ? 'chest-anim-stage' : ''}
                style={{
                  filter: `drop-shadow(0 0 ${phase === 'bursting' ? 28 : 18}px ${pal.glow})`,
                }}
              >
                <svg viewBox="0 0 80 72" width="124" height="110" aria-hidden="true">
                  {/* Erupting interior light cone when lid pops open */}
                  {phase === 'bursting' && (
                    <polygon points="16,32 64,32 76,2 4,2" fill={pal.accent} opacity="0.52" />
                  )}
                  {/* Chest Base with wood planks & iron corner straps */}
                  <rect x="10" y="30" width="60" height="34" rx="5" fill={pal.body} stroke={pal.accent} strokeWidth="2.8" />
                  <line x1="12" y1="42" x2="68" y2="42" stroke="rgba(0,0,0,0.35)" strokeWidth="2" />
                  <line x1="12" y1="53" x2="68" y2="53" stroke="rgba(0,0,0,0.35)" strokeWidth="2" />
                  <rect x="14" y="30" width="6" height="34" fill="rgba(15, 23, 42, 0.45)" />
                  <rect x="60" y="30" width="6" height="34" fill="rgba(15, 23, 42, 0.45)" />

                  {/* Hinged Chest Lid */}
                  <g className={`chest-lid-group ${phase === 'bursting' ? 'is-open' : ''}`}>
                    <path d="M10 31 C10 11, 70 11, 70 31 Z" fill={pal.lid} stroke={pal.accent} strokeWidth="2.8" />
                    <rect x="14" y="18" width="6" height="13" fill="rgba(15, 23, 42, 0.4)" />
                    <rect x="60" y="18" width="6" height="13" fill="rgba(15, 23, 42, 0.4)" />
                    <rect x="10" y="28" width="60" height="5" fill={pal.accent} />
                    {/* Ornate Keyhole Clasp */}
                    <rect x="34" y="25" width="12" height="14" rx="2.5" fill={pal.accent} stroke="#0f172a" strokeWidth="2" />
                    <circle cx="40" cy="31" r="2.2" fill="#0f172a" />
                  </g>
                </svg>
              </div>
            </div>

            <div className="small muted">
              {phase === 'shaking' ? (
                <>
                  Opening <strong>{chestReveal.chestName}</strong> for {chestReveal.openerName}... <br />
                  <span style={{ color: pal.accent }}>Tap the chest to crack it open!</span>
                </>
              ) : (
                <strong style={{ color: pal.accent }}>Unsealing {chestReveal.tier} rewards...</strong>
              )}
            </div>
            <button type="button" className="btn btn-xs btn-outline" onClick={() => setPhase('revealed')}>
              Skip Animation
            </button>
          </div>
        ) : (
          <div className="stack-form chest-reveal-pop">
            <div className="item-card" style={{ borderColor: pal.border }}>
              <div className="item-card-top">
                <strong>
                  {chestReveal.chestName}{' '}
                  <span className={`tag ${pal.tag}`}>{tier}</span>
                </strong>
                <span className="small muted">Opened by {chestReveal.openerName}</span>
              </div>
            </div>

            <div className="grid-2">
              <div className="chest-currency-box" style={{ borderColor: 'rgba(250, 204, 21, 0.35)' }}>
                <span className="small muted">Gold</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <GoldCoinSvg size={18} />
                  <strong style={{ color: '#fbbf24', fontSize: '1.08rem' }}>+{displayGold} G</strong>
                </div>
                <small className="muted">
                  {(chestReveal.passiveBonusGold || 0) > 0
                    ? `Base ${chestReveal.baseGold ?? chestReveal.goldGained}G + ${chestReveal.passiveBonusGold}G Passive`
                    : 'Collected'}
                </small>
              </div>
              <div className="chest-currency-box" style={{ borderColor: 'rgba(56, 189, 248, 0.35)' }}>
                <span className="small muted">Mana Stones</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <ManaStoneSvg size={18} />
                  <strong style={{ color: '#38bdf8', fontSize: '1.08rem' }}>+{displayStones}</strong>
                </div>
                <small className="muted">Claimed</small>
              </div>
            </div>

            {chestReveal.passiveTriggers && chestReveal.passiveTriggers.length > 0 && (
              <div className="item-card" style={{ borderColor: 'rgba(251, 191, 36, 0.45)' }}>
                <div className="small muted" style={{ marginBottom: '6px' }}>
                  <strong>Passive Chest Skills Triggered ({chestReveal.passiveTriggers.length})</strong>
                </div>
                <div className="list-stack" style={{ gap: '4px' }}>
                  {chestReveal.passiveTriggers.map((pt, idx) => (
                    <div key={`${pt.skillName}-${idx}`} className="item-card-top">
                      <span>
                        <strong>{pt.skillName}</strong>{' '}
                        <span className="tag tag-gold">{pt.tier}</span>{' '}
                        <span className="small muted">{pt.effectText}</span>
                      </span>
                      <span className="tag tag-cyan">+{pt.bonusGold} G</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="item-card">
              <div className="small muted" style={{ marginBottom: '6px' }}>
                <strong>Chest Loot ({chestReveal.items.length})</strong>
              </div>
              {chestReveal.items.length > 0 ? (
                <div className="list-stack" style={{ gap: '7px' }}>
                  {chestReveal.items.map((item, idx) => {
                    const itemTier = (item.tier || tier) as ChestTier;
                    const itemPal = TIER_COLORS[itemTier] || pal;
                    const isHolo = HOLO_TIERS.has(itemTier);
                    return (
                      <div
                        key={`${item.name}-${idx}`}
                        className={`chest-loot-card ${isHolo ? 'is-holo' : ''}`}
                        style={{
                          borderColor: itemPal.border,
                          boxShadow: isHolo ? `0 0 14px ${itemPal.glow}` : undefined,
                          animationDelay: `${idx * 110}ms`,
                        }}
                      >
                        <div className="rpg-recipe-icon-box" style={{ width: 38, height: 38, flexShrink: 0 }}>
                          <InventoryItemSvg item={toPreviewInventoryItem({ ...item, tier: itemTier })} />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <strong style={{ color: '#f8fafc', fontSize: '0.88rem' }}>{item.name}</strong>
                            <span className={`tag ${getItemTierTagClass(itemTier)}`}>{itemTier}</span>
                            <span className={`tag ${getItemCategoryTagClass(item.category)}`}>
                              {formatItemCategory(item.category)}
                            </span>
                          </div>
                          {item.notes && (
                            <div className="dm-loot-traits-row" style={{ marginTop: '4px' }}>
                              <span className="dm-loot-pill is-lore">📜 {item.notes}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="small muted">Gold &amp; Mana Stones collected!</div>
              )}
            </div>

            <button type="button" className="btn btn-gold btn-lg" onClick={() => setChestReveal(null)}>
              Claim Chest Loot
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
