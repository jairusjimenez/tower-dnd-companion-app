import React, { useEffect, useState } from 'react';
import {
  computeCharacterMoveSpaces,
  computePassiveModifiers,
  computeStatModifier,
  formatActiveUnitEffect,
  getPartyFloor,
  isCombatBeat,
  isPartyInCombat,
  isStatsAndEquipmentLocked,
  type Character,
  type RollLogEntry,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { SegmentedBar } from '../common/SegmentedBar';
import {
  COMBAT_STAT_THEMES,
  PassiveSigilSvg,
  StatSigilSvg,
  getPassiveTierTheme,
  getStatTheme,
} from '../common/StatIcons';
import {
  BoltIcon,
  BootIcon,
  MoonIcon,
  PawIcon,
  ShieldIcon,
  SkullIcon,
  TentIcon,
} from '../Icons';
import { StatInspectorModal, type InspectedStatTarget } from '../modals/StatInspectorModal';
import { JobPickerModal } from '../modals/JobPickerModal';
import { SystemAlertModal, type SystemAlertPayload } from '../modals/SystemAlertModal';
import { playLevelUpSfx } from '../../utils/chestAudio';
import { PlayerPetsSubTab } from './PlayerPetsSubTab';
import { PlayerJobSubTab } from './PlayerJobSubTab';

type StatsSubTab = 'attributes' | 'job' | 'passives' | 'pets' | 'history';

type InspectKey =
  | { kind: 'attribute'; key: string }
  | { kind: 'combat'; key: 'AC' | 'DR' | 'MOVE' }
  | { kind: 'passive'; id: string }
  | null;

const STAT_HINT_COPY: Record<string, { title: string; summary: string }> = {
  STR: {
    title: 'Strength (STR)',
    summary: 'Scales Melee weapon Hit Roll & Damage, physical power checks, and Parry reaction rolls (STR + PER).',
  },
  AGI: {
    title: 'Agility (AGI)',
    summary: 'Boosts Initiative order, Dodge reaction rolls, Counter-Attack damage & Bleed chance, and +1 Move Space per +4 AGI above 10.',
  },
  VIT: {
    title: 'Vitality (VIT)',
    summary: 'Increases Max HP (+2 HP per point), physical resilience checks, and Block damage mitigation (up to 95%).',
  },
  INT: {
    title: 'Intelligence (INT)',
    summary: 'Increases Max MP (+1 MP per point), Spell Hit Roll & Damage, and arcane knowledge checks.',
  },
  PER: {
    title: 'Perception (PER)',
    summary: 'Scales Ranged weapon Hit Roll & Damage (bows/crossbows), Observe weak-spot discovery, and Parry rolls (STR + PER).',
  },
  LUCK: {
    title: 'Luck (LUCK)',
    summary: 'Influences fortune checks, critical edge, Spell Resonance rolls, and rare encounter or loot rolls.',
  },
};

const COMBAT_BENTO_HINTS: Record<'AC' | 'DR' | 'MOVE', { title: string; summary: string }> = {
  AC: {
    title: 'Armor Class (AC)',
    summary: 'Target roll enemies must beat to hit you. Scales from Base AC + equipped armor/shields + passives + active buffs.',
  },
  DR: {
    title: 'Damage Reduction (DR)',
    summary: 'Flat damage subtracted from every incoming hit (minimum 1 dmg taken unless evaded or blocked). Scales from armor, passives, and breakthroughs.',
  },
  MOVE: {
    title: 'Movement Speed (MOVE)',
    summary: 'Grid spaces you can travel per turn around obstacles. Base 3 Sp + AGI (+1 per +4 AGI above 10) + Floor scaling + passives.',
  },
};

function tierClass(t: string): string {
  return `tag-tier-${String(t || 'Normal').toLowerCase().replace(/\s+/g, '-')}`;
}

export function PlayerStatsTab({
  ch,
  onOpenBeat,
  onOpenBeatMap,
}: {
  ch: Character;
  onOpenBeat: (beatId: string) => void;
  onOpenBeatMap: (beatId: string) => void;
}) {
  const {
    state,
    sendAction,
    pushLocalToast,
    setGachaModalOpen,
    setGachaSpinData,
    setActivePromptModal,
    setUnsavedDraft,
  } = useVtt();

  const [subTab, setSubTab] = useState<StatsSubTab>('attributes');
  const [jobPickerMode, setJobPickerMode] = useState<'starter' | 'advance' | 'job_change' | null>(null);
  const [levelUpAlert, setLevelUpAlert] = useState<SystemAlertPayload | null>(null);
  const [showFormula, setShowFormula] = useState(false);
  const [inspectKey, setInspectKey] = useState<InspectKey>(null);
  const [notesDraft, setNotesDraft] = useState(ch.notes || '');
  const [notesDirty, setNotesDirty] = useState(false);

  useEffect(() => {
    if (!notesDirty) {
      setNotesDraft(ch.notes || '');
    }
  }, [ch.notes, notesDirty]);

  useEffect(() => {
    setUnsavedDraft('player-notes', notesDirty);
    return () => setUnsavedDraft('player-notes', false);
  }, [notesDirty, setUnsavedDraft]);

  if (!state) return null;

  const xpNext = ch.xpToNext || ch.level * 100;
  const unspentPts = Number(ch.unspentStatPoints || 0);
  const canLevelUp = (ch.xp || 0) >= xpNext;
  const milestones = state.mechanics?.statMilestones || [];
  const isBuildLocked = isStatsAndEquipmentLocked(state);
  const passiveTickets = Number(ch.passiveTickets || 0);
  const hasPendingDraw = Boolean(ch.pendingPassiveDraw);
  const ownedPassives = ch.passives || [];

  const pMods = computePassiveModifiers(ch);
  const agiScore = ch.stats?.AGI ?? ch.stats?.DEX ?? 10;
  const partyFloor = state ? getPartyFloor(state) : 1;
  const moveInfo = computeCharacterMoveSpaces({
    agi: agiScore,
    floor: partyFloor,
    passiveSpeedBonus: pMods.bonusSpeedSpaces,
  });

  const passiveTotals = new Map<string, { val: number; unit: string }>();
  const addTotal = (label: string, val: number, unit = '') => {
    if (!val) return;
    passiveTotals.set(label, { val, unit });
  };
  addTotal('Max HP', pMods.bonusHp);
  addTotal('Max MP', pMods.bonusMp);
  addTotal('Armor Class', pMods.bonusAc);
  addTotal('Damage Reduction', pMods.bonusDr);
  addTotal('Movement', pMods.bonusSpeedSpaces, ' Spaces');
  addTotal('Initiative', pMods.bonusInitiative);
  addTotal('Attack Hit', pMods.bonusAttackHit);
  addTotal('Melee Hit', pMods.bonusMeleeHit);
  addTotal('Ranged Hit', pMods.bonusRangedHit);
  addTotal('Spell Hit', pMods.bonusSpellHit);
  addTotal('Weapon Damage', pMods.bonusWeaponDamage);
  addTotal('Melee Damage', pMods.bonusMeleeDamage);
  addTotal('Ranged Damage', pMods.bonusRangedDamage);
  addTotal('Spell Power', pMods.bonusSpellPower);
  addTotal('Elemental Spell Dmg', pMods.bonusElementalSpellDamage);
  addTotal('Crit Damage', pMods.bonusCritDamage);
  addTotal('Ignore Enemy DR', pMods.ignoreEnemyDr);
  addTotal('Ranged Range', pMods.bonusRangedRangeSpaces, ' Spaces');
  addTotal('Spell Range', pMods.bonusSpellRangeSpaces, ' Spaces');
  addTotal('HP Regen / Turn', pMods.hpRegenPerTurn);
  addTotal('MP Regen / Turn', pMods.mpRegenPerTurn);
  addTotal('Rest Spot HP', pMods.restSpotBonusHp);
  addTotal('Rest Spot MP', pMods.restSpotBonusMp);
  addTotal('Consumable HP', pMods.consumableBonusHp);
  addTotal('Consumable MP', pMods.consumableBonusMp);
  addTotal('Healing Received', pMods.healingReceivedBonus);
  addTotal('Bonus Gold', pMods.bonusGoldPct, '%');
  addTotal('Parry Roll', pMods.bonusParryRoll);
  addTotal('Counter Damage', pMods.bonusCounterDamage);
  addTotal('Evasion', pMods.evasionPct, '%');
  addTotal('Spell MP Discount', pMods.spellMpDiscount);

  const specialEffects = new Map<string, { text: string; count: number; multPct: number }>();
  const addSpecial = (text: string) => {
    if (!text) return;
    specialEffects.set(text, { text, count: 1, multPct: 100 });
  };
  if (pMods.critThreshold !== null) addSpecial(`Crit on ${pMods.critThreshold}-20`);
  if (pMods.critMultiplier !== null) addSpecial(`Crit ×${pMods.critMultiplier}`);
  if (pMods.ignoreAllEnemyDr) addSpecial('Ignore All Enemy DR');
  if (pMods.actFirstInInitiative) addSpecial('Act First in Initiative');
  if (pMods.allAttributesInCombat > 0) addSpecial(`+${pMods.allAttributesInCombat} All Stat Mods in Combat`);
  if (pMods.zeroCostAllSpells) addSpecial('All Spells Cost 0 MP');
  else if (pMods.zeroCostFirstSpell) addSpecial('First Spell Costs 0 MP');
  if (pMods.revivePerCombatPct > 0) addSpecial(`Revive ${pMods.revivePerCombatPct}% HP${pMods.reviveMpAlso ? ' & MP' : ''} (1/combat)`);
  if (pMods.surviveFatalPerCombat) addSpecial('Survive Lethal Hit at 1 HP (1/combat)');
  if (pMods.undyingLegendPerCombat) addSpecial('1 HP Floor for 1 Round (1/combat)');
  if (pMods.damageBonusVsLowLevel > 0) addSpecial(`+${pMods.damageBonusVsLowLevel} Dmg vs Lv 1-10`);
  if (pMods.damageBonusVsBossPct > 0) addSpecial(`+${pMods.damageBonusVsBossPct}% Dmg vs Boss/Elite`);
  if (pMods.aoeAllEnemiesWithin4Spaces) addSpecial('Spells Hit All Foes Within 4 Spaces');
  if (pMods.hitAdditionalNearbyFoe) addSpecial('Weapon Strike Hits +1 Nearby Foe');
  for (const note of pMods.specialNotes) addSpecial(note);

  const tierOrder = ['Normal', 'Advanced', 'Rare', 'Super Rare', 'Super Super Rare', 'Legendary', 'Mythic'];
  const tierCounts: Record<string, number> = {};
  for (const p of ownedPassives) {
    const t = p.tier || 'Normal';
    tierCounts[t] = (tierCounts[t] || 0) + Number(p.stacks || 1);
  }

  const odds = state.passiveGacha?.odds || {
    Normal: 55,
    Advanced: 22,
    Rare: 12,
    'Super Rare': 6,
    'Super Super Rare': 3,
    Legendary: 1.5,
    Mythic: 0.5,
  };
  const pool = state.passiveGacha?.pool || [];
  const poolCounts = pool.reduce<Record<string, number>>((acc, p) => {
    acc[p.tier] = (acc[p.tier] || 0) + 1;
    return acc;
  }, {});

  const activeBeat =
    (state.storyBeats || []).slice().reverse().find((b) => b.presented && b.status === 'active')
    || (state.storyBeats || []).slice().reverse().find((b) => b.presented);

  const unansweredPrompts = (activeBeat?.prompts || []).filter((pr) => {
    const isForMe = pr.target === 'all' || pr.target === ch.id;
    const answered = (pr.answers || []).some((a) => a.characterId === ch.id);
    return isForMe && !answered;
  });

  const feedItems = [
    ...(state.systemMessages || []).slice(0, 8).map((m) => ({
      id: m.id,
      ts: m.timestamp,
      kind: 'sys' as const,
      text: `[${m.title}] ${m.message}`,
    })),
    ...(state.combatLog || []).slice(0, 10).map((c) => ({
      id: c.id,
      ts: c.timestamp,
      kind: 'combat' as const,
      text: c.summary,
    })),
  ]
    .sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime())
    .slice(0, 14);

  const handleDrawPassive = async () => {
    if (ch.pendingPassiveDraw) {
      setGachaSpinData({ ...ch.pendingPassiveDraw, skipSpin: true });
      setGachaModalOpen(true);
      return;
    }
    const res = await sendAction<Record<string, unknown>>('roll_passive_gacha', { characterId: ch.id });
    if (res?.skill) {
      setGachaSpinData(res);
      setGachaModalOpen(true);
    }
  };

  const handleRollStatCheck = async (statKey: string, mod: number) => {
    const floorNum = Math.max(1, Number(ch.currentFloor || state.map?.currentFloor || 1));
    const dc = 10 + Math.floor(floorNum * 1.2);
    const res = await sendAction<{ roll?: RollLogEntry }>('roll_dice', {
      count: 1,
      sides: 20,
      modifier: mod,
      dc,
      label: `${statKey} Check (DC ${dc})`,
      rollerName: ch.name,
    });
    if (res?.roll) {
      pushLocalToast({
        title: `${statKey} CHECK`,
        message: `Rolled ${res.roll.total} vs DC ${dc} (${res.roll.passed ? 'SUCCESS' : 'FAILED'})`,
        category: res.roll.passed ? 'loot' : 'warning',
      });
    }
  };

  const handleAdjustStat = (statKey: string, delta: 1 | -1) => {
    void sendAction('allocate_stat', { characterId: ch.id, statKey, amount: delta });
  };

  let inspectedTarget: InspectedStatTarget | null = null;
  if (inspectKey?.kind === 'combat') {
    const k = inspectKey.key;
    inspectedTarget = {
      kind: 'combat',
      stat: k,
      title: COMBAT_BENTO_HINTS[k].title,
      valueText: k === 'AC' ? `${ch.ac} AC` : k === 'DR' ? `${ch.dr} DR` : `${moveInfo.total} Spaces`,
      summary: COMBAT_BENTO_HINTS[k].summary,
      breakdown:
        k === 'MOVE'
          ? `Base ${moveInfo.base} + AGI +${moveInfo.agiBonus} + ${partyFloor}F +${moveInfo.floorBonus}${pMods.bonusSpeedSpaces > 0 ? ` + Passives +${pMods.bonusSpeedSpaces}` : ''} = ${moveInfo.total} Spaces`
          : null,
    };
  } else if (inspectKey?.kind === 'attribute') {
    const stDef = (state.mechanics?.stats || []).find((s) => s.key === inspectKey.key);
    if (stDef) {
      const score = Number(ch.stats?.[stDef.key] ?? stDef.defaultValue ?? 10);
      const mod = computeStatModifier(score, state.mechanics, ch);
      const statMilestones = milestones
        .filter((m) => m.statKey === stDef.key)
        .sort((a, b) => Number(a.threshold || 0) - Number(b.threshold || 0));
      const hintMeta = STAT_HINT_COPY[stDef.key] || {
        title: `${stDef.name || stDef.key} (${stDef.key})`,
        summary: `Governs ${stDef.name || stDef.key} checks and scaling formulas.`,
      };
      const derivedNote =
        stDef.key === 'VIT'
          ? `Currently grants +${score * 2} Max HP from VIT.`
          : stDef.key === 'INT'
            ? `Currently grants +${score} Max MP from INT.`
            : stDef.key === 'AGI'
              ? `Currently grants +${moveInfo.agiBonus} Move Space${moveInfo.agiBonus === 1 ? '' : 's'} from AGI.`
              : null;
      inspectedTarget = {
        kind: 'attribute',
        statKey: stDef.key,
        title: hintMeta.title,
        summary: hintMeta.summary,
        score,
        mod,
        derivedNote,
        milestones: statMilestones,
        canAllocate: !isBuildLocked && unspentPts > 0,
        canRefund: !isBuildLocked && !(Boolean(ch.statsConfirmed) && unspentPts === 0) && score > 1,
      };
    }
  } else if (inspectKey?.kind === 'passive') {
    const p = ownedPassives.find((x) => x.id === inspectKey.id);
    if (p) {
      inspectedTarget = {
        kind: 'passive',
        id: p.id,
        name: p.name,
        tier: p.tier || 'Normal',
        description: p.description || 'Tower Passive Resonance.',
        stacks: Number(p.stacks || 1),
        multiplierPct: Number(p.multiplierPct || 100),
      };
    }
  }

  const hpPct = Math.max(0, Math.min(100, (ch.hp / (ch.maxHp || 1)) * 100));
  const mpPct = ch.maxMp ? Math.max(0, Math.min(100, (ch.mp / ch.maxMp) * 100)) : 0;
  const xpPct = Math.max(0, Math.min(100, ((ch.xp || 0) / xpNext) * 100));
  const activeEffects = ch.activeEffects || [];
  const inCombat = isPartyInCombat(state);
  const isSessionLive = state.session?.status === 'active';
  const restDisabled = !isSessionLive || inCombat;
  const restTitle = !isSessionLive
    ? 'Session is paused — ask your DM to start the session.'
    : inCombat
      ? 'Cannot rest while combat is active!'
      : 'Take a rest between encounters';

  return (
    <div className="pstats-shell">
      {/* VITALS CARD */}
      <section className="pstatus-vitals-card rpg-vitals-card" aria-label="Character Vitals">
        <div className="pstatus-vital-row">
          <div className="pstatus-vital-top">
            <span className="pstatus-vital-label is-hp">
              HP
              {ch.hp <= 0 && (
                <span className="tag tag-crimson" style={{ marginLeft: '6px', fontSize: '0.65rem' }}>
                  <SkullIcon size={13} />
                  <span>FALLEN</span>
                </span>
              )}
            </span>
            <strong id="p-hp-readout" className="pstatus-vital-val">
              {ch.hp} / {ch.maxHp}
              {ch.tempHp ? ` (+${ch.tempHp} Temp)` : ''}
            </strong>
          </div>
          <SegmentedBar
            pct={hpPct}
            maxValue={ch.maxHp}
            kind="hp"
            trackClassName="progress pstatus-progress"
            fillKind="hp"
            fillId="p-hp-fill"
            critical={hpPct > 0 && hpPct <= 20}
          />
        </div>

        <div className="pstatus-vital-row">
          <div className="pstatus-vital-top">
            <span id="p-mp-name" className="pstatus-vital-label is-mp">
              {state.mechanics?.resourceName || 'MP'}
            </span>
            <strong id="p-mp-readout" className="pstatus-vital-val">
              {ch.mp} / {ch.maxMp}
            </strong>
          </div>
          <SegmentedBar
            pct={mpPct}
            maxValue={ch.maxMp}
            kind="mp"
            trackClassName="progress pstatus-progress"
            fillKind="mp"
            fillId="p-mp-fill"
          />
        </div>

        <div className="pstatus-vital-row">
          <div className="pstatus-vital-top">
            <span className="pstatus-vital-label is-xp">EXP</span>
            <strong id="p-xp-readout" className="pstatus-vital-val">
              {ch.xp || 0} / {xpNext} XP
            </strong>
          </div>
          <div className="pstatus-xp-bar-row">
            <SegmentedBar
              pct={xpPct}
              maxValue={xpNext}
              kind="xp"
              trackClassName="progress pstatus-progress"
              trackStyle={{ flex: 1 }}
              fillKind="xp"
              fillId="p-xp-fill"
            />
            <button
              type="button"
              id="btn-p-level-up"
              className={`btn btn-xs btn-gold pstatus-lvlup-btn${canLevelUp ? ' rpg-callout-pulse-gold' : ''}`}
              disabled={!canLevelUp}
              title={
                canLevelUp
                  ? 'XP bar full — click to Level Up!'
                  : `Need ${xpNext} XP to level up (${ch.xp || 0}/${xpNext})`
              }
              onClick={async () => {
                const prevLv = ch.level;
                const res = await sendAction<{ outcome?: { level: number } }>('level_up', { characterId: ch.id });
                if (res?.outcome) {
                  playLevelUpSfx();
                  setLevelUpAlert({
                    kicker: '[SYSTEM • LEVEL UP!]',
                    title: `Level ${res.outcome.level}`,
                    subtitle: `${ch.name} ascended from Lv ${prevLv} → Lv ${res.outcome.level}.`,
                    tone: 'gold',
                    badges: [
                      { label: '+2 Stat Points', tone: 'cyan' },
                      { label: '+1 Passive Skill Ticket', tone: 'purple' },
                    ],
                    note: 'Allocate your new Stat Points in Attributes or draw a Passive Skill in the Passives tab.',
                  });
                }
              }}
            >
              Level Up
            </button>
          </div>
        </div>

        {activeEffects.length > 0 && (
          <div id="p-stats-active-effects" className="btn-row mt-xs" style={{ flexWrap: 'wrap', gap: '4px' }}>
            {activeEffects.slice(0, 4).map((eff) => (
              <span
                key={eff.id}
                className={`tag ${eff.category === 'buff' ? 'tag-green' : 'tag-crimson'}`}
                title={`${formatActiveUnitEffect(eff)} (from ${eff.sourceName || 'Effect'})`}
              >
                {formatActiveUnitEffect(eff)}
              </span>
            ))}
            {activeEffects.length > 4 && (
              <span
                className="tag tag-outline"
                title={activeEffects.slice(4).map((e) => formatActiveUnitEffect(e)).join(' • ')}
              >
                +{activeEffects.length - 4} more
              </span>
            )}
          </div>
        )}

        <div className="btn-row mt-xs" style={{ gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-p-short-rest"
            className="btn btn-xs btn-outline"
            disabled={restDisabled}
            title={restTitle}
            onClick={() => sendAction('rest_action', { subAction: 'short_rest', characterId: ch.id })}
          >
            <MoonIcon size={15} />
            <span>Short Rest</span>
          </button>
          <button
            type="button"
            id="btn-p-long-rest"
            className="btn btn-xs btn-cyan"
            disabled={restDisabled}
            title={restTitle}
            onClick={() => sendAction('rest_action', { subAction: 'long_rest', characterId: ch.id })}
          >
            <TentIcon size={15} />
            <span>Long Rest</span>
          </button>
        </div>
      </section>

      {/* SHADED 3-COLUMN COMBAT STAT BENTO (AC, DR, MOVE) */}
      <section className="pcombat-stat-bento" aria-label="Combat Stats">
        {(
          [
            {
              key: 'AC' as const,
              id: 'p-ac-val',
              value: `${ch.ac}`,
              sub: 'Hit Defense',
            },
            {
              key: 'DR' as const,
              id: 'p-dr-val',
              value: `${ch.dr}`,
              sub: 'Dmg Reduced',
            },
            {
              key: 'MOVE' as const,
              id: 'p-speed-val',
              value: `${moveInfo.total} Sp`,
              sub: `Base ${moveInfo.base}${moveInfo.agiBonus > 0 ? ` • +${moveInfo.agiBonus} AGI` : ''}`,
            },
          ] as const
        ).map((tile) => {
          const theme = COMBAT_STAT_THEMES[tile.key];
          return (
            <button
              key={tile.key}
              type="button"
              className="pcombat-bento-tile rpg-bento-tile readonly-allow"
              style={
                {
                  '--bento-color': theme.color,
                  '--bento-glow': theme.glow,
                } as React.CSSProperties
              }
              title={`Tap for ${tile.key} details`}
              onClick={() => setInspectKey({ kind: 'combat', key: tile.key })}
            >
              <div className="pcombat-bento-head">
                {tile.key === 'AC' ? (
                  <ShieldIcon size={17} style={{ color: theme.color }} />
                ) : tile.key === 'DR' ? (
                  <BoltIcon size={17} style={{ color: theme.color }} />
                ) : (
                  <BootIcon size={17} style={{ color: theme.color }} />
                )}
                <span>{tile.key}</span>
              </div>
              <strong id={tile.id} className="pcombat-bento-val" style={{ color: theme.color }}>
                {tile.value}
              </strong>
              <small className="pcombat-bento-sub">{tile.sub}</small>
            </button>
          );
        })}
      </section>

      {/* UNANSWERED DM QUESTION ALERT (ONLY WHEN NEEDED) */}
      {activeBeat && unansweredPrompts.length > 0 && (
        <div className="pstats-prompt-callout">
          <div className="pstats-prompt-text">
            <span className="tag tag-gold">DM QUESTION</span>
            <strong>{unansweredPrompts[0].question}</strong>
          </div>
          <div className="btn-row" style={{ gap: '6px' }}>
            <button
              type="button"
              className="btn btn-xs btn-gold"
              onClick={() => setActivePromptModal({ beatId: activeBeat.id, promptId: unansweredPrompts[0].id })}
            >
              Answer
            </button>
            <button type="button" className="btn btn-xs btn-outline" onClick={() => onOpenBeat(activeBeat.id)}>
              Open Beat
            </button>
          </div>
        </div>
      )}

      {/* UNIFIED SUB-TAB BAR (MATCHES ARCANE GRIMOIRE) */}
      <div className="rpg-spell-tabs pstats-subtabs" role="tablist" aria-label="Character Sheet Sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'attributes'}
          className={`rpg-spell-tab-btn readonly-allow ${subTab === 'attributes' ? 'active' : ''}`}
          onClick={() => setSubTab('attributes')}
        >
          Attributes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'job'}
          className={`rpg-spell-tab-btn readonly-allow ${subTab === 'job' ? 'active' : ''}`}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
          onClick={() => setSubTab('job')}
        >
          <span>Job</span>
          {Boolean(ch.jobState?.pendingJobChangeOffer) && <span className="pstats-seg-dot" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'passives'}
          className={`rpg-spell-tab-btn readonly-allow ${subTab === 'passives' ? 'active' : ''}`}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
          onClick={() => setSubTab('passives')}
        >
          <span>Passives ({ownedPassives.length})</span>
          {(passiveTickets > 0 || hasPendingDraw) && <span className="pstats-seg-dot" aria-hidden="true" />}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'pets'}
          className={`rpg-spell-tab-btn readonly-allow ${subTab === 'pets' ? 'active' : ''}`}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
          onClick={() => setSubTab('pets')}
        >
          <PawIcon size={13} />
          <span>Pets ({(ch.pets || []).length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'history'}
          className={`rpg-spell-tab-btn readonly-allow ${subTab === 'history' ? 'active' : ''}`}
          onClick={() => setSubTab('history')}
        >
          History
        </button>
      </div>

      {/* TAB 1: JEWEL ATTRIBUTE GRID */}
      {subTab === 'attributes' && (
        <section className="pstats-panel">
          <div className="pstats-section-head">
            <div className="pstats-section-title-row">
              <span className="pstats-section-label">ATTRIBUTES</span>
              {(isBuildLocked || unspentPts > 0) && (
                <span id="p-stat-points-pill" className="tag tag-gold">
                  {isBuildLocked ? 'Locked in Combat' : `+${unspentPts} Pts`}
                </span>
              )}
              {!isBuildLocked && Boolean(ch.statsConfirmed) && unspentPts === 0 && (
                <span className="tag tag-green">Confirmed</span>
              )}
            </div>
            <button
              type="button"
              className="pstats-info-btn readonly-allow"
              aria-label="Toggle Stat Formula"
              title="View Stat Modifier Formula"
              onClick={() => setShowFormula((v) => !v)}
            >
              i
            </button>
          </div>

          {showFormula && (
            <div className="pstats-formula-drawer">
              <code id="p-formula-badge" className="formula-pill">
                {state.mechanics?.statFormula || 'floor((SCORE-10)/2)'}
              </code>
            </div>
          )}

          <div id="p-stats-grid" className="rpg-attr-grid">
            {(state.mechanics?.stats || []).map((st) => {
              const score = Number(ch.stats?.[st.key] ?? st.defaultValue ?? 10);
              const mod = computeStatModifier(score, state.mechanics, ch);
              const modStr = mod >= 0 ? `+${mod}` : `${mod}`;
              const theme = getStatTheme(st.key);
              const statMilestones = milestones
                .filter((m) => m.statKey === st.key)
                .sort((a, b) => Number(a.threshold || 0) - Number(b.threshold || 0));
              const unlockedList = statMilestones.filter((m) => score >= Number(m.threshold || 20));
              const nextMs = statMilestones.find((m) => score < Number(m.threshold || 20));
              const msUnlocked = unlockedList.length > 0;
              const latestUnlocked = unlockedList[unlockedList.length - 1];
              const targetThreshold = Number((nextMs || latestUnlocked)?.threshold || 20);
              const msPct = Math.max(0, Math.min(100, (score / targetThreshold) * 100));
              const msLabel = nextMs
                ? `${score}/${nextMs.threshold} ${nextMs.abilityName}`
                : latestUnlocked
                  ? `Awakened: ${latestUnlocked.abilityName}`
                  : '';

              const canRefund = !isBuildLocked && !(Boolean(ch.statsConfirmed) && unspentPts === 0) && score > 1;
              const canAllocate = !isBuildLocked && unspentPts > 0;

              return (
                <div
                  key={st.key}
                  role="button"
                  tabIndex={0}
                  className={`rpg-attr-card readonly-allow ${msUnlocked ? 'is-awakened' : ''}`}
                  style={
                    {
                      '--stat-color': theme.color,
                      '--stat-glow': theme.glow,
                      '--stat-bg': theme.bg,
                    } as React.CSSProperties
                  }
                  title={`Tap to inspect ${st.key} & breakthroughs`}
                  onClick={() => setInspectKey({ kind: 'attribute', key: st.key })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setInspectKey({ kind: 'attribute', key: st.key });
                    }
                  }}
                >
                  <div className="rpg-attr-top">
                    <span className="rpg-attr-key" style={{ color: theme.color }}>
                      {st.key}
                    </span>
                    <span className="rpg-attr-mod" style={{ borderColor: theme.color, color: theme.color }}>
                      {modStr}
                    </span>
                  </div>

                  <div className="rpg-attr-hero">
                    <StatSigilSvg statKey={st.key} size={34} />
                    <strong className="rpg-attr-score">{score}</strong>
                  </div>

                  {msLabel && (
                    <div className="rpg-attr-ms">
                      <div className="rpg-attr-ms-label" title={msLabel}>
                        {msLabel}
                      </div>
                      <div className="pattr-ms-track">
                        <div
                          className={`pattr-ms-fill ${msUnlocked ? 'is-gold' : ''}`}
                          style={{
                            width: `${msPct}%`,
                            ...(msUnlocked ? {} : { background: `linear-gradient(90deg, ${theme.color}, #e2e8f0)` }),
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="rpg-attr-footer" onClick={(e) => e.stopPropagation()}>
                    {canRefund && (
                      <button
                        type="button"
                        className="btn btn-xs btn-outline rpg-attr-step-btn readonly-allow"
                        title="Refund 1 point"
                        onClick={() => handleAdjustStat(st.key, -1)}
                      >
                        −
                      </button>
                    )}
                    {canAllocate && (
                      <button
                        type="button"
                        className="btn btn-xs btn-gold rpg-attr-step-btn readonly-allow"
                        title="Spend 1 point"
                        onClick={() => handleAdjustStat(st.key, 1)}
                      >
                        +
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-xs btn-outline rpg-attr-roll-btn"
                      onClick={() => handleRollStatCheck(st.key, mod)}
                    >
                      d20{modStr}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {!isBuildLocked && unspentPts === 0 && !ch.statsConfirmed && (
            <button
              type="button"
              id="btn-confirm-stats"
              className="btn btn-cyan btn-glow-cyan readonly-allow mt-sm"
              style={{ width: '100%' }}
              onClick={async () => {
                const res = await sendAction('allocate_stat', { characterId: ch.id, subAction: 'confirm' });
                if (res) {
                  pushLocalToast({
                    title: 'STATS CONFIRMED',
                    message: 'Your stat allocation is locked in until your next level up.',
                    category: 'info',
                  });
                }
              }}
            >
              Confirm Stats
            </button>
          )}

          {(ch.skills || []).length > 0 && (
            <details className="sub-details mt-sm">
              <summary>Skills &amp; Proficiencies ({(ch.skills || []).length})</summary>
              <div id="p-skills-list" className="list-stack mt-xs">
                {(ch.skills || []).map((sk, idx) => {
                  const baseScore = Number(ch.stats?.[sk.stat || ''] ?? 10);
                  const mod = computeStatModifier(baseScore, state.mechanics, ch) + Number(sk.bonus || 0);
                  const sign = mod >= 0 ? `+${mod}` : `${mod}`;
                  return (
                    <div key={sk.id || `${sk.name}-${idx}`} className="item-card small">
                      <div className="item-card-top">
                        <strong>
                          {sk.name} {sk.stat ? <span className="muted small">({sk.stat})</span> : null}
                        </strong>
                        <button
                          type="button"
                          className="btn btn-xs btn-cyan"
                          onClick={async () => {
                            const floorNum = Math.max(1, Number(ch.currentFloor || state.map?.currentFloor || 1));
                            const dc = 10 + Math.floor(floorNum * 1.2);
                            const res = await sendAction<{ roll?: RollLogEntry }>('roll_dice', {
                              count: 1,
                              sides: 20,
                              modifier: mod,
                              dc,
                              label: `${sk.name} Check (DC ${dc})`,
                              rollerName: ch.name,
                            });
                            if (res?.roll) {
                              pushLocalToast({
                                title: sk.name.toUpperCase(),
                                message: `Rolled ${res.roll.total} vs DC ${dc} (${res.roll.passed ? 'SUCCESS' : 'FAILED'})`,
                                category: res.roll.passed ? 'loot' : 'warning',
                              });
                            }
                          }}
                        >
                          Roll {sign}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          )}
        </section>
      )}

      {/* TAB 2: JEWEL PASSIVES */}
      {subTab === 'passives' && (
        <section className="pstats-panel">
          <div className="pstats-section-head">
            <span id="p-passive-tickets-pill" className="tag tag-gold">
              {passiveTickets} Ticket{passiveTickets === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              id="btn-roll-passive-gacha"
              className="btn btn-xs btn-purple"
              disabled={!hasPendingDraw && passiveTickets < 1}
              onClick={handleDrawPassive}
            >
              {hasPendingDraw ? 'Resume Pending Draw' : 'Draw Passive (1 Ticket)'}
            </button>
          </div>

          {ownedPassives.length > 0 && (
            <div id="p-passives-summary" className="list-stack mt-xs">
              <div className="gacha-odds-bar">
                {tierOrder
                  .filter((t) => tierCounts[t] > 0)
                  .map((t) => (
                    <span key={t} className={`tag ${tierClass(t)}`}>
                      {t} &times;{tierCounts[t]}
                    </span>
                  ))}
              </div>
              {(passiveTotals.size > 0 || specialEffects.size > 0) && (
                <div className="item-card small">
                  <div className="gacha-odds-bar">
                    {Array.from(passiveTotals.entries()).map(([label, { val, unit }]) => (
                      <span key={label} className="tag tag-cyan">
                        +{val}
                        {unit} {label}
                      </span>
                    ))}
                    {Array.from(specialEffects.values()).map((s) => (
                      <span key={s.text} className="tag tag-purple">
                        {s.text}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div id="p-passives-list" className={ownedPassives.length > 0 ? 'rpg-passive-grid mt-xs' : 'list-stack mt-xs'}>
            {ownedPassives.length > 0 ? (
              ownedPassives.map((p) => {
                const stacks = Number(p.stacks || 1);
                const theme = getPassiveTierTheme(p.tier);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="rpg-passive-tile readonly-allow"
                    style={
                      {
                        borderColor: theme.color,
                        background: `radial-gradient(circle at 50% 24%, ${theme.glow}, rgba(8, 13, 25, 0.94) 72%)`,
                      } as React.CSSProperties
                    }
                    onClick={() => setInspectKey({ kind: 'passive', id: p.id })}
                  >
                    <div className="rpg-spell-tile-top">
                      <span className="rpg-spell-tile-el" style={{ color: theme.color }}>
                        {p.tier}
                      </span>
                      {p.source === 'job' && <span className="tag tag-gold" style={{ fontSize: 9, padding: '1px 4px' }}>JOB</span>}
                      {stacks > 1 && <span className="rpg-passive-stack-badge">&times;{stacks}</span>}
                    </div>
                    <div className="rpg-spell-tile-icon">
                      <PassiveSigilSvg tier={p.tier} size={38} />
                    </div>
                    <div className="rpg-spell-tile-name">{p.name}</div>
                    <div className="rpg-passive-tile-sub">{p.description}</div>
                  </button>
                );
              })
            ) : (
              <div className="item-card small muted">No passive skills acquired yet. Level up to earn tickets!</div>
            )}
          </div>

          <details className="sub-details mt-xs">
            <summary>Passive Skill Odds</summary>
            <div id="p-passive-pool-list" className="small muted mt-xs">
              <div className="gacha-odds-bar">
                {Object.entries(odds).map(([tier, pct]) => (
                  <span key={tier} className={`tag ${tierClass(tier)}`}>
                    {tier}: {pct}%{poolCounts[tier] ? ` (${poolCounts[tier]})` : ''}
                  </span>
                ))}
              </div>
              <div className="small muted mt-xs">
                Pool size: {pool.length} passive skills. Duplicate pulls multiply the passive&apos;s effect (+50%, +60%, +70%, ...).
              </div>
            </div>
          </details>
        </section>
      )}

      {/* TAB 1.5: JOB ADVANCEMENT & MASTERY */}
      {subTab === 'job' && (
        <PlayerJobSubTab
          ch={ch}
          onOpenJobPicker={(mode) => setJobPickerMode(mode)}
        />
      )}

      {/* TAB 2.5: COMPANION PETS */}
      {subTab === 'pets' && (
        <PlayerPetsSubTab ch={ch} isInCombat={Boolean(state && isPartyInCombat(state))} />
      )}

      {/* TAB 3: HISTORY */}
      {subTab === 'history' && (
        <section className="pstats-panel">
          {activeBeat && (
            <div className="item-card small mb-xs" style={{ borderColor: 'rgba(251, 191, 36, 0.4)' }}>
              <div className="item-card-top">
                <strong>
                  {activeBeat.title} <span className="tag tag-gold">{activeBeat.floor}F</span>
                </strong>
                <div className="btn-row" style={{ gap: '6px' }}>
                  <button type="button" className="btn btn-xs btn-gold" onClick={() => onOpenBeat(activeBeat.id)}>
                    Open
                  </button>
                  {isCombatBeat(activeBeat) && (
                    <button type="button" className="btn btn-xs btn-cyan" onClick={() => onOpenBeatMap(activeBeat.id)}>
                      Map
                    </button>
                  )}
                </div>
              </div>
              {activeBeat.narration && <div className="small muted mt-xs">{activeBeat.narration}</div>}
            </div>
          )}

          <div id="p-system-feed" className="feed-list">
            {feedItems.length > 0 ? (
              feedItems.map((f) => (
                <div key={f.id} className={`rpg-feed-entry ${f.kind}`}>
                  <div className="rpg-feed-meta">
                    <span className={`tag ${f.kind === 'combat' ? 'tag-crimson' : 'tag-cyan'}`}>
                      {f.kind === 'combat' ? 'COMBAT' : 'SYSTEM'}
                    </span>
                    <span className="muted" style={{ fontSize: '0.68rem' }}>
                      {f.ts ? f.ts.slice(11, 16) : ''}
                    </span>
                  </div>
                  <div className="rpg-feed-text">{f.text}</div>
                </div>
              ))
            ) : (
              <div className="item-card small muted">No recent combat or system events yet.</div>
            )}
          </div>
        </section>
      )}

      <section className="pstats-panel mt-xs" aria-label="Adventurer Notes">
        <div className="panel-header">
          <h4 style={{ margin: 0 }}>Adventurer Notes</h4>
          {notesDirty && <span className="tag tag-gold">Unsaved</span>}
        </div>
        <textarea
          id="p-character-notes"
          rows={3}
          placeholder="Quest clues, NPC promises, loot reminders..."
          value={notesDraft}
          onChange={(e) => {
            setNotesDraft(e.target.value);
            setNotesDirty(true);
          }}
        />
        <div className="btn-row mt-xs" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            id="btn-p-save-notes"
            className="btn btn-xs btn-cyan"
            disabled={!notesDirty}
            onClick={async () => {
              const res = await sendAction<{ ok?: boolean }>('update_character', {
                characterId: ch.id,
                updates: { notes: notesDraft },
              });
              if (res?.ok) {
                setNotesDirty(false);
                pushLocalToast({ title: 'NOTES SAVED', message: 'Updated Adventurer Notes.', category: 'info' });
              }
            }}
          >
            Save Notes
          </button>
        </div>
      </section>

      <StatInspectorModal
        inspected={inspectedTarget}
        onClose={() => setInspectKey(null)}
        onRollStat={(statKey, mod) => void handleRollStatCheck(statKey, mod)}
        onAdjustStat={handleAdjustStat}
      />
      <JobPickerModal
        open={jobPickerMode !== null}
        mode={jobPickerMode || 'starter'}
        defaultCharacterId={ch.id}
        onClose={() => setJobPickerMode(null)}
      />
      <SystemAlertModal alert={levelUpAlert} onClose={() => setLevelUpAlert(null)} />
    </div>
  );
}
