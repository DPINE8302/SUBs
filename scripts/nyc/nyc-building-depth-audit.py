"""Audit user-supplied MTA subway GTFS snapshot for vertical survey fields. No network.
This identifies what THIS feed can support. It does not rule out other future city engineering datasets.
"""
import argparse,csv,hashlib,io,json,pathlib,zipfile
def audit(source):
 raw=source.read_bytes()
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  def read(name):
   with z.open(name) as f: return next(csv.reader(io.TextIOWrapper(f,encoding='utf-8-sig')))
  geometries={f:read(f) for f in ('stops.txt','shapes.txt') if f in z.namelist()}
  if set(geometries)!={'stops.txt','shapes.txt'}:raise ValueError('Expected MTA GTFS stops and shapes')
  levelHeaders=read('levels.txt') if 'levels.txt' in z.namelist() else []
  with z.open('feed_info.txt') as f:
   info=next(csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig')))
  if not info.get('feed_version') or 'MTA' not in info.get('feed_publisher_name',''):raise ValueError('Expected MTA feed metadata')
  # Any unexpected depth/elevation field needs manual validation of its units/datum and semantics;
  # platform elevation, level_index and tunnel clearance/foundation depth are not interchangeable.
  if any(any(term in field.lower() for term in ('depth','elevat','altitude')) for cols in [*geometries.values(),levelHeaders] for field in cols):
   raise ValueError('A vertical field exists: review before publishing any tunnel-depth claims')
  return dict(source='https://www.mta.info/developers',feedVersion=info['feed_version'],sourceSHA256=hashlib.sha256(raw).hexdigest(),
    schema=geometries,levels=levelHeaders,conclusion='The published rail positions in this sample do not include a tunnel depth; no building footprint in this pack is assigned a numerical minimum tunnel depth.')
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('gtfs',type=pathlib.Path);ap.add_argument('out',type=pathlib.Path);a=ap.parse_args()
 a.out.write_text(json.dumps(audit(a.gtfs),indent=2)+'\n')
