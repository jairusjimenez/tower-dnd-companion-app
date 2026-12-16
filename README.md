<div align="center">

# 🗼 The Tower — DnD Companion App

**Current Version: `v1.5.1`**

[![Version](https://img.shields.io/badge/version-v1.5.1-d4af37?style=for-the-badge)](https://github.com/jairusjimenez/tower-dnd-companion-app)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61dafb?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?style=for-the-badge&logo=fastify&logoColor=white)](https://fastify.dev/)
[![Realtime](https://img.shields.io/badge/Realtime-SSE-22c55e?style=for-the-badge)](#)
[![Mobile Ready](https://img.shields.io/badge/Mobile-375px%2B-8b5cf6?style=for-the-badge)](#)

A mobile-first, real-time **D&D 5e × Korean Manhwa Tower RPG** virtual tabletop and live-table companion app.  
Built for **1 Dungeon Master + a full party of Adventurers** climbing `1F → 100F` together on phones, tablets, or desktops—synchronized instantaneously via **Server-Sent Events (SSE)** with zero-cost self-hosting over **Cloudflare Tunnels** or cloud deployment via **Docker / Render**.

![The Tower Login Screen](docs/images/login.png)

</div>

---

## ✨ Outstanding Features (`v1.5.1`)

### 1. ⚔️ 5-Tier Job Advancement, Hybrids, Skill Mastery & DM Job Forge
- **4 Starter Jobs & 5-Tier Branching Graph:** Choose **Warrior**, **Healer**, **Mage**, or **Archer** and advance across 5 tiers (`Starter Lv 10 → Advanced Lv 20 → Expert Lv 30 → Master Lv 40 → Sovereign Lv 50`) spanning **8 pure branches** and **6 built-in Hybrid paths** (*Spellblade, War Cleric, Blade Dancer, Arcane Archer, Field Warden, Mystic Sage*).
- **Combat-Only Use-Based Skill Mastery:** Every Job skill and spell starts at **Rank 1 (`0.80×` power)** and scales to **Rank 10 (`1.50×` power)** strictly through live combat use (zero out-of-combat cheesing), with strict MP & range validation.
- **Per-Level Stat Growth & Mechanical Job Passives:** Every Job Level grants deterministic stat growth (`VIT → +2 Max HP`, `INT → +1 Max MP`), and each tier unlocks **2 mechanical Job Passives** (`source: 'job'`) wired directly into combat calculations.
- **Triple Breakthrough Gate & Keep-on-Reset:** Advancing tiers requires hitting the Job Level cap, mastering a current-tier skill (`Rank 3/5/7/9`), and paying Tribute or spending a DM-granted **Advancement Seal**—preserving all prior stats, passives, and Mastery Ranks on reset.
- **DM Job Forge & AI Dream-Job Crafter:** Unlock starters in 1 click, offer **Job Changes**, grant Seals/Job XP, or forge custom & player-exclusive dream classes (`exclusiveToCharacterId`) via **Gemini AI** or an instant deterministic **Fast Local Draft**.

### 2. 🐾 Bonded Pets, 3-Stage Evolution, In-Combat Taming & Summoned Familiars
- **Permanent Bonded Pets:** Acquire Pets via DM grants, Story Beat unlocks, Merchant Eggs, or **In-Combat Taming**—throw a Treat at any weakened tamable monster (`≤30% HP`, within `3` spaces) to roll a taming check and convert it into a permanent ally.
- **Treats, Intimacy & 3-Stage Evolution:** Feed 5-tier Merchant Treats (*Tower Jerky → Celestial Nectar Drop*) to raise Intimacy (`1–10`) and evolve Pets from **Base → Awakened** (`Lv 10 + Intimacy 3`, `1.25×` stats) **→ Sovereign** (`Lv 35 + Intimacy 6`, `1.55×` stats + signature 3rd spell).
- **Spell- & Monster-Summoned Familiars:** 6 elemental Grimoire Summon Spells and Monster Summon Skills conjure temporary Familiars with their own Initiative turns, level-scaled active caps (`1` below Lv 10 / `2` at Lv 10+), direct AC/DR combat resolution (zero reaction modal spam), automatic Player HUD takeover on companion turns, and **AI Familiars** DM automation.

### 3. 🗺️ Real-Time Tactical Arena, Painted Biomes & Procedural FX
- **Interactive HTML5 Canvas Arenas (`20×20` to `50×50`):** Default `150%` zoomable, draggable, pinch-to-zoom mobile combat map (`100dvh` viewport-locked `PlayerCombatHud`) with painted biome backdrops (*Forest, Volcanic, Frost, Desert, Dungeon, Shinsu*), multi-tile obstacles, BFS pathfinding, and **AI Auto-Act** monster turns.
- **Tactical Ranged Combat & Elemental Terrain Combos:** `PER`-scaled bows/crossbows, impassable terrain LoS blocking, unit cover penalties (`-2` per unit, `-2` point-blank), **Natural 1 Friendly Fire**, elevation/cover tiles (*Bridge, Cliff, Brush*), and live elemental terrain reactions.
- **Procedural Animations with Zero Idle CPU:** Smooth BFS walking hops, melee slashes, ranged arrows, element-themed spell projectiles/AoE bursts, and floating damage/crit numbers synced via a 6-event `recentArenaFx` ring buffer that stops rendering when idle.

### 4. 🎲 Opposed Dice Clash, Status Effects & Per-Player Observe Fog-of-Info
- **Streamlined 3-Choice Reactive Clash:** When attacked in Reactive mode, Adventurers choose **React** (*Parry* with Stun proc or *Counter-Attack* with stacking `% HP` Bleed), **Use Reaction Spell**, or **Dodge / Block** (VIT-scaled up to `95%` mitigation)—complete with live expected damage previews and 3-column animated dice rolls (`Accuracy / Damage / Final`).
- **10+ Buffs & Debuffs + Round Limits:** Full tactical status suite (`shield, empower, haste, regen, burn, poison, bleed, armor_break, weaken, slow, stun`) with start-of-turn ticking, hover/touch-hold `TokenTooltip` stack badges, Dota 2-style equal-width `SegmentedBar` vitals, and configurable combat round limits.
- **Per-Player Observe Fog-of-Info:** Unobserved monster HP, AC, DR, damage formulas, and skills are server-masked per player (`filterState.ts`) until that Adventurer uses **Observe** (enforcing terrain/unit Line-of-Sight).

### 5. 🏰 Settlement Building, Walkable 2D Biome Cities, Cutscenes & Main Quests
- **Collaborative Settlement Founding (`settlement_build`):** Parties vote on Core Structures (*Circular Wall, Resting Station, Religion Spot*), gather/build/defend each turn, escalate ambushes into tactical skirmishes, and name their home via a **2-stage City Naming Poll**.
- **Walkable 2D Biome Cities & Politics:** Multi-city floors with painted 2D districts (*Royal Court, Artisan Quarter, Market Plaza, Guild Ward*), recruitable NPC workshops (*Blacksmith, Alchemist, Enchanter, Inn, Shrine*), allied **Builder Pacts** (up to `50%` Gold & `-2` Beat discounts), Noble Factions, Royal Commissions, and Spawn City seeding.
- **Campaign Main Quests & Settlement Cutscenes:** Multi-floor Main Quest arcs (`1F → 100F`) with a slim pinned **Active Quest Bar** below the Player hero card, deferred Royal Turn-Ins with pulsing gold `★` beacons, and DM **Stage Hidden** cutscenes featuring asymmetric limping animations, blood-drip trails, and party consensus voting.
- **Exploration Hubs & Multi-Beat Session Generator:** Paste raw DM session notes to manifest complete multi-beat sessions (`combat`, `scene`, `exploration_hub`, `settlement_build`) with automatic region city linking, boss seeding, and idempotent beat completion unlocks.

### 6. 💎 200-Skill Passive Gacha, 6-Element Magic & 6 Special Dungeon Chests
- **Progression & Milestones:** `20 / 40 / 60 / 80 / 100` Stat Milestone Awakenings, 6-slot Diablo-style equipment grid, player-to-player item trading, Camp Merchant shop, and free-flow **6-Element Spell Crafting** (*Fire, Earth, Wind, Water, Light, Dark*).
- **200-Skill 7-Tier Passive Gacha:** `Normal` (55%) → `Mythic` (0.5%) pool with floor-shifted odds, duplicate stack multipliers (`+50%, +60%, +70%...`), decline rewards, and full pending-draw crash recovery.
- **6 Special Dungeon Chests with Web Audio Fanfare:** **Locked** (3-try stat check + trap), **Bloody** (HP/MP sacrifice for +1 Tier), **Mimic** (disguised as Standard until opened!), **Fate** (`LUCK` gamble), **Trapped** (disarm or pry), and **Twin-Seal Co-op** (2+ Adventurers share loot).

### 7. 👑 DM Sanctum, Tower Laws, Constellations & LitRPG Session Chronicle
- **Mobile & Desktop DM Sanctum:** 12-tab desktop workspace + fixed 4-tab mobile bottom dock with slide-up tool sheet, dirty-state protection against live SSE overwrites, and 1-tap AI/deterministic Forges (**Beats, Monsters, NPCs, Treasures, Chests, Cities, Companions, Jobs**).
- **Tower Laws & Constellation Sponsors:** 1-tap ruleset presets (*Tower System, Classic 5e, Gritty Hardcore*), **6 live server-enforced Tower Laws** (*Blood Moon, Mana Surge, Mana Drought, Glass Cannon, Iron Bastion, Blessed Spire*), and Patron Deities with automatic Favor Tiers (*Acolyte → Avatar*), Whispers, Gifts, Edicts, and Divine Wrath.
- **Lossless Session Chronicle & LitRPG AI Narrator:** Records up to 2,000 DM-only session events, supports **1-Tap Session MVP Awards**, generates unhinged *Dungeon Crawler Carl*-style LitRPG recaps via Gemini AI, and exports 1-click to Google Docs via Apps Script webhook.

### 8. 🔒 Signed Cookie RBAC, Full Campaign Backup & Free Cloudflare Tunnel Self-Hosting
- **Production Security & Performance:** `scrypt` password hashing, HMAC-SHA256 `HttpOnly` cookies, `@fastify/helmet` CSP, NAT-safe rate limiting, gzip compression, lazy-loaded DM/Player bundles (`411 kB` main JS), and mobile `visibilitychange`/`online` SSE auto-resync.
- **Atomic Persistence & 1-Click Migration:** Crash-safe atomic `JsonStateRepository` with rotating backups + **DM-only Full Campaign Backup Export & Import** (`GET/POST /api/admin/*-backup`) that bundles `state.json` (including player password hashes) and all `uploads/` portraits into a single portable file.
- **Zero-Cost Self-Hosting (`host-cloudflare.ps1`):** Run `.\host-cloudflare.ps1` on Windows to build, launch the production server, and open an instant HTTPS `https://*.trycloudflare.com` tunnel for your players with zero monthly server cost.

---

## 📸 Screenshots (`v1.5.1`)

### Player Mobile Experience (`390×844`) — Status, 5-Tier Jobs, Pets & Combat HUD
| Mobile Player Dashboard | 5-Tier Jobs & Skill Mastery | Bonded Pets & Evolution | Mobile Combat HUD (`100dvh`) |
| :---: | :---: | :---: | :---: |
| ![Player Dashboard](docs/images/player-dashboard.png) | ![5-Tier Jobs & Skill Mastery](docs/images/v15-player-jobs.png) | ![Bonded Pets & Evolution](docs/images/v15-player-pets.png) | ![Mobile Combat HUD](docs/images/v15-mobile-combat-hud.png) |

### DM Sanctum — Story Beats, Job Forge & Tower Laws
| DM Sanctum — Story Beats & Main Quests | DM Job Forge & AI Dream-Job Crafter |
| :---: | :---: |
| ![DM Story Beats](docs/images/dm-story-beats.png) | ![DM Job Forge](docs/images/v15-dm-job-forge.png) |

| Tactical Combat Arena (`20×20` Painted Grid & DM HUD) | Rules, Live Tower Laws & Constellations |
| :---: | :---: |
| ![Tactical Combat Arena](docs/images/beat-map.png) | ![Rules & Tower Laws](docs/images/v15-dm-rules-laws.png) |

### Painted Biome Arenas & Walkable 2D City Districts
| Forest Arena | Volcanic Arena | Royal Court | Market Plaza |
| :---: | :---: | :---: | :---: |
| ![Forest Arena](client/public/assets/arenas/arena-forest.jpg) | ![Volcanic Arena](client/public/assets/arenas/arena-volcanic.jpg) | ![Royal Court](client/public/assets/district-royal-court.jpg) | ![Market Plaza](client/public/assets/district-market-plaza.jpg) |

### Special Chests, Opposed Clashes & 3-Column Dice Rolls
| Special Dungeon Chest Reveal | 3-Column Attack & Damage Roll | Streamlined Opposed Clash | 2D Walkable City District |
| :---: | :---: | :---: | :---: |
| ![Chest Reveal Modal](docs/images/v10-chest-reveal.jpg) | ![3-Column Attack Roll Modal](docs/images/v07-attack-roll.jpg) | ![Opposed Clash Choices](docs/images/v07-opposed-clash-choices.jpg) | ![Biome City District](docs/images/v10-city-district.jpg) |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js `>= 18.0.0`** (verified on Node `v20+`)
- Optional for free self-hosting: **[`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)** (`winget install --id Cloudflare.cloudflared`)

### Option A: One-Click Self-Hosting with Cloudflare Tunnel (Free, Windows)
1. Copy `.env.example` to `.env` and set your `DM_PASSCODE` (and optional `GEMINI_API_KEY`):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Install dependencies once and launch:
   ```powershell
   npm install
   .\host-cloudflare.ps1
   ```
3. Share the generated `https://*.trycloudflare.com` URL with your players. Press `Ctrl+C` when your session ends (use `.\host-cloudflare.ps1 -Rebuild` after pulling updates).

> **Migrating an existing campaign?** Open **DM Sanctum → Session → Campaign Backup & Migration** to export a full `.json` backup (including player accounts, passwords, and uploaded portraits) and import it on your new host in 1 click.

### Option B: Local Production Run
```bash
npm install
npm run build
npm start
```
Open `http://localhost:3456` (or `http://<your-local-IP>:3456` on devices on your LAN).

### Option C: Development Mode
Run the Fastify watcher and Vite dev server (`http://localhost:5173`, proxied to `:3456`) in two terminals:
```bash
npm run dev:server
npm run dev:client
```

### Typecheck & Automated Tests
```bash
npm run typecheck
npm test
```
Runs **55 full-stack integration suites** (`tests/integration.test.ts`) plus **5 dedicated `v1.5` Jobs & Backup test suites** (`tests/jobs.*.test.ts`) covering RBAC, cookie auth, atomic persistence, backup export/import, combat, terrain combos, cities, quests, cutscenes, pets/familiars, and 5-tier job advancement.

---

## ☁️ Cloud Hosting (Docker / Render)

1. Push this repository to GitHub (`main`).
2. Deploy via **Render Blueprint** (`render.yaml`) or any container host using the multi-stage [Dockerfile](Dockerfile).
3. Set environment variables:
   - `NODE_ENV=production`
   - `DM_PASSCODE` — your Dungeon Master login passcode
   - `SESSION_SECRET` — random 32+ character secret for signing `HttpOnly` cookies
   - `GEMINI_API_KEY` *(optional)* — enables AI portrait art, AI Dream-Job Crafter, and LitRPG Session Narrator
   - `GOOGLE_DOC_WEBHOOK_URL` & `GOOGLE_DOC_WEBHOOK_SECRET` *(optional)* — enables 1-click Google Doc chronicle export via [chronicle-webhook.gs](docs/google-apps-script/chronicle-webhook.gs)

---

## ⚖️ Balance: "Tower-Hard Ascent" Curve

All tuning constants live in [`shared/balance.ts`](shared/balance.ts) as a single source of truth for both server enforcement and client previews.

| Lever | Early Game (Lv 1) | Growth |
| :--- | :--- | :--- |
| **Starting Stats** | `24 HP`, `15 MP`, `3 Spaces` Move, all attributes `10`, `6` free stat pts, `60G`, `1` Mana Stone, 2 Healing Vials | `VIT` = `+2 Max HP`, `INT` = `+1 Max MP`; Move scales with `AGI` (`+1` / 4 AGI > 10) & Floor (`+1` at 5F, `+2` at 15F…) |
| **Stat Modifier** | `floor((SCORE - 10) / 3) + floor(SCORE / 30)` (`16 → +2`) | Scales sharply late (`20 → +3`, `100 → +33`) |
| **Damage** | `max(1, RAW_DMG * CRIT_MULT + STAT_MOD + floor(LEVEL / 3) - TARGET_DR)` | `+1` damage every 3 character levels |
| **Level-Up** | XP to next level = `100 + (level - 1) * 60` | `+2` stat pts (`+3` every 3rd level), `+5 Max HP` (+VIT mod), `+2 Max MP`, `+1` Passive Ticket |
| **Monsters** | Bestiary presets are Floor 1 baselines | `+22%` HP/floor, `+1 AC / 2 floors`, `+1 DR / 3 floors`, `+0.8` atk/floor, `+1.5` dmg/floor |
| **Combat & Accuracy** | `d20 + STAT_MOD + WEAPON_BONUS + floor(LEVEL / 4)` vs AC | Nat `1` auto-misses (ranged friendly-fire risk), crit auto-hits, `+1` accuracy every 4 levels |
| **Resources & Rest** | Spell MP cost = `ceil(avg damage / 2)` (no resting mid-combat) | Post-combat **Rest Spots** restore `+50%` Max HP & MP once monsters are cleared |

---

## 🏗️ Tech Stack & Project Structure

- **Backend:** TypeScript 5 + Fastify 5 (`@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/compress`, `@fastify/static`, `zod`) + SSE (`/api/events`) + atomic `JsonStateRepository`.
- **Frontend:** React 18 + TypeScript + Vite 6 + HTML5 Canvas (`client/src/`) + Plain Global CSS (`:root` design tokens).
- **Shared Domain Layer:** Single source of truth (`shared/`) for types, safe recursive-descent formula evaluation, gacha pools, 5-tier job graphs, companion catalogs, floor scaling, and seeded terrain.

```text
dnd-vtt/
├── shared/                     # Consolidated domain logic shared by server & client
│   ├── types.ts                # Core interfaces (GameState, Character, Monster, StoryBeat, Session)
│   ├── formulas.ts             # Safe formula parser, grid/line math, getArenaCellPx
│   ├── rules.ts                # Floor scaling, spell clamping, locks, AC/DR & stat helpers
│   ├── balance.ts              # Tower-Hard Ascent tuning, effect modifiers & round limits
│   ├── jobs.ts                 # 5-tier Job Graph (4 Starters + 8 pure + 6 hybrids), Mastery/XP & Passives
│   ├── companions.ts           # Pet, Familiar & Treat catalogs, evolution, taming & BFS placement
│   ├── passiveSkills.ts        # 200-skill 7-tier gacha catalog & bonus summarizer
│   ├── settlements.ts          # Building blueprints, 2D clearing/city plots & crafting recipes
│   ├── settlementCutscenes.ts  # Cutscene presets, limping/blood-drip metadata & quest extractor
│   ├── terrain.ts              # Deterministic seeded arena terrain generator
│   └── tokenIcons.ts           # Monster & NPC vector icon registry & archetype matching
├── server/src/                 # Fastify backend
│   ├── auth/                   # scrypt passwords & HMAC-SHA256 HttpOnly cookie sessions
│   ├── routes/                 # /health, /api/auth/*, /api/state, /api/events, /api/action, /api/admin/*-backup
│   ├── actions/                # Zod-validated handlers (session, combat, character, item, map, story, quest, companion, job)
│   ├── services/               # dice, art, deities, aiDm, narrator, beatUnlocks, crafters, jobEngine, terrainEffects
│   ├── realtime/               # Role- & character-filtered SSE broadcaster
│   └── store/                  # initialState, filterState/per-player masking, JsonStateRepository
├── client/                     # React + Vite frontend
│   ├── public/assets/          # Painted biome arenas, walkable city districts, portraits & terrain sprites
│   └── src/
│       ├── context/            # VttContext (cookie bootstrap, SSE sync, toasts, modals)
│       ├── canvas/             # Scaled canvas coords, walkMotion, arenaFx, Tower/Beat/Settlement renderers
│       ├── components/         # auth/, onboarding/, player/, dm/, arena/, modals/, common/
│       └── styles/             # base.css (:root tokens), login.css, layout.css, game.css, modules/
├── tests/
│   ├── integration.test.ts     # 55 full-stack production suites
│   └── jobs.*.test.ts          # Unit, migration, JobEngine, RBAC, anti-cheese & backup round-trip tests
├── host-cloudflare.ps1         # One-click Windows Cloudflare Quick Tunnel hosting script
├── Dockerfile / render.yaml    # Production container & Render Web Service blueprints
└── docs/                       # Screenshots, design specs & Google Apps Script webhook
```

---

## 📜 Release History

<details>
<summary><strong>v1.5.1 — Self-Hosting, Full Campaign Backup & Live-Table Polish</strong></summary>

- Added **DM-only Full Campaign Backup Export & Import** (`GET /api/admin/export-backup`, `POST /api/admin/import-backup`, and **DM Sanctum → Session** UI) bundling `state.json` (with `passwordHash` intact) and all `uploads/` portraits with strict filename validation and automatic pre-import backups.
- Added **`host-cloudflare.ps1`** & `.env.example` for zero-cost one-click Windows self-hosting over Cloudflare Quick Tunnels.
- Fixed DM **Tower Map → Present / Hide** beat toggle action type (`story_action`) and completed full-app release-readiness & manga/RPG visual polish pass.

</details>

<details>
<summary><strong>v1.5 — 5-Tier Job Advancement, Archer Class, Skill Mastery & DM Job Forge</strong></summary>

- Added **Archer** as a 4th Starter Job alongside Warrior, Healer, and Mage, plus a full **5-Tier Job Graph** (`Lv 10 / 20 / 30 / 40 / 50`) with 8 pure branches and **6 built-in Hybrids** (*Spellblade, War Cleric, Blade Dancer, Arcane Archer, Field Warden, Mystic Sage*).
- Added combat-only **Use-Based Skill Mastery** (`Rank 1 = 0.80× → Rank 10 = 1.50×`), per-job-level deterministic stat growth, **2 mechanical Job Passives per tier** wired into `computePassiveModifiers`, **Triple Breakthrough Gates** with Keep-on-Reset, DM **Job Change Offers**, and **DM Job Forge** (Gemini AI + Fast Local Draft + player-exclusive dream jobs).

</details>

<details>
<summary><strong>v1.4 — Pets, Treats, 3-Stage Evolution, In-Combat Taming & Summoned Familiars</strong></summary>

- Added permanent auto-growing **Pets** with 5-tier Merchant **Treats**, Intimacy (`1–10`), 3-stage evolution (**Base → Awakened → Sovereign**), **In-Combat Taming** (`≤30% HP`), and owner-down auto-retreat.
- Added 6 elemental Grimoire **Summon Spells** & Monster-Summoned **Familiars** with own Initiative turns, level-scaled active caps, direct AC/DR combat resolution, automatic Player HUD companion takeover, **DM Companions Forge**, and **AI Familiars** toggle.
- Hardened production SSE (`X-Accel-Buffering: no`, `trustProxy: true`, mobile auto-resync) and lazy-loaded DM/Player bundles (`1,480 kB → 411 kB`).

</details>

<details>
<summary><strong>v1.3 — Campaign Main Quests, Settlement Cutscenes & Modern RPG UI Polish</strong></summary>

- Added multi-floor **Campaign Main Quests** (`1F → 100F`) with pinned Active Quest Bar, **Settlement Creation Main Quest #1** + 2-stage **City Naming Poll**, deferred **Radiakins Royal Turn-Ins**, and **Settlement Cutscenes** with DM spoiler-masked staging, limping motion, and blood-drip trails.
- Upgraded visual polish with `Rajdhani` display typography, `tabular-nums`, uniform stroke SVGs, mobile bottom-sheet modals, and rebalanced monster-kill victory totals.

</details>

<details>
<summary><strong>v1.1–v1.2.1 — Settlement Build Beat, Exploration Hubs, Region Arcs & Builder Pacts</strong></summary>

- Added **Planned Multi-Beat Session Generator**, **Settlement Build Beat** founding mini-game, **Exploration Hubs** with linked child-beat round-trips, **Camp Merchant**, **Region City Auto-Linking**, **Idempotent Beat Completion Unlocks**, **Allied Builder Pacts**, and **Founding Spawn City** progression.

</details>

<details>
<summary><strong>v0.6–v1.0 — Tactical Arena, Opposed Clash, Biome Cities, Special Chests, Tower Laws & Chronicle</strong></summary>

- **v1.0:** Walkable 2D Biome Cities & politics, painted biome arenas & terrain combos, mobile DM Forges, **6 Special Dungeon Chests** with Web Audio reveal fanfare, **6 Live Tower Laws**, Constellation Sponsor System, and DM Session Gateway.
- **v0.8–v0.9:** `PER`-scaled ranged combat with LoS/cover/Nat 1 friendly fire, live procedural arena FX, mobile-first DM Sanctum dock, Lossless Session Chronicle + LitRPG AI Narrator + Google Doc export, and 0-building Settlement workshops.
- **v0.6–v0.7.1:** Mobile-first `100dvh` Combat HUD, 3-column Attack Roll modal, streamlined 3-choice Opposed Clash (Parry Stun + Counter Bleed + VIT Block), per-player Observe LoS fog-of-info, Dota 2-style `SegmentedBar` vitals, BFS pathfinding, 10+ buffs/debuffs, and vector unit icons.

</details>
