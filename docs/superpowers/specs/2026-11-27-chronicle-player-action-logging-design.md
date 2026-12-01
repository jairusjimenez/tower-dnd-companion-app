# Comprehensive Player Action Logging & Google Doc Appendix — Short Design Doc

**Date:** 2026-11-27  
**Size:** Small-to-medium feature  
**Selected Approach:** Approach A — Curated High-Signal Action Hooks + Export Toggle

## Intent & Why
The Session Chronicle (`state.sessionChronicle`) feeds the *Dungeon Crawler Carl*-style LitRPG Narrator and Google Docs exporter (`narrator.ts`), but many hilarious and meaningful player actions are currently invisible to it—most notably **Arcane Inversion** (trying to manifest a heal spell and getting a lethal Damage spell instead), equipping/unequipping gear, drinking consumables, learning/forgetting spells, player dice rolls, reaction clashes, Blacksmith enchanting, and Inn rests.

Capturing every meaningful player action with rich outcome context (while skipping noisy movement clicks) gives the Tower System AI narrator real comedy material and lets the DM optionally include a raw chronological Action Log appendix in the exported Google Doc.

## Goals / Non-Goals
- **Goals:**
  - Enrich `manifest_from_prompt` chronicle entries with Resonance Roll score/tier, exact player prompt, and an explicit **`ARCANE INVERSION`** backfire callout when `spell.arcaneInversion` is true.
  - Add `recordChronicleEvent` hooks for all remaining high-signal player actions:
    - **Spells (`itemActions.ts`):** `learn_from_grimoire`, `learn_custom`, `forget`, and `cast` (if not already logged).
    - **Gear, Consumables & Deities (`itemActions.ts`):** `equip`, `unequip`, `use` consumable (HP/MP/XP restored), `drop`, `pledge`, `invoke_miracle`.
    - **Combat & Dice (`actions/combat/`):** player `rollDiceAction` rolls (highlighting Nat 20s / Nat 1s) and `resolveReactionAction` Parry/Block/Dodge/Reaction Spell outcomes (avoiding duplicates with existing `inflictDamageAction` / `monsterAttackAction` logs).
    - **Character & Town (`characterActions.ts`, `settlementActions.ts`):** `allocateStatAction`, `enchant_equipment`, and `rest_at_inn`.
  - Update `DCC_SYSTEM_INSTRUCTION` in `narrator.ts` to call out absurd backfires (especially Arcane Inversions), fumbles, and chaotic item/gear choices.
  - Add an **"Include Raw Action Log"** checkbox toggle in `DmChroniclePanel.tsx` next to **Export to Google Doc**; when enabled, `export_google_doc` appends a clean `## Appendix: Session Action Log` section to the exported Google Doc markdown.
- **Non-Goals:**
  - Logging noisy grid-walk steps (`move_in_settlement`, token nudges) or read-only UI refreshes.
  - Changing Google Apps Script webhook contract (the appendix is standard Markdown appended to `markdown`).

## Approaches Considered
- **Approach A (Chosen) — Curated High-Signal Action Hooks + Export Toggle:** Instruments each player action handler where rich outcome context (inversions, rolls, item effects) is available, keeping signal high and noise low.
- **Approach B — Central Router Middleware Logger:** Generic router hook misses rich outcome context (Arcane Inversion, Nat 1/20, heal amounts) and captures noisy UI/movement calls.
- **Approach C — Hybrid (Rich Hooks + Central Fallback):** Extra plumbing and skip-list maintenance not needed since all player action handlers are small and well-organized.
