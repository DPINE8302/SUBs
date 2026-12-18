# Metro Atlas

[New York](https://dpine8302.github.io/SUBs/?city=new-york) and [Bangkok](https://dpine8302.github.io/SUBs/?city=bangkok) are separate playable cities in the same game. See the [New York data and coverage](NYC-DATA.md).

The map-first Console keeps the city switch, build controls, service tools, journey planner, clock, budget and arrivals visible without opening a dashboard. The route inspector has a clickable stop strip and anchors for timetable, accounts and queues. Layers provides daylight/night paper and shareable PNG or SVG exports. It is Metro Atlas’s original UI, informed by the [Subway Builder player-facing references](https://www.subwaybuilder.com/changelog).

[Play the game](https://dpine8302.github.io/SUBs/). Build and operate a subway on a Bangkok map, with a tutorial that only clears when passengers actually arrive.

- Plan tracks with live cost, then build cut-and-cover, bored tunnels or viaducts. Touch near a station to connect exactly.
- Switch on the Demand layer and inspect an area for simulated time-of-day patterns. This is a game model, not observed census data or a real-world forecast.
- Use the Journey Planner to check connections, and Analyze to inspect ridership. On desktop: S places stations, B draws tracks, Enter builds, R runs/pauses and Esc cancels.
- Existing layouts on this URL still load. A saved network from the second edition can be explicitly selected under **Continue an earlier network** in the same browser. The earlier edition record stays intact; switching with an existing primary layout keeps a recovery copy. Trains and passengers are reinitialized after loading.

The consolidated game uses the MapLibre-based edition as its engine, brings over the elevated construction and touch snapping from the [second edition source](https://github.com/DPINE8302/SUBs/tree/ffdc1e34), and keeps the existing GitHub Pages URL. Mapping uses OpenFreeMap / OpenStreetMap with on-map attribution. No map account required.

Node 22: `npm ci`, `npm run dev` to play locally, `npm test` for unit tests, and `npm run build` to create the static build.

**Service control:** Choose Analyze, then select a line. Change its assigned fleet from one to eight trains while the simulation is running or paused. In Sandbox, crew costs accrue for trains present while the simulation runs, including trains waiting to depart. Station costs and train movement costs are separate. Trains marked for withdrawal finish carrying passengers and leave at a terminal. Spacing is a simplified estimate, not a live timetable.

**If the street map is unavailable:** the game switches to a local schematic map with the same tracks, stops, simulation and save. Select **Simple map** at any time, or use `?map=simple` on the play URL to open it directly. **Play demo route** starts an actual three-station, two-line interchange on an empty network; it never replaces an existing network.

**Interchanges:** Start the demo, then choose **Plan → Try demo trip** to see where to change trains. The itinerary and simulated passengers use the same route choice, including an estimated wait for each train and time to change platforms. **Analyze** counts completed journeys with a transfer and fares collected in the current session.

**Terminal schedules:** Under **Analyze**, select a line and choose a 2–10 minute departure interval. Both terminals release at their next scheduled slot, at most one train each per slot. A slot is canceled if no train is ready. At a shared terminal, a ready train held for clearance can leave late. The card reports real measured terminal spacing and platform waits; open the departure log to see recorded times. Auto mode runs as before. The selected interval saves with the layout; live measurements restart on reload or when an interval changes.

**Local and express:** Try the express demo on an empty network, or select a line with three or more connected stops in **Analyze → Add express service**. The express runs between the terminals while the local continues to stop everywhere; it shares the original rails and incurs train operating costs but no construction fee. Adding or removing the express pauses and rebuilds active service, without resetting the clock, balance or track layout. At shared terminals, trains wait for the outbound approach to clear. On shared track, trains following in the same direction maintain a gap and cannot overtake. This is a simplified model, not a full signaling system.

**Rush Hour challenge:** [Thon Buri → Sathon](https://dpine8302.github.io/SUBs/?challenge=rush&map=simple) gives a prebuilt corridor and $72M. Run 07:00–07:35 with a goal of 210 on-time rail arrivals, at least 60% of trips choosing rail, and money left in the budget. Extra trains cost $18M each. The same 500 synthetic commuters compare rail, car and walking each attempt; they are not observed Bangkok travel data. The challenge keeps its network and spending in a separate local save. Reloading or retrying starts the clock back at 07:00 with that setup; **Reset challenge** restores only the challenge's starting network and budget.

**Compare plans:** In Rush Hour, buy trains and choose a departure interval from the same screen. The first completed run becomes the benchmark on this browser. Each later finished run shows the change in rail arrivals, rail share and driving trips against the same 500 candidates. Reset challenge clears only that benchmark and challenge layout. Sandbox's Analyze panel shows the share of synthetic trips choosing rail, driving or walking.

**Map-first controls:** The Sandbox starts on the map with the inspector closed. Tap **+ Stop** or **+ Track** to build directly. **Options** shows track settings without discarding the draft; close the inspector to return to the map. Tap a station to see live queues and its services, or a line to see dispatch controls. In Rush Hour, running the trial closes its setup sheet; pausing or reaching the finish shows the controls or results again.

**Paper dispatch UI:** The default Bangkok atlas uses locally bundled vector streets, parks, and waterways with [attribution and provenance](MAP-ATTRIBUTION.md). The four map tools remain available through the bottom rail, while **Service** opens optional Build & saves, Journey plan and network panels. Tap a station for the compact waiting-count and line-badge view. **Layers → Street map** opens the online vector style.
