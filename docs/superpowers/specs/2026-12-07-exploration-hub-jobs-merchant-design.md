# Part 2 Design: Open-Order Exploration Hub, Job Awakening & Settlement Merchant Shop

**Date:** 2026-12-07
**Status:** Approved for Implementation

## Goal
Support Chapter 1 Part 2 ("Explore the surrounding area"):
1. Open-order Exploration Hub (`exploration_hub` beat) where Adventurers see all surrounding zones, vote on where to go next, launch into linked tactical/scene beats, and auto-return with checkmarks and unlocks until all zones are cleared to unlock the next chapter.
2. Campaign Job Registry (`unlockedJobs`) + Job Awakening (`awaken_job`) with clean stat bonus swapping and starter skills/spells.
3. Full Settlement sync for unlocked NPCs (`merchant`, `blacksmith`) and stations (`forge` / Anvil Lv 1), plus a Camp Merchant Shop (`buy_from_merchant` / `sell_to_merchant`).

## Architecture
- `shared/jobs.ts`: Starter `JobDefinition` catalog (`warrior`, `healer`, `ranger`, `mage`, `rogue`, `paladin` + custom fallback) and `DEFAULT_MERCHANT_STOCK`.
- `shared/types.ts`: `ExplorationHubState`, `ExplorationHubZone`, `HubUnlockReward`, `JobDefinition`, `MerchantShopItem`, `'exploration_hub'` beat type, `'merchant'` NPC role, `Character.awakenedJobId` & `appliedJobBonuses`, `GameState.unlockedJobs` & `FilteredGameState.unlockedJobs`.
- `server/src/services/explorationHubCrafter.ts`: Auto-parses numbered exploration notes + `UNLOCKED` lines into `ExplorationHubState`.
- `server/src/actions/explorationHubActions.ts`: `exploration_hub_action` (`vote_zone`, `launch_zone`, `dm_set_zone_status`, `return_to_hub`, `complete_hub`), `awaken_job`, and `syncLinkedExplorationHubOnBeatEnd`.
- `server/src/actions/settlementActions.ts`: `buy_from_merchant` and `sell_to_merchant`.
- `client/src/components/arena/ExplorationHubView.tsx`, `JobPickerModal.tsx`, and Merchant Shop UI in `PlayerSettlementTab.tsx` / `DmSettlementTab.tsx`.
