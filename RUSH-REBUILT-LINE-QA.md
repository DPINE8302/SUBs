# Rush Hour with one rebuilt line

Rebuilding after removing the starter track gives the next normal line ID (`handleFinishLineClick` increments it). On integrated `52be52f`, a valid sole line with ID 2 could clear Rush Hour, but the Rush panel still showed no fleet, disabled departure spacing, never froze the plan or slot ledger, and called its first/second comparison unknown. The panel only looked for ID 1; the worker never had that limitation.

The existing controls, the run plan, and the departure tally now follow ID 1 when present, or the unambiguous sole replacement when ID 1 is gone. For multiple replacement lines with no starter, no primary is guessed: the existing brief directs individual edits to Service and the debrief identifies the scope as network-wide. No solver, worker, construction price, save schema, or extra control changed.

Reproduce with `node --experimental-strip-types --test tests/rush-rebuilt-line.test.mjs`. The actual worker ran the same fixed 500 trips on the same synthetic two-stop track, two trains, $28M opening balance; only departure spacing changed:

| Attempt | On-time rail | Rail share | Departures | Operating net | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| First, 6 min | 425 | 85.0% | 10/10 | −$136.28 | Cleared |
| Second, 8 min | 316 | 63.2% | 8/8 | −$167.89 | Cleared |

An exact app-callback harness with real worker messages and stub DOM verified the Rush controls targeted ID 2, a normal retry opened at 07:00, the first run saved its actual 10/10 tally, the second saved 8/8, and the actual displayed comparison said “Only the departure slots changed.” The handler never showed starter advice for the rebuilt track. A two-replacement layout displayed the Service instruction and did not silently choose a primary. The legacy starter fingerprint `v1-beabb4d58f5a81c3` and old saved fields are intact. Earlier custom results lacking plan details remain readable and unverified; no missing evidence is invented. No new Chrome capture, shared preview, or deployment.

The exact patch on the fixed integrated `52be52f` base passed TypeScript, all 306 tests, and a production build. It also applied cleanly in a no-write check against later integrated `918f9c4`.
