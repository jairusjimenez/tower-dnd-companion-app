# Painted Top-Down Terrain Sprites + Smooth Curved Rivers (Approach A)

## Goal
Unify the art style of the arena obstacles with the painted battlemap floor by replacing flat vector shapes with alpha-extracted painted top-down terrain sprites and smooth organic curved river/lava ribbons with aligned bridges.

## Assets (`client/public/assets/terrain/*.png`, `384×384` RGBA)
- `prop-tree.png`, `prop-boulder.png`, `prop-rock.png`, `prop-cliff.png`, `prop-bridge.png`, `prop-pillar.png`, `prop-brush.png`, `prop-crystal.png`, `prop-ice.png`.
- Extracted via 4-connected edge flood fill + feathered alpha ramp + edge decontamination.

## Rendering & Generator
- `shared/terrain.ts`: Freeze river `pos` drift around bridge spans (`ford1`, `ford2`) so bridges always cross straight river segments cleanly.
- `client/src/canvas/drawPrimitives.ts`: Connected organic capsule river/lava ribbons with muddy/scorched banks, rotated/scaled painted sprite stamps with grounded AO shadows, and procedural fallback while loading.
- `client/src/canvas/drawBeatArena.ts` & `client/src/components/dm/DmStoryTab.tsx`: Pass redraw callbacks when terrain sprites load.
