# Prompt-to-Spell Manifestation (INT + LUCK Resonance)

**Date:** 2026-11-27  
**Approach:** Approach A — Server-Authoritative `INT`/`LUCK` Math + Optional Gemini Naming/Flavor + Instant Fallback

## 1. Gameplay & Economy
- Players type a natural-language spell prompt (with optional Element Bias `Auto` or `Fire/Water/Wind/Earth/Light/Dark`).
- **Commit on Manifest:** First custom spell is free (`0 Mana Stones`); subsequent crafts cost `1 Mana Stone`.
- **INT + LUCK Resonance Roll (`1–125`):**
  - `INT` modifier scales base reliability (`intBonus = clamp(-5, 28, intMod * 4)`).
  - `LUCK` modifier adds breakthrough surge (`luckSurge = 0..(luckMod * 5)`).
  - Maps to `Common` → `Uncommon` → `Rare` → `Epic` → `Legendary` → `Mythic`, scaling dice tier, range, heal/effect potency, and bonus secondary effects within `clampSpellToFloor(floor)`.

## 2. Hybrid Naming & Flavor (`server/src/services/spellCrafter.ts`)
- When `GEMINI_API_KEY` is configured, `@google/genai` generates a punchy Manhwa spell name and description grounded in the locked mechanical stats (4s timeout).
- Always falls back cleanly in `<5ms` to a deterministic elemental spell namer & description builder.
