# DM Monsters Tab — Approach A Redesign & Monster Forge

**Date:** 2026-11-30
**Status:** Approved (`Approach A` + Quick Encounter Group & Random Floor Monster)

## Summary
- **Mobile-First Sub-Tabs:** `Bestiary (N)` | `+ Forge` on mobile (`<= 768px`), side-by-side on desktop (`>= 769px`).
- **Monster Forge (`server/src/services/monsterCrafter.ts`, `DmMonstersTab.tsx`):**
  - 1-Line Smart Manifest (`bestiary_action` `manifest_monster`) with deterministic archetype/icon/effect/skill/loot inference + optional Gemini polish.
  - 5 Archetype Preset chips (`Skirmisher`, `Ranged`, `Brute`, `Caster`, `Boss`).
  - Live `1F / 5F / 10F` scaled preview card, tappable `TokenIconSvg` icon grid, and 4 compact tabbed sub-sections (`Core`, `Area & Effects`, `Skills`, `Loot & Chest`).
- **Bestiary Browser & DM Functions:**
  - Search + Category filters + Floor Scale stepper.
  - `Random Floor Monster` (`bestiary_action` `random_floor_monster`) seeded by floor theme.
  - `Clone` variant into Forge, `Quick Spawn` onto active combat beat (`quick_spawn_to_beat`), and `Quick Encounter Group` tray to stage multi-monster groups and either spawn into the active beat or create a new Combat Beat.
