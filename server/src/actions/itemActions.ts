import crypto from 'node:crypto';
import {
  DEFAULT_FAMILIAR_CATALOG,
  PLAYER_ATTACK_AREAS,
  UNIT_EFFECT_META,
  buildStarterEquipment,
  clampAttackAreaModifier,
  clampSpellToFloor,
  computeEffectiveSpellMpCost,
  computePassiveModifiers,
  createActiveFamiliar,
  findNearestOpenArenaTile,
  getFavorTier,
  getMaxActiveFamiliars,
  getMaxSpellsForLevel,
  getPartyFloor,
  getSpellCategory,
  isCombatBeat,
  isJobGrantedSpell,
  isPartyInCombat,
  isStatsAndEquipmentLocked,
  isTerrainImpassable,
  normalizeSpellElement,
  resolveConsumableEffects,
  scaleSpellForLevel,
  spaceDistanceBetweenPoints,
  validateStarterSpellSlot,
  type ArenaFxUnitPopup,
  type AttackArea,
  type EquipmentItem,
  type EquipmentSlot,
  type Spell,
  type UnitEffectKind,
  type UnitEffectSpec,
} from '../../../shared';
import { extractGoogleDocId, parseDeityTextIntoEntries } from '../services/deities';
import {
  getCharacterAbilityMasteryMultiplier,
  isTrackedJobAbility,
  recordCombatJobProgress,
} from '../services/jobEngine';
import { rollDiceServer } from '../services/dice';
import { manifestSpellFromPrompt } from '../services/spellCrafter';
import { applyElementalTerrainCombo } from '../services/terrainEffects';
import {
  buildFamiliarCombatant,
  findFamiliarInBeat,
  findPetById,
  insertCombatantPreservingTurn,
  saveCombatSnapshotToBeat,
} from '../services/beatCombatSync';
import {
  applyUnitEffect,
  commitState,
  createInventoryItem,
  grantXpToCharacter,
  logPlayerHistory,
  pushArenaFx,
  pushSystemToast,
  recordChronicleEvent,
  recalculateCharacterAcAndDr,
  resolveAuthorizedCharacter,
  syncCharacterDerived,
  syncMonsterDerived,
} from '../services/gameHelpers';
import { applyDirectDamageToCompanion, inflictDamageAction } from './combat/damageAndReactions';
import type { ActionRequestContext, ActionResult } from './types';

export async function spellAction(ctx: ActionRequestContext, payload: Record<string, unknown>): Promise<ActionResult> {
  const isDm = ctx.role === 'dm';
  const targetId = isDm && payload.characterId ? String(payload.characterId) : (ctx.characterId || (payload.characterId ? String(payload.characterId) : ''));
  const ch = targetId ? ctx.state.characters[targetId] : undefined;
  const sub = String(payload.subAction || '');

  if (sub === 'manifest_from_prompt') {
    const { ch: authChar, error: authErr } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'manifest custom spells',
    );
    if (authErr || !authChar) return authErr!;

    const prompt = String(payload.prompt || '').trim();
    if (prompt.length < 4) {
      return { status: 400, error: 'Describe your spell in at least 4 characters.' };
    }
    const maxSpells = getMaxSpellsForLevel(authChar.level);
    authChar.spells = authChar.spells || [];
    const slotSpells = authChar.spells.filter((s) => !isJobGrantedSpell(s));
    if (!isDm && slotSpells.length >= maxSpells) {
      return { status: 400, error: `Spellbook is full (${slotSpells.length}/${maxSpells}). Forget a spell first to manifest a new one.` };
    }

    authChar.currency = authChar.currency || { gold: 0, manaStones: 0 };
    const craftedCount = Math.max(0, Number(authChar.customSpellsCrafted || 0));
    const costManaStones = isDm || craftedCount === 0 ? 0 : 1;
    if (Number(authChar.currency.manaStones || 0) < costManaStones) {
      return { status: 400, error: 'Re-forging another custom spell requires 1 Mana Stone.' };
    }

    const damageCount = slotSpells.filter((s) => getSpellCategory(s) === 'damage').length;
    const utilityCount = slotSpells.filter((s) => getSpellCategory(s) === 'utility').length;
    const forceUtility = !isDm && maxSpells === 2 && damageCount >= 1 && utilityCount === 0;
    const forceDamage = !isDm && maxSpells === 2 && utilityCount >= 1 && damageCount === 0;
    const floorLevel = Math.max(1, Number(authChar.currentFloor) || getPartyFloor(ctx.state));

    const { spell, resonance } = await manifestSpellFromPrompt({
      prompt,
      preferredElement: payload.preferredElement ? String(payload.preferredElement) : undefined,
      ch: authChar,
      floorLevel,
      forceUtility,
      forceDamage,
      skipAi: Boolean(payload.skipAi),
    });

    if (!isDm) {
      const slotErr = validateStarterSpellSlot(authChar, spell);
      if (slotErr) return { status: 400, error: slotErr };
    }

    if (costManaStones > 0) {
      authChar.currency.manaStones -= costManaStones;
    }
    authChar.customSpellsCrafted = craftedCount + 1;
    authChar.spells.unshift(spell);
    ctx.state.grimoire.unshift(spell);

    logPlayerHistory(
      ctx.state,
      authChar.id,
      'spell',
      `Manifested [${resonance.tier}] ${spell.name} (${spell.element}, ${spell.mpCost} MP) from prompt`,
    );
    recordChronicleEvent(ctx.state, {
      floor: floorLevel,
      category: 'spell',
      actor: authChar.name,
      summary: spell.arcaneInversion
        ? `${authChar.name} triggered an ARCANE INVERSION! Tried to craft a soothing/utility spell with Utility full — the Tower twisted it into [${resonance.tier}] Damage spell "${spell.name}" (${spell.element}, ${spell.damageDice})!`
        : `${authChar.name} manifested [${resonance.tier}] ${spell.spellCategory === 'utility' ? 'Utility' : 'Damage'} spell "${spell.name}" (${spell.element}, ${spell.mpCost} MP).`,
      details: `Prompt: "${prompt.slice(0, 140)}" • Resonance: d100[${resonance.rawRoll}] + INT ${resonance.intBonus >= 0 ? '+' : ''}${resonance.intBonus} + LUCK +${resonance.luckSurge} = ${resonance.totalScore}`,
    });
    pushSystemToast(ctx, {
      title: `SPELL MANIFESTED — ${resonance.tier.toUpperCase()}!`,
      message: `${authChar.name} forged ${spell.name} (${spell.element})!`,
      category: 'loot',
    });

    commitState(ctx);
    return { ok: true, spell, resonance: { ...resonance, costManaStones }, character: authChar };
  }

  if (sub === 'add_to_grimoire' || sub === 'learn_custom') {
    const sp = (payload.spell && typeof payload.spell === 'object' ? payload.spell : {}) as Partial<Spell> & { name?: string };
    if (!sp.name) return { status: 400, error: 'Spell name is required.' };
    if (!isDm && payload.characterId && ctx.characterId && payload.characterId !== ctx.characterId) {
      return { status: 403, error: 'Cannot modify another player spells.' };
    }
    if (ch && !isDm) {
      const slotErr = validateStarterSpellSlot(ch, sp);
      if (slotErr) return { status: 400, error: slotErr };
    }

    const normElement = normalizeSpellElement(sp.element);
    const floorLevel = Math.max(1, Number(ch?.currentFloor) || getPartyFloor(ctx.state));
    const balanced = !isDm
      ? clampSpellToFloor(sp, floorLevel)
      : {
          damageDice: String(sp.damageDice || '2d6'),
          rangeSpaces: Math.max(0, Number(sp.rangeSpaces || 6)),
          mpCost: Math.max(0, Number(sp.mpCost || 0)),
        };

    const rawArea = String(sp.attackArea || 'single');
    const spellArea: AttackArea = PLAYER_ATTACK_AREAS.includes(rawArea as AttackArea) ? (rawArea as AttackArea) : 'single';
    const spellAreaMod = clampAttackAreaModifier(sp.attackAreaModifier);
    const spHeal = typeof sp.healFormula === 'string' && sp.healFormula.trim() ? sp.healFormula.trim().slice(0, 24) : undefined;
    const rawEff = sp.effectSpec && typeof sp.effectSpec === 'object' ? (sp.effectSpec as UnitEffectSpec) : null;
    const spEffect: UnitEffectSpec | undefined = rawEff && rawEff.kind && UNIT_EFFECT_META[rawEff.kind as UnitEffectKind]
      ? {
          kind: rawEff.kind as UnitEffectKind,
          potency: Math.max(1, Math.min(50, Math.round(Number(rawEff.potency) || 2))),
          duration: Math.max(1, Math.min(10, Math.round(Number(rawEff.duration) || 2))),
          target: rawEff.target === 'self' || rawEff.target === 'enemy' || rawEff.target === 'all_allies' ? rawEff.target : undefined,
        }
      : undefined;
    const newSpell: Spell = {
      id: `sp-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      name: String(sp.name).trim().slice(0, 50),
      element: normElement,
      mpCost: balanced.mpCost,
      damageDice: balanced.damageDice,
      damageType: normElement,
      rangeSpaces: balanced.rangeSpaces,
      areaText: String(sp.areaText || `${balanced.rangeSpaces} Spaces`).slice(0, 80),
      attackArea: spellArea,
      attackAreaModifier: spellAreaMod,
      ...(spHeal ? { healFormula: spHeal } : {}),
      ...(spEffect ? { effectSpec: spEffect } : {}),
      spellCategory: getSpellCategory(sp),
      actionType: sp.actionType === 'Reaction' ? 'Reaction' : 'Action',
      explanation: String(sp.explanation || 'Custom free-flow magic manifestation.').slice(0, 400),
    };
    ctx.state.grimoire.unshift(newSpell);
    if (ch) {
      ch.spells = ch.spells || [];
      ch.spells.unshift(newSpell);
      recordChronicleEvent(ctx.state, {
        floor: floorLevel,
        category: 'spell',
        actor: ch.name,
        summary: `${ch.name} crafted custom spell "${newSpell.name}" (${newSpell.element}, ${newSpell.mpCost} MP).`,
      });
    }
    commitState(ctx);
    return { ok: true, spell: newSpell };
  }

  const { ch: authChar, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'modify spells',
  );
  if (error || !authChar) return error!;
  authChar.spells = authChar.spells || [];

  if (sub === 'learn_from_grimoire') {
    const sp = ctx.state.grimoire.find((g) => g.id === payload.spellId);
    if (!sp) return { status: 404, error: 'Grimoire spell not found.' };
    if (!authChar.spells.some((s) => s.id === sp.id)) {
      if (!isDm) {
        const slotErr = validateStarterSpellSlot(authChar, sp);
        if (slotErr) return { status: 400, error: slotErr };
      }
      authChar.spells.push({ ...sp });
      recordChronicleEvent(ctx.state, {
        floor: Math.max(1, Number(authChar.currentFloor) || getPartyFloor(ctx.state)),
        category: 'spell',
        actor: authChar.name,
        summary: `${authChar.name} learned "${sp.name}" (${sp.element}, ${sp.mpCost} MP) from the Tower Grimoire.`,
      });
    }
  } else if (sub === 'forget') {
    const forgotten = authChar.spells.find((s) => s.id === payload.spellId);
    authChar.spells = authChar.spells.filter((s) => s.id !== payload.spellId);
    if (forgotten) {
      recordChronicleEvent(ctx.state, {
        floor: Math.max(1, Number(authChar.currentFloor) || getPartyFloor(ctx.state)),
        category: 'spell',
        actor: authChar.name,
        summary: `${authChar.name} forgot spell "${forgotten.name}" (${forgotten.element}).`,
      });
    }
  } else if (sub === 'update_area') {
    if (!isDm) return { status: 403, error: 'Learned spell range and area are fixed.' };
    const sp = authChar.spells.find((s) => s.id === payload.spellId);
    if (!sp) return { status: 404, error: 'Spell not found.' };
    if (payload.attackArea !== undefined && PLAYER_ATTACK_AREAS.includes(String(payload.attackArea) as AttackArea)) {
      sp.attackArea = String(payload.attackArea) as AttackArea;
    }
    if (payload.attackAreaModifier !== undefined) {
      sp.attackAreaModifier = clampAttackAreaModifier(payload.attackAreaModifier);
    }
  } else if (sub === 'cast') {
    if (!isDm && ctx.state.session?.status !== 'active') {
      return { status: 403, error: 'Cannot cast spells while the session is paused/locked.' };
    }
    if (!isDm && Number(authChar.hp ?? 0) <= 0) {
      return { status: 400, error: 'You have fallen (0 HP) and cannot cast spells until healed.' };
    }
    const rawSp = authChar.spells.find((s) => s.id === payload.spellId) || ctx.state.grimoire.find((g) => g.id === payload.spellId);
    if (!rawSp) return { status: 404, error: 'Spell not found.' };
    const sp = scaleSpellForLevel(rawSp, authChar.level);
    const hasPendingReaction = (ctx.state.pendingReactions || []).some((r) => r.targetCharacterId === authChar.id);
    if (sp.actionType === 'Reaction' && !payload.reactionId && !hasPendingReaction) {
      return { status: 400, error: 'Reaction spells can only be used when a monster attacks you.' };
    }
    const isReactionCast = sp.actionType === 'Reaction' || Boolean(payload.reactionId);
    const castBeat = !isDm
      ? (payload.beatId
          ? (ctx.state.storyBeats || []).find((b) => b.id === payload.beatId)
          : (ctx.state.storyBeats || []).find(
              (b) =>
                b.status !== 'resolved' &&
                (b.arena?.tokens || []).some((t) => t.id === authChar.id) &&
                (b.arena?.tokens || []).some((t) => t.type === 'monster'),
            ))
      : undefined;
    const castBeatHasMonsters = Boolean(castBeat?.arena?.tokens?.some((t) => t.type === 'monster'));
    const castTok = castBeatHasMonsters
      ? castBeat?.arena?.tokens?.find((t) => t.id === authChar.id)
      : undefined;
    if (!isDm && !isReactionCast && castTok) {
      if (Number(castTok.attacksUsedThisTurn || 0) > 0 || castTok.hasCastSpellThisTurn) {
        return {
          status: 400,
          error: 'You have already attacked or cast a spell this turn! Wait until your next turn.',
        };
      }
    }

    const pMods = computePassiveModifiers(authChar);
    authChar.combatPassiveFlags = authChar.combatPassiveFlags || {};
    const rawCost = Number(sp.mpCost || 0);
    const isFirstSpell = Number(authChar.combatPassiveFlags.spellsCastThisCombat || 0) === 0;
    const cost = pMods.zeroCostAllSpells || (pMods.zeroCostFirstSpell && isFirstSpell)
      ? 0
      : computeEffectiveSpellMpCost(rawCost, pMods.spellMpDiscount, ctx.state.mechanics?.activeLaws);
    if (authChar.mp < cost) return { status: 400, error: `Not enough ${ctx.state.mechanics.resourceName || 'Mana'} (needs ${cost}).` };

    const applyCastSideEffects = () => {
      authChar.combatPassiveFlags = authChar.combatPassiveFlags || {};
      authChar.combatPassiveFlags.spellsCastThisCombat = Number(authChar.combatPassiveFlags.spellsCastThisCombat || 0) + 1;
      if (cost > 0 && pMods.spellEchoPct > 0 && crypto.randomInt(1, 101) <= pMods.spellEchoPct) {
        const refund = Math.max(1, Math.floor(cost / 2));
        authChar.mp = Math.min(authChar.maxMp, authChar.mp + refund);
      }
      const healOnCast = pMods.spellHealOnCast[sp.element] || 0;
      if (healOnCast > 0) authChar.hp = Math.min(authChar.maxHp, authChar.hp + healOnCast);
      const tempDr = pMods.spellTempDrOnCast[sp.element] || 0;
      if (tempDr > 0) {
        authChar.combatPassiveFlags.tempDrBonus = Number(authChar.combatPassiveFlags.tempDrBonus || 0) + tempDr;
        recalculateCharacterAcAndDr(ctx.state, authChar);
      }
    };

    if (sp.summonSpec) {
      const summonBeat =
        castBeat ||
        (payload.beatId ? (ctx.state.storyBeats || []).find((b) => b.id === payload.beatId) : undefined) ||
        (ctx.state.combat?.activeBeatId
          ? (ctx.state.storyBeats || []).find((b) => b.id === ctx.state.combat.activeBeatId)
          : undefined);
      if (!summonBeat?.arena) {
        return { status: 400, error: 'Summon spells require an active combat arena.' };
      }
      const casterTok = summonBeat.arena.tokens.find((t) => t.id === authChar.id);
      if (!casterTok) {
        return { status: 400, error: 'You must be deployed on the arena to summon a Familiar.' };
      }
      summonBeat.familiars = Array.isArray(summonBeat.familiars) ? summonBeat.familiars : [];
      const activeCount = summonBeat.familiars.filter(
        (f) => f.faction === 'ally' && f.summonerId === authChar.id && Number(f.hp ?? 0) > 0,
      ).length;
      const cap = getMaxActiveFamiliars(authChar.level);
      if (activeCount >= cap) {
        return {
          status: 400,
          error: `Familiar limit reached (${activeCount}/${cap}). Reach Level 10 to command 2 Familiars at once.`,
        };
      }

      const maxRange = Math.max(1, Number(sp.rangeSpaces || 4) + (pMods.bonusSpellRangeSpaces || 0));
      let destX = payload.targetX !== undefined ? Math.trunc(Number(payload.targetX)) : NaN;
      let destY = payload.targetY !== undefined ? Math.trunc(Number(payload.targetY)) : NaN;
      if (!Number.isFinite(destX) || !Number.isFinite(destY)) {
        const autoTile = findNearestOpenArenaTile(summonBeat.arena, casterTok.x, casterTok.y);
        if (!autoTile) return { status: 400, error: 'No open tile available to summon a Familiar.' };
        destX = autoTile.x;
        destY = autoTile.y;
      } else {
        if (destX < 0 || destY < 0 || destX >= summonBeat.arena.cols || destY >= summonBeat.arena.rows) {
          return { status: 400, error: 'Summon target tile is out of bounds.' };
        }
        const dist = spaceDistanceBetweenPoints(casterTok.x, casterTok.y, destX, destY);
        if (dist > maxRange) {
          return { status: 400, error: `Summon target tile is out of range (max ${maxRange} spaces).` };
        }
        const occupied = summonBeat.arena.tokens.some((t) => t.x === destX && t.y === destY);
        if (occupied) {
          return { status: 400, error: 'Cannot summon a Familiar onto an occupied tile.' };
        }
        const terrainAtDest = (summonBeat.arena.terrain || []).find((tile) => tile.x === destX && tile.y === destY);
        if (terrainAtDest && isTerrainImpassable(terrainAtDest)) {
          return { status: 400, error: 'Cannot summon a Familiar onto impassable terrain.' };
        }
      }

      const famCatalog =
        ctx.state.familiarCatalog && ctx.state.familiarCatalog.length > 0
          ? ctx.state.familiarCatalog
          : DEFAULT_FAMILIAR_CATALOG;
      const tpl = famCatalog.find((f) => f.id === sp.summonSpec?.familiarTemplateId) || famCatalog[0];
      if (!tpl) return { status: 404, error: 'Familiar template not found.' };

      // All validations passed -> deduct MP, mark spell cast, spawn Familiar
      authChar.mp = Math.max(0, authChar.mp - cost);
      applyCastSideEffects();
      if (casterTok && !isReactionCast) {
        casterTok.hasCastSpellThisTurn = true;
      }

      const fam = createActiveFamiliar(tpl, {
        faction: 'ally',
        summonerId: authChar.id,
        summonerType: 'player',
        ownerCharacterId: authChar.id,
        level: Math.max(1, authChar.level + Number(sp.summonSpec.levelOffset || 0)),
        durationRounds: Number(sp.summonSpec.durationRounds || tpl.defaultDurationRounds || 4),
        aiControlled: false,
        customName: sp.summonSpec.customName,
      });
      summonBeat.familiars.push(fam);
      summonBeat.arena.tokens.push({
        id: fam.id,
        name: fam.name,
        x: destX,
        y: destY,
        color: '#22d3ee',
        type: 'familiar',
        hp: fam.hp,
        maxHp: fam.maxHp,
        hiddenFromPlayers: false,
        label: fam.name.slice(0, 2).toUpperCase(),
        iconId: fam.iconId,
        ownerCharacterId: authChar.id,
        faction: 'ally',
        summonerId: authChar.id,
        companionId: fam.id,
        roundsRemaining: fam.roundsRemaining,
      });
      insertCombatantPreservingTurn(ctx.state, buildFamiliarCombatant(ctx.state, fam));
      saveCombatSnapshotToBeat(ctx.state, summonBeat.id);
      pushArenaFx(ctx.state, {
        beatId: summonBeat.id,
        kind: 'spell',
        attackerId: authChar.id,
        targetId: fam.id,
        from: { x: casterTok.x, y: casterTok.y },
        to: { x: destX, y: destY },
        element: sp.element,
        label: `Summoned ${fam.name}`,
        unitPopups: [{ x: destX, y: destY, tokenId: fam.id, badge: 'SUMMONED', tone: 'ward' }],
      });
      const summary = `${authChar.name} cast ${sp.name} and summoned ${fam.name} (${fam.roundsRemaining} rounds, ${cost} MP)!`;
      logPlayerHistory(ctx.state, authChar.id, 'spell', summary);
      pushSystemToast(ctx, { title: 'FAMILIAR SUMMONED', message: summary, category: 'spell' });
      syncCharacterDerived(ctx, authChar.id);
      commitState(ctx);
      return { ok: true, familiar: fam, spell: sp, character: authChar };
    }

    if (payload.targetCompanionId && payload.targetCompanionType === 'familiar' && sp.damageDice && sp.damageDice.trim() !== '0') {
      const tgtBeat =
        castBeat ||
        (payload.beatId ? (ctx.state.storyBeats || []).find((b) => b.id === payload.beatId) : undefined) ||
        (ctx.state.combat?.activeBeatId
          ? (ctx.state.storyBeats || []).find((b) => b.id === ctx.state.combat.activeBeatId)
          : undefined);
      const famId = String(payload.targetCompanionId);
      const fam = findFamiliarInBeat(tgtBeat, famId);
      if (!tgtBeat?.arena || !fam || fam.faction !== 'enemy' || Number(fam.hp ?? 0) <= 0) {
        return { status: 404, error: 'Living Enemy Familiar target not found.' };
      }
      const famTok = tgtBeat.arena.tokens.find((t) => t.id === famId);
      const casterTok = tgtBeat.arena.tokens.find((t) => t.id === authChar.id);
      if (!isDm && casterTok && famTok) {
        const maxRange = Math.max(1, Number(sp.rangeSpaces || 4) + (pMods.bonusSpellRangeSpaces || 0));
        const dist = spaceDistanceBetweenPoints(casterTok.x, casterTok.y, famTok.x, famTok.y);
        if (dist > maxRange) {
          return { status: 400, error: `${sp.name} is out of range (${dist}/${maxRange} spaces).` };
        }
      }
      authChar.mp = Math.max(0, authChar.mp - cost);
      applyCastSideEffects();
      if (casterTok && !isReactionCast) casterTok.hasCastSpellThisTurn = true;
      const dmgRoll = rollDiceServer({ formula: sp.damageDice });
      const outcome = applyDirectDamageToCompanion(ctx, tgtBeat, famId, 'familiar', Math.max(1, dmgRoll.total), {
        attackerId: authChar.id,
        attackerName: authChar.name,
        damageType: sp.element,
        fromPos: casterTok ? { x: casterTok.x, y: casterTok.y } : null,
        fxKind: 'spell',
        element: sp.element,
      });
      syncCharacterDerived(ctx, authChar.id);
      commitState(ctx);
      return { ok: true, spell: sp, outcome, directCompanionHit: true };
    }

    if (payload.targetMonsterId) {
      const targetMon = ctx.state.monsters.find((m) => m.id === payload.targetMonsterId);
      if (!targetMon) return { status: 404, error: 'Target monster not found.' };
      if (Number(targetMon.hp ?? 0) <= 0) return { status: 400, error: `${targetMon.name} is already defeated.` };
      const castHealFormula = typeof payload.healFormula === 'string' && payload.healFormula.trim()
        ? payload.healFormula.trim()
        : sp.healFormula;
      const castEffectSpec = payload.effectSpec !== undefined ? payload.effectSpec : sp.effectSpec;
      const isPureDebuffUtility =
        (!sp.damageDice || sp.damageDice.trim() === '0') &&
        Boolean(castEffectSpec && (castEffectSpec as UnitEffectSpec).kind && UNIT_EFFECT_META[(castEffectSpec as UnitEffectSpec).kind]);
      if (isPureDebuffUtility) {
        authChar.mp = Math.max(0, authChar.mp - cost);
        applyCastSideEffects();
        const eff = castEffectSpec as UnitEffectSpec;
        const applied = applyUnitEffect(targetMon, eff, sp.name, authChar.id);
        syncMonsterDerived(ctx, targetMon.id);
        if (castTok && !isReactionCast) {
          castTok.hasCastSpellThisTurn = true;
        }
        recordCombatJobProgress(
          authChar,
          {
            abilityId: sp.id,
            isJobAbility: isTrackedJobAbility(authChar, sp.id),
            floor: Math.max(1, Number(castBeat?.floor || authChar.currentFloor || ctx.state.map?.currentFloor || 1)),
            inCombat: isPartyInCombat(ctx.state),
          },
          ctx.state.customJobs,
          ctx,
        );
        const comboBeat = castBeat || (payload.beatId ? (ctx.state.storyBeats || []).find((b) => b.id === payload.beatId) : undefined);
        const monTok = (comboBeat?.arena?.tokens || []).find((t) => t.id === targetMon.id);
        if (comboBeat?.arena && monTok) {
          applyElementalTerrainCombo(ctx, comboBeat, {
            element: sp.element,
            spellName: sp.name,
            cells: [{ x: monTok.x, y: monTok.y }],
            sourceName: authChar.name,
          });
        }
        if (castBeat && castTok && monTok) {
          pushArenaFx(ctx.state, {
              beatId: castBeat.id,
              kind: 'spell',
              attackerId: authChar.id,
              targetId: targetMon.id,
              from: { x: castTok.x, y: castTok.y },
              to: { x: monTok.x, y: monTok.y },
              element: sp.element,
              unitPopups: [
                {
                  x: monTok.x,
                  y: monTok.y,
                  tokenId: targetMon.id,
                  badge: applied.name.toUpperCase(),
                  tone: 'ward',
                },
              ],
            });
        }
        const summary = `${authChar.name} cast ${sp.name} on ${targetMon.name} — applied ${applied.name} (${applied.turnsRemaining}t, ${cost} MP).`;
        ctx.state.combatLog.unshift({
          id: `cblog-${Date.now()}`,
          timestamp: new Date().toISOString(),
          attacker: authChar.name,
          target: targetMon.name,
          rawDamage: 0,
          finalDamage: 0,
          damageType: sp.damageType || sp.element,
          remainingHp: targetMon.hp,
          summary,
        });
        ctx.state.combatLog = ctx.state.combatLog.slice(0, 60);
        commitState(ctx);
        return { ok: true, summary, monster: targetMon };
      }
      const dmgRes = inflictDamageAction(ctx, {
        monsterId: payload.targetMonsterId,
        attackerId: authChar.id,
        beatId: payload.beatId,
        diceFormula: sp.damageDice,
        damageType: sp.damageType || sp.element,
        includeStatMod: true,
        statKey: 'INT',
        attackRoll: true,
        isSpell: true,
        spellId: sp.id,
        spellElement: sp.element,
        spellName: sp.name,
        rangeSpaces: sp.rangeSpaces,
        attackArea: isDm ? (payload.attackArea ?? sp.attackArea ?? 'single') : (sp.attackArea ?? 'single'),
        attackAreaModifier: isDm ? (payload.attackAreaModifier ?? sp.attackAreaModifier ?? 0) : (sp.attackAreaModifier ?? 0),
        ...(castHealFormula ? { healFormula: castHealFormula } : {}),
        ...(castEffectSpec ? { effectSpec: castEffectSpec } : {}),
      });
      if (dmgRes.error) return dmgRes;
      authChar.mp = Math.max(0, authChar.mp - cost);
      applyCastSideEffects();
      if (castTok && !isReactionCast) {
        castTok.hasCastSpellThisTurn = true;
      }
      syncCharacterDerived(ctx, authChar.id);
      commitState(ctx);
      const summary =
        typeof (dmgRes.logEntry as { summary?: unknown } | undefined)?.summary === 'string'
          ? String((dmgRes.logEntry as { summary: string }).summary)
          : `${authChar.name} cast ${sp.name} on ${targetMon.name} (${cost} MP).`;
      return { ...dmgRes, summary };
    }

    const rawTargetCharId =
      typeof payload.targetCharacterId === 'string' && payload.targetCharacterId.trim()
        ? payload.targetCharacterId.trim()
        : '';
    const targetChar = rawTargetCharId ? ctx.state.characters[rawTargetCharId] : authChar;
    if (!targetChar) {
      return { status: 404, error: 'Target adventurer not found.' };
    }
    const targetTok =
      targetChar.id !== authChar.id && castBeat
        ? (castBeat.arena?.tokens || []).find((t) => t.id === targetChar.id)
        : undefined;
    if (!isDm && targetChar.id !== authChar.id && castBeat && castTok && targetTok) {
      const range = Math.max(1, Number(sp.rangeSpaces || 3));
      const dist = spaceDistanceBetweenPoints(castTok.x, castTok.y, targetTok.x, targetTok.y);
      if (dist > range) {
        return {
          status: 400,
          error: `${sp.name} reaches ${range} Spaces (target is ${dist} Spaces away).`,
        };
      }
    }

    authChar.mp = Math.max(0, authChar.mp - cost);
    applyCastSideEffects();

    const castHealFormula = typeof payload.healFormula === 'string' && payload.healFormula.trim()
      ? payload.healFormula.trim()
      : sp.healFormula;
    const castEffectSpec = (payload.effectSpec !== undefined ? payload.effectSpec : sp.effectSpec) as UnitEffectSpec | null | undefined;
    const effectNotes: string[] = [];

    if (castHealFormula) {
      const hRoll = rollDiceServer({ formula: castHealFormula });
      const masteryMult = getCharacterAbilityMasteryMultiplier(authChar, sp.id);
      const healAmt = Math.max(1, Math.round(hRoll.total * masteryMult));
      if (castEffectSpec?.target === 'all_allies') {
        const allies = Object.values(ctx.state.characters);
        for (const ally of allies) {
          ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
          syncCharacterDerived(ctx, ally.id);
        }
        // Also heal living Ally Pets & Ally Familiars on the active beat arena
        if (castBeat?.arena) {
          for (const tok of castBeat.arena.tokens || []) {
            if (tok.type === 'pet') {
              const found = findPetById(ctx.state, tok.id);
              if (found && !found.pet.fainted && Number(found.pet.hp ?? 0) > 0) {
                found.pet.hp = Math.min(found.pet.maxHp, found.pet.hp + healAmt);
                tok.hp = found.pet.hp;
              }
            } else if (tok.type === 'familiar' && tok.faction === 'ally') {
              const fam = findFamiliarInBeat(castBeat, tok.id);
              if (fam && Number(fam.hp ?? 0) > 0) {
                fam.hp = Math.min(Number(fam.maxHp ?? 1), Number(fam.hp ?? 0) + healAmt);
                tok.hp = fam.hp;
              }
            }
          }
        }
        effectNotes.push(`Healed party & companions +${healAmt} HP (${castHealFormula})`);
      } else if (payload.targetCompanionId && (payload.targetCompanionType === 'pet' || payload.targetCompanionType === 'familiar')) {
        const cid = String(payload.targetCompanionId);
        if (payload.targetCompanionType === 'pet') {
          const found = findPetById(ctx.state, cid);
          if (found && !found.pet.fainted && Number(found.pet.hp ?? 0) > 0) {
            found.pet.hp = Math.min(found.pet.maxHp, found.pet.hp + healAmt);
            const tok = castBeat?.arena?.tokens?.find((t) => t.id === cid);
            if (tok) tok.hp = found.pet.hp;
            effectNotes.push(`Healed Pet ${found.pet.name} +${healAmt} HP (${castHealFormula})`);
          }
        } else {
          const fam = findFamiliarInBeat(castBeat, cid);
          if (fam && fam.faction === 'ally' && Number(fam.hp ?? 0) > 0) {
            fam.hp = Math.min(Number(fam.maxHp ?? 1), Number(fam.hp ?? 0) + healAmt);
            const tok = castBeat?.arena?.tokens?.find((t) => t.id === cid);
            if (tok) tok.hp = fam.hp;
            effectNotes.push(`Healed Familiar ${fam.name} +${healAmt} HP (${castHealFormula})`);
          }
        }
      } else {
        targetChar.hp = Math.min(targetChar.maxHp, targetChar.hp + healAmt);
        syncCharacterDerived(ctx, targetChar.id);
        effectNotes.push(
          targetChar.id === authChar.id
            ? `Healed +${healAmt} HP (${castHealFormula})`
            : `Healed ${targetChar.name} +${healAmt} HP (${castHealFormula})`,
        );
      }
    }

    if (castEffectSpec && castEffectSpec.kind && UNIT_EFFECT_META[castEffectSpec.kind]) {
      const meta = UNIT_EFFECT_META[castEffectSpec.kind];
      if (castEffectSpec.target === 'all_allies') {
        const allies = Object.values(ctx.state.characters).filter((c) => Number(c.hp || 0) > 0);
        for (const ally of allies) {
          applyUnitEffect(ally, castEffectSpec, sp.name, authChar.id);
          recalculateCharacterAcAndDr(ctx.state, ally);
          syncCharacterDerived(ctx, ally.id);
        }
        if (castBeat?.arena) {
          for (const tok of castBeat.arena.tokens || []) {
            if (tok.type === 'pet') {
              const pf = findPetById(ctx.state, tok.id);
              if (pf && !pf.pet.fainted && Number(pf.pet.hp ?? 0) > 0) {
                applyUnitEffect(pf.pet, castEffectSpec, sp.name, authChar.id);
              }
            } else if (tok.type === 'familiar' && tok.faction === 'ally') {
              const af = findFamiliarInBeat(castBeat, tok.id);
              if (af && Number(af.hp ?? 0) > 0) {
                applyUnitEffect(af, castEffectSpec, sp.name, authChar.id);
              }
            }
          }
        }
        effectNotes.push(`Party ${meta.label} (${castEffectSpec.duration}t)`);
      } else {
        applyUnitEffect(targetChar, castEffectSpec, sp.name, authChar.id);
        recalculateCharacterAcAndDr(ctx.state, targetChar);
        syncCharacterDerived(ctx, targetChar.id);
        effectNotes.push(
          targetChar.id === authChar.id
            ? `${meta.label} (${castEffectSpec.duration}t)`
            : `${targetChar.name}: ${meta.label} (${castEffectSpec.duration}t)`,
        );
      }
    }

    if (castTok && !isReactionCast) {
      castTok.hasCastSpellThisTurn = true;
    }
    recordCombatJobProgress(
      authChar,
      {
        abilityId: sp.id,
        isJobAbility: isTrackedJobAbility(authChar, sp.id),
        floor: Math.max(1, Number(castBeat?.floor || authChar.currentFloor || ctx.state.map?.currentFloor || 1)),
        inCombat: isPartyInCombat(ctx.state),
      },
      ctx.state.customJobs,
      ctx,
    );
    syncCharacterDerived(ctx, authChar.id);
    if (castBeat && castTok) {
      const unitPopups: ArenaFxUnitPopup[] = [];
      const healMatch = effectNotes.find((n) => n.startsWith('Healed'));
      const healValMatch = healMatch?.match(/\+(\d+)\s*HP/);
      const healVal = healValMatch ? Number(healValMatch[1]) : 0;
      const isPartyCast = castEffectSpec?.target === 'all_allies';
      const fxDest = targetTok || castTok;
      if (isPartyCast) {
        for (const t of castBeat.arena?.tokens || []) {
          if (t.type !== 'player' && t.type !== 'npc') continue;
          if (healVal > 0) {
            unitPopups.push({ x: t.x, y: t.y, tokenId: t.id, badge: 'HEAL', value: `+${healVal} HP`, tone: 'heal' });
          } else {
            unitPopups.push({ x: t.x, y: t.y, tokenId: t.id, badge: sp.name.toUpperCase(), tone: 'ward' });
          }
        }
      } else if (healVal > 0) {
        unitPopups.push({ x: fxDest.x, y: fxDest.y, tokenId: targetChar.id, badge: 'HEAL', value: `+${healVal} HP`, tone: 'heal' });
      } else {
        unitPopups.push({ x: fxDest.x, y: fxDest.y, tokenId: targetChar.id, badge: sp.name.toUpperCase(), tone: 'ward' });
      }
      pushArenaFx(ctx.state, {
        beatId: castBeat.id,
        kind: healVal > 0 ? 'heal' : 'buff',
        attackerId: authChar.id,
        targetId: targetChar.id,
        from: { x: castTok.x, y: castTok.y },
        to: { x: fxDest.x, y: fxDest.y },
        element: sp.element,
        ...(healVal > 0 ? { heal: healVal } : {}),
        unitPopups,
      });
    }
    const targetSuffix = targetChar.id !== authChar.id ? ` on ${targetChar.name}` : '';
    const castSummary = `${authChar.name} cast ${sp.name}${targetSuffix} (${sp.areaText}, Cost ${cost} MP)${effectNotes.length ? ` • ${effectNotes.join(', ')}` : ''}.`;
    recordChronicleEvent(ctx.state, {
      beatId: castBeat?.id,
      beatTitle: castBeat?.title,
      floor: castBeat?.floor,
      category: 'spell',
      actor: authChar.name,
      summary: castSummary,
    });
    ctx.state.combatLog.unshift({
      id: `cblog-${Date.now()}`,
      timestamp: new Date().toISOString(),
      attacker: authChar.name,
      target: `${sp.rangeSpaces} Spaces`,
      rawDamage: 0,
      finalDamage: 0,
      damageType: sp.damageType,
      remainingHp: null,
      summary: castSummary,
    });
    commitState(ctx);
    return { ok: true, character: authChar, summary: castSummary };
  }

  commitState(ctx);
  return { ok: true, character: authChar };
}

export async function deityAction(ctx: ActionRequestContext, payload: Record<string, unknown>): Promise<ActionResult> {
  const isDm = ctx.role === 'dm';
  const sub = String(payload.subAction || '');

  if (sub === 'pledge') {
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'pledge a patron deity',
    );
    if (error || !ch) return error!;
    const deity = ctx.state.deities.find((d) => d.id === payload.deityId);
    if (!deity) return { status: 404, error: 'Deity not found.' };
    ch.patronDeityId = deity.id;
    ch.favor = Math.max(1, Number(ch.favor || 1));
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
      category: 'story',
      actor: ch.name,
      summary: `${ch.name} pledged to Patron Deity ${deity.name}.`,
    });
    commitState(ctx);
    return { ok: true, character: ch };
  }

  if (sub === 'invoke_miracle') {
    const { ch, error } = resolveAuthorizedCharacter(
      ctx,
      payload.characterId ? String(payload.characterId) : null,
      'invoke a miracle',
    );
    if (error || !ch) return error!;
    const deity = ctx.state.deities.find((d) => d.id === (payload.deityId || ch.patronDeityId));
    if (!deity) return { status: 404, error: 'Select a Patron Deity first.' };
    const pMods = computePassiveModifiers(ch);
    const favorTier = getFavorTier(Number(ch.favor || 0));
    const cost = Math.max(1, Number(deity.favorCost || 1) - pMods.deityFavorDiscount);
    if (Number(ch.favor || 0) < cost) return { status: 400, error: 'Not enough Divine Favor.' };
    ch.favor -= cost;
    if ((ctx.state.mechanics?.activeLaws || []).includes('blessed_spire')) {
      ch.favor += 1;
    }

    if (/heal/i.test(deity.boonFormula)) {
      ch.hp = Math.min(ch.maxHp, ch.hp + Math.round(18 * favorTier.multiplier));
      ch.mp = Math.min(ch.maxMp, ch.mp + Math.round(12 * favorTier.multiplier));
    } else if (/temp hp/i.test(deity.boonFormula)) {
      ch.tempHp = Number(ch.tempHp || 0) + Math.round(10 * favorTier.multiplier);
    }
    syncCharacterDerived(ctx, ch.id);

    let monsterResult = null;
    if (payload.targetMonsterId && /\+\d+/.test(deity.boonFormula)) {
      const baseBonus = Number(deity.boonFormula.match(/\+(\d+)/)?.[1] || 6);
      const scaledBonus = Math.max(1, Math.round(baseBonus * favorTier.multiplier));
      monsterResult = inflictDamageAction(ctx, {
        monsterId: payload.targetMonsterId,
        attackerId: ch.id,
        rawDamage: scaledBonus,
        damageType: 'Divine Miracle',
        ignoreFormula: true,
      });
    }
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
      category: 'spell',
      actor: ch.name,
      summary: `${ch.name} (${favorTier.label}) invoked miracle "${deity.blessingName}" from ${deity.name} (${cost} Favor).`,
      details: deity.blessingDescription,
    });
    pushSystemToast(ctx, {
      title: `MIRACLE: ${deity.blessingName.toUpperCase()}`,
      message: `${ch.name} (${favorTier.label} • ${favorTier.multiplier}×) invoked ${deity.name}! (${deity.blessingDescription})`,
      category: 'loot',
    });
    commitState(ctx);
    return { ok: true, character: ch, monsterResult, favorTier };
  }

  if (!isDm) return { status: 403, error: 'Only the DM can add, edit, or import Deities.' };

  if (sub === 'add_deity') {
    const d = (payload.deity && typeof payload.deity === 'object' ? payload.deity : {}) as Record<string, unknown>;
    if (!d.name) return { status: 400, error: 'Deity name is required.' };
    ctx.state.deities.push({
      id: `deity-${Date.now().toString(36)}`,
      name: String(d.name).slice(0, 60),
      title: String(d.title || 'Tower Constellation').slice(0, 60),
      domain: String(d.domain || 'Fate & Power').slice(0, 60),
      alignment: String(d.alignment || 'Neutral').slice(0, 30),
      tenets: String(d.tenets || '').slice(0, 300),
      blessingName: String(d.blessingName || 'Patron Blessing').slice(0, 60),
      blessingDescription: String(d.blessingDescription || 'Grants divine aid to faithful Adventurers.').slice(0, 300),
      boonFormula: String(d.boonFormula || '+6 Divine Damage').slice(0, 60),
      miracleRangeSpaces: Math.max(1, Number(d.miracleRangeSpaces || 6)),
      favorCost: Math.max(1, Number(d.favorCost || 1)),
      sourceDocUrl: String(d.sourceDocUrl || ''),
      curseName: d.curseName ? String(d.curseName).slice(0, 60) : undefined,
      curseEffect: d.curseEffect ? String(d.curseEffect).slice(0, 180) : undefined,
      icon: d.icon ? String(d.icon).slice(0, 12) : undefined,
    });
  } else if (sub === 'update_deity') {
    const d = (payload.deity && typeof payload.deity === 'object' ? payload.deity : {}) as Record<string, unknown>;
    const targetId = String(payload.deityId || d.id || '');
    const existing = ctx.state.deities.find((it) => it.id === targetId);
    if (!existing) return { status: 404, error: 'Deity not found.' };
    if (d.name !== undefined && String(d.name).trim()) existing.name = String(d.name).trim().slice(0, 60);
    if (d.title !== undefined) existing.title = String(d.title).slice(0, 60);
    if (d.domain !== undefined) existing.domain = String(d.domain).slice(0, 60);
    if (d.alignment !== undefined) existing.alignment = String(d.alignment).slice(0, 30);
    if (d.tenets !== undefined) existing.tenets = String(d.tenets).slice(0, 300);
    if (d.blessingName !== undefined) existing.blessingName = String(d.blessingName).slice(0, 60);
    if (d.blessingDescription !== undefined) existing.blessingDescription = String(d.blessingDescription).slice(0, 300);
    if (d.boonFormula !== undefined) existing.boonFormula = String(d.boonFormula).slice(0, 60);
    if (d.miracleRangeSpaces !== undefined) existing.miracleRangeSpaces = Math.max(1, Number(d.miracleRangeSpaces || 6));
    if (d.favorCost !== undefined) existing.favorCost = Math.max(1, Number(d.favorCost || 1));
    if (d.curseName !== undefined) existing.curseName = String(d.curseName).slice(0, 60);
    if (d.curseEffect !== undefined) existing.curseEffect = String(d.curseEffect).slice(0, 180);
    if (d.icon !== undefined) existing.icon = String(d.icon).slice(0, 12);
    commitState(ctx);
    return { ok: true, deity: existing, deities: ctx.state.deities };
  } else if (sub === 'import_google_doc') {
    let rawText = String(payload.rawText || '').trim();
    const docUrl = String(payload.docUrl || '').trim();
    if (!rawText && docUrl) {
      const docId = extractGoogleDocId(docUrl);
      if (!docId) return { status: 400, error: 'Provide a valid Google Docs link (/document/d/<ID>) or paste the doc text directly.' };
      const exportUrl = `https://docs.google.com/document/d/${docId}/export?format=txt`;
      let resp: Response;
      try {
        resp = await fetch(exportUrl);
      } catch {
        return {
          status: 400,
          error: 'Could not reach Google Docs to download that document. Check the link or paste the doc text directly.',
        };
      }
      if (!resp.ok) {
        return {
          status: 400,
          error: 'Could not read that Google Doc publicly (make sure "Anyone with the link can view" is enabled, or paste the Google Doc text below).',
        };
      }
      rawText = await resp.text();
    }
    const imported = parseDeityTextIntoEntries(rawText, docUrl);
    if (!imported.length) return { status: 400, error: 'No deity entries found to import.' };
    ctx.state.deities.push(...imported);
    pushSystemToast(ctx, {
      title: 'DEITY LORE IMPORTED',
      message: `DM imported ${imported.length} patron deity record(s) from Google Docs!`,
      category: 'info',
    });
  } else if (sub === 'grant_favor') {
    const targetId = String(payload.characterId || ctx.characterId || '');
    const delta = Math.trunc(Number(payload.delta ?? 1));
    const targets = targetId === 'all'
      ? Object.values(ctx.state.characters || {})
      : ctx.state.characters?.[targetId]
        ? [ctx.state.characters[targetId]]
        : [];
    if (!targets.length) return { status: 404, error: 'Target Adventurer not found.' };
    for (const ch of targets) {
      ch.favor = Math.max(0, Number(ch.favor || 0) + delta);
    }
    const label = targetId === 'all' ? 'the Whole Party' : targets[0].name;
    const sign = delta >= 0 ? `+${delta}` : `${delta}`;
    pushSystemToast(ctx, {
      title: 'DIVINE FAVOR UPDATED',
      message: `${label} received ${sign} Divine Favor.`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: getPartyFloor(ctx.state),
      category: 'story',
      actor: 'Dungeon Master',
      summary: `Granted ${sign} Divine Favor to ${label}.`,
    });
  } else if (sub === 'constellation_message') {
    const deity = ctx.state.deities.find((d) => d.id === String(payload.deityId || ''));
    if (!deity) return { status: 404, error: 'Deity not found.' };
    const msg = String(payload.message || '').trim().slice(0, 240);
    if (!msg) return { status: 400, error: 'Constellation message cannot be empty.' };
    const targetId = String(payload.characterId || 'all');
    const favorDelta = Math.max(-5, Math.min(10, Math.trunc(Number(payload.favorDelta || 0))));
    const goldGift = Math.max(0, Math.min(50000, Math.trunc(Number(payload.goldGift || 0))));
    const targets = targetId === 'all'
      ? Object.values(ctx.state.characters || {})
      : ctx.state.characters?.[targetId]
        ? [ctx.state.characters[targetId]]
        : [];
    for (const ch of targets) {
      if (favorDelta !== 0) ch.favor = Math.max(0, Number(ch.favor || 0) + favorDelta);
      if (goldGift > 0) {
        ch.currency = ch.currency || { gold: 0, manaStones: 0 };
        ch.currency.gold = Number(ch.currency.gold || 0) + goldGift;
      }
    }
    const gifts: string[] = [];
    if (favorDelta !== 0) gifts.push(`${favorDelta >= 0 ? `+${favorDelta}` : favorDelta} Favor`);
    if (goldGift > 0) gifts.push(`+${goldGift}G`);
    const giftSuffix = gifts.length ? ` (${gifts.join(', ')})` : '';
    const recipientLabel = targetId === 'all' ? 'Party' : targets[0]?.name || 'Adventurer';
    pushSystemToast(ctx, {
      title: 'CONSTELLATION WHISPER',
      message: `[${deity.name}] "${msg}"${giftSuffix}`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: getPartyFloor(ctx.state),
      category: 'story',
      actor: deity.name,
      summary: `[${deity.name} → ${recipientLabel}] "${msg}"${giftSuffix}`,
    });
  } else if (sub === 'set_divine_edict') {
    if (payload.clear) {
      ctx.state.mechanics.activeDivineEdict = null;
      for (const cid of Object.keys(ctx.state.characters || {})) {
        syncCharacterDerived(ctx, cid);
        recalculateCharacterAcAndDr(ctx.state, ctx.state.characters[cid]);
      }
      pushSystemToast(ctx, {
        title: 'DIVINE EDICT LIFTED',
        message: 'The active Constellation Edict has faded from the Tower.',
        category: 'info',
      });
    } else {
      const deity = ctx.state.deities.find((d) => d.id === String(payload.deityId || ''));
      if (!deity) return { status: 404, error: 'Deity not found.' };
      const mode = payload.mode === 'defense' ? 'defense' : 'offense';
      const customSummary = String(payload.summary || '').trim().slice(0, 140);
      const summary = customSummary || (mode === 'defense' ? `${deity.blessingName}: +1 DR to all Adventurers` : `${deity.blessingName}: +2 Damage on all attacks`);
      ctx.state.mechanics.activeDivineEdict = {
        deityId: deity.id,
        deityName: deity.name,
        domain: deity.domain,
        title: deity.blessingName || 'Divine Edict',
        summary,
        bonusDamage: mode === 'offense' ? 2 : 0,
        bonusDr: mode === 'defense' ? 1 : 0,
        activatedAt: new Date().toISOString(),
      };
      for (const cid of Object.keys(ctx.state.characters || {})) {
        syncCharacterDerived(ctx, cid);
        recalculateCharacterAcAndDr(ctx.state, ctx.state.characters[cid]);
      }
      pushSystemToast(ctx, {
        title: `DIVINE EDICT: ${deity.name.toUpperCase()}`,
        message: summary,
        category: 'loot',
      });
      recordChronicleEvent(ctx.state, {
        floor: getPartyFloor(ctx.state),
        category: 'story',
        actor: deity.name,
        summary: `Proclaimed Divine Edict: ${summary}`,
      });
    }
  } else if (sub === 'inflict_wrath') {
    const deity = ctx.state.deities.find((d) => d.id === String(payload.deityId || ''));
    if (!deity) return { status: 404, error: 'Deity not found.' };
    const targetType = payload.targetType === 'monster' ? 'monster' : 'character';
    const targetId = String(payload.targetId || '');
    const rawEff = String(payload.effectKind || 'weaken');
    const effectKind = (rawEff === 'armor_break' || rawEff === 'burn' ? rawEff : 'weaken') as 'weaken' | 'armor_break' | 'burn';
    const curseLabel = deity.curseName || `${deity.name}'s Wrath`;
    if (targetType === 'monster') {
      const mon = ctx.state.monsters.find((m) => m.id === targetId);
      if (!mon) return { status: 404, error: 'Target Monster not found.' };
      applyUnitEffect(mon, { kind: effectKind, potency: 3, duration: 2, target: 'enemy' }, curseLabel, deity.id);
      syncMonsterDerived(ctx, mon.id, { skipAutoLoot: true });
      pushSystemToast(ctx, {
        title: `DIVINE WRATH: ${curseLabel.toUpperCase()}`,
        message: `${deity.name} cursed ${mon.name} (${effectKind.replace('_', ' ')}, 2 rounds)!`,
        category: 'combat',
      });
      recordChronicleEvent(ctx.state, {
        floor: getPartyFloor(ctx.state),
        category: 'combat',
        actor: deity.name,
        summary: `${deity.name} inflicted ${curseLabel} on ${mon.name}.`,
      });
    } else {
      const ch = ctx.state.characters?.[targetId];
      if (!ch) return { status: 404, error: 'Target Adventurer not found.' };
      applyUnitEffect(ch, { kind: effectKind, potency: 3, duration: 2, target: 'enemy' }, curseLabel, deity.id);
      recalculateCharacterAcAndDr(ctx.state, ch);
      syncCharacterDerived(ctx, ch.id);
      pushSystemToast(ctx, {
        title: `DIVINE WRATH: ${curseLabel.toUpperCase()}`,
        message: `${deity.name} cursed ${ch.name} (${effectKind.replace('_', ' ')}, 2 rounds)!`,
        category: 'combat',
      });
      recordChronicleEvent(ctx.state, {
        floor: getPartyFloor(ctx.state),
        category: 'combat',
        actor: deity.name,
        summary: `${deity.name} inflicted ${curseLabel} on ${ch.name}.`,
      });
    }
  } else if (sub === 'remove_deity') {
    ctx.state.deities = ctx.state.deities.filter((d) => d.id !== payload.deityId);
  }

  commitState(ctx);
  return { ok: true, deities: ctx.state.deities };
}

export function equipmentAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'modify equipment',
  );
  if (error || !ch) return error!;

  const subAction = String(payload.subAction || '');
  const isFirstTimeStarter = subAction === 'choose_starter' && !ch.starterEquipmentChosen;
  if (ctx.role !== 'dm' && !isFirstTimeStarter && isStatsAndEquipmentLocked(ctx.state)) {
    return { status: 403, error: 'Equipment is locked while a session and story beat are active.' };
  }

  const slot = payload.slot ? (String(payload.slot) as EquipmentSlot) : undefined;
  const itemId = payload.itemId ? String(payload.itemId) : undefined;
  ch.equipment = ch.equipment || { mainHand: null, offHand: null, head: null, body: null, boots: null, relic: null };
  ch.inventory = ch.inventory || [];

  if (subAction === 'choose_starter') {
    const kitKey = String(payload.kit || 'swordsman');
    const built = buildStarterEquipment(
      kitKey,
      ch.id,
      payload.customCategory === 'ranged' ? 'ranged' : 'melee',
      payload.customWeaponId ? String(payload.customWeaponId) : undefined,
    );
    ch.equipment = built.equipment;
    ch.starterEquipmentChosen = true;
    logPlayerHistory(
      ctx.state,
      ch.id,
      'equipment',
      kitKey === 'custom'
        ? `Selected custom starter weapon: ${built.label} with fitted armor`
        : `Selected ${kitKey} starter equipment`,
    );
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
      category: 'gear',
      actor: ch.name,
      summary:
        kitKey === 'custom'
          ? `${ch.name} claimed custom starter gear (${built.label}).`
          : `${ch.name} claimed the ${kitKey} starter kit.`,
    });
  } else if (subAction === 'unequip' && slot && ch.equipment[slot]) {
    const old = ch.equipment[slot]!;
    ch.equipment[slot] = null;
    ch.inventory.push({
      ...(typeof old === 'object' ? old : { name: String(old), slot, type: slot === 'mainHand' ? 'weapon' : slot === 'relic' ? 'relic' : 'armor' }),
      id: typeof old === 'object' && old.id ? old.id : `inv-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      category: old.type === 'weapon' ? 'weapon' : old.type === 'armor' ? 'armor' : 'relic',
      qty: 1,
    });
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
      category: 'gear',
      actor: ch.name,
      summary: `${ch.name} unequipped "${typeof old === 'object' ? old.name : String(old)}" (${slot}).`,
    });
  } else if (subAction === 'equip' && itemId) {
    const idx = ch.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return { status: 404, error: 'Item not in inventory.' };
    const item = ch.inventory[idx];
    const targetSlot = (slot || item.slot || (item.category === 'weapon' ? 'mainHand' : item.category === 'armor' ? 'body' : 'relic')) as EquipmentSlot;
    if (ch.equipment[targetSlot]) {
      const prev = ch.equipment[targetSlot]!;
      ch.inventory.push({
        ...(typeof prev === 'object' ? prev : { name: String(prev), slot: targetSlot, type: targetSlot === 'mainHand' ? 'weapon' : targetSlot === 'relic' ? 'relic' : 'armor' }),
        id: typeof prev === 'object' && prev.id ? prev.id : `inv-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
        category: prev.type || 'relic',
        qty: 1,
      });
    }
    const equippedItem: EquipmentItem = {
      id: item.id,
      name: item.name,
      slot: targetSlot,
      type: item.category === 'weapon' ? 'weapon' : item.category === 'armor' ? 'armor' : 'relic',
      attackBonus: Number(item.attackBonus || 0),
      damageDice: item.damageDice || (item.category === 'weapon' ? '1d8' : ''),
      damageType: item.damageType || 'Physical',
      rangeSpaces: Number(item.rangeSpaces || (item.category === 'weapon' ? 2 : 0)),
      ...(item.attackArea ? { attackArea: item.attackArea } : {}),
      ...(item.attackAreaModifier !== undefined ? { attackAreaModifier: clampAttackAreaModifier(item.attackAreaModifier) } : {}),
      ...(item.healFormula ? { healFormula: item.healFormula } : {}),
      ...(item.effectSpec ? { effectSpec: item.effectSpec } : {}),
      drBonus: Number(item.drBonus || 0),
      acBonus: Number(item.acBonus || 0),
      ...(item.tier ? { tier: item.tier } : {}),
      ...(item.enchantLevel ? { enchantLevel: item.enchantLevel } : {}),
      ...(item.artUrl ? { artUrl: item.artUrl } : {}),
      ...(item.notes ? { notes: item.notes } : {}),
    };
    ch.equipment[targetSlot] = equippedItem;
    if (item.qty > 1) item.qty -= 1;
    else ch.inventory.splice(idx, 1);
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
      category: 'gear',
      actor: ch.name,
      summary: `${ch.name} equipped "${equippedItem.name}" in ${targetSlot}.`,
    });
  } else if (subAction === 'update_area') {
    const targetSlot = (slot || 'mainHand') as EquipmentSlot;
    const eq = ch.equipment[targetSlot];
    if (!eq) return { status: 404, error: `No item equipped in ${targetSlot}.` };
    if (payload.attackArea !== undefined && PLAYER_ATTACK_AREAS.includes(String(payload.attackArea) as AttackArea)) {
      eq.attackArea = String(payload.attackArea) as AttackArea;
    }
    if (payload.attackAreaModifier !== undefined) {
      eq.attackAreaModifier = clampAttackAreaModifier(payload.attackAreaModifier);
    }
    if (payload.healFormula !== undefined) {
      eq.healFormula = typeof payload.healFormula === 'string' && payload.healFormula.trim() ? payload.healFormula.trim().slice(0, 24) : undefined;
    }
    if (payload.effectSpec !== undefined) {
      const rawEff = payload.effectSpec && typeof payload.effectSpec === 'object' ? (payload.effectSpec as UnitEffectSpec) : null;
      eq.effectSpec = rawEff && rawEff.kind && UNIT_EFFECT_META[rawEff.kind as UnitEffectKind]
        ? {
            kind: rawEff.kind as UnitEffectKind,
            potency: Math.max(1, Math.min(50, Math.round(Number(rawEff.potency) || 2))),
            duration: Math.max(1, Math.min(10, Math.round(Number(rawEff.duration) || 2))),
            target: rawEff.target === 'self' || rawEff.target === 'enemy' || rawEff.target === 'all_allies' ? rawEff.target : undefined,
          }
        : null;
    }
  }

  recalculateCharacterAcAndDr(ctx.state, ch);
  syncCharacterDerived(ctx, ch.id);
  commitState(ctx);
  return { ok: true, character: ch };
}

export function inventoryAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult {
  const { ch, error } = resolveAuthorizedCharacter(
    ctx,
    payload.characterId ? String(payload.characterId) : null,
    'modify inventory',
  );
  if (error || !ch) return error!;
  ch.inventory = ch.inventory || [];

  const subAction = String(payload.subAction || '');
  const itemId = payload.itemId ? String(payload.itemId) : undefined;
  const item = (payload.item && typeof payload.item === 'object' ? payload.item : undefined) as Record<string, unknown> | undefined;

  if (subAction === 'add' && item?.name) {
    ch.inventory.push(
      createInventoryItem({
        name: String(item.name).slice(0, 60),
        category: String(item.category || 'relic'),
        qty: Math.max(1, Number(item.qty || 1)),
        healHp: Number(item.healHp || 0),
        healMp: Number(item.healMp || 0),
        ...(Number(item.grantXp || 0) > 0 ? { grantXp: Math.max(0, Number(item.grantXp)) } : {}),
        slot: (item.slot ? String(item.slot) : undefined) as EquipmentSlot | '' | undefined,
        attackBonus: Number(item.attackBonus || 0),
        damageDice: String(item.damageDice || ''),
        damageType: String(item.damageType || 'Physical'),
        rangeSpaces: Number(item.rangeSpaces || 2),
        drBonus: Number(item.drBonus || 0),
        acBonus: Number(item.acBonus || 0),
        notes: String(item.notes || ''),
      }),
    );
  } else if (subAction === 'adjust_qty' && itemId) {
    const found = ch.inventory.find((i) => i.id === itemId);
    if (found) {
      found.qty = Math.max(0, found.qty + Number(payload.delta || 0));
      if (found.qty <= 0) ch.inventory = ch.inventory.filter((i) => i.id !== itemId);
    }
  } else if (subAction === 'use_consumable' && itemId) {
    const found = ch.inventory.find((i) => i.id === itemId);
    if (!found) return { status: 404, error: 'Item not found.' };
    const isDm = ctx.role === 'dm';
    if (!isDm && Number(ch.hp ?? 0) <= 0) {
      return { status: 400, error: 'You have fallen (0 HP) and cannot use items until healed.' };
    }
    const activeCombatBeatId = ctx.state.combat?.activeBeatId;
    const activeCombatBeat = activeCombatBeatId
      ? (ctx.state.storyBeats || []).find(
          (b) =>
            b.id === activeCombatBeatId &&
            isCombatBeat(b) &&
            b.status !== 'resolved' &&
            b.status !== 'failed' &&
            (b.arena?.tokens || []).some((t) => t.id === ch.id) &&
            (b.arena?.tokens || []).some(
              (t) => t.type === 'monster' && Number(ctx.state.monsters.find((m) => m.id === t.id)?.hp ?? 0) > 0,
            ),
        )
      : undefined;
    const playerBeatTok = activeCombatBeat?.arena?.tokens?.find((t) => t.id === ch.id);
    const combatants = ctx.state.combat?.combatants || [];
    const isPlayerInCombatants = combatants.some((c) => c.id === ch.id);
    if (!isDm && activeCombatBeat && playerBeatTok && isPlayerInCombatants) {
      const activeComb = combatants[ctx.state.combat?.turnIndex ?? 0];
      if (activeComb && activeComb.id !== ch.id) {
        return {
          status: 400,
          error: `It is currently ${activeComb.name}'s turn! Wait for your turn to use a consumable.`,
        };
      }
      if (playerBeatTok.hasUsedConsumableThisTurn) {
        return {
          status: 400,
          error: 'You have already used a consumable this turn! Wait until your next turn.',
        };
      }
    }
    const pMods = computePassiveModifiers(ch);
    const resolved = resolveConsumableEffects(found);
    const baseHp = resolved.healHp;
    const baseMp = resolved.healMp;
    const xpGain = resolved.grantXp;
    const hpGain = baseHp > 0 ? baseHp + pMods.consumableBonusHp + pMods.healingReceivedBonus : 0;
    const mpGain = baseMp > 0 ? baseMp + pMods.consumableBonusMp : 0;
    ch.hp = Math.min(ch.maxHp, ch.hp + hpGain);
    ch.mp = Math.min(ch.maxMp, ch.mp + mpGain);
    if (xpGain > 0) {
      grantXpToCharacter(ctx.state, ch, xpGain);
    }
    if (found.effectSpec) {
      applyUnitEffect(ch, found.effectSpec, found.name);
      recalculateCharacterAcAndDr(ctx.state, ch);
    }
    found.qty -= 1;
    if (found.qty <= 0) ch.inventory = ch.inventory.filter((i) => i.id !== itemId);
    if (playerBeatTok) playerBeatTok.hasUsedConsumableThisTurn = true;
    syncCharacterDerived(ctx, ch.id);
    if (activeCombatBeat && playerBeatTok && (hpGain > 0 || mpGain > 0 || found.effectSpec)) {
      const unitPopups: ArenaFxUnitPopup[] = [];
      if (hpGain > 0) {
        unitPopups.push({ x: playerBeatTok.x, y: playerBeatTok.y, tokenId: ch.id, badge: 'HEAL', value: `+${hpGain} HP`, tone: 'heal' });
      }
      if (mpGain > 0) {
        unitPopups.push({ x: playerBeatTok.x, y: playerBeatTok.y, tokenId: ch.id, badge: 'MANA', value: `+${mpGain} MP`, tone: 'mp' });
      }
      if (unitPopups.length === 0 && found.effectSpec) {
        unitPopups.push({ x: playerBeatTok.x, y: playerBeatTok.y, tokenId: ch.id, badge: found.name.toUpperCase(), tone: 'ward' });
      }
      pushArenaFx(ctx.state, {
        beatId: activeCombatBeat.id,
        kind: hpGain > 0 ? 'heal' : 'buff',
        attackerId: ch.id,
        targetId: ch.id,
        from: { x: playerBeatTok.x, y: playerBeatTok.y },
        to: { x: playerBeatTok.x, y: playerBeatTok.y },
        ...(hpGain > 0 ? { heal: hpGain } : {}),
        unitPopups,
      });
    }
    const consumableSummary = `${ch.name} used ${found.name}${hpGain ? ` (+${hpGain} HP)` : ''}${mpGain ? ` (+${mpGain} MP)` : ''}${xpGain ? ` (+${xpGain} XP)` : ''}.`;
    recordChronicleEvent(ctx.state, {
      beatId: activeCombatBeat?.id,
      beatTitle: activeCombatBeat?.title,
      floor: activeCombatBeat?.floor ?? Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
      category: 'gear',
      actor: ch.name,
      summary: consumableSummary,
    });
    ctx.state.combatLog.unshift({
      id: `cblog-${Date.now()}`,
      timestamp: new Date().toISOString(),
      attacker: ch.name,
      target: ch.name,
      rawDamage: 0,
      finalDamage: 0,
      damageType: 'Item',
      remainingHp: ch.hp,
      summary: consumableSummary,
    });
  } else if (subAction === 'trade' && itemId) {
    const found = ch.inventory.find((i) => i.id === itemId);
    if (!found) return { status: 404, error: 'Item not found in your inventory.' };
    const toChar = ctx.state.characters[String(payload.targetCharacterId || '')];
    if (!toChar) return { status: 404, error: 'Recipient player not found.' };
    if (toChar.id === ch.id) return { status: 400, error: 'Cannot trade an item to yourself.' };
    const qty = Math.max(1, Math.min(Number(found.qty || 1), Math.trunc(Number(payload.qty || 1))));
    found.qty = Number(found.qty || 1) - qty;
    if (found.qty <= 0) ch.inventory = ch.inventory.filter((i) => i.id !== itemId);
    toChar.inventory = toChar.inventory || [];
    const existingTarget = toChar.inventory.find((i) => i.name === found.name && i.category === found.category);
    if (existingTarget) {
      existingTarget.qty = Number(existingTarget.qty || 1) + qty;
    } else {
      toChar.inventory.push({
        ...found,
        id: `inv-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
        qty,
      });
    }
    logPlayerHistory(ctx.state, ch.id, 'trade', `Traded ${qty}× ${found.name} to ${toChar.name}`);
    logPlayerHistory(ctx.state, toChar.id, 'trade', `Received ${qty}× ${found.name} from ${ch.name}`);
    recordChronicleEvent(ctx.state, {
      floor: Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
      category: 'loot',
      actor: ch.name,
      target: toChar.name,
      summary: `${ch.name} traded ${qty}× "${found.name}" to ${toChar.name}.`,
    });
    pushSystemToast(ctx, {
      title: 'ITEM TRADED!',
      message: `${ch.name} traded ${qty}× ${found.name} to ${toChar.name}!`,
      category: 'loot',
      target: toChar.id,
    });
  } else if (subAction === 'remove' && itemId) {
    const removed = ch.inventory.find((i) => i.id === itemId);
    ch.inventory = ch.inventory.filter((i) => i.id !== itemId);
    if (removed) {
      recordChronicleEvent(ctx.state, {
        floor: Math.max(1, Number(ch.currentFloor) || getPartyFloor(ctx.state)),
        category: 'gear',
        actor: ch.name,
        summary: `${ch.name} discarded "${removed.name}" (×${removed.qty}).`,
      });
    }
  }

  commitState(ctx);
  return { ok: true, character: ch };
}
