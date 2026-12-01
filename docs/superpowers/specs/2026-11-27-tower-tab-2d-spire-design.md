# Tower Tab 2D Spire — Short Design Doc

**Date:** 2026-11-27  
**Size:** Medium UI upgrade  
**Selected Approach:** Approach A — Painted 2-Asset Modular Spire + Descending Beat Timeline

## Intent & Why
Replace the plain text list in [PlayerTowerTab.tsx](file:///d:/Antigravity/dnd-vtt/client/src/components/player/PlayerTowerTab.tsx) with an atmospheric painted 2D **Foot of the Tower (1F)** + modular stackable upper floor tiers (`2F+`) that players click to reveal a **descending overview of all beats done on that floor** below, matching the jewel-RPG polish of Stats, Gear, Spells, and Town.

## Approaches Considered
- **Approach A (Chosen) — Painted 2-Asset Modular Spire + Descending Beat Timeline:** Uses two matching painted 2D artworks (`tower-base-1f` for the 1F Foot of the Tower + `tower-tier-mid` for seamless stackable upper floor tiers) topped by a misty uncharted shroud, with HTML/CSS glowing clickable floor bands and a descending Beat Timeline below.
- **Approach B — Painted 1F Base + Vector SVG Stacked Upper Tiers:** Creates an art-style seam where painted stone meets flat vector tiers.
- **Approach C — Full HTML5 Canvas Animated Spire:** Extra canvas hit-testing complexity for marginal gain over native accessible HTML/CSS layers.

## Exact Changes
1. **2 Painted 2D Assets (`client/public/assets/`):**
   - `tower-base-1f`: Front-elevation 2D illustration of the mossy obsidian Foot of the Tower (1F entrance gate, braziers, causeway, twilight pines).
   - `tower-tier-mid`: Seamless stackable 2D stone tower shaft segment for `2F+` with recessed glowing archways and misty twilight edges.
2. **`client/src/components/player/PlayerTowerTab.tsx`:**
   - Dedicated Adventurer Tower Spire preserving `#p-tower-floors-beats` (while leaving `TowerOverviewList.tsx` untouched for the DM view).
   - Shrouded mist cap (`??? • Uncharted Heights Above`), modular biome-tinted upper tiers (`2F+`, scrollable when tall), and hero `1F` Foot of the Tower base.
   - Click-to-reveal **Descending Beat Timeline** below the Spire showing Floor Summary telemetry pills (`Beats`, `Cleared`, `Active`, `Threats`, `Chests`) and beats ordered newest-first (`ACTIVE`, `CLEARED`, `FAILED`).
3. **`client/src/styles/modules/player-dashboard.css`:** Styling for `.rpg-tower-spire`, `.rpg-tower-mist-cap`, `.rpg-tower-tier`, `.rpg-tower-base-1f`, `.rpg-tower-band`, `.rpg-tower-overview`, `.rpg-tower-timeline`, and `.rpg-beat-card`.
