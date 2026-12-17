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
