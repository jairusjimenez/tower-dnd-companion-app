# Arcane Grimoire Spellbook Redesign

**Date:** 2026-11-27  
**Approach:** Approach A — 3 Sub-Tabs (`My Spells` / `Tower Grimoire` / `Craft Spell`) + Shaded Elemental Sigils + Mobile Bottom Sheet Inspector

## 1. Arcane Header
- Live segmented **Mana Bar** (`ch.mp / ch.maxMp` using `SegmentedBarTicks` with `kind="mp"`).
- Visual **Spell Slot Orbs** showing filled vs. open slots and next unlock level.

## 2. 6 Shaded Elemental Sigils (`client/src/components/common/SpellIcons.tsx`)
- Multi-layered SVG elemental runes (`Fire`, `Water`, `Wind`, `Earth`, `Light`, `Dark`) with `useId()` gradients and radial elemental glows.

## 3. 3 Sub-Tabs & Floating Spell Inspector (`PlayerSpellsTab.tsx`, `SpellInspectorModal.tsx`)
- **My Spells:** Jewel-like elemental spell grid + clickable dashed **Open Slot** tiles that jump to **Tower Grimoire**.
- **Tower Grimoire:** Element filter chips (`All` + 6 elements) + jewel spell grid with `Known ✓` indicator.
- **Craft Spell:** Live spell preview tile + tappable 6-element picker buttons + existing floor-capped craft form.
- **Spell Inspector:** Mobile Slide-Up Bottom Sheet / desktop centered floating modal (`createPortal`) with `84×84` sigil pedestal, scaling hints, full description, and **Cast / Reaction Cast / Learn / Remove** buttons.
