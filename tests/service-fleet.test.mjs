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
function harness(seed=627) {
    let rng=seed;const math=Object.create(Math);math.random=()=>((rng=(Math.imul(1664525,rng)+1013904223)>>>0)/4294967296);
    const messages=[];
    let tick, cadence, count=0;
    const self={postMessage:msg=>messages.push(msg),setInterval:(fn,ms)=>(tick=fn,cadence=ms,++count),clearInterval:()=>{tick=null;cadence=undefined}};
    vm.runInNewContext(workerSrc.replace('function updateNetwork(', 'self.testLines=()=>({lines:simLines,stations:simStations,trains,queues:stationQueues,passengers:allPassengers}); function updateNetwork('),{self,URL,Math:math,exports:{},require:(name)=>name.includes("arl-cohort")?arl:name.includes("arl-2018-02-01")?{default:arlSource}:name.includes("terminal-signals")?signals:name.includes("real-places")?places:name.includes("station-catchments")?catchments:name.includes("line-accounts")?accounts:name.includes("fare-policy")?farePolicy:name.includes("walk-routing")?walk:name.includes("bangkok-population")?bma:name.includes("simulation-clock")?simClock:name.includes("city-funding")?funding:name.includes("transit-routing")?routing:name.includes("shared-service")?shared:name.includes("rush-hour")?rushService:name.includes("sandbox-demand")?sandbox:service});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const last=(type)=>messages.findLast(m=>m.type===type)?.payload;
    send('UPDATE_NETWORK',{lines,stations,revision:1});
    return {send,last,tick:()=>tick(),cadence:()=>cadence,starts:()=>count, inspectLines:()=>self.testLines()};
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
    assert.ok(x.last('TICK').budget-y.last('TICK').budget>=2*service.TRAIN_CREW_PER_HOUR*12/3600);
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
  assert.equal(start[1].recent[0].at,120);
  assert.ok(movements.some(m=>m.held===2),'a reserved train cannot depart while leader remains inside protected distance');
});

test('shared automatic local and express start from terminal sidings instead of stacking two moving trains at the same point',()=>{
  const w=harness(),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],coords=[a,mid,b];
  const stops=coords.map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},properties:{id:i+1,name:'S'+(i+1)}}));
  const rail=[1,2].map(id=>({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},properties:{id,interval:0,fleet:2,...(id===2?{sharedWith:1}:{})}}));
  w.send('UPDATE_NETWORK',{lines:rail,stations:stops,revision:3});w.send('START');w.tick();
  let t=w.last('TICK');assert.equal(t.services[1].recent.length,2);assert.equal(t.services[2].signalHeld,2);
  for(let i=0;i<6;i++)w.tick();
  t=w.last('TICK');
  assert.equal(t.services[2].recent.length,2);
  assert.ok(t.services[2].recent.every(d=>d.at>12));
  assert.equal(t.services[2].missed,0);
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
