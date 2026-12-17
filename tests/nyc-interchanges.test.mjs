import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nycInterchanges,nycInterchangeServedIds,NYC_PLATFORM as p} from '../nyc-interchanges.ts';
import {indexTrackStops,walkTrackChainage} from '../rail-stop-index.ts';
import {servedStops} from '../shared-service.ts';
const station=(id,coords,served=true)=>({id,coords,served});
test('Published L/6/Q transfer times require distinct served platform anchors',()=>{
 const network=[station(1,p.L03),station(2,p[635]),station(3,p.R20),station(4,p[639]),station(5,p.Q01),station(6,[-73.990568,40.735735])];
 const graph=nycInterchanges(network);
 assert.equal(graph.hasOriginalPair,true);
 assert.equal(graph.links.length,4);
 assert.deepEqual(graph.transfers(1),[{to:2,seconds:180},{to:3,seconds:180}]);
 assert.deepEqual(graph.transfers(3),[{to:1,seconds:180},{to:2,seconds:180}]);
 assert.deepEqual(graph.transfers(4),[{to:5,seconds:180}]);
 assert.deepEqual(graph.transfers(6),[]);
 const closed=nycInterchanges(network.map(s=>({...s,served:s.id!==3})));
 assert.deepEqual(closed.transfers(3),[]);
 const ambiguous=nycInterchanges([...network,station(7,p.L03)]);
 assert.deepEqual(ambiguous.transfers(1),[]);
 assert.equal(ambiguous.hasOriginalPair,false);
});


test('mapped platform viability uses actual ordered unique calls, including terminal-only express',()=>{
 const near=[p.L03[0]+0.00005,p.L03[1]],first=[p.L03[0]-.01,p.L03[1]],last=[p.L03[0]+.01,p.L03[1]];
 const stations=[{id:1,coords:first},{id:3,coords:p.L03},{id:4,coords:near},{id:5,coords:last}];
 const anchors=indexTrackStops(stations);
 const calls=(points,express=false)=>{
   const out=walkTrackChainage(points,anchors,(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])*84000);
   return {length:out.distance,stationDistances:servedStops(out.stops,express)};
 };
 const local=calls([first,[...p.L03],last]),express=calls([first,[...p.L03],last],true);
 assert.deepEqual([...nycInterchangeServedIds([express])],[1,5]);
 assert.deepEqual([...nycInterchangeServedIds([local,express])],[1,3,5]);
 const loop=[...p.L03],nonStop=[loop[0]-.03,loop[1]-.02];
 assert.deepEqual([...nycInterchangeServedIds([calls([loop,nonStop,loop]),calls([loop,loop])])],[]);
 assert.deepEqual([...nycInterchangeServedIds([calls([loop,near,loop])])],[3,4]);
 assert.deepEqual([...nycInterchangeServedIds([calls([first,last],true)])],[1,5]);
});

import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {publishedTrack,publishedDepartures,nextPublishedTransfer,minimumPublishedTransfer} from '../nyc-brooklyn-services.ts';
const readLocal=f=>readFileSync(new URL('../assets/cities/NYC/'+f,import.meta.url));
const manifest=JSON.parse(readLocal('nyc-brooklyn-service-manifest.json'));
const packs=manifest.groups.map(m=>{
 const file=readLocal(m.file);assert.equal(createHash('sha256').update(file).digest('hex'),m.sha256);
 return JSON.parse(gunzipSync(file));
});
test('official Broadway and Lexington packs retain direction, geometry, trip calls and timed Atlantic Av connections',()=>{
 assert.deepEqual(packs.map(p=>p.trips.length),[83,65]);
 for(const p of packs){
   assert.equal(p.patterns.length,4);
   for(const pat of p.patterns){
     const track=publishedTrack(pat);
     assert.ok(track.length>200);
     assert.equal(p.platforms[pat.platforms[0]][0],pat.direction===1?(p.id==='broadway-brooklyn'?'R17':'631'):(pat.route==='4'?'250':pat.route==='5'?'247':pat.route==='N'?'R36':'D26'));
     const first=publishedDepartures(p,p.platforms[pat.platforms[0]][0],7*3600,pat.route,pat.direction)[0];
     assert.ok(first.departS>=7*3600);assert.ok(first.nextArrivalS>first.departS);
   }
 }
 const [lex,broadway]=packs;
 assert.equal(minimumPublishedTransfer(packs,'235','D24'),180);
 assert.equal(minimumPublishedTransfer(packs,'D24','R31'),300);
 const four=publishedDepartures(lex,'631',7*3600+32*60,'4',1).find(d=>d.departS===7*3600+32*60);
 assert.ok(four);
 const transfer=nextPublishedTransfer(lex,four.trip,'235',broadway,'D24','Q',1);
 assert.equal(transfer.alightS,7*3600+55*60);
 assert.equal(transfer.minimumWalkS,180);
 assert.equal(transfer.departure.departS,8*3600+3*60);
 assert.equal(transfer.waitAfterWalkS,300);
});
test('the playable Q proposal uses only the modeled five-stop route and $198,646,800 total',()=>{
 const q=buildQProposal(packs[1],17,3);
 assert.equal(q.cost,198646800);
 assert.equal(q.layout.stations.length,5);assert.equal(q.layout.lines[0].geometry.coordinates.length,174);
 assert.equal(q.layout.lines[0].properties.cost+q.layout.stations.reduce((sum,s)=>sum+s.properties.cost,0),q.cost);
 assert.deepEqual(q.layout.stations[1].geometry.coordinates,p.R20);
 assert.deepEqual(q.layout.stations[2].geometry.coordinates,p.Q01);
});
