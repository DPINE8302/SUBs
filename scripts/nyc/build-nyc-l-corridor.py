"""Build a bounded demonstration corridor from an official MTA static GTFS zip."""
import csv
import hashlib
import io
import json
import math
import sys
import zipfile

feedpath,target=sys.argv[1:]
z=zipfile.ZipFile(feedpath)
def read(name):
    with z.open(name+'.txt') as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig',newline=''))

IDS=['L01','L02','L03','L05','L06','L08']
patterns={0:'L..N21R',1:'L..S21R'}
def time(h):
    a,b,c=map(int,h.split(':'));return 3600*a+60*b+c

stops={s['stop_id']:s for s in read('stops') if s['stop_id'] in IDS}
tripmap={t['trip_id']:int(t['direction_id']) for t in read('trips') if t['route_id']=='L' and t['service_id']=='Weekday' and t['shape_id'] in patterns.values()}
groups={}
for t in read('stop_times'):
    trip=t['trip_id'];stop=t['stop_id'][:-1]
    if trip not in tripmap or stop not in stops:continue
    groups.setdefault(trip,[]).append((int(t['stop_sequence']),stop,time(t['arrival_time']),time(t['departure_time'])))
minutes=[]
for trip,rows in groups.items():
    rows.sort()
    direction=tripmap[trip]
    keys=[v[1] for v in rows]
    if keys!=(IDS if direction==1 else IDS[::-1]):continue
    if 7*3600<=rows[0][3]<9*3600:
        minutes.append({'direction':direction,'calls':[[i,a,d] for _,i,a,d in rows]})
minutes.sort(key=lambda t:(t['calls'][0][2],t['direction']))
pts=sorted((int(r['shape_pt_sequence']),[float(r['shape_pt_lon']),float(r['shape_pt_lat'])]) for r in read('shapes') if r['shape_id']==patterns[1])
track=[p for _,p in pts]
def xy(a):
    return a[0]*84100,a[1]*111100
def project(p,a,b):
    px,py=xy(p);ax,ay=xy(a);bx,by=xy(b)
    xx=bx-ax;yy=by-ay
    t=max(0,min(1,((px-ax)*xx+(py-ay)*yy)/(xx*xx+yy*yy))) if xx or yy else 0
    d=math.hypot(px-ax-t*xx,py-ay-t*yy)
    return (d,t,[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])
anchors=[]
for key in IDS:
    s=stops[key];p=[float(s['stop_lon']),float(s['stop_lat'])]
    distance,i,t,point=min((d,i,t,q) for i,(a,b) in enumerate(zip(track,track[1:])) for d,t,q in [project(p,a,b)])
    assert distance<200,(key,distance)
    anchors.append((i+t,key,point,p,distance))
assert [i[0] for i in anchors]==sorted({i[0] for i in anchors})
ordered=sorted([(index,p,None) for index,p in enumerate(track) if anchors[0][0]<index<anchors[-1][0]]+
               [(index,p,(key,actual,distance)) for index,key,p,actual,distance in anchors],key=lambda item:item[0])
shape=[];station_index=[]
for index,point,anchor in ordered:
    rounded=[round(v,7) for v in point]
    if not shape or shape[-1]!=rounded:shape.append(rounded)
    if anchor:
        key,actual,distance=anchor
        station_index.append({'id':key,'name':stops[key]['stop_name'],'vertex':len(shape)-1,'gtfsStop':actual,'shapeOffsetMeters':round(distance,1)})
length=sum(math.dist(xy(a),xy(b)) for a,b in zip(shape,shape[1:]))
assert len(shape)>20 and 3900<length<7200 and len(minutes)>30,(len(shape),length,len(minutes))
with open(feedpath,'rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
meta={'publisher':'MTA New York City Transit','schedule':'https://www.mta.info/developers','version':next(read('feed_info'))['feed_version'],
      'archiveSha256':sha,'stationPositions':'MTA station coordinates projected onto the official GTFS shape; original listed separately',
      'lengthMeters':round(length,2),'sample':'Published regular weekday trips starting in the corridor between 07:00 and 09:00 local',
      'shapeId':patterns[1]}
with open(target,'w',encoding='utf8') as f:json.dump({'meta':meta,'track':shape,'stations':station_index,'scheduledTrips':minutes},f,separators=(',',':'))
print(json.dumps({'meta':meta,'vertices':len(shape),'stations':station_index,'scheduledTrips':len(minutes)},indent=2))
