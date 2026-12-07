import type {
  CityDistrictKind,
  CityEconomy,
  CityRoyalty,
  CityStandingTier,
  EquipmentSlot,
  Settlement,
  SettlementBuildingType,
  SettlementNpcRole,
  SettlementResident,
  SettlementTier,
} from './types';

export interface BuildingLevelSpec {
  level: number;
  requiredGold: number;
  requiredManaStones: number;
  beatsRequired: number;
  unlockNote: string;
}

export interface BuildingBlueprint {
  type: SettlementBuildingType;
  name: string;
  roleRequired: SettlementNpcRole;
  roleLabel: string;
  summary: string;
  lockedByDefault?: boolean;
  levels: BuildingLevelSpec[];
}

export const BUILDING_BLUEPRINTS: Record<SettlementBuildingType, BuildingBlueprint> = {
  wall: {
    type: 'wall',
    name: 'Circular Wall',
    roleRequired: 'villager',
    roleLabel: 'Builders',
    summary: 'Fortified perimeter wall protecting the settlement from night raids and Tower prowlers.',
    levels: [
      { level: 1, requiredGold: 35, requiredManaStones: 0, beatsRequired: 1, unlockNote: 'Timber Palisade Perimeter (-15% Ambush Risk)' },
      { level: 2, requiredGold: 110, requiredManaStones: 2, beatsRequired: 2, unlockNote: 'Reinforced Stone Rampart' },
      { level: 3, requiredGold: 240, requiredManaStones: 4, beatsRequired: 3, unlockNote: 'Runic Tower Bastion' },
    ],
  },
  forge: {
    type: 'forge',
    name: 'Blacksmith Forge',
    roleRequired: 'blacksmith',
    roleLabel: 'Blacksmith',
    summary: 'Forge melee & ranged weapons, shields, and armor from Tower monster materials.',
    levels: [
      { level: 1, requiredGold: 60, requiredManaStones: 1, beatsRequired: 1, unlockNote: 'Tier 1 Iron & Bone Gear' },
      { level: 2, requiredGold: 160, requiredManaStones: 3, beatsRequired: 2, unlockNote: 'Tier 2 Runic Mithril & Chitin Gear' },
      { level: 3, requiredGold: 340, requiredManaStones: 6, beatsRequired: 3, unlockNote: 'Tier 3 Dragonbone & Abyssal Masterworks' },
    ],
  },
  alchemy_lab: {
    type: 'alchemy_lab',
    name: 'Alchemist Lab',
    roleRequired: 'alchemist',
    roleLabel: 'Alchemist',
    summary: 'Brew restorative HP potions, MP elixirs, and combat tonics.',
    levels: [
      { level: 1, requiredGold: 50, requiredManaStones: 1, beatsRequired: 1, unlockNote: 'Basic Healing & Mana Vials' },
      { level: 2, requiredGold: 140, requiredManaStones: 3, beatsRequired: 2, unlockNote: 'Greater Elixirs & Battle Tonics' },
      { level: 3, requiredGold: 300, requiredManaStones: 5, beatsRequired: 3, unlockNote: 'Sovereign Restoration Flasks' },
    ],
  },
  arcane_study: {
    type: 'arcane_study',
    name: 'Arcane Study',
    roleRequired: 'enchanter',
    roleLabel: 'Enchanter',
    summary: 'Enchant equipped weapons & armor (+1 to +3) with Mana Stones & Crystals.',
    levels: [
      { level: 1, requiredGold: 70, requiredManaStones: 2, beatsRequired: 1, unlockNote: '+1 Equipment Enchanting' },
      { level: 2, requiredGold: 180, requiredManaStones: 4, beatsRequired: 2, unlockNote: '+2 Equipment Enchanting' },
      { level: 3, requiredGold: 360, requiredManaStones: 7, beatsRequired: 3, unlockNote: '+3 Sovereign Enchanting' },
    ],
  },
  inn: {
    type: 'inn',
    name: 'Sanctuary Inn',
    roleRequired: 'innkeeper',
    roleLabel: 'Innkeeper',
    summary: 'Rest between beats for full HP/MP recovery and Well-Rested Temp HP.',
    levels: [
      { level: 1, requiredGold: 45, requiredManaStones: 0, beatsRequired: 1, unlockNote: 'Full Rest + 5 Temp HP' },
      { level: 2, requiredGold: 120, requiredManaStones: 2, beatsRequired: 2, unlockNote: 'Full Rest + 10 Temp HP' },
      { level: 3, requiredGold: 250, requiredManaStones: 4, beatsRequired: 3, unlockNote: 'Full Rest + 15 Temp HP' },
    ],
  },
  shrine: {
    type: 'shrine',
    name: 'Shrine of the Spire',
    roleRequired: 'oracle',
    roleLabel: 'Oracle',
    summary: 'Offer Mana Stones & Gold to deepen Patron Deity Favor.',
    lockedByDefault: true,
    levels: [
      { level: 1, requiredGold: 100, requiredManaStones: 3, beatsRequired: 1, unlockNote: 'Deity Prayer & +1 Favor Offerings' },
      { level: 2, requiredGold: 240, requiredManaStones: 6, beatsRequired: 2, unlockNote: 'Greater +2 Favor Offerings' },
      { level: 3, requiredGold: 450, requiredManaStones: 10, beatsRequired: 3, unlockNote: 'Ascendant Spire Altar' },
    ],
  },
};

export interface CraftingRecipe {
  id: string;
  buildingType: 'forge' | 'alchemy_lab';
  minBuildingLevel: number;
  name: string;
  category: 'weapon' | 'armor' | 'consumable';
  slot?: EquipmentSlot;
  goldCost: number;
  manaStoneCost: number;
  materials: Array<{ name: string; qty: number }>;
  attackBonus?: number;
  damageDice?: string;
  damageType?: string;
  rangeSpaces?: number;
  acBonus?: number;
  drBonus?: number;
  healHp?: number;
  healMp?: number;
  notes: string;
  biomeRequirement?: 'forest' | 'desert' | 'frost' | 'volcanic' | 'underworld' | 'shinsu';
  minStandingTier?: CityStandingTier;
}

export const CRAFTING_RECIPES: CraftingRecipe[] = [
  // Forge Lv 1
  {
    id: 'craft-iron-longsword',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Tower-Forged Longsword',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 25,
    manaStoneCost: 0,
    materials: [{ name: 'Tower Iron Ore', qty: 1 }],
    attackBonus: 4,
    damageDice: '1d8+3',
    damageType: 'Slashing',
    rangeSpaces: 1,
    notes: 'Crafted Melee Blade (+4 Hit, 1d8+3 Slashing)',
  },
  {
    id: 'craft-bone-shortbow',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Reinforced Bone Shortbow',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 25,
    manaStoneCost: 0,
    materials: [
      { name: 'Monster Bone', qty: 1 },
      { name: 'Beast Sinew', qty: 1 },
    ],
    attackBonus: 4,
    damageDice: '1d6+3',
    damageType: 'Piercing (Ranged)',
    rangeSpaces: 4,
    notes: 'Crafted Ranged Bow (+4 Hit, 1d6+3 Piercing, 4 Sp)',
  },
  {
    id: 'craft-iron-shield',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Tower Iron Buckler',
    category: 'armor',
    slot: 'offHand',
    goldCost: 20,
    manaStoneCost: 0,
    materials: [{ name: 'Tower Iron Ore', qty: 1 }],
    acBonus: 2,
    drBonus: 1,
    notes: 'Crafted Off-Hand Shield (+2 AC, +1 DR)',
  },
  {
    id: 'craft-leather-brigandine',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Hardened Hunter Brigandine',
    category: 'armor',
    slot: 'body',
    goldCost: 25,
    manaStoneCost: 0,
    materials: [{ name: 'Tough Monster Leather', qty: 2 }],
    acBonus: 3,
    drBonus: 2,
    notes: 'Crafted Body Armor (+3 AC, +2 DR)',
  },
  // Forge Lv 2
  {
    id: 'craft-mithril-halberd',
    buildingType: 'forge',
    minBuildingLevel: 2,
    name: 'Runic Mithril Greatsword',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 75,
    manaStoneCost: 1,
    materials: [
      { name: 'Runic Mithril Scrap', qty: 1 },
      { name: 'Tower Iron Ore', qty: 1 },
    ],
    attackBonus: 6,
    damageDice: '2d6+4',
    damageType: 'Slashing',
    rangeSpaces: 1,
    notes: 'Masterwork Melee Blade (+6 Hit, 2d6+4 Slashing)',
  },
  {
    id: 'craft-mithril-longbow',
    buildingType: 'forge',
    minBuildingLevel: 2,
    name: 'Runic Sniper Longbow',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 75,
    manaStoneCost: 1,
    materials: [
      { name: 'Runic Mithril Scrap', qty: 1 },
      { name: 'Beast Sinew', qty: 1 },
    ],
    attackBonus: 6,
    damageDice: '1d10+4',
    damageType: 'Piercing (Ranged)',
    rangeSpaces: 5,
    notes: 'Masterwork Ranged Bow (+6 Hit, 1d10+4 Piercing, 5 Sp)',
  },
  {
    id: 'craft-chitin-plate',
    buildingType: 'forge',
    minBuildingLevel: 2,
    name: 'Chitin Carapace Plate',
    category: 'armor',
    slot: 'body',
    goldCost: 70,
    manaStoneCost: 1,
    materials: [
      { name: 'Chitin Carapace', qty: 2 },
      { name: 'Tough Monster Leather', qty: 1 },
    ],
    acBonus: 4,
    drBonus: 3,
    notes: 'Reinforced Armor (+4 AC, +3 DR)',
  },
  // Forge Lv 3
  {
    id: 'craft-dragonbone-blade',
    buildingType: 'forge',
    minBuildingLevel: 3,
    name: 'Abyssal Dragonbone Edge',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 160,
    manaStoneCost: 2,
    materials: [
      { name: 'Dragonbone Shard', qty: 1 },
      { name: 'Abyssal Shadow Ash', qty: 1 },
    ],
    attackBonus: 8,
    damageDice: '2d8+6',
    damageType: 'Slashing',
    rangeSpaces: 1,
    notes: 'Legendary Melee Weapon (+8 Hit, 2d8+6 Slashing)',
  },
  {
    id: 'craft-dragonbone-crossbow',
    buildingType: 'forge',
    minBuildingLevel: 3,
    name: 'Dragonbone Repeating Crossbow',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 160,
    manaStoneCost: 2,
    materials: [
      { name: 'Dragonbone Shard', qty: 1 },
      { name: 'Beast Sinew', qty: 1 },
    ],
    attackBonus: 8,
    damageDice: '2d6+6',
    damageType: 'Piercing (Ranged)',
    rangeSpaces: 5,
    notes: 'Legendary Ranged Crossbow (+8 Hit, 2d6+6 Piercing, 5 Sp)',
  },
  // Alchemist Lab Lv 1–3
  {
    id: 'brew-hp-potion',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Crimson Healing Potion',
    category: 'consumable',
    goldCost: 18,
    manaStoneCost: 0,
    materials: [],
    healHp: 18,
    notes: 'Restores +18 HP when consumed.',
  },
  {
    id: 'brew-mp-elixir',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Shinsu Mana Elixir',
    category: 'consumable',
    goldCost: 18,
    manaStoneCost: 1,
    materials: [],
    healMp: 14,
    notes: 'Restores +14 MP when consumed.',
  },
  {
    id: 'brew-greater-tonic',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 2,
    name: 'Greater Spire Tonic',
    category: 'consumable',
    goldCost: 45,
    manaStoneCost: 1,
    materials: [{ name: 'Cracked Mana Crystal', qty: 1 }],
    healHp: 35,
    healMp: 20,
    notes: 'Restores +35 HP & +20 MP when consumed.',
  },
  {
    id: 'brew-sovereign-flask',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 3,
    name: 'Sovereign Revival Flask',
    category: 'consumable',
    goldCost: 90,
    manaStoneCost: 2,
    materials: [{ name: 'Abyssal Shadow Ash', qty: 1 }],
    healHp: 75,
    healMp: 40,
    notes: 'Restores +75 HP & +40 MP when consumed.',
  },

  // --- BIOME-EXCLUSIVE CITY SPECIALTY RECIPES (PHASE 4) ---
  // Forest Biome
  {
    id: 'biome-forest-heartwood-bow',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Heartwood Longbow',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 35,
    manaStoneCost: 1,
    materials: [],
    attackBonus: 2,
    damageDice: '1d8+2',
    damageType: 'Piercing',
    rangeSpaces: 6,
    notes: 'Forest City Specialty — Flexible living-wood bow with superior range.',
    biomeRequirement: 'forest',
  },
  {
    id: 'biome-forest-canopy-elixir',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Canopy Heart-Sap Elixir',
    category: 'consumable',
    goldCost: 28,
    manaStoneCost: 1,
    materials: [],
    healHp: 32,
    healMp: 16,
    notes: 'Forest Exalted Specialty — Pure woodland nectar restoring +32 HP & +16 MP.',
    biomeRequirement: 'forest',
    minStandingTier: 'Exalted',
  },
  // Volcanic Biome
  {
    id: 'biome-volcanic-obsidian-cleaver',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Obsidian Magma Cleaver',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 42,
    manaStoneCost: 1,
    materials: [],
    attackBonus: 2,
    damageDice: '1d10+3',
    damageType: 'Fire',
    rangeSpaces: 1,
    notes: 'Volcanic City Specialty — Razor-edged volcanic glass superheated in magma forges.',
    biomeRequirement: 'volcanic',
  },
  {
    id: 'biome-volcanic-cinder-tonic',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Cinderblood War Tonic',
    category: 'consumable',
    goldCost: 30,
    manaStoneCost: 1,
    materials: [],
    healHp: 40,
    notes: 'Volcanic Exalted Specialty — Molten alchemy draft restoring +40 HP.',
    biomeRequirement: 'volcanic',
    minStandingTier: 'Exalted',
  },
  // Frost Biome
  {
    id: 'biome-frost-rime-blade',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Glacier Rime-Edge',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 38,
    manaStoneCost: 1,
    materials: [],
    attackBonus: 2,
    damageDice: '1d8+3',
    damageType: 'Ice',
    rangeSpaces: 1,
    notes: 'Frost City Specialty — Cryo-forged steel chilled by eternal glacial cores.',
    biomeRequirement: 'frost',
  },
  {
    id: 'biome-frost-hearth-draught',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Everwarm Hearth Draught',
    category: 'consumable',
    goldCost: 28,
    manaStoneCost: 1,
    materials: [],
    healHp: 28,
    healMp: 22,
    notes: 'Frost Exalted Specialty — Steaming alpine brew restoring +28 HP & +22 MP.',
    biomeRequirement: 'frost',
    minStandingTier: 'Exalted',
  },
  // Desert Biome
  {
    id: 'biome-desert-sunfire-scimitar',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Sunspire Scimitar',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 38,
    manaStoneCost: 1,
    materials: [],
    attackBonus: 3,
    damageDice: '1d8+2',
    damageType: 'Fire',
    rangeSpaces: 1,
    notes: 'Desert City Specialty — Solar-tempered curved blade prized by oasis riders.',
    biomeRequirement: 'desert',
  },
  {
    id: 'biome-desert-oasis-nectar',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Golden Oasis Nectar',
    category: 'consumable',
    goldCost: 26,
    manaStoneCost: 1,
    materials: [],
    healHp: 30,
    healMp: 20,
    notes: 'Desert Exalted Specialty — Spiced oasis elixir restoring +30 HP & +20 MP.',
    biomeRequirement: 'desert',
    minStandingTier: 'Exalted',
  },
  // Underworld Biome
  {
    id: 'biome-underworld-dusk-dagger',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Nightveil Shadowfang',
    category: 'weapon',
    slot: 'mainHand',
    goldCost: 40,
    manaStoneCost: 1,
    materials: [],
    attackBonus: 3,
    damageDice: '1d6+3',
    damageType: 'Dark',
    rangeSpaces: 1,
    notes: 'Underworld City Specialty — Whisper-silent shadowsteel blade.',
    biomeRequirement: 'underworld',
  },
  {
    id: 'biome-underworld-umbra-vial',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Umbra Soul-Tonic',
    category: 'consumable',
    goldCost: 32,
    manaStoneCost: 1,
    materials: [],
    healHp: 24,
    healMp: 30,
    notes: 'Underworld Exalted Specialty — Distilled crypt essence restoring +24 HP & +30 MP.',
    biomeRequirement: 'underworld',
    minStandingTier: 'Exalted',
  },
  // Shinsu Biome
  {
    id: 'biome-shinsu-aether-aegis',
    buildingType: 'forge',
    minBuildingLevel: 1,
    name: 'Aetheris Shinsu Aegis',
    category: 'armor',
    slot: 'offHand',
    goldCost: 44,
    manaStoneCost: 1,
    materials: [],
    acBonus: 3,
    drBonus: 2,
    notes: 'Shinsu City Specialty — Luminous crystal buckler humming with shinsu.',
    biomeRequirement: 'shinsu',
  },
  {
    id: 'biome-shinsu-starlight-elixir',
    buildingType: 'alchemy_lab',
    minBuildingLevel: 1,
    name: 'Starlight Shinsu Phial',
    category: 'consumable',
    goldCost: 34,
    manaStoneCost: 1,
    materials: [],
    healHp: 30,
    healMp: 34,
    notes: 'Shinsu Exalted Specialty — Condensed astral shinsu restoring +30 HP & +34 MP.',
    biomeRequirement: 'shinsu',
    minStandingTier: 'Exalted',
  },
];

export function inferSettlementRoleFromLabel(role?: string): SettlementNpcRole {
  const r = String(role || '').trim().toLowerCase();
  if (/blacksmith|smith|forger|armorer|weaponsmith/.test(r)) return 'blacksmith';
  if (/alchem|potion|brewer|herbal/.test(r)) return 'alchemist';
  if (/enchant|arcane|scholar|mage|runesmith/.test(r)) return 'enchanter';
  if (/inn|tavern|barkeep|cook|chef|healer/.test(r)) return 'innkeeper';
  if (/oracle|priest|cleric|shrine|deity/.test(r)) return 'oracle';
  return 'villager';
}

// =====================================================================
// 2D Top-Down Settlement Clearing Layout (16x12) & BFS Walk Pathfinder
// =====================================================================

export const SETTLEMENT_MAP_COLS = 16;
export const SETTLEMENT_MAP_ROWS = 12;
export const SETTLEMENT_CAMPFIRE = { x: 8, y: 6 };
export const SETTLEMENT_VISITOR_GATE = { x: 8, y: 10 };

export const SETTLEMENT_CAMPFIRE_SPOTS: Array<{ x: number; y: number }> = [
  { x: 7, y: 6 },
  { x: 9, y: 6 },
  { x: 8, y: 5 },
  { x: 8, y: 7 },
  { x: 7, y: 5 },
  { x: 9, y: 5 },
];

export const SETTLEMENT_TREES: Array<{ x: number; y: number }> = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 11, y: 0 }, { x: 13, y: 0 }, { x: 14, y: 0 }, { x: 15, y: 0 },
  { x: 0, y: 1 }, { x: 15, y: 1 },
  { x: 0, y: 3 }, { x: 15, y: 3 },
  { x: 0, y: 5 }, { x: 15, y: 5 },
  { x: 0, y: 7 }, { x: 15, y: 7 },
  { x: 0, y: 9 }, { x: 15, y: 9 },
  { x: 0, y: 10 }, { x: 15, y: 10 },
  { x: 0, y: 11 }, { x: 1, y: 11 }, { x: 2, y: 11 }, { x: 5, y: 11 }, { x: 10, y: 11 }, { x: 13, y: 11 }, { x: 14, y: 11 }, { x: 15, y: 11 },
];

export interface SettlementPlotSpec {
  type: SettlementBuildingType;
  x: number;
  y: number;
  w: number;
  h: number;
  doorX: number;
  doorY: number;
  interiorX: number;
  interiorY: number;
  npcX: number;
  npcY: number;
  accentColor: string;
}

export const SETTLEMENT_PLOTS: Record<SettlementBuildingType, SettlementPlotSpec> = {
  wall: {
    type: 'wall',
    x: 6,
    y: 10,
    w: 4,
    h: 1,
    doorX: 7,
    doorY: 9,
    interiorX: 7,
    interiorY: 9,
    npcX: 8,
    npcY: 10,
    accentColor: '#94a3b8',
  },
  shrine: {
    type: 'shrine',
    x: 6,
    y: 1,
    w: 3,
    h: 2,
    doorX: 7,
    doorY: 3,
    interiorX: 7,
    interiorY: 2,
    npcX: 8,
    npcY: 1,
    accentColor: '#fbbf24',
  },
  forge: {
    type: 'forge',
    x: 2,
    y: 2,
    w: 3,
    h: 2,
    doorX: 3,
    doorY: 4,
    interiorX: 3,
    interiorY: 3,
    npcX: 2,
    npcY: 2,
    accentColor: '#f97316',
  },
  alchemy_lab: {
    type: 'alchemy_lab',
    x: 11,
    y: 2,
    w: 3,
    h: 2,
    doorX: 12,
    doorY: 4,
    interiorX: 12,
    interiorY: 3,
    npcX: 13,
    npcY: 2,
    accentColor: '#10b981',
  },
  inn: {
    type: 'inn',
    x: 2,
    y: 8,
    w: 3,
    h: 2,
    doorX: 3,
    doorY: 7,
    interiorX: 3,
    interiorY: 8,
    npcX: 2,
    npcY: 9,
    accentColor: '#f59e0b',
  },
  arcane_study: {
    type: 'arcane_study',
    x: 11,
    y: 8,
    w: 3,
    h: 2,
    doorX: 12,
    doorY: 7,
    interiorX: 12,
    interiorY: 8,
    npcX: 13,
    npcY: 9,
    accentColor: '#a855f7',
  },
};

export function isSettlementPlotVisible(
  settlement:
    | Pick<Settlement, 'kind' | 'districts' | 'buildings' | 'residents' | 'shrineUnlocked'>
    | undefined
    | null,
  bType: SettlementBuildingType,
  districtId?: string | null,
): boolean {
  if (!settlement) return false;
  let baseVisible = false;
  if (bType === 'shrine') {
    baseVisible = Boolean(settlement.shrineUnlocked) || (settlement.buildings || []).some((b) => b.type === 'shrine');
  } else {
    const hasBuilding = (settlement.buildings || []).some((b) => b.type === bType);
    if (hasBuilding) {
      baseVisible = true;
    } else {
      const roleNeeded = BUILDING_BLUEPRINTS[bType]?.roleRequired;
      baseVisible = Boolean(roleNeeded && (settlement.residents || []).some((r) => r.role === roleNeeded));
    }
  }
  if (!baseVisible) return false;
  if (settlement.kind !== 'city' || !districtId) return true;

  const fallbackDistrictId = settlement.districts?.[0]?.id;
  const b = (settlement.buildings || []).find((x) => x.type === bType);
  if (b) {
    return (b.districtId || fallbackDistrictId) === districtId;
  }
  const dist = (settlement.districts || []).find((d) => d.id === districtId);
  return dist ? CITY_DISTRICT_KIND_META[dist.kind]?.defaultWorkshops.includes(bType) ?? false : false;
}

export function getSettlementPlotAtCell(
  x: number,
  y: number,
  settlement?: Pick<Settlement, 'kind' | 'districts' | 'buildings' | 'residents' | 'shrineUnlocked'> | null,
  districtId?: string | null,
): SettlementBuildingType | null {
  for (const plot of Object.values(SETTLEMENT_PLOTS)) {
    if (settlement && !isSettlementPlotVisible(settlement, plot.type, districtId)) continue;
    if (x === plot.doorX && y === plot.doorY) return plot.type;
    if (x >= plot.x && x < plot.x + plot.w && y >= plot.y && y < plot.y + plot.h) {
      return plot.type;
    }
  }
  return null;
}

export function isSettlementCellBlocked(
  x: number,
  y: number,
  settlement?: Pick<Settlement, 'kind' | 'districts' | 'buildings' | 'residents' | 'shrineUnlocked'> | null,
  districtId?: string | null,
): boolean {
  if (x < 0 || y < 0 || x >= SETTLEMENT_MAP_COLS || y >= SETTLEMENT_MAP_ROWS) return true;
  if (settlement?.kind !== 'city') {
    if (x === SETTLEMENT_CAMPFIRE.x && y === SETTLEMENT_CAMPFIRE.y) return true;
    if (SETTLEMENT_TREES.some((t) => t.x === x && t.y === y)) return true;
  }
  for (const plot of Object.values(SETTLEMENT_PLOTS)) {
    if (settlement && !isSettlementPlotVisible(settlement, plot.type, districtId)) continue;
    if (x >= plot.x && x < plot.x + plot.w && y >= plot.y && y < plot.y + plot.h) {
      return true;
    }
  }
  return false;
}

export function computeSettlementWalkPath(
  startX: number,
  startY: number,
  targetX: number,
  targetY: number,
  settlement?: Pick<Settlement, 'kind' | 'districts' | 'buildings' | 'residents' | 'shrineUnlocked'> | null,
  districtId?: string | null,
): Array<{ x: number; y: number }> {
  const sx = Math.max(0, Math.min(SETTLEMENT_MAP_COLS - 1, Math.trunc(startX)));
  const sy = Math.max(0, Math.min(SETTLEMENT_MAP_ROWS - 1, Math.trunc(startY)));
  const tx = Math.max(0, Math.min(SETTLEMENT_MAP_COLS - 1, Math.trunc(targetX)));
  const ty = Math.max(0, Math.min(SETTLEMENT_MAP_ROWS - 1, Math.trunc(targetY)));
  if (sx === tx && sy === ty) return [{ x: tx, y: ty }];

  const key = (x: number, y: number) => `${x},${y}`;
  const queue: Array<{ x: number; y: number }> = [{ x: sx, y: sy }];
  const parent = new Map<string, string | null>([[key(sx, sy), null]]);
  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.x === tx && cur.y === ty) {
      const path: Array<{ x: number; y: number }> = [];
      let k: string | null = key(tx, ty);
      while (k) {
        const [px, py] = k.split(',').map(Number);
        path.push({ x: px, y: py });
        k = parent.get(k) ?? null;
      }
      return path.reverse();
    }
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const nk = key(nx, ny);
      if (parent.has(nk)) continue;
      const isGoal = nx === tx && ny === ty;
      if (!isGoal && isSettlementCellBlocked(nx, ny, settlement, districtId)) continue;
      parent.set(nk, key(cur.x, cur.y));
      queue.push({ x: nx, y: ny });
    }
  }

  return [{ x: sx, y: sy }, { x: tx, y: ty }];
}


export const CITY_DISTRICT_KIND_META: Record<
  CityDistrictKind,
  { label: string; icon: string; defaultWorkshops: SettlementBuildingType[] }
> = {
  royal_court: {
    label: 'Royal Court',
    icon: '👑',
    defaultWorkshops: ['shrine'],
  },
  artisan_quarter: {
    label: 'Artisan Quarter',
    icon: '⚒️',
    defaultWorkshops: ['forge', 'alchemy_lab', 'arcane_study'],
  },
  market_plaza: {
    label: 'Market Plaza',
    icon: '⚖️',
    defaultWorkshops: [],
  },
  guild_ward: {
    label: 'Guild & Tavern Ward',
    icon: '🍺',
    defaultWorkshops: ['inn'],
  },
  residential: {
    label: 'Citizen Quarter',
    icon: '🏘️',
    defaultWorkshops: [],
  },
};

export interface RoyalDecreePreset {
  id: string;
  title: string;
  effectText: string;
  taxDeltaPct: number;
  priceDeltaPct: number;
}

export const ROYAL_DECREE_PRESETS: RoyalDecreePreset[] = [
  {
    id: 'decree-artisan-subsidy',
    title: 'Artisan Subsidy',
    effectText: 'Crown subsidizes workshops (-15% crafting & service prices).',
    taxDeltaPct: 0,
    priceDeltaPct: -15,
  },
  {
    id: 'decree-war-levy',
    title: 'War Levy',
    effectText: 'Emergency war tax (+15% city tax rate, +10% workshop prices).',
    taxDeltaPct: 15,
    priceDeltaPct: 10,
  },
  {
    id: 'decree-open-trade',
    title: 'Open Trade Charter',
    effectText: 'Free merchant passage (-5% tax rate, -5% workshop prices).',
    taxDeltaPct: -5,
    priceDeltaPct: -5,
  },
  {
    id: 'decree-martial-law',
    title: 'Martial Law',
    effectText: 'Strict gate patrols (+10% tax rate, +10% prices).',
    taxDeltaPct: 10,
    priceDeltaPct: 10,
  },
  {
    id: 'decree-spire-festival',
    title: 'Festival of the Spire',
    effectText: 'Citywide celebration (-10% workshop & inn prices).',
    taxDeltaPct: 0,
    priceDeltaPct: -10,
  },
];

export function computeStandingTier(standing: number): CityStandingTier {
  const s = Math.max(-100, Math.min(100, Math.round(Number(standing) || 0)));
  if (s <= -40) return 'Hostile';
  if (s <= -10) return 'Wary';
  if (s < 30) return 'Neutral';
  if (s < 70) return 'Honored';
  return 'Exalted';
}

export function computeCityPriceMultiplier(economy?: CityEconomy | null): number {
  if (!economy) return 1;
  const taxPct = Math.max(0, Math.min(50, Number(economy.taxRatePct || 0)));
  const decreePricePct = Number(economy.activeDecree?.priceDeltaPct || 0);
  const tier = economy.standingTier || computeStandingTier(economy.standing);
  const standingPct =
    tier === 'Exalted' ? -15 : tier === 'Honored' ? -8 : tier === 'Wary' ? 10 : tier === 'Hostile' ? 25 : 0;
  const raw = 1 + (taxPct + decreePricePct + standingPct) / 100;
  return Math.max(0.65, Math.min(1.75, Math.round(raw * 100) / 100));
}


export function computeEffectiveGoldCost(
  baseGold: number,
  settlement?: Pick<Settlement, 'kind' | 'economy'> | null,
): number {
  const base = Math.max(0, Math.round(Number(baseGold) || 0));
  if (!settlement || settlement.kind !== 'city' || !settlement.economy || base <= 0) {
    return base;
  }
  return Math.max(1, Math.round(base * computeCityPriceMultiplier(settlement.economy)));
}

export type CanonicalCityBiome = 'forest' | 'desert' | 'frost' | 'volcanic' | 'underworld' | 'shinsu' | 'obsidian';

export function getCanonicalCityBiome(rawBiome?: string): CanonicalCityBiome {
  const b = String(rawBiome || 'forest').trim().toLowerCase() || 'forest';
  if (/forest|jungle|swamp|grove|feywild|floor_of_tests|nature/.test(b)) return 'forest';
  if (/desert|dune|sand|oasis/.test(b)) return 'desert';
  if (/frost|ice|glacier|snow|winter|red_gate/.test(b)) return 'frost';
  if (/volcan|lava|fire|inferno|ember|demon|nine_hells|dragon/.test(b)) return 'volcanic';
  if (/underworld|underdark|shadow|crypt|abyss|void/.test(b)) return 'underworld';
  if (/shinsu|celestial|astral|sanctuary|holy/.test(b)) return 'shinsu';
  return 'obsidian';
}

const STANDING_TIER_ORDER: CityStandingTier[] = ['Hostile', 'Wary', 'Neutral', 'Honored', 'Exalted'];

export function checkRecipeCityEligibility(
  recipe: CraftingRecipe,
  settlement?: Pick<Settlement, 'kind' | 'biome' | 'economy'> | null,
): { allowed: boolean; reason?: string; isBiomeSpecialty: boolean } {
  const isBiomeSpecialty = Boolean(recipe.biomeRequirement);
  if (!isBiomeSpecialty && !recipe.minStandingTier) {
    return { allowed: true, isBiomeSpecialty: false };
  }
  if (!settlement || settlement.kind !== 'city') {
    return {
      allowed: false,
      reason: `Craftable only in a ${(recipe.biomeRequirement || 'city').toUpperCase()} Biome City.`,
      isBiomeSpecialty,
    };
  }
  if (recipe.biomeRequirement) {
    const cityCanonical = getCanonicalCityBiome(settlement.biome);
    if (cityCanonical !== recipe.biomeRequirement) {
      return {
        allowed: false,
        reason: `Requires a ${recipe.biomeRequirement.toUpperCase()} Biome City.`,
        isBiomeSpecialty,
      };
    }
  }
  if (recipe.minStandingTier) {
    const curTier = settlement.economy?.standingTier || computeStandingTier(settlement.economy?.standing ?? 0);
    if (STANDING_TIER_ORDER.indexOf(curTier) < STANDING_TIER_ORDER.indexOf(recipe.minStandingTier)) {
      return {
        allowed: false,
        reason: `Requires ${recipe.minStandingTier} standing in this city (currently ${curTier}).`,
        isBiomeSpecialty,
      };
    }
  }
  return { allowed: true, isBiomeSpecialty };
}

export const CITY_ROYALTY_SPOTS: Array<{ x: number; y: number }> = [
  { x: 8, y: 2 },
  { x: 5, y: 2 },
  { x: 11, y: 2 },
  { x: 6, y: 3 },
  { x: 10, y: 3 },
];

export const CITY_PLAZA_NPC_SPOTS: Array<{ x: number; y: number }> = [
  { x: 6, y: 5 },
  { x: 10, y: 5 },
  { x: 6, y: 8 },
  { x: 10, y: 8 },
  { x: 5, y: 6 },
  { x: 11, y: 6 },
  { x: 8, y: 8 },
];

export function getDistrictEntityPositions(
  settlement: Settlement,
  districtId?: string | null,
): {
  royalties: Array<{ royalty: CityRoyalty; x: number; y: number }>;
  residents: Array<{ resident: SettlementResident; x: number; y: number }>;
} {
  const isCity = settlement.kind === 'city';
  const fallbackDistrictId = settlement.districts?.[0]?.id;
  const activeDistId = districtId || fallbackDistrictId || null;

  const royalties: Array<{ royalty: CityRoyalty; x: number; y: number }> = [];
  if (isCity && activeDistId) {
    const distRoyalties = (settlement.royalties || []).filter(
      (r) => (r.districtId || fallbackDistrictId) === activeDistId,
    );
    distRoyalties.forEach((royalty, idx) => {
      const spot = CITY_ROYALTY_SPOTS[idx % CITY_ROYALTY_SPOTS.length];
      royalties.push({ royalty, x: spot.x, y: spot.y });
    });
  }

  const residents: Array<{ resident: SettlementResident; x: number; y: number }> = [];
  const buildings = settlement.buildings || [];
  const allResidents = isCity && activeDistId
    ? (settlement.residents || []).filter((r) => (r.districtId || fallbackDistrictId) === activeDistId)
    : settlement.residents || [];

  let freeIdx = 0;
  for (const resident of allResidents) {
    const matchingPlot = Object.values(SETTLEMENT_PLOTS).find(
      (p) => BUILDING_BLUEPRINTS[p.type].roleRequired === resident.role,
    );
    const matchingBld = matchingPlot
      ? buildings.find(
          (b) =>
            b.type === matchingPlot.type &&
            b.level >= 1 &&
            (!isCity || !activeDistId || (b.districtId || fallbackDistrictId) === activeDistId),
        )
      : undefined;

    if (matchingPlot && matchingBld) {
      residents.push({ resident, x: matchingPlot.npcX, y: matchingPlot.npcY });
    } else {
      const pool = isCity ? CITY_PLAZA_NPC_SPOTS : SETTLEMENT_CAMPFIRE_SPOTS;
      const spot = pool[freeIdx % pool.length];
      freeIdx++;
      residents.push({ resident, x: spot.x, y: spot.y });
    }
  }

  return { royalties, residents };
}

export const SETTLEMENT_TIER_META: Record<
  SettlementTier,
  { label: string; icon: string; badgeClass: string; summary: string }
> = {
  camp: {
    label: 'Camp',
    icon: '🏕️',
    badgeClass: 'settlement-tier-camp',
    summary: 'Early clearing with basic shelter and campfire.',
  },
  outpost: {
    label: 'Outpost',
    icon: '🛡️',
    badgeClass: 'settlement-tier-outpost',
    summary: 'Fortified frontier outpost with core workshops.',
  },
  village: {
    label: 'Village',
    icon: '🏘️',
    badgeClass: 'settlement-tier-village',
    summary: 'Thriving settlement with allied craftsmen and defenses.',
  },
  founding_city: {
    label: 'Founding City',
    icon: '👑',
    badgeClass: 'settlement-tier-founding',
    summary: 'Established city founded by the pioneering Adventurers.',
  },
};

export function computeSettlementConstructionModifiers(
  settlement?: Partial<Settlement> | null,
): { totalGoldDiscountPct: number; totalBeatReduction: number } {
  const pacts = settlement?.builderPacts || [];
  let rawGoldDiscount = 0;
  let rawBeatReduction = 0;
  for (const pact of pacts) {
    rawGoldDiscount += Math.max(0, Number(pact.goldDiscountPct) || 0);
    rawBeatReduction += Math.max(0, Number(pact.beatReduction) || 0);
  }
  return {
    totalGoldDiscountPct: Math.max(0, Math.min(50, Math.round(rawGoldDiscount))),
    totalBeatReduction: Math.max(0, Math.min(2, Math.trunc(rawBeatReduction))),
  };
}

export function applyConstructionModifiers(
  spec: { requiredGold: number; beatsRequired: number },
  mods: { totalGoldDiscountPct: number; totalBeatReduction: number },
): { requiredGold: number; beatsRequired: number } {
  const baseGold = Math.max(0, Number(spec.requiredGold) || 0);
  const baseBeats = Math.max(0, Math.trunc(Number(spec.beatsRequired) || 0));
  const clampedGoldPct = Math.max(0, Math.min(50, Number(mods.totalGoldDiscountPct) || 0));
  const clampedBeatRed = Math.max(0, Math.min(2, Math.trunc(Number(mods.totalBeatReduction) || 0)));
  const requiredGold = Math.max(0, Math.round(baseGold * (1 - clampedGoldPct / 100)));
  const beatsRequired = baseBeats <= 0 ? 0 : Math.max(1, baseBeats - clampedBeatRed);
  return { requiredGold, beatsRequired };
}

export function computeSettlementTier(settlement?: Partial<Settlement> | null): SettlementTier {
  if (!settlement) return 'camp';
  if (settlement.kind === 'city' || settlement.settlementTier === 'founding_city') {
    return 'founding_city';
  }
  const buildings = settlement.buildings || [];
  const activeBuildings = buildings.filter((b) => Number(b.level) >= 1).length;
  const hasLv2 = buildings.some((b) => Number(b.level) >= 2);
  const residentsCount = (settlement.residents || []).length;
  const pactsCount = (settlement.builderPacts || []).length;

  if (activeBuildings >= 5 && hasLv2 && (pactsCount >= 1 || residentsCount >= 3)) {
    return 'founding_city';
  }
  if (activeBuildings >= 4 && (residentsCount >= 2 || pactsCount >= 1 || hasLv2)) {
    return 'village';
  }
  if (activeBuildings >= 3) {
    return 'outpost';
  }
  return 'camp';
}
