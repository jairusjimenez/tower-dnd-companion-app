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
