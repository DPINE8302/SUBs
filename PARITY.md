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
