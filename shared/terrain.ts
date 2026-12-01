import { getFloorThemeLabel } from './rules';
import type { ArenaBiome, ArenaTerrainTile, TerrainType } from './types';

export type TerrainCategory = 'cover' | 'move' | 'hazard' | 'buff';

export interface TerrainEffectRule {
  label: string;
  category: TerrainCategory;
  shortHint: string;
  playerDescription: string;
  impassable: boolean;
  moveCost: number;
  blocksLos: boolean;
  rangedAcBonus?: number;
  acDelta?: number;
  hitBonus?: number;
  rangedHitBonus?: number;
  rangedRangeBonus?: number;
  dmgBonus?: number;
  fireMult?: number;
  windMult?: number;
  flammable?: boolean;
}

export const TERRAIN_EFFECT_META: Record<TerrainType, TerrainEffectRule> = {
  // Impassable Cover
  tree: {
    label: 'Tree',
    category: 'cover',
    shortHint: 'Impassable • Blocks Line of Sight',
    playerDescription: 'Cannot walk through. Blocks ranged attacks and spells behind it.',
    impassable: true,
    moveCost: Infinity,
    blocksLos: true,
  },
  boulder: {
    label: 'Boulder',
    category: 'cover',
    shortHint: 'Impassable • Blocks Line of Sight',
    playerDescription: 'Cannot walk through. Blocks ranged attacks and spells behind it.',
    impassable: true,
    moveCost: Infinity,
    blocksLos: true,
  },
  rock: {
    label: 'Rock',
    category: 'cover',
    shortHint: 'Impassable • Blocks Line of Sight',
    playerDescription: 'Cannot walk through. Blocks ranged attacks and spells behind it.',
    impassable: true,
    moveCost: Infinity,
    blocksLos: true,
  },
  cliff: {
    label: 'Cliff Wall',
    category: 'cover',
    shortHint: 'Impassable • Blocks Line of Sight',
    playerDescription: 'Cannot walk through. Blocks ranged attacks and spells behind it.',
    impassable: true,
    moveCost: Infinity,
    blocksLos: true,
  },
  pillar: {
    label: 'Pillar',
    category: 'cover',
    shortHint: 'Impassable • Blocks Line of Sight',
    playerDescription: 'Cannot walk through. Blocks ranged attacks and spells behind it.',
    impassable: true,
    moveCost: Infinity,
    blocksLos: true,
  },
  crystal: {
    label: 'Crystal',
    category: 'cover',
    shortHint: 'Impassable • Adjacent +2 MP/turn',
    playerDescription: 'Cannot walk through. Blocks ranged attacks and spells. Adventurers starting their turn next to it restore +2 Mana.',
    impassable: true,
    moveCost: Infinity,
    blocksLos: true,
  },

  // Positioning & Move
  bridge: {
    label: 'Bridge',
    category: 'move',
    shortHint: '1× Move • Safe Crossing',
    playerDescription: 'Safe crossing over water or hazards with normal movement.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
  },
  high_ground: {
    label: 'High Ground',
    category: 'move',
    shortHint: '2× Climb • +2 Ranged Hit & +1 Range',
    playerDescription: 'Costs 2 movement spaces to climb onto. Gives +2 accuracy and +1 range to ranged attacks and spells.',
    impassable: false,
    moveCost: 2,
    blocksLos: false,
    rangedHitBonus: 2,
    rangedRangeBonus: 1,
  },
  mud: {
    label: 'Mud Mire',
    category: 'move',
    shortHint: '3× Heavy Move • -1 Attack Hit',
    playerDescription: 'Heavy ground that costs 3 movement spaces to enter and lowers attack accuracy by 1.',
    impassable: false,
    moveCost: 3,
    blocksLos: false,
    hitBonus: -1,
  },
  web: {
    label: 'Spider Web',
    category: 'move',
    shortHint: '2× Move • Slows on Entry (Flammable)',
    playerDescription: 'Sticky webs that cost 2 movement spaces and slow movement on entry. Fire spells ignite it into lava.',
    impassable: false,
    moveCost: 2,
    blocksLos: false,
    flammable: true,
  },
  wind_gust: {
    label: 'Wind Gust',
    category: 'move',
    shortHint: '1× Move • +2 Bonus Move & +1 Range',
    playerDescription: 'Normal movement. Grants +2 bonus movement at turn start and +1 range to ranged attacks.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
    rangedRangeBonus: 1,
  },

  // Hazards & Elemental
  water: {
    label: 'Water',
    category: 'hazard',
    shortHint: '2× Wade • Clears Burn, -25% Fire, +25% Wind',
    playerDescription: 'Costs 2 movement spaces to wade through. Puts out Burn, reduces Fire damage by 25%, and increases Wind damage by 25%. Water spells freeze it into ice.',
    impassable: false,
    moveCost: 2,
    blocksLos: false,
    fireMult: 0.75,
    windMult: 1.25,
  },
  lava: {
    label: 'Lava',
    category: 'hazard',
    shortHint: '2× Hazard • Fire Dmg + Burn (Water Cools)',
    playerDescription: 'Costs 2 movement spaces. Deals Fire damage and applies Burn on entry and at turn start. Water spells cool it into safe ground.',
    impassable: false,
    moveCost: 2,
    blocksLos: false,
  },
  ice: {
    label: 'Ice',
    category: 'hazard',
    shortHint: '1× Slick • -2 AC (Fire Melts)',
    playerDescription: 'Normal movement, but slippery footing lowers your defense by 2. Fire spells melt it into water.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
    acDelta: -2,
  },
  thorns: {
    label: 'Thorns',
    category: 'hazard',
    shortHint: '2× Hazard • Piercing Dmg on Entry (Flammable)',
    playerDescription: 'Costs 2 movement spaces and deals piercing damage when stepped on. Fire spells ignite it into lava.',
    impassable: false,
    moveCost: 2,
    blocksLos: false,
    flammable: true,
  },
  poison_mist: {
    label: 'Poison Mist',
    category: 'hazard',
    shortHint: '1× Hazard • Poison + Venom Dmg (Wind Disperses)',
    playerDescription: 'Normal movement, but deals poison damage and inflicts Poison on entry and at turn start. Wind spells blow it away; Fire ignites it.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
    flammable: true,
  },
  spike_trap: {
    label: 'Spike Trap',
    category: 'hazard',
    shortHint: '1× Trap • Burst Dmg + Armor Break on Entry',
    playerDescription: 'Normal movement, but triggers heavy piercing damage and weakens armor when stepped on.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
  },

  // Cover & Buffs
  brush: {
    label: 'Brush',
    category: 'buff',
    shortHint: '2× Move • +2 AC vs Ranged (Flammable)',
    playerDescription: 'Costs 2 movement spaces. Gives +2 defense against ranged attacks. Fire spells ignite it into lava.',
    impassable: false,
    moveCost: 2,
    blocksLos: false,
    rangedAcBonus: 2,
    flammable: true,
  },
  mana_rune: {
    label: 'Mana Rune',
    category: 'buff',
    shortHint: '1× Move • +2 Damage & +2 MP/turn',
    playerDescription: 'Normal movement. Adds +2 bonus damage while standing here and restores +2 Mana at turn start.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
    dmgBonus: 2,
  },
  sanctuary: {
    label: 'Sanctuary',
    category: 'buff',
    shortHint: '1× Move • Heals HP & Clears Debuff/turn',
    playerDescription: 'Normal movement. Restores health and removes 1 negative status effect at turn start.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
  },
  shadow_veil: {
    label: 'Shadow Veil',
    category: 'buff',
    shortHint: '1× Move • +3 AC vs Ranged & +2 Hit (Light Dispels)',
    playerDescription: 'Normal movement. Gives +3 defense against ranged attacks and +2 attack accuracy. Light spells dispel it.',
    impassable: false,
    moveCost: 1,
    blocksLos: false,
    rangedAcBonus: 3,
    hitBonus: 2,
  },
};

export function getTerrainEffectRule(type?: string | null): TerrainEffectRule | null {
  if (!type) return null;
  return (TERRAIN_EFFECT_META as Record<string, TerrainEffectRule>)[type] || null;
}

export function getTerrainEffectHint(type?: string | null): string {
  const rule = getTerrainEffectRule(type);
  return rule ? `${rule.label} • ${rule.shortHint}` : '';
}

export function isTerrainImpassable(tile?: { type?: string } | null): boolean {
  if (!tile) return false;
  const rule = getTerrainEffectRule(tile.type);
  // Untyped blockers (e.g. monster/NPC position blockers passed into computeReachableMoveCells) remain impassable
  return rule ? rule.impassable : true;
}

export function getTerrainMoveCost(tile?: { type?: string } | null): number {
  if (!tile) return 1;
  const rule = getTerrainEffectRule(tile.type);
  return rule ? rule.moveCost : Infinity;
}

export function doesTerrainBlockLos(tile?: { type?: string } | null): boolean {
  if (!tile) return false;
  const rule = getTerrainEffectRule(tile.type);
  return rule ? rule.blocksLos : true;
}

export function hashSeedStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function makeSeededRng(seed: number): () => number {
  let s = (seed || 1) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface ThemeTerrainProfile {
  primary: TerrainType;
  secondary: TerrainType;
  tertiary?: TerrainType;
  water?: boolean;
  density: number;
}

const THEME_PROFILES: Record<string, ThemeTerrainProfile> = {
  forest: { primary: 'tree', secondary: 'boulder', tertiary: 'rock', density: 0.14 },
  feywild: { primary: 'tree', secondary: 'crystal', tertiary: 'boulder', water: true, density: 0.14 },
  plains: { primary: 'tree', secondary: 'rock', tertiary: 'boulder', density: 0.08 },
  murim_peaks: { primary: 'boulder', secondary: 'tree', tertiary: 'pillar', density: 0.12 },
  desert: { primary: 'boulder', secondary: 'rock', tertiary: 'pillar', density: 0.1 },
  frost: { primary: 'ice', secondary: 'boulder', tertiary: 'rock', density: 0.12 },
  red_gate: { primary: 'ice', secondary: 'tree', tertiary: 'boulder', density: 0.14 },
  shinsu_sea: { primary: 'crystal', secondary: 'pillar', tertiary: 'boulder', water: true, density: 0.11 },
  elemental_water: { primary: 'crystal', secondary: 'ice', tertiary: 'rock', water: true, density: 0.11 },
  sunken_temple: { primary: 'pillar', secondary: 'boulder', tertiary: 'crystal', water: true, density: 0.12 },
  hidden_floor: { primary: 'crystal', secondary: 'pillar', tertiary: 'rock', density: 0.11 },
  star_stream: { primary: 'crystal', secondary: 'pillar', tertiary: 'boulder', density: 0.1 },
  clockwork_aegis: { primary: 'pillar', secondary: 'boulder', tertiary: 'crystal', density: 0.12 },
  demon_castle: { primary: 'lava', secondary: 'pillar', tertiary: 'boulder', density: 0.12 },
  nine_hells: { primary: 'lava', secondary: 'boulder', tertiary: 'pillar', density: 0.13 },
  elemental_fire: { primary: 'lava', secondary: 'rock', tertiary: 'boulder', density: 0.13 },
  dragon_lair: { primary: 'lava', secondary: 'boulder', tertiary: 'crystal', density: 0.12 },
  obsidian: { primary: 'rock', secondary: 'boulder', tertiary: 'lava', density: 0.1 },
  double_dungeon: { primary: 'pillar', secondary: 'boulder', tertiary: 'crystal', density: 0.12 },
  arcane_library: { primary: 'pillar', secondary: 'crystal', tertiary: 'rock', density: 0.12 },
  floor_of_tests: { primary: 'pillar', secondary: 'boulder', tertiary: 'rock', density: 0.1 },
  hell_train: { primary: 'pillar', secondary: 'rock', tertiary: 'lava', density: 0.11 },
  floor_of_death: { primary: 'boulder', secondary: 'crystal', tertiary: 'lava', water: true, density: 0.12 },
  jeju_nest: { primary: 'boulder', secondary: 'rock', tertiary: 'crystal', density: 0.13 },
  shadow_monarch: { primary: 'crystal', secondary: 'pillar', tertiary: 'boulder', density: 0.12 },
  underworld: { primary: 'boulder', secondary: 'rock', tertiary: 'lava', density: 0.11 },
  underdark: { primary: 'crystal', secondary: 'boulder', tertiary: 'rock', density: 0.13 },
  shadowfell: { primary: 'tree', secondary: 'boulder', tertiary: 'pillar', density: 0.12 },
  necropolis: { primary: 'pillar', secondary: 'boulder', tertiary: 'rock', density: 0.12 },
  astral_sea: { primary: 'crystal', secondary: 'pillar', tertiary: 'boulder', density: 0.09 },
  sky_citadel: { primary: 'pillar', secondary: 'crystal', tertiary: 'boulder', density: 0.1 },
};

/**
 * Deterministic arena terrain generator shared between DM draft preview and server-side
 * story-beat creation so previews match persisted tactical maps 1:1.
 */
export function generateArenaTerrainFromPrompt(
  promptText: string,
  cols = 20,
  rows = 20,
  explicitBiome = '',
  occupiedSet: Set<string> = new Set(),
  seedSalt: string | number = '',
): { biome: ArenaBiome; terrain: ArenaTerrainTile[] } {
  const lower = String(promptText || '').toLowerCase();
  let biome: ArenaBiome = explicitBiome && explicitBiome.trim() ? explicitBiome.trim() : 'obsidian';

  if (!explicitBiome || explicitBiome === 'obsidian') {
    if (/\b(forest|wood|woods|grove|jungle|glade|thicket|canopy|trees?)\b/.test(lower)) biome = 'forest';
    else if (/\b(desert|sand|dune|oasis|arid|canyon|wasteland|sunbaked)\b/.test(lower)) biome = 'desert';
    else if (/\b(plain|plains|meadow|grass|steppe|field|prairie|savanna)\b/.test(lower)) biome = 'plains';
    else if (/\b(frost|ice|frozen|snow|glacier|blizzard|red gate)\b/.test(lower)) biome = 'frost';
    else if (/\b(lava|magma|volcan|hell|inferno|demon)\b/.test(lower)) biome = 'demon_castle';
    else if (/\b(shinsu|ocean|sea|temple|sunken|river|lake)\b/.test(lower)) biome = 'shinsu_sea';
    else if (/\b(crystal|arcane|library|dungeon|ruin|pillar)\b/.test(lower)) biome = 'double_dungeon';
  }

  const profile = THEME_PROFILES[biome] || THEME_PROFILES.obsidian;
  const rng = makeSeededRng(hashSeedStr(`${lower}|${cols}x${rows}|${biome}${seedSalt !== '' ? `|${seedSalt}` : ''}`));
  const terrain: ArenaTerrainTile[] = [];
  const seen = new Set(occupiedSet);

  let featCounter = 0;

  const addTile = (x: number, y: number, type: TerrainType) => {
    if (x < 0 || x >= cols || y < 0 || y >= rows) return;
    const key = `${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    terrain.push({ x, y, type });
  };

  const tryPlaceRectFeature = (x: number, y: number, w: number, h: number, type: TerrainType): boolean => {
    if (x < 0 || y < 0 || x + w > cols || y + h > rows) return false;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (seen.has(`${x + dx},${y + dy}`)) return false;
      }
    }
    const featureId = `feat-${++featCounter}-${type}-${w}x${h}`;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        seen.add(`${cx},${cy}`);
        const isAnchor = dx === 0 && dy === 0;
        terrain.push({
          x: cx,
          y: cy,
          type,
          featureId,
          isAnchor,
          ...(isAnchor ? { w, h } : {}),
        });
      }
    }
    return true;
  };

  const placeRandomRectFeatures = (count: number, w: number, h: number, type: TerrainType) => {
    let placed = 0;
    const minM = cols >= 12 ? 1 : 0;
    const maxX = Math.max(minM + 1, cols - w - minM + 1);
    const maxY = Math.max(minM + 1, rows - h - minM + 1);
    for (let attempt = 0; attempt < count * 18 && placed < count; attempt++) {
      const rx = minM + Math.floor(rng() * Math.max(1, maxX - minM));
      const ry = minM + Math.floor(rng() * Math.max(1, maxY - minM));
      if (tryPlaceRectFeature(rx, ry, w, h, type)) {
        placed++;
      }
    }
  };

  const tryPlaceOrganicBody = (cx: number, cy: number, rx: number, ry: number, type: TerrainType) => {
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dx = -rx; dx <= rx; dx++) {
        const norm = (dx * dx) / Math.max(1, rx * rx) + (dy * dy) / Math.max(1, ry * ry);
        const jitter = (rng() - 0.5) * 0.28;
        if (norm + jitter <= 1.0) {
          addTile(cx + dx, cy + dy, type);
        }
      }
    }
  };

  const placeMeanderingRiver = (type: TerrainType, width = 2) => {
    const horizontal = rng() < 0.65;
    const ford1 = Math.floor((horizontal ? cols : rows) * (0.26 + rng() * 0.14));
    const ford2 = Math.floor((horizontal ? cols : rows) * (0.66 + rng() * 0.14));
    let pos = Math.floor((horizontal ? rows : cols) * (0.35 + rng() * 0.3));
    const len = horizontal ? cols : rows;
    for (let i = 0; i < len; i++) {
      const isBridge = type === 'water' && (i === ford1 || i === ford1 + 1 || i === ford2 || i === ford2 + 1);
      const isFordGap = type !== 'water' && (i === ford1 || i === ford1 + 1 || i === ford2 || i === ford2 + 1);
      if (isFordGap) continue;
      for (let wIdx = 0; wIdx < width; wIdx++) {
        if (horizontal) addTile(i, pos + wIdx, isBridge ? 'bridge' : type);
        else addTile(pos + wIdx, i, isBridge ? 'bridge' : type);
      }
      const nearBridge =
        (i >= ford1 - 1 && i <= ford1 + 2) || (i >= ford2 - 1 && i <= ford2 + 2);
      if (!nearBridge && rng() < 0.28) pos += rng() < 0.5 ? -1 : 1;
      pos = Math.max(2, Math.min((horizontal ? rows : cols) - 3 - width, pos));
    }
  };

  const placeCliffRidge = () => {
    if (cols < 12 || rows < 12) return;
    const ridgeLen = Math.max(3, Math.min(6, Math.floor(cols * 0.24)));
    const topLeft = rng() < 0.5;
    const startX = topLeft ? 0 : cols - ridgeLen;
    const baseY = 1;
    for (let dx = 0; dx < ridgeLen; dx++) {
      const x = startX + dx;
      addTile(x, baseY, 'cliff');
      if (dx > 0 && dx < ridgeLen - 1 && rng() < 0.6) {
        addTile(x, baseY + 1, 'cliff');
      }
    }
  };

  const placeOrganicCluster = (cx: number, cy: number, type: TerrainType, count: number) => {
    addTile(cx, cy, type);
    const offsets = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
    ];
    let placed = 1;
    for (const [dx, dy] of offsets) {
      if (placed >= count) break;
      if (rng() < 0.65) {
        addTile(cx + dx, cy + dy, type);
        placed++;
      }
    }
  };

  const wantsWater = Boolean(profile.water) || /\b(river|stream|water|creek|brook|lake|pond|ford|moat|flood|oasis|marsh)\b/.test(lower);
  const wantsLava = /\b(lava|magma|molten|inferno|eruption)\b/.test(lower);
  const wantsIce = /\b(ice|frozen|glacier|frost|snow)\b/.test(lower);
  const wantsCrystal = /\b(crystal|shinsu|mana|shard|gem|arcane)\b/.test(lower);
  const wantsPillar = /\b(pillar|column|temple|ruin|shrine|statue|castle|library)\b/.test(lower);
  const wantsRocks = /\b(rock|rocks|boulder|boulders|crag|cliff|stone|rubble|canyon)\b/.test(lower);
  const wantsTrees = /\b(tree|trees|forest|wood|woods|grove|jungle|thicket|timber|canopy|bush)\b/.test(lower);

  // 1. Theme-specific multi-tile D&D & Manhwa landmarks
  const isWoodland = ['forest', 'feywild', 'plains', 'shadowfell'].includes(biome);
  const isTempleOrCitadel = ['double_dungeon', 'arcane_library', 'floor_of_tests', 'necropolis', 'sky_citadel', 'clockwork_aegis'].includes(biome);
  const isFrost = ['frost', 'red_gate'].includes(biome);
  const isInfernal = ['demon_castle', 'nine_hells', 'elemental_fire', 'dragon_lair', 'hell_train'].includes(biome);
  const isAquatic = ['shinsu_sea', 'sunken_temple', 'elemental_water', 'floor_of_death'].includes(biome);

  if (isWoodland) {
    placeRandomRectFeatures(biome === 'plains' ? 2 : 3, 2, 2, 'tree');
    placeRandomRectFeatures(biome === 'plains' ? 1 : 2, 3, 2, 'boulder');
    if (wantsWater || (biome === 'forest' && rng() < 0.6)) {
      if (rng() < 0.55) {
        placeMeanderingRiver('water', 2);
      } else {
        const lx = Math.floor(cols * (0.3 + rng() * 0.4));
        const ly = Math.floor(rows * (0.32 + rng() * 0.36));
        tryPlaceOrganicBody(lx, ly, 3, 2, 'water');
      }
    }
  } else if (isTempleOrCitadel) {
    // Cartenon Double Dungeon / Temple Colonnade: symmetrical 2x2 stone pillars flanking the main aisle
    const leftX = Math.max(2, Math.floor(cols * 0.25) - 1);
    const rightX = Math.min(cols - 4, Math.floor(cols * 0.75) - 1);
    const rowStep = Math.max(4, Math.floor(rows / 4));
    for (let ry = 3; ry <= rows - 5; ry += rowStep) {
      tryPlaceRectFeature(leftX, ry, 2, 2, 'pillar');
      tryPlaceRectFeature(rightX, ry, 2, 2, 'pillar');
    }
    placeRandomRectFeatures(1, 2, 2, biome === 'arcane_library' || biome === 'sky_citadel' ? 'crystal' : 'boulder');
    if (wantsWater) {
      tryPlaceOrganicBody(Math.floor(cols / 2), Math.floor(rows / 2), 2, 2, 'water');
    }
  } else if (isFrost) {
    placeRandomRectFeatures(2, 3, 2, 'ice');
    placeRandomRectFeatures(2, 2, 2, 'tree');
    placeRandomRectFeatures(1, 2, 2, 'boulder');
    if (rng() < 0.65 || wantsWater) {
      const lx = Math.floor(cols * (0.35 + rng() * 0.3));
      const ly = Math.floor(rows * (0.35 + rng() * 0.3));
      tryPlaceOrganicBody(lx, ly, 3, 2, 'water');
    }
  } else if (isInfernal) {
    if (rng() < 0.5 || wantsLava) {
      placeMeanderingRiver('lava', 2);
    } else {
      const lx = Math.floor(cols * (0.3 + rng() * 0.4));
      const ly = Math.floor(rows * (0.35 + rng() * 0.3));
      tryPlaceOrganicBody(lx, ly, 3, 2, 'lava');
    }
    placeRandomRectFeatures(2, 3, 2, 'boulder');
    placeRandomRectFeatures(2, 2, 2, 'pillar');
  } else if (isAquatic) {
    const lx = Math.floor(cols * (0.3 + rng() * 0.4));
    const ly = Math.floor(rows * (0.35 + rng() * 0.3));
    tryPlaceOrganicBody(lx, ly, 3, 2, 'water');
    if (rng() < 0.65) {
      placeMeanderingRiver('water', 2);
    }
    placeRandomRectFeatures(2, 2, 2, 'crystal');
    placeRandomRectFeatures(2, 2, 2, 'pillar');
  } else {
    // Desert, Murim Peaks, Jeju Nest, Underdark, Obsidian, etc.
    placeRandomRectFeatures(2, 3, 2, 'boulder');
    placeRandomRectFeatures(2, 2, 2, biome === 'underdark' || biome === 'astral_sea' || biome === 'shadow_monarch' ? 'crystal' : 'pillar');
    if (biome === 'desert') {
      const ox = Math.floor(cols * (0.3 + rng() * 0.4));
      const oy = Math.floor(rows * (0.35 + rng() * 0.3));
      tryPlaceOrganicBody(ox, oy, 2, 2, 'water');
      addTile(ox - 2, oy - 1, 'tree');
      addTile(ox + 2, oy + 1, 'tree');
    } else if (wantsWater) {
      placeMeanderingRiver('water', 2);
    }
  }

  // 2. Cohesive edge cliffs, organic cover clusters, and difficult brush patches
  if (wantsRocks || isWoodland || isFrost || biome === 'desert' || biome === 'murim_peaks') {
    placeCliffRidge();
  }

  const area = cols * rows;
  const clusterCount = Math.max(2, Math.round((area * profile.density * 0.38) / 2.2));
  const primaryType: TerrainType = wantsTrees ? 'tree' : wantsIce ? 'ice' : wantsLava ? 'lava' : wantsCrystal ? 'crystal' : wantsPillar ? 'pillar' : profile.primary;
  const secondaryType: TerrainType = wantsRocks ? 'boulder' : profile.secondary;
  const tertiaryType: TerrainType = profile.tertiary || 'rock';

  for (let i = 0; i < clusterCount; i++) {
    const roll = rng();
    const tType = roll < 0.45 ? primaryType : roll < 0.78 ? secondaryType : tertiaryType;
    const rx = 1 + Math.floor(rng() * Math.max(1, cols - 2));
    const ry = 1 + Math.floor(rng() * Math.max(1, rows - 3));
    if (tType === 'tree' || tType === 'rock' || tType === 'crystal') {
      placeOrganicCluster(rx, ry, tType, 2 + Math.floor(rng() * 2));
    } else {
      addTile(rx, ry, tType);
    }
  }

  // Difficult-terrain brush pockets & biome-flavored tactical tiles
  if (isWoodland || isAquatic || biome === 'shadowfell' || biome === 'plains') {
    const brushPatches = Math.max(2, Math.floor(cols / 8));
    for (let i = 0; i < brushPatches; i++) {
      const bx = 1 + Math.floor(rng() * Math.max(1, cols - 2));
      const by = 2 + Math.floor(rng() * Math.max(1, rows - 4));
      placeOrganicCluster(bx, by, 'brush', 3);
    }
    const specialPool: TerrainType[] = ['high_ground', 'thorns', 'mud', 'sanctuary'];
    for (let i = 0; i < 2; i++) {
      const sx = 2 + Math.floor(rng() * Math.max(1, cols - 4));
      const sy = 2 + Math.floor(rng() * Math.max(1, rows - 5));
      const pick = specialPool[Math.floor(rng() * specialPool.length)];
      placeOrganicCluster(sx, sy, pick, pick === 'sanctuary' ? 1 : 2);
    }
  } else if (isTempleOrCitadel) {
    const templePool: TerrainType[] = ['mana_rune', 'spike_trap', 'sanctuary', 'high_ground'];
    for (let i = 0; i < 3; i++) {
      const sx = 2 + Math.floor(rng() * Math.max(1, cols - 4));
      const sy = 2 + Math.floor(rng() * Math.max(1, rows - 5));
      addTile(sx, sy, templePool[i % templePool.length]);
    }
  } else if (isFrost || biome === 'murim_peaks') {
    const frostPool: TerrainType[] = ['wind_gust', 'high_ground', 'ice'];
    for (let i = 0; i < 3; i++) {
      const sx = 2 + Math.floor(rng() * Math.max(1, cols - 4));
      const sy = 2 + Math.floor(rng() * Math.max(1, rows - 5));
      placeOrganicCluster(sx, sy, frostPool[i % frostPool.length], 2);
    }
  } else if (isInfernal) {
    for (let i = 0; i < 2; i++) {
      const sx = 2 + Math.floor(rng() * Math.max(1, cols - 4));
      const sy = 2 + Math.floor(rng() * Math.max(1, rows - 5));
      addTile(sx, sy, i === 0 ? 'spike_trap' : 'high_ground');
    }
  } else {
    const shadowPool: TerrainType[] = ['web', 'poison_mist', 'shadow_veil', 'high_ground'];
    for (let i = 0; i < 3; i++) {
      const sx = 2 + Math.floor(rng() * Math.max(1, cols - 4));
      const sy = 2 + Math.floor(rng() * Math.max(1, rows - 5));
      placeOrganicCluster(sx, sy, shadowPool[i % shadowPool.length], 2);
    }
  }

  return { biome, terrain };
}

export interface GeneratedStoryBeatDraft {
  title: string;
  narration: string;
  dmSecret: string;
  xpReward: number;
  biome: string;
  terrainPrompt: string;
}

const THEME_BEAT_TEMPLATES: Record<string, { title: string; narration: string; secret: string; prompt: string }> = {
  forest: {
    title: 'Ambush in the Whispering Canopy',
    narration: 'Dense emerald foliage closes in around moss-covered boulders and ancient roots. Shadows shift between the trunks as Tower predators circle the clearing.',
    secret: 'Perception DC 13 spots tripwires strung between the northern trees; boulders grant half-cover.',
    prompt: 'dense forest clearing with ancient trees, moss boulders, and scattered rocks',
  },
  feywild: {
    title: 'Trial of the Enchanted Glade',
    narration: 'Luminous blossoms drift over a crystal-lined brook while gnarled feywood trees hum with wild magic. Every step echoes with alluring, treacherous whispers.',
    secret: 'Arcana/INT DC 14 reveals an illusionary path across the stream; glowing crystals pulse with wild mana.',
    prompt: 'enchanted feywild glade with glowing crystals, trees, boulders, and a winding stream',
  },
  desert: {
    title: 'Crossfire at the Sunbaked Dunes',
    narration: 'Blistering winds whip golden sand around jagged sandstone boulders and buried ruins. Heat shimmer hides whatever stalks behind the rocks.',
    secret: 'Survival DC 13 uncovers a buried supply cache near the central boulder cluster.',
    prompt: 'arid desert canyon with sandstone boulders, jagged rocks, and ancient pillars',
  },
  frost: {
    title: 'Crossing the Frozen Glacier',
    narration: 'Razor-sharp ice spires jut from slick frostbound stone as freezing gales howl across the pass. Frost-rimed boulders offer the only shelter from the storm.',
    secret: 'AGI save DC 13 on rapid sprints near ice spires or slip 1 space.',
    prompt: 'frozen glacier pass with jagged ice spires, frost boulders, and rocks',
  },
  red_gate: {
    title: 'Trapped Inside the Red Gate',
    narration: 'Crimson light bleeds through a snow-choked forest sealed off from the outside world. Frozen pines and towering ice shards box in the hunting ground.',
    secret: 'Gate Boss lurks behind the northern ice ridge; defeating it shatters the Red Gate seal.',
    prompt: 'red gate frozen snowfield with pine trees, jagged ice shards, and boulders',
  },
  shinsu_sea: {
    title: 'Surge of the Shinsu Sea',
    narration: 'Dense aquatic Shinsu swirls around radiant mana crystals and submerged stone pillars. Stepping stones bridge the roaring currents across the arena.',
    secret: 'High Shinsu pressure slows unadapted climbers near water; crystals amplify Wind/Water spells.',
    prompt: 'shinsu sea arena with glowing mana crystals, stone pillars, and rushing water channels',
  },
  demon_castle: {
    title: 'Siege of the 100F Demon Spire',
    narration: 'Molten magma fissures split the obsidian floor between scorched citadel pillars. Ash rains from the vaulted ceiling as demonic sentries emerge.',
    secret: 'Lava fissures deal 1d6 Fire damage if knocked onto an adjacent tile; pillars block ranged lines.',
    prompt: 'demon castle spire with molten lava fissures, obsidian pillars, and boulders',
  },
  double_dungeon: {
    title: 'Commandments of Cartenon Temple',
    narration: 'Colossal carved pillars tower over a silent stone sanctum lit by eerie blue crystals. Ancient runes flare along the walls as the temple doors slam shut.',
    secret: 'Observe the central altar or pillars (PER DC 14) to spot the hidden safe zone before the statues awaken.',
    prompt: 'ancient temple sanctum with towering stone pillars, blue crystals, and boulders',
  },
  underdark: {
    title: 'Echoes of the Fungal Abyss',
    narration: 'Bioluminescent crystal clusters cast violet light across jagged cavern boulders. Deep chasms echo with the skittering of subterranean horrors.',
    secret: 'Darkvision or Torchbearer reveals ambushers perched behind the crystal formations.',
    prompt: 'underdark cavern with glowing crystal clusters, boulders, and jagged rocks',
  },
  nine_hells: {
    title: 'Pact of the Avernus Crucible',
    narration: 'Rivers of hellfire carve through blackened iron pillars and brimstone boulders. The air tastes of sulfur and broken oaths.',
    secret: 'Devils gain +1 Attack Hit near lava vents unless lured toward the central pillars.',
    prompt: 'avernus battlefield with lava vents, iron pillars, and brimstone boulders',
  },
};

export function generateThemedStoryBeat(floorNum: number, themeId: string): GeneratedStoryBeatDraft {
  const fl = Math.max(1, Math.trunc(Number(floorNum || 1)));
  const cleanTheme = String(themeId || 'forest').trim() || 'forest';
  const label = getFloorThemeLabel(cleanTheme);
  const tpl = THEME_BEAT_TEMPLATES[cleanTheme];
  const xpReward = 60 + fl * 40;

  if (tpl) {
    return {
      title: `${fl}F • ${tpl.title}`,
      narration: tpl.narration,
      dmSecret: tpl.secret,
      xpReward,
      biome: cleanTheme,
      terrainPrompt: tpl.prompt,
    };
  }

  return {
    title: `${fl}F • Trial of ${label.split(' (')[0]}`,
    narration: `Climbers step onto Floor ${fl}F (${label}). Obstacles and treacherous terrain shape the battlefield ahead as hostile forces close in.`,
    dmSecret: `Floor ${fl}F hazard (DC ${11 + Math.min(8, fl)}): Watch for ambushers using the terrain for cover.`,
    xpReward,
    biome: cleanTheme,
    terrainPrompt: `${label.toLowerCase()} arena with boulders, rocks, and obstacles`,
  };
}

export function computeReachableMoveCells(params: {
  startX: number;
  startY: number;
  maxSpaces: number;
  cols: number;
  rows: number;
  terrain?: Array<{ x: number; y: number; type?: string }>;
}): {
  cells: Array<{ x: number; y: number; dist: number }>;
  distByKey: Map<string, number>;
} {
  const { startX, startY, maxSpaces, cols, rows, terrain = [] } = params;
  const maxDist = Math.max(0, Math.trunc(Number(maxSpaces) || 0));
  const cellCostByKey = new Map<string, number>();
  for (const t of terrain) {
    const key = `${t.x},${t.y}`;
    const cost = getTerrainMoveCost(t);
    const prev = cellCostByKey.get(key) ?? 1;
    if (cost > prev) cellCostByKey.set(key, cost);
  }

  const cells: Array<{ x: number; y: number; dist: number }> = [];
  const distByKey = new Map<string, number>();

  if (maxDist <= 0 || startX < 0 || startX >= cols || startY < 0 || startY >= rows) {
    return { cells, distByKey };
  }

  const startKey = `${startX},${startY}`;
  const bestDist = new Map<string, number>([[startKey, 0]]);
  const queue: Array<{ x: number; y: number; dist: number }> = [{ x: startX, y: startY, dist: 0 }];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].dist < queue[minIdx].dist) minIdx = i;
    }
    const cur = queue.splice(minIdx, 1)[0];
    if (cur.dist > (bestDist.get(`${cur.x},${cur.y}`) ?? Infinity)) continue;
    if (cur.dist >= maxDist) continue;

    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const key = `${nx},${ny}`;
      const stepCost = cellCostByKey.get(key) ?? 1;
      if (!Number.isFinite(stepCost)) continue;
      const nextDist = cur.dist + stepCost;
      if (nextDist > maxDist) continue;
      const prevBest = bestDist.get(key);
      if (prevBest !== undefined && nextDist >= prevBest) continue;
      bestDist.set(key, nextDist);
      distByKey.set(key, nextDist);
      queue.push({ x: nx, y: ny, dist: nextDist });
    }
  }

  for (const [key, d] of distByKey.entries()) {
    const [xs, ys] = key.split(',');
    cells.push({ x: Number(xs), y: Number(ys), dist: d });
  }

  return { cells, distByKey };
}
