// Original, repeatable Bangkok corridor scenario. Values are game balance,
// not a traffic model or measured Bangkok origin/destination data.
import type {Itinerary} from './transit-routing.ts';
import {departureInterval, MAX_FLEET} from './service-fleet.ts';
import type {Layout} from './scenario-storage.ts';

export const RUSH_BUDGET=72_000_000;
export const TRAIN_PURCHASE=18_000_000;
export const RUSH_START=7*3600;
export const RUSH_DEMAND_END=RUSH_START+25*60;
export const RUSH_END=RUSH_START+35*60;
export const RUSH_COHORT=500;
export const RUSH_RIDERS=210;
export const RUSH_SHARE=.60;
export const CORRIDOR=[
    {id:1,name:'Thon Buri',coords:[100.4831,13.7245]},
    {id:2,name:'River interchange',coords:[100.5034,13.7198]},
    {id:3,name:'Sathon',coords:[100.5288,13.7221]},
];
export type RushScore={rail:number;car:number;walk:number;arrived:number;done:boolean;passed:boolean};
export const emptyRush=():RushScore=>({rail:0,car:0,walk:0,arrived:0,done:false,passed:false});
// A queued final worker tick can arrive just after the player presses Pause.
export function rushResultArrived(started:boolean,previous:RushScore,current:RushScore){
    return started&&!previous.done&&current.done;
}
export function railShare(score:RushScore){
    return score.rail/Math.max(1,score.rail+score.car+score.walk);
}
export function rushPass(score:RushScore,budget:number) {
    return score.arrived>=RUSH_RIDERS && railShare(score)>=RUSH_SHARE && budget>=0;
}

export function tripFor(index:number){
    const [a,m,b]=CORRIDOR.map(x=>x.coords);
    const pair=index%20;
    const swap=index%11===0;
    const ends=pair===0?[a,[a[0]+.002,a[1]+.001]]:pair===1?[b,[b[0]-.001,b[1]+.002]]:pair===2?[m,b]:[a,b];
    const salt=(Math.imul(index+71,2654435761)>>>0)/4294967296;
    return {from:ends[swap?1:0],to:ends[swap?0:1],salt};
}
export function chooseMode(distance:number,access:number,route:Itinerary|null,salt:number){
    const walk=distance/1.4*1.39;
    // Parking, congestion and individual variation are explicit scenario rules.
    const car=distance/11+125+salt*235;
    const rail=route?.legs.length?route.rideTime+1.37*route.waitTime+1.39*(route.transferTime+access+40+salt*70):Infinity;
    return rail<Math.min(car,walk)?'rail':walk<car?'walk':'car';
}

// Keep capital setup cash separate from the live cash earned/spent during a run.
export function rushCapitalAfterBuild(opening:number,cost:number){
    return Number.isFinite(cost)&&cost>=0?opening-cost:opening;
}
export function rushOpeningProgress(budget:number){return {simTime:RUSH_START,budget};}

export function rushShareText(score:RushScore){
    const count=score.rail+score.car+score.walk;
    if(!count)return '—';
    // Display to tenths, without rounding early 59.95% up through the goal.
    const tenth=Math.floor(score.rail*1000/count)/10;
    return tenth.toFixed(1)+'%';
}
export function rushReport(score:RushScore,budget:number){
    const total=score.rail+score.car+score.walk;
    const checks={arrivals:score.arrived>=RUSH_RIDERS,railShare:railShare(score)>=RUSH_SHARE,budget:budget>=0};
    return {total,checks,chooseOther:score.car+score.walk,railUnfinished:score.rail-score.arrived,
        journeysShort:Math.max(0,RUSH_RIDERS-score.arrived),choicesShort:Math.max(0,Math.ceil(total*RUSH_SHARE)-score.rail),
        passed:checks.arrivals&&checks.railShare&&checks.budget};
}

// Only diagnose the uncommon case where service met both ridership targets
// but the actual run started with no operating reserve and ended in debt.
export function rushEmptyReserveGap(score:RushScore,plan:RushPlan|undefined,closing:number){
    if(!score.done||score.passed||plan?.opening!==0||!Number.isFinite(closing)||closing>=0)return null;
    const {checks}=rushReport(score,closing);
    return checks.arrivals&&checks.railShare?-closing:null;
}

// Read final worker counters for the tracked line, not a ready-train estimate.
export function rushObservedOperations(interval:number,missed:unknown,fares:unknown,spend:unknown){
    const money=(n:unknown)=>typeof n==='number'&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null;
    const fareCents=money(fares),costCents=money(spend);
    const scheduled=interval>0?2*(Math.floor(RUSH_END/interval)-Math.floor(RUSH_START/interval)):null;
    const validMissed=scheduled!==null&&typeof missed==='number'&&Number.isInteger(missed)&&missed>=0&&missed<=scheduled?missed:null;
    return {scheduled,missed:validMissed,served:scheduled!==null&&validMissed!==null?scheduled-validMissed:null,
        fareCents,costCents,netCents:fareCents!==null&&costCents!==null?fareCents-costCents:null};
}
export type RushOperations=ReturnType<typeof rushObservedOperations>;

// The starter keeps its established identity. After replacing the original,
// a single remaining line is unambiguous; multiple replacements are not.
export function rushChallengeLine<T extends {id?:number|string}>(lines:readonly T[]):T|undefined{
    return lines.find(line=>line.id===1)??(lines.length===1&&lines[0].id!==undefined?lines[0]:undefined);
}

// Era/version prefix keeps older scores comparable without overclaiming causality.
export function rushNetworkKey(layout:Layout){
    const tracked=rushChallengeLine(layout.lines);
    const network=[
        layout.stations.map(s=>[s.id,s.geometry.coordinates]),
        layout.lines.map(l=>[l.id,l.geometry.coordinates,l.properties.sharedWith,l.properties.speedZones,
            l.properties.trackCount,l.properties.elevation,l===tracked?null:[l.properties.fleet,l.properties.interval]])
    ];
    const key=JSON.stringify(network);
    let hi=5381,lo=2166136261;
    for(let i=0;i<key.length;i++){
        const char=key.charCodeAt(i);
        hi=Math.imul(33,hi)^char;
        lo=Math.imul(16777619,lo^char);
    }
    return 'v1-'+(hi>>>0).toString(16).padStart(8,'0')+(lo>>>0).toString(16).padStart(8,'0');
}
export type RushPlan={fleet:number;interval:number;opening:number;network?:string};
export type RushRun={arrived:number;rail:number;car:number;walk:number;plan?:RushPlan;operations?:RushOperations};
function validPlan(p:unknown):RushPlan|undefined{
    if(!p||typeof p!=='object')return;
    const {fleet,interval,opening,network}=p as RushPlan;
    if(!(Number.isInteger(fleet)&&fleet>=1&&fleet<=MAX_FLEET&&interval===departureInterval(interval)&&Number.isFinite(opening)))return;
    return {fleet,interval,opening,...(typeof network==='string'&&/^v1-[a-f0-9]{16}$/.test(network)?{network}:{})};
}
function validOperations(candidate:unknown,plan:RushPlan|undefined):RushOperations|undefined {
    if(!candidate||typeof candidate!=='object'||!plan)return;
    const {missed,fareCents,costCents}=candidate as RushOperations;
    if(typeof fareCents!=='number'||typeof costCents!=='number'||!Number.isSafeInteger(fareCents)||!Number.isSafeInteger(costCents)||fareCents<0||costCents<0)return;
    return rushObservedOperations(plan.interval,missed,fareCents/100,costCents/100);
}
export function finishedRun(value:unknown,plan?:RushPlan,operations?:RushOperations):RushRun|null {
    if(!value||typeof value!=='object')return null;
    const s=value as RushRun;
    if(![s.arrived,s.rail,s.car,s.walk].every(n=>Number.isInteger(n)&&n>=0&&n<=RUSH_COHORT)||
        s.rail+s.car+s.walk!==RUSH_COHORT||s.arrived>s.rail)return null;
    const checked=validPlan(plan??s.plan),ops=validOperations(operations??s.operations,checked);
    return {arrived:s.arrived,rail:s.rail,car:s.car,walk:s.walk,...(checked?{plan:checked}:{}),...(ops?{operations:ops}:{})};
}
// A TICK counts riders ready to board, not everyone who has yet to arrive.
export function rushFinalPlatformWaiting(score:RushScore,simTime:number,ridership:number,counts:unknown,stations:readonly {id?:number|string}[]){
    if(score.done!==true||simTime!==RUSH_END||ridership!==score.arrived||!finishedRun(score)||score.rail<=score.arrived||
        !stations.length||!counts||typeof counts!=='object'||Array.isArray(counts))return null;
    const queues=counts as Record<string,unknown>;
    if(Object.keys(queues).length!==stations.length)return null;
    const seen=new Set<string>();
    let waiting=0;
    for(const {id} of stations){
        const key=String(id),count=queues[key];
        if(id===undefined||seen.has(key)||!Object.hasOwn(queues,key)||typeof count!=='number'||!Number.isSafeInteger(count)||count<0)return null;
        seen.add(key);
        waiting+=count;
        if(waiting>score.rail-score.arrived)return null;
    }
    return waiting;
}
export function rushDifference(first:RushRun,current:RushRun){
    return {arrivals:current.arrived-first.arrived,railPoints:(current.rail-first.rail)*100/RUSH_COHORT,
        avoidedCarTrips:first.car-current.car};
}

export function rushComparison(first:RushRun,current:RushRun){
    const a=first.plan,b=current.plan;
    let kind:'unknown'|'network'|'mixed'|'fleet'|'slots'|'repeat'='unknown';
    if(a?.network&&b?.network){
        if(a.network!==b.network)kind='network';
        else{
            const fleet=b.fleet-a.fleet,slots=b.interval!==a.interval;
            const purchasesMatch=Math.abs((a.opening-b.opening)-Math.max(0,fleet)*TRAIN_PURCHASE)<.005;
            kind=!purchasesMatch||(fleet!==0&&slots)?'mixed':fleet!==0?'fleet':slots?'slots':'repeat';
        }
    }
    return {kind,first:first.operations,current:current.operations};
}
