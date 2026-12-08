import {
  TOKEN_ICON_META,
  extractTokenNumberBadge,
  inferMonsterIconId,
  inferNpcIconId,
  isBossToken,
  type ArenaTerrainTile,
  type Character,
  type MapChest,
  type MapToken,
  type TokenIconId,
} from '@shared/index';
import { drawBossCrown, drawNumberPip, drawVectorTokenIcon } from './drawTokenIcons';
import type { StepMotion } from './walkMotion';

interface CachedPortrait {
  img: HTMLImageElement;
  loaded: boolean;
}

const portraitCache = new Map<string, CachedPortrait>();

export function getPortraitImage(url: string | undefined, onLoaded?: () => void): HTMLImageElement | null {
  if (!url) return null;
  const existing = portraitCache.get(url);
  if (existing) {
    return existing.loaded ? existing.img : null;
  }
  const img = new Image();
  const record: CachedPortrait = { img, loaded: false };
  portraitCache.set(url, record);
  img.onload = () => {
    record.loaded = true;
    onLoaded?.();
  };
  img.src = url;
  return null;
}

export function drawChestIcon(
  ctx: CanvasRenderingContext2D,
  chest: Pick<MapChest, 'opened' | 'tier' | 'kind' | 'jammed'>,
  cx: number,
  cy: number,
  size: number,
): void {
  const half = Math.max(7, Math.floor(size * 0.36));
  const tierColors: Record<string, { body: string; trim: string; glow: string; halo: string }> = {
    Common: { body: '#78350f', trim: '#fbbf24', glow: 'rgba(245, 158, 11, 0.85)', halo: 'rgba(251, 191, 36, 0.38)' },
    Uncommon: { body: '#065f46', trim: '#34d399', glow: 'rgba(52, 211, 153, 0.85)', halo: 'rgba(52, 211, 153, 0.38)' },
    Rare: { body: '#075985', trim: '#38bdf8', glow: 'rgba(56, 189, 248, 0.9)', halo: 'rgba(56, 189, 248, 0.42)' },
    Epic: { body: '#581c87', trim: '#c084fc', glow: 'rgba(192, 132, 252, 0.92)', halo: 'rgba(192, 132, 252, 0.45)' },
    Legendary: { body: '#b45309', trim: '#fde047', glow: 'rgba(251, 191, 36, 0.95)', halo: 'rgba(253, 224, 71, 0.48)' },
    Mythic: { body: '#881337', trim: '#fb7185', glow: 'rgba(251, 113, 133, 0.95)', halo: 'rgba(251, 113, 133, 0.5)' },
  };
  const pal = tierColors[chest.tier || 'Common'] || tierColors.Common;
  ctx.save();
  if (chest.opened) {
    ctx.globalAlpha = 0.42;
  } else {
    const auraRadius = half * 1.95;
    const grad = ctx.createRadialGradient(cx, cy, half * 0.15, cx, cy, auraRadius);
    grad.addColorStop(0, pal.halo);
    grad.addColorStop(0.55, pal.halo.replace(/[\d.]+\)$/, '0.18)'));
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = pal.glow;
    ctx.shadowBlur = Math.max(12, Math.round(size * 0.45));
  }
  ctx.fillStyle = pal.body;
  ctx.strokeStyle = pal.trim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cx - half, cy - half * 0.75, half * 2, half * 1.5, 3);
  ctx.fill();
  ctx.stroke();

  if (!chest.opened) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(cx - half + 2, cy - half * 0.75 + 2, Math.max(4, half * 2 - 4), 2);
  }

  ctx.fillStyle = pal.trim;
  ctx.fillRect(cx - half, cy - 2, half * 2, 3);
  ctx.fillRect(cx - 2.5, cy - 3.5, 5, 6);

  // Special chest corner badge (Locked / Jammed / Bloody / Mimic / Fate / Trapped / Co-op)
  if (!chest.opened && chest.kind && chest.kind !== 'standard') {
    const badgeMap: Record<string, { bg: string; glyph: string }> = {
      locked: { bg: chest.jammed ? '#dc2626' : '#f59e0b', glyph: chest.jammed ? 'X' : 'L' },
      bloody: { bg: '#dc2626', glyph: 'B' },
      mimic: { bg: '#991b1b', glyph: 'M' },
      fate: { bg: '#9333ea', glyph: '?' },
      trapped: { bg: '#16a34a', glyph: '!' },
      coop: { bg: '#0284c7', glyph: '2' },
    };
    const b = badgeMap[chest.kind];
    if (b) {
      const bx = cx + half * 0.72;
      const by = cy - half * 0.58;
      const br = Math.max(4.5, size * 0.16);
      ctx.fillStyle = b.bg;
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(7, Math.round(br * 1.4))}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.glyph, bx, by + 0.5);
    }
  }
  ctx.restore();
}

export function drawManaStoneCrystal(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number): void {
  const r = Math.max(7, Math.floor(size * 0.36));
  ctx.save();
  ctx.shadowColor = 'rgba(56, 189, 248, 0.85)';
  ctx.shadowBlur = 10;
  const grad = ctx.createLinearGradient(cx - r * 0.6, cy - r, cx + r * 0.6, cy + r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.45, '#bae6fd');
  grad.addColorStop(1, '#0284c7');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.62, cy - r * 0.25);
  ctx.lineTo(cx + r * 0.48, cy + r * 0.65);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.48, cy + r * 0.65);
  ctx.lineTo(cx - r * 0.62, cy - r * 0.25);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.92);
  ctx.lineTo(cx - r * 0.5, cy - r * 0.2);
  ctx.lineTo(cx, cy + r * 0.15);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(56, 189, 248, 0.5)';
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.15);
  ctx.lineTo(cx + r * 0.54, cy - r * 0.2);
  ctx.lineTo(cx + r * 0.4, cy + r * 0.58);
  ctx.lineTo(cx, cy + r * 0.92);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRolePipBadge(
  ctx: CanvasRenderingContext2D,
  role: string | undefined,
  isPlayer: boolean,
  isVisitor: boolean,
  cx: number,
  cy: number,
  r: number,
): void {
  let glyph = '';
  let bg = '#0f172a';
  let border = '#38bdf8';
  const norm = String(role || '').toLowerCase();

  if (isPlayer) {
    glyph = isVisitor ? '★' : '⚔';
    border = isVisitor ? '#c084fc' : '#38bdf8';
  } else if (/blacksmith|smith/.test(norm)) {
    glyph = '⚒';
    border = '#f97316';
  } else if (/alchem/.test(norm)) {
    glyph = '⚗';
    border = '#34d399';
  } else if (/enchant|arcane|scholar/.test(norm)) {
    glyph = '✦';
    border = '#c084fc';
  } else if (/inn/.test(norm)) {
    glyph = '☕';
    border = '#fbbf24';
  } else if (/oracle|shrine/.test(norm)) {
    glyph = '☀';
    border = '#fde047';
  } else {
    return;
  }

  const pr = Math.max(4.5, r * 0.31);
  const px = cx + r * 0.72;
  const py = cy + r * 0.72;
  ctx.save();
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = `bold ${Math.max(6, Math.round(pr * 1.15))}px Segoe UI Symbol, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, px, py + 0.5);
  ctx.restore();
}

export function drawTokenAvatar(
  ctx: CanvasRenderingContext2D,
  tok: Pick<MapToken, 'id' | 'name' | 'type' | 'color' | 'label' | 'hiddenFromPlayers' | 'iconId' | 'npcRole' | 'faction' | 'roundsRemaining'> & { isBoss?: boolean },
  cx: number,
  cy: number,
  r: number,
  selected: boolean,
  characters: Record<string, Character> | undefined,
  onPortraitLoaded?: () => void,
  motion?: Partial<StepMotion> & { isVisitor?: boolean },
): void {
  const ch = tok.type === 'player' ? characters?.[tok.id] : null;
  const img = ch?.portraitUrl ? getPortraitImage(ch.portraitUrl, onPortraitLoaded) : null;
  const isMonster = tok.type === 'monster';
  const isNpc = tok.type === 'npc';
  const isPlayer = tok.type === 'player';
  const isPet = tok.type === 'pet';
  const isFamiliar = tok.type === 'familiar';
  const isEnemyFam = isFamiliar && tok.faction === 'enemy';
  const isVisitor = Boolean(motion?.isVisitor);
  const resolvedIcon: TokenIconId | null = isMonster || isPet || isFamiliar
    ? tok.iconId || inferMonsterIconId(tok.name)
    : isNpc
      ? tok.iconId || inferNpcIconId(tok.name, tok.npcRole)
      : null;
  const boss = isMonster && (tok.isBoss ?? isBossToken(tok.name, tok.iconId));
  const numBadge = isMonster ? extractTokenNumberBadge(tok.name) : null;

  const liftPx = motion?.liftPx ?? 0;
  const tiltRad = motion?.tiltRad ?? 0;
  const scaleX = motion?.scaleX ?? 1;
  const scaleY = motion?.scaleY ?? 1;
  const shadowScale = motion?.shadowScale ?? 1;

  // Grounded elliptical shadow stays on the floor while token hops
  ctx.save();
  if (tok.hiddenFromPlayers) ctx.globalAlpha = 0.45;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.86, r * 0.92 * shadowScale, r * 0.36 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  if (tok.hiddenFromPlayers) ctx.globalAlpha = 0.6;
  ctx.translate(cx, cy - liftPx);
  if (tiltRad !== 0) ctx.rotate(tiltRad);
  if (scaleX !== 1 || scaleY !== 1) ctx.scale(scaleX, scaleY);

  // Selected / Boss / Companion soft outer glow
  if (selected || boss || isPet || isFamiliar) {
    ctx.save();
    ctx.shadowColor = boss
      ? 'rgba(251, 191, 36, 0.8)'
      : isPet
        ? 'rgba(16, 185, 129, 0.72)'
        : isEnemyFam
          ? 'rgba(168, 85, 247, 0.78)'
          : isFamiliar
            ? 'rgba(34, 211, 238, 0.78)'
            : 'rgba(56, 189, 248, 0.75)';
    ctx.shadowBlur = Math.max(8, r * 0.6);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.01)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Ethereal dashed aura ring for summoned Familiars
  if (isFamiliar) {
    ctx.save();
    ctx.strokeStyle = isEnemyFam ? 'rgba(216, 180, 254, 0.82)' : 'rgba(103, 232, 249, 0.85)';
    ctx.lineWidth = Math.max(1.4, r * 0.11);
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, r + 3.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Outer obsidian contrast rim
  ctx.fillStyle = '#050811';
  ctx.beginPath();
  ctx.arc(0, 0, r + 2, 0, Math.PI * 2);
  ctx.fill();

  // 3D Metallic Bevel Rim
  const rimPal = selected || boss
    ? { hi: '#fef08a', mid: '#f59e0b', lo: '#78350f' }
    : isPet
      ? { hi: '#fde68a', mid: '#10b981', lo: '#064e3b' }
      : isEnemyFam
        ? { hi: '#f5d0fe', mid: '#a855f7', lo: '#4c1d95' }
        : isFamiliar
          ? { hi: '#a5f3fc', mid: '#22d3ee', lo: '#164e63' }
          : isMonster
            ? { hi: '#fecaca', mid: '#dc2626', lo: '#450a0a' }
            : isNpc
              ? { hi: '#a7f3d0', mid: '#10b981', lo: '#064e3b' }
              : isVisitor
                ? { hi: '#e9d5ff', mid: '#a855f7', lo: '#4c1d95' }
                : { hi: '#bae6fd', mid: '#38bdf8', lo: '#0c4a6e' };

  const rimGrad = ctx.createLinearGradient(-r, -r, r, r);
  rimGrad.addColorStop(0, rimPal.hi);
  rimGrad.addColorStop(0.5, rimPal.mid);
  rimGrad.addColorStop(1, rimPal.lo);
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r + 1, 0, Math.PI * 2);
  ctx.fill();

  // 4 Cardinal filigree rim studs
  ctx.fillStyle = rimPal.hi;
  const studR = Math.max(1.2, r * 0.09);
  for (const [sx, sy] of [
    [0, -(r - 0.3)],
    [r - 0.3, 0],
    [0, r - 0.3],
    [-(r - 0.3), 0],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, studR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Recessed inner portrait well
  const innerR = Math.max(6, r * 0.82);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.closePath();

  if (img) {
    ctx.clip();
    ctx.drawImage(img, -innerR, -innerR, innerR * 2, innerR * 2);
  } else if (resolvedIcon) {
    const meta = TOKEN_ICON_META[resolvedIcon];
    const grad = ctx.createRadialGradient(-innerR * 0.25, -innerR * 0.25, innerR * 0.1, 0, 0, innerR);
    grad.addColorStop(0, meta?.bg || (isMonster ? '#7f1d1d' : '#065f46'));
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fill();
    drawVectorTokenIcon(ctx, resolvedIcon, 0, 0, innerR);
  } else {
    const fallbackGrad = ctx.createRadialGradient(-innerR * 0.25, -innerR * 0.25, innerR * 0.1, 0, 0, innerR);
    fallbackGrad.addColorStop(0, tok.color || '#38bdf8');
    fallbackGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = fallbackGrad;
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = `bold ${Math.max(8, Math.floor(innerR * 0.72))}px Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tok.label || tok.name.slice(0, 2).toUpperCase(), 0, 0.5);
  }
  ctx.restore();

  // Inner recessed vignette rim
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.72)';
  ctx.lineWidth = Math.max(1.2, r * 0.1);
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // Top-left metallic specular highlight arc
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.93, -2.35, -0.95);
  ctx.stroke();

  if (boss) {
    drawBossCrown(ctx, 0, 0, r);
  }
  if (numBadge) {
    drawNumberPip(ctx, numBadge, 0, 0, r);
  } else if (isFamiliar && tok.roundsRemaining !== undefined) {
    drawNumberPip(ctx, `${tok.roundsRemaining}r`, 0, 0, r);
  } else if (isPet) {
    drawNumberPip(ctx, 'P', 0, 0, r);
  } else if (isPlayer || isNpc) {
    drawRolePipBadge(ctx, tok.npcRole, isPlayer, isVisitor, 0, 0, r);
  }
  ctx.restore();
}

const arenaBackdropCache = new Map<string, CachedPortrait>();

function getBackdropFamilyUrl(biome: string): string {
  switch (biome) {
    case 'forest':
    case 'feywild':
    case 'plains':
    case 'shadowfell':
      return '/assets/arenas/arena-forest.jpg';
    case 'demon_castle':
    case 'nine_hells':
    case 'elemental_fire':
    case 'dragon_lair':
    case 'hell_train':
      return '/assets/arenas/arena-volcanic.jpg';
    case 'frost':
    case 'red_gate':
      return '/assets/arenas/arena-frost.jpg';
    case 'desert':
    case 'murim_peaks':
    case 'jeju_nest':
      return '/assets/arenas/arena-desert.jpg';
    case 'shinsu_sea':
    case 'elemental_water':
    case 'sunken_temple':
    case 'floor_of_death':
    case 'astral_sea':
    case 'sky_citadel':
      return '/assets/arenas/arena-shinsu.jpg';
    default:
      return '/assets/arenas/arena-dungeon.jpg';
  }
}

const terrainSpriteCache = new Map<string, CachedPortrait>();

const TERRAIN_SPRITE_URLS: Record<string, string> = {
  tree: '/assets/terrain/prop-tree.png',
  boulder: '/assets/terrain/prop-boulder.png',
  rock: '/assets/terrain/prop-boulder.png',
  cliff: '/assets/terrain/prop-cliff.png',
  bridge: '/assets/terrain/prop-bridge.png',
  brush: '/assets/terrain/prop-brush.png',
};

export function getTerrainSprite(type: string, onLoaded?: () => void): HTMLImageElement | null {
  const url = TERRAIN_SPRITE_URLS[type];
  if (!url) return null;
  const existing = terrainSpriteCache.get(url);
  if (existing) {
    return existing.loaded ? existing.img : null;
  }
  const img = new Image();
  const record: CachedPortrait = { img, loaded: false };
  terrainSpriteCache.set(url, record);
  img.onload = () => {
    record.loaded = true;
    onLoaded?.();
  };
  img.src = url;
  return null;
}

function drawRotatedSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cx: number,
  cy: number,
  w: number,
  h: number,
  angleRad = 0,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  if (angleRad !== 0) ctx.rotate(angleRad);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
}

function seededRot(x: number, y: number): number {
  const idx = ((x * 73 + y * 37) % 4 + 4) % 4;
  return idx * (Math.PI / 2);
}

export function getArenaBackdropImage(biome: string, onLoaded?: () => void): HTMLImageElement | null {
  const url = getBackdropFamilyUrl(biome);
  const existing = arenaBackdropCache.get(url);
  if (existing) {
    return existing.loaded ? existing.img : null;
  }
  const img = new Image();
  const record: CachedPortrait = { img, loaded: false };
  arenaBackdropCache.set(url, record);
  img.onload = () => {
    record.loaded = true;
    onLoaded?.();
  };
  img.src = url;
  return null;
}

export function drawArenaBackground(
  ctx: CanvasRenderingContext2D,
  biome: string,
  axisPad: number,
  cols: number,
  rows: number,
  cellPx: number,
  w: number,
  h: number,
  onBackdropLoaded?: () => void,
): void {
  const palettes: Record<string, { bg: string; alt: string; glaze: string; grid: string; axis: string }> = {
    obsidian: { bg: '#070b14', alt: 'rgba(56, 189, 248, 0.04)', glaze: 'rgba(7, 11, 20, 0.24)', grid: 'rgba(148, 163, 184, 0.14)', axis: '#64748b' },
    forest: { bg: '#102116', alt: 'rgba(74, 222, 128, 0.05)', glaze: 'rgba(10, 28, 16, 0.22)', grid: 'rgba(167, 243, 208, 0.12)', axis: '#86efac' },
    feywild: { bg: '#131b26', alt: 'rgba(45, 212, 191, 0.06)', glaze: 'rgba(19, 44, 52, 0.26)', grid: 'rgba(94, 234, 212, 0.14)', axis: '#5eead4' },
    plains: { bg: '#1e2b15', alt: 'rgba(163, 230, 53, 0.05)', glaze: 'rgba(30, 43, 21, 0.2)', grid: 'rgba(217, 249, 157, 0.12)', axis: '#bef264' },
    murim_peaks: { bg: '#132024', alt: 'rgba(148, 163, 184, 0.06)', glaze: 'rgba(15, 23, 42, 0.26)', grid: 'rgba(203, 213, 225, 0.13)', axis: '#cbd5e1' },
    desert: { bg: '#2b1e10', alt: 'rgba(251, 191, 36, 0.06)', glaze: 'rgba(43, 30, 16, 0.18)', grid: 'rgba(253, 230, 138, 0.13)', axis: '#fcd34d' },
    frost: { bg: '#0c1d2e', alt: 'rgba(186, 230, 253, 0.06)', glaze: 'rgba(12, 29, 46, 0.2)', grid: 'rgba(186, 230, 253, 0.15)', axis: '#bae6fd' },
    red_gate: { bg: '#1b1322', alt: 'rgba(248, 113, 113, 0.06)', glaze: 'rgba(69, 10, 26, 0.34)', grid: 'rgba(252, 165, 165, 0.15)', axis: '#fca5a5' },
    shinsu_sea: { bg: '#071b2b', alt: 'rgba(56, 189, 248, 0.06)', glaze: 'rgba(7, 27, 43, 0.2)', grid: 'rgba(125, 211, 252, 0.15)', axis: '#7dd3fc' },
    elemental_water: { bg: '#071b2b', alt: 'rgba(56, 189, 248, 0.06)', glaze: 'rgba(7, 27, 43, 0.22)', grid: 'rgba(125, 211, 252, 0.15)', axis: '#7dd3fc' },
    sunken_temple: { bg: '#091f24', alt: 'rgba(45, 212, 191, 0.05)', glaze: 'rgba(9, 31, 36, 0.24)', grid: 'rgba(94, 234, 212, 0.14)', axis: '#5eead4' },
    demon_castle: { bg: '#1f0b10', alt: 'rgba(239, 68, 68, 0.06)', glaze: 'rgba(31, 11, 16, 0.22)', grid: 'rgba(252, 165, 165, 0.13)', axis: '#fca5a5' },
    nine_hells: { bg: '#220a0a', alt: 'rgba(249, 115, 22, 0.06)', glaze: 'rgba(34, 10, 10, 0.24)', grid: 'rgba(253, 186, 116, 0.14)', axis: '#fdba74' },
    elemental_fire: { bg: '#261009', alt: 'rgba(251, 146, 60, 0.06)', glaze: 'rgba(38, 16, 9, 0.22)', grid: 'rgba(253, 186, 116, 0.14)', axis: '#fdba74' },
    dragon_lair: { bg: '#1c1012', alt: 'rgba(245, 158, 11, 0.06)', glaze: 'rgba(28, 16, 18, 0.24)', grid: 'rgba(252, 211, 77, 0.13)', axis: '#fcd34d' },
    double_dungeon: { bg: '#0d1322', alt: 'rgba(99, 102, 241, 0.05)', glaze: 'rgba(13, 19, 34, 0.24)', grid: 'rgba(165, 180, 252, 0.14)', axis: '#a5b4fc' },
    arcane_library: { bg: '#141126', alt: 'rgba(168, 85, 247, 0.05)', glaze: 'rgba(24, 15, 48, 0.3)', grid: 'rgba(216, 180, 254, 0.14)', axis: '#d8b4fe' },
    underworld: { bg: '#140e1c', alt: 'rgba(168, 85, 247, 0.05)', glaze: 'rgba(20, 14, 28, 0.3)', grid: 'rgba(196, 181, 253, 0.13)', axis: '#c4b5fd' },
    underdark: { bg: '#110d1f', alt: 'rgba(192, 132, 252, 0.06)', glaze: 'rgba(22, 10, 42, 0.34)', grid: 'rgba(192, 132, 252, 0.14)', axis: '#d8b4fe' },
    shadowfell: { bg: '#11131a', alt: 'rgba(148, 163, 184, 0.05)', glaze: 'rgba(15, 23, 42, 0.42)', grid: 'rgba(148, 163, 184, 0.14)', axis: '#94a3b8' },
    necropolis: { bg: '#121518', alt: 'rgba(74, 222, 128, 0.04)', glaze: 'rgba(16, 28, 22, 0.34)', grid: 'rgba(167, 243, 208, 0.12)', axis: '#a7f3d0' },
    shadow_monarch: { bg: '#090916', alt: 'rgba(139, 92, 246, 0.07)', glaze: 'rgba(18, 8, 42, 0.4)', grid: 'rgba(167, 139, 250, 0.16)', axis: '#c4b5fd' },
    astral_sea: { bg: '#090d1f', alt: 'rgba(125, 211, 252, 0.06)', glaze: 'rgba(15, 18, 48, 0.34)', grid: 'rgba(186, 230, 253, 0.14)', axis: '#bae6fd' },
    sky_citadel: { bg: '#0f1b2e', alt: 'rgba(224, 242, 254, 0.05)', glaze: 'rgba(15, 27, 46, 0.25)', grid: 'rgba(186, 230, 253, 0.14)', axis: '#e0f2fe' },
  };
  const pal = palettes[biome] || palettes.obsidian;
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  const mapW = cols * cellPx;
  const mapH = rows * cellPx;
  const backdrop = getArenaBackdropImage(biome, onBackdropLoaded);

  if (backdrop) {
    ctx.save();
    ctx.drawImage(backdrop, axisPad, axisPad, mapW, mapH);
    // Subtle biome harmonizing glaze so tokens remain high-contrast
    ctx.fillStyle = pal.glaze;
    ctx.fillRect(axisPad, axisPad, mapW, mapH);
    ctx.restore();
  } else {
    // Rich organic fallback blotches while painted texture loads
    ctx.fillStyle = pal.alt;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if ((x * 13 + y * 29) % 7 === 0) {
          ctx.beginPath();
          ctx.arc(axisPad + (x + 0.5) * cellPx, axisPad + (y + 0.5) * cellPx, cellPx * 0.72, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // Soft radial edge vignette framing the battleground
  ctx.save();
  const vig = ctx.createRadialGradient(
    axisPad + mapW * 0.5,
    axisPad + mapH * 0.5,
    Math.min(mapW, mapH) * 0.28,
    axisPad + mapW * 0.5,
    axisPad + mapH * 0.5,
    Math.max(mapW, mapH) * 0.76,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(2, 6, 23, 0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(axisPad, axisPad, mapW, mapH);
  ctx.restore();

  if (axisPad > 0) {
    ctx.fillStyle = pal.axis;
    ctx.font = `bold ${cellPx >= 36 ? 10 : 9}px Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    for (let x = 0; x < cols; x++) ctx.fillText(String(x + 1), axisPad + x * cellPx + cellPx / 2, axisPad - 8);
    for (let y = 0; y < rows; y++) ctx.fillText(String(y + 1), Math.floor(axisPad / 2), axisPad + y * cellPx + cellPx / 2 + 3);
  }

  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  for (let x = 0; x <= cols; x++) {
    ctx.beginPath();
    ctx.moveTo(axisPad + x * cellPx, axisPad);
    ctx.lineTo(axisPad + x * cellPx, h);
    ctx.stroke();
  }
  for (let y = 0; y <= rows; y++) {
    ctx.beginPath();
    ctx.moveTo(axisPad, axisPad + y * cellPx);
    ctx.lineTo(w, axisPad + y * cellPx);
    ctx.stroke();
  }
}

export function drawTerrainTile(
  ctx: CanvasRenderingContext2D,
  tile: ArenaTerrainTile,
  cx: number,
  cy: number,
  cellPx: number,
  biome: string,
): void {
  const half = cellPx / 2;
  const x0 = cx - half;
  const y0 = cy - half;
  if (tile.type === 'water') {
    ctx.fillStyle = biome === 'shinsu_sea' ? '#0284c7' : '#0369a1';
    ctx.fillRect(x0 + 1, y0 + 1, cellPx - 2, cellPx - 2);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(1, cellPx * 0.06);
    ctx.beginPath();
    ctx.moveTo(x0 + cellPx * 0.2, cy - cellPx * 0.14);
    ctx.quadraticCurveTo(cx, cy - cellPx * 0.24, x0 + cellPx * 0.8, cy - cellPx * 0.14);
    ctx.moveTo(x0 + cellPx * 0.22, cy + cellPx * 0.16);
    ctx.quadraticCurveTo(cx, cy + cellPx * 0.06, x0 + cellPx * 0.78, cy + cellPx * 0.16);
    ctx.stroke();
  } else if (tile.type === 'lava') {
    ctx.fillStyle = '#7c2d12';
    ctx.fillRect(x0 + 1, y0 + 1, cellPx - 2, cellPx - 2);
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.roundRect(x0 + cellPx * 0.12, y0 + cellPx * 0.14, cellPx * 0.76, cellPx * 0.72, 4);
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(1.2, cellPx * 0.06);
    ctx.beginPath();
    ctx.moveTo(x0 + cellPx * 0.22, cy - cellPx * 0.12);
    ctx.lineTo(cx, cy + cellPx * 0.05);
    ctx.lineTo(x0 + cellPx * 0.78, cy - cellPx * 0.1);
    ctx.stroke();
  } else if (tile.type === 'ice') {
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.moveTo(cx, cy - cellPx * 0.4);
    ctx.lineTo(cx + cellPx * 0.3, cy + cellPx * 0.08);
    ctx.lineTo(cx + cellPx * 0.18, cy + cellPx * 0.34);
    ctx.lineTo(cx - cellPx * 0.22, cy + cellPx * 0.34);
    ctx.lineTo(cx - cellPx * 0.32, cy + cellPx * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - cellPx * 0.34);
    ctx.lineTo(cx - cellPx * 0.14, cy + cellPx * 0.05);
    ctx.lineTo(cx, cy + cellPx * 0.2);
    ctx.closePath();
    ctx.fill();
  } else if (tile.type === 'crystal') {
    ctx.save();
    ctx.shadowColor = biome === 'shadow_monarch' ? 'rgba(167, 139, 250, 0.75)' : 'rgba(56, 189, 248, 0.75)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = biome === 'shadow_monarch' || biome === 'underdark' ? '#8b5cf6' : '#06b6d4';
    ctx.beginPath();
    ctx.moveTo(cx, cy - cellPx * 0.38);
    ctx.lineTo(cx + cellPx * 0.26, cy - cellPx * 0.05);
    ctx.lineTo(cx + cellPx * 0.18, cy + cellPx * 0.32);
    ctx.lineTo(cx - cellPx * 0.18, cy + cellPx * 0.32);
    ctx.lineTo(cx - cellPx * 0.26, cy - cellPx * 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  } else if (tile.type === 'pillar') {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(cx + 2, cy + cellPx * 0.28, cellPx * 0.32, cellPx * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.3;
    ctx.fillRect(cx - cellPx * 0.22, cy - cellPx * 0.26, cellPx * 0.44, cellPx * 0.54);
    ctx.strokeRect(cx - cellPx * 0.22, cy - cellPx * 0.26, cellPx * 0.44, cellPx * 0.54);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(cx - cellPx * 0.28, cy - cellPx * 0.32, cellPx * 0.56, cellPx * 0.11);
    ctx.fillRect(cx - cellPx * 0.28, cy + cellPx * 0.22, cellPx * 0.56, cellPx * 0.11);
  } else if (tile.type === 'boulder') {
    // Impassable footprint + grounded shadow
    ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx + 1, cy + cellPx * 0.28, cellPx * 0.4, cellPx * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    const baseCol = biome === 'desert' ? '#9a3412' : biome === 'frost' || biome === 'red_gate' ? '#475569' : '#3f3f46';
    const hiCol = biome === 'desert' ? '#d97706' : biome === 'frost' || biome === 'red_gate' ? '#94a3b8' : '#71717a';
    const edgeCol = biome === 'desert' ? '#fbbf24' : '#a1a1aa';
    ctx.fillStyle = baseCol;
    ctx.beginPath();
    ctx.moveTo(cx - cellPx * 0.36, cy + cellPx * 0.18);
    ctx.lineTo(cx - cellPx * 0.3, cy - cellPx * 0.22);
    ctx.lineTo(cx - cellPx * 0.02, cy - cellPx * 0.36);
    ctx.lineTo(cx + cellPx * 0.3, cy - cellPx * 0.18);
    ctx.lineTo(cx + cellPx * 0.36, cy + cellPx * 0.16);
    ctx.lineTo(cx + cellPx * 0.08, cy + cellPx * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = edgeCol;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // Lit upper rock facet
    ctx.fillStyle = hiCol;
    ctx.beginPath();
    ctx.moveTo(cx - cellPx * 0.24, cy - cellPx * 0.16);
    ctx.lineTo(cx - cellPx * 0.02, cy - cellPx * 0.31);
    ctx.lineTo(cx + cellPx * 0.22, cy - cellPx * 0.14);
    ctx.lineTo(cx + cellPx * 0.02, cy + cellPx * 0.02);
    ctx.closePath();
    ctx.fill();
    if (biome === 'forest' || biome === 'feywild') {
      ctx.fillStyle = 'rgba(34, 197, 94, 0.42)';
      ctx.beginPath();
      ctx.ellipse(cx - cellPx * 0.12, cy - cellPx * 0.08, cellPx * 0.14, cellPx * 0.08, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (tile.type === 'rock') {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx + 1, cy + cellPx * 0.26, cellPx * 0.34, cellPx * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = biome === 'desert' ? '#92400e' : '#334155';
    ctx.beginPath();
    ctx.moveTo(cx - cellPx * 0.32, cy + cellPx * 0.24);
    ctx.lineTo(cx - cellPx * 0.36, cy - cellPx * 0.06);
    ctx.lineTo(cx - cellPx * 0.06, cy - cellPx * 0.32);
    ctx.lineTo(cx + cellPx * 0.3, cy - cellPx * 0.18);
    ctx.lineTo(cx + cellPx * 0.34, cy + cellPx * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = biome === 'desert' ? '#f59e0b' : '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath();
    ctx.moveTo(cx - cellPx * 0.22, cy - cellPx * 0.06);
    ctx.lineTo(cx - cellPx * 0.06, cy - cellPx * 0.26);
    ctx.lineTo(cx + cellPx * 0.16, cy - cellPx * 0.12);
    ctx.closePath();
    ctx.fill();
  } else if (tile.type === 'tree') {
    // Leaf-litter contact shadow
    ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx + 1, cy + cellPx * 0.22, cellPx * 0.38, cellPx * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    // Gnarled trunk
    ctx.fillStyle = '#5c2d0c';
    ctx.fillRect(cx - cellPx * 0.09, cy + cellPx * 0.06, cellPx * 0.18, cellPx * 0.24);

    const darkLeaf = biome === 'red_gate' || biome === 'frost' ? '#0f766e' : biome === 'shadowfell' ? '#1e293b' : biome === 'desert' ? '#4d7c0f' : '#14532d';
    const midLeaf = biome === 'red_gate' || biome === 'frost' ? '#0284c7' : biome === 'feywild' ? '#0d9488' : biome === 'shadowfell' ? '#475569' : biome === 'desert' ? '#65a30d' : '#15803d';
    const hiLeaf = biome === 'red_gate' || biome === 'frost' ? '#bae6fd' : biome === 'feywild' ? '#2dd4bf' : biome === 'shadowfell' ? '#94a3b8' : biome === 'desert' ? '#a3e635' : '#4ade80';

    const tufts = [
      { ox: -0.18, oy: -0.02, r: 0.22, col: darkLeaf },
      { ox: 0.18, oy: -0.01, r: 0.22, col: darkLeaf },
      { ox: 0, oy: -0.16, r: 0.25, col: midLeaf },
      { ox: -0.09, oy: 0.08, r: 0.2, col: midLeaf },
      { ox: 0.1, oy: 0.08, r: 0.19, col: midLeaf },
      { ox: -0.04, oy: -0.13, r: 0.14, col: hiLeaf },
    ];
    for (const tf of tufts) {
      ctx.fillStyle = tf.col;
      ctx.beginPath();
      ctx.arc(cx + cellPx * tf.ox, cy + cellPx * tf.oy, cellPx * tf.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy - cellPx * 0.06, cellPx * 0.27, Math.PI * 1.1, Math.PI * 1.85);
    ctx.stroke();
  }
}

function drawMultiTileTerrainFeature(
  ctx: CanvasRenderingContext2D,
  tile: ArenaTerrainTile,
  axisPad: number,
  cellPx: number,
  biome: string,
): void {
  const w = Math.max(1, Number(tile.w || 1));
  const h = Math.max(1, Number(tile.h || 1));
  const x0 = axisPad + tile.x * cellPx;
  const y0 = axisPad + tile.y * cellPx;
  const fw = w * cellPx;
  const fh = h * cellPx;
  const cx = x0 + fw / 2;
  const cy = y0 + fh / 2;

  ctx.save();
  if (tile.type === 'tree') {
    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx + fw * 0.04, cy + fh * 0.18, fw * 0.44, fh * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Gnarled trunk & roots
    ctx.fillStyle = '#5c2d0c';
    ctx.fillRect(cx - fw * 0.1, cy + fh * 0.04, fw * 0.2, fh * 0.34);

    // Multi-lobed Great Tree canopy
    const darkLeaf = biome === 'red_gate' || biome === 'frost' ? '#0f766e' : biome === 'shadowfell' ? '#334155' : biome === 'desert' ? '#4d7c0f' : '#14532d';
    const midLeaf = biome === 'red_gate' || biome === 'frost' ? '#0284c7' : biome === 'feywild' ? '#0d9488' : biome === 'shadowfell' ? '#475569' : '#15803d';
    const hiLeaf = biome === 'red_gate' || biome === 'frost' ? '#bae6fd' : biome === 'feywild' ? '#2dd4bf' : biome === 'shadowfell' ? '#94a3b8' : '#22c55e';

    const lobes = [
      { ox: -0.2, oy: -0.05, r: 0.26, col: darkLeaf },
      { ox: 0.2, oy: -0.04, r: 0.26, col: darkLeaf },
      { ox: 0, oy: -0.18, r: 0.29, col: midLeaf },
      { ox: -0.1, oy: 0.08, r: 0.24, col: midLeaf },
      { ox: 0.12, oy: 0.08, r: 0.23, col: midLeaf },
      { ox: -0.04, oy: -0.14, r: 0.18, col: hiLeaf },
    ];
    const minDim = Math.min(fw, fh);
    for (const l of lobes) {
      ctx.fillStyle = l.col;
      ctx.beginPath();
      ctx.arc(cx + fw * l.ox, cy + fh * l.oy, minDim * l.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy - fh * 0.08, minDim * 0.34, Math.PI * 1.05, Math.PI * 1.85);
    ctx.stroke();
  } else if (tile.type === 'boulder') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(cx + fw * 0.03, cy + fh * 0.22, fw * 0.45, fh * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();

    const baseCol = biome === 'desert' ? '#92400e' : biome === 'frost' || biome === 'red_gate' ? '#475569' : biome === 'demon_castle' || biome === 'dragon_lair' ? '#3f3f46' : '#52525b';
    const edgeCol = biome === 'desert' ? '#f59e0b' : biome === 'demon_castle' ? '#f97316' : '#a1a1aa';

    ctx.fillStyle = baseCol;
    ctx.strokeStyle = edgeCol;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x0 + fw * 0.08, y0 + fh * 0.72);
    ctx.lineTo(x0 + fw * 0.14, y0 + fh * 0.28);
    ctx.lineTo(x0 + fw * 0.38, y0 + fh * 0.12);
    ctx.lineTo(x0 + fw * 0.68, y0 + fh * 0.16);
    ctx.lineTo(x0 + fw * 0.9, y0 + fh * 0.38);
    ctx.lineTo(x0 + fw * 0.86, y0 + fh * 0.8);
    ctx.lineTo(x0 + fw * 0.45, y0 + fh * 0.88);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ridge fracture & moss/frost accent
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0 + fw * 0.38, y0 + fh * 0.14);
    ctx.lineTo(x0 + fw * 0.48, y0 + fh * 0.52);
    ctx.lineTo(x0 + fw * 0.24, y0 + fh * 0.72);
    ctx.moveTo(x0 + fw * 0.48, y0 + fh * 0.52);
    ctx.lineTo(x0 + fw * 0.78, y0 + fh * 0.62);
    ctx.stroke();
    if (biome === 'forest' || biome === 'feywild') {
      ctx.fillStyle = 'rgba(34, 197, 94, 0.32)';
      ctx.beginPath();
      ctx.ellipse(x0 + fw * 0.32, y0 + fh * 0.34, fw * 0.14, fh * 0.12, -0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (tile.type === 'pillar') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillRect(x0 + fw * 0.14, y0 + fh * 0.16, fw * 0.78, fh * 0.78);

    // Stepped temple plinth
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = biome === 'double_dungeon' ? '#60a5fa' : biome === 'demon_castle' ? '#f59e0b' : '#94a3b8';
    ctx.lineWidth = 1.8;
    ctx.fillRect(x0 + fw * 0.1, y0 + fh * 0.1, fw * 0.8, fh * 0.8);
    ctx.strokeRect(x0 + fw * 0.1, y0 + fh * 0.1, fw * 0.8, fh * 0.8);

    // Inner column / statue pedestal
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x0 + fw * 0.22, y0 + fh * 0.22, fw * 0.56, fh * 0.56);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(x0 + fw * 0.22, y0 + fh * 0.22, fw * 0.56, fh * 0.56);

    // Glowing rune core
    ctx.fillStyle = biome === 'demon_castle' ? 'rgba(249, 115, 22, 0.55)' : 'rgba(56, 189, 248, 0.45)';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(fw, fh) * 0.14, 0, Math.PI * 2);
    ctx.fill();
  } else if (tile.type === 'crystal') {
    ctx.shadowColor = biome === 'shadow_monarch' ? 'rgba(167, 139, 250, 0.8)' : 'rgba(56, 189, 248, 0.8)';
    ctx.shadowBlur = 10;
    const col = biome === 'shadow_monarch' || biome === 'underdark' ? '#7c3aed' : '#0284c7';
    const shards = [
      { ox: -0.18, oy: 0.08, s: 0.55 },
      { ox: 0.18, oy: 0.1, s: 0.52 },
      { ox: 0, oy: -0.06, s: 0.78 },
    ];
    const minDim = Math.min(fw, fh);
    for (const sh of shards) {
      const sx = cx + fw * sh.ox;
      const sy = cy + fh * sh.oy;
      const r = minDim * 0.34 * sh.s;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r * 0.58, sy - r * 0.12);
      ctx.lineTo(sx + r * 0.42, sy + r * 0.72);
      ctx.lineTo(sx - r * 0.42, sy + r * 0.72);
      ctx.lineTo(sx - r * 0.58, sy - r * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  } else if (tile.type === 'ice') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + fh * 0.24, fw * 0.44, fh * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0 + fw * 0.08, y0 + fh * 0.78);
    ctx.lineTo(x0 + fw * 0.24, y0 + fh * 0.22);
    ctx.lineTo(x0 + fw * 0.46, y0 + fh * 0.42);
    ctx.lineTo(x0 + fw * 0.64, y0 + fh * 0.14);
    ctx.lineTo(x0 + fw * 0.9, y0 + fh * 0.68);
    ctx.lineTo(x0 + fw * 0.74, y0 + fh * 0.84);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    drawTerrainTile(ctx, tile, cx, cy, Math.min(fw, fh), biome);
  }
  ctx.restore();
}

function drawFluidRibbonPass(
  ctx: CanvasRenderingContext2D,
  tiles: ArenaTerrainTile[],
  tileSet: Set<string>,
  axisPad: number,
  cellPx: number,
  strokeStyle: string,
  lineWidth: number,
): void {
  if (tiles.length === 0) return;
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.fillStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = lineWidth / 2;

  ctx.beginPath();
  for (const t of tiles) {
    const cx = axisPad + t.x * cellPx + cellPx / 2;
    const cy = axisPad + t.y * cellPx + cellPx / 2;
    const neighbors: Array<[number, number]> = [
      [1, 0],
      [0, 1],
      [1, 1],
      [-1, 1],
    ];
    let hasEdge = false;
    for (const [dx, dy] of neighbors) {
      if (tileSet.has(`${t.x + dx},${t.y + dy}`)) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dx * cellPx, cy + dy * cellPx);
        hasEdge = true;
      }
    }
    if (!hasEdge) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 0.01, cy);
    }
  }
  ctx.stroke();

  // Ensure isolated cells or endpoints remain full rounded circles
  for (const t of tiles) {
    const cx = axisPad + t.x * cellPx + cellPx / 2;
    const cy = axisPad + t.y * cellPx + cellPx / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawArenaTerrainLayer(
  ctx: CanvasRenderingContext2D,
  terrain: ArenaTerrainTile[],
  axisPad: number,
  cellPx: number,
  biome: string,
  maxCols = 100,
  maxRows = 100,
  onSpriteLoaded?: () => void,
): void {
  const visible = (terrain || []).filter((t) => t.x >= 0 && t.y >= 0 && t.x < maxCols && t.y < maxRows);
  const waterTiles: ArenaTerrainTile[] = [];
  const lavaTiles: ArenaTerrainTile[] = [];
  const waterSet = new Set<string>();
  const lavaSet = new Set<string>();
  for (const t of visible) {
    if (t.type === 'water') {
      waterTiles.push(t);
      waterSet.add(`${t.x},${t.y}`);
    } else if (t.type === 'lava') {
      lavaTiles.push(t);
      lavaSet.add(`${t.x},${t.y}`);
    }
  }

  // Pass 0: Difficult & Special Ground Terrains
  const brushSprite = getTerrainSprite('brush', onSpriteLoaded);
  for (const t of visible) {
    const x0 = axisPad + t.x * cellPx;
    const y0 = axisPad + t.y * cellPx;
    const cx = x0 + cellPx / 2;
    const cy = y0 + cellPx / 2;

    if (t.type === 'brush') {
      if (brushSprite) {
        drawRotatedSprite(ctx, brushSprite, cx, cy, cellPx * 1.16, cellPx * 1.16, seededRot(t.x, t.y), 0.9);
      } else {
        ctx.save();
        ctx.fillStyle = biome === 'desert' ? 'rgba(146, 64, 14, 0.28)' : 'rgba(20, 83, 45, 0.34)';
        ctx.beginPath();
        ctx.roundRect(x0 + 2, y0 + 2, cellPx - 4, cellPx - 4, Math.max(4, cellPx * 0.18));
        ctx.fill();
        ctx.restore();
      }
    } else if (t.type === 'high_ground') {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
      ctx.beginPath();
      ctx.roundRect(x0 + 3, y0 + 5, cellPx - 4, cellPx - 3, 5);
      ctx.fill();
      ctx.fillStyle = biome === 'frost' || biome === 'red_gate' ? 'rgba(100, 116, 139, 0.86)' : biome === 'desert' ? 'rgba(180, 83, 9, 0.85)' : 'rgba(120, 96, 68, 0.85)';
      ctx.beginPath();
      ctx.roundRect(x0 + 2, y0 + 2, cellPx - 4, cellPx - 5, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Upward elevation chevron
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - cellPx * 0.18, cy + cellPx * 0.08);
      ctx.lineTo(cx, cy - cellPx * 0.12);
      ctx.lineTo(cx + cellPx * 0.18, cy + cellPx * 0.08);
      ctx.stroke();
      ctx.restore();
    } else if (t.type === 'mud') {
      ctx.save();
      ctx.fillStyle = 'rgba(69, 39, 18, 0.82)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, cellPx * 0.44, cellPx * 0.36, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(92, 56, 28, 0.65)';
      ctx.beginPath();
      ctx.ellipse(cx - cellPx * 0.06, cy - cellPx * 0.05, cellPx * 0.25, cellPx * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (t.type === 'web') {
      ctx.save();
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.68)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * cellPx * 0.42, cy + Math.sin(ang) * cellPx * 0.42);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (t.type === 'wind_gust') {
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.82)';
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const rad = cellPx * (0.18 + rIdx * 0.14);
        ctx.beginPath();
        ctx.arc(cx, cy, rad, rIdx * 1.4, rIdx * 1.4 + Math.PI * 1.25);
        ctx.stroke();
      }
      ctx.restore();
    } else if (t.type === 'thorns') {
      ctx.save();
      ctx.fillStyle = 'rgba(69, 10, 10, 0.32)';
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7f1d1d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x0 + 4, y0 + cellPx * 0.72);
      ctx.quadraticCurveTo(cx, y0 + cellPx * 0.22, x0 + cellPx - 4, y0 + cellPx * 0.68);
      ctx.moveTo(x0 + 5, y0 + cellPx * 0.34);
      ctx.quadraticCurveTo(cx, y0 + cellPx * 0.82, x0 + cellPx - 5, y0 + cellPx * 0.32);
      ctx.stroke();
      ctx.fillStyle = '#fca5a5';
      for (const ox of [-0.2, 0, 0.2]) {
        ctx.beginPath();
        ctx.arc(cx + cellPx * ox, cy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (t.type === 'poison_mist') {
      ctx.save();
      const grad = ctx.createRadialGradient(cx, cy, cellPx * 0.08, cx, cy, cellPx * 0.48);
      grad.addColorStop(0, 'rgba(74, 222, 128, 0.56)');
      grad.addColorStop(0.65, 'rgba(22, 163, 74, 0.32)');
      grad.addColorStop(1, 'rgba(22, 163, 74, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(187, 247, 208, 0.68)';
      ctx.beginPath();
      ctx.arc(cx - cellPx * 0.14, cy - cellPx * 0.1, 2, 0, Math.PI * 2);
      ctx.arc(cx + cellPx * 0.16, cy + cellPx * 0.08, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (t.type === 'spike_trap') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1;
      ctx.fillRect(x0 + cellPx * 0.16, y0 + cellPx * 0.16, cellPx * 0.68, cellPx * 0.68);
      ctx.strokeRect(x0 + cellPx * 0.16, y0 + cellPx * 0.16, cellPx * 0.68, cellPx * 0.68);
      ctx.fillStyle = '#e2e8f0';
      for (const sx of [-0.16, 0.16]) {
        for (const sy of [-0.16, 0.16]) {
          const px = cx + cellPx * sx;
          const py = cy + cellPx * sy;
          ctx.beginPath();
          ctx.moveTo(px, py - cellPx * 0.1);
          ctx.lineTo(px + cellPx * 0.07, py + cellPx * 0.08);
          ctx.lineTo(px - cellPx * 0.07, py + cellPx * 0.08);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    } else if (t.type === 'mana_rune') {
      ctx.save();
      ctx.shadowColor = 'rgba(168, 85, 247, 0.8)';
      ctx.shadowBlur = 8;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - cellPx * 0.3);
      ctx.lineTo(cx + cellPx * 0.26, cy + cellPx * 0.16);
      ctx.lineTo(cx - cellPx * 0.26, cy + cellPx * 0.16);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    } else if (t.type === 'sanctuary') {
      ctx.save();
      const grad = ctx.createRadialGradient(cx, cy, cellPx * 0.06, cx, cy, cellPx * 0.45);
      grad.addColorStop(0, 'rgba(253, 224, 71, 0.55)');
      grad.addColorStop(0.6, 'rgba(52, 211, 153, 0.32)');
      grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (t.type === 'shadow_veil') {
      ctx.save();
      const grad = ctx.createRadialGradient(cx, cy, cellPx * 0.06, cx, cy, cellPx * 0.48);
      grad.addColorStop(0, 'rgba(30, 27, 75, 0.82)');
      grad.addColorStop(0.7, 'rgba(76, 29, 149, 0.45)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.52)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.3, 0.3, Math.PI * 1.4);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Pass 1A & 1B: Smooth Curved Organic Water & Lava Ribbons
  if (waterTiles.length > 0) {
    drawFluidRibbonPass(ctx, waterTiles, waterSet, axisPad, cellPx, 'rgba(54, 42, 28, 0.56)', cellPx * 1.16);
    drawFluidRibbonPass(ctx, waterTiles, waterSet, axisPad, cellPx, 'rgba(12, 74, 110, 0.78)', cellPx * 0.96);
    drawFluidRibbonPass(ctx, waterTiles, waterSet, axisPad, cellPx, 'rgba(2, 132, 199, 0.42)', cellPx * 0.64);

    // Subtle water sheen curves
    ctx.save();
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.32)';
    ctx.lineWidth = Math.max(1, cellPx * 0.045);
    ctx.lineCap = 'round';
    for (const t of waterTiles) {
      if ((t.x + t.y) % 2 !== 0) continue;
      const x0 = axisPad + t.x * cellPx;
      const y0 = axisPad + t.y * cellPx;
      ctx.beginPath();
      ctx.moveTo(x0 + cellPx * 0.22, y0 + cellPx * 0.48);
      ctx.quadraticCurveTo(x0 + cellPx * 0.5, y0 + cellPx * 0.38, x0 + cellPx * 0.78, y0 + cellPx * 0.52);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (lavaTiles.length > 0) {
    drawFluidRibbonPass(ctx, lavaTiles, lavaSet, axisPad, cellPx, 'rgba(18, 12, 12, 0.78)', cellPx * 1.18);
    drawFluidRibbonPass(ctx, lavaTiles, lavaSet, axisPad, cellPx, 'rgba(153, 27, 27, 0.88)', cellPx * 0.96);
    drawFluidRibbonPass(ctx, lavaTiles, lavaSet, axisPad, cellPx, 'rgba(249, 115, 22, 0.72)', cellPx * 0.6);

    ctx.save();
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.68)';
    ctx.lineWidth = Math.max(1, cellPx * 0.05);
    ctx.lineCap = 'round';
    for (const t of lavaTiles) {
      if ((t.x + t.y) % 2 !== 0) continue;
      const x0 = axisPad + t.x * cellPx;
      const y0 = axisPad + t.y * cellPx;
      ctx.beginPath();
      ctx.moveTo(x0 + cellPx * 0.24, y0 + cellPx * 0.5);
      ctx.quadraticCurveTo(x0 + cellPx * 0.52, y0 + cellPx * 0.38, x0 + cellPx * 0.78, y0 + cellPx * 0.54);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Pass 1C: Walkable Bridges ('bridge') spanning rivers & lava
  const bridgeSprite = getTerrainSprite('bridge', onSpriteLoaded);
  for (const t of visible) {
    if (t.type !== 'bridge') continue;
    const x0 = axisPad + t.x * cellPx;
    const y0 = axisPad + t.y * cellPx;
    const cx = x0 + cellPx / 2;
    const cy = y0 + cellPx / 2;
    const fluidLR = waterSet.has(`${t.x - 1},${t.y}`) || waterSet.has(`${t.x + 1},${t.y}`) || lavaSet.has(`${t.x - 1},${t.y}`) || lavaSet.has(`${t.x + 1},${t.y}`);
    const fluidTB = waterSet.has(`${t.x},${t.y - 1}`) || waterSet.has(`${t.x},${t.y + 1}`) || lavaSet.has(`${t.x},${t.y - 1}`) || lavaSet.has(`${t.x},${t.y + 1}`);
    const verticalCrossing = fluidLR || !fluidTB;

    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
    ctx.fillRect(x0 + 2, y0 + 3, cellPx - 2, cellPx - 2);
    ctx.restore();

    if (bridgeSprite) {
      drawRotatedSprite(ctx, bridgeSprite, cx, cy, cellPx * 1.14, cellPx * 1.14, verticalCrossing ? 0 : Math.PI / 2, 1);
      continue;
    }
    ctx.save();
    ctx.fillStyle = '#78350f';
    ctx.fillRect(x0 + 1, y0 + 1, cellPx - 2, cellPx - 2);
    ctx.restore();
  }

  // Pass 2: Connected Craggy Cliff Walls ('cliff')
  const cliffSprite = getTerrainSprite('cliff', onSpriteLoaded);
  for (const t of visible) {
    if (t.type !== 'cliff') continue;
    const x0 = axisPad + t.x * cellPx;
    const y0 = axisPad + t.y * cellPx;
    const cx = x0 + cellPx / 2;
    const cy = y0 + cellPx / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.54)';
    ctx.beginPath();
    ctx.ellipse(cx + 2, cy + cellPx * 0.22, cellPx * 0.55, cellPx * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (cliffSprite) {
      const jitterRot = (((t.x * 31 + t.y * 17) % 5) - 2) * 0.08;
      drawRotatedSprite(ctx, cliffSprite, cx, cy, cellPx * 1.38, cellPx * 1.38, jitterRot, 1);
    } else {
      ctx.save();
      ctx.fillStyle = '#3f3f46';
      ctx.fillRect(x0 + 1, y0 + 1, cellPx - 2, cellPx - 2);
      ctx.restore();
    }
  }

  // Pass 3: Multi-tile anchor landmarks (2x2 Trees, 3x2 Boulders, 2x2 Pillars, etc.)
  for (const t of visible) {
    if (t.isAnchor && ((t.w && t.w > 1) || (t.h && t.h > 1))) {
      const w = Math.max(1, Number(t.w || 1));
      const h = Math.max(1, Number(t.h || 1));
      const fw = w * cellPx;
      const fh = h * cellPx;
      const cx = axisPad + t.x * cellPx + fw / 2;
      const cy = axisPad + t.y * cellPx + fh / 2;
      const sprite = getTerrainSprite(t.type, onSpriteLoaded);
      if (sprite) {
        ctx.save();
        ctx.fillStyle = 'rgba(2, 6, 23, 0.46)';
        ctx.beginPath();
        ctx.ellipse(cx + fw * 0.04, cy + fh * 0.14, fw * 0.48, fh * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        const scale = t.type === 'tree' ? 1.18 : 1.08;
        drawRotatedSprite(ctx, sprite, cx, cy, fw * scale, fh * scale, seededRot(t.x, t.y), 1);
      } else {
        drawMultiTileTerrainFeature(ctx, t, axisPad, cellPx, biome);
      }
    }
  }

  // Pass 4: Single 1x1 obstacles (skip ground/connected types and covered sub-tiles)
  const PASS0_OR_CONNECTED = new Set([
    'water',
    'lava',
    'bridge',
    'brush',
    'cliff',
    'high_ground',
    'mud',
    'web',
    'wind_gust',
    'thorns',
    'poison_mist',
    'spike_trap',
    'mana_rune',
    'sanctuary',
    'shadow_veil',
  ]);
  for (const t of visible) {
    if (PASS0_OR_CONNECTED.has(t.type)) continue;
    if (t.isAnchor === false) continue;
    if (t.isAnchor && ((t.w && t.w > 1) || (t.h && t.h > 1))) continue;
    const cx = axisPad + t.x * cellPx + cellPx / 2;
    const cy = axisPad + t.y * cellPx + cellPx / 2;
    const sprite = getTerrainSprite(t.type, onSpriteLoaded);
    if (sprite) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
      ctx.beginPath();
      ctx.ellipse(cx + 1.5, cy + cellPx * 0.16, cellPx * 0.42, cellPx * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      const s = t.type === 'tree' ? cellPx * 1.28 : t.type === 'rock' ? cellPx * 0.94 : cellPx * 1.12;
      drawRotatedSprite(ctx, sprite, cx, cy, s, s, seededRot(t.x, t.y), 1);
    } else {
      drawTerrainTile(ctx, t, cx, cy, cellPx, biome);
    }
  }
}
