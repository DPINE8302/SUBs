import type {Itinerary} from './transit-routing.ts';

export type TimingSource='finite-timetable'|'nominal-estimate'|'mixed-estimate';
type Stamp={request:number;dispatchRevision:number};
type PlanReply={request:number;dispatchRevision?:number;stale?:boolean};

/** Older workers omit the stamp. A client-side edit also advances request,
 * so even legacy replies cannot masquerade as results from the newer service. */
export function planReply(reply:PlanReply,expected:Stamp){
    if(reply.request!==expected.request||reply.dispatchRevision!==undefined&&reply.dispatchRevision!==expected.dispatchRevision)return 'ignore';
    return reply.stale?'refresh':'apply';
}

export function timingExplanation(source:TimingSource|undefined){
    switch(source){
        case 'finite-timetable':return 'Every rail leg uses a simulated boarding forecast. Times can still change.';
        case 'mixed-estimate':return 'Some legs use timetable estimates; others use service-frequency estimates.';
        case 'nominal-estimate':return 'Service-frequency estimate, not a scheduled boarding time.';
        default:return null;
    }
}

/** A clock caveat, not a claim that trains or passengers actually left. */
export function elapsedEstimate(now:number,plannedAt:number|undefined,firstBoarding:number|undefined){
    if(!Number.isFinite(now))return '';
    if(typeof firstBoarding==='number'&&Number.isFinite(firstBoarding)&&firstBoarding>=0&&now>firstBoarding)
        return 'The estimated boarding time has passed. Refresh times to plan from the current game clock.';
    if(typeof plannedAt==='number'&&Number.isFinite(plannedAt)&&now-plannedAt>=600)
        return 'These times were checked at least ten game minutes ago. Refresh times for a current estimate.';
    return '';
}

// Compare the same rounded duration the player sees, not an estimated train's departure.
type CutoffEstimate=Partial<Stamp>&{
    plannedAt?:number;timingSource?:TimingSource;stale?:boolean;reason?:string;
    walkToStationTime?:number;walkFromStationTime?:number;
    route?:Pick<Itinerary,'rideTime'|'waitTime'|'transferTime'|'homeWait'>&{legs:readonly {forecastBoarding?:number}[]};
};
export function journeyEstimateOverCutoff(reply:CutoffEstimate,expected:Stamp,now:number,cutoff:number){
    if(!Number.isFinite(now)||now<0||!Number.isFinite(cutoff)||now>=cutoff||reply.plannedAt!==now||
        !Number.isSafeInteger(reply.request)||!Number.isSafeInteger(reply.dispatchRevision)||
        reply.request!==expected.request||reply.dispatchRevision!==expected.dispatchRevision||reply.stale||reply.reason||
        !timingExplanation(reply.timingSource))return false;
    const route=reply.route;
    if(!Array.isArray(route?.legs)||!route.legs.length||route.legs.some(leg=>!leg||typeof leg!=='object'))return false;
    if(reply.timingSource==='finite-timetable'&&route.legs.some(leg=>
        typeof leg.forecastBoarding!=='number'||!Number.isFinite(leg.forecastBoarding)||leg.forecastBoarding<now))return false;
    const parts=[route.rideTime,route.waitTime,route.homeWait===undefined?0:route.homeWait,
        reply.walkToStationTime,reply.walkFromStationTime,route.transferTime];
    if(!parts.every((part):part is number=>typeof part==='number'&&Number.isFinite(part)&&part>=0))return false;
    const [ride,wait,homeWait,walkIn,walkOut,transfer]=parts;
    const duration=ride+wait+homeWait+(walkIn+walkOut+transfer);
    return Number.isFinite(duration)&&now+Math.round(duration)>cutoff;
}
