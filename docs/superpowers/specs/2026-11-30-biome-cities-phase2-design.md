# Biome Cities & Politics — Phase 2 Design Spec (Player 2D Walkable Districts & Royal Audiences)

## Overview
Brings DM-created Biome Cities to life for Adventurers in **Towns & Cities**:
- **2D Walkable Districts:** Each city district (`royal_court`, `artisan_quarter`, `market_plaza`, `guild_ward`, `residential`) renders on the city's biome backdrop with a custom architectural centerpiece (Royal Throne Dais & Crimson Carpet, Forge Courtyard, Market Canopies & Fountain, Guild Notice Board, or Citizen Garden), scoped workshops, resident NPCs, and Royalties.
- **District Travel & Lock Guards:** Adventurers switch districts via a horizontal district bar (`travel_district`), spawning at the district's South Gate; locked districts return `403`.
- **Royal Audiences & City Politics:** Tapping a Royalty token on the canvas (or card in `Court & People`) opens the Royal Audience Sheet showing disposition, house, dialogue, active Royal Decree, and standing/tax summary. The `Politics` tab exposes City Economy, Decrees, and Inter-City Relations (`Allied / Rival / At War`).
- **Economy-Adjusted Workshop Pricing:** `computeEffectiveGoldCost` scales crafting and enchanting gold costs using `computeCityPriceMultiplier(economy)` (Tax Rate + Active Decree + Standing Tier discount/surcharge), crediting tax revenue into `city.economy.treasuryGold`.

## Compatibility
Camp Zero (`kind !== 'city'`) retains its exact clearing backdrop, campfire/tree collision rules, 5-plot layout, and base crafting prices.
