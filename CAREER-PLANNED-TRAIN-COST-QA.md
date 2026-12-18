# Career Service: assigned train plan versus posted expenses

The selected route's **Planned train cost / hr** is the assigned target fleet multiplied by Career's $125 × 365 per game hour. It excludes upkeep and withdrawals still on the rails. The selected-line accounts and the network Running costs are separately posted amounts, not projections. This patch changes only the Career Service label and tooltip; no rate formula, ledger, train, mode, save, CSS, or funding changes.

## Exact deterministic comparison

Bangkok Career, seed 627, 6,177 packaged mapped footprints. A local runs all three mapped test stops at 240s with two assigned trains. A shared-rail express runs end-to-end at 180s with four initially assigned. Both start from the standard Career clock and bank. Use the real worker and exact Service renderer (DOM stub); these are synthetic game outputs, not current Bangkok ridership.

- **07:14:48:** Moving the express assignment from four to three lowers its plan from $182,500 to $136,875 per hour, even though it still shows four dispatched, one withdrawing. That train (#6) still carries 26 riders. The local plan is unchanged at $91,250 per hour.
- **By 07:15:** Express has posted $45,625 in train costs (the full four-train quarter) and $0 in track because it shares the local's rails. Local has posted $22,812.50 trains and $52.69 track. The network has also posted $37.50 stations. Network total is $68,527.69 whether viewing either route or All routes; All routes does not show a selected fleet plan.
- **07:17:36:** Train #6 has left at the terminal, leaving three dispatched and no withdrawal. The already-shown planned rate does not change.
- **08:00:** Actual edited run posted $241,508.33 trains + $210.79 track + $150 stations = $241,869.12; the two current plans sum to $228,125/h, before infrastructure. With no withdrawal, equal-seed control posted $274,110.79 all-network expense, same track and station costs. Posted fares were $1,616,220 on 1,476 journeys versus $1,638,120 on 1,496; these differences are limited to this seeded case. Bank reconciles to exact cents.
- The renderer regression covers Career projected numbers, posted amounts, selected local/express and All routes; ordinary Sandbox still displays actual active crew while Rush/Historical preserve their old label and amount. No managed browser or shared preview was touched.
