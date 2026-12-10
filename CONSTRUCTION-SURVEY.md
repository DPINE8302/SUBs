# Construction: an alignment you can price

In Sandbox, choose **Track**, place two points, then open **Options**. A worker
intersects the placed line with the game's original Bangkok building pack.
The cursor is only a guide: hovering does not increase the price charged by
**Finish**. Undo or change method, elevation, or number of tracks before you commit.
The same integer-dollar total is used for the blueprint, budget check, cash
deduction, line cost, save, and export. Existing tracks are not repriced.

| Construction method | Candidate surface exposure | Game mitigation per distinct mapped hit |
|---|---:|---:|
| Cut & cover | within 16 m each side of the centerline | $120,000 |
| Viaduct | within 8 m each side | $60,000 |
| Bored tunnel | no along-track surface fee | none; shafts, portals, and stations excluded |

These widths and fees are **game tuning**, not Bangkok civil engineering prices,
clearances, demolition orders, ownership, or evidence that an individual building
would be demolished. A direct crossing means the line touches or runs inside a
mapped polygon; corridor exposure also includes nearby polygons. Multiple
intersections of the same footprint are counted once. Only the selected method
is charged. Existing track distance, depth, and track-count civil rates remain
in effect; quick-start demonstration packages retain their fixed prices.

The baked local OSM sample contains 6,177 outlines within the central study
box, not a city-wide cadastral survey. Missing/edge/holed buildings are not
invented. For a partial route the game charges only *positively observed*
intersections, preventing previously known hits disappearing from the budget
when the route crosses the box. No estimate is made for unobserved land.
Out-of-bounds or unavailable geometry is labeled **unknown**, and only civil
works are charged. Building heights, subsurface geology, and parcel valuations
are not modeled. [Source & attribution](BANGKOK-DATA.md):
[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.

## Editable alignment, curve design and location-specific impacts

`track-blueprint.ts` is a pure design/quote API. Drawing, adjusting, removing or clearing a handle never debits the bank. `editTrackDraft(points, action)` returns a new handle array; keep the previous array to undo a move or removal. `kind:'undo'` specifically removes the last placed handle. Use `prepareTrackAlignment` to generate the *physical* centerline before drawing, pricing, water/footprint surveying, saving or running trains. Any mismatch puts map labels and the bill in different places. Pass exact snapped `pinnedStationAnchors`: they remain vertices on the physical line. A pinned non-straight station bend is explicitly unassessed, not assigned a made-up speed. Reversals, overlapping handles, out-of-city geometry or excursions past the 500-point save limit block construction. Existing tracks are not retroactively curved or repriced.

Unpinned bends use tangent circular fillets, capped to 45% of each neighboring segment so adjacent arcs never overlap. Length is the sum of great-circle distances over the actual saved shape. The modeled curve limit is `min(lineSpeed, sqrt(a*r))` in consistent SI units. Default line cap 80 km/h reflects the local simulator; 1.0 m/s² lateral acceleration and 300 m tangent cap are explicit game design choices. Returned limits are in km/h. This is not measured infrastructure geometry, a real operating speed limit or a claim about [Subway Builder](https://www.subwaybuilder.com/docs/api-reference/trains)'s proprietary calibration. The physical principle is [centripetal acceleration](https://openstax.org/books/physics/pages/6-2-uniform-circular-motion).

`createBuildingSurvey(features, bounds, {coverageBoxes})` also accepts WGS84 GeoJSON Polygon/MultiPolygon features. Index once per pack. Optional coverage boxes model disconnected tile coverage; overlapping boxes do not double count. One source ID is one fee even when a route crosses multiple wings or doubles back. Courtyard holes remain empty. Each positive hit exposes its original index/source ID, ring and holes, label anchor, distance to actual centerline, and reported height/minimum depth when the source supplies those. A boring intersecting a 2D footprint is not by itself a demolition or a proven underground conflict. A roof-height report, measured relative to ground, cannot establish a building's foundation depth, ground conditions or tunnel clearance. Numeric minimum depth is reported only for a source-supplied constraint. If any affected minimum is missing, the aggregate known minimum is null.

`reviewTrackBlueprint(alignment, {method,elevation,tracks}, surveyResult, water, budget)` returns the original game's quote plus civil/observed site mitigation/water line items, map conflict features, and `ready/reasons`. No assessed property or demolition values are invented: individual site badges use *the existing game's disclosed fixed mitigation fees* and reconcile to the line items. Use `breakdown.total` for the displayed amount, and `ready` to gate the existing single debit; blocked water or unresolved surveys have no spendable quote. Outside data coverage the game may still quote civil works, explicitly leaving unknown site expenses unpriced. Recompute on every committed geometry or setting change; ignore stale worker results (the existing survey client does this). Transfer `coverageBoxes` to the worker when indexing multiple NYC tiles so gaps are not labeled surveyed. The original source for the NYC regression geometry and roof-height field is the [City's Building Footprints dataset](https://data.cityofnewyork.us/d/5zhs-2jue).
