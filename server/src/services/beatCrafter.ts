import { GoogleGenAI } from '@google/genai';
import {
  generateArenaTerrainFromPrompt,
  generateThemedStoryBeat,
  getChestDefaultsForFloor,
  getFloorThemeLabel,
  scaleMonsterForFloor,
  scaleTreasureForFloor,
  type ArenaTerrainTile,
  type BeatEncounterSpec,
  type BeatTreasureSpec,
  type BeatUnlockReward,
  type BestiaryEntry,
  type ChestTier,
  type ChestTierConfig,
  type EquipmentSlot,
  type ExplorationBeatState,
  type ExplorationHubState,
  type MonsterIconId,
  type NpcEntry,
  type SettlementBuildState,
  type StoryPromptBranch,
  type TreasureEntry,
} from '../../../shared';
import { manifestExplorationBeat } from './explorationCrafter';
import { craftSettlementBuildState } from './settlementBuildCrafter';
import { craftExplorationHubState } from './explorationHubCrafter';
import { extractAllyRulerName, extractRegionName, parseBeatUnlocksFromNotes } from './beatUnlocks';

export type BeatPresetId =
  | 'ambush'
  | 'boss'
  | 'camp_npc'
  | 'choice'
  | 'treasure'
  | 'exploration'
  | 'settlement_build'
  | 'exploration_hub';

export interface ManifestedBeatDraft {
  beatType: 'combat' | 'narration' | 'exploration' | 'settlement_build' | 'exploration_hub';
  preset: BeatPresetId;
  title: string;
  floor: number;
  xpReward: number;
  maxRounds: number;
  gridSize: number;
  narration: string;
  dmSecret: string;
  biome: string;
  terrainPrompt: string;
  terrain: ArenaTerrainTile[];
  encounters: BeatEncounterSpec[];
  npcs: Array<{
    name: string;
    npcRole: string;
    dialogue: string;
    rewardType: string;
    rewardItemName: string;
    rewardXp: number;
    startX: number | null;
    startY: number | null;
  }>;
  chests: Array<{
    name: string;
    tier: ChestTier;
    gold: number;
    manaStones: number;
    itemName: string;
    x: number;
    y: number;
  }>;
  treasures: BeatTreasureSpec[];
  newRosterEntries: {
    monsters: BestiaryEntry[];
    npcs: NpcEntry[];
    treasures: TreasureEntry[];
  };
  exploration?: ExplorationBeatState | null;
  settlementBuild?: SettlementBuildState | null;
  explorationHub?: ExplorationHubState | null;
  completionUnlocks?: BeatUnlockReward[];
  promptQuestion?: string;
  promptOptions?: string[];
  promptBranches?: StoryPromptBranch[];
  usedAi: boolean;
}

const VALID_PRESETS: BeatPresetId[] = [
  'ambush',
  'boss',
  'camp_npc',
  'choice',
  'treasure',
  'exploration',
  'settlement_build',
  'exploration_hub',
];

const WORD_COUNT_MAP: Record<string, number> = {
  one: 1,
  a: 1,
  an: 1,
  two: 2,
  pair: 2,
  duo: 2,
  three: 3,
  trio: 3,
  four: 4,
  five: 5,
  pack: 3,
  squad: 4,
  swarm: 5,
};

function sanitizeAdventurersText(text: string): string {
  return String(text || '')
    .replace(/\bClimbers\b/g, 'Adventurers')
    .replace(/\bclimbers\b/g, 'adventurers')
    .replace(/\bClimber\b/g, 'Adventurer')
    .replace(/\bclimber\b/g, 'adventurer');
}

function resolvePresetAndBeatType(opts: {
  prompt: string;
  preset?: BeatPresetId;
  beatType?: 'combat' | 'narration' | 'exploration' | 'settlement_build' | 'exploration_hub';
}): { preset: BeatPresetId; beatType: 'combat' | 'narration' | 'exploration' | 'settlement_build' | 'exploration_hub' } {
  const p = opts.prompt.toLowerCase();
  const hasExplicitPreset = Boolean(opts.preset && VALID_PRESETS.includes(opts.preset));
  let preset: BeatPresetId = hasExplicitPreset ? (opts.preset as BeatPresetId) : 'ambush';

  if (!hasExplicitPreset && opts.beatType === 'exploration_hub') {
    preset = 'exploration_hub';
  } else if (!hasExplicitPreset && opts.beatType === 'settlement_build') {
    preset = 'settlement_build';
  } else if (!hasExplicitPreset && opts.beatType === 'exploration') {
    preset = 'exploration';
  } else if (!hasExplicitPreset && p) {
    if (/\b(settlement\s+creation|build\s+(a\s+)?settlement|gather\s+materials|circular\s+wall|resting\s+station|religion\s+spot)\b/.test(p)) {
      preset = 'settlement_build';
    } else if (
      (/\b(explore\s+the\s+surrounding\s+area|exploration\s+hub)\b/.test(p) ||
        (/\b1st\s+(?:exploration|encounter)\b/.test(p) && /\b2nd\s+(?:exploration|encounter)\b/.test(p))) &&
      /\bunlocked\b/i.test(p)
    ) {
      preset = 'exploration_hub';
    } else if (/\b(explor(?:e|ation)|point-crawl|expedition|trailhead|journey\s+from|travel\s+from)\b/.test(p)) {
      preset = 'exploration';
    } else if (/boss|guardian|overlord|dragon|king|commander|queen/.test(p)) preset = 'boss';
    else if (/campfire|camp\b|merchant|blacksmith|innkeeper|npc|scout|sage|traveler/.test(p)) preset = 'camp_npc';
    else if (/riddle|choice|decide|puzzle|altar|shrine|question|door|\?/.test(p)) preset = 'choice';
    else if (/treasure|vault|relic|hoard/.test(p) && !/ambush|goblin|orc|wolf|spider|bandit|attack/.test(p)) preset = 'treasure';
  }

  let beatType: 'combat' | 'narration' | 'exploration' | 'settlement_build' | 'exploration_hub' =
    preset === 'exploration_hub'
      ? 'exploration_hub'
      : preset === 'settlement_build'
        ? 'settlement_build'
        : preset === 'exploration'
          ? 'exploration'
          : preset === 'camp_npc' || preset === 'choice'
            ? 'narration'
            : 'combat';

  if (
    opts.beatType === 'combat' ||
    opts.beatType === 'narration' ||
    opts.beatType === 'exploration' ||
    opts.beatType === 'settlement_build' ||
    opts.beatType === 'exploration_hub'
  ) {
    beatType = opts.beatType;
  } else if (!hasExplicitPreset && !opts.beatType && p) {
    if (/no combat|peaceful|dialogue|roleplay|talk|riddle|puzzle/.test(p)) {
      beatType = 'narration';
    }
  }

  return { preset, beatType };
}

function getPresetDefaults(preset: BeatPresetId, floor: number): { xpReward: number; maxRounds: number } {
  switch (preset) {
    case 'boss':
      return { xpReward: 120 + floor * 60, maxRounds: 25 };
    case 'camp_npc':
      return { xpReward: 40 + floor * 20, maxRounds: 20 };
    case 'choice':
      return { xpReward: 50 + floor * 25, maxRounds: 20 };
    case 'treasure':
      return { xpReward: 60 + floor * 30, maxRounds: 20 };
    case 'exploration':
      return { xpReward: 80 + floor * 40, maxRounds: 20 };
    case 'settlement_build':
      return { xpReward: 60 + floor * 30, maxRounds: 20 };
    case 'exploration_hub':
      return { xpReward: 80 + floor * 40, maxRounds: 20 };
    case 'ambush':
    default:
      return { xpReward: 60 + floor * 40, maxRounds: 20 };
  }
}

const SPECIALIZATION_MODIFIERS = new Set([
  'archer',
  'marksman',
  'sniper',
  'mage',
  'wizard',
  'shaman',
  'caster',
  'warlock',
  'necromancer',
  'priest',
  'chief',
  'king',
  'queen',
  'lord',
  'boss',
  'overlord',
  'brute',
  'knight',
  'captain',
  'warden',
  'elite',
  'assassin',
  'trapper',
  'guardian',
  'sentinel',
  'rider',
  'shambler',
  'ambusher',
  'berserker',
]);

const NON_MONSTER_NOUNS = /\b(chest|chests|treasure|treasures|gold|coin|coins|potion|potions|elixir|scroll|sword|blade|bow|shield|armor|helm|boots|ring|amulet|relic|artifact|floor|floors|round|rounds|room|rooms|door|doors|campfire|camp|river|bridge|tree|trees|boulder|rock|cliff|npc|merchant|blacksmith|scout|sage|healer|guard|innkeeper|smuggler|traveler|wanderer|alchemist|guide|elder|villager|survivor|option|options|choice|riddle|puzzle)\b/i;

const NPC_ROLE_WORDS = [
  'merchant',
  'blacksmith',
  'scout',
  'sage',
  'healer',
  'guard',
  'innkeeper',
  'smuggler',
  'traveler',
  'wanderer',
  'alchemist',
  'guide',
  'villager',
  'elder',
  'survivor',
] as const;

const ITEM_KEYWORD_REGEX =
  /\b(sword|blade|katana|dagger|axe|hammer|spear|bow|crossbow|staff|wand|shield|armor|plate|mail|robe|cloak|helm|helmet|crown|boots|greaves|ring|amulet|pendant|orb|relic|potion|elixir|scroll|tome|grimoire|manual|gem|crystal|artifact)\b/i;

interface ParsedMonsterGroup {
  qty: number;
  phrase: string;
  label: string;
}

function singularizeWord(word: string): string {
  const w = word.toLowerCase().trim();
  if (!w) return '';
  if (w === 'wolves') return 'wolf';
  if (w === 'thieves') return 'thief';
  if (w === 'elves') return 'elf';
  if (w === 'dwarves') return 'dwarf';
  if (w === 'shamen' || w === 'shamans') return 'shaman';
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses') || w.endsWith('xes') || w.endsWith('ches') || w.endsWith('shes')) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

function normalizeCreatureTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map(singularizeWord)
    .filter((w) => w.length >= 2 && !/^(the|a|an|of|and|with)$/.test(w));
}

function toTitleCase(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function pluralizeLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return trimmed;
  if (/s$/i.test(trimmed)) return trimmed;
  if (/wolf$/i.test(trimmed)) return `${trimmed.slice(0, -1)}ves`;
  return `${trimmed}s`;
}

function parseMonsterGroups(prompt: string, preset: BeatPresetId): ParsedMonsterGroup[] {
  const clean = prompt.trim();
  if (!clean) return [];

  // Strip trailing non-monster clauses (locations, loot, NPCs) before splitting monster groups
  const trimmedClause = clean
    .replace(/\b(?:guarding|holding|carrying|protecting|near|beside|inside|around|under|over|in\s+the|at\s+the|at\s+a|on\s+the|with\s+(?:a|an|the)\s+(?:locked|rare|epic|common|uncommon|legendary|mythic|hidden|chest|treasure|campfire|merchant|blacksmith|scout|.*?\b(?:sword|blade|bow|shield|armor|relic|potion|elixir|scroll|tome|grimoire|ring|amulet|orb|helm|boots)))\b[\s\S]*/i, '')
    .trim();

  const segments = trimmedClause
    .split(/\s*(?:,|&|\+|\band\b|\bplus\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const groups: ParsedMonsterGroup[] = [];
  let totalQty = 0;

  for (const seg of segments) {
    // Strip trailing action words like "ambush", "attack", "waiting", "watching"
    const cleanedSeg = seg
      .replace(/\b(ambush(?:ing)?|attack(?:ing)?|wait(?:ing)?|watch(?:ing)?|lurk(?:ing)?|block(?:ing)?|patrol(?:ling)?|emerge(?:s|d|ing)?)\b[\s\S]*/i, '')
      .trim();
    if (!cleanedSeg) continue;

    let qty = 0;
    let rawPhrase = '';

    const numMatch = cleanedSeg.match(/^(\d{1,2})\s*(?:x\s*)?([a-z][a-z\s'-]{1,40})$/i);
    if (numMatch) {
      qty = Math.max(1, Math.min(12, Number(numMatch[1]) || 1));
      rawPhrase = numMatch[2].trim();
    } else {
      const wordMatch = cleanedSeg.match(/^([a-z]+)\s+(?:of\s+)?([a-z][a-z\s'-]{1,40})$/i);
      if (wordMatch && WORD_COUNT_MAP[wordMatch[1].toLowerCase()] !== undefined) {
        qty = WORD_COUNT_MAP[wordMatch[1].toLowerCase()];
        rawPhrase = wordMatch[2].trim();
      }
    }

    if (!qty || !rawPhrase) continue;
    if (NON_MONSTER_NOUNS.test(rawPhrase)) continue;

    const tokens = normalizeCreatureTokens(rawPhrase);
    if (tokens.length === 0) continue;
    const phrase = tokens.join(' ');
    const remainingCap = Math.max(0, 12 - totalQty);
    if (remainingCap <= 0) break;
    const cappedQty = Math.min(qty, remainingCap);
    totalQty += cappedQty;
    groups.push({
      qty: cappedQty,
      phrase,
      label: toTitleCase(phrase),
    });
  }

  if (groups.length > 0) return groups;

  // Fallback: single-group quantity detection if no explicit "<qty> <creature>" matched cleanly
  const fallbackNum = clean.match(/\b(\d{1,2})\s*(?:x\s*)?([a-z]+)/i);
  if (fallbackNum && !NON_MONSTER_NOUNS.test(fallbackNum[2])) {
    const qty = Math.max(1, Math.min(8, Number(fallbackNum[1]) || 1));
    const phrase = singularizeWord(fallbackNum[2]);
    if (phrase.length >= 3) {
      return [{ qty, phrase, label: toTitleCase(phrase) }];
    }
  }
  const lower = clean.toLowerCase();
  for (const [word, count] of Object.entries(WORD_COUNT_MAP)) {
    const re = new RegExp(`\\b${word}\\s+(?:[a-z]+\\s+)?(goblin|orc|wolf|wolves|spider|skeleton|slime|bandit|knight|golem|demon|drake|beast|guard|sentry|monster|enemy|enemies|foe|foes)s?\\b`, 'i');
    const m = lower.match(re);
    if (m) {
      const phrase = singularizeWord(m[1]);
      return [{ qty: count, phrase, label: toTitleCase(phrase) }];
    }
  }
  if (preset === 'boss' || preset === 'treasure') return [];
  return [];
}

function findFaithfulBestiaryMatch(phrase: string, bestiary: BestiaryEntry[]): BestiaryEntry | null {
  if (bestiary.length === 0 || !phrase.trim()) return null;
  const targetTokens = normalizeCreatureTokens(phrase);
  if (targetTokens.length === 0) return null;
  const targetKey = targetTokens.join(' ');

  // 1. Exact normalized match wins immediately
  for (const entry of bestiary) {
    const entryTokens = normalizeCreatureTokens(entry.name);
    if (entryTokens.join(' ') === targetKey) return entry;
  }

  // 2. Same-word-set match (e.g. reordered adjectives) without ever substituting a specialized/different variant
  const targetSorted = [...targetTokens].sort().join(' ');
  for (const entry of bestiary) {
    const entryTokens = normalizeCreatureTokens(entry.name);
    if (entryTokens.length === targetTokens.length && [...entryTokens].sort().join(' ') === targetSorted) {
      return entry;
    }
  }
  return null;
}

function inferMonsterIconId(text: string, isBoss: boolean): MonsterIconId {
  const l = text.toLowerCase();
  if (/\b(goblin|imp|gremlin|kobold)\b/.test(l)) return 'goblin';
  if (/\b(orc|ogre|troll|giant|bugbear)\b/.test(l)) return 'orc';
  if (/\b(dragon|wyrm|drake|wyvern)\b/.test(l)) return 'dragon';
  if (/\b(serpent|snake|viper|kasaka|hydra)\b/.test(l)) return 'serpent';
  if (/\b(spider|arachnid|tarantula)\b/.test(l)) return 'spider';
  if (/\b(skeleton|zombie|undead|lich|ghoul|wraith|ghost|bone)\b/.test(l)) return 'undead';
  if (/\b(knight|paladin|sentinel|guardian|soldier|bandit|captain)\b/.test(l)) return 'knight';
  if (/\b(wolf|bear|boar|beast|hound|owlbear|lycan|werewolf)\b/.test(l)) return 'beast';
  if (/\b(slime|ooze|cube|jelly)\b/.test(l)) return 'slime';
  if (/\b(demon|devil|fiend|hellhound)\b/.test(l)) return 'demon';
  if (/\b(golem|construct|automaton|statue)\b/.test(l)) return 'golem';
  if (/\b(insect|ant|beetle|mantis|scorpion|centipede)\b/.test(l)) return 'insect';
  return isBoss ? 'boss' : 'goblin';
}

function synthesizeBestiaryEntry(phrase: string, floor: number, preset: BeatPresetId): BestiaryEntry {
  const lower = phrase.toLowerCase();
  const isRanged = /\b(archer|bow|sniper|marksman|mage|wizard|shaman|warlock|caster|crossbow|ranger)\b/.test(lower);
  const isBoss =
    preset === 'boss' ||
    /\b(boss|king|queen|lord|overlord|dragon|chief|commander|titan|monarch)\b/.test(lower);
  const isBrute = /\b(brute|ogre|troll|golem|knight|guardian|sentinel|giant|bear|armored)\b/.test(lower);

  const label = toTitleCase(phrase);
  const iconId = inferMonsterIconId(lower, isBoss);
  const slug = phrase.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'creature';

  let maxHp = 22;
  let ac = 13;
  let dr = 0;
  let attackFormula = '1d20+4';
  let damageFormula = '1d6+2';
  let rangeSpaces = isRanged ? 4 : 1;
  let category: BestiaryEntry['category'] = 'Custom';

  if (isBoss) {
    category = 'Boss';
    maxHp = 52;
    ac = 15;
    dr = 2;
    attackFormula = '1d20+6';
    damageFormula = '2d6+3';
    rangeSpaces = isRanged || iconId === 'dragon' ? 4 : 1;
  } else if (isBrute) {
    maxHp = 38;
    ac = 14;
    dr = 2;
    attackFormula = '1d20+5';
    damageFormula = '1d10+3';
  } else if (isRanged) {
    maxHp = 20;
    ac = 13;
    dr = 0;
    attackFormula = '1d20+5';
    damageFormula = '1d6+2';
  }

  return {
    id: `best-custom-${slug}-${Date.now().toString(36)}`,
    name: label,
    category,
    maxHp,
    ac,
    dr,
    attackFormula,
    damageFormula,
    rangeSpaces,
    iconId,
    attackArea: 'single',
    ...(isBoss ? { dropsChest: true } : {}),
    notes: `Auto-generated ${rangeSpaces > 1 ? `ranged (${rangeSpaces} Sp)` : 'melee'} creature (${floor}F).`,
  };
}

function pickFallbackBestiaryMonster(prompt: string, preset: BeatPresetId, bestiary: BestiaryEntry[]): BestiaryEntry | null {
  if (bestiary.length === 0) return null;
  const p = prompt.toLowerCase();
  if (p) {
    const tokens = p.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    let bestScore = 0;
    let bestEntry: BestiaryEntry | null = null;
    for (const entry of bestiary) {
      const hay = `${entry.name} ${entry.category || ''}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok) || (tok.endsWith('s') && hay.includes(tok.slice(0, -1)))) {
          score += tok.length;
        }
      }
      if (preset === 'boss' && entry.category === 'Boss') score += 2;
      if (score > bestScore) {
        bestScore = score;
        bestEntry = entry;
      }
    }
    if (bestEntry && bestScore > 0) return bestEntry;
  }

  if (preset === 'boss') {
    const bosses = bestiary.filter((b) => b.category === 'Boss');
    if (bosses.length > 0) return bosses[0];
  }
  const nonBosses = bestiary.filter((b) => b.category !== 'Boss');
  return (nonBosses.length > 0 ? nonBosses : bestiary)[0] || null;
}

function extractAndResolveNpcs(
  cleanPrompt: string,
  floor: number,
  wantsNpc: boolean,
  npcRoster: NpcEntry[],
): { npcs: ManifestedBeatDraft['npcs']; newNpcs: NpcEntry[] } {
  if (!wantsNpc) return { npcs: [], newNpcs: [] };
  const p = cleanPrompt.toLowerCase();

  // Check if an existing roster NPC is explicitly mentioned
  const existingByName = npcRoster.find((n) => p.includes(n.name.toLowerCase()));
  if (existingByName) {
    return {
      npcs: [
        {
          name: existingByName.name,
          npcRole: existingByName.role,
          dialogue: sanitizeAdventurersText(existingByName.dialogue),
          rewardType: 'none',
          rewardItemName: '',
          rewardXp: 40,
          startX: null,
          startY: null,
        },
      ],
      newNpcs: [],
    };
  }

  // Check for an allied ruler title + name (e.g., "KING WHISKERS - BEAVER RACE") on non-boss lines
  const rulerName = extractAllyRulerName(cleanPrompt);
  if (rulerName) {
    const region = extractRegionName(cleanPrompt);
    const dialogue = region
      ? `Welcome to ${region}, Adventurers. Aid us against the threat ahead and our builders will stand with your settlement.`
      : `Well met, Adventurers. Aid us against the threat ahead and our builders will stand with your settlement.`;
    const newNpcEntry: NpcEntry = {
      id: `npc-custom-${rulerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
      name: rulerName,
      role: 'Ruler',
      origin: 'Custom',
      level: Math.max(1, floor),
      firstAppearedFloor: floor,
      stats: { STR: 10, DEX: 12, CON: 11, INT: 13, WIS: 13, CHA: 15 },
      maxHp: 22 + floor * 5,
      ac: 12 + Math.floor(floor / 3),
      story: region ? `Ruler encountered in ${region} on Floor ${floor}.` : `Allied ruler encountered on Floor ${floor}.`,
      dialogue,
    };
    return {
      npcs: [
        {
          name: rulerName,
          npcRole: 'Ruler',
          dialogue,
          rewardType: 'xp',
          rewardItemName: '',
          rewardXp: 30 * floor,
          startX: null,
          startY: null,
        },
      ],
      newNpcs: [newNpcEntry],
    };
  }

  // Extract explicit NPC name + role from prompt
  let extractedName = '';
  let extractedRole = '';

  const roleNamedMatch = cleanPrompt.match(
    new RegExp(
      `\\b(?:[a-z]+\\s+){0,2}(${NPC_ROLE_WORDS.join('|')})\\s+(?:named|called)\\s+([A-Za-z][a-z'-]+(?:\\s+(?!(?:at|in|on|by|near|with|and|for|from|who|the|a|an)\\b)[A-Za-z][a-z'-]+)?)`,
      'i',
    ),
  );
  const nameTheRoleMatch = cleanPrompt.match(
    new RegExp(`\\b([A-Z][a-z]+)\\s+the\\s+(${NPC_ROLE_WORDS.join('|')})\\b`, 'i'),
  );

  if (roleNamedMatch) {
    extractedRole = toTitleCase(roleNamedMatch[1]);
    extractedName = toTitleCase(roleNamedMatch[2]);
  } else if (nameTheRoleMatch) {
    extractedName = toTitleCase(nameTheRoleMatch[1]);
    extractedRole = toTitleCase(nameTheRoleMatch[2]);
  } else {
    const roleOnlyMatch = cleanPrompt.match(new RegExp(`\\b(${NPC_ROLE_WORDS.join('|')})\\b`, 'i'));
    if (roleOnlyMatch) {
      extractedRole = toTitleCase(roleOnlyMatch[1]);
    }
  }

  // If no explicit custom name was given, try matching by role in existing roster
  if (!extractedName) {
    const existingByRole =
      (extractedRole && npcRoster.find((n) => n.role.toLowerCase() === extractedRole.toLowerCase())) ||
      npcRoster[0];
    if (existingByRole && !extractedRole) {
      return {
        npcs: [
          {
            name: existingByRole.name,
            npcRole: existingByRole.role,
            dialogue: sanitizeAdventurersText(existingByRole.dialogue),
            rewardType: 'none',
            rewardItemName: '',
            rewardXp: 40,
            startX: null,
            startY: null,
          },
        ],
        newNpcs: [],
      };
    }
    if (existingByRole && existingByRole.role.toLowerCase() === extractedRole.toLowerCase()) {
      return {
        npcs: [
          {
            name: existingByRole.name,
            npcRole: existingByRole.role,
            dialogue: sanitizeAdventurersText(existingByRole.dialogue),
            rewardType: 'none',
            rewardItemName: '',
            rewardXp: 40,
            startX: null,
            startY: null,
          },
        ],
        newNpcs: [],
      };
    }
  }

  const finalRole = extractedRole || 'Guide';
  const finalName = extractedName || `${floor}F ${finalRole}`;
  const dialogue = `Keep your guard up on ${floor}F, Adventurers. Let me share what I know before you press deeper.`;

  const newNpcEntry: NpcEntry = {
    id: `npc-custom-${finalName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
    name: finalName,
    role: finalRole,
    origin: 'Custom',
    level: Math.max(1, floor),
    firstAppearedFloor: floor,
    stats: { STR: 10, DEX: 12, CON: 11, INT: 12, WIS: 12, CHA: 13 },
    maxHp: 18 + floor * 4,
    ac: 11 + Math.floor(floor / 3),
    story: `Encountered on Floor ${floor} (${finalRole}).`,
    dialogue,
  };

  return {
    npcs: [
      {
        name: finalName,
        npcRole: finalRole,
        dialogue,
        rewardType: 'xp',
        rewardItemName: '',
        rewardXp: 25 * floor,
        startX: null,
        startY: null,
      },
    ],
    newNpcs: [newNpcEntry],
  };
}

function synthesizeTreasureEntry(rawName: string, floor: number): TreasureEntry {
  const name = toTitleCase(rawName.trim());
  const lower = name.toLowerCase();

  let category: TreasureEntry['category'] = 'relic';
  let slot: EquipmentSlot | '' = 'relic';
  let attackBonus = 0;
  let damageDice = '';
  let acBonus = 0;
  let drBonus = 0;
  let notes = `Discovered on Floor ${floor}.`;

  if (/\b(sword|blade|katana|dagger|axe|hammer|spear|bow|crossbow|staff|wand)\b/.test(lower)) {
    category = 'weapon';
    slot = 'mainHand';
    attackBonus = Math.max(1, Math.min(5, Math.ceil(floor / 2)));
    damageDice = /\b(dagger|wand)\b/.test(lower) ? '1d6+1' : /\b(axe|hammer)\b/.test(lower) ? '1d10+1' : '1d8+1';
    notes = `Custom floor-scaled weapon (${damageDice}).`;
  } else if (/\bshield\b/.test(lower)) {
    category = 'armor';
    slot = 'offHand';
    acBonus = 2;
    drBonus = 1;
    notes = 'Off-hand defensive shield (+2 AC, +1 DR).';
  } else if (/\b(helm|helmet|crown)\b/.test(lower)) {
    category = 'armor';
    slot = 'head';
    acBonus = 1;
    drBonus = 1;
    notes = 'Headgear offering +1 AC and +1 DR.';
  } else if (/\b(armor|plate|mail|robe)\b/.test(lower)) {
    category = 'armor';
    slot = 'body';
    acBonus = 2;
    drBonus = 1;
    notes = 'Protective body armor (+2 AC, +1 DR).';
  } else if (/\b(boots|greaves)\b/.test(lower)) {
    category = 'armor';
    slot = 'boots';
    acBonus = 1;
    notes = 'Swift combat boots (+1 AC).';
  } else if (/\b(potion|elixir|scroll)\b/.test(lower)) {
    category = 'consumable';
    slot = '';
    const heal = 10 + floor * 5;
    notes = /\bmana\b/.test(lower) ? `Restores +${Math.max(4, floor * 2)} MP.` : `Restores +${heal} HP.`;
  } else if (/\b(tome|grimoire|manual)\b/.test(lower)) {
    category = 'skill_book';
    slot = '';
    notes = 'Arcane manual containing ancient techniques.';
  } else {
    category = 'relic';
    slot = 'relic';
    acBonus = 1;
    notes = 'Tower relic granting +1 AC.';
  }

  return {
    id: `tr-custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
    name,
    category,
    origin: 'Custom',
    floorLevel: floor,
    slot,
    attackBonus,
    damageDice,
    acBonus,
    drBonus,
    baseGold: 60 + floor * 35,
    baseManaStones: Math.max(1, Math.floor(floor / 2) + 1),
    notes,
  };
}

function extractAndResolveTreasures(
  cleanPrompt: string,
  floor: number,
  preset: BeatPresetId,
  treasureCatalog: TreasureEntry[],
): { treasures: BeatTreasureSpec[]; newTreasures: TreasureEntry[] } {
  const treasures: BeatTreasureSpec[] = [];
  const newTreasures: TreasureEntry[] = [];
  const lower = cleanPrompt.toLowerCase();

  // Check if an existing catalog treasure is explicitly named
  const matchedCatalog = treasureCatalog.find((t) => lower.includes(t.name.toLowerCase()));
  if (matchedCatalog) {
    const sc = scaleTreasureForFloor(matchedCatalog, floor);
    treasures.push({
      id: `tr-${Date.now().toString(36)}`,
      name: sc.name,
      category: sc.category,
      qty: 1,
      gold: sc.scaledGold,
      manaStones: sc.scaledManaStones,
      slot: sc.slot || undefined,
      attackBonus: sc.attackBonus,
      damageDice: sc.damageDice || '',
      acBonus: sc.acBonus,
      drBonus: sc.drBonus,
      notes: sc.notes,
    });
    return { treasures, newTreasures };
  }

  // Extract explicit item/equipment phrase after action/possession prepositions
  const itemClauseMatch = cleanPrompt.match(
    /\b(?:guarding|holding|carrying|dropping|protecting|bearing|with|contains?)\s+(?:a|an|the)\s+([a-z0-9' -]{3,42})/i,
  );
  if (itemClauseMatch) {
    const candidate = itemClauseMatch[1]
      .replace(/\b(?:on|in|at|near|by|for|to|from|that|which)\b[\s\S]*/i, '')
      .trim();
    if (candidate && ITEM_KEYWORD_REGEX.test(candidate) && !/\bchest\b/i.test(candidate)) {
      const synth = synthesizeTreasureEntry(candidate, floor);
      newTreasures.push(synth);
      const sc = scaleTreasureForFloor(synth, floor);
      treasures.push({
        id: `tr-${Date.now().toString(36)}`,
        name: sc.name,
        category: sc.category,
        qty: 1,
        gold: sc.scaledGold,
        manaStones: sc.scaledManaStones,
        slot: sc.slot || undefined,
        attackBonus: sc.attackBonus,
        damageDice: sc.damageDice || '',
        acBonus: sc.acBonus,
        drBonus: sc.drBonus,
        notes: sc.notes,
      });
      return { treasures, newTreasures };
    }
  }

  if (preset === 'treasure' && treasureCatalog.length > 0) {
    const sc = scaleTreasureForFloor(treasureCatalog[0], floor);
    treasures.push({
      id: `tr-${Date.now().toString(36)}`,
      name: sc.name,
      category: sc.category,
      qty: 1,
      gold: sc.scaledGold,
      manaStones: sc.scaledManaStones,
      slot: sc.slot || undefined,
      attackBonus: sc.attackBonus,
      damageDice: sc.damageDice || '',
      acBonus: sc.acBonus,
      drBonus: sc.drBonus,
      notes: sc.notes,
    });
  }

  return { treasures, newTreasures };
}

function inferChestTier(prompt: string, preset: BeatPresetId): ChestTier {
  const p = prompt.toLowerCase();
  if (/mythic/.test(p)) return 'Mythic';
  if (/legendary/.test(p)) return 'Legendary';
  if (/epic/.test(p)) return 'Epic';
  if (/rare/.test(p)) return 'Rare';
  if (/uncommon/.test(p)) return 'Uncommon';
  return preset === 'treasure' || preset === 'boss' ? 'Rare' : 'Uncommon';
}

function buildTitleFromPrompt(
  prompt: string,
  floor: number,
  preset: BeatPresetId,
  fallbackTitle: string,
  groups: ParsedMonsterGroup[] = [],
  namedBoss?: { name: string } | null,
  regionRulerHint?: { region?: string | null; ruler?: string | null },
): string {
  if (namedBoss?.name) {
    return `${floor}F • ${namedBoss.name}`.slice(0, 68);
  }
  if (regionRulerHint?.region || regionRulerHint?.ruler) {
    const parts = [regionRulerHint.region, regionRulerHint.ruler].filter(Boolean) as string[];
    return `${floor}F • ${parts.join(' — ')}`.slice(0, 68);
  }
  if (groups.length >= 2) {
    const groupTitle = groups
      .map((g) => (g.qty > 1 ? `${g.qty} ${pluralizeLabel(g.label)}` : g.label))
      .join(' & ');
    return `${floor}F • ${groupTitle}`.slice(0, 68);
  }
  const clean = prompt
    .trim()
    .replace(/^(?:[-*•]\s*)?(?:\d+(?:st|nd|rd|th)\s+)?sub\s*chapter\b\s*[-:—–]?/i, '')
    .replace(/^(?:[-*•]\s*)?chapter\s+\d+\b\s*[-:—–]?/i, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!clean) return sanitizeAdventurersText(fallbackTitle);
  const words = clean
    .replace(/[^a-zA-Z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(a|an|the|with|and|at|in|on|by|near|to|of|for)$/i.test(w))
    .slice(0, 4)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  if (words.length >= 2) {
    return `${floor}F • ${words.join(' ')}`;
  }
  const presetTag: Record<BeatPresetId, string> = {
    ambush: 'Ambush',
    boss: 'Boss Encounter',
    camp_npc: 'Camp Encounter',
    choice: 'Crossroads',
    treasure: 'Treasure Vault',
    exploration: 'Exploration Trail',
    settlement_build: 'Settlement Build',
    exploration_hub: 'Exploration Hub',
  };
  return `${floor}F • ${presetTag[preset]}`;
}

async function tryGeminiBeatPolish(opts: {
  prompt: string;
  preset: BeatPresetId;
  beatType: 'combat' | 'narration' | 'exploration';
  floor: number;
  themeLabel: string;
  monstersSummary: string;
  hasChest: boolean;
  npcSummary: string;
}): Promise<{
  title?: string;
  narration?: string;
  dmSecret?: string;
  promptQuestion?: string;
  promptOptions?: string[];
} | null> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = (process.env.GEMINI_CHRONICLE_MODEL || 'gemini-4-hydrogen').trim();
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500));
    const call = ai.interactions.create({
      model,
      system_instruction:
        'You design tabletop RPG story/combat beats for "The Tower". Return strictly valid JSON: {"title":"<floor>F • Short Title","narration":"1-2 vivid sentences shown to Adventurers.","dmSecret":"1 concise DM secret/tactical note.","promptQuestion":"Optional 1-line question for Adventurers or empty string","promptOptions":["Option 1","Option 2","Option 3"]}. Always call players "Adventurers" (never "Climbers").',
      input: `Floor: ${opts.floor}F (${opts.themeLabel})\nPreset: ${opts.preset} (${opts.beatType})\nDM Prompt: "${opts.prompt || 'Generate a fitting scene for this floor'}"\nStaged Monsters: ${opts.monstersSummary || 'None'}\nStaged NPC: ${opts.npcSummary || 'None'}\nChest Present: ${opts.hasChest ? 'Yes' : 'No'}`,
      store: false,
    });

    const interaction = await Promise.race([call, timeout]);
    if (!interaction || !('output_text' in interaction)) return null;
    const raw = (interaction.output_text || '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as {
      title?: string;
      narration?: string;
      dmSecret?: string;
      promptQuestion?: string;
      promptOptions?: string[];
    };
    return {
      title: parsed.title ? sanitizeAdventurersText(String(parsed.title).trim().slice(0, 80)) : undefined,
      narration: parsed.narration ? sanitizeAdventurersText(String(parsed.narration).trim().slice(0, 420)) : undefined,
      dmSecret: parsed.dmSecret ? sanitizeAdventurersText(String(parsed.dmSecret).trim().slice(0, 260)) : undefined,
      promptQuestion: parsed.promptQuestion ? sanitizeAdventurersText(String(parsed.promptQuestion).trim().slice(0, 240)) : undefined,
      promptOptions: Array.isArray(parsed.promptOptions)
        ? parsed.promptOptions.map((o) => sanitizeAdventurersText(String(o || '').trim().slice(0, 90))).filter(Boolean).slice(0, 4)
        : undefined,
    };
  } catch {
    return null;
  }
}

function extractNamedBossFromPrompt(prompt: string): { name: string; iconId: MonsterIconId } | null {
  const lines = String(prompt || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /\bunlocked\b/i.test(line) || /^\[allied reward context/i.test(line)) continue;
    // Pattern 1: "HELP DEFEAT THE PIG KING - BOARDARIUS" or "DEFEAT THE PIG KING BOARDARIUS"
    const defeatMatch = line.match(
      /(?:help\s+)?(?:defeat|slay|vanquish|confront|fight)\s+(?:the\s+)?([A-Za-z][A-Za-z\s'-]{1,36}?)(?:\s*[-—–:]\s*([A-Za-z][A-Za-z\s'-]{1,28}))?$/i,
    );
    if (defeatMatch) {
      const rawA = defeatMatch[1].trim();
      const firstWordA = rawA.split(/\s+/)[0]?.toLowerCase() || '';
      if (/^\d/.test(rawA) || WORD_COUNT_MAP[firstWordA] !== undefined) continue;
      const partA = toTitleCase(rawA.replace(/\b(boss|enemy)\b/gi, '').trim());
      const partB = defeatMatch[2] ? toTitleCase(defeatMatch[2].trim()) : '';
      const combined = [partA, partB].filter(Boolean).join(' ').trim();
      if (combined && combined.length >= 3 && (partB || /\b(king|queen|lord|emperor|empress|overlord|chief|chieftain|warden|guardian|dragon|tyrant)\b/i.test(combined))) {
        const lower = combined.toLowerCase();
        const iconId: MonsterIconId = /pig|boar|orc|goblin|ogre|troll|brute/.test(lower)
          ? 'orc'
          : /dragon|wyrm|drake/.test(lower)
            ? 'dragon'
            : /skeleton|lich|undead|necro/.test(lower)
              ? 'undead'
              : 'boss';
        return { name: combined.slice(0, 56), iconId };
      }
    }
    // Pattern 2: "BOSS: <Name>"
    const bossTag = line.match(/^boss\s*[:\-—–]\s*([A-Za-z][A-Za-z0-9\s'-]{2,48})$/i);
    if (bossTag) {
      const combined = toTitleCase(bossTag[1].trim());
      const lower = combined.toLowerCase();
      const iconId: MonsterIconId = /pig|boar|orc|goblin|ogre|troll/.test(lower) ? 'orc' : 'boss';
      return { name: combined.slice(0, 56), iconId };
    }
  }
  return null;
}

export async function manifestBeatFromPrompt(opts: {
  prompt?: string;
  sessionNotes?: string;
  preset?: BeatPresetId;
  beatType?: 'combat' | 'narration' | 'exploration' | 'settlement_build' | 'exploration_hub';
  floor?: number;
  themeId?: string;
  gridSize?: number;
  originLabel?: string;
  destinationLabel?: string;
  nodeCount?: number;
  bestiary?: BestiaryEntry[];
  npcRoster?: NpcEntry[];
  treasureCatalog?: TreasureEntry[];
  chestCatalog?: Record<ChestTier, ChestTierConfig>;
  skipAi?: boolean;
}): Promise<ManifestedBeatDraft> {
  const floor = Math.max(1, Math.min(100, Math.trunc(Number(opts.floor) || 1)));
  const gridSize = Math.max(10, Math.min(50, Math.trunc(Number(opts.gridSize) || 20)));
  const cleanPrompt = String(opts.prompt || '').trim().slice(0, 4000);
  const shortPrompt = cleanPrompt
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' — ')
    .slice(0, 220);
  const p = cleanPrompt.toLowerCase();
  const themeId = String(opts.themeId || 'forest').trim() || 'forest';
  const themeLabel = getFloorThemeLabel(themeId);
  const bestiary = opts.bestiary || [];
  const npcRoster = opts.npcRoster || [];
  const treasureCatalog = opts.treasureCatalog || [];

  const { preset, beatType } = resolvePresetAndBeatType({
    prompt: cleanPrompt,
    preset: opts.preset,
    beatType: opts.beatType,
  });

  if (preset === 'settlement_build' || beatType === 'settlement_build') {
    const settlementBuild = craftSettlementBuildState({
      prompt: cleanPrompt,
      floor,
      mobPresetName: `Level ${floor} Tower Prowlers`,
    });
    const projectNames = settlementBuild.projects.map((proj) => proj.name).join(', ');
    return {
      beatType: 'settlement_build',
      preset: 'settlement_build',
      title: sanitizeAdventurersText(`${floor}F • ${settlementBuild.settlementName} Founding`),
      floor,
      xpReward: 60 + floor * 30,
      maxRounds: 20,
      gridSize,
      narration: sanitizeAdventurersText(
        `Welcome to Floor ${floor} of the Tower. Monsters prowl in the dark—vote on build priorities and split between gathering materials, constructing ${projectNames}, and defending the camp.`,
      ),
      dmSecret: sanitizeAdventurersText(
        `Settlement Build: ${settlementBuild.projects.length} Phase 1 projects (${projectNames}). Ambush risk ${settlementBuild.ambushChancePct}%, ${settlementBuild.xpPerAction} XP per round action.`,
      ),
      biome: themeId,
      terrainPrompt: '',
      terrain: [],
      encounters: [],
      npcs: [],
      chests: [],
      treasures: [],
      newRosterEntries: {
        monsters: [],
        npcs: [],
        treasures: [],
      },
      settlementBuild,
      usedAi: false,
    };
  }

  if (preset === 'exploration_hub' || beatType === 'exploration_hub') {
    const explorationHub = craftExplorationHubState({
      prompt: cleanPrompt,
      floor,
    });
    const zoneNames = explorationHub.zones.map((z) => z.title).join(', ');
    return {
      beatType: 'exploration_hub',
      preset: 'exploration_hub',
      title: sanitizeAdventurersText(`${floor}F • Explore the Surrounding Area`),
      floor,
      xpReward: 80 + floor * 40,
      maxRounds: 20,
      gridSize,
      narration: sanitizeAdventurersText(
        `The settlement perimeter is set. Adventurers may now explore the surrounding areas in any order (${zoneNames}). Complete every area to unlock the path to the next chapter.`,
      ),
      dmSecret: sanitizeAdventurersText(
        `Exploration Hub: ${explorationHub.zones.length} open-order zones. Clearing each zone grants its Job, NPC, or Settlement Station unlock.`,
      ),
      biome: themeId,
      terrainPrompt: '',
      terrain: [],
      encounters: [],
      npcs: [],
      chests: [],
      treasures: [],
      newRosterEntries: {
        monsters: [],
        npcs: [],
        treasures: [],
      },
      explorationHub,
      usedAi: false,
    };
  }

  if (preset === 'exploration' || beatType === 'exploration') {
    const expDraft = await manifestExplorationBeat({
      prompt: cleanPrompt,
      floor,
      biome: themeId,
      originLabel: opts.originLabel,
      destinationLabel: opts.destinationLabel,
      nodeCount: opts.nodeCount,
      bestiary,
      npcs: npcRoster,
      skipAi: opts.skipAi,
    });
    return {
      beatType: 'exploration',
      preset: 'exploration',
      title: expDraft.title,
      floor,
      xpReward: expDraft.xpReward,
      maxRounds: 20,
      gridSize,
      narration: expDraft.narration,
      dmSecret: sanitizeAdventurersText(
        `DM Trail Overview: ${expDraft.exploration.originLabel} -> ${expDraft.exploration.destinationLabel} (${expDraft.exploration.nodes.length} waypoints).`,
      ),
      biome: expDraft.exploration.biome,
      terrainPrompt: '',
      terrain: [],
      encounters: [],
      npcs: [],
      chests: [],
      treasures: [],
      newRosterEntries: {
        monsters: [],
        npcs: [],
        treasures: [],
      },
      exploration: expDraft.exploration,
      usedAi: expDraft.usedAi,
    };
  }

  const defaults = getPresetDefaults(preset, floor);
  const baseThemed = generateThemedStoryBeat(floor, themeId);

  // 1. Monsters (Combat beats — multi-group parsing + named boss detection + faithful matching + synthesis)
  const encounters: BeatEncounterSpec[] = [];
  const newMonsters: BestiaryEntry[] = [];
  const parsedGroups = beatType === 'combat' ? parseMonsterGroups(cleanPrompt, preset) : [];
  const namedBoss = beatType === 'combat' ? extractNamedBossFromPrompt(cleanPrompt) : null;

  if (beatType === 'combat') {
    if (namedBoss) {
      const bossBase = {
        name: namedBoss.name,
        maxHp: 52,
        ac: 14,
        dr: 2,
        attackFormula: '1d20+6',
        damageFormula: '2d6+3',
        rangeSpaces: 1,
        iconId: namedBoss.iconId,
        attackArea: 'single' as const,
        dropsChest: true,
      };
      const scaled = scaleMonsterForFloor(bossBase, floor);
      encounters.push({
        name: bossBase.name,
        floor,
        maxHp: scaled.maxHp,
        ac: scaled.ac,
        dr: scaled.dr,
        rangeSpaces: bossBase.rangeSpaces,
        iconId: bossBase.iconId,
        attackArea: bossBase.attackArea,
        attackFormula: scaled.attackFormula,
        damageFormula: scaled.damageFormula,
        dropsChest: true,
        startX: null,
        startY: null,
      });
      if (!bestiary.some((b) => b.name.toLowerCase() === bossBase.name.toLowerCase())) {
        newMonsters.push({
          id: `best-boss-${bossBase.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`,
          name: bossBase.name,
          category: 'Boss',
          maxHp: scaled.maxHp,
          ac: scaled.ac,
          dr: scaled.dr,
          attackFormula: scaled.attackFormula,
          damageFormula: scaled.damageFormula,
          rangeSpaces: 1,
          iconId: bossBase.iconId,
          attackArea: 'single',
          dropsChest: true,
          notes: `Named Boss encountered on ${floor}F.`,
        });
      }
    } else if (parsedGroups.length > 0) {
      const seenNewNames = new Set<string>();
      for (const grp of parsedGroups) {
        let matched = findFaithfulBestiaryMatch(grp.phrase, bestiary);
        if (!matched) {
          matched = synthesizeBestiaryEntry(grp.phrase, floor, preset);
          const key = matched.name.toLowerCase();
          if (!seenNewNames.has(key)) {
            seenNewNames.add(key);
            newMonsters.push(matched);
          }
        }
        const scaled = scaleMonsterForFloor(
          {
            name: matched.name,
            maxHp: matched.maxHp,
            ac: matched.ac,
            dr: matched.dr,
            attackFormula: matched.attackFormula,
            damageFormula: matched.damageFormula,
          },
          floor,
        );
        for (let i = 0; i < grp.qty; i++) {
          encounters.push({
            name: grp.qty > 1 ? `${matched.name} #${i + 1}` : matched.name,
            floor,
            maxHp: scaled.maxHp,
            ac: scaled.ac,
            dr: scaled.dr,
            rangeSpaces: matched.rangeSpaces ?? 1,
            iconId: matched.iconId || inferMonsterIconId(matched.name, matched.category === 'Boss'),
            attackArea: matched.attackArea || 'single',
            attackFormula: scaled.attackFormula,
            damageFormula: scaled.damageFormula,
            ...(matched.dropsChest !== undefined ? { dropsChest: matched.dropsChest } : {}),
            startX: null,
            startY: null,
          });
        }
      }
    } else {
      const qty = preset === 'boss' || preset === 'treasure' ? 1 : 2;
      const picked = pickFallbackBestiaryMonster(cleanPrompt, preset, bestiary);
      const baseSpec = picked
        ? {
            name: picked.name,
            maxHp: picked.maxHp,
            ac: picked.ac,
            dr: picked.dr,
            attackFormula: picked.attackFormula,
            damageFormula: picked.damageFormula,
            rangeSpaces: picked.rangeSpaces ?? 1,
            iconId: picked.iconId || inferMonsterIconId(picked.name, picked.category === 'Boss'),
            attackArea: picked.attackArea || 'single',
            dropsChest: picked.dropsChest,
          }
        : {
            name: preset === 'boss' ? `${floor}F Floor Guardian` : 'Tower Sentinel',
            maxHp: preset === 'boss' ? 48 : 24,
            ac: preset === 'boss' ? 15 : 13,
            dr: preset === 'boss' ? 2 : 1,
            attackFormula: '1d20+5',
            damageFormula: preset === 'boss' ? '2d6+3' : '1d8+2',
            rangeSpaces: 1,
            iconId: (preset === 'boss' ? 'boss' : 'knight') as MonsterIconId,
            attackArea: 'single' as const,
            dropsChest: preset === 'boss' ? true : undefined,
          };
      const scaled = scaleMonsterForFloor(baseSpec, floor);
      for (let i = 0; i < qty; i++) {
        encounters.push({
          name: qty > 1 ? `${baseSpec.name} #${i + 1}` : baseSpec.name,
          floor,
          maxHp: scaled.maxHp,
          ac: scaled.ac,
          dr: scaled.dr,
          rangeSpaces: baseSpec.rangeSpaces,
          iconId: baseSpec.iconId,
          attackArea: baseSpec.attackArea,
          attackFormula: scaled.attackFormula,
          damageFormula: scaled.damageFormula,
          ...(baseSpec.dropsChest !== undefined ? { dropsChest: baseSpec.dropsChest } : {}),
          startX: null,
          startY: null,
        });
      }
    }
  }

  // 2. Chests
  const chests: ManifestedBeatDraft['chests'] = [];
  const wantsChest = beatType === 'combat' && (preset === 'treasure' || /chest|locked|vault|treasure|loot|cache|coffer/.test(p));
  if (wantsChest) {
    const tier = inferChestTier(cleanPrompt, preset);
    const chestDef = getChestDefaultsForFloor(tier, floor, opts.chestCatalog);
    chests.push({
      name: chestDef.name,
      tier,
      gold: chestDef.gold,
      manaStones: chestDef.manaStones,
      itemName: '',
      x: Math.floor(gridSize / 2),
      y: Math.max(2, Math.floor(gridSize / 3)),
    });
  }

  // 3. NPCs
  const hasAlliedRuler = beatType !== 'combat' && Boolean(extractAllyRulerName(cleanPrompt));
  const wantsNpc =
    preset === 'camp_npc' ||
    hasAlliedRuler ||
    /\b(npc|merchant|scout|blacksmith|sage|healer|guard|innkeeper|smuggler|guide|traveler|wanderer|alchemist|villager|elder|survivor|campfire|camp)\b/.test(p);
  const { npcs, newNpcs } = extractAndResolveNpcs(cleanPrompt, floor, wantsNpc, npcRoster);

  // 4. Treasures & Equipment
  const { treasures, newTreasures } = extractAndResolveTreasures(cleanPrompt, floor, preset, treasureCatalog);

  // 5. Terrain (Combat beats)
  const terrainPrompt = cleanPrompt ? `${cleanPrompt} ${baseThemed.terrainPrompt}` : baseThemed.terrainPrompt;
  let biome = baseThemed.biome;
  let terrain: ArenaTerrainTile[] = [];
  if (beatType === 'combat') {
    const gen = generateArenaTerrainFromPrompt(terrainPrompt, gridSize, gridSize, themeId);
    biome = gen.biome;
    terrain = gen.terrain;
  }

  // 6. Narration & Q&A
  const wantsPrompt = beatType === 'narration' || /\?|riddle|choice|decide|bargain|altar|shrine/.test(p);
  let promptQuestion: string | undefined;
  let promptOptions: string[] | undefined;
  let promptBranches: StoryPromptBranch[] | undefined;

  if (wantsPrompt) {
    const dc = 11 + Math.floor(floor * 1.2);
    const isDiplomaticScene = preset === 'camp_npc' || npcs.length > 0;
    const optA = isDiplomaticScene ? 'Seek an alliance and offer aid' : 'Investigate the area carefully';
    const optB = isDiplomaticScene ? 'Ask about the region’s threats' : 'Push forward boldly';
    const optC = isDiplomaticScene ? 'Offer supplies to help construction' : 'Scout the perimeter for hidden threats';
    const explicitTreasure = treasures[0];
    const firstMon = bestiary[0];
    const primaryNpcName = String((npcs[0] as { name?: string } | undefined)?.name || 'the local leader');
    promptQuestion = isDiplomaticScene
      ? `How do the Adventurers approach ${primaryNpcName}?`
      : 'How do the Adventurers respond to the scene ahead?';
    promptOptions = [optA, optB, optC];
    promptBranches = [
      {
        option: optA,
        scenario: isDiplomaticScene
          ? `${primaryNpcName} welcomes the Adventurers' goodwill and pledges support for the settlement once the local threat is dealt with.`
          : 'Careful observation reveals a hidden clue and a small supply cache left behind for prepared Adventurers.',
        dmNote: explicitTreasure
          ? `INT DC ${dc} grants ${explicitTreasure.name}.`
          : `INT DC ${dc} grants +${30 * floor}G & +${Math.max(1, Math.floor(floor / 2))} Mana Stones.`,
        statCheckStat: 'INT',
        statCheckDc: dc,
        rewardType: explicitTreasure ? 'treasure' : 'none',
        ...(explicitTreasure
          ? {
              rewardItemName: explicitTreasure.name,
              rewardItemCategory: explicitTreasure.category,
            }
          : {}),
        rewardGold: 30 * floor,
        rewardManaStones: Math.max(1, Math.floor(floor / 2)),
      },
      {
        option: optB,
        scenario: isDiplomaticScene
          ? `${primaryNpcName} shares vital intelligence about the enemies terrorizing the region.`
          : 'Sudden movement stirs nearby hostiles into an ambush!',
        dmNote: isDiplomaticScene ? 'Roleplay & intel scene.' : 'Escalates into a Combat Beat.',
        ...(!isDiplomaticScene
          ? {
              endsInCombat: true,
              combatMonsterPresetId: firstMon?.id,
              combatMonsterQty: 2,
            }
          : {}),
      },
      {
        option: optC,
        scenario: isDiplomaticScene
          ? 'The Adventurers share provisions and inspect nearby caches for useful materials.'
          : 'Sharp eyes uncover a concealed chest tucked nearby.',
        dmNote: `PER DC ${dc} + Uncommon Chest.`,
        statCheckStat: 'PER',
        statCheckDc: dc,
        rewardType: 'chest',
        rewardChestTier: 'Uncommon',
        rewardGold: getChestDefaultsForFloor('Uncommon', floor, opts.chestCatalog).gold,
        rewardManaStones: getChestDefaultsForFloor('Uncommon', floor, opts.chestCatalog).manaStones,
      },
    ];
  }

  const regionHint = beatType !== 'combat' ? extractRegionName(cleanPrompt) : null;
  const rulerHint = beatType !== 'combat' ? extractAllyRulerName(cleanPrompt) : null;
  let title = buildTitleFromPrompt(
    shortPrompt,
    floor,
    preset,
    baseThemed.title,
    parsedGroups,
    namedBoss,
    regionHint || rulerHint ? { region: regionHint, ruler: rulerHint } : undefined,
  );
  let narration = shortPrompt
    ? sanitizeAdventurersText(
        beatType === 'combat'
          ? `Adventurers enter ${themeLabel}: ${shortPrompt}. Weapons drawn, the chamber shifts into an active encounter.`
          : `Adventurers arrive in ${regionHint || themeLabel}: ${shortPrompt}.`,
      ).slice(0, 420)
    : sanitizeAdventurersText(baseThemed.narration);
  let dmSecret = namedBoss
    ? sanitizeAdventurersText(
        `Boss Encounter: ${namedBoss.name} (${encounters[0]?.maxHp || 52} HP, AC ${encounters[0]?.ac || 14}). Defeating this boss resolves the threat and triggers completion unlocks.`,
      )
    : beatType === 'narration' && npcs.length > 0
      ? sanitizeAdventurersText(
          `Scene NPC: ${(npcs as Array<{ name?: string; npcRole?: string }>).map((n) => `${n.name} (${n.npcRole || 'NPC'})`).join(', ')}.`,
        )
      : sanitizeAdventurersText(baseThemed.dmSecret);
  let usedAi = false;

  if (!opts.skipAi) {
    const aiPolish = await tryGeminiBeatPolish({
      prompt: cleanPrompt,
      preset,
      beatType,
      floor,
      themeLabel,
      monstersSummary: encounters.map((e) => e.name).join(', '),
      hasChest: chests.length > 0,
      npcSummary: npcs.map((n) => `${n.name} (${n.npcRole})`).join(', '),
    });
    if (aiPolish) {
      usedAi = true;
      if (aiPolish.title) title = aiPolish.title;
      if (aiPolish.narration) narration = aiPolish.narration;
      if (aiPolish.dmSecret) dmSecret = aiPolish.dmSecret;
      if (wantsPrompt && aiPolish.promptQuestion) promptQuestion = aiPolish.promptQuestion;
      if (wantsPrompt && aiPolish.promptOptions && aiPolish.promptOptions.length >= 2) {
        promptOptions = aiPolish.promptOptions;
      }
    }
  }

  const completionUnlocks = parseBeatUnlocksFromNotes(cleanPrompt, opts.sessionNotes, { beatType });

  return {
    beatType,
    preset,
    title,
    floor,
    xpReward: defaults.xpReward,
    maxRounds: defaults.maxRounds,
    gridSize,
    narration,
    dmSecret,
    biome,
    terrainPrompt,
    terrain,
    encounters,
    npcs,
    chests,
    treasures,
    newRosterEntries: {
      monsters: newMonsters,
      npcs: newNpcs,
      treasures: newTreasures,
    },
    ...(completionUnlocks.length > 0 ? { completionUnlocks } : {}),
    ...(promptQuestion ? { promptQuestion, promptOptions, promptBranches } : {}),
    usedAi,
  };
}
