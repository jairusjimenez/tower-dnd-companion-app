# The Tower — DnD Companion App (`v1.5`)

A mobile-friendly, real-time **Dungeons & Dragons & Korean Manhwa Tower RPG** virtual tabletop and companion app built with **Full-Stack TypeScript, React 18 (Vite), and Fastify**, synchronized live across Dungeon Masters and Adventurers via **Server-Sent Events (SSE)**.

> **New in `v1.5` — 5-Tier Job Advancement, Archer Class, Skill Mastery & DM Job Forge:** Adds **Archer** as a 4th Starter Job alongside Warrior, Healer, and Mage; a full **5-Tier Job Graph** (`Starter Cap Lv 10 → Advanced Lv 20 → Expert Lv 30 → Master Lv 40 → Sovereign Lv 50`) with 8 pure branches + **6 built-in Hybrid paths** (*Spellblade*, *War Cleric*, *Blade Dancer*, *Arcane Archer*, *Field Warden*, *Mystic Sage*); combat-only **Use-Based Skill Mastery** (`Rank 1 = 80% → Rank 10 = 150%`); **2 mechanical Job Passive Skills per tier** wired directly into `computePassiveModifiers`; **Triple Breakthrough Gate** (Job Lv cap + current-tier Mastery Rank + Tribute or DM **Advancement Seal**) with **Keep-on-Reset**; DM-offered **Job Changes**; and a **DM Job Forge** (manual + AI Dream-Job Crafter with instant deterministic local draft).

> **In `v1.4` — Pets & Summoned Familiars:** Permanent auto-growing, treat-fed, 3-stage evolvable **Pets** (*Base → Awakened at Lv 10 + Intimacy 3 → Sovereign at Lv 35 + Intimacy 6*) with **In-Combat Taming** (`≤30% HP` + Treats), plus spell- and monster-summoned temporary **Familiars** with own Initiative turns, level-scaled caps (`1` below Lv 10 / `2` at Lv 10+), direct AC/DR combat resolution, automatic Player HUD companion takeover, and DM **Companions Forge** + **AI Familiars** toggle.

![The Tower Login Screen](docs/images/login.png)

---

## Screenshots

| Mobile-First Player Dashboard | DM Sanctum — Story Beats Orchestrator |
| :---: | :---: |
| ![Player Dashboard](docs/images/player-dashboard.png) | ![DM Story Beats](docs/images/dm-story-beats.png) |

### Version 1.0 Showcase — Biome Cities, Mobile DM Forges, Special Chests & Tower Laws
| 2D Walkable Biome City District | Mobile Treasure Forge & Catalog |
| :---: | :---: |
| ![Biome City District](docs/images/v10-city-district.jpg) | ![Treasure Forge & Catalog](docs/images/v10-treasure-forge.jpg) |

| Special Dungeon Chests & Reveal Modal | Rules, Active Tower Laws & Constellations |
| :---: | :---: |
| ![Chest Reveal Modal](docs/images/v10-chest-reveal.jpg) | ![Rules & Tower Laws](docs/images/v10-rules-tower-laws.jpg) |

### Painted Biome Arenas & City Districts (`client/public/assets/`)
| Forest Biome Arena | Volcanic Biome Arena | Royal Court District | Market Plaza District |
| :---: | :---: | :---: | :---: |
| ![Forest Arena](client/public/assets/arenas/arena-forest.jpg) | ![Volcanic Arena](client/public/assets/arenas/arena-volcanic.jpg) | ![Royal Court](client/public/assets/district-royal-court.jpg) | ![Market Plaza](client/public/assets/district-market-plaza.jpg) |

### Story Beat Tactical Arena Map (`20×20` Default, Biomes, Terrain, NPCs & Chests)
![Story Beat Tactical Arena Map](docs/images/beat-map.png)

### Version 0.7 Showcase — Mobile Combat HUD, 3-Column Attack Roll & Streamlined Opposed Clash
| Mobile Combat HUD & Observe Line-of-Sight | 3-Column Attack & Damage Roll Modal |
| :---: | :---: |
| ![Mobile Combat HUD & Observe LoS](docs/images/v07-mobile-hud-observe.jpg) | ![3-Column Attack Roll Modal](docs/images/v07-attack-roll.jpg) |

| Streamlined Opposed Clash (3 Choices) | Clash Resolved (Player & Masked Monster HP Bars) |
| :---: | :---: |
| ![Opposed Clash Choices](docs/images/v07-opposed-clash-choices.jpg) | ![Opposed Clash Resolved](docs/images/v07-opposed-clash-resolved.jpg) |

---

## What's Implemented (`Version 1.5`)

### 1. Security, Signed Cookie Sessions & RBAC Onboarding
- **Two-Step Authentication (`The Tower — DnD Companion App`)**: Clean glassmorphic **Username or Email -> Password** login flow with **no mock accounts or demo quick-login shortcuts**.
- **Signed `HttpOnly` Session Cookies & Server-Side RBAC**: Authenticated sessions use HMAC-SHA256 signed `HttpOnly` cookies (`tower_vtt_session`, `SameSite=Lax`) alongside `@fastify/helmet` CSP headers and `@fastify/rate-limit`. All `/api/state`, `/api/events`, `/api/action`, and `/api/auth/update-credentials` routes strictly derive identity from the verified session cookie and ignore spoofed `role`, `characterId`, or `email` parameters.
- **DM Access & First-Time Setup**:
  - DM login via `admin` + `DM_PASSCODE` (defaults to `dm123` unless overridden in env).
  - First-time DM email setup flow (`/api/auth/dm-setup`) with reserved username enforcement (`admin`, `dm`, `dungeonmaster`, `dm@tower.gg` cannot be claimed by players).
- **Email-Whitelisted Invites & 4-Step Onboarding Wizard**:
  - DMs invite player emails in **Invites** (binding or auto-creating a character and seeding their token onto active story beat arenas).
  - Players set their password on first login using `crypto.scryptSync` + timing-safe verification, then complete the **4-Step Awakening Wizard** (Profile, Starter Kit or Custom Wooden Weapon even while a live story beat is active, Custom Portrait Upload or AI Portrait Art, and Mechanics Overview).

### 2. Player Dashboard, View-Only Session Bar & Account Modals
- **5-Tab Navigation, Pinned Active Quest Bar & Live Session Status Indicator**: Quick mobile & desktop tabs across **Stats**, **Gear**, **Spells**, **Town**, and **Tower**, paired with a slim pinned **Active Main Quest** bar below the hero card (`#p-active-quest-bar` -> `QuestJournalModal`) and a tab-bar status indicator (**`SESSION STARTED`** vs **`SESSION STOPPED (VIEW ONLY)`**). When the session is stopped, Adventurers can freely inspect all 5 tabs and use read-only inventory category filters (`All`, `Weapons`, `Armor`, `Potions`, `Relics`) while interactive gameplay actions stay locked.
- **85%-Viewport Modals (`85vw × 85vh`)**:
  - **Account Settings Modal**: Update username/password, upload a custom character portrait (`image/*` compressed client-side), switch cleanly between **`Use Uploaded Image`** and **`Use AI-Generated Art`**, or pick from a deduplicated portrait history gallery (`GEMINI_API_KEY` Imagen 3 when configured, or built-in SVG synth).
  - **DM Character Profile Modal**: Inspect any player's portrait gallery, stats, passives, Diablo-style equipped gear, inventory, and chronological activity history (newest first).

### 3. Progression, Passive Gacha, Magic & Tactical Combat (`1F–100F`)
- **XP, Level-Up & Stat Milestone Awakenings (`20 / 40 / 60 / 80 / 100`)**: Characters start at **Level 1** (`0 / 100 XP`) with **10 unspent stat points** and gain `+2 Stat Points + 1 Passive Ticket` per level-up. Crossing `20`, `40`, `60`, `80`, and `100` unlocks Awakened Abilities (and prevents refunding stats below unlocked milestone thresholds).
- **200-Skill Passive Gacha**: 7-tier pool (`Normal` 55%, `Advanced` 22%, `Rare` 12%, `Super Rare` 6%, `Super Super Rare` 3%, `Legendary` 1.5%, `Mythic` 0.5%) with duplicate stack multipliers (`+50%, +60%, +70%...`), floor-scaled Gold + XP decline rewards, full **Resume Pending Draw** modal recovery, and persistent AC/DR recalculation across equip/unequip.
- **Free-Flow 6-Element Magic**: Learn or craft spells (`Fire`, `Earth`, `Wind`, `Water`, `Light`, `Dark`) gated by `getSpellCraftLimits(floor)` and `getMaxSpellsForLevel(level)`, with MP validation and `Reaction` spell resolution during incoming attacks.
- **Equipment, Inventory & Player Trading**: 6-slot Diablo-style gear grid (`Main Hand`, `Off-Hand`, `Head`, `Body`, `Boots`, `Relic`), filterable backpack, consumable restoration items, and player-to-player item quantity trades.
- **Real-Time Tactical Arena (`20×20` to `50×50`), Reactive Combat & Turn Rules**:
  - Fire Emblem Manhattan movement (`|dx| + |dy| <= speedSpaces`), impassable seeded terrain (`Tree`, `Rock`, `Water`), PER-based **Observe** weak-spot discovery (with explicit modifier preservation and HP masking/health tiers when `showExactMonsterHpToPlayers` is disabled), ranged line-of-sight with friendly-fire resolution, chests (`0` gold/stones preserved), NPCs (dialogue & skill book / item / XP gifts), and **Reactive** **Counter / Parry / Spell / Take Hit** banners inside both `PlayerView` and `BeatDetailView`.
  - Authoritative turn order checks on `End Turn` and zoomed canvas tooltip scaling (`cellPx`).

### 4. DM Sanctum, Mechanics Builder & Atomic Persistence
- **DM Workspace Tabs**: **Story Beats**, **Tower Map**, **Rules & Deities**, **Party & Dice**, and **Invites** (with dirty-state tracking so live player SSE rolls never overwrite unsaved DM notes or mechanics edits).
- **Deterministic Terrain Preview**: Shared seeded `generateArenaTerrainFromPrompt` ensures the DM draft preview matches the saved arena map 1:1.
- **Validated Game Mechanics & Deities**: Live formula syntax validation (`Stat Modifier`, `Hit Check`, `Damage Inflicted`), custom stats & milestones, `Reactive` vs `Turn-Based` combat modes, monster HP masking (`showExactMonsterHpToPlayers`), graphical SVG polyhedral dice (`d4`–`d100`), and Patron Deity Google Docs importer.
- **Atomic Persistence (`JsonStateRepository`)**: Atomic temp-file + rename writes to `data/state.json`, rotating backups in `data/backups/`, automatic backup recovery if `state.json` is corrupted, and `schemaVersion: 2` backward-compatible state migrations.

### 5. Tactical Combat, Status Effects, Round Limits, Multi-Tile Terrain & Unit Icons (`v0.6`)
- **Attack Area & Size Modifiers**: Configurable attack shapes and `-2` to `+4` Space size modifiers across player weapons, spells, and skills as well as monster basic attacks and skills, with live directional aiming previews on the arena grid.
- **Strict Turn Enforcement & BFS Pathfinding**: Enforces active-turn ownership for both players and monsters, single-move-per-turn rules, a DM **End Turn** action in monster controls, and realistic BFS movement pathfinding that routes around impassable obstacles.
- **Multi-Tile Theme-Aware Terrain & Auto-Generate Map**: Generates floor-themed `2×2` trees, `3×2` boulders, organic rivers/lakes, pillars, crystals, and lava/ice clusters via one-click **Auto-Generate Map**.
- **Heal HP, Buffs & Debuffs**: Full tactical suite (`shield`, `empower`, `haste`, `regen`, `burn`, `poison`, `armor_break`, `weaken`, `slow`, `stun`) with automatic start-of-turn DoT/regen ticking & turn expiry, Beat Arena quick actions, and configuration in Bestiary Monsters/Skills, Custom Spells, and Main Hand Weapons.
- **Combat Round Limits & Timeout Penalties**: Default `20`-round limit (DM-editable per combat beat) with live `ROUND X / Y` HUD pills, urgent warnings in the final 3 rounds, Standard Tower timeout defeat penalties (`-25%` HP min 1, `-25%` MP, `-20%` Gold, `-15%` XP), Defeat Summary banner, and DM **Retry Battle** reset.
- **Vector Monster & NPC Icons**: Crisp auto-matched vector silhouettes (13 monster archetypes + 8 NPC archetypes) rendered on the arena canvas, Spawned Monster cards, Initiative Order, and Bestiary/NPC editors, complete with golden Boss crowns/auras, `#1`/`#2` numbered corner pips, and DM icon overrides.

### 6. Mobile Combat HUD, Opposed Clash, Observe LoS, NPC Dialogue & Progression Balance (`v0.7`)
- **Mobile-First Combat HUD (`PlayerCombatHud`)**: Viewport-locked (`100dvh`) combat layout with stacked HP/MP/EXP bars at the top, a `150%` default zoomable & draggable arena map (with two-finger pinch-to-zoom, zoom controls, hidden axis numbers, and automatic recentering on beat open & turn changes), a 5-button bottom action dock (**Move / Attack / Spells / Observe / Items**), modern dark-obsidian scrollbars, slide-up sheets, and an auto-fading full-message status banner.
- **3-Column Attack & Spell Roll Modal (`AttackRollModal`)**: Displays **Accuracy Roll `[1d20]`**, **Damage Roll `[{formula}]`** (showing individual rolled dice + modifier), and **Final Damage** side by side with animated dice cubes, plus a client-side weapon range pre-check that warns players instead of opening the modal when out of range.
- **Interactive Spell Aiming & Turn Mutual Exclusion**: Selecting a spell enters `spell` aiming mode with a purple range overlay (`terrain`-filtered) and confirmation dialog before rolling spell accuracy; attacking locks non-reaction spells and casting a non-reaction spell locks Attack for that turn (`hasCastSpellThisTurn`).
- **Streamlined Opposed Dice Clash (`CombatClashModal`)**: Removes Close/Minimize buttons while unresolved and presents **3 clear options**:
  1. **React** (combined stat-driven response: high `STR/PER` → **Parry**, high `VIT` → **Block**, high `AGI` → **Counter-Attack**).
  2. **Use Spell** (strictly Reaction spells via an inline picker; rolls `INT` accuracy vs monster AC and only rolls/animates spell damage if it hits).
  3. **Dodge** (opposed `AGI` roll: `0` damage on win, full incoming damage on fail).
  Resolved clashes display both the player's HP bar and the monster's HP bar (hiding monster HP numbers if the viewing player has not observed that monster).
- **Per-Player Observe Fog-of-Info & Line-of-Sight (`ObserveModal`)**:
  - Hides unit HP bars on the arena & Tower maps for players (keeping them visible to the DM) and masks unobserved monster HP, AC, DR, attack/damage formulas, and skills per player (`observedMonsterIds`), showing only name and icon until that player uses **Observe** (once per turn).
  - Enforces Observe Line-of-Sight (`hasObserveLineOfSight`) so impassable terrain and monster units obstruct sightlines behind them, and opens a structured **Observe Details Modal** (`ObserveModal`) with weak-spot results, stats, and skills.
- **NPC 1-Space Proximity & RPG Dialogue Modal (`NpcDialogueModal`)**: Enforces 1-space proximity for `talk_beat_npc`; tapping an NPC within movement reach in Move mode prompts a **Move & Interact** confirmation (`findClosestNpcInteractCell`) to move to the closest adjacent space and open the RPG dialogue box with gift/reward claiming.
- **Redesigned Consumable Confirmation Modal (`ConsumableConfirmModal`)**: Compact `52×52px` themed icon medallion and dynamic dual-layer **HP / MP / EXP** preview bars (`resolveConsumableEffects` supporting structured fields and item notes).
- **AGI & Floor-Scaled Movement + Floor-Scaled Loot & Boss Chests**:
  - Lowered Level 1 / 1F base movement to `3 Spaces`, scaling with **AGI** (`+1` per `+4 AGI` above `10`) and **Floor Level** (`+1` at `5F`, `+2` at `15F`, etc.) via `computeCharacterMoveSpaces`.
  - Added floor-scaled monster loot (`getFloorLootProfile`, `scaleLootDropForFloor`), restricted automatic chest drops exclusively to Boss/Mini-Boss monsters (`shouldMonsterDropChest`), added glowing halos on unopened chests, added AI DM turn execution (`aiDm.ts`), and attributed DoT (`burn`/`poison`) defeat rewards & modals (`MonsterDefeatedModal`) accurately.

### 7. Mobile Player Status Redesign, Dynamic Segmented Bars, Clash Mechanics & Unit Tooltips (`v0.7.1`)
- **Mobile-First Player Status Redesign (`PlayerStatsTab` & `PlayerView`)**: Rebuilt the player screen with a compact hero card, stacked HP/MP/EXP vitals with an inline **Level Up** button on the EXP bar, a 3-column **AC / DR / Move** bento with enlarged `24×24` icons, segmented **Attributes / Passives / History** sub-tabs, and a persistent 4-tab bottom navigation bar.
- **Dota 2-Style Equal-Width Segmented HP/MP/EXP & Monster Bars (`SegmentedBar`)**: Replaced static CSS gradients with `computeSegmentedBarTicks` (and server-masked `hpBarTicks` for unobserved monsters) so divider density scales proportionally with max HP, MP, EXP, or Monster HP using equal-width segments and bold major ticks every 5th bar — unified across Status, Combat HUD, Beat Detail, Observe, Attack Roll, Clash, Consumable Preview modals, and both HTML5 Canvas maps (`drawBeatArena.ts` & `drawTowerMap.ts`).
- **Opposed Dice Clash Overhaul (`CombatClashModal`, `combatActions.ts`, `gameHelpers.ts`)**:
  - Moved **Block** to the 3rd reaction slot (`VIT > AGI` → **Block** with VIT-scaled mitigation up to **95%**; `AGI >= VIT` → **Dodge**).
  - Added a **Stun** proc chance (`25%–75%`, `100%` on nat 20) on successful **Parry** (`STR/PER`).
  - Added a stacking, `% max HP`, start-of-round **Bleed** debuff (`3%` max HP per stack for `3` rounds, ticked via `tickBleedEffectsOnRoundStart`) triggered by **Counter-Attack** (`20%–60%` AGI-scaled proc, `100%` on nat 20).
  - Upgraded the Monster Attack stage to display separate **Accuracy `[1d20]`** and **Damage** dice alongside an explicit **Hit & Damage calculation breakdown**, added a **Counter-Attack Damage** die, and added live **Expected Damage / Heal** numbers with inline segmented HP preview bars on **Counter**, **Cast Spell**, **Dodge**, and **Block**.
- **Unit Hover Tooltips with Buff/Debuff Stack Counts (`TokenTooltip`)**: Hovering (or touch-holding) over any player, monster, or NPC token on the map displays grouped **`BUFFS (N)`** and **`DEBUFFS (N)`** pills with **`×N`** stack badges and remaining durations.

### 8. Tactical Ranged Combat (`Version 0.8.3`)
- **`PER`-Scaled Ranged Weapons & Monsters**: Bows, crossbows, slingshots, and ranged weapons scale both **Hit Roll** and **Weapon Damage** from **PER** (`Perception`), while monsters distinguish explicit melee (`1 Sp` default) from ranged attackers (`2–5 Sp`, including Bestiary presets like `Goblin Archer` and `Skeleton Marksman`).
- **Impassable Terrain Hard-Block & Cover Penalties**: Both player and monster ranged attacks are blocked by impassable terrain (omitted from canvas range overlays and rejected server-side). Units standing in the line of fire (`player`, `monster`, or `npc`) apply **`-2` Hit per unit (capped at `-4`)** and amber-tint the arena overlay; adjacent ranged shots (`1 Sp`) incur a **`-2` Point-Blank** penalty.
- **Natural 1 Friendly Fire**: Fumbling (`Nat 1`) a ranged shot with a friendly unit in front redirects the stray shot onto the frontmost ally (or fellow monster).

### 9. Live Procedural Arena Animations (`Version 0.8.4`)
- **Walking, Attack & Spell FX (`arenaFx.ts`)**: Tokens smoothly glide/hop along their BFS movement path with dust puffs, lunge & slash on melee strikes, fire glowing arrows/bolts on ranged shots, and unleash element-themed projectiles & AoE bursts for spells (`Fire`, `Water`, `Wind`, `Earth`, `Light`, `Dark`) and heals/buffs with floating damage/crit/miss numbers.
- **Zero Idle Phone CPU & Zero Extra Railway Cost**: Synchronized live across DM and Adventurers via a 6-event `recentArenaFx` ring buffer inside existing SSE broadcasts (RBAC-filtered for hidden monsters), driven by an on-demand `requestAnimationFrame` loop that stops immediately when idle and respects `prefers-reduced-motion`.
- **Interactive Stat & Breakthrough Hints**: Tapping any attribute (`STR`–`LUCK`), combat bento (`AC`, `DR`, `MOVE`), or the `i` formula toggle expands an inline hint card with plain-English stat effects and all `20 / 40 / 60 / 80 / 100` breakthrough tiers, remaining accessible even while the session is paused.
- **Mobile-First DM Sanctum (`Version 0.8.6`)**: Replaces the 9-tab top bar on phones (`<= 768px`) with a fixed 4-tab bottom thumb dock (**Beats / Party / Monsters / More**), a slide-up **More** tool sheet (`Tower Map`, `NPCs`, `Treasures`, `Chests`, `Rules`, `Invites`, `Reset`, `Exit`), a 1-tap **Open Beat** quick-jump bar, `16px` no-zoom inputs, `38–42px` touch targets, and single-column readable cards.

### 10. Session Chronicle, LitRPG Narrator & Google Doc Export (`Version 0.8.7`)
- **Lossless Session Chronicle (`recordChronicleEvent`)**: Captures up to 2,000 chronological session events (session start/stop, story beats, DM questions & player answers, combat hits/crits/misses/Nat 1 friendly fire/reactions, spells, NPC dialogues, chests, level-ups, passives, and DM table-talk notes), strictly DM-only via RBAC filtering.
- **Unhinged Dungeon Crawler Carl AI Narrator & Hybrid Export (`DmChroniclePanel`)**: Generates a 1,200–2,400 word LitRPG chapter with `[NEW ACHIEVEMENT!]` / `[SYSTEM]` callouts via Gemini (`@google/genai`, `gemini-4-hydrogen`), lets you download raw `.json`/`.md` logs for Antigravity, or exports 1-click to your Google Doc via [chronicle-webhook.gs](docs/google-apps-script/chronicle-webhook.gs).
- **2-Minute Google Doc Setup**: Open your Google Doc → **Extensions → Apps Script** → paste `docs/google-apps-script/chronicle-webhook.gs` → set Script Property `CHRONICLE_WEBHOOK_SECRET` → **Deploy as Web App** (`Anyone`) → set `GEMINI_API_KEY`, `GOOGLE_DOC_WEBHOOK_URL`, and `GOOGLE_DOC_WEBHOOK_SECRET` in Railway Variables.

### 11. Tower Settlement Building, NPC Recruitment & Workshops (`Version 0.9`)
- **0-Building Start & Beat-Gated Construction (`Town` Tab)**: Parties start with **0 buildings** at `Camp Zero — First Clearing`. Adventurers co-fund workshops with Gold & Mana Stones, then complete **1 / 2 / 3 Story or Combat Beats** (`Lv 1 = 1 Beat`, `Lv 2 = 2 Beats`, `Lv 3 = 3 Beats`) for construction to finish automatically.
- **In-Beat NPC Recruitment & Crafting**: Flag beat NPCs as **Recruitable** (`Blacksmith`, `Alchemist`, `Enchanter`, `Innkeeper`, `Oracle`); Adventurers invite them during beats via `NpcDialogueModal`, then craft Lv 1–3 weapons/armor using monster material drops at the **Blacksmith Forge**, brew potions at the **Alchemist Lab**, enchant gear at the **Arcane Study**, or rest at the **Sanctuary Inn**.
- **Multi-Party Visiting & Locked Deity Shrine**: Registered players from other hosted parties can visit settlements with **Visitors Allowed**, while the **Shrine of the Spire** stays locked (`shrineUnlocked: false`) until the DM unlocks it in **DM Sanctum → Towns**.

### 12. Biome Cities, Walkable 2D Districts, Politics & Royal Commissions (`Version 1.0`)
- **Multi-City Floors & 2D Walkable Districts (`SettlementMapCanvas`)**: Supports multiple Biome Cities per floor with painted 2D districts (**Royal Court**, **Artisan Quarter**, **Market Plaza**, **Guild Ward**), responsive mobile camera scaling, locked district guards, and dynamic city economy pricing.
- **Royalty, Noble Factions, Petitions & Cross-City Ripples**: Create cities from natural-language prompts (`cityCrafter.ts`), manage Noble Factions & Royal Commissions linked to Story Beats, craft biome-specific recipes, and propagate reputation/political ripples across cities.

### 13. Painted Tactical Terrain, Elemental Combos & Beat-Scoped Combat (`Version 1.0`)
- **Painted Arena Backdrops & Sprites**: High-res painted biome arenas (`Forest`, `Volcanic`, `Frost`, `Desert`, `Dungeon`, `Shinsu`) with transparent painted props (`Tree`, `Boulder`, `Bridge`, `Brush`, `Cliff`) and smooth medallion walk motion (`walkMotion.ts`).
- **Tactical Terrain Rules & Elemental Combos (`terrainEffects.ts`)**: `Bridge`, `Cliff`, and `Brush` elevation/cover mechanics plus live elemental terrain combos (e.g., Fire + Brush ignition, Water + Lightning conductivity).
- **Beat-Scoped Combat Turns & DM Combat HUD (`DmCombatHud`, `beatCombatSync.ts`)**: Per-beat initiative snapshots, 1-tap AI Auto-Turn toggle, single-monster auto-act, and multi-group Beat Composer (`beatCrafter.ts`) with automatic roster synthesis.

### 14. Mobile-First DM Forges & 6 Special Dungeon Chests (`Version 1.0`)
- **Unified Mobile Forge Pattern**: Redesigned **Monsters**, **NPCs**, **Treasures**, and **Chests** tabs into mobile-first 3-tab shells with pill-badge stat cards, 1-tap prompt/random manifestation (`monsterCrafter.ts`, `npcCrafter.ts`, `treasureCrafter.ts`), and instant Beat/City quick-deploy.
- **6 Special Dungeon Chest Types (`ChestChallengeModal` & `DmChestsTab`)**:
  - **🔒 Locked Chest:** Stat check (`AGI`/`STR`/`INT`/`PER`/`LUCK`) within 3 tries — 3rd failed attempt triggers a trap (HP damage + Poison) and jams shut until DM re-seals.
  - **🩸 Bloody Chest:** Sacrifice HP (clamped `>= 1 HP`) or MP for **+1 Tier upgraded loot**.
  - **👾 Mimic Chest:** Disguised as a Standard chest to Adventurers (`filterState.ts`); transforms into a live floor-scaled **Tower Mimic** monster token when opened.
  - **🎲 Fate / Gamble Chest:** `LUCK` roll — win for **+1 Tier & 1.5× Gold**, lose for half Gold and no items.
  - **☠️ Trapped Chest:** Disarm (`PER`/`AGI`) for **+25% Gold**, or pry open and take trap damage + debuff (`poison` / `burn` / `slow`).
  - **🤝 Twin-Seal Co-op Chest:** Requires 2+ Adventurers to channel; shares loot across all signers.
- **Dramatic Chest Reveal & Audio (`ChestRevealModal`, `chestAudio.ts`)**: Tier-scaled suspense shake, particle bursts, and Web Audio chime/fanfare synthesis.

### 15. Tower Laws, Constellation Sponsor System, Recap Studio & Session Gateway (`Version 1.0`)
- **Rules & Deities — Constellation Sponsor System (`DmRulesTab`)**:
  - **1-Tap Ruleset Presets** (*Tower System*, *Classic 5e*, *Gritty Hardcore*) and **6 Live Server-Enforced Tower Laws** (`Blood Moon`, `Mana Surge`, `Mana Drought`, `Glass Cannon`, `Iron Bastion`, `Blessed Spire`) displayed as glowing pills on both DM and Adventurer HUDs.
  - **Automatic Favor Tiers** (*Acolyte 1.0×* → *Devotee 1.25×* → *Champion 1.5×* → *Avatar 2.0×*) scaling Miracle power, **Constellation Whispers & Gifts** (`+Favor` / `+Gold`), **Active Divine Edicts**, **Divine Wrath** curses, **Deity Forge + Auto-Generator**, and a Floor 1 Patron Deity unlock toggle.
- **Invites & Log — Live DM Command & Recap Studio (`DmSessionTab`, `DmChroniclePanel`)**:
  - 3-tab mobile hub (`Chronicle`, `Invites`, `Broadcast & Log`) with tagged Table-Talk notes, **1-Tap Session MVP Awards** (`+XP / +Gold / +Favor` synced into Narrator Director's Notes), **Copy Invite Link**, inline **Character Reassignment**, **1-Tap Broadcast Presets**, and a **Unified Searchable Log** (`Activity`, `Chronicle`, `Dice Rolls`).
- **Session Gateway Control Deck (`DmSessionModal`)**: Glowing Live/Paused readiness card, **Copy Join Link**, **1-Tap Pause Banner Presets**, sleek session-increment toggle switch, and **Save Title & Banner** without disrupting live/paused state.

### 16. Settlement Build Beat, Exploration Hub, Job Awakening & Camp Merchant (`Version 1.1`)
- **Planned Sessions & Multi-Beat Session Generator (`DmSessionsTab`, `sessionPlanActions.ts`)**: Paste raw DM session notes to manifest ordered multi-beat sessions (`combat`, `scene`, `exploration`, `settlement_build`, `exploration_hub`) with deterministic fallbacks and 1-click live presentation.
- **Settlement Build Beat (`settlement_build`, `SettlementBuildView`)**:
  - Collaborative camp-founding mini-game with party voting on **Core Structures** (**Circular Wall**, **Resting Station**, **Religion Spot / Deity of Choice**) and per-turn **Gather Materials**, **Build**, or **Defend** choices.
  - Floor 1 mob ambushes can be resolved via **Quick Clash** or escalated into a **Full Tactical Skirmish** beat that auto-navigates both DM and Adventurers, awards participation XP & materials on return, and syncs all completed structures + chosen Deity directly into the unified **Floor 1 Settlement** (with camp-tier Inn rest, Shrine offerings, and Wall defense active immediately).
- **Exploration Hub & Linked Beat Round-Trips (`exploration_hub`, `ExplorationHubView`, `explorationHubCrafter.ts`)**:
  - Parses numbered exploration notes (`1st exploration:` … `4th exploration:` + `UNLOCKED` lines) into an interactive multi-zone hub where Adventurers vote on areas in any order.
  - Launching a zone auto-navigates both DM and Adventurers into a linked Combat or Scene child beat (`returnToBeatId` + `hubZoneId`), automatically marks the zone cleared with **idempotent** unlocks, returns the party cleanly to the Hub, and unlocks the **Next Chapter Gate** once all zones are cleared.
- **Campaign Job Registry & Awakening (`shared/jobs.ts`, `JobPickerModal`)**:
  - Clearing zones unlocks Jobs party-wide (e.g., *Warrior*, *Healer*), accessible from both the Hub banner and the Player header (`⚔️ Class (N)`).
  - Switching Jobs cleanly reverts previous stat bonuses, starter skills, and starter spells with zero stacking, and job-granted starter spells (`job-*`) do not consume Arcane Grimoire starter slot caps.
- **Camp Merchant & Unified Floor 1 Settlement Sync (`MerchantShopPanel`)**:
  - Rescuing the Caravan recruits the **Merchant NPC** and unlocks the **Camp Shop** (`buy_from_merchant` / `sell_to_merchant` with normalized consumable stacking and exact sell-payout buttons); clearing the Abandoned Mine recruits the **Blacksmith** and activates **Anvil / Forge Lv 1** in the exact same Floor 1 Settlement.

### 17. Region Arcs, Beat Completion Unlocks, Builder Pacts & Founding Spawn City (`Version 1.2`)
- **Region City Auto-Linking & Boss Seeding (`beatUnlocks.ts`, `cityCrafter.ts`, `beatCrafter.ts`)**: Pasting story notes referencing a new region (e.g., *Radiakins — Region of Animals* ruled by *King Whiskers*) automatically creates or links a Biome City with case-insensitive ruler extraction, seeds named bosses (e.g., *Pig King Boardarius*), and adds a **🏰 Visit [City]** shortcut right on the beat HUD.
- **Idempotent Beat Completion Unlocks**: Completing a combat boss, prompt conclusion, exploration, or settlement build beat automatically grants structured `completionUnlocks` — party-wide **Jobs** (such as **Mage**, channeling the 6 Tower elements via *Spirits of Nature* lore), **Settlement Builder Pacts**, **Recruitable NPCs**, and **City Quest completions**. Unlocked rewards appear in `StoryBeatFinishedModal` with 1-tap **Open Job Picker** and **Visit Settlement** buttons, and are DM-editable in `BeatEditDrawer` and `DmStoryTab`.
- **Allied Builder Pacts & Stacked Construction Discounts (`shared/settlements.ts`)**: Allied factions (such as *King Whiskers' Beaver Builders*) delegate workers to the party's Floor 1 Home Settlement (`-30%` Gold, `-1` Beat, recruited Builder NPC), with multiple stacked pacts capped at `50%` Gold discount, `2` Beats reduction, and a `>= 1` Beat minimum.
- **Founding City Progression & Spawn City Seeding (`PlayerSettlementTab`, `DmSettlementTab`)**: Settlements progress through **`Camp` → `Outpost` → `Village` → `Founding City`** while recording party `founderNames`. DMs can promote a settlement to the active **Spawn City** (`isSpawnCity`, exclusive to one settlement) so newly created Adventurers automatically spawn there with founding origin notes.

### 18. Chapter 1 Playtest Polish & Table-Ready Hardening (`Version 1.2.1`)
- **Combat & Spellcasting Integrity**: Ally-targeted healing spells (e.g., *Mend Light*) work cleanly in combat; beat completion XP is strictly idempotent (`xpAwarded`) with accurate `StoryBeatFinishedModal` totals; lingering combat buffs/debuffs auto-clear on victory, retreat, or hub return; client-side tile movement guards prevent blocked/out-of-range `400` requests; and `Recent Combat Feed` is scoped by `beatId`.
- **Sub-Chapter 3 & Boss Flow**: Full-chapter notes reliably parse Sub-Chapter 3 into separate Region Arrival and Boss Combat beats; presenting combat beats auto-spawns attached monsters (without resurrecting defeated bosses); *Spirits of Nature* boss encounters apply an idempotent in-combat `+2 Empower` & `10 Temp HP` blessing with a live HUD banner; and Exploration Hub `Continue to Next Chapter` hands off directly to the next planned beat.
- **DM & Player UX Polish**: Per-item Session Generator draft maps (`Review Draft`), in-beat `✓ Resolve Beat` on narration scenes, non-blocking DM reaction override banner (`#dm-pending-reaction-banner`), water-avoiding AI Auto-Act, player-initiated Lv 1 expansion plots (`Alchemist Lab`, `Arcane Study`), free Shrine `Pray` blessing alongside Mana Stone offerings, double-tap group poll submission, accurate Spells tab empty slot labels, clear DM Hub vote-tie badges, and automatic Round 1 ambush alert expiry in Round 2.

### 19. Campaign Main Quests, Settlement Cutscenes & Rebalanced Progression (`Version 1.3`)
- **Campaign Main Quest Arc System (`questActions.ts`, `QuestJournalModal`, `DmQuestPanel`)**: Supports multi-floor Campaign Main Quests (`1F → 100F`) with antagonist faction tags (such as **The Corruption**), inline editable objective checklists, floor-stamped investigation clues, milestone XP/Gold/Favor payouts, automatic active-quest advancement when a pinned quest completes, a slim pinned Active Quest bar (`#p-active-quest-bar`) below the Player hero card, and full DM CRUD controls.
- **Rebalanced Beat Progression & Monster Victory Totals**: Flat XP/Gold/Favor payouts from Beat/Prompt Conclusions are removed (`xpReward: 0` defaults) while preserving monster-kill XP & loot (including DM-resolved `hp = 0` defeats accurately totaled in `StoryBeatFinishedModal`), chest drops, Exploration Zone/Road payouts, City Quests, and Settlement Build skirmish/worker XP.
- **Settlement Creation Main Quest #1 & 2-Stage City Naming Poll**: Presenting a `settlement_build` beat auto-creates Main Quest #1 (*Establish Your First Settlement*) and empowers Adventurers with a 2-stage **Nominate -> Vote** poll (with explicit `Vote as {Adventurer}` DM proxy controls) that renames the Floor 1 settlement and awards Main Quest #1 on completion.
- **Deferred Radiakins Royal Turn-In & Party Transport**: Defeating **Pig King Boardarius** queues deferred rewards (*Mage* Job awakening + *King Whiskers' Beaver Builder Pact*, automatically parsed from natural session-note phrasing) on **King Whiskers** in **Radiakins** (`pendingTurnIns`), complete with ambient pulsing gold `★` royal map beacons, live royal modal updates upon **Receive Royal Blessing**, and unified 1-tap `Return to [City]` / `Transport Party to [City]` CTAs.
- **Settlement Cutscene Engine & Bloodied Mercenary (`shared/settlementCutscenes.ts`, `SettlementMapCanvas`)**: DMs can **Stage Hidden** (`🎭 Stage Hidden`, spoiler-masked from Adventurers via `filterStateForClient` until revealed) or **Present Cutscene to Party** for gate-to-campfire cutscenes featuring asymmetric limping motion (`evaluateLimpStepMotion`), progressive crimson blood-drip trails, ambient pulsing wounded auras & crimson `!` visitor beacons (`prefers-reduced-motion` aware), Session Generator hook extraction (`AFTER SETTLEMENT CREATION` / `THE DARK JOURNEY` / `BLOODIED MERCENARY`), and interactive dialogue with party consensus voting to unlock Main Quest #2 (*The Dark Journey*).
- **Modern RPG UI/UX Polish (`Icons.tsx`, `base.css`)**: Added `Rajdhani` (`--font-display`) headings and `tabular-nums` stat/gold/vote readouts, unified `:root` color tokens across modals and canvas overlays, upgraded `JobPickerModal` and `QuestJournalModal` to mobile bottom sheets with pinned headers, replaced UI emojis in headers/pills/buttons with uniform `currentColor` stroke SVGs, added tactile press & callout-pulse micro-interactions (`prefers-reduced-motion` aware), styled dark scrollbars + `--cyan`/`--gold` input focus glows, and fixed bottom-nav scroll clearance and `375px` mobile hero header spacing.

### 20. Pets, Treats, Evolution, In-Combat Taming & Summoned Familiars (`Version 1.4`)
- **Permanent Bonded Pets (`shared/companions.ts`, `companionActions.ts`, `PlayerPetsSubTab`)**: Adventurers can bond with permanent **Pets** via DM grants, single-recipient Story Beat unlocks (`recipientCharacterId`), Merchant Pet Eggs, or In-Combat Taming. Pets auto-deploy onto combat arenas on open tiles, roll their own Initiative turns, auto-grow with `100%` shared combat/quest/`grant_xp` XP (clamped at `owner.level`), faint at `0 HP` (recovering via Short/Long Rest or out-of-combat healing potions with no permadeath), and **auto-retreat** if their owner drops to `0 HP`.
- **Treats, Intimacy & 3-Stage Evolution**: Stackable **Treats** (`Common` *Tower Jerky* through `Legendary` *Celestial Nectar Drop*, stocked at Settlement Merchants and grantable by the DM) raise Pet **Intimacy (`1–10`)** and heal awake Pets out of combat. Meeting **Pet Lv 10 + Intimacy 3** unlocks **Stage 1 (*Awakened*, `1.25×` stats + 2nd spell)** and **Pet Lv 35 + Intimacy 6** unlocks **Stage 2 (*Sovereign*, `1.55×` stats + signature 3rd spell)**.
- **In-Combat Taming (`PlayerCombatHud` Items Drawer)**: On their turn, Adventurers can throw a Treat at any weakened tamable monster (`≤30% HP`, within `3` spaces; Bosses default `tamable: false`) to roll `1d20 + max(PER, LUCK) mod + treatTameBonus` vs `DC 10 + floor/2`, converting the monster into a permanent `PlayerPet` with an auto-generated 3-stage evolution chain.
- **Spell- & Monster-Summoned Familiars**: 6 elemental **Summon Spells** in the Tower Grimoire and **Monster Summon Skills** conjure temporary **Familiars** (`Ember Sprite`, `Stone Golem`, `Gale Hawk`, `Frost Owl`, `Radiant Wisp`, `Shadow Hound`, `Bone Imp`, `Corrupted Shade`, `Venom Spiderling`, `Iron Sentinel`, plus DM custom templates) onto open arena tiles for `3–5` rounds with their own Initiative turns, ethereal canvas rings + `Nr` round pips, and automatic despawn on expiry, `0 HP`, summoner defeat, or beat end (Enemy Familiars award `0` XP/Gold/Chests and are HP-masked from players until observed).
- **Level-Scaled Caps, Direct AC/DR & Seamless HUD Control**: Hybrid board caps allow `1` active Pet + `1` active Familiar below Level/Floor `10` and `2` Pets + `2` Familiars at Level/Floor `10+`. Attacks *against* Pets/Familiars and attacks *by* Enemy Familiars resolve **directly against AC/DR** (zero reaction modal spam). `PlayerCombatHud` automatically switches to the active Pet or Ally Familiar on its turn without adding a 6th dock button, while **DM Sanctum → Companions** and the **AI Familiars** toggle in `DmCombatHud` let DMs forge, grant, or automate Familiar turns (including AI spell casting from `fam.spells`).
- **Live-Table Hardening & Production Bundle Splitting**: Enforces `MonsterSkill.rangeSpaces` across floor scaling and combat targeting; adds Pet/Familiar hover tooltips (`TokenTooltip`), Enemy Familiar turn badges, and Grimoire `SUMMON` badges; hardens live-table SSE with `X-Accel-Buffering: no`, `trustProxy: true`, NAT-safe `1200/min` rate limits, and mobile `visibilitychange`/`online` auto-resync; and lazy-loads `DmView`, `PlayerView`, `BeatDetailView`, and `OnboardingView` (trimming main JS from `1,480 kB` to `411 kB` so Player mobile devices never download the DM Sanctum bundle).

### 21. 5-Tier Job Advancement, Archer Class, Skill Mastery, Job Passives & DM Job Forge (`Version 1.5`)
- **4 Starter Jobs + 5-Tier Branching & Hybrid Graph (`shared/jobs.ts`, `jobEngine.ts`)**: Adds **Archer** as a first-class Starter Job alongside **Warrior**, **Healer**, and **Mage** (with legacy `ranger` resolving cleanly to `archer`). Each Starter climbs 5 tiers (`Starter Cap Lv 10 → Advanced Lv 20 → Expert Lv 30 → Master Lv 40 → Sovereign Lv 50`) across **8 pure branches** and **6 built-in Hybrid paths** (*Spellblade*, *War Cleric*, *Blade Dancer*, *Arcane Archer*, *Field Warden*, *Mystic Sage*).
- **Combat-Only Use-Based Skill Mastery & Job XP (`damageAndReactions.ts`, `itemActions.ts`, `combatVictory.ts`)**: Job skills and spells start at **Rank 1 (`0.80×` power)** and climb to **Rank 10 (`1.50×` power)** strictly through active combat uses (out-of-combat casts award `0` Mastery and `0` Job XP). Combat Skills enforce `mpCost` and `rangeSpaces` (respecting ranged `PER` vs melee `STR` classification), while monster defeats (`+20%` XP) and beat clears (`+25` Job XP) accelerate progression.
- **Per-Job-Level Stat Growth & Mechanical Job Passives (`shared/jobs.ts`, `PlayerJobSubTab`)**: Every Job Level applies deterministic `perLevelStatGrowth` (including `VIT → +2 Max HP` and `INT → +1 Max MP`), and each tier unlocks **2 Job Passive Skills** (mid-tier at `50%` cap and capstone at `100%` cap) tagged `source: 'job'` inside `ch.passives` so `computePassiveModifiers` applies them automatically in combat.
- **Triple Breakthrough Gate, Keep-on-Reset & DM Job Change (`jobActions.ts`, `JobPickerModal`)**: Advancing out of Tier `N` requires reaching the Job Level cap (`10/20/30/40`), mastering a **current-tier** Job ability (`Rank 3/5/7/9`), and paying Tribute (`Gold + Mana Stones`) or spending a DM-granted **Advancement Seal**. Resetting to `Lv 1` of Tier `N+1` preserves all prior stats, abilities, Job Passives, and Mastery Ranks. Players stay committed to their active Job line unless the DM sends a **Job Change Offer** (`offer_job_change`), which cleanly swaps active bonuses/passives while preserving saved line history.
- **DM Job Forge & AI Dream-Job Crafter (`DmJobsTab`, `jobCrafter.ts`)**: Housed inside **DM Sanctum → Party → Job Forge**, letting DMs unlock Starters in 1 click, grant Seals/Job XP, offer Job Changes, force-advance players, or craft custom Starters, Hybrids, and exclusive player dream classes (`exclusiveToCharacterId`) via Gemini AI (with crash-safe timeouts) or an instant deterministic **Fast Local Draft** that automatically generates active abilities and 2 mechanical Job Passive Skills.

---

## Tech Stack & Project Structure

- **Backend**: TypeScript + Fastify 5 (`@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/static`, `zod`) with SSE (`/api/events`) and `JsonStateRepository`.
- **Frontend**: React 18 + TypeScript + Vite 6 + HTML5 Canvas (`client/src/`).
- **Shared Domain Layer**: Single source of truth for types, safe recursive-descent math evaluation, gacha pools, starter kits, floor scaling rules, and deterministic terrain (`shared/`).

```text
dnd-vtt/
├── shared/                     # Consolidated domain logic shared by server & client
│   ├── types.ts                # Core interfaces (GameState, Character, Monster, StoryBeat, Session)
│   ├── formulas.ts             # evaluateFormula parser, grid/line math, getArenaCellPx
│   ├── rules.ts                # Floor scaling, spell clamping, locks, AC/DR & stat helpers
│   ├── passiveSkills.ts        # 200-skill 7-tier gacha catalog & bonus summarizer
│   ├── starterKits.ts          # Starter kits & custom wooden weapon loadouts
│   ├── terrain.ts              # Deterministic seeded arena terrain generator
│   ├── balance.ts              # Tower-Hard Ascent tuning, effect modifiers & round limits
│   ├── tokenIcons.ts           # Monster & NPC vector icon registry & archetype matching
│   ├── settlements.ts          # Building blueprints, 2D clearing/city plots & crafting recipes
│   ├── settlementCutscenes.ts  # Cutscene presets, blood-drip/trail metadata & notes quest extractor
│   ├── jobs.ts                 # 5-tier Job Graph (4 Starters + 8 pure + 6 hybrids), Mastery/XP math, Job Passives & merchant stock
│   ├── companions.ts           # Pet, Familiar & Treat catalogs, level caps, evolution, taming & BFS tile placement
│   └── index.ts
├── server/src/                 # Fastify backend
│   ├── index.ts / app.ts / config.ts
│   ├── auth/                   # scrypt passwords & HMAC-SHA256 HttpOnly cookie sessions
│   ├── routes/                 # /health, /api/auth/*, /api/state, /api/events, /api/action
│   ├── actions/                # Zod-validated handlers (session, combat, character, item, map, story, quest, companion)
│   ├── services/               # dice, art, deities, aiDm, narrator, beatUnlocks, crafters (beat/city/monster/npc/spell/treasure), terrainEffects
│   ├── realtime/               # Role- & character-filtered SSE broadcaster
│   └── store/                  # initialState, filterState/per-player masking, JsonStateRepository
├── client/                     # React + Vite frontend
│   ├── public/assets/          # Painted biome arenas, walkable city districts, portraits & terrain sprites
│   ├── index.html
│   ├── vite.config.ts / tsconfig.json
│   └── src/
│       ├── main.tsx / App.tsx
│       ├── context/            # VttContext (cookie bootstrap, SSE sync, toasts, modals)
│       ├── services/           # apiFetch & sendGameAction
│       ├── utils/              # npcInteraction, chestAudio
│       ├── canvas/             # Scaled canvas coordinates, walkMotion, arenaFx, Tower/Beat/Settlement renderers
│       ├── components/         # auth/, onboarding/, player/, dm/, arena/ (PlayerCombatHud, DmCombatHud), modals/, common/
│       └── styles/             # base.css, login.css, layout.css, game.css, modules/ (dm-mobile.css, combat-modals.css, ...)
├── tests/
│   ├── integration.test.ts     # 55 full-stack production suites (RBAC, combat, cities, quests, cutscenes, pets & familiars)
│   └── jobs.*.test.ts          # 16 unit, migration, JobEngine, RBAC, anti-cheese & review-fix tests for v1.5 Jobs
├── package.json / tsconfig.base.json / tsconfig.server.json
├── Dockerfile                  # Multi-stage Node 20 Alpine production build
├── render.yaml                 # Render Web Service blueprint
└── docs/images/                # README screenshots
```

---

## Balance: "Tower-Hard Ascent" Curve

Adventurers start fragile and every early fight is tense, then power compounds as they climb. All tuning numbers live in [`shared/balance.ts`](shared/balance.ts) (single source of truth for server enforcement and client previews). These defaults apply to **new campaigns** (use **Reset** in the DM Sanctum to start fresh); existing saves keep their stored formulas.

| Lever | Early game (Lv 1) | Growth |
| :--- | :--- | :--- |
| **Starting stats** | `24 HP`, `15 MP`, `3 Spaces` Move, all attributes `10`, `6` free stat points, `60 Gold`, `1 Mana Stone`, 2 Healing Vials (`+8 HP`) | Each point in `VIT` = `+2 Max HP`, `INT` = `+1 Max MP`; Move scales with `AGI` (`+1` / 4 AGI > 10) & Floor (`+1` at 5F, `+2` at 15F...) |
| **Stat modifier** | `floor((SCORE - 10) / 3) + floor(SCORE / 30)` (flat early: `16 -> +2`) | Bigger swings late (`20 -> +3`, `100 -> +33`) |
| **Damage** | `max(1, RAW_DMG * CRIT_MULT + STAT_MOD + floor(LEVEL / 3) - TARGET_DR)` | `+1` damage every 3 character levels |
| **Level-up** | XP to next level = `100 + (level - 1) * 60` | `+2` stat points (`+3` on every 3rd level), `+5 Max HP` (+VIT mod), `+2 Max MP` (+half INT mod), `+1` Passive Ticket |
| **Monsters** | Bestiary presets are Floor 1 baselines | Floor scaling in the DM spawn form: `+22%` HP per floor, `+1 AC / 2 floors`, `+1 DR / 3 floors`, attack `+0.8/floor`, damage `+1.5/floor` |
| **Rewards** | Defeated monsters drop XP by default (`10 + 5 * floor`) | Passive gacha odds shift `0.9%` per floor from `Normal` into higher tiers (up to 20 floors); decline payouts scale by floor |
| **Combat & Accuracy** | Weapon attacks roll `d20 + STAT_MOD + WEAPON_BONUS + floor(LEVEL / 4)` vs Monster AC | Natural `1` auto-misses, crit threshold auto-hits, `+1` accuracy every 4 levels |
| **Resources & Rest** | Spell MP cost = `ceil(avg damage / 2)` (no resting during combat) | DM can place or trigger post-combat **Rest Spots** (`+50%` Max HP & MP once monsters are cleared) |

The party's "current floor" for gacha odds, decline payouts and spell crafting limits is the highest floor among live (presented, unresolved) story beats. A lone Level 1 hero cannot comfortably beat a 1F Goblin Gatekeeper, but a coordinated party using terrain, reactions and consumables can; by around Level 3-4 characters begin to out-scale same-floor monsters.

---

## Getting Started

### Prerequisites
- Node.js `>= 18.0.0` (verified on Node `v20.16.0`)

### Install, Build & Run Production Server
```bash
npm install
npm run build
npm start
```
Open `http://localhost:3456` (or `http://<your-local-IP>:3456` on other devices on the same network).

### Development Mode
Run the backend watcher and Vite dev server (`http://localhost:5173`, proxied to `:3456`) in two terminals:
```bash
npm run dev:server
npm run dev:client
```

### Typecheck & Automated Tests
```bash
npm run typecheck
npm test
```
(`npm test` runs `tsx tests/integration.test.ts` across all 55 suites: shared rules/determinism, `JsonStateRepository` atomic persistence & backup recovery, HttpOnly cookie RBAC & security headers, per-player Observe masking, tactical terrain & elemental combos, Biome Cities & politics, DM Forges, 6 Special Dungeon Chests, Tower Laws & Constellations, Session Chronicle MVP Studio, Combat Integrity, Session Generator, Settlement Build Beat, Exploration Hub / Job Awakening / Camp Merchant, Region Arc / Beat Completion Unlocks / Builder Pacts / Founding Spawn City, Chapter 1 Playtest P0/P1/P2 regressions, Main Quests / Naming Poll / Royal Turn-Ins / Settlement Cutscenes, and Pets / Treats / Evolution / In-Combat Taming / Summoned Familiars / AI Familiars.)

---

## Hosting (Render / Docker)
1. Push this repository to GitHub (`main`).
2. On **Render**, create a **Blueprint** (`render.yaml`, runs `npm ci && npm run build` and `npm start`) or deploy with the multi-stage [Dockerfile](Dockerfile).
3. Configure environment variables:
   - `NODE_ENV=production`
   - `DM_PASSCODE` (your Dungeon Master passcode)
   - `SESSION_SECRET` (auto-generated in `render.yaml` or any random 32+ char secret)
   - `GEMINI_API_KEY` (optional — enables AI Imagen portrait generation)
