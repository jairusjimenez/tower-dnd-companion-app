# Biome Cities & Politics — Phase 1 Design Spec (Approach A)

## 4-Phase Roadmap
1. **Phase 1 (This Spec) — Mobile DM Towns & Cities Redesign + Biome City Forge & Politics Data Model:**
   Mobile-first DM UI, unified backwards-compatible `Settlement` model supporting Party Camps + multiple Biome Cities per Tower Floor, Districts, Royalties, Economy/Decrees, and Inter-City Relations.
2. **Phase 2 — Player 2D Walkable Districts, Biome Maps & Royal Audiences:**
   Biome-themed 2D walkable district canvases, district travel bar, talking to Royalties & NPCs, and Workshop pricing modified by City Tax Rate, Royal Decrees, and City Standing.
3. **Phase 3 — City Quests, Royal Commissions & Cross-City Story Beat Links:**
   DM quest creation/generation tied to Royalties, NPCs, or District Quest Boards (including rival-city targets), Adventurer quest tracking/turn-in, and 1-tap `Launch Story Beat`.
4. **Phase 4 — Visual & Political Polish (Optional):**
   Custom painted district backdrops per biome, biome-unique workshop recipes, noble house factions, and dynamic decree/reputation events.

## Why Approach A (Unified `Settlement` Model + 1-Line City Manifest)
- **Chosen:** Extend `Settlement` with optional `kind: 'camp' | 'city'`, `floor`, `biome`, `cultureTag`, `summary`, `districts[]`, `royalties[]`, `economy`, `relations[]`, and `quests[]` (reserved for Phase 3), plus optional `districtId` on buildings, residents, and player positions.
- **Rejected:** Approach B (separate `Cities` tab & parallel `state.cities[]` subsystem) duplicates walking/crafting/navigation; Approach C (preset-only without 1-line prompt manifest) slows down creating custom story cities (e.g., Animal Kingdom vs Evil Pig Warlord on the same floor).

## Phase 1 Schema & Server Actions
- **Shared Types (`shared/types.ts` & `shared/settlements.ts`):**
  `CityDistrict`, `CityRoyalty`, `CityDecree`, `CityEconomy`, `CityRelation`, `CityQuest`, `CITY_DISTRICT_KIND_META`, `computeStandingTier`, `computeCityPriceMultiplier`, `ROYAL_DECREE_PRESETS`.
- **City Manifest (`server/src/services/cityCrafter.ts`):**
  Pure deterministic `manifestCityFromPrompt({ prompt, biome, floor, name })` generating 4 Districts, 3 Royalties, Starter Workshops, Starter NPCs, and Economy/Decree defaults.
- **Server Actions (`server/src/actions/settlementActions.ts`):**
  `dm_manifest_city` (read-only), `dm_create_city`, `dm_delete_settlement`, `dm_add_district`, `dm_update_district`, `dm_remove_district`, `dm_add_royalty`, `dm_update_royalty`, `dm_remove_royalty`, `dm_remove_resident`, `dm_update_city_economy`, `dm_upsert_city_relation`, `dm_remove_city_relation`.

## Mobile DM UI (`DmSettlementTab.tsx`)
- Compact header with Floor-grouped selector (`Floor NF Cities`, `Party Camps`), status pills, `Visitors Allowed`, `Deity Shrine`, `+ New City`, and `Delete`.
- 4 mobile-first sub-tabs: **`Overview`**, **`Districts & Shops`**, **`Court & Politics`**, and **`+ Create City`**.
