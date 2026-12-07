import type {
  BeatEncounterSpec,
  BeatTreasureSpec,
  ExplorationHubState,
  ExplorationHubZone,
  HubUnlockReward,
} from '../../../shared';

function titleCase(str: string): string {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\-–—/(\[])([a-z])/g, (_m, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

function parseRewardsFromText(text: string, zoneIdx: number): HubUnlockReward[] {
  const rewards: HubUnlockReward[] = [];
  const seen = new Set<string>();
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const jobMatch = line.match(/\b([a-zA-Z]+)\s+job\s+unlocked\b/i);
    if (jobMatch) {
      const rawJob = jobMatch[1].trim();
      const jobId = rawJob.toLowerCase();
      const key = `job:${jobId}`;
      if (!seen.has(key)) {
        seen.add(key);
        rewards.push({
          id: `rew-${zoneIdx}-${rewards.length + 1}`,
          kind: 'job',
          jobId,
          label: `${titleCase(rawJob)} Job`,
        });
      }
    }

    if (/\bmerchant\s+unlocked\b/i.test(line)) {
      const key = 'npc:merchant';
      if (!seen.has(key)) {
        seen.add(key);
        rewards.push({
          id: `rew-${zoneIdx}-${rewards.length + 1}`,
          kind: 'npc',
          role: 'merchant',
          name: 'Caravan Merchant',
          label: 'Merchant NPC + Camp Shop',
        });
      }
    }

    if (/\bblacksmith\s+unlocked\b/i.test(line)) {
      const key = 'npc:blacksmith';
      if (!seen.has(key)) {
        seen.add(key);
        rewards.push({
          id: `rew-${zoneIdx}-${rewards.length + 1}`,
          kind: 'npc',
          role: 'blacksmith',
          name: 'Camp Blacksmith',
          label: 'Blacksmith NPC',
        });
      }
    }

    if (/\b(anvil|forge)\s+unlocked\b/i.test(line)) {
      const key = 'building:forge';
      if (!seen.has(key)) {
        seen.add(key);
        rewards.push({
          id: `rew-${zoneIdx}-${rewards.length + 1}`,
          kind: 'building',
          buildingType: 'forge',
          label: 'Anvil / Forge (Lv 1)',
        });
      }
    }

    if (/\b(alchemist)\s+unlocked\b/i.test(line)) {
      const key = 'npc:alchemist';
      if (!seen.has(key)) {
        seen.add(key);
        rewards.push({
          id: `rew-${zoneIdx}-${rewards.length + 1}`,
          kind: 'npc',
          role: 'alchemist',
          name: 'Camp Alchemist',
          label: 'Alchemist NPC',
        });
      }
    }
  }

  return rewards;
}

function makeEncounter(
  name: string,
  maxHp: number,
  ac: number,
  dr: number,
  iconId: 'goblin' | 'orc' | 'knight' | 'beast',
  floor: number,
  rangeSpaces = 1,
): BeatEncounterSpec {
  return {
    name,
    maxHp,
    ac,
    dr,
    rangeSpaces,
    iconId,
    attackFormula: '1d20+3',
    damageFormula: '1d6+1',
    floor,
  };
}

function parseEncountersFromLine(line: string, floor: number): BeatEncounterSpec[] {
  const encounters: BeatEncounterSpec[] = [];
  const cleaned = line
    .replace(/\bguarding\s+(?:a|the)\s+treasure\s+chest\b/gi, '')
    .replace(/\bwith\s+(?:a|the)\s+treasure\s+chest\b/gi, '')
    .trim();

  const countMatches = [...cleaned.matchAll(/(\d+)\s+([a-zA-Z][a-zA-Z\s]{1,28}?)(?=\s+and\s+\d+|\s*,|\s*$)/gi)];
  for (const m of countMatches) {
    const count = Math.max(1, Math.min(12, Math.trunc(Number(m[1]) || 1)));
    let baseName = titleCase(m[2].trim());
    if (baseName.endsWith('s') && !baseName.endsWith('ss') && count > 1) {
      baseName = baseName.slice(0, -1);
    }
    if (!baseName || /^(exploration|encounter|option|treasure|chest)$/i.test(baseName)) continue;
    const isArcher = /archer|bow|ranged/i.test(baseName);
    const iconId = /goblin/i.test(baseName) ? 'goblin' : /beast|wolf/i.test(baseName) ? 'beast' : 'orc';
    for (let i = 0; i < count; i++) {
      const label = count > 1 ? `${baseName} ${i + 1}` : baseName;
      encounters.push(
        makeEncounter(
          label,
          isArcher ? 10 + floor * 3 : 12 + floor * 4,
          isArcher ? 12 : 11 + Math.floor(floor / 3),
          0,
          iconId,
          floor,
          isArcher ? 4 : 1,
        ),
      );
    }
  }

  if (encounters.length === 0) {
    const lower = line.toLowerCase();
    if (/caravan/.test(lower)) {
      for (let i = 1; i <= 3; i++) {
        encounters.push(makeEncounter(`Caravan Raider ${i}`, 14 + floor * 4, 12, 0, 'knight', floor));
      }
    } else if (/mine/.test(lower)) {
      for (let i = 1; i <= 3; i++) {
        encounters.push(makeEncounter(`Mine Kobold ${i}`, 13 + floor * 4, 12, 1, 'goblin', floor));
      }
    } else if (/goblin/.test(lower)) {
      for (let i = 1; i <= 3; i++) {
        encounters.push(makeEncounter(`Goblin ${i}`, 12 + floor * 4, 11, 0, 'goblin', floor));
      }
    }
  }

  return encounters;
}

function parseTreasuresFromLine(line: string, floor: number, idx: number): BeatTreasureSpec[] {
  if (!/\b(chest|treasure|loot|vault)\b/i.test(line)) return [];
  return [
    {
      id: `tr-hub-${idx + 1}`,
      name: 'Guarded Treasure Chest',
      category: 'relic',
      qty: 1,
      gold: 25 + floor * 10,
      manaStones: 1,
      notes: 'Recovered from the guarded chest.',
    },
  ];
}

function buildZoneIcon(text: string): string {
  const lower = text.toLowerCase();
  if (/goblin|ambush|chest/.test(lower)) return '⚔️';
  if (/caravan|merchant|wagon/.test(lower)) return '🛒';
  if (/ruin|temple|shrine|healer/.test(lower)) return '🏛️';
  if (/mine|anvil|blacksmith|forge/.test(lower)) return '⛏️';
  return '🧭';
}

function defaultStarterZones(floor: number): ExplorationHubZone[] {
  return [
    {
      id: 'zone-1',
      order: 1,
      title: 'Goblin Ambush & Treasure Chest',
      summary: '4 Goblins and 1 Goblin Archer guarding a weathered chest near the camp perimeter.',
      icon: '⚔️',
      zoneKind: 'combat',
      status: 'available',
      linkedBeatId: null,
      encounters: [
        makeEncounter('Goblin 1', 12 + floor * 4, 11, 0, 'goblin', floor),
        makeEncounter('Goblin 2', 12 + floor * 4, 11, 0, 'goblin', floor),
        makeEncounter('Goblin 3', 12 + floor * 4, 11, 0, 'goblin', floor),
        makeEncounter('Goblin 4', 12 + floor * 4, 11, 0, 'goblin', floor),
        makeEncounter('Goblin Archer', 10 + floor * 3, 12, 0, 'goblin', floor, 4),
      ],
      treasures: [
        {
          id: 'tr-hub-starter-1',
          name: 'Guarded Goblin Chest',
          category: 'relic',
          qty: 1,
          gold: 30,
          manaStones: 1,
          notes: 'Warrior Training Blade & supplies.',
        },
      ],
      rewards: [{ id: 'rew-1-1', kind: 'job', jobId: 'warrior', label: 'Warrior Job' }],
      xpReward: 70 + floor * 20,
      clearedAt: null,
      unlocksGranted: false,
    },
    {
      id: 'zone-2',
      order: 2,
      title: 'Save the Caravan',
      summary: 'A supply caravan is pinned down along the forest road. Rescue the survivors to recruit a Merchant.',
      icon: '🛒',
      zoneKind: 'combat',
      status: 'available',
      linkedBeatId: null,
      encounters: [
        makeEncounter('Caravan Raider 1', 14 + floor * 4, 12, 0, 'knight', floor),
        makeEncounter('Caravan Raider 2', 14 + floor * 4, 12, 0, 'knight', floor),
        makeEncounter('Caravan Raider 3', 14 + floor * 4, 12, 0, 'knight', floor),
      ],
      treasures: [],
      rewards: [
        {
          id: 'rew-2-1',
          kind: 'npc',
          role: 'merchant',
          name: 'Caravan Merchant',
          label: 'Merchant NPC + Camp Shop',
        },
      ],
      xpReward: 65 + floor * 20,
      clearedAt: null,
      unlocksGranted: false,
    },
    {
      id: 'zone-3',
      order: 3,
      title: 'Explore the Ruins',
      summary: 'Ancient stone arches hide forgotten restorative sigils and lingering danger.',
      icon: '🏛️',
      zoneKind: 'scene',
      status: 'available',
      linkedBeatId: null,
      encounters: [],
      treasures: [],
      rewards: [{ id: 'rew-3-1', kind: 'job', jobId: 'healer', label: 'Healer Job' }],
      xpReward: 60 + floor * 20,
      clearedAt: null,
      unlocksGranted: false,
    },
    {
      id: 'zone-4',
      order: 4,
      title: 'Explore the Abandoned Mine',
      summary: 'Reclaim the collapsed mine shaft to rescue a trapped smith and recover a working Anvil.',
      icon: '⛏️',
      zoneKind: 'combat',
      status: 'available',
      linkedBeatId: null,
      encounters: [
        makeEncounter('Mine Kobold 1', 13 + floor * 4, 12, 1, 'goblin', floor),
        makeEncounter('Mine Kobold 2', 13 + floor * 4, 12, 1, 'goblin', floor),
        makeEncounter('Mine Kobold 3', 13 + floor * 4, 12, 1, 'goblin', floor),
      ],
      treasures: [],
      rewards: [
        { id: 'rew-4-1', kind: 'npc', role: 'blacksmith', name: 'Camp Blacksmith', label: 'Blacksmith NPC' },
        { id: 'rew-4-2', kind: 'building', buildingType: 'forge', label: 'Anvil / Forge (Lv 1)' },
      ],
      xpReward: 75 + floor * 20,
      clearedAt: null,
      unlocksGranted: false,
    },
  ];
}

export function craftExplorationHubState(opts: {
  prompt?: string;
  floor?: number;
  title?: string;
}): ExplorationHubState {
  const floor = Math.max(1, Math.min(100, Math.trunc(Number(opts.floor) || 1)));
  const raw = String(opts.prompt || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const zoneHeaderRe = /^(?:(\d+)(?:st|nd|rd|th)?\s+(?:exploration|encounter|area|zone|option)|option\s+(\d+)|(\d+)[.)])\s*[:\-–—]?\s*(.+)$/i;

  const blocks: Array<{ header: string; bodyLines: string[] }> = [];
  let current: { header: string; bodyLines: string[] } | null = null;

  for (const line of lines) {
    const m = line.match(zoneHeaderRe);
    if (m) {
      if (current) blocks.push(current);
      current = { header: m[4].trim(), bodyLines: [] };
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) blocks.push(current);

  const zones: ExplorationHubZone[] =
    blocks.length > 0
      ? blocks.map((blk, idx) => {
          const fullText = [blk.header, ...blk.bodyLines].join('\n');
          const encounters = parseEncountersFromLine(blk.header, floor);
          const treasures = parseTreasuresFromLine(blk.header, floor, idx);
          const rewards = parseRewardsFromText(fullText, idx + 1);
          const isCombat =
            encounters.length > 0 ||
            /\b(goblin|raider|bandit|guard|save|rescue|ambush|fight|mine)\b/i.test(blk.header);
          const cleanTitle = titleCase(
            blk.header
              .replace(/\bguarding\s+(?:a|the)\s+treasure\s+chest\b/gi, '+ Treasure Chest')
              .slice(0, 72),
          );
          return {
            id: `zone-${idx + 1}`,
            order: idx + 1,
            title: cleanTitle || `Exploration ${idx + 1}`,
            summary: blk.header,
            icon: buildZoneIcon(fullText),
            zoneKind: isCombat ? 'combat' : 'scene',
            status: 'available',
            linkedBeatId: null,
            encounters,
            treasures,
            rewards,
            xpReward: 60 + floor * 20,
            clearedAt: null,
            unlocksGranted: false,
          };
        })
      : defaultStarterZones(floor);

  return {
    hubTitle: opts.title ? String(opts.title).trim() : `Floor ${floor} • Surrounding Area`,
    chapterGateLabel: 'Continue to Next Chapter',
    requireAllCleared: true,
    chapterUnlocked: false,
    zones,
    votes: {},
    log: [
      {
        id: `hublog-${Date.now().toString(36)}`,
        timestamp: new Date().toISOString(),
        text: `Exploration Hub opened with ${zones.length} surrounding areas. Clear all ${zones.length} in any order to unlock the next chapter.`,
        tone: 'info',
      },
    ],
  };
}
