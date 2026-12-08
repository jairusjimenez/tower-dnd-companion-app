import React, { useEffect, useRef, useState } from 'react';
import {
  PLAYER_ATTACK_AREAS,
  UNIT_EFFECT_KINDS,
  UNIT_EFFECT_META,
  formatActiveUnitEffect,
  formatMonsterAttackArea,
  hasSpiritsOfNatureBlessing,
  inferDefaultAttackAreaForMonster,
  isPartyInCombat,
  type AttackArea,
  type BeatArena,
  type Character,
  type Combatant,
  type FilteredGameState,
  type MapToken,
  type StoryBeat,
  type ToastMessage,
  type UnitEffectKind,
  type UnitEffectSpec,
} from '@shared/index';
import type { BeatActionMode } from '../../canvas/drawBeatArena';
import { useVtt } from '../../context/VttContext';
import { SegmentedBar } from '../common/SegmentedBar';
import { TokenIconSvg } from '../common/TokenIconSvg';
import { ReturnToJourneyButton } from '../exploration/ReturnToJourneyButton';
import { BeatArenaCanvas } from './BeatArenaCanvas';
import { BeatEditDrawer } from './beat/BeatEditDrawer';
import { BeatPromptsPanel } from './beat/BeatPromptsPanel';

export interface DmCombatHudProps {
  beat: StoryBeat;
  state: FilteredGameState;
  arena: BeatArena;
  chars: Character[];
  arenaMons: MapToken[];
  arenaMonsterIds: Set<string>;
  npcTokens: MapToken[];
  combat: FilteredGameState['combat'];
  activeCombatant?: Combatant;
  relevantCombatants: Combatant[];
  hasTurnOrder: boolean;
  activeTurnMonsterId: string | null;
  isWaitingForMonsterTurn: boolean;
  unspawnedEncounterCount: number;
  hasDuplicateArenaMonsters: boolean;
  currentRound: number;
  maxRounds: number;
  isFinalRounds: boolean;
  effectiveMode: BeatActionMode;
  setBeatActionMode: (mode: BeatActionMode) => void;
  selectedTokenId: string | null;
  setSelectedTokenId: (id: string | null) => void;
  aimCell: { x: number; y: number } | null;
  setAimCell: (cell: { x: number; y: number } | null) => void;
  dmAreaOverrideByMonster: Record<string, AttackArea>;
  setDmAreaOverrideByMonster: React.Dispatch<React.SetStateAction<Record<string, AttackArea>>>;
  dmModOverrideByMonster: Record<string, number>;
  setDmModOverrideByMonster: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  dmHealBuffChoice: 'none' | 'heal' | UnitEffectKind;
  setDmHealBuffChoice: (choice: 'none' | 'heal' | UnitEffectKind) => void;
  buildChoicePayload: (choice: 'none' | 'heal' | UnitEffectKind) => { healFormula?: string; effectSpec?: UnitEffectSpec };
  attackTargetByMonster: Record<string, string>;
  selectedMonsterSkillId: Record<string, string>;
  setSelectedMonsterSkillId: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  mapHint: string;
  setMapHint: (hint: string) => void;
  latestStatus: { title: string; message: string; category: ToastMessage['category']; timestamp: string } | null;
  onCellClick: (x: number, y: number) => void;
  onClose: () => void;
  onOpenMapEditor: () => void;
}

type ActiveSheet = 'none' | 'monsters' | 'party' | 'qa' | 'loot' | 'scene' | 'tools' | 'edit';

export function DmCombatHud({
  beat,
  state,
  arena,
  chars,
  arenaMons,
  arenaMonsterIds,
  npcTokens,
  activeCombatant,
  relevantCombatants,
  hasTurnOrder,
  activeTurnMonsterId,
  isWaitingForMonsterTurn,
  unspawnedEncounterCount,
  hasDuplicateArenaMonsters,
  currentRound,
  maxRounds,
  isFinalRounds,
  effectiveMode,
  setBeatActionMode,
  selectedTokenId,
  setSelectedTokenId,
  aimCell,
  setAimCell,
  dmAreaOverrideByMonster,
  setDmAreaOverrideByMonster,
  dmModOverrideByMonster,
  setDmModOverrideByMonster,
  dmHealBuffChoice,
  setDmHealBuffChoice,
  buildChoicePayload,
  attackTargetByMonster,
  selectedMonsterSkillId,
  setSelectedMonsterSkillId,
  mapHint,
  setMapHint,
  latestStatus,
  onCellClick,
  onClose,
  onOpenMapEditor,
}: DmCombatHudProps) {
  const { sendAction, pushLocalToast } = useVtt();
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');
  const [areaFxOpen, setAreaFxOpen] = useState(false);
  const [autoTurnBusy, setAutoTurnBusy] = useState(false);
  const [toastTarget, setToastTarget] = useState('all');
  const [toastCat, setToastCat] = useState('info');
  const [toastMsg, setToastMsg] = useState('');
  const [initDrafts, setInitDrafts] = useState<Record<string, string>>({});
  const lastAutoSyncKeyRef = useRef<string>('');
  const activeTurnPillRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeTurnPillRef.current?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [beat.id, activeCombatant?.id, state.combat?.turnIndex, state.combat?.round]);

  const offBeatMonsterActive = Boolean(
    activeCombatant?.type === 'monster' && !arenaMonsterIds.has(activeCombatant.id),
  );
  const needsBeatSync = Boolean(
    arenaMons.length > 0 &&
      (state.combat?.activeBeatId !== beat.id || offBeatMonsterActive),
  );

  useEffect(() => {
    if (!needsBeatSync) return;
    const syncKey = `${beat.id}:${state.combat?.activeBeatId || ''}:${activeCombatant?.id || ''}:${arenaMons.length}`;
    if (lastAutoSyncKeyRef.current === syncKey) return;
    lastAutoSyncKeyRef.current = syncKey;
    void sendAction('initiative_action', { subAction: 'sync_beat_combat', beatId: beat.id });
  }, [needsBeatSync, beat.id, state.combat?.activeBeatId, activeCombatant?.id, arenaMons.length, sendAction]);

  const activeMonId =
    activeTurnMonsterId ||
    (selectedTokenId && arenaMonsterIds.has(selectedTokenId) ? selectedTokenId : null) ||
    arenaMons[0]?.id ||
    null;
  const activeMonTok = activeMonId ? arenaMons.find((m) => m.id === activeMonId) || arenaMons[0] : undefined;
  const activeLiveMon = activeMonTok ? (state.monsters || []).find((m) => m.id === activeMonTok.id) : undefined;
  const monMovedDone = Boolean(activeMonTok?.hasMovedThisTurn);
  const monSkills = activeLiveMon?.skills || [];
  const pickedSkillId =
    (activeMonTok && selectedMonsterSkillId[activeMonTok.id]) ||
    monSkills.find((s) => Number(s.usesRemaining ?? s.maxUsesPerCombat ?? 1) > 0)?.id ||
    monSkills[0]?.id ||
    '';

  const previewArea = (() => {
    if (!activeMonTok) return null;
    const skObj = effectiveMode === 'monster_skill' ? monSkills.find((s) => s.id === pickedSkillId) : undefined;
    return dmAreaOverrideByMonster[activeMonTok.id] ?? skObj?.attackArea ?? activeLiveMon?.attackArea ?? null;
  })();

  const previewMod = (() => {
    if (!activeMonTok) return 0;
    const skObj = effectiveMode === 'monster_skill' ? monSkills.find((s) => s.id === pickedSkillId) : undefined;
    return dmModOverrideByMonster[activeMonTok.id] ?? skObj?.attackAreaModifier ?? activeLiveMon?.attackAreaModifier ?? 0;
  })();

  const toggleSheet = (sheet: ActiveSheet) => {
    setActiveSheet((prev) => (prev === sheet ? 'none' : sheet));
  };

  const handleToggleAutoTurn = async () => {
    await sendAction('story_action', {
      subAction: 'toggle_ai_dm',
      beatId: beat.id,
      enabled: !beat.aiDmEnabled,
    });
  };

  const handleSingleMonsterAutoAct = async () => {
    if (autoTurnBusy) return;
    setAutoTurnBusy(true);
    try {
      await sendAction('initiative_action', {
        subAction: 'run_ai_dm',
        singleMonsterOnly: true,
        beatId: beat.id,
      });
      setAimCell(null);
    } finally {
      setAutoTurnBusy(false);
    }
  };

  const lootCount = (arena.chests || []).length + (beat.treasures || []).length + npcTokens.length;
  const qaCount = (beat.prompts || []).length;

  return (
    <section id="beat-detail-view" className="view active dmhud-shell">
      <header className="dmhud-top">
        <div className="dmhud-header-row">
          <button
            type="button"
            id="btn-close-beat-detail"
            className="btn btn-xs btn-outline"
            onClick={onClose}
          >
            &larr; Back
          </button>

          <div className="dmhud-title-wrap">
            <h3 id="beat-detail-title" className="dmhud-title">{beat.title}</h3>
            <span id="beat-detail-floor" className="tag tag-gold">{beat.floor}F</span>
            <span id="beat-detail-round-hud" className={`tag ${isFinalRounds ? 'tag-crimson' : 'tag-cyan'}`}>
              R{currentRound}/{maxRounds}
            </span>
          </div>

          <div className="dmhud-top-actions">
            <ReturnToJourneyButton
              beat={beat}
              isDm
              className="btn btn-xs btn-gold exp-return-journey-btn"
            />
            <button
              type="button"
              id="btn-dm-toggle-auto-turn"
              className={`dmhud-auto-pill ${beat.aiDmEnabled ? 'is-on' : 'is-off'}`}
              title={
                beat.aiDmEnabled
                  ? 'Auto-Turn is ON — click to switch to Manual Monster Control'
                  : 'Auto-Turn is OFF (Manual) — click to let AI DM run monster turns automatically'
              }
              onClick={() => void handleToggleAutoTurn()}
            >
              <span>🤖</span>
              <span>Auto-Turn: {beat.aiDmEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              id="btn-dm-toggle-ai-familiars"
              className={`dmhud-auto-pill ${beat.aiFamiliarsEnabled ? 'is-on' : 'is-off'}`}
              title={
                beat.aiFamiliarsEnabled
                  ? 'AI Familiars ON — Enemy Familiars act automatically on their turns'
                  : 'AI Familiars OFF — DM controls Enemy Familiars manually'
              }
              onClick={() =>
                void sendAction('companion_combat_action', {
                  subAction: 'toggle_familiar_ai',
                  beatId: beat.id,
                  enabled: !beat.aiFamiliarsEnabled,
                })
              }
            >
              <span>AI Familiars: {beat.aiFamiliarsEnabled ? 'ON' : 'OFF'}</span>
            </button>
            {activeCombatant?.type === 'familiar' && activeCombatant.faction === 'enemy' && (
              <button
                type="button"
                className="btn btn-xs btn-purple"
                onClick={() =>
                  void sendAction('companion_combat_action', {
                    subAction: 'end_turn',
                    beatId: beat.id,
                    companionId: activeCombatant.id,
                  })
                }
              >
                End {activeCombatant.name} Turn
              </button>
            )}

            <button
              type="button"
              className={`btn btn-xs ${activeSheet === 'scene' ? 'btn-gold' : 'btn-outline'}`}
              onClick={() => toggleSheet('scene')}
            >
              Scene{beat.dmSecret ? ' •' : ''}
            </button>

            <button
              type="button"
              className={`btn btn-xs ${activeSheet === 'tools' || activeSheet === 'edit' ? 'btn-cyan' : 'btn-outline'}`}
              onClick={() => toggleSheet('tools')}
            >
              Tools
            </button>
          </div>
        </div>

        <div className="dmhud-turn-strip">
          <div className="dmhud-turn-pills">
            {relevantCombatants.length > 0 ? (
              (() => {
                const initCounts: Record<string, number> = {};
                for (const comb of relevantCombatants) {
                  const key = String(comb.initiative ?? '');
                  initCounts[key] = (initCounts[key] || 0) + 1;
                }
                return relevantCombatants.map((c) => {
                  const isActive = activeCombatant?.id === c.id;
                  const isMon = c.type === 'monster';
                  const isTied = (initCounts[String(c.initiative ?? '')] || 0) > 1;
                  const unitHp = isMon
                    ? (state.monsters || []).find((m) => m.id === c.id)?.hp
                    : state.characters?.[c.id]?.hp;
                  return (
                    <button
                      key={c.id}
                      ref={isActive ? activeTurnPillRef : undefined}
                      type="button"
                      className={`dmhud-turn-pill ${isActive ? 'active' : ''} ${isMon ? 'is-mon' : 'is-pc'}`}
                      title={isTied ? `Initiative ${c.initiative} (Tie broken by AGI)` : `Initiative ${c.initiative}`}
                      onClick={() => {
                        if (isMon && !hasTurnOrder) {
                          setSelectedTokenId(c.id);
                        }
                      }}
                    >
                      <span>{isActive ? '⚔️' : isMon ? '👹' : '🛡️'}</span>
                      <span
                        className={`tag ${isTied ? 'tag-gold' : 'tag-outline'}`}
                        style={{ padding: '0 4px', fontSize: '0.68rem' }}
                      >
                        {c.initiative}{isTied ? '=' : ''}
                      </span>
                      <span>{c.name}</span>
                      {unitHp !== undefined && unitHp !== null && (
                        <span className="dmhud-turn-hp">{unitHp}HP</span>
                      )}
                    </button>
                  );
                });
              })()
            ) : (
              <span className="small muted">No initiative rolled yet — tap Roll to start turn order.</span>
            )}
          </div>

          <div className="dmhud-turn-controls">
            <button
              type="button"
              id="btn-beat-init-roll-all"
              className="btn btn-xs btn-gold"
              onClick={() => void sendAction('initiative_action', { subAction: 'roll_all', beatId: beat.id })}
            >
              Roll
            </button>
            <button
              type="button"
              id="btn-beat-init-prev"
              className="btn btn-xs btn-outline"
              aria-label="Previous Turn"
              onClick={() => void sendAction('initiative_action', { subAction: 'prev_turn', beatId: beat.id })}
            >
              ◀
            </button>
            <button
              type="button"
              id="btn-beat-init-next"
              className="btn btn-xs btn-cyan"
              onClick={() => void sendAction('initiative_action', { subAction: 'next_turn', beatId: beat.id })}
            >
              Next ▶
            </button>
          </div>
        </div>

        {beat.status === 'failed' && (
          <div id="beat-detail-defeat-banner" className="dmhud-defeat-strip">
            <span>BATTLE LOST — {beat.defeatSummary?.maxRounds || maxRounds} Rounds Exceeded</span>
            <button
              type="button"
              id="btn-retry-beat-combat"
              className="btn btn-xs btn-gold"
              onClick={() => void sendAction('story_action', { subAction: 'retry_beat_combat', beatId: beat.id })}
            >
              Retry Battle
            </button>
          </div>
        )}

        {hasSpiritsOfNatureBlessing(beat) && beat.status !== 'resolved' && beat.status !== 'failed' && (
          <div
            id="beat-spirits-blessing-banner"
            className="reaction-banner"
            style={{
              margin: '6px 0 0',
              padding: '6px 10px',
              background: 'rgba(16, 185, 129, 0.14)',
              borderColor: 'rgba(52, 211, 153, 0.45)',
              color: '#a7f3d0',
            }}
          >
            <span className="small">
              🌿 <strong>Spirits of Nature Aid You</strong> — Adventurers receive +2 Empower &amp; 10 Temp HP for this battle.
            </span>
          </div>
        )}

        {(state.pendingReactions || []).length > 0 && (
          <div
            id="dm-pending-reaction-banner"
            className="reaction-banner"
            style={{ margin: '6px 0 0', padding: '6px 10px', justifyContent: 'space-between' }}
          >
            {(() => {
              const r = state.pendingReactions[0];
              return (
                <>
                  <div className="reaction-info">
                    <span className="tag tag-crimson">WAITING FOR REACTION</span>
                    <span className="small">
                      <strong>{r.targetCharacterName}</strong> vs {r.monsterName} ({r.attackTotal} to hit,{' '}
                      {r.incomingDamage} dmg)
                    </span>
                  </div>
                  <button
                    type="button"
                    id="btn-dm-override-reaction"
                    className="btn btn-xs btn-outline"
                    onClick={() =>
                      void sendAction('resolve_reaction', { reactionId: r.id, choice: 'accept' })
                    }
                  >
                    DM Override: Take Hit
                  </button>
                </>
              );
            })()}
          </div>
        )}
      </header>

      <main className="dmhud-stage">
        <div id="beat-detail-status-strip" className="dmhud-status-pill">
          <span
            className={`tag ${
              latestStatus?.category === 'combat'
                ? 'tag-crimson'
                : latestStatus?.category === 'warning'
                  ? 'tag-gold'
                  : latestStatus?.category === 'loot'
                    ? 'tag-green'
                    : 'tag-cyan'
            }`}
          >
            {latestStatus?.title || 'ARENA'}
          </span>
          <span className="dmhud-status-msg">{latestStatus?.message || mapHint}</span>
        </div>

        <div className="dmhud-canvas-wrap">
          <BeatArenaCanvas
            id="beat-detail-canvas"
            beat={beat}
            variant="detail"
            selectedTokenId={
              hasTurnOrder ? activeTurnMonsterId : (selectedTokenId ?? arenaMons[0]?.id ?? null)
            }
            beatActionMode={effectiveMode}
            previewAimCell={aimCell}
            previewAttackArea={previewArea}
            previewAttackAreaModifier={previewMod}
            centerOnCharacterId={null}
            onCellClick={onCellClick}
          />
        </div>
      </main>

      <footer className="dmhud-dock">
        {activeMonTok && !isWaitingForMonsterTurn && effectiveMode === 'monster_skill' && (
          <div className="dmhud-tray">
            {monSkills.length > 0 ? (
              <>
                {monSkills.map((sk) => {
                  const rem = Number(sk.usesRemaining ?? sk.maxUsesPerCombat ?? 1);
                  const maxU = Number(sk.maxUsesPerCombat || 1);
                  const exhausted = rem <= 0;
                  const isPicked = pickedSkillId === sk.id;
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      disabled={exhausted}
                      className={`btn btn-xs ${isPicked ? 'btn-purple' : 'btn-outline'}`}
                      onClick={() => setSelectedMonsterSkillId((prev) => ({ ...prev, [activeMonTok.id]: sk.id }))}
                    >
                      {sk.name} ({rem}/{maxU}) • {sk.damageFormula}
                    </button>
                  );
                })}
                {chars.length > 0 && pickedSkillId && (
                  <button
                    type="button"
                    className="btn btn-xs btn-crimson"
                    onClick={() =>
                      void sendAction('monster_attack', {
                        monsterId: activeMonTok.id,
                        targetCharacterId: attackTargetByMonster[activeMonTok.id] || chars[0]?.id,
                        skillId: pickedSkillId,
                        ...buildChoicePayload(dmHealBuffChoice),
                      })
                    }
                  >
                    Unleash on {(chars.find((c) => c.id === (attackTargetByMonster[activeMonTok.id] || chars[0]?.id)) || chars[0])?.name}
                  </button>
                )}
              </>
            ) : (
              <span className="small muted">No skills configured for {activeMonTok.name}.</span>
            )}
          </div>
        )}

        {areaFxOpen && activeMonTok && !isWaitingForMonsterTurn && (
          <div className="dmhud-tray">
            <select
              aria-label="Monster Live Attack Area"
              value={
                dmAreaOverrideByMonster[activeMonTok.id] ??
                (effectiveMode === 'monster_skill'
                  ? monSkills.find((s) => s.id === pickedSkillId)?.attackArea
                  : undefined) ??
                activeLiveMon?.attackArea ??
                inferDefaultAttackAreaForMonster(activeLiveMon || { name: activeMonTok.name, maxHp: activeMonTok.maxHp })
              }
              onChange={(e) => {
                const areaVal = e.target.value as AttackArea;
                setSelectedTokenId(activeMonTok.id);
                setDmAreaOverrideByMonster((prev) => ({ ...prev, [activeMonTok.id]: areaVal }));
                if (effectiveMode === 'monster_move') setBeatActionMode('monster_attack');
              }}
            >
              {PLAYER_ATTACK_AREAS.map((a) => (
                <option key={a} value={a}>Area: {formatMonsterAttackArea(a)}</option>
              ))}
            </select>

            <select
              aria-label="Monster Live Attack Area Modifier"
              value={
                dmModOverrideByMonster[activeMonTok.id] ??
                (effectiveMode === 'monster_skill'
                  ? monSkills.find((s) => s.id === pickedSkillId)?.attackAreaModifier
                  : undefined) ??
                activeLiveMon?.attackAreaModifier ??
                0
              }
              onChange={(e) => {
                const modVal = Number(e.target.value);
                setSelectedTokenId(activeMonTok.id);
                setDmModOverrideByMonster((prev) => ({ ...prev, [activeMonTok.id]: modVal }));
                if (effectiveMode === 'monster_move') setBeatActionMode('monster_attack');
              }}
            >
              {[-2, -1, 0, 1, 2, 3, 4].map((m) => (
                <option key={m} value={m}>Mod: {m > 0 ? `+${m}` : m} Sp</option>
              ))}
            </select>

            <select
              aria-label="Monster Heal or Effect"
              value={dmHealBuffChoice}
              onChange={(e) => setDmHealBuffChoice(e.target.value as 'none' | 'heal' | UnitEffectKind)}
            >
              <option value="none">Effect: None</option>
              <option value="heal">Heal HP (2d6+2)</option>
              {UNIT_EFFECT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {UNIT_EFFECT_META[k].category === 'buff' ? 'Buff' : 'Debuff'}: {UNIT_EFFECT_META[k].label}
                </option>
              ))}
            </select>

            {dmHealBuffChoice !== 'none' && (dmHealBuffChoice === 'heal' || UNIT_EFFECT_META[dmHealBuffChoice].category === 'buff') && (
              <button
                type="button"
                className="btn btn-xs btn-gold"
                onClick={() =>
                  void sendAction('unit_effect_action', {
                    subAction: 'apply',
                    targetType: 'monster',
                    targetId: activeMonTok.id,
                    ...buildChoicePayload(dmHealBuffChoice),
                    sourceName: 'DM Action',
                  })
                }
              >
                Apply Heal/Buff
              </button>
            )}
          </div>
        )}

        <div className="dmhud-action-row">
          {arenaMons.length === 0 && (beat.encounters || []).length > 0 ? (
            <button
              type="button"
              id="btn-beat-detail-spawn"
              className="btn btn-sm btn-crimson"
              onClick={() => void sendAction('story_action', { subAction: 'spawn_beat_monsters', beatId: beat.id })}
            >
              Spawn Attached Monsters ({unspawnedEncounterCount})
            </button>
          ) : isWaitingForMonsterTurn ? (
            offBeatMonsterActive ? (
              <>
                <span className="tag tag-outline">
                  ⚠️ Turn order belongs to another beat
                </span>
                <button
                  type="button"
                  id="btn-sync-beat-combat"
                  className="btn btn-xs btn-gold"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => void sendAction('initiative_action', { subAction: 'sync_beat_combat', beatId: beat.id })}
                >
                  Sync Turn Order
                </button>
              </>
            ) : (
              <>
                <span className="tag tag-outline">
                  ⏳ Waiting on {activeCombatant?.name || 'Adventurer'}&apos;s Turn
                </span>
                <button
                  type="button"
                  className="btn btn-xs btn-cyan"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => void sendAction('initiative_action', { subAction: 'next_turn', beatId: beat.id })}
                >
                  Next Turn ▶
                </button>
              </>
            )
          ) : activeMonTok ? (
            <>
              <div className="dmhud-active-mon">
                <strong>{activeMonTok.name}</strong>
                <span className="tag tag-crimson">
                  {activeMonTok.hp ?? 0}/{activeMonTok.maxHp ?? 0} HP
                </span>
              </div>

              <button
                type="button"
                id="btn-monster-action-move"
                className={`btn btn-xs ${effectiveMode === 'monster_move' && !monMovedDone ? 'btn-cyan' : 'btn-outline'}`}
                disabled={monMovedDone}
                onClick={() => {
                  setSelectedTokenId(activeMonTok.id);
                  setBeatActionMode('monster_move');
                  setMapHint(`Move ${activeMonTok.name}: Tap an open space on the map.`);
                }}
              >
                {monMovedDone ? 'Moved' : 'Move'}
              </button>

              {monMovedDone && (
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  onClick={() =>
                    void sendAction('story_action', {
                      subAction: 'reset_token_move',
                      beatId: beat.id,
                      tokenId: activeMonTok.id,
                    })
                  }
                >
                  Reset Move
                </button>
              )}

              <button
                type="button"
                id="btn-monster-action-attack"
                className={`btn btn-xs ${effectiveMode === 'monster_attack' ? 'btn-crimson' : 'btn-outline'}`}
                onClick={() => {
                  setSelectedTokenId(activeMonTok.id);
                  setBeatActionMode('monster_attack');
                  setMapHint(`Attack with ${activeMonTok.name}: Tap an Adventurer on the map.`);
                }}
              >
                Attack
              </button>

              <button
                type="button"
                id="btn-monster-action-skill"
                className={`btn btn-xs ${effectiveMode === 'monster_skill' ? 'btn-purple' : 'btn-outline'}`}
                onClick={() => {
                  setSelectedTokenId(activeMonTok.id);
                  if (!selectedMonsterSkillId[activeMonTok.id] && pickedSkillId) {
                    setSelectedMonsterSkillId((prev) => ({ ...prev, [activeMonTok.id]: pickedSkillId }));
                  }
                  setBeatActionMode('monster_skill');
                  setMapHint(`Skill (${activeMonTok.name}): Pick a skill and tap an Adventurer.`);
                }}
              >
                Skill
              </button>

              <button
                type="button"
                className={`btn btn-xs ${areaFxOpen ? 'btn-gold' : 'btn-outline'}`}
                onClick={() => setAreaFxOpen((v) => !v)}
              >
                ⚙️ Area/FX
              </button>

              <button
                type="button"
                id="btn-dm-auto-act-once"
                className="btn btn-xs btn-purple"
                disabled={autoTurnBusy}
                title="Let AI run just this monster's turn"
                onClick={() => void handleSingleMonsterAutoAct()}
              >
                {autoTurnBusy ? 'Acting...' : '🤖 Auto-Act'}
              </button>

              <button
                type="button"
                id="btn-monster-end-turn"
                className="btn btn-xs btn-gold"
                style={{ marginLeft: 'auto' }}
                onClick={async () => {
                  await sendAction('initiative_action', { subAction: 'next_turn', beatId: beat.id });
                  setAimCell(null);
                  setSelectedTokenId(null);
                  pushLocalToast({ title: 'TURN ENDED', message: 'Passed turn to next combatant.', category: 'info' });
                }}
              >
                End Turn ▶
              </button>
            </>
          ) : (
            <span className="small muted">No active monsters on the map.</span>
          )}
        </div>

        <nav className="dmhud-tabs" aria-label="DM Tactical Drawers">
          <button
            type="button"
            className={`dmhud-tab-btn ${activeSheet === 'monsters' ? 'active' : ''}`}
            onClick={() => toggleSheet('monsters')}
          >
            Monsters ({arenaMons.length})
          </button>
          <button
            type="button"
            className={`dmhud-tab-btn ${activeSheet === 'party' ? 'active' : ''}`}
            onClick={() => toggleSheet('party')}
          >
            Party ({chars.length})
          </button>
          <button
            type="button"
            className={`dmhud-tab-btn ${activeSheet === 'qa' ? 'active' : ''}`}
            onClick={() => toggleSheet('qa')}
          >
            Q&amp;A ({qaCount})
          </button>
          <button
            type="button"
            className={`dmhud-tab-btn ${activeSheet === 'loot' ? 'active' : ''}`}
            onClick={() => toggleSheet('loot')}
          >
            Loot ({lootCount})
          </button>
        </nav>
      </footer>

      {activeSheet !== 'none' && (
        <div className="dmhud-sheet-backdrop" onClick={() => setActiveSheet('none')}>
          <div className="dmhud-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="dmhud-sheet-head">
              <strong>
                {activeSheet === 'monsters' && 'Monsters & Combat Feed'}
                {activeSheet === 'party' && 'Adventurers'}
                {activeSheet === 'qa' && 'Interactive Q&A'}
                {activeSheet === 'loot' && 'Loot, NPCs & Broadcast'}
                {activeSheet === 'scene' && 'Scene & DM Secret'}
                {activeSheet === 'tools' && 'DM Beat Tools'}
                {activeSheet === 'edit' && 'Edit Beat'}
              </strong>
              <button type="button" className="btn btn-xs btn-outline" onClick={() => setActiveSheet('none')}>
                Close
              </button>
            </div>

            <div className="dmhud-sheet-body">
              {activeSheet === 'monsters' && (
                <div className="stack-form">
                  {(beat.encounters || []).length > 0 && (unspawnedEncounterCount > 0 || hasDuplicateArenaMonsters) && (
                    <button
                      type="button"
                      id="btn-beat-detail-spawn"
                      className="btn btn-sm btn-crimson"
                      onClick={() => void sendAction('story_action', { subAction: 'spawn_beat_monsters', beatId: beat.id })}
                    >
                      {unspawnedEncounterCount > 0 ? `Spawn Attached (${unspawnedEncounterCount})` : 'Clean Duplicate Spawns'}
                    </button>
                  )}

                  {arenaMons.length > 0 ? (
                    arenaMons.map((tok) => {
                      const liveMon = (state.monsters || []).find((m) => m.id === tok.id);
                      const combatCb = relevantCombatants.find((c) => c.id === tok.id);
                      const hp = liveMon ? liveMon.hp : tok.hp;
                      const maxHp = liveMon ? liveMon.maxHp : tok.maxHp;
                      const pct = maxHp && hp !== null ? Math.max(0, Math.min(100, (hp / maxHp) * 100)) : 0;
                      const isActive = activeMonTok?.id === tok.id;
                      const draftVal = initDrafts[tok.id] ?? String(combatCb?.initiative ?? '');
                      return (
                        <div
                          key={tok.id}
                          className={`dm-bestiary-card ${isActive ? 'card-glow-crimson' : ''}`}
                        >
                          <div className="dm-bestiary-head">
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              style={{ flex: 1, justifyContent: 'flex-start', gap: '6px' }}
                              onClick={() => {
                                if (!hasTurnOrder) setSelectedTokenId(tok.id);
                                setActiveSheet('none');
                              }}
                            >
                              <TokenIconSvg type="monster" name={tok.name} iconId={liveMon?.iconId ?? tok.iconId} size={18} />
                              <strong>{tok.name}</strong>
                              {activeTurnMonsterId === tok.id && <span className="tag tag-gold">TURN</span>}
                            </button>
                            <span className="small muted">
                              {hp ?? 0}/{maxHp ?? 0} HP • AC {liveMon?.ac ?? '?'} • DR {liveMon?.dr ?? 0}
                            </span>
                          </div>
                          <SegmentedBar pct={pct} fillKind="monster" kind="monster" maxValue={Number(maxHp || 0)} />
                          {(liveMon?.activeEffects || []).length > 0 && (
                            <div className="btn-row" style={{ flexWrap: 'wrap', gap: '4px' }}>
                              {liveMon!.activeEffects!.map((ef) => (
                                <span key={ef.id} className="tag tag-purple">{formatActiveUnitEffect(ef)}</span>
                              ))}
                            </div>
                          )}
                          <div className="dm-bestiary-actions" style={{ marginTop: '6px', flexWrap: 'wrap', gap: '4px' }}>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              onClick={() => void sendAction('update_monster', { monsterId: tok.id, hpDelta: -5 })}
                            >
                              -5 HP
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              onClick={() => void sendAction('update_monster', { monsterId: tok.id, hpDelta: -15 })}
                            >
                              -15 HP
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-cyan"
                              onClick={() => void sendAction('update_monster', { monsterId: tok.id, hpDelta: 10 })}
                            >
                              +10 HP
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger"
                              onClick={() => void sendAction('update_monster', { monsterId: tok.id, hp: 0 })}
                            >
                              💀 Kill
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              onClick={() => void sendAction('update_monster', { monsterId: tok.id, remove: true })}
                            >
                              🗑️ Remove
                            </button>
                            {combatCb && (
                              <div className="btn-row" style={{ gap: '4px', marginLeft: 'auto', alignItems: 'center' }}>
                                <span className="small muted">Init:</span>
                                <input
                                  type="number"
                                  aria-label={`${tok.name} initiative`}
                                  value={draftVal}
                                  style={{ width: '52px', minHeight: '28px', padding: '2px 6px' }}
                                  onChange={(e) => setInitDrafts((prev) => ({ ...prev, [tok.id]: e.target.value }))}
                                  onBlur={() => {
                                    const n = Number(draftVal);
                                    if (Number.isFinite(n) && n !== combatCb.initiative) {
                                      void sendAction('initiative_action', {
                                        subAction: 'set_initiative',
                                        combatantId: tok.id,
                                        initiative: n,
                                        beatId: beat.id,
                                      });
                                    }
                                  }}
                                />
                                <button
                                  type="button"
                                  className="btn btn-xs btn-outline"
                                  aria-label={`Move ${tok.name} up in initiative`}
                                  onClick={() =>
                                    void sendAction('initiative_action', {
                                      subAction: 'reorder_combatant',
                                      combatantId: tok.id,
                                      direction: 'up',
                                      beatId: beat.id,
                                    })
                                  }
                                >
                                  ▲
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-outline"
                                  aria-label={`Move ${tok.name} down in initiative`}
                                  onClick={() =>
                                    void sendAction('initiative_action', {
                                      subAction: 'reorder_combatant',
                                      combatantId: tok.id,
                                      direction: 'down',
                                      beatId: beat.id,
                                    })
                                  }
                                >
                                  ▼
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="muted small">No monsters spawned on the arena yet.</div>
                  )}

                  <hr style={{ borderColor: 'rgba(148,163,184,0.16)', width: '100%' }} />
                  <strong className="small">Recent Combat Feed</strong>
                  <div className="list-stack">
                    {(() => {
                      const beatCombatLog = (state.combatLog || []).filter((log) => !log.beatId || log.beatId === beat.id);
                      return beatCombatLog.length > 0 ? (
                        beatCombatLog.slice(0, 8).map((log) => (
                          <div key={log.id} className="item-card" style={{ padding: '6px 8px' }}>
                            <div className="small">{log.summary}</div>
                          </div>
                        ))
                      ) : (
                        <div className="muted small">No combat actions logged yet.</div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {activeSheet === 'party' && (
                <div className="list-stack">
                  {chars.map((c) => {
                    const hpPct = c.maxHp ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 0;
                    const mpPct = c.maxMp ? Math.max(0, Math.min(100, (c.mp / c.maxMp) * 100)) : 0;
                    return (
                      <div key={c.id} className="item-card">
                        <div className="item-card-top">
                          <strong>{c.name} <span className="tag tag-gold">Lv {c.level}</span></strong>
                          <span className="small">AC {c.ac} • DR {c.dr}</span>
                        </div>
                        <div className="small">HP {c.hp}/{c.maxHp} {c.tempHp ? `(+${c.tempHp} Temp)` : ''}</div>
                        <SegmentedBar pct={hpPct} fillKind="hp" kind="hp" maxValue={Number(c.maxHp || 0)} />
                        <div className="small">MP {c.mp}/{c.maxMp}</div>
                        <SegmentedBar pct={mpPct} fillKind="mp" kind="mp" maxValue={Number(c.maxMp || 0)} />
                        {(c.activeEffects || []).length > 0 && (
                          <div className="btn-row" style={{ flexWrap: 'wrap', gap: '4px' }}>
                            {c.activeEffects!.map((ef) => (
                              <span key={ef.id} className="tag tag-cyan">{formatActiveUnitEffect(ef)}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {activeSheet === 'qa' && <BeatPromptsPanel beat={beat} isDm={true} />}

              {activeSheet === 'loot' && (
                <div className="stack-form">
                  {(beat.treasures || []).map((t) => (
                    <div key={t.id} className="item-card">
                      <div className="item-card-top">
                        <strong>{t.name} <span className="tag tag-gold">{t.category || 'treasure'}</span></strong>
                        <span className="small">{[t.gold ? `${t.gold}G` : '', t.manaStones ? `${t.manaStones} Stones` : '', t.damageDice || ''].filter(Boolean).join(' • ') || 'Story Reward'}</span>
                      </div>
                    </div>
                  ))}
                  {(arena.chests || []).map((c) => (
                    <div key={c.id} className="item-card">
                      <div className="item-card-top">
                        <strong>{c.name} <span className={`tag ${c.opened ? 'tag-cyan' : 'tag-gold'}`}>{c.opened ? 'OPENED' : c.tier}</span></strong>
                        <span className="small">{[c.gold ? `${c.gold}G` : '', c.manaStones ? `${c.manaStones} Stones` : '', c.itemName || ''].filter(Boolean).join(', ') || 'Empty'}</span>
                      </div>
                    </div>
                  ))}
                  {npcTokens.map((n) => (
                    <div key={n.id} className="item-card">
                      <div className="item-card-top">
                        <strong>{n.name} <span className="tag tag-green">{n.npcRole || 'NPC'}</span></strong>
                        <span className="small">{n.dialogue || 'NPC in scene'}</span>
                      </div>
                    </div>
                  ))}
                  {lootCount === 0 && <div className="muted small">No chests, treasures, or NPCs in this beat.</div>}

                  <hr style={{ borderColor: 'rgba(148,163,184,0.16)', width: '100%' }} />
                  <form
                    className="stack-form"
                    onSubmit={async (ev) => {
                      ev.preventDefault();
                      if (!toastMsg.trim()) return;
                      await sendAction('broadcast_toast', {
                        title: 'SYSTEM NOTICE',
                        category: toastCat,
                        target: toastTarget,
                        message: toastMsg.trim(),
                      });
                      setToastMsg('');
                    }}
                  >
                    <strong className="small">Broadcast Notice to Adventurers</strong>
                    <div className="grid-2">
                      <select value={toastTarget} onChange={(e) => setToastTarget(e.target.value)}>
                        <option value="all">All Adventurers</option>
                        {chars.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                      <select value={toastCat} onChange={(e) => setToastCat(e.target.value)}>
                        <option value="info">System Notice</option>
                        <option value="combat">Combat Alert</option>
                        <option value="warning">Warning / Trap</option>
                        <option value="loot">Reward / Loot</option>
                      </select>
                    </div>
                    <div className="btn-row" style={{ gap: '6px' }}>
                      <input type="text" placeholder="Message to Adventurers..." style={{ flex: 1 }} value={toastMsg} onChange={(e) => setToastMsg(e.target.value)} />
                      <button type="submit" className="btn btn-sm btn-cyan">Send</button>
                    </div>
                  </form>
                </div>
              )}

              {activeSheet === 'scene' && (
                <div className="stack-form">
                  {beat.narration ? (
                    <div id="beat-detail-narration" className="story-narration">{beat.narration}</div>
                  ) : (
                    <div className="muted small">No narration text set for this beat.</div>
                  )}
                  {beat.dmSecret && (
                    <div id="beat-detail-secret" className="story-secret">
                      <strong>DM Secret:</strong> {beat.dmSecret}
                    </div>
                  )}
                </div>
              )}

              {activeSheet === 'tools' && (
                <div className="dmhud-tools-grid">
                  <button
                    type="button"
                    className={`btn btn-sm ${beat.presented ? 'btn-outline' : 'btn-cyan'}`}
                    onClick={() =>
                      void sendAction('story_action', {
                        subAction: beat.presented ? 'hide_beat' : 'present_beat',
                        beatId: beat.id,
                      })
                    }
                  >
                    {beat.presented ? 'Hide from Adventurers' : 'Present to Adventurers'}
                  </button>
                  <button
                    type="button"
                    id="btn-beat-detail-edit"
                    className="btn btn-sm btn-gold"
                    onClick={() => setActiveSheet('edit')}
                  >
                    Edit Beat
                  </button>
                  <button
                    type="button"
                    id="btn-beat-detail-open-map"
                    className="btn btn-sm btn-cyan"
                    onClick={() => {
                      setActiveSheet('none');
                      onOpenMapEditor();
                    }}
                  >
                    Open Map Editor
                  </button>
                  <button
                    type="button"
                    id="btn-beat-detail-rest-spot"
                    className="btn btn-sm btn-outline"
                    disabled={isPartyInCombat(state)}
                    title={isPartyInCombat(state) ? 'Available after combat' : 'Grant Sanctuary Rest Spot (+50% HP/MP to all Adventurers)'}
                    onClick={() => void sendAction('story_action', { subAction: 'grant_rest_spot', beatId: beat.id })}
                  >
                    Rest Spot (50% HP/MP)
                  </button>
                  {beat.status !== 'resolved' && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={() =>
                        void sendAction('story_action', {
                          subAction: 'set_status',
                          beatId: beat.id,
                          status: 'resolved',
                        })
                      }
                    >
                      Resolve Beat
                    </button>
                  )}
                </div>
              )}

              {activeSheet === 'edit' && (
                <BeatEditDrawer key={beat.id} beat={beat} onClose={() => setActiveSheet('none')} />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
