"""Encode walking pack as streamable delta ZigZag varints, without dropping nodes."""
import gzip
import json
import struct
import sys
with gzip.open(sys.argv[1],'rt') as f:
    metadata,coordinates,edges=json.load(f)
meta=json.dumps(metadata,separators=(',',':')).encode()
out=bytearray(b'WGF1'+struct.pack('<III',len(meta),len(coordinates),len(edges))+meta)
def encode(values,stride):
    previous=[0]*stride
    for i,v in enumerate(values):
        field=i%stride
        delta=v-previous[field]
        previous[field]=v
        n=2*delta if delta>=0 else -2*delta-1
        while n>=128:
            out.append((n&127)|128)
            n>>=7
        out.append(n)
encode(coordinates,2)
encode(edges,3)
with open(sys.argv[2],'wb') as f:
    f.write(gzip.compress(out,mtime=0))
