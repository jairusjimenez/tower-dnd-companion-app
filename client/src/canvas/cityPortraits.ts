import type { CityRoyalty, Settlement, SettlementBuildingType, SettlementResident } from '@shared/index';

export interface CityUnitPortraitMeta {
  portraitUrl: string | null;
  emblem: 'crown' | 'beast_crown' | 'warlord' | 'staff' | 'coin' | 'anvil' | 'flask' | 'rune' | 'mug' | 'star';
  ringColor: string;
  bgInner: string;
  bgOuter: string;
}

export function getRoyaltyPortraitMeta(
  roy: CityRoyalty,
  settlement?: Pick<Settlement, 'cultureTag' | 'summary' | 'name'> | null,
  availablePortraits?: Set<string>,
): CityUnitPortraitMeta {
  const hay = `${roy.title} ${roy.name} ${roy.house || ''} ${settlement?.cultureTag || ''} ${settlement?.summary || ''}`.toLowerCase();
  const isWarlord = roy.role === 'warlord' || /\b(pig|boar|swine|warlord|tyrant|overlord|orc)\b/.test(hay);
  const isBeast = !isWarlord && /\b(animal|beast|beaver|whiskers|fox|wolf|lion|bear|owl|otter|frog|rabbit|badger|paw|wilds)\b/.test(hay);

  let file = 'npc-monarch.jpg';
  let emblem: CityUnitPortraitMeta['emblem'] = 'crown';
  let bgInner = '#78350f';
  let bgOuter = '#291509';

  if (isWarlord) {
    file = 'npc-warlord.jpg';
    emblem = 'warlord';
    bgInner = '#7f1d1d';
    bgOuter = '#270a0a';
  } else if (roy.role === 'advisor') {
    file = 'npc-advisor.jpg';
    emblem = 'staff';
    bgInner = '#065f46';
    bgOuter = '#042f2e';
  } else if (roy.role === 'noble' || roy.role === 'guildmaster') {
    file = 'npc-noble.jpg';
    emblem = 'coin';
    bgInner = '#1e3a8a';
    bgOuter = '#0f172a';
  } else if (isBeast) {
    file = 'npc-beast-king.jpg';
    emblem = 'beast_crown';
    bgInner = '#14532d';
    bgOuter = '#052e16';
  }

  const ringColor =
    roy.disposition === 'allied'
      ? '#38bdf8'
      : roy.disposition === 'friendly'
        ? '#34d399'
        : roy.disposition === 'hostile'
          ? '#f87171'
          : '#fbbf24';

  const portraitUrl = !availablePortraits || availablePortraits.has(file) ? `/assets/portraits/${file}` : null;
  return { portraitUrl, emblem, ringColor, bgInner, bgOuter };
}

export function getResidentPortraitMeta(
  res: SettlementResident,
  availablePortraits?: Set<string>,
): CityUnitPortraitMeta {
  let file: string | null = 'npc-noble.jpg';
  let emblem: CityUnitPortraitMeta['emblem'] = 'star';
  let ringColor = '#10b981';
  let bgInner = '#134e4a';
  let bgOuter = '#042f2e';

  if (res.role === 'blacksmith') {
    file = 'npc-blacksmith.jpg';
    emblem = 'anvil';
    ringColor = '#fb923c';
    bgInner = '#7c2d12';
    bgOuter = '#270e07';
  } else if (res.role === 'alchemist') {
    file = null;
    emblem = 'flask';
    ringColor = '#34d399';
    bgInner = '#065f46';
    bgOuter = '#022c22';
  } else if (res.role === 'enchanter' || res.role === 'oracle') {
    file = 'npc-advisor.jpg';
    emblem = 'rune';
    ringColor = '#c084fc';
    bgInner = '#581c87';
    bgOuter = '#1e1036';
  } else if (res.role === 'innkeeper') {
    file = null;
    emblem = 'mug';
    ringColor = '#fbbf24';
    bgInner = '#78350f';
    bgOuter = '#291509';
  }

  const portraitUrl = file && (!availablePortraits || availablePortraits.has(file)) ? `/assets/portraits/${file}` : null;
  return { portraitUrl, emblem, ringColor, bgInner, bgOuter };
}

export function getWorkshopHotspotTheme(type: SettlementBuildingType): {
  glowRgba: string;
  accent: string;
  emblem: CityUnitPortraitMeta['emblem'];
  bgInner: string;
  bgOuter: string;
} {
  if (type === 'forge') {
    return { glowRgba: 'rgba(249, 115, 22, 0.36)', accent: '#fb923c', emblem: 'anvil', bgInner: '#7c2d12', bgOuter: '#1c0a04' };
  }
  if (type === 'alchemy_lab') {
    return { glowRgba: 'rgba(16, 185, 129, 0.34)', accent: '#34d399', emblem: 'flask', bgInner: '#065f46', bgOuter: '#022c22' };
  }
  if (type === 'arcane_study') {
    return { glowRgba: 'rgba(168, 85, 247, 0.36)', accent: '#c084fc', emblem: 'rune', bgInner: '#581c87', bgOuter: '#1e1036' };
  }
  if (type === 'inn') {
    return { glowRgba: 'rgba(251, 191, 36, 0.34)', accent: '#fbbf24', emblem: 'mug', bgInner: '#78350f', bgOuter: '#271204' };
  }
  return { glowRgba: 'rgba(250, 204, 21, 0.38)', accent: '#fde047', emblem: 'star', bgInner: '#713f12', bgOuter: '#1e1b04' };
}

/**
 * Draws crisp metallic vector RPG emblem inside a beveled medallion (used for workshop crests
 * and as a seamless ornate fallback when a portrait image hasn't loaded or isn't present).
 */
export function drawMedallionEmblem(
  ctx: CanvasRenderingContext2D,
  emblem: CityUnitPortraitMeta['emblem'],
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.6, r * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const s = r * 0.56;
  if (emblem === 'crown' || emblem === 'beast_crown') {
    ctx.beginPath();
    ctx.moveTo(-s, s * 0.45);
    ctx.lineTo(-s * 0.85, -s * 0.45);
    ctx.lineTo(-s * 0.3, s * 0.05);
    ctx.lineTo(0, -s * 0.65);
    ctx.lineTo(s * 0.3, s * 0.05);
    ctx.lineTo(s * 0.85, -s * 0.45);
    ctx.lineTo(s, s * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-s * 0.9, s * 0.55, s * 1.8, s * 0.22);
  } else if (emblem === 'warlord') {
    // Crossed war-axes / tusks
    ctx.beginPath();
    ctx.moveTo(-s * 0.8, -s * 0.7);
    ctx.lineTo(s * 0.8, s * 0.7);
    ctx.moveTo(s * 0.8, -s * 0.7);
    ctx.lineTo(-s * 0.8, s * 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.34, 0, Math.PI * 2);
    ctx.fill();
  } else if (emblem === 'anvil') {
    // Stylized blacksmith anvil + hammer
    ctx.beginPath();
    ctx.moveTo(-s * 0.95, -s * 0.15);
    ctx.lineTo(s * 0.95, -s * 0.15);
    ctx.lineTo(s * 0.6, s * 0.3);
    ctx.lineTo(-s * 0.65, s * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-s * 0.45, s * 0.3, s * 0.9, s * 0.42);
    ctx.beginPath();
    ctx.moveTo(-s * 0.15, -s * 0.85);
    ctx.lineTo(s * 0.45, -s * 0.45);
    ctx.stroke();
  } else if (emblem === 'flask') {
    // Glowing alchemical potion flask
    ctx.beginPath();
    ctx.moveTo(-s * 0.28, -s * 0.78);
    ctx.lineTo(s * 0.28, -s * 0.78);
    ctx.lineTo(s * 0.22, -s * 0.3);
    ctx.lineTo(s * 0.78, s * 0.55);
    ctx.quadraticCurveTo(s * 0.85, s * 0.8, s * 0.5, s * 0.8);
    ctx.lineTo(-s * 0.5, s * 0.8);
    ctx.quadraticCurveTo(-s * 0.85, s * 0.8, -s * 0.78, s * 0.55);
    ctx.lineTo(-s * 0.22, -s * 0.3);
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(-s * 0.52, s * 0.22);
    ctx.lineTo(s * 0.52, s * 0.22);
    ctx.lineTo(s * 0.66, s * 0.68);
    ctx.lineTo(-s * 0.66, s * 0.68);
    ctx.closePath();
    ctx.fill();
  } else if (emblem === 'rune' || emblem === 'staff') {
    // 4-point arcane star + inner ring
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? s * 0.95 : s * 0.34;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (emblem === 'mug') {
    // Tavern hearth tankard
    ctx.fillRect(-s * 0.55, -s * 0.4, s * 0.9, s * 1.05);
    ctx.beginPath();
    ctx.arc(s * 0.45, s * 0.1, s * 0.32, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-s * 0.25, -s * 0.5, s * 0.24, 0, Math.PI * 2);
    ctx.arc(s * 0.1, -s * 0.55, s * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (emblem === 'coin') {
    // Merchant scales / coin crest
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.45);
    ctx.lineTo(s * 0.36, 0);
    ctx.lineTo(0, s * 0.45);
    ctx.lineTo(-s * 0.36, 0);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
