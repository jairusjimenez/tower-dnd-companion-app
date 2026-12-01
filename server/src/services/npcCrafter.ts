import crypto from 'node:crypto';
import {
  inferNpcIconId,
  inferSettlementRoleFromLabel,
  type NpcIconId,
  type SettlementNpcRole,
} from '../../../shared';

export type NpcArchetypeId = 'guide' | 'artisan' | 'noble' | 'mentor' | 'guardian' | 'quest_giver';

export interface ManifestedNpcDraft {
  name: string;
  role: string;
  origin: 'Manhwa' | 'D&D' | 'Custom';
  iconId: NpcIconId;
  level: number;
  firstAppearedFloor: number;
  maxHp: number;
  ac: number;
  stats: Record<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK', number>;
  story: string;
  dialogue: string;
  recruitable: boolean;
  settlementRole: SettlementNpcRole;
}

const FIRST_NAMES = [
  'Kaelen', 'Lyra', 'Bram', 'Sora', 'Aldric', 'Mira', 'Vesper', 'Rowan',
  'Thorne', 'Talia', 'Orin', 'Freya', 'Garrick', 'Nyx', 'Pippin', 'Dorian',
];
const EPITHETS = [
  'Ash-Scout', 'Ironhand', 'Mosswhisper', 'Lantern-Bearer', 'Star-Speaker',
  'Oathkeeper', 'Sunweaver', 'Timberclaw', 'Hearthguard', 'Mistwalker',
];

const ARCHETYPE_TEMPLATES: Record<
  NpcArchetypeId,
  {
    role: string;
    iconId: NpcIconId;
    settlementRole: SettlementNpcRole;
    recruitable: boolean;
    hpBase: number;
    acBase: number;
    stats: Record<'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK', number>;
    dialogue: string;
  }
> = {
  guide: {
    role: 'Tower Floor Guide',
    iconId: 'villager',
    settlementRole: 'villager',
    recruitable: false,
    hpBase: 32,
    acBase: 13,
    stats: { STR: 10, AGI: 15, VIT: 12, INT: 13, PER: 17, LUCK: 14 },
    dialogue: 'Stay close to the lantern markers—the Tower shifts when Adventurers wander off the path.',
  },
  artisan: {
    role: 'Master Blacksmith',
    iconId: 'blacksmith',
    settlementRole: 'blacksmith',
    recruitable: true,
    hpBase: 44,
    acBase: 15,
    stats: { STR: 16, AGI: 11, VIT: 15, INT: 13, PER: 13, LUCK: 11 },
    dialogue: 'Bring me fresh Tower ore and monster hides—I will forge steel worthy of your climb.',
  },
  noble: {
    role: 'Court Noble & Envoy',
    iconId: 'merchant',
    settlementRole: 'villager',
    recruitable: false,
    hpBase: 34,
    acBase: 13,
    stats: { STR: 9, AGI: 12, VIT: 11, INT: 16, PER: 15, LUCK: 16 },
    dialogue: 'Influence in the court opens doors that blades alone never will, Adventurers.',
  },
  mentor: {
    role: 'Shinsu Ranker Mentor',
    iconId: 'skill_master',
    settlementRole: 'enchanter',
    recruitable: true,
    hpBase: 58,
    acBase: 16,
    stats: { STR: 13, AGI: 16, VIT: 14, INT: 18, PER: 16, LUCK: 13 },
    dialogue: 'Control your breathing before unleashing shinsu—precision cuts deeper than raw force.',
  },
  guardian: {
    role: 'Sanctuary Warden',
    iconId: 'guard',
    settlementRole: 'villager',
    recruitable: false,
    hpBase: 64,
    acBase: 17,
    stats: { STR: 17, AGI: 12, VIT: 17, INT: 11, PER: 14, LUCK: 11 },
    dialogue: 'Rest behind my shield, Adventurers. Nothing hostile crosses this threshold while I stand.',
  },
  quest_giver: {
    role: 'Guild Contract Broker',
    iconId: 'quest_giver',
    settlementRole: 'innkeeper',
    recruitable: true,
    hpBase: 36,
    acBase: 13,
    stats: { STR: 10, AGI: 13, VIT: 12, INT: 15, PER: 16, LUCK: 15 },
    dialogue: 'Looking for gold and standing? I have an urgent contract with your party’s name on it.',
  },
};

const NAME_STOPWORDS = new Set([
  'a', 'an', 'the', 'who', 'that', 'with', 'from', 'of', 'in', 'on', 'for', 'and', 'or', 'is', 'was',
]);

function extractExplicitNpcName(prompt: string): string | null {
  const titled = prompt.match(
    /\b(King|Queen|Lord|Lady|Master|Captain|Elder|Archmage|Apothecary|Brother|Sister|Sir|Chief|Merchant|Blacksmith)\s+([A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z'’-]+)?)/,
  );
  if (titled) {
    const words = titled[2].split(/\s+/).filter((w) => !NAME_STOPWORDS.has(w.toLowerCase()));
    if (words.length > 0) return `${titled[1]} ${words.join(' ')}`.slice(0, 50);
  }
  const named = prompt.match(/\bnamed\s+([A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z'’-]+)?)/i);
  if (named) return named[1].trim().slice(0, 50);
  return null;
}

export function manifestNpcFromPrompt({
  prompt = '',
  floor = 1,
  archetype,
  origin,
}: {
  prompt?: string;
  floor?: number;
  archetype?: NpcArchetypeId;
  origin?: 'Manhwa' | 'D&D' | 'Custom';
}): ManifestedNpcDraft {
  const cleanFloor = Math.max(1, Math.min(100, Math.trunc(Number(floor) || 1)));
  const raw = String(prompt || '').trim();
  const lower = raw.toLowerCase();

  let resolvedArchetype: NpcArchetypeId = archetype || 'guide';
  if (!archetype) {
    if (/\b(smith|blacksmith|forge|alchem|potion|brew|enchant|innkeep|tavern|artisan|craft|healer|oracle)\b/.test(lower)) {
      resolvedArchetype = 'artisan';
    } else if (/\b(king|queen|prince|princess|duke|lord|lady|noble|merchant|trader|guildmaster|mayor)\b/.test(lower)) {
      resolvedArchetype = 'noble';
    } else if (/\b(mentor|ranker|master|sensei|mage|wizard|druid|sage|teacher|trainer)\b/.test(lower)) {
      resolvedArchetype = 'mentor';
    } else if (/\b(guard|paladin|knight|warden|captain|soldier|protector|defender)\b/.test(lower)) {
      resolvedArchetype = 'guardian';
    } else if (/\b(quest|bounty|broker|contract|spy|informant|scout)\b/.test(lower)) {
      resolvedArchetype = 'quest_giver';
    }
  }

  const tpl = ARCHETYPE_TEMPLATES[resolvedArchetype];
  const level = Math.max(1, Math.min(100, cleanFloor * 2 + (resolvedArchetype === 'mentor' ? 4 : 1)));
  const scaleHp = Math.round(tpl.hpBase + (cleanFloor - 1) * 12);
  const scaleAc = Math.min(22, tpl.acBase + Math.floor((cleanFloor - 1) / 3));

  let role = tpl.role;
  let settlementRole: SettlementNpcRole = tpl.settlementRole;
  let recruitable = tpl.recruitable;
  let iconId: NpcIconId = tpl.iconId;

  if (/\b(alchem|potion|apothecary|herbal)\b/.test(lower)) {
    role = 'Master Alchemist';
    settlementRole = 'alchemist';
    recruitable = true;
    iconId = 'healer';
  } else if (/\b(enchant|mage|wizard|druid|arcane|sage)\b/.test(lower)) {
    role = /druid|nature/.test(lower) ? 'Nature Arch-Druid' : 'Arcane Enchanter';
    settlementRole = 'enchanter';
    recruitable = true;
    iconId = 'sage';
  } else if (/\b(inn|tavern|barkeep|chef|cook|host)\b/.test(lower)) {
    role = 'Sanctuary Innkeeper';
    settlementRole = 'innkeeper';
    recruitable = true;
    iconId = 'merchant';
  } else if (/\b(oracle|priest|cleric|shrine)\b/.test(lower)) {
    role = 'Spire Oracle';
    settlementRole = 'oracle';
    recruitable = true;
    iconId = 'healer';
  } else if (/\b(smith|blacksmith|forge|armorer)\b/.test(lower)) {
    role = 'Master Blacksmith';
    settlementRole = 'blacksmith';
    recruitable = true;
    iconId = 'blacksmith';
  } else if (/\b(merchant|trader|shop)\b/.test(lower)) {
    role = 'Traveling Merchant';
    iconId = 'merchant';
  }

  const speciesMatch = lower.match(/\b(beaver|fox|wolf|owl|otter|badger|bear|frog|rabbit|boar|pig|elf|dwarf|orc)\b/);
  const speciesTag = speciesMatch ? speciesMatch[1][0].toUpperCase() + speciesMatch[1].slice(1) : '';
  if (speciesTag && !role.toLowerCase().includes(speciesTag.toLowerCase())) {
    role = `${speciesTag} ${role}`.slice(0, 60);
  }

  const extractedName = extractExplicitNpcName(raw);
  const first = FIRST_NAMES[crypto.randomInt(0, FIRST_NAMES.length)];
  const epithet = EPITHETS[crypto.randomInt(0, EPITHETS.length)];
  const name = extractedName || (speciesTag ? `${first} ${speciesTag}paw` : `${first} the ${epithet}`);

  const resolvedOrigin: 'Manhwa' | 'D&D' | 'Custom' =
    origin || (/\b(ranker|shinsu|irregular|tower|hunter|guild|manhwa)\b/.test(lower) ? 'Manhwa' : /\b(dwarf|elf|paladin|druid|tavern|dragon|d&d)\b/.test(lower) ? 'D&D' : 'Custom');

  if (!iconId) {
    iconId = inferNpcIconId(name, role);
  }
  if (!settlementRole) {
    settlementRole = inferSettlementRoleFromLabel(role);
  }

  const statBonus = Math.floor((cleanFloor - 1) / 2);
  const stats = {
    STR: Math.min(30, tpl.stats.STR + statBonus),
    AGI: Math.min(30, tpl.stats.AGI + statBonus),
    VIT: Math.min(30, tpl.stats.VIT + statBonus),
    INT: Math.min(30, tpl.stats.INT + statBonus),
    PER: Math.min(30, tpl.stats.PER + statBonus),
    LUCK: Math.min(30, tpl.stats.LUCK + Math.floor(statBonus / 2)),
  };

  const story = raw
    ? `${raw.slice(0, 220)} Known across ${cleanFloor}F as a dependable ${role.toLowerCase()}.`.slice(0, 380)
    : `A seasoned ${role.toLowerCase()} encountered on ${cleanFloor}F who aids Adventurers navigating the Tower's perils.`;

  const dialogue = /\b(grumpy|stern|gruff|harsh)\b/.test(lower)
    ? `Quit wasting my time and state your business, Adventurers—I have work to finish.`
    : /\b(kind|warm|gentle|cheerful|friendly)\b/.test(lower)
      ? `Welcome, brave Adventurers! Pull up a chair and tell me what troubles you on ${cleanFloor}F.`
      : tpl.dialogue;

  return {
    name,
    role,
    origin: resolvedOrigin,
    iconId,
    level,
    firstAppearedFloor: cleanFloor,
    maxHp: scaleHp,
    ac: scaleAc,
    stats,
    story,
    dialogue,
    recruitable,
    settlementRole,
  };
}

export function generateRandomFloorNpc(floor = 1): ManifestedNpcDraft {
  const archetypes: NpcArchetypeId[] = ['guide', 'artisan', 'noble', 'mentor', 'guardian', 'quest_giver'];
  const pick = archetypes[crypto.randomInt(0, archetypes.length)];
  const flavors = [
    'Veteran explorer charting hidden passages',
    'Resourceful artisan seeking rare Tower materials',
    'Shrewd broker trading secrets and contracts',
    'Retired Ranker mentoring promising Adventurers',
    'Stalwart protector of weary travelers',
  ];
  return manifestNpcFromPrompt({
    prompt: flavors[crypto.randomInt(0, flavors.length)],
    floor,
    archetype: pick,
  });
}
