import { BALANCE } from './balance';
import { isTerrainImpassable } from './terrain';
import { inferMonsterIconId, isBossToken, type TokenIconId } from './tokenIcons';
import type {
  ActiveFamiliar,
  BeatArena,
  CompanionStatBlock,
  FamiliarTemplate,
  InventoryItem,
  Monster,
  PetEvolutionStage,
  PetTemplate,
  PlayerPet,
  Spell,
  SpellElement,
  TreatTemplate,
} from './types';

export function getMaxActivePets(characterLevel: number): number {
  const lv = Math.max(1, Math.floor(Number(characterLevel || 1)));
  return lv >= 10 ? 2 : 1;
}

export function getMaxActiveFamiliars(levelOrFloor: number): number {
  const lv = Math.max(1, Math.floor(Number(levelOrFloor || 1)));
  return lv >= 10 ? 2 : 1;
}

export function getPetXpToNext(level: number): number {
  const lv = Math.max(1, Math.floor(Number(level || 1)));
  return BALANCE.xp.base + (lv - 1) * BALANCE.xp.perLevel;
}

export function getIntimacyXpToNext(intimacyLevel: number): number {
  const lv = Math.max(1, Math.floor(Number(intimacyLevel || 1)));
  return 60 + (lv - 1) * 45;
}

export function computeTameDc(monsterFloor: number): number {
  const fl = Math.max(1, Math.floor(Number(monsterFloor || 1)));
  return 10 + Math.floor(fl / 2);
}

export function isMonsterTamable(monster: {
  name: string;
  iconId?: string;
  category?: string;
  tamable?: boolean;
}): boolean {
  if (typeof monster.tamable === 'boolean') return monster.tamable;
  return !isBossToken(monster.name, monster.iconId, monster.category);
}

export const DEFAULT_TREAT_CATALOG: TreatTemplate[] = [
  {
    id: 'treat-tower-jerky',
    name: 'Tower Jerky',
    tier: 'Common',
    priceGold: 15,
    treatIntimacyXp: 35,
    treatTameBonus: 1,
    treatHealHp: 6,
    notes: 'Savory smoked rations beloved by Tower beasts. (+35 Intimacy, +1 Tame, +6 HP)',
  },
  {
    id: 'treat-honeyed-biscuit',
    name: 'Honeyed Fang Biscuit',
    tier: 'Uncommon',
    priceGold: 35,
    treatIntimacyXp: 70,
    treatTameBonus: 2,
    treatHealHp: 12,
    notes: 'Glazed with Floor 1 wildflower nectar. (+70 Intimacy, +2 Tame, +12 HP)',
  },
  {
    id: 'treat-spirit-berry-tart',
    name: 'Spirit Berry Tart',
    tier: 'Rare',
    priceGold: 75,
    treatIntimacyXp: 120,
    treatTameBonus: 4,
    treatHealHp: 20,
    notes: 'Mana-infused pastry that calms fierce monsters. (+120 Intimacy, +4 Tame, +20 HP)',
  },
  {
    id: 'treat-wyrm-marrow-chew',
    name: 'Wyrm-Marrow Chew',
    tier: 'Epic',
    priceGold: 150,
    treatIntimacyXp: 200,
    treatTameBonus: 6,
    treatHealHp: 35,
    notes: 'Dense draconic delicacy that deepens companion bonds. (+200 Intimacy, +6 Tame, +35 HP)',
  },
  {
    id: 'treat-celestial-nectar',
    name: 'Celestial Nectar Drop',
    tier: 'Legendary',
    priceGold: 300,
    treatIntimacyXp: 350,
    treatTameBonus: 8,
    treatHealHp: 60,
    notes: 'Radiant Spire dew prized by Sovereign beasts. (+350 Intimacy, +8 Tame, +60 HP)',
  },
];

export function buildTreatInventoryItem(treat: TreatTemplate, qty = 1): InventoryItem {
  return {
    id: treat.id,
    name: treat.name,
    category: 'treat',
    tier: treat.tier,
    qty: Math.max(1, Math.floor(Number(qty || 1))),
    treatIntimacyXp: treat.treatIntimacyXp,
    treatTameBonus: treat.treatTameBonus,
    treatHealHp: treat.treatHealHp,
    notes: treat.notes,
  };
}

function makeCompanionSpell(spec: {
  id: string;
  name: string;
  element: SpellElement;
  mpCost: number;
  damageDice: string;
  rangeSpaces: number;
  areaText: string;
  explanation: string;
  attackArea?: Spell['attackArea'];
  healFormula?: string;
  effectSpec?: Spell['effectSpec'];
  spellCategory?: 'damage' | 'utility';
}): Spell {
  return {
    id: spec.id,
    name: spec.name,
    element: spec.element,
    mpCost: spec.mpCost,
    damageDice: spec.damageDice,
    damageType: spec.element,
    rangeSpaces: spec.rangeSpaces,
    areaText: spec.areaText,
    attackArea: spec.attackArea,
    healFormula: spec.healFormula,
    effectSpec: spec.effectSpec ?? null,
    spellCategory: spec.spellCategory ?? (spec.damageDice === '0' ? 'utility' : 'damage'),
    scalesWithLevel: true,
    actionType: 'Action',
    explanation: spec.explanation,
  };
}

export const DEFAULT_PET_CATALOG: PetTemplate[] = [
  {
    id: 'pet-ember-pup',
    speciesName: 'Ember Pup',
    element: 'Fire',
    iconId: 'beast',
    description: 'Loyal flame-maned hound that rushes down foes with scorching fangs.',
    baseHp: 22,
    baseMp: 14,
    baseAc: 12,
    baseDr: 1,
    speedSpaces: 5,
    rangeSpaces: 1,
    baseStats: { STR: 12, AGI: 13, VIT: 11, INT: 10, PER: 11, LUCK: 10 },
    damageDice: '1d6+2',
    damageType: 'Fire',
    evolutions: [
      {
        stage: 0,
        stageTitle: 'Base',
        formName: 'Ember Pup',
        iconId: 'beast',
        minLevel: 1,
        minIntimacy: 1,
        statMultiplier: 1,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-cinder-nip',
          name: 'Cinder Snap',
          element: 'Fire',
          mpCost: 4,
          damageDice: '1d6+2',
          rangeSpaces: 2,
          areaText: 'Single Target (2 Spaces • Burn)',
          effectSpec: { kind: 'burn', potency: 2, duration: 2, target: 'enemy' },
          explanation: 'Spits a focused ember spark that scorches a nearby foe.',
        }),
      },
      {
        stage: 1,
        stageTitle: 'Awakened',
        formName: 'Cinderfang Hound',
        iconId: 'beast',
        minLevel: 10,
        minIntimacy: 3,
        statMultiplier: 1.25,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-flame-pounce',
          name: 'Flame Pounce',
          element: 'Fire',
          mpCost: 6,
          damageDice: '2d6+3',
          rangeSpaces: 3,
          areaText: 'Cleave 3 (Fire)',
          attackArea: 'cleave_3',
          explanation: 'Blazing lunge that sweeps across adjacent enemies.',
        }),
      },
      {
        stage: 2,
        stageTitle: 'Sovereign',
        formName: 'Solaris Fenrir',
        iconId: 'dragon',
        minLevel: 35,
        minIntimacy: 6,
        statMultiplier: 1.55,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-solar-howl',
          name: 'Solaris Nova',
          element: 'Fire',
          mpCost: 10,
          damageDice: '3d8+5',
          rangeSpaces: 4,
          areaText: 'Around 2 (Fire • Burn)',
          attackArea: 'around_2',
          effectSpec: { kind: 'burn', potency: 4, duration: 2, target: 'enemy' },
          explanation: 'Unleashes a ring of sovereign wildfire around the battlefield.',
        }),
      },
    ],
  },
  {
    id: 'pet-moss-tortoise',
    speciesName: 'Mossback Tortoise',
    element: 'Earth',
    iconId: 'golem',
    description: 'Sturdy armored guardian that intercepts blows and bolsters allies.',
    baseHp: 28,
    baseMp: 14,
    baseAc: 14,
    baseDr: 2,
    speedSpaces: 4,
    rangeSpaces: 1,
    baseStats: { STR: 12, AGI: 8, VIT: 14, INT: 10, PER: 10, LUCK: 10 },
    damageDice: '1d6+2',
    damageType: 'Bludgeoning',
    evolutions: [
      {
        stage: 0,
        stageTitle: 'Base',
        formName: 'Mossback Tortoise',
        iconId: 'golem',
        minLevel: 1,
        minIntimacy: 1,
        statMultiplier: 1,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-shell-ward',
          name: 'Shell Ward',
          element: 'Earth',
          mpCost: 4,
          damageDice: '0',
          rangeSpaces: 3,
          areaText: 'Ally Shield (+2 AC/DR)',
          effectSpec: { kind: 'shield', potency: 2, duration: 2, target: 'ally' },
          spellCategory: 'utility',
          explanation: 'Projects a mossy stone ward onto an ally.',
        }),
      },
      {
        stage: 1,
        stageTitle: 'Awakened',
        formName: 'Bastion Terrapin',
        iconId: 'golem',
        minLevel: 10,
        minIntimacy: 3,
        statMultiplier: 1.25,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-quake-stomp',
          name: 'Quake Stomp',
          element: 'Earth',
          mpCost: 6,
          damageDice: '2d6+2',
          rangeSpaces: 1,
          areaText: 'Around 1 (Earth • Slow)',
          attackArea: 'around_1',
          effectSpec: { kind: 'slow', potency: 2, duration: 2, target: 'enemy' },
          explanation: 'Slams the ground to rattle nearby foes and slow their advance.',
        }),
      },
      {
        stage: 2,
        stageTitle: 'Sovereign',
        formName: 'Worldshell Behemoth',
        iconId: 'golem',
        minLevel: 35,
        minIntimacy: 6,
        statMultiplier: 1.55,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-aegis-fortress',
          name: 'Fortress of Earth',
          element: 'Earth',
          mpCost: 10,
          damageDice: '0',
          rangeSpaces: 4,
          areaText: 'All Allies (+4 Shield)',
          effectSpec: { kind: 'shield', potency: 4, duration: 3, target: 'all_allies' },
          spellCategory: 'utility',
          explanation: 'Raises crystalline earth ramparts around the entire party.',
        }),
      },
    ],
  },
  {
    id: 'pet-zephyr-lynx',
    speciesName: 'Zephyr Lynx',
    element: 'Wind',
    iconId: 'beast',
    description: 'Swift gale-stepping feline that darts across the arena.',
    baseHp: 20,
    baseMp: 16,
    baseAc: 13,
    baseDr: 1,
    speedSpaces: 6,
    rangeSpaces: 2,
    baseStats: { STR: 10, AGI: 14, VIT: 10, INT: 11, PER: 13, LUCK: 12 },
    damageDice: '1d6+2',
    damageType: 'Wind',
    evolutions: [
      {
        stage: 0,
        stageTitle: 'Base',
        formName: 'Zephyr Lynx',
        iconId: 'beast',
        minLevel: 1,
        minIntimacy: 1,
        statMultiplier: 1,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-gale-claw',
          name: 'Gale Claw',
          element: 'Wind',
          mpCost: 4,
          damageDice: '1d8+1',
          rangeSpaces: 3,
          areaText: 'Single Target (3 Spaces)',
          explanation: 'Slashes the air to send a cutting crescent of wind.',
        }),
      },
      {
        stage: 1,
        stageTitle: 'Awakened',
        formName: 'Tempest Caracal',
        iconId: 'beast',
        minLevel: 10,
        minIntimacy: 3,
        statMultiplier: 1.25,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-tailwind-rush',
          name: 'Tailwind Rush',
          element: 'Wind',
          mpCost: 5,
          damageDice: '0',
          rangeSpaces: 3,
          areaText: 'Ally Haste (+2 Move)',
          effectSpec: { kind: 'haste', potency: 2, duration: 2, target: 'ally' },
          spellCategory: 'utility',
          explanation: 'Surrounds an ally in rushing winds for extra movement.',
        }),
      },
      {
        stage: 2,
        stageTitle: 'Sovereign',
        formName: 'Stormcrown Chimera',
        iconId: 'dragon',
        minLevel: 35,
        minIntimacy: 6,
        statMultiplier: 1.55,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-cyclone-lance',
          name: 'Cyclone Lance',
          element: 'Wind',
          mpCost: 9,
          damageDice: '3d8+4',
          rangeSpaces: 5,
          areaText: 'Line 3 (Wind)',
          attackArea: 'line_3',
          explanation: 'Pierces a line of enemies with a roaring vortex lance.',
        }),
      },
    ],
  },
  {
    id: 'pet-tide-otter',
    speciesName: 'Shinsu Otter',
    element: 'Water',
    iconId: 'slime',
    description: 'Playful water spirit that mends wounds and chills enemies.',
    baseHp: 21,
    baseMp: 18,
    baseAc: 12,
    baseDr: 1,
    speedSpaces: 5,
    rangeSpaces: 3,
    baseStats: { STR: 9, AGI: 12, VIT: 11, INT: 14, PER: 11, LUCK: 11 },
    damageDice: '1d6+1',
    damageType: 'Water',
    evolutions: [
      {
        stage: 0,
        stageTitle: 'Base',
        formName: 'Shinsu Otter',
        iconId: 'slime',
        minLevel: 1,
        minIntimacy: 1,
        statMultiplier: 1,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-soothing-mist',
          name: 'Soothing Mist',
          element: 'Water',
          mpCost: 5,
          damageDice: '0',
          rangeSpaces: 3,
          areaText: 'Single Ally Heal (1d6+2)',
          healFormula: '1d6+2',
          spellCategory: 'utility',
          explanation: 'Sprays revitalizing Shinsu mist to mend an ally.',
        }),
      },
      {
        stage: 1,
        stageTitle: 'Awakened',
        formName: 'Glacier Kelpie',
        iconId: 'serpent',
        minLevel: 10,
        minIntimacy: 3,
        statMultiplier: 1.25,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-frost-surge',
          name: 'Frost Surge',
          element: 'Water',
          mpCost: 6,
          damageDice: '2d6+3',
          rangeSpaces: 4,
          areaText: 'Single Target (4 Spaces • Slow)',
          effectSpec: { kind: 'slow', potency: 2, duration: 2, target: 'enemy' },
          explanation: 'Hurls a freezing torrent that chills and slows its target.',
        }),
      },
      {
        stage: 2,
        stageTitle: 'Sovereign',
        formName: 'Abyssal Leviathan',
        iconId: 'serpent',
        minLevel: 35,
        minIntimacy: 6,
        statMultiplier: 1.55,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-tidal-sanctuary',
          name: 'Tidal Sanctuary',
          element: 'Water',
          mpCost: 10,
          damageDice: '0',
          rangeSpaces: 4,
          areaText: 'All Allies Heal (2d8+4 + Regen)',
          healFormula: '2d8+4',
          effectSpec: { kind: 'regen', potency: 3, duration: 2, target: 'all_allies' },
          spellCategory: 'utility',
          explanation: 'Washes over the party with healing astral waters.',
        }),
      },
    ],
  },
  {
    id: 'pet-lumen-fawn',
    speciesName: 'Lumen Fawn',
    element: 'Light',
    iconId: 'beast',
    description: 'Radiant starlight companion bringing healing and holy precision.',
    baseHp: 21,
    baseMp: 18,
    baseAc: 12,
    baseDr: 1,
    speedSpaces: 5,
    rangeSpaces: 3,
    baseStats: { STR: 9, AGI: 12, VIT: 11, INT: 13, PER: 12, LUCK: 13 },
    damageDice: '1d6+1',
    damageType: 'Light',
    evolutions: [
      {
        stage: 0,
        stageTitle: 'Base',
        formName: 'Lumen Fawn',
        iconId: 'beast',
        minLevel: 1,
        minIntimacy: 1,
        statMultiplier: 1,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-starlight-mend',
          name: 'Starlight Mend',
          element: 'Light',
          mpCost: 5,
          damageDice: '0',
          rangeSpaces: 4,
          areaText: 'Ally Heal (1d6+2)',
          healFormula: '1d6+2',
          spellCategory: 'utility',
          explanation: 'Bathes an injured ally in gentle Tower light.',
        }),
      },
      {
        stage: 1,
        stageTitle: 'Awakened',
        formName: 'Dawnstride Stag',
        iconId: 'beast',
        minLevel: 10,
        minIntimacy: 3,
        statMultiplier: 1.25,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-radiant-lance',
          name: 'Radiant Antler Ray',
          element: 'Light',
          mpCost: 6,
          damageDice: '2d6+3',
          rangeSpaces: 4,
          areaText: 'Single Target (4 Spaces)',
          explanation: 'Fires a piercing beam of golden dawnlight.',
        }),
      },
      {
        stage: 2,
        stageTitle: 'Sovereign',
        formName: 'Celestial Seraph-Stag',
        iconId: 'boss',
        minLevel: 35,
        minIntimacy: 6,
        statMultiplier: 1.55,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-halo-blessing',
          name: 'Halo of Dawn',
          element: 'Light',
          mpCost: 10,
          damageDice: '0',
          rangeSpaces: 5,
          areaText: 'All Allies (Heal 2d8+5 + Empower)',
          healFormula: '2d8+5',
          effectSpec: { kind: 'empower', potency: 3, duration: 2, target: 'all_allies' },
          spellCategory: 'utility',
          explanation: 'Calls down sovereign radiance to mend and empower all allies.',
        }),
      },
    ],
  },
  {
    id: 'pet-umbra-kit',
    speciesName: 'Umbra Fox',
    element: 'Dark',
    iconId: 'undead',
    description: 'Cunning shadow-tailed fox that weakens foes and strikes from range.',
    baseHp: 20,
    baseMp: 16,
    baseAc: 13,
    baseDr: 1,
    speedSpaces: 5,
    rangeSpaces: 3,
    baseStats: { STR: 10, AGI: 13, VIT: 10, INT: 13, PER: 12, LUCK: 12 },
    damageDice: '1d6+2',
    damageType: 'Dark',
    evolutions: [
      {
        stage: 0,
        stageTitle: 'Base',
        formName: 'Umbra Fox',
        iconId: 'undead',
        minLevel: 1,
        minIntimacy: 1,
        statMultiplier: 1,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-dusk-bolt',
          name: 'Dusk Bolt',
          element: 'Dark',
          mpCost: 4,
          damageDice: '1d6+2',
          rangeSpaces: 4,
          areaText: 'Single Target (4 Spaces • Weaken)',
          effectSpec: { kind: 'weaken', potency: 2, duration: 2, target: 'enemy' },
          explanation: 'Launches an inky bolt that saps enemy strength.',
        }),
      },
      {
        stage: 1,
        stageTitle: 'Awakened',
        formName: 'Nightveil Kitsune',
        iconId: 'undead',
        minLevel: 10,
        minIntimacy: 3,
        statMultiplier: 1.25,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-abyss-shred',
          name: 'Abyssal Shred',
          element: 'Dark',
          mpCost: 6,
          damageDice: '2d6+3',
          rangeSpaces: 4,
          areaText: 'Single Target (Armor Break)',
          effectSpec: { kind: 'armor_break', potency: 2, duration: 2, target: 'enemy' },
          explanation: 'Rends enemy defenses with condensed shadow flames.',
        }),
      },
      {
        stage: 2,
        stageTitle: 'Sovereign',
        formName: 'Eclipse Nine-Tail',
        iconId: 'demon',
        minLevel: 35,
        minIntimacy: 6,
        statMultiplier: 1.55,
        unlockedSpell: makeCompanionSpell({
          id: 'pet-sp-eclipse-dominion',
          name: 'Eclipse Dominion',
          element: 'Dark',
          mpCost: 10,
          damageDice: '3d8+5',
          rangeSpaces: 5,
          areaText: 'Ranged AoE (Dark • Weaken)',
          attackArea: 'ranged_aoe',
          effectSpec: { kind: 'weaken', potency: 4, duration: 2, target: 'enemy' },
          explanation: 'Engulfs a cluster of foes in sovereign eclipse fire.',
        }),
      },
    ],
  },
];

export const DEFAULT_FAMILIAR_CATALOG: FamiliarTemplate[] = [
  // 6 Elemental Player Familiars
  {
    id: 'fam-ember-sprite',
    name: 'Ember Sprite',
    element: 'Fire',
    iconId: 'slime',
    defaultFaction: 'ally',
    description: 'Volatile flame spirit that peppers enemies with burning bolts.',
    baseHp: 16,
    baseMp: 12,
    baseAc: 12,
    baseDr: 0,
    speedSpaces: 5,
    rangeSpaces: 3,
    baseStats: { STR: 8, AGI: 13, VIT: 10, INT: 13, PER: 11, LUCK: 10 },
    damageDice: '1d6+1',
    damageType: 'Fire',
    defaultDurationRounds: 4,
    spells: [
      makeCompanionSpell({
        id: 'fam-sp-spark',
        name: 'Sprite Flare',
        element: 'Fire',
        mpCost: 4,
        damageDice: '1d8+1',
        rangeSpaces: 4,
        areaText: 'Single Target (4 Spaces • Burn)',
        effectSpec: { kind: 'burn', potency: 2, duration: 2, target: 'enemy' },
        explanation: 'Ignites a foe with a concentrated flare.',
      }),
    ],
  },
  {
    id: 'fam-stone-golem',
    name: 'Stone Golem',
    element: 'Earth',
    iconId: 'golem',
    defaultFaction: 'ally',
    description: 'Sturdy earthen sentinel summoned to hold chokepoints and absorb hits.',
    baseHp: 24,
    baseMp: 8,
    baseAc: 14,
    baseDr: 2,
    speedSpaces: 3,
    rangeSpaces: 1,
    baseStats: { STR: 13, AGI: 8, VIT: 14, INT: 8, PER: 9, LUCK: 8 },
    damageDice: '1d8+2',
    damageType: 'Bludgeoning',
    defaultDurationRounds: 4,
    spells: [
      makeCompanionSpell({
        id: 'fam-sp-slam',
        name: 'Tremor Slam',
        element: 'Earth',
        mpCost: 4,
        damageDice: '1d8+2',
        rangeSpaces: 1,
        areaText: 'Around 1 (Earth)',
        attackArea: 'around_1',
        explanation: 'Slams the stone floor, damaging adjacent enemies.',
      }),
    ],
  },
  {
    id: 'fam-gale-hawk',
    name: 'Gale Hawk',
    element: 'Wind',
    iconId: 'beast',
    defaultFaction: 'ally',
    description: 'High-speed wind raptor that strikes exposed targets from afar.',
    baseHp: 15,
    baseMp: 10,
    baseAc: 13,
    baseDr: 0,
    speedSpaces: 6,
    rangeSpaces: 2,
    baseStats: { STR: 10, AGI: 15, VIT: 9, INT: 10, PER: 14, LUCK: 11 },
    damageDice: '1d6+2',
    damageType: 'Wind',
    defaultDurationRounds: 4,
    spells: [
      makeCompanionSpell({
        id: 'fam-sp-dive',
        name: 'Gale Dive',
        element: 'Wind',
        mpCost: 4,
        damageDice: '1d8+2',
        rangeSpaces: 3,
        areaText: 'Single Target (3 Spaces)',
        explanation: 'Swoops through the air with razor-sharp wind currents.',
      }),
    ],
  },
  {
    id: 'fam-frost-owl',
    name: 'Frost Owl',
    element: 'Water',
    iconId: 'slime',
    defaultFaction: 'ally',
    description: 'Crystalline water familiar that chills foes and slows their movement.',
    baseHp: 16,
    baseMp: 14,
    baseAc: 12,
    baseDr: 1,
    speedSpaces: 5,
    rangeSpaces: 4,
    baseStats: { STR: 8, AGI: 12, VIT: 10, INT: 14, PER: 12, LUCK: 10 },
    damageDice: '1d6+1',
    damageType: 'Water',
    defaultDurationRounds: 4,
    spells: [
      makeCompanionSpell({
        id: 'fam-sp-chill',
        name: 'Glacial Feather',
        element: 'Water',
        mpCost: 4,
        damageDice: '1d6+2',
        rangeSpaces: 4,
        areaText: 'Single Target (4 Spaces • Slow)',
        effectSpec: { kind: 'slow', potency: 2, duration: 2, target: 'enemy' },
        explanation: 'Launches an icy plume that slows the target.',
      }),
    ],
  },
  {
    id: 'fam-radiant-wisp',
    name: 'Radiant Wisp',
    element: 'Light',
    iconId: 'slime',
    defaultFaction: 'ally',
    description: 'Luminous support orb that mends allies and sears shadow foes.',
    baseHp: 15,
    baseMp: 14,
    baseAc: 12,
    baseDr: 0,
    speedSpaces: 5,
    rangeSpaces: 3,
    baseStats: { STR: 7, AGI: 12, VIT: 10, INT: 14, PER: 11, LUCK: 12 },
    damageDice: '1d6',
    damageType: 'Light',
    defaultDurationRounds: 4,
    spells: [
      makeCompanionSpell({
        id: 'fam-sp-wisp-heal',
        name: 'Lumen Pulse',
        element: 'Light',
        mpCost: 4,
        damageDice: '0',
        rangeSpaces: 3,
        areaText: 'Ally Heal (1d6+2)',
        healFormula: '1d6+2',
        spellCategory: 'utility',
        explanation: 'Restores HP to a nearby Adventurer or ally companion.',
      }),
    ],
  },
  {
    id: 'fam-shadow-hound',
    name: 'Shadow Hound',
    element: 'Dark',
    iconId: 'undead',
    defaultFaction: 'ally',
    description: 'Umbral hunter that flanks enemies and shreds armor.',
    baseHp: 18,
    baseMp: 10,
    baseAc: 13,
    baseDr: 1,
    speedSpaces: 6,
    rangeSpaces: 1,
    baseStats: { STR: 12, AGI: 14, VIT: 10, INT: 10, PER: 12, LUCK: 10 },
    damageDice: '1d8+1',
    damageType: 'Dark',
    defaultDurationRounds: 4,
    spells: [
      makeCompanionSpell({
        id: 'fam-sp-rend',
        name: 'Shadow Rend',
        element: 'Dark',
        mpCost: 4,
        damageDice: '1d6+2',
        rangeSpaces: 1,
        areaText: 'Melee (Armor Break)',
        effectSpec: { kind: 'armor_break', potency: 2, duration: 2, target: 'enemy' },
        explanation: 'Bites through enemy guards, lowering AC/DR.',
      }),
    ],
  },
  // 4 Enemy Monster Summons
  {
    id: 'fam-bone-imp',
    name: 'Bone Imp',
    element: 'Dark',
    iconId: 'undead',
    defaultFaction: 'enemy',
    description: 'Chattering skeletal imp conjured by dark casters and floor bosses.',
    baseHp: 14,
    baseMp: 8,
    baseAc: 12,
    baseDr: 0,
    speedSpaces: 5,
    rangeSpaces: 2,
    baseStats: { STR: 10, AGI: 13, VIT: 9, INT: 10, PER: 10, LUCK: 9 },
    damageDice: '1d6+1',
    damageType: 'Dark',
    defaultDurationRounds: 3,
    spells: [],
  },
  {
    id: 'fam-corrupted-shade',
    name: 'Corrupted Shade',
    element: 'Dark',
    iconId: 'undead',
    defaultFaction: 'enemy',
    description: 'Drifting abyssal phantom that weakens Adventurers from mid-range.',
    baseHp: 16,
    baseMp: 10,
    baseAc: 12,
    baseDr: 1,
    speedSpaces: 5,
    rangeSpaces: 3,
    baseStats: { STR: 9, AGI: 12, VIT: 10, INT: 12, PER: 11, LUCK: 9 },
    damageDice: '1d6+2',
    damageType: 'Dark',
    defaultDurationRounds: 4,
    spells: [
      makeCompanionSpell({
        id: 'fam-sp-shade-hex',
        name: 'Dread Bolt',
        element: 'Dark',
        mpCost: 4,
        damageDice: '1d6+1',
        rangeSpaces: 3,
        areaText: 'Single Target (3 Spaces • Weaken)',
        effectSpec: { kind: 'weaken', potency: 1, duration: 2, target: 'enemy' },
        explanation: 'Saps a target with chilling shadow energy.',
      }),
    ],
  },
  {
    id: 'fam-venom-spiderling',
    name: 'Venom Spiderling',
    element: 'Earth',
    iconId: 'spider',
    defaultFaction: 'enemy',
    description: 'Skittering broodling summoned in swarms to poison the frontline.',
    baseHp: 13,
    baseMp: 8,
    baseAc: 12,
    baseDr: 0,
    speedSpaces: 6,
    rangeSpaces: 1,
    baseStats: { STR: 10, AGI: 14, VIT: 9, INT: 8, PER: 11, LUCK: 10 },
    damageDice: '1d6+1',
    damageType: 'Poison',
    defaultDurationRounds: 3,
    spells: [],
  },
  {
    id: 'fam-iron-sentinel',
    name: 'Iron Sentinel',
    element: 'Earth',
    iconId: 'golem',
    defaultFaction: 'enemy',
    description: 'Armored construct raised by dungeon guardians to shield their master.',
    baseHp: 22,
    baseMp: 6,
    baseAc: 14,
    baseDr: 2,
    speedSpaces: 3,
    rangeSpaces: 1,
    baseStats: { STR: 13, AGI: 8, VIT: 13, INT: 8, PER: 9, LUCK: 8 },
    damageDice: '1d8+2',
    damageType: 'Bludgeoning',
    defaultDurationRounds: 4,
    spells: [],
  },
];

export function recomputePetStats(pet: PlayerPet, preserveHpRatio = true): PlayerPet {
  const lv = Math.max(1, Math.floor(Number(pet.level || 1)));
  const stageIdx = Math.max(0, Math.min(2, Number(pet.evolutionStage || 0))) as 0 | 1 | 2;
  const stage = pet.evolutions?.[stageIdx] || pet.evolutions?.[0];
  const mult = stage?.statMultiplier || 1;
  const prevMaxHp = Math.max(1, Number(pet.maxHp || 1));
  const prevMaxMp = Math.max(1, Number(pet.maxMp || 1));
  const hpRatio = preserveHpRatio ? Math.max(0, Math.min(1, Number(pet.hp || 0) / prevMaxHp)) : 1;
  const mpRatio = preserveHpRatio ? Math.max(0, Math.min(1, Number(pet.mp || 0) / prevMaxMp)) : 1;

  const lvSteps = lv - 1;
  const scaledStats: CompanionStatBlock = {
    STR: Math.round((pet.baseStats.STR + Math.floor(lvSteps * 0.6)) * mult),
    AGI: Math.round((pet.baseStats.AGI + Math.floor(lvSteps * 0.6)) * mult),
    VIT: Math.round((pet.baseStats.VIT + Math.floor(lvSteps * 0.6)) * mult),
    INT: Math.round((pet.baseStats.INT + Math.floor(lvSteps * 0.6)) * mult),
    PER: Math.round((pet.baseStats.PER + Math.floor(lvSteps * 0.5)) * mult),
    LUCK: Math.round((pet.baseStats.LUCK + Math.floor(lvSteps * 0.5)) * mult),
  };

  const newMaxHp = Math.max(10, Math.round((pet.baseHp + lvSteps * 5) * mult));
  const newMaxMp = Math.max(6, Math.round((pet.baseMp + lvSteps * 3) * mult));
  const newAc = Math.max(10, Math.round((pet.baseAc + Math.floor(lvSteps / 3)) * (1 + (mult - 1) * 0.45)));
  const newDr = Math.max(0, Math.round((pet.baseDr + Math.floor(lvSteps / 5)) * mult));
  const primaryStat = Math.max(scaledStats.STR, scaledStats.AGI, scaledStats.INT);
  const attackBonus = Math.floor((primaryStat - 10) / 2) + Math.floor(lv / 2) + stageIdx;

  pet.stats = scaledStats;
  pet.maxHp = newMaxHp;
  pet.maxMp = newMaxMp;
  pet.ac = newAc;
  pet.dr = newDr;
  pet.attackBonus = attackBonus;
  pet.xpToNext = getPetXpToNext(lv);
  pet.intimacyXpToNext = getIntimacyXpToNext(pet.intimacyLevel);

  if (pet.fainted) {
    pet.hp = 0;
  } else {
    pet.hp = preserveHpRatio ? Math.max(1, Math.min(newMaxHp, Math.round(newMaxHp * hpRatio))) : newMaxHp;
  }
  pet.mp = preserveHpRatio ? Math.max(0, Math.min(newMaxMp, Math.round(newMaxMp * mpRatio))) : newMaxMp;

  // Ensure spells unlocked up to current evolution stage are present
  const existingIds = new Set((pet.spells || []).map((s) => s.id));
  for (const evo of pet.evolutions || []) {
    if (evo.stage <= stageIdx && evo.unlockedSpell && !existingIds.has(evo.unlockedSpell.id)) {
      pet.spells.push({ ...evo.unlockedSpell });
      existingIds.add(evo.unlockedSpell.id);
    }
  }
  return pet;
}

export function createPetFromTemplate(
  template: PetTemplate,
  opts?: { level?: number; name?: string; obtainedFrom?: string },
): PlayerPet {
  const level = Math.max(1, Math.floor(Number(opts?.level || 1)));
  const evolutions = (template.evolutions || []).map((e) => ({
    ...e,
    ...(e.unlockedSpell ? { unlockedSpell: { ...e.unlockedSpell } } : {}),
  }));
  const starterSpell = evolutions[0]?.unlockedSpell ? [{ ...evolutions[0].unlockedSpell }] : [];
  const pet: PlayerPet = {
    id: `pet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    templateId: template.id,
    name: String(opts?.name || template.speciesName).trim() || template.speciesName,
    speciesName: template.speciesName,
    element: template.element,
    iconId: template.iconId,
    obtainedFrom: opts?.obtainedFrom || 'Tower Bond',
    level,
    xp: 0,
    xpToNext: getPetXpToNext(level),
    intimacyLevel: 1,
    intimacyXp: 0,
    intimacyXpToNext: getIntimacyXpToNext(1),
    evolutionStage: 0,
    evolutions,
    baseHp: template.baseHp,
    baseMp: template.baseMp,
    baseAc: template.baseAc,
    baseDr: template.baseDr,
    baseStats: { ...template.baseStats },
    hp: template.baseHp,
    maxHp: template.baseHp,
    mp: template.baseMp,
    maxMp: template.baseMp,
    ac: template.baseAc,
    dr: template.baseDr,
    speedSpaces: template.speedSpaces,
    stats: { ...template.baseStats },
    attackBonus: 2,
    damageDice: template.damageDice,
    damageType: template.damageType,
    rangeSpaces: template.rangeSpaces,
    spells: starterSpell,
    fainted: false,
    activeEffects: [],
  };
  return recomputePetStats(pet, false);
}

function inferElementFromMonsterName(name: string): SpellElement {
  const n = String(name || '').toLowerCase();
  if (/fire|flame|ember|lava|pyro|crimson|inferno|magma/.test(n)) return 'Fire';
  if (/water|ice|frost|glacier|shinsu|sea|tide|aqua/.test(n)) return 'Water';
  if (/wind|gale|storm|tempest|hawk|sky|zephyr/.test(n)) return 'Wind';
  if (/light|radiant|holy|dawn|celestial|angel|sun/.test(n)) return 'Light';
  if (/dark|shadow|undead|skeleton|lich|demon|shade|abyss|spider|poison/.test(n)) return 'Dark';
  return 'Earth';
}

export function createPetFromMonster(
  monster: Pick<Monster, 'name' | 'floor' | 'maxHp' | 'ac' | 'dr' | 'rangeSpaces' | 'iconId' | 'damageFormula'>,
  ownerLevel: number,
): PlayerPet {
  const cleanName = String(monster.name || 'Tamed Beast').replace(/\s*#\d+$/, '').trim() || 'Tamed Beast';
  const clampedLevel = Math.max(1, Math.min(Math.max(1, Math.floor(ownerLevel || 1)), Math.max(1, Math.floor(monster.floor || 1))));
  const element = inferElementFromMonsterName(cleanName);
  const iconId: TokenIconId = monster.iconId || inferMonsterIconId(cleanName);
  const baseHp = Math.max(18, Math.min(34, Math.round(Number(monster.maxHp || 24) * 0.75)));
  const baseAc = Math.max(11, Math.min(15, Number(monster.ac || 12)));
  const baseDr = Math.max(0, Math.min(3, Number(monster.dr || 1)));
  const damageDice = String(monster.damageFormula || '1d6+2').trim() || '1d6+2';
  const rangeSpaces = Math.max(1, Math.min(4, Number(monster.rangeSpaces || 1)));

  const template: PetTemplate = {
    id: `tamed-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    speciesName: cleanName,
    element,
    iconId,
    description: `A wild ${cleanName} tamed in the Tower.`,
    baseHp,
    baseMp: 14,
    baseAc,
    baseDr,
    speedSpaces: 5,
    rangeSpaces,
    baseStats: { STR: 12, AGI: 12, VIT: 12, INT: 10, PER: 11, LUCK: 10 },
    damageDice,
    damageType: element,
    evolutions: [
      {
        stage: 0,
        stageTitle: 'Base',
        formName: cleanName,
        iconId,
        minLevel: 1,
        minIntimacy: 1,
        statMultiplier: 1,
        unlockedSpell: makeCompanionSpell({
          id: `tamed-sp-0-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
          name: `${element} Fang`,
          element,
          mpCost: 4,
          damageDice: '1d6+2',
          rangeSpaces: Math.max(2, rangeSpaces),
          areaText: `Single Target (${Math.max(2, rangeSpaces)} Spaces)`,
          explanation: `Channels ${element} mana into a fierce strike.`,
        }),
      },
      {
        stage: 1,
        stageTitle: 'Awakened',
        formName: `Awakened ${cleanName}`,
        iconId,
        minLevel: 10,
        minIntimacy: 3,
        statMultiplier: 1.25,
        unlockedSpell: makeCompanionSpell({
          id: `tamed-sp-1-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
          name: `${element} Surge`,
          element,
          mpCost: 6,
          damageDice: '2d6+3',
          rangeSpaces: Math.max(3, rangeSpaces),
          areaText: 'Cleave 3',
          attackArea: 'cleave_3',
          explanation: `Unleashes an awakened ${element} wave across foes.`,
        }),
      },
      {
        stage: 2,
        stageTitle: 'Sovereign',
        formName: `Sovereign ${cleanName}`,
        iconId: 'dragon',
        minLevel: 35,
        minIntimacy: 6,
        statMultiplier: 1.55,
        unlockedSpell: makeCompanionSpell({
          id: `tamed-sp-2-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
          name: `${element} Sovereign Roar`,
          element,
          mpCost: 10,
          damageDice: '3d8+5',
          rangeSpaces: 4,
          areaText: 'Around 2',
          attackArea: 'around_2',
          explanation: `Sovereign-grade ${element} burst that shakes the arena.`,
        }),
      },
    ],
  };

  return createPetFromTemplate(template, {
    level: clampedLevel,
    name: cleanName,
    obtainedFrom: `Tamed on Floor ${Math.max(1, Number(monster.floor || 1))}`,
  });
}

export function grantPetXp(
  pet: PlayerPet,
  xpAmount: number,
  ownerLevel: number,
): { leveledUp: boolean; levelsGained: number } {
  const gain = Math.max(0, Math.floor(Number(xpAmount || 0)));
  const cap = Math.max(1, Math.floor(Number(ownerLevel || 1)));
  if (gain <= 0) return { leveledUp: false, levelsGained: 0 };

  let levelsGained = 0;
  pet.xp = Math.max(0, Number(pet.xp || 0)) + gain;
  pet.xpToNext = getPetXpToNext(pet.level);

  while (pet.xp >= pet.xpToNext) {
    if (pet.level >= cap) {
      pet.xp = Math.max(0, pet.xpToNext - 1);
      break;
    }
    pet.xp -= pet.xpToNext;
    pet.level += 1;
    levelsGained += 1;
    pet.xpToNext = getPetXpToNext(pet.level);
  }

  if (levelsGained > 0) {
    recomputePetStats(pet, true);
  }
  return { leveledUp: levelsGained > 0, levelsGained };
}

export function grantPetIntimacyXp(
  pet: PlayerPet,
  xpAmount: number,
): { leveledUp: boolean; levelsGained: number } {
  const gain = Math.max(0, Math.floor(Number(xpAmount || 0)));
  if (gain <= 0) return { leveledUp: false, levelsGained: 0 };
  let levelsGained = 0;
  pet.intimacyLevel = Math.max(1, Math.min(10, Number(pet.intimacyLevel || 1)));
  pet.intimacyXp = Math.max(0, Number(pet.intimacyXp || 0)) + gain;
  pet.intimacyXpToNext = getIntimacyXpToNext(pet.intimacyLevel);

  while (pet.intimacyLevel < 10 && pet.intimacyXp >= pet.intimacyXpToNext) {
    pet.intimacyXp -= pet.intimacyXpToNext;
    pet.intimacyLevel += 1;
    levelsGained += 1;
    pet.intimacyXpToNext = getIntimacyXpToNext(pet.intimacyLevel);
  }
  if (pet.intimacyLevel >= 10) {
    pet.intimacyXp = 0;
  }
  return { leveledUp: levelsGained > 0, levelsGained };
}

export function canPetEvolve(pet: PlayerPet): {
  eligible: boolean;
  nextStage?: PetEvolutionStage;
  reason?: string;
} {
  const nextStageIdx = Number(pet.evolutionStage || 0) + 1;
  if (nextStageIdx > 2) {
    return { eligible: false, reason: 'Already at Sovereign (maximum) evolution stage.' };
  }
  const nextStage = (pet.evolutions || []).find((e) => e.stage === nextStageIdx);
  if (!nextStage) {
    return { eligible: false, reason: 'No further evolution stage defined.' };
  }
  const lv = Number(pet.level || 1);
  const intimacy = Number(pet.intimacyLevel || 1);
  if (lv < nextStage.minLevel || intimacy < nextStage.minIntimacy) {
    return {
      eligible: false,
      nextStage,
      reason: `Requires Pet Lv ${nextStage.minLevel} and Intimacy Lv ${nextStage.minIntimacy} (currently Lv ${lv}, Intimacy ${intimacy}).`,
    };
  }
  return { eligible: true, nextStage };
}

export function createActiveFamiliar(
  template: FamiliarTemplate,
  opts: {
    faction: 'ally' | 'enemy';
    summonerId: string;
    summonerType: 'player' | 'monster';
    ownerCharacterId?: string | null;
    level: number;
    durationRounds: number;
    aiControlled?: boolean;
    customName?: string;
  },
): ActiveFamiliar {
  const lv = Math.max(1, Math.floor(Number(opts.level || 1)));
  const lvSteps = lv - 1;
  const stats: CompanionStatBlock = {
    STR: template.baseStats.STR + Math.floor(lvSteps * 0.5),
    AGI: template.baseStats.AGI + Math.floor(lvSteps * 0.5),
    VIT: template.baseStats.VIT + Math.floor(lvSteps * 0.5),
    INT: template.baseStats.INT + Math.floor(lvSteps * 0.5),
    PER: template.baseStats.PER + Math.floor(lvSteps * 0.4),
    LUCK: template.baseStats.LUCK + Math.floor(lvSteps * 0.4),
  };
  const maxHp = Math.max(8, template.baseHp + lvSteps * 4);
  const maxMp = Math.max(4, template.baseMp + lvSteps * 2);
  const ac = Math.max(10, template.baseAc + Math.floor(lvSteps / 3));
  const dr = Math.max(0, template.baseDr + Math.floor(lvSteps / 6));
  const primary = Math.max(stats.STR, stats.AGI, stats.INT);
  const attackBonus = Math.floor((primary - 10) / 2) + Math.floor(lv / 2);
  const duration = Math.max(1, Math.min(10, Math.floor(Number(opts.durationRounds || template.defaultDurationRounds || 4))));

  return {
    id: `fam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    templateId: template.id,
    name: String(opts.customName || template.name).trim() || template.name,
    faction: opts.faction,
    summonerId: opts.summonerId,
    summonerType: opts.summonerType,
    ownerCharacterId: opts.ownerCharacterId ?? null,
    level: lv,
    element: template.element,
    iconId: template.iconId,
    hp: maxHp,
    maxHp,
    mp: maxMp,
    maxMp,
    ac,
    dr,
    speedSpaces: template.speedSpaces,
    stats,
    attackBonus,
    damageDice: template.damageDice,
    damageType: template.damageType,
    rangeSpaces: template.rangeSpaces,
    spells: (template.spells || []).map((s) => ({ ...s })),
    roundsRemaining: duration,
    maxRounds: duration,
    aiControlled: Boolean(opts.aiControlled),
    activeEffects: [],
  };
}

export function findNearestOpenArenaTile(
  arena: BeatArena,
  originX: number,
  originY: number,
  extraOccupied?: Set<string>,
): { x: number; y: number } | null {
  const cols = Math.max(1, Number(arena.cols || 20));
  const rows = Math.max(1, Number(arena.rows || 20));
  const sx = Math.max(0, Math.min(cols - 1, Math.floor(Number(originX || 0))));
  const sy = Math.max(0, Math.min(rows - 1, Math.floor(Number(originY || 0))));

  const blocked = new Set<string>(extraOccupied || []);
  for (const t of arena.tokens || []) {
    blocked.add(`${t.x},${t.y}`);
  }
  for (const tile of arena.terrain || []) {
    if (isTerrainImpassable(tile)) {
      blocked.add(`${tile.x},${tile.y}`);
    }
  }

  const visited = new Set<string>([`${sx},${sy}`]);
  const queue: Array<{ x: number; y: number }> = [{ x: sx, y: sy }];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      visited.add(key);
      if (!blocked.has(key)) {
        return { x: nx, y: ny };
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}
