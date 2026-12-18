import test from 'node:test';
import assert from 'node:assert/strict';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';
import {rushStarterLayout} from '../rush-advisor.ts';
import {twoStopRushLayout} from '../rush-coverage.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {RUSH_BUDGET,TRAIN_PURCHASE,rushCapitalAfterBuild,tripFor} from '../rush-hour.ts';

const stationPrice=25e6,opening=RUSH_BUDGET-TRAIN_PURCHASE;
const paid=rushCapitalAfterBuild(opening,stationPrice);
const firstCrossing=tripFor(3);
const makeStation=(id,name,coordinates,cost=0)=>({
    type:'Feature',id,geometry:{type:'Point',coordinates},properties:{id,name,cost},
});
const makeLine=(id,coordinates)=>({
    type:'Feature',id,geometry:{type:'LineString',coordinates},properties:{id,cost:0,fleet:2,interval:360},
});
const run=(layout,{interval=360,reserve=paid,pause=0}={})=>
    workerFixture({captureChoices:true,captureAccounting:true})(2,interval,reserve,pause,normalizeLayout(layout));
const decoy=makeStation(4,'Unconnected stop',[firstCrossing.from[0],firstCrossing.from[1]+.00011],stationPrice);
const cohort=result=>result.choices.map(({index,from,to,salt})=>[index,from,to,salt]);
const physical=row=>[row.score.rail,row.score.car,row.score.walk,row.score.arrived];
const atFinish=result=>result.accounting.final;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);

test('a paid station visit without train service cannot hide the nearby served Rush route',()=>{
    const shifted=rushStarterLayout(),east=[firstCrossing.from[0]+.0006,firstCrossing.from[1]];
    shifted.stations[0].geometry.coordinates=shifted.lines[0].geometry.coordinates[0]=east;
    const before=run(shifted,{reserve:opening}),cashOnly=run(shifted);
    assert.equal(paid,29e6);
    assert.deepEqual(physical(before),[334,136,30,334]);
    assert.deepEqual(before.choices,cashOnly.choices);
    const shadowed={...shifted,stations:[...shifted.stations,decoy]};
    const oneStopTrack={...shadowed,lines:[...shifted.lines,makeLine(2,[decoy.geometry.coordinates,[decoy.geometry.coordinates[0]-.001,decoy.geometry.coordinates[1]]])]};
    for(const candidate of [run(shadowed),run(oneStopTrack,{pause:79})]){
        assert.equal(candidate.saved.plan.opening,paid);
        assert.equal(candidate.score.passed,true);
        assert.deepEqual(cohort(candidate),cohort(cashOnly));
        assert.deepEqual(candidate.choices,cashOnly.choices);
        assert.deepEqual(candidate.accounting.timeline,cashOnly.accounting.timeline);
        assert.deepEqual(candidate.accounting.tickets,cashOnly.accounting.tickets);
        assert.deepEqual(candidate.choices[3].railPath,[[1,3]]);
        close(candidate.choices[3].access,46.294312360119356);
        assert.deepEqual([candidate.operations.served,candidate.operations.scheduled],[10,10]);
        assert.equal(candidate.operations.fareCents,cashOnly.operations.fareCents);
        const final=atFinish(candidate),earlier=atFinish(cashOnly);
        close(final.stationOverhead-earlier.stationOverhead,50*35/60);
        close(final.operatingSpend-earlier.operatingSpend,final.stationOverhead-earlier.stationOverhead);
        close(final.budget,paid+final.fareReceipts-final.operatingSpend);
        assert.equal(final.totalRidership,candidate.accounting.tickets.length);
        assert.equal(final.services[2]?.active??0,0,'a stub with only one stop has no trains');
    }
});

test('truly disconnected served Rush islands still produce no through riders',()=>{
    const {from,to}=firstCrossing,west=[from[0]-.002,from[1]],east=[to[0]+.002,to[1]];
    const islands={lines:[makeLine(1,[west,from]),makeLine(2,[to,east])],stations:[
        makeStation(1,'Near West',from),makeStation(6,'Western stub',west),makeStation(3,'Near East',to),makeStation(8,'Eastern stub',east),
    ]};
    const before=run(islands),after=run({...islands,stations:[...islands.stations,decoy]});
    assert.deepEqual(physical(before),[0,470,30,0]);
    assert.deepEqual(before.choices,after.choices);
    assert.deepEqual(after.choices[3].railPath,[]);
    for(const source of [before,after]){
        assert.equal(source.score.passed,false);
        assert.equal(atFinish(source).services[1].active,2);
        assert.equal(atFinish(source).services[2].active,2);
    }
});

test('nearest-service ties and calibrated Rush routes keep their historical outcomes',()=>{
    const {from}=firstCrossing,d=2**-11,west=[from[0]-d,from[1]],east=[from[0]+d,from[1]];
    const layout=rushStarterLayout();
    layout.stations[0].geometry.coordinates=layout.lines[0].geometry.coordinates[0]=west;
    layout.stations.push(makeStation(4,'East of the pickup',east));
    layout.lines[0].geometry.coordinates.splice(1,0,east);
    const tie=run(layout),flipped=run({...layout,stations:[...layout.stations].reverse()});
    assert.deepEqual(tie.choices[3].railPath,[[1,3]]);
    assert.deepEqual(tie.choices,flipped.choices);
    const stock=run(rushStarterLayout(),{reserve:opening});
    const twoStops=run(twoStopRushLayout(),{reserve:opening,interval:300});
    assert.deepEqual([stock.score.rail,stock.operations.served,stock.operations.netCents],[440,10,-17077]);
    assert.deepEqual([twoStops.score.rail,twoStops.operations.served,twoStops.operations.netCents],[425,14,-18658]);
});

test('Rush tries bounded served access when the nearest operating island has no through route',()=>{
    const shifted=rushStarterLayout(),east=[firstCrossing.from[0]+.0006,firstCrossing.from[1]];
    shifted.stations[0].geometry.coordinates=shifted.lines[0].geometry.coordinates[0]=east;
    const closeShuttle=[firstCrossing.from[0],firstCrossing.from[1]+.00011];
    const farShuttle=[closeShuttle[0],closeShuttle[1]+2**-11];
    const shuttle=makeLine(2,[closeShuttle,farShuttle]);
    Object.assign(shuttle.properties,{fleet:1,interval:0});
    const withShuttle={...shifted,lines:[...shifted.lines,shuttle],stations:[...shifted.stations,
        makeStation(4,'Nearest shuttle stop',closeShuttle),makeStation(5,'Other shuttle stop',farShuttle)]};
    const reserve=3.7e6,main=run(shifted,{reserve}),connected=run(withShuttle,{reserve});
    const paused=run(withShuttle,{reserve,pause:83});
    const final=atFinish(connected);
    assert.equal(final.services[2].active,1,'the nearer shuttle is a real operating line');
    assert.deepEqual(physical(connected),[334,136,30,334]);
    assert.equal(connected.score.passed,true);
    assert.deepEqual(cohort(connected),cohort(main));
    assert.deepEqual(connected.choices[3].railPath,[[1,3]]);
    assert.deepEqual(connected.choices[3].railLines,[1]);
    close(connected.choices[3].access,46.294312360119356);
    const changed=connected.choices.filter((trip,i)=>trip.mode!==main.choices[i].mode);
    assert.deepEqual(changed,[],'the overlapping shuttle cannot displace usable main-line choices');
    assert.deepEqual(connected.accounting.timeline,main.accounting.timeline);
    assert.deepEqual(connected.accounting.tickets,main.accounting.tickets);
    assert.deepEqual(paused.choices,connected.choices);
    assert.deepEqual(paused.accounting.tickets,connected.accounting.tickets);
    assert.equal(paused.budget,connected.budget);
    assert.deepEqual([connected.operations.served,connected.operations.scheduled],[10,10]);
    assert.equal(final.fareReceipts,atFinish(main).fareReceipts);
    assert.ok(final.operatingSpend>atFinish(main).operatingSpend,'the running shuttle and its stops are still billed');
    close(final.budget,reserve+final.fareReceipts-final.operatingSpend);

    const sameWorker=workerFixture({captureChoices:true,captureAccounting:true});
    const outOfRange={...withShuttle,stations:withShuttle.stations.filter(s=>s.id!==1)};
    const replay=layout=>sameWorker(2,360,reserve,0,normalizeLayout(layout));
    assert.equal(replay(outOfRange).choices[3].rideTime,null,'no connected alternative is within the pickup walk limit');
    assert.deepEqual(replay(withShuttle).choices[3],connected.choices[3],'newly connected access replaces a cached miss');
    assert.equal(replay(outOfRange).choices[3].rideTime,null,'a removed stop cannot keep its cached route');

    const moved=structuredClone(withShuttle),far=[firstCrossing.from[0]+.025,firstCrossing.from[1]];
    moved.stations[0].geometry.coordinates=moved.lines[0].geometry.coordinates[0]=far;
    assert.deepEqual(replay(withShuttle).choices[3].railLines,[1]);
    assert.equal(replay(moved).choices[3].rideTime,null,'same station ID moved outside walking range');

    // Drive the actual accepted service commands after the fallback is warm.
    const play=(fleet,interval,edit)=>sameWorker(fleet,interval,reserve,edit?17:0,normalizeLayout(withShuttle),
        edit?{whilePaused:[edit]}:{});
    const byInterval=play(2,360,['SET_INTERVAL',{id:1,interval:480,request:1,revision:1}]);
    const byFleet=play(2,360,['SET_FLEET',{id:1,count:1}]);
    const first=connected.choices[83];
    assert.deepEqual(byInterval.choices[83],play(2,480).choices[83]);
    assert.notEqual(byInterval.choices[83].waitTime,first.waitTime);
    assert.deepEqual(byFleet.choices[83],play(1,360).choices[83]);
    assert.notEqual(byFleet.choices[83].waitTime,first.waitTime);
});

test('Rush keeps any reachable canonical pair, including a short walk with the same nearest stop',()=>{
    const long=rushStarterLayout();
    long.lines[0].geometry.coordinates.splice(1,0,[firstCrossing.from[0]+.006,firstCrossing.from[1]-.026]);
    const main=run(long,{interval:480}),nearEnds=[firstCrossing.from,firstCrossing.to].map(([lng,lat])=>[lng,lat-.001]);
    const shortcut=makeLine(2,nearEnds);Object.assign(shortcut.properties,{fleet:4,interval:120});
    const enhanced={...long,lines:[...long.lines,shortcut],stations:[...long.stations,
        makeStation(4,'Shortcut west',nearEnds[0]),makeStation(5,'Shortcut east',nearEnds[1])]};
    const replay=run(enhanced,{interval:480});
    assert.equal(atFinish(replay).services[2].active,4);
    assert.deepEqual(replay.choices[3],main.choices[3]);
    assert.deepEqual(replay.choices[3].railPath,[[1,3]],'a new fast line cannot replace a working canonical pair');
    assert.equal(replay.choices[0].rideTime,0);
    assert.deepEqual(replay.choices[0].railPath,[]);
    assert.equal(replay.choices[0].mode,'walk');
});
