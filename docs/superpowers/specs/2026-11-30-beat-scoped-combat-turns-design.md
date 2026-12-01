# Beat-Scoped Combat Turns & Per-Beat Snapshots (Hybrid A + B)

**Date:** 2026-11-30
**Status:** Approved (`Approach A + B`)

## Problem
`state.combat.combatants` was global across all story beats. When a monster from an earlier beat remained alive and a new combat beat was opened or spawned, `roll_all` / `next_turn` / `prev_turn` could land on an off-beat monster (e.g. `Goblin Archer #1` from a previous beat), leaving `DmCombatHud` stuck on `"Waiting on Goblin Archer #1's Turn"` with no monster actions and blocking Adventurer turns.

## Design (Hybrid A + B)
1. **Shared Types (`shared/types.ts`):**
   - Add `BeatCombatSnapshot` (`{ round, turnIndex, combatants }`), `StoryBeat.savedCombat`, and `GameState.combat.activeBeatId`.
2. **Per-Beat Snapshot & Sync (`server/src/services/beatCombatSync.ts`):**
   - `saveCombatSnapshotToBeat(state, beatId?)`: saves the active `round`, `turnIndex`, and beat-filtered `combatants` onto `beat.savedCombat`.
   - `syncCombatToBeat(state, beatId, { forceRebuild? })`: saves any previous beat's snapshot first, then either restores `beat.savedCombat` (pruning dead/off-beat monsters and appending newly spawned ones) or rebuilds initiative strictly from Adventurers + living monsters on `beat.arena.tokens`.
3. **Server Actions (`initiativeAndDice.ts`, `storyActions.ts`):**
   - Add `sync_beat_combat` sub-action, pass `beatId` through `roll_all`, `next_turn`, `prev_turn`, `end_turn`, and `run_ai_dm`, skip any off-beat monsters, and auto-sync on `present_beat` / `spawn_beat_monsters` / `retry_beat_combat`.
4. **Client Combat HUDs (`DmCombatHud.tsx`, `PlayerCombatHud.tsx`, `BeatActionTrays.tsx`, `BeatInitiativePanel.tsx`):**
   - Pass `beatId: beat.id` on all `initiative_action` calls, auto-sync when entering an out-of-sync combat beat, and show a 1-click `Sync Turn Order to This Beat` fallback button if ever out of sync.
