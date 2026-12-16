import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  JOB_TIER_META,
  findJobById,
  getBreakthroughSpecForTier,
  getChildJobs,
  type JobDefinition,
  type JobTier,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { UiSymbolIcon } from '../Icons';
import { SystemAlertModal, type SystemAlertPayload } from './SystemAlertModal';
import { playJobAwakenSfx } from '../../utils/chestAudio';

interface JobPickerModalProps {
  open: boolean;
  onClose: () => void;
  defaultCharacterId?: string;
  mode?: 'starter' | 'advance' | 'job_change';
}

function buildEvolutionLadder(startJob: JobDefinition, customJobs: JobDefinition[]): string[] {
  const names = [startJob.name];
  let cur = startJob;
  for (let depth = 0; depth < 4; depth++) {
    const kids = getChildJobs(cur.id, customJobs);
    if (kids.length === 0) break;
    names.push(kids[0].name);
    cur = kids[0];
  }
  return names;
}

export function JobPickerModal({ open, onClose, defaultCharacterId, mode = 'starter' }: JobPickerModalProps) {
  const { state, session, sendAction, pushLocalToast } = useVtt();
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [milestoneAlert, setMilestoneAlert] = useState<SystemAlertPayload | null>(null);
  const [selectedCharId, setSelectedCharId] = useState<string>('');
  const [useSeal, setUseSeal] = useState<boolean>(false);

  const isDm = session?.role === 'dm';
  const customJobs = state?.customJobs || [];
  const unlockedJobs: JobDefinition[] = state?.unlockedJobs || [];
  const characters = useMemo(() => Object.values(state?.characters || {}), [state?.characters]);
  const targetCharId = !isDm
    ? session?.characterId || ''
    : selectedCharId || defaultCharacterId || characters[0]?.id || '';
  const targetChar = targetCharId ? state?.characters?.[targetCharId] : undefined;

  const activeLine = targetChar?.jobState?.activeRootJobId
    ? targetChar.jobState.lines?.[targetChar.jobState.activeRootJobId]
    : null;
  const activeJobId = activeLine?.currentJobId || targetChar?.awakenedJobId || null;
  const activeJob = activeJobId ? findJobById(activeJobId, customJobs) : null;
  const sealsOwned = targetChar?.jobState?.advancementSeals || 0;
  const pendingOffer = targetChar?.jobState?.pendingJobChangeOffer || null;
  const isCommittedStarterLock = !isDm && mode === 'starter' && Boolean(activeJob) && !pendingOffer;

  const btSpec = activeJob ? activeJob.breakthrough || getBreakthroughSpecForTier((activeJob.tier || 1) as JobTier) : null;
  const breakthroughGate = useMemo(() => {
    if (mode !== 'advance' || !activeJob || !btSpec || !targetChar) return null;
    const jobLevel = activeLine?.jobLevel || 1;
    const tierAbilityIds = new Set<string>();
    if (activeJob.starterSkill?.id) tierAbilityIds.add(activeJob.starterSkill.id);
    if (activeJob.starterSpell?.id) tierAbilityIds.add(activeJob.starterSpell.id);
    for (const m of activeJob.milestones || []) {
      if (m.skill?.id) tierAbilityIds.add(m.skill.id);
      if (m.spell?.id) tierAbilityIds.add(m.spell.id);
    }
    let bestRank = 0;
    for (const id of tierAbilityIds) {
      const rank = targetChar.jobState?.skillMastery?.[id]?.rank || 0;
      if (rank > bestRank) bestRank = rank;
    }
    const levelMet = jobLevel >= btSpec.requiredJobLevel;
    const masteryMet = tierAbilityIds.size === 0 || bestRank >= btSpec.requiredMasteryRank;
    const goldOwned = Number(targetChar.currency?.gold || 0);
    const stonesOwned = Number(targetChar.currency?.manaStones || 0);
    const tributeMet = useSeal
      ? sealsOwned > 0
      : (goldOwned >= btSpec.goldCost && stonesOwned >= btSpec.manaStoneCost) || sealsOwned > 0;
    const missing: string[] = [];
    if (!levelMet) missing.push(`Job Lv ${jobLevel}/${btSpec.requiredJobLevel}`);
    if (!masteryMet) missing.push(`Mastery R${bestRank}/${btSpec.requiredMasteryRank}`);
    if (!tributeMet) missing.push('Tribute/Seal');
    return {
      levelMet,
      masteryMet,
      tributeMet,
      ready: levelMet && masteryMet && tributeMet,
      missing,
    };
  }, [mode, activeJob, btSpec, targetChar, activeLine?.jobLevel, useSeal, sealsOwned]);

  useEffect(() => {
    if (open) setUseSeal(sealsOwned > 0);
  }, [open, sealsOwned]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const advanceChildren = useMemo(() => {
    if (mode !== 'advance' || !activeJob) return { pure: [] as JobDefinition[], hybrid: [] as JobDefinition[], custom: [] as JobDefinition[] };
    const kids = getChildJobs(activeJob.id, customJobs).filter(
      (j) => j.unlocked !== false && (!j.exclusiveToCharacterId || j.exclusiveToCharacterId === targetCharId || isDm),
    );
    return {
      pure: kids.filter((j) => !j.isCustom && j.archetype !== 'hybrid'),
      hybrid: kids.filter((j) => !j.isCustom && j.archetype === 'hybrid'),
      custom: kids.filter((j) => Boolean(j.isCustom)),
    };
  }, [mode, activeJob, customJobs, targetCharId, isDm]);

  const starterOptions = useMemo(() => {
    const byId = new Map<string, JobDefinition>();
    for (const j of unlockedJobs) {
      if (!j.exclusiveToCharacterId || j.exclusiveToCharacterId === targetCharId || isDm) {
        byId.set(j.id.toLowerCase(), findJobById(j.id, customJobs) || j);
      }
    }
    for (const cj of customJobs) {
      if ((cj.tier || 1) === 1 && cj.unlocked !== false && (!cj.exclusiveToCharacterId || cj.exclusiveToCharacterId === targetCharId || isDm)) {
        byId.set(cj.id.toLowerCase(), cj);
      }
    }
    return Array.from(byId.values());
  }, [unlockedJobs, customJobs, targetCharId, isDm]);

  if (!open && !milestoneAlert) return null;

  if (milestoneAlert) {
    return createPortal(
      <SystemAlertModal
        alert={milestoneAlert}
        onClose={() => {
          setMilestoneAlert(null);
          onClose();
        }}
      />,
      document.body,
    );
  }

  const handleSelectJob = async (job: JobDefinition) => {
    if (!targetCharId) {
      pushLocalToast?.({ title: 'ADVENTURER REQUIRED', message: 'Select an Adventurer first.', category: 'warning' });
      return;
    }
    setBusyJobId(job.id);
    try {
      if (mode === 'advance') {
        const res = await sendAction<{ ok?: boolean }>('job_action', {
          subAction: 'advance_job',
          characterId: targetCharId,
          targetJobId: job.id,
          useSeal,
          dmOverride: isDm ? false : undefined,
        });
        if (res?.ok) {
          playJobAwakenSfx();
          const bonuses = Object.entries(job.statBonuses || {}).map(([k, v]) => ({ label: `+${v} ${k}`, tone: 'cyan' as const }));
          setMilestoneAlert({
            kicker: `[SYSTEM • TIER ${job.tier || 2} BREAKTHROUGH]`,
            title: job.name,
            subtitle: 'A higher discipline has been carved into your soul.',
            tone: 'purple',
            badges: [{ label: `Tier ${job.tier || 2}`, tone: 'purple' }, ...bonuses],
            note: job.description,
          });
        }
      } else if (mode === 'job_change') {
        const res = await sendAction<{ ok?: boolean }>('job_action', {
          subAction: 'respond_job_change',
          characterId: targetCharId,
          accept: true,
          targetJobId: job.id,
        });
        if (res?.ok) {
          playJobAwakenSfx();
          setMilestoneAlert({
            kicker: '[SYSTEM • PATH REFORGED]',
            title: job.name,
            subtitle: 'Your Job path has shifted cleanly.',
            tone: 'cyan',
            badges: [{ label: `Tier ${job.tier || 1}`, tone: 'cyan' }],
            note: job.description,
          });
        }
      } else {
        const res = await sendAction<{ ok?: boolean }>('job_action', {
          subAction: 'awaken_starter',
          characterId: targetCharId,
          jobId: job.id,
        });
        if (res?.ok) {
          playJobAwakenSfx();
          const bonuses = Object.entries(job.statBonuses || {}).map(([k, v]) => ({ label: `+${v} ${k}`, tone: 'cyan' as const }));
          setMilestoneAlert({
            kicker: '[SYSTEM • JOB AWAKENED]',
            title: job.name,
            subtitle: 'Your Status Window now tracks Job Levels, Passives & Skill Mastery.',
            tone: 'gold',
            badges: [{ label: 'Tier 1 Starter', tone: 'gold' }, ...bonuses],
            note: job.description,
          });
        }
      }
    } finally {
      setBusyJobId(null);
    }
  };

  const renderJobCard = (job: JobDefinition, isAdvance: boolean) => {
    const isActive = activeJobId?.toLowerCase() === job.id.toLowerCase();
    const tier = (job.tier || 1) as JobTier;
    const bonusText = Object.entries(job.statBonuses || {})
      .map(([stat, val]) => `+${val} ${stat}`)
      .join(' · ');
    const growthText = Object.entries(job.perLevelStatGrowth || {})
      .map(([stat, rate]) => `${stat} +${rate}/lv`)
      .join(' · ');
    const passives = (job.milestones || []).filter((m) => Boolean(m.passive)).map((m) => m.passive!);
    const ladder = isAdvance ? buildEvolutionLadder(job, customJobs) : [];

    return (
      <div key={job.id} className={`eh-job-card ${isActive ? 'eh-job-card-active' : ''}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div className="ui-inline-head" style={{ fontWeight: 700, fontSize: 15 }}>
            <UiSymbolIcon symbol={job.icon} hint={job.id} size={17} />
            <span>{job.name}</span>
          </div>
          <span className={`eh-pill ${job.archetype === 'hybrid' ? 'eh-pill-gold' : ''}`}>
            {job.isCustom ? 'DM Custom' : job.archetype === 'hybrid' ? 'Hybrid' : `T${tier} ${JOB_TIER_META[tier].label}`}
          </span>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: '6px 0' }}>
          {job.description}
        </p>
        {ladder.length > 1 && (
          <div className="eh-job-meta" style={{ fontSize: 11 }}>
            <strong>Path:</strong> {ladder.join(' → ')}
          </div>
        )}
        {bonusText && (
          <div className="eh-job-meta">
            <strong>Entry Stats:</strong> {bonusText}
          </div>
        )}
        {growthText && (
          <div className="eh-job-meta">
            <strong>Per-Level Growth:</strong> {growthText}
          </div>
        )}
        {job.starterSkill && (
          <div className="eh-job-meta">
            <strong>Lv 1 Skill:</strong> {job.starterSkill.name} ({job.starterSkill.mpCost ?? 2} MP) — {job.starterSkill.description}
          </div>
        )}
        {job.starterSpell && (
          <div className="eh-job-meta">
            <strong>Lv 1 Spell:</strong> {job.starterSpell.name} ({job.starterSpell.mpCost} MP) — {job.starterSpell.description}
          </div>
        )}
        {passives.length > 0 && (
          <div className="eh-job-meta">
            <strong>Job Passives:</strong> {passives.map((p) => p.name).join(' · ')}
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          {(() => {
            const gateBlocked = isAdvance && !isDm && Boolean(breakthroughGate && !breakthroughGate.ready);
            const committedBlocked = !isAdvance && !isActive && isCommittedStarterLock;
            const disabled = busyJobId !== null || isActive || gateBlocked || committedBlocked;
            return (
              <button
                type="button"
                className={isActive || gateBlocked || committedBlocked ? 'btn btn-outline btn-sm' : 'btn btn-gold btn-sm'}
                disabled={disabled}
                onClick={() => void handleSelectJob(job)}
                style={{ width: '100%' }}
                title={
                  gateBlocked && breakthroughGate
                    ? `Missing: ${breakthroughGate.missing.join(' · ')}`
                    : committedBlocked
                      ? 'Ask the DM for a Job Change Offer to switch starter jobs.'
                      : undefined
                }
              >
                {busyJobId === job.id
                  ? isAdvance
                    ? 'Advancing...'
                    : 'Awakening...'
                  : isActive
                    ? 'Currently Active ✓'
                    : gateBlocked
                      ? 'Locked — Breakthrough Gate Unmet'
                      : committedBlocked
                        ? 'Committed (Ask DM to Swap)'
                        : isAdvance
                          ? `Advance to ${job.name}`
                          : mode === 'job_change'
                            ? `Change Job to ${job.name}`
                            : `Awaken ${job.name}`}
              </button>
            );
          })()}
        </div>
      </div>
    );
  };

  return createPortal(
    <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" aria-label="Job Awakening and Advancement" onClick={onClose}>
      <div
        id="job-picker-modal"
        className="modal-card card-glow-gold rpg-sheet-card"
        style={{ maxWidth: 720, width: '94vw', maxHeight: '86vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-sheet-handle" aria-hidden="true" />
        <div className="panel-head" style={{ marginBottom: 10 }}>
          <div>
            <h3>
              {mode === 'advance'
                ? `Tier ${((activeJob?.tier || 1) + 1)} Job Breakthrough`
                : mode === 'job_change'
                  ? 'DM-Offered Job Change'
                  : 'Awaken Starter Job'}
            </h3>
            <div className="muted" style={{ fontSize: 12 }}>
              {mode === 'advance'
                ? 'Keep all prior stats, skills, Job Passives, and Mastery Ranks while ascending to Job Lv 1 of the next tier.'
                : 'Choose a Starter Job to begin earning Job Levels, Skill Mastery, Job Passives, and 5-Tier Advancements.'}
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
            <select value={targetCharId} onChange={(e) => setSelectedCharId(e.target.value)} style={{ flex: 1 }}>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.className || 'Adventurer'})
                </option>
              ))}
            </select>
          </div>
        )}

        {isCommittedStarterLock && activeJob && (
          <div className="item-card small mb-xs" style={{ borderColor: 'rgba(148, 163, 184, 0.35)' }}>
            <strong>Committed Path: {activeJob.name}</strong> — Switching to another Starter Job requires a DM Job Change Offer.
          </div>
        )}

        {mode === 'advance' && btSpec && (
          <div className="item-card small mb-xs" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span>
              <strong>Breakthrough Cost:</strong> {btSpec.goldCost}g + {btSpec.manaStoneCost} Mana Stones (or 1 Seal — owned: {sealsOwned})
              {!isDm && breakthroughGate && !breakthroughGate.ready && (
                <span className="muted"> · Unmet: {breakthroughGate.missing.join(' · ')}</span>
              )}
            </span>
            {sealsOwned > 0 && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={useSeal} onChange={(e) => setUseSeal(e.target.checked)} />
                <span>Use 1 Advancement Seal</span>
              </label>
            )}
          </div>
        )}

        {mode === 'advance' ? (
          <div style={{ display: 'grid', gap: 14 }}>
            {advanceChildren.pure.length > 0 && (
              <div>
                <h4 style={{ margin: '0 0 8px' }}>Pure Branches</h4>
                <div className="eh-job-grid">{advanceChildren.pure.map((j) => renderJobCard(j, true))}</div>
              </div>
            )}
            {advanceChildren.hybrid.length > 0 && (
              <div>
                <h4 style={{ margin: '0 0 8px' }}>Hybrid Evolutions</h4>
                <div className="eh-job-grid">{advanceChildren.hybrid.map((j) => renderJobCard(j, true))}</div>
              </div>
            )}
            {advanceChildren.custom.length > 0 && (
              <div>
                <h4 style={{ margin: '0 0 8px' }}>DM Custom Paths</h4>
                <div className="eh-job-grid">{advanceChildren.custom.map((j) => renderJobCard(j, true))}</div>
              </div>
            )}
            {advanceChildren.pure.length + advanceChildren.hybrid.length + advanceChildren.custom.length === 0 && (
              <div className="muted" style={{ padding: 16, textAlign: 'center' }}>
                No next-tier advancements configured for this Job yet. The DM can forge one in Party → Job Forge!
              </div>
            )}
          </div>
        ) : starterOptions.length === 0 ? (
          <div className="muted" style={{ padding: 16, textAlign: 'center' }}>
            No Jobs unlocked yet. Clear surrounding exploration zones or ask the DM to unlock Starter Jobs!
          </div>
        ) : (
          <div className="eh-job-grid">{starterOptions.map((job) => renderJobCard(job, false))}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
