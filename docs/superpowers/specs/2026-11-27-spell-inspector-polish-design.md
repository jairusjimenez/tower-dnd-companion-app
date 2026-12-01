# Spell Inspector Card Polish — Short Design Doc

**Date:** 2026-11-27  
**Size:** Small change  
**Selected Approach:** Approach A — RPG Grimoire Card (Clean Divider + Italic Epigraph)

## Intent & Why
The Spell Inspector modal (`SpellInspectorModal.tsx`) felt wordy and cluttered for prompt-crafted spells:
1. Fallback descriptions repeated numbers already shown in the stat chips (`Deals 1d8+2 Water damage. Applies slow (4, 3t).`).
2. `3 Sp Range` and raw `ranged aoe • 3 Sp` duplicated range and exposed raw internal area text.
3. `[Arcane Inversion: ...]` and `Inspired by: "..."` were concatenated into one centered prose block, and the Resonance Roll sat inside a double-nested box.

The player's prompt should read like crisp RPG flavor text (an italic quote), letting the stat chips carry the numbers and keeping Arcane Inversion punchy.

## Goals / Non-Goals
- **Goals:**
  - Eliminate duplicate stat/range pills and format area labels cleanly (`Single Target`, `Cleave 3`, `Line 3`, `Aura (1 Sp)`, `2×2 AoE`).
  - Keep `explanation` short and punchy (1 evocative sentence, no repeated dice/status numbers or `"Inspired by:"`).
  - Render `craftPrompt` as a distinct muted italic epigraph (`“...”`) separated by a subtle horizontal divider.
  - Surface `arcaneInversion` as a clean `⚡ ARCANE INVERSION` Manhwa-style badge inside the body card when a heal/buff prompt backfired into Damage.
  - Replace the nested Resonance Roll box with a sleek single-line strip above the body card (fresh craft reveal only).
  - Gracefully clean legacy crafted spells in persisted state that already contain `Inspired by:` or `[Arcane Inversion:]` inside `explanation`.
- **Non-Goals:**
  - Changing spell balance, resonance math, floor caps, or Mana Stone costs.
  - Redesigning the Spellbook grid tiles or Craft Spell form.

## Approaches Considered
- **Approach A (Chosen) — RPG Grimoire Card (Clean Divider + Italic Epigraph):** Matches the existing `ItemInspectorModal` pill aesthetic, removes double-nested boxes, puts a sleek 1-line Resonance strip above the card body, shows an `⚡ ARCANE INVERSION` badge + 1-line description above a thin divider, and renders the exact prompt in muted italics below.
- **Approach B — Tactical Stat Grid + Indented Lore Quote:** Replaces pills with a 4-cell stat bar and left-accented quote. Rejected because it is taller on mobile and diverges from the Gear inspector pill styling.
- **Approach C — Ultra-Minimalist (Chips + Quote Only):** Drops standard fallback prose entirely. Rejected because short 2-word prompts feel bare without a 1-sentence spell description.
