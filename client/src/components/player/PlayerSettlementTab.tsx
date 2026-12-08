import React, { useEffect, useMemo, useState } from 'react';
import {
  BUILDING_BLUEPRINTS,
  CITY_DISTRICT_KIND_META,
  SETTLEMENT_TIER_META,
  applyConstructionModifiers,
  computeCityPriceMultiplier,
  computeSettlementConstructionModifiers,
  computeSettlementTier,
  getActivePartyAdventurers,
  isPartyInCombat,
  isSettlementPlotVisible,
  type Character,
  type EquipmentSlot,
  type Settlement,
  type SettlementBuildingType,
  type SettlementEventVisitor,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { SettlementMapCanvas } from '../common/SettlementMapCanvas';
import { TokenIconSvg } from '../common/TokenIconSvg';
import { getResidentPortraitMeta, getRoyaltyPortraitMeta } from '../../canvas/cityPortraits';
import {
  BuildingSigilSvg,
  CampCrestSvg,
  GoldCoinSvg,
  ManaStoneSvg,
  getBuildingTheme,
  getResidentRoleTheme,
} from '../common/TownIcons';
import { TownInspectorModal } from '../modals/TownInspectorModal';
import { CrownIcon, ScrollIcon, StarIcon, TentIcon, UiSymbolIcon } from '../Icons';
import { MerchantShopPanel } from '../common/MerchantShopPanel';

const BUILDING_ORDER: SettlementBuildingType[] = ['wall', 'forge', 'alchemy_lab', 'arcane_study', 'inn', 'shrine'];

export function PlayerSettlementTab({
  ch,
  onOpenMainQuestJournal,
}: {
  ch: Character;
  onOpenMainQuestJournal?: () => void;
}) {
  const { state, sendAction, pushLocalToast, requestedSettlementId, setRequestedSettlementId } = useVtt();
  const settlements = state?.settlements || [];
  const [selectedId, setSelectedId] = useState<string>(settlements[0]?.id || 'settlement-primary');
  const [subTab, setSubTab] = useState<'workshops' | 'residents' | 'quests' | 'politics'>('workshops');
  const [activeWorkshop, setActiveWorkshop] = useState<SettlementBuildingType | null>(null);
  const [selectedResidentId, setSelectedResidentId] = useState<string | null>(null);
  const [selectedRoyaltyId, setSelectedRoyaltyId] = useState<string | null>(null);
  const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null);
  const [enchantSlot, setEnchantSlot] = useState<EquipmentSlot>('mainHand');

  useEffect(() => {
    if (!requestedSettlementId) return;
    if (settlements.some((s) => s.id === requestedSettlementId)) {
      setSelectedId(requestedSettlementId);
      setActiveWorkshop(null);
      setSelectedResidentId(null);
      setSelectedRoyaltyId(null);
      setSelectedVisitorId(null);
      setSubTab('workshops');
      setRequestedSettlementId(null);
    }
  }, [requestedSettlementId, settlements, setRequestedSettlementId]);

  const settlement = settlements.find((s) => s.id === selectedId) || settlements[0];
  const eventVisitors = settlement?.eventVisitors || [];
  const activeVisitor = useMemo(
    () => eventVisitors.find((v) => v.id === selectedVisitorId) || null,
    [eventVisitors, selectedVisitorId],
  );
  const activeResident = useMemo(
    () => (settlement?.residents || []).find((r) => r.id === selectedResidentId) || null,
    [settlement?.residents, selectedResidentId],
  );
  const activeRoyalty = useMemo(
    () => (settlement?.royalties || []).find((r) => r.id === selectedRoyaltyId) || null,
    [settlement?.royalties, selectedRoyaltyId],
  );
  const partyCount = useMemo(
    () => Math.max(1, getActivePartyAdventurers(state).length),
    [state],
  );
  const isLocked = state ? isPartyInCombat(state) : false;
  const gold = Number(ch.currency?.gold || 0);
  const stones = Number(ch.currency?.manaStones || 0);

  // Sync live token presence when opening Town or switching settlements
  useEffect(() => {
    if (!settlement?.id || !ch?.id) return;
    void sendAction('settlement_action', {
      subAction: 'enter_settlement',
      settlementId: settlement.id,
      characterId: ch.id,
    });
  }, [settlement?.id, ch?.id, sendAction]);

  const inventoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of ch.inventory || []) {
      const k = item.name.trim().toLowerCase();
      map.set(k, (map.get(k) || 0) + Number(item.qty || 0));
    }
    return map;
  }, [ch.inventory]);

  const citiesByFloor = useMemo(() => {
    const map = new Map<number, Settlement[]>();
    for (const s of settlements) {
      if (s.kind !== 'city') continue;
      const fl = Math.max(1, Number(s.floor || 1));
      const list = map.get(fl) || [];
      list.push(s);
      map.set(fl, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [settlements]);

  const camps = useMemo(() => settlements.filter((s) => s.kind !== 'city'), [settlements]);
  const homeSettlement = camps[0] || settlements.find((s) => s.id === 'settlement-primary');

  if (!state || !settlement) {
    return (
      <div className="panel">
        <div className="muted small">No settlement established yet.</div>
      </div>
    );
  }

  const isCity = settlement.kind === 'city';
  const settlementTier = computeSettlementTier(settlement);
  const tierMeta = SETTLEMENT_TIER_META[settlementTier];
  const builderPacts = settlement.builderPacts || [];
  const buildMods = computeSettlementConstructionModifiers(settlement);
  const founderLabel =
    settlement.founderNames && settlement.founderNames.length > 0
      ? settlement.founderNames.join(', ')
      : settlement.ownerPartyName;
  const districts = settlement.districts || [];
  const myToken = settlement.playerPositions?.[ch.id];
  const activeDistrict = isCity
    ? districts.find((d) => d.id === myToken?.districtId) || districts.find((d) => d.unlocked) || districts[0]
    : undefined;
  const activeDistrictId = activeDistrict?.id || null;

  const isVisitor = settlements[0]?.id !== settlement.id;
  const buildings = settlement.buildings || [];
  const residents = settlement.residents || [];
  const royalties = settlement.royalties || [];
  const cityQuests = settlement.quests || [];
  const economy = settlement.economy;
  const relations = settlement.relations || [];
  const priceMult = isCity ? computeCityPriceMultiplier(economy) : 1;

  const livePlayers = Object.values(settlement.playerPositions || {});
  const districtPlayers = isCity && activeDistrictId
    ? livePlayers.filter((p) => (p.districtId || districts[0]?.id) === activeDistrictId)
    : livePlayers;

  const visibleTypes = BUILDING_ORDER.filter((t) => isSettlementPlotVisible(settlement, t, activeDistrictId));
  const availableExpansionTypes = !isCity && buildings.length > 0
    ? BUILDING_ORDER.filter((t) => !visibleTypes.includes(t) && (t !== 'shrine' || Boolean(settlement.shrineUnlocked)))
    : [];
  const districtResidents = isCity && activeDistrictId
    ? residents.filter((r) => (r.districtId || districts[0]?.id) === activeDistrictId)
    : residents;
  const districtRoyalties = isCity && activeDistrictId
    ? royalties.filter((r) => (r.districtId || districts[0]?.id) === activeDistrictId)
    : [];

  const getBuilding = (type: SettlementBuildingType) => buildings.find((b) => b.type === type);
  const getResident = (role: string) =>
    districtResidents.find((r) => r.role === role) || residents.find((r) => r.role === role);

  const handleFund = async (type: SettlementBuildingType, addGold: number, addStones: number) => {
    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
      subAction: 'start_or_fund_building',
      settlementId: settlement.id,
      buildingType: type,
      gold: addGold,
      manaStones: addStones,
    });
    if (res?.ok) {
      pushLocalToast({ title: 'SETTLEMENT FUNDED', message: `Contributed to ${BUILDING_BLUEPRINTS[type].name}.`, category: 'info' });
    }
  };

  const handleAcceptQuest = async (questId: string, questTitle: string) => {
    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
      subAction: 'accept_city_quest',
      settlementId: settlement.id,
      characterId: ch.id,
      questId,
    });
    if (res?.ok) {
      pushLocalToast({
        title: 'QUEST ACCEPTED!',
        message: `Accepted "${questTitle}" in ${settlement.name}.`,
        category: 'loot',
      });
    }
  };

  return (
    <div className="pstats-shell">
      {/* JEWEL CAMP / CITY HEADER */}
      <section className="pstatus-vitals-card rpg-town-header" aria-label="Settlement Header">
        <div className="rpg-town-header-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <CampCrestSvg size={36} />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '1.02rem', color: '#f8fafc' }}>{settlement.name}</strong>
                {isCity ? (
                  <>
                    <span className="tag tag-gold">{settlement.floor || 1}F CITY</span>
                    <span className="tag tag-green">{(settlement.biome || 'forest').toUpperCase()}</span>
                  </>
                ) : (
                  <>
                    <span id="player-settlement-tier-badge" className={`tag ${settlementTier === 'founding_city' ? 'tag-gold' : 'tag-cyan'}`}>
                      <UiSymbolIcon symbol={tierMeta.icon} hint={settlementTier} size={13} />
                      <span>{tierMeta.label}</span>
                    </span>
                    {settlement.isSpawnCity && (
                      <span id="player-spawn-city-badge" className="tag tag-purple">
                        <StarIcon size={12} />
                        <span>Newbie Spawn City</span>
                      </span>
                    )}
                    {isVisitor && <span className="tag tag-cyan">VISITING</span>}
                  </>
                )}
                <span className="tag tag-gold">{buildings.filter((b) => b.level >= 1).length} Active</span>
                <span className="tag tag-green">{livePlayers.length} Online</span>
              </div>
              <div className="muted small" style={{ marginTop: '2px' }}>
                {isCity
                  ? `${settlement.cultureTag || settlement.ownerPartyName} • ${districts.length} Districts • ${royalties.length} Royalties`
                  : `Founded by ${founderLabel} • ${residents.length} Resident${residents.length === 1 ? '' : 's'}`}
              </div>
            </div>
          </div>

          <div className="rpg-treasury-row">
            {isCity && homeSettlement && homeSettlement.id !== settlement.id && (
              <button
                type="button"
                className="btn btn-xs btn-cyan readonly-allow"
                onClick={() => {
                  setSelectedId(homeSettlement.id);
                  setActiveWorkshop(null);
                  setSelectedResidentId(null);
                  setSelectedRoyaltyId(null);
                  setSubTab('workshops');
                }}
              >
                <TentIcon size={14} />
                <span>Return to {homeSettlement.name}</span>
              </button>
            )}
            <span className="rpg-treasury-pill is-gold">
              <GoldCoinSvg size={15} />
              <span>{gold}G</span>
            </span>
            <span className="rpg-treasury-pill is-stone">
              <ManaStoneSvg size={15} />
              <span>{stones}</span>
            </span>
          </div>
        </div>

        {isCity && economy && (
          <div className="rpg-city-meta-strip">
            <span className="tag tag-outline">Tax {economy.taxRatePct}%</span>
            <span className="tag tag-cyan">
              {economy.standingTier} ({economy.standing >= 0 ? `+${economy.standing}` : economy.standing})
            </span>
            <span className="tag tag-gold">Prices ×{priceMult.toFixed(2)}</span>
            {relations
              .filter((r) => r.status !== 'neutral')
              .slice(0, 2)
              .map((r) => {
                const target = settlements.find((s) => s.id === r.targetSettlementId);
                return (
                  <span
                    key={r.targetSettlementId}
                    className={`tag ${r.status === 'at_war' ? 'tag-crimson' : r.status === 'allied' ? 'tag-green' : 'tag-gold'}`}
                  >
                    {r.status.replace('_', ' ').toUpperCase()}: {target?.name || r.targetSettlementId}
                  </span>
                );
              })}
          </div>
        )}

        {isCity && economy?.activeDecree && (
          <div className="rpg-city-decree-bar">
            <strong className="ui-inline-head">
              <ScrollIcon size={14} />
              <span>{economy.activeDecree.title}:</span>
            </strong>{' '}
            {economy.activeDecree.effectText}
          </div>
        )}

        {!isCity && builderPacts.length > 0 && (
          <div
            id="player-builder-pacts-bar"
            className="rpg-city-decree-bar"
            style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}
          >
            <strong>🦫 Allied Builders:</strong>
            {builderPacts.map((p) => (
              <span key={p.id} className="tag tag-green">
                {p.allyName} ({p.allyRegion}: -{p.goldDiscountPct}% Gold{p.beatReduction > 0 ? `, -${p.beatReduction} Beat` : ''})
              </span>
            ))}
            {builderPacts.length > 1 && (
              <span className="small muted">
                Total active: -{buildMods.totalGoldDiscountPct}% Gold, -{buildMods.totalBeatReduction} Beat
              </span>
            )}
          </div>
        )}

        {settlements.length > 1 && (
          <label className="mt-xs">
            <span className="small muted">Visit Town or Biome City</span>
            <select
              className="readonly-allow"
              value={settlement.id}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setActiveWorkshop(null);
                setSelectedResidentId(null);
                setSelectedRoyaltyId(null);
                setSubTab('workshops');
              }}
            >
              {citiesByFloor.map(([flNum, list]) => (
                <optgroup key={`p-fl-${flNum}`} label={`Floor ${flNum}F Cities`}>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {flNum}F • {c.name} ({(c.biome || 'forest').toUpperCase()})
                    </option>
                  ))}
                </optgroup>
              ))}
              {camps.length > 0 && (
                <optgroup label="Party Camps">
                  {camps.map((s, idx) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({idx === 0 ? 'Home' : `By ${s.ownerPartyName}`})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        )}

        {isLocked && (
          <div className="alert-banner warning mt-xs" style={{ marginBottom: 0 }}>
            <span>Workshop crafting &amp; building are locked during active combat.</span>
          </div>
        )}
      </section>

      {/* 2D WALKABLE DISTRICT / SETTLEMENT MAP */}
      <section className="pstats-panel rpg-town-map-panel">
        <div className="pstats-section-head">
          <span className="pstats-section-label">
            {isCity && activeDistrict
              ? `${CITY_DISTRICT_KIND_META[activeDistrict.kind]?.icon || '🏘️'} ${activeDistrict.name.toUpperCase()} (${districtPlayers.length} HERE)`
              : '2D SETTLEMENT CLEARING (LIVE)'}
          </span>
          <span className="small muted">
            {isCity ? 'Tap tile to walk • Tap plot, NPC, or Royalty' : 'Tap tile to walk • Tap plot or NPC'}
          </span>
        </div>

        {isCity && districts.length > 0 && (
          <div className="rpg-city-district-bar" role="tablist" aria-label="City Districts">
            {districts.map((d) => {
              const isCur = d.id === activeDistrictId;
              return (
                <button
                  key={d.id}
                  type="button"
                  disabled={!d.unlocked}
                  className={`chip-btn readonly-allow ${isCur ? 'active' : ''}`}
                  onClick={async () => {
                    if (!d.unlocked || isCur) return;
                    setActiveWorkshop(null);
                    setSelectedResidentId(null);
                    setSelectedRoyaltyId(null);
                    await sendAction('settlement_action', {
                      subAction: 'travel_district',
                      settlementId: settlement.id,
                      characterId: ch.id,
                      districtId: d.id,
                    });
                  }}
                >
                  {CITY_DISTRICT_KIND_META[d.kind]?.icon || '🏘️'} {d.name}
                  {!d.unlocked ? ' 🔒' : ''}
                </button>
              );
            })}
          </div>
        )}

        {isCity && activeDistrict?.description && (
          <div className="small muted" style={{ marginBottom: '4px' }}>
            {activeDistrict.description}
          </div>
        )}

        <SettlementMapCanvas
          settlement={settlement}
          characters={state.characters}
          currentCharacterId={ch.id}
          activeDistrictId={activeDistrictId}
          onWalkToTile={async (x, y) => {
            await sendAction('settlement_action', {
              subAction: 'move_in_settlement',
              settlementId: settlement.id,
              characterId: ch.id,
              x,
              y,
            });
          }}
          onWalkToBuilding={async (buildingType) => {
            await sendAction('settlement_action', {
              subAction: 'move_in_settlement',
              settlementId: settlement.id,
              characterId: ch.id,
              buildingType,
            });
          }}
          onSelectBuilding={(buildingType) => {
            setSelectedResidentId(null);
            setSelectedRoyaltyId(null);
            setSelectedVisitorId(null);
            setActiveWorkshop(buildingType);
          }}
          onSelectResident={(res) => {
            setActiveWorkshop(null);
            setSelectedRoyaltyId(null);
            setSelectedVisitorId(null);
            setSelectedResidentId(res.id);
          }}
          onSelectRoyalty={(roy) => {
            setActiveWorkshop(null);
            setSelectedResidentId(null);
            setSelectedVisitorId(null);
            setSelectedRoyaltyId(roy.id);
          }}
          onSelectVisitor={(vis) => {
            setActiveWorkshop(null);
            setSelectedResidentId(null);
            setSelectedRoyaltyId(null);
            setSelectedVisitorId(vis.id);
          }}
          onCutsceneComplete={(cutsceneId) => {
            void sendAction('settlement_action', {
              subAction: 'complete_cutscene',
              settlementId: settlement.id,
              cutsceneId,
            });
          }}
        />
      </section>

      {/* UNIFIED JEWEL SUB-TABS BELOW MAP */}
      <div className="rpg-spell-tabs" role="tablist" aria-label="Settlement Sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'workshops'}
          className={`rpg-spell-tab-btn readonly-allow ${subTab === 'workshops' ? 'active' : ''}`}
          onClick={() => setSubTab('workshops')}
        >
          Workshops ({visibleTypes.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'residents'}
          className={`rpg-spell-tab-btn readonly-allow ${subTab === 'residents' ? 'active' : ''}`}
          onClick={() => setSubTab('residents')}
        >
          {isCity
            ? `Court & People (${districtRoyalties.length + districtResidents.length + eventVisitors.length})`
            : `Residents (${residents.length + eventVisitors.length})`}
        </button>
        {isCity && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'quests'}
              className={`rpg-spell-tab-btn readonly-allow ${subTab === 'quests' ? 'active' : ''}`}
              onClick={() => setSubTab('quests')}
            >
              Quests ({cityQuests.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'politics'}
              className={`rpg-spell-tab-btn readonly-allow ${subTab === 'politics' ? 'active' : ''}`}
              onClick={() => setSubTab('politics')}
            >
              Politics
            </button>
          </>
        )}
      </div>

      {/* TAB 1: WORKSHOPS GRID */}
      {subTab === 'workshops' && (
        <section className="pstats-panel">
          {visibleTypes.length === 0 ? (
            <div className="rpg-town-empty">
              <CampCrestSvg size={38} />
              <strong>{isCity ? `No Workshops in ${activeDistrict?.name || 'This District'}` : 'Untouched Tower Clearing'}</strong>
              <div className="small muted">
                {isCity
                  ? 'Travel to the Artisan Quarter or Guild Ward above to access city workshops.'
                  : 'Meet and invite stranded artisans during Story or Combat Beats to establish your first workshop.'}
              </div>
            </div>
          ) : (
            <div className="rpg-town-grid">
              {visibleTypes.map((bType) => {
                const bp = BUILDING_BLUEPRINTS[bType];
                const b = getBuilding(bType);
                const resident = getResident(bp.roleRequired);
                const theme = getBuildingTheme(bType);
                const statusLabel = b?.level
                  ? `Lv ${b.level}`
                  : b?.status === 'funding'
                    ? 'Funding'
                    : b?.status === 'under_construction'
                      ? 'Building'
                      : 'Site Ready';
                const pct =
                  b?.status === 'funding'
                    ? Math.min(100, Math.round(((b.fundedGold || 0) / Math.max(1, b.requiredGold || 1)) * 100))
                    : b?.status === 'under_construction' || b?.status === 'upgrading'
                      ? Math.min(100, Math.round(((b.beatsCompleted || 0) / Math.max(1, b.beatsRequired || 1)) * 100))
                      : null;

                return (
                  <button
                    key={bType}
                    type="button"
                    className="rpg-town-card readonly-allow"
                    style={
                      {
                        '--town-color': theme.color,
                        '--town-glow': theme.glow,
                      } as React.CSSProperties
                    }
                    onClick={() => {
                      setSelectedResidentId(null);
                      setSelectedRoyaltyId(null);
                      setActiveWorkshop(bType);
                    }}
                  >
                    <div className="rpg-attr-top" style={{ width: '100%' }}>
                      <span className="tag" style={{ borderColor: theme.color, color: theme.color, background: 'rgba(6,10,20,0.85)' }}>
                        {statusLabel}
                      </span>
                      <span className={`tag ${resident ? 'tag-green' : 'tag-outline'}`}>
                        {resident ? resident.name : 'No Artisan'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', padding: '4px 0' }}>
                      <BuildingSigilSvg type={bType} size={38} />
                      <strong style={{ fontSize: '0.88rem', color: '#f8fafc' }}>{bp.name}</strong>
                      <div className="rpg-passive-tile-sub">{bp.summary}</div>
                    </div>

                    {pct !== null && (
                      <div className="rpg-town-progress-track" style={{ width: '100%' }}>
                        <div
                          className="rpg-town-progress-fill"
                          style={{ width: `${pct}%`, background: theme.color }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {availableExpansionTypes.length > 0 && (
            <div id="player-expansion-plots" style={{ marginTop: '12px' }}>
              <div className="small muted" style={{ fontWeight: 700, marginBottom: '6px' }}>
                Available Expansion Plots (Fund Lv 1)
              </div>
              <div className="rpg-town-grid">
                {availableExpansionTypes.map((bType) => {
                  const bp = BUILDING_BLUEPRINTS[bType];
                  const theme = getBuildingTheme(bType);
                  const lv1 = applyConstructionModifiers(bp.levels[0], buildMods);
                  const lv1Stones = bp.levels[0].requiredManaStones;
                  const resident = getResident(bp.roleRequired);
                  return (
                    <button
                      key={`exp-${bType}`}
                      type="button"
                      className="rpg-town-card readonly-allow"
                      style={
                        {
                          '--town-color': theme.color,
                          '--town-glow': theme.glow,
                        } as React.CSSProperties
                      }
                      onClick={() => {
                        setSelectedResidentId(null);
                        setSelectedRoyaltyId(null);
                        setActiveWorkshop(bType);
                      }}
                    >
                      <div className="rpg-attr-top" style={{ width: '100%' }}>
                        <span className="tag tag-outline">Site Ready • Build Lv 1</span>
                        <span className={`tag ${resident ? 'tag-green' : 'tag-outline'}`}>
                          {resident ? resident.name : `Needs ${bp.roleLabel}`}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', padding: '4px 0' }}>
                        <BuildingSigilSvg type={bType} size={34} />
                        <strong style={{ fontSize: '0.86rem', color: '#f8fafc' }}>{bp.name}</strong>
                        <div className="rpg-passive-tile-sub">
                          {lv1.requiredGold}G • {lv1Stones} Stone{lv1Stones === 1 ? '' : 's'} • {lv1.beatsRequired} Beat{lv1.beatsRequired === 1 ? '' : 's'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {settlement && <MerchantShopPanel settlement={settlement} character={ch} />}

      {/* TAB 2: COURT & PEOPLE / RESIDENTS */}
      {subTab === 'residents' && (
        <section className="pstats-panel">
          {districtRoyalties.length === 0 && districtResidents.length === 0 && eventVisitors.length === 0 ? (
            <div className="rpg-town-empty">
              <strong>{isCity ? `No Court Figures or Residents in ${activeDistrict?.name || 'District'}` : 'No Camp Residents Yet'}</strong>
              <div className="small muted">
                {isCity
                  ? 'Switch districts above to meet the Royal Court, guildmasters, and local artisans.'
                  : `Invite friendly artisans you rescue in Story or Combat Beats to populate ${settlement.name}.`}
              </div>
            </div>
          ) : (
            <div className="rpg-town-grid">
              {eventVisitors.map((vis) => {
                const isBloodied = Boolean(vis.woundedAura || vis.trailFx === 'blood_drips');
                const vAccent = isBloodied ? '#ef4444' : '#a855f7';
                return (
                  <button
                    key={vis.id}
                    type="button"
                    className="rpg-town-card readonly-allow"
                    style={
                      {
                        '--town-color': vAccent,
                        '--town-glow': isBloodied ? 'rgba(220, 38, 38, 0.34)' : 'rgba(168, 85, 247, 0.3)',
                      } as React.CSSProperties
                    }
                    onClick={() => {
                      setActiveWorkshop(null);
                      setSelectedResidentId(null);
                      setSelectedRoyaltyId(null);
                      setSelectedVisitorId(vis.id);
                    }}
                  >
                    <div className="rpg-attr-top" style={{ width: '100%' }}>
                      <span className={`tag ${isBloodied ? 'tag-crimson' : 'tag-gold'}`}>
                        {isBloodied ? '🩸 Urgent Visitor' : '✨ Cutscene Visitor'}
                      </span>
                      <span className={`tag ${vis.questAccepted ? 'tag-green' : 'tag-gold'}`}>
                        {vis.questAccepted ? '✓ Quest Active' : '! Speak'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                      <TokenIconSvg type="npc" name={vis.name} iconId={(vis.iconId || 'knight') as any} size={38} />
                      <div style={{ textAlign: 'left' }}>
                        <div className="rpg-town-name">{vis.name}</div>
                        <div className="small muted">{vis.title}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
              {districtRoyalties.map((roy) => {
                const dispColor =
                  roy.disposition === 'allied'
                    ? '#38bdf8'
                    : roy.disposition === 'friendly'
                      ? '#34d399'
                      : roy.disposition === 'hostile'
                        ? '#f87171'
                        : '#fbbf24';
                return (
                  <button
                    key={roy.id}
                    type="button"
                    className="rpg-town-card rpg-royalty-card readonly-allow"
                    style={
                      {
                        '--town-color': dispColor,
                        '--town-glow': 'rgba(251, 191, 36, 0.28)',
                      } as React.CSSProperties
                    }
                    onClick={() => {
                      setActiveWorkshop(null);
                      setSelectedResidentId(null);
                      setSelectedRoyaltyId(roy.id);
                    }}
                  >
                    <div className="rpg-attr-top" style={{ width: '100%' }}>
                      <span className="tag" style={{ borderColor: dispColor, color: dispColor, background: 'rgba(6,10,20,0.85)' }}>
                        <CrownIcon size={13} />
                        <span>{roy.disposition.toUpperCase()}</span>
                      </span>
                      {(roy.pendingTurnIns || []).some((t) => !t.claimed) ? (
                        <span className="tag tag-gold rpg-callout-pulse-gold">
                          <StarIcon size={12} />
                          <span>Victory Reward Ready</span>
                        </span>
                      ) : (
                        <span className="tag tag-gold">{roy.role}</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', padding: '4px 0' }}>
                      {(() => {
                        const rMeta = getRoyaltyPortraitMeta(roy, settlement);
                        return rMeta.portraitUrl ? (
                          <img
                            src={rMeta.portraitUrl}
                            alt={roy.name}
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: `2px solid ${dispColor}`,
                              boxShadow: '0 4px 12px rgba(0,0,0,0.55)',
                            }}
                          />
                        ) : (
                          <TokenIconSvg type="npc" name={roy.name} iconId={roy.iconId || 'quest_giver'} size={38} />
                        );
                      })()}
                      <strong style={{ fontSize: '0.88rem', color: '#f8fafc' }}>{roy.title} {roy.name}</strong>
                      <div className="rpg-passive-tile-sub" style={{ fontStyle: 'italic' }}>
                        “{roy.dialogue || 'Speak your business, Adventurers.'}”
                      </div>
                    </div>
                  </button>
                );
              })}

              {districtResidents.map((r) => {
                const rTheme = getResidentRoleTheme(r.role);
                return (
                  <button
                    key={r.id}
                    type="button"
                    className="rpg-town-card readonly-allow"
                    style={
                      {
                        '--town-color': rTheme.color,
                        '--town-glow': rTheme.glow,
                      } as React.CSSProperties
                    }
                    onClick={() => {
                      setActiveWorkshop(null);
                      setSelectedRoyaltyId(null);
                      setSelectedResidentId(r.id);
                    }}
                  >
                    <div className="rpg-attr-top" style={{ width: '100%' }}>
                      <span className="tag" style={{ borderColor: rTheme.color, color: rTheme.color, background: 'rgba(6,10,20,0.85)' }}>
                        {rTheme.label}
                      </span>
                      <span className="tag tag-gold">{r.recruitedFloor ? `${r.recruitedFloor}F` : isCity ? 'Citizen' : 'Camp'}</span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', padding: '4px 0' }}>
                      {(() => {
                        const resMeta = isCity ? getResidentPortraitMeta(r) : null;
                        return resMeta?.portraitUrl ? (
                          <img
                            src={resMeta.portraitUrl}
                            alt={r.name}
                            style={{
                              width: 42,
                              height: 42,
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: `2px solid ${rTheme.color}`,
                              boxShadow: '0 4px 12px rgba(0,0,0,0.55)',
                            }}
                          />
                        ) : (
                          <TokenIconSvg type="npc" name={r.name} iconId={r.iconId} size={38} />
                        );
                      })()}
                      <strong style={{ fontSize: '0.88rem', color: '#f8fafc' }}>{r.name}</strong>
                      <div className="rpg-passive-tile-sub" style={{ fontStyle: 'italic' }}>
                        “{r.dialogue || 'Ready to serve!'}”
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: CITY QUESTS & ROYAL COMMISSIONS */}
      {subTab === 'quests' && isCity && (
        <section className="pstats-panel stack" style={{ gap: '10px' }}>
          {cityQuests.length === 0 ? (
            <div className="rpg-town-empty">
              <strong>No City Quests Posted Yet</strong>
              <div className="small muted">
                Speak with the Royal Court or check back when the Dungeon Master posts commissions in {settlement.name}.
              </div>
            </div>
          ) : (
            <div className="list-stack" style={{ gap: '8px' }}>
              {cityQuests.map((q) => {
                const alreadyAccepted = (q.acceptedBy || []).includes(ch.id);
                const targetCity = q.targetSettlementId
                  ? settlements.find((s) => s.id === q.targetSettlementId)
                  : undefined;
                const distName = q.districtId
                  ? districts.find((d) => d.id === q.districtId)?.name
                  : undefined;
                const statusTag =
                  q.status === 'completed'
                    ? 'tag-green'
                    : q.status === 'accepted'
                      ? 'tag-cyan'
                      : q.status === 'failed'
                        ? 'tag-crimson'
                        : 'tag-gold';
                return (
                  <div key={q.id} className="item-card">
                    <div className="item-card-top">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <strong style={{ color: '#f8fafc' }}>{q.title}</strong>
                          <span className={`tag ${statusTag}`}>{q.status.toUpperCase()}</span>
                          <span className="tag tag-outline">{q.questType.replace('_', ' ').toUpperCase()}</span>
                          {targetCity && (
                            <span className="tag tag-crimson">
                              ⚔ {targetCity.floor ? `${targetCity.floor}F ` : ''}{targetCity.name}
                            </span>
                          )}
                        </div>
                        <div className="small muted" style={{ marginTop: '3px' }}>
                          Giver: <strong>{q.giverName}</strong>
                          {distName ? ` • ${distName}` : ''}
                        </div>
                        <div className="small" style={{ marginTop: '4px', color: '#cbd5e1' }}>
                          {q.summary}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                      <div className="stat-pills">
                        <span className="stat-pill"><b>{q.rewardGold}G</b></span>
                        <span className="stat-pill"><b>{q.rewardXp} XP</b></span>
                        <span className="stat-pill">Standing <b>{q.rewardStanding >= 0 ? `+${q.rewardStanding}` : q.rewardStanding}</b></span>
                      </div>
                      {q.status !== 'completed' && q.status !== 'failed' && (
                        <button
                          type="button"
                          className={`btn btn-xs readonly-allow ${alreadyAccepted ? 'btn-outline' : 'btn-gold'}`}
                          disabled={alreadyAccepted}
                          onClick={() => void handleAcceptQuest(q.id, q.title)}
                        >
                          {alreadyAccepted ? '✓ Accepted' : 'Accept Quest'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: CITY POLITICS & DIPLOMACY */}
      {subTab === 'politics' && isCity && (
        <section className="pstats-panel stack" style={{ gap: '10px' }}>
          {economy && (
            <div className="item-card">
              <div className="item-card-top">
                <strong>City Economy &amp; Standing</strong>
                <span className="tag tag-gold">Prices ×{priceMult.toFixed(2)}</span>
              </div>
              <div className="stat-pills mt-xs">
                <span className="stat-pill">Tax Rate: <b>{economy.taxRatePct}%</b></span>
                <span className="stat-pill">Standing: <b>{economy.standingTier} ({economy.standing >= 0 ? `+${economy.standing}` : economy.standing})</b></span>
                <span className="stat-pill">Prosperity: <b>{economy.prosperity}</b></span>
                <span className="stat-pill">Treasury: <b>{economy.treasuryGold}G</b></span>
              </div>
              {economy.activeDecree && (
                <div className="rpg-city-decree-bar mt-xs">
                  <strong>📜 {economy.activeDecree.title}:</strong> {economy.activeDecree.effectText}
                </div>
              )}
            </div>
          )}

          <div className="item-card">
            <div className="item-card-top">
              <strong>Noble Factions &amp; Influence</strong>
              <span className="tag tag-gold">{(settlement.factions || []).length} Factions</span>
            </div>
            {(settlement.factions || []).length === 0 ? (
              <div className="small muted mt-xs">No active noble factions recorded in this city.</div>
            ) : (
              <div className="list-stack mt-xs" style={{ gap: '8px' }}>
                {(settlement.factions || []).map((fac) => (
                  <div key={fac.id} className="small" style={{ padding: '7px 9px', borderRadius: '8px', background: 'rgba(2,6,23,0.45)', border: '1px solid rgba(148,163,184,0.18)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <div>
                        <strong style={{ color: '#f8fafc' }}>{fac.name}</strong>{' '}
                        <span className="tag tag-outline">{fac.stance.toUpperCase()}</span>
                      </div>
                      <strong style={{ color: '#fbbf24' }}>{fac.influence}%</strong>
                    </div>
                    <div className="rpg-town-progress-track" style={{ marginTop: '5px' }}>
                      <div
                        className="rpg-town-progress-fill"
                        style={{
                          width: `${Math.max(4, Math.min(100, fac.influence))}%`,
                          background:
                            fac.stance === 'militarist'
                              ? 'linear-gradient(90deg, #dc2626, #f87171)'
                              : fac.stance === 'mercantile'
                                ? 'linear-gradient(90deg, #d97706, #fbbf24)'
                                : fac.stance === 'mystic'
                                  ? 'linear-gradient(90deg, #7c3aed, #a78bfa)'
                                  : 'linear-gradient(90deg, #0284c7, #38bdf8)',
                        }}
                      />
                    </div>
                    <div className="muted" style={{ marginTop: '4px' }}>
                      Led by <strong>{fac.leaderName}</strong>{fac.agenda ? ` — ${fac.agenda}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="item-card">
            <div className="item-card-top">
              <strong>Inter-City Relations</strong>
              <span className="tag tag-outline">{relations.length} Treaties</span>
            </div>
            {relations.length === 0 ? (
              <div className="small muted mt-xs">No active treaties or wars with other cities.</div>
            ) : (
              <div className="list-stack mt-xs" style={{ gap: '6px' }}>
                {relations.map((rel) => {
                  const target = settlements.find((s) => s.id === rel.targetSettlementId);
                  return (
                    <div key={rel.targetSettlementId} className="small" style={{ padding: '6px 8px', borderRadius: '8px', background: 'rgba(2,6,23,0.45)', border: '1px solid rgba(148,163,184,0.18)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <strong>{target ? `${target.floor ? `${target.floor}F • ` : ''}${target.name}` : rel.targetSettlementId}</strong>
                        <span className={`tag ${rel.status === 'at_war' ? 'tag-crimson' : rel.status === 'allied' ? 'tag-green' : rel.status === 'rival' ? 'tag-gold' : 'tag-outline'}`}>
                          {rel.status.replace('_', ' ').toUpperCase()}
                        </span>
                      </div>
                      {rel.note && <div className="muted" style={{ marginTop: '2px' }}>{rel.note}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      <TownInspectorModal
        settlement={settlement}
        allSettlements={settlements}
        ch={ch}
        activeWorkshop={activeWorkshop}
        activeResident={activeResident}
        activeRoyalty={activeRoyalty}
        activeVisitor={activeVisitor}
        partyCount={partyCount}
        onOpenMainQuestJournal={onOpenMainQuestJournal}
        isLocked={isLocked}
        gold={gold}
        stones={stones}
        inventoryCounts={inventoryCounts}
        enchantSlot={enchantSlot}
        onChangeEnchantSlot={setEnchantSlot}
        onClose={() => {
          setActiveWorkshop(null);
          setSelectedResidentId(null);
          setSelectedRoyaltyId(null);
          setSelectedVisitorId(null);
        }}
        onVoteVisitorQuest={async (visitorId, vote, forceAccept) => {
          const res = await sendAction<{ ok?: boolean; visitor?: SettlementEventVisitor; mainQuest?: { title: string } }>(
            'settlement_action',
            {
              subAction: 'vote_visitor_quest',
              settlementId: settlement.id,
              visitorId,
              characterId: ch.id,
              vote,
              ...(forceAccept ? { forceAccept } : {}),
            },
          );
          if (res?.ok && res.mainQuest) {
            pushLocalToast({
              title: `MAIN QUEST ACCEPTED: ${res.mainQuest.title.toUpperCase()}`,
              message: `${res.mainQuest.title} is now pinned as your Active Main Quest.`,
              category: 'story',
            });
          }
        }}
        onAcceptQuest={(questId, questTitle) => void handleAcceptQuest(questId, questTitle)}
        onClaimRoyaltyTurnIn={async (royaltyId, turnInId) => {
          const res = await sendAction<{ ok?: boolean; alreadyClaimed?: boolean; unlockedLabels?: string[] }>(
            'settlement_action',
            {
              subAction: 'claim_royalty_turn_in',
              settlementId: settlement.id,
              royaltyId,
              turnInId,
            },
          );
          if (res?.ok) {
            const labels = res.unlockedLabels || [];
            pushLocalToast({
              title: res.alreadyClaimed ? 'ALREADY CLAIMED' : 'ROYAL BLESSING RECEIVED!',
              message: labels.length > 0 ? labels.join(' • ') : 'Royal rewards unlocked!',
              category: 'loot',
            });
          }
        }}
        onReturnToHomeSettlement={
          homeSettlement
            ? () => {
                setSelectedId(homeSettlement.id);
                setActiveWorkshop(null);
                setSelectedResidentId(null);
                setSelectedRoyaltyId(null);
                setSelectedVisitorId(null);
                setSubTab('workshops');
              }
            : undefined
        }
        onPetitionRoyalty={async (petitionType, royaltyId, amount) => {
          const res = await sendAction<{ ok?: boolean; standingGain?: number }>('settlement_action', {
            subAction: 'petition_royalty',
            settlementId: settlement.id,
            characterId: ch.id,
            petitionType,
            royaltyId,
            ...(amount !== undefined ? { amount } : {}),
          });
          if (res?.ok) {
            pushLocalToast({
              title: petitionType === 'tax_relief' ? 'TAX RELIEF GRANTED' : 'TRIBUTE ACCEPTED',
              message:
                petitionType === 'tax_relief'
                  ? `Petitioned the court to lower ${settlement.name}'s tax rate!`
                  : `Donated ${amount || 25}G to ${settlement.name}'s treasury (+${res.standingGain || 8} Standing)!`,
              category: 'loot',
            });
          }
        }}
        onFundBuilding={(type, addG, addS) => void handleFund(type, addG, addS)}
        onCraftRecipe={async (recipeId, recipeName, residentName) => {
          const res = await sendAction<{ ok?: boolean; goldPaid?: number }>('settlement_action', {
            subAction: 'craft_item',
            settlementId: settlement.id,
            recipeId,
          });
          if (res?.ok) {
            pushLocalToast({
              title: 'CRAFTED!',
              message: `${residentName} crafted ${recipeName}${res.goldPaid !== undefined ? ` (${res.goldPaid}G)` : ''}!`,
              category: 'loot',
            });
          }
        }}
        onEnchant={async (slot) => {
          const res = await sendAction<{ ok?: boolean }>('settlement_action', {
            subAction: 'enchant_equipment',
            settlementId: settlement.id,
            slot,
          });
          if (res?.ok) {
            pushLocalToast({ title: 'ENCHANTED!', message: `Upgraded ${slot} gear!`, category: 'loot' });
          }
        }}
        onRestAtInn={async (curLevel) => {
          const res = await sendAction<{ ok?: boolean }>('settlement_action', {
            subAction: 'rest_at_inn',
            settlementId: settlement.id,
          });
          if (res?.ok) {
            setActiveWorkshop(null);
            setSelectedResidentId(null);
            setSelectedRoyaltyId(null);
            pushLocalToast({
              title: 'WELL RESTED!',
              message: `Full HP/MP restored + ${curLevel * 5} Temp HP!`,
              category: 'loot',
            });
          }
        }}
        onPrayAtShrine={async (mode = 'offering') => {
          const res = await sendAction<{ ok?: boolean }>('settlement_action', {
            subAction: 'pray_at_shrine',
            settlementId: settlement.id,
            characterId: ch.id,
            mode,
          });
          if (res?.ok) {
            pushLocalToast(
              mode === 'free'
                ? { title: 'SHRINE BLESSING!', message: 'Offered a quiet prayer at the Shrine.', category: 'loot' }
                : { title: 'FAVOR INCREASED!', message: 'Offered 1 Mana Stone at the Shrine.', category: 'loot' },
            );
          }
        }}
      />
    </div>
  );
}
