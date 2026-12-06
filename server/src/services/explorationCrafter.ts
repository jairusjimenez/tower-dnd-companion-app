import { GoogleGenAI } from '@google/genai';
import {
  getFloorThemeLabel,
  scaleMonsterForFloor,
  type BeatEncounterSpec,
  type BestiaryEntry,
  type ChestTier,
  type ExplorationBeatState,
  type ExplorationEdge,
  type ExplorationNode,
  type ExplorationNodeKind,
  type MonsterIconId,
  type NpcEntry,
  type TokenIconId,
} from '../../../shared';

interface WeatherTemplate {
  id: string;
  label: string;
  effectSummary: string;
  ambushMod: number;
  checkMod: number;
}

interface StageNodeCoord {
  x: number;
  y: number;
}

const STAGE_LAYOUTS: Record<number, StageNodeCoord[][]> = {
  5: [
    [{ x: 12, y: 50 }],
    [{ x: 36, y: 50 }],
    [{ x: 62, y: 26 }, { x: 62, y: 74 }],
    [{ x: 88, y: 50 }],
  ],
  6: [
    [{ x: 12, y: 50 }],
    [{ x: 32, y: 50 }],
    [{ x: 52, y: 24 }, { x: 52, y: 76 }],
    [{ x: 72, y: 50 }],
    [{ x: 88, y: 50 }],
  ],
  7: [
    [{ x: 12, y: 50 }],
    [{ x: 28, y: 50 }],
    [{ x: 49, y: 24 }, { x: 49, y: 76 }],
    [{ x: 70, y: 28 }, { x: 70, y: 72 }],
    [{ x: 88, y: 50 }],
  ],
  8: [
    [{ x: 12, y: 50 }],
    [{ x: 26, y: 50 }],
    [{ x: 44, y: 24 }, { x: 44, y: 76 }],
    [{ x: 62, y: 28 }, { x: 62, y: 72 }],
    [{ x: 76, y: 50 }],
    [{ x: 88, y: 50 }],
  ],
  9: [
    [{ x: 12, y: 50 }],
    [{ x: 25, y: 50 }],
    [{ x: 42, y: 22 }, { x: 42, y: 78 }],
    [{ x: 59, y: 30 }, { x: 59, y: 70 }],
    [{ x: 74, y: 24 }, { x: 74, y: 76 }],
    [{ x: 88, y: 50 }],
  ],
  10: [
    [{ x: 12, y: 50 }],
    [{ x: 24, y: 50 }],
    [{ x: 41, y: 24 }, { x: 41, y: 76 }],
    [{ x: 58, y: 20 }, { x: 58, y: 50 }, { x: 58, y: 80 }],
    [{ x: 75, y: 26 }, { x: 75, y: 74 }],
    [{ x: 88, y: 50 }],
  ],
};

function sanitizeAdventurersText(text: string): string {
  return String(text || '')
    .replace(/\bClimbers\b/g, 'Adventurers')
    .replace(/\bclimbers\b/g, 'adventurers')
    .replace(/\bClimber\b/g, 'Adventurer')
    .replace(/\bclimber\b/g, 'adventurer');
}

function getWeatherForBiome(biome: string): WeatherTemplate {
  const b = biome.toLowerCase();
  if (/frost|red_gate/.test(b)) {
    return {
      id: 'biting_gale',
      label: 'Biting Glacial Gale',
      effectSummary: 'Howling frost obscures distant silhouettes (+5% Ambush, -1 check mod).',
      ambushMod: 5,
      checkMod: -1,
    };
  }
  if (/desert|obsidian|elemental_fire|nine_hells|dragon_lair|demon_castle|floor_of_tests/.test(b)) {
    return {
      id: 'ember_wind',
      label: 'Ash & Ember Wind',
      effectSummary: 'Rising heat waves mask movement along the ridge (+8% Ambush, -1 check mod).',
      ambushMod: 8,
      checkMod: -1,
    };
  }
  if (/underworld|shadowfell|underdark|necropolis|shadow_monarch|double_dungeon|floor_of_death/.test(b)) {
    return {
      id: 'gloom_fog',
      label: 'Abyssal Gloom Fog',
      effectSummary: 'Thick twilight clings to the ruins (+10% Ambush, -1 check mod).',
      ambushMod: 10,
      checkMod: -1,
    };
  }
  if (/shinsu_sea|elemental_water|sunken_temple/.test(b)) {
    return {
      id: 'shinsu_drizzle',
      label: 'Shinsu Drizzle',
      effectSummary: 'Charged mist sharpens arcane focus (+0% Ambush, +1 check mod).',
      ambushMod: 0,
      checkMod: 1,
    };
  }
  if (/plains|sky_citadel|astral_sea|star_stream/.test(b)) {
    return {
      id: 'clear_tailwind',
      label: 'Crisp Tailwind',
      effectSummary: 'Clear sightlines along the high trail (-5% Ambush, +1 check mod).',
      ambushMod: -5,
      checkMod: 1,
    };
  }
  if (/forest|feywild|murim_peaks|jeju_nest/.test(b)) {
    return {
      id: 'silver_mist',
      label: 'Silver Canopy Mist',
      effectSummary: 'Low mist curls around ancient roots (+5% Ambush, -1 check mod).',
      ambushMod: 5,
      checkMod: -1,
    };
  }
  return {
    id: 'overcast_calm',
    label: 'Overcast Calm',
    effectSummary: 'Steady tower air with mild haze (+0% Ambush, +0 check mod).',
    ambushMod: 0,
    checkMod: 0,
  };
}

interface ExtractedNoteStop {
  title: string;
  kind: ExplorationNodeKind;
  rawLine: string;
  dmNotes: string[];
}

function toTitleCaseIfAllCaps(text: string): string {
  const letters = text.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 4 && letters === letters.toUpperCase()) {
    return text
      .toLowerCase()
      .replace(/(^|[\s\-–—/(\[])([a-z])/g, (_m, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  }
  return text;
}

function inferStopKind(line: string): ExplorationNodeKind {
  const lower = line.toLowerCase();
  if (/\b(goblin|ambush|bandit|raid|monster|defeat|boss|fight|slay|raider|pig king)\b/.test(lower)) {
    return 'ambush';
  }
  if (/\b(caravan|merchant|king|save|rescue|npc|blacksmith|healer|mercenary|talk|meet|scout)\b/.test(lower)) {
    return 'npc';
  }
  if (/\b(chest|treasure|cache|loot|supply)\b/.test(lower)) {
    return 'chest';
  }
  if (/\b(trap|hazard|curse|poison|collapse|haunted|cliff|bog)\b/.test(lower)) {
    return 'hazard';
  }
  if (/\b(camp|rest|shelter|inn|sanctuary)\b/.test(lower)) {
    return 'camp';
  }
  return 'landmark';
}

function extractStopsFromMultilineNotes(prompt: string): ExtractedNoteStop[] {
  const lines = String(prompt || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');
  if (lines.length < 2) return [];

  const stopRe = /^(?:(\s*)(?:(?:\d+(?:st|nd|rd|th)?\s+encounter\s*[:\-–—]?|\d+[.)]|[\-\*•])\s+)(.+))$/i;
  const stops: Array<ExtractedNoteStop & { indent: number }> = [];

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const indent = rawLine.replace(/\t/g, '  ').match(/^(\s*)/)?.[1]?.length ?? 0;
    const match = rawLine.match(stopRe);
    if (match) {
      const cleanedTitle = sanitizeAdventurersText(toTitleCaseIfAllCaps(match[2].trim())).slice(0, 56);
      if (cleanedTitle) {
        stops.push({
          title: cleanedTitle,
          kind: inferStopKind(match[2]),
          rawLine: match[2].trim(),
          dmNotes: [],
          indent,
        });
      }
      continue;
    }

    // Attach indented sub-lines (e.g. "WARRIOR JOB UNLOCKED", "BLACKSMITH UNLOCKED") to the previous stop
    const prev = stops[stops.length - 1];
    if (prev && indent > prev.indent) {
      const noteText = sanitizeAdventurersText(rawLine.trim());
      if (noteText) prev.dmNotes.push(noteText);
    }
  }

  return stops.map(({ indent: _indent, ...rest }) => rest);
}

function inferEndpointLabels(
  prompt: string,
  floor: number,
  themeLabel: string,
  explicitOrigin?: string,
  explicitDest?: string,
): { originLabel: string; destinationLabel: string } {
  const fromMatch = prompt.match(/\bfrom\s+([A-Z][A-Za-z0-9'\s-]{2,28}?)\s+to\s+([A-Z][A-Za-z0-9'\s-]{2,28})/i);
  const shortTheme = themeLabel.split('(')[0].trim();
  const isAreaExplore = !fromMatch && /\b(surrounding area|settlement|explore the|outskirts|encounters unlocked)\b/i.test(prompt);
  const defaultOrigin = isAreaExplore ? `${floor}F Settlement Outskirts` : `${floor}F ${shortTheme} Trailhead`;
  const defaultDest = isAreaExplore ? `${floor}F Frontier Overlook` : `${floor}F Sanctuary Gate`;
  const originLabel = sanitizeAdventurersText(
    String(explicitOrigin || fromMatch?.[1] || defaultOrigin).trim().slice(0, 48),
  );
  const destinationLabel = sanitizeAdventurersText(
    String(explicitDest || fromMatch?.[2] || defaultDest).trim().slice(0, 48),
  );
  return { originLabel, destinationLabel };
}

function pickExplorationMonsterSpecs(
  prompt: string,
  floor: number,
  bestiary: BestiaryEntry[],
): BeatEncounterSpec[] {
  const p = prompt.toLowerCase();
  const nonBosses = bestiary.filter((b) => b.category !== 'Boss');
  const pool = nonBosses.length > 0 ? nonBosses : bestiary;

  let chosen = pool.find((entry) =>
    p.split(/[^a-z0-9]+/).some((tok) => tok.length >= 3 && entry.name.toLowerCase().includes(tok)),
  );
  if (!chosen && pool.length > 0) {
    chosen = pool[floor % pool.length] || pool[0];
  }

  const base = chosen
    ? {
        name: chosen.name,
        maxHp: chosen.maxHp,
        ac: chosen.ac,
        dr: chosen.dr,
        attackFormula: chosen.attackFormula,
        damageFormula: chosen.damageFormula,
        rangeSpaces: chosen.rangeSpaces ?? 1,
        iconId: (chosen.iconId || 'goblin') as MonsterIconId,
        attackArea: chosen.attackArea || ('single' as const),
      }
    : {
        name: 'Trail Stalker',
        maxHp: 20,
        ac: 13,
        dr: 0,
        attackFormula: '1d20+4',
        damageFormula: '1d6+2',
        rangeSpaces: 1,
        iconId: 'goblin' as MonsterIconId,
        attackArea: 'single' as const,
      };

  const scaled = scaleMonsterForFloor(base, floor);
  return [1, 2].map((idx) => ({
    name: `${base.name} #${idx}`,
    floor,
    maxHp: scaled.maxHp,
    ac: scaled.ac,
    dr: scaled.dr,
    rangeSpaces: base.rangeSpaces,
    iconId: base.iconId,
    attackArea: base.attackArea,
    attackFormula: scaled.attackFormula,
    damageFormula: scaled.damageFormula,
    startX: null,
    startY: null,
  }));
}

function pickExplorationNpc(prompt: string, floor: number, npcs: NpcEntry[]): NonNullable<ExplorationNode['npc']> {
  const p = prompt.toLowerCase();
  const matched =
    npcs.find((n) => p.includes(n.name.toLowerCase()) || p.includes(n.role.toLowerCase())) || npcs[0];

  if (matched) {
    return {
      name: matched.name,
      npcRole: matched.role,
      iconId: 'npc' as TokenIconId,
      dialogue: sanitizeAdventurersText(matched.dialogue),
      rewardType: 'xp',
      rewardXp: 25 * floor,
      rewardGold: 15 * floor,
      rewardClaimed: false,
    };
  }

  return {
    name: 'Wandering Cartographer',
    npcRole: 'Scout',
    iconId: 'npc' as TokenIconId,
    dialogue: sanitizeAdventurersText(
      `Stay sharp on ${floor}F, Adventurers. I marked the safest passes I could find before the mist rolled in.`,
    ),
    rewardType: 'xp',
    rewardXp: 25 * floor,
    rewardGold: 15 * floor,
    rewardClaimed: false,
  };
}

function pickIntermediateKinds(intermediateCount: number, prompt: string): ExplorationNodeKind[] {
  const p = prompt.toLowerCase();
  const wantsNpc = /\b(npc|merchant|guide|scout|traveler|caravan|hermit)\b/.test(p);
  const wantsHazard = /\b(hazard|trap|chasm|poison|bog|cliff|storm|spike)\b/.test(p);
  const wantsChest = /\b(chest|vault|cache|treasure|relic|loot)\b/.test(p);

  const primaryLandmark: ExplorationNodeKind = wantsNpc ? 'npc' : 'landmark';
  const secondaryDiscovery: ExplorationNodeKind = wantsNpc ? 'landmark' : 'npc';
  const primaryResupply: ExplorationNodeKind = wantsChest ? 'chest' : 'camp';
  const secondaryResupply: ExplorationNodeKind = wantsChest ? 'camp' : 'chest';
  const secondDanger: ExplorationNodeKind = wantsHazard ? 'hazard' : 'ambush';
  const extraDanger: ExplorationNodeKind = wantsHazard ? 'ambush' : 'hazard';

  if (intermediateCount <= 3) {
    return ['crossroads', primaryLandmark, primaryResupply];
  }
  if (intermediateCount === 4) {
    return ['crossroads', primaryLandmark, primaryResupply, secondDanger];
  }
  if (intermediateCount === 5) {
    return ['crossroads', primaryLandmark, primaryResupply, secondDanger, secondaryResupply];
  }

  const base: ExplorationNodeKind[] = [
    'crossroads',
    primaryLandmark,
    primaryResupply,
    secondDanger,
    secondaryDiscovery,
    secondaryResupply,
  ];
  const extras: ExplorationNodeKind[] = ['landmark', extraDanger === 'hazard' ? 'chest' : 'landmark'];
  while (base.length < intermediateCount) {
    base.push(extras[(base.length - 6) % extras.length]);
  }
  return base.slice(0, intermediateCount);
}

function buildStageEdges(stageNodeIds: string[][], nodesById: Map<string, ExplorationNode>): ExplorationEdge[] {
  const edges: ExplorationEdge[] = [];
  const seen = new Set<string>();

  const addEdge = (fromId: string, toId: string) => {
    const key = `${fromId}->${toId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const toNode = nodesById.get(toId);
    let danger: ExplorationEdge['danger'] = 'normal';
    if (toNode?.kind === 'ambush' || toNode?.kind === 'hazard') danger = 'perilous';
    else if (toNode?.kind === 'camp' || toNode?.kind === 'npc') danger = 'safe';

    const labelMap: Partial<Record<ExplorationNodeKind, string>> = {
      ambush: 'Shadowed Gorge',
      hazard: 'Cracked Ledge',
      camp: 'Sheltered Hollow',
      landmark: 'Ancient Causeway',
      npc: 'Lantern Path',
      chest: 'Forgotten Spur',
      destination: 'Final Ascent',
    };
    edges.push({
      from: fromId,
      to: toId,
      danger,
      ...(toNode && labelMap[toNode.kind] ? { label: labelMap[toNode.kind] } : {}),
    });
  };

  for (let s = 0; s < stageNodeIds.length - 1; s++) {
    const cur = stageNodeIds[s];
    const nxt = stageNodeIds[s + 1];
    for (let i = 0; i < cur.length; i++) {
      const targetIdx = Math.min(nxt.length - 1, Math.floor((i * nxt.length) / cur.length));
      addEdge(cur[i], nxt[targetIdx]);
      if (nxt.length > 1 && i === 0 && cur.length === 1) {
        for (const nid of nxt) addEdge(cur[0], nid);
      } else if (nxt.length > 1 && s === 2 && i === 0 && nxt.length >= 2) {
        addEdge(cur[0], nxt[1]);
      }
    }
    for (let j = 0; j < nxt.length; j++) {
      const hasIncoming = cur.some((cid) => seen.has(`${cid}->${nxt[j]}`));
      if (!hasIncoming) {
        const srcIdx = Math.min(cur.length - 1, Math.floor((j * cur.length) / nxt.length));
        addEdge(cur[srcIdx], nxt[j]);
      }
    }
  }

  return edges;
}

function buildIntermediateNode(opts: {
  id: string;
  x: number;
  y: number;
  kind: ExplorationNodeKind;
  floor: number;
  themeLabel: string;
  prompt: string;
  bestiary: BestiaryEntry[];
  npcs: NpcEntry[];
  idx: number;
}): ExplorationNode {
  const { id, x, y, kind, floor, themeLabel, prompt, bestiary, npcs, idx } = opts;
  const dc = 11 + floor;
  const shortTheme = themeLabel.split('(')[0].trim();

  switch (kind) {
    case 'crossroads':
      return {
        id,
        x,
        y,
        kind: 'crossroads',
        title: `${shortTheme} Crossroads`,
        description: sanitizeAdventurersText(
          `Worn trail markers split ahead through ${shortTheme}, offering Adventurers a choice of routes.`,
        ),
        dmNote: 'Forking trail; elevated Threat may trigger a random encounter.',
        visited: false,
        revealed: false,
        resolved: false,
      };
    case 'landmark': {
      const landmarkTypes: Array<NonNullable<ExplorationNode['landmarkType']>> = ['shrine', 'ruins', 'waystone', 'overlook', 'altar'];
      const landmarkType = landmarkTypes[idx % landmarkTypes.length];
      const checkStat = landmarkType === 'overlook' ? 'PER' : 'INT';
      return {
        id,
        x,
        y,
        kind: 'landmark',
        title: `Ancient ${landmarkType.charAt(0).toUpperCase() + landmarkType.slice(1)}`,
        description: sanitizeAdventurersText(
          `Carved Tower glyphs pulse faintly along a weathered ${landmarkType} beside the trail.`,
        ),
        dmNote: `${checkStat} DC ${dc} grants floor-scaled Gold, XP, and +1 Favor.`,
        visited: false,
        revealed: false,
        resolved: false,
        landmarkType,
        checkStat,
        checkDc: dc,
        rewardGold: 20 * floor,
        rewardXp: 25 * floor,
        rewardFavor: 1,
      };
    }
    case 'npc': {
      const npc = pickExplorationNpc(prompt, floor, npcs);
      return {
        id,
        x,
        y,
        kind: 'npc',
        title: `${npc.name}'s Camp`,
        description: sanitizeAdventurersText(
          `${npc.name} (${npc.npcRole}) waves a lantern from a sheltered alcove along the trail.`,
        ),
        dmNote: `Adventurers may speak with or recruit ${npc.name} into their active Settlement.`,
        visited: false,
        revealed: false,
        resolved: false,
        npc,
      };
    }
    case 'camp':
      return {
        id,
        x,
        y,
        kind: 'camp',
        title: 'Sheltered Campfire',
        description: sanitizeAdventurersText(
          'Dry stone overhangs shield a quiet firepit where Adventurers can catch their breath.',
        ),
        dmNote: 'Single Short Rest: restores 50% HP/MP, clears debuffs, and lowers Threat by 15.',
        visited: false,
        revealed: false,
        resolved: false,
      };
    case 'chest': {
      const chestTier: ChestTier = floor >= 6 ? 'Rare' : floor >= 2 ? 'Uncommon' : 'Common';
      return {
        id,
        x,
        y,
        kind: 'chest',
        title: `${chestTier} Trail Cache`,
        description: sanitizeAdventurersText(
          'Half-buried beneath cracked flagstones rests a reinforced supply coffer.',
        ),
        dmNote: `Contains ${chestTier} chest loot scaled to ${floor}F.`,
        visited: false,
        revealed: false,
        resolved: false,
        chestTier,
      };
    }
    case 'hazard':
      return {
        id,
        x,
        y,
        kind: 'hazard',
        title: 'Collapsing Trail Ledge',
        description: sanitizeAdventurersText(
          'Loose scree and whistling vents threaten any Adventurer crossing carelessly.',
        ),
        dmNote: `AGI DC ${dc} to cross cleanly; failure inflicts minor floor damage and +8 Threat.`,
        visited: false,
        revealed: false,
        resolved: false,
        checkStat: 'AGI',
        checkDc: dc,
      };
    case 'ambush':
    default: {
      const encounterSpecs = pickExplorationMonsterSpecs(prompt, floor, bestiary);
      return {
        id,
        x,
        y,
        kind: 'ambush',
        title: 'Shadowed Chokepoint',
        description: sanitizeAdventurersText(
          'Scuffed tracks and sudden silence betray predators lying in wait along the pass.',
        ),
        dmNote: `Ambush staged with ${encounterSpecs.map((e) => e.name).join(', ')}.`,
        visited: false,
        revealed: false,
        resolved: false,
        encounterSpecs,
        ambushTierOverride: 'auto',
      };
    }
  }
}

async function tryGeminiExplorationPolish(opts: {
  prompt: string;
  floor: number;
  themeLabel: string;
  originLabel: string;
  destinationLabel: string;
}): Promise<{ title?: string; narration?: string } | null> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = (process.env.GEMINI_CHRONICLE_MODEL || 'gemini-4-hydrogen').trim();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 4500);
    });
    const call = ai.interactions
      .create({
        model,
        system_instruction:
          'You design tabletop RPG Exploration Trails for "The Tower". Return strictly valid JSON: {"title":"<floor>F • Short Trail Title","narration":"1-2 vivid sentences introducing the journey to Adventurers."}. Always call players "Adventurers" (never "Climbers").',
        input: `Floor: ${opts.floor}F (${opts.themeLabel})\nOrigin: ${opts.originLabel}\nDestination: ${opts.destinationLabel}\nDM Prompt: "${opts.prompt || 'Chart a perilous trail across the floor.'}"`,
        store: false,
      })
      .catch(() => null);
    const interaction = await Promise.race([call, timeout]);
    if (timer) clearTimeout(timer);
    if (!interaction || !('output_text' in interaction)) return null;
    const raw = (interaction.output_text || '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as { title?: string; narration?: string };
    return {
      title: parsed.title ? sanitizeAdventurersText(String(parsed.title).trim().slice(0, 80)) : undefined,
      narration: parsed.narration ? sanitizeAdventurersText(String(parsed.narration).trim().slice(0, 420)) : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Procedurally crafts a connected 5-10 node Exploration trail with biome-matched weather,
 * floor-scaled encounters/landmarks/NPCs/chests, and optional Gemini title/narration polish.
 */
export async function manifestExplorationBeat(opts: {
  prompt: string;
  floor: number;
  biome?: string;
  originLabel?: string;
  destinationLabel?: string;
  nodeCount?: number;
  bestiary: BestiaryEntry[];
  npcs: NpcEntry[];
  skipAi?: boolean;
}): Promise<{
  exploration: ExplorationBeatState;
  title: string;
  narration: string;
  xpReward: number;
  usedAi: boolean;
}> {
  const floor = Math.max(1, Math.min(100, Math.trunc(Number(opts.floor) || 1)));
  const cleanPrompt = String(opts.prompt || '').trim().slice(0, 4000);
  const shortPromptSummary = cleanPrompt
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' — ')
    .slice(0, 180);
  const extractedStops = extractStopsFromMultilineNotes(cleanPrompt);
  const biome = String(opts.biome || 'forest').trim() || 'forest';
  const themeLabel = getFloorThemeLabel(biome);
  const autoCount =
    extractedStops.length >= 2 ? Math.max(5, Math.min(10, extractedStops.length + 2)) : 7;
  const nodeCount = Math.max(
    5,
    Math.min(10, Math.trunc(Number(opts.nodeCount ?? autoCount) || autoCount)),
  );

  const { originLabel, destinationLabel } = inferEndpointLabels(
    cleanPrompt,
    floor,
    themeLabel,
    opts.originLabel,
    opts.destinationLabel,
  );
  const weather = getWeatherForBiome(biome);
  const stages = STAGE_LAYOUTS[nodeCount] || STAGE_LAYOUTS[7];
  const intermediateKinds = pickIntermediateKinds(nodeCount - 2, cleanPrompt);

  const nodes: ExplorationNode[] = [];
  const stageNodeIds: string[][] = [];
  const nodesById = new Map<string, ExplorationNode>();
  let intermediateIdx = 0;

  for (let s = 0; s < stages.length; s++) {
    const stageIds: string[] = [];
    for (let i = 0; i < stages[s].length; i++) {
      const coord = stages[s][i];
      let node: ExplorationNode;
      if (s === 0) {
        node = {
          id: 'node-origin',
          x: coord.x,
          y: coord.y,
          kind: 'origin',
          title: originLabel,
          description: sanitizeAdventurersText(
            `Adventurers gather at ${originLabel} before venturing into ${themeLabel}.`,
          ),
          dmNote: 'Starting trailhead; safe departure point.',
          visited: true,
          revealed: true,
          resolved: true,
        };
      } else if (s === stages.length - 1) {
        node = {
          id: 'node-dest',
          x: coord.x,
          y: coord.y,
          kind: 'destination',
          title: destinationLabel,
          description: sanitizeAdventurersText(
            `The trail culminates at ${destinationLabel}, marking the end of this expedition leg.`,
          ),
          dmNote: 'Journey destination; complete the journey here for XP.',
          visited: false,
          revealed: true,
          resolved: false,
        };
      } else {
        const stop = extractedStops[intermediateIdx];
        const kind = stop ? stop.kind : intermediateKinds[intermediateIdx] || 'landmark';
        node = buildIntermediateNode({
          id: `node-${intermediateIdx + 1}`,
          x: coord.x,
          y: coord.y,
          kind,
          floor,
          themeLabel,
          prompt: stop ? `${stop.rawLine} ${stop.dmNotes.join(' ')}` : cleanPrompt,
          bestiary: opts.bestiary || [],
          npcs: opts.npcs || [],
          idx: intermediateIdx,
        });
        if (stop) {
          node.title = stop.title;
          node.description = sanitizeAdventurersText(
            `Waypoint: ${stop.title}. Adventurers investigate the area along the ${themeLabel.split('(')[0].trim().toLowerCase()} path.`,
          );
          if (stop.dmNotes.length > 0) {
            node.dmNote = sanitizeAdventurersText(
              `Unlocks / DM Notes: ${stop.dmNotes.join(' • ')}${node.dmNote ? ` (${node.dmNote})` : ''}`,
            ).slice(0, 320);
          }
        }
        intermediateIdx += 1;
      }
      nodes.push(node);
      nodesById.set(node.id, node);
      stageIds.push(node.id);
    }
    stageNodeIds.push(stageIds);
  }

  const edges = buildStageEdges(stageNodeIds, nodesById);
  const exploration: ExplorationBeatState = {
    originLabel,
    destinationLabel,
    biome,
    weather,
    pace: 'normal',
    threat: 10,
    currentNodeId: 'node-origin',
    previousNodeId: null,
    destinationNodeId: 'node-dest',
    nodes,
    edges,
    partyRoles: {},
    moveVotes: {},
    activeSkirmish: null,
    pendingHighThreatAmbush: null,
    travelLog: [],
  };

  let title = sanitizeAdventurersText(`${floor}F • ${originLabel} to ${destinationLabel}`).slice(0, 80);
  let narration = shortPromptSummary
    ? sanitizeAdventurersText(
        `Adventurers set out from ${originLabel} toward ${destinationLabel} through ${themeLabel}: ${shortPromptSummary}.`,
      ).slice(0, 420)
    : sanitizeAdventurersText(
        `Adventurers depart ${originLabel} toward ${destinationLabel} under ${weather.label} across ${themeLabel}.`,
      ).slice(0, 420);
  let usedAi = false;

  if (!opts.skipAi) {
    const polish = await tryGeminiExplorationPolish({
      prompt: cleanPrompt,
      floor,
      themeLabel,
      originLabel,
      destinationLabel,
    });
    if (polish) {
      usedAi = true;
      if (polish.title) title = polish.title;
      if (polish.narration) narration = polish.narration;
    }
  }

  return {
    exploration,
    title,
    narration,
    xpReward: 80 + floor * 40,
    usedAi,
  };
}
