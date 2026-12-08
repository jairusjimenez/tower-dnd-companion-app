import type { JobDefinition, MerchantShopItem, StoryBeat } from './types';

/**
 * Returns true when a combat beat carries a Spirits of Nature blessing
 * (e.g., Sub-Chapter 3 boss encounter unlocking Mage with Spirits of Nature).
 */
export function hasSpiritsOfNatureBlessing(
  beat: Pick<StoryBeat, 'beatType' | 'title' | 'narration' | 'completionUnlocks'> | null | undefined,
): boolean {
  if (!beat || beat.beatType !== 'combat') return false;
  if (/spirits of nature/i.test(beat.title || '') || /spirits of nature/i.test(beat.narration || '')) {
    return true;
  }
  return (beat.completionUnlocks || []).some(
    (u) =>
      (u.kind === 'job' && /spirits of nature/i.test(u.flavorText || '')) ||
      /spirits of nature/i.test(u.label || ''),
  );
}

export const STARTER_JOB_CATALOG: JobDefinition[] = [
  {
    id: 'warrior',
    name: 'Warrior',
    icon: '⚔️',
    description: 'Frontline vanguard trained in heavy melee strikes and battlefield resilience.',
    statBonuses: { STR: 1, VIT: 1 },
    starterSkill: {
      id: 'job-warrior-cleave',
      name: 'Power Cleave',
      description: 'Heavy melee strike (+2 damage, cleaves momentum).',
      mpCost: 2,
      diceFormula: '1d8+2',
    },
  },
  {
    id: 'healer',
    name: 'Healer',
    icon: '✨',
    description: 'Supportive mender channeling restorative light to keep Adventurers standing.',
    statBonuses: { INT: 1, PER: 1 },
    starterSpell: {
      id: 'job-healer-mend',
      name: 'Mend Light',
      element: 'Light',
      mpCost: 3,
      power: '1d8+2',
      description: 'Restore HP to an injured Adventurer.',
      kind: 'heal',
    },
  },
  {
    id: 'ranger',
    name: 'Ranger',
    icon: '🏹',
    description: 'Nimble scout excelling at ranged precision and wilderness tracking.',
    statBonuses: { AGI: 1, PER: 1 },
    starterSkill: {
      id: 'job-ranger-shot',
      name: 'Piercing Shot',
      description: 'Focused ranged strike (+2 accuracy).',
      mpCost: 2,
      diceFormula: '1d6+2',
    },
  },
  {
    id: 'mage',
    name: 'Mage',
    icon: '🔮',
    description: 'Elemental channeler attuned with the Spirits of Nature, weaving Fire, Water, Wind, Earth, Light, and Dark mana.',
    statBonuses: { INT: 2 },
    starterSpell: {
      id: 'job-mage-bolt',
      name: 'Arcane Bolt',
      element: 'Fire',
      mpCost: 3,
      power: '1d8+2',
      description: 'Focused bolt of Tower mana.',
      kind: 'attack',
    },
  },
  {
    id: 'rogue',
    name: 'Rogue',
    icon: '🗡️',
    description: 'Opportunistic skirmisher relying on speed, feints, and lucky strikes.',
    statBonuses: { AGI: 1, LUCK: 1 },
    starterSkill: {
      id: 'job-rogue-strike',
      name: 'Shadow Feint',
      description: 'Quick ambush strike with bonus crit edge.',
      mpCost: 2,
      diceFormula: '1d6+3',
    },
  },
  {
    id: 'paladin',
    name: 'Paladin',
    icon: '🛡️',
    description: 'Oathbound defender pairing martial strength with protective wards.',
    statBonuses: { VIT: 1, STR: 1 },
    starterSkill: {
      id: 'job-paladin-aegis',
      name: 'Radiant Guard',
      description: 'Bolster defense and shield an ally.',
      mpCost: 3,
      diceFormula: '1d6+2',
    },
  },
];

export function resolveJobDefinition(rawNameOrId: string): JobDefinition {
  const cleaned = String(rawNameOrId || '').trim();
  const normalized = cleaned.toLowerCase().replace(/\s+job$/i, '').trim();
  const found = STARTER_JOB_CATALOG.find(
    (j) => j.id === normalized || j.name.toLowerCase() === normalized,
  );
  if (found) {
    return {
      ...found,
      statBonuses: { ...found.statBonuses },
      ...(found.starterSkill ? { starterSkill: { ...found.starterSkill } } : {}),
      ...(found.starterSpell ? { starterSpell: { ...found.starterSpell } } : {}),
    };
  }
  const displayName = cleaned
    ? cleaned.replace(/\s+job$/i, '').replace(/\b\w/g, (c) => c.toUpperCase())
    : 'Adventurer';
  const id = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-job';
  return {
    id,
    name: displayName,
    icon: '🌟',
    description: `Awakened ${displayName} discipline unlocked in the Tower.`,
    statBonuses: { STR: 1 },
    starterSkill: {
      id: `job-${id}-mastery`,
      name: `${displayName} Mastery`,
      description: `Signature technique of the ${displayName} job.`,
      mpCost: 2,
      diceFormula: '1d6+2',
    },
  };
}

export const DEFAULT_MERCHANT_STOCK: MerchantShopItem[] = [
  {
    id: 'shop-healing-potion',
    name: 'Healing Potion',
    category: 'consumable',
    priceGold: 15,
    description: 'Restores 12 HP when consumed in camp or combat.',
    healAmount: 12,
    stock: null,
  },
  {
    id: 'shop-mana-tonic',
    name: 'Mana Tonic',
    category: 'consumable',
    priceGold: 20,
    description: 'Restores 10 MP with distilled Tower essence.',
    mpRestore: 10,
    stock: null,
  },
  {
    id: 'shop-iron-longsword',
    name: 'Iron Longsword',
    category: 'weapon',
    priceGold: 45,
    description: 'Reliable steel blade forged for frontline skirmishes.',
    slot: 'mainHand',
    damageFormula: '1d8+1',
    stock: 3,
  },
  {
    id: 'shop-oak-shield',
    name: 'Oak Heater Shield',
    category: 'armor',
    priceGold: 35,
    description: 'Iron-rimmed wooden shield (+1 AC).',
    slot: 'offHand',
    acBonus: 1,
    stock: 3,
  },
  {
    id: 'shop-boiled-leather',
    name: 'Boiled Leather Armor',
    category: 'armor',
    priceGold: 40,
    description: 'Light, supple camp armor (+1 AC).',
    slot: 'body',
    acBonus: 1,
    stock: 3,
  },
  {
    id: 'shop-camp-rations',
    name: 'Camp Rations & Torches',
    category: 'gear',
    priceGold: 10,
    description: 'Dried provisions and pitch torches for dark ruins.',
    stock: null,
  },
  {
    id: 'shop-tower-jerky',
    name: 'Tower Jerky',
    category: 'treat',
    priceGold: 15,
    description: 'Savory companion treat (+35 Intimacy XP, +1 Tame bonus, +6 Pet HP).',
    treatId: 'treat-tower-jerky',
    treatIntimacyXp: 35,
    treatTameBonus: 1,
    treatHealHp: 6,
    stock: null,
  },
  {
    id: 'shop-honeyed-biscuit',
    name: 'Honeyed Fang Biscuit',
    category: 'treat',
    priceGold: 35,
    description: 'Glazed companion biscuit (+70 Intimacy XP, +2 Tame bonus, +12 Pet HP).',
    treatId: 'treat-honeyed-biscuit',
    treatIntimacyXp: 70,
    treatTameBonus: 2,
    treatHealHp: 12,
    stock: 5,
  },
];
