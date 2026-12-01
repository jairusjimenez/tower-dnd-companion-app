import React, { useMemo, useState } from 'react';
import {
  NPC_ICON_IDS,
  TOKEN_ICON_META,
  getFloorThemeLabel,
  inferNpcIconId,
  inferSettlementRoleFromLabel,
  type NpcEntry,
  type NpcIconId,
  type SettlementNpcRole,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';
import { TokenIconSvg } from '../common/TokenIconSvg';

type NpcFilter = 'All' | 'Manhwa' | 'D&D' | 'Custom' | 'Recruitable';
type NpcViewTab = 'roster' | 'forge';
type NpcForgeSection = 'core' | 'stats' | 'story';
type NpcArchetypeId = 'guide' | 'artisan' | 'noble' | 'mentor' | 'guardian' | 'quest_giver';

interface ManifestedNpcDraft {
  name: string;
  role: string;
  origin: 'Manhwa' | 'D&D' | 'Custom';
  iconId: NpcIconId;
  level: number;
  firstAppearedFloor: number;
  maxHp: number;
  ac: number;
  stats: Record<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK', number>;
  story: string;
  dialogue: string;
  recruitable: boolean;
  settlementRole: SettlementNpcRole;
}

const NPC_ARCHETYPES: Array<{
  id: NpcArchetypeId;
  label: string;
  icon: string;
  role: string;
  iconId: NpcIconId;
  level: number;
  maxHp: number;
  ac: number;
  stats: Record<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK', number>;
  recruitable: boolean;
  settlementRole: SettlementNpcRole;
  dialogue: string;
}> = [
  {
    id: 'guide',
    label: 'Guide',
    icon: '🧭',
    role: 'Tower Floor Guide',
    iconId: 'villager',
    level: 2,
    maxHp: 32,
    ac: 13,
    stats: { STR: 10, AGI: 15, VIT: 12, INT: 13, PER: 17, LUCK: 14 },
    recruitable: false,
    settlementRole: 'villager',
    dialogue: 'Stay close to the lantern markers—the Tower shifts when Adventurers wander off.',
  },
  {
    id: 'artisan',
    label: 'Artisan',
    icon: '⚒️',
    role: 'Master Blacksmith',
    iconId: 'blacksmith',
    level: 4,
    maxHp: 44,
    ac: 15,
    stats: { STR: 16, AGI: 11, VIT: 15, INT: 13, PER: 13, LUCK: 11 },
    recruitable: true,
    settlementRole: 'blacksmith',
    dialogue: 'Bring me fresh Tower ore and monster hides—I will forge gear worthy of your climb.',
  },
  {
    id: 'noble',
    label: 'Noble',
    icon: '👑',
    role: 'Court Noble & Envoy',
    iconId: 'merchant',
    level: 5,
    maxHp: 34,
    ac: 13,
    stats: { STR: 9, AGI: 12, VIT: 11, INT: 16, PER: 15, LUCK: 16 },
    recruitable: false,
    settlementRole: 'villager',
    dialogue: 'Influence in the court opens doors that blades alone never will, Adventurers.',
  },
  {
    id: 'mentor',
    label: 'Mentor',
    icon: '🧙',
    role: 'Shinsu Ranker Mentor',
    iconId: 'skill_master',
    level: 10,
    maxHp: 68,
    ac: 16,
    stats: { STR: 13, AGI: 16, VIT: 14, INT: 18, PER: 16, LUCK: 13 },
    recruitable: true,
    settlementRole: 'enchanter',
    dialogue: 'Control your breathing before unleashing shinsu—precision cuts deeper than brute force.',
  },
  {
    id: 'guardian',
    label: 'Guardian',
    icon: '🛡️',
    role: 'Sanctuary Warden',
    iconId: 'guard',
    level: 7,
    maxHp: 74,
    ac: 17,
    stats: { STR: 17, AGI: 12, VIT: 17, INT: 11, PER: 14, LUCK: 11 },
    recruitable: false,
    settlementRole: 'villager',
    dialogue: 'Rest behind my shield, Adventurers. Nothing hostile crosses this threshold.',
  },
  {
    id: 'quest_giver',
    label: 'Quest Giver',
    icon: '📜',
    role: 'Guild Contract Broker',
    iconId: 'quest_giver',
    level: 3,
    maxHp: 36,
    ac: 13,
    stats: { STR: 10, AGI: 13, VIT: 12, INT: 15, PER: 16, LUCK: 15 },
    recruitable: true,
    settlementRole: 'innkeeper',
    dialogue: 'Looking for gold and standing? I have an urgent contract with your party’s name on it.',
  },
];

export function DmNpcsTab() {
  const { state, sendAction, pushLocalToast } = useVtt();

  const unlockedFloors = useMemo(
    () => [...(state?.map?.floors || [])].sort((a, b) => a.number - b.number),
    [state?.map?.floors],
  );
  const settlements = state?.settlements || [];
  const activePresentedBeat = (state?.storyBeats || []).find((b) => b.presented && b.status !== 'resolved') || null;

  const [npcViewTab, setNpcViewTab] = useState<NpcViewTab>('roster');
  const [forgeSection, setForgeSection] = useState<NpcForgeSection>('core');
  const [previewFloor, setPreviewFloor] = useState<number>(unlockedFloors[0]?.number || 1);

  // Roster browser filters & expand state
  const [searchQuery, setSearchQuery] = useState('');
  const [filterOrigin, setFilterOrigin] = useState<NpcFilter>('All');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Quick-deploy to settlement/city drawer state per NPC card
  const [deployNpcId, setDeployNpcId] = useState<string | null>(null);
  const [deploySettlementId, setDeploySettlementId] = useState<string>(settlements[0]?.id || 'settlement-primary');
  const [deployDistrictId, setDeployDistrictId] = useState<string>('');
  const [deployAsRoyalty, setDeployAsRoyalty] = useState(false);

  // Forge form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [forgePrompt, setForgePrompt] = useState('');
  const [manifesting, setManifesting] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState('Tower Ally');
  const [origin, setOrigin] = useState<'Manhwa' | 'D&D' | 'Custom'>('Custom');
  const [iconId, setIconId] = useState<NpcIconId>('villager');
  const [level, setLevel] = useState(1);
  const [firstAppearedFloor, setFirstAppearedFloor] = useState(1);
  const [maxHp, setMaxHp] = useState(35);
  const [ac, setAc] = useState(13);
  const [stats, setStats] = useState<Record<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK', number>>({
    STR: 10,
    AGI: 12,
    VIT: 11,
    INT: 12,
    PER: 12,
    LUCK: 10,
  });
  const [story, setStory] = useState('');
  const [dialogue, setDialogue] = useState('');
  const [recruitable, setRecruitable] = useState(false);
  const [settlementRole, setSettlementRole] = useState<SettlementNpcRole>('villager');

  if (!state) return null;

  const npcRoster = state.npcRoster || [];
  const q = searchQuery.trim().toLowerCase();
  const filtered = npcRoster.filter((n) => {
    const matchesFilter =
      filterOrigin === 'All'
        ? true
        : filterOrigin === 'Recruitable'
          ? Boolean(n.recruitable)
          : (n.origin || 'Custom') === filterOrigin;
    if (!matchesFilter) return false;
    if (!q) return true;
    return `${n.name} ${n.role} ${n.story || ''} ${n.dialogue || ''} ${n.settlementRole || ''}`.toLowerCase().includes(q);
  });

  const applyDraftToForge = (draft: ManifestedNpcDraft) => {
    setName(draft.name);
    setRole(draft.role);
    setOrigin(draft.origin);
    setIconId(draft.iconId);
    setLevel(draft.level);
    setFirstAppearedFloor(draft.firstAppearedFloor);
    setMaxHp(draft.maxHp);
    setAc(draft.ac);
    setStats({ ...draft.stats });
    setStory(draft.story);
    setDialogue(draft.dialogue);
    setRecruitable(draft.recruitable);
    setSettlementRole(draft.settlementRole);
  };

  const loadNpcIntoForge = (npc: NpcEntry, asClone = false) => {
    setEditingId(asClone ? null : npc.id);
    setName(asClone ? `${npc.name} (Copy)` : npc.name);
    setRole(npc.role || 'Tower Ally');
    setOrigin(npc.origin || 'Custom');
    setIconId(npc.iconId || inferNpcIconId(npc.name, npc.role));
    setLevel(npc.level || 1);
    setFirstAppearedFloor(npc.firstAppearedFloor || 1);
    setMaxHp(npc.maxHp || 35);
    setAc(npc.ac || 13);
    setStats({
      STR: npc.stats?.STR ?? 10,
      AGI: npc.stats?.AGI ?? 10,
      VIT: npc.stats?.VIT ?? 10,
      INT: npc.stats?.INT ?? 10,
      PER: npc.stats?.PER ?? 10,
      LUCK: npc.stats?.LUCK ?? 10,
    });
    setStory(npc.story || '');
    setDialogue(npc.dialogue || '');
    setRecruitable(Boolean(npc.recruitable));
    setSettlementRole(npc.settlementRole || inferSettlementRoleFromLabel(npc.role));
    setForgeSection('core');
    setNpcViewTab('forge');
  };

  const resetForm = () => {
    setEditingId(null);
    setForgePrompt('');
    setName('');
    setRole('Tower Ally');
    setOrigin('Custom');
    setIconId('villager');
    setLevel(1);
    setFirstAppearedFloor(previewFloor || 1);
    setMaxHp(35);
    setAc(13);
    setStats({ STR: 10, AGI: 12, VIT: 11, INT: 12, PER: 12, LUCK: 10 });
    setStory('');
    setDialogue('');
    setRecruitable(false);
    setSettlementRole('villager');
  };

  const handleManifestNpc = async () => {
    setManifesting(true);
    try {
      const res = await sendAction<{ ok?: boolean; draft?: ManifestedNpcDraft }>('npc_action', {
        subAction: 'manifest_npc_draft',
        prompt: forgePrompt.trim(),
        floor: previewFloor,
      });
      if (res?.ok && res.draft) {
        applyDraftToForge(res.draft);
        pushLocalToast({
          title: 'NPC MANIFESTED',
          message: `Generated ${res.draft.name} (${res.draft.role}) for ${res.draft.firstAppearedFloor}F.`,
          category: 'info',
        });
      }
    } finally {
      setManifesting(false);
    }
  };

  const handleRandomFloorNpc = async () => {
    setManifesting(true);
    try {
      const res = await sendAction<{ ok?: boolean; draft?: ManifestedNpcDraft }>('npc_action', {
        subAction: 'random_floor_npc',
        floor: previewFloor,
      });
      if (res?.ok && res.draft) {
        setEditingId(null);
        applyDraftToForge(res.draft);
        setForgeSection('core');
        setNpcViewTab('forge');
        pushLocalToast({
          title: `${previewFloor}F RANDOM NPC`,
          message: `Loaded ${res.draft.name} into NPC Forge — edit or save!`,
          category: 'info',
        });
      }
    } finally {
      setManifesting(false);
    }
  };

  const handleSaveNpc = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!name.trim()) return;
    const isEdit = Boolean(editingId);
    const res = await sendAction<{ ok?: boolean }>('npc_action', {
      subAction: isEdit ? 'update' : 'add',
      id: editingId || undefined,
      name: name.trim(),
      role: role.trim() || 'Ally',
      origin,
      iconId,
      level,
      firstAppearedFloor,
      maxHp,
      ac,
      stats,
      story: story.trim(),
      dialogue: dialogue.trim(),
      recruitable,
      settlementRole,
    });
    if (res?.ok) {
      pushLocalToast({
        title: isEdit ? 'NPC UPDATED' : 'NPC CREATED',
        message: `${name.trim()} (Lv ${level}, ${firstAppearedFloor}F) ${isEdit ? 'updated' : 'added to NPC Roster'}.`,
        category: 'loot',
      });
      resetForm();
      setNpcViewTab('roster');
    }
  };

  return (
    <div className="dm-monsters-shell">
      <div className="rpg-spell-tabs dm-monsters-mobile-tabs" role="tablist" aria-label="DM NPC Views">
        <button
          type="button"
          role="tab"
          aria-selected={npcViewTab === 'roster'}
          className={`rpg-spell-tab-btn readonly-allow ${npcViewTab === 'roster' ? 'active' : ''}`}
          onClick={() => setNpcViewTab('roster')}
        >
          Roster ({npcRoster.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={npcViewTab === 'forge'}
          className={`rpg-spell-tab-btn readonly-allow ${npcViewTab === 'forge' ? 'active' : ''}`}
          onClick={() => setNpcViewTab('forge')}
        >
          {editingId ? '✏️ Edit NPC' : '+ NPC Forge'}
        </button>
      </div>

      <div className="dm-monsters-layout">
        {/* === NPC ROSTER BROWSER === */}
        <div className={`dm-monsters-col ${npcViewTab !== 'roster' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel">
            <div className="panel-header">
              <h3>NPC Roster ({filtered.length})</h3>
              <div className="btn-row" style={{ gap: '6px' }}>
                <button
                  type="button"
                  className="btn btn-xs btn-purple"
                  disabled={manifesting}
                  onClick={() => void handleRandomFloorNpc()}
                >
                  🎲 Random {previewFloor}F
                </button>
                <label className="row-inline" style={{ width: 'auto', gap: '4px' }}>
                  <span className="small muted">Floor:</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={previewFloor}
                    onChange={(e) => setPreviewFloor(Math.max(1, Math.min(100, Number(e.target.value || 1))))}
                    style={{ width: '56px', minHeight: '30px', padding: '2px 6px' }}
                  />
                </label>
              </div>
            </div>

            <div className="dm-bestiary-toolbar">
              <input
                type="search"
                className="dm-bestiary-search"
                placeholder="Search NPCs by name, role, or lore..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <div className="demo-chips">
                {(['All', 'Manhwa', 'D&D', 'Custom', 'Recruitable'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`chip-btn ${filterOrigin === cat ? 'active' : ''}`}
                    onClick={() => setFilterOrigin(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div id="dm-npc-roster-list" className="list-stack" style={{ maxHeight: '620px', overflowY: 'auto' }}>
              {filtered.length === 0 ? (
                <div className="muted small">No NPCs match your search. Tap &ldquo;+ NPC Forge&rdquo; or &ldquo;🎲 Random&rdquo; to create one!</div>
              ) : (
                filtered.map((npc) => {
                  const liveMatches = (state.storyBeats || [])
                    .filter((b) =>
                      (b.arena?.tokens || []).some((t) => t.type === 'npc' && t.name.toLowerCase() === npc.name.toLowerCase()),
                    )
                    .map((b) => ({ floor: b.floor, beatTitle: b.title, beatId: b.id }));
                  const combined = [...(npc.appearances || [])];
                  for (const lm of liveMatches) {
                    if (!combined.some((a) => a.beatId === lm.beatId || (a.floor === lm.floor && a.beatTitle === lm.beatTitle))) {
                      combined.push(lm);
                    }
                  }
                  const isExpanded = Boolean(expandedIds[npc.id]);
                  const isDeploying = deployNpcId === npc.id;
                  const chosenSettlement = settlements.find((s) => s.id === deploySettlementId) || settlements[0];
                  const isCityTarget = chosenSettlement?.kind === 'city';
                  const targetDistricts = chosenSettlement?.districts || [];

                  return (
                    <div key={npc.id} className="dm-bestiary-card">
                      <div className="dm-bestiary-head">
                        <div className="dm-bestiary-title">
                          <TokenIconSvg
                            type="npc"
                            name={npc.name}
                            iconId={npc.iconId || inferNpcIconId(npc.name, npc.role)}
                            size={28}
                          />
                          <div style={{ minWidth: 0 }}>
                            <strong>{npc.name}</strong>
                            <div className="dm-bestiary-tags">
                              <span
                                className={`tag ${
                                  npc.origin === 'Manhwa' ? 'tag-purple' : npc.origin === 'D&D' ? 'tag-cyan' : 'tag-gold'
                                }`}
                              >
                                {npc.origin || 'Custom'}
                              </span>
                              <span className="tag tag-green">Lv {npc.level}</span>
                              <span className="tag tag-gold">{npc.firstAppearedFloor}F</span>
                              {npc.recruitable && (
                                <span className="tag tag-cyan">
                                  {(npc.settlementRole || 'villager').toUpperCase()}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => setExpandedIds((prev) => ({ ...prev, [npc.id]: !prev[npc.id] }))}
                        >
                          {isExpanded ? 'Hide ▴' : 'Details ▾'}
                        </button>
                      </div>

                      <div className="dm-bestiary-vitals">
                        <span className="dm-loot-pill is-lore">{npc.role}</span>
                        <span className="dm-loot-pill is-hp">❤️ HP {npc.maxHp}</span>
                        <span className="dm-loot-pill is-def">🛡️ AC {npc.ac}</span>
                      </div>

                      {npc.dialogue && (
                        <div className="small muted" style={{ fontStyle: 'italic' }}>
                          &ldquo;{npc.dialogue}&rdquo;
                        </div>
                      )}

                      {isExpanded && (
                        <div className="dm-bestiary-details">
                          <div className="small muted">
                            STR {npc.stats?.STR ?? 10} • AGI {npc.stats?.AGI ?? 10} • VIT {npc.stats?.VIT ?? 10} • INT{' '}
                            {npc.stats?.INT ?? 10} • PER {npc.stats?.PER ?? 10} • LUCK {npc.stats?.LUCK ?? 10}
                          </div>
                          {npc.story && <div className="small">{npc.story}</div>}
                          {combined.length > 0 && (
                            <div className="gacha-odds-bar">
                              <span className="small muted">Seen On:</span>
                              {combined.map((a, idx) => (
                                <span key={`${npc.id}-app-${idx}`} className="tag tag-cyan">
                                  {a.floor}F • {a.beatTitle}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="dm-bestiary-actions">
                        <button
                          type="button"
                          className={`btn btn-xs ${isDeploying ? 'btn-gold' : 'btn-outline'}`}
                          onClick={() => {
                            if (isDeploying) {
                              setDeployNpcId(null);
                            } else {
                              setDeployNpcId(npc.id);
                              const firstSet = settlements[0];
                              setDeploySettlementId(firstSet?.id || '');
                              setDeployDistrictId(firstSet?.districts?.[0]?.id || '');
                              setDeployAsRoyalty(false);
                            }
                          }}
                        >
                          🏘️ City / Camp
                        </button>
                        {activePresentedBeat && (
                          <button
                            type="button"
                            className="btn btn-xs btn-cyan"
                            onClick={async () => {
                              const res = await sendAction<{ ok?: boolean }>('npc_action', {
                                subAction: 'deploy_to_beat',
                                id: npc.id,
                                beatId: activePresentedBeat.id,
                              });
                              if (res?.ok) {
                                pushLocalToast({
                                  title: 'NPC PLACED IN BEAT',
                                  message: `Dropped ${npc.name} into "${activePresentedBeat.title}".`,
                                  category: 'info',
                                });
                              }
                            }}
                          >
                            🎭 Drop in Beat
                          </button>
                        )}
                        <button type="button" className="btn btn-xs btn-outline" onClick={() => loadNpcIntoForge(npc, false)}>
                          Edit
                        </button>
                        <button type="button" className="btn btn-xs btn-outline" onClick={() => loadNpcIntoForge(npc, true)}>
                          Clone
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger-outline"
                          onClick={() => sendAction('npc_action', { subAction: 'remove', id: npc.id })}
                        >
                          Remove
                        </button>
                      </div>

                      {isDeploying && chosenSettlement && (
                        <div className="dm-npc-deploy-drawer">
                          <div className="dm-city-grid-2">
                            <label>
                              <span>Target City / Camp</span>
                              <select
                                value={chosenSettlement.id}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  setDeploySettlementId(nextId);
                                  const found = settlements.find((s) => s.id === nextId);
                                  setDeployDistrictId(found?.districts?.[0]?.id || '');
                                  if (found?.kind !== 'city') setDeployAsRoyalty(false);
                                }}
                              >
                                {settlements.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.kind === 'city' ? `${s.floor || 1}F City • ` : 'Camp • '}
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {isCityTarget && targetDistricts.length > 0 && (
                              <label>
                                <span>District</span>
                                <select
                                  value={deployDistrictId || targetDistricts[0].id}
                                  onChange={(e) => setDeployDistrictId(e.target.value)}
                                >
                                  {targetDistricts.map((d) => (
                                    <option key={d.id} value={d.id}>
                                      {d.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                          </div>
                          <div className="btn-row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
                            {isCityTarget ? (
                              <label className="row-inline" style={{ width: 'auto', gap: '6px' }}>
                                <input
                                  type="checkbox"
                                  checked={deployAsRoyalty}
                                  onChange={(e) => setDeployAsRoyalty(e.target.checked)}
                                  style={{ width: 'auto' }}
                                />
                                <span className="small">Assign to Royal Court</span>
                              </label>
                            ) : (
                              <span className="small muted">Joins as {npc.settlementRole || 'villager'}</span>
                            )}
                            <button
                              type="button"
                              className="btn btn-xs btn-gold"
                              onClick={async () => {
                                const res = await sendAction<{ ok?: boolean }>('npc_action', {
                                  subAction: 'deploy_to_settlement',
                                  id: npc.id,
                                  settlementId: chosenSettlement.id,
                                  ...(isCityTarget && deployDistrictId ? { districtId: deployDistrictId } : {}),
                                  asRoyalty: deployAsRoyalty,
                                });
                                if (res?.ok) {
                                  setDeployNpcId(null);
                                  pushLocalToast({
                                    title: 'NPC ASSIGNED',
                                    message: `${npc.name} joined ${chosenSettlement.name}!`,
                                    category: 'loot',
                                  });
                                }
                              }}
                            >
                              ✓ Deploy
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* === NPC FORGE === */}
        <div className={`dm-monsters-col ${npcViewTab !== 'forge' ? 'is-mobile-hidden' : ''}`}>
          <div className="panel card-glow-cyan">
            <div className="panel-header">
              <h3>{editingId ? `Edit: ${name || 'NPC'}` : 'NPC Forge'}</h3>
              <div className="btn-row">
                {editingId && (
                  <button type="button" className="btn btn-xs btn-outline" onClick={resetForm}>
                    Cancel Edit
                  </button>
                )}
              </div>
            </div>

            {/* 1-Line Prompt Manifest */}
            <div className="dm-manifest-bar mb-xs">
              <input
                type="text"
                placeholder="Describe NPC (e.g. Grumpy beaver blacksmith named Master Barktooth)"
                value={forgePrompt}
                onChange={(e) => setForgePrompt(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-cyan"
                disabled={manifesting}
                onClick={() => void handleManifestNpc()}
              >
                {manifesting ? 'Forging...' : '✨ Manifest NPC'}
              </button>
            </div>

            {/* 1-Tap Archetype Presets */}
            <div className="dm-archetype-row mb-xs">
              {NPC_ARCHETYPES.map((arch) => (
                <button
                  key={arch.id}
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setRole(arch.role);
                    setIconId(arch.iconId);
                    setLevel(arch.level);
                    setMaxHp(arch.maxHp);
                    setAc(arch.ac);
                    setStats({ ...arch.stats });
                    setRecruitable(arch.recruitable);
                    setSettlementRole(arch.settlementRole);
                    if (!dialogue.trim()) setDialogue(arch.dialogue);
                  }}
                >
                  {arch.icon} {arch.label}
                </button>
              ))}
            </div>

            {/* Live NPC Preview Strip */}
            <div className="dm-npc-preview-strip mb-xs">
              <TokenIconSvg type="npc" name={name || 'NPC'} iconId={iconId} size={34} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <strong>{name.trim() || 'Unnamed NPC'}</strong>
                  <span className="tag tag-green">Lv {level}</span>
                  <span className="tag tag-gold">{firstAppearedFloor}F</span>
                  {recruitable && <span className="tag tag-cyan">{settlementRole.toUpperCase()}</span>}
                </div>
                <div className="small muted">
                  {role || 'Tower Ally'} • HP {maxHp} • AC {ac}
                </div>
              </div>
            </div>

            {/* 3 Segmented Forge Sub-Tabs */}
            <div className="dm-forge-section-tabs" role="tablist" aria-label="NPC Forge Sections">
              <button
                type="button"
                role="tab"
                aria-selected={forgeSection === 'core'}
                className={`dm-forge-section-btn ${forgeSection === 'core' ? 'active' : ''}`}
                onClick={() => setForgeSection('core')}
              >
                Core
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={forgeSection === 'stats'}
                className={`dm-forge-section-btn ${forgeSection === 'stats' ? 'active' : ''}`}
                onClick={() => setForgeSection('stats')}
              >
                Stats &amp; Icon
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={forgeSection === 'story'}
                className={`dm-forge-section-btn ${forgeSection === 'story' ? 'active' : ''}`}
                onClick={() => setForgeSection('story')}
              >
                Story &amp; Town
              </button>
            </div>

            <form id="dm-npc-add-form" className="stack-form" onSubmit={handleSaveNpc}>
              {forgeSection === 'core' && (
                <>
                  <div className="grid-2">
                    <label>
                      <span>NPC Name</span>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Headon the Gatekeeper"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>Role / Title</span>
                      <input
                        type="text"
                        placeholder="e.g. Floor 1 Guide, Blacksmith"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="grid-3">
                    <label>
                      <span>Origin</span>
                      <select value={origin} onChange={(e) => setOrigin(e.target.value as typeof origin)}>
                        <option value="Custom">Custom</option>
                        <option value="Manhwa">Manhwa</option>
                        <option value="D&amp;D">D&amp;D</option>
                      </select>
                    </label>
                    <label>
                      <span>Level</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={level}
                        onChange={(e) => setLevel(Math.max(1, Number(e.target.value || 1)))}
                      />
                    </label>
                    <label>
                      <span>First Floor</span>
                      <select
                        value={firstAppearedFloor}
                        onChange={(e) => setFirstAppearedFloor(Number(e.target.value || 1))}
                      >
                        {unlockedFloors.length > 0 ? (
                          unlockedFloors.map((fl) => (
                            <option key={fl.number} value={fl.number}>
                              {fl.number}F • {getFloorThemeLabel(fl.theme)}
                            </option>
                          ))
                        ) : (
                          <option value={1}>1F • Forest (Gate of Trials)</option>
                        )}
                      </select>
                    </label>
                  </div>

                  <div className="grid-2">
                    <label>
                      <span>Max HP</span>
                      <input
                        type="number"
                        min={1}
                        value={maxHp}
                        onChange={(e) => setMaxHp(Math.max(1, Number(e.target.value || 1)))}
                      />
                    </label>
                    <label>
                      <span>Armor Class (AC)</span>
                      <input
                        type="number"
                        min={1}
                        value={ac}
                        onChange={(e) => setAc(Math.max(1, Number(e.target.value || 10)))}
                      />
                    </label>
                  </div>
                </>
              )}

              {forgeSection === 'stats' && (
                <>
                  <div className="grid-3">
                    {(['STR', 'AGI', 'VIT', 'INT', 'PER', 'LUCK'] as const).map((k) => (
                      <label key={k}>
                        <span>{k}</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={stats[k]}
                          onChange={(e) => setStats((prev) => ({ ...prev, [k]: Math.max(1, Number(e.target.value || 10)) }))}
                        />
                      </label>
                    ))}
                  </div>

                  <div>
                    <span className="small muted" style={{ display: 'block', marginBottom: '6px' }}>
                      Token Icon ({TOKEN_ICON_META[iconId]?.label || iconId})
                    </span>
                    <div className="dm-icon-grid">
                      {NPC_ICON_IDS.map((id) => (
                        <button
                          key={id}
                          type="button"
                          className={`dm-icon-choice ${iconId === id ? 'active' : ''}`}
                          onClick={() => setIconId(id)}
                          title={TOKEN_ICON_META[id]?.label || id}
                        >
                          <TokenIconSvg type="npc" name={name || id} iconId={id} size={26} />
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {forgeSection === 'story' && (
                <>
                  <label>
                    <span>NPC Story / Backstory</span>
                    <textarea
                      rows={3}
                      placeholder="Who is this NPC, what are their motives, and how do they help/challenge Adventurers?"
                      value={story}
                      onChange={(e) => setStory(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Default Dialogue</span>
                    <input
                      type="text"
                      placeholder="What they say when Adventurers talk to them..."
                      value={dialogue}
                      onChange={(e) => setDialogue(e.target.value)}
                    />
                  </label>
                  <div className="dm-city-grid-2">
                    <label className="row-inline" style={{ gap: '8px', paddingTop: '6px' }}>
                      <input
                        type="checkbox"
                        checked={recruitable}
                        onChange={(e) => setRecruitable(e.target.checked)}
                        style={{ width: 'auto' }}
                      />
                      <span>Recruitable to Settlement / City</span>
                    </label>
                    <label>
                      <span>Settlement Artisan Role</span>
                      <select
                        value={settlementRole}
                        onChange={(e) => setSettlementRole(e.target.value as SettlementNpcRole)}
                      >
                        <option value="villager">Villager / Citizen</option>
                        <option value="blacksmith">Blacksmith (Forge)</option>
                        <option value="alchemist">Alchemist (Alchemy Lab)</option>
                        <option value="enchanter">Enchanter (Arcane Study)</option>
                        <option value="innkeeper">Innkeeper (Sanctuary Inn)</option>
                        <option value="oracle">Oracle (Spire Shrine)</option>
                      </select>
                    </label>
                  </div>
                </>
              )}

              <button type="submit" className="btn btn-cyan btn-lg">
                {editingId ? 'Save NPC Changes' : 'Save NPC to Roster'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
