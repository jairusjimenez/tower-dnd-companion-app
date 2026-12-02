import { useEffect, useRef, useState } from 'react';
import { isCombatBeat } from '@shared/index';
import { useVtt } from '../../context/VttContext';

interface TurnNotice {
  key: string;
  combatantName: string;
  combatantType: 'player' | 'monster' | string;
  round: number;
  beatTitle: string;
  floor: number;
}

export function TurnNotificationModal() {
  const {
    session,
    state,
    activeBeatDetailId,
    arenaFxBusy,
    attackRollRequest,
    combatClashOpen,
    defeatedMonster,
  } = useVtt();
  const [notice, setNotice] = useState<TurnNotice | null>(null);
  const lastTurnKeyRef = useRef<string | null>(null);

  const isDm = session?.role === 'dm';
  const myCharId = session?.characterId || null;

  // Scope strictly to the beat currently open in View Beat (never pop up outside beats)
  const currentBeat =
    state && activeBeatDetailId
      ? (state.storyBeats || []).find((b) => b.id === activeBeatDetailId)
      : undefined;

  const isActiveCombatBeat = Boolean(
    currentBeat &&
      isCombatBeat(currentBeat) &&
      currentBeat.status !== 'resolved' &&
      currentBeat.status !== 'failed' &&
      ((currentBeat.arena?.tokens || []).some((t) => t.type === 'monster') || (currentBeat.encounters || []).length > 0),
  );

  const combat = state?.combat;
  const activeCombatant =
    combat && Array.isArray(combat.combatants) && combat.combatants.length > 0
      ? combat.combatants[combat.turnIndex] || combat.combatants[0]
      : undefined;

  const beatHasActiveCombatant = Boolean(
    activeCombatant &&
      (!currentBeat?.arena?.tokens?.length ||
        currentBeat.arena.tokens.some((t) => t.id === activeCombatant.id)),
  );

  const turnKey =
    activeCombatant && combat
      ? `${combat.round || 1}-${combat.turnIndex || 0}-${activeCombatant.id}`
      : null;

  useEffect(() => {
    if (!session || !state || !activeBeatDetailId || !currentBeat || !isActiveCombatBeat) {
      setNotice(null);
      return;
    }
    if (!activeCombatant || !beatHasActiveCombatant || !turnKey) return;

    if (lastTurnKeyRef.current === turnKey) return;
    lastTurnKeyRef.current = turnKey;

    // Player's turn is up -> Show modal on that Player's screen: "It is now your turn"
    if (!isDm && activeCombatant.type === 'player' && myCharId && activeCombatant.id === myCharId) {
      setNotice({
        key: turnKey,
        combatantName: activeCombatant.name,
        combatantType: 'player',
        round: combat?.round || 1,
        beatTitle: currentBeat.title,
        floor: currentBeat.floor || 1,
      });
      return;
    }

    // Monster's turn is up -> Show banner on the DM's screen: "It's your turn to act"
    if (isDm && activeCombatant.type === 'monster') {
      setNotice({
        key: turnKey,
        combatantName: activeCombatant.name,
        combatantType: 'monster',
        round: combat?.round || 1,
        beatTitle: currentBeat.title,
        floor: currentBeat.floor || 1,
      });
    }
  }, [
    session,
    state,
    activeBeatDetailId,
    isActiveCombatBeat,
    activeCombatant,
    beatHasActiveCombatant,
    turnKey,
    currentBeat,
    isDm,
    myCharId,
    combat?.round,
  ]);

  useEffect(() => {
    if (!notice?.key) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice?.key]);

  if (
    !session ||
    !state ||
    !activeBeatDetailId ||
    !currentBeat ||
    !isCombatBeat ||
    !notice ||
    arenaFxBusy ||
    Boolean(attackRollRequest) ||
    combatClashOpen ||
    Boolean(defeatedMonster)
  ) {
    return null;
  }

  const isMonsterTurn = notice.combatantType === 'monster';
  const borderColor = isMonsterTurn ? '#ef4444' : '#38bdf8';
  const glowColor = isMonsterTurn ? 'rgba(239, 68, 68, 0.35)' : 'rgba(56, 189, 248, 0.35)';

  return (
    <div id="turn-notification-modal" className="turn-banner-floating-wrap" aria-live="polite">
      <div
        className="modal-card turn-banner-floating-card"
        style={{
          border: `1.5px solid ${borderColor}`,
          boxShadow: `0 12px 32px rgba(2, 6, 23, 0.72), 0 0 24px ${glowColor}`,
          cursor: 'pointer',
        }}
        onClick={() => setNotice(null)}
      >
        <div className="panel-header" style={{ marginBottom: '6px' }}>
          <div className="btn-row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: '5px' }}>
            <span className={`tag ${isMonsterTurn ? 'tag-crimson' : 'tag-cyan'}`}>
              {isMonsterTurn ? 'MONSTER TURN' : 'YOUR TURN'}
            </span>
            <span className="tag tag-gold">ROUND {notice.round}</span>
            <span className="tag tag-purple">{notice.floor}F</span>
          </div>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            onClick={(e) => {
              e.stopPropagation();
              setNotice(null);
            }}
          >
            Dismiss
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '10px 12px',
            background: isMonsterTurn ? 'rgba(127, 29, 29, 0.42)' : 'rgba(12, 74, 110, 0.42)',
            border: `1px solid ${borderColor}`,
            borderRadius: '10px',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              className="small"
              style={{
                fontWeight: 800,
                letterSpacing: '0.05em',
                color: isMonsterTurn ? '#fca5a5' : '#7dd3fc',
              }}
            >
              {notice.combatantName}
            </div>
            <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#f8fafc' }}>
              {isMonsterTurn ? "Monster's turn to act" : 'It is now your turn'}
            </div>
          </div>
          <span className="small muted" style={{ whiteSpace: 'nowrap' }}>
            Tap to hide
          </span>
        </div>
      </div>
    </div>
  );
}
