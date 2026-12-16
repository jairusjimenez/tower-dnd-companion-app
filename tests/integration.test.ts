import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  BALANCE,
  PASSIVE_GACHA_ODDS,
  TOWER_DAMAGE_FORMULA,
  TOWER_STAT_FORMULA,
  computeCharacterMoveSpaces,
  buildStarterEquipment,
  clampSpellToFloor,
  computePassiveModifiers,
  computeReachableMoveCells,
  computeStatModifier,
  evaluateFormula,
  evaluateRangedShot,
  generateArenaTerrainFromPrompt,
  getArenaCellPx,
  getMonsterXpReward,
  getPassiveOddsForFloor,
  isCombatBeat,
  isFreshPartyNavigation,
  isPartyInCombat,
  isStatsAndEquipmentLocked,
  isTerrainImpassable,
  levelUpGrowth,
  pickPassiveTier,
  PASSIVE_SKILL_POOL,
  buildCutsceneOfferFromNotes,
  scaleMonsterForFloor,
  statPointsForLevelUp,
  summarizePassiveBonuses,
  xpToNextForLevel,
} from '../shared';
import { buildApp } from '../server/src/app';
import { evaluateAmbushTier } from '../server/src/actions/explorationActions';
import { parseOutlineFallback } from '../server/src/actions/sessionPlanActions';
import { rollDiceServer } from '../server/src/services/dice';
import { parseDeityTextIntoEntries } from '../server/src/services/deities';
import { recalculateCharacterAcAndDr } from '../server/src/services/gameHelpers';
import { applyTerrainOnTurnStart } from '../server/src/services/terrainEffects';
import { JsonStateRepository, migrateGameState } from '../server/src/store/jsonStore';
import { getInitialState } from '../server/src/store/initialState';

interface ApiResponse<T = any> {
  status: number;
  headers: Headers;
  data: T;
  text: string;
}

class CookieClient {
  private readonly cookies = new Map<string, string>();

  constructor(private readonly baseUrl: string) {}

  private absorbSetCookies(headers: Headers): void {
    const rawList: string[] =
      typeof (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : headers.get('set-cookie')
          ? [headers.get('set-cookie') as string]
          : [];

    for (const raw of rawList) {
      const semiIdx = raw.indexOf(';');
      const pair = (semiIdx >= 0 ? raw.slice(0, semiIdx) : raw).trim();
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      const lower = raw.toLowerCase();
      if (!val || lower.includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  rawCookieHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  hasCookie(name: string): boolean {
    return this.cookies.has(name);
  }

  async request<T = any>(
    urlPath: string,
    opts: { method?: 'GET' | 'POST'; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<ApiResponse<T>> {
    const method = opts.method || (opts.body !== undefined ? 'POST' : 'GET');
    const hdrs: Record<string, string> = { ...(opts.headers || {}) };
    const cookieHeader = this.rawCookieHeader();
    if (cookieHeader) hdrs.cookie = cookieHeader;
    if (opts.body !== undefined) hdrs['content-type'] = 'application/json';

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: hdrs,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    this.absorbSetCookies(res.headers);
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      // keep raw text when response is not JSON
    }
    return { status: res.status, headers: res.headers, data, text };
  }

  get<T = any>(urlPath: string): Promise<ApiResponse<T>> {
    return this.request<T>(urlPath, { method: 'GET' });
  }

  post<T = any>(urlPath: string, body: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(urlPath, { method: 'POST', body });
  }

  action<T = any>(type: string, payload: Record<string, unknown> = {}, extraBody: Record<string, unknown> = {}): Promise<ApiResponse<T>> {
    return this.post<T>('/api/action', { ...extraBody, type, payload });
  }
}

async function runTests(): Promise<void> {
  // =========================================================================
  // Suite 1: Shared Formulas, Rules, Terrain Determinism & Server Services
  // =========================================================================
  assert.strictEqual(evaluateFormula('floor((SCORE - 10) / 2)', { SCORE: 18 }), 4);
  assert.strictEqual(
    evaluateFormula('max(1, (RAW_DMG * CRIT_MULT) + STAT_MOD - TARGET_DR)', {
      RAW_DMG: 12,
      CRIT_MULT: 2,
      STAT_MOD: 3,
      TARGET_DR: 4,
    }),
    23,
  );
  assert.strictEqual(evaluateFormula('min(5, max(1, 0 - 3))', {}), 1);

  const floor1Spell = clampSpellToFloor({ damageDice: '6d12+20', rangeSpaces: 16, mpCost: 1 }, 1);
  assert.strictEqual(floor1Spell.damageDice, '2d8+2');
  assert.strictEqual(floor1Spell.rangeSpaces, 4);
  assert.ok(floor1Spell.mpCost >= floor1Spell.minMp);

  const floor20Spell = clampSpellToFloor({ damageDice: '8d12+40', rangeSpaces: 16, mpCost: 1 }, 20);
  assert.strictEqual(floor20Spell.damageDice, '8d12+40');
  assert.strictEqual(floor20Spell.rangeSpaces, 16);

  const terrainA = generateArenaTerrainFromPrompt('misty forest with a winding river and ancient boulders', 20, 20, 'obsidian');
  const terrainB = generateArenaTerrainFromPrompt('misty forest with a winding river and ancient boulders', 20, 20, 'obsidian');
  assert.strictEqual(terrainA.biome, 'forest');
  assert.deepStrictEqual(terrainA, terrainB);
  assert.ok(terrainA.terrain.some((t) => t.type === 'water'));
  assert.ok(terrainA.terrain.some((t) => t.type === 'rock'));
  assert.ok(terrainA.terrain.some((t) => t.type === 'tree'));

  const customStarter = buildStarterEquipment('custom', 'char-test', 'ranged', 'wood-shortbow');
  assert.strictEqual(customStarter.equipment.mainHand?.name, 'Wooden Shortbow');
  assert.strictEqual(customStarter.equipment.body?.name, 'Scout Leather Tunic');
  assert.strictEqual(customStarter.equipment.boots?.name, 'Agile Scout Boots');

  const archerStarter = buildStarterEquipment('archer', 'char-test');
  assert.ok(archerStarter.equipment.mainHand?.name);

  for (const variant of ['draft', 'modal', 'detail'] as const) {
    const px = getArenaCellPx(20, variant);
    assert.ok(Number.isFinite(px) && px >= 16 && px <= 40);
  }

  const passiveTotals = summarizePassiveBonuses([
    { id: 'p1', name: 'Aegis', tier: 'Normal', description: '', bonusAc: 2, bonusDr: 1, bonusHp: 10 },
    { id: 'p2', name: 'Stride', tier: 'Rare', description: '', bonusMp: 5, bonusSpeedSpaces: 2 },
  ]);
  assert.deepStrictEqual(passiveTotals, {
    bonusAc: 2,
    bonusDr: 1,
    bonusHp: 10,
    bonusMp: 5,
    bonusSpeedSpaces: 2,
  });

  const diceRoll = rollDiceServer({ formula: '2d6+3' });
  assert.strictEqual(diceRoll.rolls.length, 2);
  assert.ok(diceRoll.total >= 5 && diceRoll.total <= 15);
  assert.ok(diceRoll.breakdown.includes('='));

  const modPreservedRoll = rollDiceServer({ formula: '1d20', modifier: 5 });
  assert.strictEqual(modPreservedRoll.formula, '1d20+5');
  assert.strictEqual(modPreservedRoll.modifier, 5);
  assert.strictEqual(modPreservedRoll.total, modPreservedRoll.diceTotal + 5);
  assert.ok(modPreservedRoll.breakdown.includes('+ 5'));

  // recalculateCharacterAcAndDr preserves passive & awakening AC/DR alongside armor + AGI
  const acState = getInitialState();
  const acChar: any = {
    id: 'c-ac-test',
    stats: { AGI: 14 },
    equipment: {
      mainHand: null,
      offHand: null,
      head: null,
      body: { id: 'b1', name: 'Test Plate', slot: 'body', type: 'armor', attackBonus: 0, damageDice: '', damageType: '', rangeSpaces: 0, acBonus: 3, drBonus: 2 },
      boots: null,
      relic: null,
    },
    passives: [{ id: 'p-ac', name: 'Iron Skin', tier: 'Normal', description: '', bonusAc: 2, bonusDr: 3, multiplierPct: 150 }],
    awakenings: ['ms-vit-20'], // VIT 20 milestone grants +2 DR
  };
  recalculateCharacterAcAndDr(acState, acChar);
  // Base 10 + AGI mod (floor((14-10)/3)+floor(14/30) = +1) + Armor AC (3) + Passive AC (round(2 * 1.5)=3) = 17
  assert.strictEqual(acChar.ac, 17);
  // Armor DR (2) + Passive DR (round(3 * 1.5)=5) + Awakening VIT20 DR (2) = 9
  assert.strictEqual(acChar.dr, 9);

  assert.strictEqual(PASSIVE_SKILL_POOL.length, 200);

  // --- Tower-Hard balance curve (shared/balance.ts) ---
  const towerMechanics = { statFormula: TOWER_STAT_FORMULA };
  assert.strictEqual(computeStatModifier(10, towerMechanics), 0);
  assert.strictEqual(computeStatModifier(13, towerMechanics), 1);
  assert.strictEqual(computeStatModifier(16, towerMechanics), 2);
  assert.strictEqual(computeStatModifier(20, towerMechanics), 3);
  assert.strictEqual(computeStatModifier(100, towerMechanics), 33); // flat early, big swings late
  assert.strictEqual(
    evaluateFormula(TOWER_DAMAGE_FORMULA, { RAW_DMG: 10, CRIT_MULT: 1, STAT_MOD: 1, LEVEL: 6, TARGET_DR: 2 }),
    11, // 10 + 1 + floor(6/3)=2 - 2
  );
  assert.strictEqual(xpToNextForLevel(1), 100);
  assert.strictEqual(xpToNextForLevel(5), 340);
  assert.strictEqual(statPointsForLevelUp(2), 2);
  assert.strictEqual(statPointsForLevelUp(3), 3); // bonus point every 3rd level
  assert.deepStrictEqual(levelUpGrowth(0, 0), { hp: 5, mp: 2 });
  assert.deepStrictEqual(levelUpGrowth(4, 6), { hp: 9, mp: 5 });

  assert.deepStrictEqual(getPassiveOddsForFloor(1), PASSIVE_GACHA_ODDS);
  const deepOdds = getPassiveOddsForFloor(11);
  assert.strictEqual(deepOdds.Normal, 46);
  assert.ok(deepOdds.Mythic > PASSIVE_GACHA_ODDS.Mythic);
  assert.ok(Math.abs(Object.values(deepOdds).reduce((a, b) => a + b, 0) - 100) < 0.1);
  assert.strictEqual(pickPassiveTier(PASSIVE_GACHA_ODDS, 0), 'Mythic');
  assert.strictEqual(pickPassiveTier(PASSIVE_GACHA_ODDS, 0.999), 'Normal');

  const goblinBase = { maxHp: 26, ac: 14, dr: 1, attackFormula: '1d20+5', damageFormula: '1d8+3' };
  assert.deepStrictEqual(scaleMonsterForFloor(goblinBase, 1), goblinBase);
  assert.deepStrictEqual(scaleMonsterForFloor(goblinBase, 4), {
    maxHp: 43,
    ac: 15,
    dr: 2,
    attackFormula: '1d20+7',
    damageFormula: '1d8+7',
  });
  assert.ok(getMonsterXpReward(10) > getMonsterXpReward(1));

  const deityParsed = parseDeityTextIntoEntries(
    'Solarix\nDomain: Sun\nBlessing: Dawn\nBoon: +5 Radiant\nRange: 6 Spaces',
    'https://docs.google.com/document/d/demo',
  );
  assert.strictEqual(deityParsed.length, 1);
  assert.strictEqual(deityParsed[0].name, 'Solarix');

  // =========================================================================
  // Suite 2: JsonStateRepository Atomic Save, Backup Rotation & Migration
  // =========================================================================
  const repoTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-vtt-repo-'));
  try {
    const repoStateFile = path.join(repoTempDir, 'state.json');
    const repoBackupDir = path.join(repoTempDir, 'backups');
    const repo = new JsonStateRepository(repoTempDir, repoStateFile, repoBackupDir, 3);
    const s1 = repo.getState();
    s1.session.title = 'Persisted Tower Campaign';
    repo.save(s1);
    assert.ok(fs.existsSync(repoStateFile));
    assert.strictEqual(JSON.parse(fs.readFileSync(repoStateFile, 'utf8')).schemaVersion, 2);

    // Create 5 sequential backups and verify rotation caps at maxBackups=3
    for (let i = 0; i < 5; i++) {
      s1.session.title = `Backup Iteration ${i}`;
      repo.save(s1);
      repo.createBackupIfExists();
      await new Promise((r) => setTimeout(r, 5));
    }
    const backupFiles = fs.readdirSync(repoBackupDir).filter((f) => f.endsWith('.json'));
    assert.ok(backupFiles.length <= 3 && backupFiles.length >= 1, `Expected 1..3 backups, got ${backupFiles.length}`);

    // Corrupt state.json and verify reload recovers from latest backup
    fs.writeFileSync(repoStateFile, '{corrupted json!!!', 'utf8');
    const recoveredRepo = new JsonStateRepository(repoTempDir, repoStateFile, repoBackupDir, 3);
    assert.strictEqual(recoveredRepo.getState().session.title, 'Backup Iteration 4');

    // Legacy v1 state migration checks
    const minimalLegacy = getInitialState();
    delete minimalLegacy.schemaVersion;
    (minimalLegacy as unknown as Record<string, unknown>).playerHistory = undefined;
    minimalLegacy.mechanics.statMilestones = minimalLegacy.mechanics.statMilestones.slice(0, 2);
    const migrated = migrateGameState(minimalLegacy);
    assert.strictEqual(migrated.schemaVersion, 2);
    assert.ok(Array.isArray(migrated.playerHistory));
    assert.ok(migrated.mechanics.statMilestones.length > 6);
  } finally {
    fs.rmSync(repoTempDir, { recursive: true, force: true });
  }

  // =========================================================================
  // Suite 3–15: Fastify HttpOnly Cookie Auth, RBAC & Full Campaign Integration
  // =========================================================================
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-vtt-int-'));
  const { app, config } = await buildApp({
    port: 0,
    host: '127.0.0.1',
    dataDir: tempDir,
    stateFile: path.join(tempDir, 'state.json'),
    backupDir: path.join(tempDir, 'backups'),
    dmPasscode: 'dm123',
    sessionSecret: 'integration-test-session-secret-32chars!',
    isProduction: false,
  });

  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const unauth = new CookieClient(baseUrl);
  const dm = new CookieClient(baseUrl);
  const firstPlayer = new CookieClient(baseUrl);
  const heroPlayer = new CookieClient(baseUrl);

  try {
    // --- Suite 3: Security Headers, Unauthenticated Gates & Cookie RBAC ---
    const health = await unauth.get('/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.ok, true);
    assert.strictEqual(health.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(health.headers.get('content-security-policy'), 'Expected Helmet CSP header');

    for (const p of ['/api/auth/me', '/api/state', '/api/events']) {
      const r = await unauth.get(p);
      assert.strictEqual(r.status, 401, `Expected 401 on GET ${p}, got ${r.status}`);
    }
    assert.strictEqual((await unauth.post('/api/action', { type: 'roll_dice', payload: {} })).status, 401);
    assert.strictEqual((await unauth.post('/api/auth/update-credentials', {})).status, 401);

    // Ensure no mock / dummy demo accounts exist in production seed state
    assert.strictEqual((await unauth.post('/api/auth/login', { identifier: 'player', password: 'player123' })).status, 401);
    assert.strictEqual((await unauth.post('/api/auth/check-identifier', { identifier: 'demo.dm@tower.gg' })).status, 404);

    // Ensure hardcoded '123456' DM fallback is removed (only configured dmPasscode 'dm123' succeeds)
    assert.strictEqual((await unauth.post('/api/auth/login', { identifier: 'admin', password: '123456' })).status, 401);

    // DM logs in and receives signed HttpOnly cookie
    const dmLogin = await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' });
    assert.strictEqual(dmLogin.status, 200);
    assert.strictEqual(dmLogin.data.session.role, 'dm');
    const dmSetCookie = dmLogin.headers.get('set-cookie') || '';
    assert.ok(dmSetCookie.includes(`${config.sessionCookieName}=`), 'Missing signed session cookie');
    assert.ok(/httponly/i.test(dmSetCookie), 'Session cookie must be HttpOnly');
    assert.ok(/samesite=lax/i.test(dmSetCookie), 'Session cookie must have SameSite=Lax');

    const dmMe = await dm.get('/api/auth/me');
    assert.strictEqual(dmMe.status, 200);
    assert.strictEqual(dmMe.data.session.role, 'dm');

    // DM invites first@tower.gg and hero@test.gg
    const invFirst = await dm.action('dm_manage_invites', {
      subAction: 'add',
      email: 'first@tower.gg',
      characterId: '__new__',
      characterName: 'First Climber',
      race: 'Elf',
      className: 'Scout',
    });
    assert.strictEqual(invFirst.status, 200);
    const invHero = await dm.action('dm_manage_invites', {
      subAction: 'add',
      email: 'hero@test.gg',
      characterId: '__new__',
      characterName: 'Aria Vane',
      race: 'Elf',
      className: 'Ranger',
    });
    assert.strictEqual(invHero.status, 200);

    const dmState0 = await dm.get('/api/state');
    const firstCharId = dmState0.data.playerAccounts['first@tower.gg'].characterId;
    const heroCharId = dmState0.data.playerAccounts['hero@test.gg'].characterId;
    assert.ok(firstCharId && heroCharId && firstCharId !== heroCharId);
    // Newly invited players automatically receive arena tokens on existing non-resolved beats (beat-1)
    assert.ok(dmState0.data.storyBeats[0].arena.tokens.some((t: any) => t.id === heroCharId));
    assert.ok(dmState0.data.storyBeats[0].arena.tokens.some((t: any) => t.id === firstCharId));

    // First-time player auto-activation on /api/auth/login
    const firstTooShort = await firstPlayer.post('/api/auth/login', { identifier: 'first@tower.gg', password: 'abc' });
    assert.strictEqual(firstTooShort.status, 400);
    const firstActivate = await firstPlayer.post('/api/auth/login', { identifier: 'first@tower.gg', password: 'firstpass123' });
    assert.strictEqual(firstActivate.status, 200);
    assert.strictEqual(firstActivate.data.firstTimeActivated, true);
    assert.strictEqual(firstActivate.data.session.characterId, firstCharId);

    // RBAC spoofing checks: spoofed role/characterId in body or query is ignored
    const spoofDmAction = await firstPlayer.action('session_control', { action: 'stop' }, { role: 'dm' });
    assert.strictEqual(spoofDmAction.status, 403);

    const spoofOtherChar = await firstPlayer.action('update_character', {
      characterId: heroCharId,
      updates: { hp: 1 },
    });
    assert.strictEqual(spoofOtherChar.status, 403);

    const spoofStateQuery = await firstPlayer.get('/api/state?role=dm');
    assert.strictEqual(spoofStateQuery.status, 200);
    assert.strictEqual(spoofStateQuery.data.notes.dmPrivate, null);

    // Logout clears session cookie
    const logoutRes = await firstPlayer.post('/api/auth/logout', {});
    assert.strictEqual(logoutRes.status, 200);
    assert.strictEqual((await firstPlayer.get('/api/auth/me')).status, 401);
    const firstRelogin = await firstPlayer.post('/api/auth/login', { identifier: 'first@tower.gg', password: 'firstpass123' });
    assert.strictEqual(firstRelogin.status, 200);

    // --- Suite 4: Account Activation, Onboarding, Credentials Update & Session Control ---
    const heroCheck = await heroPlayer.post('/api/auth/check-email', { email: 'hero@test.gg' });
    assert.strictEqual(heroCheck.status, 200);
    assert.strictEqual(heroCheck.data.activated, false);

    const heroAct = await heroPlayer.post('/api/auth/activate', {
      email: 'hero@test.gg',
      username: 'hero_tester',
      password: 'secret123',
      characterId: heroCharId,
    });
    assert.strictEqual(heroAct.status, 200);
    assert.strictEqual(heroAct.data.session.characterId, heroCharId);

    const updProfile = await heroPlayer.action('update_character_profile', {
      characterId: heroCharId,
      name: 'Lyra Stormwind',
      race: 'High Elf',
      className: 'Shinsu Archer',
    });
    assert.strictEqual(updProfile.status, 200);
    assert.strictEqual(updProfile.data.character.name, 'Lyra Stormwind');

    // Fresh campaign starts unlocked so newly onboarded Lv 1 players can allocate their 6 starting Stat Points
    assert.strictEqual(isStatsAndEquipmentLocked(dmState0.data), false);

    // Explicitly present beat-1 to verify combat-beat loadout locking: first-time starter kit selection succeeds while locked, second swap is blocked (403)
    const presentBeat1 = await dm.action('story_action', { subAction: 'present_beat', beatId: 'beat-1' });
    assert.strictEqual(presentBeat1.status, 200);

    const equipStarter = await heroPlayer.action('equipment_action', {
      characterId: heroCharId,
      subAction: 'choose_starter',
      kit: 'archer',
    });
    assert.strictEqual(equipStarter.status, 200);
    assert.strictEqual(equipStarter.data.character.equipment.mainHand?.name, 'Oak Shortbow');

    const secondStarterWhileLocked = await heroPlayer.action('equipment_action', {
      characterId: heroCharId,
      subAction: 'choose_starter',
      kit: 'swordsman',
    });
    assert.strictEqual(secondStarterWhileLocked.status, 403);

    // Reserved usernames ('admin', 'dm') are rejected in credential updates
    const reservedCred = await heroPlayer.post('/api/auth/update-credentials', {
      currentPassword: 'secret123',
      newUsername: 'admin',
      newPassword: '',
    });
    assert.strictEqual(reservedCred.status, 409);

    // Update credentials without passing spoofed email; server resolves from signed cookie
    const credUpd = await heroPlayer.post('/api/auth/update-credentials', {
      currentPassword: 'secret123',
      newUsername: 'lyra_vtt',
      newPassword: 'newpassword99',
    });
    assert.strictEqual(credUpd.status, 200);
    assert.strictEqual(credUpd.data.username, 'lyra_vtt');

    // Re-login using newly updated username & password
    const reloginClient = new CookieClient(baseUrl);
    const badLogin = await reloginClient.post('/api/auth/login', { identifier: 'lyra_vtt', password: 'secret123' });
    assert.strictEqual(badLogin.status, 401);
    const goodLogin = await reloginClient.post('/api/auth/login', { identifier: 'lyra_vtt', password: 'newpassword99' });
    assert.strictEqual(goodLogin.status, 200);

    const stopRes = await dm.action('session_control', {
      action: 'stop',
      pausedMessage: 'Intermission — Shop Closed',
    });
    assert.strictEqual(stopRes.data.session.status, 'stopped');

    const startRes = await dm.action('session_control', { action: 'start' });
    assert.strictEqual(startRes.data.session.status, 'active');

    const toastRes = await dm.action('broadcast_toast', {
      title: 'SYSTEM ALERT',
      message: 'A Boss Gate opened on 3F!',
      category: 'combat',
      target: 'all',
    });
    assert.strictEqual(toastRes.status, 200);

    // --- Suite 5: Monster Spawn & Real-Time Formula Damage ---
    const spawn = await dm.action('spawn_monster', {
      name: 'Blue Venom Kasaka',
      floor: 1,
      maxHp: 50,
      ac: 14,
      dr: 2,
      hiddenFromPlayers: false,
    });
    assert.strictEqual(spawn.status, 200);
    const monId = spawn.data.monster.id;
    assert.ok(Array.isArray(spawn.data.monster.skills) && spawn.data.monster.skills.length > 0);
    const kasakaSkill = spawn.data.monster.skills[0];
    assert.strictEqual(kasakaSkill.maxUsesPerCombat, 2);
    assert.strictEqual(kasakaSkill.usesRemaining, 2);

    const dmgRes = await heroPlayer.action('inflict_damage', {
      monsterId: monId,
      attackerId: heroCharId,
      rawDamage: 17,
      damageType: 'Slashing',
      includeStatMod: false,
    });
    // max(1, (17 * 1) + 0 - 2 DR) = 15 -> 50 - 15 = 35 HP (masked for unobserved player, visible to DM)
    assert.strictEqual(dmgRes.data.finalDamage, 15);
    assert.strictEqual(dmgRes.data.monster.hp, null);

    const playerState = await heroPlayer.get('/api/state');
    assert.strictEqual(playerState.data.notes.dmPrivate, null);
    const playerSeenMonster = playerState.data.monsters.find((m: any) => m.id === monId);
    assert.strictEqual(playerSeenMonster.hp, null);
    assert.strictEqual(playerSeenMonster.observedByViewer, false);

    const dmAfterDmgState = await dm.get('/api/state');
    const dmSeenMonster = dmAfterDmgState.data.monsters.find((m: any) => m.id === monId);
    assert.strictEqual(dmSeenMonster.hp, 35);

    // --- Suite 6: Reactive Combat Counter-Attack & Shared DM/Player Clash Summary ---
    const monAtk = await dm.action('monster_attack', {
      monsterId: monId,
      targetCharacterId: heroCharId,
      skillId: kasakaSkill.id,
      customDamage: 8,
    });
    assert.strictEqual(monAtk.data.reactive, true);
    assert.ok(monAtk.data.reaction.attackTotal >= 1);
    assert.ok(monAtk.data.reaction.targetAc >= 10);
    assert.strictEqual(monAtk.data.reaction.skillName, kasakaSkill.name);
    assert.strictEqual(monAtk.data.skill.usesRemaining, 1);

    const reactRes = await heroPlayer.action('resolve_reaction', {
      reactionId: monAtk.data.reaction.id,
      choice: 'counter',
      diceFormula: '1d8+4',
    });
    assert.strictEqual(reactRes.status, 200);
    assert.ok(reactRes.data.counterDamageDealt >= 1);
    assert.ok(reactRes.data.monster.hp < 35);
    assert.ok(reactRes.data.resolvedClash);
    assert.strictEqual(reactRes.data.resolvedClash.resolved, true);
    assert.strictEqual(reactRes.data.resolvedClash.playerChoice, 'counter');
    assert.ok(typeof reactRes.data.resolvedClash.playerRollTotal === 'number');
    assert.ok(reactRes.data.resolvedClash.resolutionSummary.includes('COUNTER-ATTACKED'));

    // --- Suite 7: DM Custom Mechanics & Stats ---
    const mechRes = await dm.action('update_mechanics', {
      presetName: 'Homebrew Aura System',
      stats: [
        { key: 'STR', name: 'Strength', defaultValue: 15 },
        { key: 'AURA', name: 'Aura Power', defaultValue: 20 },
      ],
      statFormula: 'floor(SCORE / 5)',
    });
    assert.strictEqual(mechRes.status, 200);
    assert.strictEqual(mechRes.data.mechanics.stats.length, 2);

    // --- Suite 8: Vertical Tower Map Floor Management & Themes ---
    const beforeMapState = await dm.get('/api/state');
    const prevTopFloor = beforeMapState.data.map.floors.reduce((m: number, f: any) => Math.max(m, f.number), 0);
    const prevRows = beforeMapState.data.map.rows;

    const addFloor = await dm.action('update_map', {
      subAction: 'add_floor',
      title: `${prevTopFloor + 1}F • Shifting Dunes`,
      startFogged: true,
    });
    assert.strictEqual(addFloor.status, 200);
    assert.strictEqual(addFloor.data.map.floors[0].number, prevTopFloor + 1);
    assert.strictEqual(addFloor.data.map.rows, prevRows + 5);

    const themeTower = await dm.action('update_map', {
      subAction: 'apply_tower_themes',
      preset: 'classic',
      ensureFloors: 3,
    });
    assert.strictEqual(themeTower.status, 200);
    assert.strictEqual(themeTower.data.map.floors.find((f: any) => f.number === 1).theme, 'forest');
    assert.strictEqual(themeTower.data.map.floors.find((f: any) => f.number === 2).theme, 'desert');
    assert.strictEqual(themeTower.data.map.floors.find((f: any) => f.number === 3).theme, 'underworld');

    const topToDelete = themeTower.data.map.floors[0].number;
    const rowsBeforeDel = themeTower.data.map.rows;
    const delFloorRes = await dm.action('update_map', {
      subAction: 'delete_floor',
      floorNumber: topToDelete,
    });
    assert.strictEqual(delFloorRes.status, 200);
    assert.ok(!delFloorRes.data.map.floors.some((f: any) => f.number === topToDelete));
    assert.strictEqual(delFloorRes.data.map.rows, rowsBeforeDel - 5);

    // --- Suite 9: Free-Flow Magic & Spell Slot Cap ---
    const spellRes = await heroPlayer.action('spell_action', {
      subAction: 'learn_custom',
      spell: {
        name: 'Abyssal Slash',
        element: 'Shadow',
        damageDice: '3d6+2',
        rangeSpaces: 4,
        mpCost: 4,
        actionType: 'Reaction',
        explanation: 'Slices space up to 4 spaces away as a counter-attack.',
      },
    });
    assert.strictEqual(spellRes.status, 200);
    assert.strictEqual(spellRes.data.spell.rangeSpaces, 4);

    // Level 1 character capped at 1 spell (next unlocks at Level 3)
    const secondSpellRes = await heroPlayer.action('spell_action', {
      subAction: 'learn_custom',
      spell: { name: 'Second Spell Blocked', element: 'Fire', damageDice: '2d6', rangeSpaces: 6, mpCost: 3 },
    });
    assert.strictEqual(secondSpellRes.status, 400);

    // --- Suite 10: AI Character Art Generation & Deity Import ---
    const artRes = await heroPlayer.action('generate_character_art', {
      prompt: 'Shadow monarch knight with purple aura and twin daggers',
      style: 'Korean Manhwa Webtoon',
    });
    assert.strictEqual(artRes.status, 200);
    assert.ok(artRes.data.portraitUrl.startsWith('data:image/svg+xml;base64,'));

    const gdocImport = await dm.action('deity_action', {
      subAction: 'import_google_doc',
      rawText: 'Noxar, God of Gates\nDomain: Portals\nBlessing: Gate Warp\nBoon: +4 Arcane\nRange: 8 Spaces',
    });
    assert.strictEqual(gdocImport.status, 200);
    assert.ok(gdocImport.data.deities.some((d: any) => d.name.includes('Noxar')));

    // --- Suite 11: Story Beats, Tactical Arena, Terrain, Manhattan Movement, NPC & Loot ---
    const addBeat = await dm.action('story_action', {
      subAction: 'add_beat',
      title: '3F • Bridge Guardian',
      floor: 3,
      narration: 'A crystal sentinel blocks the bridge.',
      dmSecret: 'Weak to Fire.',
      encounters: [{ name: 'Bridge Sentinel', maxHp: 40, ac: 15, dr: 2, startX: 10, startY: 5 }],
      treasures: [{ name: 'Bridge Key', category: 'relic', gold: 75, manaStones: 2 }],
    });
    assert.strictEqual(addBeat.status, 200);
    const beatId = addBeat.data.beat.id;

    // Unpresented beat hidden from players
    const beforePresent = await heroPlayer.get('/api/state');
    assert.ok(!beforePresent.data.storyBeats.some((b: any) => b.id === beatId));

    await dm.action('story_action', { subAction: 'present_beat', beatId });
    const afterPresent = await heroPlayer.get('/api/state');
    const playerBeat = afterPresent.data.storyBeats.find((b: any) => b.id === beatId);
    assert.ok(playerBeat);
    assert.strictEqual(playerBeat.dmSecret, null);

    // Presenting the combat beat auto-spawns its attached monsters; calling spawn_beat_monsters again must not duplicate them
    const dupSpawnBeat = await dm.action('story_action', { subAction: 'spawn_beat_monsters', beatId });
    assert.strictEqual(dupSpawnBeat.status, 400);

    const beatArenaState = await heroPlayer.get('/api/state');
    const arenaBeat = beatArenaState.data.storyBeats.find((b: any) => b.id === beatId);
    assert.strictEqual(arenaBeat.arena.cols, 20);
    assert.strictEqual(arenaBeat.arena.rows, 20);
    const spawnedTok = arenaBeat.arena.tokens.find((t: any) => t.type === 'monster');
    assert.ok(spawnedTok);
    assert.strictEqual(spawnedTok.x, 9);
    assert.strictEqual(spawnedTok.y, 4);

    // DM designates & saves starting positions, then resets to them
    await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: heroCharId, x: 4, y: 15 });
    await dm.action('story_action', { subAction: 'save_beat_starts', beatId });
    await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: heroCharId, x: 1, y: 1 });
    await dm.action('story_action', { subAction: 'reset_beat_starts', beatId });
    const resetArenaState = await heroPlayer.get('/api/state');
    const resetHeroTok = resetArenaState.data.storyBeats
      .find((b: any) => b.id === beatId)
      .arena.tokens.find((t: any) => t.id === heroCharId);
    assert.strictEqual(resetHeroTok.x, 4);
    assert.strictEqual(resetHeroTok.y, 15);

    // Chests
    const chestRes = await dm.action('story_action', {
      subAction: 'add_beat_chest',
      beatId,
      name: 'Golden Gate Chest',
      x: 5,
      y: 5,
      gold: 80,
      manaStones: 2,
      itemName: 'Gate Key',
    });
    assert.strictEqual(chestRes.status, 200);
    const chestId = chestRes.data.beat.arena.chests[0].id;
    const openChestRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId,
      chestId,
      characterId: heroCharId,
    });
    assert.strictEqual(openChestRes.status, 200);
    assert.strictEqual(openChestRes.data.beat.arena.chests[0].opened, true);

    await dm.action('story_action', { subAction: 'set_beat_grid', beatId, cols: 25, rows: 25 });
    const resizedState = await heroPlayer.get('/api/state');
    const resizedBeat = resizedState.data.storyBeats.find((b: any) => b.id === beatId);
    assert.strictEqual(resizedBeat.arena.cols, 25);
    assert.strictEqual(resizedBeat.arena.rows, 25);

    const genTerrainRes = await dm.action('story_action', {
      subAction: 'generate_beat_terrain',
      beatId,
      prompt: 'misty forest split by a winding river and ancient boulders',
      biome: 'obsidian',
    });
    assert.strictEqual(genTerrainRes.status, 200);
    assert.strictEqual(genTerrainRes.data.beat.arena.biome, 'forest');
    assert.ok(genTerrainRes.data.beat.arena.terrain.some((t: any) => t.type === 'water'));

    const setBiomeRes = await dm.action('story_action', {
      subAction: 'set_beat_biome',
      beatId,
      biome: 'desert',
    });
    assert.strictEqual(setBiomeRes.status, 200);
    assert.strictEqual(setBiomeRes.data.beat.arena.biome, 'desert');

    // Terrain block test within player's Manhattan movement range (6 spaces from hero at (4,15))
    const arenaStateNow = setBiomeRes.data.beat.arena;
    const heroTokNow = arenaStateNow.tokens.find((t: any) => t.id === heroCharId);
    const blockedSet = new Set<string>((arenaStateNow.terrain || []).map((t: any) => `${t.x},${t.y}`));

    const rockCell = { x: heroTokNow.x + 1, y: heroTokNow.y };
    const existingAtRock = (arenaStateNow.terrain || []).find((t: any) => t.x === rockCell.x && t.y === rockCell.y);
    if (!existingAtRock || !isTerrainImpassable(existingAtRock)) {
      await dm.action('story_action', {
        subAction: 'toggle_beat_terrain',
        beatId,
        x: rockCell.x,
        y: rockCell.y,
        terrainType: 'rock',
      });
      blockedSet.add(`${rockCell.x},${rockCell.y}`);
    }
    // Ensure initiative is on heroCharId's turn before testing player movement
    let initCheckState = await dm.get('/api/state');
    const maxTurns = (initCheckState.data.combat?.combatants || []).length || 1;
    for (let step = 0; step < maxTurns; step++) {
      const curComb = initCheckState.data.combat?.combatants?.[initCheckState.data.combat?.turnIndex ?? 0];
      if (!curComb || curComb.id === heroCharId) break;
      await dm.action('initiative_action', { subAction: 'next_turn' });
      initCheckState = await dm.get('/api/state');
    }
    const blockedMove = await heroPlayer.action('story_action', {
      subAction: 'move_beat_token',
      beatId,
      tokenId: heroCharId,
      x: rockCell.x,
      y: rockCell.y,
    });
    assert.strictEqual(blockedMove.status, 400);
    assert.match(String(blockedMove.data.error), /terrain/i);

    // Over-range Manhattan move (>6 spaces) blocked
    const farX = Math.min(arenaStateNow.cols - 1, heroTokNow.x + 7);
    const overMove = await heroPlayer.action('story_action', {
      subAction: 'move_beat_token',
      beatId,
      tokenId: heroCharId,
      x: farX,
      y: heroTokNow.y,
    });
    assert.strictEqual(overMove.status, 400);

    // Valid open cell within BFS movement range succeeds once, second move same turn fails
    assert.strictEqual(computeCharacterMoveSpaces({ agi: 10, floor: 1 }).total, 3);
    assert.strictEqual(computeCharacterMoveSpaces({ agi: 18, floor: 15 }).total, 7);
    const reachableNow = computeReachableMoveCells({
      startX: heroTokNow.x,
      startY: heroTokNow.y,
      maxSpaces: 3,
      cols: arenaStateNow.cols,
      rows: arenaStateNow.rows,
      terrain: arenaStateNow.terrain,
    });
    const openCell: { x: number; y: number } | null = reachableNow.cells.find((c) => !blockedSet.has(`${c.x},${c.y}`)) || null;
    assert.ok(openCell, 'Expected open cell within BFS movement range');
    const validDiagMove = await heroPlayer.action('story_action', {
      subAction: 'move_beat_token',
      beatId,
      tokenId: heroCharId,
      x: openCell.x,
      y: openCell.y,
    });
    assert.strictEqual(validDiagMove.status, 200, `Expected 200 for validDiagMove, got ${validDiagMove.status}: ${validDiagMove.data?.error}`);

    const secondMoveSameTurn = await heroPlayer.action('story_action', {
      subAction: 'move_beat_token',
      beatId,
      tokenId: heroCharId,
      x: heroTokNow.x,
      y: heroTokNow.y,
    });
    assert.strictEqual(secondMoveSameTurn.status, 400);

    // NPC dialogue & skill book gift
    const addNpcRes = await dm.action('story_action', {
      subAction: 'add_beat_npc',
      beatId,
      name: 'Elder Lyra',
      npcRole: 'Quest Giver',
      x: 3,
      y: 3,
    });
    assert.strictEqual(addNpcRes.status, 200);
    const npcTok = addNpcRes.data.beat.arena.tokens.find((t: any) => t.type === 'npc' && t.name === 'Elder Lyra');
    assert.ok(npcTok);
    assert.strictEqual(npcTok.npcRole, 'Quest Giver');

    const npcReachable = computeReachableMoveCells({
      startX: npcTok.x,
      startY: npcTok.y,
      maxSpaces: 6,
      cols: addNpcRes.data.beat.arena.cols,
      rows: addNpcRes.data.beat.arena.rows,
      terrain: addNpcRes.data.beat.arena.terrain,
    });
    const npcDest = npcReachable.cells[0] || { x: npcTok.x, y: npcTok.y };
    const moveNpcRes = await dm.action('story_action', {
      subAction: 'move_beat_token',
      beatId,
      tokenId: npcTok.id,
      x: npcDest.x,
      y: npcDest.y,
    });
    assert.strictEqual(moveNpcRes.status, 200, `Expected 200 for moveNpcRes, got ${moveNpcRes.status}: ${moveNpcRes.data?.error}`);

    const sageRes = await dm.action('story_action', {
      subAction: 'add_beat_npc',
      beatId,
      name: 'Master Jin',
      npcRole: 'Skill Master',
      dialogue: 'Learn the Shadow Step!',
      rewardType: 'skill_book',
      rewardItemName: 'Shadow Step',
      x: 6,
      y: 6,
    });
    assert.strictEqual(sageRes.status, 200);
    const sageTok = sageRes.data.beat.arena.tokens.find((t: any) => t.name === 'Master Jin');
    // Out-of-range (> 1 Space) player talk_beat_npc is rejected
    const farTalkRes = await heroPlayer.action('story_action', {
      subAction: 'talk_beat_npc',
      beatId,
      tokenId: sageTok.id,
      characterId: heroCharId,
    });
    assert.strictEqual(farTalkRes.status, 400);

    // Move Master Jin adjacent to heroTok, then interact
    const heroTok = sageRes.data.beat.arena.tokens.find((t: any) => t.id === heroCharId && t.type === 'player');
    const adjX = Math.min(sageRes.data.beat.arena.cols - 1, Number(heroTok?.x || 0) + 1);
    const adjY = Number(heroTok?.y || 0);
    const moveSageRes = await dm.action('story_action', {
      subAction: 'move_beat_token',
      beatId,
      tokenId: sageTok.id,
      x: adjX,
      y: adjY,
      forceMove: true,
    });
    assert.strictEqual(moveSageRes.status, 200);

    const talkRes = await heroPlayer.action('story_action', {
      subAction: 'talk_beat_npc',
      beatId,
      tokenId: sageTok.id,
      characterId: heroCharId,
    });
    assert.strictEqual(talkRes.status, 200);
    const afterTalkState = await heroPlayer.get('/api/state');
    const heroAfterTalk = afterTalkState.data.characters[heroCharId];
    assert.ok(heroAfterTalk.skills.some((s: any) => s.name === 'Shadow Step'));
    assert.ok(heroAfterTalk.inventory.some((i: any) => i.name.includes('Shadow Step')));

    // Monster loot drop on defeat (HP -> 0)
    const lootMonRes = await dm.action('spawn_monster', {
      name: 'Loot Goblin',
      floor: 2,
      maxHp: 10,
      loot: { itemName: 'Goblin Crown', gold: 45, manaStones: 1 },
    });
    assert.strictEqual(lootMonRes.status, 200);
    const lootMonId = lootMonRes.data.monster.id;
    const goldBeforeDrop = heroAfterTalk.currency.gold;
    await dm.action('update_monster', { monsterId: lootMonId, hp: 0 });
    const afterDropState = await heroPlayer.get('/api/state');
    const heroAfterDrop = afterDropState.data.characters[heroCharId];
    assert.ok(heroAfterDrop.currency.gold >= goldBeforeDrop + 45);
    assert.ok(heroAfterDrop.inventory.some((i: any) => i.name === 'Goblin Crown'));

    // Edit existing beat via update_beat
    const updBeatRes = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId,
      title: 'Updated Gate Trial',
      floor: 3,
      xpReward: 150,
      gridSize: 30,
      narration: 'Updated narration text.',
    });
    assert.strictEqual(updBeatRes.status, 200);
    assert.strictEqual(updBeatRes.data.beat.title, 'Updated Gate Trial');
    assert.strictEqual(updBeatRes.data.beat.floor, 3);
    assert.strictEqual(updBeatRes.data.beat.xpReward, 150);
    assert.strictEqual(updBeatRes.data.beat.arena.cols, 30);

    // Narration Story Beat (no combat) + DM Question to Player/Group with Options + Player Answer
    const addNarBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'narration',
      title: '3F • Voice of the Administrator',
      floor: 3,
      xpReward: 50,
      narration: 'The Administrator asks why you climb the Tower.',
      presentNow: true,
      prompts: [
        {
          question: 'Why do you climb the Tower?',
          target: 'all',
          options: ['For power & glory', 'To protect my companions', 'To uncover the truth of the 100th Floor'],
        },
      ],
    });
    assert.strictEqual(addNarBeatRes.status, 200);
    const narBeat = addNarBeatRes.data.beat;
    assert.strictEqual(narBeat.beatType, 'narration');
    assert.strictEqual(narBeat.encounters.length, 0);
    assert.strictEqual(narBeat.prompts.length, 1);
    assert.strictEqual(narBeat.prompts[0].options.length, 3);

    const askPlayerRes = await dm.action('story_action', {
      subAction: 'ask_beat_prompt',
      beatId: narBeat.id,
      question: 'Do you accept the trial?',
      target: heroCharId,
      options: ['Accept the trial', 'Demand to know the reward first'],
      branches: [
        {
          option: 'Accept the trial',
          scenario: 'The crimson seal parts and the Floor Guardian grants you safe passage!',
          dmNote: 'Grant +50 XP',
          statCheckStat: 'STR',
          statCheckDc: 5,
          rewardType: 'treasure',
          rewardItemName: 'Trial Seal Amulet',
          rewardItemCategory: 'relic',
          rewardGold: 40,
          rewardManaStones: 1,
          endsInCombat: true,
          combatMonsterQty: 2,
        },
        {
          option: 'Demand to know the reward first',
          scenario: 'The Administrator chuckles and reveals a Rare Chest hidden behind the throne.',
          rewardType: 'chest',
          rewardChestTier: 'Rare',
        },
      ],
    });
    assert.strictEqual(askPlayerRes.status, 200);
    assert.strictEqual(askPlayerRes.data.beat.prompts.length, 2);
    assert.strictEqual(askPlayerRes.data.beat.prompts[1].options.length, 2);
    assert.strictEqual(askPlayerRes.data.beat.prompts[1].branches.length, 2);
    const targetedPromptId = askPlayerRes.data.beat.prompts[1].id;

    const ansPromptRes = await heroPlayer.action('story_action', {
      subAction: 'answer_beat_prompt',
      beatId: narBeat.id,
      promptId: targetedPromptId,
      answer: 'Accept the trial',
    });
    assert.strictEqual(ansPromptRes.status, 200);
    const updatedPrompt = ansPromptRes.data.beat.prompts.find((p: any) => p.id === targetedPromptId);
    assert.strictEqual(updatedPrompt.answers.length, 1);
    assert.strictEqual(updatedPrompt.answers[0].characterId, heroCharId);
    assert.strictEqual(updatedPrompt.triggeredOption, 'Accept the trial');
    assert.match(updatedPrompt.triggeredScenario, /Floor Guardian grants you safe passage/i);
    assert.strictEqual(updatedPrompt.triggeredStatCheckResults.length, 1);
    assert.strictEqual(updatedPrompt.triggeredStatCheckResults[0].passed, true);
    assert.ok(updatedPrompt.triggeredRewardSummary.includes('Trial Seal Amulet'));
    assert.strictEqual(ansPromptRes.data.beat.status, 'resolved');
    assert.ok(updatedPrompt.spawnedCombatBeatId);
    const spawnedCombatBeat = ansPromptRes.data.storyBeats.find((b: any) => b.id === updatedPrompt.spawnedCombatBeatId);
    assert.ok(spawnedCombatBeat);
    assert.strictEqual(spawnedCombatBeat.beatType, 'combat');
    assert.strictEqual(spawnedCombatBeat.encounters.length, 2);

    // Clear the narration beat's auto-spawned monsters so Suite 12 level-up & gacha checks start from baseline XP
    for (const tok of spawnedCombatBeat.arena.tokens.filter((t: any) => t.type === 'monster')) {
      await dm.action('remove_monster', { monsterId: tok.id });
    }
    const resetHeroAfterNar = await dm.get('/api/state');
    const heroAfterNar = resetHeroAfterNar.data.characters[heroCharId];
    if (heroAfterNar.xp > 0) {
      await dm.action('update_character', { characterId: heroCharId, xp: 0 });
    }

    const sysToastRes = await dm.action('broadcast_toast', {
      title: 'SYSTEM NOTICE',
      category: 'info',
      target: 'all',
      message: 'Gate opens!',
    });
    assert.strictEqual(sysToastRes.status, 200);
    assert.strictEqual(sysToastRes.data.toast.message, 'SYSTEM: Gate opens!');

    const awardBeat = await dm.action('story_action', {
      subAction: 'award_beat_treasure',
      beatId,
      characterId: heroCharId,
    });
    assert.strictEqual(awardBeat.status, 200);

    // --- Suite 11b: Stats & Equipment Locked During Active Session + Active Beat ---
    const lockedStat = await heroPlayer.action('allocate_stat', { statKey: 'STR', amount: 1 });
    assert.strictEqual(lockedStat.status, 403);
    const lockedEquip = await heroPlayer.action('equipment_action', { subAction: 'unequip', slot: 'mainHand' });
    assert.strictEqual(lockedEquip.status, 403);

    // Stop session to unlock build modifications
    await dm.action('session_control', { action: 'stop' });

    // --- Suite 12 & 12b: Stat Allocation, Level Up & Passive Skill Gacha ---
    const beforeXpState = await heroPlayer.get('/api/state');
    const heroBefore = beforeXpState.data.characters[heroCharId];
    assert.strictEqual(heroBefore.level, 1);
    // Difficult start: fragile Level 1 character with default 10s and limited starting points
    assert.strictEqual(heroBefore.maxHp, BALANCE.start.maxHp);
    assert.strictEqual(heroBefore.maxMp, BALANCE.start.maxMp);
    assert.strictEqual(heroBefore.stats.STR, BALANCE.start.defaultStat);
    const prevPts = heroBefore.unspentStatPoints;
    assert.strictEqual(prevPts, BALANCE.start.unspentStatPoints);
    const prevStr = heroBefore.stats.STR;

    const alloc = await heroPlayer.action('allocate_stat', { statKey: 'STR', amount: 3 });
    assert.strictEqual(alloc.status, 200);
    assert.strictEqual(alloc.data.character.stats.STR, prevStr + 3);
    assert.strictEqual(alloc.data.character.unspentStatPoints, prevPts - 3);

    await dm.action('story_action', {
      subAction: 'award_beat_xp',
      beatId,
      characterId: heroCharId,
      xpReward: 120,
    });
    const lvlUpRes = await heroPlayer.action('level_up', {});
    assert.strictEqual(lvlUpRes.status, 200);
    const afterXpState = await heroPlayer.get('/api/state');
    const heroAfter = afterXpState.data.characters[heroCharId];
    assert.strictEqual(heroAfter.level, 2);
    assert.strictEqual(heroAfter.xp, (heroBefore.xp || 0) + 20);
    assert.strictEqual(heroAfter.unspentStatPoints, prevPts - 1);
    assert.strictEqual(heroAfter.passiveTickets, 1);
    // Power compounds on level-up: at least +5 Max HP and +2 Max MP (more with VIT/INT modifiers;
    // Suite 7 swapped in a custom stat formula, so modifiers are positive here)
    assert.ok(heroAfter.maxHp >= heroBefore.maxHp + BALANCE.levelUp.baseHp);
    assert.ok(heroAfter.maxMp >= heroBefore.maxMp + BALANCE.levelUp.baseMp);
    assert.strictEqual(heroAfter.xpToNext, xpToNextForLevel(2));

    const gachaDraw = await heroPlayer.action('roll_passive_gacha', {});
    assert.strictEqual(gachaDraw.status, 200);
    assert.ok(
      ['Normal', 'Advanced', 'Rare', 'Super Rare', 'Super Super Rare', 'Legendary', 'Mythic'].includes(gachaDraw.data.tier),
    );
    assert.strictEqual(gachaDraw.data.character.passiveTickets, 0);
    assert.ok(gachaDraw.data.declineGold > 0 && gachaDraw.data.declineXp > 0);

    const acceptDraw = await heroPlayer.action('resolve_passive_gacha', { decision: 'accept' });
    assert.strictEqual(acceptDraw.status, 200);
    assert.strictEqual(acceptDraw.data.character.passives.length, 1);

    const blockedLvlUp = await heroPlayer.action('level_up', {});
    assert.strictEqual(blockedLvlUp.status, 400);

    await dm.action('grant_xp', { characterId: heroCharId, xp: 200 });
    const lvlUp2 = await heroPlayer.action('level_up', {});
    assert.strictEqual(lvlUp2.status, 200);

    const gachaDraw2 = await heroPlayer.action('roll_passive_gacha', {});
    assert.strictEqual(gachaDraw2.status, 200);
    const goldBeforeDecline = Number(gachaDraw2.data.character.currency?.gold || 0);
    const declineDraw = await heroPlayer.action('resolve_passive_gacha', { decision: 'decline' });
    assert.strictEqual(declineDraw.status, 200);
    assert.ok(declineDraw.data.character.currency.gold > goldBeforeDecline);
    assert.strictEqual(declineDraw.data.character.passives.length, 1);

    const poolState = await heroPlayer.get('/api/state');
    assert.strictEqual(poolState.data.passiveGacha.pool.length, 200);

    const gachaEmpty = await heroPlayer.action('roll_passive_gacha', {});
    assert.strictEqual(gachaEmpty.status, 400);

    // --- Suite 13: Stat Milestone Awakening at STR 20 ---
    const neededStr = Math.max(0, 20 - Number(heroAfter.stats.STR || 14));
    if (neededStr > 0) {
      const awkAlloc = await heroPlayer.action('allocate_stat', { statKey: 'STR', amount: neededStr });
      assert.strictEqual(awkAlloc.status, 200);
    }
    const awkState = await heroPlayer.get('/api/state');
    assert.ok(awkState.data.characters[heroCharId].skills.some((s: any) => s.name === 'Titan Cleave'));
    const strMilestones = (awkState.data.mechanics.statMilestones || [])
      .filter((m: any) => m.statKey === 'STR')
      .map((m: any) => m.threshold);
    assert.deepStrictEqual(strMilestones, [20, 40, 60, 80, 100]);
    assert.ok(Array.isArray(awkState.data.playerHistory) && awkState.data.playerHistory.length > 0);
    assert.ok(Array.isArray(awkState.data.characters[heroCharId].history) && awkState.data.characters[heroCharId].history.length > 0);

    // --- Suite 14: Two-Step Identifier Check & DM First-Time Email Setup ---
    const unknownCheck = await unauth.post('/api/auth/check-identifier', { identifier: 'not-invited@tower.gg' });
    assert.strictEqual(unknownCheck.status, 404);
    assert.strictEqual(unknownCheck.data.error, 'You are not allowed to enter the Tower');

    const invitedPlayerCheck = await unauth.post('/api/auth/check-identifier', { identifier: 'hero@test.gg' });
    assert.strictEqual(invitedPlayerCheck.status, 200);
    assert.strictEqual(invitedPlayerCheck.data.found, true);

    const dmCheckClient = new CookieClient(baseUrl);
    const dmFirstTry = await dmCheckClient.post('/api/auth/login', {
      identifier: 'jairusjimenez@live.com',
      password: 'random-password-123',
    });
    assert.strictEqual(dmFirstTry.status, 200);
    assert.strictEqual(dmFirstTry.data.requiresDmSetup, true);

    const dmSetupRes = await dmCheckClient.post('/api/auth/dm-setup', {
      email: 'jairusjimenez@live.com',
      newUsername: 'jairus_dm',
      newPassword: 'secret-dm-pass',
    });
    assert.strictEqual(dmSetupRes.status, 200);
    assert.strictEqual(dmSetupRes.data.session.role, 'dm');
    assert.strictEqual((await dmCheckClient.post('/api/auth/login', { identifier: 'jairus_dm', password: 'wrong' })).status, 401);
    const dmGoodLogin = await dmCheckClient.post('/api/auth/login', {
      identifier: 'jairus_dm',
      password: 'secret-dm-pass',
    });
    assert.strictEqual(dmGoodLogin.status, 200);
    assert.strictEqual(dmGoodLogin.data.session.role, 'dm');

    // --- Suite 15: Player-to-Player Item Trade ---
    const addTradeItemRes = await heroPlayer.action('inventory_action', {
      subAction: 'add',
      characterId: heroCharId,
      item: { name: 'Trade Potion', category: 'consumable', qty: 3 },
    });
    assert.strictEqual(addTradeItemRes.status, 200);
    const tradeItemId = addTradeItemRes.data.character.inventory.find((i: any) => i.name === 'Trade Potion').id;
    const tradeRes = await heroPlayer.action('inventory_action', {
      subAction: 'trade',
      characterId: heroCharId,
      targetCharacterId: firstCharId,
      itemId: tradeItemId,
      qty: 2,
    });
    assert.strictEqual(tradeRes.status, 200);
    const postTradeState = await dm.get('/api/state');
    assert.strictEqual(postTradeState.data.characters[heroCharId].inventory.find((i: any) => i.name === 'Trade Potion').qty, 1);
    assert.strictEqual(postTradeState.data.characters[firstCharId].inventory.find((i: any) => i.name === 'Trade Potion').qty, 2);

    // --- Suite 16: Regression Coverage (Stat Refunds, AGI AC, Turn Isolation, Formulas, Upload Validation, Zero Chests, HP Masking) ---
    // 16a. Cannot refund STR below unlocked awakening threshold (20)
    const blockRefundAwk = await heroPlayer.action('allocate_stat', { statKey: 'STR', amount: -1 });
    assert.strictEqual(blockRefundAwk.status, 400);

    // 16b. Invalid custom formula rejected before mutating state
    const badMech = await dm.action('update_mechanics', { statFormula: 'SCORE + (' });
    assert.strictEqual(badMech.status, 400);

    // 16c. Invalid image upload rejected instead of falling back to SVG synth
    const badArt = await heroPlayer.action('generate_character_art', {
      uploadedImageDataUrl: 'data:text/plain;base64,aGVsbG8=',
    });
    assert.strictEqual(badArt.status, 400);

    // 16d. Explicit gold: 0 / manaStones: 0 preserved in add_beat_chest
    const zeroChestRes = await dm.action('story_action', {
      subAction: 'add_beat_chest',
      beatId,
      name: 'Empty Coin Chest',
      x: 1,
      y: 2,
      gold: 0,
      manaStones: 0,
      itemName: 'Mystery Key',
    });
    assert.strictEqual(zeroChestRes.status, 200);
    const addedZeroChest = zeroChestRes.data.beat.arena.chests.find((c: any) => c.name === 'Empty Coin Chest');
    assert.strictEqual(addedZeroChest.gold, 0);
    assert.strictEqual(addedZeroChest.manaStones, 0);

    // 16e. End turn blocks spoofing another player's characterId and enforces active turn order
    const spoofEndTurn = await firstPlayer.action('initiative_action', {
      subAction: 'end_turn',
      characterId: heroCharId,
    });
    assert.strictEqual(spoofEndTurn.status, 403);

    // 16f. Monster exact HP masked in inflict_damage response when showExactMonsterHpToPlayers=false
    await dm.action('update_mechanics', { showExactMonsterHpToPlayers: false });
    const maskedMonSpawn = await dm.action('spawn_monster', {
      name: 'Veiled Golem',
      floor: 1,
      maxHp: 40,
      ac: 10,
      dr: 0,
      hiddenFromPlayers: false,
    });
    assert.strictEqual(maskedMonSpawn.status, 200);
    const maskedDmg = await heroPlayer.action('inflict_damage', {
      monsterId: maskedMonSpawn.data.monster.id,
      diceFormula: '2d6+1',
      damageType: 'Physical',
      includeStatMod: false,
    });
    assert.strictEqual(maskedDmg.status, 200);
    assert.strictEqual(maskedDmg.data.monster.hp, null);
    assert.strictEqual(maskedDmg.data.monster.maxHp, null);
    assert.strictEqual(maskedDmg.data.monster.ac, 0);
    assert.strictEqual(maskedDmg.data.monster.observedByViewer, false);
    assert.ok(maskedDmg.data.monster.healthTier);
    assert.ok(maskedDmg.data.logEntry?.rollDetails?.breakdown);

    // 16g. Per-player Observe reveals monster HP & stats only to that player, limited to once per turn
    const preObsPlayerState = await heroPlayer.get('/api/state');
    const preObsMon = preObsPlayerState.data.monsters.find((m: any) => m.id === maskedMonSpawn.data.monster.id);
    assert.strictEqual(preObsMon.hp, null);
    assert.strictEqual(preObsMon.ac, 0);
    assert.strictEqual(preObsMon.observedByViewer, false);

    const obsBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Observe Trial',
      floor: 1,
      beatType: 'combat',
      presentNow: true,
      encounters: [{ name: 'Scout Hound', floor: 1, maxHp: 30, ac: 13, dr: 2, attackFormula: '1d20+4', damageFormula: '1d6+2' }],
    });
    assert.strictEqual(obsBeatRes.status, 200);
    assert.ok(
      (obsBeatRes.data.beat.arena.tokens || []).some((t: any) => t.type === 'monster'),
      'presentNow combat beat must auto-spawn attached monsters',
    );
    const obsBeatState = await dm.get('/api/state');
    const obsBeat = obsBeatState.data.storyBeats.find((b: any) => b.id === obsBeatRes.data.beat.id);
    const obsHeroTok = obsBeat.arena.tokens.find((t: any) => t.id === heroCharId && t.type === 'player');
    const obsMonTok = obsBeat.arena.tokens.find((t: any) => t.type === 'monster');
    assert.ok(obsHeroTok && obsMonTok);
    const adjMonX = Math.min(obsBeat.arena.cols - 1, Number(obsHeroTok.x || 0) + 1);
    const adjMonY = Number(obsHeroTok.y || 0);
    await dm.action('story_action', {
      subAction: 'move_beat_token',
      beatId: obsBeat.id,
      tokenId: obsMonTok.id,
      x: adjMonX,
      y: adjMonY,
      forceMove: true,
    });
    // Ensure heroCharId's turn in initiative
    let obsInitState = await dm.get('/api/state');
    const obsMaxTurns = (obsInitState.data.combat?.combatants || []).length || 1;
    for (let s = 0; s < obsMaxTurns; s++) {
      const curComb = obsInitState.data.combat?.combatants?.[obsInitState.data.combat?.turnIndex ?? 0];
      if (!curComb || curComb.id === heroCharId) break;
      await dm.action('initiative_action', { subAction: 'next_turn' });
      obsInitState = await dm.get('/api/state');
    }
    const obsActionRes = await heroPlayer.action('story_action', {
      subAction: 'observe_beat_cell',
      beatId: obsBeat.id,
      tokenId: heroCharId,
      x: adjMonX,
      y: adjMonY,
    });
    assert.strictEqual(obsActionRes.status, 200, `Expected 200 for observe_beat_cell, got ${obsActionRes.status}: ${obsActionRes.data?.error}`);
    assert.strictEqual(obsActionRes.data.observedMonster, true);
    assert.strictEqual(obsActionRes.data.monster.observedByViewer, true);
    assert.strictEqual(obsActionRes.data.monster.maxHp, 30);
    assert.strictEqual(obsActionRes.data.monster.ac, 13);
    assert.strictEqual(obsActionRes.data.monster.dr, 2);

    const postObsPlayerState = await heroPlayer.get('/api/state');
    const postObsMon = postObsPlayerState.data.monsters.find((m: any) => m.id === obsMonTok.id);
    assert.strictEqual(postObsMon.observedByViewer, true);
    assert.strictEqual(postObsMon.hp, 30);
    assert.strictEqual(postObsMon.ac, 13);

    // Second Observe on the same turn is rejected
    const secondObsRes = await heroPlayer.action('story_action', {
      subAction: 'observe_beat_cell',
      beatId: obsBeat.id,
      tokenId: heroCharId,
      x: adjMonX,
      y: adjMonY,
    });
    assert.strictEqual(secondObsRes.status, 400);

    await dm.action('story_action', { subAction: 'delete_beat', beatId: obsBeat.id });

    // --- Suite 17: Attack Roll vs Monster AC & Post-Combat Rest Spots ---
    await dm.action('update_mechanics', { showExactMonsterHpToPlayers: true });
    // 17a. Attack roll vs AC (hit or miss matches d20 + modifiers vs target AC)
    const highAcMon = await dm.action('spawn_monster', {
      name: 'Adamantite Statue',
      floor: 1,
      maxHp: 50,
      ac: 60,
      dr: 0,
      hiddenFromPlayers: false,
    });
    assert.strictEqual(highAcMon.status, 200);
    const highAcAtk = await heroPlayer.action('inflict_damage', {
      monsterId: highAcMon.data.monster.id,
      diceFormula: '1d8+2',
      damageType: 'Physical',
      includeStatMod: true,
      attackRoll: true,
    });
    assert.strictEqual(highAcAtk.status, 200);
    assert.ok(highAcAtk.data.attackRoll);
    if (highAcAtk.data.attackRoll.crit) {
      assert.strictEqual(highAcAtk.data.hit, true);
    } else {
      assert.strictEqual(highAcAtk.data.miss, true);
      assert.strictEqual(highAcAtk.data.finalDamage, 0);
      assert.strictEqual(highAcAtk.data.monster.hp, null);
      const dmHighAcState = await dm.get('/api/state');
      assert.strictEqual(dmHighAcState.data.monsters.find((m: any) => m.id === highAcMon.data.monster.id).hp, 50);
    }

    const lowAcMon = await dm.action('spawn_monster', {
      name: 'Target Dummy',
      floor: 1,
      maxHp: 50,
      ac: 1,
      dr: 0,
      hiddenFromPlayers: false,
    });
    assert.strictEqual(lowAcMon.status, 200);
    const lowAcAtk = await heroPlayer.action('inflict_damage', {
      monsterId: lowAcMon.data.monster.id,
      diceFormula: '1d8+2',
      damageType: 'Physical',
      includeStatMod: true,
      attackRoll: true,
    });
    assert.strictEqual(lowAcAtk.status, 200);
    assert.ok(lowAcAtk.data.attackRoll);
    if (lowAcAtk.data.attackRoll.fumble) {
      assert.strictEqual(lowAcAtk.data.miss, true);
      assert.strictEqual(lowAcAtk.data.finalDamage, 0);
    } else {
      assert.strictEqual(lowAcAtk.data.hit, true);
      assert.ok(lowAcAtk.data.finalDamage >= 1);
      assert.strictEqual(lowAcAtk.data.monster.hp, null);
      const dmLowAcState = await dm.get('/api/state');
      assert.ok(dmLowAcState.data.monsters.find((m: any) => m.id === lowAcMon.data.monster.id).hp < 50);
    }

    // 17b. Rest Spots are blocked while active beat still has living monsters, allowed after combat
    const restSpotBeatRes = await dm.action('story_action', {
      subAction: 'add_beat_rest_spot',
      beatId,
      x: 2,
      y: 2,
    });
    assert.strictEqual(restSpotBeatRes.status, 200);
    const restSpotId = restSpotBeatRes.data.beat.arena.restSpots[0].id;

    // Beat `beatId` has an active Bridge Sentinel on its arena -> resting must fail with 400
    const blockedRestUse = await heroPlayer.action('story_action', {
      subAction: 'use_beat_rest_spot',
      beatId,
      restSpotId,
      characterId: heroCharId,
    });
    assert.strictEqual(blockedRestUse.status, 400);
    const blockedDmRest = await dm.action('story_action', { subAction: 'grant_rest_spot', beatId });
    assert.strictEqual(blockedDmRest.status, 400);

    // Defeat all monsters remaining on active arenas so combat ends
    const stateBeforeRest = await dm.get('/api/state');
    for (const m of stateBeforeRest.data.monsters || []) {
      if (Number(m.hp ?? 0) > 0) {
        await dm.action('update_monster', { monsterId: m.id, hp: 0 });
      }
    }
    // Clear any leftover pending reactions so party is out of combat
    for (const r of stateBeforeRest.data.pendingReactions || []) {
      await dm.action('resolve_reaction', { reactionId: r.id, choice: 'accept' });
    }

    // Lower hero's HP/MP and verify Rest Spot restores +50% Max HP & MP once (plus any rolled rest-spot passives)
    const freshBeforeRest = await dm.get('/api/state');
    const heroBeforeRest = freshBeforeRest.data.characters[heroCharId];
    const heroMaxHpNow = heroBeforeRest.maxHp;
    const heroMaxMpNow = heroBeforeRest.maxMp;
    const heroRestPMods = computePassiveModifiers(heroBeforeRest);
    await dm.action('update_character', { characterId: heroCharId, updates: { hp: 1, mp: 0 } });

    const useRestRes = await heroPlayer.action('story_action', {
      subAction: 'use_beat_rest_spot',
      beatId,
      restSpotId,
      characterId: heroCharId,
    });
    assert.strictEqual(useRestRes.status, 200);
    const afterRestState = await heroPlayer.get('/api/state');
    assert.strictEqual(
      afterRestState.data.characters[heroCharId].hp,
      Math.min(
        heroMaxHpNow,
        1 + Math.ceil(heroMaxHpNow * BALANCE.restSpot.hpPct) + heroRestPMods.restSpotBonusHp + heroRestPMods.healingReceivedBonus,
      ),
    );
    assert.strictEqual(
      afterRestState.data.characters[heroCharId].mp,
      Math.min(heroMaxMpNow, Math.ceil(heroMaxMpNow * BALANCE.restSpot.mpPct) + heroRestPMods.restSpotBonusMp),
    );

    // Cannot rest at the same Rest Spot a second time
    const repeatRestRes = await heroPlayer.action('story_action', {
      subAction: 'use_beat_rest_spot',
      beatId,
      restSpotId,
      characterId: heroCharId,
    });
    assert.strictEqual(repeatRestRes.status, 400);

    // DM can also grant a post-combat Rest Spot directly
    const dmGrantRest = await dm.action('story_action', { subAction: 'grant_rest_spot', beatId });
    assert.strictEqual(dmGrantRest.status, 200);

    // ── SUITE 18: 200 Passive Skills Tier Rebalance, Sheet & Combat Integration ─
    console.log('Running Suite 18: Passive Skills Tier Rebalance & Combat Integration...');
    assert.strictEqual(PASSIVE_SKILL_POOL.length, 200);
    const sparring = PASSIVE_SKILL_POOL.find((p) => p.name === 'Sparring Habit');
    const eternalMonarch = PASSIVE_SKILL_POOL.find((p) => p.name === 'Eternal Monarch');
    const unarmoredGrace = PASSIVE_SKILL_POOL.find((p) => p.name === 'Unarmored Grace');
    const irregularAuth = PASSIVE_SKILL_POOL.find((p) => p.name === 'Irregular Authority');
    const quickRecovery = PASSIVE_SKILL_POOL.find((p) => p.name === 'Quick Recovery');
    assert.ok(sparring && sparring.description.includes('lvl 1-10 monsters'));
    assert.ok(eternalMonarch && eternalMonarch.description.includes('Revive 100% HP & MP (1/combat)'));
    assert.ok(unarmoredGrace && irregularAuth && quickRecovery);

    // Grant Sparring Habit + Irregular Authority + Eternal Monarch + Quick Recovery to hero via DM update
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: {
        passives: [sparring, irregularAuth, eternalMonarch, quickRecovery, unarmoredGrace],
      },
    });
    const pStateRes = await heroPlayer.get('/api/state');
    const pHero = pStateRes.data.characters[heroCharId];
    const pMods = computePassiveModifiers(pHero);
    assert.strictEqual(pMods.damageBonusVsLowLevel, 1);
    assert.strictEqual(pMods.ignoreAllEnemyDr, true);
    assert.strictEqual(pMods.revivePerCombatPct, 100);
    assert.strictEqual(pMods.reviveMpAlso, true);
    assert.strictEqual(pMods.restSpotBonusHp, 3);

    // Verify Irregular Authority ignores enemy DR + Sparring Habit adds +1 vs Floor 1-10 monster
    const drDummy = await dm.action('spawn_monster', {
      name: 'Armored Dummy',
      floor: 2,
      maxHp: 50,
      ac: 5,
      dr: 10,
    });
    assert.strictEqual(drDummy.status, 200);
    const dummyId = drDummy.data.monster.id;
    const hitDummy = await heroPlayer.action('inflict_damage', {
      monsterId: dummyId,
      rawDamage: 5,
      damageType: 'Physical',
      includeStatMod: false,
    });
    assert.strictEqual(hitDummy.status, 200);
    // 5 raw + 1 Sparring Habit (floor 2 <= 10) + floor(WEAPON_BONUS/2), 10 DR ignored by Irregular Authority
    const expectedWeaponBonus = Math.floor(Number(pHero.equipment?.mainHand?.attackBonus || 0) / 2);
    assert.strictEqual(hitDummy.data.finalDamage, 5 + 1 + expectedWeaponBonus);

    // Verify Eternal Monarch revives at 100% HP & MP once per combat on fatal hit
    await dm.action('update_character', { characterId: heroCharId, updates: { hp: 5, mp: 1 } });
    const fatalHit = await dm.action('monster_attack', {
      monsterId: dummyId,
      targetCharacterId: heroCharId,
      customDamage: 999,
    });
    assert.strictEqual(fatalHit.status, 200);
    if (fatalHit.data.reactive && fatalHit.data.reaction?.id) {
      const reactRes = await heroPlayer.action('resolve_reaction', {
        reactionId: fatalHit.data.reaction.id,
        choice: 'accept',
      });
      assert.strictEqual(reactRes.status, 200);
    }
    const postReviveState = await heroPlayer.get('/api/state');
    const revivedHero = postReviveState.data.characters[heroCharId];
    assert.strictEqual(revivedHero.hp, revivedHero.maxHp);
    assert.strictEqual(revivedHero.mp, revivedHero.maxMp);

    // Defeat dummyId and verify defeatSummary is returned for the MONSTER DEFEATED modal
    const killDummy = await heroPlayer.action('inflict_damage', {
      monsterId: dummyId,
      rawDamage: 999,
      damageType: 'Physical',
      includeStatMod: false,
    });
    assert.strictEqual(killDummy.status, 200);
    assert.ok(killDummy.data.defeatSummary);
    assert.strictEqual(killDummy.data.defeatSummary.monsterName, 'Armored Dummy');
    assert.ok(killDummy.data.defeatSummary.xpGained > 0);
    assert.ok(killDummy.data.defeatSummary.goldGained >= 0);

    // ------------------------------------------------------------------
    // Suite 19: Tactical Ranged Combat (PER, Wall LoS, Cover & Point-Blank)
    // ------------------------------------------------------------------
    console.log('Running Suite 19: Tactical Ranged Combat...');

    // Unit checks on evaluateRangedShot
    const clearShot = evaluateRangedShot({
      startX: 1,
      startY: 5,
      targetX: 4,
      targetY: 5,
      maxRange: 4,
      isRanged: true,
      terrain: [],
      tokens: [],
    });
    assert.strictEqual(clearShot.blockedByTerrain, false);
    assert.strictEqual(clearShot.totalHitPenalty, 0);

    const wallShot = evaluateRangedShot({
      startX: 1,
      startY: 5,
      targetX: 4,
      targetY: 5,
      maxRange: 4,
      isRanged: true,
      terrain: [{ x: 2, y: 5, kind: 'rock', label: 'Wall' } as { x: number; y: number }],
      tokens: [],
    });
    assert.strictEqual(wallShot.blockedByTerrain, true);

    const coverAndPbShot = evaluateRangedShot({
      startX: 1,
      startY: 5,
      targetX: 5,
      targetY: 5,
      maxRange: 4,
      isRanged: true,
      terrain: [],
      tokens: [
        { id: 'ally-1', type: 'player', x: 2, y: 5 },
        { id: 'mon-2', type: 'monster', x: 3, y: 5 },
        { id: 'npc-1', type: 'npc', x: 4, y: 5 },
      ],
      attackerId: 'p1',
      attackerType: 'player',
      targetId: 'mon-target',
    });
    assert.strictEqual(coverAndPbShot.coverPenalty, 4); // capped at -4
    assert.strictEqual(coverAndPbShot.frontFriendlyId, 'ally-1');

    const pointBlankShot = evaluateRangedShot({
      startX: 1,
      startY: 5,
      targetX: 2,
      targetY: 5,
      maxRange: 4,
      isRanged: true,
      terrain: [],
      tokens: [],
    });
    assert.strictEqual(pointBlankShot.pointBlankPenalty, 2);
    assert.strictEqual(pointBlankShot.totalHitPenalty, 2);

    // Equip hero with a ranged bow BEFORE presenting beat (equipment is locked during active beat)
    const addBow = await dm.action('inventory_action', {
      characterId: heroCharId,
      subAction: 'add',
      item: {
        name: 'Test Shortbow',
        category: 'weapon',
        slot: 'mainHand',
        qty: 1,
        damageDice: '1d6+1',
        damageType: 'Piercing (Ranged)',
        rangeSpaces: 4,
        attackBonus: 3,
      },
    });
    assert.strictEqual(addBow.status, 200);
    const bowItem = (addBow.data.character?.inventory || []).find((i: { name: string }) => i.name === 'Test Shortbow');
    assert.ok(bowItem?.id);
    const equipBow = await dm.action('equipment_action', {
      characterId: heroCharId,
      subAction: 'equip',
      itemId: bowItem.id,
    });
    assert.strictEqual(equipBow.status, 200);

    // Server integration: Create a beat with wall + melee & ranged monsters
    const rangedBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Ranged LoS Test Beat',
      floor: 1,
      beatType: 'combat',
      encounters: [
        { name: 'Melee Slime', maxHp: 50, ac: 10, dr: 0, startX: 6, startY: 6, attackFormula: '1d20+5', damageFormula: '1d6+2' },
        { name: 'Goblin Archer', maxHp: 40, ac: 10, dr: 0, rangeSpaces: 4, startX: 7, startY: 9, attackFormula: '1d20+5', damageFormula: '1d6+2' },
      ],
    });
    assert.strictEqual(rangedBeatRes.status, 200);
    const rBeatId = rangedBeatRes.data.beat.id as string;
    await dm.action('story_action', { subAction: 'present_beat', beatId: rBeatId });

    // Place wall at (4, 5)
    const wallPlace = await dm.action('story_action', {
      subAction: 'toggle_beat_terrain',
      beatId: rBeatId,
      x: 4,
      y: 5,
      kind: 'rock',
      label: 'Stone Pillar',
    });
    assert.strictEqual(wallPlace.status, 200);

    const rStateRes = await dm.get('/api/state');
    const rBeat = (rStateRes.data.storyBeats || []).find((b: { id: string }) => b.id === rBeatId);
    assert.ok(rBeat);
    const meleeMon = (rStateRes.data.monsters || []).find((m: { name: string }) => m.name === 'Melee Slime');
    const archerMon = (rStateRes.data.monsters || []).find((m: { name: string }) => m.name === 'Goblin Archer');
    assert.ok(meleeMon && archerMon);
    assert.strictEqual(meleeMon.rangeSpaces, 1);
    assert.strictEqual(archerMon.rangeSpaces, 4);

    const advanceTurnTo = async (targetId: string) => {
      for (let step = 0; step < 20; step++) {
        const st = await dm.get('/api/state');
        const comb = st.data.combat?.combatants?.[st.data.combat?.turnIndex ?? 0];
        if (!comb || comb.id === targetId) return;
        await dm.action('initiative_action', { subAction: 'next_turn' });
      }
    };

    const moveHero = await dm.action('story_action', { subAction: 'move_beat_token', beatId: rBeatId, tokenId: heroCharId, x: 2, y: 5 });
    assert.strictEqual(moveHero.status, 200);

    await advanceTurnTo(heroCharId);
    const wallBlockedPlayer = await heroPlayer.action('inflict_damage', {
      monsterId: meleeMon.id,
      beatId: rBeatId,
      diceFormula: '1d6+1',
      damageType: 'Piercing (Ranged)',
      includeStatMod: true,
      attackRoll: true,
    });
    assert.strictEqual(wallBlockedPlayer.status, 400);
    assert.ok(String(wallBlockedPlayer.data.error || '').toLowerCase().includes('impassable terrain'), wallBlockedPlayer.data.error);

    // Melee Slime at (5,5) cannot attack hero at (2,5) (1 Sp max)
    await advanceTurnTo(meleeMon.id);
    const meleeOutOfRange = await dm.action('monster_attack', {
      monsterId: meleeMon.id,
      targetCharacterId: heroCharId,
    });
    assert.strictEqual(meleeOutOfRange.status, 400);
    assert.ok(String(meleeOutOfRange.data.error || '').toLowerCase().includes('out of range'), meleeOutOfRange.data.error);

    // Goblin Archer at (6,8) can attack hero at (6,5) (3 Sp away) when hero moves to (6,5), and uses PER for player shots
    await advanceTurnTo(heroCharId);
    await dm.action('story_action', { subAction: 'move_beat_token', beatId: rBeatId, tokenId: heroCharId, x: 6, y: 5 });
    await advanceTurnTo(archerMon.id);
    const archerHit = await dm.action('monster_attack', {
      monsterId: archerMon.id,
      targetCharacterId: heroCharId,
    });
    assert.strictEqual(archerHit.status, 200);
    if (archerHit.data.reactive && archerHit.data.reaction?.id) {
      await heroPlayer.action('resolve_reaction', { reactionId: archerHit.data.reaction.id, choice: 'accept' });
    }

    await advanceTurnTo(heroCharId);
    const playerPerShot = await heroPlayer.action('inflict_damage', {
      monsterId: archerMon.id,
      beatId: rBeatId,
      diceFormula: '1d6+1',
      damageType: 'Piercing (Ranged)',
      includeStatMod: true,
      attackRoll: true,
    });
    assert.strictEqual(playerPerShot.status, 200);
    if (playerPerShot.data.attackRoll) {
      assert.ok(String(playerPerShot.data.attackRoll.breakdown).includes('[PER]'));
    }

    // Verify recentArenaFx events are recorded and RBAC-filtered for hidden monsters
    const fxStateRes = await heroPlayer.get('/api/state');
    const fxList = fxStateRes.data.recentArenaFx || [];
    assert.ok(fxList.some((fx: { beatId: string; kind: string }) => fx.beatId === rBeatId && fx.kind === 'ranged'));

    // Hide archerMon and verify non-DM players no longer see FX involving archerMon
    await dm.action('update_monster', { monsterId: archerMon.id, hiddenFromPlayers: true });
    const hiddenFxState = await heroPlayer.get('/api/state');
    assert.ok(
      !(hiddenFxState.data.recentArenaFx || []).some(
        (fx: { attackerId?: string; targetId?: string }) => fx.attackerId === archerMon.id || fx.targetId === archerMon.id,
      ),
    );

    console.log('ALL 19 PRODUCTION TEST SUITES PASSED!');

    // ------------------------------------------------------------------
    // Suite 20: Session Chronicle, RBAC & Google Doc Webhook Export
    // ------------------------------------------------------------------
    console.log('Running Suite 20: Session Chronicle & Google Doc Export...');

    // 1. DM state has lossless sessionChronicle from earlier suites; non-DM receives empty chronicle & 403 on action
    const dmChronicleState = await dm.get('/api/state');
    assert.ok(Array.isArray(dmChronicleState.data.sessionChronicle));
    assert.ok(dmChronicleState.data.sessionChronicle.length > 0);
    assert.strictEqual(dmChronicleState.data.chronicleIntegrations?.targetFolderUrl, 'https://drive.google.com/drive/folders/1fY8URu1zmJKB6sKNtDza-V0fNsGdFRNW?usp=sharing');

    const playerChronicleState = await heroPlayer.get('/api/state');
    assert.strictEqual((playerChronicleState.data.sessionChronicle || []).length, 0);
    assert.strictEqual((playerChronicleState.data.sessionRecaps || []).length, 0);
    assert.strictEqual(playerChronicleState.data.chronicleIntegrations, undefined);

    const playerChronicleBlocked = await heroPlayer.action('chronicle_action', { subAction: 'add_note', text: 'Hack note' });
    assert.strictEqual(playerChronicleBlocked.status, 403);

    // 2. DM adds table-talk note & saves narrative draft
    const addNoteRes = await dm.action('chronicle_action', {
      subAction: 'add_note',
      text: 'The party argued with a goblin for 5 minutes.',
    });
    assert.strictEqual(addNoteRes.status, 200);
    assert.strictEqual(addNoteRes.data.entry.category, 'dm_note');

    const saveDraftRes = await dm.action('chronicle_action', {
      subAction: 'save_narrative',
      sessionNumber: 1,
      title: 'The Goblin Debate',
      directorNotes: 'Include the goblin joke.',
      generatedNarrative: '## The Door Incident\n> **[NEW ACHIEVEMENT! Certified Door Debater!]**\n> You yelled at wood.',
    });
    assert.strictEqual(saveDraftRes.status, 200);
    assert.strictEqual(saveDraftRes.data.recap.title, 'The Goblin Debate');

    // 3. Mock Google Apps Script webhook server & verify export_google_doc
    let receivedWebhookBody: Record<string, unknown> | null = null;
    const webhookServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        receivedWebhookBody = JSON.parse(body || '{}');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, docUrl: 'https://docs.google.com/document/d/1uBWEitKlPfFP_Z5tmSYKqRzuForlwv1tgnnS6lyAK6U/edit', appendedBlocks: 3 }));
      });
    });
    await new Promise<void>((resolve) => webhookServer.listen(0, '127.0.0.1', () => resolve()));
    const whAddr = webhookServer.address() as AddressInfo;
    const prevWhUrl = process.env.GOOGLE_DOC_WEBHOOK_URL;
    const prevWhSecret = process.env.GOOGLE_DOC_WEBHOOK_SECRET;
    process.env.GOOGLE_DOC_WEBHOOK_URL = `http://127.0.0.1:${whAddr.port}/exec`;
    process.env.GOOGLE_DOC_WEBHOOK_SECRET = 'test-wh-secret';
    try {
      const exportRes = await dm.action('chronicle_action', {
        subAction: 'export_google_doc',
        sessionNumber: 1,
        includeActionLog: true,
      });
      assert.strictEqual(exportRes.status, 200);
      assert.strictEqual(exportRes.data.appendedBlocks, 3);
      assert.ok(exportRes.data.recap.exportedAt);
      assert.strictEqual((receivedWebhookBody as any)?.secret, 'test-wh-secret');
      assert.strictEqual((receivedWebhookBody as any)?.folderId, '1fY8URu1zmJKB6sKNtDza-V0fNsGdFRNW');
      assert.strictEqual((receivedWebhookBody as any)?.docId, '1uBWEitKlPfFP_Z5tmSYKqRzuForlwv1tgnnS6lyAK6U');
      assert.ok(
        String((receivedWebhookBody as any)?.markdown || '').includes('## Appendix: Raw Session #1 Action Log'),
        'includeActionLog=true must append raw chronological action log appendix to Google Doc markdown',
      );
    } finally {
      if (prevWhUrl === undefined) delete process.env.GOOGLE_DOC_WEBHOOK_URL;
      else process.env.GOOGLE_DOC_WEBHOOK_URL = prevWhUrl;
      if (prevWhSecret === undefined) delete process.env.GOOGLE_DOC_WEBHOOK_SECRET;
      else process.env.GOOGLE_DOC_WEBHOOK_SECRET = prevWhSecret;
      await new Promise<void>((resolve) => webhookServer.close(() => resolve()));
    }

    // 4. Start new session #2
    const newSessRes = await dm.action('chronicle_action', { subAction: 'start_new_session', title: 'Session #2 — Deeper Floor' });
    assert.strictEqual(newSessRes.status, 200);
    assert.strictEqual(newSessRes.data.currentSessionNumber, 2);

    console.log('ALL 20 PRODUCTION TEST SUITES PASSED!');

    // ------------------------------------------------------------------
    // Suite 21: Settlement Building, Beat-Gated Construction, NPCs & Shrine
    // ------------------------------------------------------------------
    console.log('Running Suite 21: Settlement Building & NPC Recruitment...');

    const initSettleState = await heroPlayer.get('/api/state');
    const homeSettle = initSettleState.data.settlements?.[0];
    assert.ok(homeSettle);
    assert.strictEqual(homeSettle.buildings.length, 0);
    assert.strictEqual(homeSettle.shrineUnlocked, false);

    // Ensure session is active and no combat/active beat locks downtime workshops
    const allBeatsRes = await dm.get('/api/state');
    for (const b of allBeatsRes.data.storyBeats || []) {
      if (b.presented && b.status === 'active') {
        await dm.action('story_action', { subAction: 'set_status', beatId: b.id, status: 'resolved' });
      }
    }

    // 1. Locked Deity Shrine cannot be built or prayed at by players
    const lockedShrineRes = await heroPlayer.action('settlement_action', {
      subAction: 'start_or_fund_building',
      settlementId: homeSettle.id,
      buildingType: 'shrine',
      gold: 10,
    });
    assert.strictEqual(lockedShrineRes.status, 403);

    // 2. DM spawns a recruitable Blacksmith NPC in a beat -> player invites them -> resident joins settlement
    const settleBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Blacksmith Rescue Beat',
      floor: 1,
      beatType: 'combat',
    });
    assert.strictEqual(settleBeatRes.status, 200);
    const sBeatId = settleBeatRes.data.beat.id as string;

    const addSmithRes = await dm.action('story_action', {
      subAction: 'add_beat_npc',
      beatId: sBeatId,
      name: 'Master Brokk',
      npcRole: 'Blacksmith',
      x: 3,
      y: 3,
      dialogue: 'Build me a forge and I will craft you steel!',
      recruitable: true,
      settlementRole: 'blacksmith',
    });
    assert.strictEqual(addSmithRes.status, 200);
    const smithTok = (addSmithRes.data.beat?.arena?.tokens || []).find((t: { name: string }) => t.name === 'Master Brokk');
    assert.ok(smithTok?.id);

    const inviteRes = await heroPlayer.action('settlement_action', {
      subAction: 'invite_npc',
      beatId: sBeatId,
      tokenId: smithTok.id,
      settlementId: homeSettle.id,
    });
    assert.strictEqual(inviteRes.status, 200);
    assert.strictEqual(inviteRes.data.resident.role, 'blacksmith');

    // 3. Grant hero Gold, Mana Stones & Tower Iron Ore, fund Forge Lv 1 -> enters under_construction (0/1 Beat)
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { currency: { gold: 200, manaStones: 5 } },
    });
    await dm.action('inventory_action', {
      characterId: heroCharId,
      subAction: 'add',
      item: { name: 'Tower Iron Ore', category: 'material', qty: 2 },
    });

    const fundForgeRes = await heroPlayer.action('settlement_action', {
      subAction: 'start_or_fund_building',
      settlementId: homeSettle.id,
      buildingType: 'forge',
      gold: 60,
      manaStones: 1,
    });
    assert.strictEqual(fundForgeRes.status, 200);
    assert.strictEqual(fundForgeRes.data.building.status, 'under_construction');
    assert.strictEqual(fundForgeRes.data.building.beatsCompleted, 0);
    assert.strictEqual(fundForgeRes.data.building.beatsRequired, 1);

    // Crafting is blocked while Forge is still under construction
    const craftBeforeBeat = await heroPlayer.action('settlement_action', {
      subAction: 'craft_item',
      settlementId: homeSettle.id,
      recipeId: 'craft-iron-longsword',
    });
    assert.strictEqual(craftBeforeBeat.status, 400);

    // 4. Resolving the beat finishes Forge Lv 1 construction (1/1 Beat -> active)
    const resolveBeatRes = await dm.action('story_action', {
      subAction: 'set_status',
      beatId: sBeatId,
      status: 'resolved',
    });
    assert.strictEqual(resolveBeatRes.status, 200);

    const postBuildState = await heroPlayer.get('/api/state');
    const activeForge = postBuildState.data.settlements?.[0]?.buildings?.find((b: { type: string }) => b.type === 'forge');
    assert.strictEqual(activeForge?.status, 'active');
    assert.strictEqual(activeForge?.level, 1);

    // 5. Craft Tower-Forged Longsword using Gold + Tower Iron Ore
    const craftRes = await heroPlayer.action('settlement_action', {
      subAction: 'craft_item',
      settlementId: homeSettle.id,
      recipeId: 'craft-iron-longsword',
    });
    assert.strictEqual(craftRes.status, 200);
    assert.strictEqual(craftRes.data.item.name, 'Tower-Forged Longsword');

    // 6. Second party (firstPlayer) can visit the settlement and see the active Forge & Master Brokk
    const visitorState = await firstPlayer.get('/api/state');
    const visited = visitorState.data.settlements?.find((s: { id: string }) => s.id === homeSettle.id);
    assert.ok(visited);
    assert.strictEqual(visited.residents.length, 1);

    // 7. DM unlocks Deity Shrine -> player can now start funding it
    const unlockShrineRes = await dm.action('settlement_action', {
      subAction: 'dm_update_settlement',
      settlementId: homeSettle.id,
      shrineUnlocked: true,
    });
    assert.strictEqual(unlockShrineRes.status, 200);
    const fundShrineRes = await heroPlayer.action('settlement_action', {
      subAction: 'start_or_fund_building',
      settlementId: homeSettle.id,
      buildingType: 'shrine',
      gold: 10,
    });
    assert.strictEqual(fundShrineRes.status, 200);

    // 8. Live 2D Settlement Map: enter_settlement & move_in_settlement (home + visitor sync)
    const enterHomeRes = await heroPlayer.action('settlement_action', {
      subAction: 'enter_settlement',
      settlementId: homeSettle.id,
    });
    assert.strictEqual(enterHomeRes.status, 200);
    assert.ok(enterHomeRes.data.token);

    const walkForgeRes = await heroPlayer.action('settlement_action', {
      subAction: 'move_in_settlement',
      settlementId: homeSettle.id,
      buildingType: 'forge',
    });
    assert.strictEqual(walkForgeRes.status, 200);
    assert.strictEqual(walkForgeRes.data.insideBuilding, 'forge');
    assert.ok(Array.isArray(walkForgeRes.data.token.path) && walkForgeRes.data.token.path.length >= 2);

    // Unrecruited/unbuilt Inn plot acts as pure walkable open grass (insideBuilding === null)
    const walkEmptyGrassRes = await heroPlayer.action('settlement_action', {
      subAction: 'move_in_settlement',
      settlementId: homeSettle.id,
      x: 3,
      y: 8,
    });
    assert.strictEqual(walkEmptyGrassRes.status, 200);
    assert.strictEqual(walkEmptyGrassRes.data.insideBuilding, null);

    const enterVisitorRes = await firstPlayer.action('settlement_action', {
      subAction: 'enter_settlement',
      settlementId: homeSettle.id,
    });
    assert.strictEqual(enterVisitorRes.status, 200);
    assert.strictEqual(enterVisitorRes.data.token.isVisitor, false);

    // Create a second settlement so firstPlayer visiting homeSettle is still visible, and test DM add/remove building
    const dmSetLab = await dm.action('settlement_action', {
      subAction: 'dm_set_building',
      settlementId: homeSettle.id,
      buildingType: 'alchemy_lab',
      level: 2,
    });
    assert.strictEqual(dmSetLab.status, 200);
    assert.strictEqual(dmSetLab.data.building.level, 2);
    assert.strictEqual(dmSetLab.data.building.status, 'active');

    const nonDmBlockedAdd = await heroPlayer.action('settlement_action', {
      subAction: 'dm_set_building',
      settlementId: homeSettle.id,
      buildingType: 'inn',
      level: 1,
    });
    assert.strictEqual(nonDmBlockedAdd.status, 403);

    const dmRemoveLab = await dm.action('settlement_action', {
      subAction: 'dm_remove_building',
      settlementId: homeSettle.id,
      buildingType: 'alchemy_lab',
    });
    assert.strictEqual(dmRemoveLab.status, 200);
    assert.ok(!dmRemoveLab.data.settlement.buildings.some((b: { type: string }) => b.type === 'alchemy_lab'));

    // 9. Prompt-to-Spell Manifestation (first craft free, Floor 1 cap enforced, second craft costs 1 Mana Stone)
    const preManifestState = await heroPlayer.get('/api/state');
    const heroNow = preManifestState.data.characters?.[heroCharId];
    for (const oldSp of heroNow?.spells || []) {
      await heroPlayer.action('spell_action', { characterId: heroCharId, subAction: 'forget', spellId: oldSp.id });
    }
    const stonesBefore = Number(heroNow?.currency?.manaStones || 0);

    const manifest1 = await heroPlayer.action('spell_action', {
      characterId: heroCharId,
      subAction: 'manifest_from_prompt',
      prompt: 'A blazing phoenix cone that deals 999999 fire damage across 100 spaces and burns enemies',
      preferredElement: 'Auto',
      skipAi: true,
    });
    assert.strictEqual(manifest1.status, 200);
    assert.strictEqual(manifest1.data.spell.element, 'Fire');
    assert.strictEqual(manifest1.data.spell.attackArea, 'cleave_3');
    assert.strictEqual(manifest1.data.spell.areaText, 'Cleave 3');
    assert.ok(Number(manifest1.data.spell.rangeSpaces) <= 4, 'Floor 1 max range 4 must clamp prompt');
    assert.strictEqual(manifest1.data.resonance.costManaStones, 0);

    const manifest2 = await heroPlayer.action('spell_action', {
      characterId: heroCharId,
      subAction: 'manifest_from_prompt',
      prompt: 'Healing rain of light that mends allies with regen',
      preferredElement: 'Light',
      skipAi: true,
    });
    assert.strictEqual(manifest2.status, 200);
    assert.strictEqual(manifest2.data.resonance.costManaStones, 1);
    const postManifestState = await heroPlayer.get('/api/state');
    assert.strictEqual(Number(postManifestState.data.characters?.[heroCharId]?.currency?.manaStones || 0), stonesBefore - 1);

    // 9b. When UTIL slot is full and only DMG slot is open, a healing prompt violently inverts into a Damage spell!
    if (Number(postManifestState.data.characters?.[heroCharId]?.level || 1) <= 2) {
      await dm.action('grant_currency', { characterId: heroCharId, manaStones: 1 });
      await heroPlayer.action('spell_action', { characterId: heroCharId, subAction: 'forget', spellId: manifest1.data.spell.id });
      const manifest3 = await heroPlayer.action('spell_action', {
        characterId: heroCharId,
        subAction: 'manifest_from_prompt',
        prompt: 'Gentle soothing light heal blessing',
        preferredElement: 'Light',
        skipAi: true,
      });
      assert.strictEqual(manifest3.status, 200);
      assert.strictEqual(manifest3.data.spell.spellCategory, 'damage');
      assert.notStrictEqual(manifest3.data.spell.damageDice, '0');
      assert.strictEqual(manifest3.data.spell.arcaneInversion, true);
      assert.strictEqual(manifest3.data.spell.craftPrompt, 'Gentle soothing light heal blessing');
      assert.ok(!String(manifest3.data.spell.explanation || '').includes('Inspired by:'));

      const dmChronAfter = await dm.get('/api/state');
      const chronEntries = (dmChronAfter.data.sessionChronicle || []) as Array<{ summary?: string; details?: string }>;
      assert.ok(
        chronEntries.some((e) => String(e.summary || '').includes('ARCANE INVERSION')),
        'Arcane Inversion backfire must be captured in Session Chronicle for the LitRPG narrator',
      );
    }

    // =========================================================================
    // 22. BEAT COMPOSER MANIFEST_BEAT_DRAFT (READ-ONLY HYBRID DRAFTING)
    // =========================================================================
    console.log('-> 22. Beat Composer manifest_beat_draft...');
    const preBeatManifestState = await dm.get('/api/state');
    const beatsCountBefore = (preBeatManifestState.data.storyBeats || []).length;

    const beatManifestCombat = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      preset: 'ambush',
      prompt: '2 goblins ambush at a mossy river bridge with a locked rare chest',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(beatManifestCombat.status, 200);
    assert.strictEqual(beatManifestCombat.data.draft.beatType, 'combat');
    assert.strictEqual(beatManifestCombat.data.draft.encounters.length, 2);
    assert.strictEqual(beatManifestCombat.data.draft.chests.length, 1);
    assert.strictEqual(beatManifestCombat.data.draft.chests[0].tier, 'Rare');
    assert.ok(beatManifestCombat.data.draft.terrain.length > 0, 'Combat draft should generate arena terrain');
    assert.ok(
      !String(beatManifestCombat.data.draft.narration || '').toLowerCase().includes('climber'),
      'Generated narration must use Adventurers instead of Climbers',
    );

    const postManifestBeatState = await dm.get('/api/state');
    assert.strictEqual(
      (postManifestBeatState.data.storyBeats || []).length,
      beatsCountBefore,
      'manifest_beat_draft must be strictly read-only and not mutate storyBeats',
    );

    const beatManifestChoice = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      preset: 'choice',
      prompt: '',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(beatManifestChoice.status, 200);
    assert.strictEqual(beatManifestChoice.data.draft.beatType, 'narration');
    assert.ok(String(beatManifestChoice.data.draft.promptQuestion || '').length > 0);
    assert.ok((beatManifestChoice.data.draft.promptOptions || []).length >= 2);
    assert.strictEqual(beatManifestChoice.data.draft.encounters.length, 0);

    const playerManifestAttempt = await heroPlayer.action('story_action', {
      subAction: 'manifest_beat_draft',
      preset: 'ambush',
      prompt: 'test',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(playerManifestAttempt.status, 403, 'Only DM can manifest beat drafts');

    // =========================================================================
    // 23. DM COMBAT HUD AUTO-TURN TOGGLE & SINGLE-MONSTER AUTO-ACT
    // =========================================================================
    console.log('-> 23. DM Combat HUD Auto-Turn Toggle & Single-Monster Auto-Act...');
    const toggleBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: '1F • Auto-Turn Control Trial',
      floor: 1,
      xpReward: 100,
      presentNow: true,
      encounters: [
        { name: 'HUD Goblin #1', floor: 1, maxHp: 18, ac: 12, dr: 0, attackFormula: '1d20+3', damageFormula: '1d6+1', startX: 6, startY: 4 },
        { name: 'HUD Goblin #2', floor: 1, maxHp: 18, ac: 12, dr: 0, attackFormula: '1d20+3', damageFormula: '1d6+1', startX: 8, startY: 4 },
      ],
    });
    assert.strictEqual(toggleBeatRes.status, 200);
    const toggleBeatId = toggleBeatRes.data.beat.id as string;
    assert.ok(!toggleBeatRes.data.beat.aiDmEnabled, 'aiDmEnabled defaults to false');

    const enableAuto = await dm.action('story_action', {
      subAction: 'toggle_ai_dm',
      beatId: toggleBeatId,
      enabled: true,
    });
    assert.strictEqual(enableAuto.status, 200);
    assert.strictEqual(enableAuto.data.beat.aiDmEnabled, true);

    const disableAuto = await dm.action('story_action', {
      subAction: 'toggle_ai_dm',
      beatId: toggleBeatId,
      enabled: false,
    });
    assert.strictEqual(disableAuto.status, 200);
    assert.strictEqual(disableAuto.data.beat.aiDmEnabled, false);

    const playerToggleAttempt = await heroPlayer.action('story_action', {
      subAction: 'toggle_ai_dm',
      beatId: toggleBeatId,
      enabled: true,
    });
    assert.strictEqual(playerToggleAttempt.status, 403, 'Only DM can toggle Auto-Turn');

    // Roll initiative and advance until a monster turn is active, then run singleMonsterOnly Auto-Act while aiDmEnabled is false
    await dm.action('initiative_action', { subAction: 'roll_all' });
    let turnState = await dm.get('/api/state');
    let guardSteps = 0;
    while (
      turnState.data.combat?.combatants?.[turnState.data.combat?.turnIndex]?.type !== 'monster' &&
      guardSteps < 10
    ) {
      await dm.action('initiative_action', { subAction: 'next_turn' });
      turnState = await dm.get('/api/state');
      guardSteps++;
    }
    const activeBeforeSingle = turnState.data.combat.combatants[turnState.data.combat.turnIndex];
    assert.strictEqual(activeBeforeSingle?.type, 'monster', 'A monster turn should be active');

    const singleActRes = await dm.action('initiative_action', {
      subAction: 'run_ai_dm',
      singleMonsterOnly: true,
      beatId: toggleBeatId,
    });
    assert.strictEqual(singleActRes.status, 200);
    const afterSingleState = await dm.get('/api/state');
    const activeAfterSingle = afterSingleState.data.combat.combatants[afterSingleState.data.combat.turnIndex];
    const hasPendingReact = (afterSingleState.data.pendingReactions || []).length > 0;
    assert.ok(
      hasPendingReact || activeAfterSingle?.id !== activeBeforeSingle?.id,
      'Single-monster Auto-Act must act on only the current monster and advance or pause on reaction',
    );

    // =========================================================================
    // 24. TACTICAL TERRAIN RULES (BRIDGE, CLIFF WALL, DIFFICULT BRUSH)
    // =========================================================================
    console.log('-> 24. Tactical Terrain Rules (bridge, cliff, brush)...');
    const terrainBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: '1F • River Bridge Crossing',
      floor: 1,
      xpReward: 100,
      presentNow: true,
      terrain: [
        { x: 6, y: 15, type: 'water' },
        { x: 7, y: 15, type: 'bridge' },
        { x: 8, y: 15, type: 'cliff' },
        { x: 7, y: 16, type: 'brush' },
      ],
      playerPositions: {
        [heroCharId]: { x: 7, y: 17 },
      },
    });
    assert.strictEqual(terrainBeatRes.status, 200);
    const terrainBeatId = terrainBeatRes.data.beat.id as string;

    // 24a. Weighted pathfinding cost check (brush costs 2, bridge costs 1, cliff/water blocked)
    const reachCheck = computeReachableMoveCells({
      startX: 7,
      startY: 17,
      maxSpaces: 4,
      cols: 20,
      rows: 20,
      terrain: terrainBeatRes.data.beat.arena.terrain,
    });
    assert.strictEqual(reachCheck.distByKey.get('7,16'), 2, 'Entering brush costs 2 spaces');
    assert.strictEqual(reachCheck.distByKey.get('7,15'), 3, 'Brush (2) + Bridge (1) = 3 spaces');
    assert.strictEqual(reachCheck.distByKey.get('6,15'), 4, 'Path (6,17)->(6,16)->(6,15 water=2) costs 4 spaces');
    assert.ok(!reachCheck.distByKey.has('8,15'), 'Cliff must remain impassable');

    // 24b. Server blocks moving onto cliff (400) and water (400), allows brush & bridge
    const cliffMove = await heroPlayer.action('story_action', {
      subAction: 'move_beat_token',
      beatId: terrainBeatId,
      tokenId: heroCharId,
      x: 8,
      y: 15,
    });
    assert.strictEqual(cliffMove.status, 400);

    const brushMove = await heroPlayer.action('story_action', {
      subAction: 'move_beat_token',
      beatId: terrainBeatId,
      tokenId: heroCharId,
      x: 7,
      y: 16,
    });
    assert.strictEqual(brushMove.status, 200, 'Player must be able to walk onto difficult brush');

    await dm.action('story_action', { subAction: 'reset_token_move', beatId: terrainBeatId, tokenId: heroCharId });
    const bridgeMove = await heroPlayer.action('story_action', {
      subAction: 'move_beat_token',
      beatId: terrainBeatId,
      tokenId: heroCharId,
      x: 7,
      y: 15,
    });
    assert.strictEqual(bridgeMove.status, 200, 'Player must be able to walk across bridge over river');

    // =========================================================================
    // 25. TACTICAL TERRAIN EFFECTS & ELEMENTAL COMBOS
    // =========================================================================
    console.log('-> 25. Tactical Terrain Effects & Elemental Combos...');
    const fxBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: '1F • Elemental Crucible',
      floor: 1,
      xpReward: 100,
      presentNow: true,
      terrain: [
        { x: 5, y: 10, type: 'water' },
        { x: 5, y: 11, type: 'mud' },
        { x: 5, y: 12, type: 'thorns' },
        { x: 6, y: 10, type: 'sanctuary' },
        { x: 7, y: 10, type: 'mana_rune' },
        { x: 8, y: 10, type: 'crystal' },
        { x: 6, y: 11, type: 'brush' },
        { x: 6, y: 12, type: 'poison_mist' },
        { x: 6, y: 13, type: 'shadow_veil' },
      ],
      encounters: [
        { name: 'Brush Goblin', floor: 1, maxHp: 30, ac: 10, dr: 0, attackFormula: '1d20+3', damageFormula: '1d6+1', startX: 7, startY: 12 },
      ],
      playerPositions: {
        [heroCharId]: { x: 4, y: 12 },
      },
    });
    assert.strictEqual(fxBeatRes.status, 200);
    const fxBeatId = fxBeatRes.data.beat.id as string;
    await dm.action('story_action', { subAction: 'spawn_beat_monsters', beatId: fxBeatId });

    // 25a. Mud costs 3 movement spaces
    const mudReach = computeReachableMoveCells({
      startX: 5,
      startY: 12,
      maxSpaces: 3,
      cols: 20,
      rows: 20,
      terrain: fxBeatRes.data.beat.arena.terrain,
    });
    assert.strictEqual(mudReach.distByKey.get('5,11'), 3, 'Mud mire must cost 3 movement spaces');

    // 25b. Stepping onto Thorns deals piercing damage; stepping onto Water extinguishes Burn
    await dm.action('unit_effect_action', {
      subAction: 'apply',
      targetType: 'player',
      targetId: heroCharId,
      effectSpec: { kind: 'burn', potency: 3, duration: 2, target: 'enemy' },
      sourceName: 'Test Torch',
    });
    const preThornState = await dm.get('/api/state');
    const hpBeforeThorn = Number(preThornState.data.characters[heroCharId].hp);
    const moveThorn = await dm.action('story_action', {
      subAction: 'move_beat_token',
      beatId: fxBeatId,
      tokenId: heroCharId,
      x: 5,
      y: 12,
    });
    assert.strictEqual(moveThorn.status, 200);
    const postThornState = await dm.get('/api/state');
    assert.ok(
      Number(postThornState.data.characters[heroCharId].hp) < hpBeforeThorn,
      'Thorns must inflict piercing damage on entry',
    );
    assert.ok(
      (postThornState.data.characters[heroCharId].activeEffects || []).some((e: any) => e.kind === 'burn'),
      'Hero still has burn before entering water',
    );

    await dm.action('story_action', { subAction: 'reset_token_move', beatId: fxBeatId, tokenId: heroCharId });
    const moveWater = await dm.action('story_action', {
      subAction: 'move_beat_token',
      beatId: fxBeatId,
      tokenId: heroCharId,
      x: 5,
      y: 10,
      forceMove: false,
    });
    assert.strictEqual(moveWater.status, 200);
    const postWaterState = await dm.get('/api/state');
    assert.ok(
      !(postWaterState.data.characters[heroCharId].activeEffects || []).some((e: any) => e.kind === 'burn'),
      'Wading into Water must extinguish Burn',
    );

    // 25c. Sanctuary heals at turn start & Fire spell ignites Brush -> Lava
    await dm.action('story_action', {
      subAction: 'move_beat_token',
      beatId: fxBeatId,
      tokenId: heroCharId,
      x: 6,
      y: 10,
      forceMove: true,
    });
    const hpBeforeSanctuary = Number((await dm.get('/api/state')).data.characters[heroCharId].hp);
    await dm.action('initiative_action', { subAction: 'roll_all' });
    await dm.action('initiative_action', { subAction: 'next_turn' });
    // Advance until hero's turn starts on Sanctuary
    for (let i = 0; i < 6; i++) {
      const st = await dm.get('/api/state');
      if (st.data.combat?.combatants?.[st.data.combat?.turnIndex]?.id === heroCharId) break;
      await dm.action('initiative_action', { subAction: 'next_turn' });
    }
    const postSanctuaryHp = Number((await dm.get('/api/state')).data.characters[heroCharId].hp);
    assert.ok(postSanctuaryHp >= hpBeforeSanctuary, 'Sanctuary must heal/maintain HP on turn start');

    const brushGoblin = (await dm.get('/api/state')).data.monsters.find((m: any) => m.name === 'Brush Goblin');
    assert.ok(brushGoblin, 'Brush Goblin should be spawned');
    const fireComboRes = await dm.action('inflict_damage', {
      monsterId: brushGoblin.id,
      beatId: fxBeatId,
      diceFormula: '1d6+2',
      damageType: 'Fire',
      isSpell: true,
      spellElement: 'Fire',
      spellName: 'Fire Bolt',
      attackerCharacterId: heroCharId,
    });
    assert.strictEqual(fireComboRes.status, 200);
    const postComboBeat = (await dm.get('/api/state')).data.storyBeats.find((b: any) => b.id === fxBeatId);
    assert.strictEqual(
      postComboBeat.arena.terrain.find((t: any) => t.x === 6 && t.y === 11)?.type,
      'lava',
      'Fire spell on Brush must ignite the tile into Lava',
    );

    const waterComboRes = await dm.action('inflict_damage', {
      monsterId: brushGoblin.id,
      beatId: fxBeatId,
      diceFormula: '1d6+2',
      damageType: 'Water',
      isSpell: true,
      spellElement: 'Water',
      spellName: 'Frost Bolt',
      attackerCharacterId: heroCharId,
    });
    assert.strictEqual(waterComboRes.status, 200);
    const postWaterComboBeat = (await dm.get('/api/state')).data.storyBeats.find((b: any) => b.id === fxBeatId);
    assert.strictEqual(
      postWaterComboBeat.arena.terrain.find((t: any) => t.x === 6 && t.y === 11),
      undefined,
      'Water spell on Lava must cool and remove the Lava tile',
    );

    // =========================================================================
    // 26. MULTI-GROUP BEAT MANIFEST & AUTO-ROSTER SYNTHESIS (OPTION A)
    // =========================================================================
    console.log('-> 26. Multi-Group Beat Manifest & Auto-Roster Synthesis...');
    const preRosterState = await dm.get('/api/state');
    const bestiaryLenBefore = (preRosterState.data.bestiary || []).length;
    const treasureLenBefore = (preRosterState.data.treasureCatalog || []).length;

    const multiDraftRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      prompt: '4 goblins and 1 goblin archer guarding a Frostbite Blade',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(multiDraftRes.status, 200);
    const multiDraft = multiDraftRes.data.draft;
    assert.strictEqual(multiDraft.encounters.length, 5, 'Should parse 4 goblins + 1 goblin archer = 5 monsters');
    assert.strictEqual(
      multiDraft.encounters.filter((e: any) => /^Goblin #\d+$/.test(e.name)).length,
      4,
      'Should stage 4 plain melee Goblins without matching Goblin Gatekeeper or Goblin Archer',
    );
    assert.strictEqual(
      multiDraft.encounters.filter((e: any) => e.name === 'Goblin Archer' && e.rangeSpaces === 4).length,
      1,
      'Should stage 1 ranged Goblin Archer (rangeSpaces=4)',
    );
    assert.strictEqual(multiDraft.newRosterEntries.monsters.length, 1, 'Only missing Goblin should be marked NEW');
    assert.strictEqual(multiDraft.newRosterEntries.monsters[0].name, 'Goblin');
    assert.strictEqual(multiDraft.newRosterEntries.treasures.length, 1, 'Frostbite Blade should be synthesized as NEW');
    assert.strictEqual(multiDraft.newRosterEntries.treasures[0].name, 'Frostbite Blade');
    assert.strictEqual(multiDraft.newRosterEntries.treasures[0].category, 'weapon');
    assert.strictEqual(multiDraft.newRosterEntries.treasures[0].slot, 'mainHand');

    // Option A guarantee: manifest_beat_draft must NOT mutate rosters yet
    const midRosterState = await dm.get('/api/state');
    assert.strictEqual((midRosterState.data.bestiary || []).length, bestiaryLenBefore);
    assert.strictEqual((midRosterState.data.treasureCatalog || []).length, treasureLenBefore);

    // NPC synthesis check
    const npcDraftRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      prompt: 'wounded scout named Rowan at a campfire',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(npcDraftRes.status, 200);
    assert.strictEqual(npcDraftRes.data.draft.npcs[0].name, 'Rowan');
    assert.strictEqual(npcDraftRes.data.draft.newRosterEntries.npcs.length, 1);

    // Save new entries on add_beat
    const addWithRosterRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: multiDraft.title,
      floor: 1,
      encounters: multiDraft.encounters,
      npcs: npcDraftRes.data.draft.npcs,
      treasures: multiDraft.treasures,
      saveNewRosterEntries: true,
      newRosterEntries: {
        monsters: multiDraft.newRosterEntries.monsters,
        npcs: npcDraftRes.data.draft.newRosterEntries.npcs,
        treasures: multiDraft.newRosterEntries.treasures,
      },
    });
    assert.strictEqual(addWithRosterRes.status, 200);
    assert.deepStrictEqual(addWithRosterRes.data.addedRosterCounts, { monsters: 1, npcs: 1, treasures: 1 });

    // Deduplication check on second add_beat
    const dupAddRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: 'Duplicate Roster Test',
      floor: 1,
      encounters: multiDraft.encounters,
      saveNewRosterEntries: true,
      newRosterEntries: {
        monsters: multiDraft.newRosterEntries.monsters,
        npcs: npcDraftRes.data.draft.newRosterEntries.npcs,
        treasures: multiDraft.newRosterEntries.treasures,
      },
    });
    assert.strictEqual(dupAddRes.status, 200);
    assert.deepStrictEqual(dupAddRes.data.addedRosterCounts, { monsters: 0, npcs: 0, treasures: 0 });

    // Opt-out check (saveNewRosterEntries: false)
    const optOutRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: 'One-Off Crystal Drake',
      floor: 1,
      encounters: [],
      saveNewRosterEntries: false,
      newRosterEntries: {
        monsters: [{ name: 'Crystal Drake', maxHp: 50, ac: 15, dr: 2, attackFormula: '1d20+6', damageFormula: '2d6+3', rangeSpaces: 4 }],
        npcs: [],
        treasures: [],
      },
    });
    assert.strictEqual(optOutRes.status, 200);
    assert.deepStrictEqual(optOutRes.data.addedRosterCounts, { monsters: 0, npcs: 0, treasures: 0 });
    const postRosterState = await dm.get('/api/state');
    assert.ok(!(postRosterState.data.bestiary || []).some((b: any) => b.name === 'Crystal Drake'));

    // =========================================================================
    // 27. BEAT-SCOPED COMBAT TURNS & PER-BEAT SAVED SNAPSHOTS (HYBRID A + B)
    // =========================================================================
    console.log('-> 27. Beat-Scoped Combat Turns & Per-Beat Snapshots...');
    const beatARes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: 'Beat A • Archer Ridge',
      floor: 1,
      presentNow: true,
      encounters: [
        { name: 'Beat A Archer #1', floor: 1, maxHp: 20, ac: 12, dr: 0, rangeSpaces: 4, attackFormula: '1d20+4', damageFormula: '1d6+2', startX: 6, startY: 4 },
      ],
    });
    assert.strictEqual(beatARes.status, 200);
    const beatAId = beatARes.data.beat.id as string;
    await dm.action('story_action', { subAction: 'spawn_beat_monsters', beatId: beatAId });

    // Advance Beat A turn order and record its state
    await dm.action('initiative_action', { subAction: 'roll_all', beatId: beatAId });
    await dm.action('initiative_action', { subAction: 'next_turn', beatId: beatAId });
    const stateOnBeatA = await dm.get('/api/state');
    assert.strictEqual(stateOnBeatA.data.combat.activeBeatId, beatAId);
    const beatAActiveBeforeSwitch = stateOnBeatA.data.combat.combatants[stateOnBeatA.data.combat.turnIndex]?.id;
    assert.ok(beatAActiveBeforeSwitch, 'Beat A should have an active combatant');

    // Create & spawn Beat B — must NOT contain Beat A's archer, and must preserve Beat A's snapshot
    const beatBRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'combat',
      title: 'Beat B • Goblin Skirmish',
      floor: 1,
      presentNow: true,
      encounters: [
        { name: 'Beat B Goblin #1', floor: 1, maxHp: 22, ac: 12, dr: 0, rangeSpaces: 1, attackFormula: '1d20+4', damageFormula: '1d6+2', startX: 5, startY: 5 },
        { name: 'Beat B Goblin #2', floor: 1, maxHp: 22, ac: 12, dr: 0, rangeSpaces: 1, attackFormula: '1d20+4', damageFormula: '1d6+2', startX: 7, startY: 5 },
      ],
    });
    assert.strictEqual(beatBRes.status, 200);
    const beatBId = beatBRes.data.beat.id as string;
    await dm.action('story_action', { subAction: 'spawn_beat_monsters', beatId: beatBId });

    const stateOnBeatB = await dm.get('/api/state');
    assert.strictEqual(stateOnBeatB.data.combat.activeBeatId, beatBId);
    const beatBCombatantNames = (stateOnBeatB.data.combat.combatants || []).map((c: any) => c.name);
    assert.ok(
      !beatBCombatantNames.some((n: string) => n === 'Beat A Archer #1'),
      'Beat B initiative must NOT include Beat A monsters',
    );
    assert.ok(
      beatBCombatantNames.includes('Beat B Goblin #1') && beatBCombatantNames.includes('Beat B Goblin #2'),
      'Beat B initiative must include Beat B monsters',
    );
    const savedBeatA = (stateOnBeatB.data.storyBeats || []).find((b: any) => b.id === beatAId);
    assert.ok(savedBeatA?.savedCombat, 'Beat A turn order must be saved when switching to Beat B');
    assert.strictEqual(
      savedBeatA.savedCombat.combatants[savedBeatA.savedCombat.turnIndex]?.id,
      beatAActiveBeforeSwitch,
      'Beat A saved turnIndex must preserve exact active combatant',
    );

    // Advance turns on Beat B — must never land on Beat A's monster
    for (let i = 0; i < 4; i++) {
      const nextB = await dm.action('initiative_action', { subAction: 'next_turn', beatId: beatBId });
      assert.strictEqual(nextB.status, 200);
      const curB = nextB.data.combat.combatants[nextB.data.combat.turnIndex];
      assert.notStrictEqual(curB?.name, 'Beat A Archer #1', 'Turn on Beat B must never land on off-beat monster');
    }

    // Switch back to Beat A via sync_beat_combat — must restore Beat A's saved turn order
    const syncBackARes = await dm.action('initiative_action', { subAction: 'sync_beat_combat', beatId: beatAId });
    assert.strictEqual(syncBackARes.status, 200);
    assert.strictEqual(syncBackARes.data.combat.activeBeatId, beatAId);
    assert.strictEqual(
      syncBackARes.data.combat.combatants[syncBackARes.data.combat.turnIndex]?.id,
      beatAActiveBeforeSwitch,
      'Switching back to Beat A must restore Beat A exact active combatant',
    );

    // =========================================================================
    // 28. MONSTER FORGE MANIFEST, RANDOM FLOOR MONSTER & QUICK SPAWN TO BEAT
    // =========================================================================
    console.log('-> 28. Monster Forge Manifest, Random Monster & Quick Spawn...');
    const preBestiaryCount = ((await dm.get('/api/state')).data.bestiary || []).length;

    const manifestMonRes = await dm.action('bestiary_action', {
      subAction: 'manifest_monster',
      prompt: 'Venomous Goblin Shaman with poison bolt',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(manifestMonRes.status, 200);
    const monDraft = manifestMonRes.data.draft;
    assert.ok(monDraft.rangeSpaces >= 4, 'Shaman/bolt should infer ranged monster');
    assert.strictEqual(monDraft.iconId, 'goblin');
    assert.strictEqual(monDraft.effectSpec?.kind, 'poison');
    assert.ok(Array.isArray(monDraft.skills) && monDraft.skills.length > 0);
    assert.ok(Array.isArray(monDraft.lootTable) && monDraft.lootTable.length > 0);

    const randomMonRes = await dm.action('bestiary_action', {
      subAction: 'random_floor_monster',
      floor: 3,
      themeId: 'frost',
    });
    assert.strictEqual(randomMonRes.status, 200);
    assert.ok(randomMonRes.data.draft?.name, 'Random floor monster should return a valid draft');

    // Read-only guarantee: neither manifest_monster nor random_floor_monster mutates bestiary
    const midBestiary = (await dm.get('/api/state')).data.bestiary || [];
    assert.strictEqual(midBestiary.length, preBestiaryCount);

    // Quick-spawn 2 of an existing bestiary entry directly onto Beat A
    const sampleBestiaryId = midBestiary[0].id as string;
    const quickSpawnRes = await dm.action('bestiary_action', {
      subAction: 'quick_spawn_to_beat',
      beatId: beatAId,
      bestiaryId: sampleBestiaryId,
      qty: 2,
    });
    assert.strictEqual(quickSpawnRes.status, 200);
    assert.strictEqual(quickSpawnRes.data.spawned.length, 2, 'quick_spawn_to_beat should spawn 2 monsters');
    const postQuickState = await dm.get('/api/state');
    const updatedBeatA = (postQuickState.data.storyBeats || []).find((b: any) => b.id === beatAId);
    const spawnedIds = new Set(quickSpawnRes.data.spawned.map((m: any) => m.id));
    assert.strictEqual(
      (updatedBeatA.arena.tokens || []).filter((t: any) => spawnedIds.has(t.id)).length,
      2,
      'Quick-spawned monsters must appear on Beat A arena tokens',
    );
    assert.strictEqual(
      (postQuickState.data.combat.combatants || []).filter((c: any) => spawnedIds.has(c.id)).length,
      2,
      'Quick-spawned monsters must sync into active Beat A combatants',
    );

    // =========================================================================
    // 29. BIOME CITIES, MULTIPLE CITIES PER FLOOR, DISTRICTS, ROYALTIES & POLITICS
    // =========================================================================
    console.log('-> 29. Biome Cities, Multiple Cities per Floor, Districts, Royalties & Politics...');
    const preCitiesCount = ((await dm.get('/api/state')).data.settlements || []).length;

    // Non-DM player cannot manifest or create cities
    const playerCityBlock = await heroPlayer.action('settlement_action', {
      subAction: 'dm_manifest_city',
      biome: 'forest',
      floor: 1,
      prompt: 'Animal kingdom',
    });
    assert.strictEqual(playerCityBlock.status, 403, 'Only DM can manifest biome cities');

    // Read-only dm_manifest_city check
    const manifestAnimalRes = await dm.action('settlement_action', {
      subAction: 'dm_manifest_city',
      biome: 'forest',
      floor: 1,
      prompt: 'Forest city where animals are citizens ruled by the Animal King',
    });
    assert.strictEqual(manifestAnimalRes.status, 200);
    assert.strictEqual(manifestAnimalRes.data.draft.districts.length, 4);
    assert.strictEqual(manifestAnimalRes.data.draft.royalties.length, 3);
    assert.ok(manifestAnimalRes.data.draft.royalties.some((r: any) => r.title.includes('Animal King')));
    assert.strictEqual(((await dm.get('/api/state')).data.settlements || []).length, preCitiesCount, 'dm_manifest_city must be read-only');

    // Create City 1 on Floor 1 (Animal Kingdom)
    const createAnimalCity = await dm.action('settlement_action', {
      subAction: 'dm_create_city',
      floor: 1,
      biome: 'forest',
      prompt: 'Forest city where animals are citizens ruled by the Animal King',
    });
    assert.strictEqual(createAnimalCity.status, 200);
    const animalCityId = createAnimalCity.data.settlement.id as string;
    assert.strictEqual(createAnimalCity.data.settlement.kind, 'city');
    assert.strictEqual(createAnimalCity.data.settlement.floor, 1);
    assert.ok((createAnimalCity.data.settlement.buildings || []).length >= 3);

    // Create City 2 on the SAME Floor 1 (Evil Pig Warlord fortress)
    const createPigCity = await dm.action('settlement_action', {
      subAction: 'dm_create_city',
      floor: 1,
      biome: 'volcanic',
      prompt: 'Fortress city ruled by an evil pig warlord',
    });
    assert.strictEqual(createPigCity.status, 200);
    const pigCityId = createPigCity.data.settlement.id as string;
    assert.strictEqual(pigCityId !== animalCityId, true);
    assert.strictEqual(createPigCity.data.settlement.floor, 1);
    assert.strictEqual(createPigCity.data.settlement.economy.taxRatePct, 25);

    const stateAfterTwoCities = await dm.get('/api/state');
    const floor1Cities = (stateAfterTwoCities.data.settlements || []).filter((s: any) => s.kind === 'city' && s.floor === 1);
    assert.strictEqual(floor1Cities.length, 2, 'Multiple cities must coexist on the same Tower floor');

    // Add district, add royalty, update economy/standing/decree
    const addDistRes = await dm.action('settlement_action', {
      subAction: 'dm_add_district',
      settlementId: animalCityId,
      name: 'Riverpaw Harbor',
      kind: 'market_plaza',
      description: 'Riverside docks for animal traders.',
    });
    assert.strictEqual(addDistRes.status, 200);
    assert.strictEqual(addDistRes.data.settlement.districts.length, 5);

    const addRoyRes = await dm.action('settlement_action', {
      subAction: 'dm_add_royalty',
      settlementId: animalCityId,
      name: 'Sir Barkly',
      title: 'Knight Captain',
      role: 'noble',
      disposition: 'allied',
      districtId: addDistRes.data.district.id,
    });
    assert.strictEqual(addRoyRes.status, 200);
    assert.strictEqual(addRoyRes.data.settlement.royalties.length, 4);

    const econRes = await dm.action('settlement_action', {
      subAction: 'dm_update_city_economy',
      settlementId: animalCityId,
      taxRatePct: 5,
      standing: 75,
      activeDecree: {
        id: 'decree-artisan-subsidy',
        title: 'Artisan Subsidy',
        effectText: '-15% workshop prices',
        priceDeltaPct: -15,
      },
    });
    assert.strictEqual(econRes.status, 200);
    assert.strictEqual(econRes.data.economy.standingTier, 'Exalted');

    // Bidirectional inter-city war relation
    const relRes = await dm.action('settlement_action', {
      subAction: 'dm_upsert_city_relation',
      settlementId: animalCityId,
      targetSettlementId: pigCityId,
      status: 'at_war',
      note: 'Animal King asks Adventurers to defeat the Evil Pig ruler.',
      bidirectional: true,
    });
    assert.strictEqual(relRes.status, 200);
    const postRelState = await dm.get('/api/state');
    const updatedAnimal = postRelState.data.settlements.find((s: any) => s.id === animalCityId);
    const updatedPig = postRelState.data.settlements.find((s: any) => s.id === pigCityId);
    assert.strictEqual(updatedAnimal.relations[0].status, 'at_war');
    assert.strictEqual(updatedPig.relations[0].status, 'at_war');
    assert.strictEqual(updatedPig.relations[0].targetSettlementId, animalCityId);

    // =========================================================================
    // 30. PLAYER 2D WALKABLE DISTRICTS, LOCKED DISTRICT GUARD & CITY ECONOMY PRICING
    // =========================================================================
    console.log('-> 30. Player 2D Walkable Districts, Locked District Guard & City Economy Pricing...');
    const enterAnimalRes = await heroPlayer.action('settlement_action', {
      subAction: 'enter_settlement',
      settlementId: animalCityId,
      characterId: heroCharId,
    });
    assert.strictEqual(enterAnimalRes.status, 200);
    assert.strictEqual(enterAnimalRes.data.token.districtId, 'dist-royal', 'Entering a city should place player in first unlocked district');

    const travelArtisanRes = await heroPlayer.action('settlement_action', {
      subAction: 'travel_district',
      settlementId: animalCityId,
      characterId: heroCharId,
      districtId: 'dist-artisan',
    });
    assert.strictEqual(travelArtisanRes.status, 200);
    assert.strictEqual(travelArtisanRes.data.token.districtId, 'dist-artisan');

    // Lock Riverpaw Harbor and confirm player receives 403 on travel_district
    const lockHarborRes = await dm.action('settlement_action', {
      subAction: 'dm_update_district',
      settlementId: animalCityId,
      districtId: addDistRes.data.district.id,
      unlocked: false,
    });
    assert.strictEqual(lockHarborRes.status, 200);
    const blockedTravelRes = await heroPlayer.action('settlement_action', {
      subAction: 'travel_district',
      settlementId: animalCityId,
      characterId: heroCharId,
      districtId: addDistRes.data.district.id,
    });
    assert.strictEqual(blockedTravelRes.status, 403, 'Locked district must block non-DM player travel');

    // Economy-adjusted workshop pricing: Animal City (5% tax - 15% Exalted - 15% Artisan Subsidy = 0.75x) vs Pig City (25% tax + 10% War Levy + 10% Wary = 1.45x)
    await dm.action('story_action', { subAction: 'set_status', beatId: beatAId, status: 'resolved' });
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { currency: { gold: 200, manaStones: 5 } },
    });
    await dm.action('inventory_action', {
      characterId: heroCharId,
      subAction: 'add',
      item: { name: 'Tower Iron Ore', category: 'material', qty: 2 },
    });

    const craftAnimalRes = await dm.action('settlement_action', {
      subAction: 'craft_item',
      characterId: heroCharId,
      settlementId: animalCityId,
      recipeId: 'craft-iron-longsword',
    });
    assert.strictEqual(craftAnimalRes.status, 200);
    assert.ok(craftAnimalRes.data.goldPaid < 25, `Exalted + Artisan Subsidy should discount 25G sword (paid ${craftAnimalRes.data.goldPaid}G)`);

    const pigTreasuryBefore = Number(updatedPig.economy.treasuryGold || 0);
    const craftPigRes = await dm.action('settlement_action', {
      subAction: 'craft_item',
      characterId: heroCharId,
      settlementId: pigCityId,
      recipeId: 'craft-iron-longsword',
    });
    assert.strictEqual(craftPigRes.status, 200);
    assert.ok(craftPigRes.data.goldPaid > 25, `Pig Warlord 25% tax + War Levy should surcharge 25G sword (paid ${craftPigRes.data.goldPaid}G)`);
    const postPigCraftState = await dm.get('/api/state');
    const pigAfterCraft = postPigCraftState.data.settlements.find((s: any) => s.id === pigCityId);
    assert.ok(
      Number(pigAfterCraft.economy.treasuryGold || 0) > pigTreasuryBefore,
      'City treasury must collect tax revenue from workshop crafting',
    );

    // =========================================================================
    // SUITE 31: Biome Cities Phase 3 — City Quests, Royal Commissions & Cross-City Story Beats
    // =========================================================================
    console.log('Running Suite 31: Biome Cities Phase 3 (Quests, Royal Commissions & Beat Links)...');
    // Set Animal City standing to 55 (Honored) so +20 Standing on completion promotes to 75 (Exalted)
    await dm.action('settlement_action', {
      subAction: 'dm_update_city_economy',
      settlementId: animalCityId,
      standing: 55,
    });
    const preQuestState = await dm.get('/api/state');
    const heroGoldBeforeQuest = Number(preQuestState.data.characters[heroCharId].currency?.gold || 0);
    const heroXpBeforeQuest = Number(preQuestState.data.characters[heroCharId].xp || 0);

    const createQuestRes = await dm.action('settlement_action', {
      subAction: 'dm_create_quest',
      settlementId: animalCityId,
      title: 'Topple the Evil Pig Warlord',
      questType: 'royal_commission',
      giverType: 'royalty',
      giverName: 'Animal King',
      targetSettlementId: pigCityId,
      summary: 'March upon Boarhold Bastion and overthrow Warlord Grunthog.',
      rewardGold: 150,
      rewardXp: 90,
      rewardStanding: 20,
    });
    assert.strictEqual(createQuestRes.status, 200);
    const questId = createQuestRes.data.quest.id;
    assert.strictEqual(createQuestRes.data.quest.status, 'available');
    assert.strictEqual(createQuestRes.data.quest.targetSettlementId, pigCityId);

    // Player accepts the Royal Commission
    const acceptQuestRes = await heroPlayer.action('settlement_action', {
      subAction: 'accept_city_quest',
      settlementId: animalCityId,
      characterId: heroCharId,
      questId,
    });
    assert.strictEqual(acceptQuestRes.status, 200);
    assert.strictEqual(acceptQuestRes.data.quest.status, 'accepted');
    assert.ok(acceptQuestRes.data.quest.acceptedBy.includes(heroCharId));

    // DM launches a Story Beat directly from the cross-city quest
    const launchBeatRes = await dm.action('settlement_action', {
      subAction: 'dm_launch_quest_beat',
      settlementId: animalCityId,
      questId,
    });
    assert.strictEqual(launchBeatRes.status, 200);
    assert.ok(launchBeatRes.data.beat.id, 'Must create a linked Story Beat');
    assert.strictEqual(launchBeatRes.data.beat.beatType, 'combat', 'Cross-city rival quest should default to combat beat');
    assert.strictEqual(launchBeatRes.data.quest.linkedBeatId, launchBeatRes.data.beat.id);

    // Re-launching returns the same linked beat (idempotent)
    const relaunchBeatRes = await dm.action('settlement_action', {
      subAction: 'dm_launch_quest_beat',
      settlementId: animalCityId,
      questId,
    });
    assert.strictEqual(relaunchBeatRes.status, 200);
    assert.strictEqual(relaunchBeatRes.data.beat.id, launchBeatRes.data.beat.id);

    // DM completes the quest -> awards Gold, XP, and City Standing
    const completeQuestRes = await dm.action('settlement_action', {
      subAction: 'dm_update_quest_status',
      settlementId: animalCityId,
      questId,
      status: 'completed',
    });
    assert.strictEqual(completeQuestRes.status, 200);
    assert.strictEqual(completeQuestRes.data.quest.status, 'completed');

    const postQuestState = await dm.get('/api/state');
    const heroAfterQuest = postQuestState.data.characters[heroCharId];
    assert.strictEqual(Number(heroAfterQuest.currency.gold), heroGoldBeforeQuest + 150, 'Quest completion must award Gold');
    assert.ok(
      Number(heroAfterQuest.xp) >= heroXpBeforeQuest + 90 || Number(heroAfterQuest.level) > Number(preQuestState.data.characters[heroCharId].level),
      'Quest completion must award XP',
    );
    const animalAfterQuest = postQuestState.data.settlements.find((s: any) => s.id === animalCityId);
    assert.strictEqual(animalAfterQuest.economy.standing, 75, 'Quest completion must add +20 City Standing (55 -> 75)');
    assert.strictEqual(animalAfterQuest.economy.standingTier, 'Exalted', 'Standing 75 must promote tier to Exalted');

    // Delete a disposable quest cleanly
    const tempQuestRes = await dm.action('settlement_action', {
      subAction: 'dm_create_quest',
      settlementId: animalCityId,
      title: 'Temporary Notice',
      questType: 'delivery',
      giverType: 'board',
    });
    assert.strictEqual(tempQuestRes.status, 200);
    const delQuestRes = await dm.action('settlement_action', {
      subAction: 'dm_delete_quest',
      settlementId: animalCityId,
      questId: tempQuestRes.data.quest.id,
    });
    assert.strictEqual(delQuestRes.status, 200);
    assert.ok(!delQuestRes.data.settlement.quests.some((q: any) => q.id === tempQuestRes.data.quest.id));

    // =========================================================================
    // SUITE 32: Biome Cities Phase 4 — Smart Prompt Parsing (Rulers, Species, Mages & Starter Quests)
    // =========================================================================
    console.log('Running Suite 32: Biome Cities Phase 4 (Smart City Forge Prompt Parsing)...');
    const beaverPrompt =
      'Forest city made by beavers and King Whiskers, a mighty beaver who fought to establish this city. The city has mages that is intuned with the power of nature.';
    const beaverManifestRes = await dm.action('settlement_action', {
      subAction: 'dm_manifest_city',
      floor: 1,
      biome: 'forest',
      name: 'Radiakins',
      prompt: beaverPrompt,
    });
    assert.strictEqual(beaverManifestRes.status, 200);
    const beaverDraft = beaverManifestRes.data.draft;
    assert.strictEqual(beaverDraft.royalties[0].title, 'King', 'Must extract ruler title "King" from prompt');
    assert.strictEqual(beaverDraft.royalties[0].name, 'Whiskers', 'Must extract ruler name "Whiskers" from prompt');
    assert.ok(beaverDraft.cultureTag.includes('Beaverfolk'), `Must recognize beaver species (got ${beaverDraft.cultureTag})`);
    assert.ok(
      beaverDraft.starterBuildings.some((b: any) => b.type === 'arcane_study'),
      'Mages in prompt must auto-seed an Arcane Study even on 1F',
    );
    assert.ok(
      beaverDraft.starterResidents.some((r: any) => r.role === 'enchanter'),
      'Mages in prompt must auto-seed an Enchanter resident',
    );
    assert.ok(beaverDraft.starterQuests.length >= 2, 'Must auto-seed at least 2 starter quests');
    assert.ok(
      beaverDraft.starterQuests[0].giverName.includes('King Whiskers'),
      `Starter Royal Commission must come from King Whiskers (got ${beaverDraft.starterQuests[0].giverName})`,
    );

    const createBeaverRes = await dm.action('settlement_action', {
      subAction: 'dm_create_city',
      floor: 1,
      biome: 'forest',
      name: 'Radiakins',
      prompt: beaverPrompt,
    });
    assert.strictEqual(createBeaverRes.status, 200);
    assert.ok(createBeaverRes.data.settlement.quests.length >= 2, 'Created city must persist auto-seeded starter quests');
    assert.ok(createBeaverRes.data.settlement.factions.length >= 3, 'Created city must persist seeded noble factions');

    // =========================================================================
    // SUITE 33: Biome Cities Phase 4 Full — Biome-Exclusive Recipes, Noble Factions, Petitions & Diplomatic Ripples
    // =========================================================================
    console.log('Running Suite 33: Biome Recipes, Noble Factions, Royal Petitions & Cross-City Ripples...');
    const beaverCityId = createBeaverRes.data.settlement.id;

    // Give hero plenty of Gold & Mana Stones for specialty crafting & royal tribute
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { currency: { gold: 400, manaStones: 5 } },
    });

    // 1. Forest City can craft Forest specialty Heartwood Longbow, but NOT Volcanic Obsidian Cleaver
    const forestCraftRes = await dm.action('settlement_action', {
      subAction: 'craft_item',
      characterId: heroCharId,
      settlementId: beaverCityId,
      recipeId: 'biome-forest-heartwood-bow',
    });
    assert.strictEqual(forestCraftRes.status, 200, 'Forest city must allow Forest specialty recipe');
    const wrongBiomeCraftRes = await dm.action('settlement_action', {
      subAction: 'craft_item',
      characterId: heroCharId,
      settlementId: beaverCityId,
      recipeId: 'biome-volcanic-obsidian-cleaver',
    });
    assert.strictEqual(wrongBiomeCraftRes.status, 403, 'Forest city must reject Volcanic specialty recipe');

    // 2. Exalted-standing specialty recipe is locked at Neutral/Honored, unlocked at Exalted
    const lockedExaltedRes = await dm.action('settlement_action', {
      subAction: 'craft_item',
      characterId: heroCharId,
      settlementId: beaverCityId,
      recipeId: 'biome-forest-canopy-elixir',
    });
    assert.strictEqual(lockedExaltedRes.status, 403, 'Exalted recipe must be blocked before Exalted standing');

    // 3. Royal Audience Tribute petition increases treasury, standing & faction influence
    const tributeRes = await heroPlayer.action('settlement_action', {
      subAction: 'petition_royalty',
      settlementId: beaverCityId,
      characterId: heroCharId,
      petitionType: 'donate_treasury',
      amount: 30,
    });
    assert.strictEqual(tributeRes.status, 200);
    assert.ok(tributeRes.data.standingGain >= 8, '30G royal tribute should grant standing');

    // Raise standing to Exalted (75) and test Tax Relief petition + Exalted recipe unlock
    await dm.action('settlement_action', {
      subAction: 'dm_update_city_economy',
      settlementId: beaverCityId,
      standing: 75,
      taxRatePct: 12,
    });
    const taxReliefRes = await heroPlayer.action('settlement_action', {
      subAction: 'petition_royalty',
      settlementId: beaverCityId,
      characterId: heroCharId,
      petitionType: 'tax_relief',
    });
    assert.strictEqual(taxReliefRes.status, 200);
    assert.strictEqual(taxReliefRes.data.settlement.economy.taxRatePct, 10, 'Tax relief should reduce tax rate by 2%');

    const exaltedCraftRes = await dm.action('settlement_action', {
      subAction: 'craft_item',
      characterId: heroCharId,
      settlementId: beaverCityId,
      recipeId: 'biome-forest-canopy-elixir',
    });
    assert.strictEqual(exaltedCraftRes.status, 200, 'Exalted standing must unlock Forest Exalted Elixir');

    // 4. DM Noble Faction upsert & remove
    const addFacRes = await dm.action('settlement_action', {
      subAction: 'dm_upsert_faction',
      settlementId: beaverCityId,
      name: 'Riverdam Engineers',
      leaderName: 'Chief Barktooth',
      stance: 'mercantile',
      influence: 50,
      agenda: 'Expand timber waterways.',
    });
    assert.strictEqual(addFacRes.status, 200);
    const boostFacRes = await dm.action('settlement_action', {
      subAction: 'dm_upsert_faction',
      settlementId: beaverCityId,
      factionId: addFacRes.data.faction.id,
      influenceDelta: 15,
    });
    assert.strictEqual(boostFacRes.status, 200);
    assert.strictEqual(boostFacRes.data.faction.influence, 65);

    // 5. Cross-City Diplomatic Ripple: completing a rival quest against pigCityId lowers pigCityId standing & treasury
    const preRippleState = await dm.get('/api/state');
    const pigPreRipple = preRippleState.data.settlements.find((s: any) => s.id === pigCityId);
    const pigStandingBefore = Number(pigPreRipple.economy.standing || 0);
    const pigTreasuryBeforeRipple = Number(pigPreRipple.economy.treasuryGold || 0);

    const rippleQuestRes = await dm.action('settlement_action', {
      subAction: 'dm_create_quest',
      settlementId: beaverCityId,
      title: 'Sabotage Boarhold Supply Lines',
      questType: 'royal_commission',
      giverType: 'royalty',
      giverName: 'King Whiskers',
      targetSettlementId: pigCityId,
      rewardGold: 50,
      rewardXp: 40,
      rewardStanding: 10,
    });
    assert.strictEqual(rippleQuestRes.status, 200);
    const completeRippleRes = await dm.action('settlement_action', {
      subAction: 'dm_update_quest_status',
      settlementId: beaverCityId,
      questId: rippleQuestRes.data.quest.id,
      status: 'completed',
    });
    assert.strictEqual(completeRippleRes.status, 200);
    const postRippleState = await dm.get('/api/state');
    const pigPostRipple = postRippleState.data.settlements.find((s: any) => s.id === pigCityId);
    assert.strictEqual(
      Number(pigPostRipple.economy.standing),
      Math.max(-100, pigStandingBefore - 20),
      'Completing quest targeting rival city must lower rival city standing by 20',
    );
    assert.strictEqual(
      Number(pigPostRipple.economy.treasuryGold),
      Math.max(0, pigTreasuryBeforeRipple - 100),
      'Completing quest targeting rival city must drain 100G from rival treasury',
    );

    // =========================================================================
    // SUITE 34: DM NPC Forge — Manifest Prompt, Random Floor NPC & City/Beat Quick-Deploy
    // =========================================================================
    console.log('Running Suite 34: DM NPC Forge (Manifest, Random & City/Beat Quick-Deploy)...');
    const npcManifestRes = await dm.action('npc_action', {
      subAction: 'manifest_npc_draft',
      floor: 2,
      prompt: 'Grumpy beaver blacksmith named Master Barktooth',
    });
    assert.strictEqual(npcManifestRes.status, 200);
    const npcDraft = npcManifestRes.data.draft;
    assert.strictEqual(npcDraft.name, 'Master Barktooth', 'Must extract explicit NPC name from prompt');
    assert.strictEqual(npcDraft.settlementRole, 'blacksmith', 'Must infer blacksmith settlementRole');
    assert.strictEqual(npcDraft.recruitable, true, 'Artisans must default to recruitable=true');
    assert.strictEqual(npcDraft.iconId, 'blacksmith', 'Must assign blacksmith iconId');

    const randomNpcRes = await dm.action('npc_action', {
      subAction: 'random_floor_npc',
      floor: 3,
    });
    assert.strictEqual(randomNpcRes.status, 200);
    assert.ok(randomNpcRes.data.draft.name, 'Random floor NPC must return a valid draft');

    // Add Master Barktooth to NPC Roster
    const addBarktoothRes = await dm.action('npc_action', {
      subAction: 'add',
      ...npcDraft,
    });
    assert.strictEqual(addBarktoothRes.status, 200);
    const barktoothId = addBarktoothRes.data.entry.id;
    assert.strictEqual(addBarktoothRes.data.entry.iconId, 'blacksmith');
    assert.strictEqual(addBarktoothRes.data.entry.recruitable, true);

    // Quick-deploy Master Barktooth as a resident into Beaver City
    const deployCityRes = await dm.action('npc_action', {
      subAction: 'deploy_to_settlement',
      id: barktoothId,
      settlementId: beaverCityId,
    });
    assert.strictEqual(deployCityRes.status, 200);
    assert.ok(
      deployCityRes.data.settlement.residents.some((r: any) => r.name === 'Master Barktooth'),
      'Deployed NPC must appear in target city residents',
    );

    // Add a noble NPC and quick-deploy as Royalty
    const addNobleRes = await dm.action('npc_action', {
      subAction: 'add',
      name: 'Lady Willow',
      role: 'Envoy of Timberdam',
      origin: 'Custom',
      iconId: 'merchant',
      level: 5,
      firstAppearedFloor: 1,
      maxHp: 40,
      ac: 14,
      stats: { STR: 10, AGI: 12, VIT: 11, INT: 16, PER: 15, LUCK: 14 },
      story: 'Envoy of the woodland houses.',
      dialogue: 'The Timberdam court remembers its friends.',
    });
    assert.strictEqual(addNobleRes.status, 200);
    const deployRoyRes = await dm.action('npc_action', {
      subAction: 'deploy_to_settlement',
      id: addNobleRes.data.entry.id,
      settlementId: beaverCityId,
      asRoyalty: true,
    });
    assert.strictEqual(deployRoyRes.status, 200);
    assert.ok(
      deployRoyRes.data.settlement.royalties.some((r: any) => r.name === 'Lady Willow'),
      'NPC deployed with asRoyalty=true must appear in city royalties',
    );

    // Quick-deploy Master Barktooth onto beatAId
    const deployBeatRes = await dm.action('npc_action', {
      subAction: 'deploy_to_beat',
      id: barktoothId,
      beatId: beatAId,
    });
    assert.strictEqual(deployBeatRes.status, 200);
    assert.strictEqual(deployBeatRes.data.token.name, 'Master Barktooth');
    assert.ok(
      deployBeatRes.data.beat.arena.tokens.some((t: any) => t.type === 'npc' && t.name === 'Master Barktooth'),
      'NPC deployed to beat must spawn an NPC token on the beat arena',
    );

    // =========================================================================
    // SUITE 35: DM Treasure Forge — Manifest, Random Loot, Grant to Adventurer & Drop Chest in Beat
    // =========================================================================
    console.log('Running Suite 35: DM Treasure Forge (Manifest, Random, Grant & Drop Chest)...');
    const manifestTrRes = await dm.action('treasure_action', {
      subAction: 'manifest_treasure_draft',
      floor: 3,
      prompt: 'Volcanic Obsidian Greatsword of the Boar Warlord',
    });
    assert.strictEqual(manifestTrRes.status, 200);
    const trDraft = manifestTrRes.data.draft;
    assert.strictEqual(trDraft.category, 'weapon');
    assert.strictEqual(trDraft.slot, 'mainHand');
    assert.ok(trDraft.damageDice, 'Weapon draft must include damageDice');
    assert.ok(trDraft.attackBonus > 0, 'Weapon draft must include positive attackBonus');

    const randomTrRes = await dm.action('treasure_action', {
      subAction: 'random_floor_treasure',
      floor: 4,
    });
    assert.strictEqual(randomTrRes.status, 200);
    assert.ok(randomTrRes.data.draft.name, 'Random floor treasure must return a valid draft');

    const addTrRes = await dm.action('treasure_action', {
      subAction: 'add',
      ...trDraft,
    });
    assert.strictEqual(addTrRes.status, 200);
    const createdTrId = addTrRes.data.entry.id;

    // Grant scaled treasure directly to heroCharId
    const preInvLen = (await dm.get('/api/state')).data.characters[heroCharId].inventory.length;
    const grantTrRes = await dm.action('treasure_action', {
      subAction: 'grant_to_character',
      id: createdTrId,
      characterId: heroCharId,
      floor: 3,
    });
    assert.strictEqual(grantTrRes.status, 200);
    assert.strictEqual(grantTrRes.data.grantedCount, 1);
    const postGrantHero = (await dm.get('/api/state')).data.characters[heroCharId];
    assert.ok(postGrantHero.inventory.length > preInvLen, 'Granted treasure must be added to Adventurer inventory');

    // Drop chest containing treasure into beatAId
    const dropChestRes = await dm.action('treasure_action', {
      subAction: 'drop_chest_to_beat',
      id: createdTrId,
      beatId: beatAId,
      floor: 2,
    });
    assert.strictEqual(dropChestRes.status, 200);
    assert.strictEqual(dropChestRes.data.chest.opened, false);
    assert.strictEqual(dropChestRes.data.chest.itemName, trDraft.name);
    assert.ok(
      dropChestRes.data.beat.arena.chests.some((c: any) => c.id === dropChestRes.data.chest.id),
      'Dropped chest must be persisted on beat arena chests',
    );

    // =========================================================================
    // SUITE 36: DM Chests Forge — Weighted Pool, Spawn Tier Chest, Roll & Award, Re-seal & Remove
    // =========================================================================
    console.log('Running Suite 36: DM Chests Forge (Weighted Pool, Spawn, Award, Re-seal & Remove)...');
    const updateTierRes = await dm.action('chest_catalog_action', {
      subAction: 'update_tier',
      tier: 'Rare',
      baseGold: 120,
      baseManaStones: 2,
      minItems: 1,
      maxItems: 2,
      pool: [
        {
          itemName: 'Sunfire Chase Blade',
          category: 'weapon',
          tier: 'Rare',
          dropChancePct: 25,
          baseGold: 80,
          baseManaStones: 1,
          notes: '2d6+2 Radiant',
        },
        {
          itemName: 'Rare Mana Elixir',
          category: 'consumable',
          tier: 'Rare',
          dropChancePct: 100,
          baseGold: 40,
          baseManaStones: 1,
          notes: 'Restores +30 HP',
        },
      ],
    });
    assert.strictEqual(updateTierRes.status, 200);
    assert.strictEqual(updateTierRes.data.chestCatalog.Rare.pool[0].dropChancePct, 25);

    // Spawn a Rare chest onto beatAId
    const spawnTierChestRes = await dm.action('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: 'Rare',
      beatId: beatAId,
      floor: 2,
    });
    assert.strictEqual(spawnTierChestRes.status, 200);
    const spawnedChestId = spawnTierChestRes.data.chest.id;
    assert.strictEqual(spawnTierChestRes.data.chest.tier, 'Rare');
    assert.strictEqual(spawnTierChestRes.data.chest.opened, false);

    // Roll & Award a Rare chest directly to heroCharId
    const heroBeforeAward = (await dm.get('/api/state')).data.characters[heroCharId];
    const goldBeforeAward = Number(heroBeforeAward.currency?.gold || 0);
    const invBeforeAward = heroBeforeAward.inventory.length;

    const awardChestRes = await dm.action('chest_catalog_action', {
      subAction: 'award_tier_chest',
      tier: 'Rare',
      characterId: heroCharId,
      floor: 2,
    });
    assert.strictEqual(awardChestRes.status, 200);
    assert.strictEqual(awardChestRes.data.awardedCount, 1);
    assert.ok(awardChestRes.data.summary.goldGained > 0, 'Awarded chest summary must include goldGained');
    const heroAfterAward = (await dm.get('/api/state')).data.characters[heroCharId];
    assert.ok(Number(heroAfterAward.currency.gold) > goldBeforeAward, 'Awarded chest must credit gold');
    assert.ok(heroAfterAward.inventory.length > invBeforeAward, 'Awarded chest must add rolled items to inventory');

    // Re-seal and then remove the spawned chest from beatAId
    const resealChestRes = await dm.action('chest_catalog_action', {
      subAction: 'reseal_placed_chest',
      beatId: beatAId,
      chestId: spawnedChestId,
    });
    assert.strictEqual(resealChestRes.status, 200);
    assert.strictEqual(resealChestRes.data.chest.opened, false);

    const removeChestRes = await dm.action('chest_catalog_action', {
      subAction: 'remove_placed_chest',
      beatId: beatAId,
      chestId: spawnedChestId,
    });
    assert.strictEqual(removeChestRes.status, 200);
    assert.ok(!removeChestRes.data.beat.arena.chests.some((c: any) => c.id === spawnedChestId));

    // =========================================================================
    // SUITE 37: Special Dungeon Chests (Locked 3-Try Trap, Bloody, Mimic, Fate, Trapped & Co-op)
    // =========================================================================
    console.log('Running Suite 37: Special Dungeon Chests (Locked, Bloody, Mimic, Fate, Trapped & Co-op)...');

    // 1. Mimic Chest: masked as 'standard' for players; transforms into live Tower Mimic when opened
    const mimicSpawnRes = await dm.action('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: 'Rare',
      kind: 'mimic',
      beatId: beatAId,
      floor: 2,
    });
    assert.strictEqual(mimicSpawnRes.status, 200);
    const mimicChestId = mimicSpawnRes.data.chest.id;

    const playerViewBeforeMimic = await heroPlayer.get('/api/state');
    const playerBeatA = playerViewBeforeMimic.data.storyBeats.find((b: any) => b.id === beatAId);
    const playerSeenMimic = playerBeatA.arena.chests.find((c: any) => c.id === mimicChestId);
    assert.strictEqual(playerSeenMimic.kind, 'standard', 'Mimic chest must be masked as standard for non-DM players');

    const triggerMimicRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: mimicChestId,
      characterId: heroCharId,
    });
    assert.strictEqual(triggerMimicRes.status, 200);
    assert.ok(triggerMimicRes.data.mimicAmbush, 'Opening mimic chest must return mimicAmbush');
    assert.strictEqual(triggerMimicRes.data.mimicAmbush.monsterName, 'Tower Mimic');
    assert.ok(
      triggerMimicRes.data.beat.arena.tokens.some((t: any) => t.type === 'monster' && t.name === 'Tower Mimic'),
      'Mimic ambush must spawn a live Tower Mimic token on the arena',
    );

    // 2. Locked Chest: 3 tries -> 3rd fail triggers trap + jams shut -> DM re-seals -> DC 1 unlocks
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { hp: 30, maxHp: 30 },
    });
    const lockSpawnRes = await dm.action('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: 'Uncommon',
      kind: 'locked',
      lockStat: 'AGI',
      lockDc: 99,
      beatId: beatAId,
      floor: 1,
    });
    assert.strictEqual(lockSpawnRes.status, 200);
    const lockChestId = lockSpawnRes.data.chest.id;

    // Initial tap without challengeAction asks client to open ChestChallengeModal
    const lockPromptRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: lockChestId,
      characterId: heroCharId,
    });
    assert.strictEqual(lockPromptRes.status, 200);
    assert.ok(lockPromptRes.data.chestChallengeRequired, 'Locked chest must prompt challenge modal');

    for (let attempt = 1; attempt <= 3; attempt++) {
      const tryRes = await heroPlayer.action('story_action', {
        subAction: 'open_beat_chest',
        beatId: beatAId,
        chestId: lockChestId,
        characterId: heroCharId,
        challengeAction: 'attempt_lock',
      });
      assert.strictEqual(tryRes.status, 200);
      assert.strictEqual(tryRes.data.rollResult.passed, false);
      if (attempt < 3) {
        assert.strictEqual(tryRes.data.rollResult.jammed, false);
      } else {
        assert.strictEqual(tryRes.data.rollResult.jammed, true, '3rd failed lock attempt must jam the chest');
        assert.ok(tryRes.data.rollResult.trapDmg > 0, '3rd failed lock attempt must trigger trap damage');
      }
    }

    // Jammed chest rejects further attempts with 400
    const jammedTapRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: lockChestId,
      characterId: heroCharId,
    });
    assert.strictEqual(jammedTapRes.status, 400);

    // DM re-seals and lowers DC to 1 so Adventurer unlocks it cleanly
    await dm.action('chest_catalog_action', {
      subAction: 'reseal_placed_chest',
      beatId: beatAId,
      chestId: lockChestId,
    });
    await dm.action('story_action', {
      subAction: 'update_beat_chest',
      beatId: beatAId,
      chestId: lockChestId,
      lockDc: 1,
    });
    const unlockPassRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: lockChestId,
      characterId: heroCharId,
      challengeAction: 'attempt_lock',
    });
    assert.strictEqual(unlockPassRes.status, 200);
    assert.strictEqual(unlockPassRes.data.rollResult.passed, true);
    assert.ok(unlockPassRes.data.chestLootSummary, 'Successful unlock must award chest loot');

    // 3. Bloody Chest: HP sacrifice upgrades Rare -> Epic
    const bloodySpawnRes = await dm.action('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: 'Rare',
      kind: 'bloody',
      bloodHpCost: 5,
      beatId: beatAId,
      floor: 2,
    });
    assert.strictEqual(bloodySpawnRes.status, 200);
    const bloodyOpenRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: bloodySpawnRes.data.chest.id,
      characterId: heroCharId,
      challengeAction: 'sacrifice_hp',
    });
    assert.strictEqual(bloodyOpenRes.status, 200);
    assert.strictEqual(bloodyOpenRes.data.chestLootSummary.tier, 'Epic', 'Bloody Rare chest must upgrade loot to Epic');

    // 4. Fate Chest
    const fateSpawnRes = await dm.action('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: 'Common',
      kind: 'fate',
      beatId: beatAId,
      floor: 1,
    });
    const fateOpenRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: fateSpawnRes.data.chest.id,
      characterId: heroCharId,
      challengeAction: 'roll_fate',
    });
    assert.strictEqual(fateOpenRes.status, 200);
    assert.ok(fateOpenRes.data.chestLootSummary, 'Fate chest roll must resolve and award loot/gold');

    // 5. Trapped Chest (force open -> triggers trap & awards loot)
    const trappedSpawnRes = await dm.action('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: 'Uncommon',
      kind: 'trapped',
      trapEffect: 'burn',
      beatId: beatAId,
      floor: 1,
    });
    const trappedOpenRes = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: trappedSpawnRes.data.chest.id,
      characterId: heroCharId,
      challengeAction: 'force_open_trapped',
    });
    assert.strictEqual(trappedOpenRes.status, 200);
    assert.strictEqual(trappedOpenRes.data.trapTriggered, true);
    assert.ok(trappedOpenRes.data.chestLootSummary);

    // 6. Co-op Chest (2 Adventurers channel -> shares loot)
    const coopSpawnRes = await dm.action('chest_catalog_action', {
      subAction: 'spawn_tier_chest_to_beat',
      tier: 'Rare',
      kind: 'coop',
      coopRequired: 2,
      beatId: beatAId,
      floor: 2,
    });
    const coopId = coopSpawnRes.data.chest.id;
    const allChars = Object.values((await dm.get('/api/state')).data.characters) as any[];
    const secondCharId = allChars.find((c) => c.id !== heroCharId)?.id || heroCharId;

    const coop1Res = await heroPlayer.action('story_action', {
      subAction: 'open_beat_chest',
      beatId: beatAId,
      chestId: coopId,
      characterId: heroCharId,
      challengeAction: 'channel_coop',
    });
    assert.strictEqual(coop1Res.status, 200);
    assert.strictEqual(coop1Res.data.coopProgress.signed, 1);

    if (secondCharId !== heroCharId) {
      const coop2Res = await dm.action('story_action', {
        subAction: 'open_beat_chest',
        beatId: beatAId,
        chestId: coopId,
        characterId: secondCharId,
        challengeAction: 'channel_coop',
      });
      assert.strictEqual(coop2Res.status, 200);
      assert.ok(coop2Res.data.chestLootSummary, '2nd Adventurer channeling Co-op chest must unlock loot for both');
    }

    console.log('Running Suite 38: Rules & Deities Constellation Sponsor System...');
    const heroBeforeLawsRes = await dm.get('/api/state');
    const heroBaseDr = Number(heroBeforeLawsRes.data.characters[heroCharId].dr || 0);

    // 1. Toggle Tower Laws (iron_bastion, blood_moon, mana_surge, blessed_spire) + Floor 1 Deity unlock
    const lawsOnRes = await dm.action('update_mechanics', {
      activeLaws: ['blood_moon', 'mana_surge', 'iron_bastion', 'blessed_spire'],
      unlockDeitiesOnFloor1: true,
    });
    assert.strictEqual(lawsOnRes.status, 200);
    assert.ok(lawsOnRes.data.mechanics.activeLaws.includes('iron_bastion'));
    assert.strictEqual(lawsOnRes.data.mechanics.unlockDeitiesOnFloor1, true);

    const heroWithBastionRes = await dm.get('/api/state');
    assert.strictEqual(
      Number(heroWithBastionRes.data.characters[heroCharId].dr || 0),
      heroBaseDr + 2,
      'Iron Bastion Tower Law must add +2 DR to Adventurers',
    );

    // 2. Add & Update a Constellation / Deity
    const addDeityRes = await dm.action('deity_action', {
      subAction: 'add_deity',
      deity: {
        name: 'Uriel of Crimson Flame',
        title: 'Demon-like Judge of Fire',
        domain: 'Fire & Retribution',
        alignment: 'Chaotic Good',
        icon: '🔥',
        blessingName: 'Hellfire Judgment',
        blessingDescription: 'Scorches foes with sacred fire.',
        boonFormula: 'Heal 18 HP & 12 MP',
        favorCost: 1,
        miracleRangeSpaces: 6,
        curseName: 'Ashen Brand',
        curseEffect: 'Scorches oathbreakers.',
      },
    });
    assert.strictEqual(addDeityRes.status, 200);
    const createdDeity = (addDeityRes.data.deities as any[]).find((d) => d.name === 'Uriel of Crimson Flame');
    assert.ok(createdDeity, 'Added deity should exist in state');

    const updDeityRes = await dm.action('deity_action', {
      subAction: 'update_deity',
      deityId: createdDeity.id,
      deity: { favorCost: 2, curseName: 'Crimson Brand' },
    });
    assert.strictEqual(updDeityRes.status, 200);
    assert.strictEqual(updDeityRes.data.deity.favorCost, 2);
    assert.strictEqual(updDeityRes.data.deity.curseName, 'Crimson Brand');

    // 3. Constellation Whisper with Favor & Gold gift
    const heroGoldBefore = Number(heroWithBastionRes.data.characters[heroCharId].currency?.gold || 0);
    const heroFavorBefore = Number(heroWithBastionRes.data.characters[heroCharId].favor || 0);
    const whisperRes = await dm.action('deity_action', {
      subAction: 'constellation_message',
      deityId: createdDeity.id,
      characterId: heroCharId,
      message: 'The Judge of Fire approves of your resolve!',
      favorDelta: 3,
      goldGift: 50,
    });
    assert.strictEqual(whisperRes.status, 200);
    const afterWhisperState = await dm.get('/api/state');
    assert.strictEqual(
      Number(afterWhisperState.data.characters[heroCharId].currency?.gold || 0),
      heroGoldBefore + 50,
    );
    assert.strictEqual(
      Number(afterWhisperState.data.characters[heroCharId].favor || 0),
      heroFavorBefore + 3,
    );

    // 4. Pledge & Invoke Miracle (Favor Tier scaling + Blessed Spire +1 Favor)
    const pledgeRes = await heroPlayer.action('deity_action', {
      subAction: 'pledge',
      characterId: heroCharId,
      deityId: createdDeity.id,
    });
    assert.strictEqual(pledgeRes.status, 200);
    const favorBeforeMiracle = Number(pledgeRes.data.character.favor || 0);
    const miracleRes = await heroPlayer.action('deity_action', {
      subAction: 'invoke_miracle',
      characterId: heroCharId,
      deityId: createdDeity.id,
    });
    assert.strictEqual(miracleRes.status, 200);
    assert.ok(miracleRes.data.favorTier?.label, 'invoke_miracle must return favorTier');
    assert.strictEqual(
      Number(miracleRes.data.character.favor),
      favorBeforeMiracle - 2 + 1,
      'Blessed Spire should refund +1 Favor on Miracle invocation',
    );

    // 5. Divine Edict + Inflict Wrath + Clear Edict & Laws
    const edictRes = await dm.action('deity_action', {
      subAction: 'set_divine_edict',
      deityId: createdDeity.id,
      mode: 'defense',
    });
    assert.strictEqual(edictRes.status, 200);
    const afterEdictState = await dm.get('/api/state');
    assert.strictEqual(afterEdictState.data.mechanics.activeDivineEdict?.bonusDr, 1);
    assert.strictEqual(
      Number(afterEdictState.data.characters[heroCharId].dr || 0),
      heroBaseDr + 3,
      'Iron Bastion (+2) + Defense Edict (+1) must stack to +3 DR',
    );

    const wrathRes = await dm.action('deity_action', {
      subAction: 'inflict_wrath',
      deityId: createdDeity.id,
      targetType: 'character',
      targetId: heroCharId,
      effectKind: 'weaken',
    });
    assert.strictEqual(wrathRes.status, 200);
    const afterWrathState = await dm.get('/api/state');
    assert.ok(
      (afterWrathState.data.characters[heroCharId].activeEffects || []).some((e: any) => e.kind === 'weaken'),
      'Inflict Wrath must apply weaken activeEffect',
    );

    await dm.action('deity_action', { subAction: 'set_divine_edict', clear: true });
    await dm.action('update_mechanics', { activeLaws: [] });

    console.log('Running Suite 39: Invites Reassign & Session Chronicle MVP Studio...');
    const invEmail = 'new_adventurer@tower.gg';
    const invAddRes = await dm.action('dm_manage_invites', {
      subAction: 'add',
      email: invEmail,
      characterId: '__new__',
      characterName: 'Temp Recruit',
      race: 'Elf',
      className: 'Adventurer',
    });
    assert.strictEqual(invAddRes.status, 200);
    assert.ok(invAddRes.data.playerAccounts[invEmail]);

    const reassignRes = await dm.action('dm_manage_invites', {
      subAction: 'reassign_character',
      email: invEmail,
      characterId: heroCharId,
    });
    assert.strictEqual(reassignRes.status, 200);
    assert.strictEqual(reassignRes.data.playerAccounts[invEmail].characterId, heroCharId);

    const taggedNoteRes = await dm.action('chronicle_action', {
      subAction: 'add_note',
      text: 'Hero parried the final blow!',
      tag: 'MVP Moment',
    });
    assert.strictEqual(taggedNoteRes.status, 200);
    assert.ok(String(taggedNoteRes.data.entry.summary).includes('[MVP Moment]'));

    const beforeMvpState = await dm.get('/api/state');
    const heroBeforeMvp = beforeMvpState.data.characters[heroCharId];
    const mvpRes = await dm.action('chronicle_action', {
      subAction: 'award_mvp',
      characterId: heroCharId,
      xp: 50,
      gold: 25,
      favor: 2,
      reason: 'Clutch boss parry',
    });
    assert.strictEqual(mvpRes.status, 200);
    assert.ok(String(mvpRes.data.recap?.directorNotes || '').includes('Clutch boss parry'));
    const afterMvpState = await dm.get('/api/state');
    const heroAfterMvp = afterMvpState.data.characters[heroCharId];
    assert.strictEqual(Number(heroAfterMvp.xp), Number(heroBeforeMvp.xp) + 50);
    assert.strictEqual(Number(heroAfterMvp.currency.gold), Number(heroBeforeMvp.currency.gold) + 25);
    assert.strictEqual(Number(heroAfterMvp.favor), Number(heroBeforeMvp.favor) + 2);

    // Test live session_control 'update' preserves session status
    const beforeSessUpdate = afterMvpState.data.session;
    const sessUpdateRes = await dm.action('session_control', {
      action: 'update',
      title: 'Updated Tower Session',
      pausedMessage: 'Back in 10 minutes!',
    });
    assert.strictEqual(sessUpdateRes.status, 200);
    assert.strictEqual(sessUpdateRes.data.session.status, beforeSessUpdate.status);
    assert.strictEqual(sessUpdateRes.data.session.title, 'Updated Tower Session');
    assert.strictEqual(sessUpdateRes.data.session.pausedMessage, 'Back in 10 minutes!');

    console.log('Running Suite 40: Pass 1 Combat Integrity (Temp HP, 0-HP Guards/Revive, Turn-Order Stability & Skill Charges)...');
    await dm.action('session_control', { action: 'start' });
    // 1. Temp HP absorbs DM negative hpDelta first
    await dm.action('update_character', { characterId: heroCharId, updates: { hp: 20, tempHp: 5 } });
    await dm.action('update_character', { characterId: heroCharId, updates: { hpDelta: -3 } });
    let s40 = await dm.get('/api/state');
    assert.strictEqual(Number(s40.data.characters[heroCharId].tempHp), 2, 'Temp HP should absorb 3 of 5');
    assert.strictEqual(Number(s40.data.characters[heroCharId].hp), 20, 'HP should remain 20 while Temp HP absorbs');
    await dm.action('update_character', { characterId: heroCharId, updates: { hpDelta: -5 } });
    s40 = await dm.get('/api/state');
    assert.strictEqual(Number(s40.data.characters[heroCharId].tempHp), 0, 'Remaining 2 Temp HP absorbed');
    assert.strictEqual(Number(s40.data.characters[heroCharId].hp), 17, 'Overflow 3 dmg subtracted from HP (20 -> 17)');

    // 2. 0-HP guards block spell cast & consumable, and healing above 0 HP re-enters combat.combatants
    const combat40Res = await dm.action('story_action', {
      subAction: 'add_beat',
      title: '1F • Pass 1 Integrity Arena',
      beatType: 'combat',
      floor: 1,
      description: 'Arena for Pass 1 checks.',
      monsters: [
        { name: 'Orc Brute', hp: 30, maxHp: 30, ac: 12, dr: 0, attackFormula: '1d20+4', damageFormula: '1d8+2', rangeSpaces: 1, iconId: 'orc',
          skills: [{ id: 'sk-cleave', name: 'Cleave', damageFormula: '2d6+2', attackBonus: 5, baseUsesPerCombat: 2, maxUsesPerCombat: 2, usesRemaining: 2, minFloor: 1 }] },
        { name: 'Orc Shaman', hp: 20, maxHp: 20, ac: 11, dr: 0, attackFormula: '1d20+3', damageFormula: '1d6+2', rangeSpaces: 1, iconId: 'orc' },
      ],
    });
    const beat40Id = combat40Res.data.beat.id;
    await dm.action('story_action', { subAction: 'present_beat', beatId: beat40Id });
    await dm.action('initiative_action', { subAction: 'roll_all', beatId: beat40Id });

    // Drop hero to 0 HP -> removed from turn order & blocked from spell/item
    await dm.action('update_character', { characterId: heroCharId, updates: { hp: 0 } });
    s40 = await dm.get('/api/state');
    assert.ok(!s40.data.combat.combatants.some((c: any) => c.id === heroCharId), '0-HP hero removed from turn order');

    const deadCastRes = await heroPlayer.action('spell_action', {
      characterId: heroCharId,
      subAction: 'cast',
      spellId: s40.data.grimoire[0]?.id,
    });
    assert.strictEqual(deadCastRes.status, 400, '0-HP player must be blocked from casting spells');

    const potionItem = (s40.data.characters[heroCharId].inventory || []).find((i: any) => i.category === 'consumable');
    if (potionItem) {
      const deadPotRes = await heroPlayer.action('inventory_action', {
        characterId: heroCharId,
        subAction: 'use_consumable',
        itemId: potionItem.id,
      });
      assert.strictEqual(deadPotRes.status, 400, '0-HP player must be blocked from using consumables');
    }

    // Heal hero above 0 HP -> automatically re-enters active combat.combatants
    await dm.action('update_character', { characterId: heroCharId, updates: { hpDelta: 15 } });
    s40 = await dm.get('/api/state');
    assert.ok(s40.data.combat.combatants.some((c: any) => c.id === heroCharId), 'Healed hero must rejoin turn order');

    // 3. Turn-order stability on set_initiative, reorder_combatant & remove earlier combatant
    const combs40 = s40.data.combat.combatants;
    if (combs40.length >= 3) {
      // Advance to index 1 so index 0 is before active turn
      await dm.action('initiative_action', { subAction: 'set_initiative', combatantId: combs40[0].id, initiative: 25, beatId: beat40Id });
      await dm.action('initiative_action', { subAction: 'set_initiative', combatantId: combs40[1].id, initiative: 20, beatId: beat40Id });
      await dm.action('initiative_action', { subAction: 'set_initiative', combatantId: combs40[2].id, initiative: 15, beatId: beat40Id });
      // Set turn to index 1
      await dm.action('initiative_action', { subAction: 'roll_all', beatId: beat40Id });
      await dm.action('initiative_action', { subAction: 'next_turn', beatId: beat40Id });
      const beforeRem = await dm.get('/api/state');
      const activeBefore = beforeRem.data.combat.combatants[beforeRem.data.combat.turnIndex];
      const firstMon = beforeRem.data.combat.combatants.find((c: any, idx: number) => idx === 0 && c.type === 'monster');
      if (firstMon && activeBefore && firstMon.id !== activeBefore.id) {
        await dm.action('update_monster', { monsterId: firstMon.id, remove: true });
        const afterRem = await dm.get('/api/state');
        const activeAfter = afterRem.data.combat.combatants[afterRem.data.combat.turnIndex];
        assert.strictEqual(activeAfter?.id, activeBefore.id, 'Removing earlier combatant must preserve active combatant turn');
      }
    }

    // 4. Out-of-range monster skill must NOT consume usesRemaining
    s40 = await dm.get('/api/state');
    const brute = s40.data.monsters.find((m: any) => m.name.includes('Orc Brute'));
    const b40 = s40.data.storyBeats.find((b: any) => b.id === beat40Id);
    if (brute && b40) {
      const heroTok = b40.arena.tokens.find((t: any) => t.id === heroCharId);
      const bruteTok = b40.arena.tokens.find((t: any) => t.id === brute.id);
      if (heroTok && bruteTok) {
        bruteTok.x = 0;
        bruteTok.y = 0;
        heroTok.x = 15;
        heroTok.y = 15;
        await dm.action('story_action', { subAction: 'move_token', beatId: beat40Id, tokenId: brute.id, x: 0, y: 0 });
        await dm.action('story_action', { subAction: 'move_token', beatId: beat40Id, tokenId: heroCharId, x: 15, y: 15 });
        const failSkillRes = await dm.action('monster_attack', {
          monsterId: brute.id,
          targetCharacterId: heroCharId,
          skillId: 'sk-cleave',
          forceAction: true,
        });
        assert.strictEqual(failSkillRes.status, 400);
        const afterFailState = await dm.get('/api/state');
        const bruteAfter = afterFailState.data.monsters.find((m: any) => m.id === brute.id);
        assert.strictEqual(bruteAfter.skills[0].usesRemaining, 2, 'Failed out-of-range skill must not burn usesRemaining');
      }
    }

    // =========================================================================
    // SUITE 41: Pass 2 Effect-Synced AC/DR, Short/Long Rest, Inn Cleanup & Out-of-Combat Potions
    // =========================================================================
    console.log('Running Suite 41: Pass 2 Effect-Synced AC/DR, Rests & Potions...');

    // 1. armor_break immediately updates ch.ac on server state; clear_all_effects restores base AC
    const preEffState = await dm.get('/api/state');
    const baseHeroAc = Number(preEffState.data.characters[heroCharId].ac);
    const applyBreakRes = await dm.action('unit_effect_action', {
      targetType: 'player',
      targetId: heroCharId,
      sourceName: 'Test Sundering',
      effectSpec: { kind: 'armor_break', potency: 2, duration: 3, target: 'enemy' },
    });
    assert.strictEqual(applyBreakRes.status, 200);
    const brokenState = await dm.get('/api/state');
    assert.strictEqual(
      brokenState.data.characters[heroCharId].ac,
      Math.max(1, baseHeroAc - 2),
      'armor_break must immediately reduce character AC on server state',
    );
    const clearAllRes = await dm.action('unit_effect_action', {
      subAction: 'clear_all_effects',
      targetType: 'player',
      targetId: heroCharId,
    });
    assert.strictEqual(clearAllRes.status, 200);
    const clearedState = await dm.get('/api/state');
    assert.strictEqual(clearedState.data.characters[heroCharId].ac, baseHeroAc, 'clear_all_effects must restore base AC');
    assert.strictEqual((clearedState.data.characters[heroCharId].activeEffects || []).length, 0);

    // 2. Player rest_action is blocked (400) while combat is active
    const combatShortRestRes = await heroPlayer.action('rest_action', {
      subAction: 'short_rest',
      characterId: heroCharId,
    });
    assert.strictEqual(combatShortRestRes.status, 400, 'Player Short Rest must be blocked during active combat');

    // 3. Player not in active beat combatants can still use a consumable from Dashboard/Inventory
    const allChars41 = Object.values(clearedState.data.characters) as any[];
    const combatantIds41 = new Set((clearedState.data.combat?.combatants || []).map((c: any) => c.id));
    const benchChar = allChars41.find((c) => !combatantIds41.has(c.id));
    if (benchChar) {
      await dm.action('inventory_action', {
        subAction: 'add',
        characterId: benchChar.id,
        item: { name: 'Bench Tonic', qty: 1, category: 'consumable', healHp: 5 },
      });
      const benchState = await dm.get('/api/state');
      const tonic = (benchState.data.characters[benchChar.id]?.inventory || []).find((i: any) => i.name === 'Bench Tonic');
      if (tonic) {
        const dmBenchPotRes = await dm.action('inventory_action', {
          subAction: 'use_consumable',
          characterId: benchChar.id,
          itemId: tonic.id,
        });
        assert.strictEqual(dmBenchPotRes.status, 200);
      }
    }

    // Resolve beat40Id so party is out of combat for rest_action & Sanctuary Inn tests
    const setStatusRes = await dm.action('story_action', { subAction: 'set_status', beatId: beat40Id, status: 'resolved' });
    assert.strictEqual(setStatusRes.status, 200);
    // Ensure any lingering living monsters on other beats are cleared so party is out of combat
    const preRestState = await dm.get('/api/state');
    for (const m of preRestState.data.monsters || []) {
      if (Number(m.hp ?? 0) > 0) {
        await dm.action('update_monster', { monsterId: m.id, remove: true });
      }
    }

    // 4. Short Rest: +50% HP/MP, strips debuffs (armor_break, poison), keeps buffs (shield)
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { hp: 5, mp: 2, tempHp: 6 },
    });
    await dm.action('unit_effect_action', {
      targetType: 'player',
      targetId: heroCharId,
      sourceName: 'Goblin Venom',
      effectSpec: { kind: 'poison', potency: 2, duration: 2, target: 'enemy' },
    });
    await dm.action('unit_effect_action', {
      targetType: 'player',
      targetId: heroCharId,
      sourceName: 'Armor Shatter',
      effectSpec: { kind: 'armor_break', potency: 2, duration: 2, target: 'enemy' },
    });
    await dm.action('unit_effect_action', {
      targetType: 'player',
      targetId: heroCharId,
      sourceName: 'Arcane Ward',
      effectSpec: { kind: 'shield', potency: 2, duration: 2, target: 'self' },
    });

    const shortRestRes = await heroPlayer.action('rest_action', {
      subAction: 'short_rest',
      characterId: heroCharId,
    });
    assert.strictEqual(shortRestRes.status, 200);
    const afterShortState = await dm.get('/api/state');
    const heroAfterShort = afterShortState.data.characters[heroCharId];
    assert.ok(heroAfterShort.hp > 5, 'Short rest must restore HP');
    assert.ok(heroAfterShort.mp >= 2, 'Short rest must restore MP');
    assert.ok(
      !(heroAfterShort.activeEffects || []).some((e: any) => e.kind === 'poison' || e.kind === 'armor_break'),
      'Short rest must clear debuffs',
    );
    assert.ok(
      (heroAfterShort.activeEffects || []).some((e: any) => e.kind === 'shield'),
      'Short rest must preserve positive buffs',
    );
    assert.strictEqual(heroAfterShort.ac, baseHeroAc + 2, 'Short rest must recalculate AC with remaining Shield buff');

    // 5. Long Rest: 100% HP/MP, zeroes tempHp, clears ALL effects & conditions, restores base AC
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { conditions: ['Exhausted'] },
    });
    const longRestRes = await heroPlayer.action('rest_action', {
      subAction: 'long_rest',
      characterId: heroCharId,
    });
    assert.strictEqual(longRestRes.status, 200);
    const afterLongState = await dm.get('/api/state');
    const heroAfterLong = afterLongState.data.characters[heroCharId];
    assert.strictEqual(heroAfterLong.hp, heroAfterLong.maxHp, 'Long rest must restore full HP');
    assert.strictEqual(heroAfterLong.mp, heroAfterLong.maxMp, 'Long rest must restore full MP');
    assert.strictEqual(heroAfterLong.tempHp, 0, 'Long rest must clear Temp HP');
    assert.strictEqual((heroAfterLong.activeEffects || []).length, 0, 'Long rest must clear all activeEffects');
    assert.strictEqual((heroAfterLong.conditions || []).length, 0, 'Long rest must clear all conditions');
    assert.strictEqual(heroAfterLong.ac, baseHeroAc, 'Long rest must restore base AC');

    // 6. DM Party-wide Long Rest (characterId: 'all')
    const dmPartyRestRes = await dm.action('rest_action', {
      subAction: 'long_rest',
      characterId: 'all',
    });
    assert.strictEqual(dmPartyRestRes.status, 200);
    assert.ok(Array.isArray(dmPartyRestRes.data.restedIds) && dmPartyRestRes.data.restedIds.length >= 1);

    // 7. Sanctuary Inn rest clears activeEffects and restores base AC
    await dm.action('unit_effect_action', {
      targetType: 'player',
      targetId: heroCharId,
      sourceName: 'Inn Test Curse',
      effectSpec: { kind: 'armor_break', potency: 2, duration: 3, target: 'enemy' },
    });
    const stBeforeInn = await dm.get('/api/state');
    const settlementWithInn = (stBeforeInn.data.settlements || []).find((s: any) =>
      (s.buildings || []).some((b: any) => b.type === 'inn' && b.level >= 1),
    );
    if (settlementWithInn) {
      const innRes = await heroPlayer.action('settlement_action', {
        subAction: 'rest_at_inn',
        settlementId: settlementWithInn.id,
      });
      assert.strictEqual(innRes.status, 200);
      const stAfterInn = await dm.get('/api/state');
      const heroAfterInn = stAfterInn.data.characters[heroCharId];
      assert.strictEqual((heroAfterInn.activeEffects || []).length, 0, 'Sanctuary Inn must clear activeEffects');
      assert.strictEqual(heroAfterInn.ac, baseHeroAc, 'Sanctuary Inn must restore base AC');
    }

    console.log('Running Suite 42: Exploration Beat Contracts & Combat-Only Audit...');
    assert.strictEqual(isCombatBeat({ beatType: 'exploration' }), false, 'Exploration beat must not be a combat beat');
    assert.strictEqual(isCombatBeat({ beatType: 'narration' }), false, 'Narration beat must not be a combat beat');
    assert.strictEqual(isCombatBeat({ beatType: 'combat' }), true, 'Combat beat must be a combat beat');
    assert.strictEqual(isCombatBeat({}), true, 'Legacy beat without beatType defaults to combat');
    assert.strictEqual(
      isStatsAndEquipmentLocked({
        session: { status: 'active' },
        storyBeats: [{ presented: true, status: 'active', beatType: 'exploration' }],
      }),
      false,
      'Exploration beat must not lock character stats or equipment',
    );
    assert.strictEqual(
      isStatsAndEquipmentLocked({
        session: { status: 'active' },
        storyBeats: [{ presented: true, status: 'active', beatType: 'combat' }],
      }),
      true,
      'Active presented combat beat must lock character stats and equipment',
    );
    assert.strictEqual(
      isPartyInCombat({
        storyBeats: [
          {
            beatType: 'exploration',
            presented: true,
            status: 'active',
            arena: {
              cols: 20,
              rows: 20,
              biome: 'forest',
              terrain: [],
              tokens: [{ id: 'mon-exp-1', type: 'monster', name: 'Shadow', x: 1, y: 1 }],
              chests: [],
            },
          } as any,
        ],
        monsters: [{ id: 'mon-exp-1', hp: 10 } as any],
        pendingReactions: [],
      }),
      false,
      'Exploration beat must not mark party as in combat',
    );

    // Task 2: Procedural Exploration Trail Crafter, add_beat Support & Player Masking
    const expDraftRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      preset: 'exploration',
      prompt: 'Journey through mist-shrouded ruins toward Obsidian Gate',
      floor: 2,
      originLabel: 'Ashgate',
      destinationLabel: 'Obsidian Gate',
      nodeCount: 7,
      skipAi: true,
    });
    assert.strictEqual(expDraftRes.status, 200, 'manifest_beat_draft for exploration must return 200');
    const expDraft = expDraftRes.data.draft;
    assert.strictEqual(expDraft.beatType, 'exploration', 'Exploration draft must have beatType exploration');
    assert.ok(expDraft.exploration, 'Exploration draft must include exploration state');
    assert.strictEqual(expDraft.exploration.nodes.length, 7, 'Exploration draft must honor nodeCount: 7');
    assert.ok(
      !String(expDraft.title || '').toLowerCase().includes('climber') &&
        !String(expDraft.narration || '').toLowerCase().includes('climber'),
      'Exploration copy must use Adventurers instead of Climbers',
    );

    const expAddRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'exploration',
      title: expDraft.title,
      narration: expDraft.narration,
      floor: 2,
      xpReward: expDraft.xpReward,
      exploration: expDraft.exploration,
      presentNow: true,
    });
    assert.strictEqual(expAddRes.status, 200, 'add_beat for exploration must return 200');
    const expBeat = expAddRes.data.beat;
    assert.strictEqual(expBeat.beatType, 'exploration', 'Persisted beat must keep beatType exploration');
    assert.ok(expBeat.exploration, 'Persisted beat must include exploration state');
    assert.strictEqual(expBeat.exploration.nodes.length, 7, 'Persisted exploration must have 7 nodes');
    assert.strictEqual(expBeat.exploration.originLabel, 'Ashgate');
    assert.strictEqual(expBeat.exploration.destinationLabel, 'Obsidian Gate');
    assert.strictEqual((expBeat.encounters || []).length, 0, 'Exploration beat must not populate combat encounters');
    assert.strictEqual(
      (expBeat.arena?.tokens || []).filter((t: any) => t.type === 'monster').length,
      0,
      'Exploration beat must not spawn 20x20 monster tokens',
    );

    // Non-overlapping node spacing & 0..100 bounds
    for (let i = 0; i < expBeat.exploration.nodes.length; i++) {
      const a = expBeat.exploration.nodes[i];
      assert.ok(a.x >= 0 && a.x <= 100 && a.y >= 0 && a.y <= 100, 'Node coords must be in 0..100');
      for (let j = i + 1; j < expBeat.exploration.nodes.length; j++) {
        const b = expBeat.exploration.nodes[j];
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 15, 'Nodes must have non-overlapping spacing');
      }
    }

    const expOrigin = expBeat.exploration.nodes.find((n: any) => n.kind === 'origin');
    const expDest = expBeat.exploration.nodes.find((n: any) => n.kind === 'destination');
    assert.ok(expOrigin, 'Exploration trail must include an origin node');
    assert.ok(expDest, 'Exploration trail must include a destination node');
    assert.strictEqual(
      expBeat.exploration.currentNodeId,
      expOrigin.id,
      'Exploration currentNodeId must start at origin node',
    );
    assert.strictEqual(expOrigin.revealed, true, 'Origin node must start revealed');
    assert.strictEqual(expOrigin.visited, true, 'Origin node must start visited');
    assert.strictEqual(expOrigin.resolved, true, 'Origin node must start resolved');
    assert.strictEqual(expDest.revealed, true, 'Destination node must start revealed');
    const distantUnrevealed = expBeat.exploration.nodes.filter((n: any) => !n.revealed);
    assert.ok(distantUnrevealed.length >= 1, 'Distant unvisited nodes must start with revealed === false');

    // Review Focus #1: Player fog-of-war masking in GET /api/state
    const playerExpState = await heroPlayer.get('/api/state');
    assert.strictEqual(playerExpState.status, 200);
    const playerExpBeat = (playerExpState.data.storyBeats || []).find((b: any) => b.id === expBeat.id);
    assert.ok(playerExpBeat && playerExpBeat.exploration, 'Presented exploration beat must be visible to player');
    const playerUnrevealedNodes = playerExpBeat.exploration.nodes.filter((n: any) => !n.revealed);
    assert.ok(playerUnrevealedNodes.length >= 1, 'Player state must contain unrevealed nodes to verify masking');
    for (const node of playerUnrevealedNodes) {
      assert.strictEqual(node.kind, 'unknown', 'Unrevealed node kind must be masked as unknown');
      assert.strictEqual(node.title, 'Unexplored Waypoint', 'Unrevealed node title must be masked');
      assert.strictEqual(node.description, '', 'Unrevealed node description must be masked');
      assert.strictEqual(node.dmNote, undefined, 'Unrevealed node dmNote must be stripped');
      assert.strictEqual(node.encounterSpecs, undefined, 'Unrevealed node encounterSpecs must be stripped');
      assert.strictEqual(node.chestTier, undefined, 'Unrevealed node chestTier must be stripped');
      assert.strictEqual(node.npc, undefined, 'Unrevealed node npc must be stripped');
    }
    for (const node of playerExpBeat.exploration.nodes.filter((n: any) => n.revealed)) {
      assert.strictEqual(node.dmNote, undefined, 'Revealed node dmNote must also be stripped for players');
    }
    const playerRevealedIds = new Set(
      playerExpBeat.exploration.nodes.filter((n: any) => n.revealed).map((n: any) => n.id),
    );
    const playerMaskedEdges = playerExpBeat.exploration.edges.filter(
      (e: any) => !playerRevealedIds.has(e.from) || !playerRevealedIds.has(e.to),
    );
    assert.ok(playerMaskedEdges.length >= 1, 'Edges connected to unrevealed nodes must exist to verify label masking');
    for (const edge of playerMaskedEdges) {
      assert.strictEqual(edge.label, undefined, 'Edge label to/from unrevealed node must be stripped for players');
    }

    // DM still sees full unmasked nodes & edge labels
    const dmExpState = await dm.get('/api/state');
    const dmExpBeat = (dmExpState.data.storyBeats || []).find((b: any) => b.id === expBeat.id);
    assert.ok(
      dmExpBeat.exploration.nodes.some((n: any) => !n.revealed && n.kind !== 'unknown'),
      'DM must retain full X-ray visibility of unrevealed nodes',
    );
    assert.ok(
      dmExpBeat.exploration.edges.some((e: any) => typeof e.label === 'string' && e.label.length > 0),
      'DM must retain descriptive edge labels',
    );

    // update_beat preserves beatType === 'exploration'
    const expUpdateRes = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: expBeat.id,
      beatType: 'exploration',
      title: '2F • Ashgate to Obsidian Gate (Updated)',
    });
    assert.strictEqual(expUpdateRes.status, 200);
    assert.strictEqual(expUpdateRes.data.beat.beatType, 'exploration');
    assert.strictEqual(expUpdateRes.data.beat.title, '2F • Ashgate to Obsidian Gate (Updated)');

    // Task 3: Server Exploration Movement, Pace, Roles, Threat & Node Interactions
    // 1. set_pace & set_role
    const setCautiousRes = await heroPlayer.action('exploration_action', {
      subAction: 'set_pace',
      beatId: expBeat.id,
      pace: 'cautious',
    });
    assert.strictEqual(setCautiousRes.status, 200, 'set_pace cautious must succeed');
    assert.strictEqual(setCautiousRes.data.exploration.pace, 'cautious');

    const roleHeroRes = await heroPlayer.action('exploration_action', {
      subAction: 'set_role',
      beatId: expBeat.id,
      characterId: heroCharId,
      role: 'scout',
    });
    assert.strictEqual(roleHeroRes.status, 200, 'Hero must be able to claim scout role');
    assert.strictEqual(roleHeroRes.data.exploration.partyRoles[heroCharId], 'scout');

    const roleFirstRes = await firstPlayer.action('exploration_action', {
      subAction: 'set_role',
      beatId: expBeat.id,
      characterId: firstCharId,
      role: 'navigator',
    });
    assert.strictEqual(roleFirstRes.status, 200, 'First player must be able to claim navigator role');
    assert.strictEqual(roleFirstRes.data.exploration.partyRoles[firstCharId], 'navigator');

    // RBAC: player cannot assign another player's role
    const spoofRoleRes = await firstPlayer.action('exploration_action', {
      subAction: 'set_role',
      beatId: expBeat.id,
      characterId: heroCharId,
      role: 'rearguard',
    });
    assert.strictEqual(spoofRoleRes.status, 403, 'Player must not spoof another Adventurer role');

    // Also verify forager & rearguard are valid roles
    const roleForagerRes = await dm.action('exploration_action', {
      subAction: 'set_role',
      beatId: expBeat.id,
      characterId: firstCharId,
      role: 'forager',
    });
    assert.strictEqual(roleForagerRes.status, 200);
    assert.strictEqual(roleForagerRes.data.exploration.partyRoles[firstCharId], 'forager');

    const roleRearguardRes = await dm.action('exploration_action', {
      subAction: 'set_role',
      beatId: expBeat.id,
      characterId: firstCharId,
      role: 'rearguard',
    });
    assert.strictEqual(roleRearguardRes.status, 200);
    assert.strictEqual(roleRearguardRes.data.exploration.partyRoles[firstCharId], 'rearguard');

    // Re-assign navigator for Threat mitigation test
    await dm.action('exploration_action', {
      subAction: 'set_role',
      beatId: expBeat.id,
      characterId: firstCharId,
      role: 'navigator',
    });

    // 2. Review Focus #3 (Non-lethal Forced March) & Review Focus #2 (DM AFK no-deadlock travel)
    const stateBeforeForced = await dm.get('/api/state');
    const savedHeroHp = Number(stateBeforeForced.data.characters[heroCharId].hp);
    const savedHeroMp = Number(stateBeforeForced.data.characters[heroCharId].mp);

    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { mp: 0, hp: 1 },
    });
    const setForcedRes = await dm.action('exploration_action', {
      subAction: 'set_pace',
      beatId: expBeat.id,
      pace: 'forced',
    });
    assert.strictEqual(setForcedRes.status, 200);
    assert.strictEqual(setForcedRes.data.exploration.pace, 'forced');

    const clearRandomRoadAmbush = async (beatId: string, nodeId?: string, restoreUnresolved = false) => {
      const curState = await dm.get('/api/state');
      const curBeat = (curState.data.storyBeats || []).find((b: any) => b.id === beatId);
      const curExp = curBeat?.exploration;
      if (!curExp) return;
      if (curExp.pendingHighThreatAmbush) {
        await dm.action('exploration_action', { subAction: 'dismiss_ambush', beatId });
      } else if (curExp.activeSkirmish?.status === 'active') {
        const escRes = await dm.action('exploration_action', { subAction: 'skirmish_escalate', beatId });
        if (escRes.status === 200 && escRes.data.combatBeat?.id) {
          await dm.action('story_action', {
            subAction: 'set_status',
            beatId: escRes.data.combatBeat.id,
            status: 'resolved',
          });
          await dm.action('exploration_action', {
            subAction: 'return_to_exploration',
            beatId: escRes.data.combatBeat.id,
          });
        }
      }
      if (curExp.activeRoadEvent) {
        await dm.action('exploration_action', { subAction: 'dismiss_road_event', beatId });
      }
      if (restoreUnresolved && nodeId) {
        await dm.action('exploration_action', {
          subAction: 'update_node',
          beatId,
          nodeId,
          resolved: false,
        });
      }
    };

    // DM travels to adjacent non-ambush node ('node-1' crossroads) with 0 player votes
    const dmMove1Res = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: expBeat.id,
      targetNodeId: 'node-1',
    });
    assert.strictEqual(dmMove1Res.status, 200, 'DM must travel with 0 player votes (Review Focus #2)');
    assert.strictEqual(dmMove1Res.data.exploration.currentNodeId, 'node-1');
    await clearRandomRoadAmbush(expBeat.id);
    const afterForcedState = await dm.get('/api/state');
    assert.strictEqual(
      afterForcedState.data.characters[heroCharId].hp,
      1,
      'Forced march with MP=0, HP=1 must remain non-lethal at HP=1 (Review Focus #3)',
    );
    assert.strictEqual(afterForcedState.data.characters[heroCharId].mp, 0);

    // Restore hero HP/MP and return to cautious pace for subsequent steps
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { hp: savedHeroHp, mp: savedHeroMp },
    });
    await dm.action('exploration_action', {
      subAction: 'set_pace',
      beatId: expBeat.id,
      pace: 'cautious',
    });

    // 3. Review Focus #2 (Player vote_move rules & unanimous living auto-advance)
    const playerPrematureMoveRes = await heroPlayer.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: expBeat.id,
      targetNodeId: 'node-2',
    });
    assert.strictEqual(playerPrematureMoveRes.status, 400, 'Player cannot travel without unanimous living vote');

    const playerNonAdjacentMoveRes = await heroPlayer.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: expBeat.id,
      targetNodeId: 'node-dest',
    });
    assert.strictEqual(playerNonAdjacentMoveRes.status, 400, 'Player cannot travel to non-adjacent waypoint');

    const nonAdjacentVoteRes = await heroPlayer.action('exploration_action', {
      subAction: 'vote_move',
      beatId: expBeat.id,
      characterId: heroCharId,
      targetNodeId: 'node-dest',
    });
    assert.strictEqual(nonAdjacentVoteRes.status, 400, 'Player cannot vote for non-adjacent waypoint');

    // First living Adventurer votes for adjacent landmark 'node-2' -> waits on second Adventurer
    const vote1Res = await firstPlayer.action('exploration_action', {
      subAction: 'vote_move',
      beatId: expBeat.id,
      characterId: firstCharId,
      targetNodeId: 'node-2',
    });
    assert.strictEqual(vote1Res.status, 200);
    assert.strictEqual(vote1Res.data.traveled, false, 'Single partial vote must not auto-travel yet');
    assert.strictEqual(vote1Res.data.exploration.currentNodeId, 'node-1');

    // Second living Adventurer agrees on 'node-2' -> auto-executes travel!
    const vote2Res = await heroPlayer.action('exploration_action', {
      subAction: 'vote_move',
      beatId: expBeat.id,
      characterId: heroCharId,
      targetNodeId: 'node-2',
    });
    assert.strictEqual(vote2Res.status, 200);
    assert.strictEqual(vote2Res.data.traveled, true, 'Unanimous living vote must auto-execute travel');
    assert.strictEqual(vote2Res.data.exploration.currentNodeId, 'node-2');
    await clearRandomRoadAmbush(expBeat.id);

    // 4. inspect_landmark (1 attempt, sets resolved = true)
    const inspectRes = await heroPlayer.action('exploration_action', {
      subAction: 'inspect_landmark',
      beatId: expBeat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(inspectRes.status, 200, 'inspect_landmark must succeed on landmark node');
    assert.strictEqual(inspectRes.data.node.resolved, true, 'inspect_landmark must mark node resolved');
    assert.ok(inspectRes.data.node.resolution, 'inspect_landmark must persist node.resolution summary');
    assert.ok(inspectRes.data.node.resolution.headline, 'node.resolution must include headline');
    assert.ok(inspectRes.data.node.resolution.summary, 'node.resolution must include summary');
    assert.strictEqual(inspectRes.data.node.resolution.stat, inspectRes.data.stat);
    assert.strictEqual(inspectRes.data.node.resolution.dc, inspectRes.data.dc);
    assert.strictEqual(inspectRes.data.node.resolution.rollTotal, inspectRes.data.roll.total);

    const inspectTwiceRes = await heroPlayer.action('exploration_action', {
      subAction: 'inspect_landmark',
      beatId: expBeat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(inspectTwiceRes.status, 400, 'inspect_landmark must reject 2nd attempt');

    // 5. update_node (DM only)
    const playerUpdateNodeRes = await heroPlayer.action('exploration_action', {
      subAction: 'update_node',
      beatId: expBeat.id,
      nodeId: 'node-3',
      title: 'Mossy Campfire Hollow',
      dmNote: 'Secret watcher above',
    });
    assert.strictEqual(playerUpdateNodeRes.status, 403, 'Players must not live-edit nodes');

    const dmUpdateNodeRes = await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: expBeat.id,
      nodeId: 'node-3',
      title: 'Mossy Campfire Hollow',
      dmNote: 'Secret watcher above',
      checkDc: 14,
    });
    assert.strictEqual(dmUpdateNodeRes.status, 200);
    assert.strictEqual(dmUpdateNodeRes.data.node.title, 'Mossy Campfire Hollow');
    assert.strictEqual(dmUpdateNodeRes.data.node.dmNote, 'Secret watcher above');

    // Player /api/action and /api/state still strip dmNote on live-edited node
    const playerAfterEditState = await heroPlayer.get('/api/state');
    const playerEditBeat = playerAfterEditState.data.storyBeats.find((b: any) => b.id === expBeat.id);
    const playerEditNode = playerEditBeat.exploration.nodes.find((n: any) => n.id === 'node-3');
    assert.strictEqual(playerEditNode.dmNote, undefined, 'Player view must strip live-edited dmNote');

    // 6. camp_rest (DM teleports to 'node-3' camp with 0 votes, restores 50% HP/MP, clears debuffs, lowers Threat by 15, blocks 2nd use)
    const dmTeleportCampRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: expBeat.id,
      targetNodeId: 'node-3',
    });
    assert.strictEqual(dmTeleportCampRes.status, 200, 'DM must be able to travel/teleport with 0 votes');
    assert.strictEqual(dmTeleportCampRes.data.exploration.currentNodeId, 'node-3');
    await clearRandomRoadAmbush(expBeat.id);

    // Ensure high enough threat to observe -15 reduction, wound hero, and apply debuff + buff
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { hp: 5, mp: 1 },
    });
    await dm.action('unit_effect_action', {
      targetType: 'player',
      targetId: heroCharId,
      sourceName: 'Swamp Hex',
      effectSpec: { kind: 'armor_break', potency: 2, duration: 2, target: 'enemy' },
    });
    await dm.action('unit_effect_action', {
      targetType: 'player',
      targetId: heroCharId,
      sourceName: 'Aegis Charm',
      effectSpec: { kind: 'shield', potency: 2, duration: 2, target: 'self' },
    });
    const preCampState = await dm.get('/api/state');
    const preCampHero = preCampState.data.characters[heroCharId];
    const preCampBeat = preCampState.data.storyBeats.find((b: any) => b.id === expBeat.id);
    const threatBeforeCamp = Number(preCampBeat.exploration.threat);

    const campRestRes = await heroPlayer.action('exploration_action', {
      subAction: 'camp_rest',
      beatId: expBeat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(campRestRes.status, 200, 'camp_rest must succeed once');
    assert.strictEqual(campRestRes.data.node.resolved, true, 'camp_rest must set node.resolved = true');

    const postCampState = await dm.get('/api/state');
    const postCampHero = postCampState.data.characters[heroCharId];
    const postCampBeat = postCampState.data.storyBeats.find((b: any) => b.id === expBeat.id);
    const expectedCampHp = Math.min(preCampHero.maxHp, preCampHero.hp + Math.max(1, Math.ceil(preCampHero.maxHp * 0.5)));
    const expectedCampMp = Math.min(preCampHero.maxMp, preCampHero.mp + Math.max(0, Math.ceil(preCampHero.maxMp * 0.5)));
    assert.strictEqual(postCampHero.hp, expectedCampHp, 'camp_rest must restore 50% Max HP');
    assert.strictEqual(postCampHero.mp, expectedCampMp, 'camp_rest must restore 50% Max MP');
    assert.ok(
      !(postCampHero.activeEffects || []).some((e: any) => e.category !== 'buff'),
      'camp_rest must clear combat debuffs',
    );
    assert.ok(
      (postCampHero.activeEffects || []).some((e: any) => e.kind === 'shield'),
      'camp_rest must preserve buffs',
    );
    assert.strictEqual(
      postCampBeat.exploration.threat,
      Math.max(0, threatBeforeCamp - 15),
      'camp_rest must lower Threat by 15 (clamped >= 0)',
    );

    const campRestTwiceRes = await heroPlayer.action('exploration_action', {
      subAction: 'camp_rest',
      beatId: expBeat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(campRestTwiceRes.status, 400, 'camp_rest must block 2nd use with 400');

    // 7. open_node_chest on 'node-5'
    const dmMoveChestRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: expBeat.id,
      targetNodeId: 'node-5',
    });
    assert.strictEqual(dmMoveChestRes.status, 200);
    await clearRandomRoadAmbush(expBeat.id);
    const preChestState = await dm.get('/api/state');
    const preChestHero = preChestState.data.characters[heroCharId];
    const expOpenChestRes = await heroPlayer.action('exploration_action', {
      subAction: 'open_node_chest',
      beatId: expBeat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(expOpenChestRes.status, 200, 'open_node_chest must succeed');
    assert.strictEqual(expOpenChestRes.data.node.resolved, true);
    assert.ok(expOpenChestRes.data.chestLootSummary, 'open_node_chest must return chestLootSummary');
    const postChestState = await dm.get('/api/state');
    const postChestHero = postChestState.data.characters[heroCharId];
    assert.ok(
      postChestHero.currency.gold > preChestHero.currency.gold ||
        (postChestHero.inventory || []).length > (preChestHero.inventory || []).length,
      'open_node_chest must grant gold/items',
    );
    const expOpenChestTwiceRes = await heroPlayer.action('exploration_action', {
      subAction: 'open_node_chest',
      beatId: expBeat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(expOpenChestTwiceRes.status, 400, 'open_node_chest must reject 2nd open');

    // 8. complete_journey blocked before destination, succeeds at destination
    const earlyCompleteRes = await dm.action('exploration_action', {
      subAction: 'complete_journey',
      beatId: expBeat.id,
    });
    assert.strictEqual(earlyCompleteRes.status, 400, 'complete_journey must fail before reaching destination');

    const dmMoveDestRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: expBeat.id,
      targetNodeId: 'node-dest',
    });
    assert.strictEqual(dmMoveDestRes.status, 200);
    const preCompleteState = await dm.get('/api/state');
    const heroXpBeforeComplete = Number(preCompleteState.data.characters[heroCharId].xp || 0);
    const completeRes = await dm.action('exploration_action', {
      subAction: 'complete_journey',
      beatId: expBeat.id,
    });
    assert.strictEqual(completeRes.status, 200, 'complete_journey at destination must succeed');
    assert.strictEqual(completeRes.data.beat.status, 'resolved');
    const postCompleteState = await dm.get('/api/state');
    assert.strictEqual(
      Number(postCompleteState.data.characters[heroCharId].xp || 0),
      heroXpBeforeComplete,
      'complete_journey must not award flat beat.xpReward (milestone XP moved to Main Quests)',
    );
    const doubleCompleteRes = await dm.action('exploration_action', {
      subAction: 'complete_journey',
      beatId: expBeat.id,
    });
    assert.strictEqual(doubleCompleteRes.status, 400, 'complete_journey must reject already-resolved journey');

    // 9. Second exploration beat covering resolve_hazard, talk_node_npc, and recruit_node_npc
    const exp2DraftRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      preset: 'exploration',
      prompt: 'Escort merchant NPC past collapsing chasm hazard toward Dawn Gate',
      floor: 2,
      originLabel: 'Dawn Trail',
      destinationLabel: 'Dawn Gate',
      nodeCount: 8,
      skipAi: true,
    });
    assert.strictEqual(exp2DraftRes.status, 200);
    const exp2AddRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'exploration',
      title: exp2DraftRes.data.draft.title,
      narration: exp2DraftRes.data.draft.narration,
      floor: 2,
      xpReward: exp2DraftRes.data.draft.xpReward,
      exploration: exp2DraftRes.data.draft.exploration,
      presentNow: true,
    });
    assert.strictEqual(exp2AddRes.status, 200);
    const exp2Beat = exp2AddRes.data.beat;
    const hazardNode = exp2Beat.exploration.nodes.find((n: any) => n.kind === 'hazard');
    const npcNode = exp2Beat.exploration.nodes.find((n: any) => n.kind === 'npc');
    assert.ok(hazardNode, 'Second exploration beat must contain a hazard node');
    assert.ok(npcNode, 'Second exploration beat must contain an npc node');

    await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp2Beat.id,
      targetNodeId: hazardNode.id,
    });
    await clearRandomRoadAmbush(exp2Beat.id, hazardNode.id, true);
    const hazardRes = await heroPlayer.action('exploration_action', {
      subAction: 'resolve_hazard',
      beatId: exp2Beat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(hazardRes.status, 200, 'resolve_hazard must succeed');
    assert.strictEqual(hazardRes.data.node.resolved, true, 'resolve_hazard must always set resolved = true');
    const hazardTwiceRes = await heroPlayer.action('exploration_action', {
      subAction: 'resolve_hazard',
      beatId: exp2Beat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(hazardTwiceRes.status, 400, 'resolve_hazard must allow only 1 attempt');

    await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp2Beat.id,
      targetNodeId: npcNode.id,
    });
    await clearRandomRoadAmbush(exp2Beat.id);
    const talkNpcRes = await heroPlayer.action('exploration_action', {
      subAction: 'talk_node_npc',
      beatId: exp2Beat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(talkNpcRes.status, 200, 'talk_node_npc must succeed');
    assert.strictEqual(talkNpcRes.data.node.npc.rewardClaimed, true, 'talk_node_npc must claim rewards once');

    const preRecruitState = await dm.get('/api/state');
    const heroGoldBeforeRecruit = Number(preRecruitState.data.characters[heroCharId].currency?.gold || 0);
    const recruitRes = await heroPlayer.action('exploration_action', {
      subAction: 'recruit_node_npc',
      beatId: exp2Beat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(recruitRes.status, 200, 'recruit_node_npc must succeed');
    assert.strictEqual(recruitRes.data.node.resolved, true);
    assert.strictEqual(recruitRes.data.node.npc.rewardClaimed, true);
    assert.ok(recruitRes.data.resident && recruitRes.data.resident.name === npcNode.npc.name);
    const postRecruitState = await dm.get('/api/state');
    assert.strictEqual(
      Number(postRecruitState.data.characters[heroCharId].currency?.gold || 0),
      heroGoldBeforeRecruit,
      'recruit_node_npc must cost 0 gold',
    );
    const recruitedInSettlement = (postRecruitState.data.settlements || []).some((s: any) =>
      (s.residents || []).some((r: any) => r.sourceBeatId === exp2Beat.id && r.sourceTokenId === npcNode.id),
    );
    assert.ok(recruitedInSettlement, 'recruit_node_npc must add resident to active settlement');
    const recruitTwiceRes = await heroPlayer.action('exploration_action', {
      subAction: 'recruit_node_npc',
      beatId: exp2Beat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(recruitTwiceRes.status, 400, 'recruit_node_npc must block duplicate recruitment');

    // Cleanly complete second beat
    await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp2Beat.id,
      targetNodeId: exp2Beat.exploration.destinationNodeId,
    });
    const complete2Res = await dm.action('exploration_action', {
      subAction: 'complete_journey',
      beatId: exp2Beat.id,
    });
    assert.strictEqual(complete2Res.status, 200);

    // 10. Security check: players cannot access or mutate unpresented exploration beats
    const hiddenExpDraftRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      preset: 'exploration',
      prompt: 'Secret shadow path behind the sanctum',
      floor: 2,
      nodeCount: 5,
      skipAi: true,
    });
    assert.strictEqual(hiddenExpDraftRes.status, 200);
    const hiddenExpAddRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'exploration',
      title: hiddenExpDraftRes.data.draft.title,
      narration: hiddenExpDraftRes.data.draft.narration,
      floor: 2,
      xpReward: hiddenExpDraftRes.data.draft.xpReward,
      exploration: hiddenExpDraftRes.data.draft.exploration,
      presentNow: false,
    });
    assert.strictEqual(hiddenExpAddRes.status, 200);
    const hiddenExpBeat = hiddenExpAddRes.data.beat;
    assert.strictEqual(hiddenExpBeat.presented, false);

    const playerHiddenWithIdRes = await heroPlayer.action('exploration_action', {
      subAction: 'set_pace',
      beatId: hiddenExpBeat.id,
      pace: 'forced',
    });
    assert.ok(
      playerHiddenWithIdRes.status === 403 || playerHiddenWithIdRes.status === 404,
      `Player must be blocked from accessing unpresented exploration beat by beatId (got ${playerHiddenWithIdRes.status})`,
    );

    const playerHiddenFallbackRes = await heroPlayer.action('exploration_action', {
      subAction: 'set_pace',
      pace: 'forced',
    });
    assert.ok(
      playerHiddenFallbackRes.status === 403 || playerHiddenFallbackRes.status === 404,
      `Player fallback lookup must ignore unpresented exploration beats (got ${playerHiddenFallbackRes.status})`,
    );

    // 11. DM-designated party controls exploration membership & 1/1 auto-travel
    const presentHiddenRes = await dm.action('story_action', {
      subAction: 'present_beat',
      beatId: hiddenExpBeat.id,
    });
    assert.strictEqual(presentHiddenRes.status, 200);

    const createPartyRes = await dm.action('manage_party', {
      subAction: 'create',
      name: 'Solo Vanguard',
      memberIds: [heroCharId],
      setActive: true,
    });
    assert.strictEqual(createPartyRes.status, 200, 'DM manage_party create must succeed');
    assert.ok(createPartyRes.data.activePartyId, 'activePartyId must be set');
    const createdPartyId = String(createPartyRes.data.activePartyId);

    const hiddenExp = presentHiddenRes.data.beat.exploration;
    const startEdge = hiddenExp.edges.find(
      (e: any) => e.from === hiddenExp.currentNodeId || e.to === hiddenExp.currentNodeId,
    );
    const adjTargetId =
      startEdge.from === hiddenExp.currentNodeId ? startEdge.to : startEdge.from;

    const standbyVoteRes = await firstPlayer.action('exploration_action', {
      subAction: 'vote_move',
      beatId: hiddenExpBeat.id,
      targetNodeId: adjTargetId,
    });
    assert.strictEqual(
      standbyVoteRes.status,
      403,
      'Non-member (Standby) player must be blocked from voting when a party is designated',
    );

    const soloVoteRes = await heroPlayer.action('exploration_action', {
      subAction: 'vote_move',
      beatId: hiddenExpBeat.id,
      targetNodeId: adjTargetId,
    });
    assert.strictEqual(soloVoteRes.status, 200, 'Designated member vote must succeed');
    assert.strictEqual(soloVoteRes.data.traveled, true, '1/1 designated member vote must auto-travel');
    assert.strictEqual(soloVoteRes.data.autoTraveled, true);
    await clearRandomRoadAmbush(hiddenExpBeat.id);

    // 12. Roadside event trigger, standby guard, choice resolution, and 100% Threat road ambush
    const triggerEventRes = await dm.action('exploration_action', {
      subAction: 'trigger_road_event',
      beatId: hiddenExpBeat.id,
      templateId: 'overturned_carriage',
    });
    assert.strictEqual(triggerEventRes.status, 200, 'DM trigger_road_event must succeed');
    assert.strictEqual(triggerEventRes.data.exploration.activeRoadEvent?.status, 'active');

    const standbyRoadRes = await firstPlayer.action('exploration_action', {
      subAction: 'resolve_road_event',
      beatId: hiddenExpBeat.id,
      choiceId: 'leave_it',
    });
    assert.strictEqual(standbyRoadRes.status, 403, 'Standby player must be blocked from resolving road event');

    const resolveRoadRes = await heroPlayer.action('exploration_action', {
      subAction: 'resolve_road_event',
      beatId: hiddenExpBeat.id,
      choiceId: 'leave_it',
    });
    assert.strictEqual(resolveRoadRes.status, 200, 'Designated member must resolve road event');
    assert.strictEqual(resolveRoadRes.data.roadEvent.status, 'resolved');
    assert.ok(resolveRoadRes.data.roadEvent.resolution?.headline, 'Road event must persist resolution headline');

    const dismissRoadRes = await heroPlayer.action('exploration_action', {
      subAction: 'dismiss_road_event',
      beatId: hiddenExpBeat.id,
    });
    assert.strictEqual(dismissRoadRes.status, 200, 'Player can dismiss already-resolved road event');
    assert.strictEqual(dismissRoadRes.data.exploration.activeRoadEvent, null);

    // Verify 100% Threat triggers a road ambush even when moving to a non-ambush node (e.g. landmark/origin)
    const preHighThreatState = await dm.get('/api/state');
    const preHighThreatExp = preHighThreatState.data.storyBeats.find((b: any) => b.id === hiddenExpBeat.id).exploration;
    const setThreat100Res = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: hiddenExpBeat.id,
      exploration: { ...preHighThreatExp, threat: 100 },
    });
    assert.strictEqual(setThreat100Res.status, 200);
    const nextNonSafeNode = hiddenExp.nodes.find(
      (n: any) => n.id !== adjTargetId && n.kind !== 'origin' && n.kind !== 'destination',
    );
    const highThreatMoveRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: hiddenExpBeat.id,
      targetNodeId: nextNonSafeNode.id,
    });
    assert.strictEqual(highThreatMoveRes.status, 200);
    assert.strictEqual(
      highThreatMoveRes.data.ambushTriggered,
      true,
      '100% Threat must trigger a road ambush on any non-origin/non-destination travel leg',
    );
    await clearRandomRoadAmbush(hiddenExpBeat.id);

    const resetPartyRes = await dm.action('manage_party', {
      subAction: 'set_active',
      partyId: null,
    });
    assert.strictEqual(resetPartyRes.status, 200);
    const deletePartyRes = await dm.action('manage_party', {
      subAction: 'delete',
      partyId: createdPartyId,
    });
    assert.strictEqual(deletePartyRes.status, 200);
  } finally {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  // =========================================================================
  // Task 4: Server Tiered Ambush Engine — Inline Skirmish & Linked Combat Beat
  // (Isolated Fastify instance with clean party state & fresh rate-limit window)
  // =========================================================================
  {
    const t4TempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-vtt-t4-'));
    const { app: t4App } = await buildApp({
      port: 0,
      host: '127.0.0.1',
      dataDir: t4TempDir,
      stateFile: path.join(t4TempDir, 'state.json'),
      backupDir: path.join(t4TempDir, 'backups'),
      dmPasscode: 'dm123',
      sessionSecret: 'integration-test-session-secret-32chars!',
      isProduction: false,
    });
    await t4App.listen({ port: 0, host: '127.0.0.1' });
    const t4Addr = t4App.server.address() as AddressInfo;
    const t4BaseUrl = `http://127.0.0.1:${t4Addr.port}`;
    const dm = new CookieClient(t4BaseUrl);
    const firstPlayer = new CookieClient(t4BaseUrl);
    const heroPlayer = new CookieClient(t4BaseUrl);

    try {
    const t4DmLogin = await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' });
    assert.strictEqual(t4DmLogin.status, 200);
    await dm.action('dm_manage_invites', {
      subAction: 'add',
      email: 't4first@tower.gg',
      characterId: '__new__',
      characterName: 'Kael Vanguard',
      race: 'Human',
      className: 'Guardian',
    });
    await dm.action('dm_manage_invites', {
      subAction: 'add',
      email: 't4hero@test.gg',
      characterId: '__new__',
      characterName: 'Lyra Scout',
      race: 'Elf',
      className: 'Ranger',
    });
    const t4State0 = await dm.get('/api/state');
    const firstCharId = t4State0.data.playerAccounts['t4first@tower.gg'].characterId;
    const heroCharId = t4State0.data.playerAccounts['t4hero@test.gg'].characterId;
    assert.ok(firstCharId && heroCharId);
    const t4P1Login = await firstPlayer.post('/api/auth/login', {
      identifier: 't4first@tower.gg',
      password: 'firstpass123',
    });
    assert.strictEqual(t4P1Login.status, 200);
    const t4P2Login = await heroPlayer.post('/api/auth/login', {
      identifier: 't4hero@test.gg',
      password: 'heropass123',
    });
    assert.strictEqual(t4P2Login.status, 200);
    await dm.action('session_control', { action: 'start' });
    const exp3DraftRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      preset: 'exploration',
      prompt: 'Cross the goblin-haunted ravine toward Dawn Keep',
      floor: 2,
      originLabel: 'Ravine Camp',
      destinationLabel: 'Dawn Keep',
      nodeCount: 7,
      skipAi: true,
    });
    assert.strictEqual(exp3DraftRes.status, 200);
    const exp3AddRes = await dm.action('story_action', {
      subAction: 'add_beat',
      beatType: 'exploration',
      title: exp3DraftRes.data.draft.title,
      narration: exp3DraftRes.data.draft.narration,
      floor: 2,
      xpReward: exp3DraftRes.data.draft.xpReward,
      exploration: exp3DraftRes.data.draft.exploration,
      presentNow: true,
    });
    assert.strictEqual(exp3AddRes.status, 200);
    const exp3Beat = exp3AddRes.data.beat;

    const preT4State = await dm.get('/api/state');
    const preT4Hero = preT4State.data.characters[heroCharId];
    const preT4First = preT4State.data.characters[firstCharId];
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { hp: preT4Hero.maxHp, mp: preT4Hero.maxMp },
    });
    await dm.action('update_character', {
      characterId: firstCharId,
      updates: { hp: preT4First.maxHp, mp: preT4First.maxMp },
    });
    const partyMaxHpT4 = Number(preT4Hero.maxHp || 20) + Number(preT4First.maxHp || 20);

    await dm.action('exploration_action', {
      subAction: 'set_role',
      beatId: exp3Beat.id,
      characterId: heroCharId,
      role: 'scout',
    });
    await dm.action('exploration_action', {
      subAction: 'set_role',
      beatId: exp3Beat.id,
      characterId: firstCharId,
      role: 'rearguard',
    });

    const exp3AmbushNode = exp3Beat.exploration.nodes.find((n: any) => n.kind === 'ambush');
    const exp3LandmarkNode = exp3Beat.exploration.nodes.find((n: any) => n.kind === 'landmark');
    const exp3CrossroadsNode = exp3Beat.exploration.nodes.find((n: any) => n.kind === 'crossroads');
    const exp3OtherNodes = exp3Beat.exploration.nodes.filter(
      (n: any) =>
        n.id !== exp3AmbushNode?.id &&
        n.id !== exp3LandmarkNode?.id &&
        n.id !== exp3CrossroadsNode?.id &&
        n.kind !== 'origin' &&
        n.kind !== 'destination',
    );
    assert.ok(exp3AmbushNode && exp3LandmarkNode && exp3CrossroadsNode && exp3OtherNodes.length >= 2);

    // 4.1 Low-Threat Skirmish, Lockout Guard, AFK DM Resolve & Majority Run (Review Focus #2 & #4)
    // Also verifies qty: 2 expands once (2 enemies / 2x HP, not N^2)
    const lowGobHp = Math.max(8, Math.floor(partyMaxHpT4 * 0.22));
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3AmbushNode.id,
      ambushTierOverride: 'auto',
      encounterSpecs: [
        {
          name: 'Bog Goblin',
          floor: 2,
          maxHp: lowGobHp,
          qty: 2,
          ac: 10,
          dr: 0,
          attackFormula: '1d20+3',
          damageFormula: '1d4+1',
        },
      ],
    });

    const skirmishEnterRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3AmbushNode.id,
    });
    assert.strictEqual(skirmishEnterRes.status, 200);
    assert.ok(
      skirmishEnterRes.data.exploration.activeSkirmish,
      'Low-threat ambush arrival must create activeSkirmish',
    );
    assert.strictEqual(skirmishEnterRes.data.exploration.activeSkirmish.status, 'active');
    assert.strictEqual(skirmishEnterRes.data.exploration.activeSkirmish.enemies.length, 2);
    assert.strictEqual(
      skirmishEnterRes.data.exploration.activeSkirmish.enemies.reduce((s: number, e: any) => s + Number(e.maxHp || 0), 0),
      lowGobHp * 2,
      'qty: 2 must expand to 2x total HP, not N^2',
    );
    assert.strictEqual(skirmishEnterRes.data.exploration.pendingHighThreatAmbush, null);

    // Lockout guard during activeSkirmish
    const voteLockedRes = await heroPlayer.action('exploration_action', {
      subAction: 'vote_move',
      beatId: exp3Beat.id,
      characterId: heroCharId,
      targetNodeId: exp3Beat.exploration.destinationNodeId,
    });
    assert.strictEqual(voteLockedRes.status, 400, 'vote_move must return 400 during activeSkirmish');

    const dmTravelLockedRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3Beat.exploration.destinationNodeId,
    });
    assert.strictEqual(dmTravelLockedRes.status, 400, 'travel_to_node must return 400 during activeSkirmish');

    const skirmishEnemies = skirmishEnterRes.data.exploration.activeSkirmish.enemies;
    const spoofChooseRes = await heroPlayer.action('exploration_action', {
      subAction: 'skirmish_choose',
      beatId: exp3Beat.id,
      characterId: firstCharId,
      action: 'defend',
    });
    assert.strictEqual(spoofChooseRes.status, 403, 'Player cannot choose skirmish action for another Adventurer');

    const playerResolveBlockedRes = await heroPlayer.action('exploration_action', {
      subAction: 'skirmish_resolve_round',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(playerResolveBlockedRes.status, 403, 'Only DM can force-resolve skirmish round');

    // Hero chooses attack; First Player stays AFK; DM resolves round without stalling
    const heroChooseRes = await heroPlayer.action('exploration_action', {
      subAction: 'skirmish_choose',
      beatId: exp3Beat.id,
      characterId: heroCharId,
      action: 'attack',
      targetEnemyId: skirmishEnemies[0].id,
    });
    assert.strictEqual(heroChooseRes.status, 200, 'skirmish_choose must succeed');
    assert.strictEqual(heroChooseRes.data.autoResolved, false, 'Single player choice must wait when partner is AFK');

    const afkResolveRes = await dm.action('exploration_action', {
      subAction: 'skirmish_resolve_round',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(afkResolveRes.status, 200, 'DM must resolve skirmish round with AFK player (Review Focus #2)');
    assert.strictEqual(afkResolveRes.data.exploration.activeSkirmish.status, 'active');
    assert.strictEqual(afkResolveRes.data.exploration.activeSkirmish.round, 2);

    // Majority 'run' vote succeeding -> returns to previousNodeId and adds +10 Threat
    const savedHeroAgi = Number(preT4Hero.stats?.AGI ?? 12);
    const savedFirstAgi = Number(preT4First.stats?.AGI ?? 12);
    const threatBeforeFlee = Number(afkResolveRes.data.exploration.threat);
    const previousBeforeFlee = afkResolveRes.data.exploration.previousNodeId;
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { stats: { ...preT4Hero.stats, AGI: 60 } },
    });
    await dm.action('update_character', {
      characterId: firstCharId,
      updates: { stats: { ...preT4First.stats, AGI: 60 } },
    });

    const runVote1 = await heroPlayer.action('exploration_action', {
      subAction: 'skirmish_choose',
      beatId: exp3Beat.id,
      characterId: heroCharId,
      action: 'run',
    });
    assert.strictEqual(runVote1.status, 200);
    assert.strictEqual(runVote1.data.autoResolved, false);

    const runVote2 = await firstPlayer.action('exploration_action', {
      subAction: 'skirmish_choose',
      beatId: exp3Beat.id,
      characterId: firstCharId,
      action: 'run',
    });
    assert.strictEqual(runVote2.status, 200);
    assert.strictEqual(runVote2.data.autoResolved, true, 'Unanimous skirmish choices must auto-resolve the round');
    assert.strictEqual(runVote2.data.skirmish.status, 'fled', 'Majority run vote with high AGI + Rearguard must flee');
    assert.strictEqual(
      runVote2.data.exploration.activeSkirmish,
      null,
      'Successful flee must clear activeSkirmish on exploration state',
    );
    assert.strictEqual(
      runVote2.data.exploration.currentNodeId,
      previousBeforeFlee,
      'Successful flee must return currentNodeId to previousNodeId',
    );
    assert.strictEqual(
      runVote2.data.exploration.threat,
      Math.min(100, threatBeforeFlee + 10),
      'Successful flee must add +10 Threat',
    );

    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { stats: { ...preT4Hero.stats, AGI: savedHeroAgi } },
    });
    await dm.action('update_character', {
      characterId: firstCharId,
      updates: { stats: { ...preT4First.stats, AGI: savedFirstAgi } },
    });

    // 4.2 Skirmish Escalate with Damaged Enemy HP Carry-Over
    const escalateEnemyMaxHp = Math.max(24, Math.floor(partyMaxHpT4 * 0.45));
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3AmbushNode.id,
      ambushTierOverride: 'skirmish',
      resolved: false,
      encounterSpecs: [
        {
          name: 'Cave Stalker',
          floor: 2,
          maxHp: escalateEnemyMaxHp,
          ac: 2,
          dr: 0,
          attackFormula: '1d20+2',
          damageFormula: '1d2',
        },
      ],
    });
    const reenterRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3AmbushNode.id,
    });
    assert.strictEqual(reenterRes.status, 200);
    assert.strictEqual(reenterRes.data.exploration.activeSkirmish?.status, 'active');

    let damagedEnemy: any = null;
    for (let roundTry = 0; roundTry < 6; roundTry++) {
      const sState = await dm.get('/api/state');
      const sHero = sState.data.characters[heroCharId];
      if (Number(sHero.hp) < 12) {
        await dm.action('update_character', { characterId: heroCharId, updates: { hp: sHero.maxHp } });
      }
      const curSkirmish = (sState.data.storyBeats || []).find((b: any) => b.id === exp3Beat.id)?.exploration
        ?.activeSkirmish;
      const targetEnemy = curSkirmish?.enemies?.[0];
      if (!targetEnemy) break;
      await heroPlayer.action('exploration_action', {
        subAction: 'skirmish_choose',
        beatId: exp3Beat.id,
        characterId: heroCharId,
        action: 'attack',
        targetEnemyId: targetEnemy.id,
      });
      const rRes = await dm.action('exploration_action', {
        subAction: 'skirmish_resolve_round',
        beatId: exp3Beat.id,
      });
      assert.strictEqual(rRes.status, 200);
      const afterEnemy = rRes.data.exploration.activeSkirmish?.enemies?.[0];
      if (afterEnemy && afterEnemy.hp > 0 && afterEnemy.hp < afterEnemy.maxHp) {
        damagedEnemy = afterEnemy;
        break;
      }
    }
    assert.ok(
      damagedEnemy && damagedEnemy.hp > 0 && damagedEnemy.hp < damagedEnemy.maxHp,
      'Enemy must take damage below maxHp before skirmish_escalate',
    );

    const escalateRes = await dm.action('exploration_action', {
      subAction: 'skirmish_escalate',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(escalateRes.status, 200, 'skirmish_escalate must succeed');
    const escCombatBeat = escalateRes.data.combatBeat;
    assert.ok(escCombatBeat, 'skirmish_escalate must create a linked combatBeat');
    assert.strictEqual(escCombatBeat.beatType, 'combat');
    assert.strictEqual(escCombatBeat.returnToBeatId, exp3Beat.id);
    assert.strictEqual(escCombatBeat.presented, true);

    const afterEscState = await dm.get('/api/state');
    const escParentBeat = afterEscState.data.storyBeats.find((b: any) => b.id === exp3Beat.id);
    const escChildBeat = afterEscState.data.storyBeats.find((b: any) => b.id === escCombatBeat.id);
    assert.strictEqual(escParentBeat.presented, false, 'skirmish_escalate must hide parent exploration beat');
    assert.strictEqual(escParentBeat.exploration.activeSkirmish, null, 'skirmish_escalate must clear activeSkirmish');
    assert.strictEqual(escChildBeat.presented, true);
    const escNode = escParentBeat.exploration.nodes.find((n: any) => n.id === exp3AmbushNode.id);
    assert.strictEqual(escNode.linkedCombatBeatId, escCombatBeat.id);
    const escMonTok = escChildBeat.arena.tokens.find((t: any) => t.type === 'monster');
    assert.ok(escMonTok, 'Escalated combat beat must spawn monster token');
    const escMonster = afterEscState.data.monsters.find((m: any) => m.id === escMonTok.id);
    assert.ok(escMonster, 'Escalated monster must exist in state.monsters');
    assert.strictEqual(
      escMonster.hp,
      damagedEnemy.hp,
      'skirmish_escalate must carry over current remaining HP to spawned monster',
    );
    assert.strictEqual(escMonster.maxHp, escalateEnemyMaxHp);

    // Resolve escalated combat beat and return to exploration
    await dm.action('story_action', {
      subAction: 'set_status',
      beatId: escCombatBeat.id,
      status: 'resolved',
    });
    const returnEscRes = await dm.action('exploration_action', {
      subAction: 'return_to_exploration',
      beatId: escCombatBeat.id,
    });
    assert.strictEqual(returnEscRes.status, 200);

    // 4.3 Skirmish Victory (all enemies <= 0 HP -> victory, XP/Gold, -10 Threat, node.resolved = true)
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3CrossroadsNode.id,
      kind: 'ambush',
      ambushTierOverride: 'skirmish',
      resolved: false,
      encounterSpecs: [
        {
          name: 'Frail Imp',
          floor: 2,
          maxHp: 1,
          ac: 1,
          dr: 0,
          attackFormula: '1d20+1',
          damageFormula: '1d2',
        },
      ],
    });
    const enterVicSkirmishRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3CrossroadsNode.id,
    });
    assert.strictEqual(enterVicSkirmishRes.status, 200);
    assert.strictEqual(enterVicSkirmishRes.data.exploration.activeSkirmish?.status, 'active');

    const preVicState = await dm.get('/api/state');
    const preVicHeroXp = Number(preVicState.data.characters[heroCharId].xp || 0);
    const preVicHeroGold = Number(preVicState.data.characters[heroCharId].currency?.gold || 0);
    const preVicThreat = Number(enterVicSkirmishRes.data.exploration.threat);

    let skirmishVictoryRes: any = null;
    for (let vTry = 0; vTry < 5; vTry++) {
      const sNow = await dm.get('/api/state');
      const sSkirm = sNow.data.storyBeats.find((b: any) => b.id === exp3Beat.id)?.exploration?.activeSkirmish;
      if (!sSkirm || sSkirm.status !== 'active') break;
      await heroPlayer.action('exploration_action', {
        subAction: 'skirmish_choose',
        beatId: exp3Beat.id,
        characterId: heroCharId,
        action: 'attack',
        targetEnemyId: sSkirm.enemies[0].id,
      });
      const vRes = await firstPlayer.action('exploration_action', {
        subAction: 'skirmish_choose',
        beatId: exp3Beat.id,
        characterId: firstCharId,
        action: 'attack',
        targetEnemyId: sSkirm.enemies[0].id,
      });
      if (vRes.data.skirmish?.status === 'victory') {
        skirmishVictoryRes = vRes;
        break;
      }
    }
    assert.ok(skirmishVictoryRes && skirmishVictoryRes.data.skirmish?.status === 'victory', 'Skirmish must end in victory');
    assert.strictEqual(skirmishVictoryRes.data.node.resolved, true, 'Skirmish victory must set node.resolved = true');
    assert.strictEqual(
      skirmishVictoryRes.data.exploration.threat,
      Math.max(0, preVicThreat - 10),
      'Skirmish victory must lower Threat by 10',
    );
    const postVicState = await dm.get('/api/state');
    assert.ok(Number(postVicState.data.characters[heroCharId].xp || 0) > preVicHeroXp, 'Skirmish victory must award XP');
    assert.ok(
      Number(postVicState.data.characters[heroCharId].currency?.gold || 0) > preVicHeroGold,
      'Skirmish victory must award Gold',
    );

    // 4.4 High-Threat Ambush (Threat = 80), Lockout Guard, Launch Combat Beat, Rearguard +3 Init & -25 Threat (Review Focus #4 & #5)
    const highThreatNode = exp3OtherNodes[0];
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: highThreatNode.id,
      kind: 'ambush',
      ambushTierOverride: 'auto',
      resolved: false,
      encounterSpecs: [
        {
          name: 'Shadow Stalker #1',
          floor: 2,
          maxHp: 12,
          ac: 12,
          dr: 0,
          attackFormula: '1d20+4',
          damageFormula: '1d6+2',
        },
      ],
    });
    const preHighState = await dm.get('/api/state');
    const preHighExpBeat = preHighState.data.storyBeats.find((b: any) => b.id === exp3Beat.id);
    await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: exp3Beat.id,
      exploration: { ...preHighExpBeat.exploration, threat: 80 },
    });

    const enterHighRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: highThreatNode.id,
    });
    assert.strictEqual(enterHighRes.status, 200);
    assert.ok(
      enterHighRes.data.exploration.pendingHighThreatAmbush,
      'Entering ambush node at threat >= 75 must set pendingHighThreatAmbush',
    );
    assert.strictEqual(enterHighRes.data.exploration.pendingHighThreatAmbush.nodeId, highThreatNode.id);

    // Player masking check for pendingHighThreatAmbush.enemies
    const playerHighState = await heroPlayer.get('/api/state');
    const playerHighBeat = playerHighState.data.storyBeats.find((b: any) => b.id === exp3Beat.id);
    assert.deepStrictEqual(
      playerHighBeat.exploration.pendingHighThreatAmbush.enemies,
      [],
      'Player view must mask pendingHighThreatAmbush enemy details',
    );
    assert.ok(
      !(playerHighBeat.exploration.travelLog || []).some((entry: any) =>
        String(entry.text || '').toLowerCase().includes('shadow stalker'),
      ),
      'Player travelLog must not leak pendingHighThreatAmbush enemy names',
    );

    // Review Focus #4: Lockout guard blocks vote_move, travel_to_node, and node interactions with 400
    const lockedVoteRes = await heroPlayer.action('exploration_action', {
      subAction: 'vote_move',
      beatId: exp3Beat.id,
      characterId: heroCharId,
      targetNodeId: exp3Beat.exploration.destinationNodeId,
    });
    assert.strictEqual(lockedVoteRes.status, 400, 'vote_move must return 400 during pendingHighThreatAmbush');

    const lockedInspectRes = await heroPlayer.action('exploration_action', {
      subAction: 'inspect_landmark',
      beatId: exp3Beat.id,
      nodeId: exp3LandmarkNode.id,
      characterId: heroCharId,
    });
    assert.strictEqual(
      lockedInspectRes.status,
      400,
      'inspect_landmark must return 400 during pendingHighThreatAmbush (Review Focus #4)',
    );

    const lockedDmInspectRes = await dm.action('exploration_action', {
      subAction: 'inspect_landmark',
      beatId: exp3Beat.id,
      nodeId: exp3LandmarkNode.id,
      characterId: heroCharId,
    });
    assert.strictEqual(lockedDmInspectRes.status, 400, 'DM inspect_landmark must also return 400 during lockout');

    const preLaunchState = await dm.get('/api/state');
    const firstCharLive = preLaunchState.data.characters[firstCharId];
    const baseRearguardInitMod =
      computeStatModifier(
        Number(firstCharLive.stats?.AGI ?? firstCharLive.stats?.DEX ?? 10),
        preLaunchState.data.mechanics,
        firstCharLive,
      ) + computePassiveModifiers(firstCharLive).bonusInitiative;
    const threatBeforeLaunch = Number(
      preLaunchState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration.threat,
    );

    const launchRes = await dm.action('exploration_action', {
      subAction: 'launch_ambush_beat',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(launchRes.status, 200, 'launch_ambush_beat must succeed');
    const launchedCombatBeat = launchRes.data.combatBeat;
    assert.ok(launchedCombatBeat, 'launch_ambush_beat must return created combatBeat');
    assert.strictEqual(launchedCombatBeat.returnToBeatId, exp3Beat.id);
    assert.strictEqual(launchedCombatBeat.presented, true);
    assert.ok((launchedCombatBeat.arena?.terrain || []).length > 0, 'Launched combat beat must have biome terrain');
    assert.ok(
      (launchedCombatBeat.arena?.tokens || []).some((t: any) => t.type === 'monster'),
      'Launched combat beat must pre-spawn monsters',
    );

    const duringCombatState = await dm.get('/api/state');
    const parentDuringCombat = duringCombatState.data.storyBeats.find((b: any) => b.id === exp3Beat.id);
    assert.strictEqual(parentDuringCombat.presented, false, 'launch_ambush_beat must flip parent presented = false');
    assert.strictEqual(parentDuringCombat.exploration.pendingHighThreatAmbush, null);
    const linkedNodeAfterLaunch = parentDuringCombat.exploration.nodes.find((n: any) => n.id === highThreatNode.id);
    assert.strictEqual(linkedNodeAfterLaunch.linkedCombatBeatId, launchedCombatBeat.id);

    const rearguardCombatant = (duringCombatState.data.combat?.combatants || []).find(
      (c: any) => c.id === firstCharId,
    );
    assert.ok(rearguardCombatant, 'Rearguard must be in combat turn order');
    assert.strictEqual(
      rearguardCombatant.initMod,
      baseRearguardInitMod + 3,
      'Rearguard must receive +3 initiative bonus on ambush launch',
    );

    // Review Focus #5: Resolve Combat Beat via set_status 'resolved' -> node.resolved = true & threat -25
    const resolveCombatRes = await dm.action('story_action', {
      subAction: 'set_status',
      beatId: launchedCombatBeat.id,
      status: 'resolved',
    });
    assert.strictEqual(resolveCombatRes.status, 200);

    const afterResolveState = await dm.get('/api/state');
    const parentAfterResolve = afterResolveState.data.storyBeats.find((b: any) => b.id === exp3Beat.id);
    const resolvedHighNode = parentAfterResolve.exploration.nodes.find((n: any) => n.id === highThreatNode.id);
    assert.strictEqual(resolvedHighNode.resolved, true, 'Resolving linked combat beat must mark parent node resolved');
    assert.strictEqual(
      parentAfterResolve.exploration.threat,
      Math.max(0, threatBeforeLaunch - 25),
      'Resolving linked combat beat must lower Threat by 25 (Review Focus #5)',
    );

    const returnRes = await dm.action('exploration_action', {
      subAction: 'return_to_exploration',
      beatId: launchedCombatBeat.id,
    });
    assert.strictEqual(returnRes.status, 200, 'return_to_exploration must succeed');
    const afterReturnState = await dm.get('/api/state');
    assert.strictEqual(
      afterReturnState.data.storyBeats.find((b: any) => b.id === launchedCombatBeat.id).presented,
      false,
      'return_to_exploration must set combatBeat.presented = false',
    );
    assert.strictEqual(
      afterReturnState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).presented,
      true,
      'return_to_exploration must set parent explorationBeat.presented = true',
    );

    // 4.5 combatVictory.ts auto-sync hook, downgrade_ambush, dismiss_ambush, failed outcome, & 100% road ambush
    const victoryNode = exp3OtherNodes[1];
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: victoryNode.id,
      kind: 'ambush',
      ambushTierOverride: 'combat_beat',
      resolved: false,
      encounterSpecs: [
        {
          name: 'Glass Imp',
          floor: 2,
          maxHp: 4,
          ac: 10,
          dr: 0,
          attackFormula: '1d20+2',
          damageFormula: '1d4',
        },
      ],
    });
    const preAutoState = await dm.get('/api/state');
    const preAutoExp = preAutoState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration;
    await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: exp3Beat.id,
      exploration: { ...preAutoExp, threat: 50 },
    });
    await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: victoryNode.id,
    });
    const autoLaunchRes = await dm.action('exploration_action', {
      subAction: 'launch_ambush_beat',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(autoLaunchRes.status, 200);
    const autoCombatBeat = autoLaunchRes.data.combatBeat;
    const preKillState = await dm.get('/api/state');
    const threatBeforeAutoKill = Number(
      preKillState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration.threat,
    );
    const autoMonToks = autoCombatBeat.arena.tokens.filter((t: any) => t.type === 'monster');
    assert.ok(autoMonToks.length >= 1);
    for (const mTok of autoMonToks) {
      await dm.action('inflict_damage', {
        monsterId: mTok.id,
        attackerId: heroCharId,
        beatId: autoCombatBeat.id,
        rawDamage: 50,
        damageType: 'Slashing',
        ignoreFormula: true,
      });
    }
    const postKillState = await dm.get('/api/state');
    const postKillCombatBeat = postKillState.data.storyBeats.find((b: any) => b.id === autoCombatBeat.id);
    const postKillParentBeat = postKillState.data.storyBeats.find((b: any) => b.id === exp3Beat.id);
    assert.strictEqual(postKillCombatBeat.status, 'resolved', 'combatVictory must resolve launched combat beat');
    assert.strictEqual(
      postKillParentBeat.exploration.nodes.find((n: any) => n.id === victoryNode.id).resolved,
      true,
      'combatVictory must resolve linked exploration node',
    );
    assert.strictEqual(
      postKillParentBeat.exploration.threat,
      Math.max(0, threatBeforeAutoKill - 25),
      'combatVictory must drop Threat by 25',
    );
    await dm.action('exploration_action', {
      subAction: 'return_to_exploration',
      beatId: autoCombatBeat.id,
    });

    // downgrade_ambush, failed combat outcome, & dismiss_ambush
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3AmbushNode.id,
      kind: 'ambush',
      ambushTierOverride: 'combat_beat',
      resolved: false,
    });
    const preFailSetupState = await dm.get('/api/state');
    const preFailExp = preFailSetupState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration;
    await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: exp3Beat.id,
      exploration: { ...preFailExp, threat: 100 },
    });
    // Reset crossroads to unresolved at threat=100 to verify 100% road ambush trigger
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3CrossroadsNode.id,
      kind: 'crossroads',
      ambushTierOverride: 'auto',
      resolved: false,
      encounterSpecs: [],
    });
    const road100Res = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3CrossroadsNode.id,
    });
    assert.strictEqual(road100Res.status, 200);
    assert.ok(
      road100Res.data.exploration.pendingHighThreatAmbush || road100Res.data.exploration.activeSkirmish,
      'Threat >= 100 must guarantee 100% road ambush on unresolved crossroads',
    );
    assert.strictEqual(
      road100Res.data.exploration.nodes.find((n: any) => n.id === exp3CrossroadsNode.id).resolved,
      false,
      'Crossroads node must stay unresolved when a road ambush triggers',
    );

    const downgradeRes = await dm.action('exploration_action', {
      subAction: 'downgrade_ambush',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(downgradeRes.status, 200, 'downgrade_ambush must convert pendingHighThreatAmbush to activeSkirmish');
    assert.strictEqual(downgradeRes.data.exploration.pendingHighThreatAmbush, null);
    assert.strictEqual(downgradeRes.data.exploration.activeSkirmish?.status, 'active');

    const escFailRes = await dm.action('exploration_action', {
      subAction: 'skirmish_escalate',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(escFailRes.status, 200);
    const failCombatBeatId = escFailRes.data.combatBeat.id;
    const preFailState = await dm.get('/api/state');
    const preFailExpSnap = preFailState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration;
    await dm.action('story_action', {
      subAction: 'set_status',
      beatId: failCombatBeatId,
      status: 'failed',
    });
    const postFailState = await dm.get('/api/state');
    const postFailExp = postFailState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration;
    assert.strictEqual(
      postFailExp.nodes.find((n: any) => n.id === exp3CrossroadsNode.id).resolved,
      false,
      'Failed linked combat beat must leave node unresolved',
    );
    assert.strictEqual(
      postFailExp.currentNodeId,
      preFailExpSnap.previousNodeId,
      'Failed linked combat beat must return party to previousNodeId',
    );
    assert.strictEqual(
      postFailExp.threat,
      Math.max(0, Number(preFailExpSnap.threat) - 10),
      'Failed linked combat beat must reduce Threat by 10',
    );
    await dm.action('exploration_action', {
      subAction: 'return_to_exploration',
      beatId: failCombatBeatId,
    });

    // dismiss_ambush check
    await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3AmbushNode.id,
    });
    const dismissRes = await dm.action('exploration_action', {
      subAction: 'dismiss_ambush',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(dismissRes.status, 200, 'dismiss_ambush must succeed');
    assert.strictEqual(dismissRes.data.exploration.pendingHighThreatAmbush, null);
    assert.strictEqual(dismissRes.data.node.resolved, true, 'dismiss_ambush must mark node resolved = true');

    // 4.6 Skirmish Spell casting (MP deduction + heal) & Party Defeat (1 HP revive + -10% gold toll + retreat)
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3AmbushNode.id,
      kind: 'ambush',
      ambushTierOverride: 'skirmish',
      resolved: false,
      encounterSpecs: [
        {
          name: 'Training Slime',
          floor: 2,
          maxHp: 40,
          ac: 10,
          dr: 0,
          attackFormula: '1d20+2',
          damageFormula: '1d2',
        },
      ],
    });
    const spellSetupState = await dm.get('/api/state');
    const spellHero = spellSetupState.data.characters[heroCharId];
    const spellFirst = spellSetupState.data.characters[firstCharId];
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: {
        hp: Math.max(1, spellHero.maxHp - 6),
        mp: spellHero.maxMp,
      },
    });
    await dm.action('update_character', {
      characterId: firstCharId,
      updates: {
        hp: spellFirst.maxHp,
        mp: spellFirst.maxMp,
      },
    });
    await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: 'node-origin',
    });
    const enterSpellSkirmishRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3AmbushNode.id,
    });
    assert.strictEqual(enterSpellSkirmishRes.status, 200);
    assert.strictEqual(enterSpellSkirmishRes.data.exploration.activeSkirmish?.status, 'active');

    const preSpellHeroMp = (await dm.get('/api/state')).data.characters[heroCharId].mp;
    const spellChooseRes = await heroPlayer.action('exploration_action', {
      subAction: 'skirmish_choose',
      beatId: exp3Beat.id,
      characterId: heroCharId,
      action: 'spell',
      spellId: 'sp-mending-light',
      targetCharacterId: heroCharId,
    });
    assert.strictEqual(spellChooseRes.status, 200, 'skirmish_choose spell must succeed');
    const spellResolveRes = await dm.action('exploration_action', {
      subAction: 'skirmish_resolve_round',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(spellResolveRes.status, 200);
    const postSpellState = await dm.get('/api/state');
    assert.ok(
      postSpellState.data.characters[heroCharId].mp < preSpellHeroMp,
      'skirmish spell cast must deduct MP',
    );
    // Cleanly escalate & resolve the slime skirmish so we can set up the defeat test
    const slimeEscRes = await dm.action('exploration_action', { subAction: 'skirmish_escalate', beatId: exp3Beat.id });
    await dm.action('story_action', { subAction: 'set_status', beatId: slimeEscRes.data.combatBeat.id, status: 'resolved' });
    await dm.action('exploration_action', { subAction: 'return_to_exploration', beatId: slimeEscRes.data.combatBeat.id });

    // Trigger party defeat at 1 HP with overwhelming enemies
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3AmbushNode.id,
      kind: 'ambush',
      ambushTierOverride: 'skirmish',
      resolved: false,
      encounterSpecs: [
        { name: 'Dread Executioner #1', floor: 2, maxHp: 30, ac: 18, dr: 2, attackFormula: '1d20+30', damageFormula: '25' },
        { name: 'Dread Executioner #2', floor: 2, maxHp: 30, ac: 18, dr: 2, attackFormula: '1d20+30', damageFormula: '25' },
        { name: 'Dread Executioner #3', floor: 2, maxHp: 30, ac: 18, dr: 2, attackFormula: '1d20+30', damageFormula: '25' },
        { name: 'Dread Executioner #4', floor: 2, maxHp: 30, ac: 18, dr: 2, attackFormula: '1d20+30', damageFormula: '25' },
      ],
    });
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { hp: 1, currency: { gold: 100, manaStones: 0 } },
    });
    await dm.action('update_character', {
      characterId: firstCharId,
      updates: { hp: 1, currency: { gold: 100, manaStones: 0 } },
    });
    await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: 'node-origin',
    });
    const enterDefeatSkirmishRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3AmbushNode.id,
    });
    assert.strictEqual(enterDefeatSkirmishRes.status, 200);
    assert.strictEqual(enterDefeatSkirmishRes.data.exploration.activeSkirmish?.status, 'active');

    let defeatRes: any = null;
    for (let dTry = 0; dTry < 5; dTry++) {
      const dState = await dm.get('/api/state');
      const dExp = dState.data.storyBeats.find((b: any) => b.id === exp3Beat.id)?.exploration;
      if (!dExp?.activeSkirmish || dExp.activeSkirmish.status !== 'active') break;
      const rRes = await dm.action('exploration_action', {
        subAction: 'skirmish_resolve_round',
        beatId: exp3Beat.id,
      });
      if (rRes.data.skirmish?.status === 'defeated') {
        defeatRes = rRes;
        break;
      }
    }
    assert.ok(defeatRes && defeatRes.data.skirmish?.status === 'defeated', 'Overwhelmed party must trigger skirmish defeat');
    assert.strictEqual(defeatRes.data.exploration.activeSkirmish, null, 'Skirmish defeat must clear activeSkirmish');
    assert.strictEqual(
      defeatRes.data.exploration.currentNodeId,
      enterDefeatSkirmishRes.data.exploration.previousNodeId,
      'Skirmish defeat must return party to previousNodeId',
    );
    const postDefeatState = await dm.get('/api/state');
    assert.strictEqual(postDefeatState.data.characters[heroCharId].hp, 1, 'Skirmish defeat must revive party at 1 HP');
    assert.strictEqual(postDefeatState.data.characters[firstCharId].hp, 1, 'Skirmish defeat must revive ally at 1 HP');
    assert.strictEqual(postDefeatState.data.characters[heroCharId].currency.gold, 90, 'Skirmish defeat must apply -10% gold toll');
    assert.strictEqual(postDefeatState.data.characters[firstCharId].currency.gold, 90, 'Skirmish defeat must apply -10% gold toll to ally');

    // 4.7 Weather checkMod in rollExplorationNodeCheck & Linked Combat Beat round-limit timeout
    await dm.action('update_character', {
      characterId: heroCharId,
      updates: { hp: preT4Hero.maxHp, mp: preT4Hero.maxMp },
    });
    await dm.action('update_character', {
      characterId: firstCharId,
      updates: { hp: preT4First.maxHp, mp: preT4First.maxMp },
    });
    await dm.action('exploration_action', {
      subAction: 'set_pace',
      beatId: exp3Beat.id,
      pace: 'normal',
    });
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3LandmarkNode.id,
      resolved: false,
      checkStat: 'PER',
    });
    const preWeatherState = await dm.get('/api/state');
    const preWeatherExp = preWeatherState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration;
    const weatherHero = preWeatherState.data.characters[heroCharId];
    const expectedPerMod = computeStatModifier(
      Number(weatherHero.stats?.PER ?? 10),
      preWeatherState.data.mechanics,
      weatherHero,
    );
    await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: exp3Beat.id,
      exploration: {
        ...preWeatherExp,
        weather: {
          label: 'Gale Squall',
          ambushMod: 0,
          checkMod: -3,
          effectSummary: '-3 to check rolls',
        },
      },
    });
    const moveToWeatherLandmarkRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3LandmarkNode.id,
    });
    assert.strictEqual(moveToWeatherLandmarkRes.status, 200);
    if (moveToWeatherLandmarkRes.data.exploration?.pendingHighThreatAmbush) {
      await dm.action('exploration_action', { subAction: 'dismiss_ambush', beatId: exp3Beat.id });
    } else if (moveToWeatherLandmarkRes.data.exploration?.activeSkirmish?.status === 'active') {
      const escWeatherRes = await dm.action('exploration_action', {
        subAction: 'skirmish_escalate',
        beatId: exp3Beat.id,
      });
      if (escWeatherRes.status === 200 && escWeatherRes.data.combatBeat?.id) {
        await dm.action('story_action', {
          subAction: 'set_status',
          beatId: escWeatherRes.data.combatBeat.id,
          status: 'resolved',
        });
        await dm.action('exploration_action', {
          subAction: 'return_to_exploration',
          beatId: escWeatherRes.data.combatBeat.id,
        });
      }
    }
    if (moveToWeatherLandmarkRes.data.exploration?.activeRoadEvent) {
      await dm.action('exploration_action', { subAction: 'dismiss_road_event', beatId: exp3Beat.id });
    }
    const weatherNegInspectRes = await heroPlayer.action('exploration_action', {
      subAction: 'inspect_landmark',
      beatId: exp3Beat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(weatherNegInspectRes.status, 200, 'inspect_landmark with negative weather.checkMod must succeed');
    assert.strictEqual(
      weatherNegInspectRes.data.roll.modifier,
      expectedPerMod - 3,
      'rollExplorationNodeCheck must include weather.checkMod (-3) in roll modifier',
    );
    assert.ok(
      String(weatherNegInspectRes.data.roll.breakdown || '').includes('Weather -3'),
      `rollExplorationNodeCheck breakdown must include Weather -3 (got "${weatherNegInspectRes.data.roll.breakdown}")`,
    );

    // Also verify positive weather.checkMod (+2)
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3LandmarkNode.id,
      resolved: false,
      checkStat: 'PER',
    });
    const midWeatherState = await dm.get('/api/state');
    const midWeatherExp = midWeatherState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration;
    await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: exp3Beat.id,
      exploration: {
        ...midWeatherExp,
        threat: 60,
        weather: {
          label: 'Sunlit Tailwind',
          ambushMod: 0,
          checkMod: 2,
          effectSummary: '+2 to check rolls',
        },
      },
    });
    const weatherPosInspectRes = await heroPlayer.action('exploration_action', {
      subAction: 'inspect_landmark',
      beatId: exp3Beat.id,
      characterId: heroCharId,
    });
    assert.strictEqual(weatherPosInspectRes.status, 200);
    assert.strictEqual(
      weatherPosInspectRes.data.roll.modifier,
      expectedPerMod + 2,
      'rollExplorationNodeCheck must include positive weather.checkMod (+2) in roll modifier',
    );
    assert.ok(
      String(weatherPosInspectRes.data.roll.breakdown || '').includes('Weather +2'),
      `rollExplorationNodeCheck breakdown must include Weather +2 (got "${weatherPosInspectRes.data.roll.breakdown}")`,
    );

    // Linked Combat Beat round-limit timeout -> syncLinkedExplorationOnCombatEnd('failed')
    await dm.action('exploration_action', {
      subAction: 'update_node',
      beatId: exp3Beat.id,
      nodeId: exp3AmbushNode.id,
      kind: 'ambush',
      ambushTierOverride: 'combat_beat',
      resolved: false,
      encounterSpecs: [
        {
          name: 'Timeout Warden',
          floor: 2,
          maxHp: 40,
          ac: 16,
          dr: 2,
          attackFormula: '1d20+1',
          damageFormula: '1',
        },
      ],
    });
    const enterTimeoutNodeRes = await dm.action('exploration_action', {
      subAction: 'travel_to_node',
      beatId: exp3Beat.id,
      targetNodeId: exp3AmbushNode.id,
    });
    assert.strictEqual(enterTimeoutNodeRes.status, 200);
    assert.ok(enterTimeoutNodeRes.data.exploration.pendingHighThreatAmbush);
    const timeoutLaunchRes = await dm.action('exploration_action', {
      subAction: 'launch_ambush_beat',
      beatId: exp3Beat.id,
    });
    assert.strictEqual(timeoutLaunchRes.status, 200);
    const timeoutCombatBeat = timeoutLaunchRes.data.combatBeat;
    assert.strictEqual(timeoutCombatBeat.returnToBeatId, exp3Beat.id);

    const setMaxRoundsRes = await dm.action('story_action', {
      subAction: 'set_status',
      beatId: timeoutCombatBeat.id,
      maxRounds: 1,
    });
    assert.strictEqual(setMaxRoundsRes.status, 200);

    const preTimeoutState = await dm.get('/api/state');
    const threatBeforeTimeout = Number(
      preTimeoutState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration.threat,
    );
    const timeoutCombatantCount = Math.max(1, (preTimeoutState.data.combat?.combatants || []).length);
    let timedOut = false;
    for (let step = 0; step <= timeoutCombatantCount; step++) {
      const turnRes = await dm.action('initiative_action', {
        subAction: 'next_turn',
        beatId: timeoutCombatBeat.id,
      });
      assert.strictEqual(turnRes.status, 200);
      const checkState = await dm.get('/api/state');
      const curTimeoutBeat = checkState.data.storyBeats.find((b: any) => b.id === timeoutCombatBeat.id);
      if (curTimeoutBeat?.status === 'failed') {
        timedOut = true;
        break;
      }
    }
    assert.ok(timedOut, 'Advancing past maxRounds=1 must fail the linked combat beat');
    const postTimeoutState = await dm.get('/api/state');
    const postTimeoutCombatBeat = postTimeoutState.data.storyBeats.find((b: any) => b.id === timeoutCombatBeat.id);
    const postTimeoutParentExp = postTimeoutState.data.storyBeats.find((b: any) => b.id === exp3Beat.id).exploration;
    assert.strictEqual(postTimeoutCombatBeat.status, 'failed');
    assert.strictEqual(
      postTimeoutParentExp.nodes.find((n: any) => n.id === exp3AmbushNode.id).resolved,
      false,
      'Round-limit timeout on linked combat beat must leave exploration node unresolved',
    );
    assert.strictEqual(
      postTimeoutParentExp.currentNodeId,
      exp3LandmarkNode.id,
      'Round-limit timeout on linked combat beat must retreat party to previousNodeId',
    );
    assert.strictEqual(
      postTimeoutParentExp.threat,
      Math.max(0, threatBeforeTimeout - 10),
      'Round-limit timeout on linked combat beat must lower Threat by 10',
    );

    // Unit check: applyTerrainOnTurnStart must ignore exploration beats (isCombatBeat)
    const terrainUnitState = getInitialState();
    terrainUnitState.characters.u1 = {
      id: 'u1',
      name: 'Ayla',
      maxHp: 40,
      hp: 20,
      maxMp: 20,
      mp: 10,
      ac: 12,
      dr: 0,
      stats: { STR: 10, AGI: 10, CON: 10, INT: 10, PER: 10, LUCK: 10 },
      activeEffects: [],
    } as any;
    terrainUnitState.storyBeats = [
      {
        id: 'b-terrain-exp',
        order: 1,
        floor: 1,
        beatType: 'exploration',
        title: 'Trail',
        narration: '',
        presented: true,
        status: 'active',
        xpReward: 0,
        arena: {
          cols: 10,
          rows: 10,
          biome: 'volcanic',
          terrain: [{ x: 1, y: 1, type: 'lava' }],
          tokens: [{ id: 'u1', name: 'Ayla', type: 'player', x: 1, y: 1, color: '#38bdf8' }],
          chests: [],
        },
      } as any,
    ];
    applyTerrainOnTurnStart({ state: terrainUnitState } as any, 'u1', 'player');
    assert.strictEqual(
      terrainUnitState.characters.u1.hp,
      20,
      'applyTerrainOnTurnStart must not apply combat lava hazards to exploration beats',
    );

    // Unit assertions for evaluateAmbushTier
    const unitState = getInitialState();
    const unitChars = Object.values(unitState.characters || {});
    if (unitChars.length === 0) {
      unitState.characters.u1 = { id: 'u1', name: 'Ayla', maxHp: 40, hp: 40 } as any;
    }
    const unitPartyHp = Object.values(unitState.characters).reduce((s, c) => s + Number(c.maxHp || 0), 0);
    const makeUnitBeat = (threat: number): any => ({
      id: 'b-unit',
      floor: 1,
      beatType: 'exploration',
      exploration: { threat },
    });
    assert.strictEqual(
      evaluateAmbushTier(
        unitState,
        makeUnitBeat(10),
        { id: 'n1', ambushTierOverride: 'combat_beat' } as any,
        [{ name: 'Goblin', maxHp: 5, ac: 10, dr: 0, attackFormula: '1d20+2', damageFormula: '1d4' }],
      ),
      'combat_beat',
    );
    assert.strictEqual(
      evaluateAmbushTier(
        unitState,
        makeUnitBeat(95),
        { id: 'n1', ambushTierOverride: 'skirmish' } as any,
        [{ name: 'Floor Boss', maxHp: 500, ac: 18, dr: 5, attackFormula: '1d20+9', damageFormula: '2d8', iconId: 'boss' }],
      ),
      'skirmish',
    );
    assert.strictEqual(
      evaluateAmbushTier(
        unitState,
        makeUnitBeat(10),
        { id: 'n1', ambushTierOverride: 'auto' } as any,
        [{ name: 'Goblin Chief', tier: 'Mini-Boss', maxHp: 10, ac: 12, dr: 0, attackFormula: '1d20+4', damageFormula: '1d6' } as any],
      ),
      'combat_beat',
    );
    assert.strictEqual(
      evaluateAmbushTier(
        unitState,
        makeUnitBeat(10),
        { id: 'n1', ambushTierOverride: 'auto' } as any,
        [{ name: 'Brute', maxHp: Math.ceil(unitPartyHp * 0.7), ac: 12, dr: 0, attackFormula: '1d20+4', damageFormula: '1d8' }],
      ),
      'combat_beat',
    );
    assert.strictEqual(
      evaluateAmbushTier(
        unitState,
        makeUnitBeat(75),
        { id: 'n1', ambushTierOverride: 'auto' } as any,
        [{ name: 'Goblin', maxHp: 5, ac: 10, dr: 0, attackFormula: '1d20+2', damageFormula: '1d4' }],
      ),
      'combat_beat',
    );
    assert.strictEqual(
      evaluateAmbushTier(
        unitState,
        makeUnitBeat(40),
        { id: 'n1', ambushTierOverride: 'auto' } as any,
        [{ name: 'Goblin', maxHp: 5, ac: 10, dr: 0, attackFormula: '1d20+2', damageFormula: '1d4' }],
      ),
      'skirmish',
    );

    // =========================================================================
    // SUITE 43: Session Generator, Planned Sessions & Multi-Line Beat Manifest
    // =========================================================================
    console.log('43. Testing Session Generator, Planned Sessions & Multi-Line Exploration Manifest...');

    // 43.1 Player must be blocked (403) from session_plan_action and see empty plannedSessions
    const playerPlanBlock = await heroPlayer.action('session_plan_action', {
      subAction: 'skim_session_outline',
      rawNotes: 'CHAPTER 1\nExplore the forest',
      skipAi: true,
    });
    assert.strictEqual(playerPlanBlock.status, 403, 'Player calling session_plan_action must receive 403');

    // 43.2 Empty notes -> 400; single plain paragraph -> >= 1 outline item
    const emptySkimRes = await dm.action('session_plan_action', {
      subAction: 'skim_session_outline',
      rawNotes: '   \n  ',
      skipAi: true,
    });
    assert.strictEqual(emptySkimRes.status, 400, 'Whitespace-only rawNotes must return 400');

    const singleParaSkim = await dm.action('session_plan_action', {
      subAction: 'skim_session_outline',
      rawNotes: 'The Adventurers arrive at a misty village looking for a lost relic.',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(singleParaSkim.status, 200, 'Single-paragraph skim must succeed');
    assert.ok(
      Array.isArray(singleParaSkim.data.session?.outline) && singleParaSkim.data.session.outline.length >= 1,
      'Single-paragraph skim must produce at least 1 outline item',
    );

    // 43.3 Full Chapter 1 Google Doc outline skim
    const chapter1Notes = `CHAPTER 1 – THE START OF THE BEGINNING
\tYou need to create a settlement.
\tYou need to gather materials.
\tOPTION 1
\t\tGATHER MATERIALS
\t\t\tCREATE A CIRCULAR WALL
\tOPTION 2
\t\tEXPLORE THE SURROUNDING AREA
\t\t\tEncounters Unlocked
\t\t\t1st encounter: GOBLINS with treasure chest
\t\t\t\t\tWARRIOR JOB UNLOCKED
\t\t\t2nd encounter: SAVE THE CARAVAN
\t\t\t\t\tMERCHANT UNLOCKED
\t\t\t3rd encounter: EXPLORE THE RUINS
\t\t\t\t\tHEALER JOB UNLOCKED
\t\t\t4th encounter: EXPLORE THE ABANDONED MINE
\t\t\t\t\tBLACKSMITH UNLOCKED
\t\t\t\t\tANVIL UNLOCKED
\tOPTION 3
\t\tGO TO THE NEXT REGION
\t\tRADIAKINS
\t\t\tKING OF ANIMALS - KING WHISKERS
\tAFTER SETTLEMENT CREATION
\t\tMAIN STORY CONTINUES - THE DARK JOURNEY
\t\t\tWILL MEET A BLOODIED MERCENARY`;

    const ch1Skim = await dm.action('session_plan_action', {
      subAction: 'skim_session_outline',
      rawNotes: chapter1Notes,
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(ch1Skim.status, 200, 'Chapter 1 skim must succeed');
    const ch1Session = ch1Skim.data.session;
    assert.ok(ch1Session.title.toLowerCase().includes('chapter 1'), `Expected Chapter 1 title, got "${ch1Session.title}"`);
    assert.ok(ch1Session.outline.length >= 3, `Expected >= 3 outline items, got ${ch1Session.outline.length}`);

    const exploreOutlineItem = ch1Session.outline.find(
      (it: any) => it.beatType === 'exploration' && /goblins/i.test(it.sourceNotes || ''),
    );
    assert.ok(exploreOutlineItem, 'Chapter 1 outline must include an exploration item with the 4 encounters in sourceNotes');

    // Player state must mask plannedSessions to []
    const playerMaskedState = await heroPlayer.get('/api/state');
    assert.strictEqual(
      (playerMaskedState.data.plannedSessions || []).length,
      0,
      'Player state must mask plannedSessions to []',
    );

    // 43.4 Multi-line Exploration manifest preserves bullet stops and unlock dmNotes
    const multiManifest = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      beatType: 'exploration',
      preset: 'exploration',
      floor: 1,
      prompt: exploreOutlineItem.sourceNotes,
      skipAi: true,
    });
    assert.strictEqual(multiManifest.status, 200, 'Multi-line exploration manifest must succeed');
    const manifestNodes: any[] = multiManifest.data.draft?.exploration?.nodes || [];
    const nodeTitlesJoined = manifestNodes.map((n) => String(n.title || '')).join(' | ').toLowerCase();
    assert.ok(nodeTitlesJoined.includes('goblins'), `Expected Goblins waypoint in "${nodeTitlesJoined}"`);
    assert.ok(nodeTitlesJoined.includes('caravan'), `Expected Caravan waypoint in "${nodeTitlesJoined}"`);
    assert.ok(nodeTitlesJoined.includes('ruins'), `Expected Ruins waypoint in "${nodeTitlesJoined}"`);
    assert.ok(nodeTitlesJoined.includes('abandoned mine'), `Expected Abandoned Mine waypoint in "${nodeTitlesJoined}"`);
    const mineNode = manifestNodes.find((n) => /abandoned mine/i.test(String(n.title || '')));
    assert.ok(
      /blacksmith/i.test(String(mineNode?.dmNote || '')) && /anvil/i.test(String(mineNode?.dmNote || '')),
      `Expected Blacksmith + Anvil unlock notes in mine node dmNote, got "${mineNode?.dmNote}"`,
    );

    // 43.5 add_beat with sessionId + outlineItemId links both; start_planned_session sets activePlannedSessionId
    const linkedBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: '1F • Explore Surrounding Area',
      beatType: 'exploration',
      floor: 1,
      narration: multiManifest.data.draft.narration,
      exploration: multiManifest.data.draft.exploration,
      sessionId: ch1Session.id,
      outlineItemId: exploreOutlineItem.id,
    });
    assert.strictEqual(linkedBeatRes.status, 200, 'add_beat with sessionId + outlineItemId must succeed');
    const linkedBeat = linkedBeatRes.data.beat;
    assert.strictEqual(linkedBeat.sessionId, ch1Session.id, 'Beat must persist sessionId');

    const startPlanRes = await dm.action('session_plan_action', {
      subAction: 'start_planned_session',
      sessionId: ch1Session.id,
    });
    assert.strictEqual(startPlanRes.status, 200, 'start_planned_session must succeed');
    const dmAfterStart = await dm.get('/api/state');
    assert.strictEqual(dmAfterStart.data.session.activePlannedSessionId, ch1Session.id);
    assert.strictEqual(dmAfterStart.data.session.status, 'active');
    const refreshedCh1 = dmAfterStart.data.plannedSessions.find((s: any) => s.id === ch1Session.id);
    const refreshedItem = refreshedCh1.outline.find((it: any) => it.id === exploreOutlineItem.id);
    assert.strictEqual(refreshedItem.generatedBeatId, linkedBeat.id, 'Outline item must link to generatedBeatId');

    // 43.6 Deleting a beat unlinks outlineItem.generatedBeatId; deleting active session clears activePlannedSessionId & unlinks beats
    const delLinkedBeatRes = await dm.action('story_action', {
      subAction: 'delete_beat',
      beatId: linkedBeat.id,
    });
    assert.strictEqual(delLinkedBeatRes.status, 200);
    const dmAfterBeatDel = await dm.get('/api/state');
    const unlinkedItem = dmAfterBeatDel.data.plannedSessions
      .find((s: any) => s.id === ch1Session.id)
      .outline.find((it: any) => it.id === exploreOutlineItem.id);
    assert.strictEqual(unlinkedItem.generatedBeatId, null, 'Deleting beat must clear outlineItem.generatedBeatId');

    // Add a second beat attached to ch1Session, then delete ch1Session and verify beat survives unlinked
    const survivorBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: '1F • Survivor Session Beat',
      beatType: 'narration',
      floor: 1,
      narration: 'Survives session deletion.',
      sessionId: ch1Session.id,
    });
    assert.strictEqual(survivorBeatRes.status, 200);
    const survivorBeatId = survivorBeatRes.data.beat.id;

    const delSessRes = await dm.action('session_plan_action', {
      subAction: 'delete_planned_session',
      sessionId: ch1Session.id,
    });
    assert.strictEqual(delSessRes.status, 200);
    const dmAfterSessDel = await dm.get('/api/state');
    assert.strictEqual(dmAfterSessDel.data.session.activePlannedSessionId, null, 'Deleting active session must clear activePlannedSessionId');
    const survivingBeat = dmAfterSessDel.data.storyBeats.find((b: any) => b.id === survivorBeatId);
    assert.ok(survivingBeat, 'Deleting a planned session must not delete its story beats');
    assert.strictEqual(survivingBeat.sessionId, null, 'Deleting a planned session must unlink beat.sessionId');

    // =========================================================================
    // SUITE 44: Settlement Build Beat (Gather/Build/Defend, Skirmish & Sync)
    // =========================================================================
    console.log('44. Testing Settlement Build Beat, Priority/Deity Votes, Quick Clash, Skirmish & Town Sync...');

    const subChapterNotes = `1st Sub Chapter
GATHER MATERIALS
Settlement Creation
CREATE A CIRCULAR WALL
CREATE A RESTING STATION
CREATE A RELIGION SPOT - DEITY OF CHOICE`;

    // 44.1 Session Generator skims Sub Chapter notes into settlement_build + crafts 3 projects
    const sbSkimRes = await dm.action('session_plan_action', {
      subAction: 'skim_session_outline',
      rawNotes: subChapterNotes,
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(sbSkimRes.status, 200, 'Settlement Build skim must succeed');
    const sbOutlineItem = (sbSkimRes.data.session?.outline || []).find(
      (it: any) => it.beatType === 'settlement_build',
    );
    assert.ok(sbOutlineItem, 'Skim must classify 1st Sub Chapter notes as settlement_build');

    const sbManifestRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      prompt: subChapterNotes,
      preset: 'settlement_build',
      beatType: 'settlement_build',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(sbManifestRes.status, 200, 'manifest_beat_draft for settlement_build must succeed');
    const sbDraft = sbManifestRes.data.draft;
    assert.strictEqual(sbDraft.beatType, 'settlement_build');
    assert.ok(sbDraft.settlementBuild, 'Draft must include settlementBuild state');
    assert.strictEqual(sbDraft.settlementBuild.projects.length, 3, 'Must extract Wall, Resting Station, Religion Spot');
    const shrineProjDraft = sbDraft.settlementBuild.projects.find((p: any) => p.buildingType === 'shrine');
    assert.ok(shrineProjDraft?.requiresDeityChoice, 'Religion Spot must require Deity of Choice');

    // Create & present the Settlement Build beat
    const addSbRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: sbDraft.title,
      beatType: 'settlement_build',
      floor: 1,
      narration: sbDraft.narration,
      presentNow: true,
      settlementBuild: sbDraft.settlementBuild,
    });
    assert.strictEqual(addSbRes.status, 200);
    const sbBeatId = addSbRes.data.beat.id;
    const sbState0 = addSbRes.data.beat.settlementBuild;
    const wallProj = sbState0.projects.find((p: any) => p.buildingType === 'wall');
    const innProj = sbState0.projects.find((p: any) => p.buildingType === 'inn');
    const shrineProj = sbState0.projects.find((p: any) => p.buildingType === 'shrine');
    assert.ok(wallProj && innProj && shrineProj, 'All 3 Phase 1 projects must exist on beat');

    // 44.2 Non-DM 403 guard on DM-only settlement_build_action sub-actions
    const dmBefore44 = await dm.get('/api/state');
    const heroChar = dmBefore44.data.characters?.[heroCharId] as any;
    assert.ok(heroChar, 'Must have heroCharId character for Suite 44');
    await dm.action('update_character', {
      characterId: heroChar.id,
      updates: { currency: { gold: Number(heroChar.currency?.gold || 0), manaStones: 2 } },
      currency: { gold: Number(heroChar.currency?.gold || 0), manaStones: 2 },
    });
    const chosenDeity = (dmBefore44.data.deities || [])[0];
    assert.ok(chosenDeity, 'Must have at least one Deity in state');

    const playerBlockedResolve = await heroPlayer.action('settlement_build_action', {
      subAction: 'resolve_round',
      beatId: sbBeatId,
    });
    assert.strictEqual(playerBlockedResolve.status, 403, 'Player must get 403 on resolve_round');
    const playerBlockedComplete = await heroPlayer.action('settlement_build_action', {
      subAction: 'complete_build',
      beatId: sbBeatId,
    });
    assert.strictEqual(playerBlockedComplete.status, 403, 'Player must get 403 on complete_build');

    // 44.3 Player votes priority + Deity of Choice, and tests no-dead-turn Build when materials === 0
    const votePriorityRes = await heroPlayer.action('settlement_build_action', {
      subAction: 'vote_priority',
      beatId: sbBeatId,
      projectId: innProj.id,
      characterId: heroChar.id,
    });
    assert.strictEqual(votePriorityRes.status, 200);
    assert.strictEqual(votePriorityRes.data.settlementBuild.activePriorityProjectId, innProj.id);

    const voteDeityRes = await heroPlayer.action('settlement_build_action', {
      subAction: 'vote_deity',
      beatId: sbBeatId,
      deityId: chosenDeity.id,
      characterId: heroChar.id,
    });
    assert.strictEqual(voteDeityRes.status, 200);
    const updatedShrineProj = voteDeityRes.data.settlementBuild.projects.find((p: any) => p.id === shrineProj.id);
    assert.strictEqual(updatedShrineProj.chosenDeityId, chosenDeity.id);

    // Build with 0 materials -> no dead turn, scavenges +1 Material
    await heroPlayer.action('settlement_build_action', {
      subAction: 'submit_action',
      beatId: sbBeatId,
      role: 'build',
      characterId: heroChar.id,
    });
    const round1Res = await dm.action('settlement_build_action', {
      subAction: 'resolve_round',
      beatId: sbBeatId,
      _testRolls: [12],
      _testAmbushRoll: 99,
    });
    assert.strictEqual(round1Res.status, 200);
    assert.strictEqual(round1Res.data.settlementBuild.materials, 1, 'Build at 0 mats must scavenge +1 Material');
    assert.ok(round1Res.data.settlementBuild.participants[heroChar.id].xpEarned >= 15, 'Participation XP must be awarded');

    // 44.4 Gather triggers ambush (forced) & quick clash clamps HP >= 1
    await heroPlayer.action('settlement_build_action', {
      subAction: 'submit_action',
      beatId: sbBeatId,
      role: 'gather',
      characterId: heroChar.id,
    });
    const round2Res = await dm.action('settlement_build_action', {
      subAction: 'resolve_round',
      beatId: sbBeatId,
      _testRolls: [15],
      _testAmbushRoll: 1,
      _testDamageRoll: 4,
    });
    assert.strictEqual(round2Res.status, 200);
    assert.strictEqual(round2Res.data.roundResult.ambushTriggered, true, 'Ambush must trigger when _testAmbushRoll=1');
    assert.ok(round2Res.data.settlementBuild.pendingSkirmishAlert, 'Pending skirmish alert must be set on ambush');
    const dmAfterR2 = await dm.get('/api/state');
    assert.ok(dmAfterR2.data.characters[heroChar.id].hp >= 1, 'Quick clash must clamp HP >= 1');

    // 44.5 Launch Tactical Skirmish & resolve it -> initializes combat, returns to settlement_build beat with +2 Mats, XP and cleared threat
    const preSkirmishMats = Number(dmAfterR2.data.storyBeats.find((b: any) => b.id === sbBeatId).settlementBuild.materials || 0);
    const skirmishRes = await dm.action('settlement_build_action', {
      subAction: 'launch_skirmish',
      beatId: sbBeatId,
      count: 1,
    });
    assert.strictEqual(skirmishRes.status, 200);
    const skirmishBeatId = skirmishRes.data.combatBeat.id;
    assert.strictEqual(skirmishRes.data.combatBeat.returnToBeatId, sbBeatId);

    const dmMidSkirmish = await dm.get('/api/state');
    assert.strictEqual(dmMidSkirmish.data.combat.active, true, 'launch_skirmish must activate combat state');
    assert.strictEqual(dmMidSkirmish.data.combat.activeBeatId, skirmishBeatId, 'launch_skirmish must bind combat.activeBeatId');
    assert.ok(dmMidSkirmish.data.monsters.length > 0, 'launch_skirmish must spawn monsters into state.monsters');

    const resolveSkirmishRes = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: skirmishBeatId,
      status: 'resolved',
    });
    assert.strictEqual(resolveSkirmishRes.status, 200);

    const returnSbRes = await heroPlayer.action('settlement_build_action', {
      subAction: 'return_to_settlement_build',
      beatId: sbBeatId,
    });
    assert.strictEqual(returnSbRes.status, 200, 'Player must be able to return to settlement_build after skirmish resolves');

    const dmAfterSkirmish = await dm.get('/api/state');
    const parentSbAfterSkirmish = dmAfterSkirmish.data.storyBeats.find((b: any) => b.id === sbBeatId);
    assert.strictEqual(parentSbAfterSkirmish.presented, true, 'Resolving skirmish must re-present settlement_build beat');
    assert.strictEqual(parentSbAfterSkirmish.settlementBuild.threatLevel, 0, 'Resolving skirmish must reset threat to 0');
    assert.strictEqual(parentSbAfterSkirmish.settlementBuild.materials, preSkirmishMats + 2, 'Resolving skirmish must grant +2 Materials');
    assert.ok(
      parentSbAfterSkirmish.settlementBuild.participants[heroChar.id]?.skirmishCount >= 1,
      'Resolving skirmish must record skirmishCount',
    );

    // 44.6 Mark all 3 projects complete and run complete_build -> syncs real Settlement with Wall, Inn, Shrine + Deity
    for (const p of parentSbAfterSkirmish.settlementBuild.projects) {
      await dm.action('settlement_build_action', {
        subAction: 'dm_adjust_state',
        beatId: sbBeatId,
        projectId: p.id,
        projectProgress: p.requiredWork,
      });
    }
    const completeBuildRes = await dm.action('settlement_build_action', {
      subAction: 'complete_build',
      beatId: sbBeatId,
    });
    assert.strictEqual(completeBuildRes.status, 200);
    const syncedSett = completeBuildRes.data.settlement;
    assert.ok(syncedSett, 'complete_build must return synced Settlement');
    assert.ok(syncedSett.buildings.some((b: any) => b.type === 'wall' && b.level >= 1), 'Synced settlement must have Circular Wall');
    assert.ok(syncedSett.buildings.some((b: any) => b.type === 'inn' && b.level >= 1), 'Synced settlement must have Resting Station (inn)');
    assert.ok(syncedSett.buildings.some((b: any) => b.type === 'shrine' && b.level >= 1), 'Synced settlement must have Religion Spot (shrine)');
    assert.strictEqual(syncedSett.shrineUnlocked, true, 'Synced settlement must have shrineUnlocked=true');
    assert.strictEqual(syncedSett.dedicatedDeityId, chosenDeity.id, 'Synced settlement must store dedicatedDeityId');

    // Camp-tier rest_at_inn (without Innkeeper) and pray_at_shrine (without Oracle) must work immediately
    const campRestRes = await heroPlayer.action('settlement_action', {
      subAction: 'rest_at_inn',
      settlementId: syncedSett.id,
      characterId: heroChar.id,
    });
    assert.strictEqual(campRestRes.status, 200, 'Camp-tier rest_at_inn must work without an Innkeeper');

    const campPrayRes = await heroPlayer.action('settlement_action', {
      subAction: 'pray_at_shrine',
      settlementId: syncedSett.id,
      characterId: heroChar.id,
    });
    assert.strictEqual(campPrayRes.status, 200, `Camp-tier pray_at_shrine must work without an Oracle: ${JSON.stringify(campPrayRes.data)}`);

    // =========================================================================
    // SUITE 45: Exploration Hub Beat, Job Awakening, Merchant Shop & Chapter Gate
    // =========================================================================
    console.log('Running Suite 45: Exploration Hub, Job Awakening & Merchant Shop...');

    // 45.1 Skim user's Chapter 1 Part 2 notes -> detects exploration_hub
    const hubNotes = [
      'Explore the surrounding area',
      '1st exploration: 4 GOBLINS and 1 GOBLIN ARCHER GUARDING A TREASURE CHEST',
      'WARRIOR JOB UNLOCKED',
      '2nd exploration: SAVE THE CARAVAN',
      'MERCHANT UNLOCKED',
      '3rd exploration: EXPLORE THE RUINS',
      'HEALER JOB UNLOCKED',
      '4th exploration: EXPLORE THE ABANDONED MINE',
      'BLACKSMITH UNLOCKED',
      'ANVIL UNLOCKED',
    ].join('\n');

    const hubSkimRes = await dm.action('session_plan_action', {
      subAction: 'skim_session_outline',
      title: 'Chapter 1 - Surroundings',
      floor: 1,
      rawNotes: hubNotes,
      skipAi: true,
    });
    assert.strictEqual(hubSkimRes.status, 200);
    const hubOutline = hubSkimRes.data.session.outline.find((o: any) => o.beatType === 'exploration_hub');
    assert.ok(hubOutline, 'Skimming 4-option notes with UNLOCKED rewards must classify as exploration_hub');

    const hubManifestRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      prompt: hubNotes,
      beatType: 'exploration_hub',
      floor: 1,
      skipAi: true,
    });
    assert.strictEqual(hubManifestRes.status, 200);
    assert.strictEqual(hubManifestRes.data.draft.beatType, 'exploration_hub');
    assert.strictEqual(hubManifestRes.data.draft.explorationHub.zones.length, 4, 'Must craft all 4 exploration zones');

    const addHubRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: '1F • Explore the Surrounding Area',
      beatType: 'exploration_hub',
      floor: 1,
      narration: 'Choose which surrounding area to explore next.',
      presentNow: true,
      explorationHub: hubManifestRes.data.draft.explorationHub,
    });
    assert.strictEqual(addHubRes.status, 200);
    const hubBeatId = addHubRes.data.beat.id;
    const zones = addHubRes.data.beat.explorationHub.zones;
    assert.strictEqual(zones[0].encounters.length, 5, 'Zone 1 must have 4 Goblins + 1 Goblin Archer');
    assert.ok(zones[0].rewards.some((r: any) => r.kind === 'job' && r.jobId === 'warrior'));
    assert.ok(zones[1].rewards.some((r: any) => r.kind === 'npc' && r.role === 'merchant'));
    assert.ok(zones[2].rewards.some((r: any) => r.kind === 'job' && r.jobId === 'healer'));
    assert.ok(zones[3].rewards.some((r: any) => r.kind === 'npc' && r.role === 'blacksmith'));
    assert.ok(zones[3].rewards.some((r: any) => r.kind === 'building' && r.buildingType === 'forge'));

    // 45.2 Player votes on Zone 1; DM-only actions return 403 for players
    const voteZoneRes = await heroPlayer.action('exploration_hub_action', {
      action: 'vote_zone',
      beatId: hubBeatId,
      zoneId: zones[0].id,
      characterId: heroChar.id,
    });
    assert.strictEqual(voteZoneRes.status, 200);
    assert.strictEqual(voteZoneRes.data.explorationHub.votes[heroChar.id], zones[0].id);

    const playerLaunchBlocked = await heroPlayer.action('exploration_hub_action', {
      action: 'launch_zone',
      beatId: hubBeatId,
      zoneId: zones[0].id,
    });
    assert.strictEqual(playerLaunchBlocked.status, 403, 'Player must not be allowed to launch_zone');

    // Complete Hub must fail before all 4 zones are cleared (without force)
    const earlyCompleteRes = await dm.action('exploration_hub_action', {
      action: 'complete_hub',
      beatId: hubBeatId,
    });
    assert.strictEqual(earlyCompleteRes.status, 400, 'complete_hub must reject when zones remain');

    // 45.3 DM launches Zone 1 (Goblins + Chest) -> resolve linked beat -> Zone 1 cleared, Warrior Job unlocked
    const launchZ1Res = await dm.action('exploration_hub_action', {
      action: 'launch_zone',
      beatId: hubBeatId,
      zoneId: zones[0].id,
    });
    assert.strictEqual(launchZ1Res.status, 200);
    const z1BeatId = launchZ1Res.data.linkedBeat.id;
    assert.strictEqual(launchZ1Res.data.linkedBeat.returnToBeatId, hubBeatId);
    const afterLaunchZ1State = await dm.get('/api/state');
    const z1MonsterTokens = (launchZ1Res.data.linkedBeat.arena?.tokens || []).filter((t: any) => t.type === 'monster');
    assert.ok(z1MonsterTokens.length >= 1, 'Zone 1 combat beat must spawn monster tokens');
    for (const tok of z1MonsterTokens) {
      const liveMon = (afterLaunchZ1State.data.monsters || []).find((m: any) => m.id === tok.id);
      assert.ok(liveMon, `Spawned token ${tok.name} must exist in state.monsters`);
      assert.strictEqual(liveMon.maxHp, tok.maxHp, 'Spawned monster maxHp must match arena token maxHp');
      assert.notStrictEqual(liveMon.maxHp, 30, 'Floor 1 Goblin must use scaled encounter HP instead of default 30');
    }

    const resolveZ1Res = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: z1BeatId,
      status: 'resolved',
    });
    assert.strictEqual(resolveZ1Res.status, 200);

    const afterZ1State = await heroPlayer.get('/api/state');
    assert.ok(
      afterZ1State.data.unlockedJobs.some((j: any) => j.id === 'warrior'),
      'Clearing Zone 1 must unlock Warrior Job in filtered player state',
    );
    const hubAfterZ1 = afterZ1State.data.storyBeats.find((b: any) => b.id === hubBeatId);
    assert.strictEqual(hubAfterZ1.explorationHub.zones[0].status, 'cleared');
    assert.strictEqual(hubAfterZ1.status, 'active', 'Resolving linked zone beat must return focus to Hub');

    // 45.4 Player awakens Warrior Job, then clears Zone 3 (Ruins) -> switches to Healer cleanly without stat stacking
    const preAwakenStr = Number(afterZ1State.data.characters[heroChar.id].stats.STR || 10);
    const preAwakenInt = Number(afterZ1State.data.characters[heroChar.id].stats.INT || 10);

    const awakenWarriorRes = await heroPlayer.action('awaken_job', {
      jobId: 'warrior',
      characterId: heroChar.id,
    });
    assert.strictEqual(awakenWarriorRes.status, 200);
    assert.strictEqual(awakenWarriorRes.data.character.className, 'Warrior');
    assert.strictEqual(awakenWarriorRes.data.character.stats.STR, preAwakenStr + 1);
    assert.ok(awakenWarriorRes.data.character.skills.some((s: any) => s.id === 'job-warrior-cleave'));

    // Clear Zone 3 (Explore the Ruins -> Healer Job) via launch_zone + prompt answer + resolve + return_to_hub
    const launchZ3Res = await dm.action('exploration_hub_action', {
      action: 'launch_zone',
      beatId: hubBeatId,
      zoneId: zones[2].id,
    });
    assert.strictEqual(launchZ3Res.status, 200);
    const z3Beat = launchZ3Res.data.linkedBeat;
    assert.strictEqual(z3Beat.prompts[0].target, 'all', 'Hub scene prompt must target all players');
    const ansZ3Res = await heroPlayer.action('story_action', {
      subAction: 'answer_beat_prompt',
      beatId: z3Beat.id,
      promptId: z3Beat.prompts[0].id,
      answer: z3Beat.prompts[0].options[0],
      characterId: heroChar.id,
    });
    assert.strictEqual(ansZ3Res.status, 200, 'Player must be able to answer Hub scene prompt without 403');
    const resolveZ3Res = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: z3Beat.id,
      status: 'resolved',
    });
    assert.strictEqual(resolveZ3Res.status, 200);
    const returnHubRes = await heroPlayer.action('exploration_hub_action', {
      action: 'return_to_hub',
      beatId: hubBeatId,
      childBeatId: z3Beat.id,
    });
    assert.strictEqual(returnHubRes.status, 200, 'Player must be able to return_to_hub after linked beat resolves');

    // v1.5 Committed Path: switching jobs without a DM Job Change offer is blocked (403)
    const blockedSwitchRes = await heroPlayer.action('awaken_job', {
      jobId: 'healer',
      characterId: heroChar.id,
    });
    assert.strictEqual(blockedSwitchRes.status, 403, 'Hot-swapping active Job without DM offer must return 403');
    const offerSwitchRes = await dm.action('job_action', {
      subAction: 'offer_job_change',
      characterId: heroChar.id,
      targetJobId: 'healer',
    });
    assert.strictEqual(offerSwitchRes.status, 200);

    const awakenHealerRes = await heroPlayer.action('awaken_job', {
      jobId: 'healer',
      characterId: heroChar.id,
    });
    assert.strictEqual(awakenHealerRes.status, 200);
    assert.strictEqual(awakenHealerRes.data.character.className, 'Healer');
    assert.strictEqual(awakenHealerRes.data.character.stats.STR, preAwakenStr, 'Switching jobs must revert Warrior STR bonus');
    assert.strictEqual(awakenHealerRes.data.character.stats.INT, preAwakenInt + 1, 'Switching to Healer must apply +1 INT');
    assert.ok(!awakenHealerRes.data.character.skills.some((s: any) => s.id === 'job-warrior-cleave'));
    assert.ok(awakenHealerRes.data.character.spells.some((sp: any) => sp.id === 'job-healer-mend'));

    // Verify job-granted starter spell (job-healer-mend) does NOT consume Arcane Grimoire starter Utility slot
    const craftUtilSpellRes = await heroPlayer.action('spell_action', {
      subAction: 'learn_custom',
      characterId: heroChar.id,
      spell: {
        name: 'Campfire Barrier',
        element: 'Light',
        mpCost: 5,
        damageDice: '0',
        damageType: 'Utility',
        spellCategory: 'utility',
        rangeSpaces: 4,
      },
    });
    assert.strictEqual(
      craftUtilSpellRes.status,
      200,
      `Job-granted starter spell must not consume Grimoire UTIL slot (got ${craftUtilSpellRes.status}: ${JSON.stringify(craftUtilSpellRes.data)})`,
    );

    // 45.5 Clear Zone 2 (Save the Caravan -> Merchant) -> Merchant Shop Buy & Sell
    const clearZ2Res = await dm.action('exploration_hub_action', {
      action: 'dm_set_zone_status',
      beatId: hubBeatId,
      zoneId: zones[1].id,
      status: 'cleared',
    });
    assert.strictEqual(clearZ2Res.status, 200);

    const afterZ2State = await dm.get('/api/state');
    const merchantSett = afterZ2State.data.settlements.find((s: any) =>
      (s.residents || []).some((r: any) => r.role === 'merchant'),
    );
    assert.ok(merchantSett, 'Clearing Caravan zone must recruit a Merchant into a Settlement');
    assert.strictEqual(
      merchantSett.id,
      syncedSett.id,
      'Part 2 Merchant must sync into the exact same Floor 1 Settlement from Part 1',
    );

    await dm.action('update_character', {
      characterId: heroChar.id,
      updates: { currency: { gold: 100, manaStones: 2 } },
    });
    // Seed a legacy-category ('potion') Healing Potion to confirm buy_from_merchant stacks cleanly
    const seedLegacyPotRes = await dm.action('inventory_action', {
      subAction: 'add',
      characterId: heroChar.id,
      item: {
        name: 'Healing Potion',
        category: 'potion',
        qty: 1,
        healHp: 12,
        notes: 'Starter potion',
      },
    });
    assert.strictEqual(seedLegacyPotRes.status, 200);

    const buyRes = await heroPlayer.action('settlement_action', {
      subAction: 'buy_from_merchant',
      settlementId: merchantSett.id,
      characterId: heroChar.id,
      itemId: 'shop-healing-potion',
    });
    assert.strictEqual(buyRes.status, 200, `buy_from_merchant must succeed: ${JSON.stringify(buyRes.data)}`);
    assert.strictEqual(buyRes.data.character.currency.gold, 85);
    const healingPotionRows = buyRes.data.character.inventory.filter((it: any) => it.name === 'Healing Potion');
    assert.strictEqual(healingPotionRows.length, 1, 'Healing Potion must stack with existing potion instead of duplicating');
    assert.strictEqual(healingPotionRows[0].qty, 2, 'Stacked Healing Potion qty must increment to 2');
    const boughtPotion = healingPotionRows[0];

    const sellRes = await heroPlayer.action('settlement_action', {
      subAction: 'sell_to_merchant',
      settlementId: merchantSett.id,
      characterId: heroChar.id,
      itemId: boughtPotion.id,
    });
    assert.strictEqual(sellRes.status, 200);
    assert.strictEqual(sellRes.data.character.currency.gold, 92, 'Selling 15g potion at 50% grants 7g (85 + 7 = 92)');

    // 45.6 Clear Zone 4 (Abandoned Mine -> Blacksmith + Forge/Anvil) & Complete Hub
    const clearZ4Res = await dm.action('exploration_hub_action', {
      action: 'dm_set_zone_status',
      beatId: hubBeatId,
      zoneId: zones[3].id,
      status: 'cleared',
    });
    assert.strictEqual(clearZ4Res.status, 200);

    const completeHubRes = await dm.action('exploration_hub_action', {
      action: 'complete_hub',
      beatId: hubBeatId,
    });
    assert.strictEqual(completeHubRes.status, 200);
    assert.strictEqual(completeHubRes.data.explorationHub.chapterUnlocked, true);
    assert.strictEqual(completeHubRes.data.beat.status, 'resolved');

    const finalHubState = await dm.get('/api/state');
    const finalSett = finalHubState.data.settlements.find((s: any) => s.id === merchantSett.id);
    assert.ok(finalSett.residents.some((r: any) => r.role === 'merchant'), 'Settlement must have Merchant resident');
    assert.ok(finalSett.residents.some((r: any) => r.role === 'blacksmith'), 'Settlement must have Blacksmith resident');
    assert.ok(finalSett.buildings.some((b: any) => b.type === 'forge' && b.level >= 1), 'Settlement must have Lv1 Forge/Anvil');

    // =========================================================================
    // TEST 46: Region Arc (Radiakins / King Whiskers / Boardarius), Beat Completion
    //          Unlocks (Mage + Allied Builder Pact), Discounts & Founding Spawn City
    // =========================================================================
    console.log('Running Test 46: Region Arc, Beat Unlocks, Builder Pacts & Founding Spawn City...');

    const subChapter3Notes = `3rd Sub Chapter
GO TO THE NEXT REGION: “RADIAKINS”, REGION OF ANIMALS
KING OF ANIMALS - KING WHISKERS - BEAVER RACE
CAN HELP WITH THE CONSTRUCTION OF SETTLEMENT

HELP DEFEAT THE PIG KING - BOARDARIUS
MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU`;

    // 46.1 Manifest 3rd Sub Chapter outline -> Region Arrival (narration) + Boss Defeat (combat)
    const sc3Res = await dm.action('session_plan_action', {
      subAction: 'skim_session_outline',
      floor: 2,
      rawNotes: subChapter3Notes,
      skipAi: true,
    });
    assert.strictEqual(sc3Res.status, 200, `skim_session_outline failed: ${JSON.stringify(sc3Res.data)}`);
    const sc3Session = sc3Res.data.session;
    assert.ok(sc3Session && /3rd Sub Chapter/i.test(sc3Session.title), `Expected 3rd Sub Chapter title, got ${sc3Session?.title}`);
    assert.strictEqual(sc3Session.outline.length, 2, `Expected 2 beats, got ${sc3Session.outline.length}`);
    assert.strictEqual(sc3Session.outline[0].beatType, 'narration', 'Beat 1 (Region Arrival) should be narration');
    assert.strictEqual(sc3Session.outline[1].beatType, 'combat', 'Beat 2 (Boardarius Boss) should be combat');

    // 46.2 Create Region Arrival beat -> auto-links Radiakins Biome City; second creation reuses same city (no duplicates)
    const arrivalAddRes1 = await dm.action('story_action', {
      subAction: 'add_beat',
      title: sc3Session.outline[0].title,
      beatType: 'narration',
      floor: 2,
      narration: sc3Session.outline[0].sourceNotes,
      sessionId: sc3Session.id,
      outlineItemId: sc3Session.outline[0].id,
      presentNow: true,
    });
    assert.strictEqual(arrivalAddRes1.status, 200);
    const arrivalBeat1 = arrivalAddRes1.data.beat;
    assert.ok(arrivalBeat1.linkedSettlementId, 'Region Arrival beat must auto-link Radiakins city');

    const afterArrival1State = await dm.get('/api/state');
    const radiakinsCity = afterArrival1State.data.settlements.find((s: any) => s.id === arrivalBeat1.linkedSettlementId);
    assert.ok(radiakinsCity, 'Radiakins city must exist in settlements');
    assert.strictEqual(radiakinsCity.kind, 'city');
    assert.match(radiakinsCity.name, /Radiakins/i);
    assert.ok(
      (radiakinsCity.royalties || []).some((r: any) => /Whiskers/i.test(`${r.title} ${r.name}`)),
      'Radiakins must feature King Whiskers royalty',
    );
    const cityCountBeforeDup = afterArrival1State.data.settlements.filter((s: any) => s.kind === 'city').length;

    const arrivalAddRes2 = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Return to Radiakins',
      beatType: 'narration',
      floor: 2,
      narration: sc3Session.outline[0].sourceNotes,
      presentNow: false,
    });
    assert.strictEqual(arrivalAddRes2.status, 200);
    assert.strictEqual(
      arrivalAddRes2.data.beat.linkedSettlementId,
      radiakinsCity.id,
      'Re-creating a Radiakins arrival beat must reuse existing Radiakins city ID',
    );
    const afterArrival2State = await dm.get('/api/state');
    assert.strictEqual(
      afterArrival2State.data.settlements.filter((s: any) => s.kind === 'city').length,
      cityCountBeforeDup,
      'No duplicate Radiakins city may be created',
    );

    // 46.2b Gemini-rewritten narration with outlineItemId still auto-links Radiakins, and
    //       unrelated skirmish combat beats in the same session do NOT inherit Builder Pacts or fake non-job unlocks
    const polishedArrivalRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Timberdam Welcome',
      beatType: 'narration',
      floor: 2,
      narration: 'The Adventurers step into a bustling riverside kingdom of forest builders.',
      sessionId: sc3Session.id,
      outlineItemId: sc3Session.outline[0].id,
      presentNow: false,
    });
    assert.strictEqual(polishedArrivalRes.status, 200);
    assert.strictEqual(
      polishedArrivalRes.data.beat.linkedSettlementId,
      radiakinsCity.id,
      'Polished narration with outlineItemId must still auto-link Radiakins via outline sourceNotes',
    );

    const skirmishBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Forest Wolf Ambush',
      beatType: 'combat',
      floor: 2,
      narration: 'MERCHANT UNLOCKED\nANVIL UNLOCKED\nTwo dire wolves attack on the trail.',
      sessionId: sc3Session.id,
      presentNow: false,
    });
    assert.strictEqual(skirmishBeatRes.status, 200);
    assert.strictEqual(
      (skirmishBeatRes.data.beat.completionUnlocks || []).length,
      0,
      'Unrelated skirmish beat must NOT inherit session Builder Pact or synthesize fake Jobs from MERCHANT/ANVIL UNLOCKED',
    );

    // 46.3 Manifest & Create Floor 2 Boss Beat (Pig King Boardarius) -> Boss encounter + Mage + Beaver Builders unlock
    const bossDraftRes = await dm.action('story_action', {
      subAction: 'manifest_beat_draft',
      prompt: sc3Session.outline[1].sourceNotes,
      sessionId: sc3Session.id,
      beatType: 'combat',
      floor: 2,
      skipAi: true,
    });
    assert.strictEqual(bossDraftRes.status, 200);
    const bossDraft = bossDraftRes.data.draft;
    assert.ok(
      bossDraft.encounters.some((e: any) => /Pig King Boardarius/i.test(e.name)),
      `Expected Pig King Boardarius boss encounter, got ${JSON.stringify(bossDraft.encounters)}`,
    );
    assert.ok(
      (bossDraft.completionUnlocks || []).some((u: any) => u.kind === 'job' && u.jobId === 'mage'),
      'Boss draft must include Mage job unlock',
    );
    assert.ok(
      (bossDraft.completionUnlocks || []).some((u: any) => u.kind === 'builder_pact'),
      'Boss draft must include Allied Builder Pact unlock',
    );

    const bossBeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: bossDraft.title,
      beatType: 'combat',
      floor: 2,
      narration: bossDraft.narration,
      encounters: bossDraft.encounters,
      completionUnlocks: bossDraft.completionUnlocks,
      sessionId: sc3Session.id,
      outlineItemId: sc3Session.outline[1].id,
      presentNow: true,
    });
    assert.strictEqual(bossBeatRes.status, 200);
    const bossBeatId = bossBeatRes.data.beat.id;

    // 46.4 Resolve Floor 2 Boss Beat -> Queues deferred Royal Turn-In on King Whiskers in Radiakins (NOT immediate Mage unlock)
    const resolveBoss1 = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: bossBeatId,
      status: 'resolved',
    });
    assert.strictEqual(resolveBoss1.status, 200);
    assert.strictEqual(resolveBoss1.data.beat.completionUnlocksGranted, true);

    // Re-resolving must NOT duplicate pendingTurnIns
    const resolveBoss2 = await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: bossBeatId,
      status: 'resolved',
    });
    assert.strictEqual(resolveBoss2.status, 200);

    const afterBossState = await dm.get('/api/state');
    assert.strictEqual(
      (afterBossState.data.unlockedJobs || []).filter((j: any) => j.id === 'mage').length,
      0,
      'Defeating Boardarius must NOT immediately unlock Mage before returning to King Whiskers',
    );
    const floor1PreClaim = afterBossState.data.settlements.find((s: any) => s.id === 'settlement-primary');
    assert.strictEqual(
      (floor1PreClaim?.builderPacts || []).length,
      0,
      'Beaver Builder Pact must wait until King Whiskers turn-in is claimed',
    );

    const radCityAfterBoss = afterBossState.data.settlements.find(
      (s: any) => s.kind === 'city' && /radiakins/i.test(s.name),
    );
    assert.ok(radCityAfterBoss, 'Radiakins city must exist');
    const kingAfterBoss = (radCityAfterBoss.royalties || []).find((r: any) => /whiskers/i.test(r.name));
    assert.ok(kingAfterBoss, 'King Whiskers must exist in Radiakins');
    assert.strictEqual(
      (kingAfterBoss.pendingTurnIns || []).filter((t: any) => t.sourceBeatId === bossBeatId).length,
      1,
      'Boardarius completion must queue exactly 1 unclaimed Royal Turn-In on King Whiskers',
    );
    const turnInEntry = kingAfterBoss.pendingTurnIns.find((t: any) => t.sourceBeatId === bossBeatId);
    assert.strictEqual(turnInEntry.claimed, false);

    // Speaking with King Whiskers & claiming royal turn-in unlocks Mage + Beaver Builder Pact idempotently
    const claimRes1 = await heroPlayer.action('settlement_action', {
      subAction: 'claim_royalty_turn_in',
      settlementId: radCityAfterBoss.id,
      royaltyId: kingAfterBoss.id,
      turnInId: turnInEntry.id,
    });
    assert.strictEqual(claimRes1.status, 200, `Expected 200 claiming royal turn-in, got ${claimRes1.status}: ${claimRes1.text}`);
    assert.strictEqual(claimRes1.data.alreadyClaimed, false);

    // Review Focus #2: Second claim must be strictly idempotent
    const claimRes2 = await heroPlayer.action('settlement_action', {
      subAction: 'claim_royalty_turn_in',
      settlementId: radCityAfterBoss.id,
      royaltyId: kingAfterBoss.id,
      turnInId: turnInEntry.id,
    });
    assert.strictEqual(claimRes2.status, 200);
    assert.strictEqual(claimRes2.data.alreadyClaimed, true, 'Repeat claim_royalty_turn_in must be idempotent');

    const afterClaimState = await dm.get('/api/state');
    const unlockedMages = (afterClaimState.data.unlockedJobs || []).filter((j: any) => j.id === 'mage');
    assert.strictEqual(unlockedMages.length, 1, 'Mage job must be unlocked exactly once via King Whiskers');
    assert.match(unlockedMages[0].description, /Spirits of Nature/i, 'Mage job must include Spirits of Nature flavor');

    const radCityAfterClaim = afterClaimState.data.settlements.find((s: any) => s.id === radCityAfterBoss.id);
    const kingAfterClaim = radCityAfterClaim.royalties.find((r: any) => r.id === kingAfterBoss.id);
    assert.strictEqual(kingAfterClaim.disposition, 'allied', 'King Whiskers must become allied after blessing');
    assert.strictEqual(kingAfterClaim.pendingTurnIns[0].claimed, true);

    const floor1Home = afterClaimState.data.settlements.find((s: any) => s.id === 'settlement-primary');
    assert.ok(floor1Home, 'Floor 1 Home Settlement must exist');
    assert.strictEqual(
      (floor1Home.builderPacts || []).length,
      1,
      'King Whiskers blessing must attach Beaver Builder Pact to Floor 1 Home Settlement exactly once',
    );
    assert.strictEqual(floor1Home.builderPacts[0].goldDiscountPct, 30);
    assert.strictEqual(floor1Home.builderPacts[0].beatReduction, 1);
    const beaverResidents = (floor1Home.residents || []).filter((r: any) => /Beaver|Timberpaw/i.test(r.name));
    assert.strictEqual(beaverResidents.length, 1, 'Beaver Builder resident must be added exactly once');

    // 46.5 Builder Pact Construction Discount (-30% Gold, -1 Beat) + Stacked Pact 50% Cap & Min 1 Beat
    await dm.action('update_character', {
      characterId: heroChar.id,
      updates: { currency: { gold: 1000, manaStones: 20 } },
    });

    // Alchemy Lab Lv 1: base 50G, 1 beat -> 35G, 1 beat (min 1)
    const fundAlchLv1 = await heroPlayer.action('settlement_action', {
      subAction: 'start_or_fund_building',
      settlementId: floor1Home.id,
      buildingType: 'alchemy_lab',
      gold: 35,
      manaStones: 1,
    });
    assert.strictEqual(fundAlchLv1.status, 200);
    assert.strictEqual(fundAlchLv1.data.building.requiredGold, 35, '30% discount on 50G -> 35G');
    assert.strictEqual(fundAlchLv1.data.building.beatsRequired, 1, 'beatsRequired must stay >= 1');
    assert.strictEqual(fundAlchLv1.data.building.status, 'under_construction');

    // Finish Lv 1 and start Lv 2 upgrade: base 140G, 2 beats -> 98G, 1 beat
    await dm.action('settlement_action', {
      subAction: 'dm_advance_building',
      settlementId: floor1Home.id,
      buildingType: 'alchemy_lab',
      completeNow: true,
    });
    const fundAlchLv2 = await heroPlayer.action('settlement_action', {
      subAction: 'start_or_fund_building',
      settlementId: floor1Home.id,
      buildingType: 'alchemy_lab',
      gold: 98,
      manaStones: 3,
    });
    assert.strictEqual(fundAlchLv2.status, 200);
    assert.strictEqual(fundAlchLv2.data.building.requiredGold, 98, '30% discount on 140G -> 98G');
    assert.strictEqual(fundAlchLv2.data.building.beatsRequired, 1, '-1 beat reduction on 2 beats -> 1 beat');

    // Add a second 30% Builder Pact via another beat to verify 50% cap & >= 1 beat floor
    const pact2BeatRes = await dm.action('story_action', {
      subAction: 'add_beat',
      title: 'Otter Engineering Alliance',
      beatType: 'narration',
      floor: 2,
      completionUnlocks: [
        {
          id: 'pact-otters-2',
          kind: 'builder_pact',
          allyName: 'Otter Engineers',
          allyRegion: 'Rivermarch',
          goldDiscountPct: 30,
          beatReduction: 2,
          label: 'Otter Engineers (-30% Gold, -2 Beats)',
        },
      ],
      presentNow: true,
    });
    assert.strictEqual(pact2BeatRes.status, 200);
    await dm.action('story_action', {
      subAction: 'update_beat',
      beatId: pact2BeatRes.data.beat.id,
      status: 'resolved',
    });

    // Arcane Study Lv 1: base 70G, 1 beat -> capped 50% = 35G, 1 beat
    const fundArcane = await heroPlayer.action('settlement_action', {
      subAction: 'start_or_fund_building',
      settlementId: floor1Home.id,
      buildingType: 'arcane_study',
      gold: 35,
      manaStones: 2,
    });
    assert.strictEqual(fundArcane.status, 200);
    assert.strictEqual(fundArcane.data.building.requiredGold, 35, 'Stacked 30%+30% pacts must cap at 50% (70G -> 35G)');
    assert.strictEqual(fundArcane.data.building.beatsRequired, 1, 'Stacked beat reduction must keep beatsRequired >= 1');

    // 46.6 Founding City Promotion, Single Active isSpawnCity Invariant & Newbie Spawn Seeding
    const playerPromoteDenied = await heroPlayer.action('settlement_action', {
      subAction: 'dm_promote_founding_city',
      settlementId: floor1Home.id,
      promoteToFoundingCity: true,
      isSpawnCity: true,
    });
    assert.strictEqual(playerPromoteDenied.status, 403, 'Non-DM must receive 403 on dm_promote_founding_city');

    // Temporarily mark Radiakins as spawn city, then promote Floor 1 Home Settlement -> Radiakins must clear
    await dm.action('settlement_action', {
      subAction: 'dm_promote_founding_city',
      settlementId: radiakinsCity.id,
      isSpawnCity: true,
    });
    const promoteHomeRes = await dm.action('settlement_action', {
      subAction: 'dm_promote_founding_city',
      settlementId: floor1Home.id,
      promoteToFoundingCity: true,
      isSpawnCity: true,
    });
    assert.strictEqual(promoteHomeRes.status, 200);
    assert.strictEqual(promoteHomeRes.data.settlement.settlementTier, 'founding_city');
    assert.strictEqual(promoteHomeRes.data.settlement.isSpawnCity, true);

    const postPromoteState = await dm.get('/api/state');
    const updatedRadiakins = postPromoteState.data.settlements.find((s: any) => s.id === radiakinsCity.id);
    assert.strictEqual(updatedRadiakins.isSpawnCity, false, 'Promoting another Spawn City must clear previous isSpawnCity');

    // Invite a brand-new Adventurer -> spawns at Founding City with Founders in origin notes + playerPositions
    const newbieInviteRes = await dm.action('dm_manage_invites', {
      subAction: 'add',
      email: 'newbie.spawn@tower.gg',
      characterId: '__new__',
      characterName: 'Rookie Finn',
      race: 'Human',
      className: 'Novice',
    });
    assert.strictEqual(newbieInviteRes.status, 200);
    const postNewbieState = await dm.get('/api/state');
    const newbieCharId = postNewbieState.data.playerAccounts['newbie.spawn@tower.gg']?.characterId;
    assert.ok(newbieCharId, 'Newbie Adventurer characterId must exist');
    const newbieChar = postNewbieState.data.characters[newbieCharId];
    const spawnCityFinal = postNewbieState.data.settlements.find((s: any) => s.id === floor1Home.id);
    assert.ok(
      newbieChar.notes.includes(spawnCityFinal.name),
      `Newbie notes must mention Spawn City "${spawnCityFinal.name}", got: ${newbieChar.notes}`,
    );
    assert.ok(
      spawnCityFinal.playerPositions?.[newbieCharId],
      'Newbie Adventurer must be placed in Spawn City playerPositions',
    );

    console.log('ALL 46 PRODUCTION TEST SUITES PASSED!');
    } finally {
      await t4App.close();
      fs.rmSync(t4TempDir, { recursive: true, force: true });
    }
  }

  // =========================================================================
  // 47. P0 REGRESSION TESTS (Ally Mend Light, Beat XP Idempotency, Chapter 1 Parser)
  // =========================================================================
  {
    console.log('Running Test 47: P0 Regressions (Ally Heal, Beat XP Idempotency, Full Chapter 1 Parser)...');
    const p0TempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-p0-'));
    const { app: p0App } = await buildApp({
      port: 0,
      host: '127.0.0.1',
      dataDir: p0TempDir,
      stateFile: path.join(p0TempDir, 'state.json'),
      backupDir: path.join(p0TempDir, 'backups'),
      dmPasscode: 'dm123',
    });
    await p0App.listen({ port: 0, host: '127.0.0.1' });
    const p0Addr = p0App.server.address() as AddressInfo;
    const p0Url = `http://127.0.0.1:${p0Addr.port}`;

    try {
      // P0-3: Full Chapter 1 notes must parse into 4 beats without spurious intro or Sub-Chapter 3 collapse
      const fullCh1Notes = `CHAPTER 1 – THE START OF THE BEGINNING
- You need to create a settlement.
- You need to gather materials.
- You need to look for talented people that will help you rebuild a settlement.

1st Sub Chapter
- GATHER MATERIALS
  - Settlement Creation
    - CREATE A CIRCULAR WALL
    - CREATE A RESTING STATION
    - CREATE A RELIGION SPOT - DEITY OF CHOICE

2nd Sub Chapter
- EXPLORE THE SURROUNDING AREA
  - Exploration Unlocked
    - 1st exploration: 4 GOBLINS and 1 GOBLIN ARCHER GUARDING A TREASURE CHEST
      - WARRIOR JOB UNLOCKED
    - 2nd exploration: SAVE THE CARAVAN
      - MERCHANT UNLOCKED
    - 3rd exploration: EXPLORE THE RUINS
      - HEALER JOB UNLOCKED
    - 4th exploration: EXPLORE THE ABANDONED MINE
      - BLACKSMITH UNLOCKED
      - ANVIL UNLOCKED

3rd Sub Chapter
- GO TO THE NEXT REGION: “RADIAKINS”, REGION OF ANIMALS
  - KING OF ANIMALS - KING WHISKERS - BEAVER RACE
    - CAN HELP WITH THE CONSTRUCTION OF SETTLEMENT
- HELP DEFEAT THE PIG KING - BOARDARIUS
  - MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU`;

      const ch1Parsed = parseOutlineFallback(fullCh1Notes, 1);
      assert.strictEqual(ch1Parsed.outline.length, 4, `Expected 4 outline items, got ${ch1Parsed.outline.length}: ${ch1Parsed.outline.map((o) => o.title).join(', ')}`);
      assert.strictEqual(ch1Parsed.outline[0].beatType, 'settlement_build');
      assert.strictEqual(ch1Parsed.outline[1].beatType, 'exploration_hub');
      assert.strictEqual(ch1Parsed.outline[2].beatType, 'narration');
      assert.ok(/radiakins|whiskers/i.test(ch1Parsed.outline[2].sourceNotes));
      assert.strictEqual(ch1Parsed.outline[3].beatType, 'combat');
      assert.ok(/boardarius/i.test(ch1Parsed.outline[3].sourceNotes));
      assert.ok(/mage unlocked/i.test(ch1Parsed.outline[3].sourceNotes));
      assert.ok(/allied reward context/i.test(ch1Parsed.outline[3].sourceNotes), 'King Whiskers builder context must carry onto Boardarius combat item');

      // Setup DM + 2 Players (Healer Lyra + Injured Ally Pip)
      const dm = new CookieClient(p0Url);
      const pLyra = new CookieClient(p0Url);
      const pPip = new CookieClient(p0Url);

      const dmLogin = await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' });
      assert.strictEqual(dmLogin.status, 200);
      await dm.action('session_control', { action: 'start' });

      await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'lyra.p0@tower.gg',
        characterId: '__new__',
        characterName: 'Lyra',
        race: 'Human',
        className: 'Adventurer',
      });
      await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'pip.p0@tower.gg',
        characterId: '__new__',
        characterName: 'Pip',
        race: 'Human',
        className: 'Adventurer',
      });
      await pLyra.post('/api/auth/login', { identifier: 'lyra.p0@tower.gg', password: 'play1234' });
      await pPip.post('/api/auth/login', { identifier: 'pip.p0@tower.gg', password: 'play1234' });

      const initState = await dm.get('/api/state');
      const lyraId = initState.data.playerAccounts['lyra.p0@tower.gg'].characterId;
      const pipId = initState.data.playerAccounts['pip.p0@tower.gg'].characterId;

      // Unlock Healer via beat completion unlock and awaken Lyra
      const unlockBeatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'Unlock Healer Beat',
        beatType: 'narration',
        floor: 1,
        narration: 'Ancient shrine awakens Healer.',
        completionUnlocks: [{ kind: 'job', jobId: 'healer', label: 'Healer Job' }],
      });
      assert.strictEqual(unlockBeatRes.status, 200);
      await dm.action('story_action', { subAction: 'set_status', beatId: unlockBeatRes.data.beat.id, status: 'resolved' });
      const awakenRes = await pLyra.action('awaken_job', { jobId: 'healer', characterId: lyraId });
      assert.strictEqual(awakenRes.status, 200);
      const lyraPostAwaken = (await dm.get('/api/state')).data.characters[lyraId];
      const mendSpell = lyraPostAwaken.spells.find((s: any) => s.name === 'Mend Light');
      assert.ok(mendSpell, 'Lyra must have Mend Light after awakening Healer');

      // P0-1: Create a combat beat, damage Pip, and test Mend Light targeting Pip within range and out of range
      const combatCreate = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'P0 Heal & XP Combat',
        beatType: 'combat',
        floor: 1,
        xpReward: 100,
        narration: 'Goblin skirmish',
        presentNow: true,
        encounters: [{ name: 'Goblin', count: 1 }],
      });
      assert.strictEqual(combatCreate.status, 200);
      const cBeatId = combatCreate.data.beat.id;
      await dm.action('story_action', { subAction: 'spawn_beat_monsters', beatId: cBeatId });

      // Place Lyra at (5,10) and Pip out of range at (15,10), damage Pip to 10 HP -> 400
      await dm.action('story_action', { subAction: 'move_beat_token', beatId: cBeatId, tokenId: lyraId, x: 5, y: 10 });
      await dm.action('story_action', { subAction: 'move_beat_token', beatId: cBeatId, tokenId: pipId, x: 15, y: 10 });
      await dm.action('update_character', { characterId: pipId, hp: 10 });

      const outOfRangeHeal = await pLyra.action('spell_action', {
        subAction: 'cast',
        characterId: lyraId,
        targetCharacterId: pipId,
        spellId: mendSpell.id,
        beatId: cBeatId,
        healFormula: mendSpell.healFormula,
      });
      assert.strictEqual(outOfRangeHeal.status, 400, 'Out-of-range ally Mend Light must return 400');
      assert.match(outOfRangeHeal.data.error, /reaches 4 Spaces/i);

      // Move Pip within 2 spaces -> Mend Light heals Pip cleanly
      await dm.action('story_action', { subAction: 'move_beat_token', beatId: cBeatId, tokenId: pipId, x: 7, y: 10 });
      const healAllyRes = await pLyra.action('spell_action', {
        subAction: 'cast',
        characterId: lyraId,
        targetCharacterId: pipId,
        spellId: mendSpell.id,
        beatId: cBeatId,
        healFormula: mendSpell.healFormula,
      });
      assert.strictEqual(healAllyRes.status, 200, `Expected 200 healing ally, got ${healAllyRes.status}: ${healAllyRes.text}`);

      const afterHealState = await dm.get('/api/state');
      const pipAfterHeal = afterHealState.data.characters[pipId];
      const lyraAfterHeal = afterHealState.data.characters[lyraId];
      assert.ok(pipAfterHeal.hp > 10, `Pip HP should increase from 10, got ${pipAfterHeal.hp}`);
      assert.ok(lyraAfterHeal.mp < lyraPostAwaken.mp, 'Lyra MP must decrease after casting Mend Light');

      // P0-2: Kill monster via DM -> Beat resolves, monster XP awarded (0 flat beat XP), re-resolve idempotent
      const xpBeforeCombat = afterHealState.data.characters[pipId].xp;
      const spawnedMon = afterHealState.data.monsters.find((m: any) =>
        (afterHealState.data.storyBeats.find((b: any) => b.id === cBeatId)?.arena?.tokens || []).some((t: any) => t.id === m.id),
      );
      assert.ok(spawnedMon, 'Spawned goblin must exist in combat beat');
      await dm.action('update_monster', { monsterId: spawnedMon.id, hp: 0 });

      const afterCombatWin = await dm.get('/api/state');
      const resolvedCombatBeat = afterCombatWin.data.storyBeats.find((b: any) => b.id === cBeatId);
      assert.strictEqual(resolvedCombatBeat.status, 'resolved');
      const expectedMonXp = Number(spawnedMon.loot?.xp || 0);
      assert.strictEqual(
        resolvedCombatBeat.victorySummary.totalXpGained,
        expectedMonXp,
        `victorySummary.totalXpGained must match monster-kill XP (+${expectedMonXp}) with 0 flat beat XP, got ${resolvedCombatBeat.victorySummary.totalXpGained}`,
      );
      assert.strictEqual(
        afterCombatWin.data.characters[pipId].xp,
        xpBeforeCombat + expectedMonXp,
        `Pip must receive monster XP (+${expectedMonXp}) with 0 flat beat completion XP`,
      );

      // Re-open & re-resolve must NOT double-award beat or monster XP
      await dm.action('story_action', { subAction: 'set_status', beatId: cBeatId, status: 'active' });
      await dm.action('story_action', { subAction: 'set_status', beatId: cBeatId, status: 'resolved' });
      const afterReResolve = await dm.get('/api/state');
      assert.strictEqual(
        afterReResolve.data.characters[pipId].xp,
        xpBeforeCombat + expectedMonXp,
        'Re-resolving beat must not double-award XP',
      );

      // P0-2 (Narration beat): Resolving a narration beat with xpReward 75 must award 0 flat beat XP
      const narrCreate = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'P0 Narration XP Check',
        beatType: 'narration',
        floor: 1,
        xpReward: 75,
        narration: 'Audience with King Whiskers',
      });
      const nBeatId = narrCreate.data.beat.id;
      const xpBeforeNarr = afterReResolve.data.characters[pipId].xp;
      await dm.action('story_action', { subAction: 'set_status', beatId: nBeatId, status: 'resolved' });
      const afterNarr = await dm.get('/api/state');
      assert.strictEqual(afterNarr.data.characters[pipId].xp, xpBeforeNarr, 'Resolving narration beat must award 0 flat beat XP');

      console.log('--- Suite 47 Passed ---');
    } finally {
      await p0App.close();
      fs.rmSync(p0TempDir, { recursive: true, force: true });
    }
  }

  // --- Suite 48: Chapter 1 Playtest P1 Regressions ---
  {
    console.log('--- Running Suite 48: Chapter 1 Playtest P1 Regressions ---');
    const p1TempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-vtt-p1-'));
    const { app: p1App } = await buildApp({
      dataDir: p1TempDir,
      stateFile: path.join(p1TempDir, 'state.json'),
      backupDir: path.join(p1TempDir, 'backups'),
      dmPasscode: 'dm123',
    });
    await p1App.listen({ port: 0, host: '127.0.0.1' });
    const p1Addr = p1App.server.address() as AddressInfo;
    const p1Url = `http://127.0.0.1:${p1Addr.port}`;
    const dm = new CookieClient(p1Url);
    const p1 = new CookieClient(p1Url);
    try {
      await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' });
      await dm.action('session_control', { action: 'start' });
      await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'brann.p1@tower.gg',
        characterId: '__new__',
        characterName: 'Brann',
        race: 'Human',
        className: 'Adventurer',
      });
      const p1Login = await p1.post('/api/auth/login', { identifier: 'brann.p1@tower.gg', password: 'play1234' });
      assert.strictEqual(p1Login.status, 200);
      const initP1State = await dm.get('/api/state');
      const brannId = initP1State.data.playerAccounts['brann.p1@tower.gg'].characterId;

      // 1. P1-3: Sub-Chapter 3 narration & boss draft + auto-spawn
      const radiakinsNotes = `3rd Sub Chapter
- GO TO THE NEXT REGION: “RADIAKINS”, REGION OF ANIMALS
  - KING OF ANIMALS - KING WHISKERS - BEAVER RACE
    - CAN HELP WITH THE CONSTRUCTION OF SETTLEMENT`;
      const boardariusNotes = `HELP DEFEAT THE PIG KING - BOARDARIUS
  - MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU`;

      const kingDraftRes = await dm.action('story_action', {
        subAction: 'manifest_beat_draft',
        prompt: radiakinsNotes,
        beatType: 'narration',
        preset: 'choice',
        floor: 1,
        skipAi: true,
      });
      assert.strictEqual(kingDraftRes.status, 200);
      const kingDraft = kingDraftRes.data.draft;
      assert.ok(
        !/sub\s*chapter/i.test(kingDraft.title),
        `King Whiskers title must not start with Sub Chapter, got "${kingDraft.title}"`,
      );
      assert.ok(
        (kingDraft.npcs || []).some((n: any) => /king whiskers/i.test(n.name)),
        'King Whiskers narration draft must include King Whiskers NPC',
      );
      assert.ok(
        !(kingDraft.promptBranches || []).some((br: any) => /black march/i.test(String(br.rewardItemName || ''))),
        'King Whiskers narration draft must NOT award Black March as generic fallback',
      );
      assert.ok(
        !(kingDraft.completionUnlocks || []).some((u: any) => u.kind === 'builder_pact'),
        'King Whiskers narration beat must NOT grant Builder Pact early',
      );

      const bossDraftRes = await dm.action('story_action', {
        subAction: 'manifest_beat_draft',
        prompt: `${boardariusNotes}\n[Allied Reward Context: ${radiakinsNotes}]`,
        sessionNotes: `${radiakinsNotes}\n${boardariusNotes}`,
        beatType: 'combat',
        preset: 'ambush',
        floor: 1,
        skipAi: true,
      });
      assert.strictEqual(bossDraftRes.status, 200);
      const bossDraft = bossDraftRes.data.draft;
      assert.ok(
        /pig king boardarius/i.test(bossDraft.title),
        `Boss title must name Pig King Boardarius, got "${bossDraft.title}"`,
      );
      assert.ok(
        !/tripwire/i.test(bossDraft.dmSecret || ''),
        `Boss dmSecret must not leak goblin tripwire, got "${bossDraft.dmSecret}"`,
      );
      assert.ok(
        (bossDraft.completionUnlocks || []).some((u: any) => u.kind === 'job' && u.jobId === 'mage'),
        'Boss draft must include Mage job unlock',
      );
      assert.ok(
        (bossDraft.completionUnlocks || []).some((u: any) => u.kind === 'builder_pact'),
        'Boss draft must include Beaver Builders pact unlock',
      );

      // Add & present boss combat beat -> must auto-spawn Boardarius without separate spawn_beat_monsters
      const bossBeatCreate = await dm.action('story_action', {
        subAction: 'add_beat',
        title: bossDraft.title,
        beatType: 'combat',
        floor: 1,
        xpReward: 100,
        narration: bossDraft.narration,
        dmSecret: bossDraft.dmSecret,
        encounters: bossDraft.encounters,
        completionUnlocks: bossDraft.completionUnlocks,
      });
      assert.strictEqual(bossBeatCreate.status, 200);
      const bossBeatId = bossBeatCreate.data.beat.id;
      await dm.action('story_action', { subAction: 'present_beat', beatId: bossBeatId });
      const afterBossPresent = await dm.get('/api/state');
      const liveBossBeat = afterBossPresent.data.storyBeats.find((b: any) => b.id === bossBeatId);
      const bossMonTokens = (liveBossBeat.arena.tokens || []).filter((t: any) => t.type === 'monster');
      assert.strictEqual(bossMonTokens.length, 1, 'Presenting combat beat must auto-spawn attached boss monster');

      // 2. P1-2: Combat debuffs (Armor Break) clear automatically on victory & manual combat resolve
      const preBreakState = await dm.get('/api/state');
      const baseAc = preBreakState.data.characters[brannId].ac;
      await dm.action('unit_effect_action', {
        targetType: 'player',
        targetId: brannId,
        sourceName: 'Boardarius Gore',
        effectSpec: { kind: 'armor_break', potency: 2, duration: 3, target: 'enemy' },
      });
      const brokenState = await dm.get('/api/state');
      assert.strictEqual(brokenState.data.characters[brannId].ac, Math.max(1, baseAc - 2));

      await dm.action('update_monster', { monsterId: bossMonTokens[0].id, hp: 0 });
      const afterBossDefeat = await dm.get('/api/state');
      assert.strictEqual(
        (afterBossDefeat.data.characters[brannId].activeEffects || []).length,
        0,
        'Combat victory must clear lingering activeEffects from Adventurers',
      );
      assert.strictEqual(
        afterBossDefeat.data.characters[brannId].ac,
        baseAc,
        'Combat victory must restore base AC after clearing Armor Break',
      );

      // Re-presenting a resolved combat beat must NOT resurrect defeated monsters
      await dm.action('story_action', { subAction: 'present_beat', beatId: bossBeatId });
      const afterRePresent = await dm.get('/api/state');
      const rePresentedTokens = (afterRePresent.data.storyBeats.find((b: any) => b.id === bossBeatId).arena.tokens || [])
        .filter((t: any) => t.type === 'monster');
      assert.strictEqual(rePresentedTokens.length, 0, 'Re-presenting resolved beat must not resurrect defeated boss');

      // 3. P1-7: Auto-Act avoids water when a dry-land path reduces distance
      const aiBeatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        title: '1F • River Crossing',
        beatType: 'combat',
        floor: 1,
        gridSize: 10,
        presentNow: true,
        encounters: [
          { name: 'Goblin Scout', floor: 1, maxHp: 20, ac: 12, dr: 0, rangeSpaces: 1, startX: 2, startY: 5 },
        ],
        terrain: [
          { x: 2, y: 4, type: 'water' },
          { x: 2, y: 5, type: 'water' },
          { x: 1, y: 5, type: 'water' },
        ],
        playerPositions: {
          [brannId]: { x: 8, y: 4 },
        },
      });
      assert.strictEqual(aiBeatRes.status, 200);
      const aiBeatId = aiBeatRes.data.beat.id;
      const aiBeatTokens = aiBeatRes.data.beat.arena.tokens;
      const goblinTok = aiBeatTokens.find((t: any) => t.type === 'monster');
      assert.ok(goblinTok, 'Goblin Scout must auto-spawn on presentNow combat beat');

      // Force monster turn active in combatants
      await dm.action('initiative_action', { subAction: 'sync_combat', beatId: aiBeatId, forceRebuild: true });
      const initState = await dm.get('/api/state');
      const gIdx = initState.data.combat.combatants.findIndex((c: any) => c.id === goblinTok.id);
      assert.ok(gIdx >= 0);
      await dm.action('initiative_action', {
        subAction: 'set_initiative',
        beatId: aiBeatId,
        combatantId: goblinTok.id,
        initiative: 99,
      });
      await dm.action('initiative_action', {
        subAction: 'run_ai_dm',
        beatId: aiBeatId,
        singleMonsterOnly: true,
      });
      const postAiState = await dm.get('/api/state');
      const postAiBeat = postAiState.data.storyBeats.find((b: any) => b.id === aiBeatId);
      const movedGoblin = postAiBeat.arena.tokens.find((t: any) => t.id === goblinTok.id);
      const landedOnWater = (postAiBeat.arena.terrain || []).some(
        (t: any) => t.x === movedGoblin.x && t.y === movedGoblin.y && t.type === 'water',
      );
      assert.strictEqual(
        landedOnWater,
        false,
        `Auto-Act must avoid water when dry land is available; landed at (${movedGoblin.x}, ${movedGoblin.y})`,
      );

      console.log('Suite 48 passed!');
    } finally {
      await p1App.close();
      fs.rmSync(p1TempDir, { recursive: true, force: true });
    }
  }

  // --- Suite 49: Chapter 1 Playtest P2 Regressions ---
  {
    console.log('--- Running Suite 49: Chapter 1 Playtest P2 Regressions ---');
    const p2TempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-p2-'));
    const { app: p2App } = await buildApp({
      dataDir: p2TempDir,
      stateFile: path.join(p2TempDir, 'state.json'),
      backupDir: path.join(p2TempDir, 'backups'),
      dmPasscode: 'dm123',
    });
    await p2App.listen({ port: 0, host: '127.0.0.1' });
    const p2Addr = p2App.server.address() as AddressInfo;
    const p2Url = `http://127.0.0.1:${p2Addr.port}`;
    try {
      const dm = new CookieClient(p2Url);
      const dmLogin = await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' });
      assert.strictEqual(dmLogin.status, 200);
      await dm.action('session_control', { action: 'start' });

      const inv = await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'lyra.p2@tower.gg',
        characterId: '__new__',
        characterName: 'Lyra',
        race: 'Elf',
        className: 'Mage',
      });
      assert.strictEqual(inv.status, 200);
      const p1 = new CookieClient(p2Url);
      const p1Login = await p1.post('/api/auth/login', { identifier: 'lyra.p2@tower.gg', password: 'play1234' });
      assert.strictEqual(p1Login.status, 200);
      const initP2State = await dm.get('/api/state');
      const lyraId = initP2State.data.playerAccounts['lyra.p2@tower.gg'].characterId;

      // P2-1 + P2-4e: Spirits of Nature blessing + combatLog beatId scoping
      const bossPrompt = 'HELP DEFEAT THE PIG KING - BOARDARIUS\n- MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU';
      const bossBeatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        title: '1F • Pig King Boardarius',
        beatType: 'combat',
        floor: 1,
        narration: bossPrompt,
        presentNow: false,
        encounters: [{ name: 'Boardarius', maxHp: 12, ac: 10, dr: 0, attackBonus: 3, damageDice: '1d6', count: 1 }],
        completionUnlocks: [
          {
            id: 'unlock-job-mage',
            kind: 'job',
            jobId: 'mage',
            label: '🔮 Mage Job — With the Spirits of Nature helping you',
            flavorText: 'With the Spirits of Nature helping you.',
          },
        ],
      });
      assert.strictEqual(bossBeatRes.status, 200);
      const bossBeatId = bossBeatRes.data.beat.id;

      // Present beat -> applies Spirits of Nature blessing (+2 Empower & 10 Temp HP)
      const presBoss = await dm.action('story_action', { subAction: 'present_beat', beatId: bossBeatId });
      assert.strictEqual(presBoss.status, 200);
      const afterBlessState = await dm.get('/api/state');
      const blessedLyra = afterBlessState.data.characters[lyraId];
      assert.ok(
        (blessedLyra.activeEffects || []).some((e: any) => e.id === 'blessing-spirits-of-nature' && e.kind === 'empower'),
        'Spirits of Nature empower blessing must be applied on present_beat',
      );
      assert.ok(Number(blessedLyra.tempHp || 0) >= 10, 'Spirits of Nature must grant at least 10 Temp HP');

      // Re-present is idempotent (no duplicate blessing)
      await dm.action('story_action', { subAction: 'present_beat', beatId: bossBeatId });
      const rePresState = await dm.get('/api/state');
      const blessCount = (rePresState.data.characters[lyraId].activeEffects || []).filter(
        (e: any) => e.id === 'blessing-spirits-of-nature',
      ).length;
      assert.strictEqual(blessCount, 1, 'Spirits of Nature blessing must not stack on re-present');

      // Defeat boss -> combatLog entry carries beatId & blessing clears on victory
      const bossBeat = rePresState.data.storyBeats.find((b: any) => b.id === bossBeatId);
      const bossTok = bossBeat.arena.tokens.find((t: any) => t.type === 'monster');
      assert.ok(bossTok, 'Boardarius token should spawn');
      const dmgRes = await dm.action('inflict_damage', {
        beatId: bossBeatId,
        monsterId: bossTok.id,
        rawDamage: 25,
        damageType: 'Fire',
      });
      assert.strictEqual(dmgRes.status, 200);
      const postBossState = await dm.get('/api/state');
      const matchingLog = (postBossState.data.combatLog || []).find((l: any) => l.beatId === bossBeatId);
      assert.ok(matchingLog, 'CombatLog entries must record beatId for Recent Combat Feed filtering');
      const clearedLyra = postBossState.data.characters[lyraId];
      assert.strictEqual(
        (clearedLyra.activeEffects || []).some((e: any) => e.id === 'blessing-spirits-of-nature'),
        false,
        'Spirits of Nature blessing must clear when combat beat resolves',
      );

      // P2-3: Exploration Hub complete_hub returns nextBeatId pointing to next upcoming beat
      const hubAdd = await dm.action('story_action', {
        subAction: 'add_beat',
        title: '1F • Surrounding Hub',
        beatType: 'exploration_hub',
        floor: 1,
        narration: '- 1st exploration: Scout Woods\n  - WARRIOR JOB UNLOCKED',
        presentNow: true,
      });
      assert.strictEqual(hubAdd.status, 200);
      const hubBeatId = hubAdd.data.beat.id;
      const nextChapterBeatAdd = await dm.action('story_action', {
        subAction: 'add_beat',
        title: '1F • Radiakins Arrival',
        beatType: 'narration',
        floor: 1,
        narration: 'Welcome to Radiakins!',
        presentNow: false,
      });
      assert.strictEqual(nextChapterBeatAdd.status, 200);
      const nextChapterBeatId = nextChapterBeatAdd.data.beat.id;

      const hubComplete = await dm.action('exploration_hub_action', {
        beatId: hubBeatId,
        action: 'complete_hub',
        force: true,
      });
      assert.strictEqual(hubComplete.status, 200);
      assert.strictEqual(
        hubComplete.data.nextBeatId,
        nextChapterBeatId,
        'complete_hub must return nextBeatId of the next upcoming non-child beat',
      );

      // P2-4c: Shrine of the Spire free Pray action (0 Mana Stones) vs offering (1 Mana Stone)
      await dm.action('settlement_action', {
        subAction: 'dm_create_settlement',
        name: 'First Bastion',
        shrineUnlocked: true,
      });
      await dm.action('settlement_action', {
        subAction: 'dm_set_building',
        settlementId: 'settlement-primary',
        buildingType: 'shrine',
        level: 1,
      });
      await dm.action('settlement_action', {
        subAction: 'dm_update_settlement',
        settlementId: 'settlement-primary',
        shrineUnlocked: true,
        dedicatedDeityId: 'deity-solaris',
        dedicatedDeityName: 'Solaris',
      });
      // Reset Lyra tempHp and manaStones to 0 to verify free prayer works with 0 Mana Stones
      await dm.action('update_character', {
        characterId: lyraId,
        updates: { tempHp: 0, currency: { gold: 50, manaStones: 0 } },
      });
      const freePray = await p1.action('settlement_action', {
        subAction: 'pray_at_shrine',
        settlementId: 'settlement-primary',
        characterId: lyraId,
        mode: 'free',
      });
      assert.strictEqual(freePray.status, 200, `Free pray should succeed with 0 Mana Stones: ${JSON.stringify(freePray.data)}`);
      assert.ok(Number(freePray.data.character.tempHp || 0) >= 3, 'Free pray should grant Temp HP blessing');
      assert.ok(freePray.data.character.patronDeityId, 'Free pray should auto-pledge to dedicatedDeityId');
      const stoneOffer = await p1.action('settlement_action', {
        subAction: 'pray_at_shrine',
        settlementId: 'settlement-primary',
        characterId: lyraId,
        mode: 'offering',
      });
      assert.strictEqual(stoneOffer.status, 400, 'Offering mode must still require 1 Mana Stone');

      // P2-4g: Settlement Build Round 1 ambush alert clears in Round 2 when no new ambush occurs
      const sbAdd = await dm.action('story_action', {
        subAction: 'add_beat',
        title: '1F • Camp Founding',
        beatType: 'settlement_build',
        floor: 1,
        narration: '- CREATE A CIRCULAR WALL',
        presentNow: true,
      });
      assert.strictEqual(sbAdd.status, 200);
      const sbBeatId = sbAdd.data.beat.id;
      await p1.action('settlement_build_action', {
        subAction: 'submit_action',
        beatId: sbBeatId,
        characterId: lyraId,
        role: 'gather',
      });
      const r1 = await dm.action('settlement_build_action', {
        subAction: 'resolve_round',
        beatId: sbBeatId,
        _testRolls: [15],
        _testAmbushRoll: 1,
      });
      assert.strictEqual(r1.status, 200);
      assert.ok(r1.data.settlementBuild.pendingSkirmishAlert, 'Round 1 ambush should set pendingSkirmishAlert');

      await p1.action('settlement_build_action', {
        subAction: 'submit_action',
        beatId: sbBeatId,
        characterId: lyraId,
        role: 'build',
      });
      const r2 = await dm.action('settlement_build_action', {
        subAction: 'resolve_round',
        beatId: sbBeatId,
        _testRolls: [15],
        _testAmbushRoll: 100,
      });
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(
        r2.data.settlementBuild.pendingSkirmishAlert,
        null,
        'Round 2 with no ambush/raid must clear stale Round 1 pendingSkirmishAlert',
      );

      console.log('ALL 49 PRODUCTION TEST SUITES PASSED!');
    } finally {
      await p2App.close();
      fs.rmSync(p2TempDir, { recursive: true, force: true });
    }
  }

  // --- Suite 50: Main Quests, Beat XP Rebalance, Naming Poll, Radiakins Turn-In & Settlement Cutscenes ---
  {
    console.log('--- Running Suite 50: Main Quests, Beat XP Rebalance, Naming Poll, Radiakins Turn-In & Cutscenes ---');
    const mqTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-vtt-s50-'));
    const { app: mqApp } = await buildApp({
      dataDir: mqTempDir,
      stateFile: path.join(mqTempDir, 'state.json'),
      backupDir: path.join(mqTempDir, 'backups'),
      dmPasscode: 'dm123',
    });
    await mqApp.listen({ port: 0, host: '127.0.0.1' });
    const mqAddr = mqApp.server.address() as AddressInfo;
    const mqUrl = `http://127.0.0.1:${mqAddr.port}`;

    try {
      const dm = new CookieClient(mqUrl);
      const pLyra = new CookieClient(mqUrl);
      const pPip = new CookieClient(mqUrl);

      assert.strictEqual((await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' })).status, 200);
      await dm.action('session_control', { action: 'start' });

      await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'lyra.s50@tower.gg',
        characterId: '__new__',
        characterName: 'Lyra',
        race: 'Human',
        className: 'Adventurer',
      });
      await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'pip.s50@tower.gg',
        characterId: '__new__',
        characterName: 'Pip',
        race: 'Human',
        className: 'Adventurer',
      });
      assert.strictEqual((await pLyra.post('/api/auth/login', { identifier: 'lyra.s50@tower.gg', password: 'play1234' })).status, 200);
      assert.strictEqual((await pPip.post('/api/auth/login', { identifier: 'pip.s50@tower.gg', password: 'play1234' })).status, 200);

      const s0 = (await dm.get('/api/state')).data;
      const lyraId = s0.playerAccounts['lyra.s50@tower.gg'].characterId;
      const pipId = s0.playerAccounts['pip.s50@tower.gg'].characterId;

      // Part A1: Non-DM calling quest_action gets 403
      const playerCreateRes = await pLyra.action('quest_action', {
        subAction: 'create',
        title: 'Unauthorized Quest',
      });
      assert.strictEqual(playerCreateRes.status, 403, 'Non-DM calling quest_action must return 403');

      // Part A2: DM creates Main Quest, toggles objective, adds Corruption clue, pins & completes idempotently
      const createMqRes = await dm.action('quest_action', {
        subAction: 'create',
        title: 'Hunt the Hollowed Pack',
        summary: 'Track black-veined beasts near the frontier.',
        factionTag: 'The Corruption',
        floorIntroduced: 1,
        objectives: ['Scout the ridge', 'Clear the den'],
        xpReward: 200,
        goldReward: 80,
        favorReward: 1,
      });
      assert.strictEqual(createMqRes.status, 200, `Expected 200 creating Main Quest, got ${createMqRes.status}: ${createMqRes.text}`);
      const mqId = createMqRes.data.quest.id;
      assert.strictEqual(createMqRes.data.quest.status, 'active');
      assert.strictEqual(createMqRes.data.quest.objectives.length, 2);

      const obj0Id = createMqRes.data.quest.objectives[0].id;
      const toggleRes = await dm.action('quest_action', {
        subAction: 'toggle_objective',
        questId: mqId,
        objectiveId: obj0Id,
        completed: true,
      });
      assert.strictEqual(toggleRes.status, 200);
      assert.strictEqual(toggleRes.data.quest.objectives[0].completed, true);

      const clueRes = await dm.action('quest_action', {
        subAction: 'add_clue',
        questId: mqId,
        text: 'Black ichor stains the South Gate stones.',
        floor: 1,
      });
      assert.strictEqual(clueRes.status, 200);
      assert.strictEqual(clueRes.data.quest.clues.length, 1);

      const pinRes = await dm.action('quest_action', {
        subAction: 'set_active',
        questId: mqId,
      });
      assert.strictEqual(pinRes.status, 200);
      assert.strictEqual((await dm.get('/api/state')).data.activeMainQuestId, mqId);

      const preComplete = (await dm.get('/api/state')).data;
      const lyraPreXp = Number(preComplete.characters[lyraId].xp || 0);
      const lyraPreGold = Number(preComplete.characters[lyraId].currency.gold || 0);
      const lyraPreFavor = Number(preComplete.characters[lyraId].favor || 0);
      const pipPreXp = Number(preComplete.characters[pipId].xp || 0);

      const completeMqRes = await dm.action('quest_action', {
        subAction: 'complete',
        questId: mqId,
      });
      assert.strictEqual(completeMqRes.status, 200);
      assert.strictEqual(completeMqRes.data.quest.status, 'completed');
      assert.strictEqual(completeMqRes.data.quest.rewardsGranted, true);

      const afterMqComplete = (await dm.get('/api/state')).data;
      assert.strictEqual(afterMqComplete.characters[lyraId].xp, lyraPreXp + 200);
      assert.strictEqual(afterMqComplete.characters[lyraId].currency.gold, lyraPreGold + 80);
      assert.strictEqual(afterMqComplete.characters[lyraId].favor, lyraPreFavor + 1);
      assert.strictEqual(afterMqComplete.characters[pipId].xp, pipPreXp + 200);

      // Review Focus #2: Reopen & complete again must NOT double-grant XP, Gold, or Favor
      assert.strictEqual((await dm.action('quest_action', { subAction: 'reopen', questId: mqId })).status, 200);
      assert.strictEqual((await dm.action('quest_action', { subAction: 'complete', questId: mqId })).status, 200);
      const afterMqReComplete = (await dm.get('/api/state')).data;
      assert.strictEqual(afterMqReComplete.characters[lyraId].xp, lyraPreXp + 200, 'Re-completing Main Quest must not double-grant XP');
      assert.strictEqual(afterMqReComplete.characters[lyraId].currency.gold, lyraPreGold + 80, 'Re-completing Main Quest must not double-grant Gold');
      assert.strictEqual(afterMqReComplete.characters[lyraId].favor, lyraPreFavor + 1, 'Re-completing Main Quest must not double-grant Favor');

      // Part A3: Resolving a narration beat with xpReward: 100 grants 0 XP
      const narrBeatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'Silent Campfire Reflection',
        beatType: 'narration',
        floor: 1,
        xpReward: 100,
        narration: 'No flat beat XP.',
      });
      assert.strictEqual(narrBeatRes.status, 200);
      await dm.action('story_action', { subAction: 'set_status', beatId: narrBeatRes.data.beat.id, status: 'resolved' });
      const afterNarrState = (await dm.get('/api/state')).data;
      assert.strictEqual(afterNarrState.characters[lyraId].xp, lyraPreXp + 200, 'Narration beat resolution must award 0 XP');

      // Part A4: CityQuest auto-complete pays q.rewardXp + q.rewardGold + q.rewardStanding once
      const cqCreateRes = await dm.action('settlement_action', {
        subAction: 'dm_create_quest',
        settlementId: 'settlement-primary',
        title: 'Clear Timber Wolves',
        questType: 'bounty',
        giverType: 'npc',
        giverName: 'Gate Watchman',
        summary: 'Drive off wolves bothering the woodcutters.',
        rewardGold: 45,
        rewardXp: 60,
        rewardStanding: 10,
      });
      assert.strictEqual(cqCreateRes.status, 200);
      const cqId = cqCreateRes.data.quest.id;
      const cqLaunchRes = await dm.action('settlement_action', {
        subAction: 'dm_launch_quest_beat',
        settlementId: 'settlement-primary',
        questId: cqId,
        beatType: 'narration',
      });
      assert.strictEqual(cqLaunchRes.status, 200);
      const cqBeatId = cqLaunchRes.data.beat.id;

      const preCqState = (await dm.get('/api/state')).data;
      const lyraBeforeCqXp = Number(preCqState.characters[lyraId].xp || 0);
      const lyraBeforeCqGold = Number(preCqState.characters[lyraId].currency.gold || 0);

      assert.strictEqual((await dm.action('story_action', { subAction: 'set_status', beatId: cqBeatId, status: 'resolved' })).status, 200);
      const afterCqState = (await dm.get('/api/state')).data;
      const cqUpdated = afterCqState.settlements.find((s: any) => s.id === 'settlement-primary').quests.find((q: any) => q.id === cqId);
      assert.strictEqual(cqUpdated.status, 'completed');
      assert.strictEqual(cqUpdated.rewardsGranted, true);
      assert.strictEqual(afterCqState.characters[lyraId].xp, lyraBeforeCqXp + 60, 'CityQuest beat auto-complete must award q.rewardXp');
      assert.strictEqual(afterCqState.characters[lyraId].currency.gold, lyraBeforeCqGold + 45, 'CityQuest beat auto-complete must award q.rewardGold');

      // Re-resolving linked CityQuest beat must not double-pay
      await dm.action('story_action', { subAction: 'set_status', beatId: cqBeatId, status: 'active' });
      await dm.action('story_action', { subAction: 'set_status', beatId: cqBeatId, status: 'resolved' });
      const afterCqReResolve = (await dm.get('/api/state')).data;
      assert.strictEqual(afterCqReResolve.characters[lyraId].xp, lyraBeforeCqXp + 60, 'Re-resolving CityQuest beat must not double-pay XP');
      assert.strictEqual(afterCqReResolve.characters[lyraId].currency.gold, lyraBeforeCqGold + 45, 'Re-resolving CityQuest beat must not double-pay Gold');

      // --- Part B: Main Quest #1 Auto-Sync & 2-Stage City Naming Poll ---
      const pKael = new CookieClient(mqUrl);
      const pBram = new CookieClient(mqUrl);
      await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'kael.s50@tower.gg',
        characterId: '__new__',
        characterName: 'Kael',
        race: 'Human',
        className: 'Adventurer',
      });
      await dm.action('dm_manage_invites', {
        subAction: 'add',
        email: 'bram.s50@tower.gg',
        characterId: '__new__',
        characterName: 'Bram',
        race: 'Human',
        className: 'Adventurer',
      });
      assert.strictEqual((await pKael.post('/api/auth/login', { identifier: 'kael.s50@tower.gg', password: 'play1234' })).status, 200);
      assert.strictEqual((await pBram.post('/api/auth/login', { identifier: 'bram.s50@tower.gg', password: 'play1234' })).status, 200);

      const sB0 = (await dm.get('/api/state')).data;
      const kaelId = sB0.playerAccounts['kael.s50@tower.gg'].characterId;
      const bramId = sB0.playerAccounts['bram.s50@tower.gg'].characterId;

      // Draft and present a Settlement Build beat -> auto-creates Main Quest #1
      const sbDraftRes = await dm.action('story_action', {
        subAction: 'manifest_beat_draft',
        preset: 'settlement_build',
        prompt: '- CREATE A CIRCULAR WALL\n- CREATE A RESTING STATION\n- CREATE A RELIGION SPOT - DEITY OF CHOICE',
        floor: 1,
        skipAi: true,
      });
      assert.strictEqual(sbDraftRes.status, 200);
      const sbAddRes = await dm.action('story_action', {
        subAction: 'add_beat',
        beatType: 'settlement_build',
        title: sbDraftRes.data.draft.title,
        narration: sbDraftRes.data.draft.narration,
        floor: 1,
        xpReward: sbDraftRes.data.draft.xpReward,
        settlementBuild: sbDraftRes.data.draft.settlementBuild,
        presentNow: true,
      });
      assert.strictEqual(sbAddRes.status, 200);
      const sbBeatId = sbAddRes.data.beat.id;

      const sAfterSbPresent = (await dm.get('/api/state')).data;
      const mq1 = (sAfterSbPresent.mainQuests || []).find((q: any) => q.linkedBeatId === sbBeatId);
      assert.ok(mq1, 'Presenting settlement_build beat must auto-create Main Quest #1');
      assert.strictEqual(mq1.title, 'Establish Your First Settlement');
      assert.strictEqual(mq1.xpReward, 150);
      assert.strictEqual(mq1.goldReward, 50);
      assert.ok(
        mq1.objectives.some((o: any) => o.id === 'obj-name-settlement'),
        'Main Quest #1 must include Name Your Settlement objective',
      );
      assert.strictEqual(mq1.objectives.length, 4, 'Main Quest #1 must include 3 projects + Name Your Settlement');

      // Non-DM cannot advance/finalize naming poll
      assert.strictEqual(
        (await pLyra.action('settlement_build_action', { subAction: 'start_naming_poll', beatId: sbBeatId })).status,
        403,
      );

      // Complete all 3 projects -> syncs Main Quest #1 objectives and auto-opens Stage 1 ('nominate')
      for (const proj of sbAddRes.data.beat.settlementBuild.projects) {
        const adj = await dm.action('settlement_build_action', {
          subAction: 'dm_adjust_state',
          beatId: sbBeatId,
          projectId: proj.id,
          projectProgress: proj.requiredWork,
        });
        assert.strictEqual(adj.status, 200);
      }

      const sAfterProjects = (await dm.get('/api/state')).data;
      const sbAfterProjects = sAfterProjects.storyBeats.find((b: any) => b.id === sbBeatId).settlementBuild;
      assert.strictEqual(sbAfterProjects.namingPoll?.stage, 'nominate', 'Completing all projects must auto-start naming poll Stage 1');
      const mq1AfterProj = sAfterProjects.mainQuests.find((q: any) => q.id === mq1.id);
      assert.ok(
        mq1AfterProj.objectives.filter((o: any) => o.linkedProjectId).every((o: any) => o.completed),
        'Completing projects must auto-tick linked Main Quest #1 objectives',
      );

      // Review Focus #1: Case-insensitive duplicates collapse, partial submissions advance cleanly
      assert.strictEqual(
        (await pLyra.action('settlement_build_action', { subAction: 'submit_city_name', beatId: sbBeatId, characterId: lyraId, proposedName: 'Ironhold' })).status,
        200,
      );
      assert.strictEqual(
        (await pPip.action('settlement_build_action', { subAction: 'submit_city_name', beatId: sbBeatId, characterId: pipId, proposedName: 'ironhold' })).status,
        200,
      );
      const kaelSub = await pKael.action('settlement_build_action', {
        subAction: 'submit_city_name',
        beatId: sbBeatId,
        characterId: kaelId,
        proposedName: 'Dawnspire',
      });
      assert.strictEqual(kaelSub.status, 200);
      // 3/4 Adventurers submitted -> still waiting in 'nominate' until DM advances
      assert.strictEqual(kaelSub.data.settlementBuild.namingPoll.stage, 'nominate');

      const advRes = await dm.action('settlement_build_action', {
        subAction: 'advance_naming_vote',
        beatId: sbBeatId,
      });
      assert.strictEqual(advRes.status, 200);
      assert.strictEqual(advRes.data.settlementBuild.namingPoll.stage, 'vote');

      // Tied vote (2x 'ironhold', 2x 'dawnspire') stays in 'vote' rather than auto-resolving
      assert.strictEqual(
        (await pLyra.action('settlement_build_action', { subAction: 'vote_city_name', beatId: sbBeatId, characterId: lyraId, candidateKey: 'ironhold' })).status,
        200,
      );
      assert.strictEqual(
        (await pPip.action('settlement_build_action', { subAction: 'vote_city_name', beatId: sbBeatId, characterId: pipId, candidateKey: 'dawnspire' })).status,
        200,
      );
      assert.strictEqual(
        (await pKael.action('settlement_build_action', { subAction: 'vote_city_name', beatId: sbBeatId, characterId: kaelId, candidateKey: 'ironhold' })).status,
        200,
      );
      const tieVoteRes = await pBram.action('settlement_build_action', {
        subAction: 'vote_city_name',
        beatId: sbBeatId,
        characterId: bramId,
        candidateKey: 'dawnspire',
      });
      assert.strictEqual(tieVoteRes.status, 200);
      assert.strictEqual(tieVoteRes.data.settlementBuild.namingPoll.stage, 'vote', 'Tied vote must wait for DM tie-break');

      // DM breaks tie -> 'Dawnspire'
      const finRes = await dm.action('settlement_build_action', {
        subAction: 'finalize_naming_poll',
        beatId: sbBeatId,
        chosenName: 'Dawnspire',
      });
      assert.strictEqual(finRes.status, 200);
      assert.strictEqual(finRes.data.settlementBuild.namingPoll.stage, 'resolved');
      assert.strictEqual(finRes.data.settlementBuild.namingPoll.winningName, 'Dawnspire');
      assert.strictEqual(finRes.data.settlementBuild.settlementName, 'Dawnspire');

      const sAfterFin = (await dm.get('/api/state')).data;
      const mq1AfterFin = sAfterFin.mainQuests.find((q: any) => q.id === mq1.id);
      assert.strictEqual(
        mq1AfterFin.objectives.find((o: any) => o.id === 'obj-name-settlement')?.completed,
        true,
        'Finalizing city name must mark Name Your Settlement complete',
      );

      // Complete build -> renames Floor 1 settlement to Dawnspire & completes Main Quest #1 (+150 XP, +50G)
      const preCompState = (await dm.get('/api/state')).data;
      const lyraBeforeCompXp = Number(preCompState.characters[lyraId].xp || 0);
      const lyraBeforeCompGold = Number(preCompState.characters[lyraId].currency.gold || 0);

      const compBuildRes = await dm.action('settlement_build_action', {
        subAction: 'complete_build',
        beatId: sbBeatId,
      });
      assert.strictEqual(compBuildRes.status, 200);
      assert.strictEqual(compBuildRes.data.settlement.name, 'Dawnspire', 'Floor 1 settlement must be renamed Dawnspire');

      const postCompState = (await dm.get('/api/state')).data;
      const mq1Done = postCompState.mainQuests.find((q: any) => q.id === mq1.id);
      assert.strictEqual(mq1Done.status, 'completed');
      assert.strictEqual(mq1Done.rewardsGranted, true);
      assert.strictEqual(postCompState.characters[lyraId].xp, lyraBeforeCompXp + 150, 'Main Quest #1 must award +150 XP');
      assert.strictEqual(postCompState.characters[lyraId].currency.gold, lyraBeforeCompGold + 50, 'Main Quest #1 must award +50G');

      // --- Part C: Deferred Royal Turn-In Stacking, Party Transport & Stale Nav Guard ---
      const radCreateRes = await dm.action('settlement_action', {
        subAction: 'dm_create_city',
        floor: 2,
        biome: 'forest',
        name: 'Radiakins',
        prompt: 'Region of Animals ruled by King Whiskers',
        royalties: [
          {
            id: 'king-whiskers-s50',
            name: 'King Whiskers',
            title: 'King of Animals',
            role: 'monarch',
            disposition: 'friendly',
            dialogue: 'Defeat Boardarius and return to me!',
            districtId: 'dist-royal-1',
          },
        ],
      });
      assert.strictEqual(radCreateRes.status, 200);
      const radId = radCreateRes.data.settlement.id;
      const whiskersId = radCreateRes.data.settlement.royalties[0].id;

      // Review Focus #3: Stack two separate unclaimed royal turn-ins before claiming
      const boss1Res = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'Defeat Pig King Boardarius',
        beatType: 'combat',
        floor: 2,
        postVictoryReturnCityId: radId,
        completionUnlocks: [
          {
            id: 'rew-mage-s50',
            kind: 'job',
            jobId: 'mage',
            label: '🔮 Mage Job — Spirits of Nature',
            flavorText: 'With the Spirits of Nature helping you',
            grantVia: 'city_royalty',
            targetCityName: 'Radiakins',
            targetRoyaltyName: 'King Whiskers',
          },
        ],
      });
      const boss2Res = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'Clear Pig Vanguard',
        beatType: 'combat',
        floor: 2,
        postVictoryReturnCityId: radId,
        completionUnlocks: [
          {
            id: 'rew-pact-s50',
            kind: 'builder_pact',
            allyName: "King Whiskers' Beaver Builders",
            allyRegion: 'Radiakins',
            goldDiscountPct: 30,
            beatReduction: 1,
            residentName: 'Master Timberpaw (Beaver Builder)',
            label: "🦫 King Whiskers' Beaver Builders (-30% Gold, -1 Beat)",
            grantVia: 'city_royalty',
            targetCityName: 'Radiakins',
            targetRoyaltyName: 'King Whiskers',
          },
        ],
      });
      assert.strictEqual(boss1Res.status, 200);
      assert.strictEqual(boss2Res.status, 200);

      assert.strictEqual(
        (await dm.action('story_action', { subAction: 'set_status', beatId: boss1Res.data.beat.id, status: 'resolved' })).status,
        200,
      );
      assert.strictEqual(
        (await dm.action('story_action', { subAction: 'set_status', beatId: boss2Res.data.beat.id, status: 'resolved' })).status,
        200,
      );

      const sAfterTwoBosses = (await dm.get('/api/state')).data;
      const whiskersStacked = sAfterTwoBosses.settlements
        .find((s: any) => s.id === radId)
        .royalties.find((r: any) => r.id === whiskersId);
      assert.strictEqual(
        (whiskersStacked.pendingTurnIns || []).length,
        2,
        'Two separate royal-routed boss beats must stack in pendingTurnIns without overwriting',
      );
      assert.ok((whiskersStacked.pendingTurnIns || []).every((t: any) => !t.claimed));

      // Non-DM calling transport_party gets 403; DM moves party + sets partyNavigation
      assert.strictEqual(
        (await pLyra.action('settlement_action', { subAction: 'transport_party', settlementId: radId })).status,
        403,
      );
      const transRes = await dm.action('settlement_action', {
        subAction: 'transport_party',
        settlementId: radId,
        bannerText: 'The party returns in triumph to Radiakins!',
      });
      assert.strictEqual(transRes.status, 200);
      assert.strictEqual(transRes.data.partyNavigation.settlementId, radId);
      assert.strictEqual(transRes.data.partyNavigation.targetTab, 'settlement');
      const sAfterTrans = (await dm.get('/api/state')).data;
      assert.ok(
        sAfterTrans.settlements.find((s: any) => s.id === radId).playerPositions[lyraId],
        'transport_party must place Adventurer tokens inside target city',
      );

      // Review Focus #4: isFreshPartyNavigation 2-minute staleness boundary
      const baseNow = Date.now();
      assert.strictEqual(
        isFreshPartyNavigation(
          { id: 'nav-fresh', targetTab: 'settlement', settlementId: radId, triggeredAt: new Date(baseNow - 60_000).toISOString() },
          baseNow,
        ),
        true,
        'Navigation signal within 120s must be fresh',
      );
      assert.strictEqual(
        isFreshPartyNavigation(
          { id: 'nav-stale', targetTab: 'settlement', settlementId: radId, triggeredAt: new Date(baseNow - 180_000).toISOString() },
          baseNow,
        ),
        false,
        'Navigation signal older than 120s must be ignored as stale',
      );
      assert.strictEqual(isFreshPartyNavigation(null, baseNow), false);

      // --- Part D: Session Notes Parser (Review Focus #5) & Settlement Cutscene Engine ---
      const closingNotes = `AFTER SETTLEMENT CREATION
  MAIN STORY CONTINUES - “THE DARK JOURNEY”
    WILL MEET A BLOODIED MERCENARY
      AGREE TO HELP A HAUNTED TOWN
        FIRST MAIN QUEST
        IDENTIFY WHERE THE CORRUPTION IS COMING FROM`;

      const closingFallback = parseOutlineFallback(closingNotes, 1);
      assert.strictEqual(closingFallback.outline.length, 1);
      assert.strictEqual(
        closingFallback.outline[0].beatType,
        'narration',
        'AFTER SETTLEMENT CREATION / Bloodied Mercenary notes must NOT misclassify as settlement_build or exploration',
      );
      assert.strictEqual(closingFallback.outline[0].cutscenePresetId, 'bloodied_mercenary');

      const closingSessRes = await dm.action('session_plan_action', {
        subAction: 'skim_session_outline',
        floor: 1,
        rawNotes: closingNotes,
        skipAi: true,
      });
      assert.strictEqual(closingSessRes.status, 200);
      assert.strictEqual(closingSessRes.data.session.outline[0].beatType, 'narration');
      assert.strictEqual(closingSessRes.data.session.outline[0].cutscenePresetId, 'bloodied_mercenary');

      const extractedOffer = buildCutsceneOfferFromNotes(closingNotes);
      assert.strictEqual(extractedOffer.title, 'The Dark Journey');
      assert.strictEqual(extractedOffer.factionTag, 'The Corruption');
      assert.ok(
        extractedOffer.objectives.some((o) => /identify where the corruption is coming from/i.test(o)),
        'Extracted questOffer must preserve Identify where the Corruption is coming from objective',
      );

      // Non-DM cannot stage or present cutscenes
      assert.strictEqual(
        (await pLyra.action('settlement_action', { subAction: 'present_cutscene', settlementId: 'settlement-primary', presetId: 'bloodied_mercenary' })).status,
        403,
      );

      const presentCsRes = await dm.action('settlement_action', {
        subAction: 'present_cutscene',
        settlementId: 'settlement-primary',
        presetId: 'bloodied_mercenary',
        questOffer: extractedOffer,
      });
      assert.strictEqual(presentCsRes.status, 200, `Expected 200 on present_cutscene, got ${presentCsRes.status}: ${presentCsRes.text}`);

      const csSett = presentCsRes.data.settlement;
      assert.strictEqual(csSett.activeCutscene?.status, 'playing');
      assert.strictEqual((csSett.eventVisitors || []).length, 1);
      const merc = csSett.eventVisitors[0];
      assert.strictEqual(merc.name, 'Bloodied Mercenary');
      assert.strictEqual(merc.trailFx, 'blood_drips');
      assert.strictEqual(merc.woundedAura, true);
      assert.strictEqual(merc.trailTiles.length, 4);
      assert.strictEqual(merc.x, 8);
      assert.strictEqual(merc.y, 7);
      assert.strictEqual(presentCsRes.data.partyNavigation?.settlementId, 'settlement-primary');
      assert.strictEqual(presentCsRes.data.partyNavigation?.targetTab, 'settlement');

      // Party votes to Agree to Help (4 active Adventurers: Lyra, Pip, Kael, Bram)
      const v1 = await pLyra.action('settlement_action', { subAction: 'vote_visitor_quest', settlementId: 'settlement-primary', visitorId: merc.id, vote: 'accept', characterId: lyraId });
      assert.strictEqual(v1.status, 200);
      assert.strictEqual(v1.data.visitor.questAccepted, false, 'Waiting on remaining Adventurer votes');
      await pPip.action('settlement_action', { subAction: 'vote_visitor_quest', settlementId: 'settlement-primary', visitorId: merc.id, vote: 'accept', characterId: pipId });
      await pKael.action('settlement_action', { subAction: 'vote_visitor_quest', settlementId: 'settlement-primary', visitorId: merc.id, vote: 'accept', characterId: kaelId });
      const v4 = await pBram.action('settlement_action', { subAction: 'vote_visitor_quest', settlementId: 'settlement-primary', visitorId: merc.id, vote: 'accept', characterId: bramId });
      assert.strictEqual(v4.status, 200);
      assert.strictEqual(v4.data.visitor.questAccepted, true, 'All Adventurers agreeing must accept visitor Main Quest offer');
      assert.ok(v4.data.mainQuest, 'Must create and return Main Quest #2');

      const sAfterMercAccept = (await dm.get('/api/state')).data;
      const darkJourneyQuests = (sAfterMercAccept.mainQuests || []).filter((q: any) => q.linkedVisitorId === merc.id);
      assert.strictEqual(darkJourneyQuests.length, 1);
      const mq2 = darkJourneyQuests[0];
      assert.strictEqual(mq2.title, 'The Dark Journey');
      assert.strictEqual(mq2.factionTag, 'The Corruption');
      assert.strictEqual(mq2.xpReward, 250);
      assert.strictEqual(mq2.goldReward, 100);
      assert.strictEqual(mq2.favorReward, 1);
      assert.strictEqual(mq2.objectives[0].completed, true, 'Speaking with mercenary objective auto-completed');
      assert.ok(mq2.objectives.some((o: any) => /identify where the corruption is coming from/i.test(o.text)));
      assert.strictEqual(sAfterMercAccept.activeMainQuestId, mq2.id, 'Main Quest #2 must be pinned active');

      // Duplicate vote / forceAccept must NOT create duplicate Main Quest #2
      const repeatVoteRes = await dm.action('settlement_action', {
        subAction: 'vote_visitor_quest',
        settlementId: 'settlement-primary',
        visitorId: merc.id,
        forceAccept: true,
      });
      assert.strictEqual(repeatVoteRes.status, 200);
      const sAfterRepeatVote = (await dm.get('/api/state')).data;
      assert.strictEqual(
        (sAfterRepeatVote.mainQuests || []).filter((q: any) => q.linkedVisitorId === merc.id).length,
        1,
        'Repeat vote_visitor_quest must not duplicate Main Quest #2',
      );

      // dismiss_visitor RBAC & cleanup
      assert.strictEqual(
        (await pLyra.action('settlement_action', { subAction: 'dismiss_visitor', settlementId: 'settlement-primary', visitorId: merc.id })).status,
        403,
      );
      const dismissRes = await dm.action('settlement_action', {
        subAction: 'dismiss_visitor',
        settlementId: 'settlement-primary',
        visitorId: merc.id,
      });
      assert.strictEqual(dismissRes.status, 200);
      assert.strictEqual((dismissRes.data.settlement.eventVisitors || []).length, 0);
      assert.strictEqual(dismissRes.data.settlement.activeCutscene, null);

      // --- Part E: Final Review Hardening Regressions ---
      // 1. Staged cutscene & visitor MUST NOT leak to players via filtered /api/state until presented
      const stageRes = await dm.action('settlement_action', {
        subAction: 'stage_cutscene',
        settlementId: 'settlement-primary',
        presetId: 'corrupted_omen',
      });
      assert.strictEqual(stageRes.status, 200);
      assert.strictEqual(stageRes.data.cutscene?.status, 'staged');
      const dmStagedView = (await dm.get('/api/state')).data.settlements.find((s: any) => s.id === 'settlement-primary');
      assert.strictEqual(dmStagedView.activeCutscene?.status, 'staged');
      const playerStagedView = (await pLyra.get('/api/state')).data.settlements.find((s: any) => s.id === 'settlement-primary');
      assert.strictEqual(playerStagedView.activeCutscene, null, 'Players must not see staged activeCutscene');
      assert.strictEqual((playerStagedView.eventVisitors || []).length, 0, 'Players must not see staged cutscene visitor');

      // Presenting staged cutscene reveals it and transitions playing -> completed via complete_cutscene
      const playStagedRes = await dm.action('settlement_action', {
        subAction: 'present_cutscene',
        settlementId: 'settlement-primary',
        cutsceneId: stageRes.data.cutscene.id,
      });
      assert.strictEqual(playStagedRes.status, 200);
      const playerPlayingView = (await pLyra.get('/api/state')).data.settlements.find((s: any) => s.id === 'settlement-primary');
      assert.strictEqual(playerPlayingView.activeCutscene?.status, 'playing');
      assert.strictEqual((playerPlayingView.eventVisitors || []).length, 1);

      const finishCsRes = await dm.action('settlement_action', {
        subAction: 'complete_cutscene',
        settlementId: 'settlement-primary',
        cutsceneId: stageRes.data.cutscene.id,
      });
      assert.strictEqual(finishCsRes.status, 200);
      assert.strictEqual(finishCsRes.data.settlement.activeCutscene?.status, 'completed');

      await dm.action('settlement_action', {
        subAction: 'dismiss_visitor',
        settlementId: 'settlement-primary',
        visitorId: stageRes.data.visitor.id,
      });

      // 2. Completing pinned active Main Quest advances activeMainQuestId to next active Main Quest
      const qFirstRes = await dm.action('quest_action', {
        subAction: 'create',
        title: 'First Arc',
        floorIntroduced: 1,
        xpReward: 50,
        goldReward: 10,
        favorReward: 0,
        pinActive: true,
      });
      const qSecondRes = await dm.action('quest_action', {
        subAction: 'create',
        title: 'Second Arc',
        floorIntroduced: 2,
        xpReward: 75,
        goldReward: 20,
        favorReward: 1,
        pinActive: false,
      });
      assert.strictEqual(qFirstRes.status, 200);
      assert.strictEqual(qSecondRes.status, 200);
      await dm.action('quest_action', { subAction: 'set_active', questId: qFirstRes.data.quest.id });
      const completeFirstRes = await dm.action('quest_action', { subAction: 'complete', questId: qFirstRes.data.quest.id });
      assert.strictEqual(completeFirstRes.status, 200);
      const stateAfterFirstDone = (await dm.get('/api/state')).data;
      assert.strictEqual(
        stateAfterFirstDone.activeMainQuestId,
        qSecondRes.data.quest.id,
        'Completing pinned Main Quest must advance activeMainQuestId to next active quest',
      );
      await dm.action('quest_action', { subAction: 'delete', questId: qFirstRes.data.quest.id });
      await dm.action('quest_action', { subAction: 'delete', questId: qSecondRes.data.quest.id });

      // 3. Session parser edge cases: unhinted closing notes must not steal AFTER header as title, quote titlecase, & cutscene verbs
      const combatVerbClosingNotes = `AFTER SETTLEMENT CREATION
  MAIN STORY CONTINUES - “THE DARK JOURNEY”
    WILL MEET A BLOODIED MERCENARY
      DEFEND AGAINST ATTACK ON A HAUNTED TOWN
        IDENTIFY WHERE THE CORRUPTION IS COMING FROM`;
      const combatVerbParsed = parseOutlineFallback(combatVerbClosingNotes, 1);
      assert.strictEqual(combatVerbParsed.outline.length, 1, 'AFTER header must remain outline block when no titleHint');
      assert.strictEqual(combatVerbParsed.outline[0].beatType, 'narration', 'Cutscene hook with attack verb stays narration');
      assert.strictEqual(combatVerbParsed.outline[0].cutscenePresetId, 'bloodied_mercenary');
      assert.ok(
        /“The Dark Journey”|The Dark Journey/.test(combatVerbParsed.outline[0].title) &&
          !/“the Dark Journey”/.test(combatVerbParsed.outline[0].title),
        `Expected capitalized quoted title in "${combatVerbParsed.outline[0].title}"`,
      );

      // 4. complete_build renames default generic settlement even if naming poll was skipped
      const f2SeedRes = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'Seed Floor 2 Camp',
        floor: 2,
        beatType: 'settlement_build',
        presentNow: true,
      });
      assert.strictEqual(f2SeedRes.status, 200);
      const seedDoneRes = await dm.action('settlement_build_action', {
        subAction: 'complete_build',
        beatId: f2SeedRes.data.beat.id,
      });
      assert.strictEqual(seedDoneRes.status, 200);
      assert.strictEqual(seedDoneRes.data.settlement?.name, 'Floor 2 Outpost');

      const sbRenameRes = await dm.action('story_action', {
        subAction: 'add_beat',
        title: 'Quick Haven Build',
        floor: 2,
        beatType: 'settlement_build',
        settlementName: 'Havenwatch',
        presentNow: true,
      });
      assert.strictEqual(sbRenameRes.status, 200);
      const doneBuildRes = await dm.action('settlement_build_action', {
        subAction: 'complete_build',
        beatId: sbRenameRes.data.beat.id,
      });
      assert.strictEqual(doneBuildRes.status, 200);
      const renamedSett = (await dm.get('/api/state')).data.settlements.find(
        (s: any) => s.id === seedDoneRes.data.settlement.id,
      );
      assert.strictEqual(renamedSett.name, 'Havenwatch');

      // --- Part F: Live QA P1 & P2 Regressions ---
      // 1. "BEAVERS WILL HELP CONSTRUCT OUR SETTLEMENT" parses into deferred Beaver Builder Pact alongside Mage Job
      const { parseBeatUnlocksFromNotes } = await import('../server/src/services/beatUnlocks');
      const qaNotes = `SESSION 1 — FLOOR 1 ARC
NEXT REGION: RADIAKINS
  MEET KING WHISKERS OF THE BEAVER TRIBE
  BEAVERS WILL HELP CONSTRUCT OUR SETTLEMENT
BOSS BATTLE: DEFEAT THE PIG KING - BOARDARIUS
  MAGE UNLOCKED`;
      const qaSkim = parseOutlineFallback(qaNotes, 1);
      const qaBossOutline = qaSkim.outline.find((o) => o.beatType === 'combat');
      assert.ok(qaBossOutline, 'Expected Boardarius boss outline item');
      const qaUnlocks = parseBeatUnlocksFromNotes(qaBossOutline!.sourceNotes, {
        beatType: 'combat',
        contextText: qaNotes,
      });
      const qaMage = qaUnlocks.find((u) => u.kind === 'job' && u.jobId === 'mage');
      const qaBeaver = qaUnlocks.find((u) => u.kind === 'builder_pact');
      assert.ok(qaMage, 'Expected Mage Job unlock parsed from Boardarius notes');
      assert.ok(qaBeaver, 'Expected Beaver Builder Pact parsed from natural "HELP CONSTRUCT OUR SETTLEMENT" phrasing');
      assert.strictEqual(qaMage!.grantVia, 'city_royalty');
      assert.strictEqual(qaBeaver!.grantVia, 'city_royalty');
      assert.strictEqual(qaBeaver!.targetCityName, 'Radiakins');
      assert.strictEqual(qaBeaver!.targetRoyaltyName, 'King Whiskers');

      // 2. DM killing a combat beat monster (HP -> 0) populates victorySummary.totalXpGained from monster auto-loot
      const qaCombatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        beatType: 'combat',
        title: '1F • Victory XP Summary Check',
        floor: 1,
        xpReward: 0,
        presentNow: true,
        encounters: [
          {
            name: 'Summary Goblin',
            hp: 15,
            maxHp: 15,
            ac: 11,
            floor: 1,
            loot: { xp: 25, gold: 12, manaStones: 1, itemName: 'Goblin Ear' },
          },
        ],
      });
      assert.strictEqual(qaCombatRes.status, 200);
      const qaCombatBeatId = qaCombatRes.data.beat.id as string;
      const qaMonTok = (qaCombatRes.data.beat.arena?.tokens || []).find((t: any) => t.type === 'monster');
      assert.ok(qaMonTok, 'Expected combat beat monster auto-spawned on add_beat presentNow');
      const xpBeforeKill = Number((await dm.get('/api/state')).data.characters[lyraId].xp || 0);
      const killRes = await dm.action('update_monster', {
        monsterId: qaMonTok.id,
        hp: 0,
      });
      assert.strictEqual(killRes.status, 200);
      const stateAfterKill = (await dm.get('/api/state')).data;
      const xpAfterKill = Number(stateAfterKill.characters[lyraId].xp || 0);
      assert.strictEqual(xpAfterKill - xpBeforeKill, 25, 'DM monster kill should award monster loot XP');
      const finishedBeat = stateAfterKill.storyBeats.find((b: any) => b.id === qaCombatBeatId);
      assert.strictEqual(finishedBeat.status, 'resolved');
      assert.strictEqual(finishedBeat.victorySummary?.totalXpGained, 25, 'Victory modal totalXpGained must reflect monster-kill XP');
      assert.strictEqual(finishedBeat.victorySummary?.totalGoldGained, 12);
      assert.strictEqual(finishedBeat.victorySummary?.totalManaStonesGained, 1);
      assert.ok(
        (finishedBeat.victorySummary?.itemsLooted || []).some((it: any) => it.name === 'Goblin Ear'),
        'Victory modal itemsLooted must include auto-dropped monster loot item',
      );

      console.log('ALL 50 PRODUCTION TEST SUITES PASSED!');
    } finally {
      await mqApp.close();
      fs.rmSync(mqTempDir, { recursive: true, force: true });
    }
  }

  // =========================================================================
  // SUITE 51: Shared Companion Rules, Catalogs & State Migration
  // =========================================================================
  {
    console.log('--- Running Suite 51: Shared Companion Rules, Catalogs & State Migration ---');
    const sharedComp: any = await import('../shared');
    const { migrateGameState } = await import('../server/src/store/jsonStore');

    assert.strictEqual(typeof sharedComp.getMaxActivePets, 'function', 'getMaxActivePets must be exported from shared');
    assert.strictEqual(typeof sharedComp.getMaxActiveFamiliars, 'function', 'getMaxActiveFamiliars must be exported from shared');
    assert.strictEqual(sharedComp.getMaxActivePets(1), 1);
    assert.strictEqual(sharedComp.getMaxActivePets(9), 1);
    assert.strictEqual(sharedComp.getMaxActivePets(10), 2);
    assert.strictEqual(sharedComp.getMaxActivePets(25), 2);
    assert.strictEqual(sharedComp.getMaxActiveFamiliars(1), 1);
    assert.strictEqual(sharedComp.getMaxActiveFamiliars(9), 1);
    assert.strictEqual(sharedComp.getMaxActiveFamiliars(10), 2);
    assert.strictEqual(sharedComp.getMaxActiveFamiliars(20), 2);

    assert.ok(Array.isArray(sharedComp.DEFAULT_PET_CATALOG) && sharedComp.DEFAULT_PET_CATALOG.length >= 6, 'At least 6 Pet presets');
    assert.ok(Array.isArray(sharedComp.DEFAULT_FAMILIAR_CATALOG) && sharedComp.DEFAULT_FAMILIAR_CATALOG.length >= 10, 'At least 10 Familiar presets');
    assert.ok(Array.isArray(sharedComp.DEFAULT_TREAT_CATALOG) && sharedComp.DEFAULT_TREAT_CATALOG.length >= 5, 'At least 5 Treat presets');

    // Pet creation, XP clamping at owner.level, and evolution thresholds (Lv 10+Int 3, Lv 35+Int 6)
    const pet = sharedComp.createPetFromTemplate(sharedComp.DEFAULT_PET_CATALOG[0], { level: 1 });
    assert.strictEqual(pet.level, 1);
    assert.strictEqual(pet.evolutionStage, 0);
    assert.strictEqual(pet.fainted, false);
    const xpRes = sharedComp.grantPetXp(pet, 999999, 5);
    assert.strictEqual(xpRes.leveledUp, true);
    assert.strictEqual(pet.level, 5, 'Pet level must clamp at owner.level');
    assert.strictEqual(pet.xp, pet.xpToNext - 1, 'Clamped pet XP must stop at xpToNext - 1');

    // Evolution checks
    pet.level = 9;
    pet.intimacyLevel = 3;
    assert.strictEqual(sharedComp.canPetEvolve(pet).eligible, false, 'Must reject Stage 1 at Lv 9 + Intimacy 3');
    pet.level = 10;
    pet.intimacyLevel = 2;
    assert.strictEqual(sharedComp.canPetEvolve(pet).eligible, false, 'Must reject Stage 1 at Lv 10 + Intimacy 2');
    pet.level = 10;
    pet.intimacyLevel = 3;
    const evo1 = sharedComp.canPetEvolve(pet);
    assert.strictEqual(evo1.eligible, true, 'Must allow Stage 1 at Lv 10 + Intimacy 3');
    assert.strictEqual(evo1.nextStage?.statMultiplier, 1.25);

    pet.evolutionStage = 1;
    pet.level = 34;
    pet.intimacyLevel = 6;
    assert.strictEqual(sharedComp.canPetEvolve(pet).eligible, false, 'Must reject Stage 2 at Lv 34 + Intimacy 6');
    pet.level = 35;
    pet.intimacyLevel = 5;
    assert.strictEqual(sharedComp.canPetEvolve(pet).eligible, false, 'Must reject Stage 2 at Lv 35 + Intimacy 5');
    pet.level = 35;
    pet.intimacyLevel = 6;
    const evo2 = sharedComp.canPetEvolve(pet);
    assert.strictEqual(evo2.eligible, true, 'Must allow Stage 2 at Lv 35 + Intimacy 6');
    assert.strictEqual(evo2.nextStage?.statMultiplier, 1.55);

    // Tamability & DC
    assert.strictEqual(sharedComp.isMonsterTamable({ name: 'Dire Wolf' }), true);
    assert.strictEqual(sharedComp.isMonsterTamable({ name: 'Pig King Boardarius', iconId: 'boss' }), false);
    assert.strictEqual(sharedComp.isMonsterTamable({ name: 'Pig King Boardarius', iconId: 'boss', tamable: true }), true);
    assert.strictEqual(sharedComp.isMonsterTamable({ name: 'Dire Wolf', tamable: false }), false);
    assert.strictEqual(sharedComp.computeTameDc(1), 10);
    assert.strictEqual(sharedComp.computeTameDc(10), 15);

    // Monster -> Pet conversion
    const tamedPet = sharedComp.createPetFromMonster(
      { id: 'm-wolf', name: 'Dire Wolf', floor: 4, maxHp: 30, hp: 5, ac: 13, dr: 1, rangeSpaces: 1, iconId: 'beast', attackFormula: '1d20+4', damageFormula: '1d6+2' },
      3,
    );
    assert.strictEqual(tamedPet.level, 3, 'Tamed pet level clamped to ownerLevel');
    assert.strictEqual(tamedPet.evolutions.length, 3, 'Tamed pet must have 3 evolution stages');

    // Familiar creation
    const fam = sharedComp.createActiveFamiliar(sharedComp.DEFAULT_FAMILIAR_CATALOG[0], {
      faction: 'ally',
      summonerId: 'char-1',
      summonerType: 'player',
      ownerCharacterId: 'char-1',
      level: 5,
      durationRounds: 4,
    });
    assert.strictEqual(fam.faction, 'ally');
    assert.strictEqual(fam.roundsRemaining, 4);
    assert.strictEqual(fam.maxRounds, 4);
    assert.ok(fam.maxHp > 0 && fam.ac >= 10);

    // findNearestOpenArenaTile skips impassable terrain & occupied tokens
    const testArena: any = {
      cols: 6,
      rows: 6,
      biome: 'forest',
      terrain: [
        { x: 2, y: 1, type: 'rock' },
        { x: 3, y: 2, type: 'cliff' },
      ],
      tokens: [
        { id: 'p1', name: 'Hero', type: 'player', x: 2, y: 2, color: '#fff', hp: 20, maxHp: 20 },
        { id: 'm1', name: 'Mob', type: 'monster', x: 1, y: 2, color: '#f00', hp: 10, maxHp: 10 },
      ],
      chests: [],
    };
    const openTile = sharedComp.findNearestOpenArenaTile(testArena, 2, 2);
    assert.ok(openTile, 'Must find an open tile');
    assert.notStrictEqual(`${openTile.x},${openTile.y}`, '2,2', 'Must not stack on origin token');
    assert.notStrictEqual(`${openTile.x},${openTile.y}`, '1,2', 'Must not stack on occupied token');
    assert.notStrictEqual(`${openTile.x},${openTile.y}`, '2,1', 'Must not land on rock');
    assert.notStrictEqual(`${openTile.x},${openTile.y}`, '3,2', 'Must not land on cliff');

    // Migration of legacy v1.3 save
    const { getInitialState } = await import('../server/src/store/initialState');
    const legacy = JSON.parse(JSON.stringify(getInitialState()));
    delete legacy.petCatalog;
    delete legacy.familiarCatalog;
    for (const c of Object.values(legacy.characters) as any[]) {
      delete c.pets;
      delete c.activePetIds;
    }
    for (const b of legacy.storyBeats) {
      delete b.familiars;
    }
    const migrated: any = migrateGameState(legacy);
    assert.ok(Array.isArray(migrated.petCatalog) && migrated.petCatalog.length >= 6, 'migrateGameState seeds petCatalog');
    assert.ok(Array.isArray(migrated.familiarCatalog) && migrated.familiarCatalog.length >= 10, 'migrateGameState seeds familiarCatalog');
    assert.ok(migrated.grimoire.some((s: any) => Boolean(s.summonSpec)), 'migrateGameState seeds elemental summon spells');
    for (const c of Object.values(migrated.characters) as any[]) {
      assert.ok(Array.isArray(c.pets), 'migrateGameState initializes ch.pets');
      assert.ok(Array.isArray(c.activePetIds), 'migrateGameState initializes ch.activePetIds');
    }
    for (const b of migrated.storyBeats) {
      assert.ok(Array.isArray(b.familiars), 'migrateGameState initializes beat.familiars');
    }
    console.log('ALL 51 PRODUCTION TEST SUITES PASSED!');
  }

  // =========================================================================
  // SUITE 52: Pet Management, Treats, Evolution, Rest & Single-Recipient Beat Unlocks
  // =========================================================================
  {
    console.log('--- Running Suite 52: Pet Lifecycle, Treats, Evolution, Rest & Beat Unlocks ---');
    const t2Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-s52-'));
    const { app: t2App } = await buildApp({
      dataDir: t2Dir,
      stateFile: path.join(t2Dir, 'state.json'),
      backupDir: path.join(t2Dir, 'backups'),
      dmPasscode: 'dm123',
    });
    await t2App.listen({ port: 0, host: '127.0.0.1' });
    const t2Url = `http://127.0.0.1:${(t2App.server.address() as AddressInfo).port}`;
    try {
      const dm = new CookieClient(t2Url);
      const p1 = new CookieClient(t2Url);
      const p2 = new CookieClient(t2Url);
      assert.strictEqual((await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' })).status, 200);
      await dm.action('session_control', { action: 'start' });

      await dm.action('dm_manage_invites', { subAction: 'add', email: 'p1_52@tower.gg', characterId: '__new__', characterName: 'Aria', race: 'Human', className: 'Warrior' });
      await dm.action('dm_manage_invites', { subAction: 'add', email: 'p2_52@tower.gg', characterId: '__new__', characterName: 'Bram', race: 'Human', className: 'Mage' });
      assert.strictEqual((await p1.post('/api/auth/login', { identifier: 'p1_52@tower.gg', password: 'play1234' })).status, 200);
      assert.strictEqual((await p2.post('/api/auth/login', { identifier: 'p2_52@tower.gg', password: 'play1234' })).status, 200);
      const s52Init = (await dm.get('/api/state')).data;
      const p1Id = s52Init.playerAccounts['p1_52@tower.gg'].characterId as string;
      const p2Id = s52Init.playerAccounts['p2_52@tower.gg'].characterId as string;

      // 1. Player cannot call dm_grant_pet (403)
      const pGrantForbidden = await p1.action('pet_action', {
        subAction: 'dm_grant_pet',
        characterId: p1Id,
        templateId: 'pet-ember-pup',
      });
      assert.strictEqual(pGrantForbidden.status, 403, 'Player must not grant pets');

      // DM grants 2 pets to Lv 1 Aria
      const g1 = await dm.action('pet_action', { subAction: 'dm_grant_pet', characterId: p1Id, templateId: 'pet-ember-pup', name: 'Blaze' });
      assert.strictEqual(g1.status, 200, 'DM grant pet 1 should succeed');
      const pet1Id = g1.data.pet.id as string;
      const g2 = await dm.action('pet_action', { subAction: 'dm_grant_pet', characterId: p1Id, templateId: 'pet-moss-tortoise', name: 'Shellby' });
      assert.strictEqual(g2.status, 200, 'DM grant pet 2 should succeed');
      const pet2Id = g2.data.pet.id as string;

      // Cross-player RBAC: Bram cannot command Aria's pet
      const spoofRename = await p2.action('pet_action', { subAction: 'rename', characterId: p1Id, petId: pet1Id, name: 'Stolen' });
      assert.strictEqual(spoofRename.status, 403, 'Cross-player pet_action must return 403');

      // Lv 1 cap = 1 active pet
      const act1 = await p1.action('pet_action', { subAction: 'set_active', petId: pet1Id, active: true });
      assert.strictEqual(act1.status, 200);
      const act2Blocked = await p1.action('pet_action', { subAction: 'set_active', petId: pet2Id, active: true });
      assert.strictEqual(act2Blocked.status, 400, 'Lv 1 Adventurer cannot activate 2nd pet');

      // Raise Aria to Lv 10 -> can activate 2nd pet
      await dm.action('update_character', { characterId: p1Id, updates: { level: 10 } });
      const act2Ok = await p1.action('pet_action', { subAction: 'set_active', petId: pet2Id, active: true });
      assert.strictEqual(act2Ok.status, 200, 'Lv 10 Adventurer can activate 2nd pet');

      // 2. Grant Treats & feed to reach Intimacy Lv 3
      const gtRes = await dm.action('pet_action', { subAction: 'dm_grant_treat', characterId: p1Id, treatId: 'treat-spirit-berry-tart', qty: 4 });
      assert.strictEqual(gtRes.status, 200);
      const stBeforeFeed = (await dm.get('/api/state')).data;
      const treatItem = stBeforeFeed.characters[p1Id].inventory.find((it: any) => it.category === 'treat');
      assert.ok(treatItem && treatItem.qty >= 4, 'Treat item must be in inventory');

      // Feed 2 Spirit Berry Tarts (+240 intimacy XP -> Intimacy Lv 3+)
      await p1.action('pet_action', { subAction: 'feed_treat', petId: pet1Id, itemId: treatItem.id });
      const feed2 = await p1.action('pet_action', { subAction: 'feed_treat', petId: pet1Id, itemId: treatItem.id });
      assert.strictEqual(feed2.status, 200);
      assert.ok(feed2.data.pet.intimacyLevel >= 3, 'Feeding treats must raise intimacyLevel to >= 3');

      // Evolve fails at Lv 1 (below Lv 10)
      const evoTooLow = await p1.action('pet_action', { subAction: 'evolve', petId: pet1Id });
      assert.strictEqual(evoTooLow.status, 400, 'Must reject evolution below Pet Lv 10');

      // grant_xp shares 100% XP to active pet, clamped at owner.level (10)
      const xpGrant = await dm.action('grant_xp', { characterId: p1Id, xp: 99999 });
      assert.strictEqual(xpGrant.status, 200);
      const stAfterXp = (await dm.get('/api/state')).data;
      const petAfterXp = stAfterXp.characters[p1Id].pets.find((p: any) => p.id === pet1Id);
      assert.strictEqual(petAfterXp.level, 10, 'Active pet must auto-level via grant_xp and clamp at owner.level (10)');
      const preEvoMaxHp = petAfterXp.maxHp;

      // Evolve succeeds at Lv 10 + Intimacy 3 -> Stage 1 (Awakened)
      const evoOk = await p1.action('pet_action', { subAction: 'evolve', petId: pet1Id });
      assert.strictEqual(evoOk.status, 200, 'Evolution Stage 1 must succeed at Lv 10 + Intimacy 3');
      assert.strictEqual(evoOk.data.pet.evolutionStage, 1);
      assert.ok(evoOk.data.pet.maxHp > preEvoMaxHp, 'Awakened evolution must scale stats');
      assert.ok(evoOk.data.pet.spells.length >= 2, 'Awakened evolution must unlock 2nd spell');

      // Stage 2 rejected below Lv 35 + Intimacy 6
      const evo2TooLow = await p1.action('pet_action', { subAction: 'evolve', petId: pet1Id });
      assert.strictEqual(evo2TooLow.status, 400, 'Stage 2 evolution must reject below Lv 35 + Intimacy 6');

      // 3. Rest recovery & out-of-combat potion revive on fainted pet
      // Faint pet1 via DM update or direct helper? Let's test via DM update_character pets array
      const curPets = (await dm.get('/api/state')).data.characters[p1Id].pets;
      curPets[0].hp = 0;
      curPets[0].mp = 0;
      curPets[0].fainted = true;
      await dm.action('update_character', { characterId: p1Id, updates: { pets: curPets } });
      const shortRest = await p1.action('rest_action', { subAction: 'short_rest' });
      assert.strictEqual(shortRest.status, 200);
      const petAfterShort = (await dm.get('/api/state')).data.characters[p1Id].pets.find((p: any) => p.id === pet1Id);
      assert.strictEqual(petAfterShort.fainted, false, 'Short rest must revive fainted pet');
      assert.ok(petAfterShort.hp >= Math.ceil(petAfterShort.maxHp * 0.5), 'Short rest restores >= 50% HP');

      const longRest = await p1.action('rest_action', { subAction: 'long_rest' });
      assert.strictEqual(longRest.status, 200);
      const petAfterLong = (await dm.get('/api/state')).data.characters[p1Id].pets.find((p: any) => p.id === pet1Id);
      assert.strictEqual(petAfterLong.hp, petAfterLong.maxHp, 'Long rest restores 100% HP');
      assert.strictEqual(petAfterLong.mp, petAfterLong.maxMp, 'Long rest restores 100% MP');

      // Out-of-combat potion revive on fainted pet
      const petsForPotion = (await dm.get('/api/state')).data.characters[p1Id].pets;
      petsForPotion[0].hp = 0;
      petsForPotion[0].fainted = true;
      await dm.action('update_character', { characterId: p1Id, updates: { pets: petsForPotion } });
      const potionItem = (await dm.get('/api/state')).data.characters[p1Id].inventory.find((it: any) => Number(it.healHp || 0) > 0);
      assert.ok(potionItem, 'Starter character should have a healing potion');
      const potRes = await p1.action('pet_action', { subAction: 'use_potion_on_pet', petId: pet1Id, itemId: potionItem.id });
      assert.strictEqual(potRes.status, 200, 'Out-of-combat potion must revive fainted pet');
      assert.strictEqual(potRes.data.pet.fainted, false);
      assert.ok(potRes.data.pet.hp > 0);

      // 4. Single-recipient BeatUnlockReward { kind: 'pet', recipientCharacterId: p2Id }
      const p1PetsBeforeBeat = (await dm.get('/api/state')).data.characters[p1Id].pets.length;
      const p2PetsBeforeBeat = (await dm.get('/api/state')).data.characters[p2Id].pets.length;
      const beatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        beatType: 'narration',
        title: '1F • Stray Fox Encounter',
        floor: 1,
        presentNow: true,
        completionUnlocks: [
          {
            id: 'unlock-fox-1',
            kind: 'pet',
            petTemplateId: 'pet-umbra-kit',
            petName: 'Shadow',
            recipientCharacterId: p2Id,
            label: 'Umbra Fox Pet',
          },
        ],
      });
      assert.strictEqual(beatRes.status, 200);
      const resolveBeat = await dm.action('story_action', {
        subAction: 'set_status',
        beatId: beatRes.data.beat.id,
        status: 'resolved',
      });
      assert.strictEqual(resolveBeat.status, 200);
      const stAfterBeat = (await dm.get('/api/state')).data;
      assert.strictEqual(stAfterBeat.characters[p1Id].pets.length, p1PetsBeforeBeat, 'Non-recipient Adventurer must NOT receive single-recipient Pet unlock');
      assert.strictEqual(stAfterBeat.characters[p2Id].pets.length, p2PetsBeforeBeat + 1, 'DM-designated recipient Adventurer must receive 1 Pet');

      console.log('ALL 52 PRODUCTION TEST SUITES PASSED!');
    } finally {
      await t2App.close();
      fs.rmSync(t2Dir, { recursive: true, force: true });
    }
  }

  // =========================================================================
  // SUITE 53: Pet Auto-Deployment, Familiar Summoning, Initiative Integrity & RBAC Masking
  // =========================================================================
  {
    console.log('--- Running Suite 53: Pet Auto-Deploy, Summoning, Initiative & Masking ---');
    const t3Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-s53-'));
    const { app: t3App } = await buildApp({
      dataDir: t3Dir,
      stateFile: path.join(t3Dir, 'state.json'),
      backupDir: path.join(t3Dir, 'backups'),
      dmPasscode: 'dm123',
    });
    await t3App.listen({ port: 0, host: '127.0.0.1' });
    const t3Url = `http://127.0.0.1:${(t3App.server.address() as AddressInfo).port}`;
    try {
      const dm = new CookieClient(t3Url);
      const p1 = new CookieClient(t3Url);
      assert.strictEqual((await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' })).status, 200);
      await dm.action('session_control', { action: 'start' });

      await dm.action('dm_manage_invites', { subAction: 'add', email: 'p1_53@tower.gg', characterId: '__new__', characterName: 'Lyra', race: 'Human', className: 'Mage' });
      assert.strictEqual((await p1.post('/api/auth/login', { identifier: 'p1_53@tower.gg', password: 'play1234' })).status, 200);
      const sInit = (await dm.get('/api/state')).data;
      const p1Id = sInit.playerAccounts['p1_53@tower.gg'].characterId as string;

      // Grant 2 pets to Lyra (1 awake active, 1 fainted active at Lv 10)
      await dm.action('update_character', { characterId: p1Id, updates: { level: 10, mp: 40, maxMp: 40 } });
      const g1 = await dm.action('pet_action', { subAction: 'dm_grant_pet', characterId: p1Id, templateId: 'pet-ember-pup', name: 'Ember' });
      const g2 = await dm.action('pet_action', { subAction: 'dm_grant_pet', characterId: p1Id, templateId: 'pet-moss-tortoise', name: 'Moss' });
      const pet1Id = g1.data.pet.id as string;
      const pet2Id = g2.data.pet.id as string;
      const petsCopy = (await dm.get('/api/state')).data.characters[p1Id].pets;
      petsCopy.find((p: any) => p.id === pet2Id).hp = 0;
      petsCopy.find((p: any) => p.id === pet2Id).fainted = true;
      await dm.action('update_character', { characterId: p1Id, updates: { pets: petsCopy } });

      // Teach Lyra Summon Ember Sprite
      const learnRes = await p1.action('spell_action', { subAction: 'learn', spellId: 'sp-summon-ember-sprite' });
      assert.strictEqual(learnRes.status, 200, 'Player must be able to learn Summon Ember Sprite');

      // Create combat beat with a monster that has a Summon Skill
      const beatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        beatType: 'combat',
        title: '1F • Familiar Test Arena',
        floor: 1,
        presentNow: true,
        encounters: [
          {
            name: 'Goblin Shaman',
            maxHp: 40,
            ac: 12,
            dr: 0,
            floor: 1,
            rangeSpaces: 4,
            attackFormula: '1d20+4',
            damageFormula: '1d6+2',
            skills: [
              {
                id: 'sk-summon-imp',
                name: 'Call Bone Imp',
                damageFormula: '0',
                attackBonus: 0,
                baseUsesPerCombat: 3,
                maxUsesPerCombat: 3,
                usesRemaining: 3,
                summonSpec: { familiarTemplateId: 'fam-bone-imp', durationRounds: 2 },
              },
            ],
          },
        ],
      });
      assert.strictEqual(beatRes.status, 200);
      const beatId = beatRes.data.beat.id as string;

      // Roll initiative for the beat -> deploys awake Pet (Ember), skips fainted Pet (Moss)
      const rollRes = await dm.action('initiative_action', { subAction: 'roll_all', beatId });
      assert.strictEqual(rollRes.status, 200);
      const stAfterRoll = (await dm.get('/api/state')).data;
      const beatAfterRoll = stAfterRoll.storyBeats.find((b: any) => b.id === beatId);
      const petTok = beatAfterRoll.arena.tokens.find((t: any) => t.id === pet1Id);
      const faintedTok = beatAfterRoll.arena.tokens.find((t: any) => t.id === pet2Id);
      assert.ok(petTok && petTok.type === 'pet', 'Awake active Pet must auto-deploy onto beat arena');
      assert.strictEqual(faintedTok, undefined, 'Fainted Pet must NOT deploy onto beat arena');
      const playerTok = beatAfterRoll.arena.tokens.find((t: any) => t.id === p1Id);
      assert.notStrictEqual(`${petTok.x},${petTok.y}`, `${playerTok.x},${playerTok.y}`, 'Pet must not stack on owner tile');
      assert.ok(stAfterRoll.combat.combatants.some((c: any) => c.id === pet1Id && c.type === 'pet'), 'Deployed Pet must be in initiative');

      // Set Lyra as active turn
      const lyraComb = stAfterRoll.combat.combatants.find((c: any) => c.id === p1Id);
      await dm.action('initiative_action', { subAction: 'set_initiative', combatantId: p1Id, initiative: 90 });
      // Ensure turnIndex points to Lyra
      while ((await dm.get('/api/state')).data.combat.combatants[(await dm.get('/api/state')).data.combat.turnIndex]?.id !== p1Id) {
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }

      // Casting Summon Spell onto occupied tile (owner's own tile) returns 400 and preserves MP & hasCastSpellThisTurn
      const mpBeforeFail = (await dm.get('/api/state')).data.characters[p1Id].mp;
      const badSummon = await p1.action('spell_action', {
        subAction: 'cast',
        spellId: 'sp-summon-ember-sprite',
        beatId,
        targetX: playerTok.x,
        targetY: playerTok.y,
      });
      assert.strictEqual(badSummon.status, 400, 'Summoning onto occupied tile must return 400');
      const stAfterBad = (await dm.get('/api/state')).data;
      assert.strictEqual(stAfterBad.characters[p1Id].mp, mpBeforeFail, 'Failed summon must NOT deduct MP');

      // Find an open tile adjacent to Lyra
      const openX = Math.max(0, Math.min(19, playerTok.x + (petTok.x === playerTok.x + 1 ? -1 : 1)));
      const openY = playerTok.y;
      const goodSummon = await p1.action('spell_action', {
        subAction: 'cast',
        spellId: 'sp-summon-ember-sprite',
        beatId,
        targetX: openX,
        targetY: openY,
      });
      assert.strictEqual(goodSummon.status, 200, 'Valid summon spell must succeed');
      const fam1Id = goodSummon.data.familiar.id as string;
      const stAfterSummon = (await dm.get('/api/state')).data;
      assert.strictEqual(
        stAfterSummon.combat.combatants[stAfterSummon.combat.turnIndex]?.id,
        p1Id,
        'Inserting summoned Familiar must preserve active turn combatant',
      );
      assert.ok(stAfterSummon.combat.combatants.some((c: any) => c.id === fam1Id && c.type === 'familiar'), 'Summoned Familiar must be in combat.combatants');

      // Below Lv 10 cap = 1 familiar: drop Lyra to Lv 5 and reset cast flag -> 2nd summon must return 400
      await dm.action('update_character', { characterId: p1Id, updates: { level: 5 } });
      await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      while ((await dm.get('/api/state')).data.combat.combatants[(await dm.get('/api/state')).data.combat.turnIndex]?.id !== p1Id) {
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const open2X = Math.max(0, Math.min(19, playerTok.x));
      const open2Y = Math.max(0, Math.min(19, playerTok.y - 1));
      const capBlocked = await p1.action('spell_action', {
        subAction: 'cast',
        spellId: 'sp-summon-ember-sprite',
        beatId,
        targetX: open2X,
        targetY: open2Y,
      });
      assert.strictEqual(capBlocked.status, 400, 'Lv 5 Adventurer cannot exceed 1 active Familiar');

      // Monster Summon Skill spawns Enemy Familiar (masked for player, full for DM)
      const monTok = beatAfterRoll.arena.tokens.find((t: any) => t.type === 'monster');
      const monSummon = await dm.action('monster_attack', {
        monsterId: monTok.id,
        targetCharacterId: p1Id,
        skillId: 'sk-summon-imp',
        forceAction: true,
      });
      assert.strictEqual(monSummon.status, 200, 'Monster Summon Skill must spawn Enemy Familiar');
      const enemyFamId = monSummon.data.familiar.id as string;
      const playerView = (await p1.get('/api/state')).data;
      const playerBeat = playerView.storyBeats.find((b: any) => b.id === beatId);
      const maskedEnemyFam = (playerBeat.familiars || []).find((f: any) => f.id === enemyFamId);
      assert.ok(maskedEnemyFam, 'Enemy familiar must be visible to player');
      assert.strictEqual(maskedEnemyFam.hp, null, 'Unobserved Enemy Familiar exact HP must be masked for players');
      assert.ok(typeof maskedEnemyFam.hpPct === 'number', 'Enemy Familiar hpPct must be exposed');
      const dmView = (await dm.get('/api/state')).data;
      const dmEnemyFam = (dmView.storyBeats.find((b: any) => b.id === beatId).familiars || []).find((f: any) => f.id === enemyFamId);
      assert.ok(Number(dmEnemyFam.hp) > 0, 'DM must see exact Enemy Familiar HP');

      // Advance turns until Enemy Familiar (duration 2 rounds) expires cleanly
      for (let step = 0; step < 25; step++) {
        const curSt = (await dm.get('/api/state')).data;
        const curBeat = curSt.storyBeats.find((b: any) => b.id === beatId);
        if (!(curBeat.familiars || []).some((f: any) => f.id === enemyFamId)) break;
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const stAfterExpiry = (await dm.get('/api/state')).data;
      const beatAfterExpiry = stAfterExpiry.storyBeats.find((b: any) => b.id === beatId);
      assert.ok(!(beatAfterExpiry.familiars || []).some((f: any) => f.id === enemyFamId), 'Expired Familiar must despawn from beat.familiars');
      assert.ok(!stAfterExpiry.combat.combatants.some((c: any) => c.id === enemyFamId), 'Expired Familiar must despawn from combat.combatants');

      console.log('ALL 53 PRODUCTION TEST SUITES PASSED!');
    } finally {
      await t3App.close();
      fs.rmSync(t3Dir, { recursive: true, force: true });
    }
  }

  // =========================================================================
  // SUITE 54: Companion Combat, Direct AC/DR, Owner Retreat, Taming, Ally Heals & Familiar AI
  // =========================================================================
  {
    console.log('--- Running Suite 54: Companion Combat, Direct AC/DR, Owner Retreat, Taming & Familiar AI ---');
    const t4Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-s54-'));
    const { app: t4App } = await buildApp({
      dataDir: t4Dir,
      stateFile: path.join(t4Dir, 'state.json'),
      backupDir: path.join(t4Dir, 'backups'),
      dmPasscode: 'dm123',
    });
    await t4App.listen({ port: 0, host: '127.0.0.1' });
    const t4Url = `http://127.0.0.1:${(t4App.server.address() as AddressInfo).port}`;
    try {
      const dm = new CookieClient(t4Url);
      const p1 = new CookieClient(t4Url);
      const p2 = new CookieClient(t4Url);
      assert.strictEqual((await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' })).status, 200);
      await dm.action('session_control', { action: 'start' });

      await dm.action('dm_manage_invites', { subAction: 'add', email: 'p1_54@tower.gg', characterId: '__new__', characterName: 'Aria', race: 'Human', className: 'Mage' });
      await dm.action('dm_manage_invites', { subAction: 'add', email: 'p2_54@tower.gg', characterId: '__new__', characterName: 'Bram', race: 'Human', className: 'Warrior' });
      assert.strictEqual((await p1.post('/api/auth/login', { identifier: 'p1_54@tower.gg', password: 'play1234' })).status, 200);
      assert.strictEqual((await p2.post('/api/auth/login', { identifier: 'p2_54@tower.gg', password: 'play1234' })).status, 200);
      const sInit = (await dm.get('/api/state')).data;
      const p1Id = sInit.playerAccounts['p1_54@tower.gg'].characterId as string;
      const p2Id = sInit.playerAccounts['p2_54@tower.gg'].characterId as string;

      // Give Aria high MP, Mending Light, Summon Ember Sprite, a Pet, and Celestial Nectar Treats
      await dm.action('update_character', { characterId: p1Id, updates: { level: 5, mp: 50, maxMp: 50, hp: 40, maxHp: 40, stats: { STR: 12, AGI: 14, VIT: 12, INT: 16, PER: 30, LUCK: 30 } } });
      await dm.action('update_character', { characterId: p2Id, updates: { level: 5, hp: 40, maxHp: 40 } });
      await p1.action('spell_action', { subAction: 'learn', spellId: 'sp-summon-ember-sprite' });
      await p1.action('spell_action', { subAction: 'learn', spellId: 'sp-mending-light' });
      const gPet = await dm.action('pet_action', { subAction: 'dm_grant_pet', characterId: p1Id, templateId: 'pet-ember-pup', name: 'Flare' });
      const petId = gPet.data.pet.id as string;
      const gPet2 = await dm.action('pet_action', { subAction: 'dm_grant_pet', characterId: p2Id, templateId: 'pet-moss-tortoise', name: 'Pebble' });
      const pet2Id = gPet2.data.pet.id as string;
      await dm.action('pet_action', { subAction: 'dm_grant_treat', characterId: p1Id, treatId: 'treat-celestial-nectar', qty: 3 });

      // Create combat beat with a Dire Wolf (tamable) and a Boss (not tamable)
      const beatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        beatType: 'combat',
        title: '1F • Companion Combat Test',
        floor: 1,
        presentNow: true,
        encounters: [
          {
            name: 'Dire Wolf',
            maxHp: 30,
            ac: 10,
            dr: 0,
            floor: 1,
            rangeSpaces: 2,
            startX: 9,
            startY: 14,
            attackFormula: '1d20+6',
            damageFormula: '1d6+2',
            skills: [
              {
                id: 'sk-wolf-imp',
                name: 'Summon Bone Imp',
                damageFormula: '0',
                attackBonus: 0,
                baseUsesPerCombat: 2,
                maxUsesPerCombat: 2,
                usesRemaining: 2,
                summonSpec: { familiarTemplateId: 'fam-bone-imp', durationRounds: 4 },
              },
            ],
          },
          {
            name: 'Pig King Boardarius',
            maxHp: 100,
            ac: 12,
            dr: 0,
            floor: 1,
            iconId: 'boss',
            rangeSpaces: 2,
            startX: 11,
            startY: 14,
            attackFormula: '1d20+6',
            damageFormula: '1d6+2',
          },
        ],
      });
      const beatId = beatRes.data.beat.id as string;
      await dm.action('initiative_action', { subAction: 'roll_all', beatId });

      // 1. RBAC: Player cannot toggle_familiar_ai (403)
      const playerAiToggle = await p1.action('companion_combat_action', { subAction: 'toggle_familiar_ai', beatId, enabled: true });
      assert.strictEqual(playerAiToggle.status, 403, 'Player must not toggle familiar AI');

      // Place Dire Wolf & Boss & Aria close together; spawn an Enemy Familiar
      const st1 = (await dm.get('/api/state')).data;
      const b1 = st1.storyBeats.find((b: any) => b.id === beatId);
      const wolfTok = b1.arena.tokens.find((t: any) => t.type === 'monster' && t.name.includes('Dire Wolf'));
      const bossTok = b1.arena.tokens.find((t: any) => t.type === 'monster' && t.name.includes('Pig King'));
      const p1Tok = b1.arena.tokens.find((t: any) => t.id === p1Id);
      const petTok = b1.arena.tokens.find((t: any) => t.id === petId);
      await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: wolfTok.id, x: p1Tok.x, y: Math.max(0, p1Tok.y - 2) });
      await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: bossTok.id, x: Math.min(19, p1Tok.x + 2), y: Math.max(0, p1Tok.y - 2) });

      // Wolf summons Enemy Familiar (Bone Imp)
      const efRes = await dm.action('monster_attack', { monsterId: wolfTok.id, skillId: 'sk-wolf-imp', forceAction: true });
      assert.strictEqual(efRes.status, 200);
      const enemyFamId = efRes.data.familiar.id as string;

      // Advance to Flare (Aria's Pet) turn -> test RBAC (Bram gets 403, Aria succeeds)
      while ((await dm.get('/api/state')).data.combat.combatants[(await dm.get('/api/state')).data.combat.turnIndex]?.id !== petId) {
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const bramSpoofPet = await p2.action('companion_combat_action', { subAction: 'end_turn', beatId, companionId: petId });
      assert.strictEqual(bramSpoofPet.status, 403, 'Player B must get 403 commanding Player A Pet');
      const ariaSpoofEnemyFam = await p1.action('companion_combat_action', { subAction: 'attack', beatId, companionId: enemyFamId, targetId: p2Id, targetType: 'player' });
      assert.strictEqual(ariaSpoofEnemyFam.status, 403, 'Player must get 403 commanding Enemy Familiar');

      // 2. Direct AC/DR both ways:
      // 2a. Monster attacking Pet creates ZERO pendingReactions
      const monHitPet = await dm.action('monster_attack', {
        monsterId: wolfTok.id,
        targetCompanionId: petId,
        targetCompanionType: 'pet',
        forceAction: true,
      });
      assert.strictEqual(monHitPet.status, 200, 'Monster attacking Pet must succeed with direct AC/DR');
      assert.strictEqual((await dm.get('/api/state')).data.pendingReactions.length, 0, 'Monster hitting Pet must create ZERO pendingReactions');

      // 2b. Enemy Familiar attacking Adventurer in reactive mode creates ZERO pendingReactions
      await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: enemyFamId, x: Math.max(0, p1Tok.x - 1), y: Math.max(0, p1Tok.y - 1) });
      while ((await dm.get('/api/state')).data.combat.combatants[(await dm.get('/api/state')).data.combat.turnIndex]?.id !== enemyFamId) {
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const efAtkPlayer = await dm.action('companion_combat_action', {
        subAction: 'attack',
        beatId,
        companionId: enemyFamId,
        targetId: p1Id,
        targetType: 'player',
      });
      assert.strictEqual(efAtkPlayer.status, 200, 'DM Enemy Familiar attack on Adventurer must succeed');
      assert.strictEqual((await dm.get('/api/state')).data.pendingReactions.length, 0, 'Enemy Familiar hitting Adventurer must create ZERO pendingReactions');

      // 3. Ally heal spell (Mending Light, all_allies) heals living Ally Pet too
      const petsBeforeHeal = (await dm.get('/api/state')).data.characters[p1Id].pets;
      petsBeforeHeal.find((p: any) => p.id === petId).hp = 5;
      await dm.action('update_character', { characterId: p1Id, updates: { pets: petsBeforeHeal } });
      while ((await dm.get('/api/state')).data.combat.combatants[(await dm.get('/api/state')).data.combat.turnIndex]?.id !== p1Id) {
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const healAllRes = await p1.action('spell_action', { subAction: 'cast', spellId: 'sp-mending-light', beatId });
      assert.strictEqual(healAllRes.status, 200);
      const petAfterHeal = (await dm.get('/api/state')).data.characters[p1Id].pets.find((p: any) => p.id === petId);
      assert.ok(petAfterHeal.hp > 5, 'all_allies heal spell must also heal living Ally Pets');

      // 4. In-combat Taming: rejects Boss (400, treat kept), rejects > 30% HP (400, treat kept), succeeds at <= 30% HP
      const treatBeforeTame = (await dm.get('/api/state')).data.characters[p1Id].inventory.find((i: any) => i.category === 'treat');
      const qtyBeforeTame = treatBeforeTame.qty;
      await dm.action('update_monster', { monsterId: bossTok.id, hp: 10 }); // 10% HP boss
      const tameBoss = await p1.action('pet_action', { subAction: 'tame_monster', beatId, monsterId: bossTok.id, itemId: treatBeforeTame.id });
      assert.strictEqual(tameBoss.status, 400, 'Taming a Boss must return 400');
      assert.strictEqual((await dm.get('/api/state')).data.characters[p1Id].inventory.find((i: any) => i.id === treatBeforeTame.id).qty, qtyBeforeTame, 'Rejected Boss tame must keep Treat');

      const tameHealthy = await p1.action('pet_action', { subAction: 'tame_monster', beatId, monsterId: wolfTok.id, itemId: treatBeforeTame.id });
      assert.strictEqual(tameHealthy.status, 400, 'Taming a monster > 30% HP must return 400');
      assert.strictEqual((await dm.get('/api/state')).data.characters[p1Id].inventory.find((i: any) => i.id === treatBeforeTame.id).qty, qtyBeforeTame, 'Rejected >30% HP tame must keep Treat');

      // Drop Dire Wolf to 6/30 (20% HP) -> Aria has PER 30 (+10 mod) + Celestial Nectar (+8) vs DC 10 -> guaranteed pass!
      await dm.action('update_monster', { monsterId: wolfTok.id, hp: 6 });
      const tameOk = await p1.action('pet_action', { subAction: 'tame_monster', beatId, monsterId: wolfTok.id, itemId: treatBeforeTame.id });
      assert.strictEqual(tameOk.status, 200, `Taming weakened Dire Wolf must succeed (got ${JSON.stringify(tameOk.data)})`);
      assert.strictEqual(tameOk.data.tamed, true, 'High PER + Legendary Treat must tame Floor 1 Wolf');
      const stAfterTame = (await dm.get('/api/state')).data;
      assert.ok(stAfterTame.characters[p1Id].pets.some((p: any) => p.speciesName.includes('Dire Wolf')), 'Tamed monster must join owner pets');
      assert.ok(!(stAfterTame.storyBeats.find((b: any) => b.id === beatId).familiars || []).some((f: any) => f.summonerId === wolfTok.id), 'Tamed monster Enemy Familiars must despawn');

      // 5. Killing an Enemy Familiar awards 0 XP/Gold/Chests; Owner hitting 0 HP auto-retreats Pet (fainted === false)
      // Spawn a fresh Enemy Familiar from Boss via direct DM AI toggle test
      const bossSkills = [{ id: 'sk-boss-imp', name: 'Call Imp', damageFormula: '0', attackBonus: 0, baseUsesPerCombat: 2, maxUsesPerCombat: 2, usesRemaining: 2, summonSpec: { familiarTemplateId: 'fam-bone-imp', durationRounds: 4 } }];
      await dm.action('update_monster', { monsterId: bossTok.id, skills: bossSkills });
      const ef2Res = await dm.action('monster_attack', { monsterId: bossTok.id, skillId: 'sk-boss-imp', forceAction: true });
      assert.strictEqual(ef2Res.status, 200);
      const ef2Id = ef2Res.data.familiar.id as string;

      // Enable AI Familiars and verify Enemy Familiar auto-acts when its turn comes
      const aiOn = await dm.action('companion_combat_action', { subAction: 'toggle_familiar_ai', beatId, enabled: true });
      assert.strictEqual(aiOn.status, 200);

      // Kill ef2 via Aria's Pet Flare -> 0 XP/Gold/Chests
      const ariaXpBeforeEfKill = (await dm.get('/api/state')).data.characters[p1Id].xp;
      const ariaGoldBeforeEfKill = (await dm.get('/api/state')).data.characters[p1Id].currency.gold;
      // Put Flare adjacent to ef2 and damage ef2 to 1 HP
      const stBeforeEfKill = (await dm.get('/api/state')).data;
      const ef2Tok = stBeforeEfKill.storyBeats.find((b: any) => b.id === beatId).arena.tokens.find((t: any) => t.id === ef2Id);
      await dm.action('story_action', { subAction: 'move_beat_token', beatId, tokenId: petId, x: Math.max(0, ef2Tok.x - 1), y: ef2Tok.y });
      // Advance to Flare's turn
      while ((await dm.get('/api/state')).data.combat.combatants[(await dm.get('/api/state')).data.combat.turnIndex]?.id !== petId) {
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      // Kill ef2 with Flare's attack/spell (use DM force hit or pet attack repeatedly)
      const petKillEf = await p1.action('companion_combat_action', {
        subAction: 'attack',
        beatId,
        companionId: petId,
        targetId: ef2Id,
        targetType: 'familiar',
      });
      assert.strictEqual(petKillEf.status, 200);
      const stAfterEfAtk = (await dm.get('/api/state')).data;
      assert.strictEqual(stAfterEfAtk.characters[p1Id].xp, ariaXpBeforeEfKill, 'Enemy Familiar kill must award 0 XP');
      assert.strictEqual(stAfterEfAtk.characters[p1Id].currency.gold, ariaGoldBeforeEfKill, 'Enemy Familiar kill must award 0 Gold');

      // Owner (Bram) drops to 0 HP -> Bram's Pet Pebble auto-retreats (removed from arena & initiative, fainted === false)
      await dm.action('update_character', { characterId: p2Id, updates: { hp: 0 } });
      const stAfterOwnerDown = (await dm.get('/api/state')).data;
      const bAfterOwnerDown = stAfterOwnerDown.storyBeats.find((b: any) => b.id === beatId);
      assert.ok(!bAfterOwnerDown.arena.tokens.some((t: any) => t.id === pet2Id), 'Owner 0 HP must auto-retreat living Pet from arena');
      assert.ok(!stAfterOwnerDown.combat.combatants.some((c: any) => c.id === pet2Id), 'Owner 0 HP must remove living Pet from initiative');
      const pebbleAfter = stAfterOwnerDown.characters[p2Id].pets.find((p: any) => p.id === pet2Id);
      assert.strictEqual(pebbleAfter.fainted, false, 'Auto-retreated Pet must remain non-fainted');

      // Killing the last Monster (Boss) shares 100% kill XP to deployed non-fainted Pet (Flare) & triggers beat victory
      const flareXpBefore = (await dm.get('/api/state')).data.characters[p1Id].pets.find((p: any) => p.id === petId).xp;
      const killBoss = await dm.action('inflict_damage', {
        monsterId: bossTok.id,
        attackerId: p1Id,
        attackerName: 'Aria',
        rawDamage: 500,
        damageType: 'Fire',
        includeStatMod: false,
      });
      assert.strictEqual(killBoss.status, 200);
      const stVictory = (await dm.get('/api/state')).data;
      const beatVictory = stVictory.storyBeats.find((b: any) => b.id === beatId);
      assert.strictEqual(beatVictory.status, 'resolved', 'Defeating last monster must trigger beat victory');
      assert.strictEqual((beatVictory.familiars || []).length, 0, 'Beat victory must clear all remaining familiars');
      const flareAfter = stVictory.characters[p1Id].pets.find((p: any) => p.id === petId);
      assert.ok(flareAfter.xp > flareXpBefore || flareAfter.level > 1, 'Deployed non-fainted Pet must receive monster kill XP');

      console.log('ALL 54 PRODUCTION TEST SUITES PASSED!');
    } finally {
      await t4App.close();
      fs.rmSync(t4Dir, { recursive: true, force: true });
    }
  }

  // =========================================================================
  // SUITE 55: Final Review Fix Pass (Critical #1-2 & Important #1-6)
  // =========================================================================
  {
    console.log('--- Running Suite 55: Final Review Fix Pass Regressions ---');
    const t5Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tower-s55-'));
    const { app: t5App } = await buildApp({
      dataDir: t5Dir,
      stateFile: path.join(t5Dir, 'state.json'),
      backupDir: path.join(t5Dir, 'backups'),
      dmPasscode: 'dm123',
    });
    await t5App.listen({ port: 0, host: '127.0.0.1' });
    const t5Url = `http://127.0.0.1:${(t5App.server.address() as AddressInfo).port}`;
    try {
      const dm = new CookieClient(t5Url);
      const p1 = new CookieClient(t5Url);
      assert.strictEqual((await dm.post('/api/auth/login', { identifier: 'admin', password: 'dm123' })).status, 200);
      await dm.action('session_control', { action: 'start' });
      await dm.action('dm_manage_invites', { subAction: 'add', email: 'p1_55@tower.gg', characterId: '__new__', characterName: 'Kira', race: 'Human', className: 'Mage' });
      assert.strictEqual((await p1.post('/api/auth/login', { identifier: 'p1_55@tower.gg', password: 'play1234' })).status, 200);
      const p1Id = (await dm.get('/api/state')).data.playerAccounts['p1_55@tower.gg'].characterId as string;

      // Critical #1: Buying Honeyed Fang Biscuit from Merchant preserves treatIntimacyXp: 70, treatTameBonus: 2, treatHealHp: 12
      await dm.action('update_character', { characterId: p1Id, updates: { currency: { gold: 200, manaStones: 5 }, mp: 40, maxMp: 40, hp: 40, maxHp: 40 } });
      await dm.action('settlement_action', { subAction: 'dm_add_resident', settlementId: 'settlement-primary', name: 'Milo', role: 'merchant' });
      const buyRes = await p1.action('settlement_action', { subAction: 'buy_from_merchant', settlementId: 'settlement-primary', itemId: 'shop-honeyed-biscuit' });
      assert.strictEqual(buyRes.status, 200, 'Buying Honeyed Fang Biscuit must succeed');
      const boughtTreat = (await dm.get('/api/state')).data.characters[p1Id].inventory.find((it: any) => it.name === 'Honeyed Fang Biscuit');
      assert.ok(boughtTreat, 'Bought treat must exist in inventory');
      assert.strictEqual(boughtTreat.treatIntimacyXp, 70, 'Bought treat must preserve treatIntimacyXp=70');
      assert.strictEqual(boughtTreat.treatTameBonus, 2, 'Bought treat must preserve treatTameBonus=2');
      assert.strictEqual(boughtTreat.treatHealHp, 12, 'Bought treat must preserve treatHealHp=12');

      // Setup Pet + Combat Beat for Critical #2 and Important #1-4
      const gPet = await dm.action('pet_action', { subAction: 'dm_grant_pet', characterId: p1Id, templateId: 'pet-ember-pup', name: 'Spark' });
      const petId = gPet.data.pet.id as string;
      const beatRes = await dm.action('story_action', {
        subAction: 'add_beat',
        beatType: 'combat',
        title: '10F • Fix Pass Arena',
        floor: 10,
        presentNow: true,
        encounters: [
          {
            name: 'Shaman Mob',
            maxHp: 50,
            ac: 10,
            dr: 0,
            floor: 10,
            rangeSpaces: 3,
            startX: 9,
            startY: 15,
            attackArea: 'around_1',
            attackFormula: '1d20+8',
            damageFormula: '1d6+2',
            skills: [
              {
                id: 'sk-shaman-imp',
                name: 'Call Imp',
                damageFormula: '0',
                attackBonus: 0,
                baseUsesPerCombat: 5,
                maxUsesPerCombat: 5,
                usesRemaining: 5,
                summonSpec: { familiarTemplateId: 'fam-bone-imp', durationRounds: 3 },
              },
              {
                id: 'sk-tail-imp',
                name: 'Call Brief Imp',
                damageFormula: '0',
                attackBonus: 0,
                baseUsesPerCombat: 2,
                maxUsesPerCombat: 2,
                usesRemaining: 2,
                summonSpec: { familiarTemplateId: 'fam-bone-imp', durationRounds: 1 },
              },
              {
                id: 'sk-ranged-bolt',
                name: 'Ranged Hex Bolt',
                damageFormula: '1d6+2',
                attackBonus: 8,
                rangeSpaces: 6,
                baseUsesPerCombat: 3,
                maxUsesPerCombat: 3,
                usesRemaining: 3,
              },
            ],
          },
        ],
      });
      const beatId = beatRes.data.beat.id as string;
      await dm.action('initiative_action', { subAction: 'roll_all', beatId });

      // Critical #2: Companion cast_spell with missing targetId on damage spell returns 400 WITHOUT spending MP
      for (let guard = 0; guard < 12; guard++) {
        const stCur = (await dm.get('/api/state')).data;
        if (stCur.combat.combatants[stCur.combat.turnIndex]?.id === petId) break;
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const petBeforeBadSpell = (await dm.get('/api/state')).data.characters[p1Id].pets.find((p: any) => p.id === petId);
      const mpBefore = petBeforeBadSpell.mp;
      const badCompSpell = await p1.action('companion_combat_action', {
        subAction: 'cast_spell',
        beatId,
        companionId: petId,
        spellId: petBeforeBadSpell.spells[0].id,
      });
      assert.strictEqual(badCompSpell.status, 400, 'Damage spell without targetId must return 400');
      const petAfterBadSpell = (await dm.get('/api/state')).data.characters[p1Id].pets.find((p: any) => p.id === petId);
      assert.strictEqual(petAfterBadSpell.mp, mpBefore, 'Failed companion cast_spell must NOT spend MP');

      // Important #1 & #4: Spawn Enemy Familiar; player can target it with spell_action; DM removing monster despawns it
      const monTok = (await dm.get('/api/state')).data.storyBeats.find((b: any) => b.id === beatId).arena.tokens.find((t: any) => t.type === 'monster');
      const efRes = await dm.action('monster_attack', { monsterId: monTok.id, skillId: 'sk-shaman-imp', forceAction: true });
      assert.strictEqual(efRes.status, 200);
      const efId = efRes.data.familiar.id as string;

      // Put Kira on turn and cast Ember Spark at Enemy Familiar
      for (let guard = 0; guard < 12; guard++) {
        const stCur = (await dm.get('/api/state')).data;
        if (stCur.combat.combatants[stCur.combat.turnIndex]?.id === p1Id) break;
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const spHitFam = await p1.action('spell_action', {
        subAction: 'cast',
        spellId: 'sp-ember-spark',
        beatId,
        targetCompanionId: efId,
        targetCompanionType: 'familiar',
      });
      assert.strictEqual(spHitFam.status, 200, 'Player spell_action must be able to target Enemy Familiar directly');

      // P1 Regression: Melee-base monster (rangeSpaces: 1) using a ranged skill (rangeSpaces: 6) on a Pet 4 spaces away must succeed
      await dm.action('update_monster', { monsterId: monTok.id, rangeSpaces: 1 });
      const beatForRange = (await dm.get('/api/state')).data.storyBeats.find((b: any) => b.id === beatId);
      const petTokPos = beatForRange.arena.tokens.find((t: any) => t.id === petId);
      await dm.action('story_action', {
        subAction: 'move_token',
        beatId,
        tokenId: monTok.id,
        x: Math.max(0, petTokPos.x),
        y: Math.max(0, petTokPos.y - 4),
      });
      const rangedSkillOnPetRes = await dm.action('monster_attack', {
        monsterId: monTok.id,
        skillId: 'sk-ranged-bolt',
        targetCompanionId: petId,
        targetCompanionType: 'pet',
      });
      assert.strictEqual(rangedSkillOnPetRes.status, 200, `Ranged monster skill must honor skill.rangeSpaces against companions: ${JSON.stringify(rangedSkillOnPetRes.data)}`);

      // Important #3: all_allies buff (Mending Light regen) applies to living Ally Pet & ticks down on Pet turn
      await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      for (let guard = 0; guard < 12; guard++) {
        const stCur = (await dm.get('/api/state')).data;
        if (stCur.combat.combatants[stCur.combat.turnIndex]?.id === p1Id) break;
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      await p1.action('spell_action', { subAction: 'cast', spellId: 'sp-mending-light', beatId });
      const petWithBuff = (await dm.get('/api/state')).data.characters[p1Id].pets.find((p: any) => p.id === petId);
      assert.ok((petWithBuff.activeEffects || []).some((e: any) => e.kind === 'regen'), 'all_allies buff must apply to living Ally Pet');

      // Important #2: Tail Familiar expiration increments combat.round (bump monster to 10F for cap=2)
      await dm.action('update_monster', { monsterId: monTok.id, floor: 10 });
      const efTailRes = await dm.action('monster_attack', { monsterId: monTok.id, skillId: 'sk-tail-imp', forceAction: true });
      assert.strictEqual(efTailRes.status, 200);
      const efTailId = efTailRes.data.familiar.id as string;
      await dm.action('initiative_action', { subAction: 'set_initiative', combatantId: efTailId, initiative: -5 });
      const stBeforeTail = (await dm.get('/api/state')).data;
      const combList = stBeforeTail.combat.combatants;
      assert.strictEqual(combList[combList.length - 1].id, efTailId, 'Tail familiar must be last in turn order');
      // Advance until just before tail familiar (checking live combatants list in case an earlier familiar expired)
      for (let guard = 0; guard < 12; guard++) {
        const stCur = (await dm.get('/api/state')).data;
        const curList = stCur.combat.combatants;
        if (curList[stCur.combat.turnIndex + 1]?.id === efTailId) break;
        await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      }
      const roundBeforeTailExpiry = (await dm.get('/api/state')).data.combat.round;
      await dm.action('initiative_action', { subAction: 'next_turn', beatId });
      const stAfterTailExpiry = (await dm.get('/api/state')).data;
      assert.strictEqual(stAfterTailExpiry.combat.round, roundBeforeTailExpiry + 1, 'Tail Familiar expiring on its turn must increment combat.round');

      // Important #4: DM killing monster via update_monster despawns its Enemy Familiars
      const ef3Res = await dm.action('monster_attack', { monsterId: monTok.id, skillId: 'sk-shaman-imp', forceAction: true });
      assert.strictEqual(ef3Res.status, 200);
      const ef3Id = ef3Res.data.familiar.id as string;
      await dm.action('update_monster', { monsterId: monTok.id, hp: 0 });
      const stAfterDmKill = (await dm.get('/api/state')).data;
      assert.ok(!(stAfterDmKill.storyBeats.find((b: any) => b.id === beatId).familiars || []).some((f: any) => f.id === ef3Id), 'DM killing monster must despawn its Enemy Familiars');

      console.log('ALL 55 PRODUCTION TEST SUITES PASSED!');
    } finally {
      await t5App.close();
      fs.rmSync(t5Dir, { recursive: true, force: true });
    }
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
