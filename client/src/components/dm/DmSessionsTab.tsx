import { useMemo, useState } from 'react';
import {
  buildCutsceneOfferFromNotes,
  getCutscenePresetById,
  getFloorThemeLabel,
  type BeatEncounterSpec,
  type BeatTreasureSpec,
  type BeatUnlockReward,
  type CampaignSession,
  type ExplorationBeatState,
  type ExplorationHubState,
  type ExplorationNode,
  type ExplorationNodeKind,
  type SessionOutlineItem,
  type SettlementBuildState,
  type StoryPromptBranch,
} from '../../../../shared';
import { useVtt } from '../../context/VttContext';
import { ExplorationMapSvg } from '../exploration/ExplorationMapSvg';
import { BooksIcon, CompassIcon, FilmIcon, SparklesIcon } from '../Icons';

const NODE_KIND_OPTIONS: Array<{ value: ExplorationNodeKind; label: string }> = [
  { value: 'origin', label: 'Origin' },
  { value: 'crossroads', label: 'Crossroads' },
  { value: 'landmark', label: 'Landmark' },
  { value: 'camp', label: 'Camp' },
  { value: 'ambush', label: 'Ambush' },
  { value: 'chest', label: 'Chest' },
  { value: 'npc', label: 'NPC' },
  { value: 'hazard', label: 'Hazard' },
  { value: 'destination', label: 'Destination' },
];

interface ManifestedDraftPayload {
  beatType: 'narration' | 'combat' | 'exploration' | 'settlement_build' | 'exploration_hub';
  preset: string;
  title: string;
  floor: number;
  xpReward: number;
  maxRounds: number;
  gridSize: number;
  narration: string;
  dmSecret: string;
  biome: string;
  terrainPrompt: string;
  terrain: unknown[];
  encounters: BeatEncounterSpec[];
  npcs: unknown[];
  chests: unknown[];
  treasures: BeatTreasureSpec[];
  newRosterEntries?: unknown;
  exploration?: ExplorationBeatState | null;
  settlementBuild?: SettlementBuildState | null;
  explorationHub?: ExplorationHubState | null;
  completionUnlocks?: BeatUnlockReward[];
  promptQuestion?: string;
  promptOptions?: string[];
  promptBranches?: StoryPromptBranch[];
}

export function DmSessionsTab({
  onOpenSessionBeats,
  onOpenBeat,
}: {
  onOpenSessionBeats: () => void;
  onOpenBeat: (beatId: string) => void;
}) {
  const { state, sendAction, pushLocalToast } = useVtt();
  const [rawNotes, setRawNotes] = useState('');
  const [titleHint, setTitleHint] = useState('');
  const [genFloor, setGenFloor] = useState(1);
  const [skimming, setSkimming] = useState(false);

  const plannedSessions = useMemo(() => state?.plannedSessions || [], [state?.plannedSessions]);
  const activePlannedSessionId = state?.session?.activePlannedSessionId || null;

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [expandedNotesIds, setExpandedNotesIds] = useState<Record<string, boolean>>({});
  const [showRawNotes, setShowRawNotes] = useState(false);

  // Per-item beat generation & review state (isolated so concurrent generates never clobber drafts)
  const [generatingByItem, setGeneratingByItem] = useState<Record<string, boolean>>({});
  const [draftsByItem, setDraftsByItem] = useState<Record<string, ManifestedDraftPayload>>({});
  const [activeReviewItemId, setActiveReviewItemId] = useState<string | null>(null);
  const [reviewSelectedNodeId, setReviewSelectedNodeId] = useState<string | null>(null);
  const [savingBeat, setSavingBeat] = useState(false);

  const reviewDraft = activeReviewItemId ? draftsByItem[activeReviewItemId] ?? null : null;

  const updateActiveReviewDraft = (updater: (prev: ManifestedDraftPayload) => ManifestedDraftPayload) => {
    if (!activeReviewItemId) return;
    setDraftsByItem((prev) => {
      const current = prev[activeReviewItemId];
      if (!current) return prev;
      return { ...prev, [activeReviewItemId]: updater(current) };
    });
  };

  const unlockedFloors = useMemo(
    () => (state?.map?.floors || []).filter((f) => Number(f.number) >= 1),
    [state?.map?.floors],
  );

  const selectedSession: CampaignSession | null = useMemo(() => {
    if (selectedSessionId) {
      const found = plannedSessions.find((s) => s.id === selectedSessionId);
      if (found) return found;
    }
    if (activePlannedSessionId) {
      const active = plannedSessions.find((s) => s.id === activePlannedSessionId);
      if (active) return active;
    }
    return plannedSessions[0] || null;
  }, [plannedSessions, selectedSessionId, activePlannedSessionId]);

  if (!state) return null;

  const handleSkimNotes = async () => {
    if (!rawNotes.trim()) {
      pushLocalToast({
        title: 'NOTES REQUIRED',
        message: 'Paste your Google Doc chapter or session notes first.',
        category: 'warning',
      });
      return;
    }
    setSkimming(true);
    try {
      const res = await sendAction<{ session?: CampaignSession; usedAi?: boolean }>('session_plan_action', {
        subAction: 'skim_session_outline',
        rawNotes,
        floor: genFloor,
        titleHint: titleHint.trim() || undefined,
      });
      if (res?.session) {
        setSelectedSessionId(res.session.id);
        setRawNotes('');
        setTitleHint('');
        setActiveReviewItemId(null);
        setDraftsByItem({});
        pushLocalToast({
          title: 'SESSION OUTLINE READY',
          message: `Skimmed "${res.session.title}" into ${res.session.outline.length} beat(s)${res.usedAi ? ' with AI' : ''}.`,
          category: 'info',
        });
      }
    } finally {
      setSkimming(false);
    }
  };

  const handleCreateBlankSession = async () => {
    const res = await sendAction<{ session?: CampaignSession }>('session_plan_action', {
      subAction: 'create_planned_session',
      title: titleHint.trim() || `Floor ${genFloor} Session`,
      floor: genFloor,
      outline: [],
    });
    if (res?.session) {
      setSelectedSessionId(res.session.id);
      setTitleHint('');
    }
  };

  const handleStartSession = async (sessionId: string) => {
    const res = await sendAction('session_plan_action', {
      subAction: 'start_planned_session',
      sessionId,
    });
    if (res) {
      onOpenSessionBeats();
    }
  };

  const handleStopSessionFilter = async (sessionId: string) => {
    await sendAction('session_plan_action', {
      subAction: 'stop_planned_session',
      sessionId,
    });
  };

  const handleDeleteSession = async (sess: CampaignSession) => {
    if (!window.confirm(`Delete planned session "${sess.title}"? (Created beats will be kept.)`)) return;
    await sendAction('session_plan_action', {
      subAction: 'delete_planned_session',
      sessionId: sess.id,
    });
    if (selectedSessionId === sess.id) {
      setSelectedSessionId(null);
    }
  };

  const persistOutline = async (sess: CampaignSession, nextOutline: SessionOutlineItem[], nextTitle?: string) => {
    await sendAction('session_plan_action', {
      subAction: 'update_planned_session',
      sessionId: sess.id,
      ...(nextTitle !== undefined ? { title: nextTitle } : {}),
      outline: nextOutline,
    });
  };

  const handleUpdateOutlineItem = async (
    sess: CampaignSession,
    itemId: string,
    patch: Partial<SessionOutlineItem>,
  ) => {
    const next = sess.outline.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
    await persistOutline(sess, next);
  };

  const handleMoveOutlineItem = async (sess: CampaignSession, idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= sess.outline.length) return;
    const next = [...sess.outline];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    await persistOutline(sess, next);
  };

  const handleRemoveOutlineItem = async (sess: CampaignSession, itemId: string) => {
    const next = sess.outline.filter((it) => it.id !== itemId);
    if (activeReviewItemId === itemId) {
      setActiveReviewItemId(null);
    }
    setDraftsByItem((prev) => {
      if (!prev[itemId]) return prev;
      const nextMap = { ...prev };
      delete nextMap[itemId];
      return nextMap;
    });
    await persistOutline(sess, next);
  };

  const handleAddOutlineItem = async (sess: CampaignSession) => {
    const newItem: SessionOutlineItem = {
      id: `out-${Date.now().toString(36)}-${Math.floor(Math.random() * 90 + 10)}`,
      title: `Beat ${sess.outline.length + 1}`,
      beatType: 'exploration',
      floor: sess.floor,
      summary: 'New planned beat.',
      sourceNotes: '',
      generatedBeatId: null,
    };
    await persistOutline(sess, [...sess.outline, newItem]);
  };

  const handleGenerateBeatForItem = async (sess: CampaignSession, item: SessionOutlineItem) => {
    setGeneratingByItem((prev) => ({ ...prev, [item.id]: true }));
    try {
      const floorObj = (state.map?.floors || []).find((f) => Number(f.number) === Number(item.floor || sess.floor));
      const themeId = floorObj?.theme || 'forest';
      const preset =
        item.beatType === 'exploration_hub'
          ? 'exploration_hub'
          : item.beatType === 'settlement_build'
            ? 'settlement_build'
            : item.beatType === 'exploration'
              ? 'exploration'
              : item.beatType === 'combat'
                ? 'ambush'
                : 'choice';
      const res = await sendAction<{ draft?: ManifestedDraftPayload; usedAi?: boolean }>('story_action', {
        subAction: 'manifest_beat_draft',
        prompt: item.sourceNotes?.trim() || `${item.title}\n${item.summary || ''}`.trim(),
        sessionId: sess.id,
        preset,
        beatType: item.beatType,
        floor: item.floor || sess.floor,
        themeId,
        gridSize: 20,
      });
      if (res?.draft) {
        const draftWithTitle: ManifestedDraftPayload = {
          ...res.draft,
          title: res.draft.title || `${item.floor || sess.floor}F • ${item.title}`,
        };
        setDraftsByItem((prev) => ({ ...prev, [item.id]: draftWithTitle }));
        setActiveReviewItemId(item.id);
        const firstEditable =
          draftWithTitle.exploration?.nodes.find((n) => n.kind !== 'origin' && n.kind !== 'destination') ||
          draftWithTitle.exploration?.nodes[0];
        setReviewSelectedNodeId(firstEditable?.id || null);
      }
    } finally {
      setGeneratingByItem((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const updateReviewExplorationNode = (nodeId: string, patch: Partial<ExplorationNode>) => {
    updateActiveReviewDraft((prev) => {
      if (!prev.exploration) return prev;
      return {
        ...prev,
        exploration: {
          ...prev.exploration,
          nodes: prev.exploration.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
        },
      };
    });
  };

  const handleSaveReviewBeat = async (sess: CampaignSession, item: SessionOutlineItem) => {
    const draftToSave = draftsByItem[item.id];
    if (!draftToSave || savingBeat) return;
    if (!draftToSave.title.trim()) {
      pushLocalToast({ title: 'TITLE REQUIRED', message: 'Enter a Beat Title before saving.', category: 'warning' });
      return;
    }
    setSavingBeat(true);
    try {
      const res = await sendAction<{ beat?: { id: string } }>('story_action', {
        subAction: 'add_beat',
        title: draftToSave.title.trim(),
        beatType: draftToSave.beatType,
        floor: draftToSave.floor || item.floor || sess.floor,
        xpReward: draftToSave.xpReward,
        maxRounds: draftToSave.maxRounds,
        gridSize: draftToSave.gridSize,
        narration: draftToSave.narration,
        dmSecret: draftToSave.dmSecret,
        biome: draftToSave.biome,
        terrain: draftToSave.terrain,
        encounters: draftToSave.encounters,
        npcs: draftToSave.npcs,
        chests: draftToSave.chests,
        treasures: draftToSave.treasures,
        newRosterEntries: draftToSave.newRosterEntries,
        ...(draftToSave.exploration ? { exploration: draftToSave.exploration } : {}),
        ...(draftToSave.settlementBuild ? { settlementBuild: draftToSave.settlementBuild } : {}),
        ...(draftToSave.explorationHub ? { explorationHub: draftToSave.explorationHub } : {}),
        ...(draftToSave.completionUnlocks?.length ? { completionUnlocks: draftToSave.completionUnlocks } : {}),
        ...(item.sourceNotes ? { sourcePrompt: item.sourceNotes } : {}),
        ...(draftToSave.promptQuestion
          ? {
              promptQuestion: draftToSave.promptQuestion,
              promptOptions: draftToSave.promptOptions,
              promptBranches: draftToSave.promptBranches,
            }
          : {}),
        sessionId: sess.id,
        outlineItemId: item.id,
      });
      if (res?.beat) {
        setDraftsByItem((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        if (activeReviewItemId === item.id) {
          setActiveReviewItemId(null);
          setReviewSelectedNodeId(null);
        }
        pushLocalToast({
          title: 'BEAT SAVED TO SESSION',
          message: `"${draftToSave.title.trim()}" added to ${sess.title}.`,
          category: 'loot',
        });
      }
    } finally {
      setSavingBeat(false);
    }
  };

  const selectedReviewNode =
    reviewDraft?.exploration?.nodes.find((n) => n.id === reviewSelectedNodeId) ||
    reviewDraft?.exploration?.nodes[0] ||
    null;

  return (
    <div className="dm-sessions-wrap" id="dm-sessions-tab">
      <div className="panel card-glow-cyan">
        <div className="dm-form-head-row" style={{ marginBottom: '8px' }}>
          <h3 className="ui-inline-head">
            <SparklesIcon size={18} />
            <span>Session Generator</span>
          </h3>
          <span className="tag tag-cyan">PASTE NOTES → ONE BEAT AT A TIME</span>
        </div>
        <p className="small muted" style={{ margin: '0 0 10px' }}>
          Paste your Google Doc chapter or session notes. We&apos;ll skim it into an editable beat outline so you can
          generate and tweak each beat one at a time.
        </p>

        <div className="stack-form">
          <div className="dm-grid-compact-2">
            <label>
              <span>Session Title (Optional — auto-detected from notes)</span>
              <input
                type="text"
                id="dm-session-title-hint"
                placeholder="e.g. Chapter 1 – The Start of the Beginning"
                value={titleHint}
                onChange={(e) => setTitleHint(e.target.value)}
              />
            </label>
            <label>
              <span>Default Tower Floor</span>
              <select
                id="dm-session-floor"
                value={genFloor}
                onChange={(e) => setGenFloor(Number(e.target.value || 1))}
              >
                {unlockedFloors.length > 0 ? (
                  unlockedFloors.map((fl) => (
                    <option key={fl.number} value={fl.number}>
                      {fl.number}F • {getFloorThemeLabel(fl.theme)}
                    </option>
                  ))
                ) : (
                  <option value={1}>1F • Forest (Gate of Trials)</option>
                )}
              </select>
            </label>
          </div>

          <label>
            <span>Session / Chapter Notes (Paste from Google Docs)</span>
            <textarea
              id="dm-session-raw-notes"
              rows={6}
              placeholder={
                'CHAPTER 1 – THE START OF THE BEGINNING\n  OPTION 1: Gather Materials...\n  OPTION 2: Explore the Surrounding Area\n    1st encounter: GOBLINS with treasure chest\n      WARRIOR JOB UNLOCKED\n    2nd encounter: SAVE THE CARAVAN\n      MERCHANT UNLOCKED'
              }
              value={rawNotes}
              onChange={(e) => setRawNotes(e.target.value)}
            />
          </label>

          <div className="btn-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              id="btn-skim-session-outline"
              className="btn btn-sm btn-cyan"
              disabled={skimming}
              onClick={handleSkimNotes}
            >
              {skimming ? (
                'Skimming Notes...'
              ) : (
                <>
                  <SparklesIcon size={15} />
                  <span>Skim into Session Outline</span>
                </>
              )}
            </button>
            <button type="button" className="btn btn-sm btn-outline" onClick={handleCreateBlankSession}>
              + Blank Session
            </button>
          </div>
        </div>
      </div>

      <div className="panel mt-sm">
        <div className="dm-form-head-row" style={{ marginBottom: '10px' }}>
          <h3 className="ui-inline-head">
            <BooksIcon size={18} />
            <span>Planned Sessions ({plannedSessions.length})</span>
          </h3>
          {activePlannedSessionId && (
            <button type="button" className="btn btn-xs btn-gold" onClick={onOpenSessionBeats}>
              Open Active Session Beats →
            </button>
          )}
        </div>

        {plannedSessions.length === 0 ? (
          <div className="rpg-town-empty">
            <strong>No Planned Sessions Yet</strong>
            <div className="small muted">Paste your chapter notes above to generate your first Session Outline.</div>
          </div>
        ) : (
          <div className="list-stack" id="dm-planned-sessions-list">
            {plannedSessions.map((sess) => {
              const isActive = activePlannedSessionId === sess.id;
              const isSelected = selectedSession?.id === sess.id;
              const builtCount = (sess.outline || []).filter((it) => Boolean(it.generatedBeatId)).length;
              const linkedBeatCount = (state.storyBeats || []).filter((b) => b.sessionId === sess.id).length;
              return (
                <div
                  key={sess.id}
                  className={`item-card dm-session-card ${isSelected ? 'selected' : ''} ${isActive ? 'active-session' : ''}`}
                >
                  <div className="item-card-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap', marginBottom: '2px' }}>
                        <span className="tag tag-gold">{sess.floor}F</span>
                        {isActive ? (
                          <span className="tag tag-green">● ACTIVE SESSION</span>
                        ) : (
                          <span className="tag tag-outline">{sess.status.toUpperCase()}</span>
                        )}
                        <span className="tag tag-cyan">
                          {builtCount}/{sess.outline.length} Outline Built
                        </span>
                        {linkedBeatCount > 0 && <span className="tag tag-outline">{linkedBeatCount} Beats</span>}
                      </div>
                      <strong>{sess.title}</strong>
                    </div>

                    <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                      {isActive ? (
                        <>
                          <button type="button" className="btn btn-xs btn-gold" onClick={onOpenSessionBeats}>
                            Open Beats →
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => handleStopSessionFilter(sess.id)}
                          >
                            End Filter
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-xs btn-cyan"
                          onClick={() => handleStartSession(sess.id)}
                        >
                          ▶ Start Session
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn btn-xs ${isSelected ? 'btn-purple' : 'btn-outline'}`}
                        onClick={() => {
                          setSelectedSessionId(sess.id);
                          setActiveReviewItemId(null);
                        }}
                      >
                        {isSelected ? 'Viewing Outline' : 'View Outline'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger-outline"
                        onClick={() => handleDeleteSession(sess)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {selectedSession && (
        <div className="panel mt-sm" id="dm-session-outline-workspace">
          <div className="dm-form-head-row" style={{ marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 className="ui-inline-head">
                <CompassIcon size={18} />
                <span>Outline: {selectedSession.title}</span>
              </h3>
              <div className="small muted">
                Generate beats one at a time, review &amp; tweak, then press Start Session to run only these beats.
              </div>
            </div>
            <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
              {selectedSession.rawNotes && (
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  onClick={() => setShowRawNotes((v) => !v)}
                >
                  {showRawNotes ? 'Hide Original Notes' : 'View Original Notes'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-xs btn-outline"
                onClick={() => handleAddOutlineItem(selectedSession)}
              >
                + Add Outline Beat
              </button>
              <button
                type="button"
                className="btn btn-xs btn-cyan"
                onClick={() => handleStartSession(selectedSession.id)}
              >
                ▶ Start Session
              </button>
            </div>
          </div>

          {showRawNotes && selectedSession.rawNotes && (
            <pre className="dm-session-raw-preview">{selectedSession.rawNotes}</pre>
          )}

          {selectedSession.outline.length === 0 ? (
            <div className="rpg-town-empty">
              <strong>No Beats in Outline</strong>
              <div className="small muted">Click &ldquo;+ Add Outline Beat&rdquo; to add items manually.</div>
            </div>
          ) : (
            <div className="list-stack" id="dm-session-outline-list">
              {selectedSession.outline.map((item, idx) => {
                const isBuilt = Boolean(item.generatedBeatId);
                const isGenerating = Boolean(generatingByItem[item.id]);
                const hasUnsavedDraft = Boolean(draftsByItem[item.id]);
                const isReviewing = activeReviewItemId === item.id && Boolean(reviewDraft);
                const notesExpanded = Boolean(expandedNotesIds[item.id]);

                return (
                  <div key={item.id} className={`item-card dm-outline-item ${isBuilt ? 'built' : ''}`}>
                    <div className="dm-outline-row">
                      <div className="dm-outline-main">
                        <span className="tag tag-cyan">#{idx + 1}</span>
                        <select
                          aria-label="Outline Beat Type"
                          className="dm-outline-type-select"
                          value={item.beatType}
                          onChange={(e) =>
                            handleUpdateOutlineItem(selectedSession, item.id, {
                              beatType: e.target.value as
                                | 'narration'
                                | 'combat'
                                | 'exploration'
                                | 'settlement_build'
                                | 'exploration_hub',
                            })
                          }
                        >
                          <option value="settlement_build">🏕️ Settlement Build</option>
                          <option value="exploration_hub">🗺️ Exploration Hub</option>
                          <option value="exploration">🧭 Exploration</option>
                          <option value="combat">⚔️ Combat</option>
                          <option value="narration">💬 Narration</option>
                        </select>
                        <input
                          type="text"
                          className="dm-outline-title-input"
                          value={item.title}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val && val !== item.title) {
                              void handleUpdateOutlineItem(selectedSession, item.id, { title: val });
                            }
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            void handleUpdateOutlineItem(selectedSession, item.id, { title: val });
                          }}
                        />
                        {isBuilt && <span className="tag tag-green">✓ Saved</span>}
                      </div>

                      <div className="btn-row" style={{ gap: '5px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          disabled={idx === 0}
                          title="Move up"
                          onClick={() => handleMoveOutlineItem(selectedSession, idx, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          disabled={idx === selectedSession.outline.length - 1}
                          title="Move down"
                          onClick={() => handleMoveOutlineItem(selectedSession, idx, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() =>
                            setExpandedNotesIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                        >
                          {notesExpanded ? 'Hide Notes' : 'Notes'}
                        </button>
                        {hasUnsavedDraft && !isReviewing && (
                          <button
                            type="button"
                            className="btn btn-xs btn-gold"
                            onClick={() => {
                              setActiveReviewItemId(item.id);
                              const firstEditable =
                                draftsByItem[item.id]?.exploration?.nodes.find(
                                  (n) => n.kind !== 'origin' && n.kind !== 'destination',
                                ) || draftsByItem[item.id]?.exploration?.nodes[0];
                              setReviewSelectedNodeId(firstEditable?.id || null);
                            }}
                          >
                            Review Draft
                          </button>
                        )}
                        {item.cutscenePresetId && (
                          <button
                            type="button"
                            className="btn btn-xs btn-crimson"
                            onClick={async () => {
                              const settlements = state?.settlements || [];
                              const targetSettlement =
                                settlements.find((s) => s.kind !== 'city' && (s.floor || 1) === (item.floor || 1)) ||
                                settlements.find((s) => s.kind !== 'city') ||
                                settlements[0];
                              if (!targetSettlement) {
                                pushLocalToast({ title: 'NO SETTLEMENT', message: 'Create a settlement first to present this cutscene.', category: 'warning' });
                                return;
                              }
                              const preset = getCutscenePresetById(item.cutscenePresetId!);
                              const questOffer = buildCutsceneOfferFromNotes(item.sourceNotes, preset?.questOffer);
                              const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                                subAction: 'present_cutscene',
                                settlementId: targetSettlement.id,
                                presetId: item.cutscenePresetId,
                                questOffer,
                              });
                              if (res?.ok) {
                                pushLocalToast({
                                  title: 'CUTSCENE PRESENTED',
                                  message: `Launched ${preset?.visitorName || 'Settlement Cutscene'} in ${targetSettlement.name}!`,
                                  category: 'story',
                                });
                              }
                            }}
                          >
                            <FilmIcon size={14} />
                            <span>Present Cutscene</span>
                          </button>
                        )}
                        {isBuilt && item.generatedBeatId ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-xs btn-gold"
                              onClick={() => onOpenBeat(item.generatedBeatId!)}
                            >
                              Open Beat
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              disabled={isGenerating}
                              onClick={() => handleGenerateBeatForItem(selectedSession, item)}
                            >
                              {isGenerating ? 'Building...' : '↻ Rebuild'}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-xs btn-cyan"
                            disabled={isGenerating}
                            onClick={() => handleGenerateBeatForItem(selectedSession, item)}
                          >
                            {isGenerating ? (
                              'Generating...'
                            ) : (
                              <>
                                <SparklesIcon size={14} />
                                <span>Generate Beat</span>
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={() => handleRemoveOutlineItem(selectedSession, item.id)}
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    {item.summary && !notesExpanded && (
                      <div className="small muted" style={{ marginTop: '4px' }}>
                        {item.summary}
                      </div>
                    )}

                    {notesExpanded && (
                      <label className="mt-xs" style={{ display: 'block' }}>
                        <span className="small muted">Extracted Source Notes (fed into beat generator)</span>
                        <textarea
                          rows={4}
                          value={item.sourceNotes}
                          onChange={(e) =>
                            handleUpdateOutlineItem(selectedSession, item.id, { sourceNotes: e.target.value })
                          }
                        />
                      </label>
                    )}

                    {isReviewing && reviewDraft && (
                      <div className="dm-session-review-box mt-xs" id="dm-session-beat-review">
                        <div className="item-card-top" style={{ marginBottom: '8px' }}>
                          <strong className="small">✨ Review &amp; Tweak Generated Beat</strong>
                          <span className="tag tag-cyan">{reviewDraft.beatType.toUpperCase()}</span>
                        </div>

                        <div className="stack-form">
                          <label>
                            <span className="small muted">Beat Title</span>
                            <input
                              type="text"
                              value={reviewDraft.title}
                              onChange={(e) =>
                                updateActiveReviewDraft((prev) => ({ ...prev, title: e.target.value }))
                              }
                            />
                          </label>
                          <label>
                            <span className="small muted">Narration (Shown to Adventurers)</span>
                            <textarea
                              rows={2}
                              value={reviewDraft.narration}
                              onChange={(e) =>
                                updateActiveReviewDraft((prev) => ({ ...prev, narration: e.target.value }))
                              }
                            />
                          </label>

                          {reviewDraft.beatType === 'settlement_build' && reviewDraft.settlementBuild && (
                            <div className="item-card" style={{ padding: 10 }}>
                              <div className="item-card-top" style={{ marginBottom: 6 }}>
                                <strong className="small">🏕️ {reviewDraft.settlementBuild.settlementName}</strong>
                                <span className="tag tag-gold">
                                  {reviewDraft.settlementBuild.projects.length} Structures · {reviewDraft.settlementBuild.xpPerAction} XP/action
                                </span>
                              </div>
                              <div className="stack" style={{ gap: 6 }}>
                                {reviewDraft.settlementBuild.projects.map((proj) => (
                                  <div key={proj.id} className="row" style={{ gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                                    <span className="small">
                                      <strong>{proj.name}</strong> ({proj.buildingType})
                                      {proj.requiresDeityChoice ? ' · Deity of Choice' : ''}
                                    </span>
                                    <span className="tag tag-outline">{proj.requiredWork} Work</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {reviewDraft.beatType === 'exploration_hub' && reviewDraft.explorationHub && (
                            <div className="item-card" style={{ padding: 10 }}>
                              <div className="item-card-top" style={{ marginBottom: 6 }}>
                                <strong className="small">🗺️ {reviewDraft.explorationHub.hubTitle}</strong>
                                <span className="tag tag-gold">
                                  {reviewDraft.explorationHub.zones.length} Zones · Any Order
                                </span>
                              </div>
                              <div className="stack" style={{ gap: 6 }}>
                                {reviewDraft.explorationHub.zones.map((z) => (
                                  <div key={z.id} className="row" style={{ gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                                    <span className="small">
                                      <strong>{z.icon} {z.title}</strong>
                                    </span>
                                    <span className="tag tag-outline">
                                      {z.rewards.map((r) => r.label).join(', ') || 'Area Clear'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {reviewDraft.beatType === 'exploration' && reviewDraft.exploration && (
                            <div className="dm-tap-node-wrap">
                              <ExplorationMapSvg
                                exploration={reviewDraft.exploration}
                                isDm={true}
                                showSecrets={true}
                                partyCount={Math.max(1, Object.keys(state.characters || {}).length)}
                                onSelectNode={(nid) => setReviewSelectedNodeId(nid)}
                              />

                              <div className="dm-node-pill-strip" role="tablist" aria-label="Waypoints">
                                {reviewDraft.exploration.nodes.map((node, nIdx) => (
                                  <button
                                    key={node.id}
                                    type="button"
                                    className={`chip-btn ${selectedReviewNode?.id === node.id ? 'active' : ''}`}
                                    onClick={() => setReviewSelectedNodeId(node.id)}
                                  >
                                    #{nIdx + 1} {node.title}
                                  </button>
                                ))}
                              </div>

                              {selectedReviewNode && (
                                <div className="item-card dm-selected-node-card">
                                  <div className="item-card-top" style={{ marginBottom: '6px' }}>
                                    <strong className="small">Editing Waypoint: {selectedReviewNode.title}</strong>
                                    <span className="tag tag-outline">{selectedReviewNode.kind.toUpperCase()}</span>
                                  </div>
                                  <div className="grid-2">
                                    <label>
                                      <span className="small muted">Waypoint Title</span>
                                      <input
                                        type="text"
                                        value={selectedReviewNode.title}
                                        onChange={(e) =>
                                          updateReviewExplorationNode(selectedReviewNode.id, { title: e.target.value })
                                        }
                                      />
                                    </label>
                                    <label>
                                      <span className="small muted">Waypoint Kind</span>
                                      <select
                                        value={selectedReviewNode.kind}
                                        onChange={(e) =>
                                          updateReviewExplorationNode(selectedReviewNode.id, {
                                            kind: e.target.value as ExplorationNodeKind,
                                          })
                                        }
                                      >
                                        {NODE_KIND_OPTIONS.map((k) => (
                                          <option key={k.value} value={k.value}>
                                            {k.label}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  </div>
                                  <label className="mt-xs">
                                    <span className="small muted">Description</span>
                                    <textarea
                                      rows={2}
                                      value={selectedReviewNode.description}
                                      onChange={(e) =>
                                        updateReviewExplorationNode(selectedReviewNode.id, {
                                          description: e.target.value,
                                        })
                                      }
                                    />
                                  </label>
                                  <label className="mt-xs">
                                    <span className="small muted">DM Secret / Unlock Note</span>
                                    <input
                                      type="text"
                                      placeholder="Hidden unlocks, rewards, or DM reminders..."
                                      value={selectedReviewNode.dmNote || ''}
                                      onChange={(e) =>
                                        updateReviewExplorationNode(selectedReviewNode.id, {
                                          dmNote: e.target.value || null,
                                        })
                                      }
                                    />
                                  </label>
                                </div>
                              )}
                            </div>
                          )}

                          {reviewDraft.beatType === 'combat' && (
                            <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                              <span className="tag tag-outline">
                                Grid {reviewDraft.gridSize}×{reviewDraft.gridSize}
                              </span>
                              {(reviewDraft.encounters || []).map((enc, eIdx) => (
                                <span key={`${enc.name}-${eIdx}`} className="tag tag-crimson">
                                  ⚔️ {enc.name}
                                </span>
                              ))}
                            </div>
                          )}

                          {reviewDraft.beatType === 'narration' && reviewDraft.promptQuestion && (
                            <div className="small">
                              <strong>Prompt:</strong> {reviewDraft.promptQuestion}
                              {reviewDraft.promptOptions && reviewDraft.promptOptions.length > 0 && (
                                <div className="btn-row mt-xs" style={{ gap: '6px', flexWrap: 'wrap' }}>
                                  {reviewDraft.promptOptions.map((opt) => (
                                    <span key={opt} className="tag tag-purple">
                                      {opt}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          <div className="btn-row mt-xs" style={{ gap: '8px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-gold"
                              disabled={savingBeat}
                              onClick={() => handleSaveReviewBeat(selectedSession, item)}
                            >
                              {savingBeat ? 'Saving...' : '✓ Save Beat to Session'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => {
                                setDraftsByItem((prev) => {
                                  const next = { ...prev };
                                  delete next[item.id];
                                  return next;
                                });
                                setActiveReviewItemId(null);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
