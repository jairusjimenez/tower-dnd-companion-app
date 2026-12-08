import {
  DEFAULT_FAMILIAR_CATALOG,
  DEFAULT_PET_CATALOG,
  DEFAULT_TREAT_CATALOG,
  buildTreatInventoryItem,
  canPetEvolve,
  createPetFromTemplate,
  getMaxActivePets,
  grantPetIntimacyXp,
  grantPetXp,
  isPartyInCombat,
  recomputePetStats,
  type Character,
  type FamiliarTemplate,
  type GameState,
  type PetTemplate,
  type PlayerPet,
} from '../../../shared';
import {
  commitState,
  logPlayerHistory,
  pushSystemToast,
  recordChronicleEvent,
  resolveAuthorizedCharacter,
} from '../services/gameHelpers';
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
