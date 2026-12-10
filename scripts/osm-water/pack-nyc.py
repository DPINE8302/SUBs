"""Pack Lower Manhattan open water, from OTI's dated public hydrography polygons."""
import argparse,hashlib,json,pathlib,urllib.parse
import shapely
from shapely.geometry import shape,box
B=(-74.016,40.700,-73.985,40.724)
URL='https://data.cityofnewyork.us/Environment/NYC-Planimetric-Database-Hydrography/pjs3-c3z5'
QUERY='https://data.cityofnewyork.us/resource/pjs3-c3z5.geojson?'+urllib.parse.urlencode({
    '$select':'name,source_id,the_geom','$where':"intersects(the_geom, 'POLYGON ((-74.016 40.700,-73.985 40.700,-73.985 40.724,-74.016 40.724,-74.016 40.700))')",'$limit':'500'})
def polygons(g):
    if g.is_empty: return
    if g.geom_type=='Polygon':yield g
    elif hasattr(g,'geoms'):
        for sub in g.geoms:yield from polygons(sub)
def build(path):
    features=json.loads(path.read_bytes())['features']
    if len(features)>=500:raise ValueError('Paginate before publishing')
    ox,oy=[round(v*1e6) for v in B[:2]];parts=[];ids=[]
    def ring(r):return [[round(x*1e6)-ox,round(y*1e6)-oy] for x,y in list(r.coords)[:-1]]
    for f in features:
        g=shape(f['geometry']);g=shapely.make_valid(g) if not g.is_valid else g
        clipped=list(polygons(g.intersection(box(*B))))
        if clipped:parts.extend(clipped);ids.append(f['properties']['source_id'])
    merged=shapely.normalize(shapely.set_precision(shapely.union_all(parts),1.e-6))
    if not parts:raise ValueError('No polygons')
    return dict(meta=dict(city='NYC',bbox=B,originE6=[ox,oy],source=URL,query=QUERY,
      sourceContentSHA256=hashlib.sha256(path.read_bytes()).hexdigest(),sourceIds=sorted(set(ids)),
      attribution='NYC Office of Technology and Innovation · NYC Planimetric Database: Hydrography',
      terms='https://www.nyc.gov/home/terms-of-use.page',scope='Lower Manhattan / East River only'),
      polygons=[[ring(p.exterior),*[ring(r) for r in p.interiors]] for p in polygons(merged)])
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('geojson',type=pathlib.Path);ap.add_argument('output',type=pathlib.Path);a=ap.parse_args()
    out=build(a.geojson);a.output.write_text(json.dumps(out,separators=(',',':'),ensure_ascii=False)+'\n')
    print(len(out['polygons']),len(out['meta']['sourceIds']),a.output.stat().st_size)
