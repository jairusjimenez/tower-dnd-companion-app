import { getPartyFloor, type SessionRecapRecord } from '../../../shared';
import {
  commitState,
  grantXpToCharacter,
  pushSystemToast,
  recordChronicleEvent,
  syncCharacterDerived,
} from '../services/gameHelpers';
import {
  exportChapterToGoogleDoc,
  formatSessionActionLogAppendix,
  generateLitRpgChapter,
} from '../services/narrator';
import type { ActionRequestContext, ActionResult } from './types';

function getOrCreateRecap(ctx: ActionRequestContext, sessionNumber: number): SessionRecapRecord {
  if (!Array.isArray(ctx.state.sessionRecaps)) ctx.state.sessionRecaps = [];
  let recap = ctx.state.sessionRecaps.find((r) => r.sessionNumber === sessionNumber);
  if (!recap) {
    recap = {
      sessionNumber,
      title: `Session #${sessionNumber}`,
      startedAt: new Date().toISOString(),
    };
    ctx.state.sessionRecaps.push(recap);
  }
  return recap;
}

export async function chronicleAction(
  ctx: ActionRequestContext,
  payload: Record<string, unknown>,
): Promise<ActionResult> {
  if (ctx.role !== 'dm') {
    return { status: 403, error: 'Only the Dungeon Master can manage the Session Chronicle.' };
  }

  const sub = String(payload.subAction || '');
  const activeSessionNum = Math.max(1, Number(ctx.state.currentSessionNumber || 1));
  const targetSessionNum = Math.max(1, Number(payload.sessionNumber || activeSessionNum));

  if (sub === 'add_note') {
    const text = String(payload.text || '').trim().slice(0, 600);
    if (!text) return { status: 400, error: 'Note text is required.' };
    const tag = String(payload.tag || '').trim().slice(0, 32);
    const summary = tag ? `[${tag}] ${text}` : text;
    const entry = recordChronicleEvent(ctx.state, {
      sessionNumber: targetSessionNum,
      category: 'dm_note',
      actor: 'DM Table Note',
      summary,
    });
    commitState(ctx);
    return { ok: true, entry };
  }

  if (sub === 'award_mvp') {
    const targetId = String(payload.characterId || 'all');
    const xp = Math.max(0, Math.min(50000, Math.trunc(Number(payload.xp ?? 50))));
    const gold = Math.max(0, Math.min(50000, Math.trunc(Number(payload.gold ?? 25))));
    const favor = Math.max(0, Math.min(10, Math.trunc(Number(payload.favor ?? 1))));
    const reason = String(payload.reason || '').trim().slice(0, 200);

    const targets = targetId === 'all'
      ? Object.values(ctx.state.characters || {})
      : ctx.state.characters?.[targetId]
        ? [ctx.state.characters[targetId]]
        : [];
    if (!targets.length) return { status: 404, error: 'Target Adventurer not found.' };

    for (const ch of targets) {
      if (xp > 0) {
        grantXpToCharacter(ctx.state, ch, xp);
        syncCharacterDerived(ctx, ch.id);
      }
      if (gold > 0) {
        ch.currency = ch.currency || { gold: 0, manaStones: 0 };
        ch.currency.gold = Number(ch.currency.gold || 0) + gold;
      }
      if (favor > 0) {
        ch.favor = Number(ch.favor || 0) + favor;
      }
    }

    const recipientLabel = targetId === 'all' ? 'Whole Party' : targets[0].name;
    const gifts: string[] = [];
    if (xp > 0) gifts.push(`+${xp} XP`);
    if (gold > 0) gifts.push(`+${gold}G`);
    if (favor > 0) gifts.push(`+${favor} Favor`);
    const giftText = gifts.length ? ` (${gifts.join(', ')})` : '';
    const mvpLine = `⭐ Session #${targetSessionNum} MVP: ${recipientLabel}${giftText}${reason ? ` — ${reason}` : ''}`;

    recordChronicleEvent(ctx.state, {
      floor: getPartyFloor(ctx.state),
      sessionNumber: targetSessionNum,
      category: 'session',
      actor: 'Dungeon Master',
      summary: mvpLine,
    });

    const recap = getOrCreateRecap(ctx, targetSessionNum);
    recap.directorNotes = recap.directorNotes?.trim()
      ? `${recap.directorNotes.trim()}\n${mvpLine}`
      : mvpLine;

    pushSystemToast(ctx, {
      title: 'SESSION MVP AWARDED!',
      message: `${recipientLabel} earned MVP${giftText}${reason ? `: "${reason}"` : '!'}`,
      category: 'loot',
    });

    commitState(ctx);
    return { ok: true, recap, awardedTo: targets.map((c) => c.id) };
  }

  if (sub === 'start_new_session') {
    const prevRecap = getOrCreateRecap(ctx, activeSessionNum);
    prevRecap.endedAt = new Date().toISOString();
    const nextNum = activeSessionNum + 1;
    ctx.state.currentSessionNumber = nextNum;
    const customTitle = String(payload.title || '').trim().slice(0, 120);
    const nextRecap: SessionRecapRecord = {
      sessionNumber: nextNum,
      title: customTitle || `Session #${nextNum}`,
      startedAt: new Date().toISOString(),
    };
    if (!Array.isArray(ctx.state.sessionRecaps)) ctx.state.sessionRecaps = [];
    ctx.state.sessionRecaps.push(nextRecap);
    recordChronicleEvent(ctx.state, {
      sessionNumber: nextNum,
      category: 'session',
      actor: 'Dungeon Master',
      summary: `Opened ${nextRecap.title}.`,
    });
    commitState(ctx);
    return { ok: true, currentSessionNumber: nextNum, recap: nextRecap };
  }

  if (sub === 'save_narrative') {
    const recap = getOrCreateRecap(ctx, targetSessionNum);
    if (payload.title !== undefined) {
      recap.title = String(payload.title).trim().slice(0, 120) || `Session #${targetSessionNum}`;
    }
    if (payload.directorNotes !== undefined) {
      recap.directorNotes = String(payload.directorNotes).slice(0, 4000);
    }
    if (payload.generatedNarrative !== undefined) {
      recap.generatedNarrative = String(payload.generatedNarrative).slice(0, 40000);
    }
    commitState(ctx);
    return { ok: true, recap };
  }

  if (sub === 'generate_narrative') {
    const recap = getOrCreateRecap(ctx, targetSessionNum);
    if (payload.title !== undefined) {
      recap.title = String(payload.title).trim().slice(0, 120) || recap.title;
    }
    const directorNotes =
      payload.directorNotes !== undefined ? String(payload.directorNotes).slice(0, 4000) : recap.directorNotes;
    recap.directorNotes = directorNotes;

    try {
      const { narrative, modelUsed } = await generateLitRpgChapter({
        state: ctx.state,
        sessionNumber: targetSessionNum,
        directorNotes,
        model: payload.model ? String(payload.model) : undefined,
        mode: payload.mode === 'local' ? 'local' : 'ai',
      });
      recap.generatedNarrative = narrative;
      recap.modelUsed = modelUsed;
      recap.generatedAt = new Date().toISOString();
      commitState(ctx);
      return { ok: true, recap };
    } catch (err) {
      return {
        status: 400,
        error: err instanceof Error ? err.message : 'Failed to generate LitRPG narrative.',
      };
    }
  }

  if (sub === 'export_google_doc') {
    const recap = getOrCreateRecap(ctx, targetSessionNum);
    if (payload.title !== undefined) {
      recap.title = String(payload.title).trim().slice(0, 120) || recap.title;
    }
    const markdown = String(payload.markdown ?? recap.generatedNarrative ?? '').trim();
    if (!markdown) {
      return { status: 400, error: 'Generate or write a narrative chapter before exporting.' };
    }
    recap.generatedNarrative = markdown;

    const includeActionLog = Boolean(payload.includeActionLog);
    const appendix = includeActionLog ? formatSessionActionLogAppendix(ctx.state, targetSessionNum) : '';
    const exportMarkdown = appendix ? `${markdown}\n${appendix}` : markdown;

    const partyNames = Object.values(ctx.state.characters || {}).map((c) => c.name);
    try {
      const result = await exportChapterToGoogleDoc({
        sessionNumber: targetSessionNum,
        title: recap.title,
        markdown: exportMarkdown,
        partyNames,
      });
      recap.exportedAt = new Date().toISOString();
      recap.exportedDocUrl = result.docUrl;
      commitState(ctx);
      return { ok: true, recap, docUrl: result.docUrl, appendedBlocks: result.appendedBlocks };
    } catch (err) {
      return {
        status: 400,
        error: err instanceof Error ? err.message : 'Failed to export chapter to Google Doc.',
      };
    }
  }

  return { status: 400, error: `Unknown chronicle subAction: ${sub}` };
}
