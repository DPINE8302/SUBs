# Bangkok city atlas

The bundled atlas is vector geometry, not a raster capture or the design mockup. Basemap data © OpenStreetMap contributors, licensed [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Vector tiles provided by [OpenFreeMap](https://openfreemap.org/) using the [OpenMapTiles](https://openmaptiles.org/) schema. The derived atlas has the same ODbL terms. The atlas highlights roads, waterways and parks and omits many source features; do not use it for navigation.

Source snapshot: OpenFreeMap planet 20261122_124456_pt, tile grid z=13, x=6381–6384, y=3778–3781. To reproduce the bundled atlas, save these PBFs as `x-y.pbf` in a directory, run `npm ci` and then:
```sh
node scripts/build-atlas.cjs path/to/tiles atlas.json
gzip -n -c atlas.json > assets/bangkok-atlas.json.gz
```
The full online street layer uses OpenFreeMap Liberty; provider credit is retained on the map.

### Optional MRT Blue Line starter

`assets/bangkok-blue-corridor.json` contains 90 WGS84 vertices on the
[OpenStreetMap MRT Blue Line route relation 444659](https://www.openstreetmap.org/relation/444659).
The six marked station points are exact vertices on that geometry. These data are
© OpenStreetMap contributors under the [ODbL 1.0](https://www.openstreetmap.org/copyright),
from the [BBBike Bangkok extract](https://download.bbbike.org/osm/bbbike/Bangkok/);
the source snapshot SHA-256 is stored in the asset. Station order and IDs were
cross-checked against [the operator's route map](https://metro.bemplc.co.th/Line-Maps?Line=1&lang=en).
Only the mapped horizontal alignment and station points are represented: game
schedules, costs, speed, and demand are modeled, not operator or live data.

Rebuild with pyosmium and the source extract:
`python scripts/extract-blue-corridor.py Bangkok.osm.pbf --game-json -o assets/bangkok-blue-corridor.json`.
