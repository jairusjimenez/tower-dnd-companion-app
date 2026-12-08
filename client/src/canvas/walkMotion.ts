export interface StepMotion {
  liftPx: number;
  tiltRad: number;
  scaleX: number;
  scaleY: number;
  shadowScale: number;
}

export interface TokenMotionPose extends StepMotion {
  x: number;
  y: number;
}

export interface WalkDustPuff {
  x: number;
  y: number;
  createdAt: number;
  durationMs: number;
  color?: string;
}

export interface TapRipple {
  x: number;
  y: number;
  createdAt: number;
  durationMs: number;
  color?: string;
}

export const DEFAULT_STEP_MOTION: StepMotion = {
  liftPx: 0,
  tiltRad: 0,
  scaleX: 1,
  scaleY: 1,
  shadowScale: 1,
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function evaluateStepMotion(segT: number, stepIdx: number, cellPx: number): StepMotion {
  if (prefersReducedMotion()) return DEFAULT_STEP_MOTION;
  const clamped = Math.max(0, Math.min(1, segT));
  const arc = Math.sin(clamped * Math.PI);
  const liftPx = arc * Math.max(5, cellPx * 0.28);
  const tiltDir = stepIdx % 2 === 0 ? 1 : -1;
  const tiltRad = tiltDir * arc * 0.13; // ~7.5 deg alternating waddle

  let scaleX = 1;
  let scaleY = 1;
  if (clamped < 0.78) {
    // Subtle vertical stretch at hop apex
    scaleX = 1 - 0.06 * arc;
    scaleY = 1 + 0.08 * arc;
  } else {
    // Crisp landing thud squash
    const squashT = (clamped - 0.78) / 0.22;
    const squash = Math.sin(squashT * Math.PI);
    scaleX = 1 + 0.13 * squash;
    scaleY = 1 - 0.12 * squash;
  }

  const shadowScale = Math.max(0.65, 1 - arc * 0.28);
  return { liftPx, tiltRad, scaleX, scaleY, shadowScale };
}

export interface BloodDropParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  createdAt: number;
  durationMs: number;
  size: number;
}

export function evaluateLimpStepMotion(segT: number, stepIdx: number, cellPx: number): StepMotion {
  if (prefersReducedMotion()) return DEFAULT_STEP_MOTION;
  const clamped = Math.max(0, Math.min(1, segT));
  const heavySide = stepIdx % 2 === 1;
  // Asymmetric dragging cadence: brief limp dip + heavy lean toward injured side
  const arc = heavySide
    ? Math.sin(clamped * Math.PI) * 0.45 - Math.sin(clamped * Math.PI * 2) * 0.14
    : Math.sin(clamped * Math.PI) * 0.9;
  const liftPx = Math.max(0, arc) * Math.max(3, cellPx * 0.18);
  const tiltRad = heavySide ? -0.18 * Math.sin(clamped * Math.PI) - 0.05 : 0.08 * Math.sin(clamped * Math.PI);
  const squash = heavySide ? 0.08 * Math.sin(clamped * Math.PI) : 0.03 * Math.sin(clamped * Math.PI);
  return {
    liftPx,
    tiltRad,
    scaleX: 1 + squash,
    scaleY: 1 - squash,
    shadowScale: Math.max(0.75, 1 - (liftPx / Math.max(1, cellPx)) * 0.35),
  };
}

export function drawWalkTrailAndEffects(
  ctx: CanvasRenderingContext2D,
  opts: {
    axisPad: number;
    cellPx: number;
    now: number;
    dusts?: WalkDustPuff[];
    ripples?: TapRipple[];
    remainingPaths?: Array<Array<{ x: number; y: number }>>;
  },
): void {
  const { axisPad, cellPx, now, dusts = [], ripples = [], remainingPaths = [] } = opts;

  // 1. Subtle breadcrumb dots along remaining unwalked path cells
  if (remainingPaths.length > 0) {
    ctx.save();
    for (const path of remainingPaths) {
      for (let i = 0; i < path.length; i++) {
        const pt = path[i];
        const px = axisPad + (pt.x + 0.5) * cellPx;
        const py = axisPad + (pt.y + 0.5) * cellPx;
        const isLast = i === path.length - 1;
        ctx.fillStyle = isLast ? 'rgba(250, 204, 21, 0.55)' : 'rgba(226, 232, 240, 0.35)';
        ctx.beginPath();
        ctx.arc(px, py, isLast ? Math.max(3, cellPx * 0.09) : Math.max(2, cellPx * 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 2. Destination tap ripples
  for (const r of ripples) {
    const t = (now - r.createdAt) / r.durationMs;
    if (t < 0 || t >= 1) continue;
    const rx = axisPad + (r.x + 0.5) * cellPx;
    const ry = axisPad + (r.y + 0.5) * cellPx;
    const col = r.color || 'rgba(56, 189, 248, 0.85)';
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(rx, ry, cellPx * (0.16 + t * 0.36), 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = (1 - t) * 0.55;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(rx, ry, cellPx * (0.08 + t * 0.22), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Footstep dust puffs on landing
  for (const d of dusts) {
    const t = (now - d.createdAt) / d.durationMs;
    if (t < 0 || t >= 1) continue;
    const dx = axisPad + (d.x + 0.5) * cellPx;
    const dy = axisPad + (d.y + 0.5) * cellPx + cellPx * 0.16;
    const baseR = Math.max(2.5, cellPx * 0.11);
    ctx.save();
    ctx.fillStyle = d.color || 'rgba(214, 211, 209, 0.72)';
    for (let i = 0; i < 3; i++) {
      const ang = -Math.PI * 0.85 + i * (Math.PI * 0.35);
      const dist = t * cellPx * 0.26;
      const px = dx + Math.cos(ang) * dist;
      const py = dy + Math.sin(ang) * dist * 0.55 - t * 3;
      ctx.globalAlpha = (1 - t) * 0.65;
      ctx.beginPath();
      ctx.arc(px, py, baseR * (0.65 + t * 0.75), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
