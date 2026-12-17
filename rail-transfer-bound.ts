import {MAX_TRANSFERS,noTransfers,type StopId,type TransfersFrom} from './transit-routing.ts';

type Pattern={id:StopId;stationDistances:readonly {id:StopId}[]};
const MAX_ORIGIN_PATTERNS=128;

// An optimistic route bound. A rider can board any service at a selected
// origin, ride that pattern to ANY of its stops, then either change at that
// station or use exactly one mapped platform link to board the next pattern.
// Ignoring travel direction, clocks, waits and capacity only adds options.
export function createRailTransferBound(patterns:readonly Pattern[],transfers:TransfersFrom=noTransfers,limit=MAX_TRANSFERS){
    const stopsOn=new Map<StopId,StopId[]>(),servedBy=new Map<StopId,Set<StopId>>();
    for(const p of patterns){
        if(p.stationDistances.length<2)continue;
        const stops=[...new Set(p.stationDistances.map(s=>s.id))];
        stopsOn.set(p.id,stops);
        for(const id of stops){
            const linked=servedBy.get(id)??new Set();linked.add(p.id);servedBy.set(id,linked);
        }
    }
    const byOrigin=new Map<StopId,Set<StopId>>();
    const possibleAfterChanges=(origin:StopId)=>{
        const cached=byOrigin.get(origin);
        if(cached)return cached;
        const seen=new Set([origin]);let frontier=[origin];
        for(let round=0;round<limit&&frontier.length;round++){
            const next:StopId[]=[];
            const add=(stop:StopId)=>{
                const services=servedBy.get(stop);
                if(!services)return;
                for(const pattern of services){if(!seen.has(pattern)){seen.add(pattern);next.push(pattern);}}
            };
            for(const pattern of frontier)for(const stop of stopsOn.get(pattern)??[]){
                add(stop);
                for(const link of transfers(stop))add(link.to);
            }
            frontier=next;
        }
        if(byOrigin.size>=MAX_ORIGIN_PATTERNS)byOrigin.delete(byOrigin.keys().next().value!);
        byOrigin.set(origin,seen);
        return seen;
    };
    return (origin:StopId,dest:StopId)=>{
        if(origin===dest)return true;
        const from=servedBy.get(origin),to=servedBy.get(dest);
        if(!from||!to)return false;
        for(const pattern of from)if(to.has(pattern))return true;
        for(const start of from){
            const candidates=possibleAfterChanges(start);
            for(const target of to)if(candidates.has(target))return true;
        }
        return false;
    };
}
