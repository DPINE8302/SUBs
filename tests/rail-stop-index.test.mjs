import {test} from 'node:test';
import assert from 'node:assert/strict';
import {indexTrackStops,walkTrackChainage} from '../rail-stop-index.ts';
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
