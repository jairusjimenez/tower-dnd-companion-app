import {
  computePassiveModifiers,
  computeStatModifier,
  type Combatant,
  type GameState,
  type Monster,
  type StoryBeat,
} from '../../../shared';
import { rollSingleDie } from './dice';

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

function buildPlayerCombatant(state: GameState, charId: string): Combatant | null {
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

export function isCombatantValidForBeat(state: GameState, beat: StoryBeat, combatant: Combatant): boolean {
  if (combatant.type === 'player') {
    return Boolean(state.characters?.[combatant.id]);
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

  const combatants = (state.combat?.combatants || [])
    .filter((c) => isCombatantValidForBeat(state, beat, c))
    .map((c) => ({ ...c }));
  const rawIdx = Number(state.combat?.turnIndex || 0);
  const clampedIdx = combatants.length > 0 ? Math.max(0, Math.min(combatants.length - 1, rawIdx)) : 0;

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

  const livingMonIds = getBeatLivingMonsterIds(state, beat);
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

    for (const cid of charIds) {
      if (presentIds.has(cid)) continue;
      const pc = buildPlayerCombatant(state, cid);
      if (pc) {
        restored.push(pc);
        presentIds.add(cid);
      }
    }

    for (const mid of livingMonIds) {
      if (presentIds.has(mid)) continue;
      const mon = (state.monsters || []).find((m) => m.id === mid);
      if (mon) {
        restored.push(buildMonsterCombatant(mon));
        presentIds.add(mid);
      }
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
  nextCombatants.sort((a, b) => Number(b.initiative ?? 0) - Number(a.initiative ?? 0));

  state.combat.active = true;
  state.combat.round = 1;
  state.combat.turnIndex = 0;
  state.combat.activeBeatId = beat.id;
  state.combat.combatants = nextCombatants;
  saveCombatSnapshotToBeat(state, beat.id);
  return beat;
}
