import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findClockJourney,findFastestJourney,findClockRange} from '../transit-routing.ts';
import {SERVICE_SPEED,SERVICE_DWELL} from '../service-fleet.ts';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
function service(id,ids,{meters=1000,fleet=4,interval=0,terminalReady=[true,true]}={}){
    return {id,length:meters*(ids.length-1),targetFleet:fleet,interval,terminalReady,
        stationDistances:ids.map((id,i)=>({id,distance:i*meters,index:i*2}))};
}
function index(lines){
    const map=new Map();
    for(const l of lines)for(const s of l.stationDistances){
        if(!map.has(s.id))map.set(s.id,[]);map.get(s.id).push(l);
    }
    return id=>map.get(id)??[];
}
const clock={ready:0,lastTick:0,tick:12};
const both=[
    (a,b,idx,limit)=>findClockJourney(a,b,idx,clock,limit),
    (a,b,idx,limit)=>findFastestJourney(a,b,idx,limit),
];
test('at most four transfers, with a usable slower direct alternative at the cap',()=>{
    const links=Array.from({length:6},(_,i)=>service(i,[i,i+1],{meters:200}));
    for(const find of both){
        assert.equal(find(0,6,index(links)),null);
        assert.equal(find(0,5,index(links)).legs.length,5);
        assert.equal(find(0,5,index(links),3),null);
        const same=find(0,0,index([]),0);
        assert.deepEqual(same.legs,[]);
        const fallback=find(0,6,index([...links,service(9,[0,6],{meters:30000})]));
        assert.equal(fallback.legs[0].lineId,9);
        assert.throws(()=>find(0,6,index(links),5),RangeError);
    }
});
test('round labels keep the slower one-boarding feeder when the faster feeder used the transfer budget',()=>{
    const lines=[service(1,['A','B'],{meters:30000}),service(2,['A','X'],{meters:200}),service(3,['X','B'],{meters:200}),service(4,['B','Z'])];
    for(const find of both){
        assert.deepEqual(find('A','Z',index(lines),1).legs.map(l=>l.lineId),[1,4]);
        assert.deepEqual(find('A','Z',index(lines),2).legs.map(l=>l.lineId),[2,3,4]);
    }
});
test('unready/underfleeted terminal never promises an illegal-slot departure in either direction',()=>{
    const lines=index([service('local',['A','M','B'],{meters:300,interval:120,terminalReady:[false,false]})]);
    for(const [a,b] of [['A','B'],['B','A']]){
        const leg=findClockJourney(a,b,lines,{ready:121,lastTick:120,tick:12}).legs[0];
        assert.equal(leg.scheduledBoarding,undefined);
        assert.equal(121+leg.waitTime,240);
    }
    const tooFew=index([service(2,['A','B'],{meters:4000,interval:120,fleet:1})]);
    const leg=findClockJourney('B','A',tooFew,clock).legs[0];
    assert.equal(leg.scheduledBoarding,undefined);
    assert.equal(leg.waitTime,240);
    const between=findClockJourney('M','A',lines,{ready:121,lastTick:120,tick:12}).legs[0];
    assert.equal(between.scheduledBoarding,undefined); // do not invent observed intermediate calls.
    assert.equal(between.waitTime,60);
    assert.equal(between.fromIndex,2);
    assert.equal(between.toIndex,0);
});
test('sampled range removes departures dominated on departure, arrival and number of rides',()=>{
    const lookup=index([service('L',['A','B'],{interval:120,meters:400})]);
    const result=findClockRange('A','B',lookup,clock,[0,12,60,120,121,132,200,240]);
    assert.deepEqual(result.map(x=>x.departAt),[240,120]);
    for(const option of result)assert.equal(option.arriveAt,option.departAt+400/SERVICE_SPEED);
    assert.throws(()=>findClockRange('A','B',lookup,clock,[1801]),RangeError);
    assert.throws(()=>findClockRange('A','B',lookup,clock,Array.from({length:25},(_,i)=>i)),RangeError);
    assert.deepEqual(findClockRange('A','nowhere',lookup,clock,[30,60]),[]);
});
test('a range preserves slower, fewer-transfer options on the same departure',()=>{
    const lookup=index([service('direct',['A','D'],{meters:16000}),
        service('L1',['A','X'],{meters:100}),service('L2',['X','D'],{meters:100})]);
    const results=findClockRange('A','D',lookup,clock,[]);
    assert.deepEqual(results.map(x=>x.route.legs.length),[1,2]);
    assert.ok(results[1].arriveAt<results[0].arriveAt);
});

// Exhaustive finite-round oracle. Enumerates every stop-to-stop ride, not
// production line scans, and discovers dispatch slots by stepping the sim clock.
function oracle(origin,dest,idx,clock,limit){
    const earliest=(ready,interval)=>{
        for(let t=clock.lastTick+clock.tick;;t+=clock.tick){
            if(t+1e-7>=ready&&Math.floor(t/interval)>Math.floor((t-clock.tick)/interval))return t;
        }
    };
    let prev=new Map([[origin,0]]),target=origin===dest?0:Infinity;
    for(let round=0;round<=limit;round++){
        const next=new Map();
        for(const [id,cost] of prev)for(const line of idx(id)){
            const {stationDistances:stops,length,targetFleet:trains,interval}=line;
            const i=stops.findIndex(s=>s.id===id),headway=(2*length/SERVICE_SPEED+2*(stops.length-1)*SERVICE_DWELL)/trains;
            const transfer=round?45:0;
            let wait=Math.max(interval,headway)/2;
            if(clock&&interval&&(i===0||i===stops.length-1)){
                const ready=clock.ready+cost+transfer;
                const canPromise=headway<=interval&&line.terminalReady[i===0?0:1];
                wait=earliest(ready+(canPromise?0:wait),interval)-ready;
            }
            for(let j=0;j<stops.length;j++){
                if(i===j)continue;
                const other=stops[j],ride=Math.abs(stops[i].distance-other.distance)/SERVICE_SPEED+(Math.abs(i-j)-1)*SERVICE_DWELL;
                const c=cost+ride+(clock?wait+transfer:1.37*wait+1.39*transfer);
                if(c<(next.get(other.id)??Infinity))next.set(other.id,c);
            }
        }
        prev=next;target=Math.min(target,next.get(dest)??Infinity);
    }
    return target;
}
test('generated cyclic networks with express, timed, unready and frequency service match exhaustive search',()=>{
    let seed=193;const rand=n=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n;
    for(let network=0;network<17;network++){
        const lines=Array.from({length:7},(_,id)=>{
            const n=2+rand(4),ids=[];while(ids.length<n){const v=rand(7);if(!ids.includes(v))ids.push(v);}
            return service(id,ids,{interval:[0,120,180][rand(3)],meters:130+rand(4000),fleet:1+rand(7),terminalReady:[rand(3)>0,rand(3)>0]});
        });
        const lookup=index(lines);
        for(let j=0;j<15;j++){
            const a=rand(7),b=rand(7),limit=rand(5),t={ready:16+rand(900),lastTick:4,tick:12};
            for(const c of [null,t]){
                const trip=c?findClockJourney(a,b,lookup,c,limit):findFastestJourney(a,b,lookup,limit);
                const expected=oracle(a,b,lookup,c,limit);
                if(expected===Infinity)assert.equal(trip,null);
                else {
                    assert.ok(trip);assert.ok(trip.legs.length<=limit+1);
                    close(c?trip.totalTime:trip.rideTime+1.37*trip.waitTime+1.39*trip.transferTime,expected);
                    for(let k=1;k<trip.legs.length;k++)assert.equal(trip.legs[k-1].toStationId,trip.legs[k].fromStationId);
                }
            }
        }
    }
});
test('a long shared corridor is scanned per line/round, not once per stop pair',()=>{
    const count=1000,stops=Array.from({length:count},(_,i)=>i);
    let accesses=0;
    const lines=Array.from({length:4},(_,i)=>{
        const l=service(i,stops,{meters:i+10});
        const data=l.stationDistances;
        return {...l,get stationDistances(){accesses++;return data;}};
    });
    const lookup=index(lines);accesses=0;
    assert.equal(findClockJourney(0,'unserved',lookup,clock),null);
    assert.ok(accesses<=12,`Expected O(lines × rounds) scans; observed ${accesses} reads`);
});
