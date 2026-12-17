export type DispatchReliability={onTime:number;late:number;canceled:number;pending:number;lateSeconds:number};

/** Terminal release, not train arrival or total passenger delay. */
export function terminalSummary(interval:number,missed:number|undefined,reliability:DispatchReliability|undefined,number:(n:number)=>string=String){
    if(!interval)return 'Auto release at terminals; no reserved slots.';
    const scope='Terminal departures under this timetable: ';
    if(!reliability)return scope+number(missed??0)+' slots not dispatched on time.';
    const {onTime,late,canceled,pending}=reliability;
    return scope+number(onTime)+' on time · '+number(late)+' released late · '+number(canceled)+' canceled · '+number(pending)+' still held.';
}

export function departureTiming(passed:number|undefined){
    if(passed===undefined)return '';
    return passed>0?'Released '+(passed<60?`${passed}s`:`${Math.floor(passed/60)}m ${passed%60}s`)+' late':'On-time release';
}
