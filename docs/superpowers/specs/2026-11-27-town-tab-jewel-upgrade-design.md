# Town Tab Jewel Upgrade — Short Design Doc

**Date:** 2026-11-27  
**Size:** Medium UI upgrade  
**Selected Approach:** Approach A — RPG Camp Header + Always-Visible 2D Map + Jewel Sub-Tabs & Inspector Sheet

## Intent & Why
Bring the player **Town** tab (`PlayerSettlementTab.tsx`) up to the same jewel-RPG polish as **Stats**, **Gear**, and **Spells**—upgrading the camp header, replacing the plain `<details>` accordion with sleek sub-tabs and jewel cards, and giving Workshops & Residents the same pedestal bottom-sheet/modal polish while strictly preserving the zero-spoiler plot rule.

## Approaches Considered
- **Approach A (Chosen) — RPG Camp Header + Always-Visible 2D Map + Jewel Sub-Tabs:** Keeps the live 2D Clearing Map always visible below a jewel camp header, with `.rpg-spell-tabs` (**Workshops | Residents**) and jewel cards directly beneath it.
- **Approach B — 3-Tab Switcher (`Clearing Map | Workshops | Residents`):** Shorter scroll, but hides the live 2D clearing map whenever browsing Workshops or Residents.
- **Approach C — Map-Only HUD:** Maximum map focus, but harder to scan building funding/status or residents at a glance.

## Exact Changes
1. **`client/src/components/common/TownIcons.tsx`**: Shaded vector emblems & color palettes for all 5 buildings (`forge`, `alchemy_lab`, `arcane_study`, `inn`, `shrine`), resident role themes, plus `CampCrestSvg`, `GoldCoinSvg`, and `ManaStoneSvg`.
2. **`client/src/components/modals/TownInspectorModal.tsx`**: Portal-rendered desktop modal / mobile slide-up bottom sheet (`rpg-sheet-backdrop` + `rpg-sheet-card` + `rpg-inspector-pedestal`) supporting Workshop management (visual funding/construction bars, shaded recipe cards, Arcane Study enchanting, Inn rest, Shrine offering) and Resident dialogue inspection.
3. **`client/src/components/player/PlayerSettlementTab.tsx` & `client/src/styles/modules/player-dashboard.css`**: Jewel Camp Header with Gold & Mana Stone treasury pills, glowing 2D map panel, `.rpg-spell-tabs` (**Workshops | Residents**), and zero-spoiler `.rpg-town-grid` jewel cards.
