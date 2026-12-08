import crypto from 'node:crypto';
import type {
  CampaignQuest,
  CampaignQuestClue,
  CampaignQuestObjective,
  SettlementBuildState,
  SettlementVisitorQuestOffer,
  StoryBeat,
} from '../../../shared';
import {
  applyGoldBonus,
  commitState,
  getActivePartyAdventurers,
  grantXpToCharacter,
  logPlayerHistory,
  pushSystemToast,
  recordChronicleEvent,
  syncCharacterDerived,
} from '../services/gameHelpers';
import type { ActionRequestContext, ActionResult } from './types';
import { shareXpToActivePets } from './companionActions';

function ensureMainQuestsArray(ctx: ActionRequestContext): CampaignQuest[] {
  ctx.state.mainQuests = ctx.state.mainQuests || [];
  if (ctx.state.activeMainQuestId === undefined) ctx.state.activeMainQuestId = null;
  return ctx.state.mainQuests;
}

function makeQuestId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`;
}

function buildObjectives(raw: unknown): CampaignQuestObjective[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, idx): CampaignQuestObjective | null => {
      if (typeof item === 'string') {
        const text = item.trim().slice(0, 160);
        if (!text) return null;
        return { id: makeQuestId(`obj-${idx}`), text, completed: false };
      }
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const text = String(rec.text || '').trim().slice(0, 160);
        if (!text) return null;
        return {
          id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : makeQuestId(`obj-${idx}`),
          text,
          completed: Boolean(rec.completed),
          ...(typeof rec.linkedProjectId === 'string' && rec.linkedProjectId.trim()
            ? { linkedProjectId: rec.linkedProjectId.trim() }
            : {}),
        };
      }
      return null;
    })
    .filter((o): o is CampaignQuestObjective => Boolean(o));
}

function completeMainQuestWithRewards(ctx: ActionRequestContext, quest: CampaignQuest): boolean {
  const now = new Date().toISOString();
  quest.status = 'completed';
  quest.completedAt = quest.completedAt || now;
  if (ctx.state.activeMainQuestId === quest.id) {
    const allQuests = ctx.state.mainQuests || [];
    const curIdx = allQuests.findIndex((q) => q.id === quest.id);
    const nextActive =
      (curIdx >= 0 ? allQuests.slice(curIdx + 1).find((q) => q.status === 'active') : undefined) ||
      allQuests.find((q) => q.id !== quest.id && q.status === 'active');
    if (nextActive) {
      ctx.state.activeMainQuestId = nextActive.id;
    }
  }
  if (quest.rewardsGranted) {
    return false;
  }

  quest.rewardsGranted = true;
  const xpAmt = Math.max(0, Math.round(Number(quest.xpReward || 0)));
  const goldAmt = Math.max(0, Math.round(Number(quest.goldReward || 0)));
  const favorAmt = Math.max(0, Math.round(Number(quest.favorReward || 0)));

  const recipients = getActivePartyAdventurers(ctx.state);
  const actualRecipients = recipients.length > 0 ? recipients : Object.values(ctx.state.characters || {});

  for (const ch of actualRecipients) {
    if (!ch) continue;
    if (xpAmt > 0) {
      grantXpToCharacter(ctx.state, ch, xpAmt);
      shareXpToActivePets(ctx.state, ch, xpAmt);
    }
    let actualGold = 0;
    if (goldAmt > 0) {
      actualGold = applyGoldBonus(ch, goldAmt, false);
      ch.currency = ch.currency || { gold: 0, manaStones: 0 };
      ch.currency.gold = Number(ch.currency.gold || 0) + actualGold;
    }
    if (favorAmt > 0) {
      ch.favor = Number(ch.favor || 0) + favorAmt;
    }
    syncCharacterDerived(ctx, ch.id);
    const parts: string[] = [];
    if (xpAmt > 0) parts.push(`+${xpAmt} XP`);
    if (actualGold > 0) parts.push(`+${actualGold}G`);
    if (favorAmt > 0) parts.push(`+${favorAmt} Favor`);
    if (parts.length > 0) {
      logPlayerHistory(ctx.state, ch.id, 'loot', `Main Quest "${quest.title}" complete (${parts.join(', ')})`);
    }
  }

  const rewardSummary: string[] = [];
  if (xpAmt > 0) rewardSummary.push(`+${xpAmt} XP`);
  if (goldAmt > 0) rewardSummary.push(`+${goldAmt}G`);
  if (favorAmt > 0) rewardSummary.push(`+${favorAmt} Favor`);

  pushSystemToast(ctx, {
    title: 'MAIN QUEST COMPLETE!',
    message: `"${quest.title}" completed!${rewardSummary.length ? ` Party awarded ${rewardSummary.join(', ')}.` : ''}`,
    category: 'loot',
  });
  recordChronicleEvent(ctx.state, {
    floor: Math.max(1, Number(quest.floorIntroduced || 1)),
    category: 'story',
    actor: 'Dungeon Master',
    summary: `Main Quest completed: "${quest.title}"${rewardSummary.length ? ` (${rewardSummary.join(', ')})` : ''}.`,
  });
  return true;
}

/**
 * Ensures Main Quest #1 exists and stays linked to a Floor 1 Settlement Build beat.
 */
export function ensureSettlementMainQuest(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  sb: SettlementBuildState,
): CampaignQuest {
  const quests = ensureMainQuestsArray(ctx);
  const existing = quests.find((q) => q.linkedBeatId === beat.id);
  if (existing) {
    for (const proj of sb.projects || []) {
      const obj = existing.objectives.find(
        (o) => o.linkedProjectId === proj.id || o.id === `obj-${proj.id}`,
      );
      if (obj && proj.status === 'completed') {
        obj.completed = true;
      }
    }
    const nameObj = existing.objectives.find((o) => o.id === 'obj-name-settlement');
    if (nameObj && sb.namingPoll?.stage === 'resolved') {
      nameObj.completed = true;
    }
    return existing;
  }

  const objectives: CampaignQuestObjective[] = (sb.projects || []).map((proj) => ({
    id: `obj-${proj.id}`,
    text: proj.name,
    completed: proj.status === 'completed',
    linkedProjectId: proj.id,
  }));
  objectives.push({
    id: 'obj-name-settlement',
    text: 'Name Your Settlement',
    completed: sb.namingPoll?.stage === 'resolved',
  });

  const quest: CampaignQuest = {
    id: makeQuestId('mq'),
    title: 'Establish Your First Settlement',
    summary:
      'Construct defenses, shelter, and sacred ground on Floor 1, survive probing prowlers, and agree on a name for your home.',
    status: 'active',
    floorIntroduced: Math.max(1, Number(beat.floor || 1)),
    linkedBeatId: beat.id,
    objectives,
    clues: [],
    xpReward: 150,
    goldReward: 50,
    favorReward: 0,
    rewardsGranted: false,
    createdAt: new Date().toISOString(),
  };

  quests.push(quest);
  if (!ctx.state.activeMainQuestId) {
    ctx.state.activeMainQuestId = quest.id;
  }
  return quest;
}

/**
 * Marks a linked objective (`obj-<projectId>`, `linkedProjectId`, or direct objective id) complete.
 */
export function syncSettlementObjectiveComplete(
  ctx: ActionRequestContext,
  beatId: string,
  projectOrObjId: string,
): void {
  const quests = ensureMainQuestsArray(ctx);
  const quest = quests.find((q) => q.linkedBeatId === beatId);
  if (!quest) return;
  const obj = quest.objectives.find(
    (o) =>
      o.id === projectOrObjId ||
      o.linkedProjectId === projectOrObjId ||
      o.id === `obj-${projectOrObjId}`,
  );
  if (obj) {
    obj.completed = true;
  }
}

/**
 * Completes the Settlement Build Main Quest linked to `beatId` and grants its milestone rewards once.
 */
export function completeLinkedSettlementMainQuest(
  ctx: ActionRequestContext,
  beatId: string,
): CampaignQuest | null {
  const quests = ensureMainQuestsArray(ctx);
  const quest = quests.find((q) => q.linkedBeatId === beatId);
  if (!quest) return null;
  for (const obj of quest.objectives) {
    if (obj.linkedProjectId) obj.completed = true;
  }
  completeMainQuestWithRewards(ctx, quest);
  return quest;
}

/**
 * Creates (or returns existing idempotently) a Campaign Main Quest from a Settlement Event Visitor's offer
 * and pins it as `activeMainQuestId`.
 */
export function createMainQuestFromVisitorOffer(
  ctx: ActionRequestContext,
  settlementFloor: number,
  visitorId: string,
  offer: SettlementVisitorQuestOffer,
): CampaignQuest {
  const quests = ensureMainQuestsArray(ctx);
  const existing = quests.find((q) => q.linkedVisitorId === visitorId);
  if (existing) {
    ctx.state.activeMainQuestId = existing.id;
    return existing;
  }

  const now = new Date().toISOString();
  const objectives: CampaignQuestObjective[] = (offer.objectives || [])
    .map((text, idx) => ({
      id: makeQuestId(`obj-${idx}`),
      text: String(text || '').trim().slice(0, 160),
      completed: idx === 0,
    }))
    .filter((o) => Boolean(o.text));

  const quest: CampaignQuest = {
    id: makeQuestId('mq'),
    title: String(offer.title || 'New Main Quest').trim().slice(0, 100),
    summary: String(offer.summary || '').trim().slice(0, 500),
    ...(offer.factionTag ? { factionTag: String(offer.factionTag).trim().slice(0, 60) } : {}),
    status: 'active',
    floorIntroduced: Math.max(1, Math.min(100, Math.trunc(Number(settlementFloor || 1)))),
    linkedVisitorId: visitorId,
    objectives,
    clues: [],
    xpReward: Math.max(0, Math.round(Number(offer.xpReward || 0))),
    goldReward: Math.max(0, Math.round(Number(offer.goldReward || 0))),
    favorReward: Math.max(0, Math.round(Number(offer.favorReward || 0))),
    rewardsGranted: false,
    createdAt: now,
  };

  quests.push(quest);
  ctx.state.activeMainQuestId = quest.id;
  return quest;
}

export function questAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can manage Main Quests.' };
  }

  const sub = String(payload.subAction || '');
  const quests = ensureMainQuestsArray(ctx);

  if (sub === 'create') {
    const title = String(payload.title || '').trim();
    if (!title) return { status: 400, error: 'Main Quest title is required.' };
    const quest: CampaignQuest = {
      id: makeQuestId('mq'),
      title: title.slice(0, 100),
      summary: String(payload.summary || '').trim().slice(0, 500),
      ...(payload.factionTag ? { factionTag: String(payload.factionTag).trim().slice(0, 60) } : {}),
      status: 'active',
      floorIntroduced: Math.max(1, Math.min(100, Math.trunc(Number(payload.floorIntroduced || 1)))),
      ...(payload.linkedBeatId ? { linkedBeatId: String(payload.linkedBeatId) } : {}),
      ...(payload.linkedVisitorId ? { linkedVisitorId: String(payload.linkedVisitorId) } : {}),
      objectives: buildObjectives(payload.objectives),
      clues: [],
      xpReward: Math.max(0, Math.round(Number(payload.xpReward ?? 150))),
      goldReward: Math.max(0, Math.round(Number(payload.goldReward ?? 0))),
      favorReward: Math.max(0, Math.round(Number(payload.favorReward ?? 0))),
      rewardsGranted: false,
      createdAt: new Date().toISOString(),
    };
    quests.push(quest);
    if (payload.pinActive || !ctx.state.activeMainQuestId) {
      ctx.state.activeMainQuestId = quest.id;
    }
    pushSystemToast(ctx, {
      title: 'MAIN QUEST ADDED',
      message: `${quest.title}${quest.factionTag ? ` [${quest.factionTag}]` : ''} added to the Quest Journal.`,
      category: 'info',
    });
    commitState(ctx);
    return { ok: true, quest, mainQuests: quests, activeMainQuestId: ctx.state.activeMainQuestId };
  }

  const questId = String(payload.questId || '');
  const quest = quests.find((q) => q.id === questId);
  if (!quest) {
    return { status: 404, error: 'Main Quest not found.' };
  }

  if (sub === 'update') {
    if (payload.title !== undefined && String(payload.title).trim()) {
      quest.title = String(payload.title).trim().slice(0, 100);
    }
    if (payload.summary !== undefined) {
      quest.summary = String(payload.summary || '').trim().slice(0, 500);
    }
    if (payload.factionTag !== undefined) {
      const nextTag = String(payload.factionTag || '').trim().slice(0, 60);
      if (nextTag) quest.factionTag = nextTag;
      else delete quest.factionTag;
    }
    if (payload.floorIntroduced !== undefined) {
      quest.floorIntroduced = Math.max(1, Math.min(100, Math.trunc(Number(payload.floorIntroduced || 1))));
    }
    if (payload.xpReward !== undefined) {
      quest.xpReward = Math.max(0, Math.round(Number(payload.xpReward || 0)));
    }
    if (payload.goldReward !== undefined) {
      quest.goldReward = Math.max(0, Math.round(Number(payload.goldReward || 0)));
    }
    if (payload.favorReward !== undefined) {
      quest.favorReward = Math.max(0, Math.round(Number(payload.favorReward || 0)));
    }
    if (Array.isArray(payload.objectives)) {
      quest.objectives = buildObjectives(payload.objectives);
    }
    commitState(ctx);
    return { ok: true, quest, mainQuests: quests };
  }

  if (sub === 'toggle_objective') {
    const objId = String(payload.objectiveId || '');
    const obj = quest.objectives.find((o) => o.id === objId);
    if (!obj) return { status: 404, error: 'Quest objective not found.' };
    obj.completed = typeof payload.completed === 'boolean' ? payload.completed : !obj.completed;
    commitState(ctx);
    return { ok: true, quest };
  }

  if (sub === 'add_clue') {
    const text = String(payload.text || '').trim().slice(0, 280);
    if (!text) return { status: 400, error: 'Clue text is required.' };
    const clue: CampaignQuestClue = {
      id: makeQuestId('clue'),
      text,
      floor: Math.max(1, Math.min(100, Math.trunc(Number(payload.floor || quest.floorIntroduced || 1)))),
      discoveredAt: new Date().toISOString(),
    };
    quest.clues = quest.clues || [];
    quest.clues.push(clue);
    pushSystemToast(ctx, {
      title: 'INVESTIGATION CLUE DISCOVERED',
      message: `[${quest.title}] ${clue.text}`,
      category: 'info',
    });
    commitState(ctx);
    return { ok: true, quest, clue };
  }

  if (sub === 'remove_clue') {
    const clueId = String(payload.clueId || '');
    quest.clues = (quest.clues || []).filter((c) => c.id !== clueId);
    commitState(ctx);
    return { ok: true, quest };
  }

  if (sub === 'set_active') {
    ctx.state.activeMainQuestId = quest.id;
    commitState(ctx);
    return { ok: true, quest, activeMainQuestId: ctx.state.activeMainQuestId };
  }

  if (sub === 'complete') {
    const grantedNow = completeMainQuestWithRewards(ctx, quest);
    commitState(ctx);
    return { ok: true, quest, rewardsGrantedNow: grantedNow, mainQuests: quests };
  }

  if (sub === 'reopen') {
    quest.status = 'active';
    ctx.state.activeMainQuestId = quest.id;
    commitState(ctx);
    return { ok: true, quest, activeMainQuestId: ctx.state.activeMainQuestId };
  }

  if (sub === 'delete') {
    ctx.state.mainQuests = quests.filter((q) => q.id !== questId);
    if (ctx.state.activeMainQuestId === questId) {
      const nextActive = ctx.state.mainQuests.find((q) => q.status === 'active') || ctx.state.mainQuests[0] || null;
      ctx.state.activeMainQuestId = nextActive ? nextActive.id : null;
    }
    commitState(ctx);
    return { ok: true, mainQuests: ctx.state.mainQuests, activeMainQuestId: ctx.state.activeMainQuestId };
  }

  return { status: 400, error: `Unknown quest_action subAction: ${sub}` };
}
