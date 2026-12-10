#!/usr/bin/env python3
"""Extract real overview road and canal centerlines east of the central atlas."""
import json
import sys
from collections import defaultdict
import osmium

WEST, SOUTH, EAST, NORTH = 100.562, 13.65, 100.82, 13.833
ROADS = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary'}
WATER = {'river', 'canal'}

class Overview(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.lines = defaultdict(list)

    def way(self, way):
        road, water = way.tags.get('highway'), way.tags.get('waterway')
        kind = 'canals' if water in WATER and way.tags.get('tunnel') != 'culvert' else 'arterials' if road in ROADS else None
        if not kind:
            return
        span = []
        for p in way.nodes:
            if p.location.valid() and WEST <= p.lon <= EAST and SOUTH <= p.lat <= NORTH:
                xy = [round((p.lon - 100.45) * 1e5), round((p.lat - 13.7) * 1e5)]
                if not span or span[-1] != xy:
                    span.append(xy)
            else:
                if len(span) >= 2:
                    self.lines[kind].append(span)
                span = []
        if len(span) >= 2:
            self.lines[kind].append(span)

handler = Overview()
handler.apply_file(sys.argv[1], locations=True)
output = {key: handler.lines[key] for key in ('arterials', 'canals')}
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    json.dump(output, f, separators=(',', ':'))
print({key: len(lines) for key, lines in output.items()})
