# Water under a proposed alignment

This is an offline measurement and pricing library, not a bathymetric survey. It accepts an ordered longitude/latitude polyline, intersects the footprints of mapped surface water, and measures only the portions inside them. Separate crossings, overlaps, holes/islands, partial geographic coverage and tangency to shore are handled. A few metres outside a packaged area are **unknown**, not zero risk. An unmapped tiny canal could also be missing inside the area. The positive measured distance says nothing about river depth, clearance, the presence or suitability of existing bridges, geology or permits.

## City packs

| City | Measured window (west,south,east,north) | Source |
|---|---|---|
| NYC | -74.016,40.700,-73.985,40.724 | [NYC OTI Planimetric Database: Hydrography](https://data.cityofnewyork.us/Environment/NYC-Planimetric-Database-Hydrography/pjs3-c3z5), 8 source objects; [terms](https://www.nyc.gov/home/terms-of-use.page). |
| BKK | 100.48,13.722,100.55,13.760 | [Bangkok BBBike OSM extract](https://download.bbbike.org/osm/bbbike/Bangkok/), 181 source objects; © OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright). The BKK packed geometry is provided under ODbL. |

Show attribution for the selected pack. Both packs are independent; neither covers a whole city. Each includes the source/query or extract URL, SHA-256 and source identifiers. The 1e-6 degree local quantization is file precision, not surveyed positional accuracy.

## Preview, confirm and debit once

Use the active city's own pack; no background network is necessary. Recalculate when a route, elevation or construction method changes. Both preview and checkout must pass the **same snapped centerline**; don't substitute the pointer position or straight endpoint chord for a curved design. Handle a missing/bad city pack by passing undefined and saying “Water survey unavailable.” Use the exact same total for display, affordability, debit and save.

```ts
const measure = createWaterSurvey(cityWater);
const s = measure(alignment); // [[longitude, latitude], ...] in projected map order
const q = settleWaterBlueprint(s, method, elevationMeters, bareCivilCost, buildingMitigation);
if (q.total === null) return showBlocked("Water crossing: raise the viaduct or lower the tunnel.");
// Preview q.wetMeters, q.surcharge, distinct unknown status and q.total before purchase.
// Refuse a debit if q.total exceeds cash. Do not charge a second water fee.
```

No surcharge is extrapolated into unknown stretches. Shore contact at only a vertex or along its edge is not a positive-length crossing. Comparisons use parcel interiors; distances follow the existing spherical metre convention. The game deliberately disallows surface tracks across measured open water and allows negative tunnels or positive viaducts; those are **game rules**, not findings about actual structures. The [Subway Builder constants](https://www.subwaybuilder.com/docs/api-reference/constants) informed the wet-distance cost multipliers: cut-and-cover 3×, TBM 1.5× (1.44444× at modeled depths ≤ −24m), elevated viaduct 2.5× at ≥5m or 2× below. Exactly those multipliers apply to wet civil metres only. The underlying unit prices, eligibility checks and depth cutovers are local rules, not claimed equivalence to another game's engine.

## Reproduce and check

With Python and Shapely 2 locally, download the encoded public query from the NYC pack's `meta.query`, save as `/tmp/hydro.geojson`, then run:

```sh
python scripts/osm-water/pack-nyc.py /tmp/hydro.geojson assets/cities/NYC/water.json
# Bangkok additionally requires pyosmium and the exact extract (SHA checked):
python scripts/osm-water/extract.py /path/to/Bangkok.osm.pbf assets/cities/BKK/water.json
node --experimental-strip-types --test tests/water-survey.test.mjs
```

A later Socrata response or BBBike snapshot may change as mapping improves; check source hashes before expecting identical bytes. Test anchors cross-checked against independent GEOS intersection: Lower Manhattan to Brooklyn segment 1,674.39m long, of which 559.68m is mapped East River water; Manhattan land control 0m; central Chao Phraya transverse 209.99m. The tests cover unknown lengths, standalone changes of method, and rejected checkout without a debit. This patch provides the per-city measurement and settlement interface; rendering and controls still need to call it in the chosen client.
