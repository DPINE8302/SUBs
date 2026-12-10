#!/usr/bin/env python3
"""Refresh the offline NYC park-property cartography. One bounded public SODA call.
Pass a cache file outside the repository and the path to the target gzip pack.
No geospatial dependencies; preserves inner rings/multipart topology.
"""
import gzip,hashlib,json,math,pathlib,sys,urllib.parse,urllib.request
BBOX=[-74.026,40.681,-73.932,40.763]
w,s,e,n=BBOX
poly=f'POLYGON (({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))'
src='https://data.cityofnewyork.us/resource/enfh-gkve.geojson?'+urllib.parse.urlencode({
 '$select':'gispropnum,signname,multipolygon','$where':f"intersects(multipolygon, '{poly}')",'$order':'gispropnum','$limit':10000})
def build(cache,out):
 if not cache.is_file():
  with urllib.request.urlopen(urllib.request.Request(src,headers={'User-Agent':'MetroAtlas offline cartographic build'}),timeout=45) as response:
   raw=response.read(); assert json.loads(raw).get('type')=='FeatureCollection';cache.write_bytes(raw)
 raw=cache.read_bytes();features=json.loads(raw)['features'];ox,oy=round(w*1e5),round(s*1e5)
 rings=[];names=set()
 for f in features:
  g=f['geometry'];geoms=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
  for polygon in geoms:
   encoded=[]
   for ring in polygon:
    pts=[]
    for lon,lat,*_ in ring:
     pos=[round(lon*1e5)-ox,round(lat*1e5)-oy]
     if not pts or pts[-1]!=pos:pts.append(pos)
    if len(pts)>3:
     encoded.append(pts)
   if encoded:rings.append(encoded)
  if f['properties'].get('signname'):names.add(f['properties']['signname'])
 assert len(features)>50 and len(rings)>=len(features)*.9
 payload={'meta':{'attribution':'NYC Department of Parks & Recreation · Parks Properties','dataset':'https://data.cityofnewyork.us/d/enfh-gkve',
 'scope':'City park property, not a survey of vegetation or publicly accessible greenery.','query':src,'originE5':[ox,oy],'bbox':BBOX,
 'records':len(features),'rawSha256':hashlib.sha256(raw).hexdigest()},'polygons':rings}
 out.write_bytes(gzip.compress(json.dumps(payload,separators=(',',':')).encode(),compresslevel=9,mtime=0))
 print(len(features),'city records;',len(rings),'polygons;',len(names),'named properties;',out.stat().st_size,'bytes')
if __name__=='__main__':build(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]))
