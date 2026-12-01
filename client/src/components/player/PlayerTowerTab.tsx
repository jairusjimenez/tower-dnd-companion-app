import React, { useState } from 'react';
import { useVtt } from '../../context/VttContext';

function getBiomeAccent(theme?: string): { color: string; glow: string } {
  const t = String(theme || 'obsidian').toLowerCase();
  if (/forest|jungle|swamp|grove|nature/.test(t)) {
    return { color: '#34d399', glow: 'rgba(52, 211, 153, 0.32)' };
  }
  if (/volcan|lava|fire|inferno|ember|ash/.test(t)) {
    return { color: '#fb923c', glow: 'rgba(251, 146, 60, 0.34)' };
  }
  if (/frost|ice|glacier|snow|winter/.test(t)) {
    return { color: '#7dd3fc', glow: 'rgba(125, 211, 252, 0.34)' };
  }
  if (/void|shadow|abyss|crypt|dark|night/.test(t)) {
    return { color: '#c084fc', glow: 'rgba(192, 132, 252, 0.34)' };
  }
  if (/celestial|light|sanctuary|spire|holy|gold/.test(t)) {
    return { color: '#fbbf24', glow: 'rgba(251, 191, 36, 0.34)' };
  }
  return { color: '#38bdf8', glow: 'rgba(56, 189, 248, 0.32)' };
}

export function PlayerTowerTab({ onOpenBeat }: { onOpenBeat: (beatId: string) => void }) {
  const { state } = useVtt();
  const [selectedFloor, setSelectedFloor] = useState<number | null>(null);

  if (!state?.map?.floors) return null;

  const floors = [...state.map.floors].sort((a, b) => a.number - b.number);
  const baseFloor = floors.find((f) => Number(f.number) === 1) || floors[0];
  const upperFloors = floors
    .filter((f) => f.number !== baseFloor?.number)
    .sort((a, b) => b.number - a.number);

  const highestFloor = floors.length > 0 ? floors[floors.length - 1].number : 1;
  const partyFloor = Math.max(1, Number(state.map.currentFloor || baseFloor?.number || 1));

  const getFloorBeatsDescending = (floorNum: number) => {
    const matching = (state.storyBeats || []).filter(
      (b) => Number(b.floor) === Number(floorNum) && Boolean(b.presented),
    );
    return [...matching].reverse();
  };

  const countLivingMonsters = (beatId: string) => {
    const beat = (state.storyBeats || []).find((b) => b.id === beatId);
    if (!beat) return 0;
    return (beat.arena?.tokens || []).filter((t) => {
      if (t.type !== 'monster') return false;
      const liveMon = (state.monsters || []).find((m) => m.id === t.id);
      return liveMon ? liveMon.hp === null || liveMon.hp > 0 : t.hp === null || t.hp > 0;
    }).length;
  };

  const totalDiscoveredBeats = (state.storyBeats || []).filter((b) => Boolean(b.presented)).length;
  const baseBeats = baseFloor ? getFloorBeatsDescending(baseFloor.number) : [];
  const baseAccent = getBiomeAccent(baseFloor?.theme);

  const selFloorObj =
    selectedFloor !== null ? floors.find((f) => Number(f.number) === Number(selectedFloor)) || null : null;
  const selBeats = selFloorObj ? getFloorBeatsDescending(selFloorObj.number) : [];
  const selAccent = getBiomeAccent(selFloorObj?.theme);
  const selCleared = selBeats.filter((b) => b.status === 'resolved').length;
  const selActive = selBeats.filter((b) => b.status !== 'resolved' && b.status !== 'failed').length;
  const selLivingMons = selBeats.reduce((sum, b) => sum + countLivingMonsters(b.id), 0);
  const selOpenedChests = selBeats.reduce(
    (sum, b) => sum + (b.arena?.chests || []).filter((c) => c.opened).length,
    0,
  );

  const toggleFloor = (floorNum: number) => {
    setSelectedFloor((cur) => (cur === floorNum ? null : floorNum));
  };

  return (
    <div id="p-tower-floors-beats" className="pstats-shell">
      {/* TOWER ASCENT HEADER */}
      <section className="pstatus-vitals-card rpg-tower-header" aria-label="Tower Ascent Header">
        <div className="rpg-town-header-top">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1.05rem', color: '#f8fafc' }}>The Tower</strong>
              <span className="tag tag-cyan">★ {partyFloor}F Active</span>
              <span className="tag tag-gold">{highestFloor}F Reached</span>
            </div>
            <div className="muted small" style={{ marginTop: '2px' }}>
              Tap any floor on the Spire to inspect its encounters &amp; cleared beats
            </div>
          </div>
          <span className="tag tag-outline">{totalDiscoveredBeats} Beat{totalDiscoveredBeats === 1 ? '' : 's'} Logged</span>
        </div>
      </section>

      {/* INTERACTIVE 2D MODULAR TOWER SPIRE */}
      <section className="pstats-panel rpg-tower-spire-panel" aria-label="2D Tower Spire">
        <div className="rpg-tower-spire">
          {/* MIST SHROUD CAP */}
          <div className="rpg-tower-mist-cap">
            <span>??? • Uncharted Heights Above</span>
          </div>

          {/* STACKABLE UPPER FLOORS (2F+, HIGHEST ON TOP) */}
          {upperFloors.length > 0 && (
            <div className="rpg-tower-upper-stack">
              {upperFloors.map((fl) => {
                const flBeats = getFloorBeatsDescending(fl.number);
                const accent = getBiomeAccent(fl.theme);
                const isSelected = selectedFloor === fl.number;
                const isHere = partyFloor === fl.number;
                return (
                  <button
                    key={fl.number}
                    type="button"
                    className={`rpg-tower-tier readonly-allow ${isSelected ? 'is-selected' : ''}`}
                    style={
                      {
                        '--tier-color': accent.color,
                        '--tier-glow': accent.glow,
                        backgroundImage: `linear-gradient(180deg, rgba(6, 10, 20, 0.35), rgba(6, 10, 20, 0.65)), url('/assets/tower-tier-mid.jpg')`,
                      } as React.CSSProperties
                    }
                    onClick={() => toggleFloor(fl.number)}
                  >
                    <div className="rpg-tower-band">
                      <div className="rpg-tower-band-left">
                        <span className="rpg-tower-floor-pill" style={{ borderColor: accent.color, color: accent.color }}>
                          {fl.number}F
                        </span>
                        <div style={{ textAlign: 'left', minWidth: 0 }}>
                          <div className="rpg-tower-band-title">{fl.title}</div>
                          <div className="rpg-tower-band-sub">
                            {(fl.theme || 'obsidian').toUpperCase()} • {flBeats.length} Beat{flBeats.length === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>
                      <div className="rpg-tower-band-right">
                        {isHere && <span className="tag tag-gold">★ Here</span>}
                        <span className="rpg-tower-chevron">{isSelected ? '▴' : '▾'}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* FOOT OF THE TOWER — 1F BASE ANCHOR */}
          {baseFloor && (
            <button
              type="button"
              className={`rpg-tower-base-1f readonly-allow ${selectedFloor === baseFloor.number ? 'is-selected' : ''}`}
              style={
                {
                  '--tier-color': baseAccent.color,
                  '--tier-glow': baseAccent.glow,
                  backgroundImage: `linear-gradient(180deg, rgba(6, 10, 20, 0.14) 0%, rgba(6, 10, 20, 0.25) 55%, rgba(4, 7, 16, 0.88) 100%), url('/assets/tower-base-1f.jpg')`,
                } as React.CSSProperties
              }
              onClick={() => toggleFloor(baseFloor.number)}
            >
              <div className="rpg-tower-base-badges">
                {partyFloor === baseFloor.number ? (
                  <span className="tag tag-gold">★ Party Here</span>
                ) : (
                  <span />
                )}
                <span className="tag" style={{ borderColor: baseAccent.color, color: baseAccent.color, background: 'rgba(6,10,20,0.85)' }}>
                  {(baseFloor.theme || 'obsidian').toUpperCase()}
                </span>
              </div>

              <div className="rpg-tower-band is-base">
                <div className="rpg-tower-band-left">
                  <span className="rpg-tower-floor-pill" style={{ borderColor: baseAccent.color, color: baseAccent.color }}>
                    {baseFloor.number}F
                  </span>
                  <div style={{ textAlign: 'left', minWidth: 0 }}>
                    <div className="rpg-tower-band-title">{baseFloor.title}</div>
                    <div className="rpg-tower-band-sub">
                      Foot of the Tower • {baseBeats.length} Beat{baseBeats.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>
                <div className="rpg-tower-band-right">
                  <span className="rpg-tower-tap-hint">
                    {selectedFloor === baseFloor.number ? 'Hide Beats ▴' : 'Inspect Beats ▾'}
                  </span>
                </div>
              </div>
            </button>
          )}
        </div>
      </section>

      {/* CLICK-TO-REVEAL DESCENDING FLOOR OVERVIEW */}
      {selFloorObj && (
        <section
          className="pstats-panel rpg-tower-overview"
          style={
            {
              '--tier-color': selAccent.color,
              '--tier-glow': selAccent.glow,
              borderColor: selAccent.color,
              boxShadow: `0 0 22px ${selAccent.glow}`,
            } as React.CSSProperties
          }
          aria-label={`Floor ${selFloorObj.number} Beat Overview`}
        >
          <div className="panel-header" style={{ marginBottom: '2px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <strong style={{ color: selAccent.color, fontSize: '1rem' }}>
                {selFloorObj.number}F — {selFloorObj.title}
              </strong>
              <span className="tag tag-green">{(selFloorObj.theme || 'obsidian').toUpperCase()}</span>
            </div>
            <button type="button" className="btn btn-xs btn-outline readonly-allow" onClick={() => setSelectedFloor(null)}>
              Close
            </button>
          </div>

          {selFloorObj.description && (
            <div className="small muted" style={{ lineHeight: 1.4 }}>{selFloorObj.description}</div>
          )}

          <div className="stat-pills" style={{ marginTop: '2px' }}>
            <span className="stat-pill">{selBeats.length} Beat{selBeats.length === 1 ? '' : 's'}</span>
            <span className="stat-pill" style={{ borderColor: '#34d399', color: '#6ee7b7' }}>
              {selCleared} Cleared
            </span>
            {selActive > 0 && (
              <span className="stat-pill" style={{ borderColor: '#38bdf8', color: '#bae6fd' }}>
                {selActive} Active
              </span>
            )}
            {selLivingMons > 0 && (
              <span className="stat-pill" style={{ borderColor: '#f87171', color: '#fecaca' }}>
                {selLivingMons} Threat{selLivingMons === 1 ? '' : 's'}
              </span>
            )}
            {selOpenedChests > 0 && (
              <span className="stat-pill" style={{ borderColor: '#fbbf24', color: '#fde68a' }}>
                {selOpenedChests} Chest{selOpenedChests === 1 ? '' : 's'} Opened
              </span>
            )}
          </div>

          {selBeats.length === 0 ? (
            <div className="rpg-town-empty mt-xs">
              <strong>No Beats Recorded Yet</strong>
              <div className="small muted">No story or combat beats have unfolded on {selFloorObj.number}F yet.</div>
            </div>
          ) : (
            <div className="rpg-tower-timeline mt-xs">
              {selBeats.map((b, idx) => {
                const isResolved = b.status === 'resolved';
                const isFailed = b.status === 'failed';
                const isActive = !isResolved && !isFailed;
                const beatNum = selBeats.length - idx;
                const livingMons = countLivingMonsters(b.id);

                return (
                  <div key={b.id} className="rpg-timeline-item">
                    <div
                      className={`rpg-timeline-node ${
                        isActive ? 'is-active' : isResolved ? 'is-cleared' : 'is-failed'
                      }`}
                      aria-hidden="true"
                    >
                      {isResolved ? '✓' : isFailed ? '✕' : '●'}
                    </div>
                    <div className={`rpg-beat-card ${isActive ? 'is-active' : ''}`}>
                      <div className="rpg-beat-card-top">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span className="muted" style={{ fontSize: '0.68rem', fontWeight: 800 }}>
                              #{beatNum}
                            </span>
                            <strong style={{ fontSize: '0.9rem', color: '#f8fafc' }}>{b.title}</strong>
                            <span
                              className={`tag ${
                                isActive ? 'tag-cyan' : isResolved ? 'tag-green' : 'tag-crimson'
                              }`}
                            >
                              {isActive ? 'ACTIVE' : isResolved ? 'CLEARED' : 'FAILED'}
                            </span>
                            {livingMons > 0 && (
                              <span className="tag tag-crimson">
                                {livingMons} Monster{livingMons === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-xs readonly-allow ${isActive ? 'btn-gold' : 'btn-outline'}`}
                          onClick={() => onOpenBeat(b.id)}
                        >
                          {isActive ? 'Enter Beat →' : 'View Beat'}
                        </button>
                      </div>
                      {b.narration && <div className="rpg-beat-narration">{b.narration}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
