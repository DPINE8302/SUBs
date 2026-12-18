# Metro Atlas | Boarding, service and save continuity

**18 December 2026 · controlled app and Worker tests**

## A departure quote is not a seat reservation

Actual bookings at consecutive intermediate stations faced full trains in both cities. The timetable chose a genuine upcoming call. The riders were ready, but no more seats were available. An explicit Journey refresh offered the next eligible call, and both sampled passengers later paid their original $0.60 fare once.

| Fixture | First quoted board time | What happened at the stop | Next actual board time |
| --- | --- | --- | --- |
| Bangkok Blue, Wat Mangkon → Sam Yot | 07:23:00 | 191 on board before alighting. 61 alighted, 70 boarded, 9 were left behind. | 07:25:00, 120 seconds after the first forecast |
| New York L, 1 Avenue → 8 Avenue | 07:38:12 | The arriving train was full. One alighted, one boarded, 10 were left behind. | 07:44:12, 360 seconds after the first forecast |

Nominal interval was 120 seconds in both layouts. The New York gap shows why it is misleading to call that interval a maximum wait. The pane already labels timing as approximate and warns that crowds or delays can change it. These are two matched individual bookings using packed city data, not estimates of typical denial rates or real train capacity.

## A running train is not the same as a completed trip

A separate packed Sandbox sample (seed 2189, fare $1.20) ran from 15:16:04 to 15:56:04 in game time. Bangkok Blue (four trains, 240-second target) released 14 of 20 terminal slots: the largest observed gap was 8 minutes. New York L (three trains, 360-second target) released 11 of 14: its largest gap was 12 minutes. NYC's 6 (four trains, 300-second target) released 12 of 16, with a 10-minute maximum gap.

| Sample | Completed trips | Ticket revenue | Modeled service payment | Operating costs | Operating net |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bangkok | 829 | $994.80 | $1,989.60 | $937.37 | +$2,047.03 |
| New York L + 6 | 69 | $82.80 | $165.60 | $1,611.61 | −$1,363.21 |

These are virtual Sandbox amounts. Capital is excluded. Unfinished new bookings (193 Bangkok, 32 New York) are not counted as completed trips. In a separate 13:16–13:56 NYC run, unchanged rails and trains still incurred operating costs, but the modeled PM demand window generated no natural draws. That is a game data schedule result, not zero underlying commuter demand, absent rail access, or real MTA ridership.

## Save and reopen are not Pause and Run

At 07:29, the app saved and restored ordinary layouts, balances, clocks, intervals and fares in both cities (and Career's durable ledger). It did not keep live trains' positions, rider manifests or platform queues. Bangkok Sandbox had 394 live riders just before closing; New York Sandbox had 743. On fresh workers those counts were zero at restore; ordinary new trips began forming once the clock moved again. In the NYC samples, 5 new Sandbox riders and 2 new Career riders joined queues on the next tick. These were not the previously saved riders.

Rush and Historical Replay have a different cold workflow: the verified samples reopened as another morning with the retained setup, not as a movie resumed midway. An actual Rush slot retained 2 trains every 240 seconds and $54M setup funds; the separate ARL sample preserved geometry/settings but reopened at 07:00 with fresh historical departures. Pause and Run within the same loaded game retained the actual passengers.

Test evidence is from the real game Worker, packaged demand assets and modeled app controls. It is not native-device QA, fixture-wide performance certification, a licensed reference-game side-by-side or a release.

- [Local versus Express](EXPRESS-SERVICE-REVIEW.md)
- [Acceptance matrix](ACCEPTANCE.md)
