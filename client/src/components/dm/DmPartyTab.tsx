import React, { useState } from 'react';
import { computeStatModifier, formatActiveUnitEffect, type RollLogEntry } from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { DiceTrayStage } from '../common/DiceTrayStage';
import { SegmentedBar } from '../common/SegmentedBar';
import { DmJobsTab } from './DmJobsTab';

type PartySubTab = 'party' | 'dice';
type PartySectionTab = 'roster' | 'jobs';

const SLOT_LABELS: Record<string, string> = {
  mainHand: 'Weapon',
  offHand: 'Off-Hand',
  head: 'Head',
  body: 'Body',
  boots: 'Boots',
  relic: 'Relic',
};

export function DmPartyTab() {
  const { state, sendAction, pushLocalToast, setDmCharModalId } = useVtt();

  const [partyViewTab, setPartyViewTab] = useState<PartySubTab>('party');
  const [sectionTab, setSectionTab] = useState<PartySectionTab>('roster');
  const [expandedCharIds, setExpandedCharIds] = useState<Record<string, boolean>>({});
  const [massBusy, setMassBusy] = useState(false);
  const [partyBusy, setPartyBusy] = useState(false);
  const [creatingParty, setCreatingParty] = useState(false);
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyMemberIds, setNewPartyMemberIds] = useState<string[]>([]);

  const [diceCount, setDiceCount] = useState(1);
  const [diceSides, setDiceSides] = useState(20);
  const [diceMod, setDiceMod] = useState(0);
  const [diceDc, setDiceDc] = useState(12);
  const [diceLabel, setDiceLabel] = useState('');
  const [diceSecret, setDiceSecret] = useState(true);
  const [lastRoll, setLastRoll] = useState<RollLogEntry | null>(null);

  if (!state) return null;

  const chars = Object.values(state.characters || {});
  const parties = state.session?.parties || [];
  const activePartyId = state.session?.activePartyId || null;
  const activeParty = parties.find((p) => p.id === activePartyId) || null;
  const activePartyMembers =
    activeParty && activeParty.memberIds.length > 0
      ? chars.filter((c) => activeParty.memberIds.includes(c.id))
      : chars;
  const targetPartyChars = activePartyMembers.length > 0 ? activePartyMembers : chars;

  const toggleDetails = (charId: string) => {
    setExpandedCharIds((prev) => ({ ...prev, [charId]: !prev[charId] }));
  };

  const handleSetActiveParty = async (partyId: string | null) => {
    if (partyBusy) return;
    setPartyBusy(true);
    try {
      await sendAction('manage_party', { subAction: 'set_active', partyId });
    } finally {
      setPartyBusy(false);
    }
  };

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPartyName.trim();
    if (!trimmed || partyBusy) return;
    setPartyBusy(true);
    try {
      const res = await sendAction<{ ok?: boolean }>('manage_party', {
        subAction: 'create',
        name: trimmed,
        memberIds: newPartyMemberIds,
        setActive: true,
      });
      if (res?.ok !== false) {
        setNewPartyName('');
        setNewPartyMemberIds([]);
        setCreatingParty(false);
      }
    } finally {
      setPartyBusy(false);
    }
  };

  const handleTogglePartyMember = async (charId: string) => {
    if (!activeParty || partyBusy) return;
    const exists = activeParty.memberIds.includes(charId);
    const nextIds = exists
      ? activeParty.memberIds.filter((id) => id !== charId)
      : [...activeParty.memberIds, charId];
    setPartyBusy(true);
    try {
      await sendAction('manage_party', {
        subAction: 'update',
        partyId: activeParty.id,
        memberIds: nextIds,
      });
    } finally {
      setPartyBusy(false);
    }
  };

  const handleDeleteActiveParty = async () => {
    if (!activeParty || partyBusy) return;
    setPartyBusy(true);
    try {
      await sendAction('manage_party', {
        subAction: 'delete',
        partyId: activeParty.id,
      });
    } finally {
      setPartyBusy(false);
    }
  };

  const handlePartyMassHeal = async (kind: 'hp' | 'mp') => {
    if (massBusy || targetPartyChars.length === 0) return;
    setMassBusy(true);
    try {
      const updates = kind === 'hp' ? { hpDelta: 10 } : { mpDelta: 5 };
      await Promise.all(
        targetPartyChars.map((c) => sendAction('update_character', { characterId: c.id, updates })),
      );
      pushLocalToast({
        title: kind === 'hp' ? 'PARTY HEALED' : 'PARTY MANA RESTORED',
        message: kind === 'hp'
          ? `Restored +10 HP to ${targetPartyChars.length} Adventurer(s)${activeParty ? ` in ${activeParty.name}` : ''}.`
          : `Restored +5 MP to ${targetPartyChars.length} Adventurer(s)${activeParty ? ` in ${activeParty.name}` : ''}.`,
        category: 'info',
      });
    } finally {
      setMassBusy(false);
    }
  };

  const handlePartyMassXp = async () => {
    if (massBusy || chars.length === 0) return;
    setMassBusy(true);
    try {
      await sendAction('grant_xp', { characterId: 'all', xp: 50 });
      pushLocalToast({
        title: 'PARTY XP GRANTED',
        message: `Awarded +50 XP to all ${chars.length} Adventurer(s).`,
        category: 'info',
      });
    } finally {
      setMassBusy(false);
    }
  };

  const handlePartyRest = async (kind: 'short_rest' | 'long_rest') => {
    if (massBusy || chars.length === 0) return;
    setMassBusy(true);
    try {
      await sendAction('rest_action', { subAction: kind, characterId: 'all' });
    } finally {
      setMassBusy(false);
    }
  };

  const rollDmDice = async (sides: number) => {
    const res = await sendAction<{ roll?: RollLogEntry }>('roll_dice', {
      count: diceCount,
      sides,
      modifier: diceMod,
      dc: diceDc > 0 ? diceDc : undefined,
      label: diceLabel.trim() || `DM d${sides} Roll`,
      rollerName: 'Dungeon Master',
      isSecret: diceSecret,
    });
    if (res?.roll) {
      setLastRoll(res.roll);
      pushLocalToast({
        title: res.roll.isSecret ? 'SECRET DM ROLL' : 'DM ROLL',
        message: `${res.roll.formula} = ${res.roll.total}`,
        category: 'warning',
      });
    }
  };

  return (
    <div className="dm-party-shell">
      <div className="rpg-spell-tabs" role="tablist" aria-label="DM Party Sections" style={{ marginBottom: 10 }}>
        <button
          type="button"
          id="btn-dm-party-section-roster"
          role="tab"
          aria-selected={sectionTab === 'roster'}
          className={`rpg-spell-tab-btn readonly-allow ${sectionTab === 'roster' ? 'active' : ''}`}
          onClick={() => setSectionTab('roster')}
        >
          Adventurers ({chars.length})
        </button>
        <button
          type="button"
          id="btn-dm-party-section-jobs"
          role="tab"
          aria-selected={sectionTab === 'jobs'}
          className={`rpg-spell-tab-btn readonly-allow ${sectionTab === 'jobs' ? 'active' : ''}`}
          onClick={() => setSectionTab('jobs')}
        >
          Job Forge ({(state.customJobs || []).length} Custom)
        </button>
      </div>

      {sectionTab === 'jobs' ? (
        <DmJobsTab />
      ) : (
      <>
      <div className="rpg-spell-tabs dm-party-mobile-tabs" role="tablist" aria-label="DM Party Views">
        <button
          type="button"
          role="tab"
          aria-selected={partyViewTab === 'party'}
          className={`rpg-spell-tab-btn readonly-allow ${partyViewTab === 'party' ? 'active' : ''}`}
          onClick={() => setPartyViewTab('party')}
        >
          Party ({chars.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={partyViewTab === 'dice'}
          className={`rpg-spell-tab-btn readonly-allow ${partyViewTab === 'dice' ? 'active' : ''}`}
          onClick={() => setPartyViewTab('dice')}
        >
          🎲 Dice Tray
        </button>
      </div>

      <div className="dm-party-layout">
        <div className={`dm-party-col ${partyViewTab !== 'party' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel card-glow-cyan">
            <div className="panel-header">
              <h3>
                Party Adventurers ({activeParty ? `${activePartyMembers.length}/${chars.length}` : chars.length})
              </h3>
              <span className="tag tag-cyan">{activeParty ? activeParty.name : 'Live Vitals'}</span>
            </div>

            <div className="dm-party-roster-box">
              <div className="dm-party-roster-head">
                <span className="exp-sub-label">DESIGNATED PARTY</span>
                <button
                  type="button"
                  id="btn-dm-new-party-toggle"
                  className="btn btn-xs btn-outline"
                  disabled={partyBusy}
                  onClick={() => {
                    setCreatingParty((v) => !v);
                    if (!creatingParty && newPartyMemberIds.length === 0) {
                      setNewPartyMemberIds(chars.map((c) => c.id));
                    }
                  }}
                >
                  {creatingParty ? '✕ Cancel' : '+ New Party'}
                </button>
              </div>

              <div className="dm-party-pill-row">
                <button
                  type="button"
                  id="btn-dm-party-all"
                  className={`exp-pill-btn${activePartyId === null ? ' is-active' : ''}`}
                  disabled={partyBusy}
                  onClick={() => void handleSetActiveParty(null)}
                >
                  All Adventurers ({chars.length})
                </button>
                {parties.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`exp-pill-btn${activePartyId === p.id ? ' is-active is-gold' : ''}`}
                    disabled={partyBusy}
                    onClick={() => void handleSetActiveParty(p.id)}
                  >
                    🛡️ {p.name} ({p.memberIds.length})
                  </button>
                ))}
              </div>

              {creatingParty && (
                <form className="dm-party-create-form" onSubmit={(e) => void handleCreateParty(e)}>
                  <input
                    type="text"
                    id="input-dm-new-party-name"
                    placeholder="Party name (e.g. Vanguard Squad)"
                    value={newPartyName}
                    maxLength={60}
                    onChange={(e) => setNewPartyName(e.target.value)}
                    disabled={partyBusy}
                  />
                  {chars.length > 0 && (
                    <div className="dm-party-member-chips">
                      {chars.map((c) => {
                        const checked = newPartyMemberIds.includes(c.id);
                        return (
                          <label key={c.id} className={`dm-party-chip${checked ? ' is-selected' : ''}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={partyBusy}
                              onChange={() =>
                                setNewPartyMemberIds((prev) =>
                                  prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                                )
                              }
                            />
                            <span>{c.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <div className="btn-row">
                    <button
                      type="submit"
                      id="btn-dm-create-party-submit"
                      className="btn btn-xs btn-gold"
                      disabled={partyBusy || !newPartyName.trim()}
                    >
                      ✓ Create &amp; Activate
                    </button>
                  </div>
                </form>
              )}

              {activeParty && (
                <div className="dm-party-active-editor">
                  <div className="dm-party-roster-head">
                    <span className="small muted">Members in {activeParty.name}:</span>
                    <button
                      type="button"
                      id="btn-dm-delete-active-party"
                      className="btn btn-xs btn-danger-outline"
                      disabled={partyBusy}
                      onClick={() => void handleDeleteActiveParty()}
                    >
                      Delete Party
                    </button>
                  </div>
                  <div className="dm-party-member-chips">
                    {chars.map((c) => {
                      const inParty = activeParty.memberIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          className={`dm-party-chip${inParty ? ' is-selected' : ''}`}
                          disabled={partyBusy}
                          onClick={() => void handleTogglePartyMember(c.id)}
                        >
                          <span>{inParty ? '✓' : '+'}</span>
                          <span>{c.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {chars.length > 0 && (
              <div className="dm-party-mass-bar">
                <button
                  type="button"
                  className="btn btn-xs btn-cyan"
                  disabled={massBusy}
                  onClick={() => void handlePartyMassHeal('hp')}
                >
                  💚 Heal All +10
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  disabled={massBusy}
                  onClick={() => void handlePartyMassHeal('mp')}
                >
                  💧 Mana All +5
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-purple"
                  disabled={massBusy}
                  onClick={() => void handlePartyMassXp()}
                >
                  ✨ Party +50 XP
                </button>
                <button
                  type="button"
                  id="btn-dm-party-short-rest"
                  className="btn btn-xs btn-outline"
                  disabled={massBusy}
                  onClick={() => void handlePartyRest('short_rest')}
                >
                  ☕ Party Short Rest
                </button>
                <button
                  type="button"
                  id="btn-dm-party-long-rest"
                  className="btn btn-xs btn-gold"
                  disabled={massBusy}
                  onClick={() => void handlePartyRest('long_rest')}
                >
                  🏕️ Party Long Rest
                </button>
              </div>
            )}

            <div id="dm-party-list" className="list-stack">
              {chars.length === 0 ? (
                <div className="muted small">No Adventurers have joined this campaign yet.</div>
              ) : (
                chars.map((c) => {
                  const equipEntries = Object.entries(c.equipment || {}).filter(([, item]) => Boolean(item));
                  const invList = c.inventory || [];
                  const xpTarget = Math.max(1, c.xpToNext || c.level * 100);
                  const hpPct = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 0;
                  const mpPct = c.maxMp > 0 ? Math.max(0, Math.min(100, (c.mp / c.maxMp) * 100)) : 0;
                  const xpPct = Math.max(0, Math.min(100, ((c.xp || 0) / xpTarget) * 100));
                  const isExpanded = Boolean(expandedCharIds[c.id]);
                  const activeEffCount = (c.activeEffects || []).length;

                  return (
                    <div key={c.id} className="dm-adv-card">
                      <div className="dm-adv-head">
                        <div className="dm-adv-identity">
                          {c.portraitUrl ? (
                            <img src={c.portraitUrl} alt={c.name} className="dm-adv-avatar" />
                          ) : (
                            <div className="dm-adv-avatar dm-adv-avatar-fallback" aria-hidden="true">
                              {c.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="dm-adv-title-col">
                            <strong>{c.name}</strong>
                            <span className="muted small">
                              Lv {c.level} {c.className || 'Adventurer'}
                            </span>
                          </div>
                        </div>
                        <div className="dm-adv-badges">
                          {activeParty && (
                            <span className={`tag ${activeParty.memberIds.includes(c.id) ? 'tag-gold' : 'tag-outline'}`}>
                              {activeParty.memberIds.includes(c.id) ? '★ Active Party' : 'Standby'}
                            </span>
                          )}
                          {c.hp <= 0 && <span className="tag tag-crimson">💀 FALLEN</span>}
                          <span className="tag tag-cyan">AC {c.ac}</span>
                          <span className="tag tag-outline">DR {c.dr || 0}</span>
                          {(c.unspentStatPoints || 0) > 0 && (
                            <span className="tag tag-gold">{c.unspentStatPoints} Pts</span>
                          )}
                        </div>
                      </div>

                      <div className="dm-adv-vitals">
                        <div className="dm-adv-vital-item">
                          <div className="dm-adv-vital-label">
                            <span>HP</span>
                            <strong>
                              {c.hp}/{c.maxHp}
                              {(c.tempHp || 0) > 0 ? ` (+${c.tempHp} Temp)` : ''}
                            </strong>
                          </div>
                          <SegmentedBar
                            pct={hpPct}
                            maxValue={c.maxHp}
                            kind="hp"
                            fillKind="hp"
                            critical={hpPct > 0 && hpPct <= 25}
                          />
                        </div>
                        <div className="dm-adv-vital-item">
                          <div className="dm-adv-vital-label">
                            <span>MP</span>
                            <strong>
                              {c.mp}/{c.maxMp}
                            </strong>
                          </div>
                          <SegmentedBar pct={mpPct} maxValue={c.maxMp} kind="mp" fillKind="mp" />
                        </div>
                      </div>

                      <div className="dm-adv-xp-row">
                        <div className="dm-adv-vital-label">
                          <span>XP</span>
                          <span>
                            {c.xp || 0}/{xpTarget}
                          </span>
                        </div>
                        <SegmentedBar pct={xpPct} maxValue={xpTarget} kind="xp" fillKind="xp" />
                      </div>

                      <div className="dm-adv-resource-strip">
                        <span>🪙 {c.currency?.gold || 0}G</span>
                        <span>💎 {c.currency?.manaStones || 0} Stones</span>
                        <span>✨ Favor {c.favor || 0}</span>
                      </div>

                      {activeEffCount > 0 && (
                        <div className="btn-row mt-xs" style={{ flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
                          {(c.activeEffects || []).slice(0, 3).map((eff) => (
                            <span
                              key={eff.id}
                              className={`tag ${eff.category === 'buff' ? 'tag-green' : 'tag-crimson'}`}
                              title={`${formatActiveUnitEffect(eff)} (${eff.sourceName || 'Effect'})`}
                            >
                              {formatActiveUnitEffect(eff)}
                            </span>
                          ))}
                          {activeEffCount > 3 && (
                            <span
                              className="tag tag-outline"
                              title={(c.activeEffects || []).slice(3).map((e) => formatActiveUnitEffect(e)).join(' • ')}
                            >
                              +{activeEffCount - 3} more
                            </span>
                          )}
                          <button
                            type="button"
                            className="btn btn-xs btn-danger-outline"
                            onClick={() =>
                              sendAction('unit_effect_action', {
                                subAction: 'clear_all_effects',
                                targetType: 'player',
                                targetId: c.id,
                              })
                            }
                          >
                            ✕ Clear Effects
                          </button>
                        </div>
                      )}

                      <div className="dm-adv-actions">
                        <div className="dm-adv-primary-row">
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => setDmCharModalId(c.id)}
                          >
                            View Sheet
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            aria-expanded={isExpanded}
                            onClick={() => toggleDetails(c.id)}
                          >
                            {isExpanded ? 'Hide Details ▴' : `Stats, Gear & Bag (${invList.length}) ▾`}
                          </button>
                        </div>

                        <div className="dm-adv-quick-grid">
                          <button
                            type="button"
                            className="btn btn-xs btn-danger-outline"
                            onClick={() => sendAction('update_character', { characterId: c.id, updates: { hpDelta: -5 } })}
                          >
                            -5 HP
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-cyan"
                            onClick={() => sendAction('update_character', { characterId: c.id, updates: { hpDelta: 10 } })}
                          >
                            +10 HP
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-purple"
                            onClick={() => sendAction('grant_xp', { characterId: c.id, xp: 50 })}
                          >
                            +50 XP
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-gold"
                            onClick={() => sendAction('deity_action', { subAction: 'grant_favor', characterId: c.id, delta: 1 })}
                          >
                            +1 Favor
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => sendAction('rest_action', { subAction: 'short_rest', characterId: c.id })}
                          >
                            ☕ Short
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => sendAction('rest_action', { subAction: 'long_rest', characterId: c.id })}
                          >
                            🏕️ Long
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="dm-adv-details">
                          <div className="dm-party-stat-grid">
                            {Object.entries(c.stats || {}).map(([k, v]) => {
                              const mod = computeStatModifier(Number(v), state.mechanics, c);
                              return (
                                <div key={k} className="dm-party-stat-cell">
                                  <span className="muted">{k}</span>
                                  <strong>
                                    {v} <small>({mod >= 0 ? `+${mod}` : mod})</small>
                                  </strong>
                                </div>
                              );
                            })}
                          </div>

                          <div className="small mt-xs">
                            <b>Equipped Gear</b>
                          </div>
                          <div className="stat-pills">
                            {equipEntries.length > 0 ? (
                              equipEntries.map(([slot, item]) => (
                                <span key={slot} className="stat-pill">
                                  <b>{SLOT_LABELS[slot] || slot}:</b>{' '}
                                  {typeof item === 'string' ? item : item?.name || 'Equipped'}
                                </span>
                              ))
                            ) : (
                              <span className="muted small">None equipped</span>
                            )}
                          </div>

                          <div className="small mt-xs">
                            <b>Inventory ({invList.length})</b>
                          </div>
                          <ul className="dm-adv-inv-list">
                            {invList.length > 0 ? (
                              invList.map((it) => (
                                <li key={it.id}>
                                  <b>{it.name}</b>{' '}
                                  <span className="muted small">
                                    ({it.category || 'item'}
                                    {it.qty > 1 ? ` ×${it.qty}` : ''}
                                    {it.damageDice ? ` • ${it.damageDice}` : ''})
                                  </span>
                                </li>
                              ))
                            ) : (
                              <li className="muted small">Empty inventory</li>
                            )}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className={`dm-party-col ${partyViewTab !== 'dice' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel card-glow-gold">
            <div className="panel-header">
              <h3>DM Dice Tray</h3>
              <div className="dm-dice-visibility-toggle" role="group" aria-label="Roll Visibility">
                <button
                  type="button"
                  className={`chip-btn ${diceSecret ? 'active' : ''}`}
                  onClick={() => setDiceSecret(true)}
                >
                  🔒 Secret
                </button>
                <button
                  type="button"
                  className={`chip-btn ${!diceSecret ? 'active' : ''}`}
                  onClick={() => setDiceSecret(false)}
                >
                  👁️ Public
                </button>
              </div>
            </div>

            <div className="dice-grid" id="dm-dice-buttons">
              {[4, 6, 8, 10, 12, 20, 100].map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`die-btn ${s === 100 ? 'die-d100' : ''}`}
                  onClick={() => {
                    setDiceSides(s);
                    rollDmDice(s);
                  }}
                >
                  d{s}
                </button>
              ))}
            </div>

            <DiceTrayStage
              id="dm-dice-sim-stage"
              roll={lastRoll}
              placeholder="Tap a quick die above or roll custom dice below."
            />

            <form
              id="dm-dice-form"
              className="stack-form mt-sm"
              onSubmit={(ev) => {
                ev.preventDefault();
                rollDmDice(Math.max(1, Math.min(100, diceSides)));
              }}
            >
              <div className="dm-dice-inputs">
                <label>
                  <span>Count</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={diceCount}
                    onChange={(e) => setDiceCount(Number(e.target.value || 1))}
                  />
                </label>
                <label>
                  <span>Sides (1–100)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={diceSides}
                    onChange={(e) => setDiceSides(Number(e.target.value || 20))}
                  />
                </label>
                <label>
                  <span>Modifier</span>
                  <input
                    type="number"
                    value={diceMod}
                    onChange={(e) => setDiceMod(Number(e.target.value || 0))}
                  />
                </label>
                <label>
                  <span>Target DC</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={diceDc}
                    onChange={(e) => setDiceDc(Number(e.target.value || 0))}
                  />
                </label>
              </div>
              <input
                type="text"
                placeholder="Roll Label (e.g. Secret Ambush Check)"
                value={diceLabel}
                onChange={(e) => setDiceLabel(e.target.value)}
              />
              <button type="submit" className="btn btn-gold">
                {diceSecret ? '🔒 Roll Secret DM Dice' : '👁️ Roll Public DM Dice'}
              </button>
            </form>

            <div className="panel-subheader mt-md">
              <span>All Dice Rolls (Incl. Secret)</span>
            </div>
            <div id="dm-roll-log" className="feed-list">
              {(state.rollLog || []).map((r) => (
                <div key={r.id} className={`feed-entry ${r.isSecret ? 'secret' : ''}`}>
                  {r.isSecret && <span className="tag tag-gold">SECRET </span>}
                  <strong>{r.rollerName}</strong> rolled <b>{r.formula}</b> ({r.label}) = <b>{r.total}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
