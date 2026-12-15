import {
  JOB_TIER_META,
  computeJobLevelStatDelta,
  findJobById,
  findRootJobId,
  getBreakthroughSpecForTier,
  getChildJobs,
  getMasteryMultiplier,
  getMasteryUsesRequired,
  jobXpToNextForLevel,
  type Character,
  type CharacterJobState,
  type GameState,
  type JobDefinition,
  type JobLineRecord,
  type JobMilestoneUnlock,
  type JobTier,
  type PassiveSkill,
  type SkillMasteryEntry,
} from '../../../shared';
import { recalculateCharacterAcAndDr, syncCharacterDerived } from './gameHelpers';
import type { ActionRequestContext } from '../actions/types';

const STAT_KEYS = ['STR', 'AGI', 'VIT', 'INT', 'PER', 'LUCK'] as const;
type JobStatKey = (typeof STAT_KEYS)[number];

function syncDerivedIfCtx(ctx: ActionRequestContext | undefined, ch: Character): void {
  if (!ctx) return;
  recalculateCharacterAcAndDr(ctx.state, ch);
  syncCharacterDerived(ctx, ch.id);
}

function clampTier(raw: number | undefined): JobTier {
  if (raw && raw >= 1 && raw <= 5) return Math.floor(raw) as JobTier;
  return 1;
}

function addStatsToCharacter(ch: Character, bonuses: Record<string, number>, targetEarned?: Record<string, number>): void {
  for (const [k, rawVal] of Object.entries(bonuses || {})) {
    const val = Number(rawVal || 0);
    if (!val || !(STAT_KEYS as readonly string[]).includes(k)) continue;
    const key = k as JobStatKey;
    ch.stats[key] = Math.max(1, Number(ch.stats[key] || 10) + val);
    if (key === 'VIT') {
      ch.maxHp = Math.max(1, Number(ch.maxHp || 10) + val * 2);
      ch.hp = Math.min(ch.maxHp, Number(ch.hp || 0) + val * 2);
    } else if (key === 'INT') {
      ch.maxMp = Math.max(0, Number(ch.maxMp || 0) + val);
      ch.mp = Math.min(ch.maxMp, Number(ch.mp || 0) + val);
    }
    if (targetEarned) {
      targetEarned[key] = Number(targetEarned[key] || 0) + val;
    }
  }
}

function subtractStatsFromCharacter(ch: Character, bonuses: Record<string, number>): void {
  for (const [k, rawVal] of Object.entries(bonuses || {})) {
    const val = Number(rawVal || 0);
    if (!val || !(STAT_KEYS as readonly string[]).includes(k)) continue;
    const key = k as JobStatKey;
    ch.stats[key] = Math.max(1, Number(ch.stats[key] || 10) - val);
    if (key === 'VIT') {
      ch.maxHp = Math.max(1, Number(ch.maxHp || 10) - val * 2);
      ch.hp = Math.min(ch.maxHp, Number(ch.hp || 0));
    } else if (key === 'INT') {
      ch.maxMp = Math.max(0, Number(ch.maxMp || 0) - val);
      ch.mp = Math.min(ch.maxMp, Number(ch.mp || 0));
    }
  }
}

function adjustVitalsForPassive(ch: Character, p: Pick<PassiveSkill, 'bonusHp' | 'bonusMp'>, sign: 1 | -1): void {
  const hpDelta = Number(p.bonusHp || 0) * sign;
  const mpDelta = Number(p.bonusMp || 0) * sign;
  if (hpDelta !== 0) {
    ch.maxHp = Math.max(1, Number(ch.maxHp || 10) + hpDelta);
    ch.hp = hpDelta > 0 ? Math.min(ch.maxHp, Number(ch.hp || 0) + hpDelta) : Math.min(ch.maxHp, Number(ch.hp || 0));
  }
  if (mpDelta !== 0) {
    ch.maxMp = Math.max(0, Number(ch.maxMp || 0) + mpDelta);
    ch.mp = mpDelta > 0 ? Math.min(ch.maxMp, Number(ch.mp || 0) + mpDelta) : Math.min(ch.maxMp, Number(ch.mp || 0));
  }
}

function syncLegacyCharacterJobFields(ch: Character, job: JobDefinition | null, line: JobLineRecord | null): void {
  if (!job || !line) {
    ch.awakenedJobId = undefined;
    ch.appliedJobBonuses = {};
    return;
  }
  ch.awakenedJobId = job.id;
  ch.appliedJobBonuses = { ...line.earnedStatBonuses };
  ch.className = job.name;
}

function ensureMasteryEntry(jobState: CharacterJobState, abilityId: string): SkillMasteryEntry {
  if (!jobState.skillMastery[abilityId]) {
    jobState.skillMastery[abilityId] = {
      uses: 0,
      rank: 1,
      xp: 0,
      xpToNext: getMasteryUsesRequired(1),
    };
  }
  return jobState.skillMastery[abilityId];
}

function getJobMilestones(job: JobDefinition): JobMilestoneUnlock[] {
  const list: JobMilestoneUnlock[] = Array.isArray(job.milestones) ? [...job.milestones] : [];
  const hasLv1Active = list.some((m) => m.jobLevel === 1 && (m.skill || m.spell));
  if (!hasLv1Active) {
    if (job.starterSkill) {
      list.unshift({
        jobLevel: 1,
        skill: {
          id: job.starterSkill.id,
          name: job.starterSkill.name,
          description: job.starterSkill.description,
          stat: job.starterSkill.stat || 'STR',
          mpCost: job.starterSkill.mpCost ?? 2,
          diceFormula: job.starterSkill.diceFormula || '1d8+2',
          rangeSpaces: job.starterSkill.rangeSpaces ?? 1,
        },
      });
    } else if (job.starterSpell) {
      list.unshift({
        jobLevel: 1,
        spell: {
          id: job.starterSpell.id,
          name: job.starterSpell.name,
          element: job.starterSpell.element,
          mpCost: job.starterSpell.mpCost,
          power: job.starterSpell.power,
          description: job.starterSpell.description,
          kind: job.starterSpell.kind || 'attack',
          rangeSpaces: job.starterSpell.rangeSpaces ?? 4,
          areaText: job.starterSpell.areaText,
        },
      });
    }
  }
  return list;
}

function getCurrentTierAbilityIds(job: JobDefinition): string[] {
  const ids = new Set<string>();
  if (job.starterSkill?.id) ids.add(job.starterSkill.id);
  if (job.starterSpell?.id) ids.add(job.starterSpell.id);
  for (const m of job.milestones || []) {
    if (m.skill?.id) ids.add(m.skill.id);
    if (m.spell?.id) ids.add(m.spell.id);
  }
  return Array.from(ids);
}

function grantMilestonesUpToLevel(
  ch: Character,
  jobState: CharacterJobState,
  line: JobLineRecord,
  job: JobDefinition,
  upToLevel: number,
): { unlockedAbilities: string[]; unlockedPassives: string[] } {
  const unlockedAbilities: string[] = [];
  const unlockedPassives: string[] = [];
  ch.skills = ch.skills || [];
  ch.spells = ch.spells || [];
  ch.passives = ch.passives || [];

  for (const m of getJobMilestones(job)) {
    if (m.jobLevel > upToLevel) continue;

    if (m.skill) {
      const sk = m.skill;
      if (!ch.skills.some((s) => s.id === sk.id)) {
        ch.skills.push({
          id: sk.id,
          name: sk.name,
          description: sk.description,
          stat: sk.stat,
          mpCost: sk.mpCost,
          diceFormula: sk.diceFormula,
          rangeSpaces: sk.rangeSpaces ?? 1,
          bonus: sk.bonus,
        });
        unlockedAbilities.push(sk.name);
      }
      if (!line.unlockedAbilityIds.includes(sk.id)) {
        line.unlockedAbilityIds.push(sk.id);
      }
      ensureMasteryEntry(jobState, sk.id);
    }

    if (m.spell) {
      const sp = m.spell;
      if (!ch.spells.some((s) => s.id === sp.id)) {
        ch.spells.push({
          id: sp.id,
          name: sp.name,
          element: sp.element,
          mpCost: sp.mpCost,
          damageDice: sp.kind === 'heal' ? '0' : sp.power,
          healFormula: sp.kind === 'heal' ? sp.power : undefined,
          spellCategory: sp.kind === 'heal' || sp.kind === 'buff' ? 'utility' : 'damage',
          damageType: sp.element,
          rangeSpaces: sp.rangeSpaces ?? 4,
          areaText: sp.areaText || (sp.kind === 'heal' ? '1 Ally' : '1 Enemy'),
          actionType: 'Action',
          explanation: sp.description,
          scalesWithLevel: false,
        });
        unlockedAbilities.push(sp.name);
      }
      if (!line.unlockedAbilityIds.includes(sp.id)) {
        line.unlockedAbilityIds.push(sp.id);
      }
      ensureMasteryEntry(jobState, sp.id);
    }

    if (m.passive) {
      const ps = m.passive;
      if (!ch.passives.some((p) => p.id === ps.id)) {
        const entry: PassiveSkill = {
          id: ps.id,
          name: ps.name,
          tier: ps.tier,
          description: ps.description,
          source: 'job',
          jobId: job.id,
          ...(ps.bonusHp ? { bonusHp: ps.bonusHp } : {}),
          ...(ps.bonusMp ? { bonusMp: ps.bonusMp } : {}),
          ...(ps.bonusAc ? { bonusAc: ps.bonusAc } : {}),
          ...(ps.bonusDr ? { bonusDr: ps.bonusDr } : {}),
          ...(ps.bonusSpeedSpaces ? { bonusSpeedSpaces: ps.bonusSpeedSpaces } : {}),
          ...(ps.effects ? { effects: { ...ps.effects } } : {}),
          stacks: 1,
          multiplierPct: 100,
          acquiredAt: new Date().toISOString(),
          levelAcquired: ch.level || 1,
        };
        ch.passives.push(entry);
        adjustVitalsForPassive(ch, entry, 1);
        unlockedPassives.push(ps.name);
      }
      if (!line.unlockedPassiveIds.includes(ps.id)) {
        line.unlockedPassiveIds.push(ps.id);
      }
    }
  }

  return { unlockedAbilities, unlockedPassives };
}

export function ensureCharacterJobState(ch: Character, customJobs?: JobDefinition[]): CharacterJobState {
  if (!ch.jobState) {
    ch.jobState = {
      activeRootJobId: null,
      lines: {},
      skillMastery: {},
      advancementSeals: 0,
      pendingJobChangeOffer: null,
    };
    if (ch.awakenedJobId) {
      const def = findJobById(ch.awakenedJobId, customJobs);
      const rootId = findRootJobId(ch.awakenedJobId, customJobs);
      const tier = clampTier(def?.tier);
      const unlockedAbilityIds: string[] = [];
      if (def?.starterSkill?.id && (ch.skills || []).some((s) => s.id === def.starterSkill!.id)) {
        unlockedAbilityIds.push(def.starterSkill.id);
        ensureMasteryEntry(ch.jobState, def.starterSkill.id);
      }
      if (def?.starterSpell?.id && (ch.spells || []).some((s) => s.id === def.starterSpell!.id)) {
        unlockedAbilityIds.push(def.starterSpell.id);
        ensureMasteryEntry(ch.jobState, def.starterSpell.id);
      }
      ch.jobState.activeRootJobId = rootId;
      ch.jobState.lines[rootId] = {
        rootJobId: rootId,
        currentJobId: def?.id || ch.awakenedJobId,
        tier,
        jobLevel: 1,
        jobXp: 0,
        jobXpToNext: jobXpToNextForLevel(tier, 1),
        completedJobIds: [],
        earnedStatBonuses: { ...(ch.appliedJobBonuses || {}) },
        unlockedAbilityIds,
        unlockedPassiveIds: [],
      };
    }
  }
  if (!ch.jobState.lines) ch.jobState.lines = {};
  if (!ch.jobState.skillMastery) ch.jobState.skillMastery = {};
  if (!Number.isFinite(Number(ch.jobState.advancementSeals))) ch.jobState.advancementSeals = 0;
  return ch.jobState;
}

export function getActiveJobLine(
  ch: Character,
  customJobs?: JobDefinition[],
): { line: JobLineRecord; job: JobDefinition } | null {
  const jobState = ensureCharacterJobState(ch, customJobs);
  if (!jobState.activeRootJobId) return null;
  const line = jobState.lines[jobState.activeRootJobId];
  if (!line) return null;
  const job = findJobById(line.currentJobId, customJobs);
  if (!job) return null;
  return { line, job };
}

export function isTrackedJobAbility(ch: Character, abilityId: string | undefined): boolean {
  if (!abilityId || !ch.jobState) return false;
  if (ch.jobState.skillMastery?.[abilityId]) return true;
  const active = ch.jobState.activeRootJobId ? ch.jobState.lines?.[ch.jobState.activeRootJobId] : null;
  return Boolean(active?.unlockedAbilityIds?.includes(abilityId));
}

export function getCharacterAbilityMasteryMultiplier(ch: Character, abilityId: string | undefined): number {
  if (!abilityId || !isTrackedJobAbility(ch, abilityId)) return 1;
  const entry = ch.jobState?.skillMastery?.[abilityId];
  return getMasteryMultiplier(entry?.rank || 1);
}

export function awakenStarterJob(
  ch: Character,
  job: JobDefinition,
  customJobs?: JobDefinition[],
  ctx?: ActionRequestContext,
): { unlockedAbilities: string[]; unlockedPassives: string[] } {
  const jobState = ensureCharacterJobState(ch, customJobs);
  const rootId = findRootJobId(job.id, customJobs);
  const tier = clampTier(job.tier);
  const line: JobLineRecord = {
    rootJobId: rootId,
    currentJobId: job.id,
    tier,
    jobLevel: 1,
    jobXp: 0,
    jobXpToNext: jobXpToNextForLevel(tier, 1),
    completedJobIds: [],
    earnedStatBonuses: {},
    unlockedAbilityIds: [],
    unlockedPassiveIds: [],
  };
  jobState.activeRootJobId = rootId;
  jobState.lines[rootId] = line;

  addStatsToCharacter(ch, job.statBonuses || {}, line.earnedStatBonuses);
  const unlocked = grantMilestonesUpToLevel(ch, jobState, line, job, 1);
  syncLegacyCharacterJobFields(ch, job, line);
  syncDerivedIfCtx(ctx, ch);
  return unlocked;
}

export function grantCharacterJobXp(
  ch: Character,
  amount: number,
  customJobs?: JobDefinition[],
  ctx?: ActionRequestContext,
): { levelsGained: number; statDeltas: Record<string, number>; unlockedAbilities: string[]; unlockedPassives: string[] } {
  const active = getActiveJobLine(ch, customJobs);
  if (!active || amount <= 0) {
    return { levelsGained: 0, statDeltas: {}, unlockedAbilities: [], unlockedPassives: [] };
  }
  const { line, job } = active;
  const jobState = ensureCharacterJobState(ch, customJobs);
  const maxLv = job.maxJobLevel || JOB_TIER_META[line.tier].maxJobLevel;
  const statDeltas: Record<string, number> = {};
  const unlockedAbilities: string[] = [];
  const unlockedPassives: string[] = [];
  let levelsGained = 0;

  if (line.jobLevel >= maxLv) {
    line.jobXp = 0;
    return { levelsGained, statDeltas, unlockedAbilities, unlockedPassives };
  }

  line.jobXp = Math.max(0, Number(line.jobXp || 0)) + Math.floor(amount);
  while (line.jobLevel < maxLv && line.jobXp >= line.jobXpToNext) {
    line.jobXp -= line.jobXpToNext;
    const prevLv = line.jobLevel;
    line.jobLevel += 1;
    levelsGained += 1;
    line.jobXpToNext = jobXpToNextForLevel(line.tier, line.jobLevel);

    const delta = computeJobLevelStatDelta(job.perLevelStatGrowth, prevLv, line.jobLevel);
    addStatsToCharacter(ch, delta, line.earnedStatBonuses);
    for (const [k, v] of Object.entries(delta)) {
      statDeltas[k] = (statDeltas[k] || 0) + v;
    }

    const granted = grantMilestonesUpToLevel(ch, jobState, line, job, line.jobLevel);
    unlockedAbilities.push(...granted.unlockedAbilities);
    unlockedPassives.push(...granted.unlockedPassives);
  }

  if (line.jobLevel >= maxLv) {
    line.jobXp = 0;
  }

  if (levelsGained > 0) {
    syncLegacyCharacterJobFields(ch, job, line);
    syncDerivedIfCtx(ctx, ch);
  }

  return { levelsGained, statDeltas, unlockedAbilities, unlockedPassives };
}

export function recordCombatJobProgress(
  ch: Character,
  opts: { abilityId?: string; isJobAbility: boolean; floor?: number; inCombat: boolean },
  customJobs?: JobDefinition[],
  ctx?: ActionRequestContext,
): { masteryRankedUp: boolean; newRank?: number; jobXpGained: number; levelsGained: number } {
  if (!opts.inCombat) {
    return { masteryRankedUp: false, jobXpGained: 0, levelsGained: 0 };
  }
  const active = getActiveJobLine(ch, customJobs);
  if (!active) {
    return { masteryRankedUp: false, jobXpGained: 0, levelsGained: 0 };
  }
  const jobState = ensureCharacterJobState(ch, customJobs);
  let masteryRankedUp = false;
  let newRank: number | undefined;

  if (opts.isJobAbility && opts.abilityId) {
    const entry = ensureMasteryEntry(jobState, opts.abilityId);
    entry.uses += 1;
    if (entry.rank < 10) {
      entry.xp += 1;
      if (entry.xp >= entry.xpToNext) {
        entry.xp -= entry.xpToNext;
        entry.rank += 1;
        entry.xpToNext = entry.rank < 10 ? getMasteryUsesRequired(entry.rank) : 0;
        masteryRankedUp = true;
        newRank = entry.rank;
      }
    }
  }

  const floorBonus = Math.max(0, Math.floor((Number(opts.floor || ch.currentFloor || 1) - 1) * 1.5));
  const jobXpGained = (opts.isJobAbility ? 12 : 6) + floorBonus;
  const xpRes = grantCharacterJobXp(ch, jobXpGained, customJobs, ctx);

  return {
    masteryRankedUp,
    newRank,
    jobXpGained,
    levelsGained: xpRes.levelsGained,
  };
}

export function evaluateBreakthroughStatus(ch: Character, customJobs?: JobDefinition[]) {
  const active = getActiveJobLine(ch, customJobs);
  const jobState = ensureCharacterJobState(ch, customJobs);
  if (!active) {
    return {
      ready: false,
      canAdvanceWithTribute: false,
      canAdvanceWithSeal: false,
      currentJob: null as JobDefinition | null,
      nextTierJobs: [] as JobDefinition[],
      levelMet: false,
      masteryMet: false,
      bestCurrentTierRank: 0,
      requiredMasteryRank: 0,
      goldCost: 0,
      manaStoneCost: 0,
      sealsOwned: jobState.advancementSeals || 0,
    };
  }
  const { line, job } = active;
  const spec = job.breakthrough || getBreakthroughSpecForTier(line.tier);
  const nextTierJobs = getChildJobs(job.id, customJobs).filter(
    (c) => c.unlocked !== false && (!c.exclusiveToCharacterId || c.exclusiveToCharacterId === ch.id),
  );
  if (!spec || line.tier >= 5) {
    return {
      ready: false,
      canAdvanceWithTribute: false,
      canAdvanceWithSeal: false,
      currentJob: job,
      nextTierJobs,
      levelMet: false,
      masteryMet: false,
      bestCurrentTierRank: 0,
      requiredMasteryRank: 0,
      goldCost: 0,
      manaStoneCost: 0,
      sealsOwned: jobState.advancementSeals || 0,
    };
  }

  const tierAbilityIds = getCurrentTierAbilityIds(job);
  let bestCurrentTierRank = 0;
  for (const id of tierAbilityIds) {
    const rank = jobState.skillMastery[id]?.rank || 0;
    if (rank > bestCurrentTierRank) bestCurrentTierRank = rank;
  }

  const levelMet = line.jobLevel >= spec.requiredJobLevel;
  const masteryMet = tierAbilityIds.length === 0 || bestCurrentTierRank >= spec.requiredMasteryRank;
  const curGold = Number(ch.currency?.gold || 0);
  const curManaStones = Number(ch.currency?.manaStones || 0);
  const tributeMet = curGold >= spec.goldCost && curManaStones >= spec.manaStoneCost;
  const sealsOwned = Math.max(0, Number(jobState.advancementSeals || 0));
  const canAdvanceWithTribute = levelMet && masteryMet && tributeMet && nextTierJobs.length > 0;
  const canAdvanceWithSeal = levelMet && masteryMet && sealsOwned > 0 && nextTierJobs.length > 0;

  return {
    ready: canAdvanceWithTribute || canAdvanceWithSeal,
    canAdvanceWithTribute,
    canAdvanceWithSeal,
    currentJob: job,
    nextTierJobs,
    levelMet,
    masteryMet,
    bestCurrentTierRank,
    requiredMasteryRank: spec.requiredMasteryRank,
    goldCost: spec.goldCost,
    manaStoneCost: spec.manaStoneCost,
    sealsOwned,
  };
}

export function advanceCharacterJob(
  ch: Character,
  targetJob: JobDefinition,
  opts: { useSeal?: boolean; dmOverride?: boolean },
  customJobs?: JobDefinition[],
  ctx?: ActionRequestContext,
): { ok: true; unlockedAbilities: string[]; unlockedPassives: string[] } | { ok: false; status: number; error: string } {
  const active = getActiveJobLine(ch, customJobs);
  if (!active) {
    return { ok: false, status: 400, error: 'Adventurer has not awakened a Starter Job yet.' };
  }
  const { line, job: currentJob } = active;
  const jobState = ensureCharacterJobState(ch, customJobs);

  if (targetJob.unlocked === false && !opts.dmOverride) {
    return { ok: false, status: 403, error: 'This custom Job is currently locked.' };
  }
  if (targetJob.exclusiveToCharacterId && targetJob.exclusiveToCharacterId !== ch.id && !opts.dmOverride) {
    return { ok: false, status: 403, error: 'This custom Job is exclusive to another Adventurer.' };
  }

  const validChildren = getChildJobs(currentJob.id, customJobs);
  if (!validChildren.some((c) => c.id.toLowerCase() === targetJob.id.toLowerCase())) {
    return { ok: false, status: 400, error: `${targetJob.name} is not a valid advancement from ${currentJob.name}.` };
  }

  const bt = evaluateBreakthroughStatus(ch, customJobs);
  if (!opts.dmOverride) {
    if (!bt.levelMet) {
      return { ok: false, status: 400, error: `Reach ${currentJob.name} Job Lv ${currentJob.maxJobLevel || JOB_TIER_META[line.tier].maxJobLevel} before advancing.` };
    }
    if (!bt.masteryMet) {
      return {
        ok: false,
        status: 400,
        error: `Master a ${currentJob.name} ability to Rank ${bt.requiredMasteryRank} first (current best: Rank ${bt.bestCurrentTierRank}).`,
      };
    }
    if (opts.useSeal) {
      if (bt.sealsOwned < 1) {
        return { ok: false, status: 400, error: 'No Advancement Seals owned.' };
      }
      jobState.advancementSeals -= 1;
    } else {
      if (!ch.currency) ch.currency = { gold: 0, manaStones: 0 };
      if (Number(ch.currency.gold || 0) < bt.goldCost || Number(ch.currency.manaStones || 0) < bt.manaStoneCost) {
        return {
          ok: false,
          status: 400,
          error: `Requires ${bt.goldCost} Gold and ${bt.manaStoneCost} Mana Stones (or 1 Advancement Seal).`,
        };
      }
      ch.currency.gold = Number(ch.currency.gold || 0) - bt.goldCost;
      ch.currency.manaStones = Number(ch.currency.manaStones || 0) - bt.manaStoneCost;
    }
  }

  // Keep-on-Reset advancement: preserve all prior stats, abilities, passives, and mastery
  if (!line.completedJobIds.includes(currentJob.id)) {
    line.completedJobIds.push(currentJob.id);
  }
  const nextTier = clampTier(targetJob.tier);
  line.currentJobId = targetJob.id;
  line.tier = nextTier;
  line.jobLevel = 1;
  line.jobXp = 0;
  line.jobXpToNext = jobXpToNextForLevel(nextTier, 1);

  addStatsToCharacter(ch, targetJob.statBonuses || {}, line.earnedStatBonuses);
  const unlocked = grantMilestonesUpToLevel(ch, jobState, line, targetJob, 1);
  syncLegacyCharacterJobFields(ch, targetJob, line);
  syncDerivedIfCtx(ctx, ch);

  return { ok: true, ...unlocked };
}

export function swapCharacterJobLine(
  ch: Character,
  targetJob: JobDefinition,
  customJobs?: JobDefinition[],
  ctx?: ActionRequestContext,
): { swappedFrom: string | null; swappedTo: string; restored: boolean } {
  const jobState = ensureCharacterJobState(ch, customJobs);
  const oldRootId = jobState.activeRootJobId;
  const oldLine = oldRootId ? jobState.lines[oldRootId] : null;
  const oldJobDef = oldLine ? findJobById(oldLine.currentJobId, customJobs) : null;
  const swappedFrom = oldJobDef?.name || oldLine?.currentJobId || null;

  // Strip old active line's earned stats, abilities, and job passives (even if its custom JobDefinition was deleted)
  if (oldLine) {
    subtractStatsFromCharacter(ch, oldLine.earnedStatBonuses || {});
    const oldAbilitySet = new Set(oldLine.unlockedAbilityIds || []);
    const oldPassiveSet = new Set(oldLine.unlockedPassiveIds || []);
    ch.skills = (ch.skills || []).filter((s) => !s.id || !oldAbilitySet.has(s.id));
    ch.spells = (ch.spells || []).filter((s) => !oldAbilitySet.has(s.id));
    const removedPassives = (ch.passives || []).filter((p) => p.source === 'job' && oldPassiveSet.has(p.id));
    for (const rp of removedPassives) {
      adjustVitalsForPassive(ch, rp, -1);
    }
    ch.passives = (ch.passives || []).filter((p) => !(p.source === 'job' && oldPassiveSet.has(p.id)));
  }

  const targetRootId = findRootJobId(targetJob.id, customJobs);
  const existingLine = jobState.lines[targetRootId];
  let restored = false;

  if (existingLine && existingLine.currentJobId.toLowerCase() === targetJob.id.toLowerCase()) {
    restored = true;
    jobState.activeRootJobId = targetRootId;
    addStatsToCharacter(ch, existingLine.earnedStatBonuses || {});
    const restoredJob = findJobById(existingLine.currentJobId, customJobs) || targetJob;
    for (const cid of existingLine.completedJobIds || []) {
      const cJob = findJobById(cid, customJobs);
      if (cJob) {
        const cMax = cJob.maxJobLevel || JOB_TIER_META[clampTier(cJob.tier)].maxJobLevel;
        grantMilestonesUpToLevel(ch, jobState, existingLine, cJob, cMax);
      }
    }
    grantMilestonesUpToLevel(ch, jobState, existingLine, restoredJob, existingLine.jobLevel);
    syncLegacyCharacterJobFields(ch, restoredJob, existingLine);
  } else {
    const tier = clampTier(targetJob.tier);
    const lineKey =
      existingLine && existingLine.currentJobId.toLowerCase() !== targetJob.id.toLowerCase()
        ? targetJob.id
        : targetRootId;
    const newLine: JobLineRecord = {
      rootJobId: lineKey,
      currentJobId: targetJob.id,
      tier,
      jobLevel: 1,
      jobXp: 0,
      jobXpToNext: jobXpToNextForLevel(tier, 1),
      completedJobIds: [],
      earnedStatBonuses: {},
      unlockedAbilityIds: [],
      unlockedPassiveIds: [],
    };
    jobState.activeRootJobId = lineKey;
    jobState.lines[lineKey] = newLine;
    addStatsToCharacter(ch, targetJob.statBonuses || {}, newLine.earnedStatBonuses);
    grantMilestonesUpToLevel(ch, jobState, newLine, targetJob, 1);
    syncLegacyCharacterJobFields(ch, targetJob, newLine);
  }

  jobState.pendingJobChangeOffer = null;
  syncDerivedIfCtx(ctx, ch);
  return { swappedFrom, swappedTo: targetJob.name, restored };
}
