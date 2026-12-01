# DM Beat Composer — Unified `+ Create` Design (Approach A)

## Goal
Eliminate the overwhelming multi-drawer beat creation forms in `DmStoryTab.tsx` by combining **Quick-Pick Presets**, **1-Line Prompt-to-Beat (`Manifest Beat`)**, **Minimal Default Creation**, and **1 Collapsible `Customize` Drawer** into a single calm `+ Create` composer, while preserving 100% of existing DM capabilities.

## Architecture

### 1. 2-Tab Navigation
- `Beats (N)` | `+ Create` using `.rpg-spell-tabs`.
- Empty `Beats` state provides 1-tap quick-launch buttons (`⚔️ Ambush`, `💬 Story Scene`, `+ Create Beat`) into `+ Create`.

### 2. 1-Screen `+ Create` Surface (Default View)
1. **Quick-Pick Preset Chips** (`.dm-preset-strip`):
   - `⚔️ Ambush` (`ambush`, Combat, `100 XP`, `20×20`)
   - `👑 Boss` (`boss`, Combat, `200 XP`, `20×20`)
   - `🔥 Camp / NPC` (`camp_npc`, Narration, `50 XP`)
   - `❓ Choice / Riddle` (`choice`, Narration, `60 XP`)
   - `📦 Treasure Room` (`treasure`, Combat, `75 XP`, `20×20`)
2. **1-Line Prompt + `✨ Manifest Beat`:**
   - Calls read-only server sub-action `story_action` / `manifest_beat_draft` backed by `server/src/services/beatCrafter.ts`.
   - Hybrid deterministic parser + optional Gemini (`@google/genai`) polish with `4500ms` timeout, offline-safe.
   - Populates Title, Narration, DM Secret, and preset/prompt-matched Monsters, Terrain, Chests, NPCs, or Q&A choices.
3. **Minimal Fields + Live Config Summary Pill:**
   - Visible upfront: `Beat Title` + `Narration (Shown to Adventurers)` + `.dm-config-pill` showing active mode, floor, XP, grid size, and staged attachment counts alongside a `Customize ▾` toggle.
   - Sticky footer: `Present immediately to Adventurers` + `Create Beat`.

### 3. Single Collapsible `Customize` Drawer
- Hidden by default (`customizeOpen = false`).
- Compact inner tabs: `Settings`, `Monsters`, `NPCs`, `Loot & Chests` (merging the two previously duplicated Chest drawers), `Arena Map`, and `Q&A` (filtered by `beatType`).

### 4. Terminology Consistency
- Uses `Adventurers` consistently across UI labels and generated narration (never `Climbers`).
