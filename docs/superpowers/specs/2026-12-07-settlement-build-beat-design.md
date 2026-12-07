# Settlement Build Beat Design (Approach 1)

**Date:** 2026-12-07  
**Project:** The Tower — DnD Companion App (`dnd-vtt`)  
**Status:** Draft for Approval

---

## 1. Intent & Why

In Chapter 1 (*The Start of the Beginning*), the Adventurers arrive on Floor 1 after a brutal tutorial. Monsters roam at night, so before they can explore the surrounding area, the DM tasks them with founding their first base:

- **Gather Materials** nearby (risking level-1 mob ambushes)
- **Prioritize & Build** Phase 1 structures (**Circular Wall**, **Resting Station**, **Religion Spot – Deity of Choice**)
- **Defend** the starting camp against level-1 mobs
- Earn **Participation XP** based on their actions
- Finish Phase 1 to establish a real persistent **Settlement** in the **Towns** tab and unlock the next story phase

Right now, the app has a persistent Towns/Settlements system (`forge`, `alchemy_lab`, `arcane_study`, `inn`, `shrine` funded by Gold + Mana Stones), and three Story Beat types (`narration`, `combat`, `exploration`), but no playable Gather / Build / Defend beat loop, no **Circular Wall** structure, and no **Deity of Choice** dedication when building a Shrine.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. Add a 4th first-class Story Beat type: **`settlement_build`** (*Settlement Build*), playable on mobile and desktop for both DM and Adventurers.
2. Integrate seamlessly with **Session Generator** so pasted Google Doc notes like `GATHER MATERIALS / Settlement Creation / CREATE A CIRCULAR WALL / CREATE A RESTING STATION / CREATE A RELIGION SPOT - DEITY OF CHOICE` automatically skim into a `settlement_build` outline item and craft its exact structure blueprint.
3. Deliver the full interactive round loop:
   - **Priority Vote** across unfinished structures (plus **Deity of Choice** vote for the Religion Spot).
   - **Role Split each round:** **Gather Materials**, **Build Structure**, or **Defend Camp** (each Adventurer picks 1 role per round).
   - **Quick Clash + Optional Full Battle:** Level-1 mob ambushes and camp raids resolve fast inline with Defender shielding, *plus* a one-click DM **"Launch Tactical Skirmish"** button that drops into a full battlemap Combat Beat (`returnToBeatId`) and returns cleanly after victory.
   - **Participation XP:** Every Adventurer earns XP based on their Gather / Build / Defend / Skirmish contributions.
4. Sync completed Phase 1 projects directly into a real persistent **`Settlement`** in the **Towns** tab, adding:
   - New **`wall`** (*Circular Wall*) building type (`SettlementBuildingType`), rendered as a protective palisade/wall ring on `SettlementMapCanvas` and shown in DM/Player Town views.
   - **`dedicatedDeityId`** on `Settlement` so the Religion Spot (Shrine) remembers and displays the party's chosen Deity and works immediately on Floor 1.
   - Camp-tier usability for **Resting Station (`inn`)** (50% HP/MP camp rest without an Innkeeper; full HP/MP + Temp HP once an Innkeeper is recruited) and **Religion Spot (`shrine`)** (can pledge & pray to the dedicated Deity without an Oracle; bonus Favor once an Oracle is recruited).

### Non-Goals (Deferred to Part 2)
- Open-order 4-exploration hub gating ("complete all 4 explorations in any order to unlock next chapter") and automatic Job/Class unlocks (`Warrior`, `Healer`) or Merchant/Blacksmith NPC unlocks. (Those will plug cleanly into the existing Session Outline + Exploration system in a separate follow-up design.)
- Multi-currency split raw materials (separate Wood, Stone, Iron, Rope inventories). A single **"Building Materials"** pool keeps rounds brisk and prevents deadlocks.

### Anti-Goals
- **No dead turns:** Choosing Build when materials are `0` must automatically fall back to scavenging `+1` Material instead of wasting an Adventurer's turn.
- **No accidental level-1 TPK from quick clashes:** Inline quick-clash ambush damage is light (`1d4`–`1d6`, reduced/negated by Defenders and Circular Wall) and clamped to leave Adventurers at `>= 1 HP` unless the DM launches a full tactical skirmish.
- **No regressions** in existing Narration, Combat, Exploration, Towns/Settlements, or Session Generator flows (all 43 existing integration test suites must remain green).
- **Terminology:** Always call players **Adventurers**, never `Climbers`.

---

## 3. Approaches Considered

| Approach | Summary | Trade-off | Verdict |
|---|---|---|---|
| **Approach 1: New `settlement_build` Beat Type synced to Towns** | 4th Story Beat type integrated with Session Generator, Beat UI, `returnToBeatId` tactical skirmishes, and persistent Settlement sync. | Medium build across shared/server/client, but fits the exact Session → Beat flow and stays reusable for later chapters (e.g., King Whiskers expanding the settlement). | **Selected** |
| **Approach 2: "Founding Mode" inside Towns Tab** | Add materials, voting, and Gather/Build/Defend inside `PlayerSettlementTab` / `DmSettlementTab`. | Keeps town features on one tab, but breaks the Session → Beat progression and makes Session Generator + `returnToBeatId` skirmishes clunky. | Rejected |
| **Approach 3: Lightweight Prompt + Manual DM Tracking** | Reuse a Narration Beat with a Priority Vote prompt and track materials/ambushes manually. | Smallest change, but lacks interactive Gather/Build/Defend roles, automated clashes, and participation XP. | Rejected |

---

## 4. Detailed Design

### 4.1 Shared Data Model (`shared/types.ts` & `shared/settlements.ts`)

1. **Extend `SettlementBuildingType`:**
   ```ts
   export type SettlementBuildingType = 'wall' | 'forge' | 'alchemy_lab' | 'arcane_study' | 'inn' | 'shrine';
   ```
   - Add `wall` entry to `shared/settlements.ts` (`BUILDING_CATALOG` / building defs), `server/src/actions/settlementActions.ts` (`VALID_BUILDING_TYPES`), `client/src/components/common/TownIcons.tsx` (`BUILDING_THEMES`, `BuildingSigilSvg`), `DmSettlementTab.tsx`, `PlayerSettlementTab.tsx`, `TownInspectorModal.tsx`, and `SettlementMapCanvas.tsx` (draw circular palisade/stone wall perimeter when `wall` level >= 1).

2. **Extend `Settlement`:**
   ```ts
   dedicatedDeityId?: string | null;
   dedicatedDeityName?: string | null;
   ```

3. **Extend `StoryBeat.beatType` & `SessionOutlineItem.beatType`:**
   ```ts
   beatType?: 'narration' | 'combat' | 'exploration' | 'settlement_build';
   settlementBuild?: SettlementBuildState | null;
   ```

4. **New `SettlementBuildState`:**
   ```ts
   export type SettlementBuildRole = 'gather' | 'build' | 'defend';

   export interface SettlementBuildProject {
     id: string;
     name: string;                        // e.g., "Circular Wall", "Resting Station", "Religion Spot"
     buildingType: SettlementBuildingType; // 'wall' | 'inn' | 'shrine' | 'forge' | ...
     description?: string;
     requiredWork: number;                // e.g., 6 for Wall, 4 for Inn, 4 for Shrine
     progress: number;                    // 0..requiredWork
     status: 'pending' | 'in_progress' | 'completed';
     requiresDeityChoice?: boolean;       // true for Religion Spot (shrine)
     chosenDeityId?: string | null;
     chosenDeityName?: string | null;
     completedAt?: string;
   }

   export interface SettlementBuildParticipant {
     characterId: string;
     characterName: string;
     gatherCount: number;
     buildCount: number;
     defendCount: number;
     skirmishCount: number;
     totalActions: number;
     xpEarned: number;
   }

   export interface SettlementBuildRoundAction {
     characterId: string;
     characterName: string;
     role: SettlementBuildRole;
     targetProjectId?: string | null;
     submittedAt: string;
   }

   export interface SettlementBuildRoundResult {
     round: number;
     resolvedAt: string;
     priorityProjectId: string | null;
     priorityProjectName: string | null;
     materialsGained: number;
     materialsSpent: number;
     buildProgressAdded: number;
     campDefense: number;
     ambushTriggered: boolean;
     raidTriggered: boolean;
     clashOutcome: 'none' | 'repelled' | 'scratched' | 'breached' | 'skirmish_launched';
     clashSummary?: string;
     entries: Array<{
       characterId: string;
       characterName: string;
       role: SettlementBuildRole;
       stat: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER';
       d20: number;
       mod: number;
       total: number;
       dc: number;
       outcome: 'crit' | 'success' | 'fail';
       effectSummary: string;
       xpAwarded: number;
       hpDelta?: number;
     }>;
   }

   export interface SettlementBuildState {
     settlementName: string;              // e.g., "Floor 1 Sanctuary"
     targetSettlementId?: string | null;  // Links to existing or newly created Settlement
     round: number;                       // Starts at 1
     materials: number;                   // Shared "Building Materials" stockpile
     campIntegrity: number;               // 0..maxCampIntegrity (default 10/10)
     maxCampIntegrity: number;
     threatLevel: number;                 // 0..100 raid pressure meter
     ambushChancePct: number;             // Default 35 (reduced by 15 once Wall is built)
     mobPresetName: string;               // e.g., "Level 1 Tower Prowlers" / "Goblin Scouts"
     mobPresetId?: string | null;         // Optional Bestiary preset for Launch Skirmish
     xpPerAction: number;                 // Default 15 XP per active round action
     projects: SettlementBuildProject[];
     priorityVotes: Record<string, string>; // characterId -> projectId
     deityVotes: Record<string, string>;    // characterId -> deityId
     activePriorityProjectId: string | null;
     pendingActions: Record<string, SettlementBuildRoundAction>; // characterId -> locked role
     pendingSkirmishAlert?: {
       reason: string;                    // e.g., "Gatherer ambush by Goblin Scouts!"
       threatScore: number;
       triggeredRound: number;
     } | null;
     activeSkirmishBeatId?: string | null;
     participants: Record<string, SettlementBuildParticipant>;
     roundLog: SettlementBuildRoundResult[];
     syncedSettlementId?: string | null;  // Populated on completion sync
     completedAt?: string | null;
   }
   ```

---

### 4.2 Core Gameplay Mechanics (Builder Calls Marked Clearly)

1. **Priority Vote & Deity of Choice:**
   - Adventurers can cast/change `priorityVotes[charId] = projectId` at any time on unfinished projects.
   - Server auto-updates `activePriorityProjectId` to the plurality winner (ties keep current priority or earliest unfinished project). DM can override with `dm_set_priority`.
   - For any project with `requiresDeityChoice: true`, Adventurers can vote `deityVotes[charId] = deityId` from `state.rules.deities`. Plurality sets `chosenDeityId` (DM can override via `dm_set_deity`).

2. **Round Action Selection & Resolution:**
   - Adventurers pick `gather` | `build` | `defend` via `submit_action` (can switch before DM resolves the round; DM can also submit/adjust on behalf of an NPC/absent player if desired).
   - **DM clicks "Resolve Round"** (`resolve_round`):
     - **Base DC:** `11` (scales gently by floor if >1F; `11` on Floor 1 — *builder call*).
     - **Gather Materials** (uses highest of `STR` / `PER` / `AGI`):
       - Crit (nat 20): `+3` Materials; Success: `+2` Materials; Fail: `+1` Material.
       - Rolls ambush check against `effectiveAmbushPct = max(10, ambushChancePct - (wallBuilt ? 15 : 0))`.
     - **Defend Camp** (uses highest of `STR` / `AGI` / `PER`):
       - Crit: `+3` Camp Defense; Success: `+2` Camp Defense; Fail: `+1` Camp Defense.
     - **Build Structure** (uses highest of `STR` / `INT` / `VIT`):
       - Targets `activePriorityProjectId` (auto-picks first unfinished project if unset).
       - Consumes `1` Material from stockpile (if stockpile is `0`, falls back to scavenging `+1` Material so the turn is never wasted).
       - Crit: `+3` Progress; Success: `+2` Progress; Fail: `+1` Progress.
       - When `progress >= requiredWork`, project flips to `status: 'completed'`, triggers a celebratory toast + Chronicle entry, and automatically shifts `activePriorityProjectId` to the next unfinished project!
     - **Threat & Quick Clash:**
       - `threatLevel` increases by `+30` each round (`+15` per Gatherer who rolled an ambush).
       - A **Quick Clash** fires if any Gatherer triggered an ambush OR `threatLevel >= 100` (Night Raid, then resets `threatLevel` to `0`).
       - `mobPower = 2 + floor` (default `3` on Floor 1, `+1` if Night Raid; reduced by `1` if Circular Wall is built).
       - Compare `totalCampDefense` vs `mobPower`:
         - **`repelled`** (`totalCampDefense >= mobPower`): Mobs driven off! Zero damage, `+5` bonus XP to Defenders, `+1` bonus Material scavenged from fallen mobs.
         - **`scratched`** (`totalCampDefense > 0 && < mobPower`): Defenders absorb the brunt—random active Gatherer/Defender takes `1d4` HP damage (clamped so HP stays `>= 1`).
         - **`breached`** (`totalCampDefense === 0`): Unprotected! Exposed Gatherers take `1d4 + 1` HP damage (clamped `>= 1 HP`) and `campIntegrity` drops by `1` (min `0`).
       - Whenever an Ambush or Raid occurs, `pendingSkirmishAlert` is set so the DM can optionally click **"Launch Tactical Skirmish"** right away if they want to play out the fight on the battlemap!
     - **Participation XP:**
       - Every Adventurer who submitted an action receives `xpPerAction` (default `15 XP`, `+5 XP` on crit or repelled raid), added directly to `ch.xp` (running standard level-up check) and recorded in `participants[charId].xpEarned`.
     - Advances `round += 1` and clears `pendingActions`.

3. **Optional Full Battle (`launch_skirmish` + `returnToBeatId`):**
   - DM clicks **"Launch Tactical Skirmish"** (optionally selecting a Level-1 monster preset, defaulting to 2–3 level-1 mobs from the Floor 1 bestiary).
   - Creates a live Combat Beat with `returnToBeatId: buildBeat.id`, presents it, and marks `activeSkirmishBeatId`.
   - Extend the existing `returnToBeatId` handler (`explorationActions.ts` / shared helper called on combat beat resolve) so when a combat beat whose parent has `beatType === 'settlement_build'` resolves:
     - Returns presentation to the parent `settlement_build` beat.
     - Clears `activeSkirmishBeatId` and `pendingSkirmishAlert`, resets `threatLevel = 0`, increments `skirmishCount` for participating Adventurers, and awards `+2` bonus Materials from cleared mob territory.

4. **Completion & Persistent Settlement Sync (`complete_build`):**
   - Once all projects are `completed` (or whenever the DM clicks **"Finish & Establish Settlement"**):
     - Finds `targetSettlementId` (or creates a new `kind: 'camp'` Settlement on `beat.floor` named `settlementName`).
     - Sets every completed project's `buildingType` to `{ level: Math.max(1, prev.level), status: 'active' }` on the Settlement.
     - If a completed `shrine` project has `chosenDeityId`, sets `settlement.shrineUnlocked = true`, `settlement.dedicatedDeityId`, and `settlement.dedicatedDeityName`.
     - Resolves the Story Beat (`status = 'resolved'`) and shows the Settlement Founding completion summary in `StoryBeatFinishedModal` (Structures Built, Dedicated Deity, Participation XP leaderboard, and **"Visit Settlement"** button).

5. **Camp-Tier Inn & Shrine Usability (`settlementActions.ts`):**
   - `rest_at_inn`: If `inn.level >= 1` and **no** Innkeeper NPC is recruited yet, allows a **Basic Camp Rest** (restores 50% missing HP & MP, clears mild fatigue, once per resolved beat). With an Innkeeper recruited, keeps existing full HP/MP + `level * 5` Temp HP.
   - `pray_at_shrine`: If `shrine.level >= 1` and `settlement.shrineUnlocked` is true:
     - If `ch.patronDeityId` is unset and `settlement.dedicatedDeityId` is set, Adventurers can pledge to that Deity directly from the Shrine (or pray for `+1` Favor without an Oracle; `+2` Favor with an Oracle or Level 2 Shrine).

---

### 4.3 Session Generator & Beat Crafter Integration

1. **Session Outline Skimmer (`server/src/actions/sessionPlanActions.ts`):**
   - Update `inferBeatTypeFromText` and the Gemini outline prompt to support `'settlement_build'`.
   - Keywords like `settlement creation`, `gather materials`, `build settlement`, `circular wall`, `resting station`, `religion spot` classify the outline item as `settlement_build`.
2. **Settlement Build Crafter (`server/src/services/settlementBuildCrafter.ts` + `beatCrafter.ts`):**
   - Parses multi-line DM notes (such as `CREATE A CIRCULAR WALL`, `CREATE A RESTING STATION`, `CREATE A RELIGION SPOT - DEITY OF CHOICE`) into structured `SettlementBuildProject[]` entries automatically:
     - Wall / Palisade / Gate / Fence → `buildingType: 'wall'`, `requiredWork: 6`
     - Resting Station / Inn / Campfire / Shelter → `buildingType: 'inn'`, `requiredWork: 4`
     - Religion Spot / Shrine / Altar / Temple / Deity → `buildingType: 'shrine'`, `requiresDeityChoice: true`, `requiredWork: 4`
     - Forge / Anvil / Smithy → `buildingType: 'forge'`, `requiredWork: 5`
     - Alchemy / Herbalist → `buildingType: 'alchemy_lab'`, `requiredWork: 5`
     - Arcane / Study / Library → `buildingType: 'arcane_study'`, `requiredWork: 5`
   - Falls back cleanly to the 3 starter structures (`Circular Wall`, `Resting Station`, `Religion Spot`) when notes mention Settlement Creation without explicit bullets.
3. **DM Creation & Session Review UI (`DmSessionsTab.tsx`, `DmStoryTab.tsx`):**
   - Add **Settlement Build** as a beat type option in Session Generator outline dropdowns, inline review card, and manual `+ Create Beat` form (with editable Settlement Name, Ambush %, XP/Action, and Project list).

---

### 4.4 Live Play UI (DM + Player)

New dedicated component: `client/src/components/arena/SettlementBuildView.tsx` (rendered by `BeatDetailView.tsx` when `beat.beatType === 'settlement_build'`, keeping mobile-first compact layout):

```text
┌────────────────────────────────────────────────┐
│ 🏕️ FLOOR 1 SANCTUARY · Round 2   [🧱 4 Mats]   │
│ Camp Integrity: 10/10  ·  Threat: ████░░ 60%   │
├────────────────────────────────────────────────┤
│ PROJECTS (Tap to Vote Priority)                │
│ [★ 2 votes] Circular Wall      ████░░  4/6     │
│ [  1 vote ] Resting Station    ░░░░░░  0/4     │
│ [  0 votes] Religion Spot      ░░░░░░  0/4     │
│             Deity: [Select Deity of Choice ▾]  │
├────────────────────────────────────────────────┤
│ YOUR ROLE THIS ROUND (Locked: Gather)          │
│ [ 🪓 Gather ]   [ 🔨 Build ]   [ 🛡️ Defend ]   │
│  Risk: 35% mob   Needs 1 Mat    Shields party  │
├────────────────────────────────────────────────┤
│ ROUND LOG & PARTICIPATION                      │
│ • R1: Kael gathered +2 Mats (d20:15) · +15 XP  │
│ • R1: Ambush repelled by Defenders!            │
├────────────────────────────────────────────────┤
│ DM CONTROLS (DM only)                          │
│ [ ▶ Resolve Round ] [ ⚔️ Launch Skirmish ]     │
│ [ ✅ Establish Settlement ]                    │
└────────────────────────────────────────────────┘
```

- **Mobile-friendly:** Large tappable role cards, sticky header counters (`Materials`, `Integrity`, `Threat`), collapsible Round Log + Participation XP table.
- **DM-only controls:** `Resolve Round`, `Launch Tactical Skirmish` (highlighted when an Ambush/Raid alert fires), `Adjust Materials / Threat`, and `Establish Settlement` (enabled when any/all projects complete).

---

### 4.5 Server Action Contract (`server/src/actions/settlementBuildActions.ts`)

Register new action type `settlement_build_action` in `server/src/actions/index.ts` with sub-actions:
- **Player / DM:** `vote_priority`, `vote_deity`, `submit_action`
- **DM-only:** `dm_set_priority`, `dm_set_deity`, `resolve_round`, `launch_skirmish`, `dm_adjust_state` (materials/integrity/project progress), `complete_build`

---

### 4.6 Verification Plan (Suite 44)

Add **Suite 44** in `tests/integration.test.ts` covering:
1. Session Generator skims the user's exact 1st Sub Chapter notes (`GATHER MATERIALS / Settlement Creation / CREATE A CIRCULAR WALL / CREATE A RESTING STATION / CREATE A RELIGION SPOT - DEITY OF CHOICE`) into a `settlement_build` outline item and crafts the 3 projects (`wall`, `inn`, `shrine` with `requiresDeityChoice: true`).
2. Adventurers vote priority + vote Deity of Choice, submit `gather` / `build` / `defend` roles, and DM resolves rounds (materials collected, build progress applied, no-dead-turn fallback when `materials === 0`, participation XP awarded, quick clash damage clamped `>= 1 HP`).
3. Optional Tactical Skirmish (`launch_skirmish`) creates a Combat Beat with `returnToBeatId`, and resolving it returns to the `settlement_build` beat and clears threat.
4. `complete_build` creates/syncs a real persistent `Settlement` with `wall`, `inn`, and `shrine` (`dedicatedDeityId` set, `shrineUnlocked: true`), and Adventurers can immediately use `rest_at_inn` (camp rest without Innkeeper) and `pray_at_shrine` (without Oracle).
5. Non-DM authorization guards (`403` on DM-only sub-actions).

---

## 5. Open to Builder (Defaults Proposed Above)

- Exact CSS visual styling tokens (aligned with existing dark gold/cyan glassmorphic theme in `exploration-beat.css`).
- Exact circular palisade ring rendering geometry on `SettlementMapCanvas.tsx` (follows existing town canvas circle/path drawing style).
- Deterministic RNG injection support for `resolve_round` so Suite 44 is 100% flake-free.
