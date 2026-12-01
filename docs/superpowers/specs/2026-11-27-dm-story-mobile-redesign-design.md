# DM Beats Tab Mobile Redesign — Short Design Doc

**Date:** 2026-11-27  
**Size:** Medium UI/UX refactor  
**Selected Approach:** Approach A — 3-Tab Switcher (`Beats | + Narration | + Combat`) + Progressive Drawers + Sticky Create Bar

## Intent & Why
Make [DmStoryTab.tsx](file:///d:/Antigravity/dnd-vtt/client/src/components/dm/DmStoryTab.tsx) fast, scannable, and thumb-friendly on phones—eliminating the 3-panel vertical mega-scroll, cramped 3-item headers, desktop-only `"Create one on the right!"` copy, and `"climbers"` wording while keeping every DM authoring feature intact.

## Approaches Considered
- **Approach A (Chosen):** Unified `.rpg-spell-tabs` 3-tab switcher (`Beats | + Narration | + Combat`), compact 2-col mobile rows (`Floor` + `XP`), collapsible `.dm-drawer` accordions with live count badges, and a sticky `44px` Create bar.
- **Approach B (Tabs Only):** Leaves Narration & Q&A expanded, still too tall on mobile.
- **Approach C (Multi-Step Wizard):** Slower for `Auto-Generate → tweak → Add Beat`.

## Exact Changes
1. **`client/src/components/dm/DmStoryTab.tsx`:**
   - Add `storyViewTab` (`'beats' | 'narration' | 'combat'`) + `narPromptOpen` state; auto-switch back to `'beats'` after beat creation.
   - Replace `<div className="two-col">` with `<div className="dm-story-shell">` and `.rpg-spell-tabs` switcher.
   - Polish empty state with `+ New Narration Beat` / `+ New Combat Beat` 1-tap CTAs and update copy to `"Adventurers"`.
   - Tuck optional `DM Secret Note`, `Ask Adventurers a Question`, `Monster Encounters`, `Treasures`, `NPCs`, and `Arena Terrain` into `.dm-drawer` accordions with live count pills, and pin `.dm-sticky-submit` at the bottom of both creator forms.
2. **`client/src/styles/modules/dm-mobile.css`:** Add `.dm-story-shell`, `.dm-form-head`, `.dm-grid-compact-2`, `.dm-drawer`, and `.dm-sticky-submit` responsive rules.
