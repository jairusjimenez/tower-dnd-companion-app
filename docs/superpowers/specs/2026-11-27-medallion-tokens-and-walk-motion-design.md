# Ornate Tabletop RPG Medallions & Weighty Walk Physics

**Date:** 2026-11-27  
**Approach:** Approach A — Procedural 3D Beveled Medallions + Shared Step-Hop, Tilt, Squash & Dust Physics

## 1. Shared 3D Beveled Medallions (`client/src/canvas/drawPrimitives.ts`)
- `drawTokenAvatar` renders a Foundry/BG3-style tabletop miniature token across both **2D Settlement Map** and **Combat Arenas**:
  - Grounded elliptical drop shadow that dynamically shrinks as `liftPx` rises.
  - 3D metallic beveled outer rim (`Gold` for selected/boss, `Azure-Silver` for Adventurers, `Amethyst` for Visitors, `Burnished Emerald` for NPCs, `Forged Crimson` for Monsters) with 4 cardinal filigree rivets and top-left specular sheen.
  - Recessed inner portrait well with dark edge vignette and a bottom-right NPC role pip.

## 2. Weighty Walk Physics (`client/src/canvas/walkMotion.ts`)
- `evaluateStepMotion(segT, stepIdx, cellPx)` computes parabolic hop arc (`liftPx`), alternating `±7.5°` footstep tilt (`tiltRad`), mid-air stretch + landing squash-and-stretch (`scaleX`/`scaleY`), and shadow shrink (`shadowScale`).
- `drawWalkTrailAndEffects` renders subtle path-crumb dots, expanding tap ripples (`420ms`), and footstep dust puffs (`340ms`) on an on-demand `requestAnimationFrame` loop with zero idle CPU and `prefers-reduced-motion` support.
