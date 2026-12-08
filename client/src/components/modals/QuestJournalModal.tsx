import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { CampaignQuest } from '@shared/index';
import { useVtt } from '../../context/VttContext';

interface QuestJournalModalProps {
  open: boolean;
  onClose: () => void;
}

function renderQuestCard(quest: CampaignQuest, isPinned: boolean) {
  const doneCount = (quest.objectives || []).filter((o) => o.completed).length;
  const totalCount = (quest.objectives || []).length;
  const isCorruption = /corruption/i.test(quest.factionTag || '');
  const accentBorder =
    quest.status === 'completed'
      ? 'rgba(52, 211, 153, 0.35)'
      : isCorruption
        ? 'rgba(239, 68, 68, 0.52)'
        : isPinned
          ? 'rgba(251, 191, 36, 0.6)'
          : 'rgba(148, 163, 184, 0.25)';

  return (
    <div
      key={quest.id}
      style={{
        border: `1px solid ${accentBorder}`,
        borderRadius: '10px',
        padding: '12px 14px',
        background: isCorruption
          ? 'linear-gradient(155deg, rgba(69, 10, 10, 0.38), rgba(15, 23, 42, 0.94))'
          : 'rgba(15, 23, 42, 0.88)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {isPinned && quest.status === 'active' && (
              <span className="tag tag-gold">★ ACTIVE PINNED</span>
            )}
            <span className="tag tag-outline">{quest.floorIntroduced}F+</span>
            {quest.factionTag && (
              <span className={`tag ${isCorruption ? 'tag-crimson' : 'tag-cyan'}`}>
                🜂 {quest.factionTag}
              </span>
            )}
            {quest.status === 'completed' && <span className="tag tag-green">✓ COMPLETED</span>}
          </div>
          <strong style={{ fontSize: '1rem', color: quest.status === 'completed' ? '#6ee7b7' : '#fef3c7' }}>
            {quest.title}
          </strong>
        </div>

        <span className="tag tag-gold">
          +{quest.xpReward} XP{quest.goldReward > 0 ? ` • +${quest.goldReward}G` : ''}
          {quest.favorReward > 0 ? ` • +${quest.favorReward} Favor` : ''}
        </span>
      </div>

      {quest.summary && (
        <div className="small muted" style={{ lineHeight: 1.45 }}>
          {quest.summary}
        </div>
      )}

      {(quest.objectives || []).length > 0 && (
        <div style={{ paddingTop: '4px' }}>
          <div className="small" style={{ fontWeight: 700, color: '#cbd5e1', marginBottom: '4px' }}>
            Objectives ({doneCount}/{totalCount})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {quest.objectives.map((obj) => (
              <div
                key={obj.id}
                className="small"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  color: obj.completed ? '#6ee7b7' : '#f1f5f9',
                  textDecoration: obj.completed ? 'line-through' : 'none',
                  opacity: obj.completed ? 0.85 : 1,
                }}
              >
                <span aria-hidden="true" style={{ fontWeight: 800 }}>
                  {obj.completed ? '✓' : '○'}
                </span>
                <span>{obj.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(quest.clues || []).length > 0 && (
        <div
          style={{
            marginTop: '2px',
            padding: '8px 10px',
            borderRadius: '8px',
            background: 'rgba(2, 6, 23, 0.65)',
            border: '1px solid rgba(148, 163, 184, 0.18)',
          }}
        >
          <div className="small" style={{ fontWeight: 700, color: '#93c5fd', marginBottom: '4px' }}>
            🔎 Investigation Clues ({quest.clues.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {quest.clues.map((clue) => (
              <div key={clue.id} className="small" style={{ color: '#e2e8f0', lineHeight: 1.35 }}>
                <span className="tag tag-outline" style={{ marginRight: '6px' }}>
                  Floor {clue.floor}
                </span>
                {clue.text}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function QuestJournalModal({ open, onClose }: QuestJournalModalProps) {
  const { state } = useVtt();
  const quests = state?.mainQuests || [];
  const activeId = state?.activeMainQuestId || null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const { activeQuests, completedQuests } = useMemo(() => {
    const active = quests
      .filter((q) => q.status === 'active')
      .sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : 0));
    const completed = quests.filter((q) => q.status === 'completed');
    return { activeQuests: active, completedQuests: completed };
  }, [quests, activeId]);

  if (!open) return null;

  return createPortal(
    <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        id="quest-journal-modal"
        className="modal-card card-glow-gold rpg-sheet-card"
        style={{ maxWidth: 620, width: '94vw', maxHeight: '86vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ marginBottom: '12px' }}>
          <div>
            <h3 style={{ margin: 0 }}>📜 Campaign Main Quest Journal</h3>
            <div className="small muted" style={{ marginTop: '2px' }}>
              Overarching story arcs &amp; milestone rewards across Floors 1F–100F.
            </div>
          </div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <span className="tag tag-gold">{activeQuests.length} Active</span>
            <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        {quests.length === 0 ? (
          <div className="small muted" style={{ padding: '16px 0', textAlign: 'center' }}>
            No Campaign Main Quests have been unlocked yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {activeQuests.map((q) => renderQuestCard(q, q.id === activeId))}

            {completedQuests.length > 0 && (
              <details style={{ marginTop: '4px' }}>
                <summary
                  className="small"
                  style={{ cursor: 'pointer', color: '#6ee7b7', fontWeight: 700, padding: '6px 2px' }}
                >
                  ✓ Completed Main Quests ({completedQuests.length})
                </summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                  {completedQuests.map((q) => renderQuestCard(q, false))}
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
