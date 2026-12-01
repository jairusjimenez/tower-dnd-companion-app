import React, { useMemo, useState } from 'react';
import {
  CHEST_KINDS,
  CHEST_KIND_META,
  CHEST_TIERS,
  CHEST_TIER_LOOT_TABLES,
  buildChestLootPreview,
  formatItemCategory,
  getChestDefaultsForFloor,
  getItemCategoryTagClass,
  getItemTierTagClass,
  type BestiaryLootDrop,
  type ChestKind,
  type ChestLootSummary,
  type ChestTier,
  type ChestTierConfig,
  type MapChest,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';

type ChestViewTab = 'tiers' | 'placed' | 'editor';
type ChestRightMode = 'create' | 'tierTable';
type ChestEditorSection = 'rewards' | 'pool' | 'add';

const CHEST_SVG_COLORS: Record<ChestTier, { body: string; lid: string; accent: string }> = {
  Common: { body: '#78350f', lid: '#92400e', accent: '#f59e0b' },
  Uncommon: { body: '#065f46', lid: '#047857', accent: '#34d399' },
  Rare: { body: '#075985', lid: '#0369a1', accent: '#38bdf8' },
  Epic: { body: '#581c87', lid: '#6b21a8', accent: '#c084fc' },
  Legendary: { body: '#92400e', lid: '#b45309', accent: '#fbbf24' },
  Mythic: { body: '#881337', lid: '#9f1239', accent: '#fb7185' },
};

function ChestIconSvg({ tier, size = 26 }: { tier: ChestTier; size?: number }) {
  const pal = CHEST_SVG_COLORS[tier] || CHEST_SVG_COLORS.Common;
  return (
    <svg viewBox="0 0 32 28" width={size} height={Math.round(size * 0.85)} aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="3" y="11" width="26" height="14" rx="2" fill={pal.body} stroke={pal.accent} strokeWidth="2" />
      <path d="M4 11 C4 4, 28 4, 28 11 Z" fill={pal.lid} stroke={pal.accent} strokeWidth="2" />
      <rect x="13" y="11" width="6" height="7" rx="1" fill={pal.accent} />
    </svg>
  );
}

export function DmChestsTab() {
  const { state, sendAction, pushLocalToast, setChestReveal } = useVtt();

  const unlockedFloors = useMemo(
    () => [...(state?.map?.floors || [])].sort((a, b) => a.number - b.number),
    [state?.map?.floors],
  );
  const characters = Object.values(state?.characters || {});
  const treasureCatalog = state?.treasureCatalog || [];
  const storyBeats = state?.storyBeats || [];
  const activePresentedBeat = storyBeats.find((b) => b.presented && b.status !== 'resolved') || null;

  const [viewTab, setViewTab] = useState<ChestViewTab>('tiers');
  const [rightMode, setRightMode] = useState<ChestRightMode>('create');
  const [editorSection, setEditorSection] = useState<ChestEditorSection>('rewards');
  const [previewFloor, setPreviewFloor] = useState<number>(unlockedFloors[0]?.number || 1);
  const [selectedTier, setSelectedTier] = useState<ChestTier>('Common');
  const [expandedPools, setExpandedPools] = useState<Record<string, boolean>>({});
  const [awardTier, setAwardTier] = useState<ChestTier | null>(null);
  const [awardCharId, setAwardCharId] = useState<string>(characters[0]?.id || 'all');
  const [dropKind, setDropKind] = useState<ChestKind>('standard');
  const [dropLockStat, setDropLockStat] = useState<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK'>('AGI');

  // Create Chest form state
  const [createKind, setCreateKind] = useState<ChestKind>('standard');
  const [createTier, setCreateTier] = useState<ChestTier>('Common');
  const [createBeatId, setCreateBeatId] = useState<string>('');
  const [createName, setCreateName] = useState<string>('');
  const [createLockStat, setCreateLockStat] = useState<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK'>('AGI');
  const [createLockDc, setCreateLockDc] = useState<number>(11);
  const [createTrapEffect, setCreateTrapEffect] = useState<'poison' | 'burn' | 'slow'>('poison');
  const [createBloodHpCost, setCreateBloodHpCost] = useState<string>('');
  const [createBloodMpCost, setCreateBloodMpCost] = useState<string>('');
  const [createCoopRequired, setCreateCoopRequired] = useState<number>(2);
  const [createGold, setCreateGold] = useState<string>('');
  const [createManaStones, setCreateManaStones] = useState<string>('');
  const [createItemName, setCreateItemName] = useState<string>('');
  const [createItemCategory, setCreateItemCategory] = useState<string>('relic');

  const getTierCfg = (tier: ChestTier): ChestTierConfig => {
    const custom = state?.chestCatalog?.[tier];
    if (custom) return custom;
    const def = CHEST_TIER_LOOT_TABLES[tier];
    return {
      tier,
      minItems: def.minItems,
      maxItems: def.maxItems,
      baseGold: def.baseGold,
      baseManaStones: def.baseManaStones,
      pool: def.pool.map((d) => ({ ...d, tier: d.tier || tier })),
    };
  };

  const initialCfg = getTierCfg('Common');
  const [baseGold, setBaseGold] = useState(initialCfg.baseGold);
  const [baseManaStones, setBaseManaStones] = useState(initialCfg.baseManaStones);
  const [minItems, setMinItems] = useState(initialCfg.minItems);
  const [maxItems, setMaxItems] = useState(initialCfg.maxItems);
  const [pool, setPool] = useState<BestiaryLootDrop[]>(initialCfg.pool);

  // Add Item + Import from Treasure Catalog state
  const [importTreasureId, setImportTreasureId] = useState<string>(treasureCatalog[0]?.id || '');
  const [newItemName, setNewItemName] = useState('');
  const [newItemCat, setNewItemCat] = useState<BestiaryLootDrop['category']>('weapon');
  const [newItemTier, setNewItemTier] = useState<ChestTier>('Common');
  const [newItemWeight, setNewItemWeight] = useState(100);
  const [newItemNotes, setNewItemNotes] = useState('');

  // Placed Beat Chest Editor state
  const [editingPlaced, setEditingPlaced] = useState<{
    beatId: string;
    beatTitle: string;
    chestId: string;
    name: string;
    tier: ChestTier;
    kind: ChestKind;
    lockStat: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
    lockDc: number;
    trapEffect: 'poison' | 'burn' | 'slow';
    gold: number;
    manaStones: number;
    itemName: string;
    itemCategory: string;
  } | null>(null);

  if (!state) return null;

  const loadTierIntoEditor = (tier: ChestTier, switchToEditor = true) => {
    setEditingPlaced(null);
    setSelectedTier(tier);
    const cfg = getTierCfg(tier);
    setBaseGold(cfg.baseGold);
    setBaseManaStones(cfg.baseManaStones);
    setMinItems(cfg.minItems);
    setMaxItems(cfg.maxItems);
    setPool(cfg.pool.map((d) => ({ ...d, tier: d.tier || tier })));
    setNewItemTier(tier);
    if (switchToEditor) {
      setRightMode('tierTable');
      setViewTab('editor');
    }
  };

  const resolvedBeatId =
    createBeatId && storyBeats.some((b) => b.id === createBeatId)
      ? createBeatId
      : activePresentedBeat?.id || storyBeats[0]?.id || '';
  const targetBeat = storyBeats.find((b) => b.id === resolvedBeatId) || null;
  const targetBeatFloor = targetBeat?.floor || previewFloor || 1;
  const createDefaults = getChestDefaultsForFloor(createTier, targetBeatFloor, state.chestCatalog);
  const effectiveCreateGold = createGold.trim() !== '' ? Math.max(0, Number(createGold) || 0) : createDefaults.gold;
  const effectiveCreateStones =
    createManaStones.trim() !== '' ? Math.max(0, Number(createManaStones) || 0) : createDefaults.manaStones;
  const effectiveCreateName =
    createName.trim() ||
    (createKind === 'standard' ? `${createTier} Treasure Chest` : `${CHEST_KIND_META[createKind].label} ${createTier} Chest`);

  const handleCreateAndPlaceChest = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!resolvedBeatId) return;
    const res = await sendAction<{ ok?: boolean; chest?: { name: string } }>('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: createTier,
      kind: createKind,
      beatId: resolvedBeatId,
      floor: targetBeatFloor,
      name: effectiveCreateName,
      lockStat: createKind === 'fate' ? 'LUCK' : createLockStat,
      lockDc: createLockDc,
      trapEffect: createTrapEffect,
      bloodHpCost: createBloodHpCost.trim() !== '' ? Number(createBloodHpCost) : undefined,
      bloodMpCost: createBloodMpCost.trim() !== '' ? Number(createBloodMpCost) : undefined,
      coopRequired: createCoopRequired,
      gold: createGold.trim() !== '' ? Number(createGold) : undefined,
      manaStones: createManaStones.trim() !== '' ? Number(createManaStones) : undefined,
      itemName: createItemName.trim() || undefined,
      itemCategory: createItemName.trim() ? createItemCategory : undefined,
    });
    if (res?.ok) {
      pushLocalToast({
        title: 'CHEST CREATED!',
        message: `Placed ${res.chest?.name || effectiveCreateName} in "${targetBeat?.title || 'Beat'}".`,
        category: 'loot',
      });
      setCreateName('');
      setCreateItemName('');
      setCreateGold('');
      setCreateManaStones('');
      setCreateBloodHpCost('');
      setCreateBloodMpCost('');
    }
  };

  const handleSaveTierTable = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const res = await sendAction<{ ok?: boolean }>('chest_catalog_action', {
      subAction: 'update_tier',
      tier: selectedTier,
      baseGold,
      baseManaStones,
      minItems,
      maxItems,
      pool,
    });
    if (res?.ok) {
      pushLocalToast({
        title: 'CHEST LOOT TABLE UPDATED',
        message: `Saved ${selectedTier} Chest loot table (${pool.length} items).`,
        category: 'loot',
      });
    }
  };

  const handleSavePlacedChest = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editingPlaced) return;
    const res = await sendAction<{ ok?: boolean }>('story_action', {
      subAction: 'update_beat_chest',
      beatId: editingPlaced.beatId,
      chestId: editingPlaced.chestId,
      name: editingPlaced.name,
      tier: editingPlaced.tier,
      kind: editingPlaced.kind,
      lockStat: editingPlaced.lockStat,
      lockDc: editingPlaced.lockDc,
      trapEffect: editingPlaced.trapEffect,
      gold: editingPlaced.gold,
      manaStones: editingPlaced.manaStones,
      itemName: editingPlaced.itemName,
      itemCategory: editingPlaced.itemCategory,
    });
    if (res?.ok) {
      pushLocalToast({
        title: 'TREASURE CHEST UPDATED',
        message: `Updated ${editingPlaced.name} on ${editingPlaced.beatTitle}.`,
        category: 'loot',
      });
      setEditingPlaced(null);
      setViewTab('placed');
    }
  };

  const placedChests = (state.storyBeats || []).flatMap((b) =>
    (b.arena?.chests || []).map((c) => ({
      beatId: b.id,
      beatTitle: b.title,
      floor: b.floor || 1,
      chest: c,
    })),
  );

  const previewScaledGold = Math.round(baseGold * (1 + (previewFloor - 1) * 0.3));
  const previewScaledStones = baseManaStones + Math.floor((previewFloor - 1) / 3);

  return (
    <div className="dm-monsters-shell">
      <div className="rpg-spell-tabs dm-monsters-mobile-tabs" role="tablist" aria-label="DM Chests Views" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'tiers'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'tiers' ? 'active' : ''}`}
          onClick={() => setViewTab('tiers')}
        >
          Tiers (6)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'placed'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'placed' ? 'active' : ''}`}
          onClick={() => setViewTab('placed')}
        >
          Placed ({placedChests.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'editor'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'editor' ? 'active' : ''}`}
          onClick={() => {
            if (!editingPlaced) setRightMode('create');
            setViewTab('editor');
          }}
        >
          {editingPlaced ? '✏️ Edit Chest' : 'Create Chest'}
        </button>
      </div>

      <div className="dm-monsters-layout">
        {/* === LEFT COLUMN: TIERS & PLACED CHESTS === */}
        <div className={`dm-monsters-col ${viewTab === 'editor' ? 'is-mobile-hidden' : ''}`}>
          {/* CHEST TIERS PANEL */}
          <div className={`panel ${viewTab !== 'tiers' ? 'is-mobile-hidden' : ''}`}>
            <div className="panel-header">
              <h3>Chest Loot Tables (6)</h3>
              <label className="row-inline" style={{ width: 'auto', gap: '4px' }}>
                <span className="small muted">Scale:</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={previewFloor}
                  onChange={(e) => setPreviewFloor(Math.max(1, Math.min(100, Number(e.target.value || 1))))}
                  style={{ width: '56px', minHeight: '30px', padding: '2px 6px' }}
                />
                <span className="small muted">F</span>
              </label>
            </div>

            <div className="dm-bestiary-toolbar">
              <div className="demo-chips">
                {CHEST_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`chip-btn ${dropKind === k ? 'active' : ''}`}
                    onClick={() => setDropKind(k)}
                    title={CHEST_KIND_META[k].summary}
                  >
                    {CHEST_KIND_META[k].icon} {CHEST_KIND_META[k].label}
                  </button>
                ))}
              </div>
              {dropKind === 'locked' && (
                <div className="btn-row" style={{ gap: '6px', alignItems: 'center' }}>
                  <span className="small muted">Lock Stat:</span>
                  <select
                    value={dropLockStat}
                    onChange={(e) => setDropLockStat(e.target.value as typeof dropLockStat)}
                    style={{ width: 'auto', minHeight: '30px', padding: '2px 8px' }}
                  >
                    {(['AGI', 'STR', 'INT', 'PER', 'LUCK'] as const).map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div id="dm-chest-catalog-list" className="list-stack" style={{ maxHeight: '520px', overflowY: 'auto' }}>
              {CHEST_TIERS.map((tier) => {
                const cfg = getTierCfg(tier);
                const def = getChestDefaultsForFloor(tier, previewFloor, state.chestCatalog);
                const isExpanded = Boolean(expandedPools[tier]);
                const isAwarding = awardTier === tier;

                return (
                  <div key={tier} className="dm-bestiary-card">
                    <div className="dm-bestiary-head">
                      <div className="dm-bestiary-title">
                        <ChestIconSvg tier={tier} size={28} />
                        <div style={{ minWidth: 0 }}>
                          <strong>{tier} Treasure Chest</strong>
                          <div className="dm-bestiary-tags">
                            <span className={`tag ${getItemTierTagClass(tier)}`}>{tier}</span>
                            <span className="tag tag-outline">{cfg.pool.length} in Pool</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-xs btn-outline"
                        onClick={() => setExpandedPools((prev) => ({ ...prev, [tier]: !prev[tier] }))}
                      >
                        {isExpanded ? 'Hide ▴' : 'Pool ▾'}
                      </button>
                    </div>

                    <div className="dm-bestiary-vitals">
                      <span className="dm-loot-pill is-floor">{previewFloor}F</span>
                      <span className="dm-loot-pill is-gold">🪙 {def.gold}G</span>
                      <span className="dm-loot-pill is-stone">💎 {def.manaStones} Stones</span>
                      <span className="dm-loot-pill is-trait">
                        🎲 {cfg.minItems === cfg.maxItems ? cfg.minItems : `${cfg.minItems}–${cfg.maxItems}`} Item{cfg.maxItems > 1 ? 's' : ''}
                      </span>
                    </div>

                    {isExpanded && (
                      <div className="dm-bestiary-details">
                        {cfg.pool.map((item, idx) => (
                          <div key={`${tier}-item-${idx}`} className="dm-loot-traits-row" style={{ justifyContent: 'space-between' }}>
                            <div className="dm-loot-traits-row">
                              <strong style={{ fontSize: '0.78rem', color: '#f8fafc' }}>{item.itemName}</strong>
                              <span className={`tag ${getItemTierTagClass(item.tier || tier)}`}>{item.tier || tier}</span>
                              <span className={`tag ${getItemCategoryTagClass(item.category)}`}>{formatItemCategory(item.category)}</span>
                              {item.dropChancePct !== undefined && item.dropChancePct < 100 && (
                                <span className="dm-loot-pill is-hit">{item.dropChancePct}% Wt</span>
                              )}
                            </div>
                            {item.notes && <span className="dm-loot-pill is-lore">📜 {item.notes}</span>}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="dm-bestiary-actions">
                      <button
                        type="button"
                        className="btn btn-xs btn-outline"
                        onClick={() =>
                          setChestReveal(
                            buildChestLootPreview(
                              { id: `preview-${tier}`, name: `${tier} Chest`, tier, gold: 0, manaStones: 0 },
                              previewFloor,
                              null,
                              'DM',
                              state.chestCatalog,
                            ),
                          )
                        }
                      >
                        👁️ Preview
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${isAwarding ? 'btn-gold' : 'btn-outline'}`}
                        onClick={() => {
                          if (isAwarding) {
                            setAwardTier(null);
                          } else {
                            setAwardTier(tier);
                            setAwardCharId(characters[0]?.id || 'all');
                          }
                        }}
                      >
                        🎁 Roll &amp; Award
                      </button>
                      {activePresentedBeat && (
                        <button
                          type="button"
                          className="btn btn-xs btn-cyan"
                          onClick={async () => {
                            const res = await sendAction<{ ok?: boolean; chest?: { name: string } }>('chest_catalog_action', {
                              subAction: 'spawn_tier_chest_to_beat',
                              tier,
                              kind: dropKind,
                              lockStat: dropLockStat,
                              beatId: activePresentedBeat.id,
                              floor: previewFloor,
                            });
                            if (res?.ok) {
                              pushLocalToast({
                                title: 'CHEST DROPPED!',
                                message: `Placed ${res.chest?.name || tier} in "${activePresentedBeat.title}".`,
                                category: 'loot',
                              });
                            }
                          }}
                        >
                          📦 Drop in Beat
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs btn-gold"
                        onClick={() => loadTierIntoEditor(tier, true)}
                      >
                        Edit
                      </button>
                    </div>

                    {isAwarding && (
                      <div className="dm-npc-deploy-drawer">
                        <div className="btn-row" style={{ gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <select
                            value={awardCharId}
                            onChange={(e) => setAwardCharId(e.target.value)}
                            style={{ flex: 1, minWidth: '150px' }}
                          >
                            {characters.map((ch) => (
                              <option key={ch.id} value={ch.id}>
                                {ch.name} (Lv {ch.level})
                              </option>
                            ))}
                            <option value="all">✨ Whole Party ({characters.length} Adventurers)</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn-xs btn-gold"
                            onClick={async () => {
                              const res = await sendAction<{ ok?: boolean; summary?: ChestLootSummary }>('chest_catalog_action', {
                                subAction: 'award_tier_chest',
                                tier,
                                characterId: awardCharId,
                                floor: previewFloor,
                              });
                              if (res?.ok) {
                                setAwardTier(null);
                                if (res.summary) setChestReveal(res.summary);
                              }
                            }}
                          >
                            ✓ Roll &amp; Grant ({previewFloor}F)
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* PLACED BEAT CHESTS PANEL */}
          <div className={`panel mt-sm ${viewTab !== 'placed' ? 'is-mobile-hidden' : ''}`}>
            <div className="panel-header">
              <h3>Placed Chests on Beats ({placedChests.length})</h3>
            </div>
            <div className="list-stack" style={{ maxHeight: '280px', overflowY: 'auto' }}>
              {placedChests.length > 0 ? (
                placedChests.map(({ beatId, beatTitle, floor, chest }) => (
                  <div key={chest.id} className="dm-bestiary-card">
                    <div className="dm-bestiary-head">
                      <div className="dm-bestiary-title">
                        <ChestIconSvg tier={(chest.tier || 'Common') as ChestTier} size={24} />
                        <div style={{ minWidth: 0 }}>
                          <strong>{chest.name}</strong>
                          <div className="dm-bestiary-tags">
                            <span className={`tag ${getItemTierTagClass(chest.tier || 'Common')}`}>{chest.tier || 'Common'}</span>
                            {chest.kind && chest.kind !== 'standard' && (
                              <span className={`tag ${CHEST_KIND_META[chest.kind]?.badgeClass || 'tag-outline'}`}>
                                {CHEST_KIND_META[chest.kind]?.icon} {CHEST_KIND_META[chest.kind]?.label}
                              </span>
                            )}
                            <span className="tag tag-cyan">{floor}F • {beatTitle}</span>
                            <span className={`tag ${chest.jammed ? 'tag-crimson' : chest.opened ? 'tag-crimson' : 'tag-green'}`}>
                              {chest.jammed ? 'JAMMED' : chest.opened ? 'OPENED' : 'SEALED'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="dm-bestiary-vitals">
                      <span className="dm-loot-pill is-floor">📍 ({chest.x + 1}, {chest.y + 1})</span>
                      <span className="dm-loot-pill is-gold">🪙 {chest.gold}G</span>
                      <span className="dm-loot-pill is-stone">💎 {chest.manaStones || 0} Stones</span>
                      {chest.itemName && <span className="dm-loot-pill is-trait">✨ {chest.itemName}</span>}
                    </div>

                    <div className="dm-bestiary-actions">
                      <button
                        type="button"
                        className="btn btn-xs btn-outline"
                        onClick={() => setChestReveal(buildChestLootPreview(chest, floor, null, 'DM', state.chestCatalog))}
                      >
                        👁️ Preview
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-gold"
                        onClick={() => {
                          setEditingPlaced({
                            beatId,
                            beatTitle,
                            chestId: chest.id,
                            name: chest.name,
                            tier: (chest.tier || 'Common') as ChestTier,
                            kind: (chest.kind || 'standard') as ChestKind,
                            lockStat: (chest.lockStat || 'AGI') as MapChest['lockStat'] & string as 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK',
                            lockDc: Number(chest.lockDc || 10 + floor),
                            trapEffect: (chest.trapEffect || 'poison') as 'poison' | 'burn' | 'slow',
                            gold: Number(chest.gold || 0),
                            manaStones: Number(chest.manaStones || 0),
                            itemName: chest.itemName || '',
                            itemCategory: chest.itemCategory || 'relic',
                          });
                          setViewTab('editor');
                        }}
                      >
                        Edit
                      </button>
                      {(chest.opened || chest.jammed) && (
                        <button
                          type="button"
                          className="btn btn-xs btn-cyan"
                          onClick={() =>
                            sendAction('chest_catalog_action', {
                              subAction: 'reseal_placed_chest',
                              beatId,
                              chestId: chest.id,
                            })
                          }
                        >
                          ♻️ Re-seal
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs btn-danger-outline"
                        onClick={() =>
                          sendAction('chest_catalog_action', {
                            subAction: 'remove_placed_chest',
                            beatId,
                            chestId: chest.id,
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="small muted">No chests placed on Story Beats yet. Use &ldquo;📦 Drop in Beat&rdquo; on any tier!</div>
              )}
            </div>
          </div>
        </div>

        {/* === RIGHT COLUMN: TIER / PLACED CHEST EDITOR === */}
        <div className={`dm-monsters-col ${viewTab !== 'editor' ? 'is-mobile-hidden' : ''}`}>
          {editingPlaced ? (
            <div className="panel card-glow-gold">
              <div className="panel-header">
                <h3>Edit Placed Chest</h3>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  onClick={() => {
                    setEditingPlaced(null);
                    setRightMode('create');
                  }}
                >
                  Back to Create Chest
                </button>
              </div>
              <form className="stack-form" onSubmit={handleSavePlacedChest}>
                <div className="dm-bestiary-vitals">
                  <span className="dm-loot-pill is-floor">📖 {editingPlaced.beatTitle}</span>
                </div>
                <div className="grid-2">
                  <label>
                    <span>Chest Name</span>
                    <input
                      type="text"
                      required
                      value={editingPlaced.name}
                      onChange={(e) => setEditingPlaced({ ...editingPlaced, name: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>Chest Tier</span>
                    <select
                      value={editingPlaced.tier}
                      onChange={(e) => setEditingPlaced({ ...editingPlaced, tier: e.target.value as ChestTier })}
                    >
                      {CHEST_TIERS.map((ct) => (
                        <option key={ct} value={ct}>
                          {ct} Tier
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="grid-2">
                  <label>
                    <span>Chest Type</span>
                    <select
                      value={editingPlaced.kind}
                      onChange={(e) => setEditingPlaced({ ...editingPlaced, kind: e.target.value as ChestKind })}
                    >
                      {CHEST_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {CHEST_KIND_META[k].icon} {CHEST_KIND_META[k].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>{editingPlaced.kind === 'trapped' ? 'Trap Effect' : 'Check Stat / DC'}</span>
                    {editingPlaced.kind === 'trapped' ? (
                      <select
                        value={editingPlaced.trapEffect}
                        onChange={(e) =>
                          setEditingPlaced({ ...editingPlaced, trapEffect: e.target.value as 'poison' | 'burn' | 'slow' })
                        }
                      >
                        <option value="poison">Poison</option>
                        <option value="burn">Burn</option>
                        <option value="slow">Slow</option>
                      </select>
                    ) : (
                      <div className="btn-row" style={{ gap: '6px' }}>
                        <select
                          value={editingPlaced.lockStat}
                          onChange={(e) =>
                            setEditingPlaced({
                              ...editingPlaced,
                              lockStat: e.target.value as typeof editingPlaced.lockStat,
                            })
                          }
                        >
                          {(['AGI', 'STR', 'INT', 'PER', 'LUCK'] as const).map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={2}
                          max={35}
                          value={editingPlaced.lockDc}
                          onChange={(e) =>
                            setEditingPlaced({ ...editingPlaced, lockDc: Math.max(2, Number(e.target.value || 12)) })
                          }
                          style={{ width: '70px' }}
                        />
                      </div>
                    )}
                  </label>
                </div>
                <div className="grid-2">
                  <label>
                    <span>Gold Inside</span>
                    <input
                      type="number"
                      min={0}
                      value={editingPlaced.gold}
                      onChange={(e) => setEditingPlaced({ ...editingPlaced, gold: Math.max(0, Number(e.target.value || 0)) })}
                    />
                  </label>
                  <label>
                    <span>Mana Stones Inside</span>
                    <input
                      type="number"
                      min={0}
                      value={editingPlaced.manaStones}
                      onChange={(e) =>
                        setEditingPlaced({ ...editingPlaced, manaStones: Math.max(0, Number(e.target.value || 0)) })
                      }
                    />
                  </label>
                </div>
                <div className="grid-2">
                  <label>
                    <span>Guaranteed Bonus Item (opt.)</span>
                    <input
                      type="text"
                      placeholder="e.g. Black March Needle"
                      value={editingPlaced.itemName}
                      onChange={(e) => setEditingPlaced({ ...editingPlaced, itemName: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>Bonus Item Category</span>
                    <select
                      value={editingPlaced.itemCategory}
                      onChange={(e) => setEditingPlaced({ ...editingPlaced, itemCategory: e.target.value })}
                    >
                      <option value="weapon">Weapon</option>
                      <option value="armor">Armor</option>
                      <option value="relic">Relic</option>
                      <option value="skill_book">Skill Book</option>
                      <option value="consumable">Consumable</option>
                      <option value="material">Material</option>
                    </select>
                  </label>
                </div>
                <button type="submit" className="btn btn-gold btn-lg">
                  Save Placed Chest Changes
                </button>
              </form>
            </div>
          ) : (
            <div className="panel card-glow-gold">
              <div className="dm-forge-section-tabs" role="tablist" aria-label="Chest Forge Mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightMode === 'create'}
                  className={`dm-forge-section-btn ${rightMode === 'create' ? 'active' : ''}`}
                  onClick={() => setRightMode('create')}
                >
                  ✨ Create Chest
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightMode === 'tierTable'}
                  className={`dm-forge-section-btn ${rightMode === 'tierTable' ? 'active' : ''}`}
                  onClick={() => setRightMode('tierTable')}
                >
                  ⚙️ Tier Loot Table
                </button>
              </div>

              {rightMode === 'create' ? (
                <>
                  <div className="panel-header">
                    <h3>Create Chest</h3>
                    <span className="small muted">{targetBeatFloor}F Scaled</span>
                  </div>

                  <form id="dm-create-chest-form" className="stack-form" onSubmit={handleCreateAndPlaceChest}>
                    <div>
                      <div className="small muted mb-xs">Chest Type</div>
                      <div className="dm-archetype-row mb-xs">
                        {CHEST_KINDS.map((k) => (
                          <button
                            key={k}
                            type="button"
                            className={`chip-btn ${createKind === k ? 'active' : ''}`}
                            onClick={() => setCreateKind(k)}
                            title={CHEST_KIND_META[k].summary}
                          >
                            {CHEST_KIND_META[k].icon} {CHEST_KIND_META[k].label}
                          </button>
                        ))}
                      </div>
                      <div className="dm-chest-kind-note">
                        <strong>
                          {CHEST_KIND_META[createKind].icon} {CHEST_KIND_META[createKind].label}:
                        </strong>{' '}
                        {CHEST_KIND_META[createKind].summary}
                        {createKind === 'mimic' && (
                          <span> Disguised as a Standard chest to Adventurers until opened.</span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="small muted mb-xs">Chest Tier</div>
                      <div className="dm-archetype-row">
                        {CHEST_TIERS.map((ct) => (
                          <button
                            key={ct}
                            type="button"
                            className={`chip-btn ${createTier === ct ? 'active' : ''}`}
                            onClick={() => setCreateTier(ct)}
                          >
                            {ct}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="dm-npc-preview-strip" style={{ borderColor: 'rgba(251, 191, 36, 0.35)' }}>
                      <ChestIconSvg tier={createTier} size={32} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <strong>{effectiveCreateName}</strong>
                          <span className={`tag ${getItemTierTagClass(createTier)}`}>{createTier}</span>
                          {createKind !== 'standard' && (
                            <span className={`tag ${CHEST_KIND_META[createKind].badgeClass || 'tag-outline'}`}>
                              {CHEST_KIND_META[createKind].icon} {CHEST_KIND_META[createKind].label}
                            </span>
                          )}
                        </div>
                        <div className="dm-bestiary-vitals" style={{ marginTop: '4px' }}>
                          <span className="dm-loot-pill is-floor">{targetBeatFloor}F</span>
                          <span className="dm-loot-pill is-gold">🪙 {effectiveCreateGold}G</span>
                          <span className="dm-loot-pill is-stone">💎 {effectiveCreateStones} Stones</span>
                          {createKind === 'locked' && (
                            <span className="dm-loot-pill is-trait">
                              🔒 {createLockStat} DC {createLockDc}
                            </span>
                          )}
                          {createKind === 'trapped' && (
                            <span className="dm-loot-pill is-trait">
                              💥 {createTrapEffect.toUpperCase()} ({createLockStat} DC {createLockDc})
                            </span>
                          )}
                          {createKind === 'fate' && (
                            <span className="dm-loot-pill is-trait">🎲 LUCK DC {createLockDc}</span>
                          )}
                          {createKind === 'coop' && (
                            <span className="dm-loot-pill is-trait">🤝 {createCoopRequired} Seals</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid-2">
                      <label>
                        <span>Target Story Beat</span>
                        <select
                          value={resolvedBeatId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setCreateBeatId(nextId);
                            const nextBeat = storyBeats.find((b) => b.id === nextId);
                            if (nextBeat?.floor) setCreateLockDc(10 + nextBeat.floor);
                          }}
                          disabled={storyBeats.length === 0}
                        >
                          {storyBeats.length === 0 ? (
                            <option value="">No Story Beats yet</option>
                          ) : (
                            storyBeats.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.floor}F • {b.title}
                                {b.presented && b.status !== 'resolved' ? ' (Live)' : ''}
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                      <label>
                        <span>Custom Chest Name (opt.)</span>
                        <input
                          type="text"
                          placeholder={`${createTier} Treasure Chest`}
                          value={createName}
                          onChange={(e) => setCreateName(e.target.value)}
                        />
                      </label>
                    </div>

                    {createKind === 'locked' && (
                      <div className="stack-form">
                        <div className="grid-2">
                          <label>
                            <span>Lock Stat</span>
                            <select
                              value={createLockStat}
                              onChange={(e) => setCreateLockStat(e.target.value as typeof createLockStat)}
                            >
                              {(['AGI', 'STR', 'INT', 'PER', 'LUCK'] as const).map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Lock DC</span>
                            <input
                              type="number"
                              min={2}
                              max={35}
                              value={createLockDc}
                              onChange={(e) => setCreateLockDc(Math.max(2, Math.min(35, Number(e.target.value || 12))))}
                            />
                          </label>
                        </div>
                        <div className="small muted">3 tries max — 3rd failed attempt triggers a trap &amp; jams shut.</div>
                      </div>
                    )}

                    {createKind === 'bloody' && (
                      <div className="stack-form">
                        <div className="grid-2">
                          <label>
                            <span>HP Sacrifice (opt.)</span>
                            <input
                              type="number"
                              min={1}
                              placeholder="Auto (~20% HP)"
                              value={createBloodHpCost}
                              onChange={(e) => setCreateBloodHpCost(e.target.value)}
                            />
                          </label>
                          <label>
                            <span>MP Sacrifice (opt.)</span>
                            <input
                              type="number"
                              min={1}
                              placeholder="Auto (~25% MP)"
                              value={createBloodMpCost}
                              onChange={(e) => setCreateBloodMpCost(e.target.value)}
                            />
                          </label>
                        </div>
                        <div className="small muted">Sacrificing HP or MP upgrades chest loot by +1 Tier.</div>
                      </div>
                    )}

                    {createKind === 'mimic' && (
                      <div className="dm-chest-kind-note">
                        🐾 Opening this chest transforms it into a live floor-scaled <strong>Tower Mimic</strong> monster token on the beat arena.
                      </div>
                    )}

                    {createKind === 'fate' && (
                      <div className="stack-form">
                        <label>
                          <span>LUCK Check DC</span>
                          <input
                            type="number"
                            min={2}
                            max={35}
                            value={createLockDc}
                            onChange={(e) => setCreateLockDc(Math.max(2, Math.min(35, Number(e.target.value || 12))))}
                          />
                        </label>
                        <div className="small muted">Win: +1 Tier &amp; 1.5× Gold • Lose: Half Gold, no items.</div>
                      </div>
                    )}

                    {createKind === 'trapped' && (
                      <div className="grid-2">
                        <label>
                          <span>Trap Effect</span>
                          <select
                            value={createTrapEffect}
                            onChange={(e) => setCreateTrapEffect(e.target.value as 'poison' | 'burn' | 'slow')}
                          >
                            <option value="poison">Poison</option>
                            <option value="burn">Burn</option>
                            <option value="slow">Slow</option>
                          </select>
                        </label>
                        <label>
                          <span>Disarm Stat &amp; DC</span>
                          <div className="btn-row" style={{ gap: '6px' }}>
                            <select
                              value={createLockStat === 'AGI' || createLockStat === 'PER' || createLockStat === 'INT' ? createLockStat : 'PER'}
                              onChange={(e) => setCreateLockStat(e.target.value as typeof createLockStat)}
                            >
                              <option value="PER">PER</option>
                              <option value="AGI">AGI</option>
                              <option value="INT">INT</option>
                            </select>
                            <input
                              type="number"
                              min={2}
                              max={35}
                              value={createLockDc}
                              onChange={(e) => setCreateLockDc(Math.max(2, Math.min(35, Number(e.target.value || 12))))}
                              style={{ width: '70px' }}
                            />
                          </div>
                        </label>
                      </div>
                    )}

                    {createKind === 'coop' && (
                      <div className="stack-form">
                        <label>
                          <span>Adventurers Required</span>
                          <input
                            type="number"
                            min={2}
                            max={6}
                            value={createCoopRequired}
                            onChange={(e) => setCreateCoopRequired(Math.max(2, Math.min(6, Number(e.target.value || 2))))}
                          />
                        </label>
                        <div className="small muted">Shared loot among all channeling Adventurers.</div>
                      </div>
                    )}

                    <div className="grid-2">
                      <label>
                        <span>Gold Inside (opt.)</span>
                        <input
                          type="number"
                          min={0}
                          placeholder={`${createDefaults.gold} (default)`}
                          value={createGold}
                          onChange={(e) => setCreateGold(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Mana Stones (opt.)</span>
                        <input
                          type="number"
                          min={0}
                          placeholder={`${createDefaults.manaStones} (default)`}
                          value={createManaStones}
                          onChange={(e) => setCreateManaStones(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Guaranteed Bonus Item (opt.)</span>
                        <input
                          type="text"
                          placeholder="e.g. Black March Needle"
                          value={createItemName}
                          onChange={(e) => setCreateItemName(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Bonus Item Category</span>
                        <select value={createItemCategory} onChange={(e) => setCreateItemCategory(e.target.value)}>
                          <option value="weapon">Weapon</option>
                          <option value="armor">Armor</option>
                          <option value="relic">Relic</option>
                          <option value="skill_book">Skill Book</option>
                          <option value="consumable">Consumable</option>
                          <option value="material">Material</option>
                        </select>
                      </label>
                    </div>

                    <button type="submit" className="btn btn-gold btn-lg" disabled={!resolvedBeatId}>
                      📦 Create &amp; Place Chest
                    </button>
                    {!resolvedBeatId && (
                      <div className="small muted">Create a Story Beat first to place a chest.</div>
                    )}
                  </form>
                </>
              ) : (
                <>
              <div className="panel-header">
                <h3>{selectedTier} Chest Table Editor</h3>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  onClick={async () => {
                    await sendAction('chest_catalog_action', { subAction: 'reset_tier', tier: selectedTier });
                    const def = CHEST_TIER_LOOT_TABLES[selectedTier];
                    setBaseGold(def.baseGold);
                    setBaseManaStones(def.baseManaStones);
                    setMinItems(def.minItems);
                    setMaxItems(def.maxItems);
                    setPool(def.pool.map((d) => ({ ...d, tier: d.tier || selectedTier })));
                  }}
                >
                  Reset Defaults
                </button>
              </div>

              {/* 1-Tap Tier Selector Chips */}
              <div className="dm-archetype-row mb-xs">
                {CHEST_TIERS.map((ct) => (
                  <button
                    key={ct}
                    type="button"
                    className={`chip-btn ${selectedTier === ct ? 'active' : ''}`}
                    onClick={() => loadTierIntoEditor(ct, false)}
                  >
                    {ct}
                  </button>
                ))}
              </div>

              {/* Live Preview Strip */}
              <div className="dm-npc-preview-strip mb-xs" style={{ borderColor: 'rgba(251, 191, 36, 0.35)' }}>
                <ChestIconSvg tier={selectedTier} size={32} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong>{selectedTier} Treasure Chest</strong>
                    <span className={`tag ${getItemTierTagClass(selectedTier)}`}>{selectedTier}</span>
                  </div>
                  <div className="dm-bestiary-vitals" style={{ marginTop: '4px' }}>
                    <span className="dm-loot-pill is-floor">{previewFloor}F</span>
                    <span className="dm-loot-pill is-gold">🪙 {previewScaledGold}G</span>
                    <span className="dm-loot-pill is-stone">💎 {previewScaledStones} Stones</span>
                    <span className="dm-loot-pill is-trait">🎲 {minItems}–{maxItems} Items</span>
                  </div>
                </div>
              </div>

              {/* 3 Segmented Editor Sub-Tabs */}
              <div className="dm-forge-section-tabs" role="tablist" aria-label="Chest Editor Sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorSection === 'rewards'}
                  className={`dm-forge-section-btn ${editorSection === 'rewards' ? 'active' : ''}`}
                  onClick={() => setEditorSection('rewards')}
                >
                  Rewards
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorSection === 'pool'}
                  className={`dm-forge-section-btn ${editorSection === 'pool' ? 'active' : ''}`}
                  onClick={() => setEditorSection('pool')}
                >
                  Loot Pool ({pool.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorSection === 'add'}
                  className={`dm-forge-section-btn ${editorSection === 'add' ? 'active' : ''}`}
                  onClick={() => setEditorSection('add')}
                >
                  + Add / Import
                </button>
              </div>

              <form id="dm-chest-tier-edit-form" className="stack-form" onSubmit={handleSaveTierTable}>
                {editorSection === 'rewards' && (
                  <div className="grid-2">
                    <label>
                      <span>1F Base Gold</span>
                      <input type="number" min={0} value={baseGold} onChange={(e) => setBaseGold(Math.max(0, Number(e.target.value || 0)))} />
                    </label>
                    <label>
                      <span>1F Mana Stones</span>
                      <input type="number" min={0} value={baseManaStones} onChange={(e) => setBaseManaStones(Math.max(0, Number(e.target.value || 0)))} />
                    </label>
                    <label>
                      <span>Min Items Rolled</span>
                      <input type="number" min={1} max={10} value={minItems} onChange={(e) => setMinItems(Math.max(1, Number(e.target.value || 1)))} />
                    </label>
                    <label>
                      <span>Max Items Rolled</span>
                      <input type="number" min={1} max={10} value={maxItems} onChange={(e) => setMaxItems(Math.max(minItems, Number(e.target.value || 1)))} />
                    </label>
                  </div>
                )}

                {editorSection === 'pool' && (
                  <div className="list-stack" style={{ maxHeight: '320px', overflowY: 'auto' }}>
                    {pool.length === 0 ? (
                      <div className="small muted">Loot pool is empty. Switch to &ldquo;+ Add / Import&rdquo; to add items.</div>
                    ) : (
                      pool.map((item, idx) => (
                        <div key={`${item.itemName}-${idx}`} className="dm-bestiary-card">
                          <div className="dm-bestiary-head">
                            <div style={{ minWidth: 0 }}>
                              <strong>{item.itemName}</strong>
                              <div className="dm-bestiary-tags">
                                <span className={`tag ${getItemTierTagClass(item.tier || selectedTier)}`}>{item.tier || selectedTier}</span>
                                <span className={`tag ${getItemCategoryTagClass(item.category)}`}>{formatItemCategory(item.category)}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              onClick={() => setPool((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              Remove
                            </button>
                          </div>
                          <div className="btn-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            {item.notes ? <span className="dm-loot-pill is-lore">📜 {item.notes}</span> : <span />}
                            <label className="row-inline" style={{ width: 'auto', gap: '4px' }}>
                              <span className="small muted">Weight:</span>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={item.dropChancePct ?? 100}
                                onChange={(e) => {
                                  const wt = Math.max(1, Math.min(100, Number(e.target.value || 100)));
                                  setPool((prev) => prev.map((p, i) => (i === idx ? { ...p, dropChancePct: wt } : p)));
                                }}
                                style={{ width: '58px', minHeight: '28px', padding: '2px 6px' }}
                              />
                              <span className="small muted">%</span>
                            </label>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {editorSection === 'add' && (
                  <div className="stack-form">
                    {/* Quick Import from Treasure Catalog */}
                    {treasureCatalog.length > 0 && (
                      <div className="dm-npc-deploy-drawer" style={{ marginTop: 0 }}>
                        <div className="small" style={{ color: '#fbbf24', fontWeight: 700, marginBottom: '6px' }}>
                          🔗 Quick Import from Treasure Catalog
                        </div>
                        <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                          <select
                            value={importTreasureId || treasureCatalog[0]?.id || ''}
                            onChange={(e) => setImportTreasureId(e.target.value)}
                            style={{ flex: 1, minWidth: '160px' }}
                          >
                            {treasureCatalog.map((tr) => (
                              <option key={tr.id} value={tr.id}>
                                {tr.name} ({tr.tier || 'Common'} {formatItemCategory(tr.category)})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-xs btn-gold"
                            onClick={() => {
                              const picked = treasureCatalog.find((tr) => tr.id === (importTreasureId || treasureCatalog[0]?.id));
                              if (!picked) return;
                              const mappedCat: BestiaryLootDrop['category'] =
                                picked.category === 'skill_book' ? 'relic' : picked.category;
                              setPool((prev) => [
                                ...prev,
                                {
                                  itemName: picked.name,
                                  category: mappedCat,
                                  tier: picked.tier || selectedTier,
                                  dropChancePct: 100,
                                  baseGold: picked.baseGold || Math.round(baseGold * 0.4),
                                  baseManaStones: picked.baseManaStones || baseManaStones,
                                  notes: picked.notes || `${picked.tier || selectedTier} catalog item`,
                                },
                              ]);
                              setEditorSection('pool');
                              pushLocalToast({
                                title: 'IMPORTED TO CHEST POOL',
                                message: `Added ${picked.name} to ${selectedTier} Chest pool (remember to Save!).`,
                                category: 'loot',
                              });
                            }}
                          >
                            + Import
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid-2">
                      <label>
                        <span>Custom Item Name</span>
                        <input
                          type="text"
                          placeholder="e.g. Sunfire Longsword"
                          value={newItemName}
                          onChange={(e) => setNewItemName(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Item Tier</span>
                        <select value={newItemTier} onChange={(e) => setNewItemTier(e.target.value as ChestTier)}>
                          {CHEST_TIERS.map((ct) => (
                            <option key={ct} value={ct}>
                              {ct}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="grid-2">
                      <label>
                        <span>Category</span>
                        <select
                          value={newItemCat}
                          onChange={(e) => setNewItemCat(e.target.value as BestiaryLootDrop['category'])}
                        >
                          <option value="weapon">Weapon</option>
                          <option value="armor">Armor</option>
                          <option value="relic">Relic</option>
                          <option value="consumable">Consumable</option>
                          <option value="material">Material</option>
                        </select>
                      </label>
                      <label>
                        <span>Drop Weight %</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={newItemWeight}
                          onChange={(e) => setNewItemWeight(Math.max(1, Math.min(100, Number(e.target.value || 100))))}
                        />
                      </label>
                    </div>
                    <label>
                      <span>Item Effect / Notes (opt.)</span>
                      <input
                        type="text"
                        placeholder="e.g. 2d8+3 Radiant or +2 AC"
                        value={newItemNotes}
                        onChange={(e) => setNewItemNotes(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn-sm btn-cyan"
                      onClick={() => {
                        if (!newItemName.trim()) return;
                        setPool((prev) => [
                          ...prev,
                          {
                            itemName: newItemName.trim(),
                            category: newItemCat,
                            tier: newItemTier,
                            dropChancePct: newItemWeight,
                            baseGold: Math.round(baseGold * 0.4),
                            baseManaStones: baseManaStones,
                            notes: newItemNotes.trim(),
                          },
                        ]);
                        setNewItemName('');
                        setNewItemNotes('');
                        setNewItemWeight(100);
                        setEditorSection('pool');
                      }}
                    >
                      + Add Item to Pool
                    </button>
                  </div>
                )}

                <button type="submit" className="btn btn-gold btn-lg">
                  Save {selectedTier} Chest Loot Table
                </button>
              </form>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
