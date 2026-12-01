# Multi-Group Beat Manifest & Intuitive Auto-Roster Synthesis (Option A)

**Date:** 2026-11-30
**Status:** Approved (`Option A`)

## Problem
1. `manifestBeatFromPrompt` in `server/src/services/beatCrafter.ts` previously extracted only the first quantity (`parseMonsterQuantity`) and a single bestiary entry (`pickBestiaryMonster`), so prompts like `"4 goblins and 1 goblin archer"` spawned `4 × Goblin Archer` instead of `4 × Goblin` + `1 × Goblin Archer`.
2. Partial word matching allowed `"goblin"` to falsely match `"Goblin Archer"` when no plain melee `"Goblin"` existed in `bestiary`.
3. Missing monsters, NPCs, and named treasures/equipment were either substituted or dropped instead of being synthesized and saved into the DM's reusable campaign rosters.

## Design (Option A — Stage in Draft, Save on Create)
1. **Multi-Group Monster Parsing & Faithful Matching (`beatCrafter.ts`):**
   - Split prompts into `<qty> <creature phrase>` groups across `and`, `,`, `&`, `+`, `with`, stripping trailing location/action/loot clauses (`at`, `near`, `ambush`, `guarding`, `holding`, `with a ...`).
   - Match each singularized phrase against `bestiary` without letting a generic phrase (`"goblin"`) match a specialized variant (`"Goblin Archer"`).
   - Synthesize missing monsters with floor-scaled stats, `rangeSpaces` (1 melee, 4–5 ranged), `iconId`, and `attackArea`.
2. **Intuitive NPC & Treasure/Equipment Synthesis (`beatCrafter.ts`):**
   - Extract named/role NPCs (e.g. `"wounded scout named Rowan"`) and named items/equipment (e.g. `"guarding a Frostbite Blade"`) if not already present in `npcRoster` / `treasureCatalog`.
   - Synthesize floor-scaled `NpcEntry` and `TreasureEntry` (inferring `category`, `slot`, dice/AC/DR/heal stats) and return them in `draft.newRosterEntries` (`{ monsters, npcs, treasures }`).
   - Keep `manifest_beat_draft` strictly read-only so re-rolling prompts never pollutes rosters.
3. **Draft Preview (`NEW` Badges) & Deduplicated Upsert (`DmStoryTab.tsx`, `storyActions.ts`):**
   - Display a `NEW` badge on newly synthesized monsters, NPCs, and treasures in the Beat Composer.
   - Add a pre-checked `"Save new entries to rosters"` toggle beside **Create Beat**; prune removed draft items before submission.
   - In `add_beat`, upsert `newRosterEntries` into `bestiary`, `npcRoster`, and `treasureCatalog` with case-insensitive name deduplication when `saveNewRosterEntries !== false`.

## Verification
- `npx tsc --noEmit -p client/tsconfig.json` and `npm run build`
- `npm test` (including new Suite 26 covering multi-group `"4 goblins and 1 goblin archer guarding a Frostbite Blade"`, NPC synthesis, read-only draft check, `add_beat` persistence, deduplication, and opt-out).
