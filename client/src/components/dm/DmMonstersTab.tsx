import React, { useState } from 'react';
import {
  CHEST_TIERS,
  MONSTER_ATTACK_AREAS,
  MONSTER_ICON_IDS,
  TOKEN_ICON_META,
  UNIT_EFFECT_KINDS,
  UNIT_EFFECT_META,
  formatItemCategory,
  formatMonsterAttackArea,
  formatUnitEffectSpec,
  getDefaultLootTableForMonster,
  getDefaultSkillsForMonster,
  getItemCategoryTagClass,
  getItemTierTagClass,
  getMonsterXpReward,
  inferDefaultAttackAreaForMonster,
  isCombatBeat,
  scaleLootDropForFloor,
  scaleMonsterForFloor,
  scaleMonsterSkillForFloor,
  shouldMonsterDropChest,
  type BeatEncounterSpec,
  type BestiaryEntry,
  type BestiaryLootDrop,
  type ChestTier,
  type MonsterAttackArea,
  type MonsterIconId,
  type MonsterSkill,
  type UnitEffectKind,
  type UnitEffectSpec,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { TokenIconSvg } from '../common/TokenIconSvg';

type BestiaryFilter = 'All' | 'Manhwa' | 'D&D' | 'Boss' | 'Custom';
type MonsterViewTab = 'bestiary' | 'forge';
type ForgeSection = 'core' | 'combat' | 'skills' | 'loot';
type MonsterArchetypeId = 'skirmisher' | 'ranged' | 'brute' | 'caster' | 'boss';

interface ArchetypePreset {
  id: MonsterArchetypeId;
  label: string;
  icon: string;
  category: 'Custom' | 'Boss';
  maxHp: number;
  ac: number;
  dr: number;
  rangeSpaces: number;
  attackArea: MonsterAttackArea;
  attackFormula: string;
  damageFormula: string;
  dropsChest?: 'auto' | 'yes' | 'no';
  chestTier?: ChestTier;
}

const ARCHETYPE_PRESETS: ArchetypePreset[] = [
  {
    id: 'skirmisher',
    label: 'Skirmisher',
    icon: '🗡️',
    category: 'Custom',
    maxHp: 24,
    ac: 14,
    dr: 0,
    rangeSpaces: 1,
    attackArea: 'single',
    attackFormula: '1d20+5',
    damageFormula: '1d8+2',
  },
  {
    id: 'ranged',
    label: 'Ranged',
    icon: '🏹',
    category: 'Custom',
    maxHp: 20,
    ac: 13,
    dr: 0,
    rangeSpaces: 5,
    attackArea: 'single',
    attackFormula: '1d20+5',
    damageFormula: '1d6+2',
  },
  {
    id: 'brute',
    label: 'Brute',
    icon: '🛡️',
    category: 'Custom',
    maxHp: 40,
    ac: 15,
    dr: 2,
    rangeSpaces: 1,
    attackArea: 'cleave_3',
    attackFormula: '1d20+5',
    damageFormula: '1d10+3',
  },
  {
    id: 'caster',
    label: 'Caster',
    icon: '🔮',
    category: 'Custom',
    maxHp: 22,
    ac: 12,
    dr: 0,
    rangeSpaces: 4,
    attackArea: 'ranged_aoe',
    attackFormula: '1d20+5',
    damageFormula: '1d8+2',
  },
  {
    id: 'boss',
    label: 'Boss',
    icon: '👑',
    category: 'Boss',
    maxHp: 64,
    ac: 16,
    dr: 2,
    rangeSpaces: 2,
    attackArea: 'cleave_3',
    attackFormula: '1d20+7',
    damageFormula: '2d6+4',
    dropsChest: 'yes',
    chestTier: 'Epic',
  },
];

interface ManifestedMonsterDraft {
  name: string;
  category: 'Manhwa' | 'D&D' | 'Boss' | 'Custom';
  iconId?: MonsterIconId;
  maxHp: number;
  ac: number;
  dr: number;
  rangeSpaces: number;
  attackArea?: MonsterAttackArea;
  attackAreaModifier?: number;
  attackFormula: string;
  damageFormula: string;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  dropsChest?: boolean;
  chestTier?: ChestTier;
  notes?: string;
  skills?: MonsterSkill[];
  lootTable?: BestiaryLootDrop[];
  archetype?: MonsterArchetypeId;
  usedAi?: boolean;
}

export function DmMonstersTab() {
  const { state, sendAction, pushLocalToast, setActiveBeatDetailId } = useVtt();

  const [monsterViewTab, setMonsterViewTab] = useState<MonsterViewTab>('bestiary');
  const [forgeSection, setForgeSection] = useState<ForgeSection>('core');
  const [forgePrompt, setForgePrompt] = useState('');
  const [manifesting, setManifesting] = useState(false);
  const [activeArchetype, setActiveArchetype] = useState<MonsterArchetypeId | ''>('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<'Manhwa' | 'D&D' | 'Boss' | 'Custom'>('Custom');
  const [iconId, setIconId] = useState<MonsterIconId | ''>('');
  const [maxHp, setMaxHp] = useState(32);
  const [ac, setAc] = useState(14);
  const [dr, setDr] = useState(1);
  const [rangeSpaces, setRangeSpaces] = useState(2);
  const [attackArea, setAttackArea] = useState<MonsterAttackArea | ''>('');
  const [attackAreaModifier, setAttackAreaModifier] = useState(0);
  const [attackFormula, setAttackFormula] = useState('1d20+5');
  const [damageFormula, setDamageFormula] = useState('1d8+3');
  const [healFormula, setHealFormula] = useState('');
  const [effectKind, setEffectKind] = useState<UnitEffectKind | ''>('');
  const [effectPotency, setEffectPotency] = useState(3);
  const [effectDuration, setEffectDuration] = useState(2);
  const [notes, setNotes] = useState('');
  const [dropsChestMode, setDropsChestMode] = useState<'auto' | 'yes' | 'no'>('auto');
  const [chestTier, setChestTier] = useState<ChestTier>('Rare');
  const [lootDrops, setLootDrops] = useState<BestiaryLootDrop[]>([]);
  const [dropName, setDropName] = useState('');
  const [dropCat, setDropCat] = useState<BestiaryLootDrop['category']>('material');
  const [dropChance, setDropChance] = useState(50);
  const [dropGold, setDropGold] = useState(20);
  const [dropStones, setDropStones] = useState(1);
  const [dropMinFloor, setDropMinFloor] = useState(1);

  const [monsterSkills, setMonsterSkills] = useState<MonsterSkill[]>([]);
  const [skName, setSkName] = useState('');
  const [skDmg, setSkDmg] = useState('2d6+3');
  const [skAtk, setSkAtk] = useState(6);
  const [skBaseUses, setSkBaseUses] = useState(1);
  const [skMinFloor, setSkMinFloor] = useState(1);
  const [skDesc, setSkDesc] = useState('');
  const [skAttackArea, setSkAttackArea] = useState<MonsterAttackArea | ''>('');
  const [skAreaMod, setSkAreaMod] = useState(0);
  const [skHealFormula, setSkHealFormula] = useState('');
  const [skEffectKind, setSkEffectKind] = useState<UnitEffectKind | ''>('');
  const [skEffectPotency, setSkEffectPotency] = useState(3);
  const [skEffectDuration, setSkEffectDuration] = useState(2);

  const [filterCat, setFilterCat] = useState<BestiaryFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewFloor, setPreviewFloor] = useState(1);
  const [expandedBestiaryIds, setExpandedBestiaryIds] = useState<Record<string, boolean>>({});
  const [encounterGroup, setEncounterGroup] = useState<Array<{ bestiaryId: string; qty: number }>>([]);
  const [groupBusy, setGroupBusy] = useState(false);

  if (!state) return null;

  const bestiary = state.bestiary || [];
  const activeCombatBeat = (state.storyBeats || [])
    .slice()
    .reverse()
    .find((b) => b.presented && b.status === 'active' && isCombatBeat(b));

  const queryLower = searchQuery.trim().toLowerCase();
  const filtered = bestiary.filter((b) => {
    const catMatch = filterCat === 'All' || (b.category || 'Custom') === filterCat;
    const textMatch =
      !queryLower ||
      b.name.toLowerCase().includes(queryLower) ||
      (b.notes || '').toLowerCase().includes(queryLower);
    return catMatch && textMatch;
  });

  const resetForm = () => {
    setEditingId(null);
    setForgePrompt('');
    setActiveArchetype('');
    setForgeSection('core');
    setName('');
    setCategory('Custom');
    setIconId('');
    setMaxHp(32);
    setAc(14);
    setDr(1);
    setRangeSpaces(2);
    setAttackArea('');
    setAttackAreaModifier(0);
    setAttackFormula('1d20+5');
    setDamageFormula('1d8+3');
    setHealFormula('');
    setEffectKind('');
    setEffectPotency(3);
    setEffectDuration(2);
    setNotes('');
    setDropsChestMode('auto');
    setChestTier('Rare');
    setLootDrops([]);
    setMonsterSkills([]);
  };

  const loadDraftIntoForge = (d: ManifestedMonsterDraft, opts?: { switchToForge?: boolean }) => {
    setEditingId(null);
    setName(d.name || '');
    setCategory(d.category || 'Custom');
    setIconId(d.iconId || '');
    setMaxHp(d.maxHp || 24);
    setAc(d.ac || 13);
    setDr(d.dr || 0);
    setRangeSpaces(d.rangeSpaces || 1);
    setAttackArea(d.attackArea || '');
    setAttackAreaModifier(Number(d.attackAreaModifier || 0));
    setAttackFormula(d.attackFormula || '1d20+5');
    setDamageFormula(d.damageFormula || '1d8+2');
    setHealFormula(d.healFormula || '');
    setEffectKind(d.effectSpec?.kind || '');
    setEffectPotency(d.effectSpec?.potency || 3);
    setEffectDuration(d.effectSpec?.duration || 2);
    setNotes(d.notes || '');
    setDropsChestMode(d.dropsChest === true ? 'yes' : d.dropsChest === false ? 'no' : 'auto');
    setChestTier(d.chestTier || (d.category === 'Boss' ? 'Epic' : 'Rare'));
    setMonsterSkills((d.skills || []).map((s) => ({ ...s })));
    setLootDrops((d.lootTable || []).map((l) => ({ ...l })));
    if (d.archetype) setActiveArchetype(d.archetype);
    if (opts?.switchToForge) setMonsterViewTab('forge');
  };

  const applyArchetypePreset = (preset: ArchetypePreset) => {
    setActiveArchetype(preset.id);
    setCategory(preset.category);
    setMaxHp(preset.maxHp);
    setAc(preset.ac);
    setDr(preset.dr);
    setRangeSpaces(preset.rangeSpaces);
    setAttackArea(preset.attackArea);
    setAttackFormula(preset.attackFormula);
    setDamageFormula(preset.damageFormula);
    if (preset.dropsChest) setDropsChestMode(preset.dropsChest);
    if (preset.chestTier) setChestTier(preset.chestTier);
  };

  const handleManifestMonster = async () => {
    if (manifesting) return;
    setManifesting(true);
    try {
      const res = await sendAction<{ draft?: ManifestedMonsterDraft }>('bestiary_action', {
        subAction: 'manifest_monster',
        prompt: forgePrompt.trim(),
        ...(activeArchetype ? { archetype: activeArchetype } : {}),
        floor: previewFloor,
      });
      if (res?.draft) {
        loadDraftIntoForge(res.draft, { switchToForge: true });
        pushLocalToast({
          title: 'MONSTER MANIFESTED',
          message: `Staged "${res.draft.name}" in Monster Forge — review or Save to Bestiary.`,
          category: 'info',
        });
      }
    } finally {
      setManifesting(false);
    }
  };

  const handleRandomFloorMonster = async () => {
    if (manifesting) return;
    setManifesting(true);
    try {
      const res = await sendAction<{ draft?: ManifestedMonsterDraft }>('bestiary_action', {
        subAction: 'random_floor_monster',
        floor: previewFloor,
        ...(activeArchetype ? { archetype: activeArchetype } : {}),
      });
      if (res?.draft) {
        loadDraftIntoForge(res.draft, { switchToForge: true });
        pushLocalToast({
          title: `${previewFloor}F RANDOM MONSTER`,
          message: `Rolled "${res.draft.name}" (${res.draft.archetype || 'custom'}) into Monster Forge.`,
          category: 'info',
        });
      }
    } finally {
      setManifesting(false);
    }
  };

  const handleLoadBestiaryEntry = (b: BestiaryEntry, mode: 'edit' | 'clone') => {
    const rawLoot = getDefaultLootTableForMonster(b);
    const rawSkills = getDefaultSkillsForMonster(b);
    setEditingId(mode === 'edit' ? b.id : null);
    setName(mode === 'clone' ? `${b.name} Variant` : b.name);
    setCategory(b.category || 'Custom');
    setIconId((b.iconId as MonsterIconId) || '');
    setMaxHp(b.maxHp);
    setAc(b.ac);
    setDr(b.dr);
    setRangeSpaces(b.rangeSpaces);
    setAttackArea(b.attackArea || '');
    setAttackAreaModifier(Number(b.attackAreaModifier || 0));
    setAttackFormula(b.attackFormula);
    setDamageFormula(b.damageFormula);
    setHealFormula(b.healFormula || '');
    setEffectKind(b.effectSpec?.kind || '');
    setEffectPotency(b.effectSpec?.potency || 3);
    setEffectDuration(b.effectSpec?.duration || 2);
    setNotes(b.notes || '');
    setDropsChestMode(b.dropsChest === true ? 'yes' : b.dropsChest === false ? 'no' : 'auto');
    setChestTier(b.chestTier || (b.category === 'Boss' ? 'Epic' : 'Rare'));
    setLootDrops(rawLoot.map((d) => ({ ...d })));
    setMonsterSkills(rawSkills.map((s) => ({ ...s })));
    setForgeSection('core');
    setMonsterViewTab('forge');
  };

  const handleAddMonster = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!name.trim()) return;
    const isEdit = Boolean(editingId);
    const builtEffectSpec: UnitEffectSpec | null = effectKind
      ? {
          kind: effectKind,
          potency: Math.max(1, effectPotency),
          duration: Math.max(1, effectDuration),
          target: UNIT_EFFECT_META[effectKind].defaultTarget,
        }
      : null;
    const res = await sendAction<{ ok?: boolean }>('bestiary_action', {
      subAction: isEdit ? 'update' : 'add',
      id: editingId || undefined,
      name: name.trim(),
      category,
      ...(iconId ? { iconId } : {}),
      maxHp,
      ac,
      dr,
      rangeSpaces,
      ...(attackArea ? { attackArea } : {}),
      attackAreaModifier,
      attackFormula: attackFormula.trim() || '1d20+5',
      damageFormula: damageFormula.trim() || '1d8+3',
      healFormula: healFormula.trim() || undefined,
      effectSpec: builtEffectSpec,
      notes: notes.trim(),
      ...(dropsChestMode === 'yes' ? { dropsChest: true } : dropsChestMode === 'no' ? { dropsChest: false } : {}),
      ...(dropsChestMode !== 'no' ? { chestTier } : {}),
      lootTable: lootDrops,
      skills: monsterSkills,
    });
    if (res?.ok) {
      pushLocalToast({
        title: isEdit ? 'MONSTER UPDATED' : 'MONSTER ADDED TO BESTIARY',
        message: `${name.trim()} (${category}) ${isEdit ? 'updated' : 'is now available in Story Beat Encounters'}.`,
        category: 'loot',
      });
      resetForm();
      setMonsterViewTab('bestiary');
    }
  };

  const handleQuickSpawnSingle = async (b: BestiaryEntry) => {
    if (!activeCombatBeat) {
      pushLocalToast({
        title: 'NO ACTIVE COMBAT BEAT',
        message: 'Present a Combat Beat first, or use "+ Group" to create a new Combat Beat.',
        category: 'warning',
      });
      return;
    }
    const res = await sendAction<{ ok?: boolean; beatId?: string }>('bestiary_action', {
      subAction: 'quick_spawn_to_beat',
      bestiaryId: b.id,
      beatId: activeCombatBeat.id,
      qty: 1,
    });
    if (res?.ok) {
      pushLocalToast({
        title: 'MONSTER SPAWNED',
        message: `Spawned ${b.name} into "${activeCombatBeat.title}".`,
        category: 'combat',
      });
    }
  };

  const addToEncounterGroup = (bestiaryId: string) => {
    setEncounterGroup((prev) => {
      const existing = prev.find((g) => g.bestiaryId === bestiaryId);
      if (existing) {
        return prev.map((g) => (g.bestiaryId === bestiaryId ? { ...g, qty: Math.min(8, g.qty + 1) } : g));
      }
      return [...prev, { bestiaryId, qty: 1 }];
    });
  };

  const updateGroupQty = (bestiaryId: string, delta: number) => {
    setEncounterGroup((prev) =>
      prev
        .map((g) => (g.bestiaryId === bestiaryId ? { ...g, qty: Math.min(8, g.qty + delta) } : g))
        .filter((g) => g.qty > 0),
    );
  };

  const handleSpawnGroupToActiveBeat = async () => {
    if (groupBusy || encounterGroup.length === 0 || !activeCombatBeat) return;
    setGroupBusy(true);
    try {
      let totalSpawned = 0;
      for (const g of encounterGroup) {
        const res = await sendAction<{ ok?: boolean; spawned?: unknown[] }>('bestiary_action', {
          subAction: 'quick_spawn_to_beat',
          bestiaryId: g.bestiaryId,
          beatId: activeCombatBeat.id,
          qty: g.qty,
        });
        if (res?.ok) totalSpawned += (res.spawned || []).length;
      }
      setEncounterGroup([]);
      pushLocalToast({
        title: 'ENCOUNTER GROUP SPAWNED',
        message: `Spawned ${totalSpawned} monster(s) into "${activeCombatBeat.title}".`,
        category: 'combat',
      });
    } finally {
      setGroupBusy(false);
    }
  };

  const handleCreateCombatBeatFromGroup = async () => {
    if (groupBusy || encounterGroup.length === 0) return;
    setGroupBusy(true);
    try {
      const encounters: BeatEncounterSpec[] = [];
      const summaryParts: string[] = [];
      for (const g of encounterGroup) {
        const entry = bestiary.find((b) => b.id === g.bestiaryId);
        if (!entry) continue;
        summaryParts.push(g.qty > 1 ? `${g.qty} ${entry.name}s` : entry.name);
        const scaled = scaleMonsterForFloor(entry, previewFloor);
        for (let i = 0; i < g.qty; i += 1) {
          encounters.push({
            name: g.qty > 1 ? `${entry.name} #${i + 1}` : entry.name,
            floor: previewFloor,
            maxHp: scaled.maxHp,
            ac: scaled.ac,
            dr: scaled.dr,
            rangeSpaces: entry.rangeSpaces,
            iconId: entry.iconId,
            attackArea: entry.attackArea,
            attackAreaModifier: entry.attackAreaModifier,
            attackFormula: scaled.attackFormula,
            damageFormula: scaled.damageFormula,
            dropsChest: entry.dropsChest,
            chestTier: entry.chestTier,
            skills: entry.skills,
            startX: null,
            startY: null,
          });
        }
      }
      if (encounters.length === 0) return;

      const floorObj = (state.map?.floors || []).find((f) => Number(f.number) === previewFloor);
      const biome = floorObj?.theme || 'forest';
      const titleText = `${previewFloor}F • ${summaryParts.join(' & ')}`.slice(0, 68);
      const addRes = await sendAction<{ beat?: { id: string; arena?: { tokens?: Array<{ type?: string }> } } }>('story_action', {
        subAction: 'add_beat',
        beatType: 'combat',
        title: titleText,
        floor: previewFloor,
        xpReward: 0,
        maxRounds: 20,
        gridSize: 20,
        biome,
        narration: `Adventurers encounter ${summaryParts.join(' and ')} on Floor ${previewFloor}!`,
        presentNow: true,
        encounters,
        arenaPrompt: `${biome} ${summaryParts.join(' ')}`,
      });
      if (addRes?.beat?.id) {
        const alreadySpawned = (addRes.beat.arena?.tokens || []).some((t) => t.type === 'monster');
        if (!alreadySpawned) {
          await sendAction('story_action', { subAction: 'spawn_beat_monsters', beatId: addRes.beat.id });
        }
        setEncounterGroup([]);
        setActiveBeatDetailId(addRes.beat.id);
        pushLocalToast({
          title: 'COMBAT BEAT LAUNCHED',
          message: `Created "${titleText}" with ${encounters.length} monsters.`,
          category: 'combat',
        });
      }
    } finally {
      setGroupBusy(false);
    }
  };

  // Live preview scaling for the Forge preview card
  const previewBase = {
    name: name.trim() || 'New Monster',
    category,
    maxHp,
    ac,
    dr,
    rangeSpaces,
    attackArea: attackArea || undefined,
    attackAreaModifier,
    attackFormula: attackFormula.trim() || '1d20+5',
    damageFormula: damageFormula.trim() || '1d8+3',
  };
  const preview1F = scaleMonsterForFloor(previewBase, 1);
  const preview5F = scaleMonsterForFloor(previewBase, 5);
  const preview10F = scaleMonsterForFloor(previewBase, 10);

  const totalGroupCount = encounterGroup.reduce((sum, g) => sum + g.qty, 0);
  const totalGroupXp = totalGroupCount * getMonsterXpReward(previewFloor);

  return (
    <div className="dm-monsters-shell">
      <div className="rpg-spell-tabs dm-monsters-mobile-tabs" role="tablist" aria-label="DM Monsters Views">
        <button
          type="button"
          role="tab"
          aria-selected={monsterViewTab === 'bestiary'}
          className={`rpg-spell-tab-btn readonly-allow ${monsterViewTab === 'bestiary' ? 'active' : ''}`}
          onClick={() => setMonsterViewTab('bestiary')}
        >
          Bestiary ({bestiary.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={monsterViewTab === 'forge'}
          className={`rpg-spell-tab-btn readonly-allow ${monsterViewTab === 'forge' ? 'active' : ''}`}
          onClick={() => setMonsterViewTab('forge')}
        >
          {editingId ? '✏️ Edit Monster' : '+ Forge'}
        </button>
      </div>

      <div className="dm-monsters-layout">
        {/* === BESTIARY BROWSER === */}
        <div className={`dm-monsters-col ${monsterViewTab !== 'bestiary' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel">
            <div className="panel-header">
              <h3>Bestiary ({filtered.length})</h3>
              <div className="btn-row" style={{ gap: '6px' }}>
                <button
                  type="button"
                  className="btn btn-xs btn-purple"
                  disabled={manifesting}
                  onClick={() => void handleRandomFloorMonster()}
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
                    style={{ width: '58px', minHeight: '30px', padding: '2px 6px' }}
                  />
                  <span className="small muted">F</span>
                </label>
              </div>
            </div>

            <div className="dm-bestiary-toolbar">
              <input
                type="search"
                className="dm-bestiary-search"
                placeholder="Search monsters by name or trait..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <div className="demo-chips">
                {(['All', 'Manhwa', 'D&D', 'Boss', 'Custom'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`chip-btn ${filterCat === cat ? 'active' : ''}`}
                    onClick={() => setFilterCat(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {encounterGroup.length > 0 && (
              <div className="dm-encounter-tray">
                <div className="dm-encounter-tray-head">
                  <strong>
                    ⚔️ Quick Encounter Group ({totalGroupCount} • {previewFloor}F • +{totalGroupXp} XP)
                  </strong>
                  <button type="button" className="btn btn-xs btn-outline" onClick={() => setEncounterGroup([])}>
                    Clear
                  </button>
                </div>
                <div className="dm-encounter-chips">
                  {encounterGroup.map((g) => {
                    const entry = bestiary.find((b) => b.id === g.bestiaryId);
                    if (!entry) return null;
                    return (
                      <div key={g.bestiaryId} className="dm-encounter-chip">
                        <span>
                          {g.qty}× <b>{entry.name}</b>
                        </span>
                        <button type="button" onClick={() => updateGroupQty(g.bestiaryId, -1)} aria-label="Decrease">
                          −
                        </button>
                        <button type="button" onClick={() => updateGroupQty(g.bestiaryId, 1)} aria-label="Increase">
                          +
                        </button>
                      </div>
                    );
                  })}
                </div>
                <div className="dm-encounter-tray-actions">
                  <button
                    type="button"
                    className="btn btn-xs btn-gold"
                    disabled={groupBusy}
                    onClick={() => void handleCreateCombatBeatFromGroup()}
                  >
                    ⚔️ Create &amp; Launch Combat Beat
                  </button>
                  {activeCombatBeat && (
                    <button
                      type="button"
                      className="btn btn-xs btn-crimson"
                      disabled={groupBusy}
                      onClick={() => void handleSpawnGroupToActiveBeat()}
                    >
                      ⚡ Spawn to {activeCombatBeat.title}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div id="dm-bestiary-list" className="list-stack" style={{ maxHeight: '620px', overflowY: 'auto' }}>
              {filtered.length === 0 ? (
                <div className="muted small">No monsters match your search. Tap "+ Forge" or "🎲 Random" to create one!</div>
              ) : (
                filtered.map((b) => {
                  const scaled = scaleMonsterForFloor(b, previewFloor);
                  const xp = getMonsterXpReward(previewFloor);
                  const rawLoot = getDefaultLootTableForMonster(b);
                  const scaledLoot = rawLoot.map((d) => scaleLootDropForFloor(d, previewFloor, b.category === 'Boss'));
                  const rawSkills = getDefaultSkillsForMonster(b);
                  const scaledSkills = rawSkills.map((s) => scaleMonsterSkillForFloor(s, previewFloor));
                  const isExpanded = Boolean(expandedBestiaryIds[b.id]);

                  return (
                    <div key={b.id} className="dm-bestiary-card">
                      <div className="dm-bestiary-head">
                        <div className="dm-bestiary-title">
                          <TokenIconSvg type="monster" name={b.name} iconId={b.iconId} category={b.category} size={26} />
                          <div>
                            <strong>{b.name}</strong>
                            <div className="dm-bestiary-tags">
                              <span
                                className={`tag ${
                                  b.category === 'Boss'
                                    ? 'tag-crimson'
                                    : b.category === 'Manhwa'
                                      ? 'tag-purple'
                                      : 'tag-cyan'
                                }`}
                              >
                                {b.category || 'Custom'}
                              </span>
                              {shouldMonsterDropChest(b) && <span className="tag tag-gold">CHEST</span>}
                              <span className="tag tag-outline">
                                {formatMonsterAttackArea(inferDefaultAttackAreaForMonster(b), b.attackAreaModifier || 0)}
                              </span>
                            </div>
                          </div>
                        </div>
                        <span className="tag tag-gold">+{xp} XP</span>
                      </div>

                      <div className="dm-bestiary-stats-line">
                        <span>HP <b>{scaled.maxHp}</b></span>
                        <span>AC <b>{scaled.ac}</b></span>
                        <span>DR <b>{scaled.dr}</b></span>
                        <span>Hit <code>{scaled.attackFormula}</code></span>
                        <span>Dmg <code>{scaled.damageFormula}</code></span>
                        <span>{b.rangeSpaces} Sp</span>
                      </div>

                      {(b.healFormula || b.effectSpec || b.notes) && (
                        <div className="dm-bestiary-traits">
                          {b.healFormula && <span className="tag tag-green">Heal {b.healFormula}</span>}
                          {b.effectSpec && (
                            <span
                              className={`tag ${
                                UNIT_EFFECT_META[b.effectSpec.kind]?.category === 'buff' ? 'tag-green' : 'tag-crimson'
                              }`}
                            >
                              {formatUnitEffectSpec(b.effectSpec)}
                            </span>
                          )}
                          {b.notes && <span className="small muted">{b.notes}</span>}
                        </div>
                      )}

                      <div className="dm-bestiary-actions">
                        <button
                          type="button"
                          className="btn btn-xs btn-cyan"
                          onClick={() => addToEncounterGroup(b.id)}
                        >
                          + Group
                        </button>
                        {activeCombatBeat && (
                          <button
                            type="button"
                            className="btn btn-xs btn-crimson"
                            onClick={() => void handleQuickSpawnSingle(b)}
                          >
                            ⚡ Spawn
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => handleLoadBestiaryEntry(b, 'clone')}
                        >
                          Clone
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => handleLoadBestiaryEntry(b, 'edit')}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={() => sendAction('bestiary_action', { subAction: 'remove', id: b.id })}
                        >
                          Remove
                        </button>
                      </div>

                      <button
                        type="button"
                        className="dm-bestiary-expand-btn"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setExpandedBestiaryIds((prev) => ({ ...prev, [b.id]: !prev[b.id] }))
                        }
                      >
                        {isExpanded
                          ? 'Hide Skills & Loot ▴'
                          : `Skills (${scaledSkills.length}) & Loot (${scaledLoot.length}) ▾`}
                      </button>

                      {isExpanded && (
                        <div className="dm-bestiary-drawer">
                          <div>
                            <div className="small muted">
                              <strong>Skills ({previewFloor}F Scaled):</strong>
                            </div>
                            <div className="list-stack" style={{ gap: '4px', marginTop: '4px' }}>
                              {scaledSkills.map((sk, idx) => (
                                <div key={`${b.id}-sk-${idx}`} className="small" style={{ opacity: sk.unlocked ? 1 : 0.5 }}>
                                  <span className="tag tag-purple">{sk.maxUsesPerCombat}/Combat</span>{' '}
                                  <strong>{sk.name}</strong>{' '}
                                  <span className="tag tag-crimson">{sk.damageFormula}</span>{' '}
                                  <span className="tag tag-cyan">{sk.attackFormula}</span>
                                  {sk.effectSpec && (
                                    <span className="tag tag-crimson" style={{ marginLeft: '4px' }}>
                                      {formatUnitEffectSpec(sk.effectSpec)}
                                    </span>
                                  )}
                                  {!sk.unlocked && (
                                    <span className="tag tag-gold" style={{ marginLeft: '4px' }}>
                                      Unlocks {sk.minFloor}F
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>

                          <div>
                            <div className="small muted">
                              <strong>Loot Drops ({previewFloor}F Scaled):</strong>
                            </div>
                            <div className="list-stack" style={{ gap: '4px', marginTop: '4px' }}>
                              {scaledLoot.map((drop, idx) => (
                                <div
                                  key={`${b.id}-loot-${idx}`}
                                  className="small"
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    gap: '6px',
                                    opacity: drop.unlocked ? 1 : 0.5,
                                  }}
                                >
                                  <span>
                                    <span className="tag tag-gold">{drop.scaledDropChancePct}%</span>{' '}
                                    <strong>{drop.itemName}</strong>{' '}
                                    <span className={`tag ${getItemTierTagClass(drop.tier)}`}>{drop.tier}</span>{' '}
                                    <span className={`tag ${getItemCategoryTagClass(drop.category)}`}>
                                      {formatItemCategory(drop.category)}
                                    </span>
                                  </span>
                                  <span className="muted">
                                    {drop.scaledGold}G{drop.scaledManaStones > 0 ? ` • ${drop.scaledManaStones} St` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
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

        {/* === MONSTER FORGE === */}
        <div className={`dm-monsters-col ${monsterViewTab !== 'forge' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel card-glow-crimson">
            <div className="panel-header">
              <h3>{editingId ? '✏️ Edit Monster' : '🔥 Monster Forge'}</h3>
              <div className="btn-row">
                {editingId && (
                  <button type="button" className="btn btn-xs btn-outline" onClick={resetForm}>
                    Cancel Edit
                  </button>
                )}
                <span className="tag tag-crimson">1F BASELINE</span>
              </div>
            </div>

            {/* Smart 1-line manifest */}
            <div className="dm-forge-manifest-bar">
              <input
                type="text"
                placeholder='Describe a monster (e.g. "Venomous Goblin Shaman with poison bolt")...'
                value={forgePrompt}
                onChange={(e) => setForgePrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleManifestMonster();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-xs btn-gold"
                disabled={manifesting}
                onClick={() => void handleManifestMonster()}
              >
                {manifesting ? '...' : '✨ Manifest'}
              </button>
              <button
                type="button"
                className="btn btn-xs btn-purple"
                disabled={manifesting}
                onClick={() => void handleRandomFloorMonster()}
              >
                🎲 Random
              </button>
            </div>

            {/* Archetype Preset Strip */}
            <div className="dm-archetype-strip" role="group" aria-label="Monster Archetypes">
              {ARCHETYPE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`chip-btn ${activeArchetype === p.id ? 'active' : ''}`}
                  onClick={() => applyArchetypePreset(p)}
                >
                  {p.icon} {p.label}
                </button>
              ))}
            </div>

            {/* Live Preview Card */}
            <div className="dm-forge-preview">
              <div className="dm-forge-preview-head">
                <TokenIconSvg
                  type="monster"
                  name={name.trim() || 'Monster'}
                  iconId={iconId || undefined}
                  category={category}
                  size={34}
                />
                <div style={{ minWidth: 0 }}>
                  <strong>{name.trim() || 'Unnamed Monster'}</strong>
                  <div className="dm-bestiary-tags">
                    <span className={`tag ${category === 'Boss' ? 'tag-crimson' : 'tag-cyan'}`}>{category}</span>
                    <span className="tag tag-outline">{rangeSpaces} Sp</span>
                    <span className="tag tag-outline">
                      {formatMonsterAttackArea(
                        inferDefaultAttackAreaForMonster({
                          name: name || 'Monster',
                          category,
                          maxHp,
                          rangeSpaces,
                          attackArea: attackArea || undefined,
                        }),
                        attackAreaModifier,
                      )}
                    </span>
                    {effectKind && (
                      <span className="tag tag-crimson">{UNIT_EFFECT_META[effectKind].label}</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="dm-forge-scale-strip">
                <span><b>1F:</b> {preview1F.maxHp} HP • AC {preview1F.ac} • {preview1F.damageFormula}</span>
                <span><b>5F:</b> {preview5F.maxHp} HP • AC {preview5F.ac} • {preview5F.damageFormula}</span>
                <span><b>10F:</b> {preview10F.maxHp} HP • AC {preview10F.ac} • {preview10F.damageFormula}</span>
              </div>
            </div>

            {/* Forge Sub-Tabs */}
            <div className="dm-customize-tabs" role="tablist" aria-label="Monster Forge Sections">
              <button
                type="button"
                className={`chip-btn ${forgeSection === 'core' ? 'active' : ''}`}
                onClick={() => setForgeSection('core')}
              >
                Core
              </button>
              <button
                type="button"
                className={`chip-btn ${forgeSection === 'combat' ? 'active' : ''}`}
                onClick={() => setForgeSection('combat')}
              >
                Area &amp; Effects
              </button>
              <button
                type="button"
                className={`chip-btn ${forgeSection === 'skills' ? 'active' : ''}`}
                onClick={() => setForgeSection('skills')}
              >
                Skills ({monsterSkills.length})
              </button>
              <button
                type="button"
                className={`chip-btn ${forgeSection === 'loot' ? 'active' : ''}`}
                onClick={() => setForgeSection('loot')}
              >
                Loot &amp; Chest ({lootDrops.length})
              </button>
            </div>

            <form id="dm-bestiary-add-form" className="stack-form mt-xs" onSubmit={handleAddMonster}>
              {forgeSection === 'core' && (
                <>
                  <div className="grid-2">
                    <label>
                      <span>Monster Name</span>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Shadow Basilisk"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Origin / Category</span>
                      <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
                        <option value="Custom">Custom</option>
                        <option value="Manhwa">Manhwa</option>
                        <option value="D&amp;D">D&amp;D</option>
                        <option value="Boss">Boss</option>
                      </select>
                    </label>
                  </div>

                  <div>
                    <span className="small muted" style={{ display: 'block', marginBottom: '4px' }}>
                      Token Icon ({iconId ? TOKEN_ICON_META[iconId].label : 'Auto-Detect from Name'})
                    </span>
                    <div className="dm-icon-grid">
                      <button
                        type="button"
                        className={`dm-icon-choice ${iconId === '' ? 'active' : ''}`}
                        onClick={() => setIconId('')}
                      >
                        <span>✨</span>
                        <small>Auto</small>
                      </button>
                      {MONSTER_ICON_IDS.map((id) => (
                        <button
                          key={id}
                          type="button"
                          className={`dm-icon-choice ${iconId === id ? 'active' : ''}`}
                          onClick={() => setIconId(id)}
                          title={TOKEN_ICON_META[id].label}
                        >
                          <TokenIconSvg type="monster" name={id} iconId={id} size={22} />
                          <small>{id}</small>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="dm-dice-inputs">
                    <label>
                      <span>Base HP</span>
                      <input type="number" min={1} value={maxHp} onChange={(e) => setMaxHp(Math.max(1, Number(e.target.value || 1)))} />
                    </label>
                    <label>
                      <span>Base AC</span>
                      <input type="number" min={1} value={ac} onChange={(e) => setAc(Number(e.target.value || 10))} />
                    </label>
                    <label>
                      <span>Base DR</span>
                      <input type="number" min={0} value={dr} onChange={(e) => setDr(Math.max(0, Number(e.target.value || 0)))} />
                    </label>
                    <label>
                      <span>Range (Sp)</span>
                      <input type="number" min={1} value={rangeSpaces} onChange={(e) => setRangeSpaces(Math.max(1, Number(e.target.value || 1)))} />
                    </label>
                  </div>

                  <div className="grid-2">
                    <label>
                      <span>Attack Formula</span>
                      <input type="text" value={attackFormula} onChange={(e) => setAttackFormula(e.target.value)} />
                    </label>
                    <label>
                      <span>Damage Formula</span>
                      <input type="text" value={damageFormula} onChange={(e) => setDamageFormula(e.target.value)} />
                    </label>
                  </div>

                  <label>
                    <span>Behavior / Lore Note (Optional)</span>
                    <input
                      type="text"
                      placeholder="e.g. Packs hunt weak targets; vulnerable to Fire..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </label>
                </>
              )}

              {forgeSection === 'combat' && (
                <>
                  <div className="grid-2">
                    <label>
                      <span>Attack Area (Hits all inside)</span>
                      <select value={attackArea} onChange={(e) => setAttackArea(e.target.value as MonsterAttackArea | '')}>
                        <option value="">Auto (from monster type)</option>
                        {MONSTER_ATTACK_AREAS.map((a) => (
                          <option key={a} value={a}>
                            {formatMonsterAttackArea(a)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Area Size Modifier</span>
                      <select value={attackAreaModifier} onChange={(e) => setAttackAreaModifier(Number(e.target.value))}>
                        {[-2, -1, 0, 1, 2, 3, 4].map((m) => (
                          <option key={m} value={m}>
                            {m > 0 ? `+${m}` : m} Space{Math.abs(m) === 1 ? '' : 's'}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid-2">
                    <label>
                      <span>Heal HP Formula (Optional)</span>
                      <input type="text" placeholder="e.g. 2d6+4" value={healFormula} onChange={(e) => setHealFormula(e.target.value)} />
                    </label>
                    <label>
                      <span>On-Hit Effect (Optional)</span>
                      <select value={effectKind} onChange={(e) => setEffectKind(e.target.value as UnitEffectKind | '')}>
                        <option value="">None</option>
                        {UNIT_EFFECT_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {UNIT_EFFECT_META[k].label} ({UNIT_EFFECT_META[k].category})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {effectKind && (
                    <div className="grid-2">
                      <label>
                        <span>Effect Potency</span>
                        <input type="number" min={1} max={50} value={effectPotency} onChange={(e) => setEffectPotency(Number(e.target.value || 1))} />
                      </label>
                      <label>
                        <span>Duration (Turns)</span>
                        <input type="number" min={1} max={10} value={effectDuration} onChange={(e) => setEffectDuration(Number(e.target.value || 1))} />
                      </label>
                    </div>
                  )}
                </>
              )}

              {forgeSection === 'skills' && (
                <div className="stack-form">
                  {monsterSkills.map((sk, idx) => (
                    <div key={`${sk.name}-${idx}`} className="item-card">
                      <div className="item-card-top">
                        <strong>
                          {sk.name}{' '}
                          <span className="tag tag-purple">
                            1F: {sk.baseUsesPerCombat}/Combat
                          </span>
                        </strong>
                        <span className="small muted">
                          +{sk.attackBonus} • {sk.damageFormula} • {sk.minFloor || 1}F+
                        </span>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={() => setMonsterSkills((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          Remove
                        </button>
                      </div>
                      {sk.description && <div className="small muted">{sk.description}</div>}
                    </div>
                  ))}

                  <div className="grid-2">
                    <label>
                      <span>Skill Name</span>
                      <input type="text" placeholder="e.g. Venom Strike" value={skName} onChange={(e) => setSkName(e.target.value)} />
                    </label>
                    <label>
                      <span>1F Damage</span>
                      <input type="text" placeholder="2d6+3" value={skDmg} onChange={(e) => setSkDmg(e.target.value)} />
                    </label>
                  </div>

                  <div className="grid-3">
                    <label>
                      <span>1F Hit Bonus</span>
                      <input type="number" value={skAtk} onChange={(e) => setSkAtk(Number(e.target.value || 5))} />
                    </label>
                    <label>
                      <span>Uses / Combat</span>
                      <input type="number" min={1} max={10} value={skBaseUses} onChange={(e) => setSkBaseUses(Math.max(1, Math.min(10, Number(e.target.value || 1))))} />
                    </label>
                    <label>
                      <span>Min Floor</span>
                      <input type="number" min={1} max={100} value={skMinFloor} onChange={(e) => setSkMinFloor(Math.max(1, Number(e.target.value || 1)))} />
                    </label>
                  </div>

                  <div className="grid-2">
                    <label>
                      <span>Skill Area</span>
                      <select value={skAttackArea} onChange={(e) => setSkAttackArea(e.target.value as MonsterAttackArea | '')}>
                        <option value="">Inherit Monster Area</option>
                        {MONSTER_ATTACK_AREAS.map((a) => (
                          <option key={a} value={a}>{formatMonsterAttackArea(a)}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Area Size Mod</span>
                      <select value={skAreaMod} onChange={(e) => setSkAreaMod(Number(e.target.value))}>
                        {[-2, -1, 0, 1, 2, 3, 4].map((m) => (
                          <option key={m} value={m}>{m > 0 ? `+${m}` : m} Sp</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid-2">
                    <label>
                      <span>Skill Heal (Optional)</span>
                      <input type="text" placeholder="e.g. 2d6+4" value={skHealFormula} onChange={(e) => setSkHealFormula(e.target.value)} />
                    </label>
                    <label>
                      <span>Skill Effect</span>
                      <select value={skEffectKind} onChange={(e) => setSkEffectKind(e.target.value as UnitEffectKind | '')}>
                        <option value="">None</option>
                        {UNIT_EFFECT_KINDS.map((k) => (
                          <option key={k} value={k}>{UNIT_EFFECT_META[k].label}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {skEffectKind && (
                    <div className="grid-2">
                      <label>
                        <span>Effect Potency</span>
                        <input type="number" min={1} max={50} value={skEffectPotency} onChange={(e) => setSkEffectPotency(Number(e.target.value || 1))} />
                      </label>
                      <label>
                        <span>Duration (Turns)</span>
                        <input type="number" min={1} max={10} value={skEffectDuration} onChange={(e) => setSkEffectDuration(Number(e.target.value || 1))} />
                      </label>
                    </div>
                  )}

                  <label>
                    <span>Skill Description</span>
                    <input type="text" placeholder="e.g. Injects corrosive venom..." value={skDesc} onChange={(e) => setSkDesc(e.target.value)} />
                  </label>

                  <button
                    type="button"
                    className="btn btn-xs btn-purple"
                    onClick={() => {
                      if (!skName.trim()) return;
                      setMonsterSkills((prev) => [
                        ...prev,
                        {
                          id: `msk-${Date.now().toString(36)}-${prev.length}`,
                          name: skName.trim(),
                          damageFormula: skDmg.trim() || '2d6+3',
                          attackBonus: skAtk,
                          baseUsesPerCombat: skBaseUses,
                          maxUsesPerCombat: skBaseUses,
                          usesRemaining: skBaseUses,
                          minFloor: skMinFloor,
                          description: skDesc.trim(),
                          ...(skAttackArea ? { attackArea: skAttackArea } : {}),
                          ...(skAreaMod !== 0 ? { attackAreaModifier: skAreaMod } : {}),
                          ...(skHealFormula.trim() ? { healFormula: skHealFormula.trim() } : {}),
                          ...(skEffectKind
                            ? {
                                effectSpec: {
                                  kind: skEffectKind,
                                  potency: Math.max(1, skEffectPotency),
                                  duration: Math.max(1, skEffectDuration),
                                  target: UNIT_EFFECT_META[skEffectKind].defaultTarget,
                                },
                              }
                            : {}),
                        },
                      ]);
                      setSkName('');
                      setSkDesc('');
                      setSkAttackArea('');
                      setSkAreaMod(0);
                      setSkHealFormula('');
                      setSkEffectKind('');
                    }}
                  >
                    + Add Monster Skill
                  </button>
                </div>
              )}

              {forgeSection === 'loot' && (
                <div className="stack-form">
                  <div className="grid-2">
                    <label>
                      <span>Chest Drop on Defeat</span>
                      <select value={dropsChestMode} onChange={(e) => setDropsChestMode(e.target.value as 'auto' | 'yes' | 'no')}>
                        <option value="auto">Auto (Mini-Boss &amp; Boss)</option>
                        <option value="yes">Always Drops Chest</option>
                        <option value="no">Never Drops Chest</option>
                      </select>
                    </label>
                    <label>
                      <span>Chest Tier</span>
                      <select value={chestTier} disabled={dropsChestMode === 'no'} onChange={(e) => setChestTier(e.target.value as ChestTier)}>
                        {CHEST_TIERS.map((tier) => (
                          <option key={tier} value={tier}>{tier}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {lootDrops.map((d, idx) => (
                    <div key={`${d.itemName}-${idx}`} className="item-card">
                      <div className="item-card-top">
                        <strong>{d.itemName} <span className="tag tag-gold">{d.dropChancePct}%</span></strong>
                        <span className="small muted">{d.category} • {d.baseGold}G • {d.baseManaStones} St</span>
                        <button type="button" className="btn btn-xs btn-danger-outline" onClick={() => setLootDrops((prev) => prev.filter((_, i) => i !== idx))}>
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}

                  <div className="grid-2">
                    <label><span>Drop Item Name</span><input type="text" placeholder="e.g. Venom Fang" value={dropName} onChange={(e) => setDropName(e.target.value)} /></label>
                    <label>
                      <span>Category</span>
                      <select value={dropCat} onChange={(e) => setDropCat(e.target.value as BestiaryLootDrop['category'])}>
                        <option value="material">Material</option>
                        <option value="weapon">Weapon</option>
                        <option value="armor">Armor</option>
                        <option value="consumable">Consumable</option>
                        <option value="relic">Relic</option>
                      </select>
                    </label>
                  </div>
                  <div className="dm-dice-inputs">
                    <label><span>Chance %</span><input type="number" min={1} max={100} value={dropChance} onChange={(e) => setDropChance(Number(e.target.value || 50))} /></label>
                    <label><span>1F Gold</span><input type="number" min={0} value={dropGold} onChange={(e) => setDropGold(Number(e.target.value || 0))} /></label>
                    <label><span>1F Stones</span><input type="number" min={0} value={dropStones} onChange={(e) => setDropStones(Number(e.target.value || 0))} /></label>
                    <label><span>Min Floor</span><input type="number" min={1} max={100} value={dropMinFloor} onChange={(e) => setDropMinFloor(Number(e.target.value || 1))} /></label>
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs btn-gold"
                    onClick={() => {
                      if (!dropName.trim()) return;
                      setLootDrops((prev) => [
                        ...prev,
                        {
                          itemName: dropName.trim(),
                          category: dropCat,
                          dropChancePct: Math.max(1, Math.min(100, dropChance)),
                          baseGold: Math.max(0, dropGold),
                          baseManaStones: Math.max(0, dropStones),
                          minFloor: Math.max(1, dropMinFloor),
                        },
                      ]);
                      setDropName('');
                    }}
                  >
                    + Add Loot Drop Row
                  </button>
                </div>
              )}

              <button type="submit" className="btn btn-crimson btn-lg">
                {editingId ? 'Save Monster Changes' : 'Save Monster to Bestiary'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
