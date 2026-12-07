import { useMemo, useState } from 'react';
import type {
  SettlementBuildProject,
  SettlementBuildRole,
  StoryBeat,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';

interface SettlementBuildViewProps {
  beat: StoryBeat;
  isDm: boolean;
  onClose: () => void;
}

const ROLE_CARDS: Array<{
  role: SettlementBuildRole;
  icon: string;
  label: string;
  sub: string;
}> = [
  {
    role: 'gather',
    icon: '🪓',
    label: 'Gather Materials',
    sub: '+1–3 Mats · Ambush risk',
  },
  {
    role: 'build',
    icon: '🔨',
    label: 'Build Structure',
    sub: 'Uses 1 Mat · Advances priority',
  },
  {
    role: 'defend',
    icon: '🛡️',
    label: 'Defend Camp',
    sub: 'Shields gatherers & base',
  },
];

export function SettlementBuildView({ beat, isDm, onClose }: SettlementBuildViewProps) {
  const { state, session, sendAction, pushLocalToast, setActiveBeatDetailId } = useVtt();
  const [busy, setBusy] = useState(false);
  const [dmCharId, setDmCharId] = useState<string>('');
  const [showLog, setShowLog] = useState(true);
  const [showAdjust, setShowAdjust] = useState(false);

  const sb = beat.settlementBuild;
  const deities = state?.deities || [];
  const partyChars = useMemo(
    () =>
      Object.values(state?.characters || {}).filter(
        (c) => Number(c.hp ?? 1) > 0 && !c.name.toLowerCase().includes('test'),
      ),
    [state?.characters],
  );
  const allChars = useMemo(() => Object.values(state?.characters || {}), [state?.characters]);
  const actingCharId = !isDm ? session?.characterId || '' : dmCharId || partyChars[0]?.id || allChars[0]?.id || '';

  const projects = sb?.projects || [];
  const allProjectsComplete = projects.length > 0 && projects.every((p) => p.status === 'completed');
  const myPendingAction = actingCharId ? sb?.pendingActions?.[actingCharId] : undefined;
  const myPriorityVote = actingCharId ? sb?.priorityVotes?.[actingCharId] : undefined;
  const myDeityVote = actingCharId ? sb?.deityVotes?.[actingCharId] : undefined;
  const pendingList = Object.values(sb?.pendingActions || {});
  const participantList = useMemo(
    () => Object.values(sb?.participants || {}).sort((a, b) => b.xpEarned - a.xpEarned),
    [sb?.participants],
  );

  if (!sb) {
    return (
      <div className="panel card-glow-gold" style={{ padding: 16 }}>
        <div className="panel-head">
          <h3>{beat.title}</h3>
          <button type="button" className="btn btn-xs btn-outline" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="muted">Settlement Build data is not initialized for this beat yet.</p>
      </div>
    );
  }

  const runSbAction = async (subAction: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      const res = await sendAction('settlement_build_action', {
        subAction,
        beatId: beat.id,
        ...extra,
      });
      if (!res?.ok) {
        pushLocalToast({
          title: 'ACTION BLOCKED',
          message: String(res?.error || 'Could not update Settlement Build.'),
          category: 'warning',
        });
      }
      return res;
    } finally {
      setBusy(false);
    }
  };

  const countVotesFor = (projectId: string) =>
    Object.values(sb.priorityVotes || {}).filter((id) => id === projectId).length;

  const isResolved = beat.status === 'resolved';
  const threatPct = Math.max(0, Math.min(100, Number(sb.threatLevel || 0)));

  return (
    <div className="sb-shell" data-testid="settlement-build-view">
      <div className="sb-header">
        <div className="sb-header-top">
          <div>
            <div className="sb-kicker">
              <span className="tag tag-gold">{beat.floor}F SETTLEMENT FOUNDING</span>
              <span className="tag tag-cyan">Round {sb.round}</span>
              {isResolved && <span className="tag tag-emerald">ESTABLISHED</span>}
            </div>
            <h3 className="sb-title">{sb.settlementName}</h3>
          </div>
          <button type="button" className="btn btn-xs btn-outline" onClick={onClose}>
            Back
          </button>
        </div>

        {beat.narration && <p className="sb-narration">{beat.narration}</p>}

        <div className="sb-metrics">
          <div className="sb-metric-pill">
            <span>🧱 Materials</span>
            <strong>{sb.materials}</strong>
          </div>
          <div className="sb-metric-pill">
            <span>⛺ Integrity</span>
            <strong>
              {sb.campIntegrity}/{sb.maxCampIntegrity}
            </strong>
          </div>
          <div className="sb-metric-pill sb-metric-threat">
            <div className="sb-threat-row">
              <span>⚠️ Night Threat</span>
              <strong>{threatPct}%</strong>
            </div>
            <div className="sb-threat-bar">
              <div className="sb-threat-fill" style={{ width: `${threatPct}%` }} />
            </div>
          </div>
        </div>
      </div>

      {sb.pendingSkirmishAlert && !sb.activeSkirmishBeatId && !isResolved && (
        <div className="sb-alert-banner">
          <div>
            <strong>⚔️ {sb.pendingSkirmishAlert.reason}</strong>
            <div className="muted" style={{ fontSize: '0.82rem' }}>
              Round {sb.pendingSkirmishAlert.triggeredRound} · Threat Power {sb.pendingSkirmishAlert.threatScore}
            </div>
          </div>
          {isDm && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={busy}
              onClick={async () => {
                const res = await runSbAction('launch_skirmish', { count: 2 });
                const combatBeat = (res as { combatBeat?: { id?: string } } | undefined)?.combatBeat;
                if (combatBeat?.id) setActiveBeatDetailId(combatBeat.id);
              }}
            >
              ⚔️ Launch Tactical Skirmish
            </button>
          )}
        </div>
      )}

      {sb.activeSkirmishBeatId && (
        <div className="sb-alert-banner">
          <div>
            <strong>⚔️ Active Tactical Skirmish in Progress</strong>
            <div className="muted" style={{ fontSize: '0.82rem' }}>
              Defeat the raiding mobs on the grid to return to {sb.settlementName}.
            </div>
          </div>
          {isDm && (
            <button
              type="button"
              className="btn btn-xs btn-outline"
              disabled={busy}
              onClick={() => runSbAction('return_to_settlement_build')}
            >
              Return to Camp
            </button>
          )}
        </div>
      )}

      <section className="sb-section">
        <div className="sb-section-head">
          <h4>🏗️ Structures (Tap to Vote Priority)</h4>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            {projects.filter((p) => p.status === 'completed').length}/{projects.length} Complete
          </span>
        </div>

        <div className="sb-projects-grid">
          {projects.map((proj: SettlementBuildProject) => {
            const isPriority = sb.activePriorityProjectId === proj.id && proj.status !== 'completed';
            const isMyVote = myPriorityVote === proj.id;
            const votes = countVotesFor(proj.id);
            const pct = Math.min(100, Math.round((proj.progress / Math.max(1, proj.requiredWork)) * 100));

            return (
              <div
                key={proj.id}
                className={`sb-project-card ${proj.status === 'completed' ? 'is-complete' : ''} ${isPriority ? 'is-priority' : ''}`}
              >
                <div className="sb-project-head">
                  <div>
                    <strong>{proj.name}</strong>
                    {isPriority && <span className="tag tag-gold" style={{ marginLeft: 6 }}>PRIORITY</span>}
                    {proj.status === 'completed' && (
                      <span className="tag tag-emerald" style={{ marginLeft: 6 }}>
                        BUILT
                      </span>
                    )}
                  </div>
                  <span className="sb-progress-num">
                    {proj.progress}/{proj.requiredWork}
                  </span>
                </div>

                {proj.description && <p className="sb-project-desc">{proj.description}</p>}

                <div className="sb-progress-bar">
                  <div className="sb-progress-fill" style={{ width: `${pct}%` }} />
                </div>

                <div className="sb-project-actions">
                  {proj.status !== 'completed' && !isResolved && (
                    <button
                      type="button"
                      className={`btn btn-xs ${isMyVote ? 'btn-gold' : 'btn-outline'}`}
                      disabled={busy || !actingCharId}
                      onClick={() =>
                        runSbAction('vote_priority', {
                          projectId: proj.id,
                          characterId: actingCharId,
                        })
                      }
                    >
                      {isMyVote ? `★ Voted (${votes})` : `Vote Priority (${votes})`}
                    </button>
                  )}
                  {isDm && proj.status !== 'completed' && !isPriority && !isResolved && (
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      disabled={busy}
                      onClick={() => runSbAction('dm_set_priority', { projectId: proj.id })}
                    >
                      Set Priority
                    </button>
                  )}
                </div>

                {proj.requiresDeityChoice && (
                  <div className="sb-deity-box">
                    <div className="sb-deity-label">
                      <span>✨ Deity of Choice:</span>
                      <strong>{proj.chosenDeityName || 'Undecided'}</strong>
                    </div>
                    {deities.length > 0 && !isResolved && (
                      <select
                        className="form-control sb-deity-select"
                        aria-label="Vote Deity of Choice"
                        value={myDeityVote || proj.chosenDeityId || ''}
                        disabled={busy || !actingCharId}
                        onChange={(e) => {
                          const deityId = e.target.value;
                          if (!deityId) return;
                          if (isDm && !dmCharId) {
                            void runSbAction('dm_set_deity', { deityId });
                          } else {
                            void runSbAction('vote_deity', { deityId, characterId: actingCharId });
                          }
                        }}
                      >
                        <option value="">-- Choose Patron Deity --</option>
                        {deities.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.domain})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {!isResolved && (
        <section className="sb-section">
          <div className="sb-section-head">
            <h4>🎯 Round {sb.round} Role Selection</h4>
            {isDm && allChars.length > 0 && (
              <select
                className="form-control sb-dm-char-select"
                aria-label="Act as Adventurer"
                value={actingCharId}
                onChange={(e) => setDmCharId(e.target.value)}
              >
                {allChars.map((c) => (
                  <option key={c.id} value={c.id}>
                    Act as: {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="sb-role-grid">
            {ROLE_CARDS.map((card) => {
              const selected = myPendingAction?.role === card.role;
              const subText =
                card.role === 'build' && sb.materials === 0
                  ? '0 Mats → scavenges +1 Mat'
                  : card.sub;
              return (
                <button
                  key={card.role}
                  type="button"
                  className={`sb-role-btn ${selected ? 'is-selected' : ''}`}
                  disabled={busy || !actingCharId}
                  onClick={() =>
                    runSbAction('submit_action', {
                      role: card.role,
                      characterId: actingCharId,
                    })
                  }
                >
                  <span className="sb-role-icon">{card.icon}</span>
                  <strong>{card.label}</strong>
                  <span>{subText}</span>
                </button>
              );
            })}
          </div>

          <div className="sb-locked-roster">
            <span className="muted" style={{ fontSize: '0.8rem' }}>
              Locked in ({pendingList.length}):
            </span>
            {pendingList.length === 0 ? (
              <span className="muted" style={{ fontSize: '0.8rem' }}>
                Waiting for Adventurers to pick Gather, Build, or Defend...
              </span>
            ) : (
              pendingList.map((act) => (
                <span key={act.characterId} className="tag tag-cyan">
                  {act.characterName}: {act.role.toUpperCase()}
                </span>
              ))
            )}
          </div>
        </section>
      )}

      {isDm && (
        <section className="sb-dm-bar">
          {!isResolved && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-cyan"
                disabled={busy || pendingList.length === 0}
                onClick={() => runSbAction('resolve_round')}
              >
                ▶ Resolve Round {sb.round}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                disabled={busy}
                onClick={async () => {
                  const res = await runSbAction('launch_skirmish', { count: 2 });
                  const combatBeat = (res as { combatBeat?: { id?: string } } | undefined)?.combatBeat;
                  if (combatBeat?.id) setActiveBeatDetailId(combatBeat.id);
                }}
              >
                ⚔️ Launch Skirmish
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setShowAdjust((v) => !v)}
              >
                Adjust
              </button>
              <button
                type="button"
                className={`btn btn-sm ${allProjectsComplete ? 'btn-gold' : 'btn-outline'}`}
                disabled={busy}
                onClick={() => runSbAction('complete_build')}
              >
                ✅ Establish Settlement
              </button>
            </>
          )}
        </section>
      )}

      {isDm && showAdjust && !isResolved && (
        <div className="sb-adjust-row">
          <button
            type="button"
            className="btn btn-xs btn-outline"
            disabled={busy}
            onClick={() => runSbAction('dm_adjust_state', { materials: sb.materials + 2 })}
          >
            +2 Mats
          </button>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            disabled={busy}
            onClick={() => runSbAction('dm_adjust_state', { materials: Math.max(0, sb.materials - 1) })}
          >
            -1 Mat
          </button>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            disabled={busy}
            onClick={() => runSbAction('dm_adjust_state', { threatLevel: 0 })}
          >
            Reset Threat
          </button>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            disabled={busy}
            onClick={() => runSbAction('dm_adjust_state', { campIntegrity: sb.maxCampIntegrity })}
          >
            Restore Integrity
          </button>
        </div>
      )}

      <section className="sb-section">
        <div className="sb-section-head">
          <h4>📜 Round Log &amp; Participation XP</h4>
          <button type="button" className="btn btn-xs btn-outline" onClick={() => setShowLog((v) => !v)}>
            {showLog ? 'Hide' : 'Show'}
          </button>
        </div>

        {showLog && (
          <div className="sb-log-split">
            <div className="sb-log-list">
              {(sb.roundLog || []).length === 0 ? (
                <p className="muted" style={{ fontSize: '0.84rem' }}>
                  No rounds resolved yet.
                </p>
              ) : (
                [...(sb.roundLog || [])].reverse().map((r) => (
                  <div key={r.round} className="sb-log-card">
                    <div className="sb-log-head">
                      <strong>Round {r.round}</strong>
                      <span className="muted">
                        +{r.materialsGained} Mats · +{r.buildProgressAdded} Build · {r.campDefense} Def
                      </span>
                    </div>
                    {r.clashSummary && <div className="sb-log-clash">⚔️ {r.clashSummary}</div>}
                    <ul className="sb-log-entries">
                      {r.entries.map((e) => (
                        <li key={`${r.round}-${e.characterId}`}>
                          <strong>{e.characterName}</strong> ({e.role}) — d20:{e.d20}
                          {e.mod >= 0 ? `+${e.mod}` : e.mod}={e.total} vs DC {e.dc}: {e.effectSummary} ·{' '}
                          <span className="tag tag-gold">+{e.xpAwarded} XP</span>
                          {e.hpDelta ? <span className="tag tag-danger"> {e.hpDelta} HP</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>

            {participantList.length > 0 && (
              <div className="sb-xp-board">
                <h5>Participation XP</h5>
                {participantList.map((p) => (
                  <div key={p.characterId} className="sb-xp-row">
                    <span>
                      <strong>{p.characterName}</strong> ({p.gatherCount}G / {p.buildCount}B / {p.defendCount}D{p.skirmishCount > 0 ? ` / ${p.skirmishCount}S` : ''})
                    </span>
                    <span className="tag tag-gold">{p.xpEarned} XP</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
