import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  SETTLEMENT_MAP_COLS,
  SETTLEMENT_MAP_ROWS,
  SETTLEMENT_PLOTS,
  getDistrictEntityPositions,
  getSettlementPlotAtCell,
  type Character,
  type CityRoyalty,
  type Settlement,
  type SettlementBuildingType,
  type SettlementResident,
} from '@shared/index';
import { drawSettlementMapCanvas } from '../../canvas/drawSettlementMap';
import {
  evaluateStepMotion,
  prefersReducedMotion,
  type TapRipple,
  type TokenMotionPose,
  type WalkDustPuff,
} from '../../canvas/walkMotion';

interface SettlementMapCanvasProps {
  settlement: Settlement;
  characters?: Record<string, Character>;
  currentCharacterId?: string | null;
  activeDistrictId?: string | null;
  readOnly?: boolean;
  onWalkToTile?: (x: number, y: number) => Promise<void> | void;
  onWalkToBuilding?: (buildingType: SettlementBuildingType) => Promise<void> | void;
  onSelectBuilding?: (buildingType: SettlementBuildingType) => void;
  onSelectResident?: (resident: SettlementResident) => void;
  onSelectRoyalty?: (royalty: CityRoyalty) => void;
}

const STEP_MS = 135;

export function SettlementMapCanvas({
  settlement,
  characters = {},
  currentCharacterId = null,
  activeDistrictId = null,
  readOnly = false,
  onWalkToTile,
  onWalkToBuilding,
  onSelectBuilding,
  onSelectResident,
  onSelectRoyalty,
}: SettlementMapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredBuilding, setHoveredBuilding] = useState<SettlementBuildingType | null>(null);
  const [hoveredTile, setHoveredTile] = useState<{ x: number; y: number } | null>(null);
  const [cellPx, setCellPx] = useState<number>(42);
  const [fxPulse, setFxPulse] = useState(0);
  const animStateRef = useRef<
    Record<string, { path: Array<{ x: number; y: number }>; startedAt: number; movedAt: string; lastStepIdx: number }>
  >({});
  const dustsRef = useRef<WalkDustPuff[]>([]);
  const ripplesRef = useRef<TapRipple[]>([]);
  const pendingOpenRef = useRef<{ type: SettlementBuildingType; untilMs: number } | null>(null);

  // Responsive cell sizing (keep crisp internal resolution; CSS scales width 100% cleanly on mobile)
  useEffect(() => {
    const updateSize = () => {
      const vw = window.innerWidth;
      setCellPx(vw <= 600 ? 40 : vw <= 960 ? 42 : 44);
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const spawnRipple = useCallback((x: number, y: number, color: string) => {
    if (prefersReducedMotion()) return;
    ripplesRef.current.push({ x, y, createdAt: performance.now(), durationMs: 420, color });
    setFxPulse((n) => n + 1);
  }, []);

  // Track new movement paths & run on-demand rAF interpolation until idle
  useEffect(() => {
    const positions = Object.values(settlement.playerPositions || {});
    const now = performance.now();

    for (const tok of positions) {
      const prev = animStateRef.current[tok.characterId];
      if (!prefersReducedMotion() && tok.path && tok.path.length > 1 && (!prev || prev.movedAt !== tok.movedAt)) {
        animStateRef.current[tok.characterId] = {
          path: tok.path,
          startedAt: now,
          movedAt: tok.movedAt,
          lastStepIdx: -1,
        };
      }
    }

    let rafId = 0;
    const renderFrame = (ts: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const motionPoses: Record<string, TokenMotionPose> = {};
      const remainingPaths: Array<Array<{ x: number; y: number }>> = [];
      let stillMoving = false;

      for (const [cid, anim] of Object.entries(animStateRef.current)) {
        const totalSegs = anim.path.length - 1;
        if (totalSegs <= 0) continue;
        const elapsed = Math.max(0, ts - anim.startedAt);
        const totalMs = totalSegs * STEP_MS;
        if (elapsed < totalMs) {
          stillMoving = true;
          const exactIdx = elapsed / STEP_MS;
          const idx = Math.max(0, Math.min(totalSegs - 1, Math.floor(exactIdx)));
          const frac = exactIdx - idx;
          const a = anim.path[idx];
          const b = anim.path[idx + 1];
          if (!a || !b) continue;
          const stepMotion = evaluateStepMotion(frac, idx, cellPx);
          motionPoses[cid] = {
            x: a.x + (b.x - a.x) * frac,
            y: a.y + (b.y - a.y) * frac,
            ...stepMotion,
          };
          if (idx > anim.lastStepIdx) {
            anim.lastStepIdx = idx;
            dustsRef.current.push({ x: a.x, y: a.y, createdAt: ts, durationMs: 340 });
          }
          if (idx + 1 < anim.path.length) {
            remainingPaths.push(anim.path.slice(idx + 1));
          }
        } else if (anim.lastStepIdx < totalSegs) {
          anim.lastStepIdx = totalSegs;
          const endPt = anim.path[anim.path.length - 1];
          if (endPt) {
            dustsRef.current.push({ x: endPt.x, y: endPt.y, createdAt: ts, durationMs: 340 });
          }
        }
      }

      dustsRef.current = dustsRef.current.filter((d) => ts - d.createdAt < d.durationMs);
      ripplesRef.current = ripplesRef.current.filter((r) => ts - r.createdAt < r.durationMs);

      if (pendingOpenRef.current && ts >= pendingOpenRef.current.untilMs) {
        const bType = pendingOpenRef.current.type;
        pendingOpenRef.current = null;
        onSelectBuilding?.(bType);
      }

      drawSettlementMapCanvas({
        canvas,
        settlement,
        cellPx,
        characters,
        currentCharacterId,
        hoveredBuilding,
        hoveredTile,
        activeDistrictId,
        dmShowHiddenPlots: readOnly,
        motionPoses,
        dusts: dustsRef.current,
        ripples: ripplesRef.current,
        remainingPaths,
        now: ts,
        onPortraitLoaded: () => {
          if (canvasRef.current) {
            drawSettlementMapCanvas({
              canvas: canvasRef.current,
              settlement,
              cellPx,
              characters,
              currentCharacterId,
              hoveredBuilding,
              hoveredTile,
              activeDistrictId,
              dmShowHiddenPlots: readOnly,
            });
          }
        },
      });

      if (stillMoving || dustsRef.current.length > 0 || ripplesRef.current.length > 0 || pendingOpenRef.current) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(performance.now());
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [settlement, cellPx, characters, currentCharacterId, activeDistrictId, hoveredBuilding, hoveredTile, readOnly, fxPulse, onSelectBuilding]);

  const toGridCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    const px = (e.clientX - rect.left) * scaleX;
    const py = (e.clientY - rect.top) * scaleY;
    const x = Math.max(0, Math.min(SETTLEMENT_MAP_COLS - 1, Math.floor(px / cellPx)));
    const y = Math.max(0, Math.min(SETTLEMENT_MAP_ROWS - 1, Math.floor(py / cellPx)));
    return { x, y };
  };

  const handleClick = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    const coords = toGridCoords(e);
    if (!coords) return;

    const { royalties: distRoyalties, residents: distResidents } = getDistrictEntityPositions(
      settlement,
      activeDistrictId,
    );

    if (onSelectRoyalty) {
      const hitRoy = distRoyalties.find((r) => r.x === coords.x && r.y === coords.y);
      if (hitRoy) {
        spawnRipple(hitRoy.x, hitRoy.y, 'rgba(251, 191, 36, 0.92)');
        onSelectRoyalty(hitRoy.royalty);
        return;
      }
    }

    const plotType = getSettlementPlotAtCell(coords.x, coords.y, readOnly ? undefined : settlement, activeDistrictId);
    if (readOnly) {
      if (plotType) onSelectBuilding?.(plotType);
      else if (onSelectResident) {
        const hitRes = distResidents.find((r) => r.x === coords.x && r.y === coords.y);
        if (hitRes) onSelectResident(hitRes.resident);
      }
      return;
    }

    if (plotType) {
      const plot = SETTLEMENT_PLOTS[plotType];
      spawnRipple(plot.doorX, plot.doorY, 'rgba(250, 204, 21, 0.9)');
      const me = currentCharacterId ? settlement.playerPositions?.[currentCharacterId] : undefined;
      const alreadyAtPlot = me && (me.insideBuilding === plotType || (me.x === plot.doorX && me.y === plot.doorY));
      if (alreadyAtPlot) {
        onSelectBuilding?.(plotType);
        return;
      }
      pendingOpenRef.current = { type: plotType, untilMs: performance.now() + 450 };
      if (onWalkToBuilding) {
        await onWalkToBuilding(plotType);
      } else {
        pendingOpenRef.current = null;
        onSelectBuilding?.(plotType);
      }
      return;
    }

    if (onSelectResident) {
      const hitRes = distResidents.find((r) => r.x === coords.x && r.y === coords.y);
      if (hitRes) {
        spawnRipple(hitRes.x, hitRes.y, 'rgba(16, 185, 129, 0.9)');
        onSelectResident(hitRes.resident);
        return;
      }
    }

    spawnRipple(coords.x, coords.y, 'rgba(56, 189, 248, 0.9)');
    await onWalkToTile?.(coords.x, coords.y);
  };

  return (
    <div style={{ width: '100%', maxWidth: '100%', overflow: 'hidden', borderRadius: '10px', border: '1px solid rgba(148,163,184,0.22)', background: '#09120d' }}>
      <canvas
        ref={canvasRef}
        id="settlement-2d-canvas"
        onClick={handleClick}
        onMouseMove={(e) => {
          const c = toGridCoords(e);
          setHoveredTile(c);
          setHoveredBuilding(c ? getSettlementPlotAtCell(c.x, c.y, readOnly ? undefined : settlement, activeDistrictId) : null);
        }}
        onMouseLeave={() => {
          setHoveredTile(null);
          setHoveredBuilding(null);
        }}
        style={{
          display: 'block',
          width: '100%',
          height: 'auto',
          cursor: hoveredBuilding || !readOnly ? 'pointer' : 'default',
          touchAction: 'manipulation',
        }}
      />
    </div>
  );
}
