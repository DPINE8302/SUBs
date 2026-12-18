import {test} from 'node:test';
import assert from 'node:assert/strict';
import {InspectorTelemetry,estimateDepartures} from '../inspector-telemetry.ts';
const physics={tick:12,dwell:20,maxSpeed:22.22,acceleration:.8};
const line={id:2,interval:120,service:{slot:[-1,-1]},stationDistances:[{id:'A',distance:0},{id:'B',distance:500},{id:'C',distance:1500}]};
const unit=(id,overrides={})=>({id,lineId:2,direction:1,state:'dwelling',currentStationIndex:0,distanceAlongLine:0,dwellTimeRemaining:0,speed:0,retiring:false,...overrides});
test('station history is bounded, newest-first and actual counts are not mutable/counted twice',()=>{
 const x=new InspectorTelemetry();x.setTime(0);x.flow(1,2,8,5,2,3,45);
 for(let i=0;i<30;i++)x.event(1,{kind:'departure',at:i,trainId:2,lineId:3,toward:4,load:0,boarded:0,alighted:0,denied:0});
 assert.equal(x.events(1).length,12);assert.equal(x.events(1)[0].at,29);
 assert.deepEqual(x.byLine(1)['2'],x.byStation(2)['1']);x.byLine(1)['2'].boarded=999;
 assert.equal(x.byStation(2)['1'].boarded,8);
 x.setTime(86400);assert.deepEqual(x.events(1),[]);assert.deepEqual(x.byLine(1),{});
});
test('no phantom departure/train: staged units spread over actual service slots; moving units only serve upcoming stops',()=>{
 const staged=[unit(1),unit(2),unit(3,{retiring:true}),unit(4,{retired:true})];
 const first=estimateDepartures(4,'A',staged,()=>line,physics);
 assert.deepEqual(first.map(r=>[r.trainId,r.at,r.toward]),[[1,124,'C'],[2,244,'C']]);
 assert.ok(first.every(r=>r.estimated));
 const downstream=estimateDepartures(4,'B',staged,()=>line,physics);
 assert.equal(downstream.length,2);assert.equal(downstream[1].at-downstream[0].at,120,'distinct trains staged at same end do not claim the same timetable slot further down the line');
 const moving=unit(5,{direction:-1,state:'moving',currentStationIndex:-1,distanceAlongLine:700,speed:15});
 assert.deepEqual(estimateDepartures(24,'C',[moving],()=>line,physics),[]);
 const next=estimateDepartures(24,'B',[moving],()=>line,physics);
 assert.equal(next[0].trainId,5);assert.equal(next[0].toward,'A');assert.ok(next[0].at>24);
 assert.deepEqual(estimateDepartures(24,'B',[],()=>line,physics),[]);
 assert.deepEqual(estimateDepartures(24,'Z',[moving],()=>line,physics),[]);
});


test('a held nominee consumes no future station estimate slot before or after real release',()=>{
 const trains=[unit(1),unit(2),unit(3)],holding=new Set([1]);
 const terminal=estimateDepartures(120,'A',trains,()=>line,physics,holding);
 assert.deepEqual(terminal.map(r=>[r.trainId,r.at]),[[2,240],[3,360]]);
 const downstream=estimateDepartures(120,'B',trains,()=>line,physics,holding);
 const unheld=estimateDepartures(120,'B',trains.slice(1),()=>line,physics);
 assert.deepEqual(downstream,unheld);
 assert.equal(downstream[1].at-downstream[0].at,120);
 const previousReleased={...line,service:{slot:[1,-1]}};
 assert.deepEqual(estimateDepartures(156,'A',trains.slice(1),()=>previousReleased,physics)
     .map(r=>[r.trainId,r.at]),[[2,240],[3,360]]);
 const auto={...line,interval:0};
 assert.deepEqual(estimateDepartures(120,'A',trains,()=>auto,physics,holding),
     estimateDepartures(120,'A',trains.slice(1),()=>auto,physics));
});
