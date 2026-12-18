import {stationLive} from '../atlas-inspector-views.ts';
import * as transferBound from '../rail-transfer-bound.ts';
import * as stopIndex from '../rail-stop-index.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import * as nycTransfers from '../nyc-interchanges.ts';
import * as speedZones from '../rail-speed-zones.ts';
import * as inspector from '../inspector-telemetry.ts';
import * as nycMode from '../nyc-ground-mode.ts';
import * as nyc from '../nyc-demand.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {gunzipSync} from 'node:zlib';
import * as career from '../career-finance.ts';
import * as timetable from '../timetable-profile.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as catchments from '../station-catchments.ts';
import * as accounts from '../line-accounts.ts';
import * as places from '../real-places.ts';
import * as bma from '../bangkok-population.ts';
import * as walk from '../walk-routing.ts';
import * as farePolicy from '../fare-policy.ts';
import * as simClock from '../simulation-clock.ts';
import * as funding from '../city-funding.ts';
import * as service from '../service-fleet.ts';
import * as routing from '../transit-routing.ts';
import * as runningSignals from '../running-signals.ts';
import * as signals from '../terminal-signals.ts';
import * as shared from '../shared-service.ts';
import * as rushService from '../rush-hour.ts';
import * as sandbox from '../sandbox-demand.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {blueCorridorLayout, BLUE_CORRIDOR_COST, BLUE_CORRIDOR_INTERVAL} from '../blue-corridor.ts';
import * as arl from '../arl-cohort.ts';
import arlSource from '../assets/arl-2018-02-01-0700.json' with {type:'json'};
import {arlCorridorLayout} from '../arl-corridor.ts';
const a=[100.5304,13.7443],b=[100.5409,13.7502];
const stations=[a,b].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Stop '+i}}));
const lines=[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:[a,b]},properties:{id:1}}];
const workerSrc=ts.transpile(readFileSync(new URL('../simulation.worker.ts',import.meta.url),'utf8').replaceAll('import.meta.url',JSON.stringify(import.meta.url)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function harness(seed=627, onClock=()=>{}, fetch, events={}) {
    let rng=seed;const math=Object.create(Math);math.random=()=>((rng=(Math.imul(1664525,rng)+1013904223)>>>0)/4294967296);
    const routeModules={...routing,
        findClockJourney:(...args)=>{onClock();events.clock?.(args);return routing.findClockJourney(...args);},
        findFastestJourney:(...args)=>{events.nominal?.(args);return routing.findFastestJourney(...args);},
        findAccessibleJourney:(...args)=>{events.accessible?.(args);return routing.findAccessibleJourney(...args);},
    };
    const boundModules=events.bound?{...transferBound,createRailTransferBound:(...args)=>{
        const bound=transferBound.createRailTransferBound(...args);
        return (a,b)=>{const possible=bound(a,b);events.bound(a,b,possible);return possible;};
    }}:transferBound;
    const timetableModules=events.timetable||events.components?{...timetable,chooseTimetableJourney:(...args)=>{
        events.timetable?.(args);return timetable.chooseTimetableJourney(...args);
    },forecastCallComponents:(...args)=>{
        const result=timetable.forecastCallComponents(...args);events.components?.(result);
        return result;
    }}:timetable;
    const walkModules=events.walk?{...walk,WalkGraph:class extends walk.WalkGraph{
        plan(...args){events.walk(args);return super.plan(...args);}
    }}:walk;
    const messages=[];
    let tick, cadence, count=0;
    const self={...(fetch?{fetch}:{}),postMessage:msg=>{messages.push(msg);events.message?.(msg);},setInterval:(fn,ms)=>(tick=fn,cadence=ms,++count),clearInterval:()=>{tick=null;cadence=undefined}};
    vm.runInNewContext(workerSrc.replace('function updateNetwork(', 'self.testJourney=(a,b)=>findRoute(a,b); self.testExchange={at:(t)=>{simTime=t}, arrive:(train,line,id)=>handleStationArrival(train,line,line.stationDistances.find(s=>s.id===id)), board:boardPassengers, add:(p)=>{allPassengers[p.id]=p}, fares:()=>fareReceipts}; self.testLines=()=>({lines:simLines,stations:simStations,trains,queues:stationQueues,passengers:allPassengers}); self.testNyc=(pack,costs,extended)=>{if(!pack){nycGround=costs;return;}const data={demand:pack,ground:costs};if(extended)nycExtended=data;else nycBase=data;applyNycDataset();}; self.testNycAccess=nycStationAccess; self.testForecastBase=()=>timedProfile?.base; function updateNetwork('),{self,URL,TextDecoder,Response,Blob,DecompressionStream,Math:math,exports:{},require:(name)=>name.includes("rail-transfer-bound")?boundModules:name.includes("rail-stop-index")?stopIndex:name.includes("nyc-interchanges")?nycTransfers:name.includes("rail-speed-zones")?speedZones:name.includes("inspector-telemetry")?inspector:name.includes("nyc-ground-mode")?nycMode:name.includes("nyc-demand")?nyc:name.includes("career-finance")?career:name.includes("timetable-profile")?timetableModules:name.includes("arl-cohort")?arl:name.includes("arl-2018-02-01")?{default:arlSource}:name.includes("running-signals")?runningSignals:name.includes("terminal-signals")?signals:name.includes("real-places")?places:name.includes("station-catchments")?catchments:name.includes("line-accounts")?accounts:name.includes("fare-policy")?farePolicy:name.includes("walk-routing")?walkModules:name.includes("bangkok-population")?bma:name.includes("simulation-clock")?simClock:name.includes("city-funding")?funding:name.includes("transit-routing")?routeModules:name.includes("shared-service")?shared:name.includes("rush-hour")?rushService:name.includes("sandbox-demand")?sandbox:service});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const last=(type)=>messages.findLast(m=>m.type===type)?.payload;
    send('UPDATE_NETWORK',{lines,stations,revision:1});
    const received=type=>messages.filter(m=>m.type===type).map(m=>m.payload);
    return {send,last,received,tick:()=>tick(),cadence:()=>cadence,starts:()=>count, inspectLines:()=>self.testLines(),loadNyc:(p,costs,extended=false)=>self.testNyc(p,costs,extended),nycAccess:self.testNycAccess,forecastBase:self.testForecastBase, journey:self.testJourney, exchange:self.testExchange};
}
test('a route fleet defaults for old saves and persists valid dispatch sizes',()=>{
    assert.equal(normalizeLayout({lines,stations}).lines[0].properties.fleet,4);
    const line={...lines[0],properties:{...lines[0].properties,fleet:7}};
    assert.equal(normalizeLayout({lines:[line],stations}).lines[0].properties.fleet,7);
    assert.equal(service.fleetSize(1e8),4);
    assert.ok(service.estimatedHeadway(2000,2,6)<service.estimatedHeadway(2000,2,3));
});
test('worker dispatch and terminal withdrawal update actual fleet without resetting time',()=>{
    const w=harness();
    assert.equal(w.last('SERVICE_STATE')[1].active,4);
    w.send('START');w.tick();
    const firstTime=w.last('TICK').simTime;
    w.send('SET_FLEET',{id:1,count:6});
    assert.equal(w.last('SERVICE_STATE')[1].active,6);
    w.tick();
    assert.equal(w.last('TICK').trains.features.length,6);
    w.send('SET_FLEET',{id:1,count:2});
    assert.equal(w.last('SERVICE_STATE')[1].retiring,4);
    for(let i=0;i<60;i++)w.tick();
    assert.equal(w.last('TICK').trains.features.length,2);
    assert.ok(w.last('TICK').simTime>firstTime);
});
test('six dispatched trains charge more than four in the same sim tick',()=>{
    const x=harness(),y=harness();
    y.send('SET_FLEET',{id:1,count:6});
    for(const w of [x,y]){w.send('START');w.tick();}
    const four=x.last('TICK'),six=y.last('TICK'),extra=2*service.TRAIN_CREW_PER_HOUR*12/3600;
    // The newcomers pay crew while departing the platform, before their first
    // moving tick. Use the ledger directly rather than subtracting $5bn floats.
    assert.ok(Math.abs(six.lineAccounts[1].crew-four.lineAccounts[1].crew-extra)<1e-9);
    assert.ok(Math.abs(six.operatingSpend-four.operatingSpend-extra)<1e-9);
    assert.ok(Math.abs(four.budget-six.budget-extra)<1e-6);
});

test('terminal departures leave on slots, not immediately; inadequate fleet misses slots',()=>{
    const w=harness();
    w.send('UPDATE_NETWORK',{lines:lines.map(l=>({...l,properties:{...l.properties,interval:120,fleet:1}})),stations,revision:2});
    w.send('START');
    for(let i=0;i<9;i++)w.tick();
    assert.deepEqual(Array.from(w.last('TICK').services[1].recent),[]);
    w.tick();
    const first=w.last('TICK').services[1];
    assert.equal(first.recent.length,1);
    assert.equal(first.recent[0].at,120);
    assert.equal(first.missed,1);
    assert.deepEqual({...first.dispatchReliability},{onTime:1,late:0,canceled:1,pending:0,lateSeconds:0});
    assert.deepEqual([first.recent[0].scheduledAt,first.recent[0].scheduleDelaySeconds],[120,0]);
    for(let i=0;i<90;i++)w.tick();
    const actual=w.last('TICK').services[1];
    assert.ok(actual.recent.length>=3);
    assert.ok(actual.recent.every(d=>d.at%120===0));
    assert.ok(actual.missed>first.missed);
    const byTerminal=new Set(actual.recent.map(d=>d.at+':'+d.stationId));
    assert.equal(byTerminal.size,actual.recent.length);
});
test('interval choices preserve old auto saves and align even with a clock restored off tick',()=>{
    assert.equal(normalizeLayout({lines,stations}).lines[0].properties.interval,0);
    const timed={...lines[0],properties:{...lines[0].properties,interval:240}};
    assert.equal(normalizeLayout({lines:[timed],stations}).lines[0].properties.interval,240);
    assert.equal(service.scheduledSlot(236,248,240),1);
    assert.equal(service.scheduledSlot(248,260,240),null);
});

test('express uses existing geometry, skips its middle stop, and cannot exist without its root',()=>{
    const x=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const local={...lines[0],geometry:{type:'LineString',coordinates:[a,x,b]},properties:{id:1,cost:10,fleet:1}};
    const express={...lines[0],id:2,properties:{id:2,sharedWith:1,cost:999,fleet:8}};
    const network=normalizeLayout({lines:[local,express],stations:[...stations,{type:'Feature',id:3,geometry:{type:'Point',coordinates:x},properties:{id:3,name:'Middle'}}]});
    assert.equal(network.lines[1].properties.cost,0);
    assert.deepEqual(network.lines[0].geometry,network.lines[1].geometry);
    assert.deepEqual(normalizeLayout({lines:[express],stations}).lines,[]);
    const w=harness();
    w.send('UPDATE_NETWORK',{...network,revision:3});
    w.send('PLAN_JOURNEY',{origin:a,destination:b,request:1});
    assert.equal(w.last('JOURNEY_PLAN_RESULT').route.legs[0].lineId,2);
    w.send('PLAN_JOURNEY',{origin:x,destination:b,request:2});
    assert.equal(w.last('JOURNEY_PLAN_RESULT').route.legs[0].lineId,1);
});

function playRush(fleet,interval) {
    const w=harness();
    const corridor=rushService.CORRIDOR;
    const stations=corridor.map(s=>({type:'Feature',id:s.id,geometry:{type:'Point',coordinates:s.coords},properties:{id:s.id,name:s.name}}));
    const lines=[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:corridor.map(s=>s.coords)},properties:{id:1,fleet,interval}}];
    w.send('SET_RUSH',{enabled:true});
    w.send('RESTORE_PROGRESS',{simTime:rushService.RUSH_START,budget:rushService.RUSH_BUDGET-(fleet-1)*rushService.TRAIN_PURCHASE});
    w.send('UPDATE_NETWORK',{lines,stations,revision:2});
    w.send('START');
    for(let i=0;i<175;i++)w.tick();
    return w.last('TICK').rush;
}
test('rush challenge can be lost or won by changing actual service',()=>{
    const base=playRush(1,360),improved=playRush(4,120);
    assert.equal(base.done,true);
    assert.equal(improved.done,true);
    assert.equal(base.passed,false,JSON.stringify(base));
    assert.ok(base.rail>0&&base.car>0&&base.walk>0,JSON.stringify(base));
    assert.equal(improved.passed,true,JSON.stringify(improved));
    assert.ok(improved.arrived>base.arrived);
    assert.ok(improved.car<base.car);
    assert.equal(improved.rail+improved.car+improved.walk,500);
});

test('planner returns a connected walk-and-ride when the closest stop is isolated',()=>{
    const w=harness(), near=[a[0]-.003,a[1]], isolated={...stations[0],id:3,
        geometry:{type:'Point',coordinates:near},properties:{id:3,name:'Isolated'}};
    w.send('UPDATE_NETWORK',{lines,stations:[...stations,isolated],revision:2});
    w.send('PLAN_JOURNEY',{origin:near,destination:b,request:77});
    const plan=w.last('JOURNEY_PLAN_RESULT');
    assert.equal(plan.request,77);
    assert.equal(plan.route.legs[0].fromStationId,1);
    assert.ok(plan.walkToStationTime>0);
});
test('running costs appear on the first tick, reconcile to budget, and are not fares',()=>{
    const w=harness();
    const budget=5e9;
    w.send('RESTORE_PROGRESS',{simTime:0,budget});
    w.send('START');w.tick();
    const t=w.last('TICK');
    assert.equal(t.fareReceipts,0);
    assert.ok(t.operatingSpend>0 && t.simTime<3600);
    assert.ok(Math.abs(budget-t.budget-t.operatingSpend)<.001);
});

test('terminal planner forecast and first simulated departure agree at an off-tick restored clock',()=>{
    const w=harness();
    w.send('RESTORE_PROGRESS',{simTime:4,budget:5e9});
    w.send('UPDATE_NETWORK',{lines:lines.map(l=>({...l,properties:{...l.properties,interval:120,fleet:4}})),stations,revision:2});
    w.send('PLAN_JOURNEY',{origin:a,destination:b,request:1});
    const forecast=w.last('JOURNEY_PLAN_RESULT').route.legs[0].scheduledBoarding;
    assert.equal(forecast,124);
    w.send('START');
    for(let i=0;i<10;i++)w.tick();
    const first=w.last('TICK').services[1].recent.find(d=>d.stationId===1);
    assert.equal(first.at,forecast);
    assert.equal(first.scheduledAt,124);
    assert.equal(first.scheduleDelaySeconds,0);
});

test('switching an already moving fleet to a schedule does not promise an empty terminal slot',()=>{
    const w=harness();
    w.send('SET_INTERVAL',{id:1,interval:120});
    w.send('PLAN_JOURNEY',{origin:a,destination:b,request:1});
    assert.equal(w.last('JOURNEY_PLAN_RESULT').route.legs[0].scheduledBoarding,undefined);
});

test('playback changes timer cadence but never physics steps, station outcomes or budget',()=>{
    const normal=harness(), fast=harness();
    fast.send('SET_SPEED',{speed:4});
    assert.equal(fast.starts(),0,'setting speed while paused must not run');
    normal.send('START');fast.send('START');
    assert.equal(normal.cadence(),100);assert.equal(fast.cadence(),25);
    for(let i=0;i<40;i++){normal.tick();fast.tick();}
    assert.equal(fast.last('TICK').simTime,480);
    assert.equal(fast.last('TICK').simTime,normal.last('TICK').simTime);
    assert.equal(fast.last('TICK').budget,normal.last('TICK').budget);
    assert.equal(JSON.stringify(fast.last('TICK').trains), JSON.stringify(normal.last('TICK').trains));
    fast.send('SET_SPEED',{speed:2});assert.equal(fast.cadence(),50);
    fast.send('START');assert.equal(fast.starts(),2,'duplicate Start must not add a timer');
    fast.send('PAUSE');assert.equal(fast.cadence(),undefined);
    assert.equal(fast.last('CHECKPOINT').progress.simTime,480);
    fast.send('START');fast.tick();assert.equal(fast.last('TICK').simTime,492);
});

test('Rush Hour scheduling and scoring stay at normal speed even with a speed request',()=>{
    const w=harness();
    w.send('SET_SPEED',{speed:4});w.send('START');
    assert.equal(w.cadence(),25);
    w.send('SET_RUSH',{enabled:true});assert.equal(w.cadence(),100);
    w.send('SET_SPEED',{speed:2});assert.equal(w.cadence(),100);
    w.tick();assert.equal(w.last('TICK').simTime,12);
});

test('on the same Sandbox draws, price changes demand and actual collected ticket sales',()=>{
    const play=cents=>{
        const w=harness();
        w.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:cents});
        w.send('GET_DEMAND_GRID');
        w.send('START');
        for(let i=0;i<237;i++)w.tick();
        return w.last('TICK');
    };
    const cheap=play(60),premium=play(240);
    assert.deepEqual(cheap.fareComparison,premium.fareComparison);
    assert.ok(cheap.fareComparison.samples>100);
    assert.ok(cheap.sandboxModes.rail>premium.sandboxModes.rail);
    assert.ok(cheap.totalRidership>premium.totalRidership);
    assert.ok(premium.totalRidership>0);
    for(const [p,cents] of [[cheap,60],[premium,240]]){
        assert.ok(Math.abs(p.fareReceipts-p.totalRidership*cents/100)<.001);
        assert.ok(p.operatingSpend>0);
    }
});

test('an explicit Sandbox fare persists on a checkpoint and Rush rejects fare changes',()=>{
    const w=harness();
    w.send('SET_FARE',{cents:60});
    assert.equal(w.last('CHECKPOINT').progress.fareCents,60);
    assert.equal(w.last('CHECKPOINT').reason,'fare');
    w.send('SET_RUSH',{enabled:true});
    w.send('SET_FARE',{cents:240});
    w.send('START');w.tick();
    assert.equal(w.last('TICK').fareCents,undefined);
    assert.equal(w.last('TICK').fareComparison,undefined);
});

test('all line accounts and shared stations reconcile with the whole-network ledger and tickets across transfers',()=>{
    const w=harness();
    const chain=[[100.5018,13.7445],[100.5155,13.7384],[100.5292,13.7324]];
    const stops=chain.map((coordinates,i)=>({type:'Feature',id:i+1,properties:{id:i+1,name:'Interchange '+i},geometry:{type:'Point',coordinates}}));
    const tracks=[0,1].map(i=>({type:'Feature',id:i+1,properties:{id:i+1,fleet:4},geometry:{type:'LineString',coordinates:chain.slice(i,i+2)}}));
    w.send('UPDATE_NETWORK',{stations:stops,lines:tracks,revision:2});
    w.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
    w.send('GET_DEMAND_GRID');w.send('START');
    for(let i=0;i<400;i++)w.tick();
    const t=w.last('TICK'),accountList=Object.values(t.lineAccounts);
    assert.ok(t.transfersDelivered>0);
    assert.ok(t.lineAccounts[1].revenue>0&&t.lineAccounts[2].revenue>0);
    assert.ok(Math.abs(accountList.reduce((sum,a)=>sum+a.revenue,0)-t.fareReceipts)<1e-7);
    assert.ok(Math.abs(accountList.reduce((sum,a)=>sum+a.movement+a.crew,t.stationOverhead)-t.operatingSpend)<1e-7);
    assert.ok(Math.abs(t.fareReceipts-1.2*t.totalRidership)<1e-7);
});

test('a transfer splits one ticket by boarded segment distance, not two fares',()=>{
    const legs=[{lineId:10,meters:1500},{lineId:12,meters:500}];
    assert.deepEqual(accounts.ticketShares(2.4,legs).map(x=>[x.lineId,Math.round(x.amount*100)]),[[10,180],[12,60]]);
    assert.equal(accounts.ticketShares(2.4,legs).reduce((sum,s)=>sum+s.amount,0),2.4);
});

test('a custom Bangkok line away from demo anchors attracts local riders without paying disconnected lines',()=>{
    const endpoints=[[100.465,13.742],[100.486,13.746],[100.511,13.747]];
    const stations=endpoints.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Custom '+i}}));
    const run=(connected,price=120)=>{
        const w=harness();
        const tracks=[{type:'Feature',id:41,geometry:{type:'LineString',coordinates:connected?endpoints:[[100.23,13.81],[100.26,13.83]]},
            properties:{id:41,fleet:2}}];
        w.send('UPDATE_NETWORK',{lines:tracks,stations,revision:2});
        w.send('RESTORE_PROGRESS',{simTime:0,budget:5e9,fareCents:price});
        w.send('GET_DEMAND_GRID');w.send('START');
        for(let i=0;i<220;i++)w.tick();
        return w.last('TICK');
    };
    const good=run(true),bad=run(false),budgetFare=run(true,60);
    assert.equal(good.catchmentDemand.stops,3);
    assert.ok(good.catchmentDemand.attempts>100);
    assert.ok(good.catchmentDemand.rail>20);
    assert.ok(good.totalRidership>=30);
    assert.ok(Math.abs(good.fareReceipts-1.2*good.totalRidership)<.001);
    assert.ok(Math.abs(good.servicePayments-2.4*good.totalRidership)<.001);
    assert.equal(good.lineAccounts[41].support,good.servicePayments);
    assert.ok(budgetFare.totalRidership>good.totalRidership);
    assert.ok(budgetFare.fareReceipts+budgetFare.servicePayments>budgetFare.operatingSpend);
    assert.equal(bad.servicePayments,0);
    assert.equal(bad.totalRidership,0);
    assert.equal(bad.fareReceipts,0);
    assert.equal(bad.catchmentDemand.attempts,0);
});

test('the mapped MRT corridor is one timed local service serving all six stations in order',()=>{
    const {lines,stations}=blueCorridorLayout();
    assert.equal(lines[0].geometry.coordinates.length,90);
    assert.equal(lines[0].properties.cost+stations.reduce((sum,s)=>sum+s.properties.cost,0),BLUE_CORRIDOR_COST);
    const w=harness();
    w.send('BUILD_INFRASTRUCTURE',{cost:BLUE_CORRIDOR_COST});
    w.send('UPDATE_NETWORK',{lines,stations,revision:2});
    const {lines:simLines,stations:simStops}=w.inspectLines();
    const served=Array.from(simLines[1].stationDistances);
    assert.deepEqual(served.map(stop=>simStops[stop.id].name),
        ['BL28 Hua Lamphong','BL29 Wat Mangkon','BL30 Sam Yot','BL31 Sanam Chai','BL32 Itsaraphap','BL01 Tha Phra']);
    assert.deepEqual(served.map(stop=>stop.index),[0,10,19,43,66,89]);
    assert.ok(Math.abs(simLines[1].length-6163.43)<1);
    assert.equal(w.last('SERVICE_STATE')[1].active,4);
    w.send('START');
    for(let i=0;i<90;i++)w.tick();
    const events=w.last('TICK').services[1].recent;
    assert.ok(events.some(d=>d.stationId===1)&&events.some(d=>d.stationId===6));
    assert.ok(events.every(d=>d.at%BLUE_CORRIDOR_INTERVAL===0));
});

test('historical replay preserves each measured station pair and releases it once',()=>{
    const replay=arl.makeArlReplay(arlSource), matrix=Array.from({length:8},()=>Array(8).fill(0));
    assert.deepEqual(replay.advanceTo(arl.ARL_START-1),[]);
    const first=replay.advanceTo(arl.ARL_START);
    assert.equal(first.length,1);
    assert.deepEqual(replay.advanceTo(arl.ARL_START),[]);
    const cohorts=[...first,...replay.advanceTo(arl.ARL_END)];
    assert.equal(cohorts.length,300);
    const trips=cohorts.flatMap(c=>c.trips);
    assert.equal(new Set(trips.map(t=>t.id)).size,5647);
    for(const {origin,destination} of trips)matrix[8-Number(origin.slice(1))][8-Number(destination.slice(1))]++;
    assert.deepEqual(matrix,arlSource.trips);
    replay.reset(); assert.deepEqual(replay.advanceTo(arl.ARL_START),first);
});

test('historical replay boards real station pairs, conserves trips, and responds to fleets without subsidy',()=>{
    const run=(fleet,interval)=>{
        const w=harness();
        w.send('SET_ARL',{enabled:true});
        w.send('RESTORE_PROGRESS',{simTime:arl.ARL_START,budget:100e6});
        w.send('UPDATE_NETWORK',{...arlCorridorLayout(fleet,interval),revision:2});
        assert.equal(w.inspectLines().lines[1].stationDistances.length,8);
        w.send('START');
        for(let i=0;i<(arl.ARL_DRAIN_END-arl.ARL_START)/12;i++){
            w.tick();
            const s=w.last('TICK').arl;
            assert.equal(s.released,s.arrived+s.waiting+s.onboard+s.unserved);
        }
        const result=w.last('TICK');
        assert.equal(result.arl.released,5647);
        assert.equal(result.arl.done,true);
        assert.equal(result.arl.unserved,0);
        assert.equal(result.simTime,arl.ARL_DRAIN_END);
        assert.equal(result.servicePayments,0);
        assert.ok(Math.abs(result.fareReceipts-1.2*result.arl.arrived)<0.001);
        return result.arl;
    };
    const limited=run(2,360),strong=run(10,240);
    assert.ok(strong.arrived>limited.arrived,JSON.stringify({limited,strong}));
    assert.ok(strong.arrived>3500,JSON.stringify(strong));
    assert.equal(strong.waiting,0);
});

test('shared terminal worker dispatches one pattern first, then the other after actual outbound clearance rather than dropping its slot',()=>{
  const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
  const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'S'+(i+1)}}));
  const serviceLines=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},
    properties:{id,interval:120,fleet:2,...(id===2?{sharedWith:1}:{})}}));
  w.send('UPDATE_NETWORK',{lines:serviceLines,stations:stops,revision:3});
  w.send('PLAN_JOURNEY',{origin:a,destination:b,request:54});
  const plan=w.last('JOURNEY_PLAN_RESULT').route;
  assert.ok(plan?.legs.length);
  assert.equal(plan.legs[0].scheduledBoarding,undefined,'no exact on-time boarding claims across a contested shared throat');
  w.send('START');
  for(let i=0;i<10;i++)w.tick();
  const start=w.last('TICK').services;
  assert.equal(start[1].recent.length,2);assert.equal(start[2].recent.length,0);
  assert.equal(start[2].signalHeld,2);
  assert.equal(start[2].missed,2);
  assert.deepEqual({...start[1].dispatchReliability},{onTime:2,late:0,canceled:0,pending:0,lateSeconds:0});
  assert.deepEqual({...start[2].dispatchReliability},{onTime:0,late:0,canceled:0,pending:2,lateSeconds:0});
  let released;
  const movements=[];
  for(let i=0;i<7;i++){
    w.tick();const t=w.last('TICK');
    movements.push({at:t.simTime,held:t.services[2].signalHeld,first:t.services[2].recent[0]?.at});
    if(t.services[2].recent.length){released=t;break;}
  }
  assert.ok(released,'late service must run before the next 120s slot');
  assert.equal(released.services[2].recent.length,2);
  const later=released.services[2].recent[0].at;
  assert.ok(later>120&&later<240);
  assert.equal(released.services[2].signalHeld,0);
  assert.equal(released.services[2].signalSeconds,2*(later-120));
  assert.deepEqual({...released.services[2].dispatchReliability},{onTime:0,late:2,canceled:0,pending:0,lateSeconds:2*(later-120)});
  assert.ok(released.services[2].recent.every(d=>d.scheduledAt===120&&d.scheduleDelaySeconds===later-120));
  assert.equal(start[1].recent[0].at,120);
  assert.ok(movements.some(m=>m.held===2),'a reserved train cannot depart while leader remains inside protected distance');
});

test('shared automatic local and express start from terminal sidings instead of stacking two moving trains at the same point',()=>{
  const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
  const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'S'+(i+1)}}));
  const rail=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},properties:{id,interval:0,fleet:2,...(id===2?{sharedWith:1}:{})}}));
  w.send('UPDATE_NETWORK',{lines:rail,stations:stops,revision:3});w.send('WATCH_INSPECTOR',{stationId:1});
  w.send('START');w.tick();
  let t=w.last('TICK');assert.equal(t.services[1].recent.length,2);assert.equal(t.services[2].signalHeld,2);
  const inspector=w.last('INSPECTOR_TELEMETRY').station;
  assert.deepEqual(Array.from(inspector.heldDepartures,h=>h.heldAt),[1,3]);
  assert.ok(inspector.heldDepartures.every(h=>h.lineId===2));
  assert.ok(inspector.upcoming.some(r=>r.lineId===1),'independent numeric estimates still exist');
  assert.ok(inspector.upcoming.every(r=>r.lineId!==2));
  for(let i=0;i<6;i++)w.tick();
  t=w.last('TICK');
  assert.equal(t.services[2].recent.length,2);
  assert.ok(t.services[2].recent.every(d=>d.at>12));
  assert.equal(t.services[2].missed,0);
  assert.equal(w.last('INSPECTOR_TELEMETRY').station.heldDepartures,undefined);
  assert.equal(t.services[2].dispatchReliability,undefined);
  assert.ok(t.services[2].recent.every(d=>d.scheduledAt===undefined&&d.scheduleDelaySeconds===undefined));
});

test('an unrelated live construction keeps waiting riders, onboard riders and existing trains',()=>{
    const w=harness();
    const chain=[[100.5018,13.7445],[100.5155,13.7384],[100.5292,13.7324]];
    const stops=chain.map((coordinates,i)=>({type:'Feature',id:i+1,properties:{id:i+1,name:'Transfer '+i},geometry:{type:'Point',coordinates}}));
    const tracks=[0,1].map(i=>({type:'Feature',id:i+1,properties:{id:i+1,fleet:2,interval:180},geometry:{type:'LineString',coordinates:chain.slice(i,i+2)}}));
    w.send('UPDATE_NETWORK',{stations:stops,lines:tracks,revision:2});
    w.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
    w.send('GET_DEMAND_GRID');w.send('START');
    for(let i=0;i<260;i++){
        const state=w.inspectLines();
        if(state.trains.some(t=>t.passengers.length)&&Object.values(state.queues).some(q=>q.length))break;
        w.tick();
    }
    const state=w.inspectLines(),prior=w.last('TICK');
    const onboard=state.trains.flatMap(t=>Array.from(t.passengers,p=>p.id));
    const queued=Object.values(state.queues).flatMap(q=>Array.from(q,p=>p.id));
    const before=new Map([...state.trains].map(t=>[t.id,{point:t.distanceAlongLine,riders:Array.from(t.passengers,p=>p.id)}]));
    assert.ok(onboard.length&&queued.length);
    const extra=[{id:9,properties:{id:9,name:'Unrelated work'},geometry:{type:'Point',coordinates:[100.609,13.791]},type:'Feature'}];
    const blueprint={id:7,properties:{id:7,fleet:2},geometry:{type:'LineString',coordinates:[[100.607,13.791],[100.609,13.791]]},type:'Feature'};
    w.send('UPDATE_NETWORK',{stations:[...stops,...extra],lines:[...tracks,blueprint],revision:3,additive:true});
    const after=w.inspectLines();
    assert.ok(after.stations[9]&&after.lines[7]);
    assert.equal(after.trains.length,before.size);
    for(const tr of after.trains){
        assert.equal(tr.distanceAlongLine,before.get(tr.id)?.point);
        assert.deepEqual(Array.from(tr.passengers,p=>p.id),before.get(tr.id).riders);
    }
    assert.deepEqual(Object.values(after.queues).flatMap(q=>Array.from(q,p=>p.id)),queued);
    assert.deepEqual(Object.keys(after.passengers).map(Number).sort((a,b)=>a-b),[...queued,...onboard].sort((a,b)=>a-b));
    for(let i=0;i<260;i++)w.tick();
    assert.ok(w.last('TICK').totalRidership>prior.totalRidership);
    assert.ok(Math.abs(w.last('TICK').fareReceipts-w.last('TICK').totalRidership*1.2)<1e-7);
    // A different topology (stop removed) is not treated as an unrelated add.
    w.send('UPDATE_NETWORK',{stations:[stops[0],stops[2],...extra],lines:[...tracks,blueprint],revision:4,additive:true});
    assert.equal(Object.keys(w.inspectLines().passengers).length,0);
});

test('worker: express stops behind a dwelling local, earns no movement charge while held, and restarts only when the leader clears',()=>{
  const w=harness();
  const pts=[[100.48,13.75],[100.5,13.75],[100.524,13.75]],stops=pts.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'S'+i}}));
  const rails=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:pts},properties:{id,fleet:1,interval:0,...(id===2?{sharedWith:1}:{})}}));
  w.send('UPDATE_NETWORK',{lines:rails,stations:stops,revision:2});
  const net=w.inspectLines(),local=net.trains.find(t=>t.lineId===1),express=net.trains.find(t=>t.lineId===2);
  const platform=net.lines[1].stationDistances[1].distance;
  Object.assign(local,{state:'dwelling',currentStationIndex:1,distanceAlongLine:platform,direction:1,speed:0,dwellTimeRemaining:192});
  Object.assign(express,{state:'moving',currentStationIndex:-1,distanceAlongLine:platform-470,direction:1,speed:22.22});
  let observedStop=false,previousMovement=0,previousPos=express.distanceAlongLine;
  w.send('START');
  for(let i=0;i<15;i++){
    w.tick();const tick=w.last('TICK');
    assert.equal(local.distanceAlongLine,platform);
    assert.ok(platform-express.distanceAlongLine>=125-1e-7,'express must keep a full train length plus margin');
    if(express.speed===0){
      observedStop=true;
      assert.equal(express.distanceAlongLine,previousPos);
      assert.equal(tick.lineAccounts[2].movement,previousMovement);
      assert.equal(tick.services[2].runningLimited,1);
    }
    previousPos=express.distanceAlongLine;previousMovement=tick.lineAccounts[2].movement;
  }
  assert.equal(observedStop,true);
  const heldAt=express.distanceAlongLine;
  for(let i=0;i<6;i++)w.tick();
  assert.ok(express.distanceAlongLine>heldAt+200);
  assert.ok(local.distanceAlongLine-express.distanceAlongLine>=125-1e-7);
});

test('worker: shared service full running loop keeps order through passing opposite directions, dwell and terminal reversal',()=>{
  const w=harness();
  const pts=Array.from({length:5},(_,i)=>[100.50+i*.006,13.74+i*.001]);
  const stops=pts.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Test '+i}}));
  const rails=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:pts},properties:{id,fleet:4,interval:0,...(id===2?{sharedWith:1}:{})}}));
  w.send('UPDATE_NETWORK',{lines:rails,stations:stops,revision:3});w.send('START');
  let through=0,both=false,limited=0,lastOrder=new Map();let minGap=Infinity;
  for(let tick=0;tick<270;tick++){
    w.tick();const n=w.inspectLines(),payload=w.last('TICK');
    const display=Object.values(payload.services);
    limited+=display.reduce((a,s)=>a+s.runningLimited,0);
    const main=n.trains.filter(t=>!(t.state==='dwelling'&&(t.currentStationIndex===0||t.currentStationIndex===n.lines[t.lineId].stationDistances.length-1)));
    both ||= main.some(t=>t.direction===1)&&main.some(t=>t.direction===-1);
    const order=new Map();
    for(let i=0;i<main.length;i++)for(let j=i+1;j<main.length;j++){
       const a=main[i],b=main[j];if(a.direction!==b.direction)continue;
       const sign=Math.sign((a.distanceAlongLine-b.distanceAlongLine)*a.direction);
       const key=[a.id,b.id,a.direction].join(':');
       order.set(key,sign);
       if(lastOrder.has(key))assert.equal(sign,lastOrder.get(key),'no overtake in one tick');
       const gap=Math.abs(a.distanceAlongLine-b.distanceAlongLine);
       if(gap<minGap)minGap=gap;
       assert.ok(gap>=125-1e-7,'physically separated consists: '+gap);
       through++;
    }
    lastOrder=order;
  }
  assert.ok(both&&through>100&&limited>100&&Number.isFinite(minGap));
  const s=w.last('TICK').services;
  assert.ok(s[1].recent.some(r=>r.stationId===5)&&s[2].recent.some(r=>r.stationId===1));
});

test('planner forecasts a real intermediate platform event, then the finite train actually reaches that stop on the same tick',()=>{
 const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
 const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'P'+i}}));
 w.send('RESTORE_PROGRESS',{simTime:4,budget:5e9});
 w.send('UPDATE_NETWORK',{lines:[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:coords},properties:{id:1,interval:120,fleet:1}}],stations:stops,revision:2});
 w.send('PLAN_JOURNEY',{origin:mid,destination:b,request:63});
 const r=w.last('JOURNEY_PLAN_RESULT').route;
 assert.equal(r.legs[0].fromStationId,2);assert.equal(r.legs[0].toStationId,3);
 assert.ok(r.timetableCandidates>1&&r.homeWait>0);
 const estimated=r.legs[0].forecastBoarding;assert.ok(estimated>124);
 w.send('START');let actual;
 for(let i=0;i<80;i++){w.tick();const t=w.inspectLines().trains[0];if(t.state==='dwelling'&&t.currentStationIndex===1){actual=w.last('TICK').simTime;break;}}
 assert.equal(actual,estimated); // no crowds, no late trains in this controlled run
});

test('career fees accrue across partial boundaries and a restored save never repays a charge or changes other rulesets',()=>{
 const w=harness();w.send('SET_CAREER');
 w.send('RESTORE_PROGRESS',{simTime:25200,budget:3e9});
 w.send('BUILD_INFRASTRUCTURE',{cost:1_000_000});w.send('SET_FARE',{cents:60});w.send('START');
 for(let i=1;i<=24;i++)w.tick();
 let t=w.last('TICK');assert.equal(t.budget,3e9-1_000_000);assert.equal(t.operatingSpend,0);
 w.tick();t=w.last('TICK');assert.ok(t.operatingSpend>0);assert.equal(t.lineAccounts[1].crew,0);
 for(let i=25;i<50;i++)w.tick();
 w.send('PAUSE');const cp=w.last('CHECKPOINT').progress;
 assert.equal(cp.careerClock.at,cp.simTime);assert.ok(cp.careerClock.fleet.length);
 const other=harness();other.send('SET_CAREER');other.send('RESTORE_PROGRESS',JSON.parse(JSON.stringify(cp)));
 other.send('SET_RUSH',{enabled:true});other.send('SET_ARL',{enabled:true});
 other.send('START');w.send('START');
 for(let i=50;i<75;i++){w.tick();other.tick();}
 const before=w.last('TICK'),after=other.last('TICK');
 assert.equal(after.budget,before.budget);
 assert.equal(after.fareCents,300);assert.equal(after.servicePayments,0);assert.equal(after.funding,undefined);assert.equal(after.rush,undefined);assert.equal(after.arl,undefined);
 assert.equal(after.lineAccounts[1].crew,4*125*365/4);
 assert.ok(Math.abs(after.budget-(cp.budget-after.operatingSpend))<.001);
});

test('NYC L starter drives the census-weighted worker through a full morning service hour',()=>{
 const data=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-corridor-job-pairs-2024.json.gz',import.meta.url))));
 const ground=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-ground-alternatives.json.gz',import.meta.url))));
 const records=[];
 for(const seed of [38,627,2991]){
    const w=harness(seed);
    w.send('SET_CITY',{city:'new-york'});w.loadNyc(nyc.buildNycDemand(data),nycMode.nycGroundCosts(ground));
    w.send('UPDATE_NETWORK',{...nycCorridorLayout(),revision:2});
    w.send('START');
    for(let i=0;i<300;i++)w.tick();
    const x=w.last('TICK');
    assert.equal(x.nycDemand.jobs,124492);assert.equal(x.nycDemand.mappedAlternatives,true);
    assert.equal(x.simTime,28800);
    assert.ok(x.totalRidership>=320);
    assert.ok(x.fareReceipts+x.servicePayments>x.operatingSpend);
    assert.ok(Math.abs(x.fareReceipts-x.totalRidership*1.2)<.001);
    records.push({arrived:x.totalRidership,net:x.fareReceipts+x.servicePayments-x.operatingSpend});
 }
 console.log('NYC modeled starter',records);
});

test('the actual 6 and L use separate platforms; a +168 s call is missed, +180 s boards, and one fare settles',()=>{
    const w=harness(),l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const stations=[...l.stations,...six.stations],lines=[...l.lines,...six.lines];
    w.send('SET_CITY',{city:'new-york'});
    w.send('UPDATE_NETWORK',{lines,stations,revision:2});
    const {lines:services,trains,queues}=w.inspectLines();
    const route=w.journey(6,7); // Bedford Av to Grand Central via Union Sq.
    assert.ok(route);
    assert.deepEqual(Array.from(route.legs,leg=>[leg.lineId,leg.fromStationId,leg.toStationId,leg.transferTime]),[[1,6,3,0],[2,11,7,180]]);
    assert.equal(w.journey(7,6).transferTime,180);
    const feeder=trains.find(t=>t.lineId===1),onward=trains.find(t=>t.lineId===2);
    const rider={id:9876,originStationId:6,destinationStationId:7,route,currentLegIndex:0,spawnTime:9000,readyAt:9000,quotedFareCents:290};
    w.exchange.add(rider);feeder.passengers.push(rider);
    w.exchange.at(10000);w.exchange.arrive(feeder,services[1],3);
    assert.equal(queues[3].includes(rider),false);
    assert.equal(queues[11].includes(rider),true);
    assert.equal(rider.readyAt,10180);
    w.send('UPDATE_NETWORK',{lines,stations:[...stations,{...stations[0],id:77,properties:{id:77,name:'Unserved'},geometry:{type:'Point',coordinates:[-74.1,40.7]}}],revision:3,additive:true});
    const after=w.inspectLines();
    assert.ok(after.queues[11].includes(rider));
    onward.direction=-1;onward.currentStationIndex=4;onward.distanceAlongLine=after.lines[2].stationDistances[4].distance;
    w.exchange.at(10168);assert.equal(w.exchange.board(onward,after.lines[2],11),0);
    w.exchange.at(10180);assert.equal(w.exchange.board(onward,after.lines[2],11),1);
    assert.equal(after.queues[11].includes(rider),false);
    assert.equal(w.exchange.fares(),0);
    w.exchange.at(10300);w.exchange.arrive(onward,after.lines[2],7);
    assert.equal(w.exchange.fares(),2.9);
    assert.equal(after.passengers[rider.id],undefined);
    assert.equal(onward.passengers.includes(rider),false);
});

test('timetable planner uses the same mapped time in either boarding round',()=>{
    const calls=(stops)=>stops.map(([stop,at],vertex)=>({stop,at,vertex}));
    const table=timetable.indexTimetable([
        {line:1,train:1,calls:calls([['bedford',100],['L03',300]])},
        {line:2,train:2,calls:calls([['635',468],['grand',570]])},
        {line:2,train:3,calls:calls([['635',480],['grand',590]])}
    ]);
    const transfer=(from)=>from==='L03'?[{to:'635',seconds:180}]:[];
    const result=timetable.chooseTimetableJourney('bedford','grand',0,table,4,transfer);
    assert.equal(result.legs[1].forecastBoarding,480);
    assert.equal(result.legs[1].transferTime,180);
    assert.equal(result.legs[1].waitTime,0);
    assert.equal(timetable.chooseTimetableJourney('L03','grand',0,table,4,transfer),null);
    assert.equal(timetable.chooseTimetableJourney('bedford','grand',0,table),null);
});

test('a scheduled Bedford rider actually rides both trains through the full simulation loop',()=>{
    const w=harness(),l=nycCorridorLayout(),six=nycSixLayout(7,2);
    w.send('SET_CITY',{city:'new-york'});
    w.send('UPDATE_NETWORK',{lines:[...l.lines,...six.lines],stations:[...l.stations,...six.stations],revision:2});
    const route=w.journey(6,7),initial=w.inspectLines();
    const rider={id:9999,originStationId:6,destinationStationId:7,route,currentLegIndex:0,spawnTime:25200,readyAt:25200,quotedFareCents:290};
    w.exchange.add(rider);initial.queues[6].push(rider);
    let first,walk,second,arrived;
    w.send('START');
    for(let i=0;i<360;i++){
        w.tick();
        const tick=w.last('TICK'),live=w.inspectLines(),carrier=live.trains.find(t=>t.passengers.includes(rider));
        if(carrier?.lineId===1)first??=tick.simTime;
        if(live.queues[11].includes(rider)){
            walk??=tick.simTime;
            if(tick.simTime<rider.readyAt)assert.equal(tick.stationQueues[11],0);
        }
        if(carrier?.lineId===2)second??=tick.simTime;
        if(!(rider.id in live.passengers)){arrived=tick.simTime;break;}
    }
    assert.ok(first&&walk&&second&&arrived);
    assert.ok(first<walk&&second-walk>=180&&arrived>second);
    assert.equal(w.last('TICK').transfersDelivered,1);
    assert.equal(w.last('TICK').fareReceipts,2.9);
});

test('the L and 6 use expanded Census commutes with mapped access and earn real transfer journeys',()=>{
 const data=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-l-6-job-pairs-2024.json.gz',import.meta.url))));
 const ground=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-l-6-ground-alternatives.json.gz',import.meta.url))));
 const l=nycCorridorLayout(),six=nycSixLayout(7,2),stations=[...l.stations,...six.stations];
 assert.equal(data.meta.primaryJobs,306779);assert.equal(data.tracts.length,215);
 assert.equal(data.jobs.length,27379);assert.equal(ground.stationAccess.length,16);
 const alternatives=nycMode.nycGroundCosts(ground);
 for(const platform of six.stations)assert.ok(data.tracts.some((_,i)=>Number.isFinite(alternatives.access(i,platform.geometry.coordinates,false))));
 const w=harness(627);
 w.send('SET_CITY',{city:'new-york'});w.loadNyc(nyc.buildNycDemand(data),alternatives,true);
 w.send('UPDATE_NETWORK',{lines:[...l.lines,...six.lines],stations,revision:2});
 w.send('START');
 for(let i=0;i<300;i++)w.tick();
 const x=w.last('TICK');
 assert.equal(x.nycDemand.jobs,306779);assert.equal(x.nycDemand.mappedAlternatives,true);
 assert.equal(x.simTime,28800);
 assert.ok(x.totalRidership>400);
 assert.ok(x.transfersDelivered>0);
 assert.ok(Math.abs(x.fareReceipts-x.totalRidership*1.2)<.001);
 console.log('NYC two-line census service', {arrived:x.totalRidership,transfers:x.transfersDelivered,net:x.fareReceipts+x.servicePayments-x.operatingSpend});
});

test('watched historical line: physical board/alight counts reconcile and observed departures are past, future rows estimates',()=>{
 const w=harness(),layout=arlCorridorLayout(4,360);
 w.send('SET_ARL',{enabled:true});w.send('RESTORE_PROGRESS',{simTime:arl.ARL_START,budget:1e8});
 w.send('UPDATE_NETWORK',{...layout,revision:8});w.send('WATCH_INSPECTOR',{stationId:1,lineId:1});
 let p=w.last('INSPECTOR_TELEMETRY');
 assert.equal(p.station.recent.length,0);assert.equal(p.line.trains.length,4);
 assert.ok(p.station.upcoming.length>0&&p.station.upcoming.every(d=>d.estimated&&d.at>p.at));
 w.send('START');for(let i=0;i<180;i++)w.tick();
 const sim=w.last('TICK');p=w.last('INSPECTOR_TELEMETRY');
 assert.equal(p.station.id,1);assert.equal(p.line.id,1);
 assert.equal(p.station.waiting,sim.stationQueues[1]);
 const totals=Object.values(p.line.byStation);
 assert.equal(totals.reduce((n,s)=>n+s.alighted,0),sim.arl.arrived);
 assert.equal(totals.reduce((n,s)=>n+s.boarded,0),sim.arl.arrived+sim.arl.onboard);
 assert.deepEqual(p.station.byLine['1'],p.line.byStation['1']);
 assert.ok(p.station.recent.some(e=>e.kind==='departure'&&e.boarded>0));
 assert.ok(p.station.recent.every(e=>e.at<=p.at&&!('estimated' in e)));
 assert.ok(p.station.recent.length<=12);assert.ok(p.station.upcoming.every(e=>e.at>p.at));
 assert.equal(p.line.trains.reduce((n,t)=>n+t.load,0),sim.arl.onboard);
 w.send('WATCH_INSPECTOR',{});const at=w.last('INSPECTOR_TELEMETRY').at;w.tick();
 assert.equal(w.last('INSPECTOR_TELEMETRY').at,at,'no repeated inspector payload after unwatch');
});

test('paused Express removal publishes a fresh selected-station count before any new tick',{timeout:2000},async()=>{
 let loaded,failed;
 const mapped=new Promise((resolve,reject)=>{loaded=resolve;failed=reject;});
 const w=harness(627,()=>{},async url=>new Response(gunzipSync(readFileSync(new URL('../assets/'+url.pathname.split('/').at(-1),import.meta.url)))),
  {message:m=>{
   if(m.type==='PLACEMAP_DATA')loaded();
   if(m.type==='PLACEMAP_UNAVAILABLE')failed(new Error('Bangkok fixture assets unavailable'));
  }});
 const coordinates=[[100.5018,13.7445],[100.5292,13.7324],[100.5445,13.7258]];
 const stops=coordinates.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Stop '+i}}));
 const network=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates},
  properties:{id,interval:120,fleet:2,...(id===2?{sharedWith:1}:{})}}));
 w.send('SET_CITY',{city:'bangkok'});w.send('GET_DEMAND_GRID');await mapped;
 w.send('UPDATE_NETWORK',{lines:network,stations:stops,revision:10});
 w.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
 w.send('WATCH_INSPECTOR',{stationId:1});w.send('START');
 for(let i=0;i<8;i++)w.tick();
 w.send('PAUSE');
 const initial=w.last('INSPECTOR_TELEMETRY'),ticks=w.received('TICK').length;
 assert.equal(initial.revision,10);assert.equal(initial.station.waiting,1);
 assert.equal(initial.station.waiting,w.last('TICK').stationQueues[1]);
 // Removing an Express is a non-additive update in the app; the paused
 // worker publishes station state immediately with the new topology stamp.
 w.send('UPDATE_NETWORK',{lines:network.slice(0,1),stations:stops,revision:11});
 const next=w.last('INSPECTOR_TELEMETRY');
 assert.equal(next.at,initial.at);assert.equal(next.revision,11);assert.equal(next.station.waiting,0);
 assert.equal(w.received('TICK').length,ticks);assert.equal(w.last('TICK').stationQueues[1],1);
 w.send('WATCH_INSPECTOR',{});assert.equal(w.last('INSPECTOR_TELEMETRY').revision,11);
 assert.equal(w.last('INSPECTOR_TELEMETRY').station,null);
 w.send('WATCH_INSPECTOR',{stationId:1});assert.equal(w.last('INSPECTOR_TELEMETRY').revision,11);
 assert.equal(w.last('INSPECTOR_TELEMETRY').station.waiting,0);
});

test('true transfer waits exclude the actual 180s walk; denials count ready, eligible attempts and not wrong directions',()=>{
 const w=harness(),L=nycCorridorLayout(),six=nycSixLayout(7,2);
 w.send('SET_CITY',{city:'new-york'});w.send('UPDATE_NETWORK',{lines:[...L.lines,...six.lines],stations:[...L.stations,...six.stations],revision:2});
 const n=w.inspectLines(),leg=w.journey(6,7),feeder=n.trains.find(t=>t.lineId===1),onward=n.trains.find(t=>t.lineId===2);
 const rider={id:9876,originStationId:6,destinationStationId:7,route:leg,currentLegIndex:0,spawnTime:9000,readyAt:9000};
 w.exchange.add(rider);feeder.passengers.push(rider);w.exchange.at(10000);w.exchange.arrive(feeder,n.lines[1],3);
 onward.currentStationIndex=4;onward.distanceAlongLine=n.lines[2].stationDistances[4].distance;onward.direction=-1;
 onward.capacity=0;w.exchange.at(10168);w.exchange.board(onward,n.lines[2],11);
 w.send('WATCH_INSPECTOR',{stationId:11,lineId:2});
 let p=w.last('INSPECTOR_TELEMETRY');assert.equal(p.station.waiting,0);assert.equal(p.station.byLine['2']?.denied??0,0);
 w.exchange.at(10192);onward.direction=1;w.exchange.board(onward,n.lines[2],11);
 w.send('WATCH_INSPECTOR',{stationId:11,lineId:2});
 p=w.last('INSPECTOR_TELEMETRY');assert.equal(p.station.waitingTransfers,1);assert.equal(p.station.byLine['2']?.denied??0,0);
 onward.direction=-1;w.exchange.board(onward,n.lines[2],11);
 w.exchange.at(10216);onward.capacity=1;assert.equal(w.exchange.board(onward,n.lines[2],11),1);
 w.send('WATCH_INSPECTOR',{stationId:11,lineId:2});p=w.last('INSPECTOR_TELEMETRY');
 const counts=p.station.byLine['2'];assert.deepEqual({...counts},{boarded:1,alighted:0,denied:1,transfersBoarded:1,transferWaitSeconds:36});
 assert.deepEqual(counts,p.line.byStation['11']);assert.equal(p.station.waiting,0);
});

test('NYC commute inspector reports a genuine directional Census cohort on the same network',()=>{
 const w=harness(),l=nycCorridorLayout();
 const data=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-corridor-job-pairs-2024.json.gz',import.meta.url))));
 const ground=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-ground-alternatives.json.gz',import.meta.url))));
 const demand=nyc.buildNycDemand(data);
 w.send('SET_CITY',{city:'new-york'});w.loadNyc(demand,nycMode.nycGroundCosts(ground));
 w.send('UPDATE_NETWORK',{...l,revision:2});
 const pair={homeId:'36047055500',workId:'36061008300'};
 w.send('GET_NYC_COHORT',{...pair,reverse:false,request:6});
 const a=w.last('NYC_COHORT_RESULT');assert.equal(a.request,6);assert.equal(a.cohort.jobs,91);
 assert.equal(a.cohort.modeled.denominator,91);assert.equal(a.cohort.sampled.denominator,0);
 assert.ok(a.cohort.driveMeters>0);
 w.send('GET_NYC_COHORT',{...pair,reverse:true,request:7});
 const b=w.last('NYC_COHORT_RESULT');assert.equal(b.request,7);assert.equal(b.cohort.jobs,91);
 assert.deepEqual(b.cohort.origin,a.cohort.destination);assert.equal(b.cohort.reverse,true);
});

test('physical speed restrictions brake, limit and release real trains both ways; finite timetable matches arrival ticks',()=>{
    // Bent geometry with uneven vertex spacing: a line-length fraction or an
    // index-based progress bar cannot substitute for actual track chainage.
    const coords=[[100,14],[100.017,14],[100.019,14.0005],[100.020,14.0035],[100.021,14.006],[100.039,14.006]];
    const st=[coords[0],coords.at(-1)].map((c,i)=>({type:'Feature',geometry:{type:'Point',coordinates:c},properties:{id:i+1,name:'Curve terminal '+i}}));
    const zone={fromIndex:1,toIndex:4,speedKph:18};
    function replay(limits,express=false){
        const w=harness();
        const line=(id,p)=>({type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{id,fleet:1,interval:120,...p}});
        const lines=[line(1,{speedZones:limits})];
        if(express)lines.unshift(line(2,{sharedWith:1,speedZones:[{fromIndex:0,toIndex:1,speedKph:150}]}));
        w.send('UPDATE_NETWORK',{lines,stations:st,revision:2});
        const {lines:network,trains}=w.inspectLines(),l=network[1],t=trains.find(t=>t.lineId===1);
        const scheduled=timetable.forecastRuns([l],[t],0,12,1800).flatMap(r=>r.calls.filter(c=>c.stop===2).map(c=>c.at));
        w.send('WATCH_INSPECTOR',{stationId:2,lineId:1});w.send('START');
        const samples=[],first=[];
        for(let i=0;i<118;i++){
            const prev=t.distanceAlongLine,dir=t.direction,v=t.speed;w.tick();
            const s=w.last('INSPECTOR_TELEMETRY'),at=s.at;
            if(s.station.recent.some(e=>e.kind==='arrival'&&e.trainId===t.id&&e.at===at))first.push(at);
            if(t.state==='moving'&&t.distanceAlongLine!==prev)samples.push({dir,prev,x:t.distanceAlongLine,v:t.speed,v0:v});
        }
        return {network,samples,first,scheduled};
    }
    const out=replay([zone]),plain=replay([]),both=replay([zone],true);
    assert.deepEqual(Array.from(both.network[2].speedSpans),Array.from(both.network[1].speedSpans));
    assert.equal(out.first[0],out.scheduled[0],'worker and timetable see the very same curve geometry and tick limits');
    assert.ok(out.first[0]>plain.first[0]+48,'slow alignment measurably postpones arrival');
    const [s]=out.network[1].speedSpans;
    for(const dir of [1,-1]){
        const trips=out.samples.filter(p=>p.dir===dir);
        const occupied=p=>dir===1?p.x>s.fromMeters&&p.prev-100<s.toMeters:p.prev+100>s.fromMeters&&p.x<s.toMeters;
        assert.ok(trips.filter(occupied).length>=5);
        assert.ok(trips.filter(occupied).every(p=>p.v<=5+1e-8));
        assert.ok(trips.some(p=>p.v<p.v0-.05&&(dir===1?p.x<s.fromMeters:p.x>s.toMeters)),'braking before the first tangent');
        assert.ok(trips.some(p=>p.v>14&&(dir===1?p.prev-100>s.toMeters:p.prev+100<s.fromMeters)),'picks up speed after actual tail clearance');
    }
});

test('Brooklyn Q commuters really ride both trains and pay one fare after a published transfer',()=>{
    const w=harness(),l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const broadway=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
    const q=buildQProposal(broadway,17,3).layout;
    w.send('SET_CITY',{city:'new-york'});
    w.send('UPDATE_NETWORK',{lines:[...l.lines,...six.lines,...q.lines],stations:[...l.stations,...six.stations,...q.stations],revision:2});
    const itinerary=w.journey(6,21);assert.ok(itinerary);
    assert.deepEqual(Array.from(itinerary.legs,leg=>[leg.lineId,leg.fromStationId,leg.toStationId,leg.transferTime]),[[1,6,3,0],[3,18,21,180]]);
    const initial=w.inspectLines(),rider={id:9908,originStationId:6,destinationStationId:21,route:itinerary,currentLegIndex:0,spawnTime:25200,readyAt:25200,quotedFareCents:290};
    w.exchange.add(rider);initial.queues[6].push(rider);
    w.send('START');
    let onL,startedWalking,onQ,done;
    for(let i=0;i<480;i++){
        w.tick();const {queues,trains,passengers}=w.inspectLines(),time=w.last('TICK').simTime;
        if(trains.some(t=>t.lineId===1&&t.passengers.includes(rider)))onL??=time;
        if(queues[18].includes(rider))startedWalking??=time;
        if(trains.some(t=>t.lineId===3&&t.passengers.includes(rider)))onQ??=time;
        if(!(rider.id in passengers)){done=time;break;}
    }
    assert.ok(onL<startedWalking&&onQ>=startedWalking+180&&done>onQ);
    assert.equal(w.last('TICK').transfersDelivered,1);
    assert.equal(w.last('TICK').fareReceipts,2.9);
});

test('accepted duplicate terminal vertices keep staged train markers and bearings finite',()=>{
    const w=harness();
    const layout=normalizeLayout({stations,lines:[{...lines[0],geometry:{...lines[0].geometry,coordinates:[a,a,b,b]},
        properties:{...lines[0].properties,interval:120,fleet:2}}]});
    assert.equal(layout.lines[0].geometry.coordinates.length,4,'preserve saved geometry and vertex indices');
    w.send('UPDATE_NETWORK',{...layout,revision:81});
    w.send('START');w.tick();
    const packet=w.last('TICK'),markers=packet.trains.features;
    assert.equal(packet.simTime,12);
    assert.equal(markers.length,2);
    assert.deepEqual(Array.from(markers[0].geometry.coordinates),a);
    assert.deepEqual(Array.from(markers[1].geometry.coordinates),b);
    assert.ok(markers.every(f=>Number.isFinite(f.properties.bearing)),'both train markers need a usable bearing');
    const ids=Array.from(markers,f=>f.properties.id);
    for(let i=0;i<11;i++)w.tick();
    const moved=w.last('TICK');
    assert.deepEqual(Array.from(moved.trains.features,f=>f.properties.id),ids);
    assert.ok(moved.trains.features.every(f=>f.geometry.coordinates.every(Number.isFinite)&&Number.isFinite(f.properties.bearing)));
    assert.deepEqual(Array.from(moved.services[1].recent,d=>d.at),[120,120]);
});

test('all forecast-covered routes skip the nominal route scan; mixed routes still consult it',()=>{
    let calls=0;
    const w=harness(627,()=>calls++);
    const timed={...lines[0],properties:{...lines[0].properties,interval:120,fleet:2}};
    const c=[100.5509,13.7502];
    const third={...stations[1],id:3,geometry:{...stations[1].geometry,coordinates:c},properties:{...stations[1].properties,id:3,name:'Stop 3'}};
    const automatic={...timed,id:2,geometry:{...timed.geometry,coordinates:[b,c]},properties:{id:2}};
    w.send('UPDATE_NETWORK',{lines:[timed],stations,revision:82});
    w.send('PLAN_JOURNEY',{origin:a,destination:b,request:82});
    const forecast=w.last('JOURNEY_PLAN_RESULT').route;
    assert.equal(forecast.legs[0].forecastBoarding,120);
    assert.equal(calls,0,'fully modeled schedules do not need a redundant nominal route search');

    w.send('UPDATE_NETWORK',{lines:[timed,automatic],stations:[...stations,third],revision:83});
    w.send('PLAN_JOURNEY',{origin:a,destination:c,request:83});
    const mix=w.last('JOURNEY_PLAN_RESULT').route;
    assert.deepEqual(Array.from(mix.legs,l=>l.lineId),[1,2]);
    assert.ok(calls>0,'mixed timed and automatic service still uses the connecting fallback');
});

test('withdrawing a held train cancels only its slot; the opposite terminal retains its hold',()=>{
  const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
  const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'S'+(i+1)}}));
  const serviceLines=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},
    properties:{id,interval:120,fleet:2,...(id===2?{sharedWith:1}:{})}}));
  w.send('UPDATE_NETWORK',{lines:serviceLines,stations:stops,revision:92});w.send('START');
  for(let i=0;i<10;i++)w.tick();
  assert.equal(w.last('TICK').services[2].dispatchReliability.pending,2);
  w.send('SET_FLEET',{id:2,count:1});w.tick();
  const next=w.last('TICK').services[2].dispatchReliability;
  assert.deepEqual({...next},{onTime:0,late:0,canceled:1,pending:1,lateSeconds:0});
  for(let i=0;i<6;i++)w.tick();
  const done=w.last('TICK').services[2];
  assert.deepEqual({...done.dispatchReliability},{onTime:0,late:1,canceled:1,pending:0,lateSeconds:36});
  assert.equal(done.recent.length,1);
  assert.equal(done.recent[0].scheduledAt,120);
  assert.equal(done.recent[0].at,156);
});

test('a hold surviving to the next slot is accounted once, not a second late dispatch',()=>{
 const r=new service.DispatchReliability();
 r.update(0,120,1,-1,1);r.update(0,132,null,-1,1);
 r.update(1,120,1,1,null);
 assert.deepEqual(r.snapshot(),{onTime:1,late:0,canceled:0,pending:1,lateSeconds:0});
 r.update(0,240,2,-1,2);
 assert.deepEqual(r.snapshot(),{onTime:1,late:0,canceled:1,pending:1,lateSeconds:0});
 r.update(0,252,null,2,null);r.update(0,264,null,2,null);
 assert.deepEqual(r.snapshot(),{onTime:1,late:1,canceled:1,pending:0,lateSeconds:12});
});

test('inspector reports a shared terminal hold without a fabricated numeric departure ETA',()=>{
  const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
  const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'S'+(i+1)}}));
  const serviceLines=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},
    properties:{id,interval:120,fleet:2,...(id===2?{sharedWith:1}:{})}}));
  w.send('UPDATE_NETWORK',{lines:serviceLines,stations:stops,revision:93});
  w.send('WATCH_INSPECTOR',{stationId:1,lineId:2});
  w.send('START');
  for(let i=0;i<11;i++)w.tick();
  const frame=w.last('INSPECTOR_TELEMETRY');
  assert.equal(frame.at,132);
  const line2=w.inspectLines().trains.filter(t=>t.lineId===2);
  assert.ok(line2.length===2&&line2.every(t=>t.state==='dwelling'));
  assert.equal(w.last('TICK').services[2].dispatchReliability.pending,2);
  const holds=Array.from(frame.station.heldDepartures??[],r=>({...r}));
  assert.deepEqual(holds,[
    {trainId:line2[0].id,lineId:2,toward:3,heldAt:1},
    {trainId:line2[1].id,lineId:2,toward:1,heldAt:3}
  ]);
  assert.ok(frame.station.upcoming.every(d=>!line2.some(t=>t.id===d.trainId)),'no next-slot ETA for an active hold');
  for(let i=0;i<2;i++)w.tick();
  assert.equal(w.last('TICK').simTime,156);
  assert.equal(w.last('TICK').services[2].dispatchReliability.late,2);
  assert.equal(w.last('INSPECTOR_TELEMETRY').station.heldDepartures,undefined);
  const released=w.last('INSPECTOR_TELEMETRY'),actual=released.station.recent.filter(e=>e.kind==='departure');
  assert.deepEqual(Array.from(actual,e=>[e.lineId,e.at,e.toward]),[[2,156,3],[1,120,3]]);
  const view={innerHTML:'',dataset:{},querySelector:()=>null,ownerDocument:{activeElement:null}};
  stationLive(view,released.station,released.at,{
   station:id=>id===3?'East terminal':String(id),
   route:id=>({name:id===1?'Line 1 · Local':'Express · Line 1',badge:String(id),color:'#007b6b'})
  });
  const history=view.innerHTML.match(/<details>.*?<\/details>/s)?.[0];
  assert.match(history,/Express · Line 1 · Toward East terminal<\/span><strong><time datetime="00:02:36">00:02:36<\/time>/);
  assert.match(history,/Line 1 · Local · Toward East terminal<\/span><strong><time datetime="00:02:00">00:02:00<\/time>/);

});


for(const [city,base] of [['bangkok',blueCorridorLayout()],['new-york',nycCorridorLayout()]])test(city+' real held Express does not consume the next terminal estimate for a different train',()=>{
    const w=harness();
    w.send('SET_CITY',{city});w.send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
    const main={...base.lines[0],properties:{...base.lines[0].properties,fleet:4,interval:120}};
    const express={...main,id:2,properties:{...main.properties,id:2,sharedWith:1,cost:0,color:'#C44E25'}};
    const layout=normalizeLayout({lines:[main,express],stations:base.stations});
    w.send('UPDATE_NETWORK',{...layout,revision:2,persist:false});
    const ends=[layout.stations[0].id,layout.stations.at(-1).id];
    const inspect=id=>{w.send('WATCH_INSPECTOR',{stationId:id,lineId:2});return w.last('INSPECTOR_TELEMETRY');};
    const held=frame=>Array.from(frame.station.heldDepartures??[],x=>x.trainId);
    const firstEstimate=(frame,toward)=>frame.station.upcoming.find(r=>r.lineId===2&&r.toward===toward);
    w.send('START');for(let i=0;i<10;i++)w.tick();
    const open=w.last('TICK');
    assert.equal(open.simTime,25320);assert.equal(open.services[2].dispatchReliability.pending,2);
    const estimates=ends.map((id,i)=>{
        const frame=inspect(id),up=firstEstimate(frame,ends[1-i]);
        assert.equal(held(frame).length,2);
        assert.ok(up&&up.estimated&&!held(frame).includes(up.trainId));
        assert.ok(frame.station.upcoming.every(row=>!held(frame).includes(row.trainId)));
        assert.equal(up.at,25440,'only the next slot is estimated for the other train');
        assert.equal(frame.station.upcoming.find(row=>row.lineId===1&&row.toward===ends[1-i]).at,25440);
        return up;
    });
    for(let i=0;i<3;i++)w.tick();
    assert.equal(w.last('TICK').simTime,25356);
    for(const [i,id] of ends.entries()){
        const frame=inspect(id);
        assert.deepEqual(held(frame),[]);
        assert.deepEqual({...firstEstimate(frame,ends[1-i])},{...estimates[i]},'no estimate jump on release');
        const when=w.last('TICK').services[2].recent.find(row=>row.stationId===id);
        assert.deepEqual([when.scheduledAt,when.at,when.scheduleDelaySeconds],[25320,25356,36]);
    }
    for(let i=0;i<13;i++)w.tick();
    assert.equal(w.last('TICK').simTime,25512);
    for(const [i,id] of ends.entries()){
        const frame=inspect(id);
        const departure=frame.station.recent.find(row=>row.kind==='departure'&&row.trainId===estimates[i].trainId);
        assert.equal(departure?.at,25476,'physical shared signals still release late');
        assert.equal(w.last('TICK').services[2].recent.find(row=>row.stationId===id&&row.at===departure.at)?.scheduledAt,25440);
    }
});

const plannerPair=()=>{
 const coords=[[100.50,13.74],[100.532,13.74],[100.564,13.74]];
 const stations=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},
    properties:{id:i+1,name:'Planner fixture '+(i+1)}}));
 const line=(id,fleet,interval)=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords.slice(id-1,id+1)},
    properties:{id,fleet,interval}});
 return {coords,stations,line};
};

test('live interval and fleet edits refresh finite planner estimates immediately at the same tick',()=>{
 const w=harness(),{coords,stations,line}=plannerPair();
 const ask=(from,to,request)=>{
   w.send('PLAN_JOURNEY',{origin:coords[from],destination:coords[to],request});
   const packet=w.last('JOURNEY_PLAN_RESULT');assert.equal(packet.request,request);
   assert.equal(packet.timingSource,'finite-timetable');assert.equal(packet.plannedAt,12);
   assert.equal(packet.dispatchRevision,undefined,'older callers do not need a revision stamp');
   return packet.route;
 };
 w.send('UPDATE_NETWORK',{lines:[line(1,1,120)],stations,revision:101});
 w.send('START');w.tick();
 const first=ask(0,1,1);assert.equal(first.legs[0].forecastBoarding,120);
 w.send('SET_INTERVAL',{id:1,interval:240});
 const doubled=ask(0,1,2);assert.equal(doubled.legs[0].forecastBoarding,240);
 const beforeMore=ask(1,0,3);
 assert.ok(beforeMore.legs[0].forecastBoarding>240,'no train is staged at the opposite end yet');
 w.send('SET_FLEET',{id:1,count:2});
 const afterMore=ask(1,0,4);assert.equal(afterMore.legs[0].forecastBoarding,240);
 assert.ok(afterMore.totalTime<beforeMore.totalTime);
 assert.equal(w.last('TICK').simTime,12,'the setup changes did not advance the fixed clock');
 for(let i=0;i<19;i++)w.tick();
 const d=w.last('TICK').services[1].recent;
 assert.equal(d.find(x=>x.stationId===2).at,afterMore.legs[0].forecastBoarding);
});

test('same-tick mixed timetable and auto path retains a nominal connecting estimate after fleet edit',()=>{
 const w=harness(),{coords,stations,line}=plannerPair();
 w.send('UPDATE_NETWORK',{lines:[line(1,4,240),line(2,1,0)],stations,revision:102});
 w.send('START');w.tick();
 const ask=request=>{
   w.send('PLAN_JOURNEY',{origin:coords[0],destination:coords[2],request});
   const p=w.last('JOURNEY_PLAN_RESULT');assert.equal(p.request,request);
   assert.equal(p.timingSource,'mixed-estimate');assert.equal(p.plannedAt,12);return p.route;
 };
 const before=ask(1);w.send('SET_FLEET',{id:2,count:2});const after=ask(2);
 assert.deepEqual(Array.from(after.legs,l=>l.lineId),[1,2]);
 assert.equal(before.legs[0].scheduledBoarding,240);
 assert.equal(after.legs[0].scheduledBoarding,240);
 assert.equal(after.timetableCandidates,undefined);
 assert.equal(after.legs[1].scheduledBoarding,undefined);
 assert.ok(after.legs[1].waitTime<before.legs[1].waitTime);
 assert.equal(w.last('TICK').simTime,12);
});

test('a planner request waiting for walking data cannot surface an outdated dispatch correlation',async()=>{
 let resolveFeed;
 const waiting=new Promise(resolve=>{resolveFeed=resolve});
 const w=harness(627,undefined,()=>waiting),{coords,stations,line}=plannerPair();
 w.send('UPDATE_NETWORK',{lines:[line(1,2,120)],stations,revision:103});
 w.send('PLAN_JOURNEY',{origin:coords[0],destination:coords[1],request:43,dispatchRevision:4});
 assert.equal(w.received('JOURNEY_PLAN_RESULT').length,0);
 w.send('SET_INTERVAL',{id:1,interval:240});
 w.send('PLAN_JOURNEY',{origin:coords[0],destination:coords[1],request:44,dispatchRevision:5});
 // An unavailable walk graph is sufficient here: the rail endpoints are exact.
 resolveFeed({ok:false});
 await new Promise(resolve=>setImmediate(resolve));
 const [old,fresh]=w.received('JOURNEY_PLAN_RESULT');
 assert.equal(old.request,43);assert.equal(old.dispatchRevision,4);
 assert.equal(old.stale,true);assert.equal(old.route,undefined);
 assert.equal(fresh.request,44);assert.equal(fresh.dispatchRevision,5);
 assert.equal(fresh.stale,undefined);assert.equal(fresh.plannedAt,0);
 assert.equal(fresh.timingSource,'finite-timetable');
 assert.equal(fresh.route.legs[0].forecastBoarding,240);
});

test('normal ticking while awaiting walking data keeps the request and uses the actual planning clock',async()=>{
 let resolveFeed;
 const waiting=new Promise(resolve=>{resolveFeed=resolve});
 const w=harness(627,undefined,()=>waiting),{coords,stations,line}=plannerPair();
 w.send('UPDATE_NETWORK',{lines:[line(1,2,120)],stations,revision:104});
 w.send('PLAN_JOURNEY',{origin:coords[0],destination:coords[1],request:45,dispatchRevision:5});
 w.send('START');w.tick();
 resolveFeed({ok:false});
 await new Promise(resolve=>setImmediate(resolve));
 const packet=w.last('JOURNEY_PLAN_RESULT');
 assert.equal(packet.request,45);assert.equal(packet.dispatchRevision,5);
 assert.equal(packet.stale,undefined);assert.equal(packet.plannedAt,12);
 assert.equal(packet.route.legs[0].forecastBoarding,120);
});

function deferredAsset(name){
    const gate=Promise.withResolvers(),body=Promise.withResolvers();
    const requested=[];
    const bytes=readFileSync(new URL('../assets/cities/NYC/'+name,import.meta.url));
    return {
        requested, gate, body, bytes,
        fetch(url){
            const asset=url.pathname.split('/').at(-1);
            requested.push(asset);
            // Hold the actual city graph at the body-transfer stage, not icon/CDN I/O.
            if(asset!==name)return Promise.resolve({ok:false});
            return gate.promise;
        },
        open(){gate.resolve({ok:true,arrayBuffer:()=>body.promise});},
        complete(){body.resolve(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));},
    };
}

test('paused planner edit burst preserves request order through a real mapped walking load and NYC transfer', {timeout:10000}, async t=>{
    const asset=deferredAsset('nyc-walk.pack.gz'),done=Promise.withResolvers();
    let walkCalls=0,replyCount=0;
    const w=harness(627,undefined,asset.fetch,{walk:()=>walkCalls++,message:({type})=>{
        if(type==='JOURNEY_PLAN_RESULT'&&++replyCount===36)done.resolve();
    }});
    const quiet=harness(),l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const layout={lines:[...l.lines,...six.lines],stations:[...l.stations,...six.stations]};
    const gates=[w,quiet],send=(type,payload)=>gates.forEach(worker=>worker.send(type,payload));
    const origin=layout.stations.find(s=>s.id===6).geometry.coordinates;
    const destination=layout.stations.find(s=>s.id===7).geometry.coordinates;
    const ask=(request,dispatchRevision)=>w.send('PLAN_JOURNEY',{origin,destination,request,dispatchRevision});
    send('SET_CITY',{city:'new-york'});
    send('UPDATE_NETWORK',{...l,revision:2});
    ask(100,0);asset.open();await Promise.resolve();
    // Connect the actual interlined walk transfer during the graph load.
    send('UPDATE_NETWORK',{...layout,revision:3,additive:true});
    ask(101,1);
    for(let i=0;i<32;i++){
        send('SET_FLEET',{id:2,count:2+(i%3)});
        send('SET_INTERVAL',{id:2,interval:i%2===0?240:360});
        ask(102+i,i+2);
    }
    ask(134,33);ask(-7,undefined); // independent legacy cohort must still get its own result
    assert.equal(w.received('JOURNEY_PLAN_RESULT').length,0);
    assert.equal(w.starts(),0);
    assert.equal(walkCalls,0);
    assert.equal(asset.requested.filter(a=>a==='nyc-walk.pack.gz').length,1,'all reads share a single actual walking asset');
    asset.complete();await done.promise;
    const received=w.received('JOURNEY_PLAN_RESULT');
    assert.equal(received.length,36);
    assert.deepEqual(received.map(r=>r.request),[...Array.from({length:35},(_,i)=>100+i),-7]);
    assert.match(received[0].reason,/network changed/);
    for(const [i,r] of received.slice(0,33).entries()){
        assert.equal(r.dispatchRevision,i);
        assert.equal(r.stale,true);assert.equal(r.route,undefined);assert.equal(r.plannedAt,undefined);
        if(i>0)assert.match(r.reason,/Service or the game clock changed/);
    }
    const latest=received[33],repeat=received[34],legacy=received[35];
    assert.equal(latest.dispatchRevision,33);assert.equal(repeat.dispatchRevision,33);
    assert.equal(legacy.dispatchRevision,undefined);
    assert.equal(walkCalls,6,'stale requests run no path search; each current result gathers real access/egress');
    for(const r of [latest,repeat,legacy]){
        assert.equal(r.stale,undefined);assert.equal(r.plannedAt,25200);
        assert.equal(r.timingSource,'finite-timetable');
        assert.deepEqual(Array.from(r.route.legs,l=>[l.lineId,l.fromStationId,l.toStationId,l.transferTime]),[[1,6,3,0],[2,11,7,180]]);
        assert.ok(r.route.legs.every(l=>l.forecastBoarding>=25200));
        assert.equal(r.walkAccess[0].state,'routed');assert.equal(r.walkAccess[1].state,'routed');
    }
    assert.deepEqual(latest.route,repeat.route);assert.deepEqual(latest.route,legacy.route);
    const wireSize=packets=>packets.reduce((n,p)=>n+Buffer.byteLength(JSON.stringify(p)),0);
    t.diagnostic(JSON.stringify({assetBytes:asset.bytes.length,stale:33,staleJSONBytes:wireSize(received.slice(0,33)),
        current:3,currentJSONBytes:wireSize(received.slice(33)),walkCalls,clock:latest.plannedAt,
        boarding:Array.from(latest.route.legs,l=>l.forecastBoarding),transferSeconds:latest.route.transferTime}));
    // Real fixed-tick worker handlers. No synthetic ride or timer advance while paused.
    send('START');
    const trace=()=>gates.map(worker=>{
        const tick=worker.last('TICK');
        return JSON.stringify({simTime:tick.simTime,budget:tick.budget,services:tick.services,trains:tick.trains});
    });
    for(let i=0;i<70;i++){
        gates.forEach(worker=>worker.tick());
        const [planned,control]=trace();assert.equal(planned,control,'planning must not change dispatch at tick '+i);
    }
    const end=w.last('TICK');
    assert.equal(end.simTime,26040);
    assert.ok(end.services[1].recent.length>0&&end.services[2].recent.length>0);
});
test('switching to Auto releases a staged train with its already-ready terminal rider on the same fixed tick',()=>{
    const w=harness();
    const timed=lines.map(l=>({...l,properties:{...l.properties,interval:120,fleet:2}}));
    w.send('UPDATE_NETWORK',{lines:timed,stations,revision:131});
    const rider={id:2910,originStationId:1,destinationStationId:2,route:w.journey(1,2),currentLegIndex:0,spawnTime:0,readyAt:0,quotedFareCents:120};
    const state=w.inspectLines();w.exchange.add(rider);state.queues[1].push(rider);
    w.send('WATCH_INSPECTOR',{stationId:1,lineId:1});
    w.send('START');w.tick();w.send('PAUSE');
    const at=w.last('TICK').simTime;
    assert.equal(at,12);assert.equal(w.last('TICK').stationQueues[1],1);
    assert.equal(w.last('INSPECTOR_TELEMETRY').station.waiting,1);
    assert.equal(w.last('TICK').services[1].recent.length,0);
    w.send('SET_INTERVAL',{id:1,interval:0});
    assert.equal(w.last('INSPECTOR_TELEMETRY').at,at);
    assert.equal(w.last('INSPECTOR_TELEMETRY').station.waiting,1,'switch alone does not advance time or teleport a rider');
    w.send('START');w.tick();
    const released=w.last('TICK'),frame=w.last('INSPECTOR_TELEMETRY');
    assert.equal(released.simTime,24);
    assert.equal(released.stationQueues[1],0,'ready rider boards its real departing train');
    assert.equal(frame.station.waiting,0);
    assert.equal(frame.station.byLine['1'].boarded,1);
    const departure=released.services[1].recent.find(row=>row.stationId===1),observed=frame.station.recent.find(event=>event.kind==='departure');
    assert.deepEqual({...departure},{at:24,stationId:1,direction:1,boarded:1});
    assert.equal(observed.at,24);assert.equal(observed.boarded,1);assert.equal(observed.load,1);
    for(let i=0;i<100&&w.last('TICK').totalRidership===0;i++)w.tick();
    const delivered=w.last('TICK');assert.equal(delivered.totalRidership,1);assert.equal(delivered.fareReceipts,1.2);
});

test('a real L-to-6 walker boards a train still at the transfer terminal when its service switches to Auto', {timeout:5000}, t=>{
    const w=harness(),L=nycCorridorLayout(),six=nycSixLayout(7,2);
    const interchange=six.stations.find(s=>s.id===11),path=six.lines[0].geometry.coordinates;
    const exchangeVertex=path.findIndex(c=>c.every((x,i)=>x===interchange.geometry.coordinates[i]));
    assert.ok(exchangeVertex>0);
    const sixShort={...six.lines[0],geometry:{type:'LineString',coordinates:path.slice(0,exchangeVertex+1)},
        properties:{...six.lines[0].properties,interval:600,fleet:2}};
    w.send('SET_CITY',{city:'new-york'});
    w.send('UPDATE_NETWORK',{lines:[...L.lines,sixShort],stations:[...L.stations,...six.stations],revision:132});
    const route=w.journey(6,7);
    assert.deepEqual(Array.from(route.legs,leg=>[leg.lineId,leg.fromStationId,leg.toStationId,leg.transferTime]),[[1,6,3,0],[2,11,7,180]]);
    const initial=w.inspectLines(),rider={id:2911,originStationId:6,destinationStationId:7,route,currentLegIndex:0,spawnTime:25200,readyAt:25200,quotedFareCents:290};
    w.exchange.add(rider);initial.queues[6].push(rider);
    w.send('WATCH_INSPECTOR',{stationId:11,lineId:2});w.send('START');
    let walk,ready,staged;
    for(let i=0;i<420;i++){
        w.tick();
        const status=w.last('TICK'),runtime=w.inspectLines(),at=status.simTime,info=w.last('INSPECTOR_TELEMETRY').station;
        if(!runtime.queues[11].includes(rider))continue;
        walk??=at;
        if(at<rider.readyAt){assert.equal(info.waitingTransfers,0);assert.equal(status.stationQueues[11],0);}
        else{
            ready??=at;assert.equal(info.waitingTransfers,1);assert.equal(status.stationQueues[11],1);
            staged=runtime.trains.find(train=>train.lineId===2&&train.state==='dwelling'&&train.currentStationIndex===runtime.lines[2].stationDistances.length-1&&train.dwellTimeRemaining<=12);
            if(staged)break;
        }
    }
    assert.ok(staged,'find a real transfer awaiting a ready staged train');
    assert.equal(ready-walk,180);
    w.send('PAUSE');const paused=w.last('TICK').simTime;
    w.send('SET_INTERVAL',{id:2,interval:0});
    assert.equal(w.last('INSPECTOR_TELEMETRY').station.waitingTransfers,1);
    w.send('START');w.tick();
    const departed=w.last('TICK'),platform=w.last('INSPECTOR_TELEMETRY').station;
    assert.equal(departed.simTime,paused+12);
    assert.equal(departed.stationQueues[11],0,'the connection did not close with a walk-ready transfer left on the platform');
    assert.equal(platform.waitingTransfers,0);assert.ok(staged.passengers.includes(rider));
    assert.deepEqual({...platform.byLine['2']},{boarded:1,alighted:0,denied:0,transfersBoarded:1,transferWaitSeconds:departed.simTime-rider.readyAt});
    const stationLog=platform.recent.find(d=>d.kind==='departure'&&d.trainId===staged.id),serviceLog=departed.services[2].recent.find(d=>d.stationId===11);
    assert.deepEqual([stationLog.at,stationLog.boarded,stationLog.load],[departed.simTime,1,1]);
    assert.deepEqual({...serviceLog},{at:departed.simTime,stationId:11,direction:-1,boarded:1});
    assert.equal(departed.transfersDelivered,0);assert.equal(departed.fareReceipts,0);
    for(let i=0;i<120&&w.last('TICK').totalRidership===0;i++)w.tick();
    const arrived=w.last('TICK');
    assert.equal(arrived.totalRidership,1);assert.equal(arrived.transfersDelivered,1);assert.equal(arrived.fareReceipts,2.9);
    assert.deepEqual([walk,ready,paused,departed.simTime,arrived.simTime,platform.byLine['2'].transferWaitSeconds],
        [25812,25992,26064,26076,26328,84]);
    t.diagnostic(JSON.stringify({walk,ready,paused,departure:departed.simTime,arrived:arrived.simTime,transferWaitSeconds:platform.byLine['2'].transferWaitSeconds}));
});

test('paused interval edits returning to Auto do not board twice; the new rider boards only at actual close',()=>{
    const w=harness();
    const state=w.inspectLines(),train=state.trains[0],line=state.lines[1],route=w.journey(1,2);
    const rider=id=>({id,originStationId:1,destinationStationId:2,route,currentLegIndex:0,spawnTime:0,readyAt:0});
    const first=rider(2912),second=rider(2913);
    w.exchange.add(first);state.queues[1].push(first);
    w.exchange.arrive(train,line,1);
    assert.ok(train.passengers.includes(first));
    w.exchange.add(second);state.queues[1].push(second);
    w.send('WATCH_INSPECTOR',{stationId:1,lineId:1});
    w.send('SET_INTERVAL',{id:1,interval:120});w.send('SET_INTERVAL',{id:1,interval:0});
    assert.deepEqual(Array.from(train.passengers,p=>p.id),[first.id],'interval changes do not exchange riders while paused');
    w.send('START');
    for(let i=0;i<4&&train.state==='dwelling';i++)w.tick();
    const last=w.last('INSPECTOR_TELEMETRY').station,depart=last.recent.find(e=>e.kind==='departure'&&e.trainId===train.id);
    assert.ok(depart);assert.equal(depart.boarded,2);
    const serviceLog=w.last('TICK').services[1].recent.find(e=>e.stationId===1&&e.at===depart.at);
    assert.equal(serviceLog?.boarded,depart.boarded,'terminal service log and station inspector describe the same visit');
    assert.equal(last.waiting,0);
    assert.deepEqual(Array.from(train.passengers,p=>p.id),[first.id,second.id],'each rider boards exactly once');
});

test('terminal boarding totals include both arrival and release after an Auto-to-timed edit, without counting a left-behind rider',()=>{
    const w=harness(),state=w.inspectLines(),train=state.trains[0],line=state.lines[1],route=w.journey(1,2);
    const rider=id=>({id,originStationId:1,destinationStationId:2,route,currentLegIndex:0,spawnTime:0,readyAt:0});
    const first=rider(2921),second=rider(2922),third=rider(2923);
    train.capacity=2;
    w.exchange.add(first);state.queues[1].push(first);w.exchange.arrive(train,line,1);
    assert.ok(train.passengers.includes(first));
    for(const p of [second,third]){w.exchange.add(p);state.queues[1].push(p);}
    w.send('WATCH_INSPECTOR',{stationId:1,lineId:1});
    w.send('SET_INTERVAL',{id:1,interval:120});w.send('START');
    for(let i=0;i<9;i++)w.tick();
    const pending=w.last('TICK'),before=w.last('INSPECTOR_TELEMETRY').station;
    assert.equal(pending.simTime,108);assert.equal(pending.services[1].recent.length,0);
    assert.equal(before.byLine['1'].boarded,1);assert.equal(before.waiting,2);
    w.tick();
    const at=w.last('TICK'),packet=w.last('INSPECTOR_TELEMETRY'),station=packet.station;
    assert.equal(at.simTime,120);assert.equal(station.waiting,1);assert.equal(at.stationQueues[1],1);
    assert.equal(station.byLine['1'].boarded,2);assert.equal(station.byLine['1'].denied,1);
    const departure=station.recent.find(e=>e.kind==='departure'&&e.trainId===train.id),summary=at.services[1].recent.find(e=>e.stationId===1);
    assert.deepEqual([departure.at,departure.boarded,departure.denied,departure.load],[120,2,1,2]);
    assert.deepEqual({...summary},{at:120,stationId:1,direction:1,boarded:2,scheduledAt:120,scheduleDelaySeconds:0});
    assert.ok(train.passengers.includes(second)&&!train.passengers.includes(third));
    assert.equal(packet.line.byStation['1'].boarded,2);
});

test('measured headway follows completed same-terminal dispatches, not held or canceled timetable slots',t=>{
    const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
    const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Audit '+(i+1)}}));
    const tracks=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},
        properties:{id,interval:120,fleet:2,...(id===2?{sharedWith:1}:{})}}));
    w.send('UPDATE_NETWORK',{lines:tracks,stations:stops,revision:143});
    w.send('START');
    const completions=[],lastByTerminal=new Map(),gaps=[];
    for(let i=1;i<=110;i++){
        w.tick();
        const p=w.last('TICK'),now=p.simTime,stats=p.services[2];
        for(const d of stats.recent){
            if(d.at!==now)continue;
            completions.push([d.stationId,d.scheduledAt,d.at]);
            const last=lastByTerminal.get(d.stationId);
            if(last!==undefined)gaps.push(d.at-last);
            lastByTerminal.set(d.stationId,d.at);
        }
        assert.equal(stats.headway,gaps.length?gaps.reduce((a,b)=>a+b,0)/gaps.length:null);
        if(now===120){assert.equal(stats.dispatchReliability.pending,2);assert.equal(stats.headway,null);w.send('SET_FLEET',{id:2,count:1});}
        if(now===132){assert.equal(stats.dispatchReliability.canceled,1);assert.equal(stats.headway,null);}
        if(now===156){assert.deepEqual(completions,[[1,120,156]]);assert.equal(stats.headway,null);}
    }
    const outcome=w.last('TICK').services[2];
    t.diagnostic(JSON.stringify({completions,gaps,headway:outcome.headway,slots:outcome.dispatchReliability}));
    assert.deepEqual(completions,[[1,120,156],[3,360,360],[1,480,480],[3,600,600],[1,720,720],
        [3,840,840],[1,960,960],[3,1080,1080],[1,1200,1200],[3,1320,1320]]);
    assert.deepEqual(gaps,[324,240,240,240,240,240,240,240]);
    assert.equal(outcome.headway,250.5);
    assert.deepEqual({...outcome.dispatchReliability},{onTime:9,late:1,canceled:12,lateSeconds:36,pending:0});
    assert.equal(outcome.dispatchReliability.onTime+outcome.dispatchReliability.late,completions.length);
});

function pausedAutoFleetAtOrigin(replay){
    const w=harness(),local=lines.map(l=>({...l,properties:{...l.properties,fleet:1,interval:0}}));
    if(replay)w.send(replay,{enabled:true});
    w.send('UPDATE_NETWORK',{lines:local,stations,revision:151});
    w.send('START');w.tick();w.tick();w.send('PAUSE');
    const state=w.inspectLines(),clock=w.last('TICK').simTime,existing=state.trains[0];
    assert.equal(clock,24);assert.equal(existing.state,'moving');assert.ok(existing.distanceAlongLine>0);
    const rider={id:2931,originStationId:1,destinationStationId:2,route:w.journey(1,2),
        currentLegIndex:0,spawnTime:clock,readyAt:clock,quotedFareCents:120};
    w.exchange.add(rider);state.queues[1].push(rider);
    w.send('WATCH_INSPECTOR',{stationId:1,lineId:1});w.send('SET_FLEET',{id:1,count:2});
    const newcomer=state.trains.find(train=>train.id!==existing.id);
    assert.equal(newcomer.distanceAlongLine,0);assert.equal(newcomer.passengers.length,0);
    assert.equal(w.last('SERVICE_STATE')[1].active,2);
    assert.equal(w.last('INSPECTOR_TELEMETRY').at,clock);assert.equal(w.last('INSPECTOR_TELEMETRY').station.waiting,1);
    return {w,rider,newcomer};
}

test('an added Auto train takes ready riders from its actual origin, not an empty silent departure',t=>{
    const {w,rider,newcomer}=pausedAutoFleetAtOrigin();
    w.send('START');w.tick();
    const first=w.last('TICK'),observed=w.last('INSPECTOR_TELEMETRY').station;
    assert.equal(first.simTime,36);assert.equal(first.stationQueues[1],0,'the newcomer was at the rider’s terminal and had free seats');
    assert.ok(newcomer.passengers.includes(rider));assert.equal(observed.waiting,0);
    const dep=observed.recent.find(r=>r.kind==='departure'&&r.trainId===newcomer.id);
    assert.deepEqual([dep.at,dep.boarded,dep.load],[36,1,1]);
    assert.deepEqual({...first.services[1].recent[0]},{at:36,stationId:1,direction:1,boarded:1});
    assert.equal(first.services[1].platformWait,12);assert.equal(first.services[1].headway,null);
    for(let i=0;i<80&&w.last('TICK').totalRidership===0;i++)w.tick();
    const arrived=w.last('TICK');assert.equal(arrived.totalRidership,1);assert.equal(arrived.fareReceipts,1.2);
    t.diagnostic(JSON.stringify({departure:first.simTime,arrival:arrived.simTime,platformWait:first.services[1].platformWait}));
});

test('an added train does not jump the next timetable slot if Auto is edited before resuming',()=>{
    const {w,rider,newcomer}=pausedAutoFleetAtOrigin();
    w.send('SET_INTERVAL',{id:1,interval:120});w.send('START');
    for(let i=0;i<7;i++){
        w.tick();const prior=w.last('TICK');
        assert.equal(prior.stationQueues[1],1);assert.equal(prior.services[1].recent.length,0);
    }
    assert.equal(w.last('TICK').simTime,108);
    w.tick();const first=w.last('TICK');
    assert.equal(first.simTime,120);assert.equal(first.stationQueues[1],0,'the newly staged train boards the first available departure');
    assert.ok(newcomer.passengers.includes(rider));assert.equal(first.services[1].platformWait,96);
    assert.deepEqual({...first.services[1].recent.find(d=>d.stationId===1)},{at:120,stationId:1,direction:1,boarded:1,scheduledAt:120,scheduleDelaySeconds:0});
    assert.deepEqual({...first.services[1].recent.find(d=>d.stationId===2)},{at:120,stationId:2,direction:-1,boarded:0,scheduledAt:120,scheduleDelaySeconds:0});
    assert.deepEqual({...first.services[1].dispatchReliability},{onTime:2,late:0,canceled:0,pending:0,lateSeconds:0});
});

test('undoing a paused Auto fleet add withdraws its unlaunched train before it boards or records a departure',()=>{
    const {w,newcomer}=pausedAutoFleetAtOrigin();
    w.send('SET_FLEET',{id:1,count:1});w.send('START');w.tick();
    const first=w.last('TICK');
    assert.equal(first.simTime,36);assert.equal(first.stationQueues[1],1);
    assert.equal(first.trains.features.some(train=>train.properties.id===newcomer.id),false);
    assert.equal(first.services[1].active,1);assert.equal(first.services[1].recent.length,0);
});

test('Auto fleet addition leaves the original Rush and historical replay dispatch policy in place',()=>{
    for(const mode of ['SET_RUSH','SET_ARL']){
        const {w,newcomer}=pausedAutoFleetAtOrigin(mode);
        assert.equal(newcomer.state,'moving');
        w.send('START');w.tick();const frame=w.last('TICK');
        assert.ok(newcomer.distanceAlongLine>0);
        assert.equal(frame.services[1].recent.length,0);assert.equal(frame.stationQueues[1],1);
    }
});

test('paused shared interval edits retire obsolete reservations, and returning to the old number cannot resurrect a slot',t=>{
    const create=()=>{
        const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
        const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Shared '+(i+1)}}));
        const routes=[1,2,3].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},
            properties:{id,interval:120,fleet:2,...(id!==1?{sharedWith:1}:{})}}));
        w.send('UPDATE_NETWORK',{lines:routes,stations:stops,revision:161});
        const journey=w.journey(1,3);assert.equal(journey.legs[0].lineId,2);
        const rider={id:2941,originStationId:1,destinationStationId:3,route:journey,currentLegIndex:0,spawnTime:0,readyAt:0};
        w.exchange.add(rider);w.inspectLines().queues[1].push(rider);
        w.send('WATCH_INSPECTOR',{stationId:1,lineId:2});w.send('START');
        for(let i=0;i<11;i++)w.tick();w.send('PAUSE');
        const held=w.last('TICK');
        assert.equal(held.simTime,132);assert.equal(held.services[2].signalHeld,2);assert.equal(held.services[2].dispatchReliability.pending,2);
        assert.equal(held.services[3].signalHeld,2);assert.equal(held.services[3].dispatchReliability.pending,2);
        return w;
    };
    const w=create(),noOp=create(),snapshot=w.last('TICK').services[2];
    w.send('SET_INTERVAL',{id:2,interval:240});
    const first=w.last('SERVICE_STATE');
    // Inspect before asserting: no simulated time change, and the other route
    // must still have both genuine reservations for its established slots.
    const stationAfterEdit=w.last('INSPECTOR_TELEMETRY');
    assert.equal(stationAfterEdit.at,132);
    assert.deepEqual(Array.from(stationAfterEdit.station.heldDepartures??[],r=>r.lineId),[3,3]);
    assert.equal(first[3].signalHeld,2);assert.equal(first[3].dispatchReliability.pending,2);
    w.send('SET_INTERVAL',{id:2,interval:120});
    const restored=w.last('SERVICE_STATE'),stationAfterRestore=w.last('INSPECTOR_TELEMETRY');
    assert.deepEqual(Array.from(stationAfterRestore.station.heldDepartures??[],r=>r.lineId),[3,3],
        'returning the interval selector to 120 does not recreate the discarded reservation');
    assert.equal(first[2].signalHeld,0);assert.equal(restored[2].signalHeld,0);
    assert.equal(restored[2].signalSeconds,snapshot.signalSeconds,'retain elapsed physical delay, not a current hold');
    assert.deepEqual({...restored[2].dispatchReliability},{onTime:0,late:0,canceled:0,pending:0,lateSeconds:0});
    noOp.send('SET_INTERVAL',{id:2,interval:120});
    assert.equal(noOp.last('SERVICE_STATE')[2].signalHeld,2,'an interval no-op does not change the pending slot');
    for(const run of [w,noOp]){run.send('START');run.tick();run.tick();}
    const fixed=w.last('TICK'),control=noOp.last('TICK');
    assert.equal(fixed.simTime,156);assert.equal(control.simTime,156);
    assert.equal(fixed.services[2].recent.length,0);assert.equal(fixed.stationQueues[1],1);
    assert.equal(control.stationQueues[1],0,'a genuine, unchanged hold can still carry its waiting rider');
    assert.equal(fixed.services[3].recent.length,2,'the unaffected earlier reservation clears, even though the shared rail is unchanged');
    assert.ok(fixed.services[3].recent.every(d=>d.at===156&&d.scheduledAt===120&&d.scheduleDelaySeconds===36));
    assert.equal(fixed.services[3].dispatchReliability.late,2);
    assert.ok(control.services[2].recent.every(d=>d.at===156&&d.scheduledAt===120&&d.scheduleDelaySeconds===36));
    assert.equal(control.services[2].dispatchReliability.late,2);
    let state=fixed;
    for(let i=0;i<35&&!state.services[2].recent.length;i++){w.tick();state=w.last('TICK');}
    const newRelease=state.services[2].recent[0];assert.ok(newRelease);
    assert.deepEqual([newRelease.scheduledAt,newRelease.at],[240,240],'wait for a real slot on the edited timetable');
    assert.equal(state.stationQueues[1],0);assert.equal(w.last('INSPECTOR_TELEMETRY').station.waiting,0);
    assert.equal(state.services[2].recent.find(d=>d.stationId===1).boarded,1);
    assert.equal(state.services[2].dispatchReliability.onTime+state.services[2].dispatchReliability.late,state.services[2].recent.length);
    t.diagnostic(JSON.stringify({oldSlot:120,noOpRelease:156,otherLineRelease:fixed.services[3].recent[0].at,
        editedFirstDeadline:newRelease.scheduledAt,editedFirstRelease:newRelease.at,editorHistory:state.services[2].dispatchReliability}));
});

test('a paused fleet withdrawal clears only its live signal hold without consuming the reservation before time advances',t=>{
    const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
    const steps=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Signal '+(i+1)}}));
    const localExpress=[1,2,3].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},
        properties:{id,interval:120,fleet:2,...(id!==1?{sharedWith:1}:{})}}));
    w.send('UPDATE_NETWORK',{lines:localExpress,stations:steps,revision:172});
    w.send('WATCH_INSPECTOR',{stationId:3,lineId:2});w.send('START');
    for(let i=0;i<11;i++)w.tick();w.send('PAUSE');
    const stages=[];
    const capture=(phase,services)=>{
        const packet=w.last('INSPECTOR_TELEMETRY');
        stages.push({phase,at:packet.at,routes:[2,3].map(id=>({id,held:services[id].signalHeld,
            history:services[id].dispatchReliability,completed:services[id].recent.map(d=>[d.stationId,d.at])})),
            stationHolds:Array.from(packet.station.heldDepartures??[],h=>[h.lineId,h.trainId,h.heldAt])});
    };
    const route2Holds=packet=>Array.from(packet.station.heldDepartures??[]).filter(h=>h.lineId===2);
    const before=w.last('TICK').services[2],both=w.last('INSPECTOR_TELEMETRY');
    capture('before',w.last('TICK').services);
    assert.equal(both.at,132);assert.equal(before.signalHeld,2);assert.equal(before.dispatchReliability.pending,2);
    assert.deepEqual(route2Holds(both).map(h=>h.heldAt),[1,3]);
    const [west,east]=route2Holds(both).map(h=>h.trainId);
    w.send('SET_FLEET',{id:2,count:1});
    const reduced=w.last('SERVICE_STATE')[2],one=w.last('INSPECTOR_TELEMETRY');
    assert.equal(one.at,132);assert.deepEqual(route2Holds(one).map(h=>h.trainId),[west]);
    capture('paused withdrawal',w.last('SERVICE_STATE'));
    assert.equal(reduced.retiring,1);
    assert.equal(w.last('SERVICE_STATE')[3].signalHeld,2);
    assert.equal(reduced.signalHeld,1,'line current holds must not count the withdrawn platform visit');
    assert.equal(reduced.signalSeconds,before.signalSeconds);
    assert.deepEqual({...reduced.dispatchReliability},{onTime:0,late:0,canceled:0,pending:2,lateSeconds:0},
        'pending slot outcomes belong to the prior processed tick, not to a paused menu edit');
    w.send('SET_FLEET',{id:2,count:2});
    const restored=w.last('SERVICE_STATE')[2],same=w.last('INSPECTOR_TELEMETRY');
    assert.equal(same.at,132);assert.equal(restored.signalHeld,2);
    assert.deepEqual(route2Holds(same).map(h=>h.trainId),[west,east],'undo retains the identical physical nominations');
    assert.deepEqual({...restored.dispatchReliability},{...before.dispatchReliability});
    capture('paused restore',w.last('SERVICE_STATE'));
    w.send('SET_FLEET',{id:2,count:2});
    assert.equal(w.last('SERVICE_STATE')[2].signalHeld,2,'unchanged fleet retains both live nominations');
    capture('paused no-op',w.last('SERVICE_STATE'));
    w.send('SET_FLEET',{id:2,count:1});w.send('START');w.tick();
    const actual=w.last('TICK').services[2];
    assert.equal(w.last('TICK').simTime,144);assert.equal(actual.signalHeld,1);
    assert.equal(w.last('TICK').services[3].signalHeld,2);
    capture('resumed withdrawal',w.last('TICK').services);
    assert.deepEqual({...actual.dispatchReliability},{onTime:0,late:0,canceled:1,pending:1,lateSeconds:0});
    w.tick();
    const released=w.last('TICK').services[2];
    assert.equal(released.signalHeld,0);assert.equal(released.recent.length,1);
    assert.deepEqual([released.recent[0].stationId,released.recent[0].scheduledAt,released.recent[0].at],[1,120,156]);
    assert.deepEqual({...released.dispatchReliability},{onTime:0,late:1,canceled:1,pending:0,lateSeconds:36});
    const peer=w.last('TICK').services[3];
    assert.deepEqual([...peer.recent].map(d=>[d.stationId,d.at]),[[3,156]],'the unchanged peer still uses the cleared east terminal');
    assert.equal(peer.signalHeld,1);assert.equal(peer.dispatchReliability.late,1);assert.equal(peer.dispatchReliability.pending,1);
    capture('asymmetric physical release',w.last('TICK').services);
    t.diagnostic(JSON.stringify(stages));
});

test('fixed NYC tract access reuses exact inbound/outbound results and invalidates on coordinate, layout and pack changes',()=>{
    const w=harness(),{coords,stations,line}=plannerPair();
    const access=[];
    const ground=offset=>({access(tract,stop,egress){access.push([tract,...stop,egress]);return offset+(egress?70:30);}});
    const read=(point,tract=5,egress=false)=>Array.from(w.nycAccess(point,tract,egress)??[],s=>[s.id,s.meters]);
    w.loadNyc(undefined,ground(0));
    w.send('UPDATE_NETWORK',{lines:[line(1,2,120)],stations,revision:181});
    assert.deepEqual(read(coords[0]),[[1,30]]);const first=access.length;assert.equal(first,1);
    assert.deepEqual(read([...coords[0]]),[[1,30]]);assert.equal(access.length,first,'a true repeated tract is not rescanned');
    assert.deepEqual(read(coords[0],5,true),[[1,70]]);assert.equal(access.length,first+1);
    assert.deepEqual(read(coords[0],5,true),[[1,70]]);assert.equal(access.length,first+1);
    assert.deepEqual(read([coords[0][0]+.002,coords[0][1]]),[[1,30]]);assert.equal(access.length,first+2,'same numeric tract with changed coordinates cannot reuse data');
    w.send('UPDATE_NETWORK',{lines:[line(1,2,120)],stations:stations.map(s=>s.id===1?{...s,id:33,properties:{...s.properties,id:33}}:s),revision:182});
    assert.deepEqual(read(coords[0]),[[33,30]]);assert.equal(access.length,first+3,'the actual replacement station is used');
    w.loadNyc(undefined,ground(100));
    assert.deepEqual(read(coords[0]),[[33,130]]);assert.equal(access.length,first+4,'dataset indices are not reused across ground packs');
    w.loadNyc(undefined,undefined);assert.deepEqual(read(coords[0]),[]);
});

test('manual planning uses the current walking graph, not the separate cached NYC tract access',async()=>{
    const {coords,stations,line}=plannerPair();
    const terminal=coords[0],offset=[terminal[0]+.00035,terminal[1]];
    async function reproduce(path){
        const graph=JSON.stringify([{bounds:[100.49,13.73,100.58,13.76]},
            [...offset,...terminal].map(x=>Math.round(x*1e5)),path?[0,1,3]:[]]);
        const w=harness(627,undefined,async()=>new Response(graph));
        w.send('SET_CITY',{city:'new-york'});
        w.loadNyc(undefined,{access:()=>630});
        w.send('UPDATE_NETWORK',{lines:[line(1,2,120)],stations,revision:183});
        assert.deepEqual(Array.from(w.nycAccess(offset,3),x=>x.meters),[630]);
        w.send('PLAN_JOURNEY',{origin:offset,destination:coords[1],request:291});
        await new Promise(resolve=>setImmediate(resolve));
        return w.last('JOURNEY_PLAN_RESULT');
    }
    const linked=await reproduce(true),broken=await reproduce(false);
    assert.equal(linked.request,291);assert.equal(linked.walkAccess[0].state,'routed');
    assert.ok(linked.walkToStationTime>0&&linked.walkToStationTime<40);
    assert.equal(broken.request,291);assert.equal(broken.route,undefined);
    assert.match(broken.reason,/No connected rail trip/);
});

test('skip an impossible timed search, then allow a new Auto connection in the mixed fallback',()=>{
    const locations=[[100.5,13.74],[100.523,13.74],[100.594,13.74],[100.618,13.74]],calls=[];
    const stops=locations.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Bound '+(i+1)}}));
    const route=(id,from,to,interval)=>({type:'Feature',id,geometry:{type:'LineString',coordinates:[locations[from],locations[to]]},properties:{id,interval,fleet:4}});
    const segmentA=route(1,0,1,240),segmentB=route(2,2,3,240),autoLink=route(3,1,2,0);
    const w=harness(627,undefined,undefined,{timetable:args=>calls.push(args.slice(0,2))});
    w.send('UPDATE_NETWORK',{lines:[segmentA,segmentB],stations:stops,revision:184});
    w.send('PLAN_JOURNEY',{origin:locations[0],destination:locations[3],request:412});
    assert.match(w.last('JOURNEY_PLAN_RESULT').reason,/No connected rail trip/);
    assert.equal(calls.length,0,'clock labels are not searched when no route fits even the optimistic transfer budget');
    assert.equal(w.forecastBase(),0,'the first impossible query still creates the original schedule snapshot');
    w.send('START');w.tick();w.send('PAUSE');
    w.send('PLAN_JOURNEY',{origin:locations[0],destination:locations[1],request:414});
    assert.ok(w.last('JOURNEY_PLAN_RESULT').route);
    assert.equal(w.forecastBase(),0,'the later reachable query uses that exact existing snapshot');
    calls.length=0;
    w.send('UPDATE_NETWORK',{lines:[segmentA,segmentB,autoLink],stations:stops,revision:185,additive:true});
    w.send('PLAN_JOURNEY',{origin:locations[0],destination:locations[3],request:413});
    const linked=w.last('JOURNEY_PLAN_RESULT');
    assert.equal(linked.request,413);assert.equal(linked.timingSource,'mixed-estimate');
    assert.deepEqual(Array.from(linked.route.legs,l=>l.lineId),[1,3,2]);
    assert.ok(calls.length>0,'the added Auto service cannot be omitted from the optimistic topology');
    assert.equal(w.forecastBase(),12,'real topology change still invalidates the old snapshot');
});

async function boundedManualWalkQuery({stationFeatures,lineFeatures,origin,destination,body,request=551}){
    const checked=[];
    const w=harness(627,undefined,async()=>new Response(body),{walk:args=>{
        checked.push({point:Array.from(args[0]),count:args[1].length,reverse:args[2],radius:args[3]});
    }});
    w.send('UPDATE_NETWORK',{lines:lineFeatures,stations:stationFeatures,revision:195});
    w.send('PLAN_JOURNEY',{origin,destination,request});
    await new Promise(resolve=>setImmediate(resolve));
    return {reply:w.last('JOURNEY_PLAN_RESULT'),checked};
}
const manualStops=coords=>coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Walk stop '+(i+1)}}));
const manualRail=(id,coordinates)=>({type:'Feature',id,geometry:{type:'LineString',coordinates},properties:{id,fleet:3,interval:0}});

test('manual Journey refills four rejected real Bangkok foot routes and finds the same bounded fifth-station trip',async()=>{
    const origin=[100.50214,13.75291],destination=[100.549,13.744];
    const decoys=[[100.50134,13.75215],[100.50393,13.75398],[100.50398,13.75517],[100.5071,13.75325]],walkable=[100.49756,13.75055];
    const actualWalk=gunzipSync(readFileSync(new URL('../assets/bangkok-walk.json.gz',import.meta.url)));
    const graph=new walk.WalkGraph(JSON.parse(actualWalk));
    assert.ok(graph.plan(origin,decoys).every(link=>link.state==='disconnected'));
    const trueWalk=graph.plan(origin,[walkable])[0];
    assert.equal(trueWalk.state,'routed');assert.ok(Math.abs(trueWalk.meters-994.8553734786387)<1e-6);
    const stationFeatures=manualStops([...decoys,walkable,destination]);
    const usable=manualRail(1,[walkable,destination]);
    const params={stationFeatures,origin,destination,body:actualWalk};
    const {reply,checked}=await boundedManualWalkQuery({...params,lineFeatures:[usable,manualRail(2,decoys)]});
    const control=await boundedManualWalkQuery({...params,lineFeatures:[usable]});
    assert.equal(reply.route?.legs[0].fromStationId,5,'the true connected fifth platform survives a full first batch of rejected mapped walks');
    assert.equal(reply.route.legs[0].toStationId,6);
    assert.equal(JSON.stringify(reply),JSON.stringify(control.reply),'same routed result and path as the unbiased connected control');
    assert.deepEqual(checked.filter(x=>!x.reverse).map(x=>[x.count,x.radius]),[[4,1800],[1,1800]]);
});

test('manual Journey walking fallback keeps direction and admits a real 16th candidate without looking past its budget',async()=>{
    const origin=[100.5,13.74],destination=[100.55,13.74];
    const near=Array.from({length:17},(_,i)=>[100.5+(i+1)*.00050,13.74]);
    const probe=async (rank,reverse)=>{
        const coords=[...near.slice(0,rank),destination],end=coords.at(-2);
        // The only mapped walking link is deliberately one-way: origin → ranked platform.
        const body=JSON.stringify([{bounds:[100.49,13.73,100.56,13.75]},[origin,...coords].flat().map(x=>Math.round(x*1e5)),[0,rank,1]]);
        return boundedManualWalkQuery({stationFeatures:manualStops(coords),lineFeatures:[manualRail(1,[end,destination]),manualRail(2,coords.slice(0,-2))],
            origin:reverse?destination:origin,destination:reverse?origin:destination,body});
    };
    const within=await probe(16,false);
    assert.equal(within.reply.route?.legs[0].fromStationId,16);
    assert.deepEqual(within.checked.filter(x=>!x.reverse).map(x=>[x.count,x.radius]),[[4,1800],[12,1800]]);
    const beyond=await probe(17,false);
    assert.equal(beyond.reply.route,undefined);
    assert.match(beyond.reply.reason,/closest 16 stations/);
    assert.deepEqual(beyond.checked.filter(x=>!x.reverse).map(x=>[x.count,x.radius]),[[4,1800],[12,1800]]);
    const reverse=await probe(16,true);
    assert.equal(reverse.reply.route,undefined,'the refill cannot reverse a one-way walk link');
    assert.match(reverse.reply.reason,/No connected rail trip/);
    assert.deepEqual(reverse.checked.filter(x=>x.reverse).map(x=>[x.count,x.radius]),[[4,1800],[12,1800]]);
});

const mappedManualCases=[
    {city:'new-york',asset:'cities/NYC/nyc-walk.pack.gz', origin:[-73.97576,40.75206],
        decoys:[[-73.97574,40.75205],[-73.97595,40.75176],[-73.97599,40.75172],[-73.97609,40.75158]],
        stockCandidate:7,meters:142},
    {city:'bangkok',asset:'bangkok-walk.json.gz', origin:[100.5175971,13.7376083],
        decoys:[[100.51739,13.73766],[100.5173,13.7377],[100.51726,13.73768],[100.51709,13.73775]],
        stockCandidate:1,meters:226},
];
const mappedManualStation=(id,coordinates)=>({type:'Feature',id,geometry:{type:'Point',coordinates},properties:{id,name:'Authored spur '+id}});
function mappedManualScenario(test,n){
    const ny=test.city==='new-york',base=ny?nycCorridorLayout():blueCorridorLayout(),six=nycSixLayout(7,2);
    const lines=ny?[...base.lines,...six.lines]:[...base.lines],stations=ny?[...base.stations,...six.stations]:[...base.stations];
    for(let i=0;i<n;i++){
        const stop=test.decoys[i],end=[stop[0]+.004+(i%2)*.0015,stop[1]+.003+i*.0015];
        lines.push({...manualRail(101+i,[stop,end]),properties:{id:101+i,interval:0,fleet:2}});
        stations.push(mappedManualStation(101+i,stop),mappedManualStation(201+i,end));
    }
    return {layout:normalizeLayout({lines,stations}),destination:base.stations.at(-1).geometry.coordinates};
}
function mappedManualHarness(test,{available=true,hold=false,careerMode=false}={}){
    const body=gunzipSync(readFileSync(new URL('../assets/'+test.asset,import.meta.url))),feed=Promise.withResolvers();
    const walks=[],searches=[],rail=[],bounds=[],components=[],fetches=[],received=new Map();
    const w=harness(627,undefined,async url=>{
        const basename=url.pathname.split('/').at(-1);
        if(basename!==test.asset.split('/').at(-1))return new Response('',{status:503});
        fetches.push(basename);
        if(hold)await feed.promise;
        return available?new Response(body):new Response('',{status:503});
    },{walk:args=>walks.push({reverse:args[2],count:args[1].length,limit:args[3]}),
        accessible:args=>searches.push(args.slice(0,2).map(points=>Array.from(points,p=>p.id))),
        timetable:args=>rail.push(args.slice(0,2)),nominal:args=>rail.push(args.slice(0,2)),clock:args=>rail.push(args.slice(0,2)),
        bound:(a,b,possible)=>bounds.push([a,b,possible]),components:map=>components.push(map),
        message:({type,payload})=>{
            if(type==='JOURNEY_PLAN_RESULT'){const done=received.get(payload.request);received.delete(payload.request);done?.(payload);}
        }});
    if(careerMode)w.send('SET_CAREER');
    w.send('SET_CITY',{city:test.city});
    const query=(origin,destination,request,dispatchRevision=1)=>new Promise(resolve=>{
        received.set(request,resolve);w.send('PLAN_JOURNEY',{origin,destination,request,dispatchRevision});
    });
    return {w,walks,searches,rail,bounds,components,fetches,query,feed,body};
}
const legIds=packet=>Array.from(packet.route?.legs??[],leg=>[leg.lineId,leg.fromStationId,leg.toStationId,leg.transferTime]);
const walkCounts=(w,reverse)=>w.walks.filter(x=>x.reverse===reverse).map(x=>x.count);

for(const city of mappedManualCases)test(city.city+' manual Journey sees the real fifth walkable platform only after four working isolated services fail',{timeout:12000},async t=>{
    const model=mappedManualHarness(city),{w}=model;
    w.send('RESTORE_PROGRESS',{budget:5e9,simTime:25200});
    const starting=mappedManualScenario(city,3),expanded=mappedManualScenario(city,4);
    w.send('UPDATE_NETWORK',{...starting.layout,revision:201});
    const reference=[];
    for(let reverse=0;reverse<2;reverse++){
        const [a,b]=reverse?[starting.destination,city.origin]:[city.origin,starting.destination];
        const before=model.searches.length;
        reference.push(await model.query(a,b,711+reverse));
        assert.equal(model.searches.length-before,1,'the positive first attempt is never widened');
        assert.ok(reference.at(-1).route?.legs.length);
    }
    w.send('UPDATE_NETWORK',{...expanded.layout,revision:202});
    assert.equal(w.inspectLines().trains.filter(x=>x.lineId>=101).length,8,'all four nearer spurs are genuinely operating');
    w.send('PAUSE');
    assert.equal(w.last('CHECKPOINT').progress.simTime,25200);
    assert.equal(w.last('CHECKPOINT').progress.budget,5e9);
    const baseline=JSON.stringify(w.last('CHECKPOINT')),svc=JSON.stringify(w.last('SERVICE_STATE'));
    const evidence=[];
    for(let reverse=0;reverse<2;reverse++){
        model.searches.length=model.walks.length=model.rail.length=0;
        const [a,b]=reverse?[expanded.destination,city.origin]:[city.origin,expanded.destination];
        const reply=await model.query(a,b,711+reverse);
        assert.equal(JSON.stringify(reply),JSON.stringify(reference[reverse]),'recovered route, access, timings and packet identity match the same healthy query');
        assert.equal(Math.round(reply.walkAccess[reverse?1:0].meters),city.meters);
        assert.equal(reply.walkAccess[reverse?1:0].state,'routed');
        assert.equal(model.searches.length,2);
        assert.deepEqual(model.searches[0][reverse?1:0],[101,102,103,104]);
        assert.equal(model.searches[1][reverse?1:0][4],city.stockCandidate);
        assert.match(JSON.stringify(legIds(reply)),city.city==='new-york'?/180/:/\[1,/);
        for(const d of [false,true]){
            assert.ok(walkCounts(model,d).reduce((a,b)=>a+b,0)<=16);
            assert.ok(walkCounts(model,d).length<=2);
        }
        assert.ok(model.walks.every(x=>x.limit===1800));
        assert.ok(model.rail.length<=4,'both scheduler paths count against the bounded extra search');
        evidence.push({reverse,walks:[walkCounts(model,false),walkCounts(model,true)],railSolves:model.rail.length,mappedMeters:city.meters});
    }
    assert.equal(model.fetches.length,1,'all manual requests use one actual packaged walking graph');
    w.send('PAUSE');
    assert.equal(JSON.stringify(w.last('CHECKPOINT')),baseline);
    assert.equal(JSON.stringify(w.last('SERVICE_STATE')),svc);
    assert.equal(w.starts(),0);
    t.diagnostic(JSON.stringify(evidence));
});

for(const city of mappedManualCases)test(city.city+' widening never invents access for missing or disconnected walking, or reuses a stale topology request',{timeout:12000},async()=>{
    const {layout,destination}=mappedManualScenario(city,4);
    const missing=mappedManualHarness(city,{available:false});
    missing.w.send('UPDATE_NETWORK',{...layout,revision:210});
    assert.equal((await missing.query(city.origin,destination,721)).route,undefined);
    assert.equal(missing.searches.length,1);
    assert.equal(missing.walks.length,0);
    assert.equal(missing.fetches.length,1);

    const retired=mappedManualHarness(city,{hold:true});
    retired.w.send('UPDATE_NETWORK',{...layout,revision:211});
    const old=retired.query(city.origin,destination,722,5);
    const disconnected={stations:layout.stations,lines:layout.lines.filter(l=>l.id>=101)};
    retired.w.send('UPDATE_NETWORK',{...disconnected,revision:212});
    const current=retired.query(city.origin,destination,723,6);
    retired.feed.resolve();
    const [dropped,empty]=await Promise.all([old,current]);
    assert.equal(dropped.stale,true);assert.equal(dropped.dispatchRevision,5);assert.equal(dropped.route,undefined);
    assert.equal(empty.request,723);assert.equal(empty.dispatchRevision,6);assert.equal(empty.route,undefined);
    assert.equal(retired.fetches.length,1);

    // A legacy Census mapping request is not an ordinary Journey, even with healthy walks.
    retired.w.send('UPDATE_NETWORK',{...layout,revision:213});
    assert.equal((await retired.query(city.origin,destination,-41,7)).route,undefined);
    assert.equal((await retired.query(city.origin,destination,724,7)).route.legs.length,city.city==='new-york'?2:1);

    const career=mappedManualHarness(city,{careerMode:true});
    career.w.send('UPDATE_NETWORK',{...layout,revision:214});
    assert.equal((await career.query(city.origin,destination,725)).route,undefined);
    assert.equal(career.searches.length,1,'Career still uses the existing route choice');
});

test('a capped manual Journey ranks new topology-eligible pairs by routed access with stable ties',()=>{
    const source=readFileSync(new URL('../simulation.worker.ts',import.meta.url),'utf8');
    const start=source.indexOf('const EXTRA_MANUAL_RAIL_PAIRS='),end=source.indexOf('function handlePlanJourney(',start);
    assert.ok(start>=0&&end>start);
    const program=ts.transpile(source.slice(start,end),{target:ts.ScriptTarget.ES2022});
    const choose=vm.runInNewContext(program+'extraManualRailPairs;');
    const stops=(...ids)=>ids.map(([id,meters])=>({id,meters}));
    const originalFrom=new Set([1]),originalTo=new Set([8]);
    const from=stops([1,1],[2,28],[3,10],[4,10]),to=stops([8,1],[9,12]);
    const examined=[];
    const choice=choose(from,to,originalFrom,originalTo,(a,b)=>{examined.push([a,b]);return a!==1;});
    const pairs=(value)=>Array.from(value.selected,([id,ds])=>[id,...ds]);
    assert.deepEqual(pairs(choice),[[3,8],[4,8]],'new shorter paths beat a previously listed stop; exact ties preserve original from rank');
    assert.equal(choice.limited,true,'a third reachable but unsearched pair is a real limit');
    assert.deepEqual(examined,[[3,8],[4,8],[1,9],[3,9]],'known first-pass and unreachable pairs do not consume the cap');
    const exact=choose(from,to,originalFrom,originalTo,(a,b)=>b===8&&(a===3||a===4));
    assert.deepEqual(pairs(exact),pairs(choice));
    assert.equal(exact.limited,false,'exactly filling the two slots is not a partial search when no possible pair was skipped');
});

for(const city of mappedManualCases)test(city.city+' ordinary manual widening respects the hard two-batch budget at both packed-map pins',{timeout:12000},async t=>{
    const model=mappedManualHarness(city),{w}=model;
    const packed=walk.decodeWalkBytes(model.body),[meta,flat]=packed,graph=new walk.WalkGraph(packed);
    // Tha Phra itself is outside the packaged walk rectangle. Use a second genuinely covered Bangkok pin for this ceiling case.
    const destination=city.city==='bangkok'?[100.482,13.755]:mappedManualScenario(city,0).destination;
    const near=(pin,reverse)=>{
        const candidates=[];
        for(let i=0;i<flat.length;i+=2){
            const p=[flat[i]/1e5,flat[i+1]/1e5],m=walk.localMeters(pin,p,meta.longitudeMeters);
            if(m>=8&&m<250)candidates.push({p,m});
        }
        candidates.sort((a,b)=>a.m-b.m);
        const spread=[];
        for(const {p} of candidates){
            if(spread.every(q=>walk.localMeters(p,q,meta.longitudeMeters)>6))spread.push(p);
            if(spread.length>=45)break;
        }
        const routed=graph.plan(pin,spread,reverse,1800).flatMap((p,i)=>p.state==='routed'?[spread[i]]:[]);
        assert.ok(routed.length>=17,'both ends really have a tail on the shipped directional foot graph');
        return routed.slice(0,17);
    };
    const a=near(city.origin,false),b=near(destination,true);
    w.send('UPDATE_NETWORK',{...normalizeLayout({
        lines:[manualRail(1,a),manualRail(2,b)],
        stations:[...a.map((p,i)=>mappedManualStation(i+1,p)),...b.map((p,i)=>mappedManualStation(i+30,p))],
    }),revision:215});
    assert.equal(w.inspectLines().trains.length,6,'the synthetic clusters are actual independent working rail services');
    const reply=await model.query(city.origin,destination,726);
    assert.equal(reply.route,undefined);
    assert.match(reply.reason,/closest 16 stations/);
    assert.deepEqual(walkCounts(model,false),[4,12]);assert.deepEqual(walkCounts(model,true),[4,12]);
    assert.deepEqual(model.searches.map(args=>args.map(stops=>stops.length)),[[4,4]]);
    assert.equal(model.rail.length,16,'the original 4 × 4 nominal searches are the only full routing calls');
    assert.equal(model.bounds.length,240,'the extension visits each not-yet-checked pair exactly once at the cheap transfer bound');
    assert.equal(new Set(model.bounds.map(([a,b])=>a+':'+b)).size,240);
    assert.ok(model.bounds.every(([, ,possible])=>!possible));
    assert.equal(model.fetches.length,1);
    t.diagnostic(JSON.stringify({walksPerEnd:[4,12],originalRailQueries:model.rail.length,unreachablePairs:model.bounds.length}));

    // As a deliberately extreme imported layout, this one service connects
    // both mapped clusters on paper but cannot reach the other within three
    // game hours. The topology bound therefore cannot itself limit the work.
    const bends=city.city==='new-york'?[[-74.02,40.694],[-73.94,40.76]]:[[100.48,13.725],[100.548,13.759]];
    const joined=[...a,...Array.from({length:100},(_,i)=>bends[i%2]),...b];
    const folded=normalizeLayout({
        lines:[{...manualRail(1,joined),properties:{id:1,interval:600,fleet:1}}],
        stations:[...a.map((p,i)=>mappedManualStation(i+1,p)),...b.map((p,i)=>mappedManualStation(i+30,p))],
    });
    assert.equal(model.components.length,0,'no index was necessary for Auto');
    w.send('UPDATE_NETWORK',{...folded,revision:216});
    assert.equal(model.components.length,0,'index is not built at network setup');
    model.walks.length=model.searches.length=model.rail.length=model.bounds.length=0;
    const declined=await model.query(city.origin,destination,727);
    assert.equal(declined.route,undefined);
    assert.equal(declined.reason,'No rail trip found in the limited station search. Try moving a pin closer to a served station.');
    assert.deepEqual(walkCounts(model,false),[4,12]);assert.deepEqual(walkCounts(model,true),[4,12]);
    assert.equal(model.rail.length,0,'separate current forecast calls rule out all 18 finite queries without weakening the exact solver');
    assert.equal(model.bounds.length,21,'physical topology checks and bounded follow-on pair count stay the same');
    assert.ok(model.bounds.every(([, ,possible])=>possible));
    assert.equal(model.components.length,1);
    const component=model.components[0];
    assert.notEqual(component.get(1),component.get(30));
    const repeat=await model.query(city.origin,destination,728);
    assert.equal(repeat.reason,declined.reason);assert.equal(model.components.length,1);
    assert.equal(model.rail.length,0,'repeat query uses the existing exact snapshot and result cache');

    w.send('UPDATE_NETWORK',{...folded,revision:217});
    model.rail.length=0;
    const legacy=await model.query(city.origin,destination,-729);
    assert.equal(legacy.route,undefined);
    assert.equal(model.rail.length,16,'a Census/legacy request still takes its original finite path');
    assert.equal(model.components.length,1,'the legacy request did not build a forecast component index');
    const newer=await model.query(city.origin,destination,730);
    assert.equal(newer.reason,declined.reason);
    assert.equal(model.components.length,2,'a current manual query cannot use the retired profile index');
    assert.notStrictEqual(model.components[1],component);
    assert.equal(model.rail.length,16,'any two new eligible pairs can skip only their finite calls');
    assert.equal(model.fetches.length,1);
    t.diagnostic(JSON.stringify({allTopologyPossible:true,walksPerEnd:[4,12],manualSolverCalls:0,untouchedLegacyCalls:16}));
});

test('manual NYC mixed Journey only shows a boarding clock backed by a usable train call after an L fleet edit',async()=>{
    const l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const broadway=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
    const {layout:q}=buildQProposal(broadway,17,3);
    const mapped=gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-walk.pack.gz',import.meta.url)));
    const awaited=new Map();
    // The shipped platform and walking graphs are real. Isolate the off-peak
    // operations scenario from passenger dwell to identify the missed slot.
    const w=harness(627,undefined,async url=>url.pathname.endsWith('/nyc-walk.pack.gz')?new Response(mapped):{ok:false},
        {message:m=>{if(m.type==='JOURNEY_PLAN_RESULT')awaited.get(m.payload.request)?.(structuredClone(m.payload));}});
    w.send('SET_CITY',{city:'new-york'});
    w.send('RESTORE_PROGRESS',{simTime:79204,budget:5e9});
    w.send('UPDATE_NETWORK',{lines:[...l.lines,...six.lines,...q.lines],stations:[...l.stations,...six.stations,...q.stations],revision:20});
    w.send('START');for(let n=0;n<11;n++)w.tick();w.send('PAUSE');
    assert.equal(w.last('TICK').simTime,79336);
    w.send('SET_FLEET',{id:1,count:2});
    assert.equal(w.last('SERVICE_STATE')[1].active,3);assert.equal(w.last('SERVICE_STATE')[1].retiring,1);
    const bedford=l.stations[5].geometry.coordinates,grandCentral=six.stations[0].geometry.coordinates,atlantic=q.stations[4].geometry.coordinates;
    const nearBedford=[-73.952872,40.716304];
    async function ask(request,origin,destination,dispatchRevision){
        const reply=new Promise(resolve=>awaited.set(request,resolve));
        w.send('PLAN_JOURNEY',{origin,destination,request,dispatchRevision});
        try{const result=await reply;assert.equal(result.plannedAt,79336);assert.equal(result.dispatchRevision,dispatchRevision);return result;}
        finally{awaited.delete(request);}
    }
    const timed=await ask(641,nearBedford,atlantic,1),peerBefore=await ask(642,bedford,grandCentral,1);
    assert.deepEqual(timed.route.legs.map(r=>[r.lineId,r.fromStationId,r.forecastBoarding]),[[1,6,80284],[3,18,80728]]);
    w.send('SET_INTERVAL',{id:3,interval:0,request:1,revision:20});
    const mixed=await ask(643,nearBedford,atlantic,2),peer=await ask(644,bedford,grandCentral,2),
        readyMixed=await ask(645,bedford,atlantic,2);
    assert.equal(mixed.timingSource,'mixed-estimate');
    assert.deepEqual(mixed.route.legs.map(r=>[r.lineId,r.fromStationId,r.toStationId,r.transferTime]),[[1,6,3,0],[3,18,21,180]]);
    assert.equal(mixed.walkAccess[0].state,'routed');assert.ok(Math.abs(mixed.walkToStationTime-358.54487390393047)<1e-7);
    assert.ok(Math.abs(mixed.route.legs[0].waitTime-229.45512609606953)<1e-7,'preserve the frequency-derived wait estimate');
    assert.equal(readyMixed.route.legs[0].scheduledBoarding,79564,'a modeled matching departure remains visible');
    const {request:a,dispatchRevision:b,...previous}=peerBefore,{request:c,dispatchRevision:d,...current}=peer;
    assert.equal(JSON.stringify(current),JSON.stringify(previous),'the unrelated finite L to 6 reply is byte-for-byte unchanged except correlation');
    assert.equal(peer.timingSource,'finite-timetable');
    w.send('START');for(let n=0;n<79;n++)w.tick();w.send('PAUSE');
    const resumed=w.received('TICK'),atMissed=resumed.find(t=>t.simTime===79924),beforeMissed=resumed.find(t=>t.simTime===79912);
    assert.equal(atMissed.services[1].dispatchReliability.canceled-beforeMissed.services[1].dispatchReliability.canceled,2);
    assert.deepEqual(Array.from(w.last('TICK').services[1].recent.filter(d=>d.stationId===6),d=>d.at),[79564,80284]);
    assert.equal(mixed.route.legs[0].scheduledBoarding,undefined,'the displayed 22:12:04 marker never had an L train');
    assert.equal(mixed.route.legs[0].forecastBoarding,undefined,'a nominal leg does not become a finite forecast');
});

test('a Bangkok walk can catch a real train that was beyond the last built platform at a timed handoff',async()=>{
    const real=blueCorridorLayout(),stops=real.stations.slice(0,2),origin=[100.5089045,13.7442014],destination=stops[0].geometry.coordinates;
    const walked=gunzipSync(readFileSync(new URL('../assets/bangkok-walk.json.gz',import.meta.url)));
    for(const clip of [false,true]){
        const response=Promise.withResolvers(),w=harness(627,undefined,async()=>new Response(walked),{message:m=>{
            if(m.type==='JOURNEY_PLAN_RESULT')response.resolve(structuredClone(m.payload));
        }});
        const line=structuredClone(real.lines[0]);line.properties.interval=0;
        if(clip){
            const end=line.geometry.coordinates.findIndex(p=>p.every((x,i)=>x===stops[1].geometry.coordinates[i]));
            line.geometry.coordinates=line.geometry.coordinates.slice(0,end+1);
        }
        w.send('RESTORE_PROGRESS',{simTime:25204,budget:5e9});w.send('UPDATE_NETWORK',{lines:[line],stations:stops,revision:701});
        w.send('START');w.tick();w.send('PAUSE');
        const before=w.inspectLines(),lastStop=before.lines[1].stationDistances.at(-1).distance;
        const tail=before.trains.filter(t=>t.distanceAlongLine>lastStop&&t.direction===1).map(t=>t.id);
        assert.equal(tail.length,clip?0:3);
        const expectedTrain=before.trains[clip?1:3].id;
        w.send('SET_INTERVAL',{id:1,interval:180,request:1,revision:701});
        w.send('PLAN_JOURNEY',{origin,destination,request:96,dispatchRevision:2});
        const p=await response.promise;
        assert.equal(p.timingSource,'finite-timetable');assert.equal(p.plannedAt,25216);assert.equal(p.dispatchRevision,2);
        assert.equal(p.walkAccess[0].state,'routed');assert.ok(Math.abs(p.walkToStationTime-232.55502324731714)<1e-7);
        const leg=p.route.legs[0];assert.deepEqual([leg.fromStationId,leg.toStationId,leg.forecastBoarding,leg.rideTime],[2,1,25564,60]);
        const witness={id:9101,originStationId:2,destinationStationId:1,route:p.route,currentLegIndex:0,
            spawnTime:p.plannedAt,readyAt:p.plannedAt+p.walkToStationTime+(p.route.homeWait??0),quotedFareCents:120};
        w.exchange.add(witness);before.queues[2].push(witness);
        w.send('START');for(let i=0;i<29;i++)w.tick();
        assert.equal(w.last('TICK').simTime,leg.forecastBoarding);
        const boarded=w.inspectLines().trains.find(t=>t.passengers.includes(witness));
        assert.ok(boarded);assert.equal(boarded.id,expectedTrain);
        if(!clip)assert.ok(tail.includes(boarded.id));
        for(let i=0;i<5;i++)w.tick();
        assert.equal(w.last('TICK').simTime,leg.forecastBoarding+leg.rideTime);assert.equal(w.last('TICK').totalRidership,1);
        assert.equal(w.last('TICK').fareReceipts,1.2);
    }
});
