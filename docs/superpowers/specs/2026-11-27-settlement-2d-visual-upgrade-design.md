# 2D Settlement Map Visual Upgrade & Zero-Spoiler Discovery

**Date:** 2026-11-27  
**Approach:** Approach 1 — Hand-Painted Top-Down RPG Clearing Backdrop + NPC-Gated Dynamic Workshops

## 1. Zero-Spoiler Discovery
- `isSettlementPlotVisible(settlement, bType)` returns `true` for `shrine` only when `shrineUnlocked` or a `shrine` building exists, and for the 4 workshops only when either the building exists or its specialist NPC resident has been recruited.
- Unrevealed workshop plots are completely empty, walkable meadow grass on the player's 2D map and hidden from the player's Quick List.
- Locked Deity Shrine renders as a silent overgrown mossy ruin with no lock icon or label until unlocked by the DM.

## 2. Painted RPG Clearing Backdrop
- Stored locally at `client/public/assets/settlement-clearing.jpg` (4:3 strict 90-degree top-down orthographic battlemap).
- Features twilight forest canopy edges, textured meadow grass, central stone-ringed campfire with sitting logs, curved dirt & stepping-stone trail south to a lantern-lit Visitor Gate, and a silent mossy ruin in the north-center.

## 3. Dynamic Canvas Layer
- No visible graph-paper gridlines; only a subtle hover tile ring on walkable grass.
- Curved stepping-stone spurs radiate from the campfire only to unlocked/visible plots.
- Three detailed architectural stages: Staked Site → Timber Scaffolding (`0/1 Beat`) → Top-Down Cutaway Workshop (`Lv 1–3`) with shingle eaves, chimneys, interior props, warm doorway light spill, and soft token drop shadows.
