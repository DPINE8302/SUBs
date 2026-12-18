import type {SaveOutcome} from './save-shortcut.ts';

type LineId=number|string;
export type ServiceScheduleAck={id:LineId;request:number;interval:number};
type IntervalSaveFailure=Extract<SaveOutcome,'updated-elsewhere'|'unavailable'|'too-large'>;
type IntervalEdit=ServiceScheduleAck&{acknowledged:boolean;saveFailure?:IntervalSaveFailure};

/** Guard displayed statistics, not the simulation or timetable itself. */
export function createServiceScheduleFeedback(){
    let layout=-1,observed=false,nextRequest=0;
    const edits=new Map<LineId,IntervalEdit>();
    function sync(revision:number){
        if(layout===revision)return;
        layout=revision;observed=false;edits.clear();
    }
    return {
        begin(revision:number,id:LineId,interval:number){
            sync(revision);
            const edit={id,request:++nextRequest,interval};
            edits.set(id,{...edit,acknowledged:false});
            return {...edit,revision};
        },
        observe(revision:number|undefined,current:number,ack?:ServiceScheduleAck){
            if(revision!==current)return false;
            sync(current);observed=true;
            if(ack){
                const current=edits.get(ack.id);
                if(current&&current.request===ack.request&&current.interval===ack.interval)current.acknowledged=true;
            }
            return true;
        },
        // Report this write separately from acceptance of the live timetable.
        recordSave(edit:ServiceScheduleAck&{revision:number},outcome:SaveOutcome){
            const current=edits.get(edit.id);
            if(layout!==edit.revision||!current||current.request!==edit.request||current.interval!==edit.interval)return;
            current.saveFailure=outcome==='updated-elsewhere'||outcome==='unavailable'||outcome==='too-large'?outcome:undefined;
        },
        saveFailure(revision:number,id:LineId,interval:number){
            const current=edits.get(id);
            return layout===revision&&current?.acknowledged&&current.interval===interval?current.saveFailure:undefined;
        },
        // A timetable command may still be pending after a current fleet snapshot arrived.
        hasLayoutObservation(revision:number){return layout===revision&&observed;},
        state(revision:number,id:LineId|undefined){
            sync(revision);
            const edit=id===undefined?undefined:edits.get(id);
            if(edit&&!edit.acknowledged)return 'schedule-pending' as const;
            return observed?'current' as const:'layout-pending' as const;
        },
    };
}
