import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { JobDefinition } from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { UiSymbolIcon } from '../Icons';

interface JobPickerModalProps {
  open: boolean;
  onClose: () => void;
  defaultCharacterId?: string;
}

export function JobPickerModal({ open, onClose, defaultCharacterId }: JobPickerModalProps) {
  const { state, session, sendAction, pushLocalToast } = useVtt();
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [selectedCharId, setSelectedCharId] = useState<string>('');

  const isDm = session?.role === 'dm';
  const unlockedJobs: JobDefinition[] = state?.unlockedJobs || [];
  const characters = useMemo(() => Object.values(state?.characters || {}), [state?.characters]);
  const targetCharId = !isDm
    ? session?.characterId || ''
    : selectedCharId || defaultCharacterId || characters[0]?.id || '';
  const targetChar = targetCharId ? state?.characters?.[targetCharId] : undefined;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleAwaken = async (job: JobDefinition) => {
    if (!targetCharId) {
      pushLocalToast?.({ title: 'ADVENTURER REQUIRED', message: 'Select an Adventurer first.', category: 'warning' });
      return;
    }
    setBusyJobId(job.id);
    try {
      await sendAction('awaken_job', {
        jobId: job.id,
        characterId: targetCharId,
      });
    } finally {
      setBusyJobId(null);
    }
  };

  return createPortal(
    <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" aria-label="Awaken or Switch Job" onClick={onClose}>
      <div
        id="job-picker-modal"
        className="modal-card card-glow-gold rpg-sheet-card"
        style={{ maxWidth: 640, width: '94vw', maxHeight: '86vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-sheet-handle" aria-hidden="true" />
        <div className="panel-head" style={{ marginBottom: 10 }}>
          <div>
            <h3>Awaken or Switch Job</h3>
            <div className="muted" style={{ fontSize: 12 }}>
              Unlocked Jobs grant stat bonuses and a signature Job skill or spell. Switching cleanly swaps bonuses.
            </div>
          </div>
          <button type="button" className="btn btn-outline btn-xs readonly-allow" onClick={onClose}>
            Close
          </button>
        </div>

        {isDm && characters.length > 0 && (
          <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
            <label className="muted" style={{ fontSize: 12 }}>
              Adventurer:
            </label>
            <select
              value={targetCharId}
              onChange={(e) => setSelectedCharId(e.target.value)}
              style={{ flex: 1 }}
            >
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.className || 'Adventurer'})
                </option>
              ))}
            </select>
          </div>
        )}

        {unlockedJobs.length === 0 ? (
          <div className="muted" style={{ padding: 16, textAlign: 'center' }}>
            No Jobs unlocked yet. Clear surrounding exploration zones to unlock new Jobs!
          </div>
        ) : (
          <div className="eh-job-grid">
            {unlockedJobs.map((job) => {
              const isActive =
                targetChar?.awakenedJobId?.toLowerCase() === job.id.toLowerCase();
              const bonusText = Object.entries(job.statBonuses || {})
                .map(([stat, val]) => `+${val} ${stat}`)
                .join(' · ');

              return (
                <div
                  key={job.id}
                  className={`eh-job-card ${isActive ? 'eh-job-card-active' : ''}`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div className="ui-inline-head" style={{ fontWeight: 700, fontSize: 15 }}>
                      <UiSymbolIcon symbol={job.icon} hint={job.id} size={17} />
                      <span>{job.name}</span>
                    </div>
                    {isActive && <span className="eh-pill eh-pill-gold">Active Job</span>}
                  </div>
                  <p className="muted" style={{ fontSize: 12, margin: '6px 0' }}>
                    {job.description}
                  </p>
                  {bonusText && (
                    <div className="eh-job-meta">
                      <strong>Stats:</strong> {bonusText}
                    </div>
                  )}
                  {job.starterSkill && (
                    <div className="eh-job-meta">
                      <strong>Skill:</strong> {job.starterSkill.name} — {job.starterSkill.description}
                    </div>
                  )}
                  {job.starterSpell && (
                    <div className="eh-job-meta">
                      <strong>Spell:</strong> {job.starterSpell.name} ({job.starterSpell.mpCost} MP) —{' '}
                      {job.starterSpell.description}
                    </div>
                  )}
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className={isActive ? 'btn btn-outline btn-sm' : 'btn btn-gold btn-sm'}
                      disabled={busyJobId !== null || isActive}
                      onClick={() => handleAwaken(job)}
                      style={{ width: '100%' }}
                    >
                      {busyJobId === job.id
                        ? 'Awakening...'
                        : isActive
                          ? 'Currently Awakened ✓'
                          : targetChar?.awakenedJobId
                            ? `Switch to ${job.name}`
                            : `Awaken ${job.name}`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
