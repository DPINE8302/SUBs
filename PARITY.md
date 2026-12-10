# Subway simulation benchmark

Bangkok Transit is independently implemented and uses its own visuals, scenarios and assets. The benchmark is the documented player-facing mechanics of [Subway Builder](https://www.subwaybuilder.com/) and its [commute model](https://www.subwaybuilder.com/simulation). Do not claim 1:1 parity from a similar UI or a feature name.

| Area | Present in Bangkok Transit | Missing for comparable behavior |
| --- | --- | --- |
| Construction | Track blueprints and costing; cut-and-cover, bored tunnel or viaduct | Terrain/building constraints, signaling, junction geometry, platform/yard layouts, construction time |
| Train operations | Route dispatch, fleet leasing, terminal retirement, capacity, dwell and timed terminal releases with missed-slot tracking | Time-of-day schedules, full station-level timetables, yards, blocks, line interlining and congestion / delay propagation |
| Journeys | One expected-time model for planner and riders, actual changes at common platforms, local and nonstop express services on the same track, fares credited at arrival | Timetable window search, selectable intermediate express stops, walking transfers between stations |
| Travel demand | Repeatable synthetic demand, time-of-day peaks, and walk/drive/rail choice in Sandbox and a repeatable Thon Buri–Sathon mission | Bangkok origin/destination datasets with clear licensing, more diverse traveler groups, actual road routing and varying fares |
| Analysis | On-screen queues, arrivals, trip time, fare, transfers, measured headway and measured platform wait | Station/line history, station catchments, operating budget breakdown and freeform before/after scenario comparison (Rush Hour supports same-demand comparisons) |
| Product | One live site and repo, map-first touch controls and contextual inspectors, local saves, offline-capable map rendering, a budgeted win/lose rush-hour mission | Original game's complete feature breadth and verified behavior across comparable scenarios |

Next engineering milestone: add a playable budget/operations constraint such as construction lead time, track capacity or peak-only service, then test it with the same-demand comparison. Keep old saves readable and the two-line demo working. Terminal controls are a regular-slot model; the planner still estimates waits instead of choosing individual future departures.

## Visual acceptance: paper dispatch

The 390×844 and 320×640 touch walkthrough checks the real map surface with the inspector closed and with Sam Yan selected. The station sheet is 119px tall; the unobscured map above it is about 79% and 72% respectively. Verify both line badges are tappable, map settings remain reachable, saved state still reloads, and the railroad overlay is not flattened into the basemap. The rendered demo legitimately has two local services, unlike the concept's example local-and-express pairing. Central Bangkok detail is bundled for reliable first load; use Street map for broader coverage. Full-corridor camera composition and wider online style parity remain separate from gameplay parity.

## Journey access and earnings

Sandbox riders and the journey planner now compare up to four nearby served stops at each end (within 1.8 km), rather than rejecting the trip when the nearest stop is disconnected. The comparison includes both walks, expected wait and transfers. Sandbox riders walk to the platform before being counted as waiting. Rush Hour keeps the original fixed corridor and scoring for comparable repeats. Service control now shows ticket receipts, operating costs and operating net immediately; capital spending is separate. This does not yet make ticket revenue fund construction or implement an individual timetable.

Sandbox city contracts pay one-time capital grants for 30 completed rides ($25M), 25 transfers ($50M), and 500 completed rides ($100M). These are progress incentives, not fare revenue. Actual arrivals advance them; saved progress prevents double payment on reload. They do not apply to Rush Hour.

## Timed Sandbox journeys

For a route with a selected departure interval and enough nominal fleet, plus a train ready at the boarding terminal, the Sandbox planner and riders now use the game clock, station walk and transfer time to pick among planned terminal slots. A different time can favor a different service on the same trip. Intermediate stops and under-fleeted lines keep frequency estimates. The terminal forecast uses the same slot-crossing convention as dispatch; actual crowding, delays and unavailable trains can still change the outcome. Rush Hour keeps the previous tested behavioral baseline. This is not a full departure-window timetable or a simulation of every train's future location.

## Playback clock

Sandbox can pause or run at 1×, 2× or 4×. These rates are nominally about 2, 4 or 8 game minutes per wall-clock second, respectively. Playback changes the timer cadence, not the simulated 12-second district-demand, dispatch or train-physics step; a busy or background tab may run slower. Rush Hour stays at the original rate. No save schema changes: the current game time and budget persist, but new tabs start paused at 1×.

The local atlas also recognizes when the host/browser already inflated the gzip file, so browser-based preview no longer silently degrades to an abstract background on those servers.

Full progress reset is per browser: Build & saves → Reset all game progress. It clears Sandbox, Rush Hour and older Bangkok Transit saves without retaining a backup. Only brand-new checkpoints remain, to prevent autosave in older tabs from resurrecting erased progress. The reset link only opens the confirmation.

Sandbox demand now uses official 2025 BMA registered-Thai district population density for the central demand grid. District information is available through Layers → Demand. See [Bangkok data sources](BANGKOK-DATA.md) for the all-50-district join, provenance and demand model limits.

Journey Plan now uses attributed OSM walking topology for covered central-Bangkok station access and exit, not decorative tile positions. A real Chao Phraya bridge route and no connection between visually crossing graph edges are tested. Uncovered estimates are labeled and not painted as mapped walks. Bulk passenger walking and real-world rail route data remain separate work.

Sandbox fare policies offer $0.60/$1.20/$2.40 per complete journey (one ticket including transfers). New riders compare ticket price, service and alternatives; old riders keep their quoted fare. The fare comparison runs all choices against the same modeled sample and shows estimated gross per 100 attempted trips, distinct from actual farebox revenue and operating net. Standard pricing preserves the previous choice calibration. Rush Hour and construction grants keep their own rules.

The desktop Sandbox dispatch desk docks right at widths of 1100 px or greater and gives the map its own adjacent workspace. The chosen line's ticket share, measured running distance cost and crew spend update while the game runs. Transfer fares are apportioned once by ridden distance; shared station costs appear only in the network total. Actual session ledger values reconcile to the network, exclude construction, and reset on reload; the actual remaining budget remains saved.

Sandbox now samples density-weighted local catchment trips near the player's own served stations in addition to the regional cohort. Connections, fare, wait and operating cost still determine results; there is no free payout for a station or queue entry. This corrects a playability gap where custom networks away from the hard-coded regional anchors could run almost empty. Actual real commute origins/destinations are not available in this model.

Sandbox operating cashflow now shows a separate modeled public-service contract: game $2.40 per completed trip, regardless of fare policy. This is paid only after arrival and apportioned once by ridden distance among line accounts. Fare receipts remain distinct; Rush Hour is unaffected. A seeded custom corridor fixture shows that switching fare can make operating income exceed measured costs, and disconnected rails cannot earn service payments.

Central Sandbox now draws origins and destinations from actual tagged OSM properties, not random grid cells, with mapped pedestrian access used when scoring local rail choices. Buildings and named roads are a bounded reference; service outside coverage is not backed by the new model. Exact operator trip records and citywide road traffic are not in this release.

### Functional parity workstreams
- Routing: use the same timetable-aware planner for player queries and simulated riders; prove the first available departure, transfer wait and no-service cases. Full range-RAPTOR parity is not claimed.
- Economics: show fares, service support, operations and capital separately. Validate runs against the same simulated time window before changing the financial scale.
- Geography: distinguish mapped geometry, observed counts and generated travel behavior. Use footprint and water coverage in construction decisions; do not infer absence from missing mapping.
- Operations and desktop: reserve track space before releasing competing trains and measure what the operator actually sees in a running scenario, not just project file counts.

The full user-supplied acceptance checklist is tracked in [ACCEPTANCE.md](ACCEPTANCE.md); passing tests in this project does not establish parity with the reference game.

Additive Sandbox construction preserves trains, shared terminal reservations, onboard passengers and station queues when the existing service geometry is unchanged. New paths are available to newly planned trips. Removing or editing a served stop/pattern still rebuilds the affected simulation; this is not a full save-state migration.
