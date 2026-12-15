import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePassiveModifiers,
  findJobById,
  type Character,
} from '../shared';
import {
  advanceCharacterJob,
  awakenStarterJob,
  evaluateBreakthroughStatus,
  grantCharacterJobXp,
  recordCombatJobProgress,
  swapCharacterJobLine,
} from '../server/src/services/jobEngine';
import { craftCustomJobWithAi } from '../server/src/services/jobCrafter';

function makeChar(id = 'char-1'): Character {
  return {
    id,
    name: 'Kael',
    className: 'Novice',
    level: 5,
    xp: 0,
    xpToNext: 200,
    currentFloor: 2,
    hp: 30,
    maxHp: 30,
    mp: 20,
    maxMp: 20,
    ac: 10,
    dr: 0,
    currency: { gold: 1000, manaStones: 20 },
    unspentStatPoints: 0,
    stats: { STR: 10, AGI: 10, VIT: 10, INT: 10, PER: 10, LUCK: 10 },
    skills: [],
    spells: [],
    passives: [],
    inventory: [],
    equipment: {},
  } as unknown as Character;
}

test('Task 3 JobEngine: awakens starter, scales job levels, unlocks job passives into computePassiveModifiers', () => {
  const ch = makeChar();
  const warrior = findJobById('warrior')!;
  awakenStarterJob(ch, warrior);

  assert.equal(ch.awakenedJobId, 'warrior');
  assert.equal(ch.stats.STR, 11);
  assert.equal(ch.stats.VIT, 11);
  assert.equal(ch.jobState?.skillMastery['job-warrior-cleave']?.rank, 1);

  const res = grantCharacterJobXp(ch, 5000);
  assert.equal(ch.jobState?.lines.warrior.jobLevel, 10);
  assert.ok(res.unlockedPassives.length >= 2, 'Expected Lv 5 and Lv 10 job passives');
  const jobPassives = ch.passives.filter((p) => p.source === 'job');
  assert.equal(jobPassives.length, 2);
  const mods = computePassiveModifiers(ch);
  assert.ok(mods.bonusHp >= 10, `Expected >=10 bonusHp from Warrior passives, got ${mods.bonusHp}`);
  assert.ok(mods.bonusDr >= 2, `Expected >=2 bonusDr from Warrior passives, got ${mods.bonusDr}`);
  assert.ok(mods.bonusMeleeDamage >= 3, `Expected >=3 bonusMeleeDamage, got ${mods.bonusMeleeDamage}`);
});

test('Task 3 JobEngine: enforces current-tier Mastery gate (Tier 1 Rank 9 cannot unlock Tier 3) and Keep-on-Reset', () => {
  const ch = makeChar();
  awakenStarterJob(ch, findJobById('warrior')!);
  grantCharacterJobXp(ch, 5000); // Cap Lv 10

  // Blocked before Mastery Rank 3
  let status = evaluateBreakthroughStatus(ch);
  assert.equal(status.levelMet, true);
  assert.equal(status.masteryMet, false);
  const spellblade = findJobById('spellblade')!;
  let adv = advanceCharacterJob(ch, spellblade, {});
  assert.equal(adv.ok, false);

  // Raise Tier 1 Power Cleave to Rank 3 via combat uses
  for (let i = 0; i < 8; i++) {
    recordCombatJobProgress(ch, { abilityId: 'job-warrior-cleave', isJobAbility: true, floor: 1, inCombat: true });
  }
  status = evaluateBreakthroughStatus(ch);
  assert.equal(status.masteryMet, true);

  // Advance Warrior Lv 10 -> Spellblade Lv 1 (Keep-on-Reset)
  const strBeforeAdv = ch.stats.STR;
  const goldBeforeAdv = ch.currency.gold;
  adv = advanceCharacterJob(ch, spellblade, {});
  assert.equal(adv.ok, true);
  assert.equal(ch.jobState?.lines.warrior.currentJobId, 'spellblade');
  assert.equal(ch.jobState?.lines.warrior.jobLevel, 1);
  assert.equal(ch.stats.STR, strBeforeAdv + 2, 'Keep-on-Reset keeps prior STR and adds Spellblade +2 STR');
  assert.equal(ch.currency.gold, goldBeforeAdv - 150);
  assert.ok(ch.passives.some((p) => p.id === 'job-passive-warrior-lv10'), 'Keeps prior tier job passives');

  // Cap Spellblade to Lv 20 and boost Tier 1 Cleave to Rank 9 — Tier 2 mastery MUST still be unmet!
  grantCharacterJobXp(ch, 20000);
  assert.equal(ch.jobState?.lines.warrior.jobLevel, 20);
  ch.jobState!.skillMastery['job-warrior-cleave'] = { uses: 200, rank: 9, xp: 0, xpToNext: 40 };
  const t2Status = evaluateBreakthroughStatus(ch);
  assert.equal(t2Status.levelMet, true);
  assert.equal(t2Status.masteryMet, false, 'Tier 1 Rank 9 must NOT satisfy Tier 2 mastery gate');
  const runelord = findJobById('runelord')!;
  const blockedT3 = advanceCharacterJob(ch, runelord, {});
  assert.equal(blockedT3.ok, false);

  // Raise Tier 2 Spellblade ability to Rank 5 -> now eligible
  ch.jobState!.skillMastery['job-spellblade-slash'] = { uses: 30, rank: 5, xp: 0, xpToNext: 14 };
  assert.equal(evaluateBreakthroughStatus(ch).masteryMet, true);
});

test('Task 3 JobEngine: DM Job Change swaps stats/abilities/passives cleanly and restores on return', () => {
  const ch = makeChar();
  awakenStarterJob(ch, findJobById('warrior')!);
  grantCharacterJobXp(ch, 5000); // Warrior Lv 10 with 2 passives
  const warriorStr = ch.stats.STR;
  const warriorPassives = ch.passives.filter((p) => p.source === 'job').length;
  assert.equal(warriorPassives, 2);

  // Swap to Mage
  swapCharacterJobLine(ch, findJobById('mage')!);
  assert.equal(ch.awakenedJobId, 'mage');
  assert.equal(ch.stats.STR, 10, 'Old Warrior STR bonuses cleanly removed');
  assert.equal(ch.stats.INT, 12, 'New Mage +2 INT applied');
  assert.equal(ch.passives.filter((p) => p.source === 'job').length, 0, 'Old Warrior job passives removed');

  // Swap back to Warrior -> restored cleanly with exact stat parity
  swapCharacterJobLine(ch, findJobById('warrior')!);
  assert.equal(ch.awakenedJobId, 'warrior');
  assert.equal(ch.stats.STR, warriorStr, 'Warrior STR restored with exact parity');
  assert.equal(ch.stats.INT, 10, 'Mage INT cleanly removed');
  assert.equal(ch.passives.filter((p) => p.source === 'job').length, 2, 'Warrior job passives restored');
});

test('Task 3 JobCrafter: local fallback crafts valid JobDefinition with active ability and 2 mechanical passives', async () => {
  const res = await craftCustomJobWithAi({
    concept: 'Shadow Necromancer who commands bone archers',
    tier: 2,
    parentJobIds: ['mage'],
    mode: 'local',
  });
  assert.equal(res.usedFallback, true);
  assert.equal(res.job.tier, 2);
  assert.equal(res.job.maxJobLevel, 20);
  assert.ok(res.job.starterSkill || res.job.starterSpell, 'Expected active ability');
  const passives = (res.job.milestones || []).filter((m) => Boolean(m.passive));
  assert.equal(passives.length, 2, 'Expected 2 mechanical job passives');
});
