import crypto from 'node:crypto';
import type { ChestTier, EquipmentSlot } from '../../../shared';

export type TreasureArchetypeId =
  | 'melee_weapon'
  | 'ranged_weapon'
  | 'armor'
  | 'relic'
  | 'skill_book'
  | 'consumable';

export interface ManifestedTreasureDraft {
  name: string;
  category: 'weapon' | 'armor' | 'relic' | 'skill_book' | 'consumable';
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

const ELEMENT_PREFIXES = [
  'Volcanic', 'Frostfang', 'Shinsu', 'Shadowveil', 'Sunspire', 'Ironbark', 'Starlight', 'Crimson',
];
const NOUNS_BY_CATEGORY: Record<ManifestedTreasureDraft['category'], string[]> = {
  weapon: ['Greatsword', 'Longbow', 'Needle', 'Cleaver', 'Warhammer', 'Katana'],
  armor: ['Plate Mail', 'Aegis Shield', 'Mantle', 'Helm', 'Greaves'],
  relic: ['Signet Ring', 'Heart Amulet', 'Orb', 'Talisman', 'Compass'],
  skill_book: ['Shadow Step Grimoire', 'Shinsu Compression Tome', 'Iron Guard Manual', 'Gale Dash Scroll'],
  consumable: ['Canopy Elixir', 'Cinderblood Tonic', 'Starlight Phial', 'Phoenix Draught'],
};

const TIER_MULT: Record<ChestTier, { atk: number; ac: number; dr: number; gold: number; stones: number; dice: string }> = {
  Common: { atk: 1, ac: 1, dr: 0, gold: 45, stones: 1, dice: '1d6+1' },
  Uncommon: { atk: 1, ac: 1, dr: 1, gold: 80, stones: 2, dice: '1d8+2' },
  Rare: { atk: 2, ac: 2, dr: 1, gold: 150, stones: 3, dice: '1d10+3' },
  Epic: { atk: 3, ac: 3, dr: 2, gold: 280, stones: 5, dice: '2d6+4' },
  Legendary: { atk: 4, ac: 4, dr: 3, gold: 520, stones: 8, dice: '2d8+5' },
  Mythic: { atk: 5, ac: 5, dr: 4, gold: 900, stones: 12, dice: '3d8+6' },
};

function toTitleCase(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

export function manifestTreasureFromPrompt({
  prompt = '',
  floor = 1,
  archetype,
  tier: explicitTier,
  origin: explicitOrigin,
}: {
  prompt?: string;
  floor?: number;
  archetype?: TreasureArchetypeId;
  tier?: ChestTier;
  origin?: 'Manhwa' | 'D&D' | 'Custom';
}): ManifestedTreasureDraft {
  const cleanFloor = Math.max(1, Math.min(100, Math.trunc(Number(floor) || 1)));
  const raw = String(prompt || '').trim();
  const lower = raw.toLowerCase();

  // Detect category & equip slot
  let category: ManifestedTreasureDraft['category'] = 'weapon';
  let slot: EquipmentSlot | '' = 'mainHand';

  if (archetype) {
    if (archetype === 'melee_weapon' || archetype === 'ranged_weapon') {
      category = 'weapon';
      slot = 'mainHand';
    } else if (archetype === 'armor') {
      category = 'armor';
      slot = 'body';
    } else if (archetype === 'relic') {
      category = 'relic';
      slot = 'relic';
    } else if (archetype === 'skill_book') {
      category = 'skill_book';
      slot = '';
    } else if (archetype === 'consumable') {
      category = 'consumable';
      slot = '';
    }
  } else if (/\b(skill book|grimoire|tome|scroll|manual|technique|skill)\b/.test(lower)) {
    category = 'skill_book';
    slot = '';
  } else if (/\b(potion|elixir|tonic|flask|vial|draught|brew|ration)\b/.test(lower)) {
    category = 'consumable';
    slot = '';
  } else if (/\b(armor|plate|mail|robe|cloak|helm|helmet|crown|hood|boots|greaves|shield|buckler|aegis)\b/.test(lower)) {
    category = 'armor';
    if (/\b(helm|helmet|crown|hood)\b/.test(lower)) slot = 'head';
    else if (/\b(boots|greaves|shoes)\b/.test(lower)) slot = 'boots';
    else if (/\b(shield|buckler|aegis)\b/.test(lower)) slot = 'offHand';
    else slot = 'body';
  } else if (/\b(ring|amulet|pendant|charm|talisman|orb|crystal|relic|totem)\b/.test(lower)) {
    category = 'relic';
    slot = 'relic';
  }

  // Detect Tier
  let tier: ChestTier = explicitTier || (cleanFloor >= 8 ? 'Legendary' : cleanFloor >= 5 ? 'Epic' : cleanFloor >= 3 ? 'Rare' : 'Uncommon');
  if (!explicitTier && raw) {
    if (/\b(mythic|god|sovereign|divine|irregular)\b/.test(lower)) tier = 'Mythic';
    else if (/\b(legendary|ancient|royal|king|monarch)\b/.test(lower)) tier = 'Legendary';
    else if (/\b(epic|cursed|warlord|dragon|blood)\b/.test(lower)) tier = 'Epic';
    else if (/\b(rare|runic|arcane|frost|volcanic|obsidian)\b/.test(lower)) tier = 'Rare';
    else if (/\b(common|rusty|basic|simple)\b/.test(lower)) tier = 'Common';
  }

  // Detect Origin
  const origin: 'Manhwa' | 'D&D' | 'Custom' =
    explicitOrigin ||
    (/\b(shinsu|ranker|needle|tower|hunter|monarch|shadow|manhwa)\b/.test(lower)
      ? 'Manhwa'
      : /\b(paladin|vorpal|mithril|dragon|d&d|cleric|goblin)\b/.test(lower)
        ? 'D&D'
        : 'Custom');

  // Name resolution
  let name = '';
  const namedMatch = raw.match(/\b(?:named|called)\s+([A-Z][a-zA-Z0-9'’\-\s]{2,44})/i);
  if (namedMatch) {
    name = namedMatch[1].trim().slice(0, 58);
  } else if (raw && raw.length <= 48 && !/^(a|an|create|make|forge)\s+/i.test(raw)) {
    name = toTitleCase(raw).slice(0, 58);
  } else {
    const prefix = ELEMENT_PREFIXES[crypto.randomInt(0, ELEMENT_PREFIXES.length)];
    const nouns = NOUNS_BY_CATEGORY[category];
    const noun =
      archetype === 'ranged_weapon'
        ? 'Longbow'
        : nouns[crypto.randomInt(0, nouns.length)];
    name = `${prefix} ${noun}`;
  }

  const mult = TIER_MULT[tier];
  const floorScale = Math.floor((cleanFloor - 1) / 3);

  const attackBonus = category === 'weapon' || category === 'relic' ? mult.atk + floorScale : 0;
  const damageDice = category === 'weapon' ? mult.dice : '';
  const acBonus = category === 'armor' ? mult.ac + Math.floor(floorScale / 2) : 0;
  const drBonus = category === 'armor' || category === 'relic' ? mult.dr : 0;
  const baseGold = Math.round(mult.gold + (cleanFloor - 1) * 35);
  const baseManaStones = mult.stones + Math.floor((cleanFloor - 1) / 2);

  const notes =
    category === 'skill_book'
      ? `Teaches a ${tier} combat technique prized by ${cleanFloor}F Adventurers.${raw ? ` (${raw.slice(0, 100)})` : ''}`
      : category === 'consumable'
        ? `Restores ${15 + cleanFloor * 10} HP when consumed by Adventurers.${raw ? ` (${raw.slice(0, 100)})` : ''}`
        : `${tier} ${category} forged for ${cleanFloor}F Adventurers.${raw ? ` ${raw.slice(0, 110)}` : ''}`.slice(0, 195);

  return {
    name,
    category,
    tier,
    origin,
    floorLevel: cleanFloor,
    slot,
    attackBonus,
    damageDice,
    acBonus,
    drBonus,
    baseGold,
    baseManaStones,
    notes,
  };
}

export function generateRandomFloorTreasure(floor = 1): ManifestedTreasureDraft {
  const archetypes: TreasureArchetypeId[] = [
    'melee_weapon',
    'ranged_weapon',
    'armor',
    'relic',
    'skill_book',
    'consumable',
  ];
  const pick = archetypes[crypto.randomInt(0, archetypes.length)];
  const flavors = [
    'Runic blade tempered in Tower fire',
    'Ancient relic humming with shinsu',
    'Sturdy vanguard armor etched with wards',
    'Forgotten combat grimoire of the upper floors',
    'Concentrated alchemical restorative draft',
  ];
  return manifestTreasureFromPrompt({
    prompt: flavors[crypto.randomInt(0, flavors.length)],
    floor,
    archetype: pick,
  });
}
