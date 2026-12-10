#!/usr/bin/env python3
"""Build a compact WGS84 Bangkok OSM pack. Requires python package osmium."""
import argparse
import gzip
import hashlib
import json
from collections import Counter
from pathlib import Path

import osmium

BBOX = (100.48, 13.722, 100.55, 13.76)
SOURCE = "https://download.bbbike.org/osm/bbbike/Bangkok/Bangkok.osm.pbf"
ROAD_CLASSES = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
                "residential", "living_street", "pedestrian", "service", "road"}
RESIDENTIAL = {"house", "detached", "apartments", "residential", "terrace", "dormitory",
               "semidetached_house", "bungalow"}
WORK = {"commercial", "office", "industrial", "warehouse", "retail"}
CIVIC = {"college", "university", "school", "hospital", "clinic", "library", "community_centre",
         "arts_centre", "theatre", "cinema", "courthouse", "townhall", "marketplace", "bus_station",
         "place_of_worship", "public_building", "police", "fire_station", "post_office", "kindergarten"}
RETAIL = {"cafe", "restaurant", "fast_food", "food_court", "bank", "ice_cream", "pub", "bar"}
IGNORE = {"", "no", "disused", "vacant", "closed", "abandoned", "construction", "proposed", "empty", "none"}


def active(value):
    return value not in IGNORE


def destination(tags, use_building=True):
    for k in ("disused", "abandoned", "demolished"):
        if tags.get(k) == "yes":
            return None
    building = tags.get("building", "") if use_building else ""
    amenity = tags.get("amenity", "")
    if active(tags.get("shop", "")) or amenity in RETAIL:
        return (2, "shop")
    if amenity in CIVIC or building in CIVIC or tags.get("leisure") in {"park", "sports_centre", "garden", "playground"} or tags.get("tourism") in {"museum", "gallery", "attraction"}:
        return (3 if amenity in {"college", "university", "school", "hospital"} else 2, "public")
    if active(tags.get("office", "")) or building in WORK:
        return (2 if building in WORK else 1, "work")
    return None


def home_weight(tags):
    b = tags.get("building", "")
    if b not in RESIDENTIAL or any(tags.get(k) == "yes" for k in ("disused", "abandoned", "demolished")):
        return None
    # Explicit type proxy, not the number of people/households.
    return 4 if b in {"apartments", "dormitory"} else 1


def in_box(p):
    return BBOX[0] <= p[0] <= BBOX[2] and BBOX[1] <= p[1] <= BBOX[3]


def pair(loc):
    return (loc.lon, loc.lat)


def rounded(p):
    return (round(p[0], 6), round(p[1], 6))


def centroid(ring):
    # Shift origin before multiplying to avoid numerical cancellation at lon ~100.
    ox, oy = ring[0]
    area = sx = sy = 0.0
    for (x, y), (u, v) in zip(ring, ring[1:]):
        x, y, u, v = x - ox, y - oy, u - ox, v - oy
        cross = x * v - u * y
        area += cross
        sx += (x + u) * cross
        sy += (y + v) * cross
    if abs(area) < 1e-17:
        return None, 0
    return (ox + sx / (3 * area), oy + sy / (3 * area)), abs(area) * .5


def clip_segment(a, b):
    # Liang–Barsky, exact linear clipping of original OSM roadway geometry.
    x, y = a
    dx, dy = b[0] - x, b[1] - y
    t0, t1 = 0., 1.
    for p, q in ((-dx, x-BBOX[0]), (dx, BBOX[2]-x), (-dy, y-BBOX[1]), (dy, BBOX[3]-y)):
        if p == 0:
            if q < 0:
                return None
        elif p < 0:
            t0 = max(t0, q/p)
        else:
            t1 = min(t1, q/p)
    if t1 <= t0:
        return None
    return rounded((x+t0*dx,y+t0*dy)), rounded((x+t1*dx,y+t1*dy))


class Extract(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.homes, self.dests, self.roads, self.footprints = [], [], [], []
        self.skip = Counter()

    def node(self, n):
        if n.location.valid():
            p = pair(n.location)
            if in_box(p) and (d := destination(n.tags, False)):
                self.dests.append((*rounded(p), *d))

    def way(self, w):
        highway = w.tags.get("highway")
        name = w.tags.get("name:en") or w.tags.get("name")
        if highway not in ROAD_CLASSES or not name or len(w.nodes) < 2:
            return
        if not all(n.location.valid() for n in w.nodes):
            self.skip["roads_with_missing_coordinates"] += 1
            return
        pts = [pair(n.location) for n in w.nodes]
        line = []
        for a, b in zip(pts, pts[1:]):
            seg = clip_segment(a, b)
            if not seg or seg[0] == seg[1]:
                continue
            if line and line[-1] != seg[0]:
                self.roads.append((name, line))
                line = []
            if not line:
                line.append(seg[0])
            line.append(seg[1])
        if line:
            self.roads.append((name, line))

    def area(self, a):
        b = a.tags.get("building", "")
        h, d = home_weight(a.tags), destination(a.tags)
        if not active(b) and not d:
            return
        parts = []
        for outer in a.outer_rings():
            ring = [pair(n.location) for n in outer]
            if not any(map(in_box, ring)) or len(ring) < 4:
                continue
            # Preserve exact outline in the pack. Never silently paint holes filled.
            inner_rings = list(a.inner_rings(outer))
            c, size = centroid(ring)
            if c is None:
                continue
            sx, sy, net = size*c[0], size*c[1], size
            for inner in inner_rings:
                hole, area = centroid([pair(n.location) for n in inner])
                if hole:
                    sx, sy, net = sx-area*hole[0], sy-area*hole[1], net-area
            if net <= 0:
                continue
            p = (sx/net, sy/net)
            parts.append((net, p))
            if active(b) and not inner_rings and all(map(in_box, ring)):
                r = [rounded(xy) for xy in ring]
                r = [x for i, x in enumerate(r) if i == 0 or x != r[i-1]]
                if len(r) >= 4 and r[0] == r[-1]:
                    self.footprints.append((size, r))
            elif active(b):
                self.skip["footprint_holes_or_bbox_edges"] += 1
        if not parts:
            return
        size, p = max(parts)
        if in_box(p):
            if h:
                self.homes.append((*rounded(p), h))
            if d:
                self.dests.append((*rounded(p), *d))


def pack(src, target, limit):
    ex = Extract()
    ex.apply_file(str(src), locations=True, idx="sparse_mem_array")
    weights = {}
    for lon, lat, w, k in ex.dests:
        key = (lon, lat, k)
        weights[key] = max(weights.get(key, 0), w)
    destinations = sorted((*xyk[:2], w, xyk[2]) for xyk, w in weights.items())
    footprints = sorted(ex.footprints, key=lambda f: (-f[0], f[1]))
    result = {
        "meta": {
            "bbox": BBOX, "source": SOURCE, "license": "ODbL-1.0",
            "attribution": "© OpenStreetMap contributors",
            "copyright": "https://www.openstreetmap.org/copyright",
            "extract_provider": "BBBike",
            "source_sha256": hashlib.file_digest(src.open("rb"), "sha256").hexdigest(),
            "coordinate_order": "longitude,latitude (WGS84)",
            "notes": "Tagged OSM places only. Residential and destination weights are modeled type proxies, not measured population, passenger totals or trip observations. Road names use name:en then name. Roads are render geometry, not a routing graph. Footprint outlines with holes or crossing the bounding box are omitted."
        },
        "homes": sorted(set(ex.homes)),
        "destinations": destinations,
        "roads": sorted(ex.roads),
        "footprints": [],
    }

    def encode(n):
        result["footprints"] = [x[1] for x in footprints[:n]]
        result["meta"]["counts"] = {
            "homes": len(result["homes"]), "destinations": len(destinations),
            "named_road_segments": len(result["roads"]), "footprints": n,
            "eligible_footprints": len(footprints), **ex.skip
        }
        return gzip.compress(json.dumps(result, separators=(",", ":"), ensure_ascii=False).encode(), compresslevel=9, mtime=0)
    lo, hi = 0, len(footprints)
    payload = encode(hi)
    if len(payload) > limit:
        payload = encode(0)
        if len(payload) > limit:
            raise ValueError("Demand and road geometry exceed pack limit")
        while lo < hi:
            m = (lo + hi + 1) // 2
            if len(encode(m)) <= limit:
                lo = m
            else:
                hi = m - 1
        payload = encode(lo)
    target.write_bytes(payload)
    print(json.dumps(result["meta"], ensure_ascii=False))
    print(f"{target}: {len(payload):,} gzip bytes")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("target", type=Path)
    cli.add_argument("--max-gzip", type=int, default=500_000)
    args = cli.parse_args()
    pack(args.source, args.target, args.max_gzip)
