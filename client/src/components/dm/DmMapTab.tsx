import React, { useEffect, useMemo, useState } from 'react';
import {
  FLOOR_THEMES,
  isCombatBeat,
  type FloorConfig,
  type FloorThemeOption,
  type StoryBeat,
} from '@shared/index';
import { useVtt } from '../../context/VttContext';

const THEME_GROUPS: FloorThemeOption['group'][] = ['Core Biomes', 'Manhwa Tower Floors', 'D&D Realms & Dungeons'];

function renderThemeOptions() {
  return THEME_GROUPS.map((group) => (
    <optgroup key={group} label={group}>
      {FLOOR_THEMES.filter((t) => t.group === group).map((t) => (
        <option key={t.id} value={t.id}>
          {t.label}
        </option>
      ))}
    </optgroup>
  ));
}

function getBiomeAccent(theme?: string): { color: string; glow: string } {
  const t = String(theme || 'obsidian').toLowerCase();
  if (/forest|jungle|swamp|grove|nature|feywild/.test(t)) {
    return { color: '#34d399', glow: 'rgba(52, 211, 153, 0.32)' };
  }
  if (/desert|dune|sand|oasis/.test(t)) {
    return { color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.34)' };
  }
  if (/volcan|lava|fire|inferno|ember|ash|underworld|hells|demon|red_gate/.test(t)) {
    return { color: '#fb923c', glow: 'rgba(251, 146, 60, 0.34)' };
  }
  if (/frost|ice|glacier|snow|winter/.test(t)) {
    return { color: '#7dd3fc', glow: 'rgba(125, 211, 252, 0.34)' };
  }
  if (/void|shadow|abyss|crypt|dark|night|underdark/.test(t)) {
    return { color: '#c084fc', glow: 'rgba(192, 132, 252, 0.34)' };
  }
  if (/celestial|light|sanctuary|spire|holy|gold|astral/.test(t)) {
    return { color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.34)' };
  }
  return { color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.32)' };
}

type LogCategoryFilter = 'all' | 'story' | 'combat' | 'loot' | 'npc' | 'prompt';

interface NormalizedTowerEvent {
  id: string;
  timestamp: string;
  tsMs: number;
  floor: number;
  category: string;
  filterBucket: Exclude<LogCategoryFilter, 'all'>;
  actor: string;
  beatId?: string;
  beatTitle?: string;
  summary: string;
  details?: string;
}

interface FloorAdventurerStatus {
  id: string;
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  mp: number | null;
  maxMp: number | null;
  status: 'Downed' | 'Wounded' | 'Healthy';
  conditions: string[];
}

interface FloorLivingMonster {
  id: string;
  name: string;
  hp: number | null;
  maxHp: number | null;
  beatId: string;
  beatTitle: string;
}

interface FloorSummary {
  floor: FloorConfig;
  accent: { color: string; glow: string };
  fogState: 'visible' | 'fogged' | 'partial';
  adventurers: FloorAdventurerStatus[];
  hasWoundedOrDowned: boolean;
  beatsDescending: StoryBeat[];
  liveCount: number;
  hiddenCount: number;
  resolvedCount: number;
  failedCount: number;
  livingMonsters: FloorLivingMonster[];
  livingMonstersByBeat: Record<string, FloorLivingMonster[]>;
  activeCombatBeat: StoryBeat | null;
  activeCombatRound: number | null;
  activeTurnName: string | null;
  chestsTotal: number;
  chestsOpened: number;
  chestsUnopened: number;
  npcsTotal: number;
  npcsClaimed: number;
  defeatedMonstersCount: number;
  historyEvents: NormalizedTowerEvent[];
}

function mapCategoryToBucket(category: string): Exclude<LogCategoryFilter, 'all'> {
  const c = category.toLowerCase();
  if (c === 'combat' || c === 'spell' || c === 'reaction' || c === 'death') return 'combat';
  if (c === 'loot' || c === 'gear') return 'loot';
  if (c === 'npc' || c === 'town') return 'npc';
  if (c === 'prompt' || c === 'dice') return 'prompt';
  return 'story';
}

function formatEventTime(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function inferFloorFromSummary(summary: string, fallbackFloor: number): number {
  const match = summary.match(/\b(\d+)\s*F\b/i);
  if (match) {
    const n = Number(match[1]);
    if (Number.isFinite(n) && n >= 1) return n;
  }
  return fallbackFloor;
}

export function DmMapTab({
  onCreateBeatForFloor,
}: {
  onCreateBeatForFloor?: (floorNum: number) => void;
} = {}) {
  const { state, sendAction, setActiveBeatDetailId } = useVtt();

  const [newFloorTheme, setNewFloorTheme] = useState('auto');
  const [towerPreset, setTowerPreset] = useState('classic');
  const [architectOpen, setArchitectOpen] = useState(false);

  const [mobileTab, setMobileTab] = useState<'spire' | 'log'>('spire');
  const [selectedFloor, setSelectedFloor] = useState<number | null>(() =>
    Math.max(1, Number(state?.map?.currentFloor || state?.map?.floors?.[0]?.number || 1)),
  );
  const [floorInspectorTab, setFloorInspectorTab] = useState<'live' | 'history'>('live');

  const [logFloorFilter, setLogFloorFilter] = useState<'all' | number>('all');
  const [logCategoryFilter, setLogCategoryFilter] = useState<LogCategoryFilter>('all');
  const [logLimit, setLogLimit] = useState(40);

  const floors = useMemo(
    () => [...(state?.map?.floors || [])].sort((a, b) => a.number - b.number),
    [state?.map?.floors],
  );

  useEffect(() => {
    if (selectedFloor !== null && floors.length > 0 && !floors.some((f) => Number(f.number) === Number(selectedFloor))) {
      setSelectedFloor(floors[floors.length - 1].number);
    }
  }, [floors, selectedFloor]);

  const partyFloor = Math.max(1, Number(state?.map?.currentFloor || floors[0]?.number || 1));

  const unifiedLog = useMemo<NormalizedTowerEvent[]>(() => {
    if (!state) return [];
    const beatFloorMap = new Map<string, number>();
    for (const b of state.storyBeats || []) {
      beatFloorMap.set(b.id, Math.max(1, Number(b.floor || 1)));
    }

    const events: NormalizedTowerEvent[] = [];
    for (const entry of state.sessionChronicle || []) {
      const tsMs = Date.parse(entry.timestamp || '') || 0;
      const floor = Number(entry.floor) || (entry.beatId ? beatFloorMap.get(entry.beatId) : undefined) || partyFloor;
      events.push({
        id: `chr-${entry.id}`,
        timestamp: entry.timestamp || '',
        tsMs,
        floor,
        category: entry.category || 'story',
        filterBucket: mapCategoryToBucket(entry.category || 'story'),
        actor: entry.actor || 'System',
        beatId: entry.beatId,
        beatTitle: entry.beatTitle,
        summary: entry.summary,
        details: entry.details,
      });
    }

    for (const log of state.combatLog || []) {
      const tsMs = Date.parse(log.timestamp || '') || 0;
      const floor = inferFloorFromSummary(log.summary || '', partyFloor);
      events.push({
        id: `cbt-${log.id}`,
        timestamp: log.timestamp || '',
        tsMs,
        floor,
        category: 'combat',
        filterBucket: 'combat',
        actor: log.attacker || 'Combat',
        summary: log.summary,
      });
    }

    events.sort((a, b) => b.tsMs - a.tsMs);
    return events;
  }, [state, partyFloor]);

  const floorSummaries = useMemo<FloorSummary[]>(() => {
    if (!state) return [];
    const cols = Math.max(1, Number(state.map?.cols || 20));
    const fogSet = new Set(state.map?.fog || []);
    const mapTokens = state.map?.tokens || [];
    const charsMap = state.characters || {};
    const anyTokenMatchesFloor = mapTokens.some(
      (t) => t.type === 'player' && floors.some((fl) => t.y >= fl.rowStart && t.y <= fl.rowEnd),
    );

    return floors.map((fl) => {
      const accent = getBiomeAccent(fl.theme);

      // Fog status
      let foggedCells = 0;
      const rowSpan = Math.max(1, fl.rowEnd - fl.rowStart + 1);
      const totalCells = rowSpan * cols;
      for (let y = fl.rowStart; y <= fl.rowEnd; y++) {
        for (let x = 0; x < cols; x++) {
          if (fogSet.has(`${x},${y}`)) foggedCells++;
        }
      }
      const fogState: FloorSummary['fogState'] =
        foggedCells === 0 ? 'visible' : foggedCells / totalCells >= 0.95 ? 'fogged' : 'partial';

      // Adventurers on floor
      const floorPlayerTokens = mapTokens.filter(
        (t) => t.type === 'player' && t.y >= fl.rowStart && t.y <= fl.rowEnd,
      );
      const adventurers: FloorAdventurerStatus[] =
        floorPlayerTokens.length > 0
          ? floorPlayerTokens.map((pt) => {
              const ch = charsMap[pt.id];
              const hp = ch ? ch.hp : Number(pt.hp ?? 0);
              const maxHp = ch ? ch.maxHp : Number(pt.maxHp ?? 0);
              return {
                id: pt.id,
                name: ch?.name || pt.name,
                level: ch?.level || 1,
                hp,
                maxHp,
                mp: ch ? ch.mp : null,
                maxMp: ch ? ch.maxMp : null,
                status: hp <= 0 ? 'Downed' : maxHp > 0 && hp <= maxHp * 0.5 ? 'Wounded' : 'Healthy',
                conditions: ch?.conditions || [],
              };
            })
          : !anyTokenMatchesFloor && fl.number === partyFloor
            ? Object.values(charsMap).map((ch) => ({
                id: ch.id,
                name: ch.name,
                level: ch.level || 1,
                hp: ch.hp,
                maxHp: ch.maxHp,
                mp: ch.mp,
                maxMp: ch.maxMp,
                status: ch.hp <= 0 ? 'Downed' : ch.maxHp > 0 && ch.hp <= ch.maxHp * 0.5 ? 'Wounded' : 'Healthy',
                conditions: ch.conditions || [],
              }))
            : [];

      const hasWoundedOrDowned = adventurers.some((a) => a.status !== 'Healthy');

      // Beats on floor (newest first)
      const beatsDescending = (state.storyBeats || [])
        .filter((b) => Number(b.floor) === Number(fl.number))
        .reverse();

      const liveCount = beatsDescending.filter(
        (b) => Boolean(b.presented) && b.status !== 'resolved' && b.status !== 'failed',
      ).length;
      const hiddenCount = beatsDescending.filter(
        (b) => !b.presented && b.status !== 'resolved' && b.status !== 'failed',
      ).length;
      const resolvedCount = beatsDescending.filter((b) => b.status === 'resolved').length;
      const failedCount = beatsDescending.filter((b) => b.status === 'failed').length;

      // Living monsters per beat & floor
      const livingMonsters: FloorLivingMonster[] = [];
      const livingMonstersByBeat: Record<string, FloorLivingMonster[]> = {};
      for (const b of beatsDescending) {
        const list: FloorLivingMonster[] = [];
        for (const t of b.arena?.tokens || []) {
          if (t.type !== 'monster') continue;
          const liveMon = (state.monsters || []).find((m) => m.id === t.id);
          const hp = liveMon ? liveMon.hp : t.hp;
          const maxHp = liveMon ? liveMon.maxHp : t.maxHp;
          if (hp === null || hp > 0) {
            const mon: FloorLivingMonster = {
              id: t.id,
              name: liveMon?.name || t.name,
              hp: hp ?? null,
              maxHp: maxHp ?? null,
              beatId: b.id,
              beatTitle: b.title,
            };
            list.push(mon);
            livingMonsters.push(mon);
          }
        }
        livingMonstersByBeat[b.id] = list;
      }

      // Active combat detection
      let activeCombatBeat: StoryBeat | null = null;
      let activeCombatRound: number | null = null;
      let activeTurnName: string | null = null;

      if (state.combat?.active && state.combat?.activeBeatId) {
        const synced = beatsDescending.find((b) => b.id === state.combat.activeBeatId);
        if (synced) {
          activeCombatBeat = synced;
          activeCombatRound = state.combat.round || 1;
          activeTurnName = state.combat.combatants?.[state.combat.turnIndex]?.name || null;
        }
      }
      if (!activeCombatBeat) {
        const fallback = beatsDescending.find(
          (b) =>
            Boolean(b.presented) &&
            isCombatBeat(b) &&
            b.status === 'active' &&
            (livingMonstersByBeat[b.id]?.length || 0) > 0,
        );
        if (fallback) {
          activeCombatBeat = fallback;
          activeCombatRound = fallback.savedCombat?.round || state.combat?.round || 1;
          const idx = fallback.savedCombat?.turnIndex ?? 0;
          activeTurnName = fallback.savedCombat?.combatants?.[idx]?.name || null;
        }
      }

      // Chests & NPCs
      const chestsTotal = beatsDescending.reduce((n, b) => n + (b.arena?.chests || []).length, 0);
      const chestsOpened = beatsDescending.reduce(
        (n, b) => n + (b.arena?.chests || []).filter((c) => c.opened).length,
        0,
      );
      const chestsUnopened = Math.max(0, chestsTotal - chestsOpened);
      const npcsTotal = beatsDescending.reduce(
        (n, b) => n + (b.arena?.tokens || []).filter((t) => t.type === 'npc').length,
        0,
      );
      const npcsClaimed = beatsDescending.reduce(
        (n, b) => n + (b.arena?.tokens || []).filter((t) => t.type === 'npc' && t.rewardClaimed).length,
        0,
      );

      // Defeated monsters deduplicated
      const defeatedIds = new Set<string>();
      for (const m of state.monsters || []) {
        if (Number(m.floor) === Number(fl.number) && ((m.hp !== null && m.hp <= 0) || m.healthTier === 'Defeated')) {
          defeatedIds.add(m.id);
        }
      }
      for (const b of beatsDescending) {
        for (const d of b.defeatedLog || []) {
          defeatedIds.add(d.monsterId);
        }
      }

      const historyEvents = unifiedLog.filter((e) => Number(e.floor) === Number(fl.number));

      return {
        floor: fl,
        accent,
        fogState,
        adventurers,
        hasWoundedOrDowned,
        beatsDescending,
        liveCount,
        hiddenCount,
        resolvedCount,
        failedCount,
        livingMonsters,
        livingMonstersByBeat,
        activeCombatBeat,
        activeCombatRound,
        activeTurnName,
        chestsTotal,
        chestsOpened,
        chestsUnopened,
        npcsTotal,
        npcsClaimed,
        defeatedMonstersCount: defeatedIds.size,
        historyEvents,
      };
    });
  }, [state, floors, partyFloor, unifiedLog]);

  if (!state) return null;

  const baseFloorSummary =
    floorSummaries.find((s) => Number(s.floor.number) === 1) || floorSummaries[0] || null;
  const upperFloorSummaries = floorSummaries
    .filter((s) => s.floor.number !== baseFloorSummary?.floor.number)
    .sort((a, b) => b.floor.number - a.floor.number);

  const highestFloor = floors.length > 0 ? floors[floors.length - 1].number : 1;
  const totalBeats = (state.storyBeats || []).length;
  const totalLiveBeats = (state.storyBeats || []).filter(
    (b) => Boolean(b.presented) && b.status !== 'resolved' && b.status !== 'failed',
  ).length;

  const selectedSummary =
    selectedFloor !== null
      ? floorSummaries.find((s) => Number(s.floor.number) === Number(selectedFloor)) || null
      : null;

  const filteredLog = unifiedLog.filter((e) => {
    if (logFloorFilter !== 'all' && Number(e.floor) !== Number(logFloorFilter)) return false;
    if (logCategoryFilter !== 'all' && e.filterBucket !== logCategoryFilter) return false;
    return true;
  });
  const visibleLog = filteredLog.slice(0, logLimit);
  const existingBeatIds = new Set((state.storyBeats || []).map((b) => b.id));

  const toggleFloor = (floorNum: number) => {
    setSelectedFloor((cur) => (cur === floorNum ? null : floorNum));
  };

  const handleDeleteFloor = async (floorNumber: number, floorTitle: string) => {
    if (!window.confirm(`Delete ${floorTitle}? Story beats and monsters on this floor will also be removed.`)) return;
    await sendAction('update_map', { subAction: 'delete_floor', floorNumber });
  };

  const renderFogBadge = (fogState: FloorSummary['fogState']) => {
    if (fogState === 'visible') return <span className="tag tag-cyan">👁 Visible</span>;
    if (fogState === 'fogged') return <span className="tag tag-outline">☁ Fogged</span>;
    return <span className="tag tag-gold">◐ Partial</span>;
  };

  return (
    <div className="dm-tower-shell">
      {/* SLIM DM TOWER HEADER + QUICK CONTROLS */}
      <section className="pstatus-vitals-card rpg-tower-header" aria-label="DM Tower Command Header">
        <div className="rpg-town-header-top">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1.05rem', color: '#f8fafc' }}>The Tower — DM Command</strong>
              <span className="tag tag-cyan">★ {partyFloor}F Active</span>
              <span className="tag tag-gold">{floors.length}F Built</span>
              <span className="tag tag-outline">
                {totalLiveBeats}/{totalBeats} Live
              </span>
              {state.combat?.active && (
                <span className="tag tag-crimson dm-tower-live-pulse">⚔ Combat R{state.combat.round || 1}</span>
              )}
            </div>
            <div className="muted small" style={{ marginTop: '2px' }}>
              Tap any floor on the Spire to inspect live status, toggle beats, or review floor history.
            </div>
          </div>

          <div className="dm-tower-toolbar">
            <button
              type="button"
              id="btn-dm-add-floor"
              className="btn btn-sm btn-gold"
              onClick={() =>
                sendAction('update_map', {
                  subAction: 'add_floor',
                  theme: newFloorTheme === 'auto' ? '' : newFloorTheme,
                  startFogged: true,
                })
              }
            >
              + Add {highestFloor + 1}F
            </button>
            <button
              type="button"
              id="btn-dm-reveal-all"
              className="btn btn-sm btn-cyan"
              onClick={() => sendAction('update_map', { subAction: 'set_fog_bulk', mode: 'reveal_all' })}
            >
              Reveal All
            </button>
            <button
              type="button"
              id="btn-dm-cover-all"
              className="btn btn-sm btn-outline"
              onClick={() => sendAction('update_map', { subAction: 'set_fog_bulk', mode: 'cover_all' })}
            >
              Fog All
            </button>
            <button
              type="button"
              className={`btn btn-sm ${architectOpen ? 'btn-gold' : 'btn-outline'}`}
              aria-expanded={architectOpen}
              onClick={() => setArchitectOpen((v) => !v)}
            >
              🎨 Architect {architectOpen ? '▴' : '▾'}
            </button>
          </div>
        </div>

        {/* COLLAPSIBLE TOWER ARCHITECT DRAWER */}
        {architectOpen && (
          <div id="dm-tower-theme-designer" className="dm-tower-architect-drawer">
            <div className="dm-architect-grid">
              <label className="dm-architect-field">
                <span className="small muted">Next Floor Theme</span>
                <select
                  value={newFloorTheme}
                  onChange={(e) => setNewFloorTheme(e.target.value)}
                  aria-label="New Floor Theme"
                >
                  <option value="auto">Auto Theme (1F Forest, 2F Desert, 3F Underworld)</option>
                  {renderThemeOptions()}
                </select>
              </label>

              <label className="dm-architect-field">
                <span className="small muted">Tower Theme Preset</span>
                <div className="btn-row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
                  <select
                    value={towerPreset}
                    onChange={(e) => setTowerPreset(e.target.value)}
                    aria-label="Tower Theme Preset"
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    <option value="classic">1F Forest -&gt; 2F Desert -&gt; 3F Underworld (3+ Floors)</option>
                    <option value="manhwa_climb">Manhwa Climb (Floor of Tests -&gt; Red Gate -&gt; Demon Castle)</option>
                    <option value="dnd_planes">D&amp;D Realms (Feywild -&gt; Underdark -&gt; Nine Hells)</option>
                    <option value="all_forest">All Floors: Forest</option>
                    <option value="all_desert">All Floors: Desert</option>
                    <option value="all_underworld">All Floors: Underworld</option>
                    <option value="all_obsidian">All Floors: Obsidian</option>
                  </select>
                  <button
                    type="button"
                    id="btn-dm-apply-tower-preset"
                    className="btn btn-sm btn-cyan"
                    onClick={() =>
                      sendAction('update_map', {
                        subAction: 'apply_tower_themes',
                        preset: towerPreset,
                        ensureFloors:
                          towerPreset === 'classic' || towerPreset === 'manhwa_climb' || towerPreset === 'dnd_planes'
                            ? 3
                            : undefined,
                      })
                    }
                  >
                    Apply Preset
                  </button>
                </div>
              </label>
            </div>

            <div id="dm-floor-theme-rows" className="demo-chips">
              {floors.map((fl) => (
                <label key={fl.number} className="chip-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span>{fl.number}F:</span>
                  <select
                    value={fl.theme}
                    style={{ width: 'auto', minHeight: '28px', padding: '2px 6px' }}
                    onChange={(e) =>
                      sendAction('update_map', {
                        subAction: 'set_floor_theme',
                        floorNumber: fl.number,
                        theme: e.target.value,
                      })
                    }
                  >
                    {renderThemeOptions()}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* MOBILE SUB-TABS */}
      <div className="dm-subtabs dm-tower-mobile-tabs" role="tablist" aria-label="DM Tower Views">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'spire'}
          className={`dm-subtab-btn ${mobileTab === 'spire' ? 'active' : ''}`}
          onClick={() => setMobileTab('spire')}
        >
          🗼 Tower Spire ({floors.length}F)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'log'}
          className={`dm-subtab-btn ${mobileTab === 'log' ? 'active' : ''}`}
          onClick={() => setMobileTab('log')}
        >
          📜 Campaign Log ({unifiedLog.length})
        </button>
      </div>

      {/* DESKTOP 2-COLUMN / MOBILE SWITCHED LAYOUT */}
      <div className="dm-tower-layout">
        {/* LEFT COLUMN: 2D PAINTED TOWER SPIRE + SELECTED FLOOR COMMAND DRAWER */}
        <div
          id="dm-tower-floors-beats"
          className={`dm-tower-col ${mobileTab !== 'spire' ? 'is-mobile-hidden' : ''}`}
        >
          <section className="pstats-panel rpg-tower-spire-panel" aria-label="DM 2D Tower Spire">
            <div className="rpg-tower-spire">
              <div className="rpg-tower-mist-cap">
                <span>??? • Uncharted Heights Above ({highestFloor + 1}F+)</span>
              </div>

              {upperFloorSummaries.length > 0 && (
                <div className="rpg-tower-upper-stack">
                  {upperFloorSummaries.map((sum) => {
                    const fl = sum.floor;
                    const isSelected = selectedFloor === fl.number;
                    const isPartyHere = partyFloor === fl.number || sum.adventurers.length > 0;
                    return (
                      <button
                        key={fl.number}
                        type="button"
                        className={`rpg-tower-tier ${isSelected ? 'is-selected' : ''}`}
                        style={
                          {
                            '--tier-color': sum.accent.color,
                            '--tier-glow': sum.accent.glow,
                            backgroundImage: `linear-gradient(180deg, rgba(6, 10, 20, 0.35), rgba(6, 10, 20, 0.72)), url('/assets/tower-tier-mid.jpg')`,
                          } as React.CSSProperties
                        }
                        onClick={() => toggleFloor(fl.number)}
                      >
                        <div className="rpg-tower-band dm-tower-band">
                          <div className="rpg-tower-band-left">
                            <span
                              className="rpg-tower-floor-pill"
                              style={{ borderColor: sum.accent.color, color: sum.accent.color }}
                            >
                              {fl.number}F
                            </span>
                            <div style={{ textAlign: 'left', minWidth: 0 }}>
                              <div className="rpg-tower-band-title">{fl.title}</div>
                              <div className="rpg-tower-band-sub">
                                {(fl.theme || 'obsidian').toUpperCase()} • {sum.resolvedCount}/{sum.beatsDescending.length}{' '}
                                Cleared
                                {sum.hiddenCount > 0 ? ` • ${sum.hiddenCount} Hidden` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="dm-tower-tier-badges">
                            {renderFogBadge(sum.fogState)}
                            {isPartyHere && (
                              <span className={`tag ${sum.hasWoundedOrDowned ? 'tag-crimson' : 'tag-gold'}`}>
                                ★ {Math.max(sum.adventurers.length, partyFloor === fl.number ? 1 : 0)} Adv
                              </span>
                            )}
                            {sum.activeCombatBeat ? (
                              <span className="tag tag-crimson dm-tower-live-pulse">
                                ⚔ LIVE R{sum.activeCombatRound || 1}
                              </span>
                            ) : (
                              sum.liveCount > 0 && <span className="tag tag-cyan">{sum.liveCount} Live</span>
                            )}
                            {sum.livingMonsters.length > 0 && (
                              <span className="tag tag-crimson">
                                {sum.livingMonsters.length} Threat{sum.livingMonsters.length === 1 ? '' : 's'}
                              </span>
                            )}
                            <span className="rpg-tower-chevron">{isSelected ? '▴' : '▾'}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* FOOT OF THE TOWER — 1F BASE ANCHOR */}
              {baseFloorSummary && (
                <button
                  type="button"
                  className={`rpg-tower-base-1f ${selectedFloor === baseFloorSummary.floor.number ? 'is-selected' : ''}`}
                  style={
                    {
                      '--tier-color': baseFloorSummary.accent.color,
                      '--tier-glow': baseFloorSummary.accent.glow,
                      backgroundImage: `linear-gradient(180deg, rgba(6, 10, 20, 0.16) 0%, rgba(6, 10, 20, 0.34) 52%, rgba(4, 7, 16, 0.9) 100%), url('/assets/tower-base-1f.jpg')`,
                    } as React.CSSProperties
                  }
                  onClick={() => toggleFloor(baseFloorSummary.floor.number)}
                >
                  <div className="rpg-tower-base-badges" style={{ flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {renderFogBadge(baseFloorSummary.fogState)}
                      {(partyFloor === baseFloorSummary.floor.number || baseFloorSummary.adventurers.length > 0) && (
                        <span className={`tag ${baseFloorSummary.hasWoundedOrDowned ? 'tag-crimson' : 'tag-gold'}`}>
                          ★ {Math.max(baseFloorSummary.adventurers.length, 1)} Adventurer
                          {baseFloorSummary.adventurers.length === 1 ? '' : 's'}
                        </span>
                      )}
                      {baseFloorSummary.activeCombatBeat && (
                        <span className="tag tag-crimson dm-tower-live-pulse">
                          ⚔ LIVE R{baseFloorSummary.activeCombatRound || 1}
                        </span>
                      )}
                      {baseFloorSummary.livingMonsters.length > 0 && (
                        <span className="tag tag-crimson">
                          {baseFloorSummary.livingMonsters.length} Threat
                          {baseFloorSummary.livingMonsters.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                    <span
                      className="tag"
                      style={{
                        borderColor: baseFloorSummary.accent.color,
                        color: baseFloorSummary.accent.color,
                        background: 'rgba(6,10,20,0.85)',
                      }}
                    >
                      {(baseFloorSummary.floor.theme || 'obsidian').toUpperCase()}
                    </span>
                  </div>

                  <div className="rpg-tower-band is-base dm-tower-band">
                    <div className="rpg-tower-band-left">
                      <span
                        className="rpg-tower-floor-pill"
                        style={{
                          borderColor: baseFloorSummary.accent.color,
                          color: baseFloorSummary.accent.color,
                        }}
                      >
                        {baseFloorSummary.floor.number}F
                      </span>
                      <div style={{ textAlign: 'left', minWidth: 0 }}>
                        <div className="rpg-tower-band-title">{baseFloorSummary.floor.title}</div>
                        <div className="rpg-tower-band-sub">
                          {baseFloorSummary.resolvedCount}/{baseFloorSummary.beatsDescending.length} Cleared
                          {baseFloorSummary.liveCount > 0 ? ` • ${baseFloorSummary.liveCount} Live` : ''}
                          {baseFloorSummary.hiddenCount > 0 ? ` • ${baseFloorSummary.hiddenCount} Hidden` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="rpg-tower-band-right">
                      <span className="rpg-tower-tap-hint">
                        {selectedFloor === baseFloorSummary.floor.number ? 'Hide Inspector ▴' : 'Inspect Floor ▾'}
                      </span>
                    </div>
                  </div>
                </button>
              )}
            </div>
          </section>

          {/* SELECTED FLOOR DM COMMAND DRAWER */}
          {selectedSummary && (
            <section
              className="pstats-panel rpg-tower-overview dm-floor-inspector"
              style={
                {
                  '--tier-color': selectedSummary.accent.color,
                  '--tier-glow': selectedSummary.accent.glow,
                  borderColor: selectedSummary.accent.color,
                  boxShadow: `0 0 22px ${selectedSummary.accent.glow}`,
                } as React.CSSProperties
              }
              aria-label={`Floor ${selectedSummary.floor.number} DM Inspector`}
            >
              <div className="panel-header" style={{ marginBottom: '4px', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <strong style={{ color: selectedSummary.accent.color, fontSize: '1.02rem' }}>
                    {selectedSummary.floor.number}F — {selectedSummary.floor.title}
                  </strong>
                  <span className="tag tag-green">
                    {(selectedSummary.floor.theme || 'obsidian').toUpperCase()}
                  </span>
                  {renderFogBadge(selectedSummary.fogState)}
                </div>

                <div className="btn-row">
                  {onCreateBeatForFloor && (
                    <button
                      type="button"
                      className="btn btn-xs btn-gold"
                      onClick={() => onCreateBeatForFloor(selectedSummary.floor.number)}
                    >
                      + New Beat on {selectedSummary.floor.number}F
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    onClick={() => setSelectedFloor(null)}
                  >
                    Close
                  </button>
                </div>
              </div>

              {selectedSummary.floor.description && (
                <div className="small muted" style={{ lineHeight: 1.4 }}>
                  {selectedSummary.floor.description}
                </div>
              )}

              {/* INLINE FLOOR CONTROLS STRIP */}
              <div className="dm-floor-controls-bar">
                <label className="dm-floor-theme-select">
                  <span className="small muted">Biome:</span>
                  <select
                    value={selectedSummary.floor.theme}
                    aria-label={`${selectedSummary.floor.number}F Biome Theme`}
                    onChange={(e) =>
                      sendAction('update_map', {
                        subAction: 'set_floor_theme',
                        floorNumber: selectedSummary.floor.number,
                        theme: e.target.value,
                      })
                    }
                  >
                    {renderThemeOptions()}
                  </select>
                </label>

                <div className="btn-row">
                  {selectedSummary.fogState !== 'visible' && (
                    <button
                      type="button"
                      className="btn btn-xs btn-cyan"
                      onClick={() =>
                        sendAction('update_map', {
                          subAction: 'floor_fog',
                          floorNumber: selectedSummary.floor.number,
                          covered: false,
                        })
                      }
                    >
                      👁 Reveal {selectedSummary.floor.number}F
                    </button>
                  )}
                  {selectedSummary.fogState !== 'fogged' && (
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() =>
                        sendAction('update_map', {
                          subAction: 'floor_fog',
                          floorNumber: selectedSummary.floor.number,
                          covered: true,
                        })
                      }
                    >
                      ☁ Fog {selectedSummary.floor.number}F
                    </button>
                  )}
                  {floors.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-xs btn-danger-outline"
                      onClick={() =>
                        handleDeleteFloor(selectedSummary.floor.number, selectedSummary.floor.title)
                      }
                    >
                      Delete Floor
                    </button>
                  )}
                </div>
              </div>

              {/* LIVE NOW vs HISTORY SO FAR SUB-TABS */}
              <div className="dm-subtabs dm-floor-subtabs" role="tablist" aria-label="Floor Inspector Views">
                <button
                  type="button"
                  role="tab"
                  aria-selected={floorInspectorTab === 'live'}
                  className={`dm-subtab-btn ${floorInspectorTab === 'live' ? 'active' : ''}`}
                  onClick={() => setFloorInspectorTab('live')}
                >
                  ⚡ Live Now ({selectedSummary.beatsDescending.length} Beat
                  {selectedSummary.beatsDescending.length === 1 ? '' : 's'})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={floorInspectorTab === 'history'}
                  className={`dm-subtab-btn ${floorInspectorTab === 'history' ? 'active' : ''}`}
                  onClick={() => setFloorInspectorTab('history')}
                >
                  📜 History So Far ({selectedSummary.resolvedCount + selectedSummary.failedCount + selectedSummary.historyEvents.length})
                </button>
              </div>

              {/* TAB 1: LIVE NOW */}
              {floorInspectorTab === 'live' ? (
                <div className="dm-floor-tab-body">
                  {selectedSummary.activeCombatBeat && (
                    <div className="dm-floor-live-banner">
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span className="tag tag-crimson dm-tower-live-pulse">⚔ ACTIVE COMBAT</span>
                          <strong>{selectedSummary.activeCombatBeat.title}</strong>
                          <span className="tag tag-gold">Round {selectedSummary.activeCombatRound || 1}</span>
                        </div>
                        {selectedSummary.activeTurnName && (
                          <div className="small muted" style={{ marginTop: '2px' }}>
                            Current Turn: <strong style={{ color: '#f8fafc' }}>{selectedSummary.activeTurnName}</strong>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-xs btn-gold"
                        onClick={() => setActiveBeatDetailId(selectedSummary.activeCombatBeat!.id)}
                      >
                        Enter Arena →
                      </button>
                    </div>
                  )}

                  {/* ADVENTURERS ON FLOOR */}
                  <div className="dm-floor-section">
                    <div className="dm-floor-section-title">
                      <span>Adventurers on {selectedSummary.floor.number}F</span>
                      <span className="muted small">{selectedSummary.adventurers.length} present</span>
                    </div>
                    {selectedSummary.adventurers.length > 0 ? (
                      <div className="stat-pills">
                        {selectedSummary.adventurers.map((adv) => (
                          <span
                            key={adv.id}
                            className="stat-pill"
                            style={{
                              borderColor:
                                adv.status === 'Downed'
                                  ? 'rgba(248, 113, 113, 0.65)'
                                  : adv.status === 'Wounded'
                                    ? 'rgba(251, 191, 36, 0.55)'
                                    : undefined,
                            }}
                          >
                            <b>{adv.name}</b> (Lv {adv.level}) • HP {adv.hp}/{adv.maxHp}
                            {adv.mp !== null ? ` • MP ${adv.mp}/${adv.maxMp}` : ''} • <i>{adv.status}</i>
                            {adv.conditions.length > 0 ? ` • ${adv.conditions.join(', ')}` : ''}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="muted small">No Adventurers currently positioned on this floor.</div>
                    )}
                  </div>

                  {/* LIVE SNAPSHOT PILLS */}
                  <div className="stat-pills">
                    <span className="stat-pill" style={{ borderColor: '#38bdf8', color: '#bae6fd' }}>
                      {selectedSummary.liveCount} Live Beat{selectedSummary.liveCount === 1 ? '' : 's'}
                    </span>
                    {selectedSummary.hiddenCount > 0 && (
                      <span className="stat-pill">
                        {selectedSummary.hiddenCount} Hidden Draft{selectedSummary.hiddenCount === 1 ? '' : 's'}
                      </span>
                    )}
                    <span
                      className="stat-pill"
                      style={
                        selectedSummary.livingMonsters.length > 0
                          ? { borderColor: '#f87171', color: '#fecaca' }
                          : undefined
                      }
                    >
                      {selectedSummary.livingMonsters.length} Living Monster
                      {selectedSummary.livingMonsters.length === 1 ? '' : 's'}
                    </span>
                    {selectedSummary.chestsUnopened > 0 && (
                      <span className="stat-pill" style={{ borderColor: '#fbbf24', color: '#fde68a' }}>
                        {selectedSummary.chestsUnopened} Unopened Chest
                        {selectedSummary.chestsUnopened === 1 ? '' : 's'}
                      </span>
                    )}
                    {selectedSummary.npcsTotal > 0 && (
                      <span className="stat-pill" style={{ borderColor: '#34d399', color: '#6ee7b7' }}>
                        {selectedSummary.npcsTotal} NPC{selectedSummary.npcsTotal === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  {/* BEATS TIMELINE ON THIS FLOOR */}
                  {selectedSummary.beatsDescending.length === 0 ? (
                    <div className="rpg-town-empty">
                      <strong>No Story Beats on {selectedSummary.floor.number}F Yet</strong>
                      <div className="small muted">
                        Use &ldquo;+ New Beat on {selectedSummary.floor.number}F&rdquo; above to craft an encounter or scene here.
                      </div>
                    </div>
                  ) : (
                    <div className="rpg-tower-timeline">
                      {selectedSummary.beatsDescending.map((b, idx) => {
                        const isResolved = b.status === 'resolved';
                        const isFailed = b.status === 'failed';
                        const isLiveBeat = Boolean(b.presented) && !isResolved && !isFailed;
                        const beatNum = selectedSummary.beatsDescending.length - idx;
                        const beatMons = selectedSummary.livingMonstersByBeat[b.id] || [];
                        const unopenedBeatChests = (b.arena?.chests || []).filter((c) => !c.opened).length;
                        const isThisSyncedCombat =
                          Boolean(state.combat?.active) && state.combat?.activeBeatId === b.id;

                        return (
                          <div key={b.id} className="rpg-timeline-item">
                            <div
                              className={`rpg-timeline-node ${
                                isLiveBeat ? 'is-active' : isResolved ? 'is-cleared' : isFailed ? 'is-failed' : ''
                              }`}
                              aria-hidden="true"
                            >
                              {isResolved ? '✓' : isFailed ? '✕' : isLiveBeat ? '●' : '○'}
                            </div>
                            <div className={`rpg-beat-card ${isLiveBeat ? 'is-active' : ''}`}>
                              <div className="rpg-beat-card-top">
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                    <span className="muted" style={{ fontSize: '0.68rem', fontWeight: 800 }}>
                                      #{beatNum}
                                    </span>
                                    <strong style={{ fontSize: '0.9rem', color: '#f8fafc' }}>{b.title}</strong>
                                    <span className={`tag ${b.presented ? 'tag-cyan' : 'tag-outline'}`}>
                                      {b.presented ? 'LIVE' : 'HIDDEN'}
                                    </span>
                                    <span
                                      className={`tag ${
                                        isResolved
                                          ? 'tag-green'
                                          : isFailed
                                            ? 'tag-crimson'
                                            : isLiveBeat
                                              ? 'tag-gold'
                                              : 'tag-outline'
                                      }`}
                                    >
                                      {String(b.status || 'upcoming').toUpperCase()}
                                    </span>
                                    {isThisSyncedCombat && (
                                      <span className="tag tag-crimson">
                                        R{state.combat.round || 1}
                                        {selectedSummary.activeTurnName ? ` • ${selectedSummary.activeTurnName}` : ''}
                                      </span>
                                    )}
                                    {beatMons.length > 0 && (
                                      <span className="tag tag-crimson">
                                        {beatMons.length} Threat{beatMons.length === 1 ? '' : 's'}
                                      </span>
                                    )}
                                    {unopenedBeatChests > 0 && (
                                      <span className="tag tag-gold">
                                        {unopenedBeatChests} Chest{unopenedBeatChests === 1 ? '' : 's'}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="dm-beat-actions-row">
                                  <button
                                    type="button"
                                    className={`btn btn-xs ${b.presented ? 'btn-outline' : 'btn-cyan'}`}
                                    onClick={() =>
                                      sendAction('story_action', {
                                        subAction: b.presented ? 'hide_beat' : 'present_beat',
                                        beatId: b.id,
                                      })
                                    }
                                  >
                                    {b.presented ? '🙈 Hide' : '👁 Present'}
                                  </button>
                                  <button
                                    type="button"
                                    className={`btn btn-xs ${isLiveBeat ? 'btn-gold' : 'btn-outline'}`}
                                    onClick={() => setActiveBeatDetailId(b.id)}
                                  >
                                    Open Beat →
                                  </button>
                                </div>
                              </div>

                              {beatMons.length > 0 && (
                                <div className="small muted">
                                  Active foes:{' '}
                                  {beatMons
                                    .slice(0, 5)
                                    .map((m) => (m.hp !== null ? `${m.name} (${m.hp}/${m.maxHp ?? m.hp})` : m.name))
                                    .join(', ')}
                                  {beatMons.length > 5 ? ` +${beatMons.length - 5} more` : ''}
                                </div>
                              )}

                              {b.narration && <div className="rpg-beat-narration">{b.narration}</div>}

                              {b.dmSecret && (
                                <div className="dm-beat-secret-box">
                                  <strong>DM Secret:</strong> {b.dmSecret}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                /* TAB 2: HISTORY SO FAR */
                <div className="dm-floor-tab-body">
                  <div className="stat-pills">
                    <span className="stat-pill" style={{ borderColor: '#34d399', color: '#6ee7b7' }}>
                      {selectedSummary.resolvedCount}/{selectedSummary.beatsDescending.length} Beats Cleared
                    </span>
                    {selectedSummary.failedCount > 0 && (
                      <span className="stat-pill" style={{ borderColor: '#f87171', color: '#fecaca' }}>
                        {selectedSummary.failedCount} Failed
                      </span>
                    )}
                    <span className="stat-pill">
                      {selectedSummary.defeatedMonstersCount} Monster
                      {selectedSummary.defeatedMonstersCount === 1 ? '' : 's'} Defeated
                    </span>
                    <span className="stat-pill" style={{ borderColor: '#fbbf24', color: '#fde68a' }}>
                      {selectedSummary.chestsOpened}/{selectedSummary.chestsTotal} Chests Opened
                    </span>
                    {selectedSummary.npcsTotal > 0 && (
                      <span className="stat-pill">
                        {selectedSummary.npcsClaimed}/{selectedSummary.npcsTotal} NPC Rewards
                      </span>
                    )}
                  </div>

                  {/* COMPLETED / FAILED BEAT SUMMARIES */}
                  {selectedSummary.beatsDescending.some(
                    (b) => b.status === 'resolved' || b.status === 'failed',
                  ) && (
                    <div className="dm-floor-section">
                      <div className="dm-floor-section-title">
                        <span>Beat Outcomes on {selectedSummary.floor.number}F</span>
                      </div>
                      <div className="list-stack" style={{ gap: '8px' }}>
                        {selectedSummary.beatsDescending
                          .filter((b) => b.status === 'resolved' || b.status === 'failed')
                          .map((b) => {
                            const isResolved = b.status === 'resolved';
                            return (
                              <div key={b.id} className="rpg-beat-card">
                                <div className="rpg-beat-card-top">
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                    <strong style={{ color: '#f8fafc' }}>{b.title}</strong>
                                    <span className={`tag ${isResolved ? 'tag-green' : 'tag-crimson'}`}>
                                      {isResolved ? 'CLEARED' : 'FAILED'}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-outline"
                                    onClick={() => setActiveBeatDetailId(b.id)}
                                  >
                                    Review Beat
                                  </button>
                                </div>
                                {b.victorySummary && (
                                  <div className="small" style={{ color: '#a7f3d0' }}>
                                    Cleared in {b.victorySummary.roundsTaken} round
                                    {b.victorySummary.roundsTaken === 1 ? '' : 's'} •{' '}
                                    {b.victorySummary.monstersDefeated} defeated • +{b.victorySummary.totalXpGained} XP
                                    {b.victorySummary.totalGoldGained > 0
                                      ? ` • +${b.victorySummary.totalGoldGained}G`
                                      : ''}
                                    {b.victorySummary.totalManaStonesGained > 0
                                      ? ` • +${b.victorySummary.totalManaStonesGained} Stones`
                                      : ''}
                                  </div>
                                )}
                                {b.defeatSummary && (
                                  <div className="small" style={{ color: '#fecaca' }}>
                                    Failed after Round {b.defeatSummary.roundExceeded}/
                                    {b.defeatSummary.maxRounds} ({b.defeatSummary.penalties.length} Adventurer
                                    {b.defeatSummary.penalties.length === 1 ? '' : 's'} penalized)
                                  </div>
                                )}
                                {b.defeatedLog && b.defeatedLog.length > 0 && (
                                  <div className="small muted">
                                    Slain: {b.defeatedLog.map((d) => d.monsterName).join(', ')}
                                  </div>
                                )}
                                {b.dmSecret && (
                                  <div className="dm-beat-secret-box">
                                    <strong>DM Secret:</strong> {b.dmSecret}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {/* FLOOR CHRONICLE TIMELINE */}
                  <div className="dm-floor-section">
                    <div className="dm-floor-section-title">
                      <span>Floor Event Log</span>
                      <span className="muted small">{selectedSummary.historyEvents.length} events</span>
                    </div>
                    {selectedSummary.historyEvents.length === 0 ? (
                      <div className="muted small">
                        No chronicle or combat events recorded on {selectedSummary.floor.number}F yet.
                      </div>
                    ) : (
                      <div className="dm-log-list">
                        {selectedSummary.historyEvents.slice(0, 25).map((ev) => (
                          <div key={ev.id} className={`dm-log-entry is-${ev.filterBucket}`}>
                            <div className="dm-log-entry-head">
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                <span className="tag tag-outline">{ev.category.toUpperCase()}</span>
                                <strong className="small" style={{ color: '#e2e8f0' }}>
                                  {ev.actor}
                                </strong>
                              </div>
                              <span className="muted" style={{ fontSize: '0.7rem' }}>
                                {formatEventTime(ev.timestamp)}
                              </span>
                            </div>
                            <div className="small" style={{ color: '#cbd5e1' }}>
                              {ev.summary}
                            </div>
                            {ev.details && <div className="muted small">{ev.details}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

        {/* RIGHT COLUMN (DESKTOP) / TAB 2 (MOBILE): UNIFIED CAMPAIGN LOG */}
        <aside
          className={`dm-tower-col ${mobileTab !== 'log' ? 'is-mobile-hidden' : ''}`}
          aria-label="Unified Campaign Log"
        >
          <section className="panel dm-campaign-log-panel">
            <div className="panel-header" style={{ marginBottom: '4px' }}>
              <div>
                <h3 style={{ margin: 0 }}>Campaign Log</h3>
                <div className="muted small">Chronological feed across all Tower floors</div>
              </div>
              <span className="tag tag-outline">{filteredLog.length} shown</span>
            </div>

            {/* FLOOR FILTER CHIPS */}
            <div className="dm-log-filters" role="group" aria-label="Filter log by floor">
              <button
                type="button"
                className={`chip-btn ${logFloorFilter === 'all' ? 'active' : ''}`}
                onClick={() => setLogFloorFilter('all')}
              >
                All Floors
              </button>
              {floors.map((fl) => (
                <button
                  key={fl.number}
                  type="button"
                  className={`chip-btn ${logFloorFilter === fl.number ? 'active' : ''}`}
                  onClick={() => setLogFloorFilter(fl.number)}
                >
                  {fl.number}F
                </button>
              ))}
            </div>

            {/* CATEGORY FILTER CHIPS */}
            <div className="dm-log-filters" role="group" aria-label="Filter log by category">
              {(
                [
                  ['all', 'All'],
                  ['story', 'Story'],
                  ['combat', 'Combat'],
                  ['loot', 'Loot'],
                  ['npc', 'NPC / Town'],
                  ['prompt', 'Prompts'],
                ] as Array<[LogCategoryFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`chip-btn ${logCategoryFilter === key ? 'active' : ''}`}
                  onClick={() => setLogCategoryFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* LOG STREAM */}
            {visibleLog.length === 0 ? (
              <div className="rpg-town-empty mt-xs">
                <strong>No Events Match Filter</strong>
                <div className="small muted">
                  Try selecting All Floors or All categories as Adventurers progress through the Tower.
                </div>
              </div>
            ) : (
              <div className="dm-log-list mt-xs">
                {visibleLog.map((ev) => (
                  <div key={ev.id} className={`dm-log-entry is-${ev.filterBucket}`}>
                    <div className="dm-log-entry-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        <span className="tag tag-gold">{ev.floor}F</span>
                        <span className="tag tag-outline">{ev.category.toUpperCase()}</span>
                        <strong className="small" style={{ color: '#e2e8f0' }}>
                          {ev.actor}
                        </strong>
                      </div>
                      <span className="muted" style={{ fontSize: '0.7rem' }}>
                        {formatEventTime(ev.timestamp)}
                      </span>
                    </div>
                    <div className="small" style={{ color: '#cbd5e1', lineHeight: 1.38 }}>
                      {ev.summary}
                    </div>
                    {ev.details && (
                      <div className="muted small" style={{ lineHeight: 1.35 }}>
                        {ev.details}
                      </div>
                    )}
                    {ev.beatId && existingBeatIds.has(ev.beatId) && (
                      <div>
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => setActiveBeatDetailId(ev.beatId!)}
                        >
                          Open Beat{ev.beatTitle ? `: ${ev.beatTitle}` : ''} →
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {filteredLog.length > logLimit && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setLogLimit((n) => n + 40)}
                  >
                    Load More ({filteredLog.length - logLimit} remaining)
                  </button>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
