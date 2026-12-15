export type UserRole = 'dm' | 'player';
export type CombatMode = 'reactive' | 'turn_based';
export type SessionStatus = 'active' | 'stopped' | 'paused';
export type SpellElement = 'Fire' | 'Earth' | 'Wind' | 'Water' | 'Light' | 'Dark';
export type EquipmentSlot = 'mainHand' | 'offHand' | 'head' | 'body' | 'boots' | 'relic';
export type ArenaBiome = string;
export type TerrainType =
  | 'tree'
  | 'rock'
  | 'boulder'
  | 'water'
  | 'crystal'
  | 'pillar'
  | 'lava'
  | 'ice'
  | 'cliff'
  | 'bridge'
  | 'brush'
  | 'high_ground'
  | 'mud'
  | 'web'
  | 'wind_gust'
  | 'thorns'
  | 'poison_mist'
  | 'spike_trap'
  | 'mana_rune'
  | 'sanctuary'
  | 'shadow_veil';
export const VALID_TERRAIN_TYPES: TerrainType[] = [
  'tree',
  'rock',
  'boulder',
  'water',
  'crystal',
  'pillar',
  'lava',
  'ice',
  'cliff',
  'bridge',
  'brush',
  'high_ground',
  'mud',
  'web',
  'wind_gust',
  'thorns',
  'poison_mist',
  'spike_trap',
  'mana_rune',
  'sanctuary',
  'shadow_veil',
];
export type PassiveTier =
  | 'Normal'
  | 'Advanced'
  | 'Rare'
  | 'Super Rare'
  | 'Super Super Rare'
  | 'Legendary'
  | 'Mythic';

export type UnitEffectKind =
  | 'shield'
  | 'empower'
  | 'haste'
  | 'regen'
  | 'burn'
  | 'poison'
  | 'bleed'
  | 'armor_break'
  | 'weaken'
  | 'slow'
  | 'stun';

import type { NpcIconId, TokenIconId } from './tokenIcons';

export interface UnitEffectSpec {
  kind: UnitEffectKind;
  potency: number;
  duration: number;
  target?: 'enemy' | 'self' | 'ally' | 'all_allies';
}

export interface ActiveUnitEffect {
  id: string;
  kind: UnitEffectKind;
  category: 'buff' | 'debuff';
  name: string;
  potency: number;
  turnsRemaining: number;
  sourceName?: string;
  sourceCharacterId?: string;
}

export interface EquipmentItem {
  id: string;
  name: string;
  slot: EquipmentSlot | '';
  type: 'weapon' | 'armor' | 'relic' | string;
  attackBonus: number;
  damageDice: string;
  damageType: string;
  rangeSpaces: number;
  attackArea?: AttackArea;
  attackAreaModifier?: number;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  drBonus: number;
  acBonus: number;
  tier?: ChestTier;
  enchantLevel?: number;
  artUrl?: string;
  notes?: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: 'consumable' | 'weapon' | 'armor' | 'relic' | 'skill_book' | 'material' | 'treat' | string;
  type?: string;
  qty: number;
  healHp?: number;
  healMp?: number;
  grantXp?: number;
  treatIntimacyXp?: number;
  treatTameBonus?: number;
  treatHealHp?: number;
  slot?: EquipmentSlot | '';
  attackBonus?: number;
  damageDice?: string;
  damageType?: string;
  rangeSpaces?: number;
  attackArea?: AttackArea;
  attackAreaModifier?: number;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  drBonus?: number;
  acBonus?: number;
  tier?: ChestTier;
  enchantLevel?: number;
  artUrl?: string;
  notes?: string;
}

export interface SummonSpec {
  familiarTemplateId: string;
  durationRounds: number;
  customName?: string;
  levelOffset?: number;
}

export type CompanionStatKey = 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
export type CompanionStatBlock = Record<CompanionStatKey, number>;

export interface PetEvolutionStage {
  stage: 0 | 1 | 2;
  stageTitle: 'Base' | 'Awakened' | 'Sovereign';
  formName: string;
  iconId: TokenIconId;
  minLevel: number;
  minIntimacy: number;
  statMultiplier: number;
  unlockedSpell?: Spell;
  description?: string;
}

export interface PetTemplate {
  id: string;
  speciesName: string;
  element: SpellElement;
  iconId: TokenIconId;
  description: string;
  baseHp: number;
  baseMp: number;
  baseAc: number;
  baseDr: number;
  speedSpaces: number;
  rangeSpaces: number;
  baseStats: CompanionStatBlock;
  damageDice: string;
  damageType: string;
  evolutions: PetEvolutionStage[];
}

export interface PlayerPet {
  id: string;
  templateId: string;
  name: string;
  speciesName: string;
  element: SpellElement;
  iconId: TokenIconId;
  portraitUrl?: string;
  obtainedFrom?: string;
  level: number;
  xp: number;
  xpToNext: number;
  intimacyLevel: number;
  intimacyXp: number;
  intimacyXpToNext: number;
  evolutionStage: 0 | 1 | 2;
  evolutions: PetEvolutionStage[];
  baseHp: number;
  baseMp: number;
  baseAc: number;
  baseDr: number;
  baseStats: CompanionStatBlock;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  ac: number;
  dr: number;
  speedSpaces: number;
  stats: CompanionStatBlock;
  attackBonus: number;
  damageDice: string;
  damageType: string;
  rangeSpaces: number;
  spells: Spell[];
  fainted: boolean;
  activeEffects?: ActiveUnitEffect[];
}

export interface FamiliarTemplate {
  id: string;
  name: string;
  element: SpellElement;
  iconId: TokenIconId;
  defaultFaction: 'ally' | 'enemy';
  description: string;
  baseHp: number;
  baseMp: number;
  baseAc: number;
  baseDr: number;
  speedSpaces: number;
  rangeSpaces: number;
  baseStats: CompanionStatBlock;
  damageDice: string;
  damageType: string;
  defaultDurationRounds: number;
  spells: Spell[];
}

export interface ActiveFamiliar {
  id: string;
  templateId: string;
  name: string;
  faction: 'ally' | 'enemy';
  summonerId: string;
  summonerType: 'player' | 'monster';
  ownerCharacterId?: string | null;
  level: number;
  element: SpellElement;
  iconId: TokenIconId;
  hp: number | null;
  maxHp: number | null;
  mp: number;
  maxMp: number;
  ac: number;
  dr: number;
  speedSpaces: number;
  stats: CompanionStatBlock;
  attackBonus: number;
  damageDice: string;
  damageType: string;
  rangeSpaces: number;
  spells: Spell[];
  roundsRemaining: number;
  maxRounds: number;
  aiControlled: boolean;
  activeEffects?: ActiveUnitEffect[];
  healthTier?: string;
  hpPct?: number;
  hpBarTicks?: Array<{ pct: number; major: boolean }>;
  observedByViewer?: boolean;
}

export interface TreatTemplate {
  id: string;
  name: string;
  tier: ChestTier;
  priceGold: number;
  treatIntimacyXp: number;
  treatTameBonus: number;
  treatHealHp: number;
  notes: string;
}

export interface Spell {
  id: string;
  name: string;
  element: SpellElement;
  mpCost: number;
  damageDice: string;
  damageType: string;
  rangeSpaces: number;
  areaText: string;
  attackArea?: AttackArea;
  attackAreaModifier?: number;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  summonSpec?: SummonSpec | null;
  spellCategory?: 'damage' | 'utility';
  scalesWithLevel?: boolean;
  actionType: 'Action' | 'Reaction' | string;
  explanation: string;
  resonanceTier?: ChestTier;
  craftPrompt?: string;
  arcaneInversion?: boolean;
}

export interface SpellCraftLimits {
  floor: number;
  maxDice: number;
  maxSides: number;
  maxBonus: number;
  maxRange: number;
}

export interface CharacterSkill {
  id?: string;
  name: string;
  stat?: string;
  bonus?: number;
  rank?: string;
  mpCost?: number;
  diceFormula?: string;
  rangeSpaces?: number;
  cooldown?: string;
  description?: string;
  unlockedByStat?: string;
  attackArea?: AttackArea;
  attackAreaModifier?: number;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
}

export interface PassiveEffects {
  // Conditional AC / DR
  requiresShieldDr?: number;
  requiresLightArmorHp?: number;
  requiresLightArmorInit?: number;
  requiresBodyArmorAc?: number;
  requiresBodyArmorDr?: number;
  requiresUnarmoredAc?: number;
  rangedAndSpellAc?: number;
  critDamageReduction?: number;
  // Initiative & Attributes
  bonusInitiative?: number;
  actFirstInInitiative?: boolean;
  allAttributesInCombat?: number;
  // Hit & Crit
  bonusAttackHit?: number;
  bonusMeleeHit?: number;
  bonusRangedHit?: number;
  bonusSpellHit?: number;
  bonusReactionSpellHit?: number;
  round1HitBonus?: number;
  critThreshold?: number;
  critMultiplier?: number;
  bonusCritDamage?: number;
  bonusCritDice?: string;
  rerollNat1PerCombat?: boolean;
  turnMissToHitPerCombat?: boolean;
  // Damage
  bonusWeaponDamage?: number;
  bonusMeleeDamage?: number;
  bonusRangedDamage?: number;
  bonusSpellPower?: number;
  bonusElementalSpellDamage?: number;
  elementalBonusDamage?: Record<string, number>;
  elementalBonusDice?: Record<string, string>;
  bonusWeaponDice?: string;
  bonusSpellDice?: string;
  ignoreEnemyDr?: number;
  ignoreAllEnemyDr?: boolean;
  shredEnemyDr?: number;
  secondAttackBonusDamage?: number;
  round1DamageBonus?: number;
  lowHpDamageBonus?: number;
  lowHpThresholdPct?: number;
  executeBonusDice?: string;
  moveChargeBonusDice?: string;
  damageBonusVsLowLevel?: number;
  damageBonusVsHighDr?: number;
  damageBonusVsBossPct?: number;
  bonusWeaponAttackOnCrit?: boolean;
  hitAdditionalNearbyFoe?: boolean;
  // Range & Movement
  bonusRangedRangeSpaces?: number;
  bonusSpellRangeSpaces?: number;
  bonusObserveRangeSpaces?: number;
  round1MoveBonus?: number;
  ignoreDifficultTerrain?: boolean;
  // Spell Economy & Casting
  spellMpDiscount?: number;
  zeroCostFirstSpell?: boolean;
  zeroCostAllSpells?: boolean;
  spellEchoPct?: number;
  spellHealOnCast?: Record<string, number>;
  spellMpOnHit?: Record<string, number>;
  spellTempDrOnCast?: Record<string, number>;
  spellMoveOnCast?: Record<string, number>;
  spellLifestealHp?: Record<string, number>;
  spellLifestealPct?: number;
  bonusReactionSpellDice?: string;
  aoeAllEnemiesWithin4Spaces?: boolean;
  // Regen, Defense, Survival & Reactions
  hpRegenPerTurn?: number;
  mpRegenPerTurn?: number;
  evasionPct?: number;
  firstHitHalved?: boolean;
  reflectDamageOnHit?: number;
  reflectOneAttackPerCombat?: boolean;
  bonusParryRoll?: number;
  parryReflectPct?: number;
  bonusCounterDamage?: number;
  extraReactionPerRound?: number;
  surviveFatalPerCombat?: boolean;
  undyingLegendPerCombat?: boolean;
  revivePerCombatPct?: number;
  reviveMpAlso?: boolean;
  elementalResists?: Record<string, number>;
  allElementalResist?: number;
  spellDmgResist?: number;
  slashingResist?: number;
  adaptiveWardDr?: number;
  lifestealMeleePct?: number;
  lifestealAllPct?: number;
  hpOnKill?: number;
  mpOnKill?: number;
  tempHpOnKill?: number;
  // Rest Spots, Consumables, Gold & Deities
  restSpotBonusHp?: number;
  restSpotBonusMp?: number;
  restSpotTempHp?: number;
  consumableBonusHp?: number;
  consumableBonusMp?: number;
  healingReceivedBonus?: number;
  bonusGoldPct?: number;
  chestBonusGold?: number;
  deityFavorDiscount?: number;
  // Auras & Checks
  auraAllyHitBonus?: number;
  auraAllyDmgBonus?: number;
  auraAllyAcDr?: number;
  auraEnemyHitPenalty?: number;
  perCheckBonus?: number;
  statusImmune?: boolean;
  knockbackImmune?: boolean;
  skillCheckNote?: string;
}

export interface PassiveSkill {
  id: string;
  name: string;
  tier: PassiveTier;
  description: string;
  source?: 'gacha' | 'job' | 'custom';
  jobId?: string;
  bonusAc?: number;
  bonusDr?: number;
  bonusHp?: number;
  bonusMp?: number;
  bonusSpeedSpaces?: number;
  effects?: PassiveEffects;
  stacks?: number;
  multiplierPct?: number;
  acquiredAt?: string;
  lastUpgradedAt?: string;
  levelAcquired?: number;
}

export interface PendingPassiveDraw {
  id: string;
  tier: PassiveTier;
  skill: PassiveSkill;
  duplicate: boolean;
  nextStacks: number;
  extraPct: number;
  multiplierPct: number;
  floorLevel: number;
  declineGold: number;
  declineXp: number;
}

export interface ObservedWeakSpot {
  monsterId: string;
  monsterName: string;
  floor: number;
  bonusDamage: number;
  bonusCritDamage: number;
  discoveredAt: string;
}

export interface StatMilestone {
  id: string;
  statKey: string;
  threshold: number;
  abilityName: string;
  bonusHp: number;
  bonusMp: number;
  bonusAc: number;
  bonusDr: number;
  description: string;
}

export interface ArtHistoryEntry {
  id: string;
  prompt: string;
  style: string;
  engine?: string;
  url: string;
  createdAt: string;
}

export interface PlayerHistoryEntry {
  id: string;
  timestamp: string;
  characterId: string | null;
  characterName: string;
  category: string;
  summary: string;
}

export interface Character {
  id: string;
  name: string;
  race: string;
  className: string;
  awakenedJobId?: string | null;
  appliedJobBonuses?: Record<string, number>;
  rank: string;
  level: number;
  xp: number;
  xpToNext: number;
  unspentStatPoints: number;
  statsConfirmed?: boolean;
  pendingCharacterResetOffer?: { offeredAt: string; message?: string } | null;
  passiveTickets: number;
  passives: PassiveSkill[];
  pendingPassiveDraw?: PendingPassiveDraw | null;
  awakenings?: string[];
  hp: number;
  maxHp: number;
  tempHp: number;
  mp: number;
  maxMp: number;
  ac: number;
  dr: number;
  speed: number;
  speedSpaces: number;
  currentFloor?: number;
  customSpellsCrafted?: number;
  patronDeityId: string;
  favor: number;
  inspiration: boolean;
  stats: Record<string, number>;
  skills: CharacterSkill[];
  spells: Spell[];
  starterEquipmentChosen?: boolean;
  equipment: Record<EquipmentSlot, EquipmentItem | null>;
  inventory: InventoryItem[];
  currency: { gold: number; manaStones: number };
  conditions: string[];
  notes: string;
  portraitPrompt: string;
  portraitStyle: string;
  portraitUrl: string;
  artHistory: ArtHistoryEntry[];
  history?: PlayerHistoryEntry[];
  observedWeakSpots?: Record<string, ObservedWeakSpot>;
  observedMonsterIds?: string[];
  activeEffects?: ActiveUnitEffect[];
  pets?: PlayerPet[];
  activePetIds?: string[];
  jobState?: CharacterJobState;
  combatPassiveFlags?: {
    lastDamageType?: string;
    hitsTakenThisRound?: number;
    spellsCastThisCombat?: number;
    revivedThisCombat?: boolean;
    survivedFatalThisCombat?: boolean;
    rerolledNat1ThisCombat?: boolean;
    luckyStarUsedThisCombat?: boolean;
    divineMirrorUsedThisCombat?: boolean;
    undyingLegendRounds?: number;
    undyingLegendUsedThisCombat?: boolean;
    tempDrBonus?: number;
  };
}

export interface MonsterDefeatSummary {
  id?: string;
  monsterId: string;
  monsterName: string;
  floor: number;
  killerName: string;
  killerCharacterId?: string;
  defeatCause?: string;
  xpGained: number;
  goldGained: number;
  manaStonesGained: number;
  manaStoneDroppedOnMap?: boolean;
  chestDropped?: { name: string; tier: ChestTier; x: number; y: number } | null;
  items: Array<{ name: string; category: string; tier?: ChestTier; notes?: string }>;
  leveledUp?: boolean;
  newLevel?: number;
}

export interface MonsterLoot {
  itemName: string;
  itemCategory: string;
  gold: number;
  manaStones: number;
  xp: number;
  dropped: boolean;
}

export type MonsterAttackArea =
  | 'single'
  | 'around_1'
  | 'line_3'
  | 'cleave_3'
  | 'cone_3'
  | 'around_2'
  | 'ranged_aoe';

export type AttackArea = MonsterAttackArea;

export interface MonsterSkill {
  id: string;
  name: string;
  damageFormula: string;
  attackBonus: number;
  baseUsesPerCombat: number;
  maxUsesPerCombat: number;
  usesRemaining: number;
  minFloor?: number;
  description?: string;
  attackArea?: MonsterAttackArea;
  attackAreaModifier?: number;
  rangeSpaces?: number;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  summonSpec?: SummonSpec | null;
}

export interface Monster {
  id: string;
  name: string;
  floor: number;
  hp: number | null;
  maxHp: number | null;
  ac: number;
  dr: number;
  agi?: number;
  rangeSpaces: number;
  iconId?: TokenIconId;
  tamable?: boolean;
  attackArea?: MonsterAttackArea;
  attackAreaModifier?: number;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  activeEffects?: ActiveUnitEffect[];
  attackFormula: string;
  damageFormula: string;
  hiddenFromPlayers: boolean;
  conditions: string[];
  notes: string;
  healthTier?: string;
  dropsChest?: boolean;
  chestTier?: ChestTier;
  loot: MonsterLoot;
  skills?: MonsterSkill[];
  observedByViewer?: boolean;
  hpPct?: number;
  hpBarTicks?: Array<{ pct: number; major: boolean }>;
}

export type ChestTier = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary' | 'Mythic';

export interface ChestTierConfig {
  tier: ChestTier;
  minItems: number;
  maxItems: number;
  baseGold: number;
  baseManaStones: number;
  pool: BestiaryLootDrop[];
}

export interface ChestPassiveTrigger {
  skillName: string;
  tier: string;
  effectText: string;
  bonusGold: number;
}

export interface ChestLootSummary {
  chestId: string;
  chestName: string;
  tier: ChestTier;
  openerName: string;
  baseGold?: number;
  passiveBonusGold?: number;
  goldGained: number;
  manaStonesGained: number;
  items: Array<{ name: string; category: string; tier?: ChestTier; notes?: string }>;
  passiveTriggers?: ChestPassiveTrigger[];
}

export interface TreasureEntry {
  id: string;
  name: string;
  category: 'weapon' | 'armor' | 'relic' | 'skill_book' | 'consumable';
  tier?: ChestTier;
  origin?: 'Manhwa' | 'D&D' | 'Custom';
  floorLevel: number;
  slot?: EquipmentSlot | '';
  attackBonus: number;
  damageDice: string;
  acBonus: number;
  drBonus: number;
  baseGold: number;
  baseManaStones: number;
  notes?: string;
}

export interface NpcAppearance {
  floor: number;
  beatTitle: string;
  beatId?: string;
}

export interface NpcEntry {
  id: string;
  name: string;
  role: string;
  origin?: 'Manhwa' | 'D&D' | 'Custom';
  iconId?: NpcIconId;
  level: number;
  firstAppearedFloor: number;
  stats: Record<string, number>;
  maxHp: number;
  ac: number;
  story: string;
  dialogue: string;
  appearances?: NpcAppearance[];
  recruitable?: boolean;
  settlementRole?: SettlementNpcRole;
}

export interface BestiaryLootDrop {
  itemName: string;
  category: 'weapon' | 'armor' | 'consumable' | 'relic' | 'material';
  tier?: ChestTier;
  dropChancePct: number;
  baseGold: number;
  baseManaStones: number;
  minFloor?: number;
  notes?: string;
}

export interface BestiaryEntry {
  id: string;
  name: string;
  category?: 'Manhwa' | 'D&D' | 'Boss' | 'Custom';
  maxHp: number;
  ac: number;
  dr: number;
  attackFormula: string;
  damageFormula: string;
  rangeSpaces: number;
  iconId?: TokenIconId;
  attackArea?: MonsterAttackArea;
  attackAreaModifier?: number;
  healFormula?: string;
  effectSpec?: UnitEffectSpec | null;
  notes?: string;
  lootTable?: BestiaryLootDrop[];
  skills?: MonsterSkill[];
  dropsChest?: boolean;
  chestTier?: ChestTier;
  tamable?: boolean;
}

export interface MapToken {
  id: string;
  name: string;
  x: number;
  y: number;
  color: string;
  type: 'player' | 'monster' | 'npc' | 'pet' | 'familiar' | string;
  hp: number | null;
  maxHp: number | null;
  hiddenFromPlayers?: boolean;
  label?: string;
  iconId?: TokenIconId;
  ownerCharacterId?: string | null;
  faction?: 'ally' | 'enemy';
  summonerId?: string | null;
  companionId?: string | null;
  roundsRemaining?: number;
  hasMovedThisTurn?: boolean;
  hasObservedThisTurn?: boolean;
  hasUsedConsumableThisTurn?: boolean;
  hasCastSpellThisTurn?: boolean;
  attacksUsedThisTurn?: number;
  activeEffects?: ActiveUnitEffect[];
  terrainType?: string;
  // NPC-specific metadata
  npcRole?: string;
  dialogue?: string;
  rewardType?: string;
  rewardItemName?: string;
  rewardItemCategory?: string;
  rewardSkillDesc?: string;
  rewardXp?: number;
  rewardGold?: number;
  rewardClaimed?: boolean;
  recruitable?: boolean;
  settlementRole?: SettlementNpcRole;
  recruitedToSettlementId?: string;
}

export type ChestKind = 'standard' | 'locked' | 'bloody' | 'mimic' | 'fate' | 'trapped' | 'coop';

export interface MapChest {
  id: string;
  name: string;
  tier?: ChestTier;
  kind?: ChestKind;
  lockStat?: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
  lockDc?: number;
  lockAttemptsUsed?: number;
  lockMaxAttempts?: number;
  jammed?: boolean;
  bloodHpCost?: number;
  bloodMpCost?: number;
  trapEffect?: 'poison' | 'burn' | 'slow';
  trapDisarmed?: boolean;
  coopSigners?: string[];
  coopRequired?: number;
  mimicTriggered?: boolean;
  x: number;
  y: number;
  gold: number;
  manaStones: number;
  itemName: string;
  itemCategory: string;
  opened: boolean;
  lastLootSummary?: ChestLootSummary;
}

export interface ArenaManaStone {
  id: string;
  x: number;
  y: number;
  qty: number;
  droppedFrom?: string;
}

export interface ArenaTerrainTile {
  x: number;
  y: number;
  type: TerrainType;
  w?: number;
  h?: number;
  featureId?: string;
  isAnchor?: boolean;
}

export interface ArenaRestSpot {
  id: string;
  name: string;
  x: number;
  y: number;
  hpPct: number;
  mpPct: number;
  usedBy?: string[];
}

export interface BeatArena {
  cols: number;
  rows: number;
  biome: ArenaBiome | string;
  terrain: ArenaTerrainTile[];
  tokens: MapToken[];
  chests: MapChest[];
  manaStones?: ArenaManaStone[];
  restSpots?: ArenaRestSpot[];
  startPositions?: Record<string, { x: number; y: number }>;
}

export interface BeatEncounterSpec {
  name: string;
  maxHp: number;
  ac: number;
  dr: number;
  rangeSpaces?: number;
  iconId?: TokenIconId;
  attackArea?: MonsterAttackArea;
  attackAreaModifier?: number;
  attackFormula: string;
  damageFormula: string;
  hiddenFromPlayers?: boolean;
  floor?: number;
  startX?: number | string | null;
  startY?: number | string | null;
  dropsChest?: boolean;
  chestTier?: ChestTier;
  skills?: MonsterSkill[];
}

export interface BeatTreasureSpec {
  id: string;
  name: string;
  category: string;
  qty: number;
  gold: number;
  manaStones: number;
  healHp?: number;
  healMp?: number;
  grantXp?: number;
  slot?: EquipmentSlot | '';
  attackBonus?: number;
  damageDice?: string;
  damageType?: string;
  rangeSpaces?: number;
  drBonus?: number;
  acBonus?: number;
  notes?: string;
}

export interface StoryBeatPromptAnswer {
  id: string;
  characterId: string;
  characterName: string;
  answer: string;
  answeredAt: string;
}

export interface StoryPromptStatCheckResult {
  characterId: string;
  characterName: string;
  statKey: string;
  statScore: number;
  statMod: number;
  floorBonus: number;
  roll: number;
  total: number;
  dc: number;
  passed: boolean;
  rewardSummary?: string;
}

export interface StoryPromptBranch {
  option: string;
  scenario: string;
  dmNote?: string;
  nextQuestion?: string;
  nextOptions?: string[];
  // Stat Check (triggers bonuses relative to floor level)
  statCheckStat?: string;
  statCheckDc?: number;
  // Reward: Treasure or Treasure Chest
  rewardType?: 'none' | 'treasure' | 'chest';
  rewardTreasureId?: string;
  rewardItemName?: string;
  rewardItemCategory?: string;
  rewardChestTier?: ChestTier;
  rewardGold?: number;
  rewardManaStones?: number;
  // Ends in a Combat Story Beat (auto-generates combat beat & resolves current beat)
  endsInCombat?: boolean;
  combatMonsterPresetId?: string;
  combatMonsterQty?: number;
}

export interface StoryBeatPrompt {
  id: string;
  question: string;
  target: 'all' | string;
  targetName: string;
  options?: string[];
  branches?: StoryPromptBranch[];
  triggeredOption?: string;
  triggeredScenario?: string;
  triggeredStatCheckResults?: StoryPromptStatCheckResult[];
  triggeredRewardSummary?: string;
  spawnedCombatBeatId?: string;
  spawnedCombatBeatTitle?: string;
  isFollowUp?: boolean;
  askedAt: string;
  answers: StoryBeatPromptAnswer[];
}

export interface CombatDefeatPenaltyEntry {
  characterId: string;
  characterName: string;
  hpLost: number;
  mpLost: number;
  goldLost: number;
  xpLost: number;
}

export interface CombatDefeatRecord {
  roundExceeded: number;
  maxRounds: number;
  timestamp: string;
  penalties: CombatDefeatPenaltyEntry[];
}

export interface CombatVictoryRecord {
  timestamp: string;
  roundsTaken: number;
  monstersDefeated: number;
  defeatedMonsterNames: string[];
  totalXpGained: number;
  totalGoldGained: number;
  totalManaStonesGained: number;
  itemsLooted: Array<{ name: string; category: string; tier?: string }>;
}

export interface BeatCombatSnapshot {
  round: number;
  turnIndex: number;
  combatants: Combatant[];
}

export type ExplorationPace = 'cautious' | 'normal' | 'forced';
export type ExplorationRole = 'scout' | 'navigator' | 'forager' | 'rearguard';
export type ExplorationNodeKind =
  | 'origin'
  | 'destination'
  | 'landmark'
  | 'npc'
  | 'camp'
  | 'chest'
  | 'hazard'
  | 'ambush'
  | 'crossroads'
  | 'unknown';

export interface ExplorationNodeResolution {
  outcome: 'success' | 'failure' | 'info';
  headline: string;
  summary: string;
  actorName?: string;
  stat?: string;
  dc?: number;
  rollTotal?: number;
  rollDie?: number;
  rollFormula?: string;
  rollBreakdown?: string;
  rewards?: string[];
}

export interface ExplorationNode {
  id: string;
  x: number;
  y: number;
  kind: ExplorationNodeKind;
  title: string;
  description: string;
  dmNote?: string | null;
  visited: boolean;
  revealed: boolean;
  resolved: boolean;
  resolution?: ExplorationNodeResolution | null;
  landmarkType?: 'shrine' | 'ruins' | 'waystone' | 'overlook' | 'merchant' | 'altar';
  checkStat?: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
  checkDc?: number;
  rewardGold?: number;
  rewardXp?: number;
  rewardFavor?: number;
  npc?: {
    name: string;
    npcRole: string;
    iconId?: TokenIconId;
    dialogue: string;
    rewardType?: MapToken['rewardType'];
    rewardGold?: number;
    rewardXp?: number;
    rewardItemName?: string;
    rewardClaimed?: boolean;
  } | null;
  chestTier?: ChestTier;
  encounterSpecs?: BeatEncounterSpec[];
  ambushTierOverride?: 'auto' | 'skirmish' | 'combat_beat';
  linkedCombatBeatId?: string | null;
}

export interface ExplorationEdge {
  from: string;
  to: string;
  danger?: 'safe' | 'normal' | 'perilous';
  label?: string;
}

export interface ExplorationSkirmishEnemy {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  ac: number;
  dr: number;
  attackBonus: number;
  damageDice: string;
  xpValue: number;
  goldValue: number;
  iconId?: TokenIconId;
}

export interface ExplorationSkirmishChoice {
  action: 'attack' | 'spell' | 'defend' | 'run';
  spellId?: string;
  targetEnemyId?: string;
  targetCharacterId?: string;
}

export interface ExplorationSkirmishState {
  id: string;
  nodeId: string;
  round: number;
  title: string;
  enemies: ExplorationSkirmishEnemy[];
  partyChoices: Record<string, ExplorationSkirmishChoice>;
  log: string[];
  status: 'active' | 'victory' | 'fled' | 'defeated' | 'escalated';
}

export interface ExplorationLogEntry {
  id: string;
  timestamp: string;
  text: string;
  tone: 'info' | 'loot' | 'combat' | 'warning';
}

export interface ExplorationRoadEventChoice {
  id: string;
  label: string;
  icon: string;
  description?: string;
  stat?: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
  dc?: number;
  tone?: 'cyan' | 'gold' | 'purple' | 'crimson' | 'outline';
}

export interface ExplorationRoadEventState {
  id: string;
  templateId: string;
  nodeId: string;
  title: string;
  icon: string;
  description: string;
  status: 'active' | 'resolved';
  choices: ExplorationRoadEventChoice[];
  resolution?: ExplorationNodeResolution | null;
}

export interface ExplorationBeatState {
  originLabel: string;
  destinationLabel: string;
  biome: string;
  weather: {
    id: string;
    label: string;
    effectSummary: string;
    ambushMod: number;
    checkMod: number;
  };
  pace: ExplorationPace;
  threat: number;
  currentNodeId: string;
  previousNodeId?: string | null;
  destinationNodeId: string;
  nodes: ExplorationNode[];
  edges: ExplorationEdge[];
  partyRoles: Record<string, ExplorationRole>;
  moveVotes: Record<string, string>;
  partyId?: string | null;
  activeSkirmish: ExplorationSkirmishState | null;
  activeRoadEvent?: ExplorationRoadEventState | null;
  seenRoadEventIds?: string[];
  pendingHighThreatAmbush: {
    nodeId: string;
    title: string;
    enemies: BeatEncounterSpec[];
    threatReason: string;
    linkedCombatBeatId?: string | null;
  } | null;
  travelLog: ExplorationLogEntry[];
}

export interface SessionOutlineItem {
  id: string;
  title: string;
  beatType: 'narration' | 'combat' | 'exploration' | 'settlement_build' | 'exploration_hub';
  floor: number;
  summary: string;
  sourceNotes: string;
  generatedBeatId?: string | null;
  cutscenePresetId?: string;
}

export type SettlementBuildRole = 'gather' | 'build' | 'defend';

export interface SettlementBuildProject {
  id: string;
  name: string;
  buildingType: SettlementBuildingType;
  description?: string;
  requiredWork: number;
  progress: number;
  status: 'pending' | 'in_progress' | 'completed';
  requiresDeityChoice?: boolean;
  chosenDeityId?: string | null;
  chosenDeityName?: string | null;
  completedAt?: string;
}

export interface SettlementBuildParticipant {
  characterId: string;
  characterName: string;
  gatherCount: number;
  buildCount: number;
  defendCount: number;
  skirmishCount: number;
  totalActions: number;
  xpEarned: number;
}

export interface SettlementBuildRoundAction {
  characterId: string;
  characterName: string;
  role: SettlementBuildRole;
  targetProjectId?: string | null;
  submittedAt: string;
}

export interface SettlementBuildRoundResult {
  round: number;
  resolvedAt: string;
  priorityProjectId: string | null;
  priorityProjectName: string | null;
  materialsGained: number;
  materialsSpent: number;
  buildProgressAdded: number;
  campDefense: number;
  ambushTriggered: boolean;
  raidTriggered: boolean;
  clashOutcome: 'none' | 'repelled' | 'scratched' | 'breached' | 'skirmish_launched';
  clashSummary?: string;
  entries: Array<{
    characterId: string;
    characterName: string;
    role: SettlementBuildRole;
    stat: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER';
    d20: number;
    mod: number;
    total: number;
    dc: number;
    outcome: 'crit' | 'success' | 'fail';
    effectSummary: string;
    xpAwarded: number;
    hpDelta?: number;
  }>;
}

export interface SettlementNamingSubmission {
  characterId: string;
  playerName: string;
  proposedName: string;
  submittedAt: string;
}

export interface SettlementNamingPollState {
  stage: 'idle' | 'nominate' | 'vote' | 'resolved';
  submissions: Record<string, SettlementNamingSubmission>;
  votes: Record<string, string>;
  winningName?: string;
  startedAt?: string;
  resolvedAt?: string;
}

export interface SettlementBuildState {
  settlementName: string;
  targetSettlementId?: string | null;
  round: number;
  materials: number;
  campIntegrity: number;
  maxCampIntegrity: number;
  threatLevel: number;
  ambushChancePct: number;
  mobPresetName: string;
  mobPresetId?: string | null;
  xpPerAction: number;
  projects: SettlementBuildProject[];
  priorityVotes: Record<string, string>;
  deityVotes: Record<string, string>;
  activePriorityProjectId: string | null;
  pendingActions: Record<string, SettlementBuildRoundAction>;
  pendingSkirmishAlert?: {
    reason: string;
    threatScore: number;
    triggeredRound: number;
  } | null;
  activeSkirmishBeatId?: string | null;
  clearedSkirmishBeatIds?: string[];
  participants: Record<string, SettlementBuildParticipant>;
  roundLog: SettlementBuildRoundResult[];
  namingPoll?: SettlementNamingPollState;
  syncedSettlementId?: string | null;
  completedAt?: string | null;
}

export type JobTier = 1 | 2 | 3 | 4 | 5;
export type JobArchetype = 'warrior' | 'healer' | 'mage' | 'archer' | 'hybrid' | 'custom';

export interface JobMilestoneUnlock {
  jobLevel: number;
  skill?: {
    id: string;
    name: string;
    description: string;
    stat: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
    mpCost: number;
    diceFormula?: string;
    rangeSpaces?: number;
    bonus?: number;
  };
  spell?: {
    id: string;
    name: string;
    element: SpellElement;
    mpCost: number;
    power: string;
    description: string;
    kind: 'attack' | 'heal' | 'buff';
    rangeSpaces?: number;
    areaText?: string;
  };
  passive?: {
    id: string;
    name: string;
    description: string;
    tier: PassiveTier;
    bonusHp?: number;
    bonusMp?: number;
    bonusAc?: number;
    bonusDr?: number;
    bonusSpeedSpaces?: number;
    effects?: PassiveEffects;
  };
}

export interface JobBreakthroughSpec {
  requiredJobLevel: number;
  requiredMasteryRank: number;
  goldCost: number;
  manaStoneCost: number;
}

export interface SkillMasteryEntry {
  uses: number;
  rank: number;
  xp: number;
  xpToNext: number;
}

export interface JobLineRecord {
  rootJobId: string;
  currentJobId: string;
  tier: JobTier;
  jobLevel: number;
  jobXp: number;
  jobXpToNext: number;
  completedJobIds: string[];
  earnedStatBonuses: Record<string, number>;
  unlockedAbilityIds: string[];
  unlockedPassiveIds: string[];
}

export interface PendingJobChangeOffer {
  offeredAt: string;
  targetJobId?: string | null;
  message?: string;
}

export interface CharacterJobState {
  activeRootJobId: string | null;
  lines: Record<string, JobLineRecord>;
  skillMastery: Record<string, SkillMasteryEntry>;
  advancementSeals: number;
  pendingJobChangeOffer?: PendingJobChangeOffer | null;
}

export interface JobDefinition {
  id: string;
  name: string;
  icon: string;
  description: string;
  tier?: JobTier;
  archetype?: JobArchetype;
  parentJobIds?: string[];
  hybridSecondaryArchetype?: 'warrior' | 'healer' | 'mage' | 'archer';
  maxJobLevel?: number;
  statBonuses: Record<string, number>;
  perLevelStatGrowth?: Record<string, number>;
  milestones?: JobMilestoneUnlock[];
  breakthrough?: JobBreakthroughSpec;
  starterSkill?: {
    id: string;
    name: string;
    description: string;
    mpCost?: number;
    diceFormula?: string;
    rangeSpaces?: number;
    stat?: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK';
  };
  starterSpell?: {
    id: string;
    name: string;
    element: SpellElement;
    mpCost: number;
    power: string;
    description: string;
    kind?: 'attack' | 'heal' | 'buff';
    rangeSpaces?: number;
    areaText?: string;
  };
  isCustom?: boolean;
  unlocked?: boolean;
  exclusiveToCharacterId?: string | null;
  unlockedAt?: string;
  sourceBeatTitle?: string;
}

export type HubUnlockReward =
  | { id: string; kind: 'job'; jobId: string; label: string; flavorText?: string }
  | { id: string; kind: 'npc'; role: SettlementNpcRole; name: string; label: string }
  | { id: string; kind: 'building'; buildingType: SettlementBuildingType; label: string };

export type BeatUnlockReward = (
  | HubUnlockReward
  | {
      id: string;
      kind: 'builder_pact';
      allyName: string;
      allyRegion: string;
      goldDiscountPct: number;
      beatReduction: number;
      residentName?: string;
      targetSettlementId?: string;
      label: string;
    }
  | {
      id: string;
      kind: 'pet';
      petTemplateId: string;
      petName?: string;
      level?: number;
      recipientCharacterId?: string | null;
      label: string;
    }
  | {
      id: string;
      kind: 'treat';
      treatId: string;
      qty?: number;
      recipientCharacterId?: string | null;
      label: string;
    }
) & {
  grantVia?: 'immediate' | 'city_royalty';
  targetCityName?: string;
  targetRoyaltyName?: string;
};

export interface ExplorationHubZone {
  id: string;
  order: number;
  title: string;
  summary: string;
  icon: string;
  zoneKind: 'combat' | 'scene';
  status: 'available' | 'in_progress' | 'cleared';
  linkedBeatId?: string | null;
  encounters?: BeatEncounterSpec[];
  treasures?: BeatTreasureSpec[];
  prompts?: StoryBeatPrompt[];
  rewards: HubUnlockReward[];
  xpReward?: number;
  clearedAt?: string | null;
  unlocksGranted?: boolean;
}

export interface ExplorationHubLogEntry {
  id: string;
  timestamp: string;
  text: string;
  tone: 'info' | 'unlock' | 'combat' | 'chapter';
}

export interface ExplorationHubState {
  hubTitle: string;
  chapterGateLabel: string;
  requireAllCleared: boolean;
  chapterUnlocked: boolean;
  zones: ExplorationHubZone[];
  votes: Record<string, string>;
  log: ExplorationHubLogEntry[];
}

export interface MerchantShopItem {
  id: string;
  name: string;
  category: 'consumable' | 'weapon' | 'armor' | 'gear' | 'treat' | 'pet_egg';
  priceGold: number;
  description: string;
  slot?: EquipmentSlot;
  acBonus?: number;
  damageFormula?: string;
  healAmount?: number;
  mpRestore?: number;
  treatId?: string;
  treatIntimacyXp?: number;
  treatTameBonus?: number;
  treatHealHp?: number;
  petTemplateId?: string;
  stock?: number | null;
}

export interface CampaignSession {
  id: string;
  title: string;
  floor: number;
  rawNotes: string;
  outline: SessionOutlineItem[];
  status: 'draft' | 'active' | 'completed';
  createdAt: string;
  startedAt?: string | null;
}

export interface StoryBeat {
  id: string;
  order: number;
  floor: number;
  sessionId?: string | null;
  beatType?: 'narration' | 'combat' | 'exploration' | 'settlement_build' | 'exploration_hub';
  returnToBeatId?: string | null;
  hubZoneId?: string | null;
  linkedSettlementId?: string | null;
  postVictoryReturnCityId?: string | null;
  completionUnlocks?: BeatUnlockReward[];
  completionUnlocksGranted?: boolean;
  exploration?: ExplorationBeatState | null;
  settlementBuild?: SettlementBuildState | null;
  explorationHub?: ExplorationHubState | null;
  title: string;
  narration: string;
  dmSecret: string | null;
  presented: boolean;
  status: 'upcoming' | 'active' | 'resolved' | 'failed' | string;
  xpReward: number;
  xpAwarded?: boolean;
  maxRounds?: number;
  aiDmEnabled?: boolean;
  aiFamiliarsEnabled?: boolean;
  familiars?: ActiveFamiliar[];
  savedCombat?: BeatCombatSnapshot | null;
  defeatSummary?: CombatDefeatRecord | null;
  defeatedLog?: MonsterDefeatSummary[];
  victorySummary?: CombatVictoryRecord | null;
  arena: BeatArena;
  encounters: BeatEncounterSpec[];
  treasures: BeatTreasureSpec[];
  prompts?: StoryBeatPrompt[];
}

export interface Deity {
  id: string;
  name: string;
  title: string;
  domain: string;
  alignment: string;
  tenets: string;
  blessingName: string;
  blessingDescription: string;
  boonFormula: string;
  miracleRangeSpaces: number;
  favorCost: number;
  sourceDocUrl?: string;
  curseName?: string;
  curseEffect?: string;
  icon?: string;
}

export type TowerLawId =
  | 'blood_moon'
  | 'mana_surge'
  | 'mana_drought'
  | 'glass_cannon'
  | 'iron_bastion'
  | 'blessed_spire';

export interface ActiveDivineEdict {
  deityId: string;
  deityName: string;
  domain: string;
  title: string;
  summary: string;
  bonusDamage?: number;
  bonusDr?: number;
  activatedAt: string;
}

export interface FloorConfig {
  number: number;
  title: string;
  theme: string;
  rowStart: number;
  rowEnd: number;
  safeZone: boolean;
  portalRow: number;
  portalCol: number;
  description: string;
}

export interface MapPing {
  id: string;
  x: number;
  y: number;
  color: string;
  createdAt: number;
}

export interface TowerMapState {
  cols: number;
  rows: number;
  theme: string;
  currentFloor?: number;
  floors: FloorConfig[];
  fog: string[];
  tokens: MapToken[];
  pings: MapPing[];
}

export interface Combatant {
  id: string;
  name: string;
  type: 'player' | 'monster' | 'pet' | 'familiar' | string;
  initiative: number;
  initMod?: number;
  hp: number;
  maxHp: number;
  ac: number;
  hiddenFromPlayers?: boolean;
  ownerCharacterId?: string | null;
  faction?: 'ally' | 'enemy';
  summonerId?: string | null;
}

export interface PendingReaction {
  id: string;
  createdAt: string;
  monsterId: string;
  monsterName: string;
  skillName?: string;
  targetCharacterId: string;
  targetCharacterName: string;
  targetAc?: number;
  attackNatural?: number;
  attackTotal: number;
  attackFormula?: string;
  attackHit?: boolean;
  attackModifier?: number;
  attackEffectDelta?: number;
  attackAuraPenalty?: number;
  attackCrit?: boolean;
  incomingDamage: number;
  formula: string;
  damageRolls?: number[];
  damageSides?: number;
  damageModifier?: number;
  damageEffectDelta?: number;
  counterDamageRoll?: {
    formula: string;
    rolls: number[];
    sides: number;
    modifier: number;
    total: number;
  } | null;
  // Resolution fields once Player rolls their reaction die (or DM resolves)
  resolved?: boolean;
  resolvedAt?: string;
  playerChoice?: 'react' | 'block' | 'dodge' | 'parry' | 'counter' | 'spell' | 'accept' | string;
  reactionStyle?: 'parry' | 'block' | 'counter';
  spellName?: string;
  spellAccuracyRoll?: {
    natural: number;
    mod: number;
    total: number;
    targetAc: number;
    hit: boolean;
    crit: boolean;
  } | null;
  spellDamageRoll?: {
    formula: string;
    rolls: number[];
    total: number;
  } | null;
  playerRollNatural?: number;
  playerRollMod?: number;
  playerRollTotal?: number;
  playerRollFormula?: string;
  playerSuccess?: boolean;
  dmgTaken?: number;
  counterDamageDealt?: number;
  stunnedEnemy?: boolean;
  bleedApplied?: boolean;
  mitigationPct?: number;
  resolutionSummary?: string;
}

export interface CombatLogEntry {
  id: string;
  beatId?: string;
  timestamp: string;
  attacker: string;
  target: string;
  targetId?: string;
  rawDamage: number;
  finalDamage: number;
  damageType: string;
  isCrit?: boolean;
  rollDetails?: unknown;
  remainingHp: number | null;
  maxHp?: number | null;
  summary: string;
}

export interface MechanicsStatDef {
  key: string;
  name: string;
  defaultValue: number;
}

export interface MechanicsConfig {
  presetName: string;
  combatMode: CombatMode;
  reactionRule: string;
  distanceUnit: string;
  stats: MechanicsStatDef[];
  statFormula: string;
  hitFormula: string;
  damageFormula: string;
  critMultiplier: number;
  critThreshold: number;
  resourceName: string;
  showExactMonsterHpToPlayers: boolean;
  statMilestones: StatMilestone[];
  activeLaws?: TowerLawId[];
  unlockDeitiesOnFloor1?: boolean;
  activeDivineEdict?: ActiveDivineEdict | null;
}

export interface RollLogEntry {
  id: string;
  timestamp: string;
  rollerName: string;
  rollerRole: UserRole;
  label: string;
  formula: string;
  count?: number;
  sides?: number;
  rolls: number[];
  dropped: number[];
  modifier: number;
  diceTotal?: number;
  total: number;
  dc?: number;
  passed?: boolean;
  rewardSummary?: string;
  breakdown?: string;
  mode: string;
  isCrit: boolean;
  isFumble: boolean;
  isSecret: boolean;
}

export interface PartyGroup {
  id: string;
  name: string;
  memberIds: string[];
}

export interface PartyNavigationSignal {
  id: string;
  targetTab: 'settlement' | 'tower';
  settlementId?: string;
  districtId?: string;
  bannerText?: string;
  triggeredAt: string;
}

export interface SessionState {
  status: SessionStatus;
  sessionNumber: number;
  title: string;
  pausedMessage: string;
  startedAt: string;
  parties?: PartyGroup[];
  activePartyId?: string | null;
  activePlannedSessionId?: string | null;
  partyNavigation?: PartyNavigationSignal | null;
}

export interface PlayerAccountRecord {
  id: string;
  email: string;
  username: string;
  characterId: string;
  activated: boolean;
  salt: string | null;
  passwordHash: string | null;
  invitedAt: string;
  lastLoginAt: string | null;
}

export interface DmAccountRecord {
  email: string;
  username: string;
  activated: boolean;
  salt: string | null;
  passwordHash: string | null;
}

export interface SanitizedPlayerAccount {
  id: string;
  email: string;
  username: string;
  characterId: string;
  activated: boolean;
  invitedAt: string;
  lastLoginAt: string | null;
}

export interface ToastMessage {
  id: string;
  timestamp: string;
  category: string;
  title: string;
  message: string;
  target: string;
  sender: string;
  isDmBroadcast?: boolean;
}

export interface GameNotes {
  dmPrivate: string | null;
  sharedQuests: string;
}

export type ArenaFxKind =
  | 'melee'
  | 'ranged'
  | 'spell'
  | 'heal'
  | 'buff'
  | 'parry'
  | 'block'
  | 'dodge'
  | 'reaction_spell'
  | 'take_hit';

export type ArenaFxPopupTone =
  | 'hit'
  | 'crit'
  | 'miss'
  | 'heal'
  | 'mp'
  | 'parry'
  | 'block'
  | 'dodge'
  | 'ward'
  | 'warn';

export interface ArenaFxUnitPopup {
  x: number;
  y: number;
  tokenId?: string;
  badge?: string;
  value?: string;
  tone: ArenaFxPopupTone;
}

export interface ArenaFxEvent {
  id: string;
  beatId: string;
  createdAt: string;
  kind: ArenaFxKind;
  attackerId?: string;
  targetId?: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  affectedCells?: Array<{ x: number; y: number }>;
  element?: string;
  damage?: number;
  heal?: number;
  counterDamage?: number;
  stunned?: boolean;
  bleed?: boolean;
  mitigationPct?: number;
  crit?: boolean;
  miss?: boolean;
  friendlyFire?: boolean;
  label?: string;
  unitPopups?: ArenaFxUnitPopup[];
}

export interface CampaignQuestObjective {
  id: string;
  text: string;
  completed: boolean;
  linkedProjectId?: string;
}

export interface CampaignQuestClue {
  id: string;
  text: string;
  floor: number;
  discoveredAt: string;
}

export interface CampaignQuest {
  id: string;
  title: string;
  summary: string;
  factionTag?: string;
  status: 'active' | 'completed';
  floorIntroduced: number;
  linkedBeatId?: string;
  linkedVisitorId?: string;
  objectives: CampaignQuestObjective[];
  clues: CampaignQuestClue[];
  xpReward: number;
  goldReward: number;
  favorReward: number;
  rewardsGranted: boolean;
  createdAt: string;
  completedAt?: string;
}

export interface GameState {
  version: number;
  schemaVersion?: number;
  session: SessionState;
  mechanics: MechanicsConfig;
  grimoire: Spell[];
  deities: Deity[];
  characters: Record<string, Character>;
  playerAccounts: Record<string, PlayerAccountRecord>;
  dmAccount: DmAccountRecord;
  monsters: Monster[];
  pendingReactions: PendingReaction[];
  lastResolvedClash?: PendingReaction | null;
  recentMonsterDefeats?: MonsterDefeatSummary[];
  recentArenaFx?: ArenaFxEvent[];
  bestiary: BestiaryEntry[];
  petCatalog?: PetTemplate[];
  familiarCatalog?: FamiliarTemplate[];
  npcRoster?: NpcEntry[];
  treasureCatalog?: TreasureEntry[];
  chestCatalog?: Record<ChestTier, ChestTierConfig>;
  map: TowerMapState;
  combat: {
    active: boolean;
    round: number;
    turnIndex: number;
    activeBeatId?: string | null;
    combatants: Combatant[];
  };
  notes: GameNotes;
  storyBeats: StoryBeat[];
  plannedSessions?: CampaignSession[];
  systemMessages: ToastMessage[];
  combatLog: CombatLogEntry[];
  playerHistory: PlayerHistoryEntry[];
  currentSessionNumber?: number;
  sessionChronicle?: SessionChronicleEntry[];
  sessionRecaps?: SessionRecapRecord[];
  chronicleIntegrations?: ChronicleIntegrationStatus;
  settlements?: Settlement[];
  unlockedJobs?: JobDefinition[];
  customJobs?: JobDefinition[];
  mainQuests?: CampaignQuest[];
  activeMainQuestId?: string | null;
  rollLog: RollLogEntry[];
}

export type SettlementBuildingType = 'wall' | 'forge' | 'alchemy_lab' | 'arcane_study' | 'inn' | 'shrine';
export type SettlementNpcRole = 'blacksmith' | 'alchemist' | 'enchanter' | 'innkeeper' | 'oracle' | 'merchant' | 'villager';
export type SettlementKind = 'camp' | 'city';
export type CityDistrictKind = 'royal_court' | 'artisan_quarter' | 'market_plaza' | 'guild_ward' | 'residential';
export type CityRoyaltyRole = 'monarch' | 'noble' | 'advisor' | 'warlord' | 'guildmaster';
export type CityDisposition = 'allied' | 'friendly' | 'neutral' | 'hostile';
export type CityStandingTier = 'Hostile' | 'Wary' | 'Neutral' | 'Honored' | 'Exalted';
export type CityProsperity = 'Struggling' | 'Stable' | 'Prosperous' | 'Opulent';
export type CityRelationStatus = 'allied' | 'neutral' | 'rival' | 'at_war';

export interface CityDistrict {
  id: string;
  name: string;
  kind: CityDistrictKind;
  description: string;
  unlocked: boolean;
}

export interface RoyaltyPendingTurnIn {
  id: string;
  sourceBeatId: string;
  sourceBeatTitle: string;
  questTitle: string;
  turnInDialogue: string;
  rewards: BeatUnlockReward[];
  claimed: boolean;
  claimedAt?: string;
}

export interface CityRoyalty {
  id: string;
  name: string;
  title: string;
  house?: string;
  role: CityRoyaltyRole;
  disposition: CityDisposition;
  dialogue: string;
  districtId: string;
  iconId?: TokenIconId;
  pendingTurnIns?: RoyaltyPendingTurnIn[];
}

export interface CityDecree {
  id: string;
  title: string;
  effectText: string;
  taxDeltaPct?: number;
  priceDeltaPct?: number;
  issuedAt: string;
}

export interface CityEconomy {
  taxRatePct: number;
  treasuryGold: number;
  standing: number;
  standingTier: CityStandingTier;
  prosperity: CityProsperity;
  activeDecree?: CityDecree | null;
}

export interface CityRelation {
  targetSettlementId: string;
  status: CityRelationStatus;
  note?: string;
}

export type CityFactionStance = 'loyalist' | 'mercantile' | 'militarist' | 'mystic';

export interface CityFaction {
  id: string;
  name: string;
  leaderName: string;
  stance: CityFactionStance;
  influence: number; // 0 to 100
  agenda: string;
}

export interface CityQuest {
  id: string;
  title: string;
  giverName: string;
  giverType: 'royalty' | 'npc' | 'board';
  districtId?: string;
  questType: 'royal_commission' | 'bounty' | 'delivery' | 'diplomacy';
  summary: string;
  targetSettlementId?: string;
  linkedBeatId?: string;
  rewardGold: number;
  rewardXp: number;
  rewardStanding: number;
  status: 'available' | 'accepted' | 'completed' | 'failed';
  acceptedBy?: string[];
  rewardsGranted?: boolean;
  createdAt: string;
}

export interface SettlementBuilding {
  id: string;
  type: SettlementBuildingType;
  districtId?: string;
  level: number;
  targetLevel: number;
  status: 'funding' | 'under_construction' | 'active' | 'upgrading';
  fundedGold: number;
  requiredGold: number;
  fundedManaStones: number;
  requiredManaStones: number;
  beatsCompleted: number;
  beatsRequired: number;
  startedAt?: string;
  completedAt?: string;
}

export interface SettlementResident {
  id: string;
  name: string;
  role: SettlementNpcRole;
  districtId?: string;
  iconId?: TokenIconId;
  dialogue?: string;
  recruitedBy?: string;
  recruitedFloor?: number;
  recruitedAt: string;
  sourceBeatId?: string;
  sourceTokenId?: string;
}

export interface SettlementPlayerToken {
  characterId: string;
  name: string;
  districtId?: string;
  x: number;
  y: number;
  path?: Array<{ x: number; y: number }>;
  movedAt: string;
  isVisitor?: boolean;
  insideBuilding?: SettlementBuildingType | null;
}

export type SettlementTier = 'camp' | 'outpost' | 'village' | 'founding_city';

export interface SettlementBuilderPact {
  id: string;
  allyName: string;
  allyRegion: string;
  goldDiscountPct: number;
  beatReduction: number;
  sourceBeatId?: string;
  grantedAt: string;
}

export type SettlementTrailFxKind = 'blood_drips' | 'corruption_mist' | 'embers' | 'none';

export interface SettlementVisitorQuestOffer {
  title: string;
  summary: string;
  factionTag?: string;
  objectives: string[];
  xpReward: number;
  goldReward: number;
  favorReward: number;
}

export interface SettlementEventVisitor {
  id: string;
  presetId?: string;
  name: string;
  title: string;
  iconId: string;
  x: number;
  y: number;
  trailFx: SettlementTrailFxKind;
  trailTiles: Array<{ x: number; y: number }>;
  woundedAura?: boolean;
  dialogue: string[];
  factionTag?: string;
  questOffer?: SettlementVisitorQuestOffer;
  votes: Record<string, 'accept' | 'decline'>;
  questAccepted: boolean;
  spawnedQuestId?: string;
  createdAt: string;
}

export interface SettlementCutscene {
  id: string;
  presetId?: string;
  title: string;
  subtitle: string;
  visitorId: string;
  status: 'staged' | 'playing' | 'completed';
  path: Array<{ x: number; y: number }>;
  stepMs: number;
  startedAt?: string;
}

export interface Settlement {
  id: string;
  name: string;
  ownerPartyName: string;
  allowVisitors: boolean;
  shrineUnlocked: boolean;
  dedicatedDeityId?: string | null;
  dedicatedDeityName?: string | null;
  kind?: SettlementKind;
  floor?: number;
  biome?: string;
  cultureTag?: string;
  summary?: string;
  districts?: CityDistrict[];
  royalties?: CityRoyalty[];
  economy?: CityEconomy;
  relations?: CityRelation[];
  factions?: CityFaction[];
  quests?: CityQuest[];
  buildings: SettlementBuilding[];
  residents: SettlementResident[];
  merchantStock?: MerchantShopItem[];
  builderPacts?: SettlementBuilderPact[];
  settlementTier?: SettlementTier;
  founderNames?: string[];
  isSpawnCity?: boolean;
  playerPositions?: Record<string, SettlementPlayerToken>;
  restedCharacterIdsByBeat?: Record<string, string[]>;
  eventVisitors?: SettlementEventVisitor[];
  activeCutscene?: SettlementCutscene | null;
  createdAt: string;
}

export type ChronicleCategory =
  | 'session'
  | 'story'
  | 'prompt'
  | 'combat'
  | 'spell'
  | 'reaction'
  | 'loot'
  | 'gear'
  | 'dice'
  | 'town'
  | 'npc'
  | 'level_up'
  | 'passive'
  | 'death'
  | 'dm_note';

export interface SessionChronicleEntry {
  id: string;
  sessionNumber: number;
  timestamp: string;
  floor: number;
  beatId?: string;
  beatTitle?: string;
  category: ChronicleCategory;
  actor?: string;
  target?: string;
  summary: string;
  details?: string;
}

export interface SessionRecapRecord {
  sessionNumber: number;
  title: string;
  startedAt: string;
  endedAt?: string;
  directorNotes?: string;
  generatedNarrative?: string;
  modelUsed?: string;
  generatedAt?: string;
  exportedAt?: string;
  exportedDocUrl?: string;
}

export interface ChronicleIntegrationStatus {
  geminiConfigured: boolean;
  webhookConfigured: boolean;
  defaultModel: string;
  targetDocUrl: string;
  targetFolderUrl: string;
}

export interface FilteredGameState {
  version: number;
  schemaVersion?: number;
  session: SessionState;
  mechanics: MechanicsConfig;
  passiveGacha: {
    odds: Record<PassiveTier, number>;
    pool: PassiveSkill[];
  };
  grimoire: Spell[];
  deities: Deity[];
  characters: Record<string, Character>;
  playerAccounts: Record<string, SanitizedPlayerAccount>;
  dmAccount: {
    email: string;
    username: string;
    activated: boolean;
  };
  monsters: Monster[];
  pendingReactions: PendingReaction[];
  lastResolvedClash?: PendingReaction | null;
  recentMonsterDefeats?: MonsterDefeatSummary[];
  recentArenaFx?: ArenaFxEvent[];
  bestiary: BestiaryEntry[];
  petCatalog?: PetTemplate[];
  familiarCatalog?: FamiliarTemplate[];
  npcRoster?: NpcEntry[];
  treasureCatalog?: TreasureEntry[];
  chestCatalog?: Record<ChestTier, ChestTierConfig>;
  map: TowerMapState;
  combat: GameState['combat'];
  notes: GameNotes;
  storyBeats: StoryBeat[];
  plannedSessions?: CampaignSession[];
  systemMessages: ToastMessage[];
  combatLog: CombatLogEntry[];
  playerHistory: PlayerHistoryEntry[];
  currentSessionNumber?: number;
  sessionChronicle?: SessionChronicleEntry[];
  sessionRecaps?: SessionRecapRecord[];
  chronicleIntegrations?: ChronicleIntegrationStatus;
  settlements?: Settlement[];
  unlockedJobs?: JobDefinition[];
  customJobs?: JobDefinition[];
  mainQuests?: CampaignQuest[];
  activeMainQuestId?: string | null;
  rollLog: RollLogEntry[];
}

export interface SessionIdentity {
  role: UserRole;
  email: string;
  username: string;
  characterId: string | null;
  name?: string;
}

export interface StarterWeaponDef {
  id: string;
  name: string;
  damageDice: string;
  damageType: string;
  attackBonus: number;
  rangeSpaces: number;
  body: { name: string; acBonus: number; drBonus: number };
  offHand?: { name: string; acBonus: number; drBonus: number };
  boots?: { name: string; acBonus: number; drBonus: number };
  head?: { name: string; acBonus: number; drBonus: number };
}
