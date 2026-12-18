# NYC Career startup contract

NYC's city-selection message initializes the worker clock at 07:00. The worker only accepts Career mode in pristine state (clock zero), so the former UI order—city then Career—silently left NYC Career in Sandbox pricing and cash. The fix sends Career before selecting the city, without weakening the worker guard or changing prices, challenge behavior, UI labels, or storage. There is no new tutorial feature.

## Repro and controls

Node executes the real app's initial worker messages (and the existing separate challenge setup messages) against the real worker. Seed 627, packaged NYC L with 124,492 job links and alternatives. These are simulation outcomes, not observed transit usage. All starter layout finance runs below use a supplied test layout with no construction charge, to isolate operating costs.

| Fixture | Before | After |
| --- | --- | --- |
| Fresh NYC Career, 07:00 | $5B worker bank, 120¢ fare, no Career clock | $3B worker bank, $3 fare, Career clock at 07:00 |
| Fresh NYC Career, same seeded L to 08:00 | 403 arrivals; $483.60 fares, $967.20 Sandbox service payments and a $25M grant; $5,025,000,457.32 bank | 338 arrivals; $370,110.00 fares, $137,367.00 costs, no service payments or grants; $3,000,232,743.00 bank |
| Legacy NYC Career debt, same seeded L from 07:13:12 to 08:00 | Starts at stored −$2,674,120.75; wrong Sandbox mode grants $25M and reaches +$22,326,054.37 | Starts at same stored debt and clock; 220 arrivals, $240,900.00 fares, $107,146.26 costs, no grant; −$2,540,367.01 bank |
| Native NYC Career save at 07:13:12 | No native accrual was previously created by this launch path | Restores exact stored −$2,669,822.75 and pending accrual; first tick preserves cash; at 07:15 posts full $34,218.75 three-train quarter plus other upkeep, bank −$2,704,082.50 |

Already persisted numeric balances are preserved, including a positive legacy balance previously influenced by Sandbox grants. No retroactive grant deduction or attempt to reconstruct historical pricing. A legacy record with no Career clock starts the Career clock at the saved time. A native saved clock is restored exactly, including unposted costs.

NYC Sandbox retains its original $5B/120¢ rules and same-seed 403 arrivals. Bangkok controls load the 6,177-footprint packaged data: Career remains $3B/07:00, Sandbox $5B/midnight. Rush takes precedence over a conflicting Career URL option and reaches its fixed 500 trips at 07:35. Historical Airport Rail Link releases all 5,647 observations by 08:00 without Career. No real player data, preview state, deployment or managed-browser session is used by this regression.
