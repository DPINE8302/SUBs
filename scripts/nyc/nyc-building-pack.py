#!/usr/bin/env python3
"""Offline NYC OTI buildings for a bounded lower-Manhattan / Brooklyn game map.
Standard library only. Source response is cached outside the published game.
Usage: python scripts/nyc/nyc-building-pack.py /tmp/nyc-building-cache assets/cities/NYC
"""
import argparse,concurrent.futures,gzip,hashlib,json,math,pathlib,time,urllib.parse,urllib.request
SRC='https://data.cityofnewyork.us/resource/5zhs-2jue.geojson'
META='https://github.com/CityOfNewYork/nyc-geo-metadata/blob/master/Metadata/Metadata_BuildingFootprints.md'
# Names correspond to display geography; each polygon is kept whole rather than cut at the window.
WINDOWS={
 'financial-district':[-74.017,40.699,-74.001,40.714],
 'civic-center':[-74.013,40.714,-73.989,40.728],
 'downtown-brooklyn':[-74.001,40.681,-73.974,40.705],
 'union-square':[-74.004,40.728,-73.972,40.746],
 'lower-east-side':[-73.989,40.712,-73.969,40.728],
 'bedford':[-73.970,40.704,-73.945,40.724],
 'grand-central':[-73.991,40.746,-73.966,40.758],
}
def query(b):
 w,s,e,n=b
 poly=f'POLYGON (({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))'
 return SRC+'?'+urllib.parse.urlencode({'$select':'doitt_id,height_roof,ground_elevation,feature_code,the_geom','$where':f"intersects(the_geom, '{poly}')",'$limit':'50000','$order':'doitt_id'})
def dm(ft,roof):
 if ft is None:return None
 v=float(ft)
 # Roof <= 0 is not a reported above-ground height. Ground can be negative or zero (NAVD88).
 return round(v*.3048*10) if math.isfinite(v) and (not roof or v>0) else None
def encode_ring(r,ox,oy):
 pts=[]
 for pos in r:
  x,y=pos[:2]; p=(round(x*1e6)-ox,round(y*1e6)-oy)
  if not pts or pts[-1]!=p:pts.append(p)
 if len(pts)>1 and pts[-1]==pts[0]:pts.pop()
 if len(set(pts))<3:return None
 # Exact positions within 0.1m quantization are retained; no simplification.
 xy=[];last=(0,0)
 for p in pts:
  xy.extend([p[0]-last[0],p[1]-last[1]]);last=p
 return xy
def pack(key,cache,out):
 bbox=WINDOWS[key];url=query(bbox); path=cache/(key+'.geojson')
 if not path.exists():
  for attempt in range(3):
   try:
    rq=urllib.request.Request(url,headers={'User-Agent':'Metro-Atlas-OpenData/1.0'})
    with urllib.request.urlopen(rq,timeout=75) as r:src=r.read()
    if not json.loads(src).get('features'):raise ValueError(key+' no source data')
    path.write_bytes(src);break
   except Exception:
    if attempt==2:raise
    time.sleep(2**attempt)
 raw=path.read_bytes();features=json.loads(raw)['features']
 if not features or len(features)>=50000:raise ValueError('Zero rows or pagination required: '+key)
 ox,oy=[round(v*1e6) for v in bbox[:2]];rows=[];skipped=0;seen=set()
 for f in features:
  p=f['properties'];obj=int(p['doitt_id'])
  if obj in seen:raise ValueError('Unexpected duplicate DOI record ID')
  seen.add(obj)
  if int(p.get('feature_code','0'))==1003 or not f.get('geometry'):skipped+=1;continue
  g=f['geometry']; polys=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']] if g['type']=='Polygon' else []
  allrings=[]
  for poly in polys:
   rings=[encode_ring(r,ox,oy) for r in poly]
   if rings and rings[0]:allrings.append([ring for ring in rings if ring])
  if not allrings: skipped+=1;continue
  rows.append([obj,dm(p.get('height_roof'),True),dm(p.get('ground_elevation'),False),allrings])
 rows.sort(key=lambda r:r[0])
 fp={'v':1,'origin':[ox,oy],'rows':rows}
 content=json.dumps(fp,separators=(',',':')).encode()
 b=gzip.compress(content,compresslevel=9,mtime=0)
 target=out/('nyc-building-'+key+'.json.gz');target.write_bytes(b)
 manifest={'name':key,'bbox':bbox,'file':target.name,'count':len(rows),'heights':sum(r[1] is not None for r in rows),'sourceRecords':len(features),'omitted':skipped,'bytes':len(b),'sourceSha256':hashlib.sha256(raw).hexdigest(),'gzipSha256':hashlib.sha256(b).hexdigest(),'query':url}
 print(key,manifest['count'],'rows;',manifest['heights'],'heights;',len(b),'bytes',flush=True)
 return manifest
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('cache',type=pathlib.Path);ap.add_argument('out',type=pathlib.Path);a=ap.parse_args()
 a.cache.mkdir(exist_ok=True,parents=True);a.out.mkdir(exist_ok=True,parents=True)
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:tiles=list(pool.map(lambda k:pack(k,a.cache,a.out),WINDOWS))
 d={'v':1,'attribution':'NYC Office of Technology and Innovation · NYC Open Data','dataset':'https://data.cityofnewyork.us/d/5zhs-2jue','metadata':META,'terms':'https://www.nyc.gov/home/terms-of-use.page','height':'NYC-reported roof above ground, feet converted to decimetres, missing or <=0 retained as unknown','ground':'NYC-reported ground elevation, feet converted to decimetres; datum varies, often NAVD88','tunnelDepth':'not surveyed by this dataset','tiles':tiles}
 (a.out/'nyc-building-manifest.json').write_text(json.dumps(d,indent=2)+'\n')
