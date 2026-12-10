import test from 'node:test';
import assert from 'node:assert/strict';
import {readOperatingWindow,projectOperations,estimateExpansion} from '../operating-lab.ts';
const zero={simTime:0,totalRidership:0,fareReceipts:0,servicePayments:0,stationOverhead:0,operatingSpend:0};
const end={simTime:3600,totalRidership:675,fareReceipts:810,servicePayments:1620,stationOverhead:150,operatingSpend:1730.6796563071077};
test('farebox, continuing support, capital and train vs station costs do not get conflated',()=>{
 const w=readOperatingWindow(zero,end);assert.equal(w.operatingNetCents,69932);assert.equal(w.trainCents,158068);
 assert.ok(w.fareboxRecovery<.47);assert.equal(w.breakEvenJourneys,481);assert.equal(w.journeys,675);
 const p=projectOperations(w,365,{capitalGrantsCents:2500000000,constructionCents:2800000000});
 assert.equal(p.operations,69932*365);assert.equal(p.grants,2500000000);assert.equal(p.construction,2800000000);
 assert.equal(p.cashChange,p.operations-300000000);
});
test('periods scale losses as well as income; no invented income with idle stations',()=>{
 const w=readOperatingWindow(zero,{...zero,simTime:3600,stationOverhead:150,operatingSpend:150});assert.equal(w.breakEvenJourneys,null);
 assert.equal(projectOperations(w,365).operations,-15000*365);assert.equal(estimateExpansion(w,0,2500,365).status,'no-surplus');
});
test('adjacent windows give exactly the same cent totals as the unsplit interval',()=>{
 const at={...end,simTime:1557,totalRidership:271,fareReceipts:325.2,servicePayments:650.4,operatingSpend:732.45891,stationOverhead:64.875};
 const parts=[readOperatingWindow(zero,at),readOperatingWindow(at,end)],whole=readOperatingWindow(zero,end);
 for(const k of ['journeys','seconds','fareCents','contractCents','costCents','stationCents','trainCents','operatingNetCents'])assert.equal(parts.reduce((a,w)=>a+w[k],0),whole[k]);
});
test('expansion forecast distinguishes already affordable, immature, and positive conditions',()=>{
 const w=readOperatingWindow(zero,end);assert.equal(estimateExpansion(w,3000,2500).status,'funded');
 assert.equal(estimateExpansion({...w,seconds:300},0,2500).status,'measuring');
 const raw=estimateExpansion(w,0,2_500_000_000);const fast=estimateExpansion(w,0,2_500_000_000,365);
 assert.equal(fast.status,'estimate');assert.ok(Math.abs(raw.simSeconds/fast.simSeconds-365)<.01);
 assert.throws(()=>projectOperations(w,0),RangeError);assert.throws(()=>projectOperations(w,366),RangeError);
 assert.throws(()=>projectOperations(w,1,{capitalGrantsCents:-1,constructionCents:0}),RangeError);
});
test('clock/counter resets, unsafe currency and inconsistent categories cannot produce fake profits',()=>{
 for(const invalid of [{...end,simTime:0},{...end,simTime:NaN},{...end,totalRidership:.6},{...end,stationOverhead:3000},{...end,fareReceipts:Number.MAX_SAFE_INTEGER}])
  assert.throws(()=>readOperatingWindow(zero,invalid),RangeError);
 assert.throws(()=>readOperatingWindow(end,{...end,simTime:4000,totalRidership:200}),RangeError);
});
