import crypto from 'node:crypto';
import {
  CHEST_KINDS,
  CHEST_TIERS,
  CHEST_TIER_LOOT_TABLES,
  MONSTER_ATTACK_AREAS,
  NPC_ICON_IDS,
  TOKEN_ICON_META,
  UNIT_EFFECT_META,
  clampAttackAreaModifier,
  computePassiveModifiers,
  getChestDefaultsForFloor,
  inferDefaultAttackAreaForMonster,
  inferNpcIconId,
  inferSettlementRoleFromLabel,
  isCombatBeat,
  isTerrainImpassable,
  getDefaultLootTableForMonster,
  getDefaultSkillsForMonster,
  rollChestLoot,
  scaleMonsterForFloor,
  scaleTreasureForFloor,
  type AttackArea,
  type Character,
  type ChestKind,
  type ChestLootSummary,
  type ChestTier,
  type CityRoyalty,
  type MapChest,
  type MapToken,
  type Monster,
  type MonsterAttackArea,
  type MonsterSkill,
  type NpcIconId,
  type SettlementNpcRole,
  type TokenIconId,
  type UnitEffectKind,
  type UnitEffectSpec,
} from '../../../../shared';
import { rollDiceServer } from '../../services/dice';
import { syncCombatToBeat } from '../../services/beatCombatSync';
import {
  generateRandomFloorMonster,
  manifestMonsterFromPrompt,
  type MonsterArchetypeId,
} from '../../services/monsterCrafter';
import {
  generateRandomFloorNpc,
  manifestNpcFromPrompt,
  type NpcArchetypeId,
} from '../../services/npcCrafter';
import {
  generateRandomFloorTreasure,
  manifestTreasureFromPrompt,
  type TreasureArchetypeId,
} from '../../services/treasureCrafter';
import {
  applyUnitEffect,
  commitState,
  createInventoryItem,
  logPlayerHistory,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  recordChronicleEvent,
  syncCharacterDerived,
  syncMonsterDerived,
} from '../../services/gameHelpers';
import { ensureBeatArena } from '../../store/initialState';
import {
  type ActionRequestContext,
  type ActionResult,
} from '../types';
import { spawnMonsterAction } from './monsterActions';

export async function bestiaryAction(ctx: ActionRequestContext, payload: Record<string, unknown>): Promise<ActionResult> {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can edit the Monster Bestiary.' };
  const sub = String(payload.subAction || '');
  ctx.state.bestiary = ctx.state.bestiary || [];

  if (sub === 'manifest_monster') {
    const floor = Math.max(1, Math.min(100, Math.trunc(Number(payload.floor) || 1)));
    const floorObj = (ctx.state.map?.floors || []).find((f) => Number(f.number) === floor);
    const themeId = String(payload.themeId || floorObj?.theme || 'forest').trim() || 'forest';
    const archetype = typeof payload.archetype === 'string' ? (payload.archetype as MonsterArchetypeId) : undefined;
    const draft = await manifestMonsterFromPrompt({
      prompt: typeof payload.prompt === 'string' ? payload.prompt : '',
      archetype,
      floor,
      themeId,
      skipAi: Boolean(payload.skipAi),
    });
    return { ok: true, draft };
  }

  if (sub === 'random_floor_monster') {
    const floor = Math.max(1, Math.min(100, Math.trunc(Number(payload.floor) || 1)));
    const floorObj = (ctx.state.map?.floors || []).find((f) => Number(f.number) === floor);
    const themeId = String(payload.themeId || floorObj?.theme || 'forest').trim() || 'forest';
    const archetype = typeof payload.archetype === 'string' ? (payload.archetype as MonsterArchetypeId) : undefined;
    const draft = generateRandomFloorMonster({ floor, themeId, archetype });
    return { ok: true, draft };
  }

  if (sub === 'quick_spawn_to_beat') {
    const bestiaryId = String(payload.bestiaryId || '');
    const bestiaryEntry = ctx.state.bestiary.find((b) => b.id === bestiaryId);
    if (!bestiaryEntry) return { status: 404, error: 'Bestiary monster not found.' };

    const beat = payload.beatId
      ? (ctx.state.storyBeats || []).find((b) => b.id === String(payload.beatId))
      : (ctx.state.storyBeats || [])
          .slice()
          .reverse()
          .find((b) => b.presented && b.status === 'active' && isCombatBeat(b));
    if (!beat || !isCombatBeat(beat)) {
      return { status: 400, error: 'No active combat beat found to spawn into.' };
    }

    beat.arena = beat.arena || { cols: 20, rows: 20, biome: 'forest', terrain: [], tokens: [], chests: [] };
    beat.arena.tokens = beat.arena.tokens || [];
    beat.encounters = beat.encounters || [];

    const cols = beat.arena.cols || 20;
    const rows = beat.arena.rows || 20;
    const qty = Math.max(1, Math.min(8, Math.trunc(Number(payload.qty) || 1)));
    const floor = Math.max(1, Number(beat.floor || 1));
    const scaled = scaleMonsterForFloor(bestiaryEntry, floor);
    const existingWithBase = beat.arena.tokens.filter(
      (t) => t.type === 'monster' && t.name.replace(/\s+#\d+$/, '').toLowerCase() === bestiaryEntry.name.toLowerCase(),
    ).length;

    const occupied = new Set<string>([
      ...beat.arena.tokens.map((t) => `${t.x},${t.y}`),
      ...(beat.arena.chests || []).map((c) => `${c.x},${c.y}`),
      ...(beat.arena.terrain || []).filter((t) => isTerrainImpassable(t)).map((t) => `${t.x},${t.y}`),
    ]);

    const findOpenCell = (startIdx: number): { x: number; y: number } => {
      for (let y = 2; y < rows; y += 1) {
        for (let offset = 0; offset < cols; offset += 1) {
          const x = (Math.floor(cols / 2) - 2 + startIdx * 2 + offset) % cols;
          const safeX = (x + cols) % cols;
          const key = `${safeX},${y}`;
          if (!occupied.has(key)) {
            occupied.add(key);
            return { x: safeX, y };
          }
        }
      }
      return { x: Math.min(cols - 1, 2 + startIdx), y: 2 };
    };

    const spawned: Monster[] = [];
    for (let i = 0; i < qty; i += 1) {
      const idxNum = existingWithBase + i + 1;
      const monName = qty > 1 || existingWithBase > 0 ? `${bestiaryEntry.name} #${idxNum}` : bestiaryEntry.name;
      const pos = findOpenCell(i);
      const spec = {
        name: monName,
        floor,
        maxHp: scaled.maxHp,
        ac: scaled.ac,
        dr: scaled.dr,
        rangeSpaces: bestiaryEntry.rangeSpaces,
        iconId: bestiaryEntry.iconId,
        attackArea: bestiaryEntry.attackArea,
        attackAreaModifier: bestiaryEntry.attackAreaModifier,
        attackFormula: scaled.attackFormula,
        damageFormula: scaled.damageFormula,
        healFormula: bestiaryEntry.healFormula,
        effectSpec: bestiaryEntry.effectSpec,
        dropsChest: bestiaryEntry.dropsChest,
        chestTier: bestiaryEntry.chestTier,
        skills: bestiaryEntry.skills,
        startX: pos.x + 1,
        startY: pos.y + 1,
      };
      const spawnRes = spawnMonsterAction(ctx, spec);
      const spawnedMon = spawnRes.monster as Monster | undefined;
      if (spawnedMon) {
        spawned.push(spawnedMon);
        beat.encounters.push(spec);
        beat.arena.tokens.push({
          id: spawnedMon.id,
          name: spawnedMon.name,
          type: 'monster',
          x: pos.x,
          y: pos.y,
          color: '#ef4444',
          hp: spawnedMon.hp,
          maxHp: spawnedMon.maxHp,
          hiddenFromPlayers: Boolean(spawnedMon.hiddenFromPlayers),
          label: spawnedMon.name.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2) || 'MN',
          ...(spawnedMon.iconId ? { iconId: spawnedMon.iconId } : {}),
        });
      }
    }

    syncCombatToBeat(ctx.state, beat.id);
    commitState(ctx);
    return { ok: true, beatId: beat.id, spawned };
  }

  if (sub === 'add' || sub === 'update') {
    const name = String(payload.name || '').trim().slice(0, 60);
    if (!name) return { status: 400, error: 'Monster name is required.' };
    const existingIdx = sub === 'update' ? ctx.state.bestiary.findIndex((b) => b.id === String(payload.id || '')) : -1;
    if (sub === 'update' && existingIdx === -1) return { status: 404, error: 'Monster entry not found.' };

    const rawCat = String(payload.category || 'Custom');
    const category = (['Manhwa', 'D&D', 'Boss', 'Custom'].includes(rawCat) ? rawCat : 'Custom') as 'Manhwa' | 'D&D' | 'Boss' | 'Custom';
    const maxHp = Math.max(1, Math.trunc(Number(payload.maxHp || 26)));
    const rawLoot = Array.isArray(payload.lootTable) ? payload.lootTable : [];
    const lootTable = rawLoot.length > 0
      ? rawLoot
          .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object' && (l as Record<string, unknown>).itemName))
          .map((l) => ({
            itemName: String(l.itemName || '').trim().slice(0, 60),
            category: (['weapon', 'armor', 'consumable', 'relic', 'material'].includes(String(l.category)) ? String(l.category) : 'material') as 'weapon' | 'armor' | 'consumable' | 'relic' | 'material',
            dropChancePct: Math.max(1, Math.min(100, Number(l.dropChancePct || 50))),
            baseGold: Math.max(0, Math.trunc(Number(l.baseGold || 0))),
            baseManaStones: Math.max(0, Math.trunc(Number(l.baseManaStones || 0))),
            minFloor: Math.max(1, Math.trunc(Number(l.minFloor || 1))),
          }))
      : getDefaultLootTableForMonster({ id: sub === 'update' ? String(payload.id) : undefined, name, category, maxHp });
    const rawSkills = Array.isArray(payload.skills) ? payload.skills : [];
    const skills: MonsterSkill[] = rawSkills.length > 0
      ? rawSkills
          .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && (s as Record<string, unknown>).name))
          .map((s, idx) => {
            const baseUses = Math.max(1, Math.min(10, Math.trunc(Number(s.baseUsesPerCombat ?? s.maxUsesPerCombat ?? 1))));
            return {
              id: String(s.id || `msk-${Date.now().toString(36)}-${idx}`),
              name: String(s.name || '').trim().slice(0, 60),
              damageFormula: String(s.damageFormula || '2d6+3').trim().slice(0, 30),
              attackBonus: Math.trunc(Number(s.attackBonus ?? 6)),
              baseUsesPerCombat: baseUses,
              maxUsesPerCombat: baseUses,
              usesRemaining: baseUses,
              minFloor: Math.max(1, Math.trunc(Number(s.minFloor || 1))),
              description: String(s.description || '').trim().slice(0, 160),
              ...(s.attackArea && MONSTER_ATTACK_AREAS.includes(String(s.attackArea) as AttackArea)
                ? { attackArea: String(s.attackArea) as AttackArea }
                : {}),
              ...(s.attackAreaModifier !== undefined && Number(s.attackAreaModifier) !== 0
                ? { attackAreaModifier: clampAttackAreaModifier(s.attackAreaModifier) }
                : {}),
              ...(s.healFormula ? { healFormula: String(s.healFormula).trim().slice(0, 30) } : {}),
              ...(s.effectSpec && typeof s.effectSpec === 'object' ? { effectSpec: s.effectSpec as UnitEffectSpec } : {}),
            };
          })
      : getDefaultSkillsForMonster({ id: sub === 'update' ? String(payload.id) : undefined, name, category, maxHp });
    const rawBestiaryIcon = String(payload.iconId || '').trim() as TokenIconId;
    const rawBestiaryChestTier = String(payload.chestTier || '').trim() as ChestTier;
    const entry = {
      id: sub === 'update' ? String(payload.id) : `best-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      category,
      maxHp,
      ac: Math.max(1, Math.trunc(Number(payload.ac || 14))),
      dr: Math.max(0, Math.trunc(Number(payload.dr || 0))),
      rangeSpaces: Math.max(1, Math.trunc(Number(payload.rangeSpaces || 2))),
      ...(rawBestiaryIcon && TOKEN_ICON_META[rawBestiaryIcon] ? { iconId: rawBestiaryIcon } : {}),
      ...(typeof payload.dropsChest === 'boolean' ? { dropsChest: payload.dropsChest } : {}),
      ...(CHEST_TIERS.includes(rawBestiaryChestTier) ? { chestTier: rawBestiaryChestTier } : {}),
      attackArea: inferDefaultAttackAreaForMonster({
        name,
        category,
        maxHp,
        rangeSpaces: Math.max(1, Math.trunc(Number(payload.rangeSpaces || 2))),
        attackArea: payload.attackArea ? (String(payload.attackArea) as MonsterAttackArea) : undefined,
      }),
      attackAreaModifier: clampAttackAreaModifier(payload.attackAreaModifier),
      ...(payload.healFormula ? { healFormula: String(payload.healFormula).trim().slice(0, 30) } : {}),
      ...(payload.effectSpec && typeof payload.effectSpec === 'object' ? { effectSpec: payload.effectSpec as UnitEffectSpec } : {}),
      attackFormula: String(payload.attackFormula || '1d20+5').trim().slice(0, 30),
      damageFormula: String(payload.damageFormula || '1d8+3').trim().slice(0, 30),
      notes: String(payload.notes || '').trim().slice(0, 160),
      lootTable,
      skills,
    };
    if (sub === 'update') ctx.state.bestiary[existingIdx] = entry;
    else ctx.state.bestiary.unshift(entry);
    commitState(ctx);
    return { ok: true, entry, bestiary: ctx.state.bestiary };
  }

  if (sub === 'remove') {
    const id = String(payload.monsterId || payload.id || '');
    ctx.state.bestiary = ctx.state.bestiary.filter((b) => b.id !== id);
    commitState(ctx);
    return { ok: true, bestiary: ctx.state.bestiary };
  }

  return { status: 400, error: `Unknown bestiary subAction: ${sub}` };
}

const VALID_SETTLEMENT_ROLES: SettlementNpcRole[] = [
  'blacksmith',
  'alchemist',
  'enchanter',
  'innkeeper',
  'oracle',
  'villager',
];

export function npcAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can edit the NPC Roster.' };
  const sub = String(payload.subAction || '');
  ctx.state.npcRoster = ctx.state.npcRoster || [];

  if (sub === 'manifest_npc_draft') {
    const rawOrigin = String(payload.origin || '');
    const origin = ['Manhwa', 'D&D', 'Custom'].includes(rawOrigin)
      ? (rawOrigin as 'Manhwa' | 'D&D' | 'Custom')
      : undefined;
    const rawArch = String(payload.archetype || '');
    const archetype = ['guide', 'artisan', 'noble', 'mentor', 'guardian', 'quest_giver'].includes(rawArch)
      ? (rawArch as NpcArchetypeId)
      : undefined;
    const draft = manifestNpcFromPrompt({
      prompt: typeof payload.prompt === 'string' ? payload.prompt : '',
      floor: Number(payload.floor || 1),
      archetype,
      origin,
    });
    return { ok: true, draft };
  }

  if (sub === 'random_floor_npc') {
    const draft = generateRandomFloorNpc(Number(payload.floor || 1));
    return { ok: true, draft };
  }

  if (sub === 'add' || sub === 'update') {
    const name = String(payload.name || '').trim().slice(0, 60);
    if (!name) return { status: 400, error: 'NPC name is required.' };
    const existingIdx = sub === 'update' ? ctx.state.npcRoster.findIndex((n) => n.id === String(payload.id || '')) : -1;
    if (sub === 'update' && existingIdx === -1) return { status: 404, error: 'NPC entry not found.' };

    const role = String(payload.role || 'Ally').trim().slice(0, 60) || 'Ally';
    const rawOrigin = String(payload.origin || 'Custom');
    const origin = (['Manhwa', 'D&D', 'Custom'].includes(rawOrigin) ? rawOrigin : 'Custom') as 'Manhwa' | 'D&D' | 'Custom';
    const rawIconId = String(payload.iconId || '').trim() as NpcIconId;
    const iconId: NpcIconId = (NPC_ICON_IDS as readonly string[]).includes(rawIconId)
      ? rawIconId
      : inferNpcIconId(name, role);
    const recruitable = Boolean(payload.recruitable);
    const rawSetRole = String(payload.settlementRole || '').trim() as SettlementNpcRole;
    const settlementRole: SettlementNpcRole = VALID_SETTLEMENT_ROLES.includes(rawSetRole)
      ? rawSetRole
      : inferSettlementRoleFromLabel(role);

    const rawStats = (payload.stats && typeof payload.stats === 'object' ? payload.stats : {}) as Record<string, unknown>;
    const stats = {
      STR: Math.max(1, Math.trunc(Number(rawStats.STR ?? 10))),
      AGI: Math.max(1, Math.trunc(Number(rawStats.AGI ?? 10))),
      VIT: Math.max(1, Math.trunc(Number(rawStats.VIT ?? 10))),
      INT: Math.max(1, Math.trunc(Number(rawStats.INT ?? 10))),
      PER: Math.max(1, Math.trunc(Number(rawStats.PER ?? 10))),
      LUCK: Math.max(1, Math.trunc(Number(rawStats.LUCK ?? 10))),
    };
    const firstAppearedFloor = Math.max(1, Math.trunc(Number(payload.firstAppearedFloor || 1)));
    const prevAppearances = sub === 'update' ? (ctx.state.npcRoster[existingIdx].appearances || []) : [];
    const entry = {
      id: sub === 'update' ? String(payload.id) : `npc-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      role,
      origin,
      iconId,
      level: Math.max(1, Math.trunc(Number(payload.level || 1))),
      firstAppearedFloor,
      stats,
      maxHp: Math.max(1, Math.trunc(Number(payload.maxHp || 35))),
      ac: Math.max(1, Math.trunc(Number(payload.ac || 13))),
      story: String(payload.story || '').trim().slice(0, 400),
      dialogue: String(payload.dialogue || '').trim().slice(0, 240),
      recruitable,
      settlementRole,
      appearances: prevAppearances.length > 0 ? prevAppearances : [{ floor: firstAppearedFloor, beatTitle: `${firstAppearedFloor}F Roster Entry` }],
    };
    if (sub === 'update') ctx.state.npcRoster[existingIdx] = entry;
    else ctx.state.npcRoster.unshift(entry);
    commitState(ctx);
    return { ok: true, entry, npcRoster: ctx.state.npcRoster };
  }

  if (sub === 'deploy_to_settlement') {
    const npc = ctx.state.npcRoster.find((n) => n.id === String(payload.id || ''));
    if (!npc) return { status: 404, error: 'NPC entry not found.' };
    const settlements = ctx.state.settlements || [];
    const settlement = payload.settlementId
      ? settlements.find((s) => s.id === String(payload.settlementId))
      : settlements[0];
    if (!settlement) return { status: 404, error: 'Target settlement or city not found.' };

    const isCity = settlement.kind === 'city';
    const districtId = payload.districtId
      ? String(payload.districtId)
      : isCity
        ? settlement.districts?.[0]?.id
        : undefined;
    const asRoyalty = Boolean(payload.asRoyalty) && isCity;

    if (asRoyalty) {
      settlement.royalties = settlement.royalties || [];
      const dup = settlement.royalties.some((r) => r.name.toLowerCase() === npc.name.toLowerCase());
      if (!dup) {
        const royalty: CityRoyalty = {
          id: `roy-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
          name: npc.name,
          title: npc.role || 'Noble',
          role: 'noble',
          disposition: 'friendly',
          dialogue: npc.dialogue || `Greetings, Adventurers. Welcome to ${settlement.name}.`,
          districtId: districtId || settlement.districts?.[0]?.id || 'dist-royal',
          iconId: npc.iconId || 'quest_giver',
        };
        settlement.royalties.push(royalty);
      }
      pushSystemToast(ctx, {
        title: 'ROYALTY ASSIGNED!',
        message: `${npc.name} joined ${settlement.name}'s Royal Court!`,
        category: 'loot',
      });
      recordChronicleEvent(ctx.state, {
        floor: settlement.floor || npc.firstAppearedFloor || 1,
        category: 'npc',
        actor: 'Dungeon Master',
        target: npc.name,
        summary: `Assigned ${npc.name} (${npc.role}) to ${settlement.name}'s Royal Court.`,
      });
    } else {
      settlement.residents = settlement.residents || [];
      const dup = settlement.residents.some((r) => r.name.toLowerCase() === npc.name.toLowerCase());
      if (!dup) {
        const role = npc.settlementRole || inferSettlementRoleFromLabel(npc.role);
        settlement.residents.push({
          id: `res-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
          name: npc.name,
          role,
          ...(districtId ? { districtId } : {}),
          iconId: npc.iconId || inferNpcIconId(npc.name, npc.role),
          dialogue: npc.dialogue || `Ready to serve Adventurers in ${settlement.name}!`,
          recruitedBy: 'Dungeon Master',
          recruitedFloor: npc.firstAppearedFloor || 1,
          recruitedAt: new Date().toISOString(),
        });
      }
      pushSystemToast(ctx, {
        title: 'NPC DEPLOYED TO CITY!',
        message: `${npc.name} now resides in ${settlement.name}!`,
        category: 'loot',
      });
      recordChronicleEvent(ctx.state, {
        floor: settlement.floor || npc.firstAppearedFloor || 1,
        category: 'npc',
        actor: 'Dungeon Master',
        target: npc.name,
        summary: `Assigned ${npc.name} (${npc.role}) to ${settlement.name}.`,
      });
    }

    commitState(ctx);
    return { ok: true, settlement, npc };
  }

  if (sub === 'deploy_to_beat') {
    const npc = ctx.state.npcRoster.find((n) => n.id === String(payload.id || ''));
    if (!npc) return { status: 404, error: 'NPC entry not found.' };
    const beats = ctx.state.storyBeats || [];
    const beat = payload.beatId
      ? beats.find((b) => b.id === String(payload.beatId))
      : beats.find((b) => b.presented && b.status !== 'resolved') || beats.find((b) => b.status === 'active');
    if (!beat) return { status: 404, error: 'No active or matching Story Beat found to deploy into.' };

    const arena = ensureBeatArena(beat, ctx.state.characters);
    const occupied = new Set(arena.tokens.map((t) => `${t.x},${t.y}`));
    let spawnX = Math.max(0, Math.floor(arena.cols / 2));
    let spawnY = Math.max(0, Math.floor(arena.rows / 3));
    outer: for (let r = 0; r < 6; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          const cx = Math.max(0, Math.min(arena.cols - 1, spawnX + dx));
          const cy = Math.max(0, Math.min(arena.rows - 1, spawnY + dy));
          if (!occupied.has(`${cx},${cy}`)) {
            spawnX = cx;
            spawnY = cy;
            break outer;
          }
        }
      }
    }

    const iconId = npc.iconId || inferNpcIconId(npc.name, npc.role);
    const settlementRole = npc.settlementRole || inferSettlementRoleFromLabel(npc.role);
    const token: MapToken = {
      id: `npc-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name: npc.name,
      iconId,
      npcRole: npc.role,
      dialogue: npc.dialogue || `Greetings, Adventurers. Speak with ${npc.name}.`,
      rewardType: 'none',
      recruitable: Boolean(npc.recruitable),
      settlementRole,
      type: 'npc',
      x: spawnX,
      y: spawnY,
      color: '#10b981',
      hp: npc.maxHp,
      maxHp: npc.maxHp,
      label: npc.name.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2) || 'NP',
    };
    arena.tokens.push(token);

    npc.appearances = npc.appearances || [];
    if (!npc.appearances.some((a) => a.beatId === beat.id)) {
      npc.appearances.push({ floor: beat.floor, beatTitle: beat.title, beatId: beat.id });
    }

    pushSystemToast(ctx, {
      title: 'NPC DROPPED INTO BEAT!',
      message: `${npc.name} appeared in "${beat.title}" (${beat.floor}F)!`,
      category: 'info',
    });
    recordChronicleEvent(ctx.state, {
      floor: beat.floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'npc',
      actor: 'Dungeon Master',
      target: npc.name,
      summary: `Placed ${npc.name} (${npc.role}) into "${beat.title}" (${beat.floor}F).`,
    });

    commitState(ctx);
    return { ok: true, token, beat, npc };
  }

  if (sub === 'remove') {
    const id = String(payload.id || '');
    ctx.state.npcRoster = ctx.state.npcRoster.filter((n) => n.id !== id);
    commitState(ctx);
    return { ok: true, npcRoster: ctx.state.npcRoster };
  }

  return { status: 400, error: `Unknown npc_action subAction: ${sub}` };
}

export function treasureAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can edit the Treasure Catalog.' };
  const sub = String(payload.subAction || '');
  ctx.state.treasureCatalog = ctx.state.treasureCatalog || [];

  if (sub === 'manifest_treasure_draft') {
    const rawOrigin = String(payload.origin || '');
    const origin = ['Manhwa', 'D&D', 'Custom'].includes(rawOrigin)
      ? (rawOrigin as 'Manhwa' | 'D&D' | 'Custom')
      : undefined;
    const rawTier = String(payload.tier || '');
    const tier = CHEST_TIERS.includes(rawTier as ChestTier) ? (rawTier as ChestTier) : undefined;
    const rawArch = String(payload.archetype || '');
    const archetype = ['melee_weapon', 'ranged_weapon', 'armor', 'relic', 'skill_book', 'consumable'].includes(rawArch)
      ? (rawArch as TreasureArchetypeId)
      : undefined;
    const draft = manifestTreasureFromPrompt({
      prompt: typeof payload.prompt === 'string' ? payload.prompt : '',
      floor: Number(payload.floor || 1),
      archetype,
      tier,
      origin,
    });
    return { ok: true, draft };
  }

  if (sub === 'random_floor_treasure') {
    const draft = generateRandomFloorTreasure(Number(payload.floor || 1));
    return { ok: true, draft };
  }

  if (sub === 'add' || sub === 'update') {
    const name = String(payload.name || '').trim().slice(0, 60);
    if (!name) return { status: 400, error: 'Treasure name is required.' };
    const existingIdx = sub === 'update' ? ctx.state.treasureCatalog.findIndex((t) => t.id === String(payload.id || '')) : -1;
    if (sub === 'update' && existingIdx === -1) return { status: 404, error: 'Treasure entry not found.' };

    const rawCat = String(payload.category || 'relic');
    const category = (['weapon', 'armor', 'relic', 'skill_book', 'consumable'].includes(rawCat) ? rawCat : 'relic') as 'weapon' | 'armor' | 'relic' | 'skill_book' | 'consumable';
    const rawOrigin = String(payload.origin || 'Custom');
    const origin = (['Manhwa', 'D&D', 'Custom'].includes(rawOrigin) ? rawOrigin : 'Custom') as 'Manhwa' | 'D&D' | 'Custom';
    const rawTier = String(payload.tier || '');
    const tier = (['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic'].includes(rawTier) ? rawTier : undefined) as 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary' | 'Mythic' | undefined;
    const entry = {
      id: sub === 'update' ? String(payload.id) : `tr-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name,
      category,
      ...(tier ? { tier } : {}),
      origin,
      floorLevel: Math.max(1, Math.trunc(Number(payload.floorLevel || 1))),
      slot: (payload.slot ? String(payload.slot) : '') as '' | 'mainHand' | 'offHand' | 'head' | 'body' | 'boots' | 'relic',
      attackBonus: Math.max(0, Math.trunc(Number(payload.attackBonus || 0))),
      damageDice: String(payload.damageDice || '').trim().slice(0, 30),
      acBonus: Math.max(0, Math.trunc(Number(payload.acBonus || 0))),
      drBonus: Math.max(0, Math.trunc(Number(payload.drBonus || 0))),
      baseGold: Math.max(0, Math.trunc(Number(payload.baseGold || 0))),
      baseManaStones: Math.max(0, Math.trunc(Number(payload.baseManaStones || 0))),
      notes: String(payload.notes || '').trim().slice(0, 200),
    };
    if (sub === 'update') ctx.state.treasureCatalog[existingIdx] = entry;
    else ctx.state.treasureCatalog.unshift(entry);
    commitState(ctx);
    return { ok: true, entry, treasureCatalog: ctx.state.treasureCatalog };
  }

  if (sub === 'grant_to_character') {
    const treasure = ctx.state.treasureCatalog.find((t) => t.id === String(payload.id || ''));
    if (!treasure) return { status: 404, error: 'Treasure entry not found.' };
    const targetFloor = Math.max(1, Math.trunc(Number(payload.floor || treasure.floorLevel || 1)));
    const scaled = scaleTreasureForFloor(treasure, targetFloor);
    const charId = String(payload.characterId || '');
    const recipients: Character[] =
      charId === 'all'
        ? Object.values(ctx.state.characters)
        : ctx.state.characters[charId]
          ? [ctx.state.characters[charId]]
          : [];
    if (recipients.length === 0) return { status: 404, error: 'Target Adventurer not found.' };

    for (const ch of recipients) {
      ch.inventory = ch.inventory || [];
      const item = createInventoryItem({
        name: scaled.name,
        category: scaled.category,
        slot: scaled.slot || '',
        qty: 1,
        tier: scaled.tier,
        attackBonus: scaled.attackBonus,
        damageDice: scaled.damageDice,
        acBonus: scaled.acBonus,
        drBonus: scaled.drBonus,
        healHp: scaled.category === 'consumable' ? Math.max(15, scaled.floorLevel * 10) : 0,
        notes: scaled.notes || '',
      });
      ch.inventory.push(item);
      syncCharacterDerived(ctx, ch.id);
      logPlayerHistory(ctx.state, ch.id, 'loot', `Received ${scaled.tier} ${scaled.name} (${targetFloor}F) from DM`);
    }

    const whoLabel = recipients.length > 1 ? 'the Party' : recipients[0].name;
    pushSystemToast(ctx, {
      title: 'TREASURE GRANTED!',
      message: `Awarded ${scaled.tier} ${scaled.name} (${targetFloor}F) to ${whoLabel}!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: targetFloor,
      category: 'loot',
      actor: 'Dungeon Master',
      target: whoLabel,
      summary: `Granted ${scaled.tier} ${scaled.name} (${targetFloor}F) to ${whoLabel}.`,
    });
    commitState(ctx);
    return { ok: true, grantedCount: recipients.length, itemName: scaled.name, tier: scaled.tier };
  }

  if (sub === 'drop_chest_to_beat') {
    const treasure = ctx.state.treasureCatalog.find((t) => t.id === String(payload.id || ''));
    if (!treasure) return { status: 404, error: 'Treasure entry not found.' };
    const beats = ctx.state.storyBeats || [];
    const beat = payload.beatId
      ? beats.find((b) => b.id === String(payload.beatId))
      : beats.find((b) => b.presented && b.status !== 'resolved') || beats.find((b) => b.status === 'active');
    if (!beat) return { status: 404, error: 'No active Story Beat found to drop chest into.' };

    const arena = ensureBeatArena(beat, ctx.state.characters);
    const targetFloor = Math.max(1, Math.trunc(Number(payload.floor || beat.floor || treasure.floorLevel || 1)));
    const scaled = scaleTreasureForFloor(treasure, targetFloor);

    const occupied = new Set([
      ...arena.tokens.map((t) => `${t.x},${t.y}`),
      ...(arena.chests || []).map((c) => `${c.x},${c.y}`),
    ]);
    let spawnX = Math.max(0, Math.floor(arena.cols / 2));
    let spawnY = Math.max(0, Math.floor(arena.rows / 3));
    outer: for (let r = 0; r < 6; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          const cx = Math.max(0, Math.min(arena.cols - 1, spawnX + dx));
          const cy = Math.max(0, Math.min(arena.rows - 1, spawnY + dy));
          if (!occupied.has(`${cx},${cy}`)) {
            spawnX = cx;
            spawnY = cy;
            break outer;
          }
        }
      }
    }

    const chest: MapChest = {
      id: `chest-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name: `${scaled.tier} ${scaled.name} Chest`,
      tier: scaled.tier,
      x: spawnX,
      y: spawnY,
      gold: scaled.scaledGold,
      manaStones: scaled.scaledManaStones,
      itemName: scaled.name,
      itemCategory: scaled.category,
      opened: false,
    };
    arena.chests = arena.chests || [];
    arena.chests.push(chest);

    pushSystemToast(ctx, {
      title: 'TREASURE CHEST DROPPED!',
      message: `Dropped ${chest.name} into "${beat.title}" (${beat.floor}F)!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: beat.floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'loot',
      actor: 'Dungeon Master',
      summary: `Placed ${chest.name} (${scaled.scaledGold}G, ${scaled.scaledManaStones} Stones) in "${beat.title}".`,
    });
    commitState(ctx);
    return { ok: true, chest, beat };
  }

  if (sub === 'remove') {
    const id = String(payload.id || '');
    ctx.state.treasureCatalog = ctx.state.treasureCatalog.filter((t) => t.id !== id);
    commitState(ctx);
    return { ok: true, treasureCatalog: ctx.state.treasureCatalog };
  }

  return { status: 400, error: `Unknown treasure_action subAction: ${sub}` };
}

export function chestCatalogAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can edit the Chest Catalog.' };
  const sub = String(payload.subAction || 'update_tier');

  if (sub === 'reseal_placed_chest') {
    const beat = (ctx.state.storyBeats || []).find((b) => b.id === String(payload.beatId || ''));
    if (!beat?.arena) return { status: 404, error: 'Story Beat arena not found.' };
    const chest = (beat.arena.chests || []).find((c) => c.id === String(payload.chestId || ''));
    if (!chest) return { status: 404, error: 'Placed chest not found.' };
    chest.opened = false;
    chest.jammed = false;
    chest.lockAttemptsUsed = 0;
    chest.trapDisarmed = false;
    chest.coopSigners = [];
    chest.mimicTriggered = false;
    chest.lastLootSummary = undefined;
    pushSystemToast(ctx, {
      title: 'CHEST RE-SEALED',
      message: `${chest.name} in "${beat.title}" is sealed again!`,
      category: 'loot',
    });
    commitState(ctx);
    return { ok: true, chest, beat };
  }

  if (sub === 'remove_placed_chest') {
    const beat = (ctx.state.storyBeats || []).find((b) => b.id === String(payload.beatId || ''));
    if (!beat?.arena) return { status: 404, error: 'Story Beat arena not found.' };
    const chestId = String(payload.chestId || '');
    beat.arena.chests = (beat.arena.chests || []).filter((c) => c.id !== chestId);
    commitState(ctx);
    return { ok: true, beat };
  }

  const rawTier = String(payload.tier || 'Common');
  if (!CHEST_TIERS.includes(rawTier as ChestTier)) {
    return { status: 400, error: `Invalid chest tier: ${rawTier}` };
  }
  const tier = rawTier as ChestTier;

  if (sub === 'spawn_tier_chest_to_beat') {
    const beats = ctx.state.storyBeats || [];
    const beat = payload.beatId
      ? beats.find((b) => b.id === String(payload.beatId))
      : beats.find((b) => b.presented && b.status !== 'resolved') || beats.find((b) => b.status === 'active');
    if (!beat) return { status: 404, error: 'No active Story Beat found to drop chest into.' };

    const arena = ensureBeatArena(beat, ctx.state.characters);
    const targetFloor = Math.max(1, Math.trunc(Number(payload.floor || beat.floor || 1)));
    const defaults = getChestDefaultsForFloor(tier, targetFloor, ctx.state.chestCatalog);

    const occupied = new Set([
      ...arena.tokens.map((t) => `${t.x},${t.y}`),
      ...(arena.chests || []).map((c) => `${c.x},${c.y}`),
    ]);
    let spawnX = Math.max(0, Math.floor(arena.cols / 2));
    let spawnY = Math.max(0, Math.floor(arena.rows / 3));
    outer: for (let r = 0; r < 6; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          const cx = Math.max(0, Math.min(arena.cols - 1, spawnX + dx));
          const cy = Math.max(0, Math.min(arena.rows - 1, spawnY + dy));
          if (!occupied.has(`${cx},${cy}`)) {
            spawnX = cx;
            spawnY = cy;
            break outer;
          }
        }
      }
    }

    const rawKind = String(payload.kind || 'standard') as ChestKind;
    const kind: ChestKind = CHEST_KINDS.includes(rawKind) ? rawKind : 'standard';
    const rawStat = String(payload.lockStat || 'AGI');
    const lockStat = (['STR', 'AGI', 'VIT', 'INT', 'PER', 'LUCK'].includes(rawStat) ? rawStat : 'AGI') as MapChest['lockStat'];
    const rawTrap = String(payload.trapEffect || 'poison');
    const trapEffect = (['poison', 'burn', 'slow'].includes(rawTrap) ? rawTrap : 'poison') as MapChest['trapEffect'];

    const chest: MapChest = {
      id: `chest-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name: String(payload.name || defaults.name).trim().slice(0, 60) || defaults.name,
      tier,
      kind,
      ...(kind === 'locked' || kind === 'fate' || kind === 'trapped'
        ? {
            lockStat: kind === 'fate' ? 'LUCK' : lockStat,
            lockDc: Math.max(2, Math.min(35, Math.trunc(Number(payload.lockDc || 10 + targetFloor)))),
          }
        : {}),
      ...(kind === 'locked' ? { lockAttemptsUsed: 0, lockMaxAttempts: 3, jammed: false } : {}),
      ...(kind === 'trapped' ? { trapEffect, trapDisarmed: false } : {}),
      ...(kind === 'bloody'
        ? {
            ...(payload.bloodHpCost !== undefined && payload.bloodHpCost !== '' && Number(payload.bloodHpCost) > 0
              ? { bloodHpCost: Math.max(1, Math.trunc(Number(payload.bloodHpCost))) }
              : {}),
            ...(payload.bloodMpCost !== undefined && payload.bloodMpCost !== '' && Number(payload.bloodMpCost) > 0
              ? { bloodMpCost: Math.max(1, Math.trunc(Number(payload.bloodMpCost))) }
              : {}),
          }
        : {}),
      ...(kind === 'coop'
        ? {
            coopRequired: Math.max(2, Math.trunc(Number(payload.coopRequired || 2))),
            coopSigners: [],
          }
        : {}),
      x: spawnX,
      y: spawnY,
      gold:
        payload.gold !== undefined && payload.gold !== ''
          ? Math.max(0, Math.trunc(Number(payload.gold)))
          : defaults.gold,
      manaStones:
        payload.manaStones !== undefined && payload.manaStones !== ''
          ? Math.max(0, Math.trunc(Number(payload.manaStones)))
          : defaults.manaStones,
      itemName: String(payload.itemName || '').trim().slice(0, 80),
      itemCategory: String(payload.itemCategory || '').trim().slice(0, 32),
      opened: false,
    };
    arena.chests = arena.chests || [];
    arena.chests.push(chest);

    pushSystemToast(ctx, {
      title: 'CHEST DROPPED IN BEAT!',
      message: `Dropped ${chest.name} into "${beat.title}" (${beat.floor}F)!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: beat.floor,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'loot',
      actor: 'Dungeon Master',
      summary: `Placed ${chest.name} (${chest.gold}G, ${chest.manaStones} Stones) in "${beat.title}".`,
    });
    commitState(ctx);
    return { ok: true, chest, beat };
  }

  if (sub === 'award_tier_chest') {
    const targetFloor = Math.max(1, Math.trunc(Number(payload.floor || 1)));
    const charId = String(payload.characterId || '');
    const recipients: Character[] =
      charId === 'all'
        ? Object.values(ctx.state.characters)
        : ctx.state.characters[charId]
          ? [ctx.state.characters[charId]]
          : [];
    if (recipients.length === 0) return { status: 404, error: 'Target Adventurer not found.' };

    let repSummary: ChestLootSummary | null = null;
    for (const ch of recipients) {
      const rolled = rollChestLoot(tier, targetFloor, () => crypto.randomInt(0, 10000) / 10000, ctx.state.chestCatalog);
      ch.currency = ch.currency || { gold: 0, manaStones: 0 };
      ch.currency.gold = Number(ch.currency.gold || 0) + rolled.gold;
      ch.currency.manaStones = Number(ch.currency.manaStones || 0) + rolled.manaStones;
      ch.inventory = ch.inventory || [];
      for (const drop of rolled.items) {
        ch.inventory.push(
          createInventoryItem({
            name: drop.itemName,
            category: drop.category,
            tier: drop.tier || tier,
            qty: 1,
            notes: drop.notes || `Rolled from ${tier} Treasure Chest (${targetFloor}F)`,
          }),
        );
      }
      syncCharacterDerived(ctx, ch.id);
      logPlayerHistory(
        ctx.state,
        ch.id,
        'loot',
        `Opened ${tier} Treasure Chest (${targetFloor}F): +${rolled.gold}G, +${rolled.manaStones} Stones, ${rolled.items.map((i) => i.itemName).join(', ')}`,
      );
      if (!repSummary) {
        repSummary = {
          chestId: `dm-award-${Date.now().toString(36)}`,
          chestName: `${tier} Treasure Chest`,
          tier,
          openerName: recipients.length > 1 ? 'The Party' : ch.name,
          goldGained: rolled.gold,
          manaStonesGained: rolled.manaStones,
          items: rolled.items.map((d) => ({ name: d.itemName, category: d.category, tier: d.tier || tier, notes: d.notes })),
        };
      }
    }

    const whoLabel = recipients.length > 1 ? 'the Party' : recipients[0].name;
    pushSystemToast(ctx, {
      title: 'CHEST AWARDED!',
      message: `Rolled & awarded ${tier} Treasure Chest (${targetFloor}F) to ${whoLabel}!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: targetFloor,
      category: 'loot',
      actor: 'Dungeon Master',
      target: whoLabel,
      summary: `Awarded ${tier} Treasure Chest (${targetFloor}F) to ${whoLabel}.`,
    });
    commitState(ctx);
    return { ok: true, awardedCount: recipients.length, summary: repSummary };
  }

  if (sub === 'reset_tier') {
    const def = CHEST_TIER_LOOT_TABLES[tier];
    if (ctx.state.chestCatalog) {
      ctx.state.chestCatalog[tier] = {
        tier,
        minItems: def.minItems,
        maxItems: def.maxItems,
        baseGold: def.baseGold,
        baseManaStones: def.baseManaStones,
        pool: def.pool.map((d) => ({ ...d, tier: d.tier || tier })),
      };
    }
    commitState(ctx);
    return { ok: true, chestCatalog: ctx.state.chestCatalog };
  }

  if (sub === 'update_tier') {
    const def = CHEST_TIER_LOOT_TABLES[tier];
    const minItems = Math.max(1, Math.min(10, Math.trunc(Number(payload.minItems ?? def.minItems))));
    const maxItems = Math.max(minItems, Math.min(10, Math.trunc(Number(payload.maxItems ?? def.maxItems))));
    const baseGold = Math.max(0, Math.trunc(Number(payload.baseGold ?? def.baseGold)));
    const baseManaStones = Math.max(0, Math.trunc(Number(payload.baseManaStones ?? def.baseManaStones)));
    const rawPool = Array.isArray(payload.pool) ? payload.pool : [];
    const pool = rawPool
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && (p as Record<string, unknown>).itemName))
      .map((p) => {
        const rawItemTier = String(p.tier || tier);
        const itemTier = (CHEST_TIERS.includes(rawItemTier as ChestTier) ? rawItemTier : tier) as ChestTier;
        const rawCat = String(p.category || 'relic');
        const category = (['weapon', 'armor', 'consumable', 'relic', 'material'].includes(rawCat) ? rawCat : 'relic') as 'weapon' | 'armor' | 'consumable' | 'relic' | 'material';
        return {
          itemName: String(p.itemName || '').trim().slice(0, 60),
          category,
          tier: itemTier,
          dropChancePct: Math.max(1, Math.min(100, Number(p.dropChancePct || 100))),
          baseGold: Math.max(0, Math.trunc(Number(p.baseGold || 0))),
          baseManaStones: Math.max(0, Math.trunc(Number(p.baseManaStones || 0))),
          notes: String(p.notes || '').trim().slice(0, 120),
        };
      });

    if (ctx.state.chestCatalog) {
      ctx.state.chestCatalog[tier] = {
        tier,
        minItems,
        maxItems,
        baseGold,
        baseManaStones,
        pool: pool.length > 0 ? pool : def.pool.map((d) => ({ ...d, tier: d.tier || tier })),
      };
    }
    commitState(ctx);
    return { ok: true, chestCatalog: ctx.state.chestCatalog };
  }

  return { status: 400, error: `Unknown chest_catalog_action subAction: ${sub}` };
}

export function unitEffectAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const isDm = ctx.role === 'dm';
  const sub = String(payload.subAction || 'apply');

  if (sub === 'clear_effect') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can manually clear effects.' };
    const unitType = payload.targetType === 'monster' ? 'monster' : 'player';
    const targetId = String(payload.targetId || '');
    const effectId = String(payload.effectId || '');
    if (unitType === 'monster') {
      const m = (ctx.state.monsters || []).find((x) => x.id === targetId);
      if (!m) return { status: 404, error: 'Monster not found.' };
      m.activeEffects = (m.activeEffects || []).filter((e) => e.id !== effectId);
      syncMonsterDerived(ctx, m.id);
    } else {
      const ch = ctx.state.characters[targetId];
      if (!ch) return { status: 404, error: 'Character not found.' };
      ch.activeEffects = (ch.activeEffects || []).filter((e) => e.id !== effectId);
      recalculateCharacterAcAndDr(ctx.state, ch);
      syncCharacterDerived(ctx, ch.id);
    }
    commitState(ctx);
    return { ok: true };
  }

  if (sub === 'clear_all_effects') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can clear all effects.' };
    const unitType = payload.targetType === 'monster' ? 'monster' : 'player';
    const targetId = String(payload.targetId || '');
    if (unitType === 'monster') {
      const m = (ctx.state.monsters || []).find((x) => x.id === targetId);
      if (!m) return { status: 404, error: 'Monster not found.' };
      m.activeEffects = [];
      syncMonsterDerived(ctx, m.id);
      pushSystemToast(ctx, {
        title: 'EFFECTS CLEARED',
        message: `Cleared all active effects from ${m.name}.`,
        category: 'info',
      });
    } else {
      const ch = ctx.state.characters[targetId];
      if (!ch) return { status: 404, error: 'Character not found.' };
      ch.activeEffects = [];
      ch.conditions = [];
      recalculateCharacterAcAndDr(ctx.state, ch);
      syncCharacterDerived(ctx, ch.id);
      pushSystemToast(ctx, {
        title: 'EFFECTS CLEARED',
        message: `Cleared all active effects from ${ch.name}.`,
        category: 'info',
      });
    }
    commitState(ctx);
    return { ok: true };
  }

  const targetType = payload.targetType === 'monster' ? 'monster' : 'player';
  const targetId = String(payload.targetId || ctx.characterId || '');
  const sourceName = String(
    payload.sourceName || (isDm ? 'Dungeon Master' : (ctx.characterId && ctx.state.characters[ctx.characterId]?.name) || 'Climber'),
  );
  const healFormula = payload.healFormula ? String(payload.healFormula).trim() : '';
  const rawSpec = (payload.effectSpec && typeof payload.effectSpec === 'object' ? payload.effectSpec : null) as UnitEffectSpec | null;

  if (!healFormula && !rawSpec) {
    return { status: 400, error: 'Provide a healFormula or effectSpec.' };
  }

  if (!isDm && targetType === 'monster' && rawSpec && UNIT_EFFECT_META[rawSpec.kind]?.category === 'buff') {
    return { status: 403, error: 'Players cannot buff monsters.' };
  }

  const isAllAllies = rawSpec?.target === 'all_allies';
  const targets: Array<{ id: string; type: 'player' | 'monster' }> = [];
  if (isAllAllies) {
    if (targetType === 'player') {
      for (const ch of Object.values(ctx.state.characters || {})) {
        if (Number(ch.hp ?? 0) > 0) targets.push({ id: ch.id, type: 'player' });
      }
    } else {
      for (const m of ctx.state.monsters || []) {
        if (Number(m.hp ?? 0) > 0) targets.push({ id: m.id, type: 'monster' });
      }
    }
  } else {
    targets.push({ id: targetId, type: targetType });
  }

  if (targets.length === 0) return { status: 404, error: 'No valid target unit found.' };

  let totalHealed = 0;
  const appliedLabels: string[] = [];

  const sourceCharacterId = !isDm
    ? (ctx.characterId || undefined)
    : (payload.sourceCharacterId ? String(payload.sourceCharacterId) : undefined);

  for (const t of targets) {
    if (t.type === 'player') {
      const ch = ctx.state.characters[t.id];
      if (!ch) continue;
      if (healFormula) {
        const roll = rollDiceServer({ formula: healFormula });
        const pMods = computePassiveModifiers(ch);
        const prev = ch.hp;
        ch.hp = Math.min(ch.maxHp, ch.hp + Math.max(1, roll.total) + (pMods.healingReceivedBonus || 0));
        totalHealed += ch.hp - prev;
      }
      if (rawSpec && UNIT_EFFECT_META[rawSpec.kind as UnitEffectKind]) {
        const eff = applyUnitEffect(ch, rawSpec, sourceName, sourceCharacterId);
        appliedLabels.push(`${eff.name} (${eff.turnsRemaining}t) -> ${ch.name}`);
      }
      recalculateCharacterAcAndDr(ctx.state, ch);
      syncCharacterDerived(ctx, ch.id);
    } else {
      const m = (ctx.state.monsters || []).find((x) => x.id === t.id);
      if (!m) continue;
      if (healFormula && m.maxHp) {
        const roll = rollDiceServer({ formula: healFormula });
        const prev = Number(m.hp ?? 0);
        m.hp = Math.min(m.maxHp, prev + Math.max(1, roll.total));
        totalHealed += m.hp - prev;
      }
      if (rawSpec && UNIT_EFFECT_META[rawSpec.kind as UnitEffectKind]) {
        const eff = applyUnitEffect(m, rawSpec, sourceName, sourceCharacterId);
        appliedLabels.push(`${eff.name} (${eff.turnsRemaining}t) -> ${m.name}`);
      }
      syncMonsterDerived(ctx, m.id);
    }
  }

  const summaryParts = [
    ...(totalHealed > 0 ? [`Healed +${totalHealed} HP (${healFormula})`] : []),
    ...appliedLabels,
  ];
  if (summaryParts.length > 0) {
    pushSystemToast(ctx, {
      title: totalHealed > 0 ? 'HEAL / BUFF APPLIED!' : 'STATUS EFFECT APPLIED!',
      message: `${sourceName}: ${summaryParts.join(' • ')}`,
      category: totalHealed > 0 ? 'loot' : 'info',
    });
    ctx.state.combatLog.unshift({
      id: `cblog-${Date.now()}-${crypto.randomInt(10, 99)}`,
      beatId: (ctx.state.storyBeats || []).find((b) => b.presented)?.id,
      timestamp: new Date().toISOString(),
      attacker: sourceName,
      target: targets.length > 1 ? 'All Allies' : targets[0].id,
      rawDamage: 0,
      finalDamage: 0,
      damageType: totalHealed > 0 ? 'Heal' : 'Effect',
      remainingHp: null,
      summary: `${sourceName}: ${summaryParts.join(' • ')}.`,
    });
    ctx.state.combatLog = ctx.state.combatLog.slice(0, 60);
  }

  commitState(ctx);
  return { ok: true, totalHealed, appliedLabels };
}
