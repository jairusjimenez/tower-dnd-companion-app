import { useMemo, useState } from 'react';
import {
  JOB_TIER_META,
  findJobById,
  getBreakthroughSpecForTier,
  getChildJobs,
  getMasteryMultiplier,
  type Character,
  type JobDefinition,
  type JobTier,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { SegmentedBar } from '../common/SegmentedBar';
import { UiSymbolIcon } from '../Icons';

interface PlayerJobSubTabProps {
  ch: Character;
  onOpenJobPicker: (mode: 'starter' | 'advance' | 'job_change') => void;
}

export function PlayerJobSubTab({ ch, onOpenJobPicker }: PlayerJobSubTabProps) {
  const { state, sendAction } = useVtt();
  const [busy, setBusy] = useState(false);

  const customJobs = state?.customJobs || [];
  const jobState = ch.jobState;
  const activeLine = jobState?.activeRootJobId ? jobState.lines?.[jobState.activeRootJobId] : null;
  const activeJob: JobDefinition | null = useMemo(() => {
    const id = activeLine?.currentJobId || ch.awakenedJobId;
    return id ? findJobById(id, customJobs) : null;
  }, [activeLine?.currentJobId, ch.awakenedJobId, customJobs]);

  const tier: JobTier = (activeLine?.tier || activeJob?.tier || 1) as JobTier;
  const tierMeta = JOB_TIER_META[tier];
  const maxLv = activeJob?.maxJobLevel || tierMeta.maxJobLevel;
  const jobLevel = activeLine?.jobLevel || 1;
  const jobXp = activeLine?.jobXp || 0;
  const jobXpToNext = activeLine?.jobXpToNext || 36;
  const sealsOwned = jobState?.advancementSeals || 0;
  const pendingOffer = jobState?.pendingJobChangeOffer || null;

  const breakthrough = useMemo(() => {
    if (!activeJob || tier >= 5) return null;
    const spec = activeJob.breakthrough || getBreakthroughSpecForTier(tier);
    if (!spec) return null;
    const tierAbilityIds = new Set<string>();
    if (activeJob.starterSkill?.id) tierAbilityIds.add(activeJob.starterSkill.id);
    if (activeJob.starterSpell?.id) tierAbilityIds.add(activeJob.starterSpell.id);
    for (const m of activeJob.milestones || []) {
      if (m.skill?.id) tierAbilityIds.add(m.skill.id);
      if (m.spell?.id) tierAbilityIds.add(m.spell.id);
    }
    let bestRank = 0;
    let bestName = '';
    for (const id of tierAbilityIds) {
      const rank = jobState?.skillMastery?.[id]?.rank || 0;
      if (rank >= bestRank) {
        bestRank = rank;
        const sk = (ch.skills || []).find((s) => s.id === id);
        const sp = (ch.spells || []).find((s) => s.id === id);
        bestName = sk?.name || sp?.name || id;
      }
    }
    const nextChildren = getChildJobs(activeJob.id, customJobs).filter(
      (c) => c.unlocked !== false && (!c.exclusiveToCharacterId || c.exclusiveToCharacterId === ch.id),
    );
    const levelMet = jobLevel >= spec.requiredJobLevel;
    const masteryMet = tierAbilityIds.size === 0 || bestRank >= spec.requiredMasteryRank;
    const goldOwned = Number(ch.currency?.gold || 0);
    const stonesOwned = Number(ch.currency?.manaStones || 0);
    const tributeMet = (goldOwned >= spec.goldCost && stonesOwned >= spec.manaStoneCost) || sealsOwned > 0;
    return {
      spec,
      bestRank,
      bestName,
      levelMet,
      masteryMet,
      tributeMet,
      ready: levelMet && masteryMet && tributeMet && nextChildren.length > 0,
      nextCount: nextChildren.length,
    };
  }, [activeJob, tier, jobState?.skillMastery, ch.skills, ch.spells, ch.currency?.gold, ch.currency?.manaStones, ch.id, customJobs, jobLevel, sealsOwned]);

  const trackedAbilities = useMemo(() => {
    const entries = Object.entries(jobState?.skillMastery || {});
    return entries
      .map(([id, entry]) => {
        const sk = (ch.skills || []).find((s) => s.id === id);
        const sp = (ch.spells || []).find((s) => s.id === id);
        if (!sk && !sp) return null;
        return {
          id,
          name: sk?.name || sp?.name || id,
          kind: sp ? 'Spell' : 'Skill',
          mpCost: sp?.mpCost ?? sk?.mpCost ?? 0,
          entry,
          multPct: Math.round(getMasteryMultiplier(entry.rank) * 100),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [jobState?.skillMastery, ch.skills, ch.spells]);

  const jobPassives = useMemo(
    () => (ch.passives || []).filter((p) => p.source === 'job'),
    [ch.passives],
  );

  const handleRespondJobChange = async (accept: boolean) => {
    if (!pendingOffer || busy) return;
    if (accept && !pendingOffer.targetJobId) {
      onOpenJobPicker('job_change');
      return;
    }
    setBusy(true);
    try {
      await sendAction('job_action', {
        subAction: 'respond_job_change',
        characterId: ch.id,
        accept,
        ...(pendingOffer.targetJobId ? { targetJobId: pendingOffer.targetJobId } : {}),
      });
    } finally {
      setBusy(false);
    }
  };

  const earnedBonuses = Object.entries(activeLine?.earnedStatBonuses || ch.appliedJobBonuses || {})
    .filter(([, v]) => Number(v) > 0)
    .map(([k, v]) => `+${v} ${k}`)
    .join(' · ');

  return (
    <section className="pstats-panel" id="p-job-subtab">
      {pendingOffer && (
        <div
          className="item-card mb-xs"
          style={{ borderColor: 'rgba(251, 191, 36, 0.65)', background: 'rgba(251, 191, 36, 0.08)' }}
        >
          <div className="item-card-top">
            <strong>
              <span className="tag tag-gold">DM JOB CHANGE OFFER</span>{' '}
              {pendingOffer.targetJobId
                ? `Switch to ${findJobById(pendingOffer.targetJobId, customJobs)?.name || pendingOffer.targetJobId}`
                : 'Choose a new Job path'}
            </strong>
          </div>
          {pendingOffer.message && <div className="small muted mt-xs">{pendingOffer.message}</div>}
          <div className="btn-row mt-xs" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-xs btn-gold"
              disabled={busy}
              onClick={() => void handleRespondJobChange(true)}
            >
              {pendingOffer.targetJobId ? 'Accept Job Change' : 'Pick New Job'}
            </button>
            <button
              type="button"
              className="btn btn-xs btn-outline"
              disabled={busy}
              onClick={() => void handleRespondJobChange(false)}
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {!activeJob ? (
        <div className="item-card" style={{ textAlign: 'center', padding: '18px 14px' }}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>No Awakened Job Yet</div>
          <div className="small muted" style={{ marginBottom: 12 }}>
            Awaken an unlocked Starter Job (Warrior, Healer, Mage, Archer, or custom discipline) to earn Job Levels, Skill Mastery, and 5-Tier Advancements.
          </div>
          <button
            type="button"
            id="btn-p-open-job-awaken"
            className="btn btn-gold btn-sm"
            onClick={() => onOpenJobPicker('starter')}
          >
            Awaken Starter Job
          </button>
        </div>
      ) : (
        <>
          <div className="item-card mb-xs" style={{ borderColor: 'rgba(251, 191, 36, 0.38)' }}>
            <div className="item-card-top" style={{ alignItems: 'center' }}>
              <div className="ui-inline-head" style={{ fontWeight: 700, fontSize: 16 }}>
                <UiSymbolIcon symbol={activeJob.icon} hint={activeJob.id} size={18} />
                <span>{activeJob.name}</span>
                <span className="tag tag-gold">
                  Tier {tier} · {tierMeta.label}
                </span>
              </div>
              <span className="tag tag-cyan" style={{ fontVariantNumeric: 'tabular-nums' }}>
                Job Lv {jobLevel}/{maxLv}
              </span>
            </div>

            <div className="small muted mt-xs">{activeJob.description}</div>

            <div className="mt-xs">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}>
                <span className="muted">Job XP</span>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {jobLevel >= maxLv ? 'MAX LEVEL' : `${jobXp} / ${jobXpToNext}`}
                </span>
              </div>
              <SegmentedBar
                pct={jobLevel >= maxLv ? 100 : Math.min(100, Math.round((jobXp / Math.max(1, jobXpToNext)) * 100))}
                maxValue={Math.max(1, jobXpToNext)}
                kind="xp"
                fillKind="xp"
                trackStyle={{ height: 8 }}
              />
            </div>

            {earnedBonuses && (
              <div className="small mt-xs">
                <strong>Earned Job Stats:</strong> <span className="muted">{earnedBonuses}</span>
              </div>
            )}
            <div className="small mt-xs" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <span>
                <strong>Advancement Seals:</strong> <span className="tag tag-gold">{sealsOwned}</span>
              </span>
              <span>
                <strong>Job Passives:</strong> <span className="muted">{jobPassives.length} unlocked</span>
              </span>
            </div>
          </div>

          {breakthrough && (
            <div className="item-card mb-xs">
              <div className="item-card-top">
                <strong>Tier {tier + 1} Breakthrough Gate</strong>
                <span className={`tag ${breakthrough.ready ? 'tag-gold' : 'tag-outline'}`}>
                  {breakthrough.ready ? 'READY' : 'IN PROGRESS'}
                </span>
              </div>
              <div className="small mt-xs" style={{ display: 'grid', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
                <div>
                  {breakthrough.levelMet ? '✓' : '○'} Job Level {jobLevel}/{breakthrough.spec.requiredJobLevel}
                </div>
                <div>
                  {breakthrough.masteryMet ? '✓' : '○'} Current-Tier Skill Mastery Rank {breakthrough.spec.requiredMasteryRank}+{' '}
                  <span className="muted">
                    (best: {breakthrough.bestName ? `${breakthrough.bestName} Rank ${breakthrough.bestRank}` : `Rank ${breakthrough.bestRank}`})
                  </span>
                </div>
                <div>
                  {breakthrough.tributeMet ? '✓' : '○'} {breakthrough.spec.goldCost} Gold &amp; {breakthrough.spec.manaStoneCost} Mana Stones{' '}
                  <span className="muted">(or 1 Advancement Seal — owned: {sealsOwned})</span>
                </div>
              </div>
              <div className="btn-row mt-xs" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  id="btn-p-job-advance"
                  className={breakthrough.ready ? 'btn btn-gold btn-sm' : 'btn btn-outline btn-sm'}
                  onClick={() => onOpenJobPicker('advance')}
                >
                  {breakthrough.ready ? `Breakthrough / Advance (${breakthrough.nextCount} Paths)` : `Preview Tier ${tier + 1} Paths (${breakthrough.nextCount})`}
                </button>
              </div>
            </div>
          )}

          <div className="item-card mb-xs">
            <div className="item-card-top">
              <strong>Skill Mastery (Combat-Only)</strong>
              <span className="small muted">Rank 1 (80%) → Rank 10 (150%)</span>
            </div>
            {trackedAbilities.length === 0 ? (
              <div className="small muted mt-xs">Use your Job skills and spells in combat to build Skill Mastery.</div>
            ) : (
              <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                {trackedAbilities.map((ab) => (
                  <div key={ab.id} style={{ padding: '6px 8px', borderRadius: 6, background: 'rgba(255,255,255,0.03)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 12 }}>
                      <span>
                        <strong>{ab.name}</strong>{' '}
                        <span className="muted">({ab.kind}{ab.mpCost ? ` · ${ab.mpCost} MP` : ''})</span>
                      </span>
                      <span className="tag tag-cyan" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        Rank {ab.entry.rank}/10 · {ab.multPct}%
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <div style={{ flex: 1 }}>
                        <SegmentedBar
                          pct={ab.entry.rank >= 10 ? 100 : Math.min(100, Math.round((ab.entry.xp / Math.max(1, ab.entry.xpToNext)) * 100))}
                          maxValue={Math.max(1, ab.entry.xpToNext)}
                          kind="mp"
                          fillKind="mp"
                          trackStyle={{ height: 6 }}
                        />
                      </div>
                      <span className="small muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {ab.entry.rank >= 10 ? 'MAX' : `${ab.entry.xp}/${ab.entry.xpToNext} uses`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {jobPassives.length > 0 && (
            <div className="item-card">
              <div className="item-card-top">
                <strong>Unlocked Job Passives</strong>
                <span className="small muted">Active in combat</span>
              </div>
              <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                {jobPassives.map((p) => (
                  <div key={p.id} className="small" style={{ padding: '4px 6px', borderRadius: 6, background: 'rgba(255,255,255,0.03)' }}>
                    <strong>{p.name}</strong> <span className="tag tag-gold">{p.tier}</span>
                    <div className="muted">{p.description}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
