# Subway simulation benchmark

Bangkok Transit is independently implemented and uses its own visuals, scenarios and assets. The benchmark is the documented player-facing mechanics of [Subway Builder](https://www.subwaybuilder.com/) and its [commute model](https://www.subwaybuilder.com/simulation). Do not claim 1:1 parity from a similar UI or a feature name.

| Area | Present in Bangkok Transit | Missing for comparable behavior |
| --- | --- | --- |
| Construction | Track blueprints and costing; cut-and-cover, bored tunnel or viaduct | Terrain/building constraints, signaling, junction geometry, platform/yard layouts, construction time |
| Train operations | Route dispatch, fleet leasing, terminal retirement, capacity and dwell | Train headways that follow an actual timetable, yards, blocks, line interlining, meaningful congestion / delay propagation |
| Journeys | One expected-time model for planner and riders, actual changes at common platforms, fares credited at arrival | Timetable window search, genuinely different express/local stopping patterns, walking transfers between stations |
| Travel demand | Repeatable synthetic demand, time-of-day peaks | Bangkok origin/destination datasets with clear licensing, mode choice against walking/driving, traveler groups and fares |
| Analysis | On-screen queues, arrivals, trip time, fare and transfers | Station/line history, station catchments, operating budget breakdown, before-and-after scenario comparison |
| Product | One live site and repo, mobile touch, local saves, offline-capable map rendering | Original game's complete feature breadth and verified behavior across comparable scenarios |

Next engineering milestone: introduce editable per-line departure intervals and measured departure/wait telemetry with tests. Keep the existing same-browser save readable and the two-line demo working.
