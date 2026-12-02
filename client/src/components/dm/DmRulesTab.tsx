import React, { useEffect, useMemo, useState } from 'react';
import {
  RULESET_PRESETS,
  TOWER_LAWS,
  TOWER_LAW_META,
  generateRandomDeityTemplate,
  getFavorTier,
  type Deity,
  type MechanicsStatDef,
  type StatMilestone,
  type TowerLawId,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';

type RulesViewTab = 'rules' | 'deities' | 'forge';
type RulesSection = 'formulas' | 'stats' | 'milestones';
type ForgeMode = 'forge' | 'gdoc';
type DeityDrawerKind = 'whisper' | 'favor' | 'edict';

const WHISPER_PROMPTS = [
  'The Constellation smiles upon your resolve.',
  'Show me a battle worthy of my gaze!',
  'Your blade wavers—stand firm, Adventurer.',
];

export function DmRulesTab() {
  const { state, sendAction, pushLocalToast, setUnsavedDraft } = useVtt();
  const mech = state?.mechanics;

  const [viewTab, setViewTab] = useState<RulesViewTab>('rules');
  const [rulesSection, setRulesSection] = useState<RulesSection>('formulas');
  const [forgeMode, setForgeMode] = useState<ForgeMode>('forge');

  // Mechanics state
  const [presetName, setPresetName] = useState(mech?.presetName || '');
  const [combatMode, setCombatMode] = useState<'reactive' | 'turn_based'>(mech?.combatMode || 'reactive');
  const [statFormula, setStatFormula] = useState(mech?.statFormula || '');
  const [damageFormula, setDamageFormula] = useState(mech?.damageFormula || '');
  const [hitFormula, setHitFormula] = useState(mech?.hitFormula || '');
  const [critMult, setCritMult] = useState(mech?.critMultiplier || 2);
  const [critThreshold, setCritThreshold] = useState(mech?.critThreshold || 20);
  const [resourceName, setResourceName] = useState(mech?.resourceName || 'Mana (MP)');
  const [reactionRule, setReactionRule] = useState(mech?.reactionRule || '');
  const [distanceUnit, setDistanceUnit] = useState(mech?.distanceUnit || 'Spaces (5ft)');
  const [showExactHp, setShowExactHp] = useState(mech?.showExactMonsterHpToPlayers !== false);
  const [statsList, setStatsList] = useState<MechanicsStatDef[]>(mech?.stats || []);
  const [milestones, setMilestones] = useState<StatMilestone[]>(mech?.statMilestones || []);
  const [dirty, setDirty] = useState(false);

  // Deities list filter & inline drawer state
  const [deitySearch, setDeitySearch] = useState('');
  const [domainFilter, setDomainFilter] = useState<string>('All');
  const [openDrawer, setOpenDrawer] = useState<{ deityId: string; kind: DeityDrawerKind } | null>(null);
  const [targetCharId, setTargetCharId] = useState<string>('all');
  const [whisperText, setWhisperText] = useState('');
  const [whisperFavor, setWhisperFavor] = useState(1);
  const [whisperGold, setWhisperGold] = useState(0);
  const [wrathTarget, setWrathTarget] = useState<string>('');
  const [wrathEffect, setWrathEffect] = useState<'weaken' | 'armor_break' | 'burn'>('weaken');

  // Deity Forge & Google Docs Import state
  const [editingDeityId, setEditingDeityId] = useState<string | null>(null);
  const [dName, setDName] = useState('');
  const [dTitle, setDTitle] = useState('');
  const [dDomain, setDDomain] = useState('Fate & Power');
  const [dAlignment, setDAlignment] = useState('Neutral');
  const [dIcon, setDIcon] = useState('✨');
  const [dBlessingName, setDBlessingName] = useState('');
  const [dBoonFormula, setDBoonFormula] = useState('+8 Divine Damage');
  const [dFavorCost, setDFavorCost] = useState(1);
  const [dRangeSpaces, setDRangeSpaces] = useState(6);
  const [dTenets, setDTenets] = useState('');
  const [dBlessingDesc, setDBlessingDesc] = useState('');
  const [dCurseName, setDCurseName] = useState('');
  const [dCurseEffect, setDCurseEffect] = useState('');

  const [gdocUrl, setGdocUrl] = useState('');
  const [gdocText, setGdocText] = useState('');

  useEffect(() => {
    if (!mech || dirty) return;
    setPresetName(mech.presetName || '');
    setCombatMode(mech.combatMode || 'reactive');
    setStatFormula(mech.statFormula || '');
    setDamageFormula(mech.damageFormula || '');
    setHitFormula(mech.hitFormula || '');
    setCritMult(mech.critMultiplier || 2);
    setCritThreshold(mech.critThreshold || 20);
    setResourceName(mech.resourceName || 'Mana (MP)');
    setReactionRule(mech.reactionRule || '');
    setDistanceUnit(mech.distanceUnit || 'Spaces (5ft)');
    setShowExactHp(mech.showExactMonsterHpToPlayers !== false);
    setStatsList(mech.stats || []);
    setMilestones(mech.statMilestones || []);
  }, [dirty, mech, state?.version]);

  useEffect(() => {
    const hasDraft = dirty || Boolean(dName.trim() || dTitle.trim() || dBlessingName.trim() || gdocText.trim());
    setUnsavedDraft('dm-rules', hasDraft);
    return () => setUnsavedDraft('dm-rules', false);
  }, [dirty, dName, dTitle, dBlessingName, gdocText, setUnsavedDraft]);

  const deities = state?.deities || [];
  const characters = Object.values(state?.characters || {});
  const livingMonsters = (state?.monsters || []).filter((m) => Number(m.hp || 0) > 0);
  const activeLaws: TowerLawId[] = mech?.activeLaws || [];
  const unlockFloor1 = Boolean(mech?.unlockDeitiesOnFloor1);
  const activeEdict = mech?.activeDivineEdict || null;

  const domainOptions = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const d of deities) {
      const first = String(d.domain || '').split(/[&,]/)[0]?.trim();
      if (first) set.add(first);
    }
    return Array.from(set);
  }, [deities]);

  const filteredDeities = useMemo(() => {
    const q = deitySearch.trim().toLowerCase();
    return deities.filter((d) => {
      if (domainFilter !== 'All' && !String(d.domain || '').toLowerCase().includes(domainFilter.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      return `${d.name} ${d.title} ${d.domain} ${d.blessingName} ${d.tenets}`.toLowerCase().includes(q);
    });
  }, [deities, deitySearch, domainFilter]);

  if (!state) return null;

  const groupedMilestones = new Map<string, StatMilestone[]>();
  for (const ms of milestones) {
    const k = ms.statKey || 'OTHER';
    const arr = groupedMilestones.get(k) || [];
    arr.push(ms);
    groupedMilestones.set(k, arr);
  }

  const handleToggleLaw = async (lawId: TowerLawId) => {
    const nextLaws = activeLaws.includes(lawId)
      ? activeLaws.filter((id) => id !== lawId)
      : [...activeLaws, lawId];
    await sendAction('update_mechanics', { activeLaws: nextLaws });
  };

  const handleToggleUnlockFloor1 = async () => {
    await sendAction('update_mechanics', { unlockDeitiesOnFloor1: !unlockFloor1 });
  };

  const handleApplyPreset = (preset: (typeof RULESET_PRESETS)[number]) => {
    setDirty(true);
    setPresetName(preset.presetName);
    setCombatMode(preset.combatMode);
    setStatFormula(preset.statFormula);
    setHitFormula(preset.hitFormula);
    setDamageFormula(preset.damageFormula);
    setCritMult(preset.critMultiplier);
    setCritThreshold(preset.critThreshold);
    setResourceName(preset.resourceName);
    setShowExactHp(preset.showExactMonsterHpToPlayers);
    setReactionRule(preset.reactionRule);
    setDistanceUnit(preset.distanceUnit);
    pushLocalToast({
      title: 'PRESET LOADED',
      message: `Loaded "${preset.label}" — tap Save & Sync Mechanics to apply.`,
      category: 'info',
    });
  };

  const handleSaveMechanics = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const res = await sendAction('update_mechanics', {
      presetName: presetName.trim(),
      combatMode,
      statFormula: statFormula.trim(),
      damageFormula: damageFormula.trim(),
      hitFormula: hitFormula.trim(),
      critMultiplier: critMult,
      critThreshold,
      resourceName: resourceName.trim(),
      reactionRule: reactionRule.trim(),
      distanceUnit: distanceUnit.trim(),
      showExactMonsterHpToPlayers: showExactHp,
      stats: statsList,
      statMilestones: milestones,
    });
    if (res) setDirty(false);
  };

  const resetForgeForm = () => {
    setEditingDeityId(null);
    setDName('');
    setDTitle('');
    setDDomain('Fate & Power');
    setDAlignment('Neutral');
    setDIcon('✨');
    setDBlessingName('');
    setDBoonFormula('+8 Divine Damage');
    setDFavorCost(1);
    setDRangeSpaces(6);
    setDTenets('');
    setDBlessingDesc('');
    setDCurseName('');
    setDCurseEffect('');
  };

  const loadDeityIntoForge = (d: Deity) => {
    setEditingDeityId(d.id);
    setDName(d.name || '');
    setDTitle(d.title || '');
    setDDomain(d.domain || 'Fate & Power');
    setDAlignment(d.alignment || 'Neutral');
    setDIcon(d.icon || '✨');
    setDBlessingName(d.blessingName || '');
    setDBoonFormula(d.boonFormula || '+8 Divine Damage');
    setDFavorCost(Number(d.favorCost || 1));
    setDRangeSpaces(Number(d.miracleRangeSpaces || 6));
    setDTenets(d.tenets || '');
    setDBlessingDesc(d.blessingDescription || '');
    setDCurseName(d.curseName || '');
    setDCurseEffect(d.curseEffect || '');
    setForgeMode('forge');
    setViewTab('forge');
  };

  const handleAutoGenDeity = () => {
    const tpl = generateRandomDeityTemplate();
    setDName(tpl.name);
    setDTitle(tpl.title);
    setDDomain(tpl.domain);
    setDAlignment(tpl.alignment);
    setDIcon(tpl.icon);
    setDBlessingName(tpl.blessingName);
    setDBoonFormula(tpl.boonFormula);
    setDFavorCost(tpl.favorCost);
    setDRangeSpaces(tpl.miracleRangeSpaces);
    setDTenets(tpl.tenets);
    setDBlessingDesc(tpl.blessingDescription);
    setDCurseName(tpl.curseName);
    setDCurseEffect(tpl.curseEffect);
  };

  const handleSaveDeity = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!dName.trim()) return;
    const deityPayload = {
      name: dName.trim(),
      title: dTitle.trim() || 'Tower Constellation',
      domain: dDomain.trim() || 'Fate & Power',
      alignment: dAlignment.trim() || 'Neutral',
      icon: dIcon.trim() || '✨',
      blessingName: dBlessingName.trim() || 'Patron Blessing',
      boonFormula: dBoonFormula.trim() || '+8 Divine Damage',
      favorCost: Math.max(1, Number(dFavorCost || 1)),
      miracleRangeSpaces: Math.max(1, Number(dRangeSpaces || 6)),
      tenets: dTenets.trim(),
      blessingDescription: dBlessingDesc.trim() || 'Grants divine aid to faithful Adventurers.',
      curseName: dCurseName.trim() || undefined,
      curseEffect: dCurseEffect.trim() || undefined,
    };

    if (editingDeityId) {
      const res = await sendAction<{ ok?: boolean }>('deity_action', {
        subAction: 'update_deity',
        deityId: editingDeityId,
        deity: deityPayload,
      });
      if (res?.ok) {
        pushLocalToast({ title: 'CONSTELLATION UPDATED', message: `Saved changes to ${deityPayload.name}.`, category: 'loot' });
        resetForgeForm();
        setViewTab('deities');
      }
    } else {
      const res = await sendAction<{ ok?: boolean }>('deity_action', {
        subAction: 'add_deity',
        deity: deityPayload,
      });
      if (res?.ok) {
        pushLocalToast({ title: 'CONSTELLATION MANIFESTED', message: `${deityPayload.name} joined the Pantheon!`, category: 'loot' });
        resetForgeForm();
        setViewTab('deities');
      }
    }
  };

  const handleImportGoogleDoc = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const res = await sendAction<{ ok?: boolean }>('deity_action', {
      subAction: 'import_google_doc',
      docUrl: gdocUrl.trim(),
      rawText: gdocText.trim(),
    });
    if (res?.ok) {
      setGdocText('');
      setViewTab('deities');
    }
  };

  return (
    <div className="dm-monsters-shell">
      <div className="rpg-spell-tabs dm-monsters-mobile-tabs" role="tablist" aria-label="Rules and Deities Views" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'rules'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'rules' ? 'active' : ''}`}
          onClick={() => setViewTab('rules')}
        >
          Rules &amp; Laws
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'deities'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'deities' ? 'active' : ''}`}
          onClick={() => setViewTab('deities')}
        >
          Deities ({deities.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === 'forge'}
          className={`rpg-spell-tab-btn readonly-allow ${viewTab === 'forge' ? 'active' : ''}`}
          onClick={() => setViewTab('forge')}
        >
          {editingDeityId ? '✏️ Edit Deity' : 'Create Deity'}
        </button>
      </div>

      <div className="dm-monsters-layout">
        {/* === LEFT COLUMN: RULES & LAWS + DEITIES PANTHEON === */}
        <div className={`dm-monsters-col ${viewTab === 'forge' ? 'is-mobile-hidden' : ''}`}>
          {/* PANEL 1: RULES & TOWER LAWS */}
          <div className={`panel ${viewTab !== 'rules' ? 'is-mobile-hidden' : ''}`}>
            <div className="panel-header">
              <h3>Rules &amp; Tower Laws</h3>
              {dirty && <span className="tag tag-gold">Unsaved Edits</span>}
            </div>

            {/* 1-Tap Presets */}
            <div className="mb-sm">
              <div className="small muted mb-xs">1-Tap Ruleset Presets</div>
              <div className="dm-archetype-row">
                {RULESET_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`chip-btn ${presetName === p.presetName ? 'active' : ''}`}
                    onClick={() => handleApplyPreset(p)}
                    title={p.summary}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Active Tower Laws */}
            <div className="mb-sm">
              <div className="panel-subheader">
                <span>Active Tower Laws (Live Server Modifiers)</span>
                <span className="tag tag-purple">{activeLaws.length} Active</span>
              </div>
              <div className="dm-law-grid mt-xs">
                {TOWER_LAWS.map((lawId) => {
                  const meta = TOWER_LAW_META[lawId];
                  const isActive = activeLaws.includes(lawId);
                  return (
                    <button
                      key={lawId}
                      type="button"
                      className={`dm-law-chip ${isActive ? 'active' : ''}`}
                      onClick={() => handleToggleLaw(lawId)}
                    >
                      <strong>{meta.icon} {meta.label}</strong>
                      <small>{meta.summary}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeEdict && (
              <div className="dm-edict-banner mb-sm">
                <div>
                  <strong>⚡ Active Edict ({activeEdict.deityName}):</strong> {activeEdict.summary}
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  onClick={() => sendAction('deity_action', { subAction: 'set_divine_edict', clear: true })}
                >
                  Clear Edict
                </button>
              </div>
            )}

            <label className="checkbox-row mb-sm">
              <input type="checkbox" checked={unlockFloor1} onChange={handleToggleUnlockFloor1} />
              <span>Unlock Patron Deities on Floor 1 (allow immediate Pledge &amp; Miracles)</span>
            </label>

            {/* Rules Sub-Tabs */}
            <div className="dm-forge-section-tabs" role="tablist" aria-label="Rules Builder Sections">
              <button
                type="button"
                role="tab"
                aria-selected={rulesSection === 'formulas'}
                className={`dm-forge-section-btn ${rulesSection === 'formulas' ? 'active' : ''}`}
                onClick={() => setRulesSection('formulas')}
              >
                Formulas
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rulesSection === 'stats'}
                className={`dm-forge-section-btn ${rulesSection === 'stats' ? 'active' : ''}`}
                onClick={() => setRulesSection('stats')}
              >
                Stats ({statsList.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rulesSection === 'milestones'}
                className={`dm-forge-section-btn ${rulesSection === 'milestones' ? 'active' : ''}`}
                onClick={() => setRulesSection('milestones')}
              >
                Milestones ({milestones.length})
              </button>
            </div>

            <form id="dm-mechanics-form" className="stack-form" onChange={() => setDirty(true)} onSubmit={handleSaveMechanics}>
              {rulesSection === 'formulas' && (
                <div className="stack-form">
                  <div className="grid-2">
                    <label>
                      <span>Ruleset Name</span>
                      <input type="text" value={presetName} onChange={(e) => setPresetName(e.target.value)} />
                    </label>
                    <label>
                      <span>Combat Flow Mode</span>
                      <select value={combatMode} onChange={(e) => setCombatMode(e.target.value === 'turn_based' ? 'turn_based' : 'reactive')}>
                        <option value="reactive">Reactive Counter-Combat</option>
                        <option value="turn_based">Turn-Based Initiative</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid-2">
                    <label>
                      <span>Stat Modifier Formula</span>
                      <input type="text" value={statFormula} onChange={(e) => setStatFormula(e.target.value)} />
                    </label>
                    <label>
                      <span>Damage Formula</span>
                      <input type="text" value={damageFormula} onChange={(e) => setDamageFormula(e.target.value)} />
                    </label>
                  </div>
                  <div className="grid-2">
                    <label>
                      <span>Hit Check Formula</span>
                      <input type="text" value={hitFormula} onChange={(e) => setHitFormula(e.target.value)} />
                    </label>
                    <label>
                      <span>Resource Name</span>
                      <input type="text" value={resourceName} onChange={(e) => setResourceName(e.target.value)} />
                    </label>
                  </div>
                  <div className="grid-2">
                    <label>
                      <span>Crit Multiplier</span>
                      <input type="number" step="0.5" min={1} value={critMult} onChange={(e) => setCritMult(Number(e.target.value || 1))} />
                    </label>
                    <label>
                      <span>Crit Threshold (d20 ≥)</span>
                      <input type="number" min={2} max={20} value={critThreshold} onChange={(e) => setCritThreshold(Number(e.target.value || 20))} />
                    </label>
                  </div>
                  <div className="grid-2">
                    <label>
                      <span>Reaction Rule</span>
                      <input type="text" value={reactionRule} onChange={(e) => setReactionRule(e.target.value)} />
                    </label>
                    <label>
                      <span>Distance Unit</span>
                      <input type="text" value={distanceUnit} onChange={(e) => setDistanceUnit(e.target.value)} />
                    </label>
                  </div>
                  <label className="checkbox-row">
                    <input type="checkbox" checked={showExactHp} onChange={(e) => setShowExactHp(e.target.checked)} />
                    <span>Show exact Monster HP numbers to Adventurers</span>
                  </label>
                </div>
              )}

              {rulesSection === 'stats' && (
                <div className="stack-form">
                  <div className="panel-subheader">
                    <span>Custom Stat Definitions</span>
                    <button
                      type="button"
                      id="btn-add-custom-stat"
                      className="btn btn-xs btn-cyan"
                      onClick={() => {
                        setDirty(true);
                        setStatsList((prev) => [...prev, { key: 'MANA', name: 'Custom Stat', defaultValue: 10 }]);
                      }}
                    >
                      + Add Stat
                    </button>
                  </div>
                  <div id="mech-stats-editor" className="list-stack" style={{ maxHeight: '360px', overflowY: 'auto' }}>
                    {statsList.map((s, idx) => (
                      <div key={`${s.key}-${idx}`} className="dm-bestiary-card">
                        <div className="dm-bestiary-head">
                          <div className="dm-bestiary-tags">
                            <span className="tag tag-cyan">{s.key || 'KEY'}</span>
                            <span className="tag tag-outline">Base {s.defaultValue}</span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-xs btn-danger-outline"
                            onClick={() => {
                              setDirty(true);
                              setStatsList((prev) => prev.filter((_, i) => i !== idx));
                            }}
                          >
                            Del
                          </button>
                        </div>
                        <div className="grid-2 mt-xs">
                          <label>
                            <span>Key</span>
                            <input
                              type="text"
                              value={s.key}
                              placeholder="KEY"
                              onChange={(e) =>
                                setStatsList((prev) => prev.map((it, i) => (i === idx ? { ...it, key: e.target.value.toUpperCase() } : it)))
                              }
                            />
                          </label>
                          <label>
                            <span>Base Value</span>
                            <input
                              type="number"
                              value={s.defaultValue}
                              onChange={(e) =>
                                setStatsList((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, defaultValue: Number(e.target.value || 10) } : it)),
                                )
                              }
                            />
                          </label>
                        </div>
                        <label className="mt-xs">
                          <span>Full Name</span>
                          <input
                            type="text"
                            value={s.name}
                            placeholder="Full Name"
                            onChange={(e) =>
                              setStatsList((prev) => prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)))
                            }
                          />
                        </label>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {rulesSection === 'milestones' && (
                <div className="stack-form">
                  <div className="panel-subheader">
                    <span>Stat Milestone Awakenings</span>
                    <button
                      type="button"
                      className="btn btn-xs btn-cyan"
                      onClick={() => {
                        setDirty(true);
                        const defaultKey = statsList[0]?.key || 'STR';
                        setMilestones((prev) => [
                          ...prev,
                          {
                            id: `ms-${Date.now().toString(36)}`,
                            statKey: defaultKey,
                            threshold: 16,
                            abilityName: 'New Awakening',
                            bonusHp: 0,
                            bonusMp: 0,
                            bonusAc: 0,
                            bonusDr: 0,
                            description: 'Grants an awakened passive bonus.',
                          },
                        ]);
                      }}
                    >
                      + Add Milestone
                    </button>
                  </div>
                  <div id="mech-milestones-editor" className="list-stack" style={{ maxHeight: '380px', overflowY: 'auto' }}>
                    {Array.from(groupedMilestones.entries()).map(([statKey, list], gIdx) => {
                      const statObj = statsList.find((s) => s.key === statKey);
                      const statName = statObj ? `${statKey} — ${statObj.name}` : statKey;
                      const tiersSummary = list.map((m) => m.threshold).join(' / ');
                      return (
                        <details key={statKey} className="sub-details" open={gIdx === 0}>
                          <summary>
                            {statName} <span className="muted small">({tiersSummary})</span>
                          </summary>
                          <div className="list-stack mt-xs">
                            {list.map((ms) => (
                              <div key={ms.id} className="dm-bestiary-card">
                                <div className="dm-bestiary-head">
                                  <span className="tag tag-gold">{ms.statKey} ≥ {ms.threshold}</span>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-danger-outline"
                                    onClick={() => {
                                      setDirty(true);
                                      setMilestones((prev) => prev.filter((x) => x.id !== ms.id));
                                    }}
                                  >
                                    Del
                                  </button>
                                </div>
                                <div className="grid-2 mt-xs">
                                  <label>
                                    <span>Stat &amp; Threshold</span>
                                    <div className="btn-row" style={{ gap: '6px' }}>
                                      <select
                                        value={ms.statKey}
                                        onChange={(e) =>
                                          setMilestones((prev) => prev.map((x) => (x.id === ms.id ? { ...x, statKey: e.target.value } : x)))
                                        }
                                      >
                                        {statsList.map((st) => (
                                          <option key={st.key} value={st.key}>{st.key}</option>
                                        ))}
                                      </select>
                                      <input
                                        type="number"
                                        min={1}
                                        value={ms.threshold}
                                        style={{ width: '72px' }}
                                        onChange={(e) =>
                                          setMilestones((prev) =>
                                            prev.map((x) => (x.id === ms.id ? { ...x, threshold: Number(e.target.value || 16) } : x)),
                                          )
                                        }
                                      />
                                    </div>
                                  </label>
                                  <label>
                                    <span>Ability Name</span>
                                    <input
                                      type="text"
                                      value={ms.abilityName}
                                      onChange={(e) =>
                                        setMilestones((prev) =>
                                          prev.map((x) => (x.id === ms.id ? { ...x, abilityName: e.target.value } : x)),
                                        )
                                      }
                                    />
                                  </label>
                                </div>
                                <div className="dm-milestone-bonus-grid mt-xs">
                                  <label>
                                    <span>+HP</span>
                                    <input
                                      type="number"
                                      value={ms.bonusHp || 0}
                                      onChange={(e) =>
                                        setMilestones((prev) =>
                                          prev.map((x) => (x.id === ms.id ? { ...x, bonusHp: Number(e.target.value || 0) } : x)),
                                        )
                                      }
                                    />
                                  </label>
                                  <label>
                                    <span>+MP</span>
                                    <input
                                      type="number"
                                      value={ms.bonusMp || 0}
                                      onChange={(e) =>
                                        setMilestones((prev) =>
                                          prev.map((x) => (x.id === ms.id ? { ...x, bonusMp: Number(e.target.value || 0) } : x)),
                                        )
                                      }
                                    />
                                  </label>
                                  <label>
                                    <span>+AC</span>
                                    <input
                                      type="number"
                                      value={ms.bonusAc || 0}
                                      onChange={(e) =>
                                        setMilestones((prev) =>
                                          prev.map((x) => (x.id === ms.id ? { ...x, bonusAc: Number(e.target.value || 0) } : x)),
                                        )
                                      }
                                    />
                                  </label>
                                  <label>
                                    <span>+DR</span>
                                    <input
                                      type="number"
                                      value={ms.bonusDr || 0}
                                      onChange={(e) =>
                                        setMilestones((prev) =>
                                          prev.map((x) => (x.id === ms.id ? { ...x, bonusDr: Number(e.target.value || 0) } : x)),
                                        )
                                      }
                                    />
                                  </label>
                                </div>
                                <label className="mt-xs">
                                  <span>Effect Description</span>
                                  <input
                                    type="text"
                                    value={ms.description}
                                    onChange={(e) =>
                                      setMilestones((prev) =>
                                        prev.map((x) => (x.id === ms.id ? { ...x, description: e.target.value } : x)),
                                      )
                                    }
                                  />
                                </label>
                              </div>
                            ))}
                          </div>
                        </details>
                      );
                    })}
                  </div>
                </div>
              )}

              <button type="submit" className="btn btn-gold btn-lg mt-xs">
                Save &amp; Sync Mechanics to All Adventurers
              </button>
            </form>
          </div>

          {/* PANEL 2: DEITIES & CONSTELLATIONS */}
          <div className={`panel mt-sm ${viewTab !== 'deities' ? 'is-mobile-hidden' : ''}`}>
            <div className="panel-header">
              <h3>Constellations &amp; Deities ({deities.length})</h3>
            </div>

            <div className="dm-bestiary-toolbar">
              <input
                type="search"
                placeholder="Search deities, domains, blessings..."
                value={deitySearch}
                onChange={(e) => setDeitySearch(e.target.value)}
              />
              <div className="demo-chips">
                {domainOptions.map((dom) => (
                  <button
                    key={dom}
                    type="button"
                    className={`chip-btn ${domainFilter === dom ? 'active' : ''}`}
                    onClick={() => setDomainFilter(dom)}
                  >
                    {dom}
                  </button>
                ))}
              </div>
            </div>

            <div id="dm-deities-list" className="list-stack" style={{ maxHeight: '520px', overflowY: 'auto' }}>
              {filteredDeities.map((d) => {
                const followers = characters.filter((ch) => ch.patronDeityId === d.id);
                const isWhisperOpen = openDrawer?.deityId === d.id && openDrawer.kind === 'whisper';
                const isFavorOpen = openDrawer?.deityId === d.id && openDrawer.kind === 'favor';
                const isEdictOpen = openDrawer?.deityId === d.id && openDrawer.kind === 'edict';
                const isEdictActive = activeEdict?.deityId === d.id;

                return (
                  <div key={d.id} className="dm-bestiary-card">
                    <div className="dm-bestiary-head">
                      <div className="dm-bestiary-title">
                        <span style={{ fontSize: '1.5rem', lineHeight: 1 }}>{d.icon || '✨'}</span>
                        <div style={{ minWidth: 0 }}>
                          <strong>{d.name}</strong>
                          {d.title && <div className="small muted">{d.title}</div>}
                          <div className="dm-bestiary-tags">
                            <span className="tag tag-gold">{d.domain}</span>
                            <span className="tag tag-cyan">{d.alignment}</span>
                            {followers.length > 0 && (
                              <span className="tag tag-emerald">{followers.length} Follower{followers.length > 1 ? 's' : ''}</span>
                            )}
                            {isEdictActive && <span className="tag tag-purple">⚡ Active Edict</span>}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="dm-bestiary-vitals">
                      <span className="dm-loot-pill is-gold">⭐ {d.favorCost} Favor</span>
                      <span className="dm-loot-pill is-floor">🎯 {d.miracleRangeSpaces} Spaces</span>
                      <span className="dm-loot-pill is-trait">✨ {d.blessingName}: {d.boonFormula}</span>
                      {d.curseName && <span className="dm-loot-pill is-hit">☠️ {d.curseName}</span>}
                    </div>

                    {d.tenets && <div className="dm-loot-pill is-lore">📜 {d.tenets}</div>}
                    {d.blessingDescription && <div className="small muted">{d.blessingDescription}</div>}

                    {followers.length > 0 && (
                      <div className="dm-bestiary-tags">
                        {followers.map((fl) => {
                          const ft = getFavorTier(Number(fl.favor || 0));
                          return (
                            <span key={fl.id} className={`tag ${ft.badgeClass}`}>
                              {fl.name}: {ft.label} (⭐{fl.favor || 0})
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="dm-bestiary-actions">
                      <button
                        type="button"
                        className={`btn btn-xs ${isWhisperOpen ? 'btn-cyan' : 'btn-outline'}`}
                        onClick={() => setOpenDrawer(isWhisperOpen ? null : { deityId: d.id, kind: 'whisper' })}
                      >
                        💬 Whisper
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${isFavorOpen ? 'btn-gold' : 'btn-outline'}`}
                        onClick={() => setOpenDrawer(isFavorOpen ? null : { deityId: d.id, kind: 'favor' })}
                      >
                        ⭐ Favor
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${isEdictOpen ? 'btn-cyan' : 'btn-outline'}`}
                        onClick={() => {
                          setWrathTarget(characters[0]?.id ? `char:${characters[0].id}` : livingMonsters[0]?.id ? `mon:${livingMonsters[0].id}` : '');
                          setOpenDrawer(isEdictOpen ? null : { deityId: d.id, kind: 'edict' });
                        }}
                      >
                        ⚡ Edict / Wrath
                      </button>
                      <button type="button" className="btn btn-xs btn-gold" onClick={() => loadDeityIntoForge(d)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger-outline"
                        onClick={() => sendAction('deity_action', { subAction: 'remove_deity', deityId: d.id })}
                      >
                        Delete
                      </button>
                    </div>

                    {isWhisperOpen && (
                      <div className="dm-npc-deploy-drawer">
                        <div className="dm-archetype-row mb-xs">
                          {WHISPER_PROMPTS.map((wp, idx) => (
                            <button key={idx} type="button" className="chip-btn" onClick={() => setWhisperText(wp)}>
                              “{wp.slice(0, 26)}…”
                            </button>
                          ))}
                        </div>
                        <div className="stack-form">
                          <select value={targetCharId} onChange={(e) => setTargetCharId(e.target.value)}>
                            <option value="all">✨ Whole Party ({characters.length} Adventurers)</option>
                            {characters.map((ch) => (
                              <option key={ch.id} value={ch.id}>{ch.name} (⭐ {ch.favor || 0})</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Constellation whisper message..."
                            value={whisperText}
                            onChange={(e) => setWhisperText(e.target.value)}
                          />
                          <div className="grid-2">
                            <label>
                              <span>+Favor Gift</span>
                              <input type="number" min={-5} max={10} value={whisperFavor} onChange={(e) => setWhisperFavor(Number(e.target.value || 0))} />
                            </label>
                            <label>
                              <span>+Gold Gift</span>
                              <input type="number" min={0} max={50000} value={whisperGold} onChange={(e) => setWhisperGold(Number(e.target.value || 0))} />
                            </label>
                          </div>
                          <button
                            type="button"
                            className="btn btn-xs btn-cyan"
                            disabled={!whisperText.trim()}
                            onClick={async () => {
                              const res = await sendAction<{ ok?: boolean }>('deity_action', {
                                subAction: 'constellation_message',
                                deityId: d.id,
                                characterId: targetCharId,
                                message: whisperText.trim(),
                                favorDelta: whisperFavor,
                                goldGift: whisperGold,
                              });
                              if (res?.ok) {
                                setWhisperText('');
                                setOpenDrawer(null);
                              }
                            }}
                          >
                            Send Constellation Whisper
                          </button>
                        </div>
                      </div>
                    )}

                    {isFavorOpen && (
                      <div className="dm-npc-deploy-drawer">
                        <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <select value={targetCharId} onChange={(e) => setTargetCharId(e.target.value)} style={{ flex: 1, minWidth: '140px' }}>
                            <option value="all">✨ Whole Party</option>
                            {characters.map((ch) => (
                              <option key={ch.id} value={ch.id}>{ch.name} (⭐ {ch.favor || 0})</option>
                            ))}
                          </select>
                          {([-1, 1, 3] as const).map((delta) => (
                            <button
                              key={delta}
                              type="button"
                              className={`btn btn-xs ${delta < 0 ? 'btn-danger-outline' : 'btn-gold'}`}
                              onClick={() =>
                                sendAction('deity_action', {
                                  subAction: 'grant_favor',
                                  characterId: targetCharId,
                                  delta,
                                })
                              }
                            >
                              {delta > 0 ? `+${delta}` : delta} ⭐
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {isEdictOpen && (
                      <div className="dm-npc-deploy-drawer">
                        <div className="stack-form">
                          <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-xs btn-gold"
                              onClick={() => sendAction('deity_action', { subAction: 'set_divine_edict', deityId: d.id, mode: 'offense' })}
                            >
                              ⚔️ Offense Edict (+2 Dmg)
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-cyan"
                              onClick={() => sendAction('deity_action', { subAction: 'set_divine_edict', deityId: d.id, mode: 'defense' })}
                            >
                              🛡️ Defense Edict (+1 DR)
                            </button>
                          </div>
                          <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                            <select value={wrathTarget} onChange={(e) => setWrathTarget(e.target.value)} style={{ flex: 1, minWidth: '130px' }}>
                              {characters.map((ch) => (
                                <option key={ch.id} value={`char:${ch.id}`}>Adventurer: {ch.name}</option>
                              ))}
                              {livingMonsters.map((m) => (
                                <option key={m.id} value={`mon:${m.id}`}>Monster: {m.name}</option>
                              ))}
                            </select>
                            <select value={wrathEffect} onChange={(e) => setWrathEffect(e.target.value as typeof wrathEffect)} style={{ width: '115px' }}>
                              <option value="weaken">Weaken</option>
                              <option value="armor_break">Armor Break</option>
                              <option value="burn">Burn</option>
                            </select>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              disabled={!wrathTarget}
                              onClick={() => {
                                const [kind, id] = wrathTarget.split(':');
                                sendAction('deity_action', {
                                  subAction: 'inflict_wrath',
                                  deityId: d.id,
                                  targetType: kind === 'mon' ? 'monster' : 'character',
                                  targetId: id,
                                  effectKind: wrathEffect,
                                });
                              }}
                            >
                              ☠️ Inflict Wrath
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredDeities.length === 0 && (
                <div className="small muted">No Deities match that filter. Create one in &ldquo;Create Deity&rdquo;!</div>
              )}
            </div>
          </div>
        </div>

        {/* === RIGHT COLUMN: CREATE DEITY / GOOGLE DOCS IMPORT === */}
        <div className={`dm-monsters-col ${viewTab !== 'forge' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel card-glow-gold">
            <div className="dm-forge-section-tabs" role="tablist" aria-label="Deity Forge Mode">
              <button
                type="button"
                role="tab"
                aria-selected={forgeMode === 'forge'}
                className={`dm-forge-section-btn ${forgeMode === 'forge' ? 'active' : ''}`}
                onClick={() => setForgeMode('forge')}
              >
                ✨ Forge Deity
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={forgeMode === 'gdoc'}
                className={`dm-forge-section-btn ${forgeMode === 'gdoc' ? 'active' : ''}`}
                onClick={() => setForgeMode('gdoc')}
              >
                📄 Google Docs Import
              </button>
            </div>

            {forgeMode === 'forge' ? (
              <>
                <div className="panel-header">
                  <h3>{editingDeityId ? 'Edit Constellation / Deity' : 'Create Constellation / Deity'}</h3>
                  <div className="btn-row" style={{ gap: '6px' }}>
                    <button type="button" className="btn btn-xs btn-cyan" onClick={handleAutoGenDeity}>
                      🎲 Auto-Generate
                    </button>
                    {editingDeityId && (
                      <button type="button" className="btn btn-xs btn-outline" onClick={resetForgeForm}>
                        Cancel Edit
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Preview Strip */}
                <div className="dm-npc-preview-strip mb-xs" style={{ borderColor: 'rgba(251, 191, 36, 0.35)' }}>
                  <span style={{ fontSize: '1.75rem', lineHeight: 1 }}>{dIcon || '✨'}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <strong>{dName.trim() || 'Unnamed Constellation'}</strong>
                      <span className="tag tag-gold">{dDomain || 'Fate & Power'}</span>
                      <span className="tag tag-cyan">{dAlignment || 'Neutral'}</span>
                    </div>
                    <div className="dm-bestiary-vitals" style={{ marginTop: '4px' }}>
                      <span className="dm-loot-pill is-gold">⭐ {dFavorCost} Favor</span>
                      <span className="dm-loot-pill is-floor">🎯 {dRangeSpaces} Spaces</span>
                      <span className="dm-loot-pill is-trait">✨ {dBlessingName || 'Blessing'}: {dBoonFormula}</span>
                    </div>
                  </div>
                </div>

                <form id="dm-deity-forge-form" className="stack-form" onSubmit={handleSaveDeity}>
                  <div className="grid-2">
                    <label>
                      <span>Deity / Constellation Name</span>
                      <input type="text" required placeholder="e.g. Solarix, Keeper of Dawn" value={dName} onChange={(e) => setDName(e.target.value)} />
                    </label>
                    <label>
                      <span>Title / Modifier</span>
                      <input type="text" placeholder="e.g. Sovereign of First Light" value={dTitle} onChange={(e) => setDTitle(e.target.value)} />
                    </label>
                  </div>
                  <div className="grid-3">
                    <label>
                      <span>Domain</span>
                      <input type="text" value={dDomain} onChange={(e) => setDDomain(e.target.value)} />
                    </label>
                    <label>
                      <span>Alignment</span>
                      <input type="text" value={dAlignment} onChange={(e) => setDAlignment(e.target.value)} />
                    </label>
                    <label>
                      <span>Sigil / Emoji</span>
                      <input type="text" value={dIcon} onChange={(e) => setDIcon(e.target.value)} />
                    </label>
                  </div>
                  <div className="grid-2">
                    <label>
                      <span>Blessing Name</span>
                      <input type="text" placeholder="e.g. Solar Aegis" value={dBlessingName} onChange={(e) => setDBlessingName(e.target.value)} />
                    </label>
                    <label>
                      <span>Boon Formula</span>
                      <input type="text" placeholder="+10 Fire Damage / Heal 18 HP" value={dBoonFormula} onChange={(e) => setDBoonFormula(e.target.value)} />
                    </label>
                  </div>
                  <div className="grid-2">
                    <label>
                      <span>Favor Cost</span>
                      <input type="number" min={1} max={20} value={dFavorCost} onChange={(e) => setDFavorCost(Math.max(1, Number(e.target.value || 1)))} />
                    </label>
                    <label>
                      <span>Miracle Range (Spaces)</span>
                      <input type="number" min={1} max={30} value={dRangeSpaces} onChange={(e) => setDRangeSpaces(Math.max(1, Number(e.target.value || 6)))} />
                    </label>
                  </div>
                  <label>
                    <span>Tenets / Oaths</span>
                    <input type="text" placeholder="What the Constellation demands of followers..." value={dTenets} onChange={(e) => setDTenets(e.target.value)} />
                  </label>
                  <label>
                    <span>Blessing Description</span>
                    <textarea rows={2} placeholder="Describe the Miracle's divine effect..." value={dBlessingDesc} onChange={(e) => setDBlessingDesc(e.target.value)} />
                  </label>
                  <div className="grid-2">
                    <label>
                      <span>Wrath / Curse Name (opt.)</span>
                      <input type="text" placeholder="e.g. Ashen Brand" value={dCurseName} onChange={(e) => setDCurseName(e.target.value)} />
                    </label>
                    <label>
                      <span>Wrath Effect (opt.)</span>
                      <input type="text" placeholder="e.g. Scorches oathbreakers" value={dCurseEffect} onChange={(e) => setDCurseEffect(e.target.value)} />
                    </label>
                  </div>
                  <button type="submit" className="btn btn-gold btn-lg">
                    {editingDeityId ? 'Save Constellation Changes' : '✨ Manifest Constellation'}
                  </button>
                </form>
              </>
            ) : (
              <>
                <div className="panel-header">
                  <h3>Google Docs Deity Importer</h3>
                </div>
                <form id="dm-gdoc-import-form" className="stack-form" onSubmit={handleImportGoogleDoc}>
                  <label>
                    <span>Google Docs Link (optional public &ldquo;Anyone with link&rdquo;)</span>
                    <input type="url" placeholder="https://docs.google.com/document/d/..." value={gdocUrl} onChange={(e) => setGdocUrl(e.target.value)} />
                  </label>
                  <label>
                    <span>Or Paste Deity Lore Text directly from your Google Doc</span>
                    <textarea
                      rows={6}
                      placeholder={'Example format:\nSolarix, Keeper of Dawn\nDomain: Sun & Justice\nBlessing: Solar Smite\nBoon: +8 Radiant Damage\nRange: 6 Spaces'}
                      value={gdocText}
                      onChange={(e) => setGdocText(e.target.value)}
                    />
                  </label>
                  <button type="submit" className="btn btn-cyan btn-lg">
                    Import Deities from Google Doc
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
