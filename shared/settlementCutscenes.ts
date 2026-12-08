import type { PartyNavigationSignal, SettlementTrailFxKind, SettlementVisitorQuestOffer } from './types';

/**
 * Returns true when a party-wide navigation signal is within its 2-minute freshness window,
 * preventing page reloads long after the event from hijacking user navigation.
 */
export function isFreshPartyNavigation(
  nav: PartyNavigationSignal | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!nav || !nav.id || !nav.triggeredAt) return false;
  const ts = Date.parse(nav.triggeredAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= 120_000;
}

export interface SettlementCutscenePreset {
  id: string;
  title: string;
  subtitle: string;
  visitorName: string;
  visitorTitle: string;
  iconId: string;
  trailFx: SettlementTrailFxKind;
  woundedAura: boolean;
  path: Array<{ x: number; y: number }>;
  stepMs: number;
  factionTag?: string;
  dialogue: string[];
  questOffer?: SettlementVisitorQuestOffer;
}

const DEFAULT_GATE_TO_CAMP_PATH: Array<{ x: number; y: number }> = [
  { x: 8, y: 10 },
  { x: 8, y: 9 },
  { x: 8, y: 8 },
  { x: 8, y: 7 },
];

export const SETTLEMENT_CUTSCENE_PRESETS: SettlementCutscenePreset[] = [
  {
    id: 'bloodied_mercenary',
    title: 'A Bloodied Stranger at the Gate',
    subtitle: 'Footsteps falter at the South Gate—crimson droplets darken the clearing...',
    visitorName: 'Bloodied Mercenary',
    visitorTitle: 'Wounded Survivor',
    iconId: 'knight',
    trailFx: 'blood_drips',
    woundedAura: true,
    path: DEFAULT_GATE_TO_CAMP_PATH.map((pt) => ({ ...pt })),
    stepMs: 340,
    factionTag: 'The Corruption',
    dialogue: [
      "Wait... please... don't shut the gate. I barely made it out of the valley...",
      'My town—my entire village—was overrun in a single night. Beasts that used to flee from torches came crawling out of the fog with black veins and hollow, weeping eyes.',
      "The scholars who fell first called it 'The Corruption'. It's spreading down from somewhere deeper in the Tower. If someone doesn't stop it at the source, your new settlement will be next.",
    ],
    questOffer: {
      title: 'The Dark Journey',
      summary:
        "Answer the Bloodied Mercenary's plea, aid the haunted town, and identify where The Corruption is coming from.",
      factionTag: 'The Corruption',
      objectives: [
        'Speak with the Bloodied Mercenary and learn about the haunted town',
        'Travel to the haunted town',
        'Identify where the Corruption is coming from',
      ],
      xpReward: 250,
      goldReward: 100,
      favorReward: 1,
    },
  },
  {
    id: 'corrupted_omen',
    title: 'Violet Miasma at the Threshold',
    subtitle: 'A chilling mist coils past the perimeter wall as a veiled harbinger approaches the campfire...',
    visitorName: 'Veiled Harbinger',
    visitorTitle: 'Omen of the Spire',
    iconId: 'eye',
    trailFx: 'corruption_mist',
    woundedAura: false,
    path: DEFAULT_GATE_TO_CAMP_PATH.map((pt) => ({ ...pt })),
    stepMs: 300,
    factionTag: 'The Corruption',
    dialogue: [
      'Adventurers... do you feel the air turning bitter around your hearth?',
      'A dark pulse ripples down from the upper floors. Where the miasma gathers, beasts lose their fear and old wards begin to rot.',
      'Heed the warning before the mist settles over your settlement—trace the Corruption to its source.',
    ],
    questOffer: {
      title: 'Echoes of the Miasma',
      summary: 'Investigate the violet corruption mist drifting toward the settlement and uncover its origin.',
      factionTag: 'The Corruption',
      objectives: [
        'Question the Veiled Harbinger about the corruption mist',
        'Scout the outer perimeter for tainted tracks',
        'Trace the Corruption signal deeper into the Tower',
      ],
      xpReward: 250,
      goldReward: 100,
      favorReward: 1,
    },
  },
  {
    id: 'urgent_messenger',
    title: 'Ember-Singed Royal Courier',
    subtitle: 'Cinders scatter across the clearing as an urgent courier sprints through the South Gate...',
    visitorName: 'Royal Courier',
    visitorTitle: 'Dispatched Envoy',
    iconId: 'scroll',
    trailFx: 'embers',
    woundedAura: false,
    path: DEFAULT_GATE_TO_CAMP_PATH.map((pt) => ({ ...pt })),
    stepMs: 220,
    dialogue: [
      'Adventurers! Make way—I carry a sealed dispatch straight from the allied court!',
      'Smoke rises along the border road, and the garrison is stretched thin holding the pass.',
      'The crown asks your vanguard to muster at once and answer this summons.',
    ],
    questOffer: {
      title: 'Urgent Royal Summons',
      summary: 'Respond to the ember-singed dispatch delivered to your settlement and aid the allied crown.',
      objectives: [
        'Read the sealed dispatch from the Royal Courier',
        'Prepare supplies at the settlement workshops',
        'Rendezvous with the allied vanguard',
      ],
      xpReward: 200,
      goldReward: 100,
      favorReward: 0,
    },
  },
];

/**
 * Looks up a built-in settlement cutscene preset by its unique ID.
 */
export function getCutscenePresetById(presetId: string): SettlementCutscenePreset | undefined {
  return SETTLEMENT_CUTSCENE_PRESETS.find((preset) => preset.id === presetId);
}

const MINOR_TITLE_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to']);

function normalizeCutsceneTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim().replace(/\s+/g, ' ');
  if (!trimmed) return trimmed;
  // Preserve author casing when lowercase letters are already present.
  if (/[a-z]/.test(trimmed)) return trimmed;
  const words = trimmed.split(' ');
  return words
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && idx < words.length - 1 && MINOR_TITLE_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Extracts a Main Quest offer from pasted DM session notes (such as `"THE DARK JOURNEY"`),
 * falling back cleanly to the `bloodied_mercenary` preset offer.
 */
export function buildCutsceneOfferFromNotes(
  rawNotes: string,
  fallback?: SettlementVisitorQuestOffer,
): SettlementVisitorQuestOffer {
  const defaultOffer = getCutscenePresetById('bloodied_mercenary')!.questOffer!;
  const base: SettlementVisitorQuestOffer = fallback
    ? { ...fallback, objectives: [...fallback.objectives] }
    : { ...defaultOffer, objectives: [...defaultOffer.objectives] };

  const text = String(rawNotes || '').trim();
  if (!text) return base;

  let extractedTitle = '';
  const contextualTitleMatch = text.match(
    /(?:main\s+story(?:\s+continues)?|main\s+quest|quest(?:\s+title)?|title)\s*[:\-—]*\s*["“']([^"”'\n]{3,80})["”']/i,
  );
  if (contextualTitleMatch?.[1]) {
    extractedTitle = normalizeCutsceneTitle(contextualTitleMatch[1]);
  } else {
    const quoteMatches = Array.from(text.matchAll(/["“]([^"”\n]{3,80})["”]/g));
    const candidate = quoteMatches.find((m) => !/^the\s+corruption$/i.test(m[1].trim()));
    if (candidate?.[1]) {
      extractedTitle = normalizeCutsceneTitle(candidate[1]);
    }
  }

  let extractedFaction = base.factionTag;
  const explicitFactionMatch = text.match(/\bfaction(?:\s+tag)?\s*[:\-]\s*([^\n;]+)/i);
  if (explicitFactionMatch?.[1]?.trim()) {
    extractedFaction = normalizeCutsceneTitle(explicitFactionMatch[1].trim().replace(/^["“']|["”']$/g, ''));
  } else if (/\b(?:the\s+)?corruption\b/i.test(text)) {
    extractedFaction = 'The Corruption';
  }

  const explicitObjectives: string[] = [];
  for (const match of text.matchAll(/^\s*(?:[-*•]\s*)?(?:objective|goal)\s*[:\-]\s*(.+)$/gim)) {
    const line = normalizeCutsceneTitle(match[1].trim());
    if (line && !explicitObjectives.some((o) => o.toLowerCase() === line.toLowerCase())) {
      explicitObjectives.push(line);
    }
  }

  const hasCorruptionObjective = /identify\s+where\s+(?:the\s+)?corruption\s+is\s+coming\s+from/i.test(text);
  const corruptionObjectiveText = 'Identify where the Corruption is coming from';

  let finalObjectives = [...base.objectives];
  if (explicitObjectives.length > 0) {
    finalObjectives = explicitObjectives;
    if (
      hasCorruptionObjective &&
      !finalObjectives.some((o) => o.toLowerCase() === corruptionObjectiveText.toLowerCase())
    ) {
      finalObjectives.push(corruptionObjectiveText);
    }
  } else if (hasCorruptionObjective) {
    const alreadyHas = finalObjectives.some((o) => o.toLowerCase() === corruptionObjectiveText.toLowerCase());
    if (!alreadyHas) {
      finalObjectives = [...finalObjectives, corruptionObjectiveText];
    }
  }

  return {
    ...base,
    title: extractedTitle || base.title,
    factionTag: extractedFaction,
    objectives: finalObjectives,
  };
}
