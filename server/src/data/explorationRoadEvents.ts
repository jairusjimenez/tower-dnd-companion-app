import crypto from 'node:crypto';
import type { ExplorationRoadEventChoice, ExplorationRoadEventState } from '../../../shared';

export interface RoadEventOutcomeSpec {
  headline: string;
  summary: string;
  goldMult?: number;
  goldCost?: number;
  xp?: number;
  favor?: number;
  manaStones?: number;
  hpPct?: number;
  mpPct?: number;
  damageMult?: number;
  threatDelta?: number;
  revealAdjacent?: boolean;
  triggerSkirmish?: boolean;
}

export interface RoadEventChoiceTemplate {
  id: string;
  label: string;
  icon: string;
  description?: string;
  stat?: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
  dcOffset?: number;
  tone?: 'cyan' | 'gold' | 'purple' | 'crimson' | 'outline';
  onSuccess: RoadEventOutcomeSpec;
  onFailure?: RoadEventOutcomeSpec;
}

export interface RoadEventTemplate {
  id: string;
  title: string;
  icon: string;
  biomes: string[];
  description: string;
  choices: RoadEventChoiceTemplate[];
}

export const ROAD_EVENT_TEMPLATES: RoadEventTemplate[] = [
  {
    id: 'overturned_carriage',
    title: 'Overturned Supply Carriage',
    icon: '🛞',
    biomes: ['forest', 'ruins', 'any'],
    description:
      'Splintered spokes and spilled crates line the muddy verge. Something shifts beneath the torn canvas.',
    choices: [
      {
        id: 'investigate',
        label: 'Investigate Wreckage',
        icon: '🔍',
        description: 'Search the cargo carefully while watching for scavengers.',
        stat: 'PER',
        dcOffset: 1,
        tone: 'cyan',
        onSuccess: {
          headline: 'Salvage Recovered',
          summary: '{actor} searched the wreckage safely and recovered intact supplies.',
          goldMult: 15,
          xp: 18,
          manaStones: 1,
        },
        onFailure: {
          headline: 'Carriage Ambush!',
          summary: '{actor} disturbed scavengers hiding beneath the broken wagon!',
          threatDelta: 6,
          triggerSkirmish: true,
        },
      },
      {
        id: 'grab_dash',
        label: 'Grab & Dash',
        icon: '⚡',
        description: 'Snatch the nearest strongbox before anything notices.',
        stat: 'AGI',
        dcOffset: 2,
        tone: 'gold',
        onSuccess: {
          headline: 'Quick Hands',
          summary: '{actor} vaulted the axle and snatched a coin pouch cleanly.',
          goldMult: 20,
          xp: 12,
        },
        onFailure: {
          headline: 'Scraped & Spotted',
          summary: '{actor} snagged on splintered iron while backing away.',
          damageMult: 2,
          threatDelta: 8,
        },
      },
      {
        id: 'leave_it',
        label: 'Keep Moving',
        icon: '🚶',
        description: 'Avoid unnecessary noise and slip quietly past the wreck.',
        tone: 'outline',
        onSuccess: {
          headline: 'Quiet Detour',
          summary: 'The Adventurers bypassed the wreckage without drawing attention.',
          threatDelta: -5,
        },
      },
    ],
  },
  {
    id: 'wounded_scout',
    title: 'Wounded Tower Scout',
    icon: '🩹',
    biomes: ['forest', 'mountain', 'ruins', 'any'],
    description:
      'A battered scout leans against a milestone, clutching a torn parchment map of the sector ahead.',
    choices: [
      {
        id: 'tend_wounds',
        label: 'Tend Wounds',
        icon: '💚',
        description: 'Share salves and ask what lies along the upcoming forks.',
        stat: 'INT',
        dcOffset: 0,
        tone: 'cyan',
        onSuccess: {
          headline: 'Grateful Scout',
          summary: '{actor} stabilized the scout, who marked nearby waypoints on your map.',
          xp: 20,
          favor: 1,
          revealAdjacent: true,
        },
        onFailure: {
          headline: 'Rushed Bandaging',
          summary: '{actor} did what they could, though the scout remains too shaken to recall details.',
          xp: 8,
        },
      },
      {
        id: 'press_on',
        label: 'Wish Them Well',
        icon: '🫡',
        description: 'Leave a ration and maintain your current pace.',
        tone: 'outline',
        onSuccess: {
          headline: 'Trail Courtesy',
          summary: 'The Adventurers shared water and pressed onward.',
          threatDelta: -3,
        },
      },
    ],
  },
  {
    id: 'abandoned_pack',
    title: 'Abandoned Adventurer Pack',
    icon: '🎒',
    biomes: ['cavern', 'mountain', 'forest', 'any'],
    description:
      'A weathered leather rucksack hangs from a snapped branch beside faint bootprints.',
    choices: [
      {
        id: 'ransack',
        label: 'Search the Pack',
        icon: '🔎',
        description: 'Check the buckles for hidden traps before opening it.',
        stat: 'LUCK',
        dcOffset: 0,
        tone: 'gold',
        onSuccess: {
          headline: 'Forgotten Stash',
          summary: '{actor} checked the straps and recovered tucked-away coins and shards.',
          goldMult: 14,
          manaStones: 1,
        },
        onFailure: {
          headline: 'Snapped Needle Trap!',
          summary: '{actor} sprung a rusted wire latch hidden inside the flap.',
          damageMult: 2,
          threatDelta: 4,
        },
      },
      {
        id: 'ignore_pack',
        label: 'Leave It Untouched',
        icon: '🚶',
        description: 'Don’t risk a decoy trap.',
        tone: 'outline',
        onSuccess: {
          headline: 'Cautious March',
          summary: 'The Adventurers left the pack behind and stayed alert.',
          threatDelta: -4,
        },
      },
    ],
  },
  {
    id: 'whispering_waystone',
    title: 'Whispering Waystone',
    icon: '🪨',
    biomes: ['ruins', 'forest', 'cavern', 'any'],
    description:
      'Faint cyan runes hum along a mossy obelisk beside the road, resonating with ambient mana.',
    choices: [
      {
        id: 'attune',
        label: 'Attune to Runes',
        icon: '✨',
        description: 'Channel the resonance to restore focus and glimpse paths ahead.',
        stat: 'INT',
        dcOffset: 1,
        tone: 'purple',
        onSuccess: {
          headline: 'Runic Resonance',
          summary: '{actor} harmonized with the waystone, restoring party vigor and revealing trails.',
          mpPct: 25,
          xp: 18,
          revealAdjacent: true,
        },
        onFailure: {
          headline: 'Feedback Surge',
          summary: '{actor} misread a glyph, sending a loud crackle echoing down the road.',
          damageMult: 2,
          threatDelta: 8,
        },
      },
      {
        id: 'walk_past',
        label: 'Keep Distance',
        icon: '🚶',
        description: 'Steer clear of unstable Tower magic.',
        tone: 'outline',
        onSuccess: {
          headline: 'Steady Step',
          summary: 'The Adventurers gave the humming stone a wide berth.',
        },
      },
    ],
  },
  {
    id: 'snared_beast',
    title: 'Snared Trail Hound',
    icon: '🐺',
    biomes: ['forest', 'swamp', 'mountain', 'any'],
    description:
      'A collared hunting beast thrashes in an iron snare near the brush, eyeing the party warily.',
    choices: [
      {
        id: 'free_beast',
        label: 'Pry Open Snare',
        icon: '💪',
        description: 'Hold the jaws open without startling the creature.',
        stat: 'STR',
        dcOffset: 1,
        tone: 'cyan',
        onSuccess: {
          headline: 'Swifter Trail',
          summary: '{actor} freed the hound, which barked toward a safer trail before vanishing.',
          favor: 1,
          xp: 15,
          threatDelta: -8,
        },
        onFailure: {
          headline: 'Bite & Howl',
          summary: '{actor} got nipped as the beast bolted, alerting nearby stalkers.',
          damageMult: 2,
          threatDelta: 6,
        },
      },
      {
        id: 'detour_beast',
        label: 'Circle Around',
        icon: '🚶',
        description: 'Leave the snare alone and avoid the commotion.',
        tone: 'outline',
        onSuccess: {
          headline: 'Silent Bypass',
          summary: 'The Adventurers slipped through the trees unseen.',
          threatDelta: -3,
        },
      },
    ],
  },
  {
    id: 'smuggler_shortcut',
    title: "Smuggler's Hidden Cut",
    icon: '🗺️',
    biomes: ['forest', 'cavern', 'mountain', 'any'],
    description:
      'Cut reeds and chalked arrows point toward a narrow ridge that bypasses the main patrol route.',
    choices: [
      {
        id: 'take_shortcut',
        label: 'Follow Chalk Marks',
        icon: '🧭',
        description: 'Navigate the narrow cut to shed pursuit.',
        stat: 'PER',
        dcOffset: 0,
        tone: 'cyan',
        onSuccess: {
          headline: 'Clean Shortcut',
          summary: '{actor} read the smuggler signs cleanly, shedding pursuers and revealing ahead.',
          threatDelta: -12,
          xp: 15,
          revealAdjacent: true,
        },
        onFailure: {
          headline: 'Dead-End Ambush!',
          summary: '{actor} led the party into a smuggler lookout post!',
          threatDelta: 5,
          triggerSkirmish: true,
        },
      },
      {
        id: 'stay_main_road',
        label: 'Stick to Main Trail',
        icon: '🚶',
        description: 'Keep to the wider, predictable path.',
        tone: 'outline',
        onSuccess: {
          headline: 'Main Road Kept',
          summary: 'The Adventurers stayed on the main trail without incident.',
        },
      },
    ],
  },
  {
    id: 'suspicious_toll',
    title: 'Makeshift Road Barricade',
    icon: '🚧',
    biomes: ['forest', 'ruins', 'mountain', 'any'],
    description:
      'Felled logs block a narrow bend while armed silhouettes watch from behind the timber.',
    choices: [
      {
        id: 'pay_toll',
        label: 'Toss Coin Pouch',
        icon: '🪙',
        description: 'Pay a small road toll to pass peacefully.',
        tone: 'gold',
        onSuccess: {
          headline: 'Toll Paid',
          summary: 'The Adventurers tossed coin across the timber and passed without bloodshed.',
          goldCost: 12,
          threatDelta: -6,
        },
      },
      {
        id: 'bluff_or_vault',
        label: 'Vault & Scatter',
        icon: '⚡',
        description: 'Exploit a gap in the barricade before they organize.',
        stat: 'AGI',
        dcOffset: 2,
        tone: 'cyan',
        onSuccess: {
          headline: 'Clean Breakthrough',
          summary: '{actor} vaulted the timber, scattering the lookouts in confusion.',
          xp: 22,
          threatDelta: -8,
        },
        onFailure: {
          headline: 'Tollkeepers Attack!',
          summary: '{actor} stumbled on the logs as the bandits rushed out!',
          threatDelta: 6,
          triggerSkirmish: true,
        },
      },
    ],
  },
  {
    id: 'smoldering_campfire',
    title: 'Warm Embers by the Road',
    icon: '🔥',
    biomes: ['forest', 'mountain', 'cavern', 'any'],
    description:
      'A ring of stones still holds warm ash and a forgotten iron kettle—its owners left in haste.',
    choices: [
      {
        id: 'warm_up',
        label: 'Catch Breath Briefly',
        icon: '💚',
        description: 'Tend the embers for a quick breather without pitching camp.',
        tone: 'cyan',
        onSuccess: {
          headline: 'Brief Respite',
          summary: 'The Adventurers warmed their hands and recovered a measure of stamina.',
          hpPct: 15,
          mpPct: 15,
          threatDelta: 4,
        },
      },
      {
        id: 'kick_embers',
        label: 'Cover & Move On',
        icon: '🛡️',
        description: 'Scatter the ash so smoke does not give away your trail.',
        tone: 'outline',
        onSuccess: {
          headline: 'Trail Covered',
          summary: 'The Adventurers extinguished the smoke and kept moving.',
          threatDelta: -6,
        },
      },
    ],
  },
  {
    id: 'fallen_pedestal',
    title: 'Toppled Offering Pedestal',
    icon: '🏛️',
    biomes: ['ruins', 'volcanic', 'cavern', 'any'],
    description:
      'A cracked stone basin lies half-buried in moss, glinting with old votive coins.',
    choices: [
      {
        id: 'say_prayer',
        label: 'Offer Respect',
        icon: '🌟',
        description: 'Right the stone and leave a quiet blessing.',
        stat: 'VIT',
        dcOffset: 0,
        tone: 'purple',
        onSuccess: {
          headline: 'Blessed Road',
          summary: '{actor} righted the pedestal, earning quiet divine favor.',
          favor: 1,
          xp: 16,
          hpPct: 10,
        },
        onFailure: {
          headline: 'Heavy Stone',
          summary: '{actor} strained against the shifting slab before moving on.',
          damageMult: 1,
        },
      },
      {
        id: 'pocket_coins',
        label: 'Collect Loose Coins',
        icon: '🪙',
        description: 'Gather the tarnished offerings left in the basin.',
        tone: 'gold',
        onSuccess: {
          headline: 'Tarnished Offerings',
          summary: 'The Adventurers gathered the scattered coins from the moss.',
          goldMult: 10,
          threatDelta: 5,
        },
      },
    ],
  },
  {
    id: 'wandering_peddler',
    title: 'Wandering Relic Peddler',
    icon: '🧳',
    biomes: ['forest', 'ruins', 'mountain', 'any'],
    description:
      'A hooded peddler leads a pack mule along the ridge, offering mana shards and trail rumors.',
    choices: [
      {
        id: 'trade_shard',
        label: 'Buy Mana Shard (15G)',
        icon: '💎',
        description: 'Trade coin for a refined Mana Stone and local intel.',
        tone: 'gold',
        onSuccess: {
          headline: 'Fair Exchange',
          summary: 'The peddler pocketed the coin, handed over a shard, and pointed out nearby trails.',
          goldCost: 15,
          manaStones: 1,
          revealAdjacent: true,
        },
      },
      {
        id: 'swap_stories',
        label: 'Swap Trail Rumors',
        icon: '💬',
        description: 'Share sightings of nearby monsters without spending coin.',
        stat: 'LUCK',
        dcOffset: 0,
        tone: 'cyan',
        onSuccess: {
          headline: 'Helpful Rumors',
          summary: '{actor} traded rumors cleanly and learned which paths are watched.',
          xp: 12,
          threatDelta: -6,
        },
        onFailure: {
          headline: 'Tight-Lipped Peddler',
          summary: '{actor} got only vague warnings before the peddler hurried on.',
          xp: 5,
        },
      },
    ],
  },
  {
    id: 'shifting_fog',
    title: 'Sudden Veil of Mist',
    icon: '🌫️',
    biomes: ['swamp', 'forest', 'mountain', 'any'],
    description:
      'A thick wall of silver mist rolls across the trail, swallowing landmarks thirty paces away.',
    choices: [
      {
        id: 'guide_through',
        label: 'Navigate by Compass',
        icon: '🧭',
        description: 'Keep the party tight and read the terrain contours.',
        stat: 'PER',
        dcOffset: 1,
        tone: 'cyan',
        onSuccess: {
          headline: 'Guided Through Fog',
          summary: '{actor} kept bearings in the mist and spotted hidden ground ahead.',
          xp: 18,
          threatDelta: -5,
        },
        onFailure: {
          headline: 'Mist Stalkers!',
          summary: '{actor} lost the trail marker as shapes closed in from the fog!',
          threatDelta: 6,
          triggerSkirmish: true,
        },
      },
      {
        id: 'wait_it_out',
        label: 'Hold Position',
        icon: '🛡️',
        description: 'Crouch low until the mist bank drifts past.',
        tone: 'outline',
        onSuccess: {
          headline: 'Patient Wait',
          summary: 'The Adventurers waited silently until visibility returned.',
          threatDelta: 3,
        },
      },
    ],
  },
  {
    id: 'glowcap_grove',
    title: 'Luminous Glowcap Patch',
    icon: '🍄',
    biomes: ['cavern', 'swamp', 'forest', 'any'],
    description:
      'Bioluminescent caps pulse softly along a damp hollow beside the road.',
    choices: [
      {
        id: 'harvest_caps',
        label: 'Harvest Carefully',
        icon: '🌿',
        description: 'Cut the edible caps without releasing spore clouds.',
        stat: 'AGI',
        dcOffset: 0,
        tone: 'cyan',
        onSuccess: {
          headline: 'Fresh Alchemical Caps',
          summary: '{actor} harvested the glowcaps cleanly, restoring party vitality.',
          hpPct: 20,
          manaStones: 1,
          xp: 14,
        },
        onFailure: {
          headline: 'Spore Burst',
          summary: '{actor} bruised a cap, sending stinging spores across the hollow.',
          damageMult: 2,
        },
      },
      {
        id: 'leave_fungi',
        label: 'Admire & Pass',
        icon: '🚶',
        description: 'Leave the glowing patch undisturbed.',
        tone: 'outline',
        onSuccess: {
          headline: 'Untouched Grove',
          summary: 'The Adventurers left the glowing hollow behind.',
        },
      },
    ],
  },
  {
    id: 'collapsing_bridge',
    title: 'Rotted Timber Footbridge',
    icon: '🌉',
    biomes: ['mountain', 'swamp', 'forest', 'any'],
    description:
      'Half the planks over a rushing gully have rotted away, forcing a tense crossing.',
    choices: [
      {
        id: 'dash_across',
        label: 'Cross Lightly',
        icon: '⚡',
        description: 'Step along the soundest beams one by one.',
        stat: 'AGI',
        dcOffset: 1,
        tone: 'cyan',
        onSuccess: {
          headline: 'Sure-Footed Crossing',
          summary: '{actor} tested the beams and guided everyone safely across.',
          xp: 16,
        },
        onFailure: {
          headline: 'Snapped Plank',
          summary: '{actor} slipped through a rotted plank before scrambling up.',
          damageMult: 3,
          threatDelta: 5,
        },
      },
      {
        id: 'brace_rope',
        label: 'Test & Brace Timbers',
        icon: '💪',
        description: 'Haul fallen logs onto the span for steady footing.',
        stat: 'STR',
        dcOffset: 0,
        tone: 'gold',
        onSuccess: {
          headline: 'Reinforced Span',
          summary: '{actor} wedged sturdy timber into the frame for a safe crossing.',
          xp: 16,
          threatDelta: -4,
        },
        onFailure: {
          headline: 'Splintered Beam',
          summary: '{actor} took a hard jolt when a log shifted mid-brace.',
          damageMult: 2,
        },
      },
    ],
  },
  {
    id: 'bandit_lookout',
    title: 'Abandoned Watchtower Perch',
    icon: '🗼',
    biomes: ['mountain', 'ruins', 'volcanic', 'any'],
    description:
      'A half-collapsed wooden perch overlooks the valley, still holding a brass spyglass.',
    choices: [
      {
        id: 'climb_perch',
        label: 'Survey from Above',
        icon: '🔭',
        description: 'Climb the creaking ladder to scout the road ahead.',
        stat: 'PER',
        dcOffset: 1,
        tone: 'purple',
        onSuccess: {
          headline: 'Vantage Secured',
          summary: '{actor} climbed the perch and mapped nearby routes from above.',
          revealAdjacent: true,
          xp: 18,
          threatDelta: -6,
        },
        onFailure: {
          headline: 'Rung Snapped!',
          summary: '{actor} dropped from the lower ladder with a loud clatter.',
          damageMult: 2,
          threatDelta: 7,
        },
      },
      {
        id: 'keep_low',
        label: 'Stay Under Cover',
        icon: '🛡️',
        description: 'Keep beneath the ridge line and avoid silhouetting.',
        tone: 'outline',
        onSuccess: {
          headline: 'Low Profile',
          summary: 'The Adventurers skirted the base of the watchtower unseen.',
          threatDelta: -5,
        },
      },
    ],
  },
];

export function getRoadEventTemplate(templateId: string): RoadEventTemplate | undefined {
  return ROAD_EVENT_TEMPLATES.find((t) => t.id === templateId);
}

export function buildRoadEventState(
  template: RoadEventTemplate,
  nodeId: string,
  floor: number,
): ExplorationRoadEventState {
  const safeFloor = Math.max(1, Math.trunc(Number(floor || 1)));
  const choices: ExplorationRoadEventChoice[] = template.choices.map((c) => ({
    id: c.id,
    label: c.label,
    icon: c.icon,
    ...(c.description ? { description: c.description } : {}),
    ...(c.stat ? { stat: c.stat, dc: 10 + safeFloor + (c.dcOffset || 0) } : {}),
    ...(c.tone ? { tone: c.tone } : {}),
  }));
  return {
    id: `revent-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`,
    templateId: template.id,
    nodeId,
    title: template.title,
    icon: template.icon,
    description: template.description,
    status: 'active',
    choices,
    resolution: null,
  };
}

export function pickRoadEventForLeg(
  biome: string,
  floor: number,
  nodeId: string,
  seenIds: string[],
): ExplorationRoadEventState | null {
  const seen = new Set(seenIds || []);
  const normBiome = String(biome || '').toLowerCase();
  const unseen = ROAD_EVENT_TEMPLATES.filter((t) => !seen.has(t.id));
  const pool = unseen.length > 0 ? unseen : ROAD_EVENT_TEMPLATES;
  const biomeMatches = pool.filter(
    (t) => t.biomes.includes(normBiome) || t.biomes.includes('any'),
  );
  const candidates = biomeMatches.length > 0 ? biomeMatches : pool;
  if (candidates.length === 0) return null;
  const picked = candidates[crypto.randomInt(0, candidates.length)];
  return buildRoadEventState(picked, nodeId, floor);
}
