import crypto from 'crypto';
import {
  BUILDING_BLUEPRINTS,
  DEFAULT_COMBAT_MAX_ROUNDS,
  generateArenaTerrainFromPrompt,
  generateThemedStoryBeat,
  scaleMonsterForFloor,
  type BeatEncounterSpec,
  type Monster,
  type Settlement,
  type SettlementBuildParticipant,
  type SettlementBuildProject,
  type SettlementBuildRole,
  type SettlementBuildRoundResult,
  type SettlementBuildState,
  type SettlementBuilding,
  type SettlementBuildingType,
  type StoryBeat,
} from '../../../shared/index';
import { craftSettlementBuildState } from '../services/settlementBuildCrafter';
import {
  awardBeatCompletionXpOnce,
  clearPartyCombatEffects,
  commitState,
  findOrCreatePartyFloorSettlement,
  getActivePartyAdventurers,
  grantXpToCharacter,
  logPlayerHistory,
  pushSystemToast,
  recordChronicleEvent,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
} from '../services/gameHelpers';
import { createDefaultBeatArena } from '../store/initialState';
import { spawnMonsterAction } from './combatActions';
import { grantBeatCompletionUnlocks } from '../services/beatUnlocks';
import {
  completeLinkedSettlementMainQuest,
  ensureSettlementMainQuest,
  syncSettlementObjectiveComplete,
} from './questActions';
import type { ActionRequestContext, ActionResult } from './types';

function rollDie(sides: number, forced?: number): number {
  if (typeof forced === 'number' && Number.isFinite(forced)) {
    return Math.max(1, Math.min(sides, Math.trunc(forced)));
  }
  return crypto.randomInt(1, sides + 1);
}

function getStatMod(
  ch: NonNullable<ActionRequestContext['state']['characters'][string]>,
  stat: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER',
): number {
  const val = Number(ch.stats?.[stat] ?? 10);
  return Math.floor((val - 10) / 2);
}

function pickBestStat(
  ch: NonNullable<ActionRequestContext['state']['characters'][string]>,
  candidates: Array<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER'>,
): { stat: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER'; mod: number } {
  let best = candidates[0];
  let bestMod = getStatMod(ch, best);
  for (let i = 1; i < candidates.length; i++) {
    const m = getStatMod(ch, candidates[i]);
    if (m > bestMod) {
      best = candidates[i];
      bestMod = m;
    }
  }
  return { stat: best, mod: bestMod };
}

function ensureParticipant(sb: SettlementBuildState, charId: string, charName: string): SettlementBuildParticipant {
  sb.participants = sb.participants || {};
  if (!sb.participants[charId]) {
    sb.participants[charId] = {
      characterId: charId,
      characterName: charName,
      gatherCount: 0,
      buildCount: 0,
      defendCount: 0,
      skirmishCount: 0,
      totalActions: 0,
      xpEarned: 0,
    };
  } else {
    sb.participants[charId].characterName = charName;
  }
  return sb.participants[charId];
}

function recomputePriorityProject(sb: SettlementBuildState): void {
  const unfinished = (sb.projects || []).filter((p) => p.status !== 'completed');
  if (unfinished.length === 0) {
    sb.activePriorityProjectId = null;
    return;
  }

  const counts = new Map<string, number>();
  for (const proj of unfinished) {
    counts.set(proj.id, 0);
  }
  for (const voteId of Object.values(sb.priorityVotes || {})) {
    if (counts.has(voteId)) {
      counts.set(voteId, (counts.get(voteId) || 0) + 1);
    }
  }

  let winnerId = unfinished.some((p) => p.id === sb.activePriorityProjectId)
    ? sb.activePriorityProjectId!
    : unfinished[0].id;
  let maxVotes = counts.get(winnerId) || 0;

  for (const proj of unfinished) {
    const v = counts.get(proj.id) || 0;
    if (v > maxVotes) {
      maxVotes = v;
      winnerId = proj.id;
    }
  }

  sb.activePriorityProjectId = winnerId;
}

function recomputeDeityChoice(ctx: ActionRequestContext, sb: SettlementBuildState): void {
  const deities = ctx.state.deities || [];
  if (deities.length === 0) return;
  const counts = new Map<string, number>();
  for (const deityId of Object.values(sb.deityVotes || {})) {
    if (deities.some((d) => d.id === deityId)) {
      counts.set(deityId, (counts.get(deityId) || 0) + 1);
    }
  }
  if (counts.size === 0) return;

  let winnerId: string | null = null;
  let maxVotes = 0;
  for (const [dId, count] of counts.entries()) {
    if (count > maxVotes) {
      maxVotes = count;
      winnerId = dId;
    }
  }
  if (!winnerId) return;
  const deity = deities.find((d) => d.id === winnerId);
  if (!deity) return;

  for (const proj of sb.projects || []) {
    if (proj.requiresDeityChoice) {
      proj.chosenDeityId = deity.id;
      proj.chosenDeityName = deity.name;
    }
  }
}

function resolveSettlementBuildBeat(
  state: ActionRequestContext['state'],
  beatIdRaw: unknown,
  role: string,
): { beat?: StoryBeat; sb?: SettlementBuildState; error?: ActionResult } {
  const beats = state.storyBeats || [];
  const beatId = typeof beatIdRaw === 'string' && beatIdRaw.trim() ? beatIdRaw.trim() : null;
  const beat = beatId
    ? beats.find((b) => b.id === beatId)
    : role === 'dm'
      ? beats.find((b) => b.beatType === 'settlement_build' && b.presented && b.status === 'active') ||
        beats.find((b) => b.beatType === 'settlement_build' && b.status !== 'resolved') ||
        beats.find((b) => b.beatType === 'settlement_build')
      : beats.find((b) => b.beatType === 'settlement_build' && b.presented && b.status === 'active') ||
        beats.find((b) => b.beatType === 'settlement_build' && b.presented && b.status !== 'resolved');

  if (!beat || beat.beatType !== 'settlement_build') {
    return { error: { status: 404, error: 'Active Settlement Build beat not found.' } };
  }
  if (!beat.settlementBuild) {
    beat.settlementBuild = craftSettlementBuildState({ prompt: beat.narration || beat.title, floor: beat.floor });
  }
  return { beat, sb: beat.settlementBuild };
}

function syncCompletedProjectsToSettlement(ctx: ActionRequestContext, beat: StoryBeat, sb: SettlementBuildState): Settlement {
  const floor = Math.max(1, Number(beat.floor) || 1);
  const settlement = findOrCreatePartyFloorSettlement(ctx.state, floor, {
    targetSettlementId: sb.targetSettlementId,
    preferredName: sb.settlementName || `Floor ${floor} Sanctuary`,
    biome: beat.arena?.biome || 'forest',
    ownerPartyName: ctx.state.session?.title || 'Adventurers',
  });

  settlement.buildings = settlement.buildings || [];
  const nowIso = new Date().toISOString();

  for (const proj of sb.projects || []) {
    if (proj.status !== 'completed') continue;
    const bType = proj.buildingType as SettlementBuildingType;
    const blueprint = BUILDING_BLUEPRINTS[bType];
    const lvl1Spec = blueprint?.levels?.[0];
    const existing = settlement.buildings.find((b) => b.type === bType);
    if (existing) {
      existing.level = Math.max(1, existing.level || 1);
      existing.targetLevel = Math.max(existing.level, existing.targetLevel || 1);
      existing.status = 'active';
      existing.completedAt = existing.completedAt || nowIso;
    } else {
      const created: SettlementBuilding = {
        id: `bld-${bType}-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
        type: bType,
        level: 1,
        targetLevel: 1,
        status: 'active',
        fundedGold: lvl1Spec?.requiredGold || 0,
        requiredGold: lvl1Spec?.requiredGold || 0,
        fundedManaStones: lvl1Spec?.requiredManaStones || 0,
        requiredManaStones: lvl1Spec?.requiredManaStones || 0,
        beatsCompleted: 1,
        beatsRequired: 1,
        startedAt: nowIso,
        completedAt: nowIso,
      };
      settlement.buildings.push(created);
    }

    if (bType === 'shrine') {
      settlement.shrineUnlocked = true;
      if (proj.chosenDeityId) {
        settlement.dedicatedDeityId = proj.chosenDeityId;
        settlement.dedicatedDeityName = proj.chosenDeityName || null;
      }
    }
  }

  const nextName = sb.namingPoll?.winningName || sb.settlementName;
  const isGenericName =
    !settlement.name ||
    settlement.name === 'Camp Zero — First Clearing' ||
    /^Floor \d+\s+(?:Sanctuary|Outpost)$/i.test(settlement.name.trim());
  if (nextName && (sb.namingPoll?.stage === 'resolved' || (isGenericName && nextName !== settlement.name))) {
    settlement.name = nextName;
  }
  sb.targetSettlementId = settlement.id;
  sb.syncedSettlementId = settlement.id;
  return settlement;
}

interface NamingCandidateTally {
  key: string;
  displayName: string;
  nominators: string[];
  voteCount: number;
  earliestSubmittedAt: string;
}

function collectNamingCandidates(sb: SettlementBuildState): NamingCandidateTally[] {
  const subs = Object.values(sb.namingPoll?.submissions || {}).sort((a, b) =>
    String(a.submittedAt || '').localeCompare(String(b.submittedAt || '')),
  );
  const byKey = new Map<string, NamingCandidateTally>();
  for (const sub of subs) {
    const clean = String(sub.proposedName || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.nominators.includes(sub.playerName)) {
        existing.nominators.push(sub.playerName);
      }
    } else {
      byKey.set(key, {
        key,
        displayName: clean,
        nominators: [sub.playerName],
        voteCount: 0,
        earliestSubmittedAt: sub.submittedAt || '',
      });
    }
  }
  for (const voteKey of Object.values(sb.namingPoll?.votes || {})) {
    const normalized = String(voteKey || '').trim().toLowerCase();
    const cand = byKey.get(normalized);
    if (cand) cand.voteCount += 1;
  }
  return Array.from(byKey.values());
}

function syncProjectsAndAutoStartNamingPoll(ctx: ActionRequestContext, beat: StoryBeat, sb: SettlementBuildState): void {
  ensureSettlementMainQuest(ctx, beat, sb);
  for (const proj of sb.projects || []) {
    if (proj.status === 'completed') {
      syncSettlementObjectiveComplete(ctx, beat.id, proj.id);
    }
  }
  const allComplete = (sb.projects || []).length > 0 && sb.projects.every((p) => p.status === 'completed');
  if (allComplete && (!sb.namingPoll || sb.namingPoll.stage === 'idle')) {
    sb.namingPoll = {
      stage: 'nominate',
      submissions: {},
      votes: {},
      startedAt: new Date().toISOString(),
    };
    pushSystemToast(ctx, {
      title: 'ALL STRUCTURES BUILT!',
      message: `All structures at ${sb.settlementName} are complete! Adventurers: submit your name suggestion for the settlement.`,
      category: 'loot',
    });
  }
}

function applyNamingWinner(ctx: ActionRequestContext, beat: StoryBeat, sb: SettlementBuildState, winningName: string): void {
  const cleanName = winningName.trim().slice(0, 36);
  sb.namingPoll = sb.namingPoll || { stage: 'resolved', submissions: {}, votes: {} };
  sb.namingPoll.stage = 'resolved';
  sb.namingPoll.winningName = cleanName;
  sb.namingPoll.resolvedAt = new Date().toISOString();
  sb.settlementName = cleanName;

  const floor = Math.max(1, Number(beat.floor) || 1);
  const existingSettlement =
    (sb.syncedSettlementId && (ctx.state.settlements || []).find((s) => s.id === sb.syncedSettlementId)) ||
    (sb.targetSettlementId && (ctx.state.settlements || []).find((s) => s.id === sb.targetSettlementId)) ||
    (floor === 1 ? (ctx.state.settlements || []).find((s) => s.id === 'settlement-primary' && s.kind !== 'city') : undefined);
  if (existingSettlement) {
    existingSettlement.name = cleanName;
  }

  ensureSettlementMainQuest(ctx, beat, sb);
  syncSettlementObjectiveComplete(ctx, beat.id, 'obj-name-settlement');

  pushSystemToast(ctx, {
    title: 'SETTLEMENT NAMED!',
    message: `By party consensus, your settlement is named "${cleanName}"!`,
    category: 'loot',
  });
  recordChronicleEvent(ctx.state, {
    floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'town',
    summary: `Adventurers named their Floor ${floor} settlement "${cleanName}".`,
  });
}

export function syncLinkedSettlementBuildOnCombatEnd(
  ctx: ActionRequestContext,
  combatBeat: StoryBeat,
  outcome: 'resolved' | 'failed',
): void {
  if (!combatBeat?.returnToBeatId) return;
  const parentBeat = (ctx.state.storyBeats || []).find((b) => b.id === combatBeat.returnToBeatId);
  if (!parentBeat || parentBeat.beatType !== 'settlement_build' || !parentBeat.settlementBuild) return;

  const sb = parentBeat.settlementBuild;
  sb.clearedSkirmishBeatIds = sb.clearedSkirmishBeatIds || [];
  if (outcome === 'resolved' && sb.clearedSkirmishBeatIds.includes(combatBeat.id)) {
    return;
  }

  sb.activeSkirmishBeatId = null;
  sb.pendingSkirmishAlert = null;
  parentBeat.presented = true;
  if (parentBeat.status === 'upcoming') parentBeat.status = 'active';

  if (outcome === 'resolved') {
    sb.clearedSkirmishBeatIds.push(combatBeat.id);
    sb.threatLevel = 0;
    sb.materials = Math.max(0, Number(sb.materials || 0)) + 2;

    const participantsInCombat = (combatBeat.arena?.tokens || []).filter((t) => t.type === 'player');
    const charIds =
      participantsInCombat.length > 0
        ? participantsInCombat.map((t) => t.id)
        : Object.keys(ctx.state.characters || {}).filter((id) => Number(ctx.state.characters?.[id]?.hp ?? 0) > 0);
    const skirmishXp = Math.max(5, Number(sb.xpPerAction || 15));
    for (const cid of charIds) {
      const ch = ctx.state.characters?.[cid];
      if (!ch) continue;
      const part = ensureParticipant(sb, ch.id, ch.name);
      part.skirmishCount += 1;
      part.totalActions += 1;
      grantXpToCharacter(ctx.state, ch, skirmishXp);
      part.xpEarned += skirmishXp;
      syncCharacterDerived(ctx, ch.id);
    }

    pushSystemToast(ctx, {
      title: 'CAMP SKIRMISH CLEARED!',
      message: `Adventurers drove off "${combatBeat.title}" (+2 Building Materials scavenged, +${skirmishXp} XP, Threat reset to 0%).`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(parentBeat.floor) || 1),
      beatId: parentBeat.id,
      beatTitle: parentBeat.title,
      category: 'story',
      summary: `Skirmish "${combatBeat.title}" cleared; Adventurers returned to ${sb.settlementName} (+2 Materials, +${skirmishXp} XP).`,
    });
  } else {
    sb.threatLevel = Math.max(0, Number(sb.threatLevel || 0) - 20);
    pushSystemToast(ctx, {
      title: 'CAMP SKIRMISH RETREAT',
      message: `Adventurers fell back to ${sb.settlementName} (Threat lowered to ${sb.threatLevel}%).`,
      category: 'warning',
    });
  }
}

export function settlementBuildAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const sub = String(payload.subAction || '');
  const isDm = ctx.role === 'dm';

  if (sub === 'return_to_settlement_build') {
    const { beat, sb, error } = resolveSettlementBuildBeat(ctx.state, payload.beatId, ctx.role);
    if (error || !beat || !sb) return error!;
    const skirmishBeat = sb.activeSkirmishBeatId
      ? (ctx.state.storyBeats || []).find((b) => b.id === sb.activeSkirmishBeatId)
      : (ctx.state.storyBeats || []).find(
          (b) => b.returnToBeatId === beat.id && (b.status === 'active' || b.status === 'resolved' || b.status === 'failed'),
        );
    const skirmishConcluded = Boolean(
      skirmishBeat && (skirmishBeat.status === 'resolved' || skirmishBeat.status === 'failed'),
    );
    if (!isDm && !skirmishConcluded) {
      return { status: 403, error: 'Only the DM can end an active skirmish early.' };
    }
    if (skirmishBeat) {
      const allMonstersDead = (skirmishBeat.arena?.tokens || [])
        .filter((t) => t.type === 'monster')
        .every((t) => {
          const mon = (ctx.state.monsters || []).find((m) => m.id === t.id);
          return (mon ? Number(mon.hp ?? 0) : Number(t.hp ?? 0)) <= 0;
        });
      if (skirmishBeat.status === 'resolved' || allMonstersDead) {
        if (skirmishBeat.status !== 'resolved') skirmishBeat.status = 'resolved';
        syncLinkedSettlementBuildOnCombatEnd(ctx, skirmishBeat, 'resolved');
      }
    }
    sb.activeSkirmishBeatId = null;
    if (ctx.state.combat?.active) {
      ctx.state.combat.active = false;
      clearPartyCombatEffects(ctx);
    }
    for (const b of ctx.state.storyBeats || []) {
      b.presented = b.id === beat.id;
    }
    beat.status = 'active';
    beat.presented = true;
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  const { beat, sb, error } = resolveSettlementBuildBeat(ctx.state, payload.beatId, ctx.role);
  if (error || !beat || !sb) return error!;

  if (sub === 'vote_priority') {
    const projectId = String(payload.projectId || '').trim();
    const project = (sb.projects || []).find((p) => p.id === projectId);
    if (!project) return { status: 404, error: 'Project not found.' };
    if (project.status === 'completed') return { status: 400, error: 'That structure is already completed.' };

    const auth = resolveAuthorizedCharacter(ctx, typeof payload.characterId === 'string' ? payload.characterId : undefined);
    if (auth.error) return auth.error;
    const ch = auth.ch!;

    sb.priorityVotes = sb.priorityVotes || {};
    sb.priorityVotes[ch.id] = project.id;
    recomputePriorityProject(sb);
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'vote_deity') {
    const deityId = String(payload.deityId || '').trim();
    const deity = (ctx.state.deities || []).find((d) => d.id === deityId);
    if (!deity) return { status: 404, error: 'Deity not found.' };

    const auth = resolveAuthorizedCharacter(ctx, typeof payload.characterId === 'string' ? payload.characterId : undefined);
    if (auth.error) return auth.error;
    const ch = auth.ch!;

    sb.deityVotes = sb.deityVotes || {};
    sb.deityVotes[ch.id] = deity.id;
    recomputeDeityChoice(ctx, sb);
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'submit_action') {
    if (beat.status === 'resolved') return { status: 400, error: 'This Settlement Build beat is already resolved.' };
    const role = String(payload.role || '') as SettlementBuildRole;
    if (role !== 'gather' && role !== 'build' && role !== 'defend') {
      return { status: 400, error: 'Role must be gather, build, or defend.' };
    }

    const auth = resolveAuthorizedCharacter(ctx, typeof payload.characterId === 'string' ? payload.characterId : undefined);
    if (auth.error) return auth.error;
    const ch = auth.ch!;

    let targetProjectId: string | null = null;
    if (typeof payload.targetProjectId === 'string' && payload.targetProjectId.trim()) {
      const target = (sb.projects || []).find((p) => p.id === payload.targetProjectId && p.status !== 'completed');
      if (target) targetProjectId = target.id;
    }

    sb.pendingActions = sb.pendingActions || {};
    sb.pendingActions[ch.id] = {
      characterId: ch.id,
      characterName: ch.name,
      role,
      targetProjectId,
      submittedAt: new Date().toISOString(),
    };
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'dm_set_priority') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    const projectId = String(payload.projectId || '').trim();
    const proj = (sb.projects || []).find((p) => p.id === projectId && p.status !== 'completed');
    if (!proj) return { status: 404, error: 'Unfinished project not found.' };
    sb.activePriorityProjectId = proj.id;
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'dm_set_deity') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    const deityId = String(payload.deityId || '').trim();
    const deity = (ctx.state.deities || []).find((d) => d.id === deityId);
    if (!deity) return { status: 404, error: 'Deity not found.' };
    for (const proj of sb.projects || []) {
      if (proj.requiresDeityChoice || proj.buildingType === 'shrine') {
        proj.chosenDeityId = deity.id;
        proj.chosenDeityName = deity.name;
      }
    }
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'dm_adjust_state') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    if (payload.materials !== undefined) {
      sb.materials = Math.max(0, Math.trunc(Number(payload.materials) || 0));
    }
    if (payload.threatLevel !== undefined) {
      sb.threatLevel = Math.max(0, Math.min(100, Math.trunc(Number(payload.threatLevel) || 0)));
    }
    if (payload.campIntegrity !== undefined) {
      sb.campIntegrity = Math.max(0, Math.min(sb.maxCampIntegrity || 10, Math.trunc(Number(payload.campIntegrity) || 0)));
    }
    if (typeof payload.settlementName === 'string' && payload.settlementName.trim()) {
      sb.settlementName = payload.settlementName.trim().slice(0, 80);
    }
    if (typeof payload.projectId === 'string' && payload.projectProgress !== undefined) {
      const proj = (sb.projects || []).find((p) => p.id === payload.projectId);
      if (proj) {
        proj.progress = Math.max(0, Math.min(proj.requiredWork, Math.trunc(Number(payload.projectProgress) || 0)));
        proj.status = proj.progress >= proj.requiredWork ? 'completed' : proj.progress > 0 ? 'in_progress' : 'pending';
        if (proj.status === 'completed' && !proj.completedAt) proj.completedAt = new Date().toISOString();
        recomputePriorityProject(sb);
      }
    }
    syncProjectsAndAutoStartNamingPoll(ctx, beat, sb);
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'resolve_round') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    if (beat.status === 'resolved') return { status: 400, error: 'Settlement Build beat is already resolved.' };
    const actions = Object.values(sb.pendingActions || {});
    if (actions.length === 0) {
      return { status: 400, error: 'At least one Adventurer must lock in Gather, Build, or Defend before resolving.' };
    }

    const floor = Math.max(1, Number(beat.floor) || 1);
    const baseDc = 10 + Math.min(4, floor); // 11 on Floor 1
    const wallBuilt = (sb.projects || []).some((p) => p.buildingType === 'wall' && p.status === 'completed');
    const effectiveAmbushPct = Math.max(10, Number(sb.ambushChancePct || 35) - (wallBuilt ? 15 : 0));

    // Optional deterministic test overrides
    const forcedRolls = Array.isArray(payload._testRolls) ? (payload._testRolls as number[]) : null;
    const forcedAmbushRoll = typeof payload._testAmbushRoll === 'number' ? Number(payload._testAmbushRoll) : null;
    const forcedDamageRoll = typeof payload._testDamageRoll === 'number' ? Number(payload._testDamageRoll) : null;
    let rollCursor = 0;

    let materialsGained = 0;
    let materialsSpent = 0;
    let buildProgressAdded = 0;
    let campDefense = 0;
    let ambushCount = 0;
    const gathererIds: string[] = [];
    const defenderIds: string[] = [];
    const entries: SettlementBuildRoundResult['entries'] = [];

    for (const act of actions) {
      const ch = ctx.state.characters?.[act.characterId];
      if (!ch) continue;

      const d20 = rollDie(20, forcedRolls ? forcedRolls[rollCursor++] : undefined);
      const statPick =
        act.role === 'gather'
          ? pickBestStat(ch, ['STR', 'PER', 'AGI'])
          : act.role === 'defend'
            ? pickBestStat(ch, ['STR', 'AGI', 'PER'])
            : pickBestStat(ch, ['STR', 'INT', 'VIT']);

      const total = d20 + statPick.mod;
      const outcome: 'crit' | 'success' | 'fail' = d20 === 20 ? 'crit' : total >= baseDc ? 'success' : 'fail';
      const part = ensureParticipant(sb, ch.id, ch.name);
      part.totalActions += 1;

      let effectSummary = '';
      let xpBonus = outcome === 'crit' ? 5 : 0;

      if (act.role === 'gather') {
        part.gatherCount += 1;
        gathererIds.push(ch.id);
        const gained = outcome === 'crit' ? 3 : outcome === 'success' ? 2 : 1;
        sb.materials = Math.max(0, Number(sb.materials || 0)) + gained;
        materialsGained += gained;

        const ambushRoll = rollDie(100, forcedAmbushRoll ?? undefined);
        const ambushed = ambushRoll <= effectiveAmbushPct;
        if (ambushed) ambushCount += 1;
        effectSummary = `+${gained} Materials${ambushed ? ' (Ambush spotted!)' : ''}`;
      } else if (act.role === 'defend') {
        part.defendCount += 1;
        defenderIds.push(ch.id);
        const defGain = outcome === 'crit' ? 3 : outcome === 'success' ? 2 : 1;
        campDefense += defGain;
        effectSummary = `+${defGain} Camp Defense`;
      } else {
        part.buildCount += 1;
        const targetProj =
          (act.targetProjectId && (sb.projects || []).find((p) => p.id === act.targetProjectId && p.status !== 'completed')) ||
          (sb.activePriorityProjectId && (sb.projects || []).find((p) => p.id === sb.activePriorityProjectId && p.status !== 'completed')) ||
          (sb.projects || []).find((p) => p.status !== 'completed') ||
          null;

        if (!targetProj) {
          sb.materials = Math.max(0, Number(sb.materials || 0)) + 1;
          materialsGained += 1;
          effectSummary = 'All projects complete — scavenged +1 Material';
        } else if (Number(sb.materials || 0) <= 0) {
          // No dead turns: scavenge +1 Material when stockpile is empty
          sb.materials = 1;
          materialsGained += 1;
          effectSummary = `No materials left — scavenged +1 Material for ${targetProj.name}`;
        } else {
          sb.materials -= 1;
          materialsSpent += 1;
          const work = outcome === 'crit' ? 3 : outcome === 'success' ? 2 : 1;
          const before = targetProj.progress;
          targetProj.progress = Math.min(targetProj.requiredWork, targetProj.progress + work);
          const actual = targetProj.progress - before;
          buildProgressAdded += actual;
          if (targetProj.progress >= targetProj.requiredWork) {
            targetProj.status = 'completed';
            targetProj.completedAt = new Date().toISOString();
            recomputePriorityProject(sb);
            effectSummary = `Built ${targetProj.name} (+${actual} → COMPLETED!)`;
            pushSystemToast(ctx, {
              title: `${targetProj.name.toUpperCase()} COMPLETED!`,
              message: `${ch.name} finished ${targetProj.name} at ${sb.settlementName}.`,
              category: 'loot',
            });
            recordChronicleEvent(ctx.state, {
              floor,
              beatId: beat.id,
              beatTitle: beat.title,
              category: 'town',
              actor: ch.name,
              summary: `${targetProj.name} completed at ${sb.settlementName}.`,
            });
          } else {
            targetProj.status = 'in_progress';
            effectSummary = `Built ${targetProj.name} (${targetProj.progress}/${targetProj.requiredWork})`;
          }
        }
      }

      const baseXp = Math.max(5, Number(sb.xpPerAction || 15));
      const xpAwarded = baseXp + xpBonus;
      grantXpToCharacter(ctx.state, ch, xpAwarded);
      part.xpEarned += xpAwarded;
      syncCharacterDerived(ctx, ch.id);

      entries.push({
        characterId: ch.id,
        characterName: ch.name,
        role: act.role,
        stat: statPick.stat,
        d20,
        mod: statPick.mod,
        total,
        dc: baseDc,
        outcome,
        effectSummary,
        xpAwarded,
      });
    }

    // Threat & Quick Clash evaluation
    sb.pendingSkirmishAlert = null;
    sb.threatLevel = Math.min(100, Number(sb.threatLevel || 0) + 30 + ambushCount * 15);
    let raidTriggered = false;
    const ambushTriggered = ambushCount > 0;
    if (sb.threatLevel >= 100) {
      raidTriggered = true;
      sb.threatLevel = 0;
    }

    let clashOutcome: SettlementBuildRoundResult['clashOutcome'] = 'none';
    let clashSummary = '';

    if (ambushTriggered || raidTriggered) {
      const mobPower = Math.max(1, 2 + floor + (raidTriggered ? 1 : 0) - (wallBuilt ? 1 : 0));
      const reason = raidTriggered
        ? `Night Raid by ${sb.mobPresetName}!`
        : `${ambushCount > 1 ? 'Multiple gatherer ambushes' : 'Gatherer ambush'} by ${sb.mobPresetName}!`;

      sb.pendingSkirmishAlert = {
        reason,
        threatScore: mobPower,
        triggeredRound: sb.round,
      };

      if (campDefense >= mobPower) {
        clashOutcome = 'repelled';
        sb.materials += 1;
        materialsGained += 1;
        for (const defId of defenderIds) {
          const ch = ctx.state.characters?.[defId];
          if (!ch) continue;
          grantXpToCharacter(ctx.state, ch, 5);
          if (sb.participants[defId]) sb.participants[defId].xpEarned += 5;
          const entry = entries.find((e) => e.characterId === defId);
          if (entry) entry.xpAwarded += 5;
        }
        clashSummary = `Defenders repelled ${sb.mobPresetName} (Defense ${campDefense} vs Power ${mobPower})! +1 Material & +5 Defender XP.`;
      } else if (campDefense > 0) {
        clashOutcome = 'scratched';
        const targetPool = [...defenderIds, ...gathererIds];
        const victimId = targetPool[0] || entries[0]?.characterId;
        const victim = victimId ? ctx.state.characters?.[victimId] : undefined;
        const rawDmg = rollDie(4, forcedDamageRoll ?? undefined);
        if (victim) {
          const applied = Math.max(0, Math.min(Math.max(0, victim.hp - 1), rawDmg));
          victim.hp = Math.max(1, victim.hp - applied);
          syncCharacterDerived(ctx, victim.id);
          const entry = entries.find((e) => e.characterId === victim.id);
          if (entry && applied > 0) entry.hpDelta = -applied;
          clashSummary = `${sb.mobPresetName} broke past partial defense (${campDefense}/${mobPower}): ${victim.name} took ${applied} dmg.`;
        }
      } else {
        clashOutcome = 'breached';
        const exposedIds = gathererIds.length > 0 ? gathererIds : entries.map((e) => e.characterId);
        const rawDmg = rollDie(4, forcedDamageRoll ?? undefined) + 1;
        const damagedNames: string[] = [];
        for (const eid of exposedIds) {
          const victim = ctx.state.characters?.[eid];
          if (!victim) continue;
          const applied = Math.max(0, Math.min(Math.max(0, victim.hp - 1), rawDmg));
          victim.hp = Math.max(1, victim.hp - applied);
          syncCharacterDerived(ctx, victim.id);
          const entry = entries.find((e) => e.characterId === victim.id);
          if (entry && applied > 0) entry.hpDelta = -applied;
          damagedNames.push(`${victim.name} (-${applied} HP)`);
        }
        sb.campIntegrity = Math.max(0, Number(sb.campIntegrity ?? 10) - 1);
        clashSummary = `Unprotected camp breached by ${sb.mobPresetName}! ${damagedNames.join(', ')}. Integrity ${sb.campIntegrity}/${sb.maxCampIntegrity}.`;
      }
    }

    const activeProj = (sb.projects || []).find((p) => p.id === sb.activePriorityProjectId) || null;
    const roundResult: SettlementBuildRoundResult = {
      round: sb.round,
      resolvedAt: new Date().toISOString(),
      priorityProjectId: activeProj?.id || null,
      priorityProjectName: activeProj?.name || null,
      materialsGained,
      materialsSpent,
      buildProgressAdded,
      campDefense,
      ambushTriggered,
      raidTriggered,
      clashOutcome,
      ...(clashSummary ? { clashSummary } : {}),
      entries,
    };

    sb.roundLog = [...(sb.roundLog || []), roundResult].slice(-25);
    sb.pendingActions = {};
    sb.round += 1;

    syncProjectsAndAutoStartNamingPoll(ctx, beat, sb);
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb, roundResult };
  }

  if (sub === 'start_naming_poll') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    ensureSettlementMainQuest(ctx, beat, sb);
    const keepSubs = sb.namingPoll?.stage && sb.namingPoll.stage !== 'idle' && sb.namingPoll.stage !== 'resolved'
      ? sb.namingPoll.submissions || {}
      : {};
    sb.namingPoll = {
      stage: 'nominate',
      submissions: keepSubs,
      votes: {},
      startedAt: new Date().toISOString(),
    };
    pushSystemToast(ctx, {
      title: 'CITY NAMING POLL OPEN!',
      message: 'Stage 1: Every Adventurer can now submit their own name suggestion for the settlement.',
      category: 'info',
    });
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'submit_city_name') {
    if (!sb.namingPoll || sb.namingPoll.stage !== 'nominate') {
      return { status: 400, error: 'City naming submissions are not currently open.' };
    }
    const auth = resolveAuthorizedCharacter(
      ctx,
      typeof payload.characterId === 'string' ? payload.characterId : undefined,
      'submit a settlement name',
    );
    if (auth.error) return auth.error;
    const ch = auth.ch!;
    const proposedName = String(payload.proposedName || '').trim().replace(/\s+/g, ' ');
    if (proposedName.length < 2 || proposedName.length > 36) {
      return { status: 400, error: 'Proposed settlement name must be between 2 and 36 characters.' };
    }

    sb.namingPoll.submissions = sb.namingPoll.submissions || {};
    sb.namingPoll.submissions[ch.id] = {
      characterId: ch.id,
      playerName: ch.name,
      proposedName,
      submittedAt: new Date().toISOString(),
    };

    const party = getActivePartyAdventurers(ctx.state);
    const candidates = collectNamingCandidates(sb);
    const allSubmitted = party.length > 0 && party.every((member) => Boolean(sb.namingPoll?.submissions?.[member.id]));
    if (allSubmitted && candidates.length >= 1) {
      sb.namingPoll.stage = 'vote';
      pushSystemToast(ctx, {
        title: 'ALL SUGGESTIONS IN — VOTE NOW!',
        message: `${candidates.length} unique settlement name${candidates.length === 1 ? '' : 's'} submitted. Cast your vote for the best name!`,
        category: 'info',
      });
    }
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'advance_naming_vote') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    if (!sb.namingPoll || collectNamingCandidates(sb).length === 0) {
      return { status: 400, error: 'At least one Adventurer name suggestion is required before opening voting.' };
    }
    sb.namingPoll.stage = 'vote';
    sb.namingPoll.votes = sb.namingPoll.votes || {};
    pushSystemToast(ctx, {
      title: 'CITY NAMING VOTE OPEN!',
      message: 'Stage 2: Vote for the settlement name you think is best.',
      category: 'info',
    });
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'vote_city_name') {
    if (!sb.namingPoll || sb.namingPoll.stage !== 'vote') {
      return { status: 400, error: 'City naming voting is not currently open.' };
    }
    const auth = resolveAuthorizedCharacter(
      ctx,
      typeof payload.characterId === 'string' ? payload.characterId : undefined,
      'vote on a settlement name',
    );
    if (auth.error) return auth.error;
    const ch = auth.ch!;
    const candidateKey = String(payload.candidateKey || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
    const candidates = collectNamingCandidates(sb);
    if (!candidateKey || !candidates.some((c) => c.key === candidateKey)) {
      return { status: 400, error: 'Select a valid submitted city name candidate.' };
    }

    sb.namingPoll.votes = sb.namingPoll.votes || {};
    sb.namingPoll.votes[ch.id] = candidateKey;

    const updatedCandidates = collectNamingCandidates(sb);
    const party = getActivePartyAdventurers(ctx.state);
    const allVoted = party.length > 0 && party.every((member) => Boolean(sb.namingPoll?.votes?.[member.id]));
    if (allVoted && updatedCandidates.length > 0) {
      const topVotes = Math.max(...updatedCandidates.map((c) => c.voteCount));
      const winners = updatedCandidates.filter((c) => c.voteCount === topVotes);
      if (winners.length === 1) {
        applyNamingWinner(ctx, beat, sb, winners[0].displayName);
      }
    }
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'finalize_naming_poll') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    const candidates = collectNamingCandidates(sb);
    const chosenRaw = typeof payload.chosenName === 'string' ? payload.chosenName.trim().replace(/\s+/g, ' ') : '';
    let winningName = '';

    if (chosenRaw) {
      if (chosenRaw.length < 2 || chosenRaw.length > 36) {
        return { status: 400, error: 'Chosen settlement name must be between 2 and 36 characters.' };
      }
      const matched = candidates.find((c) => c.key === chosenRaw.toLowerCase());
      winningName = matched ? matched.displayName : chosenRaw;
    } else {
      if (candidates.length === 0) {
        return { status: 400, error: 'No submitted names or custom chosenName provided.' };
      }
      const sorted = [...candidates].sort((a, b) => {
        if (b.voteCount !== a.voteCount) return b.voteCount - a.voteCount;
        return String(a.earliestSubmittedAt).localeCompare(String(b.earliestSubmittedAt));
      });
      winningName = sorted[0].displayName;
    }

    applyNamingWinner(ctx, beat, sb, winningName);
    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb };
  }

  if (sub === 'launch_skirmish') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    const floor = Math.max(1, Number(beat.floor) || 1);
    const biome = beat.arena?.biome || 'forest';
    const themed = generateThemedStoryBeat(floor, biome);
    const combatArena = createDefaultBeatArena(20, 20, ctx.state.characters);
    combatArena.biome = biome;
    const occ = new Set(combatArena.tokens.map((t) => `${t.x},${t.y}`));
    const genTerrain = generateArenaTerrainFromPrompt(`${sb.mobPresetName} ${themed.terrainPrompt}`, 20, 20, biome, occ);
    combatArena.terrain = genTerrain.terrain;

    const bestiary = ctx.state.bestiary || [];
    const requestedPresetId = typeof payload.monsterPresetId === 'string' ? payload.monsterPresetId : sb.mobPresetId;
    const preset =
      (requestedPresetId && bestiary.find((m) => m.id === requestedPresetId)) ||
      bestiary[0];

    const count = Math.max(1, Math.min(4, Math.trunc(Number(payload.count || 2))));
    const encounters: BeatEncounterSpec[] = [];
    const combatBeatId = `beat-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`;

    ctx.state.monsters = [];
    const startX = Math.max(1, Math.floor(combatArena.cols / 2) - 1);
    for (let i = 0; i < count; i++) {
      const scaled = preset ? scaleMonsterForFloor(preset, floor) : null;
      const monName = count > 1 ? `${scaled?.name || sb.mobPresetName || `Level ${floor} Prowler`} ${i + 1}` : (scaled?.name || sb.mobPresetName || `Level ${floor} Prowler`);
      const spec: BeatEncounterSpec = {
        name: monName,
        maxHp: scaled?.maxHp ?? (14 + floor * 4),
        ac: scaled?.ac ?? (11 + Math.floor(floor / 2)),
        dr: scaled?.dr ?? 0,
        attackFormula: scaled?.attackFormula ?? `1d20+${3 + floor}`,
        damageFormula: scaled?.damageFormula ?? '1d6+1',
        iconId: scaled?.iconId ?? 'goblin',
        skills: scaled?.skills ?? [],
      };
      encounters.push(spec);
      const spawnRes = spawnMonsterAction({ ...ctx, role: 'dm' }, { ...spec, floor });
      const spawnedMon = spawnRes.monster as Monster | undefined;
      if (spawnedMon) {
        const mx = Math.min(combatArena.cols - 1, startX + i * 2);
        const my = Math.max(1, Math.min(combatArena.rows - 2, 3));
        combatArena.tokens.push({
          id: spawnedMon.id,
          type: 'monster',
          name: spawnedMon.name,
          x: mx,
          y: my,
          color: '#ef4444',
          hp: spawnedMon.hp,
          maxHp: spawnedMon.maxHp,
          hiddenFromPlayers: Boolean(spawnedMon.hiddenFromPlayers),
          label: spawnedMon.name.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2) || 'MN',
          iconId: spawnedMon.iconId,
        });
      }
    }

    const combatBeat: StoryBeat = {
      id: combatBeatId,
      order: (ctx.state.storyBeats?.length || 0) + 1,
      floor,
      ...(beat.sessionId ? { sessionId: beat.sessionId } : {}),
      beatType: 'combat',
      returnToBeatId: beat.id,
      title: `${floor}F • ${sb.mobPresetName || 'Camp Skirmish'}`.slice(0, 80),
      narration: `${sb.mobPresetName || 'Tower prowlers'} attack ${sb.settlementName}! Adventurers move to intercept on the tactical grid.`,
      dmSecret: themed.dmSecret,
      presented: true,
      status: 'active',
      xpReward: 0,
      maxRounds: DEFAULT_COMBAT_MAX_ROUNDS,
      aiDmEnabled: Boolean(beat.aiDmEnabled),
      arena: combatArena,
      encounters,
      treasures: [],
    };

    for (const b of ctx.state.storyBeats || []) {
      b.presented = false;
      if (b.status === 'active') b.status = 'upcoming';
    }
    ctx.state.storyBeats.push(combatBeat);
    sb.activeSkirmishBeatId = combatBeat.id;
    sb.pendingSkirmishAlert = null;

    ctx.state.map.tokens = [...(combatArena.tokens || [])];
    ctx.state.combat = {
      active: true,
      round: 1,
      turnIndex: 0,
      activeBeatId: combatBeat.id,
      combatants: [
        ...Object.values(ctx.state.characters || {})
          .filter((c) => Number(c.hp ?? 1) > 0)
          .map((c) => ({
            id: c.id,
            name: c.name,
            type: 'player' as const,
            initiative: 12,
            initMod: 2,
            hp: Number(c.hp ?? 1),
            maxHp: Number(c.maxHp ?? 10),
            ac: Number(c.ac ?? 10),
            hiddenFromPlayers: false,
          })),
        ...(ctx.state.monsters || []).map((m) => ({
          id: m.id,
          name: m.name,
          type: 'monster' as const,
          initiative: 10,
          initMod: 1,
          hp: Number(m.hp ?? m.maxHp ?? 10),
          maxHp: Number(m.maxHp ?? 10),
          ac: Number(m.ac ?? 10),
          hiddenFromPlayers: false,
        })),
      ],
    };

    pushSystemToast(ctx, {
      title: 'TACTICAL SKIRMISH LAUNCHED!',
      message: `${combatBeat.title} — defeat the mobs to return to ${sb.settlementName}.`,
      category: 'combat',
    });
    commitState(ctx);
    return { ok: true, beat, combatBeat, settlementBuild: sb };
  }

  if (sub === 'complete_build') {
    if (!isDm) return { status: 403, error: 'DM only.' };
    const settlement = syncCompletedProjectsToSettlement(ctx, beat, sb);
    sb.completedAt = new Date().toISOString();
    beat.status = 'resolved';
    grantBeatCompletionUnlocks(ctx, beat);
    awardBeatCompletionXpOnce(ctx, beat);
    completeLinkedSettlementMainQuest(ctx, beat.id);

    const builtNames = (sb.projects || [])
      .filter((p) => p.status === 'completed')
      .map((p) => p.name)
      .join(', ');

    pushSystemToast(ctx, {
      title: `${settlement.name.toUpperCase()} ESTABLISHED!`,
      message: builtNames ? `Completed: ${builtNames}. Visit Towns tab to use your settlement!` : `${settlement.name} established!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(beat.floor) || 1),
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'town',
      summary: `${settlement.name} established (${builtNames || 'Phase 1 camp'}).`,
    });

    commitState(ctx);
    return { ok: true, beat, settlementBuild: sb, settlement };
  }

  return { status: 400, error: `Unknown settlement_build_action subAction: ${sub}` };
}
