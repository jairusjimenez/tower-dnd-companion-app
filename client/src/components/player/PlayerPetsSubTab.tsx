import React, { useState } from 'react';
import {
  canPetEvolve,
  getMaxActivePets,
  type Character,
  type PlayerPet,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { SegmentedBar } from '../common/SegmentedBar';
import { HeartPlusIcon, PawIcon, SparklesIcon, TreatIcon } from '../Icons';

interface PlayerPetsSubTabProps {
  ch: Character;
  isInCombat: boolean;
}

export function PlayerPetsSubTab({ ch, isInCombat }: PlayerPetsSubTabProps) {
  const { sendAction, pushLocalToast } = useVtt();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [selectedTreatByPet, setSelectedTreatByPet] = useState<Record<string, string>>({});

  const pets = ch.pets || [];
  const activePetIds = ch.activePetIds || [];
  const maxActive = getMaxActivePets(ch.level);
  const treats = (ch.inventory || []).filter((it) => it.category === 'treat' && Number(it.qty || 0) > 0);
  const potions = (ch.inventory || []).filter((it) => Number(it.healHp || 0) > 0 && Number(it.qty || 0) > 0);

  const runPetAction = async (petId: string, payload: Record<string, unknown>) => {
    setBusyId(petId);
    try {
      const res = await sendAction('pet_action', { characterId: ch.id, petId, ...payload });
      if (!res?.ok && res?.error) {
        pushLocalToast({ title: 'PET ACTION', message: String(res.error), category: 'warning' });
      }
      return res;
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameSubmit = async (pet: PlayerPet) => {
    const clean = renameDraft.trim();
    if (!clean || clean === pet.name) {
      setRenamingId(null);
      return;
    }
    const res = await runPetAction(pet.id, { subAction: 'rename', name: clean });
    if (res?.ok) setRenamingId(null);
  };

  return (
    <section className="pstats-panel">
      <div className="pstats-section-head">
        <div className="pstats-section-title-row">
          <span className="pstats-section-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <PawIcon size={15} />
            <span>COMPANION PETS</span>
          </span>
          <span className="tag tag-green" style={{ fontVariantNumeric: 'tabular-nums' }}>
            Active: {activePetIds.length} / {maxActive}
          </span>
          {ch.level < 10 && (
            <span className="muted" style={{ fontSize: '0.72rem' }}>
              2nd slot unlocks at Lv 10
            </span>
          )}
        </div>
        <span className="tag tag-gold" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
          <TreatIcon size={13} />
          <span>{treats.reduce((s, t) => s + Number(t.qty || 0), 0)} Treats</span>
        </span>
      </div>

      {pets.length === 0 ? (
        <div className="pet-empty-state">
          <PawIcon size={28} />
          <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>No Bonded Pets Yet</div>
          <p className="muted" style={{ fontSize: '0.78rem', margin: 0, maxWidth: 380 }}>
            Obtain permanent Pets from Tower encounters, Story Beat rewards, Settlement Merchants, or by throwing a Treat at a weakened monster (&le;30% HP) in combat.
          </p>
        </div>
      ) : (
        <div className="pet-card-grid">
          {pets.map((pet) => {
            const isActive = activePetIds.includes(pet.id);
            const evoCheck = canPetEvolve(pet);
            const stageObj = pet.evolutions?.[pet.evolutionStage];
            const stageTitle = stageObj?.stageTitle || 'Base';
            const chosenTreatId = selectedTreatByPet[pet.id] || treats[0]?.id || '';
            const xpPct = Math.max(0, Math.min(100, Math.round((pet.xp / Math.max(1, pet.xpToNext)) * 100)));
            const intPct =
              pet.intimacyLevel >= 10
                ? 100
                : Math.max(0, Math.min(100, Math.round((pet.intimacyXp / Math.max(1, pet.intimacyXpToNext)) * 100)));
            const isBusy = busyId === pet.id;

            return (
              <div key={pet.id} className={`pet-card ${isActive ? 'is-active' : ''} ${pet.fainted ? 'is-fainted' : ''}`}>
                <div className="pet-card-head">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    {renamingId === pet.id ? (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                          type="text"
                          value={renameDraft}
                          maxLength={40}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameSubmit(pet);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          style={{ padding: '4px 8px', fontSize: '0.82rem', maxWidth: 160 }}
                        />
                        <button type="button" className="btn btn-xs btn-gold readonly-allow" onClick={() => handleRenameSubmit(pet)}>
                          Save
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.96rem', color: 'var(--text-primary)' }}>{pet.name}</strong>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline readonly-allow"
                          style={{ padding: '1px 6px', fontSize: '0.66rem' }}
                          onClick={() => {
                            setRenamingId(pet.id);
                            setRenameDraft(pet.name);
                          }}
                        >
                          Rename
                        </button>
                      </div>
                    )}
                    <div className="muted" style={{ fontSize: '0.74rem' }}>
                      {pet.speciesName} · Lv {pet.level} · {pet.element}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className={`pet-stage-pill stage-${pet.evolutionStage}`}>{stageTitle}</span>
                    {pet.fainted ? (
                      <span className="tag tag-red">Fainted</span>
                    ) : isActive ? (
                      <span className="tag tag-green">Deployed</span>
                    ) : (
                      <span className="tag">Resting</span>
                    )}
                  </div>
                </div>

                {/* HP / MP Bars */}
                <div className="pet-vitals-row">
                  <div className="pet-bar-col">
                    <div className="pet-bar-label">
                      <span>HP</span>
                      <span className="tabular-nums">{pet.hp} / {pet.maxHp}</span>
                    </div>
                    <SegmentedBar
                      pct={Math.round((pet.hp / Math.max(1, pet.maxHp)) * 100)}
                      maxValue={pet.maxHp}
                      kind="hp"
                      fillKind="hp"
                      trackStyle={{ height: 8 }}
                    />
                  </div>
                  <div className="pet-bar-col">
                    <div className="pet-bar-label">
                      <span>MP</span>
                      <span className="tabular-nums">{pet.mp} / {pet.maxMp}</span>
                    </div>
                    <SegmentedBar
                      pct={Math.round((pet.mp / Math.max(1, pet.maxMp)) * 100)}
                      maxValue={pet.maxMp}
                      kind="mp"
                      fillKind="mp"
                      trackStyle={{ height: 8 }}
                    />
                  </div>
                </div>

                {/* Combat Stat Pills */}
                <div className="pet-stat-strip tabular-nums">
                  <span>AC {pet.ac}</span>
                  <span>DR {pet.dr}</span>
                  <span>Move {pet.speedSpaces} Sp</span>
                  <span>Range {pet.rangeSpaces} Sp</span>
                  <span>Atk +{pet.attackBonus} ({pet.damageDice})</span>
                </div>

                {/* XP & Intimacy Progress */}
                <div className="pet-progress-grid">
                  <div>
                    <div className="pet-bar-label">
                      <span>XP (Lv {pet.level}{pet.level >= ch.level ? ' • Max' : ''})</span>
                      <span className="tabular-nums">{pet.xp}/{pet.xpToNext}</span>
                    </div>
                    <div className="pet-mini-bar">
                      <div className="pet-mini-bar-fill xp" style={{ width: `${xpPct}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="pet-bar-label">
                      <span>Intimacy Lv {pet.intimacyLevel}/10</span>
                      <span className="tabular-nums">{pet.intimacyLevel >= 10 ? 'MAX' : `${pet.intimacyXp}/${pet.intimacyXpToNext}`}</span>
                    </div>
                    <div className="pet-mini-bar">
                      <div className="pet-mini-bar-fill intimacy" style={{ width: `${intPct}%` }} />
                    </div>
                  </div>
                </div>

                {/* Spells */}
                {(pet.spells || []).length > 0 && (
                  <div className="pet-spell-row">
                    {pet.spells.map((sp) => (
                      <span key={sp.id} className="tag" title={sp.explanation} style={{ fontSize: '0.7rem' }}>
                        <SparklesIcon size={11} />
                        <span>{sp.name} ({sp.mpCost} MP)</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Actions */}
                <div className="pet-actions-row">
                  <button
                    type="button"
                    className={`btn btn-xs readonly-allow ${isActive ? 'btn-outline' : 'btn-gold'}`}
                    disabled={isBusy || isInCombat}
                    onClick={() => runPetAction(pet.id, { subAction: 'set_active', active: !isActive })}
                  >
                    {isActive ? 'Rest Pet' : 'Set Active'}
                  </button>

                  {treats.length > 0 && (
                    <div className="pet-feed-group">
                      <select
                        className="readonly-allow"
                        value={chosenTreatId}
                        disabled={isBusy || isInCombat}
                        onChange={(e) => setSelectedTreatByPet((prev) => ({ ...prev, [pet.id]: e.target.value }))}
                        style={{ fontSize: '0.74rem', padding: '4px 6px' }}
                      >
                        {treats.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} (×{t.qty}) +{t.treatIntimacyXp || 35} Int
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-xs btn-outline readonly-allow"
                        disabled={isBusy || isInCombat || !chosenTreatId}
                        onClick={() => runPetAction(pet.id, { subAction: 'feed_treat', itemId: chosenTreatId })}
                      >
                        <TreatIcon size={12} />
                        <span>Feed</span>
                      </button>
                    </div>
                  )}

                  {!isInCombat && (pet.fainted || pet.hp < pet.maxHp) && potions.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-xs btn-outline readonly-allow"
                      disabled={isBusy}
                      onClick={() => runPetAction(pet.id, { subAction: 'use_potion_on_pet', itemId: potions[0].id })}
                    >
                      <HeartPlusIcon size={12} />
                      <span>{pet.fainted ? 'Revive Potion' : 'Heal Potion'}</span>
                    </button>
                  )}

                  {evoCheck.eligible && evoCheck.nextStage ? (
                    <button
                      type="button"
                      className="btn btn-xs btn-gold rpg-callout-pulse-gold readonly-allow"
                      disabled={isBusy}
                      onClick={() => runPetAction(pet.id, { subAction: 'evolve' })}
                    >
                      <SparklesIcon size={12} />
                      <span>Evolve → {evoCheck.nextStage.stageTitle}</span>
                    </button>
                  ) : evoCheck.nextStage ? (
                    <span className="muted" style={{ fontSize: '0.68rem', alignSelf: 'center' }}>
                      Next: {evoCheck.nextStage.stageTitle} (Lv {evoCheck.nextStage.minLevel} + Int {evoCheck.nextStage.minIntimacy})
                    </span>
                  ) : (
                    <span className="tag tag-gold" style={{ fontSize: '0.68rem' }}>Max Evolution</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
