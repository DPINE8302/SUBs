import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRailTransferBound} from '../rail-transfer-bound.ts';
import {chooseTimetableJourney,indexTimetable} from '../timetable-profile.ts';
import {findAccessibleJourney,findClockJourney,findFastestJourney,MAX_TRANSFERS} from '../transit-routing.ts';

const line=(id,ids)=>({id,length:600*(ids.length-1),targetFleet:3,interval:180,terminalReady:[true,true],
    stationDistances:ids.map((stop,index)=>({id:stop,distance:index*600,index}))});
const run=(line,train,slots)=>({line,train,calls:slots.map(([stop,at],vertex)=>({stop,at,vertex}))});

test('four actual line changes remain possible; five changes are impossible in both routers',()=>{
    const lines=Array.from({length:6},(_,i)=>line(i+1,[i,i+1])),bound=createRailTransferBound(lines);
    const byStop=id=>lines.filter(l=>l.stationDistances.some(s=>s.id===id));
    const data=indexTimetable(lines.map((p,i)=>run(p.id,p.id,[[i,120+150*i],[i+1,180+150*i]])));
    assert.equal(bound(0,5),true);assert.equal(bound(0,6),false);
    assert.equal(chooseTimetableJourney(0,5,0,data).legs.length,MAX_TRANSFERS+1);
    assert.equal(findFastestJourney(0,5,byStop).legs.length,MAX_TRANSFERS+1);
    assert.equal(findClockJourney(0,5,byStop,{ready:0,lastTick:0,tick:12}).legs.length,MAX_TRANSFERS+1);
    assert.equal(chooseTimetableJourney(0,6,0,data),null);
    assert.equal(findFastestJourney(0,6,byStop),null);
    assert.equal(findClockJourney(0,6,byStop,{ready:0,lastTick:0,tick:12}),null);
});

test('allow same-pattern reboarding and directed walk transfers between any access candidates',()=>{
    // Line 1 has no single actual run covering A→C here. Reboarding the same
    // pattern still finds a finite itinerary and can never be pruned early.
    const repeated=[line(1,['A','B','C'])],table=indexTimetable([run(1,1,[['A',120],['B',180]]),run(1,2,[['B',240],['C',300]])]);
    assert.equal(createRailTransferBound(repeated,undefined,0)('A','C'),true);
    assert.deepEqual(chooseTimetableJourney('A','C',0,table).legs.map(l=>l.lineId),[1,1]);

    const lines=[line(1,['A','B']),line(2,['C','D']),line(3,['isolated','elsewhere'])];
    const transfers=from=>from==='B'?[{to:'C',seconds:72}]:[];
    const bound=createRailTransferBound(lines,transfers);
    const timed=indexTimetable([run(1,1,[['A',120],['B',180]]),run(2,2,[['C',264],['D',336]]),run(3,3,[['isolated',120],['elsewhere',180]])]);
    const byStop=id=>lines.filter(l=>l.stationDistances.some(s=>s.id===id));
    let scans=0;
    const trip=findAccessibleJourney([{id:'isolated',meters:5},{id:'A',meters:20}],
        [{id:'elsewhere',meters:1801},{id:'D',meters:15}],(a,b)=>{
            if(!bound(a,b))return null;
            scans++;return chooseTimetableJourney(a,b,0,timed,MAX_TRANSFERS,transfers);
        });
    assert.equal(scans,1);
    assert.deepEqual([trip.origin,trip.destination,trip.route.transferTime],['A','D',72]);
    assert.equal(bound('D','A'),false);
    assert.equal(findClockJourney('D','A',byStop,{ready:0,lastTick:0,tick:12},MAX_TRANSFERS,transfers),null);
    assert.equal(findClockJourney('A','D',byStop,{ready:0,lastTick:0,tick:12},MAX_TRANSFERS,transfers).legs.length,2);
});

test('optimistic origin cache is bounded and evicting a root never changes the answer',()=>{
    const lines=Array.from({length:140},(_,i)=>line(i,[2*i,2*i+1]));
    let misses=0;
    const bound=createRailTransferBound(lines,()=>{misses++;return [];});
    assert.equal(bound(0,279),false);assert.equal(misses,2);
    assert.equal(bound(0,279),false);assert.equal(misses,2);
    for(let i=1;i<=128;i++)assert.equal(bound(2*i,279),false);
    const before=misses;
    assert.equal(bound(0,279),false);assert.equal(misses,before+2);
});
