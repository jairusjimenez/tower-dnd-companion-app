import {
  ROYAL_DECREE_PRESETS,
  computeStandingTier,
  type CityDistrict,
  type CityEconomy,
  type CityFaction,
  type CityQuest,
  type CityRoyalty,
  type SettlementBuildingType,
  type SettlementNpcRole,
  type TokenIconId,
} from '../../../shared';

export interface CityStarterBuildingSeed {
  type: SettlementBuildingType;
  level: number;
  districtId: string;
}

export interface CityStarterResidentSeed {
  name: string;
  role: SettlementNpcRole;
  districtId: string;
  dialogue: string;
  iconId?: TokenIconId;
}

export interface CityStarterQuestSeed {
  title: string;
  giverName: string;
  giverType: CityQuest['giverType'];
  districtId: string;
  questType: CityQuest['questType'];
  summary: string;
  rewardGold: number;
  rewardXp: number;
  rewardStanding: number;
}

export interface CityManifestDraft {
  name: string;
  floor: number;
  biome: string;
  cultureTag: string;
  summary: string;
  districts: CityDistrict[];
  royalties: CityRoyalty[];
  starterBuildings: CityStarterBuildingSeed[];
  starterResidents: CityStarterResidentSeed[];
  starterQuests: CityStarterQuestSeed[];
  factions: CityFaction[];
  economy: CityEconomy;
}

const RULER_NAME_STOPWORDS = new Set([
  'a', 'an', 'the', 'who', 'that', 'which', 'of', 'in', 'on', 'at', 'to', 'for', 'from', 'with',
  'and', 'or', 'but', 'is', 'was', 'are', 'were', 'rules', 'ruled', 'leads', 'led', 'fought',
  'built', 'founded', 'city', 'kingdom', 'empire', 'clan', 'tribe', 'animals', 'beaver', 'race',
  'can', 'help', 'region',
]);

function normalizeRulerWord(w: string): string {
  const letters = w.replace(/[^a-zA-Z]/g, '');
  if (letters.length > 0 && letters === letters.toUpperCase()) {
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }
  return w;
}

function extractPromptRuler(rawPrompt: string): { title: string; name: string } | null {
  if (!rawPrompt) return null;
  const rx =
    /\b(High Warden|Grand Vizier|Iron Boar|King|Queen|Emperor|Empress|Warlord|Overlord|Archduke|Archduchess|Sultan|Sultana|Chief|Chieftain|Shogun|Archon|Prince|Princess|Duke|Duchess|Baron|Baroness|Lord|Lady|Mayor|Elder)\s+([A-Za-z][a-zA-Z'’-]+(?:\s+[A-Za-z][a-zA-Z'’-]+)?)/gi;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(rawPrompt)) !== null) {
    const rawTitle = match[1]
      .trim()
      .split(/\s+/)
      .map(normalizeRulerWord)
      .join(' ');
    const rawWords = match[2].trim().split(/\s+/);
    const cleanedWords: string[] = [];
    for (const w of rawWords) {
      if (RULER_NAME_STOPWORDS.has(w.toLowerCase())) break;
      cleanedWords.push(normalizeRulerWord(w));
    }
    if (cleanedWords.length > 0) {
      return {
        title: rawTitle,
        name: cleanedWords.join(' ').slice(0, 44),
      };
    }
  }
  return null;
}

function detectAnimalSpecies(lower: string): { label: string; plural: string; royalDistrict: string; artisanDistrict: string; house: string } | null {
  const table: Array<{ re: RegExp; label: string; plural: string; royalDistrict: string; artisanDistrict: string; house: string }> = [
    { re: /\b(beaver|beavers)\b/, label: 'Beaver', plural: 'Beaverfolk', royalDistrict: 'Timberdam Crown Court', artisanDistrict: 'Damwright & Woodcraft Hollow', house: 'House Timberdam' },
    { re: /\b(otter|otters)\b/, label: 'Otter', plural: 'Otterfolk', royalDistrict: 'Rivercrown Pavilion', artisanDistrict: 'Streamforge Quarter', house: 'House Brookstone' },
    { re: /\b(frog|frogs|toad|toads)\b/, label: 'Frog', plural: 'Amphibian', royalDistrict: 'Lotus Throne Court', artisanDistrict: 'Lilypad Apothecary Ward', house: 'House Mossleap' },
    { re: /\b(fox|foxes)\b/, label: 'Fox', plural: 'Foxfolk', royalDistrict: 'Amberbrush Court', artisanDistrict: 'Cunningcraft Row', house: 'House Sunfur' },
    { re: /\b(wolf|wolves)\b/, label: 'Wolf', plural: 'Wolfclan', royalDistrict: 'Howlstone Keep', artisanDistrict: 'Fangsteel Foundries', house: 'Pack of the Silver Moon' },
    { re: /\b(owl|owls|bird|birds|hawk|eagle|raven|crow)\b/, label: 'Avian', plural: 'Avianfolk', royalDistrict: 'Aerie Crown Spire', artisanDistrict: 'Featherwind Workshops', house: 'House Skyplume' },
    { re: /\b(cat|cats|lion|lions|tiger|panther)\b/, label: 'Feline', plural: 'Feline Kingdom', royalDistrict: 'Sunmane Palace', artisanDistrict: 'Velvetclaw Workshops', house: 'House Goldmane' },
    { re: /\b(bear|bears|badger|badgers)\b/, label: 'Ursine', plural: 'Bear & Badger', royalDistrict: 'Oakheart Great Hall', artisanDistrict: 'Ironpaw Forges', house: 'House Hearthclaw' },
    { re: /\b(rabbit|rabbits|hare|hares|squirrel|squirrels|mouse|mice)\b/, label: 'Woodland', plural: 'Burrowfolk', royalDistrict: 'Acorn Crown Court', artisanDistrict: 'Bramblecraft Hollow', house: 'House Clovertail' },
  ];
  return table.find((entry) => entry.re.test(lower)) || null;
}

type CanonicalBiome = 'forest' | 'desert' | 'frost' | 'volcanic' | 'underworld' | 'shinsu' | 'obsidian';

function normalizeCityBiome(rawBiome?: string): { biomeId: string; canonical: CanonicalBiome } {
  const b = String(rawBiome || 'forest').trim().toLowerCase() || 'forest';
  if (/forest|jungle|swamp|grove|feywild|floor_of_tests|nature/.test(b)) {
    return { biomeId: b, canonical: 'forest' };
  }
  if (/desert|dune|sand|oasis/.test(b)) {
    return { biomeId: b, canonical: 'desert' };
  }
  if (/frost|ice|glacier|snow|winter|red_gate/.test(b)) {
    return { biomeId: b, canonical: 'frost' };
  }
  if (/volcan|lava|fire|inferno|ember|demon|nine_hells|dragon/.test(b)) {
    return { biomeId: b, canonical: 'volcanic' };
  }
  if (/underworld|underdark|shadow|crypt|abyss|void/.test(b)) {
    return { biomeId: b, canonical: 'underworld' };
  }
  if (/shinsu|celestial|astral|sanctuary|holy/.test(b)) {
    return { biomeId: b, canonical: 'shinsu' };
  }
  return { biomeId: b, canonical: 'obsidian' };
}

const BIOME_CITY_PRESETS: Record<
  CanonicalBiome,
  {
    cityNames: string[];
    culture: string;
    royalDistrict: [string, string];
    artisanDistrict: [string, string];
    marketDistrict: [string, string];
    guildDistrict: [string, string];
    monarch: { name: string; title: string; house: string };
    advisor: { name: string; title: string; house: string };
    noble: { name: string; title: string; house: string };
  }
> = {
  forest: {
    cityNames: ['Sylvanwood Bastion', 'Emerald Canopy', 'briarvale Haven'],
    culture: 'Woodland Guilds & Wardens',
    royalDistrict: ['Canopy Crown Court', 'Elevated heartwood palace overlooking the emerald boughs.'],
    artisanDistrict: ['Mossforge Hollow', 'Smelteries, herbalist stills, and runic timber workshops.'],
    marketDistrict: ['Sunleaf Bazaar', 'Open-air canopy stalls trading pelts, herbs, and Tower relics.'],
    guildDistrict: ['Lantern Tavern Ward', 'Warm hearth-inns and Adventurer contract boards.'],
    monarch: { name: 'Aelindor Thorne', title: 'High Warden', house: 'House Greenbough' },
    advisor: { name: 'Lyra Mosswhisper', title: 'Royal Druidess', house: 'Circle of Roots' },
    noble: { name: 'Lord Garrick Oaks', title: 'Master of Trade', house: 'House Oaks' },
  },
  desert: {
    cityNames: ['Solari Oasis', 'Sunspire Citadel', 'Duneward Bazaar'],
    culture: 'Oasis Merchant Houses',
    royalDistrict: ['Gilded Mirage Palace', 'Sandstone domes cooled by enchanted oasis fountains.'],
    artisanDistrict: ['Sunstone Crucible', 'Solar-heated forges and desert alchemical distilleries.'],
    marketDistrict: ['Grand Caravanserai', 'Silk awnings packed with spice, relic, and caravan traders.'],
    guildDistrict: ['Sandrunner Ward', 'Oasis inns and desert scout halls for Adventurers.'],
    monarch: { name: 'Sultan Kaelen', title: 'Sun-Sovereign', house: 'House Al-Zahir' },
    advisor: { name: 'Vizier Zahra', title: 'Grand Vizier', house: 'House Mirage' },
    noble: { name: 'Sheikh Tariq', title: 'Caravan Guildmaster', house: 'Golden Dune Co.' },
  },
  frost: {
    cityNames: ['Frostspire Hold', 'Glacierheart Bastion', 'Wintergate'],
    culture: 'Glacier Clans & Hearthkeepers',
    royalDistrict: ['Icecrown Keep', 'Crystalline halls warmed by eternal mana braziers.'],
    artisanDistrict: ['Cryo-Forge Quarter', 'Blue-flame smithies tempering frost-iron and warming tonics.'],
    marketDistrict: ['Hearthfire Market', 'Fur-draped stalls dealing in frost cores and rations.'],
    guildDistrict: ['Everwarm Tavern Ward', 'Steaming hearth-inns sheltering Adventurers from blizzards.'],
    monarch: { name: 'Queen Freya', title: 'Frost Sovereign', house: 'House Winterhelm' },
    advisor: { name: 'Magister Soren', title: 'Court Cryomancer', house: 'Order of Rime' },
    noble: { name: 'Jarl Torvald', title: 'Shield-Thane', house: 'House Ironbeard' },
  },
  volcanic: {
    cityNames: ['Emberforge Citadel', 'Cinderhold', 'Ashcrown Bastion'],
    culture: 'Obsidian Forgemasters & Warclans',
    royalDistrict: ['Basalt Throne Keep', 'Fortified volcanic keep lit by rivers of molten slag.'],
    artisanDistrict: ['Magma Foundry', 'Superheated blast forges crafting masterwork alloys.'],
    marketDistrict: ['Cinder Exchange', 'Armored stalls trading ore, fire-salts, and bounty contracts.'],
    guildDistrict: ['Ashpit Tavern Ward', 'Stout stone taverns frequented by hardened Adventurers.'],
    monarch: { name: 'Overlord Ignis', title: 'Ash-Monarch', house: 'House Cinderbrand' },
    advisor: { name: 'Pyromancer Vael', title: 'High Chancellor', house: 'Ember Conclave' },
    noble: { name: 'Commander Krog', title: 'Foundry Baron', house: 'Ironclad Syndicate' },
  },
  underworld: {
    cityNames: ['Duskveil Keep', 'Umbra Sanctum', 'Nighthollow'],
    culture: 'Shadow Covenants & Crypt Guilds',
    royalDistrict: ['Obsidian Velvet Court', 'Lantern-lit cathedrals where masked nobles hold court.'],
    artisanDistrict: ['Alchemical Crypts', 'Shadow-glass labs brewing dark tonics and cursed steel.'],
    marketDistrict: ['Midnight Exchange', 'Whispering stalls trading forbidden scrolls and rare relics.'],
    guildDistrict: ['Lanternshade Ward', 'Dimly lit inns where Adventurers trade rumors and contracts.'],
    monarch: { name: 'Archduke Malakor', title: 'Lord of Dusk', house: 'House Nightveil' },
    advisor: { name: 'Lady Vespera', title: 'Spymistress', house: 'Velvet Ledger' },
    noble: { name: 'Master Corvus', title: 'Broker of Shadows', house: 'Raven Pact' },
  },
  shinsu: {
    cityNames: ['Aetheris Spire', 'Celestial Harbor', 'Shinsu Haven'],
    culture: 'Shinsu Scholars & Skyward Orders',
    royalDistrict: ['Astral Crown Terrace', 'Floating marble colonnades bathed in luminous shinsu.'],
    artisanDistrict: ['Resonance Workshops', 'Arcane studies and crystal smithies humming with mana.'],
    marketDistrict: ['Starlight Promenade', 'Prismatic bazaars selling mana stones and enchanted relics.'],
    guildDistrict: ['Cloudrest Ward', 'Serene sanctuary inns for weary Adventurers.'],
    monarch: { name: 'Archon Seraphina', title: 'Celestial Regent', house: 'House Luminar' },
    advisor: { name: 'Oracle Thales', title: 'Star-Speaker', house: 'Astral Choir' },
    noble: { name: 'Guildmaster Caelum', title: 'Harbor Master', house: 'Azure Wing' },
  },
  obsidian: {
    cityNames: ['Bastion of Iron', 'Towergate City', 'Vanguard Keep'],
    culture: 'Tower Vanguard & Free Guilds',
    royalDistrict: ['Highstone Citadel', 'Command keep governing floor patrols and Tower charters.'],
    artisanDistrict: ['Blackstone Quarter', 'Forges, apothecaries, and arcane enchanting halls.'],
    marketDistrict: ['Crossroads Plaza', 'Bustling merchant square stocked for Tower expeditions.'],
    guildDistrict: ['Vanguard Ward', 'Taverns and contract boards welcoming Adventurers.'],
    monarch: { name: 'Lord Marshal Vance', title: 'City Regent', house: 'House Ironwall' },
    advisor: { name: 'Chancellor Elena', title: 'Keeper of Seals', house: 'Vanguard Council' },
    noble: { name: 'Master Bram', title: 'Trade Provost', house: 'Free Merchants' },
  },
};

export function manifestCityFromPrompt({
  prompt = '',
  biome = 'forest',
  floor = 1,
  name = '',
}: {
  prompt?: string;
  biome?: string;
  floor?: number;
  name?: string;
}): CityManifestDraft {
  const cleanFloor = Math.max(1, Math.min(100, Math.trunc(Number(floor) || 1)));
  const { biomeId, canonical } = normalizeCityBiome(biome);
  const preset = BIOME_CITY_PRESETS[canonical];
  const rawPrompt = String(prompt || '').trim();
  const lower = rawPrompt.toLowerCase();

  const detectedSpecies = detectAnimalSpecies(lower);
  const extractedRuler = extractPromptRuler(rawPrompt);
  const isAnimalCity =
    Boolean(detectedSpecies) ||
    /\b(animal|animals|beast|beastfolk|deer|elk|stag|raccoon|raccoons|hedgehog|turtle|turtles|duck|hound|monkey|ape|furry)\b/.test(lower);
  const isPigTyrant = /\b(pig|pigs|boar|boars|swine|hog|pork)\b/.test(lower);
  const isEvilOrTyrant = isPigTyrant || /\b(evil|tyrant|tyranny|cruel|corrupt|warlord|oppress|dictator|villain|wicked)\b/.test(lower);
  const isMerchant = /\b(merchant|trade|gold|wealth|rich|bazaar|commerce|bank)\b/.test(lower);
  const isUndead = /\b(undead|lich|vampire|skeleton|ghost|necromancer)\b/.test(lower);
  const hasMages = /\b(mage|mages|magic|magical|wizard|wizards|druid|druids|arcane|sorcerer|enchanter|spell|mana|shinsu)\b/.test(lower);

  let cityName = String(name || '').trim().slice(0, 60);
  if (!cityName) {
    if (isPigTyrant) cityName = 'Boarhold Ironworks';
    else if (detectedSpecies?.label === 'Beaver') cityName = 'Timberdam Haven';
    else if (isAnimalCity) cityName = 'Pawhaven Wilds';
    else if (isUndead) cityName = 'Necropolis Veil';
    else if (isMerchant) cityName = 'Goldcrest Bazaar';
    else cityName = preset.cityNames[0];
  }

  let cultureTag = preset.culture;
  if (isPigTyrant) cultureTag = 'Boar Warlord Tyranny';
  else if (detectedSpecies) cultureTag = hasMages ? `${detectedSpecies.plural} Nature Mages` : `${detectedSpecies.plural} Kingdom`;
  else if (isAnimalCity) cultureTag = hasMages ? 'Animalfolk & Nature Mages' : 'Animalfolk Kingdom';
  else if (isUndead) cultureTag = 'Undead Aristocracy';
  else if (isMerchant) cultureTag = 'Merchant Republic';

  // Districts
  const districts: CityDistrict[] = [
    {
      id: 'dist-royal',
      name: isPigTyrant
        ? 'Iron Snout Citadel'
        : detectedSpecies
          ? detectedSpecies.royalDistrict
          : isAnimalCity
            ? 'Beastcrown Palace'
            : preset.royalDistrict[0],
      kind: 'royal_court',
      description: isPigTyrant
        ? 'Heavily guarded keep where the Pig Warlord enforces harsh taxes and war decrees.'
        : isAnimalCity
          ? `Warm timber-and-stone court where ${extractedRuler ? `${extractedRuler.title} ${extractedRuler.name}` : 'the sovereign'} hears petitions from citizens and Adventurers.`
          : preset.royalDistrict[1],
      unlocked: true,
    },
    {
      id: 'dist-artisan',
      name: isPigTyrant
        ? 'Slag-Trough Foundries'
        : detectedSpecies
          ? detectedSpecies.artisanDistrict
          : isAnimalCity
            ? 'Badger & Owl Workshops'
            : preset.artisanDistrict[0],
      kind: 'artisan_quarter',
      description: isAnimalCity
        ? `Skilled ${detectedSpecies ? detectedSpecies.plural.toLowerCase() : 'animal'} smiths, alchemists, and ${hasMages ? 'nature-attuned arcane crafters' : 'woodland crafters'} working side-by-side.`
        : preset.artisanDistrict[1],
      unlocked: true,
    },
    {
      id: 'dist-market',
      name: isPigTyrant ? 'Tribute Ration Yard' : isAnimalCity ? 'Acorn & Lantern Market' : preset.marketDistrict[0],
      kind: 'market_plaza',
      description: isPigTyrant
        ? 'Tax collectors patrol cramped merchant stalls demanding tribute.'
        : preset.marketDistrict[1],
      unlocked: true,
    },
    {
      id: 'dist-guild',
      name: isPigTyrant ? 'Tuskblade Barracks' : isAnimalCity ? 'Fireside Burrow Inn' : preset.guildDistrict[0],
      kind: 'guild_ward',
      description: isAnimalCity
        ? 'Cozy tavern district where Adventurers rest and gather local rumors.'
        : preset.guildDistrict[1],
      unlocked: true,
    },
  ];

  // Royalties
  let royalties: CityRoyalty[];
  if (isPigTyrant) {
    royalties = [
      {
        id: 'roy-monarch',
        name: 'Overlord Gorthak',
        title: 'Iron Boar Tyrant',
        house: 'House Iron-Tusk',
        role: 'warlord',
        disposition: 'hostile',
        dialogue: 'Pay your tribute or feed the foundry fires, Adventurers!',
        districtId: 'dist-royal',
        iconId: 'orc',
      },
      {
        id: 'roy-advisor',
        name: 'Scribe Snoutworth',
        title: 'Chief Tax-Collector',
        house: 'Trough Treasury',
        role: 'advisor',
        disposition: 'neutral',
        dialogue: 'Twenty-five percent tax on every blade forged. Non-negotiable.',
        districtId: 'dist-royal',
      },
      {
        id: 'roy-noble',
        name: 'Captain Bristleback',
        title: 'Garrison Commander',
        house: 'Tuskguard',
        role: 'noble',
        disposition: 'hostile',
        dialogue: 'Keep your weapons sheathed in the streets unless you want a brawl.',
        districtId: 'dist-market',
      },
    ];
  } else if (isAnimalCity) {
    royalties = [
      {
        id: 'roy-monarch',
        name: 'King Leonar',
        title: 'The Animal King',
        house: 'Crown of the Wilds',
        role: 'monarch',
        disposition: 'friendly',
        dialogue: 'Welcome, brave Adventurers. My citizens are peaceful, yet shadows gather nearby.',
        districtId: 'dist-royal',
        iconId: 'beast',
      },
      {
        id: 'roy-advisor',
        name: 'Magister Hoot',
        title: 'Royal Owl Chancellor',
        house: 'Silver Feather',
        role: 'advisor',
        disposition: 'friendly',
        dialogue: 'Our scouts report rising hostility from rival strongholds on this floor.',
        districtId: 'dist-royal',
      },
      {
        id: 'roy-noble',
        name: 'Lady Reyna',
        title: 'Fox Guildmistress',
        house: 'Amber Tail Guild',
        role: 'guildmaster',
        disposition: 'allied',
        dialogue: 'Good standing with our court earns fair workshop rates for Adventurers.',
        districtId: 'dist-market',
      },
    ];
  } else {
    royalties = [
      {
        id: 'roy-monarch',
        name: preset.monarch.name,
        title: isEvilOrTyrant ? `Tyrant ${preset.monarch.title}` : preset.monarch.title,
        house: preset.monarch.house,
        role: isEvilOrTyrant ? 'warlord' : 'monarch',
        disposition: isEvilOrTyrant ? 'hostile' : 'neutral',
        dialogue: isEvilOrTyrant
          ? 'Kneel before my authority, Adventurers, or leave my walls.'
          : `Welcome to ${cityName}, Adventurers. Respect the crown and our markets are yours.`,
        districtId: 'dist-royal',
      },
      {
        id: 'roy-advisor',
        name: preset.advisor.name,
        title: preset.advisor.title,
        house: preset.advisor.house,
        role: 'advisor',
        disposition: isEvilOrTyrant ? 'neutral' : 'friendly',
        dialogue: 'Keep watch over the royal decrees and floor politics before spending your gold.',
        districtId: 'dist-royal',
      },
      {
        id: 'roy-noble',
        name: preset.noble.name,
        title: preset.noble.title,
        house: preset.noble.house,
        role: isMerchant ? 'guildmaster' : 'noble',
        disposition: isMerchant ? 'friendly' : 'neutral',
        dialogue: 'Artisans and merchants thrive when Adventurers bring Tower spoils to market.',
        districtId: 'dist-market',
      },
    ];
  }

  // Apply explicitly named ruler from the DM prompt (e.g. "King Whiskers", "Warlord Grunthog")
  if (extractedRuler && royalties[0]) {
    royalties[0].title = extractedRuler.title;
    royalties[0].name = extractedRuler.name;
    if (detectedSpecies) {
      royalties[0].house = detectedSpecies.house;
    }
    royalties[0].dialogue = isEvilOrTyrant
      ? `I am ${extractedRuler.title} ${extractedRuler.name}. Obey the laws of ${cityName} or face my wrath, Adventurers.`
      : `Welcome to ${cityName}, Adventurers. I am ${extractedRuler.title} ${extractedRuler.name}—our gates and workshops stand with you.`;
  }

  // Starter workshops
  const starterBuildings: CityStarterBuildingSeed[] = [
    { type: 'forge', level: cleanFloor >= 3 ? 2 : 1, districtId: 'dist-artisan' },
    { type: 'alchemy_lab', level: 1, districtId: 'dist-artisan' },
    { type: 'inn', level: 1, districtId: 'dist-guild' },
  ];
  if (hasMages || cleanFloor >= 2 || canonical === 'shinsu' || canonical === 'underworld' || canonical === 'frost') {
    starterBuildings.push({ type: 'arcane_study', level: 1, districtId: 'dist-artisan' });
  }

  // Starter resident NPCs
  const starterResidents: CityStarterResidentSeed[] = isPigTyrant
    ? [
        {
          name: 'Grunter Ironhoof',
          role: 'blacksmith',
          districtId: 'dist-artisan',
          dialogue: 'Warlord wants iron blades fast. Pay the tax and I will forge yours too.',
        },
        {
          name: 'Slop-Brewer Griss',
          role: 'alchemist',
          districtId: 'dist-artisan',
          dialogue: 'Bitter potions, strong kick. Keep your coin ready.',
        },
        {
          name: 'Trough-Keeper Muck',
          role: 'innkeeper',
          districtId: 'dist-guild',
          dialogue: 'Keep your head down and your gold pouch hidden in this ward.',
        },
      ]
    : isAnimalCity
      ? [
          {
            name: 'Master Brock Badger',
            role: 'blacksmith',
            districtId: 'dist-artisan',
            dialogue: 'A sturdy blade forged with badger steel will never fail an Adventurer!',
          },
          {
            name: 'Pippin Clover-Tail',
            role: 'alchemist',
            districtId: 'dist-artisan',
            dialogue: 'Fresh forest herbs and shinsu dew make the finest healing drafts.',
          },
          {
            name: 'Mama Bramble Bear',
            role: 'innkeeper',
            districtId: 'dist-guild',
            dialogue: 'Warm honey-stew and soft beds await tired Adventurers!',
          },
          {
            name: 'Squire Pip Squirrel',
            role: 'villager',
            districtId: 'dist-market',
            dialogue: 'Have you heard? The King needs brave Adventurers for an urgent task!',
          },
        ]
      : [
          {
            name: `Master ${canonical === 'desert' ? 'Rashid' : canonical === 'frost' ? 'Halvar' : 'Dorian'}`,
            role: 'blacksmith',
            districtId: 'dist-artisan',
            dialogue: `Bring me monster materials from ${cleanFloor}F and I will forge fine gear.`,
          },
          {
            name: `Apothecary ${canonical === 'volcanic' ? 'Ember' : 'Mira'}`,
            role: 'alchemist',
            districtId: 'dist-artisan',
            dialogue: 'Potions and tonics brewed fresh for Adventurers.',
          },
          {
            name: 'Hostelkeep Rowan',
            role: 'innkeeper',
            districtId: 'dist-guild',
            dialogue: 'Rest your wounds before stepping back into the Tower.',
          },
        ];

  if (hasMages && !starterResidents.some((r) => r.role === 'enchanter')) {
    starterResidents.push({
      name: detectedSpecies ? `Arch-Druid Willow ${detectedSpecies.label}` : 'Archmage Sylvara',
      role: 'enchanter',
      districtId: 'dist-artisan',
      dialogue: `Nature and arcane currents flow through ${cityName}. Bring me your gear to enchant!`,
    });
  }

  // Starter quests seeded from the ruler & city concept
  const leadRoyalty = royalties[0];
  const leadGiver = leadRoyalty ? `${leadRoyalty.title} ${leadRoyalty.name}` : 'City Crown';
  const baseGold = 80 + cleanFloor * 40;
  const baseXp = 60 + cleanFloor * 30;
  const starterQuests: CityStarterQuestSeed[] = [
    isEvilOrTyrant
      ? {
          title: `Enforce ${cityName}'s War Levy`,
          giverName: leadGiver,
          giverType: 'royalty',
          districtId: 'dist-royal',
          questType: 'royal_commission',
          summary: `${leadGiver} demands Adventurers crush frontier dissidents and return with tribute for ${cityName}.`,
          rewardGold: baseGold + 40,
          rewardXp: baseXp + 20,
          rewardStanding: 15,
        }
      : {
          title: isAnimalCity
            ? `Defend ${cityName}'s Borders`
            : `Royal Charter of ${cityName}`,
          giverName: leadGiver,
          giverType: 'royalty',
          districtId: 'dist-royal',
          questType: 'royal_commission',
          summary: isAnimalCity
            ? `${leadGiver} requests brave Adventurers to scout hostile rivals threatening ${cityName} on ${cleanFloor}F.`
            : `${leadGiver} commissions Adventurers to secure the approaches around ${cityName} on ${cleanFloor}F.`,
          rewardGold: baseGold,
          rewardXp: baseXp,
          rewardStanding: 15,
        },
    hasMages
      ? {
          title: `Harvest Nature-Attuned Mana Shards`,
          giverName: starterResidents.find((r) => r.role === 'enchanter')?.name || royalties[1]?.name || 'Arcane Guild',
          giverType: 'npc',
          districtId: 'dist-artisan',
          questType: 'delivery',
          summary: `Collect volatile ${biomeId.replace(/_/g, ' ')} mana crystals on ${cleanFloor}F to empower ${cityName}'s mages.`,
          rewardGold: Math.round(baseGold * 0.75),
          rewardXp: Math.round(baseXp * 0.8),
          rewardStanding: 10,
        }
      : {
          title: `Artisan Guild Supply Bounty`,
          giverName: 'City Quest Board',
          giverType: 'board',
          districtId: 'dist-market',
          questType: 'bounty',
          summary: `Clear out roaming ${cleanFloor}F monsters disrupting supply caravans bound for ${cityName}.`,
          rewardGold: Math.round(baseGold * 0.7),
          rewardXp: Math.round(baseXp * 0.75),
          rewardStanding: 10,
        },
  ];

  // Seed 3 competing/complementary city noble factions
  const factions: CityFaction[] = [
    {
      id: 'fac-crown',
      name: royalties[0]?.house || `${cityName} Crown Loyalists`,
      leaderName: leadGiver,
      stance: isEvilOrTyrant ? 'militarist' : 'loyalist',
      influence: isEvilOrTyrant ? 62 : 55,
      agenda: isEvilOrTyrant
        ? 'Expand military levies and dominate neighboring settlements.'
        : 'Uphold royal charters, protect citizens, and reward loyal Adventurers.',
    },
    {
      id: 'fac-merchants',
      name: royalties[2]?.house || 'Artisan & Merchant Consortium',
      leaderName: royalties[2] ? `${royalties[2].title} ${royalties[2].name}` : 'Trade Guild',
      stance: 'mercantile',
      influence: isMerchant ? 58 : 35,
      agenda: 'Lower workshop tariffs and open profitable cross-city trade routes.',
    },
    {
      id: 'fac-mystics',
      name: hasMages ? 'Circle of Nature Mages' : royalties[1]?.house || 'Spire Wardens',
      leaderName: hasMages
        ? starterResidents.find((r) => r.role === 'enchanter')?.name || royalties[1]?.name || 'Court Archmage'
        : royalties[1]
          ? `${royalties[1].title} ${royalties[1].name}`
          : 'High Council',
      stance: hasMages ? 'mystic' : 'loyalist',
      influence: hasMages ? 45 : 30,
      agenda: hasMages
        ? 'Channel natural shinsu and preserve ancient arcane shrines.'
        : 'Safeguard the city walls and monitor rival powers on this floor.',
    },
  ];

  const taxRatePct = isPigTyrant ? 25 : isEvilOrTyrant ? 20 : isMerchant ? 8 : 10;
  const standing = isPigTyrant ? -25 : isEvilOrTyrant ? -15 : isAnimalCity ? 15 : 0;
  const warLevy = ROYAL_DECREE_PRESETS.find((d) => d.id === 'decree-war-levy');
  const tradeCharter = ROYAL_DECREE_PRESETS.find((d) => d.id === 'decree-open-trade');

  const activeDecree = isEvilOrTyrant && warLevy
    ? {
        id: warLevy.id,
        title: warLevy.title,
        effectText: warLevy.effectText,
        taxDeltaPct: warLevy.taxDeltaPct,
        priceDeltaPct: warLevy.priceDeltaPct,
        issuedAt: new Date().toISOString(),
      }
    : isMerchant && tradeCharter
      ? {
          id: tradeCharter.id,
          title: tradeCharter.title,
          effectText: tradeCharter.effectText,
          taxDeltaPct: tradeCharter.taxDeltaPct,
          priceDeltaPct: tradeCharter.priceDeltaPct,
          issuedAt: new Date().toISOString(),
        }
      : null;

  const economy: CityEconomy = {
    taxRatePct,
    treasuryGold: isMerchant ? 1800 : 800 + cleanFloor * 250,
    standing,
    standingTier: computeStandingTier(standing),
    prosperity: isMerchant ? 'Opulent' : isEvilOrTyrant ? 'Struggling' : 'Prosperous',
    activeDecree,
  };

  const summary =
    rawPrompt ||
    `A ${biomeId.replace(/_/g, ' ')} city on ${cleanFloor}F shaped by ${cultureTag.toLowerCase()}, welcoming Adventurers into its districts and royal court.`;

  return {
    name: cityName,
    floor: cleanFloor,
    biome: biomeId,
    cultureTag,
    summary: summary.slice(0, 260),
    districts,
    royalties,
    starterBuildings,
    starterResidents,
    starterQuests,
    factions,
    economy,
  };
}
