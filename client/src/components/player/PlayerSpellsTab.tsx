import React, { useState } from 'react';
import {
  DEFAULT_FAMILIAR_CATALOG,
  ITEM_TIER_META,
  SPELL_ELEMENTS,
  computeStatModifier,
  formatUnitEffectSpec,
  getFavorTier,
  getMaxSpellsForLevel,
  getNextSpellSlotLevel,
  getSpellCategory,
  getSpellCraftLimits,
  isJobGrantedSpell,
  normalizeSpellElement,
  scaleSpellForLevel,
  validateStarterSpellSlot,
  type Character,
  type Spell,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { SegmentedBar } from '../common/SegmentedBar';
import { SpellSigilSvg, getSpellElementTheme } from '../common/SpellIcons';
import {
  SpellInspectorModal,
  type InspectedSpellItem,
  type SpellResonanceReveal,
} from '../modals/SpellInspectorModal';

const INSPIRATION_PROMPTS = [
  'A blazing phoenix slash in a cone that burns enemies',
  'Dark shadow reaction barrier when a monster attacks me',
  'Healing rain of light that mends allies with regen',
];

export function PlayerSpellsTab({ ch }: { ch: Character }) {
  const { state, sendAction, pushLocalToast } = useVtt();
  const [subTab, setSubTab] = useState<'my' | 'grimoire' | 'craft'>('my');
  const [grimoireEl, setGrimoireEl] = useState<string>('All');
  const [inspected, setInspected] = useState<InspectedSpellItem | null>(null);
  const [miracleTargetId, setMiracleTargetId] = useState<string>('');

  const [promptText, setPromptText] = useState('');
  const [preferredEl, setPreferredEl] = useState<string>('Auto');
  const [manifesting, setManifesting] = useState(false);

  if (!state) return null;

  const isSessionLocked = state.session?.status !== 'active';
  const pendingReaction = (state.pendingReactions || []).find((r) => r.targetCharacterId === ch.id);
  const maxSpells = getMaxSpellsForLevel(ch.level);
  const allSpells = ch.spells || [];
  const slotSpells = allSpells.filter((s) => !isJobGrantedSpell(s));
  const spellCount = slotSpells.length;
  const totalSpellCount = allSpells.length;
  const atSpellCap = spellCount >= maxSpells;
  const nextSpellLevel = getNextSpellSlotLevel(ch.level);
  const damageCount = slotSpells.filter((s) => getSpellCategory(s) === 'damage').length;
  const utilityCount = slotSpells.filter((s) => getSpellCategory(s) === 'utility').length;
  const capSuffix = maxSpells >= 10 ? 'MAX 10' : `NEXT LV ${nextSpellLevel}`;
  const openSlotsCount = Math.max(0, maxSpells - spellCount);

  const mpCur = Math.max(0, Number(ch.mp || 0));
  const mpMax = Math.max(1, Number(ch.maxMp || 1));
  const mpPct = Math.min(100, Math.round((mpCur / mpMax) * 100));

  const intVal = Number(ch.stats?.INT ?? 10);
  const luckVal = Number(ch.stats?.LUCK ?? 10);
  const intMod = computeStatModifier(intVal);
  const luckMod = computeStatModifier(luckVal);
  const stonesOwned = Number(ch.currency?.manaStones ?? 0);
  const craftCost = Number(ch.customSpellsCrafted || 0) === 0 ? 0 : 1;

  const craftFloor = Math.max(1, Number(ch.currentFloor || state.map?.currentFloor || 1));
  const craftLimits = getSpellCraftLimits(craftFloor);

  const handleManifestSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (promptText.trim().length < 4 || manifesting) return;
    setManifesting(true);
    try {
      const res = await sendAction<{
        ok?: boolean;
        spell?: Spell;
        resonance?: SpellResonanceReveal;
      }>('spell_action', {
        characterId: ch.id,
        subAction: 'manifest_from_prompt',
        prompt: promptText.trim(),
        preferredElement: preferredEl,
      });
      if (res?.ok && res.spell) {
        setPromptText('');
        setSubTab('my');
        setInspected({
          source: 'known',
          rawSpell: res.spell,
          scaledSpell: scaleSpellForLevel(res.spell, ch.level),
          known: true,
          resonanceBanner: res.resonance || null,
        });
      }
    } finally {
      setManifesting(false);
    }
  };

  const grimoireFiltered = (state.grimoire || []).filter((rawSp) => {
    if (grimoireEl === 'All') return true;
    return normalizeSpellElement(rawSp.element || rawSp.damageType) === grimoireEl;
  });

  const openSlotLabels: string[] = [];
  if (maxSpells === 2) {
    if (damageCount === 0) openSlotLabels.push('Open Damage Slot');
    if (utilityCount === 0) openSlotLabels.push('Open Utility Slot');
  }
  while (openSlotLabels.length < openSlotsCount) {
    openSlotLabels.push('Open Spell Slot');
  }

  return (
    <div className="two-col">
      <div className="panel card-glow-purple">
        <div className="panel-header">
          <h3>Arcane Grimoire</h3>
          <span id="p-spell-slots-badge" className="tag tag-purple">
            {maxSpells === 2
              ? `DMG ${damageCount}/1 • UTIL ${utilityCount}/1`
              : `${spellCount} / ${maxSpells} SPELLS${atSpellCap ? ` • ${capSuffix}` : ''}`}
          </span>
        </div>

        {/* ARCANE HEADER: LIVE MANA BAR + SPELL SLOT ORBS */}
        <div className="rpg-arcane-header">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem' }}>
            <strong style={{ color: '#bae6fd' }}>Mana Pool</strong>
            <span style={{ fontWeight: 800, color: '#e0f2fe' }}>
              {mpCur} / {mpMax} MP
            </span>
          </div>
          <SegmentedBar
            pct={mpPct}
            maxValue={mpMax}
            kind="mp"
            trackClassName="progress pstatus-progress"
            fillKind="mp"
          />
          <div className="rpg-slot-orbs">
            {allSpells.map((s) => {
              const t = getSpellElementTheme(s.element || s.damageType);
              const isJob = isJobGrantedSpell(s);
              return (
                <span
                  key={s.id}
                  className="rpg-slot-orb filled"
                  style={{ borderColor: t.color }}
                  title={isJob ? 'Bonus Job Spell (does not use an Arcane Grimoire slot)' : undefined}
                >
                  <span style={{ color: t.color }}>{isJob ? '⚔' : '✦'}</span> {s.name}
                  {isJob ? ' (Job)' : ''}
                </span>
              );
            })}
            {Array.from({ length: openSlotsCount }).map((_, idx) => {
              const label = openSlotLabels[idx] || 'Open Spell Slot';
              return (
                <button
                  key={`open-orb-${idx}`}
                  type="button"
                  className="rpg-slot-orb open readonly-allow"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setSubTab('grimoire')}
                >
                  ○ {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3 CLEAN SUB-TABS */}
        <div className="rpg-spell-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'my'}
            className={`rpg-spell-tab-btn readonly-allow ${subTab === 'my' ? 'active' : ''}`}
            onClick={() => setSubTab('my')}
          >
            My Spells ({totalSpellCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'craft'}
            className={`rpg-spell-tab-btn readonly-allow ${subTab === 'craft' ? 'active' : ''}`}
            onClick={() => setSubTab('craft')}
          >
            + Craft Spell
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'grimoire'}
            className={`rpg-spell-tab-btn readonly-allow ${subTab === 'grimoire' ? 'active' : ''}`}
            onClick={() => setSubTab('grimoire')}
          >
            Tower Grimoire ({(state.grimoire || []).length})
          </button>
        </div>

        {/* SUB-TAB 1: MY SPELLS (JEWEL ELEMENTAL GRID) */}
        {subTab === 'my' && (
          <div id="p-my-spells" className="rpg-spell-grid">
            {(ch.spells || []).map((rawSp) => {
              const sp = scaleSpellForLevel(rawSp, ch.level);
              const theme = getSpellElementTheme(sp.element || sp.damageType);
              const resMeta = sp.resonanceTier ? ITEM_TIER_META[sp.resonanceTier] : null;
              const hasDiceDmg = Boolean(sp.damageDice && sp.damageDice.trim() !== '0');
              const subMetric = hasDiceDmg
                ? `${sp.damageDice} • ${sp.rangeSpaces} Sp`
                : sp.healFormula
                  ? `Heal ${sp.healFormula}`
                  : sp.effectSpec
                    ? formatUnitEffectSpec(sp.effectSpec)
                    : `${sp.rangeSpaces} Sp`;

              return (
                <button
                  key={sp.id}
                  type="button"
                  className="rpg-spell-tile"
                  style={{
                    borderColor: resMeta ? resMeta.color : theme.color,
                    boxShadow: `inset 0 0 14px ${theme.glow}, 0 0 10px ${theme.glow}`,
                  }}
                  onClick={() =>
                    setInspected({
                      source: 'known',
                      rawSpell: rawSp,
                      scaledSpell: sp,
                      known: true,
                    })
                  }
                >
                  <div className="rpg-rarity-bar" style={{ background: resMeta ? resMeta.color : theme.color }} />
                  {sp.summonSpec && (
                    <span className="spell-summon-badge">SUMMON</span>
                  )}
                  {resMeta && !sp.summonSpec && (
                    <span className="rpg-spell-known" style={{ color: resMeta.color, borderColor: resMeta.color, background: 'rgba(5,9,18,0.85)' }}>
                      {resMeta.label}
                    </span>
                  )}
                  <span className="rpg-spell-mp">{sp.mpCost} MP</span>
                  <div
                    className="rpg-icon-socket"
                    style={{
                      borderColor: theme.color,
                      boxShadow: `0 0 12px ${theme.glow}, inset 0 2px 8px rgba(0,0,0,0.9)`,
                    }}
                  >
                    <SpellSigilSvg element={theme.label} size={38} />
                  </div>
                  <div className="rpg-bag-name" style={{ color: theme.color }}>
                    {sp.name}
                  </div>
                  <div className="d2-slot-meta" style={{ fontSize: '0.64rem' }}>
                    {sp.summonSpec
                      ? (() => {
                          const fTpl = (state?.familiarCatalog || DEFAULT_FAMILIAR_CATALOG).find(
                            (f) => f.id === sp.summonSpec?.familiarTemplateId,
                          );
                          return fTpl
                            ? `${fTpl.name} • ${sp.summonSpec.durationRounds}r • ${sp.rangeSpaces} Sp`
                            : `Familiar • ${sp.summonSpec.durationRounds}r`;
                        })()
                      : subMetric}
                  </div>
                </button>
              );
            })}

            {Array.from({ length: openSlotsCount }).map((_, idx) => {
              const label = openSlotLabels[idx] || 'Open Spell Slot';
              return (
                <button
                  key={`open-tile-${idx}`}
                  type="button"
                  className="rpg-spell-tile open-slot readonly-allow"
                  onClick={() => setSubTab('grimoire')}
                >
                  <div style={{ fontSize: '1.35rem', color: '#7dd3fc', lineHeight: 1 }}>+</div>
                  <div style={{ fontWeight: 700, fontSize: '0.72rem', color: '#bae6fd' }}>{label}</div>
                  <div className="muted" style={{ fontSize: '0.64rem' }}>
                    Tap to browse Grimoire
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* SUB-TAB 2: TOWER GRIMOIRE */}
        {subTab === 'grimoire' && (
          <div>
            <div className="filter-pills mb-sm">
              {(['All', ...SPELL_ELEMENTS] as const).map((el) => (
                <button
                  key={el}
                  type="button"
                  className={`chip-btn readonly-allow ${grimoireEl === el ? 'active' : ''}`}
                  onClick={() => setGrimoireEl(el)}
                >
                  {el}
                </button>
              ))}
            </div>
            <div id="p-grimoire-list" className="rpg-spell-grid">
              {grimoireFiltered.map((rawSp) => {
                const sp = scaleSpellForLevel(rawSp, ch.level);
                const theme = getSpellElementTheme(sp.element || sp.damageType);
                const known = (ch.spells || []).some((s) => s.id === sp.id);
                const cat = getSpellCategory(sp);
                const slotErr = known ? null : validateStarterSpellSlot(ch, sp);
                const disabledReason = known
                  ? 'Known'
                  : atSpellCap
                    ? maxSpells >= 10
                      ? 'Max 10 Reached'
                      : `Slot Full (Lv ${nextSpellLevel})`
                    : slotErr
                      ? cat === 'damage'
                        ? 'Damage Slot Full'
                        : 'Utility Slot Full'
                      : null;
                const hasDiceDmg = Boolean(sp.damageDice && sp.damageDice.trim() !== '0');
                const subMetric = sp.summonSpec
                  ? `Summon • ${sp.summonSpec.durationRounds || 4}r`
                  : hasDiceDmg
                    ? `${sp.damageDice} • ${sp.rangeSpaces} Sp`
                    : sp.healFormula
                      ? `Heal ${sp.healFormula}`
                      : sp.effectSpec
                        ? formatUnitEffectSpec(sp.effectSpec)
                        : `${sp.rangeSpaces} Sp`;

                return (
                  <button
                    key={sp.id}
                    type="button"
                    className="rpg-spell-tile readonly-allow"
                    style={{
                      borderColor: known ? '#34d399' : theme.color,
                      opacity: disabledReason && !known ? 0.72 : 1,
                      boxShadow: `inset 0 0 12px ${theme.glow}`,
                    }}
                    onClick={() =>
                      setInspected({
                        source: 'grimoire',
                        rawSpell: rawSp,
                        scaledSpell: sp,
                        known,
                        disabledLearnReason: disabledReason,
                      })
                    }
                  >
                    <div className="rpg-rarity-bar" style={{ background: theme.color }} />
                    {known ? (
                      <span className="rpg-spell-known">Known ✓</span>
                    ) : sp.summonSpec ? (
                      <span className="rpg-spell-known" style={{ background: 'rgba(14,165,233,0.22)', color: '#7dd3fc', borderColor: 'rgba(56,189,248,0.55)' }}>
                        SUMMON
                      </span>
                    ) : null}
                    <span className="rpg-spell-mp">{sp.mpCost} MP</span>
                    <div
                      className="rpg-icon-socket"
                      style={{
                        borderColor: theme.color,
                        boxShadow: `0 0 10px ${theme.glow}, inset 0 2px 8px rgba(0,0,0,0.9)`,
                      }}
                    >
                      <SpellSigilSvg element={theme.label} size={38} />
                    </div>
                    <div className="rpg-bag-name" style={{ color: theme.color }}>
                      {sp.name}
                    </div>
                    <div className="d2-slot-meta" style={{ fontSize: '0.64rem' }}>
                      {subMetric}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* SUB-TAB 3: PROMPT-TO-SPELL MANIFESTATION (INT + LUCK RESONANCE) */}
        {subTab === 'craft' && (
          <form id="p-craft-spell-form" className="stack-form" onSubmit={handleManifestSubmit}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              <span className="tag tag-cyan">
                INT {intVal} ({intMod >= 0 ? `+${intMod}` : intMod} Mastery)
              </span>
              <span className="tag tag-gold">
                LUCK {luckVal} ({luckMod >= 0 ? `+${luckMod}` : luckMod} Breakthrough)
              </span>
              <span className={`tag ${craftCost === 0 ? 'tag-green' : stonesOwned >= craftCost ? 'tag-purple' : 'tag-crimson'}`}>
                {craftCost === 0 ? 'First Craft: Free' : `Cost: 1 Mana Stone (Owned: ${stonesOwned})`}
              </span>
            </div>

            <div id="p-craft-floor-cap" className="small muted">
              Floor {craftFloor} Resonance Cap: max {craftLimits.maxDice}d{craftLimits.maxSides}+{craftLimits.maxBonus} • max {craftLimits.maxRange} Spaces. Higher <strong>INT</strong> &amp; <strong>LUCK</strong> spike your tier!
            </div>

            <label>
              <span>Describe the Spell You Want to Manifest</span>
              <textarea
                id="sp-prompt"
                rows={3}
                required
                minLength={4}
                maxLength={240}
                placeholder='e.g. "A blazing phoenix slash in a cone that burns enemies in front of me"'
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
              />
            </label>

            <div>
              <span className="small muted" style={{ display: 'block', marginBottom: '4px' }}>
                Element Bias (Optional)
              </span>
              <div className="rpg-element-picker">
                <button
                  type="button"
                  className="rpg-element-chip readonly-allow"
                  style={
                    preferredEl === 'Auto'
                      ? { borderColor: '#38bdf8', color: '#bae6fd', background: 'rgba(15, 23, 42, 0.95)' }
                      : undefined
                  }
                  onClick={() => setPreferredEl('Auto')}
                >
                  <span>✦ Auto</span>
                </button>
                {SPELL_ELEMENTS.map((el) => {
                  const t = getSpellElementTheme(el);
                  const active = preferredEl === el;
                  return (
                    <button
                      key={el}
                      type="button"
                      className="rpg-element-chip readonly-allow"
                      style={
                        active
                          ? { borderColor: t.color, color: t.color, background: 'rgba(15, 23, 42, 0.95)', boxShadow: `0 0 10px ${t.glow}` }
                          : undefined
                      }
                      onClick={() => setPreferredEl(el)}
                    >
                      <SpellSigilSvg element={el} size={16} />
                      <span>{el}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {INSPIRATION_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  className="chip-btn readonly-allow"
                  style={{ fontSize: '0.68rem' }}
                  onClick={() => setPromptText(sample)}
                >
                  “{sample.slice(0, 34)}…”
                </button>
              ))}
            </div>

            <button
              type="submit"
              id="btn-manifest-spell"
              className="btn btn-purple"
              disabled={manifesting || atSpellCap || stonesOwned < craftCost || promptText.trim().length < 4}
            >
              {manifesting
                ? 'Rolling Arcane Resonance...'
                : atSpellCap
                  ? maxSpells >= 10
                    ? 'Max Spells Reached (10/10)'
                    : `Spellbook Full (Forget a spell or reach Lv ${nextSpellLevel})`
                  : stonesOwned < craftCost
                    ? 'Need 1 Mana Stone to Re-Forge'
                    : 'Manifest Spell (INT + LUCK Roll)'}
            </button>
          </form>
        )}
      </div>

      <SpellInspectorModal
        inspected={inspected}
        isSessionLocked={isSessionLocked}
        hasPendingReaction={Boolean(pendingReaction)}
        onClose={() => setInspected(null)}
        onCast={async (sp) => {
          if (sp.actionType === 'Reaction' && pendingReaction) {
            const res = await sendAction<{ summary?: string }>('resolve_reaction', {
              reactionId: pendingReaction.id,
              choice: 'spell',
              spellId: sp.id,
            });
            if (res?.summary) {
              pushLocalToast({ title: 'REACTION SPELL CAST!', message: res.summary, category: 'combat' });
            }
            return;
          }
          const res = await sendAction<{ summary?: string }>('spell_action', {
            characterId: ch.id,
            subAction: 'cast',
            spellId: sp.id,
          });
          if (res?.summary) {
            pushLocalToast({ title: 'SPELL CAST!', message: res.summary, category: 'combat' });
          }
        }}
        onLearn={(spellId) =>
          sendAction('spell_action', {
            characterId: ch.id,
            subAction: 'learn_from_grimoire',
            spellId,
          })
        }
        onRemove={(spellId) => sendAction('spell_action', { characterId: ch.id, subAction: 'forget', spellId })}
      />

      {(() => {
        const deitiesUnlocked =
          Boolean(state.mechanics?.unlockDeitiesOnFloor1) || Math.max(1, Number(ch.currentFloor || 1)) >= 2;
        const deities = state.deities || [];
        const patron = deities.find((d) => d.id === ch.patronDeityId) || null;
        const favor = Number(ch.favor || 0);
        const favorTier = getFavorTier(favor);
        const livingMonsters = (state.monsters || []).filter((m) => Number(m.hp || 0) > 0 && !m.hiddenFromPlayers);

        if (!deitiesUnlocked) {
          return (
            <div className="panel card-glow-gold deity-panel-locked">
              <div className="panel-header">
                <h3>Patron Deity</h3>
                <div className="btn-row">
                  <span className="tag tag-tier-normal">LOCKED • FLOOR 1</span>
                  <span className="tag tag-tier-normal">
                    FAVOR: <b id="p-deity-favor">{favor}</b>
                  </span>
                </div>
              </div>
              <div className="deity-locked-stage">
                <div className="deity-obscured-wrap" aria-hidden="true">
                  <div id="p-deity-active-card" className="system-callout">
                    Patron Deity Locked on Floor 1
                  </div>
                  <div id="p-deity-list" className="list-stack mt-sm">
                    {deities.map((d) => (
                      <div key={d.id} className="item-card">
                        <div className="item-card-top">
                          <strong>{d.name}</strong>
                          <span className="tag tag-gold">{d.domain}</span>
                        </div>
                        <div className="small">{d.blessingName}: {d.blessingDescription}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="deity-locked-overlay">
                  <strong>Patron Deity System Locked</strong>
                  <span className="small muted">Reach Floor 2 (or have the DM unlock Floor 1 Deities).</span>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div className="panel card-glow-gold">
            <div className="panel-header">
              <h3>Patron Deity &amp; Constellations</h3>
              <div className="btn-row">
                <span className={`tag ${favorTier.badgeClass}`}>
                  {favorTier.label} ({favorTier.multiplier}×)
                </span>
                <span className="tag tag-gold">
                  FAVOR: <b id="p-deity-favor">{favor}</b>
                </span>
              </div>
            </div>

            {patron ? (
              <div id="p-deity-active-card" className="dm-bestiary-card mb-sm">
                <div className="dm-bestiary-head">
                  <div style={{ minWidth: 0 }}>
                    <strong>{patron.icon || '✨'} {patron.name}</strong>
                    <div className="dm-bestiary-tags">
                      <span className="tag tag-gold">{patron.domain}</span>
                      <span className="tag tag-cyan">{patron.alignment}</span>
                      <span className="tag tag-purple">Cost: {patron.favorCost} Favor</span>
                    </div>
                  </div>
                </div>
                <div className="small mt-xs">{patron.blessingName}: {patron.blessingDescription}</div>
                <div className="dm-bestiary-actions mt-xs">
                  {livingMonsters.length > 0 && /\+\d+/.test(patron.boonFormula) && (
                    <select
                      value={miracleTargetId || livingMonsters[0]?.id || ''}
                      onChange={(e) => setMiracleTargetId(e.target.value)}
                      style={{ flex: 1, minWidth: '130px', minHeight: '30px' }}
                    >
                      {livingMonsters.map((m) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    className="btn btn-xs btn-gold"
                    disabled={favor < Math.max(1, Number(patron.favorCost || 1))}
                    onClick={() =>
                      sendAction('deity_action', {
                        subAction: 'invoke_miracle',
                        characterId: ch.id,
                        deityId: patron.id,
                        targetMonsterId: livingMonsters.length > 0 ? (miracleTargetId || livingMonsters[0]?.id) : undefined,
                      })
                    }
                  >
                    ✨ Invoke {patron.blessingName} ({patron.boonFormula})
                  </button>
                </div>
              </div>
            ) : (
              <div id="p-deity-active-card" className="system-callout mb-sm">
                Choose a Constellation below to pledge your allegiance.
              </div>
            )}

            <div id="p-deity-list" className="list-stack">
              {deities.map((d) => {
                const isMine = d.id === ch.patronDeityId;
                return (
                  <div key={d.id} className="dm-bestiary-card">
                    <div className="dm-bestiary-head">
                      <div style={{ minWidth: 0 }}>
                        <strong>{d.icon || '✨'} {d.name}</strong>
                        <div className="dm-bestiary-tags">
                          <span className="tag tag-gold">{d.domain}</span>
                          <span className="tag tag-outline">{d.boonFormula}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-xs ${isMine ? 'btn-gold' : 'btn-cyan'}`}
                        disabled={isMine}
                        onClick={() =>
                          sendAction('deity_action', {
                            subAction: 'pledge',
                            characterId: ch.id,
                            deityId: d.id,
                          })
                        }
                      >
                        {isMine ? '✓ Pledged' : 'Pledge'}
                      </button>
                    </div>
                    <div className="small muted">{d.blessingName}: {d.blessingDescription}</div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
