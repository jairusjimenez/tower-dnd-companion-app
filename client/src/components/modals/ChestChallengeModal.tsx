import React, { useEffect, useState } from 'react';
import {
  CHEST_KIND_META,
  computeStatModifier,
  getItemTierTagClass,
  upgradeChestTier,
  type ChestKind,
  type ChestTier,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';

interface ChallengeRollFeedback {
  stat: string;
  d20: number;
  mod: number;
  total: number;
  dc: number;
  passed: boolean;
  jammed?: boolean;
  attemptsLeft?: number;
  trapDmg?: number;
}

export function ChestChallengeModal() {
  const { state, session, activeChestChallenge, setActiveChestChallenge, sendAction, pushLocalToast } = useVtt();
  const [busy, setBusy] = useState(false);
  const [lastRoll, setLastRoll] = useState<ChallengeRollFeedback | null>(null);

  useEffect(() => {
    setLastRoll(null);
  }, [activeChestChallenge?.beatId, activeChestChallenge?.chestId]);

  if (!activeChestChallenge || !state) return null;

  const beat = (state.storyBeats || []).find((b) => b.id === activeChestChallenge.beatId);
  const chest = (beat?.arena?.chests || []).find((c) => c.id === activeChestChallenge.chestId);
  if (!beat || !chest) return null;

  const kind = (chest.kind || 'standard') as ChestKind;
  const meta = CHEST_KIND_META[kind] || CHEST_KIND_META.standard;
  const tier = (chest.tier || 'Common') as ChestTier;
  const ch =
    (session?.characterId ? state.characters?.[session.characterId] : null) ||
    Object.values(state.characters || {})[0] ||
    null;

  const floor = Math.max(1, Number(beat.floor || 1));
  const lockStat = chest.lockStat || 'AGI';
  const lockDc = Number(chest.lockDc || (kind === 'fate' ? 11 + floor : 10 + floor));
  const maxAttempts = Math.max(1, Number(chest.lockMaxAttempts || 3));
  const attemptsUsed = Math.max(0, Number(chest.lockAttemptsUsed || 0));
  const attemptsLeft = Math.max(0, maxAttempts - attemptsUsed);

  const hpCost = Math.max(3, Number(chest.bloodHpCost || Math.round((ch?.maxHp || 30) * 0.25)));
  const mpCost = Math.max(3, Number(chest.bloodMpCost || Math.round((ch?.maxMp || 20) * 0.35)));
  const coopReq = Math.max(2, Number(chest.coopRequired || 2));
  const coopSigners = chest.coopSigners || [];
  const alreadySigned = Boolean(ch && coopSigners.includes(ch.id));

  const runChallenge = async (challengeAction: string) => {
    setBusy(true);
    try {
      const res = await sendAction<{
        ok?: boolean;
        rollResult?: ChallengeRollFeedback;
        coopProgress?: { signed: number; required: number };
        chestLootSummary?: unknown;
      }>('story_action', {
        subAction: 'open_beat_chest',
        beatId: beat.id,
        chestId: chest.id,
        characterId: ch?.id || null,
        challengeAction,
      });
      if (res?.rollResult) {
        setLastRoll(res.rollResult);
      }
      if (res?.coopProgress && !res?.chestLootSummary) {
        pushLocalToast({
          title: `🤝 SEAL ${res.coopProgress.signed}/${res.coopProgress.required} BROKEN`,
          message: `Waiting for ${res.coopProgress.required - res.coopProgress.signed} more Adventurer to channel ${chest.name}.`,
          category: 'info',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="chest-challenge-modal" className="modal-backdrop" onClick={() => setActiveChestChallenge(null)}>
      <div
        className="modal-card"
        style={{ maxWidth: '440px', borderColor: 'rgba(251, 191, 36, 0.55)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-header">
          <div>
            <div className="badge-tower mb-xs" style={{ color: '#fbbf24' }}>
              {meta.icon} {meta.label.toUpperCase()} CHEST CHALLENGE
            </div>
            <h3 style={{ margin: 0 }}>{chest.name}</h3>
          </div>
          <button type="button" className="btn btn-xs btn-outline" onClick={() => setActiveChestChallenge(null)}>
            Close
          </button>
        </div>

        <div className="stack-form">
          <div className="dm-bestiary-vitals">
            <span className={`tag ${getItemTierTagClass(tier)}`}>{tier}</span>
            <span className={`tag ${meta.badgeClass}`}>{meta.icon} {meta.label}</span>
            {ch && <span className="dm-loot-pill is-floor">Acting: {ch.name}</span>}
          </div>

          <div className="small muted">{meta.summary}</div>

          {kind === 'locked' && (
            <div className="item-card">
              <div className="dm-bestiary-vitals" style={{ marginBottom: '8px' }}>
                <span className="dm-loot-pill is-hit">🎯 {lockStat} Check (Mod {computeStatModifier(ch?.stats?.[lockStat] ?? 10) >= 0 ? `+${computeStatModifier(ch?.stats?.[lockStat] ?? 10)}` : computeStatModifier(ch?.stats?.[lockStat] ?? 10)})</span>
                <span className="dm-loot-pill is-floor">DC {lockDc}</span>
                <span className="dm-loot-pill is-dmg">
                  Tries: {Array.from({ length: maxAttempts }, (_, i) => (i < attemptsUsed ? '❌' : '🔓')).join(' ')} ({attemptsLeft} left)
                </span>
              </div>

              {lastRoll && (
                <div className={`alert-banner ${lastRoll.passed ? 'success' : 'warning'}`} style={{ marginBottom: '8px' }}>
                  <span>
                    Rolled d20 ({lastRoll.d20}) {lastRoll.mod >= 0 ? `+ ${lastRoll.mod}` : `- ${Math.abs(lastRoll.mod)}`} ={' '}
                    <strong>{lastRoll.total}</strong> vs DC {lastRoll.dc} —{' '}
                    {lastRoll.jammed
                      ? `LOCK JAMMED! Trap dealt ${lastRoll.trapDmg || 0} dmg & Poisoned!`
                      : lastRoll.passed
                        ? 'UNLOCKED!'
                        : `${lastRoll.attemptsLeft} attempt(s) left.`}
                  </span>
                </div>
              )}

              {chest.jammed ? (
                <div className="alert-banner warning" style={{ marginBottom: 0 }}>
                  <span>🔒 This chest is jammed shut after 3 failed attempts! Ask the DM to re-seal it.</span>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-gold btn-lg"
                  disabled={busy || !ch}
                  onClick={() => void runChallenge('attempt_lock')}
                >
                  {busy ? 'Picking Lock...' : `🎲 Attempt ${lockStat} Unlock (${attemptsLeft}/${maxAttempts})`}
                </button>
              )}
            </div>
          )}

          {kind === 'bloody' && (
            <div className="item-card" style={{ borderColor: 'rgba(248, 113, 113, 0.45)' }}>
              <div className="dm-bestiary-vitals" style={{ marginBottom: '10px' }}>
                <span className="dm-loot-pill is-trait">✨ Rewards Upgrade: {tier} → {upgradeChestTier(tier)}</span>
              </div>
              <div className="btn-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-crimson"
                  style={{ flex: 1 }}
                  disabled={busy || !ch || (ch.hp ?? 0) <= 1}
                  onClick={() => void runChallenge('sacrifice_hp')}
                >
                  🩸 Sacrifice {hpCost} HP
                </button>
                <button
                  type="button"
                  className="btn btn-purple"
                  style={{ flex: 1 }}
                  disabled={busy || !ch || (ch.mp ?? 0) < mpCost}
                  onClick={() => void runChallenge('sacrifice_mp')}
                >
                  💧 Sacrifice {mpCost} MP
                </button>
              </div>
            </div>
          )}

          {kind === 'fate' && (
            <div className="item-card" style={{ borderColor: 'rgba(192, 132, 252, 0.45)' }}>
              <div className="dm-bestiary-vitals" style={{ marginBottom: '10px' }}>
                <span className="dm-loot-pill is-stone">🍀 LUCK Mod: {computeStatModifier(ch?.stats?.LUCK ?? 10) >= 0 ? `+${computeStatModifier(ch?.stats?.LUCK ?? 10)}` : computeStatModifier(ch?.stats?.LUCK ?? 10)}</span>
                <span className="dm-loot-pill is-floor">DC {lockDc}</span>
                <span className="dm-loot-pill is-trait">Win: {upgradeChestTier(tier)} + 1.5× Gold</span>
              </div>
              <button
                type="button"
                className="btn btn-purple btn-lg"
                disabled={busy || !ch}
                onClick={() => void runChallenge('roll_fate')}
              >
                {busy ? 'Rolling Fate...' : '🎲 Roll Fate (LUCK Check)'}
              </button>
            </div>
          )}

          {kind === 'trapped' && (
            <div className="item-card" style={{ borderColor: 'rgba(52, 211, 153, 0.45)' }}>
              <div className="dm-bestiary-vitals" style={{ marginBottom: '10px' }}>
                <span className="dm-loot-pill is-dmg">☠️ Trap: {(chest.trapEffect || 'poison').toUpperCase()}</span>
                <span className="dm-loot-pill is-floor">Disarm DC {lockDc} (PER/AGI)</span>
              </div>
              <div className="btn-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-cyan"
                  style={{ flex: 1 }}
                  disabled={busy || !ch}
                  onClick={() => void runChallenge('disarm_trap')}
                >
                  🛠️ Disarm Trap (+25% Gold)
                </button>
                <button
                  type="button"
                  className="btn btn-crimson"
                  style={{ flex: 1 }}
                  disabled={busy || !ch}
                  onClick={() => void runChallenge('force_open_trapped')}
                >
                  💥 Pry Open Anyway
                </button>
              </div>
            </div>
          )}

          {kind === 'coop' && (
            <div className="item-card" style={{ borderColor: 'rgba(56, 189, 248, 0.45)' }}>
              <div className="dm-bestiary-vitals" style={{ marginBottom: '10px' }}>
                <span className="dm-loot-pill is-floor">🤝 Seals Broken: {coopSigners.length} / {coopReq}</span>
                {coopSigners.map((cid) => (
                  <span key={cid} className="dm-loot-pill is-hp">
                    ✓ {state.characters?.[cid]?.name || cid}
                  </span>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-cyan btn-lg"
                disabled={busy || !ch || alreadySigned}
                onClick={() => void runChallenge('channel_coop')}
              >
                {alreadySigned ? '✓ You Already Channeled This Seal' : busy ? 'Channeling...' : '✋ Channel Twin-Seal'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
