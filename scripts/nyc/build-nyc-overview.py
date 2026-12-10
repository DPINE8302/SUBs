"""Small valid offline NYC atlas from official street and hydrography resources."""
import gzip
import hashlib
import json
import pathlib
import sys
import urllib.parse
import urllib.request

from shapely import make_valid, normalize, set_precision, union_all
from shapely.geometry import box, shape

B=(-74.065,40.645,-73.905,40.800)
bbox=box(*B)
# Map data output uses absolute e5 quantization relative to this local point.
ox,oy=round(B[0]*1e5),round(B[1]*1e5)
boundary=bbox.wkt
main=['Broadway','West Side Hwy','Fdr Dr','Brooklyn Bridge','Manhattan Bridge','Williamsburg Bridge','Canal St','Delancey St','E 14 St','W 14 St','Flatbush Ave','Atlantic Ave']
def obtain(resource,select,limit,output):
    order='objectid' if resource=='inkn-q76z' else ':id'
    url='https://data.cityofnewyork.us/resource/'+resource+'.geojson?'+urllib.parse.urlencode({
        '$select':select,'$where':"intersects(the_geom, '"+boundary+"')",'$limit':limit,'$order':order})
    p=pathlib.Path(output)
    if not p.exists():
        with urllib.request.urlopen(url,timeout=45) as r:p.write_bytes(r.read())
    features=json.loads(p.read_bytes())['features']
    assert len(features)<limit,(resource,'pagination required')
    return features,url,hashlib.sha256(p.read_bytes()).hexdigest()
def walk(g,typ):
    if g.is_empty:return
    if g.geom_type==typ:yield g
    elif hasattr(g,'geoms'):
        for part in g.geoms:yield from walk(part,typ)
def coords(c):
    out=[]
    for x,y in c:
        p=[round(x*1e5)-ox,round(y*1e5)-oy]
        if not out or out[-1]!=p:out.append(p)
    return out
roads,rurl,rsha=obtain('inkn-q76z','the_geom,objectid,full_street_name,rw_type,nonped,trafdir',50000,sys.argv[1])
water,wurl,wsha=obtain('pjs3-c3z5','name,source_id,the_geom',1000,sys.argv[2])
out={'road':[],'minor':[],'water':[],'park':[]}
for f in roads:
    p=f['properties'];k=p.get('rw_type')
    if not f['geometry'] or k not in {'1','2','3','4','6'}:continue
    name=p.get('full_street_name') or ''
    layer='road' if k in {'2','3'} or name.casefold() in (s.casefold() for s in main) else 'minor'
    for g in walk(shape(f['geometry']).intersection(bbox).simplify(0.000012),'LineString'):
        points=coords(g.coords)
        if len(points)>1:out[layer].append(points)
present=[]
for f in water:
    if not f['geometry']:continue
    g=shape(f['geometry']);g=make_valid(g) if not g.is_valid else g
    present.extend(walk(g.intersection(bbox),'Polygon'))
for g in walk(normalize(set_precision(union_all(present),.00001)),'Polygon'):
    for ring in [g.exterior,*g.interiors]:
        points=coords(ring.coords)
        if len(points)>3:out['water'].append(points)
assert len(out['road'])>200 and len(out['minor'])>3000 and out['water']
out['meta']={'city':'New York','bbox':B,'originE5':[ox,oy],'sourceAttribution':'NYC Office of Technology and Innovation · NYC Open Data',
             'queryRoads':rurl,'shaRoads':rsha,'queryWater':wurl,'shaWater':wsha,'purpose':'Offline map display; no claim that these segments are an independently connected driving graph.'}
with open(sys.argv[3],'wb') as f:f.write(gzip.compress(json.dumps(out,separators=(',',':')).encode(),mtime=0))
print({k:len(out[k]) for k in ('road','minor','water')})
