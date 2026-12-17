import test from 'node:test';
import assert from 'node:assert/strict';
import {stationLive} from '../atlas-inspector-views.ts';

const dom=()=>({innerHTML:'',dataset:{},querySelector(){return null;},ownerDocument:{activeElement:null}});
const labels={station:id=>({3:'Uptown',9:'Terminus'}[id]),route:id=>({badge:id,name:'Route <'+id+'>',color:'#007b6b'})};
const sample={id:3,byLine:{},recent:[],upcoming:[],waiting:2,waitingTransfers:0};

test('held trains are shown without ETA and do not share the numeric estimates',()=>{
 const el=dom();
 stationLive(el,{...sample,upcoming:[{trainId:4,lineId:'L',toward:9,at:660,estimated:true},{trainId:7,lineId:'Q',toward:9,at:300,estimated:true}],heldDepartures:[{trainId:4,lineId:'L',toward:9,heldAt:3},{trainId:5,lineId:'L',toward:9,heldAt:1}]},120,labels);
 assert.match(el.innerHTML,/Held at signal/);
 assert.match(el.innerHTML,/Held upstream/);
 assert.match(el.innerHTML,/Release time is not known/);
 assert.match(el.innerHTML,/3 min/);
 assert.doesNotMatch(el.innerHTML,/9 min|No departures to estimate/);
 assert.match(el.innerHTML,/Route &lt;L&gt;/);
});
test('zero held prop leaves earlier-packet no-estimate behavior intact',()=>{
 const el=dom();stationLive(el,sample,0,labels);
 assert.match(el.innerHTML,/No departures to estimate yet/);
 assert.doesNotMatch(el.innerHTML,/Signal holds/);
});

test('station operational content comes before ridership in the accessible source order',()=>{
 const el=dom();
 stationLive(el,{...sample,
   recent:[{kind:'departure',at:100,toward:9}],
   upcoming:[{trainId:7,lineId:'Q',toward:9,at:300,estimated:true}],
   heldDepartures:[{trainId:4,lineId:'L',toward:9,heldAt:3}]},120,labels);
 assert.deepEqual(Array.from(el.innerHTML.matchAll(/<section aria-label="([^"]+)">/g),m=>m[1]),
   ['Departures','Station ridership','Transfer activity']);
 const h=el.innerHTML.indexOf('>Signal holds<'), estimate=el.innerHTML.indexOf('>3 min<'), summary=el.innerHTML.indexOf('<summary>Recent actual departures');
 assert.ok(h>=0&&h<estimate&&estimate<summary);
 assert.match(el.innerHTML,/<details><summary>Recent actual departures<\/summary>/);
});

test('a telemetry update keeps an expanded departure-history summary and its focus',()=>{
 const originalSummary={},originalDetails={open:true};
 const nextSummary={calls:0,focus(){this.calls++;}},newDetails={open:false,querySelector(){return nextSummary;}};
 let first=true;const el={dataset:{},ownerDocument:{activeElement:originalSummary},
   querySelector(k){if(k==='details > summary')return originalSummary;if(k==='details')return first?originalDetails:newDetails;return null;},
   set innerHTML(_s){first=false;}};
 stationLive(el,{...sample,recent:[{kind:'departure',at:100,toward:9}]},120,labels);
 assert.equal(newDetails.open,true);assert.equal(nextSummary.calls,1);
});
