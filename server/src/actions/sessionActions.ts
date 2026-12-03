import { TOWER_LAWS, evaluateFormula, type GameState, type PartyGroup, type StatMilestone, type TowerLawId } from '../../../shared';
import {
  commitState,
  createNewCharacterRecord,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  recordChronicleEvent,
  syncCharacterDerived,
} from '../services/gameHelpers';
import { sanitizeAccounts } from '../store/filterState';
import type { ActionRequestContext, ActionResult } from './types';

export function sessionControlAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can start or stop the session.' };
  const action = payload.action;
  if (payload.title !== undefined) ctx.state.session.title = String(payload.title).slice(0, 100);
  if (payload.pausedMessage !== undefined) ctx.state.session.pausedMessage = String(payload.pausedMessage).slice(0, 200);

  if (action === 'update') {
    commitState(ctx);
    return { ok: true, session: ctx.state.session };
  }

  ctx.state.session.status = action === 'start' ? 'active' : 'stopped';

  if (action === 'start') {
    ctx.state.session.startedAt = new Date().toISOString();
    if (payload.incrementSession) {
      ctx.state.session.sessionNumber = Number(ctx.state.session.sessionNumber || 1) + 1;
    }
    pushSystemToast(ctx, {
      title: `SESSION #${ctx.state.session.sessionNumber} STARTED`,
      message: `The Dungeon Master has started the session: "${ctx.state.session.title}". Roll initiative and prepare to climb!`,
      category: 'info',
    });
    recordChronicleEvent(ctx.state, {
      category: 'session',
      actor: 'Dungeon Master',
      summary: `Session started: "${ctx.state.session.title || 'Tower Campaign'}".`,
    });
  } else {
    pushSystemToast(ctx, {
      title: 'SESSION STOPPED / PAUSED',
      message: ctx.state.session.pausedMessage || 'The Dungeon Master has paused the session.',
      category: 'warning',
    });
    recordChronicleEvent(ctx.state, {
      category: 'session',
      actor: 'Dungeon Master',
      summary: `Session paused: ${ctx.state.session.pausedMessage || 'DM paused the session.'}`,
    });
  }
  commitState(ctx);
  return { ok: true, session: ctx.state.session };
}

export function broadcastToastAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can broadcast system messages.' };
  const message = String(payload.message || '').trim();
  if (!message) return { status: 400, error: 'Message text is required.' };
  const category = String(payload.category || 'info');
  const defaultTitle =
    category === 'combat'
      ? 'BOSS / COMBAT ALERT'
      : category === 'loot'
        ? 'QUEST REWARD'
        : category === 'warning'
          ? 'SYSTEM WARNING'
          : 'SYSTEM MESSAGE';

  const toast = pushSystemToast(ctx, {
    title: payload.title ? String(payload.title) : defaultTitle,
    message,
    category,
    target: payload.target ? String(payload.target) : 'all',
    sender: 'SYSTEM / DM',
    isDmBroadcast: true,
  });
  commitState(ctx);
  return { ok: true, toast };
}

export function dmManageInvitesAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can manage player email invites.' };
  const sub = String(payload.subAction || '');
  const email = String(payload.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return { status: 400, error: 'Valid email address is required.' };

  if (sub === 'add') {
    let assignedCharId = String(payload.characterId || '');
    if (!assignedCharId || assignedCharId === '__new__' || !ctx.state.characters[assignedCharId]) {
      const created = createNewCharacterRecord(ctx.state, {
        name: String(payload.characterName || email.split('@')[0]),
        race: String(payload.race || 'Human'),
        className: String(payload.className || 'Adventurer'),
      });
      assignedCharId = created.id;
    }
    const baseUser = email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').toLowerCase() || 'climber';
    const reserved = new Set(['admin', 'dm', 'dungeonmaster', 'dm@tower.gg']);
    if (ctx.state.dmAccount?.username) reserved.add(ctx.state.dmAccount.username.toLowerCase());
    const usedUsernames = new Set(
      Object.values(ctx.state.playerAccounts)
        .filter((a) => a.email !== email)
        .map((a) => a.username.toLowerCase()),
    );
    let defaultUser = reserved.has(baseUser) ? `${baseUser}_player` : baseUser;
    let suffix = 2;
    while (reserved.has(defaultUser) || usedUsernames.has(defaultUser)) {
      defaultUser = `${baseUser}${suffix++}`;
    }
    ctx.state.playerAccounts[email] = {
      id: `acc-${Date.now().toString(36)}`,
      email,
      username: ctx.state.playerAccounts[email]?.username || defaultUser,
      characterId: assignedCharId,
      activated: false,
      salt: null,
      passwordHash: null,
      invitedAt: new Date().toISOString(),
      lastLoginAt: null,
    };
  } else if (sub === 'reset_activation') {
    if (!ctx.state.playerAccounts[email]) return { status: 404, error: 'Player email not found.' };
    ctx.state.playerAccounts[email].activated = false;
    ctx.state.playerAccounts[email].salt = null;
    ctx.state.playerAccounts[email].passwordHash = null;
  } else if (sub === 'offer_character_reset') {
    const acc = ctx.state.playerAccounts[email];
    if (!acc) return { status: 404, error: 'Player email not found.' };
    const ch = ctx.state.characters[acc.characterId];
    if (!ch) return { status: 404, error: 'Bound player character not found.' };
    ch.pendingCharacterResetOffer = {
      offeredAt: new Date().toISOString(),
    };
    pushSystemToast(ctx, {
      title: 'CHARACTER RESET OFFERED',
      message: 'The Dungeon Master has offered you a full Character Reset. Accept or decline on your Dashboard.',
      category: 'warning',
      target: ch.id,
    });
  } else if (sub === 'cancel_character_reset') {
    const acc = ctx.state.playerAccounts[email];
    if (!acc) return { status: 404, error: 'Player email not found.' };
    const ch = ctx.state.characters[acc.characterId];
    if (!ch) return { status: 404, error: 'Bound player character not found.' };
    ch.pendingCharacterResetOffer = null;
  } else if (sub === 'reassign_character') {
    const acc = ctx.state.playerAccounts[email];
    if (!acc) return { status: 404, error: 'Player email not found.' };
    const nextCharId = String(payload.characterId || '');
    const nextChar = ctx.state.characters[nextCharId];
    if (!nextChar) return { status: 404, error: 'Target Adventurer not found.' };
    acc.characterId = nextCharId;
    recordChronicleEvent(ctx.state, {
      category: 'session',
      actor: 'Dungeon Master',
      summary: `Reassigned ${email} to Adventurer ${nextChar.name}.`,
    });
    pushSystemToast(ctx, {
      title: 'CHARACTER REASSIGNED',
      message: `${email} is now bound to ${nextChar.name}.`,
      category: 'info',
    });
  } else if (sub === 'remove') {
    delete ctx.state.playerAccounts[email];
  } else {
    return { status: 400, error: `Unknown invite subAction: ${sub}` };
  }

  commitState(ctx);
  return { ok: true, playerAccounts: sanitizeAccounts(ctx.state.playerAccounts) };
}

export function updateMechanicsAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can modify custom game mechanics.' };
  const m = payload || {};

  // Validate any supplied formulas before mutating state
  const formulaVars = {
    SCORE: 14,
    LEVEL: 1,
    ROLL: 10,
    STAT_MOD: 2,
    WEAPON_BONUS: 2,
    RAW_DMG: 8,
    CRIT_MULT: 2,
    TARGET_DR: 1,
    TARGET_AC: 14,
    STR: 14,
    AGI: 14,
    VIT: 14,
    INT: 12,
    PER: 12,
    LUCK: 10,
  };
  for (const [label, val] of [
    ['statFormula', m.statFormula],
    ['hitFormula', m.hitFormula],
    ['damageFormula', m.damageFormula],
  ] as const) {
    if (val !== undefined) {
      const expr = String(val).trim();
      if (!expr) return { status: 400, error: `${label} cannot be empty.` };
      try {
        evaluateFormula(expr, formulaVars);
      } catch (err) {
        return {
          status: 400,
          error: `Invalid ${label}: ${err instanceof Error ? err.message : 'syntax error'}`,
        };
      }
    }
  }

  if (Array.isArray(m.stats) && m.stats.length > 0) {
    const cleanStats: Array<{ key: string; name: string; defaultValue: number }> = [];
    for (const s of m.stats as Array<{ key?: unknown; name?: unknown; defaultValue?: unknown }>) {
      const key = String(s.key || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12);
      if (!key) continue;
      cleanStats.push({
        key,
        name: String(s.name || key).trim().slice(0, 32),
        defaultValue: Number(s.defaultValue ?? 10),
      });
    }
    if (cleanStats.length > 0) {
      ctx.state.mechanics.stats = cleanStats;
      for (const ch of Object.values(ctx.state.characters)) {
        ch.stats = ch.stats || {};
        for (const st of cleanStats) {
          if (ch.stats[st.key] === undefined) ch.stats[st.key] = st.defaultValue;
        }
      }
    }
  }

  if (m.presetName !== undefined) ctx.state.mechanics.presetName = String(m.presetName).slice(0, 60);
  if (m.combatMode !== undefined) ctx.state.mechanics.combatMode = m.combatMode === 'turn_based' ? 'turn_based' : 'reactive';
  if (m.reactionRule !== undefined) ctx.state.mechanics.reactionRule = String(m.reactionRule).slice(0, 140);
  if (m.distanceUnit !== undefined) ctx.state.mechanics.distanceUnit = String(m.distanceUnit).slice(0, 24);
  if (m.statFormula !== undefined) ctx.state.mechanics.statFormula = String(m.statFormula).slice(0, 160);
  if (Array.isArray(m.statMilestones)) {
    ctx.state.mechanics.statMilestones = (m.statMilestones as Array<Partial<StatMilestone>>).map((ms, i) => ({
      id: String(ms.id || `ms-${i}`),
      statKey: String(ms.statKey || 'STR').toUpperCase().slice(0, 12),
      threshold: Math.max(1, Number(ms.threshold || 20)),
      abilityName: String(ms.abilityName || 'Awakened Power').slice(0, 50),
      bonusHp: Number(ms.bonusHp || 0),
      bonusMp: Number(ms.bonusMp || 0),
      bonusAc: Number(ms.bonusAc || 0),
      bonusDr: Number(ms.bonusDr || 0),
      description: String(ms.description || '').slice(0, 160),
    }));
  }

  if (Array.isArray(m.activeLaws)) {
    const validLaws = new Set<string>(TOWER_LAWS);
    ctx.state.mechanics.activeLaws = m.activeLaws
      .map((l) => String(l))
      .filter((l): l is TowerLawId => validLaws.has(l));
  }
  if (m.unlockDeitiesOnFloor1 !== undefined) {
    ctx.state.mechanics.unlockDeitiesOnFloor1 = Boolean(m.unlockDeitiesOnFloor1);
  }
  if (m.activeDivineEdict === null) {
    ctx.state.mechanics.activeDivineEdict = null;
  }

  for (const cid of Object.keys(ctx.state.characters)) {
    syncCharacterDerived(ctx, cid);
    recalculateCharacterAcAndDr(ctx.state, ctx.state.characters[cid]);
  }

  if (m.hitFormula !== undefined) ctx.state.mechanics.hitFormula = String(m.hitFormula).slice(0, 160);
  if (m.damageFormula !== undefined) ctx.state.mechanics.damageFormula = String(m.damageFormula).slice(0, 160);
  if (m.critMultiplier !== undefined) ctx.state.mechanics.critMultiplier = Math.max(1, Number(m.critMultiplier) || 2);
  if (m.critThreshold !== undefined) ctx.state.mechanics.critThreshold = Math.max(2, Math.min(100, Number(m.critThreshold) || 20));
  if (m.resourceName !== undefined) ctx.state.mechanics.resourceName = String(m.resourceName).slice(0, 30);
  if (m.showExactMonsterHpToPlayers !== undefined) {
    ctx.state.mechanics.showExactMonsterHpToPlayers = Boolean(m.showExactMonsterHpToPlayers);
  }

  pushSystemToast(ctx, {
    title: 'SYSTEM RULESET UPDATED',
    message: `DM updated mechanics (${ctx.state.mechanics.presetName} • ${ctx.state.mechanics.combatMode === 'reactive' ? 'Reactive Combat' : 'Turn-Based'}).`,
    category: 'info',
  });
  commitState(ctx);
  return { ok: true, mechanics: ctx.state.mechanics };
}

export function updateNotesAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (payload.sharedQuests !== undefined) ctx.state.notes.sharedQuests = String(payload.sharedQuests);
  if (payload.dmPrivate !== undefined) {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the DM can edit private DM notes.' };
    ctx.state.notes.dmPrivate = String(payload.dmPrivate);
  }
  commitState(ctx);
  return { ok: true };
}

export function resetCampaignAction(ctx: ActionRequestContext): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can reset campaign state.' };
  ctx.repo.reset();
  ctx.sseHub.broadcast('state');
  return { ok: true };
}

function pruneExplorationVotesForActiveParty(state: GameState): void {
  const parties = state.session.parties || [];
  for (const beat of state.storyBeats || []) {
    if (beat.beatType !== 'exploration' || !beat.exploration || beat.status === 'resolved') continue;
    const exp = beat.exploration;
    const effectiveId = exp.partyId || state.session.activePartyId || null;
    if (!effectiveId) continue;
    const party = parties.find((p) => p.id === effectiveId);
    if (!party || party.memberIds.length === 0) continue;
    const validIds = new Set(
      party.memberIds.filter((cid) => Boolean(state.characters?.[cid])),
    );
    if (validIds.size === 0) continue;
    for (const voterId of Object.keys(exp.moveVotes || {})) {
      if (!validIds.has(voterId)) {
        delete exp.moveVotes[voterId];
      }
    }
  }
}

export function managePartyAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can manage designated parties.' };
  }
  ctx.state.session.parties = ctx.state.session.parties || [];
  const parties: PartyGroup[] = ctx.state.session.parties;
  const sub = String(payload.subAction || '');

  const sanitizeMemberIds = (raw: unknown): string[] => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
      const cid = String(item || '').trim();
      if (!cid || seen.has(cid) || !ctx.state.characters?.[cid]) continue;
      seen.add(cid);
      out.push(cid);
    }
    return out;
  };

  if (sub === 'create') {
    const name = String(payload.name || '').trim().slice(0, 60);
    if (!name) return { status: 400, error: 'Party name is required.' };
    const memberIds = sanitizeMemberIds(payload.memberIds);
    const id = `party-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const party: PartyGroup = { id, name, memberIds };
    parties.push(party);
    if (payload.setActive !== false) {
      ctx.state.session.activePartyId = id;
    }
  } else if (sub === 'update') {
    const partyId = String(payload.partyId || '').trim();
    const party = parties.find((p) => p.id === partyId);
    if (!party) return { status: 404, error: 'Designated party not found.' };
    if (payload.name !== undefined) {
      const name = String(payload.name || '').trim().slice(0, 60);
      if (!name) return { status: 400, error: 'Party name cannot be empty.' };
      party.name = name;
    }
    if (payload.memberIds !== undefined) {
      party.memberIds = sanitizeMemberIds(payload.memberIds);
    }
  } else if (sub === 'delete') {
    const partyId = String(payload.partyId || '').trim();
    const idx = parties.findIndex((p) => p.id === partyId);
    if (idx < 0) return { status: 404, error: 'Designated party not found.' };
    parties.splice(idx, 1);
    if (ctx.state.session.activePartyId === partyId) {
      ctx.state.session.activePartyId = null;
    }
    for (const beat of ctx.state.storyBeats || []) {
      if (beat.exploration?.partyId === partyId) {
        beat.exploration.partyId = null;
      }
    }
  } else if (sub === 'set_active') {
    const rawId = payload.partyId;
    if (rawId === null || rawId === undefined || String(rawId).trim() === '') {
      ctx.state.session.activePartyId = null;
    } else {
      const partyId = String(rawId).trim();
      const party = parties.find((p) => p.id === partyId);
      if (!party) return { status: 404, error: 'Designated party not found.' };
      ctx.state.session.activePartyId = party.id;
    }
  } else {
    return { status: 400, error: `Unknown manage_party subAction: ${sub}` };
  }

  pruneExplorationVotesForActiveParty(ctx.state);
  commitState(ctx);
  return {
    ok: true,
    parties: ctx.state.session.parties,
    activePartyId: ctx.state.session.activePartyId ?? null,
    session: ctx.state.session,
  };
}
