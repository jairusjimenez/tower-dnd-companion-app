# Tactical Terrain Effects & Elemental Combos (A + B + C + 21-Terrain System)

## Goal
Turn arena terrain into an active tactical layer with movement penalties, cover/elevation modifiers, hazards, buff tiles, adjacent crystal auras, and elemental spell-to-terrain transformations.

## 4 Terrain Families (`shared/terrain.ts`)
- **Cover (`impassable: true`):** `cliff`, `tree`, `boulder`, `pillar`, `rock` (low cover, no LOS block), `crystal` (adjacent 1 Sp `+2 MP` turn-start aura).
- **Positioning & Move:** `bridge` (1×), `high_ground` (2× climb, `+2` ranged hit, `+1` ranged range), `mud` (3× mire, `-1` hit), `web` (2× sticky, Slow on entry, flammable), `wind_gust` (1× updraft, `+1` ranged range, `+2` Move haste at turn start).
- **Hazards & Elemental:** `water` (2× wade, extinguishes Burn, `-25%` Fire dmg, `+25%` Wind dmg), `lava` (2× hazard, Fire dmg + Burn on entry/turn start), `ice` (1× slick, `-2 AC`), `thorns` (2× hazard, piercing dmg on entry, flammable), `poison_mist` (1× hazard, Poison + venom dmg on entry/turn start, flammable, Wind disperses), `spike_trap` (1× trap, piercing burst + Armor Break on entry).
- **Cover & Buffs:** `brush` (2× move, `+2 AC` vs ranged, flammable), `mana_rune` (1×, `+2` dmg, `+2 MP` at turn start), `sanctuary` (1×, heals floor-scaled HP + clears 1 debuff at turn start), `shadow_veil` (1×, `+3 AC` vs ranged, `+2` hit, Light dispels).

## Elemental Combos (`server/src/services/terrainEffects.ts`)
- **Fire:** ignites `brush`, `thorns`, `web`, `poison_mist` → `lava`; melts `ice` → `water`.
- **Water:** cools `lava` → open ground; frost/water on `water` → `ice`.
- **Wind:** disperses `poison_mist`; `+25%` Shock dmg to units in `water`.
- **Light:** dispels `shadow_veil`.
