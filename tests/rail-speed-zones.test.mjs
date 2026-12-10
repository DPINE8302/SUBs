import test from 'node:test';
import assert from 'node:assert/strict';
import {curveSpeed,makeSpeedSpans,normalizeSpeedZones} from '../rail-speed-zones.ts';
import {normalizeLayout,saveDraft,loadDraft,INITIAL_PROGRESS,DRAFT_KEY} from '../scenario-storage.ts';

const coords=[[100,14],[100.005,14],[100.005,14.003],[100.006,14.003],[100.02,14.003]];
const parent={type:'Feature',id:1,geometry:{type:'LineString',coordinates:coords},properties:{id:1}};
const zone=(fromIndex,toIndex,speedKph)=>({fromIndex,toIndex,speedKph});
test('speed zones save at their inclusive endpoint vertices, never trust imported metre estimates, never invent limits',()=>{
   assert.equal(normalizeLayout({stations:[],lines:[parent]}).lines[0].properties.speedZones,undefined);
   const raw=[{...zone(1,2,18.75),fromMeters:1000,toMeters:1100},zone(2,4,0.41)];
   const expected=[zone(1,2,18.75),zone(2,4,0.41)];
   const local={...parent,properties:{id:1,speedZones:raw}},express={...parent,id:2,properties:{id:2,sharedWith:1,speedZones:[zone(0,1,140)]}};
   const normalized=normalizeLayout({stations:[],lines:[express,local]});
   assert.deepEqual(normalized.lines.map(l=>l.properties.speedZones),[expected,expected]);
   let saved;const store={getItem:k=>k===DRAFT_KEY?saved:null,setItem:(k,v)=>{saved=v}};
   saveDraft(store,normalized,INITIAL_PROGRESS,10);assert.deepEqual(loadDraft(store).layout,normalized);
   for(const bad of [null,{},[zone(0,1,Infinity)],[zone(-1,1,10)],[zone(0,8,20)],[zone(1,1,40)],[zone(2,1,40)],[zone(0,1,0)],[zone(1,3,501)],[zone(0,.5,22)],[zone(1,3,'20')],Array(501).fill(zone(0,1,22))]){
       assert.throws(()=>normalizeSpeedZones(bad,coords.length),/speed zone/);
   }
});
test('overlap uses lower speed at real track chainages (merges adjacent only and skips zero metres)',()=>{
   const spans=makeSpeedSpans([zone(0,5,36),zone(2,4,18),zone(5,6,36)], [0,25,125,125,168,175,340]);
   assert.deepEqual(spans,[{fromMeters:0,toMeters:125,mps:10},{fromMeters:125,toMeters:168,mps:5},{fromMeters:168,toMeters:340,mps:10}]);
   // Even a 1.4-m low-speed zone cannot be skipped in one 12-second tick.
   for(const dir of [1,-1]){
       const a=.8,dt=12,stock=100,span=[{fromMeters:1200,toMeters:1201.4,mps:3}],trace=[];
       let nose=dir===1?0:2700,v=0;
       for(let i=0;i<100;i++){
           const old=nose,oldV=v;
           v=curveSpeed(Math.min(22,v+a*dt),nose,dir,span,dt,a,stock);nose+=v*dt*dir;
           assert.ok(v>=oldV-a*dt-1e-9,'preemptive braking must not need an impulse');
           const low=dir===1?old-stock:nose,high=dir===1?nose:old+stock;
           if(high>1200&&low<1201.4)assert.ok(v<=3+1e-9,'any part of the train touching the span is limited');
           trace.push({old,nose,v});
       }
       const enter=trace.findIndex(p=>dir===1?p.nose>=1200:p.nose<=1201.4);
       assert.ok(enter>1); assert.ok(trace[enter-1].v<22&&trace[enter-1].v>=3);
       assert.ok(trace.slice(enter).some(p=>dir===1?p.old-stock>1201.4&&p.v>10:p.old+stock<1200&&p.v>10),'releases outside far tangent');
   }
});
