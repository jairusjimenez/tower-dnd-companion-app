import React, { useState } from 'react';
import {
  DEFAULT_FAMILIAR_CATALOG,
  DEFAULT_PET_CATALOG,
  DEFAULT_TREAT_CATALOG,
  SPELL_ELEMENTS,
  type SpellElement,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { PawIcon, SparkSummonIcon, TreatIcon } from '../Icons';

type CompanionsSubTab = 'pets' | 'familiars' | 'treats';

export function DmCompanionsTab() {
  const { state, sendAction, pushLocalToast } = useVtt();
  const [subTab, setSubTab] = useState<CompanionsSubTab>('pets');

  const characters = Object.values(state?.characters || {});
  const petCatalog = state?.petCatalog && state.petCatalog.length > 0 ? state.petCatalog : DEFAULT_PET_CATALOG;
  const familiarCatalog =
    state?.familiarCatalog && state.familiarCatalog.length > 0 ? state.familiarCatalog : DEFAULT_FAMILIAR_CATALOG;

  // Grant Pet state
  const [grantPetCharId, setGrantPetCharId] = useState(characters[0]?.id || '');
  const [grantPetTplId, setGrantPetTplId] = useState(petCatalog[0]?.id || '');
  const [grantPetName, setGrantPetName] = useState('');
  const [grantPetLevel, setGrantPetLevel] = useState(1);

  // Grant Treat state
  const [grantTreatCharId, setGrantTreatCharId] = useState(characters[0]?.id || '');
  const [grantTreatId, setGrantTreatId] = useState(DEFAULT_TREAT_CATALOG[0]?.id || '');
  const [grantTreatQty, setGrantTreatQty] = useState(3);

  // Custom Familiar Forge state
  const [famName, setFamName] = useState('');
  const [famElement, setFamElement] = useState<SpellElement>('Fire');
  const [famFaction, setFamFaction] = useState<'ally' | 'enemy'>('enemy');
  const [famHp, setFamHp] = useState(18);
  const [famAc, setFamAc] = useState(13);
  const [famDr, setFamDr] = useState(1);
  const [famRange, setFamRange] = useState(2);
  const [famDice, setFamDice] = useState('1d6+2');
  const [famDuration, setFamDuration] = useState(4);

  const effectivePetCharId = grantPetCharId || characters[0]?.id || '';
  const effectiveTreatCharId = grantTreatCharId || characters[0]?.id || '';

  const handleGrantPet = async () => {
    if (!effectivePetCharId || !grantPetTplId) return;
    const res = await sendAction<{ ok?: boolean; error?: string }>('pet_action', {
      subAction: 'dm_grant_pet',
      characterId: effectivePetCharId,
      templateId: grantPetTplId,
      level: grantPetLevel,
      ...(grantPetName.trim() ? { name: grantPetName.trim() } : {}),
    });
    if (res?.ok) {
      setGrantPetName('');
      pushLocalToast({ title: 'PET GRANTED', message: 'Pet companion bonded to Adventurer!', category: 'loot' });
    } else if (res?.error) {
      pushLocalToast({ title: 'GRANT PET FAILED', message: String(res.error), category: 'warning' });
    }
  };

  const handleGrantTreat = async () => {
    if (!effectiveTreatCharId || !grantTreatId) return;
    const res = await sendAction<{ ok?: boolean; error?: string }>('pet_action', {
      subAction: 'dm_grant_treat',
      characterId: effectiveTreatCharId,
      treatId: grantTreatId,
      qty: grantTreatQty,
    });
    if (res?.ok) {
      pushLocalToast({ title: 'TREATS GRANTED', message: `Granted ${grantTreatQty}× Treat to Adventurer!`, category: 'loot' });
    } else if (res?.error) {
      pushLocalToast({ title: 'GRANT TREAT FAILED', message: String(res.error), category: 'warning' });
    }
  };

  const handleSaveFamiliar = async () => {
    if (!famName.trim()) {
      pushLocalToast({ title: 'NAME REQUIRED', message: 'Enter a Familiar name first.', category: 'warning' });
      return;
    }
    const res = await sendAction<{ ok?: boolean; error?: string }>('pet_action', {
      subAction: 'dm_save_familiar_template',
      template: {
        name: famName.trim(),
        element: famElement,
        defaultFaction: famFaction,
        baseHp: famHp,
        baseAc: famAc,
        baseDr: famDr,
        rangeSpaces: famRange,
        damageDice: famDice.trim() || '1d6+1',
        damageType: famElement,
        defaultDurationRounds: famDuration,
      },
    });
    if (res?.ok) {
      setFamName('');
      pushLocalToast({ title: 'FAMILIAR SAVED', message: 'Custom Familiar added to Shared Catalog.', category: 'loot' });
    } else if (res?.error) {
      pushLocalToast({ title: 'SAVE FAILED', message: String(res.error), category: 'warning' });
    }
  };

  return (
    <div className="dm-tab-content stack-form" style={{ paddingBottom: 'calc(104px + env(safe-area-inset-bottom, 0px))' }}>
      <div className="panel-header">
        <div>
          <h2 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <PawIcon size={18} />
            <span>Companions Forge — Pets, Familiars &amp; Treats</span>
          </h2>
          <p className="muted small" style={{ margin: '2px 0 0' }}>
            Grant permanent Pets &amp; Treats to Adventurers, inspect party bonds, and manage the Shared Familiar Catalog.
          </p>
        </div>
      </div>

      {/* 3-tab mobile-first segmented bar */}
      <div className="rpg-spell-tabs" role="tablist" aria-label="Companions Forge Sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'pets'}
          className={`rpg-spell-tab-btn ${subTab === 'pets' ? 'active' : ''}`}
          onClick={() => setSubTab('pets')}
        >
          <PawIcon size={13} /> Pets ({petCatalog.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'familiars'}
          className={`rpg-spell-tab-btn ${subTab === 'familiars' ? 'active' : ''}`}
          onClick={() => setSubTab('familiars')}
        >
          <SparkSummonIcon size={13} /> Familiars ({familiarCatalog.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'treats'}
          className={`rpg-spell-tab-btn ${subTab === 'treats' ? 'active' : ''}`}
          onClick={() => setSubTab('treats')}
        >
          <TreatIcon size={13} /> Treats ({DEFAULT_TREAT_CATALOG.length})
        </button>
      </div>

      {subTab === 'pets' && (
        <div className="stack-form" style={{ gap: 14 }}>
          <section className="panel">
            <h3 style={{ margin: '0 0 10px' }}>Grant Pet to Adventurer</h3>
            {characters.length === 0 ? (
              <p className="muted small">Invite or create an Adventurer first.</p>
            ) : (
              <div className="form-grid-2">
                <label>
                  <span className="small muted">Adventurer</span>
                  <select value={effectivePetCharId} onChange={(e) => setGrantPetCharId(e.target.value)}>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (Lv {c.level} • {(c.pets || []).length} Pets)
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="small muted">Pet Species</span>
                  <select value={grantPetTplId} onChange={(e) => setGrantPetTplId(e.target.value)}>
                    {petCatalog.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.speciesName} ({tpl.element} • HP {tpl.baseHp}, AC {tpl.baseAc})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="small muted">Custom Name (optional)</span>
                  <input
                    type="text"
                    value={grantPetName}
                    placeholder="e.g., Cinder"
                    onChange={(e) => setGrantPetName(e.target.value)}
                  />
                </label>
                <label>
                  <span className="small muted">Starting Level (clamped to owner Lv)</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={grantPetLevel}
                    onChange={(e) => setGrantPetLevel(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                <div style={{ gridColumn: '1 / -1' }}>
                  <button type="button" className="btn btn-gold" onClick={handleGrantPet}>
                    <PawIcon size={14} /> Grant Pet to Adventurer
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="panel">
            <h3 style={{ margin: '0 0 10px' }}>Party Bonded Pets</h3>
            <div className="list-stack">
              {characters.map((c) => (
                <div key={c.id} className="item-card">
                  <div className="item-card-top">
                    <strong>{c.name} (Lv {c.level})</strong>
                    <span className="tag tag-green">{(c.pets || []).length} Owned • {(c.activePetIds || []).length} Active</span>
                  </div>
                  {(c.pets || []).length === 0 ? (
                    <div className="muted small">No pets yet.</div>
                  ) : (
                    <div className="list-stack mt-xs">
                      {(c.pets || []).map((p) => (
                        <div key={p.id} className="small" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                          <span>
                            <strong>{p.name}</strong> ({p.speciesName} • Lv {p.level} • Int {p.intimacyLevel}/10 • Stage {p.evolutionStage})
                          </span>
                          <span className="tabular-nums muted">
                            HP {p.hp}/{p.maxHp} • MP {p.mp}/{p.maxMp} • AC {p.ac} • DR {p.dr} {p.fainted ? '• FAINTED' : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'familiars' && (
        <div className="stack-form" style={{ gap: 14 }}>
          <section className="panel">
            <h3 style={{ margin: '0 0 10px' }}>Create Custom Familiar Template</h3>
            <div className="form-grid-2">
              <label>
                <span className="small muted">Familiar Name</span>
                <input type="text" value={famName} placeholder="e.g., Abyssal Crow" onChange={(e) => setFamName(e.target.value)} />
              </label>
              <label>
                <span className="small muted">Element</span>
                <select value={famElement} onChange={(e) => setFamElement(e.target.value as SpellElement)}>
                  {SPELL_ELEMENTS.map((el) => <option key={el} value={el}>{el}</option>)}
                </select>
              </label>
              <label>
                <span className="small muted">Default Faction</span>
                <select value={famFaction} onChange={(e) => setFamFaction(e.target.value as 'ally' | 'enemy')}>
                  <option value="ally">Ally (Player Summon)</option>
                  <option value="enemy">Enemy (Monster Summon)</option>
                </select>
              </label>
              <label>
                <span className="small muted">Damage Dice</span>
                <input type="text" value={famDice} onChange={(e) => setFamDice(e.target.value)} />
              </label>
              <label>
                <span className="small muted">Base HP / AC / DR</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input type="number" min={5} value={famHp} onChange={(e) => setFamHp(Number(e.target.value) || 12)} />
                  <input type="number" min={8} value={famAc} onChange={(e) => setFamAc(Number(e.target.value) || 12)} />
                  <input type="number" min={0} value={famDr} onChange={(e) => setFamDr(Number(e.target.value) || 0)} />
                </div>
              </label>
              <label>
                <span className="small muted">Range / Duration (Rounds)</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input type="number" min={1} max={8} value={famRange} onChange={(e) => setFamRange(Number(e.target.value) || 1)} />
                  <input type="number" min={1} max={10} value={famDuration} onChange={(e) => setFamDuration(Number(e.target.value) || 4)} />
                </div>
              </label>
              <div style={{ gridColumn: '1 / -1' }}>
                <button type="button" className="btn btn-gold" onClick={handleSaveFamiliar}>
                  <SparkSummonIcon size={14} /> Save to Familiar Catalog
                </button>
              </div>
            </div>
          </section>

          <section className="panel">
            <h3 style={{ margin: '0 0 10px' }}>Shared Familiar Catalog ({familiarCatalog.length})</h3>
            <div className="list-stack">
              {familiarCatalog.map((f) => (
                <div key={f.id} className="item-card">
                  <div className="item-card-top">
                    <strong>{f.name}</strong>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <span className={`tag ${f.defaultFaction === 'ally' ? 'tag-cyan' : 'tag-purple'}`}>{f.defaultFaction}</span>
                      <span className="tag">{f.element}</span>
                    </div>
                  </div>
                  <div className="small muted tabular-nums">
                    HP {f.baseHp} • AC {f.baseAc} • DR {f.baseDr} • Move {f.speedSpaces} Sp • Range {f.rangeSpaces} Sp • {f.damageDice} • {f.defaultDurationRounds}r
                  </div>
                  <div className="small muted">{f.description}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'treats' && (
        <div className="stack-form" style={{ gap: 14 }}>
          <section className="panel">
            <h3 style={{ margin: '0 0 10px' }}>Grant Treats to Adventurer</h3>
            {characters.length === 0 ? (
              <p className="muted small">Invite or create an Adventurer first.</p>
            ) : (
              <div className="form-grid-2">
                <label>
                  <span className="small muted">Adventurer</span>
                  <select value={effectiveTreatCharId} onChange={(e) => setGrantTreatCharId(e.target.value)}>
                    {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className="small muted">Treat Tier</span>
                  <select value={grantTreatId} onChange={(e) => setGrantTreatId(e.target.value)}>
                    {DEFAULT_TREAT_CATALOG.map((t) => (
                      <option key={t.id} value={t.id}>
                        [{t.tier}] {t.name} (+{t.treatIntimacyXp} Int, +{t.treatTameBonus} Tame)
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="small muted">Quantity</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={grantTreatQty}
                    onChange={(e) => setGrantTreatQty(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <button type="button" className="btn btn-gold" onClick={handleGrantTreat}>
                    <TreatIcon size={14} /> Grant Treats
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="panel">
            <h3 style={{ margin: '0 0 10px' }}>Companion Treat Tiers</h3>
            <div className="list-stack">
              {DEFAULT_TREAT_CATALOG.map((t) => (
                <div key={t.id} className="item-card">
                  <div className="item-card-top">
                    <strong>{t.name}</strong>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <span className="tag tag-gold">{t.tier}</span>
                      <span className="tag tag-green">{t.priceGold}g</span>
                    </div>
                  </div>
                  <div className="small muted tabular-nums">
                    +{t.treatIntimacyXp} Intimacy XP • +{t.treatTameBonus} In-Combat Tame Bonus • +{t.treatHealHp} Pet HP
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
