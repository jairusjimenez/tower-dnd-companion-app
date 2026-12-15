import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildApp } from '../server/src/app';
import { findJobById, getChildJobs, type Character } from '../shared';
import {
  awakenStarterJob,
  grantCharacterJobXp,
  swapCharacterJobLine,
} from '../server/src/services/jobEngine';
import { buildLocalCustomJobDraft } from '../server/src/services/jobCrafter';

function makeChar(id = 'char-1'): Character {
  return {
    id,
    name: 'Vael',
    className: 'Novice',
    level: 5,
    xp: 0,
    xpToNext: 200,
    currentFloor: 1,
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

test('Review Fix C1: Job VIT/INT growth and job passives bonusHp/bonusMp update maxHp/maxMp and reverse cleanly on swap', () => {
  const ch = makeChar();
  awakenStarterJob(ch, findJobById('warrior')!);
  // Warrior entry gives +1 VIT -> +2 maxHp
  assert.equal(ch.maxHp, 32, 'Awakening Warrior (+1 VIT) must add +2 maxHp');

  grantCharacterJobXp(ch, 5000); // Warrior Lv 10: +4 VIT (+8 maxHp) + Iron Vanguard (+4 HP) + Battle-Hardened Edge (+6 HP) = +18 more -> 50
  assert.equal(ch.maxHp, 50, `Expected maxHp 50 (30 base + 10 VIT + 10 job passives), got ${ch.maxHp}`);

  // Swap to Mage (+2 INT -> +2 maxMp, Warrior HP bonuses reversed back to 30)
  swapCharacterJobLine(ch, findJobById('mage')!);
  assert.equal(ch.maxHp, 30, 'Swapping off Warrior must reverse all Warrior VIT & passive maxHp');
  assert.equal(ch.maxMp, 22, 'Swapping to Mage (+2 INT) must add +2 maxMp');

  // Swap back to Warrior -> exact parity restored
  swapCharacterJobLine(ch, findJobById('warrior')!);
  assert.equal(ch.maxHp, 50, 'Swapping back to Warrior must restore maxHp 50');
  assert.equal(ch.maxMp, 20, 'Swapping off Mage must reverse Mage maxMp');
});

test('Review Fix C2: Deleting a custom job still allows swapCharacterJobLine to strip old stats/abilities/passives cleanly', () => {
  const ch = makeChar();
  const customStarter = {
    ...findJobById('warrior')!,
    id: 'custom-blood-blade',
    name: 'Blood Blade',
    isCustom: true,
    unlocked: true,
  };
  awakenStarterJob(ch, customStarter, [customStarter]);
  grantCharacterJobXp(ch, 5000, [customStarter]);
  assert.ok(ch.stats.STR > 10);
  assert.equal(ch.passives.filter((p) => p.source === 'job').length, 2);

  // Now customJobs is [] (deleted) — swapping to Mage MUST still strip all old bonuses & job passives!
  swapCharacterJobLine(ch, findJobById('mage')!, []);
  assert.equal(ch.stats.STR, 10, 'Deleted custom job STR must still be stripped');
  assert.equal(ch.passives.filter((p) => p.source === 'job').length, 0, 'Deleted custom job passives must still be stripped');
  assert.equal(ch.awakenedJobId, 'mage');
});

test('Review Fix C3: Same-root swap (Spellblade -> Warrior) switches to targetJob, and RBAC blocks unapproved open/locked jobs', async () => {
  const ch = makeChar();
  awakenStarterJob(ch, findJobById('warrior')!);
  swapCharacterJobLine(ch, findJobById('spellblade')!);
  assert.equal(ch.awakenedJobId, 'spellblade');
  // Explicit swap back to Warrior (same root 'warrior') must switch to 'warrior', not stay on 'spellblade'
  swapCharacterJobLine(ch, findJobById('warrior')!);
  assert.equal(ch.awakenedJobId, 'warrior', 'Same-root swap to Warrior must activate Warrior, not restore Spellblade');

  // HTTP RBAC checks: open offer cannot pick Tier 2, restricted offer cannot be bypassed via awaken_starter, offer is consumed
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-vtt-fix-c3-'));
  const { app } = await buildApp({
    port: 0,
    host: '127.0.0.1',
    dataDir: tempDir,
    stateFile: path.join(tempDir, 'state.json'),
    backupDir: path.join(tempDir, 'backups'),
    dmPasscode: 'dm123',
    sessionSecret: 'fix-c3-secret-32chars-minimum-key!',
    isProduction: false,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  const post = async (cookie: string, p: string, body: unknown) => {
    const res = await fetch(`${baseUrl}${p}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: res.status, data: await res.json().catch(() => ({})), cookie: setCookie };
  };

  try {
    const dmLogin = await post('', '/api/auth/login', { identifier: 'admin', password: 'dm123' });
    const dmCookie = dmLogin.cookie;
    await post(dmCookie, '/api/action', { type: 'dm_manage_invites', payload: { subAction: 'add', email: 'c3@t.gg', characterId: '__new__', characterName: 'Nyx', race: 'Elf', className: 'Novice' } });
    const pLogin = await post('', '/api/auth/activate', { email: 'c3@t.gg', username: 'nyx', password: 'password123' });
    const pCookie = pLogin.cookie;
    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie: pCookie } });
    const pId = ((await meRes.json()) as any).session.characterId as string;

    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'unlock_job', jobId: 'warrior' } });
    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'unlock_job', jobId: 'mage' } });
    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'unlock_job', jobId: 'archer' } });
    await post(pCookie, '/api/action', { type: 'job_action', payload: { subAction: 'awaken_starter', jobId: 'warrior' } });

    // Open offer cannot pick Tier 2 Spellblade
    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'offer_job_change', characterId: pId, targetJobId: null } });
    const badTier2 = await post(pCookie, '/api/action', { type: 'job_action', payload: { subAction: 'respond_job_change', accept: true, targetJobId: 'spellblade' } });
    assert.equal(badTier2.status, 403, 'Open Job Change offer must reject Tier 2 job');

    // Restricted offer to Mage cannot be bypassed via awaken_starter to Archer, and accepting consumes the offer
    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'offer_job_change', characterId: pId, targetJobId: 'mage' } });
    const bypass = await post(pCookie, '/api/action', { type: 'job_action', payload: { subAction: 'awaken_starter', jobId: 'archer' } });
    assert.equal(bypass.status, 403, 'awaken_starter must enforce offer.targetJobId');
    const acceptMage = await post(pCookie, '/api/action', { type: 'job_action', payload: { subAction: 'awaken_starter', jobId: 'mage' } });
    assert.equal(acceptMage.status, 200);
    // Offer must now be consumed -> second awaken_starter must fail 403
    const repeat = await post(pCookie, '/api/action', { type: 'job_action', payload: { subAction: 'awaken_starter', jobId: 'warrior' } });
    assert.equal(repeat.status, 403, 'awaken_starter must consume pendingJobChangeOffer');
  } finally {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Review Fix I1: Non-warrior hybrids (Arcane Archer, Mystic Sage) get archetype-matched passives, not Warrior melee passives', () => {
  const mysticSage = findJobById('mystic-sage')!;
  const sagePassives = (mysticSage.milestones || []).filter((m) => Boolean(m.passive)).map((m) => m.passive!);
  assert.ok(sagePassives.length === 2);
  assert.equal(sagePassives[0].effects?.bonusMeleeDamage, undefined, 'Mystic Sage (Mage+Healer) must NOT get Warrior bonusMeleeDamage');
  assert.ok((sagePassives[0].effects?.bonusSpellPower || 0) > 0, 'Mystic Sage must get bonusSpellPower');
  assert.ok(getChildJobs('ranger').length > 0, 'Legacy ranger still has Tier 2+ children');
});

test('QA Fix P0.1: Job Change revokes Stat-Awakening skills and maxMp/maxHp bonuses when stats drop below threshold', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vtt-qa-p0-'));
  const { app } = await buildApp({ dataDir: tempDir, dmPasscode: 'dm123' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  const post = async (cookie: string, url: string, body: unknown) => {
    const res = await fetch(`${baseUrl}${url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
    return { status: res.status, data: await res.json().catch(() => ({})), cookie: setCookie };
  };

  try {
    const dmLogin = await post('', '/api/auth/login', { identifier: 'admin', password: 'dm123' });
    const dmCookie = dmLogin.cookie;
    await post(dmCookie, '/api/action', {
      type: 'dm_manage_invites',
      payload: { subAction: 'add', email: 'p3@t.gg', characterId: '__new__', characterName: 'Lyra', race: 'Elf', className: 'Novice' },
    });
    const pLogin = await post('', '/api/auth/activate', { email: 'p3@t.gg', username: 'lyra', password: 'password123' });
    const pCookie = pLogin.cookie;
    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie: pCookie } });
    const pId = ((await meRes.json()) as any).session.characterId as string;

    const getChar = async () => {
      const sRes = await fetch(`${baseUrl}/api/state`, { headers: { cookie: pCookie } });
      const s = (await sRes.json()) as any;
      return s.characters[pId] as Character;
    };

    const baseChar = await getChar();
    const baseMaxMp = baseChar.maxMp;
    const baseInt = baseChar.stats.INT;

    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'unlock_job', jobId: 'mage' } });
    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'unlock_job', jobId: 'healer' } });
    await post(pCookie, '/api/action', { type: 'job_action', payload: { subAction: 'awaken_starter', jobId: 'mage' } });
    await post(dmCookie, '/api/action', { type: 'job_action', payload: { subAction: 'grant_job_xp', characterId: pId, amount: 5000 } });

    const mageChar = await getChar();
    assert.ok(mageChar.stats.INT >= 20, `Expected Mage Lv 10 INT >= 20, got ${mageChar.stats.INT}`);
    assert.ok((mageChar.awakenings || []).includes('ms-int-20'), 'Mage Lv 10 should unlock ms-int-20 awakening');
    assert.ok(
      (mageChar.skills || []).some((s) => s.id === 'awk-ms-int-20'),
      'Mage Lv 10 should have Archmage Resonance skill',
    );

    // DM offers Healer swap -> P3 accepts
    await post(dmCookie, '/api/action', {
      type: 'job_action',
      payload: { subAction: 'offer_job_change', characterId: pId, targetJobId: 'healer' },
    });
    const swapRes = await post(pCookie, '/api/action', {
      type: 'job_action',
      payload: { subAction: 'respond_job_change', accept: true, targetJobId: 'healer' },
    });
    assert.equal(swapRes.status, 200);

    const healerChar = await getChar();
    const healerDef = findJobById('healer')!;
    const expectedHealerInt = baseInt + Number(healerDef.statBonuses?.INT || 0);
    const expectedHealerMaxMp = baseMaxMp + Number(healerDef.statBonuses?.INT || 0);
    assert.equal(healerChar.stats.INT, expectedHealerInt, 'INT must revert to base + Healer bonus');
    assert.ok(!(healerChar.awakenings || []).includes('ms-int-20'), 'ms-int-20 awakening must be revoked when INT drops below 20');
    assert.ok(
      !(healerChar.skills || []).some((s) => s.id === 'awk-ms-int-20'),
      'Archmage Resonance skill must be revoked when INT drops below 20',
    );
    assert.equal(
      healerChar.maxMp,
      expectedHealerMaxMp,
      `Expected Healer Lv 1 maxMp ${expectedHealerMaxMp} (no +15 phantom MP), got ${healerChar.maxMp}`,
    );
    assert.ok(healerChar.mp <= healerChar.maxMp, 'mp must be clamped to maxMp');
  } finally {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('QA Fix P2.3: Local custom job crafter avoids tautological description and respects parent archetype', () => {
  const ronin = buildLocalCustomJobDraft({
    concept: 'Shadow Katana Ronin',
    tier: 2,
    parentJobIds: ['warrior'],
  });
  assert.notEqual(
    ronin.description.trim().toLowerCase(),
    'shadow katana ronin: shadow katana ronin',
    'Description must not repeat the job name tautologically',
  );
  assert.ok(
    Number(ronin.statBonuses?.STR || 0) > 0,
    `Expected STR bonus for Warrior-parent Shadow Katana Ronin, got ${JSON.stringify(ronin.statBonuses)}`,
  );
  assert.ok(
    Number(ronin.perLevelStatGrowth?.STR || 0) > 0,
    `Expected STR per-level growth for Warrior-parent Shadow Katana Ronin, got ${JSON.stringify(ronin.perLevelStatGrowth)}`,
  );
});
