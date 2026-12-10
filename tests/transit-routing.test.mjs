import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findFastestJourney,findAccessibleJourney,TRANSFER_SECONDS} from '../transit-routing.ts';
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
