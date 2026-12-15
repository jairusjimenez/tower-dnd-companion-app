import type {
  JobArchetype,
  JobBreakthroughSpec,
  JobDefinition,
  JobMilestoneUnlock,
  JobTier,
  MerchantShopItem,
  PassiveEffects,
  PassiveTier,
  SpellElement,
  StoryBeat,
} from './types';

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

export const JOB_TIER_META: Record<
  JobTier,
  {
    label: string;
    maxJobLevel: number;
    requiredMasteryRank?: number;
    goldCost?: number;
    manaStoneCost?: number;
    midPassiveTier: PassiveTier;
    capPassiveTier: PassiveTier;
  }
> = {
  1: {
    label: 'Starter',
    maxJobLevel: 10,
    requiredMasteryRank: 3,
    goldCost: 150,
    manaStoneCost: 3,
    midPassiveTier: 'Normal',
    capPassiveTier: 'Advanced',
  },
  2: {
    label: 'Advanced',
    maxJobLevel: 20,
    requiredMasteryRank: 5,
    goldCost: 450,
    manaStoneCost: 8,
    midPassiveTier: 'Advanced',
    capPassiveTier: 'Rare',
  },
  3: {
    label: 'Expert',
    maxJobLevel: 30,
    requiredMasteryRank: 7,
    goldCost: 1200,
    manaStoneCost: 18,
    midPassiveTier: 'Rare',
    capPassiveTier: 'Super Rare',
  },
  4: {
    label: 'Master',
    maxJobLevel: 40,
    requiredMasteryRank: 9,
    goldCost: 3000,
    manaStoneCost: 35,
    midPassiveTier: 'Super Rare',
    capPassiveTier: 'Legendary',
  },
  5: {
    label: 'Sovereign',
    maxJobLevel: 50,
    midPassiveTier: 'Legendary',
    capPassiveTier: 'Mythic',
  },
};

export function getBreakthroughSpecForTier(tier: JobTier): JobBreakthroughSpec | undefined {
  const meta = JOB_TIER_META[tier];
  if (!meta.requiredMasteryRank || meta.goldCost === undefined || meta.manaStoneCost === undefined) {
    return undefined;
  }
  return {
    requiredJobLevel: meta.maxJobLevel,
    requiredMasteryRank: meta.requiredMasteryRank,
    goldCost: meta.goldCost,
    manaStoneCost: meta.manaStoneCost,
  };
}

const MASTERY_MULTIPLIERS = [0.8, 0.88, 0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.43, 1.5];
const MASTERY_USES_REQUIRED = [3, 5, 7, 10, 14, 18, 24, 30, 40];

export function getMasteryMultiplier(rank: number): number {
  const clamped = Math.max(1, Math.min(10, Math.floor(Number(rank) || 1)));
  return MASTERY_MULTIPLIERS[clamped - 1];
}

export function getMasteryUsesRequired(rank: number): number {
  const clamped = Math.max(1, Math.min(9, Math.floor(Number(rank) || 1)));
  return MASTERY_USES_REQUIRED[clamped - 1];
}

export function jobXpToNextForLevel(tier: JobTier, jobLevel: number): number {
  const lv = Math.max(1, Math.floor(Number(jobLevel) || 1));
  const tierBase = [0, 36, 75, 130, 210, 320][tier] || 36;
  const perLevelStep = [0, 12, 22, 34, 52, 75][tier] || 12;
  return Math.round(tierBase + (lv - 1) * perLevelStep + Math.floor((lv - 1) * (lv - 1) * (tier * 0.75)));
}

export function computeJobLevelStatDelta(
  growth: Record<string, number> | undefined,
  prevLevel: number,
  nextLevel: number,
): Record<string, number> {
  const deltas: Record<string, number> = {};
  if (!growth || nextLevel <= prevLevel) return deltas;
  for (const [stat, rate] of Object.entries(growth)) {
    const r = Number(rate || 0);
    if (r <= 0) continue;
    const prevEarned = Math.floor(Math.max(0, prevLevel) * r + 1e-9);
    const nextEarned = Math.floor(Math.max(0, nextLevel) * r + 1e-9);
    const diff = nextEarned - prevEarned;
    if (diff > 0) deltas[stat] = diff;
  }
  return deltas;
}

export function buildDefaultJobPassives(
  jobId: string,
  jobName: string,
  tier: JobTier,
  archetype: JobArchetype = 'warrior',
  secondary?: 'warrior' | 'healer' | 'mage' | 'archer',
  primaryHybridArchetype?: 'warrior' | 'healer' | 'mage' | 'archer',
): [NonNullable<JobMilestoneUnlock['passive']>, NonNullable<JobMilestoneUnlock['passive']>] {
  const meta = JOB_TIER_META[tier];
  const scale = tier;
  const midLv = Math.floor(meta.maxJobLevel / 2);
  const capLv = meta.maxJobLevel;

  const profileFor = (arch: JobArchetype | undefined, mult: number): {
    bonusHp?: number;
    bonusMp?: number;
    bonusAc?: number;
    bonusDr?: number;
    bonusSpeedSpaces?: number;
    effects: PassiveEffects;
    summary: string;
  } => {
    switch (arch) {
      case 'warrior':
        return {
          bonusHp: 3 * mult,
          bonusDr: Math.max(1, Math.ceil(mult * 0.6)),
          effects: { bonusMeleeDamage: mult, bonusMeleeHit: mult >= 2 ? Math.floor(mult / 2) : 0 },
          summary: `+${3 * mult} Max HP, +${Math.max(1, Math.ceil(mult * 0.6))} DR, +${mult} Melee Damage`,
        };
      case 'healer':
        return {
          bonusMp: 4 * mult,
          bonusDr: mult >= 2 ? Math.floor(mult / 2) : 0,
          effects: { bonusSpellPower: mult, spellHealOnCast: { Light: Math.max(2, mult * 2) } },
          summary: `+${4 * mult} Max MP, +${mult} Spell/Heal Power, Light spells mend +${Math.max(2, mult * 2)} HP`,
        };
      case 'mage':
        return {
          bonusMp: 5 * mult,
          effects: { bonusSpellPower: mult + 1, bonusSpellHit: Math.max(1, Math.floor(mult / 2)) },
          summary: `+${5 * mult} Max MP, +${mult + 1} Spell Power, +${Math.max(1, Math.floor(mult / 2))} Spell Hit`,
        };
      case 'archer':
        return {
          bonusSpeedSpaces: mult >= 3 ? 1 : 0,
          effects: {
            bonusRangedHit: Math.max(1, Math.ceil(mult * 0.6)),
            bonusWeaponDamage: mult,
            bonusRangedRangeSpaces: 1,
            bonusCritDamage: mult * 2,
          },
          summary: `+1 Ranged Range, +${Math.max(1, Math.ceil(mult * 0.6))} Ranged Hit, +${mult} Weapon Dmg, +${mult * 2} Crit Dmg`,
        };
      default:
        return {
          bonusHp: 3 * mult,
          bonusMp: 3 * mult,
          effects: { bonusWeaponDamage: mult, bonusSpellPower: mult },
          summary: `+${3 * mult} Max HP, +${3 * mult} Max MP, +${mult} Weapon & Spell Power`,
        };
    }
  };

  const combine = (mult: number) => {
    if (archetype === 'hybrid' && secondary) {
      const p1 = profileFor(primaryHybridArchetype || 'warrior', Math.max(1, Math.ceil(mult * 0.6)));
      const p2 = profileFor(secondary, Math.max(1, Math.ceil(mult * 0.6)));
      const sumOpt = (a?: number, b?: number) => ((a || 0) + (b || 0) > 0 ? (a || 0) + (b || 0) : undefined);
      return {
        bonusHp: sumOpt(p1.bonusHp, p2.bonusHp),
        bonusMp: sumOpt(p1.bonusMp, p2.bonusMp),
        bonusAc: mult >= 3 ? 1 : undefined,
        bonusDr: sumOpt(p1.bonusDr, p2.bonusDr),
        bonusSpeedSpaces: sumOpt(p1.bonusSpeedSpaces, p2.bonusSpeedSpaces),
        effects: {
          ...p1.effects,
          ...p2.effects,
          bonusMeleeDamage: sumOpt(p1.effects.bonusMeleeDamage, p2.effects.bonusMeleeDamage),
          bonusMeleeHit: sumOpt(p1.effects.bonusMeleeHit, p2.effects.bonusMeleeHit),
          bonusRangedHit: sumOpt(p1.effects.bonusRangedHit, p2.effects.bonusRangedHit),
          bonusRangedRangeSpaces: sumOpt(p1.effects.bonusRangedRangeSpaces, p2.effects.bonusRangedRangeSpaces),
          bonusWeaponDamage: sumOpt(p1.effects.bonusWeaponDamage, p2.effects.bonusWeaponDamage),
          bonusSpellPower: sumOpt(p1.effects.bonusSpellPower, p2.effects.bonusSpellPower),
          bonusSpellHit: sumOpt(p1.effects.bonusSpellHit, p2.effects.bonusSpellHit),
          bonusCritDamage: sumOpt(p1.effects.bonusCritDamage, p2.effects.bonusCritDamage),
        },
        summary: `Hybrid synergy: ${p1.summary}; ${p2.summary}`,
      };
    }
    return profileFor(archetype, mult);
  };

  const midSpec = combine(scale);
  const capSpec = combine(scale + 1);

  return [
    {
      id: `job-passive-${jobId}-lv${midLv}`,
      name: `${jobName} Discipline`,
      description: `${jobName} mid-tier passive: ${midSpec.summary}.`,
      tier: meta.midPassiveTier,
      ...(midSpec.bonusHp ? { bonusHp: midSpec.bonusHp } : {}),
      ...(midSpec.bonusMp ? { bonusMp: midSpec.bonusMp } : {}),
      ...(midSpec.bonusAc ? { bonusAc: midSpec.bonusAc } : {}),
      ...(midSpec.bonusDr ? { bonusDr: midSpec.bonusDr } : {}),
      ...(midSpec.bonusSpeedSpaces ? { bonusSpeedSpaces: midSpec.bonusSpeedSpaces } : {}),
      effects: midSpec.effects,
    },
    {
      id: `job-passive-${jobId}-lv${capLv}`,
      name: `${jobName} Mastery`,
      description: `${jobName} capstone passive: ${capSpec.summary}.`,
      tier: meta.capPassiveTier,
      ...(capSpec.bonusHp ? { bonusHp: capSpec.bonusHp } : {}),
      ...(capSpec.bonusMp ? { bonusMp: capSpec.bonusMp } : {}),
      ...(capSpec.bonusAc ? { bonusAc: capSpec.bonusAc } : {}),
      ...(capSpec.bonusDr ? { bonusDr: capSpec.bonusDr } : {}),
      ...(capSpec.bonusSpeedSpaces ? { bonusSpeedSpaces: capSpec.bonusSpeedSpaces } : {}),
      effects: capSpec.effects,
    },
  ];
}

interface TierNodeSeed {
  id: string;
  name: string;
  icon: string;
  description: string;
  tier: JobTier;
  archetype: JobArchetype;
  parentJobIds: string[];
  hybridSecondaryArchetype?: 'warrior' | 'healer' | 'mage' | 'archer';
  statBonuses: Record<string, number>;
  perLevelStatGrowth: Record<string, number>;
  abilityKind: 'skill' | 'spell';
  abilityId: string;
  abilityName: string;
  abilityDesc: string;
  mpCost: number;
  dice: string;
  stat?: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
  rangeSpaces?: number;
  element?: SpellElement;
  spellKind?: 'attack' | 'heal' | 'buff';
}

function inferPrimaryHybridArchetype(seed: TierNodeSeed): 'warrior' | 'healer' | 'mage' | 'archer' | undefined {
  if (seed.archetype !== 'hybrid') return undefined;
  const p0 = (seed.parentJobIds[0] || '').toLowerCase();
  if (['archer', 'ranger', 'arcane-archer', 'starbow', 'astral-marksman', 'field-warden', 'grove-sentinel', 'spirit-hunter'].includes(p0)) {
    return 'archer';
  }
  if (['mage', 'mystic-sage', 'aether-bishop', 'soul-weaver'].includes(p0)) {
    return 'mage';
  }
  if (['healer'].includes(p0)) {
    return 'healer';
  }
  return 'warrior';
}

function buildAdvancedJob(seed: TierNodeSeed): JobDefinition {
  const meta = JOB_TIER_META[seed.tier];
  const midLv = Math.floor(meta.maxJobLevel / 2);
  const capLv = meta.maxJobLevel;
  const [midPassive, capPassive] = buildDefaultJobPassives(
    seed.id,
    seed.name,
    seed.tier,
    seed.archetype,
    seed.hybridSecondaryArchetype,
    inferPrimaryHybridArchetype(seed),
  );
  const lv1Milestone: JobMilestoneUnlock =
    seed.abilityKind === 'skill'
      ? {
          jobLevel: 1,
          skill: {
            id: seed.abilityId,
            name: seed.abilityName,
            description: seed.abilityDesc,
            stat: seed.stat || 'STR',
            mpCost: seed.mpCost,
            diceFormula: seed.dice,
            rangeSpaces: seed.rangeSpaces ?? 1,
          },
        }
      : {
          jobLevel: 1,
          spell: {
            id: seed.abilityId,
            name: seed.abilityName,
            element: seed.element || 'Fire',
            mpCost: seed.mpCost,
            power: seed.dice,
            description: seed.abilityDesc,
            kind: seed.spellKind || 'attack',
            rangeSpaces: seed.rangeSpaces ?? 4,
          },
        };

  return {
    id: seed.id,
    name: seed.name,
    icon: seed.icon,
    description: seed.description,
    tier: seed.tier,
    archetype: seed.archetype,
    parentJobIds: seed.parentJobIds,
    ...(seed.hybridSecondaryArchetype ? { hybridSecondaryArchetype: seed.hybridSecondaryArchetype } : {}),
    maxJobLevel: meta.maxJobLevel,
    statBonuses: seed.statBonuses,
    perLevelStatGrowth: seed.perLevelStatGrowth,
    breakthrough: getBreakthroughSpecForTier(seed.tier),
    milestones: [
      lv1Milestone,
      { jobLevel: midLv, passive: midPassive },
      { jobLevel: capLv, passive: capPassive },
    ],
    ...(seed.abilityKind === 'skill'
      ? {
          starterSkill: {
            id: seed.abilityId,
            name: seed.abilityName,
            description: seed.abilityDesc,
            mpCost: seed.mpCost,
            diceFormula: seed.dice,
            rangeSpaces: seed.rangeSpaces ?? 1,
            stat: seed.stat || 'STR',
          },
        }
      : {
          starterSpell: {
            id: seed.abilityId,
            name: seed.abilityName,
            element: seed.element || 'Fire',
            mpCost: seed.mpCost,
            power: seed.dice,
            description: seed.abilityDesc,
            kind: seed.spellKind || 'attack',
            rangeSpaces: seed.rangeSpaces ?? 4,
          },
        }),
  };
}

export const STARTER_JOB_CATALOG: JobDefinition[] = [
  {
    id: 'warrior',
    name: 'Warrior',
    icon: '⚔️',
    description: 'Frontline vanguard trained in heavy melee strikes and battlefield resilience.',
    tier: 1,
    archetype: 'warrior',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { STR: 1, VIT: 1 },
    perLevelStatGrowth: { STR: 0.6, VIT: 0.4 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSkill: {
      id: 'job-warrior-cleave',
      name: 'Power Cleave',
      description: 'Heavy melee strike (+2 damage, cleaves momentum).',
      mpCost: 2,
      diceFormula: '1d8+2',
      rangeSpaces: 1,
      stat: 'STR',
    },
    milestones: [
      {
        jobLevel: 1,
        skill: {
          id: 'job-warrior-cleave',
          name: 'Power Cleave',
          description: 'Heavy melee strike (+2 damage, cleaves momentum).',
          stat: 'STR',
          mpCost: 2,
          diceFormula: '1d8+2',
          rangeSpaces: 1,
        },
      },
      {
        jobLevel: 5,
        passive: {
          id: 'job-passive-warrior-lv5',
          name: 'Iron Vanguard',
          description: 'Warrior Lv 5 passive: +4 Max HP, +1 DR, +1 Melee Damage.',
          tier: 'Normal',
          bonusHp: 4,
          bonusDr: 1,
          effects: { bonusMeleeDamage: 1 },
        },
      },
      {
        jobLevel: 10,
        passive: {
          id: 'job-passive-warrior-lv10',
          name: 'Battle-Hardened Edge',
          description: 'Warrior Lv 10 capstone: +6 Max HP, +1 DR, +2 Melee Damage, +1 Melee Hit.',
          tier: 'Advanced',
          bonusHp: 6,
          bonusDr: 1,
          effects: { bonusMeleeDamage: 2, bonusMeleeHit: 1 },
        },
      },
    ],
  },
  {
    id: 'healer',
    name: 'Healer',
    icon: '✨',
    description: 'Supportive mender channeling restorative light to keep Adventurers standing.',
    tier: 1,
    archetype: 'healer',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { INT: 1, PER: 1 },
    perLevelStatGrowth: { INT: 0.6, PER: 0.4 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSpell: {
      id: 'job-healer-mend',
      name: 'Mend Light',
      element: 'Light',
      mpCost: 3,
      power: '1d8+2',
      description: 'Restore HP to an injured Adventurer.',
      kind: 'heal',
      rangeSpaces: 4,
    },
    milestones: [
      {
        jobLevel: 1,
        spell: {
          id: 'job-healer-mend',
          name: 'Mend Light',
          element: 'Light',
          mpCost: 3,
          power: '1d8+2',
          description: 'Restore HP to an injured Adventurer.',
          kind: 'heal',
          rangeSpaces: 4,
        },
      },
      {
        jobLevel: 5,
        passive: {
          id: 'job-passive-healer-lv5',
          name: 'Grace of Mending',
          description: 'Healer Lv 5 passive: +4 Max MP, +2 Light Spell Heal on cast, +2 Spell/Heal Power.',
          tier: 'Normal',
          bonusMp: 4,
          effects: { bonusSpellPower: 2, spellHealOnCast: { Light: 2 } },
        },
      },
      {
        jobLevel: 10,
        passive: {
          id: 'job-passive-healer-lv10',
          name: 'Sanctuary Vessel',
          description: 'Healer Lv 10 capstone: +6 Max MP, +1 DR, +3 Spell/Heal Power.',
          tier: 'Advanced',
          bonusMp: 6,
          bonusDr: 1,
          effects: { bonusSpellPower: 3 },
        },
      },
    ],
  },
  {
    id: 'mage',
    name: 'Mage',
    icon: '🔮',
    description: 'Elemental channeler attuned with the Spirits of Nature, weaving Fire, Water, Wind, Earth, Light, and Dark mana.',
    tier: 1,
    archetype: 'mage',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { INT: 2 },
    perLevelStatGrowth: { INT: 0.8, PER: 0.2 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSpell: {
      id: 'job-mage-bolt',
      name: 'Arcane Bolt',
      element: 'Fire',
      mpCost: 3,
      power: '1d8+2',
      description: 'Focused bolt of Tower mana.',
      kind: 'attack',
      rangeSpaces: 4,
    },
    milestones: [
      {
        jobLevel: 1,
        spell: {
          id: 'job-mage-bolt',
          name: 'Arcane Bolt',
          element: 'Fire',
          mpCost: 3,
          power: '1d8+2',
          description: 'Focused bolt of Tower mana.',
          kind: 'attack',
          rangeSpaces: 4,
        },
      },
      {
        jobLevel: 5,
        passive: {
          id: 'job-passive-mage-lv5',
          name: 'Mana Attunement',
          description: 'Mage Lv 5 passive: +6 Max MP, +1 Spell Power.',
          tier: 'Normal',
          bonusMp: 6,
          effects: { bonusSpellPower: 1 },
        },
      },
      {
        jobLevel: 10,
        passive: {
          id: 'job-passive-mage-lv10',
          name: 'Elemental Resonance',
          description: 'Mage Lv 10 capstone: +8 Max MP, +2 Spell Power, +1 Spell Hit.',
          tier: 'Advanced',
          bonusMp: 8,
          effects: { bonusSpellPower: 2, bonusSpellHit: 1 },
        },
      },
    ],
  },
  {
    id: 'archer',
    name: 'Archer',
    icon: '🏹',
    description: 'Keen-eyed marksman commanding ranged precision, mobility, and deadly critical arrows.',
    tier: 1,
    archetype: 'archer',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { AGI: 1, PER: 1 },
    perLevelStatGrowth: { AGI: 0.5, PER: 0.5 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSkill: {
      id: 'job-archer-shot',
      name: 'Piercing Shot',
      description: 'Focused ranged arrow strike at 4 Spaces with piercing momentum.',
      mpCost: 2,
      diceFormula: '1d8+2',
      rangeSpaces: 4,
      stat: 'PER',
    },
    milestones: [
      {
        jobLevel: 1,
        skill: {
          id: 'job-archer-shot',
          name: 'Piercing Shot',
          description: 'Focused ranged arrow strike at 4 Spaces with piercing momentum.',
          stat: 'PER',
          mpCost: 2,
          diceFormula: '1d8+2',
          rangeSpaces: 4,
        },
      },
      {
        jobLevel: 5,
        passive: {
          id: 'job-passive-archer-lv5',
          name: 'Eagle Eye',
          description: 'Archer Lv 5 passive: +1 Ranged Range Space, +1 Ranged Hit.',
          tier: 'Normal',
          effects: { bonusRangedRangeSpaces: 1, bonusRangedHit: 1 },
        },
      },
      {
        jobLevel: 10,
        passive: {
          id: 'job-passive-archer-lv10',
          name: 'Deadly Draw',
          description: 'Archer Lv 10 capstone: +1 Move Space, +2 Weapon/Ranged Damage, +2 Crit Damage.',
          tier: 'Advanced',
          bonusSpeedSpaces: 1,
          effects: { bonusWeaponDamage: 2, bonusCritDamage: 2 },
        },
      },
    ],
  },
];

// Legacy Tier 1 definitions kept resolvable for existing saves
const LEGACY_STARTER_JOBS: JobDefinition[] = [
  {
    id: 'ranger',
    name: 'Ranger',
    icon: '🏹',
    description: 'Nimble scout excelling at ranged precision and wilderness tracking.',
    tier: 1,
    archetype: 'archer',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { AGI: 1, PER: 1 },
    perLevelStatGrowth: { AGI: 0.5, PER: 0.5 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSkill: {
      id: 'job-ranger-shot',
      name: 'Piercing Shot',
      description: 'Focused ranged strike (+2 accuracy).',
      mpCost: 2,
      diceFormula: '1d6+2',
      rangeSpaces: 4,
      stat: 'PER',
    },
    milestones: [
      {
        jobLevel: 1,
        skill: {
          id: 'job-ranger-shot',
          name: 'Piercing Shot',
          description: 'Focused ranged strike (+2 accuracy).',
          stat: 'PER',
          mpCost: 2,
          diceFormula: '1d6+2',
          rangeSpaces: 4,
        },
      },
      ...buildDefaultJobPassives('ranger', 'Ranger', 1, 'archer').map((p, idx) => ({
        jobLevel: idx === 0 ? 5 : 10,
        passive: p,
      })),
    ],
  },
  {
    id: 'rogue',
    name: 'Rogue',
    icon: '🗡️',
    description: 'Opportunistic skirmisher relying on speed, feints, and lucky strikes.',
    tier: 1,
    archetype: 'archer',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { AGI: 1, LUCK: 1 },
    perLevelStatGrowth: { AGI: 0.6, LUCK: 0.4 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSkill: {
      id: 'job-rogue-strike',
      name: 'Shadow Feint',
      description: 'Quick ambush strike with bonus crit edge.',
      mpCost: 2,
      diceFormula: '1d6+3',
      rangeSpaces: 1,
      stat: 'AGI',
    },
    milestones: [
      {
        jobLevel: 1,
        skill: {
          id: 'job-rogue-strike',
          name: 'Shadow Feint',
          description: 'Quick ambush strike with bonus crit edge.',
          stat: 'AGI',
          mpCost: 2,
          diceFormula: '1d6+3',
          rangeSpaces: 1,
        },
      },
      ...buildDefaultJobPassives('rogue', 'Rogue', 1, 'archer').map((p, idx) => ({
        jobLevel: idx === 0 ? 5 : 10,
        passive: p,
      })),
    ],
  },
  {
    id: 'paladin',
    name: 'Paladin',
    icon: '🛡️',
    description: 'Oathbound defender pairing martial strength with protective wards.',
    tier: 1,
    archetype: 'warrior',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { VIT: 1, STR: 1 },
    perLevelStatGrowth: { VIT: 0.5, STR: 0.5 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSkill: {
      id: 'job-paladin-aegis',
      name: 'Radiant Guard',
      description: 'Bolster defense and shield an ally.',
      mpCost: 3,
      diceFormula: '1d6+2',
      rangeSpaces: 1,
      stat: 'STR',
    },
    milestones: [
      {
        jobLevel: 1,
        skill: {
          id: 'job-paladin-aegis',
          name: 'Radiant Guard',
          description: 'Bolster defense and shield an ally.',
          stat: 'STR',
          mpCost: 3,
          diceFormula: '1d6+2',
          rangeSpaces: 1,
        },
      },
      ...buildDefaultJobPassives('paladin', 'Paladin', 1, 'warrior').map((p, idx) => ({
        jobLevel: idx === 0 ? 5 : 10,
        passive: p,
      })),
    ],
  },
];

const ADVANCED_JOB_SEEDS: TierNodeSeed[] = [
  // ── Warrior Branch A (Offense) ──
  { id: 'berserker', name: 'Berserker', icon: '🪓', description: 'Frenzied frontline breaker channeling raw martial fury.', tier: 2, archetype: 'warrior', parentJobIds: ['warrior'], statBonuses: { STR: 2, VIT: 1 }, perLevelStatGrowth: { STR: 0.9, VIT: 0.5 }, abilityKind: 'skill', abilityId: 'job-berserker-rend', abilityName: 'Raging Rend', abilityDesc: 'Ferocious overhead cleave.', mpCost: 4, dice: '2d6+3', stat: 'STR', rangeSpaces: 1 },
  { id: 'warlord', name: 'Warlord', icon: '⚔️', description: 'Battlefield commander shattering formations with relentless force.', tier: 3, archetype: 'warrior', parentJobIds: ['berserker'], statBonuses: { STR: 3, VIT: 2 }, perLevelStatGrowth: { STR: 1.1, VIT: 0.7 }, abilityKind: 'skill', abilityId: 'job-warlord-breaker', abilityName: 'Warlord Breaker', abilityDesc: 'Crushing war-strike that breaks enemy guard.', mpCost: 5, dice: '2d8+4', stat: 'STR', rangeSpaces: 1 },
  { id: 'blade-master', name: 'Blade Master', icon: '🗡️', description: 'Peerless weapon virtuoso cutting through steel and mana alike.', tier: 4, archetype: 'warrior', parentJobIds: ['warlord'], statBonuses: { STR: 4, AGI: 2, VIT: 2 }, perLevelStatGrowth: { STR: 1.3, AGI: 0.5, VIT: 0.4 }, abilityKind: 'skill', abilityId: 'job-blademaster-flash', abilityName: 'Heavenly Flash Cut', abilityDesc: 'Blinding sword arc slicing with lethal precision.', mpCost: 7, dice: '3d8+5', stat: 'STR', rangeSpaces: 2 },
  { id: 'sovereign-of-war', name: 'Sovereign of War', icon: '👑', description: 'Mythic apex of martial domination whose every swing shakes the Tower.', tier: 5, archetype: 'warrior', parentJobIds: ['blade-master'], statBonuses: { STR: 6, VIT: 4, AGI: 2 }, perLevelStatGrowth: { STR: 1.6, VIT: 0.8, AGI: 0.4 }, abilityKind: 'skill', abilityId: 'job-war-sovereign-cataclysm', abilityName: 'Sovereign Cataclysm', abilityDesc: 'Apex war-strike shattering the arena floor.', mpCost: 10, dice: '4d10+8', stat: 'STR', rangeSpaces: 2 },

  // ── Warrior Branch B (Defense) ──
  { id: 'guardian', name: 'Guardian', icon: '🛡️', description: 'Unbreakable stalwart anchoring the party behind iron defenses.', tier: 2, archetype: 'warrior', parentJobIds: ['warrior', 'paladin'], statBonuses: { VIT: 2, STR: 1 }, perLevelStatGrowth: { VIT: 0.9, STR: 0.5 }, abilityKind: 'skill', abilityId: 'job-guardian-slam', abilityName: 'Shield Slam', abilityDesc: 'Heavy bastion bash dealing solid impact.', mpCost: 3, dice: '1d10+3', stat: 'VIT', rangeSpaces: 1 },
  { id: 'vanguard', name: 'Vanguard', icon: '🏰', description: 'Armored spearhead holding the line against boss assaults.', tier: 3, archetype: 'warrior', parentJobIds: ['guardian'], statBonuses: { VIT: 3, STR: 2 }, perLevelStatGrowth: { VIT: 1.1, STR: 0.7 }, abilityKind: 'skill', abilityId: 'job-vanguard-charge', abilityName: 'Bulwark Charge', abilityDesc: 'Armored rush that punishes frontline foes.', mpCost: 5, dice: '2d8+3', stat: 'VIT', rangeSpaces: 2 },
  { id: 'bastion-knight', name: 'Bastion Knight', icon: '⚜️', description: 'Living fortress clad in unyielding Tower aura.', tier: 4, archetype: 'warrior', parentJobIds: ['vanguard'], statBonuses: { VIT: 5, STR: 3 }, perLevelStatGrowth: { VIT: 1.4, STR: 0.8 }, abilityKind: 'skill', abilityId: 'job-bastion-judgment', abilityName: 'Fortress Judgment', abilityDesc: 'Iron-willed counter-blow backed by sheer resilience.', mpCost: 7, dice: '3d8+4', stat: 'VIT', rangeSpaces: 1 },
  { id: 'aegis-monarch', name: 'Aegis Monarch', icon: '🛡️', description: 'Immortal sovereign of defense whom no calamity can topple.', tier: 5, archetype: 'warrior', parentJobIds: ['bastion-knight'], statBonuses: { VIT: 7, STR: 4, PER: 1 }, perLevelStatGrowth: { VIT: 1.8, STR: 1.0 }, abilityKind: 'skill', abilityId: 'job-aegis-monarch-nova', abilityName: 'Aegis Sovereign Bash', abilityDesc: 'Unstoppable golden shockwave of pure defense.', mpCost: 9, dice: '4d8+8', stat: 'VIT', rangeSpaces: 2 },

  // ── Healer Branch A (Pure Restoration) ──
  { id: 'cleric', name: 'Cleric', icon: '✝️', description: 'Devoted restorer weaving stronger blessings of vitality.', tier: 2, archetype: 'healer', parentJobIds: ['healer'], statBonuses: { INT: 2, VIT: 1 }, perLevelStatGrowth: { INT: 0.8, VIT: 0.6 }, abilityKind: 'spell', abilityId: 'job-cleric-greater-mend', abilityName: 'Greater Mend', abilityDesc: 'Potent burst of restorative Light.', mpCost: 5, dice: '2d8+4', element: 'Light', spellKind: 'heal', rangeSpaces: 5 },
  { id: 'high-priest', name: 'High Priest', icon: '🕊️', description: 'Revered sanctifier whose prayers pull allies back from the brink.', tier: 3, archetype: 'healer', parentJobIds: ['cleric'], statBonuses: { INT: 3, PER: 2 }, perLevelStatGrowth: { INT: 1.1, PER: 0.7 }, abilityKind: 'spell', abilityId: 'job-high-priest-sanctuary', abilityName: 'Sanctuary Grace', abilityDesc: 'Radiant surge of deep healing.', mpCost: 7, dice: '3d8+5', element: 'Light', spellKind: 'heal', rangeSpaces: 5 },
  { id: 'arch-saint', name: 'Arch-Saint', icon: '🌟', description: 'Vessel of pure miracle light defying death itself.', tier: 4, archetype: 'healer', parentJobIds: ['high-priest'], statBonuses: { INT: 4, VIT: 2, PER: 2 }, perLevelStatGrowth: { INT: 1.3, VIT: 0.5, PER: 0.4 }, abilityKind: 'spell', abilityId: 'job-arch-saint-miracle', abilityName: 'Miracle Renewal', abilityDesc: 'Overwhelming celestial restoration.', mpCost: 9, dice: '4d8+6', element: 'Light', spellKind: 'heal', rangeSpaces: 6 },
  { id: 'celestial-seraph', name: 'Celestial Seraph', icon: '👼', description: 'Ascended sovereign of life bathing the party in immortal light.', tier: 5, archetype: 'healer', parentJobIds: ['arch-saint'], statBonuses: { INT: 6, VIT: 3, PER: 3 }, perLevelStatGrowth: { INT: 1.6, VIT: 0.6, PER: 0.6 }, abilityKind: 'spell', abilityId: 'job-seraph-resurrection', abilityName: 'Seraphic Benediction', abilityDesc: 'Mythic restorative wave of pure heaven.', mpCost: 12, dice: '5d10+10', element: 'Light', spellKind: 'heal', rangeSpaces: 6 },

  // ── Healer Branch B (Radiant Support) ──
  { id: 'oracle', name: 'Oracle', icon: '☀️', description: 'Seer of dawn channeling searing light and battlefield insight.', tier: 2, archetype: 'healer', parentJobIds: ['healer'], statBonuses: { INT: 2, PER: 1 }, perLevelStatGrowth: { INT: 0.8, PER: 0.6 }, abilityKind: 'spell', abilityId: 'job-oracle-smite', abilityName: 'Dawn Ray', abilityDesc: 'Focused lance of purifying radiance.', mpCost: 4, dice: '2d6+3', element: 'Light', spellKind: 'attack', rangeSpaces: 5 },
  { id: 'luminary', name: 'Luminary', icon: '🔆', description: 'Beacon of solar brilliance scorching darkness while uplifting allies.', tier: 3, archetype: 'healer', parentJobIds: ['oracle'], statBonuses: { INT: 3, PER: 2 }, perLevelStatGrowth: { INT: 1.0, PER: 0.8 }, abilityKind: 'spell', abilityId: 'job-luminary-flare', abilityName: 'Solar Flare', abilityDesc: 'Blinding pillar of sacred fire.', mpCost: 6, dice: '2d10+4', element: 'Light', spellKind: 'attack', rangeSpaces: 5 },
  { id: 'dawn-prophet', name: 'Dawn Prophet', icon: '🌅', description: 'Herald of prophecy calling down judgment from the upper floors.', tier: 4, archetype: 'healer', parentJobIds: ['luminary'], statBonuses: { INT: 4, PER: 3, LUCK: 1 }, perLevelStatGrowth: { INT: 1.2, PER: 0.8, LUCK: 0.2 }, abilityKind: 'spell', abilityId: 'job-prophet-verdict', abilityName: 'Prophetic Verdict', abilityDesc: 'Inevitable beam of dawn light.', mpCost: 8, dice: '3d10+6', element: 'Light', spellKind: 'attack', rangeSpaces: 6 },
  { id: 'radiant-sovereign', name: 'Radiant Sovereign', icon: '☀️', description: 'Sovereign of eternal dawn commanding both creation and judgment.', tier: 5, archetype: 'healer', parentJobIds: ['dawn-prophet'], statBonuses: { INT: 6, PER: 4, LUCK: 2 }, perLevelStatGrowth: { INT: 1.6, PER: 0.9, LUCK: 0.3 }, abilityKind: 'spell', abilityId: 'job-radiant-sovereign-halo', abilityName: 'Sovereign Dawnburst', abilityDesc: 'Cataclysmic solar radiance.', mpCost: 11, dice: '4d12+8', element: 'Light', spellKind: 'attack', rangeSpaces: 6 },

  // ── Mage Branch A (Elemental Destruction) ──
  { id: 'elementalist', name: 'Elementalist', icon: '🔥', description: 'Master of primal elements unleashing volatile bursts of mana.', tier: 2, archetype: 'mage', parentJobIds: ['mage'], statBonuses: { INT: 3 }, perLevelStatGrowth: { INT: 1.1, PER: 0.3 }, abilityKind: 'spell', abilityId: 'job-elementalist-lance', abilityName: 'Inferno Lance', abilityDesc: 'High-heat lance of concentrated elemental fire.', mpCost: 5, dice: '2d8+4', element: 'Fire', spellKind: 'attack', rangeSpaces: 5 },
  { id: 'archmage', name: 'Archmage', icon: '⚡', description: 'High-circle caster bending storms and starfire to their will.', tier: 3, archetype: 'mage', parentJobIds: ['elementalist'], statBonuses: { INT: 4, PER: 1 }, perLevelStatGrowth: { INT: 1.4, PER: 0.4 }, abilityKind: 'spell', abilityId: 'job-archmage-tempest', abilityName: 'Arcane Tempest', abilityDesc: 'Violent vortex of elemental devastation.', mpCost: 7, dice: '3d8+5', element: 'Wind', spellKind: 'attack', rangeSpaces: 5 },
  { id: 'elemental-sage', name: 'Elemental Sage', icon: '🌋', description: 'Transcendent conduit harmonizing all six elements of the Tower.', tier: 4, archetype: 'mage', parentJobIds: ['archmage'], statBonuses: { INT: 6, PER: 2 }, perLevelStatGrowth: { INT: 1.6, PER: 0.6 }, abilityKind: 'spell', abilityId: 'job-sage-cataclysm', abilityName: 'Primal Convergence', abilityDesc: 'Six-element blast tearing through resistances.', mpCost: 9, dice: '4d8+7', element: 'Fire', spellKind: 'attack', rangeSpaces: 6 },
  { id: 'astral-sovereign', name: 'Astral Sovereign', icon: '🌌', description: 'Mythic ruler of mana wielding stellar collapse as a spell.', tier: 5, archetype: 'mage', parentJobIds: ['elemental-sage'], statBonuses: { INT: 8, PER: 3, LUCK: 1 }, perLevelStatGrowth: { INT: 2.0, PER: 0.6, LUCK: 0.2 }, abilityKind: 'spell', abilityId: 'job-astral-sovereign-starfall', abilityName: 'Sovereign Starfall', abilityDesc: 'Summon collapsing starlight upon a foe.', mpCost: 12, dice: '5d10+10', element: 'Fire', spellKind: 'attack', rangeSpaces: 6 },

  // ── Mage Branch B (Arcane Control) ──
  { id: 'arcanist', name: 'Arcanist', icon: '🌀', description: 'Precision scholar weaving dense dark-arcane sigils.', tier: 2, archetype: 'mage', parentJobIds: ['mage'], statBonuses: { INT: 2, PER: 1 }, perLevelStatGrowth: { INT: 1.0, PER: 0.4 }, abilityKind: 'spell', abilityId: 'job-arcanist-sigil', abilityName: 'Gravity Sigil', abilityDesc: 'Crushing arcane pressure focused on one target.', mpCost: 5, dice: '2d8+3', element: 'Dark', spellKind: 'attack', rangeSpaces: 5 },
  { id: 'chronomancer', name: 'Chronomancer', icon: '⏳', description: 'Time-bender accelerating casts and unraveling enemy momentum.', tier: 3, archetype: 'mage', parentJobIds: ['arcanist'], statBonuses: { INT: 3, AGI: 2 }, perLevelStatGrowth: { INT: 1.2, AGI: 0.6 }, abilityKind: 'spell', abilityId: 'job-chrono-rift', abilityName: 'Temporal Rift', abilityDesc: 'Shatters time around a foe for tearing damage.', mpCost: 7, dice: '3d8+4', element: 'Dark', spellKind: 'attack', rangeSpaces: 5 },
  { id: 'void-scholar', name: 'Void Scholar', icon: '🕳️', description: 'Keeper of forbidden abyssal formulas that bypass mortal armor.', tier: 4, archetype: 'mage', parentJobIds: ['chronomancer'], statBonuses: { INT: 5, PER: 3 }, perLevelStatGrowth: { INT: 1.5, PER: 0.7 }, abilityKind: 'spell', abilityId: 'job-void-collapse', abilityName: 'Abyssal Collapse', abilityDesc: 'Imploding void sphere devouring target defenses.', mpCost: 9, dice: '4d8+6', element: 'Dark', spellKind: 'attack', rangeSpaces: 6 },
  { id: 'akashic-monarch', name: 'Akashic Monarch', icon: '📜', description: 'Sovereign of the Tower Records rewriting reality mid-cast.', tier: 5, archetype: 'mage', parentJobIds: ['void-scholar'], statBonuses: { INT: 7, PER: 4, LUCK: 1 }, perLevelStatGrowth: { INT: 1.9, PER: 0.7, LUCK: 0.2 }, abilityKind: 'spell', abilityId: 'job-akashic-erasure', abilityName: 'Akashic Erasure', abilityDesc: 'Rewrites a target out of the battlefield.', mpCost: 12, dice: '5d10+9', element: 'Dark', spellKind: 'attack', rangeSpaces: 6 },

  // ── Archer Branch A (Precision) ──
  { id: 'marksman', name: 'Marksman', icon: '🎯', description: 'Long-range sharpshooter threading lethal shots through any gap.', tier: 2, archetype: 'archer', parentJobIds: ['archer', 'ranger'], statBonuses: { PER: 2, AGI: 1 }, perLevelStatGrowth: { PER: 0.9, AGI: 0.5 }, abilityKind: 'skill', abilityId: 'job-marksman-snipe', abilityName: 'Deadshot Snipe', abilityDesc: 'High-velocity longbow shot from 5 Spaces.', mpCost: 4, dice: '2d6+3', stat: 'PER', rangeSpaces: 5 },
  { id: 'deadeye', name: 'Deadeye', icon: '🦅', description: 'Cold-blooded sniper turning every weak spot into a fatal wound.', tier: 3, archetype: 'archer', parentJobIds: ['marksman'], statBonuses: { PER: 3, AGI: 2 }, perLevelStatGrowth: { PER: 1.1, AGI: 0.7 }, abilityKind: 'skill', abilityId: 'job-deadeye-heartseeker', abilityName: 'Heartseeker Arrow', abilityDesc: 'Pinpoint armor-piercing arrow from 6 Spaces.', mpCost: 5, dice: '2d8+4', stat: 'PER', rangeSpaces: 6 },
  { id: 'hawkeye-master', name: 'Hawkeye Master', icon: '👁️', description: 'Legendary bow-saint whose gaze spans the entire arena.', tier: 4, archetype: 'archer', parentJobIds: ['deadeye'], statBonuses: { PER: 4, AGI: 3, LUCK: 1 }, perLevelStatGrowth: { PER: 1.3, AGI: 0.7, LUCK: 0.2 }, abilityKind: 'skill', abilityId: 'job-hawkeye-meteor', abilityName: 'Railshot Arrow', abilityDesc: 'Supersonic arrow ripping through targets at 6 Spaces.', mpCost: 7, dice: '3d8+6', stat: 'PER', rangeSpaces: 6 },
  { id: 'horizon-sovereign', name: 'Horizon Sovereign', icon: '🌠', description: 'Mythic sovereign of the bow whose arrows never miss their fated mark.', tier: 5, archetype: 'archer', parentJobIds: ['hawkeye-master'], statBonuses: { PER: 6, AGI: 4, LUCK: 2 }, perLevelStatGrowth: { PER: 1.6, AGI: 0.9, LUCK: 0.3 }, abilityKind: 'skill', abilityId: 'job-horizon-sovereign-shot', abilityName: 'Horizon Obliteration', abilityDesc: 'Sovereign arrow crossing the entire battlefield.', mpCost: 10, dice: '4d10+9', stat: 'PER', rangeSpaces: 7 },

  // ── Archer Branch B (Mobility/Volley) ──
  { id: 'windstrider', name: 'Windstrider', icon: '🍃', description: 'Agile skirmisher loosing rapid arrows on the move.', tier: 2, archetype: 'archer', parentJobIds: ['archer', 'ranger', 'rogue'], statBonuses: { AGI: 2, PER: 1 }, perLevelStatGrowth: { AGI: 0.9, PER: 0.5 }, abilityKind: 'skill', abilityId: 'job-windstrider-volley', abilityName: 'Gale Twin-Shot', abilityDesc: 'Twin rapid-fire arrows carried by wind.', mpCost: 4, dice: '2d6+3', stat: 'AGI', rangeSpaces: 4 },
  { id: 'stormbow', name: 'Stormbow', icon: '🌪️', description: 'Tempest archer unleashing hurricane-speed volleys.', tier: 3, archetype: 'archer', parentJobIds: ['windstrider'], statBonuses: { AGI: 3, PER: 2 }, perLevelStatGrowth: { AGI: 1.1, PER: 0.7 }, abilityKind: 'skill', abilityId: 'job-stormbow-barrage', abilityName: 'Cyclone Barrage', abilityDesc: 'Whirlwind arrow flurry at 5 Spaces.', mpCost: 5, dice: '2d8+4', stat: 'AGI', rangeSpaces: 5 },
  { id: 'gale-ranger', name: 'Gale Ranger', icon: '💨', description: 'Phantom of the wind dancing past every counterattack.', tier: 4, archetype: 'archer', parentJobIds: ['stormbow'], statBonuses: { AGI: 5, PER: 3 }, perLevelStatGrowth: { AGI: 1.4, PER: 0.8 }, abilityKind: 'skill', abilityId: 'job-galeranger-typhoon', abilityName: 'Typhoon Volley', abilityDesc: 'Relentless storm of wind-forged arrows.', mpCost: 7, dice: '3d8+5', stat: 'AGI', rangeSpaces: 5 },
  { id: 'tempest-monarch', name: 'Tempest Monarch', icon: '⚡', description: 'Sovereign of living storms raining thunderbolts from a drawn string.', tier: 5, archetype: 'archer', parentJobIds: ['gale-ranger'], statBonuses: { AGI: 6, PER: 4, LUCK: 2 }, perLevelStatGrowth: { AGI: 1.6, PER: 0.9, LUCK: 0.3 }, abilityKind: 'skill', abilityId: 'job-tempest-monarch-storm', abilityName: 'Tempest Sovereign Rain', abilityDesc: 'Sky-shattering storm arrow barrage.', mpCost: 10, dice: '4d10+8', stat: 'AGI', rangeSpaces: 6 },

  // ── Hybrid 1: Warrior + Mage ──
  { id: 'spellblade', name: 'Spellblade', icon: '⚡', description: 'Hybrid swordsman infusing steel edges with volatile elemental mana.', tier: 2, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['warrior', 'mage'], statBonuses: { STR: 2, INT: 2 }, perLevelStatGrowth: { STR: 0.7, INT: 0.7 }, abilityKind: 'skill', abilityId: 'job-spellblade-slash', abilityName: 'Arcane Edge', abilityDesc: 'Mana-charged sword slash cleaving through armor.', mpCost: 4, dice: '2d6+4', stat: 'STR', rangeSpaces: 2 },
  { id: 'runelord', name: 'Runelord', icon: '🔷', description: 'Inscriber of combat runes amplifying both blade and spell.', tier: 3, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['spellblade'], statBonuses: { STR: 3, INT: 3 }, perLevelStatGrowth: { STR: 0.9, INT: 0.9 }, abilityKind: 'skill', abilityId: 'job-runelord-burst', abilityName: 'Runic Detonation', abilityDesc: 'Etches an explosive rune on impact.', mpCost: 6, dice: '2d8+5', stat: 'INT', rangeSpaces: 2 },
  { id: 'arcane-blademaster', name: 'Arcane Blademaster', icon: '🌌', description: 'Duelist of astral sword-waves marrying martial perfection with high magic.', tier: 4, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['runelord'], statBonuses: { STR: 4, INT: 4 }, perLevelStatGrowth: { STR: 1.1, INT: 1.1 }, abilityKind: 'skill', abilityId: 'job-arcaneblade-wave', abilityName: 'Astral Sword Wave', abilityDesc: 'Projects a crescent of condensed mana steel.', mpCost: 8, dice: '3d8+6', stat: 'STR', rangeSpaces: 3 },
  { id: 'sovereign-of-runes', name: 'Sovereign of Runes', icon: '👑', description: 'Mythic hybrid monarch commanding both the sword and the arcane.', tier: 5, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['arcane-blademaster'], statBonuses: { STR: 6, INT: 6 }, perLevelStatGrowth: { STR: 1.4, INT: 1.4 }, abilityKind: 'skill', abilityId: 'job-rune-sovereign-eclipse', abilityName: 'Runic Eclipse', abilityDesc: 'Sovereign fusion of blade and starfire.', mpCost: 11, dice: '4d10+9', stat: 'STR', rangeSpaces: 3 },

  // ── Hybrid 2: Warrior + Healer ──
  { id: 'war-cleric', name: 'War Cleric', icon: '⚜️', description: 'Battle-mender pairing heavy frontline strikes with sacred restoration.', tier: 2, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['warrior', 'healer', 'paladin'], statBonuses: { STR: 2, INT: 1, VIT: 1 }, perLevelStatGrowth: { STR: 0.6, VIT: 0.4, INT: 0.4 }, abilityKind: 'spell', abilityId: 'job-warcleric-smite', abilityName: 'Sacred Smite', abilityDesc: 'Holy war-strike infused with radiant light.', mpCost: 4, dice: '2d6+3', element: 'Light', spellKind: 'attack', rangeSpaces: 2 },
  { id: 'templar', name: 'Templar', icon: '🛡️', description: 'Consecrated vanguard shielding allies while purging foes.', tier: 3, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['war-cleric'], statBonuses: { STR: 2, VIT: 2, INT: 2 }, perLevelStatGrowth: { STR: 0.7, VIT: 0.6, INT: 0.5 }, abilityKind: 'spell', abilityId: 'job-templar-aegis', abilityName: 'Templar Mend', abilityDesc: 'Frontline battle-heal keeping the vanguard unbroken.', mpCost: 6, dice: '2d8+5', element: 'Light', spellKind: 'heal', rangeSpaces: 4 },
  { id: 'crusader-saint', name: 'Crusader Saint', icon: '⚔️', description: 'Radiant war-saint radiating both unyielding steel and miracles.', tier: 4, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['templar'], statBonuses: { STR: 3, VIT: 3, INT: 2 }, perLevelStatGrowth: { STR: 0.9, VIT: 0.7, INT: 0.6 }, abilityKind: 'spell', abilityId: 'job-crusader-judgment', abilityName: 'Crusader Judgment', abilityDesc: 'Descending pillar of holy steel.', mpCost: 8, dice: '3d8+6', element: 'Light', spellKind: 'attack', rangeSpaces: 3 },
  { id: 'divine-vanguard', name: 'Divine Vanguard', icon: '👑', description: 'Mythic champion of sacred war and eternal sanctuary.', tier: 5, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['crusader-saint'], statBonuses: { STR: 5, VIT: 4, INT: 3 }, perLevelStatGrowth: { STR: 1.1, VIT: 0.9, INT: 0.8 }, abilityKind: 'spell', abilityId: 'job-divine-vanguard-wrath', abilityName: 'Divine Sovereign Wrath', abilityDesc: 'Apex judgment of heaven and steel.', mpCost: 11, dice: '4d10+8', element: 'Light', spellKind: 'attack', rangeSpaces: 4 },

  // ── Hybrid 3: Warrior + Archer ──
  { id: 'blade-dancer', name: 'Blade Dancer', icon: '🌪️', description: 'Acrobatic hybrid seamlessly blending melee flurries with thrown/ranged strikes.', tier: 2, archetype: 'hybrid', hybridSecondaryArchetype: 'archer', parentJobIds: ['warrior', 'archer', 'rogue'], statBonuses: { STR: 1, AGI: 2, PER: 1 }, perLevelStatGrowth: { STR: 0.6, AGI: 0.8 }, abilityKind: 'skill', abilityId: 'job-bladedancer-step', abilityName: 'Whirlwind Cut', abilityDesc: 'Flowing slash-and-step strike.', mpCost: 4, dice: '2d6+3', stat: 'AGI', rangeSpaces: 2 },
  { id: 'skirmisher-lord', name: 'Skirmisher Lord', icon: '⚔️', description: 'Master of mid-range combat dictating tempo across the grid.', tier: 3, archetype: 'hybrid', hybridSecondaryArchetype: 'archer', parentJobIds: ['blade-dancer'], statBonuses: { STR: 2, AGI: 3, PER: 1 }, perLevelStatGrowth: { STR: 0.8, AGI: 1.0 }, abilityKind: 'skill', abilityId: 'job-skirmisher-flurry', abilityName: 'Tempest Skirmish', abilityDesc: 'Blistering twin-tempo strike.', mpCost: 6, dice: '2d8+5', stat: 'AGI', rangeSpaces: 3 },
  { id: 'phantom-duelist', name: 'Phantom Duelist', icon: '💨', description: 'Afterimage specialist striking from impossible angles.', tier: 4, archetype: 'hybrid', hybridSecondaryArchetype: 'archer', parentJobIds: ['skirmisher-lord'], statBonuses: { STR: 3, AGI: 4, PER: 1 }, perLevelStatGrowth: { STR: 0.9, AGI: 1.3 }, abilityKind: 'skill', abilityId: 'job-phantom-cross', abilityName: 'Phantom Cross-Slash', abilityDesc: 'Afterimage assault cutting from two directions.', mpCost: 8, dice: '3d8+6', stat: 'AGI', rangeSpaces: 3 },
  { id: 'sovereign-of-steel-and-wind', name: 'Sovereign of Steel & Wind', icon: '👑', description: 'Mythic storm-duelist untouched by blades and arrows alike.', tier: 5, archetype: 'hybrid', hybridSecondaryArchetype: 'archer', parentJobIds: ['phantom-duelist'], statBonuses: { STR: 5, AGI: 5, PER: 2 }, perLevelStatGrowth: { STR: 1.2, AGI: 1.6 }, abilityKind: 'skill', abilityId: 'job-steelwind-sovereign', abilityName: 'Sovereign Gale Slash', abilityDesc: 'Apex fusion of steel and hurricane speed.', mpCost: 10, dice: '4d10+9', stat: 'AGI', rangeSpaces: 4 },

  // ── Hybrid 4: Archer + Mage ──
  { id: 'arcane-archer', name: 'Arcane Archer', icon: '🏹', description: 'Spell-fletcher loosing mana-imbued arrows across the battlefield.', tier: 2, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['archer', 'mage', 'ranger'], statBonuses: { PER: 2, INT: 2 }, perLevelStatGrowth: { PER: 0.7, INT: 0.7 }, abilityKind: 'skill', abilityId: 'job-arcanearcher-arrow', abilityName: 'Mana-Tipped Arrow', abilityDesc: 'Arcane bolt loosed from a bow at 5 Spaces.', mpCost: 4, dice: '2d6+4', stat: 'PER', rangeSpaces: 5 },
  { id: 'starbow', name: 'Starbow', icon: '✨', description: 'Astral marksman drawing constellations onto the bowstring.', tier: 3, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['arcane-archer'], statBonuses: { PER: 3, INT: 3 }, perLevelStatGrowth: { PER: 0.9, INT: 0.9 }, abilityKind: 'spell', abilityId: 'job-starbow-lance', abilityName: 'Starlight Arrow', abilityDesc: 'Luminous mana arrow piercing defenses at 6 Spaces.', mpCost: 6, dice: '2d8+5', element: 'Light', spellKind: 'attack', rangeSpaces: 6 },
  { id: 'astral-marksman', name: 'Astral Marksman', icon: '🌌', description: 'Cosmic sniper firing singularities across the arena.', tier: 4, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['starbow'], statBonuses: { PER: 4, INT: 4 }, perLevelStatGrowth: { PER: 1.1, INT: 1.1 }, abilityKind: 'spell', abilityId: 'job-astralmarksman-comet', abilityName: 'Comet Volley', abilityDesc: 'Blazing comet arrow striking at 6 Spaces.', mpCost: 8, dice: '3d8+6', element: 'Fire', spellKind: 'attack', rangeSpaces: 6 },
  { id: 'celestial-bowmaster', name: 'Celestial Bowmaster', icon: '🌠', description: 'Mythic sovereign of spellcraft and archery.', tier: 5, archetype: 'hybrid', hybridSecondaryArchetype: 'mage', parentJobIds: ['astral-marksman'], statBonuses: { PER: 6, INT: 6 }, perLevelStatGrowth: { PER: 1.4, INT: 1.4 }, abilityKind: 'spell', abilityId: 'job-celestial-bow-nova', abilityName: 'Celestial Supernova Shot', abilityDesc: 'Sovereign arrow of pure astral fire.', mpCost: 11, dice: '4d10+9', element: 'Fire', spellKind: 'attack', rangeSpaces: 7 },

  // ── Hybrid 5: Archer + Healer ──
  { id: 'field-warden', name: 'Field Warden', icon: '🌿', description: 'Wilderness guardian mending allies while covering flanks with keen arrows.', tier: 2, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['archer', 'healer', 'ranger'], statBonuses: { PER: 2, INT: 1, AGI: 1 }, perLevelStatGrowth: { PER: 0.6, AGI: 0.4, INT: 0.4 }, abilityKind: 'spell', abilityId: 'job-warden-balm', abilityName: 'Verdant Balm', abilityDesc: 'Swift nature-infused mend from range.', mpCost: 4, dice: '2d6+3', element: 'Light', spellKind: 'heal', rangeSpaces: 5 },
  { id: 'grove-sentinel', name: 'Grove Sentinel', icon: '🌳', description: 'Spirit-bound archer protecting the party with living wards.', tier: 3, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['field-warden'], statBonuses: { PER: 2, INT: 2, AGI: 2 }, perLevelStatGrowth: { PER: 0.7, AGI: 0.6, INT: 0.5 }, abilityKind: 'skill', abilityId: 'job-grove-thornshot', abilityName: 'Thornbind Shot', abilityDesc: 'Spirit-tipped arrow from 5 Spaces.', mpCost: 5, dice: '2d8+4', stat: 'PER', rangeSpaces: 5 },
  { id: 'spirit-hunter', name: 'Spirit Hunter', icon: '🦋', description: 'Harmonizer of hunt and renewal tracking enemies with luminous arrows.', tier: 4, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['grove-sentinel'], statBonuses: { PER: 3, INT: 3, AGI: 2 }, perLevelStatGrowth: { PER: 0.8, INT: 0.8, AGI: 0.6 }, abilityKind: 'spell', abilityId: 'job-spirithunter-bloom', abilityName: 'Spirit Bloom', abilityDesc: 'Radiant restorative pulse across the battlefield.', mpCost: 8, dice: '3d8+6', element: 'Light', spellKind: 'heal', rangeSpaces: 6 },
  { id: 'verdant-sovereign', name: 'Verdant Sovereign', icon: '🌿', description: 'Mythic sovereign of nature balancing lethal precision with boundless life.', tier: 5, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['spirit-hunter'], statBonuses: { PER: 4, INT: 4, AGI: 4 }, perLevelStatGrowth: { PER: 1.0, INT: 1.0, AGI: 0.8 }, abilityKind: 'skill', abilityId: 'job-verdant-sovereign-arrow', abilityName: 'World-Tree Arrow', abilityDesc: 'Sovereign spirit arrow of primal force.', mpCost: 10, dice: '4d10+8', stat: 'PER', rangeSpaces: 7 },

  // ── Hybrid 6: Mage + Healer ──
  { id: 'mystic-sage', name: 'Mystic Sage', icon: '🔮', description: 'Dual caster weaving elemental destruction alongside restorative light.', tier: 2, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['mage', 'healer'], statBonuses: { INT: 3, PER: 1 }, perLevelStatGrowth: { INT: 1.0, PER: 0.4 }, abilityKind: 'spell', abilityId: 'job-mysticsage-pulse', abilityName: 'Aether Pulse', abilityDesc: 'Balanced wave of pure restorative aether.', mpCost: 5, dice: '2d8+4', element: 'Light', spellKind: 'heal', rangeSpaces: 5 },
  { id: 'aether-bishop', name: 'Aether Bishop', icon: '✨', description: 'Master of luminous mana capable of devastating smites and deep heals.', tier: 3, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['mystic-sage'], statBonuses: { INT: 4, PER: 2 }, perLevelStatGrowth: { INT: 1.2, PER: 0.6 }, abilityKind: 'spell', abilityId: 'job-aetherbishop-lance', abilityName: 'Aether Lance', abilityDesc: 'Piercing lance of refined mana.', mpCost: 7, dice: '3d8+5', element: 'Light', spellKind: 'attack', rangeSpaces: 5 },
  { id: 'soul-weaver', name: 'Soul Weaver', icon: '💠', description: 'Loom-keeper of spirit threads mending wounds and unraveling foes.', tier: 4, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['aether-bishop'], statBonuses: { INT: 5, PER: 3 }, perLevelStatGrowth: { INT: 1.4, PER: 0.8 }, abilityKind: 'spell', abilityId: 'job-soulweaver-mend', abilityName: 'Soul Stitch', abilityDesc: 'Deep spiritual restoration mending grievous wounds.', mpCost: 9, dice: '4d8+7', element: 'Light', spellKind: 'heal', rangeSpaces: 6 },
  { id: 'transcendent-oracle', name: 'Transcendent Oracle', icon: '🌌', description: 'Mythic sovereign uniting arcane omniscience with celestial grace.', tier: 5, archetype: 'hybrid', hybridSecondaryArchetype: 'healer', parentJobIds: ['soul-weaver'], statBonuses: { INT: 7, PER: 4, LUCK: 1 }, perLevelStatGrowth: { INT: 1.8, PER: 0.8, LUCK: 0.2 }, abilityKind: 'spell', abilityId: 'job-transcendent-oracle-ray', abilityName: 'Transcendent Convergence', abilityDesc: 'Apex ray of unified arcane and sacred light.', mpCost: 12, dice: '5d10+10', element: 'Light', spellKind: 'attack', rangeSpaces: 6 },
];

export const BUILT_IN_JOB_CATALOG: JobDefinition[] = [
  ...STARTER_JOB_CATALOG,
  ...LEGACY_STARTER_JOBS,
  ...ADVANCED_JOB_SEEDS.map(buildAdvancedJob),
];

export function getFullJobCatalog(customJobs?: JobDefinition[]): JobDefinition[] {
  const byId = new Map<string, JobDefinition>();
  for (const job of BUILT_IN_JOB_CATALOG) {
    byId.set(job.id.toLowerCase(), job);
  }
  for (const cj of customJobs || []) {
    if (!cj?.id) continue;
    const tier = (cj.tier && cj.tier >= 1 && cj.tier <= 5 ? cj.tier : 1) as JobTier;
    byId.set(cj.id.toLowerCase(), {
      ...cj,
      tier,
      maxJobLevel: cj.maxJobLevel || JOB_TIER_META[tier].maxJobLevel,
      breakthrough: cj.breakthrough || getBreakthroughSpecForTier(tier),
      isCustom: true,
    });
  }
  return Array.from(byId.values());
}

export function findJobById(jobId: string | null | undefined, customJobs?: JobDefinition[]): JobDefinition | null {
  const key = String(jobId || '').trim().toLowerCase();
  if (!key) return null;
  const catalog = getFullJobCatalog(customJobs);
  return catalog.find((j) => j.id.toLowerCase() === key) || null;
}

export function getChildJobs(parentJobId: string, customJobs?: JobDefinition[]): JobDefinition[] {
  const key = String(parentJobId || '').trim().toLowerCase();
  if (!key) return [];
  const catalog = getFullJobCatalog(customJobs);
  return catalog.filter((j) => (j.parentJobIds || []).some((pid) => pid.toLowerCase() === key));
}

export function findRootJobId(jobId: string, customJobs?: JobDefinition[]): string {
  const visited = new Set<string>();
  let current = findJobById(jobId, customJobs);
  if (!current) return String(jobId || '').trim().toLowerCase();
  while (current && (current.tier || 1) > 1 && (current.parentJobIds || []).length > 0) {
    const cid = current.id.toLowerCase();
    if (visited.has(cid)) break;
    visited.add(cid);
    const parent = findJobById(current.parentJobIds![0], customJobs);
    if (!parent) break;
    current = parent;
  }
  return current.id;
}

export function resolveJobDefinition(rawNameOrId: string, customJobs?: JobDefinition[]): JobDefinition {
  const cleaned = String(rawNameOrId || '').trim();
  let normalized = cleaned.toLowerCase().replace(/\s+job$/i, '').trim();
  if (normalized === 'ranger') normalized = 'archer';
  const catalog = getFullJobCatalog(customJobs);
  const found = catalog.find(
    (j) => j.id.toLowerCase() === normalized || j.name.toLowerCase() === normalized,
  );
  if (found) {
    return {
      ...found,
      statBonuses: { ...found.statBonuses },
      ...(found.perLevelStatGrowth ? { perLevelStatGrowth: { ...found.perLevelStatGrowth } } : {}),
      ...(found.starterSkill ? { starterSkill: { ...found.starterSkill } } : {}),
      ...(found.starterSpell ? { starterSpell: { ...found.starterSpell } } : {}),
      ...(found.milestones ? { milestones: found.milestones.map((m) => ({ ...m })) } : {}),
    };
  }
  const displayName = cleaned
    ? cleaned.replace(/\s+job$/i, '').replace(/\b\w/g, (c) => c.toUpperCase())
    : 'Adventurer';
  const id = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-job';
  const [midPassive, capPassive] = buildDefaultJobPassives(id, displayName, 1, 'custom');
  return {
    id,
    name: displayName,
    icon: '🌟',
    description: `Awakened ${displayName} discipline unlocked in the Tower.`,
    tier: 1,
    archetype: 'custom',
    parentJobIds: [],
    maxJobLevel: 10,
    statBonuses: { STR: 1 },
    perLevelStatGrowth: { STR: 0.5, VIT: 0.5 },
    breakthrough: getBreakthroughSpecForTier(1),
    starterSkill: {
      id: `job-${id}-mastery`,
      name: `${displayName} Mastery`,
      description: `Signature technique of the ${displayName} job.`,
      mpCost: 2,
      diceFormula: '1d6+2',
      rangeSpaces: 1,
      stat: 'STR',
    },
    milestones: [
      {
        jobLevel: 1,
        skill: {
          id: `job-${id}-mastery`,
          name: `${displayName} Mastery`,
          description: `Signature technique of the ${displayName} job.`,
          stat: 'STR',
          mpCost: 2,
          diceFormula: '1d6+2',
          rangeSpaces: 1,
        },
      },
      { jobLevel: 5, passive: midPassive },
      { jobLevel: 10, passive: capPassive },
    ],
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
