# Rush Hour goal boundaries

## Cash: corrected before recommending a purchase or retry

Reproduce with `node --experimental-strip-types --test tests/rush-cash-thresholds.test.mjs`. The normal three-stop corridor with two trains at five minutes gets 448 on time and 89.6% rail. At $62.25 opening, the rounded fares/costs subtract $62.25, but the real worker closes at approximately −$0.005395 and misses the cash goal. At $62.26, the worker closes slightly above $0 and clears. This reproduced on both the standalone and integrated worker (`2adb7cc`).

The preflight and debrief no longer use individually rounded ledger totals to decide affordability. Each known plan has a real-worker-certified minimum whole-cent opening balance. From a one-train setup with $18,000,062.25, buying a train would leave an unfunded $62.25, so the debrief now withholds the purchase. With exactly $18M, it also withholds the purchase: no operating reserve would remain. An unmatched actual result does not recommend the same setup again. The live scoring, fare and cost rules, controls, and save schema are unchanged.

| Starter corridor plan | First whole-cent opening that covers operating costs |
| --- | ---: |
| 1 train / 6 min | $181.46 |
| 1 train / 3 min | $193.86 |
| 1 train / 5 min | $130.36 |
| 2 trains / 6 min | $170.77 |
| 2 trains / 3 min | $190.85 |
| 2 trains / 5 min | $62.26 |

Each minimum and the cent below were tested against the worker's unrounded closing cash. A fractional legacy budget may behave differently inside a cent; preflight visually distinguishes a modeled shortfall even when the rounded ledger says $0. A later actual pass/fail mismatch is not called a match simply because rounded totals were similar.

## Deadline and rail share: rules were already correct

Real integrated worker (`2adb7cc`), unchanged routes except explicitly noted, all with $54M opening:

- Two trains and eight-minute terminal slots, with a 52 km/h speed limit on the existing three-stop route: 204 arrivals at 07:34:48, 50 additional arrivals at exactly 07:35. Final result 254 arrivals (goal met), 50.8% rail (goal missed), positive closing cash (goal met), overall missed. The worker counted the arrivals on the final tick before scoring.
- Two trains and eight-minute terminal slots, with River interchange removed. Moving the Sathon terminal together with its connecting track to latitude `13.722050` gave 299 on time and 59.8% rail (missed share). Latitude `13.722051` gave exactly 300 on time and 60.0% (cleared). This small synthetic positional witness tests the threshold; it is not a recommendation to move a real or simulated station by centimetres.
- In the integrated app handler, a pending old 07:35 TICK and its PAUSE checkpoint could not replace a new 07:00 setup. A completed edited run could still compare against its first-run baseline. No timing or save-state change was needed.

The actual `renderRush` function, run with a stub DOM and real-worker outcomes, confirmed `59.8% / 60%` with `Met / Missed / Met` and `60.0% / 60%` with all three Met. At the cash bug fixture it changed from a $0 estimate and visible same-plan action to a failed preflight and a $0.01 reserve requirement with the action hidden. This is no-write code-path evidence, not a Chrome visual pass.

The six exact minima and all six cents immediately below also matched the later integrated worker at `93d699f`. Standalone TypeScript, 167 tests, and the production build passed.
