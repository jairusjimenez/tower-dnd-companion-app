import {
  BUILDING_BLUEPRINTS,
  CITY_DISTRICT_KIND_META,
  SETTLEMENT_CAMPFIRE,
  SETTLEMENT_CAMPFIRE_SPOTS,
  SETTLEMENT_MAP_COLS,
  SETTLEMENT_MAP_ROWS,
  SETTLEMENT_PLOTS,
  SETTLEMENT_VISITOR_GATE,
  getCanonicalCityBiome,
  getDistrictEntityPositions,
  isSettlementPlotVisible,
  type Character,
  type CityDistrict,
  type CityDistrictKind,
  type Settlement,
  type SettlementBuilding,
  type SettlementBuildingType,
  type SettlementEventVisitor,
  type SettlementPlotSpec,
  type SettlementTrailFxKind,
  type TokenIconId,
} from '@shared/index';
import { getArenaBackdropImage, getPortraitImage, drawTokenAvatar } from './drawPrimitives';
import { drawBossCrown } from './drawTokenIcons';
import {
  drawMedallionEmblem,
  getResidentPortraitMeta,
  getRoyaltyPortraitMeta,
  getWorkshopHotspotTheme,
  type CityUnitPortraitMeta,
} from './cityPortraits';
import {
  drawWalkTrailAndEffects,
  type BloodDropParticle,
  type TapRipple,
  type TokenMotionPose,
  type WalkDustPuff,
} from './walkMotion';

const CLEARING_BG_URL = '/assets/settlement-clearing.jpg';

const DISTRICT_BACKDROP_URLS: Record<CityDistrictKind, string> = {
  royal_court: '/assets/district-royal-court.jpg',
  artisan_quarter: '/assets/district-artisan-quarter.jpg',
  market_plaza: '/assets/district-market-plaza.jpg',
  guild_ward: '/assets/district-guild-ward.jpg',
  residential: '/assets/district-guild-ward.jpg',
};

const BIOME_TINT_OVERLAYS: Record<string, string> = {
  forest: 'rgba(16, 68, 42, 0.22)',
  volcanic: 'rgba(124, 28, 12, 0.28)',
  frost: 'rgba(14, 74, 118, 0.26)',
  desert: 'rgba(146, 94, 26, 0.22)',
  underworld: 'rgba(46, 16, 78, 0.34)',
  shinsu: 'rgba(14, 96, 124, 0.24)',
  obsidian: 'rgba(15, 23, 42, 0.24)',
};

export interface DrawSettlementMapOptions {
  canvas: HTMLCanvasElement;
  settlement: Settlement;
  cellPx: number;
  characters?: Record<string, Character>;
  currentCharacterId?: string | null;
  hoveredBuilding?: SettlementBuildingType | null;
  hoveredTile?: { x: number; y: number } | null;
  activeDistrictId?: string | null;
  dmShowHiddenPlots?: boolean;
  motionPoses?: Record<string, TokenMotionPose>;
  dusts?: WalkDustPuff[];
  ripples?: TapRipple[];
  remainingPaths?: Array<Array<{ x: number; y: number }>>;
  visitorPoses?: Record<string, TokenMotionPose>;
  bloodDrops?: BloodDropParticle[];
  cutsceneVisitorId?: string | null;
  cutsceneStepIndex?: number;
  now?: number;
  onPortraitLoaded?: () => void;
}

function drawVisitorTrailTile(
  ctx: CanvasRenderingContext2D,
  pt: { x: number; y: number },
  fx: SettlementTrailFxKind,
  cellPx: number,
  now: number,
) {
  if (fx === 'none') return;
  const cx = (pt.x + 0.5) * cellPx;
  const cy = (pt.y + 0.5) * cellPx + cellPx * 0.16;
  const seed = (pt.x * 19 + pt.y * 37) % 11;
  ctx.save();
  if (fx === 'blood_drips') {
    const rx = Math.max(4, cellPx * (0.14 + (seed % 3) * 0.025));
    const ry = Math.max(2.6, rx * 0.62);
    ctx.fillStyle = 'rgba(127, 29, 29, 0.85)';
    ctx.beginPath();
    ctx.ellipse(cx + (seed - 5) * 0.7, cy, rx, ry, (seed % 4) * 0.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(220, 38, 38, 0.9)';
    ctx.beginPath();
    ctx.ellipse(cx + (seed - 5) * 0.5, cy - 0.6, rx * 0.7, ry * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let d = 0; d < 2; d++) {
      const dx = cx + (d === 0 ? -1 : 1) * cellPx * (0.13 + (seed % 2) * 0.04);
      const dy = cy + (d === 0 ? -2.2 : 2.1);
      ctx.beginPath();
      ctx.arc(dx, dy, Math.max(1.5, cellPx * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (fx === 'corruption_mist') {
    const pulse = 0.5 + 0.5 * Math.sin(now / 380 + seed);
    const rad = Math.max(6, cellPx * (0.24 + pulse * 0.04));
    const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, rad);
    grad.addColorStop(0, 'rgba(139, 92, 246, 0.52)');
    grad.addColorStop(1, 'rgba(76, 29, 149, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  } else if (fx === 'embers') {
    ctx.fillStyle = 'rgba(249, 115, 22, 0.58)';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(3, cellPx * 0.11), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.beginPath();
    ctx.arc(cx + 2, cy - 2, Math.max(1.5, cellPx * 0.05), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawClearingBackdrop(
  ctx: CanvasRenderingContext2D,
  cellPx: number,
  w: number,
  h: number,
  onLoaded?: () => void,
) {
  const bgImg = getPortraitImage(CLEARING_BG_URL, onLoaded);
  if (bgImg) {
    ctx.drawImage(bgImg, 0, 0, w, h);
  } else {
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.52, cellPx * 1.2, w * 0.5, h * 0.52, w * 0.72);
    bgGrad.addColorStop(0, '#1e3526');
    bgGrad.addColorStop(0.65, '#132219');
    bgGrad.addColorStop(1, '#09120d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);
  }

  // Warm ambient campfire glow over center (8,6)
  const cx = (SETTLEMENT_CAMPFIRE.x + 0.5) * cellPx;
  const cy = (SETTLEMENT_CAMPFIRE.y + 0.5) * cellPx;
  ctx.save();
  const fireGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, cellPx * 2.1);
  fireGrad.addColorStop(0, 'rgba(251, 146, 60, 0.28)');
  fireGrad.addColorStop(0.55, 'rgba(245, 158, 11, 0.10)');
  fireGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = fireGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, cellPx * 2.1, 0, Math.PI * 2);
  ctx.fill();

  // Warm lantern glow at south Visitor Gate
  const gx = (SETTLEMENT_VISITOR_GATE.x + 0.5) * cellPx;
  const gy = (SETTLEMENT_VISITOR_GATE.y + 0.5) * cellPx;
  const gateGrad = ctx.createRadialGradient(gx, gy, 2, gx, gy, cellPx * 1.3);
  gateGrad.addColorStop(0, 'rgba(251, 191, 36, 0.18)');
  gateGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = gateGrad;
  ctx.beginPath();
  ctx.arc(gx, gy, cellPx * 1.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCityDistrictBackdrop(
  ctx: CanvasRenderingContext2D,
  settlement: Settlement,
  district: CityDistrict | undefined,
  cellPx: number,
  w: number,
  h: number,
  onLoaded?: () => void,
) {
  const biome = settlement.biome || 'forest';
  const canonicalBiome = getCanonicalCityBiome(biome);
  const kind: CityDistrictKind = district?.kind || 'royal_court';
  const districtUrl = DISTRICT_BACKDROP_URLS[kind];
  const paintedDistrict = districtUrl ? getPortraitImage(districtUrl, onLoaded) : null;
  const fallbackBiomeBg = paintedDistrict ? null : getArenaBackdropImage(biome, onLoaded);

  if (paintedDistrict) {
    ctx.drawImage(paintedDistrict, 0, 0, w, h);
    // Subtle biome atmosphere tint so each biome feels distinct while preserving painted district details
    ctx.fillStyle = BIOME_TINT_OVERLAYS[canonicalBiome] || 'rgba(10, 15, 28, 0.22)';
    ctx.fillRect(0, 0, w, h);
  } else if (fallbackBiomeBg) {
    ctx.drawImage(fallbackBiomeBg, 0, 0, w, h);
    ctx.fillStyle = 'rgba(6, 10, 20, 0.28)';
    ctx.fillRect(0, 0, w, h);
  } else {
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, cellPx * 1.5, w * 0.5, h * 0.5, w * 0.78);
    bgGrad.addColorStop(0, '#1e293b');
    bgGrad.addColorStop(1, '#070b14');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.save();
  // Only draw procedural courtyard/landmarks when painted district art is still loading
  if (!paintedDistrict) {
    const px = 4.5 * cellPx;
    const py = 4.5 * cellPx;
    const pw = 7 * cellPx;
    const ph = 5 * cellPx;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.62)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, px, py, pw, ph, 14);
    ctx.fill();
    ctx.stroke();
  }

  // South Gate Banner Arch ambient glow (x: 8, y: 10)
  const gx = (SETTLEMENT_VISITOR_GATE.x + 0.5) * cellPx;
  const gy = (SETTLEMENT_VISITOR_GATE.y + 0.5) * cellPx;
  const gateGrad = ctx.createRadialGradient(gx, gy, 2, gx, gy, cellPx * 1.4);
  gateGrad.addColorStop(0, 'rgba(56, 189, 248, 0.26)');
  gateGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = gateGrad;
  ctx.beginPath();
  ctx.arc(gx, gy, cellPx * 1.4, 0, Math.PI * 2);
  ctx.fill();

  const cx = 8 * cellPx;
  const cy = 7 * cellPx;

  if (kind === 'royal_court' && !paintedDistrict) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.4;
    drawRoundedRect(ctx, 3.8 * cellPx, 1.2 * cellPx, 8.4 * cellPx, 2.9 * cellPx, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(127, 29, 29, 0.72)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 6.8 * cellPx, 4.1 * cellPx, 2.4 * cellPx, 5.3 * cellPx, 6);
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'artisan_quarter' && !paintedDistrict) {
    const bGrad = ctx.createRadialGradient(cx, cy, 3, cx, cy, cellPx * 1.6);
    bGrad.addColorStop(0, 'rgba(251, 146, 60, 0.45)');
    bGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, cellPx * 1.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'market_plaza' && !paintedDistrict) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, cellPx * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'guild_ward' && !paintedDistrict) {
    ctx.fillStyle = '#451a03';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cx - cellPx * 0.7, 6.8 * cellPx - cellPx * 0.45, cellPx * 1.4, cellPx * 0.75, 5);
    ctx.fill();
    ctx.stroke();
  }

  // Left-aligned District Banner Plaque
  if (district) {
    const icon = CITY_DISTRICT_KIND_META[district.kind]?.icon || '🏘️';
    const label = `${icon} ${district.name}`;
    const fontSize = Math.max(9, Math.round(cellPx * 0.25));
    ctx.font = `bold ${fontSize}px system-ui, sans-serif`;
    const boxW = ctx.measureText(label).width + 14;
    drawPlaque(ctx, label, 12 + boxW / 2, Math.max(18, cellPx * 0.55), cellPx, '#fbbf24');
  }

  ctx.restore();
}

function drawCurvedSteppingSpur(
  ctx: CanvasRenderingContext2D,
  plot: SettlementPlotSpec,
  cellPx: number,
) {
  const startX = (SETTLEMENT_CAMPFIRE.x + 0.5) * cellPx;
  const startY = (SETTLEMENT_CAMPFIRE.y + 0.5) * cellPx;
  const endX = (plot.doorX + 0.5) * cellPx;
  const endY = (plot.doorY + 0.5) * cellPx;
  const ctrlX = (startX + endX) * 0.5 + (endY - startY) * 0.14;
  const ctrlY = (startY + endY) * 0.5 - (endX - startX) * 0.1;

  ctx.save();
  // Soft dirt path underlay
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(92, 69, 45, 0.48)';
  ctx.lineWidth = Math.max(8, cellPx * 0.44);
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
  ctx.stroke();

  // Individual irregular stepping stones along the curve
  const steps = 6;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const sx = inv * inv * startX + 2 * inv * t * ctrlX + t * t * endX;
    const sy = inv * inv * startY + 2 * inv * t * ctrlY + t * t * endY;
    const rx = Math.max(3.5, cellPx * 0.16);
    const ry = Math.max(2.5, cellPx * 0.11);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.beginPath();
    ctx.ellipse(sx + 1, sy + 1.5, rx, ry, t * 0.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = i % 2 === 0 ? '#78716c' : '#64748b';
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, t * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlaque(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  cellPx: number,
  accentColor: string,
  muted = false,
) {
  ctx.save();
  const fontSize = Math.max(9, Math.round(cellPx * 0.25));
  ctx.font = `bold ${fontSize}px system-ui, sans-serif`;
  const textW = ctx.measureText(text).width;
  const padX = 7;
  const boxW = textW + padX * 2;
  const boxH = fontSize + 7;

  ctx.fillStyle = muted ? 'rgba(15, 23, 42, 0.68)' : 'rgba(10, 15, 26, 0.88)';
  ctx.strokeStyle = muted ? 'rgba(148, 163, 184, 0.4)' : accentColor;
  ctx.lineWidth = 1.2;
  drawRoundedRect(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = muted ? '#cbd5e1' : '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawBeveledMedallion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  meta: CityUnitPortraitMeta,
  onLoaded?: () => void,
  opts?: { isRoyalty?: boolean; hasQuest?: boolean; hasTurnIn?: boolean; now?: number },
) {
  ctx.save();
  const pulse = opts?.now ? 0.5 + 0.5 * Math.sin(opts.now / 420) : 0.6;

  // Grounded elliptical drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.88, r * 0.92, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Soft outer rim glow
  const glowR = r * (opts?.isRoyalty ? 1.55 : 1.35);
  const aura = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, glowR);
  aura.addColorStop(0, `${meta.ringColor}${opts?.isRoyalty ? '55' : '38'}`);
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Outer metallic bevel ring
  const bevelGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  bevelGrad.addColorStop(0, '#fef08a');
  bevelGrad.addColorStop(0.45, meta.ringColor);
  bevelGrad.addColorStop(1, '#451a03');
  ctx.fillStyle = bevelGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Inner dark inset
  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Portrait image or ornate gradient + vector RPG emblem
  const img = meta.portraitUrl ? getPortraitImage(meta.portraitUrl, onLoaded) : null;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1.2, 0, Math.PI * 2);
  ctx.clip();
  if (img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const scale = Math.max((r * 2) / iw, (r * 2) / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
    // Subtle warm vignette inside medallion
    const vig = ctx.createRadialGradient(cx, cy, r * 0.45, cx, cy, r);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  } else {
    const bgGrad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.1, cx, cy, r);
    bgGrad.addColorStop(0, meta.bgInner);
    bgGrad.addColorStop(1, meta.bgOuter);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    drawMedallionEmblem(ctx, meta.emblem, cx, cy, r * 0.96, '#fef3c7');
  }
  ctx.restore();

  // Specular top-left highlight arc on metallic rim
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 0.8, -Math.PI * 0.82, -Math.PI * 0.22);
  ctx.stroke();

  if (opts?.isRoyalty) {
    drawBossCrown(ctx, cx, cy - 1, r);
  }

  // Floating golden "!" quest indicator pip only when this NPC/Royalty has an available quest
  if (opts?.hasQuest) {
    const qx = cx + r * 0.78;
    const qy = cy - r * 0.72 - pulse * 2.5;
    const qr = Math.max(7, r * 0.38);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(qx, qy, qr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#090d16';
    ctx.font = `900 ${Math.max(10, Math.round(qr * 1.45))}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', qx, qy + 0.5);
  }
  if (opts?.hasTurnIn) {
    const sx = opts?.hasQuest ? cx - r * 0.78 : cx + r * 0.78;
    const sy = cy - r * 0.72 - pulse * 2.8;
    const sr = Math.max(8, r * 0.42);
    ctx.fillStyle = '#fbbf24';
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1f2937';
    ctx.font = `900 ${Math.max(10, Math.round(sr * 1.35))}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', sx, sy + 0.5);
  }
  ctx.restore();
}

function drawCityWorkshopHotspot(
  ctx: CanvasRenderingContext2D,
  plot: SettlementPlotSpec,
  bld: SettlementBuilding | undefined,
  cellPx: number,
  hovered: boolean,
  now: number,
) {
  const px = plot.x * cellPx;
  const py = plot.y * cellPx;
  const pw = plot.w * cellPx;
  const ph = plot.h * cellPx;
  // Offset crest slightly away from plot.npcX so the workshop crest and artisan portrait never collide
  const npcOnLeft = plot.npcX < plot.x + plot.w / 2;
  const cx = px + pw * (npcOnLeft ? 0.64 : 0.36);
  const cy = py + ph * 0.56;
  const bp = BUILDING_BLUEPRINTS[plot.type];
  const theme = getWorkshopHotspotTheme(plot.type);
  const pulse = 0.5 + 0.5 * Math.sin(now / 520 + plot.x);

  ctx.save();
  // Soft ambient glowing aura over the painted district architecture (no opaque dark box!)
  const auraR = Math.max(pw, ph) * (hovered ? 0.62 : 0.48 + pulse * 0.06);
  const aura = ctx.createRadialGradient(cx, cy, cellPx * 0.2, cx, cy, auraR);
  aura.addColorStop(0, theme.glowRgba);
  aura.addColorStop(0.65, hovered ? 'rgba(250, 204, 21, 0.14)' : 'rgba(0, 0, 0, 0.04)');
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
  ctx.fill();

  // Subtle corner interactive brackets (bright on hover, very light at rest)
  const bLen = Math.max(8, cellPx * 0.34);
  const pad = 5;
  ctx.strokeStyle = hovered ? '#fef08a' : `${theme.accent}99`;
  ctx.lineWidth = hovered ? 2.4 : 1.5;
  const corners: Array<[number, number, number, number]> = [
    [px + pad, py + pad, 1, 1],
    [px + pw - pad, py + pad, -1, 1],
    [px + pad, py + ph - pad, 1, -1],
    [px + pw - pad, py + ph - pad, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + dx * bLen, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * bLen);
    ctx.stroke();
  }

  // Sculpted circular RPG crest medallion in center of workshop hotspot
  const mr = Math.max(13, cellPx * 0.44);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + mr * 0.85, mr * 0.9, mr * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();

  const rimGrad = ctx.createLinearGradient(cx - mr, cy - mr, cx + mr, cy + mr);
  rimGrad.addColorStop(0, '#fef08a');
  rimGrad.addColorStop(0.5, theme.accent);
  rimGrad.addColorStop(1, '#451a03');
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, mr + 2.2, 0, Math.PI * 2);
  ctx.fill();

  const innerGrad = ctx.createRadialGradient(cx - mr * 0.25, cy - mr * 0.25, 2, cx, cy, mr);
  innerGrad.addColorStop(0, theme.bgInner);
  innerGrad.addColorStop(1, theme.bgOuter);
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, mr, 0, Math.PI * 2);
  ctx.fill();

  drawMedallionEmblem(ctx, theme.emblem, cx, cy, mr * 0.92, '#fef3c7');

  // Floating nameplate placed cleanly above the plot (never overlaps the artisan portrait below)
  const label = bld && bld.level >= 1 ? `${bp.name} • Lv ${bld.level}` : `${bp.name} Site`;
  drawPlaque(ctx, label, px + pw / 2, Math.max(14, py - 4), cellPx, hovered ? '#fef08a' : theme.accent);
  ctx.restore();
}

function drawPlotBuilding(
  ctx: CanvasRenderingContext2D,
  plot: SettlementPlotSpec,
  bld: SettlementBuilding | undefined,
  visibleToPlayer: boolean,
  dmShowHiddenPlots: boolean,
  cellPx: number,
  hovered: boolean,
) {
  const px = plot.x * cellPx;
  const py = plot.y * cellPx;
  const pw = plot.w * cellPx;
  const ph = plot.h * cellPx;
  const bp = BUILDING_BLUEPRINTS[plot.type];

  if (!visibleToPlayer) {
    if (!dmShowHiddenPlots) return;
    // DM-only subtle dashed outline for hidden plots
    ctx.save();
    ctx.strokeStyle = hovered ? plot.accentColor : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 4]);
    drawRoundedRect(ctx, px + 4, py + 4, pw - 8, ph - 8, 6);
    ctx.stroke();
    ctx.setLineDash([]);
    drawPlaque(ctx, `${bp.name} (Hidden)`, px + pw / 2, py + ph / 2, cellPx, '#64748b', true);
    ctx.restore();
    return;
  }

  // Draw curved dirt & stepping-stone spur from campfire to this unlocked plot
  drawCurvedSteppingSpur(ctx, plot, cellPx);

  const isActive = Boolean(bld && bld.level >= 1);
  const isConstructing = Boolean(bld && (bld.status === 'under_construction' || bld.status === 'upgrading'));
  const isFunding = Boolean(bld && bld.status === 'funding' && bld.level === 0);

  ctx.save();
  if (hovered) {
    ctx.shadowColor = plot.accentColor;
    ctx.shadowBlur = 16;
  }

  if (!bld) {
    // Recruited NPC's Staked Clearing Site (Earth patch + 4 stakes + lantern post)
    ctx.fillStyle = 'rgba(78, 56, 36, 0.58)';
    ctx.strokeStyle = hovered ? '#fde047' : 'rgba(217, 119, 6, 0.72)';
    ctx.lineWidth = hovered ? 2.2 : 1.5;
    ctx.setLineDash([5, 3]);
    drawRoundedRect(ctx, px + 4, py + 4, pw - 8, ph - 8, 8);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // 4 Rustic timber stakes
    for (const [sx, sy] of [
      [px + 7, py + 7],
      [px + pw - 12, py + 7],
      [px + 7, py + ph - 12],
      [px + pw - 12, py + ph - 12],
    ]) {
      ctx.fillStyle = '#451a03';
      ctx.fillRect(sx, sy, 5, 5);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(sx + 1, sy + 1, 3, 3);
    }

    // Small lantern glow at doorway
    const lx = (plot.doorX + 0.5) * cellPx;
    const ly = (plot.doorY + 0.5) * cellPx;
    const lGrad = ctx.createRadialGradient(lx, ly, 1, lx, ly, cellPx * 0.45);
    lGrad.addColorStop(0, 'rgba(251, 191, 36, 0.45)');
    lGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = lGrad;
    ctx.beginPath();
    ctx.arc(lx, ly, cellPx * 0.45, 0, Math.PI * 2);
    ctx.fill();

    drawPlaque(ctx, `${bp.name} Site`, px + pw / 2, py + ph / 2, cellPx, plot.accentColor);
    ctx.restore();
    return;
  }

  if (!isActive && (isFunding || isConstructing)) {
    // Timber Foundation + Scaffolding + Progress Pill
    ctx.fillStyle = 'rgba(68, 44, 24, 0.84)';
    ctx.strokeStyle = hovered ? '#fde047' : '#f59e0b';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, px + 3, py + 3, pw - 6, ph - 6, 7);
    ctx.fill();
    ctx.stroke();

    // Floor planks
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.65)';
    ctx.lineWidth = 1;
    for (let row = 1; row < 5; row++) {
      const yy = py + 5 + ((ph - 10) * row) / 5;
      ctx.beginPath();
      ctx.moveTo(px + 6, yy);
      ctx.lineTo(px + pw - 6, yy);
      ctx.stroke();
    }

    // Crossed scaffolding beams
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + 8, py + 8);
    ctx.lineTo(px + pw - 8, py + ph - 8);
    ctx.moveTo(px + pw - 8, py + 8);
    ctx.lineTo(px + 8, py + ph - 8);
    ctx.stroke();

    const statusLabel = isConstructing
      ? `${bp.name} (${bld.beatsCompleted}/${bld.beatsRequired} Beat)`
      : `${bp.name} (${bld.fundedGold}/${bld.requiredGold}G)`;
    drawPlaque(ctx, statusLabel, px + pw / 2, py + ph / 2, cellPx, '#f59e0b');
    ctx.restore();
    return;
  }

  // Active Lv 1-3 Top-Down Architectural Cutaway Building
  // Ground drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
  drawRoundedRect(ctx, px + 5, py + 6, pw - 2, ph - 2, 8);
  ctx.fill();

  // Exterior stone/timber roof eaves
  ctx.fillStyle = plot.type === 'arcane_study' ? '#312e81' : plot.type === 'shrine' ? '#422006' : '#451a03';
  ctx.strokeStyle = hovered ? '#fde047' : plot.accentColor;
  ctx.lineWidth = hovered ? 2.6 : 2;
  drawRoundedRect(ctx, px + 2, py + 2, pw - 4, ph - 4, 8);
  ctx.fill();
  ctx.stroke();

  // Cutaway interior stone/plank floor
  ctx.fillStyle = plot.type === 'arcane_study' ? '#1e1b4b' : '#1c1917';
  drawRoundedRect(ctx, px + 8, py + 8, pw - 16, ph - 16, 4);
  ctx.fill();

  // Distinct interior architectural props
  if (plot.type === 'forge') {
    // Stone chimney + glowing coal furnace + anvil + quench barrel
    ctx.fillStyle = '#57534e';
    ctx.fillRect(px + pw - 26, py + 10, 14, 12);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(px + pw - 23, py + 13, 8, 6);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(px + pw - 21, py + 15, 4, 3);
    // Anvil
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(px + pw * 0.44, py + ph * 0.46, 12, 7);
    // Quench barrel
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.arc(px + 17, py + ph - 16, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (plot.type === 'alchemy_lab') {
    // Bubbling emerald cauldron + potion racks
    ctx.fillStyle = '#065f46';
    ctx.beginPath();
    ctx.arc(px + pw * 0.5, py + ph * 0.52, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(px + pw * 0.5, py + ph * 0.52, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(px + 12, py + 12, 5, 5);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(px + 19, py + 12, 5, 5);
  } else if (plot.type === 'arcane_study') {
    // Luminous violet rune circle + crystal pedestals
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(px + pw * 0.5, py + ph * 0.5, Math.min(pw, ph) * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e879f9';
    ctx.beginPath();
    ctx.arc(px + pw * 0.5, py + ph * 0.5, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (plot.type === 'inn') {
    // Crackling hearth + round oak tables
    ctx.fillStyle = '#f97316';
    ctx.fillRect(px + 12, py + 12, 10, 7);
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.arc(px + pw * 0.62, py + ph * 0.45, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px + pw * 0.42, py + ph * 0.65, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (plot.type === 'shrine') {
    // Golden celestial altar + 4 corner glow pillars
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(px + pw * 0.5, py + ph * 0.5, 8.5, 0, Math.PI * 2);
    ctx.fill();
    for (const [cxp, cyp] of [
      [px + 14, py + 14],
      [px + pw - 14, py + 14],
      [px + 14, py + ph - 14],
      [px + pw - 14, py + ph - 14],
    ]) {
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(cxp, cyp, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Warm doorway light spilling onto the grass
  const dx = (plot.doorX + 0.5) * cellPx;
  const dy = (plot.doorY + 0.5) * cellPx;
  const doorGrad = ctx.createRadialGradient(dx, dy, 2, dx, dy, cellPx * 0.62);
  doorGrad.addColorStop(0, 'rgba(253, 224, 71, 0.42)');
  doorGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = doorGrad;
  ctx.beginPath();
  ctx.arc(dx, dy, cellPx * 0.62, 0, Math.PI * 2);
  ctx.fill();

  // Place wall plaque above the gatehouse so it never overlaps visitors spawning at SETTLEMENT_VISITOR_GATE (8, 10)
  const labelY = plot.y <= 2 || plot.type === 'wall' ? Math.max(14, py - 11) : py + ph + 12;
  drawPlaque(ctx, `${bp.name} • Lv ${bld.level}`, px + pw / 2, labelY, cellPx, plot.accentColor);
  ctx.restore();
}

export function drawSettlementMapCanvas({
  canvas,
  settlement,
  cellPx,
  characters = {},
  currentCharacterId = null,
  hoveredBuilding = null,
  hoveredTile = null,
  activeDistrictId = null,
  dmShowHiddenPlots = false,
  motionPoses = {},
  dusts = [],
  ripples = [],
  remainingPaths = [],
  visitorPoses = {},
  bloodDrops = [],
  cutsceneVisitorId = null,
  cutsceneStepIndex,
  now = 0,
  onPortraitLoaded,
}: DrawSettlementMapOptions): void {
  const w = SETTLEMENT_MAP_COLS * cellPx;
  const h = SETTLEMENT_MAP_ROWS * cellPx;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isCity = settlement.kind === 'city';
  const activeDistrict = isCity
    ? (settlement.districts || []).find((d) => d.id === activeDistrictId) || settlement.districts?.[0]
    : undefined;
  const resolvedDistrictId = activeDistrict?.id || null;

  if (isCity) {
    drawCityDistrictBackdrop(ctx, settlement, activeDistrict, cellPx, w, h, onPortraitLoaded);
  } else {
    drawClearingBackdrop(ctx, cellPx, w, h, onPortraitLoaded);
  }

  // Subtle hover tile ring on walkable ground
  if (hoveredTile) {
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
    ctx.lineWidth = 1.5;
    drawRoundedRect(
      ctx,
      hoveredTile.x * cellPx + 2,
      hoveredTile.y * cellPx + 2,
      cellPx - 4,
      cellPx - 4,
      6,
    );
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  const buildings = settlement.buildings || [];
  const wallBuilding = buildings.find((b) => b.type === 'wall' && b.level >= 1);
  if (!isCity && wallBuilding) {
    ctx.save();
    const cx = w / 2;
    const cy = h / 2;
    const rx = w * 0.45;
    const ry = h * 0.44;
    ctx.strokeStyle = wallBuilding.level >= 2 ? 'rgba(148, 163, 184, 0.72)' : 'rgba(180, 128, 72, 0.78)';
    ctx.lineWidth = Math.max(4, cellPx * 0.22);
    ctx.setLineDash([cellPx * 0.45, cellPx * 0.14]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx - cellPx * 0.12, ry - cellPx * 0.12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (const plot of Object.values(SETTLEMENT_PLOTS)) {
    const bld = buildings.find((b) => b.type === plot.type);
    const visible = isSettlementPlotVisible(settlement, plot.type, resolvedDistrictId);
    if (isCity) {
      if (visible) {
        drawCityWorkshopHotspot(ctx, plot, bld, cellPx, hoveredBuilding === plot.type, now);
      }
    } else {
      drawPlotBuilding(ctx, plot, bld, visible, dmShowHiddenPlots, cellPx, hoveredBuilding === plot.type);
    }
  }

  // Footstep dust puffs, tap ripples & remaining path crumbs underneath tokens
  if (dusts.length > 0 || ripples.length > 0 || remainingPaths.length > 0) {
    drawWalkTrailAndEffects(ctx, {
      axisPad: 0,
      cellPx,
      now,
      dusts,
      ripples,
      remainingPaths,
    });
  }

  // Draw Royalties & Resident NPCs for active district (or Campfire for Camps)
  const { royalties: distRoyalties, residents: distResidents } = getDistrictEntityPositions(
    settlement,
    resolvedDistrictId,
  );

  const availableQuests = (settlement.quests || []).filter((q) => q.status === 'available');

  for (const item of distRoyalties) {
    const roy = item.royalty;
    const cx = (item.x + 0.5) * cellPx;
    const cy = (item.y + 0.5) * cellPx;
    const rr = Math.max(13, cellPx * 0.44);
    const meta = getRoyaltyPortraitMeta(roy, settlement);
    const hasQuest = availableQuests.some(
      (q) =>
        q.giverName.toLowerCase().includes(roy.name.toLowerCase()) ||
        (q.giverType === 'royalty' && roy.role === 'monarch'),
    );

    const hasTurnIn = Boolean(roy.pendingTurnIns?.some((t) => !t.claimed));

    drawBeveledMedallion(ctx, cx, cy, rr, meta, onPortraitLoaded, {
      isRoyalty: true,
      hasQuest,
      hasTurnIn,
      now,
    });
    const rawRoyLabel = `${roy.title} ${roy.name.split(' ')[0]}`;
    const royLabel = rawRoyLabel.length > 18 ? roy.name.slice(0, 18) : rawRoyLabel;
    drawPlaque(ctx, royLabel, cx, cy + rr + Math.max(10, cellPx * 0.25), cellPx, meta.ringColor);
  }

  for (const item of distResidents) {
    const res = item.resident;
    const cx = (item.x + 0.5) * cellPx;
    const cy = (item.y + 0.5) * cellPx;
    const nr = Math.max(11, cellPx * 0.39);

    if (isCity) {
      const meta = getResidentPortraitMeta(res);
      const hasQuest = availableQuests.some((q) => q.giverName.toLowerCase().includes(res.name.toLowerCase()));
      drawBeveledMedallion(ctx, cx, cy, nr, meta, onPortraitLoaded, { hasQuest, now });
      drawPlaque(ctx, res.name.split(' ')[0], cx, cy + nr + Math.max(9, cellPx * 0.24), cellPx, meta.ringColor);
    } else {
      drawTokenAvatar(
        ctx,
        {
          id: res.id,
          name: res.name,
          type: 'npc',
          color: '#10b981',
          iconId: res.iconId,
          npcRole: res.role,
        },
        cx,
        cy,
        nr,
        false,
        characters,
        onPortraitLoaded,
      );
    }
  }

  // Draw cutscene ground trails, falling blood droplets, and event visitors (e.g., Bloodied Mercenary)
  const eventVisitors: SettlementEventVisitor[] = settlement.eventVisitors || [];
  for (const vis of eventVisitors) {
    const trail = vis.trailTiles || [];
    const maxVisible =
      cutsceneVisitorId === vis.id && typeof cutsceneStepIndex === 'number'
        ? Math.max(0, Math.min(trail.length, cutsceneStepIndex + 1))
        : trail.length;
    for (let i = 0; i < maxVisible; i++) {
      const pt = trail[i];
      if (pt) drawVisitorTrailTile(ctx, pt, vis.trailFx, cellPx, now);
    }
  }

  for (const drop of bloodDrops) {
    const t = (now - drop.createdAt) / Math.max(1, drop.durationMs);
    if (t < 0 || t >= 1) continue;
    const dx = (drop.x + 0.5 + drop.vx * t) * cellPx;
    const dy = (drop.y + 0.5 + drop.vy * t) * cellPx + t * cellPx * 0.28;
    ctx.save();
    ctx.globalAlpha = Math.max(0, (1 - t) * 0.92);
    ctx.fillStyle = t < 0.45 ? '#ef4444' : '#991b1b';
    ctx.beginPath();
    ctx.ellipse(dx, dy, drop.size * 0.72, drop.size * (1.15 - t * 0.35), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (const vis of eventVisitors) {
    const vPose = visitorPoses[vis.id];
    const vx = vPose ? vPose.x : vis.x;
    const vy = vPose ? vPose.y : vis.y;
    const cx = (vx + 0.5) * cellPx;
    const cy = (vy + 0.5) * cellPx;
    const vr = Math.max(12, cellPx * 0.42);
    const pulse = now ? 0.5 + 0.5 * Math.sin(now / 320) : 0.6;

    if (vis.woundedAura) {
      ctx.save();
      const auraR = vr * (1.42 + pulse * 0.22);
      const grad = ctx.createRadialGradient(cx, cy, vr * 0.55, cx, cy, auraR);
      grad.addColorStop(0, 'rgba(220, 38, 38, 0.52)');
      grad.addColorStop(0.65, 'rgba(124, 58, 237, 0.25)');
      grad.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    drawTokenAvatar(
      ctx,
      {
        id: vis.id,
        name: vis.name,
        type: 'npc',
        color: vis.woundedAura ? '#dc2626' : '#a855f7',
        iconId: (vis.iconId || 'knight') as TokenIconId,
      },
      cx,
      cy,
      vr,
      false,
      characters,
      onPortraitLoaded,
      vPose ? { ...vPose } : undefined,
    );

    if (vis.woundedAura) {
      const liftY = vPose?.liftPx ?? 0;
      ctx.save();
      ctx.fillStyle = '#dc2626';
      for (const ox of [-vr * 0.38, 0, vr * 0.36]) {
        ctx.beginPath();
        ctx.arc(cx + ox, cy - liftY + vr * 0.78, Math.max(2.1, cellPx * 0.055), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawPlaque(
      ctx,
      vis.name.length > 20 ? vis.name.slice(0, 19) : vis.name,
      cx,
      cy + vr + Math.max(10, cellPx * 0.25),
      cellPx,
      vis.woundedAura ? '#ef4444' : '#c084fc',
    );

    if (!vis.questAccepted) {
      const qx = cx + vr * 0.78;
      const qy = cy - vr * 0.72 - pulse * 2.5;
      const qr = Math.max(7.5, vr * 0.38);
      ctx.save();
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(qx, qy, qr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef9c3';
      ctx.font = `900 ${Math.max(10, Math.round(qr * 1.45))}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', qx, qy + 0.5);
      ctx.restore();
    }
  }

  // Draw live Adventurers & Visitors (scoped to active district when in a City)
  const positions = Object.values(settlement.playerPositions || {}).filter((tok) => {
    if (!isCity || !resolvedDistrictId) return true;
    const tokDist = tok.districtId || settlement.districts?.[0]?.id;
    return tokDist === resolvedDistrictId;
  });
  for (const tok of positions) {
    const pose = motionPoses[tok.characterId];
    const gx = pose ? pose.x : tok.x;
    const gy = pose ? pose.y : tok.y;
    const cx = (gx + 0.5) * cellPx;
    const cy = (gy + 0.5) * cellPx;
    const isSelf = tok.characterId === currentCharacterId;
    const r = Math.max(11, cellPx * 0.38);

    drawTokenAvatar(
      ctx,
      {
        id: tok.characterId,
        name: tok.name,
        type: 'player',
        color: tok.isVisitor ? '#a855f7' : '#38bdf8',
      },
      cx,
      cy,
      r,
      isSelf,
      characters,
      onPortraitLoaded,
      pose ? { ...pose, isVisitor: tok.isVisitor } : { isVisitor: tok.isVisitor },
    );

    const tag = tok.isVisitor ? `${tok.name.split(' ')[0]} (Visitor)` : tok.name.split(' ')[0];
    drawPlaque(ctx, tag, cx, cy + r + Math.max(10, cellPx * 0.25), cellPx, tok.isVisitor ? '#a855f7' : '#38bdf8');
  }
}
