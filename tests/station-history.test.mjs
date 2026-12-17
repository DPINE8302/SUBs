import test from 'node:test';
import assert from 'node:assert/strict';
import {stationLive} from '../atlas-inspector-views.ts';
const dom=()=>({innerHTML:'',dataset:{},querySelector(){return null;},ownerDocument:{activeElement:null}});
const labels={station:id=>id===3?'East <Terminal>':'Other',route:id=>id===1?{name:'Line 1 · Local'}:id===2?{name:'Express · Line 1'}:null};
const departure=(lineId,trainId,at)=>({kind:'departure',lineId,trainId,at,toward:3,load:0,boarded:0,alighted:0,denied:0});
const state=recent=>({id:1,byLine:{},recent,upcoming:[],waiting:0,waitingTransfers:0});
test('actual history names both services and destination with distinct game-clock seconds, without optimistic ETA',()=>{
 const el=dom();
 stationLive(el,state([departure(2,3,156),{...departure(1,1,130),kind:'arrival'},departure(1,1,120)]),156,labels);
 const history=el.innerHTML.match(/<details>.*?<\/details>/s)?.[0];
 assert.match(history,/Recorded game time/);
 assert.match(history,/Express · Line 1 · Toward East &lt;Terminal&gt;<\/span><strong><time datetime="00:02:36">00:02:36<\/time>/);
 assert.match(history,/Line 1 · Local · Toward East &lt;Terminal&gt;<\/span><strong><time datetime="00:02:00">00:02:00<\/time>/);
 assert.doesNotMatch(history,/00:02:10|estimated|\bETA\b|Train [13]/i);
});
test('trains with identical displayed service, destination and second remain independently identifiable',()=>{
 const el=dom();
 stationLive(el,state([departure(99,14,86_402),departure(99,12,86_402)]),86_402,labels);
 assert.match(el.innerHTML,/Service 99 · Toward East &lt;Terminal&gt; · Train 14/);
 assert.match(el.innerHTML,/Service 99 · Toward East &lt;Terminal&gt; · Train 12/);
 assert.equal([...el.innerHTML.matchAll(/<time datetime="00:00:02">00:00:02<\/time>/g)].length,2);
});
