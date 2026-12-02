import type { ArenaFxEvent, ArenaFxPopupTone, ArenaFxUnitPopup } from '@shared/index';
import {
  drawWalkTrailAndEffects,
  evaluateStepMotion,
  type StepMotion,
  type WalkDustPuff,
} from './walkMotion';

export interface ArenaFxFrame {
  tokenPositions: Map<string, { x: number; y: number }>;
  tokenOffsets: Map<string, { dx: number; dy: number }>;
  tokenMotions: Map<string, StepMotion>;
  targetHitProgress: Map<string, number>;
  canvasShake?: { dx: number; dy: number };
  drawUnderlay?: (ctx: CanvasRenderingContext2D, axisPad: number, cellPx: number) => void;
  drawOverlay: (ctx: CanvasRenderingContext2D, axisPad: number, cellPx: number) => void;
}

interface ActiveWalk {
  tokenId: string;
  path: Array<{ x: number; y: number }>;
  startTime: number;
  durationMs: number;
  lastStepIdx: number;
}

interface ActiveFx {
  fx: ArenaFxEvent;
  startTime: number;
  durationMs: number;
  sparks: Array<{ angle: number; speed: number; size: number }>;
}

interface ActivePopup {
  x: number;
  y: number;
  tokenId?: string;
  badge?: string;
  value?: string;
  tone: ArenaFxPopupTone;
  startTime: number;
  durationMs: number;
  slotIndex: number;
}

const POPUP_TONE_STYLE: Record<ArenaFxPopupTone, { color: string; border: string; glow: string }> = {
  hit: { color: '#f87171', border: '#ef4444', glow: 'rgba(239, 68, 68, 0.55)' },
  crit: { color: '#fde047', border: '#f59e0b', glow: 'rgba(250, 204, 21, 0.7)' },
  miss: { color: '#cbd5e1', border: '#64748b', glow: 'rgba(148, 163, 184, 0.4)' },
  heal: { color: '#34d399', border: '#10b981', glow: 'rgba(52, 211, 153, 0.55)' },
  mp: { color: '#38bdf8', border: '#0ea5e9', glow: 'rgba(56, 189, 248, 0.55)' },
  parry: { color: '#fde047', border: '#eab308', glow: 'rgba(250, 204, 21, 0.65)' },
  block: { color: '#fbbf24', border: '#d97706', glow: 'rgba(251, 191, 36, 0.55)' },
  dodge: { color: '#22d3ee', border: '#06b6d4', glow: 'rgba(34, 211, 238, 0.6)' },
  ward: { color: '#c084fc', border: '#a855f7', glow: 'rgba(192, 132, 252, 0.6)' },
  warn: { color: '#fb923c', border: '#ea580c', glow: 'rgba(251, 146, 60, 0.6)' },
};

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke: string,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

const ELEMENT_PALETTE: Record<string, { core: string; glow: string }> = {
  fire: { core: '#fb923c', glow: '#ef4444' },
  water: { core: '#38bdf8', glow: '#0284c7' },
  wind: { core: '#6ee7b7', glow: '#10b981' },
  earth: { core: '#fbbf24', glow: '#b45309' },
  light: { core: '#fef08a', glow: '#eab308' },
  dark: { core: '#c084fc', glow: '#6366f1' },
};

function getElementColors(element?: string): { core: string; glow: string } {
  const key = String(element || '').toLowerCase();
  for (const [el, pal] of Object.entries(ELEMENT_PALETTE)) {
    if (key.includes(el)) return pal;
  }
  return { core: '#c084fc', glow: '#7c3aed' };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function applyHitStop(rawT: number, stopAt = 0.28, stopWidth = 0.11): number {
  if (rawT <= stopAt) return rawT / (1 - stopWidth);
  if (rawT <= stopAt + stopWidth) return stopAt / (1 - stopWidth);
  return (rawT - stopWidth) / (1 - stopWidth);
}

export function computeShortestGridPath(
  start: { x: number; y: number },
  end: { x: number; y: number },
  cols: number,
  rows: number,
  terrainSet: Set<string>,
): Array<{ x: number; y: number }> {
  if (start.x === end.x && start.y === end.y) return [start];
  const queue: Array<{ x: number; y: number }> = [start];
  const parent = new Map<string, string | null>();
  parent.set(`${start.x},${start.y}`, null);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  const endKey = `${end.x},${end.y}`;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curKey = `${cur.x},${cur.y}`;
    if (curKey === endKey) {
      const path: Array<{ x: number; y: number }> = [];
      let walkKey: string | null = endKey;
      while (walkKey) {
        const [wx, wy] = walkKey.split(',').map(Number);
        path.unshift({ x: wx, y: wy });
        walkKey = parent.get(walkKey) ?? null;
      }
      return path;
    }
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const nk = `${nx},${ny}`;
      if (parent.has(nk)) continue;
      if (nk !== endKey && terrainSet.has(nk)) continue;
      parent.set(nk, curKey);
      queue.push({ x: nx, y: ny });
    }
  }
  return [start, end];
}

export class ArenaFxManager {
  private walks: ActiveWalk[] = [];
  private effects: ActiveFx[] = [];
  private popups: ActivePopup[] = [];
  private dusts: WalkDustPuff[] = [];
  private seenFxIds = new Set<string>();

  seedSeenFx(fxList: ArenaFxEvent[]): void {
    for (const fx of fxList) this.seenFxIds.add(fx.id);
  }

  clear(): void {
    this.walks = [];
    this.effects = [];
    this.popups = [];
    this.dusts = [];
  }

  queueWalk(
    tokenId: string,
    from: { x: number; y: number },
    to: { x: number; y: number },
    cols: number,
    rows: number,
    terrainSet: Set<string>,
    now: number,
  ): void {
    if (prefersReducedMotion()) return;
    if (from.x === to.x && from.y === to.y) return;
    const path = computeShortestGridPath(from, to, cols, rows, terrainSet);
    const steps = Math.max(1, path.length - 1);
    const durationMs = Math.min(480, Math.max(150, steps * 125));
    this.walks = this.walks.filter((w) => w.tokenId !== tokenId);
    this.walks.push({ tokenId, path, startTime: now, durationMs, lastStepIdx: -1 });
  }

  hasSeen(id: string): boolean {
    return this.seenFxIds.has(id);
  }

  hasActiveCombatFx(now: number): boolean {
    return this.effects.some((e) => now - e.startTime < e.durationMs);
  }

  queueFx(fx: ArenaFxEvent, now: number): void {
    if (this.seenFxIds.has(fx.id)) return;
    this.seenFxIds.add(fx.id);
    if (this.seenFxIds.size > 60) {
      const first = this.seenFxIds.values().next().value;
      if (first) this.seenFxIds.delete(first);
    }
    if (prefersReducedMotion()) return;
    const durationMs =
      fx.kind === 'reaction_spell'
        ? 840
        : fx.kind === 'parry'
          ? 820
          : fx.kind === 'dodge'
            ? 800
            : fx.kind === 'spell'
              ? 740
              : fx.kind === 'block'
                ? 720
                : fx.kind === 'heal' || fx.kind === 'buff'
                  ? 680
                  : fx.kind === 'take_hit'
                    ? 620
                    : fx.kind === 'ranged'
                      ? 560
                      : 500;
    const sparks = Array.from({ length: 10 }, (_, i) => ({
      angle: (Math.PI * 2 * i) / 10 + (i % 2 === 0 ? 0.15 : -0.15),
      speed: 0.45 + (i % 3) * 0.22,
      size: 2.2 + (i % 2) * 1.1,
    }));
    this.effects.push({ fx, startTime: now, durationMs, sparks });

    const popupDelay =
      fx.kind === 'melee' || fx.kind === 'take_hit'
        ? 110
        : fx.kind === 'heal' || fx.kind === 'buff'
          ? 40
          : 190;
    const specs: ArenaFxUnitPopup[] =
      fx.unitPopups && fx.unitPopups.length > 0
        ? fx.unitPopups
        : (() => {
            const list: ArenaFxUnitPopup[] = [];
            if (fx.miss) {
              list.push({ x: fx.to.x, y: fx.to.y, tokenId: fx.targetId, badge: 'MISS', tone: 'miss' });
            } else if (fx.friendlyFire) {
              list.push({
                x: fx.to.x,
                y: fx.to.y,
                tokenId: fx.targetId,
                badge: 'FRIENDLY FIRE',
                value: `-${fx.damage ?? 0}`,
                tone: 'warn',
              });
            } else if (fx.damage !== undefined) {
              list.push({
                x: fx.to.x,
                y: fx.to.y,
                tokenId: fx.targetId,
                badge: fx.crit ? 'CRIT!' : 'HIT',
                value: `-${fx.damage}`,
                tone: fx.crit ? 'crit' : 'hit',
              });
            } else if (fx.heal !== undefined) {
              list.push({
                x: fx.to.x,
                y: fx.to.y,
                tokenId: fx.targetId,
                badge: 'HEAL',
                value: `+${fx.heal} HP`,
                tone: 'heal',
              });
            } else if (fx.label) {
              list.push({ x: fx.to.x, y: fx.to.y, tokenId: fx.targetId, badge: fx.label, tone: 'ward' });
            }
            if (fx.counterDamage && fx.counterDamage > 0) {
              list.push({
                x: fx.from.x,
                y: fx.from.y,
                tokenId: fx.attackerId,
                badge: 'COUNTER',
                value: `-${fx.counterDamage}`,
                tone: 'crit',
              });
            }
            return list;
          })();

    for (const sp of specs) {
      const slotIndex = this.popups.filter(
        (p) => p.x === sp.x && p.y === sp.y && now + popupDelay - p.startTime < p.durationMs,
      ).length;
      this.popups.push({
        ...sp,
        startTime: now + popupDelay,
        durationMs: 1150,
        slotIndex,
      });
    }
  }

  hasActive(now: number): boolean {
    for (const w of this.walks) {
      if (now - w.startTime >= w.durationMs) {
        const endPt = w.path[w.path.length - 1];
        if (endPt) {
          this.dusts.push({ x: endPt.x, y: endPt.y, createdAt: now, durationMs: 320 });
        }
      }
    }
    this.walks = this.walks.filter((w) => now - w.startTime < w.durationMs);
    this.effects = this.effects.filter((e) => now - e.startTime < e.durationMs);
    this.popups = this.popups.filter((p) => now - p.startTime < p.durationMs);
    this.dusts = this.dusts.filter((d) => now - d.createdAt < d.durationMs);
    return this.walks.length > 0 || this.effects.length > 0 || this.popups.length > 0 || this.dusts.length > 0;
  }

  sample(now: number, cellPx: number): ArenaFxFrame {
    this.hasActive(now);
    const tokenPositions = new Map<string, { x: number; y: number }>();
    const tokenOffsets = new Map<string, { dx: number; dy: number }>();
    const tokenMotions = new Map<string, StepMotion>();
    const targetHitProgress = new Map<string, number>();
    const remainingPaths: Array<Array<{ x: number; y: number }>> = [];
    let shakeAmp = 0;
    let shakeSeed = 0;

    for (const w of this.walks) {
      const t = Math.max(0, Math.min(1, (now - w.startTime) / w.durationMs));
      const eased = 1 - Math.pow(1 - t, 1.85);
      const segCount = Math.max(1, w.path.length - 1);
      const scaled = eased * segCount;
      const idx = Math.max(0, Math.min(segCount - 1, Math.floor(scaled)));
      const segT = scaled - idx;
      const a = w.path[idx];
      const b = w.path[idx + 1] || a;
      if (!a || !b) continue;
      tokenPositions.set(w.tokenId, {
        x: a.x + (b.x - a.x) * segT,
        y: a.y + (b.y - a.y) * segT,
      });
      tokenMotions.set(w.tokenId, evaluateStepMotion(segT, idx, cellPx));
      if (idx > w.lastStepIdx) {
        w.lastStepIdx = idx;
        this.dusts.push({ x: a.x, y: a.y, createdAt: now, durationMs: 320 });
      }
      if (idx + 1 < w.path.length) {
        remainingPaths.push(w.path.slice(idx + 1));
      }
    }

    for (const e of this.effects) {
      const { fx } = e;
      if (now < e.startTime) {
        if (fx.targetId && !targetHitProgress.has(fx.targetId)) {
          targetHitProgress.set(fx.targetId, 0);
        }
        if (fx.attackerId && fx.counterDamage && fx.counterDamage > 0 && !targetHitProgress.has(fx.attackerId)) {
          targetHitProgress.set(fx.attackerId, 0);
        }
        continue;
      }
      const rawT = Math.max(0, Math.min(1, (now - e.startTime) / e.durationMs));
      const isReactionKind =
        fx.kind === 'parry' ||
        fx.kind === 'block' ||
        fx.kind === 'dodge' ||
        fx.kind === 'reaction_spell' ||
        fx.kind === 'take_hit';
      const t =
        fx.kind === 'parry' || (fx.crit && fx.kind === 'melee')
          ? applyHitStop(rawT, 0.28, 0.11)
          : rawT;

      if (fx.targetId) {
        const prevT = targetHitProgress.get(fx.targetId);
        targetHitProgress.set(fx.targetId, prevT === undefined ? rawT : Math.min(prevT, rawT));
      }
      if (fx.attackerId && fx.counterDamage && fx.counterDamage > 0) {
        const prevT = targetHitProgress.get(fx.attackerId);
        targetHitProgress.set(fx.attackerId, prevT === undefined ? rawT : Math.min(prevT, rawT));
      }

      const dx = fx.to.x - fx.from.x;
      const dy = fx.to.y - fx.from.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;

      if (fx.kind === 'melee' && fx.attackerId) {
        const lungeT = t < 0.35 ? t / 0.35 : Math.max(0, 1 - (t - 0.35) / 0.35);
        const mag = cellPx * 0.36 * lungeT;
        const prev = tokenOffsets.get(fx.attackerId) || { dx: 0, dy: 0 };
        tokenOffsets.set(fx.attackerId, {
          dx: prev.dx + ux * mag,
          dy: prev.dy + uy * mag,
        });
      } else if (isReactionKind) {
        // Monster lunges in during first 0.28, then recoils or follows through
        if (fx.attackerId) {
          let attMag = 0;
          if (rawT < 0.28) {
            attMag = cellPx * 0.34 * (rawT / 0.28);
          } else if (fx.kind === 'parry' || fx.kind === 'reaction_spell' || fx.kind === 'block') {
            const recT = Math.min(1, (rawT - 0.28) / 0.45);
            const recoil = fx.kind === 'parry' ? -0.26 : -0.16;
            attMag = cellPx * (0.34 * (1 - recT) + recoil * Math.sin(recT * Math.PI));
          } else {
            const retT = Math.min(1, (rawT - 0.28) / 0.38);
            attMag = cellPx * 0.34 * (1 - retT);
          }
          const prevA = tokenOffsets.get(fx.attackerId) || { dx: 0, dy: 0 };
          tokenOffsets.set(fx.attackerId, { dx: prevA.dx + ux * attMag, dy: prevA.dy + uy * attMag });
        }

        if (fx.targetId) {
          if (fx.kind === 'dodge') {
            // Defender sidesteps perpendicular with a crisp snap-back
            const sideT = rawT < 0.14 ? 0 : rawT < 0.46 ? (rawT - 0.14) / 0.32 : Math.max(0, 1 - (rawT - 0.46) / 0.3);
            const px = -uy;
            const py = ux;
            const mag = cellPx * 0.44 * sideT;
            const prevD = tokenOffsets.get(fx.targetId) || { dx: 0, dy: 0 };
            tokenOffsets.set(fx.targetId, { dx: prevD.dx + px * mag, dy: prevD.dy + py * mag });
          } else if (fx.kind === 'take_hit' && rawT >= 0.26 && rawT <= 0.68) {
            const shT = (rawT - 0.26) / 0.42;
            const amp = (1 - shT) * Math.max(3, cellPx * 0.14);
            const sx = Math.sin(shT * Math.PI * 7) * amp + ux * cellPx * 0.14 * (1 - shT);
            const sy = uy * cellPx * 0.14 * (1 - shT);
            const prevD = tokenOffsets.get(fx.targetId) || { dx: 0, dy: 0 };
            tokenOffsets.set(fx.targetId, { dx: prevD.dx + sx, dy: prevD.dy + sy });
          } else if (fx.kind === 'block' && rawT >= 0.26 && rawT <= 0.54) {
            const brT = Math.sin(((rawT - 0.26) / 0.28) * Math.PI);
            const prevD = tokenOffsets.get(fx.targetId) || { dx: 0, dy: 0 };
            tokenOffsets.set(fx.targetId, { dx: prevD.dx + ux * cellPx * 0.1 * brT, dy: prevD.dy + uy * cellPx * 0.1 * brT });
          }
        }

        // Micro canvas shake on heavy impact window
        if (!prefersReducedMotion() && rawT >= 0.26 && rawT <= 0.52) {
          const sh = Math.sin(((rawT - 0.26) / 0.26) * Math.PI);
          const peak =
            fx.kind === 'take_hit'
              ? 4
              : fx.kind === 'parry'
                ? 3.5
                : fx.kind === 'block'
                  ? 3
                  : fx.kind === 'reaction_spell' && fx.counterDamage
                    ? 2.8
                    : 0;
          if (peak > 0) {
            shakeAmp = Math.max(shakeAmp, peak * sh);
            shakeSeed = rawT * 50;
          }
        }
      }

      const hitStart = fx.kind === 'melee' ? 0.28 : 0.42;
      if (!isReactionKind && !fx.miss && fx.targetId && t >= hitStart && t <= hitStart + 0.32) {
        const shakeT = (t - hitStart) / 0.32;
        const amp = (1 - shakeT) * Math.max(2.5, cellPx * 0.1);
        const sx = Math.sin(shakeT * Math.PI * 6) * amp;
        const prev = tokenOffsets.get(fx.targetId) || { dx: 0, dy: 0 };
        tokenOffsets.set(fx.targetId, { dx: prev.dx + sx, dy: prev.dy });
      }
    }

    const activeEffects = [...this.effects];
    const activePopups = [...this.popups];
    const activeDusts = [...this.dusts];

    const drawUnderlay = (ctx: CanvasRenderingContext2D, axisPad: number, pxSize: number) => {
      drawWalkTrailAndEffects(ctx, {
        axisPad,
        cellPx: pxSize,
        now,
        dusts: activeDusts,
        remainingPaths,
      });
    };

    const drawOverlay = (ctx: CanvasRenderingContext2D, axisPad: number, pxSize: number) => {
      for (const e of activeEffects) {
        if (now < e.startTime) continue;
        const t = Math.max(0, Math.min(1, (now - e.startTime) / e.durationMs));
        const { fx, sparks } = e;
        const sx = axisPad + fx.from.x * pxSize + pxSize / 2;
        const sy = axisPad + fx.from.y * pxSize + pxSize / 2;
        const tx = axisPad + fx.to.x * pxSize + pxSize / 2;
        const ty = axisPad + fx.to.y * pxSize + pxSize / 2;
        const angle = Math.atan2(ty - sy, tx - sx);

        ctx.save();

        if (fx.kind === 'melee') {
          if (t >= 0.15 && t <= 0.68) {
            const st = (t - 0.15) / 0.53;
            const alpha = Math.sin(st * Math.PI);
            ctx.strokeStyle = fx.crit ? `rgba(250, 204, 21, ${alpha})` : `rgba(248, 113, 113, ${alpha})`;
            ctx.lineWidth = Math.max(2.5, pxSize * 0.1);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(tx, ty, pxSize * 0.42, angle - 1.1, angle + 1.1);
            ctx.stroke();
          }
        } else if (fx.kind === 'ranged') {
          if (t <= 0.48) {
            const pt = t / 0.48;
            const px = sx + (tx - sx) * pt;
            const py = sy + (ty - sy) * pt;
            const tailX = px - Math.cos(angle) * Math.max(10, pxSize * 0.45);
            const tailY = py - Math.sin(angle) * Math.max(10, pxSize * 0.45);
            ctx.strokeStyle = fx.friendlyFire ? '#fb923c' : '#fde047';
            ctx.lineWidth = Math.max(2.2, pxSize * 0.08);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(px, py);
            ctx.stroke();
          }
          if (t >= 0.42 && !fx.miss) {
            const bt = (t - 0.42) / 0.58;
            ctx.fillStyle = fx.friendlyFire
              ? `rgba(251, 146, 60, ${1 - bt})`
              : `rgba(250, 204, 21, ${1 - bt})`;
            for (const sp of sparks) {
              const dist = bt * pxSize * 0.55 * sp.speed;
              ctx.beginPath();
              ctx.arc(tx + Math.cos(sp.angle) * dist, ty + Math.sin(sp.angle) * dist, sp.size * (1 - bt * 0.5), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (fx.kind === 'spell') {
          const pal = getElementColors(fx.element);
          if (t <= 0.42) {
            const pt = t / 0.42;
            const px = sx + (tx - sx) * pt;
            const py = sy + (ty - sy) * pt;
            ctx.fillStyle = pal.glow;
            ctx.globalAlpha = 0.55;
            ctx.beginPath();
            ctx.arc(px, py, Math.max(5, pxSize * 0.22), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = pal.core;
            ctx.globalAlpha = 0.95;
            ctx.beginPath();
            ctx.arc(px, py, Math.max(3, pxSize * 0.12), 0, Math.PI * 2);
            ctx.fill();
          }
          if (t >= 0.36) {
            const bt = (t - 0.36) / 0.64;
            const cells = fx.affectedCells && fx.affectedCells.length > 0 ? fx.affectedCells : [fx.to];
            ctx.strokeStyle = pal.core;
            ctx.lineWidth = Math.max(2, pxSize * 0.07);
            ctx.globalAlpha = (1 - bt) * 0.9;
            for (const c of cells) {
              const cx = axisPad + c.x * pxSize + pxSize / 2;
              const cy = axisPad + c.y * pxSize + pxSize / 2;
              ctx.beginPath();
              ctx.arc(cx, cy, pxSize * (0.18 + bt * 0.42), 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.fillStyle = pal.core;
            for (const sp of sparks) {
              const dist = bt * pxSize * 0.7 * sp.speed;
              ctx.beginPath();
              ctx.arc(tx + Math.cos(sp.angle) * dist, ty + Math.sin(sp.angle) * dist, sp.size * (1 - bt * 0.4), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (fx.kind === 'heal' || fx.kind === 'buff') {
          const color = fx.kind === 'heal' ? '#34d399' : '#fbbf24';
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.globalAlpha = (1 - t) * 0.85;
          ctx.beginPath();
          ctx.arc(tx, ty, pxSize * (0.28 + t * 0.32), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = color;
          for (let i = 0; i < 6; i++) {
            const ox = Math.sin(i * 1.4 + t * 3) * pxSize * 0.28;
            const oy = -t * pxSize * 0.65 - (i % 3) * 4;
            ctx.beginPath();
            ctx.arc(tx + ox, ty + oy, 2.3, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (fx.kind === 'parry') {
          const mx = (sx + tx) / 2;
          const my = (sy + ty) / 2;
          if (t >= 0.2 && t <= 0.72) {
            const ct = (t - 0.2) / 0.52;
            const alpha = Math.sin(ct * Math.PI);
            // White-gold diagonal Manhwa clash cross-flash
            ctx.strokeStyle = `rgba(254, 240, 138, ${alpha})`;
            ctx.lineWidth = Math.max(2.5, pxSize * 0.11);
            ctx.lineCap = 'round';
            const reach = pxSize * (0.28 + ct * 0.36);
            for (const dir of [-1, 1]) {
              const a = angle + dir * (Math.PI / 4);
              ctx.beginPath();
              ctx.moveTo(mx - Math.cos(a) * reach, my - Math.sin(a) * reach);
              ctx.lineTo(mx + Math.cos(a) * reach, my + Math.sin(a) * reach);
              ctx.stroke();
            }
            // Shockwave ring
            ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.85})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(mx, my, pxSize * (0.18 + ct * 0.55), 0, Math.PI * 2);
            ctx.stroke();
            // Metallic clash sparks
            ctx.fillStyle = `rgba(253, 224, 71, ${1 - ct})`;
            for (const sp of sparks) {
              const dist = ct * pxSize * 0.75 * sp.speed;
              ctx.beginPath();
              ctx.arc(mx + Math.cos(sp.angle) * dist, my + Math.sin(sp.angle) * dist, sp.size, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          if (fx.stunned && t >= 0.36) {
            const stT = (t - 0.36) / 0.64;
            ctx.fillStyle = `rgba(250, 204, 21, ${1 - stT * 0.45})`;
            for (let i = 0; i < 3; i++) {
              const orbA = stT * Math.PI * 3 + (i * Math.PI * 2) / 3;
              const ox = sx + Math.cos(orbA) * pxSize * 0.32;
              const oy = sy - pxSize * 0.36 + Math.sin(orbA) * pxSize * 0.1;
              ctx.beginPath();
              ctx.arc(ox, oy, 2.8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (fx.kind === 'block') {
          if (t >= 0.18 && t <= 0.78) {
            const bt = (t - 0.18) / 0.6;
            const alpha = Math.sin(bt * Math.PI);
            const shieldAngle = angle + Math.PI;
            ctx.strokeStyle = `rgba(251, 191, 36, ${alpha})`;
            ctx.lineWidth = Math.max(3, pxSize * 0.12);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(tx, ty, pxSize * 0.46, shieldAngle - 1.1, shieldAngle + 1.1);
            ctx.stroke();
            ctx.fillStyle = `rgba(251, 191, 36, ${alpha * 0.22})`;
            ctx.beginPath();
            ctx.arc(tx, ty, pxSize * 0.44, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = `rgba(253, 224, 71, ${1 - bt})`;
            for (const sp of sparks) {
              const dist = bt * pxSize * 0.52 * sp.speed;
              ctx.beginPath();
              ctx.arc(tx + Math.cos(sp.angle) * dist, ty + Math.sin(sp.angle) * dist, sp.size * 0.9, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (fx.kind === 'dodge') {
          // Cyan afterimage ring at original defender spot
          if (t >= 0.12 && t <= 0.66) {
            const dt = (t - 0.12) / 0.54;
            const alpha = (1 - dt) * 0.85;
            ctx.strokeStyle = `rgba(34, 211, 238, ${alpha})`;
            ctx.lineWidth = 2.2;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.arc(tx, ty, pxSize * 0.38, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          // Counter-slash across monster if counter hit
          if (fx.counterDamage && fx.counterDamage > 0 && t >= 0.36 && t <= 0.82) {
            const ct = (t - 0.36) / 0.46;
            const alpha = Math.sin(ct * Math.PI);
            ctx.strokeStyle = `rgba(110, 231, 183, ${alpha})`;
            ctx.lineWidth = Math.max(2.6, pxSize * 0.1);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(sx, sy, pxSize * 0.44, angle + Math.PI - 1.05, angle + Math.PI + 1.05);
            ctx.stroke();
            if (fx.bleed) {
              ctx.fillStyle = `rgba(239, 68, 68, ${1 - ct})`;
              for (let i = 0; i < 5; i++) {
                ctx.beginPath();
                ctx.arc(sx + (i - 2) * 5, sy + ct * pxSize * 0.35, 2.1, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
        } else if (fx.kind === 'reaction_spell') {
          const pal = getElementColors(fx.element);
          if (t >= 0.12 && t <= 0.85) {
            const rt = (t - 0.12) / 0.73;
            const alpha = Math.sin(rt * Math.PI);
            // Rotating arcane ward circle around caster
            ctx.save();
            ctx.translate(tx, ty);
            ctx.rotate(rt * Math.PI * 1.5);
            ctx.strokeStyle = pal.core;
            ctx.globalAlpha = alpha * 0.9;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, pxSize * 0.5, 0, Math.PI * 2);
            ctx.stroke();
            const rPoly = pxSize * 0.46;
            ctx.beginPath();
            for (let i = 0; i < 4; i++) {
              const a = (i * Math.PI) / 2;
              const px = Math.cos(a) * rPoly;
              const py = Math.sin(a) * rPoly;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
            ctx.fillStyle = pal.glow;
            ctx.globalAlpha = alpha * 0.22;
            ctx.beginPath();
            ctx.arc(tx, ty, pxSize * 0.48, 0, Math.PI * 2);
            ctx.fill();
          }
          if (fx.counterDamage && fx.counterDamage > 0 && t >= 0.28 && t <= 0.86) {
            const bt = (t - 0.28) / 0.58;
            const px = tx + (sx - tx) * Math.min(1, bt * 1.7);
            const py = ty + (sy - ty) * Math.min(1, bt * 1.7);
            ctx.fillStyle = pal.core;
            ctx.globalAlpha = bt < 0.6 ? 0.95 : (1 - bt) / 0.4;
            ctx.beginPath();
            ctx.arc(px, py, Math.max(4, pxSize * 0.18), 0, Math.PI * 2);
            ctx.fill();
            if (bt >= 0.45) {
              const st = (bt - 0.45) / 0.55;
              ctx.strokeStyle = pal.core;
              ctx.lineWidth = 2.2;
              ctx.globalAlpha = 1 - st;
              ctx.beginPath();
              ctx.arc(sx, sy, pxSize * (0.2 + st * 0.45), 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        } else if (fx.kind === 'take_hit') {
          if (t >= 0.22 && t <= 0.82) {
            const ht = (t - 0.22) / 0.6;
            const alpha = Math.sin(ht * Math.PI);
            // Crimson impact pulse + triple jagged claw slash
            ctx.strokeStyle = `rgba(239, 68, 68, ${alpha})`;
            ctx.lineWidth = Math.max(2.4, pxSize * 0.09);
            ctx.lineCap = 'round';
            const rLen = pxSize * 0.36;
            for (const off of [-6, 0, 6]) {
              const ox = -Math.sin(angle) * off;
              const oy = Math.cos(angle) * off;
              ctx.beginPath();
              ctx.moveTo(tx + ox - Math.cos(angle + 0.65) * rLen, ty + oy - Math.sin(angle + 0.65) * rLen);
              ctx.lineTo(tx + ox + Math.cos(angle + 0.65) * rLen, ty + oy + Math.sin(angle + 0.65) * rLen);
              ctx.stroke();
            }
            ctx.fillStyle = `rgba(248, 113, 113, ${1 - ht})`;
            for (const sp of sparks) {
              const dist = ht * pxSize * 0.6 * sp.speed;
              ctx.beginPath();
              ctx.arc(tx + Math.cos(sp.angle) * dist, ty + Math.sin(sp.angle) * dist, sp.size, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        ctx.restore();
      }

      // Dedicated Arcade RPG Stacked Pop-Ups (HIT / CRIT! / MISS / Reactions / Heal above Players, NPCs, & Monsters)
      for (const p of activePopups) {
        if (now < p.startTime) continue;
        const tt = Math.max(0, Math.min(1, (now - p.startTime) / p.durationMs));
        const px = axisPad + p.x * pxSize + pxSize / 2;
        const py = axisPad + p.y * pxSize + pxSize / 2;
        const scale =
          tt < 0.14
            ? 0.55 + (tt / 0.14) * 0.67
            : tt < 0.24
              ? 1.22 - ((tt - 0.14) / 0.1) * 0.22
              : 1;
        const drift = Math.pow(tt, 0.72) * Math.max(26, pxSize * 0.85);
        const anchorY = py - pxSize * 0.48 - p.slotIndex * 28 - drift;
        const alpha = tt < 0.7 ? 1 : Math.max(0, 1 - (tt - 0.7) / 0.3);
        const pal = POPUP_TONE_STYLE[p.tone] || POPUP_TONE_STYLE.hit;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(px, anchorY);
        ctx.scale(scale, scale);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (p.badge) {
          const badgeSize = Math.max(9, Math.round(pxSize * 0.24));
          ctx.font = `800 ${badgeSize}px sans-serif`;
          const textW = ctx.measureText(p.badge).width;
          const pillW = Math.max(32, textW + 12);
          const pillH = badgeSize + 6;
          const pillY = p.value ? -pillH - 3 : -pillH / 2;
          drawRoundedPill(ctx, -pillW / 2, pillY, pillW, pillH, 999, 'rgba(6, 10, 20, 0.92)', pal.border);
          ctx.fillStyle = pal.color;
          ctx.fillText(p.badge, 0, pillY + pillH / 2 + 0.5);
        }

        if (p.value) {
          const valSize =
            p.tone === 'crit'
              ? Math.max(17, Math.round(pxSize * 0.48))
              : Math.max(15, Math.round(pxSize * 0.42));
          ctx.font = `900 ${valSize}px sans-serif`;
          const valY = p.badge ? 9 : 0;
          ctx.shadowColor = pal.glow;
          ctx.shadowBlur = 8;
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(2, 6, 23, 0.96)';
          ctx.strokeText(p.value, 0, valY);
          ctx.fillStyle = pal.color;
          ctx.fillText(p.value, 0, valY);
        }

        ctx.restore();
      }
    };

    const canvasShake =
      shakeAmp > 0.2
        ? {
            dx: Math.sin(shakeSeed * 1.7) * shakeAmp,
            dy: Math.cos(shakeSeed * 2.3) * shakeAmp * 0.8,
          }
        : undefined;

    return { tokenPositions, tokenOffsets, tokenMotions, targetHitProgress, canvasShake, drawUnderlay, drawOverlay };
  }
}
