# Session Generator & Exploration Composer Redesign

**Date:** 2026-12-06  
**Scope:** Project (Shared Types + Server Actions/AI + DM UI + Integration Tests)

---

## 1. Intent & Why

The DM preps sessions as rough, bulleted chapter outlines in Google Docs (e.g., *Chapter 1 – The Start of the Beginning*, with options like *Explore the Surrounding Area* listing 4 concrete encounters and unlocks, *Go to Radiakins*, and *The Dark Journey*).

The current `+ Create Beat` form fights that workflow:
- It dumps 40–60 open inputs at once for Exploration beats (every waypoint expanded above the Create button) and forces a rigid "Origin → Destination" road-trip framing.
- It only offers a cramped 1-line AI prompt per beat, with no way to bring in a full chapter outline or group beats by session.
- During live play, the Beats tab mixes all historical beats together instead of focusing on the current session.

**Goal:** Add a dedicated **Sessions** tab featuring a **Session Generator** that turns pasted chapter notes into an editable beat outline, generates playable beats **one at a time** (with review & tweak before saving), and lets **Start Session** scope the Beats tab strictly to that session—while keeping the existing manual `+ Create Beat` workflow intact (and decluttering its Exploration node editor).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Paste-notes → Outline:** Paste a full Google Doc chapter into **Session Generator**; AI skims it into a session title + ordered checklist of proposed beats (each with beat type, title, floor, and extracted source notes/stops).
- **Generate One Beat at a Time:** Each outline item generates a playable beat draft via the existing `manifest_beat_draft` pipeline (upgraded to accept multi-line notes and turn explicit bullet stops/unlocks into Exploration waypoints and DM notes, Combat encounters, or Narration prompts).
- **Editable Before & After:** DM can edit/reorder/delete/retype items in the outline, tweak the generated beat draft before saving, and still edit beats after saving.
- **Session-Scoped Live Play:** Clicking **Start Session** on a planned session activates it and opens the **Beats** tab filtered to **only that session's beats** (with a one-click toggle to view All Beats when needed).
- **Declutter Exploration Editing:** Replace the 40-field all-nodes-expanded list with an interactive map preview + **tap-a-node editor** (only the selected waypoint's fields are open at once) in both Session Generator and `+ Create Beat`.
- **Resilient Offline/Fallback Behavior:** Both outline skimming and beat generation have fast deterministic fallbacks when Gemini is unavailable or times out (no hanging buttons).

### Non-Goals
- Direct Google Docs OAuth / live two-way sync (copy-paste from Google Docs is sufficient).
- Bulk "generate all beats in one shot" AI calls.
- Replacing or removing the existing `+ Create Beat` manual composer.
- Changing Player-facing Exploration Beat gameplay mechanics.

### Anti-Goals
- Dumping 40+ open form inputs onto a single screen.
- Breaking existing beats that have no `sessionId` (they remain accessible under "All Beats" and can optionally be assigned to a session).
- Blocking the DM if AI is slow or returns an imperfect split (every outline item and generated beat must be freely editable).

---

## 3. Approaches Considered

### Approach 1: Outline First → Generate One Beat at a Time *(Selected)*
Paste full chapter notes → one fast AI skim produces an editable checklist of proposed beats → click **Generate Beat** on any outline item one at a time, review/tweak in a compact preview, and save into the session → click **Start Session** to filter the Beats tab to that session.
- **Tradeoff:** One click per beat instead of bulk generation, but fast (no AI timeouts), accurate, and lets the DM leave unvisited branches ungenerated until needed.

### Approach 2: Sequential AI Wizard (No Outline Step)
Paste notes and have AI generate Beat #1 immediately, then "Next Beat →" iteratively slices the doc.
- **Tradeoff:** Minimal UI, but hides how the chapter is carved up, prevents jumping directly to Option 2 before Option 1, and is fragile across reloads.

### Approach 3: One-Shot Full Session Generation
Paste notes and generate all 4–6 complete beats (maps, nodes, encounters, narration) in a single AI request.
- **Tradeoff:** Single click, but prone to 503 timeouts/truncation on longer notes and wastes generation on branches players skip.

---

## 4. Data Model (`shared/types.ts`)

Add planned session structures to `GameState` (persisted in `state.json`, DM-only in `filterState.ts` so players never see unrevealed chapter outlines):

```ts
export interface SessionOutlineItem {
  id: string;
  title: string;
  beatType: BeatKindType; // 'exploration' | 'combat' | 'narration'
  floor: number;
  summary: string;        // 1-2 line overview
  sourceNotes: string;    // Relevant excerpt/bullets extracted from the pasted doc
  generatedBeatId?: string | null; // Links to StoryBeat.id once materialized
}

export interface CampaignSession {
  id: string;
  title: string;
  floor: number;
  rawNotes: string;       // Original pasted Google Doc text (kept for reference/re-skimming)
  outline: SessionOutlineItem[];
  status: 'draft' | 'active' | 'completed';
  createdAt: string;
  startedAt?: string | null;
}
```

Extensions to existing types:
- `StoryBeat.sessionId?: string | null` — links a beat to its `CampaignSession.id` (optional for backward compatibility).
- `SessionState.activePlannedSessionId?: string | null` — tracks which `CampaignSession` is currently running.
- `GameState.plannedSessions?: CampaignSession[]` — list of DM-created sessions (masked to `[]` for non-DM roles in `filterState.ts`).

---

## 5. Server Actions & AI Pipeline

### 5.1 New `story_action` Sub-Actions (DM-only)
Keep all story/session-planning actions under `story_action` (matching existing architecture) or a dedicated `session_plan_action`:
- `skim_session_outline`:
  - Input: `{ rawNotes: string; floor?: number; titleHint?: string }`
  - Uses Gemini (with short timeout + deterministic heading/bullet parser fallback) to extract:
    - `title` (e.g. first heading like `CHAPTER 1 – THE START OF THE BEGINNING`)
    - `outline: SessionOutlineItem[]` (typically 2–8 beats), classifying each as `exploration`, `combat`, or `narration` and preserving the relevant bullet stops/unlocks in `sourceNotes`.
  - Automatically creates and saves a new `CampaignSession` in `state.plannedSessions` and returns it.
- `create_planned_session` / `update_planned_session` / `delete_planned_session`:
  - Create blank session, rename, update `outline` (add/edit/reorder/delete outline items, change `beatType` or `sourceNotes`), or delete a session (unlinking `sessionId` on beats without deleting beats unless requested).
- `start_planned_session`:
  - Input: `{ sessionId: string }`
  - Marks the target session `status: 'active'`, sets `state.session.activePlannedSessionId = sessionId`, sets `state.session.status = 'active'` (if not already live), and records `startedAt`.
- `stop_planned_session` / `set_active_planned_session`:
  - Allows clearing the active filter or switching sessions cleanly.

### 5.2 Upgrade `manifest_beat_draft` for Multi-Line Notes
- Allow `prompt` up to ~4,000 characters (preserving line breaks & bullet lists) instead of truncating to a short single line.
- When `beatType === 'exploration'`, instruct the AI (and deterministic fallback parser) to:
  - Detect bullet/numbered stops (e.g., `1st encounter: GOBLINS with treasure chest`, `2nd encounter: SAVE THE CARAVAN`) and map them directly into `nodes` with matching titles, node kinds (`ambush`, `chest`, `npc`, `landmark`, `hazard`), and put unlock/reward notes (`WARRIOR JOB UNLOCKED`, `MERCHANT UNLOCKED`) into each node's `dmNote`.
  - Allow area-style origins/destinations (e.g., `Settlement Outskirts` → `Surrounding Wilds`) when no explicit City A → City B route is mentioned.
- When `create_beat` receives `sessionId` and optional `outlineItemId`, attach `beat.sessionId = sessionId` and link `outlineItem.generatedBeatId = beat.id`.

---

## 6. UI Architecture

### 6.1 New `Sessions` Tab (`DmView.tsx` + `DmSessionsTab.tsx`)
- Add `Sessions` to the primary DM navigation bar (alongside `Beats`, `Party`, `Monsters`, `More`).
- **Top Panel — `✨ Session Generator`:**
  - Large multi-line textarea: *"Paste your session or chapter notes from Google Docs..."*
  - Floor selector + **✨ Skim into Session Outline** button (plus a lightweight `+ Blank Session` option).
- **Saved Sessions List & Active Outline Workspace:**
  - Each session card shows Title, progress (`2 / 4 Beats Built`), status badge, and a prominent **▶ Start Session** button (or **● Active Session — Open Beats** if already active).
  - Expanding/selecting a session shows its **Outline Checklist**:
    - Each item shows `#`, Beat Type pill (clickable/editable dropdown: Exploration / Combat / Narration), Title, short summary, and collapsible Source Notes.
    - Reorder (`↑`/`↓`), Edit, Delete, and `+ Add Outline Beat` controls.
    - Primary action per item:
      - If not yet generated: **✨ Generate Beat**
      - If already generated: **✓ Open Beat** (jumps to Beat detail) or **↻ Regenerate**
  - **One-at-a-Time Beat Review Drawer/Card:**
    - Clicking **✨ Generate Beat** runs `manifest_beat_draft` with that item's `sourceNotes`, `title`, `beatType`, and `floor`.
    - Shows a compact, scannable preview (Title, Narration, Beat-specific preview—for Exploration: `ExplorationMapSvg` + **Tap-a-Node Editor** for just the clicked node; for Combat: monster chips; for Narration: prompt & options).
    - Clicking **Save Beat to Session** creates the beat linked to `sessionId` + `outlineItemId` and marks that outline row `✓ Saved`.

### 6.2 Session-Filtered `Beats` Tab (`DmStoryTab.tsx`)
- When `activePlannedSessionId` is set, the **Beats** tab defaults to showing **only beats belonging to the active session**, with a clear banner:
  - `Active Session: Chapter 1 – The Start of the Beginning (4 beats)` + `[ Show All Beats ]` toggle + `[ Back to Sessions ]`.
- Creating a beat manually from `+ Create Beat` while a session is active defaults to attaching it to the active session (with a small dropdown to pick another session or "Unassigned").

### 6.3 Exploration Composer Declutter (`DmStoryTab.tsx`)
- In `+ Create Beat` (when Exploration is selected):
  - Replace the always-expanded 7–10 node list (`#dm-exp-node-list`) with the interactive `ExplorationMapSvg` + a **single selected-node editor card** ("Tap any waypoint on the map to edit it") plus compact node pills to jump between waypoints.
  - Keep `Origin`, `Destination`, and `Node Count` tucked cleanly into a collapsible/compact strip or auto-filled from the pasted notes so the form fits comfortably on both desktop and mobile.

---

## 7. Builder Calls & Verification

**Calls settled in this spec:**
- Sessions live in `GameState.plannedSessions` and are masked from Players in `filterState.ts`.
- Deterministic fallback parser splits pasted text by headings/options/numbered items so Session Generator works even with no Gemini API key or during 503 spikes.
- Existing `Start Session` in the topbar remains compatible (toggles live session state); clicking **Start Session** on a planned session activates both that planned session filter and live session mode.

**Verification plan:**
- Type-check + build (`npx tsc --noEmit -p client/tsconfig.json; npm run build`).
- Integration tests in `tests/integration.test.ts` covering `skim_session_outline` (fallback parser with Chapter 1-style notes), `create_beat` with `sessionId` + `outlineItemId`, `start_planned_session`, player masking of `plannedSessions`, and Exploration bullet-stop node extraction.
