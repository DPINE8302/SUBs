// Clean-room finance rules; amounts in integer cents. These independent Bangkok/NYC
// calibration rates are NOT claimed to be Subway Builder's heavy-metro price sheet.
export const CAREER_RULES=Object.freeze({fareCents:300,multiplier:365,openingDollars:3_000_000_000,openingTime:7*3600,
    trainCentsPerHour:12500,stationCentsPerDay:120000,trackCentsPerMeterDay:100,
    trainPeriod:900,maintenancePeriod:300});
const D=86400;
type Amounts=[string,number][];
export type CareerClock={at:number;fleet:Amounts;track:Amounts;stations:number};
type ServiceUnits=Readonly<{id:string;active:number;physicalMeters:number}>;
export function careerSaveKey(cityId:string){
    if(!/^[a-z0-9][a-z0-9-]{0,47}$/.test(cityId))throw new RangeError('Invalid city key');
    return 'metro-atlas.'+cityId+'.career.v1';
}
export const openCareerClock=(at:number):CareerClock=>({at:Number.isSafeInteger(at)&&at>=0?at:0,fleet:[],track:[],stations:0});
const valid=(x:unknown,upper=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=upper;
export function restoreCareerClock(data:unknown,at:number):CareerClock{
    const c=data as CareerClock;
    if(!valid(at)||!c||c.at!==at||!valid(c.stations))return openCareerClock(at);
    const list=(a:Amounts)=>Array.isArray(a)&&a.length<=2000&&new Set(a.map(o=>Array.isArray(o)?o[0]:null)).size===a.length&&
        a.every(o=>Array.isArray(o)&&o.length===2&&typeof o[0]==='string'&&/^\d{1,8}$/.test(o[0])&&valid(o[1]));
    return list(c.fleet)&&list(c.track)?{at,fleet:c.fleet.map(([k,v])=>[k,v]),track:c.track.map(([k,v])=>[k,v]),stations:c.stations}:openCareerClock(at);
}
export function postCareerCash(balanceDollars:number,deltaCents:number){
    if(!Number.isFinite(balanceDollars)||!Number.isSafeInteger(deltaCents))throw new RangeError('Invalid career transaction');
    const next=Math.round(balanceDollars*100)+deltaCents;
    if(!Number.isSafeInteger(next))throw new RangeError('Career cash outside cent precision');
    return next/100;
}
export function careerFareCents(quoted:number){
    if(!valid(quoted,1_000_000))throw new RangeError('Invalid quoted fare');
    return quoted*CAREER_RULES.multiplier;
}
function add(map:Map<string,number>,id:string,n:number){
    if(!n)return;
    const next=(map.get(id)??0)+n;if(!valid(next))throw new RangeError('Amount outside ledger range');
    map.set(id,next);
}
function flush(accrued:Map<string,number>,posted:Map<string,number>){
    for(const [id,n] of accrued) {
        add(posted,id,Math.floor(n/D));const rem=n%D;
        if(rem)accrued.set(id,rem);else accrued.delete(id);
    }
}
// Sole recurring charge calculator for the career ruleset. A settled clock is idempotent:
// replaying the same or older timestamp cannot charge again. Fractions survive each billing
// boundary and checkpoint. Hours of train operation receive 365×; infrastructure is billed
// on its daily schedule at 1×. PhysicalMeters must exclude shared-service duplicates.
export function settleCareer(clock:CareerClock,to:number,units:readonly ServiceUnits[],stationCount:number){
    if(!valid(to)||!valid(clock.at)||!valid(stationCount,100_000))throw new RangeError('Invalid finance frame');
    if(units.some(s=>!/^\d{1,8}$/.test(s.id)||!valid(s.active,10000)||!valid(s.physicalMeters,100000000))
        ||new Set(units.map(s=>s.id)).size!==units.length)throw new RangeError('Invalid service units');
    const trains=new Map<string,number>(),tracks=new Map<string,number>();
    const trainAcc=new Map(clock.fleet),trackAcc=new Map(clock.track);
    let stations=0,stationAcc=clock.stations,t=clock.at;
    if(to-t>86400)throw new RangeError('Advance one simulated day at a time');
    while(t<to){
        const next=Math.min(to,(Math.floor(t/CAREER_RULES.maintenancePeriod)+1)*CAREER_RULES.maintenancePeriod);
        const dt=next-t;
        for(const u of units){
            add(trainAcc,u.id,u.active*CAREER_RULES.trainCentsPerHour*24*CAREER_RULES.multiplier*dt);
            add(trackAcc,u.id,u.physicalMeters*CAREER_RULES.trackCentsPerMeterDay*dt);
        }
        stationAcc+=stationCount*CAREER_RULES.stationCentsPerDay*dt;
        if(!valid(stationAcc))throw new RangeError('Station charge outside range');
        if(next%CAREER_RULES.maintenancePeriod===0){stations+=Math.floor(stationAcc/D);stationAcc%=D;flush(trackAcc,tracks);}
        if(next%CAREER_RULES.trainPeriod===0)flush(trainAcc,trains);
        t=next;
    }
    return {clock:{at:t,fleet:[...trainAcc],track:[...trackAcc],stations:stationAcc} as CareerClock,
        trainCents:trains,trackCents:tracks,stationCents:stations,
        totalCents:stations+[...trains.values(),...tracks.values()].reduce((a,b)=>a+b,0)};
}
