import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildApp } from '../server/src/app';

class CookieClient {
  private readonly cookies = new Map<string, string>();
  constructor(private readonly baseUrl: string) {}
  private absorb(headers: Headers): void {
    const rawList: string[] =
      typeof (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : headers.get('set-cookie')
          ? [headers.get('set-cookie') as string]
          : [];
    for (const raw of rawList) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  private cookieHeader(): string {
    return Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async req<T = any>(urlPath: string, opts: { method?: string; body?: unknown } = {}): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = {};
    const c = this.cookieHeader();
    if (c) headers.cookie = c;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    this.absorb(res.headers);
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }
  get<T = any>(p: string) { return this.req<T>(p, { method: 'GET' }); }
  post<T = any>(p: string, body: unknown) { return this.req<T>(p, { method: 'POST', body }); }
  action<T = any>(type: string, payload: Record<string, unknown> = {}) {
    return this.post<T>('/api/action', { type, payload });
  }
}

test('Task 4 job_action API: Archer unlock, RBAC 403, breakthrough, exclusive custom job, job change & local craft', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-vtt-jobs-'));
  const { app } = await buildApp({
    port: 0,
    host: '127.0.0.1',
    dataDir: tempDir,
    stateFile: path.join(tempDir, 'state.json'),
    backupDir: path.join(tempDir, 'backups'),
    dmPasscode: 'dm123',
    sessionSecret: 'jobs-integration-secret-32chars-minimum!',
    isProduction: false,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const dm = new CookieClient(baseUrl);
    const p1 = new CookieClient(baseUrl);
    const p2 = new CookieClient(baseUrl);

    assert.equal((await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' })).status, 200);
    const inv1 = await dm.action('dm_manage_invites', { subAction: 'add', email: 'p1@t.gg', characterId: '__new__', characterName: 'Lyra', race: 'Elf', className: 'Novice' });
    const inv2 = await dm.action('dm_manage_invites', { subAction: 'add', email: 'p2@t.gg', characterId: '__new__', characterName: 'Torin', race: 'Human', className: 'Novice' });
    await p1.post('/api/auth/activate', { email: 'p1@t.gg', username: 'lyra', password: 'password123' });
    await p2.post('/api/auth/activate', { email: 'p2@t.gg', username: 'torin', password: 'password123' });
    const p1Id = (await p1.get('/api/auth/me')).data.session.characterId as string;
    const p2Id = (await p2.get('/api/auth/me')).data.session.characterId as string;
    assert.ok(p1Id && p2Id && p1Id !== p2Id);

    // DM unlocks Archer and Warrior
    const unlockArcher = await dm.action('job_action', { subAction: 'unlock_job', jobId: 'archer' });
    assert.equal(unlockArcher.status, 200);
    assert.equal((await dm.action('job_action', { subAction: 'unlock_job', jobId: 'warrior' })).status, 200);

    // P1 awakens Archer via job_action; P2 awakens Warrior via legacy awaken_job
    const awk1 = await p1.action('job_action', { subAction: 'awaken_starter', jobId: 'archer' });
    assert.equal(awk1.status, 200);
    assert.equal(awk1.data.character.awakenedJobId, 'archer');

    const awk2 = await p2.action('awaken_job', { jobId: 'warrior' });
    assert.equal(awk2.status, 200);
    assert.equal(awk2.data.character.awakenedJobId, 'warrior');

    // RBAC: P1 cannot hot-swap job without DM offer, nor call DM-only sub-actions
    assert.equal((await p1.action('job_action', { subAction: 'awaken_starter', jobId: 'warrior' })).status, 403);
    assert.equal((await p1.action('job_action', { subAction: 'offer_job_change', characterId: p2Id })).status, 403);
    assert.equal((await p1.action('job_action', { subAction: 'grant_advancement_seal', characterId: p1Id, delta: 1 })).status, 403);
    assert.equal((await p1.action('job_action', { subAction: 'grant_job_xp', characterId: p1Id, amount: 500 })).status, 403);
    assert.equal((await p1.action('job_action', { subAction: 'advance_job', targetJobId: 'marksman', dmOverride: true })).status, 403);

    // DM crafts a local custom job exclusive to P1, saves it, P2 blocked (403)
    const craftRes = await dm.action('job_action', {
      subAction: 'craft_custom_job_ai',
      concept: 'Starlight Sniper',
      tier: 2,
      parentJobIds: ['archer'],
      exclusiveToCharacterId: p1Id,
      mode: 'local',
    });
    assert.equal(craftRes.status, 200);
    const customJob = craftRes.data.job;
    assert.equal((customJob.milestones || []).filter((m: any) => Boolean(m.passive)).length, 2);

    assert.equal((await dm.action('job_action', { subAction: 'create_custom_job', job: customJob })).status, 200);
    const p2State = await p2.get('/api/state');
    assert.equal((p2State.data.customJobs || []).some((j: any) => j.id === customJob.id), false);

    // DM grants Job XP to Lv 10 + Seal, forces advance for P2 into Spellblade (Hybrid), and tests DM Job Change offer
    assert.equal((await dm.action('job_action', { subAction: 'grant_job_xp', characterId: p2Id, targetLevel: 10 })).status, 200);
    assert.equal((await dm.action('job_action', { subAction: 'grant_advancement_seal', characterId: p2Id, delta: 1 })).status, 200);
    // Blocked for P2 before Mastery Rank 3
    assert.equal((await p2.action('job_action', { subAction: 'advance_job', targetJobId: 'spellblade', useSeal: true })).status, 400);
    // DM override succeeds
    const advDm = await dm.action('job_action', { subAction: 'advance_job', characterId: p2Id, targetJobId: 'spellblade', dmOverride: true });
    assert.equal(advDm.status, 200);
    assert.equal(advDm.data.character.awakenedJobId, 'spellblade');
    assert.equal(advDm.data.character.jobState.lines.warrior.jobLevel, 1);

    // DM offers P1 a Job Change to Warrior -> P1 accepts
    assert.equal((await dm.action('job_action', { subAction: 'offer_job_change', characterId: p1Id, targetJobId: 'warrior', message: 'Rebirth trial' })).status, 200);
    const resp = await p1.action('job_action', { subAction: 'respond_job_change', accept: true });
    assert.equal(resp.status, 200);
    assert.equal(resp.data.character.awakenedJobId, 'warrior');

    // Delete custom job safely
    assert.equal((await dm.action('job_action', { subAction: 'delete_custom_job', jobId: customJob.id })).status, 200);
    assert.equal((await dm.get('/api/state')).status, 200);
  } finally {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Task 5 Combat Mastery & Anti-Cheese: out-of-combat block, MP/range skill validation, mastery rank-up, and victory Job XP', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-vtt-jobs-combat-'));
  const { app } = await buildApp({
    port: 0,
    host: '127.0.0.1',
    dataDir: tempDir,
    stateFile: path.join(tempDir, 'state.json'),
    backupDir: path.join(tempDir, 'backups'),
    dmPasscode: 'dm123',
    sessionSecret: 'jobs-combat-secret-32chars-minimum!',
    isProduction: false,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const dm = new CookieClient(baseUrl);
    const healer = new CookieClient(baseUrl);
    const archer = new CookieClient(baseUrl);

    await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' });
    await dm.action('dm_manage_invites', { subAction: 'add', email: 'h@t.gg', characterId: '__new__', characterName: 'Sera', race: 'Human', className: 'Novice' });
    await dm.action('dm_manage_invites', { subAction: 'add', email: 'a@t.gg', characterId: '__new__', characterName: 'Vex', race: 'Elf', className: 'Novice' });
    await healer.post('/api/auth/activate', { email: 'h@t.gg', username: 'sera', password: 'password123' });
    await archer.post('/api/auth/activate', { email: 'a@t.gg', username: 'vex', password: 'password123' });
    const hId = (await healer.get('/api/auth/me')).data.session.characterId as string;
    const aId = (await archer.get('/api/auth/me')).data.session.characterId as string;

    await dm.action('job_action', { subAction: 'unlock_job', jobId: 'healer' });
    await dm.action('job_action', { subAction: 'unlock_job', jobId: 'archer' });
    await healer.action('job_action', { subAction: 'awaken_starter', jobId: 'healer' });
    await archer.action('job_action', { subAction: 'awaken_starter', jobId: 'archer' });

    // 1. Out-of-combat anti-cheese: casting Mend Light outside combat awards 0 Mastery and 0 Job XP
    await dm.action('update_character', { characterId: hId, updates: { hp: 5, mp: 30, maxMp: 30 } });
    const oocCast = await healer.action('spell_action', { subAction: 'cast', spellId: 'job-healer-mend', targetCharacterId: hId });
    assert.equal(oocCast.status, 200);
    let st = await dm.get('/api/state');
    assert.equal(st.data.characters[hId].jobState.skillMastery['job-healer-mend'].uses, 0, 'Out-of-combat heal must grant 0 mastery uses');
    assert.equal(st.data.characters[hId].jobState.lines.healer.jobXp, 0, 'Out-of-combat heal must grant 0 Job XP');

    // Create & present an active combat beat with a monster
    const beatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Archer Range Trial',
      beatType: 'combat',
      floor: 1,
      narration: 'A target slime shimmers on the training grid.',
      encounters: [{ name: 'Target Slime', maxHp: 40, ac: 8, dr: 0, startX: 10, startY: 5 }],
    });
    assert.equal(beatRes.status, 200);
    const beatId = beatRes.data.beat.id as string;
    await dm.action('story_action', { subAction: 'present_beat', beatId });
    st = await dm.get('/api/state');
    const monsterId = st.data.monsters.find((m: any) => m.name === 'Target Slime')?.id as string;
    assert.ok(monsterId, 'Expected Target Slime to spawn on beat presentation');
    // Place Archer at (2,5) [dist 8 -> out of range 4] and Healer at (3,5)
    await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: aId, x: 2, y: 5 });
    await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: hId, x: 3, y: 5 });

    // 2. Combat Skill MP=0 rejection (400, no Mastery increment)
    await dm.action('update_character', { characterId: aId, updates: { mp: 0 } });
    const noMpRes = await archer.action('inflict_damage', {
      monsterId,
      beatId,
      skillId: 'job-archer-shot',
      rawDamage: 8,
    });
    assert.equal(noMpRes.status, 400, 'Skill with 0 MP must fail with 400');

    // 3. Combat Skill out-of-range rejection (dist 8 > rangeSpaces 4 -> 400, MP untouched)
    await dm.action('update_character', { characterId: aId, updates: { mp: 20, maxMp: 20 } });
    const oorRes = await archer.action('inflict_damage', {
      monsterId,
      beatId,
      skillId: 'job-archer-shot',
      rawDamage: 8,
    });
    assert.equal(oorRes.status, 400, 'Skill out of range must fail with 400');
    st = await dm.get('/api/state');
    assert.equal(st.data.characters[aId].mp, 20, 'Out-of-range skill must not spend MP');

    // 4. Move Archer into range (x=7, y=5 -> dist 3 <= 4) and ensure it's Archer's turn
    await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: aId, x: 7, y: 5 });
    const comb = (await dm.get('/api/state')).data.combat;
    const archerIdx = (comb.combatants || []).findIndex((c: any) => c.id === aId);
    if (archerIdx >= 0 && comb.turnIndex !== archerIdx) {
      for (let step = 0; step < (comb.combatants || []).length; step++) {
        const cur = (await dm.get('/api/state')).data.combat;
        if (cur.combatants?.[cur.turnIndex]?.id === aId) break;
        await dm.action('initiative_action', { subAction: 'next_turn' });
      }
    }
    const inRangeRes = await archer.action('inflict_damage', {
      monsterId,
      beatId,
      skillId: 'job-archer-shot',
      rawDamage: 10,
    });
    assert.equal(inRangeRes.status, 200, `Expected 200, got ${inRangeRes.status}: ${JSON.stringify(inRangeRes.data)}`);
    st = await dm.get('/api/state');
    assert.equal(st.data.characters[aId].mp, 18, 'Piercing Shot must deduct 2 MP');
    assert.equal(st.data.characters[aId].jobState.skillMastery['job-archer-shot'].uses, 1);
    assert.ok(st.data.characters[aId].jobState.lines.archer.jobXp >= 12);

    // 5. In-combat Healer casts Mend Light 3 times (across turns) -> reaches Mastery Rank 2
    await dm.action('update_character', { characterId: hId, updates: { mp: 30, maxMp: 30 } });
    for (let i = 0; i < 3; i++) {
      // Advance turns until it is Healer's turn so per-turn cast limit resets
      for (let step = 0; step < 6; step++) {
        await dm.action('initiative_action', { subAction: 'next_turn' });
        const cur = (await dm.get('/api/state')).data.combat;
        if (cur.combatants?.[cur.turnIndex]?.id === hId) break;
      }
      const c = await healer.action('spell_action', { subAction: 'cast', spellId: 'job-healer-mend', targetCharacterId: hId, beatId });
      assert.equal(c.status, 200, `Cast ${i + 1} failed: ${JSON.stringify(c.data)}`);
    }
    st = await dm.get('/api/state');
    assert.equal(st.data.characters[hId].jobState.skillMastery['job-healer-mend'].rank, 2, '3 combat uses should rank up to Rank 2');

    // 6. Finish the monster -> Victory beat-clear awards bonus Job XP
    const archerXpBeforeKill = st.data.characters[aId].jobState.lines.archer.jobXp + st.data.characters[aId].jobState.lines.archer.jobLevel * 100;
    await dm.action('inflict_damage', { monsterId, beatId, attackerId: aId, rawDamage: 200 });
    st = await dm.get('/api/state');
    const archerXpAfterKill = st.data.characters[aId].jobState.lines.archer.jobXp + st.data.characters[aId].jobState.lines.archer.jobLevel * 100;
    assert.ok(archerXpAfterKill > archerXpBeforeKill + 20, 'Monster defeat + beat clear must award bonus Job XP');
  } finally {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
