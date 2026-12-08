import crypto from 'node:crypto';
import {
  BUILDING_BLUEPRINTS,
  DEFAULT_MERCHANT_STOCK,
  DEFAULT_PET_CATALOG,
  DEFAULT_TREAT_CATALOG,
  STARTER_JOB_CATALOG,
  computeSettlementTier,
  computeStandingTier,
  createPetFromTemplate,
  getMaxActivePets,
  resolveJobDefinition,
  type BeatUnlockReward,
  type CityQuest,
  type Settlement,
  type SettlementBuilderPact,
  type SettlementBuilding,
  type SettlementBuildingType,
  type SettlementNpcRole,
  type StoryBeat,
} from '../../../shared';
import type { ActionRequestContext } from '../actions/types';
import { addTreatToInventory } from '../actions/companionActions';
import { manifestCityFromPrompt } from './cityCrafter';
import {
  applyGoldBonus,
  findOrCreatePartyFloorSettlement,
  grantXpToCharacter,
  logPlayerHistory,
  pushSystemToast,
  recordChronicleEvent,
  syncCharacterDerived,
} from './gameHelpers';

const VALID_BUILDING_TYPES: SettlementBuildingType[] = [
  'wall',
  'forge',
  'alchemy_lab',
  'arcane_study',
  'inn',
  'shrine',
];
const VALID_NPC_ROLES: SettlementNpcRole[] = [
  'blacksmith',
  'alchemist',
  'enchanter',
  'innkeeper',
  'oracle',
  'merchant',
  'villager',
];

function toDisplayCase(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  const letters = trimmed.replace(/[^a-zA-Z]/g, '');
  if (letters.length > 0 && letters === letters.toUpperCase()) {
    return trimmed
      .toLowerCase()
      .replace(/(^|[\s'’-])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  }
  return trimmed;
}

function toSentenceCaseIfAllCaps(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  const letters = trimmed.replace(/[^a-zA-Z]/g, '');
  if (letters.length > 0 && letters === letters.toUpperCase()) {
    const lower = trimmed.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return trimmed;
}

export function extractRegionName(rawText: string): string | null {
  const text = String(rawText || '');
  const patterns: RegExp[] = [
    /NEXT\s+REGION\s*[:\-]?\s*[“"']?([A-Za-z][A-Za-z0-9\s'-]{1,40}?)(?=[”"']|\s*[—–:,.\r\n]|\s+REGION\b|$)/i,
    /REGION\s*[:\-]\s*[“"']?([A-Za-z][A-Za-z0-9\s'-]{1,40}?)(?=[”"']|\s*[—–:,.\r\n]|\s+REGION\b|$)/i,
    /(?:ARRIVE|ARRIVAL|WELCOME)\s+(?:IN|AT|TO)\s+[“"']?([A-Za-z][A-Za-z0-9\s'-]{1,40}?)(?=[”"']|\s*[—–\-:,.\r\n]|$)/i,
    /CITY\s+OF\s+[“"']?([A-Za-z][A-Za-z0-9\s'-]{1,40}?)(?=[”"']|\s*[—–\-:,.\r\n]|$)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const cleaned = toDisplayCase(
        m[1]
          .replace(/[“”"']/g, '')
          .replace(/^(?:the|a|an)\s+/i, '')
          .trim(),
      );
      if (cleaned && !/^(the|a|an|animals|beasts|tower|floor)$/i.test(cleaned)) {
        return cleaned.slice(0, 50);
      }
    }
  }
  return null;
}

export function extractAllyRulerName(rawText: string): string | null {
  const text = String(rawText || '');
  // Avoid matching the enemy boss line ("DEFEAT THE PIG KING - BOARDARIUS")
  const filteredLines = text
    .split(/\r?\n/)
    .filter((line) => !/\b(defeat|slay|boss|enemy|pig\s+king)\b/i.test(line))
    .join('\n');
  const rx =
    /\b(King|Queen|Emperor|Empress|Chief|Chieftain|Lord|Lady|Elder|Mayor|Archduke)\s+([A-Za-z][A-Za-z'’-]{1,28}(?:\s+[A-Za-z][A-Za-z'’-]{1,20})?)/gi;
  const stopwords = new Set(['of', 'the', 'and', 'in', 'to', 'for', 'with', 'beaver', 'race', 'animals', 'can', 'help']);
  let m: RegExpExecArray | null;
  while ((m = rx.exec(filteredLines)) !== null) {
    const title = toDisplayCase(m[1]);
    const rawNameWords = m[2].trim().split(/\s+/);
    const kept: string[] = [];
    for (const w of rawNameWords) {
      if (stopwords.has(w.toLowerCase())) break;
      kept.push(toDisplayCase(w));
    }
    if (kept.length > 0) {
      return `${title} ${kept.join(' ')}`.slice(0, 50);
    }
  }
  return null;
}

export function sanitizeBeatUnlockRewards(raw: unknown): BeatUnlockReward[] {
  if (!Array.isArray(raw)) return [];
  const out: BeatUnlockReward[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const kind = String(item.kind || '');
    const id = String(item.id || `unlock-${i}-${crypto.randomInt(10, 99)}`).slice(0, 60);
    const deliveryMeta: Pick<BeatUnlockReward, 'grantVia' | 'targetCityName' | 'targetRoyaltyName'> = {
      ...(item.grantVia === 'city_royalty' || item.grantVia === 'immediate' ? { grantVia: item.grantVia } : {}),
      ...(typeof item.targetCityName === 'string' && item.targetCityName.trim()
        ? { targetCityName: item.targetCityName.trim().slice(0, 60) }
        : {}),
      ...(typeof item.targetRoyaltyName === 'string' && item.targetRoyaltyName.trim()
        ? { targetRoyaltyName: item.targetRoyaltyName.trim().slice(0, 60) }
        : {}),
    };
    if (kind === 'job') {
      const jobId = String(item.jobId || '').trim().toLowerCase().slice(0, 40);
      if (!jobId) continue;
      const def = resolveJobDefinition(jobId);
      const flavorText = typeof item.flavorText === 'string' && item.flavorText.trim()
        ? item.flavorText.trim().slice(0, 220)
        : undefined;
      const label = String(item.label || `${def.icon} ${def.name} Job`).trim().slice(0, 120);
      out.push({ id, kind: 'job', jobId: def.id, label, ...(flavorText ? { flavorText } : {}), ...deliveryMeta });
    } else if (kind === 'npc') {
      const role = VALID_NPC_ROLES.includes(String(item.role) as SettlementNpcRole)
        ? (String(item.role) as SettlementNpcRole)
        : 'villager';
      const name = String(item.name || '').trim().slice(0, 60);
      if (!name) continue;
      const label = String(item.label || name).trim().slice(0, 120);
      out.push({ id, kind: 'npc', role, name, label, ...deliveryMeta });
    } else if (kind === 'building') {
      const buildingType = String(item.buildingType || '') as SettlementBuildingType;
      if (!VALID_BUILDING_TYPES.includes(buildingType)) continue;
      const bp = BUILDING_BLUEPRINTS[buildingType];
      const label = String(item.label || bp?.name || buildingType).trim().slice(0, 120);
      out.push({ id, kind: 'building', buildingType, label, ...deliveryMeta });
    } else if (kind === 'builder_pact') {
      const allyName = String(item.allyName || '').trim().slice(0, 80);
      const allyRegion = String(item.allyRegion || '').trim().slice(0, 60) || 'Allied Region';
      if (!allyName) continue;
      const goldDiscountPct = Math.max(5, Math.min(50, Math.round(Number(item.goldDiscountPct ?? 30) || 30)));
      const beatReduction = Math.max(0, Math.min(2, Math.trunc(Number(item.beatReduction ?? 1))));
      const residentName = typeof item.residentName === 'string' && item.residentName.trim()
        ? item.residentName.trim().slice(0, 60)
        : undefined;
      const targetSettlementId = typeof item.targetSettlementId === 'string' && item.targetSettlementId.trim()
        ? item.targetSettlementId.trim().slice(0, 60)
        : undefined;
      const label = String(
        item.label || `${allyName} (-${goldDiscountPct}% Gold${beatReduction > 0 ? `, -${beatReduction} Beat` : ''})`,
      ).trim().slice(0, 140);
      out.push({
        id,
        kind: 'builder_pact',
        allyName,
        allyRegion,
        goldDiscountPct,
        beatReduction,
        ...(residentName ? { residentName } : {}),
        ...(targetSettlementId ? { targetSettlementId } : {}),
        label,
        ...deliveryMeta,
      });
    } else if (kind === 'pet') {
      const petTemplateId = String(item.petTemplateId || DEFAULT_PET_CATALOG[0]?.id || '').trim().slice(0, 60);
      if (!petTemplateId) continue;
      const petName = typeof item.petName === 'string' && item.petName.trim() ? item.petName.trim().slice(0, 40) : undefined;
      const level = Number.isFinite(Number(item.level)) ? Math.max(1, Math.trunc(Number(item.level))) : undefined;
      const recipientCharacterId =
        typeof item.recipientCharacterId === 'string' && item.recipientCharacterId.trim()
          ? item.recipientCharacterId.trim().slice(0, 60)
          : null;
      const label = String(item.label || petName || 'Companion Pet').trim().slice(0, 120);
      out.push({
        id,
        kind: 'pet',
        petTemplateId,
        ...(petName ? { petName } : {}),
        ...(level ? { level } : {}),
        recipientCharacterId,
        label,
        ...deliveryMeta,
      });
    } else if (kind === 'treat') {
      const treatId = String(item.treatId || DEFAULT_TREAT_CATALOG[0]?.id || '').trim().slice(0, 60);
      if (!treatId) continue;
      const qty = Math.max(1, Math.min(20, Math.trunc(Number(item.qty || 1))));
      const recipientCharacterId =
        typeof item.recipientCharacterId === 'string' && item.recipientCharacterId.trim()
          ? item.recipientCharacterId.trim().slice(0, 60)
          : null;
      const label = String(item.label || `${qty}× Companion Treat`).trim().slice(0, 120);
      out.push({
        id,
        kind: 'treat',
        treatId,
        qty,
        recipientCharacterId,
        label,
        ...deliveryMeta,
      });
    }
  }
  return out.slice(0, 12);
}

export function parseBeatUnlocksFromNotes(
  notes: string,
  contextText?: string,
  opts?: { beatType?: string },
): BeatUnlockReward[] {
  const rewards: BeatUnlockReward[] = [];
  const src = String(notes || '');
  const fullContext = `${contextText || ''}\n${src}`;

  // 1. Parse "<Job> UNLOCKED" or "UNLOCK <Job>" lines
  const knownJobAllowlist = new Set<string>([
    ...STARTER_JOB_CATALOG.map((j) => j.id.toLowerCase()),
    ...STARTER_JOB_CATALOG.map((j) => j.name.toLowerCase()),
    'assassin',
    'berserker',
    'necromancer',
    'monk',
    'bard',
    'druid',
    'wizard',
    'sorcerer',
    'cleric',
    'archer',
    'knight',
    'summoner',
  ]);
  const nonJobUnlockNouns = new Set<string>([
    'merchant',
    'blacksmith',
    'alchemist',
    'enchanter',
    'innkeeper',
    'oracle',
    'anvil',
    'forge',
    'shrine',
    'encounters',
    'encounter',
    'area',
    'areas',
    'zone',
    'zones',
    'chest',
    'chests',
    'gate',
    'chapter',
    'shop',
    'inn',
    'wall',
    'settlement',
    'city',
    'region',
    'quest',
    'quests',
  ]);

  const contextRegion = extractRegionName(fullContext);
  const contextRuler = extractAllyRulerName(fullContext);
  const isNamedBossOrClimax =
    /\b(defeat|boss|slay|vanquish|pig\s+king|overlord)\b/i.test(src) ||
    /\[Allied Reward Context:/i.test(src);
  const routeViaRoyalty = opts?.beatType !== 'exploration_hub' && Boolean(contextRegion && contextRuler && isNamedBossOrClimax);

  const lines = src.split(/\r?\n/);
  const seenJobIds = new Set<string>();
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    let jobToken = '';
    let rawFlavor = '';
    let explicitJobKeyword = /\bjob\b/i.test(line);

    const suffixMatch = line.match(
      /^([A-Za-z][A-Za-z\s]{1,24}?)\s+(?:JOB\s+)?UNLOCKED(?:\s*[-—–:]\s*(.+))?$/i,
    );
    const prefixMatch = !suffixMatch
      ? line.match(/^(?:UNLOCK(?:ED)?(?:\s+JOB)?|JOB\s+UNLOCK(?:ED)?)\s*[:\-—–]?\s*([A-Za-z]{2,24})(?:\s*[-—–:]\s*(.+))?$/i)
      : null;

    if (suffixMatch) {
      jobToken = suffixMatch[1].trim();
      rawFlavor = (suffixMatch[2] || '').trim();
    } else if (prefixMatch) {
      jobToken = prefixMatch[1].trim();
      rawFlavor = (prefixMatch[2] || '').trim();
    } else {
      // Inline mention like "MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU"
      const inlineMatch = line.match(
        /\b(warrior|healer|ranger|mage|rogue|paladin|assassin|berserker|necromancer|monk|bard|druid|wizard|sorcerer|cleric|archer|knight|summoner)\s+(?:job\s+)?unlocked(?:\s*[-—–:]\s*(.+))?/i,
      );
      if (inlineMatch) {
        jobToken = inlineMatch[1].trim();
        rawFlavor = (inlineMatch[2] || '').trim();
        explicitJobKeyword = true;
      }
    }

    if (jobToken) {
      const normalized = jobToken.toLowerCase().replace(/[^a-z0-9]/g, '');
      const lowerToken = jobToken.toLowerCase();
      if (nonJobUnlockNouns.has(normalized) || nonJobUnlockNouns.has(lowerToken)) {
        continue;
      }
      if (!explicitJobKeyword && !knownJobAllowlist.has(normalized) && !knownJobAllowlist.has(lowerToken)) {
        continue;
      }
      const catalogMatch = STARTER_JOB_CATALOG.find(
        (j) => j.id === normalized || j.name.toLowerCase() === lowerToken,
      );
      const def = resolveJobDefinition(catalogMatch ? catalogMatch.id : normalized);
      if (def && !seenJobIds.has(def.id)) {
        seenJobIds.add(def.id);
        let flavorText: string | undefined;
        if (rawFlavor) {
          const nice = toSentenceCaseIfAllCaps(rawFlavor);
          flavorText = /spirits of nature/i.test(nice)
            ? `${nice} (channels Fire, Water, Wind, Earth, Light, and Dark elements).`
            : nice;
        }
        rewards.push({
          id: `unlock-job-${def.id}`,
          kind: 'job',
          jobId: def.id,
          label: `${def.icon} ${def.name} Job${flavorText ? ` — ${flavorText.slice(0, 72)}` : ''}`,
          ...(flavorText ? { flavorText } : {}),
          ...(routeViaRoyalty && contextRegion && contextRuler
            ? {
                grantVia: 'city_royalty' as const,
                targetCityName: contextRegion,
                targetRoyaltyName: contextRuler,
              }
            : {}),
        });
      }
    }
  }

  // 2. Parse Allied Builder Pact ("HELP WITH THE CONSTRUCTION OF SETTLEMENT", "BEAVERS WILL HELP CONSTRUCT OUR SETTLEMENT", etc.)
  const constructionRe =
    /\b(?:help\s+(?:with\s+)?(?:the\s+)?construction\s+of\s+(?:the\s+|our\s+|your\s+)?settlement|help\s+(?:to\s+)?(?:construct|build|rebuild)\s+(?:the\s+|our\s+|your\s+|a\s+)?settlement|construct(?:ion)?\s+(?:of\s+)?(?:the\s+|our\s+|your\s+)?settlement|builder\s+pact|allied\s+builders?)\b/i;
  const hasConstructionInNotes = constructionRe.test(src);
  const hasConstructionInContext = Boolean(contextText && constructionRe.test(contextText));
  const isExplicitBuilderPact = /\bbuilder\s+pact\b/i.test(src);

  const shouldAttachBuilderPact =
    isExplicitBuilderPact ||
    (opts?.beatType !== 'narration' &&
      (hasConstructionInNotes || (hasConstructionInContext && isNamedBossOrClimax)));

  if (shouldAttachBuilderPact) {
    const region = contextRegion || 'Allied Region';
    const ruler = contextRuler;
    const isBeaver = /\bbeaver\b/i.test(fullContext);
    const allyName = ruler
      ? `${ruler}'${ruler.endsWith('s') ? '' : 's'} ${isBeaver ? 'Beaver Builders' : 'Builders'}`
      : isBeaver
        ? `${region} Beaver Builders`
        : `${region} Allied Builders`;
    const residentName = isBeaver
      ? 'Master Timberpaw (Beaver Builder)'
      : `${region} Master Builder`;
    rewards.push({
      id: `unlock-pact-${region.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      kind: 'builder_pact',
      allyName,
      allyRegion: region,
      goldDiscountPct: 30,
      beatReduction: 1,
      residentName,
      label: `🦫 ${allyName} (-30% Gold, -1 Beat)`,
      ...(routeViaRoyalty && contextRegion && contextRuler
        ? {
            grantVia: 'city_royalty' as const,
            targetCityName: contextRegion,
            targetRoyaltyName: contextRuler,
          }
        : {}),
    });
  }

  return rewards;
}

export function autoLinkRegionCityForBeat(
  ctx: ActionRequestContext,
  beat: StoryBeat,
  rawNotes: string,
): Settlement | null {
  const text = String(rawNotes || '');
  const hasRegionSignal =
    /\bnext\s+region\b/i.test(text) ||
    /\bregion\s+of\b/i.test(text) ||
    /\bcity\s+of\b/i.test(text);
  const ruler = extractAllyRulerName(text);
  if (!hasRegionSignal && !ruler) return null;

  const regionName = extractRegionName(text);
  if (!regionName) return null;

  ctx.state.settlements = ctx.state.settlements || [];
  const existing = ctx.state.settlements.find(
    (s) => s.kind === 'city' && s.name.trim().toLowerCase() === regionName.toLowerCase(),
  );
  if (existing) {
    beat.linkedSettlementId = existing.id;
    return existing;
  }

  const floor = Math.max(1, Math.min(100, Math.trunc(Number(beat.floor || 1))));
  const draft = manifestCityFromPrompt({
    prompt: text,
    floor,
    name: regionName,
  });
  const now = new Date().toISOString();

  const buildings: SettlementBuilding[] = [];
  for (const seed of draft.starterBuildings) {
    if (!VALID_BUILDING_TYPES.includes(seed.type)) continue;
    if (buildings.some((b) => b.type === seed.type)) continue;
    const lvl = Math.max(1, Math.min(3, Math.trunc(Number(seed.level || 1))));
    const spec = BUILDING_BLUEPRINTS[seed.type].levels[lvl - 1];
    buildings.push({
      id: `bld-${seed.type}-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
      type: seed.type,
      districtId: seed.districtId,
      level: lvl,
      targetLevel: lvl,
      status: 'active',
      fundedGold: spec.requiredGold,
      requiredGold: spec.requiredGold,
      fundedManaStones: spec.requiredManaStones,
      requiredManaStones: spec.requiredManaStones,
      beatsCompleted: spec.beatsRequired,
      beatsRequired: spec.beatsRequired,
      startedAt: now,
      completedAt: now,
    });
  }

  const residents = draft.starterResidents.map((r, idx) => ({
    id: `res-${Date.now().toString(36)}-${idx}-${crypto.randomInt(10, 99)}`,
    name: r.name,
    role: r.role,
    districtId: r.districtId,
    dialogue: r.dialogue,
    ...(r.iconId ? { iconId: r.iconId } : {}),
    recruitedBy: 'Story Arc',
    recruitedAt: now,
  }));

  const quests: CityQuest[] = draft.starterQuests.map((q, idx) => ({
    id: `quest-${Date.now().toString(36)}-${idx}-${crypto.randomInt(10, 99)}`,
    title: q.title,
    giverName: q.giverName,
    giverType: q.giverType,
    districtId: q.districtId,
    questType: q.questType,
    summary: q.summary,
    rewardGold: q.rewardGold,
    rewardXp: q.rewardXp,
    rewardStanding: q.rewardStanding,
    status: 'available',
    acceptedBy: [],
    createdAt: now,
  }));

  const city: Settlement = {
    id: `city-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
    name: draft.name,
    ownerPartyName: draft.royalties[0]?.house || draft.cultureTag || 'Tower City',
    allowVisitors: true,
    shrineUnlocked: buildings.some((b) => b.type === 'shrine'),
    kind: 'city',
    floor,
    biome: draft.biome,
    cultureTag: draft.cultureTag,
    summary: draft.summary,
    districts: draft.districts,
    royalties: draft.royalties,
    economy: {
      ...draft.economy,
      standingTier: computeStandingTier(draft.economy.standing),
    },
    relations: [],
    factions: draft.factions,
    quests,
    buildings,
    residents,
    playerPositions: {},
    restedCharacterIdsByBeat: {},
    createdAt: now,
  };

  ctx.state.settlements.push(city);
  beat.linkedSettlementId = city.id;

  pushSystemToast(ctx, {
    title: `REGION CITY LINKED (${floor}F)`,
    message: `${city.name} has been mapped on Floor ${floor}F and linked to "${beat.title}"!`,
    category: 'loot',
  });
  recordChronicleEvent(ctx.state, {
    floor,
    beatId: beat.id,
    beatTitle: beat.title,
    category: 'town',
    actor: 'Dungeon Master',
    summary: `Auto-linked Biome City: ${city.name} (${draft.biome}) to "${beat.title}".`,
  });
  return city;
}

/**
 * Grants a list of BeatUnlockReward entries (jobs, residents, buildings, builder pacts)
 * idempotently across the party/settlement, returning human-readable labels unlocked.
 */
export function grantUnlockRewardList(
  ctx: ActionRequestContext,
  rewards: BeatUnlockReward[],
  sourceLabel: string,
  sourceBeatId: string,
  floor: number,
): string[] {
  if (!rewards || rewards.length === 0) return [];
  const unlockedLabels: string[] = [];
  const now = new Date().toISOString();
  ctx.state.unlockedJobs = ctx.state.unlockedJobs || [];
  const partyFounderNames = Object.values(ctx.state.characters || {})
    .map((c) => String(c.name || '').trim())
    .filter(Boolean);

  const resolveTargetHomeSettlement = (targetSettlementId?: string): Settlement => {
    if (targetSettlementId) {
      const found = (ctx.state.settlements || []).find((s) => s.id === targetSettlementId);
      if (found) return found;
    }
    return findOrCreatePartyFloorSettlement(ctx.state, 1);
  };

  for (const reward of rewards) {
    if (reward.kind === 'job') {
      const def = resolveJobDefinition(reward.jobId);
      const already = ctx.state.unlockedJobs.find((j) => j.id.toLowerCase() === def.id.toLowerCase());
      const desc =
        reward.flavorText && !def.description.toLowerCase().includes(reward.flavorText.toLowerCase().slice(0, 24))
          ? `${def.description} ${reward.flavorText}`.trim()
          : def.description;
      if (!already) {
        ctx.state.unlockedJobs.push({
          ...def,
          description: desc,
          unlockedAt: now,
          sourceBeatTitle: sourceLabel,
        });
      } else if (
        reward.flavorText &&
        !already.description.toLowerCase().includes(reward.flavorText.toLowerCase().slice(0, 24))
      ) {
        already.description = `${already.description} ${reward.flavorText}`.trim();
      }
      unlockedLabels.push(reward.label || `${def.icon} ${def.name} Job`);
    } else if (reward.kind === 'npc') {
      const settlement = resolveTargetHomeSettlement();
      settlement.residents = settlement.residents || [];
      const exists = settlement.residents.some((r) =>
        reward.role === 'villager'
          ? r.name.toLowerCase() === (reward.name || reward.label).toLowerCase()
          : r.role === reward.role,
      );
      if (!exists) {
        settlement.residents.push({
          id: `res-${reward.role}-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
          name: reward.name || reward.label,
          role: reward.role,
          iconId: reward.role === 'merchant' ? 'merchant' : reward.role === 'blacksmith' ? 'blacksmith' : 'villager',
          dialogue: `Ready to serve the Adventurers at ${settlement.name}!`,
          recruitedBy: 'Adventurers',
          recruitedFloor: floor || 1,
          recruitedAt: now,
          sourceBeatId,
        });
      }
      if (reward.role === 'merchant' && (!settlement.merchantStock || settlement.merchantStock.length === 0)) {
        settlement.merchantStock = DEFAULT_MERCHANT_STOCK.map((item) => ({ ...item }));
      }
      settlement.settlementTier = computeSettlementTier(settlement);
      unlockedLabels.push(reward.label);
    } else if (reward.kind === 'building') {
      const settlement = resolveTargetHomeSettlement();
      settlement.buildings = settlement.buildings || [];
      const bType = reward.buildingType;
      const bp = BUILDING_BLUEPRINTS[bType];
      let bld = settlement.buildings.find((b) => b.type === bType);
      if (!bld && bp) {
        const spec = bp.levels[0];
        bld = {
          id: `bld-${bType}-${Date.now().toString(36)}`,
          type: bType,
          level: 1,
          targetLevel: 1,
          status: 'active',
          fundedGold: spec?.requiredGold ?? 0,
          requiredGold: spec?.requiredGold ?? 0,
          fundedManaStones: spec?.requiredManaStones ?? 0,
          requiredManaStones: spec?.requiredManaStones ?? 0,
          beatsCompleted: 1,
          beatsRequired: 1,
          startedAt: now,
          completedAt: now,
        };
        settlement.buildings.push(bld);
      } else if (bld && bld.level < 1) {
        bld.level = 1;
        bld.targetLevel = Math.max(1, bld.targetLevel);
        bld.status = 'active';
        bld.completedAt = now;
      }
      settlement.settlementTier = computeSettlementTier(settlement);
      unlockedLabels.push(reward.label);
    } else if (reward.kind === 'pet') {
      const targetId = reward.recipientCharacterId ? String(reward.recipientCharacterId) : '';
      const ch = targetId ? ctx.state.characters?.[targetId] : undefined;
      if (!ch) {
        pushSystemToast(ctx, {
          title: 'UNASSIGNED PET UNLOCK',
          message: `Beat unlock "${reward.label}" has no designated Adventurer — grant it manually from DM Companions.`,
          category: 'info',
          target: 'dm',
        });
      } else {
        const catalog =
          ctx.state.petCatalog && ctx.state.petCatalog.length > 0 ? ctx.state.petCatalog : DEFAULT_PET_CATALOG;
        const tpl = catalog.find((p) => p.id === reward.petTemplateId) || catalog[0];
        if (tpl) {
          const pet = createPetFromTemplate(tpl, {
            level: Math.min(ch.level, Math.max(1, Number(reward.level || 1))),
            name: reward.petName,
            obtainedFrom: sourceLabel,
          });
          ch.pets = Array.isArray(ch.pets) ? ch.pets : [];
          ch.activePetIds = Array.isArray(ch.activePetIds) ? ch.activePetIds : [];
          ch.pets.push(pet);
          if (ch.activePetIds.length < getMaxActivePets(ch.level)) {
            ch.activePetIds.push(pet.id);
          }
          logPlayerHistory(ctx.state, ch.id, 'loot', `Unlocked Pet ${pet.name} from "${sourceLabel}"`);
          unlockedLabels.push(`${reward.label} (${ch.name})`);
        }
      }
    } else if (reward.kind === 'treat') {
      const targetId = reward.recipientCharacterId ? String(reward.recipientCharacterId) : '';
      const ch = targetId ? ctx.state.characters?.[targetId] : undefined;
      if (!ch) {
        pushSystemToast(ctx, {
          title: 'UNASSIGNED TREAT UNLOCK',
          message: `Beat unlock "${reward.label}" has no designated Adventurer — grant it manually from DM Companions.`,
          category: 'info',
          target: 'dm',
        });
      } else {
        const added = addTreatToInventory(ch, reward.treatId, Number(reward.qty || 1));
        if (added) {
          logPlayerHistory(ctx.state, ch.id, 'loot', `Received ${added.qty}× ${added.itemName} from "${sourceLabel}"`);
          unlockedLabels.push(`${added.qty}× ${added.itemName} (${ch.name})`);
        }
      }
    } else if (reward.kind === 'builder_pact') {
      const settlement = resolveTargetHomeSettlement(reward.targetSettlementId);
      settlement.builderPacts = settlement.builderPacts || [];
      const exists = settlement.builderPacts.some(
        (p) =>
          p.allyRegion.toLowerCase() === reward.allyRegion.toLowerCase() &&
          p.allyName.toLowerCase() === reward.allyName.toLowerCase(),
      );
      if (!exists) {
        const pact: SettlementBuilderPact = {
          id: `pact-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
          allyName: reward.allyName,
          allyRegion: reward.allyRegion,
          goldDiscountPct: Math.max(5, Math.min(50, Math.round(Number(reward.goldDiscountPct) || 30))),
          beatReduction: Math.max(0, Math.min(2, Math.trunc(Number(reward.beatReduction ?? 1)))),
          sourceBeatId,
          grantedAt: now,
        };
        settlement.builderPacts.push(pact);
      }
      if (reward.residentName) {
        settlement.residents = settlement.residents || [];
        const hasResident = settlement.residents.some(
          (r) => r.name.toLowerCase() === reward.residentName!.toLowerCase(),
        );
        if (!hasResident) {
          settlement.residents.push({
            id: `res-builder-${Date.now().toString(36)}-${crypto.randomInt(10, 99)}`,
            name: reward.residentName,
            role: 'villager',
            iconId: 'villager',
            dialogue: `${reward.allyName} reporting for duty! Construction in ${settlement.name} now costs -${Math.max(5, Math.min(50, Math.round(Number(reward.goldDiscountPct) || 30)))}% Gold and takes -${Math.max(0, Math.min(2, Math.trunc(Number(reward.beatReduction ?? 1))))} Beat!`,
            recruitedBy: 'Adventurers',
            recruitedFloor: floor || 1,
            recruitedAt: now,
            sourceBeatId,
          });
        }
      }
      if ((!settlement.founderNames || settlement.founderNames.length === 0) && partyFounderNames.length > 0) {
        settlement.founderNames = [...partyFounderNames];
      }
      settlement.settlementTier = computeSettlementTier(settlement);
      unlockedLabels.push(reward.label);
    }
  }
  return unlockedLabels;
}

export function grantBeatCompletionUnlocks(
  ctx: ActionRequestContext,
  beat: StoryBeat | null | undefined,
): string[] {
  if (!beat) return [];

  const unlockedLabels: string[] = [];

  // 1. Always auto-complete any linked CityQuest pointing at this beat (idempotent by quest.status & rewardsGranted)
  for (const city of ctx.state.settlements || []) {
    if (!Array.isArray(city.quests)) continue;
    for (const q of city.quests) {
      if (q.linkedBeatId === beat.id && q.status !== 'completed') {
        q.status = 'completed';
        if (city.economy && q.rewardStanding) {
          const nextStanding = Math.max(
            -100,
            Math.min(100, Math.round(Number(city.economy.standing || 0) + Number(q.rewardStanding || 0))),
          );
          city.economy.standing = nextStanding;
          city.economy.standingTier = computeStandingTier(nextStanding);
        }
        if (!q.rewardsGranted) {
          q.rewardsGranted = true;
          const xpAmt = Math.max(0, Math.round(Number(q.rewardXp || 0)));
          const goldAmt = Math.max(0, Math.round(Number(q.rewardGold || 0)));
          for (const ch of Object.values(ctx.state.characters || {})) {
            if (!ch) continue;
            if (xpAmt > 0) grantXpToCharacter(ctx.state, ch, xpAmt);
            if (goldAmt > 0) {
              const goldGained = applyGoldBonus(ch, goldAmt, false);
              ch.currency = ch.currency || { gold: 0, manaStones: 0 };
              ch.currency.gold = Number(ch.currency.gold || 0) + goldGained;
            }
            if (xpAmt > 0 || goldAmt > 0) {
              syncCharacterDerived(ctx, ch.id);
              logPlayerHistory(
                ctx.state,
                ch.id,
                'loot',
                `Completed city quest "${q.title}" in ${city.name} (+${goldAmt}G, +${xpAmt} XP)`,
              );
            }
          }
        }
        unlockedLabels.push(`📜 Completed Quest: ${q.title}`);
      }
    }
  }

  // 2. Grant structured beat.completionUnlocks strictly once (splitting immediate vs city_royalty turn-ins)
  if (beat.completionUnlocks?.length && !beat.completionUnlocksGranted) {
    beat.completionUnlocksGranted = true;

    const immediateRewards = beat.completionUnlocks.filter((r) => r.grantVia !== 'city_royalty');
    const royalRewards = beat.completionUnlocks.filter((r) => r.grantVia === 'city_royalty');

    if (immediateRewards.length > 0) {
      unlockedLabels.push(
        ...grantUnlockRewardList(ctx, immediateRewards, beat.title, beat.id, beat.floor || 1),
      );
    }

    if (royalRewards.length > 0) {
      const settlements = ctx.state.settlements || [];
      const targetCityName = royalRewards.find((r) => r.targetCityName)?.targetCityName;
      const targetRoyaltyName = royalRewards.find((r) => r.targetRoyaltyName)?.targetRoyaltyName;

      let targetCity =
        (beat.postVictoryReturnCityId && settlements.find((s) => s.id === beat.postVictoryReturnCityId)) ||
        (targetCityName &&
          settlements.find(
            (s) => s.kind === 'city' && s.name.trim().toLowerCase() === targetCityName.trim().toLowerCase(),
          )) ||
        settlements.find((s) => s.kind === 'city');

      if (!targetCity && targetCityName) {
        const synthesized = autoLinkRegionCityForBeat(
          ctx,
          { ...beat },
          `Next Region: ${targetCityName}\n${targetRoyaltyName || ''}`,
        );
        if (synthesized) targetCity = synthesized;
      }

      if (targetCity) {
        beat.postVictoryReturnCityId = targetCity.id;
        const royalties = targetCity.royalties || [];
        const targetRoyalty =
          (targetRoyaltyName &&
            royalties.find(
              (r) =>
                r.name.trim().toLowerCase() === targetRoyaltyName.trim().toLowerCase() ||
                r.name.toLowerCase().includes(targetRoyaltyName.trim().toLowerCase()) ||
                targetRoyaltyName.trim().toLowerCase().includes(r.name.trim().toLowerCase()),
            )) ||
          royalties.find((r) => r.role === 'monarch') ||
          royalties[0];

        if (targetRoyalty) {
          targetRoyalty.pendingTurnIns = targetRoyalty.pendingTurnIns || [];
          const alreadyQueued = targetRoyalty.pendingTurnIns.some((t) => t.sourceBeatId === beat.id);
          if (!alreadyQueued) {
            targetRoyalty.pendingTurnIns.push({
              id: `turnin-${Date.now().toString(36)}-${crypto.randomInt(100, 999)}`,
              sourceBeatId: beat.id,
              sourceBeatTitle: beat.title,
              questTitle: beat.title,
              turnInDialogue: `You defeated "${beat.title}"! Receive my royal blessing and our allied builders' oath!`,
              rewards: royalRewards.map((r) => ({ ...r })),
              claimed: false,
            });
          }
          const rulerTitle = `${targetRoyalty.title ? `${targetRoyalty.title} ` : ''}${targetRoyalty.name}`.trim();
          pushSystemToast(ctx, {
            title: 'VICTORY! RETURN FOR ROYAL BLESSING',
            message: `Return to ${targetCity.name} and speak with ${rulerTitle} to claim your royal reward!`,
            category: 'loot',
          });
          recordChronicleEvent(ctx.state, {
            floor: beat.floor || 1,
            beatId: beat.id,
            beatTitle: beat.title,
            category: 'story',
            actor: 'Adventurers',
            summary: `Defeated "${beat.title}" — royal rewards await at ${targetCity.name} (${rulerTitle}).`,
          });
        } else {
          // Fallback: no royalty exists on target city, grant immediately so rewards are never lost
          unlockedLabels.push(...grantUnlockRewardList(ctx, royalRewards, beat.title, beat.id, beat.floor || 1));
        }
      } else {
        // Fallback: no city found or creatable, grant immediately so rewards are never lost
        unlockedLabels.push(...grantUnlockRewardList(ctx, royalRewards, beat.title, beat.id, beat.floor || 1));
      }
    }
  }

  if (unlockedLabels.length > 0) {
    pushSystemToast(ctx, {
      title: 'STORY UNLOCKS GRANTED!',
      message: `${beat.title}: ${unlockedLabels.join(' • ')}`,
      category: 'loot',
    });
    recordChronicleEvent(ctx.state, {
      floor: beat.floor || 1,
      beatId: beat.id,
      beatTitle: beat.title,
      category: 'story',
      actor: 'Adventurers',
      summary: `Beat Unlocks Granted (${beat.title}): ${unlockedLabels.join(', ')}.`,
    });
  }

  return unlockedLabels;
}
