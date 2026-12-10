"""Build two bounded groups of AM subway timetables from the published MTA GTFS zip.
Uses every trip qualifying on the service date, not a handpicked shape/direction.
Python standard library only. Re-running with the same feed is byte-deterministic.
"""
import argparse, collections, csv, datetime, gzip, hashlib, io, json, math, pathlib, zipfile
CONFIG={
 'lexington-brooklyn':{'4':('631','250'),'5':('631','247')},
 'broadway-brooklyn':{'N':('R17','R36'),'Q':('R17','D26')}
}
EXISTING={'L01','L02','L03','L05','L06','L08',*[str(i) for i in range(631,641)]}
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def clock(s):
 h,m,x=map(int,s.split(':'))
 if not(0<=m<60 and 0<=x<60 and h>=0):raise ValueError(s)
 return h*3600+m*60+x
def xy(p):return p[0]*84300.,p[1]*111200.
def project(p,a,b):
 # local projection onto the XY of a supplied GTFS shape, not an invented alignment.
 px,py=xy(p);ax,ay=xy(a);bx,by=xy(b);dx,dy=bx-ax,by-ay
 t=max(0,min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy))) if dx or dy else 0
 return math.hypot(px-ax-t*dx,py-ay-t*dy),t,[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]
def anchored(track,points):
 anchors=[]
 for key,point in points:
  d,i,t,q=min((d,i,t,q) for i,(a,b) in enumerate(zip(track,track[1:])) for d,t,q in [project(point,a,b)])
  if d>180:raise ValueError(('Unexpected stop offset',key,d))
  if anchors and i+t<=anchors[-1][0]:raise ValueError(('non-monotonic shape',key))
  anchors.append((i+t,key,q,d))
 ordered=sorted([(i,p,None) for i,p in enumerate(track) if anchors[0][0]<i<anchors[-1][0]]+
                [(i,p,(key,round(d,1))) for i,key,p,d in anchors],key=lambda v:v[0])
 coords=[];indices=[];offset=[]
 for _,p,h in ordered:
  raw=[round(x*1e6) for x in p]
  if not coords or raw!=coords[-1]:coords.append(raw)
  if h:indices.append(len(coords)-1);offset.append(h[1])
 meters=sum(math.dist(xy([p[0]/1e6,p[1]/1e6]),xy([q[0]/1e6,q[1]/1e6])) for p,q in zip(coords,coords[1:]))
 deltas=[];x=y=0
 for a,b in coords:deltas.extend([a-x,b-y]);x,y=a,b
 return deltas,indices,offset,round(meters)
def run(src,out,date):
 day=datetime.datetime.strptime(date,'%Y%m%d').strftime('%A').lower()
 with zipfile.ZipFile(src) as z:
  def read(n):
   with z.open(n+'.txt') as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig',newline=''))
  active={r['service_id'] for r in read('calendar') if r[day]=='1' and r['start_date']<=date<=r['end_date']}
  for r in read('calendar_dates'):
   if r['date']==date:
    if r['exception_type']=='1':active.add(r['service_id'])
    if r['exception_type']=='2':active.discard(r['service_id'])
  if not active:raise ValueError('No service on supplied date')
  feed=next(read('feed_info'));stops={s['stop_id']:s for s in read('stops')}
  wanted={r:v for cfg in CONFIG.values() for r,v in cfg.items()}
  trips={r['trip_id']:r for r in read('trips') if r['route_id'] in wanted and r['service_id'] in active}
  calls=collections.defaultdict(list)
  for s in read('stop_times'):
   if s['trip_id'] in trips:calls[s['trip_id']].append((int(s['stop_sequence']),s['stop_id'],clock(s['arrival_time']),clock(s['departure_time'])))
  allShapes=collections.defaultdict(list)
  for s in read('shapes'):allShapes[s['shape_id']].append((int(s['shape_pt_sequence']),[float(s['shape_pt_lon']),float(s['shape_pt_lat'])]))
  names={r['route_id']:{'name':r['route_long_name'],'color':'#'+r['route_color']} for r in read('routes') if r['route_id'] in wanted}
  transfers=list(read('transfers'))
  rawsha=sha(src);allserved=set();packs={}
  for group,config in CONFIG.items():
   patternMap={};folded=collections.defaultdict(set);patterns=[];trains=[];served=set();platforms=set()
   for tid,rows in sorted(calls.items()):
    t=trips[tid];rid=t['route_id']
    if rid not in config:continue
    rows.sort();parents=[stops[x[1]]['parent_station'] for x in rows];a,b=config[rid]
    if a not in parents or b not in parents:continue
    if parents.count(a)!=1 or parents.count(b)!=1:raise ValueError('Ambiguous loop')
    lo,hi=sorted([parents.index(a),parents.index(b)]);local=rows[lo:hi+1]
    if not 7*3600<=local[0][3]<9*3600:continue
    served.update(parents[lo:hi+1]);platformIDs=tuple(c[1] for c in local);platforms.update(platformIDs)
    # Same line can have different geometry and different calling patterns on the same morning.
    k=(rid,int(t['direction_id']),t['shape_id'],platformIDs)
    if k not in patternMap:
     track=[p for _,p in sorted(allShapes[t['shape_id']])]
     if len(track)<2:raise ValueError('Missing official geometry '+t['shape_id'])
     positions=[(pid,[float(stops[pid]['stop_lon']),float(stops[pid]['stop_lat'])]) for pid in platformIDs]
     coords,indices,offset,meters=anchored(track,positions)
     # Geometry strictly identical within the clipped window is shared; keep all source shape IDs in metadata.
     fingerprint=(rid,k[1],platformIDs,tuple(coords),tuple(indices))
     pi=next((v for ek,v in patternMap.items() if v in folded[fingerprint]),None)
     if pi is None:
      pi=len(patterns);patterns.append(dict(route=rid,direction=k[1],shapeIds=[k[2]],platforms=platformIDs,xyE6=coords,stopVertices=indices,stopOffsetM=offset,lengthM=meters));folded[fingerprint].add(pi)
     elif k[2] not in patterns[pi]['shapeIds']:patterns[pi]['shapeIds'].append(k[2])
     patternMap[k]=pi
    pi=patternMap[k]
    start=local[0][3];callsSec=[n-start for row in local for n in row[2:]]
    if any(b<a for a,b in zip(callsSec,callsSec[1:])):raise ValueError('Non-monotonic timetable '+tid)
    trains.append({'id':tid,'pattern':pi,'shape':t['shape_id'],'heads':t['trip_headsign'],'start':start,'callsDeltaS':callsSec})
   trains.sort(key=lambda t:(t['start'],t['id']))
   grouppack={'v':1,'id':group,'source':{'publisher':feed['feed_publisher_name'],'url':'https://www.mta.info/developers','feedVersion':feed['feed_version'],
     'archiveSHA256':rawsha,'localDate':date,'timeZone':'America/New_York','serviceIds':sorted(active),'entrySeconds':[25200,32400]},
     'routes':{k:names[k] for k in config},
     'stations':{s:[stops[s]['stop_name'],float(stops[s]['stop_lon']),float(stops[s]['stop_lat'])] for s in sorted(served)},
     'platforms':{s:[stops[s]['parent_station'],float(stops[s]['stop_lon']),float(stops[s]['stop_lat'])] for s in sorted(platforms)},
     'patterns':patterns,'trips':trains}
   allserved|=served; packs[group]=grouppack
  catalog={'v':1,'sourceSHA256':rawsha,'localDate':date,'sourceUrl':'https://www.mta.info/developers','groups':[]}
  for k,p in packs.items():
   use=set(p['stations']);activeIds=allserved|EXISTING
   # Keep GTFS directed rows at/across a selected station, including explicit zero/180s self rules.
   p['transfers']=[[r['from_stop_id'],r['to_stop_id'],int(r['min_transfer_time'])]
    for r in transfers if r['transfer_type']=='2' and r['from_stop_id'] in activeIds and r['to_stop_id'] in activeIds and
    (r['from_stop_id'] in use or r['to_stop_id'] in use)]
   encoded=json.dumps(p,separators=(',',':'),ensure_ascii=False).encode();blob=gzip.compress(encoded,compresslevel=9,mtime=0);target='nyc-brooklyn-'+k+'.json.gz';(out/target).write_bytes(blob)
   summary={'id':k,'file':target,'routes':list(p['routes']),'parentStations':len(use),'directedPatterns':len(p['patterns']),'publishedTrips':len(p['trips']),'compressedBytes':len(blob),'sha256':hashlib.sha256(blob).hexdigest()}
   print(summary,flush=True);catalog['groups'].append(summary)
  (out/'nyc-brooklyn-service-manifest.json').write_text(json.dumps(catalog,indent=2)+'\n')
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('gtfs',type=pathlib.Path);ap.add_argument('out',type=pathlib.Path);ap.add_argument('--date',default='20261210');args=ap.parse_args();args.out.mkdir(exist_ok=True,parents=True);run(args.gtfs,args.out,args.date)
