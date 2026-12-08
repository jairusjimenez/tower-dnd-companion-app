import { useMemo, useState } from 'react';
import type { CampaignQuest } from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { ScrollIcon } from '../Icons';

export function DmQuestPanel() {
  const { state, sendAction, pushLocalToast } = useVtt();
  const quests = state?.mainQuests || [];
  const activeId = state?.activeMainQuestId || null;

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newFactionTag, setNewFactionTag] = useState('The Corruption');
  const [newFloor, setNewFloor] = useState(1);
  const [newObjectives, setNewObjectives] = useState('');
  const [newXp, setNewXp] = useState(250);
  const [newGold, setNewGold] = useState(100);
  const [newFavor, setNewFavor] = useState(1);
  const [pinNewActive, setPinNewActive] = useState(true);

  const [clueDraftByQuest, setClueDraftByQuest] = useState<Record<string, { text: string; floor: number }>>({});
  const [editingQuestId, setEditingQuestId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editFaction, setEditFaction] = useState('');
  const [editObjectives, setEditObjectives] = useState('');
  const [editXp, setEditXp] = useState(0);
  const [editGold, setEditGold] = useState(0);
  const [editFavor, setEditFavor] = useState(0);

  const resetCreateForm = () => {
    setNewTitle('');
    setNewSummary('');
    setNewFactionTag('');
    setNewFloor(1);
    setNewObjectives('');
    setNewXp(250);
    setNewGold(100);
    setNewFavor(1);
    setPinNewActive(true);
  };

  const compactCheckboxStyle = {
    width: '16px',
    height: '16px',
    minWidth: '16px',
    minHeight: '16px',
    flex: '0 0 auto',
    margin: 0,
    accentColor: '#fbbf24',
  } as const;

  const activeCount = useMemo(() => quests.filter((q) => q.status === 'active').length, [quests]);
  const pinned = useMemo(
    () => quests.find((q) => q.id === activeId) || quests.find((q) => q.status === 'active') || quests[0] || null,
    [quests, activeId],
  );
  const orderedQuests = useMemo(
    () =>
      [...quests].sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        if (a.id === activeId) return -1;
        if (b.id === activeId) return 1;
        return 0;
      }),
    [quests, activeId],
  );

  const startEdit = (q: CampaignQuest) => {
    setEditingQuestId(q.id);
    setEditTitle(q.title);
    setEditSummary(q.summary || '');
    setEditFaction(q.factionTag || '');
    setEditObjectives((q.objectives || []).map((o) => o.text).join('\n'));
    setEditXp(q.xpReward);
    setEditGold(q.goldReward);
    setEditFavor(q.favorReward);
  };

  return (
    <details id="dm-main-quest-panel" className="dm-drawer card-glow-gold" style={{ marginBottom: '10px' }}>
      <summary style={{ padding: '10px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <strong className="ui-inline-head">
            <ScrollIcon size={16} />
            <span>Campaign Main Quests</span>
          </strong>
          <span className="tag tag-gold">{activeCount} Active</span>
          {pinned && (
            <span className="small muted">
              Pinned: <strong style={{ color: '#fde68a' }}>{pinned.title}</strong>
              {pinned.objectives.length > 0
                ? ` (${pinned.objectives.filter((o) => o.completed).length}/${pinned.objectives.length})`
                : ''}
            </span>
          )}
        </div>
        <span className="small muted">Manage ▾</span>
      </summary>

      <div className="dm-drawer-body" style={{ gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <span className="small muted">
            Flat beat-completion XP is disabled — award milestone progression through Campaign Main Quests.
          </span>
          <button
            type="button"
            className="btn btn-xs btn-gold"
            onClick={() => {
              if (showCreate) {
                setShowCreate(false);
                resetCreateForm();
              } else {
                resetCreateForm();
                setShowCreate(true);
              }
            }}
          >
            {showCreate ? 'Cancel' : '+ New Main Quest'}
          </button>
        </div>

        {showCreate && (
          <form
            className="stack-form"
            style={{
              padding: '10px',
              borderRadius: '8px',
              background: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(251, 191, 36, 0.35)',
            }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newTitle.trim()) return;
              const objectives = newObjectives
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean);
              const res = await sendAction<{ ok?: boolean }>('quest_action', {
                subAction: 'create',
                title: newTitle.trim(),
                summary: newSummary.trim(),
                factionTag: newFactionTag.trim(),
                floorIntroduced: newFloor,
                objectives,
                xpReward: newXp,
                goldReward: newGold,
                favorReward: newFavor,
                pinActive: pinNewActive,
              });
              if (res?.ok) {
                resetCreateForm();
                setShowCreate(false);
              }
            }}
          >
            <div className="dm-city-grid-2">
              <label>
                <span>Quest Title</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. The Dark Journey"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </label>
              <label>
                <span>Antagonist / Faction Tag</span>
                <input
                  type="text"
                  placeholder="e.g. The Corruption"
                  value={newFactionTag}
                  onChange={(e) => setNewFactionTag(e.target.value)}
                />
              </label>
            </div>
            <label>
              <span>Summary</span>
              <textarea
                rows={2}
                placeholder="Stakes, hook, and main arc details..."
                value={newSummary}
                onChange={(e) => setNewSummary(e.target.value)}
              />
            </label>
            <label>
              <span>Objectives (one per line)</span>
              <textarea
                rows={2}
                placeholder="Identify where the Corruption is coming from"
                value={newObjectives}
                onChange={(e) => setNewObjectives(e.target.value)}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
              <label>
                <span>Floor</span>
                <input type="number" min={1} max={100} value={newFloor} onChange={(e) => setNewFloor(Number(e.target.value) || 1)} />
              </label>
              <label>
                <span>XP</span>
                <input type="number" min={0} step={1} value={newXp} onChange={(e) => setNewXp(Number(e.target.value) || 0)} />
              </label>
              <label>
                <span>Gold</span>
                <input type="number" min={0} step={1} value={newGold} onChange={(e) => setNewGold(Number(e.target.value) || 0)} />
              </label>
              <label>
                <span>Favor</span>
                <input type="number" min={0} max={20} step={1} value={newFavor} onChange={(e) => setNewFavor(Number(e.target.value) || 0)} />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  style={compactCheckboxStyle}
                  checked={pinNewActive}
                  onChange={(e) => setPinNewActive(e.target.checked)}
                />
                <span className="small">Pin as Active Quest for Party</span>
              </label>
              <button type="submit" className="btn btn-sm btn-gold">
                Create Main Quest
              </button>
            </div>
          </form>
        )}

        {orderedQuests.length === 0 ? (
          <div className="small muted">
            No Main Quests yet. Presenting a Settlement Build beat creates Main Quest #1 automatically, or create one above.
          </div>
        ) : (
          <div className="stack" style={{ gap: '8px' }}>
            {orderedQuests.map((q) => {
              const isPinned = q.id === activeId;
              const isCorruption = /corruption/i.test(q.factionTag || '');
              const clueDraft = clueDraftByQuest[q.id] || { text: '', floor: q.floorIntroduced || 1 };

              return (
                <div
                  key={q.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: `1px solid ${
                      q.status === 'completed'
                        ? 'rgba(52, 211, 153, 0.32)'
                        : isCorruption
                          ? 'rgba(239, 68, 68, 0.45)'
                          : 'rgba(251, 191, 36, 0.35)'
                    }`,
                    background: 'rgba(15, 23, 42, 0.82)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '3px' }}>
                        {isPinned && <span className="tag tag-gold">★ Pinned</span>}
                        <span className="tag tag-outline">{q.floorIntroduced}F+</span>
                        {q.factionTag && (
                          <span className={`tag ${isCorruption ? 'tag-crimson' : 'tag-cyan'}`}>🜂 {q.factionTag}</span>
                        )}
                        <span className={`tag ${q.status === 'completed' ? 'tag-green' : 'tag-outline'}`}>
                          {q.status.toUpperCase()}
                        </span>
                      </div>
                      <strong style={{ color: '#fef3c7' }}>{q.title}</strong>
                      <div className="small muted">
                        Rewards: {q.xpReward} XP • {q.goldReward}G • +{q.favorReward} Favor
                        {q.rewardsGranted ? ' (Granted)' : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-xs btn-outline" onClick={() => (editingQuestId === q.id ? setEditingQuestId(null) : startEdit(q))}>
                        {editingQuestId === q.id ? 'Close Edit' : 'Edit'}
                      </button>
                      {q.status === 'active' && !isPinned && (
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => void sendAction('quest_action', { subAction: 'set_active', questId: q.id })}
                        >
                          ★ Pin Active
                        </button>
                      )}
                      {q.status === 'active' ? (
                        <button
                          type="button"
                          className="btn btn-xs btn-gold"
                          onClick={async () => {
                            const res = await sendAction<{ ok?: boolean; rewardsGrantedNow?: boolean }>('quest_action', {
                              subAction: 'complete',
                              questId: q.id,
                            });
                            if (res?.ok && !res.rewardsGrantedNow) {
                              pushLocalToast({
                                title: 'MAIN QUEST COMPLETED',
                                message: `Marked "${q.title}" completed (milestone rewards were already granted).`,
                                category: 'info',
                              });
                            }
                          }}
                        >
                          ✓ Complete &amp; Award Party
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => void sendAction('quest_action', { subAction: 'reopen', questId: q.id })}
                        >
                          ↺ Reopen
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs btn-danger-outline"
                        onClick={() => void sendAction('quest_action', { subAction: 'delete', questId: q.id })}
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {editingQuestId === q.id && (
                    <form
                      className="stack-form"
                      style={{ padding: '8px', borderRadius: '6px', background: 'rgba(2, 6, 23, 0.7)' }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const existingByText = new Map(
                          (q.objectives || []).map((o) => [o.text.trim().toLowerCase(), o]),
                        );
                        const parsedObjectives = editObjectives
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .map((line) => {
                            const prev = existingByText.get(line.toLowerCase());
                            return prev
                              ? {
                                  id: prev.id,
                                  text: line,
                                  completed: prev.completed,
                                  ...(prev.linkedProjectId ? { linkedProjectId: prev.linkedProjectId } : {}),
                                }
                              : line;
                          });
                        const res = await sendAction<{ ok?: boolean }>('quest_action', {
                          subAction: 'update',
                          questId: q.id,
                          title: editTitle.trim(),
                          summary: editSummary.trim(),
                          factionTag: editFaction.trim(),
                          objectives: parsedObjectives,
                          xpReward: editXp,
                          goldReward: editGold,
                          favorReward: editFavor,
                        });
                        if (res?.ok) setEditingQuestId(null);
                      }}
                    >
                      <div className="dm-city-grid-2">
                        <label>
                          <span>Title</span>
                          <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                        </label>
                        <label>
                          <span>Faction Tag</span>
                          <input type="text" value={editFaction} onChange={(e) => setEditFaction(e.target.value)} />
                        </label>
                      </div>
                      <label>
                        <span>Summary</span>
                        <textarea rows={2} value={editSummary} onChange={(e) => setEditSummary(e.target.value)} />
                      </label>
                      <label>
                        <span>Objectives (one per line)</span>
                        <textarea rows={3} value={editObjectives} onChange={(e) => setEditObjectives(e.target.value)} />
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                        <label>
                          <span>XP</span>
                          <input type="number" min={0} step={1} value={editXp} onChange={(e) => setEditXp(Number(e.target.value) || 0)} />
                        </label>
                        <label>
                          <span>Gold</span>
                          <input type="number" min={0} step={1} value={editGold} onChange={(e) => setEditGold(Number(e.target.value) || 0)} />
                        </label>
                        <label>
                          <span>Favor</span>
                          <input type="number" min={0} step={1} value={editFavor} onChange={(e) => setEditFavor(Number(e.target.value) || 0)} />
                        </label>
                      </div>
                      <button type="submit" className="btn btn-xs btn-cyan">
                        Save Quest Changes
                      </button>
                    </form>
                  )}

                  {(q.objectives || []).length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      {q.objectives.map((obj) => (
                        <label
                          key={obj.id}
                          className="small"
                          style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: obj.completed ? '#6ee7b7' : '#e2e8f0' }}
                        >
                          <input
                            type="checkbox"
                            style={compactCheckboxStyle}
                            checked={obj.completed}
                            onChange={() =>
                              void sendAction('quest_action', {
                                subAction: 'toggle_objective',
                                questId: q.id,
                                objectiveId: obj.id,
                                completed: !obj.completed,
                              })
                            }
                          />
                          <span style={{ textDecoration: obj.completed ? 'line-through' : 'none' }}>{obj.text}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  {(q.clues || []).length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', paddingLeft: '4px' }}>
                      {q.clues.map((clue) => (
                        <div key={clue.id} className="small" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <span>
                            <span className="tag tag-outline" style={{ marginRight: '5px' }}>{clue.floor}F</span>
                            {clue.text}
                          </span>
                          <button
                            type="button"
                            className="btn btn-xs btn-danger-outline"
                            onClick={() => void sendAction('quest_action', { subAction: 'remove_clue', questId: q.id, clueId: clue.id })}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <form
                    style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!clueDraft.text.trim()) return;
                      const res = await sendAction<{ ok?: boolean }>('quest_action', {
                        subAction: 'add_clue',
                        questId: q.id,
                        text: clueDraft.text.trim(),
                        floor: clueDraft.floor,
                      });
                      if (res?.ok) {
                        setClueDraftByQuest((prev) => ({
                          ...prev,
                          [q.id]: { text: '', floor: clueDraft.floor },
                        }));
                      }
                    }}
                  >
                    <input
                      type="text"
                      placeholder="Add multi-floor investigation clue..."
                      value={clueDraft.text}
                      onChange={(e) =>
                        setClueDraftByQuest((prev) => ({
                          ...prev,
                          [q.id]: { text: e.target.value, floor: clueDraft.floor },
                        }))
                      }
                      style={{ flex: '1 1 180px' }}
                    />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={clueDraft.floor}
                      onChange={(e) =>
                        setClueDraftByQuest((prev) => ({
                          ...prev,
                          [q.id]: { text: clueDraft.text, floor: Number(e.target.value) || 1 },
                        }))
                      }
                      style={{ width: '64px' }}
                      aria-label="Clue Floor"
                    />
                    <button type="submit" className="btn btn-xs btn-outline">
                      + Clue
                    </button>
                  </form>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </details>
  );
}
