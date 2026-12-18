# Metro Atlas | Where separate tracks stop being separate

**18 December 2026 · direct Worker checks**

Separate Local and Express paths can pass one another in both cities. That does not mean changing the construction option to Quad creates four independent lanes, or that overlapping map lines create a usable junction.

## Width changes construction and drawing, not dispatch

At each of Single, Parallel and Quad, the same two shared services logged identical movement, holds, queues, tickets and operating spend over 130 actual ticks per city. Bangkok completed 769 trips and New York 97 in the sampled windows. Each city retained its own genuine shared-path terminal/following holds. Drawing and capital price did change: the same modeled bored Bangkok alignment cost about $105.4M, $200.2M and $368.9M respectively; New York about $78.8M, $149.7M and $275.8M.

These are in-game construction quotes and observed Worker outputs. They are not priced engineering work or claims about real line capacity.

## Geometric crossings are not modeled junctions

Matched perpendicular paths in the two city fixtures put both simulated train noses at the same map location to within numerical precision on the same tick at 07:02:12 and again at 07:06:12. There was no hold. Switching those otherwise identical paths from level to different authored elevations (−12 m and +12 m) changed the modeled capital cost but not the movement, queue, fare or dispatch stream over 44 ticks.

A separate authored 590 m overlap with an actual common stop behaved similarly: for the same 24 seconds both trains dwelled at the same point, released together and continued along the overlapping suffix. Marking a line as the existing whole-path shared service changes it to the parent's complete geometry. That is not a partial merge.

## What a future implementation must prove

- Distinct running paths stay distinct even when they cross at different modeled grades.
- Same-grade crossings and crossover moves get an explicit connection and conflict area. An unrelated route cannot acquire an overlapping movement while another train occupies it.
- A local passing loop releases the earlier and later trains in the correct order without blocking unrelated stations or losing booked riders.
- Changing the number of built tracks changes real usable capacity only where a route can explicitly use those tracks.
- The planner and the visible dispatch panel use the same running paths and disclose holds, not just the drawn rails.

Current reference gates T2 and T3 remain **Partial**. This is not a rail-safety simulation, native QA or a claim of Subway Builder parity.

- [Independent Local and Express control](EXPRESS-SERVICE-REVIEW.md)
- [Acceptance matrix](ACCEPTANCE.md)
