# Metro Atlas: Subway Builder 1.8.0 acceptance
Target: independently reproduce benchmark behavior, not the original code, images, UI files, branding, or undisclosed constants. The user's full specification is the acceptance baseline. This is an implementation matrix, not a parity claim.

**Verified** means the stated test passed at a bounded scope in this project. **Partial** means some behavior exists but the stated gate is not closed. **Open** means not implemented or not measured. None of these states substitutes for a controlled comparison against a legitimately installed reference copy.

| Gate | Required behavior | State | Evidence or missing work |
|---|---|---|---|
| G1 | Real streets and buildings load | Verified locally (bounded) | Local atlas street and water packs; [seven sampled NYC building windows](nyc-building-data.md) load 29,632 unique footprints, 29,600 with reported above-ground roof heights. Loader and renderer-adapter evidence is not citywide coverage or current native device certification. |
| G2 | Population and employment totals match source | Partial | All BMA district population records reconcile; NYC’s LODES pilot uses exact in-scope primary-job counts. Neither is a fully matched population/employment system yet. |
| G3 | Car and pedestrian trips use valid networks | Partial | Journey Planner verifies connected walking and driving routes in both pilot cities; NYC pilot’s covered commuter pairs also use the ground routes for mode choice. Bangkok background trips, complex turn restrictions and areas beyond the packs still have gaps. |
| G4 | OD commute distribution matches observations | Partial | Exact ARL 2018 8×8 matrix and NYC pilot LODES job pair weights. Citywide OD and calibration against trips and mode share are missing. |
| C1 | Committed construction price matches quote | Verified locally | Placed polyline price equals saved cost and post-build cash on browser reload. |
| C2 | Gradients and curves reject invalid projects | Partial | The 2D editor rejects invalid handles and doubling back, rounds eligible bends and reports modeled curve speeds. Station anchors stay exact. No grade-aware 3D validator or engineering clearance claim. |
| C3 | Building, road and water conflicts correctly evaluated | Partial | Sampled building exposure and mapped water crossings affect the in-game quote; covered reported roof heights flag potential viaduct conflicts. NYC footprints do not give foundation depth or a measured tunnel profile. Road conflicts, portals and unobserved sites remain outside this check. |
| C4 | Undo and redo preserve topology and money | Partial | Undo for drawn points; no full transactional build undo/redo. |
| C5 | Existing active routes survive unrelated infrastructure edits | Verified locally | Add a station or independent track without replacing unaffected train IDs, service state, waiting/onboard riders, or quotes. Edits to serving geometry and destructive changes still reset runtime. |
| P1 | No service earns zero rail trips | Verified locally | Disconnected-line and idle worker test: zero arrivals, fare or support. |
| P2 | Board and alight at correct stations | Verified locally | Worker tests for direct/transfer and observed corridor, including correct reached-station totals. |
| P3 | Express can beat an earlier local | Partial | [Two packaged two-city comparisons](EXPRESS-SERVICE-REVIEW.md) observed later Express trains arriving 48 s and 96 s earlier on independent tracks. Shared-track controls did not overtake. The same planner refreshed to the actual next eligible offers; no passing-loop merge or broad performance claim. |
| P4 | Fares affect mode choice | Verified locally | Same modeled trip sample and actual worker arrivals at multiple fares. |
| P5 | Transfer uses a geographically valid walking path | Partial | Mapped street access and the official 180 s L/6 Union Square interchange work; no measured indoor path or citywide interchange graph. |
| P6 | Passenger counts conserved throughout journeys | Partial | Every ARL tick conserves all 5,647 trips through waiting, onboard, arrivals, and unserved; no edit/save lifecycle conservation across modes yet. |
| P7 | Overcrowding produces real queues and delay | Partial | [Two actual full trains](PLAYER-FLOW-REVIEW.md) left sampled ready riders waiting another 120 s and 360 s beyond their first forecasts. Journey refresh showed subsequent boarding opportunities. No guaranteed wait bound or congestion calibration. |
| T1 | Realistic acceleration and braking | Partial | Fixed-step train motion and modeled acceleration/dwell; accurate traction, braking, grade and rolling-stock profiles missing. |
| T2 | No train collisions | Partial | Shared local/express services use terminal clearance and a same-direction following rule on their aligned path; no general junction safety guarantee. |
| T3 | Shared services respect signal reservations | Partial | Shared-terminal release and same-direction following work on aligned paths. [Crossing and common-suffix controls](NETWORK-TOPOLOGY-REVIEW.md) show no reservation on separate paths, and more drawn tracks do not create additional usable lanes. |
| T4 | Peak and off-peak schedules | Open | Modeled demand by time of day, not schedule changes by calendar bands. |
| T5 | Yards fit and store trains | Open | No geography-aware yard capacity. |
| T6 | Report blocked trains | Partial | Terminal and in-line delay counts visible for shared services; wider blocked junction detection is missing. |
| E1 | Apply reference fare scaling exactly once | Verified locally | Optional Career pays reference-scale fare once per completed trip, without subsidized Sandbox rewards. Tested actual cash and reload. Reference-run equivalence is unverified. |
| E2 | Operating costs follow active trains | Verified locally | Actual worker reconciles running-distance, crew, station spend and budget on fixed sim time. |
| E3 | Infrastructure maintenance reconciles | Partial | Stations accrue overhead; infrastructure wear and maintenance dues not modeled. |
| E4 | Transfers charged according to fare policy | Verified locally | One quoted Sandbox fare per completed journey, split among legs without duplication. |
| E5 | Principal and interest reconcile | Open | No debt instrument or amortization ledger. |
| E6 | All movements reconcile with a transaction ledger | Partial | Measured session operating categories reconcile; no durable all-event financial journal yet. |
| E7 | Sensible starter can operate profitably | Verified locally | Shipped OSM demand fixture over several seeds, plus live-browser demo ledger; overdispatch loses money. This is operating net, not repayment of capital. |
| D1 | Map stays responsive during routing | Partial | Worker architecture and measured station-directory response; no max-load concurrent-map benchmark. |
| D2 | Large network performance passes | Partial | Adversarial routing microbench; no acceptance proof for 1,000 active trains/100k network edges or multiple desktop platforms. |
| D3 | Save and load restore equivalent state | Partial | [Four ordinary and two challenge/replay reopen samples](PLAYER-FLOW-REVIEW.md) confirm that ordinary layout, finance and clock restore but trains and riders restart. Rush and Historical Replay reopen with setup rather than resuming the old live roster. |
| D4 | Speed changes preserve simulation results | Verified locally | Same physics ticks, rider and cash outcomes; Rush retains original rate. |
| D5 | Autosave does not freeze interface | Open | Current storage is synchronous; no controlled latency benchmark or asynchronous snapshot. |
| D6 | Long-run memory is bounded | Open | No multi-hour soak measuring retained memory and queue limits. |

## Reference evidence and next comparisons
- [Official 1.8.0 changelog](https://www.subwaybuilder.com/changelog): simulation moved to a separate process and variable dwell, vehicle physics and yard controls exist. A Web Worker is distinct from the reference desktop process model.
- [Official simulation explanation](https://www.subwaybuilder.com/simulation): evaluates departures in a 30-minute window, includes walking transfers, and weighs travel and fares against rider income. The engine scans every boarding event in its finite-fleet, independent-service forecast, and caps transfers. Shared/automatic routes and reference calibration remain incomplete; explicit 180-second L/6 platform transfer tested.
- [Official constants](https://www.subwaybuilder.com/docs/api-reference/constants) document the reference fare multiplier as 365×, and the [official train registry](https://www.subwaybuilder.com/docs/api-reference/trains) documents 365× on its hourly train operating charge. These do not establish a 365× scale for our separate Sandbox contracts. Observe the reference fare/cost cashflows on the same time basis before changing live tuning; do not count multiplied fares as rides or treat one-time capital charges as recurring.
- [Official modding API](https://www.subwaybuilder.com/docs/api-reference) provides a supported observation route when a licensed reference run is available. No live-game sample or comparison is available in this release.
- Next: reconcile affected riders across edits to existing routes, add mapped car networks and a real horizon-wide timetable for the same-city comparison. At each comparison record actual build versions, city and network geometry, demand seed/coverage, fare, service interval, simulation playback and wall time, arrivals/denied boardings, punctuality and cash deltas.
