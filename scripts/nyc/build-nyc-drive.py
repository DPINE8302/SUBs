"""Produce a compact directed motor graph from the attributed NewYork OSM PBF."""
from collections import Counter
import gzip
import hashlib
import json
import re
import sys

import osmium

OUTER = (-74.040, 40.677, -73.915, 40.780)
PUBLIC = (-74.025, 40.691, -73.933, 40.762)
# Game reference speeds when OSM is missing a numeric limit, never a traffic feed.
SPEED = {'motorway':80,'motorway_link':45,'trunk':65,'trunk_link':40,'primary':48,
         'primary_link':32,'secondary':43,'secondary_link':28,'tertiary':36,
         'tertiary_link':25,'unclassified':30,'residential':25,'living_street':15,'service':15}
DENIED = {'no','private','customers','permit','destination','delivery','agricultural','forestry'}
EXCEPTIONS = {'motorcar','motor_vehicle','vehicle'}

def road_speed(tags, direction):
    value = tags.get('maxspeed:' + direction) or tags.get('maxspeed') or ''
    match = re.fullmatch(r'(\d+(?:\.\d+)?)(?:\s*(km/h|kph|mph))?', value.strip(), re.IGNORECASE)
    if match:
        kph = float(match[1]) * (1.609344 if (match[2] or '').lower() == 'mph' else 1)
        if 5 <= kph <= 130:
            return round(kph), True
    return SPEED[tags['highway']], False

class NewYork(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.vertices = {}
        self.ways = {}
        self.coords = []
        self.edges = []
        self.turns = []
        self.meta = Counter()

    def point(self, n):
        key = n.ref
        if key not in self.vertices:
            self.vertices[key] = len(self.coords)//2
            self.coords.extend((round(n.lon*1e5), round(n.lat*1e5)))
        return self.vertices[key]

    def way(self,w):
        t=w.tags
        kind=t.get('highway')
        access=t.get('motorcar') or t.get('motor_vehicle') or t.get('vehicle') or t.get('access')
        if kind not in SPEED or access in DENIED or t.get('area')=='yes' or t.get('construction') or t.get('proposed'):
            return
        if kind=='service' and t.get('service') in {'driveway','drive-through','parking_aisle','emergency_access'}:
            return
        # Reversible/alternating and conditional directions cannot be represented honestly in a static graph.
        oneway=t.get('oneway:motorcar') or t.get('oneway:motor_vehicle') or t.get('oneway')
        if oneway in {'reversible','alternating'} or t.get('oneway:conditional') or t.get('motorcar:conditional') or t.get('motor_vehicle:conditional') or t.get('access:conditional'):
            self.meta['conditionalWaysOmitted']+=1
            return
        mask=3
        if oneway=='-1': mask=2
        elif oneway in {'yes','1','true'} or (oneway is None and (kind=='motorway' or t.get('junction')=='roundabout')): mask=1
        forward=t.get('motorcar:forward') or t.get('motor_vehicle:forward') or t.get('vehicle:forward')
        backward=t.get('motorcar:backward') or t.get('motor_vehicle:backward') or t.get('vehicle:backward')
        if forward in DENIED:mask &=~1
        if backward in DENIED:mask &=~2
        if not mask:return
        v1,tag1=road_speed(t,'forward');v2,tag2=road_speed(t,'backward')
        lowerx,lowery,upperx,uppery=OUTER
        prev=None;way=None
        for n in w.nodes:
            if not n.location.valid() or not(lowerx<=n.lon<=upperx and lowery<=n.lat<=uppery):
                prev=None
                continue
            if prev is not None and prev.ref!=n.ref:
                if way is None:way=len(self.ways);self.ways[w.id]=way
                self.edges.extend((self.point(prev),self.point(n),way,v1 if mask&1 else 0,v2 if mask&2 else 0))
                self.meta['taggedDirectionEdges']+=int(bool(mask&1) and tag1)+int(bool(mask&2) and tag2)
                self.meta['directionEdges']+=int(bool(mask&1))+int(bool(mask&2))
            prev=n

    def relation(self,r):
        t=r.tags
        if t.get('type')!='restriction':return
        if EXCEPTIONS.intersection(re.split(r'[;,\s]+',t.get('except') or '')):return
        rule=t.get('restriction:motorcar') or t.get('restriction:motor_vehicle') or t.get('restriction')
        if not rule or not (rule.startswith('no_') or rule.startswith('only_')):return
        src=[m.ref for m in r.members if m.type=='w' and m.role=='from' and m.ref in self.ways]
        dst=[m.ref for m in r.members if m.type=='w' and m.role=='to' and m.ref in self.ways]
        if not src or not dst:return
        via=[m for m in r.members if m.role=='via']
        if len(via)!=1 or via[0].type!='n':
            self.meta['unsupportedViaWayOrComplex']+=1
            return
        key=via[0].ref
        if key not in self.vertices:return
        if t.get('restriction:conditional') or t.get('restriction:motorcar:conditional'):
            # Do not silently claim that a static rule describes all hours.
            self.meta['unsupportedConditionalTurns']+=1
            return
        if rule=='no_u_turn' and any(a==b for a in src for b in dst):
            self.meta['sameWayUTurnRulesSeparate']+=1
            # Code 2 denotes return to the incoming node, not straight continuation.
            flag=2
        else:flag=int(rule.startswith('only_'))
        for a in src:
            for b in dst:self.turns.extend((self.vertices[key],self.ways[a],self.ways[b],flag))

if __name__=='__main__':
    source,target=sys.argv[1:]
    h=NewYork()
    h.apply_file(source,locations=True,idx='flex_mem')
    with open(source,'rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
    meta={'format':1,'bounds':PUBLIC,'longitudeMeters':84100,'outerBounds':OUTER,'source':'https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf',
          'sha256':sha,'license':'https://www.openstreetmap.org/copyright','vertices':len(h.coords)//2,
          'ways':len(h.ways),'segments':len(h.edges)//5,'turnRules':len(h.turns)//4,**h.meta}
    assert meta['vertices']>5000 and meta['turnRules']>0
    with open(target,'wb') as f:f.write(gzip.compress(json.dumps([meta,h.coords,h.edges,h.turns],separators=(',',':')).encode(),mtime=0))
    print(json.dumps(meta,indent=2))
