import React, { useEffect, useMemo, useState } from 'react';
import {
  BUILDING_BLUEPRINTS,
  CITY_DISTRICT_KIND_META,
  FLOOR_THEMES,
  ROYAL_DECREE_PRESETS,
  SETTLEMENT_CUTSCENE_PRESETS,
  SETTLEMENT_TIER_META,
  computeCityPriceMultiplier,
  computeSettlementConstructionModifiers,
  computeSettlementTier,
  getCutscenePresetById,
  type CityDisposition,
  type CityDistrict,
  type CityDistrictKind,
  type CityEconomy,
  type CityFaction,
  type CityFactionStance,
  type CityProsperity,
  type CityQuest,
  type CityRelationStatus,
  type CityRoyalty,
  type CityRoyaltyRole,
  type Settlement,
  type SettlementBuildingType,
  type SettlementNpcRole,
  type SettlementTrailFxKind,
  type StoryBeat,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { SettlementMapCanvas } from '../common/SettlementMapCanvas';
import { MerchantShopPanel } from '../common/MerchantShopPanel';

const BUILDING_ORDER: SettlementBuildingType[] = ['wall', 'forge', 'alchemy_lab', 'arcane_study', 'inn', 'shrine'];
const DISPOSITION_ORDER: CityDisposition[] = ['allied', 'friendly', 'neutral', 'hostile'];

interface CityManifestDraft {
  name: string;
  floor: number;
  biome: string;
  cultureTag: string;
  summary: string;
  districts: CityDistrict[];
  royalties: CityRoyalty[];
  starterBuildings: Array<{ type: SettlementBuildingType; level: number; districtId: string }>;
  starterResidents: Array<{ name: string; role: SettlementNpcRole; districtId: string; dialogue: string }>;
  starterQuests?: Array<{
    title: string;
    giverName: string;
    giverType: CityQuest['giverType'];
    districtId: string;
    questType: CityQuest['questType'];
    summary: string;
    rewardGold: number;
    rewardXp: number;
    rewardStanding: number;
  }>;
  factions?: CityFaction[];
  economy: CityEconomy;
}

type SettlementTabId = 'overview' | 'districts' | 'politics' | 'create';

function getDispositionTagClass(disp: CityDisposition): string {
  if (disp === 'allied') return 'tag-cyan';
  if (disp === 'friendly') return 'tag-green';
  if (disp === 'hostile') return 'tag-crimson';
  return 'tag-outline';
}

function getRelationTagClass(status: CityRelationStatus): string {
  if (status === 'allied') return 'tag-green';
  if (status === 'at_war') return 'tag-crimson';
  if (status === 'rival') return 'tag-gold';
  return 'tag-outline';
}

export function DmSettlementTab() {
  const {
    state,
    sendAction,
    pushLocalToast,
    setActiveBeatDetailId,
    requestedSettlementId,
    setRequestedSettlementId,
  } = useVtt();
  const settlements = state?.settlements || [];

  const [selectedId, setSelectedId] = useState(settlements[0]?.id || 'settlement-primary');
  const [subTab, setSubTab] = useState<SettlementTabId>('overview');

  useEffect(() => {
    if (!requestedSettlementId) return;
    if (settlements.some((s) => s.id === requestedSettlementId)) {
      setSelectedId(requestedSettlementId);
      setSelectedDistrictId('all');
      setIdentityEditingId(null);
      setSubTab('overview');
      setRequestedSettlementId(null);
    }
  }, [requestedSettlementId, settlements, setRequestedSettlementId]);

  // Overview / Identity edit state
  const [overviewDistrictId, setOverviewDistrictId] = useState<string>('');
  const [editName, setEditName] = useState('');
  const [editFloor, setEditFloor] = useState(1);
  const [editBiome, setEditBiome] = useState('forest');
  const [editCulture, setEditCulture] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [identityEditingId, setIdentityEditingId] = useState<string | null>(null);

  // Party camp quick create
  const [campOpen, setCampOpen] = useState(false);
  const [newCampName, setNewCampName] = useState('');
  const [newCampParty, setNewCampParty] = useState('');

  // Settlement Cutscenes launcher state
  const defaultCutscenePreset = SETTLEMENT_CUTSCENE_PRESETS[0];
  const [csOpen, setCsOpen] = useState(false);
  const [csPresetId, setCsPresetId] = useState<string>(defaultCutscenePreset?.id || 'bloodied_mercenary');
  const [csTitle, setCsTitle] = useState(defaultCutscenePreset?.title || 'A Bloodied Stranger at the Gate');
  const [csSubtitle, setCsSubtitle] = useState(defaultCutscenePreset?.subtitle || '');
  const [csVisitorName, setCsVisitorName] = useState(defaultCutscenePreset?.visitorName || 'Bloodied Mercenary');
  const [csVisitorTitle, setCsVisitorTitle] = useState(defaultCutscenePreset?.visitorTitle || 'Wounded Survivor');
  const [csTrailFx, setCsTrailFx] = useState<SettlementTrailFxKind>(defaultCutscenePreset?.trailFx || 'blood_drips');
  const [csFactionTag, setCsFactionTag] = useState(defaultCutscenePreset?.factionTag || 'The Corruption');
  const [csDialogue, setCsDialogue] = useState((defaultCutscenePreset?.dialogue || []).join('\n'));
  const [csQuestTitle, setCsQuestTitle] = useState(defaultCutscenePreset?.questOffer?.title || 'The Dark Journey');
  const [csObjectives, setCsObjectives] = useState((defaultCutscenePreset?.questOffer?.objectives || []).join('\n'));
  const [csBusy, setCsBusy] = useState(false);

  const loadCutscenePreset = (id: string) => {
    setCsPresetId(id);
    if (id === 'custom') {
      setCsTitle('Urgent Visitor at the Gate');
      setCsSubtitle('Someone approaches the settlement under a darkening sky...');
      setCsVisitorName('Weathered Scout');
      setCsVisitorTitle('Urgent Envoy');
      setCsTrailFx('embers');
      setCsFactionTag('');
      setCsDialogue('Beware the road ahead — help is needed immediately.');
      setCsQuestTitle('Sudden Summons');
      setCsObjectives('Speak with the visitor\nInvestigate the threat outside the settlement');
      return;
    }
    const p = getCutscenePresetById(id);
    if (!p) return;
    setCsTitle(p.title);
    setCsSubtitle(p.subtitle);
    setCsVisitorName(p.visitorName);
    setCsVisitorTitle(p.visitorTitle);
    setCsTrailFx(p.trailFx);
    setCsFactionTag(p.factionTag || '');
    setCsDialogue((p.dialogue || []).join('\n'));
    setCsQuestTitle(p.questOffer?.title || '');
    setCsObjectives((p.questOffer?.objectives || []).join('\n'));
  };

  // Districts & Shops state
  const [selectedDistrictId, setSelectedDistrictId] = useState<string>('all');
  const [addDistOpen, setAddDistOpen] = useState(false);
  const [distName, setDistName] = useState('');
  const [distKind, setDistKind] = useState<CityDistrictKind>('residential');
  const [distDesc, setDistDesc] = useState('');

  const [resName, setResName] = useState('');
  const [resRole, setResRole] = useState<SettlementNpcRole>('blacksmith');
  const [resDialogue, setResDialogue] = useState('');
  const [resDistrictId, setResDistrictId] = useState('');

  // Court & Politics state
  const [royName, setRoyName] = useState('');
  const [royTitle, setRoyTitle] = useState('');
  const [royHouse, setRoyHouse] = useState('');
  const [royRole, setRoyRole] = useState<CityRoyaltyRole>('noble');
  const [royDisp, setRoyDisp] = useState<CityDisposition>('neutral');
  const [royDialogue, setRoyDialogue] = useState('');
  const [royDistrictId, setRoyDistrictId] = useState('');

  const [relTargetId, setRelTargetId] = useState('');
  const [relStatus, setRelStatus] = useState<CityRelationStatus>('rival');
  const [relNote, setRelNote] = useState('');
  const [relBidirectional, setRelBidirectional] = useState(true);

  const [treasuryDraft, setTreasuryDraft] = useState('');

  // City Quests & Royal Commissions state
  const [questTitle, setQuestTitle] = useState('');
  const [questType, setQuestType] = useState<CityQuest['questType']>('royal_commission');
  const [questGiverValue, setQuestGiverValue] = useState('');
  const [questDistrictId, setQuestDistrictId] = useState('');
  const [questTargetCityId, setQuestTargetCityId] = useState('');
  const [questSummary, setQuestSummary] = useState('');
  const [questGold, setQuestGold] = useState(120);
  const [questXp, setQuestXp] = useState(80);
  const [questStanding, setQuestStanding] = useState(15);

  // Noble Factions state
  const [facName, setFacName] = useState('');
  const [facLeader, setFacLeader] = useState('');
  const [facStance, setFacStance] = useState<CityFactionStance>('loyalist');
  const [facAgenda, setFacAgenda] = useState('');

  // + Create City (Biome City Forge)
  const [forgeFloor, setForgeFloor] = useState(1);
  const [forgeBiome, setForgeBiome] = useState('forest');
  const [forgeName, setForgeName] = useState('');
  const [forgePrompt, setForgePrompt] = useState('');
  const [forgeDraft, setForgeDraft] = useState<CityManifestDraft | null>(null);
  const [manifesting, setManifesting] = useState(false);

  const floors = useMemo(
    () => [...(state?.map?.floors || [])].sort((a, b) => a.number - b.number),
    [state?.map?.floors],
  );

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

  if (!state) return null;

  const active = settlements.find((s) => s.id === selectedId) || settlements[0];
  const isCity = active?.kind === 'city';
  const activeDistricts = active?.districts || [];
  const activeRoyalties = active?.royalties || [];
  const activeEconomy = active?.economy;
  const activeRelations = active?.relations || [];
  const otherSettlements = settlements.filter((s) => s.id !== active?.id);
  const effectivePriceMult = computeCityPriceMultiplier(activeEconomy);

  const loadIdentityEditor = (s: Settlement) => {
    setIdentityEditingId(s.id);
    setEditName(s.name || '');
    setEditFloor(Math.max(1, Number(s.floor || 1)));
    setEditBiome(s.biome || 'forest');
    setEditCulture(s.cultureTag || '');
    setEditSummary(s.summary || '');
  };

  const handleSetBuilding = async (buildingType: SettlementBuildingType, level: number) => {
    if (!active) return;
    const targetDist =
      selectedDistrictId !== 'all'
        ? selectedDistrictId
        : activeDistricts.find((d) => CITY_DISTRICT_KIND_META[d.kind]?.defaultWorkshops.includes(buildingType))?.id ||
          activeDistricts[0]?.id;
    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
      subAction: 'dm_set_building',
      settlementId: active.id,
      buildingType,
      level,
      ...(isCity && targetDist ? { districtId: targetDist } : {}),
    });
    if (res?.ok) {
      pushLocalToast({
        title: 'BUILDING UPDATED',
        message: `${BUILDING_BLUEPRINTS[buildingType].name} is now Lv ${level} in ${active.name}.`,
        category: 'loot',
      });
    }
  };

  const handleRemoveBuilding = async (buildingType: SettlementBuildingType) => {
    if (!active) return;
    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
      subAction: 'dm_remove_building',
      settlementId: active.id,
      buildingType,
    });
    if (res?.ok) {
      pushLocalToast({
        title: 'BUILDING REMOVED',
        message: `Removed ${BUILDING_BLUEPRINTS[buildingType].name} from ${active.name}.`,
        category: 'warning',
      });
    }
  };

  const handleManifestCity = async () => {
    setManifesting(true);
    try {
      const res = await sendAction<{ ok?: boolean; draft?: CityManifestDraft }>('settlement_action', {
        subAction: 'dm_manifest_city',
        floor: forgeFloor,
        biome: forgeBiome,
        name: forgeName.trim(),
        prompt: forgePrompt.trim(),
      });
      if (res?.ok && res.draft) {
        setForgeDraft(res.draft);
      }
    } finally {
      setManifesting(false);
    }
  };

  const handleCreateCity = async () => {
    const res = await sendAction<{ ok?: boolean; settlement?: Settlement }>('settlement_action', {
      subAction: 'dm_create_city',
      floor: forgeDraft?.floor ?? forgeFloor,
      biome: forgeDraft?.biome ?? forgeBiome,
      name: forgeDraft?.name || forgeName.trim(),
      prompt: forgePrompt.trim(),
      cultureTag: forgeDraft?.cultureTag,
      summary: forgeDraft?.summary,
      districts: forgeDraft?.districts,
      royalties: forgeDraft?.royalties,
      starterBuildings: forgeDraft?.starterBuildings,
      starterResidents: forgeDraft?.starterResidents,
      starterQuests: forgeDraft?.starterQuests,
      factions: forgeDraft?.factions,
      economy: forgeDraft?.economy,
      allowVisitors: true,
    });
    if (res?.ok && res.settlement?.id) {
      setSelectedId(res.settlement.id);
      setSelectedDistrictId('all');
      setForgeDraft(null);
      setForgeName('');
      setForgePrompt('');
      setSubTab('overview');
      pushLocalToast({
        title: 'BIOME CITY CREATED',
        message: `${res.settlement.name} established on ${res.settlement.floor || forgeFloor}F!`,
        category: 'loot',
      });
    }
  };

  const cityCount = settlements.filter((s) => s.kind === 'city').length;
  const campCount = settlements.length - cityCount;

  const filteredBuildings = BUILDING_ORDER.filter((bType) => {
    if (!isCity || selectedDistrictId === 'all') return true;
    const b = (active?.buildings || []).find((item) => item.type === bType);
    if (b) return (b.districtId || activeDistricts[0]?.id) === selectedDistrictId;
    const dist = activeDistricts.find((d) => d.id === selectedDistrictId);
    return dist ? CITY_DISTRICT_KIND_META[dist.kind]?.defaultWorkshops.includes(bType) : true;
  });

  const filteredResidents = (active?.residents || []).filter((r) => {
    if (!isCity || selectedDistrictId === 'all') return true;
    return (r.districtId || activeDistricts[0]?.id) === selectedDistrictId;
  });

  return (
    <div className="dm-city-shell">
      {/* TOP COMPACT HEADER & FLOOR-GROUPED SELECTOR */}
      <section className="panel card-glow-gold dm-city-header-card">
        <div className="dm-city-head-top">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1.04rem', color: '#f8fafc' }}>Towns &amp; Cities</strong>
              <span className="tag tag-gold">{cityCount} Cit{cityCount === 1 ? 'y' : 'ies'}</span>
              <span className="tag tag-outline">{campCount} Camp{campCount === 1 ? '' : 's'}</span>
            </div>
            <div className="muted small" style={{ marginTop: '2px' }}>
              Build biome cities per Tower floor with districts, workshops, royalties &amp; politics.
            </div>
          </div>

          <button
            type="button"
            className="btn btn-sm btn-gold"
            onClick={() => setSubTab('create')}
          >
            + New City
          </button>
        </div>

        {active && (
          <div className="dm-city-selector-row">
            <select
              aria-label="Select Town or City"
              value={active.id}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setSelectedDistrictId('all');
                setIdentityEditingId(null);
              }}
            >
              {citiesByFloor.map(([flNum, list]) => (
                <optgroup key={`fl-${flNum}`} label={`Floor ${flNum}F Cities`}>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {flNum}F • {c.name} ({(c.biome || 'forest').toUpperCase()})
                    </option>
                  ))}
                </optgroup>
              ))}
              {camps.length > 0 && (
                <optgroup label="Party Camps">
                  {camps.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.ownerPartyName})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <div className="dm-city-pills-row">
              {isCity ? (
                <span className="tag tag-gold">CITY</span>
              ) : (() => {
                const tier = computeSettlementTier(active);
                const meta = SETTLEMENT_TIER_META[tier];
                return (
                  <>
                    <span id="dm-settlement-tier-badge" className={`tag ${tier === 'founding_city' ? 'tag-gold' : 'tag-cyan'}`}>
                      {meta.icon} {meta.label.toUpperCase()}
                    </span>
                    {active.isSpawnCity && (
                      <span id="dm-spawn-city-badge" className="tag tag-purple">
                        🌟 NEWBIE SPAWN CITY
                      </span>
                    )}
                    {active.founderNames && active.founderNames.length > 0 && (
                      <span className="tag tag-outline">
                        Founders: {active.founderNames.join(', ')}
                      </span>
                    )}
                  </>
                );
              })()}
              {isCity && (
                <>
                  <span className="tag tag-cyan">{active.floor || 1}F</span>
                  <span className="tag tag-green">{(active.biome || 'forest').toUpperCase()}</span>
                  {activeEconomy && (
                    <>
                      <span className="tag tag-outline">Tax {activeEconomy.taxRatePct}%</span>
                      <span className="tag tag-outline">
                        {activeEconomy.standingTier} ({activeEconomy.standing >= 0 ? `+${activeEconomy.standing}` : activeEconomy.standing})
                      </span>
                    </>
                  )}
                  <span className="tag tag-outline">{activeDistricts.length} Districts</span>
                </>
              )}
              <span className="tag tag-green">
                {Object.keys(active.playerPositions || {}).length} Online
              </span>
            </div>

            <div className="dm-city-quick-actions">
              <button
                type="button"
                className={`btn btn-sm ${active.allowVisitors ? 'btn-cyan' : 'btn-outline'}`}
                onClick={() =>
                  sendAction('settlement_action', {
                    subAction: 'dm_update_settlement',
                    settlementId: active.id,
                    allowVisitors: !active.allowVisitors,
                  })
                }
              >
                {active.allowVisitors ? 'Visitors Allowed ✓' : 'Visitors Blocked'}
              </button>
              <button
                type="button"
                id="btn-dm-transport-party-here"
                className="btn btn-sm btn-cyan"
                onClick={async () => {
                  await sendAction('settlement_action', {
                    subAction: 'transport_party',
                    settlementId: active.id,
                    bannerText: `Adventurers arrived in ${active.name}!`,
                  });
                }}
              >
                🏕️ Transport Party Here
              </button>
              <button
                type="button"
                id="btn-dm-toggle-shrine"
                className={`btn btn-sm ${active.shrineUnlocked ? 'btn-gold' : 'btn-outline'}`}
                onClick={() =>
                  sendAction('settlement_action', {
                    subAction: 'dm_update_settlement',
                    settlementId: active.id,
                    shrineUnlocked: !active.shrineUnlocked,
                  })
                }
              >
                {active.shrineUnlocked ? 'Deity Shrine: UNLOCKED' : 'Deity Shrine: LOCKED'}
              </button>
              {!isCity && computeSettlementTier(active) !== 'founding_city' && (
                <button
                  type="button"
                  id="btn-dm-promote-founding"
                  className="btn btn-sm btn-gold"
                  onClick={() =>
                    sendAction('settlement_action', {
                      subAction: 'dm_promote_founding_city',
                      settlementId: active.id,
                      promoteToFoundingCity: true,
                    })
                  }
                >
                  👑 Promote to Founding City
                </button>
              )}
              {!isCity && (
                <button
                  type="button"
                  id="btn-dm-toggle-spawn-city"
                  className={`btn btn-sm ${active.isSpawnCity ? 'btn-purple' : 'btn-outline'}`}
                  onClick={() =>
                    sendAction('settlement_action', {
                      subAction: 'dm_promote_founding_city',
                      settlementId: active.id,
                      isSpawnCity: !active.isSpawnCity,
                    })
                  }
                >
                  {active.isSpawnCity ? '🌟 Newbie Spawn City: ON' : '🌟 Set as Spawn City'}
                </button>
              )}
              {active.id !== 'settlement-primary' && settlements.length > 1 && (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-outline"
                  onClick={async () => {
                    if (!window.confirm(`Delete ${active.name}?`)) return;
                    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                      subAction: 'dm_delete_settlement',
                      settlementId: active.id,
                    });
                    if (res?.ok) {
                      setSelectedId(settlements[0]?.id || 'settlement-primary');
                      pushLocalToast({ title: 'REMOVED', message: `Deleted ${active.name}.`, category: 'warning' });
                    }
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        )}

        {active && !isCity && (active.builderPacts || []).length > 0 && (() => {
          const mods = computeSettlementConstructionModifiers(active);
          return (
            <div
              id="dm-builder-pacts-bar"
              className="rpg-city-decree-bar"
              style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}
            >
              <strong>🦫 Active Builder Pacts:</strong>
              {(active.builderPacts || []).map((p) => (
                <span key={p.id} className="tag tag-green">
                  {p.allyName} ({p.allyRegion}: -{p.goldDiscountPct}% Gold{p.beatReduction > 0 ? `, -${p.beatReduction} Beat` : ''})
                </span>
              ))}
              <span className="small muted">
                Effective: -{mods.totalGoldDiscountPct}% Gold • -{mods.totalBeatReduction} Beat
              </span>
            </div>
          );
        })()}
      </section>

      {/* 4-TAB NAVIGATION */}
      <div className="dm-subtabs dm-city-tabs" role="tablist" aria-label="Towns and Cities Sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'overview'}
          className={`dm-subtab-btn ${subTab === 'overview' ? 'active' : ''}`}
          onClick={() => setSubTab('overview')}
        >
          🗺 Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'districts'}
          className={`dm-subtab-btn ${subTab === 'districts' ? 'active' : ''}`}
          onClick={() => setSubTab('districts')}
        >
          ⚒ Districts &amp; Shops
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'politics'}
          className={`dm-subtab-btn ${subTab === 'politics' ? 'active' : ''}`}
          onClick={() => setSubTab('politics')}
        >
          👑 Court &amp; Politics
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'create'}
          className={`dm-subtab-btn ${subTab === 'create' ? 'active' : ''}`}
          onClick={() => setSubTab('create')}
        >
          ✨ + Create City
        </button>
      </div>

      {/* TAB 1: OVERVIEW */}
      {subTab === 'overview' && active && (
        <div className="dm-city-two-col">
          <div className="panel">
            <div className="panel-header">
              <h3>Live 2D View — {active.name}</h3>
              <span className="tag tag-green">{Object.keys(active.playerPositions || {}).length} Online</span>
            </div>
            {isCity && activeDistricts.length > 0 && (
              <div className="dm-city-district-strip mb-xs" role="tablist" aria-label="Preview City District">
                {activeDistricts.map((d) => {
                  const curPreviewId = activeDistricts.some((x) => x.id === overviewDistrictId)
                    ? overviewDistrictId
                    : activeDistricts[0].id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={`chip-btn ${curPreviewId === d.id ? 'active' : ''}`}
                      onClick={() => setOverviewDistrictId(d.id)}
                    >
                      {CITY_DISTRICT_KIND_META[d.kind]?.icon || '🏘️'} {d.name}
                    </button>
                  );
                })}
              </div>
            )}
            <SettlementMapCanvas
              settlement={active}
              characters={state.characters}
              activeDistrictId={
                isCity
                  ? activeDistricts.find((d) => d.id === overviewDistrictId)?.id || activeDistricts[0]?.id || null
                  : null
              }
              readOnly
              onCutsceneComplete={(cutsceneId) => {
                void sendAction('settlement_action', {
                  subAction: 'complete_cutscene',
                  settlementId: active.id,
                  cutsceneId,
                });
              }}
              onSelectVisitor={(vis) => {
                setCsOpen(true);
                const agreed = Object.values(vis.votes || {}).filter((v) => v === 'accept').length;
                pushLocalToast({
                  title: vis.name.toUpperCase(),
                  message: vis.questAccepted
                    ? `Main Quest "${vis.questOffer?.title || 'Quest'}" already accepted.`
                    : `${vis.name} is awaiting party consensus (${agreed} agreed). Open Settlement Cutscenes to manage.`,
                  category: 'story',
                });
              }}
              onSelectRoyalty={(roy) => {
                const pendingCount = (roy.pendingTurnIns || []).filter((t) => !t.claimed).length;
                if (isCity) setSubTab('politics');
                pushLocalToast({
                  title: `${roy.title ? `${roy.title} ` : ''}${roy.name}`.trim().toUpperCase(),
                  message:
                    pendingCount > 0
                      ? `${pendingCount} unclaimed Royal Victory Blessing waiting for Adventurers.`
                      : `Standing: ${roy.disposition.toUpperCase()} (${roy.role}).`,
                  category: 'info',
                });
              }}
            />
          </div>

          <div className="col stack">
            <div className="panel">
              <div className="panel-header">
                <h3>{isCity ? 'City Identity & Floor' : 'Camp Identity'}</h3>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  onClick={() =>
                    identityEditingId === active.id ? setIdentityEditingId(null) : loadIdentityEditor(active)
                  }
                >
                  {identityEditingId === active.id ? 'Cancel' : 'Edit'}
                </button>
              </div>

              {identityEditingId === active.id ? (
                <form
                  className="stack-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                      subAction: 'dm_update_settlement',
                      settlementId: active.id,
                      name: editName.trim() || active.name,
                      ...(isCity
                        ? {
                            floor: editFloor,
                            biome: editBiome,
                            cultureTag: editCulture.trim(),
                            summary: editSummary.trim(),
                          }
                        : {}),
                    });
                    if (res?.ok) {
                      setIdentityEditingId(null);
                      pushLocalToast({ title: 'UPDATED', message: `Saved settings for ${editName.trim() || active.name}.`, category: 'info' });
                    }
                  }}
                >
                  <label>
                    <span>Name</span>
                    <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} />
                  </label>
                  {isCity && (
                    <>
                      <div className="dm-city-grid-2">
                        <label>
                          <span>Tower Floor</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={editFloor}
                            onChange={(e) => setEditFloor(Math.max(1, Number(e.target.value) || 1))}
                          />
                        </label>
                        <label>
                          <span>Biome</span>
                          <select value={editBiome} onChange={(e) => setEditBiome(e.target.value)}>
                            {FLOOR_THEMES.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label>
                        <span>Culture / Faction Tag</span>
                        <input type="text" value={editCulture} onChange={(e) => setEditCulture(e.target.value)} />
                      </label>
                      <label>
                        <span>City Summary</span>
                        <textarea rows={2} value={editSummary} onChange={(e) => setEditSummary(e.target.value)} />
                      </label>
                    </>
                  )}
                  <button type="submit" className="btn btn-sm btn-cyan">Save Identity</button>
                </form>
              ) : (
                <div className="stack" style={{ gap: '6px' }}>
                  {active.cultureTag && (
                    <div className="small">
                      <strong style={{ color: '#fbbf24' }}>Culture:</strong> {active.cultureTag}
                    </div>
                  )}
                  {active.summary ? (
                    <div className="small muted" style={{ lineHeight: 1.42 }}>
                      {active.summary}
                    </div>
                  ) : (
                    <div className="small muted">
                      Managed by {active.ownerPartyName}. {(active.buildings || []).length} workshops, {(active.residents || []).length} residents.
                    </div>
                  )}
                  {isCity && activeEconomy?.activeDecree && (
                    <div className="dm-city-decree-pill">
                      <strong>Active Decree:</strong> {activeEconomy.activeDecree.title} — {activeEconomy.activeDecree.effectText}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* COLLAPSIBLE SETTLEMENT CUTSCENES */}
            <details className="dm-drawer" open={csOpen} onToggle={(e) => setCsOpen((e.target as HTMLDetailsElement).open)}>
              <summary>
                <span>
                  🎬 Settlement Cutscenes ({(active.eventVisitors || []).length} Active
                  {active.activeCutscene?.status === 'staged' ? ' • 1 Staged' : ''})
                </span>
                <span className="muted small">{csOpen ? '▴' : '▾'}</span>
              </summary>
              <div className="dm-drawer-body stack-form">
                {active.activeCutscene?.status === 'staged' && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      background: 'rgba(139, 92, 246, 0.16)',
                      border: '1px solid rgba(167, 139, 250, 0.45)',
                    }}
                  >
                    <div className="small">
                      <strong style={{ color: '#ddd6fe' }}>🎭 Staged (Hidden from Adventurers):</strong>{' '}
                      <span>{active.activeCutscene.title}</span>
                    </div>
                    <button
                      type="button"
                      id="dm-present-staged-cutscene-btn"
                      className="btn btn-xs btn-gold"
                      disabled={csBusy}
                      onClick={async () => {
                        setCsBusy(true);
                        try {
                          const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                            subAction: 'present_cutscene',
                            settlementId: active.id,
                          });
                          if (res?.ok) {
                            pushLocalToast({
                              title: 'STAGED CUTSCENE PRESENTED',
                              message: `Revealed "${active.activeCutscene?.title}" to all Adventurers in ${active.name}!`,
                              category: 'story',
                            });
                          }
                        } finally {
                          setCsBusy(false);
                        }
                      }}
                    >
                      🎬 Present Staged Cutscene
                    </button>
                  </div>
                )}
                <div className="dm-city-grid-2">
                  <label>
                    <span>Preset</span>
                    <select value={csPresetId} onChange={(e) => loadCutscenePreset(e.target.value)}>
                      {SETTLEMENT_CUTSCENE_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.visitorName} ({p.questOffer?.title || p.title})
                        </option>
                      ))}
                      <option value="custom">Custom Visitor Cutscene</option>
                    </select>
                  </label>
                  <label>
                    <span>Trail FX</span>
                    <select value={csTrailFx} onChange={(e) => setCsTrailFx(e.target.value as SettlementTrailFxKind)}>
                      <option value="blood_drips">Blood Drips (Wounded)</option>
                      <option value="corruption_mist">Corruption Mist</option>
                      <option value="embers">Embers</option>
                      <option value="none">None</option>
                    </select>
                  </label>
                </div>

                <div className="dm-city-grid-2">
                  <label>
                    <span>Visitor Name</span>
                    <input type="text" value={csVisitorName} onChange={(e) => setCsVisitorName(e.target.value)} />
                  </label>
                  <label>
                    <span>Faction Tag</span>
                    <input
                      type="text"
                      placeholder="e.g. The Corruption"
                      value={csFactionTag}
                      onChange={(e) => setCsFactionTag(e.target.value)}
                    />
                  </label>
                </div>

                <label>
                  <span>Cutscene Banner Title</span>
                  <input type="text" value={csTitle} onChange={(e) => setCsTitle(e.target.value)} />
                </label>

                <label>
                  <span>Dialogue (one bubble per line)</span>
                  <textarea rows={2} value={csDialogue} onChange={(e) => setCsDialogue(e.target.value)} />
                </label>

                <div className="dm-city-grid-2">
                  <label>
                    <span>Main Quest Offer Title</span>
                    <input type="text" value={csQuestTitle} onChange={(e) => setCsQuestTitle(e.target.value)} />
                  </label>
                  <label>
                    <span>Visitor Role Title</span>
                    <input type="text" value={csVisitorTitle} onChange={(e) => setCsVisitorTitle(e.target.value)} />
                  </label>
                </div>

                <label>
                  <span>Quest Objectives (one per line)</span>
                  <textarea rows={2} value={csObjectives} onChange={(e) => setCsObjectives(e.target.value)} />
                </label>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {(() => {
                    const submitCutscene = async (subAction: 'stage_cutscene' | 'present_cutscene') => {
                      setCsBusy(true);
                      try {
                        const preset = csPresetId !== 'custom' ? getCutscenePresetById(csPresetId) : undefined;
                        const objectives = csObjectives
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        const dialogue = csDialogue
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        const res = await sendAction<{ ok?: boolean; visitor?: { name: string } }>('settlement_action', {
                          subAction,
                          settlementId: active.id,
                          presetId: csPresetId,
                          title: csTitle.trim(),
                          subtitle: csSubtitle.trim(),
                          visitorName: csVisitorName.trim(),
                          visitorTitle: csVisitorTitle.trim(),
                          trailFx: csTrailFx,
                          woundedAura: csTrailFx === 'blood_drips' || Boolean(preset?.woundedAura),
                          factionTag: csFactionTag.trim(),
                          dialogue,
                          ...(csQuestTitle.trim()
                            ? {
                                questOffer: {
                                  title: csQuestTitle.trim(),
                                  summary: preset?.questOffer?.summary || dialogue[0] || csSubtitle.trim(),
                                  factionTag: csFactionTag.trim() || undefined,
                                  objectives: objectives.length > 0 ? objectives : preset?.questOffer?.objectives || ['Speak with the visitor'],
                                  xpReward: preset?.questOffer?.xpReward ?? 250,
                                  goldReward: preset?.questOffer?.goldReward ?? 100,
                                  favorReward: preset?.questOffer?.favorReward ?? 1,
                                },
                              }
                            : {}),
                        });
                        if (res?.ok) {
                          pushLocalToast(
                            subAction === 'stage_cutscene'
                              ? {
                                  title: 'CUTSCENE STAGED',
                                  message: `Prepared "${csTitle.trim() || 'Cutscene'}" in ${active.name} (hidden from Adventurers until presented).`,
                                  category: 'info',
                                }
                              : {
                                  title: 'CUTSCENE PRESENTED',
                                  message: `${csVisitorName.trim() || 'Visitor'} now enters ${active.name} for all Adventurers!`,
                                  category: 'story',
                                },
                          );
                        }
                      } finally {
                        setCsBusy(false);
                      }
                    };
                    return (
                      <>
                        <button
                          type="button"
                          id="dm-stage-cutscene-btn"
                          className="btn btn-sm btn-outline"
                          disabled={csBusy}
                          onClick={() => void submitCutscene('stage_cutscene')}
                        >
                          🎭 Stage Hidden
                        </button>
                        <button
                          type="button"
                          id="dm-present-cutscene-btn"
                          className="btn btn-sm btn-gold"
                          disabled={csBusy}
                          onClick={() => void submitCutscene('present_cutscene')}
                        >
                          {csBusy ? 'Working...' : '🎬 Present Cutscene to Party'}
                        </button>
                      </>
                    );
                  })()}
                </div>

                {(active.eventVisitors || []).length > 0 && (
                  <div className="stack" style={{ marginTop: '6px', paddingTop: '8px', borderTop: '1px solid rgba(148,163,184,0.2)' }}>
                    <strong className="small">Active Settlement Visitors</strong>
                    {(active.eventVisitors || []).map((vis) => {
                      const agreeCount = Object.values(vis.votes || {}).filter((v) => v === 'accept').length;
                      return (
                        <div
                          key={vis.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            background: 'rgba(15, 23, 42, 0.72)',
                            border: '1px solid rgba(239,68,68,0.3)',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <strong className="small" style={{ color: '#fecaca' }}>{vis.name}</strong>
                            <div className="small muted">
                              {vis.questAccepted ? '✓ Main Quest Accepted' : `${agreeCount} Agreed so far`}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {!vis.questAccepted && vis.questOffer && (
                              <button
                                type="button"
                                className="btn btn-xs btn-gold"
                                onClick={async () => {
                                  const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                                    subAction: 'vote_visitor_quest',
                                    settlementId: active.id,
                                    visitorId: vis.id,
                                    forceAccept: true,
                                  });
                                  if (res?.ok) {
                                    pushLocalToast({
                                      title: 'QUEST ACTIVATED',
                                      message: `Accepted "${vis.questOffer?.title}" for the party.`,
                                      category: 'story',
                                    });
                                  }
                                }}
                              >
                                ✓ Accept Quest for Party
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              onClick={async () => {
                                await sendAction('settlement_action', {
                                  subAction: 'dismiss_visitor',
                                  settlementId: active.id,
                                  visitorId: vis.id,
                                });
                              }}
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </details>

            {/* COLLAPSIBLE CREATE PARTY CAMP */}
            <details className="dm-drawer" open={campOpen} onToggle={(e) => setCampOpen((e.target as HTMLDetailsElement).open)}>
              <summary>
                <span>⛺ Create Additional Party Camp</span>
                <span className="muted small">{campOpen ? '▴' : '▾'}</span>
              </summary>
              <form
                className="dm-drawer-body stack-form"
                onSubmit={async (ev) => {
                  ev.preventDefault();
                  if (!newCampName.trim()) return;
                  const res = await sendAction<{ ok?: boolean; settlement?: Settlement }>('settlement_action', {
                    subAction: 'dm_create_settlement',
                    name: newCampName.trim(),
                    ownerPartyName: newCampParty.trim() || 'Second Party',
                    allowVisitors: true,
                  });
                  if (res?.ok && res.settlement?.id) {
                    setSelectedId(res.settlement.id);
                    setNewCampName('');
                    setNewCampParty('');
                    setCampOpen(false);
                    pushLocalToast({ title: 'SETTLEMENT CREATED', message: 'Created new party settlement.', category: 'loot' });
                  }
                }}
              >
                <div className="dm-city-grid-2">
                  <label>
                    <span>New Settlement Name</span>
                    <input type="text" placeholder="e.g. Bastion Two" value={newCampName} onChange={(e) => setNewCampName(e.target.value)} />
                  </label>
                  <label>
                    <span>Owner Party Name</span>
                    <input type="text" placeholder="e.g. Party Bravo" value={newCampParty} onChange={(e) => setNewCampParty(e.target.value)} />
                  </label>
                </div>
                <button type="submit" className="btn btn-sm btn-outline">+ Create Settlement for Another Party</button>
              </form>
            </details>
          </div>
        </div>
      )}

      {/* TAB 2: DISTRICTS & SHOPS */}
      {subTab === 'districts' && active && (
        <div className="col stack">
          {isCity && (
            <section className="panel">
              <div className="panel-header">
                <h3>City Districts ({activeDistricts.length})</h3>
                <button
                  type="button"
                  className="btn btn-xs btn-cyan"
                  onClick={() => setAddDistOpen((v) => !v)}
                >
                  {addDistOpen ? 'Close' : '+ Add District'}
                </button>
              </div>

              <div className="dm-city-district-strip" role="tablist" aria-label="City Districts">
                <button
                  type="button"
                  className={`chip-btn ${selectedDistrictId === 'all' ? 'active' : ''}`}
                  onClick={() => setSelectedDistrictId('all')}
                >
                  All Districts
                </button>
                {activeDistricts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`chip-btn ${selectedDistrictId === d.id ? 'active' : ''}`}
                    onClick={() => setSelectedDistrictId(d.id)}
                  >
                    {CITY_DISTRICT_KIND_META[d.kind]?.icon || '🏘️'} {d.name}
                    {!d.unlocked ? ' 🔒' : ''}
                  </button>
                ))}
              </div>

              {selectedDistrictId !== 'all' && (() => {
                const dist = activeDistricts.find((d) => d.id === selectedDistrictId);
                if (!dist) return null;
                return (
                  <div className="dm-city-district-detail mt-xs">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <strong>{dist.name}</strong>
                        <span className="tag tag-outline">{CITY_DISTRICT_KIND_META[dist.kind]?.label || dist.kind}</span>
                        <span className={`tag ${dist.unlocked ? 'tag-green' : 'tag-crimson'}`}>
                          {dist.unlocked ? 'Open' : 'Locked'}
                        </span>
                      </div>
                      {dist.description && <div className="small muted" style={{ marginTop: '2px' }}>{dist.description}</div>}
                    </div>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-xs btn-outline"
                        onClick={() =>
                          sendAction('settlement_action', {
                            subAction: 'dm_update_district',
                            settlementId: active.id,
                            districtId: dist.id,
                            unlocked: !dist.unlocked,
                          })
                        }
                      >
                        {dist.unlocked ? 'Lock' : 'Unlock'}
                      </button>
                      {activeDistricts.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={async () => {
                            const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                              subAction: 'dm_remove_district',
                              settlementId: active.id,
                              districtId: dist.id,
                            });
                            if (res?.ok) setSelectedDistrictId('all');
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {addDistOpen && (
                <form
                  className="stack-form mt-xs"
                  style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!distName.trim()) return;
                    const res = await sendAction<{ ok?: boolean; district?: CityDistrict }>('settlement_action', {
                      subAction: 'dm_add_district',
                      settlementId: active.id,
                      name: distName.trim(),
                      kind: distKind,
                      description: distDesc.trim(),
                    });
                    if (res?.ok) {
                      setDistName('');
                      setDistDesc('');
                      setAddDistOpen(false);
                      if (res.district?.id) setSelectedDistrictId(res.district.id);
                    }
                  }}
                >
                  <div className="dm-city-grid-2">
                    <label>
                      <span>District Name</span>
                      <input type="text" placeholder="e.g. Emerald Docks" value={distName} onChange={(e) => setDistName(e.target.value)} />
                    </label>
                    <label>
                      <span>District Type</span>
                      <select value={distKind} onChange={(e) => setDistKind(e.target.value as CityDistrictKind)}>
                        <option value="royal_court">Royal Court</option>
                        <option value="artisan_quarter">Artisan Quarter</option>
                        <option value="market_plaza">Market Plaza</option>
                        <option value="guild_ward">Guild &amp; Tavern Ward</option>
                        <option value="residential">Citizen Quarter</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    <span>Description</span>
                    <input type="text" placeholder="Short scene description for Adventurers..." value={distDesc} onChange={(e) => setDistDesc(e.target.value)} />
                  </label>
                  <button type="submit" className="btn btn-sm btn-cyan">+ Add District</button>
                </form>
              )}
            </section>
          )}

          <div className="dm-city-two-col">
            {/* WORKSHOPS & BUILDINGS */}
            <section className="panel">
              <div className="panel-header">
                <h3>Workshops &amp; Buildings</h3>
                <span className="tag tag-gold">{(active.buildings || []).length} Built</span>
              </div>
              <div className="list-stack">
                {filteredBuildings.map((bType) => {
                  const bp = BUILDING_BLUEPRINTS[bType];
                  const b = (active.buildings || []).find((item) => item.type === bType);
                  const constructing = b && (b.status === 'under_construction' || b.status === 'upgrading');
                  const distLabel = isCity && b?.districtId
                    ? activeDistricts.find((d) => d.id === b.districtId)?.name
                    : null;
                  return (
                    <div key={bType} className="item-card">
                      <div className="item-card-top">
                        <div>
                          <strong>
                            {bp.name} {b ? `(Lv ${b.level}${b.targetLevel > b.level ? ` → ${b.targetLevel}` : ''})` : '(Not Built)'}
                          </strong>
                          <div className="small muted">
                            {b
                              ? `Status: ${b.status} • ${b.beatsCompleted}/${b.beatsRequired} Beats${distLabel ? ` • ${distLabel}` : ''}`
                              : 'Empty plot ready to establish'}
                          </div>
                        </div>
                        <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                          {!b && (
                            <>
                              <button type="button" className="btn btn-xs btn-cyan" onClick={() => void handleSetBuilding(bType, 1)}>+ Lv 1</button>
                              <button type="button" className="btn btn-xs btn-outline" onClick={() => void handleSetBuilding(bType, 2)}>+ Lv 2</button>
                              <button type="button" className="btn btn-xs btn-outline" onClick={() => void handleSetBuilding(bType, 3)}>+ Lv 3</button>
                            </>
                          )}
                          {b && constructing && (
                            <>
                              <button
                                type="button"
                                className="btn btn-xs btn-outline"
                                onClick={() =>
                                  sendAction('settlement_action', {
                                    subAction: 'dm_advance_building',
                                    settlementId: active.id,
                                    buildingType: b.type,
                                  })
                                }
                              >
                                +1 Beat
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-gold"
                                onClick={() =>
                                  sendAction('settlement_action', {
                                    subAction: 'dm_advance_building',
                                    settlementId: active.id,
                                    buildingType: b.type,
                                    completeNow: true,
                                  })
                                }
                              >
                                Finish Now
                              </button>
                            </>
                          )}
                          {b && b.status === 'active' && b.level < 3 && (
                            <button type="button" className="btn btn-xs btn-gold" onClick={() => void handleSetBuilding(bType, b.level + 1)}>
                              +1 Lv
                            </button>
                          )}
                          {b && (
                            <button type="button" className="btn btn-xs btn-danger-outline" onClick={() => void handleRemoveBuilding(bType)}>
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* RESIDENT NPCS */}
            <section className="panel">
              <div className="panel-header">
                <h3>Resident NPCs</h3>
                <span className="tag tag-cyan">{filteredResidents.length} Shown</span>
              </div>
              {filteredResidents.length === 0 ? (
                <div className="muted small">No resident NPCs in this view yet.</div>
              ) : (
                <div className="list-stack">
                  {filteredResidents.map((r) => {
                    const distNameBadge = isCity && r.districtId
                      ? activeDistricts.find((d) => d.id === r.districtId)?.name
                      : null;
                    return (
                      <div key={r.id} className="item-card">
                        <div className="item-card-top">
                          <div>
                            <strong>{r.name}</strong>{' '}
                            <span className="tag tag-outline">{r.role}</span>
                            {distNameBadge && <span className="tag tag-cyan" style={{ marginLeft: '4px' }}>{distNameBadge}</span>}
                            {r.dialogue && <div className="small muted" style={{ marginTop: '3px' }}>&ldquo;{r.dialogue}&rdquo;</div>}
                          </div>
                          <button
                            type="button"
                            className="btn btn-xs btn-danger-outline"
                            onClick={() =>
                              sendAction('settlement_action', {
                                subAction: 'dm_remove_resident',
                                settlementId: active.id,
                                residentId: r.id,
                              })
                            }
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <form
                className="stack-form mt-sm"
                style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}
                onSubmit={async (ev) => {
                  ev.preventDefault();
                  if (!resName.trim()) return;
                  const targetDist = resDistrictId || (selectedDistrictId !== 'all' ? selectedDistrictId : activeDistricts[0]?.id);
                  const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                    subAction: 'dm_add_resident',
                    settlementId: active.id,
                    name: resName.trim(),
                    role: resRole,
                    dialogue: resDialogue.trim(),
                    ...(isCity && targetDist ? { districtId: targetDist } : {}),
                  });
                  if (res?.ok) {
                    setResName('');
                    setResDialogue('');
                    pushLocalToast({ title: 'RESIDENT ADDED', message: `Added ${resName.trim()} to ${active.name}.`, category: 'info' });
                  }
                }}
              >
                <div className="dm-city-grid-2">
                  <label>
                    <span>Resident NPC Name</span>
                    <input type="text" placeholder="e.g. Master Orin" value={resName} onChange={(e) => setResName(e.target.value)} />
                  </label>
                  <label>
                    <span>Workshop Role</span>
                    <select value={resRole} onChange={(e) => setResRole(e.target.value as SettlementNpcRole)}>
                      <option value="blacksmith">Blacksmith (Forge)</option>
                      <option value="alchemist">Alchemist (Lab)</option>
                      <option value="enchanter">Enchanter (Arcane Study)</option>
                      <option value="innkeeper">Innkeeper (Sanctuary Inn)</option>
                      <option value="oracle">Oracle (Deity Shrine)</option>
                      <option value="merchant">Merchant (Camp Shop)</option>
                      <option value="villager">Villager / Citizen</option>
                    </select>
                  </label>
                </div>
                {isCity && activeDistricts.length > 0 && (
                  <label>
                    <span>District</span>
                    <select
                      value={resDistrictId || (selectedDistrictId !== 'all' ? selectedDistrictId : activeDistricts[0]?.id)}
                      onChange={(e) => setResDistrictId(e.target.value)}
                    >
                      {activeDistricts.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  <span>Dialogue (Optional)</span>
                  <input type="text" placeholder="Greeting when Adventurers talk to this NPC..." value={resDialogue} onChange={(e) => setResDialogue(e.target.value)} />
                </label>
                <button type="submit" className="btn btn-sm btn-cyan">+ Add Resident NPC</button>
              </form>
            </section>
          </div>
          <MerchantShopPanel settlement={active} isDm />
        </div>
      )}

      {/* TAB 3: COURT & POLITICS */}
      {subTab === 'politics' && active && (
        !isCity ? (
          <section className="panel">
            <div className="rpg-town-empty">
              <strong>Party Camp — No Royal Court</strong>
              <div className="small muted">
                Royalties, Tax Rates, Royal Decrees, and Inter-City Diplomacy belong to Biome Cities. Create a Biome City on any Tower floor to manage world politics.
              </div>
              <button type="button" className="btn btn-sm btn-gold mt-xs" onClick={() => setSubTab('create')}>
                ✨ + Create Biome City
              </button>
            </div>
          </section>
        ) : (
          <div className="dm-city-two-col">
            {/* ECONOMY, STANDING & ROYAL DECREES */}
            <section className="panel">
              <div className="panel-header">
                <h3>Economy &amp; Royal Decrees</h3>
                <span className="tag tag-gold">Price ×{effectivePriceMult.toFixed(2)}</span>
              </div>

              <div className="dm-city-econ-grid">
                <div className="dm-city-stat-box">
                  <div className="small muted">City Tax Rate</div>
                  <div className="dm-city-stepper">
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() =>
                        sendAction('settlement_action', {
                          subAction: 'dm_update_city_economy',
                          settlementId: active.id,
                          taxRatePct: Math.max(0, (activeEconomy?.taxRatePct ?? 10) - 5),
                        })
                      }
                    >
                      -5%
                    </button>
                    <strong>{activeEconomy?.taxRatePct ?? 10}%</strong>
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() =>
                        sendAction('settlement_action', {
                          subAction: 'dm_update_city_economy',
                          settlementId: active.id,
                          taxRatePct: Math.min(50, (activeEconomy?.taxRatePct ?? 10) + 5),
                        })
                      }
                    >
                      +5%
                    </button>
                  </div>
                </div>

                <div className="dm-city-stat-box">
                  <div className="small muted">Party Standing</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong>{activeEconomy?.standingTier || 'Neutral'}</strong>
                    <span className="tag tag-cyan">
                      {(activeEconomy?.standing ?? 0) >= 0 ? `+${activeEconomy?.standing ?? 0}` : activeEconomy?.standing}
                    </span>
                  </div>
                  <div className="btn-row mt-xs">
                    {[-25, -10, 10, 25].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        className="btn btn-xs btn-outline"
                        onClick={() =>
                          sendAction('settlement_action', {
                            subAction: 'dm_update_city_economy',
                            settlementId: active.id,
                            standing: (activeEconomy?.standing ?? 0) + delta,
                          })
                        }
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="dm-city-grid-2 mt-xs">
                <label>
                  <span>Prosperity</span>
                  <select
                    value={activeEconomy?.prosperity || 'Stable'}
                    onChange={(e) =>
                      sendAction('settlement_action', {
                        subAction: 'dm_update_city_economy',
                        settlementId: active.id,
                        prosperity: e.target.value as CityProsperity,
                      })
                    }
                  >
                    <option value="Struggling">Struggling</option>
                    <option value="Stable">Stable</option>
                    <option value="Prosperous">Prosperous</option>
                    <option value="Opulent">Opulent</option>
                  </select>
                </label>

                <label>
                  <span>Treasury Gold ({activeEconomy?.treasuryGold ?? 0}G)</span>
                  <div className="btn-row" style={{ flexWrap: 'nowrap' }}>
                    <input
                      type="number"
                      min={0}
                      placeholder={String(activeEconomy?.treasuryGold ?? 800)}
                      value={treasuryDraft}
                      onChange={(e) => setTreasuryDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-xs btn-cyan"
                      onClick={() => {
                        const val = Number(treasuryDraft);
                        if (!Number.isFinite(val)) return;
                        void sendAction('settlement_action', {
                          subAction: 'dm_update_city_economy',
                          settlementId: active.id,
                          treasuryGold: Math.max(0, val),
                        });
                        setTreasuryDraft('');
                      }}
                    >
                      Set
                    </button>
                  </div>
                </label>
              </div>

              <div className="mt-sm" style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                <div className="small" style={{ fontWeight: 700, marginBottom: '6px' }}>
                  Active Royal Decree
                </div>
                {activeEconomy?.activeDecree ? (
                  <div className="dm-city-decree-pill" style={{ marginBottom: '8px' }}>
                    <div>
                      <strong>{activeEconomy.activeDecree.title}</strong>
                      <div className="small muted">{activeEconomy.activeDecree.effectText}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-xs btn-danger-outline"
                      onClick={() =>
                        sendAction('settlement_action', {
                          subAction: 'dm_update_city_economy',
                          settlementId: active.id,
                          clearDecree: true,
                        })
                      }
                    >
                      Revoke
                    </button>
                  </div>
                ) : (
                  <div className="small muted" style={{ marginBottom: '8px' }}>No active royal decree.</div>
                )}

                <div className="demo-chips">
                  {ROYAL_DECREE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`chip-btn ${activeEconomy?.activeDecree?.title === preset.title ? 'active' : ''}`}
                      onClick={() =>
                        sendAction('settlement_action', {
                          subAction: 'dm_update_city_economy',
                          settlementId: active.id,
                          activeDecree: preset,
                        })
                      }
                    >
                      📜 {preset.title}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* ROYALTIES & INTER-CITY RELATIONS */}
            <div className="col stack">
              <section className="panel">
                <div className="panel-header">
                  <h3>Royal Court &amp; Nobles ({activeRoyalties.length})</h3>
                </div>
                {activeRoyalties.length === 0 ? (
                  <div className="muted small">No royalties assigned yet.</div>
                ) : (
                  <div className="list-stack">
                    {activeRoyalties.map((roy) => {
                      const distLabel = activeDistricts.find((d) => d.id === roy.districtId)?.name;
                      const nextDisp =
                        DISPOSITION_ORDER[(DISPOSITION_ORDER.indexOf(roy.disposition) + 1) % DISPOSITION_ORDER.length];
                      return (
                        <div key={roy.id} className="item-card">
                          <div className="item-card-top">
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                <strong>{roy.title} {roy.name}</strong>
                                <span className={`tag ${getDispositionTagClass(roy.disposition)}`}>
                                  {roy.disposition.toUpperCase()}
                                </span>
                                {roy.house && <span className="tag tag-outline">{roy.house}</span>}
                                {distLabel && <span className="tag tag-cyan">{distLabel}</span>}
                              </div>
                              {roy.dialogue && (
                                <div className="small muted" style={{ marginTop: '3px' }}>&ldquo;{roy.dialogue}&rdquo;</div>
                              )}
                            </div>
                            <div className="btn-row">
                              <button
                                type="button"
                                className="btn btn-xs btn-outline"
                                onClick={() =>
                                  sendAction('settlement_action', {
                                    subAction: 'dm_update_royalty',
                                    settlementId: active.id,
                                    royaltyId: roy.id,
                                    disposition: nextDisp,
                                  })
                                }
                              >
                                Mood → {nextDisp}
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-danger-outline"
                                onClick={() =>
                                  sendAction('settlement_action', {
                                    subAction: 'dm_remove_royalty',
                                    settlementId: active.id,
                                    royaltyId: roy.id,
                                  })
                                }
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form
                  className="stack-form mt-sm"
                  style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!royName.trim()) return;
                    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                      subAction: 'dm_add_royalty',
                      settlementId: active.id,
                      name: royName.trim(),
                      title: royTitle.trim() || 'Noble',
                      house: royHouse.trim(),
                      role: royRole,
                      disposition: royDisp,
                      dialogue: royDialogue.trim(),
                      districtId: royDistrictId || activeDistricts[0]?.id,
                    });
                    if (res?.ok) {
                      setRoyName('');
                      setRoyTitle('');
                      setRoyHouse('');
                      setRoyDialogue('');
                    }
                  }}
                >
                  <div className="dm-city-grid-2">
                    <label>
                      <span>Royalty Name</span>
                      <input type="text" placeholder="e.g. King Leonar" value={royName} onChange={(e) => setRoyName(e.target.value)} />
                    </label>
                    <label>
                      <span>Title</span>
                      <input type="text" placeholder="e.g. Animal King" value={royTitle} onChange={(e) => setRoyTitle(e.target.value)} />
                    </label>
                  </div>
                  <div className="dm-city-grid-2">
                    <label>
                      <span>Role</span>
                      <select value={royRole} onChange={(e) => setRoyRole(e.target.value as CityRoyaltyRole)}>
                        <option value="monarch">Monarch</option>
                        <option value="warlord">Warlord</option>
                        <option value="advisor">Advisor</option>
                        <option value="noble">Noble</option>
                        <option value="guildmaster">Guildmaster</option>
                      </select>
                    </label>
                    <label>
                      <span>Disposition</span>
                      <select value={royDisp} onChange={(e) => setRoyDisp(e.target.value as CityDisposition)}>
                        <option value="allied">Allied</option>
                        <option value="friendly">Friendly</option>
                        <option value="neutral">Neutral</option>
                        <option value="hostile">Hostile</option>
                      </select>
                    </label>
                  </div>
                  <div className="dm-city-grid-2">
                    <label>
                      <span>House / Faction</span>
                      <input type="text" placeholder="e.g. Crown of the Wilds" value={royHouse} onChange={(e) => setRoyHouse(e.target.value)} />
                    </label>
                    <label>
                      <span>District</span>
                      <select value={royDistrictId || activeDistricts[0]?.id || ''} onChange={(e) => setRoyDistrictId(e.target.value)}>
                        {activeDistricts.map((d) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    <span>Audience Dialogue</span>
                    <input type="text" placeholder="What this ruler says to Adventurers..." value={royDialogue} onChange={(e) => setRoyDialogue(e.target.value)} />
                  </label>
                  <button type="submit" className="btn btn-sm btn-gold">+ Add Royalty</button>
                </form>
              </section>

              {/* INTER-CITY RELATIONS */}
              <section className="panel">
                <div className="panel-header">
                  <h3>Inter-City Relations ({activeRelations.length})</h3>
                </div>
                {activeRelations.length === 0 ? (
                  <div className="muted small">No diplomatic or war treaties recorded yet.</div>
                ) : (
                  <div className="list-stack">
                    {activeRelations.map((rel) => {
                      const target = settlements.find((s) => s.id === rel.targetSettlementId);
                      return (
                        <div key={rel.targetSettlementId} className="item-card">
                          <div className="item-card-top">
                            <div>
                              <strong>{target ? `${target.floor ? `${target.floor}F • ` : ''}${target.name}` : rel.targetSettlementId}</strong>{' '}
                              <span className={`tag ${getRelationTagClass(rel.status)}`}>
                                {rel.status.replace('_', ' ').toUpperCase()}
                              </span>
                              {rel.note && <div className="small muted" style={{ marginTop: '2px' }}>{rel.note}</div>}
                            </div>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              onClick={() =>
                                sendAction('settlement_action', {
                                  subAction: 'dm_remove_city_relation',
                                  settlementId: active.id,
                                  targetSettlementId: rel.targetSettlementId,
                                })
                              }
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {otherSettlements.length > 0 && (
                  <form
                    className="stack-form mt-sm"
                    style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const chosenTarget = relTargetId || otherSettlements[0]?.id;
                      if (!chosenTarget) return;
                      const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                        subAction: 'dm_upsert_city_relation',
                        settlementId: active.id,
                        targetSettlementId: chosenTarget,
                        status: relStatus,
                        note: relNote.trim(),
                        bidirectional: relBidirectional,
                      });
                      if (res?.ok) {
                        setRelNote('');
                      }
                    }}
                  >
                    <div className="dm-city-grid-2">
                      <label>
                        <span>Target City / Settlement</span>
                        <select value={relTargetId || otherSettlements[0]?.id || ''} onChange={(e) => setRelTargetId(e.target.value)}>
                          {otherSettlements.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.kind === 'city' ? `${s.floor || 1}F • ` : ''}{s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Standing</span>
                        <select value={relStatus} onChange={(e) => setRelStatus(e.target.value as CityRelationStatus)}>
                          <option value="allied">Allied</option>
                          <option value="neutral">Neutral</option>
                          <option value="rival">Rival</option>
                          <option value="at_war">At War</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      <span>Diplomatic / Story Note</span>
                      <input
                        type="text"
                        placeholder="e.g. Animal King demands the defeat of Boarhold's tyrant!"
                        value={relNote}
                        onChange={(e) => setRelNote(e.target.value)}
                      />
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', flexDirection: 'row' }}>
                      <input
                        type="checkbox"
                        checked={relBidirectional}
                        onChange={(e) => setRelBidirectional(e.target.checked)}
                        style={{ width: 'auto' }}
                      />
                      <span className="small">Mirror relation on both cities</span>
                    </label>
                    <button type="submit" className="btn btn-sm btn-cyan">Save Relation</button>
                  </form>
                )}
              </section>

              {/* NOBLE FACTIONS & INFLUENCE */}
              <section className="panel">
                <div className="panel-header">
                  <h3>Noble Factions &amp; Influence ({(active.factions || []).length})</h3>
                  <span className="tag tag-outline">Internal Politics</span>
                </div>
                {(active.factions || []).length === 0 ? (
                  <div className="muted small">No noble factions recorded yet.</div>
                ) : (
                  <div className="list-stack">
                    {(active.factions || []).map((fac) => (
                      <div key={fac.id} className="item-card">
                        <div className="item-card-top">
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                              <strong>{fac.name}</strong>
                              <span className="tag tag-outline">{fac.stance.toUpperCase()}</span>
                              <span className="tag tag-gold">{fac.influence}% Influence</span>
                            </div>
                            <div className="small muted" style={{ marginTop: '2px' }}>
                              Led by <strong>{fac.leaderName}</strong>{fac.agenda ? ` — ${fac.agenda}` : ''}
                            </div>
                          </div>
                          <div className="btn-row" style={{ gap: '4px' }}>
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              onClick={() =>
                                sendAction('settlement_action', {
                                  subAction: 'dm_upsert_faction',
                                  settlementId: active.id,
                                  factionId: fac.id,
                                  influenceDelta: -10,
                                })
                              }
                            >
                              -10%
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-cyan"
                              onClick={() =>
                                sendAction('settlement_action', {
                                  subAction: 'dm_upsert_faction',
                                  settlementId: active.id,
                                  factionId: fac.id,
                                  influenceDelta: 10,
                                })
                              }
                            >
                              +10%
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              onClick={() =>
                                sendAction('settlement_action', {
                                  subAction: 'dm_remove_faction',
                                  settlementId: active.id,
                                  factionId: fac.id,
                                })
                              }
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  className="stack-form mt-sm"
                  style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!facName.trim()) return;
                    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                      subAction: 'dm_upsert_faction',
                      settlementId: active.id,
                      name: facName.trim(),
                      leaderName: facLeader.trim() || 'House Council',
                      stance: facStance,
                      influence: 40,
                      agenda: facAgenda.trim(),
                    });
                    if (res?.ok) {
                      setFacName('');
                      setFacLeader('');
                      setFacAgenda('');
                    }
                  }}
                >
                  <div className="dm-city-grid-2">
                    <label>
                      <span>Faction Name</span>
                      <input type="text" placeholder="e.g. Timber Merchant Guild" value={facName} onChange={(e) => setFacName(e.target.value)} />
                    </label>
                    <label>
                      <span>Leader</span>
                      <input type="text" placeholder="e.g. Lady Briar" value={facLeader} onChange={(e) => setFacLeader(e.target.value)} />
                    </label>
                  </div>
                  <div className="dm-city-grid-2">
                    <label>
                      <span>Stance</span>
                      <select value={facStance} onChange={(e) => setFacStance(e.target.value as CityFactionStance)}>
                        <option value="loyalist">Loyalist</option>
                        <option value="mercantile">Mercantile</option>
                        <option value="militarist">Militarist</option>
                        <option value="mystic">Mystic</option>
                      </select>
                    </label>
                    <label>
                      <span>Agenda</span>
                      <input type="text" placeholder="Faction's political goal..." value={facAgenda} onChange={(e) => setFacAgenda(e.target.value)} />
                    </label>
                  </div>
                  <button type="submit" className="btn btn-sm btn-outline">+ Add Noble Faction</button>
                </form>
              </section>

              {/* CITY QUESTS & ROYAL COMMISSIONS */}
              <section className="panel card-glow-gold">
                <div className="panel-header">
                  <h3>City Quests &amp; Royal Commissions ({(active.quests || []).length})</h3>
                  <span className="tag tag-gold">Story Beat Links</span>
                </div>

                {(active.quests || []).length === 0 ? (
                  <div className="muted small">No quests posted in {active.name} yet.</div>
                ) : (
                  <div className="list-stack">
                    {(active.quests || []).map((q) => {
                      const targetCity = q.targetSettlementId
                        ? settlements.find((s) => s.id === q.targetSettlementId)
                        : undefined;
                      const acceptedNames = (q.acceptedBy || [])
                        .map((cid) => state?.characters?.[cid]?.name || cid)
                        .filter(Boolean);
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
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                <strong>{q.title}</strong>
                                <span className={`tag ${statusTag}`}>{q.status.toUpperCase()}</span>
                                <span className="tag tag-outline">{q.questType.replace('_', ' ').toUpperCase()}</span>
                                {targetCity && (
                                  <span className="tag tag-crimson">
                                    ⚔ {targetCity.floor ? `${targetCity.floor}F ` : ''}{targetCity.name}
                                  </span>
                                )}
                              </div>
                              <div className="small muted" style={{ marginTop: '3px' }}>
                                From <strong>{q.giverName}</strong> • {q.rewardGold}G • {q.rewardXp} XP •{' '}
                                {q.rewardStanding >= 0 ? `+${q.rewardStanding}` : q.rewardStanding} Standing
                              </div>
                              {q.summary && (
                                <div className="small" style={{ marginTop: '3px', color: '#cbd5e1' }}>
                                  {q.summary}
                                </div>
                              )}
                              {acceptedNames.length > 0 && (
                                <div className="small" style={{ marginTop: '3px', color: '#38bdf8' }}>
                                  Accepted by: {acceptedNames.join(', ')}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="btn-row mt-xs" style={{ flexWrap: 'wrap', gap: '6px' }}>
                            {q.linkedBeatId ? (
                              <button
                                type="button"
                                className="btn btn-xs btn-cyan"
                                onClick={() => setActiveBeatDetailId(q.linkedBeatId!)}
                              >
                                📖 Open Linked Beat
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-xs btn-gold"
                                onClick={async () => {
                                  const res = await sendAction<{ ok?: boolean; beat?: StoryBeat }>('settlement_action', {
                                    subAction: 'dm_launch_quest_beat',
                                    settlementId: active.id,
                                    questId: q.id,
                                  });
                                  if (res?.ok && res.beat?.id) {
                                    pushLocalToast({
                                      title: 'STORY BEAT CREATED',
                                      message: `Launched "${res.beat.title}" on ${res.beat.floor}F.`,
                                      category: 'loot',
                                    });
                                    setActiveBeatDetailId(res.beat.id);
                                  }
                                }}
                              >
                                ⚡ Launch Story Beat
                              </button>
                            )}
                            {q.status !== 'completed' && (
                              <button
                                type="button"
                                className="btn btn-xs btn-cyan"
                                onClick={async () => {
                                  const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                                    subAction: 'dm_update_quest_status',
                                    settlementId: active.id,
                                    questId: q.id,
                                    status: 'completed',
                                  });
                                  if (res?.ok) {
                                    pushLocalToast({
                                      title: 'QUEST COMPLETED',
                                      message: `Awarded rewards for "${q.title}".`,
                                      category: 'loot',
                                    });
                                  }
                                }}
                              >
                                ✓ Complete
                              </button>
                            )}
                            {q.status !== 'failed' && q.status !== 'completed' && (
                              <button
                                type="button"
                                className="btn btn-xs btn-outline"
                                onClick={() =>
                                  sendAction('settlement_action', {
                                    subAction: 'dm_update_quest_status',
                                    settlementId: active.id,
                                    questId: q.id,
                                    status: 'failed',
                                  })
                                }
                              >
                                ✗ Fail
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-xs btn-danger-outline"
                              onClick={() =>
                                sendAction('settlement_action', {
                                  subAction: 'dm_delete_quest',
                                  settlementId: active.id,
                                  questId: q.id,
                                })
                              }
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form
                  className="stack-form mt-sm"
                  style={{ borderTop: '1px solid var(--border)', paddingTop: '10px' }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!questTitle.trim()) return;
                    const defaultGiverVal = activeRoyalties[0]
                      ? `royalty:${activeRoyalties[0].title} ${activeRoyalties[0].name}`
                      : 'board:City Quest Board';
                    const rawVal = questGiverValue || defaultGiverVal;
                    const sepIdx = rawVal.indexOf(':');
                    const gType = (sepIdx > 0 ? rawVal.slice(0, sepIdx) : 'board') as CityQuest['giverType'];
                    const gName = sepIdx > 0 ? rawVal.slice(sepIdx + 1) : rawVal;

                    const res = await sendAction<{ ok?: boolean }>('settlement_action', {
                      subAction: 'dm_create_quest',
                      settlementId: active.id,
                      title: questTitle.trim(),
                      questType,
                      giverType: gType,
                      giverName: gName,
                      districtId: questDistrictId || activeDistricts[0]?.id,
                      ...(questTargetCityId ? { targetSettlementId: questTargetCityId } : {}),
                      summary: questSummary.trim(),
                      rewardGold: questGold,
                      rewardXp: questXp,
                      rewardStanding: questStanding,
                    });
                    if (res?.ok) {
                      setQuestTitle('');
                      setQuestSummary('');
                      pushLocalToast({ title: 'QUEST POSTED', message: `Posted "${questTitle.trim()}" in ${active.name}.`, category: 'loot' });
                    }
                  }}
                >
                  <div className="dm-city-grid-2">
                    <label>
                      <span>Quest Title</span>
                      <input
                        type="text"
                        placeholder="e.g. Topple the Evil Pig Warlord"
                        value={questTitle}
                        onChange={(e) => setQuestTitle(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Quest Type</span>
                      <select value={questType} onChange={(e) => setQuestType(e.target.value as CityQuest['questType'])}>
                        <option value="royal_commission">👑 Royal Commission</option>
                        <option value="bounty">⚔ Bounty</option>
                        <option value="delivery">📦 Delivery</option>
                        <option value="diplomacy">🕊 Diplomacy</option>
                      </select>
                    </label>
                  </div>

                  <div className="dm-city-grid-2">
                    <label>
                      <span>Quest Giver</span>
                      <select
                        value={
                          questGiverValue ||
                          (activeRoyalties[0]
                            ? `royalty:${activeRoyalties[0].title} ${activeRoyalties[0].name}`
                            : 'board:City Quest Board')
                        }
                        onChange={(e) => setQuestGiverValue(e.target.value)}
                      >
                        {activeRoyalties.map((r) => (
                          <option key={`roy-${r.id}`} value={`royalty:${r.title} ${r.name}`}>
                            👑 {r.title} {r.name}
                          </option>
                        ))}
                        {(active.residents || []).map((n) => (
                          <option key={`npc-${n.id}`} value={`npc:${n.name}`}>
                            👤 {n.name} ({n.role})
                          </option>
                        ))}
                        <option value="board:City Quest Board">📋 City Quest Board</option>
                      </select>
                    </label>
                    <label>
                      <span>Target Rival City (Optional)</span>
                      <select value={questTargetCityId} onChange={(e) => setQuestTargetCityId(e.target.value)}>
                        <option value="">None (Local Quest)</option>
                        {otherSettlements.map((s) => (
                          <option key={`qt-${s.id}`} value={s.id}>
                            {s.kind === 'city' ? `${s.floor || 1}F • ` : ''}{s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="dm-city-grid-2">
                    <label>
                      <span>District</span>
                      <select
                        value={questDistrictId || activeDistricts[0]?.id || ''}
                        onChange={(e) => setQuestDistrictId(e.target.value)}
                      >
                        {activeDistricts.map((d) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                      <label>
                        <span>Gold</span>
                        <input type="number" min={0} value={questGold} onChange={(e) => setQuestGold(Math.max(0, Number(e.target.value) || 0))} />
                      </label>
                      <label>
                        <span>XP</span>
                        <input type="number" min={0} value={questXp} onChange={(e) => setQuestXp(Math.max(0, Number(e.target.value) || 0))} />
                      </label>
                      <label>
                        <span>Standing</span>
                        <input type="number" min={-100} max={100} value={questStanding} onChange={(e) => setQuestStanding(Number(e.target.value) || 0)} />
                      </label>
                    </div>
                  </div>

                  <label>
                    <span>Quest Brief</span>
                    <textarea
                      rows={2}
                      placeholder="Describe the objective, stakes, or target city..."
                      value={questSummary}
                      onChange={(e) => setQuestSummary(e.target.value)}
                    />
                  </label>

                  <button type="submit" className="btn btn-sm btn-gold">+ Post City Quest</button>
                </form>
              </section>
            </div>
          </div>
        )
      )}

      {/* TAB 4: + CREATE CITY (BIOME CITY FORGE) */}
      {subTab === 'create' && (
        <section className="panel card-glow-gold">
          <div className="panel-header">
            <h3>Biome City Forge</h3>
            <span className="tag tag-gold">Multiple Cities Per Floor</span>
          </div>

          <div className="stack-form">
            <div className="dm-city-grid-2">
              <label>
                <span>Tower Floor</span>
                <select
                  value={forgeFloor}
                  onChange={(e) => setForgeFloor(Math.max(1, Number(e.target.value) || 1))}
                >
                  {floors.map((fl) => (
                    <option key={fl.number} value={fl.number}>
                      {fl.number}F — {fl.title}
                    </option>
                  ))}
                  {!floors.some((f) => f.number === forgeFloor) && (
                    <option value={forgeFloor}>{forgeFloor}F</option>
                  )}
                </select>
              </label>

              <label>
                <span>City Biome</span>
                <select value={forgeBiome} onChange={(e) => setForgeBiome(e.target.value)}>
                  {FLOOR_THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              <span>City Name (Optional — auto-named if blank)</span>
              <input
                type="text"
                placeholder="e.g. Pawhaven Wilds or Boarhold Ironworks"
                value={forgeName}
                onChange={(e) => setForgeName(e.target.value)}
              />
            </label>

            <label>
              <span>1-Line City Concept</span>
              <div className="dm-manifest-bar">
                <input
                  type="text"
                  placeholder="e.g. Forest city where animals are citizens ruled by the Animal King"
                  value={forgePrompt}
                  onChange={(e) => setForgePrompt(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-cyan"
                  disabled={manifesting}
                  onClick={() => void handleManifestCity()}
                >
                  {manifesting ? 'Manifesting...' : '✨ Manifest Biome City'}
                </button>
              </div>
            </label>

            {forgeDraft && (
              <div className="dm-city-preview-card">
                <div className="panel-header" style={{ marginBottom: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong style={{ color: '#fde68a', fontSize: '1rem' }}>{forgeDraft.name}</strong>
                    <span className="tag tag-cyan">{forgeDraft.floor}F</span>
                    <span className="tag tag-green">{forgeDraft.biome.toUpperCase()}</span>
                    <span className="tag tag-outline">Tax {forgeDraft.economy.taxRatePct}%</span>
                  </div>
                  <span className="tag tag-gold">{forgeDraft.cultureTag}</span>
                </div>

                <label>
                  <span>Edit Name</span>
                  <input
                    type="text"
                    value={forgeDraft.name}
                    onChange={(e) => setForgeDraft({ ...forgeDraft, name: e.target.value })}
                  />
                </label>

                <label>
                  <span>Edit Summary</span>
                  <textarea
                    rows={2}
                    value={forgeDraft.summary}
                    onChange={(e) => setForgeDraft({ ...forgeDraft, summary: e.target.value })}
                  />
                </label>

                <div className="dm-city-grid-2">
                  <div>
                    <div className="small" style={{ fontWeight: 700, marginBottom: '4px' }}>
                      Districts ({forgeDraft.districts.length})
                    </div>
                    <div className="list-stack" style={{ gap: '4px' }}>
                      {forgeDraft.districts.map((d) => (
                        <div key={d.id} className="small muted">
                          {CITY_DISTRICT_KIND_META[d.kind]?.icon || '🏘️'} <strong style={{ color: '#e2e8f0' }}>{d.name}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="small" style={{ fontWeight: 700, marginBottom: '4px' }}>
                      Royal Court ({forgeDraft.royalties.length})
                    </div>
                    <div className="list-stack" style={{ gap: '4px' }}>
                      {forgeDraft.royalties.map((r) => (
                        <div key={r.id} className="small muted">
                          👑 <strong style={{ color: '#e2e8f0' }}>{r.title} {r.name}</strong> ({r.disposition})
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="small muted">
                  <strong>Starter Workshops:</strong>{' '}
                  {forgeDraft.starterBuildings.map((b) => `${BUILDING_BLUEPRINTS[b.type].name} Lv ${b.level}`).join(' • ')}
                </div>
                <div className="small muted">
                  <strong>Starter NPCs:</strong>{' '}
                  {forgeDraft.starterResidents.map((r) => `${r.name} (${r.role})`).join(' • ')}
                </div>
                {forgeDraft.starterQuests && forgeDraft.starterQuests.length > 0 && (
                  <div className="small muted">
                    <strong>Starter Quests:</strong>{' '}
                    {forgeDraft.starterQuests.map((q) => `📜 ${q.title} (${q.giverName})`).join(' • ')}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              className="btn btn-md btn-gold"
              onClick={() => void handleCreateCity()}
            >
              🏰 Create City on {forgeDraft?.floor ?? forgeFloor}F
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
