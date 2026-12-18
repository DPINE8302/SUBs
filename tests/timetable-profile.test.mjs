import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseTimetableJourney,forecastRuns,hasForecastBoarding,indexTimetable,forecastCallComponents} from '../timetable-profile.ts';
const run=(line,train,stops)=>({line,train,calls:stops.map(([stop,at],i)=>({stop,at,vertex:i*3}))});
test('a fallback clock marker needs the same ride on a modeled departure, not another line or direction',()=>{
 const ride={lineId:'L',fromStationId:'B',toStationId:'A',fromIndex:3,toIndex:0};
 const timed=(line,train,calls)=>({line,train,calls:calls.map(([stop,vertex,at])=>({stop,vertex,at}))});
 const wrong=[timed('Q',1,[['B',3,120],['A',0,132]]),timed('L',2,[['A',0,108],['B',3,120],['C',6,132]]),
    timed('L',3,[['B',15,120],['A',0,132]]),timed('L',4,[['B',3,120],['A',12,132]]),
    timed('L',5,[['B',3,132],['A',0,144]])];
 assert.equal(hasForecastBoarding(indexTimetable(wrong),ride,120),false);
 const table=indexTimetable([...wrong,timed('L',6,[['B',3,120],['X',1,132],['A',0,144]])]);
 assert.equal(hasForecastBoarding(table,ride,120),true);
 assert.equal(hasForecastBoarding(table,ride,119.99999999),false);
 assert.equal(hasForecastBoarding(table,{...ride,fromStationId:'A',toStationId:'B',fromIndex:0,toIndex:3},120),false);
});
test('examines every actual origin boarding, including simultaneous events and a winning 25th later express',()=>{
 const runs=Array.from({length:26},(_,i)=>run('L'+i,i,[['A',10+i*3],['D',1200+i]]));
 runs[24]=run('Express',24,[['A',82],['D',115]]);
 runs.push(run('Outside window',26,[['A',1801],['D',1803]]));
 const r=chooseTimetableJourney('A','D',0,indexTimetable(runs));
 assert.equal(r.timetableCandidates,26);assert.equal(r.legs[0].lineId,'Express');
 assert.equal(r.legs[0].forecastBoarding,82);assert.equal(r.waitTime,50);assert.equal(r.homeWait,32);
 assert.equal(r.rideTime,33);assert.equal(r.totalTime,115);
 assert.equal(r.legs[0].scheduledBoarding,undefined);
});
test('cheaper later-start express can beat an earlier-arriving slow local; weights apply once',()=>{
 const table=indexTimetable([run('local',1,[['A',10],['D',200]]),run('express',2,[['A',130],['D',205]])]);
 const r=chooseTimetableJourney('A','D',0,table);
 assert.equal(r.legs[0].lineId,'express');assert.equal(r.homeWait,80);
 assert.equal(r.rideTime+1.37*r.waitTime+.4*r.homeWait,175.5);
});
test('onward connections can leave after the 30-minute window; transfer readiness at exact boundary',()=>{
 const t=indexTimetable([run('feeder',1,[['A',1800],['X',1848]]),run('missed',2,[['X',1892],['D',2004]]),
   run('caught',3,[['X',1893],['D',2020]])]);
 const r=chooseTimetableJourney('A','D',0,t);
 assert.deepEqual(r.legs.map(l=>l.lineId),['feeder','caught']);assert.equal(r.transferTime,45);
 assert.equal(r.homeWait+r.waitTime+r.rideTime+r.transferTime,r.totalTime);
 assert.equal(chooseTimetableJourney('A','D',0,t,0),null);
});
test('maintains later, less costly feeder labels at a transfer; no teleport at unserved station and no reversed services',()=>{
 const t=indexTimetable([run('early',0,[['A',0],['X',50]]),run('later',1,[['A',120],['X',140]]),run('connection',2,[['X',200],['D',250]])]);
 assert.deepEqual(chooseTimetableJourney('A','D',0,t).legs.map(l=>l.lineId),['later','connection']);
 assert.equal(chooseTimetableJourney('D','A',0,t),null);
 assert.equal(chooseTimetableJourney('A','Z',0,t),null);
 assert.equal(chooseTimetableJourney('A','D',121,t),null);
});
test('a single finite train does not appear simultaneously at both termini; forecast includes intermediate and inbound boarding opportunities',()=>{
 const line={id:1,interval:120,stationDistances:[{id:1,distance:0,index:3},{id:2,distance:1000,index:8},{id:3,distance:2000,index:18}],service:{slot:[-1,-1]}};
 const train={id:1,lineId:1,state:'dwelling',dwellTimeRemaining:0,currentStationIndex:0,speed:0,distanceAlongLine:0,direction:1};
 const table=indexTimetable(forecastRuns([line],[train],4,12,750));
 const out=chooseTimetableJourney(1,3,4,table),back=chooseTimetableJourney(3,1,4,table),middle=chooseTimetableJourney(2,3,4,table);
 assert.equal(out.legs[0].scheduledBoarding,124);assert.equal(out.legs[0].fromIndex,3);
 assert.equal(out.legs[0].toIndex,18);
 assert.ok(out.legs[0].forecastBoarding<middle.legs[0].forecastBoarding);
 assert.ok(back.legs[0].forecastBoarding>out.legs[0].forecastBoarding+out.rideTime);
 assert.equal(back.legs[0].scheduledBoarding,undefined);
 assert.deepEqual(line.service.slot,[-1,-1]);assert.equal(train.distanceAlongLine,0);
 assert.equal(forecastRuns([line],[{...train,retiring:true}],4,12,750).length,0);
 assert.throws(()=>forecastRuns([line],[train],4,0,750),RangeError);
});
test('bounded algorithm agrees with exhaustive boarding-by-boarding search on generated timetable fixtures',()=>{
 let seed=115;const rand=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n;
 for(let k=0;k<100;k++){
  const runs=[];
  for(let j=0;j<10;j++){
   const n=2+rand(3),stops=[];let at=rand(420);
   while(stops.length<n){const id='S'+rand(7);if(stops.some(([x])=>x===id))continue;
    stops.push([id,at]);at+=30+rand(170);}
   runs.push(run(j,j,stops));
  }
  const ready=rand(150),origin='S'+rand(7),dest='S'+rand(7),limit=rand(4);
  if(origin===dest)continue;
  let best=Infinity;
  function search(stop,when,score,boardings){
   if(boardings>limit)return;
   for(const r of runs)for(let i=0;i<r.calls.length;i++){
    const b=r.calls[i],change=boardings?45:0;if(b.stop!==stop||b.at<when+change||(!boardings&&b.at>ready+1800))continue;
    const h=boardings?0:Math.max(0,b.at-ready-50);
    for(let j=i+1;j<r.calls.length;j++){
     const d=r.calls[j],s=score+(b.at-when-change-h)*1.37+.4*h+1.39*change+d.at-b.at;
     if(s>=best)break;
     if(d.stop===dest)best=s;else search(d.stop,d.at,s,boardings+1);
    }
   }
  }
  search(origin,ready,0,0);
  const r=chooseTimetableJourney(origin,dest,ready,indexTimetable(runs),limit);
  if(best===Infinity)assert.equal(r,null);else assert.ok(r&&Math.abs(best-(.4*r.homeWait+1.37*r.waitTime+1.39*r.transferTime+r.rideTime))<1e-5);
 }
});

test('a moving train past the last platform can reverse at either real track end and rejoin its timed service',()=>{
 const line={id:1,length:400,interval:120,stationDistances:[{id:'A',distance:120,index:1},{id:'B',distance:280,index:2}],service:{slot:[-1,-1]}};
 const starts=[{id:1,lineId:1,state:'moving',dwellTimeRemaining:0,currentStationIndex:-1,speed:0,distanceAlongLine:320,direction:1},
    {id:2,lineId:1,state:'moving',dwellTimeRemaining:0,currentStationIndex:-1,speed:0,distanceAlongLine:80,direction:-1}];
 const now=4,table=indexTimetable(forecastRuns([line],starts,now,12,240));
 const outbound=chooseTimetableJourney('A','B',now,table),returning=chooseTimetableJourney('B','A',now,table);
 assert.deepEqual([outbound?.legs[0].forecastBoarding,returning?.legs[0].forecastBoarding],[124,124]);
 assert.deepEqual([outbound?.legs[0].rideTime,returning?.legs[0].rideTime],[36,36]);
 assert.equal(outbound.legs[0].scheduledBoarding,undefined,'train is still moving on unserved track at planning time');
 assert.equal(table.get('A')[0].run.train,2);assert.equal(table.get('B')[0].run.train,1);
 assert.deepEqual([...table.keys()].sort(),['A','B'],'physical track ends are not invented stops');
 assert.equal(starts[0].direction,1);assert.equal(starts[1].distanceAlongLine,80);assert.deepEqual(line.service.slot,[-1,-1]);
 const {length,...unknownTail}=line;
 assert.equal(forecastRuns([unknownTail],starts,now,12,240).length,0,'without track length do not invent a finite turnback');
 assert.equal(forecastRuns([{...line,length:Infinity}],starts,now,12,240).length,0);
});


test('forecast call components retain last-call arrivals, same-line reboarding, and current directed transfers',()=>{
    const line=[{line:1,train:1,calls:[{stop:0,vertex:0,at:120},{stop:1,vertex:1,at:240}]},
        {line:1,train:2,calls:[{stop:1,vertex:1,at:360},{stop:2,vertex:2,at:480}]},
        {line:2,train:3,calls:[{stop:3,vertex:0,at:720},{stop:4,vertex:1,at:840}]},
        {line:3,train:4,calls:[{stop:5,vertex:0,at:144},{stop:6,vertex:1,at:360}]}];
    const table=indexTimetable(line);
    const transfer=id=>id===2?[{to:3,seconds:180},{to:99,seconds:15}]:[];
    const components=forecastCallComponents(table,transfer);
    assert.ok(components);
    assert.equal(table.has(4),false,'arrival-only stations are not boarding table keys');
    assert.equal(components.get(0),components.get(4));
    assert.equal(components.get(5),components.get(6));
    assert.notEqual(components.get(0),components.get(6));
    assert.equal(components.has(99),false,'a published neighbor without any actual finite calls is not made a station');
    const trip=chooseTimetableJourney(0,4,0,table,4,transfer);
    assert.deepEqual(trip.legs.map(l=>[l.lineId,l.fromStationId,l.toStationId,l.transferTime]),[[1,0,1,0],[1,1,2,45],[2,3,4,180]]);
    assert.equal(chooseTimetableJourney(4,0,0,table,4,transfer),null,'weak connectivity does not turn a directed journey into a reverse route');
    const changed=forecastCallComponents(table);
    assert.notEqual(changed.get(0),changed.get(4),'closed/retired platform corridors are not inherited into a new snapshot');
});

test('forecast call components fail open beyond the station memory cap, including a last-only arrival',()=>{
    const indexed=(n)=>indexTimetable([{line:'one',train:1,calls:Array.from({length:n},(_,i)=>({stop:i,vertex:i,at:i*12}))}]);
    const known=forecastCallComponents(indexed(1000));
    assert.equal(known.size,1000);
    assert.equal(known.get(0),known.get(999));
    const over=indexed(1001);
    assert.equal(over.size,1000,'the extra arrival is not a boarding key');
    assert.equal(forecastCallComponents(over),null,'use the actual existing solver rather than truncating possible arrivals');
});
