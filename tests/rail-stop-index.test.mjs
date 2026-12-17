import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indexTrackStops,nextTrackStopIndex,sampleTrackChainage,walkTrackChainage} from '../rail-stop-index.ts';
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
test('exact first-vertex stop resolution preserves chainage and rejects proximity guesses',()=>{
 const anchors=indexTrackStops([{id:'first',coords:[0,0]},{id:9,coords:[0,0]},{id:2,coords:[2,0]},{id:3,coords:[5,1e-7]}]);
 const r=walkTrackChainage([[0,0],[2,0],[0,0],[5,0]],anchors,length);
 assert.deepEqual(r.chainage,[0,2,4,9]);
 assert.deepEqual(r.stops,[{id:'first',distance:0,index:0},{id:2,distance:2,index:1}]);assert.equal(r.distance,9);
});
test('500,000 vertices across a large network look up one pre-indexed coordinate per point',()=>{
 const size=500,anchors=indexTrackStops(Array.from({length:1000},(_,i)=>({id:i,coords:[i,0]})));
 const xs=Array.from({length:size},(_,i)=>[i*.5,0]);
 let searches=0,lengths=0;
 for(let line=0;line<1000;line++){
    const p=walkTrackChainage(xs,{get:k=>{searches++;return anchors.get(k);}},(a,b)=>{lengths++;return length(a,b);});
    assert.equal(p.stops.length,250);
 }
 assert.equal(searches,500000);assert.equal(lengths,499000);
});

test('train geometry sampling keeps exact endpoints and finite positions through repeated vertices',()=>{
 const coords=[[1,2],[1,2],[4,6],[4,6],[4,9],[4,9]], {chainage}=walkTrackChainage(coords,new Map(),length);
 assert.deepEqual(chainage,[0,0,5,5,8,8]);
 assert.deepEqual(sampleTrackChainage(coords,chainage,-20),coords[0]);
 assert.deepEqual(sampleTrackChainage(coords,chainage,0),coords[0]);
 assert.deepEqual(sampleTrackChainage(coords,chainage,2.5),[2.5,4]);
 assert.deepEqual(sampleTrackChainage(coords,chainage,5),[4,6]);
 assert.deepEqual(sampleTrackChainage(coords,chainage,6.5),[4,7.5]);
 assert.deepEqual(sampleTrackChainage(coords,chainage,8),coords.at(-1));
 assert.deepEqual(sampleTrackChainage(coords,chainage,30),coords.at(-1));
 assert.deepEqual(sampleTrackChainage([[1,2],[1,2]],[0,0],0),[1,2]);
 assert.equal(sampleTrackChainage([],[],0),null);
});
test('sampled train coordinates match the old interpolation on unmodified valid tracks',()=>{
 const coords=Array.from({length:500},(_,i)=>[Math.sin(i*.1)*.1+i,Math.cos(i*.3)*.2]), {chainage,distance}=walkTrackChainage(coords,new Map(),length);
 const old=d=>{
  let passed=0;
  for(let i=1;i<coords.length;i++){
   const a=coords[i-1],b=coords[i],segment=length(a,b);
   if(passed+segment>=d)return a.map((v,j)=>v+(b[j]-v)*(d-passed)/segment);
   passed+=segment;
  }
  return coords.at(-1);
 };
 for(let i=1;i<=170;i++){
  const sample=distance*i/171,p=sampleTrackChainage(coords,chainage,sample),expected=old(sample);
  assert.ok(p.every((v,j)=>Math.abs(v-expected[j])<1e-10));
 }
 let reads=0;
 const measured=new Proxy(chainage,{get(target,key){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key)}});
 assert.deepEqual(sampleTrackChainage(coords,measured,350.4),sampleTrackChainage(coords,chainage,350.4));
 assert.ok(reads<=14,'maximum-sized saved line should need logarithmic chainage reads, saw '+reads);
});

test('indexed next stop matches the worker’s strict-ahead scan in both directions',()=>{
 const chainage=Array.from({length:220},(_,i)=>({distance:Math.floor(i/3)*380+(i>180?i-180:0)}));
 const old=(train,d)=>{
   let best=Infinity,which=-1;
   chainage.forEach((s,i)=>{const advance=(s.distance-train)*d;if(advance>0&&advance<best){best=advance;which=i;}});
   return which;
 };
 for(const dir of [-1,1])for(const at of [NaN,-100,...chainage.flatMap(s=>[s.distance,s.distance+.2,s.distance-.2]),Infinity]){
   assert.equal(nextTrackStopIndex(chainage,at,dir),old(at,dir), JSON.stringify([at,dir]));
 }
 assert.equal(nextTrackStopIndex([],123,1),-1);
 let reads=0;
 const longest=new Proxy(Array.from({length:500},(_,i)=>({distance:i*777})),{get(target,key){
   if(typeof key==='string'&&/^[0-9]+$/.test(key))reads++;
   return Reflect.get(target,key);
 }});
 assert.equal(nextTrackStopIndex(longest,777*250+14,1),251);
 assert.equal(nextTrackStopIndex(longest,777*250+14,-1),250);
 assert.ok(reads<=20,'two next-stop lookups must not scan a max-length layout, saw '+reads);
});
