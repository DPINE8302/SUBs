# Metro Atlas | 09:00 Bangkok construction review

**18 December 2026 · Evidence checked through 08:51 Bangkok · GitHub review, not a release**

## Same crossing, three in-game prices

In separate ordinary Sandbox runs on the same alignment within each city, the displayed quote matched one debit and the saved Track cost. Compare methods **within** a city: the track counts and sampled crossings differ between cities. These are virtual game prices.

| City and track count | Cut & Cover −1 m | Viaduct +5 m | Bored Tunnel −24 m |
| --- | ---: | ---: | ---: |
| Bangkok, parallel | $85,903,237 | $142,397,563 | $318,525,438 |
| New York, quad | $140,987,250 | $215,611,663 | $395,378,663 |

Repeat at the same $5B ordinary Sandbox setting with the normal worker, packaged water data ready, and unavailable footprint coverage. Use these lon/lat endpoints, centering the exact point before each tap: Bangkok `(100.496, 13.747) → (100.574, 13.746)`; New York `(-74.009, 40.705) → (-73.948, 40.704)`. Reload the same state for each method. At-grade crossing and Undo to a single remaining point made no purchase. This case was measured on the exact [#121 review tree](https://github.com/DPINE8302/SUBs/pull/121).

## Construction during running service

In both cities, the actual same warm stock services took three successive track checkouts at 07:20 (seed 627, 100 × 12-second ticks). The third +12 m quad viaduct cost **$339,366,540 Bangkok / $280,493,263 New York**, exactly as shown, deducted once, and saved. Pending pricing sent no build; older Worker replies could not undo any of the purchases. All four existing Bangkok and all three existing New York train IDs were retained. On the next true tick, Bangkok still carried 82 riders; New York advanced from 62 aboard and 8 completed to 61 aboard and 10 completed. That is a normal clock tick, not proof that construction increased ridership.

An alternate mapped NYC crossing `(-74.0123, 40.70482) → (-73.948, 40.70382)` at +12 m single track measured about 1,081 m of mapped wet travel and 3,120 m outside the water map. The game found 17 crossed building footprints with reported roofs at or above the planned track height; the exact game charge was $80,261,408. It is a model comparison, **not a clearance certification**. Neither unknown water coverage nor unavailable building footprints means dry or clear.

## Career Track and the posted balance

A separate paired Career check used the real packed Worker in both cities. When the 07:15 operating bill had already posted and left one cent less than the displayed construction quote, the old app could spend through the stale screen balance. The new Worker checkout refuses without placing track or changing the draft. Exact funds authorize one purchase; a purchase made **before** the actual bill can still legitimately lead to operating debt **after** the bill. A cold reopen restored exactly one purchased alignment and did not charge again. In the checked pre-bill examples, the subsequent costs produced legitimate in-game balances of −$0.04 Bangkok and −$0.05 New York, matching the uninterrupted simulation.

The verified [#126 review tree](https://github.com/DPINE8302/SUBs/pull/126) also fills actual spare Auto seats at eligible terminal departures, preserves the original booked fare, and keeps other physically painted platforms selectable under moved captions. Its tests are separate from the Career checkout above.

## Map reading and redraws

- [Offscreen road filtering](https://github.com/DPINE8302/SUBs/pull/124) reduced projection work at one real 390-pixel Service Fit from 137,658 to 53,009 points in Bangkok and from 91,872 to 49,082 in New York. The visible Canvas commands matched, including roads that enter the viewport with both endpoints outside it. Broad views still draw the same relevant map.
- [Resize correction](https://github.com/DPINE8302/SUBs/pull/125) repaints roads and buildings at the new view on the first resized draw. On the measured compact and landscape transitions the previous stale backdrop projected streets tens of CSS pixels away from the current rails.
- Idle mouse inspection in the two Simple diagnostics now reuses exact projected rail alignments while the same map, source and view own the cache. In a valid 12-service projected fixture, 131 mouse moves kept the same rail hit order, cursor and distances. Only the first eligible view projected the 2,412 rail points; later moves reused them. Raw clicks, Track, Remove, touch, pan, and Street use their existing behavior.

These are Canvas-command and Node work measurements, not native frame-rate or input-latency claims.

## Review boundary

See the [08:00 player and benchmark snapshot](RAIL-OPERATIONS-REVIEW.md) for two-city setup, service, fares and cold reopen. These later construction checks used production app controllers, packed data, the actual simulation Worker and disposable saves. They are not native device tests or proof that the game matches the reference in all modes. Main and GitHub Pages are unchanged; the 11:00 review is not a release or a stop.
