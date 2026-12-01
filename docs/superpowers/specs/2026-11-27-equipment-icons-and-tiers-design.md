# 6-Tier Equipment Rarity System & Shaded RPG Icons

**Date:** 2026-11-27  
**Approach:** Approach A — Multi-Layered Shaded SVG RPG Icons + 6-Tier Rarity Frames (`Common` → `Mythic`)

## 1. 6-Tier Rarity System (`shared/types.ts`, `shared/balance.ts`)
- Add `tier?: ChestTier` and `enchantLevel?: number` to `EquipmentItem` and `InventoryItem`.
- `ITEM_TIER_META` maps `Common`, `Uncommon`, `Rare`, `Epic`, `Legendary`, `Mythic` to distinct borders, glows, and badges.
- `resolveItemDisplayTier(item)` uses explicit `tier` or infers cleanly from name keywords, stats, and enchant level.
- `craft_item` assigns `Uncommon` (Lv 1), `Rare` (Lv 2), or `Legendary` (Lv 3); `enchant_equipment` updates `enchantLevel` and upgrades `tier` to at least `Rare`/`Epic`/`Legendary`.

## 2. Shaded RPG Icons (`client/src/components/common/EquipmentIcons.tsx`)
- Replaces thin 2px wireframe outlines and diamond fallbacks with 25+ multi-layered shaded SVG icons (using `useId()` for collision-free gradients) across weapons, armor, relics, potions (`consumable` & `potion`), skill books, and Tower crafting materials.

## 3. Paperdoll & Inventory UI
- `DiabloEquipmentGrid` and `PlayerInventoryTab` apply `tier-<tier>` framing, corner tier pills, `+N` enchant badges, a **Materials** filter chip, and clean `Use` vs `Equip` button gating.
