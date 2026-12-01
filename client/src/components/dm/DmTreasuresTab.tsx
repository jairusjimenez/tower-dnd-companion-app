import React, { useMemo, useState } from 'react';
import {
  CHEST_TIERS,
  formatItemCategory,
  getFloorThemeLabel,
  getItemCategoryTagClass,
  getItemTierTagClass,
  scaleTreasureForFloor,
  type ChestTier,
  type EquipmentSlot,
  type InventoryItem,
  type TreasureEntry,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { InventoryItemSvg } from '../common/EquipmentIcons';

type TreasureFilter = 'All' | 'weapon' | 'armor' | 'relic' | 'skill_book' | 'consumable' | 'Manhwa' | 'D&D' | 'Custom';
type TreasureViewTab = 'catalog' | 'forge';
type TreasureForgeSection = 'core' | 'stats' | 'lore';
type TreasureArchetypeId = 'melee_weapon' | 'ranged_weapon' | 'armor' | 'relic' | 'skill_book' | 'consumable';

interface ManifestedTreasureDraft {
  name: string;
  category: TreasureEntry['category'];
  tier: ChestTier;
  origin: 'Manhwa' | 'D&D' | 'Custom';
  floorLevel: number;
  slot: EquipmentSlot | '';
  attackBonus: number;
  damageDice: string;
  acBonus: number;
  drBonus: number;
  baseGold: number;
  baseManaStones: number;
  notes: string;
}

const TREASURE_ARCHETYPES: Array<{
  id: TreasureArchetypeId;
  label: string;
  icon: string;
  category: TreasureEntry['category'];
  slot: EquipmentSlot | '';
  attackBonus: number;
  damageDice: string;
  acBonus: number;
  drBonus: number;
  baseGold: number;
  baseManaStones: number;
}> = [
  { id: 'melee_weapon', label: 'Melee', icon: '⚔️', category: 'weapon', slot: 'mainHand', attackBonus: 2, damageDice: '1d10+3', acBonus: 0, drBonus: 0, baseGold: 120, baseManaStones: 2 },
  { id: 'ranged_weapon', label: 'Ranged', icon: '🏹', category: 'weapon', slot: 'mainHand', attackBonus: 2, damageDice: '1d8+2', acBonus: 0, drBonus: 0, baseGold: 110, baseManaStones: 2 },
  { id: 'armor', label: 'Armor', icon: '🛡️', category: 'armor', slot: 'body', attackBonus: 0, damageDice: '', acBonus: 2, drBonus: 1, baseGold: 130, baseManaStones: 2 },
  { id: 'relic', label: 'Relic', icon: '💍', category: 'relic', slot: 'relic', attackBonus: 1, damageDice: '', acBonus: 0, drBonus: 1, baseGold: 160, baseManaStones: 3 },
  { id: 'skill_book', label: 'Skill Book', icon: '📖', category: 'skill_book', slot: '', attackBonus: 0, damageDice: '', acBonus: 0, drBonus: 0, baseGold: 200, baseManaStones: 4 },
  { id: 'consumable', label: 'Elixir', icon: '🧪', category: 'consumable', slot: '', attackBonus: 0, damageDice: '', acBonus: 0, drBonus: 0, baseGold: 60, baseManaStones: 1 },
];

function toPreviewInventoryItem(t: {
  id?: string;
  name: string;
  category: TreasureEntry['category'];
  slot?: EquipmentSlot | '';
  tier?: ChestTier;
  attackBonus?: number;
  damageDice?: string;
  acBonus?: number;
  drBonus?: number;
}): InventoryItem {
  return {
    id: t.id || 'preview',
    name: t.name || 'Item',
    category: t.category === 'skill_book' ? 'relic' : t.category,
    qty: 1,
    slot: t.slot || undefined,
    tier: t.tier,
    attackBonus: t.attackBonus,
    damageDice: t.damageDice,
    acBonus: t.acBonus,
    drBonus: t.drBonus,
  };
}

function classifyTraitPill(segment: string): { text: string; kind: 'trait' | 'lore'; icon: string } {
  const clean = segment.replace(/\.+$/, '').trim();
  const lower = clean.toLowerCase();
  if (/\b(poison|bleed|paralys|burn|curse|venom|rot|stun|freeze|frostbite|shock)\b/.test(lower)) {
    return { text: clean, kind: 'trait', icon: '☠️' };
  }
  if (/\b(pierce|armor|shield|ward|defen|block|parry|dr|ac\b|resist)\b/.test(lower)) {
    return { text: clean, kind: 'trait', icon: '🛡️' };
  }
  if (/\b(heal|restore|hp\b|mp\b|regen|revive|cure)\b/.test(lower)) {
    return { text: clean, kind: 'trait', icon: '💚' };
  }
  if (/\b(teach|skill|reach|range|space|speed|dash|crit|shinsu|mana|bonus|damage|dmg|attack|hit)\b/.test(lower) || /\+\d+/.test(clean)) {
    return { text: clean, kind: 'trait', icon: '⚡' };
  }
  return { text: clean, kind: 'lore', icon: '📜' };
}

function parseTreasureNotePills(notes?: string): Array<{ text: string; kind: 'trait' | 'lore'; icon: string }> {
  const raw = String(notes || '').trim();
  if (!raw) return [];
  const pills: Array<{ text: string; kind: 'trait' | 'lore'; icon: string }> = [];
  const parenTags: string[] = [];
  const stripped = raw.replace(/\(([^)]+)\)/g, (_m, inner: string) => {
    const t = inner.trim();
    if (t) parenTags.push(t);
    return '';
  });

  const parts = stripped
    .split(/[;•]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    pills.push(classifyTraitPill(part));
  }
  for (const tag of parenTags) {
    const item = classifyTraitPill(tag);
    pills.push({ ...item, kind: 'trait', icon: item.icon === '📜' ? '📏' : item.icon });
  }
  return pills;
}

export function DmTreasuresTab() {
  const { state, sendAction, pushLocalToast } = useVtt();
  const unlockedFloors = useMemo(
    () => [...(state?.map?.floors || [])].sort((a, b) => a.number - b.number),
    [state?.map?.floors],
  );
  const characters = Object.values(state?.characters || {});
  const activePresentedBeat = (state?.storyBeats || []).find((b) => b.presented && b.status !== 'resolved') || null;

  const [viewTab, setViewTab] = useState<TreasureViewTab>('catalog');
  const [forgeSection, setForgeSection] = useState<TreasureForgeSection>('core');
  const [previewFloor, setPreviewFloor] = useState<number>(unlockedFloors[0]?.number || 1);

  // Catalog filters & quick-grant state
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<TreasureFilter>('All');
  const [grantTreasureId, setGrantTreasureId] = useState<string | null>(null);
  const [grantTargetCharId, setGrantTargetCharId] = useState<string>(characters[0]?.id || 'all');

  // Forge form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [forgePrompt, setForgePrompt] = useState('');
  const [manifesting, setManifesting] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<TreasureEntry['category']>('weapon');
  const [tier, setTier] = useState<ChestTier>('Rare');
  const [origin, setOrigin] = useState<'Manhwa' | 'D&D' | 'Custom'>('Custom');
  const [floorLevel, setFloorLevel] = useState(1);
  const [slot, setSlot] = useState<EquipmentSlot | ''>('mainHand');
  const [attackBonus, setAttackBonus] = useState(1);
  const [damageDice, setDamageDice] = useState('1d8+2');
  const [acBonus, setAcBonus] = useState(0);
  const [drBonus, setDrBonus] = useState(0);
  const [baseGold, setBaseGold] = useState(80);
  const [baseManaStones, setBaseManaStones] = useState(2);
  const [notes, setNotes] = useState('');

  if (!state) return null;

  const catalog = state.treasureCatalog || [];
  const q = searchQuery.trim().toLowerCase();
  const filtered = catalog.filter((t) => {
    const matchesFilter =
      filterMode === 'All'
        ? true
        : filterMode === 'Manhwa' || filterMode === 'D&D' || filterMode === 'Custom'
          ? (t.origin || 'Custom') === filterMode
          : t.category === filterMode;
    if (!matchesFilter) return false;
    if (!q) return true;
    return `${t.name} ${t.category} ${t.tier || ''} ${t.notes || ''}`.toLowerCase().includes(q);
  });

  const applyDraft = (d: ManifestedTreasureDraft) => {
    setName(d.name);
    setCategory(d.category);
    setTier(d.tier);
    setOrigin(d.origin);
    setFloorLevel(d.floorLevel);
    setSlot(d.slot);
    setAttackBonus(d.attackBonus);
    setDamageDice(d.damageDice);
    setAcBonus(d.acBonus);
    setDrBonus(d.drBonus);
    setBaseGold(d.baseGold);
    setBaseManaStones(d.baseManaStones);
    setNotes(d.notes);
  };

  const loadTreasureIntoForge = (t: TreasureEntry, asClone = false) => {
    const sc = scaleTreasureForFloor(t, t.floorLevel || 1);
    setEditingId(asClone ? null : t.id);
    setName(asClone ? `${t.name} (Copy)` : t.name);
    setCategory(t.category);
    setTier(sc.tier);
    setOrigin(t.origin || 'Custom');
    setFloorLevel(t.floorLevel || 1);
    setSlot(t.slot || '');
    setAttackBonus(t.attackBonus || 0);
    setDamageDice(t.damageDice || '');
    setAcBonus(t.acBonus || 0);
    setDrBonus(t.drBonus || 0);
    setBaseGold(t.baseGold || 0);
    setBaseManaStones(t.baseManaStones || 0);
    setNotes(t.notes || '');
    setForgeSection('core');
    setViewTab('forge');
  };

  const resetForm = () => {
    setEditingId(null);
    setForgePrompt('');
    setName('');
    setCategory('weapon');
    setTier('Rare');
    setOrigin('Custom');
    setFloorLevel(previewFloor || 1);
    setSlot('mainHand');
    setAttackBonus(1);
    setDamageDice('1d8+2');
    setAcBonus(0);
    setDrBonus(0);
    setBaseGold(80);
    setBaseManaStones(2);
    setNotes('');
  };

  const handleManifestTreasure = async () => {
    setManifesting(true);
    try {
      const res = await sendAction<{ ok?: boolean; draft?: ManifestedTreasureDraft }>('treasure_action', {
        subAction: 'manifest_treasure_draft',
        prompt: forgePrompt.trim(),
        floor: previewFloor,
      });
      if (res?.ok && res.draft) {
        applyDraft(res.draft);
        pushLocalToast({
          title: 'TREASURE MANIFESTED',
          message: `Forged ${res.draft.tier} ${res.draft.name} (${res.draft.floorLevel}F).`,
          category: 'loot',
        });
      }
    } finally {
      setManifesting(false);
    }
  };

  const handleRandomFloorLoot = async () => {
    setManifesting(true);
    try {
      const res = await sendAction<{ ok?: boolean; draft?: ManifestedTreasureDraft }>('treasure_action', {
        subAction: 'random_floor_treasure',
        floor: previewFloor,
      });
      if (res?.ok && res.draft) {
        setEditingId(null);
        applyDraft(res.draft);
        setForgeSection('core');
        setViewTab('forge');
        pushLocalToast({
          title: `${previewFloor}F RANDOM LOOT`,
          message: `Loaded ${res.draft.tier} ${res.draft.name} into Item Forge!`,
          category: 'loot',
        });
      }
    } finally {
      setManifesting(false);
    }
  };

  const handleSaveTreasure = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!name.trim()) return;
    const isEdit = Boolean(editingId);
    const res = await sendAction<{ ok?: boolean }>('treasure_action', {
      subAction: isEdit ? 'update' : 'add',
      id: editingId || undefined,
      name: name.trim(),
      category,
      tier,
      origin,
      floorLevel,
      slot: category === 'skill_book' || category === 'consumable' ? '' : slot,
      attackBonus,
      damageDice: damageDice.trim(),
      acBonus,
      drBonus,
      baseGold,
      baseManaStones,
      notes: notes.trim(),
    });
    if (res?.ok) {
      pushLocalToast({
        title: isEdit ? 'TREASURE UPDATED' : 'TREASURE SAVED',
        message: `${name.trim()} (${floorLevel}F) ${isEdit ? 'updated' : 'added to Treasure Catalog'}.`,
        category: 'loot',
      });
      resetForm();
      setViewTab('catalog');
    }
  };

  const draftPreviewEntry: TreasureEntry = {
    id: 'draft',
    name: name.trim() || 'New Treasure',
    category,
    tier,
    origin,
    floorLevel,
    slot,
    attackBonus,
    damageDice: damageDice.trim(),
    acBonus,
    drBonus,
    baseGold,
    baseManaStones,
    notes: notes.trim(),
  };
  const prev1F = scaleTreasureForFloor(draftPreviewEntry, 1);
  const prev5F = scaleTreasureForFloor(draftPreviewEntry, 5);
  const prev10F = scaleTreasureForFloor(draftPreviewEntry, 10);

  return (
    <div className="dm-monsters-shell">
      <div className="rpg-spell-tabs dm-monsters-mobile-tabs" role="tablist" aria-label="DM Treasure Views">
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'catalog'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'catalog' ? 'active' : ''}`}
          onClick={() => setViewTab('catalog')}
        >
          Catalog ({catalog.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'forge'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'forge' ? 'active' : ''}`}
          onClick={() => setViewTab('forge')}
        >
          {editingId ? '✏️ Edit Item' : '+ Item Forge'}
        </button>
      </div>

      <div className="dm-monsters-layout">
        {/* === TREASURE CATALOG BROWSER === */}
        <div className={`dm-monsters-col ${viewTab !== 'catalog' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel">
            <div className="panel-header">
              <h3>Treasure Catalog ({filtered.length})</h3>
              <div className="btn-row" style={{ gap: '6px' }}>
                <button
                  type="button"
                  className="btn btn-xs btn-purple"
                  disabled={manifesting}
                  onClick={() => void handleRandomFloorLoot()}
                >
                  🎲 Random {previewFloor}F
                </button>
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
            </div>

            <div className="dm-bestiary-toolbar">
              <input
                type="search"
                className="dm-bestiary-search"
                placeholder="Search weapons, armor, relics, skill books..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <div className="demo-chips">
                {(
                  [
                    { k: 'All', label: 'All' },
                    { k: 'weapon', label: 'Weapons' },
                    { k: 'armor', label: 'Armor' },
                    { k: 'relic', label: 'Relics' },
                    { k: 'skill_book', label: 'Skill Books' },
                    { k: 'consumable', label: 'Elixirs' },
                    { k: 'Manhwa', label: 'Manhwa' },
                    { k: 'D&D', label: 'D&D' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.k}
                    type="button"
                    className={`chip-btn ${filterMode === f.k ? 'active' : ''}`}
                    onClick={() => setFilterMode(f.k)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div id="dm-treasure-catalog-list" className="list-stack" style={{ maxHeight: '620px', overflowY: 'auto' }}>
              {filtered.length === 0 ? (
                <div className="muted small">
                  No treasures match your filter. Tap &ldquo;+ Item Forge&rdquo; or &ldquo;🎲 Random&rdquo; to forge one!
                </div>
              ) : (
                filtered.map((t) => {
                  const sc = scaleTreasureForFloor(t, previewFloor);
                  const isGranting = grantTreasureId === t.id;
                  return (
                    <div key={t.id} className="dm-bestiary-card">
                      <div className="dm-bestiary-head">
                        <div className="dm-bestiary-title">
                          <div className="rpg-recipe-icon-box" style={{ width: 34, height: 34, flexShrink: 0 }}>
                            <InventoryItemSvg item={toPreviewInventoryItem(sc)} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <strong>{t.name}</strong>
                            <div className="dm-bestiary-tags">
                              <span className={`tag ${getItemTierTagClass(sc.tier)}`}>{sc.tier}</span>
                              <span className={`tag ${getItemCategoryTagClass(t.category)}`}>
                                {formatItemCategory(t.category)}
                              </span>
                              <span className={`tag ${t.origin === 'Manhwa' ? 'tag-purple' : t.origin === 'D&D' ? 'tag-cyan' : 'tag-gold'}`}>
                                {t.origin || 'Custom'}
                              </span>
                              <span className="tag tag-outline">Base {t.floorLevel}F</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="dm-bestiary-vitals">
                        <span className="dm-loot-pill is-floor">{previewFloor}F</span>
                        {sc.damageDice ? <span className="dm-loot-pill is-dmg">⚔️ {sc.damageDice}</span> : null}
                        {sc.attackBonus > 0 ? <span className="dm-loot-pill is-hit">🎯 +{sc.attackBonus} Hit</span> : null}
                        {sc.acBonus > 0 ? <span className="dm-loot-pill is-def">🛡️ +{sc.acBonus} AC</span> : null}
                        {sc.drBonus > 0 ? <span className="dm-loot-pill is-def">🔰 +{sc.drBonus} DR</span> : null}
                        <span className="dm-loot-pill is-gold">🪙 {sc.scaledGold}G</span>
                        <span className="dm-loot-pill is-stone">💎 {sc.scaledManaStones} Stones</span>
                      </div>

                      {t.notes && (
                        <div className="dm-loot-traits-row">
                          {parseTreasureNotePills(t.notes).map((pill, idx) => (
                            <span key={`${t.id}-np-${idx}`} className={`dm-loot-pill is-${pill.kind}`}>
                              {pill.icon} {pill.text}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="dm-bestiary-actions">
                        <button
                          type="button"
                          className={`btn btn-xs ${isGranting ? 'btn-gold' : 'btn-outline'}`}
                          onClick={() => {
                            if (isGranting) {
                              setGrantTreasureId(null);
                            } else {
                              setGrantTreasureId(t.id);
                              setGrantTargetCharId(characters[0]?.id || 'all');
                            }
                          }}
                        >
                          🎁 Grant
                        </button>
                        {activePresentedBeat && (
                          <button
                            type="button"
                            className="btn btn-xs btn-cyan"
                            onClick={async () => {
                              const res = await sendAction<{ ok?: boolean; chest?: { name: string } }>('treasure_action', {
                                subAction: 'drop_chest_to_beat',
                                id: t.id,
                                beatId: activePresentedBeat.id,
                                floor: previewFloor,
                              });
                              if (res?.ok) {
                                pushLocalToast({
                                  title: 'CHEST DROPPED!',
                                  message: `Placed ${res.chest?.name || t.name} in "${activePresentedBeat.title}".`,
                                  category: 'loot',
                                });
                              }
                            }}
                          >
                            📦 Drop Chest
                          </button>
                        )}
                        <button type="button" className="btn btn-xs btn-outline" onClick={() => loadTreasureIntoForge(t, false)}>
                          Edit
                        </button>
                        <button type="button" className="btn btn-xs btn-outline" onClick={() => loadTreasureIntoForge(t, true)}>
                          Clone
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={() => sendAction('treasure_action', { subAction: 'remove', id: t.id })}
                        >
                          Remove
                        </button>
                      </div>

                      {isGranting && (
                        <div className="dm-npc-deploy-drawer">
                          <div className="btn-row" style={{ gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <select
                              value={grantTargetCharId}
                              onChange={(e) => setGrantTargetCharId(e.target.value)}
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
                                const res = await sendAction<{ ok?: boolean; itemName?: string }>('treasure_action', {
                                  subAction: 'grant_to_character',
                                  id: t.id,
                                  characterId: grantTargetCharId,
                                  floor: previewFloor,
                                });
                                if (res?.ok) {
                                  setGrantTreasureId(null);
                                  pushLocalToast({
                                    title: 'TREASURE GRANTED',
                                    message: `Awarded ${res.itemName || t.name} (${previewFloor}F)!`,
                                    category: 'loot',
                                  });
                                }
                              }}
                            >
                              ✓ Grant ({previewFloor}F)
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* === ITEM FORGE === */}
        <div className={`dm-monsters-col ${viewTab !== 'forge' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel card-glow-gold">
            <div className="panel-header">
              <h3>{editingId ? `Edit: ${name || 'Treasure'}` : 'Treasure Forge'}</h3>
              <div className="btn-row">
                {editingId && (
                  <button type="button" className="btn btn-xs btn-outline" onClick={resetForm}>
                    Cancel Edit
                  </button>
                )}
                <span className="tag tag-gold">FLOOR-SCALED</span>
              </div>
            </div>

            {/* 1-Line Prompt Manifest */}
            <div className="dm-manifest-bar mb-xs">
              <input
                type="text"
                placeholder="Describe loot (e.g. Volcanic Obsidian Greatsword of the Boar Warlord)"
                value={forgePrompt}
                onChange={(e) => setForgePrompt(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-gold"
                disabled={manifesting}
                onClick={() => void handleManifestTreasure()}
              >
                {manifesting ? 'Forging...' : '✨ Manifest'}
              </button>
            </div>

            {/* 1-Tap Archetype Presets */}
            <div className="dm-archetype-row mb-xs">
              {TREASURE_ARCHETYPES.map((arch) => (
                <button
                  key={arch.id}
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setCategory(arch.category);
                    setSlot(arch.slot);
                    setAttackBonus(arch.attackBonus);
                    setDamageDice(arch.damageDice);
                    setAcBonus(arch.acBonus);
                    setDrBonus(arch.drBonus);
                    setBaseGold(arch.baseGold);
                    setBaseManaStones(arch.baseManaStones);
                  }}
                >
                  {arch.icon} {arch.label}
                </button>
              ))}
            </div>

            {/* Live Item Preview + 1F/5F/10F Scaling Strip */}
            <div className="dm-npc-preview-strip mb-xs" style={{ borderColor: 'rgba(251, 191, 36, 0.35)' }}>
              <div className="rpg-recipe-icon-box" style={{ width: 38, height: 38, flexShrink: 0 }}>
                <InventoryItemSvg item={toPreviewInventoryItem(draftPreviewEntry)} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <strong>{name.trim() || 'Unnamed Treasure'}</strong>
                  <span className={`tag ${getItemTierTagClass(tier)}`}>{tier}</span>
                  <span className={`tag ${getItemCategoryTagClass(category)}`}>{formatItemCategory(category)}</span>
                </div>
                <div className="dm-bestiary-vitals" style={{ marginTop: '4px' }}>
                  <span className="dm-loot-pill is-floor">1F: {prev1F.damageDice || `+${prev1F.acBonus} AC`} ({prev1F.scaledGold}G)</span>
                  <span className="dm-loot-pill is-hit">5F: {prev5F.damageDice || `+${prev5F.acBonus} AC`} ({prev5F.scaledGold}G)</span>
                  <span className="dm-loot-pill is-stone">10F: {prev10F.damageDice || `+${prev10F.acBonus} AC`} ({prev10F.scaledGold}G)</span>
                </div>
              </div>
            </div>

            {/* 3 Segmented Forge Sub-Tabs */}
            <div className="dm-forge-section-tabs" role="tablist" aria-label="Treasure Forge Sections">
              <button
                type="button"
                role="tab"
                aria-selected={forgeSection === 'core'}
                className={`dm-forge-section-btn ${forgeSection === 'core' ? 'active' : ''}`}
                onClick={() => setForgeSection('core')}
              >
                Core
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={forgeSection === 'stats'}
                className={`dm-forge-section-btn ${forgeSection === 'stats' ? 'active' : ''}`}
                onClick={() => setForgeSection('stats')}
              >
                Combat Stats
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={forgeSection === 'lore'}
                className={`dm-forge-section-btn ${forgeSection === 'lore' ? 'active' : ''}`}
                onClick={() => setForgeSection('lore')}
              >
                Value &amp; Lore
              </button>
            </div>

            <form id="dm-treasure-add-form" className="stack-form" onSubmit={handleSaveTreasure}>
              {forgeSection === 'core' && (
                <>
                  <div className="grid-2">
                    <label>
                      <span>Item / Skill Book Name</span>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Black March Needle"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Category</span>
                      <select
                        value={category}
                        onChange={(e) => {
                          const c = e.target.value as TreasureEntry['category'];
                          setCategory(c);
                          if (c === 'weapon') setSlot('mainHand');
                          else if (c === 'armor') setSlot('body');
                          else if (c === 'relic') setSlot('relic');
                          else setSlot('');
                        }}
                      >
                        <option value="weapon">Weapon (Equipment)</option>
                        <option value="armor">Armor / Shield (Equipment)</option>
                        <option value="relic">Relic / Accessory (Equipment)</option>
                        <option value="skill_book">Skill Book</option>
                        <option value="consumable">Consumable</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid-2">
                    <label>
                      <span>Item Tier</span>
                      <select value={tier} onChange={(e) => setTier(e.target.value as ChestTier)}>
                        {CHEST_TIERS.map((ct) => (
                          <option key={ct} value={ct}>
                            {ct} Tier
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Origin</span>
                      <select value={origin} onChange={(e) => setOrigin(e.target.value as typeof origin)}>
                        <option value="Custom">Custom</option>
                        <option value="Manhwa">Manhwa</option>
                        <option value="D&amp;D">D&amp;D</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid-2">
                    <label>
                      <span>Base Floor Level</span>
                      <select value={floorLevel} onChange={(e) => setFloorLevel(Number(e.target.value || 1))}>
                        {unlockedFloors.length > 0 ? (
                          unlockedFloors.map((fl) => (
                            <option key={fl.number} value={fl.number}>
                              {fl.number}F • {getFloorThemeLabel(fl.theme)}
                            </option>
                          ))
                        ) : (
                          <option value={1}>1F</option>
                        )}
                      </select>
                    </label>
                    <label>
                      <span>Equip Slot</span>
                      <select
                        value={slot}
                        onChange={(e) => setSlot(e.target.value as EquipmentSlot | '')}
                        disabled={category === 'skill_book' || category === 'consumable'}
                      >
                        <option value="">None</option>
                        <option value="mainHand">Main Hand</option>
                        <option value="offHand">Off Hand</option>
                        <option value="head">Head</option>
                        <option value="body">Body</option>
                        <option value="boots">Boots</option>
                        <option value="relic">Relic</option>
                      </select>
                    </label>
                  </div>
                </>
              )}

              {forgeSection === 'stats' && (
                <div className="grid-2">
                  <label>
                    <span>Atk Bonus</span>
                    <input type="number" min={0} value={attackBonus} onChange={(e) => setAttackBonus(Number(e.target.value || 0))} />
                  </label>
                  <label>
                    <span>Damage Dice</span>
                    <input type="text" placeholder="e.g. 2d6+2" value={damageDice} onChange={(e) => setDamageDice(e.target.value)} />
                  </label>
                  <label>
                    <span>AC Bonus</span>
                    <input type="number" min={0} value={acBonus} onChange={(e) => setAcBonus(Number(e.target.value || 0))} />
                  </label>
                  <label>
                    <span>DR Bonus</span>
                    <input type="number" min={0} value={drBonus} onChange={(e) => setDrBonus(Number(e.target.value || 0))} />
                  </label>
                </div>
              )}

              {forgeSection === 'lore' && (
                <>
                  <div className="grid-2">
                    <label>
                      <span>Base Gold Value</span>
                      <input type="number" min={0} value={baseGold} onChange={(e) => setBaseGold(Number(e.target.value || 0))} />
                    </label>
                    <label>
                      <span>Base Mana Stones</span>
                      <input
                        type="number"
                        min={0}
                        value={baseManaStones}
                        onChange={(e) => setBaseManaStones(Number(e.target.value || 0))}
                      />
                    </label>
                  </div>
                  <label>
                    <span>Lore / Skill Book Effect Note</span>
                    <textarea
                      rows={3}
                      placeholder="e.g. Teaches Shadow Step or pierces armor for Adventurers..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </label>
                </>
              )}

              <button type="submit" className="btn btn-gold btn-lg">
                {editingId ? 'Save Treasure Changes' : 'Save Treasure to Catalog'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
