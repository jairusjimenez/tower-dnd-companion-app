import {
  JOB_TIER_META,
  buildDefaultJobPassives,
  findJobById,
  getBreakthroughSpecForTier,
  resolveJobDefinition,
  type JobDefinition,
  type JobTier,
} from '../../../shared';
import {
  commitState,
  logPlayerHistory,
  pushSystemToast,
  recordChronicleEvent,
  resolveAuthorizedCharacter,
} from '../services/gameHelpers';
import {
  advanceCharacterJob,
  awakenStarterJob,
  ensureCharacterJobState,
  getActiveJobLine,
  grantCharacterJobXp,
  swapCharacterJobLine,
} from '../services/jobEngine';
import { craftCustomJobWithAi } from '../services/jobCrafter';
import type { ActionRequestContext, ActionResult } from './types';

function normalizeCustomJob(raw: Record<string, unknown>, existingId?: string): JobDefinition {
  const tier = (Number(raw.tier) >= 1 && Number(raw.tier) <= 5 ? Math.floor(Number(raw.tier)) : 1) as JobTier;
  const meta = JOB_TIER_META[tier];
  const name = String(raw.name || 'Custom Job').trim();
  const id =
    existingId ||
    String(raw.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '') ||
    `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || Date.now().toString(36)}`;

  const arch = (raw.archetype as JobDefinition['archetype']) || 'custom';
  const milestones = Array.isArray(raw.milestones) ? (raw.milestones as JobDefinition['milestones'])! : [];
  const hasPassives = milestones.some((m) => Boolean(m?.passive));
  if (!hasPassives) {
    const [midP, capP] = buildDefaultJobPassives(id, name, tier, arch);
    milestones.push({ jobLevel: Math.floor(meta.maxJobLevel / 2), passive: midP });
    milestones.push({ jobLevel: meta.maxJobLevel, passive: capP });
  }

  return {
    id,
    name,
    icon: String(raw.icon || '🌟').trim() || '🌟',
    description: String(raw.description || `Custom ${name} Job.`).trim(),
    tier,
    archetype: arch,
    parentJobIds: Array.isArray(raw.parentJobIds) ? raw.parentJobIds.map((p) => String(p).trim()).filter(Boolean) : [],
    ...(raw.hybridSecondaryArchetype
      ? { hybridSecondaryArchetype: raw.hybridSecondaryArchetype as JobDefinition['hybridSecondaryArchetype'] }
      : {}),
    maxJobLevel: Number(raw.maxJobLevel) > 0 ? Number(raw.maxJobLevel) : meta.maxJobLevel,
    statBonuses:
      raw.statBonuses && typeof raw.statBonuses === 'object'
        ? (raw.statBonuses as Record<string, number>)
        : { STR: tier },
    perLevelStatGrowth:
      raw.perLevelStatGrowth && typeof raw.perLevelStatGrowth === 'object'
        ? (raw.perLevelStatGrowth as Record<string, number>)
        : { STR: 0.5, VIT: 0.5 },
    milestones,
    breakthrough: (raw.breakthrough as JobDefinition['breakthrough']) || getBreakthroughSpecForTier(tier),
    ...(raw.starterSkill ? { starterSkill: raw.starterSkill as JobDefinition['starterSkill'] } : {}),
    ...(raw.starterSpell ? { starterSpell: raw.starterSpell as JobDefinition['starterSpell'] } : {}),
    isCustom: true,
    unlocked: raw.unlocked !== false,
    exclusiveToCharacterId: raw.exclusiveToCharacterId ? String(raw.exclusiveToCharacterId) : null,
  };
}

export async function jobAction(ctx: ActionRequestContext, payload: Record<string, unknown>): Promise<ActionResult> {
  const subAction = String(payload.subAction || '').trim();
  ctx.state.unlockedJobs = ctx.state.unlockedJobs || [];
  ctx.state.customJobs = ctx.state.customJobs || [];

  if (subAction === 'unlock_job') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can unlock Jobs.' };
    const rawId = String(payload.jobId || '').trim();
    if (!rawId) return { status: 400, error: 'jobId is required.' };
    const def = resolveJobDefinition(rawId, ctx.state.customJobs);
    const exclusiveToCharacterId = payload.exclusiveToCharacterId ? String(payload.exclusiveToCharacterId) : null;
    const existingIdx = ctx.state.unlockedJobs.findIndex((j) => j.id.toLowerCase() === def.id.toLowerCase());
    const entry: JobDefinition = {
      ...def,
      unlocked: true,
      exclusiveToCharacterId,
      unlockedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      ctx.state.unlockedJobs[existingIdx] = entry;
    } else {
      ctx.state.unlockedJobs.push(entry);
    }
    pushSystemToast(ctx, {
      title: 'JOB UNLOCKED!',
      message: `${def.icon} ${def.name} Job is now available to awaken!`,
      category: 'loot',
      target: exclusiveToCharacterId || 'all',
    });
    commitState(ctx);
    return { ok: true, job: entry, unlockedJobs: ctx.state.unlockedJobs };
  }

  if (subAction === 'awaken_starter') {
    const rawId = String(payload.jobId || '').trim().toLowerCase();
    if (!rawId) return { status: 400, error: 'jobId is required.' };
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'awaken a Job',
    );
    if (error || !ch) return error!;

    const jobState = ensureCharacterJobState(ch, ctx.state.customJobs);
    const alreadyActive = Boolean(jobState.activeRootJobId || ch.awakenedJobId);
    const pendingOffer = jobState.pendingJobChangeOffer;
    if (alreadyActive && ctx.role !== 'dm') {
      if (!pendingOffer) {
        return {
          status: 403,
          error: 'You are committed to your active Job line. Ask the DM for a Job Change Offer to switch.',
        };
      }
      if (pendingOffer.targetJobId && pendingOffer.targetJobId.toLowerCase() !== rawId) {
        return {
          status: 403,
          error: `Your DM Job Change offer is restricted to ${pendingOffer.targetJobId}.`,
        };
      }
    }

    const fromUnlocked = ctx.state.unlockedJobs.find(
      (j) => j.id.toLowerCase() === rawId || j.name.toLowerCase() === rawId,
    );
    const fromCustom = ctx.state.customJobs.find(
      (j) =>
        (j.id.toLowerCase() === rawId || j.name.toLowerCase() === rawId) &&
        j.unlocked !== false &&
        (j.tier || 1) === 1,
    );
    const chosen = fromUnlocked || fromCustom;
    if (!chosen) {
      return { status: 400, error: 'That Job has not been unlocked yet!' };
    }
    if (chosen.exclusiveToCharacterId && chosen.exclusiveToCharacterId !== ch.id && ctx.role !== 'dm') {
      return { status: 403, error: 'That custom Job is exclusive to another Adventurer.' };
    }

    const fullDef = findJobById(chosen.id, ctx.state.customJobs) || chosen;
    if (alreadyActive) {
      swapCharacterJobLine(ch, fullDef, ctx.state.customJobs, ctx);
    } else {
      awakenStarterJob(ch, fullDef, ctx.state.customJobs, ctx);
    }

    logPlayerHistory(ctx.state, ch.id, 'system', `Awakened the ${fullDef.name} Job!`);
    pushSystemToast(ctx, {
      title: 'JOB AWAKENED!',
      message: `${ch.name} awakened as ${fullDef.icon} ${fullDef.name}!`,
      category: 'loot',
      target: ch.id,
    });
    recordChronicleEvent(ctx.state, {
      category: 'level_up',
      summary: `${ch.name} awakened as ${fullDef.icon} ${fullDef.name} (Tier ${fullDef.tier || 1}).`,
      actor: ch.name,
    });
    commitState(ctx);
    return { ok: true, character: ch, job: fullDef };
  }

  if (subAction === 'advance_job') {
    const targetJobId = String(payload.targetJobId || '').trim();
    if (!targetJobId) return { status: 400, error: 'targetJobId is required.' };
    const dmOverride = Boolean(payload.dmOverride);
    if (dmOverride && ctx.role !== 'dm') {
      return { status: 403, error: 'Only the DM can use dmOverride on Job Advancement.' };
    }
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'advance a Job',
    );
    if (error || !ch) return error!;

    const targetJob = findJobById(targetJobId, ctx.state.customJobs);
    if (!targetJob) return { status: 404, error: `Unknown target Job: ${targetJobId}` };

    const res = advanceCharacterJob(
      ch,
      targetJob,
      { useSeal: Boolean(payload.useSeal), dmOverride },
      ctx.state.customJobs,
      ctx,
    );
    if (!res.ok) return { status: res.status, error: res.error };

    logPlayerHistory(
      ctx.state,
      ch.id,
      'system',
      `Job Breakthrough! Advanced to ${targetJob.icon} ${targetJob.name} (Tier ${targetJob.tier || 2}).`,
    );
    pushSystemToast(ctx, {
      title: 'JOB BREAKTHROUGH!',
      message: `${ch.name} ascended to ${targetJob.icon} ${targetJob.name} (Tier ${targetJob.tier || 2})!`,
      category: 'loot',
      target: 'all',
    });
    recordChronicleEvent(ctx.state, {
      category: 'level_up',
      summary: `${ch.name} achieved a Job Breakthrough and advanced to ${targetJob.icon} ${targetJob.name} (Tier ${targetJob.tier || 2}).`,
      actor: ch.name,
    });
    commitState(ctx);
    return { ok: true, character: ch, job: targetJob, unlockedAbilities: res.unlockedAbilities, unlockedPassives: res.unlockedPassives };
  }

  if (subAction === 'offer_job_change') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can offer a Job Change.' };
    const characterId = String(payload.characterId || '').trim();
    const ch = ctx.state.characters[characterId];
    if (!ch) return { status: 404, error: 'Character not found.' };
    const targetJobId = payload.targetJobId ? String(payload.targetJobId).trim() : null;
    if (targetJobId && !findJobById(targetJobId, ctx.state.customJobs)) {
      return { status: 404, error: `Unknown targetJobId: ${targetJobId}` };
    }
    const jobState = ensureCharacterJobState(ch, ctx.state.customJobs);
    jobState.pendingJobChangeOffer = {
      offeredAt: new Date().toISOString(),
      targetJobId,
      message: payload.message ? String(payload.message).trim().slice(0, 200) : undefined,
    };
    pushSystemToast(ctx, {
      title: 'JOB CHANGE OFFERED',
      message: `The DM offered ${ch.name} a Job Change${targetJobId ? ` (${findJobById(targetJobId, ctx.state.customJobs)?.name || targetJobId})` : ''}.`,
      category: 'info',
      target: ch.id,
    });
    commitState(ctx);
    return { ok: true, character: ch };
  }

  if (subAction === 'respond_job_change') {
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'respond to a Job Change offer',
    );
    if (error || !ch) return error!;
    const jobState = ensureCharacterJobState(ch, ctx.state.customJobs);
    const offer = jobState.pendingJobChangeOffer;
    if (!offer) return { status: 400, error: 'No pending Job Change offer.' };

    const accept = Boolean(payload.accept);
    if (!accept) {
      jobState.pendingJobChangeOffer = null;
      commitState(ctx);
      return { ok: true, declined: true, character: ch };
    }

    const chosenId = offer.targetJobId || String(payload.targetJobId || '').trim();
    if (!chosenId) return { status: 400, error: 'targetJobId is required to accept an open Job Change offer.' };
    const targetJob = findJobById(chosenId, ctx.state.customJobs);
    if (!targetJob) return { status: 404, error: `Unknown target Job: ${chosenId}` };
    if (!offer.targetJobId && ctx.role !== 'dm') {
      const isUnlockedStarter =
        (targetJob.tier || 1) === 1 &&
        targetJob.unlocked !== false &&
        (ctx.state.unlockedJobs.some((j) => j.id.toLowerCase() === targetJob.id.toLowerCase() && j.unlocked !== false) ||
          ctx.state.customJobs.some((j) => j.id.toLowerCase() === targetJob.id.toLowerCase() && j.unlocked !== false));
      if (!isUnlockedStarter) {
        return { status: 403, error: 'Open Job Change offers can only select an unlocked Tier 1 Starter Job.' };
      }
    }
    if (targetJob.exclusiveToCharacterId && targetJob.exclusiveToCharacterId !== ch.id && ctx.role !== 'dm') {
      return { status: 403, error: 'That custom Job is exclusive to another Adventurer.' };
    }

    const swapRes = swapCharacterJobLine(ch, targetJob, ctx.state.customJobs, ctx);
    logPlayerHistory(
      ctx.state,
      ch.id,
      'system',
      `Changed Job from ${swapRes.swappedFrom || 'None'} to ${swapRes.swappedTo}${swapRes.restored ? ' (progress restored)' : ''}.`,
    );
    pushSystemToast(ctx, {
      title: 'JOB CHANGED!',
      message: `${ch.name} switched to ${targetJob.icon} ${targetJob.name}!`,
      category: 'loot',
      target: 'all',
    });
    commitState(ctx);
    return { ok: true, character: ch, ...swapRes };
  }

  if (subAction === 'grant_advancement_seal') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can grant Advancement Seals.' };
    const ch = ctx.state.characters[String(payload.characterId || '')];
    if (!ch) return { status: 404, error: 'Character not found.' };
    const delta = Math.trunc(Number(payload.delta ?? 1));
    const jobState = ensureCharacterJobState(ch, ctx.state.customJobs);
    jobState.advancementSeals = Math.max(0, (jobState.advancementSeals || 0) + delta);
    if (delta > 0) {
      pushSystemToast(ctx, {
        title: 'ADVANCEMENT SEAL GRANTED',
        message: `${ch.name} received ${delta} Job Advancement Seal${delta === 1 ? '' : 's'}!`,
        category: 'loot',
        target: ch.id,
      });
    }
    commitState(ctx);
    return { ok: true, character: ch, advancementSeals: jobState.advancementSeals };
  }

  if (subAction === 'grant_job_xp') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can grant Job XP.' };
    const ch = ctx.state.characters[String(payload.characterId || '')];
    if (!ch) return { status: 404, error: 'Character not found.' };
    const active = getActiveJobLine(ch, ctx.state.customJobs);
    if (!active) return { status: 400, error: 'Adventurer has no active Job.' };

    let totalAmount = Math.max(0, Math.floor(Number(payload.amount || 0)));
    const targetLevel = Number(payload.targetLevel || 0);
    if (targetLevel > active.line.jobLevel) {
      const maxLv = active.job.maxJobLevel || JOB_TIER_META[active.line.tier].maxJobLevel;
      const clampedTarget = Math.min(maxLv, Math.floor(targetLevel));
      // Accumulate exact XP needed to reach clampedTarget
      let needed = 0;
      let simLv = active.line.jobLevel;
      let simXp = active.line.jobXp;
      let simToNext = active.line.jobXpToNext;
      while (simLv < clampedTarget) {
        needed += Math.max(1, simToNext - simXp);
        simLv += 1;
        simXp = 0;
        simToNext = Math.round(
          ([0, 36, 75, 130, 210, 320][active.line.tier] || 36) +
            (simLv - 1) * ([0, 12, 22, 34, 52, 75][active.line.tier] || 12) +
            Math.floor((simLv - 1) * (simLv - 1) * (active.line.tier * 0.75)),
        );
      }
      totalAmount = Math.max(totalAmount, needed);
    }

    const res = grantCharacterJobXp(ch, totalAmount, ctx.state.customJobs, ctx);
    commitState(ctx);
    return { ok: true, character: ch, ...res };
  }

  if (subAction === 'create_custom_job' || subAction === 'update_custom_job') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can author custom Jobs.' };
    const rawJob = payload.job as Record<string, unknown> | undefined;
    if (!rawJob || typeof rawJob !== 'object') return { status: 400, error: 'job object is required.' };
    const normalized = normalizeCustomJob(
      rawJob,
      subAction === 'update_custom_job' ? String(rawJob.id || payload.jobId || '') : undefined,
    );
    const idx = ctx.state.customJobs.findIndex((j) => j.id.toLowerCase() === normalized.id.toLowerCase());
    if (idx >= 0) {
      ctx.state.customJobs[idx] = normalized;
    } else {
      ctx.state.customJobs.push(normalized);
    }
    // Mirror Tier 1 unlocked custom jobs into unlockedJobs; remove if locked
    if ((normalized.tier || 1) === 1 && normalized.unlocked !== false) {
      const uIdx = ctx.state.unlockedJobs.findIndex((j) => j.id.toLowerCase() === normalized.id.toLowerCase());
      if (uIdx >= 0) ctx.state.unlockedJobs[uIdx] = normalized;
      else ctx.state.unlockedJobs.push(normalized);
    } else {
      ctx.state.unlockedJobs = ctx.state.unlockedJobs.filter((j) => j.id.toLowerCase() !== normalized.id.toLowerCase());
    }
    commitState(ctx);
    return { ok: true, job: normalized, customJobs: ctx.state.customJobs };
  }

  if (subAction === 'delete_custom_job') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can delete custom Jobs.' };
    const jobId = String(payload.jobId || '').trim().toLowerCase();
    if (!jobId) return { status: 400, error: 'jobId is required.' };
    ctx.state.customJobs = ctx.state.customJobs.filter((j) => j.id.toLowerCase() !== jobId);
    ctx.state.unlockedJobs = ctx.state.unlockedJobs.filter((j) => j.id.toLowerCase() !== jobId);
    commitState(ctx);
    return { ok: true, deletedJobId: jobId, customJobs: ctx.state.customJobs };
  }

  if (subAction === 'craft_custom_job_ai') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can craft custom Jobs.' };
    const concept = String(payload.concept || '').trim();
    if (!concept) return { status: 400, error: 'concept is required.' };
    const result = await craftCustomJobWithAi({
      concept,
      tier: (Number(payload.tier) >= 1 && Number(payload.tier) <= 5 ? Number(payload.tier) : 1) as JobTier,
      parentJobIds: Array.isArray(payload.parentJobIds) ? payload.parentJobIds.map((p) => String(p)) : [],
      archetype: payload.archetype as JobDefinition['archetype'],
      exclusiveToCharacterId: payload.exclusiveToCharacterId ? String(payload.exclusiveToCharacterId) : null,
      mode: payload.mode === 'local' ? 'local' : 'ai',
    });
    return { ok: true, ...result };
  }

  return { status: 400, error: `Unknown job_action subAction: ${subAction}` };
}
