// Original, repeatable Bangkok corridor scenario. Values are game balance,
// not a traffic model or measured Bangkok origin/destination data.
import type {Itinerary} from './transit-routing.ts';

export const RUSH_BUDGET=72_000_000;
export const TRAIN_PURCHASE=18_000_000;
export const RUSH_START=7*3600;
export const RUSH_DEMAND_END=RUSH_START+25*60;
export const RUSH_END=RUSH_START+35*60;
export const RUSH_RIDERS=210;
export const RUSH_SHARE=.60;
export const CORRIDOR=[
    {id:1,name:'Thon Buri',coords:[100.4831,13.7245]},
    {id:2,name:'River interchange',coords:[100.5034,13.7198]},
    {id:3,name:'Sathon',coords:[100.5288,13.7221]},
];
export type RushScore={rail:number;car:number;walk:number;arrived:number;done:boolean;passed:boolean};
export const emptyRush=():RushScore=>({rail:0,car:0,walk:0,arrived:0,done:false,passed:false});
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

export type RushRun={arrived:number; rail:number;car:number;walk:number};
export function finishedRun(value:unknown):RushRun|null {
    if(!value||typeof value!=='object')return null;
    const s=value as RushRun;
    if(![s.arrived,s.rail,s.car,s.walk].every(n=>Number.isInteger(n)&&n>=0&&n<=500)||
        s.rail+s.car+s.walk!==500||s.arrived>s.rail)return null;
    return {arrived:s.arrived,rail:s.rail,car:s.car,walk:s.walk};
}
export function rushDifference(first:RushRun,current:RushRun){
    return {arrivals:current.arrived-first.arrived,railPoints:(current.rail-first.rail)/5,
        avoidedCarTrips:first.car-current.car};
}
