# Hybrid Painted Battlemaps + 2.5D Tactical Terrain (Mix B + C)

## Goal
Give the arena map real tabletop VTT depth, believable terrain formations, clear impassable vs walkable vs difficult terrain mechanics, and a clean borderless look with column/row headers removed.

## Architecture
1. **Borderless Arena (`axisPad = 0`):**
   - `hideAxisLabels` defaults to `true` in `BeatArenaCanvas.tsx` and `drawBeatArena.ts`, and draft map preview in `DmStoryTab.tsx` uses `axisPad = 0`.
2. **Painted Battlemap Backdrops (`client/public/assets/arenas/`):**
   - 6 seamless top-down RPG floor textures (`arena-forest`, `arena-dungeon`, `arena-volcanic`, `arena-frost`, `arena-desert`, `arena-shinsu`) mapped across all 30 Tower biomes in `drawPrimitives.ts` with subtle biome glazing, vignette, and crisp low-opacity grid lines.
3. **New Tactical Terrain Types & Rules (`shared/types.ts`, `shared/terrain.ts`):**
   - `cliff` — impassable rock escarpment; blocks movement and LOS.
   - `bridge` — walkable timber/stone crossing over water/lava (1 space cost, no LOS block).
   - `brush` — difficult terrain (2× movement cost via weighted Dijkstra `computeReachableMoveCells`).
4. **2.5D Terrain Art & Cohesive Layouts:**
   - Organic river/lava banks with rounded shorelines and explicit `bridge` crossings.
   - Connected `cliff` ridges, multi-tuft foliage `tree` canopies, faceted `boulder`/`rock`, glowing `crystal`/`ice` clusters, and `brush` patches.
