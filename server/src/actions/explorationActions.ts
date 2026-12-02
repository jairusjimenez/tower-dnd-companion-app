import crypto from 'node:crypto';
import {
  CHEST_TIERS,
  PASSIVE_SKILL_POOL,
  computeStatModifier,
  inferSettlementRoleFromLabel,
  restSpotRestore,
  rollChestLoot,
  type Character,
  type ChestLootSummary,
  type ChestPassiveTrigger,
  type ChestTier,
  type ExplorationBeatState,
  type ExplorationEdge,
  type ExplorationLogEntry,
  type ExplorationNode,
  type ExplorationNodeKind,
  type ExplorationPace,
  type ExplorationRole,
  type GameState,
  type Settlement,
  type SettlementResident,
  type StoryBeat,
} from '../../../shared';
import { rollDiceServer } from '../services/dice';
import {
  advanceSettlementConstructionOnBeatResolved,
  applyGoldBonus,
  applyIncomingDamageToCharacter,
  commitState,
  createInventoryItem,
  grantXpToCharacter,
  logPlayerHistory,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  recordChronicleEvent,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
} from '../services/gameHelpers';
import { maskExplorationForRole } from '../store/filterState';
import type { ActionRequestContext, ActionResult } from './types';

const VALID_PACES = new Set<ExplorationPace>(['cautious', 'normal', 'forced']);
const VALID_ROLES = new Set<ExplorationRole>(['scout', 'navigator', 'forager', 'rearguard']);
const VALID_NODE_KINDS = new Set<ExplorationNodeKind>([
  'origin',
  'destination',
  'landmark',
  'npc',
  'camp',
  'chest',
  'hazard',
  'ambush',
  'crossroads',
  'unknown',
]);
const MOCK_EMAILS = new Set(['mock.player@tower.gg', 'story.showcase@tower.gg']);

function resolveExplorationBeat(
  state: GameState,
  beatIdRaw: unknown,
  role: ActionRequestContext['role'],
): { beat?: StoryBeat; exp?: ExplorationBeatState; error?: ActionResult } {
  const beats = state.storyBeats || [];
  const beatId = beatIdRaw ? String(beatIdRaw) : '';
  const isDm = role === 'dm';
  const beat = beatId
    ? beats.find((b) => b.id === beatId)
    : isDm
      ? beats.find((b) => b.beatType === 'exploration' && b.presented && b.status === 'active') ||
        beats.find((b) => b.beatType === 'exploration' && b.status !== 'resolved') ||
        beats.find((b) => b.beatType === 'exploration')
      : beats.find((b) => b.beatType === 'exploration' && b.presented && b.status === 'active') ||
        beats.find((b) => b.beatType === 'exploration' && b.presented && b.status !== 'resolved');

  if (!beat) return { error: { status: 404, error: 'Exploration story beat not found.' } };
  if (!isDm && !beat.presented) {
    return { error: { status: 403, error: 'This exploration beat has not been presented yet.' } };
  }
  if (beat.beatType !== 'exploration' || !beat.exploration) {
    return { error: { status: 400, error: 'Story beat is not an exploration journey.' } };
  }
  return { beat, exp: beat.exploration };
}

function getLivingPartyAdventurers(state: GameState): Character[] {
  const allChars = Object.values(state.characters || {});
  const accounts = Object.values(state.playerAccounts || {});
  if (accounts.length > 0) {
    const nonMockActivated = new Set(
      accounts
        .filter((a) => a && a.characterId && a.activated !== false && !MOCK_EMAILS.has(a.email))
        .map((a) => a.characterId),
    );
    if (nonMockActivated.size > 0) {
      return allChars.filter((ch) => nonMockActivated.has(ch.id) && Number(ch.hp || 0) > 0);
    }
    const anyBound = new Set(accounts.filter((a) => a && a.characterId).map((a) => a.characterId));
    if (anyBound.size > 0) {
      return allChars.filter((ch) => anyBound.has(ch.id) && Number(ch.hp || 0) > 0);
    }
  }
  return allChars.filter((ch) => Number(ch.hp || 0) > 0);
}

function getLivingRoleHolders(state: GameState, exp: ExplorationBeatState, role: ExplorationRole): Character[] {
  return getLivingPartyAdventurers(state).filter((ch) => exp.partyRoles?.[ch.id] === role);
}

function findConnectingEdge(exp: ExplorationBeatState, fromId: string, toId: string): ExplorationEdge | undefined {
  return (exp.edges || []).find(
    (e) => (e.from === fromId && e.to === toId) || (e.from === toId && e.to === fromId),
  );
}

function pushTravelLog(exp: ExplorationBeatState, text: string, tone: ExplorationLogEntry['tone'] = 'info'): void {
  exp.travelLog = exp.travelLog || [];
  exp.travelLog.unshift({
    id: `tlog-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`,
    timestamp: new Date().toISOString(),
    text: String(text).slice(0, 260),
    tone,
  });
  exp.travelLog = exp.travelLog.slice(0, 80);
}

function formatExplorationPayload(beat: StoryBeat, exp: ExplorationBeatState, role: ActionRequestContext['role']) {
  const maskedExp = maskExplorationForRole(exp, role);
  const maskedBeat = role === 'dm' ? beat : { ...beat, dmSecret: null, exploration: maskedExp };
  return { beat: maskedBeat, exploration: maskedExp };
}

function sanitizeNodeForRole(node: ExplorationNode, role: ActionRequestContext['role']): ExplorationNode {
  if (role === 'dm') return node;
  const { dmNote: _dmNote, ...safeNode } = node;
  return safeNode;
}

function resolveNodeForAction(
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
  role: ActionRequestContext['role'],
): { node?: ExplorationNode; error?: ActionResult } {
  const targetId = payload.nodeId ? String(payload.nodeId) : exp.currentNodeId;
  const node = (exp.nodes || []).find((n) => n.id === targetId);
  if (!node) return { error: { status: 404, error: 'Exploration waypoint not found.' } };
  if (role !== 'dm' && node.id !== exp.currentNodeId) {
    return { error: { status: 400, error: 'Travel to this waypoint before interacting with it.' } };
  }
  return { node };
}

function resolveActorCharacter(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
  actionLabel: string,
): { ch?: Character; error?: ActionResult } {
  const requestedId = payload.characterId ? String(payload.characterId) : null;
  if (ctx.role === 'dm' && !requestedId) {
    const fallback = getLivingPartyAdventurers(ctx.state)[0] || Object.values(ctx.state.characters || {})[0];
    if (!fallback) return { error: { status: 404, error: 'No Adventurer found.' } };
    return { ch: fallback };
  }
  const { ch, error } = resolveAuthorizedCharacter(ctx, requestedId, actionLabel);
  if (error || !ch) return { error: error! };
  if (Number(ch.hp || 0) <= 0) {
    return { error: { status: 400, error: `Fallen Adventurers cannot ${actionLabel}.` } };
  }
  return { ch };
}

function rollExplorationNodeCheck(
  state: GameState,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  node: ExplorationNode,
  ch: Character,
  defaultStat: NonNullable<ExplorationNode['checkStat']>,
) {
  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const statKey = node.checkStat || defaultStat;
  const statMod = computeStatModifier(Number(ch.stats?.[statKey] ?? 10), state.mechanics, ch);
  const navBonus = getLivingRoleHolders(state, exp, 'navigator').length > 0 ? 2 : 0;
  const paceBonus = exp.pace === 'cautious' ? 2 : exp.pace === 'forced' ? -2 : 0;
  const dc = Number(node.checkDc || 11 + floor);
  const roll = rollDiceServer({ count: 1, sides: 20, modifier: statMod + navBonus + paceBonus });
  return { floor, statKey, dc, roll, passed: roll.total >= dc };
}

function revealAdjacentNodes(exp: ExplorationBeatState, nodeId: string): ExplorationNode[] {
  const neighborIds = new Set<string>();
  for (const edge of exp.edges || []) {
    if (edge.from === nodeId) neighborIds.add(edge.to);
    else if (edge.to === nodeId) neighborIds.add(edge.from);
  }
  const revealed: ExplorationNode[] = [];
  for (const node of exp.nodes || []) {
    if (neighborIds.has(node.id) && !node.revealed) {
      node.revealed = true;
      revealed.push(node);
    }
  }
  return revealed;
}

function pickBestSettlementForFloor(settlements: Settlement[], floor: number): Settlement | undefined {
  if (settlements.length === 0) return undefined;
  const exact = settlements.find((s) => Number(s.floor || 1) === floor);
  if (exact) return exact;
  let best = settlements[0];
  let bestDist = Math.abs(Number(best.floor || 1) - floor);
  for (const s of settlements.slice(1)) {
    const dist = Math.abs(Number(s.floor || 1) - floor);
    if (dist < bestDist) {
      best = s;
      bestDist = dist;
    }
  }
  return best;
}

function payoutExplorationNodeChest(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  node: ExplorationNode,
  recipients: Character[],
): ChestLootSummary {
  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const defaultTier: ChestTier = floor >= 6 ? 'Rare' : floor >= 2 ? 'Uncommon' : 'Common';
  const tier: ChestTier =
    node.chestTier && CHEST_TIERS.includes(node.chestTier) ? node.chestTier : defaultTier;
  const rolled = rollChestLoot(
    tier,
    floor,
    () => crypto.randomInt(0, 1_000_000) / 1_000_000,
    ctx.state.chestCatalog,
  );
  const chestName = node.title || `${tier} Trail Cache`;
  const rewardItems: ChestLootSummary['items'] = rolled.items.map((r) => ({
    name: r.itemName,
    category: r.category,
    tier: r.tier || tier,
    notes: r.notes || `${tier} Chest (${floor}F)`,
  }));

  const passiveById = new Map(PASSIVE_SKILL_POOL.map((p) => [p.id, p]));
  const passiveTriggers: ChestPassiveTrigger[] = [];
  let finalGold = rolled.gold;
  let openerName = ctx.role === 'dm' ? 'DM' : 'Party';

  for (const chTarget of recipients) {
    openerName = chTarget.name;
    chTarget.currency = chTarget.currency || { gold: 0, manaStones: 0 };
    finalGold = applyGoldBonus(chTarget, rolled.gold, true);
    chTarget.currency.gold = Number(chTarget.currency.gold || 0) + finalGold;
    chTarget.currency.manaStones = Number(chTarget.currency.manaStones || 0) + rolled.manaStones;
    chTarget.inventory = chTarget.inventory || [];
    for (const item of rewardItems) {
      chTarget.inventory.push(
        createInventoryItem({
          name: item.name,
          category: item.category,
          tier: item.tier || tier,
          notes: item.notes || `Found in ${chestName}`,
        }),
      );
    }
    for (const rawP of chTarget.passives || []) {
      const canonical = passiveById.get(rawP.id);
      const fx = canonical?.effects || rawP.effects;
      if (!fx) continue;
      const mult = Number(rawP.multiplierPct || 100) / 100;
      const pct = fx.bonusGoldPct ? Math.round(fx.bonusGoldPct * mult) : 0;
      const flat = fx.chestBonusGold ? Math.round(fx.chestBonusGold * mult) : 0;
      if (pct > 0 || flat > 0) {
        passiveTriggers.push({
          skillName: canonical?.name || rawP.name,
          tier: String(canonical?.tier || rawP.tier || 'Normal'),
          effectText: canonical?.description || rawP.description,
          bonusGold: Math.round((rolled.gold * pct) / 100) + flat,
        });
      }
    }
    syncCharacterDerived(ctx, chTarget.id);
  }

  const summary: ChestLootSummary = {
    chestId: node.id,
    chestName,
    tier,
    openerName: recipients.length > 1 ? 'All Adventurers' : openerName,
    baseGold: rolled.gold,
    passiveBonusGold: Math.max(0, finalGold - rolled.gold),
    goldGained: finalGold,
    manaStonesGained: rolled.manaStones,
    items: rewardItems,
    passiveTriggers,
  };

  const rewardText = [
    finalGold ? `${finalGold}G` : '',
    rolled.manaStones ? `${rolled.manaStones} Stones` : '',
    ...rewardItems.map((i) => i.name),
  ]
    .filter(Boolean)
    .join(', ');
  pushSystemToast(ctx, {
    title: `${tier.toUpperCase()} TRAIL CACHE OPENED!`,
    message: `${chestName} opened! Rewards: ${rewardText || 'Empty'}`,
    category: 'loot',
  });
  for (const chTarget of recipients) {
    logPlayerHistory(
      ctx.state,
      chTarget.id,
      'loot',
      `Opened ${chestName} [${tier}]${rewardText ? `: ${rewardText}` : ''}`,
    );
  }
  recordChronicleEvent(ctx.state, {
    floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'loot',
    actor: recipients.length > 1 ? 'The Party' : openerName,
    summary: `Opened ${chestName} (${tier}) along the trail: ${rewardText || 'Gold & Stones'}.`,
  });
  return summary;
}

function executeNodeTravel(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  targetNode: ExplorationNode,
  movedBy: 'dm' | 'party_vote',
): ActionResult {
  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const pace: ExplorationPace = VALID_PACES.has(exp.pace) ? exp.pace : 'normal';
  const livingParty = getLivingPartyAdventurers(ctx.state);

  // Forced march drains 2 MP, or non-lethal 2 HP clamped >= 1 when MP === 0
  if (pace === 'forced') {
    for (const ch of livingParty) {
      if (Number(ch.mp || 0) > 0) {
        ch.mp = Math.max(0, Number(ch.mp) - 2);
      } else {
        ch.hp = Math.max(1, Number(ch.hp || 1) - 2);
      }
      syncCharacterDerived(ctx, ch.id);
    }
  }

  const edge = findConnectingEdge(exp, exp.currentNodeId, targetNode.id);
  const paceThreat = pace === 'cautious' ? 5 : pace === 'forced' ? 15 : 10;
  const edgeThreat = edge?.danger === 'safe' ? -5 : edge?.danger === 'perilous' ? 8 : 0;
  const navThreat = getLivingRoleHolders(ctx.state, exp, 'navigator').length > 0 ? -3 : 0;
  const rawDelta = paceThreat + edgeThreat + navThreat;
  const threatDelta = edge?.danger === 'safe' ? rawDelta : Math.max(2, rawDelta);
  exp.threat = Math.max(0, Math.min(100, Math.round(Number(exp.threat || 0) + threatDelta)));

  exp.previousNodeId = exp.currentNodeId;
  exp.currentNodeId = targetNode.id;
  exp.moveVotes = {};
  targetNode.visited = true;
  targetNode.revealed = true;
  if (targetNode.kind === 'crossroads') targetNode.resolved = true;

  const scoutHolders = getLivingRoleHolders(ctx.state, exp, 'scout').sort(
    (a, b) => Number(b.stats?.PER ?? 10) - Number(a.stats?.PER ?? 10),
  );
  let scoutRevealedIds: string[] = [];
  if (scoutHolders.length > 0) {
    const scout = scoutHolders[0];
    const perMod = computeStatModifier(Number(scout.stats?.PER ?? 10), ctx.state.mechanics, scout);
    const paceScoutMod = pace === 'cautious' ? 2 : pace === 'forced' ? -2 : 0;
    const scoutRoll = rollDiceServer({ count: 1, sides: 20, modifier: perMod + paceScoutMod });
    const scoutDc = 11 + floor;
    if (scoutRoll.total >= scoutDc) {
      const revealedNodes = revealAdjacentNodes(exp, targetNode.id);
      scoutRevealedIds = revealedNodes.map((n) => n.id);
      if (revealedNodes.length > 0) {
        pushTravelLog(
          exp,
          `Scout ${scout.name} (${scoutRoll.total} vs DC ${scoutDc}) spotted ${revealedNodes.map((n) => n.title).join(', ')} ahead.`,
          'info',
        );
      }
    }
  }

  const foragerHolders = getLivingRoleHolders(ctx.state, exp, 'forager').sort(
    (a, b) => Number(b.stats?.LUCK ?? 10) - Number(a.stats?.LUCK ?? 10),
  );
  if (foragerHolders.length > 0) {
    const forager = foragerHolders[0];
    const luckMod = computeStatModifier(Number(forager.stats?.LUCK ?? 10), ctx.state.mechanics, forager);
    const chance = Math.max(5, Math.min(95, 35 + luckMod * 4 + (pace === 'cautious' ? 8 : 0)));
    if (crypto.randomInt(1, 101) <= chance) {
      forager.currency = forager.currency || { gold: 0, manaStones: 0 };
      if (crypto.randomInt(0, 2) === 0) {
        const foundGold = applyGoldBonus(forager, 5 * floor, false);
        forager.currency.gold = Number(forager.currency.gold || 0) + foundGold;
        logPlayerHistory(ctx.state, forager.id, 'loot', `Foraged +${foundGold}G along the trail.`);
        pushTravelLog(exp, `Forager ${forager.name} gathered +${foundGold}G along the trail.`, 'loot');
      } else {
        forager.currency.manaStones = Number(forager.currency.manaStones || 0) + 1;
        logPlayerHistory(ctx.state, forager.id, 'loot', 'Foraged 1 Mana Stone along the trail.');
        pushTravelLog(exp, `Forager ${forager.name} uncovered 1 Mana Stone.`, 'loot');
      }
      syncCharacterDerived(ctx, forager.id);
    }
  }

  // Task 4 hook: evaluate ambush node / high-threat road ambush triggers on arrival here.
  pushTravelLog(
    exp,
    `${movedBy === 'dm' ? 'Party advanced' : 'Adventurers marched'} to ${targetNode.title} (Threat ${exp.threat}%).`,
    'info',
  );
  commitState(ctx);
  return {
    ok: true,
    traveled: true,
    movedBy,
    threatDelta,
    scoutRevealedIds,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleUpdateNode(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can edit exploration waypoints.' };
  }
  const targetId = String(payload.nodeId || exp.currentNodeId);
  const node = (exp.nodes || []).find((n) => n.id === targetId);
  if (!node) return { status: 404, error: 'Exploration waypoint not found.' };

  if (typeof payload.title === 'string' && payload.title.trim()) {
    node.title = payload.title.trim().slice(0, 64);
  }
  if (typeof payload.kind === 'string' && VALID_NODE_KINDS.has(payload.kind as ExplorationNodeKind)) {
    node.kind = payload.kind as ExplorationNodeKind;
  }
  if (typeof payload.description === 'string') {
    node.description = payload.description.slice(0, 420);
  }
  if (payload.dmNote !== undefined) {
    node.dmNote = payload.dmNote === null ? null : String(payload.dmNote).slice(0, 500);
  }
  if (payload.checkDc !== undefined && Number.isFinite(Number(payload.checkDc))) {
    node.checkDc = Math.max(1, Math.min(40, Math.trunc(Number(payload.checkDc))));
  }
  if (
    payload.ambushTierOverride === 'auto' ||
    payload.ambushTierOverride === 'skirmish' ||
    payload.ambushTierOverride === 'combat_beat'
  ) {
    node.ambushTierOverride = payload.ambushTierOverride;
  }
  if (Array.isArray(payload.encounterSpecs)) {
    node.encounterSpecs = payload.encounterSpecs as ExplorationNode['encounterSpecs'];
  }
  if (payload.revealed !== undefined) node.revealed = Boolean(payload.revealed);
  if (payload.resolved !== undefined) node.resolved = Boolean(payload.resolved);

  commitState(ctx);
  return { ok: true, node, ...formatExplorationPayload(beat, exp, ctx.role) };
}

function handleVoteMove(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  if (exp.activeSkirmish?.status === 'active' || exp.pendingHighThreatAmbush) {
    return { status: 400, error: 'Resolve the active ambush before traveling further.' };
  }
  const { ch, error } = resolveActorCharacter(ctx, payload, 'vote on travel');
  if (error || !ch) return error!;
  const targetNode = (exp.nodes || []).find((n) => n.id === String(payload.targetNodeId || ''));
  if (!targetNode) return { status: 404, error: 'Target waypoint not found.' };
  if (targetNode.id === exp.currentNodeId) {
    return { status: 400, error: 'The party is already at that waypoint.' };
  }
  if (!findConnectingEdge(exp, exp.currentNodeId, targetNode.id)) {
    return { status: 400, error: 'Target waypoint is not adjacent to the current location.' };
  }

  exp.moveVotes = exp.moveVotes || {};
  exp.moveVotes[ch.id] = targetNode.id;
  pushTravelLog(
    exp,
    `${ch.name} voted to advance toward ${targetNode.revealed ? targetNode.title : 'an unexplored waypoint'}.`,
    'info',
  );

  const living = getLivingPartyAdventurers(ctx.state);
  if (living.length > 0 && living.every((c) => exp.moveVotes[c.id] === targetNode.id)) {
    return { ...executeNodeTravel(ctx, beat, exp, targetNode, 'party_vote'), autoTraveled: true };
  }

  commitState(ctx);
  return {
    ok: true,
    traveled: false,
    autoTraveled: false,
    moveVotes: exp.moveVotes,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleTravelToNode(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  if (exp.activeSkirmish?.status === 'active' || exp.pendingHighThreatAmbush) {
    return { status: 400, error: 'Resolve the active ambush before traveling further.' };
  }
  const targetNode = (exp.nodes || []).find((n) => n.id === String(payload.targetNodeId || ''));
  if (!targetNode) return { status: 404, error: 'Target waypoint not found.' };
  if (targetNode.id === exp.currentNodeId) {
    return { status: 400, error: 'The party is already at that waypoint.' };
  }

  if (ctx.role !== 'dm') {
    if (!findConnectingEdge(exp, exp.currentNodeId, targetNode.id)) {
      return { status: 400, error: 'Adventurers can only travel to adjacent waypoints.' };
    }
    const living = getLivingPartyAdventurers(ctx.state);
    if (living.length === 0 || !living.every((c) => exp.moveVotes?.[c.id] === targetNode.id)) {
      return {
        status: 400,
        error: 'All living Adventurers must vote for this waypoint before traveling without the DM.',
      };
    }
    return executeNodeTravel(ctx, beat, exp, targetNode, 'party_vote');
  }

  return executeNodeTravel(ctx, beat, exp, targetNode, 'dm');
}

function handleInspectLandmark(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  const { node, error: nodeErr } = resolveNodeForAction(exp, payload, ctx.role);
  if (nodeErr || !node) return nodeErr!;
  if (node.kind !== 'landmark') return { status: 400, error: 'Current waypoint is not a landmark.' };
  if (node.resolved) return { status: 400, error: 'This landmark has already been inspected.' };

  const { ch, error: charErr } = resolveActorCharacter(ctx, payload, 'inspect this landmark');
  if (charErr || !ch) return charErr!;

  const { floor, statKey, dc, roll, passed } = rollExplorationNodeCheck(ctx.state, beat, exp, node, ch, 'PER');
  node.resolved = true;

  if (passed) {
    const rewards: string[] = [];
    const goldBase = Math.max(0, Number(node.rewardGold || 0));
    const xpAmt = Math.max(0, Number(node.rewardXp || 0));
    const favorAmt = Math.max(0, Number(node.rewardFavor || 0));
    if (goldBase > 0) {
      const goldGain = applyGoldBonus(ch, goldBase, false);
      ch.currency = ch.currency || { gold: 0, manaStones: 0 };
      ch.currency.gold = Number(ch.currency.gold || 0) + goldGain;
      rewards.push(`${goldGain}G`);
    }
    if (xpAmt > 0) {
      grantXpToCharacter(ctx.state, ch, xpAmt);
      rewards.push(`+${xpAmt} XP`);
    }
    if (favorAmt > 0) {
      ch.favor = Number(ch.favor || 0) + favorAmt;
      rewards.push(`+${favorAmt} Favor`);
    }
    if (node.landmarkType === 'overlook' || rewards.length === 0) {
      const revealed = revealAdjacentNodes(exp, node.id);
      if (revealed.length > 0) {
        rewards.push(`Revealed ${revealed.map((n) => n.title).join(', ')}`);
      }
    }
    syncCharacterDerived(ctx, ch.id);
    const rewardSummary = rewards.join(', ');
    logPlayerHistory(
      ctx.state,
      ch.id,
      'story',
      `Inspected ${node.title} (${roll.total} vs DC ${dc})${rewardSummary ? `: ${rewardSummary}` : ''}`,
    );
    pushTravelLog(
      exp,
      `${ch.name} inspected ${node.title} (${roll.total} vs DC ${dc})${rewardSummary ? ` — ${rewardSummary}` : ''}.`,
      'loot',
    );
    pushSystemToast(ctx, {
      title: `LANDMARK DISCOVERY: ${node.title.toUpperCase()}`,
      message: `${ch.name} succeeded (${roll.total} vs DC ${dc})${rewardSummary ? ` — ${rewardSummary}` : ''}!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'story',
      actor: ch.name,
      target: node.title,
      summary: `${ch.name} successfully inspected ${node.title}${rewardSummary ? ` (${rewardSummary})` : ''}.`,
    });
  } else {
    exp.threat = Math.min(100, Number(exp.threat || 0) + 5);
    pushTravelLog(exp, `${ch.name} failed to decipher ${node.title} (${roll.total} vs DC ${dc}; +5 Threat).`, 'warning');
    pushSystemToast(ctx, {
      title: 'LANDMARK CHECK FAILED',
      message: `${ch.name} rolled ${roll.total} vs DC ${dc} at ${node.title} (+5 Threat).`,
      category: 'warning',
    });
  }

  commitState(ctx);
  return {
    ok: true,
    passed,
    stat: statKey,
    dc,
    roll,
    node: sanitizeNodeForRole(node, ctx.role),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleResolveHazard(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  const { node, error: nodeErr } = resolveNodeForAction(exp, payload, ctx.role);
  if (nodeErr || !node) return nodeErr!;
  if (node.kind !== 'hazard') return { status: 400, error: 'Current waypoint is not a hazard.' };
  if (node.resolved) return { status: 400, error: 'This hazard has already been resolved.' };

  const { ch, error: charErr } = resolveActorCharacter(ctx, payload, 'navigate this hazard');
  if (charErr || !ch) return charErr!;

  const { floor, statKey, dc, roll, passed } = rollExplorationNodeCheck(ctx.state, beat, exp, node, ch, 'AGI');
  // Always resolve hazard after the attempt so trail progress is never blocked
  node.resolved = true;
  let damageTaken = 0;

  if (passed) {
    pushTravelLog(exp, `${ch.name} navigated ${node.title} cleanly (${roll.total} vs DC ${dc}).`, 'info');
    pushSystemToast(ctx, {
      title: `HAZARD CLEARED: ${node.title.toUpperCase()}`,
      message: `${ch.name} crossed safely (${roll.total} vs DC ${dc}).`,
      category: 'info',
    });
    recordChronicleEvent(ctx.state, {
      floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'story',
      actor: ch.name,
      target: node.title,
      summary: `${ch.name} safely overcame ${node.title}.`,
    });
  } else {
    const rawDmg = Math.max(2, floor * 2);
    damageTaken = applyIncomingDamageToCharacter(ctx, ch, rawDmg, { damageType: 'Physical' }).dmgTaken;
    exp.threat = Math.min(100, Number(exp.threat || 0) + 8);
    logPlayerHistory(
      ctx.state,
      ch.id,
      'combat',
      `Triggered hazard at ${node.title} (${roll.total} vs DC ${dc}): -${damageTaken} HP`,
    );
    pushTravelLog(
      exp,
      `${ch.name} stumbled at ${node.title} (${roll.total} vs DC ${dc}), taking ${damageTaken} dmg (+8 Threat).`,
      'warning',
    );
    pushSystemToast(ctx, {
      title: `HAZARD TRIGGERED: ${node.title.toUpperCase()}`,
      message: `${ch.name} failed (${roll.total} vs DC ${dc}), took ${damageTaken} dmg, and raised Threat by +8!`,
      category: 'warning',
    });
    recordChronicleEvent(ctx.state, {
      floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'combat',
      actor: ch.name,
      target: node.title,
      summary: `${ch.name} suffered ${damageTaken} damage crossing ${node.title} (+8 Threat).`,
    });
  }

  commitState(ctx);
  return {
    ok: true,
    passed,
    stat: statKey,
    dc,
    roll,
    damageTaken,
    node: sanitizeNodeForRole(node, ctx.role),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleCampRest(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  if (exp.activeSkirmish?.status === 'active') {
    return { status: 400, error: 'Cannot rest at camp while a skirmish is active.' };
  }
  const { node, error: nodeErr } = resolveNodeForAction(exp, payload, ctx.role);
  if (nodeErr || !node) return nodeErr!;
  if (node.kind !== 'camp') return { status: 400, error: 'Current waypoint is not a campsite.' };
  if (node.resolved) return { status: 400, error: 'This campsite has already been used.' };

  if (ctx.role !== 'dm') {
    const { error: authErr } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'rest at camp',
    );
    if (authErr) return authErr;
  }

  const living = Object.values(ctx.state.characters || {}).filter((c) => Number(c.hp || 0) > 0);
  const restedIds: string[] = [];
  for (const ch of living) {
    const gain = restSpotRestore(ch.maxHp, ch.maxMp);
    const hpRestore = Math.max(1, gain.hp);
    const mpRestore = Math.max(0, gain.mp);
    ch.hp = Math.min(ch.maxHp, Number(ch.hp || 0) + hpRestore);
    ch.mp = Math.min(ch.maxMp, Number(ch.mp || 0) + mpRestore);
    ch.activeEffects = (ch.activeEffects || []).filter((e) => e.category === 'buff');
    ch.combatPassiveFlags = {};
    recalculateCharacterAcAndDr(ctx.state, ch);
    syncCharacterDerived(ctx, ch.id);
    restedIds.push(ch.id);
    logPlayerHistory(
      ctx.state,
      ch.id,
      'rest',
      `Camp Rest at ${node.title}: restored +${hpRestore} HP cap / +${mpRestore} MP cap, debuffs cleared.`,
    );
  }

  node.resolved = true;
  exp.threat = Math.max(0, Number(exp.threat || 0) - 15);
  pushTravelLog(
    exp,
    `Adventurers rested at ${node.title} (+50% HP/MP, debuffs cleared, Threat lowered to ${exp.threat}%).`,
    'loot',
  );
  pushSystemToast(ctx, {
    title: 'CAMP REST COMPLETE',
    message: `Party recovered 50% Max HP & MP at ${node.title}, cleared combat debuffs, and lowered Threat by 15.`,
    category: 'loot',
  });
  recordChronicleEvent(ctx.state, {
    floor: beat.floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'story',
    actor: 'The Party',
    target: node.title,
    summary: `Adventurers rested at ${node.title}, restoring 50% HP/MP and lowering Threat by 15.`,
  });

  commitState(ctx);
  return {
    ok: true,
    restedIds,
    threat: exp.threat,
    node: sanitizeNodeForRole(node, ctx.role),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleOpenNodeChest(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  const { node, error: nodeErr } = resolveNodeForAction(exp, payload, ctx.role);
  if (nodeErr || !node) return nodeErr!;
  if (node.kind !== 'chest') return { status: 400, error: 'Current waypoint does not contain a trail chest.' };
  if (node.resolved) return { status: 400, error: 'This trail chest has already been opened.' };

  let recipients: Character[] = [];
  if (payload.characterId || ctx.role !== 'dm') {
    const { ch, error: charErr } = resolveActorCharacter(ctx, payload, 'open this trail chest');
    if (charErr || !ch) return charErr!;
    recipients = [ch];
  } else {
    recipients = getLivingPartyAdventurers(ctx.state);
    if (recipients.length === 0) recipients = Object.values(ctx.state.characters || {});
  }
  if (recipients.length === 0) return { status: 404, error: 'No Adventurers found to receive loot.' };

  node.resolved = true;
  const chestLootSummary = payoutExplorationNodeChest(ctx, beat, node, recipients);
  pushTravelLog(
    exp,
    `${chestLootSummary.openerName} opened ${chestLootSummary.chestName} (+${chestLootSummary.goldGained}G${chestLootSummary.items.length ? `, ${chestLootSummary.items.map((i) => i.name).join(', ')}` : ''}).`,
    'loot',
  );
  commitState(ctx);
  return {
    ok: true,
    chestLootSummary,
    node: sanitizeNodeForRole(node, ctx.role),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleTalkNodeNpc(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  const { node, error: nodeErr } = resolveNodeForAction(exp, payload, ctx.role);
  if (nodeErr || !node) return nodeErr!;
  if (node.kind !== 'npc' || !node.npc) {
    return { status: 400, error: 'Current waypoint has no traveler to speak with.' };
  }

  const { ch, error: charErr } = resolveActorCharacter(ctx, payload, 'speak with this traveler');
  if (charErr || !ch) return charErr!;

  const npc = node.npc;
  const rewardNotes: string[] = [];
  if (!npc.rewardClaimed) {
    npc.rewardClaimed = true;
    const goldBase = Math.max(0, Number(npc.rewardGold || 0));
    const xpAmt = Math.max(0, Number(npc.rewardXp || 0));
    if (xpAmt > 0) {
      grantXpToCharacter(ctx.state, ch, xpAmt);
      rewardNotes.push(`+${xpAmt} XP`);
    }
    if (goldBase > 0) {
      const goldGain = applyGoldBonus(ch, goldBase, false);
      ch.currency = ch.currency || { gold: 0, manaStones: 0 };
      ch.currency.gold = Number(ch.currency.gold || 0) + goldGain;
      rewardNotes.push(`${goldGain}G`);
    }
    if (npc.rewardItemName) {
      ch.inventory = ch.inventory || [];
      ch.inventory.push(
        createInventoryItem({
          name: npc.rewardItemName,
          category: 'relic',
          notes: `Gifted by ${npc.name} on ${beat.title}`,
        }),
      );
      rewardNotes.push(npc.rewardItemName);
    }
    syncCharacterDerived(ctx, ch.id);
  }

  node.resolved = true;
  const rewardSummary = rewardNotes.join(', ');
  logPlayerHistory(
    ctx.state,
    ch.id,
    'npc',
    `Spoke with ${npc.name}${rewardSummary ? ` (Received: ${rewardSummary})` : ''}`,
  );
  pushTravelLog(
    exp,
    `${ch.name} spoke with ${npc.name}${rewardSummary ? ` — Received: ${rewardSummary}` : ''}.`,
    rewardSummary ? 'loot' : 'info',
  );
  pushSystemToast(ctx, {
    title: `${npc.name.toUpperCase()} (${npc.npcRole})`,
    message: rewardSummary ? `"${npc.dialogue}" — Received: ${rewardSummary}` : `"${npc.dialogue}"`,
    category: rewardSummary ? 'loot' : 'info',
  });
  recordChronicleEvent(ctx.state, {
    floor: beat.floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'npc',
    actor: ch.name,
    target: npc.name,
    summary: `${ch.name} spoke with ${npc.name}${rewardSummary ? ` (${rewardSummary})` : ''}.`,
    details: npc.dialogue,
  });

  commitState(ctx);
  return {
    ok: true,
    npcDialogue: {
      name: npc.name,
      npcRole: npc.npcRole,
      dialogue: npc.dialogue,
      rewardSummary,
    },
    node: sanitizeNodeForRole(node, ctx.role),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleRecruitNodeNpc(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  const isDm = ctx.role === 'dm';
  const { node, error: nodeErr } = resolveNodeForAction(exp, payload, ctx.role);
  if (nodeErr || !node) return nodeErr!;
  if (node.kind !== 'npc' || !node.npc) {
    return { status: 400, error: 'Current waypoint has no traveler to recruit.' };
  }

  const settlements = ctx.state.settlements || [];
  const alreadyRecruited = settlements.some((s) =>
    (s.residents || []).some((r) => r.sourceBeatId === beat.id && r.sourceTokenId === node.id),
  );
  if (alreadyRecruited) {
    return { status: 400, error: `${node.npc.name} has already joined a settlement.` };
  }

  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const eligibleSettlements = isDm
    ? settlements
    : settlements.filter((s, idx) => idx === 0 || s.allowVisitors);
  const settlement = pickBestSettlementForFloor(eligibleSettlements, floor);
  if (!settlement) {
    return { status: 404, error: 'No settlement available to welcome this traveler.' };
  }

  let actorName = 'Dungeon Master';
  if (payload.characterId || !isDm) {
    const { ch, error: charErr } = resolveActorCharacter(ctx, payload, 'recruit this traveler');
    if (charErr || !ch) return charErr!;
    actorName = ch.name;
    logPlayerHistory(ctx.state, ch.id, 'npc', `Recruited ${node.npc.name} to ${settlement.name}.`);
  }

  const residentRole = inferSettlementRoleFromLabel(node.npc.npcRole);
  const resident: SettlementResident = {
    id: `res-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
    name: node.npc.name,
    role: residentRole,
    ...(settlement.kind === 'city' && settlement.districts?.[0]?.id
      ? { districtId: settlement.districts[0].id }
      : {}),
    ...(node.npc.iconId ? { iconId: node.npc.iconId } : {}),
    dialogue: node.npc.dialogue,
    recruitedBy: actorName,
    recruitedFloor: floor,
    recruitedAt: new Date().toISOString(),
    sourceBeatId: beat.id,
    sourceTokenId: node.id,
  };
  settlement.residents = settlement.residents || [];
  settlement.residents.push(resident);
  node.npc.rewardClaimed = true;
  node.resolved = true;

  pushTravelLog(
    exp,
    `${actorName} recruited ${node.npc.name} (${residentRole}) to ${settlement.name} at 0 cost.`,
    'loot',
  );
  pushSystemToast(ctx, {
    title: 'NEW SETTLEMENT RESIDENT!',
    message: `${node.npc.name} (${residentRole.toUpperCase()}) joined ${settlement.name}!`,
    category: 'loot',
  });
  recordChronicleEvent(ctx.state, {
    floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'npc',
    actor: actorName,
    target: node.npc.name,
    summary: `${actorName} recruited ${node.npc.name} (${residentRole}) into ${settlement.name}.`,
  });

  commitState(ctx);
  return {
    ok: true,
    resident,
    settlement,
    node: sanitizeNodeForRole(node, ctx.role),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleCompleteJourney(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  if (exp.currentNodeId !== exp.destinationNodeId) {
    return { status: 400, error: 'Adventurers must reach the destination waypoint before completing the journey.' };
  }
  if (exp.activeSkirmish?.status === 'active' || exp.pendingHighThreatAmbush) {
    return { status: 400, error: 'Resolve the active ambush before completing the journey.' };
  }

  const xpAmt = Math.max(0, Number(beat.xpReward || 0));
  if (xpAmt > 0) {
    for (const ch of Object.values(ctx.state.characters || {})) {
      grantXpToCharacter(ctx.state, ch, xpAmt);
    }
  }

  const destNode = (exp.nodes || []).find((n) => n.id === exp.destinationNodeId);
  if (destNode) {
    destNode.visited = true;
    destNode.revealed = true;
    destNode.resolved = true;
  }

  beat.status = 'resolved';
  ctx.state.pendingReactions = [];
  ctx.state.lastResolvedClash = null;
  advanceSettlementConstructionOnBeatResolved(ctx, beat.title);

  pushTravelLog(
    exp,
    `Journey completed at ${exp.destinationLabel}!${xpAmt > 0 ? ` Adventurers earned +${xpAmt} XP.` : ''}`,
    'loot',
  );
  pushSystemToast(ctx, {
    title: 'EXPEDITION COMPLETE!',
    message: `${beat.title} resolved!${xpAmt > 0 ? ` All Adventurers gained +${xpAmt} XP.` : ''}`,
    category: 'loot',
  });
  recordChronicleEvent(ctx.state, {
    floor: beat.floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'story',
    actor: 'The Party',
    target: exp.destinationLabel,
    summary: `Adventurers completed "${beat.title}" arriving at ${exp.destinationLabel}${xpAmt > 0 ? ` (+${xpAmt} XP)` : ''}.`,
  });

  commitState(ctx);
  return {
    ok: true,
    xpAwarded: xpAmt,
    ...(ctx.role === 'dm' ? { storyBeats: ctx.state.storyBeats } : {}),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

/** Handles all exploration beat actions: pace, roles, voting/travel, node interactions, and journey completion. */
export function explorationAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const sub = String(payload.subAction || '');
  const { beat, exp, error: beatErr } = resolveExplorationBeat(ctx.state, payload.beatId, ctx.role);
  if (beatErr || !beat || !exp) return beatErr!;

  if (sub === 'update_node') return handleUpdateNode(ctx, beat, exp, payload);
  if (beat.status === 'resolved') {
    return { status: 400, error: 'This exploration journey has already been completed.' };
  }

  switch (sub) {
    case 'set_pace': {
      const pace = String(payload.pace || '') as ExplorationPace;
      if (!VALID_PACES.has(pace)) {
        return { status: 400, error: 'Invalid exploration pace. Use "cautious", "normal", or "forced".' };
      }
      exp.pace = pace;
      pushTravelLog(exp, `Travel pace set to ${pace}.`, 'info');
      commitState(ctx);
      return { ok: true, ...formatExplorationPayload(beat, exp, ctx.role) };
    }
    case 'set_role': {
      const roleVal = String(payload.role || '') as ExplorationRole;
      if (!VALID_ROLES.has(roleVal)) {
        return { status: 400, error: 'Invalid exploration role. Use "scout", "navigator", "forager", or "rearguard".' };
      }
      const { ch, error } = resolveAuthorizedCharacter(
        ctx,
        payload.characterId ? String(payload.characterId) : null,
        'assign an exploration role',
      );
      if (error || !ch) return error!;
      exp.partyRoles = exp.partyRoles || {};
      exp.partyRoles[ch.id] = roleVal;
      pushTravelLog(exp, `${ch.name} assumed the ${roleVal} role.`, 'info');
      commitState(ctx);
      return { ok: true, ...formatExplorationPayload(beat, exp, ctx.role) };
    }
    case 'vote_move':
      return handleVoteMove(ctx, beat, exp, payload);
    case 'travel_to_node':
      return handleTravelToNode(ctx, beat, exp, payload);
    case 'inspect_landmark':
      return handleInspectLandmark(ctx, beat, exp, payload);
    case 'resolve_hazard':
      return handleResolveHazard(ctx, beat, exp, payload);
    case 'camp_rest':
      return handleCampRest(ctx, beat, exp, payload);
    case 'open_node_chest':
      return handleOpenNodeChest(ctx, beat, exp, payload);
    case 'talk_node_npc':
      return handleTalkNodeNpc(ctx, beat, exp, payload);
    case 'recruit_node_npc':
      return handleRecruitNodeNpc(ctx, beat, exp, payload);
    case 'complete_journey':
      return handleCompleteJourney(ctx, beat, exp);
    default:
      return { status: 400, error: `Unknown exploration_action subAction: ${sub}` };
  }
}
