import { estimatedHeadway, SERVICE_SPEED, SERVICE_DWELL } from './service-fleet.ts';

export type StopId = number | string;
export type ServiceLine = {id:StopId; length:number; targetFleet:number; interval?:number; terminalReady?:readonly [boolean,boolean]; stationDistances:{id:StopId;distance:number;index?:number}[]};
export type Ride = {lineId:StopId; fromStationId:StopId; toStationId:StopId; fromIndex:number; toIndex:number;
    rideTime:number; waitTime:number; transferTime:number; scheduledBoarding?:number};
export type Itinerary = {legs:Ride[]; totalTime:number; rideTime:number; waitTime:number; transferTime:number};
export const TRANSFER_SECONDS=45;

// Each edge is a whole boarding-to-alighting ride. A stop can therefore be
// finalized without retaining a train identity in the search state. Frequencies
// model expected waits rather than promising exact departure times.
export function findFastestJourney(origin:StopId, destination:StopId, linesByStop:(id:StopId)=>Iterable<ServiceLine>):Itinerary|null {
    if(origin===destination) return {legs:[],totalTime:0,rideTime:0,waitTime:0,transferTime:0};
    const pending = new Map<StopId,number>([[origin,0]]);
    const best = new Map<StopId,number>([[origin,0]]);
    const previous = new Map<StopId,Ride>();
    while(pending.size) {
        let current:StopId=origin,bestCost=Infinity;
        for(const [id,cost] of pending) if(cost<bestCost){current=id;bestCost=cost;}
        pending.delete(current);
        if(current===destination){
            const legs:Ride[]=[];
            while(current!==origin){
                const ride=previous.get(current);
                if(!ride)return null;
                legs.unshift(ride);current=ride.fromStationId;
            }
            const rideTime=legs.reduce((n,l)=>n+l.rideTime,0);
            const waitTime=legs.reduce((n,l)=>n+l.waitTime,0);
            const transferTime=legs.reduce((n,l)=>n+l.transferTime,0);
            return {legs,totalTime:rideTime+waitTime+transferTime,rideTime,waitTime,transferTime};
        }
        for(const line of linesByStop(current)){
            const stops=line.stationDistances;
            const i=stops.findIndex(s=>s.id===current);
            if(i<0||stops.length<2||line.length<=0)continue;
            const waitTime=Math.max(estimatedHeadway(line.length,stops.length,line.targetFleet),line.interval??0)/2;
            const transferTime=current===origin?0:TRANSFER_SECONDS;
            for(let j=0;j<stops.length;j++){
                if(j===i||stops[j].id===current)continue;
                const rideTime=Math.abs(stops[j].distance-stops[i].distance)/SERVICE_SPEED+Math.max(0,Math.abs(j-i)-1)*SERVICE_DWELL;
                const candidate=bestCost+rideTime+1.37*waitTime+1.39*transferTime;
                const to=stops[j].id;
                if(candidate>=(best.get(to)??Infinity))continue;
                best.set(to,candidate);pending.set(to,candidate);
                previous.set(to,{lineId:line.id,fromStationId:current,toStationId:to,
                    fromIndex:stops[i].index??i,toIndex:stops[j].index??j,rideTime,waitTime,transferTime});
            }
        }
    }
    return null;
}

// Shared terminal slot clock. The departure fires on the first simulation
// tick crossing the slot, and a platform cannot catch an already processed tick.
export function nextTerminalBoarding(ready:number,interval:number,lastTick:number,tick:number){
    const nextTickIndex=Math.max(1,Math.ceil((ready-lastTick)/tick));
    const earliest=lastTick+nextTickIndex*tick;
    // Select the first scheduled slot crossing at or after that eligible tick.
    const slot=(Math.floor((earliest-tick)/interval)+1)*interval;
    return lastTick+Math.ceil((slot-lastTick)/tick)*tick;
}
export type JourneyClock={ready:number;lastTick:number;tick:number};

// Earliest arrival search: every boarding edge is FIFO. A later arrival at
// a stop cannot reach the next departure earlier. The unweighted clock here
// is intentional; minimizing perceived-time cost would need multiple labels.
export function findClockJourney(origin:StopId,destination:StopId,
    linesByStop:(id:StopId)=>Iterable<ServiceLine>,clock:JourneyClock):Itinerary|null {
    if(origin===destination)return {legs:[],totalTime:0,rideTime:0,waitTime:0,transferTime:0};
    const pending=new Map<StopId,number>([[origin,clock.ready]]);
    const arrival=new Map(pending);
    const previous=new Map<StopId,Ride>();
    while(pending.size){
        let current:StopId=origin,at=Infinity;
        for(const [id,time] of pending)if(time<at){current=id;at=time;}
        pending.delete(current);
        if(current===destination){
            const legs:Ride[]=[];
            while(current!==origin){
                const leg=previous.get(current);
                if(!leg)return null;
                legs.unshift(leg);current=leg.fromStationId;
            }
            return {legs,totalTime:at-clock.ready,
                rideTime:legs.reduce((n,l)=>n+l.rideTime,0),
                waitTime:legs.reduce((n,l)=>n+l.waitTime,0),
                transferTime:legs.reduce((n,l)=>n+l.transferTime,0)};
        }
        const transferTime=current===origin?0:TRANSFER_SECONDS;
        const ready=at+transferTime;
        for(const line of linesByStop(current)){
            const stops=line.stationDistances,i=stops.findIndex(s=>s.id===current);
            if(i<0||stops.length<2||line.length<=0)continue;
            const nominal=estimatedHeadway(line.length,stops.length,line.targetFleet);
            const interval=line.interval??0;
            // We only publish timed forecasts at dispatched termini. For an
            // under-fleeted service or intermediate boardings, retain an estimate.
            const terminal=i===0?0:i===stops.length-1?1:-1;
            const timed=interval>0&&nominal<=interval&&
                (terminal===0||terminal===1)&&line.terminalReady?.[terminal]!==false;
            const scheduledBoarding=timed?nextTerminalBoarding(ready,interval,clock.lastTick,clock.tick):undefined;
            const waitTime=scheduledBoarding===undefined?Math.max(nominal,interval)/2:scheduledBoarding-ready;
            for(let j=0;j<stops.length;j++){
                if(j===i||stops[j].id===current)continue;
                const rideTime=Math.abs(stops[j].distance-stops[i].distance)/SERVICE_SPEED+Math.max(0,Math.abs(j-i)-1)*SERVICE_DWELL;
                const to=stops[j].id,next=ready+waitTime+rideTime;
                if(next>=(arrival.get(to)??Infinity))continue;
                arrival.set(to,next);pending.set(to,next);
                previous.set(to,{lineId:line.id,fromStationId:current,toStationId:to,
                    fromIndex:stops[i].index??i,toIndex:stops[j].index??j,rideTime,waitTime,transferTime,scheduledBoarding});
            }
        }
    }
    return null;
}

// Keep the same rail-access decision in the planner and Sandbox. The nearest
// stop is not necessarily useful: it could be unserved or on the wrong line.
export const MAX_ACCESS_METERS = 1800;
export const WALK_SPEED_MPS = 1.4;
export type AccessStop = {id:StopId; meters:number};
export function findAccessibleJourney(from:readonly AccessStop[],to:readonly AccessStop[],routeFor:(a:StopId,b:StopId,walkIn:number)=>Itinerary|null){
    let best:{origin:StopId;destination:StopId;walkIn:number;walkOut:number;route:Itinerary}|null=null;
    let cost=Infinity;
    for(const a of from){
        if(!Number.isFinite(a.meters)||a.meters<0||a.meters>MAX_ACCESS_METERS)continue;
        for(const b of to){
            if(a.id===b.id||!Number.isFinite(b.meters)||b.meters<0||b.meters>MAX_ACCESS_METERS)continue;
            const walkIn=a.meters/WALK_SPEED_MPS,walkOut=b.meters/WALK_SPEED_MPS;
            const walk=walkIn+walkOut;
            if(walk>=cost)continue;
            const route=routeFor(a.id,b.id,walkIn);
            if(!route?.legs.length)continue;
            const next=walk+route.totalTime+.37*route.waitTime+.39*route.transferTime;
            if(next>=cost)continue;
            cost=next;best={origin:a.id,destination:b.id,walkIn,walkOut,route};
        }
    }
    return best;
}
