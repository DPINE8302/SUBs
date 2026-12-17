import {createNycCohortIndex,createNycModeLedger,nycEntryToll,nycHour} from './nyc-cohort.ts';
export {modelNycCohort,nycModeAssumptions} from './nyc-cohort.ts';
export type NycJobPack={meta:{primaryJobs:number;year:number};tracts:readonly (readonly [string,number,number])[];jobs:readonly (readonly [number,number,number])[]};
type Coord=[number,number];
export const NYC_MODELED_SAMPLE_SCALE=.22; // Simulated sample share, not measured ridership.
const AM=[0,0,0,0,0,.02,.10,.24,.32,.20,.08,.04];
const PM=[0,0,0,.04,.12,.23,.27,.20,.09,.04,.01,0];
export function nycTripIntake(hour:number,tickSeconds:number,total:number){
    const h=nycHour(hour);
    const ratio=h<12?AM[h]:PM[h-12];
    return Math.min(84,total*NYC_MODELED_SAMPLE_SCALE*ratio*tickSeconds/3600);
}
// Expected game trip starts for the selected exact job count (not clocked
// commutes from LODES). Apply the worker-wide intake cap *before* weighting.
export function nycCohortHourlyStarts(jobs:number,total:number,tickSeconds=12):number[]{
    if(!Number.isSafeInteger(jobs)||jobs<0||!Number.isSafeInteger(total)||total<1||jobs>total||
       !Number.isFinite(tickSeconds)||tickSeconds<=0)throw Error('Invalid NYC hourly scope');
    return Array.from({length:24},(_,h)=>nycTripIntake(h,tickSeconds,total)*(3600/tickSeconds)*(jobs/total));
}
export function buildNycDemand(pack:NycJobPack){
    const tractList=pack.tracts.map(([id,x,y])=>{
        if(!/^360(05|47|61|81|85)\d{6}$/.test(id)||!Number.isFinite(x)||!Number.isFinite(y)||x> -73||x< -75||y<40||y>41)
            throw new Error('Invalid NYC tract coordinates');
        return [x,y] as Coord;
    });
    const running:number[]=[],home=new Float64Array(tractList.length),endpoints=tractList.length<=500?new Uint8Array(tractList.length):undefined;
    let total=0;
    for(const [from,to,count] of pack.jobs){
        if(!tractList[from]||!tractList[to]||!(Number.isSafeInteger(count)&&count>0))
            throw new Error('Invalid NYC job count');
        total+=count;home[from]+=count;running.push(total);
        if(endpoints)endpoints[from]=endpoints[to]=1;
    }
    if(total!==pack.meta.primaryJobs||total<1||pack.meta.year!==2024)throw new Error('NYC job sample total mismatch');
    const homes=tractList.map(([x,y],i)=>[x,y,home[i]] as [number,number,number]).filter(p=>p[2]>0);
    // Lazy: the live simulator does not allocate the pair inspector until opened.
    let cohortIndex:ReturnType<typeof createNycCohortIndex>|undefined;
    const ledger=createNycModeLedger(pack);
    const sampleEndpoints=endpoints?tractList.filter((_,i)=>endpoints[i]===1):undefined;
    return {total,homes,sampleEndpoints,...ledger,get cohorts(){return cohortIndex??=createNycCohortIndex(pack);},draw(fraction:number,hour:number):[Coord,Coord,number,number,number]{
        const target=Math.max(0,Math.min(.99999999999,fraction))*total;
        let lo=0,hi=running.length-1;
        while(lo<hi){const m=(lo+hi)>>1;if(running[m]<=target)lo=m+1;else hi=m;}
        const [a,b]=pack.jobs[lo];
        const h=nycHour(hour),reverse=h>=12;
        const from=reverse?b:a,to=reverse?a:b;
        const toll=nycEntryToll(pack.tracts[from][0],pack.tracts[to][0],tractList[to][1],h);
        return [tractList[from],tractList[to],toll,from,to];
    }};
}

import {modelNycCohort,type NycCohort,type NycGroundOption} from './nyc-cohort.ts';
import type {Itinerary} from './transit-routing.ts';
type RiderTrip={route:Itinerary;walkIn:number;walkOut:number};
type PairRequest={homeId?:string;workId?:string;coords?:readonly number[];hour:number;fareCents:number};
// Thin worker adapter: the callbacks must use its current served stations,
// clock and access/egress paths, not a second rail network. No per-frame work.
export function inspectNycCohort<Trip extends RiderTrip>(
    demand:ReturnType<typeof buildNycDemand>,q:PairRequest,
    tools:{distance:(a:number[],b:number[])=>number; rail:(pair:NycCohort)=>Trip|null; ground?:(from:number,to:number)=>NycGroundOption|undefined}
){
    const idx=demand.cohorts;
    const home=q.homeId?idx.homes().find(t=>t.id===q.homeId):q.coords?idx.nearestHome(q.coords):null;
    if(!home)return {state:'outside' as const};
    const workId=q.workId??idx.suggestedWork(home.id)?.id;
    const pair=workId&&idx.select(home.id,workId,q.hour);
    if(!pair)return {state:'missing-pair' as const,home};
    const meters=tools.distance(pair.origin.coords,pair.destination.coords);
    // Same exclusion as spawnNycPassengers, so an inter-platform travel request
    // is never issued for an unknown intra-tract commute.
    const trip=pair.home.id===pair.work.id||meters<50?null:tools.rail(pair);
    const ground=tools.ground?.(pair.origin.index,pair.destination.index);
    const model=modelNycCohort(pair,{distanceMeters:meters,accessSeconds:trip?trip.walkIn+trip.walkOut:Infinity,route:trip?.route??null,fareCents:q.fareCents,hour:q.hour,ground});
    return {state:'ready' as const,pair,works:idx.works(home.id),model,
        sampled:demand.sampledModes(home.id,pair.work.id,q.hour),hourly:nycCohortHourlyStarts(pair.jobs,demand.total),trip,ground};
}
