#!/usr/bin/env python3
"""Export exact Airport Rail Link OSM route-way track, oriented Phaya Thai to airport."""
import argparse
import hashlib
import heapq
import json
import math
from pathlib import Path

import osmium

FORWARD = 2148241
REVERSE = 9921500
STATIONS = (
    ('A8', 'Phaya Thai'), ('A7', 'Ratchaprarop'), ('A6', 'Makkasan'),
    ('A5', 'Ramkhamhaeng'), ('A4', 'Hua Mak'), ('A3', 'Ban Thap Chang'),
    ('A2', 'Lat Krabang'), ('A1', 'Suvarnabhumi'),
)
STOP_ROLES = {'stop', 'stop_entry_only', 'stop_exit_only'}


class Relations(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.routes = {}

    def relation(self, r):
        if r.id not in {FORWARD, REVERSE}:
            return
        tags = dict(r.tags)
        if (tags.get('route'), tags.get('network'), tags.get('ref')) != ('train', 'ARL', 'AERA1 City'):
            raise ValueError(f'Unexpected Airport Rail Link relation tags: {r.id}: {tags}')
        stops = [m.ref for m in r.members if m.type == 'n' and m.role in STOP_ROLES]
        ways = [m.ref for m in r.members if m.type == 'w']
        self.routes[r.id] = (stops, ways)


class Ways(osmium.SimpleHandler):
    def __init__(self, wanted):
        super().__init__()
        self.wanted = wanted
        self.nodes = {}

    def way(self, w):
        if w.id not in self.wanted:
            return
        if w.tags.get('railway') != 'rail':
            raise ValueError(f'Route member is not railway=rail: {w.id}')
        self.nodes[w.id] = [n.ref for n in w.nodes]


class Nodes(osmium.SimpleHandler):
    def __init__(self, wanted, stops):
        super().__init__()
        self.wanted = wanted
        self.stops = stops
        self.coords = {}
        self.tags = {}

    def node(self, n):
        if n.id in self.wanted and n.location.valid():
            self.coords[n.id] = (n.location.lon, n.location.lat)
            if n.id in self.stops:
                self.tags[n.id] = dict(n.tags)


def distance(a, b):
    lon1, lat1 = map(math.radians, a)
    lon2, lat2 = map(math.radians, b)
    h = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 6371008.8 * 2 * math.asin(math.sqrt(h))


def shortest(graph, start, end, other_stops):
    costs, prev, queue = {start: 0}, {}, [(0, start)]
    while queue:
        cost, u = heapq.heappop(queue)
        if cost != costs[u]:
            continue
        if u == end:
            path = [end]
            while path[-1] != start:
                path.append(prev[path[-1]])
            return path[::-1]
        for v, length in graph[u]:
            if v in other_stops:
                continue
            nd = cost + length
            if nd < costs.get(v, math.inf):
                costs[v], prev[v] = nd, u
                heapq.heappush(queue, (nd, v))
    raise ValueError(f'No rail-way path connects OSM stop nodes {start} and {end}')


def direction(rel, ways, nodes):
    stops, members = rel
    edges = {}
    for sequence in (ways.nodes[w] for w in members):
        for a, b in zip(sequence, sequence[1:]):
            length = distance(nodes.coords[a], nodes.coords[b])
            edges.setdefault(a, []).append((b, length))
            edges.setdefault(b, []).append((a, length))
    if not all(stop in edges for stop in stops):
        raise ValueError('A station stop is not an exact vertex on the relation rail ways')
    track = [stops[0]]
    for a, b in zip(stops, stops[1:]):
        track.extend(shortest(edges, a, b, set(stops)-{a, b})[1:])
    if len(track) != len(set(track)):
        raise ValueError('The connected path doubles back')
    return [nodes.coords[node] for node in track], [track.index(stop) for stop in stops]


def extract(pbf):
    relations = Relations()
    relations.apply_file(str(pbf))
    if set(relations.routes) != {FORWARD, REVERSE}:
        raise ValueError('Source extract lacks one directional ARL relation')
    expected = dict(STATIONS)
    way_ids = {w for _, ways in relations.routes.values() for w in ways}
    stop_ids = {n for stops, _ in relations.routes.values() for n in stops}
    ways = Ways(way_ids)
    ways.apply_file(str(pbf))
    if set(ways.nodes) != way_ids:
        raise ValueError('Rail way missing from source PBF')
    needed = stop_ids | {n for ns in ways.nodes.values() for n in ns}
    nodes = Nodes(needed, stop_ids)
    nodes.apply_file(str(pbf))
    if set(nodes.coords) != needed:
        raise ValueError('Route member node lacks coordinates in source PBF')
    for relation, planned in [(FORWARD, STATIONS), (REVERSE, STATIONS[::-1])]:
        seen = [(nodes.tags[n].get('ref'), nodes.tags[n].get('name:en')) for n in relations.routes[relation][0]]
        if seen != list(planned):
            raise ValueError(f'Relation {relation} station order differs from DRT/OTP service: {seen}')
    track, idx = direction(relations.routes[FORWARD], ways, nodes)
    reverse, _ = direction(relations.routes[REVERSE], ways, nodes)
    length = sum(distance(a,b) for a,b in zip(track, track[1:]))
    reverse_length = sum(distance(a,b) for a,b in zip(reverse, reverse[1:]))
    if not all(27500 < total < 29500 for total in (length, reverse_length)):
        raise ValueError(f'Implausible Airport Rail Link length: {length}, {reverse_length}')
    with pbf.open('rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    return {
        'source': {'relation': FORWARD, 'extractSha256': digest, 'lengthMeters': round(length, 2)},
        'track': track,
        'stations': [{'id': code, 'name': expected[code], 'vertex': vertex} for (code, _), vertex in zip(STATIONS, idx)],
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('pbf', type=Path, help='BBBike Bangkok OSM PBF')
    args.add_argument('-o', '--output', type=Path, default=Path('arl-alignment.json'))
    conf = args.parse_args()
    result = extract(conf.pbf)
    conf.output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f"{result['source']['lengthMeters']} m; {len(result['track'])} vertices; stops {[s['vertex'] for s in result['stations']]}")


if __name__ == '__main__':
    main()
