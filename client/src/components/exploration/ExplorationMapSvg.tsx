import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ExplorationBeatState, ExplorationNode, ExplorationNodeKind } from '@shared/index';

export interface ExplorationPartyMemberChip {
  id: string;
  name: string;
  portraitUrl?: string | null;
  hp?: number;
}

export interface ExplorationMapSvgProps {
  exploration: ExplorationBeatState;
  isDm: boolean;
  showSecrets?: boolean;
  onToggleSecrets?: () => void;
  partyCount: number;
  partyMembers?: ExplorationPartyMemberChip[];
  myVoteNodeId?: string | null;
  locked?: boolean;
  busy?: boolean;
  onSelectNode: (nodeId: string) => void;
}

interface NodeStyleMeta {
  stroke: string;
  fillInner: string;
  fillOuter: string;
  label: string;
}

const NODE_KIND_META: Record<ExplorationNodeKind, NodeStyleMeta> = {
  origin: { stroke: '#38bdf8', fillInner: '#0e4c6d', fillOuter: '#08263b', label: 'Trailhead' },
  destination: { stroke: '#fbbf24', fillInner: '#78350f', fillOuter: '#3b1906', label: 'Destination' },
  landmark: { stroke: '#c084fc', fillInner: '#4c1d95', fillOuter: '#27104d', label: 'Landmark' },
  npc: { stroke: '#34d399', fillInner: '#065f46', fillOuter: '#043528', label: 'Traveler' },
  camp: { stroke: '#6ee7b7', fillInner: '#064e3b', fillOuter: '#032920', label: 'Campsite' },
  chest: { stroke: '#fbbf24', fillInner: '#854d0e', fillOuter: '#422006', label: 'Trail Cache' },
  hazard: { stroke: '#fb923c', fillInner: '#7c2d12', fillOuter: '#431407', label: 'Hazard' },
  ambush: { stroke: '#f87171', fillInner: '#7f1d1d', fillOuter: '#450a0a', label: 'Ambush' },
  crossroads: { stroke: '#60a5fa', fillInner: '#1e3a8a', fillOuter: '#102050', label: 'Crossroads' },
  unknown: { stroke: '#94a3b8', fillInner: '#1e293b', fillOuter: '#0f172a', label: 'Unexplored' },
};

interface BiomeOverworldPalette {
  bgStart: string;
  bgEnd: string;
  accent: string;
  contour: string;
  backdropUrl: string;
  sceneryProps: string[];
  weatherKind: 'mist' | 'snow' | 'ember' | 'mote';
}

function getBiomePalette(biomeRaw?: string, weatherLabel?: string): BiomeOverworldPalette {
  const b = String(biomeRaw || '').toLowerCase();
  const w = String(weatherLabel || '').toLowerCase();

  let weatherKind: BiomeOverworldPalette['weatherKind'] = 'mote';
  if (/snow|blizzard|frost|hail|ice/.test(w)) weatherKind = 'snow';
  else if (/ash|ember|cinder|heat|scorch|smoke/.test(w)) weatherKind = 'ember';
  else if (/mist|fog|rain|storm|cloud/.test(w)) weatherKind = 'mist';

  if (/frost|ice|glacier|red_gate/.test(b)) {
    return {
      bgStart: '#071426',
      bgEnd: '#0d2238',
      accent: '#7dd3fc',
      contour: 'rgba(186, 230, 253, 0.14)',
      backdropUrl: '/assets/arenas/arena-frost.jpg',
      sceneryProps: ['/assets/terrain/prop-cliff.png', '/assets/terrain/prop-boulder.png'],
      weatherKind: weatherKind === 'mote' ? 'snow' : weatherKind,
    };
  }
  if (/obsidian|fire|lava|inferno|dragon|demon|nine_hells|floor_of_tests/.test(b)) {
    return {
      bgStart: '#170a0f',
      bgEnd: '#261116',
      accent: '#fb923c',
      contour: 'rgba(253, 186, 116, 0.14)',
      backdropUrl: '/assets/arenas/arena-volcanic.jpg',
      sceneryProps: ['/assets/terrain/prop-cliff.png', '/assets/terrain/prop-boulder.png'],
      weatherKind: weatherKind === 'mote' ? 'ember' : weatherKind,
    };
  }
  if (/desert|dune|sand|canyon|sun/.test(b)) {
    return {
      bgStart: '#1c1208',
      bgEnd: '#2b1c0c',
      accent: '#fbbf24',
      contour: 'rgba(253, 230, 138, 0.14)',
      backdropUrl: '/assets/arenas/arena-desert.jpg',
      sceneryProps: ['/assets/terrain/prop-boulder.png', '/assets/terrain/prop-cliff.png'],
      weatherKind,
    };
  }
  if (/forest|feywild|murim|jeju|jungle/.test(b)) {
    return {
      bgStart: '#071814',
      bgEnd: '#0c241d',
      accent: '#34d399',
      contour: 'rgba(110, 231, 183, 0.14)',
      backdropUrl: '/assets/arenas/arena-forest.jpg',
      sceneryProps: ['/assets/terrain/prop-tree.png', '/assets/terrain/prop-brush.png'],
      weatherKind: weatherKind === 'mote' ? 'mist' : weatherKind,
    };
  }
  if (/sky|celestial|astral|star|sanctuary|shinsu/.test(b)) {
    return {
      bgStart: '#091228',
      bgEnd: '#102042',
      accent: '#fbbf24',
      contour: 'rgba(186, 230, 253, 0.14)',
      backdropUrl: '/assets/arenas/arena-shinsu.jpg',
      sceneryProps: ['/assets/terrain/prop-cliff.png', '/assets/terrain/prop-brush.png'],
      weatherKind: 'mote',
    };
  }
  return {
    bgStart: '#080e1d',
    bgEnd: '#111c34',
    accent: '#38bdf8',
    contour: 'rgba(148, 163, 184, 0.14)',
    backdropUrl: '/assets/arenas/arena-dungeon.jpg',
    sceneryProps: ['/assets/terrain/prop-boulder.png', '/assets/terrain/prop-cliff.png'],
    weatherKind,
  };
}

function clampPct(val: number): number {
  if (!Number.isFinite(val)) return 50;
  return Math.max(0, Math.min(100, val));
}

function truncateLabel(text: string, maxLen = 24): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function computeCurvedEdge(x1: number, y1: number, x2: number, y2: number, idx: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  const sign = idx % 2 === 0 ? 1 : -1;
  const offset = Math.min(26, Math.max(12, dist * 0.14)) * sign;
  const cx = (x1 + x2) / 2 + nx * offset;
  const cy = (y1 + y2) / 2 + ny * offset;
  const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
  const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
  return {
    d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
    midX,
    midY,
  };
}

function NodeCrestIcon({ kind, accent }: { kind: ExplorationNodeKind; accent: string }) {
  switch (kind) {
    case 'origin':
      return (
        <g pointerEvents="none">
          <line x1="-6" y1="-11" x2="-6" y2="11" stroke="#e0f2fe" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M -5 -10 L 10 -5 L -5 1 Z" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1.2" strokeLinejoin="round" />
        </g>
      );
    case 'destination':
      return (
        <g pointerEvents="none" stroke="#fef3c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M -12 -8 Q 0 -13 12 -8" stroke="#fbbf24" strokeWidth="2.8" />
          <line x1="-10" y1="-4" x2="10" y2="-4" stroke="#fbbf24" strokeWidth="2.2" />
          <line x1="-7" y1="-8" x2="-7" y2="10" />
          <line x1="7" y1="-8" x2="7" y2="10" />
          <path d="M -3 10 L -3 2 Q 0 -1 3 2 L 3 10" fill="rgba(251, 191, 36, 0.35)" />
        </g>
      );
    case 'landmark':
      return (
        <g pointerEvents="none" fill="none" stroke="#f3e8ff" strokeWidth="1.8" strokeLinejoin="round">
          <polygon points="0,-12 7,-4 5,10 -5,10 -7,-4" fill="rgba(192, 132, 252, 0.32)" />
          <line x1="0" y1="-6" x2="0" y2="6" stroke="#e9d5ff" />
          <circle cx="0" cy="-2" r="2.2" fill="#e9d5ff" />
        </g>
      );
    case 'npc':
      return (
        <g pointerEvents="none" fill="none" stroke="#d1fae5" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="0" cy="-5" r="4.5" fill="rgba(52, 211, 153, 0.35)" />
          <path d="M -9 10 C -8 2 8 2 9 10 Z" fill="rgba(52, 211, 153, 0.35)" />
        </g>
      );
    case 'camp':
      return (
        <g pointerEvents="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M -9 9 L 9 5 M -9 5 L 9 9" stroke="#d97706" strokeWidth="2.4" />
          <path d="M 0 -10 C 5 -4 7 1 0 6 C -7 1 -5 -4 0 -10 Z" fill="#fb923c" stroke="#fef3c7" strokeWidth="1.3" />
          <path d="M 0 -3 C 2 0 3 2 0 5 C -3 2 -2 0 0 -3 Z" fill="#fde047" />
        </g>
      );
    case 'chest':
      return (
        <g pointerEvents="none" stroke="#fef3c7" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="-10" y="-6" width="20" height="14" rx="2.5" fill="rgba(245, 158, 11, 0.4)" />
          <line x1="-10" y1="-1" x2="10" y2="-1" />
          <rect x="-2.2" y="-3" width="4.4" height="5" rx="1" fill="#fde047" />
        </g>
      );
    case 'hazard':
      return (
        <g pointerEvents="none">
          <polygon points="0,-11 11,9 -11,9" fill="rgba(249, 115, 22, 0.35)" stroke="#fed7aa" strokeWidth="1.8" strokeLinejoin="round" />
          <line x1="0" y1="-4" x2="0" y2="2" stroke="#fff7ed" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="0" cy="5.5" r="1.3" fill="#fff7ed" />
        </g>
      );
    case 'ambush':
      return (
        <g pointerEvents="none" stroke="#fee2e2" strokeWidth="2.2" strokeLinecap="round">
          <line x1="-9" y1="-9" x2="9" y2="9" />
          <line x1="9" y1="-9" x2="-9" y2="9" />
          <line x1="-9" y1="3" x2="-3" y2="9" stroke="#fca5a5" strokeWidth="1.8" />
          <line x1="9" y1="3" x2="3" y2="9" stroke="#fca5a5" strokeWidth="1.8" />
        </g>
      );
    case 'crossroads':
      return (
        <g pointerEvents="none" stroke="#dbeafe" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <line x1="0" y1="-10" x2="0" y2="11" />
          <path d="M -2 -8 L 9 -8 L 11 -5.5 L 9 -3 L -2 -3 Z" fill="rgba(96, 165, 250, 0.45)" />
          <path d="M 2 -1 L -9 -1 L -11 1.5 L -9 4 L 2 4 Z" fill="rgba(96, 165, 250, 0.45)" />
        </g>
      );
    default:
      return (
        <text
          textAnchor="middle"
          dominantBaseline="central"
          y="1"
          fontSize="19"
          fontWeight="900"
          fill={accent}
          pointerEvents="none"
        >
          ?
        </text>
      );
  }
}

const SCENERY_CANDIDATE_SLOTS: Array<{ x: number; y: number; size: number; opacity: number }> = [
  { x: 64, y: 58, size: 54, opacity: 0.42 },
  { x: 734, y: 58, size: 56, opacity: 0.4 },
  { x: 66, y: 378, size: 58, opacity: 0.44 },
  { x: 398, y: 46, size: 46, opacity: 0.34 },
  { x: 400, y: 392, size: 48, opacity: 0.36 },
  { x: 224, y: 52, size: 44, opacity: 0.34 },
  { x: 580, y: 386, size: 46, opacity: 0.34 },
  { x: 736, y: 312, size: 48, opacity: 0.32 },
];

export function ExplorationMapSvg({
  exploration,
  isDm,
  showSecrets = false,
  onToggleSecrets,
  partyCount,
  partyMembers = [],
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
      const svgX = 56 + (clampPct(node.x) / 100) * 688;
      const svgY = 62 + (clampPct(node.y) / 100) * 308;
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

  const palette = useMemo(
    () => getBiomePalette(exploration.biome, exploration.weather?.label),
    [exploration.biome, exploration.weather?.label],
  );

  const sceneryPlacements = useMemo(() => {
    const coords = Array.from(nodeCoords.values());
    const placed: Array<{ x: number; y: number; size: number; opacity: number; href: string }> = [];
    for (let i = 0; i < SCENERY_CANDIDATE_SLOTS.length; i++) {
      const slot = SCENERY_CANDIDATE_SLOTS[i];
      const tooClose = coords.some((c) => Math.hypot(c.x - slot.x, c.y - slot.y) < 68);
      if (!tooClose) {
        placed.push({
          ...slot,
          href: palette.sceneryProps[i % palette.sceneryProps.length],
        });
      }
      if (placed.length >= 6) break;
    }
    return placed;
  }, [nodeCoords, palette.sceneryProps]);

  const activePartyChips = useMemo(
    () => partyMembers.filter((m) => Number(m.hp ?? 1) > 0).slice(0, 3),
    [partyMembers],
  );

  const totalVoters = Math.max(1, partyCount);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startScrollLeft: number;
    dragged: boolean;
  }>({ active: false, pointerId: -1, startX: 0, startScrollLeft: 0, dragged: false });
  const suppressClickUntilRef = useRef(0);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    const el = canvasWrapRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      dragged: false,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const el = canvasWrapRef.current;
    if (!drag.active || !el) return;
    const dx = e.clientX - drag.startX;
    if (!drag.dragged && Math.abs(dx) > 5) {
      drag.dragged = true;
      setIsDragging(true);
      el.setPointerCapture?.(e.pointerId);
    }
    if (drag.dragged) {
      el.scrollLeft = drag.startScrollLeft - dx;
    }
  };

  const finishCanvasDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    const el = canvasWrapRef.current;
    if (drag.dragged) {
      suppressClickUntilRef.current = Date.now() + 150;
      if (el?.hasPointerCapture?.(drag.pointerId)) {
        el.releasePointerCapture(drag.pointerId);
      }
    }
    dragStateRef.current = { active: false, pointerId: -1, startX: 0, startScrollLeft: 0, dragged: false };
    setIsDragging(false);
  };

  useEffect(() => {
    const el = canvasWrapRef.current;
    const coord = nodeCoords.get(exploration.currentNodeId);
    if (!el || !coord) return;
    if (el.scrollWidth <= el.clientWidth) return;
    const targetX = (coord.x / 800) * el.scrollWidth - el.clientWidth / 2;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const clamped = Math.max(0, Math.min(maxScroll, targetX));
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ left: clamped, behavior: 'smooth' });
    } else {
      el.scrollLeft = clamped;
    }
  }, [exploration.currentNodeId, nodeCoords]);

  return (
    <div className="exp-map-panel panel">
      <div className="exp-map-head">
        <div className="exp-map-route">
          <span className="exp-map-route-kicker">OVERWORLD TRAIL</span>
          <strong className="exp-map-route-label">
            {exploration.originLabel} &rarr; {exploration.destinationLabel}
          </strong>
        </div>
        <span className="exp-map-swipe-hint" aria-hidden="true">
          &harr; Swipe trail
        </span>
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

      <div
        ref={canvasWrapRef}
        className={`exp-map-canvas-wrap${isDragging ? ' is-dragging' : ''}`}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={finishCanvasDrag}
        onPointerCancel={finishCanvasDrag}
        onPointerLeave={finishCanvasDrag}
      >
        <svg
          className="exp-map-svg"
          viewBox="0 0 800 440"
          role="img"
          aria-label={`Exploration trail map from ${exploration.originLabel} to ${exploration.destinationLabel}`}
        >
          <defs>
            <clipPath id="expMapClip">
              <rect x="0" y="0" width="800" height="440" rx="14" />
            </clipPath>
            <linearGradient id="expMapBgGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={palette.bgStart} />
              <stop offset="100%" stopColor={palette.bgEnd} />
            </linearGradient>
            <radialGradient id="expMapVignette" cx="50%" cy="48%" r="64%">
              <stop offset="0%" stopColor="#040812" stopOpacity="0.22" />
              <stop offset="68%" stopColor="#040812" stopOpacity="0.56" />
              <stop offset="100%" stopColor="#03060e" stopOpacity="0.88" />
            </radialGradient>
            <radialGradient id="expFogCloudGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.28" />
              <stop offset="65%" stopColor="#64748b" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#334155" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="expMistWispGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#e2e8f0" stopOpacity="0.16" />
              <stop offset="55%" stopColor="#cbd5e1" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#cbd5e1" stopOpacity="0" />
            </radialGradient>
            <filter id="expMistBlur" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="16" />
            </filter>
            <filter id="expNodeShadow" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#020617" floodOpacity="0.85" />
            </filter>
            {activePartyChips.map((chip, idx) => (
              <clipPath key={`chip-clip-${chip.id}`} id={`expPartyAvatarClip-${idx}`}>
                <circle cx="0" cy="0" r="10" />
              </clipPath>
            ))}
          </defs>

          <g clipPath="url(#expMapClip)">
            {/* Base & Painted Biome Terrain Backdrop */}
            <rect x="0" y="0" width="800" height="440" fill="url(#expMapBgGrad)" />
            <image
              href={palette.backdropUrl}
              x="0"
              y="0"
              width="800"
              height="440"
              preserveAspectRatio="xMidYMid slice"
              opacity="0.54"
            />
            <rect x="0" y="0" width="800" height="440" fill="url(#expMapVignette)" />

            {/* Subtle Topographic Contour Rings */}
            <g fill="none" stroke={palette.contour} strokeWidth="1" strokeDasharray="6 6" pointerEvents="none">
              <ellipse cx="400" cy="220" rx="340" ry="185" />
              <ellipse cx="400" cy="220" rx="250" ry="132" />
              <ellipse cx="400" cy="220" rx="150" ry="76" />
            </g>

            {/* Off-Trail Biome Scenery Props */}
            <g pointerEvents="none">
              {sceneryPlacements.map((prop, idx) => (
                <image
                  key={`scenery-${idx}`}
                  href={prop.href}
                  x={prop.x - prop.size / 2}
                  y={prop.y - prop.size / 2}
                  width={prop.size}
                  height={prop.size}
                  opacity={prop.opacity}
                />
              ))}
            </g>

            {/* Ambient Weather Atmosphere */}
            <g pointerEvents="none">
              {palette.weatherKind === 'mist' && (
                <g filter="url(#expMistBlur)">
                  <ellipse cx="190" cy="126" rx="165" ry="54" fill="url(#expMistWispGrad)" className="exp-weather-mist" />
                  <ellipse cx="590" cy="154" rx="185" ry="58" fill="url(#expMistWispGrad)" className="exp-weather-mist is-slow" />
                  <ellipse cx="340" cy="336" rx="190" ry="52" fill="url(#expMistWispGrad)" className="exp-weather-mist" />
                </g>
              )}
              {palette.weatherKind === 'snow' &&
                Array.from({ length: 14 }).map((_, i) => (
                  <circle
                    key={`snow-${i}`}
                    cx={(i * 61 + 25) % 780}
                    cy={(i * 37 + 20) % 410}
                    r={i % 3 === 0 ? 2.2 : 1.5}
                    fill="#e0f2fe"
                    opacity="0.55"
                    className={`exp-weather-snow${i % 2 === 0 ? ' is-slow' : ''}`}
                  />
                ))}
              {palette.weatherKind === 'ember' &&
                Array.from({ length: 12 }).map((_, i) => (
                  <circle
                    key={`ember-${i}`}
                    cx={(i * 73 + 35) % 770}
                    cy={(i * 43 + 40) % 400}
                    r={i % 2 === 0 ? 2.1 : 1.4}
                    fill="#fb923c"
                    opacity="0.65"
                    className={`exp-weather-ember${i % 2 === 0 ? ' is-slow' : ''}`}
                  />
                ))}
              {palette.weatherKind === 'mote' &&
                Array.from({ length: 10 }).map((_, i) => (
                  <circle
                    key={`mote-${i}`}
                    cx={(i * 83 + 40) % 760}
                    cy={(i * 47 + 30) % 400}
                    r={i % 2 === 0 ? 2 : 1.4}
                    fill={palette.accent}
                    opacity="0.5"
                    className={`exp-weather-mote${i % 2 === 0 ? ' is-slow' : ''}`}
                  />
                ))}
            </g>

            {/* Ornamental Cartographer Frame + Compass Rose */}
            <rect
              x="10"
              y="10"
              width="780"
              height="420"
              rx="10"
              fill="none"
              stroke="rgba(251, 191, 36, 0.24)"
              strokeWidth="1.2"
              pointerEvents="none"
            />
            <g transform="translate(744, 386)" opacity="0.38" pointerEvents="none">
              <circle cx="0" cy="0" r="24" fill="rgba(4, 8, 16, 0.55)" stroke="#fbbf24" strokeWidth="1" />
              <polygon points="0,-21 4,-4 21,0 4,4 0,21 -4,4 -21,0 -4,-4" fill="#fbbf24" fillOpacity="0.7" />
              <polygon points="0,-14 2.5,-2.5 14,0 2.5,2.5 0,14 -2.5,2.5 -14,0 -2.5,-2.5" fill="#e2e8f0" transform="rotate(45)" />
              <text textAnchor="middle" y="-26" fontSize="8" fontWeight="800" fill="#fde68a">N</text>
            </g>

            {/* Winding Curved Trails */}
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

                const { d, midX, midY } = computeCurvedEdge(
                  fromEntry.x,
                  fromEntry.y,
                  toEntry.x,
                  toEntry.y,
                  idx,
                );

                let strokeColor = '#94a3b8';
                if (bothVisited) {
                  strokeColor = '#fbbf24';
                } else if (bothVisible && edge.danger === 'safe') {
                  strokeColor = '#34d399';
                } else if (bothVisible && edge.danger === 'perilous') {
                  strokeColor = '#fb923c';
                } else if (touchesCurrent) {
                  strokeColor = '#38bdf8';
                }

                return (
                  <g key={`${edge.from}-${edge.to}-${idx}`}>
                    {/* Dark Trail Shadow Casing */}
                    <path
                      d={d}
                      fill="none"
                      stroke="rgba(3, 7, 16, 0.85)"
                      strokeWidth={bothVisited ? 9 : 6.5}
                      strokeLinecap="round"
                    />
                    {bothVisited && (
                      <path
                        d={d}
                        fill="none"
                        stroke="#fbbf24"
                        strokeOpacity="0.28"
                        strokeWidth="12"
                        strokeLinecap="round"
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      stroke={strokeColor}
                      strokeOpacity={bothVisited ? 0.96 : touchesCurrent ? 0.92 : 0.48}
                      strokeWidth={bothVisited ? 3.8 : touchesCurrent ? 3.0 : 2.2}
                      strokeDasharray={bothVisited ? undefined : touchesCurrent ? '8 7' : '5 6'}
                      strokeLinecap="round"
                      className={touchesCurrent && !bothVisited ? 'exp-trail-marching' : undefined}
                    />
                    {edge.label && bothVisible && (() => {
                      let labelY = midY;
                      for (const nc of nodeCoords.values()) {
                        if (Math.abs(midX - nc.x) < 78 && labelY > nc.y - 36 && labelY < nc.y + 56) {
                          labelY = labelY <= nc.y ? Math.max(24, nc.y - 42) : Math.min(416, nc.y + 62);
                        }
                      }
                      return (
                        <g transform={`translate(${midX}, ${labelY})`} pointerEvents="none">
                          <rect
                            x="-44"
                            y="-9"
                            width="88"
                            height="17"
                            rx="8"
                            fill="rgba(5, 10, 20, 0.9)"
                            stroke="rgba(251, 191, 36, 0.3)"
                            strokeWidth="0.85"
                          />
                          <text
                            textAnchor="middle"
                            y="3"
                            fill="#e2e8f0"
                            fontSize="9"
                            fontWeight="600"
                          >
                            {truncateLabel(edge.label, 14)}
                          </text>
                        </g>
                      );
                    })()}
                  </g>
                );
              })}
            </g>

            {/* Waypoint Medallions */}
            <g aria-label="Waypoints">
              {nodes.map((node) => {
                const coord = nodeCoords.get(node.id);
                if (!coord) return null;

                const isCurrent = node.id === exploration.currentNodeId;
                const isAdjacent = adjacentIds.has(node.id);
                const isVisible = Boolean(node.revealed || (isDm && showSecrets));
                const isSecretHiddenFromPlayers = Boolean(isDm && showSecrets && !node.revealed);
                const canSelect = !locked && !busy && !isCurrent && (isDm || isAdjacent);

                const effectiveKind: ExplorationNodeKind = isVisible ? node.kind : 'unknown';
                const meta = NODE_KIND_META[effectiveKind] || NODE_KIND_META.unknown;
                const displayTitle = isVisible ? node.title : 'Unexplored';
                const clippedTitle = truncateLabel(displayTitle, 24);
                const ribbonWidth = Math.max(92, Math.min(164, clippedTitle.length * 6.4 + 22));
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
                    role={canSelect ? 'button' : undefined}
                    tabIndex={canSelect ? 0 : -1}
                    aria-label={`${isVisible ? node.title : 'Unexplored Waypoint'}${isCurrent ? ' (Current Party Location)' : ''}${voteCount > 0 ? ` (${voteCount}/${totalVoters} votes)` : ''}`}
                    onClick={() => {
                      if (busy || Date.now() < suppressClickUntilRef.current) return;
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
                    <circle r={canSelect ? 56 : 48} fill="transparent" />

                    {/* Fog-of-War Mist Clouds around Unrevealed Nodes */}
                    {!isVisible && (
                      <g pointerEvents="none" className="exp-weather-mist">
                        <circle cx="-12" cy="-6" r="28" fill="url(#expFogCloudGrad)" />
                        <circle cx="14" cy="4" r="26" fill="url(#expFogCloudGrad)" />
                        <circle cx="0" cy="-12" r="24" fill="url(#expFogCloudGrad)" />
                      </g>
                    )}

                    {/* Pulsing Gold Halo on Current Node */}
                    {isCurrent && (
                      <circle
                        r="34"
                        fill="none"
                        stroke="#fbbf24"
                        strokeWidth="2.4"
                        className="exp-svg-pulse-ring"
                      />
                    )}

                    {/* Adjacent Reachable Ring */}
                    {!isCurrent && isAdjacent && !locked && (
                      <circle
                        r="30"
                        fill="none"
                        stroke={iVotedHere ? '#fbbf24' : '#38bdf8'}
                        strokeOpacity="0.72"
                        strokeWidth="1.9"
                        strokeDasharray="4 4"
                      />
                    )}

                    {/* Secret DM Fog Ring */}
                    {isSecretHiddenFromPlayers && (
                      <circle
                        r="30"
                        fill="none"
                        stroke="#c084fc"
                        strokeOpacity="0.78"
                        strokeWidth="1.6"
                        strokeDasharray="3 3"
                      />
                    )}

                    {/* Beveled RPG Medallion */}
                    <g filter="url(#expNodeShadow)">
                      <circle
                        r="25"
                        fill="#050914"
                        stroke="rgba(15, 23, 42, 0.95)"
                        strokeWidth="2"
                      />
                      <circle
                        className="exp-svg-node-disc"
                        r="22.5"
                        fill={isVisible ? meta.fillOuter : 'rgba(15, 23, 42, 0.92)'}
                        stroke={strokeColor}
                        strokeWidth={isCurrent ? 3 : 2.1}
                        strokeDasharray={isVisible ? undefined : '4 3'}
                      />
                      <circle
                        r="17.5"
                        fill={isVisible ? meta.fillInner : 'rgba(30, 41, 59, 0.7)'}
                        stroke="rgba(255, 255, 255, 0.14)"
                        strokeWidth="0.9"
                      />
                    </g>

                    {/* Vector Crest Icon */}
                    <NodeCrestIcon kind={effectiveKind} accent={isVisible ? strokeColor : '#94a3b8'} />

                    {/* Active Party Marker + Mini Portrait Chips */}
                    {isCurrent && (
                      <g transform="translate(0, -39)" pointerEvents="none">
                        {activePartyChips.length > 0 ? (
                          <g
                            transform={`translate(${-((activePartyChips.length - 1) * 18) / 2}, 0)`}
                          >
                            {activePartyChips.map((chip, cIdx) => (
                              <g key={chip.id} transform={`translate(${cIdx * 18}, 0)`}>
                                <circle cx="0" cy="0" r="11.5" fill="#090d16" stroke="#fbbf24" strokeWidth="1.8" />
                                {chip.portraitUrl ? (
                                  <image
                                    href={chip.portraitUrl}
                                    x="-10"
                                    y="-10"
                                    width="20"
                                    height="20"
                                    preserveAspectRatio="xMidYMid slice"
                                    clipPath={`url(#expPartyAvatarClip-${cIdx})`}
                                  />
                                ) : (
                                  <text
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fontSize="9.5"
                                    fontWeight="900"
                                    fill="#fde68a"
                                  >
                                    {chip.name.slice(0, 1).toUpperCase()}
                                  </text>
                                )}
                              </g>
                            ))}
                          </g>
                        ) : (
                          <>
                            <polygon
                              points="0,-10 9,0 0,8 -9,0"
                              fill="#fbbf24"
                              stroke="#090d16"
                              strokeWidth="1.8"
                            />
                            <circle cx="0" cy="-1" r="2.6" fill="#090d16" />
                          </>
                        )}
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
                      <g transform="translate(0, -33)" pointerEvents="none">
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

                    {/* Waypoint Title Nameplate */}
                    <g transform="translate(0, 38)" pointerEvents="none">
                      <rect
                        x={-ribbonWidth / 2}
                        y="-9.5"
                        width={ribbonWidth}
                        height="19"
                        rx="6"
                        fill="rgba(5, 9, 18, 0.9)"
                        stroke={isCurrent ? 'rgba(251, 191, 36, 0.65)' : 'rgba(148, 163, 184, 0.35)'}
                        strokeWidth="1"
                      />
                      <text
                        textAnchor="middle"
                        y="3.5"
                        fontSize="10.2"
                        fontWeight={isCurrent ? '800' : '600'}
                        fill={isCurrent ? '#fde68a' : isVisible ? '#f1f5f9' : '#94a3b8'}
                      >
                        {clippedTitle}
                      </text>
                    </g>
                  </g>
                );
              })}
            </g>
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
