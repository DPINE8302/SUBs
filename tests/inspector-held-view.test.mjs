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
