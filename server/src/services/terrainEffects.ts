import {
  getTerrainEffectRule,
  isCombatBeat,
  type ActiveUnitEffect,
  type ArenaFxUnitPopup,
  type ArenaTerrainTile,
  type BeatArena,
  type Character,
  type MapToken,
  type StoryBeat,
  type TerrainType,
} from '../../../shared';
import type { ActionRequestContext } from '../actions/types';
import {
  applyDamageWithTempHp,
  applyUnitEffect,
  pushArenaFx,
  pushSystemToast,
  recalculateCharacterAcAndDr,
  syncCharacterDerived,
  syncMonsterDerived,
} from './gameHelpers';

export interface UnitTerrainCombatModifiers {
  terrainType?: TerrainType;
  hitBonus: number;
  rangedRangeBonus: number;
  dmgBonus: number;
  acDelta: number;
  rangedAcBonus: number;
  fireMult: number;
  windMult: number;
  notes: string[];
}

export function getTerrainAt(arena: BeatArena | undefined, x: number, y: number): ArenaTerrainTile | undefined {
  return (arena?.terrain || []).find((t) => t.x === x && t.y === y);
}

export function getUnitTerrainCombatModifiers(
  arena: BeatArena | undefined,
  x: number,
  y: number,
  isRangedOrSpell: boolean,
): UnitTerrainCombatModifiers {
  const tile = getTerrainAt(arena, x, y);
  const rule = getTerrainEffectRule(tile?.type);
  if (!tile || !rule) {
    return {
      hitBonus: 0,
      rangedRangeBonus: 0,
      dmgBonus: 0,
      acDelta: 0,
      rangedAcBonus: 0,
      fireMult: 1,
      windMult: 1,
      notes: [],
    };
  }
  const hitBonus = (rule.hitBonus || 0) + (isRangedOrSpell ? rule.rangedHitBonus || 0 : 0);
  const rangedRangeBonus = isRangedOrSpell ? rule.rangedRangeBonus || 0 : 0;
  const dmgBonus = rule.dmgBonus || 0;
  const acDelta = rule.acDelta || 0;
  const rangedAcBonus = isRangedOrSpell ? rule.rangedAcBonus || 0 : 0;
  const fireMult = rule.fireMult ?? 1;
  const windMult = rule.windMult ?? 1;
  const notes: string[] = [];
  if (hitBonus !== 0) notes.push(`${rule.label} ${hitBonus > 0 ? '+' : ''}${hitBonus} Hit`);
  if (dmgBonus !== 0) notes.push(`${rule.label} +${dmgBonus} Dmg`);
  if (acDelta !== 0) notes.push(`${rule.label} ${acDelta > 0 ? '+' : ''}${acDelta} AC`);
  if (rangedAcBonus > 0) notes.push(`${rule.label} +${rangedAcBonus} Cover AC`);
  return {
    terrainType: tile.type,
    hitBonus,
    rangedRangeBonus,
    dmgBonus,
    acDelta,
    rangedAcBonus,
    fireMult,
    windMult,
    notes,
  };
}

function getFloorHazardDamage(floor: number, scale: 'light' | 'medium' | 'heavy'): number {
  const f = Math.max(1, Math.trunc(Number(floor) || 1));
  if (scale === 'light') return Math.max(2, 1 + Math.ceil(f * 0.7));
  if (scale === 'heavy') return Math.max(4, 3 + Math.ceil(f * 1.1));
  return Math.max(3, 2 + Math.ceil(f * 0.9));
}

function applyDirectTerrainDamage(
  ctx: ActionRequestContext,
  unitId: string,
  unitType: 'player' | 'monster',
  amount: number,
): number {
  const dmg = Math.max(0, Math.trunc(amount));
  if (dmg <= 0) return 0;
  if (unitType === 'player') {
    const ch = ctx.state.characters[unitId];
    if (!ch || Number(ch.hp ?? 0) <= 0) return 0;
    const prev = Number(ch.hp ?? 0);
    const { tempAbsorbed, hpLost } = applyDamageWithTempHp(ch, dmg);
    ch.hp = Math.max(0, prev - hpLost);
    syncCharacterDerived(ctx, unitId);
    return tempAbsorbed + (prev - ch.hp);
  }
  const mon = (ctx.state.monsters || []).find((m) => m.id === unitId);
  if (!mon || mon.hp === null || mon.hp <= 0) return 0;
  const prev = mon.hp;
  mon.hp = Math.max(0, prev - dmg);
  syncMonsterDerived(ctx, mon.id);
  return prev - mon.hp;
}

function getUnitTarget(ctx: ActionRequestContext, unitId: string, unitType: 'player' | 'monster'): { name: string; activeEffects?: ActiveUnitEffect[]; hp?: number | null } | null {
  if (unitType === 'player') return ctx.state.characters[unitId] || null;
  return (ctx.state.monsters || []).find((m) => m.id === unitId) || null;
}

function emitTerrainPopup(
  ctx: ActionRequestContext,
  beatId: string,
  unitId: string,
  x: number,
  y: number,
  badge: string,
  tone: ArenaFxUnitPopup['tone'],
  value?: string,
): void {
  pushArenaFx(ctx.state, {
    beatId,
    kind: 'take_hit',
    from: { x, y },
    to: { x, y },
    attackerId: 'terrain',
    targetId: unitId,
    unitPopups: [
      {
        tokenId: unitId,
        x,
        y,
        badge,
        ...(value ? { value } : {}),
        tone,
      },
    ],
  });
}

export function applyTerrainOnEnter(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  tok: Pick<MapToken, 'id' | 'name' | 'type' | 'x' | 'y'>,
): void {
  if (tok.type !== 'player' && tok.type !== 'monster') return;
  const tile = getTerrainAt(beat.arena, tok.x, tok.y);
  if (!tile) return;

  const unitType = tok.type === 'monster' ? 'monster' : 'player';
  const target = getUnitTarget(ctx, tok.id, unitType);
  if (!target || (target.hp !== null && Number(target.hp ?? 0) <= 0)) return;
  const floor = Math.max(1, Number(beat.floor || 1));

  if (tile.type === 'water') {
    const hadBurn = (target.activeEffects || []).some((e) => e.kind === 'burn');
    if (hadBurn) {
      target.activeEffects = (target.activeEffects || []).filter((e) => e.kind !== 'burn');
      if (unitType === 'player') syncCharacterDerived(ctx, tok.id);
      else syncMonsterDerived(ctx, tok.id);
      emitTerrainPopup(ctx, beat.id, tok.id, tok.x, tok.y, 'EXTINGUISHED', 'heal');
      pushSystemToast(ctx, {
        title: 'WATER TERRAIN',
        message: `${target.name} waded into Water and extinguished Burn!`,
        category: 'info',
      });
    }
    return;
  }

  if (tile.type === 'lava') {
    const dmg = getFloorHazardDamage(floor, 'medium');
    const dealt = applyDirectTerrainDamage(ctx, tok.id, unitType, dmg);
    applyUnitEffect(target, { kind: 'burn', potency: Math.max(2, floor + 1), duration: 2, target: 'enemy' }, 'Lava Terrain');
    if (unitType === 'player') {
      recalculateCharacterAcAndDr(ctx.state, target as Character);
      syncCharacterDerived(ctx, tok.id);
    }
    emitTerrainPopup(ctx, beat.id, tok.id, tok.x, tok.y, 'SCORCH', 'hit', `-${dealt}`);
    pushSystemToast(ctx, {
      title: 'LAVA HAZARD!',
      message: `${target.name} stepped into Lava for ${dealt} Fire dmg & Burn!`,
      category: 'combat',
    });
    return;
  }

  if (tile.type === 'thorns') {
    const dmg = getFloorHazardDamage(floor, 'light');
    const dealt = applyDirectTerrainDamage(ctx, tok.id, unitType, dmg);
    emitTerrainPopup(ctx, beat.id, tok.id, tok.x, tok.y, 'THORNS', 'hit', `-${dealt}`);
    pushSystemToast(ctx, {
      title: 'THORN HAZARD',
      message: `${target.name} took ${dealt} Piercing dmg from Thorns.`,
      category: 'combat',
    });
    return;
  }

  if (tile.type === 'web') {
    applyUnitEffect(target, { kind: 'slow', potency: 2, duration: 2, target: 'enemy' }, 'Spider Web');
    if (unitType === 'player') {
      recalculateCharacterAcAndDr(ctx.state, target as Character);
      syncCharacterDerived(ctx, tok.id);
    }
    emitTerrainPopup(ctx, beat.id, tok.id, tok.x, tok.y, 'WEBBED', 'miss');
    pushSystemToast(ctx, {
      title: 'STICKY WEB',
      message: `${target.name} is Slowed (-2 Move) by Spider Webs!`,
      category: 'warning',
    });
    return;
  }

  if (tile.type === 'poison_mist') {
    const dmg = getFloorHazardDamage(floor, 'light');
    const dealt = applyDirectTerrainDamage(ctx, tok.id, unitType, dmg);
    applyUnitEffect(target, { kind: 'poison', potency: Math.max(2, floor + 1), duration: 2, target: 'enemy' }, 'Poison Mist');
    if (unitType === 'player') {
      recalculateCharacterAcAndDr(ctx.state, target as Character);
      syncCharacterDerived(ctx, tok.id);
    }
    emitTerrainPopup(ctx, beat.id, tok.id, tok.x, tok.y, 'VENOM', 'hit', `-${dealt}`);
    pushSystemToast(ctx, {
      title: 'POISON MIST',
      message: `${target.name} inhaled Poison Mist for ${dealt} dmg & Poison!`,
      category: 'combat',
    });
    return;
  }

  if (tile.type === 'spike_trap') {
    const dmg = getFloorHazardDamage(floor, 'heavy');
    const dealt = applyDirectTerrainDamage(ctx, tok.id, unitType, dmg);
    applyUnitEffect(target, { kind: 'armor_break', potency: 2, duration: 2, target: 'enemy' }, 'Spike Trap');
    if (unitType === 'player') {
      recalculateCharacterAcAndDr(ctx.state, target as Character);
      syncCharacterDerived(ctx, tok.id);
    }
    emitTerrainPopup(ctx, beat.id, tok.id, tok.x, tok.y, 'TRAP!', 'crit', `-${dealt}`);
    pushSystemToast(ctx, {
      title: 'SPIKE TRAP TRIGGERED!',
      message: `${target.name} hit a Spike Trap for ${dealt} dmg & Armor Break!`,
      category: 'combat',
    });
  }
}

export function applyTerrainOnTurnStart(
  ctx: ActionRequestContext,
  unitId: string,
  unitType: 'player' | 'monster',
): void {
  const beat = (ctx.state.storyBeats || []).find(
    (b) => isCombatBeat(b) && b.status !== 'resolved' && b.status !== 'failed' && b.arena?.tokens?.some((t) => t.id === unitId),
  );
  if (!beat?.arena) return;
  const tok = beat.arena.tokens.find((t) => t.id === unitId);
  if (!tok) return;
  const target = getUnitTarget(ctx, unitId, unitType);
  if (!target || (target.hp !== null && Number(target.hp ?? 0) <= 0)) return;
  const floor = Math.max(1, Number(beat.floor || 1));

  // Adjacent Crystal (+2 MP aura for Adventurers)
  const nearCrystal = (beat.arena.terrain || []).some(
    (t) => t.type === 'crystal' && Math.max(Math.abs(t.x - tok.x), Math.abs(t.y - tok.y)) <= 1,
  );
  if (nearCrystal && unitType === 'player') {
    const ch = ctx.state.characters[unitId];
    if (ch && ch.mp < ch.maxMp) {
      const gained = Math.min(2, ch.maxMp - ch.mp);
      ch.mp += gained;
      syncCharacterDerived(ctx, unitId);
      emitTerrainPopup(ctx, beat.id, unitId, tok.x, tok.y, 'CRYSTAL', 'mp', `+${gained} MP`);
    }
  }

  const tile = getTerrainAt(beat.arena, tok.x, tok.y);
  if (!tile) return;

  if (tile.type === 'lava') {
    const dmg = getFloorHazardDamage(floor, 'medium');
    const dealt = applyDirectTerrainDamage(ctx, unitId, unitType, dmg);
    emitTerrainPopup(ctx, beat.id, unitId, tok.x, tok.y, 'SCORCH', 'hit', `-${dealt}`);
    return;
  }

  if (tile.type === 'poison_mist') {
    const dmg = getFloorHazardDamage(floor, 'light');
    const dealt = applyDirectTerrainDamage(ctx, unitId, unitType, dmg);
    emitTerrainPopup(ctx, beat.id, unitId, tok.x, tok.y, 'VENOM', 'hit', `-${dealt}`);
    return;
  }

  if (tile.type === 'mana_rune' && unitType === 'player') {
    const ch = ctx.state.characters[unitId];
    if (ch && ch.mp < ch.maxMp) {
      const gained = Math.min(2, ch.maxMp - ch.mp);
      ch.mp += gained;
      syncCharacterDerived(ctx, unitId);
      emitTerrainPopup(ctx, beat.id, unitId, tok.x, tok.y, 'MANA RUNE', 'mp', `+${gained} MP`);
    }
    return;
  }

  if (tile.type === 'sanctuary') {
    const healAmt = getFloorHazardDamage(floor, 'medium');
    if (unitType === 'player') {
      const ch = ctx.state.characters[unitId];
      if (ch) {
        const prev = ch.hp;
        ch.hp = Math.min(ch.maxHp, ch.hp + healAmt);
        const debuffIdx = (ch.activeEffects || []).findIndex((e) => e.category === 'debuff');
        if (debuffIdx >= 0) ch.activeEffects!.splice(debuffIdx, 1);
        syncCharacterDerived(ctx, unitId);
        const healed = ch.hp - prev;
        emitTerrainPopup(ctx, beat.id, unitId, tok.x, tok.y, 'BLESSED', 'heal', healed > 0 ? `+${healed}` : 'CLEANSED');
      }
    } else {
      const mon = (ctx.state.monsters || []).find((m) => m.id === unitId);
      if (mon && mon.hp !== null && mon.maxHp) {
        const prev = mon.hp;
        mon.hp = Math.min(mon.maxHp, mon.hp + healAmt);
        syncMonsterDerived(ctx, mon.id);
        emitTerrainPopup(ctx, beat.id, unitId, tok.x, tok.y, 'BLESSED', 'heal', `+${mon.hp - prev}`);
      }
    }
    return;
  }

  if (tile.type === 'wind_gust') {
    applyUnitEffect(target, { kind: 'haste', potency: 2, duration: 1, target: 'self' }, 'Wind Gust');
    if (unitType === 'player') {
      recalculateCharacterAcAndDr(ctx.state, target as Character);
      syncCharacterDerived(ctx, unitId);
    }
    emitTerrainPopup(ctx, beat.id, unitId, tok.x, tok.y, 'GALE', 'dodge', '+2 MOVE');
  }
}

export function applyElementalTerrainCombo(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  opts: {
    element?: string;
    spellName?: string;
    cells: Array<{ x: number; y: number }>;
    sourceName: string;
  },
): string[] {
  if (!beat.arena?.terrain || opts.cells.length === 0) return [];
  const el = String(opts.element || '').toLowerCase();
  const sName = String(opts.spellName || '').toLowerCase();
  const isFire = el === 'fire' || /fire|flame|blaze|inferno|meteor|pyro/.test(sName);
  const isWater = el === 'water' || /water|ice|frost|freeze|aqua|tidal|glacier/.test(sName);
  const isFrost = /ice|frost|freeze|glacier|blizzard/.test(sName);
  const isWind = el === 'wind' || /wind|gale|storm|tempest|lightning|thunder/.test(sName);
  const isLight = el === 'light' || /light|holy|radiant|sun|dawn|sanctuary/.test(sName);

  const cellKeys = new Set(opts.cells.map((c) => `${c.x},${c.y}`));
  const changes: string[] = [];
  const popups: ArenaFxUnitPopup[] = [];
  const nextTerrain: ArenaTerrainTile[] = [];

  for (const tile of beat.arena.terrain) {
    const key = `${tile.x},${tile.y}`;
    if (!cellKeys.has(key)) {
      nextTerrain.push(tile);
      continue;
    }

    if (isFire && (tile.type === 'brush' || tile.type === 'thorns' || tile.type === 'web' || tile.type === 'poison_mist')) {
      nextTerrain.push({ ...tile, type: 'lava', featureId: undefined, isAnchor: undefined, w: undefined, h: undefined });
      changes.push(`Ignited ${tile.type} → Lava`);
      popups.push({ tokenId: `tile-${key}`, x: tile.x, y: tile.y, badge: 'IGNITED!', tone: 'crit' });
      continue;
    }

    if (isFire && tile.type === 'ice') {
      nextTerrain.push({ ...tile, type: 'water', featureId: undefined, isAnchor: undefined, w: undefined, h: undefined });
      changes.push('Melted Ice → Water');
      popups.push({ tokenId: `tile-${key}`, x: tile.x, y: tile.y, badge: 'MELTED!', tone: 'mp' });
      continue;
    }

    if (isWater && tile.type === 'lava') {
      changes.push('Cooled Lava → Stone');
      popups.push({ tokenId: `tile-${key}`, x: tile.x, y: tile.y, badge: 'COOLED!', tone: 'dodge' });
      continue;
    }

    if ((isWater || isFrost) && tile.type === 'water') {
      nextTerrain.push({ ...tile, type: 'ice', featureId: undefined, isAnchor: undefined, w: undefined, h: undefined });
      changes.push('Froze Water → Ice');
      popups.push({ tokenId: `tile-${key}`, x: tile.x, y: tile.y, badge: 'FROZEN!', tone: 'dodge' });
      continue;
    }

    if (isWind && tile.type === 'poison_mist') {
      changes.push('Dispersed Poison Mist');
      popups.push({ tokenId: `tile-${key}`, x: tile.x, y: tile.y, badge: 'DISPERSED!', tone: 'dodge' });
      continue;
    }

    if (isLight && tile.type === 'shadow_veil') {
      changes.push('Dispelled Shadow Veil');
      popups.push({ tokenId: `tile-${key}`, x: tile.x, y: tile.y, badge: 'REVEALED!', tone: 'heal' });
      continue;
    }

    nextTerrain.push(tile);
  }

  if (changes.length > 0) {
    beat.arena.terrain = nextTerrain;
    const first = popups[0];
    if (first) {
      pushArenaFx(ctx.state, {
        beatId: beat.id,
        kind: 'spell',
        from: { x: first.x, y: first.y },
        to: { x: first.x, y: first.y },
        attackerId: opts.sourceName,
        targetId: first.tokenId,
        element: opts.element,
        unitPopups: popups.slice(0, 6),
      });
    }
    pushSystemToast(ctx, {
      title: 'ELEMENTAL TERRAIN COMBO!',
      message: `${opts.sourceName}: ${[...new Set(changes)].join(', ')}.`,
      category: 'combat',
    });
  }

  return changes;
}
