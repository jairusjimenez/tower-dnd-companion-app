import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHEST_TIERS,
  FLOOR_THEMES,
  NPC_ICON_IDS,
  STARTER_JOB_CATALOG,
  TERRAIN_EFFECT_META,
  TOKEN_ICON_META,
  VALID_TERRAIN_TYPES,
  generateArenaTerrainFromPrompt,
  getArenaCellPx,
  getChestDefaultsForFloor,
  getFloorThemeLabel,
  isCombatBeat,
  scaleMonsterForFloor,
  scaleTreasureForFloor,
  type ArenaTerrainTile,
  type BeatEncounterSpec,
  type BeatTreasureSpec,
  type BeatUnlockReward,
  type BestiaryEntry,
  type ChestTier,
  type ExplorationBeatState,
  type ExplorationEdge,
  type ExplorationHubState,
  type ExplorationNode,
  type ExplorationNodeKind,
  type NpcEntry,
  type NpcIconId,
  type SettlementBuildState,
  type StoryPromptBranch,
  type TerrainType,
  type TreasureEntry,
} from '@shared/index';
import { getScaledCanvasCell } from '../../canvas/coordinates';
import {
  drawArenaBackground,
  drawArenaTerrainLayer,
  drawChestIcon,
  drawTokenAvatar,
} from '../../canvas/drawPrimitives';
import { useVtt } from '../../context/VttContext';
import { StoryFlowchartView } from '../common/StoryFlowchartView';
import { TokenIconSvg } from '../common/TokenIconSvg';
import { ExplorationMapSvg } from '../exploration/ExplorationMapSvg';
import { DmQuestPanel } from './DmQuestPanel';

type BeatPresetId =
  | 'ambush'
  | 'boss'
  | 'camp_npc'
  | 'choice'
  | 'treasure'
  | 'exploration'
  | 'settlement_build'
  | 'exploration_hub';
type BeatKindType = 'combat' | 'narration' | 'exploration' | 'settlement_build' | 'exploration_hub';
type CustomizeSection = 'settings' | 'monsters' | 'npcs' | 'loot' | 'map' | 'questions';

interface PresetOption {
  id: BeatPresetId;
  icon: string;
  label: string;
  beatType: BeatKindType;
  placeholder: string;
  getDefaults: (floor: number) => { xpReward: number; maxRounds: number };
}

const BEAT_PRESETS: PresetOption[] = [
  {
    id: 'ambush',
    icon: '⚔️',
    label: 'Ambush',
    beatType: 'combat',
    placeholder: 'e.g. 2 goblins ambush at a mossy river bridge with a locked rare chest...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 20 }),
  },
  {
    id: 'boss',
    icon: '👑',
    label: 'Boss',
    beatType: 'combat',
    placeholder: 'e.g. Floor Guardian blocks the obsidian gate with lava fissures...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 25 }),
  },
  {
    id: 'camp_npc',
    icon: '🔥',
    label: 'Camp / NPC',
    beatType: 'narration',
    placeholder: 'e.g. A wounded scout rests by a flickering campfire with floor rumors...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 20 }),
  },
  {
    id: 'choice',
    icon: '❓',
    label: 'Choice / Riddle',
    beatType: 'narration',
    placeholder: 'e.g. Twin rune doors ask Adventurers to choose between shadow and light...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 20 }),
  },
  {
    id: 'treasure',
    icon: '📦',
    label: 'Treasure Room',
    beatType: 'combat',
    placeholder: 'e.g. A vault guarded by a stone golem with an epic chest...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 20 }),
  },
  {
    id: 'exploration',
    icon: '🧭',
    label: 'Exploration',
    beatType: 'exploration',
    placeholder: 'e.g. Travel from Ashgate City through haunted ruins to Obsidian Gate...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 20 }),
  },
  {
    id: 'settlement_build',
    icon: '🏕️',
    label: 'Settlement Build',
    beatType: 'settlement_build',
    placeholder: 'e.g. Gather Materials & Build Circular Wall, Resting Station, Religion Spot (Deity of Choice)...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 20 }),
  },
  {
    id: 'exploration_hub',
    icon: '🗺️',
    label: 'Exploration Hub',
    beatType: 'exploration_hub',
    placeholder: 'e.g. Explore the surrounding area: 1st Goblins (Warrior Job), 2nd Caravan (Merchant), 3rd Ruins (Healer Job), 4th Mine (Blacksmith + Anvil)...',
    getDefaults: () => ({ xpReward: 0, maxRounds: 20 }),
  },
];

const EXPLORATION_NODE_KINDS: Array<{ value: ExplorationNodeKind; label: string }> = [
  { value: 'origin', label: 'Trailhead (Origin)' },
  { value: 'destination', label: 'Destination' },
  { value: 'landmark', label: 'Landmark' },
  { value: 'npc', label: 'Traveler / NPC' },
  { value: 'camp', label: 'Campsite' },
  { value: 'chest', label: 'Trail Cache (Chest)' },
  { value: 'hazard', label: 'Hazard' },
  { value: 'ambush', label: 'Ambush' },
  { value: 'crossroads', label: 'Crossroads' },
];

const EXPLORATION_WEATHER_PRESETS: Array<ExplorationBeatState['weather']> = [
  { id: 'overcast_calm', label: 'Overcast Calm', ambushMod: 0, checkMod: 0, effectSummary: 'Balanced visibility and footing.' },
  { id: 'sunlit_tailwind', label: 'Sunlit Tailwind', ambushMod: 0, checkMod: 2, effectSummary: 'Clear sightlines (+2 Checks).' },
  { id: 'silver_canopy_mist', label: 'Silver Canopy Mist', ambushMod: 5, checkMod: -1, effectSummary: 'Drifting fog (+5% Ambush, -1 Checks).' },
  { id: 'driving_rainstorm', label: 'Driving Rainstorm', ambushMod: 8, checkMod: -2, effectSummary: 'Slick trails (+8% Ambush, -2 Checks).' },
  { id: 'ashen_squall', label: 'Ashen Squall', ambushMod: 10, checkMod: -1, effectSummary: 'Stinging ash (+10% Ambush, -1 Checks).' },
  { id: 'blood_moon_haze', label: 'Blood Moon Haze', ambushMod: 15, checkMod: -2, effectSummary: 'Restless predators (+15% Ambush, -2 Checks).' },
];

const DEFAULT_STAGE_COORDS: Record<number, Array<Array<{ x: number; y: number }>>> = {
  5: [[{ x: 12, y: 50 }], [{ x: 36, y: 50 }], [{ x: 62, y: 26 }, { x: 62, y: 74 }], [{ x: 88, y: 50 }]],
  6: [[{ x: 12, y: 50 }], [{ x: 32, y: 50 }], [{ x: 52, y: 24 }, { x: 52, y: 76 }], [{ x: 72, y: 50 }], [{ x: 88, y: 50 }]],
  7: [[{ x: 12, y: 50 }], [{ x: 28, y: 50 }], [{ x: 49, y: 24 }, { x: 49, y: 76 }], [{ x: 70, y: 28 }, { x: 70, y: 72 }], [{ x: 88, y: 50 }]],
  8: [[{ x: 12, y: 50 }], [{ x: 26, y: 50 }], [{ x: 44, y: 24 }, { x: 44, y: 76 }], [{ x: 62, y: 28 }, { x: 62, y: 72 }], [{ x: 76, y: 50 }], [{ x: 88, y: 50 }]],
  9: [[{ x: 12, y: 50 }], [{ x: 25, y: 50 }], [{ x: 42, y: 22 }, { x: 42, y: 78 }], [{ x: 59, y: 30 }, { x: 59, y: 70 }], [{ x: 74, y: 24 }, { x: 74, y: 76 }], [{ x: 88, y: 50 }]],
  10: [[{ x: 12, y: 50 }], [{ x: 24, y: 50 }], [{ x: 41, y: 24 }, { x: 41, y: 76 }], [{ x: 58, y: 20 }, { x: 58, y: 50 }, { x: 58, y: 80 }], [{ x: 75, y: 26 }, { x: 75, y: 74 }], [{ x: 88, y: 50 }]],
};

function buildDefaultExplorationDraft(
  floor: number,
  biome: string,
  originInput: string,
  destinationInput: string,
  nodeCountInput: number,
): ExplorationBeatState {
  const safeFloor = Math.max(1, Math.trunc(Number(floor) || 1));
  const nodeCount = Math.max(5, Math.min(10, Math.trunc(Number(nodeCountInput) || 7)));
  const shortTheme = getFloorThemeLabel(biome || 'forest').split('(')[0].trim();
  const originLabel = originInput.trim() || `${safeFloor}F ${shortTheme} Trailhead`;
  const destinationLabel = destinationInput.trim() || `${safeFloor}F Sanctuary Gate`;
  const stages = DEFAULT_STAGE_COORDS[nodeCount] || DEFAULT_STAGE_COORDS[7];
  const intermediateKinds: ExplorationNodeKind[] = [
    'crossroads',
    'landmark',
    'camp',
    'ambush',
    'chest',
    'npc',
    'hazard',
    'landmark',
  ];
  const defaultDc = 11 + Math.floor(safeFloor * 1.2);
  const nodes: ExplorationNode[] = [];
  const stageIds: string[][] = [];
  let midIdx = 0;

  stages.forEach((stage, sIdx) => {
    const ids: string[] = [];
    stage.forEach((coord) => {
      if (sIdx === 0) {
        nodes.push({
          id: 'node-origin',
          x: coord.x,
          y: coord.y,
          kind: 'origin',
          title: originLabel,
          description: `Adventurers gather at ${originLabel} before setting out on the trail.`,
          visited: true,
          revealed: true,
          resolved: true,
        });
        ids.push('node-origin');
      } else if (sIdx === stages.length - 1) {
        nodes.push({
          id: 'node-dest',
          x: coord.x,
          y: coord.y,
          kind: 'destination',
          title: destinationLabel,
          description: `The trail ends at ${destinationLabel}, marking the expedition's goal.`,
          visited: false,
          revealed: true,
          resolved: false,
        });
        ids.push('node-dest');
      } else {
        const kind = intermediateKinds[midIdx % intermediateKinds.length];
        const id = `node-${midIdx + 1}`;
        const titles: Record<ExplorationNodeKind, string> = {
          origin: originLabel,
          destination: destinationLabel,
          crossroads: 'Forked Trail Marker',
          landmark: 'Weathered Waystone',
          camp: 'Sheltered Hollow',
          ambush: 'Shadowed Gorge',
          chest: 'Forgotten Supply Cache',
          npc: 'Wandering Scout',
          hazard: 'Unstable Ridge',
          unknown: 'Uncharted Waypoint',
        };
        nodes.push({
          id,
          x: coord.x,
          y: coord.y,
          kind,
          title: titles[kind],
          description: `A notable waypoint along the ${shortTheme.toLowerCase()} path for Adventurers to investigate.`,
          visited: false,
          revealed: midIdx === 0,
          resolved: false,
          ...(kind === 'landmark' || kind === 'hazard' ? { checkStat: 'PER', checkDc: defaultDc } : {}),
          ambushTierOverride: 'auto',
        });
        ids.push(id);
        midIdx += 1;
      }
    });
    stageIds.push(ids);
  });

  const edges: ExplorationEdge[] = [];
  for (let s = 0; s < stageIds.length - 1; s++) {
    for (const from of stageIds[s]) {
      for (const to of stageIds[s + 1]) {
        const toNode = nodes.find((n) => n.id === to);
        edges.push({
          from,
          to,
          danger: toNode?.kind === 'ambush' || toNode?.kind === 'hazard' ? 'perilous' : toNode?.kind === 'camp' ? 'safe' : 'normal',
        });
      }
    }
  }

  return {
    originLabel,
    destinationLabel,
    biome: biome || 'forest',
    weather: {
      id: 'overcast_calm',
      label: 'Overcast Calm',
      effectSummary: 'Steady tower air with mild haze (+0% Ambush, +0 check mod).',
      ambushMod: 0,
      checkMod: 0,
    },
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
}

interface StagedNpc {
  name: string;
  npcRole: string;
  iconId?: NpcIconId;
  startX: number | null;
  startY: number | null;
  dialogue: string;
  rewardType: string;
  rewardItemName: string;
  rewardXp: number;
}

interface DraftChest {
  name: string;
  tier: ChestTier;
  gold: number;
  manaStones: number;
  itemName: string;
  x: number;
  y: number;
}

type DraftTool =
  | { kind: 'player'; id: string }
  | { kind: 'monster'; index: number }
  | { kind: 'npc'; index: number }
  | { kind: 'chest' | TerrainType };

const TERRAIN_CHIP_STYLES: Record<TerrainType, { label: string; color: string; border: string }> = {
  tree: { label: 'Tree', color: '#4ade80', border: 'rgba(34,197,94,0.6)' },
  rock: { label: 'Rock', color: '#cbd5e1', border: 'rgba(148,163,184,0.6)' },
  boulder: { label: 'Boulder', color: '#d4d4d8', border: 'rgba(161,161,170,0.7)' },
  water: { label: 'Water', color: '#38bdf8', border: 'rgba(56,189,248,0.6)' },
  crystal: { label: 'Crystal', color: '#67e8f9', border: 'rgba(6,182,212,0.7)' },
  pillar: { label: 'Pillar', color: '#e2e8f0', border: 'rgba(203,213,225,0.65)' },
  lava: { label: 'Lava', color: '#fb923c', border: 'rgba(234,88,12,0.7)' },
  ice: { label: 'Ice', color: '#bae6fd', border: 'rgba(14,165,233,0.7)' },
  cliff: { label: 'Cliff Wall', color: '#d4d4d8', border: 'rgba(161,161,170,0.75)' },
  bridge: { label: 'Bridge', color: '#fbbf24', border: 'rgba(217,119,6,0.75)' },
  brush: { label: 'Brush (2×)', color: '#86efac', border: 'rgba(34,197,94,0.65)' },
  high_ground: { label: 'High Ground', color: '#fde047', border: 'rgba(234,179,8,0.7)' },
  mud: { label: 'Mud (3×)', color: '#d97706', border: 'rgba(180,83,9,0.7)' },
  web: { label: 'Spider Web', color: '#e2e8f0', border: 'rgba(203,213,225,0.7)' },
  wind_gust: { label: 'Wind Gust', color: '#bae6fd', border: 'rgba(56,189,248,0.7)' },
  thorns: { label: 'Thorns', color: '#fca5a5', border: 'rgba(220,38,38,0.7)' },
  poison_mist: { label: 'Poison Mist', color: '#4ade80', border: 'rgba(22,163,74,0.7)' },
  spike_trap: { label: 'Spike Trap', color: '#f87171', border: 'rgba(239,68,68,0.75)' },
  mana_rune: { label: 'Mana Rune', color: '#c084fc', border: 'rgba(168,85,247,0.75)' },
  sanctuary: { label: 'Sanctuary', color: '#fde68a', border: 'rgba(16,185,129,0.75)' },
  shadow_veil: { label: 'Shadow Veil', color: '#a78bfa', border: 'rgba(109,40,217,0.75)' },
};

interface DraftBranchConfig {
  scenario: string;
  dmNote: string;
  nextQuestion: string;
  statCheckStat: string;
  statCheckDc: number;
  rewardType: 'none' | 'treasure' | 'chest';
  rewardTreasureId: string;
  rewardItemName: string;
  rewardItemCategory: string;
  rewardChestTier: ChestTier;
  rewardGold: number;
  rewardManaStones: number;
  endsInCombat: boolean;
  combatMonsterPresetId: string;
  combatMonsterQty: number;
}

const DEFAULT_DRAFT_BRANCH: DraftBranchConfig = {
  scenario: '',
  dmNote: '',
  nextQuestion: '',
  statCheckStat: '',
  statCheckDc: 12,
  rewardType: 'none',
  rewardTreasureId: '',
  rewardItemName: '',
  rewardItemCategory: 'relic',
  rewardChestTier: 'Common',
  rewardGold: 50,
  rewardManaStones: 1,
  endsInCombat: false,
  combatMonsterPresetId: '',
  combatMonsterQty: 2,
};

interface DraftNewRosterEntries {
  monsters: BestiaryEntry[];
  npcs: NpcEntry[];
  treasures: TreasureEntry[];
}

const EMPTY_NEW_ROSTER: DraftNewRosterEntries = { monsters: [], npcs: [], treasures: [] };

interface ManifestedDraftResponse {
  draft?: {
    beatType: BeatKindType;
    preset: BeatPresetId;
    title: string;
    floor: number;
    xpReward: number;
    maxRounds: number;
    gridSize: number;
    narration: string;
    dmSecret: string;
    biome: string;
    terrainPrompt: string;
    terrain: ArenaTerrainTile[];
    encounters: BeatEncounterSpec[];
    npcs: StagedNpc[];
    chests: DraftChest[];
    treasures: BeatTreasureSpec[];
    newRosterEntries?: DraftNewRosterEntries;
    exploration?: ExplorationBeatState | null;
    settlementBuild?: SettlementBuildState | null;
    explorationHub?: ExplorationHubState | null;
    completionUnlocks?: BeatUnlockReward[];
    promptQuestion?: string;
    promptOptions?: string[];
    promptBranches?: StoryPromptBranch[];
  };
  usedAi?: boolean;
}

export function DmStoryTab({
  initialCreateFloor = null,
  onConsumeInitialCreateFloor,
  onOpenSessionsTab,
}: {
  initialCreateFloor?: number | null;
  onConsumeInitialCreateFloor?: () => void;
  onOpenSessionsTab?: () => void;
} = {}) {
  const { state, sendAction, pushLocalToast, setActiveBeatDetailId, setActiveBeatMapId, setActivePromptModal, setUnsavedDraft } = useVtt();

  const [lootTarget, setLootTarget] = useState('all');
  const [storyViewTab, setStoryViewTab] = useState<'beats' | 'create'>('beats');
  const [showAllBeats, setShowAllBeats] = useState(false);

  const activePlannedSessionId = state?.session?.activePlannedSessionId || null;
  const activePlannedSession = useMemo(
    () => (state?.plannedSessions || []).find((s) => s.id === activePlannedSessionId) || null,
    [state?.plannedSessions, activePlannedSessionId],
  );

  useEffect(() => {
    setShowAllBeats(false);
  }, [activePlannedSessionId]);

  // Unified + Create Composer state
  const [activePreset, setActivePreset] = useState<BeatPresetId>('ambush');
  const [beatType, setBeatType] = useState<BeatKindType>('combat');
  const [scenePrompt, setScenePrompt] = useState('');
  const [manifesting, setManifesting] = useState(false);
  const [manifestBanner, setManifestBanner] = useState('');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customizeSection, setCustomizeSection] = useState<CustomizeSection>('settings');

  // Exploration composer state
  const [expOrigin, setExpOrigin] = useState('');
  const [expDestination, setExpDestination] = useState('');
  const [expNodeCount, setExpNodeCount] = useState(7);
  const [expNodeCountInput, setExpNodeCountInput] = useState('7');
  const [expTrailEdited, setExpTrailEdited] = useState(false);
  const [draftExploration, setDraftExploration] = useState<ExplorationBeatState | null>(null);
  const [draftSettlementBuild, setDraftSettlementBuild] = useState<SettlementBuildState | null>(null);
  const [draftExplorationHub, setDraftExplorationHub] = useState<ExplorationHubState | null>(null);
  const [selectedExpNodeId, setSelectedExpNodeId] = useState<string | null>(null);

  // Core beat fields
  const [title, setTitle] = useState('');
  const [floor, setFloor] = useState(1);
  const [xpReward, setXpReward] = useState(0);
  const [maxRounds, setMaxRounds] = useState(20);
  const [gridSize, setGridSize] = useState(20);
  const [narration, setNarration] = useState('');
  const [dmSecret, setDmSecret] = useState('');
  const [presentNow, setPresentNow] = useState(false);
  const [draftCompletionUnlocks, setDraftCompletionUnlocks] = useState<BeatUnlockReward[]>([]);
  const [composerUnlockDelivery, setComposerUnlockDelivery] = useState<'immediate' | 'city_royalty'>('immediate');
  const [composerUnlockCityId, setComposerUnlockCityId] = useState('');
  const [composerUnlockJobId, setComposerUnlockJobId] = useState('mage');
  const [composerUnlockJobFlavor, setComposerUnlockJobFlavor] = useState('');
  const [composerPactAlly, setComposerPactAlly] = useState('');
  const [composerPactRegion, setComposerPactRegion] = useState('');

  useEffect(() => {
    if (initialCreateFloor && initialCreateFloor >= 1) {
      setFloor(initialCreateFloor);
      setMonFloor(initialCreateFloor);
      setStoryViewTab('create');
      onConsumeInitialCreateFloor?.();
    }
  }, [initialCreateFloor, onConsumeInitialCreateFloor]);

  useEffect(() => {
    const hasDraft = Boolean(
      title.trim() ||
        narration.trim() ||
        scenePrompt.trim() ||
        dmSecret.trim() ||
        expOrigin.trim() ||
        expDestination.trim() ||
        (beatType === 'exploration' && draftExploration),
    );
    setUnsavedDraft('dm-story-composer', hasDraft);
    return () => setUnsavedDraft('dm-story-composer', false);
  }, [title, narration, scenePrompt, dmSecret, expOrigin, expDestination, beatType, draftExploration, setUnsavedDraft]);

  // Q&A & Branching state
  const [narQuestion, setNarQuestion] = useState('');
  const [narTarget, setNarTarget] = useState('all');
  const [narOptionDraft, setNarOptionDraft] = useState('');
  const [narOptions, setNarOptions] = useState<string[]>([]);
  const [narBranches, setNarBranches] = useState<Record<string, DraftBranchConfig>>({});
  const [narShowFlowchart, setNarShowFlowchart] = useState(true);
  const [narStagedPrompts, setNarStagedPrompts] = useState<
    Array<{ question: string; target: string; targetName: string; options?: string[]; branches?: StoryPromptBranch[] }>
  >([]);
  const [liveAskInputs, setLiveAskInputs] = useState<Record<string, { question: string; target: string; optionsText: string }>>({});
  const [openFlowchartBeatIds, setOpenFlowchartBeatIds] = useState<Record<string, boolean>>({});

  // Staged monsters
  const [stagedMonsters, setStagedMonsters] = useState<BeatEncounterSpec[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [monName, setMonName] = useState('');
  const [monQty, setMonQty] = useState(1);
  const [monFloor, setMonFloor] = useState(1);
  const [monAtk, setMonAtk] = useState('1d20+5');
  const [monDmg, setMonDmg] = useState('1d8+3');
  const [monHp, setMonHp] = useState(26);
  const [monAc, setMonAc] = useState(14);
  const [monDr, setMonDr] = useState(1);
  const [monX, setMonX] = useState('');
  const [monY, setMonY] = useState('');

  // Staged NPCs
  const [stagedNpcs, setStagedNpcs] = useState<StagedNpc[]>([]);
  const [npcName, setNpcName] = useState('');
  const [npcRole, setNpcRole] = useState('');
  const [npcIconId, setNpcIconId] = useState<NpcIconId | ''>('');
  const [npcX, setNpcX] = useState('');
  const [npcY, setNpcY] = useState('');
  const [npcDialogue, setNpcDialogue] = useState('');
  const [npcRewardType, setNpcRewardType] = useState('none');
  const [npcRewardName, setNpcRewardName] = useState('');
  const [npcRewardXp, setNpcRewardXp] = useState(50);

  // Staged Treasures & Chests
  const [stagedTreasures, setStagedTreasures] = useState<BeatTreasureSpec[]>([]);
  const [draftNewRoster, setDraftNewRoster] = useState<DraftNewRosterEntries>(EMPTY_NEW_ROSTER);
  const [saveNewRosterEntries, setSaveNewRosterEntries] = useState(true);
  const [trName, setTrName] = useState('');
  const [trCat, setTrCat] = useState('relic');
  const [trGold, setTrGold] = useState(100);
  const [trStones, setTrStones] = useState(2);
  const [trDmg, setTrDmg] = useState('');

  const [draftBiome, setDraftBiome] = useState('forest');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftTerrain, setDraftTerrain] = useState<ArenaTerrainTile[]>([]);
  const [draftChests, setDraftChests] = useState<DraftChest[]>([]);
  const [draftChestTier, setDraftChestTier] = useState<ChestTier>('Common');
  const [chestFormName, setChestFormName] = useState('Common Chest');
  const [chestFormGold, setChestFormGold] = useState(25);
  const [chestFormStones, setChestFormStones] = useState(0);
  const [chestFormItem, setChestFormItem] = useState('');
  const [chestFormX, setChestFormX] = useState('');
  const [chestFormY, setChestFormY] = useState('');

  const [draftPlayerPositions, setDraftPlayerPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [draftTool, setDraftTool] = useState<DraftTool | null>(null);
  const [draftHoverCell, setDraftHoverCell] = useState<{ x: number; y: number } | null>(null);
  const [draftHint, setDraftHint] = useState('Select a token, chest, or terrain tool above, then tap a grid cell.');
  const [draftSpriteTick, setDraftSpriteTick] = useState(0);
  const draftCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const chars = Object.values(state?.characters || {});
  const unlockedFloors = [...(state?.map?.floors || [])].sort((a, b) => a.number - b.number);
  const activeFloorObj = unlockedFloors.find((f) => Number(f.number) === Number(floor)) || unlockedFloors[0];
  const activeFloorTheme = activeFloorObj?.theme || 'forest';

  const applyMonsterFloorScale = (targetFloor: number, presetId = selectedPresetId) => {
    const f = Math.max(1, Math.min(100, Math.trunc(Number(targetFloor) || 1)));
    const preset = (state?.bestiary || []).find((b) => b.id === presetId);
    const base = preset
      ? { maxHp: preset.maxHp, ac: preset.ac, dr: preset.dr, attackFormula: preset.attackFormula, damageFormula: preset.damageFormula }
      : { maxHp: 26, ac: 14, dr: 1, attackFormula: '1d20+5', damageFormula: '1d8+3' };
    const scaled = scaleMonsterForFloor(base, f);
    setMonFloor(f);
    setMonHp(scaled.maxHp);
    setMonAc(scaled.ac);
    setMonDr(scaled.dr);
    setMonAtk(scaled.attackFormula);
    setMonDmg(scaled.damageFormula);
  };

  const applyChestTierScale = (tier: ChestTier, targetFloor = floor) => {
    const def = getChestDefaultsForFloor(tier, targetFloor, state?.chestCatalog);
    setDraftChestTier(tier);
    setChestFormName(def.name);
    setChestFormGold(def.gold);
    setChestFormStones(def.manaStones);
  };

  useEffect(() => {
    if (unlockedFloors.length > 0 && !unlockedFloors.some((f) => Number(f.number) === Number(floor))) {
      const first = unlockedFloors[0];
      setFloor(first.number);
      setDraftBiome(first.theme || 'forest');
      applyMonsterFloorScale(first.number);
    }
  }, [unlockedFloors.length]);

  useEffect(() => {
    if (!draftTool && chars[0]) {
      setDraftTool({ kind: 'player', id: chars[0].id });
    }
    if (chars.length > 0) {
      setDraftPlayerPositions((prev) => {
        const next = { ...prev };
        let changed = false;
        const startX = Math.max(0, Math.floor(gridSize / 2) - Math.floor(chars.length / 2));
        const startY = Math.max(0, gridSize - 4);
        chars.forEach((ch, idx) => {
          if (!next[ch.id]) {
            next[ch.id] = { x: Math.min(gridSize - 1, startX + idx * 2), y: startY };
            changed = true;
          } else {
            const cx = Math.min(gridSize - 1, next[ch.id].x);
            const cy = Math.min(gridSize - 1, next[ch.id].y);
            if (cx !== next[ch.id].x || cy !== next[ch.id].y) {
              next[ch.id] = { x: cx, y: cy };
              changed = true;
            }
          }
        });
        return changed ? next : prev;
      });
    }
  }, [chars.length, gridSize]);

  useEffect(() => {
    const canvas = draftCanvasRef.current;
    if (!canvas || !state?.characters) return;
    const cellPx = getArenaCellPx(gridSize, 'draft');
    const axisPad = 0;
    const w = axisPad + gridSize * cellPx;
    const h = axisPad + gridSize * cellPx;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bumpSprites = () => setDraftSpriteTick((v) => v + 1);
    drawArenaBackground(ctx, draftBiome, axisPad, gridSize, gridSize, cellPx, w, h, bumpSprites);

    if (draftHoverCell && draftHoverCell.x >= 0 && draftHoverCell.x < gridSize && draftHoverCell.y >= 0 && draftHoverCell.y < gridSize) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(axisPad + draftHoverCell.x * cellPx, axisPad + draftHoverCell.y * cellPx, cellPx, cellPx);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(axisPad + draftHoverCell.x * cellPx + 0.5, axisPad + draftHoverCell.y * cellPx + 0.5, cellPx - 1, cellPx - 1);
    }

    drawArenaTerrainLayer(ctx, draftTerrain, axisPad, cellPx, draftBiome, gridSize, gridSize, bumpSprites);

    for (const c of draftChests) {
      drawChestIcon(ctx, { opened: false, tier: c.tier }, axisPad + c.x * cellPx + cellPx / 2, axisPad + c.y * cellPx + cellPx / 2, cellPx);
    }

    const r = Math.max(7, Math.floor(cellPx * 0.4));
    for (const ch of chars) {
      const pos = draftPlayerPositions[ch.id];
      if (!pos) continue;
      drawTokenAvatar(
        ctx,
        { id: ch.id, name: ch.name, type: 'player', label: ch.name.slice(0, 2).toUpperCase(), color: '#38bdf8' },
        axisPad + pos.x * cellPx + cellPx / 2,
        axisPad + pos.y * cellPx + cellPx / 2,
        r,
        draftTool?.kind === 'player' && draftTool.id === ch.id,
        state.characters,
      );
    }

    const startX = Math.max(0, Math.floor(gridSize / 2) - Math.floor(chars.length / 2));
    stagedMonsters.forEach((m, idx) => {
      const mx = m.startX ? Number(m.startX) - 1 : Math.min(gridSize - 1, startX + idx * 2);
      const my = m.startY ? Number(m.startY) - 1 : Math.min(gridSize - 1, 3);
      drawTokenAvatar(
        ctx,
        { id: `draft-mon-${idx}`, name: m.name, type: 'monster', label: m.name.slice(0, 2).toUpperCase(), color: '#ef4444' },
        axisPad + mx * cellPx + cellPx / 2,
        axisPad + my * cellPx + cellPx / 2,
        r,
        draftTool?.kind === 'monster' && draftTool.index === idx,
        state.characters,
      );
    });

    stagedNpcs.forEach((n, idx) => {
      const nx = n.startX ? Number(n.startX) - 1 : Math.min(gridSize - 1, 2 + idx * 2);
      const ny = n.startY ? Number(n.startY) - 1 : Math.min(gridSize - 1, Math.floor(gridSize / 2));
      drawTokenAvatar(
        ctx,
        { id: `draft-npc-${idx}`, name: n.name, type: 'npc', label: n.name.slice(0, 2).toUpperCase(), color: '#10b981' },
        axisPad + nx * cellPx + cellPx / 2,
        axisPad + ny * cellPx + cellPx / 2,
        r,
        draftTool?.kind === 'npc' && draftTool.index === idx,
        state.characters,
      );
    });
  }, [
    state?.characters,
    gridSize,
    draftBiome,
    draftTerrain,
    draftChests,
    draftPlayerPositions,
    draftTool,
    draftHoverCell,
    stagedMonsters,
    stagedNpcs,
    storyViewTab,
    beatType,
    customizeOpen,
    customizeSection,
    draftSpriteTick,
  ]);

  if (!state) return null;

  const activePresetMeta = BEAT_PRESETS.find((p) => p.id === activePreset) || BEAT_PRESETS[0];

  const ensureDraftExploration = (targetFloor = floor, targetBiome = draftBiome || activeFloorTheme) => {
    setDraftExploration((prev) => {
      if (prev) return prev;
      const init = buildDefaultExplorationDraft(targetFloor, targetBiome, expOrigin, expDestination, expNodeCount);
      setSelectedExpNodeId(init.nodes[0]?.id || null);
      return init;
    });
  };

  const syncUneditedExplorationNodeCount = (nextCount: number) => {
    if (expTrailEdited || beatType !== 'exploration') return;
    const rebuilt = buildDefaultExplorationDraft(
      floor,
      draftBiome || activeFloorTheme,
      expOrigin,
      expDestination,
      nextCount,
    );
    setDraftExploration(rebuilt);
    setSelectedExpNodeId(rebuilt.nodes[0]?.id || null);
  };

  const handleSelectPreset = (presetId: BeatPresetId) => {
    const meta = BEAT_PRESETS.find((p) => p.id === presetId);
    if (!meta) return;
    setActivePreset(meta.id);
    setBeatType(meta.beatType);
    const defs = meta.getDefaults(floor);
    setXpReward(defs.xpReward);
    setMaxRounds(defs.maxRounds);
    if (meta.beatType === 'exploration') {
      ensureDraftExploration(floor, draftBiome || activeFloorTheme);
      if (customizeSection === 'monsters' || customizeSection === 'map' || customizeSection === 'npcs') {
        setCustomizeSection('settings');
      }
    } else if (meta.beatType === 'narration' && (customizeSection === 'monsters' || customizeSection === 'map')) {
      setCustomizeSection('questions');
    }
  };

  const handleSwitchBeatType = (nextType: BeatKindType) => {
    const prevType = beatType;
    setBeatType(nextType);
    if (nextType === 'exploration') {
      setActivePreset('exploration');
      ensureDraftExploration(floor, draftBiome || activeFloorTheme);
      if (customizeSection === 'monsters' || customizeSection === 'map' || customizeSection === 'npcs') {
        setCustomizeSection('settings');
      }
      return;
    }
    if (activePreset === 'exploration' || BEAT_PRESETS.find((p) => p.id === activePreset)?.beatType !== nextType) {
      setActivePreset(nextType === 'combat' ? 'ambush' : 'camp_npc');
    }
    if (prevType === 'exploration') {
      setCustomizeSection('settings');
    } else if (nextType === 'narration' && (customizeSection === 'monsters' || customizeSection === 'map')) {
      setCustomizeSection('settings');
    }
  };

  const updateDraftExplorationNode = (nodeId: string, patch: Partial<ExplorationNode>) => {
    setExpTrailEdited(true);
    setDraftExploration((prev) => {
      if (!prev) return prev;
      let nextOriginLabel = prev.originLabel;
      let nextDestinationLabel = prev.destinationLabel;
      const nextNodes = prev.nodes.map((node) => {
        if (node.id !== nodeId) return node;
        const updated = { ...node, ...patch };
        if (patch.title !== undefined) {
          if (updated.kind === 'origin') {
            nextOriginLabel = patch.title;
            setExpOrigin(patch.title);
          } else if (updated.kind === 'destination') {
            nextDestinationLabel = patch.title;
            setExpDestination(patch.title);
          }
        }
        return updated;
      });
      return {
        ...prev,
        originLabel: nextOriginLabel,
        destinationLabel: nextDestinationLabel,
        nodes: nextNodes,
      };
    });
  };

  const handleAutoGenerateMonsters = () => {
    const pool = (state?.bestiary || []).filter((b) => b.category !== 'Boss');
    const source = pool.length > 0 ? pool : (state?.bestiary || []);
    if (source.length === 0) return;
    const picked = source[Math.floor(Math.random() * source.length)];
    const f = Math.max(1, Math.trunc(Number(monFloor) || floor || 1));
    const scaled = scaleMonsterForFloor(picked, f);
    const qty = Math.max(1, Math.min(20, Math.trunc(Number(monQty) || 1)));
    const batch: BeatEncounterSpec[] = [];
    for (let i = 0; i < qty; i++) {
      batch.push({
        name: qty > 1 ? `${picked.name} #${i + 1}` : picked.name,
        floor: f,
        maxHp: scaled.maxHp,
        ac: scaled.ac,
        dr: scaled.dr,
        attackFormula: scaled.attackFormula,
        damageFormula: scaled.damageFormula,
        startX: monX ? Math.min(gridSize, Number(monX) + i) : null,
        startY: monY ? Number(monY) : null,
      });
    }
    setSelectedPresetId(picked.id);
    setMonHp(scaled.maxHp);
    setMonAc(scaled.ac);
    setMonDr(scaled.dr);
    setMonAtk(scaled.attackFormula);
    setMonDmg(scaled.damageFormula);
    setStagedMonsters((prev) => [...prev, ...batch]);
    pushLocalToast({
      title: 'MONSTERS AUTO-GENERATED',
      message: `Added ${qty}× ${picked.name} (${f}F scaled: ${scaled.maxHp} HP, AC ${scaled.ac}).`,
      category: 'combat',
    });
  };

  const buildMonsterBatch = (): BeatEncounterSpec[] => {
    const qty = Math.max(1, Math.min(20, Math.trunc(Number(monQty) || 1)));
    const baseName = monName.trim();
    const list: BeatEncounterSpec[] = [];
    for (let i = 0; i < qty; i++) {
      list.push({
        name: qty > 1 ? `${baseName} #${i + 1}` : baseName,
        floor: Math.max(1, Math.trunc(Number(monFloor) || 1)),
        maxHp: monHp,
        ac: monAc,
        dr: monDr,
        attackFormula: monAtk.trim() || '1d20+5',
        damageFormula: monDmg.trim() || '1d8+3',
        startX: monX ? Math.min(gridSize, Number(monX) + i) : null,
        startY: monY ? Number(monY) : null,
      });
    }
    return list;
  };

  const buildOccupiedSet = () => {
    const occ = new Set<string>();
    Object.values(draftPlayerPositions).forEach((p) => {
      if (p) occ.add(`${p.x},${p.y}`);
    });
    stagedMonsters.forEach((m) => {
      if (m.startX && m.startY) occ.add(`${Number(m.startX) - 1},${Number(m.startY) - 1}`);
    });
    draftChests.forEach((c) => occ.add(`${c.x},${c.y}`));
    return occ;
  };

  const handleGenerateDraftTerrain = (overrideBiome?: string, overridePrompt?: string) => {
    const occ = buildOccupiedSet();
    const targetBiome = overrideBiome ?? draftBiome;
    const targetPrompt = overridePrompt ?? draftPrompt.trim();
    const salt = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const gen = generateArenaTerrainFromPrompt(targetPrompt, gridSize, gridSize, targetBiome, occ, salt);
    setDraftBiome(gen.biome);
    setDraftTerrain(gen.terrain);
    setDraftHint(`Generated ${gen.terrain.length} terrain obstacles (${getFloorThemeLabel(gen.biome)}).`);
  };

  const handleManifestBeat = async () => {
    if (manifesting) return;
    setManifesting(true);
    try {
      const isExplorationMode = beatType === 'exploration' || activePreset === 'exploration';
      const clampedNodeCount = Math.max(5, Math.min(10, Math.trunc(Number(expNodeCountInput || expNodeCount) || 7)));
      setExpNodeCount(clampedNodeCount);
      setExpNodeCountInput(String(clampedNodeCount));
      const res = await sendAction<ManifestedDraftResponse>('story_action', {
        subAction: 'manifest_beat_draft',
        prompt: scenePrompt.trim(),
        preset: activePreset,
        beatType,
        floor,
        themeId: activeFloorTheme,
        gridSize,
        ...(activePlannedSession ? { sessionId: activePlannedSession.id } : {}),
        ...(isExplorationMode
          ? {
              originLabel: expOrigin.trim() || undefined,
              destinationLabel: expDestination.trim() || undefined,
              nodeCount: clampedNodeCount,
            }
          : {}),
      });
      const d = res?.draft;
      if (!d) return;
      setBeatType(d.beatType);
      setTitle(d.title);
      setNarration(d.narration);
      setDmSecret(d.dmSecret);
      setXpReward(d.xpReward);
      setMaxRounds(d.maxRounds);
      setDraftBiome(d.biome || activeFloorTheme);
      setDraftPrompt(d.terrainPrompt || '');
      setDraftTerrain(d.terrain || []);
      setStagedMonsters(d.encounters || []);
      setStagedNpcs(d.npcs || []);
      setDraftChests(d.chests || []);
      setStagedTreasures(d.treasures || []);
      if (d.exploration) {
        const nextCount = Math.max(5, Math.min(10, d.exploration.nodes?.length || clampedNodeCount));
        setDraftExploration(d.exploration);
        setExpTrailEdited(true);
        setExpOrigin(d.exploration.originLabel || expOrigin);
        setExpDestination(d.exploration.destinationLabel || expDestination);
        setExpNodeCount(nextCount);
        setExpNodeCountInput(String(nextCount));
        setSelectedExpNodeId(d.exploration.nodes?.[0]?.id || null);
      } else if (d.beatType !== 'exploration') {
        setDraftExploration(null);
        setExpTrailEdited(false);
        setSelectedExpNodeId(null);
      }
      if (d.settlementBuild) {
        setDraftSettlementBuild(d.settlementBuild);
      } else if (d.beatType !== 'settlement_build') {
        setDraftSettlementBuild(null);
      }
      if (d.explorationHub) {
        setDraftExplorationHub(d.explorationHub);
      } else if (d.beatType !== 'exploration_hub') {
        setDraftExplorationHub(null);
      }
      const nextUnlocks = Array.isArray(d.completionUnlocks) ? d.completionUnlocks : [];
      setDraftCompletionUnlocks(nextUnlocks);
      const firstRoyal = nextUnlocks.find((u) => u.grantVia === 'city_royalty');
      if (firstRoyal) {
        setComposerUnlockDelivery('city_royalty');
        const matchedCity = (state.settlements || []).find(
          (s) =>
            s.kind === 'city' &&
            (!firstRoyal.targetCityName || s.name.toLowerCase() === firstRoyal.targetCityName.toLowerCase()),
        );
        setComposerUnlockCityId(matchedCity?.id || '');
      } else {
        setComposerUnlockDelivery('immediate');
        setComposerUnlockCityId('');
      }
      const nextNewRoster: DraftNewRosterEntries = {
        monsters: d.newRosterEntries?.monsters || [],
        npcs: d.newRosterEntries?.npcs || [],
        treasures: d.newRosterEntries?.treasures || [],
      };
      setDraftNewRoster(nextNewRoster);
      setSaveNewRosterEntries(true);

      if (d.promptQuestion) {
        setNarQuestion(d.promptQuestion);
        setNarTarget('all');
        setNarOptions(d.promptOptions || []);
        const nextBranches: Record<string, DraftBranchConfig> = {};
        for (const br of d.promptBranches || []) {
          nextBranches[br.option] = {
            ...DEFAULT_DRAFT_BRANCH,
            scenario: br.scenario || '',
            dmNote: br.dmNote || '',
            nextQuestion: br.nextQuestion || '',
            statCheckStat: br.statCheckStat || '',
            statCheckDc: br.statCheckDc || 12,
            rewardType: br.rewardType || 'none',
            rewardTreasureId: br.rewardTreasureId || '',
            rewardItemName: br.rewardItemName || '',
            rewardItemCategory: br.rewardItemCategory || 'relic',
            rewardChestTier: br.rewardChestTier || 'Common',
            rewardGold: br.rewardGold ?? 50,
            rewardManaStones: br.rewardManaStones ?? 1,
            endsInCombat: Boolean(br.endsInCombat),
            combatMonsterPresetId: br.combatMonsterPresetId || '',
            combatMonsterQty: br.combatMonsterQty || 2,
          };
        }
        setNarBranches(nextBranches);
        setNarStagedPrompts([]);
      } else {
        setNarQuestion('');
        setNarOptions([]);
        setNarBranches({});
        setNarStagedPrompts([]);
      }

      const parts: string[] = [];
      if (d.exploration?.nodes?.length) parts.push(`${d.exploration.nodes.length} trail waypoints`);
      if (d.encounters.length > 0) parts.push(`${d.encounters.length} monster${d.encounters.length > 1 ? 's' : ''}`);
      if (d.npcs.length > 0) parts.push(`${d.npcs.length} NPC`);
      if (d.chests.length > 0) parts.push(`${d.chests.length} chest`);
      if (d.terrain.length > 0) parts.push(`${d.terrain.length} terrain tiles`);
      if (d.promptQuestion) parts.push(`${(d.promptOptions || []).length} choice options`);
      const newRosterTotal =
        nextNewRoster.monsters.length + nextNewRoster.npcs.length + nextNewRoster.treasures.length;
      if (newRosterTotal > 0) parts.push(`${newRosterTotal} new roster entr${newRosterTotal === 1 ? 'y' : 'ies'}`);
      setManifestBanner(
        parts.length > 0
          ? `Manifested ${parts.join(', ')} — ready to Create or Customize.`
          : 'Manifested beat draft — ready to Create or Customize.',
      );
    } finally {
      setManifesting(false);
    }
  };

  const handleDraftCanvasClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = draftCanvasRef.current;
    if (!canvas || !draftTool) return;
    const cellPx = getArenaCellPx(gridSize, 'draft');
    const { x, y } = getScaledCanvasCell(canvas, ev.clientX, ev.clientY, 0, cellPx);
    if (x < 0 || x >= gridSize || y < 0 || y >= gridSize) return;

    if (draftTool.kind === 'player') {
      setDraftPlayerPositions((prev) => ({ ...prev, [draftTool.id]: { x, y } }));
      setDraftHint(`Set Adventurer start to (${x + 1}, ${y + 1}).`);
    } else if (draftTool.kind === 'monster') {
      setStagedMonsters((prev) =>
        prev.map((m, i) => (i === draftTool.index ? { ...m, startX: x + 1, startY: y + 1 } : m)),
      );
      setDraftHint(`Set monster start to (${x + 1}, ${y + 1}).`);
    } else if (draftTool.kind === 'npc') {
      setStagedNpcs((prev) =>
        prev.map((n, i) => (i === draftTool.index ? { ...n, startX: x + 1, startY: y + 1 } : n)),
      );
      setDraftHint(`Set NPC start to (${x + 1}, ${y + 1}).`);
    } else if (VALID_TERRAIN_TYPES.includes(draftTool.kind as TerrainType)) {
      const tileType: ArenaTerrainTile['type'] = draftTool.kind as TerrainType;
      setDraftTerrain((prev) => {
        const idx = prev.findIndex((t) => t.x === x && t.y === y);
        if (idx >= 0 && prev[idx].type === tileType) {
          setDraftHint(`Cleared ${tileType} at (${x + 1}, ${y + 1}).`);
          return prev.filter((_, i) => i !== idx);
        }
        if (idx >= 0) {
          setDraftHint(`Set ${tileType} at (${x + 1}, ${y + 1}).`);
          return prev.map((t, i) => (i === idx ? { ...t, type: tileType } : t));
        }
        setDraftHint(`Placed ${tileType} at (${x + 1}, ${y + 1}).`);
        return [...prev, { x, y, type: tileType }];
      });
    } else if (draftTool.kind === 'chest') {
      setDraftChests((prev) => {
        const idx = prev.findIndex((c) => c.x === x && c.y === y);
        if (idx >= 0) {
          setDraftHint(`Removed chest at (${x + 1}, ${y + 1}).`);
          return prev.filter((_, i) => i !== idx);
        }
        const def = getChestDefaultsForFloor(draftChestTier, floor, state.chestCatalog);
        setDraftHint(`Placed ${draftChestTier} Chest at (${x + 1}, ${y + 1}) [${def.gold}G, ${def.manaStones} Stones]. Click again to remove.`);
        return [
          ...prev,
          { name: `${draftChestTier} Chest`, tier: draftChestTier, gold: def.gold, manaStones: def.manaStones, itemName: '', x, y },
        ];
      });
    }
  };

  const buildCurrentNarBranches = (opts: string[]): StoryPromptBranch[] => {
    const list: StoryPromptBranch[] = [];
    for (const opt of opts) {
      const cfg = narBranches[opt];
      if (cfg && cfg.scenario.trim()) {
        list.push({
          option: opt,
          scenario: cfg.scenario.trim(),
          ...(cfg.dmNote.trim() ? { dmNote: cfg.dmNote.trim() } : {}),
          ...(cfg.nextQuestion.trim() && !cfg.endsInCombat ? { nextQuestion: cfg.nextQuestion.trim() } : {}),
          ...(cfg.statCheckStat
            ? { statCheckStat: cfg.statCheckStat, statCheckDc: Math.max(5, Number(cfg.statCheckDc || 12)) }
            : {}),
          ...(cfg.rewardType !== 'none'
            ? {
                rewardType: cfg.rewardType,
                rewardTreasureId: cfg.rewardTreasureId || undefined,
                rewardItemName: cfg.rewardItemName.trim() || undefined,
                rewardItemCategory: cfg.rewardItemCategory || 'relic',
                rewardChestTier: cfg.rewardChestTier || 'Common',
                rewardGold: Math.max(0, Number(cfg.rewardGold || 0)),
                rewardManaStones: Math.max(0, Number(cfg.rewardManaStones || 0)),
              }
            : {}),
          ...(cfg.endsInCombat
            ? {
                endsInCombat: true,
                combatMonsterPresetId: cfg.combatMonsterPresetId || undefined,
                combatMonsterQty: Math.max(1, Number(cfg.combatMonsterQty || 2)),
              }
            : {}),
        });
      }
    }
    return list;
  };

  const resetComposerDraft = () => {
    setScenePrompt('');
    setManifestBanner('');
    setTitle('');
    setNarration('');
    setDmSecret('');
    setPresentNow(false);
    setCustomizeOpen(false);
    setCustomizeSection('settings');
    setExpOrigin('');
    setExpDestination('');
    setExpNodeCount(7);
    setExpNodeCountInput('7');
    setExpTrailEdited(false);
    setDraftExploration(null);
    setDraftSettlementBuild(null);
    setDraftExplorationHub(null);
    setDraftCompletionUnlocks([]);
    setComposerUnlockDelivery('immediate');
    setComposerUnlockCityId('');
    setComposerUnlockJobFlavor('');
    setComposerPactAlly('');
    setComposerPactRegion('');
    setSelectedExpNodeId(null);
    setStagedMonsters([]);
    setStagedNpcs([]);
    setStagedTreasures([]);
    setDraftNewRoster(EMPTY_NEW_ROSTER);
    setSaveNewRosterEntries(true);
    setMonName('');
    setNpcName('');
    setTrName('');
    setNarQuestion('');
    setNarTarget('all');
    setNarOptionDraft('');
    setNarOptions([]);
    setNarBranches({});
    setNarStagedPrompts([]);
    const nextPositions: Record<string, { x: number; y: number }> = {};
    const startX = Math.max(0, Math.floor(gridSize / 2) - Math.floor(chars.length / 2));
    const startY = Math.max(0, gridSize - 4);
    chars.forEach((c, idx) => {
      nextPositions[c.id] = { x: Math.min(gridSize - 1, startX + idx * 2), y: startY };
    });
    setDraftPlayerPositions(nextPositions);
    setDraftChests([]);
    setDraftBiome(activeFloorTheme);
    setDraftTerrain([]);
    setDraftPrompt('');
  };

  const handleUnifiedCreateBeat = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) {
      pushLocalToast({
        title: 'BEAT TITLE REQUIRED',
        message: 'Enter a Beat Title before creating this beat.',
        category: 'warning',
      });
      const titleInput = document.querySelector<HTMLInputElement>('#dm-add-beat-form input[type="text"]');
      titleInput?.focus();
      return;
    }
    const encounters = beatType === 'combat' ? [...stagedMonsters] : [];
    if (beatType === 'combat' && monName.trim()) {
      encounters.push(...buildMonsterBatch());
    }

    const npcs = [...stagedNpcs];
    if (npcName.trim()) {
      npcs.push({
        name: npcName.trim(),
        npcRole: npcRole.trim() || 'NPC',
        ...(npcIconId ? { iconId: npcIconId } : {}),
        startX: npcX ? Number(npcX) : null,
        startY: npcY ? Number(npcY) : null,
        dialogue: npcDialogue.trim(),
        rewardType: npcRewardType,
        rewardItemName: npcRewardName.trim(),
        rewardXp: npcRewardXp,
      });
    }

    const treasures = [...stagedTreasures];
    if (trName.trim()) {
      treasures.push({
        id: `tr-${Date.now().toString(36)}`,
        name: trName.trim(),
        category: trCat,
        qty: 1,
        gold: trGold,
        manaStones: trStones,
        damageDice: trDmg.trim(),
      });
    }

    const prompts = [...narStagedPrompts];
    if (narQuestion.trim()) {
      const targetChar = narTarget !== 'all' ? state?.characters?.[narTarget] : undefined;
      const pendingOpts = [...narOptions];
      if (narOptionDraft.trim()) pendingOpts.push(narOptionDraft.trim());
      const branches = buildCurrentNarBranches(pendingOpts);
      prompts.push({
        question: narQuestion.trim(),
        target: narTarget,
        targetName: narTarget === 'all' ? 'All Players (Group)' : (targetChar?.name || 'Adventurer'),
        ...(pendingOpts.length > 0 ? { options: pendingOpts } : {}),
        ...(branches.length > 0 ? { branches } : {}),
      });
    }

    const stagedMonBaseNames = new Set(encounters.map((m) => m.name.replace(/\s+#\d+$/, '').trim().toLowerCase()));
    const stagedNpcNames = new Set(npcs.map((n) => n.name.trim().toLowerCase()));
    const stagedTreasureNames = new Set(treasures.map((t) => t.name.trim().toLowerCase()));
    const prunedNewRoster: DraftNewRosterEntries = {
      monsters: draftNewRoster.monsters.filter((m) => stagedMonBaseNames.has(m.name.trim().toLowerCase())),
      npcs: draftNewRoster.npcs.filter((n) => stagedNpcNames.has(n.name.trim().toLowerCase())),
      treasures: draftNewRoster.treasures.filter((t) => stagedTreasureNames.has(t.name.trim().toLowerCase())),
    };

    const clampedNodeCount = Math.max(5, Math.min(10, Math.trunc(Number(expNodeCountInput || expNodeCount) || 7)));
    const explorationPayload: ExplorationBeatState | undefined =
      beatType === 'exploration' && draftExploration
        ? {
            ...draftExploration,
            originLabel: expOrigin.trim() || draftExploration.originLabel,
            destinationLabel: expDestination.trim() || draftExploration.destinationLabel,
            biome: draftExploration.biome || activeFloorTheme,
            nodes: draftExploration.nodes.map((node) =>
              node.checkDc !== undefined
                ? { ...node, checkDc: Math.max(5, Math.min(35, Math.trunc(Number(node.checkDc) || 12))) }
                : node,
            ),
          }
        : undefined;

    const createdTitle = title.trim();
    const res = await sendAction<{
      beat?: { id: string; prompts?: Array<{ id: string; target: string }> };
      addedRosterCounts?: { monsters: number; npcs: number; treasures: number };
    }>('story_action', {
      subAction: 'add_beat',
      beatType,
      title: createdTitle,
      floor,
      xpReward,
      maxRounds,
      gridSize: beatType === 'combat' ? gridSize : 20,
      narration: narration.trim(),
      dmSecret: dmSecret.trim(),
      presentNow,
      ...(scenePrompt.trim() ? { sourcePrompt: scenePrompt.trim() } : {}),
      ...(activePlannedSession ? { sessionId: activePlannedSession.id } : {}),
      ...(draftCompletionUnlocks.length > 0
        ? (() => {
            const targetCity =
              composerUnlockDelivery === 'city_royalty'
                ? (state.settlements || []).find((s) => s.id === composerUnlockCityId) ||
                  (state.settlements || []).find((s) => s.kind === 'city')
                : undefined;
            const targetRoyalty = targetCity?.royalties?.find((r) => r.role === 'monarch') || targetCity?.royalties?.[0];
            return {
              ...(composerUnlockDelivery === 'city_royalty' && targetCity ? { postVictoryReturnCityId: targetCity.id } : {}),
              completionUnlocks: draftCompletionUnlocks.map((u) =>
                composerUnlockDelivery === 'city_royalty'
                  ? {
                      ...u,
                      grantVia: 'city_royalty' as const,
                      ...(targetCity
                        ? { targetCityName: targetCity.name }
                        : u.targetCityName
                          ? { targetCityName: u.targetCityName }
                          : {}),
                      ...(targetRoyalty
                        ? { targetRoyaltyName: targetRoyalty.name }
                        : u.targetRoyaltyName
                          ? { targetRoyaltyName: u.targetRoyaltyName }
                          : {}),
                    }
                  : { ...u, grantVia: 'immediate' as const },
              ),
            };
          })()
        : {}),
      encounters,
      npcs,
      treasures,
      prompts,
      saveNewRosterEntries,
      newRosterEntries: prunedNewRoster,
      ...(beatType === 'combat'
        ? {
            playerPositions: draftPlayerPositions,
            chests: draftChests,
            biome: draftBiome,
            ...(draftTerrain.length > 0 ? { terrain: draftTerrain } : {}),
            arenaPrompt: draftPrompt.trim(),
          }
        : beatType === 'exploration'
          ? {
              biome: explorationPayload?.biome || activeFloorTheme,
              originLabel: expOrigin.trim() || undefined,
              destinationLabel: expDestination.trim() || undefined,
              nodeCount: clampedNodeCount,
              ...(explorationPayload ? { exploration: explorationPayload } : {}),
            }
          : beatType === 'settlement_build'
            ? {
                biome: activeFloorTheme,
                ...(draftSettlementBuild ? { settlementBuild: draftSettlementBuild } : {}),
              }
            : beatType === 'exploration_hub'
              ? {
                  biome: activeFloorTheme,
                  ...(draftExplorationHub ? { explorationHub: draftExplorationHub } : {}),
                }
              : {
                  biome: activeFloorTheme,
                }),
    });
    if (!res) return;

    resetComposerDraft();
    const createdBeat = res.beat;
    if (beatType === 'narration') {
      const groupPrompt = createdBeat?.prompts?.find((p) => p.target === 'all') || createdBeat?.prompts?.[0];
      if (createdBeat && groupPrompt) {
        setActivePromptModal({ beatId: createdBeat.id, promptId: groupPrompt.id });
      }
    }
    setStoryViewTab('beats');
    const addedTotal =
      (res.addedRosterCounts?.monsters || 0) +
      (res.addedRosterCounts?.npcs || 0) +
      (res.addedRosterCounts?.treasures || 0);
    pushLocalToast({
      title:
        beatType === 'settlement_build'
          ? 'SETTLEMENT BUILD BEAT CREATED'
          : beatType === 'exploration_hub'
            ? 'EXPLORATION HUB CREATED'
            : beatType === 'exploration'
              ? 'EXPLORATION BEAT CREATED'
              : beatType === 'narration'
                ? 'STORY BEAT CREATED'
                : 'COMBAT BEAT CREATED',
      message: addedTotal > 0
        ? `Added "${createdTitle}" and saved ${addedTotal} new roster entr${addedTotal === 1 ? 'y' : 'ies'}.`
        : `Added "${createdTitle}".`,
      category: beatType === 'combat' ? 'combat' : 'info',
    });
  };

  const pendingPromptCount = narStagedPrompts.length + (narQuestion.trim() ? 1 : 0);
  const newMonsterNameSet = new Set(draftNewRoster.monsters.map((m) => m.name.trim().toLowerCase()));
  const newNpcNameSet = new Set(draftNewRoster.npcs.map((n) => n.name.trim().toLowerCase()));
  const newTreasureNameSet = new Set(draftNewRoster.treasures.map((t) => t.name.trim().toLowerCase()));
  const stagedNewMonsterCount = new Set(
    stagedMonsters
      .map((m) => m.name.replace(/\s+#\d+$/, '').trim().toLowerCase())
      .filter((name) => newMonsterNameSet.has(name)),
  ).size;
  const stagedNewNpcCount = stagedNpcs.filter((n) => newNpcNameSet.has(n.name.trim().toLowerCase())).length;
  const stagedNewTreasureCount = stagedTreasures.filter((t) => newTreasureNameSet.has(t.name.trim().toLowerCase())).length;
  const prunedNewRosterCount = stagedNewMonsterCount + stagedNewNpcCount + stagedNewTreasureCount;
  const customizeTabs: Array<{ id: CustomizeSection; label: string }> =
    beatType === 'combat'
      ? [
          { id: 'settings', label: 'Settings' },
          { id: 'monsters', label: `Monsters (${stagedMonsters.length})` },
          { id: 'npcs', label: `NPCs (${stagedNpcs.length})` },
          { id: 'loot', label: `Loot & Chests (${stagedTreasures.length + draftChests.length})` },
          { id: 'map', label: `Map (${draftTerrain.length})` },
          { id: 'questions', label: `Q&A (${pendingPromptCount})` },
        ]
      : beatType === 'exploration'
        ? [
            { id: 'settings', label: 'Settings' },
            { id: 'loot', label: `Loot (${stagedTreasures.length})` },
            { id: 'questions', label: `Questions (${pendingPromptCount})` },
          ]
        : [
            { id: 'settings', label: 'Settings' },
            { id: 'questions', label: `Questions (${pendingPromptCount})` },
            { id: 'npcs', label: `NPCs (${stagedNpcs.length})` },
            { id: 'loot', label: `Loot (${stagedTreasures.length})` },
          ];

  const visibleStoryBeats =
    activePlannedSession && !showAllBeats
      ? (state.storyBeats || []).filter((b) => b.sessionId === activePlannedSession.id)
      : state.storyBeats || [];

  const selectedDraftExpNode =
    draftExploration?.nodes.find((n) => n.id === selectedExpNodeId) ||
    draftExploration?.nodes.find((n) => n.kind !== 'origin' && n.kind !== 'destination') ||
    draftExploration?.nodes[0] ||
    null;

  return (
    <div className="dm-story-shell">
      <DmQuestPanel />
      <div className="rpg-spell-tabs" role="tablist" aria-label="DM Beats Views">
        <button
          type="button"
          role="tab"
          aria-selected={storyViewTab === 'beats'}
          className={`rpg-spell-tab-btn readonly-allow ${storyViewTab === 'beats' ? 'active' : ''}`}
          onClick={() => setStoryViewTab('beats')}
        >
          Beats ({visibleStoryBeats.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={storyViewTab === 'create'}
          className={`rpg-spell-tab-btn readonly-allow ${storyViewTab === 'create' ? 'active' : ''}`}
          onClick={() => setStoryViewTab('create')}
        >
          + Create
        </button>
      </div>

      {storyViewTab === 'beats' && (
        <div className="panel card-glow-gold">
          <div className="panel-header">
            <h3>{activePlannedSession && !showAllBeats ? activePlannedSession.title : 'Story Beats'}</h3>
            <div className="row-inline" style={{ maxWidth: '240px' }}>
              <select id="dm-story-loot-target" title="Treasure Recipient" value={lootTarget} onChange={(e) => setLootTarget(e.target.value)}>
                <option value="all">Loot: All Adventurers</option>
                {chars.map((c) => (
                  <option key={c.id} value={c.id}>Loot: {c.name}</option>
                ))}
              </select>
            </div>
          </div>

          {activePlannedSession && (
            <div className="dm-active-session-banner" id="dm-active-session-banner">
              <div>
                <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                  <span className="tag tag-green">● ACTIVE SESSION</span>
                  <strong>{activePlannedSession.title}</strong>
                  <span className="tag tag-outline">
                    {showAllBeats
                      ? `Showing all ${(state.storyBeats || []).length} beats`
                      : `${visibleStoryBeats.length} session beat${visibleStoryBeats.length === 1 ? '' : 's'}`}
                  </span>
                </div>
              </div>
              <div className="btn-row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-xs btn-outline"
                  onClick={() => setShowAllBeats((v) => !v)}
                >
                  {showAllBeats ? 'Session Beats Only' : 'Show All Beats'}
                </button>
                {onOpenSessionsTab && (
                  <button type="button" className="btn btn-xs btn-cyan" onClick={onOpenSessionsTab}>
                    Sessions
                  </button>
                )}
              </div>
            </div>
          )}

          <div id="dm-story-list" className="list-stack">
            {visibleStoryBeats.length > 0 ? (
              visibleStoryBeats.map((b) => {
                const monSummary = (b.encounters || []).map((e) => `${e.name} (${e.maxHp} HP)`).join(', ');
                const trSummary = (b.treasures || []).map((t) => `${t.name}${t.gold ? ` + ${t.gold}G` : ''}`).join(', ');
                const unspawnedCount = (() => {
                  const counts = new Map<string, number>();
                  for (const tok of b.arena?.tokens || []) {
                    if (tok.type === 'monster') {
                      const k = String(tok.name || '').trim().toLowerCase();
                      counts.set(k, (counts.get(k) || 0) + 1);
                    }
                  }
                  let rem = 0;
                  for (const enc of b.encounters || []) {
                    const k = String(enc.name || '').trim().toLowerCase();
                    const c = counts.get(k) || 0;
                    if (c > 0) counts.set(k, c - 1);
                    else rem++;
                  }
                  return rem;
                })();
                const expNodes = b.exploration?.nodes || [];
                const expVisitedCount = expNodes.filter((n) => n.visited).length;
                const expTotalCount = expNodes.length;
                const isExpBeat = b.beatType === 'exploration';
                return (
                  <div
                    key={b.id}
                    className={`story-beat-card ${b.status === 'active' ? 'beat-active' : ''} ${b.presented ? 'beat-presented' : ''}`}
                  >
                    <div className="item-card-top">
                      <strong>{b.title}</strong>
                      <div className="btn-row">
                        <span
                          className={`tag ${
                            isExpBeat
                              ? 'tag-green'
                              : b.beatType === 'settlement_build'
                                ? 'tag-gold'
                                : b.beatType === 'exploration_hub'
                                  ? 'tag-cyan'
                                  : b.beatType === 'narration'
                                    ? 'tag-purple'
                                    : 'tag-crimson'
                          }`}
                        >
                          {isExpBeat
                            ? 'EXPLORATION BEAT'
                            : b.beatType === 'settlement_build'
                              ? 'SETTLEMENT BUILD'
                              : b.beatType === 'exploration_hub'
                                ? 'EXPLORATION HUB'
                                : b.beatType === 'narration'
                                  ? 'NARRATION BEAT'
                                  : 'COMBAT BEAT'}
                        </span>
                        {isExpBeat && b.exploration && (
                          <span className="tag tag-cyan">
                            {expVisitedCount}/{expTotalCount} Nodes
                          </span>
                        )}
                        {isCombatBeat(b) && (
                          <span className="tag tag-gold">MAX {b.maxRounds || 20} ROUNDS</span>
                        )}
                        <span
                          className={`tag ${
                            b.status === 'failed'
                              ? 'tag-crimson'
                              : b.status === 'resolved'
                                ? 'tag-green'
                                : b.presented
                                  ? 'tag-cyan'
                                  : 'tag-gold'
                          }`}
                        >
                          {b.status === 'failed'
                            ? 'FAILED'
                            : b.status === 'resolved'
                              ? 'RESOLVED'
                              : b.presented
                                ? 'PRESENTED'
                                : String(b.status || 'upcoming').toUpperCase()}
                        </span>
                      </div>
                    </div>
                    {isExpBeat && b.exploration && (
                      <div className="small muted">
                        🧭 {b.exploration.originLabel} &rarr; {b.exploration.destinationLabel}
                      </div>
                    )}
                    {b.narration && <div className="story-narration">{b.narration}</div>}
                    {b.dmSecret && (
                      <div className="story-secret">
                        <strong>DM Secret:</strong> {b.dmSecret}
                      </div>
                    )}
                    {monSummary && (
                      <div className="small">
                        <span className="tag tag-crimson">MONSTERS</span> {monSummary}
                      </div>
                    )}
                    {trSummary && (
                      <div className="small">
                        <span className="tag tag-gold">TREASURE</span> {trSummary}
                      </div>
                    )}
                    {b.linkedSettlementId && (() => {
                      const city = (state.settlements || []).find((s) => s.id === b.linkedSettlementId);
                      return city ? (
                        <div className="small">
                          <span className="tag tag-cyan">🏰 LINKED CITY</span> {city.name} ({city.floor || 1}F)
                        </div>
                      ) : null;
                    })()}
                    {b.completionUnlocks && b.completionUnlocks.length > 0 && (
                      <div className="small" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                        <span className={`tag ${b.completionUnlocksGranted ? 'tag-green' : 'tag-gold'}`}>
                          {b.completionUnlocksGranted ? '✓ UNLOCKS GRANTED' : '🏆 COMPLETION UNLOCKS'}
                        </span>
                        {b.completionUnlocks.map((u) => (
                          <span key={u.id} className="tag tag-purple">{u.label}</span>
                        ))}
                      </div>
                    )}
                    {(b.prompts || []).length > 0 && (
                      <div className="list-stack mt-xs" style={{ background: 'rgba(15, 23, 42, 0.55)', padding: '8px 10px', borderRadius: '8px', border: '1px solid rgba(168, 85, 247, 0.35)' }}>
                        <div className="item-card-top">
                          <span className="tag tag-purple">DM QUESTIONS ({b.prompts!.length})</span>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() =>
                              setOpenFlowchartBeatIds((prev) => ({
                                ...prev,
                                [b.id]: !prev[b.id],
                              }))
                            }
                          >
                            {openFlowchartBeatIds[b.id] ? 'Hide Flowchart' : 'View Conversation Flowchart'}
                          </button>
                        </div>
                        {openFlowchartBeatIds[b.id] && (
                          <StoryFlowchartView
                            title={b.title}
                            floor={b.floor}
                            narration={b.narration}
                            prompts={b.prompts!}
                            isDm={true}
                            onOpenBeat={(targetId) => setActiveBeatDetailId(targetId)}
                            onTriggerBranch={(promptId, option) =>
                              sendAction('story_action', {
                                subAction: 'trigger_prompt_branch',
                                beatId: b.id,
                                promptId,
                                option,
                              })
                            }
                          />
                        )}
                        {b.prompts!.map((pr) => (
                          <div key={pr.id} className="item-card" style={{ padding: '6px 8px' }}>
                            <div className="item-card-top">
                              <strong className="small">
                                <span className="tag tag-cyan">{pr.target === 'all' ? 'Ask Group' : `Ask ${pr.targetName}`}</span>{' '}
                                &ldquo;{pr.question}&rdquo;
                              </strong>
                              <div className="btn-row">
                                <button
                                  type="button"
                                  className="btn btn-xs btn-gold"
                                  onClick={() => setActivePromptModal({ beatId: b.id, promptId: pr.id })}
                                >
                                  {pr.target === 'all' ? 'Open Poll Modal' : 'View Modal'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-xs btn-danger-outline"
                                  onClick={() =>
                                    sendAction('story_action', {
                                      subAction: 'remove_beat_prompt',
                                      beatId: b.id,
                                      promptId: pr.id,
                                    })
                                  }
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                            {(pr.options || []).length > 0 && (
                              <div className="btn-row mt-xs" style={{ flexWrap: 'wrap', gap: '4px' }}>
                                {pr.options!.map((opt, oIdx) => (
                                  <span key={`${opt}-${oIdx}`} className="tag tag-gold">
                                    Option {oIdx + 1}: {opt}
                                  </span>
                                ))}
                              </div>
                            )}
                            {pr.triggeredScenario && (
                              <div
                                className="small mt-xs"
                                style={{
                                  padding: '6px 8px',
                                  borderRadius: '6px',
                                  background: 'rgba(6, 78, 59, 0.35)',
                                  border: '1px solid #10b981',
                                  color: '#ecfdf5',
                                }}
                              >
                                <div>
                                  <span className="tag tag-green">IF &ldquo;{pr.triggeredOption}&rdquo; TRIGGERED</span>{' '}
                                  {pr.triggeredScenario}
                                </div>
                                {(pr.triggeredStatCheckResults || []).map((r) => (
                                  <div key={`${r.characterId}-${r.statKey}`} className="small mt-xs" style={{ color: r.passed ? '#6ee7b7' : '#fca5a5' }}>
                                    • <b>{r.characterName}</b> {r.statKey} Check: {r.total} vs DC {r.dc} [{r.passed ? `PASS: ${r.rewardSummary}` : 'FAIL'}]
                                  </div>
                                ))}
                                {pr.triggeredRewardSummary && (
                                  <div className="small mt-xs" style={{ color: '#fbbf24' }}>
                                    • <b>Reward:</b> {pr.triggeredRewardSummary}
                                  </div>
                                )}
                                {pr.spawnedCombatBeatId && (
                                  <div className="mt-xs">
                                    <button
                                      type="button"
                                      className="btn btn-xs btn-crimson"
                                      onClick={() => setActiveBeatDetailId(pr.spawnedCombatBeatId!)}
                                    >
                                      Go to Generated Combat Beat ({pr.spawnedCombatBeatTitle || 'Combat'}) &rarr;
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                            {(pr.answers || []).length > 0 ? (
                              <div className="list-stack mt-xs">
                                {pr.answers.map((ans) => (
                                  <div key={ans.id} className="small" style={{ color: '#e2e8f0', paddingLeft: '6px', borderLeft: '2px solid #38bdf8' }}>
                                    <b style={{ color: '#38bdf8' }}>{ans.characterName}:</b> &ldquo;{ans.answer}&rdquo;
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="muted small mt-xs">Waiting for response from {pr.target === 'all' ? 'the group' : pr.targetName}...</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <details className="sub-details mt-xs">
                      <summary>+ Ask Adventurers a Question on This Beat</summary>
                      <div className="stack-form mt-xs">
                        <div className="grid-2">
                          <label>
                            <span>Who to Ask</span>
                            <select
                              value={liveAskInputs[b.id]?.target || 'all'}
                              onChange={(e) =>
                                setLiveAskInputs((prev) => ({
                                  ...prev,
                                  [b.id]: {
                                    question: prev[b.id]?.question || '',
                                    target: e.target.value,
                                    optionsText: prev[b.id]?.optionsText || '',
                                  },
                                }))
                              }
                            >
                              <option value="all">Ask the Group (All Adventurers)</option>
                              {chars.map((c) => (
                                <option key={c.id} value={c.id}>Ask {c.name}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Answer Options (Comma-separated, optional)</span>
                            <input
                              type="text"
                              placeholder="e.g. Open the gate, Inspect runes, Fall back"
                              value={liveAskInputs[b.id]?.optionsText || ''}
                              onChange={(e) =>
                                setLiveAskInputs((prev) => ({
                                  ...prev,
                                  [b.id]: {
                                    question: prev[b.id]?.question || '',
                                    target: prev[b.id]?.target || 'all',
                                    optionsText: e.target.value,
                                  },
                                }))
                              }
                            />
                          </label>
                        </div>
                        <div className="btn-row" style={{ gap: '6px', alignItems: 'flex-end' }}>
                          <label style={{ flex: 1 }}>
                            <span>Question for Adventurer(s)</span>
                            <input
                              type="text"
                              placeholder="e.g. What do you do when the guardian speaks?"
                              value={liveAskInputs[b.id]?.question || ''}
                              onChange={(e) =>
                                setLiveAskInputs((prev) => ({
                                  ...prev,
                                  [b.id]: {
                                    question: e.target.value,
                                    target: prev[b.id]?.target || 'all',
                                    optionsText: prev[b.id]?.optionsText || '',
                                  },
                                }))
                              }
                            />
                          </label>
                          <button
                            type="button"
                            className="btn btn-xs btn-cyan"
                            onClick={async () => {
                              const q = (liveAskInputs[b.id]?.question || '').trim();
                              const t = liveAskInputs[b.id]?.target || 'all';
                              const opts = (liveAskInputs[b.id]?.optionsText || '')
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean);
                              if (!q) {
                                pushLocalToast({ title: 'QUESTION NEEDED', message: 'Type a question to ask.', category: 'warning' });
                                return;
                              }
                              const res = await sendAction<{ beat?: { id: string; prompts?: Array<{ id: string }> } }>('story_action', {
                                subAction: 'ask_beat_prompt',
                                beatId: b.id,
                                question: q,
                                target: t,
                                options: opts,
                              });
                              setLiveAskInputs((prev) => ({ ...prev, [b.id]: { question: '', target: t, optionsText: '' } }));
                              const latestPrompt = res?.beat?.prompts?.[res.beat.prompts.length - 1];
                              if (latestPrompt) {
                                setActivePromptModal({ beatId: b.id, promptId: latestPrompt.id });
                              }
                            }}
                          >
                            Ask &amp; Open Poll
                          </button>
                        </div>
                      </div>
                    </details>
                    <div className="btn-row mt-xs">
                      <button
                        type="button"
                        className={`btn btn-xs ${
                          b.beatType === 'exploration' || b.beatType === 'settlement_build' || b.beatType === 'exploration_hub'
                            ? 'btn-cyan'
                            : 'btn-gold'
                        }`}
                        onClick={() => setActiveBeatDetailId(b.id)}
                      >
                        {b.beatType === 'exploration'
                          ? 'Open Trail'
                          : b.beatType === 'settlement_build'
                            ? 'Open Camp'
                            : b.beatType === 'exploration_hub'
                              ? 'Open Hub'
                              : 'View Beat'}
                      </button>
                      {isCombatBeat(b) && (
                        <button type="button" className="btn btn-xs btn-outline" onClick={() => setActiveBeatMapId(b.id)}>
                          View Map ({b.arena?.cols || 20}×{b.arena?.rows || 20})
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn btn-xs ${b.presented ? 'btn-outline' : 'btn-cyan'}`}
                        onClick={() =>
                          sendAction('story_action', {
                            subAction: b.presented ? 'hide_beat' : 'present_beat',
                            beatId: b.id,
                          })
                        }
                      >
                        {b.presented ? 'Hide from Adventurers' : 'Present to Adventurers'}
                      </button>
                      {(b.encounters || []).length > 0 && (
                        <button
                          type="button"
                          className={`btn btn-xs ${unspawnedCount > 0 && b.status !== 'resolved' ? 'btn-crimson' : 'btn-outline'}`}
                          disabled={unspawnedCount === 0 || b.status === 'resolved'}
                          onClick={async () => {
                            const res = await sendAction<{ spawned?: unknown[] }>('story_action', {
                              subAction: 'spawn_beat_monsters',
                              beatId: b.id,
                            });
                            if (!res) return;
                            pushLocalToast({
                              title: 'ENCOUNTER SPAWNED',
                              message: `Spawned ${res?.spawned?.length || 0} monster(s) from Story Beat.`,
                              category: 'combat',
                            });
                          }}
                        >
                          {unspawnedCount > 0 ? 'Spawn Monsters' : 'Monsters Spawned'}
                        </button>
                      )}
                      {(b.treasures || []).length > 0 && (
                        <button
                          type="button"
                          className="btn btn-xs btn-gold"
                          onClick={() =>
                            sendAction('story_action', {
                              subAction: 'award_beat_treasure',
                              beatId: b.id,
                              characterId: lootTarget || 'all',
                            })
                          }
                        >
                          Award Treasure
                        </button>
                      )}
                      {b.status !== 'resolved' && (
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() =>
                            sendAction('story_action', { subAction: 'set_status', beatId: b.id, status: 'resolved' })
                          }
                        >
                          Resolve
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs btn-danger-outline"
                        onClick={() => sendAction('story_action', { subAction: 'delete_beat', beatId: b.id })}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="rpg-town-empty">
                <strong>No Story Beats Yet</strong>
                <div className="small muted">Pick a quick preset or describe a scene in 1 line.</div>
                <div className="btn-row mt-xs" style={{ justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-cyan"
                    onClick={() => {
                      handleSelectPreset('ambush');
                      setStoryViewTab('create');
                    }}
                  >
                    ⚔️ Ambush
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-gold"
                    onClick={() => {
                      handleSelectPreset('choice');
                      setStoryViewTab('create');
                    }}
                  >
                    💬 Story Scene
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => {
                      handleSelectPreset('exploration');
                      setStoryViewTab('create');
                    }}
                  >
                    🧭 Exploration
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setStoryViewTab('create')}
                  >
                    + Create Beat
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {storyViewTab === 'create' && (
        <div className={`panel ${beatType === 'combat' || beatType === 'exploration' ? 'card-glow-cyan' : 'card-glow-gold'}`}>
          <div className="dm-form-head">
            <div className="dm-form-head-row">
              <h3>+ Create Beat</h3>
              <span
                className={`tag ${
                  beatType === 'exploration'
                    ? 'tag-green'
                    : beatType === 'combat'
                      ? 'tag-cyan'
                      : 'tag-purple'
                }`}
              >
                {beatType === 'exploration'
                  ? 'EXPLORATION TRAIL'
                  : beatType === 'combat'
                    ? 'COMBAT ARENA'
                    : 'NARRATION & Q&A'}
              </span>
            </div>

            <div className="dm-preset-strip" role="group" aria-label="Quick Beat Presets">
              {BEAT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`dm-preset-chip ${activePreset === p.id ? 'active' : ''}`}
                  onClick={() => handleSelectPreset(p.id)}
                >
                  <span>{p.icon}</span>
                  <span>{p.label}</span>
                </button>
              ))}
            </div>

            {(beatType === 'exploration' || activePreset === 'exploration') && (
              <div className="grid-3" id="dm-exp-composer-inputs">
                <label>
                  <span>Origin</span>
                  <input
                    type="text"
                    id="dm-exp-origin"
                    placeholder="e.g. Ashgate City"
                    value={expOrigin}
                    onChange={(e) => {
                      const val = e.target.value;
                      setExpOrigin(val);
                      setDraftExploration((prev) => {
                        if (!prev) return prev;
                        const label = val.trim() || `${floor}F Trailhead`;
                        return {
                          ...prev,
                          originLabel: label,
                          nodes: prev.nodes.map((n) => (n.kind === 'origin' ? { ...n, title: label } : n)),
                        };
                      });
                    }}
                  />
                </label>
                <label>
                  <span>Destination</span>
                  <input
                    type="text"
                    id="dm-exp-destination"
                    placeholder="e.g. Obsidian Gate"
                    value={expDestination}
                    onChange={(e) => {
                      const val = e.target.value;
                      setExpDestination(val);
                      setDraftExploration((prev) => {
                        if (!prev) return prev;
                        const label = val.trim() || `${floor}F Sanctuary Gate`;
                        return {
                          ...prev,
                          destinationLabel: label,
                          nodes: prev.nodes.map((n) => (n.kind === 'destination' ? { ...n, title: label } : n)),
                        };
                      });
                    }}
                  />
                </label>
                <label>
                  <span>Node Count (5–10)</span>
                  <input
                    type="number"
                    id="dm-exp-node-count"
                    min={5}
                    max={10}
                    value={expNodeCountInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setExpNodeCountInput(raw);
                      if (raw.trim() === '') return;
                      const parsed = Math.trunc(Number(raw));
                      if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 10) {
                        setExpNodeCount(parsed);
                        syncUneditedExplorationNodeCount(parsed);
                      }
                    }}
                    onBlur={() => {
                      if (expNodeCountInput.trim() === '') {
                        setExpNodeCountInput(String(expNodeCount));
                        return;
                      }
                      const parsed = Math.trunc(Number(expNodeCountInput));
                      const clamped = Number.isFinite(parsed)
                        ? Math.max(5, Math.min(10, parsed))
                        : expNodeCount || 7;
                      setExpNodeCount(clamped);
                      setExpNodeCountInput(String(clamped));
                      syncUneditedExplorationNodeCount(clamped);
                    }}
                  />
                </label>
              </div>
            )}

            <div className="dm-manifest-bar">
              {beatType === 'exploration' || activePreset === 'exploration' ? (
                <textarea
                  rows={3}
                  placeholder="Paste exploration notes or bullet stops (e.g. 1st encounter: Goblins with chest, 2nd: Save Caravan...)"
                  value={scenePrompt}
                  onChange={(e) => setScenePrompt(e.target.value)}
                />
              ) : (
                <input
                  type="text"
                  placeholder={activePresetMeta.placeholder}
                  value={scenePrompt}
                  onChange={(e) => setScenePrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleManifestBeat();
                    }
                  }}
                />
              )}
              <button
                type="button"
                id="btn-auto-generate-beat"
                className={`btn btn-sm ${beatType === 'combat' || beatType === 'exploration' ? 'btn-cyan' : 'btn-gold'}`}
                disabled={manifesting}
                onClick={handleManifestBeat}
              >
                {manifesting
                  ? 'Manifesting...'
                  : beatType === 'exploration' || activePreset === 'exploration'
                    ? `✨ Manifest Trail (${floor}F)`
                    : `✨ Manifest Beat (${floor}F)`}
              </button>
            </div>

            {manifestBanner && (
              <div className="dm-manifest-banner">
                <span>✨ {manifestBanner}</span>
                <button type="button" className="btn btn-xs btn-outline" onClick={() => setManifestBanner('')}>
                  Dismiss
                </button>
              </div>
            )}
          </div>

          <form id="dm-add-beat-form" className="stack-form" onSubmit={handleUnifiedCreateBeat}>
            <label>
              <span>Beat Title</span>
              <input
                type="text"
                placeholder={
                  beatType === 'exploration'
                    ? 'e.g. 1F • Ashgate City to Obsidian Gate'
                    : beatType === 'combat'
                      ? 'e.g. 1F • Mossy Bridge Ambush'
                      : 'e.g. 1F • Whispers at the Gate'
                }
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>

            <label>
              <span>Narration (Shown to Adventurers)</span>
              <textarea
                rows={2}
                placeholder="Describe the scene unfolding before the Adventurers..."
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
              />
            </label>

            <div className="dm-config-pill">
              <div className="dm-config-summary">
                <span
                  className={`tag ${
                    beatType === 'exploration'
                      ? 'tag-green'
                      : beatType === 'combat'
                        ? 'tag-cyan'
                        : 'tag-purple'
                  }`}
                >
                  {beatType === 'exploration'
                    ? '🧭 Exploration'
                    : beatType === 'combat'
                      ? '⚔️ Combat'
                      : '💬 Narration'}
                </span>
                <span className="tag tag-gold">{floor}F</span>
                {beatType === 'exploration' && draftExploration && (
                  <span className="tag tag-cyan">{draftExploration.nodes.length} Nodes</span>
                )}
                {beatType === 'combat' && <span className="tag tag-outline">{gridSize}×{gridSize}</span>}
                {beatType === 'combat' && stagedMonsters.length > 0 && (
                  <span className="tag tag-crimson">{stagedMonsters.length} Monster{stagedMonsters.length > 1 ? 's' : ''}</span>
                )}
                {stagedNpcs.length > 0 && <span className="tag tag-green">{stagedNpcs.length} NPC</span>}
                {beatType === 'combat' && draftChests.length > 0 && (
                  <span className="tag tag-gold">{draftChests.length} Chest</span>
                )}
                {stagedTreasures.length > 0 && <span className="tag tag-gold">{stagedTreasures.length} Loot</span>}
                {pendingPromptCount > 0 && <span className="tag tag-purple">{pendingPromptCount} Q&amp;A</span>}
                {dmSecret.trim() && <span className="tag tag-green">Secret</span>}
              </div>
              <button
                type="button"
                className="btn btn-xs btn-outline"
                onClick={() => setCustomizeOpen((v) => !v)}
              >
                {customizeOpen ? 'Hide Customize ▴' : 'Customize ▾'}
              </button>
            </div>

            {beatType === 'exploration' && draftExploration && (
              <div id="dm-exp-trail-editor" className="dm-customize-panel">
                <div className="item-card-top">
                  <strong className="small">
                    🧭 Trail Preview &amp; Inline Node Editor ({draftExploration.nodes.length} Nodes)
                  </strong>
                  <div className="btn-row">
                    <span className="tag tag-cyan">{getFloorThemeLabel(draftExploration.biome)}</span>
                    <select
                      aria-label="Override Trail Weather"
                      value={draftExploration.weather.id || 'overcast_calm'}
                      onChange={(e) => {
                        const preset =
                          EXPLORATION_WEATHER_PRESETS.find((w) => w.id === e.target.value) ||
                          EXPLORATION_WEATHER_PRESETS[0];
                        setDraftExploration((prev) => (prev ? { ...prev, weather: preset } : prev));
                      }}
                      style={{ fontSize: '0.78rem', padding: '4px 8px', minHeight: '30px' }}
                    >
                      {!EXPLORATION_WEATHER_PRESETS.some((w) => w.id === draftExploration.weather.id) && (
                        <option value={draftExploration.weather.id}>{draftExploration.weather.label}</option>
                      )}
                      {EXPLORATION_WEATHER_PRESETS.map((w) => (
                        <option key={w.id} value={w.id}>
                          🌤️ {w.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <ExplorationMapSvg
                  exploration={draftExploration}
                  isDm={true}
                  showSecrets={true}
                  partyCount={Math.max(1, chars.length)}
                  onSelectNode={(nodeId) => setSelectedExpNodeId(nodeId)}
                />

                <div className="dm-tap-node-wrap" id="dm-exp-node-list">
                  <div className="small muted">Tap any waypoint on the map or pill below to edit it:</div>
                  <div className="dm-node-pill-strip" role="tablist" aria-label="Trail Waypoints">
                    {draftExploration.nodes.map((node, idx) => (
                      <button
                        key={node.id}
                        type="button"
                        className={`chip-btn ${selectedDraftExpNode?.id === node.id ? 'active' : ''}`}
                        onClick={() => setSelectedExpNodeId(node.id)}
                      >
                        #{idx + 1} {node.title || node.id}
                      </button>
                    ))}
                  </div>

                  {selectedDraftExpNode && (
                    <div className="item-card dm-selected-node-card" id="dm-exp-selected-node-editor">
                      <div className="item-card-top" style={{ marginBottom: '6px' }}>
                        <strong className="small">
                          <span className="tag tag-cyan">
                            #{draftExploration.nodes.findIndex((n) => n.id === selectedDraftExpNode.id) + 1}
                          </span>{' '}
                          {selectedDraftExpNode.title || selectedDraftExpNode.id}
                        </strong>
                        <span className="tag tag-outline">{selectedDraftExpNode.kind.toUpperCase()}</span>
                      </div>
                      <div className="grid-2">
                        <label>
                          <span className="small muted">Node Title</span>
                          <input
                            type="text"
                            value={selectedDraftExpNode.title}
                            onChange={(e) =>
                              updateDraftExplorationNode(selectedDraftExpNode.id, { title: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          <span className="small muted">Node Kind</span>
                          <select
                            value={selectedDraftExpNode.kind}
                            onChange={(e) =>
                              updateDraftExplorationNode(selectedDraftExpNode.id, {
                                kind: e.target.value as ExplorationNodeKind,
                              })
                            }
                          >
                            {EXPLORATION_NODE_KINDS.map((k) => (
                              <option key={k.value} value={k.value}>
                                {k.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="grid-2 mt-xs">
                        <label>
                          <span className="small muted">Check DC (opt.)</span>
                          <input
                            type="number"
                            min={5}
                            max={35}
                            placeholder="Auto"
                            value={selectedDraftExpNode.checkDc ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (raw === '') {
                                updateDraftExplorationNode(selectedDraftExpNode.id, { checkDc: undefined });
                                return;
                              }
                              const parsed = Math.trunc(Number(raw));
                              if (Number.isFinite(parsed)) {
                                updateDraftExplorationNode(selectedDraftExpNode.id, { checkDc: parsed });
                              }
                            }}
                            onBlur={(e) => {
                              const raw = e.target.value.trim();
                              if (raw === '') return;
                              const parsed = Math.trunc(Number(raw));
                              const clamped = Number.isFinite(parsed) ? Math.max(5, Math.min(35, parsed)) : 12;
                              if (clamped !== selectedDraftExpNode.checkDc) {
                                updateDraftExplorationNode(selectedDraftExpNode.id, { checkDc: clamped });
                              }
                            }}
                          />
                        </label>
                        <label>
                          <span className="small muted">Ambush Tier Override</span>
                          <select
                            value={selectedDraftExpNode.ambushTierOverride || 'auto'}
                            onChange={(e) =>
                              updateDraftExplorationNode(selectedDraftExpNode.id, {
                                ambushTierOverride: e.target.value as 'auto' | 'skirmish' | 'combat_beat',
                              })
                            }
                          >
                            <option value="auto">Auto (Threat-Scaled)</option>
                            <option value="skirmish">Quick Skirmish</option>
                            <option value="combat_beat">Full Combat Beat</option>
                          </select>
                        </label>
                      </div>
                      <label className="mt-xs">
                        <span className="small muted">Node Description</span>
                        <textarea
                          rows={2}
                          value={selectedDraftExpNode.description}
                          onChange={(e) =>
                            updateDraftExplorationNode(selectedDraftExpNode.id, { description: e.target.value })
                          }
                        />
                      </label>
                      <label className="mt-xs">
                        <span className="small muted">DM Waypoint Note (Secret)</span>
                        <input
                          type="text"
                          placeholder="Hidden DM note for this waypoint..."
                          value={selectedDraftExpNode.dmNote || ''}
                          onChange={(e) =>
                            updateDraftExplorationNode(selectedDraftExpNode.id, {
                              dmNote: e.target.value || null,
                            })
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}

            {customizeOpen && (
              <div className="dm-customize-panel">
                <div className="dm-customize-tabs" role="tablist" aria-label="Customize Beat Sections">
                  {customizeTabs.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`chip-btn ${customizeSection === t.id ? 'active' : ''}`}
                      onClick={() => setCustomizeSection(t.id)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {customizeSection === 'settings' && (
                  <div className="stack-form">
                    <div className="btn-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={`btn btn-xs ${beatType === 'combat' ? 'btn-cyan' : 'btn-outline'}`}
                        onClick={() => handleSwitchBeatType('combat')}
                      >
                        ⚔️ Combat Arena
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${beatType === 'narration' ? 'btn-gold' : 'btn-outline'}`}
                        onClick={() => handleSwitchBeatType('narration')}
                      >
                        💬 Narration &amp; Q&amp;A
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${beatType === 'exploration' ? 'btn-cyan' : 'btn-outline'}`}
                        onClick={() => handleSwitchBeatType('exploration')}
                      >
                        🧭 Exploration Trail
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${beatType === 'settlement_build' ? 'btn-cyan' : 'btn-outline'}`}
                        onClick={() => handleSwitchBeatType('settlement_build')}
                      >
                        🏕️ Settlement Build
                      </button>
                      <button
                        type="button"
                        className={`btn btn-xs ${beatType === 'exploration_hub' ? 'btn-cyan' : 'btn-outline'}`}
                        onClick={() => handleSwitchBeatType('exploration_hub')}
                      >
                        🗺️ Exploration Hub
                      </button>
                    </div>
                    <div className="dm-grid-compact-2">
                      <label>
                        <span>Unlocked Tower Floor</span>
                        <select
                          id="dm-beat-floor-select"
                          value={floor}
                          onChange={(e) => {
                            const nextFloor = Number(e.target.value || 1);
                            setFloor(nextFloor);
                            applyMonsterFloorScale(nextFloor);
                            applyChestTierScale(draftChestTier, nextFloor);
                            const flObj = unlockedFloors.find((f) => Number(f.number) === nextFloor);
                            const themeId = flObj?.theme || 'forest';
                            setDraftBiome(themeId);
                            if (beatType === 'combat') {
                              handleGenerateDraftTerrain(themeId, draftPrompt.trim());
                            } else if (beatType === 'exploration') {
                              setDraftExploration((prev) => (prev ? { ...prev, biome: themeId } : prev));
                            }
                          }}
                        >
                          {unlockedFloors.length > 0 ? (
                            unlockedFloors.map((fl) => (
                              <option key={fl.number} value={fl.number}>
                                {fl.number}F • {getFloorThemeLabel(fl.theme)}
                              </option>
                            ))
                          ) : (
                            <option value={1}>1F • Forest (Gate of Trials)</option>
                          )}
                        </select>
                      </label>
                      <div className="small muted" style={{ alignSelf: 'center' }}>
                        Milestone XP is awarded via Main Quests
                      </div>
                    </div>
                    {beatType === 'combat' && (
                      <div className="dm-grid-compact-2">
                        <label>
                          <span>Arena Grid Size</span>
                          <select value={gridSize} onChange={(e) => setGridSize(Number(e.target.value || 20))}>
                            <option value={20}>20 × 20</option>
                            <option value={25}>25 × 25</option>
                            <option value={30}>30 × 30</option>
                            <option value={40}>40 × 40</option>
                            <option value={50}>50 × 50</option>
                          </select>
                        </label>
                        <label>
                          <span>Max Combat Rounds</span>
                          <input type="number" min={1} max={100} value={maxRounds} onChange={(e) => setMaxRounds(Number(e.target.value || 20))} />
                        </label>
                      </div>
                    )}
                    <label>
                      <span>DM Secret Note (DM Eyes Only)</span>
                      <input
                        type="text"
                        placeholder="Hidden trap DC, twist, or consequence..."
                        value={dmSecret}
                        onChange={(e) => setDmSecret(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {customizeSection === 'monsters' && beatType === 'combat' && (
                  <div className="stack-form">
                    <div className="list-stack">
                      {stagedMonsters.map((m, i) => {
                        const baseMonsterName = m.name.replace(/\s+#\d+$/, '').trim().toLowerCase();
                        const isNewMonster = newMonsterNameSet.has(baseMonsterName);
                        return (
                          <div key={`${m.name}-${i}`} className="item-card">
                            <div className="item-card-top">
                              <strong>
                                {m.name} {m.floor ? <span className="tag tag-crimson">{m.floor}F</span> : null}
                                {isNewMonster ? <span className="tag tag-gold" style={{ marginLeft: '4px' }}>NEW</span> : null}
                              </strong>
                              <span>HP {m.maxHp} • AC {m.ac} • DR {m.dr} • {m.damageFormula}</span>
                              <button type="button" className="btn btn-xs btn-danger-outline" onClick={() => setStagedMonsters((prev) => prev.filter((_, idx) => idx !== i))}>
                                Remove
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="btn-row" style={{ alignItems: 'flex-end', gap: '8px' }}>
                      <label style={{ flex: 1 }}>
                        <span>Bestiary Preset</span>
                        <select
                          value={selectedPresetId}
                          onChange={(e) => {
                            const id = e.target.value;
                            setSelectedPresetId(id);
                            const b = (state.bestiary || []).find((x) => x.id === id);
                            if (b) {
                              setMonName(b.name);
                              applyMonsterFloorScale(monFloor, id);
                            }
                          }}
                        >
                          <option value="">-- Custom Monster --</option>
                          {(state.bestiary || []).map((b) => (
                            <option key={b.id} value={b.id}>
                              [{b.category || 'Custom'}] {b.name} (1F: {b.maxHp} HP / AC {b.ac})
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        id="btn-auto-generate-monsters"
                        className="btn btn-sm btn-cyan"
                        onClick={handleAutoGenerateMonsters}
                      >
                        Auto-Generate Monster(s)
                      </button>
                    </div>
                    <div className="grid-3">
                      <label><span>Monster Name</span><input type="text" placeholder="e.g. Goblin Gatekeeper" value={monName} onChange={(e) => setMonName(e.target.value)} /></label>
                      <label><span>Quantity</span><input type="number" min={1} max={20} value={monQty} onChange={(e) => setMonQty(Math.max(1, Math.min(20, Number(e.target.value || 1))))} /></label>
                      <label><span>Floor Level</span><input type="number" min={1} max={100} value={monFloor} onChange={(e) => applyMonsterFloorScale(Number(e.target.value || 1))} /></label>
                    </div>
                    <div className="grid-2">
                      <label><span>Attack Formula</span><input type="text" value={monAtk} onChange={(e) => setMonAtk(e.target.value)} /></label>
                      <label><span>Damage Dice</span><input type="text" value={monDmg} onChange={(e) => setMonDmg(e.target.value)} /></label>
                    </div>
                    <div className="grid-3">
                      <label><span>Max HP</span><input type="number" min={1} value={monHp} onChange={(e) => setMonHp(Number(e.target.value || 1))} /></label>
                      <label><span>AC</span><input type="number" value={monAc} onChange={(e) => setMonAc(Number(e.target.value || 10))} /></label>
                      <label><span>DR</span><input type="number" value={monDr} onChange={(e) => setMonDr(Number(e.target.value || 0))} /></label>
                    </div>
                    <div className="grid-2">
                      <label><span>Start X (opt.)</span><input type="number" min={1} max={100} placeholder="Auto" value={monX} onChange={(e) => setMonX(e.target.value)} /></label>
                      <label><span>Start Y (opt.)</span><input type="number" min={1} max={100} placeholder="Auto" value={monY} onChange={(e) => setMonY(e.target.value)} /></label>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-crimson"
                      onClick={() => {
                        if (!monName.trim()) {
                          pushLocalToast({ title: 'MONSTER NAME NEEDED', message: 'Enter a monster name before adding.', category: 'warning' });
                          return;
                        }
                        setStagedMonsters((prev) => [...prev, ...buildMonsterBatch()]);
                        setMonName('');
                        setMonQty(1);
                        setMonX('');
                        setMonY('');
                      }}
                    >
                      + Add Monster to Beat
                    </button>
                  </div>
                )}

                {customizeSection === 'npcs' && (
                  <div className="stack-form">
                    <div className="btn-row" style={{ alignItems: 'flex-end', gap: '8px' }}>
                      <label style={{ flex: 1 }}>
                        <span>NPC Roster Preset</span>
                        <select
                          value=""
                          onChange={(e) => {
                            const found = (state.npcRoster || []).find((n) => n.id === e.target.value);
                            if (found) {
                              setNpcName(found.name);
                              setNpcRole(found.role);
                              setNpcDialogue(found.dialogue);
                            }
                          }}
                        >
                          <option value="">-- Select from NPC Roster --</option>
                          {(state.npcRoster || []).map((n) => (
                            <option key={n.id} value={n.id}>
                              [{n.origin || 'Custom'} • {n.firstAppearedFloor}F • Lv {n.level}] {n.name} ({n.role})
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-cyan"
                        onClick={() => {
                          const roster = state.npcRoster || [];
                          if (roster.length === 0) return;
                          const pick = roster[Math.floor(Math.random() * roster.length)];
                          setStagedNpcs((prev) => [
                            ...prev,
                            {
                              name: pick.name,
                              npcRole: pick.role,
                              startX: null,
                              startY: null,
                              dialogue: pick.dialogue,
                              rewardType: 'none',
                              rewardItemName: '',
                              rewardXp: 50,
                            },
                          ]);
                          pushLocalToast({
                            title: 'NPC ATTACHED',
                            message: `Added ${pick.name} (Lv ${pick.level}, First Seen: ${pick.firstAppearedFloor}F) to beat.`,
                            category: 'info',
                          });
                        }}
                      >
                        Auto-Attach NPC
                      </button>
                    </div>
                    <div className="list-stack">
                      {stagedNpcs.map((n, i) => (
                        <div key={`${n.name}-${i}`} className="item-card">
                          <div className="item-card-top">
                            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <TokenIconSvg type="npc" name={n.name} iconId={n.iconId} npcRole={n.npcRole} size={20} />
                              {n.name} <span className="tag tag-green">{n.npcRole}</span>
                              {newNpcNameSet.has(n.name.trim().toLowerCase()) ? <span className="tag tag-gold">NEW</span> : null}
                            </strong>
                            <span>{n.startX && n.startY ? `Start (${n.startX}, ${n.startY})` : 'Auto Start'}</span>
                            <button type="button" className="btn btn-xs btn-danger-outline" onClick={() => setStagedNpcs((prev) => prev.filter((_, idx) => idx !== i))}>
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="grid-3">
                      <label><span>NPC Name</span><input type="text" placeholder="e.g. Tower Merchant" value={npcName} onChange={(e) => setNpcName(e.target.value)} /></label>
                      <label><span>Role / Title</span><input type="text" placeholder="e.g. Merchant, Ally" value={npcRole} onChange={(e) => setNpcRole(e.target.value)} /></label>
                      <label>
                        <span>NPC Icon</span>
                        <select value={npcIconId} onChange={(e) => setNpcIconId(e.target.value as NpcIconId | '')}>
                          <option value="">Auto-Detect</option>
                          {NPC_ICON_IDS.map((id) => (
                            <option key={id} value={id}>{TOKEN_ICON_META[id].label}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="grid-2">
                      <label><span>Start X (opt.)</span><input type="number" min={1} max={100} placeholder="Auto" value={npcX} onChange={(e) => setNpcX(e.target.value)} /></label>
                      <label><span>Start Y (opt.)</span><input type="number" min={1} max={100} placeholder="Auto" value={npcY} onChange={(e) => setNpcY(e.target.value)} /></label>
                    </div>
                    <label><span>Dialogue</span><input type="text" placeholder="e.g. Take this skill book for the next Floor!" value={npcDialogue} onChange={(e) => setNpcDialogue(e.target.value)} /></label>
                    <div className="grid-3">
                      <label>
                        <span>Talk Reward</span>
                        <select value={npcRewardType} onChange={(e) => setNpcRewardType(e.target.value)}>
                          <option value="none">Dialogue Only</option>
                          <option value="item">Give Item</option>
                          <option value="skill_book">Give Skill Book</option>
                          <option value="xp">Grant XP</option>
                        </select>
                      </label>
                      <label><span>Item / Skill Book</span><input type="text" placeholder="e.g. Shadow Step" value={npcRewardName} onChange={(e) => setNpcRewardName(e.target.value)} /></label>
                      <label><span>XP Amount</span><input type="number" min={0} value={npcRewardXp} onChange={(e) => setNpcRewardXp(Number(e.target.value || 0))} /></label>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      style={{ borderColor: 'rgba(16,185,129,0.7)', color: '#34d399' }}
                      onClick={() => {
                        if (!npcName.trim()) {
                          pushLocalToast({ title: 'NPC NAME NEEDED', message: 'Enter an NPC name before adding.', category: 'warning' });
                          return;
                        }
                        setStagedNpcs((prev) => [
                          ...prev,
                          {
                            name: npcName.trim(),
                            npcRole: npcRole.trim() || 'NPC',
                            ...(npcIconId ? { iconId: npcIconId } : {}),
                            startX: npcX ? Number(npcX) : null,
                            startY: npcY ? Number(npcY) : null,
                            dialogue: npcDialogue.trim(),
                            rewardType: npcRewardType,
                            rewardItemName: npcRewardName.trim(),
                            rewardXp: npcRewardXp,
                          },
                        ]);
                        setNpcName('');
                        setNpcRole('');
                        setNpcIconId('');
                        setNpcX('');
                        setNpcY('');
                        setNpcDialogue('');
                        setNpcRewardName('');
                      }}
                    >
                      + Add NPC to Beat
                    </button>
                  </div>
                )}

                {customizeSection === 'loot' && (
                  <div className="stack-form">
                    <div className="btn-row" style={{ alignItems: 'flex-end', gap: '8px' }}>
                      <label style={{ flex: 1 }}>
                        <span>Treasure Catalog ({floor}F Scaled)</span>
                        <select
                          value=""
                          onChange={(e) => {
                            const found = (state.treasureCatalog || []).find((t) => t.id === e.target.value);
                            if (found) {
                              const sc = scaleTreasureForFloor(found, floor);
                              setTrName(sc.name);
                              setTrCat(sc.category);
                              setTrGold(sc.scaledGold);
                              setTrStones(sc.scaledManaStones);
                              setTrDmg(sc.damageDice || '');
                            }
                          }}
                        >
                          <option value="">-- Select Equipment or Skill Book --</option>
                          {(state.treasureCatalog || []).map((t) => (
                            <option key={t.id} value={t.id}>
                              [{t.origin || 'Custom'} • {t.category === 'skill_book' ? 'Skill Book' : t.category} • {t.floorLevel}F] {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-gold"
                        onClick={() => {
                          const cat = state.treasureCatalog || [];
                          if (cat.length === 0) return;
                          const pick = cat[Math.floor(Math.random() * cat.length)];
                          const sc = scaleTreasureForFloor(pick, floor);
                          setStagedTreasures((prev) => [
                            ...prev,
                            {
                              id: `tr-${Date.now().toString(36)}`,
                              name: sc.name,
                              category: sc.category,
                              qty: 1,
                              gold: sc.scaledGold,
                              manaStones: sc.scaledManaStones,
                              slot: sc.slot || undefined,
                              attackBonus: sc.attackBonus,
                              damageDice: sc.damageDice || '',
                              acBonus: sc.acBonus,
                              drBonus: sc.drBonus,
                              notes: sc.notes,
                            },
                          ]);
                          pushLocalToast({
                            title: 'TREASURE ATTACHED',
                            message: `Added ${sc.name} (${floor}F scaled) to beat.`,
                            category: 'loot',
                          });
                        }}
                      >
                        Auto-Attach Treasure
                      </button>
                    </div>
                    <div className="list-stack">
                      {stagedTreasures.map((t, i) => (
                        <div key={`${t.name}-${i}`} className="item-card">
                          <div className="item-card-top">
                            <strong>
                              {t.name} <span className="tag tag-cyan">{t.category}</span>
                              {newTreasureNameSet.has(t.name.trim().toLowerCase()) ? <span className="tag tag-gold" style={{ marginLeft: '4px' }}>NEW</span> : null}
                            </strong>
                            <span>{t.gold ? `${t.gold}G ` : ''}{t.manaStones ? `${t.manaStones} Stones ` : ''}{t.damageDice || ''}</span>
                            <button type="button" className="btn btn-xs btn-danger-outline" onClick={() => setStagedTreasures((prev) => prev.filter((_, idx) => idx !== i))}>
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="grid-2">
                      <label><span>Item Name</span><input type="text" placeholder="e.g. Gate Key Blade" value={trName} onChange={(e) => setTrName(e.target.value)} /></label>
                      <label>
                        <span>Category</span>
                        <select value={trCat} onChange={(e) => setTrCat(e.target.value)}>
                          <option value="relic">Relic</option>
                          <option value="weapon">Weapon</option>
                          <option value="armor">Armor</option>
                          <option value="skill_book">Skill Book</option>
                          <option value="consumable">Consumable</option>
                        </select>
                      </label>
                    </div>
                    <div className="grid-3">
                      <label><span>Gold</span><input type="number" min={0} value={trGold} onChange={(e) => setTrGold(Number(e.target.value || 0))} /></label>
                      <label><span>Mana Stones</span><input type="number" min={0} value={trStones} onChange={(e) => setTrStones(Number(e.target.value || 0))} /></label>
                      <label><span>Weapon Dice</span><input type="text" placeholder="e.g. 2d6" value={trDmg} onChange={(e) => setTrDmg(e.target.value)} /></label>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-cyan"
                      onClick={() => {
                        if (!trName.trim() && trGold <= 0 && trStones <= 0) {
                          pushLocalToast({ title: 'TREASURE NEEDED', message: 'Enter an item name or gold.', category: 'warning' });
                          return;
                        }
                        setStagedTreasures((prev) => [
                          ...prev,
                          { id: `tr-${Date.now().toString(36)}`, name: trName.trim() || 'Gold Cache', category: trCat, qty: 1, gold: trGold, manaStones: trStones, damageDice: trDmg.trim() },
                        ]);
                        setTrName('');
                        setTrDmg('');
                      }}
                    >
                      + Add Treasure to Beat
                    </button>

                    {beatType === 'combat' && (
                      <>
                        <hr style={{ borderColor: 'rgba(148,163,184,0.18)', width: '100%' }} />
                        <div className="btn-row" style={{ alignItems: 'flex-end', gap: '8px' }}>
                          <label style={{ flex: 1 }}>
                            <span>Arena Chest Tier ({floor}F Scaled)</span>
                            <select
                              value={draftChestTier}
                              onChange={(e) => applyChestTierScale(e.target.value as ChestTier, floor)}
                            >
                              {CHEST_TIERS.map((ct) => {
                                const def = getChestDefaultsForFloor(ct, floor, state.chestCatalog);
                                return (
                                  <option key={ct} value={ct}>
                                    {ct} Chest ({floor}F: {def.gold}G • {def.manaStones} Stones)
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                          <button
                            type="button"
                            className="btn btn-sm btn-gold"
                            onClick={() => {
                              const def = getChestDefaultsForFloor(draftChestTier, floor, state.chestCatalog);
                              const cx = Math.max(1, Math.min(gridSize - 2, Math.floor(Math.random() * (gridSize - 4)) + 2));
                              const cy = Math.max(1, Math.min(gridSize - 5, Math.floor(Math.random() * (gridSize - 6)) + 2));
                              setDraftChests((prev) => [
                                ...prev,
                                { name: def.name, tier: draftChestTier, gold: def.gold, manaStones: def.manaStones, itemName: '', x: cx, y: cy },
                              ]);
                              pushLocalToast({
                                title: 'CHEST ATTACHED',
                                message: `Placed ${def.name} at (${cx + 1}, ${cy + 1}).`,
                                category: 'loot',
                              });
                            }}
                          >
                            Auto-Generate Chest
                          </button>
                        </div>
                        <div className="list-stack">
                          {draftChests.map((c, idx) => (
                            <div key={`${c.name}-${idx}`} className="item-card">
                              <div className="item-card-top">
                                <strong>{c.name} <span className="tag tag-gold">{c.tier}</span></strong>
                                <span>({c.x + 1}, {c.y + 1}) • {c.gold}G • {c.manaStones} Stones{c.itemName ? ` • ${c.itemName}` : ''}</span>
                                <button type="button" className="btn btn-xs btn-danger-outline" onClick={() => setDraftChests((prev) => prev.filter((_, i) => i !== idx))}>
                                  Remove
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="grid-2">
                          <label><span>Chest Name</span><input type="text" value={chestFormName} onChange={(e) => setChestFormName(e.target.value)} /></label>
                          <label><span>Bonus Item (opt.)</span><input type="text" placeholder="Auto-rolls from Tier" value={chestFormItem} onChange={(e) => setChestFormItem(e.target.value)} /></label>
                        </div>
                        <div className="grid-4">
                          <label><span>Gold</span><input type="number" min={0} value={chestFormGold} onChange={(e) => setChestFormGold(Math.max(0, Number(e.target.value || 0)))} /></label>
                          <label><span>Mana Stones</span><input type="number" min={0} value={chestFormStones} onChange={(e) => setChestFormStones(Math.max(0, Number(e.target.value || 0)))} /></label>
                          <label><span>Col X</span><input type="number" min={1} max={gridSize} placeholder="Auto" value={chestFormX} onChange={(e) => setChestFormX(e.target.value)} /></label>
                          <label><span>Row Y</span><input type="number" min={1} max={gridSize} placeholder="Auto" value={chestFormY} onChange={(e) => setChestFormY(e.target.value)} /></label>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-gold"
                          onClick={() => {
                            const cx = chestFormX ? Math.max(0, Math.min(gridSize - 1, Number(chestFormX) - 1)) : Math.floor(gridSize / 2);
                            const cy = chestFormY ? Math.max(0, Math.min(gridSize - 1, Number(chestFormY) - 1)) : Math.max(1, Math.floor(gridSize / 3));
                            setDraftChests((prev) => [
                              ...prev,
                              {
                                name: chestFormName.trim() || `${draftChestTier} Chest`,
                                tier: draftChestTier,
                                gold: chestFormGold,
                                manaStones: chestFormStones,
                                itemName: chestFormItem.trim(),
                                x: cx,
                                y: cy,
                              },
                            ]);
                            setChestFormItem('');
                            setChestFormX('');
                            setChestFormY('');
                          }}
                        >
                          + Add Chest to Beat
                        </button>
                      </>
                    )}
                  </div>
                )}

                {customizeSection === 'map' && beatType === 'combat' && (
                  <div id="beat-map-designer-details" className="stack-form">
                    <div className="grid-3">
                      <label>
                        <span>Arena Theme / Biome</span>
                        <select
                          value={draftBiome}
                          onChange={(e) => {
                            setDraftBiome(e.target.value);
                            handleGenerateDraftTerrain(e.target.value, draftPrompt.trim());
                          }}
                        >
                          {FLOOR_THEMES.map((t) => (
                            <option key={t.id} value={t.id}>{t.label}</option>
                          ))}
                        </select>
                      </label>
                      <label style={{ gridColumn: 'span 2' }}>
                        <span>Terrain Prompt (Auto-Generate)</span>
                        <div className="btn-row" style={{ gap: '6px' }}>
                          <input type="text" placeholder="e.g. misty forest split by a winding river..." style={{ flex: 1 }} value={draftPrompt} onChange={(e) => setDraftPrompt(e.target.value)} />
                          <button type="button" className="btn btn-xs btn-cyan" onClick={() => handleGenerateDraftTerrain()}>Auto-Generate Map</button>
                        </div>
                      </label>
                    </div>
                    <div className="demo-chips">
                      {chars.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          className={`chip-btn ${draftTool?.kind === 'player' && draftTool.id === ch.id ? 'active' : ''}`}
                          onClick={() => setDraftTool({ kind: 'player', id: ch.id })}
                        >
                          {ch.name.split(' ')[0]}
                        </button>
                      ))}
                      {stagedMonsters.map((m, idx) => (
                        <button
                          key={`${m.name}-${idx}`}
                          type="button"
                          className={`chip-btn ${draftTool?.kind === 'monster' && draftTool.index === idx ? 'active' : ''}`}
                          style={{ borderColor: 'rgba(239,68,68,0.6)' }}
                          onClick={() => setDraftTool({ kind: 'monster', index: idx })}
                        >
                          {m.name}
                        </button>
                      ))}
                      {stagedNpcs.map((n, idx) => (
                        <button
                          key={`${n.name}-${idx}`}
                          type="button"
                          className={`chip-btn ${draftTool?.kind === 'npc' && draftTool.index === idx ? 'active' : ''}`}
                          style={{ borderColor: 'rgba(16,185,129,0.7)', color: '#34d399' }}
                          onClick={() => setDraftTool({ kind: 'npc', index: idx })}
                        >
                          {n.name}
                        </button>
                      ))}
                      <button type="button" className={`chip-btn ${draftTool?.kind === 'chest' ? 'active' : ''}`} style={{ borderColor: 'rgba(251,191,36,0.7)', color: '#fbbf24' }} onClick={() => setDraftTool({ kind: 'chest' })}>+ Chest ({draftChestTier})</button>
                      {VALID_TERRAIN_TYPES.map((tt) => (
                        <button
                          key={tt}
                          type="button"
                          title={TERRAIN_EFFECT_META[tt].shortHint}
                          className={`chip-btn ${draftTool?.kind === tt ? 'active' : ''}`}
                          style={{ borderColor: TERRAIN_CHIP_STYLES[tt].border, color: TERRAIN_CHIP_STYLES[tt].color }}
                          onClick={() => setDraftTool({ kind: tt })}
                        >
                          {TERRAIN_CHIP_STYLES[tt].label}
                        </button>
                      ))}
                    </div>
                    <div className="muted small" id="beat-draft-hint">{draftHint}</div>
                    <div className="arena-scroll-wrap" style={{ maxHeight: '340px' }}>
                      <canvas
                        ref={draftCanvasRef}
                        id="beat-draft-canvas"
                        className="beat-arena-canvas"
                        width={440}
                        height={440}
                        onClick={handleDraftCanvasClick}
                        onMouseMove={(ev) => {
                          const canvas = draftCanvasRef.current;
                          if (!canvas) return;
                          const cell = getScaledCanvasCell(canvas, ev.clientX, ev.clientY, 0, getArenaCellPx(gridSize, 'draft'));
                          if (cell.x >= 0 && cell.x < gridSize && cell.y >= 0 && cell.y < gridSize) {
                            setDraftHoverCell(cell);
                          } else {
                            setDraftHoverCell(null);
                          }
                        }}
                        onMouseLeave={() => setDraftHoverCell(null)}
                      />
                    </div>
                  </div>
                )}

                {customizeSection === 'questions' && (
                  <div className="stack-form">
                    {narStagedPrompts.length > 0 && (
                      <div className="list-stack">
                        {narStagedPrompts.map((p, idx) => (
                          <div key={`${p.question}-${idx}`} className="item-card">
                            <div className="item-card-top">
                              <strong>
                                <span className="tag tag-cyan">{p.target === 'all' ? 'Ask Group' : `Ask ${p.targetName}`}</span>{' '}
                                &ldquo;{p.question}&rdquo;
                              </strong>
                              <button
                                type="button"
                                className="btn btn-xs btn-danger-outline"
                                onClick={() => setNarStagedPrompts((prev) => prev.filter((_, i) => i !== idx))}
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid-2">
                      <label>
                        <span>Choose Who to Ask</span>
                        <select value={narTarget} onChange={(e) => setNarTarget(e.target.value)}>
                          <option value="all">Ask the Group (All Adventurers)</option>
                          {chars.map((c) => (
                            <option key={c.id} value={c.id}>Ask {c.name} (Lv {c.level})</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Question / Decision Prompt</span>
                        <input
                          type="text"
                          placeholder="e.g. Do you drink from the chalice or inspect the runes?"
                          value={narQuestion}
                          onChange={(e) => setNarQuestion(e.target.value)}
                        />
                      </label>
                    </div>

                    <label>
                      <span>Answer Options (Optional — Adventurers can pick or type their own)</span>
                      <div className="btn-row" style={{ gap: '6px' }}>
                        <input
                          type="text"
                          style={{ flex: 1 }}
                          placeholder="e.g. Inspect the ancient runes"
                          value={narOptionDraft}
                          onChange={(e) => setNarOptionDraft(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() => {
                            const clean = narOptionDraft.trim();
                            if (!clean) return;
                            setNarOptions((prev) => [...prev, clean]);
                            setNarOptionDraft('');
                          }}
                        >
                          + Add Option
                        </button>
                      </div>
                    </label>

                    {narOptions.length > 0 && (
                      <div className="stack-form">
                        <div className="btn-row" style={{ flexWrap: 'wrap', gap: '6px' }}>
                          {narOptions.map((opt, oIdx) => (
                            <span key={`${opt}-${oIdx}`} className="tag tag-gold" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              Option {oIdx + 1}: {opt}
                              <button
                                type="button"
                                style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', padding: 0, fontWeight: 700 }}
                                onClick={() => setNarOptions((prev) => prev.filter((_, i) => i !== oIdx))}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>

                        <div className="list-stack">
                          {narOptions.map((opt, oIdx) => {
                            const branchVal: DraftBranchConfig = {
                              ...DEFAULT_DRAFT_BRANCH,
                              ...(narBranches[opt] || {}),
                            };
                            const updateBranch = (patch: Partial<DraftBranchConfig>) =>
                              setNarBranches((prev) => ({
                                ...prev,
                                [opt]: {
                                  ...DEFAULT_DRAFT_BRANCH,
                                  ...(prev[opt] || {}),
                                  ...patch,
                                },
                              }));

                            return (
                              <div key={`branch-${opt}-${oIdx}`} className="item-card" style={{ borderColor: 'rgba(168, 85, 247, 0.45)', padding: '8px 10px' }}>
                                <div className="small" style={{ marginBottom: '6px', color: '#fbbf24', fontWeight: 700 }}>
                                  IF Option {oIdx + 1}: &ldquo;{opt}&rdquo; &rarr; THEN:
                                </div>
                                <textarea
                                  rows={2}
                                  placeholder={`Outcome if Adventurers choose "${opt}"...`}
                                  value={branchVal.scenario}
                                  onChange={(e) => updateBranch({ scenario: e.target.value })}
                                />
                                <div className="grid-2 mt-xs">
                                  <label>
                                    <span className="small muted">Stat Check ({floor}F)</span>
                                    <select
                                      value={branchVal.statCheckStat}
                                      onChange={(e) => updateBranch({ statCheckStat: e.target.value, statCheckDc: 11 + Math.floor(floor * 1.2) })}
                                    >
                                      <option value="">No Stat Check</option>
                                      <option value="STR">STR</option>
                                      <option value="AGI">AGI</option>
                                      <option value="VIT">VIT</option>
                                      <option value="INT">INT</option>
                                      <option value="PER">PER</option>
                                      <option value="LUCK">LUCK</option>
                                    </select>
                                  </label>
                                  {branchVal.statCheckStat ? (
                                    <label>
                                      <span className="small muted">DC</span>
                                      <input
                                        type="number"
                                        min={5}
                                        max={40}
                                        value={branchVal.statCheckDc}
                                        onChange={(e) => updateBranch({ statCheckDc: Math.max(5, Number(e.target.value || 12)) })}
                                      />
                                    </label>
                                  ) : (
                                    <label>
                                      <span className="small muted">DM Note (opt.)</span>
                                      <input
                                        type="text"
                                        placeholder="Consequence note..."
                                        value={branchVal.dmNote}
                                        onChange={(e) => updateBranch({ dmNote: e.target.value })}
                                      />
                                    </label>
                                  )}
                                </div>
                                <div className="grid-2 mt-xs">
                                  <label>
                                    <span className="small muted">Branch Reward</span>
                                    <select
                                      value={branchVal.rewardType}
                                      onChange={(e) => {
                                        const rt = e.target.value as 'none' | 'treasure' | 'chest';
                                        if (rt === 'chest') {
                                          const def = getChestDefaultsForFloor(branchVal.rewardChestTier, floor, state?.chestCatalog);
                                          updateBranch({ rewardType: rt, rewardGold: def.gold, rewardManaStones: def.manaStones });
                                        } else {
                                          updateBranch({ rewardType: rt });
                                        }
                                      }}
                                    >
                                      <option value="none">No Treasure / Chest</option>
                                      <option value="treasure">Give Treasure ({floor}F)</option>
                                      <option value="chest">Give Chest ({floor}F)</option>
                                    </select>
                                  </label>
                                  <label className="checkbox-row" style={{ alignSelf: 'end' }}>
                                    <input
                                      type="checkbox"
                                      checked={branchVal.endsInCombat}
                                      onChange={(e) => updateBranch({ endsInCombat: e.target.checked })}
                                    />
                                    <span className="small">Escalates to Combat</span>
                                  </label>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="btn-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <button type="button" className={`btn btn-xs ${narShowFlowchart ? 'btn-gold' : 'btn-outline'}`} onClick={() => setNarShowFlowchart((v) => !v)}>
                        {narShowFlowchart ? 'Hide Flowchart' : 'Show Flowchart'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-cyan"
                        onClick={() => {
                          if (!narQuestion.trim()) {
                            pushLocalToast({ title: 'QUESTION NEEDED', message: 'Enter a question first.', category: 'warning' });
                            return;
                          }
                          const targetChar = narTarget !== 'all' ? state?.characters?.[narTarget] : undefined;
                          const pendingOpts = [...narOptions];
                          if (narOptionDraft.trim()) pendingOpts.push(narOptionDraft.trim());
                          const branches = buildCurrentNarBranches(pendingOpts);
                          setNarStagedPrompts((prev) => [
                            ...prev,
                            {
                              question: narQuestion.trim(),
                              target: narTarget,
                              targetName: narTarget === 'all' ? 'All Players (Group)' : (targetChar?.name || 'Adventurer'),
                              ...(pendingOpts.length > 0 ? { options: pendingOpts } : {}),
                              ...(branches.length > 0 ? { branches } : {}),
                            },
                          ]);
                          setNarQuestion('');
                          setNarOptionDraft('');
                          setNarOptions([]);
                          setNarBranches({});
                        }}
                      >
                        + Stage Question
                      </button>
                    </div>

                    {narShowFlowchart && (narQuestion.trim() || narStagedPrompts.length > 0) && (
                      <StoryFlowchartView
                        title={title.trim() || `${floor}F Story Beat`}
                        floor={floor}
                        narration={narration.trim()}
                        isDm={true}
                        prompts={[
                          ...narStagedPrompts,
                          ...(narQuestion.trim()
                            ? [
                                {
                                  question: narQuestion.trim(),
                                  target: narTarget,
                                  targetName: narTarget === 'all' ? 'All Players (Group)' : state?.characters?.[narTarget]?.name || 'Adventurer',
                                  options: narOptions,
                                  branches: buildCurrentNarBranches(narOptions),
                                },
                              ]
                            : []),
                        ]}
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            <details className="sub-details" style={{ marginTop: '10px' }}>
              <summary>🏆 Completion Unlocks ({draftCompletionUnlocks.length})</summary>
              <div className="stack-form mt-sm">
                <div className="grid-2">
                  <label>
                    <span>Unlock Delivery</span>
                    <select
                      value={composerUnlockDelivery}
                      onChange={(e) => setComposerUnlockDelivery(e.target.value === 'city_royalty' ? 'city_royalty' : 'immediate')}
                    >
                      <option value="immediate">Immediate on Beat End</option>
                      <option value="city_royalty">Claim from City Ruler</option>
                    </select>
                  </label>
                  {composerUnlockDelivery === 'city_royalty' && (
                    <label>
                      <span>Return City</span>
                      <select value={composerUnlockCityId} onChange={(e) => setComposerUnlockCityId(e.target.value)}>
                        <option value="">-- Auto / First City --</option>
                        {(state.settlements || [])
                          .filter((s) => s.kind === 'city')
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              🏰 {c.name} ({c.floor || 1}F)
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </div>
                {draftCompletionUnlocks.length > 0 && (
                  <div className="list-stack">
                    {draftCompletionUnlocks.map((u, idx) => (
                      <div key={`${u.id}-${idx}`} className="item-card">
                        <div className="item-card-top">
                          <span>{u.label}</span>
                          <button
                            type="button"
                            className="btn btn-xs btn-danger-outline"
                            onClick={() => setDraftCompletionUnlocks((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid-2">
                  <label>
                    <span>Job Unlock</span>
                    <select value={composerUnlockJobId} onChange={(e) => setComposerUnlockJobId(e.target.value)}>
                      {STARTER_JOB_CATALOG.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.icon} {j.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Flavor Lore (opt.)</span>
                    <input
                      type="text"
                      placeholder="With the Spirits of Nature helping you"
                      value={composerUnlockJobFlavor}
                      onChange={(e) => setComposerUnlockJobFlavor(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-purple"
                  onClick={() => {
                    const def = STARTER_JOB_CATALOG.find((j) => j.id === composerUnlockJobId);
                    if (!def) return;
                    const flavor = composerUnlockJobFlavor.trim();
                    setDraftCompletionUnlocks((prev) => [
                      ...prev,
                      {
                        id: `unlock-job-${def.id}-${Date.now().toString(36)}`,
                        kind: 'job',
                        jobId: def.id,
                        label: `${def.icon} ${def.name} Job${flavor ? ` — ${flavor.slice(0, 60)}` : ''}`,
                        ...(flavor ? { flavorText: flavor } : {}),
                      },
                    ]);
                    setComposerUnlockJobFlavor('');
                  }}
                >
                  + Add Job Unlock
                </button>
                <div className="grid-2 mt-xs">
                  <label>
                    <span>Allied Builder Pact</span>
                    <input
                      type="text"
                      placeholder="King Whiskers' Beaver Builders"
                      value={composerPactAlly}
                      onChange={(e) => setComposerPactAlly(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Ally Region</span>
                    <input
                      type="text"
                      placeholder="Radiakins"
                      value={composerPactRegion}
                      onChange={(e) => setComposerPactRegion(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-cyan"
                  onClick={() => {
                    const allyName = composerPactAlly.trim();
                    if (!allyName) return;
                    const allyRegion = composerPactRegion.trim() || 'Allied Region';
                    setDraftCompletionUnlocks((prev) => [
                      ...prev,
                      {
                        id: `unlock-pact-${Date.now().toString(36)}`,
                        kind: 'builder_pact',
                        allyName,
                        allyRegion,
                        goldDiscountPct: 30,
                        beatReduction: 1,
                        residentName: `${allyRegion} Master Builder`,
                        label: `🦫 ${allyName} (-30% Gold, -1 Beat)`,
                      },
                    ]);
                    setComposerPactAlly('');
                    setComposerPactRegion('');
                  }}
                >
                  + Add Allied Builder Pact (-30% Gold, -1 Beat)
                </button>
              </div>
            </details>

            <div className="dm-sticky-submit">
              <label className="checkbox-row">
                <input type="checkbox" checked={presentNow} onChange={(e) => setPresentNow(e.target.checked)} />
                <span>Present immediately to Adventurers</span>
              </label>
              {prunedNewRosterCount > 0 && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={saveNewRosterEntries}
                    onChange={(e) => setSaveNewRosterEntries(e.target.checked)}
                  />
                  <span>
                    Save {prunedNewRosterCount} new roster entr{prunedNewRosterCount === 1 ? 'y' : 'ies'} (Bestiary / NPC / Treasure)
                  </span>
                </label>
              )}
              <button type="submit" className="btn btn-gold btn-lg btn-glow-gold">
                {beatType === 'settlement_build'
                  ? 'Create Settlement Build Beat'
                  : beatType === 'exploration_hub'
                    ? 'Create Exploration Hub Beat'
                    : beatType === 'exploration'
                      ? 'Create Exploration Beat'
                      : beatType === 'narration'
                        ? 'Create Story Beat'
                        : 'Create Combat Beat'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
