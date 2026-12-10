#!/usr/bin/env python3
"""Extract a bounded, unioned surface-water mask from the pinned Bangkok OSM PBF."""
import argparse, hashlib, json, pathlib
import osmium
import shapely
from shapely.geometry import box
from shapely.errors import GEOSException

BOUNDS=(100.48,13.722,100.55,13.76)
PBF_SHA='bced586c2d5a9270b6673a6d0619809664c87dbb7e058c3eb23b77e996ae4367'
SCALE=10**6
SOURCE='https://download.bbbike.org/osm/bbbike/Bangkok/Bangkok.osm.pbf'

def area_parts(shape):
    if shape.is_empty: return
    if shape.geom_type=='Polygon': yield shape
    elif hasattr(shape,'geoms'):
        for child in shape.geoms: yield from area_parts(child)

def extract(path):
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    if digest!=PBF_SHA: raise ValueError('Re-baseline source and landmarks before using a changed extract')
    fac=osmium.geom.WKBFactory()
    bbox=box(*BOUNDS)
    parts=[];refs=[];failed=0
    for item in osmium.FileProcessor(str(path)).with_areas():
        if not isinstance(item,osmium.osm.Area): continue
        tags=item.tags
        if tags.get('natural')!='water' and tags.get('waterway')!='riverbank': continue
        if tags.get('covered')=='yes' or tags.get('location')=='underground' or tags.get('tunnel') not in (None,'no'):continue
        try:
            g=shapely.from_wkb(bytes.fromhex(fac.create_multipolygon(item)))
            if not bbox.intersects(g): continue
            if not g.is_valid: g=shapely.make_valid(g)
            clipped=list(area_parts(g.intersection(bbox)))
            if not clipped:continue
            parts.extend(clipped)
            refs.append(('w' if item.from_way() else 'r')+str(item.orig_id()))
        except (RuntimeError,GEOSException):failed+=1
    if not parts: raise ValueError('Zero clipped water polygons')
    merged=shapely.normalize(shapely.set_precision(shapely.union_all(parts),1./SCALE))
    rings=[]
    ox,oy=[round(v*SCALE) for v in BOUNDS[:2]]
    def encode(ring):
        return [[round(x*SCALE)-ox,round(y*SCALE)-oy] for x,y in ring.coords[:-1]]
    for p in area_parts(merged):
        outer=encode(p.exterior)
        holes=[encode(r) for r in p.interiors]
        rings.append([outer,*holes])
    return dict(meta=dict(bbox=BOUNDS,originE6=[ox,oy],source=SOURCE,sha256=digest,
        license='ODbL-1.0',attribution='© OpenStreetMap contributors',osmMistypedOrUnassembledAreasNotGuaranteed=True,
        sourceIds=sorted(set(refs)),skippedInvalidInExtract=failed),polygons=rings)

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('pbf',type=pathlib.Path);ap.add_argument('out',type=pathlib.Path);a=ap.parse_args()
    data=extract(a.pbf);a.out.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n')
    print(len(data['meta']['sourceIds']),'source objects;',len(data['polygons']),'water polygons;',a.out.stat().st_size,'bytes')
