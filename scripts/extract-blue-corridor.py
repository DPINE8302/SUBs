#!/usr/bin/env python3
"""Extract an ordered Hua Lamphong -> Tha Phra Blue Line rail centerline from OSM PBF."""
from __future__ import annotations
import argparse
import heapq
import json
import math
import pathlib
import osmium

RELATION_ID = 444659
START_NAME = "Hua Lamphong"
END_NAME = "Tha Phra"

class RelationHandler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.members = None
        self.tags = None
        self.stop_nodes = []
        self.way_ids = []
    def relation(self, rel):
        if rel.id != RELATION_ID:
            return
        self.tags = dict(rel.tags)
        self.members = list(rel.members)
        self.stop_nodes = [m.ref for m in rel.members if m.type == 'n' and m.role == 'stop']
        self.way_ids = [m.ref for m in rel.members if m.type == 'w']

class WayHandler(osmium.SimpleHandler):
    def __init__(self, wanted):
        super().__init__()
        self.wanted = wanted
        self.ways = {}
    def way(self, way):
        if way.id in self.wanted:
            self.ways[way.id] = [n.ref for n in way.nodes]

class NodeHandler(osmium.SimpleHandler):
    def __init__(self, wanted):
        super().__init__()
        self.wanted = wanted
        self.nodes = {}
    def node(self, node):
        if node.id in self.wanted and node.location.valid():
            self.nodes[node.id] = (node.location.lon, node.location.lat, dict(node.tags))

def haversine(a, b):
    lon1, lat1 = map(math.radians, a[:2])
    lon2, lat2 = map(math.radians, b[:2])
    dlon, dlat = lon2-lon1, lat2-lat1
    h = math.sin(dlat/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin(dlon/2)**2
    return 6371008.8 * 2 * math.asin(math.sqrt(h))

def extract(pbf: pathlib.Path):
    rh = RelationHandler()
    rh.apply_file(str(pbf), locations=False)
    if not rh.members or not rh.tags:
        raise ValueError(f"OSM route relation {RELATION_ID} is missing")
    if rh.tags.get('route') != 'subway' or rh.tags.get('ref') != 'MRT-BL':
        raise ValueError("relation tags do not identify the MRT Blue Line")

    wh = WayHandler(set(rh.way_ids))
    wh.apply_file(str(pbf), locations=False)
    if set(wh.ways) != set(rh.way_ids):
        raise ValueError("one or more relation track ways are absent from PBF")
    needed = set(rh.stop_nodes)
    for refs in wh.ways.values():
        needed.update(refs)
    nh = NodeHandler(needed)
    nh.apply_file(str(pbf), locations=False)
    if needed - nh.nodes.keys():
        raise ValueError(f"missing node coordinates: {len(needed - nh.nodes.keys())}")

    # Derive the route's stop order exclusively from relation member order.
    ordered_stops = []
    for node_id in rh.stop_nodes:
        lon, lat, tags = nh.nodes[node_id]
        name = tags.get('name:en') or tags.get('name')
        ordered_stops.append({'osm_node_id': node_id, 'name': name, 'name_en': tags.get('name:en'),
                              'name_local': tags.get('name:th') or tags.get('name'), 'lon': lon, 'lat': lat})
    starts = [i for i, s in enumerate(ordered_stops) if s['name'] == START_NAME]
    if len(starts) != 1:
        raise ValueError(f"expected one {START_NAME} stop in this relation, got {len(starts)}")
    start_i = starts[0]
    ends = [i for i, s in enumerate(ordered_stops) if i > start_i and s['name'] == END_NAME]
    if not ends:
        raise ValueError(f"no downstream {END_NAME} stop after {START_NAME}")
    # The first downstream Tha Phra is the actual direct central/western branch endpoint.
    end_i = ends[0]
    stops = ordered_stops[start_i:end_i + 1]
    if len(stops) != 6:
        raise ValueError(f"unexpected corridor stop count {len(stops)}: {[s['name'] for s in stops]}")
    expected = [START_NAME, 'Wat Mangkon', 'Sam Yot', 'Sanam Chai', 'Itsaraphap', END_NAME]
    if [s['name'] for s in stops] != expected:
        raise ValueError(f"relation station order differs from expected operator sequence: {[s['name'] for s in stops]}")
    # Operator station codes are taken from BEM's official route/first-last train table.
    operator_codes = ['BL28', 'BL29', 'BL30', 'BL31', 'BL32', 'BL01']
    for station, code in zip(stops, operator_codes):
        station['operator_station_id'] = code

    # Build a graph only from track ways in the selected OSM route relation.
    graph = {}
    for refs in wh.ways.values():
        for u, v in zip(refs, refs[1:]):
            a, b = nh.nodes[u][:2], nh.nodes[v][:2]
            w = haversine(a, b)
            graph.setdefault(u, []).append((v, w))
            graph.setdefault(v, []).append((u, w))
    start, end = stops[0]['osm_node_id'], stops[-1]['osm_node_id']
    if start not in graph or end not in graph:
        raise ValueError("endpoint station node is not a member of route track geometry")
    # Shortest route-way path between exact OSM stop nodes. This produces a reproducible
    # graph path, not a guessed straight-line chord. Then verify every listed station occurs.
    dist = {start: 0.0}; prev = {}; q = [(0.0, start)]
    while q:
        d, u = heapq.heappop(q)
        if d != dist[u]: continue
        if u == end: break
        for v, w in graph[u]:
            nd = d + w
            if nd < dist.get(v, float('inf')):
                dist[v] = nd; prev[v] = u; heapq.heappush(q, (nd, v))
    if end not in dist:
        raise ValueError("no connected track-way path between exact station stop nodes")
    path = [end]
    while path[-1] != start:
        path.append(prev[path[-1]])
    path.reverse()
    positions = [path.index(s['osm_node_id']) if s['osm_node_id'] in path else -1 for s in stops]
    if any(i < 0 for i in positions) or positions != sorted(positions) or len(set(positions)) != len(positions):
        raise ValueError(f"station nodes do not occur in order on extracted track geometry: {positions}")
    coords = [[nh.nodes[n][0], nh.nodes[n][1]] for n in path]
    for s, index in zip(stops, positions):
        s['vertex_index'] = index
        s['snap_error_m'] = 0.0  # stop node is an exact vertex in the relation's rail ways
    length_m = sum(haversine(a, b) for a, b in zip(coords, coords[1:]))
    return {
        'type': 'FeatureCollection',
        'metadata': {
            'asset_id': 'bangkok-mrt-blue-hua-lamphong-tha-phra',
            'description': 'OSM rail-way centerline along the MRT Blue Line central corridor, Hua Lamphong to Tha Phra',
            'source': 'OpenStreetMap via BBBike Bangkok extract',
            'source_url': 'https://download.bbbike.org/osm/bbbike/Bangkok/Bangkok.osm.pbf',
            'source_file_sha256': __import__('hashlib').sha256(pbf.read_bytes()).hexdigest(),
            'osm_relation_id': RELATION_ID,
            'osm_relation_name': rh.tags.get('name:en'),
            'osm_relation_ref': rh.tags.get('ref'),
            'operator': rh.tags.get('operator'),
            'license': 'Open Database License (ODbL) 1.0; attribution required',
            'attribution': '© OpenStreetMap contributors',
            'geometry_method': 'Shortest connected path in the route relation member-way graph between exact ordered stop nodes; no line simplification or station coordinate fabrication.',
            'station_order_source': 'OSM route relation stop-member order; cross-checked against BEM operator first/last train table, route Lak Song – Hua Lamphong – Tha Phra (station IDs BL28, BL29, BL30, BL31, BL32, BL01).',
            'crs': 'WGS84 / EPSG:4326; GeoJSON coordinates are [longitude, latitude]',
            'distance_m': round(length_m, 2),
            'vertex_count': len(coords),
            'station_count': len(stops),
            'max_station_snap_error_m': 0.0
        },
        'features': [
            {'type':'Feature','properties':{'kind':'track','name':'Hua Lamphong – Tha Phra','osm_relation_id':RELATION_ID,'distance_m':round(length_m,2)},
             'geometry':{'type':'LineString','coordinates':coords}},
            *[{'type':'Feature','properties':{'kind':'station',**s},
               'geometry':{'type':'Point','coordinates':[s['lon'],s['lat']]}} for s in stops]
        ]
    }

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pbf', type=pathlib.Path)
    ap.add_argument('-o','--output',type=pathlib.Path,default=pathlib.Path('bangkok-blue-hua-lamphong-tha-phra.geojson'))
    ap.add_argument('--game-json',action='store_true')
    args = ap.parse_args()
    result = extract(args.pbf)
    payload=result
    if args.game_json:
        meta=result['metadata']
        payload={'source':{'relation':meta['osm_relation_id'],
                           'extractSha256':meta['source_file_sha256'],'lengthMeters':meta['distance_m']},
                 'track':result['features'][0]['geometry']['coordinates'],
                 'stations':[{'id':f['properties']['operator_station_id'],
                              'name':f['properties']['name_en'],'vertex':f['properties']['vertex_index']}
                             for f in result['features'][1:]]}
    args.output.write_text(json.dumps(payload, ensure_ascii=False, separators=(',',':'))+'\n', encoding='utf-8')
    print(json.dumps(result['metadata'],ensure_ascii=False))

if __name__ == '__main__':
    main()
