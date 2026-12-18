# Metro Atlas | Local versus Express

**18 December 2026 · scripted review evidence, not a release**

An Express needs its own operating path to pass an all-stop train in these scenarios. On the shared alignment, neither city showed an overtake. On a separate modeled alignment with the same terminal station IDs, the Express left one minute later and arrived first in both cities.

| Pack and route | Local departs → arrives | Separate Express departs → arrives | Change at the destination |
| --- | --- | --- | --- |
| Bangkok Blue Line, Hua Lamphong → Sanam Chai | 07:03:00 → 07:07:24 | 07:04:00 → 07:06:36 | Express arrived 48 seconds earlier |
| New York L, Bedford Avenue → 8 Avenue | 07:15:04 → 07:21:28 | 07:16:04 → 07:19:52 | Express arrived 96 seconds earlier |

Both comparisons use packaged city data, four Local trains with a 180-second interval, a secondary service with three trains and a 240-second interval, and the same $1.20 virtual fare. OD requests, time and random salts were held fixed within each city's comparison: 21,837 attempts in Bangkok (seed 1553), 5,390 in New York (seed 2909). The Bangkok Express boarded 23 riders. The New York Express boarded 10 at Bedford Avenue, seven of whom completed that direct paid trip at 8 Avenue. Separate alignments were approximately 24.5 m and 23.4 m to the side in the game. Those are modeled distances, not measured track geometry.

## Who wins, and who does not

- **Bangkok endpoint example:** a matched booking took 156 instead of 264 seconds aboard, after a platform wait of 58 instead of about 32 seconds. The rider paid once and did not transfer.
- **New York endpoint example:** a matched booking took 228 instead of 384 seconds aboard, with the same 50.143-second platform wait and one fare.
- **Skipped-stop cost:** four matched New York riders bound for 6 Avenue left on the same-minute secondary train. The Express went past 6 Avenue; they changed at 8 Avenue and rode back. Train time fell from 312 to 276 seconds, but each arrived 36 seconds later after a 45-second transfer and 27 seconds of platform wait. Each still paid once.
- **Network average:** completed trips rose from 3,045 to 3,111 in Bangkok and from 345 to 348 in New York. Average total trip time rose from 375.6 to 378.3 seconds and from 981.1 to 1,001.0 seconds in the respective sampled mixes. An end-to-end time saving did not automatically improve the wider system.

## What the planner told the player

In the modeled app controls, the same Bangkok trip checked at 07:02 offered the separate service at approximately 07:04 with a 2m36s ride. The New York trip checked at 07:14:04 offered approximately 07:16:04 with a 3m48s ride. The simulated trains then made those journeys in the quoted ride times. The pane calls these estimates and asks to refresh after the board time passes. A tested New York pin just outside mapped walking coverage kept a finite rail result but disclosed that some walking distance was estimated in a straight line.

## Not yet demonstrated

This test does not show capacity on a Quad track, a train switching out and merging back through a passing loop, citywide routing accuracy or a native-device playthrough. The comparison is against our own controlled layouts; it is not proof of parity with Subway Builder. GitHub review work does not change main or GitHub Pages.

- [08:00 scripted rail operations review](RAIL-OPERATIONS-REVIEW.md)
- [09:00 construction and checkout review](CONSTRUCTION-REVIEW.md)
