import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  isFreshPartyNavigation,
  type AttackArea,
  type Character,
  type ChestLootSummary,
  type EquipmentItem,
  type FilteredGameState,
  type InventoryItem,
  type MapToken,
  type Monster,
  type MonsterDefeatSummary,
  type RollLogEntry,
  type SessionIdentity,
  type ToastMessage,
  type TokenIconId,
} from '@shared/index';
export { isFreshPartyNavigation } from '@shared/index';
import { apiFetch, sendGameAction } from '../services/api';

export interface NpcDialogueState {
  beatId: string;
  tokenId: string;
  npcName: string;
  npcRole: string;
  iconId?: TokenIconId;
  dialogue: string;
  rewardType?: MapToken['rewardType'];
  rewardXp?: number;
  rewardGold?: number;
  rewardItemName?: string;
  rewardSkillDesc?: string;
  rewardClaimed?: boolean;
  claimedNotes?: string[];
}

export interface ObserveResultState {
  kind: 'monster' | 'player' | 'npc' | 'chest' | 'terrain';
  title: string;
  subtitle?: string;
  x: number;
  y: number;
  iconId?: TokenIconId;
  monster?: Monster | null;
  weakSpotFound?: boolean;
  successChancePct?: number;
  rollPct?: number;
  bonusDamage?: number;
  bonusCritDamage?: number;
  floor?: number;
  player?: Character | null;
  npcRole?: string;
  dialogue?: string;
  chestName?: string;
  chestTier?: string;
  chestOpened?: boolean;
  terrainType?: string;
  description?: string;
  rollTotal?: number;
  rollFormula?: string;
}

export interface AttackRollOutcome {
  rawRoll: number;
  attackBonus: number;
  totalHit: number;
  targetAc: number;
  isCrit: boolean;
  isFumble: boolean;
  isHit: boolean;
}

export interface AttackRollRequest {
  monTok: MapToken;
  me: Character;
  wep: EquipmentItem | null;
  beatId: string;
  attackArea?: AttackArea;
  attackAreaModifier?: number;
  skillId?: string;
  skillName?: string;
  diceFormulaOverride?: string;
  damageTypeOverride?: string;
  isSkill?: boolean;
  spell?: import('@shared/index').Spell | null;
  isSelfSpell?: boolean;
  targetCharacterId?: string | null;
  targetCharacterName?: string | null;
  healFormula?: string;
  effectSpec?: import('@shared/index').UnitEffectSpec | null;
  onComplete: (outcome: AttackRollOutcome | null) => void;
}

interface VttContextValue {
  session: SessionIdentity | null;
  state: FilteredGameState | null;
  authLoading: boolean;
  connectionStatus: 'connected' | 'reconnecting' | 'offline';
  reconnectNow: () => void;
  showOnboarding: boolean;
  setShowOnboarding: (v: boolean) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushLocalToast: (toast: Partial<ToastMessage> & { message: string }) => void;
  latestStatus: { title: string; message: string; category: string; timestamp: string } | null;
  refreshState: () => Promise<void>;
  enterSession: (newSession: SessionIdentity, opts?: { showOnboarding?: boolean; preserveBeat?: boolean }) => Promise<void>;
  updateSessionIdentity: (nextSession: SessionIdentity) => void;
  logout: () => Promise<void>;
  sendAction: <T = Record<string, unknown>>(
    type: string,
    payload?: Record<string, unknown>,
    opts?: { throwOnError?: boolean },
  ) => Promise<T | undefined>;
  activeBeatDetailId: string | null;
  setActiveBeatDetailId: (id: string | null) => void;
  lastAutoOpenedBeatId: string | null;
  setLastAutoOpenedBeatId: (id: string | null) => void;
  activeBeatMapId: string | null;
  setActiveBeatMapId: (id: string | null) => void;
  accountModalOpen: boolean;
  setAccountModalOpen: (v: boolean) => void;
  dmCharModalId: string | null;
  setDmCharModalId: (id: string | null) => void;
  dmSessionModalOpen: boolean;
  setDmSessionModalOpen: (v: boolean) => void;
  tradeItemId: string | null;
  setTradeItemId: (id: string | null) => void;
  pendingConsumableUse: { characterId: string; item: InventoryItem } | null;
  setPendingConsumableUse: (req: { characterId: string; item: InventoryItem } | null) => void;
  attackRollRequest: AttackRollRequest | null;
  requestAttackRoll: (req: Omit<AttackRollRequest, 'onComplete'>) => Promise<AttackRollOutcome | null>;
  combatClashOpen: boolean;
  setCombatClashOpen: (v: boolean) => void;
  arenaFxBusy: boolean;
  setArenaFxBusy: (v: boolean) => void;
  gachaModalOpen: boolean;
  setGachaModalOpen: (v: boolean) => void;
  gachaSpinData: Record<string, unknown> | null;
  setGachaSpinData: (d: Record<string, unknown> | null) => void;
  defeatedMonster: MonsterDefeatSummary | null;
  setDefeatedMonster: (d: MonsterDefeatSummary | null) => void;
  chestReveal: ChestLootSummary | null;
  setChestReveal: (c: ChestLootSummary | null) => void;
  activeChestChallenge: { beatId: string; chestId: string } | null;
  setActiveChestChallenge: (c: { beatId: string; chestId: string } | null) => void;
  activePromptModal: { beatId: string; promptId: string } | null;
  setActivePromptModal: (m: { beatId: string; promptId: string } | null) => void;
  activeNpcDialogue: NpcDialogueState | null;
  setActiveNpcDialogue: (d: NpcDialogueState | null) => void;
  activeObserveResult: ObserveResultState | null;
  setActiveObserveResult: (r: ObserveResultState | null) => void;
  diceRollModal: RollLogEntry | null;
  setDiceRollModal: (r: RollLogEntry | null) => void;
  tooltip: { tok: Partial<MapToken>; x: number; y: number } | null;
  showTooltip: (tok: Partial<MapToken>, x: number, y: number) => void;
  hideTooltip: () => void;
  closeAllGameplayModals: () => void;
  setUnsavedDraft: (key: string, dirty: boolean) => void;
  requestedNavTab: string | null;
  setRequestedNavTab: (tab: string | null) => void;
  requestedSettlementId: string | null;
  setRequestedSettlementId: (id: string | null) => void;
}

const VttContext = createContext<VttContextValue | null>(null);

const STORED_BEAT_KEY = 'tower_active_beat_id';

function readStoredBeatId(): string | null {
  try {
    return window.sessionStorage.getItem(STORED_BEAT_KEY) || null;
  } catch {
    return null;
  }
}

function writeStoredBeatId(id: string | null): void {
  try {
    if (id) {
      window.sessionStorage.setItem(STORED_BEAT_KEY, id);
    } else {
      window.sessionStorage.removeItem(STORED_BEAT_KEY);
    }
  } catch {
    // Ignore storage quota/security errors
  }
}

export function useVtt(): VttContextValue {
  const ctx = useContext(VttContext);
  if (!ctx) throw new Error('useVtt must be used within VttProvider');
  return ctx;
}

export function VttProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<SessionIdentity | null>(null);
  const [state, setState] = useState<FilteredGameState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'reconnecting' | 'offline'>('connected');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [latestStatus, setLatestStatus] = useState<{ title: string; message: string; category: string; timestamp: string } | null>(null);

  const [activeBeatDetailId, setActiveBeatDetailIdRaw] = useState<string | null>(() => readStoredBeatId());
  const setActiveBeatDetailId = useCallback((id: string | null) => {
    setActiveBeatDetailIdRaw(id);
    writeStoredBeatId(id);
  }, []);
  const activeBeatIdRef = useRef<string | null>(activeBeatDetailId);
  useEffect(() => {
    activeBeatIdRef.current = activeBeatDetailId;
  }, [activeBeatDetailId]);
  const [lastAutoOpenedBeatId, setLastAutoOpenedBeatId] = useState<string | null>(null);
  const [activeBeatMapId, setActiveBeatMapId] = useState<string | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [dmCharModalId, setDmCharModalId] = useState<string | null>(null);
  const [dmSessionModalOpen, setDmSessionModalOpen] = useState(false);
  const [tradeItemId, setTradeItemId] = useState<string | null>(null);
  const [pendingConsumableUse, setPendingConsumableUse] = useState<{ characterId: string; item: InventoryItem } | null>(null);
  const [attackRollRequest, setAttackRollRequest] = useState<AttackRollRequest | null>(null);
  const [combatClashOpen, setCombatClashOpen] = useState(false);
  const [arenaFxBusy, setArenaFxBusy] = useState(false);
  const [gachaModalOpen, setGachaModalOpen] = useState(false);
  const [gachaSpinData, setGachaSpinData] = useState<Record<string, unknown> | null>(null);
  const [defeatQueue, setDefeatQueue] = useState<MonsterDefeatSummary[]>([]);
  const defeatedMonster = defeatQueue[0] ?? null;
  const setDefeatedMonster = useCallback((next: MonsterDefeatSummary | null) => {
    if (next === null) {
      setDefeatQueue((prev) => prev.slice(1));
    } else {
      setDefeatQueue((prev) => {
        if (next.id && prev.some((item) => item.id === next.id)) return prev;
        return [...prev, next];
      });
    }
  }, []);
  const [chestReveal, setChestReveal] = useState<ChestLootSummary | null>(null);
  const [activeChestChallenge, setActiveChestChallenge] = useState<{ beatId: string; chestId: string } | null>(null);
  const [activePromptModal, setActivePromptModal] = useState<{ beatId: string; promptId: string } | null>(null);
  const [activeNpcDialogue, setActiveNpcDialogue] = useState<NpcDialogueState | null>(null);
  const [activeObserveResult, setActiveObserveResult] = useState<ObserveResultState | null>(null);
  const [diceRollModal, setDiceRollModal] = useState<RollLogEntry | null>(null);
  const [tooltip, setTooltip] = useState<{ tok: Partial<MapToken>; x: number; y: number } | null>(null);
  const [requestedNavTab, setRequestedNavTab] = useState<string | null>(null);
  const [requestedSettlementId, setRequestedSettlementId] = useState<string | null>(null);

  const sseRef = useRef<EventSource | null>(null);
  const lastSseActivityRef = useRef<number>(Date.now());
  const wasDisconnectedRef = useRef<boolean>(false);
  const seenToastIdsRef = useRef<Set<string>>(new Set());
  const seenRollIdRef = useRef<string | null>(null);
  const seenDefeatIdsRef = useRef<Set<string>>(new Set());
  const seededDefeatsRef = useRef<boolean>(false);
  const unsavedDraftsRef = useRef<Set<string>>(new Set());
  const lastHandledNavIdRef = useRef<string | null>(null);
  const hydratedNavRef = useRef<boolean>(false);

  const setUnsavedDraft = useCallback((key: string, dirty: boolean) => {
    if (dirty) {
      unsavedDraftsRef.current.add(key);
    } else {
      unsavedDraftsRef.current.delete(key);
    }
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (unsavedDraftsRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const presentDefeatSummary = useCallback((summary: MonsterDefeatSummary) => {
    if (summary.id) {
      if (seenDefeatIdsRef.current.has(summary.id)) return;
      seenDefeatIdsRef.current.add(summary.id);
    }
    setDefeatQueue((prev) => {
      if (summary.id && prev.some((item) => item.id === summary.id)) return prev;
      return [...prev, summary];
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushLocalToast = useCallback((toast: Partial<ToastMessage> & { message: string }) => {
    const id = toast.id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (seenToastIdsRef.current.has(id)) return;
    seenToastIdsRef.current.add(id);

    const rawMsg = String(toast.message || '').trim();
    const displayMsg = /^SYSTEM:/i.test(rawMsg) ? rawMsg : `SYSTEM: ${rawMsg}`;
    const entry: ToastMessage = {
      id,
      timestamp: toast.timestamp || new Date().toISOString(),
      category: toast.category || 'info',
      title: toast.title || 'SYSTEM NOTICE',
      message: displayMsg,
      target: toast.target || 'all',
      sender: toast.sender || 'SYSTEM / DM',
      ...(toast.isDmBroadcast ? { isDmBroadcast: true } : {}),
    };
    setLatestStatus({
      title: entry.title,
      message: rawMsg.replace(/^SYSTEM:\s*/i, ''),
      category: entry.category,
      timestamp: entry.timestamp,
    });
    if (activeBeatIdRef.current && !toast.isDmBroadcast) {
      return;
    }
    setToasts((prev) => [entry, ...prev].slice(0, 2));
    const ttlMs = toast.isDmBroadcast || entry.category === 'combat' || entry.category === 'loot' ? 5000 : 3800;
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, ttlMs);
  }, []);

  const disconnectSse = useCallback(() => {
    if (sseRef.current) {
      sseRef.current.onerror = null;
      sseRef.current.close();
      sseRef.current = null;
    }
  }, []);

  const refreshState = useCallback(async () => {
    const data = await apiFetch<FilteredGameState>('/api/state');
    setState(data);
  }, []);

  const connectSse = useCallback(() => {
    disconnectSse();
    lastSseActivityRef.current = Date.now();
    const es = new EventSource('/api/events');
    es.onopen = () => {
      lastSseActivityRef.current = Date.now();
      setConnectionStatus('connected');
      if (wasDisconnectedRef.current) {
        wasDisconnectedRef.current = false;
        void refreshState().catch(() => {
          // Next state event will sync
        });
      }
    };
    es.onerror = () => {
      wasDisconnectedRef.current = true;
      setConnectionStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reconnecting');
    };
    es.addEventListener('ping', () => {
      lastSseActivityRef.current = Date.now();
      setConnectionStatus('connected');
    });
    es.addEventListener('state', (ev) => {
      lastSseActivityRef.current = Date.now();
      setConnectionStatus('connected');
      try {
        const next = JSON.parse((ev as MessageEvent).data) as FilteredGameState;
        setState(next);
      } catch {
        // Ignore malformed SSE payload
      }
    });
    es.addEventListener('toast', (ev) => {
      lastSseActivityRef.current = Date.now();
      try {
        const t = JSON.parse((ev as MessageEvent).data) as ToastMessage;
        pushLocalToast(t);
      } catch {
        // Ignore malformed toast payload
      }
    });
    sseRef.current = es;
  }, [disconnectSse, pushLocalToast, refreshState]);

  const reconnectNow = useCallback(() => {
    setConnectionStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reconnecting');
    connectSse();
    void refreshState()
      .then(() => setConnectionStatus('connected'))
      .catch(() => {
        // Banner remains visible until SSE/network recovers
      });
  }, [connectSse, refreshState]);

  // Live-table mobile resilience: resync state & revive SSE after phone sleep, tab switch, Wi-Fi->5G switch, or zombie sockets
  const lastResyncAtRef = useRef<number>(0);
  useEffect(() => {
    if (!session) return;
    const handleResume = (forceReconnect: boolean) => {
      const now = Date.now();
      if (now - lastResyncAtRef.current < 2000) return;
      lastResyncAtRef.current = now;
      void refreshState().catch(() => {
        // Ignore transient offline error; SSE / next resume will recover
      });
      if (forceReconnect || !sseRef.current || sseRef.current.readyState === EventSource.CLOSED) {
        connectSse();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleResume(false);
      }
    };
    const onOnline = () => {
      setConnectionStatus('reconnecting');
      handleResume(true);
    };
    const onOffline = () => {
      wasDisconnectedRef.current = true;
      setConnectionStatus('offline');
    };
    const watchdog = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnectionStatus('offline');
        return;
      }
      if (Date.now() - lastSseActivityRef.current > 45_000) {
        wasDisconnectedRef.current = true;
        setConnectionStatus('reconnecting');
        handleResume(true);
      }
    }, 15_000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [session, refreshState, connectSse]);

  const enterSession = useCallback(
    async (newSession: SessionIdentity, opts?: { showOnboarding?: boolean; preserveBeat?: boolean }) => {
      seenDefeatIdsRef.current.clear();
      seededDefeatsRef.current = false;
      hydratedNavRef.current = false;
      lastHandledNavIdRef.current = null;
      setSession(newSession);
      if (!opts?.preserveBeat) {
        setActiveBeatDetailId(null);
      }
      setLastAutoOpenedBeatId(null);
      setActiveBeatMapId(null);
      setShowOnboarding(Boolean(newSession.role === 'player' && opts?.showOnboarding));
      const data = await apiFetch<FilteredGameState>('/api/state');
      setState(data);
      connectSse();
    },
    [connectSse],
  );

  const updateSessionIdentity = useCallback((nextSession: SessionIdentity) => {
    setSession(nextSession);
  }, []);

  const logout = useCallback(async () => {
    disconnectSse();
    try {
      await apiFetch('/api/auth/logout', {});
    } catch {
      // Ignore logout network error
    }
    setSession(null);
    setState(null);
    seenDefeatIdsRef.current.clear();
    seededDefeatsRef.current = false;
    hydratedNavRef.current = false;
    lastHandledNavIdRef.current = null;
    setDefeatQueue([]);
    setShowOnboarding(false);
    setActiveBeatDetailId(null);
    setLastAutoOpenedBeatId(null);
    setActiveBeatMapId(null);
    setAccountModalOpen(false);
    setDmCharModalId(null);
    setDmSessionModalOpen(false);
    setTradeItemId(null);
    setPendingConsumableUse(null);
    setAttackRollRequest(null);
    setGachaModalOpen(false);
    setGachaSpinData(null);
  }, [disconnectSse]);

  const sendAction = useCallback(
    async <T = Record<string, unknown>>(
      type: string,
      payload: Record<string, unknown> = {},
      opts?: { throwOnError?: boolean },
    ): Promise<T | undefined> => {
      if (!session) return undefined;
      try {
        const res = await sendGameAction<T>(type, payload);
        const anyRes = res as unknown as {
          defeatSummary?: MonsterDefeatSummary | null;
          defeatSummaries?: MonsterDefeatSummary[];
          damageOutcome?: { defeatSummary?: MonsterDefeatSummary | null };
          chestLootSummary?: ChestLootSummary | null;
          chestChallengeRequired?: { beatId: string; chestId: string } | null;
          mimicAmbush?: unknown;
          roll?: RollLogEntry | null;
          beat?: { prompts?: Array<{ triggeredStatCheckResults?: Array<{ characterId: string; characterName: string; statKey: string; statMod: number; floorBonus: number; roll: number; total: number; dc: number; passed: boolean; rewardSummary?: string }> }> };
        } | undefined;
        if (Array.isArray(anyRes?.defeatSummaries) && anyRes.defeatSummaries.length > 0) {
          for (const s of anyRes.defeatSummaries) presentDefeatSummary(s);
        } else {
          const summary = anyRes?.defeatSummary || anyRes?.damageOutcome?.defeatSummary || null;
          if (summary) presentDefeatSummary(summary);
        }
        if (anyRes?.chestLootSummary) {
          setActiveChestChallenge(null);
          setChestReveal(anyRes.chestLootSummary);
        }
        if (anyRes?.chestChallengeRequired) {
          setActiveChestChallenge(anyRes.chestChallengeRequired);
        }
        if (anyRes?.mimicAmbush) {
          setActiveChestChallenge(null);
          pushLocalToast({
            title: '🦷 MIMIC AMBUSH!',
            message: 'The treasure chest sprouted fangs and turned into a Tower Mimic!',
            category: 'combat',
          });
        }
        if (anyRes?.roll) {
          seenRollIdRef.current = anyRes.roll.id;
          if (!activeBeatIdRef.current) {
            setDiceRollModal(anyRes.roll);
          }
        }
        await refreshState();
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Action failed';
        pushLocalToast({ title: 'ACTION ERROR', message: msg, category: 'warning' });
        if (opts?.throwOnError) throw err;
        return undefined;
      }
    },
    [presentDefeatSummary, pushLocalToast, refreshState, session],
  );

  // Show MonsterDefeatedModal when a monster is defeated asynchronously (e.g., via debuff DoT on turn start)
  useEffect(() => {
    if (!state) return;
    const defeats = state.recentMonsterDefeats || [];
    if (!seededDefeatsRef.current) {
      for (const d of defeats) {
        if (d.id) seenDefeatIdsRef.current.add(d.id);
      }
      seededDefeatsRef.current = true;
      return;
    }
    if (session?.role === 'player' && session.characterId) {
      const unseen = defeats.filter(
        (d) => d.id && !seenDefeatIdsRef.current.has(d.id) && d.killerCharacterId === session.characterId,
      );
      for (const entry of unseen) {
        presentDefeatSummary(entry);
      }
    }
  }, [presentDefeatSummary, session, state]);

  // Gracefully log out connected player if the DM resets the campaign or removes their character
  useEffect(() => {
    if (session?.role === 'player' && session.characterId && state && !state.characters?.[session.characterId]) {
      pushLocalToast({
        title: 'CAMPAIGN RESET',
        message: 'Your character was removed or the DM reset the campaign.',
        category: 'warning',
      });
      void logout();
    }
  }, [logout, pushLocalToast, session, state]);

  // Show DiceRollModal when a new stat-check or dice roll entry appears in rollLog
  useEffect(() => {
    const latestRoll = state?.rollLog?.[0];
    if (!latestRoll) return;
    if (seenRollIdRef.current === null) {
      // Seed initial roll ID on page load without popping a modal for historical rolls
      seenRollIdRef.current = latestRoll.id;
      return;
    }
    if (latestRoll.id !== seenRollIdRef.current) {
      seenRollIdRef.current = latestRoll.id;
      // Show modal if this roll belongs to the current user, or if it's a scenario stat check
      const myCharName = session?.characterId ? state?.characters?.[session.characterId]?.name : null;
      const isMyRoll =
        (session?.role === 'dm' && latestRoll.rollerRole === 'dm') ||
        (myCharName && latestRoll.rollerName === myCharName) ||
        /Stat Check/i.test(latestRoll.label || '');
      if (isMyRoll && !activeBeatIdRef.current) {
        setDiceRollModal(latestRoll);
      }
    }
  }, [state?.rollLog, session, state?.characters]);

  const requestAttackRoll = useCallback(
    (req: Omit<AttackRollRequest, 'onComplete'>): Promise<AttackRollOutcome | null> => {
      return new Promise((resolve) => {
        setAttackRollRequest({
          ...req,
          onComplete: (outcome) => {
            setAttackRollRequest(null);
            resolve(outcome);
          },
        });
      });
    },
    [],
  );

  const showTooltip = useCallback((tok: Partial<MapToken>, x: number, y: number) => {
    setTooltip({ tok, x, y });
  }, []);

  const hideTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await apiFetch<{ ok: boolean; session: SessionIdentity }>('/api/auth/me');
        if (active && me.session) {
          await enterSession(me.session, { preserveBeat: true });
        }
      } catch {
        // Not signed in
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
      disconnectSse();
    };
  }, [disconnectSse, enterSession]);

  const closeAllGameplayModals = useCallback(() => {
    setAttackRollRequest((prev) => {
      if (prev) {
        try {
          prev.onComplete(null);
        } catch {
          // ignore
        }
      }
      return null;
    });
    setPendingConsumableUse(null);
    setActivePromptModal(null);
    setActiveNpcDialogue(null);
    setActiveObserveResult(null);
    setDiceRollModal(null);
    setChestReveal(null);
    setActiveChestChallenge(null);
    setTradeItemId(null);
    setActiveBeatMapId(null);
    setDefeatQueue([]);
    setTooltip(null);
  }, []);

  // Automatically close stale modals if their underlying story beat/event is already resolved or failed
  useEffect(() => {
    if (!state) return;
    if (attackRollRequest) {
      const beat = (state.storyBeats || []).find((b) => b.id === attackRollRequest.beatId);
      if (beat && (beat.status === 'resolved' || beat.status === 'failed')) {
        try {
          attackRollRequest.onComplete(null);
        } catch {
          // ignore
        }
        setAttackRollRequest(null);
      }
    }
    if (activeNpcDialogue) {
      const beat = (state.storyBeats || []).find((b) => b.id === activeNpcDialogue.beatId);
      if (beat && (beat.status === 'resolved' || beat.status === 'failed')) {
        setActiveNpcDialogue(null);
      }
    }
    if (activePromptModal && session?.role !== 'dm') {
      const beat = (state.storyBeats || []).find((b) => b.id === activePromptModal.beatId);
      if (beat && (beat.status === 'resolved' || beat.status === 'failed')) {
        setActivePromptModal(null);
      }
    }
  }, [state, session?.role, attackRollRequest, activeNpcDialogue, activePromptModal]);

  useEffect(() => {
    if (!state || !session || !activeBeatDetailId) return;
    const activeChild = (state.storyBeats || []).find(
      (b) =>
        b.returnToBeatId === activeBeatDetailId &&
        b.status === 'active' &&
        b.presented &&
        b.id !== activeBeatDetailId,
    );
    if (activeChild) {
      setLastAutoOpenedBeatId(activeChild.id);
      setActiveBeatDetailId(activeChild.id);
      return;
    }
    const found = (state.storyBeats || []).find((b) => b.id === activeBeatDetailId);
    const valid = Boolean(found && (session.role === 'dm' || found.presented));
    if (!valid) {
      if (found?.returnToBeatId) {
        const parentBeat = (state.storyBeats || []).find(
          (b) => b.id === found.returnToBeatId && b.presented && b.status === 'active',
        );
        if (parentBeat) {
          setLastAutoOpenedBeatId(parentBeat.id);
          setActiveBeatDetailId(parentBeat.id);
          return;
        }
      }
      setActiveBeatDetailId(null);
    }
  }, [state, session, activeBeatDetailId, setActiveBeatDetailId, setLastAutoOpenedBeatId]);

  useEffect(() => {
    if (!arenaFxBusy || attackRollRequest || combatClashOpen || diceRollModal) return;
    const timer = window.setTimeout(() => setArenaFxBusy(false), 2200);
    return () => window.clearTimeout(timer);
  }, [arenaFxBusy, attackRollRequest, combatClashOpen, diceRollModal]);

  // Consume party-wide navigation signals (Cutscenes & DM Party Transport) with 2-minute staleness guard
  useEffect(() => {
    if (!state) return;
    const nav = state.session?.partyNavigation;
    if (!hydratedNavRef.current) {
      hydratedNavRef.current = true;
      if (nav && !isFreshPartyNavigation(nav, Date.now())) {
        lastHandledNavIdRef.current = nav.id;
        return;
      }
    }
    if (!nav?.id || nav.id === lastHandledNavIdRef.current) return;
    lastHandledNavIdRef.current = nav.id;
    closeAllGameplayModals();
    setActiveBeatDetailId(null);
    if (nav.settlementId) {
      setRequestedSettlementId(nav.settlementId);
    }
    setRequestedNavTab(nav.targetTab || 'settlement');
    if (nav.bannerText) {
      pushLocalToast({
        title: 'TRAVEL',
        message: nav.bannerText,
        category: 'info',
      });
    }
  }, [
    state,
    closeAllGameplayModals,
    setActiveBeatDetailId,
    setRequestedSettlementId,
    setRequestedNavTab,
    pushLocalToast,
  ]);

  return (
    <VttContext.Provider
      value={{
        session,
        state,
        authLoading,
        connectionStatus,
        reconnectNow,
        showOnboarding,
        setShowOnboarding,
        toasts,
        dismissToast,
        pushLocalToast,
        latestStatus,
        refreshState,
        enterSession,
        updateSessionIdentity,
        logout,
        sendAction,
        activeBeatDetailId,
        setActiveBeatDetailId,
        lastAutoOpenedBeatId,
        setLastAutoOpenedBeatId,
        activeBeatMapId,
        setActiveBeatMapId,
        accountModalOpen,
        setAccountModalOpen,
        dmCharModalId,
        setDmCharModalId,
        dmSessionModalOpen,
        setDmSessionModalOpen,
        tradeItemId,
        setTradeItemId,
        pendingConsumableUse,
        setPendingConsumableUse,
        attackRollRequest,
        requestAttackRoll,
        combatClashOpen,
        setCombatClashOpen,
        arenaFxBusy,
        setArenaFxBusy,
        gachaModalOpen,
        setGachaModalOpen,
        gachaSpinData,
        setGachaSpinData,
        defeatedMonster,
        setDefeatedMonster,
        chestReveal,
        setChestReveal,
        activeChestChallenge,
        setActiveChestChallenge,
        activePromptModal,
        setActivePromptModal,
        activeNpcDialogue,
        setActiveNpcDialogue,
        activeObserveResult,
        setActiveObserveResult,
        diceRollModal,
        setDiceRollModal,
        tooltip,
        showTooltip,
        hideTooltip,
        closeAllGameplayModals,
        setUnsavedDraft,
        requestedNavTab,
        setRequestedNavTab,
        requestedSettlementId,
        setRequestedSettlementId,
      }}
    >
      {children}
    </VttContext.Provider>
  );
}
