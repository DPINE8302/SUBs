import { estimatedHeadway, SERVICE_SPEED, SERVICE_DWELL } from './service-fleet.ts';

export type StopId = number | string;
export type ServiceLine = {id:StopId; length:number; targetFleet:number; interval?:number; terminalReady?:readonly [boolean,boolean]; stationDistances:{id:StopId;distance:number;index?:number}[]};
export type Ride = {lineId:StopId; fromStationId:StopId; toStationId:StopId; fromIndex:number; toIndex:number;
    rideTime:number; waitTime:number; transferTime:number; scheduledBoarding?:number; forecastBoarding?:number};
export type Itinerary = {legs:Ride[]; totalTime:number; rideTime:number; waitTime:number; transferTime:number;homeWait?:number;timetableCandidates?:number};
export const TRANSFER_SECONDS=45;
export type TransfersFrom=(from:StopId)=>readonly {to:StopId;seconds:number}[];
export const noTransfers:TransfersFrom=()=>[];
export function boardingStops(from:StopId,round:number,transfers:TransfersFrom){
    return round?[{to:from,seconds:TRANSFER_SECONDS},...transfers(from)]:[{to:from,seconds:0}];
}

export const MAX_TRANSFERS=4;
const freshJourney=():Itinerary=>({legs:[],totalTime:0,rideTime:0,waitTime:0,transferTime:0});

// Shared terminal slot clock. The departure fires on the first simulation
// tick crossing the slot, and a platform cannot catch an already processed tick.
export function nextTerminalBoarding(ready:number,interval:number,lastTick:number,tick:number){
    const nextTickIndex=Math.max(1,Math.ceil((ready-lastTick)/tick-1e-11));
    const earliest=lastTick+nextTickIndex*tick;
    const slot=(Math.floor((earliest-tick)/interval)+1)*interval;
    return lastTick+Math.ceil((slot-lastTick)/tick)*tick;
}
export type JourneyClock={ready:number;lastTick:number;tick:number};
type LinesByStop=(id:StopId)=>Iterable<ServiceLine>;
type Label={cost:number;previous?:Label;ride?:Ride};
type Board={parent:Label;index:number;costOffset:number;wait:number;transfer:number;scheduled?:number};

// One round per boarding; one scan in each direction of each marked service.
// Stop order must be railway order with nondecreasing distances (as emitted by
// the network builder). Whole rides retain original geometry indices, including
// express skip-stops. FIFO time labels are safe for clock queries. Frequency
// queries use generalized cost, which is additive when waits are time-invariant.
// Adapted from the idea of route rounds in Delling, Pajor & Werneck, ALENEX 2012.
function scanRounds(origin:StopId,destination:StopId,linesByStop:LinesByStop,clock:JourneyClock|null,limit:number,transfers:TransfersFrom):Label[]{
    if(!Number.isInteger(limit)||limit<0||limit>MAX_TRANSFERS)throw new RangeError('Transfer limit must be 0 to 4');
    if(clock&&(!Number.isFinite(clock.ready)||!Number.isFinite(clock.lastTick)||!Number.isFinite(clock.tick)||clock.tick<=0))
        throw new RangeError('Invalid journey clock');
    const start:Label={cost:0};
    if(origin===destination)return [start];
    const best=new Map<StopId,number>([[origin,0]]);
    let marked=new Map<StopId,Label>([[origin,start]]);
    const frontier:Label[]=[];
    for(let round=0;round<=limit&&marked.size;round++){
        const affected=new Map<StopId,ServiceLine>();
        const boards=new Map<StopId,{parent:Label;transfer:number}[]>();
        for(const [id,parent] of marked)for(const {to,seconds} of boardingStops(id,round,transfers)){
            const options=boards.get(to)??[];options.push({parent,transfer:seconds});boards.set(to,options);
        }
        for(const id of boards.keys())for(const l of linesByStop(id))affected.set(l.id,l);
        const next=new Map<StopId,Label>();
        for(const line of affected.values()){
            const stops=line.stationDistances,n=stops.length,interval=line.interval??0;
            if(n<2||line.length<=0)continue;
            const nominal=estimatedHeadway(line.length,n,line.targetFleet);
            const estimatedWait=Math.max(interval,nominal)/2;
            for(const dir of [1,-1]){
                let board:Board|undefined;
                for(let i=dir===1?0:n-1;i>=0&&i<n;i+=dir){
                    const stop=stops[i],offset=dir*(stop.distance/SERVICE_SPEED+i*SERVICE_DWELL);
                    // Alight before considering boarding here: a zero-distance
                    // interchange cannot be manufactured by boarding the same stop.
                    if(board){
                        const cost=board.costOffset+offset-SERVICE_DWELL;
                        if(cost+1e-7<(best.get(stop.id)??Infinity)){
                            const from=stops[board.index];
                            const ride:Ride={lineId:line.id,fromStationId:from.id,toStationId:stop.id,
                                fromIndex:from.index??board.index,toIndex:stop.index??i,
                                rideTime:Math.abs(stop.distance-from.distance)/SERVICE_SPEED+(Math.abs(i-board.index)-1)*SERVICE_DWELL,
                                waitTime:board.wait,transferTime:board.transfer,scheduledBoarding:board.scheduled};
                            best.set(stop.id,cost);next.set(stop.id,{cost,previous:board.parent,ride});
                        }
                    }
                    if(stop.id===destination||i+dir<0||i+dir>=n)continue;
                    for(const {parent,transfer} of boards.get(stop.id)??[]){
                    let wait=estimatedWait,scheduled:number|undefined;
                    if(clock&&interval>0&&(i===0||i===n-1)){
                        const ready=clock.ready+parent.cost+transfer;
                        const slot=nextTerminalBoarding(ready,interval,clock.lastTick,clock.tick);
                        if(nominal<=interval&&line.terminalReady?.[i===0?0:1]!==false){
                            scheduled=slot;wait=slot-ready;
                        }else{
                            // Even if no train is ready, it cannot leave before
                            // the next legal slot. Its later actual slot is unknown.
                            wait=nextTerminalBoarding(ready+estimatedWait,interval,clock.lastTick,clock.tick)-ready;
                        }
                    }
                    const costOffset=parent.cost+(clock?transfer+wait:1.39*transfer+1.37*wait)-offset;
                    if(!board||costOffset<board.costOffset)board={parent,index:i,costOffset,wait,transfer,scheduled};
                    }
                }
            }
        }
        const improvement=next.get(destination);
        if(improvement)frontier.push(improvement);
        next.delete(destination);
        marked=next;
    }
    return frontier;
}
function itinerary(label:Label):Itinerary{
    const result=freshJourney();
    for(let p:Label|undefined=label;p?.ride;p=p.previous){
        const l=p.ride;
        result.legs.push(l);result.rideTime+=l.rideTime;result.waitTime+=l.waitTime;result.transferTime+=l.transferTime;
    }
    result.legs.reverse();result.totalTime=result.rideTime+result.waitTime+result.transferTime;
    return result;
}
function fastest(labels:Label[]):Itinerary|null{
    return labels.length?itinerary(labels[labels.length-1]):null;
}
export function findFastestJourney(origin:StopId,destination:StopId,linesByStop:LinesByStop,maxTransfers=MAX_TRANSFERS,transfers:TransfersFrom=noTransfers):Itinerary|null{
    return fastest(scanRounds(origin,destination,linesByStop,null,maxTransfers,transfers));
}
export function findClockJourney(origin:StopId,destination:StopId,linesByStop:LinesByStop,clock:JourneyClock,maxTransfers=MAX_TRANSFERS,transfers:TransfersFrom=noTransfers):Itinerary|null{
    return fastest(scanRounds(origin,destination,linesByStop,clock,maxTransfers,transfers));
}

// For a flexible departure, return the Pareto set over the supplied instants:
// leave no earlier, arrive no later and take no more boardings. Exact for these
// instants and this service model; not a claim of a published Bangkok timetable
// or a continuous all-departures rRAPTOR profile. Use the single query for a
// passenger who has already reached the platform.
export type DepartureOption={departAt:number;arriveAt:number;route:Itinerary};
export function findClockRange(origin:StopId,destination:StopId,linesByStop:LinesByStop,clock:JourneyClock,
    offsets:readonly number[],maxTransfers=MAX_TRANSFERS,transfers:TransfersFrom=noTransfers):DepartureOption[]{
    const times=Array.from(new Set([0,...offsets])).sort((a,b)=>b-a);
    if(times.length>24||times.some(d=>!Number.isFinite(d)||d<0||d>1800))
        throw new RangeError('At most 24 instants in a 30-minute departure window');
    const result:DepartureOption[]=[];
    for(const d of times){
        const departAt=clock.ready+d;
        for(const label of scanRounds(origin,destination,linesByStop,{...clock,ready:departAt},maxTransfers,transfers)){
            const route=itinerary(label),arriveAt=departAt+route.totalTime;
            if(!result.some(o=>o.route.legs.length<=route.legs.length&&o.arriveAt<=arriveAt+1e-7))
                result.push({departAt,arriveAt,route});
        }
    }
    return result;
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
            const next=1.39*walk+route.totalTime+.37*route.waitTime+.39*route.transferTime-.60*(route.homeWait??0);
            if(next>=cost)continue;
            cost=next;best={origin:a.id,destination:b.id,walkIn,walkOut,route};
        }
    }
    return best;
}
