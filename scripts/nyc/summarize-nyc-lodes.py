"""Validate and aggregate US Census LODES primary-job records for all five NYC boroughs."""
from collections import Counter
import csv
import gzip
import hashlib
import json
import sys

boroughs={'36005':'Bronx','36047':'Brooklyn','36061':'Manhattan','36081':'Queens','36085':'Staten Island'}
source,target=sys.argv[1:]
matrix={a:{b:0 for b in boroughs} for a in boroughs}
tracts=Counter()
ins=Counter();outs=Counter()
rows=jobs=0
with gzip.open(source,'rt',newline='') as f:
    rd=csv.DictReader(f)
    assert {'h_geocode','w_geocode','S000'}.issubset(rd.fieldnames)
    for x in rd:
        h,w=x['h_geocode'],x['w_geocode']
        home,work=h[:5],w[:5]
        if home not in boroughs and work not in boroughs:continue
        n=int(x['S000'])
        assert len(h)==len(w)==15 and n>=0
        if home in boroughs and work in boroughs:
            matrix[home][work]+=n
            tracts[(h[:11],w[:11])]+=n
            rows+=1
            jobs+=n
        elif work in boroughs:ins[work]+=n
        elif home in boroughs:outs[home]+=n
assert jobs==sum(sum(x.values()) for x in matrix.values())==sum(tracts.values()) and rows>100_000
with open(source,'rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
pack={'metadata':{'source':'https://lehd.ces.census.gov/data/lodes/LODES8/ny/od/ny_od_main_JT01_2024.csv.gz',
    'archiveSha256':sha,'year':2024,'scope':'Within NY state main file; NYC borough-to-borough and NYC tract-to-tract primary job counts, home to workplace; excludes cross-state pairs and is not subway ridership.',
    'city':'New York City','rawNYCInternalPairs':rows,'internalPrimaryJobs':jobs},
    'boroughs':boroughs,'boroughMatrix':matrix,'otherNYStateInbound':ins,'otherNYStateOutbound':outs}
with open(target,'w',encoding='utf-8') as f:json.dump(pack,f,indent=2)
print(json.dumps(pack['metadata'],indent=2))
