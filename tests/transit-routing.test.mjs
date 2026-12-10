import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findFastestJourney,findAccessibleJourney,findClockJourney,nextTerminalBoarding,TRANSFER_SECONDS} from '../transit-routing.ts';
const line=(id,stops,length,targetFleet)=>
    ({id,length,targetFleet,stationDistances:stops.map(([id,distance,index])=>({id,distance,index}))});
const routeWith=(...lines)=>id=>lines.filter(l=>l.stationDistances.some(s=>s.id===id));
test('same engine can choose an actual transfer over a very inefficient direct ride',()=>{
    const loop=line(1,[[1,0,0],[3,9900,4]],9900,1);
    const west=line(2,[[1,0,0],[2,1100,2]],1100,4);
    const east=line(3,[[2,0,0],[3,1600,3]],1600,4);
    const trip=findFastestJourney(1,3,routeWith(loop,west,east));
    assert.deepEqual(trip.legs.map(l=>[l.lineId,l.fromStationId,l.toStationId,l.toIndex]),[[2,1,2,2],[3,2,3,3]]);
    assert.equal(trip.transferTime,TRANSFER_SECONDS);
    assert.equal(trip.totalTime,trip.rideTime+trip.waitTime+trip.transferTime);
});
test('frequency affects wait and disconnected stations return null',()=>{
    const slow=line(1,[[1,0],[2,2200]],2200,1);
    const fast={...slow,targetFleet:6};
    assert.ok(findFastestJourney(1,2,routeWith(fast)).waitTime<findFastestJourney(1,2,routeWith(slow)).waitTime);
    assert.equal(findFastestJourney(1,3,routeWith(fast)),null);
    assert.equal(findFastestJourney(2,1,routeWith(slow)).legs[0].fromStationId,2);
});

test('a slightly farther served station beats a disconnected nearest stop',()=>{
    const link=line(9,[[4,0],[7,1800]],1800,4);
    const route=findAccessibleJourney([{id:2,meters:40},{id:4,meters:270}],
        [{id:7,meters:130}],(a,b)=>findFastestJourney(a,b,routeWith(link)));
    assert.equal(route.origin,4);
    assert.equal(route.destination,7);
    assert.equal(route.walkIn,270/1.4);
});
test('access search considers the walk at both ends and ignores out-of-range stations',()=>{
    const link=line(9,[[4,0],[5,1400],[7,1800]],1800,4);
    const routes=(a,b)=>findFastestJourney(a,b,routeWith(link));
    const route=findAccessibleJourney([{id:4,meters:0}],[{id:5,meters:860},{id:7,meters:60}],routes);
    assert.equal(route.destination,7);
    assert.equal(findAccessibleJourney([{id:4,meters:1820}],[{id:7,meters:60}],routes),null);
});

test('departure time switches the chosen service for exactly the same endpoints',()=>{
    const frequent={...line(1,[[1,0],[2,2200]],2200,4),interval:120};
    const fast={...line(2,[[1,0],[2,1250]],1250,4),interval:240};
    const at=(ready)=>findClockJourney(1,2,routeWith(frequent,fast),{ready,lastTick:0,tick:12});
    assert.equal(at(24).legs[0].lineId,1);
    assert.equal(at(24).legs[0].scheduledBoarding,120);
    assert.equal(at(228).legs[0].lineId,2);
    assert.equal(at(228).legs[0].scheduledBoarding,240);
});
test('transfer walking time can make a passenger miss an otherwise earlier departure',()=>{
    const first={...line(1,[[1,0],[2,1555]],1555,4),interval:120};
    const onward={...line(2,[[2,0],[3,1000]],1000,4),interval:120};
    const direct={...line(3,[[1,0],[3,3300]],3300,4),interval:240};
    const at=(ready, all)=>findClockJourney(1,3,all,{ready,lastTick:0,tick:12});
    const catches=at(100,routeWith(first,onward,direct));
    assert.deepEqual(catches.legs.map(l=>[l.lineId,l.scheduledBoarding]),[[1,120],[2,240]]);
    const misses=at(121,routeWith(first,onward));
    assert.deepEqual(misses.legs.map(l=>l.scheduledBoarding),[240,360]);
    assert.equal(misses.transferTime,45);
    assert.equal(at(121,routeWith(first,onward,direct)).legs[0].lineId,3);
});
test('terminal clock respects processed ticks and restored offsets; unsupported boards are estimates',()=>{
    assert.equal(nextTerminalBoarding(119,120,4,12),124);
    assert.equal(nextTerminalBoarding(120,120,120,12),240);
    assert.equal(nextTerminalBoarding(121,120,0,12),240);
    const constrained={...line(1,[[1,0],[2,4500]],4500,1),interval:120};
    const intermediate={...line(2,[[1,0],[2,600],[3,1000]],1000,4),interval:120};
    for(const trip of [
        findClockJourney(1,2,routeWith(constrained),{ready:0,lastTick:0,tick:12}),
        findClockJourney(2,3,routeWith(intermediate),{ready:0,lastTick:0,tick:12})
    ]) {
        assert.equal(trip.legs[0].scheduledBoarding,undefined);
        assert.ok(trip.waitTime>0);
    }
});
