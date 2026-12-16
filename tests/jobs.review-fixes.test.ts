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

test('Release Audit P0.2 & P0.4: fresh campaign is not combat-locked and tracked job ability returns damageRoll.masteryMult', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-p0-audit-'));
  const { app } = await buildApp({ dataDir: tempDir, dmPasscode: 'dm123' });
  await app.ready();

  try {
    const loginDm = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'admin', password: 'dm123' },
    });
    const dmCookie = loginDm.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    // P0.2: Fresh initial state must NOT lock Lv 1 player stats/gear
    const initialRes = await app.inject({ method: 'GET', url: '/api/state', headers: { cookie: dmCookie } });
    const initialState = initialRes.json() as GameState;
    assert.equal(initialState.storyBeats[0]?.presented, false, 'beat-1 must start unpresented so Lv 1 players can build characters');

    // Invite player and awaken Archer
    const inv = await app.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: dmCookie },
      payload: {
        type: 'dm_manage_invites',
        payload: { subAction: 'add', email: 'p0@test.gg', characterId: '__new__', characterName: 'P0 Archer', race: 'Elf', className: 'Ranger' },
      },
    });
    assert.equal(inv.statusCode, 200);
    const pLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'p0@test.gg', password: 'password123' },
    });
    const pCookie = pLogin.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const pId = pLogin.json().session.characterId as string;

    const unlockRes = await app.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: dmCookie },
      payload: { type: 'job_action', payload: { subAction: 'unlock_job', jobId: 'archer' } },
    });
    assert.equal(unlockRes.statusCode, 200);
    const awakenRes = await app.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: pCookie },
      payload: { type: 'job_action', payload: { subAction: 'awaken_starter', characterId: pId, jobId: 'archer' } },
    });
    assert.equal(awakenRes.statusCode, 200);

    // Present beat-2 (auto-spawns Goblin Gatekeeper) and fire Piercing Shot (attackRoll: false for deterministic hit)
    await app.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: dmCookie },
      payload: { type: 'story_action', payload: { subAction: 'present_beat', beatId: 'beat-2' } },
    });
    const afterPresent = (await app.inject({ method: 'GET', url: '/api/state', headers: { cookie: dmCookie } })).json() as GameState;
    const monId = afterPresent.monsters.find((m) => m.name === 'Goblin Gatekeeper')?.id as string;
    assert.ok(monId, 'Expected Goblin Gatekeeper to spawn when beat-2 is presented');

    const dmgRes = await app.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: dmCookie },
      payload: {
        type: 'inflict_damage',
        payload: {
          monsterId: monId,
          attackerId: pId,
          beatId: 'beat-2',
          diceFormula: '1d8+2',
          damageType: 'Piercing',
          isSkill: true,
          skillId: 'job-archer-shot',
          attackRoll: false,
        },
      },
    });
    assert.equal(dmgRes.statusCode, 200);
    const dmgBody = dmgRes.json();
    assert.equal(
      dmgBody.damageRoll?.masteryMult,
      0.8,
      `Expected Rank 1 Mastery multiplier 0.8 on damageRoll, got ${JSON.stringify(dmgBody.damageRoll)}`,
    );

    // Release Audit P1: explicit floor 2 spawn preserves floor=2, and missed combat skill still deducts MP
    const choir = buildLocalCustomJobDraft({
      concept: 'Starlight Choir Blade who heals allies with radiant slash waves',
      tier: 1,
    });
    assert.ok(
      !choir.description.startsWith(`${choir.name}: ${choir.name}`),
      `Local draft must not duplicate job name prefix, got: ${choir.description}`,
    );

    const highAcMon = await app.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: dmCookie },
      payload: { type: 'spawn_monster', payload: { name: 'Aegis Golem', floor: 2, maxHp: 40, ac: 99, dr: 0 } },
    });
    assert.equal(highAcMon.statusCode, 200);
    assert.equal(highAcMon.json().monster?.floor, 2, 'Explicit floor 2 spawn must keep floor=2');
    const golemId = highAcMon.json().monster.id as string;
    const mpBeforeMiss = ((await app.inject({ method: 'GET', url: '/api/state', headers: { cookie: pCookie } })).json() as GameState).characters[pId].mp;
    const missRes = await app.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: dmCookie },
      payload: {
        type: 'inflict_damage',
        payload: {
          monsterId: golemId,
          attackerId: pId,
          beatId: 'beat-2',
          diceFormula: '1d8+2',
          damageType: 'Piercing',
          isSkill: true,
          skillId: 'job-archer-shot',
          attackRoll: true,
        },
      },
    });
    assert.equal(missRes.statusCode, 200);
    const mpAfterMiss = ((await app.inject({ method: 'GET', url: '/api/state', headers: { cookie: pCookie } })).json() as GameState).characters[pId].mp;
    assert.ok(mpAfterMiss < mpBeforeMiss, `Combat skill cast must deduct MP even on miss (${mpBeforeMiss} -> ${mpAfterMiss})`);
  } finally {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('DM Full Campaign Backup Export & Import: preserves accounts, password hashes, stats, and uploaded portraits across servers', async () => {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-backup-src-'));
  const dstDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-backup-dst-'));
  const { app: srcApp } = await buildApp({ dataDir: srcDir, dmPasscode: 'dm123' });
  const { app: dstApp } = await buildApp({ dataDir: dstDir, dmPasscode: 'dm123' });
  await srcApp.ready();
  await dstApp.ready();

  try {
    const srcDmLogin = await srcApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'admin', password: 'dm123' },
    });
    const srcDmCookie = srcDmLogin.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    // Create & activate player account on source server
    const inv = await srcApp.inject({
      method: 'POST',
      url: '/api/action',
      headers: { cookie: srcDmCookie },
      payload: {
        type: 'dm_manage_invites',
        payload: { subAction: 'add', email: 'hero@tower.gg', characterId: '__new__', characterName: 'Kaelen', race: 'Human', className: 'Adventurer' },
      },
    });
    assert.equal(inv.statusCode, 200);
    const act = await srcApp.inject({
      method: 'POST',
      url: '/api/auth/activate',
      payload: { email: 'hero@tower.gg', username: 'kaelen', password: 'secret-password-99' },
    });
    assert.equal(act.statusCode, 200);
    const playerCookie = act.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    // Drop a synthetic portrait into source uploads/
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03]);
    const uploadName = 'a1b2c3d4e5f6a7b8c9d0.png';
    fs.mkdirSync(path.join(srcDir, 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'uploads', uploadName), fakePng);

    // RBAC: player cannot export or import backups
    const pExport = await srcApp.inject({ method: 'GET', url: '/api/admin/export-backup', headers: { cookie: playerCookie } });
    assert.equal(pExport.statusCode, 403, 'Player must be blocked from exporting backups');
    const pImport = await srcApp.inject({ method: 'POST', url: '/api/admin/import-backup', headers: { cookie: playerCookie }, payload: {} });
    assert.equal(pImport.statusCode, 403, 'Player must be blocked from importing backups');

    // Export full backup from source server as DM
    const exportRes = await srcApp.inject({ method: 'GET', url: '/api/admin/export-backup', headers: { cookie: srcDmCookie } });
    assert.equal(exportRes.statusCode, 200);
    const bundle = exportRes.json();
    assert.equal(bundle.version, 1);
    assert.ok(bundle.state?.playerAccounts?.['hero@tower.gg']?.passwordHash, 'Export must retain passwordHash');
    assert.equal(bundle.uploads?.[uploadName], fakePng.toString('base64'), 'Export must bundle uploads/');

    // Authenticate as DM on destination server
    const dstDmLogin = await dstApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'admin', password: 'dm123' },
    });
    const dstDmCookie = dstDmLogin.cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    // Reject path-traversal upload names
    const badImport = await dstApp.inject({
      method: 'POST',
      url: '/api/admin/import-backup',
      headers: { cookie: dstDmCookie },
      payload: { version: 1, state: bundle.state, uploads: { '../evil.png': fakePng.toString('base64') } },
    });
    assert.equal(badImport.statusCode, 400, 'Import must reject invalid/traversal upload filenames');

    // Import valid bundle onto destination server
    const importRes = await dstApp.inject({
      method: 'POST',
      url: '/api/admin/import-backup',
      headers: { cookie: dstDmCookie },
      payload: bundle,
    });
    assert.equal(importRes.statusCode, 200);
    assert.equal(importRes.json().restored.uploads, 1);
    assert.equal(importRes.json().restored.accounts, 1);

    // Player can log in on the destination server with their exact original password!
    const dstPlayerLogin = await dstApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'hero@tower.gg', password: 'secret-password-99' },
    });
    assert.equal(dstPlayerLogin.statusCode, 200, 'Player must be able to log in with original password after import');

    // Uploaded portrait is served cleanly on destination server
    const imgRes = await dstApp.inject({ method: 'GET', url: `/api/uploads/${uploadName}` });
    assert.equal(imgRes.statusCode, 200);
    assert.deepEqual(imgRes.rawPayload, fakePng, 'Restored portrait bytes must match original upload');
  } finally {
    await srcApp.close();
    await dstApp.close();
    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(dstDir, { recursive: true, force: true });
  }
});
