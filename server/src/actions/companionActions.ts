import crypto from 'node:crypto';
import {
  DEFAULT_FAMILIAR_CATALOG,
  DEFAULT_PET_CATALOG,
  DEFAULT_TREAT_CATALOG,
  UNIT_EFFECT_META,
  buildTreatInventoryItem,
  canPetEvolve,
  computeActiveEffectModifiers,
  computeReachableMoveCells,
  computeStatModifier,
  computeTameDc,
  createPetFromMonster,
  createPetFromTemplate,
  getMaxActivePets,
  grantPetIntimacyXp,
  grantPetXp,
  isMonsterTamable,
  isPartyInCombat,
  recomputePetStats,
  scaleSpellForLevel,
  spaceDistanceBetweenPoints,
  type Character,
  type FamiliarTemplate,
  type GameState,
  type PetTemplate,
  type PlayerPet,
  type StoryBeat,
} from '../../../shared';
import {
  applyIncomingDamageToCharacter,
  applyUnitEffect,
  commitState,
  logPlayerHistory,
  pushArenaFx,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  recordChronicleEvent,
  removeMonsterTokensFromMaps,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
} from '../services/gameHelpers';
import {
  despawnSummonerFamiliars,
  findFamiliarInBeat,
  findPetById,
  removeCombatantPreservingTurn,
  saveCombatSnapshotToBeat,
} from '../services/beatCombatSync';
import { rollDiceServer, rollSingleDie } from '../services/dice';
import { applyTerrainOnEnter } from '../services/terrainEffects';
import { checkAndTriggerBeatVictory } from './combat/combatVictory';
import { applyDirectDamageToCompanion, inflictDamageAction } from './combat/damageAndReactions';
import { initiativeAction } from './combat/initiativeAndDice';
import type { ActionRequestContext, ActionResult } from './types';

export function shareXpToActivePets(state: GameState, ch: Character, xpAmount: number): void {
  const gain = Math.max(0, Math.floor(Number(xpAmount || 0)));
  if (gain <= 0) return;
  ch.pets = Array.isArray(ch.pets) ? ch.pets : [];
  ch.activePetIds = Array.isArray(ch.activePetIds) ? ch.activePetIds : [];
  const activeSet = new Set(ch.activePetIds);
  for (const pet of ch.pets) {
    if (!activeSet.has(pet.id)) continue;
    const res = grantPetXp(pet, gain, ch.level);
    if (res.leveledUp) {
      logPlayerHistory(
        state,
        ch.id,
        'xp',
        `Pet ${pet.name} grew to Level ${pet.level} (+${gain} XP)!`,
      );
    }
  }
}

export function restorePetsOnRest(ch: Character, mode: 'short' | 'long'): void {
  ch.pets = Array.isArray(ch.pets) ? ch.pets : [];
  for (const pet of ch.pets) {
    if (mode === 'long') {
      pet.fainted = false;
      pet.hp = pet.maxHp;
      pet.mp = pet.maxMp;
      pet.activeEffects = [];
    } else {
      const hpRestore = Math.max(1, Math.ceil(Number(pet.maxHp || 1) * 0.5));
      const mpRestore = Math.max(0, Math.ceil(Number(pet.maxMp || 0) * 0.5));
      if (pet.fainted) {
        pet.fainted = false;
        pet.hp = Math.min(pet.maxHp, hpRestore);
        pet.mp = Math.min(pet.maxMp, Math.max(Number(pet.mp || 0), mpRestore));
      } else {
        pet.hp = Math.min(pet.maxHp, Math.max(0, Number(pet.hp || 0)) + hpRestore);
        pet.mp = Math.min(pet.maxMp, Math.max(0, Number(pet.mp || 0)) + mpRestore);
      }
      pet.activeEffects = (pet.activeEffects || []).filter((e) => e.category === 'buff');
    }
  }
}

function getPetCatalog(state: GameState): PetTemplate[] {
  return state.petCatalog && state.petCatalog.length > 0 ? state.petCatalog : DEFAULT_PET_CATALOG;
}

function getFamiliarCatalog(state: GameState): FamiliarTemplate[] {
  return state.familiarCatalog && state.familiarCatalog.length > 0
    ? state.familiarCatalog
    : DEFAULT_FAMILIAR_CATALOG;
}

export function addTreatToInventory(ch: Character, treatId: string, qty = 1): { itemName: string; qty: number } | null {
  const treat =
    DEFAULT_TREAT_CATALOG.find((t) => t.id === treatId) ||
    DEFAULT_TREAT_CATALOG.find((t) => t.name.toLowerCase() === treatId.toLowerCase());
  if (!treat) return null;
  const count = Math.max(1, Math.min(99, Math.floor(Number(qty || 1))));
  ch.inventory = Array.isArray(ch.inventory) ? ch.inventory : [];
  const existing = ch.inventory.find(
    (it) => it.category === 'treat' && (it.id === treat.id || it.name.toLowerCase() === treat.name.toLowerCase()),
  );
  if (existing) {
    existing.qty = Number(existing.qty || 1) + count;
    existing.treatIntimacyXp = existing.treatIntimacyXp ?? treat.treatIntimacyXp;
    existing.treatTameBonus = existing.treatTameBonus ?? treat.treatTameBonus;
    existing.treatHealHp = existing.treatHealHp ?? treat.treatHealHp;
  } else {
    ch.inventory.push(buildTreatInventoryItem(treat, count));
  }
  return { itemName: treat.name, qty: count };
}

export function petAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const sub = String(payload.subAction || '').trim().toLowerCase();

  // DM-only catalog & grant actions
  if (sub === 'dm_grant_pet') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can grant Pets.' };
    const charId = String(payload.characterId || '').trim();
    const ch = ctx.state.characters[charId];
    if (!ch) return { status: 404, error: 'Target Adventurer not found.' };

    const templateId = String(payload.templateId || '').trim();
    const catalog = getPetCatalog(ctx.state);
    const tpl = catalog.find((p) => p.id === templateId) || catalog[0];
    if (!tpl) return { status: 404, error: 'Pet template not found.' };

    const rawLevel = Number(payload.level || 1);
    const clampedLevel = Math.max(1, Math.min(ch.level, Math.floor(rawLevel || 1)));
    const pet = createPetFromTemplate(tpl, {
      level: clampedLevel,
      name: payload.name ? String(payload.name).trim().slice(0, 40) : undefined,
      obtainedFrom: payload.obtainedFrom ? String(payload.obtainedFrom).trim().slice(0, 80) : 'DM Grant',
    });

    ch.pets = Array.isArray(ch.pets) ? ch.pets : [];
    ch.activePetIds = Array.isArray(ch.activePetIds) ? ch.activePetIds : [];
    ch.pets.push(pet);
    if (ch.activePetIds.length < getMaxActivePets(ch.level)) {
      ch.activePetIds.push(pet.id);
    }

    logPlayerHistory(ctx.state, ch.id, 'loot', `Obtained Pet: ${pet.name} (${pet.speciesName}, Lv ${pet.level})`);
    pushSystemToast(ctx, {
      title: 'NEW PET COMPANION!',
      message: `${ch.name} bonded with ${pet.name} (${pet.speciesName}, Lv ${pet.level})!`,
      category: 'loot',
      target: ch.id,
    });
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor || 1)),
      category: 'loot',
      actor: ch.name,
      summary: `${ch.name} obtained Pet companion ${pet.name} (${pet.speciesName}, Lv ${pet.level}).`,
    });
    commitState(ctx);
    return { ok: true, pet, character: ch };
  }

  if (sub === 'dm_grant_treat') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can grant Treats.' };
    const charId = String(payload.characterId || '').trim();
    const ch = ctx.state.characters[charId];
    if (!ch) return { status: 404, error: 'Target Adventurer not found.' };
    const treatId = String(payload.treatId || 'treat-tower-jerky').trim();
    const qty = Math.max(1, Math.min(99, Math.floor(Number(payload.qty || 1))));
    const added = addTreatToInventory(ch, treatId, qty);
    if (!added) return { status: 404, error: 'Treat template not found.' };

    logPlayerHistory(ctx.state, ch.id, 'loot', `Received ${added.qty}× ${added.itemName}`);
    pushSystemToast(ctx, {
      title: 'TREATS RECEIVED',
      message: `${ch.name} received ${added.qty}× ${added.itemName}!`,
      category: 'loot',
      target: ch.id,
    });
    commitState(ctx);
    return { ok: true, treatName: added.itemName, qty: added.qty, character: ch };
  }

  if (sub === 'dm_save_pet_template') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can edit the Pet catalog.' };
    const raw = payload.template as Partial<PetTemplate> | undefined;
    if (!raw || !raw.speciesName) return { status: 400, error: 'Pet template speciesName is required.' };
    ctx.state.petCatalog = getPetCatalog(ctx.state).map((p) => ({ ...p }));
    const id = String(raw.id || `pet-custom-${Date.now().toString(36)}`).trim();
    const baseTpl = DEFAULT_PET_CATALOG[0];
    const next: PetTemplate = {
      ...baseTpl,
      ...raw,
      id,
      speciesName: String(raw.speciesName).trim().slice(0, 50),
      description: String(raw.description || `Custom Tower companion: ${raw.speciesName}`).trim().slice(0, 240),
      evolutions: Array.isArray(raw.evolutions) && raw.evolutions.length === 3 ? raw.evolutions : baseTpl.evolutions,
      baseStats: raw.baseStats ? { ...baseTpl.baseStats, ...raw.baseStats } : { ...baseTpl.baseStats },
    };
    const idx = ctx.state.petCatalog.findIndex((p) => p.id === id);
    if (idx >= 0) ctx.state.petCatalog[idx] = next;
    else ctx.state.petCatalog.push(next);
    commitState(ctx);
    return { ok: true, template: next };
  }

  if (sub === 'dm_save_familiar_template') {
    if (ctx.role !== 'dm') return { status: 403, error: 'Only the Dungeon Master can edit the Familiar catalog.' };
    const raw = payload.template as Partial<FamiliarTemplate> | undefined;
    if (!raw || !raw.name) return { status: 400, error: 'Familiar template name is required.' };
    ctx.state.familiarCatalog = getFamiliarCatalog(ctx.state).map((f) => ({ ...f }));
    const id = String(raw.id || `fam-custom-${Date.now().toString(36)}`).trim();
    const baseTpl = DEFAULT_FAMILIAR_CATALOG[0];
    const next: FamiliarTemplate = {
      ...baseTpl,
      ...raw,
      id,
      name: String(raw.name).trim().slice(0, 50),
      description: String(raw.description || `Custom Tower familiar: ${raw.name}`).trim().slice(0, 240),
      baseStats: raw.baseStats ? { ...baseTpl.baseStats, ...raw.baseStats } : { ...baseTpl.baseStats },
      spells: Array.isArray(raw.spells) ? raw.spells : [],
    };
    const idx = ctx.state.familiarCatalog.findIndex((f) => f.id === id);
    if (idx >= 0) ctx.state.familiarCatalog[idx] = next;
    else ctx.state.familiarCatalog.push(next);
    commitState(ctx);
    return { ok: true, template: next };
  }

  // In-combat Taming (uses Adventurer's consumable action, no petId required)
  if (sub === 'tame_monster') {
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'tame monsters',
    );
    if (error || !ch) return error!;
    if (ctx.role !== 'dm' && ctx.state.session?.status !== 'active') {
      return { status: 403, error: 'Cannot tame monsters while the session is paused.' };
    }
    if (Number(ch.hp ?? 0) <= 0) {
      return { status: 400, error: 'Fallen Adventurers cannot tame monsters.' };
    }

    const beatId = String(payload.beatId || ctx.state.combat?.activeBeatId || '').trim();
    const beat = (ctx.state.storyBeats || []).find((b) => b.id === beatId);
    if (!beat?.arena) return { status: 404, error: 'Combat arena not found.' };

    const activeComb = ctx.state.combat?.combatants?.[ctx.state.combat?.turnIndex ?? 0];
    if (ctx.role !== 'dm' && activeComb && activeComb.id !== ch.id) {
      return { status: 400, error: `Wait for your turn to throw a Treat (currently ${activeComb.name}'s turn).` };
    }

    const playerTok = beat.arena.tokens.find((t) => t.id === ch.id);
    if (!playerTok) return { status: 400, error: 'You must be deployed on the arena to tame a monster.' };
    if (ctx.role !== 'dm' && playerTok.hasUsedConsumableThisTurn) {
      return { status: 400, error: 'You already used an item this turn!' };
    }

    const monsterId = String(payload.monsterId || '').trim();
    const mon = (ctx.state.monsters || []).find((m) => m.id === monsterId);
    const monTok = beat.arena.tokens.find((t) => t.type === 'monster' && t.id === monsterId);
    if (!mon || !monTok || Number(mon.hp ?? 0) <= 0) {
      return { status: 404, error: 'Living target monster not found on arena.' };
    }
    if (!isMonsterTamable(mon)) {
      return { status: 400, error: `${mon.name} is too powerful or untamable!` };
    }
    const maxHp = Math.max(1, Number(mon.maxHp || 1));
    const curHp = Math.max(0, Number(mon.hp ?? 0));
    if (curHp / maxHp > 0.3) {
      return { status: 400, error: `${mon.name} must be weakened to 30% HP or lower to tame (${Math.round((curHp / maxHp) * 100)}% HP).` };
    }
    const dist = spaceDistanceBetweenPoints(playerTok.x, playerTok.y, monTok.x, monTok.y);
    if (dist > 3) {
      return { status: 400, error: `Move within 3 Spaces of ${mon.name} to throw a Treat (${dist} Spaces away).` };
    }

    const itemId = String(payload.itemId || '').trim();
    ch.inventory = Array.isArray(ch.inventory) ? ch.inventory : [];
    const itemIdx = ch.inventory.findIndex((it) => it.id === itemId && it.category === 'treat');
    if (itemIdx < 0) return { status: 404, error: 'Treat item not found in inventory.' };
    const treatItem = ch.inventory[itemIdx];
    const treatBonus = Math.max(0, Number(treatItem.treatTameBonus || 1));

    // All preconditions met -> consume 1 Treat and mark consumable used
    if (Number(treatItem.qty || 1) > 1) treatItem.qty = Number(treatItem.qty) - 1;
    else ch.inventory.splice(itemIdx, 1);
    playerTok.hasUsedConsumableThisTurn = true;

    const perMod = computeStatModifier(Number(ch.stats?.PER ?? 10), ctx.state.mechanics, ch);
    const luckMod = computeStatModifier(Number(ch.stats?.LUCK ?? 10), ctx.state.mechanics, ch);
    const bestMod = Math.max(perMod, luckMod);
    const dc = computeTameDc(mon.floor);
    const d20 = rollSingleDie(20);
    const total = d20 + bestMod + treatBonus;
    const tamed = d20 === 20 || (d20 !== 1 && total >= dc);

    if (tamed) {
      const newPet = createPetFromMonster(mon, ch.level);
      ch.pets = Array.isArray(ch.pets) ? ch.pets : [];
      ch.activePetIds = Array.isArray(ch.activePetIds) ? ch.activePetIds : [];
      ch.pets.push(newPet);
      if (ch.activePetIds.length < getMaxActivePets(ch.level)) {
        ch.activePetIds.push(newPet.id);
      }
      // Remove monster from battle & despawn its Enemy Familiars (no kill loot/chests)
      mon.hp = 0;
      removeMonsterTokensFromMaps(ctx.state, mon.id);
      removeCombatantPreservingTurn(ctx.state, mon.id);
      despawnSummonerFamiliars(ctx.state, beat, mon.id);
      saveCombatSnapshotToBeat(ctx.state, beat.id);

      pushArenaFx(ctx.state, {
        beatId: beat.id,
        kind: 'buff',
        attackerId: ch.id,
        targetId: mon.id,
        from: { x: playerTok.x, y: playerTok.y },
        to: { x: monTok.x, y: monTok.y },
        label: `Tamed ${mon.name}!`,
        unitPopups: [{ x: monTok.x, y: monTok.y, badge: 'TAMED!', tone: 'heal' }],
      });
      const summary = `${ch.name} threw ${treatItem.name} (Rolled ${total} vs DC ${dc}) and TAMED ${mon.name}!`;
      logPlayerHistory(ctx.state, ch.id, 'loot', summary);
      recordChronicleEvent(ctx.state, {
        floor: Math.max(1, Number(mon.floor || 1)),
        beatId: beat.id,
        beatTitle: beat.title,
        category: 'loot',
        actor: ch.name,
        target: mon.name,
        summary,
      });
      pushSystemToast(ctx, { title: 'MONSTER TAMED!', message: summary, category: 'loot' });
      checkAndTriggerBeatVictory(ctx, beat);
      commitState(ctx);
      return { ok: true, tamed: true, roll: { d20, mod: bestMod, treatBonus, total, dc }, pet: newPet, character: ch };
    }

    pushArenaFx(ctx.state, {
      beatId: beat.id,
      kind: 'ranged',
      attackerId: ch.id,
      targetId: mon.id,
      from: { x: playerTok.x, y: playerTok.y },
      to: { x: monTok.x, y: monTok.y },
      miss: true,
      unitPopups: [{ x: monTok.x, y: monTok.y, tokenId: mon.id, badge: 'RESISTED', tone: 'warn' }],
    });
    const failSummary = `${ch.name} threw ${treatItem.name} (Rolled ${total} vs DC ${dc}) — ${mon.name} resisted the Treat!`;
    pushSystemToast(ctx, { title: 'TAMING FAILED', message: failSummary, category: 'combat' });
    commitState(ctx);
    return { ok: true, tamed: false, roll: { d20, mod: bestMod, treatBonus, total, dc }, character: ch };
  }

  // Player-owned or DM-delegated Pet actions
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'manage Pets',
  );
  if (error || !ch) return error!;

  ch.pets = Array.isArray(ch.pets) ? ch.pets : [];
  ch.activePetIds = Array.isArray(ch.activePetIds) ? ch.activePetIds : [];

  const petId = String(payload.petId || '').trim();
  const pet: PlayerPet | undefined = ch.pets.find((p) => p.id === petId);
  if (!pet) return { status: 404, error: 'Pet not found on this Adventurer.' };

  if (sub === 'set_active') {
    if (ctx.role !== 'dm' && isPartyInCombat(ctx.state)) {
      return { status: 400, error: 'Cannot swap active Pets during active combat.' };
    }
    const wantActive = Boolean(payload.active);
    const maxActive = getMaxActivePets(ch.level);
    const isActive = ch.activePetIds.includes(pet.id);
    if (wantActive) {
      if (!isActive) {
        if (ch.activePetIds.length >= maxActive) {
          return {
            status: 400,
            error: `Active Pet limit reached (${ch.activePetIds.length}/${maxActive}). Reach Level 10 to deploy 2 Pets.`,
          };
        }
        ch.activePetIds.push(pet.id);
      }
    } else {
      ch.activePetIds = ch.activePetIds.filter((id) => id !== pet.id);
    }
    commitState(ctx);
    return { ok: true, pet, activePetIds: ch.activePetIds, character: ch };
  }

  if (sub === 'rename') {
    const newName = String(payload.name || '').trim().slice(0, 40);
    if (!newName) return { status: 400, error: 'Pet name cannot be empty.' };
    const oldName = pet.name;
    pet.name = newName;
    logPlayerHistory(ctx.state, ch.id, 'system', `Renamed Pet ${oldName} to ${newName}.`);
    commitState(ctx);
    return { ok: true, pet, character: ch };
  }

  if (sub === 'feed_treat') {
    if (isPartyInCombat(ctx.state)) {
      return { status: 400, error: 'Feed Treats to your Pet outside of active combat.' };
    }
    const itemId = String(payload.itemId || '').trim();
    ch.inventory = Array.isArray(ch.inventory) ? ch.inventory : [];
    const idx = ch.inventory.findIndex((it) => it.id === itemId && it.category === 'treat');
    if (idx < 0) return { status: 404, error: 'Treat item not found in inventory.' };
    const item = ch.inventory[idx];
    const intimacyXp = Math.max(10, Number(item.treatIntimacyXp || 35));
    const healHp = Math.max(0, Number(item.treatHealHp || 0));

    if (Number(item.qty || 1) > 1) item.qty = Number(item.qty) - 1;
    else ch.inventory.splice(idx, 1);

    const intimacyRes = grantPetIntimacyXp(pet, intimacyXp);
    let healed = 0;
    if (!pet.fainted && healHp > 0 && pet.hp < pet.maxHp) {
      const before = pet.hp;
      pet.hp = Math.min(pet.maxHp, pet.hp + healHp);
      healed = pet.hp - before;
    }

    logPlayerHistory(
      ctx.state,
      ch.id,
      'system',
      `Fed ${item.name} to ${pet.name} (+${intimacyXp} Intimacy XP${intimacyRes.leveledUp ? `, Intimacy Lv ${pet.intimacyLevel}!` : ''}${healed > 0 ? `, +${healed} HP` : ''}).`,
    );
    pushSystemToast(ctx, {
      title: intimacyRes.leveledUp ? 'PET INTIMACY UP!' : 'PET FED',
      message: `${pet.name} enjoyed ${item.name} (+${intimacyXp} Intimacy${intimacyRes.leveledUp ? ` -> Lv ${pet.intimacyLevel}` : ''}${healed > 0 ? `, +${healed} HP` : ''}).`,
      category: 'loot',
      target: ch.id,
    });
    commitState(ctx);
    return { ok: true, pet, intimacyRes, healed, character: ch };
  }

  if (sub === 'use_potion_on_pet') {
    if (isPartyInCombat(ctx.state)) {
      return { status: 400, error: 'Use potions on Pets outside of active combat.' };
    }
    const itemId = String(payload.itemId || '').trim();
    ch.inventory = Array.isArray(ch.inventory) ? ch.inventory : [];
    const idx = ch.inventory.findIndex((it) => it.id === itemId && (Number(it.healHp || 0) > 0 || Number(it.healMp || 0) > 0));
    if (idx < 0) return { status: 404, error: 'Healing potion not found in inventory.' };
    const item = ch.inventory[idx];
    const healHp = Math.max(0, Number(item.healHp || 0));
    const healMp = Math.max(0, Number(item.healMp || 0));
    if (Number(item.qty || 1) > 1) item.qty = Number(item.qty) - 1;
    else ch.inventory.splice(idx, 1);

    const wasFainted = Boolean(pet.fainted);
    if (wasFainted && healHp > 0) {
      pet.fainted = false;
      pet.hp = Math.min(pet.maxHp, Math.max(1, healHp));
    } else if (healHp > 0) {
      pet.hp = Math.min(pet.maxHp, pet.hp + healHp);
    }
    if (healMp > 0) {
      pet.mp = Math.min(pet.maxMp, pet.mp + healMp);
    }

    logPlayerHistory(
      ctx.state,
      ch.id,
      'system',
      `Used ${item.name} on ${pet.name}${wasFainted ? ' (Revived!)' : ''} (HP ${pet.hp}/${pet.maxHp}).`,
    );
    pushSystemToast(ctx, {
      title: wasFainted ? 'PET REVIVED!' : 'PET HEALED',
      message: `${ch.name} used ${item.name} on ${pet.name} (${pet.hp}/${pet.maxHp} HP).`,
      category: 'loot',
      target: ch.id,
    });
    commitState(ctx);
    return { ok: true, pet, revived: wasFainted, character: ch };
  }

  if (sub === 'evolve') {
    const check = canPetEvolve(pet);
    if (!check.eligible || !check.nextStage) {
      return { status: 400, error: check.reason || 'Pet is not eligible to evolve yet.' };
    }
    const next = check.nextStage;
    const prevName = pet.name;
    pet.evolutionStage = next.stage;
    pet.speciesName = next.formName;
    pet.iconId = next.iconId;
    if (prevName === pet.evolutions?.[next.stage - 1]?.formName) {
      pet.name = next.formName;
    }
    recomputePetStats(pet, false);

    logPlayerHistory(
      ctx.state,
      ch.id,
      'level_up',
      `Pet ${pet.name} evolved to ${next.stageTitle} form (${next.formName})!`,
    );
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor || 1)),
      category: 'level_up',
      actor: ch.name,
      summary: `${ch.name}'s Pet ${pet.name} evolved into ${next.stageTitle} ${next.formName}!`,
    });
    pushSystemToast(ctx, {
      title: `PET EVOLVED: ${next.stageTitle.toUpperCase()}!`,
      message: `${pet.name} evolved into ${next.formName} (${next.statMultiplier}× stats${next.unlockedSpell ? `, learned ${next.unlockedSpell.name}` : ''})!`,
      category: 'loot',
    });
    commitState(ctx);
    return { ok: true, pet, stage: next, character: ch };
  }

  return { status: 400, error: `Unknown pet_action subAction: ${sub}` };
}

export function companionCombatAction(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
): ActionResult {
  const isDm = ctx.role === 'dm';
  const sub = String(payload.subAction || '').trim().toLowerCase();
  const beatId = String(payload.beatId || ctx.state.combat?.activeBeatId || '').trim();
  const beat: StoryBeat | undefined = (ctx.state.storyBeats || []).find((b) => b.id === beatId);

  if (sub === 'toggle_familiar_ai') {
    if (!isDm) return { status: 403, error: 'Only the Dungeon Master can toggle Familiar AI.' };
    if (!beat) return { status: 404, error: 'Story beat not found.' };
    const enabled = Boolean(payload.enabled);
    if (payload.familiarId) {
      const fam = findFamiliarInBeat(beat, String(payload.familiarId));
      if (!fam) return { status: 404, error: 'Familiar not found in this beat.' };
      fam.aiControlled = enabled;
    } else {
      beat.aiFamiliarsEnabled = enabled;
      for (const fam of beat.familiars || []) {
        if (fam.faction === 'enemy') fam.aiControlled = enabled;
      }
    }
    commitState(ctx);
    return { ok: true, aiFamiliarsEnabled: Boolean(beat.aiFamiliarsEnabled), beat };
  }

  if (!beat?.arena) return { status: 404, error: 'Combat arena not found.' };
  const companionId = String(payload.companionId || '').trim();
  if (!companionId) return { status: 400, error: 'companionId is required.' };

  const petFound = findPetById(ctx.state, companionId);
  const famFound = !petFound ? findFamiliarInBeat(beat, companionId) : undefined;
  if (!petFound && !famFound) {
    return { status: 404, error: 'Companion not found in this combat beat.' };
  }

  const isPet = Boolean(petFound);
  const faction: 'ally' | 'enemy' = isPet ? 'ally' : famFound!.faction;
  const ownerCharacterId = isPet ? petFound!.owner.id : (famFound!.ownerCharacterId ?? null);

  // Strict RBAC command ownership
  if (!isDm) {
    if (ctx.state.session?.status !== 'active') {
      return { status: 403, error: 'Cannot command companions while the session is paused.' };
    }
    if (faction === 'enemy') {
      return { status: 403, error: 'Only the Dungeon Master can command Enemy Familiars.' };
    }
    if (!ctx.characterId || ctx.characterId !== ownerCharacterId) {
      return { status: 403, error: 'You can only command your own Pets and Ally Familiars.' };
    }
  }

  const compTok = beat.arena.tokens.find((t) => t.id === companionId);
  if (!compTok) return { status: 404, error: 'Companion token is not on the arena.' };

  const activeComb = ctx.state.combat?.combatants?.[ctx.state.combat?.turnIndex ?? 0];
  if (!payload.forceAction && activeComb && activeComb.id !== companionId) {
    return { status: 400, error: `It is currently ${activeComb.name}'s turn, not ${compTok.name}'s turn.` };
  }

  const compName = isPet ? petFound!.pet.name : famFound!.name;
  const compSpeed = isPet ? petFound!.pet.speedSpaces : famFound!.speedSpaces;
  const compRange = isPet ? petFound!.pet.rangeSpaces : famFound!.rangeSpaces;
  const compAttackBonus = isPet ? petFound!.pet.attackBonus : famFound!.attackBonus;
  const compDamageDice = isPet ? petFound!.pet.damageDice : famFound!.damageDice;
  const compDamageType = isPet ? petFound!.pet.damageType : famFound!.damageType;
  const compActiveEffects = isPet ? petFound!.pet.activeEffects : famFound!.activeEffects;
  const effMods = computeActiveEffectModifiers(compActiveEffects);

  if (sub === 'move') {
    if (effMods.stunned) return { status: 400, error: `${compName} is Stunned and cannot move!` };
    if (!isDm && compTok.hasMovedThisTurn) {
      return { status: 400, error: `${compName} has already moved this turn.` };
    }
    const tx = Math.trunc(Number(payload.x));
    const ty = Math.trunc(Number(payload.y));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return { status: 400, error: 'Valid x, y coordinates required.' };
    const occupied = beat.arena.tokens.some((t) => t.id !== companionId && t.x === tx && t.y === ty);
    if (occupied) return { status: 400, error: 'Target tile is occupied.' };

    const maxSpaces = Math.max(1, Number(compSpeed || 4) + effMods.speedDelta);
    const reachable = computeReachableMoveCells({
      startX: compTok.x,
      startY: compTok.y,
      maxSpaces,
      cols: beat.arena.cols,
      rows: beat.arena.rows,
      terrain: beat.arena.terrain,
    });
    if (!reachable.cells.some((c) => c.x === tx && c.y === ty)) {
      return { status: 400, error: `Destination is out of ${compName}'s movement range (${maxSpaces} spaces).` };
    }
    compTok.x = tx;
    compTok.y = ty;
    compTok.hasMovedThisTurn = true;
    applyTerrainOnEnter(ctx, beat, compTok);
    commitState(ctx);
    return { ok: true, token: compTok };
  }

  if (sub === 'attack') {
    if (effMods.stunned) return { status: 400, error: `${compName} is Stunned and cannot attack!` };
    if (!isDm && Number(compTok.attacksUsedThisTurn || 0) >= 1) {
      return { status: 400, error: `${compName} has already attacked this turn.` };
    }
    const targetId = String(payload.targetId || '').trim();
    const targetType = String(payload.targetType || (faction === 'ally' ? 'monster' : 'player')).trim();
    const tgtTok = beat.arena.tokens.find((t) => t.id === targetId);
    if (!tgtTok) return { status: 404, error: 'Target token not found on arena.' };

    const dist = spaceDistanceBetweenPoints(compTok.x, compTok.y, tgtTok.x, tgtTok.y);
    const maxRange = Math.max(1, Number(compRange || 1));
    if (dist > maxRange && !payload.forceAction) {
      return { status: 400, error: `${compName} is out of range (${dist}/${maxRange} spaces).` };
    }

    const atkMod = compAttackBonus + effMods.hitDelta;
    const atkFormula = `1d20${atkMod >= 0 ? `+${atkMod}` : atkMod}`;
    const atkRoll = rollDiceServer({ formula: atkFormula });
    const isCrit = Boolean(atkRoll.isCrit);
    const dmgRoll = rollDiceServer({ formula: compDamageDice || '1d6+1' });
    const rawDmg = Math.max(1, (isCrit ? dmgRoll.total * 2 : dmgRoll.total) + effMods.dmgDelta);
    compTok.attacksUsedThisTurn = Number(compTok.attacksUsedThisTurn || 0) + 1;

    if (targetType === 'monster') {
      const mon = (ctx.state.monsters || []).find((m) => m.id === targetId);
      if (!mon || Number(mon.hp ?? 0) <= 0) return { status: 404, error: 'Living target monster not found.' };
      const isHit = isCrit || (!atkRoll.isFumble && atkRoll.total >= mon.ac);
      if (!isHit) {
        pushArenaFx(ctx.state, {
          beatId: beat.id,
          kind: maxRange >= 2 ? 'ranged' : 'melee',
          attackerId: companionId,
          targetId: mon.id,
          from: { x: compTok.x, y: compTok.y },
          to: { x: tgtTok.x, y: tgtTok.y },
          miss: true,
          unitPopups: [{ x: tgtTok.x, y: tgtTok.y, tokenId: mon.id, badge: 'MISS', tone: 'miss' }],
        });
        commitState(ctx);
        return { ok: true, hit: false, attackRoll: atkRoll, targetAc: mon.ac };
      }
      // Credit owning Adventurer as killerCharacterId for loot/XP/chronicle; lock attackArea to 'single' so owner weapon AoE is not hijacked
      const dmgRes = inflictDamageAction(
        { ...ctx, role: 'dm' },
        {
          monsterId: mon.id,
          attackerId: ownerCharacterId || undefined,
          attackerName: compName,
          rawDamage: rawDmg,
          damageType: compDamageType,
          attackArea: 'single',
          isCrit,
          includeStatMod: false,
          beatId: beat.id,
        },
      );
      return { ...dmgRes, hit: true, attackRoll: atkRoll };
    }

    if (targetType === 'pet' || targetType === 'familiar') {
      const targetAc =
        targetType === 'pet'
          ? Number(findPetById(ctx.state, targetId)?.pet.ac ?? 12)
          : Number(findFamiliarInBeat(beat, targetId)?.ac ?? 12);
      const isHit = isCrit || (!atkRoll.isFumble && atkRoll.total >= targetAc);
      if (!isHit) {
        pushArenaFx(ctx.state, {
          beatId: beat.id,
          kind: maxRange >= 2 ? 'ranged' : 'melee',
          attackerId: companionId,
          targetId,
          from: { x: compTok.x, y: compTok.y },
          to: { x: tgtTok.x, y: tgtTok.y },
          miss: true,
          unitPopups: [{ x: tgtTok.x, y: tgtTok.y, tokenId: targetId, badge: 'MISS', tone: 'miss' }],
        });
        commitState(ctx);
        return { ok: true, hit: false, attackRoll: atkRoll, targetAc };
      }
      const outcome = applyDirectDamageToCompanion(ctx, beat, targetId, targetType, rawDmg, {
        attackerId: companionId,
        attackerName: compName,
        damageType: compDamageType,
        isCrit,
        fromPos: { x: compTok.x, y: compTok.y },
        fxKind: maxRange >= 2 ? 'ranged' : 'melee',
      });
      commitState(ctx);
      return { ok: true, hit: true, attackRoll: atkRoll, targetAc, outcome };
    }

    // Enemy Familiar attacking an Adventurer -> Direct AC/DR resolution (ZERO pendingReactions!)
    const targetChar = ctx.state.characters?.[targetId];
    if (!targetChar || Number(targetChar.hp ?? 0) <= 0) {
      return { status: 404, error: 'Living target Adventurer not found.' };
    }
    const targetAc = Number(targetChar.ac || 10);
    const isHit = isCrit || (!atkRoll.isFumble && atkRoll.total >= targetAc);
    if (!isHit) {
      pushArenaFx(ctx.state, {
        beatId: beat.id,
        kind: maxRange >= 2 ? 'ranged' : 'melee',
        attackerId: companionId,
        targetId: targetChar.id,
        from: { x: compTok.x, y: compTok.y },
        to: { x: tgtTok.x, y: tgtTok.y },
        miss: true,
        unitPopups: [{ x: tgtTok.x, y: tgtTok.y, tokenId: targetChar.id, badge: 'MISS', tone: 'miss' }],
      });
      commitState(ctx);
      return { ok: true, hit: false, attackRoll: atkRoll, targetAc, directAcDr: true };
    }
    const dr = Math.max(0, Number(targetChar.dr || 0));
    const dmgAfterDr = Math.max(1, rawDmg - dr);
    const applied = applyIncomingDamageToCharacter(ctx, targetChar, dmgAfterDr, {
      damageType: compDamageType,
    });
    syncCharacterDerived(ctx, targetChar.id);
    pushArenaFx(ctx.state, {
      beatId: beat.id,
      kind: maxRange >= 2 ? 'ranged' : 'melee',
      attackerId: companionId,
      targetId: targetChar.id,
      from: { x: compTok.x, y: compTok.y },
      to: { x: tgtTok.x, y: tgtTok.y },
      damage: applied.dmgTaken,
      crit: isCrit,
      unitPopups: [
        {
          x: tgtTok.x,
          y: tgtTok.y,
          tokenId: targetChar.id,
          badge: isCrit ? 'CRIT' : 'HIT',
          value: `-${applied.dmgTaken} HP`,
          tone: isCrit ? 'crit' : 'hit',
        },
      ],
    });
    ctx.state.combatLog.unshift({
      id: `cblog-${Date.now()}-${crypto.randomInt(10, 99)}`,
      beatId: beat.id,
      timestamp: new Date().toISOString(),
      attacker: compName,
      target: targetChar.name,
      targetId: targetChar.id,
      rawDamage: rawDmg,
      finalDamage: applied.dmgTaken,
      damageType: compDamageType,
      isCrit,
      remainingHp: targetChar.hp,
      maxHp: targetChar.maxHp,
      summary: `${compName} struck ${targetChar.name} directly (Roll ${atkRoll.total} vs AC ${targetAc}) for ${applied.dmgTaken} ${compDamageType} damage (${targetChar.hp}/${targetChar.maxHp} HP).`,
    });
    commitState(ctx);
    return { ok: true, hit: true, attackRoll: atkRoll, targetAc, finalDamage: applied.dmgTaken, directAcDr: true };
  }

  if (sub === 'cast_spell') {
    if (effMods.stunned) return { status: 400, error: `${compName} is Stunned and cannot cast spells!` };
    if (!isDm && (compTok.hasCastSpellThisTurn || Number(compTok.attacksUsedThisTurn || 0) >= 1)) {
      return { status: 400, error: `${compName} has already acted this turn.` };
    }
    const spellId = String(payload.spellId || '').trim();
    const spells = isPet ? petFound!.pet.spells : famFound!.spells;
    const rawSpell = (spells || []).find((s) => s.id === spellId);
    if (!rawSpell) return { status: 404, error: 'Companion spell not found.' };
    const compLevel = isPet ? petFound!.pet.level : famFound!.level;
    const sp = scaleSpellForLevel(rawSpell, compLevel);
    const curMp = isPet ? petFound!.pet.mp : famFound!.mp;
    const mpCost = Math.max(0, Number(sp.mpCost || 0));
    if (curMp < mpCost) return { status: 400, error: `${compName} does not have enough MP (${curMp}/${mpCost}).` };

    const targetId = payload.targetId ? String(payload.targetId).trim() : '';
    const targetType = String(payload.targetType || (faction === 'ally' ? 'monster' : 'player'));
    const isUtilitySpell = Boolean(sp.healFormula || !sp.damageDice || sp.damageDice === '0');

    // Validate target & range BEFORE deducting MP or marking turn action
    if (!isUtilitySpell) {
      if (!targetId) {
        return { status: 400, error: `Select a valid target for ${sp.name}.` };
      }
      const tgtTok = beat.arena.tokens.find((t) => t.id === targetId);
      if (!tgtTok) {
        return { status: 404, error: 'Target token not found on arena.' };
      }
      const maxSpellRange = Math.max(1, Number(sp.rangeSpaces || 3));
      const dist = spaceDistanceBetweenPoints(compTok.x, compTok.y, tgtTok.x, tgtTok.y);
      if (dist > maxSpellRange && !payload.forceAction) {
        return { status: 400, error: `${sp.name} is out of range (${dist}/${maxSpellRange} spaces).` };
      }
    }

    if (isPet) petFound!.pet.mp = Math.max(0, petFound!.pet.mp - mpCost);
    else famFound!.mp = Math.max(0, famFound!.mp - mpCost);
    compTok.hasCastSpellThisTurn = true;

    // Utility heal / buff spell
    if (isUtilitySpell) {
      const healAmt = sp.healFormula ? Math.max(1, rollDiceServer({ formula: sp.healFormula }).total) : 0;
      if (sp.effectSpec?.target === 'all_allies') {
        for (const ch of Object.values(ctx.state.characters || {})) {
          if (Number(ch.hp ?? 0) <= 0) continue;
          if (healAmt > 0) ch.hp = Math.min(ch.maxHp, ch.hp + healAmt);
          if (sp.effectSpec && UNIT_EFFECT_META[sp.effectSpec.kind]) {
            applyUnitEffect(ch, sp.effectSpec, sp.name, ownerCharacterId || undefined);
            recalculateCharacterAcAndDr(ctx.state, ch);
          }
          syncCharacterDerived(ctx, ch.id);
        }
        for (const tok of beat.arena.tokens || []) {
          if (tok.type === 'pet') {
            const pf = findPetById(ctx.state, tok.id);
            if (pf && !pf.pet.fainted && Number(pf.pet.hp ?? 0) > 0) {
              if (healAmt > 0) {
                pf.pet.hp = Math.min(pf.pet.maxHp, pf.pet.hp + healAmt);
                tok.hp = pf.pet.hp;
              }
              if (sp.effectSpec && UNIT_EFFECT_META[sp.effectSpec.kind]) {
                applyUnitEffect(pf.pet, sp.effectSpec, sp.name, ownerCharacterId || undefined);
              }
            }
          } else if (tok.type === 'familiar' && tok.faction === 'ally') {
            const af = findFamiliarInBeat(beat, tok.id);
            if (af && Number(af.hp ?? 0) > 0) {
              if (healAmt > 0) {
                af.hp = Math.min(Number(af.maxHp ?? 1), Number(af.hp ?? 0) + healAmt);
                tok.hp = af.hp;
              }
              if (sp.effectSpec && UNIT_EFFECT_META[sp.effectSpec.kind]) {
                applyUnitEffect(af, sp.effectSpec, sp.name, ownerCharacterId || undefined);
              }
            }
          }
        }
      } else if (targetId && ctx.state.characters?.[targetId]) {
        const ch = ctx.state.characters[targetId];
        if (healAmt > 0) ch.hp = Math.min(ch.maxHp, ch.hp + healAmt);
        if (sp.effectSpec && UNIT_EFFECT_META[sp.effectSpec.kind]) {
          applyUnitEffect(ch, sp.effectSpec, sp.name, ownerCharacterId || undefined);
          recalculateCharacterAcAndDr(ctx.state, ch);
        }
        syncCharacterDerived(ctx, ch.id);
      } else if (ownerCharacterId && ctx.state.characters?.[ownerCharacterId]) {
        const ch = ctx.state.characters[ownerCharacterId];
        if (healAmt > 0) ch.hp = Math.min(ch.maxHp, ch.hp + healAmt);
        if (sp.effectSpec && UNIT_EFFECT_META[sp.effectSpec.kind]) {
          applyUnitEffect(ch, sp.effectSpec, sp.name, ownerCharacterId);
          recalculateCharacterAcAndDr(ctx.state, ch);
        }
        syncCharacterDerived(ctx, ch.id);
      }
      pushSystemToast(ctx, {
        title: `${compName} CAST ${sp.name.toUpperCase()}`,
        message: `${compName} cast ${sp.name}${healAmt > 0 ? ` (+${healAmt} HP)` : ''}!`,
        category: 'spell',
      });
      commitState(ctx);
      return { ok: true, spell: sp, healAmt };
    }

    // Damage spell
    const dmgRoll = rollDiceServer({ formula: sp.damageDice });
    const rawDmg = Math.max(1, dmgRoll.total + effMods.dmgDelta);
    if (targetType === 'monster') {
      return inflictDamageAction(
        { ...ctx, role: 'dm' },
        {
          monsterId: targetId,
          attackerId: ownerCharacterId || undefined,
          attackerName: compName,
          rawDamage: rawDmg,
          damageType: sp.element,
          isSpell: true,
          attackArea: 'single',
          ...(sp.effectSpec ? { effectSpec: sp.effectSpec } : {}),
          includeStatMod: false,
          beatId: beat.id,
        },
      );
    }
    if (targetType === 'pet' || targetType === 'familiar') {
      const outcome = applyDirectDamageToCompanion(ctx, beat, targetId, targetType, rawDmg, {
        attackerId: companionId,
        attackerName: compName,
        damageType: sp.element,
        fromPos: { x: compTok.x, y: compTok.y },
        fxKind: 'spell',
        element: sp.element,
      });
      commitState(ctx);
      return { ok: true, spell: sp, outcome };
    }
    if (targetId && ctx.state.characters?.[targetId]) {
      const ch = ctx.state.characters[targetId];
      const dmgAfterDr = Math.max(1, rawDmg - Math.max(0, Number(ch.dr || 0)));
      const applied = applyIncomingDamageToCharacter(ctx, ch, dmgAfterDr, { damageType: sp.element });
      syncCharacterDerived(ctx, ch.id);
      commitState(ctx);
      return { ok: true, spell: sp, finalDamage: applied.dmgTaken, directAcDr: true };
    }
    commitState(ctx);
    return { ok: true, spell: sp };
  }

  if (sub === 'end_turn') {
    return initiativeAction({ ...ctx, role: 'dm' }, { subAction: 'next_turn', beatId: beat.id });
  }

  return { status: 400, error: `Unknown companion_combat_action subAction: ${sub}` };
}
