import crypto from 'node:crypto';
import {
  BUILDING_BLUEPRINTS,
  CRAFTING_RECIPES,
  DEFAULT_MERCHANT_STOCK,
  DEFAULT_PET_CATALOG,
  SETTLEMENT_CAMPFIRE_SPOTS,
  SETTLEMENT_MAP_COLS,
  SETTLEMENT_MAP_ROWS,
  SETTLEMENT_PLOTS,
  SETTLEMENT_VISITOR_GATE,
  applyConstructionModifiers,
  checkRecipeCityEligibility,
  clampCombatMaxRounds,
  computeEffectiveGoldCost,
  computeSettlementConstructionModifiers,
  computeSettlementTier,
  computeSettlementWalkPath,
  computeStandingTier,
  createPetFromTemplate,
  generateArenaTerrainFromPrompt,
  getCutscenePresetById,
  getMaxActivePets,
  getSettlementPlotAtCell,
  inferSettlementRoleFromLabel,
  isPartyInCombat,
  isSettlementCellBlocked,
  isSettlementPlotVisible,
  type CityDecree,
  type CityDisposition,
  type CityDistrict,
  type CityDistrictKind,
  type CityFaction,
  type CityFactionStance,
  type CityProsperity,
  type CityQuest,
  type CityRelationStatus,
  type CityRoyalty,
  type CityRoyaltyRole,
  type Settlement,
  type SettlementBuilding,
  type SettlementBuildingType,
  type SettlementCutscene,
  type SettlementEventVisitor,
  type SettlementNpcRole,
  type SettlementPlayerToken,
  type SettlementTrailFxKind,
  type SettlementVisitorQuestOffer,
  type StoryBeat,
} from '../../../shared';
import { manifestCityFromPrompt } from '../services/cityCrafter';
import {
  advanceSettlementConstructionOnBeatResolved,
  commitState,
  createInventoryItem,
  getActivePartyAdventurers,
  grantXpToCharacter,
  logPlayerHistory,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  recordChronicleEvent,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
} from '../services/gameHelpers';
import { grantUnlockRewardList } from '../services/beatUnlocks';
import { createDefaultBeatArena } from '../store/initialState';
import { createMainQuestFromVisitorOffer } from './questActions';
import { restorePetsOnRest } from './companionActions';
import type { ActionRequestContext, ActionResult } from './types';

const VALID_BUILDING_TYPES: SettlementBuildingType[] = ['wall', 'forge', 'alchemy_lab', 'arcane_study', 'inn', 'shrine'];
const VALID_ROLES: SettlementNpcRole[] = ['blacksmith', 'alchemist', 'enchanter', 'innkeeper', 'oracle', 'merchant', 'villager'];
const VALID_DISTRICT_KINDS: CityDistrictKind[] = ['royal_court', 'artisan_quarter', 'market_plaza', 'guild_ward', 'residential'];
const VALID_ROYALTY_ROLES: CityRoyaltyRole[] = ['monarch', 'noble', 'advisor', 'warlord', 'guildmaster'];
const VALID_DISPOSITIONS: CityDisposition[] = ['allied', 'friendly', 'neutral', 'hostile'];
const VALID_PROSPERITIES: CityProsperity[] = ['Struggling', 'Stable', 'Prosperous', 'Opulent'];
const VALID_RELATION_STATUSES: CityRelationStatus[] = ['allied', 'neutral', 'rival', 'at_war'];
const VALID_QUEST_TYPES: CityQuest['questType'][] = ['royal_commission', 'bounty', 'delivery', 'diplomacy'];
const VALID_QUEST_GIVER_TYPES: CityQuest['giverType'][] = ['royalty', 'npc', 'board'];
const VALID_QUEST_STATUSES: CityQuest['status'][] = ['available', 'accepted', 'completed', 'failed'];
const VALID_FACTION_STANCES: CityFactionStance[] = ['loyalist', 'mercantile', 'militarist', 'mystic'];

function findSettlement(ctx: ActionRequestContext, settlementId?: unknown): Settlement | undefined {
  const list = ctx.state.settlements || [];
  if (settlementId) {
    const found = list.find((s) => s.id === String(settlementId));
    if (found) return found;
  }
  return list[0];
}

function findResidentForRole(settlement: Settlement, role: SettlementNpcRole) {
  return (settlement.residents || []).find((r) => r.role === role);
}

const DEFAULT_VISITOR_CUTSCENE_PATH: Array<{ x: number; y: number }> = [
  { x: SETTLEMENT_VISITOR_GATE.x, y: SETTLEMENT_VISITOR_GATE.y },
  { x: SETTLEMENT_VISITOR_GATE.x, y: Math.max(0, SETTLEMENT_VISITOR_GATE.y - 1) },
  { x: SETTLEMENT_VISITOR_GATE.x, y: Math.max(0, SETTLEMENT_VISITOR_GATE.y - 2) },
  { x: SETTLEMENT_VISITOR_GATE.x, y: Math.max(0, SETTLEMENT_VISITOR_GATE.y - 3) },
];

function sanitizeTrailFx(raw: unknown, fallback: SettlementTrailFxKind = 'blood_drips'): SettlementTrailFxKind {
  if (raw === 'blood_drips' || raw === 'corruption_mist' || raw === 'embers' || raw === 'none') {
    return raw;
  }
  return fallback;
}

function sanitizeCutscenePath(
  rawPath: unknown,
  presetPath?: Array<{ x: number; y: number }>,
): Array<{ x: number; y: number }> {
  if (Array.isArray(rawPath) && rawPath.length > 0) {
    const cleaned = rawPath
      .filter((pt): pt is Record<string, unknown> => Boolean(pt) && typeof pt === 'object')
      .slice(0, 24)
      .map((pt) => ({
        x: Math.max(0, Math.min(SETTLEMENT_MAP_COLS - 1, Math.trunc(Number(pt.x) || 0))),
        y: Math.max(0, Math.min(SETTLEMENT_MAP_ROWS - 1, Math.trunc(Number(pt.y) || 0))),
      }));
    if (cleaned.length > 0) return cleaned;
  }
  if (presetPath && presetPath.length > 0) {
    return presetPath.map((pt) => ({ ...pt }));
  }
  return DEFAULT_VISITOR_CUTSCENE_PATH.map((pt) => ({ ...pt }));
}

function sanitizeCutsceneQuestOffer(
  rawOffer: unknown,
  fallback?: SettlementVisitorQuestOffer,
): SettlementVisitorQuestOffer | undefined {
  if (!rawOffer || typeof rawOffer !== 'object') {
    return fallback ? { ...fallback, objectives: [...fallback.objectives] } : undefined;
  }
  const obj = rawOffer as Record<string, unknown>;
  const objectivesRaw = Array.isArray(obj.objectives)
    ? obj.objectives.map((entry) => String(entry || '').trim().slice(0, 160)).filter(Boolean).slice(0, 8)
    : [];
  const factionTag = String(obj.factionTag ?? fallback?.factionTag ?? '').trim().slice(0, 60);
  return {
    title: String(obj.title || fallback?.title || 'Urgent Aid Request').trim().slice(0, 100),
    summary: String(obj.summary ?? fallback?.summary ?? '').trim().slice(0, 600),
    ...(factionTag ? { factionTag } : {}),
    objectives: objectivesRaw.length > 0 ? objectivesRaw : [...(fallback?.objectives || ['Speak with the visitor'])],
    xpReward: Number.isFinite(Number(obj.xpReward)) ? Math.max(0, Math.trunc(Number(obj.xpReward))) : fallback?.xpReward ?? 250,
    goldReward: Number.isFinite(Number(obj.goldReward))
      ? Math.max(0, Math.trunc(Number(obj.goldReward)))
      : fallback?.goldReward ?? 100,
    favorReward: Number.isFinite(Number(obj.favorReward))
      ? Math.max(0, Math.trunc(Number(obj.favorReward)))
      : fallback?.favorReward ?? 1,
  };
}

function activateCutscenePlayback(
  ctx: ActionRequestContext,
  settlement: Settlement,
  cutscene: SettlementCutscene,
  visitorName: string,
  now: string,
) {
  cutscene.status = 'playing';
  cutscene.startedAt = now;
  ctx.state.session.partyNavigation = {
    id: `nav-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`,
    targetTab: 'settlement',
    settlementId: settlement.id,
    bannerText: cutscene.title,
    triggeredAt: now,
  };
  pushSystemToast(ctx, {
    title: 'SETTLEMENT CUTSCENE',
    message: cutscene.subtitle || cutscene.title,
    category: 'info',
  });
  recordChronicleEvent(ctx.state, {
    floor: settlement.floor || 1,
    category: 'town',
    actor: visitorName,
    summary: cutscene.title,
    details: cutscene.subtitle || `${visitorName} arrived in ${settlement.name}.`,
  });
}

function applySettlementCutscene(
  ctx: ActionRequestContext,
  settlement: Settlement,
  payload: Record<string, unknown>,
  mode: 'staged' | 'playing',
): { cutscene: SettlementCutscene; visitor: SettlementEventVisitor } {
  const now = new Date().toISOString();
  const presetIdRaw = typeof payload.presetId === 'string' && payload.presetId.trim() ? payload.presetId.trim() : undefined;
  const preset = presetIdRaw && presetIdRaw !== 'custom' ? getCutscenePresetById(presetIdRaw) : undefined;
  const effectivePresetId = preset?.id || presetIdRaw;
  const path = sanitizeCutscenePath(payload.path, preset?.path);
  const startCell = path[0] || { x: SETTLEMENT_VISITOR_GATE.x, y: SETTLEMENT_VISITOR_GATE.y };
  const endCell = path[path.length - 1] || startCell;
  const destCell = mode === 'playing' ? endCell : startCell;

  const trailFx = sanitizeTrailFx(payload.trailFx, preset?.trailFx ?? 'blood_drips');
  const woundedAura =
    payload.woundedAura !== undefined ? Boolean(payload.woundedAura) : preset?.woundedAura ?? trailFx === 'blood_drips';
  const visitorName = String(payload.visitorName || preset?.visitorName || 'Bloodied Mercenary').trim().slice(0, 60);
  const visitorTitle = String(payload.visitorTitle || preset?.visitorTitle || 'Wounded Survivor').trim().slice(0, 60);
  const iconId = String(payload.iconId || preset?.iconId || 'knight').trim().slice(0, 32);
  const dialogueRaw = Array.isArray(payload.dialogue)
    ? payload.dialogue.map((line) => String(line || '').trim().slice(0, 500)).filter(Boolean).slice(0, 6)
    : [];
  const dialogue =
    dialogueRaw.length > 0
      ? dialogueRaw
      : preset?.dialogue
        ? [...preset.dialogue]
        : ['Please... aid our village before the creeping shadow claims everyone.'];
  const questOffer = sanitizeCutsceneQuestOffer(payload.questOffer, preset?.questOffer);
  const factionTag =
    String(payload.factionTag ?? preset?.factionTag ?? questOffer?.factionTag ?? '')
      .trim()
      .slice(0, 60) || undefined;

  settlement.eventVisitors = settlement.eventVisitors || [];
  const requestedVisitorId = typeof payload.visitorId === 'string' && payload.visitorId.trim() ? payload.visitorId.trim() : undefined;
  const existingIdx = settlement.eventVisitors.findIndex((v) =>
    requestedVisitorId
      ? v.id === requestedVisitorId
      : Boolean(effectivePresetId && effectivePresetId !== 'custom' && v.presetId === effectivePresetId),
  );

  const existing = existingIdx >= 0 ? settlement.eventVisitors[existingIdx] : undefined;
  const visitor: SettlementEventVisitor = {
    id: existing?.id || requestedVisitorId || `visitor-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`,
    ...(effectivePresetId ? { presetId: effectivePresetId } : {}),
    name: visitorName,
    title: visitorTitle,
    iconId,
    x: destCell.x,
    y: destCell.y,
    trailFx,
    trailTiles: path.map((pt) => ({ ...pt })),
    woundedAura,
    dialogue,
    ...(factionTag ? { factionTag } : {}),
    ...(questOffer ? { questOffer } : {}),
    votes: existing?.votes ? { ...existing.votes } : {},
    questAccepted: existing?.questAccepted ?? false,
    ...(existing?.spawnedQuestId ? { spawnedQuestId: existing.spawnedQuestId } : {}),
    createdAt: existing?.createdAt || now,
  };
  if (existingIdx >= 0) {
    settlement.eventVisitors[existingIdx] = visitor;
  } else {
    settlement.eventVisitors.push(visitor);
  }

  const stepMs = Number.isFinite(Number(payload.stepMs))
    ? Math.max(120, Math.min(2000, Math.trunc(Number(payload.stepMs))))
    : preset?.stepMs ?? 340;
  const cutscene: SettlementCutscene = {
    id: `cs-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`,
    ...(effectivePresetId ? { presetId: effectivePresetId } : {}),
    title: String(payload.title || preset?.title || `${visitor.name} Arrives`).trim().slice(0, 100),
    subtitle: String(payload.subtitle || preset?.subtitle || '').trim().slice(0, 200),
    visitorId: visitor.id,
    status: mode,
    path,
    stepMs,
  };
  settlement.activeCutscene = cutscene;

  if (mode === 'playing') {
    activateCutscenePlayback(ctx, settlement, cutscene, visitor.name, now);
  }

  return { cutscene, visitor };
}

export function settlementAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const sub = String(payload.subAction || '');
  const isDm = ctx.role === 'dm';

  // --- DM-ONLY MANAGEMENT (PRE-SELECTION) ---
  if (sub === 'dm_manifest_city') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can manifest cities.' };
    const draft = manifestCityFromPrompt({
      prompt: typeof payload.prompt === 'string' ? payload.prompt : '',
      biome: typeof payload.biome === 'string' ? payload.biome : 'forest',
      floor: Number(payload.floor || 1),
      name: typeof payload.name === 'string' ? payload.name : '',
    });
    return { ok: true, draft };
  }

  if (sub === 'dm_create_city') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can create cities.' };
    const fallbackDraft = manifestCityFromPrompt({
      prompt: typeof payload.prompt === 'string' ? payload.prompt : '',
      biome: typeof payload.biome === 'string' ? payload.biome : 'forest',
      floor: Number(payload.floor || 1),
      name: typeof payload.name === 'string' ? payload.name : '',
    });
    const floor = Math.max(1, Math.min(100, Math.trunc(Number(payload.floor ?? fallbackDraft.floor) || 1)));
    const biome = String(payload.biome || fallbackDraft.biome).trim().slice(0, 40) || 'forest';
    const name = String(payload.name || fallbackDraft.name).trim().slice(0, 60) || fallbackDraft.name;
    const cultureTag = String(payload.cultureTag || fallbackDraft.cultureTag).trim().slice(0, 60);
    const summary = String(payload.summary || fallbackDraft.summary).trim().slice(0, 260);
    const allowVisitors = payload.allowVisitors !== undefined ? Boolean(payload.allowVisitors) : true;
    const now = new Date().toISOString();

    const rawDistricts = Array.isArray(payload.districts) ? (payload.districts as Array<Partial<CityDistrict>>) : fallbackDraft.districts;
    const districts: CityDistrict[] = rawDistricts
      .filter((d) => String(d?.name || '').trim())
      .map((d, idx) => ({
        id: String(d.id || `dist-${Date.now().toString(36)}-${idx}`),
        name: String(d.name).trim().slice(0, 50),
        kind: VALID_DISTRICT_KINDS.includes(d.kind as CityDistrictKind) ? (d.kind as CityDistrictKind) : 'residential',
        description: String(d.description || '').trim().slice(0, 220),
        unlocked: d.unlocked !== false,
      }));
    if (districts.length === 0) districts.push(...fallbackDraft.districts);

    const rawRoyalties = Array.isArray(payload.royalties) ? (payload.royalties as Array<Partial<CityRoyalty>>) : fallbackDraft.royalties;
    const royalties: CityRoyalty[] = rawRoyalties
      .filter((r) => String(r?.name || '').trim())
      .map((r, idx) => ({
        id: String(r.id || `roy-${Date.now().toString(36)}-${idx}`),
        name: String(r.name).trim().slice(0, 50),
        title: String(r.title || 'Noble').trim().slice(0, 50),
        ...(r.house ? { house: String(r.house).trim().slice(0, 50) } : {}),
        role: VALID_ROYALTY_ROLES.includes(r.role as CityRoyaltyRole) ? (r.role as CityRoyaltyRole) : 'noble',
        disposition: VALID_DISPOSITIONS.includes(r.disposition as CityDisposition) ? (r.disposition as CityDisposition) : 'neutral',
        dialogue: String(r.dialogue || '').trim().slice(0, 240),
        districtId:
          r.districtId && districts.some((d) => d.id === String(r.districtId))
            ? String(r.districtId)
            : districts[0].id,
        ...(r.iconId ? { iconId: r.iconId } : {}),
      }));

    const rawBuildings = Array.isArray(payload.starterBuildings)
      ? (payload.starterBuildings as Array<{ type?: SettlementBuildingType; level?: number; districtId?: string }>)
      : fallbackDraft.starterBuildings;
    const buildings: SettlementBuilding[] = [];
    for (const seed of rawBuildings) {
      const bType = seed.type as SettlementBuildingType;
      if (!VALID_BUILDING_TYPES.includes(bType)) continue;
      if (buildings.some((b) => b.type === bType)) continue;
      const lvl = Math.max(1, Math.min(3, Math.trunc(Number(seed.level || 1))));
      const spec = BUILDING_BLUEPRINTS[bType].levels[lvl - 1];
      buildings.push({
        id: `bld-${bType}-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
        type: bType,
        ...(seed.districtId ? { districtId: String(seed.districtId) } : {}),
        level: lvl,
        targetLevel: lvl,
        status: 'active',
        fundedGold: spec.requiredGold,
        requiredGold: spec.requiredGold,
        fundedManaStones: spec.requiredManaStones,
        requiredManaStones: spec.requiredManaStones,
        beatsCompleted: spec.beatsRequired,
        beatsRequired: spec.beatsRequired,
        startedAt: now,
        completedAt: now,
      });
    }

    const rawResidents = Array.isArray(payload.starterResidents)
      ? (payload.starterResidents as Array<{ name?: string; role?: SettlementNpcRole; districtId?: string; dialogue?: string }>)
      : fallbackDraft.starterResidents;
    const residents = rawResidents
      .filter((r) => String(r?.name || '').trim())
      .map((r, idx) => ({
        id: `res-${Date.now().toString(36)}-${idx}-${crypto.randomInt(10, 99)}`,
        name: String(r.name).trim().slice(0, 50),
        role: VALID_ROLES.includes(r.role as SettlementNpcRole) ? (r.role as SettlementNpcRole) : 'villager',
        ...(r.districtId ? { districtId: String(r.districtId) } : {}),
        ...(r.dialogue ? { dialogue: String(r.dialogue).trim().slice(0, 240) } : {}),
        recruitedBy: 'Dungeon Master',
        recruitedAt: now,
      }));

    const rawEcon = (payload.economy && typeof payload.economy === 'object' ? payload.economy : fallbackDraft.economy) as Record<string, unknown>;
    const taxRatePct = Math.max(0, Math.min(50, Math.round(Number(rawEcon.taxRatePct ?? fallbackDraft.economy.taxRatePct) || 0)));
    const standing = Math.max(-100, Math.min(100, Math.round(Number(rawEcon.standing ?? fallbackDraft.economy.standing) || 0)));
    const treasuryGold = Math.max(0, Math.round(Number(rawEcon.treasuryGold ?? fallbackDraft.economy.treasuryGold) || 0));
    const prosperity = VALID_PROSPERITIES.includes(String(rawEcon.prosperity) as CityProsperity)
      ? (String(rawEcon.prosperity) as CityProsperity)
      : fallbackDraft.economy.prosperity;
    const activeDecree = (rawEcon.activeDecree as CityDecree | null | undefined) ?? fallbackDraft.economy.activeDecree ?? null;

    const rawQuests = Array.isArray(payload.starterQuests)
      ? (payload.starterQuests as Array<Partial<CityQuest>>)
      : fallbackDraft.starterQuests;
    const quests: CityQuest[] = rawQuests
      .filter((q) => String(q?.title || '').trim())
      .map((q, idx) => ({
        id: `quest-${Date.now().toString(36)}-${idx}-${crypto.randomInt(10, 99)}`,
        title: String(q.title).trim().slice(0, 80),
        giverName: String(q.giverName || royalties[0]?.name || 'City Quest Board').trim().slice(0, 80),
        giverType: VALID_QUEST_GIVER_TYPES.includes(q.giverType as CityQuest['giverType'])
          ? (q.giverType as CityQuest['giverType'])
          : 'royalty',
        ...(q.districtId ? { districtId: String(q.districtId) } : { districtId: districts[0]?.id }),
        questType: VALID_QUEST_TYPES.includes(q.questType as CityQuest['questType'])
          ? (q.questType as CityQuest['questType'])
          : 'royal_commission',
        summary: String(q.summary || '').trim().slice(0, 400),
        rewardGold: Math.max(0, Math.trunc(Number(q.rewardGold || 0))),
        rewardXp: Math.max(0, Math.trunc(Number(q.rewardXp || 0))),
        rewardStanding: Math.max(-100, Math.min(100, Math.trunc(Number(q.rewardStanding ?? 10)))),
        status: 'available',
        acceptedBy: [],
        createdAt: now,
      }));

    const rawFactions = Array.isArray(payload.factions)
      ? (payload.factions as Array<Partial<CityFaction>>)
      : fallbackDraft.factions;
    const factions: CityFaction[] = rawFactions
      .filter((f) => String(f?.name || '').trim())
      .map((f, idx) => ({
        id: String(f.id || `fac-${Date.now().toString(36)}-${idx}`),
        name: String(f.name).trim().slice(0, 60),
        leaderName: String(f.leaderName || royalties[0]?.name || 'Council').trim().slice(0, 60),
        stance: VALID_FACTION_STANCES.includes(f.stance as CityFactionStance)
          ? (f.stance as CityFactionStance)
          : 'loyalist',
        influence: Math.max(0, Math.min(100, Math.round(Number(f.influence ?? 40)))),
        agenda: String(f.agenda || '').trim().slice(0, 200),
      }));

    const city: Settlement = {
      id: `city-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      ownerPartyName: String(payload.ownerPartyName || royalties[0]?.house || cultureTag || 'Tower City').slice(0, 60),
      allowVisitors,
      shrineUnlocked: buildings.some((b) => b.type === 'shrine'),
      kind: 'city',
      floor,
      biome,
      cultureTag,
      summary,
      districts,
      royalties,
      economy: {
        taxRatePct,
        treasuryGold,
        standing,
        standingTier: computeStandingTier(standing),
        prosperity,
        activeDecree,
      },
      relations: [],
      factions,
      quests,
      buildings,
      residents,
      playerPositions: {},
      restedCharacterIdsByBeat: {},
      createdAt: now,
    };

    if (!Array.isArray(ctx.state.settlements)) ctx.state.settlements = [];
    ctx.state.settlements.push(city);
    pushSystemToast(ctx, {
      title: `CITY ESTABLISHED (${floor}F)`,
      message: `${city.name} (${biome.toUpperCase()}) now stands on Floor ${floor}F!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor,
      category: 'town',
      actor: 'Dungeon Master',
      summary: `Biome City established on ${floor}F: ${city.name} (${biome}).`,
      details: summary,
    });
    commitState(ctx);
    return { ok: true, settlement: city };
  }

  if (sub === 'dm_create_settlement') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can create settlements.' };
    const name = String(payload.name || '').trim().slice(0, 60) || 'New Sanctuary';
    const ownerPartyName = String(payload.ownerPartyName || '').trim().slice(0, 60) || 'Visiting Party';
    const allowVisitors = payload.allowVisitors !== undefined ? Boolean(payload.allowVisitors) : true;
    const settlement: Settlement = {
      id: `settle-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      ownerPartyName,
      allowVisitors,
      shrineUnlocked: false,
      buildings: [],
      residents: [],
      playerPositions: {},
      restedCharacterIdsByBeat: {},
      createdAt: new Date().toISOString(),
    };
    if (!Array.isArray(ctx.state.settlements)) ctx.state.settlements = [];
    ctx.state.settlements.push(settlement);
    commitState(ctx);
    return { ok: true, settlement };
  }

  const settlement = findSettlement(ctx, payload.settlementId);
  if (!settlement) return { status: 404, error: 'Settlement not found.' };

  if (!isDm && !settlement.allowVisitors && ctx.state.settlements?.[0]?.id !== settlement.id) {
    return { status: 403, error: 'This settlement is not currently open to visiting parties.' };
  }

  if (sub === 'dm_update_settlement') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can update settlement settings.' };
    if (payload.name !== undefined) settlement.name = String(payload.name).trim().slice(0, 60) || settlement.name;
    if (payload.ownerPartyName !== undefined) {
      settlement.ownerPartyName = String(payload.ownerPartyName).trim().slice(0, 60) || settlement.ownerPartyName;
    }
    if (payload.floor !== undefined) {
      settlement.floor = Math.max(1, Math.min(100, Math.trunc(Number(payload.floor) || 1)));
    }
    if (payload.biome !== undefined) {
      settlement.biome = String(payload.biome).trim().slice(0, 40) || settlement.biome;
    }
    if (payload.cultureTag !== undefined) {
      settlement.cultureTag = String(payload.cultureTag).trim().slice(0, 60);
    }
    if (payload.summary !== undefined) {
      settlement.summary = String(payload.summary).trim().slice(0, 260);
    }
    if (payload.allowVisitors !== undefined) settlement.allowVisitors = Boolean(payload.allowVisitors);
    if (payload.shrineUnlocked !== undefined) {
      const prev = settlement.shrineUnlocked;
      settlement.shrineUnlocked = Boolean(payload.shrineUnlocked);
      if (!prev && settlement.shrineUnlocked) {
        pushSystemToast(ctx, {
          title: 'ANCIENT SHRINE AWAKENED!',
          message: `The Shrine of the Spire is now unlocked for construction in ${settlement.name}!`,
          category: 'loot',
        });
      }
    }
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_promote_founding_city') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can promote a Founding City.' };
    const partyFounders = Object.values(ctx.state.characters || {})
      .map((c) => String(c.name || '').trim())
      .filter(Boolean);
    const changes: string[] = [];

    if (payload.promoteToFoundingCity === true) {
      settlement.settlementTier = 'founding_city';
      if ((!settlement.founderNames || settlement.founderNames.length === 0) && partyFounders.length > 0) {
        settlement.founderNames = [...partyFounders];
      }
      changes.push('promoted to Founding City');
    }
    if (Array.isArray(payload.founderNames)) {
      const cleanedFounders = payload.founderNames
        .map((n) => String(n || '').trim().slice(0, 50))
        .filter(Boolean);
      if (cleanedFounders.length > 0) {
        settlement.founderNames = cleanedFounders;
      }
    }
    if (typeof payload.isSpawnCity === 'boolean') {
      if (payload.isSpawnCity) {
        for (const other of ctx.state.settlements || []) {
          if (other.id !== settlement.id && other.isSpawnCity) {
            other.isSpawnCity = false;
          }
        }
        settlement.isSpawnCity = true;
        settlement.allowVisitors = true;
        if ((!settlement.founderNames || settlement.founderNames.length === 0) && partyFounders.length > 0) {
          settlement.founderNames = [...partyFounders];
        }
        changes.push('designated as Newbie Adventurer Spawn City');
      } else {
        settlement.isSpawnCity = false;
        changes.push('removed as Newbie Adventurer Spawn City');
      }
    }

    if (changes.length > 0) {
      const summaryMsg = `${settlement.name} has been ${changes.join(' and ')}!`;
      pushSystemToast(ctx, {
        title: 'FOUNDING CITY UPDATED!',
        message: summaryMsg,
        category: 'loot',
      });
      recordChronicleEvent(ctx.state, {
        floor: settlement.floor || 1,
        category: 'town',
        actor: 'Dungeon Master',
        summary: summaryMsg,
      });
    }
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_advance_building') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can advance construction.' };
    const bType = String(payload.buildingType || '') as SettlementBuildingType;
    const b = (settlement.buildings || []).find((item) => item.type === bType);
    if (!b) return { status: 404, error: 'Building not found in this settlement.' };
    if (b.status !== 'under_construction' && b.status !== 'upgrading') {
      return { status: 400, error: 'Building is not currently under construction.' };
    }
    if (payload.completeNow) {
      b.beatsCompleted = b.beatsRequired;
      b.level = b.targetLevel;
      b.status = 'active';
      b.completedAt = new Date().toISOString();
      settlement.settlementTier = computeSettlementTier(settlement);
      const bpName = BUILDING_BLUEPRINTS[b.type]?.name || b.type;
      pushSystemToast(ctx, {
        title: 'CONSTRUCTION COMPLETE!',
        message: `${bpName} (Lv ${b.level}) is now open in ${settlement.name}!`,
        category: 'loot',
      });
    } else {
      advanceSettlementConstructionOnBeatResolved(ctx, 'DM Downtime');
    }
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_add_resident') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can add residents directly.' };
    const name = String(payload.name || '').trim().slice(0, 50);
    if (!name) return { status: 400, error: 'Resident name is required.' };
    const rawRole = String(payload.role || '').toLowerCase() as SettlementNpcRole;
    const role = VALID_ROLES.includes(rawRole) ? rawRole : inferSettlementRoleFromLabel(String(payload.role || ''));
    const resObj = {
      id: `res-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      role,
      ...(payload.districtId ? { districtId: String(payload.districtId) } : {}),
      iconId: (payload.iconId ? String(payload.iconId) : undefined) as Settlement['residents'][number]['iconId'],
      dialogue: payload.dialogue ? String(payload.dialogue).slice(0, 240) : undefined,
      recruitedBy: 'Dungeon Master',
      recruitedAt: new Date().toISOString(),
    };
    settlement.residents.push(resObj);
    commitState(ctx);
    return { ok: true, resident: resObj, settlement };
  }

  if (sub === 'dm_set_building') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can add or set settlement buildings.' };
    const bType = String(payload.buildingType || '') as SettlementBuildingType;
    if (!VALID_BUILDING_TYPES.includes(bType)) {
      return { status: 400, error: 'Unknown settlement building type.' };
    }
    const level = Math.max(1, Math.min(3, Math.trunc(Number(payload.level || 1))));
    const bp = BUILDING_BLUEPRINTS[bType];
    const spec = bp.levels[level - 1];
    const now = new Date().toISOString();

    if (bType === 'shrine') {
      settlement.shrineUnlocked = true;
    }
    if (!Array.isArray(settlement.buildings)) settlement.buildings = [];
    let existing = settlement.buildings.find((b) => b.type === bType);
    if (!existing) {
      existing = {
        id: `bld-${bType}-${Date.now().toString(36)}`,
        type: bType,
        ...(payload.districtId ? { districtId: String(payload.districtId) } : {}),
        level,
        targetLevel: level,
        status: 'active',
        fundedGold: spec.requiredGold,
        requiredGold: spec.requiredGold,
        fundedManaStones: spec.requiredManaStones,
        requiredManaStones: spec.requiredManaStones,
        beatsCompleted: spec.beatsRequired,
        beatsRequired: spec.beatsRequired,
        startedAt: now,
        completedAt: now,
      };
      settlement.buildings.push(existing);
    } else {
      if (payload.districtId !== undefined) {
        existing.districtId = payload.districtId ? String(payload.districtId) : undefined;
      }
      existing.level = level;
      existing.targetLevel = level;
      existing.status = 'active';
      existing.fundedGold = spec.requiredGold;
      existing.requiredGold = spec.requiredGold;
      existing.fundedManaStones = spec.requiredManaStones;
      existing.requiredManaStones = spec.requiredManaStones;
      existing.beatsCompleted = spec.beatsRequired;
      existing.beatsRequired = spec.beatsRequired;
      existing.completedAt = now;
    }

    pushSystemToast(ctx, {
      title: 'SETTLEMENT BUILDING READY!',
      message: `DM established ${bp.name} (Lv ${level}) in ${settlement.name}.`,
      category: 'loot',
    });
    commitState(ctx);
    return { ok: true, building: existing, settlement };
  }

  if (sub === 'dm_remove_building') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can remove settlement buildings.' };
    const bType = String(payload.buildingType || '') as SettlementBuildingType;
    if (!VALID_BUILDING_TYPES.includes(bType)) {
      return { status: 400, error: 'Unknown settlement building type.' };
    }
    const prevCount = (settlement.buildings || []).length;
    settlement.buildings = (settlement.buildings || []).filter((b) => b.type !== bType);
    if (settlement.buildings.length === prevCount) {
      return { status: 404, error: 'Building not found in this settlement.' };
    }
    const plot = SETTLEMENT_PLOTS[bType];
    if (settlement.playerPositions && plot) {
      for (const tok of Object.values(settlement.playerPositions)) {
        if (tok.insideBuilding === bType) {
          tok.insideBuilding = null;
          tok.x = plot.doorX;
          tok.y = plot.doorY;
          tok.path = [{ x: plot.doorX, y: plot.doorY }];
        }
      }
    }
    const bpName = BUILDING_BLUEPRINTS[bType]?.name || bType;
    pushSystemToast(ctx, {
      title: 'BUILDING REMOVED',
      message: `DM removed ${bpName} from ${settlement.name}.`,
      category: 'warning',
    });
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_delete_settlement') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can delete settlements.' };
    if (settlement.id === 'settlement-primary' || (ctx.state.settlements || []).length <= 1) {
      return { status: 400, error: 'Cannot delete the primary party settlement.' };
    }
    ctx.state.settlements = (ctx.state.settlements || []).filter((s) => s.id !== settlement.id);
    for (const other of ctx.state.settlements) {
      if (Array.isArray(other.relations)) {
        other.relations = other.relations.filter((r) => r.targetSettlementId !== settlement.id);
      }
    }
    commitState(ctx);
    return { ok: true, deletedId: settlement.id };
  }

  if (sub === 'dm_remove_resident') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can remove residents.' };
    const residentId = String(payload.residentId || '');
    const before = (settlement.residents || []).length;
    settlement.residents = (settlement.residents || []).filter((r) => r.id !== residentId);
    if (settlement.residents.length === before) return { status: 404, error: 'Resident not found.' };
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_add_district') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can add districts.' };
    const name = String(payload.name || '').trim().slice(0, 50);
    if (!name) return { status: 400, error: 'District name is required.' };
    const kind = VALID_DISTRICT_KINDS.includes(String(payload.kind) as CityDistrictKind)
      ? (String(payload.kind) as CityDistrictKind)
      : 'residential';
    settlement.districts = settlement.districts || [];
    const district: CityDistrict = {
      id: `dist-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      kind,
      description: String(payload.description || '').trim().slice(0, 220),
      unlocked: payload.unlocked !== false,
    };
    settlement.districts.push(district);
    commitState(ctx);
    return { ok: true, district, settlement };
  }

  if (sub === 'dm_update_district') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can update districts.' };
    const districtId = String(payload.districtId || '');
    const district = (settlement.districts || []).find((d) => d.id === districtId);
    if (!district) return { status: 404, error: 'District not found.' };
    if (payload.name !== undefined) district.name = String(payload.name).trim().slice(0, 50) || district.name;
    if (payload.kind !== undefined && VALID_DISTRICT_KINDS.includes(String(payload.kind) as CityDistrictKind)) {
      district.kind = String(payload.kind) as CityDistrictKind;
    }
    if (payload.description !== undefined) district.description = String(payload.description).trim().slice(0, 220);
    if (payload.unlocked !== undefined) district.unlocked = Boolean(payload.unlocked);
    commitState(ctx);
    return { ok: true, district, settlement };
  }

  if (sub === 'dm_remove_district') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can remove districts.' };
    const districtId = String(payload.districtId || '');
    const list = settlement.districts || [];
    if (list.length <= 1) return { status: 400, error: 'A city must keep at least one district.' };
    const next = list.filter((d) => d.id !== districtId);
    if (next.length === list.length) return { status: 404, error: 'District not found.' };
    settlement.districts = next;
    const fallbackDistrictId = next[0].id;
    for (const b of settlement.buildings || []) {
      if (b.districtId === districtId) b.districtId = fallbackDistrictId;
    }
    for (const r of settlement.residents || []) {
      if (r.districtId === districtId) r.districtId = fallbackDistrictId;
    }
    for (const roy of settlement.royalties || []) {
      if (roy.districtId === districtId) roy.districtId = fallbackDistrictId;
    }
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_add_royalty') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can add royalties.' };
    const name = String(payload.name || '').trim().slice(0, 50);
    if (!name) return { status: 400, error: 'Royalty name is required.' };
    const role = VALID_ROYALTY_ROLES.includes(String(payload.role) as CityRoyaltyRole)
      ? (String(payload.role) as CityRoyaltyRole)
      : 'noble';
    const disposition = VALID_DISPOSITIONS.includes(String(payload.disposition) as CityDisposition)
      ? (String(payload.disposition) as CityDisposition)
      : 'neutral';
    const defaultDist = settlement.districts?.[0]?.id || 'dist-royal';
    const royalty: CityRoyalty = {
      id: `roy-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      title: String(payload.title || 'Noble').trim().slice(0, 50),
      ...(payload.house ? { house: String(payload.house).trim().slice(0, 50) } : {}),
      role,
      disposition,
      dialogue: String(payload.dialogue || `Greetings, Adventurers.`).trim().slice(0, 240),
      districtId: String(payload.districtId || defaultDist),
    };
    settlement.royalties = settlement.royalties || [];
    settlement.royalties.push(royalty);
    commitState(ctx);
    return { ok: true, royalty, settlement };
  }

  if (sub === 'dm_update_royalty') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can update royalties.' };
    const royaltyId = String(payload.royaltyId || '');
    const royalty = (settlement.royalties || []).find((r) => r.id === royaltyId);
    if (!royalty) return { status: 404, error: 'Royalty not found.' };
    if (payload.name !== undefined) royalty.name = String(payload.name).trim().slice(0, 50) || royalty.name;
    if (payload.title !== undefined) royalty.title = String(payload.title).trim().slice(0, 50) || royalty.title;
    if (payload.house !== undefined) royalty.house = String(payload.house).trim().slice(0, 50) || undefined;
    if (payload.role !== undefined && VALID_ROYALTY_ROLES.includes(String(payload.role) as CityRoyaltyRole)) {
      royalty.role = String(payload.role) as CityRoyaltyRole;
    }
    if (payload.disposition !== undefined && VALID_DISPOSITIONS.includes(String(payload.disposition) as CityDisposition)) {
      royalty.disposition = String(payload.disposition) as CityDisposition;
    }
    if (payload.dialogue !== undefined) royalty.dialogue = String(payload.dialogue).trim().slice(0, 240);
    if (payload.districtId !== undefined) royalty.districtId = String(payload.districtId);
    commitState(ctx);
    return { ok: true, royalty, settlement };
  }

  if (sub === 'dm_remove_royalty') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can remove royalties.' };
    const royaltyId = String(payload.royaltyId || '');
    const before = (settlement.royalties || []).length;
    settlement.royalties = (settlement.royalties || []).filter((r) => r.id !== royaltyId);
    if (settlement.royalties.length === before) return { status: 404, error: 'Royalty not found.' };
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_update_city_economy') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can manage city economy & decrees.' };
    const econ = settlement.economy || {
      taxRatePct: 10,
      treasuryGold: 800,
      standing: 0,
      standingTier: 'Neutral' as const,
      prosperity: 'Stable' as const,
      activeDecree: null,
    };
    if (payload.taxRatePct !== undefined) {
      econ.taxRatePct = Math.max(0, Math.min(50, Math.round(Number(payload.taxRatePct) || 0)));
    }
    if (payload.treasuryGold !== undefined) {
      econ.treasuryGold = Math.max(0, Math.round(Number(payload.treasuryGold) || 0));
    }
    if (payload.standing !== undefined) {
      econ.standing = Math.max(-100, Math.min(100, Math.round(Number(payload.standing) || 0)));
      econ.standingTier = computeStandingTier(econ.standing);
    }
    if (payload.prosperity !== undefined && VALID_PROSPERITIES.includes(String(payload.prosperity) as CityProsperity)) {
      econ.prosperity = String(payload.prosperity) as CityProsperity;
    }
    if (payload.clearDecree) {
      econ.activeDecree = null;
    } else if (payload.activeDecree && typeof payload.activeDecree === 'object') {
      const rawD = payload.activeDecree as Record<string, unknown>;
      const title = String(rawD.title || '').trim().slice(0, 60);
      if (title) {
        econ.activeDecree = {
          id: String(rawD.id || `decree-${Date.now().toString(36)}`),
          title,
          effectText: String(rawD.effectText || '').trim().slice(0, 180),
          taxDeltaPct: rawD.taxDeltaPct !== undefined ? Number(rawD.taxDeltaPct) : undefined,
          priceDeltaPct: rawD.priceDeltaPct !== undefined ? Number(rawD.priceDeltaPct) : undefined,
          issuedAt: new Date().toISOString(),
        };
      }
    }
    settlement.economy = econ;
    commitState(ctx);
    return { ok: true, economy: econ, settlement };
  }

  if (sub === 'dm_upsert_city_relation') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can manage inter-city relations.' };
    const targetId = String(payload.targetSettlementId || '');
    if (!targetId || targetId === settlement.id) {
      return { status: 400, error: 'Choose a different target settlement or city.' };
    }
    const target = (ctx.state.settlements || []).find((s) => s.id === targetId);
    if (!target) return { status: 404, error: 'Target settlement not found.' };
    const status = VALID_RELATION_STATUSES.includes(String(payload.status) as CityRelationStatus)
      ? (String(payload.status) as CityRelationStatus)
      : 'neutral';
    const note = payload.note ? String(payload.note).trim().slice(0, 180) : undefined;

    settlement.relations = settlement.relations || [];
    const existing = settlement.relations.find((r) => r.targetSettlementId === targetId);
    if (existing) {
      existing.status = status;
      existing.note = note;
    } else {
      settlement.relations.push({ targetSettlementId: targetId, status, ...(note ? { note } : {}) });
    }

    if (payload.bidirectional) {
      target.relations = target.relations || [];
      const rev = target.relations.find((r) => r.targetSettlementId === settlement.id);
      if (rev) {
        rev.status = status;
        rev.note = note;
      } else {
        target.relations.push({ targetSettlementId: settlement.id, status, ...(note ? { note } : {}) });
      }
    }

    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_remove_city_relation') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can remove inter-city relations.' };
    const targetId = String(payload.targetSettlementId || '');
    settlement.relations = (settlement.relations || []).filter((r) => r.targetSettlementId !== targetId);
    commitState(ctx);
    return { ok: true, settlement };
  }

  // --- DM NOBLE FACTIONS & INFLUENCE (PHASE 4) ---
  if (sub === 'dm_upsert_faction') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can manage city factions.' };
    settlement.factions = settlement.factions || [];
    const factionId = payload.factionId ? String(payload.factionId) : '';
    const existing = factionId ? settlement.factions.find((f) => f.id === factionId) : undefined;
    const rawStance = String(payload.stance || existing?.stance || 'loyalist') as CityFactionStance;
    const stance: CityFactionStance = VALID_FACTION_STANCES.includes(rawStance) ? rawStance : 'loyalist';
    if (existing) {
      if (payload.name !== undefined) existing.name = String(payload.name).trim().slice(0, 60) || existing.name;
      if (payload.leaderName !== undefined) existing.leaderName = String(payload.leaderName).trim().slice(0, 60);
      if (payload.stance !== undefined) existing.stance = stance;
      if (payload.influence !== undefined) {
        existing.influence = Math.max(0, Math.min(100, Math.round(Number(payload.influence) || 0)));
      } else if (payload.influenceDelta !== undefined) {
        existing.influence = Math.max(0, Math.min(100, Math.round(existing.influence + Number(payload.influenceDelta || 0))));
      }
      if (payload.agenda !== undefined) existing.agenda = String(payload.agenda).trim().slice(0, 200);
      commitState(ctx);
      return { ok: true, faction: existing, settlement };
    }
    const name = String(payload.name || '').trim().slice(0, 60);
    if (!name) return { status: 400, error: 'Faction name is required.' };
    const faction: CityFaction = {
      id: `fac-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      leaderName: String(payload.leaderName || 'Noble Council').trim().slice(0, 60),
      stance,
      influence: Math.max(0, Math.min(100, Math.round(Number(payload.influence ?? 40)))),
      agenda: String(payload.agenda || '').trim().slice(0, 200),
    };
    settlement.factions.push(faction);
    commitState(ctx);
    return { ok: true, faction, settlement };
  }

  if (sub === 'dm_remove_faction') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can remove city factions.' };
    const factionId = String(payload.factionId || '');
    settlement.factions = (settlement.factions || []).filter((f) => f.id !== factionId);
    commitState(ctx);
    return { ok: true, settlement };
  }

  // --- DM CITY QUESTS & STORY BEAT LINKS (PHASE 3) ---
  if (sub === 'dm_create_quest') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can create city quests.' };
    const title = String(payload.title || '').trim().slice(0, 80);
    if (!title) return { status: 400, error: 'Quest title is required.' };
    const rawType = String(payload.questType || 'royal_commission') as CityQuest['questType'];
    const questType: CityQuest['questType'] = VALID_QUEST_TYPES.includes(rawType) ? rawType : 'royal_commission';
    const rawGiverType = String(payload.giverType || 'royalty') as CityQuest['giverType'];
    const giverType: CityQuest['giverType'] = VALID_QUEST_GIVER_TYPES.includes(rawGiverType) ? rawGiverType : 'royalty';
    const defaultGiver =
      giverType === 'royalty' && settlement.royalties?.[0]
        ? `${settlement.royalties[0].title} ${settlement.royalties[0].name}`
        : giverType === 'npc' && settlement.residents?.[0]
          ? settlement.residents[0].name
          : 'City Quest Board';
    const giverName = String(payload.giverName || defaultGiver).trim().slice(0, 80) || defaultGiver;
    const summary = String(payload.summary || '').trim().slice(0, 400);
    const districtId = payload.districtId ? String(payload.districtId) : undefined;
    const targetSettlementId = payload.targetSettlementId ? String(payload.targetSettlementId) : undefined;
    const rewardGold = Math.max(0, Math.trunc(Number(payload.rewardGold || 0)));
    const rewardXp = Math.max(0, Math.trunc(Number(payload.rewardXp || 0)));
    const rewardStanding = Math.max(-100, Math.min(100, Math.trunc(Number(payload.rewardStanding ?? 10))));

    const quest: CityQuest = {
      id: `quest-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      title,
      giverName,
      giverType,
      ...(districtId ? { districtId } : {}),
      questType,
      summary: summary || `${giverName} has posted a new ${questType.replace('_', ' ')} for Adventurers.`,
      ...(targetSettlementId ? { targetSettlementId } : {}),
      rewardGold,
      rewardXp,
      rewardStanding,
      status: 'available',
      acceptedBy: [],
      createdAt: new Date().toISOString(),
    };
    settlement.quests = settlement.quests || [];
    settlement.quests.push(quest);

    pushSystemToast(ctx, {
      title: questType === 'royal_commission' ? 'ROYAL COMMISSION POSTED!' : 'NEW CITY QUEST!',
      message: `${giverName} in ${settlement.name} posted "${quest.title}".`,
      category: 'info',
    });
    recordChronicleEvent(ctx.state, {
      floor: settlement.floor || 1,
      category: 'story',
      actor: giverName,
      summary: `Posted ${questType.replace('_', ' ')} "${quest.title}" in ${settlement.name} (${rewardGold}G, ${rewardXp} XP, ${rewardStanding >= 0 ? `+${rewardStanding}` : rewardStanding} Standing).`,
    });
    commitState(ctx);
    return { ok: true, quest, settlement };
  }

  if (sub === 'dm_update_quest_status') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can update quest status.' };
    const questId = String(payload.questId || '');
    const quest = (settlement.quests || []).find((q) => q.id === questId);
    if (!quest) return { status: 404, error: 'City quest not found.' };
    const nextStatus = String(payload.status || '') as CityQuest['status'];
    if (!VALID_QUEST_STATUSES.includes(nextStatus)) {
      return { status: 400, error: 'Invalid quest status.' };
    }

    const wasCompleted = quest.status === 'completed';
    quest.status = nextStatus;

    if (nextStatus === 'completed' && !wasCompleted && !quest.rewardsGranted) {
      quest.rewardsGranted = true;
      const acceptedIds = (quest.acceptedBy || []).filter((id) => Boolean(ctx.state.characters[id]));
      const recipients =
        acceptedIds.length > 0
          ? acceptedIds.map((id) => ctx.state.characters[id]).filter(Boolean)
          : Object.values(ctx.state.characters);

      for (const recipient of recipients) {
        recipient.currency = recipient.currency || { gold: 0, manaStones: 0 };
        if (quest.rewardGold > 0) {
          recipient.currency.gold = Number(recipient.currency.gold || 0) + quest.rewardGold;
        }
        if (quest.rewardXp > 0) {
          grantXpToCharacter(ctx.state, recipient, quest.rewardXp);
        }
        syncCharacterDerived(ctx, recipient.id);
        logPlayerHistory(
          ctx.state,
          recipient.id,
          'loot',
          `Completed city quest "${quest.title}" in ${settlement.name} (+${quest.rewardGold}G, +${quest.rewardXp} XP)`,
        );
      }

      if (settlement.economy && quest.rewardStanding !== 0) {
        settlement.economy.standing = Math.max(
          -100,
          Math.min(100, Number(settlement.economy.standing || 0) + quest.rewardStanding),
        );
        settlement.economy.standingTier = computeStandingTier(settlement.economy.standing);
      }

      // Cross-City Diplomatic Ripple: completing a quest against a rival/at-war target city
      if (quest.targetSettlementId) {
        const targetCity = (ctx.state.settlements || []).find((s) => s.id === quest.targetSettlementId);
        const rel = (settlement.relations || []).find((r) => r.targetSettlementId === quest.targetSettlementId);
        if (targetCity && targetCity.economy && (!rel || rel.status === 'rival' || rel.status === 'at_war')) {
          targetCity.economy.standing = Math.max(-100, Number(targetCity.economy.standing || 0) - 20);
          targetCity.economy.standingTier = computeStandingTier(targetCity.economy.standing);
          targetCity.economy.treasuryGold = Math.max(0, Number(targetCity.economy.treasuryGold || 0) - 100);
          recordChronicleEvent(ctx.state, {
            floor: targetCity.floor || settlement.floor || 1,
            category: 'story',
            actor: settlement.name,
            target: targetCity.name,
            summary: `Diplomatic Ripple: Completing "${quest.title}" weakened ${targetCity.name} (-20 Standing, -100G Treasury).`,
          });
        }
      }

      pushSystemToast(ctx, {
        title: 'CITY QUEST COMPLETED!',
        message: `"${quest.title}" completed! Awarded ${quest.rewardGold}G, ${quest.rewardXp} XP, and ${quest.rewardStanding >= 0 ? `+${quest.rewardStanding}` : quest.rewardStanding} Standing.`,
        category: 'loot',
      });
      recordChronicleEvent(ctx.state, {
        floor: settlement.floor || 1,
        category: 'story',
        actor: 'Dungeon Master',
        summary: `Completed city quest "${quest.title}" in ${settlement.name} — Adventurers earned ${quest.rewardGold}G, ${quest.rewardXp} XP, and ${quest.rewardStanding >= 0 ? `+${quest.rewardStanding}` : quest.rewardStanding} City Standing.`,
      });
    } else if (nextStatus === 'failed') {
      recordChronicleEvent(ctx.state, {
        floor: settlement.floor || 1,
        category: 'story',
        actor: 'Dungeon Master',
        summary: `City quest "${quest.title}" in ${settlement.name} was marked failed.`,
      });
    }

    commitState(ctx);
    return { ok: true, quest, settlement };
  }

  if (sub === 'dm_delete_quest') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can delete city quests.' };
    const questId = String(payload.questId || '');
    settlement.quests = (settlement.quests || []).filter((q) => q.id !== questId);
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'dm_launch_quest_beat') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can launch a Story Beat from a quest.' };
    const questId = String(payload.questId || '');
    const quest = (settlement.quests || []).find((q) => q.id === questId);
    if (!quest) return { status: 404, error: 'City quest not found.' };

    if (quest.linkedBeatId) {
      const existingBeat = (ctx.state.storyBeats || []).find((b) => b.id === quest.linkedBeatId);
      if (existingBeat) {
        return { ok: true, beat: existingBeat, quest, settlement };
      }
    }

    const targetCity = quest.targetSettlementId
      ? (ctx.state.settlements || []).find((s) => s.id === quest.targetSettlementId)
      : undefined;
    const beatFloor = Math.max(1, Number(targetCity?.floor || settlement.floor || 1));
    const beatBiome = targetCity?.biome || settlement.biome || 'forest';
    const rawBeatType = payload.beatType === 'combat' || payload.beatType === 'narration' ? payload.beatType : null;
    const beatType: 'combat' | 'narration' =
      rawBeatType || (quest.questType === 'bounty' || Boolean(targetCity) ? 'combat' : 'narration');

    const arena = createDefaultBeatArena(20, 20, ctx.state.characters);
    const occ = new Set(arena.tokens.map((t) => `${t.x},${t.y}`));
    const gen = generateArenaTerrainFromPrompt(
      `${quest.title} ${quest.summary} ${targetCity?.name || settlement.name}`,
      arena.cols,
      arena.rows,
      beatBiome,
      occ,
    );
    arena.biome = gen.biome;
    arena.terrain = gen.terrain;

    const targetClause = targetCity
      ? ` Target: ${targetCity.name} (${targetCity.floor || beatFloor}F ${String(targetCity.biome || beatBiome).toUpperCase()}).`
      : '';
    const presentNow = Boolean(payload.presentNow);
    const beat: StoryBeat = {
      id: `beat-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      order: (ctx.state.storyBeats || []).length + 1,
      floor: beatFloor,
      beatType,
      title: quest.title.slice(0, 80),
      narration: `${quest.summary}${targetClause} Commissioned by ${quest.giverName} of ${settlement.name}.`.slice(0, 800),
      dmSecret: `Spawned from City Quest "${quest.title}" (${settlement.name}). Rewards on completion: ${quest.rewardGold}G, ${quest.rewardXp} XP, ${quest.rewardStanding >= 0 ? `+${quest.rewardStanding}` : quest.rewardStanding} Standing.`.slice(0, 500),
      presented: presentNow,
      status: presentNow ? 'active' : 'upcoming',
      xpReward: 0,
      ...(beatType === 'combat' ? { maxRounds: clampCombatMaxRounds(payload.maxRounds) } : {}),
      arena,
      encounters: [],
      treasures: [],
      prompts: [],
    };
    ctx.state.storyBeats = ctx.state.storyBeats || [];
    ctx.state.storyBeats.push(beat);
    quest.linkedBeatId = beat.id;

    pushSystemToast(ctx, {
      title: 'QUEST STORY BEAT LAUNCHED!',
      message: `Created ${beatFloor}F ${beatType === 'combat' ? 'Combat' : 'Story'} Beat "${beat.title}" from ${settlement.name}.`,
      category: 'info',
    });
    recordChronicleEvent(ctx.state, {
      floor: beatFloor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'story',
      actor: 'Dungeon Master',
      summary: `Launched ${beatFloor}F Story Beat "${beat.title}" from ${settlement.name} quest by ${quest.giverName}.`,
    });
    commitState(ctx);
    return { ok: true, beat, quest, settlement };
  }

  // --- PLAYER & BEAT ACTIONS ---
  if (sub === 'accept_city_quest') {
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'accept a city quest',
    );
    if (error || !ch) return error!;
    const questId = String(payload.questId || '');
    const quest = (settlement.quests || []).find((q) => q.id === questId);
    if (!quest) return { status: 404, error: 'City quest not found.' };
    if (quest.status === 'completed' || quest.status === 'failed') {
      return { status: 400, error: `Quest "${quest.title}" is already ${quest.status}.` };
    }
    quest.acceptedBy = quest.acceptedBy || [];
    if (!quest.acceptedBy.includes(ch.id)) {
      quest.acceptedBy.push(ch.id);
    }
    quest.status = 'accepted';
    logPlayerHistory(ctx.state, ch.id, 'system', `Accepted city quest "${quest.title}" from ${quest.giverName} in ${settlement.name}`);
    recordChronicleEvent(ctx.state, {
      floor: settlement.floor || 1,
      category: 'story',
      actor: ch.name,
      target: quest.giverName,
      summary: `${ch.name} accepted "${quest.title}" from ${quest.giverName} in ${settlement.name}.`,
    });
    pushSystemToast(ctx, {
      title: 'QUEST ACCEPTED!',
      message: `${ch.name} accepted "${quest.title}" from ${quest.giverName}.`,
      category: 'info',
    });
    commitState(ctx);
    return { ok: true, quest, settlement };
  }

  if (sub === 'petition_royalty') {
    if (settlement.kind !== 'city' || !settlement.economy) {
      return { status: 400, error: 'Royal petitions are only available in Biome Cities.' };
    }
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'petition the royal court',
    );
    if (error || !ch) return error!;
    ch.currency = ch.currency || { gold: 0, manaStones: 0 };

    const petitionType = String(payload.petitionType || 'donate_treasury');
    const royaltyId = payload.royaltyId ? String(payload.royaltyId) : '';
    const royalty = (settlement.royalties || []).find((r) => r.id === royaltyId) || settlement.royalties?.[0];
    const rulerLabel = royalty ? `${royalty.title} ${royalty.name}` : 'Royal Court';

    if (petitionType === 'donate_treasury') {
      const amount = Math.max(10, Math.min(500, Math.trunc(Number(payload.amount || 25))));
      if (Number(ch.currency.gold || 0) < amount) {
        return { status: 400, error: `Not enough Gold for royal tribute (need ${amount}G, have ${ch.currency.gold}G).` };
      }
      ch.currency.gold -= amount;
      settlement.economy.treasuryGold = Number(settlement.economy.treasuryGold || 0) + amount;
      const standingGain = Math.max(4, Math.min(25, Math.round(amount / 3)));
      settlement.economy.standing = Math.min(100, Number(settlement.economy.standing || 0) + standingGain);
      settlement.economy.standingTier = computeStandingTier(settlement.economy.standing);

      // Boost matching or lead faction influence
      const targetFaction =
        (settlement.factions || []).find((f) => f.id === String(payload.factionId || '')) ||
        (settlement.factions || []).find((f) => royalty?.house && f.name.toLowerCase().includes(royalty.house.toLowerCase())) ||
        settlement.factions?.[0];
      if (targetFaction) {
        targetFaction.influence = Math.min(100, targetFaction.influence + 8);
      }

      logPlayerHistory(ctx.state, ch.id, 'system', `Offered ${amount}G tribute to ${rulerLabel} in ${settlement.name} (+${standingGain} Standing)`);
      recordChronicleEvent(ctx.state, {
        floor: settlement.floor || 1,
        category: 'town',
        actor: ch.name,
        target: rulerLabel,
        summary: `${ch.name} donated ${amount}G to ${settlement.name}'s treasury (+${standingGain} Standing -> ${settlement.economy.standingTier}).`,
      });
      pushSystemToast(ctx, {
        title: 'ROYAL TRIBUTE ACCEPTED',
        message: `${ch.name} offered ${amount}G to ${rulerLabel} (+${standingGain} Standing)!`,
        category: 'loot',
      });
      commitState(ctx);
      return { ok: true, standingGain, settlement, character: ch };
    }

    if (petitionType === 'tax_relief') {
      const tier = settlement.economy.standingTier || computeStandingTier(settlement.economy.standing);
      if (tier !== 'Honored' && tier !== 'Exalted') {
        return { status: 403, error: `Tax relief petitions require Honored or Exalted standing (currently ${tier}).` };
      }
      if (settlement.economy.taxRatePct <= 5) {
        return { status: 400, error: `${settlement.name}'s tax rate is already at the minimum (5%).` };
      }
      settlement.economy.taxRatePct = Math.max(5, settlement.economy.taxRatePct - 2);
      settlement.economy.standing = Math.max(-100, settlement.economy.standing - 5);
      settlement.economy.standingTier = computeStandingTier(settlement.economy.standing);
      const merchFaction = (settlement.factions || []).find((f) => f.stance === 'mercantile');
      if (merchFaction) merchFaction.influence = Math.min(100, merchFaction.influence + 6);

      logPlayerHistory(ctx.state, ch.id, 'system', `Petitioned ${rulerLabel} for tax relief in ${settlement.name} (Tax now ${settlement.economy.taxRatePct}%)`);
      recordChronicleEvent(ctx.state, {
        floor: settlement.floor || 1,
        category: 'town',
        actor: ch.name,
        target: rulerLabel,
        summary: `${ch.name} petitioned ${rulerLabel} for tax relief in ${settlement.name} (Tax -> ${settlement.economy.taxRatePct}%).`,
      });
      pushSystemToast(ctx, {
        title: 'TAX RELIEF GRANTED!',
        message: `${rulerLabel} lowered ${settlement.name}'s tax rate to ${settlement.economy.taxRatePct}%!`,
        category: 'info',
      });
      commitState(ctx);
      return { ok: true, settlement, character: ch };
    }

    return { status: 400, error: `Unknown petitionType: ${petitionType}` };
  }

  if (sub === 'claim_royalty_turn_in') {
    const royaltyId = String(payload.royaltyId || '').trim();
    const royalty = (settlement.royalties || []).find((r) => r.id === royaltyId);
    if (!royalty) return { status: 404, error: 'City ruler not found.' };
    royalty.pendingTurnIns = royalty.pendingTurnIns || [];
    const turnInId = payload.turnInId ? String(payload.turnInId).trim() : '';
    const turnIn = turnInId
      ? royalty.pendingTurnIns.find((t) => t.id === turnInId)
      : royalty.pendingTurnIns.find((t) => !t.claimed) || royalty.pendingTurnIns[0];
    if (!turnIn) return { status: 404, error: 'Royal turn-in not found.' };

    if (turnIn.claimed) {
      return { ok: true, alreadyClaimed: true, settlement, royalty, turnIn };
    }

    turnIn.claimed = true;
    turnIn.claimedAt = new Date().toISOString();
    const unlockedLabels = grantUnlockRewardList(
      ctx,
      turnIn.rewards || [],
      turnIn.sourceBeatTitle || settlement.name,
      turnIn.sourceBeatId || turnIn.id,
      settlement.floor || 1,
    );
    royalty.disposition = 'allied';
    const rulerLabel = `${royalty.title ? `${royalty.title} ` : ''}${royalty.name}`.trim();

    pushSystemToast(ctx, {
      title: 'ROYAL BLESSING RECEIVED!',
      message: `${rulerLabel}: ${unlockedLabels.join(' • ') || 'Royal favor bestowed!'}`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: settlement.floor || 1,
      beatId: turnIn.sourceBeatId,
      beatTitle: turnIn.sourceBeatTitle,
      category: 'story',
      actor: rulerLabel,
      summary: `Spoke with ${rulerLabel} in ${settlement.name} and claimed: ${unlockedLabels.join(', ') || 'Royal Blessing'}.`,
    });
    commitState(ctx);
    return { ok: true, alreadyClaimed: false, unlockedLabels, settlement, royalty, turnIn };
  }

  if (sub === 'transport_party') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can transport the party.' };
    if (payload.settlementId && settlement.id !== String(payload.settlementId)) {
      return { status: 404, error: 'Target settlement not found.' };
    }
    const now = new Date().toISOString();
    const requestedDist =
      typeof payload.districtId === 'string' && payload.districtId.trim() ? payload.districtId.trim() : undefined;
    const targetDist =
      settlement.kind === 'city'
        ? requestedDist ||
          settlement.districts?.find((d) => d.unlocked)?.id ||
          settlement.districts?.[0]?.id
        : undefined;

    const isVisitor = ctx.state.settlements?.[0]?.id !== settlement.id;
    settlement.playerPositions = settlement.playerPositions || {};
    const partyChars = getActivePartyAdventurers(ctx.state);
    const chars = partyChars.length > 0 ? partyChars : Object.values(ctx.state.characters || {});
    chars.forEach((member, idx) => {
      if (!member) return;
      for (const other of ctx.state.settlements || []) {
        if (other.id !== settlement.id && other.playerPositions?.[member.id]) {
          delete other.playerPositions[member.id];
        }
      }
      const x = Math.max(1, Math.min(SETTLEMENT_MAP_COLS - 2, SETTLEMENT_VISITOR_GATE.x - 1 + (idx % 3)));
      const y = Math.max(2, Math.min(SETTLEMENT_MAP_ROWS - 2, SETTLEMENT_VISITOR_GATE.y - 1 - Math.floor(idx / 3)));
      settlement.playerPositions![member.id] = {
        characterId: member.id,
        name: member.name,
        ...(targetDist ? { districtId: targetDist } : {}),
        x,
        y,
        path: [{ x, y }],
        movedAt: now,
        isVisitor,
        insideBuilding: null,
      };
    });

    const bannerText = String(payload.bannerText || `Adventurers arrived in ${settlement.name}!`)
      .trim()
      .slice(0, 160);
    ctx.state.session.partyNavigation = {
      id: `nav-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`,
      targetTab: 'settlement',
      settlementId: settlement.id,
      ...(targetDist ? { districtId: targetDist } : {}),
      bannerText,
      triggeredAt: now,
    };

    pushSystemToast(ctx, {
      title: 'PARTY TRANSPORTED!',
      message: bannerText,
      category: 'info',
    });
    commitState(ctx);
    return { ok: true, settlement, partyNavigation: ctx.state.session.partyNavigation };
  }

  if (sub === 'stage_cutscene') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can stage settlement cutscenes.' };
    if (payload.settlementId && settlement.id !== String(payload.settlementId)) {
      return { status: 404, error: 'Target settlement not found.' };
    }
    const { cutscene, visitor } = applySettlementCutscene(ctx, settlement, payload, 'staged');
    commitState(ctx);
    return { ok: true, settlement, cutscene, visitor };
  }

  if (sub === 'present_cutscene') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can present settlement cutscenes.' };
    if (payload.settlementId && settlement.id !== String(payload.settlementId)) {
      return { status: 404, error: 'Target settlement not found.' };
    }
    const now = new Date().toISOString();
    const stagedMatch =
      settlement.activeCutscene &&
      settlement.activeCutscene.status === 'staged' &&
      (!payload.cutsceneId || settlement.activeCutscene.id === String(payload.cutsceneId)) &&
      !payload.presetId &&
      !payload.visitorName &&
      !payload.questOffer;

    if (stagedMatch && settlement.activeCutscene) {
      const cutscene = settlement.activeCutscene;
      const visitor = (settlement.eventVisitors || []).find((v) => v.id === cutscene.visitorId);
      const endCell = cutscene.path[cutscene.path.length - 1];
      if (visitor && endCell) {
        visitor.x = endCell.x;
        visitor.y = endCell.y;
        visitor.trailTiles = cutscene.path.map((pt) => ({ ...pt }));
      }
      activateCutscenePlayback(ctx, settlement, cutscene, visitor?.name || 'A visitor', now);
      commitState(ctx);
      return { ok: true, settlement, cutscene, visitor, partyNavigation: ctx.state.session.partyNavigation };
    }

    const { cutscene, visitor } = applySettlementCutscene(ctx, settlement, payload, 'playing');
    commitState(ctx);
    return { ok: true, settlement, cutscene, visitor, partyNavigation: ctx.state.session.partyNavigation };
  }

  if (sub === 'vote_visitor_quest') {
    if (payload.settlementId && settlement.id !== String(payload.settlementId)) {
      return { status: 404, error: 'Target settlement not found.' };
    }
    const visitorId = String(payload.visitorId || '').trim();
    const visitor = (settlement.eventVisitors || []).find((v) => v.id === visitorId);
    if (!visitor) return { status: 404, error: 'Settlement visitor not found.' };

    const forceAccept = isDm && Boolean(payload.forceAccept);
    if (!forceAccept) {
      const auth = resolveAuthorizedCharacter(
        ctx,
        typeof payload.characterId === 'string' ? payload.characterId : undefined,
        'respond to visitor quests',
      );
      if (auth.error) return auth.error;
      const ch = auth.ch!;
      const vote: 'accept' | 'decline' = payload.vote === 'decline' ? 'decline' : 'accept';
      visitor.votes = visitor.votes || {};
      visitor.votes[ch.id] = vote;
    }

    const activeParty = getActivePartyAdventurers(ctx.state);
    const partyIds = activeParty.length > 0 ? activeParty.map((c) => c.id) : Object.keys(ctx.state.characters || {});
    let acceptCount = 0;
    let declineCount = 0;
    let votedCount = 0;
    for (const id of partyIds) {
      const v = visitor.votes?.[id];
      if (v === 'accept') {
        acceptCount += 1;
        votedCount += 1;
      } else if (v === 'decline') {
        declineCount += 1;
        votedCount += 1;
      }
    }

    const consensusReached =
      forceAccept ||
      (partyIds.length > 0 && votedCount >= partyIds.length && acceptCount >= declineCount) ||
      (partyIds.length === 0 && Object.values(visitor.votes || {}).some((v) => v === 'accept'));

    let mainQuest = (ctx.state.mainQuests || []).find(
      (q) => q.id === visitor.spawnedQuestId || q.linkedVisitorId === visitor.id,
    );

    if (consensusReached) {
      if (settlement.activeCutscene?.visitorId === visitor.id && settlement.activeCutscene.status === 'playing') {
        settlement.activeCutscene.status = 'completed';
      }
      if (!visitor.questAccepted) {
        visitor.questAccepted = true;
        if (visitor.questOffer) {
          mainQuest = createMainQuestFromVisitorOffer(ctx, settlement.floor || 1, visitor.id, visitor.questOffer);
          visitor.spawnedQuestId = mainQuest.id;
          pushSystemToast(ctx, {
            title: `MAIN QUEST ACCEPTED: ${mainQuest.title.toUpperCase()}`,
            message: `The party agreed to aid ${visitor.name}. Pinned as active Main Quest.`,
            category: 'story',
          });
          recordChronicleEvent(ctx.state, {
            floor: settlement.floor || 1,
            category: 'story',
            actor: visitor.name,
            summary: `Main Quest Accepted: ${mainQuest.title} — ${visitor.name} warned the Adventurers${mainQuest.factionTag ? ` of ${mainQuest.factionTag}` : ''}.`,
          });
        }
      }
    }

    commitState(ctx);
    return {
      ok: true,
      settlement,
      visitor,
      ...(mainQuest ? { mainQuest } : {}),
    };
  }

  if (sub === 'complete_cutscene') {
    if (payload.settlementId && settlement.id !== String(payload.settlementId)) {
      return { status: 404, error: 'Target settlement not found.' };
    }
    const cutsceneId = String(payload.cutsceneId || '').trim();
    if (
      settlement.activeCutscene &&
      (!cutsceneId || settlement.activeCutscene.id === cutsceneId) &&
      settlement.activeCutscene.status === 'playing'
    ) {
      settlement.activeCutscene.status = 'completed';
      commitState(ctx);
    }
    return { ok: true, settlement, cutscene: settlement.activeCutscene || null };
  }

  if (sub === 'dismiss_visitor') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can dismiss visitors.' };
    if (payload.settlementId && settlement.id !== String(payload.settlementId)) {
      return { status: 404, error: 'Target settlement not found.' };
    }
    const visitorId = String(payload.visitorId || '').trim();
    settlement.eventVisitors = (settlement.eventVisitors || []).filter((v) => v.id !== visitorId);
    if (settlement.activeCutscene && (!visitorId || settlement.activeCutscene.visitorId === visitorId)) {
      settlement.activeCutscene = null;
    }
    commitState(ctx);
    return { ok: true, settlement };
  }

  if (sub === 'invite_npc') {
    const beatId = String(payload.beatId || '');
    const tokenId = String(payload.tokenId || '');
    const beat = (ctx.state.storyBeats || []).find((b) => b.id === beatId);
    if (!beat?.arena) return { status: 404, error: 'Story beat arena not found.' };
    const npcTok = (beat.arena.tokens || []).find((t) => t.id === tokenId && t.type === 'npc');
    if (!npcTok) return { status: 404, error: 'NPC token not found.' };
    if (!npcTok.recruitable) {
      return { status: 400, error: `${npcTok.name} is not looking to join a settlement.` };
    }
    if (npcTok.recruitedToSettlementId) {
      return { status: 400, error: `${npcTok.name} has already joined a settlement!` };
    }

    const actorName =
      ctx.characterId && ctx.state.characters[ctx.characterId]
        ? ctx.state.characters[ctx.characterId].name
        : 'Dungeon Master';
    const role = npcTok.settlementRole || inferSettlementRoleFromLabel(npcTok.npcRole);
    const resident = {
      id: `res-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name: npcTok.name,
      role,
      iconId: npcTok.iconId,
      dialogue: npcTok.dialogue,
      recruitedBy: actorName,
      recruitedFloor: beat.floor || 1,
      recruitedAt: new Date().toISOString(),
      sourceBeatId: beat.id,
      sourceTokenId: npcTok.id,
    };
    settlement.residents.push(resident);
    npcTok.recruitedToSettlementId = settlement.id;

    pushSystemToast(ctx, {
      title: 'NEW SETTLEMENT RESIDENT!',
      message: `${npcTok.name} (${role.toUpperCase()}) joined ${settlement.name}!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: beat.floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'npc',
      actor: actorName,
      target: npcTok.name,
      summary: `${actorName} recruited ${npcTok.name} (${role}) to live in ${settlement.name}.`,
    });
    commitState(ctx);
    return { ok: true, resident, settlement, beat };
  }

  // --- LIVE 2D TOWN ENTRY, DISTRICT TRAVEL & WALKING (allowed anytime, even during combat) ---
  if (sub === 'enter_settlement' || sub === 'move_in_settlement' || sub === 'travel_district') {
    const { ch, error: authErr } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'walk in the settlement',
    );
    if (authErr || !ch) return authErr!;

    const isVisitor = ctx.state.settlements?.[0]?.id !== settlement.id;
    for (const other of ctx.state.settlements || []) {
      if (other.id !== settlement.id && other.playerPositions?.[ch.id]) {
        delete other.playerPositions[ch.id];
      }
    }
    if (!settlement.playerPositions) settlement.playerPositions = {};

    const isCity = settlement.kind === 'city';
    const districts = settlement.districts || [];
    let tok: SettlementPlayerToken | undefined = settlement.playerPositions[ch.id];

    const resolveCityDistrict = (requestedId?: string | null) => {
      if (!isCity || districts.length === 0) return null;
      if (requestedId) {
        const found = districts.find((d) => d.id === requestedId);
        if (!found) return 'NOT_FOUND' as const;
        if (!found.unlocked && !isDm) return 'LOCKED' as const;
        return found;
      }
      if (tok?.districtId) {
        const existingDist = districts.find((d) => d.id === tok!.districtId && (d.unlocked || isDm));
        if (existingDist) return existingDist;
      }
      return districts.find((d) => d.unlocked) || districts[0];
    };

    if (!tok) {
      let spawn = isVisitor ? SETTLEMENT_VISITOR_GATE : SETTLEMENT_CAMPFIRE_SPOTS[0];
      if (!isVisitor) {
        const occupied = new Set(Object.values(settlement.playerPositions).map((p) => `${p.x},${p.y}`));
        spawn = SETTLEMENT_CAMPFIRE_SPOTS.find((spot) => !occupied.has(`${spot.x},${spot.y}`)) || SETTLEMENT_CAMPFIRE_SPOTS[0];
      }
      const chosen = resolveCityDistrict(payload.districtId ? String(payload.districtId) : null);
      if (chosen === 'NOT_FOUND') return { status: 404, error: 'District not found.' };
      if (chosen === 'LOCKED') return { status: 403, error: 'That district is currently locked.' };

      tok = {
        characterId: ch.id,
        name: ch.name,
        ...(chosen ? { districtId: chosen.id } : {}),
        x: spawn.x,
        y: spawn.y,
        path: [{ x: spawn.x, y: spawn.y }],
        movedAt: new Date().toISOString(),
        isVisitor,
        insideBuilding: null,
      };
      settlement.playerPositions[ch.id] = tok;
    } else {
      tok.name = ch.name;
      tok.isVisitor = isVisitor;
    }

    if (sub === 'enter_settlement') {
      if (isCity && payload.districtId) {
        const chosen = resolveCityDistrict(String(payload.districtId));
        if (chosen === 'NOT_FOUND') return { status: 404, error: 'District not found.' };
        if (chosen === 'LOCKED') return { status: 403, error: 'That district is currently locked.' };
        if (chosen) tok.districtId = chosen.id;
      } else if (isCity && !tok.districtId) {
        const chosen = resolveCityDistrict(null);
        if (chosen && chosen !== 'NOT_FOUND' && chosen !== 'LOCKED') {
          tok.districtId = chosen.id;
        }
      }
      commitState(ctx);
      return { ok: true, token: tok, settlement };
    }

    if (sub === 'travel_district') {
      if (!isCity) return { status: 400, error: 'Only Biome Cities have districts to travel between.' };
      const chosen = resolveCityDistrict(payload.districtId ? String(payload.districtId) : '');
      if (chosen === 'NOT_FOUND' || !chosen) return { status: 404, error: 'District not found.' };
      if (chosen === 'LOCKED') return { status: 403, error: 'That district is currently locked.' };
      tok.districtId = chosen.id;
      tok.x = SETTLEMENT_VISITOR_GATE.x;
      tok.y = SETTLEMENT_VISITOR_GATE.y;
      tok.path = [{ x: SETTLEMENT_VISITOR_GATE.x, y: SETTLEMENT_VISITOR_GATE.y }];
      tok.insideBuilding = null;
      tok.movedAt = new Date().toISOString();
      commitState(ctx);
      return { ok: true, token: tok, district: chosen, settlement };
    }

    // move_in_settlement
    const activeDistrictId = isCity ? tok.districtId || districts[0]?.id || null : null;
    let destX = tok.x;
    let destY = tok.y;
    const reqBuilding = payload.buildingType ? (String(payload.buildingType) as SettlementBuildingType) : null;

    if (reqBuilding && VALID_BUILDING_TYPES.includes(reqBuilding) && isSettlementPlotVisible(settlement, reqBuilding, activeDistrictId)) {
      const plot = SETTLEMENT_PLOTS[reqBuilding];
      const bld = (settlement.buildings || []).find((b) => b.type === reqBuilding);
      const isBuilt = Boolean(bld && bld.level >= 1);
      destX = isBuilt ? plot.interiorX : plot.doorX;
      destY = isBuilt ? plot.interiorY : plot.doorY;
    } else {
      const rawX = Math.max(0, Math.min(SETTLEMENT_MAP_COLS - 1, Math.trunc(Number(payload.x ?? tok.x))));
      const rawY = Math.max(0, Math.min(SETTLEMENT_MAP_ROWS - 1, Math.trunc(Number(payload.y ?? tok.y))));
      const tappedPlot = getSettlementPlotAtCell(rawX, rawY, settlement, activeDistrictId);
      if (tappedPlot) {
        const plot = SETTLEMENT_PLOTS[tappedPlot];
        const bld = (settlement.buildings || []).find((b) => b.type === tappedPlot);
        const isBuilt = Boolean(bld && bld.level >= 1);
        destX = isBuilt ? plot.interiorX : plot.doorX;
        destY = isBuilt ? plot.interiorY : plot.doorY;
      } else if (isSettlementCellBlocked(rawX, rawY, settlement, activeDistrictId)) {
        const neighbors = [
          { x: rawX, y: rawY + 1 },
          { x: rawX - 1, y: rawY },
          { x: rawX + 1, y: rawY },
          { x: rawX, y: rawY - 1 },
        ];
        const open = neighbors.find((n) => !isSettlementCellBlocked(n.x, n.y, settlement, activeDistrictId));
        if (!open) {
          return { status: 400, error: 'That tile is blocked.' };
        }
        destX = open.x;
        destY = open.y;
      } else {
        destX = rawX;
        destY = rawY;
      }
    }

    const walkPath = computeSettlementWalkPath(tok.x, tok.y, destX, destY, settlement, activeDistrictId);
    const insideBuilding = getSettlementPlotAtCell(destX, destY, settlement, activeDistrictId);
    tok.x = destX;
    tok.y = destY;
    tok.path = walkPath;
    tok.movedAt = new Date().toISOString();
    tok.insideBuilding = insideBuilding;

    commitState(ctx);
    return { ok: true, token: tok, insideBuilding, settlement };
  }

  // All remaining settlement actions require authorized character & non-combat downtime
  if (!isDm && isPartyInCombat(ctx.state)) {
    return { status: 403, error: 'Settlement workshops cannot be used during active combat!' };
  }

  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'use settlement services',
  );
  if (error || !ch) return error!;
  ch.currency = ch.currency || { gold: 0, manaStones: 0 };

  if (sub === 'start_or_fund_building') {
    const bType = String(payload.buildingType || '') as SettlementBuildingType;
    if (!VALID_BUILDING_TYPES.includes(bType)) {
      return { status: 400, error: 'Unknown settlement building type.' };
    }
    if (bType === 'shrine' && !settlement.shrineUnlocked) {
      return { status: 403, error: 'The Shrine of the Spire is still locked by the Dungeon Master.' };
    }
    const blueprint = BUILDING_BLUEPRINTS[bType];
    let existing = (settlement.buildings || []).find((b) => b.type === bType);
    const buildMods = computeSettlementConstructionModifiers(settlement);

    if (!existing) {
      const spec = blueprint.levels[0];
      const adjusted = applyConstructionModifiers(spec, buildMods);
      existing = {
        id: `bld-${bType}-${Date.now().toString(36)}`,
        type: bType,
        level: 0,
        targetLevel: 1,
        status: 'funding',
        fundedGold: 0,
        requiredGold: adjusted.requiredGold,
        fundedManaStones: 0,
        requiredManaStones: spec.requiredManaStones,
        beatsCompleted: 0,
        beatsRequired: adjusted.beatsRequired,
        startedAt: new Date().toISOString(),
      };
      settlement.buildings.push(existing);
    } else if (existing.status === 'active') {
      if (existing.level >= 3) {
        return { status: 400, error: `${blueprint.name} is already at maximum Level 3!` };
      }
      const nextSpec = blueprint.levels[existing.level];
      const adjusted = applyConstructionModifiers(nextSpec, buildMods);
      existing.targetLevel = nextSpec.level;
      existing.status = 'funding';
      existing.fundedGold = 0;
      existing.requiredGold = adjusted.requiredGold;
      existing.fundedManaStones = 0;
      existing.requiredManaStones = nextSpec.requiredManaStones;
      existing.beatsCompleted = 0;
      existing.beatsRequired = adjusted.beatsRequired;
    } else if (existing.status !== 'funding') {
      return {
        status: 400,
        error: `${blueprint.name} is already under construction (${existing.beatsCompleted}/${existing.beatsRequired} Beat(s) completed).`,
      };
    }

    const remainingGold = Math.max(0, existing.requiredGold - existing.fundedGold);
    const remainingStones = Math.max(0, existing.requiredManaStones - existing.fundedManaStones);
    const addGold = Math.min(remainingGold, Math.max(0, Math.trunc(Number(payload.gold || 0))));
    const addStones = Math.min(remainingStones, Math.max(0, Math.trunc(Number(payload.manaStones || 0))));

    if (addGold > Number(ch.currency.gold || 0)) {
      return { status: 400, error: `Not enough Gold (need ${addGold}G, have ${ch.currency.gold}G).` };
    }
    if (addStones > Number(ch.currency.manaStones || 0)) {
      return { status: 400, error: `Not enough Mana Stones (need ${addStones}, have ${ch.currency.manaStones}).` };
    }

    ch.currency.gold = Number(ch.currency.gold || 0) - addGold;
    ch.currency.manaStones = Number(ch.currency.manaStones || 0) - addStones;
    existing.fundedGold += addGold;
    existing.fundedManaStones += addStones;

    if (existing.fundedGold >= existing.requiredGold && existing.fundedManaStones >= existing.requiredManaStones) {
      existing.status = existing.level > 0 ? 'upgrading' : 'under_construction';
      existing.beatsCompleted = 0;
      pushSystemToast(ctx, {
        title: 'CONSTRUCTION STARTED!',
        message: `${blueprint.name} (Lv ${existing.targetLevel}) is now building in ${settlement.name} — complete ${existing.beatsRequired} Beat(s) to finish!`,
        category: 'info',
      });
      recordChronicleEvent(ctx.state, {
        category: 'story',
        actor: ch.name,
        summary: `Funded ${blueprint.name} Lv ${existing.targetLevel} in ${settlement.name} (${existing.beatsRequired} beat(s) remaining).`,
      });
    }

    commitState(ctx);
    return { ok: true, building: existing, settlement, character: ch };
  }

  if (sub === 'craft_item') {
    const recipe = CRAFTING_RECIPES.find((r) => r.id === String(payload.recipeId || ''));
    if (!recipe) return { status: 404, error: 'Crafting recipe not found.' };

    const eligibility = checkRecipeCityEligibility(recipe, settlement);
    if (!eligibility.allowed) {
      return { status: 403, error: eligibility.reason || 'This specialty recipe is not available in this settlement.' };
    }

    const b = (settlement.buildings || []).find((item) => item.type === recipe.buildingType);
    const bp = BUILDING_BLUEPRINTS[recipe.buildingType];
    if (!b || b.level < recipe.minBuildingLevel) {
      return {
        status: 400,
        error: `${bp.name} Level ${recipe.minBuildingLevel} is required to craft ${recipe.name}!`,
      };
    }
    const resident = findResidentForRole(settlement, bp.roleRequired);
    if (!resident) {
      return {
        status: 400,
        error: `Recruit a ${bp.roleLabel} NPC during a beat to operate ${bp.name}!`,
      };
    }

    const effectiveGoldCost = computeEffectiveGoldCost(recipe.goldCost, settlement);

    if (Number(ch.currency.gold || 0) < effectiveGoldCost) {
      return { status: 400, error: `Not enough Gold (need ${effectiveGoldCost}G, have ${ch.currency.gold}G).` };
    }
    if (Number(ch.currency.manaStones || 0) < recipe.manaStoneCost) {
      return { status: 400, error: `Not enough Mana Stones (need ${recipe.manaStoneCost}).` };
    }

    // Verify all required materials in player inventory
    for (const mat of recipe.materials) {
      const totalQty = (ch.inventory || [])
        .filter((i) => i.name.trim().toLowerCase() === mat.name.trim().toLowerCase())
        .reduce((sum, i) => sum + Number(i.qty || 0), 0);
      if (totalQty < mat.qty) {
        return { status: 400, error: `Missing crafting material: ${mat.qty}× ${mat.name} (have ${totalQty}).` };
      }
    }

    // Deduct Gold, Mana Stones, and materials
    ch.currency.gold -= effectiveGoldCost;
    ch.currency.manaStones -= recipe.manaStoneCost;
    if (settlement.kind === 'city' && settlement.economy && effectiveGoldCost > 0) {
      const taxGain = Math.max(0, Math.round(effectiveGoldCost * (settlement.economy.taxRatePct / 100)));
      settlement.economy.treasuryGold = Number(settlement.economy.treasuryGold || 0) + taxGain;
    }
    for (const mat of recipe.materials) {
      let remaining = mat.qty;
      for (const item of ch.inventory || []) {
        if (remaining <= 0) break;
        if (item.name.trim().toLowerCase() !== mat.name.trim().toLowerCase()) continue;
        const take = Math.min(remaining, Number(item.qty || 0));
        item.qty = Number(item.qty || 0) - take;
        remaining -= take;
      }
      ch.inventory = (ch.inventory || []).filter((i) => Number(i.qty || 0) > 0);
    }

    const crafted = createInventoryItem({
      name: recipe.name,
      category: recipe.category,
      slot: recipe.slot || '',
      qty: 1,
      attackBonus: recipe.attackBonus || 0,
      damageDice: recipe.damageDice || '',
      damageType: recipe.damageType || 'Physical',
      rangeSpaces: recipe.rangeSpaces ?? (recipe.category === 'weapon' ? 1 : 0),
      acBonus: recipe.acBonus || 0,
      drBonus: recipe.drBonus || 0,
      healHp: recipe.healHp || 0,
      healMp: recipe.healMp || 0,
      tier: recipe.minBuildingLevel >= 3 ? 'Legendary' : recipe.minBuildingLevel === 2 ? 'Rare' : 'Uncommon',
      notes: `${recipe.notes} • Crafted by ${resident.name}`,
    });
    ch.inventory.push(crafted);
    logPlayerHistory(ctx.state, ch.id, 'loot', `Crafted ${crafted.name} at ${bp.name} (${resident.name})`);
    recordChronicleEvent(ctx.state, {
      category: 'loot',
      actor: ch.name,
      target: resident.name,
      summary: `${ch.name} had ${resident.name} craft ${crafted.name} at ${settlement.name}.`,
    });
    commitState(ctx);
    return { ok: true, item: crafted, goldPaid: effectiveGoldCost, character: ch, settlement };
  }

  if (sub === 'enchant_equipment') {
    const study = (settlement.buildings || []).find((b) => b.type === 'arcane_study');
    if (!study || study.level < 1) {
      return { status: 400, error: 'An active Arcane Study (Lv 1+) is required to enchant gear.' };
    }
    const enchanter = findResidentForRole(settlement, 'enchanter');
    if (!enchanter) {
      return { status: 400, error: 'Recruit an Enchanter NPC to operate the Arcane Study.' };
    }
    const slot = String(payload.slot || '') as keyof typeof ch.equipment;
    const eqItem = ch.equipment?.[slot];
    if (!eqItem) return { status: 400, error: 'No item equipped in that slot.' };

    const curEnchant = Number((eqItem as { enchantLevel?: number }).enchantLevel || 0);
    if (curEnchant >= study.level) {
      return { status: 400, error: `${eqItem.name} is already enchanted to +${curEnchant} (max for Arcane Study Lv ${study.level}).` };
    }
    const nextTier = curEnchant + 1;
    const goldCost = computeEffectiveGoldCost(30 * nextTier, settlement);
    const stoneCost = nextTier;
    if (Number(ch.currency.gold || 0) < goldCost) {
      return { status: 400, error: `Not enough Gold (need ${goldCost}G).` };
    }
    if (Number(ch.currency.manaStones || 0) < stoneCost) {
      return { status: 400, error: `Not enough Mana Stones (need ${stoneCost}).` };
    }

    ch.currency.gold -= goldCost;
    ch.currency.manaStones -= stoneCost;
    if (settlement.kind === 'city' && settlement.economy && goldCost > 0) {
      const taxGain = Math.max(0, Math.round(goldCost * (settlement.economy.taxRatePct / 100)));
      settlement.economy.treasuryGold = Number(settlement.economy.treasuryGold || 0) + taxGain;
    }
    if (eqItem.type === 'weapon') {
      eqItem.attackBonus = Number(eqItem.attackBonus || 0) + 1;
    } else {
      eqItem.acBonus = Number(eqItem.acBonus || 0) + 1;
    }
    (eqItem as { enchantLevel?: number }).enchantLevel = nextTier;
    const minTier = nextTier >= 3 ? 'Legendary' : nextTier === 2 ? 'Epic' : 'Rare';
    const order = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'];
    if (order.indexOf(eqItem.tier || 'Common') < order.indexOf(minTier)) {
      eqItem.tier = minTier;
    }
    eqItem.name = `${eqItem.name.replace(/\s+\+\d+$/, '')} +${nextTier}`;
    recalculateCharacterAcAndDr(ctx.state, ch);
    syncCharacterDerived(ctx, ch.id);
    logPlayerHistory(ctx.state, ch.id, 'loot', `Enchanted ${eqItem.name} at Arcane Study (${enchanter.name})`);
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || 1),
      category: 'town',
      actor: ch.name,
      summary: `${ch.name} enchanted "${eqItem.name}" (${eqItem.tier || 'Rare'}) at ${settlement.name}'s Arcane Study (${goldCost}G, ${stoneCost} Mana Stone${stoneCost > 1 ? 's' : ''}).`,
    });
    commitState(ctx);
    return { ok: true, character: ch, settlement };
  }

  if (sub === 'rest_at_inn') {
    const inn = (settlement.buildings || []).find((b) => b.type === 'inn');
    if (!inn || inn.level < 1) {
      return { status: 400, error: 'An active Sanctuary Inn is required to rest.' };
    }
    const innkeeper = findResidentForRole(settlement, 'innkeeper');
    const restKey = `round-${ctx.state.combat?.round || 1}-beats-${(ctx.state.storyBeats || []).filter((b) => b.status === 'resolved').length}`;
    settlement.restedCharacterIdsByBeat = settlement.restedCharacterIdsByBeat || {};
    const already = settlement.restedCharacterIdsByBeat[restKey] || [];
    if (already.includes(ch.id)) {
      return { status: 400, error: 'You already rested at the Sanctuary Inn since the last resolved beat!' };
    }
    if (!innkeeper) {
      // Camp-tier Resting Station: restore 50% missing HP/MP without requiring an Innkeeper NPC
      const missingHp = Math.max(0, ch.maxHp - ch.hp);
      const missingMp = Math.max(0, ch.maxMp - ch.mp);
      ch.hp = Math.min(ch.maxHp, ch.hp + Math.ceil(missingHp * 0.5));
      ch.mp = Math.min(ch.maxMp, ch.mp + Math.ceil(missingMp * 0.5));
      settlement.restedCharacterIdsByBeat[restKey] = [...already, ch.id];
      recalculateCharacterAcAndDr(ctx.state, ch);
      restorePetsOnRest(ch, 'short');
      syncCharacterDerived(ctx, ch.id);
      logPlayerHistory(ctx.state, ch.id, 'system', `Camp Rest at ${settlement.name} Resting Station (+50% missing HP/MP)`);
      recordChronicleEvent(ctx.state, {
        floor: Math.max(1, Number(ch.currentFloor) || 1),
        category: 'town',
        actor: ch.name,
        summary: `${ch.name} took a Camp Rest at ${settlement.name}'s Resting Station (50% HP/MP recovery).`,
      });
      commitState(ctx);
      return { ok: true, character: ch, settlement, campRest: true };
    }
    ch.hp = ch.maxHp;
    ch.mp = ch.maxMp;
    const tempBonus = inn.level * 5;
    ch.tempHp = Math.max(Number(ch.tempHp || 0), tempBonus);
    ch.activeEffects = [];
    ch.conditions = [];
    ch.combatPassiveFlags = {};
    settlement.restedCharacterIdsByBeat[restKey] = [...already, ch.id];
    recalculateCharacterAcAndDr(ctx.state, ch);
    restorePetsOnRest(ch, 'long');
    syncCharacterDerived(ctx, ch.id);
    logPlayerHistory(ctx.state, ch.id, 'system', `Rested at ${settlement.name} Sanctuary Inn (Full HP/MP + ${tempBonus} Temp HP)`);
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || 1),
      category: 'town',
      actor: ch.name,
      summary: `${ch.name} rested at ${settlement.name}'s Sanctuary Inn (Full HP/MP + ${tempBonus} Temp HP).`,
    });
    commitState(ctx);
    return { ok: true, character: ch, settlement };
  }

  if (sub === 'pray_at_shrine') {
    if (!settlement.shrineUnlocked) {
      return { status: 403, error: 'The Shrine of the Spire is still locked by the Dungeon Master.' };
    }
    const shrine = (settlement.buildings || []).find((b) => b.type === 'shrine');
    if (!shrine || shrine.level < 1) {
      return { status: 400, error: 'Build the Shrine of the Spire first.' };
    }
    const oracle = findResidentForRole(settlement, 'oracle');
    if (!ch.patronDeityId && settlement.dedicatedDeityId) {
      ch.patronDeityId = settlement.dedicatedDeityId;
      logPlayerHistory(
        ctx.state,
        ch.id,
        'system',
        `Pledged to ${settlement.dedicatedDeityName || settlement.dedicatedDeityId} at ${settlement.name} Shrine`,
      );
    }
    if (!ch.patronDeityId) {
      return { status: 400, error: 'Pledge to a Patron Deity first before praying at the Shrine.' };
    }
    const mode = payload.mode === 'free' ? 'free' : 'offering';
    if (mode === 'free') {
      const blessingTemp = shrine.level >= 2 ? 5 : 3;
      const prevTemp = Number(ch.tempHp || 0);
      if (prevTemp < blessingTemp) {
        ch.tempHp = blessingTemp;
      }
      logPlayerHistory(ctx.state, ch.id, 'system', `Prayed at Shrine of the Spire (Free Blessing • +${blessingTemp} Temp HP)`);
      recordChronicleEvent(ctx.state, {
        category: 'story',
        actor: ch.name,
        summary: `${ch.name} offered a quiet prayer at the Shrine of the Spire.`,
      });
      commitState(ctx);
      return { ok: true, mode: 'free', character: ch, settlement };
    }
    const stoneCost = 1;
    if (Number(ch.currency.manaStones || 0) < stoneCost) {
      return { status: 400, error: 'Need 1 Mana Stone to offer at the Shrine.' };
    }
    ch.currency.manaStones -= stoneCost;
    const favorGain = oracle && shrine.level >= 2 ? 2 : 1;
    ch.favor = Number(ch.favor || 0) + favorGain;
    logPlayerHistory(ctx.state, ch.id, 'system', `Offered 1 Mana Stone at Shrine of the Spire (+${favorGain} Favor)`);
    recordChronicleEvent(ctx.state, {
      category: 'story',
      actor: ch.name,
      summary: `${ch.name} prayed at the Shrine of the Spire (+${favorGain} Deity Favor).`,
    });
    commitState(ctx);
    return { ok: true, mode: 'offering', character: ch, settlement };
  }

  if (sub === 'buy_from_merchant') {
    const merchant = findResidentForRole(settlement, 'merchant');
    if (!merchant) {
      return { status: 400, error: 'Unlock or recruit a Merchant to this settlement first!' };
    }
    if (!settlement.merchantStock || settlement.merchantStock.length === 0) {
      settlement.merchantStock = DEFAULT_MERCHANT_STOCK.map((item) => ({ ...item }));
    }
    const itemId = String(payload.itemId || '').trim();
    const shopItem = (settlement.merchantStock || []).find((item) => item.id === itemId);
    if (!shopItem) {
      return { status: 404, error: 'Merchant item not found.' };
    }
    if (shopItem.stock !== null && shopItem.stock !== undefined && shopItem.stock <= 0) {
      return { status: 400, error: `${shopItem.name} is sold out!` };
    }
    const price = Math.max(1, Math.trunc(Number(shopItem.priceGold || 10)));
    if (Number(ch.currency.gold || 0) < price) {
      return { status: 400, error: `Need ${price} Gold to buy ${shopItem.name}.` };
    }

    ch.currency.gold -= price;
    if (shopItem.stock !== null && shopItem.stock !== undefined) {
      shopItem.stock -= 1;
    }

    if (shopItem.category === 'pet_egg' && shopItem.petTemplateId) {
      const catalog =
        ctx.state.petCatalog && ctx.state.petCatalog.length > 0 ? ctx.state.petCatalog : DEFAULT_PET_CATALOG;
      const tpl = catalog.find((p) => p.id === shopItem.petTemplateId) || catalog[0];
      if (tpl) {
        const pet = createPetFromTemplate(tpl, { level: 1, obtainedFrom: `Hatched from ${merchant.name}` });
        ch.pets = Array.isArray(ch.pets) ? ch.pets : [];
        ch.activePetIds = Array.isArray(ch.activePetIds) ? ch.activePetIds : [];
        ch.pets.push(pet);
        if (ch.activePetIds.length < getMaxActivePets(ch.level)) {
          ch.activePetIds.push(pet.id);
        }
        logPlayerHistory(ctx.state, ch.id, 'loot', `Bought ${shopItem.name} from ${merchant.name} for ${price}g -> Hatched ${pet.name}!`);
        pushSystemToast(ctx, {
          title: 'PET EGG HATCHED!',
          message: `${ch.name} bought ${shopItem.name} and bonded with ${pet.name}!`,
          category: 'loot',
          target: ch.id,
        });
        commitState(ctx);
        return { ok: true, character: ch, settlement, purchased: shopItem, pet };
      }
    }

    ch.inventory = ch.inventory || [];
    const invCategory = shopItem.category === 'gear' ? 'relic' : shopItem.category;
    const invItem = createInventoryItem({
      name: shopItem.name,
      category: invCategory,
      notes: shopItem.description,
      qty: 1,
      ...(shopItem.slot ? { slot: shopItem.slot } : invCategory === 'consumable' ? { slot: '' } : {}),
      ...(shopItem.acBonus ? { acBonus: shopItem.acBonus } : {}),
      ...(shopItem.damageFormula ? { damageDice: shopItem.damageFormula } : {}),
      ...(shopItem.healAmount ? { healHp: shopItem.healAmount } : {}),
      ...(shopItem.mpRestore ? { healMp: shopItem.mpRestore } : {}),
      ...(shopItem.treatIntimacyXp ? { treatIntimacyXp: shopItem.treatIntimacyXp } : {}),
      ...(shopItem.treatTameBonus ? { treatTameBonus: shopItem.treatTameBonus } : {}),
      ...(shopItem.treatHealHp ? { treatHealHp: shopItem.treatHealHp } : {}),
    });
    const normStackCat = (cat?: string) => {
      const c = String(cat || '').trim().toLowerCase();
      return c === 'potion' || c === 'consumable' || c === 'item' ? 'consumable' : c;
    };
    const isStackable = shopItem.category !== 'weapon' && shopItem.category !== 'armor';
    const existingInv = isStackable
      ? ch.inventory.find(
          (it) =>
            it.name.trim().toLowerCase() === invItem.name.trim().toLowerCase() &&
            normStackCat(it.category) === normStackCat(invItem.category),
        )
      : undefined;
    if (existingInv) {
      existingInv.qty = Number(existingInv.qty || 1) + 1;
      if (invItem.healHp && !existingInv.healHp) existingInv.healHp = invItem.healHp;
      if (invItem.healMp && !existingInv.healMp) existingInv.healMp = invItem.healMp;
    } else {
      ch.inventory.push(invItem);
    }

    logPlayerHistory(ctx.state, ch.id, 'loot', `Bought ${shopItem.name} from ${merchant.name} for ${price}g`);
    pushSystemToast(ctx, {
      title: 'MERCHANT PURCHASE',
      message: `${ch.name} bought ${shopItem.name} for ${price} Gold.`,
      category: 'loot',
      target: ch.id,
    });
    commitState(ctx);
    return { ok: true, character: ch, settlement, purchased: shopItem };
  }

  if (sub === 'sell_to_merchant') {
    const merchant = findResidentForRole(settlement, 'merchant');
    if (!merchant) {
      return { status: 400, error: 'Unlock or recruit a Merchant to this settlement first!' };
    }
    const itemId = String(payload.itemId || '').trim();
    ch.inventory = ch.inventory || [];
    const idx = ch.inventory.findIndex((it) => it.id === itemId);
    if (idx < 0) {
      return { status: 404, error: 'Item not found in inventory.' };
    }
    const item = ch.inventory[idx];
    const matchedStock = (settlement.merchantStock || []).find(
      (s) => s.name.toLowerCase() === item.name.toLowerCase(),
    );
    const baseValue = matchedStock ? matchedStock.priceGold : 20;
    const sellPrice = Math.max(1, Math.floor(baseValue * 0.5));
    if (Number(item.qty || 1) > 1) {
      item.qty = Number(item.qty) - 1;
    } else {
      ch.inventory.splice(idx, 1);
    }
    ch.currency.gold = Number(ch.currency.gold || 0) + sellPrice;

    logPlayerHistory(ctx.state, ch.id, 'loot', `Sold ${item.name} to ${merchant.name} for ${sellPrice}g`);
    pushSystemToast(ctx, {
      title: 'ITEM SOLD',
      message: `${ch.name} sold ${item.name} for ${sellPrice} Gold.`,
      category: 'loot',
      target: ch.id,
    });
    commitState(ctx);
    return { ok: true, character: ch, settlement, goldGained: sellPrice };
  }

  return { status: 400, error: `Unknown settlement subAction: ${sub}` };
}
