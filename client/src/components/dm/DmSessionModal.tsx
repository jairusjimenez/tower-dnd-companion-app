import { useEffect, useState } from 'react';
import { getPartyFloor } from '@shared/index';
import { useVtt } from '../../context/VttContext';

const PAUSE_BANNER_PRESETS = [
  { id: 'break', label: '☕ 10-Min Break', text: 'Taking a quick 10-minute break — stretch and grab water!' },
  { id: 'food', label: '🍽️ Food Break', text: 'Paused for a food break. Back in 20 minutes!' },
  { id: 'prep', label: '🛠️ Prepping Floor', text: 'The DM is preparing the next Floor encounter. Stand by!' },
  { id: 'between', label: '📅 Between Sessions', text: 'Session concluded! Waiting for the Dungeon Master to start the next session.' },
] as const;

export function DmSessionModal() {
  const { dmSessionModalOpen, setDmSessionModalOpen, state, sendAction, pushLocalToast } = useVtt();
  const [title, setTitle] = useState(state?.session?.title || '');
  const [pausedMessage, setPausedMessage] = useState(state?.session?.pausedMessage || '');
  const [incrementSession, setIncrementSession] = useState(false);

  useEffect(() => {
    if (dmSessionModalOpen && state?.session) {
      setTitle(state.session.title || '');
      setPausedMessage(state.session.pausedMessage || '');
      setIncrementSession(false);
    }
  }, [dmSessionModalOpen, state?.session?.title, state?.session?.pausedMessage]);

  if (!dmSessionModalOpen || !state) return null;

  const isLive = state.session?.status === 'active';
  const sessionNum = Number(state.session?.sessionNumber || 1);
  const partyCount = Object.keys(state.characters || {}).length;
  const activatedCount = Object.values(state.playerAccounts || {}).filter((a) => a.activated).length;
  const partyFloor = getPartyFloor(state as Parameters<typeof getPartyFloor>[0]);
  const liveBeat = (state.storyBeats || []).find((b) => b.presented && b.status !== 'resolved') || null;
  const activeLawsCount = (state.mechanics?.activeLaws || []).length;

  const hasUnsavedEdits =
    title.trim() !== (state.session?.title || '').trim() ||
    pausedMessage.trim() !== (state.session?.pausedMessage || '').trim();

  const handleControl = async (action: 'start' | 'stop' | 'update') => {
    const res = await sendAction<{ ok?: boolean }>('session_control', {
      action,
      title: title.trim() || state.session.title,
      pausedMessage: pausedMessage.trim() || state.session.pausedMessage,
      incrementSession: action === 'start' ? incrementSession : false,
    });
    if (action === 'update') {
      if (res?.ok) {
        pushLocalToast({
          title: 'SESSION DETAILS SAVED',
          message: 'Updated Session Title and Banner without changing live status.',
          category: 'info',
        });
      }
      return;
    }
    setDmSessionModalOpen(false);
  };

  const handleCopyJoinLink = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    await navigator.clipboard.writeText(origin);
    pushLocalToast({
      title: 'JOIN LINK COPIED',
      message: `Copied ${origin} to clipboard.`,
      category: 'info',
    });
  };

  return (
    <div
      id="dm-session-modal"
      className="modal-backdrop session-gateway-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setDmSessionModalOpen(false);
      }}
    >
      <div className={`modal-card session-gateway-card ${isLive ? 'is-live' : 'is-paused'}`}>
        <div className="panel-header">
          <h3>Session Gateway Control</h3>
          <button
            type="button"
            className="btn btn-xs btn-outline"
            aria-label="Close Session Gateway Control"
            onClick={() => setDmSessionModalOpen(false)}
          >
            &times;
          </button>
        </div>

        <div className="stack-form mt-xs">
          {/* Status & Pre-Flight Readiness Card */}
          <div className="session-status-card">
            <div className="session-status-top">
              <span className={`session-live-badge ${isLive ? 'is-live' : 'is-paused'}`}>
                <span className="session-live-dot" aria-hidden="true" />
                {isLive ? `SESSION LIVE • #${sessionNum}` : `PAUSED / VIEW-ONLY • #${sessionNum}`}
              </span>
              <button type="button" className="btn btn-xs btn-outline" onClick={handleCopyJoinLink}>
                📋 Copy Join Link
              </button>
            </div>
            <div className="dm-bestiary-vitals">
              <span className="dm-loot-pill is-floor">Floor {partyFloor}F</span>
              <span className="dm-loot-pill is-trait">
                🛡️ {partyCount} Adventurers{activatedCount > 0 ? ` (${activatedCount} Active)` : ''}
              </span>
              <span className="dm-loot-pill is-gold">
                {liveBeat ? `📖 ${liveBeat.title}` : '📖 No Live Beat'}
              </span>
              {activeLawsCount > 0 && (
                <span className="dm-loot-pill is-stone">⚖️ {activeLawsCount} Tower Law{activeLawsCount > 1 ? 's' : ''}</span>
              )}
            </div>
          </div>

          <label>
            <span>Session Title</span>
            <input
              id="dm-sess-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <div className="stack-form">
            <div className="small muted">Pause Banner Presets</div>
            <div className="dm-archetype-row">
              {PAUSE_BANNER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`chip-btn ${pausedMessage === p.text ? 'active' : ''}`}
                  onClick={() => setPausedMessage(p.text)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <label>
              <span>Paused / Stopped Banner Message</span>
              <textarea
                id="dm-sess-pause-msg"
                rows={2}
                value={pausedMessage}
                onChange={(e) => setPausedMessage(e.target.value)}
              />
            </label>
          </div>

          {/* Sleek Toggle Switch Row */}
          <div
            className="session-toggle-row"
            onClick={() => setIncrementSession((prev) => !prev)}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#f8fafc' }}>
                Advance to Session #{sessionNum + 1} on Start
              </div>
              <div className="small muted">Increments the session counter when starting</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={incrementSession}
              aria-label="Increment Session Number when starting"
              className={`session-switch ${incrementSession ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setIncrementSession((prev) => !prev);
              }}
            >
              <span className="session-switch-thumb" />
            </button>
          </div>

          <button
            type="button"
            className="btn btn-outline"
            disabled={!hasUnsavedEdits}
            onClick={() => handleControl('update')}
          >
            Save Title &amp; Banner (Keep Current Status)
          </button>

          <div className="session-gateway-actions">
            <button
              type="button"
              id="btn-sess-start"
              className="btn btn-cyan"
              onClick={() => handleControl('start')}
            >
              ▶ Start Session
            </button>
            <button
              type="button"
              id="btn-sess-stop"
              className="btn btn-danger"
              onClick={() => handleControl('stop')}
            >
              ⏸ Stop / Pause
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
