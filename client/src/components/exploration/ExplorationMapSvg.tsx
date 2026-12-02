import React, { useMemo } from 'react';
import type { ExplorationBeatState, ExplorationNode, ExplorationNodeKind } from '@shared/index';

export interface ExplorationMapSvgProps {
  exploration: ExplorationBeatState;
  isDm: boolean;
  showSecrets?: boolean;
  onToggleSecrets?: () => void;
  partyCount: number;
  myVoteNodeId?: string | null;
  locked?: boolean;
  busy?: boolean;
  onSelectNode: (nodeId: string) => void;
}

interface NodeStyleMeta {
  glyph: string;
  stroke: string;
  fill: string;
  label: string;
}

const NODE_KIND_META: Record<ExplorationNodeKind, NodeStyleMeta> = {
  origin: { glyph: '🚩', stroke: '#38bdf8', fill: 'rgba(14, 116, 144, 0.45)', label: 'Trailhead' },
  destination: { glyph: '⛩️', stroke: '#fbbf24', fill: 'rgba(180, 83, 9, 0.48)', label: 'Destination' },
  landmark: { glyph: '🗿', stroke: '#a855f7', fill: 'rgba(107, 33, 168, 0.45)', label: 'Landmark' },
  npc: { glyph: '💬', stroke: '#10b981', fill: 'rgba(6, 95, 70, 0.48)', label: 'Traveler' },
  camp: { glyph: '⛺', stroke: '#34d399', fill: 'rgba(6, 78, 59, 0.5)', label: 'Campsite' },
  chest: { glyph: '📦', stroke: '#fbbf24', fill: 'rgba(146, 64, 14, 0.48)', label: 'Trail Cache' },
  hazard: { glyph: '⚠️', stroke: '#f97316', fill: 'rgba(154, 52, 18, 0.48)', label: 'Hazard' },
  ambush: { glyph: '⚔️', stroke: '#ef4444', fill: 'rgba(153, 27, 27, 0.5)', label: 'Ambush' },
  crossroads: { glyph: '🔀', stroke: '#60a5fa', fill: 'rgba(30, 64, 175, 0.45)', label: 'Crossroads' },
  unknown: { glyph: '?', stroke: '#94a3b8', fill: 'rgba(30, 41, 59, 0.72)', label: 'Unexplored' },
};

function getBiomePalette(biomeRaw?: string): { bgStart: string; bgEnd: string; accent: string; grid: string } {
  const b = String(biomeRaw || '').toLowerCase();
  if (/frost|ice|glacier|red_gate/.test(b)) {
    return { bgStart: '#071426', bgEnd: '#0d2238', accent: '#7dd3fc', grid: 'rgba(125, 211, 252, 0.08)' };
  }
  if (/obsidian|fire|lava|inferno|dragon|demon|nine_hells|floor_of_tests/.test(b)) {
    return { bgStart: '#170a0f', bgEnd: '#261116', accent: '#fb923c', grid: 'rgba(251, 146, 60, 0.08)' };
  }
  if (/shadow|underdark|necropolis|abyss|underworld|floor_of_death|double_dungeon/.test(b)) {
    return { bgStart: '#0f091d', bgEnd: '#1a1030', accent: '#c084fc', grid: 'rgba(192, 132, 252, 0.08)' };
  }
  if (/forest|feywild|murim|jeju|jungle/.test(b)) {
    return { bgStart: '#071814', bgEnd: '#0c241d', accent: '#34d399', grid: 'rgba(52, 211, 153, 0.08)' };
  }
  if (/sky|celestial|astral|star|sanctuary|shinsu/.test(b)) {
    return { bgStart: '#091228', bgEnd: '#102042', accent: '#fbbf24', grid: 'rgba(251, 191, 36, 0.08)' };
  }
  return { bgStart: '#070d1d', bgEnd: '#0f1c36', accent: '#38bdf8', grid: 'rgba(56, 189, 248, 0.08)' };
}

function clampPct(val: number): number {
  if (!Number.isFinite(val)) return 50;
  return Math.max(0, Math.min(100, val));
}

function truncateLabel(text: string, maxLen = 19): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function ExplorationMapSvg({
  exploration,
  isDm,
  showSecrets = false,
  onToggleSecrets,
  partyCount,
  myVoteNodeId,
  locked = false,
  busy = false,
  onSelectNode,
}: ExplorationMapSvgProps) {
  const nodes = exploration.nodes || [];
  const edges = exploration.edges || [];

  const nodeCoords = useMemo(() => {
    const map = new Map<string, { x: number; y: number; node: ExplorationNode }>();
    for (const node of nodes) {
      const svgX = 48 + (clampPct(node.x) / 100) * 704;
      const svgY = 56 + (clampPct(node.y) / 100) * 320;
      map.set(node.id, { x: svgX, y: svgY, node });
    }
    return map;
  }, [nodes]);

  const adjacentIds = useMemo(() => {
    const set = new Set<string>();
    for (const edge of edges) {
      if (edge.from === exploration.currentNodeId) set.add(edge.to);
      else if (edge.to === exploration.currentNodeId) set.add(edge.from);
    }
    return set;
  }, [edges, exploration.currentNodeId]);

  const votesByNode = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const targetId of Object.values(exploration.moveVotes || {})) {
      if (targetId) counts[targetId] = (counts[targetId] || 0) + 1;
    }
    return counts;
  }, [exploration.moveVotes]);

  const palette = useMemo(() => getBiomePalette(exploration.biome), [exploration.biome]);
  const totalVoters = Math.max(1, partyCount);

  return (
    <div className="exp-map-panel panel">
      <div className="exp-map-head">
        <div className="exp-map-route">
          <span className="exp-map-route-kicker">POINT-CRAWL TRAIL</span>
          <strong className="exp-map-route-label">
            {exploration.originLabel} &rarr; {exploration.destinationLabel}
          </strong>
        </div>
        {isDm && onToggleSecrets && (
          <button
            type="button"
            id="btn-exp-toggle-secrets"
            className={`btn btn-sm ${showSecrets ? 'btn-purple' : 'btn-outline'}`}
            onClick={onToggleSecrets}
            aria-pressed={showSecrets}
          >
            {showSecrets ? '👁️ Secrets Visible' : '👁️ Show Secrets'}
          </button>
        )}
      </div>

      <div className="exp-map-canvas-wrap">
        <svg
          className="exp-map-svg"
          viewBox="0 0 800 440"
          role="img"
          aria-label={`Exploration trail map from ${exploration.originLabel} to ${exploration.destinationLabel}`}
        >
          <defs>
            <linearGradient id="expMapBgGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={palette.bgStart} />
              <stop offset="100%" stopColor={palette.bgEnd} />
            </linearGradient>
            <radialGradient id="expMapGlow" cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor={palette.accent} stopOpacity="0.16" />
              <stop offset="100%" stopColor={palette.accent} stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect x="0" y="0" width="800" height="440" rx="14" fill="url(#expMapBgGrad)" />
          <rect x="0" y="0" width="800" height="440" rx="14" fill="url(#expMapGlow)" />

          {/* Subtle Cartographer Grid */}
          {[120, 240, 360, 480, 600, 720].map((gx) => (
            <line key={`vg-${gx}`} x1={gx} y1="16" x2={gx} y2="424" stroke={palette.grid} strokeWidth="1" />
          ))}
          {[88, 176, 264, 352].map((gy) => (
            <line key={`hg-${gy}`} x1="16" y1={gy} x2="784" y2={gy} stroke={palette.grid} strokeWidth="1" />
          ))}

          {/* Edges / Trails */}
          <g aria-label="Trail Paths">
            {edges.map((edge, idx) => {
              const fromEntry = nodeCoords.get(edge.from);
              const toEntry = nodeCoords.get(edge.to);
              if (!fromEntry || !toEntry) return null;

              const bothVisited = Boolean(fromEntry.node.visited && toEntry.node.visited);
              const touchesCurrent =
                edge.from === exploration.currentNodeId || edge.to === exploration.currentNodeId;
              const fromVisible = Boolean(fromEntry.node.revealed || (isDm && showSecrets));
              const toVisible = Boolean(toEntry.node.revealed || (isDm && showSecrets));
              const bothVisible = fromVisible && toVisible;

              let strokeColor = '#475569';
              if (bothVisited) {
                strokeColor = '#fbbf24';
              } else if (bothVisible && edge.danger === 'safe') {
                strokeColor = '#34d399';
              } else if (bothVisible && edge.danger === 'perilous') {
                strokeColor = '#fb923c';
              } else if (touchesCurrent) {
                strokeColor = '#38bdf8';
              }

              const mx = (fromEntry.x + toEntry.x) / 2;
              const my = (fromEntry.y + toEntry.y) / 2;

              return (
                <g key={`${edge.from}-${edge.to}-${idx}`}>
                  {bothVisited && (
                    <line
                      x1={fromEntry.x}
                      y1={fromEntry.y}
                      x2={toEntry.x}
                      y2={toEntry.y}
                      stroke="#fbbf24"
                      strokeOpacity="0.24"
                      strokeWidth="9"
                      strokeLinecap="round"
                    />
                  )}
                  <line
                    x1={fromEntry.x}
                    y1={fromEntry.y}
                    x2={toEntry.x}
                    y2={toEntry.y}
                    stroke={strokeColor}
                    strokeOpacity={bothVisited ? 0.92 : touchesCurrent ? 0.85 : 0.52}
                    strokeWidth={bothVisited ? 3.5 : touchesCurrent ? 2.8 : 2.2}
                    strokeDasharray={bothVisited ? undefined : '7 6'}
                    strokeLinecap="round"
                  />
                  {edge.label && bothVisible && (
                    <g transform={`translate(${mx}, ${my})`} pointerEvents="none">
                      <rect
                        x="-42"
                        y="-9"
                        width="84"
                        height="17"
                        rx="8"
                        fill="rgba(7, 11, 20, 0.84)"
                        stroke="rgba(148, 163, 184, 0.28)"
                        strokeWidth="0.8"
                      />
                      <text
                        textAnchor="middle"
                        y="3"
                        fill="#cbd5e1"
                        fontSize="9.2"
                        fontWeight="600"
                      >
                        {truncateLabel(edge.label, 14)}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* Waypoint Nodes */}
          <g aria-label="Waypoints">
            {nodes.map((node) => {
              const coord = nodeCoords.get(node.id);
              if (!coord) return null;

              const isCurrent = node.id === exploration.currentNodeId;
              const isAdjacent = adjacentIds.has(node.id);
              const isVisible = Boolean(node.revealed || (isDm && showSecrets));
              const isSecretHiddenFromPlayers = Boolean(isDm && showSecrets && !node.revealed);
              const canSelect =
                !locked && !busy && !isCurrent && (isDm || isAdjacent);

              const effectiveKind: ExplorationNodeKind = isVisible ? node.kind : 'unknown';
              const meta = NODE_KIND_META[effectiveKind] || NODE_KIND_META.unknown;
              const displayTitle = isVisible ? node.title : 'Unexplored';
              const voteCount = votesByNode[node.id] || 0;
              const iVotedHere = myVoteNodeId === node.id;

              const strokeColor = isCurrent
                ? '#fbbf24'
                : isAdjacent && !locked
                  ? '#38bdf8'
                  : meta.stroke;

              return (
                <g
                  key={node.id}
                  transform={`translate(${coord.x}, ${coord.y})`}
                  className={`exp-svg-node${canSelect ? ' is-clickable' : ''}${isCurrent ? ' is-current' : ''}`}
                  role="button"
                  tabIndex={canSelect ? 0 : -1}
                  aria-label={`${isVisible ? node.title : 'Unexplored Waypoint'}${isCurrent ? ' (Current Party Location)' : ''}${voteCount > 0 ? ` (${voteCount}/${totalVoters} votes)` : ''}`}
                  onClick={() => {
                    if (busy) return;
                    onSelectNode(node.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (!busy) onSelectNode(node.id);
                    }
                  }}
                >
                  <title>
                    {isVisible
                      ? `${node.title} (${meta.label})${node.resolved ? ' • Cleared' : ''}${isSecretHiddenFromPlayers ? ' [Hidden from Adventurers]' : ''}`
                      : 'Unexplored Waypoint — click if adjacent to vote travel'}
                  </title>

                  {/* >= 44px effective touch target even on 375px screens */}
                  <circle r={canSelect ? 52 : 46} fill="transparent" />

                  {/* Pulsing Gold Halo on Current Node */}
                  {isCurrent && (
                    <circle
                      r="33"
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth="2.5"
                      className="exp-svg-pulse-ring"
                    />
                  )}

                  {/* Adjacent Reachable Ring */}
                  {!isCurrent && isAdjacent && !locked && (
                    <circle
                      r="29"
                      fill="none"
                      stroke={iVotedHere ? '#fbbf24' : '#38bdf8'}
                      strokeOpacity="0.6"
                      strokeWidth="1.8"
                      strokeDasharray="4 4"
                    />
                  )}

                  {/* Secret DM Fog Ring */}
                  {isSecretHiddenFromPlayers && (
                    <circle
                      r="29"
                      fill="none"
                      stroke="#c084fc"
                      strokeOpacity="0.7"
                      strokeWidth="1.6"
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Main Waypoint Disc */}
                  <circle
                    className="exp-svg-node-disc"
                    r="23"
                    fill={isVisible ? meta.fill : 'rgba(15, 23, 42, 0.88)'}
                    stroke={strokeColor}
                    strokeWidth={isCurrent ? 3 : 2.2}
                    strokeDasharray={isVisible ? undefined : '4 3'}
                    opacity={!isVisible ? 0.86 : node.visited ? 1 : 0.92}
                  />

                  {/* Node Icon / Fogged ? */}
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    y={effectiveKind === 'unknown' ? 1 : 0}
                    fontSize={effectiveKind === 'unknown' ? '20' : '18'}
                    fontWeight="800"
                    fill={effectiveKind === 'unknown' ? '#94a3b8' : '#f8fafc'}
                    pointerEvents="none"
                  >
                    {meta.glyph}
                  </text>

                  {/* Pulsing Gold Party Pin Above Current Node */}
                  {isCurrent && (
                    <g transform="translate(0, -37)" pointerEvents="none">
                      <polygon
                        points="0,-10 9,0 0,8 -9,0"
                        fill="#fbbf24"
                        stroke="#090d16"
                        strokeWidth="1.8"
                      />
                      <circle cx="0" cy="-1" r="2.6" fill="#090d16" />
                    </g>
                  )}

                  {/* Resolved Checkmark Badge */}
                  {isVisible && node.resolved && node.kind !== 'origin' && node.kind !== 'destination' && (
                    <g transform="translate(17, -17)" pointerEvents="none">
                      <circle r="8.5" fill="#059669" stroke="#090d16" strokeWidth="1.5" />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="10"
                        fontWeight="900"
                        fill="#ffffff"
                      >
                        ✓
                      </text>
                    </g>
                  )}

                  {/* DM Secret Fog Pill */}
                  {isSecretHiddenFromPlayers && (
                    <g transform="translate(-17, -18)" pointerEvents="none">
                      <rect x="-14" y="-7" width="28" height="14" rx="7" fill="#581c87" stroke="#c084fc" strokeWidth="1" />
                      <text textAnchor="middle" y="3" fontSize="8" fontWeight="800" fill="#f3e8ff">
                        FOG
                      </text>
                    </g>
                  )}

                  {/* Vote Count Badge (1/2) */}
                  {voteCount > 0 && !isCurrent && (
                    <g transform="translate(0, -32)" pointerEvents="none">
                      <rect
                        x="-19"
                        y="-10"
                        width="38"
                        height="18"
                        rx="9"
                        fill={iVotedHere ? '#d97706' : '#0284c7'}
                        stroke="#090d16"
                        strokeWidth="1.5"
                      />
                      <text
                        textAnchor="middle"
                        y="2"
                        fontSize="10.5"
                        fontWeight="800"
                        fill="#ffffff"
                      >
                        {voteCount}/{totalVoters}
                      </text>
                    </g>
                  )}

                  {/* Waypoint Title Label */}
                  <g transform="translate(0, 38)" pointerEvents="none">
                    <rect
                      x="-56"
                      y="-9"
                      width="112"
                      height="18"
                      rx="6"
                      fill="rgba(7, 11, 20, 0.86)"
                      stroke={isCurrent ? 'rgba(251, 191, 36, 0.55)' : 'rgba(51, 65, 85, 0.7)'}
                      strokeWidth="0.9"
                    />
                    <text
                      textAnchor="middle"
                      y="3.5"
                      fontSize="10.5"
                      fontWeight={isCurrent ? '800' : '600'}
                      fill={isCurrent ? '#fde68a' : isVisible ? '#e2e8f0' : '#94a3b8'}
                    >
                      {truncateLabel(displayTitle, 17)}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div className="exp-map-legend">
        <span className="exp-legend-item">
          <span className="exp-legend-dot is-party" /> Party Pin
        </span>
        <span className="exp-legend-item">
          <span className="exp-legend-dot is-avail" /> Adjacent Path
        </span>
        <span className="exp-legend-item">
          <span className="exp-legend-dot is-visited" /> Traveled
        </span>
        <span className="exp-legend-item">
          <span className="exp-legend-dot is-fog" /> Fogged (?)
        </span>
      </div>
    </div>
  );
}
