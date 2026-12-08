import { BALANCE } from './balance';
import { evaluateFormula } from './formulas';
import { computePassiveModifiers } from './passiveSkills';
import type {
  Character,
  EquipmentItem,
  GameState,
  MechanicsConfig,
  Spell,
  SpellCraftLimits,
  SpellElement,
  StatMilestone,
} from './types';

export interface FloorThemeOption {
  id: string;
  label: string;
  group: 'Core Biomes' | 'Manhwa Tower Floors' | 'D&D Realms & Dungeons';
}

export const FLOOR_THEMES: FloorThemeOption[] = [
  // Core Biomes
  { id: 'forest', label: 'Forest (Gate of Trials)', group: 'Core Biomes' },
  { id: 'desert', label: 'Desert (Scorching Wastes)', group: 'Core Biomes' },
  { id: 'underworld', label: 'Underworld (Abyssal Cavern)', group: 'Core Biomes' },
  { id: 'plains', label: 'Plains (Windy Highlands)', group: 'Core Biomes' },
  { id: 'frost', label: 'Frost (Frozen Glacier)', group: 'Core Biomes' },
  { id: 'obsidian', label: 'Obsidian (Volcanic Citadel)', group: 'Core Biomes' },
  // Famous Manhwa Tower Floors
  { id: 'shinsu_sea', label: 'Shinsu Sea (Tower of God)', group: 'Manhwa Tower Floors' },
  { id: 'floor_of_tests', label: "Floor of Tests (Evankhell's Hell)", group: 'Manhwa Tower Floors' },
  { id: 'hell_train', label: 'Hell Train Express', group: 'Manhwa Tower Floors' },
  { id: 'floor_of_death', label: 'Floor of Death (Red Sea)', group: 'Manhwa Tower Floors' },
  { id: 'hidden_floor', label: 'Hidden Data Floor', group: 'Manhwa Tower Floors' },
  { id: 'red_gate', label: 'Red Gate (Frozen Snowfield)', group: 'Manhwa Tower Floors' },
  { id: 'demon_castle', label: 'Demon Castle (100F Spire)', group: 'Manhwa Tower Floors' },
  { id: 'double_dungeon', label: 'Double Dungeon (Cartenon Temple)', group: 'Manhwa Tower Floors' },
  { id: 'jeju_nest', label: 'Crimson Ant Hive', group: 'Manhwa Tower Floors' },
  { id: 'shadow_monarch', label: "Shadow Monarch's Domain", group: 'Manhwa Tower Floors' },
  { id: 'murim_peaks', label: 'Murim Mist Peaks', group: 'Manhwa Tower Floors' },
  { id: 'clockwork_aegis', label: 'Clockwork Tower (10-Day Trial)', group: 'Manhwa Tower Floors' },
  { id: 'star_stream', label: 'Star Stream Scenario Arena', group: 'Manhwa Tower Floors' },
  // Classic D&D Realms & Dungeons
  { id: 'feywild', label: 'Feywild (Enchanted Glade)', group: 'D&D Realms & Dungeons' },
  { id: 'shadowfell', label: 'Shadowfell (Gloomveil)', group: 'D&D Realms & Dungeons' },
  { id: 'underdark', label: 'Underdark (Fungal Abyss)', group: 'D&D Realms & Dungeons' },
  { id: 'astral_sea', label: 'Astral Sea (Starlight Void)', group: 'D&D Realms & Dungeons' },
  { id: 'elemental_fire', label: 'Elemental Plane of Fire', group: 'D&D Realms & Dungeons' },
  { id: 'elemental_water', label: 'Elemental Plane of Water', group: 'D&D Realms & Dungeons' },
  { id: 'nine_hells', label: 'Nine Hells (Avernus)', group: 'D&D Realms & Dungeons' },
  { id: 'dragon_lair', label: "Ancient Dragon's Lair", group: 'D&D Realms & Dungeons' },
  { id: 'necropolis', label: 'Cursed Necropolis', group: 'D&D Realms & Dungeons' },
  { id: 'sunken_temple', label: 'Sunken Arcane Temple', group: 'D&D Realms & Dungeons' },
  { id: 'sky_citadel', label: 'Cloud & Storm Citadel', group: 'D&D Realms & Dungeons' },
  { id: 'arcane_library', label: 'Grand Arcane Library', group: 'D&D Realms & Dungeons' },
];

export const VALID_FLOOR_THEME_IDS: string[] = FLOOR_THEMES.map((t) => t.id);

export function getFloorThemeLabel(themeId: string): string {
  const found = FLOOR_THEMES.find((t) => t.id === themeId);
  if (found) return found.label;
  return themeId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const SPELL_ELEMENTS: SpellElement[] = ['Fire', 'Earth', 'Wind', 'Water', 'Light', 'Dark'];

export function normalizeSpellElement(raw: unknown): SpellElement {
  const val = String(raw || '').trim().toLowerCase();
  if (val.includes('fire') || val.includes('flame') || val.includes('crimson')) return 'Fire';
  if (val.includes('earth') || val.includes('stone') || val.includes('barrier') || val.includes('force')) return 'Earth';
  if (val.includes('wind') || val.includes('gale') || val.includes('air') || val.includes('lightning')) return 'Wind';
  if (val.includes('water') || val.includes('ice') || val.includes('shinsu') || val.includes('aqua')) return 'Water';
  if (val.includes('light') || val.includes('radiant') || val.includes('holy') || val.includes('dawn')) return 'Light';
  if (val.includes('dark') || val.includes('shadow') || val.includes('necrotic') || val.includes('abyss')) return 'Dark';
  return 'Fire';
}

export function getMaxSpellsForLevel(level: number): number {
  const lv = Math.max(1, Number(level || 1));
  return Math.min(10, 2 + Math.floor((lv - 1) / 3));
}

export function getNextSpellSlotLevel(level: number): number {
  const lv = Math.max(1, Number(level || 1));
  return Math.floor((lv - 1) / 3) * 3 + 4;
}

export function getSpellCategory(sp: Partial<Spell>): 'damage' | 'utility' {
  if (sp.spellCategory === 'damage' || sp.spellCategory === 'utility') {
    return sp.spellCategory;
  }
  const dmg = String(sp.damageDice || '').trim();
  if ((!dmg || dmg === '0') && (Boolean(sp.healFormula) || Boolean(sp.effectSpec))) {
    return 'utility';
  }
  return 'damage';
}

export function scaleDiceFormulaByLevel(formula: string, level: number): string {
  const raw = String(formula || '').trim();
  if (!raw || raw === '0') return raw;
  const m = raw.match(/^(\d+)\s*d\s*(\d+)(?:\s*([+-])\s*(\d+))?$/i);
  if (!m) return raw;
  const lv = Math.max(1, Math.floor(Number(level || 1)));
  const count = Math.max(1, Number(m[1]));
  const sides = Math.max(2, Number(m[2]));
  const baseBonus = m[4] ? (m[3] === '-' ? -Number(m[4]) : Number(m[4])) : 0;
  const extraDice = Math.min(6, Math.floor((lv - 1) / 3));
  const extraFlat = Math.floor((lv - 1) / 2);
  const totalBonus = baseBonus + extraFlat;
  return `${count + extraDice}d${sides}${totalBonus > 0 ? `+${totalBonus}` : totalBonus < 0 ? `${totalBonus}` : ''}`;
}

export function scaleSpellForLevel(sp: Spell, characterLevel: number): Spell {
  if (!sp.scalesWithLevel) return sp;
  const lv = Math.max(1, Math.floor(Number(characterLevel || 1)));
  if (lv <= 1) return sp;
  const hasDiceDmg = Boolean(sp.damageDice && sp.damageDice.trim() !== '0');
  const scaledDamageDice = hasDiceDmg ? scaleDiceFormulaByLevel(sp.damageDice, lv) : sp.damageDice;
  const scaledHealFormula = sp.healFormula ? scaleDiceFormulaByLevel(sp.healFormula, lv) : undefined;
  let scaledEffect = sp.effectSpec;
  if (sp.effectSpec) {
    const rawBonus = Math.floor((lv - 1) / 3);
    const maxBonus = sp.effectSpec.kind === 'haste' || sp.effectSpec.kind === 'shield' ? 4 : 8;
    const potencyBonus = Math.min(maxBonus, rawBonus);
    const durationBonus = lv >= 7 ? 1 : 0;
    scaledEffect = {
      ...sp.effectSpec,
      potency: Math.max(1, Number(sp.effectSpec.potency || 1) + potencyBonus),
      duration: Math.max(1, Number(sp.effectSpec.duration || 1) + durationBonus),
    };
  }
  return {
    ...sp,
    damageDice: scaledDamageDice,
    ...(scaledHealFormula ? { healFormula: scaledHealFormula } : {}),
    ...(scaledEffect ? { effectSpec: scaledEffect } : {}),
  };
}

export function formatSpellScalingHint(sp: Partial<Spell>): string | null {
  if (!sp.scalesWithLevel) return null;
  const hasDiceDmg = Boolean(sp.damageDice && sp.damageDice.trim() !== '0');
  if (hasDiceDmg || sp.healFormula) {
    return 'Scales w/ Lv (+1 die / 3 Lv, +1 / 2 Lv)';
  }
  return 'Scales w/ Lv (+1 potency / 3 Lv, +1t at Lv 7)';
}

export function isJobGrantedSpell(sp: Partial<Spell> | null | undefined): boolean {
  return String(sp?.id || '').startsWith('job-');
}

export function validateStarterSpellSlot(
  ch: { level?: number; spells?: Spell[] },
  candidate: Partial<Spell>,
): string | null {
  const maxSpells = getMaxSpellsForLevel(Number(ch.level || 1));
  const known = (ch.spells || []).filter((s) => !isJobGrantedSpell(s));
  if (known.length >= maxSpells) {
    const nextLv = getNextSpellSlotLevel(Number(ch.level || 1));
    return maxSpells >= 10
      ? `Maximum spell limit reached (${known.length}/10).`
      : `Spell limit reached (${known.length}/${maxSpells}). Next spell slot unlocks at Level ${nextLv}.`;
  }
  if (maxSpells === 2) {
    const cat = getSpellCategory(candidate);
    const hasCat = known.some((s) => getSpellCategory(s) === cat);
    if (hasCat) {
      return cat === 'damage'
        ? 'Starter Damage spell slot is full (1/1). Learn a Utility spell for your second slot (next general slot unlocks at Level 4).'
        : 'Starter Utility spell slot is full (1/1). Learn a Damage spell for your second slot (next general slot unlocks at Level 4).';
    }
  }
  return null;
}

export function getSpellCraftLimits(floorLevel: number): SpellCraftLimits {
  const fl = Math.max(1, Number(floorLevel || 1));
  const maxDice = Math.min(8, 1 + Math.floor((fl + 1) / 2));
  const maxSides = Math.min(12, 8 + Math.floor((fl - 1) / 2) * 2);
  const maxBonus = 2 + (fl - 1) * 2;
  const maxRange = Math.min(16, 4 + (fl - 1) * 2);
  return { floor: fl, maxDice, maxSides, maxBonus, maxRange };
}

export function clampSpellToFloor(
  sp: Partial<Spell>,
  floorLevel: number,
): { damageDice: string; rangeSpaces: number; mpCost: number; limits: SpellCraftLimits; minMp: number } {
  const lim = getSpellCraftLimits(floorLevel);
  const rawDice = String(sp.damageDice || '').trim();
  const isPureUtility = getSpellCategory(sp) === 'utility' && (!rawDice || rawDice === '0');
  const rangeSpaces = Math.max(1, Math.min(lim.maxRange, Number(sp.rangeSpaces || lim.maxRange)));
  if (isPureUtility) {
    const minMp = 4;
    const mpCost = Math.max(minMp, Number(sp.mpCost || 5));
    return { damageDice: '0', rangeSpaces, mpCost, limits: lim, minMp };
  }
  const m = (rawDice || '1d8+2').match(/^(\d+)\s*d\s*(\d+)(?:\s*([+-])\s*(\d+))?$/i);
  let count = m ? Math.max(1, Number(m[1])) : 1;
  let sides = m ? Math.max(4, Number(m[2])) : 8;
  let bonus = m && m[4] ? (m[3] === '-' ? -Number(m[4]) : Number(m[4])) : 0;

  count = Math.min(count, lim.maxDice);
  sides = Math.min(sides, lim.maxSides);
  bonus = Math.max(0, Math.min(bonus, lim.maxBonus));
  const clampedDice = `${count}d${sides}${bonus > 0 ? `+${bonus}` : ''}`;
  const avgDmg = count * ((sides + 1) / 2) + bonus;
  const minMp = Math.max(2, Math.ceil(avgDmg / BALANCE.spellMpDivisor));
  const mpCost = Math.max(minMp, Number(sp.mpCost || minMp));
  return { damageDice: clampedDice, rangeSpaces, mpCost, limits: lim, minMp };
}

/**
 * Returns true only for combat story beats (including legacy beats with omitted beatType).
 */
export function isCombatBeat(beat?: { beatType?: string | null } | null): boolean {
  return (beat?.beatType ?? 'combat') === 'combat';
}

export function isStatsAndEquipmentLocked(src: {
  session?: { status?: string };
  storyBeats?: Array<{ presented?: boolean; status?: string; beatType?: string | null }>;
}): boolean {
  return src.session?.status === 'active'
    && (src.storyBeats || []).some((b) => isCombatBeat(b) && Boolean(b.presented) && b.status === 'active');
}

/**
 * The party is "in combat" while any living monster stands on the arena of a live (presented,
 * unresolved) combat beat, or while a monster attack still awaits a reaction. Rest Potions are
 * blocked during combat and become usable once the fight is over.
 */
export function isPartyInCombat(state: {
  storyBeats?: GameState['storyBeats'];
  monsters?: GameState['monsters'];
  pendingReactions?: GameState['pendingReactions'];
}): boolean {
  if ((state.pendingReactions || []).length > 0) return true;
  const aliveIds = new Set((state.monsters || []).filter((m) => Number(m.hp ?? 0) > 0).map((m) => m.id));
  return (state.storyBeats || [])
    .filter((b) => isCombatBeat(b) && b.presented && b.status !== 'resolved')
    .some((b) => (b.arena?.tokens || []).some((t) => t.type === 'monster' && aliveIds.has(t.id)));
}

export function getMaxAttacksForFloor(floor: number): number {
  return 1 + Math.floor(Math.max(0, Number(floor || 1) - 1) / 4);
}

export function getWeaponAttackInfo(character?: Partial<Character> | null): { isRanged: boolean; maxRange: number } {
  const wep = character?.equipment?.mainHand;
  const isRanged = Boolean(
    wep && (
      Number(wep.rangeSpaces || 1) >= 3
      || /bow|crossbow|shortbow|longbow|arrow|gun|rifle/i.test(wep.name || '')
      || /ranged/i.test(wep.damageType || '')
    ),
  );
  const mods = character ? computePassiveModifiers(character) : null;
  const maxRange = isRanged ? Math.max(3, Number(wep?.rangeSpaces || 3) + (mods?.bonusRangedRangeSpaces || 0)) : 1;
  return { isRanged, maxRange };
}

export function getEquippedTotals(character?: Partial<Character> | null): {
  attackBonus: number;
  armorAc: number;
  armorDr: number;
  mainWeapon: EquipmentItem | null;
} {
  const eq: Record<string, EquipmentItem | null | undefined> = character?.equipment || {};
  let attackBonus = 0;
  let armorAc = 0;
  let armorDr = 0;
  let mainWeapon: EquipmentItem | null = null;

  for (const [slot, item] of Object.entries(eq)) {
    if (!item) continue;
    attackBonus += Number(item.attackBonus || 0);
    armorAc += Number(item.acBonus || 0);
    armorDr += Number(item.drBonus || 0);
    if (slot === 'mainHand') mainWeapon = item;
  }
  return { attackBonus, armorAc, armorDr, mainWeapon };
}

export const DEFAULT_STAT_MILESTONES: StatMilestone[] = [
  { id: 'ms-str-20', statKey: 'STR', threshold: 20, abilityName: 'Titan Cleave', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+4 melee damage & ignores 2 DR on heavy strikes.' },
  { id: 'ms-str-40', statKey: 'STR', threshold: 40, abilityName: 'Earthshaker Blow', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+8 melee damage & shockwave knockback.' },
  { id: 'ms-str-60', statKey: 'STR', threshold: 60, abilityName: 'Mountain Splitter', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+14 melee damage & ignores 5 DR.' },
  { id: 'ms-str-80', statKey: 'STR', threshold: 80, abilityName: 'Sovereign Might', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+22 melee damage & crushes shields/barriers.' },
  { id: 'ms-str-100', statKey: 'STR', threshold: 100, abilityName: 'Worldbreaker Apex', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+35 melee damage & guaranteed guard-crush.' },
  { id: 'ms-agi-20', statKey: 'AGI', threshold: 20, abilityName: 'Phantom Step', bonusHp: 0, bonusMp: 0, bonusAc: 2, bonusDr: 0, description: '+2 AC, +3 Initiative, and evasive dash.' },
  { id: 'ms-agi-40', statKey: 'AGI', threshold: 40, abilityName: 'Shadow Afterimage', bonusHp: 0, bonusMp: 0, bonusAc: 3, bonusDr: 0, description: '+3 AC, +2 Spaces speed, auto-evade 1/round.' },
  { id: 'ms-agi-60', statKey: 'AGI', threshold: 60, abilityName: 'Flashstep Mirage', bonusHp: 0, bonusMp: 0, bonusAc: 4, bonusDr: 0, description: '+4 AC, +5 Initiative, counter-dash.' },
  { id: 'ms-agi-80', statKey: 'AGI', threshold: 80, abilityName: 'Temporal Blur', bonusHp: 0, bonusMp: 0, bonusAc: 5, bonusDr: 0, description: '+5 AC, +3 Spaces speed, double reaction.' },
  { id: 'ms-agi-100', statKey: 'AGI', threshold: 100, abilityName: 'Godspeed Ascension', bonusHp: 0, bonusMp: 0, bonusAc: 7, bonusDr: 0, description: '+7 AC, +10 Initiative, untargetable dash.' },
  { id: 'ms-vit-20', statKey: 'VIT', threshold: 20, abilityName: 'Immortal Vessel', bonusHp: 20, bonusMp: 0, bonusAc: 0, bonusDr: 2, description: '+20 Max HP & +2 Damage Reduction (DR).' },
  { id: 'ms-vit-40', statKey: 'VIT', threshold: 40, abilityName: 'Adamantine Flesh', bonusHp: 40, bonusMp: 0, bonusAc: 0, bonusDr: 3, description: '+40 Max HP & +3 DR.' },
  { id: 'ms-vit-60', statKey: 'VIT', threshold: 60, abilityName: 'Undying Core', bonusHp: 70, bonusMp: 0, bonusAc: 0, bonusDr: 4, description: '+70 Max HP, +4 DR, survive lethal hit at 1 HP (1/battle).' },
  { id: 'ms-vit-80', statKey: 'VIT', threshold: 80, abilityName: 'Regenerating Titan', bonusHp: 110, bonusMp: 0, bonusAc: 0, bonusDr: 6, description: '+110 Max HP, +6 DR, heal 10 HP per turn.' },
  { id: 'ms-vit-100', statKey: 'VIT', threshold: 100, abilityName: 'Eternal Sovereign Body', bonusHp: 160, bonusMp: 0, bonusAc: 0, bonusDr: 10, description: '+160 Max HP, +10 DR, status immunity.' },
  { id: 'ms-int-20', statKey: 'INT', threshold: 20, abilityName: 'Archmage Resonance', bonusHp: 0, bonusMp: 15, bonusAc: 0, bonusDr: 0, description: '+15 Max MP & +4 spell power.' },
  { id: 'ms-int-40', statKey: 'INT', threshold: 40, abilityName: 'Shinsu Overdrive', bonusHp: 0, bonusMp: 30, bonusAc: 0, bonusDr: 0, description: '+30 Max MP & +8 spell power.' },
  { id: 'ms-int-60', statKey: 'INT', threshold: 60, abilityName: 'Astral Domain', bonusHp: 0, bonusMp: 50, bonusAc: 0, bonusDr: 0, description: '+50 Max MP, +14 spell power, -2 MP spell cost.' },
  { id: 'ms-int-80', statKey: 'INT', threshold: 80, abilityName: 'Grand Sovereign Grimoire', bonusHp: 0, bonusMp: 80, bonusAc: 0, bonusDr: 0, description: '+80 Max MP, +22 spell power, dual-cast spells.' },
  { id: 'ms-int-100', statKey: 'INT', threshold: 100, abilityName: 'Omniscient Origin', bonusHp: 0, bonusMp: 120, bonusAc: 0, bonusDr: 0, description: '+120 Max MP, +35 spell power, half MP costs.' },
  { id: 'ms-per-20', statKey: 'PER', threshold: 20, abilityName: 'True Sight', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+3 Accuracy & +2 Range Spaces to spot weakpoints.' },
  { id: 'ms-per-40', statKey: 'PER', threshold: 40, abilityName: 'Weakpoint Lock', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+5 Accuracy & +3 Range Spaces.' },
  { id: 'ms-per-60', statKey: 'PER', threshold: 60, abilityName: 'Eagle Horizon', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+7 Accuracy, +5 Range Spaces, pierces stealth.' },
  { id: 'ms-per-80', statKey: 'PER', threshold: 80, abilityName: 'Fatal Foresight', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+10 Accuracy & +2 reaction parry.' },
  { id: 'ms-per-100', statKey: 'PER', threshold: 100, abilityName: 'All-Seeing Eye', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: '+14 Accuracy, ignores cover & stealth.' },
  { id: 'ms-luck-20', statKey: 'LUCK', threshold: 20, abilityName: 'Fatebreaker', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: 'Critical hits trigger on 18-20 & +25% treasure luck.' },
  { id: 'ms-luck-40', statKey: 'LUCK', threshold: 40, abilityName: "Gambler's Miracle", bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: 'Reroll any d20 or d100 roll (1/battle).' },
  { id: 'ms-luck-60', statKey: 'LUCK', threshold: 60, abilityName: 'Golden Providence', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: 'Crits on 17-20 & +50% gold/loot luck.' },
  { id: 'ms-luck-80', statKey: 'LUCK', threshold: 80, abilityName: 'Karma Reversal', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: 'Turn an incoming crit into a miss (1/battle).' },
  { id: 'ms-luck-100', statKey: 'LUCK', threshold: 100, abilityName: 'Sovereign of Fortune', bonusHp: 0, bonusMp: 0, bonusAc: 0, bonusDr: 0, description: 'Crits on 15-20 & guaranteed rare treasure drops.' },
];

export function buildCharacterVarScope(
  character?: Partial<Character> | null,
  mechanics?: Partial<MechanicsConfig> | null,
  extra: Record<string, number> = {},
): Record<string, number> {
  const totals = getEquippedTotals(character);
  const vars: Record<string, number> = {
    LEVEL: Number(character?.level || 1),
    HP: Number(character?.hp || 0),
    MAX_HP: Number(character?.maxHp || 1),
    MP: Number(character?.mp || 0),
    MAX_MP: Number(character?.maxMp || 0),
    AC: Number(character?.ac || 10),
    DR: Number(character?.dr || 0),
    SPEED: Number(character?.speed || 30),
    FAVOR: Number(character?.favor || 0),
    WEAPON_BONUS: Number(totals.attackBonus || 0),
    ARMOR_DR: Number(totals.armorDr || 0),
    ARMOR_AC: Number(totals.armorAc || 0),
  };

  for (const s of mechanics?.stats || []) {
    const key = String(s.key || '').toUpperCase();
    if (key) vars[key] = Number(character?.stats?.[key] ?? s.defaultValue ?? 10);
  }
  for (const [k, v] of Object.entries(character?.stats || {})) {
    vars[k.toUpperCase()] = Number(v || 0);
  }
  for (const [k, v] of Object.entries(extra)) {
    vars[k.toUpperCase()] = Number(v || 0);
  }
  return vars;
}

export function computeStatModifier(
  score: number,
  mechanics?: Partial<MechanicsConfig> | null,
  character?: Partial<Character> | null,
): number {
  const formula = mechanics?.statFormula || 'floor((SCORE - 10) / 2)';
  const scope = buildCharacterVarScope(character, mechanics, { SCORE: Number(score || 0) });
  const baseMod = Math.trunc(evaluateFormula(formula, scope));
  const extra = character ? computePassiveModifiers(character).allAttributesInCombat : 0;
  return baseMod + extra;
}

export const MOCK_ACCOUNT_EMAILS = ['mock.player@tower.gg', 'story.showcase@tower.gg', 'new.climber@tower.gg'] as const;

/**
 * Returns active party Adventurers (excluding seeded mock/demo accounts whenever
 * real player characters exist in `state`).
 */
export function getActivePartyAdventurers(
  state:
    | {
        characters?: Record<string, Character>;
        playerAccounts?: Record<string, { characterId?: string | null }>;
      }
    | null
    | undefined,
): Character[] {
  const all = Object.values(state?.characters || {}).filter((ch): ch is Character => Boolean(ch && ch.id));
  const mockCharIds = new Set<string>();
  for (const email of MOCK_ACCOUNT_EMAILS) {
    const cid = state?.playerAccounts?.[email]?.characterId;
    if (cid) mockCharIds.add(cid);
  }
  const real = all.filter((ch) => !mockCharIds.has(ch.id) && !/^Mock Adventurer/i.test(ch.name || ''));
  return real.length > 0 ? real : all;
}
