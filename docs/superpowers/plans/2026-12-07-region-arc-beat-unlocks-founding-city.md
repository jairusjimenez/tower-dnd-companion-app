# Region Arc, Beat Completion Unlocks & Founding City Progression Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect raw DM region/king/boss/unlock chapter notes (starting with Radiakins / King Whiskers / Pig King Boardarius / Mage) into linked Biome Cities, idempotent beat-completion unlocks (Jobs + Allied Builder Pacts), discounted Home Settlement construction, and Founding City / Newbie Spawn City progression.

**Architecture:** Reuse existing Biome Cities (`cityCrafter.ts`), Story Beats (`narration` + `combat`), Campaign Job Registry (`shared/jobs.ts`), and Floor 1 Home Settlement (`findOrCreatePartyFloorSettlement`). Add `BeatUnlockReward` (`job | npc | building | builder_pact`), `linkedSettlementId`, and `completionUnlocks` to `StoryBeat`; add `builderPacts`, `settlementTier`, `founderNames`, and `isSpawnCity` to `Settlement`; wire idempotent unlock granting on beat resolution and construction discount calculation on `start_or_fund_building`.

**Tech Stack:** TypeScript monorepo (`shared/`, `server/` Fastify 5, `client/` React 18 + Vite 6), integration test runner (`tsx tests/integration.test.ts`).

**Spec:** `docs/superpowers/specs/2026-12-07-region-arc-beat-unlocks-founding-city-design.md`

## Global Constraints
- Always refer to players as **Adventurers**, never `Climbers`.
- Windows PowerShell 5.1 shell: use `;` instead of `&&`/`||`, run `npm test` with `BypassSandbox: true`, run `tsc` and `npm run build` sandboxed.
- All React hooks must remain above any early returns.
- For now, `builder_pact` and party-home beat unlocks always target the unified **Floor 1 Home Settlement** via `findOrCreatePartyFloorSettlement(ctx.state, 1)` unless an explicit `targetSettlementId` is specified (future-proofing for every-10-floors settlements on 10F, 20F, etc.).
- Multiple Builder Pacts cap total Gold discount at `50%` and clamp `beatsRequired` to a minimum of `1` Beat (or `0` only if `spec.beatsRequired <= 0`).
- Beat completion unlocks must be strictly idempotent (`beat.completionUnlocksGranted = true`) and never duplicate Jobs, Residents, Buildings, or Builder Pacts.
- Never unset `beat.presented = false` on beat resolution so `StoryBeatFinishedModal` stays visible for Adventurers.

## Review Focus
1. **Re-resolving or refreshing a beat with `completionUnlocks`:** Calling `update_beat` (`status: 'resolved'`) twice or triggering victory + `update_beat` must grant Jobs, Builder Pacts, and Beaver Builder resident **exactly once**.
2. **Multiple stacked Builder Pacts exceeding 50% discount or dropping `beatsRequired` below 1:** `computeSettlementConstructionModifiers` + `applyConstructionModifiers` must cap Gold discount at `50%`, cap beat reduction at `2`, and keep `beatsRequired >= 1` for any building whose base `beatsRequired >= 1`.
3. **Floor 2+ Region Boss beat granting a `builder_pact`:** Even when `beat.floor === 2`, the pact must attach to the unified Floor 1 Home Settlement (`settlement-primary`), not spawn a split Floor 2 camp.
4. **Duplicate Biome City creation on re-manifesting the same Region notes:** Running `manifest_session_outline` / creating a `Radiakins` arrival beat twice must reuse the existing `Radiakins` city (case-insensitive match) instead of creating duplicate cities.
5. **Single active `isSpawnCity` invariant & new character spawn seeding:** Promoting/toggling `isSpawnCity: true` must clear `isSpawnCity` on any other settlement, and creating a new character via `createNewCharacterRecord` must seed their origin note with the Spawn City name + founders list and place them in `spawnCity.playerPositions`.

---

## File Structure

- `shared/types.ts` — Add `BeatUnlockReward`, `SettlementTier`, `SettlementBuilderPact`, `flavorText` on `job` reward; extend `StoryBeat` (`linkedSettlementId`, `completionUnlocks`, `completionUnlocksGranted`) and `Settlement` (`builderPacts`, `settlementTier`, `founderNames`, `isSpawnCity`).
- `shared/jobs.ts` — Enrich default `mage` description with Spirits of Nature elemental lore.
- `shared/settlements.ts` — Add pure helpers `computeSettlementConstructionModifiers`, `applyConstructionModifiers`, `computeSettlementTier`, and `SETTLEMENT_TIER_META`.
- `server/src/services/beatUnlocks.ts` *(new)* — Unified idempotent `grantBeatCompletionUnlocks(ctx, beat)` + `parseBeatUnlocksFromNotes(notes)` + `autoLinkRegionCityForBeat(ctx, beat, rawNotes)`.
- `server/src/actions/combat/combatVictory.ts` — Call `grantBeatCompletionUnlocks(ctx, beat)` on combat victory.
- `server/src/actions/storyActions.ts` — Support `linkedSettlementId` and `completionUnlocks` on `create_beat`/`update_beat`; auto-link region city & parse unlocks on beat creation; call `grantBeatCompletionUnlocks(ctx, beat)` on `status === 'resolved'`.
- `server/src/actions/settlementActions.ts` — Apply Builder Pact discounts in `start_or_fund_building`, recalculate `settlementTier` on building completion, add `dm_promote_founding_city` sub-action.
- `server/src/services/gameHelpers.ts` — Update `createNewCharacterRecord` to seed Spawn City origin note + `playerPositions`, and update `advanceSettlementConstructionOnBeatResolved` to recalculate `settlementTier`.
- `server/src/actions/sessionPlanActions.ts` — Improve `parseOutlineFallback` & Gemini `system_instruction` to split Region Arrival (Scene) and Boss Defeat (Combat) beats cleanly on `Sub Chapter` / `HELP DEFEAT` / `GO TO THE NEXT REGION` notes.
- `server/src/services/beatCrafter.ts` — Recognize named Bosses (e.g., `Pig King Boardarius`) and `<Job> UNLOCKED` / `HELP WITH THE CONSTRUCTION` notes when crafting beat drafts.
- `client/src/context/VttContext.tsx` — Add `requestedSettlementId` / `setRequestedSettlementId` alongside `requestedNavTab`.
- `client/src/components/arena/BeatDetailView.tsx` — Render **🏰 Visit [City Name]** CTA when `beat.linkedSettlementId` is set, and **🏆 Completion Unlocks** preview chips when `beat.completionUnlocks` is set.
- `client/src/components/modals/StoryBeatFinishedModal.tsx` — Show granted `completionUnlocks` summary + **⚔️ Open Job Picker** (if a Job unlocked) and **🏘️ Visit Settlement** (if a Builder Pact/NPC/Building unlocked).
- `client/src/components/dm/DmStoryTab.tsx` — Add quick-add **Completion Unlocks** (Job Unlock / Allied Builder Pact) controls in the Beat Editor / Composer.
- `client/src/components/player/PlayerSettlementTab.tsx` & `client/src/components/dm/DmSettlementTab.tsx` & `client/src/components/modals/TownInspectorModal.tsx` — Honor `requestedSettlementId`, display Settlement Tier badge, Founders plaque, active Builder Pacts pill, discounted Gold/Beat costs, and DM **👑 Promote to Founding City / Spawn City** controls.
- `tests/integration.test.ts` — Add **Suite 46** covering the full Radiakins / King Whiskers / Boardarius / Mage / Builder Pact / Founding City / Spawn City flow plus all 5 Review Focus cases.

---

### Task 1: Shared Types, Builder Pact Modifiers & Founding City Tier Helpers

**Files:**
- Modify: `shared/types.ts:1161-1254`, `shared/types.ts:1750-1776`
- Modify: `shared/jobs.ts:48-64`
- Modify: `shared/settlements.ts` (append exported helpers)

**Interfaces:**
- Produces in `shared/types.ts`:
  - `export type SettlementTier = 'camp' | 'outpost' | 'village' | 'founding_city';`
  - `export interface SettlementBuilderPact { id: string; allyName: string; allyRegion: string; goldDiscountPct: number; beatReduction: number; sourceBeatId?: string; grantedAt: string; }`
  - `export type BeatUnlockReward = HubUnlockReward | { id: string; kind: 'builder_pact'; allyName: string; allyRegion: string; goldDiscountPct: number; beatReduction: number; residentName?: string; targetSettlementId?: string; label: string };`
  - `HubUnlockReward` `kind: 'job'` variant gains optional `flavorText?: string`.
  - `StoryBeat` gains `linkedSettlementId?: string | null; completionUnlocks?: BeatUnlockReward[]; completionUnlocksGranted?: boolean;`.
  - `Settlement` gains `builderPacts?: SettlementBuilderPact[]; settlementTier?: SettlementTier; founderNames?: string[]; isSpawnCity?: boolean;`.
- Produces in `shared/settlements.ts`:
  - `export const SETTLEMENT_TIER_META: Record<SettlementTier, { label: string; icon: string; badgeClass: string; summary: string }>`
  - `export function computeSettlementConstructionModifiers(settlement?: Partial<Settlement> | null): { totalGoldDiscountPct: number; totalBeatReduction: number }`
  - `export function applyConstructionModifiers(spec: { requiredGold: number; beatsRequired: number }, mods: { totalGoldDiscountPct: number; totalBeatReduction: number }): { requiredGold: number; beatsRequired: number }`
  - `export function computeSettlementTier(settlement?: Partial<Settlement> | null): SettlementTier`

- [ ] **Step 1: Add types to `shared/types.ts` and update `mage` lore in `shared/jobs.ts`**
  Add `SettlementTier`, `SettlementBuilderPact`, `BeatUnlockReward`, `flavorText?` on the `job` variant of `HubUnlockReward`, and the new optional fields on `StoryBeat` and `Settlement`. Update `STARTER_JOB_CATALOG`'s `mage` description to: `'Elemental channeler attuned with the Spirits of Nature, weaving Fire, Water, Wind, Earth, Light, and Dark mana.'`.

- [ ] **Step 2: Implement pure helpers in `shared/settlements.ts`**
  Implement:
  - `computeSettlementConstructionModifiers`: sums `builderPacts`, clamping `totalGoldDiscountPct` to `0..50` and `totalBeatReduction` to `0..2`.
  - `applyConstructionModifiers`: `requiredGold = Math.max(0, Math.round(spec.requiredGold * (1 - mods.totalGoldDiscountPct / 100)))`; `beatsRequired = spec.beatsRequired <= 0 ? 0 : Math.max(1, spec.beatsRequired - mods.totalBeatReduction)`.
  - `computeSettlementTier`: if `settlement?.kind === 'city'` or `settlement?.settlementTier === 'founding_city'`, return `'founding_city'`; else count `activeBuildings = buildings.filter(b => b.level >= 1).length`, `hasLv2 = buildings.some(b => b.level >= 2)`, `residentsCount = (settlement?.residents || []).length`, `pactsCount = (settlement?.builderPacts || []).length`:
    - `activeBuildings >= 5 && hasLv2 && (pactsCount >= 1 || residentsCount >= 3)` → `'founding_city'`
    - `activeBuildings >= 4 && (residentsCount >= 2 || pactsCount >= 1 || hasLv2)` → `'village'`
    - `activeBuildings >= 3` → `'outpost'`
    - otherwise `'camp'`.

- [ ] **Step 3: Verify TypeScript compilation**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p tsconfig.server.json; npx tsc --noEmit -p client/tsconfig.json`
  Expected: exits `0` with zero errors.

- [ ] **Step 4: Commit**
  `git add shared/types.ts shared/jobs.ts shared/settlements.ts; git commit -m "feat(shared): add BeatUnlockReward, Builder Pact modifiers, and Founding City tier helpers"`

---

### Task 2: Unified Beat Completion Unlocks Service & Combat/Story Resolution Hooks

**Files:**
- Create: `server/src/services/beatUnlocks.ts`
- Modify: `server/src/actions/combat/combatVictory.ts:60-69`
- Modify: `server/src/actions/storyActions.ts` (`create_beat`, `update_beat`)

**Interfaces:**
- Consumes: `BeatUnlockReward`, `SettlementBuilderPact`, `resolveJobDefinition`, `computeSettlementTier` from `shared`; `findOrCreatePartyFloorSettlement`, `pushSystemToast`, `recordChronicleEvent` from `server/src/services/gameHelpers.ts`; `manifestCityFromPrompt` from `server/src/services/cityCrafter.ts`.
- Produces in `server/src/services/beatUnlocks.ts`:
  - `export function grantBeatCompletionUnlocks(ctx: ActionRequestContext, beat: StoryBeat): string[]`
  - `export function parseBeatUnlocksFromNotes(notes: string, contextText?: string): BeatUnlockReward[]`
  - `export function autoLinkRegionCityForBeat(ctx: ActionRequestContext, beat: StoryBeat, rawNotes: string): Settlement | null`

- [ ] **Step 1: Create `server/src/services/beatUnlocks.ts`**
  - `grantBeatCompletionUnlocks(ctx, beat)`:
    - Early-return `[]` if `!beat.completionUnlocks?.length || beat.completionUnlocksGranted`.
    - Set `beat.completionUnlocksGranted = true`.
    - For each reward:
      - `job`: `resolveJobDefinition(r.jobId)`, append `r.flavorText` to description if provided, insert into `ctx.state.unlockedJobs` idempotently by `id`.
      - `npc`: attach to `findOrCreatePartyFloorSettlement(ctx.state, 1)` idempotently by `role` (or `name` if `role === 'villager'`).
      - `building`: activate Lv 1 in `findOrCreatePartyFloorSettlement(ctx.state, 1)` idempotently.
      - `builder_pact`: resolve target settlement via `r.targetSettlementId` (if found) or `findOrCreatePartyFloorSettlement(ctx.state, 1)`; attach `SettlementBuilderPact` idempotently by `(allyRegion, allyName)` (clamping `goldDiscountPct` to `5..50`, `beatReduction` to `0..2`); optionally recruit `residentName` as a `'villager'` resident (idempotent by name); populate `settlement.founderNames` from `Object.values(ctx.state.characters).map(c => c.name)` if empty; update `settlement.settlementTier = computeSettlementTier(settlement)`.
    - Also scan `ctx.state.settlements` for any `CityQuest` where `q.linkedBeatId === beat.id && q.status !== 'completed'`, marking it `'completed'` and granting its `rewardStanding` (capped `-100..100`) to that city's `economy.standing`.
    - Emit one `STORY UNLOCKS GRANTED!` toast and one Chronicle event when `unlockedLabels.length > 0`.
  - `parseBeatUnlocksFromNotes(notes, contextText)`:
    - Detects `<Job> UNLOCKED` (e.g., `MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU`) → produces `kind: 'job'` with `flavorText` captured after `-`/`:`.
    - Detects `HELP WITH THE CONSTRUCTION OF SETTLEMENT` / `CONSTRUCT.*SETTLEMENT` (either in `notes` or `contextText`, extracting ally ruler/region names like `King Whiskers` / `Radiakins` if present) → produces `kind: 'builder_pact'` (`goldDiscountPct: 30, beatReduction: 1, residentName: 'Master Timberpaw (Beaver Builder)'`).
  - `autoLinkRegionCityForBeat(ctx, beat, rawNotes)`:
    - Detects `NEXT REGION[:\s]+"?([A-Za-z0-9\s'-]+)"?` or `REGION OF ([A-Za-z0-9\s'-]+)` with a named ruler (`KING [A-Za-z]+`, `QUEEN [A-Za-z]+`, etc.).
    - Looks up existing city in `ctx.state.settlements` by case-insensitive `name` match; if absent, creates one via `manifestCityFromPrompt({ prompt: rawNotes, floor: beat.floor || 1, name: regionName })` and appends to `ctx.state.settlements` (with `kind: 'city'`, `allowVisitors: true`).
    - Sets `beat.linkedSettlementId = city.id` and returns `city`.

- [ ] **Step 2: Wire `grantBeatCompletionUnlocks` into `combatVictory.ts` and `storyActions.ts`**
  - In `combatVictory.ts` (`checkAndTriggerBeatVictory`), call `grantBeatCompletionUnlocks(ctx, beat)` right after `syncLinkedExplorationHubOnBeatEnd`.
  - In `storyActions.ts`:
    - In `create_beat`: accept optional `linkedSettlementId` and `completionUnlocks` from payload; if `completionUnlocks` is omitted, auto-parse via `parseBeatUnlocksFromNotes(beat.narration + '\n' + (beat.dmSecret || ''))`; if `linkedSettlementId` is omitted and `beat.beatType === 'narration'`, run `autoLinkRegionCityForBeat(ctx, beat, rawSourceText)`.
    - In `update_beat`: allow DM to update `linkedSettlementId` and `completionUnlocks`; when `beat.status === 'resolved'`, call `grantBeatCompletionUnlocks(ctx, beat)`.

- [ ] **Step 3: Verify TypeScript compilation**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p tsconfig.server.json`
  Expected: exits `0`.

- [ ] **Step 4: Commit**
  `git add server/src/services/beatUnlocks.ts server/src/actions/combat/combatVictory.ts server/src/actions/storyActions.ts; git commit -m "feat(server): add idempotent beat completion unlocks and auto-linked region cities"`

---

### Task 3: Settlement Builder Pact Discounts, Founding City Promotion & Spawn City Seeding

**Files:**
- Modify: `server/src/actions/settlementActions.ts:1325-1402` (plus new `dm_promote_founding_city` sub-action)
- Modify: `server/src/services/gameHelpers.ts:680-730`, `server/src/services/gameHelpers.ts:1120-1160`

**Interfaces:**
- Consumes: `computeSettlementConstructionModifiers`, `applyConstructionModifiers`, `computeSettlementTier` from `shared/settlements.ts`.
- Produces:
  - `settlement_action` `subAction: 'dm_promote_founding_city'` accepting `{ settlementId, promoteToFoundingCity?: boolean, isSpawnCity?: boolean }`, returning `{ ok: true, settlement }`.
  - Discounted `requiredGold` and `beatsRequired` on `start_or_fund_building`.
  - Spawn City seeding in `createNewCharacterRecord`.

- [ ] **Step 1: Apply Builder Pact modifiers in `settlementActions.ts` (`start_or_fund_building`)**
  When initializing a new building (`!existing`) or starting an upgrade (`existing.status === 'active'`), compute `const mods = computeSettlementConstructionModifiers(settlement)` and `const adjusted = applyConstructionModifiers(spec, mods)` and assign `requiredGold: adjusted.requiredGold` and `beatsRequired: adjusted.beatsRequired`.

- [ ] **Step 2: Add `dm_promote_founding_city` sub-action in `settlementActions.ts`**
  DM-only (`403` for non-DM). When `payload.promoteToFoundingCity === true`, set `settlement.settlementTier = 'founding_city'` and populate `settlement.founderNames` from all existing characters if empty. When `typeof payload.isSpawnCity === 'boolean'`: if `true`, clear `isSpawnCity = false` on all other settlements in `ctx.state.settlements`, set `settlement.isSpawnCity = true`, set `settlement.allowVisitors = true`, and populate `founderNames` if empty; if `false`, set `settlement.isSpawnCity = false`. Emit toast + Chronicle entry + `commitState(ctx)`.

- [ ] **Step 3: Update `gameHelpers.ts` for tier recalculation & Spawn City character seeding**
  - In `advanceSettlementConstructionOnBeatResolved`, after a building completes, recalculate `settlement.settlementTier = computeSettlementTier(settlement)` (preserving `'founding_city'` if already promoted) and sync `founderNames` if empty.
  - In `createNewCharacterRecord`, check `const spawnCity = (state.settlements || []).find((s) => s.isSpawnCity);`. If found, set `char.notes` to `Arrived at ${spawnCity.name}${spawnCity.founderNames?.length ? ` (founded by ${spawnCity.founderNames.join(', ')})` : ''}.` and seed `spawnCity.playerPositions[char.id]` at `SETTLEMENT_VISITOR_GATE`.

- [ ] **Step 4: Verify TypeScript compilation**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p tsconfig.server.json`
  Expected: exits `0`.

- [ ] **Step 5: Commit**
  `git add server/src/actions/settlementActions.ts server/src/services/gameHelpers.ts; git commit -m "feat(settlement): apply Builder Pact construction discounts, Founding City promotion, and Spawn City seeding"`

---

### Task 4: Session Generator & Beat Crafter Region/King/Boss/Unlock Parsing

**Files:**
- Modify: `server/src/actions/sessionPlanActions.ts:15-185`, Gemini `system_instruction`
- Modify: `server/src/services/beatCrafter.ts`

**Interfaces:**
- Consumes: `parseBeatUnlocksFromNotes`, `autoLinkRegionCityForBeat` from `server/src/services/beatUnlocks.ts`.
- Produces: Clean 2-beat Region Arrival (`narration`) + Boss Defeat (`combat` with `completionUnlocks` and floor-scaled Boss encounter) outlines from `manifest_session_outline`, and automatic `completionUnlocks` + `linkedSettlementId` when manifesting beats from a planned session.

- [ ] **Step 1: Enhance `sessionPlanActions.ts` (`parseOutlineFallback` & Gemini prompt)**
  - Recognize leading `^\d+(?:st|nd|rd|th)\s+sub\s*chapter\b` as a valid `sessionTitle`.
  - Extend `sectionHeaderRe` to split on `^\s*(?:help\s+defeat|defeat\s+the|boss\s*[:\-]|go\s+to\s+the\s+next\s+region)\b/i`.
  - In `inferBeatTypeFromText`: when a block describes visiting a region/king (`go to the next region` / `region of` / `king of`) **without** `defeat`/`boss`/`combat` keywords, classify it as `'narration'` (Region Arrival scene) rather than `'exploration'`, while blocks with `defeat` / `boss` / `pig king` classify as `'combat'`.
  - Preserve full session context note (`rawNotes`) on the generated `CampaignSession` (or carry the settlement-construction ally hint onto the boss outline item's `promptHint`) so the Boss beat knows King Whiskers' Beaver Builders unlock when Boardarius falls.
  - Update Gemini `system_instruction` to instruct keeping Region Arrival (Scene/Narration) and Boss Defeat (Combat) as separate beats when notes describe visiting a ruler/region and defeating a named boss.

- [ ] **Step 2: Enhance `beatCrafter.ts` for named Bosses & `completionUnlocks`**
  - When drafting a `combat` beat whose prompt mentions a named ruler/boss (e.g. `Pig King - Boardarius` or `Boardarius`), seed a floor-scaled Boss `BeatEncounterSpec` (`Pig King Boardarius`, `maxHp` scaled as a Floor Boss, `iconId: 'orc'`) instead of generic goblins.
  - Attach `completionUnlocks: parseBeatUnlocksFromNotes(prompt, sessionNotes)` to the drafted beat when unlock/ally lines are present.

- [ ] **Step 3: Verify TypeScript compilation**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p tsconfig.server.json`
  Expected: exits `0`.

- [ ] **Step 4: Commit**
  `git add server/src/actions/sessionPlanActions.ts server/src/services/beatCrafter.ts; git commit -m "feat(sessions): parse Region Arrival + Boss Defeat + Unlock notes in Session Generator and Beat Crafter"`

---

### Task 5: Client Beat Linked-City Jump, Completion Unlocks UI & DM Unlock Controls

**Files:**
- Modify: `client/src/context/VttContext.tsx`
- Modify: `client/src/components/arena/BeatDetailView.tsx`
- Modify: `client/src/components/modals/StoryBeatFinishedModal.tsx`
- Modify: `client/src/components/dm/DmStoryTab.tsx`

**Interfaces:**
- Consumes: `StoryBeat.linkedSettlementId`, `StoryBeat.completionUnlocks`, `StoryBeat.completionUnlocksGranted`.
- Produces:
  - `requestedSettlementId: string | null` and `setRequestedSettlementId: (id: string | null) => void` on `useVtt()`.
  - `🏰 Visit [City Name]` CTA inside `BeatDetailView.tsx`.
  - Granted unlocks section + **⚔️ Open Job Picker** / **🏘️ Visit Settlement** CTAs inside `StoryBeatFinishedModal.tsx`.
  - Quick-add **Completion Unlocks** controls in `DmStoryTab.tsx`.

- [ ] **Step 1: Add `requestedSettlementId` to `VttContext.tsx`**
  Add `const [requestedSettlementId, setRequestedSettlementId] = useState<string | null>(null);` and expose it in `VttContextValue` (matching `requestedNavTab`).

- [ ] **Step 2: Add Linked City CTA & Unlock Preview Chips to `BeatDetailView.tsx`**
  - If `beat.linkedSettlementId` resolves to a settlement in `state.settlements`, render a prominent **🏰 Visit {linkedCity.name}** button in the beat header/action bar that calls `setRequestedSettlementId(linkedCity.id); setRequestedNavTab('settlement'); setActiveBeatDetailId(null);`.
  - If `beat.completionUnlocks?.length`, render compact reward pills (`🏆 Victory Unlocks: 🔮 Mage • 🦫 King Whiskers' Beaver Builders`) showing whether already granted (`✓ Unlocked`).

- [ ] **Step 3: Show Granted Completion Unlocks in `StoryBeatFinishedModal.tsx`**
  - When `beat.completionUnlocks?.length && beat.completionUnlocksGranted`, display a **🏆 Unlocked Rewards** box listing each reward label (and job flavor text if present).
  - Add **⚔️ Open Job Picker** button if a `job` unlock was granted (opening `JobPickerModal` or navigating to Player Jobs), and **🏘️ Visit Settlement** button if a `builder_pact` / `npc` / `building` unlock was granted (targeting the Floor 1 Home Settlement).

- [ ] **Step 4: Add DM Quick-Add Completion Unlocks in `DmStoryTab.tsx`**
  In the beat edit/details panel, let the DM view existing `completionUnlocks` and quick-add a **Job Unlock** (dropdown of `STARTER_JOB_CATALOG` + optional flavor text) or **Allied Builder Pact** (ally name, region, discount %, beat reduction) via `story_action` `update_beat`.

- [ ] **Step 5: Verify client TypeScript compilation**
  Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json`
  Expected: exits `0`.

- [ ] **Step 6: Commit**
  `git add client/src/context/VttContext.tsx client/src/components/arena/BeatDetailView.tsx client/src/components/modals/StoryBeatFinishedModal.tsx client/src/components/dm/DmStoryTab.tsx; git commit -m "feat(client): add Visit Linked City CTA, Victory Unlocks UI, and DM unlock controls"`

---

### Task 6: Client Founding City Progression, Builder Pact UI & Integration Test Suite 46

**Files:**
- Modify: `client/src/components/player/PlayerSettlementTab.tsx`
- Modify: `client/src/components/dm/DmSettlementTab.tsx`
- Modify: `client/src/components/modals/TownInspectorModal.tsx`
- Modify: `tests/integration.test.ts` (append Suite 46)

**Interfaces:**
- Consumes: `SETTLEMENT_TIER_META`, `computeSettlementConstructionModifiers`, `applyConstructionModifiers`, `computeSettlementTier` from `@shared/index`; `requestedSettlementId` from `VttContext`; `dm_promote_founding_city` server action.

- [ ] **Step 1: Honor `requestedSettlementId` & display Founding City + Builder Pacts in `PlayerSettlementTab.tsx`, `DmSettlementTab.tsx`, and `TownInspectorModal.tsx`**
  - In both `PlayerSettlementTab` and `DmSettlementTab`: add a `useEffect` that watches `requestedSettlementId`; when set and matching a settlement in `state.settlements`, select that settlement and clear `setRequestedSettlementId(null)`.
  - On non-city Home Settlements, render:
    - **Settlement Tier badge** (`SETTLEMENT_TIER_META[computeSettlementTier(settlement)]`) + **👑 Newbie Spawn City** pill when `settlement.isSpawnCity`.
    - **Founders plaque** when `settlement.founderNames?.length` (`Founded by ...`).
    - **Active Allied Builder Pacts** banner (`🦫 King Whiskers' Beaver Builders: −30% Gold • −1 Beat`).
  - In `DmSettlementTab`, add DM buttons on the Home Settlement: **👑 Promote to Founding City** and **🌟 Toggle Newbie Spawn City** dispatching `settlement_action` `dm_promote_founding_city`.
  - In `TownInspectorModal.tsx`, compute `mods = computeSettlementConstructionModifiers(settlement)` and display the discounted `requiredGold` & `beatsRequired` (with original crossed-out or noted when discounted) on the construction card.

- [ ] **Step 2: Write Suite 46 in `tests/integration.test.ts`**
  Test the full end-to-end 3rd Sub Chapter + all 5 Review Focus cases:
  1. `manifest_session_outline` with the exact user notes (`3rd Sub Chapter / GO TO THE NEXT REGION: "RADIAKINS"... / KING WHISKERS / HELP DEFEAT THE PIG KING - BOARDARIUS / MAGE UNLOCKED - WITH THE SPIRITS OF NATURE HELPING YOU`) produces a Region Arrival (`narration`) beat and a Boss Defeat (`combat`) beat.
  2. Creating the Region Arrival beat auto-creates **Radiakins** (`kind: 'city'`, King Whiskers royalty) and sets `linkedSettlementId`; creating it a second time reuses the exact same Radiakins city (no duplicate).
  3. Creating and resolving the **Pig King Boardarius** combat beat (even when set to `floor: 2`) grants **Mage** (`unlockedJobs` with *"Spirits of Nature"* flavor) and **King Whiskers' Beaver Builders** (`builderPacts` + Beaver Builder resident) onto the **Floor 1 Home Settlement** (`settlement-primary`), and re-resolving does NOT duplicate any job, pact, or resident.
  4. Funding a new building on the Floor 1 Home Settlement applies the `−30%` Gold discount and `−1 Beat` reduction (and stacking a second 30% pact caps total Gold discount at `50%` and keeps `beatsRequired >= 1`).
  5. `dm_promote_founding_city` promotes the Floor 1 Home Settlement to `'founding_city'` and sets `isSpawnCity: true` (exclusively clearing any other settlement's `isSpawnCity`), and inviting/creating a new Adventurer seeds their origin notes with the Founding City + Founders list and places them in `spawnCity.playerPositions`.

- [ ] **Step 3: Run full verification (typecheck, production build, and all 46 integration test suites)**
  Run sandboxed: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p tsconfig.server.json; npx tsc --noEmit -p client/tsconfig.json; npm run build`
  Run `BypassSandbox: true`: `cd d:\Antigravity\dnd-vtt; npm test`
  Expected: `exit 0` and `ALL 46 PRODUCTION TEST SUITES PASSED!`.

- [ ] **Step 4: Commit**
  `git add client/src/components/player/PlayerSettlementTab.tsx client/src/components/dm/DmSettlementTab.tsx client/src/components/modals/TownInspectorModal.tsx tests/integration.test.ts; git commit -m "feat(town): add Founding City progression, Builder Pact construction UI, and Suite 46"`
