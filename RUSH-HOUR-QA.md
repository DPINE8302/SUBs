# Rush Hour: dispatch and debrief

The original Thon Buri–Sathon teaching scenario is fictional. Its release times, 500 trips and game prices are fixed game rules, not Bangkok transport observations. Pass: 210 on-time rail arrivals, 60% of choices for rail and nonnegative closing cash.

Players set their fleet and departure slots before playing. Pausing does not permit changing either partway through an attempt. A geometry edit restarts the run to avoid comparing a population released under half a network. Another run keeps the current network and capital purchases, restores its opening balance, and starts the same cohort at 07:00. New saves record the next opening snapshot; older saves keep their last known budget because historical operating losses cannot safely be reverse-engineered.

## Repeatable worker outcomes

Tests load the real worker and prohibit ambient random draws. Clock advances through the same complete synthetic cohort; terminal slot counts are from the real service counters; operating figures are from the worker, excluding capital purchases.

| Plan | Demand and deadline | Terminal slots served | Fares / operating cost / net | Result |
| --- | --- | --- | --- | --- |
| 1 train, 6-min slots | 147 arrivals, 148 chose rail (29.6%), 322 drive, 30 walk | 5/10 | $110.47 / $291.92 / −$181.45 | Missed |
| 1 train, 3-min slots | Same 147 arrivals and 29.6% | 6/22 | $110.47 / $304.32 / −$193.85 | Missed |
| 2 trains, 6-min slots | 440 arrivals, 440 chose rail (88.0%), 30 drive, 30 walk | 10/10 | $325.58 / $496.35 / −$170.77 | Cleared |

The one-train example demonstrates that promising more departures did not win riders. Keeping the same six-minute slots and adding a train did. Budget is met in both comparisons even though operations alone ran at a loss. An unchanged retry in the same worker had exactly the same outcome and closing cash even with pause/resume. Explicit pass/fail labels cover near-threshold and negative cash states.

## Cloud Chrome

- Actual baseline start/pause/keyboard-resume controls, plus a full one-train six-minute attempt to 07:35, showing all 500 choices. Two misses and cash met. Result heading received focus.
- Keyboard retry returned to 07:00, zero riders and $72M open. Buying a single train lowered starting cash to $54M, with the same six-minute settings. At 07:35, 440 rail arrivals and 88.0%, +293 arrivals, +58.4 pp and 292 fewer car trips than first run.
- 390×844 responsive fixture completed the same 2-train attempt after reload. Browser displayed 10/10 and exact fares/cost/net in the keyboard-expandable operational breakdown. Card widths measured 336px client and 336px scroll. Camera buttons do not overlay this mobile sheet; they reappear with the sheet closed. Night success label is #8de5b9 on #303235. Timing counters and comparisons came from the app, not screenshot mockups.
- Ran the full Node suite: 158 passed, 0 failed; production Vite build passed (pre-existing chunk-size warning). Local preview only. Baseline and revised app tested with the schematic while real map availability was not under review.

## Reference and gaps

The official [changelog](https://www.subwaybuilder.com/changelog) documents daily transit-share scoring, no bonds during daily challenges, old leaderboard access, a guided tutorial and reliability feedback. The official [simulation explanation](https://www.subwaybuilder.com/simulation) explains evaluation of concrete timetable departures and perceived time. This change implements the observable local loop of selecting a plan, starting paused, playing it through and reading the consequences. It does not reproduce a proprietary lesson, a daily networked leaderboard, finance products, or large-city routing fidelity. In particular this Rush mode measures fictional choices using the existing simplified routing; the debrief documents actual departures separately rather than claiming timetable-adaptive real-world mode choice.

### Controlled-comparison follow-up

The result says whether only fleet or slots changed, the setup repeated, the network changed, multiple settings changed, or old evidence is unavailable. A versioned local layout fingerprint excludes only line 1's fleet/interval, and checks the capital delta against the fleet purchase; different networks are not described as one-variable experiments. Earlier baselines still show the original score deltas without claiming controlled comparability. The operating comparison saves the actual run snapshots, recalculating derived totals when read.

Retested with a fresh managed Cloud Chrome origin and a 390×844 viewport. One-train run → keyboard retry → buy one train, leave slots at six minutes → second completed run. Actual 07:35 result: “Only the fleet changed; departure slots stayed the same.” First run 5/10 slots, −$181.45 net; current run 10/10, −$170.77. The measured side-by-side reads 310px client/scroll, two rows, no horizontal overflow. Verified final mobile screenshot; do not confuse it with the live owner’s game or a deployed website.

### Measured dispatch recommendation (candidate, local)

The debrief can prepare a verified next run with a single change. It does not buy or change anything until the player activates the explicit setup control; it then focuses Run without auto-playing. Examples are checked against all four plans on the current shipped worker. They appear only when the original corridor fingerprint and the completed observed totals both match. Edits, old/unavailable figures, and calibration drift fall back to an observation rather than a numerical recommendation. A capital debit and the observed operating interval are shown separately. The action is suppressed if the whole tested interval would finish below $0, even when the train sticker price itself could be covered. Test includes exact one-cent and fractional-cent boundaries.

- Added measured 2 trains / 3-minute slots: 450 arrivals, 90% rail, 12/22 departures, $329.71 fares, $520.56 operating spend, −$190.85 net. Six-minute slots with the same two trains still clear all goals at 440 arrivals / 88.0%; $20.08 less operating loss. This follows the observable reliability lesson described by the reference game's [official simulation explanation](https://www.subwaybuilder.com/simulation) and [v1.8 notes](https://www.subwaybuilder.com/changelog), not a reproduction of its data or tutorial.
- Real Cloud desktop: at 07:35, 2 trains / 3-minute slots reached 450 and recommended six-minute slots. Keyboard action reset to 07:00, kept 2 trains and $54M, applied interval 360 and focused Run. Separate play finished at 440/210. A fresh one-train desktop result at 147 advised adding only one train and predicted 440/210, 88%, 10/10 slots, $53,999,829.23 close. Keyboard purchase returned to 07:00 with two trains and $54M, unchanged 360s interval, a visible setup confirmation, and focus on Run. Committing this change is not a deployment or parity acceptance.
- Phone QA, partially verified 390×844: the instrumented Cloud preview completed real 2-train/6-minute and 2-train/3-minute attempts at 07:35. The latter showed 450/210 and its actual calibrated suggestion, width 292px; keyboard six-minute action preserved 2 trains/$54M, applied 360s and focused Run. End-to-end repetition initially held while the shared preview was being edited. See the frozen run below. Earlier runs unexpectedly returned to 07:00 after advancing to 07:10. Instrumentation distinguishes this from a bad score: fixture trace restarted from frame load #1 / navigation navigate with a new document time origin (1797525019642.1 → 1797525021932.1; later 1797525075960.8). After last suggested mobile Run, the preview again showed a fresh first trace and 07:00, not a failed 07:35 result. Shared preview live reload is a candidate cause, not yet isolated. The app intentionally restores 07:00 after a true page reload and preserves only the planning setup.
- Current candidate: production Vite build and 160-test suite pass. Shared local/Cloud QA only.

### Frozen 390px verification

With the other lanes holding preview writes, the same 390×844 browser document at localhost reused initial origin 1797525075960.8 through the first 07:35 result and at 07:15 of the replay. First measured result: 450 arrivals at three-minute slots. The keyboard action set six-minute slots, preserved two trains and $54M, displayed 07:00, and focused Run. No document navigation in the retained final replay trace: it kept the earlier 112753ms event at 07:10 and appended 125208ms at 07:35. The load line rolled off the 50-row trace after being verified mid-replay. Result: 440/210, 88.0% rail, $54M display, result heading focused, card 336px client / 336px scroll. Mobile coaching now has one uninterrupted end-to-end pass when frozen. Record the separate intermittent edited-preview reload as an environment limitation, not a failed game result.

### First setup: a choice you can test before a baseline

The Rush panel now leads the generic construction controls. Before the player's first run, the existing Fleet and Terminal departures controls update a separately labeled **Trial for these settings**. The numbers are the original corridor's recorded synthetic trial; no actual arrival count is displayed until the player runs it. Unsupported plans say they have no recorded trial. The brief explains one variable at a time and the exact setup budget, taking paid purchases only once. After the first completed run, the UI states whether observed choices, arrivals, dispatched slots, operating total and closing cash matched the trial; a mismatch is called out, not painted as success.

Actual Cloud Chrome, 390×844 CSS pixels, one stable document at origin 1797525385814.2: first untouched setup had one train / six-minute terminal slots, $72M opening, 5/10 departures, 147/210 target and 29.6% rail reference. Pressed ArrowUp three times in the native departures list to choose three minutes. This changed the known trial to 6/22 slots, the same 147/210 and 29.6% rail; the live clock remained at 07:00 and no train or cash was changed. Keyboard Run reached a genuine 07:35 result in the same document, posted actual 147/210 and “Your run matched the trial: 6/22 scheduled slots and 147 on-time arrivals.” Result heading regained focus; viewport card width was 336px client and 336px scroll, and preflight was hidden at result. Visually inspected the final mobile simulator capture. This was one successful uninterrupted test, not a claim that the shared edited-preview reload has been fixed.

The shipped worker test verifies setup selection, calibration against the real run, subtraction of the hypothetical extra train cost exactly once, and refusing numerical results or causal claims for changed networks and untested intervals. No worker change, public deploy, or remote main update.

### Cheapest valid plan and the edited/cash boundaries

Reproduce with node scripts/benchmark-rush-boundary.mjs. It drives the shipped worker from 07:00 to 07:35 with no randomness across all 40 starter-budget choices: up to five affordable trains and each of eight supported terminal spacings. Excludes edited layouts, inherited funds, and future different worker rules. Highest **actual closing cash among passing choices** was $53,999,937.74 from $54M opening, after one $18M capital purchase. The UI's estimate from rounded fares and outlays is $53,999,937.75; the penny is cumulative rounding, not a separate revenue. Two trains/five minutes replaces the previously useful but costlier schedule-only suggestion. All one-train combinations missed the target. Four upgrades leave zero cash, and all five-train alternatives failed at least the cash test.

| Same original budget unless noted | Arrived by 07:35 | Chose rail | Terminal departure slots | Operating net | Result |
|---|---:|---:|---:|---:|---|
| Original 2 trains / 5 min | 448 | 89.6% | 8/14 | −$62.25 | Pass; highest closing cash in sweep |
| Original 2 trains / 6 min | 440 | 88.0% | 10/10 | −$170.77 | Pass |
| Original 2 trains / 3 min | 450 | 90.0% | 12/22 | −$190.85 | Pass |
| River interchange removed, 2 trains / 5 min | 425 | 85.0% | 14/14 | −$186.58 | Pass; no starter advice |
| River interchange shifted with track, 2 trains / 5 min | 425 | 85.0% | 8/14 | −$73.56 | Pass; no starter advice |
| Original 2 trains / 5 min with $0 opening | 448 | 89.6% | 8/14 | −$62.25 | Cash fails; no action |

Paired **actual Cloud Chrome**: used the native fleet and spacing controls to run the original five-minute plan (448, 89.6%, 8/14, $62.25 operating loss). The fixture's Remove tool removed only synthetic **River interchange**, leaving Thon Buri, Sathon and the line. No purchase or file transfer was involved in the edit. Same 2 trains, five minutes, $54M opening reached 07:35 with 425 rail arrivals, 85.0%, 14/14 and $186.58 loss. Browser showed “The starter trials do not apply to this layout,” classified −23 arrived / −4.6 pp rail share / 23 more car choices as **overall differences after a network edit**, and hid the recommended-action control. Direct observed implication for this pair: a perfect departure tally did not replace lost stop coverage. The bent alternate and zero-cash case are worker-verified, not browser claims.

No authorization prompts are needed for the finished test. An attempted local synthetic import was explicitly cancelled and did not transfer a file; the paired browser outcome used only existing map controls. No purchase with real funds, deployment, or remote main/Pages change.

### Direction and access, not just how many trains left

Reproduce with node scripts/benchmark-rush-coverage.mjs. The test wrapper observes calls to the shipped worker's original fixed trip generator and original mode decision, returning their values unchanged. The game worker is not modified. Fixture: original 3 stops versus removing only River interchange, both two trains/five-minute slots/$54M. Every one of the 500 input trips is checked by index, geometry and salt.

| Fixed cohort direction | Did rail → drive change? |
| --- | --- |
| River interchange → Sathon | 20 of 22 |
| Sathon → River interchange | 3 of 3 |
| All other trips | None of 475 |

All 23 switched trips **still had a rail path**. The two remaining terminal paths added 1,610.176 modeled seconds (~27 minutes) of access/egress. The additional six fulfilled departure slots did not prevent any of those switches. This measures mode choices, not individual real-world riders or per-direction on-time arrival counts. Only show the directional readout when both exact layout fingerprints, fleet, interval, opening cash, mode and arrival outcomes, slot counts and operating nets match the paired fixture. Old or missing saved proof, reversed baseline, edited plan, cash failure and calibration drift do not get invented route figures.

Real desktop Cloud Chrome: used the saved unedited 448-arrival baseline and existing edited setup; keyboard Run finished 07:35 at 425/210, then Enter opened the native report and retained focus. Verified both directional rows, 8/14 vs 14/14 slots and the extra-access explanation, and inspected the screenshot. Keyboard retry changed only slots to ten minutes and finished again at 07:35 with 63/210 and 12.6% rail. Arrival and share goals missed; cash met. The old coverage disclosure stayed closed and hidden. Cheapest passing path (448/210) and zero-cash failure are covered by the repeatable worker benchmark; desktop original path also had paired Chrome evidence in the preceding checkpoint. No approval or spending actions, public deployment or remote main change.

### Failed-goal recovery: all slots ran, yet rail lost riders

`node --experimental-strip-types --test --test-name-pattern='Rush recovery' tests/rush-replay.test.mjs` runs the real worker for each failed plan and paired replay. All start at $54M with two trains. Within each pair only the spacing changes; every one of the 500 keyed trips sees exactly the same rail path, or none in both runs.

| Corridor and missed plan | On time / rail share / departures | What missed | Same corridor at 6 minutes |
| --- | --- | --- | --- |
| Original, 8 min | 254 / 50.8% / 8 of 8 | Rail share only | 440 / 88.0% / 10 of 10; all goals met |
| Original, 10 min | 0 / 0.0% / 6 of 6 | Arrivals and rail share | 440 / 88.0% / 10 of 10; all goals met |
| River interchange removed, 10 min | 63 / 12.6% / 6 of 6 | Arrivals and rail share | 425 / 85.0% / 10 of 10; all goals met |

The existing **Your next move** card now distinguishes sparse service from unfulfilled departures in these exact cases. It guides the player through the existing **Set up another run** and **Terminal departures** controls, without buying a train, replacing a stop, or auto-running. Changed geometry, wrong opening cash, earlier/unfinished runs, unmatched counters or a passed result do not qualify. The two-stop eight-minute run passes; do not generalize the advice to every corridor. These are fixed synthetic comparisons, not real ridership, and passing without the stop does not imply equivalent coverage.

The previous Cloud Chrome run verified the edited ten-minute miss and existing keyboard controls. This new card copy and exact replays were checked with the real worker, not a fresh browser capture; no shared preview was written. The separate optional no-build action remains on its HOLD branch and is not included here.

The same observations also reproduced, read-only, against the separate integrated worker at `6651e8f`. SHA-256 of `[index, salt, railPath]` rows was `4a61f2e82c4957aaead811cf90523c23cdaf24140def562f55444e3d177b16b4` for both original pairs and `b55d0abf3c29d2de24a9834fdbe54c075e50e9d763865d808f3636e2ac828a99` for the pair without River interchange. The standalone pin passed TypeScript, 164 tests and the production build.
