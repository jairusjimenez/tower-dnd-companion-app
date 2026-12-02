# Exploration Beat Design Document

**Date:** 2026-12-02  
**Project:** The Tower — DnD Companion App (`dnd-vtt`)  
**Target Version:** Post-v1.1  
**Status:** Draft — Pending Builder Check & User Approval  

---

## 1. Intent & Why

Currently, `StoryBeat.beatType` only supports `'narration' | 'combat'`. Parties either teleport from a Settlement/Town straight into a 20×20 tactical battlemap or simulate travel through static Q&A prompts.

**Exploration Beats** (`beatType: 'exploration'`) bridge that gap: they turn moving from Point A to Point B on a Tower floor into interactive tabletop gameplay using a **Point-Crawl Node Map** with **Party-Together, Server-Rolled** movement, landmarks, wandering NPCs, Special Chests, Travel Pace, Party Roles, a rising Threat Gauge, and **Tiered Ambush Resolution** (fast turn-based inline Skirmish for low-threat encounters; full linked 2D Combat Beat for high-threat fights).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Interactive SVG Point-Crawl Map:** Connected trail nodes from Origin to Destination, crisp on desktop (`1280px`) and mobile (`375px`), with fog-of-war on unrevealed nodes and DM X-ray visibility.
- **Party-Together + Server-Rolled Travel:** Adventurers move as a single party marker. Players vote on adjacent destination nodes; travel resolves automatically when all living Adventurers agree or immediately when the DM advances the party.
- **Tactical Travel Factors:** Travel Pace (*Cautious*, *Normal*, *Forced March*), per-Adventurer Party Roles (*Scout*, *Navigator*, *Forager*, *Rearguard*), floor Threat Gauge (`0–100`), and biome-matched weather.
- **Tiered Ambush Resolution:**
  - *Low-Threat Skirmish* (e.g., 2 Goblins): fast inline turn-based action screen (*Attack / Spell / Defend / Run*) without spinning up a 20×20 grid.
  - *High-Threat Ambush* (e.g., 2 Ogres, Bosses, or Threat ≥ 75%): spawns a linked `combat` beat on the same floor with Rearguard initiative bonuses and a 1-tap **"Return to Journey"** handoff once resolved.
  - DM can always **Escalate** a Skirmish to a Combat Beat or **Downgrade / Dismiss** a pending High-Threat Ambush.
- **First-Class Integration:** Beat Composer **`🧭 Exploration`** preset (`manifest_beat_draft`), Bestiary monsters, NPC Roster (with Settlement recruitment), Special Chests, Short Rests at Campfires, and Session Chronicle logging.

### Non-Goals
- Free-roam 2D pixel/grid walking inside Exploration Beats (that belongs to Combat Beats and Settlements).
- Split-party independent node positions (the party always travels as one group).
- Replacing existing `'narration'` or `'combat'` beats.

### Anti-Goals (Must Never Happen)
- **Never lock equipment/stats during peaceful travel:** Existing `beatType !== 'narration'` checks must be audited so Exploration Beats do not impersonate active Combat Beats.
- **Never stall on AFK players:** The DM can advance movement or resolve a Skirmish round at any time without waiting for every player vote.
- **Never strand players in a linked Combat Beat:** Linked Combat Beats carry `returnToBeatId` so players and the DM return to the exact Exploration node with 1 click.
- **Never leak DM secrets to players:** Unrevealed node kinds, DM notes, and ambush encounters must be masked in `server/src/store/filterState.ts`.

---

## 3. Approaches Considered & Chosen

| Approach | Summary | Tradeoff | Decision |
| :--- | :--- | :--- | :--- |
| **1. Full First-Class Point-Crawl Map + Hybrid Escalation** | Dedicated `exploration` state on `StoryBeat`, SVG Point-Crawl Map, Pace/Roles/Threat, inline Skirmish for low-threat ambushes, and linked Combat Beat for high-threat ambushes. | Largest surface area across shared/server/client, but delivers full tabletop travel and plugs into all existing systems. | **Chosen** |
| **2. Card-List Path Crawler** | Same server engine without a visual node graph (only "Current Node" + "Next Trail" buttons). | Faster UI, but loses spatial sense of crossroads, loops, shortcuts, and distance to Destination. | Rejected |
| **3. Visual Map, Inline-Only Encounters** | Visual point-crawl map where all monsters resolve inline with no linked 2D Combat Beat. | Skips tactical grid/spells/terrain even for major boss/ogre ambushes. | Rejected |

---

## 4. Domain Model & Shared Contracts (`shared/types.ts`)

1. **Extend `StoryBeat`:**
   - `beatType?: 'narration' | 'combat' | 'exploration';`
   - `returnToBeatId?: string | null;` *(set on linked Combat Beats spawned from an Exploration Beat)*
   - `exploration?: ExplorationBeatState | null;`

2. **`ExplorationBeatState`:**
   - `originLabel: string`
   - `destinationLabel: string`
   - `biome: string`
   - `weather: { id: string; label: string; effectSummary: string; ambushMod: number; checkMod: number }`
   - `pace: 'cautious' | 'normal' | 'forced'`
   - `threat: number` *(clamped `0..100`)*
   - `currentNodeId: string`
   - `previousNodeId?: string | null` *(used when fleeing a Skirmish back to the last safe node)*
   - `destinationNodeId: string`
   - `nodes: ExplorationNode[]`:
     - `id: string`
     - `x: number`, `y: number` *(normalized `0..100` coordinates for responsive SVG layout)*
     - `kind: 'origin' | 'destination' | 'landmark' | 'npc' | 'camp' | 'chest' | 'hazard' | 'ambush' | 'crossroads' | 'unknown'` *(`'unknown'` used only in player-masked payloads)*
     - `title: string`
     - `description: string`
     - `dmNote?: string | null`
     - `visited: boolean`
     - `revealed: boolean` *(true once visited, Scout-spotted, or Origin/Destination)*
     - `resolved: boolean`
     - `landmarkType?: 'shrine' | 'ruins' | 'waystone' | 'overlook' | 'merchant' | 'altar'`
     - `checkStat?: 'STR' | 'AGI' | 'VIT' | 'INT' | 'PER' | 'LUCK'`
     - `checkDc?: number`
     - `rewardGold?: number`, `rewardXp?: number`, `rewardFavor?: number`
     - `npc?: { name: string; npcRole: string; iconId?: TokenIconId; dialogue: string; rewardType?: MapToken['rewardType']; rewardGold?: number; rewardXp?: number; rewardItemName?: string; rewardClaimed?: boolean } | null`
     - `chestTier?: ChestTier`
     - `encounterSpecs?: BeatEncounterSpec[]`
     - `ambushTierOverride?: 'auto' | 'skirmish' | 'combat_beat'`
     - `linkedCombatBeatId?: string | null`
   - `edges: Array<{ from: string; to: string; danger?: 'safe' | 'normal' | 'perilous'; label?: string }>`
   - `partyRoles: Record<string, 'scout' | 'navigator' | 'forager' | 'rearguard'>` *(keyed by `characterId`)*
   - `moveVotes: Record<string, string>` *(keyed by `characterId` → adjacent `targetNodeId`)*
   - `activeSkirmish: ExplorationSkirmishState | null`:
     - `id: string`, `nodeId: string`, `round: number`, `title: string`
     - `enemies: Array<{ id: string; name: string; hp: number; maxHp: number; ac: number; dr: number; attackBonus: number; damageDice: string; xpValue: number; goldValue: number; iconId?: TokenIconId }>`
     - `partyChoices: Record<string, { action: 'attack' | 'spell' | 'defend' | 'run'; spellId?: string; targetEnemyId?: string; targetCharacterId?: string }>`
     - `log: string[]`
     - `status: 'active' | 'victory' | 'fled' | 'defeated' | 'escalated'`
   - `pendingHighThreatAmbush: { nodeId: string; title: string; enemies: BeatEncounterSpec[]; threatReason: string; linkedCombatBeatId?: string | null } | null`
   - `travelLog: Array<{ id: string; timestamp: string; text: string; tone: 'info' | 'loot' | 'combat' | 'warning' }>`

---

## 5. Gameplay Mechanics & Rules

### Travel Pace (`set_pace`, changeable between steps)
- **Cautious:** `-10` ambush chance, `+2` Scout PER & Forager check bonus, `+5` Threat per leg.
- **Normal:** baseline ambush chance, `+10` Threat per leg.
- **Forced March:** `+10` ambush chance, `+15` Threat per leg, `-2` Scout PER, skips minor road hazards automatically on a `1d20 + AGI >= 10` check, at a light stamina cost of `-2 MP` (or `-2 HP` if `MP === 0`, clamped to minimum `1 HP`).

### Party Roles (`set_role`, one role per Adventurer)
- **Scout (`PER`):** On arrival at a node, rolls `1d20 + PER mod + Pace mod` vs `DC 11 + floor`. Success reveals the true `kind` & `title` of all connected unvisited nodes and prevents surprise on ambushes.
- **Navigator (`INT`/`AGI`):** Reduces Threat gained per leg by `-3` (min `+2`) and grants `+2` to hazard/detour checks.
- **Forager (`PER`/`LUCK`):** Each travel leg has a `35% + LUCK mod * 4%` chance to gather floor-scaled Gold, a Mana Stone, or a minor potion/material directly into the party's inventory.
- **Rearguard (`STR`/`AGI`):** Grants `+3` Initiative to all Adventurers when a High-Threat Combat Beat spawns, `+2` to group Escape checks in Skirmishes, and reduces failed-flee parting damage by `50%`.

### Node-to-Node Movement (`vote_move` & `travel_to_node`)
- Living Adventurers click an adjacent node to cast/change `moveVotes[charId]`.
- Movement triggers automatically once **all living Adventurers** vote for the same adjacent node, **or immediately** when the DM clicks **Advance Party** on any node (DM may also move to non-adjacent nodes).
- On arrival:
  1. Store `previousNodeId = currentNodeId`, set `currentNodeId = targetNodeId`, clear `moveVotes`.
  2. Mark `node.visited = true`, `node.revealed = true`.
  3. Update `threat` (+Pace + Edge danger − Navigator bonus, clamped `0..100`). Edge danger modifiers: `'safe'` (`-5` Threat, `-15%` ambush), `'normal'` (`+0` Threat, `0%` ambush), `'perilous'` (`+8` Threat, `+15%` ambush).
  4. Run Scout & Forager checks and append concise entries to `travelLog`.
  5. Trigger node content:
     - **Origin / Crossroads / Visited Resolved Node:** Safe passage (on unresolved `'crossroads'` / `'hazard'` / `'ambush'` without scripted `encounterSpecs`, roll random road ambush: `clamp(5, 95, Math.round(threat * 0.45) + paceMod + weather.ambushMod + edgeMod)%`, or `100%` if `threat >= 100`; monsters drawn from floor-matched `state.bestiary` via `scaleMonsterForFloor`, falling back to `synthesizeBestiaryEntry`).
     - **Landmark / NPC / Camp / Chest / Hazard:** Present interactive node controls (`inspect_landmark`, `talk_node_npc`, `recruit_node_npc`, `camp_rest`, `open_node_chest`, `resolve_hazard`).
       - `inspect_landmark` & `resolve_hazard`: rolled by the clicking Adventurer (`1d20 + statMod + Navigator/Pace bonus` vs `checkDc`), 1 attempt per node (`node.resolved = true`). Landmark failure yields no loot (`+5` Threat); Hazard failure deals minor floor damage (`Math.max(2, floor * 2)` via `applyIncomingDamageToCharacter`) and `+8` Threat, then clears so travel is never blocked.
       - `camp_rest`: strictly once per `camp` node (`node.resolved = true`); restores `50%` Max HP & `50%` Max MP, clears debuffs (same rules as Pass 2 `short_rest`), and lowers `exploration.threat` by `-15`.
       - `recruit_node_npc`: recruits the NPC into the party's active/nearest Settlement at `0` cost (`node.npc.rewardClaimed = true`, `node.resolved = true`).
     - **Ambush:** Evaluate via `evaluateAmbushTier`.
- **Journey Completion (`complete_journey`):** Available once `currentNodeId === destinationNodeId` and no `activeSkirmish` or `pendingHighThreatAmbush` is active. Awards `beat.xpReward` to the party, marks `beat.status = 'resolved'`, and logs a Session Chronicle summary.

### Tiered Ambush Resolution
1. **`evaluateAmbushTier(state, beat, node, enemies)`:**
   - Returns `'combat_beat'` (High Threat) if **any** of:
     - `node.ambushTierOverride === 'combat_beat'`
     - Any enemy has `tier === 'Boss' | 'Mini-Boss'` or `isBoss === true`
     - `sum(enemy.maxHp) >= sum(livingParty.maxHp) * 0.65`
     - `exploration.threat >= 75`
   - Otherwise returns `'skirmish'` (Low Threat), or `'skirmish'` if `node.ambushTierOverride === 'skirmish'`.
2. **Low-Threat Inline Skirmish (`skirmish_choose`, `skirmish_resolve_round`, `skirmish_escalate`):**
   - Each living Adventurer selects `attack` (uses equipped weapon hit/damage), `spell` (selects an affordable known spell, deducts MP), `defend` (halves incoming damage this round & adds `+3 DR`), or `run` (escape vote).
   - Round resolves when all living Adventurers have locked a choice **or** DM clicks **Resolve Round** (any unpicked living Adventurer defaults to `defend`).
   - **Majority Flee (`runVotes > livingCount / 2`):** Rolls `1d20 + avg AGI mod + (hasRearguard ? 2 : 0)` vs `DC 10 + floor`. Success → `status: 'fled'`, returns `currentNodeId = previousNodeId`, `+10 Threat`. Failure → living enemies deal 1 reduced parting strike (halved by Rearguard), skirmish stays active.
   - **Combat Exchange:** Players strike chosen/first living enemy (`attack` uses equipped weapon; `spell` rolls `1d20 + spellHitMod` vs enemy `ac`, or applies `healFormula`/`effectSpec` to `targetCharacterId`/`all_allies`, or `75%` damage on `all_enemies` AoE). Each surviving enemy targets **one** random living Adventurer (`1d20 + attackBonus` vs `ch.ac`) using `applyIncomingDamageToCharacter` (honoring Temp HP, `defend` halving + `+3 DR`, and Pass 1 0-HP protection).
   - **Victory:** Awards enemy XP + Gold, drops Threat by `-10`, marks `node.resolved = true`, `activeSkirmish.status = 'victory'`.
   - **Party Knocked Out (all 0 HP):** Sets `activeSkirmish.status = 'defeated'`, revives party at `1 HP` back at `previousNodeId` or `origin` with a `-10%` gold toll (no soft-lock).
   - **DM Escalate:** Anytime during an active Skirmish, DM can click **Escalate to Tactical Arena** to convert surviving Skirmish enemies (carrying over their **current remaining HP**) into a linked 2D Combat Beat.
3. **High-Threat Linked Combat Beat (`launch_ambush_beat`, `downgrade_ambush`, `return_to_exploration`):**
   - While `pendingHighThreatAmbush` is open or a linked Combat Beat (`node.linkedCombatBeatId`) is unresolved, `vote_move`, `travel_to_node`, and node actions on the Exploration Beat are locked (`400`).
   - Populates `pendingHighThreatAmbush`. DM sees **Launch Tactical Combat Beat**, **Downgrade to Skirmish**, and **Dismiss**.
   - Launching creates a `combat` beat on `beat.floor` with `returnToBeatId: beat.id`, biome terrain, Rearguard `+3` initiative bonus, and pre-spawned monsters; sets `node.linkedCombatBeatId`, flips `explorationBeat.presented = false` and `combatBeat.presented = true` so connected clients auto-open the ambush.
   - On Combat Beat **Victory**, the parent Exploration node is automatically marked `resolved = true`, `pendingHighThreatAmbush` is cleared, and `exploration.threat` drops by **`-25`**. On **Failure/Retreat** (`status === 'failed'`), `pendingHighThreatAmbush` clears, the node stays unresolved, the party retreats to `previousNodeId || origin`, and Threat drops by `-10`. Clicking **Return to Journey** (`return_to_exploration`) flips `explorationBeat.presented = true` and `combatBeat.presented = false`.

---

## 6. Server Architecture, Masking & Existing-System Audit

1. **New Action Handler (`server/src/actions/explorationActions.ts`):**
   - Register `'exploration_action': explorationAction` in `server/src/actions/index.ts`.
   - Sub-actions: `set_pace`, `set_role`, `vote_move`, `travel_to_node`, `inspect_landmark`, `resolve_hazard`, `camp_rest`, `open_node_chest`, `talk_node_npc`, `recruit_node_npc`, `skirmish_choose`, `skirmish_resolve_round`, `skirmish_escalate`, `launch_ambush_beat`, `downgrade_ambush`, `dismiss_ambush`, `return_to_exploration`, `complete_journey`, `update_node` (DM live node edit).
2. **Player State Masking (`server/src/store/filterState.ts`):**
   - For `role === 'player'`, any node with `!node.revealed` has `kind` replaced with `'unknown'`, `title` replaced with `'Unexplored Waypoint'`, `description` cleared, `dmNote` stripped, and `encounterSpecs` / `chestTier` / `npc` omitted.
3. **Audit of `beatType !== 'narration'` Checks:**
   - Replace `b.beatType !== 'narration'` with `b.beatType === 'combat'` where combat-arena-only behavior is meant:
     - `server/src/actions/itemActions.ts` (`use_consumable` combat-beat lookup)
     - `server/src/actions/storyActions.ts` (`victorySummary`, token/monster combat sync)
     - `client/src/components/arena/BeatDetailView.tsx` (combat HUD vs. `ExplorationBeatView`)
     - `client/src/components/modals/TurnNotificationModal.tsx` (`isCombatBeat`)
     - `shared/rules.ts` (`isStatsAndEquipmentLocked`: keep narration & exploration non-locking unless a combat beat is active!)

---

## 7. UI / UX & Mobile (`375px` + Desktop)

- **`BeatDetailView.tsx`:** When `beat.beatType === 'exploration'`, render `ExplorationBeatView` (keeping `← Back`, floor/status tags, and DM Edit/Resolve controls). When viewing a linked Combat Beat (`beat.returnToBeatId`), render a prominent **🧭 Return to Journey** button in the header and Victory modal.
- **`ExplorationBeatView.tsx`:**
  - **Travel HUD Bar:** Origin → Destination label, Weather chip, Threat Gauge (`0–100` color-coded bar), Travel Pace selector (*Cautious / Normal / Forced*), and Adventurer Role selector.
  - **Interactive SVG Point-Crawl Map (`viewBox="0 0 800 440"`):** Responsive container (`width: 100%`), `>= 44px` tap targets on nodes, dashed trails to unvisited nodes, solid glowing trails to visited nodes, pulsing party pin, vote badges (`1/2`), and a DM "Show Secrets" toggle.
  - **Bottom Context Card:** Shows either (a) **Active Skirmish Panel** (enemy HP bars, Attack/Spell/Defend/Run buttons, round log, DM Resolve/Escalate), (b) **Pending High-Threat Ambush Card** (DM Launch / Downgrade / Dismiss), or (c) **Current Node Card** (Landmark check, NPC talk/recruit, Campfire Short Rest, Chest open, or Complete Journey button).
- **`DmStoryTab.tsx` + `server/src/services/beatCrafter.ts`:**
  - Add 6th Beat Preset: **`🧭 Exploration`** (`beatType: 'exploration'`).
  - Composer shows Origin, Destination, and Node Count (`5–10`) inputs plus **Manifest Trail** (uses Gemini with procedural fallback to build a connected multi-branch node graph with floor-appropriate landmarks, NPCs, chests, and ambushes) and an inline node list editor.

---

## 8. Constraints & Builder Notes

- Always refer to players as **Adventurers** (never `Climbers`) in all copy.
- Keep all React hooks (`useState`, `useEffect`, `useMemo`, `useRef`) above any early `if (!state) return null;` returns.
- Add **Suite 42** to `tests/integration.test.ts` covering: Exploration beat creation, `filterState` player masking of unrevealed nodes, `vote_move` & `travel_to_node`, Pace/Role/Threat updates, Landmark check & Campfire Short Rest, Low-Threat Skirmish round & Run check, High-Threat linked Combat Beat escalation + `returnToBeatId` completion, and verifying `isPartyInCombat` / `isStatsAndEquipmentLocked` remain `false` during peaceful exploration.
- **Left to Builder:** Exact SVG node icons, CSS palette tokens matching the Tower dark/cyan/gold theme, and procedural graph layout algorithm (avoiding overlapping nodes).
