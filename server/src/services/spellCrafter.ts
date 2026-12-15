import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  clampSpellToFloor,
  computeStatModifier,
  getSpellCategory,
  getSpellCraftLimits,
  normalizeSpellElement,
  type AttackArea,
  type Character,
  type ChestTier,
  type Spell,
  type SpellElement,
  type UnitEffectKind,
  type UnitEffectSpec,
} from '../../../shared';

export interface SpellResonanceRoll {
  tier: ChestTier;
  rawRoll: number;
  intBonus: number;
  luckSurge: number;
  totalScore: number;
  usedAi: boolean;
}

const DICE_LADDER = [
  '1d4+1',
  '1d6+2',
  '1d8+2',
  '2d6+2',
  '2d8+2',
  '2d10+4',
  '3d8+4',
  '3d10+6',
  '3d12+6',
  '4d12+8',
  '6d12+12',
  '8d12+16',
];

function inferElementFromPrompt(prompt: string, preferredElement?: string): SpellElement {
  if (preferredElement && preferredElement !== 'Auto') {
    return normalizeSpellElement(preferredElement);
  }
  const p = prompt.toLowerCase();
  if (/fire|flame|blaze|burn|phoenix|inferno|ember|pyro|lava|meteor|scorch/.test(p)) return 'Fire';
  if (/water|ice|frost|freeze|aqua|wave|rain|tidal|mist|shinsu|glacier/.test(p)) return 'Water';
  if (/wind|gale|storm|tempest|lightning|thunder|cyclone|zephyr|slash|blade|air/.test(p)) return 'Wind';
  if (/earth|stone|rock|quake|tremor|crystal|metal|iron|terra|wall|bastion/.test(p)) return 'Earth';
  if (/dark|shadow|void|abyss|necrom|eclipse|curse|poison|venom|night|drain/.test(p)) return 'Dark';
  if (/light|holy|heal|mend|radiant|sun|star|sanctuary|dawn|bless|ward|smite/.test(p)) return 'Light';
  return 'Light';
}

function inferEffectFromPrompt(prompt: string, element: SpellElement, isUtility: boolean): UnitEffectKind | null {
  const p = prompt.toLowerCase();
  if (/burn|ignite|scorch|flame|blaze/.test(p)) return 'burn';
  if (/poison|venom|toxic|acid|plague/.test(p)) return 'poison';
  if (/stun|paralyze|shock|daze|stagger/.test(p)) return 'stun';
  if (/slow|frost|freeze|chill|bind|snare/.test(p)) return 'slow';
  if (/armor|shatter|crack|pierce|rend|break/.test(p)) return 'armor_break';
  if (/weaken|curse|wither|sap|drain/.test(p)) return 'weaken';
  if (/shield|barrier|aegis|guard|ward|protect|deflect/.test(p)) return 'shield';
  if (/regen|mend|bloom|renew|soothe/.test(p)) return 'regen';
  if (/haste|quick|speed|swift|dash|tempo/.test(p)) return 'haste';
  if (/empower|fury|rage|boost|strengthen/.test(p)) return 'empower';

  if (isUtility) {
    return element === 'Light' || element === 'Water' ? 'regen' : 'shield';
  }
  return null;
}

function scoreToTier(score: number): ChestTier {
  if (score >= 104) return 'Mythic';
  if (score >= 92) return 'Legendary';
  if (score >= 76) return 'Epic';
  if (score >= 54) return 'Rare';
  if (score >= 30) return 'Uncommon';
  return 'Common';
}

function tierRank(tier: ChestTier): number {
  const order: ChestTier[] = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
  return Math.max(0, order.indexOf(tier));
}

function formatAreaLabel(area: AttackArea): string {
  switch (area) {
    case 'single':
      return 'Single Target';
    case 'cleave_3':
      return 'Cleave 3';
    case 'line_3':
      return 'Line 3';
    case 'around_1':
      return 'Aura (1 Sp)';
    case 'around_2':
      return 'Aura (2 Sp)';
    case 'ranged_aoe':
      return '2×2 AoE';
    default:
      return 'Single Target';
  }
}

function formatAreaPhrase(area: AttackArea): string {
  switch (area) {
    case 'cleave_3':
      return 'in a sweeping cleave';
    case 'line_3':
      return 'in a piercing line';
    case 'around_1':
    case 'around_2':
      return 'in a surrounding aura';
    case 'ranged_aoe':
      return 'across the target zone';
    default:
      return 'at a single target';
  }
}

function buildFallbackNameAndFlavor(opts: {
  prompt: string;
  element: SpellElement;
  tier: ChestTier;
  isUtility: boolean;
  invertedToDamage?: boolean;
  actionType: 'Action' | 'Reaction';
  attackArea: AttackArea;
  damageDice: string;
  healFormula?: string;
  effectSpec?: UnitEffectSpec;
}): { name: string; explanation: string } {
  const elPrefixes: Record<SpellElement, string[]> = {
    Fire: ['Ember', 'Blazing', 'Phoenix', 'Infernal', 'Solaris', 'Cinderfall'],
    Water: ['Tidal', 'Frostbite', 'Shinsu', 'Glacial', 'Abyssal', 'Tempest'],
    Wind: ['Gale', 'Zephyr', 'Stormedge', 'Cyclone', 'Skyrend', 'Sovereign'],
    Earth: ['Granite', 'Bastion', 'Quake', 'Obsidian', 'Monolith', 'Worldspire'],
    Light: ['Dawn', 'Radiant', 'Sanctuary', 'Seraphic', 'Astral', 'Celestial'],
    Dark: ['Shadow', 'Umbral', 'Void', 'Eclipse', 'Phantom', 'Abyss'],
  };
  const rankIdx = Math.min(5, tierRank(opts.tier));
  const prefix = elPrefixes[opts.element][rankIdx];

  let noun = 'Surge';
  if (opts.invertedToDamage) noun = 'Overdose';
  else if (opts.actionType === 'Reaction') noun = 'Counter-Ward';
  else if (opts.healFormula) noun = 'Benediction';
  else if (opts.isUtility) noun = 'Aegis';
  else if (opts.attackArea === 'cleave_3') noun = 'Breath';
  else if (opts.attackArea === 'line_3') noun = 'Lance';
  else if (opts.attackArea === 'around_1' || opts.attackArea === 'around_2' || opts.attackArea === 'ranged_aoe') noun = 'Nova';
  else if (/slash|blade|cut/i.test(opts.prompt)) noun = 'Slash';
  else if (/arrow|bolt|shot|ray|beam/i.test(opts.prompt)) noun = 'Ray';

  const name = `${prefix} ${noun}`;
  const elLower = opts.element.toLowerCase();
  const areaPhrase = formatAreaPhrase(opts.attackArea);

  let explanation: string;
  if (opts.invertedToDamage) {
    explanation = `Soothing intent violently backfired into a torrent of hostile ${elLower} energy ${areaPhrase}.`;
  } else if (opts.actionType === 'Reaction') {
    explanation = opts.isUtility
      ? `Raises a reactive ${elLower} ward the instant an attack closes in.`
      : `Snaps back with a sudden ${elLower} counter-surge when struck.`;
  } else if (opts.isUtility) {
    explanation = opts.healFormula
      ? `Weaves ${elLower} resonance to mend wounds and steady allies ${areaPhrase}.`
      : `Channels ${elLower} resonance to bolster allies ${areaPhrase}.`;
  } else {
    explanation = `Unleashes a focused surge of ${elLower} force ${areaPhrase}.`;
  }

  return { name, explanation };
}

async function tryGeminiNameAndFlavor(opts: {
  prompt: string;
  element: SpellElement;
  tier: ChestTier;
  damageDice: string;
  healFormula?: string;
  rangeSpaces: number;
  attackArea: AttackArea;
  actionType: 'Action' | 'Reaction';
  effectSpec?: UnitEffectSpec;
  invertedToDamage?: boolean;
}): Promise<{ name: string; explanation: string } | null> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = (process.env.GEMINI_CHRONICLE_MODEL || 'gemini-4-hydrogen').trim();
    const inversionHint = opts.invertedToDamage
      ? '\nTWIST: The caster tried to weave a healing/protective spell while their Utility slot was full, so the Tower humorously inverted it into an aggressive damage spell! Reflect that funny backfire in the name and explanation.'
      : '';
    const specSummary = `Element: ${opts.element}, Tier: ${opts.tier}, Subtype: ${opts.actionType}, Area: ${opts.attackArea}, Range: ${opts.rangeSpaces} spaces, Damage: ${opts.damageDice}, Heal: ${opts.healFormula || 'None'}, Effect: ${opts.effectSpec ? `${opts.effectSpec.kind}(${opts.effectSpec.potency},${opts.effectSpec.duration}t)` : 'None'}`;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 4000);
    });
    const call = ai.interactions
      .create({
        model,
        system_instruction:
          'You name custom spells for a Korean Manhwa Tower LitRPG ("The Tower"). Return strictly valid JSON: {"name":"2-4 word epic spell name","explanation":"1 concise, vivid flavor sentence (max 130 chars) describing the visual/tactical feel without repeating dice numbers, MP cost, range, or the player prompt."}',
        input: `Player prompt: "${opts.prompt}"\nLocked mechanical stats: ${specSummary}${inversionHint}`,
        store: false,
      })
      .catch(() => null);

    const interaction = await Promise.race([call, timeout]);
    if (timer) clearTimeout(timer);
    if (!interaction || !('output_text' in interaction)) return null;
    const raw = (interaction.output_text || '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as { name?: string; explanation?: string };
    const name = String(parsed.name || '').trim().slice(0, 48);
    const explanation = String(parsed.explanation || '').trim().slice(0, 320);
    if (!name || !explanation) return null;
    return { name, explanation };
  } catch {
    return null;
  }
}

export async function manifestSpellFromPrompt({
  prompt,
  preferredElement,
  ch,
  floorLevel,
  forceUtility = false,
  forceDamage = false,
  skipAi = false,
}: {
  prompt: string;
  preferredElement?: string;
  ch: Character;
  floorLevel: number;
  forceUtility?: boolean;
  forceDamage?: boolean;
  skipAi?: boolean;
}): Promise<{ spell: Spell; resonance: SpellResonanceRoll }> {
  const cleanPrompt = prompt.trim().slice(0, 240);
  const p = cleanPrompt.toLowerCase();
  const element = inferElementFromPrompt(cleanPrompt, preferredElement);
  const actionType: 'Action' | 'Reaction' =
    /reaction|counter|parry|when attacked|deflect|retaliate|intercept/.test(p) ? 'Reaction' : 'Action';

  const hasHealOrBuffWord = /heal|mend|regen|shield|barrier|ward|protect|haste|buff|bless|sanctuary/.test(p);
  const hasAttackWord = /attack|damage|strike|slash|blast|burn|bolt|lance|meteor|smite|pierce|explosion|nova/.test(p);
  const isUtility = forceUtility || (!forceDamage && hasHealOrBuffWord && !hasAttackWord);
  const invertedToDamage = Boolean(forceDamage && hasHealOrBuffWord && !hasAttackWord);

  let attackArea: AttackArea = 'single';
  if (/cone|breath|fan|spray|cleave/.test(p)) attackArea = 'cleave_3';
  else if (/line|beam|lance|piercing|ray/.test(p)) attackArea = 'line_3';
  else if (/around|aura|nova|pulse|ring|burst/.test(p)) attackArea = 'around_1';
  else if (/area|rain|storm|meteor|zone|2x2/.test(p)) attackArea = 'ranged_aoe';

  // INT + LUCK Resonance Check
  const intMod = computeStatModifier(ch.stats?.INT ?? 10);
  const luckMod = computeStatModifier(ch.stats?.LUCK ?? 10);
  const intBonus = Math.max(-5, Math.min(28, intMod * 4));
  const luckSurge = luckMod > 0 ? crypto.randomInt(0, luckMod * 5 + 1) : 0;
  const rawRoll = crypto.randomInt(1, 101);
  const totalScore = Math.max(1, Math.min(125, rawRoll + intBonus + luckSurge));
  const tier = scoreToTier(totalScore);
  const tIdx = tierRank(tier); // 0..5

  const limits = getSpellCraftLimits(floorLevel);
  const maxAllowedIdx = Math.max(
    0,
    DICE_LADDER.findIndex((d) => {
      const [cnt, sides] = d.split('+')[0].split('d').map(Number);
      return cnt > limits.maxDice || sides > limits.maxSides;
    }) - 1,
  );
  const effectiveMaxIdx = maxAllowedIdx >= 0 ? maxAllowedIdx : DICE_LADDER.length - 1;

  let damageDice = '0';
  let healFormula: string | undefined;
  if (isUtility) {
    if (/heal|mend|restore|rain|benediction|cure/.test(p) || element === 'Light' || element === 'Water') {
      const healIdx = Math.min(effectiveMaxIdx, Math.max(0, tIdx));
      healFormula = DICE_LADDER[healIdx];
    }
  } else {
    const baseDmgIdx = Math.min(effectiveMaxIdx, Math.max(1, Math.round((tIdx / 5) * effectiveMaxIdx)));
    damageDice = DICE_LADDER[baseDmgIdx] || '1d6+2';
  }

  let rangeSpaces = attackArea === 'around_1' ? 1 : Math.min(limits.maxRange, Math.max(2, 2 + Math.floor(tIdx / 2)));
  if (/melee|touch|close/.test(p)) rangeSpaces = 1;
  if (/sniper|long|far|distant/.test(p)) rangeSpaces = limits.maxRange;

  let effKind = inferEffectFromPrompt(cleanPrompt, element, isUtility);
  if (invertedToDamage && effKind && ['shield', 'regen', 'haste', 'empower'].includes(effKind)) {
    effKind = null;
  }
  // High LUCK/Resonance breakthrough grants a bonus elemental status effect on Rare+ offensive spells!
  if (!effKind && !isUtility && tIdx >= 2) {
    const fallbackOffensive: Record<SpellElement, UnitEffectKind> = {
      Fire: 'burn',
      Water: 'slow',
      Wind: 'haste',
      Earth: 'armor_break',
      Light: 'weaken',
      Dark: 'poison',
    };
    effKind = fallbackOffensive[element];
  }

  const effectSpec: UnitEffectSpec | undefined = effKind
    ? {
        kind: effKind,
        potency: effKind === 'stun' ? 1 : Math.max(2, 2 + Math.floor((tIdx + Math.max(0, intMod)) / 2)),
        duration: effKind === 'stun' ? 1 : Math.min(4, 2 + Math.floor(tIdx / 3)),
        target:
          ['shield', 'regen', 'haste', 'empower'].includes(effKind)
            ? attackArea === 'single'
              ? 'self'
              : 'all_allies'
            : 'enemy',
      }
    : undefined;

  const rawMpCost = Math.max(2, 3 + Math.floor(tIdx / 2) + (attackArea !== 'single' ? 1 : 0) - (intMod >= 3 ? 1 : 0));
  const clamped = clampSpellToFloor(
    {
      damageDice,
      rangeSpaces,
      mpCost: rawMpCost,
      healFormula,
      effectSpec: effectSpec || null,
    },
    floorLevel,
  );

  const aiResult = !skipAi
    ? await tryGeminiNameAndFlavor({
        prompt: cleanPrompt,
        element,
        tier,
        damageDice: clamped.damageDice,
        healFormula,
        rangeSpaces: clamped.rangeSpaces,
        attackArea,
        actionType,
        effectSpec,
        invertedToDamage,
      })
    : null;

  const fallback = buildFallbackNameAndFlavor({
    prompt: cleanPrompt,
    element,
    tier,
    isUtility,
    invertedToDamage,
    actionType,
    attackArea,
    damageDice: clamped.damageDice,
    healFormula,
    effectSpec,
  });

  const finalCopy = aiResult || fallback;
  const spellObj: Spell = {
    id: `sp-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
    name: finalCopy.name,
    element,
    mpCost: clamped.mpCost,
    damageDice: clamped.damageDice,
    damageType: element,
    rangeSpaces: clamped.rangeSpaces,
    areaText: formatAreaLabel(attackArea),
    attackArea,
    attackAreaModifier: 0,
    ...(healFormula ? { healFormula } : {}),
    ...(effectSpec ? { effectSpec } : {}),
    spellCategory: getSpellCategory({ damageDice: clamped.damageDice, healFormula, effectSpec: effectSpec || null }),
    scalesWithLevel: true,
    actionType,
    explanation: finalCopy.explanation,
    resonanceTier: tier,
    craftPrompt: cleanPrompt,
    ...(invertedToDamage ? { arcaneInversion: true } : {}),
  };

  return {
    spell: spellObj,
    resonance: {
      tier,
      rawRoll,
      intBonus,
      luckSurge,
      totalScore,
      usedAi: Boolean(aiResult),
    },
  };
}
