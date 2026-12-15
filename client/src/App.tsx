import { Suspense, lazy, useEffect } from 'react';
import { BeatMapModal } from './components/arena/BeatMapModal';
import { AccountModal } from './components/auth/AccountModal';
import { LoginView } from './components/auth/LoginView';
import { ToastStack } from './components/common/ToastStack';
import { TokenTooltip } from './components/common/TokenTooltip';
import { AttackRollModal } from './components/modals/AttackRollModal';
import { ChestChallengeModal } from './components/modals/ChestChallengeModal';
import { ChestRevealModal } from './components/modals/ChestRevealModal';
import { CombatClashModal } from './components/modals/CombatClashModal';
import { ConsumableConfirmModal } from './components/modals/ConsumableConfirmModal';
import { DiceRollModal } from './components/modals/DiceRollModal';
import { MonsterDefeatedModal } from './components/modals/MonsterDefeatedModal';
import { NpcDialogueModal } from './components/modals/NpcDialogueModal';
import { ObserveModal } from './components/modals/ObserveModal';
import { PassiveGachaModal } from './components/modals/PassiveGachaModal';
import { PlayerDeathOverlay } from './components/modals/PlayerDeathOverlay';
import { StoryBeatFinishedModal } from './components/modals/StoryBeatFinishedModal';
import { StoryPromptModal } from './components/modals/StoryPromptModal';
import { TradeModal } from './components/modals/TradeModal';
import { TurnNotificationModal } from './components/modals/TurnNotificationModal';
import { useVtt } from './context/VttContext';

const BeatDetailView = lazy(() =>
  import('./components/arena/BeatDetailView').then((m) => ({ default: m.BeatDetailView })),
);
const DmView = lazy(() =>
  import('./components/dm/DmView').then((m) => ({ default: m.DmView })),
);
const DmCharModal = lazy(() =>
  import('./components/dm/DmCharModal').then((m) => ({ default: m.DmCharModal })),
);
const DmSessionModal = lazy(() =>
  import('./components/dm/DmSessionModal').then((m) => ({ default: m.DmSessionModal })),
);
const OnboardingView = lazy(() =>
  import('./components/onboarding/OnboardingView').then((m) => ({ default: m.OnboardingView })),
);
const PlayerView = lazy(() =>
  import('./components/player/PlayerView').then((m) => ({ default: m.PlayerView })),
);

export function App() {
  const {
    session,
    state,
    authLoading,
    connectionStatus,
    reconnectNow,
    showOnboarding,
    activeBeatDetailId,
    setActiveBeatDetailId,
  } = useVtt();

  const activeBeatExists = Boolean(
    activeBeatDetailId && state?.storyBeats?.some((b) => b.id === activeBeatDetailId),
  );
  const activeChildBeat = activeBeatDetailId
    ? state?.storyBeats?.find(
        (b) =>
          b.returnToBeatId === activeBeatDetailId &&
          b.status === 'active' &&
          b.presented &&
          b.id !== activeBeatDetailId,
      )
    : undefined;

  useEffect(() => {
    if (activeBeatDetailId && state && !activeBeatExists) {
      if (activeChildBeat) {
        setActiveBeatDetailId(activeChildBeat.id);
      } else {
        setActiveBeatDetailId(null);
      }
    }
  }, [activeBeatDetailId, activeBeatExists, activeChildBeat, setActiveBeatDetailId, state]);

  let primaryView = <LoginView />;
  if (authLoading) {
    primaryView = (
      <main className="view active">
        <div className="login-stage">
          <div className="login-shell">
            <section className="login-monolith" style={{ textAlign: 'center' }}>
              <div className="badge-tower mb-xs">TOWER SYSTEM INTERFACE</div>
              <h1 style={{ margin: '6px 0' }}>Connecting to Sovereign Spire...</h1>
              <p className="muted">Restoring authenticated session.</p>
            </section>
          </div>
        </div>
      </main>
    );
  } else if (session && state) {
    if (showOnboarding && session.role === 'player') {
      primaryView = <OnboardingView />;
    } else if (activeBeatExists) {
      primaryView = <BeatDetailView />;
    } else if (session.role === 'dm') {
      primaryView = <DmView />;
    } else {
      primaryView = <PlayerView />;
    }
  }

  const viewFallback = (
    <main className="view active">
      <div className="login-stage">
        <div className="login-shell">
          <section className="login-monolith" style={{ textAlign: 'center' }}>
            <div className="badge-tower mb-xs">TOWER SYSTEM INTERFACE</div>
            <h1 style={{ margin: '6px 0' }}>Loading Interface...</h1>
          </section>
        </div>
      </div>
    </main>
  );

  return (
    <>
      {session && connectionStatus !== 'connected' && (
        <div
          className={`connection-banner ${connectionStatus === 'offline' ? 'is-offline' : 'is-reconnecting'}`}
          role="status"
          aria-live="polite"
        >
          <span className="connection-dot" aria-hidden="true" />
          <span>
            {connectionStatus === 'offline'
              ? 'Offline — waiting for network…'
              : 'Reconnecting to Tower live sync…'}
          </span>
          <button type="button" className="btn btn-xs btn-ghost" onClick={reconnectNow}>
            Sync Now
          </button>
        </div>
      )}
      <Suspense fallback={viewFallback}>{primaryView}</Suspense>
      <AccountModal />
      <BeatMapModal />
      <AttackRollModal />
      <ChestChallengeModal />
      <ChestRevealModal />
      <CombatClashModal />
      <ConsumableConfirmModal />
      <DiceRollModal />
      <MonsterDefeatedModal />
      <NpcDialogueModal />
      <ObserveModal />
      <PassiveGachaModal />
      <PlayerDeathOverlay />
      <StoryBeatFinishedModal />
      <StoryPromptModal />
      <TradeModal />
      <TurnNotificationModal />
      {session?.role === 'dm' && (
        <Suspense fallback={null}>
          <DmCharModal />
          <DmSessionModal />
        </Suspense>
      )}
      <ToastStack />
      <TokenTooltip />
    </>
  );
}
