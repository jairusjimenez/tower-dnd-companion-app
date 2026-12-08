import {
  computePassiveModifiers,
  computeStatModifier,
  findNearestOpenArenaTile,
  getMaxActivePets,
  type ActiveFamiliar,
  type Character,
  type Combatant,
  type GameState,
  type Monster,
  type PlayerPet,
  type StoryBeat,
} from '../../../shared';
import { rollSingleDie } from './dice';

export function findPetById(
  state: GameState,
  petId: string,
): { owner: Character; pet: PlayerPet } | null {
  for (const ch of Object.values(state.characters || {})) {
    const pet = (ch.pets || []).find((p) => p.id === petId);
    if (pet) return { owner: ch, pet };
  }
  return null;
}

export function findFamiliarInBeat(
  beat: StoryBeat | undefined | null,
  familiarId: string,
): ActiveFamiliar | undefined {
  return (beat?.familiars || []).find((f) => f.id === familiarId);
}

function getBeatLivingMonsterIds(state: GameState, beat: StoryBeat): Set<string> {
  const tokenMonIds = new Set(
    (beat.arena?.tokens || []).filter((t) => t.type === 'monster').map((t) => t.id),
  );
  const living = new Set<string>();
  for (const m of state.monsters || []) {
    if (tokenMonIds.has(m.id) && (m.hp === null || Number(m.hp) > 0)) {
      living.add(m.id);
    }
  }
  return living;
}

function getCombatantTieBreaker(state: GameState, c: Combatant): number {
  if (c.type === 'player') {
    const ch = state.characters?.[c.id];
    return Number(ch?.stats?.AGI ?? ch?.stats?.DEX ?? 10);
  }
  if (c.type === 'pet') {
    const found = findPetById(state, c.id);
    return Number(found?.pet.stats?.AGI ?? 10);
  }
  if (c.type === 'familiar') {
    const activeBeat = (state.storyBeats || []).find((b) => b.id === state.combat?.activeBeatId);
    const fam = findFamiliarInBeat(activeBeat, c.id);
    return Number(fam?.stats?.AGI ?? 10);
  }
  const mon = (state.monsters || []).find((m) => m.id === c.id);
  return Number(mon?.agi ?? mon?.ac ?? 10);
}

export function compareCombatantsByInitiative(state: GameState, a: Combatant, b: Combatant): number {
  const initDiff = Number(b.initiative ?? 0) - Number(a.initiative ?? 0);
  if (initDiff !== 0) return initDiff;
  const agiDiff = getCombatantTieBreaker(state, b) - getCombatantTieBreaker(state, a);
  if (agiDiff !== 0) return agiDiff;
  if (a.type !== b.type) return a.type === 'player' ? -1 : 1;
  return a.id.localeCompare(b.id);
}

export function sortCombatantsPreservingTurn(state: GameState): void {
  const list = state.combat?.combatants || [];
  if (list.length === 0) {
    state.combat.turnIndex = 0;
    return;
  }
  const activeId = list[state.combat.turnIndex]?.id;
  list.sort((a, b) => compareCombatantsByInitiative(state, a, b));
  if (activeId) {
    const nextIdx = list.findIndex((c) => c.id === activeId);
    state.combat.turnIndex = nextIdx >= 0 ? nextIdx : 0;
  } else {
    state.combat.turnIndex = Math.max(0, Math.min(list.length - 1, state.combat.turnIndex || 0));
  }
}

export function removeCombatantPreservingTurn(state: GameState, combatantId: string): void {
  const list = state.combat?.combatants || [];
  const idx = list.findIndex((c) => c.id === combatantId);
  if (idx < 0) return;
  list.splice(idx, 1);
  if (list.length === 0) {
    state.combat.turnIndex = 0;
  } else if (idx < state.combat.turnIndex) {
    state.combat.turnIndex = Math.max(0, state.combat.turnIndex - 1);
  } else if (state.combat.turnIndex >= list.length) {
    state.combat.turnIndex = 0;
  }
}

export function pruneCombatantsPreservingTurn(
  state: GameState,
  predicate: (c: Combatant) => boolean,
): void {
  const list = state.combat?.combatants || [];
  if (list.length === 0) return;
  const curIdx = Math.max(0, Math.min(list.length - 1, Number(state.combat.turnIndex || 0)));
  const activeId = list[curIdx]?.id;
  let removedBefore = 0;
  const next: Combatant[] = [];
  for (let i = 0; i < list.length; i++) {
    if (predicate(list[i])) {
      next.push(list[i]);
    } else if (i < curIdx) {
      removedBefore += 1;
    }
  }
  if (next.length === list.length) return;
  state.combat.combatants = next;
  if (next.length === 0) {
    state.combat.turnIndex = 0;
    return;
  }
  if (activeId) {
    const found = next.findIndex((c) => c.id === activeId);
    if (found >= 0) {
      state.combat.turnIndex = found;
      return;
    }
  }
  const adjusted = curIdx - removedBefore;
  state.combat.turnIndex = adjusted >= next.length ? 0 : Math.max(0, adjusted);
}

export function buildPlayerCombatant(state: GameState, charId: string): Combatant | null {
  const ch = state.characters?.[charId];
  if (!ch) return null;
  const agiScore = ch.stats?.AGI ?? ch.stats?.DEX ?? 10;
  const pMods = computePassiveModifiers(ch);
  const mod = computeStatModifier(agiScore, state.mechanics, ch) + pMods.bonusInitiative;
  const init = pMods.actFirstInInitiative ? 99 + mod : rollSingleDie(20) + mod;
  return {
    id: ch.id,
    name: ch.name,
    type: 'player',
    hp: ch.hp,
    maxHp: ch.maxHp,
    ac: ch.ac,
    initiative: init,
    initMod: mod,
  };
}

function buildMonsterCombatant(mon: Monster): Combatant {
  const mod = Math.floor(((mon.agi ?? mon.ac ?? 12) - 10) / 2);
  return {
    id: mon.id,
    name: mon.name,
    type: 'monster',
    hp: Number(mon.hp ?? mon.maxHp ?? 0),
    maxHp: Number(mon.maxHp ?? 0),
    ac: mon.ac,
    initiative: rollSingleDie(20) + mod,
    initMod: mod,
    ...(mon.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
  };
}

export function buildPetCombatant(state: GameState, owner: Character, pet: PlayerPet): Combatant {
  const agi = Number(pet.stats?.AGI ?? 10);
  const mod = computeStatModifier(agi, state.mechanics);
  return {
    id: pet.id,
    name: pet.name,
    type: 'pet',
    hp: Number(pet.hp ?? 0),
    maxHp: Number(pet.maxHp ?? 1),
    ac: Number(pet.ac ?? 10),
    initiative: rollSingleDie(20) + mod,
    initMod: mod,
    ownerCharacterId: owner.id,
    faction: 'ally',
  };
}

export function buildFamiliarCombatant(state: GameState, fam: ActiveFamiliar): Combatant {
  const agi = Number(fam.stats?.AGI ?? 10);
  const mod = computeStatModifier(agi, state.mechanics);
  return {
    id: fam.id,
    name: fam.name,
    type: 'familiar',
    hp: Number(fam.hp ?? fam.maxHp ?? 0),
    maxHp: Number(fam.maxHp ?? 1),
    ac: Number(fam.ac ?? 10),
    initiative: rollSingleDie(20) + mod,
    initMod: mod,
    ownerCharacterId: fam.ownerCharacterId ?? null,
    faction: fam.faction,
    summonerId: fam.summonerId,
  };
}

export function insertCombatantPreservingTurn(state: GameState, combatant: Combatant): void {
  state.combat.combatants = state.combat.combatants || [];
  const list = state.combat.combatants;
  const activeId = list[state.combat.turnIndex]?.id;
  const existingIdx = list.findIndex((c) => c.id === combatant.id);
  if (existingIdx >= 0) {
    list[existingIdx] = combatant;
  } else {
    list.push(combatant);
  }
  list.sort((a, b) => compareCombatantsByInitiative(state, a, b));
  if (activeId) {
    const nextIdx = list.findIndex((c) => c.id === activeId);
    state.combat.turnIndex = nextIdx >= 0 ? nextIdx : 0;
  } else {
    state.combat.turnIndex = Math.max(0, Math.min(list.length - 1, state.combat.turnIndex || 0));
  }
}

export function deployActivePetsForBeat(state: GameState, beat: StoryBeat): void {
  if (!beat?.arena) return;
  beat.arena.tokens = beat.arena.tokens || [];
  const validDeployedPetIds = new Set<string>();

  for (const ch of Object.values(state.characters || {})) {
    if (!ch || Number(ch.hp ?? 0) <= 0) continue;
    const ownerTok = beat.arena.tokens.find((t) => t.id === ch.id);
    if (!ownerTok) continue;
    const cap = getMaxActivePets(ch.level);
    const activeIds = (ch.activePetIds || []).slice(0, cap);
    for (const petId of activeIds) {
      const pet = (ch.pets || []).find((p) => p.id === petId);
      if (!pet || pet.fainted || Number(pet.hp ?? 0) <= 0) continue;
      validDeployedPetIds.add(pet.id);
      const existingTok = beat.arena.tokens.find((t) => t.id === pet.id);
      if (existingTok) {
        existingTok.name = pet.name;
        existingTok.hp = pet.hp;
        existingTok.maxHp = pet.maxHp;
        existingTok.iconId = pet.iconId;
        existingTok.ownerCharacterId = ch.id;
        existingTok.faction = 'ally';
        existingTok.companionId = pet.id;
        continue;
      }
      const open = findNearestOpenArenaTile(beat.arena, ownerTok.x, ownerTok.y);
      if (!open) continue;
      beat.arena.tokens.push({
        id: pet.id,
        name: pet.name,
        x: open.x,
        y: open.y,
        color: '#10b981',
        type: 'pet',
        hp: pet.hp,
        maxHp: pet.maxHp,
        hiddenFromPlayers: false,
        label: pet.name.slice(0, 2).toUpperCase(),
        iconId: pet.iconId,
        ownerCharacterId: ch.id,
        faction: 'ally',
        companionId: pet.id,
      });
    }
  }

  // Remove pet tokens that are fainted, unequipped, or whose owner fell
  beat.arena.tokens = beat.arena.tokens.filter((t) => t.type !== 'pet' || validDeployedPetIds.has(t.id));
}

export function despawnFamiliar(state: GameState, beat: StoryBeat, familiarId: string): void {
  if (Array.isArray(beat.familiars)) {
    beat.familiars = beat.familiars.filter((f) => f.id !== familiarId);
  }
  if (beat.arena?.tokens) {
    beat.arena.tokens = beat.arena.tokens.filter((t) => t.id !== familiarId);
  }
  removeCombatantPreservingTurn(state, familiarId);
}

export function despawnSummonerFamiliars(state: GameState, beat: StoryBeat, summonerId: string): string[] {
  const removed: string[] = [];
  for (const fam of [...(beat.familiars || [])]) {
    if (fam.summonerId === summonerId) {
      removed.push(fam.name);
      despawnFamiliar(state, beat, fam.id);
    }
  }
  return removed;
}

export function clearBeatFamiliars(state: GameState, beat: StoryBeat): void {
  for (const fam of [...(beat.familiars || [])]) {
    despawnFamiliar(state, beat, fam.id);
  }
  beat.familiars = [];
}

export function retreatOwnerCompanionsOnDown(state: GameState, ownerCharId: string): { retreatedPets: string[]; despawnedFamiliars: string[] } {
  const retreatedPets: string[] = [];
  const despawnedFamiliars: string[] = [];
  const ch = state.characters?.[ownerCharId];
  const ownedPetIds = new Set((ch?.pets || []).map((p) => p.id));

  for (const beat of state.storyBeats || []) {
    if (!beat?.arena || beat.status === 'resolved' || beat.status === 'failed') continue;
    // Retreat living active pets (keep fainted === false!)
    const petToks = (beat.arena.tokens || []).filter(
      (t) => t.type === 'pet' && (t.ownerCharacterId === ownerCharId || ownedPetIds.has(t.id)),
    );
    for (const pt of petToks) {
      retreatedPets.push(pt.name);
      beat.arena.tokens = beat.arena.tokens.filter((t) => t.id !== pt.id);
      removeCombatantPreservingTurn(state, pt.id);
    }
    // Despawn Ally Familiars summoned by this Adventurer
    const removedFams = despawnSummonerFamiliars(state, beat, ownerCharId);
    despawnedFamiliars.push(...removedFams);
  }
  return { retreatedPets, despawnedFamiliars };
}

export function isCombatantValidForBeat(state: GameState, beat: StoryBeat, combatant: Combatant): boolean {
  if (combatant.type === 'player') {
    return Boolean(state.characters?.[combatant.id]);
  }
  if (combatant.type === 'pet') {
    const found = findPetById(state, combatant.id);
    if (!found || found.pet.fainted || Number(found.pet.hp ?? 0) <= 0 || Number(found.owner.hp ?? 0) <= 0) {
      return false;
    }
    return (beat.arena?.tokens || []).some((t) => t.type === 'pet' && t.id === combatant.id);
  }
  if (combatant.type === 'familiar') {
    const fam = findFamiliarInBeat(beat, combatant.id);
    if (!fam || Number(fam.hp ?? 0) <= 0) return false;
    return (beat.arena?.tokens || []).some((t) => t.type === 'familiar' && t.id === combatant.id);
  }
  const beatMonIds = new Set((beat.arena?.tokens || []).filter((t) => t.type === 'monster').map((t) => t.id));
  if (!beatMonIds.has(combatant.id)) return false;
  const mon = (state.monsters || []).find((m) => m.id === combatant.id);
  return Boolean(mon && (mon.hp === null || Number(mon.hp) > 0));
}

export function saveCombatSnapshotToBeat(state: GameState, beatId?: string | null): void {
  const targetId = beatId || state.combat?.activeBeatId;
  if (!targetId) return;
  const beat = (state.storyBeats || []).find((b) => b.id === targetId);
  if (!beat) return;

  const rawList = state.combat?.combatants || [];
  const rawIdx = rawList.length > 0 ? Math.max(0, Math.min(rawList.length - 1, Number(state.combat?.turnIndex || 0))) : 0;
  const activeId = rawList[rawIdx]?.id;
  const combatants = rawList
    .filter((c) => isCombatantValidForBeat(state, beat, c))
    .map((c) => ({ ...c }));
  let clampedIdx = combatants.length > 0 ? Math.max(0, Math.min(combatants.length - 1, rawIdx)) : 0;
  if (activeId) {
    const found = combatants.findIndex((c) => c.id === activeId);
    if (found >= 0) clampedIdx = found;
  }

  beat.savedCombat = {
    round: Math.max(1, Number(state.combat?.round || 1)),
    turnIndex: clampedIdx,
    combatants,
  };
}

export function syncCombatToBeat(
  state: GameState,
  beatId: string,
  opts?: { forceRebuild?: boolean },
): StoryBeat | null {
  const beat = (state.storyBeats || []).find((b) => b.id === beatId);
  if (!beat) return null;

  if (state.combat.activeBeatId && state.combat.activeBeatId !== beat.id) {
    saveCombatSnapshotToBeat(state, state.combat.activeBeatId);
  }

  deployActivePetsForBeat(state, beat);
  const livingMonIds = getBeatLivingMonsterIds(state, beat);
  const deployedPetIds = new Set((beat.arena?.tokens || []).filter((t) => t.type === 'pet').map((t) => t.id));
  const livingFamIds = new Set(
    (beat.familiars || []).filter((f) => Number(f.hp ?? 0) > 0).map((f) => f.id),
  );
  const charIds = Object.keys(state.characters || {});

  if (!opts?.forceRebuild && beat.savedCombat && beat.savedCombat.combatants.length > 0) {
    const prevActiveId = beat.savedCombat.combatants[beat.savedCombat.turnIndex]?.id;
    const restored: Combatant[] = [];
    const presentIds = new Set<string>();

    for (const c of beat.savedCombat.combatants) {
      if (c.type === 'player') {
        const ch = state.characters?.[c.id];
        if (!ch) continue;
        restored.push({ ...c, name: ch.name, hp: ch.hp, maxHp: ch.maxHp, ac: ch.ac });
        presentIds.add(c.id);
      } else if (c.type === 'pet' && deployedPetIds.has(c.id)) {
        const found = findPetById(state, c.id);
        if (!found || found.pet.fainted || Number(found.pet.hp ?? 0) <= 0) continue;
        restored.push({ ...c, name: found.pet.name, hp: found.pet.hp, maxHp: found.pet.maxHp, ac: found.pet.ac });
        presentIds.add(c.id);
      } else if (c.type === 'familiar' && livingFamIds.has(c.id)) {
        const fam = findFamiliarInBeat(beat, c.id);
        if (!fam || Number(fam.hp ?? 0) <= 0) continue;
        restored.push({ ...c, name: fam.name, hp: Number(fam.hp ?? 0), maxHp: Number(fam.maxHp ?? 1), ac: fam.ac });
        presentIds.add(c.id);
      } else if (livingMonIds.has(c.id)) {
        const mon = (state.monsters || []).find((m) => m.id === c.id);
        if (!mon) continue;
        restored.push({
          ...c,
          name: mon.name,
          hp: Number(mon.hp ?? mon.maxHp ?? 0),
          maxHp: Number(mon.maxHp ?? 0),
          ac: mon.ac,
          ...(mon.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
        });
        presentIds.add(c.id);
      }
    }

    let addedNew = false;
    for (const cid of charIds) {
      if (presentIds.has(cid)) continue;
      const ch = state.characters?.[cid];
      if (!ch || Number(ch.hp ?? 0) <= 0) continue;
      const pc = buildPlayerCombatant(state, cid);
      if (pc) {
        restored.push(pc);
        presentIds.add(cid);
        addedNew = true;
      }
    }

    for (const mid of livingMonIds) {
      if (presentIds.has(mid)) continue;
      const mon = (state.monsters || []).find((m) => m.id === mid);
      if (mon) {
        restored.push(buildMonsterCombatant(mon));
        presentIds.add(mid);
        addedNew = true;
      }
    }

    for (const pid of deployedPetIds) {
      if (presentIds.has(pid)) continue;
      const found = findPetById(state, pid);
      if (found && !found.pet.fainted && Number(found.pet.hp ?? 0) > 0) {
        restored.push(buildPetCombatant(state, found.owner, found.pet));
        presentIds.add(pid);
        addedNew = true;
      }
    }

    for (const fid of livingFamIds) {
      if (presentIds.has(fid)) continue;
      const fam = findFamiliarInBeat(beat, fid);
      if (fam && Number(fam.hp ?? 0) > 0) {
        restored.push(buildFamiliarCombatant(state, fam));
        presentIds.add(fid);
        addedNew = true;
      }
    }

    if (addedNew) {
      restored.sort((a, b) => compareCombatantsByInitiative(state, a, b));
    }

    let nextIdx = 0;
    if (prevActiveId) {
      const foundIdx = restored.findIndex((c) => c.id === prevActiveId);
      if (foundIdx >= 0) nextIdx = foundIdx;
    } else {
      nextIdx = restored.length > 0 ? Math.max(0, Math.min(restored.length - 1, beat.savedCombat.turnIndex)) : 0;
    }

    state.combat.active = true;
    state.combat.round = Math.max(1, Number(beat.savedCombat.round || 1));
    state.combat.turnIndex = nextIdx;
    state.combat.activeBeatId = beat.id;
    state.combat.combatants = restored;
    saveCombatSnapshotToBeat(state, beat.id);
    return beat;
  }

  const nextCombatants: Combatant[] = [];
  for (const cid of charIds) {
    const pc = buildPlayerCombatant(state, cid);
    if (pc) nextCombatants.push(pc);
  }
  for (const mid of livingMonIds) {
    const mon = (state.monsters || []).find((m) => m.id === mid);
    if (mon) nextCombatants.push(buildMonsterCombatant(mon));
  }
  for (const pid of deployedPetIds) {
    const found = findPetById(state, pid);
    if (found && !found.pet.fainted && Number(found.pet.hp ?? 0) > 0) {
      nextCombatants.push(buildPetCombatant(state, found.owner, found.pet));
    }
  }
  for (const fid of livingFamIds) {
    const fam = findFamiliarInBeat(beat, fid);
    if (fam && Number(fam.hp ?? 0) > 0) {
      nextCombatants.push(buildFamiliarCombatant(state, fam));
    }
  }
  nextCombatants.sort((a, b) => compareCombatantsByInitiative(state, a, b));

  state.combat.active = true;
  state.combat.round = 1;
  state.combat.turnIndex = 0;
  state.combat.activeBeatId = beat.id;
  state.combat.combatants = nextCombatants;
  saveCombatSnapshotToBeat(state, beat.id);
  return beat;
}
