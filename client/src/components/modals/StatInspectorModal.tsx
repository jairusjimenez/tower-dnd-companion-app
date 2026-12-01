import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  COMBAT_STAT_THEMES,
  CombatStatSvg,
  PassiveSigilSvg,
  StatSigilSvg,
  getPassiveTierTheme,
  getStatTheme,
} from '../common/StatIcons';

export interface StatMilestoneItem {
  id: string;
  threshold: number;
  abilityName: string;
  description?: string;
  bonusHp?: number;
  bonusMp?: number;
  bonusAc?: number;
  bonusDr?: number;
}

export type InspectedStatTarget =
  | {
      kind: 'attribute';
      statKey: string;
      title: string;
      summary: string;
      score: number;
      mod: number;
      derivedNote: string | null;
      milestones: StatMilestoneItem[];
      canAllocate: boolean;
      canRefund: boolean;
    }
  | {
      kind: 'combat';
      stat: 'AC' | 'DR' | 'MOVE';
      title: string;
      valueText: string;
      summary: string;
      breakdown?: string | null;
    }
  | {
      kind: 'passive';
      id: string;
      name: string;
      tier: string;
      description: string;
      stacks: number;
      multiplierPct: number;
    };

export function StatInspectorModal({
  inspected,
  onClose,
  onRollStat,
  onAdjustStat,
}: {
  inspected: InspectedStatTarget | null;
  onClose: () => void;
  onRollStat?: (statKey: string, mod: number) => void;
  onAdjustStat?: (statKey: string, delta: 1 | -1) => void;
}) {
  useEffect(() => {
    if (!inspected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspected, onClose]);

  if (!inspected) return null;

  const theme =
    inspected.kind === 'attribute'
      ? getStatTheme(inspected.statKey)
      : inspected.kind === 'combat'
        ? COMBAT_STAT_THEMES[inspected.stat]
        : getPassiveTierTheme(inspected.tier);

  const modStr =
    inspected.kind === 'attribute'
      ? inspected.mod >= 0
        ? `+${inspected.mod}`
        : `${inspected.mod}`
      : '';

  const awakenedCount =
    inspected.kind === 'attribute'
      ? inspected.milestones.filter((m) => inspected.score >= Number(m.threshold || 20)).length
      : 0;
  const nextMilestone =
    inspected.kind === 'attribute'
      ? inspected.milestones.find((m) => inspected.score < Number(m.threshold || 20))
      : undefined;

  return createPortal(
    <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-card rpg-inspector-card rpg-sheet-card"
        style={{
          maxWidth: '420px',
          width: '92vw',
          padding: 0,
          overflowX: 'hidden',
          overflowY: 'auto',
          borderColor: theme.color,
          boxShadow: `0 0 28px ${theme.glow}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-inspector-banner" style={{ background: `linear-gradient(90deg, ${theme.color}, transparent)` }} />
        <div className="rpg-sheet-handle" aria-hidden="true" />
        <div style={{ padding: '16px 18px 18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              {inspected.kind === 'attribute' && (
                <>
                  <span className="tag" style={{ borderColor: theme.color, color: theme.color, background: 'rgba(10,15,28,0.9)' }}>
                    {inspected.statKey}
                  </span>
                  <span className="tag tag-cyan">{modStr} Mod</span>
                  {awakenedCount > 0 && <span className="tag tag-gold">Awakened ×{awakenedCount}</span>}
                </>
              )}
              {inspected.kind === 'combat' && (
                <span className="tag" style={{ borderColor: theme.color, color: theme.color, background: 'rgba(10,15,28,0.9)' }}>
                  {inspected.stat} • Combat Stat
                </span>
              )}
              {inspected.kind === 'passive' && (
                <>
                  <span className="tag" style={{ borderColor: theme.color, color: theme.color, background: 'rgba(10,15,28,0.9)' }}>
                    {inspected.tier}
                  </span>
                  {inspected.stacks > 1 && (
                    <span className="tag tag-gold">
                      ×{inspected.stacks} ({inspected.multiplierPct}%)
                    </span>
                  )}
                </>
              )}
            </div>
            <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={onClose}>
              Close
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px' }}>
            <div
              className="rpg-inspector-pedestal"
              style={{
                borderColor: theme.color,
                boxShadow: `0 0 26px ${theme.glow}, inset 0 0 16px rgba(0,0,0,0.85)`,
              }}
            >
              {inspected.kind === 'attribute' ? (
                <StatSigilSvg statKey={inspected.statKey} size={58} />
              ) : inspected.kind === 'combat' ? (
                <CombatStatSvg kind={inspected.stat} size={52} />
              ) : (
                <PassiveSigilSvg tier={inspected.tier} size={58} />
              )}
            </div>

            <div>
              <h3 style={{ margin: 0, color: theme.color, fontSize: '1.14rem' }}>
                {inspected.kind === 'passive' ? inspected.name : inspected.title}
              </h3>
              {inspected.kind === 'attribute' && (
                <div className="stat-pills" style={{ justifyContent: 'center', marginTop: '6px' }}>
                  <span className="stat-pill" style={{ borderColor: theme.color, color: '#f8fafc', fontWeight: 800 }}>
                    Score {inspected.score}
                  </span>
                  <span className="stat-pill">Check d20{modStr}</span>
                </div>
              )}
              {inspected.kind === 'combat' && (
                <div className="stat-pills" style={{ justifyContent: 'center', marginTop: '6px' }}>
                  <span className="stat-pill" style={{ borderColor: theme.color, color: '#f8fafc', fontWeight: 800 }}>
                    {inspected.valueText}
                  </span>
                </div>
              )}
            </div>

            <div className="rpg-spell-body" style={{ textAlign: 'center' }}>
              <div className="rpg-spell-desc">
                {inspected.kind === 'passive' ? inspected.description : inspected.summary}
              </div>
              {inspected.kind === 'attribute' && inspected.derivedNote && (
                <div className="rpg-spell-scale">{inspected.derivedNote}</div>
              )}
              {inspected.kind === 'combat' && inspected.breakdown && (
                <>
                  <div className="rpg-spell-divider" aria-hidden="true" />
                  <div className="small muted">{inspected.breakdown}</div>
                </>
              )}
            </div>

            {inspected.kind === 'attribute' && inspected.milestones.length > 0 && (
              <div className="pstats-ms-section" style={{ width: '100%', textAlign: 'left', marginTop: '4px' }}>
                <div className="pstats-ms-title">Breakthroughs</div>
                <div className="pstats-ms-list">
                  {inspected.milestones.map((m) => {
                    const unlocked = inspected.score >= Number(m.threshold || 20);
                    const isNext = !unlocked && nextMilestone?.id === m.id;
                    const bonusParts: string[] = [];
                    if (m.bonusHp) bonusParts.push(`+${m.bonusHp} HP`);
                    if (m.bonusMp) bonusParts.push(`+${m.bonusMp} MP`);
                    if (m.bonusAc) bonusParts.push(`+${m.bonusAc} AC`);
                    if (m.bonusDr) bonusParts.push(`+${m.bonusDr} DR`);
                    return (
                      <div key={m.id} className={`pstats-ms-row ${unlocked ? 'is-unlocked' : isNext ? 'is-next' : ''}`}>
                        <div className="pstats-ms-row-top">
                          <span className="pstats-ms-name">
                            {m.threshold} {inspected.statKey} — {m.abilityName}
                          </span>
                          <span className={`tag ${unlocked ? 'tag-gold' : isNext ? 'tag-cyan' : 'tag-outline'}`}>
                            {unlocked ? 'UNLOCKED' : isNext ? `${inspected.score}/${m.threshold}` : 'LOCKED'}
                          </span>
                        </div>
                        {bonusParts.length > 0 && (
                          <div className="pstats-ms-bonuses">
                            {bonusParts.map((bp) => (
                              <span key={bp} className="tag tag-green">{bp}</span>
                            ))}
                          </div>
                        )}
                        {m.description && <div className="pstats-ms-desc">{m.description}</div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {inspected.kind === 'attribute' && (
            <div className="btn-row mt-md" style={{ justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {inspected.canRefund && onAdjustStat && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline readonly-allow"
                  style={{ minHeight: '40px', padding: '8px 14px' }}
                  onClick={() => onAdjustStat(inspected.statKey, -1)}
                >
                  −1 Point
                </button>
              )}
              {inspected.canAllocate && onAdjustStat && (
                <button
                  type="button"
                  className="btn btn-sm btn-gold readonly-allow"
                  style={{ minHeight: '40px', padding: '8px 14px' }}
                  onClick={() => onAdjustStat(inspected.statKey, 1)}
                >
                  +1 Point
                </button>
              )}
              {onRollStat && (
                <button
                  type="button"
                  className="btn btn-sm btn-cyan"
                  style={{ minHeight: '40px', padding: '8px 18px' }}
                  onClick={() => onRollStat(inspected.statKey, inspected.mod)}
                >
                  Roll d20{modStr}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
