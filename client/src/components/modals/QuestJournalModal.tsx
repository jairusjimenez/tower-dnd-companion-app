import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { CampaignQuest } from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { FlameIcon, ScrollIcon, SearchIcon, StarIcon } from '../Icons';

interface QuestJournalModalProps {
  open: boolean;
  onClose: () => void;
}

function renderQuestCard(quest: CampaignQuest, isPinned: boolean) {
  const doneCount = (quest.objectives || []).filter((o) => o.completed).length;
  const totalCount = (quest.objectives || []).length;
  const isCorruption = /corruption/i.test(quest.factionTag || '');
  const cardClasses = [
    'qj-card',
    quest.status === 'completed' ? 'is-completed' : '',
    isCorruption ? 'is-corruption' : '',
    isPinned && quest.status !== 'completed' ? 'is-pinned' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div key={quest.id} className={cardClasses}>
      <div className="qj-card-head">
        <div className="qj-card-identity">
          <div className="qj-tags">
            {isPinned && quest.status === 'active' && (
              <span className="tag tag-gold">
                <StarIcon size={12} />
                <span>ACTIVE PINNED</span>
              </span>
            )}
            <span className="tag tag-outline">{quest.floorIntroduced}F+</span>
            {quest.factionTag && (
              <span className={`tag ${isCorruption ? 'tag-crimson' : 'tag-cyan'}`}>
                <FlameIcon size={13} />
                <span>{quest.factionTag}</span>
              </span>
            )}
            {quest.status === 'completed' && (
              <span className="tag tag-green rpg-callout-pulse-green">✓ COMPLETED</span>
            )}
          </div>
          <strong className="qj-title">{quest.title}</strong>
        </div>

        <span className="tag tag-gold">
          +{quest.xpReward} XP{quest.goldReward > 0 ? ` • +${quest.goldReward}G` : ''}
          {quest.favorReward > 0 ? ` • +${quest.favorReward} Favor` : ''}
        </span>
      </div>

      {quest.summary && <div className="small muted qj-summary">{quest.summary}</div>}

      {(quest.objectives || []).length > 0 && (
        <div className="qj-obj-wrap">
          <div className="small qj-obj-label">
            Objectives ({doneCount}/{totalCount})
          </div>
          <div className="qj-obj-list">
            {quest.objectives.map((obj) => (
              <div key={obj.id} className={`small qj-obj-item${obj.completed ? ' is-done' : ''}`}>
                <span aria-hidden="true" className="qj-obj-mark">
                  {obj.completed ? '✓' : '○'}
                </span>
                <span>{obj.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(quest.clues || []).length > 0 && (
        <div className="qj-clues-box">
          <div className="small qj-clues-title ui-inline-head">
            <SearchIcon size={14} />
            <span>Investigation Clues ({quest.clues.length})</span>
          </div>
          <div className="qj-obj-list">
            {quest.clues.map((clue) => (
              <div key={clue.id} className="small qj-clue-item">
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
        className="modal-card card-glow-gold rpg-sheet-card qj-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-sheet-handle" aria-hidden="true" />
        <div className="panel-head qj-modal-head" style={{ marginBottom: '12px' }}>
          <div>
            <h3 className="ui-inline-head" style={{ margin: 0 }}>
              <ScrollIcon size={18} />
              <span>Campaign Main Quest Journal</span>
            </h3>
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

        <div className="qj-scroll-body">
          {quests.length === 0 ? (
            <div className="small muted" style={{ padding: '16px 0', textAlign: 'center' }}>
              No Campaign Main Quests have been unlocked yet.
            </div>
          ) : (
            <div className="qj-list">
              {activeQuests.map((q) => renderQuestCard(q, q.id === activeId))}

              {completedQuests.length > 0 && (
                <details className="qj-completed-details">
                  <summary className="small qj-completed-summary">
                    ✓ Completed Main Quests ({completedQuests.length})
                  </summary>
                  <div className="qj-completed-list">
                    {completedQuests.map((q) => renderQuestCard(q, false))}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
