import crypto from 'node:crypto';
import {
  CHEST_TIERS,
  DEFAULT_COMBAT_MAX_ROUNDS,
  PASSIVE_SKILL_POOL,
  UNIT_EFFECT_META,
  buildCharacterVarScope,
  computeActiveEffectModifiers,
  computeEffectiveSpellMpCost,
  computePassiveModifiers,
  computeStatModifier,
  evaluateFormula,
  generateArenaTerrainFromPrompt,
  generateThemedStoryBeat,
  getEquippedTotals,
  getFloorLootProfile,
  getMonsterXpReward,
  getWeaponAttackInfo,
  inferSettlementRoleFromLabel,
  isBossToken,
  restSpotRestore,
  rollChestLoot,
  scaleMonsterForFloor,
  scaleSpellForLevel,
  type BeatEncounterSpec,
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
  type ExplorationSkirmishChoice,
  type ExplorationSkirmishEnemy,
  type ExplorationSkirmishState,
  type GameState,
  type Monster,
  type MonsterAttackArea,
  type PartyGroup,
  type Settlement,
  type SettlementResident,
  type StoryBeat,
  type TokenIconId,
} from '../../../shared';
import { compareCombatantsByInitiative, saveCombatSnapshotToBeat, syncCombatToBeat } from '../services/beatCombatSync';
import { rollDiceServer } from '../services/dice';
import {
  advanceSettlementConstructionOnBeatResolved,
  applyGoldBonus,
  applyIncomingDamageToCharacter,
  applyUnitEffect,
  commitState,
  createInventoryItem,
  grantXpToCharacter,
  logPlayerHistory,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  recordChronicleEvent,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
  syncMonsterDerived,
} from '../services/gameHelpers';
import {
  buildRoadEventState,
  getRoadEventTemplate,
  pickRoadEventForLeg,
  ROAD_EVENT_TEMPLATES,
} from '../data/explorationRoadEvents';
import { maskExplorationForRole } from '../store/filterState';
import { createDefaultBeatArena } from '../store/initialState';
import { spawnMonsterAction } from './combat/monsterActions';
import { grantBeatCompletionUnlocks } from '../services/beatUnlocks';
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

function resolveDesignatedParty(
  state: GameState,
  exp?: ExplorationBeatState | null,
): PartyGroup | null {
  const targetId = exp?.partyId || state.session?.activePartyId || null;
  if (!targetId) return null;
  return (state.session?.parties || []).find((p) => p.id === targetId) || null;
}

function getPartyAdventurers(
  state: GameState,
  includeFallen = false,
  exp?: ExplorationBeatState | null,
): Character[] {
  const allChars = Object.values(state.characters || {});
  const accounts = Object.values(state.playerAccounts || {});
  const filterLiving = (ch: Character) => includeFallen || Number(ch.hp || 0) > 0;

  const designated = resolveDesignatedParty(state, exp);
  if (designated && designated.memberIds.length > 0) {
    const memberSet = new Set(designated.memberIds);
    const matching = allChars.filter((ch) => memberSet.has(ch.id));
    if (matching.length > 0) {
      return matching.filter(filterLiving);
    }
  }

  if (accounts.length > 0) {
    const nonMockActivated = new Set(
      accounts
        .filter((a) => a && a.characterId && a.activated !== false && !MOCK_EMAILS.has(a.email))
        .map((a) => a.characterId),
    );
    if (nonMockActivated.size > 0) {
      return allChars.filter((ch) => nonMockActivated.has(ch.id) && filterLiving(ch));
    }
    const anyBound = new Set(accounts.filter((a) => a && a.characterId).map((a) => a.characterId));
    if (anyBound.size > 0) {
      return allChars.filter((ch) => anyBound.has(ch.id) && filterLiving(ch));
    }
  }
  return allChars.filter(filterLiving);
}

function getLivingPartyAdventurers(state: GameState, exp?: ExplorationBeatState | null): Character[] {
  return getPartyAdventurers(state, false, exp);
}

function getLivingRoleHolders(state: GameState, exp: ExplorationBeatState, role: ExplorationRole): Character[] {
  return getLivingPartyAdventurers(state, exp).filter((ch) => exp.partyRoles?.[ch.id] === role);
}

function ensureInDesignatedParty(
  state: GameState,
  exp: ExplorationBeatState,
  ch: Character,
  role: ActionRequestContext['role'],
): ActionResult | null {
  if (role === 'dm') return null;
  const designated = resolveDesignatedParty(state, exp);
  if (!designated || designated.memberIds.length === 0) return null;
  const hasValidMembers = designated.memberIds.some((cid) => Boolean(state.characters?.[cid]));
  if (!hasValidMembers) return null;
  if (!designated.memberIds.includes(ch.id)) {
    return {
      status: 403,
      error: `Only Adventurers in the designated party ("${designated.name}") can act in this exploration.`,
    };
  }
  return null;
}

function getAmbushLockoutError(state: GameState, exp: ExplorationBeatState): ActionResult | null {
  if (exp.activeSkirmish?.status === 'active') {
    return { status: 400, error: 'Resolve the active skirmish before continuing exploration.' };
  }
  if (exp.pendingHighThreatAmbush) {
    return { status: 400, error: 'Resolve the pending high-threat ambush before continuing exploration.' };
  }
  if (exp.activeRoadEvent?.status === 'active') {
    return { status: 400, error: 'Resolve the active roadside event before continuing exploration.' };
  }
  const currentNode = (exp.nodes || []).find((n) => n.id === exp.currentNodeId);
  const linkedIds = new Set<string>(
    [currentNode?.linkedCombatBeatId, ...(exp.nodes || []).map((n) => n.linkedCombatBeatId)].filter(
      (id): id is string => Boolean(id),
    ),
  );
  for (const linkedId of linkedIds) {
    const linkedBeat = (state.storyBeats || []).find((b) => b.id === linkedId);
    if (linkedBeat && linkedBeat.status !== 'resolved' && linkedBeat.status !== 'failed') {
      return { status: 400, error: 'Resolve the linked combat encounter before continuing exploration.' };
    }
  }
  return null;
}

type AmbushEncounterInput = BeatEncounterSpec & {
  hp?: number;
  qty?: number;
  tier?: string;
  isBoss?: boolean;
  category?: string;
};

function isBossAmbushEnemy(state: GameState, spec: AmbushEncounterInput): boolean {
  if (spec.tier === 'Boss' || spec.tier === 'Mini-Boss' || spec.isBoss || spec.category === 'Boss') {
    return true;
  }
  if (/\bmini[\s-]?boss\b/i.test(String(spec.name || ''))) return true;
  if (isBossToken(spec.name, spec.iconId, spec.category)) return true;
  const cleanName = String(spec.name || '').replace(/\s*#\d+$/, '').trim().toLowerCase();
  const bestiaryMatch = (state.bestiary || []).find((b) => b.name.trim().toLowerCase() === cleanName);
  return bestiaryMatch?.category === 'Boss';
}

/** Evaluates whether an exploration ambush resolves as an inline skirmish or escalates to a full Combat Beat. */
export function evaluateAmbushTier(
  state: GameState,
  beat: StoryBeat,
  node: ExplorationNode,
  enemies: BeatEncounterSpec[],
): 'skirmish' | 'combat_beat' {
  if (node.ambushTierOverride === 'skirmish') return 'skirmish';
  if (node.ambushTierOverride === 'combat_beat') return 'combat_beat';

  const specs = (enemies || []) as AmbushEncounterInput[];
  if (specs.some((e) => isBossAmbushEnemy(state, e))) {
    return 'combat_beat';
  }

  const livingParty = getLivingPartyAdventurers(state, beat.exploration);
  const partyList = livingParty.length > 0 ? livingParty : Object.values(state.characters || {});
  const partyMaxHp = partyList.reduce((sum, ch) => sum + Math.max(0, Number(ch.maxHp || 0)), 0);
  const enemyTotalHp = specs.reduce((sum, e) => {
    const hp = Math.max(0, Number(e.hp ?? e.maxHp ?? 0));
    const qty = Math.max(1, Number(e.qty ?? 1));
    return sum + hp * qty;
  }, 0);
  if (partyMaxHp > 0 && enemyTotalHp >= partyMaxHp * 0.65) {
    return 'combat_beat';
  }

  if (Number(beat.exploration?.threat ?? 0) >= 75) {
    return 'combat_beat';
  }

  return 'skirmish';
}

function expandEncounterSpecs(specs: BeatEncounterSpec[]): BeatEncounterSpec[] {
  const out: BeatEncounterSpec[] = [];
  for (const raw of specs) {
    const ext = raw as AmbushEncounterInput;
    const qty = Math.max(1, Math.min(12, Math.trunc(Number(ext.qty ?? 1))));
    const baseHp = Math.max(1, Number(ext.hp ?? raw.maxHp ?? 18));
    const { qty: _qty, ...rest } = ext;
    for (let i = 0; i < qty; i++) {
      out.push({
        ...rest,
        name: qty > 1 ? `${raw.name} #${i + 1}` : raw.name,
        maxHp: Math.max(1, Number(raw.maxHp ?? baseHp)),
      });
    }
  }
  return out;
}

function drawRoadAmbushEnemies(state: GameState, floor: number): BeatEncounterSpec[] {
  const bestiary = state.bestiary || [];
  const nonBosses = bestiary.filter((b) => b.category !== 'Boss');
  const pool = nonBosses.length > 0 ? nonBosses : bestiary;
  const chosen = pool.length > 0 ? pool[crypto.randomInt(0, pool.length)] : null;
  const base = chosen
    ? {
        name: chosen.name,
        maxHp: chosen.maxHp,
        ac: chosen.ac,
        dr: chosen.dr,
        attackFormula: chosen.attackFormula,
        damageFormula: chosen.damageFormula,
        rangeSpaces: chosen.rangeSpaces ?? 1,
        iconId: (chosen.iconId || 'goblin') as TokenIconId,
        attackArea: chosen.attackArea || ('single' as MonsterAttackArea),
      }
    : {
        name: 'Trail Stalker',
        maxHp: 18,
        ac: 12,
        dr: 0,
        attackFormula: '1d20+4',
        damageFormula: '1d6+2',
        rangeSpaces: 1,
        iconId: 'goblin' as TokenIconId,
        attackArea: 'single' as MonsterAttackArea,
      };
  const scaled = scaleMonsterForFloor(base, floor);
  const count = crypto.randomInt(1, 4);
  return Array.from({ length: count }, (_, idx) => ({
    name: count > 1 ? `${base.name} #${idx + 1}` : base.name,
    floor,
    maxHp: scaled.maxHp,
    ac: scaled.ac,
    dr: scaled.dr,
    rangeSpaces: base.rangeSpaces,
    iconId: base.iconId,
    attackArea: base.attackArea,
    attackFormula: scaled.attackFormula,
    damageFormula: scaled.damageFormula,
    startX: null,
    startY: null,
  }));
}

function parseAttackBonusFromFormula(formula?: string): number {
  const clean = String(formula || '').replace(/\s+/g, '');
  const match = clean.match(/d\d+([+-]\d+)/i);
  if (match) return Number(match[1]);
  if (/^[+-]?\d+$/.test(clean)) return Math.trunc(Number(clean));
  return 4;
}

function buildSkirmishState(
  state: GameState,
  nodeId: string,
  title: string,
  specs: BeatEncounterSpec[],
  floor: number,
  introLog: string,
): ExplorationSkirmishState {
  const expanded = expandEncounterSpecs(specs);
  const enemies: ExplorationSkirmishEnemy[] = expanded.map((spec, idx) => {
    const ext = spec as AmbushEncounterInput;
    const isBoss = isBossAmbushEnemy(state, ext);
    const maxHp = Math.max(1, Math.round(Number(spec.maxHp || 18)));
    const curHp = Math.max(1, Math.min(maxHp, Math.round(Number(ext.hp ?? maxHp))));
    return {
      id: `skm-en-${Date.now().toString(36)}-${idx}-${crypto.randomInt(10, 99)}`,
      name: spec.name,
      hp: curHp,
      maxHp,
      ac: Math.max(1, Math.round(Number(spec.ac ?? 12))),
      dr: Math.max(0, Math.round(Number(spec.dr ?? 0))),
      attackBonus: parseAttackBonusFromFormula(spec.attackFormula),
      damageDice: spec.damageFormula || '1d6+2',
      xpValue: Math.max(10, getMonsterXpReward(floor)),
      goldValue: Math.max(2, getFloorLootProfile(floor, isBoss).baseKillGold),
      ...(spec.iconId ? { iconId: spec.iconId } : {}),
    };
  });
  return {
    id: `skm-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
    nodeId,
    round: 1,
    title,
    enemies,
    partyChoices: {},
    log: [introLog],
    status: 'active',
  };
}

function describeHighThreatReason(
  state: GameState,
  exp: ExplorationBeatState,
  node: ExplorationNode,
  enemies: BeatEncounterSpec[],
): string {
  if (node.ambushTierOverride === 'combat_beat') {
    return 'Dungeon Master escalated this ambush to tactical grid combat.';
  }
  if ((enemies as AmbushEncounterInput[]).some((e) => isBossAmbushEnemy(state, e))) {
    return 'A Boss-tier predator blocked the trail!';
  }
  const livingParty = getLivingPartyAdventurers(state, exp);
  const partyList = livingParty.length > 0 ? livingParty : Object.values(state.characters || {});
  const partyMaxHp = partyList.reduce((sum, ch) => sum + Math.max(0, Number(ch.maxHp || 0)), 0);
  const enemyTotalHp = (enemies as AmbushEncounterInput[]).reduce(
    (sum, e) => sum + Math.max(0, Number(e.hp ?? e.maxHp ?? 0)) * Math.max(1, Number(e.qty ?? 1)),
    0,
  );
  if (partyMaxHp > 0 && enemyTotalHp >= partyMaxHp * 0.65) {
    return 'Overwhelming hostile strength triggered full tactical combat!';
  }
  if (Number(exp.threat || 0) >= 75) {
    return `High Threat (${exp.threat}%) triggered a full-scale ambush!`;
  }
  return 'High-threat ambush requires tactical grid combat.';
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

function getActiveConditionCheckMod(ch: Character): { mod: number; notes: string[] } {
  const effMods = computeActiveEffectModifiers(ch.activeEffects);
  let mod = effMods.hitDelta;
  const notes: string[] = [];
  if (effMods.hitDelta !== 0) {
    notes.push(`Conditions ${effMods.hitDelta > 0 ? `+${effMods.hitDelta}` : effMods.hitDelta}`);
  }
  if (effMods.stunned) {
    mod -= 2;
    notes.push('Stun -2');
  }
  return { mod, notes };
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
  const weatherBonus = Math.trunc(Number(exp.weather?.checkMod || 0));
  const condCheck = getActiveConditionCheckMod(ch);
  const dc = Number(node.checkDc || 11 + floor);
  const roll = rollDiceServer({
    count: 1,
    sides: 20,
    modifier: statMod + navBonus + paceBonus + weatherBonus + condCheck.mod,
  });
  const tags: string[] = [];
  if (weatherBonus !== 0) {
    tags.push(`Weather ${weatherBonus > 0 ? `+${weatherBonus}` : `${weatherBonus}`}`);
  }
  if (condCheck.notes.length > 0) {
    tags.push(...condCheck.notes);
  }
  if (tags.length > 0) {
    roll.breakdown = `${roll.breakdown} (${tags.join(', ')})`;
  }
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
  const livingParty = getLivingPartyAdventurers(ctx.state, exp);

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

  const wasResolved = Boolean(targetNode.resolved);
  if (exp.activeSkirmish && exp.activeSkirmish.status !== 'active') {
    exp.activeSkirmish = null;
  }

  exp.previousNodeId = exp.currentNodeId;
  exp.currentNodeId = targetNode.id;
  exp.moveVotes = {};
  targetNode.visited = true;
  targetNode.revealed = true;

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

  pushTravelLog(
    exp,
    `${movedBy === 'dm' ? 'Party advanced' : 'Adventurers marched'} to ${targetNode.title} (Threat ${exp.threat}%).`,
    'info',
  );

  if (exp.activeRoadEvent?.status === 'resolved') {
    exp.activeRoadEvent = null;
  }

  let ambushSpecs: BeatEncounterSpec[] | null = null;
  if (!wasResolved && targetNode.kind === 'ambush') {
    ambushSpecs = targetNode.encounterSpecs?.length
      ? expandEncounterSpecs(targetNode.encounterSpecs)
      : drawRoadAmbushEnemies(ctx.state, floor);
  } else if (targetNode.kind !== 'origin' && targetNode.kind !== 'destination') {
    const paceMod = pace === 'cautious' ? -10 : pace === 'forced' ? 10 : 0;
    const weatherMod = Number(exp.weather?.ambushMod || 0);
    const edgeMod = edge?.danger === 'safe' ? -5 : edge?.danger === 'perilous' ? 8 : 0;
    const campMod = targetNode.kind === 'camp' ? -10 : 0;
    const roadChance =
      exp.threat >= 100
        ? 100
        : Math.max(0, Math.min(95, Math.round(exp.threat * 0.4) + paceMod + weatherMod + edgeMod + campMod));
    if (exp.threat >= 100 || (roadChance > 0 && crypto.randomInt(1, 101) <= roadChance)) {
      ambushSpecs = drawRoadAmbushEnemies(ctx.state, floor);
    }
  }

  let ambushTier: 'skirmish' | 'combat_beat' | undefined;
  let roadEventTriggered = false;
  if (ambushSpecs && ambushSpecs.length > 0) {
    ambushTier = evaluateAmbushTier(ctx.state, beat, targetNode, ambushSpecs);
    const enemyNames = ambushSpecs.map((e) => e.name).join(', ');
    if (ambushTier === 'skirmish') {
      const skirmishTitle = targetNode.kind === 'ambush' ? targetNode.title : `Road Ambush: ${targetNode.title}`;
      const intro = `Ambush! ${enemyNames} sprang upon the Adventurers at ${targetNode.title}!`;
      exp.activeSkirmish = buildSkirmishState(ctx.state, targetNode.id, skirmishTitle, ambushSpecs, floor, intro);
      pushTravelLog(exp, intro, 'combat');
      pushSystemToast(ctx, {
        title: 'TRAIL SKIRMISH!',
        message: intro,
        category: 'combat',
      });
    } else {
      const threatReason = describeHighThreatReason(ctx.state, exp, targetNode, ambushSpecs);
      exp.pendingHighThreatAmbush = {
        nodeId: targetNode.id,
        title: targetNode.kind === 'ambush' ? targetNode.title : `High-Threat Ambush: ${targetNode.title}`,
        enemies: ambushSpecs,
        threatReason,
        linkedCombatBeatId: null,
      };
      pushTravelLog(exp, threatReason, 'warning');
      pushSystemToast(ctx, {
        title: 'HIGH-THREAT AMBUSH DETECTED!',
        message: `${threatReason} DM may Launch Combat Beat, Downgrade to Skirmish, or Dismiss.`,
        category: 'warning',
      });
    }
  } else {
    if (targetNode.kind === 'crossroads') {
      targetNode.resolved = true;
    }
    if (
      targetNode.kind !== 'origin' &&
      targetNode.kind !== 'destination' &&
      !exp.activeRoadEvent &&
      crypto.randomInt(1, 101) <= 35
    ) {
      const roadEvent = pickRoadEventForLeg(
        exp.biome,
        floor,
        targetNode.id,
        exp.seenRoadEventIds || [],
      );
      if (roadEvent) {
        exp.activeRoadEvent = roadEvent;
        exp.seenRoadEventIds = [...(exp.seenRoadEventIds || []), roadEvent.templateId];
        roadEventTriggered = true;
        pushTravelLog(exp, `Roadside Event: ${roadEvent.title} — ${roadEvent.description}`, 'warning');
        pushSystemToast(ctx, {
          title: `ROADSIDE EVENT: ${roadEvent.title.toUpperCase()}`,
          message: roadEvent.description,
          category: 'warning',
        });
      }
    }
    if (!roadEventTriggered) {
      const arrivalDesc =
        (targetNode.description && targetNode.description.trim()) ||
        `Adventurers arrived at ${targetNode.title}.`;
      pushSystemToast(ctx, {
        title: targetNode.title.toUpperCase(),
        message: arrivalDesc,
        category:
          targetNode.kind === 'destination' || targetNode.kind === 'chest'
            ? 'loot'
            : targetNode.kind === 'hazard'
              ? 'warning'
              : 'info',
      });
    }
  }

  commitState(ctx);
  return {
    ok: true,
    traveled: true,
    movedBy,
    threatDelta,
    scoutRevealedIds,
    roadEventTriggered,
    ...(ambushTier ? { ambushTriggered: true, ambushTier } : { ambushTriggered: false }),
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
  const { ch, error } = resolveActorCharacter(ctx, payload, 'vote on travel');
  if (error || !ch) return error!;
  const partyGuard = ensureInDesignatedParty(ctx.state, exp, ch, ctx.role);
  if (partyGuard) return partyGuard;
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

  const living = getLivingPartyAdventurers(ctx.state, exp);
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
  const targetNode = (exp.nodes || []).find((n) => n.id === String(payload.targetNodeId || ''));
  if (!targetNode) return { status: 404, error: 'Target waypoint not found.' };
  if (targetNode.id === exp.currentNodeId) {
    return { status: 400, error: 'The party is already at that waypoint.' };
  }

  if (ctx.role !== 'dm') {
    if (!findConnectingEdge(exp, exp.currentNodeId, targetNode.id)) {
      return { status: 400, error: 'Adventurers can only travel to adjacent waypoints.' };
    }
    const living = getLivingPartyAdventurers(ctx.state, exp);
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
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
    node.resolution = {
      outcome: 'success',
      headline: 'Landmark Discovered',
      summary: `${ch.name} deciphered ${node.title}.`,
      actorName: ch.name,
      stat: statKey,
      dc,
      rollTotal: roll.total,
      rollDie: roll.rolls?.[0],
      rollFormula: roll.formula,
      rollBreakdown: roll.breakdown,
      rewards: rewards.map((r) => (/^\d+G$/.test(r) ? `+${r}` : r)),
    };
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
    node.resolution = {
      outcome: 'failure',
      headline: 'Inspection Failed',
      summary: `${ch.name} failed to decipher ${node.title}.`,
      actorName: ch.name,
      stat: statKey,
      dc,
      rollTotal: roll.total,
      rollDie: roll.rolls?.[0],
      rollFormula: roll.formula,
      rollBreakdown: roll.breakdown,
      rewards: ['+5 Threat'],
    };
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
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
    node.resolution = {
      outcome: 'success',
      headline: 'Hazard Cleared',
      summary: `${ch.name} navigated ${node.title} cleanly (${roll.total} vs DC ${dc}).`,
      actorName: ch.name,
      stat: statKey,
      dc,
      rollTotal: roll.total,
      rollDie: roll.rolls?.[0],
      rollFormula: roll.formula,
      rollBreakdown: roll.breakdown,
    };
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
    node.resolution = {
      outcome: 'failure',
      headline: 'Hazard Triggered',
      summary: `${ch.name} stumbled crossing ${node.title}.`,
      actorName: ch.name,
      stat: statKey,
      dc,
      rollTotal: roll.total,
      rollDie: roll.rolls?.[0],
      rollFormula: roll.formula,
      rollBreakdown: roll.breakdown,
      rewards: [`-${damageTaken} HP`, '+8 Threat'],
    };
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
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
  node.resolution = {
    outcome: 'success',
    headline: 'Camp Rest Complete',
    summary: `Adventurers rested at ${node.title} (Threat now ${exp.threat}%).`,
    rewards: ['+50% HP/MP', 'Debuffs Cleared', '-15 Threat'],
  };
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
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
    recipients = getLivingPartyAdventurers(ctx.state, exp);
    if (recipients.length === 0) recipients = Object.values(ctx.state.characters || {});
  }
  if (recipients.length === 0) return { status: 404, error: 'No Adventurers found to receive loot.' };

  node.resolved = true;
  const chestLootSummary = payoutExplorationNodeChest(ctx, beat, node, recipients);
  node.resolution = {
    outcome: 'success',
    headline: 'Trail Cache Opened',
    summary: `${chestLootSummary.openerName} opened ${chestLootSummary.chestName}.`,
    actorName: chestLootSummary.openerName,
    rewards: [
      `+${chestLootSummary.goldGained}G`,
      ...chestLootSummary.items.map((i) => i.name),
    ],
  };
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;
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
  const lockErr = getAmbushLockoutError(ctx.state, exp);
  if (lockErr) return lockErr;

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
  grantBeatCompletionUnlocks(ctx, beat);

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

function resolveSkirmishTargetEnemy(
  skirmish: ExplorationSkirmishState,
  targetEnemyId?: string,
): ExplorationSkirmishEnemy | undefined {
  return (
    (targetEnemyId ? skirmish.enemies.find((e) => e.id === targetEnemyId && Number(e.hp || 0) > 0) : undefined) ||
    skirmish.enemies.find((e) => Number(e.hp || 0) > 0)
  );
}

function executeSkirmishAttack(
  ctx: ActionRequestContext,
  skirmish: ExplorationSkirmishState,
  ch: Character,
  choice: ExplorationSkirmishChoice,
  logs: string[],
): void {
  const target = resolveSkirmishTargetEnemy(skirmish, choice.targetEnemyId);
  if (!target) return;

  const totals = getEquippedTotals(ch);
  const { isRanged } = getWeaponAttackInfo(ch);
  const pMods = computePassiveModifiers(ch);
  const hitStatKey = isRanged && ch.stats?.PER !== undefined ? 'PER' : 'STR';
  const statMod = computeStatModifier(Number(ch.stats?.[hitStatKey] ?? 10), ctx.state.mechanics, ch);
  const hitBonus =
    statMod + totals.attackBonus + pMods.bonusAttackHit + (isRanged ? pMods.bonusRangedHit : pMods.bonusMeleeHit);
  const hitRoll = rollDiceServer({ count: 1, sides: 20, modifier: hitBonus });
  const baseCrit = Math.max(2, Number(ctx.state.mechanics?.critThreshold || 20));
  const critThreshold = pMods.critThreshold !== null ? Math.min(baseCrit, pMods.critThreshold) : baseCrit;
  const isCrit = hitRoll.rolls[0] >= critThreshold;
  const isFumble = hitRoll.rolls[0] === 1;

  if (!isCrit && (isFumble || hitRoll.total < Number(target.ac || 10))) {
    logs.push(`${ch.name} swung at ${target.name} and missed (${hitRoll.total} vs AC ${target.ac}).`);
    return;
  }

  const dmgFormula = totals.mainWeapon?.damageDice || '1d6';
  const dmgRoll = rollDiceServer({ formula: dmgFormula });
  const passiveDmg =
    pMods.bonusWeaponDamage +
    (isRanged ? pMods.bonusRangedDamage : pMods.bonusMeleeDamage) +
    (isCrit ? pMods.bonusCritDamage : 0);
  const rawTotal = dmgRoll.total + passiveDmg;
  const critMult = isCrit ? Math.max(Number(ctx.state.mechanics?.critMultiplier || 2), pMods.critMultiplier || 0) : 1;
  const effDr = pMods.ignoreAllEnemyDr ? 0 : Math.max(0, Number(target.dr || 0) - pMods.ignoreEnemyDr);
  let finalDmg = Math.max(1, Math.round(rawTotal * critMult) + statMod - effDr);
  try {
    const scope = buildCharacterVarScope(ch, ctx.state.mechanics, {
      RAW_DMG: rawTotal,
      STAT_MOD: statMod,
      TARGET_DR: effDr,
      TARGET_AC: Number(target.ac || 10),
      CRIT_MULT: critMult,
    });
    finalDmg = Math.max(1, Math.round(evaluateFormula(ctx.state.mechanics.damageFormula, scope)));
  } catch {
    // Keep default calculated damage if custom formula cannot be evaluated
  }

  target.hp = Math.max(0, Number(target.hp || 0) - finalDmg);
  logs.push(
    `${ch.name} ${isCrit ? 'CRIT ' : 'hit '}${target.name} for ${finalDmg} damage (${target.hp}/${target.maxHp} HP)${target.hp === 0 ? ' [DEFEATED!]' : ''}.`,
  );
}

function executeSkirmishSpell(
  ctx: ActionRequestContext,
  skirmish: ExplorationSkirmishState,
  ch: Character,
  choice: ExplorationSkirmishChoice,
  livingParty: Character[],
  defendingIds: Set<string>,
  logs: string[],
): void {
  const rawSp =
    (ch.spells || []).find((s) => s.id === choice.spellId) ||
    (ctx.state.grimoire || []).find((g) => g.id === choice.spellId);
  if (!rawSp) {
    defendingIds.add(ch.id);
    logs.push(`${ch.name}'s spell fizzled and they braced to defend.`);
    return;
  }

  const sp = scaleSpellForLevel(rawSp, ch.level);
  const pMods = computePassiveModifiers(ch);
  const cost = pMods.zeroCostAllSpells
    ? 0
    : computeEffectiveSpellMpCost(Number(sp.mpCost || 0), pMods.spellMpDiscount, ctx.state.mechanics?.activeLaws);
  if (Number(ch.mp || 0) < cost) {
    defendingIds.add(ch.id);
    logs.push(`${ch.name} lacked Mana for ${sp.name} and braced to defend.`);
    return;
  }

  ch.mp = Math.max(0, Number(ch.mp || 0) - cost);
  const intMod = computeStatModifier(Number(ch.stats?.INT ?? 10), ctx.state.mechanics, ch);
  const hasDamageDice = Boolean(sp.damageDice && sp.damageDice.trim() !== '0');
  let acted = false;

  if (hasDamageDice) {
    acted = true;
    const isAoE = Boolean(sp.attackArea && sp.attackArea !== 'single');
    if (isAoE) {
      const dmgRoll = rollDiceServer({ formula: sp.damageDice });
      const rawAoE = Math.max(1, Math.round((dmgRoll.total + intMod + pMods.bonusSpellPower) * 0.75));
      const livingEnemies = skirmish.enemies.filter((e) => Number(e.hp || 0) > 0);
      for (const enemy of livingEnemies) {
        const effDr = pMods.ignoreAllEnemyDr ? 0 : Math.max(0, Number(enemy.dr || 0) - pMods.ignoreEnemyDr);
        const finalDmg = Math.max(1, rawAoE - effDr);
        enemy.hp = Math.max(0, Number(enemy.hp || 0) - finalDmg);
      }
      logs.push(`${ch.name} cast ${sp.name} (AoE 75%) across ${livingEnemies.length} foe(s) for ~${rawAoE} ${sp.element} damage.`);
    } else {
      const target = resolveSkirmishTargetEnemy(skirmish, choice.targetEnemyId);
      if (target) {
        const hitRoll = rollDiceServer({
          count: 1,
          sides: 20,
          modifier: intMod + pMods.bonusAttackHit + pMods.bonusSpellHit,
        });
        const baseCrit = Math.max(2, Number(ctx.state.mechanics?.critThreshold || 20));
        const critThreshold = pMods.critThreshold !== null ? Math.min(baseCrit, pMods.critThreshold) : baseCrit;
        const isCrit = hitRoll.rolls[0] >= critThreshold;
        const isFumble = hitRoll.rolls[0] === 1;
        if (!isCrit && (isFumble || hitRoll.total < Number(target.ac || 10))) {
          logs.push(`${ch.name} cast ${sp.name} at ${target.name} and missed (${hitRoll.total} vs AC ${target.ac}).`);
        } else {
          const dmgRoll = rollDiceServer({ formula: sp.damageDice });
          const effDr = pMods.ignoreAllEnemyDr ? 0 : Math.max(0, Number(target.dr || 0) - pMods.ignoreEnemyDr);
          const critMult = isCrit ? Math.max(Number(ctx.state.mechanics?.critMultiplier || 2), pMods.critMultiplier || 0) : 1;
          const finalDmg = Math.max(1, Math.round((dmgRoll.total + pMods.bonusSpellPower) * critMult) + intMod - effDr);
          target.hp = Math.max(0, Number(target.hp || 0) - finalDmg);
          logs.push(
            `${ch.name} cast ${sp.name} on ${target.name} for ${finalDmg} ${sp.element} damage (${target.hp}/${target.maxHp} HP)${target.hp === 0 ? ' [DEFEATED!]' : ''}.`,
          );
        }
      }
    }
  }

  if (sp.healFormula) {
    acted = true;
    const healRoll = rollDiceServer({ formula: sp.healFormula });
    const healAmt = Math.max(1, healRoll.total);
    if (sp.effectSpec?.target === 'all_allies') {
      for (const ally of livingParty) {
        ally.hp = Math.min(ally.maxHp, Number(ally.hp || 0) + healAmt);
        syncCharacterDerived(ctx, ally.id);
      }
      logs.push(`${ch.name} cast ${sp.name}, healing the party for +${healAmt} HP.`);
    } else {
      const targetChar =
        (choice.targetCharacterId ? ctx.state.characters?.[choice.targetCharacterId] : undefined) || ch;
      if (Number(targetChar.hp || 0) > 0) {
        targetChar.hp = Math.min(targetChar.maxHp, Number(targetChar.hp || 0) + healAmt);
        syncCharacterDerived(ctx, targetChar.id);
      }
      logs.push(`${ch.name} cast ${sp.name} on ${targetChar.name} (+${healAmt} HP).`);
    }
  }

  if (sp.effectSpec && sp.effectSpec.kind && UNIT_EFFECT_META[sp.effectSpec.kind] && sp.effectSpec.target !== 'enemy') {
    acted = true;
    if (sp.effectSpec.target === 'all_allies') {
      for (const ally of livingParty) {
        applyUnitEffect(ally, sp.effectSpec, sp.name, ch.id);
        recalculateCharacterAcAndDr(ctx.state, ally);
        syncCharacterDerived(ctx, ally.id);
      }
      logs.push(`${ch.name} blessed the party with ${sp.name}.`);
    } else {
      const targetChar =
        (choice.targetCharacterId ? ctx.state.characters?.[choice.targetCharacterId] : undefined) || ch;
      applyUnitEffect(targetChar, sp.effectSpec, sp.name, ch.id);
      recalculateCharacterAcAndDr(ctx.state, targetChar);
      syncCharacterDerived(ctx, targetChar.id);
      logs.push(`${ch.name} buffed ${targetChar.name} with ${sp.name}.`);
    }
  }

  if (!acted) {
    defendingIds.add(ch.id);
    logs.push(`${ch.name} channeled ${sp.name} defensively.`);
  }
  syncCharacterDerived(ctx, ch.id);
}

function applySkirmishEnemyStrike(
  ctx: ActionRequestContext,
  enemy: ExplorationSkirmishEnemy,
  target: Character,
  defendingIds: Set<string>,
  isPartingStrike: boolean,
  hasRearguard: boolean,
  logs: string[],
): void {
  const atkRoll = rollDiceServer({ count: 1, sides: 20, modifier: Number(enemy.attackBonus || 0) });
  const isCrit = atkRoll.rolls[0] === 20;
  const isFumble = atkRoll.rolls[0] === 1;
  if (!isCrit && (isFumble || atkRoll.total < Number(target.ac || 10))) {
    logs.push(`${enemy.name} lunged at ${target.name} and missed (${atkRoll.total} vs AC ${target.ac}).`);
    return;
  }

  const dmgRoll = rollDiceServer({ formula: enemy.damageDice || '1d6+2' });
  const isDefending = defendingIds.has(target.id);
  const rawDmg = isPartingStrike
    ? Math.max(1, Math.ceil(dmgRoll.total * 0.6))
    : isCrit
      ? dmgRoll.total * 2
      : dmgRoll.total;
  const halveAfterDr = isPartingStrike ? hasRearguard || isDefending : isDefending;

  if (isDefending) {
    target.dr = Number(target.dr || 0) + 3;
  }
  const hitRes = applyIncomingDamageToCharacter(ctx, target, rawDmg, {
    damageType: 'Physical',
    isCrit,
    halveAfterDr,
  });
  if (isDefending) {
    recalculateCharacterAcAndDr(ctx.state, target);
    syncCharacterDerived(ctx, target.id);
  }
  logs.push(
    hitRes.evaded
      ? `${target.name} evaded ${enemy.name}'s ${isPartingStrike ? 'parting ' : ''}strike!`
      : `${enemy.name}'s ${isPartingStrike ? 'parting ' : ''}strike hit ${target.name} for ${hitRes.dmgTaken} dmg (HP: ${target.hp}/${target.maxHp}).`,
  );
}

function handleSkirmishPartyDefeat(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  skirmish: ExplorationSkirmishState,
  roundLogs: string[],
): ActionResult {
  const partyAll = getPartyAdventurers(ctx.state, true, exp);
  let totalGoldLost = 0;
  for (const ch of partyAll) {
    if (Number(ch.hp || 0) <= 0) ch.hp = 1;
    ch.currency = ch.currency || { gold: 0, manaStones: 0 };
    const curGold = Math.max(0, Number(ch.currency.gold || 0));
    const toll = curGold > 0 ? Math.max(1, Math.floor(curGold * 0.1)) : 0;
    ch.currency.gold = Math.max(0, curGold - toll);
    totalGoldLost += toll;
    recalculateCharacterAcAndDr(ctx.state, ch);
    syncCharacterDerived(ctx, ch.id);
    logPlayerHistory(
      ctx.state,
      ch.id,
      'combat',
      `Overwhelmed in skirmish "${skirmish.title}"; retreated at 1 HP (-${toll}G toll).`,
    );
  }

  const originId = (exp.nodes || []).find((n) => n.kind === 'origin')?.id || exp.nodes?.[0]?.id || exp.currentNodeId;
  exp.currentNodeId = exp.previousNodeId || originId;
  const defeatedMsg = `Adventurers were overwhelmed in ${skirmish.title}, rallied at 1 HP back at the previous waypoint (-${totalGoldLost}G total toll).`;
  const finalSkirmish: ExplorationSkirmishState = {
    ...skirmish,
    status: 'defeated',
    partyChoices: {},
    log: [...roundLogs, defeatedMsg, ...(skirmish.log || [])].slice(0, 40),
  };
  exp.activeSkirmish = null;
  pushTravelLog(exp, defeatedMsg, 'warning');
  pushSystemToast(ctx, {
    title: 'SKIRMISH DEFEAT — RETREATED',
    message: defeatedMsg,
    category: 'warning',
  });
  recordChronicleEvent(ctx.state, {
    floor: beat.floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'combat',
    actor: 'The Party',
    target: skirmish.title,
    summary: defeatedMsg,
  });

  commitState(ctx);
  return {
    ok: true,
    skirmish: finalSkirmish,
    goldLost: totalGoldLost,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function resolveSkirmishRound(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  const skirmish = exp.activeSkirmish;
  if (!skirmish || skirmish.status !== 'active') {
    return { status: 400, error: 'There is no active skirmish to resolve.' };
  }

  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const livingParty = getLivingPartyAdventurers(ctx.state, exp);
  if (livingParty.length === 0) {
    return handleSkirmishPartyDefeat(ctx, beat, exp, skirmish, ['No living Adventurers remained standing.']);
  }

  const roundLogs: string[] = [];
  const hasRearguard = getLivingRoleHolders(ctx.state, exp, 'rearguard').length > 0;
  const runVotes = livingParty.filter((ch) => skirmish.partyChoices?.[ch.id]?.action === 'run').length;

  // Strict majority 'run' vote attempts escape before enemy counterattacks
  if (runVotes > livingParty.length / 2) {
    const avgAgiMod = Math.round(
      livingParty.reduce(
        (sum, ch) => sum + computeStatModifier(Number(ch.stats?.AGI ?? ch.stats?.DEX ?? 10), ctx.state.mechanics, ch),
        0,
      ) / livingParty.length,
    );
    const rearguardBonus = hasRearguard ? 2 : 0;
    const dc = 10 + floor;
    const fleeRoll = rollDiceServer({ count: 1, sides: 20, modifier: avgAgiMod + rearguardBonus });
    if (fleeRoll.total >= dc) {
      const originId =
        (exp.nodes || []).find((n) => n.kind === 'origin')?.id || exp.nodes?.[0]?.id || exp.currentNodeId;
      exp.currentNodeId = exp.previousNodeId || originId;
      exp.threat = Math.min(100, Number(exp.threat || 0) + 10);
      const fleeMsg = `Party escaped ${skirmish.title} (${fleeRoll.total} vs DC ${dc}) back to previous waypoint (+10 Threat).`;
      roundLogs.push(fleeMsg);
      const finalSkirmish: ExplorationSkirmishState = {
        ...skirmish,
        status: 'fled',
        partyChoices: {},
        log: [...roundLogs, ...(skirmish.log || [])].slice(0, 40),
      };
      exp.activeSkirmish = null;
      pushTravelLog(exp, fleeMsg, 'warning');
      pushSystemToast(ctx, {
        title: 'ESCAPED SKIRMISH',
        message: fleeMsg,
        category: 'warning',
      });
      commitState(ctx);
      return {
        ok: true,
        fled: true,
        fleeRoll,
        dc,
        skirmish: finalSkirmish,
        ...formatExplorationPayload(beat, exp, ctx.role),
      };
    }

    roundLogs.push(
      `Retreat failed (${fleeRoll.total} vs DC ${dc})! Surviving foes unleashed parting strikes!`,
    );
    const defendingOnFlee = new Set<string>();
    for (const enemy of skirmish.enemies) {
      if (Number(enemy.hp || 0) <= 0) continue;
      const aliveTargets = getLivingPartyAdventurers(ctx.state, exp);
      if (aliveTargets.length === 0) break;
      const target = aliveTargets[crypto.randomInt(0, aliveTargets.length)];
      applySkirmishEnemyStrike(ctx, enemy, target, defendingOnFlee, true, hasRearguard, roundLogs);
    }
    if (getLivingPartyAdventurers(ctx.state, exp).length === 0) {
      return handleSkirmishPartyDefeat(ctx, beat, exp, skirmish, roundLogs);
    }
    skirmish.round = Number(skirmish.round || 1) + 1;
    skirmish.partyChoices = {};
    skirmish.log = [...roundLogs, ...(skirmish.log || [])].slice(0, 40);
    pushTravelLog(exp, `Party failed to flee ${skirmish.title}; skirmish enters Round ${skirmish.round}.`, 'warning');
    commitState(ctx);
    return {
      ok: true,
      fled: false,
      fleeRoll,
      dc,
      skirmish,
      ...formatExplorationPayload(beat, exp, ctx.role),
    };
  }

  // Standard Skirmish Round: Adventurer actions (AFK/unpicked default to 'defend')
  const defendingIds = new Set<string>();
  for (const ch of livingParty) {
    const choice: ExplorationSkirmishChoice = skirmish.partyChoices?.[ch.id] || { action: 'defend' };
    if (choice.action === 'attack') {
      executeSkirmishAttack(ctx, skirmish, ch, choice, roundLogs);
    } else if (choice.action === 'spell') {
      executeSkirmishSpell(ctx, skirmish, ch, choice, livingParty, defendingIds, roundLogs);
    } else {
      defendingIds.add(ch.id);
      roundLogs.push(`${ch.name} took a defensive stance (+3 DR, half damage this round).`);
    }
  }

  // Check if all enemies are defeated
  if (skirmish.enemies.every((e) => Number(e.hp || 0) <= 0)) {
    const totalXp = skirmish.enemies.reduce((sum, e) => sum + Math.max(0, Number(e.xpValue || 0)), 0);
    const totalGold = skirmish.enemies.reduce((sum, e) => sum + Math.max(0, Number(e.goldValue || 0)), 0);
    const recipients = getLivingPartyAdventurers(ctx.state, exp);
    const rewardTargets = recipients.length > 0 ? recipients : livingParty;
    const perCharXp = Math.max(1, Math.ceil(totalXp / Math.max(1, rewardTargets.length)));
    const perCharGold = Math.max(1, Math.ceil(totalGold / Math.max(1, rewardTargets.length)));
    for (const ch of rewardTargets) {
      grantXpToCharacter(ctx.state, ch, perCharXp);
      ch.currency = ch.currency || { gold: 0, manaStones: 0 };
      const finalGold = applyGoldBonus(ch, perCharGold, false);
      ch.currency.gold = Number(ch.currency.gold || 0) + finalGold;
      syncCharacterDerived(ctx, ch.id);
      logPlayerHistory(
        ctx.state,
        ch.id,
        'combat',
        `Skirmish victory (${skirmish.title}): +${perCharXp} XP, +${finalGold}G`,
      );
    }

    exp.threat = Math.max(0, Number(exp.threat || 0) - 10);
    const node = (exp.nodes || []).find((n) => n.id === skirmish.nodeId);
    if (node && (node.kind === 'ambush' || node.kind === 'crossroads')) node.resolved = true;

    const victoryMsg = `Skirmish victory at ${node?.title || skirmish.title}! Earned +${perCharXp} XP & +${perCharGold}G each (-10 Threat).`;
    const finalSkirmish: ExplorationSkirmishState = {
      ...skirmish,
      status: 'victory',
      partyChoices: {},
      log: [...roundLogs, victoryMsg, ...(skirmish.log || [])].slice(0, 40),
    };
    exp.activeSkirmish = null;
    pushTravelLog(exp, victoryMsg, 'loot');
    pushSystemToast(ctx, {
      title: 'SKIRMISH VICTORY!',
      message: victoryMsg,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'combat',
      actor: 'The Party',
      target: skirmish.title,
      summary: victoryMsg,
    });

    commitState(ctx);
    return {
      ok: true,
      skirmish: finalSkirmish,
      xpAwarded: perCharXp,
      goldAwarded: perCharGold,
      ...(node ? { node: sanitizeNodeForRole(node, ctx.role) } : {}),
      ...formatExplorationPayload(beat, exp, ctx.role),
    };
  }

  // Surviving enemies counterattack 1 random living Adventurer each
  for (const enemy of skirmish.enemies) {
    if (Number(enemy.hp || 0) <= 0) continue;
    const aliveTargets = getLivingPartyAdventurers(ctx.state, exp);
    if (aliveTargets.length === 0) break;
    const target = aliveTargets[crypto.randomInt(0, aliveTargets.length)];
    applySkirmishEnemyStrike(ctx, enemy, target, defendingIds, false, hasRearguard, roundLogs);
  }

  if (getLivingPartyAdventurers(ctx.state, exp).length === 0) {
    return handleSkirmishPartyDefeat(ctx, beat, exp, skirmish, roundLogs);
  }

  skirmish.round = Number(skirmish.round || 1) + 1;
  skirmish.partyChoices = {};
  skirmish.log = [...roundLogs, ...(skirmish.log || [])].slice(0, 40);
  pushTravelLog(
    exp,
    `Skirmish Round ${skirmish.round - 1} resolved (${skirmish.enemies.filter((e) => e.hp > 0).length} hostiles left).`,
    'combat',
  );
  commitState(ctx);
  return {
    ok: true,
    skirmish,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleSkirmishChoose(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  const skirmish = exp.activeSkirmish;
  if (!skirmish || skirmish.status !== 'active') {
    return { status: 400, error: 'There is no active skirmish.' };
  }
  const { ch, error } = resolveActorCharacter(ctx, payload, 'act in this skirmish');
  if (error || !ch) return error!;
  const partyGuard = ensureInDesignatedParty(ctx.state, exp, ch, ctx.role);
  if (partyGuard) return partyGuard;

  const action = String(payload.action || '') as ExplorationSkirmishChoice['action'];
  if (!['attack', 'spell', 'defend', 'run'].includes(action)) {
    return { status: 400, error: 'Invalid skirmish action. Use "attack", "spell", "defend", or "run".' };
  }

  if (action === 'spell') {
    const spellId = payload.spellId ? String(payload.spellId) : '';
    const rawSp =
      (ch.spells || []).find((s) => s.id === spellId) ||
      (ctx.state.grimoire || []).find((g) => g.id === spellId);
    if (!rawSp) return { status: 404, error: 'Selected spell not found.' };
    const sp = scaleSpellForLevel(rawSp, ch.level);
    const pMods = computePassiveModifiers(ch);
    const cost = pMods.zeroCostAllSpells
      ? 0
      : computeEffectiveSpellMpCost(Number(sp.mpCost || 0), pMods.spellMpDiscount, ctx.state.mechanics?.activeLaws);
    if (Number(ch.mp || 0) < cost) {
      return { status: 400, error: `Not enough Mana for ${sp.name} (needs ${cost}).` };
    }
  }

  skirmish.partyChoices = skirmish.partyChoices || {};
  skirmish.partyChoices[ch.id] = {
    action,
    ...(payload.spellId ? { spellId: String(payload.spellId) } : {}),
    ...(payload.targetEnemyId ? { targetEnemyId: String(payload.targetEnemyId) } : {}),
    ...(payload.targetCharacterId ? { targetCharacterId: String(payload.targetCharacterId) } : {}),
  };

  const living = getLivingPartyAdventurers(ctx.state, exp);
  if (living.length > 0 && living.every((c) => Boolean(skirmish.partyChoices[c.id]))) {
    return { ...resolveSkirmishRound(ctx, beat, exp), autoResolved: true };
  }

  commitState(ctx);
  return {
    ok: true,
    autoResolved: false,
    skirmish,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleSkirmishResolveRound(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can force-resolve a skirmish round.' };
  }
  return resolveSkirmishRound(ctx, beat, exp);
}

interface LinkedEnemySpawnInput {
  spec: BeatEncounterSpec;
  currentHp?: number;
}

function createLinkedCombatBeatFromExploration(
  ctx: ActionRequestContext,
  expBeat: StoryBeat,
  exp: ExplorationBeatState,
  node: ExplorationNode | undefined,
  title: string,
  enemyInputs: LinkedEnemySpawnInput[],
  sourceLabel: string,
): ActionResult {
  const floor = Math.max(1, Math.trunc(Number(expBeat.floor || 1)));
  const biome = exp.biome || expBeat.arena?.biome || 'forest';
  const themed = generateThemedStoryBeat(floor, biome);
  const combatArena = createDefaultBeatArena(20, 20, ctx.state.characters);
  combatArena.biome = biome;
  const occ = new Set(combatArena.tokens.map((t) => `${t.x},${t.y}`));
  const genTerrain = generateArenaTerrainFromPrompt(`${title} ${themed.terrainPrompt}`, 20, 20, biome, occ);
  combatArena.terrain = genTerrain.terrain;

  const encounters: BeatEncounterSpec[] = enemyInputs.map((item) => ({
    ...item.spec,
    floor: item.spec.floor || floor,
  }));

  const combatBeatId = `beat-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`;
  const combatBeat: StoryBeat = {
    id: combatBeatId,
    order: (ctx.state.storyBeats?.length || 0) + 1,
    floor,
    beatType: 'combat',
    returnToBeatId: expBeat.id,
    title: `${floor}F • ${title}`.slice(0, 80),
    narration: `${sourceLabel} along "${expBeat.title}" — Adventurers engage on the tactical grid!`,
    dmSecret: themed.dmSecret,
    presented: true,
    status: 'active',
    xpReward: Math.max(80, themed.xpReward),
    maxRounds: DEFAULT_COMBAT_MAX_ROUNDS,
    aiDmEnabled: Boolean(expBeat.aiDmEnabled),
    arena: combatArena,
    encounters,
    treasures: [],
  };

  const startX = Math.max(1, Math.floor(combatArena.cols / 2) - Math.floor(enemyInputs.length));
  for (let idx = 0; idx < enemyInputs.length; idx++) {
    const { spec, currentHp } = enemyInputs[idx];
    const spawnRes = spawnMonsterAction({ ...ctx, role: 'dm' }, { ...spec, floor: spec.floor || floor });
    const spawnedMon = spawnRes.monster as Monster | undefined;
    if (!spawnedMon) continue;
    const finalHp =
      currentHp !== undefined
        ? Math.max(1, Math.min(Number(spawnedMon.maxHp ?? spec.maxHp), Math.round(currentHp)))
        : Number(spawnedMon.hp ?? spawnedMon.maxHp ?? spec.maxHp);
    spawnedMon.hp = finalHp;
    const mx =
      spec.startX !== undefined && spec.startX !== '' && spec.startX !== null
        ? Math.max(0, Math.min(combatArena.cols - 1, Math.trunc(Number(spec.startX)) - 1))
        : Math.min(combatArena.cols - 1, startX + idx * 2);
    const my =
      spec.startY !== undefined && spec.startY !== '' && spec.startY !== null
        ? Math.max(0, Math.min(combatArena.rows - 1, Math.trunc(Number(spec.startY)) - 1))
        : 3;
    combatArena.tokens.push({
      id: spawnedMon.id,
      name: spawnedMon.name,
      type: 'monster',
      x: mx,
      y: my,
      color: '#ef4444',
      hp: finalHp,
      maxHp: spawnedMon.maxHp,
      hiddenFromPlayers: Boolean(spawnedMon.hiddenFromPlayers),
      label: spawnedMon.name.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2) || 'MN',
      ...(spawnedMon.iconId ? { iconId: spawnedMon.iconId } : {}),
    });
    syncMonsterDerived(ctx, spawnedMon.id);
  }

  ctx.state.storyBeats = ctx.state.storyBeats || [];
  ctx.state.storyBeats.push(combatBeat);
  syncCombatToBeat(ctx.state, combatBeat.id, { forceRebuild: true });

  // Apply Rearguard +3 initiative bonus to living party combatants when a Rearguard is stationed
  const hasRearguard = getLivingRoleHolders(ctx.state, exp, 'rearguard').length > 0;
  if (hasRearguard) {
    for (const c of ctx.state.combat.combatants || []) {
      if (c.type === 'player' && Number(c.hp || 0) > 0) {
        c.initMod = Number(c.initMod || 0) + 3;
        c.initiative = Number(c.initiative || 0) + 3;
      }
    }
    ctx.state.combat.combatants.sort((a, b) => compareCombatantsByInitiative(ctx.state, a, b));
    ctx.state.combat.turnIndex = 0;
    saveCombatSnapshotToBeat(ctx.state, combatBeat.id);
  }

  if (node) node.linkedCombatBeatId = combatBeat.id;
  expBeat.presented = false;
  combatBeat.presented = true;
  exp.activeSkirmish = null;
  exp.pendingHighThreatAmbush = null;

  pushTravelLog(exp, `${sourceLabel}: transitioned to Combat Beat "${combatBeat.title}".`, 'combat');
  pushSystemToast(ctx, {
    title: 'AMBUSH COMBAT LAUNCHED!',
    message: `"${combatBeat.title}" is now active!${hasRearguard ? ' (Rearguard +3 Initiative!)' : ''}`,
    category: 'combat',
  });
  recordChronicleEvent(ctx.state, {
    floor,
    beatId: combatBeat.id,
    beatTitle: combatBeat.title,
    category: 'combat',
    actor: 'Dungeon Master',
    summary: `Launched Combat Beat "${combatBeat.title}" from Exploration "${expBeat.title}".`,
  });

  commitState(ctx);
  return {
    ok: true,
    combatBeat,
    explorationBeat: expBeat,
    ...formatExplorationPayload(expBeat, exp, ctx.role),
  };
}

function handleSkirmishEscalate(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can escalate a skirmish to a Combat Beat.' };
  }
  const skirmish = exp.activeSkirmish;
  if (!skirmish || skirmish.status !== 'active') {
    return { status: 400, error: 'There is no active skirmish to escalate.' };
  }
  const survivors = skirmish.enemies.filter((e) => Number(e.hp || 0) > 0);
  if (survivors.length === 0) {
    return { status: 400, error: 'No surviving skirmish enemies remain to escalate.' };
  }

  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const node =
    (exp.nodes || []).find((n) => n.id === skirmish.nodeId) ||
    (exp.nodes || []).find((n) => n.id === exp.currentNodeId);
  const enemyInputs: LinkedEnemySpawnInput[] = survivors.map((e) => ({
    currentHp: Number(e.hp),
    spec: {
      name: e.name,
      floor,
      maxHp: Number(e.maxHp || e.hp),
      ac: Number(e.ac || 12),
      dr: Number(e.dr || 0),
      attackFormula: `1d20${e.attackBonus >= 0 ? `+${e.attackBonus}` : e.attackBonus}`,
      damageFormula: e.damageDice || '1d6+2',
      ...(e.iconId ? { iconId: e.iconId } : {}),
    },
  }));

  return createLinkedCombatBeatFromExploration(
    ctx,
    beat,
    exp,
    node,
    skirmish.title,
    enemyInputs,
    'Skirmish escalated',
  );
}

function handleLaunchAmbushBeat(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can launch an ambush Combat Beat.' };
  }
  const pending = exp.pendingHighThreatAmbush;
  if (!pending) {
    return { status: 400, error: 'There is no pending high-threat ambush to launch.' };
  }
  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const node =
    (exp.nodes || []).find((n) => n.id === pending.nodeId) ||
    (exp.nodes || []).find((n) => n.id === exp.currentNodeId);
  const expanded = expandEncounterSpecs(pending.enemies?.length ? pending.enemies : drawRoadAmbushEnemies(ctx.state, floor));
  const enemyInputs: LinkedEnemySpawnInput[] = expanded.map((spec) => {
    const ext = spec as AmbushEncounterInput;
    return {
      spec,
      ...(ext.hp !== undefined ? { currentHp: Number(ext.hp) } : {}),
    };
  });

  return createLinkedCombatBeatFromExploration(
    ctx,
    beat,
    exp,
    node,
    pending.title,
    enemyInputs,
    'High-threat ambush',
  );
}

function handleDowngradeAmbush(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can downgrade an ambush to a Skirmish.' };
  }
  const pending = exp.pendingHighThreatAmbush;
  if (!pending) {
    return { status: 400, error: 'There is no pending high-threat ambush to downgrade.' };
  }
  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const specs = pending.enemies?.length ? pending.enemies : drawRoadAmbushEnemies(ctx.state, floor);
  const intro = `DM downgraded "${pending.title}" into an inline trail Skirmish!`;
  exp.activeSkirmish = buildSkirmishState(ctx.state, pending.nodeId, pending.title, specs, floor, intro);
  exp.pendingHighThreatAmbush = null;
  pushTravelLog(exp, intro, 'combat');
  commitState(ctx);
  return {
    ok: true,
    skirmish: exp.activeSkirmish,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleDismissAmbush(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can dismiss an ambush.' };
  }
  const pending = exp.pendingHighThreatAmbush;
  if (!pending) {
    return { status: 400, error: 'There is no pending high-threat ambush to dismiss.' };
  }
  const node = (exp.nodes || []).find((n) => n.id === pending.nodeId);
  if (node && (node.kind === 'ambush' || node.kind === 'crossroads')) node.resolved = true;
  exp.pendingHighThreatAmbush = null;
  pushTravelLog(exp, `Dungeon Master cleared the ambush threat at ${node?.title || pending.title}.`, 'info');
  commitState(ctx);
  return {
    ok: true,
    ...(node ? { node: sanitizeNodeForRole(node, ctx.role) } : {}),
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleReturnToExploration(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const beats = ctx.state.storyBeats || [];
  const rawBeatId = payload.beatId ? String(payload.beatId) : '';
  const rawCombatId = payload.combatBeatId ? String(payload.combatBeatId) : '';

  let combatBeat: StoryBeat | undefined = rawCombatId ? beats.find((b) => b.id === rawCombatId) : undefined;
  let expBeat: StoryBeat | undefined;

  if (!combatBeat && rawBeatId) {
    const byId = beats.find((b) => b.id === rawBeatId);
    if (byId?.returnToBeatId) {
      combatBeat = byId;
    } else if (byId?.beatType === 'exploration') {
      expBeat = byId;
    }
  }

  if (combatBeat && !expBeat && combatBeat.returnToBeatId) {
    expBeat = beats.find((b) => b.id === combatBeat!.returnToBeatId);
  }
  if (!combatBeat && expBeat) {
    combatBeat =
      beats.find((b) => b.returnToBeatId === expBeat!.id && b.presented) ||
      [...beats].reverse().find((b) => b.returnToBeatId === expBeat!.id);
  }
  if (!combatBeat && !expBeat) {
    combatBeat =
      beats.find((b) => Boolean(b.returnToBeatId) && b.presented) ||
      [...beats].reverse().find((b) => Boolean(b.returnToBeatId));
    if (combatBeat?.returnToBeatId) {
      expBeat = beats.find((b) => b.id === combatBeat!.returnToBeatId);
    }
  }

  if (!combatBeat || !expBeat || expBeat.beatType !== 'exploration' || !expBeat.exploration) {
    return { status: 404, error: 'Linked combat or exploration beat not found.' };
  }

  if (ctx.role !== 'dm') {
    if (!combatBeat.presented || (combatBeat.status !== 'resolved' && combatBeat.status !== 'failed')) {
      return { status: 403, error: 'Only the DM can return to exploration before combat concludes.' };
    }
  }

  combatBeat.presented = false;
  expBeat.presented = true;
  if (ctx.state.combat?.activeBeatId === combatBeat.id && (combatBeat.status === 'resolved' || combatBeat.status === 'failed')) {
    ctx.state.combat.active = false;
  }

  pushTravelLog(expBeat.exploration, `Returned to exploration trail from "${combatBeat.title}".`, 'info');
  commitState(ctx);
  return {
    ok: true,
    ...(ctx.role === 'dm' ? { combatBeat } : { combatBeatId: combatBeat.id }),
    ...formatExplorationPayload(expBeat, expBeat.exploration, ctx.role),
  };
}

/** Syncs parent Exploration node resolution, ambush state, and Threat when a linked Combat Beat ends. */
export function syncLinkedExplorationOnCombatEnd(
  ctx: ActionRequestContext,
  combatBeat: StoryBeat,
  outcome: 'resolved' | 'failed',
): void {
  if (!combatBeat?.returnToBeatId) return;
  const parentBeat = (ctx.state.storyBeats || []).find((b) => b.id === combatBeat.returnToBeatId);
  if (!parentBeat || parentBeat.beatType !== 'exploration' || !parentBeat.exploration) return;

  const exp = parentBeat.exploration;
  const linkedNode =
    (exp.nodes || []).find((n) => n.linkedCombatBeatId === combatBeat.id) ||
    (exp.pendingHighThreatAmbush?.linkedCombatBeatId === combatBeat.id
      ? (exp.nodes || []).find((n) => n.id === exp.pendingHighThreatAmbush?.nodeId)
      : undefined) ||
    (exp.nodes || []).find((n) => n.id === exp.currentNodeId);

  exp.pendingHighThreatAmbush = null;
  if (exp.activeSkirmish?.status === 'active') {
    exp.activeSkirmish = null;
  }

  if (outcome === 'resolved') {
    if (linkedNode && (linkedNode.kind === 'ambush' || linkedNode.kind === 'crossroads')) linkedNode.resolved = true;
    exp.threat = Math.max(0, Number(exp.threat || 0) - 25);
    pushTravelLog(
      exp,
      `Ambush "${combatBeat.title}" cleared! Waypoint resolved and Threat dropped to ${exp.threat}%.`,
      'loot',
    );
    pushSystemToast(ctx, {
      title: 'EXPLORATION AMBUSH CLEARED!',
      message: `"${combatBeat.title}" resolved — Threat reduced by 25 to ${exp.threat}%!`,
      category: 'loot',
    });
  } else {
    if (linkedNode) linkedNode.resolved = false;
    const originId = (exp.nodes || []).find((n) => n.kind === 'origin')?.id || exp.nodes?.[0]?.id || exp.currentNodeId;
    exp.currentNodeId = exp.previousNodeId || originId;
    exp.threat = Math.max(0, Number(exp.threat || 0) - 10);
    pushTravelLog(
      exp,
      `Retreated from "${combatBeat.title}" back to previous waypoint (Threat lowered to ${exp.threat}%).`,
      'warning',
    );
    pushSystemToast(ctx, {
      title: 'AMBUSH RETREAT',
      message: `Party fell back along "${parentBeat.title}" (Threat reduced by 10 to ${exp.threat}%).`,
      category: 'warning',
    });
  }
}

/** Handles all exploration beat actions: pace, roles, voting/travel, skirmish, ambush handoffs, and completion. */
export function explorationAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const sub = String(payload.subAction || '');
  if (sub === 'return_to_exploration') {
    return handleReturnToExploration(ctx, payload);
  }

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
      const partyGuard = ensureInDesignatedParty(ctx.state, exp, ch, ctx.role);
      if (partyGuard) return partyGuard;
      exp.partyRoles = exp.partyRoles || {};
      exp.partyRoles[ch.id] = roleVal;
      pushTravelLog(exp, `${ch.name} assumed the ${roleVal} role.`, 'info');
      commitState(ctx);
      return { ok: true, ...formatExplorationPayload(beat, exp, ctx.role) };
    }
    case 'set_party': {
      if (ctx.role !== 'dm') {
        return { status: 403, error: 'Only the Dungeon Master can designate an exploration party.' };
      }
      const rawPartyId = payload.partyId;
      if (rawPartyId === null || rawPartyId === undefined || String(rawPartyId).trim() === '') {
        exp.partyId = null;
        pushTravelLog(exp, 'Exploration party reset to session default.', 'info');
      } else {
        const partyId = String(rawPartyId).trim();
        const party = (ctx.state.session.parties || []).find((p) => p.id === partyId);
        if (!party) {
          return { status: 404, error: 'Designated party not found.' };
        }
        exp.partyId = party.id;
        const memberSet = new Set(party.memberIds);
        for (const voterId of Object.keys(exp.moveVotes || {})) {
          if (!memberSet.has(voterId)) {
            delete exp.moveVotes[voterId];
          }
        }
        pushTravelLog(exp, `Designated party set to "${party.name}".`, 'info');
      }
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
    case 'skirmish_choose':
      return handleSkirmishChoose(ctx, beat, exp, payload);
    case 'skirmish_resolve_round':
      return handleSkirmishResolveRound(ctx, beat, exp);
    case 'skirmish_escalate':
      return handleSkirmishEscalate(ctx, beat, exp);
    case 'launch_ambush_beat':
      return handleLaunchAmbushBeat(ctx, beat, exp);
    case 'downgrade_ambush':
      return handleDowngradeAmbush(ctx, beat, exp);
    case 'dismiss_ambush':
      return handleDismissAmbush(ctx, beat, exp);
    case 'trigger_road_event':
      return handleTriggerRoadEvent(ctx, beat, exp, payload);
    case 'resolve_road_event':
      return handleResolveRoadEvent(ctx, beat, exp, payload);
    case 'dismiss_road_event':
      return handleDismissRoadEvent(ctx, beat, exp);
    case 'complete_journey':
      return handleCompleteJourney(ctx, beat, exp);
    default:
      return { status: 400, error: `Unknown exploration_action subAction: ${sub}` };
  }
}

function handleTriggerRoadEvent(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can trigger a roadside event.' };
  }
  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  const templateId = payload.templateId ? String(payload.templateId) : '';
  const roadEvent = templateId
    ? (() => {
        const tmpl = getRoadEventTemplate(templateId) || ROAD_EVENT_TEMPLATES[0];
        return tmpl ? buildRoadEventState(tmpl, exp.currentNodeId, floor) : null;
      })()
    : pickRoadEventForLeg(exp.biome, floor, exp.currentNodeId, exp.seenRoadEventIds || []);
  if (!roadEvent) {
    return { status: 404, error: 'No roadside event template available.' };
  }
  exp.activeRoadEvent = roadEvent;
  exp.seenRoadEventIds = [...(exp.seenRoadEventIds || []), roadEvent.templateId];
  pushTravelLog(exp, `Roadside Event: ${roadEvent.title} — ${roadEvent.description}`, 'warning');
  commitState(ctx);
  return {
    ok: true,
    roadEvent,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleResolveRoadEvent(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
  payload: Record<string, unknown>,
): ActionResult {
  const event = exp.activeRoadEvent;
  if (!event || event.status !== 'active') {
    return { status: 400, error: 'There is no active roadside event to resolve.' };
  }
  const { ch, error: charErr } = resolveActorCharacter(ctx, payload, 'resolve this roadside event');
  if (charErr || !ch) return charErr!;
  const partyGuard = ensureInDesignatedParty(ctx.state, exp, ch, ctx.role);
  if (partyGuard) return partyGuard;

  const choiceId = String(payload.choiceId || '');
  const clientChoice = event.choices.find((c) => c.id === choiceId);
  const template = getRoadEventTemplate(event.templateId);
  const tmplChoice = template?.choices.find((c) => c.id === choiceId);
  if (!clientChoice || !tmplChoice) {
    return { status: 404, error: 'Selected roadside event choice not found.' };
  }

  const floor = Math.max(1, Math.trunc(Number(beat.floor || 1)));
  let roll: ReturnType<typeof rollDiceServer> | undefined;
  let passed = true;
  const statKey = clientChoice.stat;
  const dc = clientChoice.dc;
  if (statKey && dc !== undefined) {
    const statMod = computeStatModifier(Number(ch.stats?.[statKey] ?? 10), ctx.state.mechanics, ch);
    const navBonus = getLivingRoleHolders(ctx.state, exp, 'navigator').length > 0 ? 2 : 0;
    const paceBonus = exp.pace === 'cautious' ? 2 : exp.pace === 'forced' ? -2 : 0;
    const weatherBonus = Math.trunc(Number(exp.weather?.checkMod || 0));
    const condCheck = getActiveConditionCheckMod(ch);
    roll = rollDiceServer({
      count: 1,
      sides: 20,
      modifier: statMod + navBonus + paceBonus + weatherBonus + condCheck.mod,
    });
    const tags: string[] = [];
    if (weatherBonus !== 0) {
      tags.push(`Weather ${weatherBonus > 0 ? `+${weatherBonus}` : `${weatherBonus}`}`);
    }
    if (condCheck.notes.length > 0) {
      tags.push(...condCheck.notes);
    }
    if (tags.length > 0) {
      roll.breakdown = `${roll.breakdown} (${tags.join(', ')})`;
    }
    passed = roll.total >= dc;
  }

  const spec = passed ? tmplChoice.onSuccess : tmplChoice.onFailure || tmplChoice.onSuccess;
  const rewards: string[] = [];

  if (spec.goldMult && spec.goldMult > 0) {
    const goldGain = applyGoldBonus(ch, Math.max(1, Math.round(spec.goldMult * floor)), false);
    ch.currency = ch.currency || { gold: 0, manaStones: 0 };
    ch.currency.gold = Number(ch.currency.gold || 0) + goldGain;
    rewards.push(`+${goldGain}G`);
  }
  if (spec.goldCost && spec.goldCost > 0) {
    ch.currency = ch.currency || { gold: 0, manaStones: 0 };
    const spent = Math.min(Number(ch.currency.gold || 0), spec.goldCost);
    ch.currency.gold = Math.max(0, Number(ch.currency.gold || 0) - spent);
    if (spent > 0) rewards.push(`-${spent}G`);
  }
  if (spec.xp && spec.xp > 0) {
    grantXpToCharacter(ctx.state, ch, spec.xp);
    rewards.push(`+${spec.xp} XP`);
  }
  if (spec.favor && spec.favor > 0) {
    ch.favor = Number(ch.favor || 0) + spec.favor;
    rewards.push(`+${spec.favor} Favor`);
  }
  if (spec.manaStones && spec.manaStones > 0) {
    ch.currency = ch.currency || { gold: 0, manaStones: 0 };
    ch.currency.manaStones = Number(ch.currency.manaStones || 0) + spec.manaStones;
    rewards.push(`+${spec.manaStones} Mana Stone${spec.manaStones > 1 ? 's' : ''}`);
  }
  if ((spec.hpPct && spec.hpPct > 0) || (spec.mpPct && spec.mpPct > 0)) {
    const partyTargets = getLivingPartyAdventurers(ctx.state, exp);
    const healTargets = partyTargets.length > 0 ? partyTargets : [ch];
    for (const target of healTargets) {
      if (spec.hpPct && spec.hpPct > 0) {
        const hpHeal = Math.max(1, Math.round((target.maxHp * spec.hpPct) / 100));
        target.hp = Math.min(target.maxHp, Number(target.hp || 0) + hpHeal);
      }
      if (spec.mpPct && spec.mpPct > 0) {
        const mpHeal = Math.max(1, Math.round((target.maxMp * spec.mpPct) / 100));
        target.mp = Math.min(target.maxMp, Number(target.mp || 0) + mpHeal);
      }
      syncCharacterDerived(ctx, target.id);
    }
    if (spec.hpPct && spec.hpPct > 0) rewards.push(`+${spec.hpPct}% HP`);
    if (spec.mpPct && spec.mpPct > 0) rewards.push(`+${spec.mpPct}% MP`);
  }
  if (spec.damageMult && spec.damageMult > 0) {
    const rawDmg = Math.max(2, floor * spec.damageMult);
    const dmgTaken = applyIncomingDamageToCharacter(ctx, ch, rawDmg, { damageType: 'Physical' }).dmgTaken;
    rewards.push(`-${dmgTaken} HP`);
  }
  if (spec.threatDelta && spec.threatDelta !== 0) {
    exp.threat = Math.max(0, Math.min(100, Number(exp.threat || 0) + spec.threatDelta));
    rewards.push(`${spec.threatDelta > 0 ? '+' : ''}${spec.threatDelta} Threat`);
  }
  if (spec.revealAdjacent) {
    const revealed = revealAdjacentNodes(exp, exp.currentNodeId);
    if (revealed.length > 0) {
      rewards.push(`Revealed ${revealed.map((n) => n.title).join(', ')}`);
    }
  }
  syncCharacterDerived(ctx, ch.id);

  const summary = spec.summary.replace('{actor}', ch.name);

  if (spec.triggerSkirmish) {
    const ambushSpecs = drawRoadAmbushEnemies(ctx.state, floor);
    const enemyNames = ambushSpecs.map((e) => e.name).join(', ');
    const intro = `${summary} ${enemyNames} rushed the party!`;
    exp.activeSkirmish = buildSkirmishState(
      ctx.state,
      exp.currentNodeId,
      `${event.title} Ambush`,
      ambushSpecs,
      floor,
      intro,
    );
    exp.activeRoadEvent = null;
    pushTravelLog(exp, intro, 'combat');
    pushSystemToast(ctx, {
      title: 'SURPRISE TRAIL SKIRMISH!',
      message: intro,
      category: 'combat',
    });
    commitState(ctx);
    return {
      ok: true,
      passed,
      ...(statKey ? { stat: statKey } : {}),
      ...(dc !== undefined ? { dc } : {}),
      ...(roll ? { roll } : {}),
      ambushTriggered: true,
      skirmish: exp.activeSkirmish,
      ...formatExplorationPayload(beat, exp, ctx.role),
    };
  }

  event.status = 'resolved';
  event.resolution = {
    outcome: passed ? 'success' : 'failure',
    headline: spec.headline,
    summary,
    actorName: ch.name,
    ...(statKey ? { stat: statKey } : {}),
    ...(dc !== undefined ? { dc } : {}),
    ...(roll
      ? {
          rollTotal: roll.total,
          rollDie: roll.rolls?.[0],
          rollFormula: roll.formula,
          rollBreakdown: roll.breakdown,
        }
      : {}),
    rewards,
  };

  pushTravelLog(exp, `${event.title}: ${summary}`, passed ? 'loot' : 'warning');
  logPlayerHistory(ctx.state, ch.id, 'story', `${event.title} — ${summary}`);
  pushSystemToast(ctx, {
    title: spec.headline.toUpperCase(),
    message: summary,
    category: passed ? 'loot' : 'warning',
  });
  commitState(ctx);
  return {
    ok: true,
    passed,
    ...(statKey ? { stat: statKey } : {}),
    ...(dc !== undefined ? { dc } : {}),
    ...(roll ? { roll } : {}),
    ambushTriggered: false,
    roadEvent: event,
    ...formatExplorationPayload(beat, exp, ctx.role),
  };
}

function handleDismissRoadEvent(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  exp: ExplorationBeatState,
): ActionResult {
  if (!exp.activeRoadEvent) {
    return { ok: true, ...formatExplorationPayload(beat, exp, ctx.role) };
  }
  if (exp.activeRoadEvent.status === 'active' && ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can dismiss an unresolved roadside event.' };
  }
  exp.activeRoadEvent = null;
  commitState(ctx);
  return { ok: true, ...formatExplorationPayload(beat, exp, ctx.role) };
}
