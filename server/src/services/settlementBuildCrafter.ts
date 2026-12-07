import type {
  SettlementBuildProject,
  SettlementBuildState,
  SettlementBuildingType,
} from '../../../shared/index';

export interface CraftSettlementBuildOptions {
  prompt?: string;
  floor?: number;
  settlementName?: string;
  projects?: Array<Partial<SettlementBuildProject>>;
  ambushChancePct?: number;
  xpPerAction?: number;
  mobPresetName?: string;
  mobPresetId?: string | null;
}

const DEFAULT_STARTER_PROJECTS: Array<Omit<SettlementBuildProject, 'id' | 'progress' | 'status'>> = [
  {
    name: 'Circular Wall',
    buildingType: 'wall',
    description: 'Fortify the camp perimeter against night raids and Tower prowlers.',
    requiredWork: 6,
  },
  {
    name: 'Resting Station',
    buildingType: 'inn',
    description: 'Build a sheltered camp hearth where Adventurers can recover between expeditions.',
    requiredWork: 4,
  },
  {
    name: 'Religion Spot',
    buildingType: 'shrine',
    description: 'Raise a sacred altar dedicated to the party’s Deity of Choice.',
    requiredWork: 4,
    requiresDeityChoice: true,
  },
];

function cleanProjectTitle(raw: string): string {
  return raw
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(/^(create|build|construct|establish|make)\s+(a|an|the)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyProjectLine(line: string): Omit<SettlementBuildProject, 'id' | 'progress' | 'status'> | null {
  const lower = line.toLowerCase();
  if (!lower.trim()) return null;

  const cleaned = cleanProjectTitle(line);
  if (!cleaned) return null;

  if (/\b(wall|palisade|fence|gate|fortif|rampart|barricade)\b/i.test(lower)) {
    return {
      name: /wall|palisade|gate/i.test(cleaned) ? toTitleCase(cleaned) : 'Circular Wall',
      buildingType: 'wall',
      description: 'Fortify the camp perimeter against night raids and Tower prowlers.',
      requiredWork: 6,
    };
  }
  if (/\b(rest(ing)?\s*station|inn|tavern|shelter|campfire|hearth|bunk)\b/i.test(lower)) {
    return {
      name: /rest|inn|shelter|hearth/i.test(cleaned) ? toTitleCase(cleaned) : 'Resting Station',
      buildingType: 'inn',
      description: 'Build a sheltered camp hearth where Adventurers can recover between expeditions.',
      requiredWork: 4,
    };
  }
  if (/\b(religion|shrine|altar|temple|deity|god|chapel|sanctum)\b/i.test(lower)) {
    const requiresDeityChoice = /\b(deity|god|choice|choose|select|patron)\b/i.test(lower) || true;
    const displayName = cleaned.replace(/\s*[-–—]\s*(deity|god)\s+of\s+choice/i, '').trim() || 'Religion Spot';
    return {
      name: toTitleCase(displayName),
      buildingType: 'shrine',
      description: 'Raise a sacred altar dedicated to the party’s Deity of Choice.',
      requiredWork: 4,
      requiresDeityChoice,
    };
  }
  if (/\b(forge|anvil|smithy|blacksmith)\b/i.test(lower)) {
    return {
      name: toTitleCase(cleaned),
      buildingType: 'forge',
      description: 'Set up a working forge and anvil for crafting Tower gear.',
      requiredWork: 5,
    };
  }
  if (/\b(alchemy|alchemist|herbal|potion|apothecary)\b/i.test(lower)) {
    return {
      name: toTitleCase(cleaned),
      buildingType: 'alchemy_lab',
      description: 'Set up brewing tables for restorative vials and tonics.',
      requiredWork: 5,
    };
  }
  if (/\b(arcane|study|library|enchant|mage\s*tower)\b/i.test(lower)) {
    return {
      name: toTitleCase(cleaned),
      buildingType: 'arcane_study',
      description: 'Construct a warded study for enchanting and mana research.',
      requiredWork: 5,
    };
  }
  return null;
}

function toTitleCase(input: string): string {
  return input
    .split(/\s+/)
    .map((word) => {
      if (!word) return '';
      if (/^(of|the|and|a|an|for|to|in)$/i.test(word)) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ')
    .replace(/^[a-z]/, (c) => c.toUpperCase());
}

export function extractSettlementProjectsFromNotes(prompt: string): SettlementBuildProject[] {
  const lines = String(prompt || '')
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);

  const matched: Array<Omit<SettlementBuildProject, 'id' | 'progress' | 'status'>> = [];
  const seenTypes = new Set<SettlementBuildingType>();

  for (const line of lines) {
    const spec = classifyProjectLine(line);
    if (!spec) continue;
    if (seenTypes.has(spec.buildingType)) continue;
    seenTypes.add(spec.buildingType);
    matched.push(spec);
  }

  const chosen = matched.length > 0 ? matched : DEFAULT_STARTER_PROJECTS;
  return chosen.map((item, idx) => ({
    id: `proj-${item.buildingType}-${idx + 1}`,
    name: item.name,
    buildingType: item.buildingType,
    description: item.description,
    requiredWork: Math.max(2, Math.min(20, Number(item.requiredWork) || 4)),
    progress: 0,
    status: 'pending',
    ...(item.requiresDeityChoice ? { requiresDeityChoice: true, chosenDeityId: null, chosenDeityName: null } : {}),
  }));
}

export function craftSettlementBuildState(opts: CraftSettlementBuildOptions = {}): SettlementBuildState {
  const floor = Math.max(1, Number(opts.floor) || 1);
  const prompt = String(opts.prompt || '').slice(0, 4000);

  let projects: SettlementBuildProject[];
  if (Array.isArray(opts.projects) && opts.projects.length > 0) {
    projects = opts.projects.map((p, idx) => {
      const buildingType = (p.buildingType || 'wall') as SettlementBuildingType;
      const requiredWork = Math.max(2, Math.min(20, Number(p.requiredWork) || 4));
      const progress = Math.max(0, Math.min(requiredWork, Number(p.progress) || 0));
      const status =
        progress >= requiredWork
          ? 'completed'
          : progress > 0
            ? 'in_progress'
            : p.status === 'completed' || p.status === 'in_progress'
              ? p.status
              : 'pending';
      return {
        id: String(p.id || `proj-${buildingType}-${idx + 1}`),
        name: String(p.name || 'Camp Structure').trim() || 'Camp Structure',
        buildingType,
        description: p.description ? String(p.description) : undefined,
        requiredWork,
        progress,
        status,
        ...(p.requiresDeityChoice || buildingType === 'shrine'
          ? {
              requiresDeityChoice: p.requiresDeityChoice !== false,
              chosenDeityId: p.chosenDeityId ?? null,
              chosenDeityName: p.chosenDeityName ?? null,
            }
          : {}),
        ...(p.completedAt ? { completedAt: String(p.completedAt) } : {}),
      };
    });
  } else {
    projects = extractSettlementProjectsFromNotes(prompt);
  }

  const firstPending = projects.find((p) => p.status !== 'completed') || projects[0] || null;
  const settlementName =
    String(opts.settlementName || '').trim() ||
    (floor === 1 ? 'Floor 1 Sanctuary' : `Floor ${floor} Outpost`);

  return {
    settlementName,
    targetSettlementId: null,
    round: 1,
    materials: 0,
    campIntegrity: 10,
    maxCampIntegrity: 10,
    threatLevel: 0,
    ambushChancePct: Math.max(10, Math.min(80, Number(opts.ambushChancePct ?? 35) || 35)),
    mobPresetName: String(opts.mobPresetName || `Level ${floor} Tower Prowlers`).trim(),
    mobPresetId: opts.mobPresetId ?? null,
    xpPerAction: Math.max(5, Math.min(200, Number(opts.xpPerAction ?? 15) || 15)),
    projects,
    priorityVotes: {},
    deityVotes: {},
    activePriorityProjectId: firstPending?.id || null,
    pendingActions: {},
    pendingSkirmishAlert: null,
    activeSkirmishBeatId: null,
    participants: {},
    roundLog: [],
    syncedSettlementId: null,
    completedAt: null,
  };
}
