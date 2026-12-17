type LineId=number|string;
export type ServiceScheduleAck={id:LineId;request:number;interval:number};

/** Guard displayed statistics, not the simulation or timetable itself. */
export function createServiceScheduleFeedback(){
    let layout=-1,observed=false,nextRequest=0;
    const pending=new Map<LineId,ServiceScheduleAck>();
    function sync(revision:number){
        if(layout===revision)return;
        layout=revision;observed=false;pending.clear();
    }
    return {
        begin(revision:number,id:LineId,interval:number){
            sync(revision);
            const edit={id,request:++nextRequest,interval};
            pending.set(id,edit);
            return {...edit,revision};
        },
        observe(revision:number|undefined,current:number,ack?:ServiceScheduleAck){
            if(revision!==current)return false;
            sync(current);observed=true;
            if(ack){
                const awaiting=pending.get(ack.id);
                if(awaiting&&awaiting.request===ack.request&&awaiting.interval===ack.interval)pending.delete(ack.id);
            }
            return true;
        },
        // A timetable command may still be pending after a current fleet snapshot arrived.
        hasLayoutObservation(revision:number){return layout===revision&&observed;},
        state(revision:number,id:LineId|undefined){
            sync(revision);
            if(id!==undefined&&pending.has(id))return 'schedule-pending' as const;
            return observed?'current' as const:'layout-pending' as const;
        },
    };
}
