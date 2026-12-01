# Stats Tab Jewel Upgrade — Short Design Doc

**Date:** 2026-11-27  
**Size:** Medium UI upgrade  
**Selected Approach:** Approach A — Arcane Character Sheet (Jewel Attribute Grid + Jewel Passives + Inspector Sheet)

## Intent & Why
Bring the player **Stats** tab (`PlayerStatsTab.tsx`) up to the same jewel-like RPG polish as **Gear** and **Spells**—replacing flat monochrome rows, thin wireframe icons, and inline dropdown hints with color-coded jewel cards, custom shaded SVG emblems, unified `.rpg-spell-tabs`, and tap-to-inspect bottom sheets/modals.

## Approaches Considered
- **Approach A (Chosen) — Arcane Character Sheet (Jewel Cards + 1-Tap Roll + Inspector Sheet):** 2×3 Jewel Attribute Grid with shaded crests, mini breakthrough bars, 1-tap `d20` roll + `-`/`+` allocation buttons, tier-glowing Jewel Passive Grid, and a portal-rendered `StatInspectorModal` for deep inspection.
- **Approach B — Pure Minimal Jewel Tiles (Modal-First Rolls & Allocation):** Slightly cleaner tile faces, but adds an extra tap every time a player rolls a check or spends stat points mid-session.
- **Approach C — Desktop 2-Column Hero Dashboard:** Diverges from the vertical mobile-first rhythm used by Gear and Spells.

## Exact Changes
1. **`client/src/components/common/StatIcons.tsx`**: Color themes and shaded vector SVG emblems for all 6 attributes (`STR`, `AGI`, `VIT`, `INT`, `PER`, `LUCK`), 3 combat stats (`AC`, `DR`, `MOVE`), and 7 Passive tiers (`Normal` → `Mythic`).
2. **`client/src/components/modals/StatInspectorModal.tsx`**: Portal-rendered desktop modal / mobile slide-up bottom sheet (`rpg-sheet-backdrop` + `rpg-sheet-card`) supporting Attribute, Combat Stat, and Passive Skill inspection with live `+1`/`-1` & `Roll d20` actions.
3. **`client/src/components/player/PlayerStatsTab.tsx` & `client/src/styles/modules/player-dashboard.css`**: Shaded Combat Bento, unified `.rpg-spell-tabs`, 3-col desktop / 2-col mobile `.rpg-attr-grid` and `.rpg-passive-grid`, and styled `.rpg-feed-entry` History timeline cards, preserving all existing DOM IDs.
