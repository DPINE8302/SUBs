# Career HUD: posted operating net at the hour close

The status amount changes at a simulated clock-hour crossing. It is an amount posted in that sample, not a rate or a rolling hour. Before the first crossing it retains its initial $0. In Career the HUD now calls it **Net at close**, removes `/hr`, and explains the first partial window. No accounting, worker message, save, threshold, CSS, Sandbox or challenge behavior changed. "Since [time]" would not be safe: the finance clock retains charges accrued before loading but not yet posted; the HUD does not persist its closed sample.

## Exact worker controls

Bangkok Career, fixed seed 627, real 6,177 packaged mapped footprints, through service with two trains, three stops, six-minute target. The normal control opens at 07:00 with the standard $3B. The restored worker loads the real control's JSON checkpoint at 07:13:12, then runs past two hour closes. These are synthetic game outcomes, not estimates of real Bangkok fares or demand.

| Sample | Posted fares | Posted operating costs | Posted net |
| --- | ---: | ---: | ---: |
| Normal 07:00–08:00 | $1,931,580.00 | $91,610.79 | +$1,839,969.21 |
| Restored 07:13:12–08:00 (46m48s) | $1,422,405.00 | $91,550.66 | +$1,330,854.34 |
| Same restored worker 08:00–09:00 (60m) | $2,232,705.00 | $91,610.79 | +$2,141,094.21 |

- 07:13:12: 129 fare receipts, $60.13 operating charges, bank $3,000,141,194.87, HUD zero before first close. The reloaded 07:13:24 tick retains the saved bank with zero new payments.
- 07:15: $22,842.56 posts ($22,812.50 train + $17.56 track + $12.50 stations); the train charge includes preserved accrual from before reloading.
- 08:15: separate $250,000 construction debit lowers cash by exactly that amount. It is not included in the completed window; 09:00 bank $3,003,363,143.42 reconciles with all posted fares/charges minus construction. Pausing and resuming did not reset the sample.
- Off-grid synthetic control (no mapped pack): restored at 07:59:58, first 12-second tick to 08:00:10 posts only $50.88 (train $50.69, track $0.11, stations $0.08) for two pre-boundary seconds. HUD reports the amount as `-$51`, not `-$51/hr`.
- The regression runs the exact production initial element/formatters and live TICK assignment in Node for partial, full and negative values. It checks unchanged non-Career text. No managed browser, storage, network or preview writes used for verification.
