# Metro Atlas | 08:00 Bangkok review snapshot

**18 December 2026 · GitHub review branch, not a release**

## What works together

The scripted app-and-Worker playthrough began with an empty Sandbox in each city. It placed and paid for stations and track, set service and fares, planned a transfer, let passengers complete trips, then saved and reopened.

| Seed 627, by 07:45 in-game | Completed trips | Of those, trips with transfers | Ticket revenue |
| --- | ---: | ---: | ---: |
| Bangkok: Hua Lamphong–Wat Mangkon–Sam Yot | 3,220 | 695 | $3,864.00 |
| New York: Grand Central–Union Square, then Union Square–Bedford | 513 | 228 | $615.60 |

All dollar amounts are in-game. These are virtual game outcomes, not surveyed traffic. Save/reopen kept the network, balance, clock, fare and timetable. It started fresh trains and rider queues; old seats, positions and active passenger journeys are not stored. The NYC run used a modeled three-minute platform transfer, not an indoor routing survey.

## Review changes a player can feel

- [#114](https://github.com/DPINE8302/SUBs/pull/114): a Career stop and its debit commit together or not at all.
- [#115](https://github.com/DPINE8302/SUBs/pull/115): if the map cannot continue, stop the unseen simulation and offer layout export where supported. Export saves geometry, not money, time or riders.
- [#116](https://github.com/DPINE8302/SUBs/pull/116) and [#117](https://github.com/DPINE8302/SUBs/pull/117): turn on walking comparison in Bangkok; distinguish measured game access walk from modeled transfer time; show real nearby operating connections instead of calling an inactive stub an interchange.
- [#118](https://github.com/DPINE8302/SUBs/pull/118): changing to the earlier network now asks before losing even a Redo-only draft. An oversized layout is named rather than reported as a generic failed save. Enter on a native disclosure no longer purchases unfinished track.
- [#119](https://github.com/DPINE8302/SUBs/pull/119): a train already held for a signal no longer consumes another displayed departure slot. In the two tested terminal cases the next train changes from a 07:06 estimate to the correct 07:04 slot, while its actual 07:04:36 release is unchanged. An eligible initial timetable edit now matches reopening the same saved setup before the first tick.

- [#120](https://github.com/DPINE8302/SUBs/pull/120): removing a genuinely unused Bangkok stop no longer restarts the running network. One actual shared-line run kept 649 booked riders (200 aboard), six trains and a signal-held reservation. Removing a served or previously joined stop still uses the existing rebuild.

## Still needs work

The exact review tree passed TypeScript, the Vite production build and 1,190 automated checks at #120. That is evidence for the build and scripted controls, not a substitute for real compact touch/keyboard/browser testing. The stricter benchmark is infrastructure that changes movement. A shared Local and Express stayed in order in both cities; simply changing the model from Single to Quad did not create overtakes. Separate Express tracks did. The [Subway Builder developer changelog](https://www.subwaybuilder.com/changelog) documents track capacity, station track/platform design, route waypoints and zero-platform turnarounds, and the [simulation explanation](https://www.subwaybuilder.com/simulation) documents per-commuter timetable choice. Those are meaningful remaining gaps, not parity claims.

All six Cloud lanes were active at the 08:00 check. This is not a claim of uninterrupted overnight uptime. The GitHub review branch is not a play link. Production main and GitHub Pages were not changed. The 11:00 Bangkok check is for review, not for stopping or releasing.
