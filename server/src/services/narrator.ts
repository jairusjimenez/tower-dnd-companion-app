import { GoogleGenAI } from '@google/genai';
import type { GameState, SessionChronicleEntry } from '../../../shared';

export const TOWER_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1fY8URu1zmJKB6sKNtDza-V0fNsGdFRNW?usp=sharing';
export const TOWER_CHRONICLE_DOC_ID = '1uBWEitKlPfFP_Z5tmSYKqRzuForlwv1tgnnS6lyAK6U';
export const TOWER_CHRONICLE_DOC_URL =
  'https://docs.google.com/document/d/1uBWEitKlPfFP_Z5tmSYKqRzuForlwv1tgnnS6lyAK6U/edit';
export const DEFAULT_CHRONICLE_MODEL = 'gemini-4-hydrogen';
const FALLBACK_CHRONICLE_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash'];

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function buildLocalLitRpgDraft(
  state: GameState,
  sessionNumber: number,
  directorNotes?: string,
): string {
  const entries = getSessionEntries(state, sessionNumber);
  const chars = Object.values(state.characters || {});
  const recap = (state.sessionRecaps || []).find((r) => r.sessionNumber === sessionNumber);
  const title = recap?.title || `Session #${sessionNumber}`;
  const partyNames = chars.map((c) => `${c.name} (Lv ${c.level} ${c.className || 'Adventurer'})`).join(', ') || 'the Adventurers';

  const lines: string[] = [
    `# ${title}`,
    '',
    `> **[SYSTEM ANNOUNCEMENT — SESSION #${sessionNumber} ARCHIVE]**`,
    `> Welcome back to the Tower, Adventurers (${partyNames}). The Star Stream has compiled ${entries.length} verified moments of glory, chaos, and questionable decision-making.`,
    '',
    '## Act I — Into the Floor',
    `The session opened with ${partyNames} stepping into the next stretch of the Tower.`,
  ];

  if (directorNotes && directorNotes.trim()) {
    lines.push(
      '',
      '## Director Highlights',
      ...directorNotes
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => `> **[NEW ACHIEVEMENT!]** ${l}`),
    );
  }

  const combatEvents = entries.filter((e) => e.category === 'combat' || e.category === 'spell');
  const lootEvents = entries.filter((e) => e.category === 'loot');
  const storyEvents = entries.filter((e) => e.category === 'story' || e.category === 'dm_note' || e.category === 'session');

  if (storyEvents.length > 0) {
    lines.push('', '## Act II — Encounters & Table Talk');
    for (const ev of storyEvents) {
      lines.push(`- **[${ev.floor}F]** ${ev.summary}`);
    }
  }

  if (combatEvents.length > 0) {
    lines.push('', '## Act III — Blood, Steel & Chaos');
    for (const ev of combatEvents) {
      lines.push(`- **[${ev.floor}F]** ${ev.summary}`);
    }
    lines.push(
      '',
      '> **[SYSTEM COMMENTARY]**',
      `> Against all statistical probability, the Adventurers survived ${combatEvents.length} combat beat moments without accidentally vaporizing themselves.`,
    );
  }

  if (lootEvents.length > 0) {
    lines.push('', '## Spoils of the Tower');
    for (const ev of lootEvents) {
      lines.push(`> **[LOOT ACQUIRED]** ${ev.summary}`);
    }
  }

  return lines.join('\n');
}

const DCC_SYSTEM_INSTRUCTION = `You are the Tower System AI and Literary LitRPG Narrator chronicling a live tabletop session of "The Tower" (D&D + Korean Manhwa Tower RPG).

STYLE & VOICE:
- Write like an unhinged, darkly hilarious, razor-sharp LitRPG novel chapter in the spirit of *Dungeon Crawler Carl* — vivid ensemble 3rd-person action prose punctuated by theatrical, unhinged, sarcastic Tower System AI callouts.
- Always refer to players as **Adventurers** (never "Climbers").
- Keep prose punchy, cinematic, and deeply readable (1,200–2,400 words). Use short scene headers (\`## Scene Title\`) to pace the chapter cleanly.
- Format every Tower System AI interruption as a Markdown blockquote starting with \`> \` so the Google Doc exporter turns it into a shaded System Box, e.g.:
  > **[NEW ACHIEVEMENT! Friendly Fire Enthusiast!]**
  > Congratulations on shooting your own teammate in the back of the head! That takes a special kind of situational blindness. Reward: Eternal shame and a slightly damp quiver.
  or \`> **[SYSTEM ANNOUNCEMENT]**\` / \`> **[LOOT ACQUIRED]**\`.

STRICT FACTUAL FIDELITY:
- ONLY narrate events, rolls, crits, misses, fumbles, spells, NPCs, loot, choices, and table notes present in the Session Chronicle or DM Director's Notes.
- NEVER invent character deaths, fake loot, fake spells, or made-up plot twists that did not happen.
- Dramatize the real numbers and moments (Nat 20s, Nat 1s, ARCANE INVERSIONS where an Adventurer tried to craft a heal/utility spell and got a violent damage spell instead, friendly fire, cover penalties, Parry/Block/Dodge clashes, chaotic gear swaps or potion chugs, Q&A decisions) faithfully and hilariously.`;

export function getSessionEntries(state: GameState, sessionNumber: number): SessionChronicleEntry[] {
  return (state.sessionChronicle || []).filter((e) => e.sessionNumber === sessionNumber);
}

export function formatSessionActionLogAppendix(state: GameState, sessionNumber: number): string {
  const entries = getSessionEntries(state, sessionNumber);
  if (entries.length === 0) return '';
  const lines: string[] = [
    '',
    '---',
    '',
    `## Appendix: Raw Session #${sessionNumber} Action Log (${entries.length} Events)`,
  ];
  for (const e of entries) {
    const time = e.timestamp.slice(11, 19);
    const ctxTag = e.beatTitle ? `[${e.floor}F • ${e.beatTitle}]` : `[${e.floor}F]`;
    lines.push(`- \`${time}\` ${ctxTag} **(${e.category.toUpperCase()})** ${e.summary}`);
    if (e.details) lines.push(`  > ${e.details.replace(/\r?\n/g, ' ')}`);
  }
  return lines.join('\n');
}

export function formatSessionChronicleMarkdown(
  state: GameState,
  sessionNumber: number,
  directorNotes?: string,
): string {
  const entries = getSessionEntries(state, sessionNumber);
  const chars = Object.values(state.characters || {});
  const recap = (state.sessionRecaps || []).find((r) => r.sessionNumber === sessionNumber);
  const title = recap?.title || `Session #${sessionNumber}`;

  const lines: string[] = [
    `# ${title}`,
    `- **Campaign:** ${state.session?.title || 'Tower Campaign'}`,
    `- **Date:** ${(recap?.startedAt || new Date().toISOString()).slice(0, 10)}`,
    `- **Party:** ${chars.map((c) => `${c.name} (Lv ${c.level})`).join(', ') || 'No Adventurers'}`,
    '',
  ];

  if (directorNotes && directorNotes.trim()) {
    lines.push('## DM Director Notes', directorNotes.trim(), '');
  }

  lines.push('## Chronological Events');
  if (entries.length === 0) {
    lines.push('_No events recorded yet for this session._');
  } else {
    for (const e of entries) {
      const time = e.timestamp.slice(11, 19);
      const ctxTag = e.beatTitle ? `[${e.floor}F • ${e.beatTitle}]` : `[${e.floor}F]`;
      lines.push(`- \`${time}\` ${ctxTag} **(${e.category.toUpperCase()})** ${e.summary}`);
      if (e.details) lines.push(`  > ${e.details.replace(/\r?\n/g, ' ')}`);
    }
  }
  return lines.join('\n');
}

export async function generateLitRpgChapter({
  state,
  sessionNumber,
  directorNotes,
  model,
  mode = 'ai',
  mockGenerator,
}: {
  state: GameState;
  sessionNumber: number;
  directorNotes?: string;
  model?: string;
  mode?: 'ai' | 'local';
  mockGenerator?: (prompt: string, selectedModel: string) => Promise<string>;
}): Promise<{ narrative: string; modelUsed: string }> {
  const entries = getSessionEntries(state, sessionNumber);
  if (entries.length === 0 && !(directorNotes && directorNotes.trim())) {
    throw new Error(`Session #${sessionNumber} has no recorded events or DM notes yet.`);
  }

  if (mode === 'local') {
    return {
      narrative: buildLocalLitRpgDraft(state, sessionNumber, directorNotes),
      modelUsed: 'tower-local-draft',
    };
  }

  const chars = Object.values(state.characters || {});
  const partyDossier = chars
    .map((c) => {
      const wep = c.equipment?.mainHand?.name || 'Unarmed';
      const passives = (c.passives || []).map((p) => p.name).slice(0, 5).join(', ') || 'None';
      return `- ${c.name}: Lv ${c.level} ${c.race || 'Human'} ${c.className || 'Adventurer'} | HP ${c.hp}/${c.maxHp} | Weapon: ${wep} | Passives: ${passives}`;
    })
    .join('\n');

  const logMd = formatSessionChronicleMarkdown(state, sessionNumber, directorNotes);
  const prompt = [
    'Write the LitRPG novel chapter for this Tower session.',
    '',
    '### Party Dossier',
    partyDossier || 'No registered Adventurers.',
    '',
    '### Session Chronicle Log',
    logMd,
  ].join('\n');

  const selectedModel = String(model || process.env.GEMINI_CHRONICLE_MODEL || DEFAULT_CHRONICLE_MODEL).trim();

  if (mockGenerator) {
    const narrative = await mockGenerator(prompt, selectedModel);
    return { narrative, modelUsed: selectedModel };
  }

  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const candidates = Array.from(new Set([selectedModel, ...FALLBACK_CHRONICLE_MODELS]));
  let lastErr: unknown = null;

  for (let i = 0; i < candidates.length; i++) {
    const candidateModel = candidates[i];
    const timeoutMs = i === 0 ? 55_000 : 30_000;
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: candidateModel,
          system_instruction: DCC_SYSTEM_INSTRUCTION,
          input: prompt,
          store: false,
        }),
        timeoutMs,
        `Gemini (${candidateModel})`,
      );
      const text = (interaction.output_text || '').trim();
      if (!text) {
        throw new Error(`Gemini (${candidateModel}) returned an empty narrative.`);
      }
      return { narrative: text, modelUsed: candidateModel };
    } catch (err) {
      lastErr = err;
    }
  }

  const msg = lastErr instanceof Error ? lastErr.message : 'Gemini narration request failed.';
  throw new Error(`${msg} (Try again in a moment or click "Fast Local Draft" to test Google Doc export.)`);
}

export async function exportChapterToGoogleDoc({
  sessionNumber,
  title,
  markdown,
  partyNames,
  date,
}: {
  sessionNumber: number;
  title: string;
  markdown: string;
  partyNames: string[];
  date?: string;
}): Promise<{ ok: boolean; docUrl: string; appendedBlocks?: number }> {
  const webhookUrl = (process.env.GOOGLE_DOC_WEBHOOK_URL || '').trim();
  const secret = (process.env.GOOGLE_DOC_WEBHOOK_SECRET || '').trim();
  if (!webhookUrl) {
    throw new Error('GOOGLE_DOC_WEBHOOK_URL is not configured on the server.');
  }
  if (!secret) {
    throw new Error('GOOGLE_DOC_WEBHOOK_SECRET is not configured on the server.');
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      secret,
      docId: TOWER_CHRONICLE_DOC_ID,
      folderId: '1fY8URu1zmJKB6sKNtDza-V0fNsGdFRNW',
      sessionNumber,
      title,
      date: date || new Date().toISOString().slice(0, 10),
      partyNames,
      markdown,
    }),
  });

  const rawText = await res.text();
  let parsed: { ok?: boolean; error?: string; docUrl?: string; appendedBlocks?: number } = {};
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(`Webhook returned non-JSON (${res.status}): ${rawText.slice(0, 140)}`);
  }

  if (!res.ok || !parsed.ok) {
    throw new Error(parsed.error || `Google Doc webhook failed with HTTP ${res.status}.`);
  }

  return {
    ok: true,
    docUrl: parsed.docUrl || TOWER_CHRONICLE_DOC_URL,
    appendedBlocks: parsed.appendedBlocks,
  };
}
