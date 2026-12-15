import test from 'node:test';
import assert from 'node:assert/strict';
import { getInitialState } from '../server/src/store/initialState';
import { migrateGameState } from '../server/src/store/jsonStore';
import { filterStateForRole } from '../server/src/store/filterState';
import { resolveJobDefinition, type Character } from '../shared';

function makeChar(id: string, name: string): Character {
  return {
    id,
    name,
    className: 'Novice',
    level: 1,
    xp: 0,
    xpToNext: 100,
    currentFloor: 1,
    hp: 20,
    maxHp: 20,
    mp: 15,
    maxMp: 15,
    ac: 10,
    dr: 0,
    gold: 50,
    manaStones: 0,
    unspentStatPoints: 0,
    stats: { STR: 10, AGI: 10, VIT: 10, INT: 10, PER: 10, LUCK: 10 },
    skills: [],
    spells: [],
    passives: [],
    inventory: [],
    equipment: {},
  } as unknown as Character;
}

test('Task 2 Migration: hydrates legacy awakenedJobId into jobState without double-applying stats', () => {
  const base = getInitialState();
  const ch = makeChar('char-1', 'Aria');
  ch.stats.STR = 11;
  ch.stats.VIT = 11;
  ch.awakenedJobId = 'warrior';
  ch.appliedJobBonuses = { STR: 1, VIT: 1 };
  ch.skills = [{ id: 'job-warrior-cleave', name: 'Power Cleave', mpCost: 2, diceFormula: '1d8+2' }];
  base.characters['char-1'] = ch;
  delete (base as { customJobs?: unknown }).customJobs;

  const migrated = migrateGameState(JSON.parse(JSON.stringify(base)));
  assert.ok(Array.isArray(migrated.customJobs));
  const mch = migrated.characters['char-1'];
  assert.ok(mch.jobState, 'Expected migrated character to have jobState');
  assert.equal(mch.jobState.activeRootJobId, 'warrior');
  assert.equal(mch.jobState.lines.warrior.currentJobId, 'warrior');
  assert.equal(mch.jobState.lines.warrior.jobLevel, 1);
  assert.deepEqual(mch.jobState.lines.warrior.earnedStatBonuses, { STR: 1, VIT: 1 });
  assert.equal(mch.jobState.skillMastery['job-warrior-cleave']?.rank, 1);
  assert.equal(mch.stats.STR, 11, 'Migration must not double-apply STR');
  assert.equal(mch.stats.VIT, 11, 'Migration must not double-apply VIT');
});

test('Task 2 Filter: exposes customJobs to DM and isolates exclusive/locked custom jobs for players', () => {
  const state = getInitialState();
  state.characters['char-1'] = makeChar('char-1', 'Aria');
  state.characters['char-2'] = makeChar('char-2', 'Bram');
  const publicCustom = {
    ...resolveJobDefinition('Shadow Knight'),
    id: 'shadow-knight',
    isCustom: true,
    unlocked: true,
    exclusiveToCharacterId: null,
  };
  const exclusiveP1 = {
    ...resolveJobDefinition('Soul Reaper'),
    id: 'soul-reaper',
    isCustom: true,
    unlocked: true,
    exclusiveToCharacterId: 'char-1',
  };
  const lockedCustom = {
    ...resolveJobDefinition('Hidden Monarch'),
    id: 'hidden-monarch',
    isCustom: true,
    unlocked: false,
    exclusiveToCharacterId: null,
  };
  state.customJobs = [publicCustom, exclusiveP1, lockedCustom];

  const dmView = filterStateForRole(state, 'dm', null);
  assert.equal(dmView.customJobs?.length, 3);

  const p1View = filterStateForRole(state, 'player', 'char-1');
  assert.deepEqual(
    (p1View.customJobs || []).map((j) => j.id).sort(),
    ['shadow-knight', 'soul-reaper'],
  );

  const p2View = filterStateForRole(state, 'player', 'char-2');
  assert.deepEqual(
    (p2View.customJobs || []).map((j) => j.id),
    ['shadow-knight'],
  );
});
