import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { CampaignSession, SessionOutlineItem } from '../../../shared';
import { commitState, pushSystemToast } from '../services/gameHelpers';
import type { ActionRequestContext, ActionResult } from './types';

function sanitizeAdventurers(text: string): string {
  return String(text || '')
    .replace(/\bClimbers\b/g, 'Adventurers')
    .replace(/\bclimbers\b/g, 'adventurers')
    .replace(/\bClimber\b/g, 'Adventurer')
    .replace(/\bclimber\b/g, 'adventurer');
}

function toReadableTitle(raw: string): string {
  const cleaned = raw
    .replace(/^#+\s*/, '')
    .replace(/^[\-\*•]+\s*/, '')
    .replace(/^(?:option|part|act|scene|section)\s*\d+\s*[:\-–—.]?\s*/i, '')
    .trim();
  if (!cleaned) return 'Untitled Beat';
  // Convert shouting ALL-CAPS headings to Title Case for readability
  const letters = cleaned.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 4 && letters === letters.toUpperCase()) {
    return cleaned
      .toLowerCase()
      .replace(/(^|[\s\-–—/(\["“'])([a-z])/g, (_m, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  }
  return cleaned;
}

function inferCutscenePresetFromText(text: string): 'bloodied_mercenary' | 'corrupted_omen' | undefined {
  const lower = text.toLowerCase();
  if (
    /\b(bloodied\s+mercenary|blood\s+drip(?:ping)?|wounded\s+mercenary|haunted\s+town|the\s+dark\s+journey|the\s+corruption)\b/.test(
      lower,
    )
  ) {
    return 'bloodied_mercenary';
  }
  if (/\b(corrupted\s+omen|dark\s+omen|omen\s+of\s+corruption)\b/.test(lower)) {
    return 'corrupted_omen';
  }
  return undefined;
}

function inferBeatTypeFromText(text: string): 'narration' | 'combat' | 'exploration' | 'settlement_build' | 'exploration_hub' {
  const lower = text.toLowerCase();
  const settlementCheckText = lower.replace(/\bafter\s+settlement\s+creation\b/g, ' ');
  if (
    /\b(settlement\s+creation|build\s+(a\s+)?settlement|gather\s+materials|circular\s+wall|resting\s+station|religion\s+spot|build\s+camp)\b/.test(
      settlementCheckText,
    )
  ) {
    return 'settlement_build';
  }
  const hasHubZones =
    /(?:1st|2nd|3rd|4th)\s+(?:exploration|area|zone)/i.test(text) && /\bunlocked\b/i.test(text);
  if (hasHubZones || /\bexploration\s+hub\b/.test(lower)) {
    return 'exploration_hub';
  }
  const hasMultiStops =
    /(?:(?:1st|2nd|3rd|4th)\s+(?!sub\s*chapter\b)|\b1[.)]\s|\b2[.)]\s|\bencounters?\s+unlocked)/i.test(text);
  const explicitBossHeader = /\b(boss\s*[:\-]|pig\s+king)\b/.test(lower);
  const isCutsceneArrivalHook =
    /(?:main\s+story\s+continues|bloodied\s+mercenary|first\s+main\s+quest|haunted\s+town|cutscene|arrives?\s+at\s+(?:the\s+)?settlement)/i.test(
      lower,
    );
  if (isCutsceneArrivalHook && !hasMultiStops && !explicitBossHeader) {
    return 'narration';
  }
  const isBossOrCombat = /\b(boss|defeat|pig\s+king|ambush|fight|battle|combat|raid|slay|attack)\b/.test(lower);
  if (isBossOrCombat && !hasMultiStops) {
    return 'combat';
  }
  const isRegionArrivalScene =
    /\b(go\s+to\s+the\s+next\s+region|next\s+region|region\s+of)\b/.test(lower) &&
    /\b(king|queen|emperor|empress|ruler|race|kingdom|city|tribe|clan|court)\b/.test(lower);
  if (isRegionArrivalScene && !hasMultiStops) {
    return 'narration';
  }
  if (
    hasMultiStops ||
    /\b(explore|surrounding area|next region|region of|journey|travel|trail|expedition|ruins|abandoned mine|wilderness|outskirts)\b/.test(
      lower,
    )
  ) {
    return 'exploration';
  }
  if (isBossOrCombat) {
    return 'combat';
  }
  return 'narration';
}

function summarizeBlock(lines: string[], fallbackTitle: string): string {
  const detailLines = lines
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3);
  if (detailLines.length === 0) return `Story beat covering ${fallbackTitle}.`;
  return sanitizeAdventurers(detailLines.join(' • ')).slice(0, 220);
}

/**
 * Fast, deterministic parser that turns rough Google Doc chapter outlines
 * (headings, OPTION blocks, AFTER blocks, bulleted stops, or plain paragraphs)
 * into a structured CampaignSession outline without requiring Gemini.
 */
export function parseOutlineFallback(
  rawNotes: string,
  floor: number,
  titleHint?: string,
): { title: string; outline: SessionOutlineItem[] } {
  const normalized = String(rawNotes || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  const allLines = normalized.split('\n');

  let sessionTitle = String(titleHint || '').trim();
  let startIdx = 0;

  const sectionHeaderRe =
    /^\s*(?:[-*•]\s+)?(?:option\s+\d+\b|after\s+[a-z0-9\s]+|part\s+\d+\b|act\s+\d+\b|scene\s+\d+\b|chapter\s+\d+\b|\d+(?:st|nd|rd|th)\s+sub\s*chapter\b|go\s+to\s+the\s+next\s+region\b|help\s+defeat\b|defeat\s+the\b|boss\s*[:\-]|##+\s+)/i;
  const bareSubChapterRe = /^\s*(?:[-*•]\s+)?(?:\d+(?:st|nd|rd|th)\s+sub\s*chapter|sub\s*chapter)\s*[:\-–—.]?$/i;

  // Detect a leading Chapter / Session / Markdown H1 heading
  const firstNonEmptyIdx = allLines.findIndex((l) => l.trim().length > 0);
  if (firstNonEmptyIdx >= 0) {
    const firstLine = allLines[firstNonEmptyIdx].trim();
    if (
      !sessionTitle &&
      (/^(?:chapter|session|arc|episode|act|\d+(?:st|nd|rd|th)\s+sub\s*chapter|sub\s*chapter)\b/i.test(firstLine) ||
        /^#\s+/.test(firstLine) ||
        (allLines.length > 2 &&
          firstLine.length <= 80 &&
          firstLine === firstLine.toUpperCase() &&
          !sectionHeaderRe.test(firstLine)))
    ) {
      sessionTitle = toReadableTitle(firstLine).slice(0, 80);
      startIdx = firstNonEmptyIdx + 1;
    }
  }
  if (!sessionTitle) {
    sessionTitle = `Floor ${floor} Session`;
  }

  const bodyLines = allLines.slice(startIdx);

  const blocks: string[][] = [];
  let current: string[] = [];

  for (const rawLine of bodyLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      // Blank line: split only if we already have content and haven't used explicit section headers
      if (current.length > 0 && !blocks.some((b) => sectionHeaderRe.test(b[0] || '')) && !sectionHeaderRe.test(current[0] || '')) {
        blocks.push(current);
        current = [];
      }
      continue;
    }
    if (sectionHeaderRe.test(rawLine)) {
      if (current.length === 1 && bareSubChapterRe.test(current[0])) {
        current.push(rawLine);
      } else {
        if (current.length > 0) {
          blocks.push(current);
        }
        current = [rawLine];
      }
    } else {
      current.push(rawLine);
    }
  }
  if (current.length > 0) {
    blocks.push(current);
  }

  // Drop leading chapter-intro bullet block when explicit Sub Chapter sections exist
  if (
    blocks.length > 1 &&
    blocks.some((b) => /\bsub\s*chapter\b/i.test(b[0] || '')) &&
    !sectionHeaderRe.test(blocks[0][0] || '')
  ) {
    blocks.shift();
  }

  // Fallback: if everything ended up empty (e.g. only title line was provided)
  if (blocks.length === 0) {
    blocks.push([normalized]);
  }

  const outline: SessionOutlineItem[] = [];
  for (let i = 0; i < blocks.length && outline.length < 10; i++) {
    const blockLines = blocks[i];
    const cleanBlockText = blockLines.join('\n').trim();
    if (!cleanBlockText) continue;

    // Pick a meaningful title: if line 0 is just "OPTION 2" or a bare Sub Chapter header, look at line 1
    const firstTrim = blockLines[0].trim();
    let rawHeading = firstTrim;
    if (/^option\s+\d+\s*[:\-–—.]?$/i.test(firstTrim) && blockLines[1]?.trim()) {
      rawHeading = `${firstTrim}: ${blockLines[1].trim()}`;
    } else if (/^after\s+/i.test(firstTrim) && blockLines[1]?.trim() && firstTrim.length < 35) {
      rawHeading = `${firstTrim} — ${blockLines[1].trim()}`;
    } else if (bareSubChapterRe.test(firstTrim) && blockLines[1]?.trim()) {
      rawHeading = blockLines[1].trim();
    }

    const title = sanitizeAdventurers(toReadableTitle(rawHeading)).slice(0, 72);
    const beatType = inferBeatTypeFromText(cleanBlockText);
    const summary = summarizeBlock(blockLines, title);
    const cutscenePresetId = inferCutscenePresetFromText(cleanBlockText);

    outline.push({
      id: `out-${Date.now().toString(36)}-${i}-${crypto.randomInt(10, 99)}`,
      title,
      beatType,
      floor,
      summary,
      sourceNotes: sanitizeAdventurers(cleanBlockText).slice(0, 2000),
      generatedBeatId: null,
      ...(cutscenePresetId ? { cutscenePresetId } : {}),
    });
  }

  if (outline.length === 0) {
    outline.push({
      id: `out-${Date.now().toString(36)}-0-${crypto.randomInt(10, 99)}`,
      title: sessionTitle.slice(0, 72),
      beatType: inferBeatTypeFromText(normalized),
      floor,
      summary: sanitizeAdventurers(normalized).slice(0, 220),
      sourceNotes: sanitizeAdventurers(normalized).slice(0, 2000),
      generatedBeatId: null,
    });
  }

  // Carry allied settlement-construction reward context from an earlier region/ruler beat onto the subsequent boss beat
  const allyConstructionRe =
    /\b(?:construction\s+of\s+(?:the\s+|our\s+|your\s+)?settlement|help\s+(?:with\s+)?(?:the\s+)?construction|help\s+(?:to\s+)?(?:construct|build|rebuild)\s+(?:the\s+|our\s+|your\s+|a\s+)?settlement|construct\s+(?:the\s+|our\s+|your\s+)?settlement)\b/i;
  const allyBuilderSource = outline.find(
    (item) =>
      item.beatType === 'narration' &&
      allyConstructionRe.test(item.sourceNotes),
  );
  if (allyBuilderSource) {
    const bossItem = outline.find(
      (item) =>
        item.beatType === 'combat' &&
        /\b(defeat|boss|king|slay)\b/i.test(`${item.title} ${item.sourceNotes}`),
    );
    if (
      bossItem &&
      !allyConstructionRe.test(bossItem.sourceNotes)
    ) {
      const allySnippet = allyBuilderSource.sourceNotes
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' | ');
      bossItem.sourceNotes = `${bossItem.sourceNotes}\n[Allied Reward Context: ${allySnippet}]`.slice(0, 2000);
    }
  }

  return {
    title: sanitizeAdventurers(sessionTitle).slice(0, 80),
    outline,
  };
}

async function skimOutlineWithGemini(opts: {
  rawNotes: string;
  floor: number;
  titleHint?: string;
}): Promise<{ title: string; outline: SessionOutlineItem[] } | null> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = (process.env.GEMINI_CHRONICLE_MODEL || 'gemini-4-hydrogen').trim();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 8000);
    });

    const call = ai.interactions
      .create({
        model,
        system_instruction:
          'You are a tabletop RPG Session Planner for "The Tower". Skim the DM\'s pasted session/chapter notes and split them into 1-8 sequential playable beats. Return STRICTLY valid JSON: {"title":"Session Title","outline":[{"title":"Beat Title","beatType":"narration"|"combat"|"exploration"|"settlement_build"|"exploration_hub","summary":"1 concise sentence","sourceNotes":"Exact relevant bullets/stops/unlocks copied from the DM notes for this beat"}]}. Rules: Use "settlement_build" for founding a settlement, gathering materials, or building camp structures (wall, resting station, shrine) — keep a single Settlement Creation phase and all of its bulleted structures together inside ONE settlement_build beat rather than splitting them into separate beats; "exploration_hub" for open-order surrounding-area exploration options with UNLOCKED rewards (jobs, merchant, blacksmith, anvil); "exploration" for multi-stop linear trail travel; "combat" for boss fights or tactical ambushes; "narration" for region/city arrival scenes, royal audiences, NPC introductions, or story hooks. When notes describe traveling to a named region/ruler AND defeating a named boss (e.g., visiting Radiakins/King Whiskers and defeating Pig King Boardarius), ALWAYS split them into a Region Arrival ("narration") beat followed by a Boss Defeat ("combat") beat, preserving any allied settlement-construction perk and Job UNLOCKED notes inside the Boss beat\'s sourceNotes. Always preserve the DM\'s exact encounter names and unlock notes inside sourceNotes. Always call players "Adventurers" (never "Climbers").',
        input: `Floor: ${opts.floor}F${opts.titleHint ? `\nTitle Hint: ${opts.titleHint}` : ''}\n\nDM Notes:\n${opts.rawNotes.slice(0, 6000)}`,
        store: false,
      })
      .catch(() => null);

    const interaction = await Promise.race([call, timeout]);
    if (timer) clearTimeout(timer);
    if (!interaction || !('output_text' in interaction)) return null;

    const raw = (interaction.output_text || '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]) as {
      title?: string;
      outline?: Array<{
        title?: string;
        beatType?: string;
        summary?: string;
        sourceNotes?: string;
      }>;
    };

    if (!Array.isArray(parsed.outline) || parsed.outline.length === 0) return null;

    const outline: SessionOutlineItem[] = parsed.outline
      .slice(0, 10)
      .map((item, idx) => {
        const beatType: 'narration' | 'combat' | 'exploration' | 'settlement_build' | 'exploration_hub' =
          item.beatType === 'exploration' ||
          item.beatType === 'combat' ||
          item.beatType === 'narration' ||
          item.beatType === 'settlement_build' ||
          item.beatType === 'exploration_hub'
            ? item.beatType
            : inferBeatTypeFromText(`${item.title || ''} ${item.sourceNotes || ''}`);
        const title = sanitizeAdventurers(String(item.title || `Beat ${idx + 1}`).trim()).slice(0, 72);
        const summary = sanitizeAdventurers(String(item.summary || '').trim()).slice(0, 220);
        const sourceNotes = sanitizeAdventurers(String(item.sourceNotes || item.summary || title).trim()).slice(
          0,
          2000,
        );
        const cutscenePresetId = inferCutscenePresetFromText(`${title} ${sourceNotes} ${summary}`);
        return {
          id: `out-${Date.now().toString(36)}-${idx}-${crypto.randomInt(10, 99)}`,
          title,
          beatType: cutscenePresetId && (beatType === 'exploration' || beatType === 'settlement_build') ? 'narration' : beatType,
          floor: opts.floor,
          summary,
          sourceNotes,
          generatedBeatId: null,
          ...(cutscenePresetId ? { cutscenePresetId } : {}),
        };
      })
      .filter((item) => item.title.length > 0);

    if (outline.length === 0) return null;

    const title = sanitizeAdventurers(
      String(parsed.title || opts.titleHint || `Floor ${opts.floor} Session`).trim(),
    ).slice(0, 80);

    return { title, outline };
  } catch {
    return null;
  }
}

function sanitizeOutlineItems(
  raw: unknown,
  defaultFloor: number,
  existingById?: Map<string, SessionOutlineItem>,
): SessionOutlineItem[] {
  if (!Array.isArray(raw)) return [];
  const items: SessionOutlineItem[] = [];
  for (let i = 0; i < raw.length && items.length < 16; i++) {
    const entry = raw[i] as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object') continue;
    const id =
      typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim().slice(0, 60)
        : `out-${Date.now().toString(36)}-${i}-${crypto.randomInt(10, 99)}`;
    const prev = existingById?.get(id);
    const title = sanitizeAdventurers(String(entry.title ?? prev?.title ?? `Beat ${i + 1}`).trim()).slice(0, 72);
    if (!title) continue;
    const rawType = String(entry.beatType ?? prev?.beatType ?? 'narration');
    const beatType: 'narration' | 'combat' | 'exploration' | 'settlement_build' | 'exploration_hub' =
      rawType === 'exploration' ||
      rawType === 'combat' ||
      rawType === 'narration' ||
      rawType === 'settlement_build' ||
      rawType === 'exploration_hub'
        ? rawType
        : 'narration';
    const floor = Math.max(1, Math.min(100, Math.trunc(Number(entry.floor ?? prev?.floor ?? defaultFloor) || defaultFloor)));
    const summary = sanitizeAdventurers(String(entry.summary ?? prev?.summary ?? '').trim()).slice(0, 220);
    const sourceNotes = sanitizeAdventurers(String(entry.sourceNotes ?? prev?.sourceNotes ?? '').trim()).slice(0, 2000);
    const generatedBeatId =
      entry.generatedBeatId === null
        ? null
        : typeof entry.generatedBeatId === 'string' && entry.generatedBeatId.trim()
          ? entry.generatedBeatId.trim()
          : prev?.generatedBeatId ?? null;
    const rawPreset = entry.cutscenePresetId ?? prev?.cutscenePresetId;
    const cutscenePresetId =
      typeof rawPreset === 'string' && rawPreset.trim()
        ? rawPreset.trim().slice(0, 48)
        : inferCutscenePresetFromText(`${title} ${sourceNotes} ${summary}`);
    items.push({
      id,
      title,
      beatType,
      floor,
      summary,
      sourceNotes,
      generatedBeatId,
      ...(cutscenePresetId ? { cutscenePresetId } : {}),
    });
  }
  return items;
}

export async function sessionPlanAction(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
): Promise<ActionResult> {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can manage planned sessions.' };
  }

  ctx.state.plannedSessions = ctx.state.plannedSessions || [];
  const sub = String(payload.subAction || '');

  if (sub === 'skim_session_outline') {
    const rawNotes = String(payload.rawNotes || '').trim();
    if (!rawNotes) {
      return { status: 400, error: 'Paste your session or chapter notes before skimming.' };
    }
    const floor = Math.max(1, Math.min(100, Math.trunc(Number(payload.floor) || 1)));
    const titleHint = typeof payload.titleHint === 'string' ? payload.titleHint.trim() : undefined;
    const skipAi = Boolean(payload.skipAi);

    let usedAi = false;
    let skimmed = skipAi ? null : await skimOutlineWithGemini({ rawNotes, floor, titleHint });
    if (skimmed) {
      usedAi = true;
    } else {
      skimmed = parseOutlineFallback(rawNotes, floor, titleHint);
    }

    const session: CampaignSession = {
      id: `sess-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      title: skimmed.title,
      floor,
      rawNotes: rawNotes.slice(0, 12000),
      outline: skimmed.outline,
      status: 'draft',
      createdAt: new Date().toISOString(),
      startedAt: null,
    };

    ctx.state.plannedSessions.unshift(session);
    commitState(ctx);
    return { ok: true, session, usedAi, plannedSessions: ctx.state.plannedSessions };
  }

  if (sub === 'create_planned_session') {
    const floor = Math.max(1, Math.min(100, Math.trunc(Number(payload.floor) || 1)));
    const title = sanitizeAdventurers(String(payload.title || '').trim() || `Floor ${floor} Session`).slice(0, 80);
    const rawNotes = String(payload.rawNotes || '').trim().slice(0, 12000);
    const outline = sanitizeOutlineItems(payload.outline, floor);

    const session: CampaignSession = {
      id: `sess-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      title,
      floor,
      rawNotes,
      outline,
      status: 'draft',
      createdAt: new Date().toISOString(),
      startedAt: null,
    };
    ctx.state.plannedSessions.unshift(session);
    commitState(ctx);
    return { ok: true, session, plannedSessions: ctx.state.plannedSessions };
  }

  const sessionId = String(payload.sessionId || '').trim();
  const target = ctx.state.plannedSessions.find((s) => s.id === sessionId);

  if (sub === 'stop_planned_session') {
    const activeId = sessionId || ctx.state.session?.activePlannedSessionId || '';
    const activeSess = ctx.state.plannedSessions.find((s) => s.id === activeId);
    if (activeSess) {
      activeSess.status = payload.markCompleted ? 'completed' : 'draft';
    }
    if (ctx.state.session) {
      ctx.state.session.activePlannedSessionId = null;
    }
    commitState(ctx);
    return { ok: true, plannedSessions: ctx.state.plannedSessions };
  }

  if (!target) {
    return { status: 404, error: 'Planned session not found.' };
  }

  if (sub === 'update_planned_session') {
    if (typeof payload.title === 'string' && payload.title.trim()) {
      target.title = sanitizeAdventurers(payload.title.trim()).slice(0, 80);
    }
    if (payload.floor !== undefined) {
      target.floor = Math.max(1, Math.min(100, Math.trunc(Number(payload.floor) || target.floor || 1)));
    }
    if (typeof payload.rawNotes === 'string') {
      target.rawNotes = payload.rawNotes.slice(0, 12000);
    }
    if (payload.status === 'draft' || payload.status === 'active' || payload.status === 'completed') {
      target.status = payload.status;
    }
    if (Array.isArray(payload.outline)) {
      const existingById = new Map(target.outline.map((it) => [it.id, it]));
      target.outline = sanitizeOutlineItems(payload.outline, target.floor, existingById);
    }
    commitState(ctx);
    return { ok: true, session: target, plannedSessions: ctx.state.plannedSessions };
  }

  if (sub === 'start_planned_session') {
    for (const s of ctx.state.plannedSessions) {
      if (s.id === target.id) {
        s.status = 'active';
        s.startedAt = s.startedAt || new Date().toISOString();
      } else if (s.status === 'active') {
        s.status = 'draft';
      }
    }
    if (ctx.state.session) {
      ctx.state.session.activePlannedSessionId = target.id;
      ctx.state.session.status = 'active';
      ctx.state.session.startedAt = ctx.state.session.startedAt || new Date().toISOString();
    }
    pushSystemToast(ctx, {
      title: 'SESSION STARTED',
      message: `Now running "${target.title}".`,
      category: 'info',
    });
    commitState(ctx);
    return { ok: true, session: target, plannedSessions: ctx.state.plannedSessions };
  }

  if (sub === 'delete_planned_session') {
    ctx.state.plannedSessions = ctx.state.plannedSessions.filter((s) => s.id !== target.id);
    if (ctx.state.session?.activePlannedSessionId === target.id) {
      ctx.state.session.activePlannedSessionId = null;
    }
    for (const beat of ctx.state.storyBeats || []) {
      if (beat.sessionId === target.id) {
        beat.sessionId = null;
      }
    }
    commitState(ctx);
    return { ok: true, plannedSessions: ctx.state.plannedSessions };
  }

  return { status: 400, error: `Unknown session_plan_action subAction: ${sub}` };
}
