# Session Generator & Exploration Composer Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a DM **Sessions** tab with a **Session Generator** (paste chapter notes → AI/fallback outline → generate & review beats one at a time → Start Session filters Beats to that session) and declutter the Exploration node editor into a tap-a-node panel.

**Architecture:** Persist DM-only `CampaignSession` records (with `SessionOutlineItem[]`) on `GameState.plannedSessions` and track the active filter via `SessionState.activePlannedSessionId` and `StoryBeat.sessionId`. Handle session CRUD and outline skimming in a focused `server/src/actions/sessionPlanActions.ts` module, upgrade `manifest_beat_draft` / `create_beat` in `storyActions.ts` for multi-line bullet-stop notes, and build `DmSessionsTab.tsx` alongside targeted updates to `DmView.tsx` and `DmStoryTab.tsx`.

**Tech Stack:** TypeScript monorepo (`shared/`, `server/`, `client/`), React + Vite, Express + SSE state sync, Gemini API with deterministic offline fallback, Node integration test suite (`tests/integration.test.ts`).

**Spec:** [2026-12-06-session-generator-design.md](file:///d:/Antigravity/dnd-vtt/docs/superpowers/specs/2026-12-06-session-generator-design.md)

## Global Constraints

- Always refer to players as **Adventurers**, never `Climbers`.
- `plannedSessions` is DM-only; non-DM roles must receive `plannedSessions: []` from `filterState.ts`.
- Keep all React hooks above any early returns.
- Existing beats without `sessionId` remain intact and accessible via the `Show All Beats` toggle.
- AI calls (`skim_session_outline` and `manifest_beat_draft`) must fall back deterministically when Gemini is unconfigured, errors, or times out.
- Verification commands (Windows PowerShell 5.1, use `;` not `&&`):
  - Type-check & build: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`
  - Integration tests: `cd d:\Antigravity\dnd-vtt; npm test`

## Review Focus

1. **Empty or unstructured pasted notes:** Pasting whitespace-only text returns HTTP 400; pasting a single plain paragraph without headings/bullets still produces a valid 1-item outline via fallback instead of an empty outline.
2. **Deleting a beat linked to an outline item:** Deleting a `StoryBeat` clears `generatedBeatId` on any matching `SessionOutlineItem` so the DM can regenerate it instead of hitting a dead link.
3. **Deleting an active planned session:** Deleting the currently active `CampaignSession` clears `state.session.activePlannedSessionId` and unlinks `beat.sessionId` (without deleting the beats themselves).
4. **Player state isolation:** A player requesting state or calling `session_plan_action` gets `plannedSessions: []` and HTTP 403 on write actions.
5. **Exploration bullet-stop notes without Origin → Destination:** Pasting area-exploration notes (e.g. 4 numbered encounters with unlock notes) produces waypoints matching those encounters with unlock lines preserved in `dmNote`, without requiring explicit Origin/Destination inputs.

---

### Task 1: Shared Types & Player Masking

**Files:**
- Modify: `d:\Antigravity\dnd-vtt\shared\types.ts`
- Modify: `d:\Antigravity\dnd-vtt\server\src\store\filterState.ts`

**Interfaces:**
- Produces in `shared/types.ts`:
  - `export interface SessionOutlineItem { id: string; title: string; beatType: BeatKindType; floor: number; summary: string; sourceNotes: string; generatedBeatId?: string | null; }`
  - `export interface CampaignSession { id: string; title: string; floor: number; rawNotes: string; outline: SessionOutlineItem[]; status: 'draft' | 'active' | 'completed'; createdAt: string; startedAt?: string | null; }`
  - `StoryBeat.sessionId?: string | null`
  - `SessionState.activePlannedSessionId?: string | null`
  - `GameState.plannedSessions?: CampaignSession[]`
  - `FilteredGameState.plannedSessions?: CampaignSession[]`

- [ ] **Step 1: Add `SessionOutlineItem`, `CampaignSession`, and optional linkage fields to `shared/types.ts`**
  - Add the two interfaces near `StoryBeat` / `SessionState`.
  - Add `sessionId?: string | null` to `StoryBeat`.
  - Add `activePlannedSessionId?: string | null` to `SessionState`.
  - Add `plannedSessions?: CampaignSession[]` to `GameState` and `FilteredGameState`.

- [ ] **Step 2: Mask `plannedSessions` for non-DM roles in `server/src/store/filterState.ts`**
  - In `filterStateForRole`, include `plannedSessions: role === 'dm' ? (state.plannedSessions || []) : []`.

- [ ] **Step 3: Type-check & build**
  - Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`
  - Expected: exit code `0`.

- [ ] **Step 4: Commit**
  - `git add shared/types.ts server/src/store/filterState.ts`
  - `git commit -m "feat(sessions): add CampaignSession types and DM-only state masking"`

---

### Task 2: Server Session Generator Actions, Multi-Line Manifest Upgrade & Tests

**Files:**
- Create: `d:\Antigravity\dnd-vtt\server\src\actions\sessionPlanActions.ts`
- Modify: `d:\Antigravity\dnd-vtt\server\src\actions\index.ts`
- Modify: `d:\Antigravity\dnd-vtt\server\src\actions\storyActions.ts`
- Test: `d:\Antigravity\dnd-vtt\tests\integration.test.ts`

**Interfaces:**
- Consumes: `CampaignSession`, `SessionOutlineItem` from `shared/types.ts`.
- Produces:
  - Action `session_plan_action` registered in `server/src/actions/index.ts` (DM-only; 403 for players) with sub-actions:
    - `skim_session_outline`: `{ rawNotes: string; floor?: number; titleHint?: string }` -> `{ ok: true, session: CampaignSession, usedAi: boolean, plannedSessions: CampaignSession[] }`
    - `create_planned_session`: `{ title?: string; floor?: number; rawNotes?: string; outline?: Partial<SessionOutlineItem>[] }` -> `{ ok: true, session: CampaignSession, plannedSessions: CampaignSession[] }`
    - `update_planned_session`: `{ sessionId: string; title?: string; floor?: number; rawNotes?: string; status?: 'draft' | 'active' | 'completed'; outline?: Partial<SessionOutlineItem>[] }` -> `{ ok: true, session: CampaignSession, plannedSessions: CampaignSession[] }`
    - `delete_planned_session`: `{ sessionId: string }` -> `{ ok: true, plannedSessions: CampaignSession[] }` (clears `activePlannedSessionId` if matching, unlinks `beat.sessionId`)
    - `start_planned_session`: `{ sessionId: string }` -> `{ ok: true, session: CampaignSession, plannedSessions: CampaignSession[] }` (sets `activePlannedSessionId`, marks session `active`, sets `state.session.status = 'active'`)
    - `stop_planned_session`: `{ sessionId?: string; markCompleted?: boolean }` -> `{ ok: true, plannedSessions: CampaignSession[] }` (clears `activePlannedSessionId`)
  - Upgraded `story_action` sub-actions in `storyActions.ts`:
    - `manifest_beat_draft`: accepts multi-line `prompt` up to 4,000 chars; Exploration AI prompt & deterministic fallback extract numbered/bulleted stops (e.g. `1st encounter: GOBLINS with treasure chest` + indented unlock notes) into `nodes` and `node.dmNote`.
    - `create_beat`: accepts optional `sessionId?: string` and `outlineItemId?: string`; attaches `beat.sessionId` and sets `outlineItem.generatedBeatId = beat.id`.
    - `delete_beat`: clears `outlineItem.generatedBeatId` on any `plannedSessions` item pointing to `beat.id`.

- [ ] **Step 1: Implement `server/src/actions/sessionPlanActions.ts`**
  - Implement `parseOutlineFallback(rawNotes: string, floor: number, titleHint?: string): { title: string; outline: SessionOutlineItem[] }`:
    - Extract title from first heading line (e.g. `CHAPTER ...`, `SESSION ...`, `# ...`) or `titleHint` or `Floor ${floor} Session`.
    - Split sections by major headers (`OPTION \d+`, `AFTER ...`, `PART \d+`, `ACT \d+`, `SCENE \d+`, `## ...`, or blank-line-separated blocks).
    - Classify each section's `beatType`:
      - Contains `explore`, `surrounding`, `region`, `journey`, `travel`, `encounters`, `mine`, `ruins` -> `'exploration'`
      - Contains `boss`, `defeat`, `ambush`, `fight`, `battle`, `combat`, `goblin` (without multi-stop explore) -> `'combat'`
      - Otherwise -> `'narration'`
    - Always return at least 1 valid `SessionOutlineItem` for non-empty input (even a single plain paragraph).
  - Implement Gemini AI skim helper (`skimOutlineWithGemini`) with an 8s timeout; on failure/unconfigured key, fall back seamlessly to `parseOutlineFallback`.
  - Implement `handleSessionPlanAction(ctx)` enforcing `ctx.role === 'dm'` (HTTP 403 otherwise), validating empty `rawNotes` on `skim_session_outline` (HTTP 400), and committing state.

- [ ] **Step 2: Register `session_plan_action` in `server/src/actions/index.ts`**
  - Import `handleSessionPlanAction` and wire `case 'session_plan_action': return await handleSessionPlanAction(ctx);`.

- [ ] **Step 3: Upgrade `manifest_beat_draft`, `create_beat`, and `delete_beat` in `server/src/actions/storyActions.ts`**
  - Raise `prompt` slice limit in `manifest_beat_draft` from short single-line to 4,000 chars preserving newlines.
  - Add a bullet-stop extractor in the Exploration fallback (and mention explicit stops/unlocks in the Gemini Exploration prompt) so lines like `1st encounter: GOBLINS with treasure chest` + indented `WARRIOR JOB UNLOCKED` become named waypoints (`ambush`/`chest`/`npc`/`landmark`/`hazard`) with the unlock text stored in `dmNote`, and area-style origin/destination labels when none are specified.
  - In `create_beat`, persist optional `sessionId` on the created `StoryBeat` and link `outlineItem.generatedBeatId = beat.id` when `outlineItemId` is provided.
  - In `delete_beat`, clear matching `generatedBeatId` across `ctx.state.plannedSessions`.

- [ ] **Step 4: Add Suite 43 (`Session Generator & Planned Sessions`) to `tests/integration.test.ts`**
  - Test all 5 Review Focus cases + happy path:
    1. Player calling `session_plan_action` gets HTTP 403 and player state has `plannedSessions.length === 0`.
    2. Empty `rawNotes` on `skim_session_outline` returns HTTP 400; single plain paragraph produces >= 1 outline item.
    3. `skim_session_outline` with Chapter 1-style notes (Settlement, Option 2 Explore with 4 encounters, Option 3 Radiakins, After Settlement) produces a titled session with multiple typed outline items (including at least one `exploration` item preserving the 4 encounters in `sourceNotes`).
    4. `manifest_beat_draft` with the Option 2 multi-line `sourceNotes` produces an Exploration draft whose nodes include the extracted encounters (`Goblins`, `Caravan`, `Ruins`, `Abandoned Mine`) and preserve unlock notes in `dmNote`.
    5. `create_beat` with `sessionId` + `outlineItemId` sets `beat.sessionId` and `outlineItem.generatedBeatId`; `start_planned_session` sets `state.session.activePlannedSessionId` and `state.session.status === 'active'`.
    6. `delete_beat` clears `outlineItem.generatedBeatId`; `delete_planned_session` clears `activePlannedSessionId` and unlinks remaining beats' `sessionId` without deleting beats.

- [ ] **Step 5: Run type-check, build, and full test suite**
  - Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`
  - Run: `cd d:\Antigravity\dnd-vtt; npm test`
  - Expected: `ALL 43 PRODUCTION TEST SUITES PASSED!`

- [ ] **Step 6: Commit**
  - `git add server/src/actions/sessionPlanActions.ts server/src/actions/index.ts server/src/actions/storyActions.ts tests/integration.test.ts`
  - `git commit -m "feat(sessions): add Session Generator server actions, multi-line manifest, and tests"`

---

### Task 3: DM `Sessions` Tab & Session Generator UI

**Files:**
- Create: `d:\Antigravity\dnd-vtt\client\src\components\dm\DmSessionsTab.tsx`
- Modify: `d:\Antigravity\dnd-vtt\client\src\components\dm\DmView.tsx`
- Modify: `d:\Antigravity\dnd-vtt\client\src\styles\modules\exploration-beat.css` (or add focused rules in existing DM styles)

**Interfaces:**
- Consumes: `session_plan_action`, `story_action` (`manifest_beat_draft`, `create_beat`), `ExplorationMapSvg`, `CampaignSession`, `SessionOutlineItem`.
- Produces:
  - `DmSessionsTab({ onOpenSessionBeats, onOpenBeat }: { onOpenSessionBeats: () => void; onOpenBeat: (beatId: string) => void })`
  - Primary `Sessions` tab in `DmView.tsx` (desktop top nav + mobile bottom dock).

- [ ] **Step 1: Create `client/src/components/dm/DmSessionsTab.tsx`**
  - **Session Generator panel:** Multi-line textarea for pasting Google Doc notes, floor selector, **✨ Skim into Session Outline** button (calls `session_plan_action` `skim_session_outline`), and `+ Blank Session` button.
  - **Planned Sessions list:** Shows each `CampaignSession` with title, floor badge, `X / Y Beats Built` count, `▶ Start Session` (calls `start_planned_session` then `onOpenSessionBeats()`), `● Active` badge, and delete button.
  - **Selected Session Outline workspace:**
    - Editable session title + collapsible `Original Notes` viewer.
    - Ordered checklist of `SessionOutlineItem` rows:
      - Beat type selector (`Exploration` / `Combat` / `Narration`), editable title, editable `sourceNotes` (collapsible), reorder `↑`/`↓`, remove, and `+ Add Beat to Outline` (persisted via `update_planned_session`).
      - Action button per row: **✨ Generate Beat** (if ungenerated) or **✓ Open Beat** + **↻ Regenerate** (if `generatedBeatId` exists).
  - **One-at-a-Time Beat Review panel (inline below active outline item):**
    - Calls `manifest_beat_draft` with `{ prompt: item.sourceNotes || item.title, beatType: item.beatType, preset: ..., floor: item.floor, themeId }`.
    - Compact editable preview: Beat Title, Narration, and type-specific summary:
      - `exploration`: `ExplorationMapSvg` + compact waypoint pill strip + **single Tap-a-Node editor** (Title, Kind, Check DC, Description, DM Secret Note) for only the clicked node.
      - `combat`: Monster list + grid size summary.
      - `narration`: Prompt question & options summary.
    - **Save Beat to Session** button calls `story_action` `create_beat` with `sessionId` + `outlineItemId`, shows toast, and closes review panel.

- [ ] **Step 2: Wire `Sessions` tab into `client/src/components/dm/DmView.tsx`**
  - Add `'sessions'` to `DmTab` union.
  - Add `Sessions` button to primary DM tab bar and mobile bottom nav (keeping mobile dock clean and uncrowded).
  - Render `<DmSessionsTab onOpenSessionBeats={() => selectTab('story')} onOpenBeat={(id) => setActiveBeatDetailId(id)} />`.

- [ ] **Step 3: Add clean responsive styles for Session Generator & Tap-a-Node editor**
  - Ensure desktop + `375px` mobile layouts have zero horizontal overflow, clean spacing, and readable buttons.

- [ ] **Step 4: Type-check & build**
  - Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`
  - Expected: exit code `0`.

- [ ] **Step 5: Commit**
  - `git add client/src/components/dm/DmSessionsTab.tsx client/src/components/dm/DmView.tsx client/src/styles/modules/exploration-beat.css`
  - `git commit -m "feat(sessions): add DM Sessions tab and one-beat-at-a-time Session Generator UI"`

---

### Task 4: Session-Filtered `Beats` Tab & Exploration Composer Declutter

**Files:**
- Modify: `d:\Antigravity\dnd-vtt\client\src\components\dm\DmStoryTab.tsx`
- Modify: `d:\Antigravity\dnd-vtt\client\src\components\dm\DmView.tsx` (pass `onOpenSessionsTab` prop)

**Interfaces:**
- Consumes: `state.session.activePlannedSessionId`, `state.plannedSessions`, `StoryBeat.sessionId`.
- Produces:
  - Active-session filtering on the `Beats` list in `DmStoryTab` with `Show All Beats` toggle and `Sessions` shortcut.
  - Tap-a-node Exploration editor inside `+ Create Beat` replacing the always-expanded 7–10 node card stack.

- [ ] **Step 1: Add session-scoped filtering in `DmStoryTab.tsx`**
  - Read `activePlannedSession = (state.plannedSessions || []).find((s) => s.id === state.session?.activePlannedSessionId) || null`.
  - Track `showAllBeats` state (default `false` whenever `activePlannedSession` is set).
  - Render an active-session banner above the Beats list when `activePlannedSession` is active: session title, filtered beat count, `[ Show All Beats ]` / `[ Session Only ]` toggle, and `[ Sessions ]` button.
  - In `+ Create Beat`, default new beats' `sessionId` to `activePlannedSession?.id` (with a compact selector in Customize or top pill if sessions exist) and pass `sessionId` in `create_beat`.

- [ ] **Step 2: Declutter the Exploration composer in `DmStoryTab.tsx`**
  - Replace the always-expanded `#dm-exp-node-list` (all 7–10 nodes open at once) with:
    1. `ExplorationMapSvg` (clicking any node selects it)
    2. A compact horizontal pill strip of waypoints (`#1 Origin`, `#2 ...`, etc.)
    3. A **single selected-node editor card** (`#dm-exp-selected-node-editor`) showing fields only for `selectedExpNodeId` (defaulting to the first editable waypoint).
  - Upgrade the `Manifest Trail` prompt input to a compact multi-line textarea when in Exploration mode so manual users can also paste bullet notes directly.

- [ ] **Step 3: Full verification (type-check, build, integration tests)**
  - Run: `cd d:\Antigravity\dnd-vtt; npx tsc --noEmit -p client/tsconfig.json; npm run build`
  - Run: `cd d:\Antigravity\dnd-vtt; npm test`
  - Expected: build exits `0` and `ALL 43 PRODUCTION TEST SUITES PASSED!`.

- [ ] **Step 4: Commit**
  - `git add client/src/components/dm/DmStoryTab.tsx client/src/components/dm/DmView.tsx`
  - `git commit -m "feat(sessions): filter Beats by active session and declutter Exploration node editor"`
