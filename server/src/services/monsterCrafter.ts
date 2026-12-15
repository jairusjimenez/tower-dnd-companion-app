import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  UNIT_EFFECT_META,
  getDefaultLootTableForMonster,
  getDefaultSkillsForMonster,
  getFloorThemeLabel,
  type BestiaryEntry,
  type BestiaryLootDrop,
  type ChestTier,
  type MonsterAttackArea,
  type MonsterIconId,
  type MonsterSkill,
  type UnitEffectKind,
  type UnitEffectSpec,
} from '../../../shared';

export type MonsterArchetypeId = 'skirmisher' | 'ranged' | 'brute' | 'caster' | 'boss';

export interface ManifestedMonsterDraft {
  name: string;
  category: 'Manhwa' | 'D&D' | 'Boss' | 'Custom';
  iconId: MonsterIconId;
  maxHp: number;
  ac: number;
  dr: number;
  rangeSpaces: number;
  attackArea: MonsterAttackArea;
  attackAreaModifier: number;
  attackFormula: string;
  damageFormula: string;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  dropsChest?: boolean;
  chestTier?: ChestTier;
  notes: string;
  skills: MonsterSkill[];
  lootTable: BestiaryLootDrop[];
  archetype: MonsterArchetypeId;
  usedAi: boolean;
}

const ARCHETYPE_DEFAULTS: Record<
  MonsterArchetypeId,
  {
    category: 'Custom' | 'Boss';
    maxHp: number;
    ac: number;
    dr: number;
    rangeSpaces: number;
    attackArea: MonsterAttackArea;
    attackFormula: string;
    damageFormula: string;
    dropsChest?: boolean;
    chestTier?: ChestTier;
  }
> = {
  skirmisher: {
    category: 'Custom',
    maxHp: 24,
    ac: 14,
    dr: 0,
    rangeSpaces: 1,
    attackArea: 'single',
    attackFormula: '1d20+5',
    damageFormula: '1d8+2',
  },
  ranged: {
    category: 'Custom',
    maxHp: 20,
    ac: 13,
    dr: 0,
    rangeSpaces: 5,
    attackArea: 'single',
    attackFormula: '1d20+5',
    damageFormula: '1d6+2',
  },
  brute: {
    category: 'Custom',
    maxHp: 40,
    ac: 15,
    dr: 2,
    rangeSpaces: 1,
    attackArea: 'cleave_3',
    attackFormula: '1d20+5',
    damageFormula: '1d10+3',
  },
  caster: {
    category: 'Custom',
    maxHp: 22,
    ac: 12,
    dr: 0,
    rangeSpaces: 4,
    attackArea: 'ranged_aoe',
    attackFormula: '1d20+5',
    damageFormula: '1d8+2',
  },
  boss: {
    category: 'Boss',
    maxHp: 64,
    ac: 16,
    dr: 2,
    rangeSpaces: 2,
    attackArea: 'cleave_3',
    attackFormula: '1d20+7',
    damageFormula: '2d6+4',
    dropsChest: true,
    chestTier: 'Epic',
  },
};

function sanitizeAdventurersText(text: string): string {
  return String(text || '')
    .replace(/\bClimbers\b/g, 'Adventurers')
    .replace(/\bclimbers\b/g, 'adventurers')
    .replace(/\bClimber\b/g, 'Adventurer')
    .replace(/\bclimber\b/g, 'adventurer');
}

function toTitleCase(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function inferArchetype(prompt: string, explicit?: MonsterArchetypeId): MonsterArchetypeId {
  if (explicit && ARCHETYPE_DEFAULTS[explicit]) return explicit;
  const p = prompt.toLowerCase();
  if (/\b(boss|overlord|dragon|king|queen|monarch|lord|titan|guardian|warden)\b/.test(p)) return 'boss';
  if (/\b(shaman|mage|wizard|warlock|sorcerer|necromancer|priest|caster|lich|witch)\b/.test(p)) return 'caster';
  if (/\b(archer|sniper|marksman|ranger|crossbow|bolt|sling|hunter)\b/.test(p)) return 'ranged';
  if (/\b(brute|ogre|troll|golem|knight|giant|armored|bear|behemoth|juggernaut)\b/.test(p)) return 'brute';
  return 'skirmisher';
}

function inferIconId(prompt: string, archetype: MonsterArchetypeId): MonsterIconId {
  const p = prompt.toLowerCase();
  if (/\b(goblin|imp|gremlin|kobold)\b/.test(p)) return 'goblin';
  if (/\b(orc|ogre|troll|giant|bugbear)\b/.test(p)) return 'orc';
  if (/\b(dragon|wyrm|drake|wyvern)\b/.test(p)) return 'dragon';
  if (/\b(serpent|snake|viper|basilisk|hydra|kasaka)\b/.test(p)) return 'serpent';
  if (/\b(spider|arachnid|tarantula)\b/.test(p)) return 'spider';
  if (/\b(skeleton|zombie|undead|lich|ghoul|wraith|ghost|bone|vampire)\b/.test(p)) return 'undead';
  if (/\b(knight|paladin|sentinel|guardian|soldier|bandit|captain)\b/.test(p)) return 'knight';
  if (/\b(wolf|bear|boar|beast|hound|owlbear|lycan|werewolf)\b/.test(p)) return 'beast';
  if (/\b(slime|ooze|cube|jelly)\b/.test(p)) return 'slime';
  if (/\b(demon|devil|fiend|hellhound)\b/.test(p)) return 'demon';
  if (/\b(golem|construct|automaton|statue)\b/.test(p)) return 'golem';
  if (/\b(insect|ant|beetle|mantis|scorpion|centipede)\b/.test(p)) return 'insect';
  return archetype === 'boss' ? 'boss' : 'goblin';
}

function inferEffectSpec(prompt: string): UnitEffectSpec | null {
  const p = prompt.toLowerCase();
  let kind: UnitEffectKind | null = null;
  if (/\b(poison|venom|toxic|acid|plague)\b/.test(p)) kind = 'poison';
  else if (/\b(fire|flame|burn|lava|inferno|ember|magma|pyro)\b/.test(p)) kind = 'burn';
  else if (/\b(frost|ice|cold|chill|freeze|web|sticky|mud|slow)\b/.test(p)) kind = 'slow';
  else if (/\b(bleed|blood|razor|claw|fang|rend|crimson)\b/.test(p)) kind = 'bleed';
  else if (/\b(crush|shatter|sunder|acid|corrode|heavy|armor)\b/.test(p)) kind = 'armor_break';
  else if (/\b(stun|shock|lightning|thunder|paralyz)\b/.test(p)) kind = 'stun';

  if (!kind) return null;
  const meta = UNIT_EFFECT_META[kind];
  return {
    kind,
    potency: kind === 'stun' ? 1 : 3,
    duration: kind === 'stun' ? 1 : 2,
    target: meta?.defaultTarget || 'enemy',
  };
}

function buildNameFromPrompt(prompt: string, archetype: MonsterArchetypeId): string {
  const clean = prompt
    .replace(/\b(?:with|who|that|uses|using|casts|casting|and|a|an|the|on|in|for|of)\b[\s\S]*/i, '')
    .replace(/[^a-zA-Z0-9\s'-]/g, ' ')
    .trim();
  const words = clean.split(/\s+/).filter(Boolean).slice(0, 4);
  if (words.length >= 1) return toTitleCase(words.join(' ')).slice(0, 50);
  const fallbackNames: Record<MonsterArchetypeId, string> = {
    skirmisher: 'Shadow Skirmisher',
    ranged: 'Tower Marksman',
    brute: 'Ironhide Brute',
    caster: 'Arcane Acolyte',
    boss: 'Floor Sovereign',
  };
  return fallbackNames[archetype];
}

async function tryGeminiMonsterPolish(opts: {
  prompt: string;
  draft: ManifestedMonsterDraft;
  floor: number;
  themeLabel: string;
}): Promise<{ name?: string; notes?: string; skillName?: string; skillDesc?: string } | null> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = (process.env.GEMINI_CHRONICLE_MODEL || 'gemini-4-hydrogen').trim();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 4500);
    });
    const call = ai.interactions
      .create({
        model,
        system_instruction:
          'You craft tabletop RPG monster entries for "The Tower". Return strictly valid JSON: {"name":"Short Monster Name","notes":"1 concise tactical/lore sentence.","skillName":"Signature Skill Name","skillDesc":"1 concise skill effect line."}. Always refer to players as "Adventurers" (never "Climbers").',
        input: `Floor: ${opts.floor}F (${opts.themeLabel})\nArchetype: ${opts.draft.archetype}\nPrompt: "${opts.prompt || opts.draft.name}"\nCurrent Name: ${opts.draft.name}`,
        store: false,
      })
      .catch(() => null);
    const interaction = await Promise.race([call, timeout]);
    if (timer) clearTimeout(timer);
    if (!interaction || !('output_text' in interaction)) return null;
    const raw = (interaction.output_text || '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as {
      name?: string;
      notes?: string;
      skillName?: string;
      skillDesc?: string;
    };
    return {
      name: parsed.name ? sanitizeAdventurersText(String(parsed.name).trim().slice(0, 50)) : undefined,
      notes: parsed.notes ? sanitizeAdventurersText(String(parsed.notes).trim().slice(0, 150)) : undefined,
      skillName: parsed.skillName ? sanitizeAdventurersText(String(parsed.skillName).trim().slice(0, 48)) : undefined,
      skillDesc: parsed.skillDesc ? sanitizeAdventurersText(String(parsed.skillDesc).trim().slice(0, 140)) : undefined,
    };
  } catch {
    return null;
  }
}

export async function manifestMonsterFromPrompt(opts: {
  prompt?: string;
  archetype?: MonsterArchetypeId;
  floor?: number;
  themeId?: string;
  skipAi?: boolean;
}): Promise<ManifestedMonsterDraft> {
  const floor = Math.max(1, Math.min(100, Math.trunc(Number(opts.floor) || 1)));
  const cleanPrompt = String(opts.prompt || '').trim().slice(0, 240);
  const themeId = String(opts.themeId || 'forest').trim() || 'forest';
  const themeLabel = getFloorThemeLabel(themeId);

  const archetype = inferArchetype(cleanPrompt, opts.archetype);
  const base = ARCHETYPE_DEFAULTS[archetype];
  const name = buildNameFromPrompt(cleanPrompt, archetype);
  const iconId = inferIconId(cleanPrompt || name, archetype);
  const effectSpec = inferEffectSpec(cleanPrompt);
  const healFormula = /\b(shaman|priest|healer|vampire|regen|drain)\b/i.test(cleanPrompt) ? '1d6+2' : undefined;

  const baseEntryLike: Partial<BestiaryEntry> & { name: string } = {
    name,
    category: base.category,
    maxHp: base.maxHp,
    ac: base.ac,
    dr: base.dr,
    rangeSpaces: base.rangeSpaces,
    attackArea: base.attackArea,
    damageFormula: base.damageFormula,
  };

  const skills = getDefaultSkillsForMonster(baseEntryLike).map((sk, idx) =>
    idx === 0 && effectSpec ? { ...sk, effectSpec } : sk,
  );
  const lootTable = getDefaultLootTableForMonster(baseEntryLike);

  const draft: ManifestedMonsterDraft = {
    name,
    category: base.category,
    iconId,
    maxHp: base.maxHp,
    ac: base.ac,
    dr: base.dr,
    rangeSpaces: base.rangeSpaces,
    attackArea: base.attackArea,
    attackAreaModifier: 0,
    attackFormula: base.attackFormula,
    damageFormula: base.damageFormula,
    ...(healFormula ? { healFormula } : {}),
    ...(effectSpec ? { effectSpec } : {}),
    ...(base.dropsChest !== undefined ? { dropsChest: base.dropsChest } : {}),
    ...(base.chestTier ? { chestTier: base.chestTier } : {}),
    notes: cleanPrompt
      ? sanitizeAdventurersText(`${toTitleCase(archetype)} forged from "${cleanPrompt}" (${themeLabel}).`)
      : `${toTitleCase(archetype)} calibrated for Floor 1 baseline (${themeLabel}).`,
    skills,
    lootTable,
    archetype,
    usedAi: false,
  };

  if (!opts.skipAi && cleanPrompt) {
    const polish = await tryGeminiMonsterPolish({ prompt: cleanPrompt, draft, floor, themeLabel });
    if (polish) {
      draft.usedAi = true;
      if (polish.name) draft.name = polish.name;
      if (polish.notes) draft.notes = polish.notes;
      if (draft.skills[0]) {
        if (polish.skillName) draft.skills[0].name = polish.skillName;
        if (polish.skillDesc) draft.skills[0].description = polish.skillDesc;
      }
    }
  }

  return draft;
}

const BIOME_MONSTER_POOLS: Record<string, Array<{ prefix: string; noun: string; archetype: MonsterArchetypeId; effect?: UnitEffectKind }>> = {
  forest: [
    { prefix: 'Mossfang', noun: 'Goblin Stalker', archetype: 'skirmisher', effect: 'poison' },
    { prefix: 'Briar', noun: 'Goblin Archer', archetype: 'ranged', effect: 'poison' },
    { prefix: 'Thornback', noun: 'Dire Wolf', archetype: 'beast' as never },
    { prefix: 'Elderbark', noun: 'Forest Shaman', archetype: 'caster', effect: 'slow' },
    { prefix: 'Ancient', noun: 'Grove Guardian', archetype: 'boss', effect: 'armor_break' },
  ],
  frost: [
    { prefix: 'Rime', noun: 'Frost Wolf', archetype: 'skirmisher', effect: 'slow' },
    { prefix: 'Glacier', noun: 'Ice Archer', archetype: 'ranged', effect: 'slow' },
    { prefix: 'Permafrost', noun: 'Golem', archetype: 'brute', effect: 'armor_break' },
    { prefix: 'Cryo', noun: 'Lich Acolyte', archetype: 'caster', effect: 'slow' },
    { prefix: 'Winter', noun: 'Frost Wyrm', archetype: 'boss', effect: 'slow' },
  ],
  volcanic: [
    { prefix: 'Cinder', noun: 'Imp', archetype: 'skirmisher', effect: 'burn' },
    { prefix: 'Magma', noun: 'Hound', archetype: 'brute', effect: 'burn' },
    { prefix: 'Ashen', noun: 'Pyromancer', archetype: 'caster', effect: 'burn' },
    { prefix: 'Obsidian', noun: 'Fire Drake', archetype: 'boss', effect: 'burn' },
  ],
  desert: [
    { prefix: 'Dune', noun: 'Scorpion', archetype: 'skirmisher', effect: 'poison' },
    { prefix: 'Sunbaked', noun: 'Sand Raider', archetype: 'ranged', effect: 'bleed' },
    { prefix: 'Sandstone', noun: 'Golem', archetype: 'brute', effect: 'armor_break' },
    { prefix: 'Mirage', noun: 'Sand Serpent', archetype: 'boss', effect: 'poison' },
  ],
  shinsu_sea: [
    { prefix: 'Tidal', noun: 'Serpent', archetype: 'skirmisher', effect: 'bleed' },
    { prefix: 'Abyssal', noun: 'Shinsu Caster', archetype: 'caster', effect: 'slow' },
    { prefix: 'Coral', noun: 'Sentinel', archetype: 'brute', effect: 'armor_break' },
    { prefix: 'Deep', noun: 'Leviathan Spawn', archetype: 'boss', effect: 'stun' },
  ],
};

export function generateRandomFloorMonster(opts: {
  floor?: number;
  themeId?: string;
  archetype?: MonsterArchetypeId;
}): ManifestedMonsterDraft {
  const floor = Math.max(1, Math.min(100, Math.trunc(Number(opts.floor) || 1)));
  const themeId = String(opts.themeId || 'forest').toLowerCase();
  const poolKey =
    /frost|ice|red_gate/.test(themeId)
      ? 'frost'
      : /volcan|demon|hell|fire|dragon/.test(themeId)
        ? 'volcanic'
        : /desert/.test(themeId)
          ? 'desert'
          : /shinsu|water|sunken/.test(themeId)
            ? 'shinsu_sea'
            : 'forest';
  const pool = BIOME_MONSTER_POOLS[poolKey] || BIOME_MONSTER_POOLS.forest;
  const filteredPool = opts.archetype
    ? pool.filter((p) => p.archetype === opts.archetype)
    : pool;
  const choices = filteredPool.length > 0 ? filteredPool : pool;
  const pick = choices[crypto.randomInt(0, choices.length)];
  const archetype: MonsterArchetypeId = ARCHETYPE_DEFAULTS[pick.archetype] ? pick.archetype : 'skirmisher';
  const base = ARCHETYPE_DEFAULTS[archetype];
  const name = `${pick.prefix} ${pick.noun}`.slice(0, 50);
  const iconId = inferIconId(name, archetype);
  const effectSpec: UnitEffectSpec | null = pick.effect
    ? {
        kind: pick.effect,
        potency: pick.effect === 'stun' ? 1 : 3,
        duration: pick.effect === 'stun' ? 1 : 2,
        target: UNIT_EFFECT_META[pick.effect]?.defaultTarget || 'enemy',
      }
    : null;
  const baseEntryLike: Partial<BestiaryEntry> & { name: string } = {
    name,
    category: base.category,
    maxHp: base.maxHp,
    ac: base.ac,
    dr: base.dr,
    rangeSpaces: base.rangeSpaces,
    attackArea: base.attackArea,
    damageFormula: base.damageFormula,
  };
  const skills = getDefaultSkillsForMonster(baseEntryLike).map((sk, idx) =>
    idx === 0 && effectSpec ? { ...sk, effectSpec } : sk,
  );
  const lootTable = getDefaultLootTableForMonster(baseEntryLike);

  return {
    name,
    category: base.category,
    iconId,
    maxHp: base.maxHp,
    ac: base.ac,
    dr: base.dr,
    rangeSpaces: base.rangeSpaces,
    attackArea: base.attackArea,
    attackAreaModifier: 0,
    attackFormula: base.attackFormula,
    damageFormula: base.damageFormula,
    ...(effectSpec ? { effectSpec } : {}),
    ...(base.dropsChest !== undefined ? { dropsChest: base.dropsChest } : {}),
    ...(base.chestTier ? { chestTier: base.chestTier } : {}),
    notes: `Random ${floor}F ${getFloorThemeLabel(themeId)} encounter.`,
    skills,
    lootTable,
    archetype,
    usedAi: false,
  };
}
