# Region Arc, Beat Completion Unlocks & Founding City Progression — Design Doc

**Date:** 2026-12-07  
**Project:** The Tower — DnD Companion App (`dnd-vtt`)  
**Status:** Approved (2026-12-07 — Floor 1 Home Settlement default for now; optional `targetSettlementId` preserved for future every-10-floors settlements on 10F, 20F, etc.)

---

## 1. Intent & Why

Support the **3rd Sub Chapter** story arc (and any future region/alliance/boss chapters) directly from raw DM chapter notes through live play:

> *3rd Sub Chapter*  
> *GO TO THE NEXT REGION: “RADIAKINS”, REGION OF ANIMALS*  
> *KING OF ANIMALS - KING WHISKERS - BEAVER RACE*  
> *CAN HELP WITH THE CONSTRUCTION OF SETTLEMENT*  
> *HELP DEFEAT THE PIG KING - BOARDARIUS*  
> *MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU*

The DM wants:
1. Pasting chapter notes like this into **Sessions** to produce a ready-to-run Region + Boss arc that hooks into the existing **Biome City** (`Radiakins` + `King Whiskers`) and **Combat Beat** (`Pig King Boardarius`) systems without manual wiring.
2. Defeating **Boardarius** to automatically:
   - Unlock the **Mage** Job party-wide (with *"Spirits of Nature"* elemental lore text explaining that Mages channel the Tower's existing elements: Fire, Water, Wind, Earth, Light, Dark).
   - Activate **King Whiskers' Beaver Builders** alliance on the party's Floor 1 Home Settlement, reducing construction time (**−1 Beat**, min `1`) and Gold cost (**−30%**) and recruiting a Beaver Builder resident.
3. The party's Floor 1 Home Settlement to visibly grow over the campaign (`Camp → Outpost → Village → Founding City`) with the original party recorded as **Founders**, laying the foundation for it to become the **Spawn City** where future newbie Adventurers begin their journey.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Generic, Reusable Architecture:** Works for *Radiakins / King Whiskers / Boardarius / Mage* out of the box **and** for any future region, ruler, boss, allied builder pact, or job unlock written in session notes or configured manually by the DM.
- **Zero-Friction Live Play:** One-click **"Visit [City]"** jump from a linked Region Scene beat to `Towns` (selecting that city automatically); automatic, idempotent unlock granting when a Combat or Scene beat resolves.
- **Tangible Allied Construction Perks:** Allied Builder Pacts directly discount `requiredGold` and `beatsRequired` when funding/upgrading buildings in the party's Home Settlement, and show clearly in both DM and Player Town UIs.
- **Founding City Identity:** Track **Settlement Tier** (`camp` → `outpost` → `village` → `founding_city`), **Founders** (party character names), and **Newbie Spawn City** designation on the Floor 1 Home Settlement.

### Non-Goals
- No new 6th `beatType` (reuses `narration` + `combat` beats and existing Biome Cities).
- No separate "Spirits of Nature" combat pet, summon token, or new spell elements (pure lore flavor on the `Mage` Job description & unlock toast).
- No multi-campaign cross-save migration engine yet; `isSpawnCity` is a flag + UI badge/banner on the Settlement (and seeds newly created characters' backstory/origin tag in the same campaign).

### Anti-Goals
- **No duplicate unlocks on reload/re-resolve:** Beat completion unlocks must be strictly idempotent (`completionUnlocksGranted: true`).
- **No split settlements:** Allied Builder Pacts must always attach to the unified Floor 1 Home Settlement via `findOrCreatePartyFloorSettlement`.
- **No stacking discounts to 0 or negative beats:** Multiple builder pacts cap total Gold discount at `50%` and clamp `beatsRequired` to a minimum of `1` Beat (or `0` only if already `0`).

---

## 3. Approaches Considered

| Approach | Summary | Tradeoff |
| :--- | :--- | :--- |
| **Approach 1 (Chosen): Unified Region Arc & Beat Unlocks** | Reuse existing **Biome Cities**, **Scene/Combat Beats**, **Job Registry**, and **Home Settlement**. Add `linkedSettlementId` + `completionUnlocks` to `StoryBeat`, `builderPacts` + Founding City progression to `Settlement`, and Region/Boss/Unlock parsing to `sessionPlanActions.ts` + `beatCrafter.ts`. | Smallest, cleanest surface area; zero duplicate UI; works from pasted session notes *or* manual DM beats; generalizes to any future region/boss arc. |
| **Approach 2: Dedicated `region_arc` Beat Type** | Build a brand-new full-screen interactive beat type for visiting a region, talking to its ruler, launching the boss fight, and claiming perks. | Duplicates walkable **Biome Cities** (`Towns` tab, Royalty, Royal Commissions) and adds another beat state machine & UI to maintain. |
| **Approach 3: City-Quest-Only Wiring (Manual)** | Only add Job Unlock + Builder Pact fields to City Quests; DM manually creates Radiakins in **Towns** and launches the quest beat. | Breaks the *"paste Google Doc notes in **Sessions** → manifest → run"* workflow established in Parts 1 & 2. |

**User selected Approach 1.**

---

## 4. Detailed Design

### 4.1 Shared Contracts (`shared/types.ts`, `shared/jobs.ts`, `shared/settlements.ts`)

1. **Beat Completion Unlocks (`shared/types.ts`):**
   - Extend `HubUnlockReward` into a shared union `BeatUnlockReward`:
     ```ts
     export type BeatUnlockReward =
       | HubUnlockReward
       | {
           id: string;
           kind: 'builder_pact';
           allyName: string;        // e.g. "King Whiskers' Beaver Builders"
           allyRegion: string;      // e.g. "Radiakins"
           goldDiscountPct: number; // default 30 (clamped 5..50)
           beatReduction: number;   // default 1 (clamped 0..2)
           residentName?: string;   // e.g. "Master Timberpaw (Beaver Builder)"
           label: string;           // e.g. "King Whiskers' Beaver Builders (−30% Gold, −1 Beat)"
         };
     ```
   - On `HubUnlockReward` `kind: 'job'`, add optional `flavorText?: string` (e.g. `"With the Spirits of Nature guiding your elemental mastery (Fire, Water, Wind, Earth, Light, Dark)."`).
   - On `StoryBeat`:
     - `linkedSettlementId?: string | null;` — links a Region/City Scene beat to a Biome City (`Settlement.id`) for 1-click **"Visit [City Name]"** navigation.
     - `completionUnlocks?: BeatUnlockReward[];` — structured rewards granted automatically when the beat resolves.
     - `completionUnlocksGranted?: boolean;` — idempotency guard.
   - On `JobDefinition` (`shared/types.ts` & `shared/jobs.ts`):
     - Update default `mage` description in `STARTER_JOB_CATALOG` to mention elemental attunement with the Spirits of Nature, and allow `unlockBeatReward` to attach `flavorText` into `unlockedJob.description` when unlocked from notes with a flavor clause (e.g. `"MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU"`).

2. **Allied Builder Pacts & Founding City Progression (`shared/types.ts`, `shared/settlements.ts`):**
   - Add to `Settlement`:
     ```ts
     export type SettlementTier = 'camp' | 'outpost' | 'village' | 'founding_city';

     export interface SettlementBuilderPact {
       id: string;
       allyName: string;
       allyRegion: string;
       goldDiscountPct: number; // e.g. 30
       beatReduction: number;   // e.g. 1
       sourceBeatId?: string;
       grantedAt: string;
     }
     ```
     Fields on `Settlement`:
     - `builderPacts?: SettlementBuilderPact[];`
     - `settlementTier?: SettlementTier;`
     - `founderNames?: string[];`
     - `isSpawnCity?: boolean;`
   - Add pure helpers in `shared/settlements.ts`:
     - `computeSettlementConstructionModifiers(settlement: Settlement): { totalGoldDiscountPct: number; totalBeatReduction: number }` — sums `builderPacts` (`goldDiscountPct` capped at `50`, `beatReduction` capped at `2`).
     - `applyConstructionModifiers(spec: { requiredGold: number; beatsRequired: number }, mods): { requiredGold: number; beatsRequired: number }` — `requiredGold = Math.max(0, Math.round(spec.requiredGold * (1 - totalGoldDiscountPct / 100)))`, `beatsRequired = spec.beatsRequired <= 0 ? 0 : Math.max(1, spec.beatsRequired - totalBeatReduction)`.
     - `computeSettlementTier(settlement: Settlement): SettlementTier` — for non-city Home Settlements (`kind !== 'city'`):
       - `camp`: `< 3` active buildings
       - `outpost`: `>= 3` active buildings (e.g. after Part 1 Settlement Build)
       - `village`: `>= 4` active buildings AND (`>= 2` residents OR `>= 1` builder pact OR any Lv 2+ building)
       - `founding_city`: `>= 5` active buildings AND `>= 1` Lv 2+ building AND (`>= 1` builder pact OR `>= 3` residents), OR explicitly promoted by DM (`settlementTier === 'founding_city'`).

### 4.2 Server: Session Generator & Region/Boss Detection (`server/src/actions/sessionPlanActions.ts`, `server/src/actions/storyActions.ts`)

1. **Deterministic Parser & Gemini Prompt (`sessionPlanActions.ts`):**
   - Recognize Region/Sub-Chapter notes containing patterns like:
     - `GO TO THE NEXT REGION: "RADIAKINS", REGION OF ANIMALS` / `KING OF ANIMALS - KING WHISKERS - BEAVER RACE` / `CAN HELP WITH THE CONSTRUCTION OF SETTLEMENT` → produces a **`narration`** outline item (`Arrive in Radiakins — Audience with King Whiskers`) with `regionCityPrompt` metadata in the block text.
     - `HELP DEFEAT THE PIG KING - BOARDARIUS` / `MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU` → produces a **`combat`** outline item (`Defeat Pig King Boardarius`) with boss encounter + `completionUnlocks` (`Mage` job with Spirits of Nature flavor + `King Whiskers' Beaver Builders` builder pact).
   - Update `parseOutlineFallback` so `sectionHeaderRe` also splits cleanly on `^\s*(?:\d+(?:st|nd|rd|th)\s+sub\s*chapter|help\s+defeat|defeat\s+the)\b/i` and recognizes leading `3rd Sub Chapter` titles without dropping them.
   - Update Gemini `system_instruction` in `manifest_session_outline` to keep Region Arrival (Scene) and Boss Defeat (Combat) as distinct beats when notes describe traveling to a named region/king and defeating a named boss.

2. **Manifesting Beats from Session Outline (`storyActions.ts` & `beatCrafter.ts`):**
   - When creating a `narration` beat whose notes mention a named Region/City + Ruler (e.g., `Radiakins` + `King Whiskers`), auto-find or auto-create the Biome City via `manifestCityFromPrompt` (avoiding duplicates by case-insensitive city name check on `ctx.state.settlements`), set `beat.linkedSettlementId = city.id`, and seed a **Royal Commission** in that city targeting the boss (e.g., `Defeat Pig King Boardarius`) if a companion boss beat exists in the session.
   - When creating a `combat` (or `narration`) beat whose notes mention `<Job> UNLOCKED` (e.g., `MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU`) or `HELP WITH THE CONSTRUCTION OF SETTLEMENT`, parse and attach `beat.completionUnlocks` automatically (also editable by the DM in Beat Composer / Beat Editor!).
   - For a boss named in notes (e.g., `Pig King - Boardarius`), ensure `beatCrafter.ts` seeds a floor-scaled Boss `BeatEncounterSpec` (`Pig King Boardarius`, `iconId: 'orc'` / boss stats) so the DM gets a ready-to-run boss encounter immediately.

### 4.3 Server: Idempotent Beat Completion Unlocks & Builder Pact Application

1. **Unified Unlock Granter (`server/src/services/beatUnlocks.ts` or in `explorationHubActions.ts`):**
   - Extract/share `grantBeatCompletionUnlocks(ctx, beat)`:
     - Guards on `!beat.completionUnlocks?.length || beat.completionUnlocksGranted`.
     - Sets `beat.completionUnlocksGranted = true`.
     - Processes every reward in `beat.completionUnlocks`:
       - `kind: 'job'`: resolves via `resolveJobDefinition(r.jobId)`, appends `r.flavorText` if present, adds to `ctx.state.unlockedJobs` idempotently.
       - `kind: 'npc'` / `kind: 'building'`: syncs into the party's primary Floor 1 Home Settlement via `findOrCreatePartyFloorSettlement(ctx.state, 1)` (our call: keeps all party-home upgrades unified on the single Founding Settlement even when an allied region beat takes place on Floor 2+; optional `targetSettlementId` can override if ever needed).
       - `kind: 'builder_pact'`: attaches `SettlementBuilderPact` to the party's primary Floor 1 Home Settlement via `findOrCreatePartyFloorSettlement(ctx.state, 1)` (idempotent by `allyRegion`/`allyName`), optionally recruits the allied Builder resident (`Master Timberpaw`, role `'villager'` with Beaver builder dialogue so it doesn't collide with the Mine Blacksmith), updates `founderNames` from current party characters if not yet set, and recalculates `settlementTier`.
     - Emits a single `STORY UNLOCKS GRANTED!` system toast and a Chronicle entry.
   - Invoke `grantBeatCompletionUnlocks(ctx, beat)` in:
     - `combatVictory.ts` (`checkAndTriggerBeatVictory`)
     - `storyActions.ts` (`update_beat` when `status` transitions to `'resolved'`)
     - Also mark any matching `CityQuest` (`q.linkedBeatId === beat.id`) as `'completed'` with its standing/gold rewards if still `'accepted'`/`'available'`.

2. **Applying Builder Pacts to Construction (`server/src/actions/settlementActions.ts`):**
   - In `start_or_fund_building` (when initializing a new building or starting an upgrade from `'active'` to `'funding'`), compute `mods = computeSettlementConstructionModifiers(settlement)` and apply `applyConstructionModifiers(spec, mods)` to `requiredGold` and `beatsRequired`.
   - Also in `dm_promote_founding_city` (new DM sub-action on `settlement_action`): lets the DM manually promote the Floor 1 Home Settlement to `'founding_city'` and/or toggle `isSpawnCity` (`true`/`false`, clearing `isSpawnCity` on any other settlement so only one Spawn City is active), syncing `founderNames` from current Adventurers.
   - When `createNewCharacterRecord` runs (`server/src/services/gameHelpers.ts`), if any settlement has `isSpawnCity === true`, set the new character's initial `notes` to `"Arrived at ${spawnCity.name} — founded by ${founderList}."` and seed their `playerPositions` in that settlement.

### 4.4 Client UI (`client/src/`)

1. **Linked City Jump inside Beat (`BeatDetailView.tsx` & `VttContext.tsx`):**
   - Add `requestedSettlementId` / `setRequestedSettlementId` in `VttContext` (alongside `requestedNavTab`).
   - When a `StoryBeat` has `linkedSettlementId`, show a prominent **"🏰 Visit [City Name]"** button in `BeatDetailView` (for both DM and Adventurers) that sets `requestedSettlementId` + `requestedNavTab('settlement')` and closes the beat overlay cleanly.
   - Show a compact **"🏆 Victory Unlocks"** preview pill bar on beats with `completionUnlocks` (and list granted unlocks inside `StoryBeatFinishedModal.tsx` when the beat resolves, with a quick **"⚔️ Open Job Picker"** button if a Job was unlocked and **"🏘️ Visit Settlement"** if a Builder Pact was granted).
2. **Allied Builder Pacts & Founding City Banner (`PlayerSettlementTab.tsx` & `DmSettlementTab.tsx`):**
   - On the Home Settlement card/header:
     - Show **Settlement Tier badge** (`🏕️ Camp`, `🛡️ Outpost`, `🏘️ Village`, `👑 Founding City`) + **Founders** plaque (e.g., *"Founded by Kael"*).
     - Show active **Allied Builder Pacts** pill (e.g., `🦫 King Whiskers' Beaver Builders: −30% Gold • −1 Beat`) and display discounted Gold/Beat costs in the construction panel (`TownInspectorModal.tsx`).
     - In `DmSettlementTab`, add a DM toggle/button for **"👑 Promote to Founding City / Newbie Spawn City"** on the Home Settlement.
3. **DM Beat Editor (`DmStoryTab.tsx`):**
   - Allow DMs to view/attach `completionUnlocks` (Quick-add Job Unlock or Allied Builder Pact) on any Story Beat so they aren't limited to the Session Generator.

---

## 5. What's Left to the Builder

- Exact CSS styling/colors for the Founding City badge, Builder Pact pill, and Visit City button (match existing dark-obsidian / gold / cyan theme tokens).
- Exact regex heuristics for parsing region/ruler/boss/unlock lines in `sessionPlanActions.ts` and `beatCrafter.ts`, plus unit/integration tests in **Suite 46** of `tests/integration.test.ts`.
- Exact default boss stats for `Pig King Boardarius` (use existing `scaleMonsterForFloor` with Boss HP/AC/skills profile).
- Whether `Settlement` tier upgrades automatically emit a celebratory Chronicle/Toast when crossing from `camp → outpost → village → founding_city` (recommended: yes, idempotent).
