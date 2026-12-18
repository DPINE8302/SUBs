// Sandbox model, not a real-world railway control system. An express and a local
// on its parent line share each terminal's outbound departure block. The reverse
// direction is an independent running track; a station ID alone is not a block.
export type RailId = string | number;
export type Direction = 1 | -1;
export type Terminal = { block:string; origin:number; dir:Direction; clearance:number };
export const APPROACH_METERS=120;
export const CONSIST_METERS=100;

export function terminalBlocks(track:RailId,first:{id:RailId;distance:number},last:{id:RailId;distance:number}):[Terminal,Terminal] {
    const length=last.distance-first.distance;
    if(!Number.isFinite(length)||length<=0)throw Error('Invalid physical terminal span');
    return [first,last].map((station,i)=>({
        block:JSON.stringify([track,station.id]),origin:station.distance,dir:i===0?1:-1,
        // A nose is not enough: the back of a modeled 100 m consist must leave
        // the 120 m block. On a short route the destination siding releases it.
        clearance:Math.min(length,APPROACH_METERS+CONSIST_METERS)
    })) as [Terminal,Terminal];
}

export function occupiesOutbound(terminal:Terminal,train:{distance:number;dir:Direction;staged:boolean}){
    if(train.staged||train.dir!==terminal.dir)return false;
    const progress=(train.distance-terminal.origin)*terminal.dir;
    return progress>=0&&progress<terminal.clearance;
}

export type SignalRequest = {
    train:number;pattern:RailId; // id of this service, not the physical track
    block:string;
    // Stable first ready instant, carried by the caller; no clock wall-time.
    since:number;
};
export type SignalVerdict = {train:number;green:boolean;reason:'clear'|'occupied'|'competing';block:string};
const serviceKey=(id:RailId)=>JSON.stringify(id);

// Decide all releases against ONE tick snapshot. Priorities: earlier first ready;
// if tied, rotate among service patterns after last winner; then stable train ID.
// No chance or array-order tie breaks. Independent resources can grant in parallel.
export function decideSignals(requests:readonly SignalRequest[],occupied:ReadonlySet<string>,previous:ReadonlyMap<string,RailId>):SignalVerdict[]{
    const groups=new Map<string,SignalRequest[]>(),ids=new Set<number>();
    for(const req of requests){
        if(!Number.isSafeInteger(req.train)||!Number.isFinite(req.since)||ids.has(req.train))throw Error('Invalid signal request');
        ids.add(req.train);const group=groups.get(req.block);
        if(group)group.push(req);else groups.set(req.block,[req]);
    }
    const result:SignalVerdict[]=[];
    for(const [block,group] of groups){
        if(occupied.has(block)){
            for(const {train} of group)result.push({train,green:false,reason:'occupied',block});
            continue;
        }
        const patterns=[...new Set(group.map(r=>serviceKey(r.pattern)))].sort();
        const last=previous.get(block),cursor=last===undefined?-1:patterns.indexOf(serviceKey(last));
        const order=new Map(patterns.map((key,i)=>[key,(i-cursor-1+patterns.length)%patterns.length]));
        group.sort((a,b)=>a.since-b.since||(order.get(serviceKey(a.pattern))!-order.get(serviceKey(b.pattern))!)||a.train-b.train);
        group.forEach(({train},i)=>result.push({train,green:i===0,reason:i===0?'clear':'competing',block}));
    }
    return result.sort((a,b)=>a.train-b.train);
}

type Stop={id:RailId;distance:number};
type Line={id:RailId;sharedWith?:RailId;interval:number;stationDistances:readonly Stop[];service:{slot:readonly number[]}};
type Train={id:number;lineId:RailId;direction:Direction;distanceAlongLine:number;state:'moving'|'dwelling';dwellTimeRemaining:number;currentStationIndex:number;retiring:boolean;retired?:boolean;passengers:{length:number}};
export type SignalRelease={slot:number|null;delaySeconds:number};
type Pending={request:SignalRequest;slot:number|null;interval:number;sideKey:string};

// Only attaches to explicitly shared infrastructure. Coincident/unconnected lines,
// single services and historic single-line scenarios retain their dispatch behavior.
export class SharedTerminalDispatcher{
    private blocks=new Map<RailId,[Terminal,Terminal]>();
    private last=new Map<string,RailId>();
    private pending=new Map<string,Pending>();
    private seconds=new Map<RailId,number>();
    private held=new Map<RailId,number>();
    configure(lines:readonly Line[]){
        this.blocks.clear();this.last.clear();this.pending.clear();this.seconds.clear();this.held.clear();
        const families=new Map<RailId,Line[]>();
        for(const line of lines){
            const key=line.sharedWith??line.id;
            const group=families.get(key);
            if(group)group.push(line);else families.set(key,[line]);
        }
        for(const [key,group] of families){
            if(group.length<2)continue;
            for(const line of group){
                const stops=line.stationDistances;
                if(stops.length>=2&&stops[0].distance<stops[stops.length-1].distance)
                    this.blocks.set(line.id,terminalBlocks(key,stops[0],stops[stops.length-1]));
            }
        }
    }
    protected(lineId:RailId){return this.blocks.has(lineId);}
    // An edited interval begins a different reservation window, even if the
    // player picks the old number again before the next fixed tick. Don't
    // clear physical blocks, rotation, or the measured signal delay.
    invalidateSchedule(lineId:RailId){
        this.pending.delete(JSON.stringify([lineId,0]));
        this.pending.delete(JSON.stringify([lineId,1]));
        this.held.delete(lineId);
    }
    heldSlot(lineId:RailId,terminal:0|1){return this.pending.get(JSON.stringify([lineId,terminal]))?.slot??null;}
    isHolding(train:number,lineId:RailId,terminal:0|1,interval:number){
        const held=this.pending.get(JSON.stringify([lineId,terminal]));
        return held?.request.train===train&&held.interval===interval;
    }
    stats(lineId:RailId){return {signalSeconds:this.seconds.get(lineId)??0,signalHeld:this.held.get(lineId)??0};}
    dispatch(now:number,step:number,trains:readonly Train[],lineFor:(id:RailId)=>Line|undefined){
        const grants=new Map<number,SignalRelease>();this.held.clear();
        if(!this.blocks.size)return grants;
        const occupied=new Set<string>(),requests=new Map<string,Pending>();
        for(const train of trains){
            const pair=this.blocks.get(train.lineId);
            if(!pair||train.retired)continue;
            const line=lineFor(train.lineId);if(!line)continue;
            const last=line.stationDistances.length-1;
            const terminal=train.currentStationIndex===0?0:train.currentStationIndex===last?1:-1;
            const staged=train.state==='dwelling'&&terminal!==-1;
            if(!staged){
                // A mid-block station dwell is physical occupancy, not a siding.
                for(const block of pair)if(occupiesOutbound(block,{distance:train.distanceAlongLine,dir:train.direction,staged:false}))occupied.add(block.block);
                continue;
            }
            if(train.dwellTimeRemaining>step||(train.retiring&&!train.passengers.length))continue;
            const end=terminal as 0|1,sideKey=JSON.stringify([line.id,end]),physical=pair[end].block;
            const old=this.pending.get(sideKey),interval=line.interval;
            const slot=interval>0?Math.floor(now/interval):null;
            if(slot!==null){
                if(line.service.slot[end]===slot)continue;
                const due=Math.floor((now-step)/interval)<slot;
                if(!due&&!(old?.slot===slot&&old.interval===interval))continue;
            }
            const since=old&&old.interval===interval&&old.request.train===train.id?old.request.since:now;
            const request={train:train.id,pattern:line.id,block:physical,since};
            const existing=requests.get(sideKey)?.request;
            // One terminal slot has one nominee, regardless of the size of its yard.
            if(!existing||since<existing.since||(since===existing.since&&train.id<existing.train))
                requests.set(sideKey,{request,slot,interval,sideKey});
        }
        const candidates=[...requests.values()],byId=new Map(candidates.map(c=>[c.request.train,c]));
        this.pending.clear();
        for(const decision of decideSignals(candidates.map(c=>c.request),occupied,this.last)){
            const c=byId.get(decision.train)!;
            if(decision.green){
                grants.set(decision.train,{slot:c.slot,delaySeconds:now-c.request.since});
                this.last.set(decision.block,c.request.pattern);
            }else{
                this.pending.set(c.sideKey,c);
                this.held.set(c.request.pattern,(this.held.get(c.request.pattern)??0)+1);
                this.seconds.set(c.request.pattern,(this.seconds.get(c.request.pattern)??0)+step);
            }
        }
        return grants;
    }
}
