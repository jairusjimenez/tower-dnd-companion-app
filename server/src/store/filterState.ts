import {
  DEFAULT_FAMILIAR_CATALOG,
  PASSIVE_SKILL_POOL,
  computeSegmentedBarTicks,
  getPartyFloor,
  getPassiveOddsForFloor,
  type ActiveFamiliar,
  type ExplorationBeatState,
  type ExplorationNode,
  type FilteredGameState,
  type GameState,
  type Monster,
  type PlayerAccountRecord,
  type SanitizedPlayerAccount,
  type UserRole,
} from '../../../shared';

export function computeMonsterHealthTier(hp: number | null, maxHp: number | null): string {
  const cur = Number(hp ?? 0);
  const max = Number(maxHp ?? 0);
  const pct = max > 0 ? cur / max : 0;
  if (cur <= 0) return 'Defeated';
  if (pct <= 0.3) return 'Critical';
  if (pct <= 0.65) return 'Bloodied';
  return 'Healthy';
}

export function maskMonsterForRole(
  mon: Monster,
  state: GameState,
  role: UserRole,
  characterId: string | null = null,
): Monster {
  const healthTier = computeMonsterHealthTier(mon.hp, mon.maxHp);
  const hpPct =
    mon.maxHp && mon.maxHp > 0
      ? Math.max(0, Math.min(100, Math.round((Number(mon.hp ?? 0) / Number(mon.maxHp)) * 100)))
      : 0;
  const hpBarTicks = computeSegmentedBarTicks(Number(mon.maxHp ?? 0), 'monster');
  if (role === 'dm') {
    return { ...mon, healthTier, hpPct, hpBarTicks, observedByViewer: true };
  }
  const hasObserved = Boolean(
    characterId && state.characters?.[characterId]?.observedMonsterIds?.includes(mon.id),
  );
  if (hasObserved) {
    return { ...mon, healthTier, hpPct, hpBarTicks, observedByViewer: true };
  }
  return {
    ...mon,
    hp: null,
    maxHp: null,
    ac: 0,
    dr: 0,
    attackFormula: '',
    damageFormula: '',
    skills: [],
    healthTier: 'Unknown',
    hpPct,
    hpBarTicks,
    observedByViewer: false,
  };
}

export function maskFamiliarForRole(
  fam: ActiveFamiliar,
  state: GameState,
  role: UserRole,
  characterId: string | null = null,
): ActiveFamiliar {
  const healthTier = computeMonsterHealthTier(fam.hp, fam.maxHp);
  const hpPct =
    fam.maxHp && fam.maxHp > 0
      ? Math.max(0, Math.min(100, Math.round((Number(fam.hp ?? 0) / Number(fam.maxHp)) * 100)))
      : 0;
  const hpBarTicks = computeSegmentedBarTicks(Number(fam.maxHp ?? 0), 'monster');
  if (role === 'dm' || fam.faction === 'ally') {
    return { ...fam, healthTier, hpPct, hpBarTicks, observedByViewer: true };
  }
  const hasObserved = Boolean(
    characterId && state.characters?.[characterId]?.observedMonsterIds?.includes(fam.id),
  );
  if (hasObserved) {
    return { ...fam, healthTier, hpPct, hpBarTicks, observedByViewer: true };
  }
  return {
    ...fam,
    hp: null,
    maxHp: null,
    ac: 0,
    dr: 0,
    attackBonus: 0,
    damageDice: '',
    spells: [],
    healthTier: 'Unknown',
    hpPct,
    hpBarTicks,
    observedByViewer: false,
  };
}

export function sanitizeAccounts(
  accountsMap: Record<string, PlayerAccountRecord> | undefined,
): Record<string, SanitizedPlayerAccount> {
  const clean: Record<string, SanitizedPlayerAccount> = {};
  for (const [email, acc] of Object.entries(accountsMap || {})) {
    clean[email] = {
      id: acc.id,
      email: acc.email,
      username: acc.username,
      characterId: acc.characterId,
      activated: Boolean(acc.activated),
      invitedAt: acc.invitedAt,
      lastLoginAt: acc.lastLoginAt,
    };
  }
  return clean;
}

export function maskExplorationForRole(
  exp: ExplorationBeatState,
  role: UserRole,
): ExplorationBeatState {
  if (role === 'dm') return exp;

  const revealedSet = new Set(
    (exp.nodes || []).filter((n) => Boolean(n.revealed)).map((n) => n.id),
  );

  const maskedNodes: ExplorationNode[] = (exp.nodes || []).map((node) => {
    if (!node.revealed) {
      return {
        id: node.id,
        x: node.x,
        y: node.y,
        kind: 'unknown',
        title: 'Unexplored Waypoint',
        description: '',
        visited: Boolean(node.visited),
        revealed: false,
        resolved: Boolean(node.resolved),
      };
    }
    const { dmNote: _dmNote, ...revealedSafeNode } = node;
    return revealedSafeNode;
  });

  const maskedEdges = (exp.edges || []).map((edge) => {
    if (!revealedSet.has(edge.from) || !revealedSet.has(edge.to)) {
      const { label: _label, ...rest } = edge;
      return rest;
    }
    return edge;
  });

  return {
    ...exp,
    nodes: maskedNodes,
    edges: maskedEdges,
    pendingHighThreatAmbush: exp.pendingHighThreatAmbush
      ? {
          nodeId: exp.pendingHighThreatAmbush.nodeId,
          title: exp.pendingHighThreatAmbush.title,
          threatReason: exp.pendingHighThreatAmbush.threatReason,
          linkedCombatBeatId: exp.pendingHighThreatAmbush.linkedCombatBeatId ?? null,
          enemies: [],
        }
      : null,
  };
}

export function filterStateForRole(
  srcState: GameState,
  role: UserRole,
  characterId: string | null = null,
): FilteredGameState {
  const isDm = role === 'dm';
  const fogSet = new Set(srcState.map?.fog || []);
  const observedSet = new Set(
    !isDm && characterId ? srcState.characters?.[characterId]?.observedMonsterIds || [] : [],
  );
  const deadMonsterIds = new Set(
    (srcState.monsters || []).filter((m) => Number(m.hp) <= 0).map((m) => m.id),
  );

  const filteredTokens = (srcState.map?.tokens || [])
    .filter((tok) => {
      if (tok.type === 'monster' && deadMonsterIds.has(tok.id)) return false;
      if (isDm) return true;
      if (tok.hiddenFromPlayers) return false;
      if (tok.type !== 'player' && fogSet.has(`${tok.x},${tok.y}`)) return false;
      return true;
    })
    .map((tok) => (!isDm && tok.type === 'monster' && !observedSet.has(tok.id) ? { ...tok, hp: null, maxHp: null } : tok));

  const filteredMonsters = (srcState.monsters || [])
    .filter((m) => {
      if (isDm) return true;
      if (m.hiddenFromPlayers) return false;
      const tok = (srcState.map?.tokens || []).find((t) => t.id === m.id);
      if (tok && fogSet.has(`${tok.x},${tok.y}`)) return false;
      return true;
    })
    .map((m) => maskMonsterForRole(m, srcState, role, characterId));

  const filteredCombatants = (srcState.combat?.combatants || []).filter(
    (c) => isDm || !c.hiddenFromPlayers,
  );
  const filteredMessages = (srcState.systemMessages || []).filter(
    (m) => isDm || m.target === 'all' || !m.target || m.target === characterId,
  );
  const filteredReactions = (srcState.pendingReactions || []).filter(
    (r) => isDm || !characterId || r.targetCharacterId === characterId,
  );
  const lastResolvedClash =
    srcState.lastResolvedClash &&
    (isDm || !characterId || srcState.lastResolvedClash.targetCharacterId === characterId)
      ? srcState.lastResolvedClash
      : null;
  const recentMonsterDefeats = (srcState.recentMonsterDefeats || []).filter(
    (d) => isDm || (Boolean(characterId) && d.killerCharacterId === characterId),
  );
  const hiddenMonsterIds = new Set(
    (srcState.monsters || []).filter((m) => m.hiddenFromPlayers).map((m) => m.id),
  );
  const recentArenaFx = (srcState.recentArenaFx || []).filter((fx) => {
    if (isDm) return true;
    if (fx.attackerId && hiddenMonsterIds.has(fx.attackerId)) return false;
    if (fx.targetId && hiddenMonsterIds.has(fx.targetId)) return false;
    return true;
  });

  return {
    version: srcState.version,
    schemaVersion: srcState.schemaVersion,
    session: srcState.session,
    mechanics: srcState.mechanics,
    passiveGacha: {
      odds: getPassiveOddsForFloor(
        Number(characterId ? srcState.characters?.[characterId]?.currentFloor : 0) || getPartyFloor(srcState),
      ),
      pool: PASSIVE_SKILL_POOL,
    },
    grimoire: srcState.grimoire || [],
    deities: srcState.deities || [],
    characters: srcState.characters,
    playerAccounts: sanitizeAccounts(srcState.playerAccounts),
    dmAccount: {
      email: srcState.dmAccount?.email || 'jairusjimenez@live.com',
      username: srcState.dmAccount?.username || '',
      activated: Boolean(srcState.dmAccount?.activated),
    },
    monsters: filteredMonsters,
    pendingReactions: filteredReactions,
    lastResolvedClash,
    recentMonsterDefeats,
    recentArenaFx,
    bestiary: isDm ? srcState.bestiary : [],
    petCatalog: srcState.petCatalog || [],
    familiarCatalog: srcState.familiarCatalog || [],
    npcRoster: isDm ? srcState.npcRoster || [] : [],
    treasureCatalog: isDm ? srcState.treasureCatalog || [] : [],
    chestCatalog: isDm ? srcState.chestCatalog : undefined,
    map: {
      ...srcState.map,
      tokens: filteredTokens,
    },
    combat: {
      ...srcState.combat,
      combatants: filteredCombatants,
    },
    notes: {
      dmPrivate: isDm ? srcState.notes?.dmPrivate : null,
      sharedQuests: srcState.notes?.sharedQuests || '',
    },
    storyBeats: (srcState.storyBeats || [])
      .filter((b) => isDm || b.presented)
      .map((b) => {
        const arena = b.arena || { cols: 20, rows: 20, biome: 'obsidian', terrain: [], tokens: [], chests: [] };
        const arenaTokens = (arena.tokens || [])
          .filter((t) => {
            if (t.type === 'monster' && deadMonsterIds.has(t.id)) return false;
            return isDm || !t.hiddenFromPlayers;
          })
          .map((t) => {
            if (!isDm && t.type === 'monster' && !observedSet.has(t.id)) {
              return { ...t, hp: null, maxHp: null };
            }
            if (!isDm && t.type === 'familiar' && t.faction === 'enemy' && !observedSet.has(t.id)) {
              return { ...t, hp: null, maxHp: null };
            }
            return t;
          });
        const arenaChests = (arena.chests || []).map((c) =>
          !isDm && c.kind === 'mimic' ? { ...c, kind: 'standard' as const, mimicTriggered: undefined } : c,
        );
        const filteredFamiliars = (b.familiars || []).map((f) =>
          maskFamiliarForRole(f, srcState, role, characterId),
        );
        const mapped = {
          ...b,
          familiars: filteredFamiliars,
          arena: { ...arena, tokens: arenaTokens, chests: arenaChests },
          ...(b.exploration ? { exploration: maskExplorationForRole(b.exploration, role) } : {}),
        };
        return isDm ? mapped : { ...mapped, dmSecret: null };
      }),
    plannedSessions: isDm ? srcState.plannedSessions || [] : [],
    systemMessages: filteredMessages,
    combatLog: srcState.combatLog || [],
    playerHistory: srcState.playerHistory || [],
    rollLog: (srcState.rollLog || []).filter((r) => isDm || !r.isSecret),
    currentSessionNumber: srcState.currentSessionNumber || 1,
    sessionChronicle: isDm ? srcState.sessionChronicle || [] : [],
    sessionRecaps: isDm ? srcState.sessionRecaps || [] : [],
    chronicleIntegrations: isDm
      ? {
          geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
          webhookConfigured: Boolean(process.env.GOOGLE_DOC_WEBHOOK_URL),
          defaultModel: process.env.GEMINI_CHRONICLE_MODEL || 'gemini-4-hydrogen',
          targetDocUrl: 'https://docs.google.com/document/d/1uBWEitKlPfFP_Z5tmSYKqRzuForlwv1tgnnS6lyAK6U/edit',
          targetFolderUrl: 'https://drive.google.com/drive/folders/1fY8URu1zmJKB6sKNtDza-V0fNsGdFRNW?usp=sharing',
        }
      : undefined,
    settlements: (srcState.settlements || [])
      .filter((s, idx) => isDm || idx === 0 || s.allowVisitors)
      .map((s) => {
        if (isDm || s.activeCutscene?.status !== 'staged') return s;
        const stagedVisitorId = s.activeCutscene.visitorId;
        return {
          ...s,
          activeCutscene: null,
          eventVisitors: (s.eventVisitors || []).filter((v) => v.id !== stagedVisitorId),
        };
      }),
    unlockedJobs: (srcState.unlockedJobs || []).filter(
      (j) => isDm || (j.unlocked !== false && (!j.exclusiveToCharacterId || j.exclusiveToCharacterId === characterId)),
    ),
    customJobs: (srcState.customJobs || []).filter(
      (j) => isDm || (j.unlocked !== false && (!j.exclusiveToCharacterId || j.exclusiveToCharacterId === characterId)),
    ),
    mainQuests: srcState.mainQuests || [],
    activeMainQuestId: srcState.activeMainQuestId ?? null,
  };
}
