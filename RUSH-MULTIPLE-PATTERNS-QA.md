# Rush Hour: local and express on the same rebuilt track

Reproduce with `node --experimental-strip-types --test tests/rush-multiple-patterns.test.mjs`. These are fixed game fixtures, not measured Bangkok riders, live dispatch, or claims about signal clearance. The actual worker was run with a rebuilt local (ID 2, three stops) and an express on its track (ID 3, terminal stops). The optional test instrumentation observes mode choices and each original fare allocation; all original functions remain in control. No production logic changed.

| Plan | Opening cash | Arrived by 07:35 | Chose rail | Fares collected | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 local, automatic | $46M | 124 | 148 (29.6%) | $93.18 | Arrival and share missed |
| 1 local + 2 express, both automatic | $10M | 421 | 425 (85.0%) | $316.37 | Cleared |
| Same automatic plan, paused and resumed | $10M | 421 | 425 (85.0%) | $316.37 | Cleared; identical choices, cash and charges |
| Same fleet; express 8 min, local automatic | $10M | 316 | 316 (63.2%) | $237.47 | Cleared |
| 1 local + 2 express, both automatic, no reserve | $0 | 421 | 425 (85.0%) | $316.37 | Cash only missed; −$552.78 close |
| 2 local + 2 express, both automatic | $28M | 446 | 450 (90.0%) | $326.71 | Cleared |

The 1-local expansion models the existing two-express-train charge: $46M before, $10M after. The other fixture openings are explicitly set for repeatability. In the two-local and two-express case, 25 local riders and 421 express riders paid one trip fare each. Four more chose express but did not count as arrivals or pay. The sum of both service accounts matched the network ticket total, no Sandbox support was applied, and opening cash plus fares minus operations reconciled to closing cash.

The fixed cohort contained trip IDs `0–499` and 500 distinct stable choice seeds. At 07:21 the stronger automatic plan already had 280 arrivals and 378 rail choices out of 420 released, but the worker still did not report a completed result or a pass. All 500 had been released at 07:25. Scoring waited until 07:35. Automatic operation produced no scheduled-slot denominator, not a claim of zero departures.

Neither rebuilt line has starter ID 1. Existing primary selection stays ambiguous, so no party gets a route-specific comparison, slot claim, or starter recommendation just because both patterns ran. A player's result and global operating accounts still count the whole cohort. This acceptance did not touch any owner save, shared preview or hosted site.

At `c88efc5`, the SHA-256 of the measured ordered `[index,from,to,salt]` rows is `8480e9e0b28ce10cd317174ce057a1fc336eb28fb0bdf8f47af8301c3991e6b6`. A separate execution of the actual Rush UI functions with real worker payloads and stub DOM displayed “500 of 500 trips decided,” `446 / 210`, `90.0% / 60%`, and “No single line was tracked.” It hid both the primary slot details and starter action; replay differences were described as overall, not tied to one change. This is app-code-path acceptance, not a new visual browser capture. TypeScript, 313 tests and the production build passed.
