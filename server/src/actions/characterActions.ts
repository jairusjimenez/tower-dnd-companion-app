import crypto from 'node:crypto';
import {
  BALANCE,
  DEFAULT_STAT_MILESTONES,
  PASSIVE_SKILL_POOL,
  computeStatModifier,
  getPartyFloor,
  getPassiveOddsForFloor,
  isPartyInCombat,
  isStatsAndEquipmentLocked,
  levelUpGrowth,
  pickPassiveTier,
  statPointsForLevelUp,
  xpToNextForLevel,
  type Character,
  type CharacterSkill,
} from '../../../shared';
import { generateCharacterArt, persistRasterDataUrlToDisk } from '../services/art';
import {
  applyDamageWithTempHp,
  commitState,
  createNewCharacterRecord,
  grantXpToCharacter,
  logPlayerHistory,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  recordChronicleEvent,
  resetArenaTurnFlags,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
} from '../services/gameHelpers';
import type { ActionRequestContext, ActionResult } from './types';
import { restorePetsOnRest, shareXpToActivePets } from './companionActions';

export function updateCharacterAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'edit',
  );
  if (error || !ch) return error!;

  const p = (payload.updates && typeof payload.updates === 'object' ? payload.updates : {}) as Record<string, unknown>;
  if (p.name !== undefined) ch.name = String(p.name).slice(0, 50);
  if (p.race !== undefined) ch.race = String(p.race).slice(0, 30);
  if (p.className !== undefined) ch.className = String(p.className).slice(0, 40);
  if (p.rank !== undefined) ch.rank = String(p.rank).slice(0, 20);
  if (p.level !== undefined) ch.level = Math.max(1, Math.min(99, Number(p.level) || 1));
  if (p.maxHp !== undefined) ch.maxHp = Math.max(1, Number(p.maxHp));
  if (p.hp !== undefined) ch.hp = Math.max(0, Math.min(ch.maxHp, Number(p.hp)));
  if (p.hpDelta !== undefined) {
    const delta = Number(p.hpDelta);
    if (delta < 0) {
      const { hpLost } = applyDamageWithTempHp(ch, Math.abs(delta));
      ch.hp = Math.max(0, Math.min(ch.maxHp, ch.hp - hpLost));
    } else {
      ch.hp = Math.max(0, Math.min(ch.maxHp, ch.hp + delta));
    }
  }
  if (p.tempHp !== undefined) ch.tempHp = Math.max(0, Number(p.tempHp));
  if (p.maxMp !== undefined) ch.maxMp = Math.max(0, Number(p.maxMp));
  if (p.mp !== undefined) ch.mp = Math.max(0, Math.min(ch.maxMp, Number(p.mp)));
  if (p.mpDelta !== undefined) ch.mp = Math.max(0, Math.min(ch.maxMp, ch.mp + Number(p.mpDelta)));
  if (p.ac !== undefined) ch.ac = Math.max(0, Number(p.ac));
  if (p.dr !== undefined) ch.dr = Math.max(0, Number(p.dr));
  if (p.speed !== undefined) ch.speed = Math.max(0, Number(p.speed));
  if (p.favor !== undefined) ch.favor = Math.max(0, Number(p.favor));
  if (p.inspiration !== undefined) ch.inspiration = Boolean(p.inspiration);
  if (p.stats && typeof p.stats === 'object') {
    ch.stats = { ...ch.stats };
    for (const [k, v] of Object.entries(p.stats as Record<string, unknown>)) {
      ch.stats[k.toUpperCase()] = Number(v || 0);
    }
  }
  if (Array.isArray(p.skills)) ch.skills = p.skills as CharacterSkill[];
  if (ctx.role === 'dm' && Array.isArray(p.passives)) {
    ch.passives = p.passives as Character['passives'];
    recalculateCharacterAcAndDr(ctx.state, ch);
  }
  if (ctx.role === 'dm' && Array.isArray(p.pets)) {
    ch.pets = p.pets as Character['pets'];
  }
  if (ctx.role === 'dm' && Array.isArray(p.activePetIds)) {
    ch.activePetIds = p.activePetIds as string[];
  }
  if (p.currency && typeof p.currency === 'object') ch.currency = { ...ch.currency, ...(p.currency as { gold?: number; manaStones?: number }) };
  if (Array.isArray(p.conditions)) ch.conditions = p.conditions as string[];
  if (p.notes !== undefined) ch.notes = String(p.notes);

  syncCharacterDerived(ctx, ch.id);
  commitState(ctx);
  return { ok: true, character: ch };
}

export function respondCharacterResetOfferAction(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'respond to character reset offer',
  );
  if (error || !ch) return error!;
  if (!ch.pendingCharacterResetOffer) {
    return { status: 400, error: 'No pending character reset offer from the Dungeon Master.' };
  }

  const decision = String(payload.decision || '').trim().toLowerCase();
  if (decision === 'decline') {
    ch.pendingCharacterResetOffer = null;
    logPlayerHistory(ctx.state, ch.id, 'character', 'Declined DM character reset offer');
    commitState(ctx);
    return { ok: true, declined: true, character: ch };
  }

  if (decision !== 'accept') {
    return { status: 400, error: 'Decision must be "accept" or "decline".' };
  }

  const prevName = ch.name;
  const preservedId = ch.id;
  const fresh = createNewCharacterRecord(ctx.state, {
    name: 'New Adventurer',
    race: 'Human',
    className: 'Adventurer',
  });
  if (fresh.id !== preservedId) {
    delete ctx.state.characters[fresh.id];
    if (ctx.state.map?.tokens) {
      ctx.state.map.tokens = ctx.state.map.tokens.filter((t) => t.id !== fresh.id);
    }
    for (const s of ctx.state.settlements || []) {
      if (s.playerPositions?.[fresh.id]) {
        s.playerPositions[preservedId] = {
          ...s.playerPositions[fresh.id],
          characterId: preservedId,
        };
        delete s.playerPositions[fresh.id];
      }
    }
  }

  const resetChar: Character = {
    ...fresh,
    id: preservedId,
    statsConfirmed: false,
    starterEquipmentChosen: false,
    pendingCharacterResetOffer: null,
  };
  ctx.state.characters[preservedId] = resetChar;
  recalculateCharacterAcAndDr(ctx.state, resetChar);
  syncCharacterDerived(ctx, preservedId);
  logPlayerHistory(ctx.state, preservedId, 'character', 'Accepted DM character reset offer — restarted as Lv 1 Adventurer');
  pushSystemToast(ctx, {
    title: 'CHARACTER RESET',
    message: `${prevName} accepted the Character Reset and is restarting as a Level 1 Adventurer.`,
    category: 'info',
  });
  commitState(ctx);
  return { ok: true, reset: true, character: resetChar };
}

export function updateCharacterProfileAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'customize',
  );
  if (error || !ch) return error!;

  if (payload.name && String(payload.name).trim()) {
    ch.name = String(payload.name).trim().slice(0, 48);
  }
  if (payload.race !== undefined && String(payload.race).trim()) {
    ch.race = String(payload.race).trim().slice(0, 32);
  }
  if (payload.className !== undefined && String(payload.className).trim()) {
    ch.className = String(payload.className).trim().slice(0, 40);
  }
  logPlayerHistory(ctx.state, ch.id, 'character', `Created character: ${ch.name} (${ch.race} ${ch.className})`);
  syncCharacterDerived(ctx, ch.id);
  commitState(ctx);
  return { ok: true, character: ch };
}

export async function generateCharacterArtAction(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
): Promise<ActionResult> {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'generate art for',
  );
  if (error || !ch) return error!;

  if (payload.selectArtId) {
    const chosen = (ch.artHistory || []).find((a) => a.id === payload.selectArtId);
    if (!chosen) return { status: 404, error: 'Portrait entry not found.' };
    ch.portraitUrl = chosen.url;
    commitState(ctx);
    return { ok: true, portraitUrl: ch.portraitUrl, engine: chosen.engine || 'Selected', character: ch };
  }

  const uploadedRaw = payload.uploadedImageDataUrl;
  const hasUploadPayload = uploadedRaw !== undefined && uploadedRaw !== '';
  const isUpload =
    typeof uploadedRaw === 'string'
    && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(uploadedRaw)
    && uploadedRaw.length <= 450000;
  if (hasUploadPayload && !isUpload) {
    return {
      status: 400,
      error: 'Invalid or oversized portrait image (max ~330KB PNG, JPG, WebP, or GIF data URL).',
    };
  }

  const prompt = isUpload
    ? (ch.portraitPrompt || ch.name)
    : String(payload.prompt || ch.portraitPrompt || ch.name).trim().slice(0, 400);
  const style = isUpload
    ? 'Custom Upload'
    : String(payload.style || ch.portraitStyle || 'Korean Manhwa Webtoon');

  const generated = isUpload
    ? { url: persistRasterDataUrlToDisk(ctx.config.dataDir, uploadedRaw), engine: 'Uploaded Portrait' }
    : await generateCharacterArt(prompt, style, ch, ctx.config.dataDir);

  if (!isUpload) {
    ch.portraitPrompt = prompt;
    ch.portraitStyle = style;
  }
  ch.portraitUrl = generated.url;
  ch.artHistory = (ch.artHistory || []).filter((a) => a.url !== generated.url);
  ch.artHistory.unshift({
    id: `art-${Date.now()}`,
    prompt: isUpload ? 'Uploaded Portrait' : prompt,
    style,
    engine: generated.engine,
    url: generated.url,
    createdAt: new Date().toISOString(),
  });
  ch.artHistory = ch.artHistory.slice(0, 8);
  logPlayerHistory(ctx.state, ch.id, 'art', `Updated character portrait (${generated.engine})`);

  commitState(ctx);
  return { ok: true, portraitUrl: ch.portraitUrl, engine: generated.engine, character: ch };
}

/** Each point in VIT / INT directly raises (or refunds) max HP / MP so early stat choices matter. */
function applyStatInvestmentToPools(ch: Character, statKey: string, delta: number): void {
  if (statKey === 'VIT') {
    const hpDelta = delta * BALANCE.perVitPointHp;
    ch.maxHp = Math.max(1, Number(ch.maxHp || 1) + hpDelta);
    ch.hp = Math.max(1, Math.min(ch.maxHp, Number(ch.hp || 0) + (hpDelta > 0 ? hpDelta : 0)));
  } else if (statKey === 'INT') {
    const mpDelta = delta * BALANCE.perIntPointMp;
    ch.maxMp = Math.max(0, Number(ch.maxMp || 0) + mpDelta);
    ch.mp = Math.max(0, Math.min(ch.maxMp, Number(ch.mp || 0) + (mpDelta > 0 ? mpDelta : 0)));
  }
}

export function allocateStatAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'allocate points',
  );
  if (error || !ch) return error!;

  if (ctx.role !== 'dm' && isStatsAndEquipmentLocked(ctx.state)) {
    return { status: 403, error: 'Stats are locked while a session and story beat are active.' };
  }

  if (payload.subAction === 'confirm') {
    if (Number(ch.unspentStatPoints || 0) !== 0) {
      return { status: 400, error: 'Spend all unspent stat points before confirming.' };
    }
    ch.statsConfirmed = true;
    logPlayerHistory(ctx.state, ch.id, 'stat', 'Confirmed stat allocation');
    commitState(ctx);
    return { ok: true, character: ch };
  }

  const statKey = String(payload.statKey || '').trim().toUpperCase();
  const rawAmount = Math.trunc(Number(payload.amount || 1));
  if (!statKey || rawAmount === 0) return { status: 400, error: 'Stat key and non-zero amount are required.' };

  const available = Number(ch.unspentStatPoints || 0);
  ch.stats = ch.stats || {};
  const currentVal = Number(ch.stats[statKey] || 0);

  if (rawAmount > 0) {
    if (available < rawAmount) return { status: 400, error: 'Not enough unspent stat points.' };
    ch.stats[statKey] = currentVal + rawAmount;
    ch.unspentStatPoints = available - rawAmount;
    applyStatInvestmentToPools(ch, statKey, rawAmount);
    logPlayerHistory(ctx.state, ch.id, 'stat', `Allocated +${rawAmount} ${statKey} (now ${ch.stats[statKey]})`);
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || 1),
      category: 'level_up',
      actor: ch.name,
      summary: `${ch.name} allocated +${rawAmount} ${statKey} (now ${ch.stats[statKey]}).`,
    });
  } else {
    if (ctx.role !== 'dm' && ch.statsConfirmed && available === 0) {
      return { status: 400, error: 'Stats are confirmed and locked until your next level up.' };
    }
    const refund = Math.abs(rawAmount);
    if (currentVal - refund < 1) return { status: 400, error: `${statKey} cannot go below 1.` };
    const milestones = ctx.state.mechanics?.statMilestones || DEFAULT_STAT_MILESTONES;
    const awakeningSet = new Set(ch.awakenings || []);
    const lockedThreshold = milestones
      .filter((ms) => awakeningSet.has(ms.id) && ms.statKey === statKey)
      .reduce((maxT, ms) => Math.max(maxT, Number(ms.threshold || 0)), 0);
    if (lockedThreshold > 0 && currentVal - refund < lockedThreshold) {
      return {
        status: 400,
        error: `Cannot reduce ${statKey} below ${lockedThreshold} after unlocking its Stat Awakening.`,
      };
    }
    ch.stats[statKey] = currentVal - refund;
    ch.unspentStatPoints = available + refund;
    applyStatInvestmentToPools(ch, statKey, -refund);
    logPlayerHistory(ctx.state, ch.id, 'stat', `Removed -${refund} ${statKey} (now ${ch.stats[statKey]})`);
  }

  recalculateCharacterAcAndDr(ctx.state, ch);
  syncCharacterDerived(ctx, ch.id);
  commitState(ctx);
  return { ok: true, character: ch };
}

export function rollPassiveGachaAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'draw passives',
  );
  if (error || !ch) return error!;

  const tickets = Number(ch.passiveTickets || 0);
  if (tickets < 1) {
    return { status: 400, error: 'No Passive Skill Tickets available. Level up to earn a ticket!' };
  }
  if (ch.pendingPassiveDraw) {
    return { status: 400, error: 'Resolve your current Passive Skill Lottery draw first.' };
  }

  ch.passiveTickets = tickets - 1;
  ch.passives = ch.passives || [];

  const floorLevel = Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state));
  const tier = pickPassiveTier(getPassiveOddsForFloor(floorLevel), crypto.randomInt(0, 1_000_000) / 1_000_000);

  const tierPool = PASSIVE_SKILL_POOL.filter((p) => p.tier === tier);
  const picked = tierPool[crypto.randomInt(0, tierPool.length)];
  const existing = ch.passives.find((p) => p.id === picked.id);

  const tierMult = ({ Normal: 1, Advanced: 1.5, Rare: 2.2, 'Super Rare': 3, 'Super Super Rare': 4, Legendary: 6, Mythic: 10 } as Record<string, number>)[tier] || 1;
  const declineGold = Math.round(25 * floorLevel * tierMult);
  const declineXp = Math.round(20 * floorLevel * tierMult);

  const nextStacks = existing ? Number(existing.stacks || 1) + 1 : 1;
  const extraPct = existing ? 40 + (nextStacks - 1) * 10 : 0;
  const multiplierPct = existing ? 100 + extraPct : 100;

  ch.pendingPassiveDraw = {
    id: `pdraw-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
    tier,
    skill: picked,
    duplicate: Boolean(existing),
    nextStacks,
    extraPct,
    multiplierPct,
    floorLevel,
    declineGold,
    declineXp,
  };

  commitState(ctx);
  return {
    ok: true,
    pending: true,
    tier,
    skill: picked,
    duplicate: Boolean(existing),
    nextStacks,
    extraPct,
    multiplierPct,
    floorLevel,
    declineGold,
    declineXp,
    character: ch,
  };
}

export function resolvePassiveGachaAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'resolve a passive draw',
  );
  if (error || !ch) return error!;

  const draw = ch.pendingPassiveDraw;
  if (!draw) return { status: 400, error: 'No pending passive skill draw to resolve.' };
  ch.pendingPassiveDraw = null;

  if (payload.decision === 'decline') {
    ch.currency = ch.currency || { gold: 0, manaStones: 0 };
    ch.currency.gold = Number(ch.currency.gold || 0) + Number(draw.declineGold || 0);
    const xpOutcome = grantXpToCharacter(ctx.state, ch, Number(draw.declineXp || 0));
    logPlayerHistory(
      ctx.state,
      ch.id,
      'passive_gacha',
      `Declined ${draw.tier} Passive (${draw.skill.name}) -> +${draw.declineGold} Gold & +${draw.declineXp} XP (Floor ${draw.floorLevel})`,
    );
    commitState(ctx);
    return {
      ok: true,
      decision: 'decline',
      tier: draw.tier,
      skill: draw.skill,
      goldGained: draw.declineGold,
      xpGained: draw.declineXp,
      xpOutcome,
      character: ch,
    };
  }

  ch.passives = ch.passives || [];
  const picked = draw.skill;
  const tier = draw.tier;
  const existing = ch.passives.find((p) => p.id === picked.id);

  const bonusFields: Array<[keyof typeof picked, keyof typeof ch, (keyof typeof ch) | null]> = [
    ['bonusHp', 'maxHp', 'hp'],
    ['bonusMp', 'maxMp', 'mp'],
    ['bonusAc', 'ac', null],
    ['bonusDr', 'dr', null],
    ['bonusSpeedSpaces', 'speedSpaces', null],
  ];

  if (existing) {
    const prevMult = Number(existing.multiplierPct || 100);
    existing.stacks = Number(existing.stacks || 1) + 1;
    const extraPct = 40 + (existing.stacks - 1) * 10;
    const nextMult = 100 + extraPct;
    existing.multiplierPct = nextMult;
    existing.lastUpgradedAt = new Date().toISOString();

    for (const [field, statProp, currentProp] of bonusFields) {
      const base = Number(picked[field] || 0);
      if (!base) continue;
      const prevVal = Math.round(base * (prevMult / 100));
      const nextVal = Math.round(base * (nextMult / 100));
      const diff = nextVal - prevVal;
      if (diff !== 0) {
        (ch[statProp] as number) = Number(ch[statProp] || 0) + diff;
        if (currentProp) (ch[currentProp] as number) = Number(ch[currentProp] || 0) + diff;
      }
    }

    logPlayerHistory(ctx.state, ch.id, 'passive_gacha', `Upgraded ${tier} Passive ${picked.name} to ×${existing.stacks} (${nextMult}% effect, +${extraPct}%)`);
    pushSystemToast(ctx, {
      title: `PASSIVE UPGRADED (×${existing.stacks})!`,
      message: `${ch.name} drew duplicate ${picked.name} [${tier}] -> ${nextMult}% effect (+${extraPct}%)!`,
      category: ['Mythic', 'Legendary', 'Super Super Rare', 'Super Rare'].includes(tier) ? 'loot' : 'system',
      target: ch.id,
    });
    ch.speed = Math.max(1, Number(ch.speedSpaces || 6)) * 5;
    recalculateCharacterAcAndDr(ctx.state, ch);
    syncCharacterDerived(ctx, ch.id);
    commitState(ctx);
    return { ok: true, decision: 'accept', duplicate: true, tier, skill: existing, extraPct, multiplierPct: nextMult, character: ch };
  }

  const acquired = {
    ...picked,
    stacks: 1,
    multiplierPct: 100,
    acquiredAt: new Date().toISOString(),
    levelAcquired: ch.level,
  };
  ch.passives.push(acquired);
  for (const [field, statProp, currentProp] of bonusFields) {
    const base = Number(picked[field] || 0);
    if (!base) continue;
    (ch[statProp] as number) = Number(ch[statProp] || 0) + base;
    if (currentProp) (ch[currentProp] as number) = Number(ch[currentProp] || 0) + base;
  }

  logPlayerHistory(ctx.state, ch.id, 'passive_gacha', `Unlocked ${tier} Passive: ${picked.name} (${picked.description})`);
  recordChronicleEvent(ctx.state, {
    category: 'passive',
    actor: ch.name,
    summary: `${ch.name} unlocked ${tier} Passive Skill: ${picked.name} (${picked.description}).`,
  });
  pushSystemToast(ctx, {
    title: `${tier.toUpperCase()} PASSIVE UNLOCKED!`,
    message: `${ch.name} drew ${picked.name} [${tier}]: ${picked.description}`,
    category: ['Mythic', 'Legendary', 'Super Super Rare', 'Super Rare'].includes(tier) ? 'loot' : 'system',
    target: ch.id,
  });
  ch.speed = Math.max(1, Number(ch.speedSpaces || 6)) * 5;
  recalculateCharacterAcAndDr(ctx.state, ch);
  syncCharacterDerived(ctx, ch.id);
  commitState(ctx);
  return { ok: true, decision: 'accept', duplicate: false, tier, skill: acquired, multiplierPct: 100, character: ch };
}

export function levelUpAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'level up',
  );
  if (error || !ch) return error!;

  ch.level = Math.max(1, Number(ch.level || 1));
  ch.xp = Number(ch.xp || 0);
  const xpToNext = Number(ch.xpToNext || xpToNextForLevel(ch.level));
  if (ch.xp < xpToNext) {
    return { status: 400, error: `Not enough XP to level up (${ch.xp}/${xpToNext} XP).` };
  }

  ch.xp -= xpToNext;
  ch.level += 1;
  ch.xpToNext = xpToNextForLevel(ch.level);
  const gainedPoints = statPointsForLevelUp(ch.level);
  ch.unspentStatPoints = Number(ch.unspentStatPoints || 0) + gainedPoints;
  ch.statsConfirmed = false;
  ch.passiveTickets = Number(ch.passiveTickets || 0) + 1;

  const vitMod = computeStatModifier(Number(ch.stats?.VIT ?? 10), ctx.state.mechanics, ch);
  const intMod = computeStatModifier(Number(ch.stats?.INT ?? 10), ctx.state.mechanics, ch);
  const growth = levelUpGrowth(vitMod, intMod);
  ch.maxHp = Number(ch.maxHp || 1) + growth.hp;
  ch.hp = Math.min(ch.maxHp, Number(ch.hp || 0) + growth.hp);
  ch.maxMp = Number(ch.maxMp || 0) + growth.mp;
  ch.mp = Math.min(ch.maxMp, Number(ch.mp || 0) + growth.mp);

  logPlayerHistory(
    ctx.state,
    ch.id,
    'xp',
    `Leveled up to Level ${ch.level} (+${gainedPoints} Stat Pts, +${growth.hp} Max HP, +${growth.mp} Max MP, +1 Passive Ticket)!`,
  );
  recordChronicleEvent(ctx.state, {
    category: 'level_up',
    actor: ch.name,
    summary: `${ch.name} leveled up to Level ${ch.level}! (+${gainedPoints} Stat Pts, +${growth.hp} Max HP, +${growth.mp} Max MP).`,
  });
  syncCharacterDerived(ctx, ch.id);
  commitState(ctx);

  return {
    ok: true,
    outcome: {
      level: ch.level,
      xp: ch.xp,
      xpToNext: ch.xpToNext,
      unspentStatPoints: ch.unspentStatPoints,
      passiveTickets: ch.passiveTickets,
      statPointsGained: gainedPoints,
      hpGained: growth.hp,
      mpGained: growth.mp,
    },
    character: ch,
  };
}

export function grantXpAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can grant XP.' };
  const targetIds = payload.characterId && payload.characterId !== 'all'
    ? [String(payload.characterId)]
    : Object.keys(ctx.state.characters);
  const xpAmt = Math.max(1, Math.round(Number(payload.xp || 50)));
  const outcomes: Record<string, unknown> = {};
  for (const cid of targetIds) {
    const ch = ctx.state.characters[cid];
    if (!ch) continue;
    outcomes[cid] = grantXpToCharacter(ctx.state, ch, xpAmt);
    shareXpToActivePets(ctx.state, ch, xpAmt);
  }
  commitState(ctx);
  return { ok: true, outcomes };
}

export function restAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const sub = String(payload.subAction || '').trim().toLowerCase();
  if (sub !== 'short_rest' && sub !== 'long_rest') {
    return { status: 400, error: 'Invalid rest_action subAction. Use "short_rest" or "long_rest".' };
  }

  const isDm = ctx.role === 'dm';
  if (!isDm && isPartyInCombat(ctx.state)) {
    return { status: 400, error: 'Cannot rest while combat is active!' };
  }

  let targets: Character[] = [];
  if (isDm && String(payload.characterId || '') === 'all') {
    targets = Object.values(ctx.state.characters || {});
  } else {
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'rest',
    );
    if (error || !ch) return error!;
    targets = [ch];
  }

  if (targets.length === 0) {
    return { status: 404, error: 'No Adventurers found to rest.' };
  }

  const restedIds: string[] = [];
  const targetIdSet = new Set<string>();

  for (const ch of targets) {
    if (sub === 'short_rest') {
      const hpRestore = Math.max(1, Math.ceil(Number(ch.maxHp || 1) * 0.5));
      const mpRestore = Math.max(0, Math.ceil(Number(ch.maxMp || 0) * 0.5));
      ch.hp = Math.min(ch.maxHp, Math.max(0, Number(ch.hp || 0)) + hpRestore);
      ch.mp = Math.min(ch.maxMp, Math.max(0, Number(ch.mp || 0)) + mpRestore);
      ch.activeEffects = (ch.activeEffects || []).filter((e) => e.category === 'buff');
      ch.combatPassiveFlags = {};
    } else {
      ch.hp = ch.maxHp;
      ch.mp = ch.maxMp;
      ch.tempHp = 0;
      ch.activeEffects = [];
      ch.conditions = [];
      ch.combatPassiveFlags = {};
    }

    recalculateCharacterAcAndDr(ctx.state, ch);
    restorePetsOnRest(ch, sub === 'short_rest' ? 'short' : 'long');
    syncCharacterDerived(ctx, ch.id);
    restedIds.push(ch.id);
    targetIdSet.add(ch.id);

    logPlayerHistory(
      ctx.state,
      ch.id,
      'system',
      sub === 'short_rest'
        ? 'Short Rest: Restored 50% HP/MP and cleared combat debuffs.'
        : 'Long Rest: Full HP/MP restored and all conditions/effects cleared.',
    );
  }

  resetArenaTurnFlags(ctx.state, restedIds);

  const targetSummary = targets.length === 1 ? targets[0].name : `all ${targets.length} Adventurers`;
  pushSystemToast(ctx, {
    title: sub === 'short_rest' ? 'SHORT REST COMPLETE' : 'LONG REST COMPLETE',
    message:
      sub === 'short_rest'
        ? `${targetSummary} took a Short Rest (+50% HP/MP, debuffs cleared).`
        : `${targetSummary} took a Long Rest (Full HP/MP, all effects cleared).`,
    category: 'loot',
  });

  recordChronicleEvent(ctx.state, {
    floor: getPartyFloor(ctx.state),
    category: 'story',
    actor: isDm ? 'Dungeon Master' : targets[0].name,
    summary:
      sub === 'short_rest'
        ? `${targetSummary} completed a Short Rest.`
        : `${targetSummary} completed a Long Rest.`,
  });

  commitState(ctx);
  return { ok: true, subAction: sub, restedIds };
}
