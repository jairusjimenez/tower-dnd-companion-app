# Exploration Beat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add first-class `exploration` beats (`beatType: 'exploration'`) with an interactive SVG Point-Crawl Map, Party-Together server-rolled travel (Pace, Party Roles, Threat, Weather), node interactions, and Tiered Ambush Resolution (inline turn-based Skirmish vs. linked 2D Combat Beat).

**Architecture:** Extend `StoryBeat` in `shared/types.ts` with `exploration?: ExplorationBeatState | null` and `returnToBeatId?: string | null`, audit `beatType !== 'narration'` checks so peaceful exploration never locks stats/gear or impersonates combat, add a procedural/AI trail crafter (`explorationCrafter.ts`) + `exploration_action` handler (`explorationActions.ts`) + player fog masking (`filterState.ts`), and render `ExplorationBeatView` inside `BeatDetailView` alongside a 6th `🧭 Exploration` Beat Composer preset in `DmStoryTab`.

**Tech Stack:** TypeScript, Fastify, React 18, Vite, SVG, `tsx` integration test runner (`tests/integration.test.ts`).

**Spec:** [docs/superpowers/specs/2026-12-02-exploration-beat-design.md](../specs/2026-12-02-exploration-beat-design.md)

## Global Constraints
- Terminology: always refer to players as **Adventurers** (never `Climbers`) in all user-facing copy.
- React hooks (`useState`, `useEffect`, `useMemo`, `useRef`) must always stay above any early `if (!state) return null;` returns.
- Windows PowerShell 5.1 shell: chain commands with `;`, never `&&`.
- Never lock character stats or equipment during peaceful exploration (`isStatsAndEquipmentLocked` / `isPartyInCombat` must return `false` for `beatType === 'exploration'`).
- Never leak unrevealed node details (`kind`, `title`, `description`, `dmNote`, `encounterSpecs`, `chestTier`, `npc`) to `role === 'player'` in `filterStateForRole`.
- Never stall the table on AFK players: DM can advance movement or resolve a Skirmish round at any time without waiting for all player votes.
- All 41 existing production test suites must continue to pass at every task boundary.

## Review Focus
1. **Unrevealed-node secret leak:** A player reading `GET /api/state` must receive `kind: 'unknown'`, `title: 'Unexplored Waypoint'`, empty `description`, and zero `dmNote`/`encounterSpecs`/`chestTier`/`npc` on every `!node.revealed` node (pinned in Task 2).
2. **AFK player deadlock in travel or skirmish:** Calling `travel_to_node` as DM with 0 player votes, or `skirmish_resolve_round` as DM while a living Adventurer has not chosen, must succeed cleanly (unpicked Adventurer defaults to `defend`) (pinned in Tasks 3 & 4).
3. **Forced March non-lethal stamina cost:** Taking `Forced March` at `0 MP` and `1 HP` must clamp character HP at `1` (never dropping a character to `0 HP` outside combat) (pinned in Task 3).
4. **Combat Beat lock bypass attempt:** Attempting `vote_move`, `travel_to_node`, or `inspect_landmark` while `pendingHighThreatAmbush` or an unresolved `linkedCombatBeatId` is active must return HTTP `400` (pinned in Task 4).
5. **Threat loop prevention after High-Threat victory:** Resolving a linked Combat Beat when `exploration.threat >= 75` must automatically mark the node `resolved = true` and drop `threat` by `-25` so subsequent ambushes do not stay permanently locked in High Threat (pinned in Task 4).

---

### Task 1: Shared Exploration Contracts & `beatType` Combat-Only Audit

**Files:**
- Modify: `shared/types.ts` (around line 864)
- Modify: `shared/rules.ts` (around lines 212–235)
- Modify: `shared/index.ts` (ensure new types/helpers re-exported)
- Modify: `server/src/actions/combat/combatVictory.ts:30`, `server/src/actions/combat/encounterCatalogActions.ts:113-114`, `server/src/actions/combat/initiativeAndDice.ts:110`, `server/src/actions/combat/monsterActions.ts:207`, `server/src/actions/itemActions.ts:1002`, `server/src/actions/storyActions.ts:1021,1051,2322`, `server/src/routes/auth.ts:810,962`, `server/src/services/aiDm.ts:22`
- Modify: `client/src/components/modals/CombatClashModal.tsx:184`, `client/src/components/modals/ConsumableConfirmModal.tsx:81`, `client/src/components/modals/StoryBeatFinishedModal.tsx:49`, `client/src/components/modals/TurnNotificationModal.tsx:37`, `client/src/components/player/PlayerStatsTab.tsx:931`
- Test: `tests/integration.test.ts` (Suite 42 setup)

**Interfaces:**
- Produces in `shared/types.ts`:
  - `ExplorationPace = 'cautious' | 'normal' | 'forced'`
  - `ExplorationRole = 'scout' | 'navigator' | 'forager' | 'rearguard'`
  - `ExplorationNodeKind = 'origin' | 'destination' | 'landmark' | 'npc' | 'camp' | 'chest' | 'hazard' | 'ambush' | 'crossroads' | 'unknown'`
  - `ExplorationNode`, `ExplorationEdge`, `ExplorationSkirmishEnemy`, `ExplorationSkirmishChoice`, `ExplorationSkirmishState`, `ExplorationLogEntry`, `ExplorationBeatState`
  - `StoryBeat.beatType?: 'narration' | 'combat' | 'exploration'`
  - `StoryBeat.returnToBeatId?: string | null`
  - `StoryBeat.exploration?: ExplorationBeatState | null`
- Produces in `shared/rules.ts`:
  - `isCombatBeat(beat?: { beatType?: string | null }): boolean` (returns `(beat?.beatType ?? 'combat') === 'combat'`)
  - Updated `isStatsAndEquipmentLocked` & `isPartyInCombat` so `exploration` beats never lock stats/equipment unless a living monster stands in an active `combat` beat.

- [ ] **Step 1: Write the failing test in `tests/integration.test.ts`**
  Add the start of Suite 42 verifying `isCombatBeat({ beatType: 'exploration' }) === false` and `isStatsAndEquipmentLocked({ session: { status: 'active' }, storyBeats: [{ presented: true, status: 'active', beatType: 'exploration' }] }) === false`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `cd d:\Antigravity\dnd-vtt; npm test` (with `BypassSandbox: true`).
  Expected: FAIL (`isCombatBeat` not defined / `isStatsAndEquipmentLocked` returns `true`).
- [ ] **Step 3: Implement shared contracts & `isCombatBeat` audit**
  Add the Exploration interfaces to `shared/types.ts`, export `isCombatBeat` in `shared/rules.ts` (and `shared/index.ts`), update `isStatsAndEquipmentLocked` to require `isCombatBeat(b)`, and replace all 15 `beatType !== 'narration'` / `beatType === 'narration'` combat guards listed in **Files** with `isCombatBeat(...)` / `!isCombatBeat(...)`.
- [ ] **Step 4: Run typecheck, build, and tests**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build` and `npm test` (`BypassSandbox: true`).
  Expected: Build exits `0` and all 41+ suites pass.
- [ ] **Step 5: Commit**
  ```powershell
  cd d:\Antigravity\dnd-vtt; git add shared/ server/ client/ tests/; git commit -m "feat(exploration): add shared types and combat-only beatType audit"
  ```

---

### Task 2: Procedural Exploration Trail Crafter, `add_beat` Support & Player Masking

**Files:**
- Create: `server/src/services/explorationCrafter.ts`
- Modify: `server/src/services/beatCrafter.ts` (add `'exploration'` to `BeatPresetId` & `resolvePresetAndBeatType`)
- Modify: `server/src/actions/storyActions.ts` (`manifest_beat_draft`, `add_beat`, `update_beat`)
- Modify: `server/src/store/filterState.ts` (mask `!node.revealed` nodes for `role === 'player'`)
- Test: `tests/integration.test.ts` (Suite 42 creation & masking assertions)

**Interfaces:**
- Consumes: `ExplorationBeatState`, `ExplorationNode`, `ExplorationEdge` (`shared/types.ts`).
- Produces in `server/src/services/explorationCrafter.ts`:
  - `manifestExplorationBeat(opts: { prompt: string; floor: number; biome?: string; originLabel?: string; destinationLabel?: string; nodeCount?: number; bestiary: BestiaryEntry[]; npcs: NpcEntry[] }): Promise<{ exploration: ExplorationBeatState; title: string; narration: string; xpReward: number; usedAi: boolean }>`
  - Generates 5–10 connected nodes (`x`/`y` in `0..100` with guaranteed non-overlapping spacing), 1 `origin`, 1 `destination`, at least 1 `landmark` or `npc`, 1 `camp` or `chest`, and 1–2 `crossroads`/`ambush`/`hazard` nodes, plus biome-matched `weather`.
- Produces in `server/src/store/filterState.ts`:
  - `maskExplorationForRole(exp: ExplorationBeatState, role: UserRole): ExplorationBeatState`

- [ ] **Step 1: Write the failing tests in Suite 42 (`tests/integration.test.ts`)**
  Test:
  1. DM calls `story_action` `manifest_beat_draft` with `preset: 'exploration'`, `floor: 2`, `originLabel: 'Ashgate'`, `destinationLabel: 'Obsidian Gate'`, `nodeCount: 7`, then `add_beat` with `beatType: 'exploration'` and `exploration`. Assert `status === 200`, `nodes.length === 7`, `currentNodeId` equals origin node, and `origin.revealed === true` while distant unvisited nodes have `revealed === false`.
  2. **Review Focus #1:** Player calls `GET /api/state`. Assert every node with `!revealed` has `kind === 'unknown'`, `title === 'Unexplored Waypoint'`, `description === ''`, and `dmNote`, `encounterSpecs`, `chestTier`, `npc` are all `undefined`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `cd d:\Antigravity\dnd-vtt; npm test` (`BypassSandbox: true`).
  Expected: FAIL (`beatType: 'exploration'` coerced to `'combat'` or `exploration` missing).
- [ ] **Step 3: Implement `explorationCrafter.ts`, wire `beatCrafter.ts` & `storyActions.ts`, and add `maskExplorationForRole` in `filterState.ts`**
  Ensure `add_beat` and `update_beat` accept `beatType: 'exploration'` and preserve `beat.exploration` without creating a 20×20 monster arena.
- [ ] **Step 4: Run build & tests**
  Run: `cd d:\Antigravity\dnd-vtt; npm run build` and `npm test` (`BypassSandbox: true`).
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```powershell
  cd d:\Antigravity\dnd-vtt; git add server/ tests/; git commit -m "feat(exploration): add trail crafter, add_beat support, and player fog masking"
  ```

---

### Task 3: Server Exploration Movement, Pace, Roles, Threat & Node Interactions

**Files:**
- Create: `server/src/actions/explorationActions.ts`
- Modify: `server/src/actions/index.ts` (register `'exploration_action': explorationAction`)
- Test: `tests/integration.test.ts` (Suite 42 travel & node interaction assertions)

**Interfaces:**
- Consumes: `ExplorationBeatState`, `ExplorationPace`, `ExplorationRole` (`shared/types.ts`); `applyIncomingDamageToCharacter`, `recalculateCharacterAcAndDr`, `syncCharacterDerived`, `grantXpToCharacter`, `recordChronicleEvent`, `pushSystemToast` (`server/src/services/gameHelpers.ts`); `payoutBeatChestLoot` (`shared/index.ts`).
- Produces in `server/src/actions/explorationActions.ts`:
  - `export function explorationAction(ctx: ActionRequestContext, payload: Record<string, unknown>): ActionResult`
  - Sub-actions in this task: `set_pace`, `set_role`, `vote_move`, `travel_to_node`, `inspect_landmark`, `resolve_hazard`, `camp_rest`, `open_node_chest`, `talk_node_npc`, `recruit_node_npc`, `complete_journey`, `update_node`.

- [ ] **Step 1: Write the failing tests in Suite 42 (`tests/integration.test.ts`)**
  Test:
  1. `set_pace` (`'cautious'`, `'forced'`) and `set_role` (`'scout'`, `'navigator'`, `'forager'`, `'rearguard'`).
  2. **Review Focus #3 (Non-lethal Forced March):** Set hero to `mp: 0, hp: 1`, set pace `'forced'`, DM calls `travel_to_node` to an adjacent safe/crossroads node. Assert `hp === 1` (never `0`).
  3. **Review Focus #2 (AFK no-deadlock travel):** DM calls `travel_to_node` with `0` player votes; assert `status === 200` and `currentNodeId` advances. Also test player `vote_move` auto-advancing when all living Adventurers agree on the same adjacent node.
  4. `inspect_landmark` (single roll per node, sets `resolved = true`), `resolve_hazard` (single roll, minor damage on fail, clears hazard), `camp_rest` (restores `50%` HP/MP, clears debuffs, reduces Threat by `15`, blocks 2nd use on same camp node with `400`), `open_node_chest`, `recruit_node_npc` (adds resident to active settlement), and `complete_journey` (at destination, awards `beat.xpReward` and sets `beat.status = 'resolved'`).
- [ ] **Step 2: Run test to verify it fails**
  Run: `cd d:\Antigravity\dnd-vtt; npm test` (`BypassSandbox: true`).
  Expected: FAIL (`Unknown action type: exploration_action`).
- [ ] **Step 3: Implement `explorationActions.ts` and register `exploration_action` in `server/src/actions/index.ts`**
  Implement Pace/Role/Edge-danger/Threat math, Scout adjacent-node reveal roll (`1d20 + PER + Pace` vs `DC 11 + floor`), Forager roll (`35% + LUCK * 4%`), and all node interaction handlers per the spec.
- [ ] **Step 4: Run build & tests**
  Run: `cd d:\Antigravity\dnd-vtt; npm run build` and `npm test` (`BypassSandbox: true`).
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```powershell
  cd d:\Antigravity\dnd-vtt; git add server/ tests/; git commit -m "feat(exploration): add server travel, pace/roles/threat, and node interactions"
  ```

---

### Task 4: Server Tiered Ambush Engine — Inline Skirmish & Linked Combat Beat Handoff

**Files:**
- Modify: `server/src/actions/explorationActions.ts`
- Modify: `server/src/actions/combat/combatVictory.ts` (hook linked Exploration node resolution + `-25` Threat on victory)
- Modify: `server/src/actions/storyActions.ts` (`set_status` `'resolved'` / `'failed'` hook for `beat.returnToBeatId`)
- Test: `tests/integration.test.ts` (Suite 42 skirmish & high-threat combat beat assertions)

**Interfaces:**
- Produces in `server/src/actions/explorationActions.ts`:
  - `evaluateAmbushTier(state: GameState, beat: StoryBeat, node: ExplorationNode, enemies: BeatEncounterSpec[]): 'skirmish' | 'combat_beat'`
  - Sub-actions: `skirmish_choose`, `skirmish_resolve_round`, `skirmish_escalate`, `launch_ambush_beat`, `downgrade_ambush`, `dismiss_ambush`, `return_to_exploration`
  - Hook helper: `syncLinkedExplorationOnCombatEnd(ctx: ActionRequestContext, combatBeat: StoryBeat, outcome: 'resolved' | 'failed'): void`

- [ ] **Step 1: Write the failing tests in Suite 42 (`tests/integration.test.ts`)**
  Test:
  1. **Low-Threat Skirmish:** Trigger an ambush node with 2 low-HP Goblins (`totalHp < partyMaxHp * 0.65`, `threat < 75`). Assert `activeSkirmish` is created (`status: 'active'`).
  2. **Review Focus #2 (AFK Skirmish resolve) & Majority Run:** Player picks `attack` (or `spell`); DM calls `skirmish_resolve_round` cleanly even if another living Adventurer didn't pick (defaults to `defend`). Then test majority `run` vote succeeding and returning `currentNodeId` to `previousNodeId` (`status: 'fled'`, `+10` Threat).
  3. **Skirmish Escalate:** Re-enter skirmish, damage an enemy, DM calls `skirmish_escalate`. Assert a linked `combat` beat is created (`returnToBeatId === expBeat.id`) and spawned monster HP carries over the damaged HP.
  4. **High-Threat Ambush & Lockout (Review Focus #4 & #5):** Set `threat = 80` and enter an ambush node. Assert `pendingHighThreatAmbush` is set, and player `vote_move` / `inspect_landmark` returns `400`. DM calls `launch_ambush_beat` (flips `expBeat.presented = false`, `combatBeat.presented = true`, grants Rearguard `+3` initiative). Resolve the Combat Beat (`set_status` `'resolved'`) and assert parent Exploration node is `resolved === true` and `threat` dropped by `25`. Test `return_to_exploration` flipping `presented` back.
- [ ] **Step 2: Run test to verify it fails**
  Run: `cd d:\Antigravity\dnd-vtt; npm test` (`BypassSandbox: true`).
  Expected: FAIL (`activeSkirmish` / `launch_ambush_beat` not implemented).
- [ ] **Step 3: Implement `evaluateAmbushTier`, Skirmish round & flee engine, escalation/launch/downgrade/return handlers, and `syncLinkedExplorationOnCombatEnd`**
- [ ] **Step 4: Run build & tests**
  Run: `cd d:\Antigravity\dnd-vtt; npm run build` and `npm test` (`BypassSandbox: true`).
  Expected: PASS.
- [ ] **Step 5: Commit**
  ```powershell
  cd d:\Antigravity\dnd-vtt; git add server/ tests/; git commit -m "feat(exploration): add tiered skirmish engine and linked combat beat handoff"
  ```

---

### Task 5: Client Interactive SVG Point-Crawl Map, Skirmish Panel & Beat Integration

**Files:**
- Create: `client/src/components/exploration/ExplorationMapSvg.tsx`
- Create: `client/src/components/exploration/ExplorationSkirmishPanel.tsx`
- Create: `client/src/components/exploration/ExplorationBeatView.tsx`
- Create: `client/src/styles/modules/exploration-beat.css`
- Modify: `client/src/styles/index.css` (import `./modules/exploration-beat.css`)
- Modify: `client/src/components/arena/BeatDetailView.tsx` (render `ExplorationBeatView` when `beat.beatType === 'exploration'`, and **🧭 Return to Journey** button when `beat.returnToBeatId` is set)
- Modify: `client/src/components/modals/StoryBeatFinishedModal.tsx` (add **🧭 Return to Journey** button when `beat.returnToBeatId` is set)

**Interfaces:**
- Consumes: `ExplorationBeatState`, `ExplorationNode`, `ExplorationSkirmishState` (`@shared/index`), `useVtt()` (`sendAction`, `setActiveBeatDetailId`, `setActiveNpcDialogue`).
- Produces: `<ExplorationBeatView beat={beat} isDm={isDm} onClose={...} />`, `<ExplorationMapSvg ... />`, `<ExplorationSkirmishPanel ... />`.

- [ ] **Step 1: Create `ExplorationMapSvg.tsx` and `ExplorationSkirmishPanel.tsx`**
  - `ExplorationMapSvg.tsx`: responsive SVG (`viewBox="0 0 800 440"`), `>= 44px` node tap targets, dashed vs solid trails, fogged `?` icons for `!revealed` (with DM "Show Secrets" eye toggle), pulsing gold party marker, vote count badges, click handler dispatching `vote_move` (player) or `travel_to_node` (DM).
  - `ExplorationSkirmishPanel.tsx`: enemy HP cards, per-Adventurer **Attack / Spell / Defend / Run** controls, round log, and DM **Resolve Round** + **Escalate to Tactical Arena** buttons.
- [ ] **Step 2: Create `ExplorationBeatView.tsx` and `exploration-beat.css`**
  - Travel HUD bar (Origin → Destination, Weather chip, Threat Gauge `0–100`, Pace selector, Role selector).
  - Bottom Context Card switching between Active Skirmish, Pending High-Threat Ambush (DM Launch / Downgrade / Dismiss), and Current Node Actions (Inspect Landmark, Resolve Hazard, Talk/Recruit NPC, Campfire Short Rest, Open Chest, Complete Journey).
  - Mobile-clean layout at `375px` (`0` horizontal overflow, `>= 36px` touch buttons).
- [ ] **Step 3: Wire `ExplorationBeatView` and `returnToBeatId` into `BeatDetailView.tsx`, `StoryBeatFinishedModal.tsx`, and `styles/index.css`**
- [ ] **Step 4: Run client typecheck and build**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`.
  Expected: Exits `0` with zero TypeScript errors.
- [ ] **Step 5: Commit**
  ```powershell
  cd d:\Antigravity\dnd-vtt; git add client/; git commit -m "feat(exploration): add interactive SVG point-crawl map and skirmish HUD"
  ```

---

### Task 6: DM Beat Composer `🧭 Exploration` Preset & Live Node Editor

**Files:**
- Modify: `client/src/components/dm/DmStoryTab.tsx` (add `'exploration'` to `BeatPresetId`, `beatType`, `BEAT_PRESETS`, Manifest Trail inputs, inline node editor, and `EXPLORATION` tag on Beats list)

**Interfaces:**
- Consumes: `story_action` (`manifest_beat_draft` with `preset: 'exploration'`, `add_beat` with `beatType: 'exploration'`, `exploration`).

- [ ] **Step 1: Add `'exploration'` preset & Origin / Destination / Node Count (`5–10`) fields to `DmStoryTab.tsx`**
- [ ] **Step 2: Render Manifest Trail node preview & inline node editor (edit title, kind, ambushTierOverride, encounterSpecs, checkDc) when `beatType === 'exploration'`**
- [ ] **Step 3: Update Beats list badges to display `EXPLORATION` tag (teal/emerald) and node progress (`visited/total nodes`)**
- [ ] **Step 4: Run client typecheck and build**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`.
  Expected: Exits `0` with zero TypeScript errors.
- [ ] **Step 5: Commit**
  ```powershell
  cd d:\Antigravity\dnd-vtt; git add client/src/components/dm/DmStoryTab.tsx; git commit -m "feat(exploration): add Exploration preset and trail editor to DM Beat Composer"
  ```

---

### Task 7: End-to-End Verification, Suite 42 Verification & Live Demo Server Restart

**Files:**
- Verify: `tests/integration.test.ts` (`ALL 42 PRODUCTION TEST SUITES PASSED!`)

- [ ] **Step 1: Run full typecheck & production build**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`.
  Expected: Exits `0`.
- [ ] **Step 2: Run full integration test suite**
  Run: `cd d:\Antigravity\dnd-vtt; npm test` (`BypassSandbox: true`).
  Expected: `ALL 42 PRODUCTION TEST SUITES PASSED!`.
- [ ] **Step 3: Restart live demo server and spot-check in browser**
  Kill any active demo daemon, start `start-settlement-demo.ps1`, and verify an Exploration Beat can be created, traveled, skirmished, and escalated cleanly on both desktop and `375px` mobile.
