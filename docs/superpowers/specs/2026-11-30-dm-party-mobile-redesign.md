# DM Party Tab Mobile-First Redesign (Approach A)

**Date:** 2026-11-30
**Status:** Approved (`Approach A` + Party & Per-Card Quick Actions)

## Summary
- **Removed:** `DM & Party Notes` panel (`#dm-notes-form`) from `DmPartyTab.tsx`.
- **Mobile Sub-Tabs (`<= 768px`):** Added `Party (N)` | `🎲 Dice Tray` segmented switcher (desktop `>= 769px` keeps Party and Dice Tray side-by-side).
- **Party-Wide Quick Actions:** Added `Heal All +10`, `Mana All +5`, and `Party +50 XP` bar at the top of the Party column.
- **Compact Adventurer Cards:** Replaced text-only stat dumps with avatar/initial badge, `Lv` + class subtitle, `AC` / `DR` badges, `SegmentedBar` HP/MP/XP gauges, resource strip (`Gold`, `Stones`, `Favor`), 2-button primary row (`View Sheet`, `Stats, Gear & Bag ▾`), 4-button quick action grid (`-5 HP`, `+10 HP`, `+50 XP`, `+1 Favor`), and collapsible 4-col stats + human-labeled equipment (`Weapon`, `Off-Hand`, `Head`, `Body`, `Boots`, `Relic`) + inventory list.
- **Mobile Dice Tray:** Added Public/Secret segmented toggle and 2×2 mobile input grid.
