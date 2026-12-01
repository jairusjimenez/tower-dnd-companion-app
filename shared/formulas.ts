import { doesTerrainBlockLos } from './terrain';

/**
 * Safe recursive-descent mathematical formula parser shared by server combat/stat
 * engines and client live preview calculators.
 */
export function evaluateFormula(expression: string | number, variables: Record<string, number> = {}): number {
  const tokens: Array<{ type: 'num'; val: number } | { type: 'id'; val: string } | { type: 'op'; val: string }> = [];
  const str = String(expression ?? '0').trim();
  let i = 0;

  while (i < str.length) {
    const ch = str[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < str.length && /[0-9.]/.test(str[i])) {
        numStr += str[i++];
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: 'num', val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < str.length && /[a-zA-Z0-9_]/.test(str[i])) {
        id += str[i++];
      }
      tokens.push({ type: 'id', val: id });
      continue;
    }
    if ('+-*/%(),'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in formula`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const upperVars: Record<string, number> = {};
  for (const [k, v] of Object.entries(variables)) {
    upperVars[k.toUpperCase()] = Number(v ?? 0);
  }

  function parseExpression(): number {
    let val = parseTerm();
    while (peek()?.type === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = (consume() as { type: 'op'; val: string }).val;
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parseUnary();
    while (peek()?.type === 'op' && ['*', '/', '%'].includes(String(peek()!.val))) {
      const op = (consume() as { type: 'op'; val: string }).val;
      const rhs = parseUnary();
      if (op === '*') val *= rhs;
      else if (op === '/') val = rhs === 0 ? 0 : val / rhs;
      else val = rhs === 0 ? 0 : val % rhs;
    }
    return val;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && peek()!.val === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === 'op' && peek()!.val === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) return 0;

    if (tok.type === 'num') {
      consume();
      return tok.val;
    }

    if (tok.type === 'op' && tok.val === '(') {
      consume();
      const val = parseExpression();
      if (peek()?.type !== 'op' || peek()!.val !== ')') {
        throw new Error('Mismatched parentheses in formula');
      }
      consume();
      return val;
    }

    if (tok.type === 'id') {
      consume();
      const name = tok.val.toLowerCase();
      if (peek()?.type === 'op' && peek()!.val === '(') {
        consume();
        const args: number[] = [];
        if (!(peek()?.type === 'op' && peek()!.val === ')')) {
          args.push(parseExpression());
          while (peek()?.type === 'op' && peek()!.val === ',') {
            consume();
            args.push(parseExpression());
          }
        }
        if (peek()?.type !== 'op' || peek()!.val !== ')') {
          throw new Error(`Unclosed function call ${name}(...)`);
        }
        consume();
        if (name === 'floor') return Math.floor(args[0] ?? 0);
        if (name === 'ceil') return Math.ceil(args[0] ?? 0);
        if (name === 'round') return Math.round(args[0] ?? 0);
        if (name === 'abs') return Math.abs(args[0] ?? 0);
        if (name === 'min') return args.length ? Math.min(...args) : 0;
        if (name === 'max') return args.length ? Math.max(...args) : 0;
        throw new Error(`Unknown function "${name}"`);
      }

      const key = tok.val;
      const upperKey = key.toUpperCase();
      if (key in variables) return Number(variables[key] ?? 0);
      if (upperKey in upperVars) return upperVars[upperKey];
      return 0;
    }

    throw new Error(`Unexpected token in formula`);
  }

  if (tokens.length === 0) return 0;
  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens in formula');
  }
  return Number.isFinite(result) ? result : 0;
}

export const FEET_PER_SPACE = 5;

export function spacesFromSpeed(speedFt: number): number {
  return Math.max(1, Math.round(Number(speedFt || 30) / FEET_PER_SPACE));
}

export function spaceDistanceBetweenPoints(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export function getGridLineCells(x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> {
  const cells: Array<{ x: number; y: number }> = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (cx !== x1 || cy !== y1) {
    if (!(cx === x0 && cy === y0) && !(cx === x1 && cy === y1)) {
      cells.push({ x: cx, y: cy });
    }
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return cells;
}

export function hasObserveLineOfSight({
  startX,
  startY,
  targetX,
  targetY,
  blockers,
}: {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  blockers: Set<string>;
}): boolean {
  const midCells = getGridLineCells(startX, startY, targetX, targetY);
  for (const c of midCells) {
    if (blockers.has(`${c.x},${c.y}`)) return false;
  }
  const path = [{ x: startX, y: startY }, ...midCells, { x: targetX, y: targetY }];
  for (let i = 1; i < path.length; i++) {
    const prev = path[i - 1];
    const next = path[i];
    if (prev.x !== next.x && prev.y !== next.y) {
      if (blockers.has(`${next.x},${prev.y}`) && blockers.has(`${prev.x},${next.y}`)) {
        return false;
      }
    }
  }
  return true;
}

export interface RangedShotEvaluation {
  dist: number;
  inRange: boolean;
  isRangedShot: boolean;
  blockedByTerrain: boolean;
  blockingUnitIds: string[];
  coverPenalty: number;
  pointBlankPenalty: number;
  totalHitPenalty: number;
  frontFriendlyId: string | null;
}

export function evaluateRangedShot({
  startX,
  startY,
  targetX,
  targetY,
  maxRange,
  isRanged,
  terrain,
  tokens,
  attackerId,
  attackerType,
  targetId,
}: {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  maxRange: number;
  isRanged?: boolean;
  terrain?: Array<{ x: number; y: number; type?: string }>;
  tokens?: Array<{ id: string; type: string; x: number; y: number }>;
  attackerId?: string;
  attackerType?: 'player' | 'monster';
  targetId?: string;
}): RangedShotEvaluation {
  const dist = spaceDistanceBetweenPoints(startX, startY, targetX, targetY);
  const inRange = dist <= maxRange;
  const isRangedShot = isRanged ?? maxRange >= 2;
  if (!isRangedShot) {
    return {
      dist,
      inRange,
      isRangedShot: false,
      blockedByTerrain: false,
      blockingUnitIds: [],
      coverPenalty: 0,
      pointBlankPenalty: 0,
      totalHitPenalty: 0,
      frontFriendlyId: null,
    };
  }

  const terrainSet = new Set((terrain || []).filter((t) => doesTerrainBlockLos(t)).map((t) => `${t.x},${t.y}`));
  const blockedByTerrain = !hasObserveLineOfSight({
    startX,
    startY,
    targetX,
    targetY,
    blockers: terrainSet,
  });

  const midCells = getGridLineCells(startX, startY, targetX, targetY);
  const blockingUnitIds: string[] = [];
  const seenIds = new Set<string>();
  let frontFriendlyId: string | null = null;
  for (const c of midCells) {
    for (const tok of tokens || []) {
      if (tok.x !== c.x || tok.y !== c.y) continue;
      if (tok.id === attackerId || tok.id === targetId) continue;
      if (!seenIds.has(tok.id)) {
        seenIds.add(tok.id);
        blockingUnitIds.push(tok.id);
      }
      if (!frontFriendlyId && attackerType && tok.type === attackerType) {
        frontFriendlyId = tok.id;
      }
    }
  }

  const coverPenalty = Math.min(4, blockingUnitIds.length * 2);
  const pointBlankPenalty = dist === 1 ? 2 : 0;
  return {
    dist,
    inRange,
    isRangedShot: true,
    blockedByTerrain,
    blockingUnitIds,
    coverPenalty,
    pointBlankPenalty,
    totalHitPenalty: coverPenalty + pointBlankPenalty,
    frontFriendlyId,
  };
}

export type ArenaCanvasVariant = 'modal' | 'detail' | 'draft';

export function getArenaCellPx(cols: number, variant: ArenaCanvasVariant = 'modal'): number {
  const n = Math.max(8, Number(cols || 20));
  if (variant === 'draft') {
    return n <= 16 ? 26 : n <= 20 ? 22 : n <= 24 ? 19 : 16;
  }
  if (variant === 'detail') {
    return n <= 16 ? 34 : n <= 20 ? 28 : n <= 24 ? 25 : 22;
  }
  return n <= 16 ? 38 : n <= 20 ? 32 : n <= 24 ? 27 : 24;
}

export function resolveConsumableEffects(item: {
  healHp?: number;
  healMp?: number;
  grantXp?: number;
  notes?: string;
}): { healHp: number; healMp: number; grantXp: number } {
  let healHp = Math.max(0, Number(item.healHp || 0));
  let healMp = Math.max(0, Number(item.healMp || 0));
  let grantXp = Math.max(0, Number(item.grantXp || 0));

  const notes = typeof item.notes === 'string' ? item.notes : '';
  if (notes) {
    if (healHp === 0) {
      const m = notes.match(/(?:restores?|heals?|\+)\s*(\d+)\s*hp\b/i);
      if (m) healHp = Number(m[1] || 0);
    }
    if (healMp === 0) {
      const m = notes.match(/(?:restores?|recovers?|\+)\s*(\d+)\s*(?:mp|mana)\b/i);
      if (m) healMp = Number(m[1] || 0);
    }
    if (grantXp === 0) {
      const m = notes.match(/(?:grants?|gives?|restores?|\+)\s*(\d+)\s*(?:xp|exp)\b/i);
      if (m) grantXp = Number(m[1] || 0);
    }
  }

  return { healHp, healMp, grantXp };
}

export type ReactionStyle = 'parry' | 'block' | 'counter';

export interface PlayerReactionStyleInfo {
  style: ReactionStyle;
  label: string;
  statTag: string;
  shortDesc: string;
  effectTag: string;
}

export function computeBlockMitigationPct(vit: number): number {
  const v = Number(vit || 10);
  return Math.max(20, Math.min(95, Math.round(25 + Math.max(0, v - 10) * 1.4)));
}

export function computeParryStunChancePct(str: number, per: number): number {
  const avg = Math.round((Number(str || 10) + Number(per || 10)) / 2);
  return Math.max(25, Math.min(75, Math.round(25 + Math.max(0, avg - 10) * 2)));
}

export function computeCounterBleedChancePct(agi: number): number {
  const a = Number(agi || 10);
  return Math.max(20, Math.min(60, Math.round(20 + Math.max(0, a - 10) * 1.5)));
}

export function resolvePlayerReactionStyle(ch?: { stats?: Record<string, number> } | null): PlayerReactionStyleInfo {
  const str = Number(ch?.stats?.STR ?? 10);
  const per = Number(ch?.stats?.PER ?? 10);
  const agi = Number(ch?.stats?.AGI ?? 10);

  const parryScore = (str + per) / 2;
  const counterScore = agi;

  if (counterScore > parryScore) {
    const bleedChance = computeCounterBleedChancePct(agi);
    return {
      style: 'counter',
      label: 'Counter',
      statTag: 'AGI',
      shortDesc: 'Strike back mid-swing to halve incoming damage.',
      effectTag: `Riposte • ${bleedChance}% Bleed`,
    };
  }
  const stunChance = computeParryStunChancePct(str, per);
  return {
    style: 'parry',
    label: 'Parry',
    statTag: 'STR/PER',
    shortDesc: 'Deflect the strike cleanly and stagger your foe.',
    effectTag: `0 Dmg on Win • ${stunChance}% Stun`,
  };
}

export interface PlayerDefenseReactionInfo {
  choice: 'block' | 'dodge';
  label: string;
  statTag: string;
  mitigationPct?: number;
  shortDesc: string;
  effectTag: string;
}

export function resolvePlayerDefenseReaction(ch?: { stats?: Record<string, number> } | null): PlayerDefenseReactionInfo {
  const vit = Number(ch?.stats?.VIT ?? 10);
  const agi = Number(ch?.stats?.AGI ?? 10);

  if (vit > agi) {
    const mitigationPct = computeBlockMitigationPct(vit);
    return {
      choice: 'block',
      label: 'Block',
      statTag: 'VIT',
      mitigationPct,
      shortDesc: 'Brace your guard to absorb the brunt of the blow.',
      effectTag: `Up to ${mitigationPct}% Mitigated`,
    };
  }
  return {
    choice: 'dodge',
    label: 'Dodge',
    statTag: 'AGI',
    shortDesc: 'Slip past the attack completely — all or nothing.',
    effectTag: '0 Dmg on Win • Full on Fail',
  };
}

export interface BarTick {
  pct: number;
  major: boolean;
}

const BAR_STEP_LADDER = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const XP_STEP_LADDER = [20, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

/**
 * Computes Dota 2-style proportional divider ticks for HP, MP, EXP, or Monster HP bars.
 * Minor ticks represent a consistent unit step; every 5th tick is a bold major divider.
 */
export function computeSegmentedBarTicks(
  maxValue: number,
  kind: 'hp' | 'mp' | 'xp' | 'monster' = 'hp',
): BarTick[] {
  const max = Number(maxValue);
  if (!Number.isFinite(max) || max <= 0) return [];

  const ladder = kind === 'xp' ? XP_STEP_LADDER : BAR_STEP_LADDER;
  const maxTicks = 18;
  const step =
    ladder.find((candidate) => Math.round(max / candidate) <= maxTicks + 1) ??
    ladder[ladder.length - 1];

  const segments = Math.max(1, Math.round(max / step));
  const ticks: BarTick[] = [];
  for (let i = 1; i < segments; i++) {
    ticks.push({
      pct: Number(((i / segments) * 100).toFixed(4)),
      major: i % 5 === 0,
    });
  }
  return ticks;
}
