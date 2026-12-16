import { useEffect, useMemo, useState } from 'react';
import {
  JOB_TIER_META,
  STARTER_JOB_CATALOG,
  findJobById,
  getChildJobs,
  getFullJobCatalog,
  type JobDefinition,
  type JobTier,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { UiSymbolIcon } from '../Icons';

export function DmJobsTab() {
  const { state, sendAction, pushLocalToast } = useVtt();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [craftingAi, setCraftingAi] = useState(false);
  const [craftElapsed, setCraftElapsed] = useState(0);

  // AI Dream-Job Crafter form
  const [concept, setConcept] = useState('');
  const [craftTier, setCraftTier] = useState<JobTier>(2);
  const [craftParentId, setCraftParentId] = useState<string>('mage');
  const [craftExclusiveId, setCraftExclusiveId] = useState<string>('');

  // Custom Job Editor (populated by Crafter or manual entry)
  const [draftJob, setDraftJob] = useState<JobDefinition | null>(null);
  const [offerTargets, setOfferTargets] = useState<Record<string, string>>({});
  const [advanceTargets, setAdvanceTargets] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!craftingAi) {
      setCraftElapsed(0);
      return;
    }
    const id = window.setInterval(() => setCraftElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [craftingAi]);

  const chars = useMemo(() => Object.values(state?.characters || {}), [state?.characters]);
  const unlockedJobs = state?.unlockedJobs || [];
  const customJobs = state?.customJobs || [];
  const fullCatalog = useMemo(() => getFullJobCatalog(customJobs), [customJobs]);

  if (!state) return null;

  const unlockedSet = new Set(unlockedJobs.map((j) => j.id.toLowerCase()));

  const runJobAction = async (key: string, payload: Record<string, unknown>, successMsg?: string) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      const res = await sendAction<{ ok?: boolean }>('job_action', payload);
      if (res?.ok && successMsg) {
        pushLocalToast({ title: 'JOB FORGE', message: successMsg, category: 'loot' });
      }
      return res;
    } finally {
      setBusyKey(null);
    }
  };

  const handleCraft = async (mode: 'ai' | 'local') => {
    const trimmed = concept.trim();
    if (!trimmed) {
      pushLocalToast({ title: 'CONCEPT REQUIRED', message: 'Describe the player’s dream class first.', category: 'warning' });
      return;
    }
    setCraftingAi(true);
    try {
      const res = await sendAction<{ ok?: boolean; job?: JobDefinition; usedFallback?: boolean; warning?: string }>(
        'job_action',
        {
          subAction: 'craft_custom_job_ai',
          concept: trimmed,
          tier: craftTier,
          parentJobIds: craftTier > 1 && craftParentId ? [craftParentId] : [],
          exclusiveToCharacterId: craftExclusiveId || null,
          mode,
        },
      );
      if (res?.job) {
        setDraftJob(res.job);
        pushLocalToast({
          title: res.usedFallback ? 'LOCAL DRAFT READY' : 'AI DREAM JOB CRAFTED',
          message: res.warning || `Drafted ${res.job.name} (Tier ${res.job.tier || 1}) with 2 Job Passives. Review & Save below!`,
          category: 'loot',
        });
      }
    } finally {
      setCraftingAi(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draftJob) return;
    const res = await runJobAction(
      'save-draft',
      { subAction: 'create_custom_job', job: draftJob },
      `Saved custom Job "${draftJob.name}"!`,
    );
    if (res?.ok) setDraftJob(null);
  };

  return (
    <div id="dm-jobs-forge" className="list-stack" style={{ gap: 14 }}>
      {/* SECTION 1: QUICK PARTY CONTROLS */}
      <div className="panel card-glow-gold">
        <div className="panel-header">
          <h3>Starter Unlocks &amp; Party Job Controls</h3>
          <span className="tag tag-gold">5-Tier System</span>
        </div>

        <div className="small muted mb-xs">
          1-Click Starter Unlocks (Tier 1 — Warrior, Healer, Mage, Archer):
        </div>
        <div className="btn-row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {STARTER_JOB_CATALOG.map((st) => {
            const isUnlocked = unlockedSet.has(st.id.toLowerCase());
            return (
              <button
                key={st.id}
                type="button"
                id={`btn-dm-unlock-job-${st.id}`}
                className={isUnlocked ? 'btn btn-xs btn-outline' : 'btn btn-xs btn-gold'}
                disabled={busyKey !== null || isUnlocked}
                onClick={() =>
                  void runJobAction(
                    `unlock-${st.id}`,
                    { subAction: 'unlock_job', jobId: st.id },
                    `Unlocked ${st.name} Job for the party!`,
                  )
                }
              >
                <UiSymbolIcon symbol={st.icon} hint={st.id} size={13} />{' '}
                {busyKey === `unlock-${st.id}`
                  ? `Unlocking ${st.name}...`
                  : isUnlocked
                    ? `${st.name} Unlocked ✓`
                    : `Unlock ${st.name}`}
              </button>
            );
          })}
        </div>

        {chars.length === 0 ? (
          <div className="small muted">No Adventurers in the campaign yet.</div>
        ) : (
          <div className="list-stack" style={{ gap: 8 }}>
            {chars.map((ch) => {
              const line = ch.jobState?.activeRootJobId ? ch.jobState.lines?.[ch.jobState.activeRootJobId] : null;
              const activeJobId = line?.currentJobId || ch.awakenedJobId || null;
              const activeJob = activeJobId ? findJobById(activeJobId, customJobs) : null;
              const tier = (line?.tier || activeJob?.tier || 1) as JobTier;
              const maxLv = activeJob?.maxJobLevel || JOB_TIER_META[tier].maxJobLevel;
              const seals = ch.jobState?.advancementSeals || 0;
              const children = activeJob ? getChildJobs(activeJob.id, customJobs) : [];
              const chosenAdv = advanceTargets[ch.id] || children[0]?.id || '';
              const chosenOffer = offerTargets[ch.id] ?? '';

              return (
                <div key={ch.id} className="item-card" style={{ display: 'grid', gap: 8 }}>
                  <div className="item-card-top" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <div>
                      <strong>{ch.name}</strong>{' '}
                      {activeJob ? (
                        <span className="tag tag-gold">
                          {activeJob.name} · T{tier} Lv {line?.jobLevel || 1}/{maxLv}
                        </span>
                      ) : (
                        <span className="tag tag-outline">Unawakened</span>
                      )}{' '}
                      <span className="tag tag-cyan">Seals: {seals}</span>
                      {ch.jobState?.pendingJobChangeOffer && (
                        <span className="tag tag-purple" style={{ marginLeft: 4 }}>
                          Job Change Offered
                        </span>
                      )}
                    </div>
                    <div className="btn-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-xs btn-cyan"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runJobAction(
                            `seal-${ch.id}`,
                            { subAction: 'grant_advancement_seal', characterId: ch.id, delta: 1 },
                            `Granted +1 Advancement Seal to ${ch.name}.`,
                          )
                        }
                      >
                        +1 Seal
                      </button>
                      {activeJob && (
                        <>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void runJobAction(
                                `xp-${ch.id}`,
                                { subAction: 'grant_job_xp', characterId: ch.id, amount: 120 },
                                `Awarded +120 Job XP to ${ch.name}.`,
                              )
                            }
                          >
                            +120 Job XP
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void runJobAction(
                                `cap-${ch.id}`,
                                { subAction: 'grant_job_xp', characterId: ch.id, targetLevel: maxLv },
                                `Capped ${ch.name} at ${activeJob.name} Lv ${maxLv}.`,
                              )
                            }
                          >
                            Cap Lv {maxLv}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <select
                      value={chosenOffer}
                      onChange={(e) => setOfferTargets((prev) => ({ ...prev, [ch.id]: e.target.value }))}
                      style={{ flex: '1 1 160px', minWidth: 140 }}
                    >
                      <option value="">Open Job Change (Player picks Starter)</option>
                      {fullCatalog.map((j) => (
                        <option key={j.id} value={j.id}>
                          T{j.tier || 1} · {j.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-xs btn-purple"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runJobAction(
                          `offer-${ch.id}`,
                          {
                            subAction: 'offer_job_change',
                            characterId: ch.id,
                            targetJobId: chosenOffer || null,
                            message: 'The DM has opened a new Job path for your Adventurer.',
                          },
                          `Sent Job Change offer to ${ch.name}.`,
                        )
                      }
                    >
                      Offer Job Change
                    </button>

                    {children.length > 0 && (
                      <>
                        <select
                          value={chosenAdv}
                          onChange={(e) => setAdvanceTargets((prev) => ({ ...prev, [ch.id]: e.target.value }))}
                          style={{ flex: '1 1 160px', minWidth: 140 }}
                        >
                          {children.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.archetype === 'hybrid' ? '[Hybrid] ' : c.isCustom ? '[Custom] ' : ''}
                              {c.name} (T{c.tier || 2})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-xs btn-gold"
                          disabled={busyKey !== null || !chosenAdv}
                          onClick={() =>
                            void runJobAction(
                              `adv-${ch.id}`,
                              {
                                subAction: 'advance_job',
                                characterId: ch.id,
                                targetJobId: chosenAdv,
                                dmOverride: true,
                              },
                              `Force-advanced ${ch.name}!`,
                            )
                          }
                        >
                          Force Advance
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SECTION 2: AI DREAM-JOB CRAFTER */}
      <div className="panel card-glow-cyan">
        <div className="panel-header">
          <h3>AI Dream-Job Crafter</h3>
          <span className="tag tag-cyan">Active + 2 Job Passives</span>
        </div>
        <div className="small muted mb-xs">
          Describe any custom class or hybrid evolution a player dreams up. Generates balanced active abilities and 2 mechanical Job Passive Skills.
        </div>

        <div style={{ display: 'grid', gap: 8 }}>
          <input
            id="dm-job-concept-input"
            type="text"
            placeholder='e.g. "Shadow Necromancer who commands bone archers" or "Lightning Katana Ronin"'
            value={concept}
            onChange={(e) => setConcept(e.target.value)}
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            <label className="small">
              Tier
              <select value={craftTier} onChange={(e) => setCraftTier(Number(e.target.value) as JobTier)}>
                <option value={1}>Tier 1 · Starter (Cap Lv 10)</option>
                <option value={2}>Tier 2 · Advanced (Cap Lv 20)</option>
                <option value={3}>Tier 3 · Expert (Cap Lv 30)</option>
                <option value={4}>Tier 4 · Master (Cap Lv 40)</option>
                <option value={5}>Tier 5 · Sovereign (Cap Lv 50)</option>
              </select>
            </label>
            {craftTier > 1 && (
              <label className="small">
                Parent Job
                <select value={craftParentId} onChange={(e) => setCraftParentId(e.target.value)}>
                  {fullCatalog
                    .filter((j) => (j.tier || 1) === craftTier - 1)
                    .map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.name} (T{j.tier || 1})
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label className="small">
              Visibility
              <select value={craftExclusiveId} onChange={(e) => setCraftExclusiveId(e.target.value)}>
                <option value="">Party-Wide</option>
                {chars.map((c) => (
                  <option key={c.id} value={c.id}>
                    Exclusive to {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="btn-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              id="btn-dm-craft-job-ai"
              className="btn btn-sm btn-gold"
              disabled={craftingAi}
              onClick={() => void handleCraft('ai')}
            >
              {craftingAi ? `Crafting with AI… ${craftElapsed}s` : 'Craft with AI'}
            </button>
            <button
              type="button"
              id="btn-dm-craft-job-local"
              className="btn btn-sm btn-cyan"
              disabled={craftingAi}
              onClick={() => void handleCraft('local')}
            >
              Fast Local Draft
            </button>
            <button
              type="button"
              id="btn-dm-new-manual-job"
              className="btn btn-sm btn-outline"
              disabled={craftingAi}
              onClick={() =>
                setDraftJob({
                  id: `custom-job-${Date.now().toString(36)}`,
                  name: 'New Custom Job',
                  icon: '🌟',
                  description: 'Custom Tower discipline authored by the DM.',
                  tier: craftTier,
                  archetype: 'custom',
                  parentJobIds: craftTier > 1 && craftParentId ? [craftParentId] : [],
                  maxJobLevel: JOB_TIER_META[craftTier].maxJobLevel,
                  statBonuses: { STR: craftTier, INT: craftTier },
                  perLevelStatGrowth: { STR: 0.5, INT: 0.5 },
                  isCustom: true,
                  unlocked: true,
                  exclusiveToCharacterId: craftExclusiveId || null,
                  starterSkill: {
                    id: `job-custom-${Date.now().toString(36)}-sig`,
                    name: 'Signature Technique',
                    description: 'Signature combat technique.',
                    mpCost: 3,
                    diceFormula: '1d8+3',
                    rangeSpaces: 1,
                    stat: 'STR',
                  },
                  milestones: [],
                })
              }
            >
              + Manual Custom Job
            </button>
          </div>
        </div>

        {draftJob && (
          <div className="item-card mt-xs" style={{ borderColor: 'rgba(251, 191, 36, 0.5)', display: 'grid', gap: 8 }}>
            <div className="item-card-top">
              <strong>
                Review Draft: {draftJob.icon} {draftJob.name}{' '}
                <span className="tag tag-gold">Tier {draftJob.tier || 1}</span>
              </strong>
              <button type="button" className="btn btn-xs btn-outline" onClick={() => setDraftJob(null)}>
                Discard
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px', gap: 8 }}>
              <input
                type="text"
                value={draftJob.name}
                onChange={(e) => setDraftJob({ ...draftJob, name: e.target.value })}
              />
              <input
                type="text"
                value={draftJob.icon}
                onChange={(e) => setDraftJob({ ...draftJob, icon: e.target.value })}
              />
            </div>
            <textarea
              rows={2}
              value={draftJob.description}
              onChange={(e) => setDraftJob({ ...draftJob, description: e.target.value })}
            />
            <div className="small">
              <strong>Signature Ability:</strong>{' '}
              {draftJob.starterSkill
                ? `${draftJob.starterSkill.name} (${draftJob.starterSkill.mpCost ?? 2} MP, ${draftJob.starterSkill.diceFormula || '1d8+2'})`
                : draftJob.starterSpell
                  ? `${draftJob.starterSpell.name} (${draftJob.starterSpell.mpCost} MP, ${draftJob.starterSpell.power})`
                  : 'None'}
            </div>
            <div className="small">
              <strong>Auto-Generated Job Passives:</strong>
              {(draftJob.milestones || [])
                .filter((m) => Boolean(m.passive))
                .map((m) => (
                  <div key={m.passive!.id} className="muted" style={{ marginTop: 2 }}>
                    • Lv {m.jobLevel}: <strong>{m.passive!.name}</strong> ({m.passive!.tier}) — {m.passive!.description}
                  </div>
                ))}
            </div>
            <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                id="btn-dm-save-custom-job"
                className="btn btn-sm btn-gold"
                disabled={busyKey !== null}
                onClick={() => void handleSaveDraft()}
              >
                Save Custom Job to Tower
              </button>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 3: SAVED CUSTOM JOBS */}
      <div className="panel">
        <div className="panel-header">
          <h3>Forged Custom Jobs ({customJobs.length})</h3>
          <span className="tag tag-outline">Live Catalog</span>
        </div>
        {customJobs.length === 0 ? (
          <div className="small muted">No custom Jobs forged yet. Use the AI Dream-Job Crafter above to forge one!</div>
        ) : (
          <div className="list-stack" style={{ gap: 8 }}>
            {customJobs.map((cj) => (
              <div key={cj.id} className="item-card">
                <div className="item-card-top" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <div>
                    <strong>
                      {cj.icon} {cj.name}
                    </strong>{' '}
                    <span className="tag tag-gold">T{cj.tier || 1}</span>
                    {cj.parentJobIds && cj.parentJobIds.length > 0 && (
                      <span className="tag tag-outline" style={{ marginLeft: 4 }}>
                        From: {cj.parentJobIds.join(', ')}
                      </span>
                    )}
                    {cj.exclusiveToCharacterId && (
                      <span className="tag tag-purple" style={{ marginLeft: 4 }}>
                        Exclusive: {state.characters[cj.exclusiveToCharacterId]?.name || cj.exclusiveToCharacterId}
                      </span>
                    )}
                  </div>
                  <div className="btn-row" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runJobAction(
                          `toggle-${cj.id}`,
                          { subAction: 'update_custom_job', job: { ...cj, unlocked: cj.unlocked === false } },
                          `${cj.unlocked === false ? 'Unlocked' : 'Locked'} custom Job "${cj.name}".`,
                        )
                      }
                    >
                      {cj.unlocked === false ? 'Unlock' : 'Lock'}
                    </button>
                    <button type="button" className="btn btn-xs btn-outline" onClick={() => setDraftJob(cj)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-crimson"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runJobAction(
                          `del-${cj.id}`,
                          { subAction: 'delete_custom_job', jobId: cj.id },
                          `Deleted custom Job "${cj.name}".`,
                        )
                      }
                    >
                      Delete
                    </button>
                  </div>
                </div>
                <div className="small muted mt-xs">{cj.description}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
