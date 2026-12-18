// Public worker -> UI contract. Flow counts are observed actions, never inferred
// from completed trips; a transfer boarding is another boarding, not another person.
export type InspectId=number|string;
export type FlowCounts={boarded:number;alighted:number;denied:number;transfersBoarded:number;transferWaitSeconds:number};
export type StopEvent={kind:'arrival'|'departure';at:number;trainId:number;lineId:InspectId;toward:InspectId;load:number;boarded:number;alighted:number;denied:number};
export type DepartureEstimate={trainId:number;lineId:InspectId;toward:InspectId;at:number;estimated:true};
// The worker has observed a physical hold, but release depends on another
// train clearing. No ETA or departure time belongs on this row.
export type HeldDeparture={trainId:number;lineId:InspectId;toward:InspectId;heldAt:InspectId};
/** A staged ordinary Auto train cannot use the next physical release. This is not a signal hold or an ETA. */
export type AutoDepartureSpace={count:number;lineId?:InspectId;toward?:InspectId};
export type TrainInspect={id:number;toward:InspectId;load:number;capacity:number;state:'moving'|'dwelling';speedKmh:number;withdrawing?:true};
export type StationInspect={id:InspectId;byLine:Record<string,FlowCounts>;recent:StopEvent[];upcoming:DepartureEstimate[];heldDepartures?:HeldDeparture[];autoDepartureSpace?:AutoDepartureSpace;waiting:number;waitingTransfers:number};
export type LineInspect={id:InspectId;byStation:Record<string,FlowCounts>;trains:TrainInspect[];
    /** Complete ready next-leg bookings for this service, omitted when not observed. */
    readyForService?:number};
export type InspectorSnapshot={revision:number;at:number;day:number;station:StationInspect|null;line:LineInspect|null};
export type InspectorWatch={stationId?:InspectId|null;lineId?:InspectId|null};
const zero=():FlowCounts=>({boarded:0,alighted:0,denied:0,transfersBoarded:0,transferWaitSeconds:0});
const MAX_EVENTS=12;
export class InspectorTelemetry{
    private byStop=new Map<InspectId,Map<InspectId,FlowCounts>>();
    private byRoute=new Map<InspectId,Map<InspectId,FlowCounts>>();
    private recent=new Map<InspectId,StopEvent[]>();
    private dayIndex=-1;
    reset(at:number){this.dayIndex=Math.floor(at/86400);this.byStop.clear();this.byRoute.clear();this.recent.clear();}
    setTime(at:number){if(this.dayIndex!==Math.floor(at/86400))this.reset(at);}
    flow(station:InspectId,line:InspectId,boarded:number,alighted:number,denied:number,transfersBoarded:number,transferWaitSeconds:number){
        if(!(boarded||alighted||denied))return;
        let stop=this.byStop.get(station);
        if(!stop)this.byStop.set(station,stop=new Map());
        let count=stop.get(line);
        if(!count){
            stop.set(line,count=zero());let route=this.byRoute.get(line);
            if(!route)this.byRoute.set(line,route=new Map());
            route.set(station,count);
        }
        count.boarded+=boarded;count.alighted+=alighted;count.denied+=denied;
        count.transfersBoarded+=transfersBoarded;count.transferWaitSeconds+=transferWaitSeconds;
    }
    event(station:InspectId,event:StopEvent){
        let events=this.recent.get(station);
        if(!events)this.recent.set(station,events=[]);
        if(events.length>=MAX_EVENTS)events.shift();events.push(event);
    }
    private copy(m:Map<InspectId,FlowCounts>|undefined){return Object.fromEntries(Array.from(m??[],([id,c])=>[String(id),{...c}]));}
    byLine(station:InspectId){return this.copy(this.byStop.get(station));}
    byStation(line:InspectId){return this.copy(this.byRoute.get(line));}
    events(station:InspectId){return (this.recent.get(station)??[]).slice().reverse().map(e=>({...e}));}
}
type Stop={id:InspectId;distance:number};
type LineState={id:InspectId;interval:number;stationDistances:readonly Stop[];service:{slot:readonly number[]}};
type Vehicle={id:number;lineId:InspectId;state:'moving'|'dwelling';currentStationIndex:number;distanceAlongLine:number;direction:1|-1;speed:number;dwellTimeRemaining:number;retiring:boolean;retired?:boolean};
type Physics={tick:number;dwell:number;maxSpeed:number;acceleration:number};
// Continuous travel-time estimate for a train that decelerates to a stop; not a
// clock promise and not a scan of a fictitious repeated timetable.
function approachTime(distance:number,speed:number,maxSpeed:number,a:number){
    const v=Math.min(maxSpeed,Math.max(0,speed));
    const top=Math.min(maxSpeed,Math.sqrt(a*distance+v*v/2));
    if(top<v)return distance/Math.max(1,v/2);
    return (top-v+top)/a+Math.max(0,distance-(2*top*top-v*v)/(2*a))/top;
}
/** Only trains actually on this service, before reversing; includes their next
 * terminal turnback but invents no future cycles. Excludes retiring trains.
 * Slots at a scheduled terminal are assigned once per train, not repeated for
 * every set staged there. Countdown is always an estimate, not a live timetable. */
export function estimateDepartures(now:number,station:InspectId,trains:readonly Vehicle[],getLine:(id:InspectId)=>LineState|undefined,p:Physics,hideEta?:ReadonlySet<number>):DepartureEstimate[]{
    const align=(at:number)=>now+p.tick*Math.max(1,Math.ceil((at-now)/p.tick));
    const nextSlot=(line:LineState,end:number,earliest:number,last:number)=>
        Math.max((line.service.slot[end]??-1)+1,last+1,Math.floor((align(earliest)-p.tick)/line.interval)+1);
    // Held nominees already have a current reservation (or an Auto hold).
    // Omit their unknown release from both the downstream and terminal estimates.
    const stages=new Map<string,{train:Vehicle;line:LineState;end:number;ready:number}[]>(),fromStaging=new Map<number,number>();
    for(const train of trains){
        if(train.state!=='dwelling'||train.retiring||train.retired||hideEta?.has(train.id))continue;
        const line=getLine(train.lineId);
        if(!line||line.interval<=0||line.stationDistances.length<2)continue;
        const end=train.currentStationIndex===0?0:train.currentStationIndex===line.stationDistances.length-1?1:-1;
        if(end<0)continue;
        const key=JSON.stringify([line.id,end]),stage=stages.get(key)??[];
        stage.push({train,line,end,ready:align(now+Math.max(0,train.dwellTimeRemaining))});stages.set(key,stage);
    }
    for(const stage of stages.values()){
        stage.sort((a,b)=>a.ready-b.ready||a.train.id-b.train.id);let used=-1;
        for(const s of stage){
            used=nextSlot(s.line,s.end,s.ready,used);
            fromStaging.set(s.train.id,align(used*s.line.interval));
        }
    }
    const rows:{row:DepartureEstimate;line:LineState;end:number;earliest:number}[]=[];
    for(const t of trains){
        if(t.retiring||t.retired||hideEta?.has(t.id))continue;
        const line=getLine(t.lineId);if(!line)continue;
        const stops=line.stationDistances,last=stops.length-1,idx=stops.findIndex(s=>s.id===station);
        if(last<1||idx<0)continue;
        const atTarget=t.state==='dwelling'&&t.currentStationIndex===idx;
        let seconds=0;
        if(!atTarget){
            if((stops[idx].distance-t.distanceAlongLine)*t.direction<=0)continue;
            if(t.state==='dwelling')seconds+=Math.max(p.tick,t.dwellTimeRemaining);
            // If the train is still in a scheduled terminal, include its next
            // available slot, not an immediate start. Other trains may delay it.
            if(t.state==='dwelling'&&line.interval>0&&(t.currentStationIndex===0||t.currentStationIndex===last)){
                seconds=Math.max(seconds,(fromStaging.get(t.id)??now+p.tick)-now);
            }
            let x=t.distanceAlongLine,v=t.speed;
            for(let i=t.direction===1?0:last;i>=0&&i<=last;i+=t.direction){
                const s=stops[i],dist=(s.distance-x)*t.direction;
                if(dist<=0)continue;
                seconds+=approachTime(dist,v,p.maxSpeed,p.acceleration)+p.dwell;
                x=s.distance;v=0;if(i===idx)break;
            }
        }else seconds=Math.max(0,t.dwellTimeRemaining);
        const end=idx===0?0:idx===last?1:-1;
        const dir=end===0?1:end===1?-1:t.direction;
        const earliest=now+Math.max(p.tick,Math.ceil(seconds/p.tick)*p.tick);
        rows.push({row:{trainId:t.id,lineId:line.id,toward:stops[dir===1?last:0].id,at:earliest,estimated:true},line,end,earliest});
    }
    rows.sort((a,b)=>a.earliest-b.earliest||a.row.trainId-b.row.trainId);
    const slots=new Map<string,number>();
    for(const {row,earliest,line,end} of rows)if(end>=0&&line.interval>0){
        const key=JSON.stringify([line.id,end]);
        const due=nextSlot(line,end,earliest,slots.get(key)??-1);
        slots.set(key,due);row.at=now+Math.max(1,Math.ceil((due*line.interval-now)/p.tick))*p.tick;
    }
    return rows.map(r=>r.row).sort((a,b)=>a.at-b.at||a.trainId-b.trainId).slice(0,20);
}
