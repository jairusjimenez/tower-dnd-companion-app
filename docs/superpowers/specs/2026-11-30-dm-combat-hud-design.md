# DM Tactical Combat HUD — Design (Approach A)

## Goal
Replace the cluttered legacy stacked combat screen for the Dungeon Master with a focused, map-first **`DmCombatHud`** mirroring `PlayerCombatHud`, while giving the DM explicit **`Auto-Turn: ON / OFF`** control plus a 1-tap **`Auto-Act`** assist for single monsters.

## Architecture

### 1. Full-Focus Map-First Layout (`DmCombatHud.tsx`)
When `isDm && isCombatBeat` in `BeatDetailView.tsx`, render `DmCombatHud` (`z-index: 100`, `100dvh` flex column):
- **Top Bar (`.dmhud-top`):**
  - Row 1: `← Back`, Beat Title, Floor, Round HUD, **`🤖 Auto-Turn: ON / OFF`** toggle pill, **`Scene`** sheet button, and **`Tools`** sheet button.
  - Row 2: Horizontal Turn Strip with combatant pills + pinned `Roll`, `Prev`, `Next ▶` buttons right above the arena.
- **Hero Stage (`.dmhud-stage`):**
  - Floating 1-line status/hint pill + scrollable `BeatArenaCanvas` (`variant="detail"`).
- **Bottom Monster Dock (`.dmhud-dock`):**
  - Primary row: active monster name + HP, `Move`, `Reset Move` (when moved), `Attack`, `Skill`, `⚙️ Area/FX` toggle, **`🤖 Auto-Act`** (1-monster AI turn), and `End Turn ▶`.
  - Collapsible `Area/FX` tray (`Area`, `Mod`, `Effect`, `Apply Heal/Buff`) and `Monster Skill` tray.
  - Bottom tab strip (`Monsters`, `Party`, `Q&A`, `Loot & NPCs`) opening slide-up sheets (`.dmhud-sheet-backdrop` + `.dmhud-sheet`).

### 2. Server Support
- `storyActions.ts`: `toggle_ai_dm` toggles `beat.aiDmEnabled` without auto-firing attacks.
- `aiDm.ts` & `initiativeAndDice.ts`: `runAiDmTurns` supports `singleMonsterOnly` (`maxSteps = 1`), `beatId`, and `allowManualOverride` so the DM can tap `Auto-Act` on a single monster even when `Auto-Turn` is OFF.
