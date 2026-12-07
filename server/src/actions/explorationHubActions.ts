import crypto from 'crypto';
import {
  BUILDING_BLUEPRINTS,
  DEFAULT_COMBAT_MAX_ROUNDS,
  DEFAULT_MERCHANT_STOCK,
  generateArenaTerrainFromPrompt,
  resolveJobDefinition,
  scaleMonsterForFloor,
  type BeatEncounterSpec,
  type ExplorationHubState,
  type ExplorationHubZone,
  type Monster,
  type Settlement,
  type SettlementBuilding,
  type StoryBeat,
} from '../../../shared/index';
import {
  commitState,
  findOrCreatePartyFloorSettlement,
  logPlayerHistory,
  pushSystemToast,
  recordChronicleEvent,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
} from '../services/gameHelpers';
import { craftExplorationHubState } from '../services/explorationHubCrafter';
import { createDefaultBeatArena } from '../store/initialState';
import { spawnMonsterAction } from './combatActions';
import { grantBeatCompletionUnlocks } from '../services/beatUnlocks';
import type { ActionRequestContext, ActionResult } from './types';

function pushHubLog(
  hub: ExplorationHubState,
  text: string,
  tone: 'info' | 'unlock' | 'combat' | 'chapter' = 'info',
): void {
  hub.log = hub.log || [];
  hub.log.push({
    id: `hublog-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
    timestamp: new Date().toISOString(),
    text,
    tone,
  });
  if (hub.log.length > 40) {
    hub.log = hub.log.slice(-40);
  }
}

function findOrCreateFloorSettlement(ctx: ActionRequestContext, floor: number): Settlement {
  return findOrCreatePartyFloorSettlement(ctx.state, floor);
}

export function grantZoneUnlocks(
  ctx: ActionRequestContext,
  hubBeat: StoryBeat,
  zone: ExplorationHubZone,
): string[] {
  if (zone.unlocksGranted) return [];
  zone.unlocksGranted = true;

  const unlockedLabels: string[] = [];
  const hub = hubBeat.explorationHub;
  ctx.state.unlockedJobs = ctx.state.unlockedJobs || [];

  for (const reward of zone.rewards || []) {
    if (reward.kind === 'job') {
      const def = resolveJobDefinition(reward.jobId);
      const already = ctx.state.unlockedJobs.some(
        (j) => j.id.toLowerCase() === def.id.toLowerCase(),
      );
      if (!already) {
        ctx.state.unlockedJobs.push({
          ...def,
          unlockedAt: new Date().toISOString(),
          sourceBeatTitle: zone.title,
        });
      }
      unlockedLabels.push(`${def.icon} ${def.name} Job`);
    } else if (reward.kind === 'npc') {
      const settlement = findOrCreateFloorSettlement(ctx, hubBeat.floor || 1);
      settlement.residents = settlement.residents || [];
      const exists = settlement.residents.some((r) => r.role === reward.role);
      if (!exists) {
        settlement.residents.push({
          id: `res-${reward.role}-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
          name: reward.name || reward.label,
          role: reward.role,
          iconId: reward.role === 'merchant' ? 'merchant' : reward.role === 'blacksmith' ? 'blacksmith' : 'villager',
          dialogue:
            reward.role === 'merchant'
              ? 'Glad you made it in time! Browse my camp stock or trade your extra loot.'
              : 'Good to be back at an anvil. Bring me ore and I will keep your blades sharp!',
          recruitedBy: 'Adventurers',
          recruitedFloor: hubBeat.floor || 1,
          recruitedAt: new Date().toISOString(),
          sourceBeatId: hubBeat.id,
        });
      }
      if (reward.role === 'merchant' && (!settlement.merchantStock || settlement.merchantStock.length === 0)) {
        settlement.merchantStock = DEFAULT_MERCHANT_STOCK.map((item) => ({ ...item }));
      }
      unlockedLabels.push(reward.label);
    } else if (reward.kind === 'building') {
      const settlement = findOrCreateFloorSettlement(ctx, hubBeat.floor || 1);
      settlement.buildings = settlement.buildings || [];
      const bType = reward.buildingType;
      const blueprint = BUILDING_BLUEPRINTS[bType];
      let bld = settlement.buildings.find((b) => b.type === bType);
      if (!bld && blueprint) {
        const spec = blueprint.levels[0];
        bld = {
          id: `bld-${bType}-${Date.now().toString(36)}`,
          type: bType,
          level: 1,
          targetLevel: 1,
          status: 'active',
          fundedGold: spec?.requiredGold ?? 0,
          requiredGold: spec?.requiredGold ?? 0,
          fundedManaStones: spec?.requiredManaStones ?? 0,
          requiredManaStones: spec?.requiredManaStones ?? 0,
          beatsCompleted: 1,
          beatsRequired: 1,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
        } satisfies SettlementBuilding;
        settlement.buildings.push(bld);
      } else if (bld && bld.level < 1) {
        bld.level = 1;
        bld.targetLevel = Math.max(1, bld.targetLevel);
        bld.status = 'active';
        bld.completedAt = new Date().toISOString();
      }
      unlockedLabels.push(reward.label);
    }
  }

  if (hub && unlockedLabels.length > 0) {
    pushHubLog(hub, `Cleared "${zone.title}" — Unlocked: ${unlockedLabels.join(', ')}.`, 'unlock');
  }
  if (unlockedLabels.length > 0) {
    pushSystemToast(ctx, {
      title: 'AREA CLEARED — UNLOCKS GRANTED!',
      message: `${zone.title}: Unlocked ${unlockedLabels.join(', ')}!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      category: 'story',
      actor: 'Party',
      summary: `Cleared "${zone.title}" and unlocked ${unlockedLabels.join(', ')}.`,
    });
  }

  return unlockedLabels;
}

function spawnZoneBeatMonsters(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  encounters: BeatEncounterSpec[],
): void {
  const cols = beat.arena?.cols || 16;
  const rows = beat.arena?.rows || 16;
  beat.arena.tokens = beat.arena.tokens || [];

  let pIdx = 0;
  for (const ch of Object.values(ctx.state.characters || {})) {
    if (Number(ch.hp ?? 1) <= 0) continue;
    const exists = beat.arena.tokens.some((t) => t.id === ch.id);
    if (!exists) {
      beat.arena.tokens.push({
        id: ch.id,
        name: ch.name,
        type: 'player',
        x: 2,
        y: Math.max(1, Math.min(rows - 2, Math.floor(rows / 2) - 1 + pIdx)),
        color: '#38bdf8',
        hp: ch.hp,
        maxHp: ch.maxHp,
      });
      pIdx += 1;
    }
  }

  let mCounter = 0;
  for (const enc of encounters) {
    const baseName = String(enc.name || 'Tower Mob').trim() || 'Tower Mob';
    const scaled = scaleMonsterForFloor(
      {
        name: baseName,
        maxHp: Number(enc.maxHp || 14),
        ac: Number(enc.ac || 11),
        dr: Number(enc.dr || 0),
        attackFormula: enc.attackFormula || '1d20+3',
        damageFormula: enc.damageFormula || '1d6+1',
        iconId: enc.iconId || 'goblin',
        skills: enc.skills || [],
        loot: {
          xp: 25 + (beat.floor || 1) * 10,
          gold: 6 + (beat.floor || 1) * 3,
          manaStones: 0,
          items: [],
        },
      },
      beat.floor || 1,
    );

    const x = Math.max(4, Math.min(cols - 2, cols - 4 - (mCounter % 3)));
    const y = Math.max(1, Math.min(rows - 2, 2 + mCounter * 2));
    const res = spawnMonsterAction(ctx, {
      name: baseName,
      floor: beat.floor || 1,
      maxHp: scaled.maxHp,
      ac: scaled.ac,
      dr: scaled.dr,
      attackFormula: scaled.attackFormula,
      damageFormula: scaled.damageFormula,
      skills: scaled.skills,
      loot: scaled.loot,
      iconId: scaled.iconId || enc.iconId || 'goblin',
      x,
      y,
    });
    if ('monster' in res && res.monster) {
      const m = res.monster as Monster;
      beat.arena.tokens.push({
        id: m.id,
        name: m.name,
        type: 'monster',
        x,
        y,
        color: '#ef4444',
        hp: m.hp,
        maxHp: m.maxHp,
        iconId: m.iconId,
      });
    }
    mCounter += 1;
  }

  beat.arena.chests = beat.arena.chests || [];
  if (beat.treasures && beat.treasures.length > 0 && beat.arena.chests.length === 0) {
    beat.treasures.forEach((tr, idx) => {
      beat.arena.chests.push({
        id: `chest-${Date.now().toString(36)}-${idx}`,
        name: tr.name || 'Treasure Chest',
        tier: 'Common',
        x: Math.max(4, cols - 3),
        y: Math.max(2, Math.floor(rows / 2) + idx),
        opened: false,
        gold: tr.gold ?? 25,
        manaStones: tr.manaStones ?? 1,
        itemName: tr.name || 'Adventurer Supplies',
        itemCategory: tr.category || 'relic',
      });
    });
  }
}

export function syncLinkedExplorationHubOnBeatEnd(
  ctx: ActionRequestContext,
  linkedBeat: StoryBeat,
  outcome: 'resolved' | 'failed',
): void {
  if (!linkedBeat.returnToBeatId) return;
  const hubBeat = (ctx.state.storyBeats || []).find(
    (b) => b.id === linkedBeat.returnToBeatId && b.beatType === 'exploration_hub' && b.explorationHub,
  );
  if (!hubBeat || !hubBeat.explorationHub) return;

  const hub = hubBeat.explorationHub;
  const zone = hub.zones.find(
    (z) => z.id === linkedBeat.hubZoneId || z.linkedBeatId === linkedBeat.id,
  );
  if (!zone) return;

  if (outcome === 'resolved') {
    zone.status = 'cleared';
    zone.clearedAt = new Date().toISOString();
    for (const [charId, votedZoneId] of Object.entries(hub.votes || {})) {
      if (votedZoneId === zone.id) {
        delete hub.votes[charId];
      }
    }
    grantZoneUnlocks(ctx, hubBeat, zone);

    const allCleared = hub.zones.length > 0 && hub.zones.every((z) => z.status === 'cleared');
    if (allCleared) {
      pushHubLog(hub, 'All surrounding areas explored — Next Chapter gate is ready!', 'chapter');
    }
  } else {
    zone.status = 'available';
    pushHubLog(hub, `Party retreated from "${zone.title}". It remains open to retry.`, 'combat');
  }

  hubBeat.status = 'active';
  hubBeat.presented = true;
}

export function explorationHubAction(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
): ActionResult {
  const isDm = ctx.role === 'dm';
  const action = String(payload.action || '').trim();
  const beatId = String(payload.beatId || '').trim();
  const hubBeat =
    (ctx.state.storyBeats || []).find(
      (b) =>
        (beatId ? b.id === beatId : b.status === 'active') &&
        b.beatType === 'exploration_hub',
    ) ||
    (ctx.state.storyBeats || []).find((b) => b.beatType === 'exploration_hub');

  if (!hubBeat) {
    return { status: 404, error: 'Exploration Hub beat not found.' };
  }
  if (!hubBeat.explorationHub) {
    hubBeat.explorationHub = craftExplorationHubState({
      floor: hubBeat.floor || 1,
      title: hubBeat.title,
    });
  }
  const hub = hubBeat.explorationHub;

  if (action === 'vote_zone') {
    const zoneId = String(payload.zoneId || '').trim();
    const zone = hub.zones.find((z) => z.id === zoneId);
    if (!zone) return { status: 404, error: 'Exploration zone not found.' };
    if (zone.status === 'cleared') {
      return { status: 400, error: 'That area is already cleared!' };
    }

    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'vote on the next exploration area',
    );
    if (error || !ch) return error!;

    hub.votes = hub.votes || {};
    hub.votes[ch.id] = zone.id;
    commitState(ctx);
    return { ok: true, beat: hubBeat, explorationHub: hub };
  }

  if (!isDm && action !== 'return_to_hub') {
    return { status: 403, error: 'Only the Dungeon Master can perform this Exploration Hub action.' };
  }

  if (action === 'launch_zone') {
    const zoneId = String(payload.zoneId || '').trim();
    const zone = hub.zones.find((z) => z.id === zoneId);
    if (!zone) return { status: 404, error: 'Exploration zone not found.' };

    let linkedBeat = zone.linkedBeatId
      ? (ctx.state.storyBeats || []).find((b) => b.id === zone.linkedBeatId)
      : undefined;
    const wasInProgress =
      zone.status === 'in_progress' &&
      Boolean(linkedBeat && linkedBeat.status !== 'resolved' && linkedBeat.status !== 'failed');

    if (!linkedBeat || linkedBeat.status === 'resolved' || linkedBeat.status === 'failed') {
      const floor = hubBeat.floor || 1;
      const biome = hubBeat.arena?.biome || 'forest';
      const encounters = zone.encounters || [];
      const isCombat = zone.zoneKind === 'combat' || encounters.length > 0;
      const arena = createDefaultBeatArena(16, 16, ctx.state.characters);
      arena.biome = biome;
      arena.terrain = generateArenaTerrainFromPrompt(zone.title, 16, 16).terrain;

      linkedBeat = {
        id: `beat-hubzone-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
        order: (ctx.state.storyBeats || []).length + 1,
        floor,
        sessionId: hubBeat.sessionId || null,
        beatType: isCombat ? 'combat' : 'narration',
        returnToBeatId: hubBeat.id,
        hubZoneId: zone.id,
        title: `${floor}F • ${zone.title}`,
        narration: zone.summary,
        dmSecret: `Linked Exploration Hub Zone (${zone.rewards.map((r) => r.label).join(', ') || 'Area Clear'}).`,
        presented: true,
        status: 'active',
        xpReward: zone.xpReward ?? 60 + floor * 20,
        maxRounds: DEFAULT_COMBAT_MAX_ROUNDS,
        arena,
        encounters,
        treasures: zone.treasures || [],
        prompts: isCombat
          ? []
          : [
              {
                id: `prompt-${Date.now().toString(36)}`,
                question: `How do the Adventurers investigate "${zone.title}"?`,
                target: 'all',
                targetName: 'All Players (Group)',
                options: [
                  'Search carefully for relics and clues',
                  'Push deeper into the chamber',
                  'Inspect the markings on the walls',
                ],
                askedAt: new Date().toISOString(),
                answers: [],
              },
            ],
      };

      ctx.state.storyBeats = ctx.state.storyBeats || [];
      ctx.state.storyBeats.push(linkedBeat);
      zone.linkedBeatId = linkedBeat.id;

      if (isCombat && encounters.length > 0) {
        ctx.state.monsters = [];
        spawnZoneBeatMonsters(ctx, linkedBeat, encounters);
        ctx.state.map.tokens = [...(linkedBeat.arena.tokens || [])];
        ctx.state.combat = {
          active: true,
          round: 1,
          turnIndex: 0,
          activeBeatId: linkedBeat.id,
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
      }
    } else {
      linkedBeat.status = 'active';
      linkedBeat.presented = true;
    }

    for (const b of ctx.state.storyBeats || []) {
      if (b.id !== linkedBeat.id) {
        b.presented = false;
        if (b.status === 'active') {
          b.status = 'upcoming';
        }
      }
    }
    linkedBeat.status = 'active';
    linkedBeat.presented = true;

    zone.status = 'in_progress';
    if (!wasInProgress) {
      pushHubLog(hub, `Party headed out to "${zone.title}".`, 'combat');
      pushSystemToast(ctx, {
        title: 'EXPLORATION LAUNCHED',
        message: `Now entering: ${zone.title}`,
        category: 'story',
      });
    }

    commitState(ctx);
    return { ok: true, beat: hubBeat, linkedBeat, explorationHub: hub };
  }

  if (action === 'dm_set_zone_status') {
    const zoneId = String(payload.zoneId || '').trim();
    const nextStatus = String(payload.status || '').trim() as ExplorationHubZone['status'];
    if (!['available', 'in_progress', 'cleared'].includes(nextStatus)) {
      return { status: 400, error: 'Invalid zone status.' };
    }
    const zone = hub.zones.find((z) => z.id === zoneId);
    if (!zone) return { status: 404, error: 'Exploration zone not found.' };

    zone.status = nextStatus;
    if (nextStatus === 'cleared') {
      zone.clearedAt = zone.clearedAt || new Date().toISOString();
      for (const [charId, votedZoneId] of Object.entries(hub.votes || {})) {
        if (votedZoneId === zone.id) delete hub.votes[charId];
      }
      grantZoneUnlocks(ctx, hubBeat, zone);
    }
    commitState(ctx);
    return { ok: true, beat: hubBeat, explorationHub: hub };
  }

  if (action === 'return_to_hub') {
    const childBeatId = String(payload.childBeatId || '').trim();
    const childBeat = childBeatId
      ? (ctx.state.storyBeats || []).find((b) => b.id === childBeatId && b.returnToBeatId === hubBeat.id)
      : (ctx.state.storyBeats || []).find((b) => b.returnToBeatId === hubBeat.id && b.presented);
    const childConcluded = Boolean(
      childBeat && (childBeat.status === 'resolved' || childBeat.status === 'failed'),
    );
    if (!isDm && !childConcluded) {
      return { status: 403, error: 'Only the Dungeon Master can return the party before this area concludes.' };
    }
    for (const b of ctx.state.storyBeats || []) {
      if (b.id !== hubBeat.id) {
        b.presented = false;
        if (b.status === 'active') {
          b.status = 'upcoming';
        }
      }
    }
    if (ctx.state.combat?.active) {
      ctx.state.combat.active = false;
    }
    hubBeat.status = 'active';
    hubBeat.presented = true;
    commitState(ctx);
    return { ok: true, beat: hubBeat, explorationHub: hub };
  }

  if (action === 'complete_hub') {
    const force = Boolean(payload.force);
    const allCleared = hub.zones.every((z) => z.status === 'cleared');
    if (hub.requireAllCleared && !allCleared && !force) {
      const remaining = hub.zones.filter((z) => z.status !== 'cleared').length;
      return {
        status: 400,
        error: `${remaining} surrounding area(s) still remain! Clear all areas or use DM Override to continue.`,
      };
    }

    for (const zone of hub.zones) {
      if (zone.status !== 'cleared' && force) {
        zone.status = 'cleared';
        zone.clearedAt = zone.clearedAt || new Date().toISOString();
        grantZoneUnlocks(ctx, hubBeat, zone);
      }
    }

    hub.chapterUnlocked = true;
    hubBeat.status = 'resolved';
    grantBeatCompletionUnlocks(ctx, hubBeat);
    pushHubLog(hub, 'All explorations complete — Next Chapter unlocked!', 'chapter');
    pushSystemToast(ctx, {
      title: 'CHAPTER GATE UNLOCKED!',
      message: `${hub.hubTitle} completed. Adventurers may advance to the next chapter!`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      category: 'story',
      actor: 'Party',
      summary: `Completed "${hubBeat.title}" (${hub.zones.length}/${hub.zones.length} areas cleared) and unlocked the next chapter.`,
    });
    const allBeats = ctx.state.storyBeats || [];
    const hubIdx = allBeats.findIndex((b) => b.id === hubBeat.id);
    const nextBeat =
      allBeats.slice(hubIdx + 1).find((b) => b.status === 'upcoming' && !b.returnToBeatId) ||
      allBeats.find((b) => b.id !== hubBeat.id && b.status === 'upcoming' && !b.returnToBeatId) ||
      null;
    commitState(ctx);
    return {
      ok: true,
      beat: hubBeat,
      explorationHub: hub,
      nextBeatId: nextBeat?.id || null,
      nextBeatTitle: nextBeat?.title || null,
    };
  }

  return { status: 400, error: `Unknown exploration_hub_action: ${action}` };
}

export function awakenJobAction(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
): ActionResult {
  const jobId = String(payload.jobId || '').trim().toLowerCase();
  if (!jobId) {
    return { status: 400, error: 'jobId is required.' };
  }

  const unlocked = (ctx.state.unlockedJobs || []).find(
    (j) => j.id.toLowerCase() === jobId || j.name.toLowerCase() === jobId,
  );
  if (!unlocked) {
    return { status: 400, error: 'That Job has not been unlocked yet!' };
  }

  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'awaken a Job',
  );
  if (error || !ch) return error!;

  ch.stats = ch.stats || {};
  ch.skills = ch.skills || [];
  ch.spells = ch.spells || [];

  if (ch.appliedJobBonuses) {
    for (const [stat, delta] of Object.entries(ch.appliedJobBonuses)) {
      ch.stats[stat] = Math.max(1, Number(ch.stats[stat] ?? 10) - Number(delta || 0));
    }
  }
  if (ch.awakenedJobId) {
    const prevPrefix = `job-${ch.awakenedJobId.toLowerCase()}-`;
    ch.skills = ch.skills.filter((s) => !String(s.id || '').startsWith(prevPrefix));
    ch.spells = ch.spells.filter((sp) => !String(sp.id || '').startsWith(prevPrefix));
  }

  const applied: Record<string, number> = {};
  for (const [stat, delta] of Object.entries(unlocked.statBonuses || {})) {
    const d = Number(delta || 0);
    if (d !== 0) {
      ch.stats[stat] = Number(ch.stats[stat] ?? 10) + d;
      applied[stat] = d;
    }
  }
  ch.appliedJobBonuses = applied;
  ch.awakenedJobId = unlocked.id;
  ch.className = unlocked.name;

  if (unlocked.starterSkill) {
    const exists = ch.skills.some((s) => s.id === unlocked.starterSkill!.id);
    if (!exists) {
      ch.skills.push({
        id: unlocked.starterSkill.id,
        name: unlocked.starterSkill.name,
        description: unlocked.starterSkill.description,
        stat: Object.keys(unlocked.statBonuses || {})[0] || 'STR',
        bonus: 2,
        mpCost: unlocked.starterSkill.mpCost ?? 2,
      });
    }
  }

  if (unlocked.starterSpell) {
    const exists = ch.spells.some((sp) => sp.id === unlocked.starterSpell!.id);
    if (!exists) {
      ch.spells.push({
        id: unlocked.starterSpell.id,
        name: unlocked.starterSpell.name,
        element: unlocked.starterSpell.element,
        mpCost: unlocked.starterSpell.mpCost,
        damageDice: unlocked.starterSpell.kind === 'heal' ? '' : unlocked.starterSpell.power,
        damageType: unlocked.starterSpell.kind === 'heal' ? 'Healing' : unlocked.starterSpell.element,
        rangeSpaces: 4,
        areaText: 'Single Target',
        actionType: 'Action',
        explanation: unlocked.starterSpell.description,
        ...(unlocked.starterSpell.kind === 'heal' ? { healFormula: unlocked.starterSpell.power } : {}),
        spellCategory: unlocked.starterSpell.kind === 'heal' ? 'utility' : 'damage',
      });
    }
  }

  syncCharacterDerived(ctx, ch.id);
  logPlayerHistory(ctx.state, ch.id, 'system', `Awakened the ${unlocked.name} Job!`);
  pushSystemToast(ctx, {
    title: 'JOB AWAKENED!',
    message: `${ch.name} awakened as ${unlocked.icon} ${unlocked.name}!`,
    category: 'loot',
    target: ch.id,
  });

  commitState(ctx);
  return { ok: true, character: ch, job: unlocked };
}
