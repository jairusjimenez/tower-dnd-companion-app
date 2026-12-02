import React, { useEffect, useMemo, useState } from 'react';
import {
  computeEffectiveSpellMpCost,
  computePassiveModifiers,
  scaleSpellForLevel,
  type Character,
  type ExplorationSkirmishChoice,
  type ExplorationSkirmishState,
  type Spell,
  type TowerLawId,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { SegmentedBar } from '../common/SegmentedBar';
import { TokenIconSvg } from '../common/TokenIconSvg';

export interface ExplorationSkirmishPanelProps {
  beatId: string;
  skirmish: ExplorationSkirmishState;
  livingParty: Character[];
  myCharacter: Character | null;
  isDm: boolean;
  activeLaws?: TowerLawId[];
}

function formatChoiceChip(choice?: ExplorationSkirmishChoice, spells: Spell[] = []): string {
  if (!choice) return '⏳ Pending';
  if (choice.action === 'attack') return '⚔️ Attack';
  if (choice.action === 'defend') return '🛡️ Defend';
  if (choice.action === 'run') return '🏃 Run';
  if (choice.action === 'spell') {
    const sp = spells.find((s) => s.id === choice.spellId);
    return `✨ ${sp ? sp.name : 'Spell'}`;
  }
  return '⏳ Pending';
}

export function ExplorationSkirmishPanel({
  beatId,
  skirmish,
  livingParty,
  myCharacter,
  isDm,
  activeLaws,
}: ExplorationSkirmishPanelProps) {
  const { sendAction, setActiveBeatDetailId } = useVtt();

  const [selectedEnemyId, setSelectedEnemyId] = useState<string>('');
  const [selectedAllyId, setSelectedAllyId] = useState<string>('');
  const [selectedSpellId, setSelectedSpellId] = useState<string>('');
  const [spellPickerOpen, setSpellPickerOpen] = useState(false);
  const [dmActorCharId, setDmActorCharId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const livingEnemies = useMemo(
    () => (skirmish.enemies || []).filter((e) => Number(e.hp || 0) > 0),
    [skirmish.enemies],
  );

  const actorChar: Character | null = useMemo(() => {
    if (!isDm) return myCharacter;
    if (dmActorCharId) {
      const picked = livingParty.find((c) => c.id === dmActorCharId);
      if (picked) return picked;
    }
    return livingParty[0] || myCharacter || null;
  }, [dmActorCharId, isDm, livingParty, myCharacter]);

  const scaledSpells = useMemo(() => {
    if (!actorChar) return [];
    const pMods = computePassiveModifiers(actorChar);
    return (actorChar.spells || [])
      .filter((sp) => sp.name.trim().toLowerCase() !== 'basic combat')
      .map((raw) => {
        const sp = scaleSpellForLevel(raw, actorChar.level || 1);
        const cost = pMods.zeroCostAllSpells
          ? 0
          : computeEffectiveSpellMpCost(Number(sp.mpCost || 0), pMods.spellMpDiscount, activeLaws);
        const canAfford = Number(actorChar.mp || 0) >= cost;
        return { sp, cost, canAfford };
      });
  }, [actorChar, activeLaws]);

  useEffect(() => {
    if (livingEnemies.length > 0 && !livingEnemies.some((e) => e.id === selectedEnemyId)) {
      setSelectedEnemyId(livingEnemies[0].id);
    } else if (livingEnemies.length === 0 && selectedEnemyId) {
      setSelectedEnemyId('');
    }
  }, [livingEnemies, selectedEnemyId]);

  useEffect(() => {
    if (actorChar && (!selectedAllyId || !livingParty.some((c) => c.id === selectedAllyId))) {
      setSelectedAllyId(actorChar.id);
    }
  }, [actorChar, livingParty, selectedAllyId]);

  useEffect(() => {
    if (scaledSpells.length > 0 && !scaledSpells.some((entry) => entry.sp.id === selectedSpellId)) {
      const affordable = scaledSpells.find((entry) => entry.canAfford);
      setSelectedSpellId((affordable || scaledSpells[0]).sp.id);
    } else if (scaledSpells.length === 0 && selectedSpellId) {
      setSelectedSpellId('');
    }
  }, [scaledSpells, selectedSpellId]);

  const activeSpellEntry = scaledSpells.find((entry) => entry.sp.id === selectedSpellId) || scaledSpells[0] || null;
  const activeSpellNeedsAllyTarget = Boolean(
    activeSpellEntry &&
      (activeSpellEntry.sp.healFormula ||
        (activeSpellEntry.sp.effectSpec && activeSpellEntry.sp.effectSpec.target !== 'enemy')) &&
      activeSpellEntry.sp.effectSpec?.target !== 'all_allies',
  );
  const activeSpellIsAoE = Boolean(
    activeSpellEntry?.sp.damageDice &&
      activeSpellEntry.sp.damageDice.trim() !== '0' &&
      activeSpellEntry.sp.attackArea &&
      activeSpellEntry.sp.attackArea !== 'single',
  );
  const activeSpellNeedsEnemyTarget = Boolean(
    activeSpellEntry?.sp.damageDice &&
      activeSpellEntry.sp.damageDice.trim() !== '0' &&
      !activeSpellIsAoE,
  );

  const actorChoice = actorChar ? skirmish.partyChoices?.[actorChar.id] : undefined;
  const actorIsFallen = Boolean(actorChar && Number(actorChar.hp || 0) <= 0);
  const runVotes = livingParty.filter((c) => skirmish.partyChoices?.[c.id]?.action === 'run').length;

  const submitChoice = async (
    action: ExplorationSkirmishChoice['action'],
    extra?: { spellId?: string; targetEnemyId?: string; targetCharacterId?: string },
  ) => {
    if (!actorChar || actorIsFallen || busy) return;
    setBusy(true);
    try {
      const res = await sendAction<{ ok?: boolean }>('exploration_action', {
        subAction: 'skirmish_choose',
        beatId,
        characterId: actorChar.id,
        action,
        ...(extra?.spellId ? { spellId: extra.spellId } : {}),
        ...(extra?.targetEnemyId ? { targetEnemyId: extra.targetEnemyId } : {}),
        ...(extra?.targetCharacterId ? { targetCharacterId: extra.targetCharacterId } : {}),
      });
      if (res?.ok && action === 'spell') {
        setSpellPickerOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResolveRound = async () => {
    if (!isDm || busy) return;
    setBusy(true);
    try {
      await sendAction('exploration_action', {
        subAction: 'skirmish_resolve_round',
        beatId,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleEscalate = async () => {
    if (!isDm || busy) return;
    setBusy(true);
    try {
      const res = await sendAction<{ ok?: boolean; combatBeat?: { id?: string } }>('exploration_action', {
        subAction: 'skirmish_escalate',
        beatId,
      });
      if (res?.combatBeat?.id) {
        setActiveBeatDetailId(res.combatBeat.id);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="exp-skirmish-panel" className="panel card-glow-crimson exp-context-card exp-skirmish-card">
      <div className="exp-context-head">
        <div>
          <div className="exp-tag-row">
            <span className="tag tag-crimson">TRAIL SKIRMISH</span>
            <span className="tag tag-gold">Round {skirmish.round || 1}</span>
            {runVotes > 0 && (
              <span className="tag tag-cyan">
                Run Votes: {runVotes}/{Math.max(1, livingParty.length)}
              </span>
            )}
          </div>
          <h3 className="exp-context-title">{skirmish.title}</h3>
        </div>
      </div>

      {/* Hostiles Grid */}
      <div className="exp-skirmish-enemies" role="list" aria-label="Skirmish Enemies">
        {(skirmish.enemies || []).map((enemy) => {
          const hp = Math.max(0, Number(enemy.hp || 0));
          const maxHp = Math.max(1, Number(enemy.maxHp || 1));
          const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
          const defeated = hp <= 0;
          const isTarget = !defeated && enemy.id === selectedEnemyId;

          return (
            <button
              key={enemy.id}
              type="button"
              role="listitem"
              disabled={defeated}
              className={`exp-enemy-card${isTarget ? ' is-targeted' : ''}${defeated ? ' is-defeated' : ''}`}
              onClick={() => {
                if (!defeated) setSelectedEnemyId(enemy.id);
              }}
            >
              <div className="exp-enemy-top">
                <div className="exp-enemy-id">
                  <TokenIconSvg type="monster" name={enemy.name} iconId={enemy.iconId} size={30} />
                  <div className="exp-enemy-name-wrap">
                    <strong className="exp-enemy-name">{enemy.name}</strong>
                    <span className="exp-enemy-dmg">
                      ATK {enemy.attackBonus >= 0 ? `+${enemy.attackBonus}` : enemy.attackBonus} &bull; DMG {enemy.damageDice}
                    </span>
                  </div>
                </div>
                <div className="exp-enemy-badges">
                  {isTarget && <span className="tag tag-crimson">🎯 Target</span>}
                  {defeated && <span className="tag tag-outline">DEFEATED</span>}
                  <span className="tag tag-cyan">AC {enemy.ac}</span>
                  <span className="tag tag-purple">DR {enemy.dr}</span>
                </div>
              </div>

              <div className="exp-enemy-hp-row">
                <SegmentedBar
                  pct={hpPct}
                  maxValue={maxHp}
                  kind="monster"
                  fillKind="monster"
                  critical={!defeated && hpPct <= 30}
                />
                <span className="exp-enemy-hp-text">
                  {hp}/{maxHp} HP
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Party Choice Status Chips */}
      <div className="exp-skirmish-party">
        <div className="exp-sub-label">ADVENTURER ORDERS</div>
        <div className="exp-party-choice-chips">
          {livingParty.map((ch) => {
            const chChoice = skirmish.partyChoices?.[ch.id];
            const isReady = Boolean(chChoice);
            return (
              <div
                key={ch.id}
                className={`exp-party-chip${isReady ? ' is-locked' : ''}${actorChar?.id === ch.id ? ' is-self' : ''}`}
              >
                <span className="exp-party-chip-name">
                  {ch.name} <small>({ch.hp}/{ch.maxHp})</small>
                </span>
                <span className={`tag ${isReady ? 'tag-green' : 'tag-outline'}`}>
                  {formatChoiceChip(chChoice, ch.spells || [])}
                </span>
              </div>
            );
          })}
          {livingParty.length === 0 && (
            <span className="small muted">No standing Adventurers available.</span>
          )}
        </div>
      </div>

      {/* Action Controls for Player or DM-selected Adventurer */}
      {actorChar && (
        <div className="exp-skirmish-actions-box">
          <div className="exp-skirmish-actor-bar">
            {isDm && livingParty.length > 0 ? (
              <label className="exp-dm-actor-select">
                <span>Order as Adventurer:</span>
                <select
                  value={actorChar.id}
                  onChange={(e) => setDmActorCharId(e.target.value)}
                  disabled={busy}
                >
                  {livingParty.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.hp}/{c.maxHp} HP, {c.mp}/{c.maxMp} MP)
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="small muted">
                Acting as <strong style={{ color: '#f8fafc' }}>{actorChar.name}</strong> ({actorChar.mp}/{actorChar.maxMp} MP)
              </div>
            )}
            <span className="exp-skirmish-auto-hint">
              Auto-resolves when all standing Adventurers choose.
            </span>
          </div>

          {actorIsFallen ? (
            <div className="alert-banner warning" style={{ margin: 0 }}>
              <strong>FALLEN (0 HP)</strong> — Awaiting party victory or retreat.
            </div>
          ) : (
            <>
              <div className="exp-skirmish-btn-grid">
                <button
                  type="button"
                  id="btn-exp-skirmish-attack"
                  className={`btn btn-sm ${actorChoice?.action === 'attack' ? 'btn-crimson' : 'btn-outline'}`}
                  disabled={busy || livingEnemies.length === 0}
                  onClick={() => void submitChoice('attack', { targetEnemyId: selectedEnemyId })}
                >
                  ⚔️ Attack
                </button>
                <button
                  type="button"
                  id="btn-exp-skirmish-spell"
                  className={`btn btn-sm ${spellPickerOpen || actorChoice?.action === 'spell' ? 'btn-purple' : 'btn-outline'}`}
                  disabled={busy || scaledSpells.length === 0}
                  onClick={() => setSpellPickerOpen((v) => !v)}
                >
                  ✨ Spell {scaledSpells.length === 0 ? '(None)' : ''}
                </button>
                <button
                  type="button"
                  id="btn-exp-skirmish-defend"
                  className={`btn btn-sm ${actorChoice?.action === 'defend' ? 'btn-cyan' : 'btn-outline'}`}
                  disabled={busy}
                  onClick={() => void submitChoice('defend')}
                >
                  🛡️ Defend
                </button>
                <button
                  type="button"
                  id="btn-exp-skirmish-run"
                  className={`btn btn-sm ${actorChoice?.action === 'run' ? 'btn-gold' : 'btn-outline'}`}
                  disabled={busy}
                  onClick={() => void submitChoice('run')}
                >
                  🏃 Run
                </button>
              </div>

              {spellPickerOpen && scaledSpells.length > 0 && (
                <div id="exp-skirmish-spell-picker" className="exp-spell-picker">
                  <div className="exp-sub-label">CHOOSE SPELL &amp; TARGET</div>
                  <div className="exp-spell-list">
                    {scaledSpells.map(({ sp, cost, canAfford }) => {
                      const isSelected = activeSpellEntry?.sp.id === sp.id;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          className={`exp-spell-opt${isSelected ? ' is-selected' : ''}`}
                          disabled={!canAfford || busy}
                          onClick={() => setSelectedSpellId(sp.id)}
                        >
                          <div className="exp-spell-opt-head">
                            <strong>{sp.name}</strong>
                            <span className={`tag ${canAfford ? 'tag-cyan' : 'tag-crimson'}`}>
                              {cost} MP
                            </span>
                          </div>
                          <div className="exp-spell-opt-meta">
                            <span>{sp.element}</span>
                            {sp.damageDice && sp.damageDice !== '0' && <span>DMG {sp.damageDice}</span>}
                            {sp.healFormula && <span>HEAL {sp.healFormula}</span>}
                            {sp.attackArea && sp.attackArea !== 'single' && <span>AoE ({sp.attackArea})</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {activeSpellNeedsEnemyTarget && livingEnemies.length > 0 && (
                    <label className="exp-target-select">
                      <span>Target Enemy</span>
                      <select
                        value={selectedEnemyId}
                        onChange={(e) => setSelectedEnemyId(e.target.value)}
                        disabled={busy}
                      >
                        {livingEnemies.map((en) => (
                          <option key={en.id} value={en.id}>
                            {en.name} ({en.hp}/{en.maxHp} HP, AC {en.ac})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {activeSpellNeedsAllyTarget && livingParty.length > 0 && (
                    <label className="exp-target-select">
                      <span>Target Ally</span>
                      <select
                        value={selectedAllyId}
                        onChange={(e) => setSelectedAllyId(e.target.value)}
                        disabled={busy}
                      >
                        {livingParty.map((ally) => (
                          <option key={ally.id} value={ally.id}>
                            {ally.name} ({ally.hp}/{ally.maxHp} HP)
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="btn-row">
                    <button
                      type="button"
                      id="btn-exp-skirmish-cast-confirm"
                      className="btn btn-sm btn-purple"
                      disabled={busy || !activeSpellEntry || !activeSpellEntry.canAfford}
                      onClick={() => {
                        if (!activeSpellEntry) return;
                        void submitChoice('spell', {
                          spellId: activeSpellEntry.sp.id,
                          ...(activeSpellNeedsEnemyTarget && selectedEnemyId ? { targetEnemyId: selectedEnemyId } : {}),
                          ...(activeSpellNeedsAllyTarget && selectedAllyId ? { targetCharacterId: selectedAllyId } : {}),
                        });
                      }}
                    >
                      ✨ Confirm {activeSpellEntry?.sp.name || 'Spell'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      disabled={busy}
                      onClick={() => setSpellPickerOpen(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* DM Controls */}
      {isDm && (
        <div className="exp-dm-skirmish-bar">
          <button
            type="button"
            id="btn-exp-skirmish-resolve"
            className="btn btn-sm btn-gold"
            disabled={busy}
            onClick={() => void handleResolveRound()}
          >
            Resolve Round ▶
          </button>
          <button
            type="button"
            id="btn-exp-skirmish-escalate"
            className="btn btn-sm btn-crimson"
            disabled={busy || livingEnemies.length === 0}
            onClick={() => void handleEscalate()}
          >
            Escalate to Tactical Arena 🗺️
          </button>
        </div>
      )}

      {/* Skirmish Round Log */}
      <div className="exp-skirmish-log">
        <div className="exp-sub-label">SKIRMISH ROUND LOG</div>
        <div className="exp-log-scroll">
          {(skirmish.log || []).map((entry, idx) => (
            <div key={idx} className="exp-log-line">
              {entry}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
