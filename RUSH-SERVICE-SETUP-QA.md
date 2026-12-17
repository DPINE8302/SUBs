# Rush Service fleet and schedule controls match Setup

In Rush Hour, the same action could be visibly enabled in Service and disabled in Setup. Below $18M, Service's add-train button invited a click and then refused. After Run began, pausing left Service train and timing controls enabled even though their existing handlers reject changes until next setup. The Service controls now use the existing rules and the existing status line explains the purchase shortfall or next-setup lock. The actual handlers, charge, balance reserve, worker, crew rate, and rules in other modes are unchanged.

## Actual mode, worker and in-memory save checks

- A legacy v2 Rush network with no fleet/interval in the original JSON restores to four trains and Auto, retains explicit −4m, and uses the Rush-specific storage key.
- At $17,999,999.99, both Setup and Service disable adding a train; Service names the $0.01 shortfall. Timing can still be edited in setup. No purchase, layout write or notice from a stale scripted control.
- At exactly $18,000,000, the enabled Service purchase sends one $18M debit and one fleet-count change (4→5), dispatches five, displays the same $625/hour rate, and saves only the active Rush setup at 07:00 with $0 and the original elevation. Both add buttons then disable.
- With $36M and a connected route, start the actual worker, process the 07:00:12 tick, then pause. Setup and Service agree: both fleet controls and the interval picker are locked for the current attempt, and Service says they unlock in the next Rush Hour setup. Existing control objects are retained. Probing them sends no new worker or storage messages. A pause is not a new attempt.

At an eight-train target, a permitted removal lowers the target to seven while eight are still present and one is withdrawing. With funds, the existing add control becomes eligible at target seven; it charges as before, cancels the withdrawal and preserves train IDs 1–8 instead of creating a ninth train. The active train count does not drive purchase eligibility.

The regression executes the production Setup and Service renderers, their actual click/commit handlers, and the real worker, using a stub DOM and isolated in-memory v2 storage. No managed browser, user saves, or deployment.
