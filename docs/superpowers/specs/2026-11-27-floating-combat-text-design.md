# Floating Combat Text & `HIT`/`MISS` Badges — Short Design Doc

**Date:** 2026-11-27  
**Size:** Medium full-stack VFX feature  
**Selected Approach:** Approach A — Arcade RPG Stacked Pop-Ups (`HIT`, `CRIT!`, `MISS`, Damage, Heal, & Reaction Badges)

## Intent & Why
Replace small, short-lived single-target floating text with crisp, unmistakable RPG combat callouts above **all Players, NPCs, and Monsters**—including secondary AoE targets, healing/buff spells, potions, and Reaction Clashes (`PARRIED!`, `BLOCKED` + leaked `-DMG`, `DODGED!`, `WARD`, `GUARD BROKEN`).

## Approaches Considered
- **Approach A (Chosen):** Independent `~1.15s` Canvas pop-up queue (`ActivePopup[]`) with dark status backing pills, bold outlined numbers, elastic pop-in bounce, auto-staggering per tile, and per-unit `unitPopups` across all units.
- **Approach B (Bare Outlined Text):** Slightly lower contrast over bright elemental bursts.
- **Approach C (HTML/DOM Overlay):** Harder to keep locked to canvas zoom, scroll, and `canvasShake`.

## Exact Changes
1. **`shared/types.ts`:** Export `ArenaFxPopupTone`, `ArenaFxUnitPopup`, and optional `unitPopups?: ArenaFxUnitPopup[]` on `ArenaFxEvent`.
2. **`server/src/actions/combat/damageAndReactions.ts`, `monsterActions.ts`, `itemActions.ts`:** Populate `unitPopups` for primary & secondary AoE hits, misses, friendly fire, reactions, healing/buff spells, and potions.
3. **`client/src/canvas/arenaFx.ts`:** Independent `ActivePopup[]` layer (`1150ms`) with elastic pop-in, vertical stagger, rounded status badge pill + bold impact number, while keeping `hasActiveCombatFx` tied strictly to `effects` so follow-up modals never stall.
