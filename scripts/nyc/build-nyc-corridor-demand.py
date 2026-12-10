"""Join Census 2024 NYC primary-job pairs to 2024 TIGER tract interior points."""
import csv
import gzip
import hashlib
import json
import math
import struct
import sys
import zipfile
from collections import Counter

*corridors,lodes,tiger,target=sys.argv[1:]
assert corridors, 'Supply one or more corridor JSON files before LODES, TIGER, and output'
stations=[s['gtfsStop'] for source in corridors for s in json.load(open(source))['stations']]

def dbf(z,f):
    record=z.read(f)
    count,header,record_size=struct.unpack_from('<IHH',record,4)
    fields=[]
    offset=1
    for i in range(32,header-1,32):
        name=record[i:i+11].split(b'\0')[0].decode('ascii')
        size=record[i+16]
        fields.append((name,offset,size));offset+=size
    assert offset==record_size
    wanted={'GEOID','COUNTYFP','INTPTLAT','INTPTLON'}
    for i in range(count):
        base=header+i*record_size
        if record[base]==42:continue
        yield {name:record[base+offset:base+offset+size].decode('ascii').strip()
            for name,offset,size in fields if name in wanted}

def meters(a,b):
    return math.hypot((a[0]-b[0])*84100,(a[1]-b[1])*111100)
radius=2400
boroughs={'005','047','061','081','085'}
tracts={}
with zipfile.ZipFile(tiger) as z:
    for r in dbf(z,next(n for n in z.namelist() if n.endswith('.dbf'))):
        if r['COUNTYFP'] not in boroughs:continue
        coords=[float(r['INTPTLON']),float(r['INTPTLAT'])]
        if min(meters(coords,s) for s in stations)>radius:continue
        assert len(r['GEOID'])==11 and r['GEOID'] not in tracts
        tracts[r['GEOID']]=coords
assert 10<len(tracts)<250
pairs=Counter()
block_pairs=0
with gzip.open(lodes,'rt',newline='') as f:
    for r in csv.DictReader(f):
        home=r['h_geocode'][:11];work=r['w_geocode'][:11]
        if home not in tracts or work not in tracts:continue
        n=int(r['S000'])
        assert n>=0
        pairs[(home,work)]+=n
        block_pairs+=1
tracts={g:tracts[g] for g in sorted({x for k in pairs for x in k})}
ids={g:i for i,g in enumerate(tracts)}
jobs=sum(pairs.values()); assert jobs>10_000
assert len(pairs)>500
def sha(path):
    with open(path,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
pack={'meta':{'year':2024,'radiusMeters':radius,'city':'New York','sourceJobs':'https://lehd.ces.census.gov/data/lodes/LODES8/ny/od/ny_od_main_JT01_2024.csv.gz',
    'sourceTracts':'https://www2.census.gov/geo/tiger/TIGER2024/TRACT/tl_2024_36_tract.zip','jobsSha256':sha(lodes),'tractSha256':sha(tiger),
    'originDestination':'Census primary-job counts by home/work tract with both tract interior points within range of the seed corridor. Not observed subway journeys, rider identities, nor precise block coordinate or actual trip times.',
    'tracts':len(tracts),'pairs':len(pairs),'primaryJobs':jobs,'rawBlockPairRows':block_pairs},
    'tracts':[[id,*p] for id,p in tracts.items()],
    'jobs':[[ids[a],ids[b],n] for (a,b),n in sorted(pairs.items()) if n>0]}
assert sum(row[-1] for row in pack['jobs'])==jobs
with open(target,'wb') as f:f.write(gzip.compress(json.dumps(pack,separators=(',',':')).encode(),mtime=0))
print(json.dumps(pack['meta'],indent=2))
