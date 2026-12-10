import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findFastestJourney,TRANSFER_SECONDS} from '../transit-routing.ts';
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
