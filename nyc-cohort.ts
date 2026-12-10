// Inspect one published LODES home/work aggregate, not individual commuters.
// A home/work GEOID remains stable when the L+6 data pack replaces the L pack.
import type { NycJobPack } from './nyc-demand.ts';
import { sandboxMode, type ModeCounts } from './sandbox-demand.ts';
import type { Itinerary } from './transit-routing.ts';

type Coords = [number,number];
export type NycTract = {id:string; index:number; coords:Coords; label:string};
export type CountedTract = NycTract & {jobs:number};
export type NycCohort = {
    year:number; jobs:number; home:CountedTract; work:CountedTract;
    origin:CountedTract; destination:CountedTract; toll:number; reverse:boolean;
};
const boroughs:Record<string,string>={'005':'Bronx','047':'Brooklyn','061':'Manhattan','081':'Queens','085':'Staten Island'};
const byJobs=(a:CountedTract,b:CountedTract)=>b.jobs-a.jobs||(a.id<b.id?-1:a.id>b.id?1:0);
export function nycTractLabel(id:string) {
    const digits=id.slice(5);
    const borough=boroughs[id.slice(2,5)];
    if(!/^36\d{9}$/.test(id)||!borough)throw Error('Unknown NYC Census tract');
    return borough+' · Tract '+Number(digits.slice(0,4))+(digits.endsWith('00')?'':'.'+digits.slice(4));
}
export function nycHour(hour:number){
    if(!Number.isFinite(hour))throw Error('Invalid NYC model hour');
    return (Math.floor(hour)%24+24)%24;
}
// Shared with the sampled worker. This is a game assumption for first entry,
// not a traced toll crossing, a live fare or a charge for every driver.
export function nycEntryToll(fromId:string,toId:string,toLatitude:number,hour:number){
    const h=nycHour(hour);
    return !fromId.startsWith('36061')&&toId.startsWith('36061')&&toLatitude<40.765
        ? (h>=5&&h<21?9:2.25):0;
}
function distance(a:readonly number[], b:readonly number[]){
    const rad=Math.PI/180;
    const s=Math.sin((b[1]-a[1])*rad/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin((b[0]-a[0])*rad/2)**2;
    return 12742000*Math.asin(Math.sqrt(Math.min(1,s)));
}

export function createNycCohortIndex(pack:NycJobPack){
    const points:NycTract[]=pack.tracts.map(([id,x,y],index)=>{
        if(!Number.isFinite(x)||!Number.isFinite(y)||x> -73||x< -75||y<40||y>41)throw Error('Invalid NYC Census reference point');
        return {id,index,coords:[x,y],label:nycTractLabel(id)};
    });
    const byId=new Map(points.map(t=>[t.id,t]));
    if(byId.size!==points.length)throw Error('Duplicate NYC Census tract');
    const totals=new Float64Array(points.length);
    // Sparse pairs, keyed by exact home and work. Don't turn a home total into
    // the selected pair's population, nor infer a missing/different reverse pair.
    const byHome=points.map(()=>new Map<number,number>());
    let sum=0;
    for(const [h,w,n] of pack.jobs){
        if(!Number.isInteger(h)||!Number.isInteger(w)||!points[h]||!points[w]||!Number.isSafeInteger(n)||n<1)
            throw Error('Invalid NYC Census pair');
        const m=byHome[h];
        if(m.has(w))throw Error('Duplicate NYC Census pair');
        m.set(w,n);totals[h]+=n;sum+=n;
    }
    if(!Number.isSafeInteger(sum)||sum<1||sum!==pack.meta.primaryJobs||pack.meta.year!==2024)throw Error('NYC Census scope mismatch');
    const homes=points.map(p=>({...p,jobs:totals[p.index]})).filter(h=>h.jobs>0).sort(byJobs);
    const homeMap=new Map(homes.map(h=>[h.id,h]));
    const destinations=new Map<string,readonly CountedTract[]>();
    const works=(homeId:string):readonly CountedTract[]=>{
        const home=homeMap.get(homeId);
        if(!home)return [];
        let list=destinations.get(homeId);
        if(!list){
            list=[...byHome[home.index]].map(([index,jobs])=>({...points[index],jobs})).sort(byJobs);
            destinations.set(homeId,list);
        }
        return list;
    };
    return {
        homes:():readonly CountedTract[]=>homes,
        works,
        nearestHome(coords:readonly number[],maxMeters=1500):CountedTract|null {
            if(coords.length!==2||!coords.every(Number.isFinite)||!Number.isFinite(maxMeters)||maxMeters<0)return null;
            let nearest:CountedTract|null=null, best=maxMeters;
            for(const p of homes){
                const d=distance(coords,p.coords);
                if(d<=best&&(!nearest||d<best||p.id<nearest.id)){nearest=p;best=d;}
            }
            // A nearest truthfully labelled reference point, NOT point-in-polygon.
            return nearest;
        },
        // Strongest distinct published flow for this home, falling back to an
        // intra-tract-only case, which is labelled as unmodelable instead of walking.
        suggestedWork(homeId:string):CountedTract|null {
            const rows=works(homeId);return rows.find(t=>t.id!==homeId)??rows[0]??null;
        },
        select(homeId:string,workId:string,hour:number):NycCohort|null{
            const home=homeMap.get(homeId),wp=byId.get(workId);
            if(!home||!wp)return null;
            const jobs=byHome[home.index].get(wp.index);
            if(!jobs)return null;
            const work={...wp,jobs};
            const h=nycHour(hour),reverse=h>=12;
            const origin=reverse?work:home,destination=reverse?home:work;
            return {year:pack.meta.year,jobs,home,work,origin,destination,reverse,
                toll:nycEntryToll(origin.id,destination.id,destination.coords[1],h)};
        }
    };
}

export type NycGroundOption={driveMeters?:number;driveSeconds?:number;walkMeters?:number};
export type NycCohortRun={distanceMeters:number;accessSeconds:number;route:Itinerary|null;fareCents:number;hour:number;ground?:NycGroundOption};
export type NycCohortModes={state:'modeled'|'local-distance-unknown';denominator:number;counts:ModeCounts;percentages:ModeCounts|null};
const modeOrder=['rail','car','walk'] as const;
function shares(counts:ModeCounts,n:number):ModeCounts{
    const units={rail:0,car:0,walk:0};
    for(const mode of modeOrder)units[mode]=Math.floor(counts[mode]*1000/n);
    let remaining=1000-units.rail-units.car-units.walk;
    const byRemainder=[...modeOrder].sort((a,b)=>(counts[b]*1000%n)-(counts[a]*1000%n));
    for(const mode of byRemainder)if(remaining-->0)units[mode]++;
    return {rail:units.rail/10,car:units.car/10,walk:units.walk/10};
}
export const NYC_CAR_ALLOWANCE_SECONDS=660;
export function nycModeAssumptions(ground:NycGroundOption|undefined,toll:number){
    return {...ground,extraCarSeconds:NYC_CAR_ALLOWANCE_SECONDS,extraCarDollars:toll};
}
export function modelNycCohort(cohort:NycCohort,run:NycCohortRun):NycCohortModes{
    const n=cohort.jobs,h=nycHour(run.hour),counts={rail:0,car:0,walk:0};
    if(!Number.isSafeInteger(n)||n<1||!Number.isFinite(run.distanceMeters)||run.distanceMeters<0||
       (h>=12)!==cohort.reverse||Number.isNaN(run.accessSeconds)||run.accessSeconds<0||!Number.isFinite(run.fareCents)||run.fareCents<0)
        throw Error('Invalid NYC cohort model inputs');
    // At one tract interior point the actual door-to-door walk is NOT zero.
    // The live worker deliberately skips these endpoints below 50 m as well.
    if(cohort.home.id===cohort.work.id||run.distanceMeters<50)
        return {state:'local-distance-unknown',denominator:0,counts,percentages:null};
    // Stratified equal-probability draws over exactly the same taste variable
    // as live spawn, reproducible for comparisons across fares/service changes.
    // No GPS traces, demographics or individual Census records are inferred.
    const assumptions=nycModeAssumptions(run.ground,cohort.toll);
    for(let i=0;i<n;i++)counts[sandboxMode(run.distanceMeters,run.accessSeconds,run.route,(i+.5)/n,h,run.fareCents,assumptions)]++;
    return {state:'modeled',denominator:n,counts,percentages:shares(counts,n)};
}

// Counts actual mode decisions made in this simulation, not Census mode shares
// and not boardings/fare payments. Separate AM/PM so reverse trips don't leak.
// Uses one small counter record only for each directional pair actually seen.
export type NycSampledModes={denominator:number;counts:ModeCounts;percentages:ModeCounts|null};
export function createNycModeLedger(pack:NycJobPack){
    const ids=new Map(pack.tracts.map(([id],i)=>[id,i])),size=pack.tracts.length;
    const positivePairs=new Set(pack.jobs.map(([a,b])=>a*size+b));
    const periods=[new Map<number,ModeCounts>(),new Map<number,ModeCounts>()];
    return {
        recordMode(origin:number,destination:number,hour:number,mode:keyof ModeCounts){
            const reverse=nycHour(hour)>=12;
            if(!Number.isInteger(origin)||origin<0||origin>=size||!Number.isInteger(destination)||destination<0||destination>=size||
               !modeOrder.includes(mode))return false;
            const key=reverse?destination*size+origin:origin*size+destination;
            if(!positivePairs.has(key))return false;
            const period=periods[Number(reverse)],counts=period.get(key)??{rail:0,car:0,walk:0};
            counts[mode]++;period.set(key,counts);return true;
        },
        sampledModes(homeId:string,workId:string,hour:number):NycSampledModes{
            const a=ids.get(homeId),b=ids.get(workId);
            const counts={rail:0,car:0,walk:0,...(a!==undefined&&b!==undefined?periods[Number(nycHour(hour)>=12)].get(a*size+b):undefined)};
            const n=counts.rail+counts.car+counts.walk;
            return {denominator:n,counts,percentages:n?shares(counts,n):null};
        }
    };
}
