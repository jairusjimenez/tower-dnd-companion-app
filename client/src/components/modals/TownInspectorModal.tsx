import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  BUILDING_BLUEPRINTS,
  CRAFTING_RECIPES,
  applyConstructionModifiers,
  checkRecipeCityEligibility,
  computeCityPriceMultiplier,
  computeEffectiveGoldCost,
  computeSettlementConstructionModifiers,
  getCanonicalCityBiome,
  type Character,
  type CityRoyalty,
  type EquipmentSlot,
  type InventoryItem,
  type Settlement,
  type SettlementBuildingType,
  type SettlementEventVisitor,
  type SettlementResident,
  type TokenIconId,
} from '@shared/index';
import { InventoryItemSvg } from '../common/EquipmentIcons';
import { TokenIconSvg } from '../common/TokenIconSvg';
import { SparklesIcon, TentIcon } from '../Icons';
import { getResidentPortraitMeta, getRoyaltyPortraitMeta } from '../../canvas/cityPortraits';
import {
  BuildingSigilSvg,
  GoldCoinSvg,
  ManaStoneSvg,
  getBuildingTheme,
  getResidentRoleTheme,
} from '../common/TownIcons';

export function TownInspectorModal({
  settlement,
  allSettlements = [],
  ch,
  activeWorkshop,
  activeResident,
  activeRoyalty = null,
  activeVisitor = null,
  partyCount = 1,
  isDm = false,
  isLocked,
  gold,
  stones,
  inventoryCounts,
  enchantSlot,
  onChangeEnchantSlot,
  onClose,
  onFundBuilding,
  onCraftRecipe,
  onEnchant,
  onRestAtInn,
  onPrayAtShrine,
  onAcceptQuest,
  onPetitionRoyalty,
  onClaimRoyaltyTurnIn,
  onReturnToHomeSettlement,
  onVoteVisitorQuest,
  onOpenMainQuestJournal,
}: {
  settlement: Settlement;
  allSettlements?: Settlement[];
  ch: Character;
  activeWorkshop: SettlementBuildingType | null;
  activeResident: SettlementResident | null;
  activeRoyalty?: CityRoyalty | null;
  activeVisitor?: SettlementEventVisitor | null;
  partyCount?: number;
  isDm?: boolean;
  isLocked: boolean;
  gold: number;
  stones: number;
  inventoryCounts: Map<string, number>;
  enchantSlot: EquipmentSlot;
  onChangeEnchantSlot: (slot: EquipmentSlot) => void;
  onClose: () => void;
  onFundBuilding: (type: SettlementBuildingType, addGold: number, addStones: number) => void;
  onCraftRecipe: (recipeId: string, recipeName: string, residentName: string) => void;
  onEnchant: (slot: EquipmentSlot) => void;
  onRestAtInn: (curLevel: number) => void;
  onPrayAtShrine: (mode?: 'free' | 'offering') => void;
  onAcceptQuest?: (questId: string, questTitle: string) => void;
  onPetitionRoyalty?: (petitionType: 'donate_treasury' | 'tax_relief', royaltyId: string, amount?: number) => void;
  onClaimRoyaltyTurnIn?: (royaltyId: string, turnInId: string) => void;
  onReturnToHomeSettlement?: () => void;
  onVoteVisitorQuest?: (visitorId: string, vote: 'accept' | 'decline', forceAccept?: boolean) => void;
  onOpenMainQuestJournal?: () => void;
}) {
  const isOpen = Boolean(activeWorkshop || activeResident || activeRoyalty || activeVisitor);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  if (activeRoyalty) {
    const dispColors: Record<string, { color: string; glow: string }> = {
      allied: { color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.34)' },
      friendly: { color: '#34d399', glow: 'rgba(52, 211, 153, 0.34)' },
      neutral: { color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.34)' },
      hostile: { color: '#f87171', glow: 'rgba(248, 113, 113, 0.36)' },
    };
    const rPal = dispColors[activeRoyalty.disposition] || dispColors.neutral;
    const distName = (settlement.districts || []).find((d) => d.id === activeRoyalty.districtId)?.name || 'Royal Court';
    const pendingTurnIns = activeRoyalty.pendingTurnIns || [];
    const unclaimedTurnIns = pendingTurnIns.filter((t) => !t.claimed);
    const hasClaimedTurnIn = pendingTurnIns.some((t) => t.claimed);
    const homeCamp = allSettlements.find((s) => s.kind !== 'city');

    return createPortal(
      <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
        <div
          className="modal-card rpg-inspector-card rpg-sheet-card"
          style={{
            maxWidth: '440px',
            width: '92vw',
            padding: 0,
            overflowX: 'hidden',
            overflowY: 'auto',
            borderColor: rPal.color,
            boxShadow: `0 0 28px ${rPal.glow}`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rpg-inspector-banner" style={{ background: `linear-gradient(90deg, ${rPal.color}, transparent)` }} />
          <div className="rpg-sheet-handle" aria-hidden="true" />
          <div style={{ padding: '16px 18px 18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="tag" style={{ borderColor: rPal.color, color: rPal.color, background: 'rgba(10,15,28,0.9)' }}>
                  {activeRoyalty.disposition.toUpperCase()}
                </span>
                <span className="tag tag-gold">{activeRoyalty.role.toUpperCase()}</span>
                {activeRoyalty.house && <span className="tag tag-outline">{activeRoyalty.house}</span>}
              </div>
              <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={onClose}>
                Close
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px' }}>
              <div
                className="rpg-inspector-pedestal"
                style={{
                  borderColor: rPal.color,
                  boxShadow: `0 0 26px ${rPal.glow}, inset 0 0 16px rgba(0,0,0,0.85)`,
                  overflow: 'hidden',
                  padding: 0,
                }}
              >
                {(() => {
                  const pMeta = getRoyaltyPortraitMeta(activeRoyalty, settlement);
                  return pMeta.portraitUrl ? (
                    <img
                      src={pMeta.portraitUrl}
                      alt={activeRoyalty.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    <TokenIconSvg type="npc" name={activeRoyalty.name} iconId={activeRoyalty.iconId || 'quest_giver'} size={58} />
                  );
                })()}
              </div>

              <div>
                <h3 style={{ margin: 0, color: rPal.color, fontSize: '1.14rem' }}>
                  👑 {activeRoyalty.title} {activeRoyalty.name}
                </h3>
                <div className="small muted" style={{ letterSpacing: '0.04em', marginTop: '2px' }}>
                  {settlement.name} • {distName}
                </div>
              </div>

              <div className="rpg-spell-body" style={{ width: '100%' }}>
                <blockquote className="rpg-spell-quote" style={{ color: '#e2e8f0', fontSize: '0.84rem' }}>
                  “{activeRoyalty.dialogue || 'Speak your business, Adventurers.'}”
                </blockquote>
                {settlement.economy?.activeDecree && (
                  <>
                    <div className="rpg-spell-divider" aria-hidden="true" />
                    <div className="small" style={{ color: '#fde68a' }}>
                      <strong>Active Decree:</strong> {settlement.economy.activeDecree.title} — {settlement.economy.activeDecree.effectText}
                    </div>
                  </>
                )}
                {settlement.economy && (
                  <div className="small muted" style={{ marginTop: '4px' }}>
                    Standing: <strong>{settlement.economy.standingTier}</strong> ({settlement.economy.standing >= 0 ? `+${settlement.economy.standing}` : settlement.economy.standing}) • Tax {settlement.economy.taxRatePct}%
                  </div>
                )}
              </div>

              {(unclaimedTurnIns.length > 0 || hasClaimedTurnIn) && (
                <div
                  style={{
                    width: '100%',
                    padding: '12px',
                    borderRadius: '10px',
                    background: 'rgba(30, 27, 75, 0.72)',
                    border: '1px solid rgba(251, 191, 36, 0.55)',
                    textAlign: 'left',
                  }}
                >
                  {unclaimedTurnIns.map((ti) => (
                    <div key={ti.id} style={{ marginBottom: unclaimedTurnIns.length > 1 ? '10px' : '0' }}>
                      <div className="small ui-inline-head" style={{ color: '#fde047', fontWeight: 700, marginBottom: '4px' }}>
                        <SparklesIcon size={14} />
                        <span>ROYAL VICTORY BLESSING READY</span>
                      </div>
                      <div className="small" style={{ color: '#e2e8f0', marginBottom: '6px' }}>
                        “{ti.turnInDialogue}”
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
                        {ti.rewards.map((rew) => (
                          <span key={rew.id} className="tag tag-gold">
                            {rew.label}
                          </span>
                        ))}
                      </div>
                      {onClaimRoyaltyTurnIn && (
                        <button
                          type="button"
                          className="btn btn-sm btn-gold readonly-allow rpg-callout-pulse-gold"
                          onClick={() => onClaimRoyaltyTurnIn(activeRoyalty.id, ti.id)}
                        >
                          <SparklesIcon size={15} />
                          <span>Receive Royal Blessing</span>
                        </button>
                      )}
                    </div>
                  ))}
                  {unclaimedTurnIns.length === 0 && hasClaimedTurnIn && (
                    <div className="small" style={{ color: '#6ee7b7', fontWeight: 700 }}>
                      ✓ Royal Blessing Bestowed!
                    </div>
                  )}
                  {homeCamp && onReturnToHomeSettlement && (
                    <div style={{ marginTop: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-xs btn-cyan readonly-allow"
                        onClick={() => {
                          onClose();
                          onReturnToHomeSettlement();
                        }}
                      >
                        <TentIcon size={14} />
                        <span>Return to {homeCamp.name}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {onPetitionRoyalty && settlement.economy && (
                <div
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    background: 'rgba(15, 23, 42, 0.78)',
                    border: '1px solid rgba(56, 189, 248, 0.25)',
                    textAlign: 'left',
                  }}
                >
                  <div className="small" style={{ color: '#7dd3fc', fontWeight: 700, marginBottom: '6px' }}>
                    ⚖ ROYAL AUDIENCE PETITIONS
                  </div>
                  <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-xs btn-gold readonly-allow"
                      disabled={gold < 25}
                      onClick={() => onPetitionRoyalty('donate_treasury', activeRoyalty.id, 25)}
                    >
                      💰 Offer 25G Tribute (+8 Standing)
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-cyan readonly-allow"
                      disabled={
                        (settlement.economy.standingTier !== 'Honored' && settlement.economy.standingTier !== 'Exalted') ||
                        settlement.economy.taxRatePct <= 5
                      }
                      onClick={() => onPetitionRoyalty('tax_relief', activeRoyalty.id)}
                    >
                      📜 Petition Tax Relief (-2% Tax)
                    </button>
                  </div>
                </div>
              )}

              {(() => {
                const royQuests = (settlement.quests || []).filter(
                  (q) =>
                    q.giverName.toLowerCase().includes(activeRoyalty.name.toLowerCase()) ||
                    (q.giverType === 'royalty' && (!q.districtId || q.districtId === activeRoyalty.districtId)),
                );
                if (royQuests.length === 0) {
                  return (
                    <div className="small muted" style={{ fontStyle: 'italic' }}>
                      No active Royal Commissions from {activeRoyalty.title} {activeRoyalty.name} right now.
                    </div>
                  );
                }
                return (
                  <div className="stack" style={{ width: '100%', gap: '8px', textAlign: 'left', marginTop: '4px' }}>
                    <div className="small" style={{ color: '#fbbf24', fontWeight: 700, letterSpacing: '0.06em' }}>
                      👑 ROYAL COMMISSIONS ({royQuests.length})
                    </div>
                    {royQuests.map((q) => {
                      const alreadyAccepted = (q.acceptedBy || []).includes(ch.id);
                      const targetCity = q.targetSettlementId
                        ? allSettlements.find((s) => s.id === q.targetSettlementId)
                        : undefined;
                      return (
                        <div
                          key={q.id}
                          style={{
                            padding: '10px',
                            borderRadius: '10px',
                            background: 'rgba(15, 23, 42, 0.85)',
                            border: '1px solid rgba(251, 191, 36, 0.28)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <strong style={{ color: '#f8fafc', fontSize: '0.88rem' }}>{q.title}</strong>
                            <span
                              className={`tag ${
                                q.status === 'completed'
                                  ? 'tag-green'
                                  : q.status === 'accepted'
                                    ? 'tag-cyan'
                                    : q.status === 'failed'
                                      ? 'tag-crimson'
                                      : 'tag-gold'
                              }`}
                            >
                              {q.status.toUpperCase()}
                            </span>
                          </div>
                          {targetCity && (
                            <div className="small" style={{ color: '#fca5a5', marginTop: '3px' }}>
                              ⚔ Target: {targetCity.floor ? `${targetCity.floor}F ` : ''}{targetCity.name}
                            </div>
                          )}
                          <div className="small muted" style={{ marginTop: '4px' }}>{q.summary}</div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                            <span className="small" style={{ color: '#fde68a' }}>
                              {q.rewardGold}G • {q.rewardXp} XP • {q.rewardStanding >= 0 ? `+${q.rewardStanding}` : q.rewardStanding} Standing
                            </span>
                            {q.status !== 'completed' && q.status !== 'failed' && onAcceptQuest && (
                              <button
                                type="button"
                                className={`btn btn-xs readonly-allow ${alreadyAccepted ? 'btn-outline' : 'btn-gold'}`}
                                disabled={alreadyAccepted}
                                onClick={() => onAcceptQuest(q.id, q.title)}
                              >
                                {alreadyAccepted ? '✓ Accepted' : 'Accept Commission'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  if (activeVisitor) {
    const isBloodied = Boolean(activeVisitor.woundedAura || activeVisitor.trailFx === 'blood_drips');
    const accent = isBloodied ? '#ef4444' : '#a855f7';
    const glow = isBloodied ? 'rgba(220, 38, 38, 0.36)' : 'rgba(168, 85, 247, 0.34)';
    const votes = activeVisitor.votes || {};
    const acceptVotes = Object.values(votes).filter((v) => v === 'accept').length;
    const declineVotes = Object.values(votes).filter((v) => v === 'decline').length;
    const myVote = votes[ch.id];
    const targetVotes = Math.max(1, partyCount);

    return createPortal(
      <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
        <div
          className="modal-card rpg-inspector-card rpg-sheet-card"
          style={{
            maxWidth: '460px',
            width: '92vw',
            padding: 0,
            overflowX: 'hidden',
            overflowY: 'auto',
            borderColor: accent,
            boxShadow: `0 0 28px ${glow}`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rpg-inspector-banner" style={{ background: `linear-gradient(90deg, ${accent}, transparent)` }} />
          <div className="rpg-sheet-handle" aria-hidden="true" />
          <div style={{ padding: '16px 18px 18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="tag" style={{ borderColor: accent, color: '#fecaca', background: 'rgba(69,10,10,0.85)' }}>
                  {isBloodied ? '🩸 ' : '✨ '}{activeVisitor.title}
                </span>
                {activeVisitor.factionTag && (
                  <span className="tag tag-crimson">🜂 {activeVisitor.factionTag}</span>
                )}
                {activeVisitor.questAccepted && (
                  <span className="tag tag-green">✓ Main Quest Active</span>
                )}
              </div>
              <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={onClose}>
                Close
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px' }}>
              <div
                className="rpg-inspector-pedestal"
                style={{
                  borderColor: accent,
                  boxShadow: `0 0 26px ${glow}, inset 0 0 16px rgba(0,0,0,0.85)`,
                  position: 'relative',
                }}
              >
                <TokenIconSvg
                  type="npc"
                  name={activeVisitor.name}
                  iconId={(activeVisitor.iconId || 'knight') as TokenIconId}
                  size={56}
                />
                {isBloodied && (
                  <div aria-hidden="true" style={{ display: 'flex', gap: '6px', position: 'absolute', bottom: -5, left: '50%', transform: 'translateX(-50%)' }}>
                    <span style={{ width: 6, height: 8, borderRadius: '50% 50% 60% 60%', background: '#dc2626', boxShadow: '0 0 4px #ef4444' }} />
                    <span style={{ width: 5, height: 7, borderRadius: '50% 50% 60% 60%', background: '#b91c1c' }} />
                    <span style={{ width: 6, height: 8, borderRadius: '50% 50% 60% 60%', background: '#dc2626' }} />
                  </div>
                )}
              </div>

              <div>
                <h3 style={{ margin: 0, color: isBloodied ? '#fca5a5' : '#e9d5ff', fontSize: '1.16rem' }}>
                  {activeVisitor.name}
                </h3>
                <div className="small muted" style={{ marginTop: '2px' }}>
                  {settlement.name} • Urgent Arrival
                </div>
              </div>
            </div>

            <div className="rpg-spell-body" style={{ width: '100%', marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {(activeVisitor.dialogue || []).map((line, idx) => (
                <blockquote
                  key={idx}
                  className="rpg-spell-quote"
                  style={{
                    margin: 0,
                    color: '#f8fafc',
                    fontSize: '0.84rem',
                    borderLeft: `3px solid ${accent}`,
                    paddingLeft: '10px',
                    textAlign: 'left',
                  }}
                >
                  “{line}”
                </blockquote>
              ))}

              {activeVisitor.questOffer && (
                <div
                  style={{
                    marginTop: '6px',
                    padding: '12px',
                    borderRadius: '10px',
                    background: 'rgba(15, 23, 42, 0.85)',
                    border: `1px solid ${isBloodied ? 'rgba(239,68,68,0.45)' : 'rgba(168,85,247,0.4)'}`,
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong style={{ color: '#fde68a', fontSize: '0.94rem' }}>
                      📜 Main Quest Offer: {activeVisitor.questOffer.title}
                    </strong>
                    <span className="tag tag-gold">
                      +{activeVisitor.questOffer.xpReward} XP • +{activeVisitor.questOffer.goldReward}G
                      {activeVisitor.questOffer.favorReward > 0 ? ` • +${activeVisitor.questOffer.favorReward} Favor` : ''}
                    </span>
                  </div>
                  {activeVisitor.questOffer.summary && (
                    <div className="small muted" style={{ marginTop: '5px', lineHeight: 1.4 }}>
                      {activeVisitor.questOffer.summary}
                    </div>
                  )}
                  <ul style={{ margin: '8px 0 0', paddingLeft: '18px', fontSize: '0.8rem', color: '#e2e8f0' }}>
                    {(activeVisitor.questOffer.objectives || []).map((obj, idx) => (
                      <li key={idx} style={{ marginBottom: '2px' }}>
                        {obj}
                      </li>
                    ))}
                  </ul>

                  <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid rgba(148,163,184,0.2)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                      <span className="small" style={{ color: '#cbd5e1' }}>
                        Party Consensus: <strong>{acceptVotes}/{targetVotes}</strong> Agreed
                        {declineVotes > 0 ? ` (${declineVotes} Wait)` : ''}
                      </span>
                      {myVote && (
                        <span className={`tag ${myVote === 'accept' ? 'tag-green' : 'tag-outline'}`}>
                          Your Vote: {myVote === 'accept' ? 'Agree to Help' : 'Wait'}
                        </span>
                      )}
                    </div>

                    {!activeVisitor.questAccepted ? (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {onVoteVisitorQuest && (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-gold readonly-allow"
                              disabled={isLocked}
                              onClick={() => onVoteVisitorQuest(activeVisitor.id, 'accept')}
                            >
                              ⚔️ Agree to Help
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline readonly-allow"
                              disabled={isLocked}
                              onClick={() => onVoteVisitorQuest(activeVisitor.id, 'decline')}
                            >
                              Wait
                            </button>
                            {isDm && (
                              <button
                                type="button"
                                className="btn btn-sm btn-cyan readonly-allow"
                                onClick={() => onVoteVisitorQuest(activeVisitor.id, 'accept', true)}
                              >
                                ✓ Accept for Party
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                        <span className="small" style={{ color: '#34d399', fontWeight: 700 }}>
                          ✓ Main Quest activated &amp; pinned to top bar!
                        </span>
                        {onOpenMainQuestJournal && (
                          <button
                            type="button"
                            className="btn btn-xs btn-gold readonly-allow"
                            onClick={() => {
                              onClose();
                              onOpenMainQuestJournal();
                            }}
                          >
                            📜 Open Quest Journal
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  if (activeResident) {
    const rTheme = getResidentRoleTheme(activeResident.role);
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
            borderColor: rTheme.color,
            boxShadow: `0 0 28px ${rTheme.glow}`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rpg-inspector-banner" style={{ background: `linear-gradient(90deg, ${rTheme.color}, transparent)` }} />
          <div className="rpg-sheet-handle" aria-hidden="true" />
          <div style={{ padding: '16px 18px 18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="tag" style={{ borderColor: rTheme.color, color: rTheme.color, background: 'rgba(10,15,28,0.9)' }}>
                  {rTheme.label}
                </span>
                {activeResident.recruitedFloor && (
                  <span className="tag tag-gold">{activeResident.recruitedFloor}F Recruited</span>
                )}
              </div>
              <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={onClose}>
                Close
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px' }}>
              <div
                className="rpg-inspector-pedestal"
                style={{
                  borderColor: rTheme.color,
                  boxShadow: `0 0 26px ${rTheme.glow}, inset 0 0 16px rgba(0,0,0,0.85)`,
                  overflow: 'hidden',
                  padding: 0,
                }}
              >
                {(() => {
                  const rMeta = settlement.kind === 'city' ? getResidentPortraitMeta(activeResident) : null;
                  return rMeta?.portraitUrl ? (
                    <img
                      src={rMeta.portraitUrl}
                      alt={activeResident.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    <TokenIconSvg type="npc" name={activeResident.name} iconId={activeResident.iconId} size={58} />
                  );
                })()}
              </div>

              <div>
                <h3 style={{ margin: 0, color: rTheme.color, fontSize: '1.14rem' }}>{activeResident.name}</h3>
                <div className="small muted" style={{ letterSpacing: '0.05em', marginTop: '2px' }}>
                  {settlement.name} • Camp Artisan
                </div>
              </div>

              <div className="rpg-spell-body" style={{ width: '100%' }}>
                <blockquote className="rpg-spell-quote" style={{ color: '#e2e8f0', fontSize: '0.84rem' }}>
                  “{activeResident.dialogue || 'Ready to serve at Camp Zero!'}”
                </blockquote>
                {activeResident.recruitedBy && (
                  <>
                    <div className="rpg-spell-divider" aria-hidden="true" />
                    <div className="small muted">Invited by {activeResident.recruitedBy}</div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  if (!activeWorkshop) return null;

  const bp = BUILDING_BLUEPRINTS[activeWorkshop];
  const theme = getBuildingTheme(activeWorkshop);
  const buildings = settlement.buildings || [];
  const residents = settlement.residents || [];
  const b = buildings.find((x) => x.type === activeWorkshop);
  const resident = residents.find((r) => r.role === bp.roleRequired);
  const curLevel = b?.level || 0;
  const nextSpec = curLevel < 3 ? bp.levels[curLevel] : null;
  const isConstructing = b?.status === 'under_construction' || b?.status === 'upgrading';
  const isFunding = b?.status === 'funding';
  const isActive = curLevel >= 1;
  const isSealedShrine = activeWorkshop === 'shrine' && !settlement.shrineUnlocked;

  const cityMult = settlement.kind === 'city' ? computeCityPriceMultiplier(settlement.economy) : 1;
  const enchantBaseGold = 30;
  const enchantPreviewGold = computeEffectiveGoldCost(enchantBaseGold, settlement);

  const buildMods = computeSettlementConstructionModifiers(settlement);
  const adjustedNextSpec = nextSpec ? applyConstructionModifiers(nextSpec, buildMods) : null;
  const hasBuilderDiscount = buildMods.totalGoldDiscountPct > 0 || buildMods.totalBeatReduction > 0;

  const goldTarget = isFunding && b ? b.requiredGold : adjustedNextSpec?.requiredGold ?? nextSpec?.requiredGold ?? 0;
  const goldCur = isFunding && b ? b.fundedGold : 0;
  const stoneTarget = isFunding && b ? b.requiredManaStones : nextSpec?.requiredManaStones || 0;
  const stoneCur = isFunding && b ? b.fundedManaStones : 0;
  const beatsPreview = isFunding && b ? b.beatsRequired : adjustedNextSpec?.beatsRequired ?? nextSpec?.beatsRequired ?? 1;
  const goldPct = goldTarget > 0 ? Math.min(100, Math.round((goldCur / goldTarget) * 100)) : 100;
  const stonePct = stoneTarget > 0 ? Math.min(100, Math.round((stoneCur / stoneTarget) * 100)) : 100;

  return createPortal(
    <div className="modal-backdrop rpg-sheet-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-card rpg-inspector-card rpg-sheet-card"
        style={{
          maxWidth: '520px',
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
              {isSealedShrine ? (
                <span className="tag tag-outline">Sealed</span>
              ) : (
                <>
                  <span className="tag" style={{ borderColor: theme.color, color: theme.color, background: 'rgba(10,15,28,0.9)' }}>
                    {curLevel > 0 ? `Lv ${curLevel}` : isFunding ? 'Funding' : isConstructing ? 'Building' : 'Site Ready'}
                  </span>
                  {resident ? (
                    <span className="tag tag-green">
                      {bp.roleLabel}: {resident.name}
                    </span>
                  ) : (
                    <span className="tag tag-outline">Needs {bp.roleLabel}</span>
                  )}
                  {settlement.kind === 'city' && cityMult !== 1 && settlement.economy && (
                    <span className="tag tag-gold">
                      City Price ×{cityMult.toFixed(2)} (Tax {settlement.economy.taxRatePct}% • {settlement.economy.standingTier})
                    </span>
                  )}
                </>
              )}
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
                opacity: isSealedShrine ? 0.55 : 1,
              }}
            >
              <BuildingSigilSvg type={activeWorkshop} size={56} />
            </div>

            <div>
              <h3 style={{ margin: 0, color: theme.color, fontSize: '1.14rem' }}>
                {isSealedShrine
                  ? '🔒 Ancient Spire Altar — ???'
                  : activeWorkshop === 'shrine' && settlement.dedicatedDeityName
                    ? `${bp.name} (${settlement.dedicatedDeityName})`
                    : bp.name}
              </h3>
              <div className="small muted" style={{ marginTop: '3px', lineHeight: 1.4 }}>
                {isSealedShrine
                  ? 'The Spire has not yet answered. This Deity Shrine remains sealed until unlocked by the Dungeon Master.'
                  : bp.summary}
              </div>
            </div>
          </div>

          {!isSealedShrine && (
            <div className="stack mt-md" style={{ gap: '10px' }}>
              {isConstructing && b && (
                <div className="rpg-spell-body" style={{ alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                    <strong style={{ color: '#fbbf24' }}>Under Construction (Lv {b.targetLevel})</strong>
                    <span>
                      {b.beatsCompleted} / {b.beatsRequired} Beat{b.beatsRequired > 1 ? 's' : ''}
                    </span>
                  </div>
                  <div className="rpg-town-progress-track">
                    <div
                      className="rpg-town-progress-fill"
                      style={{
                        width: `${Math.min(100, Math.round((b.beatsCompleted / Math.max(1, b.beatsRequired)) * 100))}%`,
                        background: 'linear-gradient(90deg, #d97706, #fbbf24)',
                      }}
                    />
                  </div>
                </div>
              )}

              {(!b || isFunding || (b.status === 'active' && nextSpec)) && nextSpec && (
                <div className="rpg-spell-body" style={{ alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.8rem', color: '#f8fafc' }}>
                      {isFunding ? `Funding Lv ${b?.targetLevel}` : curLevel === 0 ? 'Build Lv 1' : `Upgrade to Lv ${nextSpec.level}`}
                    </strong>
                    <span className="small muted">
                      {beatsPreview} Beat{beatsPreview > 1 ? 's' : ''} after funding
                      {!isFunding && nextSpec.beatsRequired > beatsPreview ? ` (base ${nextSpec.beatsRequired})` : ''}
                    </span>
                  </div>

                  {hasBuilderDiscount && (
                    <div className="small" style={{ color: '#6ee7b7' }}>
                      🦫 Allied Builder Pact active: -{buildMods.totalGoldDiscountPct}% Gold
                      {buildMods.totalBeatReduction > 0 ? ` • -${buildMods.totalBeatReduction} Beat (min 1)` : ''}
                    </div>
                  )}

                  {goldTarget > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#fde68a' }}>
                          <GoldCoinSvg size={13} /> Gold
                        </span>
                        <span>
                          {goldCur} / {goldTarget}G
                          {!isFunding && nextSpec.requiredGold > goldTarget && (
                            <span className="muted" style={{ marginLeft: '5px', textDecoration: 'line-through' }}>
                              {nextSpec.requiredGold}G
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="rpg-town-progress-track">
                        <div
                          className="rpg-town-progress-fill"
                          style={{ width: `${goldPct}%`, background: 'linear-gradient(90deg, #d97706, #fbbf24)' }}
                        />
                      </div>
                    </div>
                  )}

                  {stoneTarget > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#bae6fd' }}>
                          <ManaStoneSvg size={13} /> Mana Stones
                        </span>
                        <span>
                          {stoneCur} / {stoneTarget}
                        </span>
                      </div>
                      <div className="rpg-town-progress-track">
                        <div
                          className="rpg-town-progress-fill"
                          style={{ width: `${stonePct}%`, background: 'linear-gradient(90deg, #0284c7, #a855f7)' }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                    <button type="button" className="btn btn-xs btn-gold" disabled={isLocked || gold < 10} onClick={() => onFundBuilding(activeWorkshop, 10, 0)}>
                      +10G
                    </button>
                    <button type="button" className="btn btn-xs btn-gold" disabled={isLocked || gold < 50} onClick={() => onFundBuilding(activeWorkshop, 50, 0)}>
                      +50G
                    </button>
                    <button type="button" className="btn btn-xs btn-cyan" disabled={isLocked || stones < 1} onClick={() => onFundBuilding(activeWorkshop, 0, 1)}>
                      +1 Stone
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      disabled={isLocked}
                      onClick={() => {
                        const remG = b?.status === 'funding' ? b.requiredGold - b.fundedGold : goldTarget;
                        const remS = b?.status === 'funding' ? b.requiredManaStones - b.fundedManaStones : nextSpec.requiredManaStones;
                        onFundBuilding(activeWorkshop, Math.min(gold, Math.max(0, remG)), Math.min(stones, Math.max(0, remS)));
                      }}
                    >
                      Fund Max
                    </button>
                  </div>
                </div>
              )}

              {isActive && (
                <div>
                  {activeWorkshop === 'inn' ? (
                    <div className="stack" style={{ gap: '6px' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-gold"
                        style={{ width: '100%' }}
                        disabled={isLocked}
                        onClick={() => onRestAtInn(curLevel)}
                      >
                        {resident
                          ? `Rest & Feast (Full HP/MP + ${curLevel * 5} Temp HP)`
                          : '🏕️ Camp Rest (Restore 50% missing HP/MP)'}
                      </button>
                      {!resident && (
                        <div className="small muted">
                          Recruit an <strong>Innkeeper</strong> NPC to upgrade to Full Rest + Temp HP.
                        </div>
                      )}
                    </div>
                  ) : activeWorkshop === 'shrine' ? (
                    <div className="stack" style={{ gap: '6px' }}>
                      {settlement.dedicatedDeityName && (
                        <div className="small" style={{ color: '#fde68a' }}>
                          ✨ Dedicated Deity: <strong>{settlement.dedicatedDeityName}</strong>
                        </div>
                      )}
                      <button
                        type="button"
                        id="btn-shrine-pray-free"
                        className="btn btn-sm btn-outline"
                        style={{ width: '100%' }}
                        disabled={isLocked || (!ch.patronDeityId && !settlement.dedicatedDeityId)}
                        onClick={() => onPrayAtShrine('free')}
                      >
                        {!ch.patronDeityId && settlement.dedicatedDeityName
                          ? `🙏 Pledge to ${settlement.dedicatedDeityName} & Pray (Free • +${curLevel >= 2 ? 5 : 3} Temp HP)`
                          : `🙏 Pray at Shrine (Free • +${curLevel >= 2 ? 5 : 3} Temp HP)`}
                      </button>
                      <button
                        type="button"
                        id="btn-shrine-offer-stone"
                        className="btn btn-sm btn-gold"
                        style={{ width: '100%' }}
                        disabled={isLocked || stones < 1 || (!ch.patronDeityId && !settlement.dedicatedDeityId)}
                        onClick={() => onPrayAtShrine('offering')}
                      >
                        {!ch.patronDeityId && settlement.dedicatedDeityName
                          ? `✨ Pledge to ${settlement.dedicatedDeityName} & Offer 1 Mana Stone (+1 Favor)`
                          : `Offer 1 Mana Stone (+${resident && curLevel >= 2 ? 2 : 1} Deity Favor)`}
                      </button>
                      {!resident && (
                        <div className="small muted">
                          Recruit an <strong>Oracle</strong> NPC + Shrine Lv 2 for +2 Favor per offering.
                        </div>
                      )}
                    </div>
                  ) : activeWorkshop === 'wall' ? (
                    <div className="small muted">
                      🛡️ Circular Wall Level {curLevel} active — shields the settlement perimeter and lowers ambush risk.
                    </div>
                  ) : !resident ? (
                    <div className="rpg-spell-body">
                      <div className="small muted">
                        Recruit {/^[aeiou]/i.test(bp.roleLabel.trim()) ? 'an' : 'a'}{' '}
                        <strong>{bp.roleLabel}</strong> NPC during a story or combat beat to operate this workshop.
                      </div>
                    </div>
                  ) : activeWorkshop === 'forge' || activeWorkshop === 'alchemy_lab' ? (
                    <div className="list-stack" style={{ gap: '8px' }}>
                      {CRAFTING_RECIPES.filter((r) => {
                        if (r.buildingType !== activeWorkshop) return false;
                        if (!r.biomeRequirement) return true;
                        if (settlement.kind !== 'city') return false;
                        return getCanonicalCityBiome(settlement.biome) === r.biomeRequirement;
                      })
                        .sort((a, b) => Number(Boolean(b.biomeRequirement)) - Number(Boolean(a.biomeRequirement)))
                        .map((rec) => {
                        const unlocked = curLevel >= rec.minBuildingLevel;
                        const eligibility = checkRecipeCityEligibility(rec, settlement);
                        const effectiveGold = computeEffectiveGoldCost(rec.goldCost, settlement);
                        const hasMats = rec.materials.every(
                          (m) => (inventoryCounts.get(m.name.trim().toLowerCase()) || 0) >= m.qty,
                        );
                        const canAfford = gold >= effectiveGold && stones >= rec.manaStoneCost && hasMats;
                        const previewItem: InventoryItem = {
                          id: rec.id,
                          name: rec.name,
                          category: rec.category,
                          qty: 1,
                          slot: rec.slot,
                          attackBonus: rec.attackBonus,
                          damageDice: rec.damageDice,
                          damageType: rec.damageType,
                          rangeSpaces: rec.rangeSpaces,
                          drBonus: rec.drBonus,
                          acBonus: rec.acBonus,
                        };
                        return (
                          <div
                            key={rec.id}
                            className="rpg-recipe-card"
                            style={rec.biomeRequirement ? { borderColor: 'rgba(52, 211, 153, 0.45)' } : undefined}
                          >
                            <div className="rpg-recipe-icon-box">
                              <InventoryItemSvg item={previewItem} />
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: '0.84rem', color: '#f8fafc' }}>{rec.name}</strong>
                                {rec.biomeRequirement && (
                                  <span className="tag tag-green">{rec.biomeRequirement.toUpperCase()} SPECIALTY</span>
                                )}
                                {rec.minStandingTier && (
                                  <span className={`tag ${eligibility.allowed ? 'tag-gold' : 'tag-crimson'}`}>
                                    {rec.minStandingTier}
                                  </span>
                                )}
                              </div>
                              <div className="small muted" style={{ lineHeight: 1.3 }}>{rec.notes}</div>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                                <span className={`tag ${gold >= effectiveGold ? 'tag-gold' : 'tag-outline'}`}>
                                  {effectiveGold}G{effectiveGold !== rec.goldCost ? ` (base ${rec.goldCost}G)` : ''}
                                </span>
                                {rec.manaStoneCost > 0 && (
                                  <span className={`tag ${stones >= rec.manaStoneCost ? 'tag-cyan' : 'tag-outline'}`}>
                                    {rec.manaStoneCost} Stone{rec.manaStoneCost > 1 ? 's' : ''}
                                  </span>
                                )}
                                {rec.materials.map((m) => {
                                  const owned = inventoryCounts.get(m.name.trim().toLowerCase()) || 0;
                                  return (
                                    <span key={m.name} className={`tag ${owned >= m.qty ? 'tag-green' : 'tag-outline'}`}>
                                      {m.qty}× {m.name} ({owned})
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-xs btn-gold"
                              disabled={isLocked || !unlocked || !eligibility.allowed || !canAfford}
                              title={!eligibility.allowed ? eligibility.reason : undefined}
                              onClick={() => onCraftRecipe(rec.id, rec.name, resident.name)}
                            >
                              {!unlocked ? `Lv ${rec.minBuildingLevel}` : !eligibility.allowed ? rec.minStandingTier || 'Locked' : 'Craft'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : activeWorkshop === 'arcane_study' ? (
                    <div className="rpg-spell-body" style={{ alignItems: 'stretch' }}>
                      <label>
                        <span>Equipped Slot to Enchant (+1 Hit/AC per tier, max +{curLevel})</span>
                        <select value={enchantSlot} onChange={(e) => onChangeEnchantSlot(e.target.value as EquipmentSlot)}>
                          <option value="mainHand">Main Hand ({ch.equipment?.mainHand?.name || 'Empty'})</option>
                          <option value="offHand">Off-Hand ({ch.equipment?.offHand?.name || 'Empty'})</option>
                          <option value="body">Body ({ch.equipment?.body?.name || 'Empty'})</option>
                          <option value="head">Head ({ch.equipment?.head?.name || 'Empty'})</option>
                          <option value="boots">Boots ({ch.equipment?.boots?.name || 'Empty'})</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-cyan"
                        disabled={isLocked || !ch.equipment?.[enchantSlot]}
                        onClick={() => onEnchant(enchantSlot)}
                      >
                        Enchant Equipped Item ({enchantPreviewGold}G+ &amp; 1+ Stone)
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
