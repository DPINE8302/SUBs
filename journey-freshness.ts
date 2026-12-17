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
