import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  JOB_TIER_META,
  buildDefaultJobPassives,
  findJobById,
  getBreakthroughSpecForTier,
  type JobArchetype,
  type JobDefinition,
  type JobTier,
  type SpellElement,
} from '../../../shared';

export interface CustomJobCraftInput {
  concept: string;
  tier?: JobTier;
  parentJobIds?: string[];
  archetype?: JobArchetype;
  exclusiveToCharacterId?: string | null;
  mode?: 'ai' | 'local';
}

export interface CustomJobCraftResult {
  job: JobDefinition;
  usedFallback: boolean;
  modelUsed?: string;
  warning?: string;
}

const AI_JOB_SCHEMA = z.object({
  name: z.string().min(2).max(48),
  icon: z.string().min(1).max(8).optional(),
  description: z.string().min(6).max(240),
  archetype: z.enum(['warrior', 'healer', 'mage', 'archer', 'hybrid', 'custom']).optional(),
  statBonuses: z.record(z.number()).optional(),
  perLevelStatGrowth: z.record(z.number()).optional(),
  abilityKind: z.enum(['skill', 'spell']),
  abilityName: z.string().min(2).max(48),
  abilityDescription: z.string().min(4).max(200),
  mpCost: z.number().int().min(1).max(20),
  diceFormula: z.string().min(2).max(24),
  rangeSpaces: z.number().int().min(1).max(7).optional(),
  stat: z.enum(['STR', 'AGI', 'VIT', 'INT', 'PER', 'LUCK']).optional(),
  element: z.enum(['Fire', 'Water', 'Wind', 'Earth', 'Light', 'Dark']).optional(),
  spellKind: z.enum(['attack', 'heal', 'buff']).optional(),
  midPassiveName: z.string().min(2).max(48).optional(),
  midPassiveDescription: z.string().min(4).max(200).optional(),
  capPassiveName: z.string().min(2).max(48).optional(),
  capPassiveDescription: z.string().min(4).max(200).optional(),
});

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function slugify(str: string): string {
  return (
    String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `custom-job-${Date.now().toString(36)}`
  );
}

function inferArchetypeFromConcept(
  concept: string,
  explicit?: JobArchetype,
  parentJobIds?: string[],
): JobArchetype {
  if (explicit) return explicit;
  const lc = concept.toLowerCase();
  const hasMagic = /\b(mage|arcane|necro|shadow|fire|ice|frost|storm|rune|void|astral|spell|summon)\b/.test(lc);
  const hasHeal = /\b(heal|cleric|priest|saint|bard|mend|holy|light|paladin|spirit|druid|medic)\b/.test(lc);
  const hasBow = /\b(arch|bow|sniper|gun|rifle|ranger|hunt|arrow|sharpshooter)\b/.test(lc);
  const hasMelee = /\b(sword|blade|katana|ronin|knight|warrior|berserk|spear|axe|monk|brawler|samurai|assassin|duelist|vanguard|gladiator)\b/.test(lc);
  const count = [hasMagic, hasHeal, hasBow, hasMelee].filter(Boolean).length;
  if (count >= 2) return 'hybrid';

  const parentArch = (parentJobIds || [])
    .map((pid) => findJobById(pid)?.archetype)
    .find((a): a is JobArchetype => Boolean(a && a !== 'custom'));

  const detected: JobArchetype | null = hasBow
    ? 'archer'
    : hasHeal
      ? 'healer'
      : hasMagic
        ? 'mage'
        : hasMelee
          ? 'warrior'
          : null;

  if (detected && parentArch && parentArch !== 'hybrid' && detected !== parentArch) {
    return 'hybrid';
  }
  return detected || parentArch || 'custom';
}

function inferElementFromConcept(concept: string): SpellElement {
  const lc = concept.toLowerCase();
  if (/\b(shadow|necro|void|dark|abyss|death|blood|cursed)\b/.test(lc)) return 'Dark';
  if (/\b(holy|light|saint|dawn|solar|divine|radiant)\b/.test(lc)) return 'Light';
  if (/\b(ice|frost|water|tide|ocean|aqua)\b/.test(lc)) return 'Water';
  if (/\b(wind|storm|tempest|gale|lightning|thunder)\b/.test(lc)) return 'Wind';
  if (/\b(earth|stone|iron|golem|sand|terra|nature|grove)\b/.test(lc)) return 'Earth';
  return 'Fire';
}

export function buildLocalCustomJobDraft(input: CustomJobCraftInput): JobDefinition {
  const concept = String(input.concept || 'Tower Specialist').trim();
  const tier = (input.tier && input.tier >= 1 && input.tier <= 5 ? input.tier : 1) as JobTier;
  const meta = JOB_TIER_META[tier];
  const arch = inferArchetypeFromConcept(concept, input.archetype, input.parentJobIds);
  const element = inferElementFromConcept(concept);

  // Build concise display name from first 2-3 significant words
  const words = concept
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(who|that|with|and|the|for|from|into|uses|wields|can)$/i.test(w))
    .slice(0, 3);
  const name = (words.length > 0 ? words.join(' ') : 'Custom Vanguard').replace(/\b\w/g, (c) => c.toUpperCase());
  const id = `custom-${slugify(name)}`;
  const icon =
    arch === 'archer' ? '🏹' : arch === 'mage' ? '🔮' : arch === 'healer' ? '✨' : arch === 'hybrid' ? '⚡' : '⚔️';

  const statBonuses: Record<string, number> =
    arch === 'mage'
      ? { INT: tier + 1, PER: Math.max(1, Math.floor(tier / 2)) }
      : arch === 'healer'
        ? { INT: tier, PER: tier }
        : arch === 'archer'
          ? { PER: tier, AGI: tier }
          : arch === 'hybrid'
            ? { STR: tier, INT: tier }
            : { STR: tier + 1, VIT: tier };

  const perLevelStatGrowth: Record<string, number> =
    arch === 'mage'
      ? { INT: Number((0.7 + tier * 0.25).toFixed(2)), PER: Number((0.3 + tier * 0.1).toFixed(2)) }
      : arch === 'healer'
        ? { INT: Number((0.6 + tier * 0.2).toFixed(2)), PER: Number((0.4 + tier * 0.15).toFixed(2)) }
        : arch === 'archer'
          ? { PER: Number((0.55 + tier * 0.2).toFixed(2)), AGI: Number((0.45 + tier * 0.2).toFixed(2)) }
          : arch === 'hybrid'
            ? { STR: Number((0.5 + tier * 0.2).toFixed(2)), INT: Number((0.5 + tier * 0.2).toFixed(2)) }
            : { STR: Number((0.6 + tier * 0.25).toFixed(2)), VIT: Number((0.4 + tier * 0.15).toFixed(2)) };

  const diceByTier = ['', '1d8+2', '2d6+4', '2d8+5', '3d8+6', '4d10+8'][tier] || '1d8+2';
  const mpByTier = [0, 3, 5, 7, 9, 11][tier] || 3;
  const isSpell = arch === 'mage' || arch === 'healer';
  const abilityId = `job-${id}-sig`;
  const [midPassive, capPassive] = buildDefaultJobPassives(id, name, tier, arch, arch === 'hybrid' ? 'mage' : undefined);
  const midLv = Math.floor(meta.maxJobLevel / 2);

  const cleanConcept = concept.slice(0, 160).trim();
  const archLabel =
    arch === 'hybrid'
      ? 'hybrid martial-arcane'
      : arch === 'warrior'
        ? 'martial vanguard'
        : arch === 'archer'
          ? 'precision marksman'
          : arch === 'healer'
            ? 'restorative support'
            : arch === 'mage'
              ? 'arcane caster'
              : 'specialist';
  const description =
    cleanConcept.toLowerCase() === name.toLowerCase()
      ? `A Tier ${tier} ${archLabel} discipline forged in the Tower, blending ${element} arts with signature combat mastery.`
      : cleanConcept.toLowerCase().startsWith(name.toLowerCase())
        ? cleanConcept
        : `${name}: ${cleanConcept}`;

  return {
    id,
    name,
    icon,
    description,
    tier,
    archetype: arch,
    parentJobIds: tier > 1 ? input.parentJobIds || [] : [],
    maxJobLevel: meta.maxJobLevel,
    statBonuses,
    perLevelStatGrowth,
    breakthrough: getBreakthroughSpecForTier(tier),
    isCustom: true,
    unlocked: true,
    exclusiveToCharacterId: input.exclusiveToCharacterId ?? null,
    ...(isSpell
      ? {
          starterSpell: {
            id: abilityId,
            name: `${name} Surge`,
            element,
            mpCost: mpByTier,
            power: diceByTier,
            description: `Signature ${element} spell of the ${name} discipline.`,
            kind: arch === 'healer' ? 'heal' : 'attack',
            rangeSpaces: 4 + Math.floor(tier / 2),
          },
          milestones: [
            {
              jobLevel: 1,
              spell: {
                id: abilityId,
                name: `${name} Surge`,
                element,
                mpCost: mpByTier,
                power: diceByTier,
                description: `Signature ${element} spell of the ${name} discipline.`,
                kind: arch === 'healer' ? 'heal' : 'attack',
                rangeSpaces: 4 + Math.floor(tier / 2),
              },
            },
            { jobLevel: midLv, passive: midPassive },
            { jobLevel: meta.maxJobLevel, passive: capPassive },
          ],
        }
      : {
          starterSkill: {
            id: abilityId,
            name: `${name} Strike`,
            description: `Signature combat art of the ${name} discipline.`,
            mpCost: mpByTier,
            diceFormula: diceByTier,
            rangeSpaces: arch === 'archer' ? 4 + Math.floor(tier / 2) : 1 + (tier >= 4 ? 1 : 0),
            stat: arch === 'archer' ? 'PER' : 'STR',
          },
          milestones: [
            {
              jobLevel: 1,
              skill: {
                id: abilityId,
                name: `${name} Strike`,
                description: `Signature combat art of the ${name} discipline.`,
                stat: arch === 'archer' ? 'PER' : 'STR',
                mpCost: mpByTier,
                diceFormula: diceByTier,
                rangeSpaces: arch === 'archer' ? 4 + Math.floor(tier / 2) : 1 + (tier >= 4 ? 1 : 0),
              },
            },
            { jobLevel: midLv, passive: midPassive },
            { jobLevel: meta.maxJobLevel, passive: capPassive },
          ],
        }),
  };
}

export async function craftCustomJobWithAi(input: CustomJobCraftInput): Promise<CustomJobCraftResult> {
  const localDraft = buildLocalCustomJobDraft(input);
  if (input.mode === 'local') {
    return { job: localDraft, usedFallback: true };
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return {
      job: localDraft,
      usedFallback: true,
      warning: 'Gemini API key not configured — generated an instant local draft instead.',
    };
  }

  const tier = (input.tier && input.tier >= 1 && input.tier <= 5 ? input.tier : 1) as JobTier;
  const meta = JOB_TIER_META[tier];
  const models = Array.from(
    new Set([process.env.GEMINI_MODEL || 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean)),
  );
  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    `Design a balanced Korean manhwa Tower RPG Job for Tier ${tier} (${meta.label}, max Job Lv ${meta.maxJobLevel}).`,
    `Concept: ${input.concept}`,
    `Parent jobs: ${(input.parentJobIds || []).join(', ') || 'None (Starter)'}`,
    'Return ONLY raw JSON matching: { name, icon, description, archetype ("warrior"|"healer"|"mage"|"archer"|"hybrid"|"custom"), statBonuses (object of STR/AGI/VIT/INT/PER/LUCK integers), perLevelStatGrowth (object of decimals summing ~1.0 to 2.8), abilityKind ("skill"|"spell"), abilityName, abilityDescription, mpCost (int), diceFormula (e.g. "2d6+4"), rangeSpaces (1-7), stat, element ("Fire"|"Water"|"Wind"|"Earth"|"Light"|"Dark"), spellKind ("attack"|"heal"|"buff"), midPassiveName, midPassiveDescription, capPassiveName, capPassiveDescription }.',
  ].join('\n');

  let lastErr = '';
  for (const model of models) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json' },
        }),
        22_000,
        `Gemini (${model})`,
      );
      const rawText = String(response.text || '').trim().replace(/^```json\s*|\s*```$/g, '');
      const parsed = AI_JOB_SCHEMA.safeParse(JSON.parse(rawText));
      if (!parsed.success) {
        lastErr = 'Invalid JSON structure from Gemini';
        continue;
      }
      const d = parsed.data;
      const id = `custom-${slugify(d.name)}`;
      const arch = d.archetype || localDraft.archetype || 'custom';
      const [baseMid, baseCap] = buildDefaultJobPassives(id, d.name, tier, arch, arch === 'hybrid' ? 'mage' : undefined);
      const midPassive = {
        ...baseMid,
        name: d.midPassiveName || baseMid.name,
        description: d.midPassiveDescription || baseMid.description,
      };
      const capPassive = {
        ...baseCap,
        name: d.capPassiveName || baseCap.name,
        description: d.capPassiveDescription || baseCap.description,
      };
      const midLv = Math.floor(meta.maxJobLevel / 2);
      const abilityId = `job-${id}-sig`;
      const job: JobDefinition = {
        id,
        name: d.name,
        icon: d.icon || localDraft.icon,
        description: d.description,
        tier,
        archetype: arch,
        parentJobIds: tier > 1 ? input.parentJobIds || [] : [],
        maxJobLevel: meta.maxJobLevel,
        statBonuses: d.statBonuses && Object.keys(d.statBonuses).length > 0 ? d.statBonuses : localDraft.statBonuses,
        perLevelStatGrowth:
          d.perLevelStatGrowth && Object.keys(d.perLevelStatGrowth).length > 0
            ? d.perLevelStatGrowth
            : localDraft.perLevelStatGrowth,
        breakthrough: getBreakthroughSpecForTier(tier),
        isCustom: true,
        unlocked: true,
        exclusiveToCharacterId: input.exclusiveToCharacterId ?? null,
        ...(d.abilityKind === 'spell'
          ? {
              starterSpell: {
                id: abilityId,
                name: d.abilityName,
                element: d.element || 'Fire',
                mpCost: d.mpCost,
                power: d.diceFormula,
                description: d.abilityDescription,
                kind: d.spellKind || 'attack',
                rangeSpaces: d.rangeSpaces ?? 4,
              },
              milestones: [
                {
                  jobLevel: 1,
                  spell: {
                    id: abilityId,
                    name: d.abilityName,
                    element: d.element || 'Fire',
                    mpCost: d.mpCost,
                    power: d.diceFormula,
                    description: d.abilityDescription,
                    kind: d.spellKind || 'attack',
                    rangeSpaces: d.rangeSpaces ?? 4,
                  },
                },
                { jobLevel: midLv, passive: midPassive },
                { jobLevel: meta.maxJobLevel, passive: capPassive },
              ],
            }
          : {
              starterSkill: {
                id: abilityId,
                name: d.abilityName,
                description: d.abilityDescription,
                mpCost: d.mpCost,
                diceFormula: d.diceFormula,
                rangeSpaces: d.rangeSpaces ?? 1,
                stat: d.stat || 'STR',
              },
              milestones: [
                {
                  jobLevel: 1,
                  skill: {
                    id: abilityId,
                    name: d.abilityName,
                    description: d.abilityDescription,
                    stat: d.stat || 'STR',
                    mpCost: d.mpCost,
                    diceFormula: d.diceFormula,
                    rangeSpaces: d.rangeSpaces ?? 1,
                  },
                },
                { jobLevel: midLv, passive: midPassive },
                { jobLevel: meta.maxJobLevel, passive: capPassive },
              ],
            }),
      };
      return { job, usedFallback: false, modelUsed: model };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    job: localDraft,
    usedFallback: true,
    warning: `AI unavailable (${lastErr || 'timeout'}) — generated a deterministic local draft instead.`,
  };
}
