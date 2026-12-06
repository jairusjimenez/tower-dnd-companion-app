import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeStatModifier,
  formatActiveUnitEffect,
  type Character,
  type ExplorationNode,
  type ExplorationPace,
  type ExplorationRole,
  type RollLogEntry,
  type StoryBeat,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { DiceTrayStage } from '../common/DiceTrayStage';
import { TokenIconSvg } from '../common/TokenIconSvg';
import { ExplorationMapSvg } from './ExplorationMapSvg';
import { ExplorationSkirmishPanel } from './ExplorationSkirmishPanel';

export interface ExplorationBeatViewProps {
  beat: StoryBeat;
  isDm: boolean;
  onClose: () => void;
}

const MOCK_EMAILS = new Set(['mock.player@tower.gg', 'story.showcase@tower.gg']);

const PACE_OPTIONS: Array<{ id: ExplorationPace; label: string; hint: string }> = [
  { id: 'cautious', label: 'Cautious', hint: '+5 Threat • +2 Checks • -10% Ambush' },
  { id: 'normal', label: 'Normal', hint: '+10 Threat • Standard pace' },
  { id: 'forced', label: 'Forced', hint: '+15 Threat • -2 MP/HP • +10% Ambush' },
];

const ROLE_OPTIONS: Array<{ id: ExplorationRole; label: string; icon: string; hint: string }> = [
  { id: 'scout', label: 'Scout', icon: '🔭', hint: 'PER check reveals fogged waypoints ahead' },
  { id: 'navigator', label: 'Navigator', icon: '🧭', hint: '-3 Threat/leg & +2 landmark/hazard checks' },
  { id: 'forager', label: 'Forager', icon: '🌿', hint: 'LUCK chance for Gold or Mana Stones' },
  { id: 'rearguard', label: 'Rearguard', icon: '🛡️', hint: 'Halves retreat damage & +3 Ambush Init' },
];

const NODE_KIND_BADGES: Record<string, { label: string; tagClass: string }> = {
  origin: { label: 'TRAILHEAD', tagClass: 'tag-cyan' },
  destination: { label: 'DESTINATION', tagClass: 'tag-gold' },
  landmark: { label: 'LANDMARK', tagClass: 'tag-purple' },
  npc: { label: 'TRAVELER', tagClass: 'tag-green' },
  camp: { label: 'CAMPSITE', tagClass: 'tag-green' },
  chest: { label: 'TRAIL CACHE', tagClass: 'tag-gold' },
  hazard: { label: 'HAZARD', tagClass: 'tag-crimson' },
  ambush: { label: 'AMBUSH', tagClass: 'tag-crimson' },
  crossroads: { label: 'CROSSROADS', tagClass: 'tag-cyan' },
  unknown: { label: 'UNEXPLORED', tagClass: 'tag-outline' },
};

const FALLBACK_NODE_FLAVOR: Record<string, string> = {
  origin: 'Adventurers gather at the trailhead, checking packs and steel before setting out.',
  crossroads: 'Worn trail markers split ahead, offering Adventurers a choice of routes through the wilds.',
  landmark: 'Ancient stonework and faint Tower glyphs beckon for closer inspection.',
  npc: 'A weary traveler pauses along the path, watching the party approach.',
  camp: 'A sheltered hollow offers dry ground and embers to catch your breath.',
  chest: 'Half-buried beneath moss and stone rests a weathered supply cache.',
  hazard: 'Loose footing and treacherous terrain demand a careful crossing.',
  ambush: 'Scuffed tracks and sudden silence betray hostiles lying in wait.',
  destination: 'The trail opens onto the sanctuary gate ahead.',
  unknown: 'Survey your surroundings and choose the next trail ahead.',
};

function formatResolutionReward(raw: string): { icon: string; label: string; tagClass: string } {
  const text = String(raw || '').trim();
  if (/^\+?\d+\s*G$/i.test(text)) {
    return { icon: '🪙', label: text.startsWith('+') ? text : `+${text}`, tagClass: 'tag-gold' };
  }
  if (/XP/i.test(text)) {
    return { icon: '✨', label: text, tagClass: 'tag-purple' };
  }
  if (/Favor/i.test(text)) {
    return { icon: '🌟', label: text, tagClass: 'tag-gold' };
  }
  if (/-\d+\s*Threat/i.test(text)) {
    return { icon: '🛡️', label: text, tagClass: 'tag-green' };
  }
  if (/\+?\d+\s*Threat/i.test(text)) {
    return { icon: '⚠️', label: text, tagClass: 'tag-crimson' };
  }
  if (/-\d+\s*HP/i.test(text)) {
    return { icon: '🩸', label: text, tagClass: 'tag-crimson' };
  }
  if (/HP|MP/i.test(text)) {
    return { icon: '💚', label: text, tagClass: 'tag-green' };
  }
  if (/Debuffs/i.test(text)) {
    return { icon: '🌿', label: text, tagClass: 'tag-cyan' };
  }
  if (/Revealed/i.test(text)) {
    return { icon: '👁️', label: text, tagClass: 'tag-cyan' };
  }
  return { icon: '🎒', label: text, tagClass: 'tag-cyan' };
}

export function ExplorationBeatView({ beat, isDm, onClose }: ExplorationBeatViewProps) {
  const {
    session,
    state,
    sendAction,
    pushLocalToast,
    latestStatus,
    setActiveBeatDetailId,
    setActiveNpcDialogue,
  } = useVtt();

  const [showSecrets, setShowSecrets] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dmActorCharId, setDmActorCharId] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingNode, setEditingNode] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDc, setEditDc] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDmNote, setEditDmNote] = useState('');
  const [mobileSheet, setMobileSheet] = useState<'none' | 'pace' | 'role' | 'node' | 'story'>('none');
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false,
  );
  const lastAutoSheetKeyRef = useRef<string>('');
  const prevNodeIdRef = useRef<string | null>(null);
  const [arrivalBanner, setArrivalBanner] = useState<{
    nodeId: string;
    title: string;
    text: string;
    subtext?: string;
  } | null>(null);
  const [activeCheckRoll, setActiveCheckRoll] = useState<{
    nodeId: string;
    roll: RollLogEntry;
    dc: number;
    stat: string;
    passed: boolean;
    revealing: boolean;
  } | null>(null);
  const rollRevealTimerRef = useRef<number | null>(null);

  const exp = beat.exploration || null;
  const isLive = state?.session?.status === 'active';
  const isResolvedJourney = beat.status === 'resolved';

  const savedParties = state?.session?.parties || [];
  const effectivePartyId = exp?.partyId || state?.session?.activePartyId || null;
  const designatedParty = useMemo(
    () => (effectivePartyId ? savedParties.find((p) => p.id === effectivePartyId) || null : null),
    [effectivePartyId, savedParties],
  );

  const partyAdventurers = useMemo(() => {
    const allChars = Object.values(state?.characters || {}) as Character[];
    if (designatedParty && designatedParty.memberIds.length > 0) {
      const memberSet = new Set(designatedParty.memberIds);
      const designatedChars = allChars.filter((c) => memberSet.has(c.id));
      if (designatedChars.length > 0) {
        return designatedChars;
      }
    }
    const accounts = Object.values(state?.playerAccounts || {});
    if (accounts.length > 0) {
      const nonMockActivated = new Set(
        accounts
          .filter((a) => a && a.characterId && a.activated !== false && !MOCK_EMAILS.has(a.email))
          .map((a) => a.characterId as string),
      );
      if (nonMockActivated.size > 0) {
        return allChars.filter((c) => nonMockActivated.has(c.id));
      }
      const anyBound = new Set(
        accounts.filter((a) => a && a.characterId).map((a) => a.characterId as string),
      );
      if (anyBound.size > 0) {
        return allChars.filter((c) => anyBound.has(c.id));
      }
    }
    return allChars;
  }, [designatedParty, state?.characters, state?.playerAccounts]);

  const livingParty = useMemo(
    () => partyAdventurers.filter((c) => Number(c.hp || 0) > 0),
    [partyAdventurers],
  );

  const me: Character | null = useMemo(() => {
    if (isDm || !session?.characterId) return null;
    return state?.characters?.[session.characterId] || null;
  }, [isDm, session?.characterId, state?.characters]);

  const isStandbyPlayer = Boolean(
    !isDm &&
      designatedParty &&
      me &&
      designatedParty.memberIds.some((cid) => Boolean(state?.characters?.[cid])) &&
      !designatedParty.memberIds.includes(me.id),
  );

  useEffect(() => {
    if (!isDm) return;
    const pool = livingParty.length > 0 ? livingParty : partyAdventurers;
    if (pool.length > 0 && (!dmActorCharId || !pool.some((c) => c.id === dmActorCharId))) {
      setDmActorCharId(pool[0].id);
    }
  }, [dmActorCharId, isDm, livingParty, partyAdventurers]);

  const actingCharacterId = useMemo(() => {
    if (!isDm) return me?.id || session?.characterId || undefined;
    return dmActorCharId || livingParty[0]?.id || partyAdventurers[0]?.id || undefined;
  }, [dmActorCharId, isDm, livingParty, me?.id, partyAdventurers, session?.characterId]);

  const adjacentNodes = useMemo(() => {
    if (!exp) return [] as ExplorationNode[];
    const adjIds = new Set<string>();
    for (const edge of exp.edges || []) {
      if (edge.from === exp.currentNodeId) adjIds.add(edge.to);
      else if (edge.to === exp.currentNodeId) adjIds.add(edge.from);
    }
    return (exp.nodes || []).filter((n) => adjIds.has(n.id));
  }, [exp]);

  const linkedActiveCombatBeat = useMemo(() => {
    if (!exp || !state?.storyBeats) return null;
    const linkedIds = new Set(
      (exp.nodes || []).map((n) => n.linkedCombatBeatId).filter((id): id is string => Boolean(id)),
    );
    return (
      (state.storyBeats || []).find(
        (b) => linkedIds.has(b.id) && b.status !== 'resolved' && b.status !== 'failed',
      ) || null
    );
  }, [exp, state?.storyBeats]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobileViewport(mobile);
      if (!mobile) {
        setMobileSheet('none');
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!isMobileViewport || !exp) return;
    const activeSkirmishId = exp.activeSkirmish?.status === 'active' ? exp.activeSkirmish.id : '';
    const ambushId = exp.pendingHighThreatAmbush
      ? `${exp.pendingHighThreatAmbush.nodeId}:${exp.pendingHighThreatAmbush.title}`
      : '';
    const roadEventId = exp.activeRoadEvent?.status === 'active' ? exp.activeRoadEvent.id : '';
    const autoKey = activeSkirmishId
      ? `skirmish:${activeSkirmishId}`
      : ambushId
        ? `ambush:${ambushId}`
        : roadEventId
          ? `roadEvent:${roadEventId}`
          : '';
    if (autoKey && autoKey !== lastAutoSheetKeyRef.current) {
      lastAutoSheetKeyRef.current = autoKey;
      setMobileSheet('node');
    } else if (!autoKey) {
      lastAutoSheetKeyRef.current = '';
    }
  }, [exp, isMobileViewport]);

  useEffect(() => {
    return () => {
      if (rollRevealTimerRef.current !== null) {
        window.clearTimeout(rollRevealTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!exp?.currentNodeId) return;
    setEditingNode(false);
    setActiveCheckRoll((curr) => (curr && curr.nodeId !== exp.currentNodeId ? null : curr));
    if (prevNodeIdRef.current === null) {
      prevNodeIdRef.current = exp.currentNodeId;
      return;
    }
    if (prevNodeIdRef.current === exp.currentNodeId) return;
    prevNodeIdRef.current = exp.currentNodeId;
    const arrivedNode = (exp.nodes || []).find((n) => n.id === exp.currentNodeId);
    if (!arrivedNode) return;
    const flavorText =
      (arrivedNode.description && arrivedNode.description.trim()) ||
      FALLBACK_NODE_FLAVOR[arrivedNode.kind] ||
      FALLBACK_NODE_FLAVOR.unknown;
    const latestEntry = (exp.travelLog || []).find(
      (entry) => !entry.text.toLowerCase().includes('voted to advance'),
    );
    setArrivalBanner({
      nodeId: arrivedNode.id,
      title: arrivedNode.title,
      text: flavorText,
      ...(latestEntry?.text && latestEntry.text.trim() !== flavorText
        ? { subtext: latestEntry.text }
        : {}),
    });
    const timer = window.setTimeout(() => {
      setArrivalBanner((curr) => (curr?.nodeId === arrivedNode.id ? null : curr));
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [exp]);

  useEffect(() => {
    if (isDm || beat.status !== 'resolved' || state?.session?.status !== 'active') return;
    const newerActive = (state?.storyBeats || [])
      .slice()
      .reverse()
      .find((b) => b.presented && b.status === 'active' && b.id !== beat.id);
    if (newerActive) {
      setActiveBeatDetailId(newerActive.id);
    }
  }, [beat.id, beat.status, isDm, setActiveBeatDetailId, state?.session?.status, state?.storyBeats]);

  if (!exp) {
    return (
      <section id="beat-detail-view" className="view active app-shell exp-shell">
        <header className="topbar exp-topbar">
          <div className="topbar-left">
            <button type="button" id="btn-close-beat-detail" className="btn btn-sm btn-outline" onClick={onClose}>
              &larr; Back
            </button>
            <h3 id="beat-detail-title" style={{ margin: 0 }}>{beat.title}</h3>
          </div>
        </header>
        <main className="app-content">
          <div className="panel">
            <p className="muted">Exploration trail data is unavailable for this story beat.</p>
          </div>
        </main>
      </section>
    );
  }

  const currentNode =
    (exp.nodes || []).find((n) => n.id === exp.currentNodeId) || exp.nodes?.[0] || null;
  const activeSkirmish = exp.activeSkirmish?.status === 'active' ? exp.activeSkirmish : null;
  const pendingAmbush = exp.pendingHighThreatAmbush || null;
  const activeRoadEvent = exp.activeRoadEvent || null;
  const hasLockout = Boolean(
    activeSkirmish ||
      pendingAmbush ||
      activeRoadEvent?.status === 'active' ||
      linkedActiveCombatBeat,
  );

  const threatVal = Math.max(0, Math.min(100, Math.round(Number(exp.threat || 0))));
  const threatTone = threatVal >= 75 ? 'is-high' : threatVal >= 40 ? 'is-mid' : 'is-low';
  const myRole: ExplorationRole | null = actingCharacterId ? exp.partyRoles?.[actingCharacterId] || null : null;
  const myVoteNodeId: string | null = !isDm && me ? exp.moveVotes?.[me.id] || null : null;

  const isNpcRecruited = Boolean(
    currentNode?.kind === 'npc' &&
      currentNode.npc &&
      (state?.settlements || []).some((s) =>
        (s.residents || []).some(
          (r) => r.sourceBeatId === beat.id && r.sourceTokenId === currentNode.id,
        ),
      ),
  );

  const runExplorationSubAction = async (
    subAction: string,
    extra: Record<string, unknown> = {},
  ) => {
    if (busy) return undefined;
    setBusy(true);
    try {
      return await sendAction<Record<string, unknown>>('exploration_action', {
        subAction,
        beatId: beat.id,
        ...extra,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleNodeCheckAction = async (subAction: 'inspect_landmark' | 'resolve_hazard') => {
    if (!currentNode || busy) return;
    const nodeId = currentNode.id;
    const res = await runExplorationSubAction(subAction, {
      ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
    });
    const rawRoll = res?.roll as
      | {
          formula?: string;
          rolls?: number[];
          total?: number;
          modifier?: number;
          breakdown?: string;
          isCrit?: boolean;
          isFumble?: boolean;
        }
      | undefined;
    if (res?.ok && rawRoll) {
      const stat = String(res.stat || currentNode.checkStat || (subAction === 'inspect_landmark' ? 'PER' : 'AGI'));
      const dc = Number(res.dc || currentNode.checkDc || 11 + beat.floor);
      const passed = Boolean(res.passed);
      const actor =
        partyAdventurers.find((c) => c.id === actingCharacterId)?.name ||
        me?.name ||
        'Adventurer';
      const rollEntry: RollLogEntry = {
        id: `exp-roll-${Date.now()}`,
        rollerName: actor,
        rollerRole: isDm ? 'dm' : 'player',
        label: `${stat} Check vs DC ${dc}`,
        formula: rawRoll.formula || '1d20',
        rolls: Array.isArray(rawRoll.rolls) ? rawRoll.rolls : [Number(rawRoll.total || 0)],
        dropped: [],
        modifier: Number(rawRoll.modifier || 0),
        total: Number(rawRoll.total || 0),
        breakdown: rawRoll.breakdown || `${rawRoll.total ?? 0}`,
        timestamp: new Date().toISOString(),
        dc,
        passed,
        mode: 'normal',
        isCrit: Boolean(rawRoll.isCrit),
        isFumble: Boolean(rawRoll.isFumble),
        isSecret: false,
      };
      if (rollRevealTimerRef.current !== null) {
        window.clearTimeout(rollRevealTimerRef.current);
      }
      setActiveCheckRoll({ nodeId, roll: rollEntry, dc, stat, passed, revealing: true });
      if (isMobileViewport) {
        setMobileSheet('node');
      }
      rollRevealTimerRef.current = window.setTimeout(() => {
        setActiveCheckRoll((curr) =>
          curr && curr.nodeId === nodeId ? { ...curr, revealing: false } : curr,
        );
      }, 520);
    }
  };

  const handleRoadEventChoice = async (choiceId: string) => {
    if (!activeRoadEvent || busy) return;
    const eventRollKey = `road-event:${activeRoadEvent.id}`;
    const choiceMeta = activeRoadEvent.choices.find((c) => c.id === choiceId);
    const res = await runExplorationSubAction('resolve_road_event', {
      choiceId,
      ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
    });
    const rawRoll = res?.roll as
      | {
          formula?: string;
          rolls?: number[];
          total?: number;
          modifier?: number;
          breakdown?: string;
          isCrit?: boolean;
          isFumble?: boolean;
        }
      | undefined;
    if (res?.ok && rawRoll && !res?.ambushTriggered) {
      const stat = String(res.stat || choiceMeta?.stat || 'PER');
      const dc = Number(res.dc || choiceMeta?.dc || 11 + beat.floor);
      const passed = Boolean(res.passed);
      const actor =
        partyAdventurers.find((c) => c.id === actingCharacterId)?.name ||
        me?.name ||
        'Adventurer';
      const rollEntry: RollLogEntry = {
        id: `exp-road-roll-${Date.now()}`,
        rollerName: actor,
        rollerRole: isDm ? 'dm' : 'player',
        label: `${stat} Check vs DC ${dc}`,
        formula: rawRoll.formula || '1d20',
        rolls: Array.isArray(rawRoll.rolls) ? rawRoll.rolls : [Number(rawRoll.total || 0)],
        dropped: [],
        modifier: Number(rawRoll.modifier || 0),
        total: Number(rawRoll.total || 0),
        breakdown: rawRoll.breakdown || `${rawRoll.total ?? 0}`,
        timestamp: new Date().toISOString(),
        dc,
        passed,
        mode: 'normal',
        isCrit: Boolean(rawRoll.isCrit),
        isFumble: Boolean(rawRoll.isFumble),
        isSecret: false,
      };
      if (rollRevealTimerRef.current !== null) {
        window.clearTimeout(rollRevealTimerRef.current);
      }
      setActiveCheckRoll({
        nodeId: eventRollKey,
        roll: rollEntry,
        dc,
        stat,
        passed,
        revealing: true,
      });
      rollRevealTimerRef.current = window.setTimeout(() => {
        setActiveCheckRoll((curr) =>
          curr && curr.nodeId === eventRollKey ? { ...curr, revealing: false } : curr,
        );
      }, 520);
    }
  };

  const handleSelectNode = (targetNodeId: string) => {
    if (busy || isResolvedJourney) return;
    if (isStandbyPlayer && designatedParty) {
      pushLocalToast({
        title: 'STANDBY ADVENTURER',
        message: `Only members of "${designatedParty.name}" can vote on trail movement.`,
        category: 'warning',
      });
      return;
    }
    if (targetNodeId === exp.currentNodeId) return;
    if (hasLockout) {
      pushLocalToast({
        title: 'TRAIL BLOCKED',
        message: 'Resolve the active skirmish or ambush encounter before advancing.',
        category: 'warning',
      });
      return;
    }
    if (isDm) {
      void runExplorationSubAction('travel_to_node', { targetNodeId });
      return;
    }
    const isAdjacent = adjacentNodes.some((n) => n.id === targetNodeId);
    if (!isAdjacent) {
      pushLocalToast({
        title: 'WAYPOINT NOT ADJACENT',
        message: 'Adventurers can only vote to travel along connected adjacent trails.',
        category: 'warning',
      });
      return;
    }
    if (!me || Number(me.hp || 0) <= 0) {
      pushLocalToast({
        title: 'CANNOT VOTE',
        message: 'Fallen Adventurers cannot vote on trail movement.',
        category: 'warning',
      });
      return;
    }
    void runExplorationSubAction('vote_move', {
      characterId: me.id,
      targetNodeId,
    });
  };

  const handleTalkNpc = async () => {
    if (!currentNode?.npc) return;
    const res = await runExplorationSubAction('talk_node_npc', {
      ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
    });
    const dlg = res?.npcDialogue as
      | { name?: string; npcRole?: string; dialogue?: string; rewardSummary?: string }
      | undefined;
    if (res?.ok && dlg) {
      setActiveNpcDialogue({
        beatId: beat.id,
        tokenId: currentNode.id,
        npcName: dlg.name || currentNode.npc.name,
        npcRole: dlg.npcRole || currentNode.npc.npcRole || 'Traveler',
        iconId: currentNode.npc.iconId,
        dialogue: dlg.dialogue || currentNode.npc.dialogue,
        rewardClaimed: true,
        ...(dlg.rewardSummary
          ? {
              claimedNotes: dlg.rewardSummary
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
      });
    }
  };

  const handleLaunchAmbushBeat = async () => {
    const res = await runExplorationSubAction('launch_ambush_beat');
    const combatBeat = res?.combatBeat as { id?: string } | undefined;
    if (combatBeat?.id) {
      setActiveBeatDetailId(combatBeat.id);
    }
  };

  const nodeKindMeta = currentNode
    ? NODE_KIND_BADGES[currentNode.kind] || NODE_KIND_BADGES.unknown
    : NODE_KIND_BADGES.unknown;

  const atDestination = Boolean(currentNode && exp.currentNodeId === exp.destinationNodeId);

  const fallbackStatusHint = activeSkirmish
    ? 'Skirmish active — choose Adventurer orders or resolve the round.'
    : pendingAmbush
      ? isDm
        ? 'High-threat ambush looming — launch Tactical Combat, downgrade, or dismiss.'
        : 'High-Threat Ambush Looming — awaiting DM...'
      : isResolvedJourney
        ? 'Exploration journey completed.'
        : isDm
          ? 'Click any waypoint on the trail map to advance the party.'
          : 'Tap an adjacent glowing waypoint on the trail map to vote to advance.';

  const statusTagClass =
    latestStatus?.category === 'combat'
      ? 'tag-crimson'
      : latestStatus?.category === 'warning'
        ? 'tag-gold'
        : latestStatus?.category === 'loot'
          ? 'tag-green'
          : 'tag-cyan';

  const isDuplicateNarration = Boolean(
    beat.narration &&
      latestStatus?.message &&
      latestStatus.message.trim() === beat.narration.trim(),
  );
  const statusPillTitle = isDuplicateNarration ? 'TRAIL' : latestStatus?.title || 'TRAIL';
  const statusPillMessage = isDuplicateNarration
    ? fallbackStatusHint
    : latestStatus?.message || fallbackStatusHint;

  const activePaceOpt = PACE_OPTIONS.find((p) => p.id === exp.pace);
  const activeRoleOpt = ROLE_OPTIONS.find((r) => r.id === myRole);
  const currentKindBadge =
    NODE_KIND_BADGES[currentNode?.kind || 'unknown'] || NODE_KIND_BADGES.unknown;
  const resolvedNodeSummary = useMemo(() => {
    if (!currentNode) return null;
    if (currentNode.resolution) return currentNode.resolution;
    if (
      currentNode.resolved &&
      currentNode.kind !== 'origin' &&
      currentNode.kind !== 'crossroads'
    ) {
      const logMatch = (exp.travelLog || []).find(
        (entry) =>
          entry.text.includes(currentNode.title) &&
          !entry.text.includes('marched to') &&
          !entry.text.includes('voted to advance'),
      );
      if (logMatch) {
        return {
          outcome: (logMatch.tone === 'warning' ? 'failure' : 'success') as 'success' | 'failure',
          headline: 'Resolved',
          summary: logMatch.text,
        };
      }
    }
    return null;
  }, [currentNode, exp.travelLog]);

  const currentNodeFlavor = activeSkirmish
    ? activeSkirmish.log?.[0] || 'Hostiles block the trail! Choose your skirmish action.'
    : pendingAmbush
      ? pendingAmbush.threatReason
      : activeRoadEvent
        ? activeRoadEvent.status === 'resolved' && activeRoadEvent.resolution
          ? activeRoadEvent.resolution.summary
          : activeRoadEvent.description
        : resolvedNodeSummary?.summary ||
          (currentNode?.description && currentNode.description.trim()) ||
          FALLBACK_NODE_FLAVOR[currentNode?.kind || 'unknown'] ||
          FALLBACK_NODE_FLAVOR.unknown;

  const threatBox = (
    <div className="exp-telemetry-box exp-threat-box">
      <div className="exp-telemetry-head">
        <span className="exp-sub-label">TRAIL THREAT</span>
        <strong className={`exp-threat-pct ${threatTone}`}>
          {threatVal}%{threatVal >= 75 ? ' • HIGH RISK' : ''}
        </strong>
      </div>
      <div className="exp-threat-track" role="progressbar" aria-valuenow={threatVal} aria-valuemin={0} aria-valuemax={100}>
        <div className={`exp-threat-fill ${threatTone}`} style={{ width: `${threatVal}%` }} />
        <span className="exp-threat-threshold" title="75% High-Threat Ambush Threshold" />
      </div>
    </div>
  );

  const paceControls = (
    <div className="exp-telemetry-box">
      <div className="exp-telemetry-head">
        <span className="exp-sub-label">TRAVEL PACE</span>
        <span className="exp-telemetry-hint">
          {activePaceOpt?.hint || ''}
        </span>
      </div>
      <div className="exp-pace-group" role="group" aria-label="Travel Pace">
        {PACE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            id={`btn-exp-pace-${opt.id}`}
            className={`exp-pill-btn${exp.pace === opt.id ? ' is-active' : ''}`}
            disabled={busy || isResolvedJourney}
            title={opt.hint}
            onClick={() => void runExplorationSubAction('set_pace', { pace: opt.id })}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );

  const roleControls = (
    <div className="exp-telemetry-box exp-role-box">
      <div className="exp-telemetry-head">
        <span className="exp-sub-label">PARTY ROLE</span>
        <div className="exp-role-selects">
          {isDm && savedParties.length > 0 && (
            <select
              aria-label="Designate Exploration Party"
              className="exp-dm-char-select"
              value={exp.partyId || ''}
              onChange={(e) =>
                void runExplorationSubAction('set_party', {
                  partyId: e.target.value || null,
                })
              }
              disabled={busy}
            >
              <option value="">
                Session Default
                {state?.session?.activePartyId
                  ? ` (${savedParties.find((p) => p.id === state.session?.activePartyId)?.name || 'Active'})`
                  : ''}
              </option>
              {savedParties.map((p) => (
                <option key={p.id} value={p.id}>
                  🛡️ {p.name} ({p.memberIds.length})
                </option>
              ))}
            </select>
          )}
          {isDm && partyAdventurers.length > 0 && (
            <select
              aria-label="Select Adventurer for Exploration Actions"
              className="exp-dm-char-select"
              value={actingCharacterId || ''}
              onChange={(e) => setDmActorCharId(e.target.value)}
              disabled={busy}
            >
              {partyAdventurers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="exp-role-group" role="group" aria-label="Exploration Role">
        {ROLE_OPTIONS.map((opt) => {
          const assignedCount = Object.values(exp.partyRoles || {}).filter((r) => r === opt.id).length;
          const isMine = myRole === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              id={`btn-exp-role-${opt.id}`}
              className={`exp-pill-btn${isMine ? ' is-active is-gold' : ''}`}
              disabled={busy || isResolvedJourney || isStandbyPlayer || !actingCharacterId}
              title={opt.hint}
              onClick={() =>
                void runExplorationSubAction('set_role', {
                  characterId: actingCharacterId,
                  role: opt.id,
                })
              }
            >
              <span>{opt.icon}</span>
              <span>{opt.label}</span>
              {assignedCount > 0 && <span className="exp-role-count">{assignedCount}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  const contextCard = (
    <>
            {activeSkirmish ? (
              <ExplorationSkirmishPanel
                beatId={beat.id}
                skirmish={activeSkirmish}
                livingParty={livingParty}
                myCharacter={me}
                isDm={isDm}
                activeLaws={state?.mechanics?.activeLaws}
              />
            ) : pendingAmbush ? (
              <section
                id="exp-pending-ambush-card"
                className="panel card-glow-crimson exp-context-card"
              >
                <div className="exp-context-head">
                  <div>
                    <div className="exp-tag-row">
                      <span className="tag tag-crimson">HIGH-THREAT AMBUSH</span>
                      {isDm || (pendingAmbush.enemies || []).length > 0 ? (
                        <span className="tag tag-gold">
                          {(pendingAmbush.enemies || []).length} Hostile Group{(pendingAmbush.enemies || []).length === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="tag tag-gold">⚠️ Danger Ahead</span>
                      )}
                    </div>
                    <h3 className="exp-context-title">{pendingAmbush.title}</h3>
                  </div>
                </div>

                <p className="exp-node-desc">{pendingAmbush.threatReason}</p>

                {isDm ? (
                  <>
                    <div className="exp-ambush-roster">
                      {(pendingAmbush.enemies || []).map((en, idx) => (
                        <span key={`${en.name}-${idx}`} className="tag tag-crimson">
                          {en.name} (HP {en.maxHp}, AC {en.ac})
                        </span>
                      ))}
                    </div>
                    <div className="exp-action-stack">
                      <button
                        type="button"
                        id="btn-exp-launch-ambush-beat"
                        className="btn btn-crimson"
                        disabled={busy}
                        onClick={() => void handleLaunchAmbushBeat()}
                      >
                        ⚔️ Launch Tactical Combat Beat
                      </button>
                      <div className="exp-action-pair">
                        <button
                          type="button"
                          id="btn-exp-downgrade-ambush"
                          className="btn btn-sm btn-gold"
                          disabled={busy}
                          onClick={() => void runExplorationSubAction('downgrade_ambush')}
                        >
                          ⚡ Downgrade to Skirmish
                        </button>
                        <button
                          type="button"
                          id="btn-exp-dismiss-ambush"
                          className="btn btn-sm btn-outline"
                          disabled={busy}
                          onClick={() => void runExplorationSubAction('dismiss_ambush')}
                        >
                          🕊️ Dismiss
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="alert-banner warning" style={{ margin: 0 }}>
                    <strong>High-Threat Ambush Looming — awaiting DM...</strong>
                  </div>
                )}
              </section>
            ) : activeRoadEvent ? (
              <section
                id="exp-road-event-card"
                className="panel card-glow-gold exp-context-card"
              >
                <div className="exp-context-head">
                  <div>
                    <div className="exp-tag-row">
                      <span className="tag tag-gold">ROADSIDE EVENT</span>
                      {activeRoadEvent.status === 'resolved' && (
                        <span className="tag tag-green">✓ Resolved</span>
                      )}
                    </div>
                    <h3 className="exp-context-title">
                      <span aria-hidden="true">{activeRoadEvent.icon}</span> {activeRoadEvent.title}
                    </h3>
                  </div>
                  {isDm && activeRoadEvent.status === 'active' && (
                    <button
                      type="button"
                      id="btn-exp-dismiss-road-event"
                      className="btn btn-xs btn-outline"
                      disabled={busy}
                      onClick={() => void runExplorationSubAction('dismiss_road_event')}
                    >
                      ✕ Dismiss
                    </button>
                  )}
                </div>

                <p className="exp-node-desc">{activeRoadEvent.description}</p>

                {activeCheckRoll && activeCheckRoll.nodeId === `road-event:${activeRoadEvent.id}` && (
                  <div className="exp-check-roll-stage">
                    <div className="exp-check-roll-head">
                      <span>🎲 {activeCheckRoll.stat} CHECK</span>
                      <span className="tag tag-outline">DC {activeCheckRoll.dc}</span>
                    </div>
                    <DiceTrayStage id="exp-node-dice-stage" roll={activeCheckRoll.roll} />
                  </div>
                )}

                {activeRoadEvent.status === 'active' ? (
                  <div className="exp-road-choices">
                    {activeRoadEvent.choices.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        id={`btn-exp-road-choice-${choice.id}`}
                        className="exp-road-choice-btn"
                        disabled={busy || isStandbyPlayer}
                        onClick={() => void handleRoadEventChoice(choice.id)}
                      >
                        <div className="exp-road-choice-head">
                          <span>
                            <span aria-hidden="true">{choice.icon}</span>{' '}
                            <strong>{choice.label}</strong>
                          </span>
                          {choice.stat && choice.dc !== undefined && (
                            <span className="tag tag-cyan">
                              {choice.stat} DC {choice.dc}
                            </span>
                          )}
                        </div>
                        {choice.description && (
                          <span className="exp-road-choice-desc">{choice.description}</span>
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  (!activeCheckRoll ||
                    activeCheckRoll.nodeId !== `road-event:${activeRoadEvent.id}` ||
                    !activeCheckRoll.revealing) && (
                    <>
                      {activeRoadEvent.resolution && (
                        <div className={`exp-resolution-card is-${activeRoadEvent.resolution.outcome}`}>
                          <div className="exp-resolution-head">
                            <div className="exp-tag-row">
                              <span
                                className={`tag ${
                                  activeRoadEvent.resolution.outcome === 'failure'
                                    ? 'tag-crimson'
                                    : 'tag-green'
                                }`}
                              >
                                {activeRoadEvent.resolution.outcome === 'failure'
                                  ? '✕ FAILED'
                                  : '✓ RESOLVED'}
                              </span>
                              <strong>{activeRoadEvent.resolution.headline}</strong>
                            </div>
                            {activeRoadEvent.resolution.rollTotal !== undefined &&
                              activeRoadEvent.resolution.dc !== undefined && (
                                <span
                                  className="tag tag-gold"
                                  title={activeRoadEvent.resolution.rollBreakdown || ''}
                                >
                                  🎲 {activeRoadEvent.resolution.rollTotal} vs DC{' '}
                                  {activeRoadEvent.resolution.dc}
                                </span>
                              )}
                          </div>
                          <p className="exp-resolution-summary">
                            {activeRoadEvent.resolution.summary}
                          </p>
                          {activeRoadEvent.resolution.rewards &&
                            activeRoadEvent.resolution.rewards.length > 0 && (
                              <div className="exp-resolution-rewards">
                                {activeRoadEvent.resolution.rewards.map((rw, idx) => {
                                  const chip = formatResolutionReward(rw);
                                  return (
                                    <span
                                      key={`${rw}-${idx}`}
                                      className={`tag ${chip.tagClass} exp-reward-pill`}
                                    >
                                      <span aria-hidden="true">{chip.icon}</span>
                                      <span>{chip.label}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                        </div>
                      )}
                      <button
                        type="button"
                        id="btn-exp-road-event-continue"
                        className="btn btn-cyan"
                        disabled={busy}
                        onClick={() => void runExplorationSubAction('dismiss_road_event')}
                      >
                        &rarr; Continue to {currentNode?.title || 'Trail'}
                      </button>
                    </>
                  )
                )}
              </section>
            ) : (
              <section id="exp-current-node-card" className="panel card-glow-cyan exp-context-card">
                {linkedActiveCombatBeat && (
                  <div className="exp-linked-combat-alert">
                    <div>
                      <strong>Active Combat Encounter:</strong> {linkedActiveCombatBeat.title}
                    </div>
                    <button
                      type="button"
                      id="btn-exp-open-linked-combat"
                      className="btn btn-sm btn-crimson"
                      onClick={() => setActiveBeatDetailId(linkedActiveCombatBeat.id)}
                    >
                      ⚔️ Open Combat Arena
                    </button>
                  </div>
                )}

                {currentNode ? (
                  <>
                    <div className="exp-context-head">
                      <div>
                        <div className="exp-tag-row">
                          <span className={`tag ${nodeKindMeta.tagClass}`}>{nodeKindMeta.label}</span>
                          {currentNode.resolved &&
                            currentNode.kind !== 'origin' &&
                            currentNode.kind !== 'destination' && (
                              <span className="tag tag-green">✓ Resolved</span>
                            )}
                          {atDestination && (
                            <span className="tag tag-gold">🏁 Final Waypoint</span>
                          )}
                        </div>
                        <h3 className="exp-context-title">{currentNode.title}</h3>
                      </div>
                      {isDm && (
                        <div className="exp-dm-node-tools">
                          <button
                            type="button"
                            id="btn-exp-dm-edit-node"
                            className={`btn btn-xs ${editingNode ? 'btn-cyan' : 'btn-outline'}`}
                            disabled={busy}
                            onClick={() => {
                              if (!editingNode) {
                                setEditTitle(currentNode.title || '');
                                setEditDc(
                                  currentNode.checkDc !== undefined ? String(currentNode.checkDc) : '',
                                );
                                setEditDesc(currentNode.description || '');
                                setEditDmNote(currentNode.dmNote || '');
                              }
                              setEditingNode((v) => !v);
                            }}
                          >
                            ✏️ {editingNode ? 'Close Edit' : 'Edit Node'}
                          </button>
                          {!hasLockout && !isResolvedJourney && !activeRoadEvent && (
                            <button
                              type="button"
                              id="btn-exp-dm-trigger-event"
                              className="btn btn-xs btn-gold"
                              disabled={busy}
                              onClick={() => void runExplorationSubAction('trigger_road_event')}
                            >
                              ✨ Road Event
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {isDm && editingNode && (
                      <form
                        className="exp-dm-edit-form"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const trimmedDc = editDc.trim();
                          const res = await runExplorationSubAction('update_node', {
                            nodeId: currentNode.id,
                            title: editTitle.trim() || currentNode.title,
                            description: editDesc,
                            dmNote: editDmNote.trim() || null,
                            ...(trimmedDc && Number.isFinite(Number(trimmedDc))
                              ? { checkDc: Math.max(1, Math.min(40, Math.trunc(Number(trimmedDc)))) }
                              : {}),
                          });
                          if (res?.ok) {
                            setEditingNode(false);
                          }
                        }}
                      >
                        <div className="exp-dm-edit-grid">
                          <label>
                            <span>Waypoint Title</span>
                            <input
                              type="text"
                              value={editTitle}
                              maxLength={64}
                              onChange={(e) => setEditTitle(e.target.value)}
                              disabled={busy}
                            />
                          </label>
                          <label>
                            <span>Check DC</span>
                            <input
                              type="number"
                              min={1}
                              max={40}
                              placeholder="Auto"
                              value={editDc}
                              onChange={(e) => setEditDc(e.target.value)}
                              disabled={busy}
                            />
                          </label>
                        </div>
                        <label>
                          <span>Description</span>
                          <textarea
                            rows={2}
                            maxLength={420}
                            value={editDesc}
                            onChange={(e) => setEditDesc(e.target.value)}
                            disabled={busy}
                          />
                        </label>
                        <label>
                          <span>DM Waypoint Note (Secret)</span>
                          <input
                            type="text"
                            maxLength={500}
                            placeholder="Optional hidden DM note..."
                            value={editDmNote}
                            onChange={(e) => setEditDmNote(e.target.value)}
                            disabled={busy}
                          />
                        </label>
                        <div className="btn-row">
                          <button type="submit" className="btn btn-xs btn-cyan" disabled={busy}>
                            ✓ Save Waypoint
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            disabled={busy}
                            onClick={() => setEditingNode(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    <p className="exp-node-desc">
                      {(currentNode.description && currentNode.description.trim()) ||
                        FALLBACK_NODE_FLAVOR[currentNode.kind] ||
                        FALLBACK_NODE_FLAVOR.unknown}
                    </p>

                    {activeCheckRoll && activeCheckRoll.nodeId === currentNode.id && (
                      <div className="exp-check-roll-stage">
                        <div className="exp-check-roll-head">
                          <span>🎲 {activeCheckRoll.stat} CHECK</span>
                          <span className="tag tag-outline">DC {activeCheckRoll.dc}</span>
                        </div>
                        <DiceTrayStage id="exp-node-dice-stage" roll={activeCheckRoll.roll} />
                      </div>
                    )}

                    {(!activeCheckRoll ||
                      activeCheckRoll.nodeId !== currentNode.id ||
                      !activeCheckRoll.revealing) &&
                      resolvedNodeSummary && (
                        <div className={`exp-resolution-card is-${resolvedNodeSummary.outcome}`}>
                          <div className="exp-resolution-head">
                            <div className="exp-tag-row">
                              <span
                                className={`tag ${
                                  resolvedNodeSummary.outcome === 'failure'
                                    ? 'tag-crimson'
                                    : resolvedNodeSummary.outcome === 'info'
                                      ? 'tag-cyan'
                                      : 'tag-green'
                                }`}
                              >
                                {resolvedNodeSummary.outcome === 'failure'
                                  ? '✕ FAILED'
                                  : resolvedNodeSummary.outcome === 'info'
                                    ? '✨ RESOLVED'
                                    : '✓ SUCCESS'}
                              </span>
                              <strong>{resolvedNodeSummary.headline}</strong>
                            </div>
                            {resolvedNodeSummary.rollTotal !== undefined &&
                              resolvedNodeSummary.dc !== undefined && (
                                <span
                                  className="tag tag-gold"
                                  title={resolvedNodeSummary.rollBreakdown || ''}
                                >
                                  🎲 {resolvedNodeSummary.rollTotal} vs DC {resolvedNodeSummary.dc}
                                </span>
                              )}
                          </div>
                          <p className="exp-resolution-summary">
                            {resolvedNodeSummary.rewards && resolvedNodeSummary.rewards.length > 0
                              ? resolvedNodeSummary.summary.replace(/\s+—\s+.*$/, '.')
                              : resolvedNodeSummary.summary}
                          </p>
                          {resolvedNodeSummary.rewards && resolvedNodeSummary.rewards.length > 0 && (
                            <div className="exp-resolution-rewards">
                              {resolvedNodeSummary.rewards.map((rw, idx) => {
                                const chip = formatResolutionReward(rw);
                                return (
                                  <span
                                    key={`${rw}-${idx}`}
                                    className={`tag ${chip.tagClass} exp-reward-pill`}
                                  >
                                    <span aria-hidden="true">{chip.icon}</span>
                                    <span>{chip.label}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                    {isDm && currentNode.dmNote && (
                      <div className="story-secret exp-dm-node-note">
                        <strong>DM Waypoint Note:</strong> {currentNode.dmNote}
                      </div>
                    )}

                    {/* Node-specific Interactions */}
                    {!isResolvedJourney && !hasLockout && (
                      <div className="exp-node-actions">
                        {currentNode.kind === 'landmark' && !currentNode.resolved && (
                          <button
                            type="button"
                            id="btn-exp-inspect-landmark"
                            className="btn btn-purple"
                            disabled={busy}
                            onClick={() => void handleNodeCheckAction('inspect_landmark')}
                          >
                            🔍 Inspect Landmark ({currentNode.checkStat || 'PER'} DC {currentNode.checkDc || 11 + beat.floor})
                          </button>
                        )}

                        {currentNode.kind === 'hazard' && !currentNode.resolved && (
                          <button
                            type="button"
                            id="btn-exp-resolve-hazard"
                            className="btn btn-gold"
                            disabled={busy}
                            onClick={() => void handleNodeCheckAction('resolve_hazard')}
                          >
                            ⚡ Navigate Hazard ({currentNode.checkStat || 'AGI'} DC {currentNode.checkDc || 11 + beat.floor})
                          </button>
                        )}

                        {currentNode.kind === 'camp' && !currentNode.resolved && (
                          <button
                            type="button"
                            id="btn-exp-camp-rest"
                            className="btn exp-btn-green"
                            disabled={busy}
                            onClick={() =>
                              void runExplorationSubAction('camp_rest', {
                                ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
                              })
                            }
                          >
                            ⛺ Short Rest (+50% HP/MP, -15 Threat)
                          </button>
                        )}

                        {currentNode.kind === 'chest' && !currentNode.resolved && (
                          <button
                            type="button"
                            id="btn-exp-open-chest"
                            className="btn btn-gold"
                            disabled={busy}
                            onClick={() =>
                              void runExplorationSubAction('open_node_chest', {
                                ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
                              })
                            }
                          >
                            📦 Open {currentNode.chestTier || 'Trail'} Cache
                          </button>
                        )}

                        {currentNode.kind === 'npc' && currentNode.npc && (
                          <div className="exp-npc-box">
                            <div className="exp-npc-head">
                              <TokenIconSvg
                                type="npc"
                                name={currentNode.npc.name}
                                iconId={currentNode.npc.iconId}
                                npcRole={currentNode.npc.npcRole}
                                size={36}
                              />
                              <div>
                                <strong>{currentNode.npc.name}</strong>
                                <div className="small muted">{currentNode.npc.npcRole}</div>
                              </div>
                            </div>
                            <p className="exp-npc-quote">&ldquo;{currentNode.npc.dialogue}&rdquo;</p>
                            <div className="exp-action-pair">
                              <button
                                type="button"
                                id="btn-exp-talk-npc"
                                className="btn btn-sm btn-cyan"
                                disabled={busy}
                                onClick={() => void handleTalkNpc()}
                              >
                                💬 Speak{currentNode.npc.rewardClaimed ? ' Again' : ' & Greet'}
                              </button>
                              <button
                                type="button"
                                id="btn-exp-recruit-npc"
                                className="btn btn-sm btn-gold"
                                disabled={busy || isNpcRecruited}
                                onClick={() =>
                                  void runExplorationSubAction('recruit_node_npc', {
                                    ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
                                  })
                                }
                              >
                                {isNpcRecruited ? '🏘️ Joined Settlement ✓' : '🏘️ Recruit to Settlement'}
                              </button>
                            </div>
                          </div>
                        )}

                        {atDestination && (
                          <button
                            type="button"
                            id="btn-exp-complete-journey"
                            className="btn btn-gold"
                            disabled={busy}
                            onClick={() => void runExplorationSubAction('complete_journey')}
                          >
                            🏁 Complete Journey{beat.xpReward > 0 ? ` (+${beat.xpReward} XP)` : ''}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Adjacent Waypoint Quick-Move / Vote Chips */}
                    {!isResolvedJourney && !hasLockout && adjacentNodes.length > 0 && (
                      <div className="exp-next-paths">
                        <div className="exp-sub-label">
                          {isDm ? 'ADVANCE PARTY TO' : 'VOTE NEXT WAYPOINT'}
                        </div>
                        <div className="exp-next-btn-row">
                          {(() => {
                            const curX = Number(currentNode?.x ?? 0);
                            const hiddenForward = adjacentNodes
                              .filter(
                                (a) => !(a.revealed || (isDm && showSecrets)) && Number(a.x ?? 0) >= curX - 5,
                              )
                              .sort((a, b) => Number(a.y ?? 0) - Number(b.y ?? 0));
                            return adjacentNodes.map((adj) => {
                              const visible = Boolean(adj.revealed || (isDm && showSecrets));
                              let label = visible ? adj.title : 'Unexplored Waypoint';
                              if (!visible) {
                                if (Number(adj.x ?? 0) < curX - 5) {
                                  label = 'Unexplored (Back)';
                                } else if (hiddenForward.length > 1) {
                                  const posIdx = hiddenForward.findIndex((h) => h.id === adj.id);
                                  const dir =
                                    posIdx === 0
                                      ? 'North Path'
                                      : posIdx === hiddenForward.length - 1
                                        ? 'South Path'
                                        : 'Center Path';
                                  label = `Unexplored (${dir})`;
                                }
                              }
                              const votes = Object.values(exp.moveVotes || {}).filter((id) => id === adj.id).length;
                              const isMyVote = myVoteNodeId === adj.id;
                              return (
                                <button
                                  key={adj.id}
                                  type="button"
                                  className={`btn btn-sm ${isMyVote ? 'btn-gold' : 'btn-outline'}`}
                                  disabled={busy}
                                  onClick={() => handleSelectNode(adj.id)}
                                >
                                  <span>&rarr; {label}</span>
                                  {votes > 0 && (
                                    <span className="tag tag-cyan" style={{ padding: '1px 6px' }}>
                                      {votes}/{Math.max(1, livingParty.length)}
                                    </span>
                                  )}
                                </button>
                              );
                            });
                          })()}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="muted small">No active waypoint selected.</p>
                )}

                {/* Compact Collapsible Travel Log */}
                <details className="exp-travel-log">
                  <summary className="exp-travel-log-summary">
                    <span>📜 Travel Log</span>
                    <span className="tag tag-outline">{(exp.travelLog || []).length}</span>
                  </summary>
                  <div className="exp-log-scroll">
                    {(exp.travelLog || []).length > 0 ? (
                      (exp.travelLog || []).map((entry) => (
                        <div key={entry.id} className={`exp-log-line is-${entry.tone}`}>
                          {entry.text}
                        </div>
                      ))
                    ) : (
                      <div className="small muted">No trail events logged yet.</div>
                    )}
                  </div>
                </details>
              </section>
            )}
    </>
  );

  const weatherChip = (
    <div className="exp-weather-chip" title={exp.weather?.effectSummary || ''}>
      <span className="exp-weather-icon" aria-hidden="true">
        🌤️
      </span>
      <div className="exp-weather-text">
        <strong>{exp.weather?.label || 'Overcast Calm'}</strong>
        <span>
          Ambush {Number(exp.weather?.ambushMod || 0) >= 0 ? `+${exp.weather?.ambushMod || 0}` : exp.weather?.ambushMod}% &bull; Checks{' '}
          {Number(exp.weather?.checkMod || 0) >= 0 ? `+${exp.weather?.checkMod || 0}` : exp.weather?.checkMod}
        </span>
      </div>
    </div>
  );

  const playerVitalsStrip =
    !isDm && me ? (
      <div className="exp-player-vitals-bar">
        <div className="exp-vitals-pills">
          <span className="tag tag-crimson">
            ❤️ {me.hp}/{me.maxHp}
          </span>
          <span className="tag tag-cyan">
            💧 {me.mp}/{me.maxMp}
          </span>
          <span className="tag tag-gold">🪙 {me.currency?.gold || 0}G</span>
          {(me.activeEffects || []).length > 0 && (
            <span className="tag tag-purple">
              ✨ {(me.activeEffects || []).length} Effect{(me.activeEffects || []).length === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <button
          type="button"
          id="btn-exp-player-sheet"
          className="btn btn-xs btn-outline"
          onClick={() => setSheetOpen(true)}
        >
          🪪 Sheet &amp; Modifiers
        </button>
      </div>
    ) : null;

  const playerSheetDrawer =
    sheetOpen && !isDm && me ? (
      <div
        className="exp-char-sheet-backdrop"
        onClick={() => setSheetOpen(false)}
      >
        <section
          id="exp-player-sheet-drawer"
          className="exp-char-drawer panel card-glow-cyan"
          role="dialog"
          aria-modal="true"
          aria-label="Character Sheet"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="exp-mobile-sheet-head">
            <div>
              <strong>{me.name}</strong>{' '}
              <span className="muted small">
                Lv {me.level} {me.className || 'Adventurer'}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-xs btn-outline"
              onClick={() => setSheetOpen(false)}
            >
              ✕ Close
            </button>
          </div>
          <div className="exp-char-drawer-body">
            <div className="exp-tag-row">
              <span className="tag tag-crimson">❤️ HP {me.hp}/{me.maxHp}</span>
              <span className="tag tag-cyan">💧 MP {me.mp}/{me.maxMp}</span>
              <span className="tag tag-outline">🛡️ AC {me.ac}</span>
              <span className="tag tag-outline">DR {me.dr || 0}</span>
              <span className="tag tag-gold">🪙 {me.currency?.gold || 0}G</span>
              <span className="tag tag-purple">✨ {me.xp || 0}/{me.xpToNext || me.level * 100} XP</span>
            </div>
            <div className="exp-char-stat-grid">
              {(['STR', 'AGI', 'VIT', 'INT', 'PER', 'LUCK'] as const).map((statKey) => {
                const score = Number(me.stats?.[statKey] ?? 10);
                const mod = computeStatModifier(score, state?.mechanics, me);
                return (
                  <div key={statKey} className="exp-char-stat-cell">
                    <span className="exp-sub-label">{statKey}</span>
                    <strong>{mod >= 0 ? `+${mod}` : mod}</strong>
                    <span className="muted small">{score}</span>
                  </div>
                );
              })}
            </div>
            {(me.activeEffects || []).length > 0 && (
              <div className="exp-tag-row">
                {(me.activeEffects || []).map((eff) => (
                  <span
                    key={eff.id}
                    className={`tag ${eff.category === 'buff' ? 'tag-green' : 'tag-crimson'}`}
                  >
                    {formatActiveUnitEffect(eff)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    ) : null;

  const mapNodeElement = (
    <ExplorationMapSvg
      exploration={exp}
      isDm={isDm}
      showSecrets={showSecrets}
      onToggleSecrets={() => setShowSecrets((v) => !v)}
      partyCount={livingParty.length}
      partyMembers={partyAdventurers}
      myVoteNodeId={myVoteNodeId}
      locked={hasLockout || isResolvedJourney || isStandbyPlayer}
      busy={busy}
      onSelectNode={handleSelectNode}
    />
  );

  const renderMobileActionButtons = () => {
    if (activeSkirmish) {
      return (
        <button
          type="button"
          className="btn btn-sm btn-crimson"
          onClick={() => setMobileSheet('node')}
        >
          ⚔️ Open Skirmish
        </button>
      );
    }
    if (pendingAmbush) {
      return (
        <button
          type="button"
          className="btn btn-sm btn-crimson"
          onClick={() => setMobileSheet('node')}
        >
          ⚠️ Resolve Ambush
        </button>
      );
    }
    if (activeRoadEvent) {
      return activeRoadEvent.status === 'active' ? (
        <button
          type="button"
          className="btn btn-sm btn-gold"
          onClick={() => setMobileSheet('node')}
        >
          ✨ Road Event
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-sm btn-cyan"
          disabled={busy}
          onClick={() => void runExplorationSubAction('dismiss_road_event')}
        >
          &rarr; Continue
        </button>
      );
    }
    if (linkedActiveCombatBeat) {
      return (
        <button
          type="button"
          className="btn btn-sm btn-crimson"
          onClick={() => setActiveBeatDetailId(linkedActiveCombatBeat.id)}
        >
          ⚔️ Combat
        </button>
      );
    }

    const canTriggerNodeAction = Boolean(
      currentNode &&
        !hasLockout &&
        !isResolvedJourney &&
        (currentNode.kind === 'destination' || !currentNode.resolved),
    );

    const primaryNodeBtn = (() => {
      if (!canTriggerNodeAction || !currentNode) return null;
      if (currentNode.kind === 'destination') {
        return (
          <button
            type="button"
            className="btn btn-sm btn-gold"
            disabled={busy}
            onClick={() => void runExplorationSubAction('complete_journey')}
          >
            🏁 Complete
          </button>
        );
      }
      if (currentNode.kind === 'npc' && currentNode.npc) {
        return (
          <button
            type="button"
            className="btn btn-sm btn-cyan"
            disabled={busy}
            onClick={() => void handleTalkNpc()}
          >
            💬 Talk
          </button>
        );
      }
      if (currentNode.kind === 'camp') {
        return (
          <button
            type="button"
            className="btn btn-sm exp-btn-green"
            disabled={busy}
            onClick={() =>
              void runExplorationSubAction('camp_rest', {
                ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
              })
            }
          >
            🔥 Rest
          </button>
        );
      }
      if (currentNode.kind === 'chest') {
        return (
          <button
            type="button"
            className="btn btn-sm btn-gold"
            disabled={busy}
            onClick={() =>
              void runExplorationSubAction('open_node_chest', {
                ...(actingCharacterId ? { characterId: actingCharacterId } : {}),
              })
            }
          >
            🗝️ Open
          </button>
        );
      }
      if (currentNode.kind === 'landmark') {
        return (
          <button
            type="button"
            className="btn btn-sm btn-purple"
            disabled={busy}
            onClick={() => void handleNodeCheckAction('inspect_landmark')}
          >
            🔍 Inspect
          </button>
        );
      }
      if (currentNode.kind === 'hazard') {
        return (
          <button
            type="button"
            className="btn btn-sm btn-gold"
            disabled={busy}
            onClick={() => void handleNodeCheckAction('resolve_hazard')}
          >
            ⚡ Cross
          </button>
        );
      }
      if (currentNode.kind === 'crossroads') {
        return (
          <button
            type="button"
            className="btn btn-sm btn-cyan"
            onClick={() => setMobileSheet('node')}
          >
            🎲 Details
          </button>
        );
      }
      return null;
    })();

    const singleAdj = adjacentNodes.length === 1 ? adjacentNodes[0] : null;
    const alreadyVoted = Boolean(singleAdj && !isDm && myVoteNodeId === singleAdj.id);

    const moveBtn =
      !hasLockout && !isResolvedJourney && !isStandbyPlayer && adjacentNodes.length > 0 ? (
        singleAdj ? (
          <button
            type="button"
            className={`btn btn-sm ${alreadyVoted ? 'btn-gold' : 'btn-cyan'}`}
            disabled={busy}
            onClick={() => handleSelectNode(singleAdj.id)}
          >
            {isDm ? '→ Advance' : alreadyVoted ? '✓ Voted' : '→ Vote Move'}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => setMobileSheet('node')}
          >
            🧭 {adjacentNodes.length} Paths
          </button>
        )
      ) : null;

    return (
      <>
        {primaryNodeBtn}
        {moveBtn}
        {!primaryNodeBtn && !moveBtn && (
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => setMobileSheet('node')}
          >
            📍 Details
          </button>
        )}
      </>
    );
  };

  if (isMobileViewport) {
    const mobileSheetTitle =
      mobileSheet === 'pace'
        ? 'Travel Pace & Threat'
        : mobileSheet === 'role'
          ? 'Party Role'
          : mobileSheet === 'story'
            ? 'Trail Story & Weather'
            : activeSkirmish
              ? 'Active Skirmish'
              : pendingAmbush
                ? 'High-Threat Ambush'
                : activeRoadEvent
                  ? activeRoadEvent.title
                  : currentNode?.title || 'Current Waypoint';

    return (
      <section id="beat-detail-view" className="view active app-shell exp-shell exp-mobile-shell">
        <header className="topbar exp-mobile-topbar">
          <div className="exp-mobile-topbar-row">
            <button
              type="button"
              id="btn-close-beat-detail"
              className="btn btn-sm btn-outline exp-mobile-back-btn"
              onClick={onClose}
            >
              &larr;
            </button>
            <div className="exp-mobile-title-wrap">
              <span id="beat-detail-floor" className="tag tag-gold">
                {beat.floor}F
              </span>
              {designatedParty && (
                <span className="tag tag-purple exp-party-badge" title={`Designated Party: ${designatedParty.name}`}>
                  🛡️ {designatedParty.name}
                </span>
              )}
              <h3 id="beat-detail-title" className="exp-mobile-title">
                {beat.title}
              </h3>
            </div>
            <div className="exp-mobile-topbar-right">
              {!isDm && me && (
                <button
                  type="button"
                  id="btn-exp-mobile-sheet"
                  className="exp-mobile-weather-btn"
                  onClick={() => setSheetOpen(true)}
                  title={`HP ${me.hp}/${me.maxHp} • Open Character Sheet`}
                  aria-label="Open Character Sheet"
                >
                  🪪
                </button>
              )}
              <button
                type="button"
                className={`exp-mobile-threat-pill ${threatTone}`}
                onClick={() => setMobileSheet((prev) => (prev === 'pace' ? 'none' : 'pace'))}
                title="Trail Threat"
              >
                {threatVal}%
              </button>
              <button
                type="button"
                className="exp-mobile-weather-btn"
                onClick={() => setMobileSheet((prev) => (prev === 'story' ? 'none' : 'story'))}
                title={exp.weather?.label || 'Overcast Calm'}
                aria-label="Open Trail Story and Weather"
              >
                🌤️
              </button>
            </div>
          </div>
          <div
            className="exp-mobile-threat-bar"
            role="progressbar"
            aria-valuenow={threatVal}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={`exp-mobile-threat-fill ${threatTone}`} style={{ width: `${threatVal}%` }} />
          </div>
        </header>

        <main className="app-content exp-content exp-mobile-map-stage">
          {!isDm && !isLive && (
            <div className="alert-banner warning exp-mobile-paused-banner">
              <strong>PAUSED</strong>{' '}
              <span>{state?.session?.pausedMessage || 'Waiting for DM'}</span>
            </div>
          )}
          {isStandbyPlayer && designatedParty && (
            <div className="alert-banner exp-mobile-paused-banner">
              <strong>STANDBY</strong>{' '}
              <span>Active Party: {designatedParty.name}</span>
            </div>
          )}
          {arrivalBanner && !activeSkirmish && !pendingAmbush && (
            <div className="exp-mobile-arrival-banner" role="status" aria-live="polite">
              <button
                type="button"
                className="exp-mobile-arrival-body"
                onClick={() => {
                  setArrivalBanner(null);
                  setMobileSheet('node');
                }}
              >
                <span className="exp-mobile-arrival-kicker">ARRIVED • {arrivalBanner.title}</span>
                <span className="exp-mobile-arrival-text">{arrivalBanner.text}</span>
              </button>
              <button
                type="button"
                className="exp-mobile-arrival-close"
                aria-label="Dismiss arrival narration"
                onClick={() => setArrivalBanner(null)}
              >
                ✕
              </button>
            </div>
          )}
          {mapNodeElement}
        </main>

        <div className="exp-mobile-action-bar">
          <div className="exp-mobile-action-top">
            <button
              type="button"
              className="exp-mobile-node-summary"
              onClick={() => setMobileSheet('node')}
            >
              <span
                className={`tag ${
                  activeSkirmish || pendingAmbush
                    ? 'tag-crimson'
                    : activeRoadEvent
                      ? 'tag-gold'
                      : currentKindBadge.tagClass
                }`}
              >
                {activeSkirmish
                  ? 'SKIRMISH'
                  : pendingAmbush
                    ? 'AMBUSH'
                    : activeRoadEvent
                      ? 'ROAD EVENT'
                      : currentKindBadge.label}
              </span>
              <strong className="exp-mobile-node-title">
                {activeSkirmish
                  ? activeSkirmish.title
                  : pendingAmbush
                    ? pendingAmbush.title
                    : activeRoadEvent
                      ? `${activeRoadEvent.icon} ${activeRoadEvent.title}`
                      : currentNode?.title || 'Trailhead'}
              </strong>
            </button>
            <div className="exp-mobile-action-btns">{renderMobileActionButtons()}</div>
          </div>
          {currentNodeFlavor && (
            <button
              key={exp.currentNodeId}
              type="button"
              className="exp-mobile-node-flavor"
              onClick={() => setMobileSheet('node')}
            >
              {currentNodeFlavor}
            </button>
          )}
        </div>

        <nav className="exp-mobile-dock" aria-label="Exploration Controls">
          <button
            type="button"
            aria-pressed={mobileSheet === 'pace'}
            className={`exp-mobile-dock-btn${mobileSheet === 'pace' ? ' is-active' : ''}`}
            onClick={() => setMobileSheet((prev) => (prev === 'pace' ? 'none' : 'pace'))}
          >
            <span className="exp-mobile-dock-icon" aria-hidden="true">🥾</span>
            <span className="exp-mobile-dock-label">{activePaceOpt?.label || 'Pace'}</span>
          </button>
          <button
            type="button"
            aria-pressed={mobileSheet === 'role'}
            className={`exp-mobile-dock-btn${mobileSheet === 'role' ? ' is-active' : ''}`}
            onClick={() => setMobileSheet((prev) => (prev === 'role' ? 'none' : 'role'))}
          >
            <span className="exp-mobile-dock-icon" aria-hidden="true">{activeRoleOpt?.icon || '🧭'}</span>
            <span className="exp-mobile-dock-label">{activeRoleOpt?.label || 'Role'}</span>
          </button>
          <button
            type="button"
            aria-pressed={mobileSheet === 'node'}
            className={`exp-mobile-dock-btn${mobileSheet === 'node' ? ' is-active' : ''}${
              activeSkirmish || pendingAmbush || activeRoadEvent?.status === 'active'
                ? ' is-alert'
                : ''
            }`}
            onClick={() => setMobileSheet((prev) => (prev === 'node' ? 'none' : 'node'))}
          >
            <span className="exp-mobile-dock-icon" aria-hidden="true">
              {activeSkirmish || pendingAmbush
                ? '⚔️'
                : activeRoadEvent
                  ? activeRoadEvent.icon
                  : '📍'}
            </span>
            <span className="exp-mobile-dock-label">
              {activeSkirmish || pendingAmbush
                ? 'Fight'
                : activeRoadEvent
                  ? 'Event'
                  : 'Node'}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={mobileSheet === 'story'}
            className={`exp-mobile-dock-btn${mobileSheet === 'story' ? ' is-active' : ''}`}
            onClick={() => setMobileSheet((prev) => (prev === 'story' ? 'none' : 'story'))}
          >
            <span className="exp-mobile-dock-icon" aria-hidden="true">📜</span>
            <span className="exp-mobile-dock-label">Story</span>
          </button>
        </nav>

        {mobileSheet !== 'none' && (
          <div
            className="exp-mobile-sheet-backdrop"
            onClick={() => setMobileSheet('none')}
          >
            <section
              className="exp-mobile-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={mobileSheetTitle}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="exp-mobile-sheet-handle" aria-hidden="true" />
              <div className="exp-mobile-sheet-head">
                <strong>{mobileSheetTitle}</strong>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setMobileSheet('none')}
                >
                  ✕ Close
                </button>
              </div>
              <div className="exp-mobile-sheet-body">
                {mobileSheet === 'pace' && (
                  <div className="exp-mobile-sheet-stack">
                    {threatBox}
                    {paceControls}
                  </div>
                )}
                {mobileSheet === 'role' && (
                  <div className="exp-mobile-sheet-stack">{roleControls}</div>
                )}
                {mobileSheet === 'node' && contextCard}
                {mobileSheet === 'story' && (
                  <div className="exp-mobile-sheet-stack">
                    {weatherChip}
                    <div
                      id="beat-detail-status-strip"
                      className="dmhud-status-pill exp-status-pill"
                      role="status"
                      aria-live="polite"
                    >
                      <span className={`tag ${isDuplicateNarration ? 'tag-cyan' : statusTagClass}`}>
                        {statusPillTitle}
                      </span>
                      <span className="exp-status-msg">{statusPillMessage}</span>
                    </div>
                    {(beat.narration || (isDm && beat.dmSecret)) && (
                      <div className="exp-narration-wrap">
                        {beat.narration && (
                          <div id="beat-detail-narration" className="story-narration exp-narration">
                            {beat.narration}
                          </div>
                        )}
                        {isDm && beat.dmSecret && (
                          <div id="beat-detail-secret" className="story-secret">
                            <strong>DM Secret:</strong> {beat.dmSecret}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="panel exp-mobile-log-panel">
                      <div className="exp-telemetry-head">
                        <span className="exp-sub-label">TRAVEL LOG</span>
                        <span className="tag tag-outline">{(exp.travelLog || []).length}</span>
                      </div>
                      <div className="exp-log-scroll">
                        {(exp.travelLog || []).length > 0 ? (
                          (exp.travelLog || []).map((entry) => (
                            <div key={entry.id} className={`exp-log-line is-${entry.tone}`}>
                              {entry.text}
                            </div>
                          ))
                        ) : (
                          <div className="small muted">No trail events logged yet.</div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
        {playerSheetDrawer}
      </section>
    );
  }

  return (
    <section id="beat-detail-view" className="view active app-shell exp-shell">
      {/* Header Bar */}
      <header className="topbar exp-topbar">
        <div className="exp-topbar-row">
          <div className="exp-topbar-left">
            <button
              type="button"
              id="btn-close-beat-detail"
              className="btn btn-sm btn-outline"
              onClick={onClose}
            >
              &larr; Back
            </button>
            <div className="exp-title-group">
              <h3 id="beat-detail-title" className="exp-title">
                {beat.title}
              </h3>
              <div className="exp-badge-strip">
                <span id="beat-detail-floor" className="tag tag-gold">
                  {beat.floor}F
                </span>
                <span
                  id="beat-detail-status"
                  className={`tag ${isResolvedJourney ? 'tag-green' : 'tag-cyan'}`}
                >
                  {isResolvedJourney ? 'JOURNEY COMPLETE' : 'EXPLORATION'}
                </span>
                {Boolean(beat.xpReward) && (
                  <span id="beat-detail-xp" className="tag tag-purple">
                    +{beat.xpReward} XP
                  </span>
                )}
                {designatedParty && (
                  <span className="tag tag-gold exp-party-badge">
                    🛡️ {designatedParty.name} ({partyAdventurers.length})
                  </span>
                )}
              </div>
            </div>
          </div>

          {weatherChip}
        </div>

        {/* Threat Gauge + Pace + Role Controls */}
        <div className="exp-controls-strip">
          {threatBox}
          {paceControls}
          {roleControls}
        </div>
      </header>

      <main className="app-content exp-content">
        <div id="beat-detail-status-strip" className="dmhud-status-pill exp-status-pill" role="status" aria-live="polite">
          <span className={`tag ${isDuplicateNarration ? 'tag-cyan' : statusTagClass}`}>
            {statusPillTitle}
          </span>
          <span className="exp-status-msg">{statusPillMessage}</span>
        </div>

        {playerVitalsStrip}

        {!isDm && !isLive && (
          <div className="alert-banner warning exp-banner">
            <div>
              <strong>SESSION PAUSED</strong>{' '}
              <span>{state?.session?.pausedMessage || 'Waiting for DM — peaceful trail prep remains open.'}</span>
            </div>
          </div>
        )}

        {isStandbyPlayer && designatedParty && (
          <div className="alert-banner exp-banner">
            <div>
              <strong>STANDBY ADVENTURER</strong>{' '}
              <span>
                Active Exploration Party: <strong>{designatedParty.name}</strong>. You can spectate while designated members explore.
              </span>
            </div>
          </div>
        )}

        {(beat.narration || (isDm && beat.dmSecret)) && (
          <div className="exp-narration-wrap">
            {beat.narration && (
              <div id="beat-detail-narration" className="story-narration exp-narration">
                {beat.narration}
              </div>
            )}
            {isDm && beat.dmSecret && (
              <div id="beat-detail-secret" className="story-secret">
                <strong>DM Secret:</strong> {beat.dmSecret}
              </div>
            )}
          </div>
        )}

        <div className="exp-main-grid">
          {/* Interactive SVG Point-Crawl Map */}
          {mapNodeElement}

          {/* Context Card: Switches cleanly between Skirmish, High-Threat Ambush, and Current Node */}
          <div className="exp-context-col">{contextCard}</div>
        </div>
      </main>
      {playerSheetDrawer}
    </section>
  );
}
