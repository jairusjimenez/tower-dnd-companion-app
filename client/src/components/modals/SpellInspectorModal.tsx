import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  ITEM_TIER_META,
  UNIT_EFFECT_META,
  formatSpellScalingHint,
  formatUnitEffectSpec,
  getSpellCategory,
  type ChestTier,
  type Spell,
} from '@shared/index';
import { SpellSigilSvg, getSpellElementTheme } from '../common/SpellIcons';

export interface SpellResonanceReveal {
  tier: ChestTier;
  rawRoll: number;
  intBonus: number;
  luckSurge: number;
  totalScore: number;
  costManaStones: number;
}

export type InspectedSpellItem = {
  source: 'known' | 'grimoire';
  rawSpell: Spell;
  scaledSpell: Spell;
  known?: boolean;
  disabledLearnReason?: string | null;
  resonanceBanner?: SpellResonanceReveal | null;
};

function formatSpellAreaChip(sp: Spell): string | null {
  switch (sp.attackArea) {
    case 'single':
      return 'Single Target';
    case 'cleave_3':
      return 'Cleave 3';
    case 'line_3':
      return 'Line 3';
    case 'around_1':
      return 'Aura (1 Sp)';
    case 'around_2':
      return 'Aura (2 Sp)';
    case 'ranged_aoe':
      return '2×2 AoE';
    default:
      break;
  }
  const raw = (sp.areaText || '').replace(/\s*[•·-]\s*\d+\s*Sp(?:aces?)?/gi, '').trim();
  if (!raw) return null;
  if (/^ranged[_ ]aoe$/i.test(raw)) return '2×2 AoE';
  return raw.replace(/_/g, ' ');
}

function parseSpellCopy(sp: Spell): {
  isInversion: boolean;
  description: string;
  flavorQuote: string | null;
} {
  const rawExpl = (sp.explanation || '').trim();
  const legacyInversion = /\[Arcane Inversion:[^\]]*\]/i.test(rawExpl);
  const isInversion = Boolean(sp.arcaneInversion || legacyInversion);

  const legacyPromptMatch = rawExpl.match(/Inspired by:\s*"([^"]+)"\s*$/i);
  const flavorQuote = (sp.craftPrompt || legacyPromptMatch?.[1] || '').trim() || null;

  let cleaned = rawExpl
    .replace(/\[Arcane Inversion:[^\]]*\]/gi, '')
    .replace(/\s*Inspired by:\s*"[^"]*"\s*$/i, '')
    .trim();

  if (/^(Common|Uncommon|Rare|Epic|Legendary|Mythic)\s+Tower manifestation\s*\(/i.test(cleaned)) {
    cleaned = isInversion
      ? 'Soothing intent violently backfired into lethal elemental force.'
      : 'Manifested Tower arcane formula.';
  }

  return {
    isInversion,
    description: cleaned || 'Tower Arcane Formula.',
    flavorQuote,
  };
}

export function SpellInspectorModal({
  inspected,
  isSessionLocked,
  hasPendingReaction,
  onClose,
  onCast,
  onLearn,
  onRemove,
}: {
  inspected: InspectedSpellItem | null;
  isSessionLocked: boolean;
  hasPendingReaction: boolean;
  onClose: () => void;
  onCast?: (spell: Spell) => void;
  onLearn?: (spellId: string) => void;
  onRemove?: (spellId: string) => void;
}) {
  useEffect(() => {
    if (!inspected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspected, onClose]);

  if (!inspected) return null;

  const sp = inspected.scaledSpell;
  const raw = inspected.rawSpell;
  const theme = getSpellElementTheme(sp.element || sp.damageType);
  const resTier = inspected.resonanceBanner?.tier || sp.resonanceTier;
  const resMeta = resTier ? ITEM_TIER_META[resTier] : null;
  const scaleHint = formatSpellScalingHint(raw);
  const cat = getSpellCategory(sp);
  const isReaction = sp.actionType === 'Reaction';
  const hasDiceDmg = Boolean(sp.damageDice && sp.damageDice.trim() !== '0');
  const isEnemyTargeted = !isReaction && (hasDiceDmg || sp.effectSpec?.target === 'enemy');
  const areaLabel = formatSpellAreaChip(sp);
  const { isInversion, description, flavorQuote } = parseSpellCopy(sp);

  const statChips: Array<{ label: string; highlight?: boolean }> = [];
  if (hasDiceDmg) statChips.push({ label: `${sp.damageDice} Damage`, highlight: true });
  if (sp.healFormula) statChips.push({ label: `Heal ${sp.healFormula}`, highlight: true });
  statChips.push({ label: `${sp.mpCost} MP`, highlight: true });
  statChips.push({ label: `Range ${sp.rangeSpaces} Sp` });
  if (areaLabel) statChips.push({ label: areaLabel });
  if (sp.effectSpec) {
    statChips.push({ label: formatUnitEffectSpec(sp.effectSpec), highlight: true });
  }

  return createPortal(
    <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-card rpg-inspector-card rpg-sheet-card"
        style={{
          maxWidth: '420px',
          width: '92vw',
          padding: 0,
          overflowX: 'hidden',
          overflowY: 'auto',
          borderColor: theme.color,
          boxShadow: `0 0 28px ${theme.glow}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rpg-inspector-banner" style={{ background: `linear-gradient(90deg, ${theme.color}, transparent)` }} />
        <div className="rpg-sheet-handle" aria-hidden="true" />
        <div style={{ padding: '16px 18px 18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              {resMeta && (
                <span className="tag" style={{ borderColor: resMeta.color, color: resMeta.color, background: 'rgba(10,15,28,0.9)' }}>
                  {resMeta.label}
                </span>
              )}
              <span className="tag" style={{ borderColor: theme.color, color: theme.color, background: 'rgba(10,15,28,0.85)' }}>
                {theme.label}
              </span>
              <span className={`tag ${cat === 'utility' ? 'tag-green' : 'tag-crimson'}`}>
                {cat === 'utility' ? 'Utility' : 'Damage'}
              </span>
              {isReaction && <span className="tag tag-purple">Reaction</span>}
              {scaleHint && <span className="tag tag-gold">Lv-Scaled</span>}
            </div>
            <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={onClose}>
              Close
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px' }}>
            <div
              className="rpg-inspector-pedestal"
              style={{
                borderColor: theme.color,
                boxShadow: `0 0 26px ${theme.glow}, inset 0 0 16px rgba(0,0,0,0.85)`,
              }}
            >
              <SpellSigilSvg element={theme.label} size={66} />
            </div>

            <div>
              <h3 style={{ margin: 0, color: theme.color, fontSize: '1.14rem' }}>{sp.name}</h3>
              <div className="small muted" style={{ letterSpacing: '0.05em', marginTop: '2px' }}>
                {isReaction ? 'Reaction Spell (Triggered on Incoming Attack)' : `${sp.actionType || 'Action'} Spell`}
              </div>
            </div>

            <div className="stat-pills" style={{ justifyContent: 'center', marginTop: '4px' }}>
              {statChips.map((chip) => (
                <span
                  key={chip.label}
                  className="stat-pill"
                  style={
                    chip.highlight
                      ? {
                          borderColor:
                            sp.effectSpec && UNIT_EFFECT_META[sp.effectSpec.kind]?.category === 'buff'
                              ? '#34d399'
                              : theme.color,
                          color: '#f8fafc',
                          fontWeight: 700,
                        }
                      : undefined
                  }
                >
                  {chip.label}
                </span>
              ))}
            </div>

            {inspected.resonanceBanner && resMeta && (
              <div className="rpg-resonance-strip" style={{ borderColor: resMeta.color }}>
                <strong style={{ color: resMeta.color }}>
                  ⚡ {resMeta.label} Resonance • {inspected.resonanceBanner.totalScore}
                </strong>
                <span className="muted">
                  (d100 {inspected.resonanceBanner.rawRoll} + INT{' '}
                  {inspected.resonanceBanner.intBonus >= 0
                    ? `+${inspected.resonanceBanner.intBonus}`
                    : inspected.resonanceBanner.intBonus}{' '}
                  + LUCK +{inspected.resonanceBanner.luckSurge})
                </span>
                <span style={{ color: '#bae6fd', fontWeight: 600 }}>
                  · {inspected.resonanceBanner.costManaStones > 0 ? `${inspected.resonanceBanner.costManaStones} Mana Stone` : 'Free'}
                </span>
              </div>
            )}

            <div className="rpg-spell-body">
              {isInversion && <div className="rpg-inversion-badge">⚡ ARCANE INVERSION</div>}
              <div className="rpg-spell-desc">{description}</div>
              {flavorQuote && (
                <>
                  <div className="rpg-spell-divider" aria-hidden="true" />
                  <blockquote className="rpg-spell-quote">“{flavorQuote}”</blockquote>
                </>
              )}
              {scaleHint && <div className="rpg-spell-scale">{scaleHint}</div>}
            </div>
          </div>

          <div className="btn-row mt-md" style={{ justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {inspected.source === 'known' && onCast && (
              <button
                type="button"
                className={`btn btn-sm ${isSessionLocked || isEnemyTargeted || (isReaction && !hasPendingReaction) ? 'btn-outline' : 'btn-crimson'}`}
                style={{ minHeight: '40px', padding: '8px 16px' }}
                disabled={isSessionLocked || isEnemyTargeted || (isReaction && !hasPendingReaction)}
                onClick={() => {
                  onCast(sp);
                  onClose();
                }}
              >
                {isSessionLocked
                  ? 'Session Locked'
                  : isReaction
                    ? 'Reaction Cast'
                    : isEnemyTargeted
                      ? 'Cast in Combat Arena'
                      : 'Cast Spell'}
              </button>
            )}
            {inspected.source === 'known' && onRemove && (
              <button
                type="button"
                className="btn btn-sm btn-outline readonly-allow"
                style={{ minHeight: '40px', padding: '8px 16px' }}
                onClick={() => {
                  onRemove(sp.id);
                  onClose();
                }}
              >
                Forget Spell
              </button>
            )}
            {inspected.source === 'grimoire' && onLearn && (
              <button
                type="button"
                className={`btn btn-sm ${inspected.known || inspected.disabledLearnReason ? 'btn-outline' : 'btn-cyan'} readonly-allow`}
                style={{ minHeight: '40px', padding: '8px 16px' }}
                disabled={Boolean(inspected.known || inspected.disabledLearnReason)}
                onClick={() => {
                  onLearn(sp.id);
                  onClose();
                }}
              >
                {inspected.known ? 'Already Known' : inspected.disabledLearnReason || 'Learn Spell'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
