import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_JOB_CATALOG,
  STARTER_JOB_CATALOG,
  computeJobLevelStatDelta,
  findJobById,
  findRootJobId,
  getChildJobs,
  getFullJobCatalog,
  getMasteryMultiplier,
  getMasteryUsesRequired,
  jobXpToNextForLevel,
  resolveJobDefinition,
} from '../shared';

test('v1.5 Job Catalog: exposes 4 core starters including Archer with 2 job passives each', () => {
  const ids = STARTER_JOB_CATALOG.map((j) => j.id);
  for (const id of ['warrior', 'healer', 'mage', 'archer']) {
    assert.ok(ids.includes(id), `Expected starter ${id} in STARTER_JOB_CATALOG`);
    const job = findJobById(id);
    assert.ok(job, `Expected findJobById(${id}) to exist`);
    assert.equal(job.tier, 1);
    assert.equal(job.maxJobLevel, 10);
    const passives = (job.milestones || []).filter((m) => Boolean(m.passive));
    assert.ok(passives.length >= 2, `Expected >=2 passives on ${id}`);
    const levels = passives.map((p) => p.jobLevel);
    assert.ok(levels.includes(5) && levels.includes(10), `Expected passives at Lv 5 & 10 on ${id}`);
  }
});

test('v1.5 Job Catalog: wires 8 pure branches and 6 hybrids across tiers 2-5 with valid parent chains', () => {
  const warriorChildren = getChildJobs('warrior').map((j) => j.id);
  for (const id of ['berserker', 'guardian', 'spellblade', 'war-cleric', 'blade-dancer']) {
    assert.ok(warriorChildren.includes(id), `Expected ${id} as child of warrior`);
  }
  const archerChildren = getChildJobs('archer').map((j) => j.id);
  for (const id of ['marksman', 'windstrider', 'blade-dancer', 'arcane-archer', 'field-warden']) {
    assert.ok(archerChildren.includes(id), `Expected ${id} as child of archer`);
  }
  assert.equal(findRootJobId('sovereign-of-runes'), 'warrior');
  for (const job of BUILT_IN_JOB_CATALOG) {
    if (job.tier > 1) {
      assert.ok((job.parentJobIds || []).length >= 1, `Expected parentJobIds on ${job.id}`);
      for (const pid of job.parentJobIds || []) {
        assert.ok(findJobById(pid), `Expected parent ${pid} of ${job.id} to exist`);
      }
    }
    assert.equal(job.maxJobLevel, job.tier * 10);
  }
});

test('v1.5 Job Math: computes exact mastery multipliers, uses, XP curve, and deterministic stat deltas', () => {
  assert.equal(getMasteryMultiplier(1), 0.8);
  assert.equal(getMasteryMultiplier(5), 1.12);
  assert.equal(getMasteryMultiplier(10), 1.5);
  assert.equal(getMasteryUsesRequired(1), 3);
  assert.equal(getMasteryUsesRequired(9), 40);
  assert.ok(jobXpToNextForLevel(2, 1) > jobXpToNextForLevel(1, 1));
  const delta = computeJobLevelStatDelta({ STR: 0.6, VIT: 0.4 }, 1, 10);
  assert.deepEqual(delta, { STR: 6, VIT: 4 });
});

test('v1.5 Job Catalog: merges custom jobs and resolves archer alias', () => {
  const custom = {
    ...resolveJobDefinition('Shadow Necromancer'),
    id: 'shadow-necromancer',
    tier: 2 as const,
    maxJobLevel: 20,
    parentJobIds: ['mage'],
    isCustom: true,
  };
  const merged = getFullJobCatalog([custom]);
  assert.ok(merged.some((j) => j.id === 'shadow-necromancer'));
  assert.ok(getChildJobs('mage', [custom]).some((j) => j.id === 'shadow-necromancer'));
  assert.equal(resolveJobDefinition('archer').id, 'archer');
});
