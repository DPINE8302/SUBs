# Sandbox Service timetable handoff

Reproduce with `node --experimental-strip-types --test tests/service-schedule-ack.test.mjs tests/service-layout-replacement.test.mjs`. These are an exact real-worker fixture and the existing extracted Service renderer, not a Chrome capture or internet-hosted playtest. The [Subway Builder changelog](https://www.subwaybuilder.com/changelog) documents scheduling by demand level; Metro Atlas uses a fixed selectable spacing, not a recreation of those demand-hour presets.

## Observed false impression and unchanged mechanics

Same seed 627, restored Sandbox clock **22:00:04**, shared local and express, each with two trains and 120-second spacing. The express's first slot is processed **22:02:04**. At **22:02:16**, its stats are two held, zero canceled, and no actual departure; the legacy missed count is already two because it includes slots not used at the initial tick. Pausing and changing only the express to 240 seconds previously showed its new target but still printed the previous timetable's “2 still held” while the worker message was in flight. The old packet contained real data, just not for the displayed schedule.

The unchanged control releases the original holds at **22:02:40** (both 36 seconds late). In the edited run the worker clears express reservations from the old spacing without classifying them as cancels on the new schedule. Its first new scheduled release is **22:04:04**, with two on-time departures. The peer local's service snapshot is unchanged during the paused edit. This corrects the report handoff, not the simulation.

## Acceptance

- A genuine edit shows “Updating timetable…” and temporarily withholds prior headway, platform wait, signal-hold summary, and departure rows. Other lines retain their current reports. Crew and other accounts keep their own scopes.
- Each interval change receives a small exact worker acknowledgment correlated by layout, line, interval, and command number. A rapid 120 → 240 → 120 sequence cannot clear the latest wait merely because an old numeric interval matches. An ordinary tick without that acknowledgment does not clear a timetable edit.
- An older revision does not provide reports or mutate the replacement line when the same ID is reused. A current replacement receives fresh data. The prior payload map remains compatible for existing worker consumers, and unstamped legacy SET_INTERVAL callers still work.
- The existing Service focus, change/replay controls, dispatch rules, saved layout format, and browser storage behavior are unchanged. No preview writes, hosting, or owner-state actions.

TypeScript, 330 tests, and the production Vite build passed on `a648e48` plus this patch. The UI test also sees `Updating timetable…` during a stale reply, retains focus, leaves the unchanged peer's two real pending slots visible, and suppresses the old timetable's 22:00:04 departure row until a current observation. No visual browser claim.
