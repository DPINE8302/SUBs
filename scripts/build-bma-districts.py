"""Usage: python scripts/build-bma-districts.py district.json bma-2025-registered-thai.json assets/bma-2025-districts.json
Requires pyproj and shapely. Source and license in BANGKOK-DATA.md.
"""
import json
import sys
from pyproj import Transformer
from shapely.geometry import shape, mapping
from shapely.ops import transform
from shapely.validation import make_valid

with open(sys.argv[1],encoding='utf-8') as f:
    boundaries=json.load(f)
with open(sys.argv[2],encoding='utf-8') as f:
    population=dict(json.load(f))
assert len(population)==50 and sum(population.values())==5_319_580
assert boundaries['crs']['properties']['name'].endswith('EPSG::32647')
transformer=Transformer.from_crs(32647,4326,always_xy=True)
def coordinates(value):
    if isinstance(value[0],(float,int)):
        return [round(v,5) for v in value]
    return [coordinates(v) for v in value]
districts=[]
for f in boundaries['features']:
    p=f['properties']
    thai=p['dname'].removeprefix('เขต').replace('ราษฏร์','ราษฎร์')
    geo=make_valid(shape(f['geometry']))
    if geo.geom_type=='GeometryCollection':
        polys=[g for g in geo.geoms if g.geom_type in ('Polygon','MultiPolygon')]
        from shapely.ops import unary_union
        geo=unary_union(polys)
    simplified=transform(transformer.transform,geo.simplify(24,preserve_topology=True))
    assert simplified.geom_type in ('Polygon','MultiPolygon') and simplified.is_valid
    west,south,east,north=simplified.bounds
    assert 100.2<west<east<101.2 and 13.3<south<north<14.2
    rings=mapping(simplified)['coordinates']
    if simplified.geom_type=='Polygon':rings=[rings]
    english={'1007':'Pathum Wan','1039':'Watthana','1032':'Prawet','1034':'Suan Luang','1012':'Yan Nawa',
             '1015':'Thon Buri','1031':'Bang Kho Laem','1021':'Bang Khun Thian','1049':'Thung Khru'}.get(p['dcode'],p['dname_e'])
    districts.append([p['dcode'],thai,english,population.pop(thai),round(geo.area/1e6,3),
                      [round(v,5) for v in [west,south,east,north]],coordinates(rings)])
assert not population and len(districts)==len({d[0] for d in districts})==50
with open(sys.argv[3],'w',encoding='utf-8') as f:
    json.dump(sorted(districts),f,ensure_ascii=False,separators=(',',':'))
    f.write('\n')
