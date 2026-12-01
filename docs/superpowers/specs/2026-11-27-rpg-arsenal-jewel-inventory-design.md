# RPG Hero Paperdoll, Jewel-Like Backpack & Floating Item Inspector

**Date:** 2026-11-27  
**Approach:** Approach A — Hero Centerpiece Paperdoll + Jewel-Like RPG Tiles + Floating Item Inspector Modal

## 1. Hero Centerpiece Paperdoll (`DiabloEquipmentGrid.tsx`)
- Symmetrical 3-column loadout flanking the Adventurer's **Hero Portrait Pedestal** (`Head`, `Main Hand`, `Body` on left; `Relic`, `Off-Hand`, `Boots` on right).
- Paired with 3 bold **AC / DR / ATK** stat medallions at the top of the Arsenal panel.
- Recessed circular icon sockets, `3px` top rarity accent bars, zero overlapping labels, and tap-to-inspect interaction.

## 2. Jewel-Like Backpack Tiles (`PlayerInventoryTab.tsx`)
- Compact square-feel `.rpg-bag-tile` grid (`96px+`) with zero inline action buttons.
- Duplicate `material` stacks sharing the same normalized name merge visually into a single `×N` stack tile.

## 3. Floating RPG Item Inspector (`ItemInspectorModal.tsx`)
- Tapping any equipped slot or backpack tile opens a sleek dark-obsidian loot card (`max-width: 400px`) with a `76×76` radial-glow icon pedestal, tier badge, `+N` enchant pill, stat chips, lore/notes, and **Equip / Unequip / Use / Trade** actions.
