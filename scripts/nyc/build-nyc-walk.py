"""Build the local ODbL graph from a BBBike NewYork .osm.pbf. Requires osmium."""
import gzip, hashlib, json, sys
import osmium

# Outer bounds intentionally leave margin around the public routing coverage.
BOUNDS=[-74.040,40.677,-73.915,40.780]
PUBLIC=[-74.025,40.691,-73.933,40.762]
ALLOWED={'footway','pedestrian','steps','path','living_street','residential','service','unclassified','tertiary','tertiary_link','secondary','secondary_link','primary','primary_link','track','corridor'}
DENY={'no','private','customers','permit','destination','use_sidepath','discouraged','dismount'}
YES={'yes','designated','official','permissive'}
class Graph(osmium.SimpleHandler):
    def __init__(self):
        super().__init__();self.idx={};self.coords=[];self.edges=[];self.ways=0
    def vertex(self,n):
        if n.ref not in self.idx:
            self.idx[n.ref]=len(self.coords)//2
            self.coords+=round(n.lon*1e5),round(n.lat*1e5)
        return self.idx[n.ref]
    def way(self,w):
        t=w.tags;kind=t.get('highway');foot=t.get('foot')
        if kind not in ALLOWED and not(kind=='cycleway' and foot in YES):return
        if foot in DENY or t.get('access') in DENY and foot not in YES:return
        if t.get('area')=='yes' or t.get('construction') or t.get('proposed') or t.get('indoor')=='yes':return
        east=t.get('foot:forward');west=t.get('foot:backward');one=t.get('oneway:foot')
        forward=east not in DENY and one!='-1'
        backward=west not in DENY and one not in ('yes','1','true')
        if not (forward or backward):return
        prev=None;used=False
        for n in w.nodes:
            if not n.location.valid() or not (BOUNDS[0]<=n.lon<=BOUNDS[2] and BOUNDS[1]<=n.lat<=BOUNDS[3]):
                prev=None;continue
            if prev is not None and prev.ref!=n.ref:
                self.edges+=self.vertex(prev),self.vertex(n),int(forward)+2*int(backward)
                used=True
            prev=n
        self.ways+=used
source=sys.argv[1]; target=sys.argv[2]
g=Graph();g.apply_file(source,locations=True,idx='flex_mem')
assert len(g.coords)>1500 and len(g.edges)>1500
meta={'bounds':PUBLIC,'longitudeMeters':84100,'extract':'https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf','sha256':hashlib.file_digest(open(source,'rb'),'sha256').hexdigest(),'ways':g.ways}
with open(target,'wb') as f:
    f.write(gzip.compress(json.dumps([meta,g.coords,g.edges],separators=(',',':')).encode(),compresslevel=9,mtime=0))
print(meta,len(g.coords)//2,'nodes',len(g.edges)//3,'edges')
