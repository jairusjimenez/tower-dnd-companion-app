# DM Tower Spire & Campaign Log Redesign (Approach A + B)

## Overview
Redesigns `DmMapTab.tsx` from a bulky vertical control stack + plain text list into a **2D Painted Modular Tower Spire** (matching `PlayerTowerTab.tsx`'s `/assets/tower-base-1f.jpg` and `/assets/tower-tier-mid.jpg` visual language) paired with DM-only live/history telemetry, a **Unified Campaign Log**, one-tap **Present / Hide** beat toggles, and a **`+ New Beat on XF`** shortcut.

## Layout Architecture
- **Slim Top Header + Collapsible `Tower Architect ▾` Drawer:**
  - Always visible: `The Tower — DM Command` header, `★ XF Active`, `{N}F Built`, `{live}/{total} Beats Live`, optional pulsing `⚔ Combat RN` indicator, `+ Add {N+1}F` (`#btn-dm-add-floor`), `Reveal All` (`#btn-dm-reveal-all`), `Fog All` (`#btn-dm-cover-all`), and `🎨 Architect ▾`.
  - Collapsible `#dm-tower-theme-designer`: houses `New Floor Theme`, `Tower Theme Preset` + `#btn-dm-apply-tower-preset`, and batch per-floor theme selectors.
- **Responsive Desktop 2-Column / Mobile Sub-Tab Layout (`dm-tower-layout`):**
  - On desktop (`> 900px`): Left column (`1.25fr`) shows the 2D Painted Tower Spire + Selected Floor Command Drawer; Right column (`0.95fr`) shows the Unified Campaign Log.
  - On mobile (`<= 900px`): Mobile sub-tabs switch cleanly between `🗼 Tower Spire (NF)` and `📜 Campaign Log (M)`.

## Per-Floor DM Telemetry & Command Drawer
Each Spire tier displays DM-only status pills:
- Fog visibility (`👁 Visible`, `☁ Fogged`, or `◐ Partial`)
- Adventurers on floor (`★ N Adventurer(s)` with wounded/downed warning accent)
- Active combat / live beat indicator (`⚔ LIVE • RN` or `N Live`)
- Living threats count (`N Threat(s)`)
- Cleared progress & hidden draft count (`X/Y Cleared • Z Hidden`)

Tapping any floor opens the **Selected Floor Command Drawer** (auto-opened to `currentFloor`):
- **Header & Inline Floor Controls:** `{N}F — {Title}`, `+ New Beat on {N}F` shortcut (navigates to `Story Beats` -> `+ Create` pre-selected to floor `N`), Biome Theme selector, `Reveal {N}F / Fog {N}F` toggle, and `Delete Floor`.
- **`⚡ Live Now` Tab:** Active combat banner (`Enter Arena →`), Adventurers on floor (HP/MP/status/conditions), living monsters & unopened chests snapshot, and descending beat timeline with DM secrets, `Open Beat →`, and one-tap **`👁 Present` / `🙈 Hide`** toggles.
- **`📜 History So Far` Tab:** Floor tally pills (cleared/failed beats, monsters defeated, chests opened, NPC rewards claimed), resolved/failed beat outcome cards (`victorySummary` / `defeatSummary` / `defeatedLog`), and floor-filtered `sessionChronicle` + `combatLog` events.

## Unified Campaign Log (Approach B)
- Merges `state.sessionChronicle` and `state.combatLog` across all floors, sorted newest-first.
- Filterable by Floor (`All Floors`, `1F`, `2F`, ...) and Category (`All`, `Story`, `Combat`, `Loot`, `NPC / Town`, `Prompts`), with `Open Beat` jump links on beat-linked entries.
