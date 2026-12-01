# Reaction Clash & Take-Hit VFX — Short Design Doc

**Date:** 2026-11-27  
**Size:** Medium full-stack VFX feature  
**Selected Approach:** Approach C — Manhwa Impact Reaction VFX (`parry`, `block`, `dodge`, `reaction_spell`, `take_hit` + Hit-Stop + Micro-Shake)

## Intent & Why
`resolveReactionAction` in [damageAndReactions.ts](file:///d:/Antigravity/dnd-vtt/server/src/actions/combat/damageAndReactions.ts) emitted zero `pushArenaFx` events, so resolving a Reaction Clash (Parry, Block, Dodge, Reaction Spell, or Take Hit) left the arena completely static.

## Approaches Considered
- **Approach C (Chosen):** Dedicated per-reaction 2-beat choreography + `90ms` hit-stop crunch on Parries/Crits + subtle arena canvas micro-shake + bright diagonal clash flash line (respecting `prefers-reduced-motion`).
- **Approach A (No Hit-Stop / Micro-Shake):** Calmer, less Manhwa impact crunch.
- **Approach B (Reuse Existing Slash/Buff):** Minimal code, but Parry, Block, Dodge, and Take Hit all look nearly identical.

## Exact Changes
1. **`shared/types.ts`:** Extend `ArenaFxKind` with `'parry' | 'block' | 'dodge' | 'reaction_spell' | 'take_hit'` and add `counterDamage`, `stunned`, `bleed`, `mitigationPct` to `ArenaFxEvent`.
2. **`server/src/actions/combat/damageAndReactions.ts`:** Treat `damageDice === '0'` as non-damaging for `isSelfOnly` reaction wards, and emit rich `pushArenaFx` events from `resolveReactionAction`.
3. **`client/src/canvas/arenaFx.ts` & `drawBeatArena.ts`:** Render signature Manhwa reaction sequences, `90ms` hit-stop crunch, `canvasShake`, and slain-monster fade when a counter/parry scores a kill.
