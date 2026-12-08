import { useMemo, useState } from 'react';
import type { ExplorationHubZone, StoryBeat } from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { JobPickerModal } from '../modals/JobPickerModal';
import {
  LockIcon,
  SparklesIcon,
  StarIcon,
  SwordsIcon,
  UiSymbolIcon,
  UnlockIcon,
  VoteIcon,
} from '../Icons';

interface ExplorationHubViewProps {
  beat: StoryBeat;
  isDm: boolean;
  onClose: () => void;
}

export function ExplorationHubView({ beat, isDm, onClose }: ExplorationHubViewProps) {
  const { state, session, sendAction, pushLocalToast, setActiveBeatDetailId } = useVtt();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [showLog, setShowLog] = useState(true);

  const hub = beat.explorationHub;
  const zones = useMemo(() => hub?.zones || [], [hub?.zones]);
  const clearedCount = useMemo(
    () => zones.filter((z) => z.status === 'cleared').length,
    [zones],
  );
  const allCleared = zones.length > 0 && clearedCount === zones.length;
  const unlockedJobs = state?.unlockedJobs || [];
  const partyChars = useMemo(
    () =>
      Object.values(state?.characters || {}).filter(
        (c) => Number(c.hp ?? 1) > 0 && !c.name.toLowerCase().includes('test'),
      ),
    [state?.characters],
  );
  const actingCharId = !isDm ? session?.characterId || '' : '';
  const myVoteZoneId = actingCharId ? hub?.votes?.[actingCharId] : undefined;

  const votesByZone = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const [charId, zoneId] of Object.entries(hub?.votes || {})) {
      const charName = state?.characters?.[charId]?.name || 'Adventurer';
      if (!map[zoneId]) map[zoneId] = [];
      map[zoneId].push(charName);
    }
    return map;
  }, [hub?.votes, state?.characters]);

  if (!hub) {
    return (
      <div className="panel card-glow-gold" style={{ padding: 16 }}>
        <div className="panel-head">
          <h3>{beat.title}</h3>
          <button type="button" className="btn btn-outline btn-xs" onClick={onClose}>
            Back
          </button>
        </div>
        <p className="muted">Exploration Hub data is missing for this beat.</p>
      </div>
    );
  }

  const runHubAction = async (key: string, payload: Record<string, unknown>, okMsg?: string) => {
    setBusyKey(key);
    try {
      const res = await sendAction<{
        ok?: boolean;
        linkedBeat?: { id?: string };
        nextBeatId?: string | null;
        nextBeatTitle?: string | null;
      }>('exploration_hub_action', {
        beatId: beat.id,
        ...payload,
      });
      if (res?.ok && okMsg) {
        pushLocalToast?.({ title: 'EXPLORATION HUB', message: okMsg, category: 'info' });
      }
      return res;
    } finally {
      setBusyKey(null);
    }
  };

  const allStoryBeats = state?.storyBeats || [];
  const hubBeatIdx = allStoryBeats.findIndex((b) => b.id === beat.id);
  const nextUpcomingBeat =
    allStoryBeats.slice(hubBeatIdx + 1).find((b) => b.status === 'upcoming' && !b.returnToBeatId) ||
    allStoryBeats.find((b) => b.id !== beat.id && b.status === 'upcoming' && !b.returnToBeatId) ||
    null;

  const progressPct = zones.length > 0 ? Math.round((clearedCount / zones.length) * 100) : 0;
  const openZones = zones.filter((z) => z.status !== 'cleared');
  const maxVotes = Math.max(0, ...openZones.map((z) => (votesByZone[z.id] || []).length));
  const leadingZoneIds =
    maxVotes > 0 ? openZones.filter((z) => (votesByZone[z.id] || []).length === maxVotes).map((z) => z.id) : [];
  const isTie = leadingZoneIds.length > 1;

  return (
    <div className="eh-shell">
      <div className="eh-header card-glow-gold">
        <div className="eh-header-top">
          <div>
            <div className="eh-eyebrow">EXPLORATION HUB · ANY ORDER</div>
            <h2 style={{ margin: '2px 0 4px' }}>{beat.title}</h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              {beat.narration || 'Explore the surrounding areas in any order. Clear all zones to unlock the next chapter.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={`eh-pill ${allCleared ? 'eh-pill-green' : 'eh-pill-gold'}`}>
              {clearedCount} / {zones.length} Cleared
            </span>
            <button type="button" className="btn btn-outline btn-xs" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <div className="eh-progress-track">
          <div className="eh-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        {unlockedJobs.length > 0 && (
          <div className="eh-unlock-banner">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13 }}>Unlocked Jobs:</strong>
              {unlockedJobs.map((job) => (
                <span key={job.id} className="eh-pill eh-pill-cyan">
                  <UiSymbolIcon symbol={job.icon} hint={job.id} size={13} />
                  <span>{job.name}</span>
                </span>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-gold btn-xs"
              onClick={() => setJobModalOpen(true)}
            >
              Awaken / Switch Job
            </button>
          </div>
        )}
      </div>

      <div className="eh-grid">
        {zones.map((zone: ExplorationHubZone) => {
          const voters = votesByZone[zone.id] || [];
          const isVoted = myVoteZoneId === zone.id;
          const isCleared = zone.status === 'cleared';
          const isInProgress = zone.status === 'in_progress';

          return (
            <div
              key={zone.id}
              className={`eh-zone-card ${isCleared ? 'eh-zone-cleared' : ''} ${isInProgress ? 'eh-zone-active' : ''}`}
            >
              <div className="eh-zone-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="eh-zone-icon" style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--cyan)' }}>
                    <UiSymbolIcon symbol={zone.icon} hint={`${zone.id} ${zone.title}`} size={20} />
                  </span>
                  <div>
                    <div className="eh-zone-order">Area {zone.order}</div>
                    <h4 style={{ margin: 0 }}>{zone.title}</h4>
                  </div>
                </div>
                <span
                  className={`eh-pill ${
                    isCleared ? 'eh-pill-green' : isInProgress ? 'eh-pill-cyan' : 'eh-pill-muted'
                  }`}
                >
                  {isCleared ? 'Cleared ✓' : isInProgress ? 'In Progress' : 'Available'}
                </span>
              </div>

              <p className="muted" style={{ fontSize: 12, margin: '8px 0' }}>
                {zone.summary}
              </p>

              {zone.encounters && zone.encounters.length > 0 && (
                <div className="eh-zone-meta ui-inline-head">
                  <SwordsIcon size={14} />
                  <span>
                    {zone.encounters.length} Enemy Unit{zone.encounters.length === 1 ? '' : 's'}
                    {zone.treasures && zone.treasures.length > 0 ? ' · Guarded Chest' : ''}
                  </span>
                </div>
              )}

              {zone.rewards && zone.rewards.length > 0 && (
                <div className="eh-rewards-row">
                  {zone.rewards.map((rew) => (
                    <span key={rew.id} className="eh-reward-badge ui-inline-head">
                      {isCleared ? <UnlockIcon size={12} /> : <LockIcon size={12} />}
                      <span>{rew.label}</span>
                    </span>
                  ))}
                </div>
              )}

              {!isCleared && voters.length > 0 && (
                <div className="eh-votes-row ui-inline-head">
                  <VoteIcon size={13} />
                  <span>
                    {voters.length} vote{voters.length === 1 ? '' : 's'}: {voters.join(', ')}
                  </span>
                  {voters.length === maxVotes && maxVotes > 0 && (
                    <span className={`eh-pill ${isTie ? 'eh-pill-muted' : 'eh-pill-gold'}`} style={{ marginLeft: 4 }}>
                      {isTie ? 'Tied' : <><StarIcon size={11} /> Leading</>}
                    </span>
                  )}
                </div>
              )}

              <div className="eh-zone-actions">
                {!isCleared && actingCharId && (
                  <button
                    type="button"
                    className={isVoted ? 'btn btn-gold btn-xs' : 'btn btn-outline btn-xs'}
                    disabled={busyKey === `vote-${zone.id}`}
                    onClick={() =>
                      runHubAction(`vote-${zone.id}`, {
                        action: 'vote_zone',
                        zoneId: zone.id,
                        characterId: actingCharId,
                      })
                    }
                  >
                    {isVoted ? 'Voted Next ✓' : 'Vote Next'}
                  </button>
                )}

                {isDm && !isCleared && (
                  <>
                    <button
                      type="button"
                      className="btn btn-gold btn-xs"
                      disabled={busyKey === `launch-${zone.id}`}
                      onClick={async () => {
                        const res = await runHubAction(`launch-${zone.id}`, {
                          action: 'launch_zone',
                          zoneId: zone.id,
                        });
                        if (res?.linkedBeat?.id) {
                          setActiveBeatDetailId(res.linkedBeat.id);
                        }
                      }}
                    >
                      {isInProgress ? 'Resume Area' : 'Launch Area'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-xs"
                      disabled={busyKey === `clear-${zone.id}`}
                      onClick={() =>
                        runHubAction(
                          `clear-${zone.id}`,
                          { action: 'dm_set_zone_status', zoneId: zone.id, status: 'cleared' },
                          `Marked ${zone.title} cleared!`,
                        )
                      }
                    >
                      Mark Cleared
                    </button>
                  </>
                )}

                {isDm && isCleared && (
                  <button
                    type="button"
                    className="btn btn-outline btn-xs"
                    disabled={busyKey === `reset-${zone.id}`}
                    onClick={() =>
                      runHubAction(`reset-${zone.id}`, {
                        action: 'dm_set_zone_status',
                        zoneId: zone.id,
                        status: 'available',
                      })
                    }
                  >
                    Reopen
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {isDm ? (
        <div className="eh-gate-bar">
          <div>
            <strong className="ui-inline-head">
              {allCleared ? (
                <>
                  <SparklesIcon size={16} />
                  <span>Chapter Progression Gate:</span>
                </>
              ) : (
                <>
                  <LockIcon size={15} />
                  <span>Chapter Progression Gate:</span>
                </>
              )}
            </strong>{' '}
            <span className="muted" style={{ fontSize: 12 }}>
              {allCleared
                ? 'All surrounding areas cleared! Ready to advance.'
                : `Clear all ${zones.length} areas (${clearedCount}/${zones.length}) or use DM Override.`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={allCleared ? 'btn btn-gold btn-sm' : 'btn btn-outline btn-sm'}
              disabled={busyKey === 'complete-hub' || hub.chapterUnlocked}
              onClick={async () => {
                const res = await runHubAction(
                  'complete-hub',
                  { action: 'complete_hub', force: !allCleared },
                  'Next Chapter unlocked!',
                );
                if (res?.ok && res.nextBeatId) {
                  setActiveBeatDetailId(res.nextBeatId);
                }
              }}
            >
              {hub.chapterUnlocked
                ? 'Chapter Unlocked ✓'
                : allCleared
                  ? hub.chapterGateLabel || 'Continue to Next Chapter'
                  : 'DM Override: Unlock Chapter'}
            </button>
            {hub.chapterUnlocked && nextUpcomingBeat && (
              <button
                type="button"
                id="btn-hub-open-next-beat"
                className="btn btn-gold btn-sm"
                onClick={() => setActiveBeatDetailId(nextUpcomingBeat.id)}
              >
                ▶ Open Next Beat: {nextUpcomingBeat.title}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="eh-gate-bar">
          <div>
            <strong className="ui-inline-head">
              {allCleared ? (
                <>
                  <SparklesIcon size={16} />
                  <span>Next Chapter Ready!</span>
                </>
              ) : (
                <>
                  <LockIcon size={15} />
                  <span>Chapter Progression Gate</span>
                </>
              )}
            </strong>{' '}
            <span className="muted" style={{ fontSize: 12 }}>
              {hub.chapterUnlocked
                ? 'Next Chapter unlocked by the Dungeon Master!'
                : allCleared
                  ? `All ${zones.length} areas cleared — awaiting Dungeon Master to advance.`
                  : `Clear all ${zones.length} areas (${clearedCount}/${zones.length}) to unlock the Next Chapter.`}
            </span>
          </div>
        </div>
      )}

      {hub.log && hub.log.length > 0 && (
        <div className="eh-log-box">
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
            onClick={() => setShowLog((v) => !v)}
          >
            <strong style={{ fontSize: 12 }}>Hub Chronicle ({hub.log.length})</strong>
            <span className="muted" style={{ fontSize: 11 }}>{showLog ? 'Hide' : 'Show'}</span>
          </div>
          {showLog && (
            <div className="eh-log-list">
              {[...hub.log].reverse().slice(0, 10).map((entry) => (
                <div key={entry.id} className={`eh-log-item eh-log-${entry.tone}`}>
                  {entry.text}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <JobPickerModal open={jobModalOpen} onClose={() => setJobModalOpen(false)} />
    </div>
  );
}
