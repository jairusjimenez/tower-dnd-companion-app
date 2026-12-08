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
  type SettlementEventVisitor,
  type SettlementResident,
} from '@shared/index';
import { drawSettlementMapCanvas } from '../../canvas/drawSettlementMap';
import {
  evaluateLimpStepMotion,
  evaluateStepMotion,
  prefersReducedMotion,
  type BloodDropParticle,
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
  onSelectVisitor?: (visitor: SettlementEventVisitor) => void;
  onCutsceneComplete?: (cutsceneId: string) => void;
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
  onSelectVisitor,
  onCutsceneComplete,
}: SettlementMapCanvasProps) {
  const onCutsceneCompleteRef = useRef(onCutsceneComplete);
  onCutsceneCompleteRef.current = onCutsceneComplete;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredBuilding, setHoveredBuilding] = useState<SettlementBuildingType | null>(null);
  const [hoveredTile, setHoveredTile] = useState<{ x: number; y: number } | null>(null);
  const [hoveredVisitor, setHoveredVisitor] = useState(false);
  const [cutsceneBannerVisible, setCutsceneBannerVisible] = useState(false);
  const [cellPx, setCellPx] = useState<number>(42);
  const [fxPulse, setFxPulse] = useState(0);
  const animStateRef = useRef<
    Record<string, { path: Array<{ x: number; y: number }>; startedAt: number; movedAt: string; lastStepIdx: number }>
  >({});
  const visitorAnimRef = useRef<{
    cutsceneId: string;
    path: Array<{ x: number; y: number }>;
    stepMs: number;
    startedAtMs: number;
    lastDropAt: number;
    completed: boolean;
  } | null>(null);
  const bloodDropsRef = useRef<BloodDropParticle[]>([]);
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

    let bannerTimeout: ReturnType<typeof setTimeout> | undefined;
    const cs = settlement.activeCutscene;
    if (cs && cs.status === 'playing') {
      const totalSegs = Math.max(0, cs.path.length - 1);
      const stepMs = cs.stepMs || 340;
      const totalDurationMs = totalSegs * stepMs;
      const prevCs = visitorAnimRef.current;
      if (!prevCs || prevCs.cutsceneId !== cs.id) {
        const wallAgeMs = cs.startedAt ? Date.now() - Date.parse(cs.startedAt) : 0;
        const isStale = Number.isFinite(wallAgeMs) && wallAgeMs > totalDurationMs + 15000;
        visitorAnimRef.current = {
          cutsceneId: cs.id,
          path: cs.path,
          stepMs,
          startedAtMs: now - (isStale ? totalDurationMs : Math.max(0, Math.min(wallAgeMs || 0, 200))),
          lastDropAt: 0,
          completed: isStale || prefersReducedMotion() || totalSegs === 0,
        };
        if (!isStale && totalDurationMs > 0) {
          setCutsceneBannerVisible(true);
          bannerTimeout = setTimeout(() => setCutsceneBannerVisible(false), totalDurationMs + 1400);
        } else {
          setCutsceneBannerVisible(false);
        }
      }
    } else {
      visitorAnimRef.current = null;
      setCutsceneBannerVisible(false);
    }

    let disposed = false;
    let rafId = 0;
    let ambientTimer = 0;
    const renderFrame = (ts: number) => {
      rafId = 0;
      const canvas = canvasRef.current;
      if (!canvas || disposed) return;
      const motionPoses: Record<string, TokenMotionPose> = {};
      const visitorPoses: Record<string, TokenMotionPose> = {};
      const remainingPaths: Array<Array<{ x: number; y: number }>> = [];
      let stillMoving = false;
      let cutsceneStepIndex: number | undefined;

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

      const vAnim = visitorAnimRef.current;
      const activeCs = settlement.activeCutscene;
      if (vAnim && activeCs && activeCs.status === 'playing' && vAnim.cutsceneId === activeCs.id) {
        const totalSegs = vAnim.path.length - 1;
        const vis = (settlement.eventVisitors || []).find((v) => v.id === activeCs.visitorId);
        if (!vAnim.completed && !prefersReducedMotion() && totalSegs > 0) {
          const elapsed = Math.max(0, ts - vAnim.startedAtMs);
          const totalMs = totalSegs * vAnim.stepMs;
          if (elapsed < totalMs) {
            stillMoving = true;
            const exactIdx = elapsed / vAnim.stepMs;
            const idx = Math.max(0, Math.min(totalSegs - 1, Math.floor(exactIdx)));
            const frac = exactIdx - idx;
            const a = vAnim.path[idx];
            const b = vAnim.path[idx + 1];
            if (a && b) {
              const curX = a.x + (b.x - a.x) * frac;
              const curY = a.y + (b.y - a.y) * frac;
              const limpMotion = evaluateLimpStepMotion(frac, idx, cellPx);
              visitorPoses[activeCs.visitorId] = { x: curX, y: curY, ...limpMotion };
              cutsceneStepIndex = idx + 1;
              if (vis?.trailFx === 'blood_drips' && ts - vAnim.lastDropAt >= 95) {
                vAnim.lastDropAt = ts;
                const jitter = ((Math.round(ts) % 5) - 2) * 0.04;
                bloodDropsRef.current.push({
                  x: curX + jitter,
                  y: curY + 0.14,
                  vx: jitter * 0.25,
                  vy: 0.28,
                  createdAt: ts,
                  durationMs: 420,
                  size: Math.max(2.2, cellPx * 0.068),
                });
              }
            }
          } else {
            vAnim.completed = true;
            cutsceneStepIndex = vAnim.path.length;
            onCutsceneCompleteRef.current?.(activeCs.id);
          }
        } else {
          cutsceneStepIndex = vAnim.path.length;
        }
      }

      dustsRef.current = dustsRef.current.filter((d) => ts - d.createdAt < d.durationMs);
      ripplesRef.current = ripplesRef.current.filter((r) => ts - r.createdAt < r.durationMs);
      bloodDropsRef.current = bloodDropsRef.current.filter((d) => ts - d.createdAt < d.durationMs);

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
        visitorPoses,
        bloodDrops: bloodDropsRef.current,
        cutsceneVisitorId: activeCs ? activeCs.visitorId : null,
        cutsceneStepIndex: activeCs?.status === 'staged' ? 0 : cutsceneStepIndex,
        now: ts,
        onPortraitLoaded: () => {
          if (!disposed && !rafId) {
            rafId = requestAnimationFrame(renderFrame);
          }
        },
      });

      const hasAmbientBeacons =
        !prefersReducedMotion() &&
        ((settlement.eventVisitors || []).some((v) => v.woundedAura || (v.questOffer && !v.questAccepted)) ||
          (settlement.royalties || []).some((r) => (r.pendingTurnIns || []).some((t) => !t.claimed)));

      if (
        stillMoving ||
        dustsRef.current.length > 0 ||
        ripplesRef.current.length > 0 ||
        bloodDropsRef.current.length > 0 ||
        pendingOpenRef.current
      ) {
        if (!rafId) rafId = requestAnimationFrame(renderFrame);
      } else if (hasAmbientBeacons && !ambientTimer && !rafId) {
        ambientTimer = window.setTimeout(() => {
          ambientTimer = 0;
          if (!disposed && !rafId) {
            rafId = requestAnimationFrame(renderFrame);
          }
        }, 65);
      }
    };

    renderFrame(performance.now());
    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (ambientTimer) clearTimeout(ambientTimer);
      if (bannerTimeout) clearTimeout(bannerTimeout);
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

    if (onSelectVisitor) {
      const hitVis = (settlement.eventVisitors || []).find((v) => v.x === coords.x && v.y === coords.y);
      if (hitVis) {
        spawnRipple(hitVis.x, hitVis.y, hitVis.woundedAura ? 'rgba(220, 38, 38, 0.92)' : 'rgba(168, 85, 247, 0.92)');
        onSelectVisitor(hitVis);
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
    <div style={{ position: 'relative', width: '100%', maxWidth: '100%', overflow: 'hidden', borderRadius: '10px', border: '1px solid rgba(148,163,184,0.22)', background: '#09120d' }}>
      {cutsceneBannerVisible && settlement.activeCutscene && (
        <div
          role="status"
          style={{
            position: 'absolute',
            top: 8,
            left: 10,
            right: 10,
            zIndex: 4,
            pointerEvents: 'none',
            background: 'linear-gradient(90deg, rgba(127,29,29,0.92), rgba(24,24,27,0.9))',
            border: '1px solid rgba(248,113,113,0.65)',
            borderRadius: '8px',
            padding: '6px 10px',
            color: '#fef2f2',
            boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
          }}
        >
          <div style={{ fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.08em', color: '#fca5a5' }}>
            🎬 CUTSCENE — {settlement.activeCutscene.title.toUpperCase()}
          </div>
          {settlement.activeCutscene.subtitle && (
            <div style={{ fontSize: '0.72rem', color: '#fecaca', marginTop: 1 }}>
              {settlement.activeCutscene.subtitle}
            </div>
          )}
        </div>
      )}
      <canvas
        ref={canvasRef}
        id="settlement-2d-canvas"
        onClick={handleClick}
        onMouseMove={(e) => {
          const c = toGridCoords(e);
          setHoveredTile(c);
          setHoveredBuilding(c ? getSettlementPlotAtCell(c.x, c.y, readOnly ? undefined : settlement, activeDistrictId) : null);
          setHoveredVisitor(Boolean(c && (settlement.eventVisitors || []).some((v) => v.x === c.x && v.y === c.y)));
        }}
        onMouseLeave={() => {
          setHoveredTile(null);
          setHoveredBuilding(null);
          setHoveredVisitor(false);
        }}
        style={{
          display: 'block',
          width: '100%',
          height: 'auto',
          cursor: hoveredBuilding || hoveredVisitor || !readOnly ? 'pointer' : 'default',
          touchAction: 'manipulation',
        }}
      />
    </div>
  );
}
