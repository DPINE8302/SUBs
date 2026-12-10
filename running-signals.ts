// Game-only moving authority for same-direction running on explicitly shared
// geometry. Platform/yard staging is supplied by the caller. Not a real-world
// signal specification, nor a junction, single-track or passing-loop model.
export const RUNNING_BUFFER_M=25;
export type RunningTrain={id:number;track:number|string;direction:1|-1;distance:number};
export type Authority={leader:number;available:number};

// Reserve the previous tick's physical rear, conservatively treating the leader as
// stopped until the next snapshot. All trains read one immutable snapshot, so the
// move/forEach order cannot permit a pass. Two direction buckets, no proximity
// joining of unrelated lines and no false blocking by terminal-siding trains.
export function runningAuthorities(trains:readonly RunningTrain[],lengthMeters:number,bufferMeters=RUNNING_BUFFER_M){
    if(!Number.isFinite(lengthMeters)||lengthMeters<=0||!Number.isFinite(bufferMeters)||bufferMeters<0)throw Error('Invalid running clearance');
    const groups=new Map<string,RunningTrain[]>(),result=new Map<number,Authority>();
    for(const t of trains){
        const key=JSON.stringify([t.track,t.direction]);
        const lane=groups.get(key);
        if(lane)lane.push(t);else groups.set(key,[t]);
    }
    for(const lane of groups.values()){
        lane.sort((a,b)=>(b.distance-a.distance)*a.direction||a.id-b.id);
        for(let i=1;i<lane.length;i++){
            const lead=lane[i-1],t=lane[i];
            result.set(t.id,{leader:lead.id,available:Math.max(0,(lead.distance-t.distance)*t.direction-lengthMeters-bufferMeters)});
        }
    }
    return result;
}

// Cap velocity so step*v + v²/(2a) fits before the rear-clearance limit.
// The rearranged root avoids subtracting near-equal numbers when distance is
// tiny. The tick's nose cannot enter the reserved space even under hard braking.
export function protectedSpeed(requested:number,available:number,seconds:number,braking:number){
    if(!(seconds>0&&braking>0&&Number.isFinite(requested)&&Number.isFinite(available)))throw Error('Invalid movement request');
    if(available<=.01)return 0;
    const at=braking*seconds;
    const v=2*braking*available/(Math.sqrt(at*at+2*braking*available)+at);
    return Math.max(0,Math.min(requested,v));
}
