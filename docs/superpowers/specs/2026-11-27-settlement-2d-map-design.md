# Tower Settlement 2D Top-Down Map & DM Building Management Design

**Date:** 2026-11-27  
**Approach:** Approach A — Dedicated `SettlementMapCanvas` + Live SSE `playerPositions` Sync

## 1. Overview
Replaces the card-only Town view with an interactive **`16×12` 2D top-down Settlement Clearing** centered on a campfire with 5 fixed scenic workshop plots and a south visitor gate. Party members, recruited NPCs, and visiting players from other hosted parties appear live on the map via SSE.

## 2. Fixed Scenic Plots (`16×12`)
- **Campfire:** `(8, 6)` — unhoused recruited NPCs gather on adjacent campfire spots.
- **Clearing Gate:** `(8, 10)` — visiting Adventurers from other parties spawn here with a `VISITOR` badge.
- **5 Workshop Plots (`3×2` footprints):**
  - `shrine` (**Shrine of the Spire**): `(6–8, 1–2)`, doorway `(7, 3)` — sealed runic monolith while `shrineUnlocked === false`.
  - `forge` (**Blacksmith Forge**): `(2–4, 2–3)`, doorway `(3, 4)`.
  - `alchemy_lab` (**Alchemist Lab**): `(11–13, 2–3)`, doorway `(12, 4)`.
  - `inn` (**Sanctuary Inn**): `(2–4, 8–9)`, doorway `(3, 7)`.
  - `arcane_study` (**Arcane Study**): `(11–13, 8–9)`, doorway `(12, 7)`.

## 3. Live Multiplayer Sync & Combat-Only Locks
- `Settlement.playerPositions?: Record<string, SettlementPlayerToken>` tracks `{ characterId, name, x, y, path, movedAt, isVisitor, insideBuilding }`.
- `enter_settlement` places/refreshes the Adventurer on the selected settlement and clears them from other settlements.
- `move_in_settlement` computes a 4-way BFS path (`computeSettlementWalkPath`) around trees, campfire, and walls, allowing entry into doorways/interiors and broadcasting over existing SSE `'state'`.
- Workshop crafting/building locks use `isPartyInCombat(state)` instead of `isStatsAndEquipmentLocked(state)` so players can explore and use town workshops during peaceful story beats.

## 4. DM Add & Remove Buildings
- `dm_set_building`: DM sets any of the 5 workshop types to active `Lv 1–3` immediately (auto-unlocking `shrineUnlocked` if `shrine` is added).
- `dm_remove_building`: DM removes any building from the settlement and resets any `playerPositions` whose `insideBuilding` matched that building back to its doorway.
