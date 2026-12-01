# Combat FX Modal Choreography — Short Design Doc

**Date:** 2026-11-27  
**Size:** Medium client UX choreography fix  
**Selected Approach:** Approach A — Shared Combat FX Gate in `VttContext` + Buffered Playback in `BeatArenaCanvas`

## Intent & Why
Previously, `BeatArenaCanvas` played `state.recentArenaFx` animations immediately on SSE arrival—while `AttackRollModal` or `CombatClashModal` was still open over the canvas—and `MonsterDefeatedModal` / `StoryBeatFinishedModal` / `TurnNotificationModal` would pop up immediately, hiding the slash, projectile, or spell burst.

This fix enforces the exact RPG combat sequence:
**Roll/Clash Modal → Attack/Spell Animation (~500–740ms) → Follow-up Modal (Defeat / Victory / Next Turn)**

## Approaches Considered
- **Approach A (Chosen):** Shared `combatClashOpen` and `arenaFxBusy` gate in `VttContext`, buffered FX queue in `BeatArenaCanvas`, `targetHitProgress` slain-token fade in `drawBeatArena.ts`, and `2200ms` zero-stall failsafe.
- **Approach B (Local `setTimeout`):** Doesn't coordinate SSE-driven `StoryBeatFinishedModal` or `TurnNotificationModal` and vanishes slain monsters before impact.
- **Approach C (Full State Snapshot Replay):** High complexity and risky for live multiplayer SSE sync.

## Exact Changes
1. `client/src/canvas/arenaFx.ts`: Add `hasSeen`, `hasActiveCombatFx`, `targetHitProgress` map, staggered `startTime` support, and slightly longer post-modal combat durations (`500–740ms`).
2. `client/src/canvas/drawBeatArena.ts`: Keep freshly slain monsters visible and fading out on impact while `targetHitProgress` is active.
3. `client/src/context/VttContext.tsx`: Add `combatClashOpen` & `arenaFxBusy` with a `2200ms` zero-stall failsafe.
4. `client/src/components/modals/CombatClashModal.tsx`: Report `setCombatClashOpen(isClashVisible)`.
5. `client/src/components/arena/BeatArenaCanvas.tsx`: Buffer `recentArenaFx` while roll/clash/dice modals are open, flush on close, and release `arenaFxBusy` ~140ms after the last combat FX finishes.
6. `MonsterDefeatedModal.tsx`, `StoryBeatFinishedModal.tsx`, `TurnNotificationModal.tsx`: Wait until `!arenaFxBusy && !attackRollRequest && !combatClashOpen`.
